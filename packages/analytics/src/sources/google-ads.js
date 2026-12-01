
import { AnalyticsError, httpRequest, isTransient, inputError, resolveCredential, notConnected } from '../http.js';
import { normalizeAdRow, AD_PLATFORMS } from '../normalize.js';

export const GADS_VERSION = 'v26';
export const GADS_BASE = `https://googleads.googleapis.com/${GADS_VERSION}`;
/** Customer ids are dashless digits: 123-456-7890 → 1234567890. */
export const gadsCid = (s) => String(s || '').replace(/[^0-9]/g, '');
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The GAQL for one level and window. Dates are validated (they are interpolated into the query). */
export function gadsReportQuery({ level = 'campaign', since, until, limit = 100 } = {}) {
  const res = AD_PLATFORMS.google_ads.levels[level];
  if (!res) throw inputError(`level must be one of ${Object.keys(AD_PLATFORMS.google_ads.levels).join(', ')}.`);
  if (!ISO.test(String(since)) || !ISO.test(String(until))) throw inputError('since and until must be YYYY-MM-DD.');
  const sel = {
    campaign: 'campaign.id, campaign.name, campaign.status, campaign.campaign_budget, campaign_budget.amount_micros',
    ad_group: 'ad_group.id, ad_group.name, ad_group.status, campaign.id, campaign.name',
    ad_group_ad: 'ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.status, ad_group.id, ad_group.name',
  }[res];
  const n = Math.max(1, Math.min(Number(limit) || 100, 10000));
  return `SELECT ${sel}, customer.currency_code, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM ${res} WHERE segments.date BETWEEN '${since}' AND '${until}' ORDER BY metrics.cost_micros DESC LIMIT ${n}`;
}

/** One googleAds:search result row → the normalized ad row. */
export function gadsRowToAdRow(r, { level = 'campaign', customerId = '' } = {}) {
  const res = AD_PLATFORMS.google_ads.levels[level];
  const m = r.metrics || {};
  const node = res === 'campaign' ? r.campaign : res === 'ad_group' ? r.adGroup : (r.adGroupAd?.ad || {});
  const id = String(node?.id || '');
  if (!id) return null;
  return normalizeAdRow({
    platform: 'google_ads', level, id, accountId: customerId, currency: r.customer?.currencyCode || '',
    name: node.name || (res === 'ad_group_ad' ? `${r.adGroup?.name || 'ad'} · ad ${id}` : id),
    status: (res === 'ad_group_ad' ? r.adGroupAd?.status : node.status) || null,
    spend: m.costMicros != null ? Number(m.costMicros) / 1e6 : null, impressions: m.impressions, clicks: m.clicks,
    conversions: m.conversions ?? null, revenue: m.conversionsValue ?? null,
    dailyBudget: r.campaignBudget?.amountMicros != null ? Number(r.campaignBudget.amountMicros) / 1e6 : null,
    parentId: res === 'ad_group_ad' ? String(r.adGroup?.id || '') : (res === 'ad_group' ? String(r.campaign?.id || '') : null),
  });
}

function gadsError(r) {
  const e = (r.data && (r.data.error || r.data[0]?.error)) || {};
  const detail = e.details?.[0]?.errors?.[0];
  const code = detail?.errorCode ? Object.values(detail.errorCode)[0] : null;
  const msg = detail?.message || e.message || 'request failed';
  if (r.status === 401) return new AnalyticsError(`Google Ads rejected the access token: ${msg}`, { status: 401, kind: 'auth', connector: 'google_ads' });
  if (r.status === 403) return new AnalyticsError(`Google Ads refused this customer: ${msg}${code ? ` (${code})` : ''}. Check that the login has access to the account (and send login-customer-id when it is reached through a manager).`, { status: 403, kind: 'forbidden', vendorCode: code });
  if (r.status === 429 || code === 'RESOURCE_EXHAUSTED') return new AnalyticsError(`Google Ads quota reached: ${msg}. This is a quota, not a broken connection.`, { status: 429, kind: 'throttled' });
  return new AnalyticsError(`Google Ads: ${msg}${code ? ` (${code})` : ''}`, { status: r.status >= 500 ? 502 : 400, kind: r.status >= 500 ? 'vendor' : 'badrequest', vendorCode: code });
}

/**
 * @param {{accessToken?: string, developerToken?: string, loginCustomerId?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, base?: string}} config
 */
export function createGoogleAdsClient(config = {}) {
  const base = (config.base || GADS_BASE).replace(/\/+$/, '');
  async function headers() {
    const tok = await resolveCredential(config, 'google_ads');
    if (!tok) throw notConnected('google_ads', 'No Google Ads access token — pass `accessToken`.');
    const h = { authorization: `Bearer ${tok}` };
    if (config.developerToken) h['developer-token'] = String(config.developerToken);
    const lc = gadsCid(config.loginCustomerId || '');
    if (lc) h['login-customer-id'] = lc;
    return h;
  }
  /** Paged GAQL search (up to `max` rows). */
  async function search(customerId, query, { max = 2000 } = {}) {
    const cid = gadsCid(customerId);
    if (!cid) throw inputError('customerId is required (digits, dashes optional).');
    const h = await headers();
    const out = [];
    let pageToken = '';
    do {
      const ask = (ms) => httpRequest({ fetch: config.fetch, method: 'POST', url: `${base}/customers/${cid}/googleAds:search`, headers: h, json: { query, ...(pageToken ? { pageToken } : {}) }, timeoutMs: ms });
      let r;
      try { r = await ask(30000); } catch (e) { if (!isTransient(e)) throw e; r = await ask(60000); }
      if (r.status >= 400) throw gadsError(r);
      for (const row of (r.data?.results || [])) out.push(row);
      pageToken = r.data?.nextPageToken || '';
    } while (pageToken && out.length < max);
    return out;
  }
  /** Cross-platform ads reader → normalized rows. */
  async function readAds({ customerId, level = 'campaign', since, until, limit = 100 } = {}) {
    const cid = gadsCid(customerId);
    const results = await search(cid, gadsReportQuery({ level, since, until, limit }));
    const rows = results.map((r) => gadsRowToAdRow(r, { level, customerId: cid })).filter(Boolean);
    return { platform: 'google_ads', accountId: cid, level, rows, notes: [], conversions: AD_PLATFORMS.google_ads.conversions };
  }
  return { search, readAds };
}
