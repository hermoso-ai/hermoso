import { defineAdapter, range, refUrl } from './_kit.mjs';

export const adapter = defineAdapter({
  id: 'xai',
  label: 'xAI',
  docs: 'https://docs.grok.com/docs/guides/image-generations',
  keyEnv: ['XAI_API_KEY'],
  baseEnv: 'XAI_BASE_URL',
  baseUrl: 'https://api.x.ai/v1',
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    image: [
      { id: 'grok-imagine-image-2', label: 'Grok Imagine Image 2.0', name: 'grok-imagine-image-2.0', refsMax: 1 },
      { id: 'grok-imagine-image', label: 'Grok Imagine Image', name: 'grok-imagine-image', refsMax: 1 },
    ],
    video: [
      { id: 'grok-imagine', label: 'Grok Imagine Video 1.5', name: 'grok-imagine-video-1.5', durations: range(1, 15), i2v: true, audio: true, refsMax: 1 },
      { id: 'grok-imagine-lite', label: 'Grok Imagine Video 1.5 Lite', name: 'grok-imagine-video-1.5-lite', durations: range(1, 15), i2v: true, audio: true, refsMax: 1 },
      { id: 'grok-imagine-video', label: 'Grok Imagine Video', name: 'grok-imagine-video', durations: range(1, 15), i2v: true, audio: true, refsMax: 1 },
    ],
  },

  async image(ctx, { prompt, refs = [], aspect, extra }, row) {
    const body = { model: row.name, prompt, n: 1, ...(aspect ? { aspect_ratio: aspect } : {}), ...extra };
    if (refs.length) body.image = { url: await refUrl(refs[0]), type: 'image_url' };
    const d = await ctx.json('image', refs.length ? '/images/edits' : '/images/generations', { body });
    const out = d?.data?.[0];
    if (out?.url) return ctx.result('image', row, { url: out.url, mimeType: null });
    if (out?.b64_json) return ctx.result('image', row, { data: Buffer.from(out.b64_json, 'base64'), mimeType: 'image/jpeg' });
    throw ctx.fail('no image came back.', { code: 'no_output' });
  },

  async video(ctx, { prompt, refImage, durationSeconds, aspect, resolution, extra }, row) {
    const body = { model: row.name, prompt, ...(durationSeconds != null ? { duration: Number(durationSeconds) } : {}), ...(aspect ? { aspect_ratio: aspect } : {}), ...(resolution ? { resolution } : {}), ...extra };
    if (refImage) body.image = { url: await refUrl(refImage) };
    const { request_id: id } = await ctx.json('video', '/videos/generations', { body });
    if (!id) throw ctx.fail('no request id came back.', { code: 'no_output' });
    const done = await ctx.poll(
      () => ctx.json('video', `/videos/${encodeURIComponent(id)}`, { method: 'GET' }),
      (v) => (v.status === 'done' ? 'done' : ['failed', 'expired'].includes(v.status) ? 'failed' : 'wait'),
      { why: (v) => v.error?.message || `the request ended ${v.status}.` },
    );
    if (!done.video?.url) throw ctx.fail('the request finished without a video.', { code: 'no_output' });
    return ctx.result('video', row, { url: done.video.url, mimeType: 'video/mp4', requestId: id });
  },
});
