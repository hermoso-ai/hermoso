import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './luma.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('luma: a Ray video nests its options under `video`, starts from a frame, and polls the generation', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/v1/generations', () => ({ id: 'g1', state: 'queued' })],
    ['GET', '/v1/generations/g1', () => (++n < 2 ? { state: 'processing' } : { state: 'completed', output: [{ type: 'video', url: 'https://cdn.example.com/l.mp4' }] })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'steam', model: 'luma-ray', aspect: '16:9', durationSeconds: 5, refImage: 'https://cdn.example.com/f.jpg' });
  assert.equal(out.url, 'https://cdn.example.com/l.mp4');
  assert.equal(m.calls[0].url, 'https://agents.lumalabs.ai/v1/generations');
  assert.deepEqual(m.calls[0].json, { type: 'video', model: 'ray-3.2', prompt: 'steam', aspect_ratio: '16:9', video: { duration: '5s', start_frame: { url: 'https://cdn.example.com/f.jpg' } } });
});

test('luma: a source video makes a video_edit; image references go as base64 when they are bytes; failures carry the reason', async () => {
  const m = mockFetch([['POST', '/v1/generations', () => ({ id: 'g1' })], ['GET', '/v1/generations/g1', () => ({ state: 'completed', output: [{ url: 'https://cdn.example.com/o' }] })]]);
  const p = adapter.create(testOpts(m.fetch));
  await p.video.generate({ prompt: 'make it snow', model: 'luma-ray', video: 'https://cdn.example.com/s.mp4' });
  assert.equal(m.calls[0].json.type, 'video_edit');
  assert.deepEqual(m.calls[0].json.source, { url: 'https://cdn.example.com/s.mp4' });
  await p.image.generate({ prompt: 'p', model: 'luma-uni-1', refs: [Buffer.from([0x89, 0x50, 0x4e, 0x47])] });
  assert.deepEqual(m.calls[2].json.image_ref, [{ data: 'iVBORw==', media_type: 'image/png' }]);
  const bad = mockFetch([['POST', '/v1/generations', () => ({ id: 'g2' })], ['GET', '/v1/generations/g2', () => ({ state: 'failed', failure_code: 'content_moderated', failure_reason: 'moderated' })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).image.generate({ prompt: 'p', model: 'luma-uni-1' }), /moderated/);
});
