import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { providers, configureProviders, registerProvider, listProviders } from '../src/providers/index.mjs';
import { ADAPTERS, describeAdapters } from '../src/providers/adapters/index.mjs';
import { mockFetch, testOpts } from '../src/providers/adapters/_mock-http.mjs';
import { sizeFor, pickRatio, aspectsOf, firstUrl } from '../src/providers/adapters/_kit.mjs';

const DIR = new URL('../src/providers/adapters/', import.meta.url);
afterEach(() => configureProviders({ reset: true }));

test('every adapter file is registered, in id order, and each one has its own test file', () => {
  const files = readdirSync(DIR).filter((f) => /^[a-z0-9][a-z0-9-]*\.mjs$/.test(f) && f !== 'index.mjs' && !f.endsWith('.test.mjs'));
  assert.ok(files.length >= 15, `expected the vendor adapters, found ${files.length}`);
  assert.deepEqual(ADAPTERS.map((a) => `${a.id}.mjs`), [...files].sort());
  assert.deepEqual(ADAPTERS.map((a) => a.id), [...ADAPTERS.map((a) => a.id)].sort());
  for (const a of ADAPTERS) {
    assert.ok(readdirSync(DIR).includes(`${a.id}.test.mjs`), `${a.id} has no test file`);
    assert.ok(listProviders().includes(a.id), `${a.id} is not in the registry`);
    assert.match(a.docs, /^https:\/\//, `${a.id} links its public docs`);
    assert.ok(a.keyEnv.length, `${a.id} names the env var for its key`);
    assert.ok(a.kinds.length, `${a.id} serves at least one kind`);
  }
  assert.equal(JSON.stringify(describeAdapters()).includes('function'), false);
});

test('adapters are described equally: no field ranks one above another', () => {
  const keys = new Set(describeAdapters().flatMap((d) => Object.keys(d)));
  assert.deepEqual([...keys].sort(), ['anyModel', 'docs', 'id', 'keyEnv', 'kinds', 'label', 'models'].sort());
  const text = JSON.stringify(describeAdapters()).toLowerCase();
  for (const w of ['default', 'recommended', 'preferred', 'primary', 'cheaper', 'fallback']) assert.ok(!text.includes(w), `"${w}" in an adapter description`);
});

test('no key: a clear not_configured error that names the env var and suggests the hosted adapter', async () => {
  for (const a of ADAPTERS) {
    const p = a.create({ env: {}, fetch: async () => { throw new Error('no call expected'); }, pollMs: 0 });
    const kind = a.kinds[0];
    const model = a.models[kind][0]?.id || 'some/model';
    const method = kind === 'voice' ? 'speak' : 'generate';
    await assert.rejects(p[kind][method]({ prompt: 'x', text: 'x', voice: a.models.voice?.length ? undefined : 'v', model, refImage: undefined }), (e) => {
      assert.equal(e.code, 'not_configured', `${a.id}: ${e.message}`);
      assert.match(e.message, /hosted Hermoso adapter/);
      assert.ok(a.keyEnv.some((k) => e.message.includes(k)), `${a.id} names its env var`);
      return true;
    });
  }
});

test('unknown model: a clear unknown_model error that lists the vendor catalog and suggests the hosted adapter', async () => {
  for (const a of ADAPTERS) {
    for (const kind of a.kinds) {
      if (a.anyModel[kind]) continue;
      const p = a.create(testOpts(async () => { throw new Error('no call expected'); }));
      const method = kind === 'voice' ? 'speak' : 'generate';
      await assert.rejects(p[kind][method]({ prompt: 'x', text: 'x', voice: 'v', model: 'no-such-model-xyz' }), (e) => {
        assert.equal(e.code, 'unknown_model', `${a.id} ${kind}: ${e.message}`);
        assert.match(e.message, /hosted Hermoso adapter/);
        assert.match(e.message, /public catalog/);
        return true;
      });
    }
  }
});

test('a user can map their own id to a vendor model name, or pass the vendor name itself', async () => {
  const a = ADAPTERS.find((x) => !x.anyModel.image && x.models.image?.length);
  const row = a.models.image[0];
  const p = a.create(testOpts(async () => { throw new Error('stop'); }, { models: { 'my-alias': row.name } }));
  await assert.rejects(p.image.generate({ prompt: 'x', model: 'my-alias' }), (e) => e.code !== 'unknown_model');
  await assert.rejects(p.image.generate({ prompt: 'x', model: row.name }), (e) => e.code !== 'unknown_model');
});

test('configureProviders picks an adapter per model, ahead of the per-kind choice; env HERMOSO_MODEL_PROVIDERS too', async () => {
  const seen = [];
  const fake = (id) => () => ({ id, image: { generate: async (r) => { seen.push([id, r.model]); return { kind: 'image', url: 'https://x.example.com/a.png', provider: id }; } } });
  registerProvider('fake-a', fake('fake-a'));
  registerProvider('fake-b', fake('fake-b'));
  configureProviders({ image: 'fake-a', models: { 'model-z': 'fake-b' } });
  await providers.image.generate({ prompt: 'p', model: 'model-y' });
  await providers.image.generate({ prompt: 'p', model: 'model-z' });
  assert.deepEqual(seen, [['fake-a', 'model-y'], ['fake-b', 'model-z']]);
  process.env.HERMOSO_MODEL_PROVIDERS = 'model-q=fake-b, model-r = fake-a';
  try {
    await providers.image.generate({ prompt: 'p', model: 'model-q' });
    assert.deepEqual(seen.at(-1), ['fake-b', 'model-q']);
  } finally { delete process.env.HERMOSO_MODEL_PROVIDERS; }
});

test('a per-model request is checked against that model before any call', async () => {
  const a = ADAPTERS.find((x) => x.models.video?.some((m) => m.id));
  const { fetch, calls } = mockFetch([]);
  const p = a.create(testOpts(fetch));
  const row = p.video.capabilities.models.find((m) => m.durations?.length && m.t2v !== false && !m.i2vOnly && !m.editOnly);
  await assert.rejects(p.video.generate({ prompt: 'x', model: row.id, durationSeconds: 999 }), (e) => e.code === 'unsupported' && e.param === 'durationSeconds');
  assert.equal(calls.length, 0);
});

test('kit helpers: sizes, ratio picks and loose result URLs', () => {
  assert.deepEqual(sizeFor('16:9', 1024 * 1024, 16), { width: 1360, height: 768 });
  assert.equal(pickRatio('9:16', ['1280:720', '720:1280', '1080:1920']), '720:1280');
  assert.equal(pickRatio('16:9', ['16:9', '1:1']), '16:9');
  assert.equal(pickRatio('21:9', ['1280:720']), null);
  assert.deepEqual(aspectsOf(['1280:720', '720:1280', '960:960']), ['1:1', '9:16', '16:9']);
  assert.equal(firstUrl({ data: [{ url: 'https://a.example.com/x.png' }] }), 'https://a.example.com/x.png');
  assert.equal(firstUrl({ video: { url: 'https://a.example.com/v.mp4' } }), 'https://a.example.com/v.mp4');
  assert.equal(firstUrl({ output: ['https://a.example.com/o.mp4'] }), 'https://a.example.com/o.mp4');
});

for (const f of readdirSync(DIR).filter((x) => x.endsWith('.test.mjs')).sort()) await import(new URL(f, DIR));
