
import { AnalyticsError, httpRequest, inputError, resolveCredential, notConnected } from '../http.js';
import { normalizeAdRow, AD_PLATFORMS } from '../normalize.js';

export const TIKTOK_ADS_BASE = 'https://business-api.tiktok.com/open_api/v1.3';
export const TIKTOK_OPEN_BASE = 'https://open.tiktokapis.com/v2';
export const TT_DATA_LEVELS = { campaign: 'AUCTION_CAMPAIGN', adgroup: 'AUCTION_ADGROUP', ad: 'AUCTION_AD', advertiser: 'AUCTION_ADVERTISER' };
export const TT_REPORT_TYPES = ['BASIC', 'AUDIENCE', 'PLAYABLE_MATERIAL', 'CATALOG'];
export const TT_PAGE_SIZE_MAX = 1000;

export const TIKTOK_ERROR_CLASSES = {
  40100: { kind: 'throttled', status: 429, msg: 'TikTok is rate-limiting this app. The connection is fine — retry more slowly, do not reconnect.' },
  40001: { kind: 'auth', status: 401, msg: 'TikTok rejected the access token. Reconnect TikTok Ads.' },
  40105: { kind: 'auth', status: 401, msg: 'TikTok access token is invalid or expired. Reconnect TikTok Ads.' },
  40002: { kind: 'input', status: 400, msg: null },
};
/** Classify an envelope. `ok` is code===0. An unknown code is a refusal (400), not an outage. */
export function tiktokAdsClassify(body = {}) {
  const code = Number(body?.code ?? -1);
  if (code === 0) return { ok: true, code: 0 };
  const known = TIKTOK_ERROR_CLASSES[code];
  const raw = String(body?.message || '').trim();
  return { ok: false, code, kind: known?.kind || 'vendor_refusal', status: known?.status || 400, message: known?.msg && !raw ? known.msg : (raw || known?.msg || `TikTok error ${code}`), requestId: body?.request_id || null };
}

/** Bounded page / page size (TikTok: page default 1; page_size 1–1000). */
export const ttReportPage = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 ? n : 1; };
export const ttReportPageSize = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 ? Math.min(n, TT_PAGE_SIZE_MAX) : 100; };

/** Paging state in words: a partial report's totals computed from its rows alone are WRONG. */
export function ttPaging(pageInfo = {}, rowsLen = 0, askedPage = 1) {
  const total = Number(pageInfo.total_number), pages = Number(pageInfo.total_page);
  const page = Number(pageInfo.page) || askedPage;
  const more = Number.isFinite(pages) && pages > page;
  return { page, totalRows: Number.isFinite(total) ? total : null, totalPages: Number.isFinite(pages) ? pages : null, hasMore: more,
    ...(more ? { truncationNote: `PARTIAL REPORT — page ${page} of ${pages}${Number.isFinite(total) ? ` (${rowsLen} of ${total} rows)` : ''}. Totals from these rows alone are WRONG; ask for the next page.` } : {}) };
}

/**
 * @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, adsBase?: string, openBase?: string}} config
 *   `accessToken` is the Marketing API token (Access-Token header) for ads; pass `displayToken` for organic reads.
 */
export function createTiktokClient(config = {}) {
  const adsBase = (config.adsBase || TIKTOK_ADS_BASE).replace(/\/+$/, '');
  const openBase = (config.openBase || TIKTOK_OPEN_BASE).replace(/\/+$/, '');

  async function ads(path, query) {
    const tok = await resolveCredential(config, 'tiktok_ads');
    if (!tok) throw notConnected('tiktok_ads', 'No TikTok Ads access token — pass `accessToken`.');
    const r = await httpRequest({ fetch: config.fetch, url: `${adsBase}${path}`, query, headers: { 'Access-Token': tok } });
    if (r.status >= 500) throw new AnalyticsError(`TikTok failed on its side (HTTP ${r.status}).`, { status: 502, kind: 'vendor' });
    const c = tiktokAdsClassify(r.data || {});
    if (!c.ok) throw new AnalyticsError(c.message, { status: c.status, kind: c.kind, vendorCode: c.code, requestId: c.requestId, ...(c.kind === 'auth' ? { connector: 'tiktok_ads' } : {}) });
    return r.data.data || {};
  }

  /** The synchronous integrated report, with its paging envelope. */
  async function report(input = {}) {
    const advertiserId = String(input.advertiserId || '').trim();
    if (!/^\d+$/.test(advertiserId)) throw inputError('advertiserId is required (numeric).');
    const level = String(input.level || 'campaign').toLowerCase();
    const LEVEL = TT_DATA_LEVELS[level];
    if (!LEVEL) throw inputError(`level must be one of ${Object.keys(TT_DATA_LEVELS).join(', ')}.`);
    const reportType = String(input.reportType || 'BASIC').trim().toUpperCase();
    if (!TT_REPORT_TYPES.includes(reportType)) throw inputError(`reportType must be one of ${TT_REPORT_TYPES.join(', ')}.`);
    const metrics = String(input.metrics || 'spend,impressions,clicks,ctr,cpc,cpm,conversion').split(',').map((s) => s.trim()).filter(Boolean);
    const dimensions = String(input.dimensions || `${level}_id`).split(',').map((s) => s.trim()).filter(Boolean);
    let filtering;
    if (input.filtering != null && input.filtering !== '') {
      try { filtering = typeof input.filtering === 'string' ? JSON.parse(input.filtering) : input.filtering; } catch { throw inputError('filtering must be TikTok\'s JSON array of filter objects; that string is not JSON.'); }
      if (!Array.isArray(filtering)) throw inputError('filtering must be an array of filter objects.');
    }
    const page = ttReportPage(input.page), pageSize = ttReportPageSize(input.pageSize);
    const d = await ads('/report/integrated/get/', {
      advertiser_id: advertiserId, report_type: reportType, data_level: LEVEL, ...(reportType === 'BASIC' ? {} : { service_type: 'AUCTION' }),
      dimensions: JSON.stringify(dimensions), metrics: JSON.stringify(metrics), start_date: input.startDate, end_date: input.endDate,
      page, page_size: pageSize, ...(filtering ? { filtering: JSON.stringify(filtering) } : {}),
    });
    const rows = d.list || [];
    return { advertiserId, level, reportType, rows, metrics, dimensions, pageSize, ...ttPaging(d.page_info || {}, rows.length, page) };
  }

  /** Cross-platform ads reader → normalized rows (TikTok's BASIC report carries no status or revenue). */
  async function readAds({ advertiserId, level = 'campaign', since, until } = {}) {
    const lvl = AD_PLATFORMS.tiktok_ads.levels[level];
    if (!lvl) throw inputError(`level must be one of ${Object.keys(AD_PLATFORMS.tiktok_ads.levels).join(', ')}.`);
    const d = await report({ advertiserId, level: lvl, startDate: since, endDate: until, pageSize: 200, metrics: `spend,impressions,clicks,conversion,frequency,reach,${lvl}_name` });
    const rows = (d.rows || []).map((r) => {
      const id = String(r.dimensions?.[`${lvl}_id`] || '');
      if (!id) return null;
      const m = r.metrics || {};
      return normalizeAdRow({ platform: 'tiktok_ads', level, id, name: m[`${lvl}_name`] || id, accountId: d.advertiserId, spend: m.spend, impressions: m.impressions, clicks: m.clicks, conversions: m.conversion ?? null, revenue: null, frequency: m.frequency });
    }).filter(Boolean);
    const notes = [];
    if (d.truncationNote) notes.push(d.truncationNote);
    if (rows.length) notes.push('TikTok: this report carries no status column, so a row\'s ACTIVE/PAUSED state is unknown here.');
    return { platform: 'tiktok_ads', accountId: d.advertiserId, level, rows, notes, conversions: AD_PLATFORMS.tiktok_ads.conversions };
  }

  /** Organic video metrics (Display API). → { [videoId]: {metrics, absent} }; a video TikTok did not return is absent. */
  async function videoMetrics(videoIds = []) {
    const tok = config.displayToken || await resolveCredential(config, 'tiktok', 'displayToken');
    if (!tok) throw notConnected('tiktok', 'No TikTok Display API token — pass `displayToken`.');
    const ids = [...new Set(videoIds.map(String).filter(Boolean))].slice(0, 20);
    const r = await httpRequest({ fetch: config.fetch, method: 'POST', url: `${openBase}/video/query/`, query: { fields: 'id,create_time,view_count,like_count,comment_count,share_count' }, headers: { authorization: `Bearer ${tok}` }, json: { filters: { video_ids: ids } } });
    const err = r.data?.error;
    if (r.status >= 400 || (err && err.code && err.code !== 'ok')) {
      const status = r.status === 401 || err?.code === 'access_token_invalid' ? 401 : r.status === 429 || err?.code === 'rate_limit_exceeded' ? 429 : r.status >= 500 ? 502 : 400;
      throw new AnalyticsError(`TikTok: ${err?.message || 'request failed'}`, { status, kind: status === 401 ? 'auth' : status === 429 ? 'throttled' : status === 502 ? 'vendor' : 'badrequest' });
    }
    const out = {};
    const vids = r.data?.data?.videos || [];
    for (const id of ids) {
      const v = vids.find((x) => String(x.id) === id);
      if (!v) { out[id] = { metrics: {}, absent: { views: 'TikTok returned nothing for this video id — still processing, or no longer on the connected account' } }; continue; }
      const metrics = {};
      for (const [ours, theirs] of [['views', 'view_count'], ['likes', 'like_count'], ['comments', 'comment_count'], ['shares', 'share_count']]) if (v[theirs] != null && Number.isFinite(Number(v[theirs]))) metrics[ours] = Number(v[theirs]);
      out[id] = { metrics, absent: {} };
    }
    return out;
  }

  return { ads, report, readAds, videoMetrics };
}
