import { request, pollUntil, mediaList, metricsShape, inboxItem, decodeRef, requireField, userError, fetchBytes, PublishError } from './_shared.js';
import { assertText } from '../limits.js';

const BASE = 'https://api.linkedin.com/rest';
export const DEFAULT_LINKEDIN_VERSION = '202607';
const headers = (c) => ({
  authorization: `Bearer ${requireField(c, 'accessToken', 'linkedin')}`,
  'linkedin-version': c.version || DEFAULT_LINKEDIN_VERSION,
  'x-restli-protocol-version': '2.0.0',
});
const api = (ctx, creds, { method = 'GET', path, query, json, timeoutMs = 30000 } = {}) =>
  request(ctx, { method, url: `${BASE}/${path}`, query, json, headers: headers(creds), platform: 'LinkedIn', timeoutMs });
const enc = encodeURIComponent;

async function uploadImage(ctx, creds, author, m) {
  const { bytes } = await fetchBytes(ctx, m.url, 'LinkedIn');
  const init = (await api(ctx, creds, { method: 'POST', path: 'images?action=initializeUpload', json: { initializeUploadRequest: { owner: author } } })).data.value;
  await request(ctx, { method: 'PUT', url: init.uploadUrl, body: bytes, headers: { authorization: headers(creds).authorization }, platform: 'LinkedIn', timeoutMs: 300000 });
  return init.image;
}

async function uploadVideo(ctx, creds, author, m) {
  const { bytes } = await fetchBytes(ctx, m.url, 'LinkedIn');
  const init = (await api(ctx, creds, { method: 'POST', path: 'videos?action=initializeUpload', json: { initializeUploadRequest: { owner: author, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false } } })).data.value;
  const etags = [];
  for (const ins of init.uploadInstructions || []) {
    const r = await request(ctx, { method: 'PUT', url: ins.uploadUrl, body: bytes.subarray(ins.firstByte, ins.lastByte + 1), headers: { 'content-type': 'application/octet-stream' }, platform: 'LinkedIn', timeoutMs: 300000 });
    etags.push(r.headers.get('etag'));
  }
  await api(ctx, creds, { method: 'POST', path: 'videos?action=finalizeUpload', json: { finalizeUploadRequest: { video: init.video, uploadToken: init.uploadToken || '', uploadedPartIds: etags } } });
  const r = await pollUntil(ctx, {
    read: async () => (await api(ctx, creds, { path: `videos/${enc(init.video)}` })).data,
    done: (v) => v.status === 'AVAILABLE',
    fail: (v) => (v.status === 'PROCESSING_FAILED' ? new PublishError(`LinkedIn could not process that video${v.processingFailureReason ? `: ${v.processingFailureReason}` : ''}. Nothing was posted.`, { status: 400, publishedNothing: true, platform: 'LinkedIn' }) : null),
    waits: [2000, 3000, 5000, 10000],
    budgetMs: 10 * 60 * 1000,
  });
  if (!r.ok) throw new PublishError('LinkedIn was still processing that video after 10 minutes, so nothing was posted. Try again shortly.', { status: 504, publishedNothing: true, retryable: true, platform: 'LinkedIn' });
  return init.video;
}

export default {
  id: 'linkedin',
  label: 'LinkedIn',
  provider: 'linkedin',
  visibility: { public: 1 },
  visibilityWhy: 'A LinkedIn post publishes to the profile or Page; LinkedIn has no unlisted, private or draft post.',
  textCap: 'linkedin.commentary',
  requiresMedia: false,

  validate(input) {
    assertText('linkedin.commentary', input.text || '');
    if (input.firstComment) assertText('post.firstComment', input.firstComment);
    const media = mediaList(input);
    if (media.some((m) => m.type === 'video') && media.length > 1) throw userError('A LinkedIn post carries one video, or up to 20 images. Nothing was published.');
    if (media.length > 20) throw userError('A LinkedIn post carries at most 20 images. Nothing was published.');
    if (!input.text && !media.length) throw userError('A LinkedIn post needs text or media. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const author = requireField(creds, 'author', 'linkedin');
    const media = mediaList(input);
    const body = {
      author,
      commentary: input.text || '',
      visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    };
    if (media.length === 1) {
      const m = media[0];
      const id = m.type === 'video' ? await uploadVideo(ctx, creds, author, m) : await uploadImage(ctx, creds, author, m);
      body.content = { media: { id, ...(m.alt ? { altText: m.alt } : {}), ...(input.title ? { title: input.title } : {}) } };
    } else if (media.length > 1) {
      const images = [];
      for (const m of media) images.push({ id: await uploadImage(ctx, creds, author, m), ...(m.alt ? { altText: m.alt } : {}) });
      body.content = { multiImage: { images } };
    } else if (input.link) {
      body.content = { article: { source: input.link, ...(input.title ? { title: input.title } : {}) } };
    }
    await stage.markSent();
    const r = await api(ctx, creds, { method: 'POST', path: 'posts', json: body });
    const id = r.headers.get('x-restli-id') || r.data?.id;
    if (!id) throw new PublishError('LinkedIn accepted the post but did not return its id.', { status: 502, unresolved: true, platform: 'LinkedIn' });
    const out = { id, url: `https://www.linkedin.com/feed/update/${id}` };
    if (input.firstComment) {
      try {
        const c = await api(ctx, creds, { method: 'POST', path: `socialActions/${enc(id)}/comments`, json: { actor: author, object: id, message: { text: input.firstComment } } });
        out.firstComment = { ok: true, id: c.headers.get('x-restli-id') || c.data?.id || null };
      } catch (e) { out.firstComment = { ok: false, error: `The post is live, but its first comment was not added: ${e.message}` }; }
    }
    return out;
  },

  async deletePost(ctx, creds, postId) {
    await api(ctx, creds, { method: 'DELETE', path: `posts/${enc(postId)}` });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const s = (await api(ctx, creds, { path: `socialActions/${enc(postId)}` })).data || {};
    const extra = {};
    const partial = [];
    let impressions = null, clicks = null, shares = null;
    const author = creds.author || '';
    if (author.startsWith('urn:li:organization:')) {
      try {
        const key = postId.includes(':ugcPost:') ? 'ugcPosts' : 'shares';
        const st = (await api(ctx, creds, { path: `organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${enc(author)}&${key}=List(${enc(postId)})` })).data;
        const t = st.elements?.[0]?.totalShareStatistics || {};
        impressions = t.impressionCount; clicks = t.clickCount; shares = t.shareCount;
      } catch (e) { partial.push(`statistics: ${e.message}`); }
    }
    if (partial.length) extra.partial = partial;
    return metricsShape('linkedin', postId, {
      likes: s.likesSummary?.totalLikes, comments: s.commentsSummary?.aggregatedTotalComments ?? s.commentsSummary?.totalFirstLevelComments,
      impressions, clicks, shares,
    }, extra);
  },

  inbox: {
    kinds: ['comment'],
    async list(ctx, creds, { limit = 25, postIds = [] } = {}) {
      const items = [];
      const author = requireField(creds, 'author', 'linkedin');
      let ids = postIds;
      if (!ids.length) {
        const r = await api(ctx, creds, { path: 'posts', query: { q: 'author', author, count: 10 } });
        ids = (r.data.elements || []).map((p) => p.id);
      }
      for (const pid of ids) {
        const r = await api(ctx, creds, { path: `socialActions/${enc(pid)}/comments`, query: { count: limit } });
        for (const c of r.data.elements || []) {
          if (c.actor === author) continue;
          items.push(inboxItem('linkedin', {
            kind: 'comment', id: c.id || c['$URN'], postId: pid, text: c.message?.text, at: c.created?.time,
            from: { id: c.actor }, parts: { id: c.id, postId: pid, urn: c.commentUrn || c['$URN'] || null },
            can: { reply: true, hide: false, delete: true },
          }));
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text) {
      assertText('linkedin.comment', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const author = requireField(creds, 'author', 'linkedin');
      const json = { actor: author, object: parts.postId, message: { text } };
      if (parts.urn) json.parentComment = parts.urn;
      const r = await api(ctx, creds, { method: 'POST', path: `socialActions/${enc(parts.urn || parts.postId)}/comments`, json });
      return { id: r.headers.get('x-restli-id') || r.data?.id || null };
    },
    async hide() {
      throw userError('LinkedIn\'s API has no way to hide a comment. Delete it instead.', { code: 'UNSUPPORTED' });
    },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      const author = requireField(creds, 'author', 'linkedin');
      await api(ctx, creds, { method: 'DELETE', path: `socialActions/${enc(parts.postId)}/comments/${enc(parts.id)}`, query: { actor: author } });
      return { deleted: true };
    },
  },
};
