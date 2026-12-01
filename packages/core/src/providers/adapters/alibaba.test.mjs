import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './alibaba.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const ok = (url) => ({ output: { task_status: 'SUCCEEDED', video_url: url } });

test('alibaba: Wan 3.0 is an async task (X-DashScope-Async) polled on /api/v1/tasks', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/video-synthesis', () => ({ output: { task_id: 'w1', task_status: 'PENDING' }, request_id: 'r' })],
    ['GET', '/api/v1/tasks/w1', () => (++n < 2 ? { output: { task_status: 'RUNNING' } } : ok('https://cdn.example.com/w.mp4'))],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'rain', model: 'wan-3', aspect: '21:9', durationSeconds: 20, audio: false });
  assert.equal(out.url, 'https://cdn.example.com/w.mp4');
  assert.equal(out.vendorModel, 'wan3.0-video');
  assert.equal(m.calls[0].url, 'https://dashscope-intl.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis');
  assert.equal(m.calls[0].headers['x-dashscope-async'], 'enable');
  assert.deepEqual(m.calls[0].json, { model: 'wan3.0-video', input: { prompt: 'rain' }, parameters: { duration: 20, watermark: false, ratio: '21:9', audio: false } });
});

test('alibaba: split models pick the i2v / r2v model from the inputs; a failed task raises its message', async () => {
  const m = mockFetch([
    ['POST', '/video-synthesis', () => ({ output: { task_id: 'w1' } })],
    ['GET', '/api/v1/tasks/w1', () => ok('https://cdn.example.com/w.mp4')],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  const i2v = await p.video.generate({ prompt: 'p', model: 'happy-horse-1.1', refImage: 'https://cdn.example.com/f.png', aspect: '9:16' });
  assert.equal(m.calls[0].json.model, 'happyhorse-1.1-i2v');
  assert.equal(i2v.vendorModel, 'happyhorse-1.1-i2v');
  assert.deepEqual(m.calls[0].json.input.media, [{ type: 'first_frame', url: 'https://cdn.example.com/f.png' }]);
  assert.equal(m.calls[0].json.parameters.ratio, undefined);
  await p.video.generate({ prompt: 'p', model: 'happy-horse-1.1', refs: ['https://cdn.example.com/a.png'] });
  assert.equal(m.calls[2].json.model, 'happyhorse-1.1-r2v');
  await assert.rejects(p.video.generate({ prompt: 'p', model: 'wan-2.7', refs: ['https://cdn.example.com/a.png'] }), (e) => e.param === 'refs');
  const bad = mockFetch([['POST', '/video-synthesis', () => ({ output: { task_id: 'w2' } })], ['GET', '/tasks/w2', () => ({ output: { task_status: 'FAILED', message: 'data inspection failed' } })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).video.generate({ prompt: 'p', model: 'wan-2.7' }), /data inspection failed/);
});

test('alibaba: Qwen-Image is a synchronous messages call with a W*H size', async () => {
  const m = mockFetch([['POST', '/multimodal-generation/generation', () => ({ output: { choices: [{ message: { content: [{ image: 'https://cdn.example.com/q.png' }] } }] } })]]);
  const out = await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'menu', model: 'qwen-image-3', aspect: '1:1', refs: ['https://cdn.example.com/r.png'] });
  assert.equal(out.url, 'https://cdn.example.com/q.png');
  assert.deepEqual(m.calls[0].json, { model: 'qwen-image-3.0', input: { messages: [{ role: 'user', content: [{ image: 'https://cdn.example.com/r.png' }, { text: 'menu' }] }] }, parameters: { n: 1, watermark: false, size: '1536*1536' } });
});
