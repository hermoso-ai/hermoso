
/** platform → OAuth provider id and the read-only scopes that name the account. */
export const CREATOR_CONNECT = Object.freeze({
  tiktok: { provider: 'tiktok', scopes: ['user.info.basic', 'user.info.profile', 'user.info.stats'] },
  instagram: { provider: 'instagram', scopes: ['instagram_business_basic'] },
  x: { provider: 'x', scopes: ['tweet.read', 'users.read'] },
  threads: { provider: 'threads', scopes: ['threads_basic'] },
  youtube: { provider: 'youtube', scopes: ['https://www.googleapis.com/auth/yt-analytics.readonly'] },
});
/** Platforms a creator cannot connect this way, and why. They keep the typed-handle path. */
export const CREATOR_CONNECT_HELD = Object.freeze({
  facebook: 'A Facebook sign-in names a person, not the Page a creator posts as; creators add their Page handle.',
});
export const providerOfPlatform = (platform) => CREATOR_CONNECT[String(platform || '')]?.provider || null;
export const platformOfProvider = (provider) => Object.keys(CREATOR_CONNECT).find((k) => CREATOR_CONNECT[k].provider === provider) || null;
/** The scopes to ask for: the read set, intersected with what the host's app already requests (never broader). */
export function creatorScopes(platform, appScopes = []) {
  const want = CREATOR_CONNECT[String(platform || '')]?.scopes || [];
  return want.filter((x) => (appScopes || []).includes(x));
}
/** Which platforms can be connected right now: the app configured and offered, and at least one scope left. */
export function connectablePlatforms({ offered = () => false, appScopes = () => [] } = {}) {
  return Object.keys(CREATOR_CONNECT).filter((p) => { const pr = CREATOR_CONNECT[p].provider; return offered(pr) && creatorScopes(p, appScopes(pr)).length > 0; });
}
/** The follower count from each platform's identity read, or null when that sign-in does not give it. */
export function followersFrom(platform, body) {
  const num = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.floor(x) : null; };
  const b = body && typeof body === 'object' ? body : {};
  if (platform === 'tiktok') return num(b.data?.user?.follower_count);
  if (platform === 'instagram') return num(b.followers_count);
  if (platform === 'x') return num(b.data?.public_metrics?.followers_count);
  return null;
}
/**
 * WHICH YOUTUBE CHANNEL SIGNED IN. `report` is a YouTube Analytics reports.query answer for ids=channel==MINE,
 * dimensions=video, metrics=views, sorted by views; `oembed` is youtube.com/oembed for its first video.
 * Returns { id, handle, label, videoId, videos } or { error }.
 */
export function youtubeIdentityFrom(report, oembed) {
  const rows = Array.isArray(report?.rows) ? report.rows : [];
  const videoId = rows[0]?.[0] ? String(rows[0][0]) : '';
  if (!videoId) return { error: 'That YouTube channel has no videos yet, so it cannot be named from a sign-in. Add your channel handle instead.' };
  const url = String(oembed?.author_url || '');
  const m = url.match(/youtube\.com\/@([A-Za-z0-9._-]+)/) || url.match(/youtube\.com\/(?:c|user)\/([A-Za-z0-9._-]+)/);
  const ch = url.match(/youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,})/);
  if (!m && !ch) return { error: 'YouTube did not say which channel posted your videos. Try again, or add your channel handle.' };
  return { id: ch ? ch[1] : (m ? '@' + m[1] : ''), handle: m ? m[1] : (ch ? ch[1] : ''), label: String(oembed?.author_name || ''), videoId, videos: rows.length };
}
