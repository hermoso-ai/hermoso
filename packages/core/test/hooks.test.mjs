import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hooks, setHooks, resetHooks } from '../src/index.mjs';

test('defaults are no-ops that allow everything', async () => {
  resetHooks();
  assert.deepEqual(await hooks.billing.reserve({ op: 'image.generate', units: 1 }), { ok: true, holdId: null });
  assert.equal(await hooks.billing.settle(null, { units: 1 }), undefined);
  assert.equal(await hooks.billing.release(null), undefined);
  assert.deepEqual(await hooks.abuse.check({ event: 'signup' }), { allow: true });
  assert.equal(await hooks.audit.record({ type: 'x' }), undefined);
});

test('setHooks injects a partial implementation, and a reference taken earlier sees it', async () => {
  resetHooks();
  const early = hooks.billing;
  const seen = [];
  setHooks({ billing: { reserve: async (r) => { seen.push(r.op); return { ok: false, holdId: null, reason: 'limit' }; } }, audit: { record: async (e) => seen.push(e.type) } });
  assert.deepEqual(await early.reserve({ op: 'video.generate' }), { ok: false, holdId: null, reason: 'limit' });
  await hooks.audit.record({ type: 'post.published' });
  assert.deepEqual(seen, ['video.generate', 'post.published']);
  assert.deepEqual(await hooks.abuse.check({}), { allow: true }, 'untouched hooks keep their default');
  resetHooks();
  assert.deepEqual(await hooks.billing.reserve({}), { ok: true, holdId: null });
});

test('setHooks refuses unknown names and non-functions', () => {
  assert.throws(() => setHooks({ billing: { charge: () => {} } }), /unknown hook billing\.charge/);
  assert.throws(() => setHooks({ abuse: { check: 'yes' } }), /must be a function/);
  resetHooks();
});
