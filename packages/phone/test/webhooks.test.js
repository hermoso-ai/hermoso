import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { twilioSignature, twilioSignatureValid, telnyxSignatureValid, webhookProof, parseWebhookParams, twilioMessagingEvent, voiceEvent, telnyxWebhookEvent } from '../src/webhooks.js';
import { WA_SANDBOX_NUMBER } from '../src/rcs.js';
import { retellSignatureValid, elevenlabsSignatureValid, vapiSecretValid, voiceWebhookEvent } from '../src/voice-agents.js';

const TOKEN = '12345abcde-test-token';
const URL_ = 'https://hooks.example.com/phone/abc/sms?x=1';

function expectedTwilio(token, url, params) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return crypto.createHmac('sha1', token).update(data, 'utf8').digest('base64');
}

test('Twilio X-Twilio-Signature: HMAC-SHA1 over URL + sorted params', () => {
  const params = { To: '+14155550123', From: '+14155550124', Body: 'STOP', MessageSid: 'SM1', AccountSid: 'AC1' };
  const sig = expectedTwilio(TOKEN, URL_, params);
  assert.equal(twilioSignature(TOKEN, URL_, params), sig);
  assert.ok(twilioSignatureValid(TOKEN, URL_, params, sig));
  assert.ok(!twilioSignatureValid(TOKEN, URL_, { ...params, Body: 'START' }, sig), 'a changed body fails');
  assert.ok(!twilioSignatureValid(TOKEN, 'https://hooks.example.com/phone/abc/sms', params, sig), 'the query string is signed');
  assert.ok(!twilioSignatureValid('other-token', URL_, params, sig));
  assert.ok(!twilioSignatureValid(TOKEN, URL_, params, ''));
  assert.equal(twilioSignature(TOKEN, URL_, { A: ['1', '2'] }), crypto.createHmac('sha1', TOKEN).update(`${URL_}A1A2`).digest('base64'));
});

test('Telnyx Ed25519 over "<timestamp>|<raw body>", 5-minute window', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const body = JSON.stringify({ data: { event_type: 'message.received' } });
  const ts = '1767225600';
  const sig = crypto.sign(null, Buffer.from(`${ts}|${body}`), privateKey).toString('base64');
  const now = Number(ts) * 1000 + 10_000;
  assert.ok(telnyxSignatureValid(rawPub, body, sig, ts, now));
  assert.ok(telnyxSignatureValid(rawPub, Buffer.from(body), sig, ts, now));
  assert.ok(!telnyxSignatureValid(rawPub, `${body} `, sig, ts, now), 'body tampered');
  assert.ok(!telnyxSignatureValid(rawPub, body, sig, ts, now + 6 * 60_000), 'too old');
  assert.ok(!telnyxSignatureValid('not-a-key', body, sig, ts, now));
  assert.equal(webhookProof({ provider: 'telnyx', rawBody: body, headers: {}, publicKey: rawPub, now }), 'bad');
  assert.equal(webhookProof({ provider: 'telnyx', rawBody: body, headers: { 'Telnyx-Signature-Ed25519': sig, 'telnyx-timestamp': ts }, publicKey: rawPub, now }), 'signed');
  assert.equal(webhookProof({ provider: 'telnyx', rawBody: body, headers: {} }), 'unsigned');
});

test('webhookProof for Twilio: signed, bad, unsigned', () => {
  const raw = new URLSearchParams({ MessageSid: 'SM1', Body: 'hi' }).toString();
  const params = parseWebhookParams(raw, { contentType: 'application/x-www-form-urlencoded' });
  const sig = expectedTwilio(TOKEN, URL_, { MessageSid: 'SM1', Body: 'hi' });
  assert.equal(webhookProof({ provider: 'twilio', url: URL_, rawBody: raw, headers: { 'X-Twilio-Signature': sig }, params, authToken: TOKEN }), 'signed');
  assert.equal(webhookProof({ provider: 'twilio', url: URL_, rawBody: raw, headers: { 'x-twilio-signature': 'nope' }, params, authToken: TOKEN }), 'bad');
  assert.equal(webhookProof({ provider: 'twilio', url: URL_, rawBody: raw, headers: {}, params }), 'unsigned');
});

test('parse Twilio messaging deliveries: MMS media, RCS and WhatsApp Sandbox, status callbacks', () => {
  const mms = twilioMessagingEvent({ MessageSid: 'SM1', From: '+14155550124', To: '+14155550123', Body: 'look', NumMedia: '2', MediaUrl0: 'https://m.example.com/0', MediaContentType0: 'image/png', MediaUrl1: 'https://m.example.com/1', MediaContentType1: 'video/mp4', SmsStatus: 'received' });
  assert.equal(mms.kind, 'received'); assert.equal(mms.media.length, 2); assert.equal(mms.channel, 'sms');
  const rcs = twilioMessagingEvent({ MessageSid: 'SM2', From: 'rcs:+14155550124', To: 'rcs:acme_agent', Body: 'hi' }, { kind: 'sms' });
  assert.equal(rcs.channel, 'rcs'); assert.equal(rcs.acctKey, 'rcs-acme_agent'); assert.equal(rcs.from, '+14155550124');
  const wa = twilioMessagingEvent({ MessageSid: 'SM3', From: 'whatsapp:+14155550124', To: `whatsapp:${WA_SANDBOX_NUMBER}`, Body: 'hi' }, { kind: 'sms' });
  assert.equal(wa.channel, 'whatsapp_sandbox');
  assert.equal(twilioMessagingEvent({ MessageSid: 'SM4', From: 'whatsapp:+14155550124', To: 'whatsapp:+14155550199' }, { kind: 'sms' }).kind, 'other', 'a WhatsApp number that is not the sandbox is not ours to read');
  const st = twilioMessagingEvent({ MessageSid: 'SM1', MessageStatus: 'undelivered', ErrorCode: '30007' });
  assert.deepEqual(st, { kind: 'status', id: 'SM1', status: 'undelivered', error: { code: '30007' } });
});

test('parse Telnyx and voice deliveries', () => {
  const r = telnyxWebhookEvent({ data: { event_type: 'message.received', occurred_at: '2026-01-01T00:00:00Z', payload: { id: 'm1', from: { phone_number: '+14155550124' }, to: [{ phone_number: '+14155550123' }], text: 'STOP', media: [{ url: 'https://m.example.com/a', content_type: 'image/jpeg' }] } } });
  assert.equal(r.kind, 'received'); assert.equal(r.text, 'STOP'); assert.equal(r.media[0].contentType, 'image/jpeg');
  const s = telnyxWebhookEvent({ data: { event_type: 'message.finalized', payload: { id: 'm2', to: [{ status: 'delivery_failed' }], errors: [{ code: 40300, title: 'opted out' }] } } });
  assert.deepEqual(s, { kind: 'status', id: 'm2', status: 'delivery_failed', error: { code: 40300, message: 'opted out' } });
  assert.equal(telnyxWebhookEvent({ data: { event_type: 'call.initiated' } }).kind, 'other');
  const v = voiceEvent({ CallSid: 'CA1', From: '+14155550124', To: '+14155550123', DialCallStatus: 'No-Answer', DialCallDuration: '0' });
  assert.equal(v.dialStatus, 'no-answer');
  assert.deepEqual(parseWebhookParams('{bad', { contentType: 'application/json' }), { json: null });
  assert.deepEqual(parseWebhookParams('', { method: 'GET', query: { CallSid: 'CA9' } }), { form: { CallSid: 'CA9' } });
});

test('voice-agent webhook signatures: Retell, ElevenLabs, Vapi', () => {
  const body = '{"event":"call_ended","call":{"call_id":"c1"}}';
  const ms = String(Date.parse('2026-01-01T00:00:00Z'));
  const d = crypto.createHmac('sha256', 'key_retell').update(body + ms).digest('hex');
  assert.ok(retellSignatureValid('key_retell', body, `v=${ms},d=${d}`, Number(ms) + 1000));
  assert.ok(!retellSignatureValid('key_retell', body, `v=${ms},d=${d}`, Number(ms) + 6 * 60_000));
  assert.ok(!retellSignatureValid('other', body, `v=${ms},d=${d}`, Number(ms)));
  const t = '1767225600';
  const v0 = crypto.createHmac('sha256', 'wsec_1').update(`${t}.${body}`).digest('hex');
  assert.ok(elevenlabsSignatureValid('wsec_1', body, `t=${t},v0=${v0}`, Number(t) * 1000));
  assert.ok(!elevenlabsSignatureValid('wsec_1', body, `t=${t},v0=${v0}`, Number(t) * 1000 + 31 * 60_000));
  assert.ok(vapiSecretValid('s3cret', 's3cret'));
  assert.ok(!vapiSecretValid('s3cret', 's3cre'));
  assert.ok(!vapiSecretValid('', ''));
  assert.deepEqual(voiceWebhookEvent('retell', JSON.parse(body)), { event: 'call_ended', callId: 'c1', ended: true });
  assert.equal(voiceWebhookEvent('vapi', { message: { type: 'end-of-call-report', call: { id: 'v1' } } }).ended, true);
});
