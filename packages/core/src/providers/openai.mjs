import { HermosoError } from '../errors.mjs';
import { media, checkAgainst, loadRef, callJson, callBytes, sleep, parseJson, contentBlocks, imageUrl } from './util.mjs';

const SIZE = { '1:1': '1024x1024', '2:3': '1024x1536', '3:4': '1024x1536', '4:5': '1024x1536', '9:16': '1024x1536', '3:2': '1536x1024', '4:3': '1536x1024', '16:9': '1536x1024' };
const VIDEO_SIZE = { '9:16': '720x1280', '16:9': '1280x720' };

export function createOpenAIProvider({ apiKey = process.env.OPENAI_API_KEY, baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1', fetch: f = globalThis.fetch, models = {} } = {}) {
  const M = {
    image: models.image || process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1',
    video: models.video || process.env.OPENAI_VIDEO_MODEL || 'sora-2',
    voice: models.voice || process.env.OPENAI_VOICE_MODEL || 'gpt-4o-mini-tts',
    text: models.text || process.env.OPENAI_TEXT_MODEL || 'gpt-4.1',
  };
  const base = baseUrl.replace(/\/+$/, '');
  const auth = () => {
    if (!apiKey) throw new HermosoError('OPENAI_API_KEY is not set.', { code: 'not_configured', provider: 'openai' });
    return { authorization: `Bearer ${apiKey}` };
  };
  const capabilities = {
    image: { models: [{ id: M.image, label: M.image }], anyModel: true, aspects: Object.keys(SIZE), refsMax: 10 },
    video: { models: [{ id: M.video, label: M.video }], anyModel: true, aspects: Object.keys(VIDEO_SIZE), durations: [4, 8, 12], refsMax: 1, audio: true, videoEdit: false, videoRemix: true },
    voice: { models: [{ id: M.voice, label: M.voice }], anyModel: true, voices: ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'] },
    text: { models: [{ id: M.text, label: M.text }], anyModel: true, schema: true, tools: true, images: true },
  };

  return {
    id: 'openai',
    capabilities,
    image: {
      get capabilities() { return capabilities.image; },
      async generate({ prompt, refs = [], aspect, model, size } = {}) {
        checkAgainst('image', { aspect, refs }, capabilities.image, 'openai');
        const m = model || M.image;
        const sz = size || SIZE[aspect] || 'auto';
        let data;
        if (refs.length) {
          const form = new FormData();
          form.append('model', m); form.append('prompt', prompt); form.append('size', sz);
          for (const [i, r] of (await Promise.all(refs.map(loadRef))).entries()) form.append('image[]', new Blob([r.data], { type: r.mimeType }), `ref-${i}.${r.mimeType.split('/')[1] || 'png'}`);
          data = await callJson(f, `${base}/images/edits`, { headers: auth(), body: form, provider: 'openai' });
        } else {
          data = await callJson(f, `${base}/images/generations`, { headers: auth(), body: { model: m, prompt, size: sz, n: 1 }, provider: 'openai' });
        }
        const out = data?.data?.[0];
        if (out?.b64_json) return media('image', { data: Buffer.from(out.b64_json, 'base64'), mimeType: `image/${data.output_format || 'png'}`, model: m, provider: 'openai' });
        if (out?.url) return media('image', { url: out.url, mimeType: null, model: m, provider: 'openai' });
        throw new HermosoError('openai returned no image.', { code: 'no_output', provider: 'openai' });
      },
    },
    video: {
      get capabilities() { return capabilities.video; },
      async generate({ prompt, refImage, video, durationSeconds = 4, aspect = '9:16', model, pollMs = 5000, timeoutMs = 20 * 60_000 } = {}) {
        checkAgainst('video', { aspect, refImage, video, durationSeconds }, capabilities.video, 'openai');
        const m = model || M.video;
        let job;
        if (video) {
          const id = typeof video === 'string' ? video : video.openaiVideoId || video.id;
          if (!/^video_[A-Za-z0-9_-]+$/.test(String(id || ''))) throw new HermosoError('openai video-to-video remixes an OpenAI video by its id (video_…); it cannot take an uploaded clip. Use a provider with videoEdit for that.', { code: 'unsupported', param: 'video', provider: 'openai' });
          job = await callJson(f, `${base}/videos/${encodeURIComponent(id)}/remix`, { headers: auth(), body: { prompt }, provider: 'openai' });
        } else {
          const form = new FormData();
          form.append('model', m); form.append('prompt', prompt); form.append('seconds', String(durationSeconds)); form.append('size', VIDEO_SIZE[aspect]);
          if (refImage) { const r = await loadRef(refImage); form.append('input_reference', new Blob([r.data], { type: r.mimeType }), 'reference'); }
          job = await callJson(f, `${base}/videos`, { headers: auth(), body: form, provider: 'openai' });
        }
        const until = Date.now() + timeoutMs;
        while (job.status !== 'completed') {
          if (job.status === 'failed') throw new HermosoError(`openai: ${job.error?.message || 'the video failed'}`, { code: 'job_failed', provider: 'openai' });
          if (Date.now() > until) throw new HermosoError('openai: the video did not finish in time.', { code: 'timeout', provider: 'openai', retryable: true });
          await sleep(pollMs);
          job = await callJson(f, `${base}/videos/${job.id}`, { method: 'GET', headers: auth(), provider: 'openai' });
        }
        const file = await callBytes(f, `${base}/videos/${job.id}/content`, { headers: auth(), provider: 'openai' });
        return media('video', { data: file.data, mimeType: file.mimeType || 'video/mp4', model: job.model || m, provider: 'openai', durationSeconds: Number(job.seconds || durationSeconds), openaiVideoId: job.id });
      },
    },
    voice: {
      get capabilities() { return capabilities.voice; },
      async speak({ text, voice = 'alloy', model, instructions } = {}) {
        const m = model || M.voice;
        const file = await callBytes(f, `${base}/audio/speech`, { method: 'POST', headers: auth(), provider: 'openai', body: { model: m, input: text, voice, response_format: 'mp3', ...(instructions ? { instructions } : {}) } });
        return media('audio', { data: file.data, mimeType: 'audio/mpeg', model: m, provider: 'openai', voice });
      },
    },
    text: {
      get capabilities() { return capabilities.text; },
      async complete({ system, messages = [], schema, tools, model, maxTokens } = {}) {
        const m = model || M.text;
        const msgs = [...(system ? [{ role: 'system', content: system }] : []), ...messages.flatMap(toOpenAI)];
        const body = {
          model: m, messages: msgs,
          ...(maxTokens ? { max_completion_tokens: maxTokens } : {}),
          ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } } } : {}),
          ...(tools?.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.inputSchema || { type: 'object', properties: {} } } })) } : {}),
        };
        const data = await callJson(f, `${base}/chat/completions`, { headers: auth(), body, provider: 'openai' });
        const msg = data?.choices?.[0]?.message || {};
        if (msg.refusal) throw new HermosoError(`openai declined: ${msg.refusal}`, { code: 'refused', provider: 'openai' });
        const text = typeof msg.content === 'string' ? msg.content : '';
        const toolCalls = (msg.tool_calls || []).map((c) => ({ id: c.id, name: c.function?.name, input: safeJson(c.function?.arguments) }));
        return {
          text, json: schema && !toolCalls.length ? parseJson(text, 'openai') : null, toolCalls, model: data?.model || m, provider: 'openai',
          stopReason: data?.choices?.[0]?.finish_reason || null,
          usage: data?.usage ? { inputTokens: data.usage.prompt_tokens, outputTokens: data.usage.completion_tokens } : null,
        };
      },
    },
  };
}

const safeJson = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : (s || {}); } catch { return { __unparsed: s }; } };
/** Neutral message → OpenAI chat messages. Images ride as image_url parts; a tool result's images follow it as a user turn. */
function toOpenAI(m) {
  const blocks = contentBlocks(m.content);
  const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const images = blocks.filter((b) => b.type === 'image');
  const imageParts = images.map((b) => ({ type: 'image_url', image_url: { url: imageUrl(b) } }));
  if (m.role === 'tool') {
    const out = [{ role: 'tool', tool_call_id: m.toolCallId, content: text }];
    if (imageParts.length) out.push({ role: 'user', content: [{ type: 'text', text: `Images from ${m.name || 'the tool'}:` }, ...imageParts] });
    return out;
  }
  if (m.role === 'assistant') {
    return [{ role: 'assistant', content: text || null, ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}) }];
  }
  if (typeof m.content === 'string' || !imageParts.length) return [{ role: m.role, content: typeof m.content === 'string' ? m.content : text }];
  return [{ role: m.role, content: blocks.map((b) => (b.type === 'text' ? { type: 'text', text: b.text } : { type: 'image_url', image_url: { url: imageUrl(b) } })) }];
}
