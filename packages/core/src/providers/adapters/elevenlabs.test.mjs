import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './elevenlabs.mjs';
import { mockFetch, testOpts, bytes, reply } from './_mock-http.mjs';

test('elevenlabs: speech posts to the voice id with the model id and returns the audio bytes', async () => {
  const m = mockFetch([['POST', '/v1/text-to-speech/voice123', () => bytes(Buffer.from('ID3audio'), 'audio/mpeg')]]);
  const out = await adapter.create(testOpts(m.fetch)).voice.speak({ text: 'Hi there', voice: 'voice123', model: 'eleven_v3' });
  assert.equal(out.kind, 'audio');
  assert.equal(out.data.toString(), 'ID3audio');
  assert.equal(out.mimeType, 'audio/mpeg');
  assert.equal(m.calls[0].url, 'https://api.elevenlabs.io/v1/text-to-speech/voice123?output_format=mp3_44100_128');
  assert.equal(m.calls[0].headers['xi-api-key'], 'test-key');
  assert.deepEqual(m.calls[0].json, { text: 'Hi there', model_id: 'eleven_v3' });
});

test('elevenlabs: a voice is required, and an API error carries its detail', async () => {
  const m = mockFetch([['POST', '/v1/text-to-speech/', () => reply(401, { detail: { status: 'invalid_api_key', message: 'Invalid API key' } })]]);
  const p = adapter.create(testOpts(m.fetch));
  await assert.rejects(p.voice.speak({ text: 'x' }), (e) => e.param === 'voice');
  await assert.rejects(p.voice.speak({ text: 'x', voice: 'v' }), (e) => e.status === 401 && /Invalid API key/.test(e.message));
});
