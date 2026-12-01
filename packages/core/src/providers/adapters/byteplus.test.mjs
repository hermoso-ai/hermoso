import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './byteplus.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const VIDEO = 'https://cdn.example.com/out.mp4';

test('byteplus: a Seedance video is a task, polled until it succeeds; the body uses the ModelArk names', async () => {
  let polls = 0;
  const m = mockFetch([
    ['POST', '/contents/generations/tasks', () => ({ id: 'cgt-1' })],
    ['GET', '/contents/generations/tasks/cgt-1', () => (++polls < 2 ? { id: 'cgt-1', status: 'running' } : { id: 'cgt-1', status: 'succeeded', content: { video_url: VIDEO }, duration: 8 })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.video.generate({ prompt: 'a shoe on sand', model: 'seedance-2.5', aspect: '9:16', durationSeconds: 8 });
  assert.equal(out.url, VIDEO);
  assert.equal(out.model, 'seedance-2.5');
  assert.equal(out.provider, 'byteplus');
  const sent = m.last('/contents/generations/tasks');
  assert.equal(m.calls[0].headers.authorization, 'Bearer test-key');
  assert.match(m.calls[0].url, /^https:\/\/ark\.ap-southeast\.bytepluses\.com\/api\/v3\/contents\/generations\/tasks$/);
  assert.deepEqual(m.calls[0].json, { model: 'dreamina-seedance-2-5-260628', content: [{ type: 'text', text: 'a shoe on sand' }], watermark: false, ratio: '9:16', duration: 8, generate_audio: true });
  assert.equal(sent.method, 'GET');
});

test('byteplus: a first frame switches the ratio to adaptive; draft asks for a 480p draft; edit needs a public source URL', async () => {
  const m = mockFetch([
    ['POST', '/contents/generations/tasks', () => ({ id: 't' })],
    ['GET', '/tasks/t', () => ({ status: 'succeeded', content: { video_url: VIDEO } })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  await p.video.generate({ prompt: 'p', model: 'seedance-2-fast', refImage: 'https://cdn.example.com/f.png', aspect: '16:9', audio: false });
  assert.deepEqual(m.calls[0].json.content[1], { type: 'image_url', image_url: { url: 'https://cdn.example.com/f.png' }, role: 'first_frame' });
  assert.equal(m.calls[0].json.ratio, 'adaptive');
  assert.equal(m.calls[0].json.generate_audio, false);
  await p.video.generate({ prompt: 'p', model: 'seedance-2.5-draft' });
  assert.equal(m.calls[2].json.draft, true);
  assert.equal(m.calls[2].json.resolution, '480p');
  await p.video.generate({ prompt: 'make it night', model: 'seedance-2.5-edit', video: 'https://cdn.example.com/src.mp4' });
  assert.equal(m.calls[4].json.omni_reference_task_type, 'edit');
  assert.equal(m.calls[4].json.duration, -1);
  await assert.rejects(p.video.generate({ prompt: 'x', model: 'seedance-2.5-edit', video: Buffer.from('mp4') }), /public http\(s\) URL/);
  await assert.rejects(p.video.generate({ prompt: 'x', model: 'seedance-2.5' , video: 'https://cdn.example.com/src.mp4' }), (e) => e.code === 'unsupported');
});

test('byteplus: a failed task raises the maker message', async () => {
  const m = mockFetch([
    ['POST', '/contents/generations/tasks', () => ({ id: 't' })],
    ['GET', '/tasks/t', () => ({ status: 'failed', error: { code: 'InputSensitive', message: 'input was flagged' } })],
  ]);
  await assert.rejects(adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'seedance-2' }), (e) => e.code === 'job_failed' && /input was flagged/.test(e.message));
});

test('byteplus: Seedream images get an explicit size from the aspect and pass references through', async () => {
  const m = mockFetch([['POST', '/images/generations', () => ({ data: [{ url: 'https://cdn.example.com/i.png' }] })]]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.image.generate({ prompt: 'logo', model: 'seedream-5.5', aspect: '16:9', refs: ['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'] });
  assert.equal(out.url, 'https://cdn.example.com/i.png');
  assert.deepEqual(m.calls[0].json, { model: 'dola-seedream-5-5-261028', prompt: 'logo', response_format: 'url', watermark: false, size: '2736x1536', image: ['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'] });
  await assert.rejects(p.image.generate({ prompt: 'x', model: 'seedream-5.5', refs: Array(11).fill('https://cdn.example.com/a.png') }), (e) => e.param === 'refs');
});

test('byteplus: neutral reference tokens reach the API as its positional names', async () => {
  const m = mockFetch([
    ['POST', '/contents/generations/tasks', () => ({ id: 't' })],
    ['GET', '/tasks/t', () => ({ status: 'succeeded', content: { video_url: VIDEO } })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  await p.video.generate({ prompt: 'keep {ref:image:1} and {ref:video:1}', model: 'seedance-2.5', refs: ['https://cdn.example.com/a.png'] });
  assert.equal(m.calls[0].json.content[0].text, 'keep Image 1 and Video 1');
});
