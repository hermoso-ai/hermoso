import { CreatorsError, s, numOrNull } from '../util.js';

export const GRAPH_BASE = 'https://graph.facebook.com';
export const GRAPH_VERSION = 'v21.0';
export const YOUTUBE_BASE = 'https://www.googleapis.com/youtube/v3';

/** The fields business_discovery serves. Requesting anything outside this set fails the ENTIRE request. */
export const BD_FIELDS = 'id,username,name,biography,followers_count,follows_count,media_count,profile_picture_url,website,is_published';
export const BD_NOT_FOUND = Object.freeze({ code: 110, subcode: 2207013 });
/** Instagram's username grammar: letters, digits, full stops and underscores, 1–30 characters. */
export const IG_USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;

/** The creator marketplace's list fields (plus the follower insight). */
export const CM_LIST_FIELDS = Object.freeze(['id', 'username', 'is_account_verified', 'biography', 'country', 'gender', 'age_bucket', 'email', 'badges', 'portfolio_url', 'profile_picture_url']);
/** Meta's follower bands: the API refuses any other value. */
export const CM_MIN_FOLLOWERS = Object.freeze([0, 10000, 25000, 50000, 75000, 100000, 250000, 1000000]);
export const CM_MAX_FOLLOWERS = Object.freeze([10000, 25000, 50000, 75000, 100000, 250000, 1000000]);

/** A handle, @handle or instagram.com URL → `{ ok, handle }` or `{ ok:false, error }` (refused for free). */
export function igHandle(input) {
  const raw = s(input);
  let h = raw;
  const m = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:_u\/)?([^/?#]+)/i.exec(h);
  if (m) h = m[1];
  h = h.replace(/^@+/, '').replace(/\/+$/, '').trim().toLowerCase();
  if (!h || !IG_USERNAME_RE.test(h)) return { ok: false, error: `“${raw}” is not a possible Instagram handle (1–30 letters, digits, full stops and underscores).` };
  return { ok: true, handle: h };
}

/** A business_discovery body → a CreatorProfile, or null when Meta returned no business_discovery object. */
export function bdProfile(body) {
  const b = body?.business_discovery;
  if (!b || !b.id) return null;
  return { platform: 'instagram', id: String(b.id), handle: s(b.username), name: s(b.name) || s(b.username), bio: s(b.biography), followers: numOrNull(b.followers_count), mediaCount: numOrNull(b.media_count), avatar: s(b.profile_picture_url), link: s(b.website) || null, sources: ['instagram_business_discovery'] };
}

/** Is this Meta error the "not resolvable" one (and not a throttle, an expired token or a revoked permission)? */
export function bdIsNotFound(body) {
  const e = body?.error || {};
  return Number(e.code) === BD_NOT_FOUND.code && (Number(e.error_subcode) === BD_NOT_FOUND.subcode || /invalid user id/i.test(s(e.message)));
}

const metric = (insights, name) => {
  const rows = Array.isArray(insights?.data) ? insights.data : Array.isArray(insights) ? insights : [];
  const r = rows.find((x) => x && x.name === name);
  if (!r) return null;
  const v = r.total_value?.value ?? r.value ?? (Array.isArray(r.values) && r.values.length ? r.values[r.values.length - 1]?.value : undefined);
  return numOrNull(v);
};

/** One creator-marketplace row → a CreatorProfile. */
export function cmProfile(row = {}) {
  const handle = s(row.username).replace(/^@/, '');
  if (!handle) return null;
  return {
    platform: 'instagram', id: s(row.id) || null, handle, name: handle, bio: s(row.biography).slice(0, 500), avatar: s(row.profile_picture_url),
    email: s(row.email) || null, link: s(row.portfolio_url) || null, country: s(row.country) ? s(row.country).toUpperCase() : null,
    verified: row.is_account_verified == null ? null : !!row.is_account_verified,
    badges: Array.isArray(row.badges) ? row.badges.map((b) => (typeof b === 'string' ? b : s(b?.name || b?.label))) : [],
    followers: metric(row.insights, 'total_followers'), sources: ['instagram_creator_marketplace'],
  };
}

/** Search filters → creator-marketplace query params. Follower floors snap DOWN to Meta's bands (the exact floor is
 *  applied again locally); countries are ISO-2. */
export function cmParams({ query, filters = {}, cursor = null, limit = 25 } = {}) {
  const p = {};
  if (s(query)) p.query = s(query).replace(/^#/, '').slice(0, 200);
  const minF = numOrNull(filters.minFollowers);
  if (minF != null && minF > 0) p.creator_min_followers = String([...CM_MIN_FOLLOWERS].reverse().find((b) => b <= minF) ?? 0);
  const maxF = numOrNull(filters.maxFollowers);
  if (maxF != null && maxF > 0) { const band = CM_MAX_FOLLOWERS.find((b) => b >= maxF); if (band) p.creator_max_followers = String(band); }
  const countries = (filters.countries || []).map((c) => s(c).toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  if (countries.length) p.creator_countries = JSON.stringify(countries);
  const interests = (filters.interests || []).map((x) => s(x).toUpperCase().replace(/[\s&-]+/g, '_')).filter(Boolean).slice(0, 5);
  if (interests.length) p.creator_interests = JSON.stringify(interests);
  p.limit = String(Math.min(50, Math.max(1, Number(limit) || 25)));
  if (cursor) p.after = String(cursor);
  p.fields = [...CM_LIST_FIELDS, 'insights.metrics(total_followers)'].join(',');
  return p;
}

/** A YouTube channel resource → a CreatorProfile. */
export function ytChannelProfile(ch = {}) {
  const sn = ch.snippet || {}, st = ch.statistics || {};
  const handle = s(sn.customUrl).replace(/^@/, '') || s(ch.id);
  if (!handle) return null;
  return {
    platform: 'youtube', id: s(ch.id) || null, handle, name: s(sn.title) || handle, bio: s(sn.description).slice(0, 500),
    avatar: s(sn.thumbnails?.default?.url || sn.thumbnails?.medium?.url), country: s(sn.country) ? s(sn.country).toUpperCase() : null,
    followers: st.hiddenSubscriberCount ? null : numOrNull(st.subscriberCount),
    videoCount: numOrNull(st.videoCount), totalViews: numOrNull(st.viewCount),
    profileUrl: s(sn.customUrl) ? `https://www.youtube.com/${s(sn.customUrl).startsWith('@') ? s(sn.customUrl) : '@' + s(sn.customUrl)}` : `https://www.youtube.com/channel/${s(ch.id)}`,
    sources: ['youtube_data_api'],
  };
}

const qs = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

/**
 * @param {object} cfg
 * @param {{ accessToken: string, igUserId: string, graphVersion?: string, graphBase?: string }} [cfg.instagram]
 * @param {{ apiKey?: string, accessToken?: string, base?: string }} [cfg.youtube]
 * @param {typeof fetch} [cfg.fetch]
 * @returns {import('./index.js').CreatorSource}
 */
export function officialCreatorSource({ instagram = null, youtube = null, fetch: fetchFn = globalThis.fetch } = {}) {
  const platforms = [...(instagram?.accessToken && instagram?.igUserId ? ['instagram'] : []), ...(youtube?.apiKey || youtube?.accessToken ? ['youtube'] : [])];
  if (!platforms.length) throw new CreatorsError('officialCreatorSource needs at least one authorised platform: instagram { accessToken, igUserId } and/or youtube { apiKey | accessToken }.', { code: 'no_credentials' });

  const graph = (path, params) => `${(instagram.graphBase || GRAPH_BASE).replace(/\/+$/, '')}/${instagram.graphVersion || GRAPH_VERSION}/${path}?${qs({ ...params, access_token: instagram.accessToken })}`;
  async function graphGet(path, params) {
    const res = await fetchFn(graph(path, params), { method: 'GET', headers: { accept: 'application/json' } });
    const j = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body: j };
  }
  const ytBase = () => (youtube.base || YOUTUBE_BASE).replace(/\/+$/, '');
  async function ytGet(path, params) {
    const url = `${ytBase()}/${path}?${qs({ ...params, ...(youtube.apiKey && !youtube.accessToken ? { key: youtube.apiKey } : {}) })}`;
    const headers = { accept: 'application/json', ...(youtube.accessToken ? { authorization: `Bearer ${youtube.accessToken}` } : {}) };
    const res = await fetchFn(url, { method: 'GET', headers });
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new CreatorsError(`YouTube refused the request: ${j?.error?.message || `HTTP ${res.status}`}`, { code: 'youtube_error', status: res.status });
    return j || {};
  }
  const unsupported = (platform) => new CreatorsError(`${platform} is not available through the official source here (${platforms.join(', ')} are). Use the hosted source for it.`, { code: 'unsupported_platform' });

  return {
    name: 'official',
    platforms,
    async search({ query, platform, filters = {}, cursor = null } = {}) {
      const p = s(platform).toLowerCase();
      if (!platforms.includes(p)) throw unsupported(p);
      if (p === 'instagram') {
        const r = await graphGet(`${instagram.igUserId}/creator_marketplace_creators`, cmParams({ query, filters, cursor, limit: filters.limit }));
        if (!r.ok) throw new CreatorsError(`Instagram's creator marketplace refused the search: ${r.body?.error?.error_user_msg || r.body?.error?.message || `HTTP ${r.status}`}`, { code: 'instagram_error', status: r.status, meta: r.body?.error || null });
        const data = Array.isArray(r.body?.data) ? r.body.data : [];
        const next = r.body?.paging?.next && r.body?.paging?.cursors?.after ? r.body.paging.cursors.after : null;
        return { creators: data.map(cmProfile).filter(Boolean), cursor: next };
      }
      const sr = await ytGet('search', { part: 'snippet', type: 'channel', q: s(query), maxResults: Math.min(50, Math.max(1, Number(filters.limit) || 25)), pageToken: cursor || '', regionCode: (filters.countries || [])[0] ? s(filters.countries[0]).toUpperCase() : '' });
      const ids = (sr.items || []).map((it) => it?.id?.channelId || it?.snippet?.channelId).filter(Boolean);
      if (!ids.length) return { creators: [], cursor: sr.nextPageToken || null };
      const cr = await ytGet('channels', { part: 'snippet,statistics', id: ids.join(','), maxResults: ids.length });
      const byId = new Map((cr.items || []).map((c) => [c.id, c]));
      return { creators: ids.map((id) => byId.get(id)).filter(Boolean).map(ytChannelProfile).filter(Boolean), cursor: sr.nextPageToken || null };
    },
    async profile({ platform, handle } = {}) {
      const p = s(platform).toLowerCase();
      if (!platforms.includes(p)) throw unsupported(p);
      if (p === 'instagram') {
        const h = igHandle(handle);
        if (!h.ok) throw new CreatorsError(h.error, { code: 'bad_handle' });
        const r = await graphGet(instagram.igUserId, { fields: `business_discovery.username(${h.handle}){${BD_FIELDS}}` });
        if (!r.ok) {
          if (bdIsNotFound(r.body)) return null;
          throw new CreatorsError(`Instagram refused the profile read: ${r.body?.error?.message || `HTTP ${r.status}`}`, { code: 'instagram_error', status: r.status });
        }
        return bdProfile(r.body);
      }
      const h = s(handle).replace(/^@/, '');
      const params = /^UC[A-Za-z0-9_-]{20,}$/.test(h) ? { part: 'snippet,statistics', id: h } : { part: 'snippet,statistics', forHandle: `@${h}` };
      const j = await ytGet('channels', params);
      const ch = (j.items || [])[0];
      return ch ? ytChannelProfile(ch) : null;
    },
  };
}
