import { defineAdapter, range, refUrl, sizeFor, publicUrl } from './_kit.mjs';

const RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'];
const S25 = 'dreamina-seedance-2-5-260628';
const v2 = (extra) => ({ aspects: RATIOS, audio: true, i2v: true, refsMax: 9, durations: range(4, 15), ...extra });
const IMAGE_ASPECTS = ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '21:9'];

export const adapter = defineAdapter({
  id: 'byteplus',
  label: 'BytePlus ModelArk',
  docs: 'https://docs.byteplus.com/docs/en/modelark/create-video-generation-task-api.md',
  keyEnv: ['ARK_API_KEY'],
  baseEnv: 'ARK_BASE_URL',
  baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/v3',
  refSyntax: 'positional',
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    video: [
      v2({ id: 'seedance-2.5', label: 'Seedance 2.5', name: S25, durations: range(4, 30), refsMax: 30 }),
      v2({ id: 'seedance-2.5-flash', label: 'Seedance 2.5 Flash', name: 'dreamina-seedance-2-5-flash-261115', durations: range(4, 30), refsMax: 10 }),
      v2({ id: 'seedance-2.5-draft', label: 'Seedance 2.5 Draft (480p preview)', name: S25, durations: range(4, 30), refsMax: 30, draft: true }),
      { id: 'seedance-2.5-edit', label: 'Seedance 2.5 Edit', name: S25, audio: true, videoEdit: true, editOnly: true, refsMax: 30, taskType: 'edit' },
      v2({ id: 'seedance-2', label: 'Seedance 2.0', name: 'dreamina-seedance-2-0-260128' }),
      v2({ id: 'seedance-2-fast', label: 'Seedance 2.0 Fast', name: 'dreamina-seedance-2-0-fast-260128' }),
      v2({ id: 'seedance-2-mini', label: 'Seedance 2.0 Mini', name: 'dreamina-seedance-2-0-mini-260615' }),
      { id: 'seedance-1-pro', label: 'Seedance 1.0 Pro', name: 'seedance-1-0-pro-250528', aspects: RATIOS, durations: range(2, 12), audio: false, i2v: true, refsMax: 1, v1: true },
      { id: 'seedance-1-pro-fast', label: 'Seedance 1.0 Pro Fast', name: 'seedance-1-0-pro-fast-251015', aspects: RATIOS, durations: range(2, 12), audio: false, i2v: true, refsMax: 1, v1: true },
    ],
    image: [
      { id: 'seedream-5.5', label: 'Seedream 5.5', name: 'dola-seedream-5-5-261028', aspects: IMAGE_ASPECTS, refsMax: 10 },
      { id: 'seedream-5-pro', label: 'Seedream 5.0 Pro', name: 'dola-seedream-5-0-pro-260628', aspects: IMAGE_ASPECTS, refsMax: 10 },
      { id: 'seedream-5-flash', label: 'Seedream 5.0 Flash', name: 'dola-seedream-5-0-flash-260915', aspects: IMAGE_ASPECTS, refsMax: 10 },
      { id: 'seedream-5', label: 'Seedream 5.0', name: 'seedream-5-0-260128', aspects: IMAGE_ASPECTS, refsMax: 14 },
      { id: 'seedream-5-lite', label: 'Seedream 5.0 Lite', name: 'seedream-5-0-lite-260128', aspects: IMAGE_ASPECTS, refsMax: 14 },
      { id: 'seedream-4.5', label: 'Seedream 4.5', name: 'seedream-4-5-251128', aspects: IMAGE_ASPECTS, refsMax: 14 },
      { id: 'seedream-4', label: 'Seedream 4.0', name: 'seedream-4-0-250828', aspects: IMAGE_ASPECTS, refsMax: 14 },
    ],
  },

  async video(ctx, { prompt, refImage, refs = [], video, durationSeconds, aspect, audio, resolution, extra }, row) {
    const content = [{ type: 'text', text: prompt }];
    if (refImage) content.push({ type: 'image_url', image_url: { url: await refUrl(refImage) }, role: 'first_frame' });
    for (const r of refs) content.push({ type: 'image_url', image_url: { url: await refUrl(r) }, role: 'reference_image' });
    if (video) content.push({ type: 'video_url', video_url: { url: publicUrl(ctx, video) }, role: 'reference_video' });
    const body = { model: row.name, content, watermark: false };
    if (row.taskType) { body.omni_reference_task_type = row.taskType; body.ratio = 'adaptive'; body.duration = -1; } else {
      if (refImage && !row.v1) body.ratio = 'adaptive'; else if (aspect) body.ratio = aspect;
      if (durationSeconds != null) body.duration = Number(durationSeconds);
    }
    if (row.audio) body.generate_audio = audio !== false;
    if (row.draft) { body.draft = true; body.resolution = '480p'; } else if (resolution) body.resolution = resolution;
    Object.assign(body, extra);
    const task = await ctx.json('video', '/contents/generations/tasks', { body });
    const done = await ctx.poll(
      () => ctx.json('video', `/contents/generations/tasks/${encodeURIComponent(task.id)}`, { method: 'GET' }),
      (t) => (t.status === 'succeeded' ? 'done' : ['failed', 'cancelled', 'expired'].includes(t.status) ? 'failed' : 'wait'),
      { why: (t) => t.error?.message || `the task ended ${t.status}.` },
    );
    if (!done.content?.video_url) throw ctx.fail('the task finished without a video.', { code: 'no_output' });
    return ctx.result('video', row, { url: done.content.video_url, mimeType: 'video/mp4', durationSeconds: done.duration ?? null, taskId: task.id });
  },

  async image(ctx, { prompt, refs = [], aspect, size, extra }, row) {
    const body = { model: row.name, prompt, response_format: 'url', watermark: false };
    const s = size || (aspect && sizeFor(aspect, 2048 * 2048, 16));
    if (s) body.size = typeof s === 'string' ? s : `${s.width}x${s.height}`;
    if (refs.length) body.image = refs.length === 1 ? await refUrl(refs[0]) : await Promise.all(refs.map(refUrl));
    Object.assign(body, extra);
    const data = await ctx.json('image', '/images/generations', { body });
    const out = data?.data?.[0];
    if (out?.url) return ctx.result('image', row, { url: out.url, mimeType: null });
    if (out?.b64_json) return ctx.result('image', row, { data: Buffer.from(out.b64_json, 'base64'), mimeType: 'image/png' });
    throw ctx.fail('no image came back.', { code: 'no_output' });
  },
});
