import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './recraft.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('recraft: images send the aspect as a w:h size and read data[0].url; vectors come back as SVG', async () => {
  const m = mockFetch([['POST', '/v1/images/generations', () => ({ created: 1, data: [{ image_id: 'r1', url: 'https://img.example.com/r.webp' }] })]]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.image.generate({ prompt: 'mascot', model: 'recraft-v4-1', aspect: '9:16', style: 'digital_illustration' });
  assert.equal(out.url, 'https://img.example.com/r.webp');
  assert.equal(m.calls[0].headers.authorization, 'Bearer test-key');
  assert.deepEqual(m.calls[0].json, { model: 'recraftv4_1', prompt: 'mascot', n: 1, response_format: 'url', size: '9:16', style: 'digital_illustration' });
  assert.equal((await p.image.generate({ prompt: 'icon', model: 'recraft-v4-1-vector' })).mimeType, 'image/svg+xml');
  await assert.rejects(p.image.generate({ prompt: 'x', model: 'recraft-v3', aspect: '21:9' }), (e) => e.param === 'aspect');
  await assert.rejects(p.image.generate({ prompt: 'x', model: 'recraft-v3', refs: ['https://cdn.example.com/a.png'] }), (e) => e.param === 'refs');
});

test('recraft: an API error carries the maker message', async () => {
  const m = mockFetch([['POST', '/v1/images/generations', () => new Response(JSON.stringify({ code: 'invalid_size', message: 'size is not supported' }), { status: 400 })]]);
  await assert.rejects(adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'p', model: 'recraft-v3' }), (e) => e.status === 400 && /size is not supported/.test(e.message));
});
