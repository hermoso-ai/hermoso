import test from 'node:test';
import assert from 'node:assert/strict';
import { setHooks } from '@hermoso/core';
import {
  normContactRow, upsertContacts, findContact, mergeContacts, findDuplicates, setConsent, reachable, recordInbound,
  messageTarget, sendablePlatforms, listContacts, identityKeys, createContactBook, windowOpen, removeContacts,
} from '../../src/crm/index.js';
import { memoryStore } from '../../src/crm/store.js';
import { captureAudit } from './fake-fetch.js';

const T0 = Date.UTC(2026, 10, 1);
let n = 0; const rand = () => `r${++n}`;

test('a row needs an identity, and bad values are refused in words', () => {
  assert.equal(normContactRow({ name: 'Ann' }).ok, false);
  const bad = normContactRow({ email: 'not-an-email' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /not an email address/);
  const r = normContactRow({ Email: ' Ann@Example.COM ', 'First Name': 'Ann', phone: '(415) 555-0123', instagram: '@Ann.Lee', plan: 'Gold', tags: 'vip, vip, new' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.row.emails, ['ann@example.com']);
  assert.deepEqual(r.row.phones, ['+14155550123']);
  assert.deepEqual(r.row.channels, [{ platform: 'instagram', handle: 'ann.lee' }]);
  assert.equal(r.row.fields.plan, 'Gold');
  assert.deepEqual(r.row.tags, ['vip', 'new']);
});

test('upsert dedupes by email and by phone, and a bridging row merges two contacts into the oldest', () => {
  let s = upsertContacts({}, [{ email: 'a@example.org', name: 'A' }], { now: T0, rand }).state;
  const r1 = upsertContacts(s, [{ email: 'A@EXAMPLE.ORG', company: 'Acme' }], { now: T0 + 1, rand });
  assert.equal(r1.created.length, 0);
  assert.equal(r1.updated.length, 1);
  s = r1.state;
  s = upsertContacts(s, [{ phone: '+44 7911 123456', name: 'B' }], { now: T0 + 2, rand }).state;
  assert.equal(Object.keys(s.contacts).length, 2);
  const bridge = upsertContacts(s, [{ email: 'a@example.org', phone: '+447911123456' }], { now: T0 + 3, rand });
  assert.equal(Object.keys(bridge.state.contacts).length, 1);
  assert.equal(bridge.merged.length, 1);
  const c = Object.values(bridge.state.contacts)[0];
  assert.deepEqual(c.emails, ['a@example.org']);
  assert.deepEqual(c.phones, ['+447911123456']);
  assert.equal(c.company, 'Acme');
  assert.equal(c.createdAt, T0);
  assert.equal(bridge.merged[0].into, c.id);
});

test('an import never re-subscribes someone who opted out of everything', () => {
  let s = upsertContacts({}, [{ email: 'a@example.org', subscribed: false }], { now: T0, rand }).state;
  s = upsertContacts(s, [{ email: 'a@example.org', name: 'Again' }], { now: T0 + 10, rand }).state;
  assert.equal(Object.values(s.contacts)[0].subscribed, false);
  s = upsertContacts(s, [{ email: 'a@example.org', subscribed: true }], { now: T0 + 20, rand }).state;
  assert.equal(Object.values(s.contacts)[0].subscribed, true);
});

test('find by email, phone, platform id and @handle; explicit merge and duplicate detection', () => {
  const s = upsertContacts({}, [
    { email: 'a@example.org', name: 'Ann Lee', company: 'Acme' },
    { channels: [{ platform: 'telegram', id: '777' }], name: 'Ann Lee', company: 'Acme' },
    { instagram: 'bob.k' },
  ], { now: T0, rand }).state;
  assert.equal(findContact(s, 'A@example.org').emails[0], 'a@example.org');
  assert.ok(findContact(s, 'telegram:777'));
  assert.ok(findContact(s, '@bob.k'));
  assert.equal(findContact(s, 'nobody@example.org'), null);
  const d = findDuplicates(s);
  assert.equal(d.exact.length, 0);
  assert.equal(d.possible.length, 1);
  assert.equal(d.possible[0].ids.length, 2);
  const m = mergeContacts(s, ['a@example.org', 'telegram:777'], T0 + 5);
  assert.equal(m.ok, true);
  const merged = m.state.contacts[m.into];
  assert.deepEqual(identityKeys(merged).sort(), ['email:a@example.org', 'telegram:777']);
  assert.equal(mergeContacts(s, ['a@example.org']).ok, false);
  assert.equal(mergeContacts(s, ['a@example.org', 'ghost@example.org']).status, 404);
});

test('a STOP on one channel blocks that channel only; opting out of all blocks everything', () => {
  const s0 = upsertContacts({}, [{ email: 'a@example.org', phone: '+14155550123' }], { now: T0, rand }).state;
  const r = recordInbound(s0, { platform: 'sms', phone: '+14155550123', text: 'Stop' }, T0 + 1);
  assert.equal(r.opt, 'stop');
  const c = r.state.contacts[r.contactId];
  assert.equal(reachable(c, 'sms').ok, false);
  assert.equal(reachable(c, 'email').ok, true);
  assert.deepEqual(sendablePlatforms(c), ['email', 'whatsapp']);
  assert.match(messageTarget(c, 'rcs').why, /opted out/);
  const all = setConsent(c, 'all', 'opted_out', { now: T0 + 2 }).contact;
  assert.equal(reachable(all, 'email').ok, false);
  assert.equal(recordInbound(s0, { platform: 'sms', phone: '+14155550123', text: 'please stop texting me' }, T0).opt, null);
});

test('message targets explain why a person cannot be reached on a channel', () => {
  const s = upsertContacts({}, [{ email: 'a@example.org', instagram: 'ann' }], { now: T0, rand }).state;
  const c = Object.values(s.contacts)[0];
  const ig = messageTarget(c, 'instagram');
  assert.equal(ig.ok, false);
  assert.match(ig.why, /only people who have written to it there/);
  const r = recordInbound(s, { platform: 'instagram', id: 'IGSID1', handle: 'ann', text: 'hi' }, T0 + 1000);
  const c2 = r.state.contacts[r.contactId];
  const t = messageTarget(c2, 'instagram');
  assert.equal(t.ok, true);
  assert.equal(t.to, 'IGSID1');
  assert.equal(windowOpen(t.lastInboundAt, T0 + 2000), true);
  assert.equal(windowOpen(t.lastInboundAt, T0 + 1000 + 25 * 3600_000), false);
});

test('list filters and counts; remove reports what it could not find', () => {
  const s = upsertContacts({}, [
    { email: 'a@example.org', tags: 'vip', source: 'import' },
    { email: 'b@example.org', subscribed: false },
    { phone: '+14155550000' },
  ], { now: T0, rand }).state;
  const l = listContacts(s, { tag: 'VIP' });
  assert.equal(l.matched, 1);
  assert.equal(l.counts.total, 3);
  assert.equal(l.counts.unsubscribed, 1);
  assert.equal(listContacts(s, { platform: 'sms' }).matched, 1);
  assert.equal(listContacts(s, { subscribed: false }).matched, 1);
  const rm = removeContacts(s, ['a@example.org', 'zz@example.org']);
  assert.equal(rm.removed.length, 1);
  assert.deepEqual(rm.notFound, ['zz@example.org']);
});

test('the contact book enforces typed fields, persists to the store and audits every write', async () => {
  const events = captureAudit(setHooks);
  const store = memoryStore();
  const book = createContactBook({ store, workspace: 'w1', now: () => T0, rand });
  await book.defineField({ name: 'Plan', type: 'select', options: ['Gold', 'Silver'] });
  await book.defineField({ name: 'Seats', type: 'number' });
  const r = await book.upsert([{ email: 'a@example.org', plan: 'gold', seats: '1,200' }, { email: 'b@example.org', plan: 'Bronze' }]);
  assert.equal(r.created.length, 1);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].why, /fields\.plan/);
  const a = await book.get('a@example.org');
  assert.deepEqual(a.fields, { plan: 'Gold', seats: '1200' });
  assert.equal((await book.list({ customFields: { seats: 1200 } })).matched, 1);
  await assert.rejects(book.list({ customFields: { seats: 'many' } }), /not a number/);
  const fields = await book.fields();
  assert.equal(fields.find((f) => f.slug === 'plan').contactsWithValue, 1);
  const again = createContactBook({ store, workspace: 'w1' });
  assert.equal((await again.list()).total, 1);
  assert.equal((await createContactBook({ store, workspace: 'w2' }).list()).total, 0);
  await book.setConsent('a@example.org', 'email', 'opted_out');
  assert.equal((await book.get('a@example.org')).consent.email.state, 'opted_out');
  await assert.rejects(book.setConsent('ghost@example.org', 'email', 'opted_out'), (e) => e.status === 404);
  assert.ok(events.some((e) => e.type === 'crm.contacts.upsert' && e.created === 1 && e.skipped === 1));
  assert.ok(events.some((e) => e.type === 'crm.fields.create'));
  assert.ok(events.some((e) => e.type === 'crm.contacts.consent'));
});

test('concurrent upserts through one book never lose a write', async () => {
  const book = createContactBook({ store: memoryStore() });
  await Promise.all(Array.from({ length: 20 }, (_, i) => book.upsert([{ email: `p${i}@example.com` }])));
  assert.equal((await book.list({ limit: 200 })).total, 20);
});
