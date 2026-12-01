import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './bria.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('bria: Fibo generation is submitted, then its status URL is read until COMPLETED', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/v2/image/generate', () => ({ request_id: 'b1', status_url: 'https://engine.prod.bria-api.com/v2/status/b1' })],
    ['GET', '/v2/status/b1', () => (++n < 2 ? { status: 'IN_PROGRESS' } : { status: 'COMPLETED', result: { image_url: 'https://media.example.com/b.png' } })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'bus', model: 'fibo-2', aspect: '16:10' });
  assert.equal(out.url, 'https://media.example.com/b.png');
  assert.equal(m.calls[0].headers.api_token, 'test-key');
  assert.deepEqual(m.calls[0].json, { prompt: 'bus', aspect_ratio: '16:10' });
});

test('bria: product holding takes the person first and the products after; an ERROR status raises', async () => {
  const m = mockFetch([
    ['POST', '/v2/image/edit/product/holding', () => ({ request_id: 'b2', status_url: 'https://engine.prod.bria-api.com/v2/status/b2' })],
    ['GET', '/v2/status/b2', () => ({ status: 'ERROR', error: { message: 'person not detected' } })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  await assert.rejects(p.image.generate({ model: 'product-in-hand', refs: ['https://cdn.example.com/person.jpg', 'https://cdn.example.com/can.png'] }), /person not detected/);
  assert.deepEqual(m.calls[0].json, { person_image: 'https://cdn.example.com/person.jpg', product_images: ['https://cdn.example.com/can.png'] });
  await assert.rejects(p.image.generate({ model: 'try-on-2', refs: ['https://cdn.example.com/person.jpg'] }), (e) => e.param === 'refs');
});
