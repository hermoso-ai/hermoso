import { graph, awaitContainer, containerStep } from './meta.js';
import { mediaList, metricsShape, inboxItem, decodeRef, requireField, userError } from './_shared.js';
import { assertText } from '../limits.js';

const token = (c) => requireField(c, 'accessToken', 'instagram');
const igId = (c) => requireField(c, 'igUserId', 'instagram');
export const IG_CAROUSEL_MAX = 10;

async function createAndWait(ctx, creds, tk, form, { label, video }) {
  const c = await containerStep('Instagram', () => graph(ctx, creds, tk, { method: 'POST', path: `${igId(creds)}/media`, form, platform: 'Instagram', timeoutMs: 60000 }));
  await awaitContainer(ctx, {
    read: () => graph(ctx, creds, tk, { path: c.id, query: { fields: 'status_code' }, platform: 'Instagram' }),
    platform: 'Instagram', label, video,
  });
  return c.id;
}

export default {
  id: 'instagram',
  label: 'Instagram',
  provider: 'instagram',
  visibility: { public: 1 },
  visibilityWhy: 'Instagram publishes immediately when it publishes at all; it has no unlisted, private or draft post.',
  textCap: 'instagram.caption',
  requiresMedia: true,

  validate(input) {
    assertText('instagram.caption', input.text || '');
    if (input.firstComment) assertText('post.firstComment', input.firstComment);
    const media = mediaList(input);
    if (!media.length) throw userError('An Instagram post needs at least one image or video. Nothing was published.');
    if (media.length > IG_CAROUSEL_MAX) throw userError(`An Instagram carousel holds at most ${IG_CAROUSEL_MAX} items; this has ${media.length}. Nothing was published.`);
    if (input.options?.story && media.length > 1) throw userError('An Instagram story is one image or video. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const tk = token(creds);
    const media = mediaList(input);
    const o = input.options || {};
    const caption = input.text || undefined;
    const collab = Array.isArray(o.collaborators) && o.collaborators.length ? JSON.stringify(o.collaborators) : undefined;
    let containerId;
    if (o.story) {
      const m = media[0];
      containerId = await createAndWait(ctx, creds, tk, { media_type: 'STORIES', [m.type === 'video' ? 'video_url' : 'image_url']: m.url }, { label: 'story', video: m.type === 'video' });
    } else if (media.length === 1) {
      const m = media[0];
      const form = m.type === 'video'
        ? { media_type: 'REELS', video_url: m.url, caption, share_to_feed: o.shareToFeed === false ? false : undefined, cover_url: o.coverUrl, thumb_offset: o.thumbOffsetMs, collaborators: collab, trial_params: o.trialReel ? JSON.stringify({ graduation_strategy: o.trialReel === 'auto' ? 'SS_PERFORMANCE' : 'MANUAL' }) : undefined }
        : { image_url: m.url, caption, alt_text: m.alt, collaborators: collab };
      containerId = await createAndWait(ctx, creds, tk, form, { label: m.type === 'video' ? 'video' : 'image', video: m.type === 'video' });
    } else {
      const children = [];
      for (const m of media) {
        const form = m.type === 'video'
          ? { media_type: 'VIDEO', video_url: m.url, is_carousel_item: true }
          : { image_url: m.url, is_carousel_item: true, alt_text: m.alt };
        children.push(await createAndWait(ctx, creds, tk, form, { label: `carousel item ${children.length + 1}`, video: m.type === 'video' }));
      }
      containerId = await createAndWait(ctx, creds, tk, { media_type: 'CAROUSEL', children: children.join(','), caption, collaborators: collab }, { label: 'carousel' });
    }
    await stage.markSent();
    const p = await graph(ctx, creds, tk, { method: 'POST', path: `${igId(creds)}/media_publish`, form: { creation_id: containerId }, platform: 'Instagram', timeoutMs: 60000 });
    const out = { id: String(p.id), containerId };
    try {
      const d = await graph(ctx, creds, tk, { path: p.id, query: { fields: 'permalink' }, platform: 'Instagram' });
      out.url = d.permalink || null;
    } catch { out.url = null; }
    if (input.firstComment && !o.story) {
      try {
        const c = await graph(ctx, creds, tk, { method: 'POST', path: `${p.id}/comments`, form: { message: input.firstComment }, platform: 'Instagram' });
        out.firstComment = { ok: true, id: c.id };
      } catch (e) { out.firstComment = { ok: false, error: `The post is live, but its first comment was not added: ${e.message}` }; }
    }
    return out;
  },

  async deletePost(ctx, creds, postId) {
    await graph(ctx, creds, token(creds), { method: 'DELETE', path: String(postId), platform: 'Instagram' });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const d = await graph(ctx, creds, token(creds), { path: `${postId}/insights`, query: { metric: 'views,reach,likes,comments,shares,saved' }, platform: 'Instagram' });
    const v = {};
    for (const row of d.data || []) v[row.name] = row.values?.[0]?.value ?? row.total_value?.value;
    return metricsShape('instagram', postId, { views: v.views, reach: v.reach, likes: v.likes, comments: v.comments, shares: v.shares, saves: v.saved });
  },

  inbox: {
    kinds: ['comment', 'dm'],
    async list(ctx, creds, { limit = 25, kinds } = {}) {
      const tk = token(creds);
      const items = [];
      if (!kinds || kinds.includes('comment')) {
        const d = await graph(ctx, creds, tk, {
          path: `${igId(creds)}/media`,
          query: { limit: 10, fields: `id,caption,timestamp,comments.limit(${limit}){id,text,username,timestamp,hidden,from}` },
          platform: 'Instagram',
        });
        for (const post of d.data || []) {
          for (const c of post.comments?.data || []) {
            items.push(inboxItem('instagram', {
              kind: 'comment', id: c.id, postId: post.id, text: c.text, at: c.timestamp, hidden: !!c.hidden,
              from: { id: c.from?.id, handle: c.username || c.from?.username },
              parts: { t: 'c', id: c.id, postId: post.id }, can: { reply: true, hide: true, delete: true },
            }));
          }
        }
      }
      if (!kinds || kinds.includes('dm')) {
        const owner = creds.pageId || igId(creds);
        const d = await graph(ctx, creds, tk, { path: `${owner}/conversations`, query: { platform: 'instagram', fields: 'id,updated_time,messages.limit(5){id,message,from,created_time}' }, platform: 'Instagram' });
        for (const conv of d.data || []) {
          for (const m of conv.messages?.data || []) {
            if (m.from?.id === igId(creds)) continue;
            items.push(inboxItem('instagram', {
              kind: 'dm', id: m.id, threadId: conv.id, text: m.message, at: m.created_time,
              from: { id: m.from?.id, handle: m.from?.username }, parts: { t: 'd', id: m.id, to: m.from?.id },
              can: { reply: true },
            }));
          }
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text) {
      const { parts } = decodeRef(ref);
      if (parts.t === 'd') return sendDm(ctx, creds, parts.to, { text });
      assertText('meta.commentReply', text, { nothing: 'sent' });
      const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${parts.id}/replies`, form: { message: text }, platform: 'Instagram' });
      return { id: r.id };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      if (parts.t === 'd') throw userError('Instagram has no way to hide a direct message through its API.');
      await graph(ctx, creds, token(creds), { method: 'POST', path: parts.id, form: { hide: !!hidden }, platform: 'Instagram' });
      return { hidden: !!hidden };
    },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      if (parts.t === 'd') throw userError('Instagram has no way to delete a received direct message through its API.');
      await graph(ctx, creds, token(creds), { method: 'DELETE', path: parts.id, platform: 'Instagram' });
      return { deleted: true };
    },
  },

  async sendDm(ctx, creds, to, message) { return sendDm(ctx, creds, to, message); },

  async privateReply(ctx, creds, commentId, message) {
    const owner = creds.pageId || igId(creds);
    const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${owner}/messages`, json: { recipient: { comment_id: commentId }, message }, platform: 'Instagram' });
    return { id: r.message_id || null, recipientId: r.recipient_id || null };
  },
};

async function sendDm(ctx, creds, to, message) {
  if (message.text) assertText('instagram.dm', message.text, { nothing: 'sent' });
  const owner = creds.pageId || igId(creds);
  const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${owner}/messages`, json: { recipient: { id: to }, message }, platform: 'Instagram' });
  return { id: r.message_id || null };
}
