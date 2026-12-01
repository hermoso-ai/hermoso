import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './runway.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const handlers = (n = { k: 0 }) => [
  ['POST', /\/v1\/(text_to_video|image_to_video|video_to_video|text_to_image)$/, () => ({ id: 'rw1' })],
  ['GET', '/v1/tasks/rw1', () => (++n.k < 2 ? { id: 'rw1', status: 'RUNNING' } : { id: 'rw1', status: 'SUCCEEDED', output: ['https://cdn.example.com/rw.mp4'] })],
];

test('runway: text-to-video sends the pixel ratio for the aspect, the version header, and polls the task', async () => {
  const m = mockFetch(handlers());
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'drone shot', model: 'veo-3.1', aspect: '9:16', durationSeconds: 8, audio: true });
  assert.equal(out.url, 'https://cdn.example.com/rw.mp4');
  assert.equal(m.calls[0].url, 'https://api.dev.runwayml.com/v1/text_to_video');
  assert.equal(m.calls[0].headers['x-runway-version'], '2024-11-06');
  assert.deepEqual(m.calls[0].json, { model: 'veo3.1', promptText: 'drone shot', ratio: '720:1280', duration: 8, audio: true });
});

test('runway: an image goes to image_to_video; a source video uses the field the model names; text alone is refused where the model needs an image', async () => {
  const m = mockFetch(handlers({ k: 5 }));
  const p = adapter.create(testOpts(m.fetch));
  await p.video.generate({ prompt: 'p', model: 'gen4.5', refImage: 'https://cdn.example.com/f.png', aspect: '1:1', durationSeconds: 5 });
  assert.equal(m.calls[0].url, 'https://api.dev.runwayml.com/v1/image_to_video');
  assert.deepEqual(m.calls[0].json, { model: 'gen4.5', promptText: 'p', ratio: '960:960', duration: 5, promptImage: 'https://cdn.example.com/f.png' });
  await p.video.generate({ prompt: 'night', model: 'seedance-2.5', video: 'https://cdn.example.com/s.mp4' });
  assert.equal(m.calls[2].json.promptVideo, 'https://cdn.example.com/s.mp4');
  await p.video.generate({ prompt: 'night', model: 'aleph-2', video: 'https://cdn.example.com/s.mp4' });
  assert.equal(m.calls[4].json.videoUri, 'https://cdn.example.com/s.mp4');
  await assert.rejects(p.video.generate({ prompt: 'p', model: 'gen4-turbo' }), (e) => e.param === 'refImage');
  await assert.rejects(p.video.generate({ prompt: 'p', model: 'veo-3.1', aspect: '1:1' }), (e) => e.param === 'aspect');
});

test('runway: images pick the nearest listed pixel ratio; a failed task raises its failure text', async () => {
  const m = mockFetch(handlers({ k: 5 }));
  await adapter.create(testOpts(m.fetch)).image.generate({ prompt: 'p', model: 'gen4-image', aspect: '16:9', refs: ['https://cdn.example.com/r.png'] });
  assert.deepEqual(m.calls[0].json, { model: 'gen4_image', promptText: 'p', ratio: '1920:1080', referenceImages: [{ uri: 'https://cdn.example.com/r.png' }] });
  const bad = mockFetch([['POST', '/v1/text_to_image', () => ({ id: 'x' })], ['GET', '/v1/tasks/x', () => ({ status: 'FAILED', failure: 'prompt rejected' })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).image.generate({ prompt: 'p', model: 'gen4-image' }), /prompt rejected/);
});
