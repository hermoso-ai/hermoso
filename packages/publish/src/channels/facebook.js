import { graph } from './meta.js';
import { mediaList, metricsShape, inboxItem, decodeRef, requireField, userError } from './_shared.js';
import { assertText } from '../limits.js';

const token = (c) => requireField(c, 'pageAccessToken', 'facebook');
const pageId = (c) => requireField(c, 'pageId', 'facebook');

export default {
  id: 'facebook',
  label: 'Facebook Page',
  provider: 'facebook',
  visibility: { public: 1, draft: 1 },
  visibilityWhy: 'A Facebook Page post is either published or held as an unpublished draft; there is no unlisted or private post.',
  textCap: 'facebook.post',
  requiresMedia: false,

  validate(input) {
    assertText('facebook.post', input.text || '');
    if (input.firstComment) assertText('post.firstComment', input.firstComment);
    const media = mediaList(input);
    if (media.some((m) => m.type === 'video') && media.length > 1) throw userError('A Facebook post carries one video, or up to 10 photos. Nothing was published.');
    if (media.length > 10) throw userError('A Facebook post carries at most 10 photos. Nothing was published.');
    if (!input.text && !media.length && !input.link) throw userError('A Facebook post needs text, a link or media. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const pid = pageId(creds);
    const tk = token(creds);
    const media = mediaList(input);
    const published = input.visibility !== 'draft';
    let res;
    if (!media.length) {
      await stage.markSent();
      res = await graph(ctx, creds, tk, { method: 'POST', path: `${pid}/feed`, form: { message: input.text || undefined, link: input.link || undefined, published }, platform: 'Facebook' });
    } else if (media[0].type === 'video') {
      await stage.markSent();
      const v = await graph(ctx, creds, tk, { method: 'POST', path: `${pid}/videos`, form: { file_url: media[0].url, description: input.text || undefined, title: input.title || undefined, published }, platform: 'Facebook', timeoutMs: 120000 });
      res = { id: v.post_id || v.id, videoId: v.id };
    } else if (media.length === 1) {
      await stage.markSent();
      const p = await graph(ctx, creds, tk, { method: 'POST', path: `${pid}/photos`, form: { url: media[0].url, message: input.text || undefined, alt_text_custom: media[0].alt || undefined, published }, platform: 'Facebook' });
      res = { id: p.post_id || p.id, photoId: p.id };
    } else {
      const ids = [];
      for (const m of media) {
        const p = await graph(ctx, creds, tk, { method: 'POST', path: `${pid}/photos`, form: { url: m.url, published: false, alt_text_custom: m.alt || undefined }, platform: 'Facebook' });
        ids.push(p.id);
      }
      const form = { message: input.text || undefined, published };
      ids.forEach((id, i) => { form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
      await stage.markSent();
      res = await graph(ctx, creds, tk, { method: 'POST', path: `${pid}/feed`, form, platform: 'Facebook' });
    }
    const id = String(res.id);
    const out = { id, url: `https://www.facebook.com/${id}`, status: published ? 'published' : 'draft' };
    if (input.firstComment && published) out.firstComment = await firstComment(ctx, creds, tk, id, input.firstComment);
    return out;
  },

  async deletePost(ctx, creds, postId) {
    await graph(ctx, creds, token(creds), { method: 'DELETE', path: String(postId), platform: 'Facebook' });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const tk = token(creds);
    const base = await graph(ctx, creds, tk, { path: String(postId), query: { fields: 'shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)' }, platform: 'Facebook' });
    const partial = [];
    let ins = {};
    try {
      const d = await graph(ctx, creds, tk, { path: `${postId}/insights`, query: { metric: 'post_impressions,post_impressions_unique,post_clicks' }, platform: 'Facebook' });
      for (const row of d.data || []) ins[row.name] = row.values?.[0]?.value;
    } catch (e) { partial.push(`insights: ${e.message}`); }
    return metricsShape('facebook', postId, {
      likes: base.reactions?.summary?.total_count,
      comments: base.comments?.summary?.total_count,
      shares: base.shares?.count ?? (base.shares ? null : 0),
      impressions: ins.post_impressions,
      reach: ins.post_impressions_unique,
      clicks: ins.post_clicks,
    }, partial.length ? { partial } : {});
  },

  inbox: {
    kinds: ['comment'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const pid = pageId(creds);
      const d = await graph(ctx, creds, token(creds), {
        path: `${pid}/feed`,
        query: { limit: 10, fields: `id,message,created_time,comments.limit(${limit}).order(reverse_chronological){id,message,from,created_time,is_hidden,can_hide,can_remove}` },
        platform: 'Facebook',
      });
      const items = [];
      for (const post of d.data || []) {
        for (const c of post.comments?.data || []) {
          if (c.from?.id === pid) continue;
          items.push(inboxItem('facebook', {
            kind: 'comment', id: c.id, postId: post.id, text: c.message, at: c.created_time, hidden: !!c.is_hidden,
            from: { id: c.from?.id, name: c.from?.name }, parts: { id: c.id, postId: post.id, account: pid },
            can: { reply: true, hide: c.can_hide !== false, delete: c.can_remove !== false },
          }));
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text) {
      assertText('meta.commentReply', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${parts.id}/comments`, form: { message: text }, platform: 'Facebook' });
      return { id: r.id };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      await graph(ctx, creds, token(creds), { method: 'POST', path: parts.id, form: { is_hidden: !!hidden }, platform: 'Facebook' });
      return { hidden: !!hidden };
    },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      await graph(ctx, creds, token(creds), { method: 'DELETE', path: parts.id, platform: 'Facebook' });
      return { deleted: true };
    },
  },

  /** Private reply to a comment (comment-to-DM). Meta allows one within 7 days of the comment. */
  async privateReply(ctx, creds, commentId, message) {
    const r = await graph(ctx, creds, token(creds), { method: 'POST', path: `${pageId(creds)}/messages`, json: { recipient: { comment_id: commentId }, message }, platform: 'Messenger' });
    return { id: r.message_id || r.id || null, recipientId: r.recipient_id || null };
  },
};

async function firstComment(ctx, creds, tk, postId, text) {
  try {
    const r = await graph(ctx, creds, tk, { method: 'POST', path: `${postId}/comments`, form: { message: text }, platform: 'Facebook' });
    return { ok: true, id: r.id };
  } catch (e) {
    return { ok: false, error: `The post is live, but its first comment was not added: ${e.message}` };
  }
}
