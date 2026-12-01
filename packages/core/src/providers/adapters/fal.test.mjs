import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './fal.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const MODEL = 'acme/video-model/text-to-video';
const STATUS = 'https://queue.fal.run/acme/video-model/requests/q1/status';
const RESULT = 'https://queue.fal.run/acme/video-model/requests/q1';

test('fal: any model path is submitted to the queue, its status read until COMPLETED, then its result', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', `https://queue.fal.run/${MODEL}`, () => ({ request_id: 'q1', status_url: STATUS, response_url: RESULT })],
    ['GET', STATUS, () => ({ status: ++n < 2 ? 'IN_QUEUE' : 'COMPLETED' })],
    ['GET', RESULT, () => ({ video: { url: 'https://media.example.com/f.mp4', content_type: 'video/mp4' } })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: MODEL, aspect: '9:16', durationSeconds: 5, refImage: 'https://cdn.example.com/f.png', input: { resolution: '720p' } });
  assert.equal(out.url, 'https://media.example.com/f.mp4');
  assert.equal(out.model, MODEL);
  assert.equal(m.calls[0].headers.authorization, 'Key test-key');
  assert.deepEqual(m.calls[0].json, { prompt: 'p', aspect_ratio: '9:16', duration: 5, image_url: 'https://cdn.example.com/f.png', resolution: '720p' });
});

test('fal: images read images[0].url; a model is required; a COMPLETED request with an error raises', async () => {
  const m = mockFetch([
    ['POST', 'https://queue.fal.run/acme/image-model', () => ({ request_id: 'q1', status_url: STATUS, response_url: RESULT })],
    ['GET', STATUS, () => ({ status: 'COMPLETED' })],
    ['GET', RESULT, () => ({ images: [{ url: 'https://media.example.com/i.png', content_type: 'image/png' }] })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.image.generate({ prompt: 'p', model: 'acme/image-model', refs: ['https://cdn.example.com/r.png'] });
  assert.equal(out.url, 'https://media.example.com/i.png');
  assert.deepEqual(m.calls[0].json, { prompt: 'p', image_urls: ['https://cdn.example.com/r.png'] });
  await assert.rejects(p.image.generate({ prompt: 'p' }), (e) => e.param === 'model');
  const bad = mockFetch([['POST', 'https://queue.fal.run/acme/x', () => ({ request_id: 'q1', status_url: STATUS })], ['GET', STATUS, () => ({ status: 'COMPLETED', error: 'invalid input' })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).image.generate({ prompt: 'p', model: 'acme/x' }), /invalid input/);
});

test('fal: neutral reference tokens reach the queue as @Image1, @Video1, @Element1', async () => {
  const m = mockFetch([
    ['POST', `https://queue.fal.run/${MODEL}`, () => ({ request_id: 'q1', status_url: STATUS, response_url: RESULT })],
    ['GET', STATUS, () => ({ status: 'COMPLETED' })],
    ['GET', RESULT, () => ({ video: { url: 'https://media.example.com/f.mp4', content_type: 'video/mp4' } })],
  ]);
  await adapter.create(testOpts(m.fetch)).video.generate({ prompt: '{ref:element:1} walks into {ref:image:1}, timed like {ref:video:1}', model: MODEL });
  assert.equal(m.calls[0].json.prompt, '@Element1 walks into @Image1, timed like @Video1');
});

test('fal: the aspect goes in the field the model takes (image_size preset, exact size, or nearest aspect), with a note when it cannot', async () => {
  const { aspectFields, sizeForAspect } = await import('./fal.mjs');
  const sized = { image_size: { anyOf: [{ $ref: '#/components/schemas/ImageSize' }, { enum: ['square_hd', 'square', 'portrait_4_3', 'portrait_16_9', 'landscape_4_3', 'landscape_16_9'], type: 'string' }] } };
  assert.deepEqual(aspectFields('1:1', sized), { fields: { image_size: 'square_hd' } });
  assert.deepEqual(aspectFields('4:5', sized), { fields: { image_size: sizeForAspect('4:5') } });
  assert.deepEqual(sizeForAspect('1:1'), { width: 1024, height: 1024 });
  const ratio = { aspect_ratio: { enum: ['16:9', '1:1', '9:16'] } };
  assert.deepEqual(aspectFields('9:16', ratio), { fields: { aspect_ratio: '9:16' } });
  const near = aspectFields('4:5', ratio);
  assert.equal(near.fields.aspect_ratio, '1:1');
  assert.match(near.note, /does not offer 4:5/);
  assert.match(aspectFields('1:1', { prompt: { type: 'string' } }).note, /takes no aspect ratio or image size/);

  const SCHEMA = { paths: { '/acme/sized': { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/SizedInput' } } } } } } }, components: { schemas: { SizedInput: { properties: { prompt: {}, ...sized } } } } };
  const m = mockFetch([
    ['GET', 'openapi.json?endpoint_id=acme%2Fsized', () => SCHEMA],
    ['POST', 'https://queue.fal.run/acme/sized', () => ({ request_id: 'q1', status_url: STATUS, response_url: RESULT })],
    ['GET', STATUS, () => ({ status: 'COMPLETED' })],
    ['GET', RESULT, () => ({ images: [{ url: 'https://media.example.com/i.png', content_type: 'image/png' }] })],
  ]);
  await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'p', model: 'acme/sized', aspect: '1:1' });
  const post = m.calls.find((c) => c.method === 'POST');
  assert.equal(post.json.image_size, 'square_hd');
  assert.equal(post.json.aspect_ratio, undefined);
});
