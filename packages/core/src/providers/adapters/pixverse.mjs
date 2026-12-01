import crypto from 'node:crypto';
import { defineAdapter, range } from './_kit.mjs';

const RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1', '2:3', '3:2', '21:9'];
const pv = (id, label, name) => ({ id, label, name, aspects: RATIOS, durations: range(1, 15), audio: true, i2v: true, refsMax: 1 });

function checked(ctx, d) {
  if (d?.ErrCode !== 0) throw ctx.fail(d?.ErrMsg || `request refused (ErrCode ${d?.ErrCode}).`, { code: `pixverse_${d?.ErrCode}` });
  return d.Resp || {};
}

export const adapter = defineAdapter({
  id: 'pixverse',
  label: 'PixVerse',
  docs: 'https://docs.platform.pixverse.ai/text-to-video-generation-13016634e0',
  keyEnv: ['PIXVERSE_API_KEY'],
  baseEnv: 'PIXVERSE_BASE_URL',
  baseUrl: 'https://app-api.pixverse.ai',
  pollMs: 4000,
  auth: (key) => ({ 'API-KEY': key, 'Ai-trace-id': crypto.randomUUID() }),
  models: { video: [pv('pixverse-v6', 'PixVerse V6', 'v6'), pv('pixverse-v6-max', 'PixVerse V6 Max', 'v6-max'), pv('pixverse-v5.6', 'PixVerse V5.6', 'v5.6')] },

  async video(ctx, { prompt, refImage, durationSeconds, aspect, audio, resolution, extra }, row) {
    const body = { model: row.name, prompt, duration: Number(durationSeconds ?? 5), quality: resolution || '720p', generate_audio_switch: audio !== false };
    let path = '/openapi/v2/video/text/generate';
    if (refImage) {
      const form = new FormData();
      if (typeof refImage === 'string' && /^https?:/.test(refImage)) form.append('image_url', refImage); else {
        const r = await ctx.refData(refImage); form.append('image', new Blob([r.data], { type: r.mimeType }), 'frame');
      }
      const up = checked(ctx, await ctx.json('video', '/openapi/v2/image/upload', { body: form }));
      body.img_id = up.img_id; path = '/openapi/v2/video/img/generate';
    } else body.aspect_ratio = aspect || '16:9';
    Object.assign(body, extra);
    const { video_id: id } = checked(ctx, await ctx.json('video', path, { body }));
    const done = await ctx.poll(
      async () => checked(ctx, await ctx.json('video', `/openapi/v2/video/result/${encodeURIComponent(id)}`, { method: 'GET' })),
      (r) => (r.status === 1 && r.url ? 'done' : r.status === 7 || r.status === 8 ? 'failed' : 'wait'),
      { why: (r) => (r.status === 7 ? 'content moderation failed.' : 'the generation failed.') },
    );
    return ctx.result('video', row, { url: done.url, mimeType: 'video/mp4', durationSeconds: done.duration ?? null, videoId: id });
  },
});
