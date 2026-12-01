import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normHandle, normEmail, addOptOut, removeOptOut, isOptedOut, filterOptedOut, optOutRows, createOptOutList, emptyOptOut } from '../src/optout.js';

test('handles and emails normalise; impossible values become empty', () => {
  assert.equal(normHandle('@Maple.Bakes'), 'maple.bakes');
  assert.equal(normHandle('https://www.tiktok.com/@maple.bakes?lang=en'), 'maple.bakes');
  assert.equal(normHandle('https://instagram.com/maple_bakes/'), 'maple_bakes');
  assert.equal(normHandle('not a handle!'), '');
  assert.equal(normEmail('Mailto:Hi@Example.com'), 'hi@example.com');
  assert.equal(normEmail('nope'), '');
});

test('a handle opts out on every platform unless a platform is given', () => {
  let { list } = addOptOut(emptyOptOut(), { handle: '@river.runs' });
  assert.ok(isOptedOut(list, { platform: 'tiktok', handle: 'River.Runs' }));
  assert.ok(isOptedOut(list, { platform: 'youtube', handle: 'river.runs' }));
  ({ list } = addOptOut(emptyOptOut(), { handle: 'river.runs', platform: 'instagram' }));
  assert.ok(isOptedOut(list, { platform: 'instagram', handle: 'river.runs' }));
  assert.ok(!isOptedOut(list, { platform: 'tiktok', handle: 'river.runs' }));
});

test('an all-platform entry stays all-platform when a platform entry is added later', () => {
  let { list } = addOptOut(emptyOptOut(), { handle: 'a.creator' });
  ({ list } = addOptOut(list, { handle: 'a.creator', platform: 'tiktok' }));
  assert.deepEqual(list.handles['a.creator'].platforms, []);
});

test('an email opts out wherever it appears, including on a campaign participant\'s accounts', () => {
  const { list } = addOptOut(emptyOptOut(), { email: 'Sun@Example.org' });
  assert.ok(isOptedOut(list, { platform: 'tiktok', handle: 'anyone', email: 'sun@example.org' }));
  const { list: l2 } = addOptOut(emptyOptOut(), { handle: 'sunny.side', platform: 'youtube' });
  assert.ok(isOptedOut(l2, { email: 'x@y.z', accounts: [{ platform: 'tiktok', handle: 'other' }, { platform: 'youtube', handle: 'sunny.side' }] }));
});

test('no fuzzy matching: a near miss is not a match', () => {
  const { list } = addOptOut(emptyOptOut(), { handle: 'maplebakes' });
  assert.ok(!isOptedOut(list, { platform: 'tiktok', handle: 'maple.bakes' }));
});

test('bad requests throw; remove undoes; rows list newest first', () => {
  assert.throws(() => addOptOut(emptyOptOut(), {}), /handle/);
  assert.throws(() => addOptOut(emptyOptOut(), { email: 'bad' }), /email/);
  assert.throws(() => addOptOut(emptyOptOut(), { handle: 'ok', platform: 'myspace' }), /platform/);
  let { list } = addOptOut(emptyOptOut(), { handle: 'one' }, 1);
  ({ list } = addOptOut(list, { email: 'two@example.com' }, 2));
  assert.deepEqual(optOutRows(list).map((r) => r.value), ['two@example.com', '@one']);
  const r = removeOptOut(list, { handle: 'one' });
  assert.deepEqual(r.removed, ['@one']);
  assert.ok(!isOptedOut(r.list, { platform: 'tiktok', handle: 'one' }));
});

test('filterOptedOut keeps order and counts what it dropped', () => {
  const { list } = addOptOut(emptyOptOut(), { handle: 'b' });
  const rows = [{ platform: 'tiktok', handle: 'a' }, { platform: 'tiktok', handle: 'b' }, { platform: 'tiktok', handle: 'c' }];
  const r = filterOptedOut(list, rows);
  assert.deepEqual(r.kept.map((x) => x.handle), ['a', 'c']);
  assert.equal(r.removed, 1);
});

test('the durable list is fail-closed: an unreadable store refuses', async () => {
  const ok = createOptOutList();
  await ok.add({ handle: 'quiet.one' });
  assert.equal(await ok.has({ platform: 'tiktok', handle: 'quiet.one' }), true);
  const broken = createOptOutList({ store: { async get() { throw new Error('disk gone'); }, async set() {} } });
  await assert.rejects(() => broken.read(), (e) => e.code === 'optout_unreadable');
});
