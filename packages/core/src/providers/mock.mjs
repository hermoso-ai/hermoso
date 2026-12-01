import { media } from './util.mjs';

const PNG_1PX = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000050001a5f645400000000049454e44ae426082', 'hex');

export function createMockProvider(overrides = {}) {
  const calls = [];
  const rec = (kind, req) => { calls.push({ kind, req }); };
  return {
    id: 'mock',
    calls,
    capabilities: {
      image: { models: [{ id: 'mock-image', label: 'Mock image' }], anyModel: true, aspects: [], refsMax: 10 },
      video: { models: [{ id: 'mock-video', label: 'Mock video' }], anyModel: true, aspects: [], durations: [], refsMax: 1, audio: true, videoEdit: true },
      voice: { models: [{ id: 'mock-voice', label: 'Mock voice' }], anyModel: true, voices: ['mock'] },
      text: { models: [{ id: 'mock-text', label: 'Mock text' }], anyModel: true, schema: true, tools: !!overrides.tools, images: true },
    },
    image: { async generate(req = {}) { rec('image', req); return overrides.image ? overrides.image(req) : media('image', { url: 'https://example.com/mock.png', data: PNG_1PX, mimeType: 'image/png', model: req.model || 'mock-image', provider: 'mock' }); } },
    video: { async generate(req = {}) { rec('video', req); return overrides.video ? overrides.video(req) : media('video', { url: 'https://example.com/mock.mp4', mimeType: 'video/mp4', model: req.model || 'mock-video', provider: 'mock', durationSeconds: req.durationSeconds ?? null }); } },
    voice: { async speak(req = {}) { rec('voice', req); return overrides.voice ? overrides.voice(req) : media('audio', { url: 'https://example.com/mock.mp3', mimeType: 'audio/mpeg', model: 'mock-voice', provider: 'mock', voice: req.voice || 'mock' }); } },
    text: {
      async complete(req = {}) {
        rec('text', req);
        if (overrides.text) return { toolCalls: [], json: null, provider: 'mock', model: 'mock-text', ...(await overrides.text(req)) };
        const json = req.schema ? {} : null;
        return { text: req.schema ? '{}' : 'ok', json, toolCalls: [], model: 'mock-text', provider: 'mock' };
      },
    },
  };
}
