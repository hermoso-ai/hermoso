import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, validateInputs } from '../src/server.js';
import { build } from '../build.mjs';
import { toolBySlug } from '../src/catalog.js';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';
let calls, behaviour, server, base, dist;

const providers = {
  text: { complete: async (a) => { calls.push(['text', a]); if (behaviour.throw) throw new Error('boom'); return a.schema ? { json: { headlines: [{ text: 'Hi', angle: 'benefit' }], hooks: ['Look'] } } : { text: 'plain' }; } },
  image: { generate: async (a) => { calls.push(['image', a]); if (behaviour.throw) throw new Error('boom'); return { images: [{ url: 'https://cdn.example.com/x.png' }] }; } },
  video: { generate: async (a) => { calls.push(['video', a]); if (behaviour.throw) throw new Error('boom'); return { video: 'https://cdn.example.com/x.mp4' }; } },
};
const hooks = {
  abuse: { check: async (a) => { calls.push(['abuse', a]); return behaviour.deny ? { allow: false, reason: 'Slow down.' } : { allow: true }; } },
  billing: {
    reserve: async (a) => { calls.push(['reserve', a]); return { ok: true, holdId: 'h1' }; },
    settle: async (id, a) => { calls.push(['settle', id, a]); },
    release: async (id) => { calls.push(['release', id]); },
  },
};

before(async () => {
  dist = await mkdtemp(join(tmpdir(), 'free-tools-srv-'));
  await build({ outDir: dist, api: '' });
  server = createServer(createApp({ providers, hooks, distDir: dist }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dist, { recursive: true, force: true }); });

const post = async (slug, inputs) => {
  const r = await fetch(`${base}/api/tools/${slug}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ inputs }) });
  return { status: r.status, body: await r.json() };
};
const reset = (b = {}) => { calls = []; behaviour = b; };
const kinds = () => calls.map((c) => c[0]);

test('text tool: abuse check, reserve, provider, settle', async () => {
  reset();
  const r = await post('ad-headline-generator', { product: 'A standing desk', audience: 'remote workers', ignored: 'x' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.json.hooks, ['Look']);
  assert.deepEqual(kinds(), ['abuse', 'reserve', 'text', 'settle']);
  assert.deepEqual(calls[0][1].meta, { slug: 'ad-headline-generator' });
  assert.equal(calls[0][1].event, 'free-tool');
  assert.equal(calls[1][1].op, 'free-tool.text');
  const a = calls[2][1];
  assert.equal(a.messages[0].role, 'user');
  assert.ok(a.messages[0].content.includes('A standing desk'));
  assert.ok(a.system && a.schema);
  assert.deepEqual(calls[3].slice(1), ['h1', { units: { calls: 1 } }]);
});

test('image tool returns a url and sends the reference', async () => {
  reset();
  const r = await post('product-photoshoot', { image: IMG, scene: 'kitchen' });
  assert.equal(r.status, 200);
  assert.equal(r.body.image, 'https://cdn.example.com/x.png');
  const a = calls.find((c) => c[0] === 'image')[1];
  assert.deepEqual(a.refs, [IMG]);
  assert.equal(a.aspect, '1:1');
  assert.ok(a.prompt.includes('kitchen'));
  assert.equal(calls.find((c) => c[0] === 'reserve')[1].op, 'free-tool.image');
});

test('video tool returns a url', async () => {
  reset();
  const r = await post('camera-motion', { image: 'https://example.com/p.jpg', move: 'orbit around the subject' });
  assert.equal(r.status, 200);
  assert.equal(r.body.video, 'https://cdn.example.com/x.mp4');
  const a = calls.find((c) => c[0] === 'video')[1];
  assert.equal(a.refImage, 'https://example.com/p.jpg');
  assert.equal(a.durationSeconds, 5);
  assert.equal(a.aspect, '9:16');
});

test('400 on a missing required input, before any hook runs', async () => {
  reset();
  const r = await post('tiktok-script-generator', { audience: 'x' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /required/);
  assert.deepEqual(calls, []);
});

test('400 on a bad select value or bad image', async () => {
  reset();
  assert.equal((await post('product-photoshoot', { image: IMG, scene: 'moon' })).status, 400);
  assert.equal((await post('product-photoshoot', { image: 'not a picture' })).status, 400);
});

test('404 on an unknown slug, 400 for a browser tool', async () => {
  reset();
  assert.equal((await post('no-such-tool', {})).status, 404);
  assert.equal((await post('utm-link-builder', { url: 'a.com', source: 'x' })).status, 400);
});

test('429 with the hook reason when abuse check denies', async () => {
  reset({ deny: true });
  const r = await post('hook-generator', { product: 'tea' });
  assert.equal(r.status, 429);
  assert.equal(r.body.error, 'Slow down.');
  assert.deepEqual(kinds(), ['abuse']);
});

test('release() when the provider throws', async () => {
  reset({ throw: true });
  const r = await post('hook-generator', { product: 'tea' });
  assert.equal(r.status, 502);
  assert.deepEqual(kinds(), ['abuse', 'reserve', 'text', 'release']);
  assert.equal(calls[3][1], 'h1');
});

test('serves the static site, redirects to a trailing slash, health answers', async () => {
  const i = await fetch(base + '/');
  assert.equal(i.status, 200);
  assert.match(await i.text(), /Free marketing tools/);
  const red = await fetch(base + '/colour-grade', { redirect: 'manual' });
  assert.equal(red.status, 301);
  assert.equal(red.headers.get('location'), '/colour-grade/');
  assert.equal((await fetch(base + '/colour-grade/')).status, 200);
  assert.equal((await fetch(base + '/assets/tool.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.equal((await fetch(base + '/nothing-here')).status, 404);
  assert.equal((await fetch(base + '/%2e%2e/%2e%2e/etc/passwd')).status !== 200, true);
  assert.deepEqual(await (await fetch(base + '/api/tools/health')).json(), { ok: true });
});

test('validateInputs fills defaults and coerces numbers', () => {
  const t = toolBySlug('tiktok-script-generator');
  const out = validateInputs(t, { product: ' tea ' });
  assert.equal(out.product, 'tea');
  assert.equal(out.seconds, '30');
});

test('with a token, an AI tool call needs it; the pages and the health check stay open', async () => {
  reset();
  const s = createServer(createApp({ providers, hooks, distDir: dist, token: 'tools-token-123' }));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${s.address().port}`;
  try {
    const body = JSON.stringify({ inputs: { product: 'A standing desk', audience: 'remote workers' } });
    assert.equal((await fetch(`${b}/api/tools/ad-headline-generator`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 401);
    assert.equal(calls.length, 0, 'nothing ran');
    assert.equal((await fetch(`${b}/api/tools/ad-headline-generator`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tools-token-123' }, body })).status, 200);
    assert.equal((await fetch(`${b}/api/tools/health`)).status, 200);
    assert.equal((await fetch(`${b}/`)).status, 200);
  } finally { s.close(); }
});
