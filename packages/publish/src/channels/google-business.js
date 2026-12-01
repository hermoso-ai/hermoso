import { request, mediaList, inboxItem, decodeRef, requireField, userError } from './_shared.js';
import { googleToken } from './google.js';
import { assertText } from '../limits.js';

const V4 = 'https://mybusiness.googleapis.com/v4';
const CTA = new Set(['BOOK', 'ORDER', 'SHOP', 'LEARN_MORE', 'SIGN_UP', 'CALL']);

async function api(ctx, creds, { method = 'GET', path, query, json }) {
  const tk = await googleToken(ctx, creds, 'google_business');
  return (await request(ctx, { method, url: `${V4}/${path}`, query, json, headers: { authorization: `Bearer ${tk}` }, platform: 'Google Business Profile' })).data;
}
const parent = (c) => `${requireField(c, 'accountId', 'google_business').replace(/^(accounts\/)?/, 'accounts/')}/${requireField(c, 'locationId', 'google_business').replace(/^(locations\/)?/, 'locations/')}`;

const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

export default {
  id: 'google_business',
  label: 'Google Business Profile',
  provider: 'google_business',
  visibility: { public: 1 },
  visibilityWhy: 'A Business Profile post goes on the public listing on Search and Maps; Google has no draft, unlisted or private post.',
  textCap: 'google_business.post',
  requiresMedia: false,

  validate(input) {
    assertText('google_business.post', input.text || '');
    if (!String(input.text || '').trim()) throw userError('A Business Profile post needs text. Nothing was published.');
    const media = mediaList(input);
    if (media.length > 1 || media[0]?.type === 'video') throw userError('A Business Profile post carries at most one photo. Nothing was published.');
    const cta = input.options?.callToAction;
    if (cta && !CTA.has(String(cta.type))) throw userError(`callToAction.type must be one of ${[...CTA].join(', ')}. Nothing was published.`);
  },

  async publish(ctx, creds, input, stage) {
    const media = mediaList(input);
    const o = input.options || {};
    const body = { languageCode: o.languageCode || 'en', summary: input.text, topicType: o.topicType || 'STANDARD' };
    if (media.length) body.media = [{ mediaFormat: 'PHOTO', sourceUrl: media[0].url }];
    if (o.callToAction) body.callToAction = { actionType: o.callToAction.type, ...(o.callToAction.url ? { url: o.callToAction.url } : {}) };
    else if (input.link) body.callToAction = { actionType: 'LEARN_MORE', url: input.link };
    if (o.event) body.event = o.event;
    if (o.offer) body.offer = o.offer;
    await stage.markSent();
    const p = await api(ctx, creds, { method: 'POST', path: `${parent(creds)}/localPosts`, json: body });
    return { id: p.name, url: p.searchUrl || null, state: p.state || null };
  },

  async deletePost(ctx, creds, postId) {
    await api(ctx, creds, { method: 'DELETE', path: String(postId) });
    return { deleted: true, id: String(postId) };
  },

  inbox: {
    kinds: ['review'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const d = await api(ctx, creds, { path: `${parent(creds)}/reviews`, query: { pageSize: Math.min(50, limit) } });
      return (d.reviews || []).map((r) => inboxItem('google_business', {
        kind: 'review', id: r.reviewId, text: r.comment || '', at: r.updateTime || r.createTime,
        from: { name: r.reviewer?.displayName }, parts: { name: r.name },
        can: { reply: true, hide: false, delete: !!r.reviewReply },
        extra: { rating: STARS[r.starRating] ?? null, replied: !!r.reviewReply, reply: r.reviewReply?.comment || null },
      }));
    },
    async reply(ctx, creds, ref, text) {
      assertText('google_business.reviewReply', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const r = await api(ctx, creds, { method: 'PUT', path: `${parts.name}/reply`, json: { comment: text } });
      return { id: parts.name, updateTime: r.updateTime || null };
    },
    async hide() { throw userError('Google does not let a business hide a review. You can reply to it, or flag it on Google Maps.', { code: 'UNSUPPORTED' }); },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      await api(ctx, creds, { method: 'DELETE', path: `${parts.name}/reply` });
      return { deleted: true, what: 'reply' };
    },
  },
};
