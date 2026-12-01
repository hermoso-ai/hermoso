import { defineAdapter, range, refUrl, sizeFor, publicUrl } from './_kit.mjs';

const F3 = ['21:9', '2:1', '16:9', '3:2', '7:5', '4:3', '5:4', '1:1', '4:5', '3:4', '5:7', '2:3', '9:16', '1:2', '9:21'];
const V3 = ['21:9', '2:1', '16:9', '4:3', '1:1', '3:4', '9:16', '9:21'];
const ULTRA = ['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '9:21'];
const COMMON = ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '21:9'];
const DONE_BAD = ['Request Moderated', 'Content Moderated', 'No Card Generated', 'Error', 'Task not found', 'Failed'];

/** A FLUX reference: its own URL, or raw base64 for bytes. */
async function img(ref) { const u = await refUrl(ref); return u.startsWith('data:') ? u.slice(u.indexOf(',') + 1) : u; }

async function job(ctx, kind, path, body, row) {
  const sub = await ctx.json(kind, path, { body });
  const poll = sub.polling_url || `/v1/get_result?id=${encodeURIComponent(sub.id)}`;
  const done = await ctx.poll(
    () => ctx.json(kind, poll, { method: 'GET', auth: false }),
    (r) => (r.status === 'Ready' ? 'done' : DONE_BAD.includes(r.status) ? 'failed' : 'wait'),
    { why: (r) => `${r.status}${r.details ? `: ${JSON.stringify(r.details)}` : ''}` },
  );
  const r = done.result || {};
  const url = r.sample || r.video || r.url;
  if (!url) throw ctx.fail('the job finished without a file.', { code: 'no_output' });
  return ctx.result(kind, row, { url, mimeType: kind === 'video' ? 'video/mp4' : null, jobId: sub.id });
}

export const adapter = defineAdapter({
  id: 'bfl',
  label: 'Black Forest Labs',
  docs: 'https://docs.bfl.ml/api-reference/utility/get-result.md',
  keyEnv: ['BFL_API_KEY'],
  baseEnv: 'BFL_BASE_URL',
  baseUrl: 'https://api.bfl.ai',
  pollMs: 1500,
  auth: (key) => ({ 'x-key': key }),
  models: {
    image: [
      { id: 'flux-3', label: 'FLUX 3', name: 'flux-3-image', aspects: F3, refsMax: 10, shape: 'f3' },
      { id: 'flux-3-klein', label: 'FLUX.3 [klein]', name: 'flux-3-image-klein', aspects: F3, refsMax: 10, shape: 'f3' },
      { id: 'flux-2-pro', label: 'FLUX.2 [pro]', name: 'flux-2-pro', aspects: COMMON, refsMax: 8, shape: 'f2' },
      { id: 'flux-2-max', label: 'FLUX.2 [max]', name: 'flux-2-max', aspects: COMMON, refsMax: 8, shape: 'f2' },
      { id: 'flux-kontext-pro', label: 'FLUX.1 Kontext [pro]', name: 'flux-kontext-pro', aspects: ULTRA, refsMax: 4, shape: 'kontext' },
      { id: 'flux-pro-ultra', label: 'FLUX1.1 [pro] Ultra', name: 'flux-pro-1.1-ultra', aspects: ULTRA, refsMax: 1, shape: 'ultra' },
      { id: 'flux-pro', label: 'FLUX1.1 [pro]', name: 'flux-pro-1.1', aspects: COMMON, refsMax: 1, shape: 'f1' },
      { id: 'flux-dev', label: 'FLUX.1 [dev]', name: 'flux-dev', aspects: COMMON, refsMax: 1, shape: 'f1' },
    ],
    video: [
      { id: 'flux-3-video', label: 'FLUX 3 Video', name: 'flux-3-video', aspects: V3, durations: range(5, 20), audio: true, i2v: true, refsMax: 10, videoEdit: true },
      { id: 'flux-3-edit', label: 'FLUX 3 Video Edit', name: 'flux-tools/video-edit-v1', videoEdit: true, editOnly: true, i2v: false },
    ],
  },

  async image(ctx, { prompt, refs = [], aspect, seed, extra }, row) {
    const body = { prompt, ...(seed != null ? { seed } : {}) };
    const refsB = await Promise.all(refs.map(img));
    if (row.shape === 'f3') { if (aspect) body.aspect_ratio = aspect; if (refsB.length) body.images = refsB; }
    if (row.shape === 'kontext' || row.shape === 'ultra') { if (aspect) body.aspect_ratio = aspect; }
    if (row.shape === 'kontext') refsB.forEach((r, i) => { body[i ? `input_image_${i + 1}` : 'input_image'] = r; });
    if (row.shape === 'ultra' && refsB[0]) body.image_prompt = refsB[0];
    if (row.shape === 'f2') {
      const s = aspect && sizeFor(aspect, 1024 * 1024, 16); if (s) Object.assign(body, s);
      refsB.forEach((r, i) => { body[i ? `input_image_${i + 1}` : 'input_image'] = r; });
    }
    if (row.shape === 'f1') {
      const s = aspect && sizeFor(aspect, 1024 * 1024, 32); if (s) Object.assign(body, { width: Math.min(1440, s.width), height: Math.min(1440, s.height) });
      if (refsB[0]) body.image_prompt = refsB[0];
    }
    return job(ctx, 'image', `/v1/${row.name}`, { ...body, ...extra }, row);
  },

  async video(ctx, { prompt, refImage, refs = [], video, durationSeconds, aspect, audio, extra }, row) {
    if (row.editOnly) return job(ctx, 'video', `/v1/${row.name}`, { video: publicUrl(ctx, video), prompt, ...extra }, row);
    const keyframes = await Promise.all([].concat(refImage ? [refImage] : [], refs).map(img));
    const body = { prompt, mode: video ? 'v2v' : keyframes.length ? 'i2v' : 't2v', generate_audio: audio !== false };
    if (aspect) body.aspect_ratio = aspect;
    if (durationSeconds != null) body.duration = Number(durationSeconds);
    if (keyframes.length) body.keyframes = keyframes;
    if (video) body.start_video = publicUrl(ctx, video);
    return job(ctx, 'video', `/v1/${row.name}`, { ...body, ...extra }, row);
  },
});
