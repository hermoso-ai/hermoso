import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './minimax.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

test('minimax: H3 video is a v2 task with a content list; a first frame makes the ratio adaptive', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/v2/video_generation', () => ({ task_id: 'mm1' })],
    ['GET', '/v2/query/video_generation/mm1', () => (++n < 2 ? { status: 'running' } : { status: 'succeeded', content: { url: 'https://cdn.example.com/h3.mp4' } })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  const out = await p.video.generate({ prompt: 'surf', model: 'minimax-h3-max', aspect: '9:16', durationSeconds: 10 });
  assert.equal(out.url, 'https://cdn.example.com/h3.mp4');
  assert.deepEqual(m.calls[0].json, { model: 'MiniMax-H3-Max', content: [{ type: 'text', text: 'surf' }], resolution: '768P', duration: 10, generate_audio: true, ratio: '9:16' });
  await p.video.generate({ prompt: 'p', model: 'minimax-h3', refImage: 'https://cdn.example.com/f.png' });
  const i2v = m.calls.filter((c) => c.method === 'POST')[1].json;
  assert.equal(i2v.ratio, 'adaptive');
  assert.equal(i2v.content[1].role, 'first_frame');
  await p.video.generate({ prompt: 'p', model: 'minimax-h3-ref', refImage: 'https://cdn.example.com/f.png', aspect: '1:1' });
  const ref = m.calls.filter((c) => c.method === 'POST')[2].json;
  assert.equal(ref.content[1].role, 'reference_image');
  assert.equal(ref.ratio, '1:1');
});

test('minimax: Hailuo is a v1 task whose file is fetched by id; a base_resp refusal raises', async () => {
  const m = mockFetch([
    ['POST', '/v1/video_generation', () => ({ task_id: 't1', base_resp: { status_code: 0 } })],
    ['GET', '/v1/query/video_generation?task_id=t1', () => ({ status: 'Success', file_id: 'f9', base_resp: { status_code: 0 } })],
    ['GET', '/v1/files/retrieve?file_id=f9', () => ({ file: { download_url: 'https://cdn.example.com/hl.mp4' }, base_resp: { status_code: 0 } })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'hailuo-2.3', durationSeconds: 6, refImage: 'https://cdn.example.com/f.png' });
  assert.equal(out.url, 'https://cdn.example.com/hl.mp4');
  assert.deepEqual(m.calls[0].json, { model: 'MiniMax-Hailuo-2.3', prompt: 'p', duration: 6, first_frame_image: 'https://cdn.example.com/f.png' });
  const bad = mockFetch([['POST', '/v1/video_generation', () => ({ base_resp: { status_code: 1026, status_msg: 'sensitive prompt' } })]]);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).video.generate({ prompt: 'p', model: 'hailuo-2.3' }), /sensitive prompt/);
  await assert.rejects(adapter.create(testOpts(bad.fetch)).video.generate({ prompt: 'p', model: 'hailuo-2.3-fast' }), (e) => e.param === 'refImage');
});

test('minimax: images through H3 Image (edits with references) and image-01; speech decodes hex audio', async () => {
  const m = mockFetch([
    ['POST', '/v1/images/edits', () => ({ data: [{ url: 'https://cdn.example.com/e.png' }] })],
    ['POST', '/v1/images/generations', () => ({ data: [{ url: 'https://cdn.example.com/g.png' }] })],
    ['POST', '/v1/image_generation', () => ({ data: { image_urls: ['https://cdn.example.com/o.png'] }, base_resp: { status_code: 0 } })],
    ['POST', '/v1/t2a_v2', () => ({ data: { audio: Buffer.from('ID3').toString('hex'), status: 2 }, base_resp: { status_code: 0 } })],
  ]);
  const p = adapter.create(testOpts(m.fetch));
  assert.equal((await p.image.generate({ prompt: 'p', model: 'minimax-h3-image', aspect: '4:5' })).url, 'https://cdn.example.com/g.png');
  assert.equal((await p.image.generate({ prompt: 'p', model: 'minimax-h3-image', refs: ['https://cdn.example.com/r.png'] })).url, 'https://cdn.example.com/e.png');
  assert.deepEqual(m.last('/v1/images/edits').json.images, [{ image_url: 'https://cdn.example.com/r.png' }]);
  assert.equal((await p.image.generate({ prompt: 'p', model: 'minimax-image-01', aspect: '16:9' })).url, 'https://cdn.example.com/o.png');
  const a = await p.voice.speak({ text: 'hello', voice: 'English_Graceful_Lady', model: 'speech-2.8-hd' });
  assert.equal(a.data.toString(), 'ID3');
  assert.equal(a.kind, 'audio');
  assert.deepEqual(m.last('/v1/t2a_v2').json.voice_setting, { voice_id: 'English_Graceful_Lady' });
  await assert.rejects(p.voice.speak({ text: 'hello' }), (e) => e.param === 'voice');
});
