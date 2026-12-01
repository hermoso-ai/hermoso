import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTool, normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools } from '../src/index.js';
import { createSmtpProvider } from '../src/providers/smtp.js';
import { createMemoryStore } from '../src/store.js';
import { parseMessage } from '../src/mime.js';
import { T0 } from './helpers.js';

const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));
const ID = { senderName: 'Ann Lee', company: 'Example Co', postalAddress: '1 Main St, Springfield 12345' };
const UNSUB = { baseUrl: 'https://example.com/unsubscribe', secret: 'k' };
const smtp = () => { const seen = []; const p = createSmtpProvider({ transport: { sendMail: async (o) => { seen.push(o); return { accepted: o.envelope.to, rejected: [] }; } } }); p.seen = seen; return p; };

test('getTools() needs no options, no env and no network, and every tool is well formed', () => {
  const tools = getTools();
  assert.ok(tools.length >= 6);
  for (const t of tools) {
    assert.doesNotThrow(() => normalizeTool(t));
    assert.match(t.name, /^[a-z][a-z0-9_]*$/);
    assert.equal(t.group, 'email');
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false, `${t.name} schema is closed`);
    assert.ok(t.description.length > 20);
  }
  const { tools: norm, duplicates } = normalizeTools(tools, { group: 'email' });
  assert.deepEqual(duplicates, []);
  assert.equal(new Set(norm.map((t) => t.name)).size, tools.length);
});

test('sending, enrolling, resuming and removing are gated; lookups read', () => {
  const T = byName(getTools());
  const kind = (n, args = {}) => classifyCall(T[n], args).kind;
  for (const n of ['send_email', 'enroll_email_leads', 'send_due_sequence_emails', 'email_resume_sequence', 'email_resume_mailbox']) assert.equal(kind(n), 'outward', n);
  assert.equal(kind('remove_email_suppression', { entry: 'bob@example.com' }), 'delete');
  for (const n of ['email_list_sequences', 'email_list_suppressions', 'verify_email_addresses', 'classify_email_bounce', 'email_sending_status']) assert.equal(kind(n), 'read', n);
  for (const n of ['email_save_sequence', 'email_pause_sequence', 'email_add_leads', 'email_add_suppression', 'email_stop_lead', 'email_pause_mailbox']) assert.equal(classifyCall(T[n], {}).gated, false, n);
  assert.equal(kind('verify_email_addresses', { deep: true }), 'read');
  const deepT = byName(getTools({ deep: async () => ({ settled: true, status: 'valid', reason: 'ok' }) }));
  assert.equal(classifyCall(deepT.verify_email_addresses, { emails: ['a@example.com'], deep: true }).kind, 'spend');
});

test('send_email without a connected account says what to configure', async () => {
  const T = byName(getTools());
  await assert.rejects(() => T.send_email.run({ from: 'ann@example.com', to: 'bob@example.net', subject: 'Hi', text: 'Hello' }), /No sending account is connected[\s\S]*getTools\(\{ provider \}\)/);
});

test('send_email sends once through the user\'s provider, and a suppressed address is refused', async () => {
  const p = smtp();
  const T = byName(getTools({ provider: p, from: 'ann@example.com', identity: ID, unsubscribe: UNSUB }));
  const r = await T.send_email.run({ to: 'bob@example.net', subject: 'Hello', text: 'Hi Bob', purpose: 'marketing', idempotencyKey: 'k1' });
  assert.equal(r.ok, true);
  assert.equal(p.seen.length, 1);
  assert.match(parseMessage(p.seen[0].raw).headers.get('list-unsubscribe'), /^<https:\/\/example\.com\/unsubscribe\?t=/);
  assert.match(T.send_email.summarize(r), /^Sent/);
  const again = await T.send_email.run({ to: 'bob@example.net', subject: 'Hello', text: 'Hi Bob', idempotencyKey: 'k1' });
  assert.equal(again.skipped, 'already_sent');
  assert.equal(p.seen.length, 1, 'the same idempotency key never sends twice');

  await T.email_add_suppression.run({ entries: ['@example.org'], reason: 'asked' });
  const refused = await T.send_email.run({ to: 'cat@example.org', subject: 'Hello', text: 'Hi' });
  assert.equal(refused.ok, false);
  assert.equal(refused.kind, 'suppressed');
  assert.equal(p.seen.length, 1);
  const check = await T.email_list_suppressions.run({ email: 'cat@example.org' });
  assert.equal(check.suppressed, true);
  assert.equal((await T.remove_email_suppression.run({ entry: '@example.org' })).removed, true);
  assert.match(T.email_list_suppressions.summarize(await T.email_list_suppressions.run({})), /empty/);
});

test('a sequence end to end: create, add leads, enrol, send due steps, pause', async () => {
  const p = smtp();
  const KEY = 'smtp:me@example.com';
  const T = byName(getTools({ store: createMemoryStore(), now: () => T0, identity: ID, unsubscribe: UNSUB, mailboxes: { [KEY]: { provider: p, address: 'me@example.com', name: 'Ann Lee' } } }));
  const s = await T.email_save_sequence.run({ name: 'Intro', mailbox: { provider: 'smtp', account: 'me@example.com', address: 'me@example.com' }, steps: [{ subject: 'Hi {{first_name}}', body: 'Hello {{first_name}}' }, { waitDays: 2, body: 'Following up' }] });
  assert.equal(s.ok, true, s.error);
  const id = s.sequence.id;
  assert.equal((await T.email_add_leads.run({ leads: [{ email: 'bob@example.net', first_name: 'Bob' }], listConfirmed: false })).ok, false, 'a list must be confirmed');
  assert.deepEqual((await T.email_add_leads.run({ leads: [{ email: 'bob@example.net', first_name: 'Bob' }], listConfirmed: true })).added, ['bob@example.net']);
  assert.deepEqual((await T.enroll_email_leads.run({ sequenceId: id, leads: ['bob@example.net'] })).enrolled, ['bob@example.net']);
  const run = await T.send_due_sequence_emails.run({});
  assert.equal(run.sent.length, 1);
  assert.equal(parseMessage(p.seen[0].raw).headers.get('subject'), 'Hi Bob');
  assert.match(T.send_due_sequence_emails.summarize(run), /^1 sent/);
  const listed = await T.email_list_sequences.run({});
  assert.equal(listed.sequences[0].enrolled, 1);
  assert.match(T.email_list_sequences.summarize(listed), /Intro/);
  assert.equal((await T.email_pause_sequence.run({ id })).sequence.status, 'paused');
  const st = await T.email_sending_status.run({ mailbox: KEY, to: ['cat@example.net'] });
  assert.equal(st.usage.day, 1);
  assert.equal(st.nextSend.ok, true);
});

test('verify, classify a bounce, and fold a provider webhook into the suppression list', async () => {
  const resolveMx = async (d) => { if (d === 'example.com') return [{ exchange: 'mx.example.com', priority: 10 }]; throw Object.assign(new Error('nope'), { code: 'ENOTFOUND' }); };
  const T = byName(getTools({ resolveMx, resolveHost: async () => [] }));
  const v = await T.verify_email_addresses.run({ emails: ['bob@example.com', 'info@example.com', 'x@example.test', 'not an address'] });
  assert.deepEqual(v.counts, { valid: 1, invalid: 2, risky: 1, unknown: 0 });
  assert.match(T.verify_email_addresses.summarize(v), /1 valid/);

  const full = await T.classify_email_bounce.run({ code: 552, enhanced: '5.2.2', text: 'mailbox full', providerType: 'Permanent' });
  assert.equal(full.type, 'soft');
  assert.equal(full.suppress, false);
  assert.equal((await T.classify_email_bounce.run({ text: '550 5.1.1 user unknown' })).type, 'hard');

  const r = await T.email_record_events.run({ provider: 'resend', payload: { type: 'email.bounced', created_at: new Date(T0).toISOString(), data: { email_id: 'e1', to: ['gone@example.com'], bounce: { type: 'Permanent', subType: 'General', message: '550 5.1.1 user unknown' } } } });
  assert.deepEqual(r.suppressed, ['gone@example.com']);
  assert.equal((await T.email_list_suppressions.run({ email: 'gone@example.com' })).suppressed, true);
});
