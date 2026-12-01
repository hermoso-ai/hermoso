import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './vidu.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const handlers = () => [
  ['POST', /\/ent\/v2\/(text2video|img2video|reference2video)$/, () => ({ task_id: 'vd1', state: 'created' })],
  ['GET', '/ent/v2/tasks/vd1/creations', () => ({ state: 'success', creations: [{ url: 'https://media.example.com/vd.mp4' }] })],
];

test('vidu: text, image and reference requests go to their own endpoints with a Token header', async () => {
  const m = mockFetch(handlers());
  const p = adapter.create(testOpts(m.fetch));
  assert.equal((await p.video.generate({ prompt: 'p', model: 'vidu-q3', aspect: '9:16', durationSeconds: 8 })).url, 'https://media.example.com/vd.mp4');
  assert.equal(m.calls[0].url, 'https://api.vidu.com/ent/v2/text2video');
  assert.equal(m.calls[0].headers.authorization, 'Token test-key');
  assert.deepEqual(m.calls[0].json, { model: 'viduq3-pro', prompt: 'p', duration: 8, audio: true, aspect_ratio: '9:16' });
  await p.video.generate({ prompt: 'p', model: 'vidu-q4', refImage: 'https://cdn.example.com/f.png' });
  assert.match(m.calls[2].url, /img2video$/);
  assert.deepEqual(m.calls[2].json.images, ['https://cdn.example.com/f.png']);
  await assert.rejects(p.video.generate({ prompt: 'p', model: 'vidu-q4' }), (e) => e.param === 'refImage');
});

test('vidu: a failed task carries its error code', async () => {
  const m = mockFetch([['POST', '/ent/v2/text2video', () => ({ task_id: 'vd2' })], ['GET', '/ent/v2/tasks/vd2/creations', () => ({ state: 'failed', err_code: 'AuditSubmitIllegal' })]]);
  await assert.rejects(adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'vidu-q3-turbo' }), /AuditSubmitIllegal/);
});
