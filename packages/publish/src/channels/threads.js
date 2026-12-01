import { awaitContainer, containerStep } from './meta.js';
import { request, mediaList, metricsShape, inboxItem, decodeRef, requireField, userError } from './_shared.js';
import { assertText } from '../limits.js';

const BASE = 'https://graph.threads.net/v1.0';
const token = (c) => requireField(c, 'accessToken', 'threads');
const uid = (c) => requireField(c, 'userId', 'threads');
const api = (ctx, tk, { method = 'GET', path, query = {}, form } = {}) =>
  request(ctx, { method, url: `${BASE}/${path}`, query: { ...query, access_token: tk }, form, platform: 'Threads', timeoutMs: 60000 }).then((r) => r.data);

async function container(ctx, creds, tk, form, label, video = false) {
  const c = await containerStep('Threads', () => api(ctx, tk, { method: 'POST', path: `${uid(creds)}/threads`, form }));
  await awaitContainer(ctx, {
    read: () => api(ctx, tk, { path: c.id, query: { fields: 'status,error_message' } }),
    statusField: 'status', platform: 'Threads', label, video,
  });
  return c.id;
}

export default {
  id: 'threads',
  label: 'Threads',
  provider: 'threads',
  visibility: { public: 1 },
  visibilityWhy: 'Threads has no unlisted, private or draft post.',
  textCap: 'threads.post',
  requiresMedia: false,

  validate(input) {
    assertText('threads.post', input.text || '');
    if (input.options?.longText) {
      assertText('threads.longText', input.options.longText);
      if (mediaList(input).length) throw userError('A Threads text attachment goes on a text-only post. Nothing was published.');
    }
    const media = mediaList(input);
    if (media.length > 20) throw userError('A Threads carousel holds at most 20 items. Nothing was published.');
    if (!input.text && !media.length) throw userError('A Threads post needs text or media. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const tk = token(creds);
    const media = mediaList(input);
    const o = input.options || {};
    const base = { text: input.text || undefined, reply_to_id: o.replyToId, reply_control: o.replyControl, topic_tag: o.topicTag };
    let cid;
    if (!media.length) {
      cid = await container(ctx, creds, tk, { ...base, media_type: 'TEXT', ...(o.longText ? { text_attachment: JSON.stringify({ plaintext: o.longText }) } : {}) }, 'post');
    } else if (media.length === 1) {
      const m = media[0];
      cid = await container(ctx, creds, tk, { ...base, media_type: m.type === 'video' ? 'VIDEO' : 'IMAGE', [m.type === 'video' ? 'video_url' : 'image_url']: m.url, alt_text: m.alt }, m.type, m.type === 'video');
    } else {
      const kids = [];
      for (const m of media) {
        kids.push(await container(ctx, creds, tk, { media_type: m.type === 'video' ? 'VIDEO' : 'IMAGE', [m.type === 'video' ? 'video_url' : 'image_url']: m.url, is_carousel_item: true, alt_text: m.alt }, `carousel item ${kids.length + 1}`, m.type === 'video'));
      }
      cid = await container(ctx, creds, tk, { ...base, media_type: 'CAROUSEL', children: kids.join(',') }, 'carousel');
    }
    await stage.markSent();
    const p = await api(ctx, tk, { method: 'POST', path: `${uid(creds)}/threads_publish`, form: { creation_id: cid } });
    const out = { id: String(p.id), containerId: cid, url: null };
    try { out.url = (await api(ctx, tk, { path: p.id, query: { fields: 'permalink' } })).permalink || null; } catch {  }
    return out;
  },

  async deletePost(ctx, creds, postId) {
    await api(ctx, token(creds), { method: 'DELETE', path: String(postId) });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const d = await api(ctx, token(creds), { path: `${postId}/insights`, query: { metric: 'views,likes,replies,reposts,quotes,shares' } });
    const v = {};
    for (const row of d.data || []) v[row.name] = row.values?.[0]?.value ?? row.total_value?.value;
    return metricsShape('threads', postId, { views: v.views, likes: v.likes, comments: v.replies, shares: (v.reposts ?? 0) + (v.quotes ?? 0) + (v.shares ?? 0) }, { reposts: v.reposts ?? null, quotes: v.quotes ?? null });
  },

  inbox: {
    kinds: ['comment', 'mention'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const tk = token(creds);
      const items = [];
      const posts = await api(ctx, tk, { path: `${uid(creds)}/threads`, query: { limit: 10, fields: 'id,timestamp' } });
      for (const post of posts.data || []) {
        const r = await api(ctx, tk, { path: `${post.id}/replies`, query: { limit, fields: 'id,text,username,timestamp,hide_status' } });
        for (const c of r.data || []) {
          items.push(inboxItem('threads', {
            kind: 'comment', id: c.id, postId: post.id, text: c.text, at: c.timestamp, hidden: c.hide_status === 'HIDDEN',
            from: { handle: c.username }, parts: { id: c.id }, can: { reply: true, hide: true, delete: false },
          }));
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text) {
      assertText('threads.reply', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const tk = token(creds);
      const cid = await container(ctx, creds, tk, { media_type: 'TEXT', text, reply_to_id: parts.id }, 'reply');
      const p = await api(ctx, tk, { method: 'POST', path: `${uid(creds)}/threads_publish`, form: { creation_id: cid } });
      return { id: p.id };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      await api(ctx, token(creds), { method: 'POST', path: `${parts.id}/manage_reply`, form: { hide: !!hidden } });
      return { hidden: !!hidden };
    },
    async delete() {
      throw userError('Threads lets an account delete only its own posts, not other people\'s replies. Hide the reply instead.', { code: 'UNSUPPORTED' });
    },
  },
};
