import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './xai.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('xai: images generate, and a reference turns the call into an edit', async () => {
  const m = mockFetch([
    ['POST', '/v1/images/generations', () => ({ data: [{ url: 'https://imgen.example.com/g.jpg' }] })],
    ['POST', '/v1/images/edits', () => ({ data: [{ url: 'https://imgen.example.com/e.jpg' }] })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  assert.equal((await p.image.generate({ prompt: 'p', model: 'grok-imagine-image-2' })).url, 'https://imgen.example.com/g.jpg');
  assert.deepEqual(m.calls[0].json, { model: 'grok-imagine-image-2.0', prompt: 'p', n: 1 });
  assert.equal((await p.image.generate({ prompt: 'p', model: 'grok-imagine-image', refs: ['https://cdn.example.com/r.png'] })).url, 'https://imgen.example.com/e.jpg');
  assert.deepEqual(m.calls[1].json.image, { url: 'https://cdn.example.com/r.png', type: 'image_url' });
});

test('xai: video is a request polled until done; failure and expiry raise', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/v1/videos/generations', () => ({ request_id: 'x1' })],
    ['GET', '/v1/videos/x1', () => (++n < 2 ? { status: 'pending' } : { status: 'done', video: { url: 'https://vidgen.example.com/v.mp4' } })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'grok-imagine', durationSeconds: 12, refImage: 'https://cdn.example.com/f.png' });
  assert.equal(out.url, 'https://vidgen.example.com/v.mp4');
  assert.deepEqual(m.calls[0].json, { model: 'grok-imagine-video-1.5', prompt: 'p', duration: 12, image: { url: 'https://cdn.example.com/f.png' } });
  const bad = mockFetch([['POST', '/v1/videos/generations', () => ({ request_id: 'x2' })], ['GET', '/v1/videos/x2', () => ({ status: 'expired' })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).video.generate({ prompt: 'p', model: 'grok-imagine-lite' }), /expired/);
});
