import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './replicate.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const BASE = 'https://api.replicate.com/v1';

test('replicate: an official model is a prediction on /models/{owner}/{name}; a finished wait needs no poll', async () => {
  const m = mockFetch([['POST', `${BASE}/models/acme/image-model/predictions`, () => ({ id: 'p1', status: 'succeeded', output: ['https://media.example.com/r.webp'] })]]);
  const out = await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'p', model: 'acme/image-model', aspect: '3:2', input: { output_format: 'webp' } });
  assert.equal(out.url, 'https://media.example.com/r.webp');
  assert.equal(out.mimeType, 'image/webp');
  assert.equal(m.calls.length, 1);
  assert.equal(m.calls[0].headers.authorization, 'Bearer test-key');
  assert.equal(m.calls[0].headers.prefer, 'wait=60');
  assert.deepEqual(m.calls[0].json, { input: { prompt: 'p', aspect_ratio: '3:2', output_format: 'webp' } });
});

test('replicate: a pinned version goes to /predictions and is polled on urls.get; a failure raises its error', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', `${BASE}/predictions`, () => ({ id: 'p2', status: 'starting', urls: { get: `${BASE}/predictions/p2` } })],
    ['GET', `${BASE}/predictions/p2`, () => (++n < 2 ? { id: 'p2', status: 'processing' } : { id: 'p2', status: 'succeeded', output: 'https://media.example.com/v.mp4' })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'acme/video-model:abc123', refImage: 'https://cdn.example.com/f.png' });
  assert.equal(out.url, 'https://media.example.com/v.mp4');
  assert.deepEqual(m.calls[0].json, { version: 'abc123', input: { prompt: 'p', image: 'https://cdn.example.com/f.png' } });
  const bad = mockFetch([['POST', `${BASE}/models/acme/x/predictions`, () => ({ id: 'p3', status: 'failed', error: 'CUDA out of memory' })], ['GET', '/predictions/p3', () => ({ id: 'p3', status: 'failed', error: 'CUDA out of memory' })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).video.generate({ prompt: 'p', model: 'acme/x' }), /out of memory/);
});
