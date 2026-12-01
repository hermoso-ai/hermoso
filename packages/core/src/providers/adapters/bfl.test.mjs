import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './bfl.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const POLL = 'https://api.us1.bfl.ai/v1/get_result?id=j1';

test('bfl: a FLUX 3 image is a job; the polling URL is read without the key until Ready', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/v1/flux-3-image', () => ({ id: 'j1', polling_url: POLL })],
    ['GET', POLL, () => (++n < 2 ? { status: 'Pending' } : { status: 'Ready', result: { sample: 'https://delivery.example.com/s.jpg' } })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'chair', model: 'flux-3', aspect: '7:5', refs: ['https://cdn.example.com/r.png'] });
  assert.equal(out.url, 'https://delivery.example.com/s.jpg');
  assert.equal(m.calls[0].headers['x-key'], 'test-key');
  assert.deepEqual(m.calls[0].json, { prompt: 'chair', aspect_ratio: '7:5', images: ['https://cdn.example.com/r.png'] });
  assert.equal(m.calls[1].headers['x-key'], undefined);
});

test('bfl: FLUX.2 takes width/height and numbered input images; byte references go as raw base64; moderation fails the job', async () => {
  const m = mockFetch([['POST', '/v1/flux-2-pro', () => ({ id: 'j', polling_url: POLL })], ['GET', POLL, () => ({ status: 'Content Moderated' })]]);
  await assert.rejects(adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'p', model: 'flux-2-pro', aspect: '16:9', refs: [Buffer.from([0xff, 0xd8, 0xff]), 'https://cdn.example.com/b.png'] }), (e) => e.code === 'job_failed' && /Moderated/.test(e.message));
  assert.deepEqual(m.calls[0].json, { prompt: 'p', width: 1360, height: 768, input_image: '/9j/', input_image_2: 'https://cdn.example.com/b.png' });
});

test('bfl: FLUX 3 video picks t2v / i2v / v2v from the inputs; the edit tool takes the source video and prompt only', async () => {
  const m = mockFetch([['POST', /\/v1\/flux-/, () => ({ id: 'j', polling_url: POLL })], ['GET', POLL, () => ({ status: 'Ready', result: { sample: 'https://delivery.example.com/v.mp4' } })]]);
  const p = adapter.create(testOpts(m.fetch));
  await p.video.generate({ prompt: 'p', model: 'flux-3-video', durationSeconds: 10, aspect: '9:16' });
  assert.deepEqual(m.calls[0].json, { prompt: 'p', mode: 't2v', generate_audio: true, aspect_ratio: '9:16', duration: 10 });
  await p.video.generate({ prompt: 'p', model: 'flux-3-video', refImage: 'https://cdn.example.com/f.png' });
  assert.equal(m.calls[2].json.mode, 'i2v');
  assert.deepEqual(m.calls[2].json.keyframes, ['https://cdn.example.com/f.png']);
  const out = await p.video.generate({ prompt: 'make it red', model: 'flux-3-edit', video: 'https://cdn.example.com/s.mp4' });
  assert.equal(m.calls[4].url, 'https://api.bfl.ai/v1/flux-tools/video-edit-v1');
  assert.deepEqual(m.calls[4].json, { video: 'https://cdn.example.com/s.mp4', prompt: 'make it red' });
  assert.equal(out.url, 'https://delivery.example.com/v.mp4');
});
