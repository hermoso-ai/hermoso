import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './ideogram.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const ok = { data: [{ url: 'https://ideogram.example.com/i.png', is_image_safe: true }] };

test('ideogram: 4.6 is multipart with an exact size and source images; 4.0 is JSON with a listed resolution', async () => {
  const m = mockFetch([['POST', /\/v2\/image\/generate\//, () => ok]]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.image.generate({ prompt: 'sale poster', model: 'ideogram-v4.6', aspect: '4:5' });
  assert.equal(out.url, 'https://ideogram.example.com/i.png');
  assert.equal(m.calls[0].url, 'https://api.ideogram.ai/v2/image/generate/ideogram-4-6');
  assert.equal(m.calls[0].headers['api-key'], 'test-key');
  assert.equal(m.calls[0].form.get('size'), '1824x2304');
  assert.equal(m.calls[0].form.get('prompt'), 'sale poster');
  await p.image.generate({ prompt: 'p', model: 'ideogram-v4.6', refs: [Buffer.from([0x89, 0x50, 0x4e, 0x47])] });
  assert.equal(m.calls[1].form.getAll('images').length, 1);
  await p.image.generate({ prompt: 'p', model: 'ideogram-v4-fast', aspect: '16:9' });
  assert.deepEqual(m.calls[2].json, { prompt: 'p', num_images: 1, resolution: '2560x1440', rendering_speed: 'turbo' });
  await p.image.generate({ prompt: 'p', model: 'ideogram-v3', aspect: '9:16' });
  assert.equal(m.calls[3].form.get('aspect_ratio'), '9x16');
});

test('ideogram: vector is asynchronous and read from /v2/generations; an unsafe image is an error', async () => {
  const m = mockFetch([
    ['POST', '/v2/svg/generate/ideogram-vector-1', () => ({ generation_id: 'g1' })],
    ['GET', '/v2/generations/g1', () => ({ status: 'completed', data: [{ object_type: 'svg.generation', url: 'https://ideogram.example.com/v.svg', mime_type: 'image/svg+xml' }] })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'icon', model: 'ideogram-vector', aspect: '1:1' });
  assert.equal(out.url, 'https://ideogram.example.com/v.svg');
  assert.equal(out.mimeType, 'image/svg+xml');
  const unsafe = mockFetch([['POST', '/v2/image/generate/', () => ({ data: [{ url: null, is_image_safe: false }] })]]);
  await assert.rejects(adapter.create(testOpts(unsafe.fetch)).image.generate({ prompt: 'p', model: 'ideogram-v4.5' }), /safety/);
});
