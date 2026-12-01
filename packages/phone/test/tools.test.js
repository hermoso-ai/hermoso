import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetHooks } from '@hermoso/core';
import { normalizeTool, normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools, createPhoneTools, phoneConfigFrom, voiceConfigFrom, memoryPhoneStore } from '../src/index.js';
import { fakeFetch, basic, TW_SID, TW_TOKEN } from './helpers/fake-fetch.js';

afterEach(() => resetHooks());
const BASE = 'https://hooks.example.com/phone/conn1';
const OURS = '+14155550123', THEM = '+14155550124';
const msgPath = `/2010-04-01/Accounts/${TW_SID}/Messages.json`;

/** A small Twilio stand-in: one number on the account, sends accepted. */
function twilioFake() {
  const sent = [];
  const f = fakeFetch((req) => {
    assert.equal(req.headers.authorization, basic(TW_SID, TW_TOKEN));
    const p = req.url.pathname;
    if (p.endsWith('/IncomingPhoneNumbers.json') && req.method === 'GET') return { json: { incoming_phone_numbers: [{ sid: `PN${'1'.repeat(32)}`, phone_number: OURS, friendly_name: 'Main line', sms_url: `${BASE}/sms`, voice_url: '', capabilities: { sms: true, mms: true, voice: true } }] } };
    if (p === msgPath && req.method === 'POST') { const id = `SM${sent.length + 1}`; sent.push({ id, form: req.form }); return { status: 201, json: { sid: id, from: req.form.get('From'), to: req.form.get('To'), body: req.form.get('Body'), status: 'queued', direction: 'outbound-api', num_segments: '1', num_media: '0' } }; }
    return { status: 404, json: { message: `unexpected ${req.method} ${p}` } };
  });
  f.sent = sent;
  return f;
}
const phoneOpts = (fetch, extra = {}) => ({ env: {}, phone: { provider: 'twilio', accountSid: TW_SID, authToken: TW_TOKEN, webhookBaseUrl: BASE, fetch, readBackDelayMs: 0 }, ...extra });
const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

test('getTools() needs no options, no env and no network, and every tool has the shared shape', () => {
  const tools = getTools();
  assert.ok(tools.length >= 15);
  for (const t of tools) {
    const n = normalizeTool(t);
    assert.equal(n.group, 'phone');
    assert.match(t.name, /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/, `${t.name} is snake_case`);
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false, `${t.name} closes its schema`);
    assert.ok(t.description.length > 20);
    for (const k of t.inputSchema.required || []) assert.ok(t.inputSchema.properties[k], `${t.name} requires a declared ${k}`);
  }
  const { tools: normalized, duplicates } = normalizeTools(tools);
  assert.deepEqual(duplicates, []);
  assert.equal(normalized.length, tools.length);
});

test('sending, calling, buying, lookups and releasing are gated; lookups of our own data are read', () => {
  const t = byName(getTools());
  const kind = (name, args = {}) => classifyCall(t[name], args).kind;
  for (const n of ['send_sms', 'place_phone_call', 'voice_place_call', 'voice_batch_calls']) assert.equal(kind(n, { to: [THEM] }), 'outward', n);
  assert.equal(kind('phone_buy_number', { phoneNumber: OURS }), 'spend');
  assert.equal(kind('phone_lookup_number', { number: THEM }), 'spend');
  assert.equal(kind('phone_release_number', { number: OURS }), 'delete');
  for (const n of ['send_sms', 'place_phone_call', 'voice_place_call', 'voice_batch_calls', 'phone_buy_number', 'phone_lookup_number', 'phone_release_number']) assert.equal(classifyCall(t[n], {}).gated, true, n);
  for (const n of ['phone_list_numbers', 'phone_search_numbers', 'phone_list_messages', 'phone_list_calls', 'phone_call_tracking_report', 'phone_get_compliance', 'phone_check_quiet_hours', 'phone_list_consent', 'phone_registration_status', 'voice_list_agents', 'voice_list_calls', 'voice_get_call']) assert.equal(kind(n), 'read', n);
  for (const n of ['phone_configure_number', 'phone_set_compliance', 'phone_set_opt_out', 'phone_record_consent', 'voice_create_agent']) assert.equal(kind(n), 'write', n);
  assert.ok(t.phone_buy_number.inputSchema.properties.confirm && t.phone_release_number.inputSchema.properties.confirm);
  assert.match(classifyCall(t.phone_buy_number, { phoneNumber: OURS }).summary, /bills it every month/);
});

test('a tool with no connection fails with what to configure', async () => {
  const t = byName(getTools({ env: {} }));
  await assert.rejects(t.send_sms.run({ to: [THEM], text: 'hi' }), (e) => e.kind === 'not_connected' && /TWILIO_ACCOUNT_SID/.test(e.message));
  await assert.rejects(t.voice_list_agents.run({}), (e) => e.kind === 'not_connected' && /VAPI_API_KEY/.test(e.message));
  const bad = byName(getTools({ env: {}, phone: { provider: 'twilio', accountSid: 'nope', authToken: 'x' } }));
  await assert.rejects(bad.phone_list_numbers.run({}), (e) => e.kind === 'not_connected' && /accountSid/.test(e.message));
});

test('connections come from options or the environment', () => {
  assert.equal(phoneConfigFrom({}, {}), null);
  assert.equal(phoneConfigFrom({}, { TWILIO_ACCOUNT_SID: TW_SID, TWILIO_AUTH_TOKEN: TW_TOKEN, PHONE_WEBHOOK_BASE_URL: BASE }).provider, 'twilio');
  assert.equal(phoneConfigFrom({}, { TWILIO_ACCOUNT_SID: TW_SID, TWILIO_AUTH_TOKEN: TW_TOKEN }).webhookBaseUrl, undefined);
  assert.deepEqual(phoneConfigFrom({}, { TELNYX_API_KEY: 'tn' }), { provider: 'telnyx', apiKey: 'tn' });
  assert.equal(voiceConfigFrom({}, {}), null);
  assert.deepEqual(voiceConfigFrom({}, { RETELL_API_KEY: 'rt' }), { provider: 'retell', apiKey: 'rt' });
  assert.equal(voiceConfigFrom({}, { VOICE_AGENT_PROVIDER: 'telnyx', TELNYX_API_KEY: 'tn' }).provider, 'telnyx');
  assert.equal(voiceConfigFrom({}, { VOICE_AGENT_PROVIDER: 'vapi' }), null);
});

test('end to end: list numbers, send a text, read the conversation back', async () => {
  const f = twilioFake();
  const t = byName(createPhoneTools(phoneOpts(f)));
  const nums = await t.phone_list_numbers.run({});
  assert.equal(nums.count, 1); assert.equal(nums.numbers[0].phoneNumber, OURS); assert.equal(nums.numbers[0].inbox, true);
  assert.match(t.phone_list_numbers.summarize(nums), /\+14155550123 \(Main line\).*texts come here/);

  const sent = await t.send_sms.run({ to: [THEM], text: 'Your order shipped.' }, {});
  assert.equal(sent.sent, 1); assert.equal(sent.from, OURS);
  assert.equal(f.sent[0].form.get('To'), THEM); assert.equal(f.sent[0].form.get('Body'), 'Your order shipped.');
  assert.match(t.send_sms.summarize(sent), /Sent 1, not sent 0/);

  const convo = await t.phone_list_messages.run({ number: OURS, with: THEM });
  assert.equal(convo.count, 1); assert.equal(convo.messages[0].text, 'Your order shipped.'); assert.equal(convo.messages[0].dir, 'out');
  assert.match(t.phone_list_messages.summarize(convo), /→ \+14155550124: Your order shipped\./);
});

test('end to end: the opt-out list skips a number, and quiet hours are checked in the recipient\'s time', async () => {
  const f = twilioFake();
  const t = byName(createPhoneTools(phoneOpts(f, { store: memoryPhoneStore() })));
  await t.phone_set_compliance.run({ optOutList: true, quietHours: true, quietStart: 9, quietEnd: 17 });
  await t.phone_set_opt_out.run({ phone: THEM, optedOut: true });
  const r = await t.send_sms.run({ to: [THEM], text: 'Sale ends tonight.' });
  assert.equal(r.sent, 0); assert.equal(r.results[0].reason, 'opted_out'); assert.equal(f.sent.length, 0);
  const listed = await t.phone_list_consent.run({ optedOutOnly: true });
  assert.equal(listed.rows[0].phone, THEM);

  const inside = await t.phone_check_quiet_hours.run({ to: THEM, at: '2026-06-01T20:00:00Z' });
  assert.equal(inside.insideSendingHours, true); assert.equal(inside.zone, 'America/Los_Angeles'); assert.deepEqual(inside.sendingHours, { start: 9, end: 17 });
  assert.equal(inside.optedOut, true); assert.equal(inside.quietHoursSwitch, true);
  const outside = await t.phone_check_quiet_hours.run({ to: '+442071234567', at: '2026-06-01T20:00:00Z' });
  assert.equal(outside.insideSendingHours, false); assert.ok(outside.nextAllowedAt);
  assert.match(t.phone_check_quiet_hours.summarize(outside), /outside sending hours 9:00–17:00/);
});

test('phone_check_quiet_hours works with no connection, on the default sending hours', async () => {
  const t = byName(getTools({ env: {} }));
  const r = await t.phone_check_quiet_hours.run({ to: THEM, at: '2026-06-01T06:00:00Z' });
  assert.equal(r.insideSendingHours, false); assert.deepEqual(r.sendingHours, { start: 8, end: 20 }); assert.equal(r.optedOut, null);
  await assert.rejects(t.phone_check_quiet_hours.run({ to: 'not a number' }), /not a phone number/);
});

test('phone_buy_number is a dry run without approval and buys with it', async () => {
  const f = fakeFetch((req) => {
    if (req.url.pathname.endsWith('/IncomingPhoneNumbers.json') && req.method === 'POST') return { status: 201, json: { sid: `PN${'2'.repeat(32)}`, phone_number: req.form.get('PhoneNumber'), sms_url: req.form.get('SmsUrl') || '', voice_url: req.form.get('VoiceUrl') || '' } };
    return { status: 404, json: { message: 'unexpected' } };
  });
  const t = byName(createPhoneTools(phoneOpts(f)));
  const dry = await t.phone_buy_number.run({ phoneNumber: '+14155550177' });
  assert.equal(dry.dryRun, true); assert.equal(f.calls.length, 0);
  const done = await t.phone_buy_number.run({ phoneNumber: '+14155550177', confirm: true });
  assert.equal(done.ok, true); assert.equal(f.calls[0].form.get('SmsUrl'), `${BASE}/sms`);
});

test('end to end: voice agents on a stubbed platform', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.headers.authorization, 'Bearer vapi_key');
    if (req.url.pathname === '/assistant' && req.method === 'GET') return { json: [{ id: 'as1', name: 'Front desk', model: { provider: 'p', model: 'm', messages: [{ role: 'system', content: 'Answer calls.' }] } }] };
    if (req.url.pathname === '/call' && req.method === 'POST') { assert.equal(req.json.customer.number, THEM); assert.equal(req.json.assistantId, 'as1'); return { status: 201, json: { id: 'call1', status: 'queued' } }; }
    return { status: 404, json: { message: 'unexpected' } };
  });
  const t = byName(getTools({ env: {}, voice: { provider: 'vapi', apiKey: 'vapi_key', fetch: f } }));
  const agents = await t.voice_list_agents.run({});
  assert.equal(agents.count, 1); assert.match(t.voice_list_agents.summarize(agents), /Front desk \(as1\)/);
  const call = await t.voice_place_call.run({ agentId: 'as1', to: '(415) 555-0124', numberId: 'pn1' });
  assert.deepEqual(call, { callId: 'call1', status: 'queued' });
});
