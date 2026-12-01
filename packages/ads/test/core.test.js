import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toMinor, toMicros, fromMicros, checkAmount } from '../src/money.js';
import { checkLength, gateStatus, gateBudget, gateDelete, assertBornPaused, normalizeStatus } from '../src/safety.js';
import { buildUrl, RequestContext } from '../src/http.js';
import { definePlatform } from '../src/platform.js';
import { memoryCredentialStore, envCredentialStore, layeredCredentialStore } from '../src/credentials.js';
import { createAds, PLATFORMS, OPS } from '../src/index.js';
import { mockFetch } from './helpers.js';

test('money converts exactly and refuses junk', () => {
  assert.equal(toMinor(25.5), 2550);
  assert.equal(toMinor('19.99'), 1999);
  assert.equal(toMicros(0.01), 10000);
  assert.equal(fromMicros(25500000), 25.5);
  assert.throws(() => checkAmount(-1), /greater than zero/);
  assert.throws(() => checkAmount('abc'), /must be a number/);
  assert.throws(() => checkAmount(0), /greater than zero/);
});

test('refuse never truncate: counts characters, names field and limit', () => {
  assert.equal(checkLength('headline', 'short', 34), 'short');
  assert.equal(checkLength('headline', '😀'.repeat(34), 34).length, 68);
  try { checkLength('headline', 'x'.repeat(35), 34); assert.fail('should throw'); } catch (e) {
    assert.equal(e.kind, 'validation'); assert.equal(e.field, 'headline'); assert.equal(e.max, 34); assert.equal(e.length, 35);
  }
});

test('status gate: activation needs confirm, pausing never does', () => {
  assert.equal(gateStatus({ status: 'paused' }), 'PAUSED');
  assert.throws(() => gateStatus({ status: 'ACTIVE' }), (e) => e.kind === 'confirm_required');
  assert.equal(gateStatus({ status: 'enable', confirm: true }), 'ACTIVE');
  assert.throws(() => normalizeStatus('maybe'), (e) => e.kind === 'validation');
});

test('budget gate: raise needs confirm, lowering is free', () => {
  gateBudget({ amount: 10 }, 20);
  assert.throws(() => gateBudget({ amount: 30 }, 20), (e) => e.kind === 'confirm_required');
  assert.throws(() => gateBudget({ amount: 5 }, null), (e) => e.kind === 'confirm_required');
  gateBudget({ amount: 30, confirm: true }, 20);
});

test('delete gate: confirm always; heavy targets need name and child count echoed', () => {
  assert.throws(() => gateDelete({}), (e) => e.kind === 'confirm_required');
  gateDelete({ confirm: true }, { what: 'campaign', name: 'Empty', children: [{ label: 'ads', count: 0 }] });
  const radius = { what: 'campaign', name: 'Spring', children: [{ label: 'ad sets', count: 2 }, { label: 'ads', count: 3 }] };
  assert.throws(() => gateDelete({ confirm: true }, radius), (e) => /2 ad sets, 3 ads/.test(e.message) && /confirmChildren: 5/.test(e.message));
  assert.throws(() => gateDelete({ confirm: true, confirmName: 'spring', confirmChildren: 5 }, radius), (e) => e.kind === 'confirm_required');
  gateDelete({ confirm: true, confirmName: 'Spring', confirmChildren: 5 }, radius);
  assert.throws(() => gateDelete({ confirm: true }, { name: 'Live', live: true }), (e) => /it is live/.test(e.message));
});

test('born paused: asking to create live is refused, not changed', () => {
  assertBornPaused({});
  assertBornPaused({ status: 'PAUSED' });
  assert.throws(() => assertBornPaused({ status: 'ACTIVE' }, 'campaign'), (e) => e.kind === 'refused');
});

test('buildUrl encodes objects as JSON and skips nulls', () => {
  const u = new URL(buildUrl('https://x.test/v1/', '/a/b', { f: ['x', 'y'], n: null, s: 'k' }));
  assert.equal(u.pathname, '/v1/a/b');
  assert.equal(u.searchParams.get('f'), '["x","y"]');
  assert.equal(u.searchParams.has('n'), false);
});

test('request context: not connected, 401 refresh-and-retry, persisted tokens', async () => {
  const p = definePlatform({
    id: 'demo', label: 'Demo', baseUrl: 'https://api.demo.test',
    credentials: [{ name: 'accessToken', required: true }],
    authHeaders: (c) => ({ authorization: `Bearer ${c.accessToken}` }),
    refresh: async () => ({ accessToken: 'fresh' }),
    ops: {},
  });
  const fetch = mockFetch([
    { match: '/thing', status: 401, json: { error: 'expired' } },
    { match: '/thing', json: { ok: 1 } },
  ]);
  const empty = new RequestContext({ platform: p, op: 'x', account: 'a', store: memoryCredentialStore(), fetch });
  await assert.rejects(empty.request({ path: '/thing' }), (e) => e.kind === 'not_connected');

  const store = memoryCredentialStore();
  await store.set('a', 'demo', { accessToken: 'old', refreshToken: 'r' });
  const ctx = new RequestContext({ platform: p, op: 'x', account: 'a', store, fetch });
  assert.deepEqual(await ctx.request({ path: '/thing' }), { ok: 1 });
  assert.equal(fetch.calls[1].headers.authorization, 'Bearer fresh');
  assert.equal((await store.get('a', 'demo')).accessToken, 'fresh');
});

test('env and layered credential stores', async () => {
  const env = envCredentialStore([{ provider: 'p', credentials: [{ name: 'accessToken', env: 'P_TOKEN' }] }], { P_TOKEN: 't' });
  assert.deepEqual(await env.get('default', 'p'), { accessToken: 't' });
  assert.equal(await env.get('default', 'q'), null);
  const mem = memoryCredentialStore({ q: { accessToken: 'm' } });
  const layered = layeredCredentialStore(env, mem);
  assert.equal((await layered.get('default', 'q')).accessToken, 'm');
});

test('registry: 16 platforms, every op name is in the shared vocabulary', () => {
  assert.equal(Object.keys(PLATFORMS).length, 16);
  for (const p of Object.values(PLATFORMS)) {
    for (const op of Object.keys(p.ops)) assert.ok(OPS[op], `${p.id}.${op}`);
    assert.ok(p.label && p.provider && p.setup, `${p.id} metadata`);
    assert.ok(p.ops.listCampaigns, `${p.id} lists campaigns`);
  }
});

test('createAds: unsupported op, unknown platform, abuse hook refusal, audit on writes', async () => {
  const audit = [];
  const ads = createAds({
    credentials: memoryCredentialStore(), fetch: mockFetch([]),
    hooks: { abuse: { check: async () => ({ allow: false, reason: 'blocked by policy' }) }, audit: { record: async (e) => audit.push(e) } },
  });
  await assert.rejects(ads.run('nope', 'listCampaigns'), (e) => e.kind === 'validation');
  await assert.rejects(ads.run('meta', 'createCampaign', { accountId: '1', name: 'x', objective: 'OUTCOME_TRAFFIC' }), (e) => e.kind === 'refused' && /policy/.test(e.message));
  await assert.rejects(ads.run('taboola_ads', 'createCampaign', {}), (e) => e.kind === 'unsupported');
  assert.equal(audit.length, 0);
  const d = ads.describe('meta')[0];
  assert.ok(d.ops.listCampaigns.params.accountId.required);
});

test('bring-your-own-app doc is generated from the code and up to date', async () => {
  const { readFileSync } = await import('node:fs');
  const { render } = await import('../scripts/gen-docs.js');
  const doc = readFileSync(new URL('../docs/bring-your-own-app.md', import.meta.url), 'utf8');
  assert.equal(doc, render(), 'run: node scripts/gen-docs.js');
  for (const p of Object.values(PLATFORMS)) for (const f of p.credentials) if (f.env) assert.ok(doc.includes(f.env), f.env);
});

test('every platform states how it connects on hosted Hermoso, and the doc makes no blanket claim', async () => {
  const { render } = await import('../scripts/gen-docs.js');
  const doc = render();
  for (const p of Object.values(PLATFORMS)) {
    assert.ok(['app', 'own'].includes(p.setup.hosted?.connect), `${p.id}: setup.hosted.connect`);
    assert.ok(p.setup.hosted.note && p.setup.hosted.note.length > 10, `${p.id}: setup.hosted.note`);
    assert.ok(doc.includes(p.setup.hosted.note), `${p.id}: note rendered`);
  }
  assert.doesNotMatch(doc, /already holds these approvals/);
  for (const p of Object.values(PLATFORMS)) {
    assert.doesNotMatch(p.setup.hosted.note, /\b(approved|App Review|Standard (access|tier)|publisher-verified|passed)\b/i, `${p.id}: a hosted note states no approval status`);
  }
});
