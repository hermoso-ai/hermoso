import { defineAdapter } from './_kit.mjs';

const tts = (id, label) => ({ id, label, name: id, anyVoice: true });

export const adapter = defineAdapter({
  id: 'elevenlabs',
  label: 'ElevenLabs',
  docs: 'https://elevenlabs.io/docs/api-reference/text-to-speech/convert',
  keyEnv: ['ELEVENLABS_API_KEY'],
  baseEnv: 'ELEVENLABS_BASE_URL',
  baseUrl: 'https://api.elevenlabs.io',
  auth: (key) => ({ 'xi-api-key': key }),
  models: {
    voice: [
      tts('eleven_v4', 'Eleven v4'), tts('eleven_v4_turbo', 'Eleven v4 Turbo'), tts('eleven_flash_v2_5', 'Eleven Flash v2.5'),
      tts('eleven_v3', 'Eleven v3'), tts('eleven_multilingual_v2', 'Eleven Multilingual v2'), tts('eleven_flash_v2', 'Eleven Flash v2'),
    ],
  },

  async voice(ctx, { text, voice, format = 'mp3_44100_128', settings, extra }, row) {
    if (!voice) throw ctx.fail('pass a voice id (`voice`); GET /v2/voices lists the voices on your account.', { code: 'bad_request', param: 'voice' });
    const body = { text, model_id: row.name, ...(settings ? { voice_settings: settings } : {}), ...extra };
    const res = await ctx.fetch(ctx.url(`/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=${encodeURIComponent(format)}`), {
      method: 'POST', headers: { ...(await ctx.headers('voice')), 'content-type': 'application/json', accept: 'audio/*' }, body: JSON.stringify(body),
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`; try { const j = await res.json(); msg = j?.detail?.message || j?.detail || j?.message || msg; } catch {  }
      throw ctx.fail(typeof msg === 'string' ? msg : JSON.stringify(msg), { code: `http_${res.status}`, status: res.status, retryable: res.status === 429 || res.status >= 500 });
    }
    const mimeType = format.startsWith('mp3') ? 'audio/mpeg' : format.startsWith('wav') ? 'audio/wav' : format.startsWith('opus') ? 'audio/ogg' : 'application/octet-stream';
    return ctx.result('voice', row, { data: Buffer.from(await res.arrayBuffer()), mimeType, voice });
  },
});
