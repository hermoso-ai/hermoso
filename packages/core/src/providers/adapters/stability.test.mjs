import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './stability.mjs';
import { mockFetch, testOpts, reply } from './_mock-http.mjs';

test('stability: SD 3.5 is multipart and answers image bytes; a reference switches to image-to-image', async () => {
  const m = mockFetch([['POST', '/v2beta/stable-image/generate/sd3', () => new Response(Buffer.from('PNG'), { status: 200, headers: { 'content-type': 'image/png', 'finish-reason': 'SUCCESS', seed: '42' } })]]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.image.generate({ prompt: 'lamp', model: 'sd-35-turbo', aspect: '2:3' });
  assert.equal(out.data.toString(), 'PNG');
  assert.equal(out.seed, '42');
  assert.equal(m.calls[0].headers.accept, 'image/*');
  assert.equal(m.calls[0].form.get('model'), 'sd3.5-large-turbo');
  assert.equal(m.calls[0].form.get('aspect_ratio'), '2:3');
  await p.image.generate({ prompt: 'lamp', model: 'sd-35', refs: [Buffer.from([0x89, 0x50, 0x4e, 0x47])] });
  assert.equal(m.calls[1].form.get('mode'), 'image-to-image');
  assert.equal(m.calls[1].form.get('aspect_ratio'), null);
});

test('stability: errors and filtered output raise', async () => {
  const bad = mockFetch([['POST', '/sd3', () => reply(422, { name: 'invalid_prompts', errors: ['prompt was rejected'] })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).image.generate({ prompt: 'p', model: 'sd-35' }), (e) => e.status === 422 && /rejected/.test(e.message));
  const filtered = mockFetch([['POST', '/sd3', () => new Response(Buffer.from('x'), { headers: { 'content-type': 'image/png', 'finish-reason': 'CONTENT_FILTERED' } })]]);
  await assert.rejects(adapter.create(testOpts(filtered.fetch)).image.generate({ prompt: 'p', model: 'sd-35' }), (e) => e.code === 'refused');
});
