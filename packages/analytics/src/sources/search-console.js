
import { AnalyticsError, httpRequest, readRetried, isTransient, inputError, resolveCredential, notConnected } from '../http.js';

const str = (v) => String(v == null ? '' : v).trim();

/** Case- and separator-insensitive enum match, normalised to the vendor's own spelling; unknown → refused by name. */
export function pickEnum(label, value, allowed, { required = false, fallback = null } = {}) {
  const v = str(value);
  if (!v) {
    if (required) throw inputError(`${label} is required — one of: ${allowed.join(', ')}.`);
    return fallback;
  }
  const norm = (s) => s.replace(/[_\s-]/g, '').toLowerCase();
  const hit = allowed.find((a) => norm(a) === norm(v));
  if (hit) return hit;
  throw inputError(`"${v}" is not a valid ${label}. Accepted: ${allowed.join(', ')}.`);
}

export const GSC_BASE = 'https://searchconsole.googleapis.com';
export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters';
export const GSC_DIMENSIONS = Object.freeze(['DATE', 'QUERY', 'PAGE', 'COUNTRY', 'DEVICE', 'SEARCH_APPEARANCE', 'HOUR', 'BRANDED_CLASSIFICATION']);
export const GSC_SEARCH_TYPES = Object.freeze(['WEB', 'IMAGE', 'VIDEO', 'NEWS', 'DISCOVER', 'GOOGLE_NEWS', 'WEB_MULTIMODAL']);
export const GSC_AGGREGATION_TYPES = Object.freeze(['AUTO', 'BY_PROPERTY', 'BY_PAGE', 'BY_NEWS_SHOWCASE_PANEL']);
export const GSC_DATA_STATES = Object.freeze(['DATA_STATE_UNSPECIFIED', 'FINAL', 'ALL', 'HOURLY_ALL']);
export const GSC_FILTER_DIMENSIONS = Object.freeze(['QUERY', 'PAGE', 'COUNTRY', 'DEVICE', 'SEARCH_APPEARANCE', 'BRANDED_CLASSIFICATION']);
export const GSC_FILTER_OPERATORS = Object.freeze(['EQUALS', 'NOT_EQUALS', 'CONTAINS', 'NOT_CONTAINS', 'INCLUDING_REGEX', 'EXCLUDING_REGEX']);
export const GSC_FILTER_GROUP_TYPES = Object.freeze(['AND']);
export const GSC_ROW_LIMIT_MAX = 25000;
export const GSC_ROW_LIMIT_DEFAULT = 1000;
export const GSC_ROW_CEILING = 50000;
export const GSC_INSPECTION_QUOTA_NOTE = 'URL Inspection is capped at 2,000 calls per DAY and 600 per minute PER SITE — that is the property owner\'s own quota, so never loop it over a sitemap. Inspect the handful of URLs the question is about.';
export const GSC_PERFORMANCE_CAVEATS = 'FOUR THINGS THAT MAKE THESE NUMBERS NOT A TOTAL, and all four must be repeated when reporting them: (1) rows are the TOP ones, not every row; (2) ANONYMISED QUERIES ARE WITHHELD, so clicks summed per query will NOT equal the property total; (3) the default dataState FINAL lags roughly 2-3 days, and dataState ALL returns fresh partial data that WILL still change; (4) THE ROW SET IS CAPPED — read the `truncation` field, which states which of the three states this answer is in. Search Console keeps 16 months of history.';
export const GSC_OUTAGE_SENTENCE = 'Google Search Console did not answer in time, so this could not be read. Nothing was changed. Try again in a minute; if it keeps happening, ask for a shorter date range.';
const GSC_READ_POST_RE = /(\/searchAnalytics\/query|^v1\/urlInspection\/index:inspect)$/;

/**
 * Where the caller is in a result and whether it is complete. Google publishes no total and no page token, so the row
 * count against the limit is the only signal. `hasMore` is NEVER true: at rowCount === rowLimit the API cannot tell
 * "exactly this many" from "more", so it is null and the next startRow is offered.
 */
export function gscTruncation({ rowCount = 0, rowLimit = GSC_ROW_LIMIT_DEFAULT, startRow = 0, rowLimitDefaulted = false } = {}) {
  const n = Number(rowCount) || 0, lim = Number(rowLimit) || GSC_ROW_LIMIT_DEFAULT, start = Number(startRow) || 0;
  const ceilingReached = start + n >= GSC_ROW_CEILING;
  const ceiling = ceilingReached ? ` Search Console exposes a maximum of ${GSC_ROW_CEILING.toLocaleString('en-US')} rows per day per search type, so paging past it returns nothing regardless of how much data the property holds.` : '';
  if (n === 0 && start > 0) return { hasMore: false, nextStartRow: null, ceilingReached, truncation: `Page complete: startRow ${start} returned no rows, which is Google's documented end-of-pages answer.${ceiling}` };
  if (n < lim) return { hasMore: false, nextStartRow: null, ceilingReached, truncation: `Complete: all ${n} row(s) for this query were returned — fewer than the ${lim} requested, which is Google's own test for "you have retrieved all the data".${ceiling}` };
  return { hasMore: null, nextStartRow: start + n, ceilingReached,
    truncation: (rowLimitDefaulted
      ? `CAPPED AND POSSIBLY INCOMPLETE. No rowLimit was passed, so GOOGLE'S DEFAULT OF ${lim} applied and exactly ${lim} rows came back — which is what a truncated result looks like.`
      : `POSSIBLY INCOMPLETE. You asked for ${lim} rows and got exactly ${lim}.`)
      + ` Whether more rows exist CANNOT be told from this response. Call again with startRow=${start + n} and the same rowLimit; a zero-row answer means there were no more.${ceiling}` };
}

/** A property is "sc-domain:example.com" or an exact URL-prefix with scheme and trailing slash. A bare domain is refused. */
export function gscSiteUrl(v) {
  const s = str(v);
  if (!s) throw inputError('siteUrl is required — "sc-domain:example.com" (a Domain property) or the exact URL-prefix property including its scheme and trailing slash, e.g. "https://example.com/".');
  if (/^sc-domain:/i.test(s)) return `sc-domain:${s.slice(10).trim().toLowerCase()}`;
  if (/^https?:\/\//i.test(s)) return s.endsWith('/') ? s : `${s}/`;
  throw inputError(`"${s}" is not a Search Console property. It must be either "sc-domain:${s.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}" for a Domain property, or a full URL-prefix property including the scheme and trailing slash (e.g. "https://${s}/"). These are DIFFERENT properties; list the sites to see the exact strings.`);
}
/** The property lives in the PATH, so the whole string is percent-encoded (encodeURIComponent, never encodeURI). */
export const gscPath = (siteUrl) => encodeURIComponent(gscSiteUrl(siteUrl));

/** YYYY-MM-DD (Pacific time). GA4's relative forms ("28daysAgo") are refused by name. */
export function gscDate(v, label) {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw inputError(`${label} must be an exact YYYY-MM-DD date (Search Console dates are in Pacific time). "${s || '(empty)'}" is not one — relative forms like "28daysAgo" are NOT accepted by Search Console.`);
  return s;
}

/** dimensionFilterGroups — every field is a closed enum, so the whole structure is validated. */
export function gscFilterGroups(v) {
  if (v == null) return null;
  const groups = Array.isArray(v) ? v : [v];
  return groups.map((g, gi) => {
    if (!g || typeof g !== 'object') throw inputError(`dimensionFilterGroups[${gi}] must be an object like {"groupType":"and","filters":[{"dimension":"query","operator":"contains","expression":"buy"}]}.`);
    const filters = Array.isArray(g.filters) ? g.filters : (g.filters ? [g.filters] : []);
    if (!filters.length) throw inputError(`dimensionFilterGroups[${gi}] has no filters. Each group needs at least one {dimension, operator, expression}.`);
    return {
      groupType: pickEnum(`dimensionFilterGroups[${gi}].groupType`, g.groupType || 'AND', GSC_FILTER_GROUP_TYPES),
      filters: filters.map((f, fi) => {
        if (!f || typeof f !== 'object') throw inputError(`dimensionFilterGroups[${gi}].filters[${fi}] must be an object {dimension, operator, expression}.`);
        const dimension = pickEnum(`dimensionFilterGroups[${gi}].filters[${fi}].dimension`, f.dimension, GSC_FILTER_DIMENSIONS, { required: true });
        const operator = pickEnum(`dimensionFilterGroups[${gi}].filters[${fi}].operator`, f.operator || 'CONTAINS', GSC_FILTER_OPERATORS);
        const expression = str(f.expression);
        if (!expression) throw inputError(`dimensionFilterGroups[${gi}].filters[${fi}].expression is empty. Search Console matches an empty expression literally, so this filter would return no rows at all — drop the filter instead.`);
        return { dimension, operator, expression };
      }),
    };
  });
}

/** The whole searchAnalytics.query body, built and validated in one pure function. */
export function gscPerformanceBody(input = {}) {
  const b = input || {};
  const body = { startDate: gscDate(b.startDate, 'startDate'), endDate: gscDate(b.endDate, 'endDate') };
  if (body.startDate > body.endDate) throw inputError(`startDate ${body.startDate} is after endDate ${body.endDate}. Both dates are INCLUSIVE.`);
  const dims = (Array.isArray(b.dimensions) ? b.dimensions : (b.dimensions ? [b.dimensions] : [])).map((d, i) => pickEnum(`dimensions[${i}]`, d, GSC_DIMENSIONS, { required: true }));
  const seen = new Set();
  for (const d of dims) { if (seen.has(d)) throw inputError(`dimensions contains ${d} twice. Each dimension may appear once.`); seen.add(d); }
  if (dims.length) body.dimensions = dims;
  const type = pickEnum('type', b.type || b.searchType, GSC_SEARCH_TYPES);
  if (type) body.type = type;
  const agg = pickEnum('aggregationType', b.aggregationType, GSC_AGGREGATION_TYPES);
  if (agg) body.aggregationType = agg;
  const ds = pickEnum('dataState', b.dataState, GSC_DATA_STATES);
  if (ds) body.dataState = ds;
  const groups = gscFilterGroups(b.dimensionFilterGroups);
  if (groups) body.dimensionFilterGroups = groups;
  if (b.rowLimit != null) {
    const n = Number(b.rowLimit);
    if (!Number.isFinite(n) || n < 1 || n > GSC_ROW_LIMIT_MAX) throw inputError(`rowLimit must be between 1 and ${GSC_ROW_LIMIT_MAX} (Google's own bound). Got ${b.rowLimit}.`);
    body.rowLimit = Math.floor(n);
  }
  if (b.startRow != null) {
    const n = Number(b.startRow);
    if (!Number.isFinite(n) || n < 0) throw inputError(`startRow must be a non-negative number (zero-based). Got ${b.startRow}.`);
    if (n >= GSC_ROW_CEILING) throw inputError(`startRow ${Math.floor(n)} is past Search Console's ${GSC_ROW_CEILING.toLocaleString('en-US')}-row ceiling, so Google would answer zero rows — which reads as an empty property. Narrow the date range or add filters instead.`);
    if (n > 0 && b.rowLimit == null) throw inputError('startRow was given without rowLimit — pass the SAME rowLimit you used for the first page, or the pages overlap.');
    body.startRow = Math.floor(n);
  }
  return body;
}

/** Join Google's parallel `keys` array to the requested dimensions; the four metrics become numbers. */
export function gscRows(data, dimensions = []) {
  const dims = Array.isArray(dimensions) ? dimensions : [];
  return (data?.rows || []).map((r) => {
    const o = {};
    (r.keys || []).forEach((k, i) => { o[(dims[i] || `key${i}`).toLowerCase()] = k; });
    o.clicks = Number(r.clicks || 0);
    o.impressions = Number(r.impressions || 0);
    o.ctr = Number(r.ctr || 0);
    o.position = Number(r.position || 0);
    return o;
  });
}

export const GSC_PRESETS = {
  questions: { label: 'questions', re: '^(who|what|when|where|why|how|which|can|could|should|would|will|do|does|did|is|are|was|were|has|have)\\b', action: 'add this question as a heading or FAQ on that page and answer it directly underneath' },
  ai_prompts: { label: 'AI-style prompts', re: '^(give me|show me|help me|explain|list)\\b', action: 'answer this prompt directly near the top of that page, in one or two plain sentences' },
  long_tail: { label: 'long-tail (4+ words)', re: '^(?:\\S+\\s+){3,}\\S+$', action: 'work this exact phrasing into a heading or FAQ on that page' },
  how_to: { label: 'how-to and guides', re: '\\b(how to|guide|tutorial|step by step)\\b', action: 'add a short numbered how-to section on that page' },
  comparisons: { label: 'comparisons', re: '\\b(vs|versus|compare|alternative)\\b', action: 'add or sharpen a comparison section or page that answers this head to head' },
  pricing: { label: 'pricing', re: '\\b(price|pricing|cost|costs)\\b', action: 'state the price plainly on that page, with a one-line answer under a pricing heading' },
  best_of: { label: 'best-of', re: '\\b(best|top|better|cheapest|recommended)\\b', action: 'add a direct "best for" answer or list on that page' },
  troubleshooting: { label: 'troubleshooting', re: '\\b(problem|issue|fix|error|not working)\\b', action: 'add a fix-it FAQ entry on that page with the direct answer' },
  definitions: { label: 'definitions', re: '\\b(meaning of|definition|define|means?)\\b', action: 'add a one-sentence definition under a heading that repeats the term' },
};
export const GSC_PRESET_NAMES = Object.keys(GSC_PRESETS);
export const GSC_OPP_MIN_IMPRESSIONS = 30;
export const GSC_OPP_MAX_CTR = 0.02;

/** Merge a preset's regex filter into the input (existing filters kept, ANDed in the first group). */
export function applyGscPreset(input) {
  const b = { ...(input || {}) };
  if (b.preset == null || b.preset === '') { delete b.preset; return { input: b, preset: null }; }
  const key = String(b.preset).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const p = GSC_PRESETS[key];
  if (!p) throw inputError(`preset "${b.preset}" is not one of: ${GSC_PRESET_NAMES.join(', ')}.`);
  delete b.preset;
  const groups = Array.isArray(b.dimensionFilterGroups) ? b.dimensionFilterGroups.map((g) => ({ ...g, filters: [...(g.filters || [])] })) : [];
  if (!groups.length) groups.push({ filters: [] });
  groups[0].filters.push({ dimension: 'query', operator: 'includingRegex', expression: p.re });
  b.dimensionFilterGroups = groups;
  if (!b.dimensions || (Array.isArray(b.dimensions) && !b.dimensions.length)) b.dimensions = ['query', 'page'];
  return { input: b, preset: key };
}

/** Sort by impressions and flag high-impression / low-CTR rows (top quartile and ≥30 impressions, CTR under 2%). */
export function flagGscRows(rows, presetKey) {
  const p = GSC_PRESETS[presetKey];
  const sorted = [...(rows || [])].sort((a, b) => b.impressions - a.impressions);
  const imps = sorted.map((r) => r.impressions).sort((a, b) => a - b);
  const q3 = imps.length ? imps[Math.min(imps.length - 1, Math.floor(imps.length * 0.75))] : 0;
  const floor = Math.max(GSC_OPP_MIN_IMPRESSIONS, q3);
  let flagged = 0;
  const out = sorted.map((r) => {
    if (r.impressions >= floor && r.ctr < GSC_OPP_MAX_CTR) {
      flagged++;
      return { ...r, opportunity: `HIGH IMPRESSIONS, LOW CTR — ${p ? p.action : 'answer this query directly'}${r.page ? ` (page: ${r.page})` : ''}` };
    }
    return r;
  });
  return { rows: out, flagged, impressionsFloor: floor };
}

/** Sitemap rows arrive with int64-as-string counts; normalised once so "9" > "10" never happens. */
export const gscSitemapRow = (s = {}) => ({
  path: s.path || null, type: s.type || null, lastSubmitted: s.lastSubmitted || null, lastDownloaded: s.lastDownloaded || null,
  isPending: !!s.isPending, isSitemapsIndex: !!s.isSitemapsIndex,
  errors: Number(s.errors || 0), warnings: Number(s.warnings || 0),
  contents: (s.contents || []).map((c) => ({ type: c.type || null, submitted: Number(c.submitted || 0), indexed: Number(c.indexed || 0) })),
});

/** @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, retry?: object, base?: string}} config */
export function createSearchConsoleClient(config = {}) {
  const base = config.base || GSC_BASE;
  async function call(method, path, body) {
    const tok = await resolveCredential(config, 'google_search_console');
    if (!tok) throw notConnected('google_search_console', 'No Search Console access token — pass `accessToken` (an OAuth token with the webmasters scope).');
    const send = (timeoutMs) => httpRequest({ fetch: config.fetch, method, url: `${base}/${path}`, headers: { authorization: `Bearer ${tok}` }, json: body, timeoutMs });
    let r;
    if (method === 'GET' || (method === 'POST' && GSC_READ_POST_RE.test(path))) {
      r = await readRetried(send, { outage: (st) => new AnalyticsError(GSC_OUTAGE_SENTENCE, { status: 503, kind: 'vendor_outage', vendorStatus: st }), ...(config.retry || {}) });
    } else {
      try { r = await send(45_000); } catch (e) { if (isTransient(e)) throw new AnalyticsError('Google Search Console did not answer, so it could not be confirmed whether this change was saved. List it first to check before trying again.', { status: 504, kind: 'vendor_outage' }); throw e; }
    }
    if (r.status >= 400) {
      const g = (r.data && r.data.error) || {};
      if (r.status === 403) throw new AnalyticsError(`Google Search Console refused this property: ${g.message || 'no access'}. The connected Google account must be a verified owner or user of it — check Search Console ▸ Settings ▸ Users and permissions.`, { status: 403, kind: 'forbidden' });
      if (r.status === 404) throw new AnalyticsError(`Google Search Console has no such property or sitemap: ${g.message || path}. "https://example.com/" and "sc-domain:example.com" are DIFFERENT properties.`, { status: 404, kind: 'notfound' });
      if (r.status === 429) throw new AnalyticsError(`Google Search Console rate limit reached: ${g.message || 'quota exceeded'}. This is a quota, not a permission. ${GSC_INSPECTION_QUOTA_NOTE}`, { status: 429, kind: 'throttled' });
      if (r.status === 401) throw new AnalyticsError(`Google Search Console rejected the access token: ${g.message || 'unauthenticated'}.`, { status: 401, kind: 'auth', connector: 'google_search_console' });
      throw new AnalyticsError(`Google Search Console: ${g.message || 'request failed'}`, { status: r.status, kind: r.status < 500 ? 'badrequest' : 'vendor' });
    }
    return r.data;
  }

  async function listSites() {
    const d = await call('GET', 'webmasters/v3/sites');
    return (d?.siteEntry || []).map((s) => ({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel || null }));
  }

  /** searchAnalytics.query with presets, truncation state and the four caveats. */
  async function performance(input = {}) {
    const { input: b, preset: presetKey } = applyGscPreset(input);
    const siteUrl = gscSiteUrl(b.siteUrl || b.site);
    const body = gscPerformanceBody(b);
    const d = await call('POST', `webmasters/v3/sites/${gscPath(siteUrl)}/searchAnalytics/query`, body);
    let rows = gscRows(d, body.dimensions || []);
    let presetInfo = null;
    if (presetKey) { const f = flagGscRows(rows, presetKey); rows = f.rows; presetInfo = { preset: presetKey, flagged: f.flagged, impressionsFloor: f.impressionsFloor }; }
    const rowTotals = rows.reduce((a, r) => ({ clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions }), { clicks: 0, impressions: 0 });
    const rowLimitDefaulted = body.rowLimit == null;
    const rowLimit = body.rowLimit ?? GSC_ROW_LIMIT_DEFAULT;
    const startRow = body.startRow ?? 0;
    return {
      siteUrl, rows, rowCount: rows.length, rowLimit, rowLimitDefaulted, startRow,
      ...gscTruncation({ rowCount: rows.length, rowLimit, startRow, rowLimitDefaulted }),
      dimensions: body.dimensions || [], type: body.type || 'WEB', dataState: body.dataState || 'FINAL',
      startDate: body.startDate, endDate: body.endDate,
      rowTotals,
      ...(presetInfo ? { presetInfo } : {}),
      filtered: !!body.dimensionFilterGroups,
      ...(d?.responseAggregationType ? { responseAggregationType: d.responseAggregationType } : {}),
      ...(d?.metadata?.firstIncompleteDate ? { firstIncompleteDate: d.metadata.firstIncompleteDate } : {}),
      ...(d?.metadata?.firstIncompleteHour ? { firstIncompleteHour: d.metadata.firstIncompleteHour } : {}),
      caveats: GSC_PERFORMANCE_CAVEATS,
    };
  }

  /** URL inspection — the URL must sit under the property. */
  async function inspectUrl(input = {}) {
    const siteUrl = gscSiteUrl(input.siteUrl || input.site);
    const inspectionUrl = str(input.inspectionUrl || input.url);
    if (!inspectionUrl) throw inputError('inspectionUrl is required — the full URL of the page to inspect.');
    if (!/^https?:\/\//i.test(inspectionUrl)) throw inputError(`"${inspectionUrl}" is not a full URL. URL inspection takes the complete address including the scheme.`);
    if (/^https?:\/\//i.test(siteUrl) && !inspectionUrl.startsWith(siteUrl.replace(/\/$/, ''))) throw inputError(`${inspectionUrl} is not under the property ${siteUrl}. Pick the property that covers this URL.`);
    const d = await call('POST', 'v1/urlInspection/index:inspect', { inspectionUrl, siteUrl, ...(input.languageCode ? { languageCode: String(input.languageCode) } : {}) });
    const r = d?.inspectionResult || {};
    const idx = r.indexStatusResult || {};
    return {
      siteUrl, inspectionUrl, verdict: idx.verdict || null, coverageState: idx.coverageState || null,
      robotsTxtState: idx.robotsTxtState || null, indexingState: idx.indexingState || null, pageFetchState: idx.pageFetchState || null,
      lastCrawlTime: idx.lastCrawlTime || null, crawledAs: idx.crawledAs || null,
      googleCanonical: idx.googleCanonical || null, userCanonical: idx.userCanonical || null,
      sitemap: idx.sitemap || [], referringUrls: idx.referringUrls || [],
      richResults: r.richResultsResult ? { verdict: r.richResultsResult.verdict, detectedItems: r.richResultsResult.detectedItems || [] } : null,
      mobileUsability: r.mobileUsabilityResult ? { verdict: r.mobileUsabilityResult.verdict, issues: r.mobileUsabilityResult.issues || [] } : null,
      inspectionResultLink: r.inspectionResultLink || null, quota: GSC_INSPECTION_QUOTA_NOTE,
    };
  }

  async function sitemaps(input = {}) {
    const siteUrl = gscSiteUrl(input.siteUrl || input.site);
    const feedpath = str(input.feedpath || input.sitemapUrl);
    if (feedpath) {
      const d = await call('GET', `webmasters/v3/sites/${gscPath(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`);
      return { siteUrl, sitemaps: [gscSitemapRow(d)], count: 1 };
    }
    const d = await call('GET', `webmasters/v3/sites/${gscPath(siteUrl)}/sitemaps`);
    const rows = (d?.sitemap || []).map(gscSitemapRow);
    return { siteUrl, sitemaps: rows, count: rows.length };
  }

  return { call, listSites, performance, inspectUrl, sitemaps };
}
