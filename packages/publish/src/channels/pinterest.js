import { request, multipart, pollUntil, mediaList, metricsShape, requireField, userError, fetchBytes, PublishError } from './_shared.js';
import { assertText } from '../limits.js';

const BASE = 'https://api.pinterest.com/v5';
const api = (ctx, creds, { method = 'GET', path, query, json }) =>
  request(ctx, { method, url: `${creds.sandbox ? 'https://api-sandbox.pinterest.com/v5' : BASE}/${path}`, query, json, headers: { authorization: `Bearer ${requireField(creds, 'accessToken', 'pinterest')}` }, platform: 'Pinterest' }).then((r) => r.data);

async function uploadVideo(ctx, creds, m) {
  const reg = await api(ctx, creds, { method: 'POST', path: 'media', json: { media_type: 'video' } });
  const { bytes, contentType } = await fetchBytes(ctx, m.url, 'Pinterest');
  const mp = multipart([...Object.entries(reg.upload_parameters || {}), ['file', { data: bytes, filename: 'video.mp4', contentType }]]);
  await request(ctx, { method: 'POST', url: reg.upload_url, body: mp.body, headers: { 'content-type': mp.contentType }, platform: 'Pinterest', timeoutMs: 300000 });
  const r = await pollUntil(ctx, {
    read: () => api(ctx, creds, { path: `media/${reg.media_id}` }),
    done: (s) => s.status === 'succeeded',
    fail: (s) => (s.status === 'failed' ? new PublishError('Pinterest could not process that video. Nothing was posted.', { status: 400, publishedNothing: true, platform: 'Pinterest' }) : null),
    waits: [2000, 3000, 5000, 10000],
    budgetMs: 10 * 60 * 1000,
  });
  if (!r.ok) throw new PublishError('Pinterest was still processing that video after 10 minutes, so nothing was posted.', { status: 504, publishedNothing: true, retryable: true, platform: 'Pinterest' });
  return reg.media_id;
}

const day = (t) => new Date(t).toISOString().slice(0, 10);

export default {
  id: 'pinterest',
  label: 'Pinterest',
  provider: 'pinterest',
  visibility: { public: 1 },
  visibilityWhy: 'A Pin is saved to a board; who sees it is decided by the board (a secret board keeps it private).',
  textCap: 'pinterest.description',
  requiresMedia: true,

  validate(input) {
    const media = mediaList(input);
    if (!media.length) throw userError('A Pin needs an image or a video. Nothing was published.');
    if (media.some((m) => m.type === 'video') && media.length > 1) throw userError('A Pin carries one video, or up to 5 images. Nothing was published.');
    if (media.length > 5) throw userError('A Pin carries at most 5 images. Nothing was published.');
    if (input.title) assertText('pinterest.title', input.title);
    assertText('pinterest.description', input.text || '');
  },

  async publish(ctx, creds, input, stage) {
    const o = input.options || {};
    const board = o.boardId || creds.boardId;
    if (!board) throw userError('A Pin needs a board: pass options.boardId or set boardId on the Pinterest credentials. Nothing was published.');
    const media = mediaList(input);
    let source;
    if (media[0].type === 'video') {
      const id = await uploadVideo(ctx, creds, media[0]);
      source = { source_type: 'video_id', media_id: id, ...(o.coverUrl ? { cover_image_url: o.coverUrl } : { cover_image_key_frame_time: Number(o.coverKeyFrameTime || 0) }) };
    } else if (media.length === 1) source = { source_type: 'image_url', url: media[0].url };
    else source = { source_type: 'multiple_image_urls', items: media.map((m) => ({ url: m.url, ...(m.alt ? { description: m.alt } : {}) })) };
    await stage.markSent();
    const pin = await api(ctx, creds, {
      method: 'POST', path: 'pins',
      json: { board_id: String(board), ...(o.boardSectionId ? { board_section_id: o.boardSectionId } : {}), title: input.title || undefined, description: input.text || undefined, link: input.link || undefined, alt_text: media[0].alt || undefined, media_source: source },
    });
    return { id: String(pin.id), url: `https://www.pinterest.com/pin/${pin.id}/` };
  },

  async deletePost(ctx, creds, postId) {
    await api(ctx, creds, { method: 'DELETE', path: `pins/${postId}` });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const now = ctx.now();
    const d = await api(ctx, creds, {
      path: `pins/${postId}/analytics`,
      query: { start_date: day(now - 89 * 86400000), end_date: day(now), metric_types: 'IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK,VIDEO_MRC_VIEW' },
    });
    const s = d.all?.summary_metrics || {};
    return metricsShape('pinterest', postId, { impressions: s.IMPRESSION, saves: s.SAVE, clicks: (s.PIN_CLICK ?? 0) + (s.OUTBOUND_CLICK ?? 0), views: s.VIDEO_MRC_VIEW }, { outboundClicks: s.OUTBOUND_CLICK ?? null, window: '90 days' });
  },
};
