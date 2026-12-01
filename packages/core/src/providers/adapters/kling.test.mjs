import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { adapter, klingToken } from './kling.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const task = (status, outputs = []) => ({ code: 0, data: [{ id: 'k1', status, outputs, message: status === 'failed' ? 'blocked by policy' : '' }] });

test('kling: text-to-video names the model in the path, then reads the task until it succeeds', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/text-to-video/kling-4.0', () => ({ code: 0, data: { id: 'k1', status: 'submitted' } })],
    ['GET', '/tasks?task_ids=k1', () => (++n < 2 ? task('processing') : task('succeeded', [{ type: 'video', url: 'https://cdn.example.com/k.mp4', duration: '10' }]))],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'a cat', model: 'kling-4', aspect: '21:9', durationSeconds: 10 });
  assert.equal(out.url, 'https://cdn.example.com/k.mp4');
  assert.equal(out.durationSeconds, 10);
  assert.equal(m.calls[0].url, 'https://api-singapore.klingai.com/text-to-video/kling-4.0');
  assert.deepEqual(m.calls[0].json, { prompt: 'a cat', settings: { aspect_ratio: '21:9', duration: 10 }, options: { watermark_info: { enabled: false } } });
  assert.equal(m.calls[0].headers.authorization, 'Bearer test-key');
});

test('kling: a first frame goes to image-to-video; a source video goes to omni with base_video; 2.6 audio asks for 1080p', async () => {
  const m = mockFetch([
    ['POST', /\/(image-to-video|omni-video|text-to-video)\//, () => ({ code: 0, data: { id: 'k1' } })],
    ['GET', '/tasks', () => task('succeeded', [{ type: 'video', url: 'https://cdn.example.com/k.mp4' }])],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  await p.video.generate({ prompt: 'move', model: 'kling-3', refImage: 'https://cdn.example.com/f.png', aspect: '9:16', audio: true });
  assert.match(m.calls[0].url, /\/image-to-video\/kling-3\.0$/);
  assert.deepEqual(m.calls[0].json.contents, [{ type: 'prompt', text: 'move' }, { type: 'first_frame', url: 'https://cdn.example.com/f.png' }]);
  assert.deepEqual(m.calls[0].json.settings, { audio: 'native' });
  await p.video.generate({ prompt: 'swap the jacket', model: 'kling-4-edit', video: 'https://cdn.example.com/src.mp4' });
  assert.match(m.calls[2].url, /\/omni-video\/kling-4\.0$/);
  assert.deepEqual(m.calls[2].json.contents.at(-1), { type: 'base_video', url: 'https://cdn.example.com/src.mp4' });
  assert.equal(m.calls[2].json.settings.audio, 'original');
  await p.video.generate({ prompt: 'x', model: 'kling-2.6', audio: true, durationSeconds: 5 });
  assert.equal(m.calls[4].json.settings.resolution, '1080p');
});

test('kling: a refused request (HTTP 200, nonzero code) and a failed task both raise', async () => {
  const refused = mockFetch([['POST', '/text-to-video/', () => ({ code: 1301, message: 'content security' })]]);
  await assert.rejects(adapter.create(testOpts(refused.fetch)).video.generate({ prompt: 'x', model: 'kling-3' }), /content security/);
  const failed = mockFetch([['POST', '/text-to-video/', () => ({ code: 0, data: { id: 'k1' } })], ['GET', '/tasks', () => task('failed')]]);
  await assert.rejects(adapter.create(testOpts(failed.fetch)).video.generate({ prompt: 'x', model: 'kling-3' }), (e) => e.code === 'job_failed' && /blocked by policy/.test(e.message));
});

test('kling: an access key + secret key pair signs a valid HS256 token', async () => {
  const tok = klingToken('ak', 'sk', 1_700_000_000);
  const [h, b, s] = tok.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(b, 'base64url')), { iss: 'ak', exp: 1_700_001_800, nbf: 1_699_999_995 });
  assert.equal(s, crypto.createHmac('sha256', 'sk').update(`${h}.${b}`).digest('base64url'));
  const m = mockFetch([['POST', '/image-generation/kling-4.0', () => ({ code: 0, data: { id: 'k1' } })], ['GET', '/tasks', () => task('succeeded', [{ type: 'image', url: 'https://cdn.example.com/i.png' }])]]);
  const p = adapter.create({ fetch: m.fetch, pollMs: 0, env: { KLING_ACCESS_KEY: 'ak', KLING_SECRET_KEY: 'sk' } });
  const out = await p.image.generate({ prompt: 'poster', model: 'kling-image-4', aspect: '3:2' });
  assert.equal(out.url, 'https://cdn.example.com/i.png');
  assert.match(m.calls[0].headers.authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  assert.deepEqual(m.calls[0].json.settings, { n: 1, aspect_ratio: '3:2' });
});
