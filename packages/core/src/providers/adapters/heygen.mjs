import { defineAdapter, range } from './_kit.mjs';

async function asset(ctx, ref) {
  if (typeof ref === 'string' && /^https?:/.test(ref)) return { type: 'url', url: ref };
  const r = await ctx.refData(ref);
  return { type: 'base64', media_type: r.mimeType, data: r.data.toString('base64') };
}

export const adapter = defineAdapter({
  id: 'heygen',
  label: 'HeyGen',
  docs: 'https://developers.heygen.com/docs/models/heygen-video.md',
  keyEnv: ['HEYGEN_API_KEY'],
  baseEnv: 'HEYGEN_BASE_URL',
  baseUrl: 'https://api.heygen.com',
  auth: (key) => ({ 'x-api-key': key }),
  models: {
    video: [{ id: 'heygen-video', label: 'HeyGen Video', name: 'heygen-video-1', aspects: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], durations: range(5, 30), i2v: true, audio: true, refsMax: 9 }],
  },

  async video(ctx, { prompt, refImage, refs = [], durationSeconds, aspect, resolution, extra }, row) {
    const body = { model: row.name, prompt, mode: refImage ? 'image_to_video' : refs.length ? 'reference_to_video' : 'text_to_video' };
    if (durationSeconds != null) body.duration = Number(durationSeconds);
    if (aspect && !refImage) body.aspect_ratio = aspect;
    if (resolution) body.resolution = resolution;
    if (refImage) body.image = await asset(ctx, refImage);
    if (refs.length) body.reference_images = await Promise.all(refs.map((r) => asset(ctx, r)));
    Object.assign(body, extra);
    const created = await ctx.json('video', '/v3/models/videos', { body });
    const id = created?.data?.video_id;
    if (!id) throw ctx.fail('no video id came back.', { code: 'no_output' });
    const done = await ctx.poll(
      async () => (await ctx.json('video', `/v3/models/videos/${encodeURIComponent(id)}`, { method: 'GET' }))?.data || {},
      (v) => (v.status === 'completed' ? 'done' : ['failed', 'cancelled'].includes(v.status) ? 'failed' : 'wait'),
      { why: (v) => v.failure_message || v.failure_code },
    );
    if (!done.video_url) throw ctx.fail('the video finished without a URL.', { code: 'no_output' });
    return ctx.result('video', row, { url: done.video_url, mimeType: 'video/mp4', durationSeconds: done.duration ?? null, videoId: id });
  },
});
