import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHostedProvider, createOpenAIProvider, createGoogleProvider, createAnthropicProvider, hostedClient, hooks, setHooks, resetHooks, normalizeUnits,
} from '../src/index.mjs';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const PNG = Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001', 'hex');
const userWithImages = [{ role: 'user', content: [
  { type: 'text', text: 'What is in these?' },
  { type: 'image', url: 'https://cdn.example.com/a.png' },
  { type: 'image', data: PNG, mimeType: 'image/png' },
] }];

test('openai: image blocks go out as image_url parts, never as JSON text', async () => {
  let body;
  const f = async (_u, init) => { body = JSON.parse(init.body); return json(200, { choices: [{ message: { content: 'two shoes' } }] }); };
  const p = createOpenAIProvider({ apiKey: 'k', fetch: f });
  await p.text.complete({ messages: userWithImages });
  const parts = body.messages[0].content;
  assert.ok(Array.isArray(parts));
  assert.deepEqual(parts[0], { type: 'text', text: 'What is in these?' });
  assert.deepEqual(parts[1], { type: 'image_url', image_url: { url: 'https://cdn.example.com/a.png' } });
  assert.match(parts[2].image_url.url, /^data:image\/png;base64,/);
  assert.ok(!JSON.stringify(body).includes('"type\\":\\"image\\"'), 'no stringified block');
});

test('anthropic: image blocks become url and base64 sources; maker-native blocks pass through', async () => {
  let sent;
  const client = { beta: { messages: { create: async (p) => { sent = p; return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }; } } } };
  const p = createAnthropicProvider({ client });
  await p.text.complete({ messages: [{ role: 'user', content: [...userWithImages[0].content, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }] }] });
  const c = sent.messages[0].content;
  assert.deepEqual(c[1], { type: 'image', source: { type: 'url', url: 'https://cdn.example.com/a.png' } });
  assert.equal(c[2].source.type, 'base64');
  assert.equal(c[2].source.media_type, 'image/png');
  assert.deepEqual(c[3], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
});

test('google: images go inline as bytes (a URL is fetched first)', async () => {
  let body;
  const f = async (url, init) => {
    if (String(url).includes('generateContent')) { body = JSON.parse(init.body); return json(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] }); }
    return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
  };
  const p = createGoogleProvider({ apiKey: 'k', fetch: f });
  await p.text.complete({ messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image', url: `data:image/png;base64,${PNG.toString('base64')}` }, { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` } }] }] });
  const parts = body.contents[0].parts;
  assert.deepEqual(parts[0], { text: 'hi' });
  assert.equal(parts[1].inlineData.mimeType, 'image/png');
  assert.equal(parts[1].inlineData.data, PNG.toString('base64'));
  assert.equal(parts[2].inlineData.mimeType, 'image/png');
});

test('hosted: images in a text message are uploaded and named by URL, not stringified', async () => {
  const sent = [];
  const f = async (url, init) => {
    const u = new URL(url); sent.push({ path: u.pathname, body: init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null });
    if (u.pathname === '/v1/media') return json(200, { object: 'media', url: `https://app.hermoso.ai/generated/up${sent.length}.png` });
    if (u.pathname === '/v1/tools/generate_text') return json(200, { data: { text: 'two shoes' } });
    return json(404, { error: { message: 'nf' } });
  };
  const p = createHostedProvider({ client: hostedClient({ apiKey: 'k', fetch: f, retryWaitsMs: [] }) });
  const r = await p.text.complete({ messages: userWithImages });
  assert.equal(r.text, 'two shoes');
  const call = sent.find((s) => s.path === '/v1/tools/generate_text').body;
  assert.equal(call.images.length, 2);
  for (const u of call.images) assert.ok(call.prompt.includes(`[image: ${u}]`));
  assert.ok(!call.prompt.includes('base64'), 'bytes never ride in the prompt');
});

test('hosted: video-to-video goes through /v1/edits and waits for the job', async () => {
  const sent = [];
  const f = async (url, init) => {
    const u = new URL(url); sent.push({ path: u.pathname, body: init.body ? JSON.parse(init.body) : null });
    if (u.pathname === '/v1/edits') return json(202, { object: 'edit', job_id: 'e1', job: { id: 'e1', status: 'queued' } });
    if (u.pathname === '/v1/jobs/e1') return json(200, { object: 'job', id: 'e1', status: 'done', url: 'https://app.hermoso.ai/generated/edit.mp4' });
    return json(404, { error: { message: 'nf' } });
  };
  const p = createHostedProvider({ client: hostedClient({ apiKey: 'k', fetch: f, retryWaitsMs: [] }) });
  const out = await p.video.generate({ prompt: 'make the mug red', video: 'https://cdn.example.com/clip.mp4', audio: false });
  assert.equal(out.url, 'https://app.hermoso.ai/generated/edit.mp4');
  assert.deepEqual(sent[0].body, { video: 'https://cdn.example.com/clip.mp4', instruction: 'make the mug red', keep_audio: false });
});

test('video input: a provider without videoEdit refuses before sending; openai remixes its own video by id', async () => {
  const g = createGoogleProvider({ apiKey: 'k', fetch: async () => { throw new Error('must not send'); } });
  await assert.rejects(g.video.generate({ prompt: 'x', video: 'https://cdn.example.com/c.mp4' }), (e) => e.code === 'unsupported' && e.param === 'video');
  const paths = [];
  const f = async (url) => {
    const u = new URL(url); paths.push(u.pathname);
    if (u.pathname.endsWith('/remix')) return json(200, { id: 'video_2', status: 'completed', seconds: '8' });
    return new Response(Buffer.from('mp4'), { status: 200, headers: { 'content-type': 'video/mp4' } });
  };
  const o = createOpenAIProvider({ apiKey: 'k', fetch: f });
  const out = await o.video.generate({ prompt: 'make it night', video: 'video_1' });
  assert.equal(paths[0], '/v1/videos/video_1/remix');
  assert.equal(out.openaiVideoId, 'video_2');
  await assert.rejects(o.video.generate({ prompt: 'x', video: 'https://cdn.example.com/c.mp4' }), (e) => e.code === 'unsupported');
});

test('billing units are an object of counts; a bare number reads as { calls: n }', async () => {
  assert.deepEqual(normalizeUnits(3), { calls: 3 });
  assert.deepEqual(normalizeUnits({ clips: 2, seconds: '16', bad: -1, junk: 'x' }), { clips: 2, seconds: 16 });
  assert.deepEqual(normalizeUnits(undefined), {});
  const seen = [];
  setHooks({ billing: { reserve: async (r) => { seen.push(['reserve', r.units]); return { ok: true, holdId: 'h' }; }, settle: async (_h, a) => { seen.push(['settle', a.units]); } } });
  try {
    await hooks.billing.reserve({ op: 'x', units: 2 });
    await hooks.billing.settle('h', { units: { images: 1 }, usage: null });
    await hooks.billing.settle('h', 4);
  } finally { resetHooks(); }
  assert.deepEqual(seen, [['reserve', { calls: 2 }], ['settle', { images: 1 }], ['settle', { calls: 4 }]]);
});
