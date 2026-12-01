import { defineAdapter } from './_kit.mjs';

const ASPECTS = ['3:1', '2:1', '21:9', '16:9', '4:3', '3:2', '1:1', '4:5', '3:4', '2:3', '9:16', '1:2', '1:3'];

/** Luma takes an image as { url } or { data, media_type }. */
async function imageRef(ctx, ref) {
  if (typeof ref === 'string' && /^https?:/.test(ref)) return { url: ref };
  const r = await ctx.refData(ref);
  return { data: r.data.toString('base64'), media_type: r.mimeType };
}

async function run(ctx, kind, body, row) {
  const g = await ctx.json(kind, '/generations', { body });
  const done = await ctx.poll(
    () => ctx.json(kind, `/generations/${encodeURIComponent(g.id)}`, { method: 'GET' }),
    (x) => (x.state === 'completed' ? 'done' : x.state === 'failed' ? 'failed' : 'wait'),
    { why: (x) => x.failure_reason || x.failure_code },
  );
  const url = done.output?.find((o) => o.url)?.url;
  if (!url) throw ctx.fail('the generation finished without an output.', { code: 'no_output' });
  return ctx.result(kind, row, { url, mimeType: kind === 'video' ? 'video/mp4' : null, generationId: g.id });
}

export const adapter = defineAdapter({
  id: 'luma',
  label: 'Luma AI',
  docs: 'https://docs.agents.lumalabs.ai/guides/quickstart/',
  keyEnv: ['LUMA_AGENTS_API_KEY', 'LUMA_API_KEY'],
  baseEnv: 'LUMA_BASE_URL',
  baseUrl: 'https://agents.lumalabs.ai/v1',
  pollMs: 2000,
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    video: [{ id: 'luma-ray', label: 'Ray 3.2', name: 'ray-3.2', aspects: ASPECTS, durations: [5, 10], i2v: true, videoEdit: true, refsMax: 1 }],
    image: [
      { id: 'luma-uni-1', label: 'Uni-1', name: 'uni-1', aspects: ASPECTS, refsMax: 9 },
      { id: 'luma-uni-1-max', label: 'Uni-1 Max', name: 'uni-1-max', aspects: ASPECTS, refsMax: 9 },
    ],
  },

  async video(ctx, { prompt, refImage, video, durationSeconds, aspect, resolution, extra }, row) {
    const opts = { ...(durationSeconds != null ? { duration: `${Number(durationSeconds)}s` } : {}), ...(resolution ? { resolution } : {}) };
    if (refImage) opts.start_frame = await imageRef(ctx, refImage);
    const body = { type: video ? 'video_edit' : 'video', model: row.name, prompt, ...(aspect ? { aspect_ratio: aspect } : {}), video: opts, ...extra };
    if (video) body.source = typeof video === 'string' ? { url: video } : await imageRef(ctx, video);
    return run(ctx, 'video', body, row);
  },

  async image(ctx, { prompt, refs = [], aspect, extra }, row) {
    const body = { type: 'image', model: row.name, prompt, ...(aspect ? { aspect_ratio: aspect } : {}), ...extra };
    if (refs.length) body.image_ref = await Promise.all(refs.map((r) => imageRef(ctx, r)));
    return run(ctx, 'image', body, row);
  },
});
