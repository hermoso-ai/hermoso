import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapter } from './pixverse.mjs';
import { mockFetch, testOpts } from './_mock-http.mjs';

const okResp = (Resp) => ({ ErrCode: 0, ErrMsg: 'Success', Resp });

test('pixverse: text-to-video sends both headers, checks ErrCode, and polls the result until status 1', async () => {
  let n = 0;
  const m = mockFetch([
    ['POST', '/openapi/v2/video/text/generate', () => okResp({ video_id: 321 })],
    ['GET', '/openapi/v2/video/result/321', () => okResp(++n < 2 ? { status: 5 } : { status: 1, url: 'https://media.example.com/p.mp4', duration: 5 })],
  ]);
  const out = await adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'pixverse-v6', aspect: '9:16', durationSeconds: 5 });
  assert.equal(out.url, 'https://media.example.com/p.mp4');
  assert.equal(m.calls[0].headers['api-key'], 'test-key');
  assert.match(m.calls[0].headers['ai-trace-id'], /^[0-9a-f-]{36}$/);
  assert.notEqual(m.calls[0].headers['ai-trace-id'], m.calls[1].headers['ai-trace-id']);
  assert.deepEqual(m.calls[0].json, { model: 'v6', prompt: 'p', duration: 5, quality: '720p', generate_audio_switch: true, aspect_ratio: '9:16' });
});

test('pixverse: image-to-video uploads the frame first; a nonzero ErrCode and a moderation status both raise', async () => {
  const m = mockFetch([
    ['POST', '/openapi/v2/image/upload', () => okResp({ img_id: 77, img_url: 'https://media.example.com/i.png' })],
    ['POST', '/openapi/v2/video/img/generate', () => okResp({ video_id: 5 })],
    ['GET', '/openapi/v2/video/result/5', () => okResp({ status: 7 })],
  ]);
  await assert.rejects(adapter.create(testOpts(m.fetch)).video.generate({ prompt: 'p', model: 'pixverse-v6-max', refImage: 'https://cdn.example.com/f.png' }), /moderation/);
  assert.equal(m.calls[0].form.get('image_url'), 'https://cdn.example.com/f.png');
  assert.equal(m.calls[1].json.img_id, 77);
  const refused = mockFetch([['POST', '/openapi/v2/video/text/generate', () => ({ ErrCode: 400017, ErrMsg: 'invalid param' })]]);
  await assert.rejects(adapter.create(testOpts(refused.fetch)).video.generate({ prompt: 'p', model: 'pixverse-v6' }), /invalid param/);
});
