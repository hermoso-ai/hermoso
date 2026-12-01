import { defineAdapter, range, refUrl, sizeFor } from './_kit.mjs';

const WAN3 = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];
const FIVE = ['16:9', '9:16', '1:1', '4:3', '3:4'];
const HH = ['16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '5:4', '9:21', '21:9'];

export const adapter = defineAdapter({
  id: 'alibaba',
  label: 'Alibaba Cloud Model Studio',
  docs: 'https://help.aliyun.com/en/model-studio/wan3-video-generation-api-reference',
  keyEnv: ['DASHSCOPE_API_KEY'],
  baseEnv: 'DASHSCOPE_BASE_URL',
  baseUrl: 'https://dashscope-intl.aliyuncs.com',
  pollMs: 15_000,
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    video: [
      { id: 'wan-3', label: 'Wan 3.0', name: 'wan3.0-video', shape: 'wan3', aspects: WAN3.slice(1), durations: range(2, 30), audio: true, i2v: true, refsMax: 10 },
      { id: 'wan-3-prime', label: 'Wan 3.0 Prime', name: 'wan3.0-video-prime', shape: 'wan3', aspects: WAN3.slice(1), durations: range(2, 30), audio: true, i2v: true, refsMax: 10 },
      { id: 'wan-2.7', label: 'Wan 2.7', name: 'wan2.7-t2v', i2vName: 'wan2.7-i2v', shape: 'split', aspects: FIVE, durations: range(2, 15), audio: true, i2v: true, refsMax: 1 },
      { id: 'happy-horse-1.1', label: 'HappyHorse 1.1', name: 'happyhorse-1.1-t2v', i2vName: 'happyhorse-1.1-i2v', refName: 'happyhorse-1.1-r2v', shape: 'split', aspects: HH, durations: range(3, 15), audio: true, i2v: true, refsMax: 9 },
      { id: 'happy-horse-1.0', label: 'HappyHorse 1.0', name: 'happyhorse-1.0-t2v', i2vName: 'happyhorse-1.0-i2v', refName: 'happyhorse-1.0-r2v', shape: 'split', aspects: HH, durations: range(3, 15), audio: true, i2v: true, refsMax: 9 },
    ],
    image: [
      { id: 'qwen-image-3', label: 'Qwen Image 3.0', name: 'qwen-image-3.0', aspects: ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '21:9'], refsMax: 3 },
      { id: 'qwen-image-3-pro', label: 'Qwen Image 3.0 Pro', name: 'qwen-image-3.0-pro', aspects: ['1:1', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2', '4:5', '5:4', '21:9'], refsMax: 3 },
    ],
  },

  async video(ctx, { prompt, refImage, refs = [], durationSeconds, aspect, audio, resolution, extra }, row) {
    const media = [];
    if (refImage) media.push({ type: 'first_frame', url: await refUrl(refImage) });
    for (const r of refs) media.push({ type: 'reference_image', url: await refUrl(r) });
    const parameters = { ...(resolution ? { resolution } : {}), ...(durationSeconds != null ? { duration: Number(durationSeconds) } : {}), watermark: false };
    let model = row.name;
    if (row.shape === 'wan3') {
      parameters.ratio = refImage ? 'adaptive' : aspect || 'adaptive';
      parameters.audio = audio !== false;
    } else {
      if (refImage) model = row.i2vName;
      else if (refs.length && row.refName) model = row.refName;
      else if (refs.length) throw ctx.fail(`${row.id} takes a first frame (\`refImage\`), not reference images.`, { code: 'unsupported', param: 'refs' });
      if (!refImage && aspect) parameters.ratio = aspect;
    }
    const input = { prompt, ...(media.length ? { media } : {}) };
    const body = { model, input, parameters, ...extra };
    const created = await ctx.json('video', '/api/v1/services/aigc/video-generation/video-synthesis', { body, headers: { 'X-DashScope-Async': 'enable' } });
    const id = created?.output?.task_id;
    if (!id) throw ctx.fail(created?.message || 'no task id came back.', { code: created?.code || 'no_output' });
    const done = await ctx.poll(
      () => ctx.json('video', `/api/v1/tasks/${encodeURIComponent(id)}`, { method: 'GET' }),
      (d) => (d?.output?.task_status === 'SUCCEEDED' ? 'done' : ['FAILED', 'CANCELED', 'UNKNOWN'].includes(d?.output?.task_status) ? 'failed' : 'wait'),
      { why: (d) => d?.output?.message || `the task ended ${d?.output?.task_status}.` },
    );
    if (!done.output.video_url) throw ctx.fail('the task finished without a video.', { code: 'no_output' });
    return ctx.result('video', row, { url: done.output.video_url, mimeType: 'video/mp4', taskId: id, vendorModel: model });
  },

  async image(ctx, { prompt, refs = [], aspect, size, extra }, row) {
    const content = [];
    for (const r of refs) content.push({ image: await refUrl(r) });
    content.push({ text: prompt });
    const s = size || (aspect && sizeFor(aspect, 1536 * 1536, 16));
    const parameters = { n: 1, watermark: false, ...(s ? { size: typeof s === 'string' ? s : `${s.width}*${s.height}` } : {}) };
    const body = { model: row.name, input: { messages: [{ role: 'user', content }] }, parameters, ...extra };
    const d = await ctx.json('image', '/api/v1/services/aigc/multimodal-generation/generation', { body });
    const url = d?.output?.choices?.[0]?.message?.content?.find((c) => c.image)?.image;
    if (!url) throw ctx.fail(d?.message || 'no image came back.', { code: d?.code || 'no_output' });
    return ctx.result('image', row, { url, mimeType: null });
  },
});
