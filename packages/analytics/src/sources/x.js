
import { hooks } from '@hermoso/core';
import { AnalyticsError, httpRequest, inputError, resolveCredential, notConnected } from '../http.js';

export const X_API = 'https://api.x.com/2';
export const X_ME_FIELDS = 'verified,verified_type,public_metrics,created_at,description,location,profile_image_url,protected';
export const X_PUBLIC_METRICS = { followers: ['followers_count'], following: ['following_count'], posts: ['post_count', 'tweet_count'], listed: ['listed_count'], media: ['media_count'], likesGiven: ['like_count'] };

const n = (v) => { const x = typeof v === 'string' ? Number(v.replace(/[, ]/g, '')) : Number(v); return Number.isFinite(x) && x >= 0 ? Math.floor(x) : null; };
const iso = (v) => { const t = Date.parse(String(v || '')); return Number.isFinite(t) ? t : null; };

/** The account-level half of a /2/users/me payload (`d` = response.data). */
export function xMeProfile(d) {
  const src = d?.public_metrics || null;
  const metrics = {}, absent = {};
  for (const [ours, names] of Object.entries(X_PUBLIC_METRICS)) {
    const hit = names.find((k) => src?.[k] != null);
    if (hit == null) absent[ours] = src ? `X returned none of ${names.join('/')} on this account — unknown, not zero.` : 'X returned no public_metrics for this account — unknown, not zero.';
    else metrics[ours] = Number(src[hit]);
  }
  return { id: d?.id || null, username: d?.username || null, name: d?.name || null, verified: d?.verified === true, verifiedType: d?.verified_type || null, protected: d?.protected === true,
    bio: d?.description || null, location: d?.location || null, avatar: d?.profile_image_url || null, createdAt: d?.created_at || null, metrics, ...(Object.keys(absent).length ? { absent } : {}) };
}

/** One /2/tweets?ids= row (with the author expansion) → the platform-reported numbers. */
export function pickXApiMetrics(t, users = []) {
  if (!t || !t.id) return { ok: false, reason: 'X returned no post for this id' };
  const m = t.public_metrics || {};
  const u = (users || []).find((x) => String(x.id) === String(t.author_id)) || {};
  return { ok: true, platform: 'x', postId: `x:${t.id}`, handle: String(u.username || '').toLowerCase(), postedAt: iso(t.created_at),
    views: n(m.impression_count), likes: n(m.like_count), comments: n(m.reply_count), shares: (n(m.retweet_count) ?? 0) + (n(m.quote_count) ?? 0), saves: n(m.bookmark_count) };
}
/** The {metrics, absent} pair post-performance stores, from one tweet object. */
export function xMetricRows(t) {
  if (!t || !t.id) return { metrics: {}, absent: { impressions: 'X returned no row for this post — missing data, not zero performance' } };
  const m = t.public_metrics || {};
  const metrics = {}, absent = {};
  for (const [ours, theirs] of [['impressions', 'impression_count'], ['likes', 'like_count'], ['replies', 'reply_count'], ['reposts', 'retweet_count'], ['quotes', 'quote_count'], ['bookmarks', 'bookmark_count']]) {
    if (m[theirs] != null && Number.isFinite(Number(m[theirs]))) metrics[ours] = Number(m[theirs]); else absent[ours] = 'X did not return this counter';
  }
  return { metrics, absent };
}

function xError(r) {
  const d = r.data || {};
  const msg = String(d.detail || d.title || d.errors?.[0]?.message || 'request failed').slice(0, 300);
  if (r.status === 401) return new AnalyticsError(`X rejected the access token: ${msg}`, { status: 401, kind: 'auth', connector: 'x' });
  if (r.status === 403) return new AnalyticsError(`X refused this for the connected account or app tier: ${msg}`, { status: 403, kind: 'forbidden' });
  if (r.status === 429) return new AnalyticsError(`X is rate-limiting this app: ${msg}`, { status: 429, kind: 'throttled', resetAt: r.headers?.['x-rate-limit-reset'] || null });
  if (r.status === 402) return new AnalyticsError(`X refused the read for the app's billing tier: ${msg}`, { status: 403, kind: 'forbidden', planGated: true });
  return new AnalyticsError(`X: ${msg}`, { status: r.status >= 500 ? 502 : 400, kind: r.status >= 500 ? 'vendor' : 'badrequest' });
}

/** @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, base?: string}} config */
export function createXClient(config = {}) {
  const base = (config.base || X_API).replace(/\/+$/, '');
  async function get(path, query, op) {
    const tok = await resolveCredential(config, 'x');
    if (!tok) throw notConnected('x', 'No X access token — pass `accessToken`.');
    const hold = await hooks.billing.reserve({ op, units: { requests: 1 }, meta: { provider: 'x', path } });
    if (hold && hold.ok === false) throw new AnalyticsError('The read was not allowed by the billing hook.', { status: 402, kind: 'billing' });
    let r;
    try { r = await httpRequest({ fetch: config.fetch, url: `${base}${path}`, query, headers: { authorization: `Bearer ${tok}` } }); }
    catch (e) { await hooks.billing.release?.(hold?.holdId); throw e; }
    await hooks.billing.settle(hold?.holdId, { units: { requests: 1 } });
    if (r.status >= 400) throw xError(r);
    return r.data;
  }
  /** Up to 100 posts per call → { [id]: {metrics, absent} } plus the raw platform numbers. */
  async function postMetrics(ids = []) {
    const list = [...new Set(ids.map((x) => String(x).replace(/^x:/, '')).filter((x) => /^\d+$/.test(x)))];
    if (!list.length) throw inputError('Pass one or more numeric post ids.');
    if (list.length > 100) throw inputError('X takes at most 100 ids per lookup.');
    const d = await get('/tweets', { ids: list.join(','), 'tweet.fields': 'public_metrics,created_at,author_id', expansions: 'author_id', 'user.fields': 'username' }, 'analytics.x.post_metrics');
    const out = {};
    for (const id of list) {
      const t = (d?.data || []).find((x) => String(x.id) === id);
      const err = (d?.errors || []).find((e) => String(e.resource_id || e.value) === id);
      out[id] = t ? { ...xMetricRows(t), post: pickXApiMetrics(t, d?.includes?.users) } : { metrics: {}, absent: { impressions: err ? `X said: ${String(err.detail || err.title).slice(0, 120)}` : 'X returned no row for this post — missing data, not zero performance' }, ...(err && /not found|could not find|deleted/i.test(String(err.detail || err.title)) ? { gone: true } : {}) };
    }
    return out;
  }
  async function profile() {
    const d = await get('/users/me', { 'user.fields': X_ME_FIELDS }, 'analytics.x.profile');
    return xMeProfile(d?.data);
  }
  return { get, postMetrics, profile };
}
