
import { AnalyticsError, httpRequest, readRetried, inputError, resolveCredential, notConnected } from '../http.js';

export const YT_ANALYTICS_BASE = 'https://youtubeanalytics.googleapis.com/v2';
export const YT_DATA_BASE = 'https://www.googleapis.com/youtube/v3';
export const YT_ANALYTICS_ATTEMPTS = 3;
export const YT_ANALYTICS_BUDGET_MS = 30000;
export const YT_ANALYTICS_OUTAGE_SENTENCE = 'YouTube\'s analytics service had an error on its side, so these numbers could not be read. Nothing was changed. Try again in a few minutes, or ask for a shorter date range.';
export const ytAnalyticsOutageError = (vendorStatus = 0) => new AnalyticsError(YT_ANALYTICS_OUTAGE_SENTENCE, { status: 503, kind: 'vendor_outage', vendorStatus: Number(vendorStatus) || 0 });

/** Flatten columnHeaders + rows into named objects (numbers stay numbers). */
export function ytRows(data) {
  const cols = (data?.columnHeaders || []).map((c) => c.name);
  return (data?.rows || []).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
}

function ytError(r) {
  const g = r.data?.error || {};
  const reason = g.errors?.[0]?.reason || '';
  const msg = String(g.message || 'request failed').slice(0, 300);
  if (r.status === 401) return new AnalyticsError(`YouTube rejected the access token: ${msg}`, { status: 401, kind: 'auth', connector: 'youtube' });
  if (r.status === 403 && /quota/i.test(reason)) return new AnalyticsError(`YouTube quota exceeded: ${msg}. This is a quota, not a permission.`, { status: 429, kind: 'throttled' });
  if (r.status === 403) return new AnalyticsError(`YouTube refused this for the connected channel: ${msg}`, { status: 403, kind: 'forbidden' });
  return new AnalyticsError(`YouTube: ${msg}`, { status: r.status >= 500 ? 502 : 400, kind: r.status >= 500 ? 'vendor' : 'badrequest' });
}

/** @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, retry?: object, analyticsBase?: string, dataBase?: string}} config */
export function createYoutubeClient(config = {}) {
  const aBase = (config.analyticsBase || YT_ANALYTICS_BASE).replace(/\/+$/, '');
  const dBase = (config.dataBase || YT_DATA_BASE).replace(/\/+$/, '');
  async function tok() {
    const t = await resolveCredential(config, 'youtube');
    if (!t) throw notConnected('youtube', 'No YouTube access token — pass `accessToken` (yt-analytics.readonly).');
    return t;
  }

  /** reports.query. `ids` defaults to channel==MINE. */
  async function report({ ids = 'channel==MINE', startDate, endDate, metrics, dimensions, filters, sort, maxResults } = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(endDate))) throw inputError('startDate and endDate must be YYYY-MM-DD.');
    if (!metrics) throw inputError('metrics is required, e.g. "views,likes,comments,shares".');
    const t = await tok();
    const query = { ids, startDate, endDate, metrics: [].concat(metrics).join(','), ...(dimensions ? { dimensions: [].concat(dimensions).join(',') } : {}), ...(filters ? { filters } : {}), ...(sort ? { sort } : {}), ...(maxResults ? { maxResults } : {}) };
    const r = await readRetried((timeoutMs) => httpRequest({ fetch: config.fetch, url: `${aBase}/reports`, query, headers: { authorization: `Bearer ${t}` }, timeoutMs }),
      { attempts: YT_ANALYTICS_ATTEMPTS, budgetMs: YT_ANALYTICS_BUDGET_MS, outage: ytAnalyticsOutageError, ...(config.retry || {}) });
    if (r.status >= 400) throw ytError(r);
    return { rows: ytRows(r.data), columns: (r.data?.columnHeaders || []).map((c) => c.name) };
  }

  /**
   * One video's numbers → {metrics, absent, gone?}. Analytics first; when Analytics has no row yet (it lags up to ~48h)
   * the Data API's public statistics are used; a video the Data API no longer returns (past the young window) is gone.
   */
  async function videoMetrics(videoId, { publishedAt, now = Date.now() } = {}) {
    const end = new Date(now).toISOString().slice(0, 10);
    const start = new Date(Number(publishedAt || now) - 864e5).toISOString().slice(0, 10);
    const { rows } = await report({ startDate: start, endDate: end, filters: `video==${videoId}`, metrics: 'views,likes,comments,shares,estimatedMinutesWatched,averageViewPercentage' });
    const pickNums = (src, names) => Object.fromEntries(names.filter((k) => src[k] != null && Number.isFinite(Number(src[k]))).map((k) => [k, Number(src[k])]));
    if (rows[0]) return { metrics: pickNums(rows[0], ['views', 'likes', 'comments', 'shares', 'estimatedMinutesWatched', 'averageViewPercentage']), absent: {} };
    const young = now - Number(publishedAt || 0) < 3 * 864e5;
    const t = await tok();
    const r = await httpRequest({ fetch: config.fetch, url: `${dBase}/videos`, query: { part: 'statistics', id: videoId }, headers: { authorization: `Bearer ${t}` } });
    if (r.status >= 400) { if (!young) return { metrics: {}, absent: { views: `YouTube refused the statistics read: ${String(r.data?.error?.message || 'unknown').slice(0, 120)}` } }; }
    else {
      const st = r.data?.items?.[0]?.statistics;
      if (st) return { metrics: Object.fromEntries([['views', st.viewCount], ['likes', st.likeCount], ['comments', st.commentCount]].filter(([, v]) => v != null).map(([k, v]) => [k, Number(v)])), absent: { shares: 'YouTube publishes no share count outside Analytics, and Analytics has no row for this video yet' } };
      if (!young && Array.isArray(r.data?.items) && !r.data.items.length) return { metrics: {}, absent: { views: 'YouTube no longer returns this video (deleted, or private to another channel)' }, gone: true };
    }
    return { metrics: {}, absent: Object.fromEntries(['views', 'likes', 'comments', 'shares'].map((k) => [k, 'YouTube Analytics has not reported on this video yet (it lags up to ~48h after upload)'])) };
  }

  return { report, videoMetrics };
}
