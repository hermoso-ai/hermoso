import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './heygen.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('heygen: the mode follows the inputs; the video is polled until completed', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/v3/models/videos', () => ({ data: { video_id: 'hv1', status: 'pending' } })],
    ['GET', '/v3/models/videos/hv1', () => ({ data: ++n < 2 ? { status: 'processing' } : { status: 'completed', video_url: 'https://media.example.com/h.mp4', duration: 8 } })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.video.generate({ prompt: 'unboxing', model: 'heygen-video', aspect: '9:16', durationSeconds: 8 });
  assert.equal(out.url, 'https://media.example.com/h.mp4');
  assert.equal(out.durationSeconds, 8);
  assert.equal(m.calls[0].headers['x-api-key'], 'test-key');
  assert.deepEqual(m.calls[0].json, { model: 'heygen-video-1', prompt: 'unboxing', mode: 'text_to_video', duration: 8, aspect_ratio: '9:16' });
  await p.video.generate({ prompt: 'p', model: 'heygen-video', refImage: 'https://cdn.example.com/f.png', aspect: '9:16' });
  const i2v = m.calls.filter((c) => c.method === 'POST')[1].json;
  assert.equal(i2v.mode, 'image_to_video');
  assert.equal(i2v.aspect_ratio, undefined);
  assert.deepEqual(i2v.image, { type: 'url', url: 'https://cdn.example.com/f.png' });
});

test('heygen: a failed video carries its failure message', async () => {
  const m = mockFetch([['POST', '/v3/models/videos', () => ({ data: { video_id: 'hv2' } })], ['GET', '/v3/models/videos/hv2', () => ({ data: { status: 'failed', failure_message: 'usage limit reached' } })]]);
  await assert.rejects(adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'heygen-video', refs: ['https://cdn.example.com/a.png'] }), /usage limit reached/);
  assert.equal(m.calls[0].json.mode, 'reference_to_video');
});
