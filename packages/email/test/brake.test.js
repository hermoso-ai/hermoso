import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDripBrake, capVerdict, warmupCap, healthVerdict, dripBatchHealth, dripBatchSize, dripPick, dripDelta, dripNextDue, DRIP_DEFAULTS, pruneDay } from '../src/brake.js';
import { createMemoryStore } from '../src/store.js';

const DAY = 86_400_000, HOUR = 3_600_000, T = 1_800_000_000_000;

test('capVerdict and pruneDay: a rolling 24 hours, with the moment a slot frees', () => {
  const sends = [T - 23 * HOUR, T - 2 * HOUR, T - 25 * HOUR];
  assert.deepEqual(pruneDay(sends, T), [T - 23 * HOUR, T - 2 * HOUR]);
  assert.deepEqual(capVerdict(sends, 3, T), { ok: true, used: 2, cap: 3 });
  const v = capVerdict(sends, 2, T);
  assert.equal(v.ok, false);
  assert.equal(v.freeAt, T - 23 * HOUR + DAY);
  assert.equal(capVerdict(sends, 10, T, 1).ok, false, 'the ceiling wins over a higher cap');
});

test('mailbox daily cap: reserve until full, refuse with freeAt, release gives the slot back', async () => {
  let now = T;
  const brake = createDripBrake({ limits: { mailboxDaily: 3 }, now: () => now });
  const slots = [];
  for (let i = 0; i < 3; i++) { const r = await brake.reserve({ mailbox: 'smtp:a', to: [`p${i}@x${i}.com`] }); assert.equal(r.ok, true); slots.push(r.slot); now += 1000; }
  const full = await brake.reserve({ mailbox: 'smtp:a', to: ['q@example.net'] });
  assert.deepEqual([full.ok, full.why, full.used, full.cap], [false, 'mailbox', 3, 3]);
  assert.equal(full.freeAt, T + DAY);
  assert.equal((await brake.reserve({ mailbox: 'smtp:b', to: ['q@example.net'] })).ok, true, 'another mailbox has its own day');
  assert.equal((await brake.release(slots[0])).released, true);
  assert.equal((await brake.reserve({ mailbox: 'smtp:a', to: ['q@example.net'] })).ok, true, 'a released slot can be taken again');
  now = T + DAY + 1500;
  assert.equal((await brake.usage({ mailbox: 'smtp:a' })).day, 2, 'the day rolls: the sends older than 24 hours no longer count');
  now = T + DAY + 5000;
  assert.equal((await brake.usage({ mailbox: 'smtp:a' })).day, 0);
});

test('account cap across every mailbox', async () => {
  const brake = createDripBrake({ limits: { accountDaily: 2, mailboxDaily: 100 }, now: () => T });
  assert.equal((await brake.reserve({ mailbox: 'a', to: ['x@example.org'] })).ok, true);
  assert.equal((await brake.reserve({ mailbox: 'b', to: ['x@example.net'] })).ok, true);
  const r = await brake.reserve({ mailbox: 'c', to: ['x@example.test'] });
  assert.deepEqual([r.ok, r.why], [false, 'account']);
});

test('hourly cap and per-recipient-domain pacing (gap, hourly, daily)', async () => {
  let now = T;
  const brake = createDripBrake({ limits: { mailboxDaily: 100, mailboxHourly: 2, perDomainGapMs: 60_000, perDomainHourly: 3, perDomainDaily: 4 }, now: () => now });
  assert.equal((await brake.reserve({ mailbox: 'm', to: ['a@example.com'] })).ok, true);
  const gap = await brake.reserve({ mailbox: 'm2', to: ['b@example.com'] });
  assert.deepEqual([gap.ok, gap.why, gap.domain, gap.freeAt], [false, 'domain_gap', 'example.com', T + 60_000]);
  assert.equal((await brake.reserve({ mailbox: 'm', to: ['c@example.org'] })).ok, true, 'another domain is not paced by example.com');
  now += 61_000;
  const hr = await brake.reserve({ mailbox: 'm', to: ['d@example.com'] });
  assert.deepEqual([hr.ok, hr.why], [false, 'mailbox_hour'], 'the mailbox hourly cap (2) is reached first');
  for (const mb of ['n1', 'n2']) { now += 61_000; assert.equal((await brake.reserve({ mailbox: mb, to: [`${mb}@example.com`] })).ok, true); }
  now += 61_000;
  const dh = await brake.reserve({ mailbox: 'n3', to: ['e@example.com'] });
  assert.deepEqual([dh.ok, dh.why], [false, 'domain_hour']);
  now += HOUR;
  assert.equal((await brake.reserve({ mailbox: 'n4', to: ['f@example.com'] })).ok, true);
  now += HOUR;
  const dd = await brake.reserve({ mailbox: 'n5', to: ['g@example.com'] });
  assert.deepEqual([dd.ok, dd.why], [false, 'domain_day']);
});

test('concurrent reservations can never both take the last slot', async () => {
  const brake = createDripBrake({ store: createMemoryStore(), limits: { mailboxDaily: 5 }, now: () => T });
  const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => brake.reserve({ mailbox: 'm', to: [`p${i}@d${i}.com`] })));
  assert.equal(rs.filter((r) => r.ok).length, 5);
});

test('capFor supplies a per-mailbox cap (e.g. a warm-up) when none is passed', async () => {
  const brake = createDripBrake({ capFor: (mb) => (mb === 'new' ? 1 : 50), now: () => T });
  assert.equal((await brake.reserve({ mailbox: 'new', to: ['a@example.org'] })).ok, true);
  assert.equal((await brake.reserve({ mailbox: 'new', to: ['b@example.net'] })).why, 'mailbox');
});

test('warmupCap climbs evenly from start to full over the given days, then holds', () => {
  const ramp = { start: 10, days: 20, since: T };
  assert.deepEqual([warmupCap(50, ramp, T).cap, warmupCap(50, ramp, T).ramping], [10, true]);
  assert.equal(warmupCap(50, ramp, T + 10 * DAY).cap, 30);
  assert.equal(warmupCap(50, ramp, T + 20 * DAY).ramping, false);
  assert.equal(warmupCap(50, ramp, T + 20 * DAY).cap, 50);
  assert.equal(warmupCap(5, ramp, T).cap, 5, 'a start above the full number is the full number');
  assert.equal(warmupCap(50, null, T).cap, 50);
});

test('healthVerdict: pauses at once on auth / blocked / complaint; on bounces by rate or count; on refused sends', () => {
  const now = T, ago = (n) => now - n * HOUR;
  assert.equal(healthVerdict({ auth: [ago(1)] }, now).kind, 'auth');
  assert.equal(healthVerdict({ blocked: [ago(1)] }, now).kind, 'blocked');
  assert.equal(healthVerdict({ complaints: [ago(1)] }, now).kind, 'complaint');
  assert.equal(healthVerdict({ sends: Array(10).fill(ago(1)), bounces: [ago(1), ago(2), ago(3)] }, now).kind, 'bounces', 'three bounces under 25 sends');
  assert.equal(healthVerdict({ sends: Array(100).fill(ago(1)), bounces: [ago(1), ago(2)] }, now).pause, false, '2% is under 2.5%');
  assert.equal(healthVerdict({ sends: Array(100).fill(ago(1)), bounces: [ago(1), ago(2), ago(3)] }, now).kind, 'bounces', '3% is over 2.5%');
  assert.equal(healthVerdict({ sends: Array(9).fill(ago(1)), fails: [ago(1), ago(1)] }, now).kind, 'failures');
  assert.equal(healthVerdict({ complaints: [now - 8 * DAY] }, now).pause, false, 'outside the 7-day window');
});

test('drip batches: stop on the first bad batch; ramp only after clean days; walk the order from the start', () => {
  assert.equal(dripBatchHealth({ sent: 150, complaints: 1 }).stop, true, 'one complaint in 150 stops it');
  assert.equal(dripBatchHealth({ sent: 150, hardBounces: 1 }).stop, false, 'never one hard bounce alone');
  assert.equal(dripBatchHealth({ sent: 100, hardBounces: 3 }).stop, true);
  assert.equal(dripBatchHealth({ sent: 21, blocks: 2 }).stop, false, 'two blocks are weather');
  assert.equal(dripBatchHealth({ sent: 150, blocks: 3 }).stop, true);
  assert.equal(dripBatchHealth({ sent: 400, blocks: 3 }).stop, false, '3 in 400 is under 1%');
  assert.equal(dripBatchHealth({ sent: 50, deferred: 5 }).stop, true);
  assert.equal(dripBatchHealth({ sent: 150 }).clean, true);
  assert.equal(dripBatchSize(4, [{ final: { clean: true } }, { final: { clean: true } }, { final: { clean: true } }]), DRIP_DEFAULTS.ramp);
  assert.equal(dripBatchSize(4, [{ final: { clean: true } }, { final: { clean: false } }, { final: { clean: true } }]), DRIP_DEFAULTS.first);
  assert.deepEqual(dripPick(['a', 'b', 'c', 'd'], new Set(['a', 'c', 'd']), 2), { picked: ['a', 'c'], cursor: 3, exhausted: false });
  assert.deepEqual(dripDelta({ hard_bounce: 5, soft_bounce: 2 }, { hard_bounce: 3, soft_bounce: 4 }).hard_bounce, 2);
  assert.equal(dripDelta({ soft_bounce: 2 }, { soft_bounce: 4 }).soft_bounce, 0);
  assert.equal(dripNextDue(T, 5, T + 10 * DAY), T + 10 * DAY + DAY - 2 * HOUR, 'a resumed drip sends ONE batch, not every missed one');
});
