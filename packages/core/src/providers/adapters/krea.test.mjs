import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './krea.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('krea: a Krea 3 job is submitted with its references and read from /jobs until completed', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/generate/image/krea/krea-3', () => ({ job_id: 'kj1', status: 'queued' })],
    ['GET', '/jobs/kj1', () => (++n < 3 ? { status: 'processing' } : { status: 'completed', result: { urls: ['https://media.example.com/k.png'] } })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'p', model: 'krea-3', aspect: '21:9', refs: ['https://cdn.example.com/r.png'] });
  assert.equal(out.url, 'https://media.example.com/k.png');
  assert.equal(m.calls[0].url, 'https://api.krea.ai/generate/image/krea/krea-3');
  assert.deepEqual(m.calls[0].json, { prompt: 'p', aspect_ratio: '21:9', image_urls: ['https://cdn.example.com/r.png'] });
});

test('krea: Krea 2 takes no references; a failed job raises', async () => {
  const m = mockFetch([['POST', '/krea-2/large', () => ({ job_id: 'kj2' })], ['GET', '/jobs/kj2', () => ({ status: 'failed', error: 'nsfw' })]]);
  const p = adapter.create(testOpts(m.fetch));
  await assert.rejects(p.image.generate({ prompt: 'p', model: 'krea-2-large' }), /nsfw/);
  await assert.rejects(p.image.generate({ prompt: 'p', model: 'krea-2-medium', refs: ['https://cdn.example.com/r.png'] }), (e) => e.param === 'refs');
});
