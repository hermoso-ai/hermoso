import { request, multipart, pollUntil, mediaList, metricsShape, inboxItem, decodeRef, requireField, userError, fetchBytes, PublishError } from './_shared.js';
import { assertText } from '../limits.js';

const BASE = 'https://api.x.com/2';
const token = (c) => requireField(c, 'accessToken', 'x');
const auth = (c) => ({ authorization: `Bearer ${token(c)}` });
const api = (ctx, creds, { method = 'GET', path, query, json, body, timeoutMs = 30000 } = {}) =>
  request(ctx, { method, url: `${BASE}/${path}`, query, json, body, headers: auth(creds), platform: 'X', timeoutMs }).then((r) => r.data);

export const X_STANDARD_MAX = 280;
export const X_MEDIA_MAX = 4;
const CHUNK = 4 * 1024 * 1024;

/** Upload one media file with the chunked v2 flow and wait for processing on the SAME media id. */
export async function uploadMedia(ctx, creds, m) {
  const { bytes, contentType } = await fetchBytes(ctx, m.url, 'X');
  const video = m.type === 'video';
  const init = await api(ctx, creds, {
    method: 'POST', path: 'media/upload/initialize',
    json: { media_type: video ? (contentType.startsWith('video/') ? contentType : 'video/mp4') : (contentType.startsWith('image/') ? contentType : 'image/jpeg'), total_bytes: bytes.length, media_category: video ? 'tweet_video' : (contentType === 'image/gif' ? 'tweet_gif' : 'tweet_image') },
  });
  const id = String(init.data?.id || init.data?.media_id || init.media_id_string);
  for (let i = 0, seg = 0; i < bytes.length; i += CHUNK, seg++) {
    const mp = multipart([['segment_index', String(seg)], ['media', { data: bytes.subarray(i, i + CHUNK), filename: 'chunk' }]]);
    await request(ctx, { method: 'POST', url: `${BASE}/media/upload/${id}/append`, body: mp.body, headers: { ...auth(creds), 'content-type': mp.contentType }, platform: 'X', timeoutMs: 120000 });
  }
  const fin = await api(ctx, creds, { method: 'POST', path: `media/upload/${id}/finalize` });
  let info = fin.data?.processing_info;
  if (info && info.state !== 'succeeded') {
    const r = await pollUntil(ctx, {
      read: async () => (await api(ctx, creds, { path: 'media/upload', query: { command: 'STATUS', media_id: id } })).data?.processing_info,
      done: (p) => !p || p.state === 'succeeded',
      fail: (p) => (p?.state === 'failed' ? new PublishError(`X could not process that ${m.type}: ${p.error?.message || 'processing failed'}. Nothing was posted.`, { status: 400, publishedNothing: true, platform: 'X' }) : null),
      waits: [1000, 2000, 3000, 5000, 10000],
      budgetMs: 5 * 60 * 1000,
    });
    if (!r.ok) throw new PublishError(`X was still processing that ${m.type} after 5 minutes, so nothing was posted. Try again in a few minutes.`, { status: 504, publishedNothing: true, retryable: true, platform: 'X' });
  }
  if (m.alt) await api(ctx, creds, { method: 'POST', path: 'media/metadata', json: { id, metadata: { alt_text: { text: String(m.alt) } } } });
  return id;
}

export default {
  id: 'x',
  label: 'X',
  provider: 'x',
  visibility: { public: 1 },
  visibilityWhy: 'An X post is public; X has no unlisted, private or draft post through its API.',
  textCap: 'x.post',
  requiresMedia: false,

  validate(input) {
    assertText('x.post', input.text || '');
    for (const t of input.options?.thread || []) assertText('x.post', t, { where: 'a thread post' });
    const media = mediaList(input);
    if (media.length > X_MEDIA_MAX) throw userError(`An X post carries at most ${X_MEDIA_MAX} images or one video. Nothing was published.`);
    if (media.some((m) => m.type === 'video') && media.length > 1) throw userError('An X post carries one video, or up to 4 images. Nothing was published.');
    if (!input.text && !media.length) throw userError('An X post needs text or media. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const media = mediaList(input);
    const ids = [];
    for (const m of media) ids.push(await uploadMedia(ctx, creds, m));
    const o = input.options || {};
    const body = { text: input.text || '' };
    if (ids.length) body.media = { media_ids: ids };
    if (o.replyToId) body.reply = { in_reply_to_tweet_id: String(o.replyToId) };
    if (o.quoteId) body.quote_tweet_id = String(o.quoteId);
    if (o.replySettings) body.reply_settings = o.replySettings;
    await stage.markSent();
    const r = await api(ctx, creds, { method: 'POST', path: 'tweets', json: body });
    const id = String(r.data.id);
    const out = { id, url: `https://x.com/i/web/status/${id}` };
    if (Array.isArray(o.thread) && o.thread.length) {
      out.thread = [];
      let parent = id;
      for (const text of o.thread) {
        try {
          const t = await api(ctx, creds, { method: 'POST', path: 'tweets', json: { text, reply: { in_reply_to_tweet_id: parent } } });
          parent = String(t.data.id);
          out.thread.push({ ok: true, id: parent });
        } catch (e) {
          out.thread.push({ ok: false, error: `The first post is live; this thread post was not confirmed: ${e.message}` });
          break;
        }
      }
    }
    return out;
  },

  async deletePost(ctx, creds, postId) {
    await api(ctx, creds, { method: 'DELETE', path: `tweets/${postId}` });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const r = await api(ctx, creds, { path: `tweets/${postId}`, query: { 'tweet.fields': 'public_metrics' } });
    const p = r.data?.public_metrics || {};
    return metricsShape('x', postId, {
      impressions: p.impression_count, likes: p.like_count, comments: p.reply_count,
      shares: (p.retweet_count ?? 0) + (p.quote_count ?? 0), saves: p.bookmark_count,
    }, { reposts: p.retweet_count ?? null, quotes: p.quote_count ?? null });
  },

  inbox: {
    kinds: ['mention', 'dm'],
    async list(ctx, creds, { limit = 25, kinds } = {}) {
      const me = requireField(creds, 'userId', 'x');
      const items = [];
      if (!kinds || kinds.includes('mention')) {
        const r = await api(ctx, creds, { path: `users/${me}/mentions`, query: { max_results: Math.max(5, Math.min(100, limit)), 'tweet.fields': 'created_at,author_id,conversation_id,in_reply_to_user_id', expansions: 'author_id', 'user.fields': 'username,name' } });
        const users = new Map((r.includes?.users || []).map((u) => [u.id, u]));
        for (const t of r.data || []) {
          const u = users.get(t.author_id) || {};
          items.push(inboxItem('x', {
            kind: 'mention', id: t.id, threadId: t.conversation_id, text: t.text, at: t.created_at,
            from: { id: t.author_id, name: u.name, handle: u.username }, parts: { t: 'm', id: t.id, toMe: t.in_reply_to_user_id === me },
            can: { reply: true, hide: t.in_reply_to_user_id === me, delete: false },
          }));
        }
      }
      if (!kinds || kinds.includes('dm')) {
        const r = await api(ctx, creds, { path: 'dm_events', query: { max_results: Math.max(1, Math.min(100, limit)), event_types: 'MessageCreate', 'dm_event.fields': 'created_at,sender_id,text,dm_conversation_id', expansions: 'sender_id', 'user.fields': 'username,name' } });
        const users = new Map((r.includes?.users || []).map((u) => [u.id, u]));
        for (const e of r.data || []) {
          if (e.sender_id === me) continue;
          const u = users.get(e.sender_id) || {};
          items.push(inboxItem('x', {
            kind: 'dm', id: e.id, threadId: e.dm_conversation_id, text: e.text, at: e.created_at,
            from: { id: e.sender_id, name: u.name, handle: u.username }, parts: { t: 'd', id: e.id, conv: e.dm_conversation_id },
            can: { reply: true },
          }));
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text) {
      const { parts } = decodeRef(ref);
      if (parts.t === 'd') {
        assertText('x.dm', text, { nothing: 'sent' });
        const r = await api(ctx, creds, { method: 'POST', path: `dm_conversations/${parts.conv}/messages`, json: { text } });
        return { id: r.data?.dm_event_id || null };
      }
      assertText('x.post', text, { nothing: 'sent' });
      const r = await api(ctx, creds, { method: 'POST', path: 'tweets', json: { text, reply: { in_reply_to_tweet_id: parts.id } } });
      return { id: r.data.id };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      if (parts.t !== 'm' || !parts.toMe) throw userError('X lets you hide only replies to your own posts.', { code: 'UNSUPPORTED' });
      await api(ctx, creds, { method: 'PUT', path: `tweets/${parts.id}/hidden`, json: { hidden: !!hidden } });
      return { hidden: !!hidden };
    },
    async delete() {
      throw userError('X lets an account delete only its own posts, not other people\'s replies or messages. Hide the reply instead.', { code: 'UNSUPPORTED' });
    },
  },

  async sendDm(ctx, creds, to, message) {
    assertText('x.dm', message.text || '', { nothing: 'sent' });
    const r = await api(ctx, creds, { method: 'POST', path: `dm_conversations/with/${to}/messages`, json: { text: message.text } });
    return { id: r.data?.dm_event_id || null };
  },
};
