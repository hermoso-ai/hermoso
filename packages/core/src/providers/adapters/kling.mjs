import crypto from 'node:crypto';
import { defineAdapter, range, refUrl, publicUrl } from './_kit.mjs';

const WIDE = ['21:9', '16:9', '1:1', '9:16', '4:3', '3:4'];
const THREE = ['16:9', '1:1', '9:16'];
const b64url = (x) => Buffer.from(x).toString('base64url');

/** HS256 token from an access key + secret key, valid 30 minutes. */
export function klingToken(access, secret, now = Math.floor(Date.now() / 1000)) {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: access, exp: now + 1800, nbf: now - 5 }));
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

export const adapter = defineAdapter({
  id: 'kling',
  label: 'Kling AI',
  docs: 'https://kling.ai/document-api/api/get-started/authentication.md',
  keyEnv: ['KLING_API_KEY', 'KLING_ACCESS_KEY'],
  baseEnv: 'KLING_BASE_URL',
  baseUrl: 'https://api-singapore.klingai.com',
  credentials: (opts, env) => {
    const apiKey = opts.apiKey || env.KLING_API_KEY;
    if (apiKey) return { apiKey };
    const access = opts.accessKey || env.KLING_ACCESS_KEY; const secret = opts.secretKey || env.KLING_SECRET_KEY;
    return access && secret ? { access, secret } : null;
  },
  auth: (c) => ({ authorization: `Bearer ${c.apiKey || klingToken(c.access, c.secret)}` }),
  models: {
    video: [
      { id: 'kling-4', label: 'Kling 4.0', name: 'kling-4.0', aspects: WIDE, durations: range(3, 30), audio: true, i2v: true, refsMax: 10, omni: true },
      { id: 'kling-4-flash', label: 'Kling 4.0 Flash', name: 'kling-4.0-flash', aspects: WIDE, durations: range(3, 20), audio: true, i2v: true, refsMax: 10, omni: true },
      { id: 'kling-4-edit', label: 'Kling 4.0 Edit', name: 'kling-4.0', audio: true, videoEdit: true, editOnly: true, refsMax: 10, omni: true },
      { id: 'kling-3-turbo', label: 'Kling 3.0 Turbo', name: 'kling-3.0-turbo', aspects: THREE, durations: range(3, 15), audio: true, i2v: true, refsMax: 1 },
      { id: 'kling-3', label: 'Kling 3.0', name: 'kling-3.0', aspects: THREE, durations: range(3, 15), audio: true, i2v: true, refsMax: 1, audioSetting: true },
      { id: 'kling-3-omni', label: 'Kling 3.0 Omni', name: 'kling-3.0-omni', aspects: THREE, durations: range(3, 15), audio: true, i2v: true, videoEdit: true, refsMax: 7, omni: true, audioSetting: true },
      { id: 'kling-o1', label: 'Kling O1', name: 'kling-o1', aspects: THREE, durations: range(3, 10), audio: false, i2v: true, videoEdit: true, refsMax: 7, omni: true },
      { id: 'kling-2.6', label: 'Kling 2.6', name: 'kling-2.6', aspects: THREE, durations: [5, 10], audio: true, i2v: true, refsMax: 1, audioSetting: true, audioNeeds1080: true },
      { id: 'kling-2.5', label: 'Kling 2.5 Turbo', name: 'kling-2.5-turbo', aspects: THREE, durations: [5, 10], audio: false, i2v: true, refsMax: 1 },
    ],
    image: [
      { id: 'kling-image-4', label: 'Kling Image 4.0', name: 'kling-4.0', aspects: ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'], refsMax: 10 },
    ],
  },

  async video(ctx, { prompt, refImage, refs = [], video, durationSeconds, aspect, audio, resolution, extra }, row) {
    const settings = {};
    if (aspect) settings.aspect_ratio = aspect;
    if (durationSeconds != null) settings.duration = Number(durationSeconds);
    if (resolution) settings.resolution = resolution;
    if (row.audioSetting && audio !== undefined) settings.audio = audio === false ? 'off' : 'native';
    if (row.audioNeeds1080 && settings.audio === 'native') settings.resolution = '1080p';
    let path; let body;
    if (row.omni && (video || refs.length)) {
      const contents = [{ type: 'prompt', text: prompt }];
      if (refImage) contents.push({ type: 'first_frame', url: await refUrl(refImage) });
      for (const r of refs) contents.push({ type: 'refer_image', url: await refUrl(r) });
      if (video) { contents.push({ type: 'base_video', url: publicUrl(ctx, video) }); settings.audio = 'original'; delete settings.aspect_ratio; }
      path = `/omni-video/${row.name}`; body = { contents, settings };
    } else if (refImage) {
      path = `/image-to-video/${row.name}`;
      delete settings.aspect_ratio;
      body = { contents: [{ type: 'prompt', text: prompt }, { type: 'first_frame', url: await refUrl(refImage) }], settings };
    } else {
      path = `/text-to-video/${row.name}`; body = { prompt, settings };
    }
    body.options = { watermark_info: { enabled: false } };
    Object.assign(body, extra);
    const task = checked(ctx, await ctx.json('video', path, { body }));
    const done = await waitTask(ctx, 'video', task.id);
    const out = (done.outputs || []).find((o) => o.type === 'video' && o.url);
    if (!out) throw ctx.fail('the task finished without a video.', { code: 'no_output' });
    return ctx.result('video', row, { url: out.url, mimeType: 'video/mp4', durationSeconds: out.duration != null ? Number(out.duration) : null, taskId: task.id });
  },

  async image(ctx, { prompt, refs = [], aspect, resolution, extra }, row) {
    const contents = [{ type: 'prompt', text: prompt }];
    for (const r of refs) contents.push({ type: 'refer_image', url: await refUrl(r) });
    const body = { contents, settings: { n: 1, ...(aspect ? { aspect_ratio: aspect } : {}), ...(resolution ? { resolution } : {}) }, options: { watermark_info: { enabled: false } }, ...extra };
    const task = checked(ctx, await ctx.json('image', `/image-generation/${row.name}`, { body }));
    const done = await waitTask(ctx, 'image', task.id);
    const out = (done.outputs || []).find((o) => o.type === 'image' && o.url);
    if (!out) throw ctx.fail('the task finished without an image.', { code: 'no_output' });
    return ctx.result('image', row, { url: out.url, mimeType: null, taskId: task.id });
  },
});

/** Kling answers HTTP 200 with a nonzero `code` on a refused request. */
function checked(ctx, data) {
  if (data?.code !== undefined && data.code !== 0) throw ctx.fail(data.message || `request refused (code ${data.code}).`, { code: `kling_${data.code}` });
  if (!data?.data?.id) throw ctx.fail('no task id came back.', { code: 'no_output' });
  return data.data;
}

async function waitTask(ctx, kind, id) {
  return ctx.poll(
    async () => { const d = await ctx.json(kind, `/tasks?task_ids=${encodeURIComponent(id)}`, { method: 'GET' }); return (Array.isArray(d?.data) ? d.data : d?.data?.result || [])[0] || {}; },
    (t) => (t.status === 'succeeded' ? 'done' : t.status === 'failed' ? 'failed' : 'wait'),
    { why: (t) => t.message },
  );
}
