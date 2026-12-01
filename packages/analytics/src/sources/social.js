
import { AnalyticsError, httpRequest, resolveCredential, notConnected } from '../http.js';

export const BLUESKY_PROFILE_COUNTS = { followers: 'followersCount', following: 'followsCount', posts: 'postsCount' };
export function blueskyProfileShape(d) {
  const metrics = {}, absent = {};
  for (const [ours, theirs] of Object.entries(BLUESKY_PROFILE_COUNTS)) {
    const raw = d?.[theirs];
    if (raw == null) absent[ours] = `Bluesky returned no ${theirs} for this account (the field is optional in the lexicon) — unknown, not zero.`;
    else metrics[ours] = Number(raw);
  }
  return { did: d?.did || null, handle: d?.handle || null, displayName: d?.displayName || null, bio: d?.description || null, avatar: d?.avatar || null, createdAt: d?.createdAt || null, metrics, ...(Object.keys(absent).length ? { absent } : {}) };
}
/** Bluesky post engagement (app.bsky.feed.getPosts). There is no impression/view field in any lexicon. */
export function blueskyPostMetrics(p) {
  if (!p) return { metrics: {}, absent: { likes: 'Bluesky returned no post for this uri — deleted, or no longer on the account. Missing, not zero.' } };
  const metrics = {}, absent = {};
  for (const [ours, theirs] of [['likes', 'likeCount'], ['reposts', 'repostCount'], ['replies', 'replyCount'], ['quotes', 'quoteCount'], ['bookmarks', 'bookmarkCount']]) {
    if (p[theirs] != null && Number.isFinite(Number(p[theirs]))) metrics[ours] = Number(p[theirs]); else absent[ours] = `Bluesky returned no ${theirs}`;
  }
  return { metrics, absent };
}
/** @param {{accessJwt?: string, service?: string, fetch?: typeof fetch, credentialStore?: any, account?: string}} config */
export function createBlueskyClient(config = {}) {
  const service = (config.service || 'https://public.api.bsky.app').replace(/\/+$/, '');
  async function xrpc(method, query) {
    const jwt = config.accessJwt || await resolveCredential(config, 'bluesky', 'accessJwt');
    const r = await httpRequest({ fetch: config.fetch, url: `${service}/xrpc/${method}`, query, headers: jwt ? { authorization: `Bearer ${jwt}` } : {} });
    if (r.status >= 400) {
      const msg = String(r.data?.message || r.data?.error || 'request failed');
      throw new AnalyticsError(`Bluesky: ${msg}`, { status: r.status === 401 ? 401 : r.status === 429 ? 429 : r.status >= 500 ? 502 : 400, kind: r.status === 401 ? 'auth' : r.status === 429 ? 'throttled' : r.status >= 500 ? 'vendor' : 'badrequest' });
    }
    return r.data;
  }
  return {
    async profile(actor) { return blueskyProfileShape(await xrpc('app.bsky.actor.getProfile', { actor })); },
    async postMetrics(uris = []) {
      const d = await xrpc('app.bsky.feed.getPosts', { uris: uris.slice(0, 25) });
      const out = {};
      for (const u of uris.slice(0, 25)) out[u] = blueskyPostMetrics((d?.posts || []).find((p) => p.uri === u));
      return out;
    },
  };
}

export const TELEGRAM_ACCOUNT_ABSENT = {
  posts: 'The Telegram Bot API has no history method, so a bot cannot enumerate a channel\'s past messages — unknown, not zero.',
  views: 'Telegram\'s Message object carries no `views` field, so per-post view counts are unavailable to a bot — unknown, not zero.',
};
export function telegramAccountShape(chat, count) {
  const metrics = {}, absent = { ...TELEGRAM_ACCOUNT_ABSENT };
  if (count == null || !Number.isFinite(Number(count))) absent.subscribers = 'Telegram returned no member count for this chat — unknown, not zero. A bot must be a member of the chat to read it.';
  else metrics.subscribers = Number(count);
  return { chatId: chat?.id != null ? String(chat.id) : null, type: chat?.type || null, title: chat?.title || null, username: chat?.username ? `@${chat.username}` : null, bio: chat?.description || null, metrics, absent };
}
/** @param {{botToken?: string, fetch?: typeof fetch, credentialStore?: any, account?: string, base?: string}} config */
export function createTelegramClient(config = {}) {
  const base = (config.base || 'https://api.telegram.org').replace(/\/+$/, '');
  async function call(method, query) {
    const tok = config.botToken || await resolveCredential(config, 'telegram', 'botToken');
    if (!tok) throw notConnected('telegram', 'No Telegram bot token — pass `botToken`.');
    const r = await httpRequest({ fetch: config.fetch, url: `${base}/bot${tok}/${method}`, query });
    if (r.status >= 400 || r.data?.ok === false) {
      const desc = String(r.data?.description || 'request failed').split(tok).join('***');
      throw new AnalyticsError(`Telegram: ${desc}`, { status: r.status === 401 ? 401 : r.status === 429 ? 429 : r.status >= 500 ? 502 : 400, kind: r.status === 401 ? 'auth' : r.status === 429 ? 'throttled' : 'badrequest' });
    }
    return r.data?.result;
  }
  return {
    async account(chatId) {
      const chat = await call('getChat', { chat_id: chatId });
      let count = null;
      try { count = await call('getChatMemberCount', { chat_id: chatId }); } catch { count = null; }
      return telegramAccountShape(chat, count);
    },
  };
}

/** One summary sentence built from what came BACK. A counter we did not get is named as unknown, never dropped. */
export function accountSummaryLine(label, handle, shape) {
  const order = ['followers', 'following', 'subscribers', 'posts', 'listed', 'media'];
  const bits = order.filter((k) => shape?.metrics?.[k] != null).map((k) => `${Number(shape.metrics[k]).toLocaleString('en-US')} ${k}`);
  const unknown = order.filter((k) => shape?.absent?.[k]);
  const who = [shape?.displayName || shape?.name || shape?.title, handle ? `@${String(handle).replace(/^@/, '')}` : ''].filter(Boolean).join(' ');
  return `${label}: ${who || '(unnamed)'}${shape?.verified ? ' — verified' : ''}. ${bits.length ? bits.join(' · ') : 'no counters returned'}${unknown.length ? `. ${unknown.join(', ')} — not returned by the provider (unknown, not zero).` : '.'}`;
}

const hostOf = (raw) => { try { return new URL(String(raw)).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const onHost = (h, d) => h === d || h.endsWith('.' + d);
const pathOf = (raw) => { try { return new URL(String(raw)).pathname; } catch { return ''; } };
/** The platform's own id for a public post link (`<platform>:<id>`), or '' when unknown. */
export function postIdFromUrl(raw) {
  const p = pathOf(raw), h = hostOf(raw);
  let m;
  if (onHost(h, 'tiktok.com') && (m = p.match(/\/(?:video|photo)\/(\d+)/))) return `tiktok:${m[1]}`;
  if (onHost(h, 'instagram.com') && (m = p.match(/^\/(?:reel|reels|p|tv)\/([^/]+)/))) return `instagram:${m[1]}`;
  if (onHost(h, 'youtube.com')) {
    if ((m = p.match(/^\/(?:shorts|live)\/([^/?#]+)/))) return `youtube:${m[1]}`;
    try { const v = new URL(String(raw)).searchParams.get('v'); if (v) return `youtube:${v}`; } catch {  }
  }
  if (h === 'youtu.be' && (m = p.match(/^\/([^/?#]+)/))) return `youtube:${m[1]}`;
  if ((onHost(h, 'x.com') || onHost(h, 'twitter.com')) && (m = p.match(/\/status\/(\d+)/))) return `x:${m[1]}`;
  if ((onHost(h, 'threads.com') || onHost(h, 'threads.net')) && (m = p.match(/\/post\/([^/?#]+)/))) return `threads:${m[1]}`;
  if (onHost(h, 'facebook.com') && (m = p.match(/\/(?:reel|videos|posts)\/([^/?#]+)/))) return `facebook:${m[1]}`;
  return '';
}
/** A handle as typed ("@Ann", "ann", "https://tiktok.com/@ann") → "ann". */
export function normalizeHandle(raw) {
  let s = String(raw || '').trim();
  const m = s.match(/(?:tiktok\.com|instagram\.com|threads\.(?:com|net)|x\.com|twitter\.com|facebook\.com|youtube\.com)\/@?([A-Za-z0-9._-]+)/i);
  if (m) s = m[1];
  return s.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 60);
}
