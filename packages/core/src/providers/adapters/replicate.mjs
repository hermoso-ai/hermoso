import { defineAdapter, refUrl, firstUrl, mimeFromUrl } from './_kit.mjs';

const TERMINAL_BAD = ['failed', 'canceled'];

async function run(ctx, kind, row, input) {
  const [ref, version] = row.name.split(':');
  const create = version ? { path: '/predictions', body: { version, input } } : { path: `/models/${ref}/predictions`, body: { input } };
  const waitHeader = { Prefer: 'wait=60' };
  let p = await ctx.json(kind, create.path, { body: create.body, headers: waitHeader });
  if (p?.status !== 'succeeded') {
    p = await ctx.poll(
      () => ctx.json(kind, p?.urls?.get || `/predictions/${encodeURIComponent(p?.id)}`, { method: 'GET' }),
      (x) => (x.status === 'succeeded' ? 'done' : TERMINAL_BAD.includes(x.status) ? 'failed' : 'wait'),
      { why: (x) => x.error || `the prediction ended ${x.status}.` },
    );
  }
  const url = firstUrl(p.output);
  if (!url) throw ctx.fail('the prediction finished without a file.', { code: 'no_output' });
  return ctx.result(kind, row, { url, mimeType: mimeFromUrl(url, kind), predictionId: p.id, output: p.output });
}

export const adapter = defineAdapter({
  id: 'replicate',
  label: 'Replicate',
  docs: 'https://replicate.com/docs/reference/http',
  keyEnv: ['REPLICATE_API_TOKEN'],
  baseEnv: 'REPLICATE_BASE_URL',
  baseUrl: 'https://api.replicate.com/v1',
  pollMs: 2000,
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  anyModel: { image: true, video: true, voice: true },

  async image(ctx, { prompt, refs = [], aspect, input = {} }, row) {
    return run(ctx, 'image', row, { prompt, ...(aspect ? { aspect_ratio: aspect } : {}), ...(refs.length ? { image_input: await Promise.all(refs.map(refUrl)) } : {}), ...input });
  },
  async video(ctx, { prompt, refImage, refs = [], video, durationSeconds, aspect, input = {} }, row) {
    return run(ctx, 'video', row, {
      prompt, ...(aspect ? { aspect_ratio: aspect } : {}), ...(durationSeconds != null ? { duration: Number(durationSeconds) } : {}),
      ...(refImage ? { image: await refUrl(refImage) } : {}), ...(refs.length ? { image_input: await Promise.all(refs.map(refUrl)) } : {}),
      ...(video ? { video: await refUrl(video) } : {}), ...input,
    });
  },
  async voice(ctx, { text, voice, input = {} }, row) {
    return run(ctx, 'voice', row, { text, ...(voice ? { voice } : {}), ...input });
  },
});
