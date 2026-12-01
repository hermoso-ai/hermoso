import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { setHooks, resetHooks } from '@hermoso/core';
import { createPhoneClient, PhoneError, twilioSignature, memoryPhoneStore } from '../src/index.js';
import { fakeFetch, basic, TW_SID, TW_TOKEN } from './helpers/fake-fetch.js';

afterEach(() => resetHooks());
const BASE = 'https://hooks.example.com/phone/conn1';
const OURS = '+14155550123', THEM = '+14155550124', ME = '+14155550199';
const msgPath = `/2010-04-01/Accounts/${TW_SID}/Messages.json`;

/** A small Twilio stand-in: one number on the account, messages and calls readable back. */
function twilioFake({ inbound = {}, calls = {} } = {}) {
  const sent = [];
  const f = fakeFetch((req) => {
    assert.equal(req.headers.authorization, basic(TW_SID, TW_TOKEN));
    const p = req.url.pathname;
    if (/\/IncomingPhoneNumbers\/PN\w+\.json$/.test(p) && req.method === 'POST') { f.updates = (f.updates || []).concat([req.form]); return { json: { sid: `PN${'1'.repeat(32)}`, phone_number: OURS, sms_url: `${BASE}/sms`, voice_url: req.form.get('VoiceUrl') || '' } }; }
    if (p.endsWith('/IncomingPhoneNumbers.json') && req.method === 'GET') return { json: { incoming_phone_numbers: [{ sid: `PN${'1'.repeat(32)}`, phone_number: OURS, sms_url: `${BASE}/sms`, voice_url: '', capabilities: { sms: true, mms: true, voice: true } }] } };
    if (p === msgPath && req.method === 'POST') { const id = `SM${sent.length + 1}`; sent.push({ id, form: req.form }); return { status: 201, json: { sid: id, from: req.form.get('From'), to: req.form.get('To'), body: req.form.get('Body'), status: 'queued', direction: 'outbound-api', num_segments: '1', num_media: '0' } }; }
    const m = /\/Messages\/(\w+)\.json$/.exec(p); if (m) return inbound[m[1]] ? { json: inbound[m[1]] } : { status: 404, json: { code: 20404, message: 'not found' } };
    const cm = /\/Calls\/(\w+)\.json$/.exec(p); if (cm && req.method === 'GET') return calls[cm[1]] ? { json: calls[cm[1]] } : { status: 404, json: { code: 20404, message: 'not found' } };
    if (p.endsWith('/Calls.json') && req.method === 'POST') return { status: 201, json: { sid: 'CA_out', from: req.form.get('From'), to: req.form.get('To'), status: 'queued', twiml: req.form.get('Twiml') } };
    return { status: 404, json: { message: `unexpected ${req.method} ${p}` } };
  });
  f.sent = sent;
  return f;
}
const twilio = (fetch, extra = {}) => createPhoneClient({ provider: 'twilio', accountSid: TW_SID, authToken: TW_TOKEN, webhookBaseUrl: BASE, fetch, readBackDelayMs: 0, ...extra });
const signedForm = (kind, params) => {
  const url = `${BASE}/${kind}`;
  return { kind, url, rawBody: new URLSearchParams(params).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': twilioSignature(TW_TOKEN, url, params) } };
};

test('config validation: credentials are the account holder\'s own and required', () => {
  assert.throws(() => createPhoneClient({ provider: 'twilio', accountSid: 'bad', authToken: 'x' }), /accountSid/);
  assert.throws(() => createPhoneClient({ provider: 'twilio', accountSid: TW_SID }), /authToken/);
  assert.throws(() => createPhoneClient({ provider: 'telnyx' }), /apiKey/);
  assert.throws(() => createPhoneClient({ provider: 'nope', apiKey: 'k' }), /provider/);
  assert.equal(createPhoneClient({ apiKey: 'k' }).provider, 'telnyx');
});

test('sendSms: one sender inferred, segments reported, audit recorded, message kept', async () => {
  const audits = [];
  setHooks({ audit: { record: async (e) => { audits.push(e); } } });
  const f = twilioFake();
  const phone = twilio(f, { account: 'acct-1' });
  const r = await phone.sendSms({ to: [THEM, '+14155550125'], text: 'Hello from the shop' });
  assert.equal(r.sent, 2); assert.equal(r.from, OURS); assert.equal(r.encoding, 'GSM-7');
  assert.equal(f.sent[0].form.get('From'), OURS);
  assert.equal(f.sent[0].form.get('StatusCallback'), `${BASE}/status`);
  assert.deepEqual(audits.filter((a) => a.event === 'phone.sms.sent').map((a) => a.meta.to), [THEM, '+14155550125']);
  assert.equal(audits[0].account, 'acct-1');
  assert.equal((await phone.store.listMessages()).length, 2);
});

test('sendSms: input refusals never reach the carrier', async () => {
  const f = twilioFake();
  const phone = twilio(f);
  await assert.rejects(phone.sendSms({ to: THEM, from: OURS, text: '' }), (e) => e instanceof PhoneError && /Write the text/.test(e.message));
  await assert.rejects(phone.sendSms({ to: THEM, from: OURS, text: 'x'.repeat(1601) }), /1601 characters/);
  await assert.rejects(phone.sendSms({ to: THEM, from: OURS, text: 'x', mediaUrls: ['http://insecure.example.com/a.jpg'] }), /public https/);
  await assert.rejects(phone.sendSms({ to: THEM, from: OURS, text: 'x', sendAt: '2099-01-01T00:00:00Z' }), /Messaging Service/);
  await assert.rejects(phone.sendSms({ to: THEM, from: OURS, text: 'x', channel: 'fax' }), /channel/);
  assert.equal(f.calls.filter((c) => c.method === 'POST').length, 0);
});

test('sendSms honours the abuse hook ({allow:false}) before anything is sent', async () => {
  const seen = [];
  setHooks({ abuse: { check: async (e) => { seen.push(e); return { allow: false, reason: 'Sending is paused for this account.' }; } } });
  const f = twilioFake();
  const phone = twilio(f, { account: 'acct-9' });
  await assert.rejects(phone.sendSms({ to: THEM, from: OURS, text: 'hi', ip: '203.0.113.5' }), (e) => e.status === 403 && e.blocked === true && /paused/.test(e.message));
  assert.equal(seen[0].event, 'phone.sms.send'); assert.equal(seen[0].account, 'acct-9'); assert.equal(seen[0].ip, '203.0.113.5'); assert.deepEqual(seen[0].meta.to, [THEM]);
  assert.equal(f.sent.length, 0);
  await assert.rejects(phone.placeCall({ to: THEM, from: OURS, bridgeTo: ME }), (e) => e.status === 403);
});

test('opt-out list: an inbound STOP (signed) is recorded and the next send skips that number', async () => {
  const f = twilioFake();
  const phone = twilio(f);
  await phone.setCompliance({ optOutList: true });
  const res = await phone.handleWebhook(signedForm('sms', { MessageSid: 'SMin1', From: THEM, To: OURS, Body: 'Stop', NumMedia: '0', SmsStatus: 'received' }));
  assert.equal(res.status, 200); assert.equal(res.contentType, 'text/xml'); assert.equal(res.proof, 'signed');
  assert.equal(res.event.keyword, 'stop');
  assert.equal((await phone.listConsent({ optedOutOnly: true }))[0].phone, THEM);
  const r = await phone.sendSms({ to: [THEM, '+14155550125'], from: OURS, text: 'Sale today' });
  assert.equal(r.sent, 1);
  assert.equal(r.results.find((x) => x.to === THEM).reason, 'opted_out');
  assert.equal((await phone.handleWebhook(signedForm('sms', { MessageSid: 'SMin1', From: THEM, To: OURS, Body: 'Stop', NumMedia: '0', SmsStatus: 'received' }))).event.duplicate, true);
  await phone.handleWebhook(signedForm('sms', { MessageSid: 'SMin2', From: THEM, To: OURS, Body: 'START', NumMedia: '0', SmsStatus: 'received' }));
  assert.equal((await phone.listConsent({ optedOutOnly: true })).length, 0);
});

test('webhooks: a bad signature is refused; an unsigned delivery is believed only after it reads back', async () => {
  const f = twilioFake({ inbound: { SMreal: { sid: 'SMreal', from: THEM, to: OURS, body: 'real text', direction: 'inbound', status: 'received' } } });
  const phone = twilio(f);
  const forged = signedForm('sms', { MessageSid: 'SMx', From: THEM, To: OURS, Body: 'hi' });
  forged.headers['x-twilio-signature'] = 'forged';
  assert.equal((await phone.handleWebhook(forged)).status, 403);
  const apiKeyPhone = createPhoneClient({ provider: 'twilio', accountSid: TW_SID, apiKeySid: `SK${'c'.repeat(32)}`, apiKeySecret: 'sec', webhookBaseUrl: BASE, readBackDelayMs: 0,
    fetch: fakeFetch((req) => (req.url.pathname.endsWith('/Messages/SMreal.json') ? { json: { sid: 'SMreal', from: THEM, to: OURS, body: 'real text', direction: 'inbound' } } : { status: 404, json: { message: 'nf' } })) });
  const ok = await apiKeyPhone.handleWebhook({ kind: 'sms', url: `${BASE}/sms`, rawBody: new URLSearchParams({ MessageSid: 'SMreal', From: THEM, To: OURS, Body: 'forged text', SmsStatus: 'received' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(ok.proof, 'unsigned'); assert.equal(ok.event.message.text, 'real text', 'the carrier\'s copy wins');
  const fake = await apiKeyPhone.handleWebhook({ kind: 'sms', url: `${BASE}/sms`, rawBody: new URLSearchParams({ MessageSid: 'SMnope', From: THEM, To: OURS, Body: 'x' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(fake.event.ignored, 'did not read back');
  assert.equal((await phone.handleWebhook({ kind: 'weird' })).status, 404);
});

test('inbound call: forwarded with recording; a missed call is texted back once it reads back', async () => {
  const f = twilioFake({ calls: { CA1: { sid: 'CA1', from: THEM, to: OURS, status: 'completed' } } });
  const phone = twilio(f);
  await phone.configureNumber({ number: OURS, forwardTo: ME, record: true, missedCallText: 'Sorry we missed you, we will call back.', tracking: { campaign: 'Search ads', callValue: 25 } });
  assert.equal(f.updates[0].get('VoiceUrl'), `${BASE}/voice`, 'its calls now come to this connection');
  assert.equal(f.updates[0].get('VoiceMethod'), 'POST');
  const v = await phone.handleWebhook(signedForm('voice', { CallSid: 'CA1', From: THEM, To: OURS, CallStatus: 'ringing' }));
  assert.match(v.body, new RegExp(`<Dial timeout="20" action="${BASE.replace(/[/.]/g, '\\$&')}/dial" method="POST" record="record-from-answer-dual" recordingStatusCallback="[^"]+/recording"><Number>\\${ME}</Number></Dial>`));
  const d = await phone.handleWebhook(signedForm('dial', { CallSid: 'CA1', From: THEM, To: OURS, DialCallStatus: 'no-answer', DialCallDuration: '0' }));
  assert.equal(d.body.includes('<Hangup/>'), true);
  assert.equal(d.event.missed, true); assert.equal(d.event.textedBack, true);
  assert.equal(f.sent.at(-1).form.get('To'), THEM); assert.equal(f.sent.at(-1).form.get('From'), OURS);
  const report = await phone.callTrackingReport({ days: 1 });
  assert.equal(report[0].campaign, 'Search ads'); assert.equal(report[0].missed, 1);
  const rec = await phone.handleWebhook(signedForm('recording', { CallSid: 'CA1', RecordingSid: 'RE1', RecordingDuration: '12' }));
  assert.equal(rec.status, 204);
});

test('inbound call with nothing set is declined as busy; unsigned calls must read back', async () => {
  const f = twilioFake();
  const phone = twilio(f);
  assert.match((await phone.handleWebhook(signedForm('voice', { CallSid: 'CA9', From: THEM, To: OURS }))).body, /<Reject reason="busy"\/>/);
  const unsigned = await twilio(f, { authToken: undefined, apiKeySid: `SK${'c'.repeat(32)}`, apiKeySecret: 's' }).handleWebhook({ kind: 'voice', url: `${BASE}/voice`, rawBody: new URLSearchParams({ CallSid: 'CAfake', From: THEM, To: OURS }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.match(unsigned.body, /<Hangup\/>/);
});

test('placeCall: your phone rings first, then the person is dialled from your number', async () => {
  const audits = [];
  setHooks({ audit: { record: async (e) => { audits.push(e); } } });
  const f = twilioFake();
  const phone = twilio(f);
  const r = await phone.placeCall({ to: THEM, from: OURS, bridgeTo: ME, record: true });
  const post = f.calls.find((c) => c.url.pathname.endsWith('/Calls.json'));
  assert.equal(post.form.get('To'), ME);
  assert.equal(post.form.get('Twiml'), `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${OURS}" record="record-from-answer-dual"><Number>${THEM}</Number></Dial></Response>`);
  assert.equal(post.form.get('StatusCallback'), `${BASE}/dial`);
  assert.equal(r.call.id, 'CA_out');
  assert.ok(audits.some((a) => a.event === 'phone.call.placed'));
  await assert.rejects(phone.placeCall({ to: THEM, from: OURS }), /bridgeTo/);
  await assert.rejects(phone.placeCall({ to: THEM, from: OURS, agent: '+14155550199' }), /SIP address/);
});

test('buyNumber is a dry run until confirm; errors come back in plain words', async () => {
  const f = fakeFetch((req) => (req.method === 'POST' ? { status: 400, json: { code: 21422, message: 'not available' } } : { json: {} }));
  const phone = twilio(f);
  const dry = await phone.buyNumber({ phoneNumber: '+14155550150' });
  assert.equal(dry.dryRun, true); assert.equal(f.calls.length, 0);
  await assert.rejects(phone.buyNumber({ phoneNumber: '+14155550150', confirm: true }), (e) => e.kind === 'provider' && /\+14155550150 is no longer available\. \(Twilio error 21422\)/.test(e.message));
  const sent = f.calls[0].form;
  assert.equal(sent.get('SmsUrl'), `${BASE}/sms`); assert.equal(sent.get('VoiceUrl'), `${BASE}/voice`);
  const four01 = twilio(fakeFetch(() => ({ status: 401, json: { code: 20003, message: 'Authenticate' } })));
  await assert.rejects(four01.identify(), (e) => e.kind === 'not_connected' && e.status === 401 && !e.message.includes(TW_TOKEN));
});

test('quiet hours hold a send in the recipient\'s night, unless it is a reply', async () => {
  const f = twilioFake();
  const store = memoryPhoneStore();
  const phone = twilio(f, { store, compliance: { quietHours: true } });
  const night = new Date(); night.setUTCHours(7, 0, 0, 0); if (night.getTime() < Date.now() + 120_000) night.setUTCDate(night.getUTCDate() + 1);
  const r = await phone.sendSms({ to: '+12125550123', from: OURS, text: 'hello', sendAt: night.toISOString(), messagingServiceSid: `MG${'b'.repeat(32)}` });
  assert.equal(r.sent, 0); assert.equal(r.results[0].reason, 'quiet_hours'); assert.ok(r.results[0].nextAllowedAt);
});

test('Telnyx: signed JSON inbound, TeXML account id learned from a voice webhook, Bearer on every call', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const f = fakeFetch((req) => {
    assert.equal(req.headers.authorization, 'Bearer KEY_live_test');
    if (decodeURIComponent(req.url.pathname) === '/v2/texml/Accounts/tx-acct/Calls/v3:call1') return { json: { sid: 'v3:call1', from: THEM, to: OURS, status: 'in-progress' } };
    if (req.url.pathname === '/v2/texml/Accounts/tx-acct/Calls' && req.method === 'GET') return { json: { calls: [] } };
    return { status: 404, json: { errors: [{ title: 'nf' }] } };
  });
  const phone = createPhoneClient({ provider: 'telnyx', apiKey: 'KEY_live_test', publicKey: pub, webhookBaseUrl: BASE, fetch: f, readBackDelayMs: 0 });
  await phone.setCompliance({ optOutList: true });
  const body = JSON.stringify({ data: { event_type: 'message.received', payload: { id: 'tm1', from: { phone_number: THEM }, to: [{ phone_number: OURS }], text: 'UNSUBSCRIBE' } } });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.sign(null, Buffer.from(`${ts}|${body}`), privateKey).toString('base64');
  const res = await phone.handleWebhook({ kind: 'sms', url: `${BASE}/sms`, rawBody: body, headers: { 'content-type': 'application/json', 'telnyx-signature-ed25519': sig, 'telnyx-timestamp': ts } });
  assert.equal(res.contentType, 'application/json'); assert.equal(res.event.keyword, 'stop');
  assert.equal((await phone.listConsent({ optedOutOnly: true }))[0].phone, THEM);
  const unsigned = await phone.handleWebhook({ kind: 'sms', url: `${BASE}/sms`, rawBody: body, headers: { 'content-type': 'application/json' } });
  assert.equal(unsigned.status, 403, 'with a public key configured, an unsigned delivery is not Telnyx\'s');
  const phone2 = createPhoneClient({ provider: 'telnyx', apiKey: 'KEY_live_test', webhookBaseUrl: BASE, fetch: f, readBackDelayMs: 0 });
  await assert.rejects(phone2.listCalls().then((r) => { if (r.note) throw new Error(r.note); return r; }), /TeXML account id/);
  await phone2.handleWebhook({ kind: 'voice', url: `${BASE}/voice`, rawBody: new URLSearchParams({ CallSid: 'v3:call1', From: THEM, To: OURS, AccountSid: 'tx-acct' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(await phone2.store.getConfig('tnAccountSid'), 'tx-acct');
  assert.equal((await phone2.listCalls()).note, undefined);
});
