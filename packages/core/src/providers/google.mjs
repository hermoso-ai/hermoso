import crypto from 'node:crypto';
import { HermosoError } from '../errors.mjs';
import { media, checkAgainst, loadRef, callJson, callBytes, sleep, parseJson, pcmToWav, contentBlocks, imageBytes } from './util.mjs';

export function createGoogleProvider({ apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY, baseUrl = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta', fetch: f = globalThis.fetch, models = {} } = {}) {
  const M = {
    image: models.image || process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image',
    video: models.video || process.env.GEMINI_VIDEO_MODEL || 'gemini-omni-1.2-flash',
    voice: models.voice || process.env.GEMINI_VOICE_MODEL || 'gemini-2.5-flash-preview-tts',
    text: models.text || process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash',
  };
  const base = baseUrl.replace(/\/+$/, '');
  const auth = () => {
    if (!apiKey) throw new HermosoError('GEMINI_API_KEY is not set.', { code: 'not_configured', provider: 'google' });
    return { 'x-goog-api-key': apiKey };
  };
  const capabilities = {
    image: { models: [{ id: M.image, label: M.image }], anyModel: true, aspects: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'], refsMax: 3 },
    video: { models: [{ id: M.video, label: M.video }], anyModel: true, aspects: ['16:9', '9:16'], durations: Array.from({ length: 13 }, (_, i) => i + 3), refsMax: 1, audio: true, videoEdit: false },
    voice: { models: [{ id: M.voice, label: M.voice }], anyModel: true, voices: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Leda', 'Orus', 'Zephyr'] },
    text: { models: [{ id: M.text, label: M.text }], anyModel: true, schema: true, tools: true, images: true },
  };
  const gen = (model, body) => callJson(f, `${base}/models/${encodeURIComponent(model)}:generateContent`, { headers: auth(), body, provider: 'google' });
  const firstInline = (data) => {
    const parts = data?.candidates?.[0]?.content?.parts || [];
    return parts.find((p) => p.inlineData || p.inline_data)?.inlineData || parts.find((p) => p.inline_data)?.inline_data || null;
  };
  const blockedWhy = (data) => data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason;

  return {
    id: 'google',
    capabilities,
    image: {
      get capabilities() { return capabilities.image; },
      async generate({ prompt, refs = [], aspect, model } = {}) {
        checkAgainst('image', { aspect, refs }, capabilities.image, 'google');
        const m = model || M.image;
        const parts = [{ text: prompt }];
        for (const r of await Promise.all(refs.map(loadRef))) parts.push({ inlineData: { mimeType: r.mimeType, data: r.data.toString('base64') } });
        const data = await gen(m, { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) } });
        const img = firstInline(data);
        if (!img) throw new HermosoError(`google returned no image (${blockedWhy(data) || 'no reason given'}).`, { code: 'no_output', provider: 'google' });
        return media('image', { data: Buffer.from(img.data, 'base64'), mimeType: img.mimeType || img.mime_type || 'image/png', model: m, provider: 'google' });
      },
    },
    video: {
      get capabilities() { return capabilities.video; },
      async generate({ prompt, refImage, video, durationSeconds, aspect = '9:16', model, timeoutMs = 20 * 60_000 } = {}) {
        checkAgainst('video', { aspect, refImage, video, durationSeconds }, capabilities.video, 'google');
        const m = model || M.video;
        const input = [];
        if (refImage) { const r = await loadRef(refImage); input.push({ type: 'image', data: r.data.toString('base64'), mime_type: r.mimeType }); }
        input.push({ type: 'text', text: prompt });
        const out = await callJson(f, `${base}/interactions`, {
          headers: auth(), provider: 'google', timeoutMs,
          body: { model: m, input, response_format: { type: 'video', aspect_ratio: aspect, ...(durationSeconds ? { duration: `${Math.round(Number(durationSeconds))}s` } : {}) } },
        });
        if (out?.status && out.status !== 'completed') throw new HermosoError(`google: the video ${out.status}.`, { code: 'job_failed', provider: 'google' });
        const sample = (out?.steps || []).filter((st) => st.type === 'model_output').flatMap((st) => st.content || []).find((c) => c.type === 'video');
        if (!sample?.data && !sample?.uri) throw new HermosoError('google returned no video (it may have been filtered).', { code: 'no_output', provider: 'google' });
        const file = sample.data ? { data: Buffer.from(sample.data, 'base64') } : await callBytes(f, sample.uri, { headers: auth(), provider: 'google' });
        return media('video', { data: file.data, mimeType: 'video/mp4', model: m, provider: 'google', durationSeconds: durationSeconds ? Number(durationSeconds) : null });
      },
    },
    voice: {
      get capabilities() { return capabilities.voice; },
      async speak({ text, voice = 'Kore', model } = {}) {
        const m = model || M.voice;
        const data = await gen(m, {
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        });
        const a = firstInline(data);
        if (!a) throw new HermosoError('google returned no audio.', { code: 'no_output', provider: 'google' });
        const pcm = Buffer.from(a.data, 'base64');
        const rate = Number(/rate=(\d+)/.exec(a.mimeType || '')?.[1]) || 24000;
        return media('audio', { data: /wav|mpeg|mp3|ogg/.test(a.mimeType || '') ? pcm : pcmToWav(pcm, { sampleRate: rate }), mimeType: /mpeg|mp3/.test(a.mimeType || '') ? 'audio/mpeg' : 'audio/wav', model: m, provider: 'google', voice });
      },
    },
    text: {
      get capabilities() { return capabilities.text; },
      async complete({ system, messages = [], schema, tools, model, maxTokens } = {}) {
        const m = model || M.text;
        const body = {
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents: await toGemini(messages),
          generationConfig: { ...(maxTokens ? { maxOutputTokens: maxTokens } : {}), ...(schema && !tools?.length ? { responseMimeType: 'application/json', responseJsonSchema: schema } : {}) },
          ...(tools?.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description || '', parametersJsonSchema: t.inputSchema || { type: 'object', properties: {} } })) }] } : {}),
        };
        const data = await gen(m, body);
        const parts = data?.candidates?.[0]?.content?.parts || [];
        if (!parts.length && blockedWhy(data)) throw new HermosoError(`google declined (${blockedWhy(data)}).`, { code: 'refused', provider: 'google' });
        const text = parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
        const toolCalls = parts.filter((p) => p.functionCall).map((p) => ({ id: p.functionCall.id || `call_${crypto.randomBytes(6).toString('hex')}`, name: p.functionCall.name, input: p.functionCall.args || {} }));
        const u = data?.usageMetadata;
        return {
          text, json: schema && !toolCalls.length ? parseJson(text, 'google') : null, toolCalls, model: m, provider: 'google',
          stopReason: data?.candidates?.[0]?.finishReason || null, usage: u ? { inputTokens: u.promptTokenCount, outputTokens: u.candidatesTokenCount } : null,
        };
      },
    },
  };
}

/** Neutral blocks → Gemini parts. Images go inline as bytes (a URL is read through fetchSafe first). */
async function toParts(content) {
  const parts = [];
  for (const b of contentBlocks(content)) {
    if (b.type === 'text') parts.push({ text: b.text });
    else { const r = await imageBytes(b); parts.push({ inlineData: { mimeType: r.mimeType, data: r.data.toString('base64') } }); }
  }
  return parts;
}

async function toGemini(messages) {
  const out = [];
  for (const m of messages) {
    const blocks = contentBlocks(m.content);
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    if (m.role === 'tool') {
      let response; try { response = JSON.parse(text); } catch { response = { result: text }; }
      if (!response || typeof response !== 'object' || Array.isArray(response)) response = { result: response };
      const images = await toParts(blocks.filter((b) => b.type === 'image'));
      out.push({ role: 'user', parts: [{ functionResponse: { name: m.name || 'tool', ...(m.toolCallId ? { id: m.toolCallId } : {}), response } }, ...images] });
    } else if (m.role === 'assistant') {
      const parts = [...(text ? [{ text }] : []), ...(m.toolCalls || []).map((c) => ({ functionCall: { name: c.name, args: c.input || {}, ...(c.id ? { id: c.id } : {}) } }))];
      out.push({ role: 'model', parts: parts.length ? parts : [{ text: '' }] });
    } else {
      const parts = await toParts(m.content);
      out.push({ role: 'user', parts: parts.length ? parts : [{ text: '' }] });
    }
  }
  return out;
}
