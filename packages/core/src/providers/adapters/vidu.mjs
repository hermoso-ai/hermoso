import { defineAdapter, range, refUrl } from './_kit.mjs';

const RATIOS = ['16:9', '9:16', '3:4', '4:3', '1:1'];

export const adapter = defineAdapter({
  id: 'vidu',
  label: 'Vidu',
  docs: 'https://platform.vidu.com/docs/api-reference/video-models/vidu-q3/text-to-video',
  keyEnv: ['VIDU_API_KEY'],
  baseEnv: 'VIDU_BASE_URL',
  baseUrl: 'https://api.vidu.com',
  auth: (key) => ({ authorization: `Token ${key}` }),
  models: {
    video: [
      { id: 'vidu-q3', label: 'Vidu Q3 Pro', name: 'viduq3-pro', aspects: RATIOS, durations: range(1, 16), audio: true, i2v: true, refsMax: 1 },
      { id: 'vidu-q3-turbo', label: 'Vidu Q3 Turbo', name: 'viduq3-turbo', aspects: RATIOS, durations: range(1, 16), audio: true, i2v: true, refsMax: 1 },
      { id: 'vidu-q4', label: 'Vidu Q4 (preview)', name: 'viduq4-preview', aspects: RATIOS, durations: range(3, 16), audio: true, i2v: true, i2vOnly: true, refsMax: 15 },
    ],
  },

  async video(ctx, { prompt, refImage, refs = [], durationSeconds, aspect, audio, resolution, extra }, row) {
    const body = { model: row.name, prompt, ...(durationSeconds != null ? { duration: Number(durationSeconds) } : {}), ...(resolution ? { resolution } : {}), audio: audio !== false };
    let path = '/ent/v2/text2video';
    if (refImage) { path = '/ent/v2/img2video'; body.images = [await refUrl(refImage)]; } else if (refs.length) {
      path = '/ent/v2/reference2video'; body.images = await Promise.all(refs.map(refUrl)); if (aspect) body.aspect_ratio = aspect;
    } else if (aspect) body.aspect_ratio = aspect;
    Object.assign(body, extra);
    const { task_id: id } = await ctx.json('video', path, { body });
    if (!id) throw ctx.fail('no task id came back.', { code: 'no_output' });
    const done = await ctx.poll(
      () => ctx.json('video', `/ent/v2/tasks/${encodeURIComponent(id)}/creations`, { method: 'GET' }),
      (t) => (t.state === 'success' ? 'done' : t.state === 'failed' ? 'failed' : 'wait'),
      { why: (t) => t.err_code },
    );
    const url = done.creations?.[0]?.url;
    if (!url) throw ctx.fail('the task finished without a video.', { code: 'no_output' });
    return ctx.result('video', row, { url, mimeType: 'video/mp4', taskId: id });
  },
});
