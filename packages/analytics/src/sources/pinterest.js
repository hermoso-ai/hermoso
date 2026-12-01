
import { AnalyticsError, httpRequest, inputError, resolveCredential, notConnected } from '../http.js';
import { normalizeAdRow, AD_PLATFORMS } from '../normalize.js';

export const PIN_API = 'https://api.pinterest.com/v5';
export const PIN_GRANULARITY = ['TOTAL', 'DAY', 'HOUR', 'WEEK', 'MONTH'];
export const PIN_REPORT_LEVELS = { account: '', campaign: 'campaigns', adGroup: 'ad_groups', ad: 'ads' };
export const PIN_REPORT_ID_PARAM = { account: '', campaign: 'campaign_ids', adGroup: 'ad_group_ids', ad: 'ad_ids' };
export const PIN_REPORT_COLUMNS = ['CAMPAIGN_ID', 'CAMPAIGN_NAME', 'SPEND_IN_DOLLAR', 'PAID_IMPRESSION', 'CLICKTHROUGH_1', 'CTR', 'ECPC_IN_DOLLAR', 'TOTAL_CONVERSIONS'];
export const PIN_REPORT_COLUMNS_BY_LEVEL = {
  account: PIN_REPORT_COLUMNS, campaign: PIN_REPORT_COLUMNS,
  adGroup: ['AD_GROUP_ID', 'AD_GROUP_NAME', 'CAMPAIGN_ID', 'SPEND_IN_DOLLAR', 'PAID_IMPRESSION', 'CLICKTHROUGH_1', 'CTR', 'ECPC_IN_DOLLAR', 'TOTAL_CONVERSIONS'],
  ad: ['AD_ID', 'AD_NAME', 'AD_GROUP_ID', 'CAMPAIGN_ID', 'SPEND_IN_DOLLAR', 'PAID_IMPRESSION', 'CLICKTHROUGH_1', 'CTR', 'ECPC_IN_DOLLAR', 'TOTAL_CONVERSIONS'],
};
export const PIN_ORGANIC_METRICS = ['IMPRESSION', 'SAVE', 'PIN_CLICK', 'OUTBOUND_CLICK', 'TOTAL_REACTIONS', 'TOTAL_COMMENTS'];

/** Pinterest serialises arrays as comma-joined values. */
export function pinQs(o) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o || {})) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) { if (!v.length) continue; p.append(k, v.join(',')); } else p.append(k, String(v));
  }
  return p.toString();
}

/** Validate the window and build the path+query for one analytics report. */
export function pinAdsReportRequest({ adAccountId, level = 'campaign', ids = [], since, until, granularity = 'TOTAL', columns, clickWindowDays } = {}, now = Date.now()) {
  if (!/^\d+$/.test(String(adAccountId || ''))) throw inputError('adAccountId is required (numeric).');
  if (!Object.prototype.hasOwnProperty.call(PIN_REPORT_LEVELS, level)) throw inputError(`Unknown Pinterest reporting level "${level}". Use: ${Object.keys(PIN_REPORT_LEVELS).join(', ')}.`);
  const g = String(granularity || 'TOTAL').toUpperCase();
  if (!PIN_GRANULARITY.includes(g)) throw inputError(`Unknown granularity "${granularity}". Pinterest accepts: ${PIN_GRANULARITY.join(', ')}.`);
  const iso = (d) => new Date(d).toISOString().slice(0, 10);
  const u = /^\d{4}-\d{2}-\d{2}$/.test(String(until || '')) ? String(until) : iso(now);
  const s = /^\d{4}-\d{2}-\d{2}$/.test(String(since || '')) ? String(since) : iso(now - 29 * 864e5);
  const span = Math.round((Date.parse(u) - Date.parse(s)) / 864e5);
  const back = Math.round((now - Date.parse(s)) / 864e5);
  if (g === 'HOUR' ? (span > 3 || back > 8) : (span > 90 || back > 90)) throw inputError(g === 'HOUR' ? 'At HOUR granularity Pinterest only serves the last 8 days, in windows of at most 3 days.' : 'Pinterest only serves the last 90 days of ad reporting, in windows of at most 90 days.');
  const idList = (Array.isArray(ids) ? ids : [ids]).map((x) => String(x || '').trim()).filter((x) => /^\d+$/.test(x)).slice(0, 250);
  if (PIN_REPORT_ID_PARAM[level] && !idList.length) throw inputError(`Pinterest requires ${PIN_REPORT_ID_PARAM[level]} at ${level} level — it publishes no all-of-them form at any sub-account level. Use level "account" for a whole-account total.`);
  const cols = (Array.isArray(columns) && columns.length ? columns.map(String) : PIN_REPORT_COLUMNS_BY_LEVEL[level]).slice(0, 30);
  const seg = PIN_REPORT_LEVELS[level];
  const q = { start_date: s, end_date: u, columns: cols, granularity: g, ...(clickWindowDays != null ? { click_window_days: clickWindowDays } : {}), ...(PIN_REPORT_ID_PARAM[level] ? { [PIN_REPORT_ID_PARAM[level]]: idList } : {}) };
  return { path: `/ad_accounts/${encodeURIComponent(adAccountId)}${seg ? `/${seg}` : ''}/analytics?${pinQs(q)}`, since: s, until: u, granularity: g, columns: cols, level };
}

function pinError(r) {
  const msg = String(r.data?.message || 'request failed').slice(0, 300);
  if (r.status === 401) return new AnalyticsError(`Pinterest rejected the access token: ${msg}`, { status: 401, kind: 'auth', connector: 'pinterest' });
  if (r.status === 403) return new AnalyticsError(`Pinterest refused this for the connected login: ${msg}`, { status: 403, kind: 'forbidden' });
  if (r.status === 404) return new AnalyticsError(`Pinterest has no such object: ${msg}`, { status: 404, kind: 'notfound' });
  if (r.status === 429) return new AnalyticsError(`Pinterest is rate-limiting this app: ${msg}`, { status: 429, kind: 'throttled' });
  return new AnalyticsError(`Pinterest: ${msg}`, { status: r.status >= 500 ? 502 : 400, kind: r.status >= 500 ? 'vendor' : 'badrequest' });
}

/** @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, base?: string}} config */
export function createPinterestClient(config = {}) {
  const base = (config.base || PIN_API).replace(/\/+$/, '');
  async function get(pathAndQuery) {
    const tok = await resolveCredential(config, 'pinterest');
    if (!tok) throw notConnected('pinterest', 'No Pinterest access token — pass `accessToken`.');
    const r = await httpRequest({ fetch: config.fetch, url: `${base}${pathAndQuery}`, headers: { authorization: `Bearer ${tok}` } });
    if (r.status >= 400) throw pinError(r);
    return r.data;
  }
  async function adsReport(input = {}) {
    const req = pinAdsReportRequest(input, input.now);
    const raw = await get(req.path);
    const rows = (Array.isArray(raw) ? raw : (raw?.items || [])).slice(0, 500);
    return { ...req, adAccountId: String(input.adAccountId), rows, count: rows.length, ...(rows.length ? {} : { note: 'Pinterest generated the report and it contains NO data — do not present zeros as measured performance.' }) };
  }
  /** Cross-platform ads reader at campaign level (`campaignIds` required) → normalized rows. */
  async function readAds({ adAccountId, campaignIds = [], since, until, currency = '' } = {}) {
    const d = await adsReport({ adAccountId, level: 'campaign', ids: campaignIds, since, until, granularity: 'TOTAL' });
    const rows = d.rows.map((r) => (r.CAMPAIGN_ID ? normalizeAdRow({ platform: 'pinterest_ads', level: 'campaign', id: r.CAMPAIGN_ID, name: r.CAMPAIGN_NAME, accountId: String(adAccountId), currency,
      spend: r.SPEND_IN_DOLLAR, impressions: r.PAID_IMPRESSION, clicks: r.CLICKTHROUGH_1, conversions: r.TOTAL_CONVERSIONS == null ? null : Number(r.TOTAL_CONVERSIONS), revenue: null }) : null)).filter(Boolean);
    return { platform: 'pinterest_ads', accountId: String(adAccountId), level: 'campaign', rows, notes: [], conversions: AD_PLATFORMS.pinterest_ads.conversions };
  }
  /** Organic Pin analytics → {metrics, absent}. A metric Pinterest omitted is absent, never 0. */
  async function pinMetrics(pinId, { since, until, now = Date.now() } = {}) {
    const end = until || new Date(now).toISOString().slice(0, 10);
    const start = since || new Date(now - 30 * 864e5).toISOString().slice(0, 10);
    const d = await get(`/pins/${encodeURIComponent(pinId)}/analytics?${pinQs({ start_date: start, end_date: end, metric_types: PIN_ORGANIC_METRICS })}`);
    const sum = d?.all?.summary_metrics || d?.summary_metrics || {};
    const metrics = {}, absent = {};
    for (const k of PIN_ORGANIC_METRICS) { if (sum[k] != null && Number.isFinite(Number(sum[k]))) metrics[k] = Number(sum[k]); else absent[k] = 'Pinterest returned no value for this metric on this Pin'; }
    return { metrics, absent };
  }
  return { get, adsReport, readAds, pinMetrics };
}
