
export function mockProviders({
  textReplies = [],
  files = {},
  imageCaps = { default: 'image-a', models: [{ id: 'image-a', refsMax: 4 }, { id: 'image-b', refsMax: 10 }] },
  videoCaps = { default: 'video-a', models: [
    { id: 'video-a', durations: [5, 10, 15], aspects: ['9:16', '16:9', '1:1'], refsMax: 9, audio: true, acceptsFaces: true },
    { id: 'video-b', durations: [4, 6, 8], aspects: ['9:16', '16:9'], refsMax: 3, audio: true, acceptsFaces: false },
  ] },
} = {}) {
  const calls = { image: [], video: [], voice: [], text: [] };
  const queue = [...textReplies];
  const fileUrl = (p) => (p ? (p.startsWith('/') ? `file://${p}` : p) : null);
  let n = 0;
  const providers = {
    image: {
      capabilities: imageCaps,
      async generate(req) { calls.image.push(req); return { url: fileUrl(files.image) || `https://mock.test/image-${++n}.png`, model: req.model }; },
    },
    video: {
      capabilities: videoCaps,
      async generate(req) { calls.video.push(req); return { url: fileUrl(files.video) || `https://mock.test/video-${++n}.mp4`, model: req.model, durationSeconds: req.durationSeconds }; },
    },
    voice: {
      capabilities: { models: ['voice-a'] },
      async speak(req) { calls.voice.push(req); return { url: fileUrl(files.audio) || `https://mock.test/voice-${++n}.mp3` }; },
    },
    text: {
      capabilities: { models: ['text-a'] },
      async complete(req) {
        calls.text.push(req);
        let r = queue.length ? queue.shift() : '{}';
        if (typeof r === 'function') r = await r(req);
        return { text: typeof r === 'string' ? r : JSON.stringify(r) };
      },
    },
  };
  return { providers, calls };
}

/** A recording billing hook: proves holds carry units only and are always settled or released. */
export function recordingHooks() {
  const events = [];
  let id = 0;
  return {
    events,
    hooks: {
      billing: {
        reserve: async (r) => { events.push(['reserve', r]); return { ok: true, holdId: `h${++id}` }; },
        settle: async (hold, actual) => { events.push(['settle', hold, actual]); },
        release: async (hold) => { events.push(['release', hold]); },
      },
      abuse: { async check(e) { events.push(['abuse', e.event]); return { allow: true }; } },
      audit: { async record() {} },
    },
  };
}
