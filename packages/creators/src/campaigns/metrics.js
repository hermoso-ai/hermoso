import { postIdFromUrl, postSource } from './platforms.js';
import { GRAPH_BASE, GRAPH_VERSION, YOUTUBE_BASE, igHandle, bdIsNotFound } from '../sources/official.js';

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.floor(Number(v)));
const qs = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

/** ISO 8601 duration ("PT1M5S") → seconds, or null. */
export function isoDurationSeconds(d) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(d || ''));
  if (!m) return null;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
}

/** The fields business_discovery serves on media. Requesting anything else fails the whole lookup. */
export const BD_MEDIA_FIELDS = 'id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count,view_count,media_url,thumbnail_url';
const igShortcode = (url) => { const m = /instagram\.com\/(?:reel|reels|p|tv)\/([^/?#]+)/i.exec(String(url || '')); return m ? m[1] : ''; };

/** Reads nothing: every post is entered by hand. */
export const manualMetricsReader = Object.freeze({
  name: 'manual',
  async read() { return { ok: false, reason: 'no metrics reader is configured; enter the post\'s views by hand' }; },
});

/**
 * @param {object} cfg
 * @param {{ apiKey?: string, accessToken?: string, base?: string }} [cfg.youtube]
 * @param {{ accessToken: string, igUserId: string, graphVersion?: string, graphBase?: string, scan?: number }} [cfg.instagram]
 * @param {typeof fetch} [cfg.fetch]
 */
export function officialMetricsReader({ youtube = null, instagram = null, fetch: fetchFn = globalThis.fetch } = {}) {
  const platforms = [...(youtube?.apiKey || youtube?.accessToken ? ['youtube'] : []), ...(instagram?.accessToken && instagram?.igUserId ? ['instagram'] : [])];
  async function getJson(url, headers = {}) {
    const res = await fetchFn(url, { method: 'GET', headers: { accept: 'application/json', ...headers } });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  }
  async function yt(path, params) {
    const url = `${(youtube.base || YOUTUBE_BASE).replace(/\/+$/, '')}/${path}?${qs({ ...params, ...(youtube.apiKey && !youtube.accessToken ? { key: youtube.apiKey } : {}) })}`;
    return getJson(url, youtube.accessToken ? { authorization: `Bearer ${youtube.accessToken}` } : {});
  }
  return {
    name: 'official',
    platforms,
    async read({ url, platform, handle } = {}) {
      const p = platform || postSource(url)?.platform;
      if (!platforms.includes(p)) return { ok: false, reason: `${p || 'this platform'} cannot be read with the credentials configured (${platforms.join(', ') || 'none'})` };
      if (p === 'youtube') {
        const id = postIdFromUrl(url).replace(/^youtube:/, '');
        if (!id) return { ok: false, reason: 'not a link to one YouTube video' };
        const r = await yt('videos', { part: 'snippet,statistics,contentDetails', id });
        if (!r.ok) return { ok: false, reason: `YouTube refused the read: ${r.body?.error?.message || `HTTP ${r.status}`}` };
        const v = (r.body?.items || [])[0];
        if (!v) return { ok: false, reason: 'the platform did not find that post', gone: true };
        let h = '';
        const ch = await yt('channels', { part: 'snippet', id: v.snippet?.channelId || '' });
        if (ch.ok) h = String(ch.body?.items?.[0]?.snippet?.customUrl || '').replace(/^@/, '').toLowerCase();
        const st = v.statistics || {};
        return {
          ok: true, platform: 'youtube', postId: `youtube:${v.id}`, handle: h, postedAt: Date.parse(v.snippet?.publishedAt || '') || null,
          views: num(st.viewCount), likes: num(st.likeCount), comments: num(st.commentCount), shares: null,
          caption: `${v.snippet?.title || ''}\n${v.snippet?.description || ''}`, paidPartnership: !!v.paidProductPlacementDetails?.hasPaidProductPlacement,
          durationSeconds: isoDurationSeconds(v.contentDetails?.duration), thumb: v.snippet?.thumbnails?.high?.url || v.snippet?.thumbnails?.default?.url || '',
        };
      }
      const code = igShortcode(url);
      if (!code) return { ok: false, reason: 'not a link to one Instagram post' };
      const h = igHandle(handle);
      if (!h.ok) return { ok: false, reason: 'the creator\'s Instagram handle is needed to read this post' };
      const scan = Math.min(50, Math.max(1, Number(instagram.scan) || 50));
      const gurl = `${(instagram.graphBase || GRAPH_BASE).replace(/\/+$/, '')}/${instagram.graphVersion || GRAPH_VERSION}/${instagram.igUserId}?${qs({ fields: `business_discovery.username(${h.handle}){username,media.limit(${scan}){${BD_MEDIA_FIELDS}}}`, access_token: instagram.accessToken })}`;
      const r = await getJson(gurl);
      if (!r.ok) return { ok: false, reason: bdIsNotFound(r.body) ? 'Instagram would not resolve that account (it must be a public Business or Creator account)' : `Instagram refused the read: ${r.body?.error?.message || `HTTP ${r.status}`}` };
      const media = r.body?.business_discovery?.media?.data || [];
      const m = media.find((x) => igShortcode(x.permalink) === code);
      if (!m) return { ok: false, reason: `the post was not among @${h.handle}'s ${scan} latest posts` };
      return {
        ok: true, platform: 'instagram', postId: `instagram:${code}`, handle: String(r.body?.business_discovery?.username || h.handle).toLowerCase(),
        postedAt: Date.parse(m.timestamp || '') || null, views: num(m.view_count), likes: num(m.like_count), comments: num(m.comments_count), shares: null,
        caption: m.caption || '', paidPartnership: false, durationSeconds: null, thumb: m.thumbnail_url || m.media_url || '',
      };
    },
  };
}
