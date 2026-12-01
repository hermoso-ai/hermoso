import { request, mediaList, inboxItem, decodeRef, requireField, userError, fetchBytes, metricsShape } from './_shared.js';
import { assertText } from '../limits.js';

const base = (c) => `${requireField(c, 'siteUrl', 'wordpress').replace(/\/$/, '')}/wp-json/wp/v2`;
const auth = (c) => ({ authorization: `Basic ${Buffer.from(`${requireField(c, 'username', 'wordpress')}:${requireField(c, 'appPassword', 'wordpress')}`).toString('base64')}` });
const api = (ctx, creds, { method = 'GET', path, query, json, body, headers = {} }) =>
  request(ctx, { method, url: `${base(creds)}/${path}`, query, json, body, headers: { ...auth(creds), ...headers }, platform: 'WordPress' }).then((r) => r.data);

const STATUS = { public: 'publish', draft: 'draft', private: 'private' };

export default {
  id: 'wordpress',
  label: 'WordPress',
  provider: 'wordpress',
  visibility: { public: 1, draft: 1, private: 1 },
  visibilityWhy: 'WordPress has no unlisted post: a post is published, private (only logged-in editors) or a draft.',
  textCap: 'wordpress.body',
  requiresMedia: false,

  validate(input) {
    if (!String(input.title || '').trim()) throw userError('A blog post needs a title. Nothing was published.');
    assertText('wordpress.body', input.text || '');
    if (mediaList(input).some((m) => m.type !== 'image')) throw userError('A WordPress featured image must be an image. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const media = mediaList(input);
    let featured;
    if (media.length) {
      const { bytes, contentType } = await fetchBytes(ctx, media[0].url, 'WordPress');
      const up = await api(ctx, creds, { method: 'POST', path: 'media', body: bytes, headers: { 'content-type': contentType, 'content-disposition': `attachment; filename="featured.${contentType.split('/')[1] || 'jpg'}"` } });
      featured = up.id;
      if (media[0].alt) await api(ctx, creds, { method: 'POST', path: `media/${up.id}`, json: { alt_text: media[0].alt } });
    }
    const o = input.options || {};
    await stage.markSent();
    const p = await api(ctx, creds, {
      method: 'POST', path: 'posts',
      json: { title: input.title, content: input.text || '', status: STATUS[input.visibility || 'public'], ...(featured ? { featured_media: featured } : {}), ...(o.excerpt ? { excerpt: o.excerpt } : {}), ...(o.categories ? { categories: o.categories } : {}), ...(o.tags ? { tags: o.tags } : {}), ...(o.slug ? { slug: o.slug } : {}) },
    });
    return { id: String(p.id), url: p.link || null, status: p.status };
  },

  async deletePost(ctx, creds, postId) {
    await api(ctx, creds, { method: 'DELETE', path: `posts/${postId}` });
    return { deleted: true, id: String(postId), note: 'Moved to the WordPress trash.' };
  },

  async metrics(ctx, creds, postId) {
    const d = await request(ctx, { url: `${base(creds)}/comments`, query: { post: postId, per_page: 1 }, headers: auth(creds), platform: 'WordPress' });
    return metricsShape('wordpress', postId, { comments: d.headers.get('x-wp-total') });
  },

  inbox: {
    kinds: ['comment'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const d = await api(ctx, creds, { path: 'comments', query: { per_page: Math.min(100, limit), status: 'all', context: 'edit' } });
      return d.map((c) => inboxItem('wordpress', {
        kind: 'comment', id: c.id, postId: c.post, text: String(c.content?.raw ?? c.content?.rendered ?? '').replace(/<[^>]+>/g, '').trim(), at: c.date_gmt ? `${c.date_gmt}Z` : null,
        hidden: c.status === 'hold', from: { name: c.author_name }, parts: { id: c.id, post: c.post }, can: { reply: true, hide: true, delete: true },
      }));
    },
    async reply(ctx, creds, ref, text) {
      const { parts } = decodeRef(ref);
      const c = await api(ctx, creds, { method: 'POST', path: 'comments', json: { post: parts.post, parent: parts.id, content: text } });
      return { id: String(c.id) };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      await api(ctx, creds, { method: 'POST', path: `comments/${parts.id}`, json: { status: hidden ? 'hold' : 'approved' } });
      return { hidden: !!hidden };
    },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      await api(ctx, creds, { method: 'DELETE', path: `comments/${parts.id}` });
      return { deleted: true };
    },
  },
};
