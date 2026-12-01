
/** Platforms whose post numbers a metrics reader can be asked for. Any other platform is a custom one (`c:<slug>`). */
export const POST_PLATFORMS = Object.freeze(['tiktok', 'instagram', 'youtube', 'facebook', 'x', 'threads']);
export const PLATFORM_LABEL = Object.freeze({ tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', x: 'X', threads: 'Threads' });

const hostOf = (raw) => { try { return new URL(String(raw).trim()).hostname.toLowerCase().replace(/^www\.|^m\./, ''); } catch { return ''; } };
const pathOf = (raw) => { try { return new URL(String(raw).trim()).pathname; } catch { return ''; } };
const onHost = (h, d) => h === d || h.endsWith('.' + d);

/**
 * The platform of a link to ONE public post, or null. Profiles, hashtags and search pages are null on purpose: a
 * deliverable is one post.
 * @returns {{ platform: string } | null}
 */
export function postSource(raw) {
  const h = hostOf(raw), p = pathOf(raw);
  if (!h || !/^https?:/i.test(String(raw).trim())) return null;
  if (onHost(h, 'tiktok.com')) return /\/(video|photo)\/\d+/.test(p) || onHost(h, 'vm.tiktok.com') || onHost(h, 'vt.tiktok.com') || /^\/t\//.test(p) ? { platform: 'tiktok' } : null;
  if (onHost(h, 'instagram.com')) return /^\/(reel|reels|p|tv)\/[^/]+/.test(p) ? { platform: 'instagram' } : null;
  if (onHost(h, 'youtube.com') || h === 'youtu.be') return /^\/(shorts|watch|live)\b/.test(p) || (h === 'youtu.be' && p.length > 1) ? { platform: 'youtube' } : null;
  if (onHost(h, 'facebook.com') || h === 'fb.watch') return h === 'fb.watch' || /^\/(reel|watch|share\/v|share\/r|share\/p)\b/.test(p) || /\/(videos|posts)\/[^/]+/.test(p) || /^\/permalink\.php/.test(p) ? { platform: 'facebook' } : null;
  if (onHost(h, 'x.com') || onHost(h, 'twitter.com')) return /\/status\/\d+/.test(p) ? { platform: 'x' } : null;
  if (onHost(h, 'threads.com') || onHost(h, 'threads.net')) return /^\/@[^/]+\/post\/[^/]+/.test(p) ? { platform: 'threads' } : null;
  return null;
}

/** The platform's own id for the post, read from the link — what duplicate detection keys on. '' when unknown. */
export function postIdFromUrl(raw) {
  const p = pathOf(raw), h = hostOf(raw);
  let m;
  if ((m = p.match(/\/(?:video|photo)\/(\d+)/))) return `tiktok:${m[1]}`;
  if (onHost(h, 'instagram.com') && (m = p.match(/^\/(?:reel|reels|p|tv)\/([^/]+)/))) return `instagram:${m[1]}`;
  if (onHost(h, 'youtube.com')) {
    if ((m = p.match(/^\/(?:shorts|live)\/([^/?#]+)/))) return `youtube:${m[1]}`;
    try { const v = new URL(String(raw)).searchParams.get('v'); if (v) return `youtube:${v}`; } catch {  }
  }
  if (h === 'youtu.be' && (m = p.match(/^\/([^/?#]+)/))) return `youtube:${m[1]}`;
  if ((m = p.match(/\/status\/(\d+)/))) return `x:${m[1]}`;
  if ((onHost(h, 'threads.com') || onHost(h, 'threads.net')) && (m = p.match(/\/post\/([^/?#]+)/))) return `threads:${m[1]}`;
  if (onHost(h, 'facebook.com') && (m = p.match(/\/(?:reel|videos|posts)\/([^/?#]+)/))) return `facebook:${m[1]}`;
  return '';
}

/** A handle or a profile URL → bare lowercase handle. */
export function normalizeHandle(raw) {
  let v = String(raw || '').trim();
  const m = v.match(/(?:tiktok\.com|instagram\.com|threads\.(?:com|net)|x\.com|twitter\.com|facebook\.com|youtube\.com)\/@?([A-Za-z0-9._-]+)/i);
  if (m) v = m[1];
  return v.trim().replace(/^@/, '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 60);
}

export const isCustomPlatform = (id) => /^c:[a-z0-9-]{1,40}$/.test(String(id || ''));
export const customPlatformId = (label) => `c:${String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`;
export function platformLabel(c, id) {
  if (isCustomPlatform(id)) return (c?.customPlatforms || []).find((x) => x.id === id)?.label || id.slice(2);
  return PLATFORM_LABEL[id] || id;
}
/** A campaign's platforms as words ("Threads, X, Twitch"), never ids. */
export const platformWords = (c, list = c?.platforms) => (list || []).map((x) => platformLabel(c, x)).join(', ');
export const platformsOf = (raw) => [...new Set((Array.isArray(raw) ? raw : String(raw || '').split(',')).map((p) => String(p).trim().toLowerCase()).map((p) => (p === 'twitter' ? 'x' : p)).filter(Boolean))];
