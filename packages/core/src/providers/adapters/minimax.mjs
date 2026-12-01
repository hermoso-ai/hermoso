import { defineAdapter, range, refUrl } from './_kit.mjs';

const RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];
const h3 = (extra) => ({ aspects: RATIOS, durations: range(4, 15), audio: true, i2v: true, refsMax: 9, api: 2, ...extra });
const SPEECH_VOICES = ['English_Graceful_Lady', 'English_Insightful_Speaker', 'English_radiant_girl', 'English_Persuasive_Man', 'English_Lucky_Robot', 'Japanese_Whisper_Belle', 'Chinese (Mandarin)_Lyrical_Voice', 'Cantonese_GentleLady'];
const speech = (id, label) => ({ id, label, name: id, voices: SPEECH_VOICES, anyVoice: true });

export const adapter = defineAdapter({
  id: 'minimax',
  label: 'MiniMax',
  docs: 'https://platform.minimax.io/docs/api-reference/video-generation-v2-create.md',
  keyEnv: ['MINIMAX_API_KEY'],
  baseEnv: 'MINIMAX_BASE_URL',
  baseUrl: 'https://api.minimax.io',
  refSyntax: 'positional',
  auth: (key) => ({ authorization: `Bearer ${key}` }),
  models: {
    video: [
      h3({ id: 'minimax-h3', label: 'MiniMax H3', name: 'MiniMax-H3' }),
      h3({ id: 'minimax-h3-ref', label: 'MiniMax H3 References', name: 'MiniMax-H3', asReference: true }),
      h3({ id: 'minimax-h3-highspeed', label: 'MiniMax H3 Highspeed', name: 'MiniMax-H3-Highspeed' }),
      h3({ id: 'minimax-h3-lite', label: 'MiniMax H3 Lite', name: 'MiniMax-H3-Lite' }),
      h3({ id: 'minimax-h3-max', label: 'MiniMax H3 Max', name: 'MiniMax-H3-Max', durations: range(5, 15) }),
      h3({ id: 'minimax-h3-max-ref', label: 'MiniMax H3 Max References', name: 'MiniMax-H3-Max', durations: range(5, 15), asReference: true }),
      h3({ id: 'minimax-h3-max-turbo', label: 'MiniMax H3 Max Turbo', name: 'MiniMax-H3-Max-Turbo', durations: range(5, 15) }),
      { id: 'hailuo-2.3', label: 'Hailuo 2.3', name: 'MiniMax-Hailuo-2.3', durations: [6, 10], i2v: true, refsMax: 1, api: 1 },
      { id: 'hailuo-2.3-fast', label: 'Hailuo 2.3 Fast', name: 'MiniMax-Hailuo-2.3-Fast', durations: [6, 10], i2v: true, i2vOnly: true, refsMax: 1, api: 1 },
      { id: 'hailuo-02', label: 'Hailuo 02', name: 'MiniMax-Hailuo-02', durations: [6, 10], i2v: true, refsMax: 1, api: 1 },
    ],
    image: [
      { id: 'minimax-h3-image', label: 'MiniMax H3 Image', name: 'MiniMax-H3-Image', refsMax: 16, api: 2 },
      { id: 'minimax-h3-image-highspeed', label: 'MiniMax H3 Image Highspeed', name: 'MiniMax-H3-Image-Highspeed', refsMax: 16, api: 2 },
      { id: 'minimax-image-01', label: 'image-01', name: 'image-01', aspects: ['1:1', '16:9', '4:3', '3:2', '2:3', '3:4', '9:16', '21:9'], refsMax: 1, api: 1 },
    ],
    voice: [
      speech('speech-2.8-hd', 'Speech 2.8 HD'), speech('speech-2.8-turbo', 'Speech 2.8 Turbo'),
      speech('speech-2.6-hd', 'Speech 2.6 HD'), speech('speech-2.6-turbo', 'Speech 2.6 Turbo'),
      speech('speech-02-hd', 'Speech 02 HD'), speech('speech-02-turbo', 'Speech 02 Turbo'),
    ],
  },

  async video(ctx, req, row) {
    return row.api === 1 ? hailuo(ctx, req, row) : h3Video(ctx, req, row);
  },

  async image(ctx, { prompt, refs = [], aspect, extra }, row) {
    if (row.api === 1) {
      const body = { model: row.name, prompt, response_format: 'url', n: 1, ...(aspect ? { aspect_ratio: aspect } : {}), ...extra };
      if (refs.length) body.subject_reference = [{ type: 'character', image_file: await refUrl(refs[0]) }];
      const d = checked(ctx, await ctx.json('image', '/v1/image_generation', { body }));
      const url = d.data?.image_urls?.[0];
      if (!url) throw ctx.fail('no image came back.', { code: 'no_output' });
      return ctx.result('image', row, { url, mimeType: null });
    }
    const body = { model: row.name, prompt, n: 1, response_format: 'url', ...(aspect ? { aspect_ratio: aspect } : {}), ...extra };
    if (refs.length) body.images = await Promise.all(refs.map(async (r) => ({ image_url: await refUrl(r) })));
    const d = await ctx.json('image', refs.length ? '/v1/images/edits' : '/v1/images/generations', { body });
    const out = (d?.data || []).find((x) => x.url || x.b64_json);
    if (!out) throw ctx.fail(d?.data?.[0]?.error?.message || 'no image came back.', { code: 'no_output' });
    return out.url ? ctx.result('image', row, { url: out.url, mimeType: null }) : ctx.result('image', row, { data: Buffer.from(out.b64_json, 'base64'), mimeType: 'image/png' });
  },

  async voice(ctx, { text, voice, extra }, row) {
    if (!voice) throw ctx.fail(`pass a voice id (\`voice\`), e.g. ${SPEECH_VOICES[0]}.`, { code: 'bad_request', param: 'voice' });
    const body = { model: row.name, text, stream: false, voice_setting: { voice_id: voice }, audio_setting: { format: 'mp3' }, output_format: 'hex', ...extra };
    const d = checked(ctx, await ctx.json('voice', '/v1/t2a_v2', { body }));
    if (!d.data?.audio) throw ctx.fail('no audio came back.', { code: 'no_output' });
    return ctx.result('voice', row, { data: Buffer.from(d.data.audio, 'hex'), mimeType: 'audio/mpeg', voice });
  },
});

/** The v1 endpoints answer HTTP 200 with base_resp.status_code set on a refusal. */
function checked(ctx, d) {
  const code = d?.base_resp?.status_code;
  if (code) throw ctx.fail(d.base_resp.status_msg || `request refused (code ${code}).`, { code: `minimax_${code}`, retryable: code === 1002 });
  return d;
}

async function h3Video(ctx, { prompt, refImage, refs = [], durationSeconds, aspect, audio, resolution, extra }, row) {
  const content = [{ type: 'text', text: prompt }];
  const images = [].concat(refImage ? [refImage] : [], refs);
  const asRef = row.asReference || refs.length > 0;
  for (const [i, r] of images.entries()) content.push({ type: 'image_url', image_url: { url: await refUrl(r) }, role: asRef ? 'reference_image' : i === 0 ? 'first_frame' : 'last_frame' });
  const body = { model: row.name, content, resolution: resolution || '768P', duration: Number(durationSeconds ?? 6), generate_audio: audio !== false };
  body.ratio = images.length && !asRef ? 'adaptive' : aspect || '16:9';
  Object.assign(body, extra);
  const created = await ctx.json('video', '/v2/video_generation', { body });
  const id = created?.task_id || created?.id || created?.task?.id;
  if (!id) throw ctx.fail('no task id came back.', { code: 'no_output' });
  const done = await ctx.poll(
    async () => { const d = await ctx.json('video', `/v2/query/video_generation/${encodeURIComponent(id)}`, { method: 'GET' }); return d?.task || d; },
    (t) => (t.status === 'succeeded' ? 'done' : ['failed', 'cancelled'].includes(t.status) ? 'failed' : 'wait'),
    { why: (t) => t.error?.message },
  );
  const url = done.content?.url;
  if (!url) throw ctx.fail('the task finished without a video.', { code: 'no_output' });
  return ctx.result('video', row, { url, mimeType: 'video/mp4', taskId: id });
}

async function hailuo(ctx, { prompt, refImage, durationSeconds, resolution, extra }, row) {
  const body = { model: row.name, prompt, ...(durationSeconds != null ? { duration: Number(durationSeconds) } : {}), ...(resolution ? { resolution } : {}), ...extra };
  if (refImage) body.first_frame_image = await refUrl(refImage);
  const { task_id: id } = checked(ctx, await ctx.json('video', '/v1/video_generation', { body }));
  const done = await ctx.poll(
    async () => checked(ctx, await ctx.json('video', `/v1/query/video_generation?task_id=${encodeURIComponent(id)}`, { method: 'GET' })),
    (t) => (t.status === 'Success' ? 'done' : t.status === 'Fail' ? 'failed' : 'wait'),
  );
  const file = checked(ctx, await ctx.json('video', `/v1/files/retrieve?file_id=${encodeURIComponent(done.file_id)}`, { method: 'GET' }));
  if (!file.file?.download_url) throw ctx.fail('the task finished without a file.', { code: 'no_output' });
  return ctx.result('video', row, { url: file.file.download_url, mimeType: 'video/mp4', taskId: id });
}
