
import { hooks } from '@hermoso/core';
import { AnalyticsError, httpRequest, inputError, resolveCredential, notConnected } from '../http.js';
import { pickEnum } from './search-console.js';

const str = (v) => String(v == null ? '' : v).trim();

export const BWT_BASE = 'https://ssl.bing.com/webmaster/api.svc/json';

/** Every JSON answer is wrapped in `{"d": …}`; a caller reading the top level would see nothing. */
export const bwtUnwrap = (data) => (data && typeof data === 'object' && Object.prototype.hasOwnProperty.call(data, 'd')) ? data.d : data;

/** Bing serialises dates as `/Date(1316156400000-0700)/`. The number is epoch ms; the offset is NOT re-applied. */
export function bwtDate(v) {
  const s = str(v);
  const m = /^\/Date\((-?\d+)([+-]\d{4})?\)\/$/.exec(s);
  if (m) return new Date(Number(m[1])).toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s || null;
}
/** DateTime query parameters: a bare YYYY-MM-DD is expanded to ISO 8601. */
export function bwtDateParam(v, label) {
  const s = str(v);
  if (!s) throw inputError(`${label} is required — a YYYY-MM-DD date.`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s;
  throw inputError(`${label} must be a YYYY-MM-DD date. Got "${s}".`);
}

/** Crawl issues arrive as a [Flags] bitmask integer. A bit that cannot be named is REPORTED, never dropped. */
export const BWT_CRAWL_ISSUES = Object.freeze([
  [1, 'Code301'], [2, 'Code302'], [4, 'Code4xx'], [8, 'Code5xx'],
  [16, 'BlockedByRobotsTxt'], [32, 'ContainsMalware'], [64, 'ImportantUrlBlockedByRobotsTxt'],
  [128, 'DnsErrors'], [256, 'TimeOutErrors'],
]);
export function bwtCrawlIssues(mask) {
  const n = Number(mask);
  if (!Number.isFinite(n) || n <= 0) return [];
  const out = BWT_CRAWL_ISSUES.filter(([bit]) => (n & bit) === bit).map(([, name]) => name);
  const known = BWT_CRAWL_ISSUES.reduce((a, [bit]) => a | bit, 0);
  const rest = n & ~known;
  if (rest) out.push(`unknown(${rest})`);
  return out;
}

export const BWT_BATCH_MAX = 500;
export const BWT_PAGE_MAX = 32767;
export const BWT_QUOTA_NOTE = 'Bing sets the URL-submission quota PER SITE and it varies, so it is always read live from GetUrlSubmissionQuota, never assumed.';

export const BWT_ERROR_CODES = Object.freeze({
  0: 'None', 1: 'InternalError', 2: 'UnknownError', 3: 'InvalidApiKey', 4: 'ThrottleUser', 5: 'ThrottleHost',
  6: 'UserBlocked', 7: 'InvalidUrl', 8: 'InvalidParameter', 9: 'TooManySites', 10: 'UserNotFound', 11: 'NotFound',
  12: 'AlreadyExists', 13: 'NotAllowed', 14: 'NotAuthorized', 15: 'UnexpectedState', 16: 'Deprecated',
});

/**
 * What Bing's answer MEANS. `kind` 'connect' is the ONLY kind that may tell a user to reconnect; a throttle, a site
 * the account cannot see and a retired method all reach a user who must NOT be sent to re-paste a working key.
 */
export function bwtClassify({ status = 0, errorCode = null, message = '' } = {}) {
  const name = BWT_ERROR_CODES[Number(errorCode)] || '';
  const raw = String(message || '').trim();
  const c = Number(errorCode);
  if (c === 3 || c === 6 || c === 10) {
    return { kind: 'connect', status: 401, message: c === 3 ? 'Bing Webmaster Tools rejected the stored key.' : c === 6 ? 'Bing has blocked this Webmaster Tools account.' : 'Bing does not recognise the account behind this key.' };
  }
  if (c === 4 || c === 5) return { kind: 'throttle', status: 429, message: `Bing Webmaster Tools is throttling this ${c === 4 ? 'account' : 'site'}. The connection is fine — wait and retry; reconnecting cannot help.` };
  if (c === 11) return { kind: 'notfound', status: 404, message: 'Bing has no record of that site, URL or feed.' };
  if (c === 14 || c === 13) return { kind: 'forbidden', status: 403, message: 'That Bing account does not have access to this site. The key itself is fine — verify the site in Bing Webmaster Tools, or use the account that already has it.' };
  if (c === 9) return { kind: 'input', status: 400, message: 'That Bing account is at its site limit (Bing allows 1,000 per account).' };
  if (c === 7 || c === 8) return { kind: 'input', status: 400, message: `Bing refused a parameter${name ? ` (${name})` : ''}${raw && raw !== name ? `: ${raw}` : ''}.` };
  if (c === 16) return { kind: 'gone', status: 410, message: 'Bing has retired that method. This is not a connection problem and reconnecting will not help.' };
  if (c === 12) return { kind: 'exists', status: 409, message: 'Bing says that already exists.' };
  return { kind: 'vendor', status: status >= 400 ? status : 502, message: `Bing Webmaster Tools failed${name ? ` (${name})` : ''}${raw && raw !== name ? `: ${raw}` : ''}.` };
}

/** Some methods wrap rows in a paginated envelope. The envelope is DATA per method, never sniffed. */
export const BWT_ENVELOPES = Object.freeze({
  GetLinkCounts: { rows: 'Links', totalPages: 'TotalPages' },
  GetUrlLinks: { rows: 'Details', totalPages: 'TotalPages' },
});
/** A method declared as an envelope that did not arrive as one is `malformed` — could-not-tell, never zero rows. */
export function bwtEnvelope(method, payload) {
  const spec = BWT_ENVELOPES[method];
  if (!spec) return { rows: payload, totalPages: null, enveloped: false, malformed: false };
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload[spec.rows])) return { rows: [], totalPages: null, enveloped: true, malformed: true };
  const t = Number(payload[spec.totalPages]);
  return { rows: payload[spec.rows], totalPages: Number.isFinite(t) ? t : null, enveloped: true, malformed: false };
}
/** Where the caller is in a paged read. `hasMore` is true ONLY where Bing publishes a total; else null or false. */
export function bwtPaging({ method = '', page = 0, count = 0, totalPages = null, malformed = false } = {}) {
  const p = Number(page) || 0;
  if (!BWT_ENVELOPES[method] && totalPages == null && !malformed) {
    if (count === 0) return { page: p, totalPages: null, hasMore: false, nextPage: null, pagination: p > 0 ? `Page ${p} returned no rows, which is Bing's end-of-pages answer for this method.` : 'Bing returned no rows for this query. That is a real answer, not a failure.' };
    return { page: p, totalPages: null, hasMore: null, nextPage: p + 1, pagination: `Page ${p} returned ${count} row(s). Bing publishes no total for this method — call again with page=${p + 1}; an empty answer means there were no more.` };
  }
  if (malformed || totalPages == null) return { page: p, totalPages: null, hasMore: null, nextPage: p + 1, pagination: `Bing did not return its TotalPages count, so whether more pages exist COULD NOT BE TOLD — treat these ${count} row(s) as partial and try page=${p + 1}.` };
  const more = p + 1 < totalPages;
  return { page: p, totalPages, hasMore: more, nextPage: more ? p + 1 : null,
    pagination: more ? `Page ${p} of ${totalPages} (zero-based). Call again with page=${p + 1}.` : `Page ${p} of ${totalPages} — the last page Bing reports.` };
}

export const BWT_FILTER_ANY = Object.freeze({ __type: 'FilterProperties:#Microsoft.Bing.Webmaster.Api', CrawlDateFilter: 0, DiscoveredDateFilter: 0, DocFlagsFilters: 0, HttpCodeFilters: 0 });
export const BWT_METHODS = Object.freeze({
  GetUserSites: { verb: 'GET' },
  GetRankAndTrafficStats: { verb: 'GET' },
  GetQueryStats: { verb: 'GET' },
  GetPageStats: { verb: 'GET' },
  GetPageQueryStats: { verb: 'GET' },
  GetQueryPageStats: { verb: 'GET' },
  GetQueryPageDetailStats: { verb: 'GET' },
  GetUrlTrafficInfo: { verb: 'GET' },
  GetChildrenUrlTrafficInfo: { verb: 'GET' },
  GetUrlInfo: { verb: 'GET' },
  GetChildrenUrlInfo: { verb: 'POST' },
  GetCrawlStats: { verb: 'GET' },
  GetCrawlIssues: { verb: 'GET' },
  GetCrawlSettings: { verb: 'GET' },
  GetLinkCounts: { verb: 'GET' },
  GetUrlLinks: { verb: 'GET' },
  GetConnectedPages: { verb: 'GET' },
  GetKeyword: { verb: 'GET' },
  GetKeywordStats: { verb: 'GET' },
  GetRelatedKeywords: { verb: 'GET' },
  GetUrlSubmissionQuota: { verb: 'GET' },
  GetContentSubmissionQuota: { verb: 'GET' },
  GetFeeds: { verb: 'GET' },
  SubmitUrl: { verb: 'POST' },
  SubmitUrlBatch: { verb: 'POST' },
});
export function bwtMethod(name) {
  const m = BWT_METHODS[str(name)];
  if (!m) throw inputError(`"${name}" is not a Bing Webmaster method exposed here. Available: ${Object.keys(BWT_METHODS).join(', ')}.`);
  return m;
}

export const BWT_TRAFFIC_MODES = Object.freeze({ site: 'GetRankAndTrafficStats', page: 'GetUrlTrafficInfo', directory: 'GetChildrenUrlTrafficInfo' });
export const BWT_QUERY_MODES = Object.freeze({ queries: 'GetQueryStats', pages: 'GetPageStats', pageQueries: 'GetPageQueryStats', queryPages: 'GetQueryPageStats', queryPageDetail: 'GetQueryPageDetailStats' });
export const BWT_KEYWORD_MODES = Object.freeze({ keyword: 'GetKeyword', related: 'GetRelatedKeywords', history: 'GetKeywordStats' });
export const BWT_CRAWL_MODES = Object.freeze({ stats: 'GetCrawlStats', issues: 'GetCrawlIssues', page: 'GetUrlInfo', directory: 'GetChildrenUrlInfo', settings: 'GetCrawlSettings' });
export const BWT_LINK_MODES = Object.freeze({ counts: 'GetLinkCounts', page: 'GetUrlLinks', connected: 'GetConnectedPages' });
/** An unknown mode is refused by name rather than falling through to the family's first method. */
export const bwtMode = (label, value, table, fallback) => table[pickEnum(label, value, Object.keys(table), fallback ? { fallback } : { required: true })];

/** Bing site strings are ORIGINS ("https://example.com"), not Search Console properties. */
export function bwtSiteUrl(v) {
  const s = str(v);
  if (!s) throw inputError('siteUrl is required — the site as Bing Webmaster Tools holds it, e.g. "https://example.com".');
  if (!/^https?:\/\//i.test(s)) throw inputError(`"${s}" is not a Bing Webmaster site. It must include the scheme, e.g. "https://${s.replace(/^\/+/, '')}".`);
  return s.replace(/\/+$/, '');
}
export function bwtPage(v) {
  if (v == null || v === '') return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > BWT_PAGE_MAX) throw inputError(`page must be a whole number from 0 to ${BWT_PAGE_MAX} (zero-based). Got ${JSON.stringify(v)}.`);
  return n;
}
/** Strip the WCF `__type` discriminator and normalise `/Date(...)/` strings. */
export const bwtRows = (d) => (Array.isArray(d) ? d : (d ? [d] : [])).map((r) => {
  const o = {};
  for (const [k, v] of Object.entries(r || {})) {
    if (k === '__type') continue;
    o[k] = (typeof v === 'string' && v.startsWith('/Date(')) ? bwtDate(v) : v;
  }
  return o;
});
/** Is this URL on this site? A bare startsWith would accept "https://example.com.evil.com/x". */
export function bwtOnSite(siteUrl, url) {
  const site = String(siteUrl || '').toLowerCase().replace(/\/+$/, '');
  const u = String(url || '').toLowerCase();
  if (!u.startsWith(site)) return false;
  const next = u.charAt(site.length);
  return next === '' || next === '/' || next === '?' || next === '#';
}

/**
 * @param {{apiKey?: string, accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, base?: string}} config
 *   `apiKey` (Bing Webmaster Tools ▸ Settings ▸ API access) or `accessToken` (OAuth bearer).
 */
export function createBingWebmasterClient(config = {}) {
  const base = (config.base || BWT_BASE).replace(/\/+$/, '');
  async function cred() {
    if (config.accessToken) return { bearer: config.accessToken };
    const key = config.apiKey || await resolveCredential(config, 'bing_webmaster', 'apiKey');
    if (!key) throw notConnected('bing_webmaster', 'No Bing Webmaster Tools credential — pass `apiKey` or `accessToken`.');
    return typeof key === 'object' ? key : { apiKey: key };
  }
  const scrub = (text, c) => (c.apiKey ? String(text).split(c.apiKey).join('***') : String(text));

  async function call(method, params = {}, body) {
    const spec = bwtMethod(method);
    const c = await cred();
    const r = await httpRequest({
      fetch: config.fetch, method: spec.verb, url: `${base}/${method}`,
      query: c.bearer ? { ...params } : { ...params, apikey: c.apiKey },
      headers: { 'content-type': 'application/json; charset=utf-8', ...(c.bearer ? { authorization: `Bearer ${c.bearer}` } : {}) },
      json: spec.verb === 'POST' ? (body || {}) : undefined,
    });
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    const fault = d.Message || d.ExceptionMessage || d.d?.Message || null;
    if (r.status >= 400 || fault) {
      const text = scrub(String(fault || d.error || 'request failed'), c).slice(0, 300);
      const v = bwtClassify({ status: r.status, errorCode: d.ErrorCode ?? d.d?.ErrorCode ?? null, message: text });
      if (v.kind === 'connect') throw new AnalyticsError(`${v.message} Generate a new key in Bing Webmaster Tools ▸ Settings ▸ API access (one key per user — deleting the old one also breaks any other app using it), or sign in again.`, { status: 401, kind: 'auth', connector: 'bing_webmaster' });
      throw new AnalyticsError(v.message, { status: v.status, kind: v.kind });
    }
    return bwtUnwrap(r.data);
  }

  async function sites() { return bwtRows(await call('GetUserSites')); }

  async function traffic(input = {}) {
    const siteUrl = bwtSiteUrl(input.siteUrl || input.site);
    const method = bwtMode('mode', input.mode || 'site', BWT_TRAFFIC_MODES, 'site');
    const params = { siteUrl };
    if (method !== 'GetRankAndTrafficStats') {
      const url = str(input.url);
      if (!url) throw inputError(`mode "${input.mode}" needs a \`url\`.`);
      params.url = url;
      if (method === 'GetChildrenUrlTrafficInfo') params.page = bwtPage(input.page);
    }
    const rows = bwtRows(await call(method, params));
    const pg = method === 'GetChildrenUrlTrafficInfo' ? bwtPaging({ method, page: bwtPage(input.page), count: rows.length }) : {};
    return { siteUrl, mode: input.mode || 'site', method, rows, count: rows.length, ...pg };
  }

  async function queryStats(input = {}) {
    const siteUrl = bwtSiteUrl(input.siteUrl || input.site);
    const method = bwtMode('mode', input.mode || 'queries', BWT_QUERY_MODES, 'queries');
    const params = { siteUrl };
    if (method === 'GetQueryPageStats' || method === 'GetQueryPageDetailStats') { const q = str(input.query); if (!q) throw inputError(`mode "${input.mode}" needs a \`query\`.`); params.query = q; }
    if (method === 'GetPageQueryStats' || method === 'GetQueryPageDetailStats') { const p = str(input.page || input.url); if (!p) throw inputError(`mode "${input.mode}" needs a \`page\`.`); params.page = p; }
    const rows = bwtRows(await call(method, params));
    return { siteUrl, mode: input.mode || 'queries', method, rows, count: rows.length, note: 'Bing updates this data WEEKLY, so it lags Google Search Console and will not move day to day.' };
  }

  /** Keyword research: not site-scoped. country AND language are required and never defaulted. */
  async function keywords(input = {}) {
    const method = bwtMode('mode', input.mode || 'keyword', BWT_KEYWORD_MODES, 'keyword');
    const q = str(input.q || input.keyword || input.query);
    if (!q) throw inputError('q is required — the keyword to look up.');
    const country = str(input.country), language = str(input.language);
    if (!country || !language) throw inputError('country AND language are both required. A search volume with no market is unactionable, so none is picked for you — e.g. country "us", language "en-US".');
    const params = { q, country, language };
    if (method !== 'GetKeywordStats') { params.startDate = bwtDateParam(input.startDate, 'startDate'); params.endDate = bwtDateParam(input.endDate, 'endDate'); }
    const rows = bwtRows(await call(method, params));
    return { mode: input.mode || 'keyword', method, q, country, language, rows, count: rows.length };
  }

  async function crawl(input = {}) {
    const siteUrl = bwtSiteUrl(input.siteUrl || input.site);
    const method = bwtMode('mode', input.mode || 'issues', BWT_CRAWL_MODES, 'issues');
    const params = { siteUrl };
    if (method === 'GetUrlInfo' || method === 'GetChildrenUrlInfo') {
      const url = str(input.url); if (!url) throw inputError(`mode "${input.mode}" needs a \`url\`.`);
      params.url = url;
      if (method === 'GetChildrenUrlInfo') params.page = bwtPage(input.page);
    }
    const body = method === 'GetChildrenUrlInfo' ? { ...params, filterProperties: BWT_FILTER_ANY } : undefined;
    const raw = bwtRows(await call(method, params, body));
    const rows = method === 'GetCrawlIssues' ? raw.map((r) => ({ ...r, issues: bwtCrawlIssues(r.Issues) })) : raw;
    const pg = method === 'GetChildrenUrlInfo' ? bwtPaging({ method, page: bwtPage(input.page), count: rows.length }) : {};
    return { ...pg, siteUrl, mode: input.mode || 'issues', method, rows, count: rows.length };
  }

  async function links(input = {}) {
    const siteUrl = bwtSiteUrl(input.siteUrl || input.site);
    const method = bwtMode('mode', input.mode || 'counts', BWT_LINK_MODES, 'counts');
    const params = { siteUrl };
    const page = bwtPage(input.page);
    if (method === 'GetLinkCounts') params.page = page;
    if (method === 'GetUrlLinks') { const link = str(input.url || input.link); if (!link) throw inputError('mode "page" needs a `url`.'); params.link = link; params.page = page; }
    const env = bwtEnvelope(method, await call(method, params));
    const rows = bwtRows(env.rows);
    return { siteUrl, mode: input.mode || 'counts', method, rows, count: rows.length, ...bwtPaging({ method, page, count: rows.length, totalPages: env.totalPages, malformed: env.malformed }) };
  }

  async function quota(input = {}) {
    const siteUrl = bwtSiteUrl(input.siteUrl || input.site);
    const url = await call('GetUrlSubmissionQuota', { siteUrl });
    let content = null, contentNote = '';
    try { content = await call('GetContentSubmissionQuota', { siteUrl }); } catch { contentNote = 'The separate CONTENT submission quota could not be read — that is "could not tell", not zero.'; }
    return { siteUrl, urlSubmission: { daily: Number(url?.DailyQuota ?? 0), monthly: Number(url?.MonthlyQuota ?? 0) },
      ...(content ? { contentSubmission: { daily: Number(content?.DailyQuota ?? 0), monthly: Number(content?.MonthlyQuota ?? 0) } } : {}),
      note: `${BWT_QUOTA_NOTE}${contentNote ? ` ${contentNote}` : ''}` };
  }

  /**
   * Submit URLs for indexing. The quota is read FIRST (a batch past it is rejected whole), and the answer is the quota
   * MOVING — both submit methods answer `{"d":null}`, so the counter is the only evidence. Audited as a write.
   */
  async function submitUrls(input = {}) {
    const siteUrl = bwtSiteUrl(input.siteUrl || input.site);
    const urls = (Array.isArray(input.urls) ? input.urls : (input.url ? [input.url] : [])).map(str).filter(Boolean);
    if (!urls.length) throw inputError('urls is required — one or more full URLs on this site.');
    const bad = urls.filter((u) => !bwtOnSite(siteUrl, u));
    if (bad.length) throw inputError(`${bad.length} URL(s) are not on ${siteUrl}: ${bad.slice(0, 5).join(', ')}. Nothing was submitted.`);
    if (urls.length > BWT_BATCH_MAX) throw inputError(`Bing accepts at most ${BWT_BATCH_MAX} URLs per batch. You passed ${urls.length}.`);
    let q = null, quotaNote = '';
    try { q = await call('GetUrlSubmissionQuota', { siteUrl }); } catch { quotaNote = 'The daily quota could not be read before submitting, so this may still be rejected for quota reasons.'; }
    const daily = q ? Number(q.DailyQuota ?? 0) : null;
    if (daily != null && urls.length > daily) throw new AnalyticsError(`Bing allows ${daily} more URL submission(s) for ${siteUrl} today, and you passed ${urls.length}. Nothing was submitted.`, { status: 429, kind: 'throttled' });
    const single = urls.length === 1;
    await call(single ? 'SubmitUrl' : 'SubmitUrlBatch', {}, single ? { siteUrl, url: urls[0] } : { siteUrl, urlList: urls });
    await hooks.audit.record({ type: 'analytics.bing_webmaster.submit_urls', siteUrl, count: urls.length, method: single ? 'SubmitUrl' : 'SubmitUrlBatch' });
    let after = null, verifyNote = '';
    try { after = await call('GetUrlSubmissionQuota', { siteUrl }); } catch { verifyNote = 'Bing accepted the submission, but the quota read-back that would confirm it could not run — "could not tell", not "done".'; }
    const spent = daily != null && after ? daily - Number(after.DailyQuota ?? 0) : null;
    return { siteUrl, submitted: urls.length, urls, method: single ? 'SubmitUrl' : 'SubmitUrlBatch',
      quotaBefore: daily, quotaAfter: after ? Number(after.DailyQuota ?? 0) : null, quotaSpent: spent,
      confirmed: spent == null ? null : spent === urls.length,
      note: verifyNote || quotaNote || (spent === urls.length ? `Bing accepted ${urls.length} URL(s); its daily quota dropped by exactly that many.` : `Bing accepted the request; its daily quota changed by ${spent} rather than ${urls.length} — report the counter, not the request.`) };
  }

  return { call, sites, traffic, queryStats, keywords, crawl, links, quota, submitUrls };
}
