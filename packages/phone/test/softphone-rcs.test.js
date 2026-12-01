import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { twilioAccessToken, softphoneIdentity, softphoneInboundTwiml, twilioSip, telnyxSip, sipPasswordProblem, sipUsernameProblem, normSipUri, normIp, twilioTrunkDomain, strongSipPassword } from '../src/softphone.js';
import { splitChannel, deliveredChannel, contrastAgainstWhite, rcsProfileProblems, rcsSendersFrom, pickRcsService, rcsSendForm, richChannelErrorText, imageMeta, richAccountKey, richAccountOf } from '../src/rcs.js';
import { httpFromFetch } from '../src/http.js';
import { fakeFetch, basic, TW_SID, TW_TOKEN } from './helpers/fake-fetch.js';

test('Twilio Access Token: HS256 JWT with the voice grant, verifiable with the key secret', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const t = twilioAccessToken({ accountSid: TW_SID, keySid: `SK${'1'.repeat(32)}`, keySecret: 'key-secret', appSid: `AP${'2'.repeat(32)}`, identity: softphoneIdentity('conn-1!'), ttl: 999999, now });
  const [h, b, s] = t.token.split('.');
  assert.equal(crypto.createHmac('sha256', 'key-secret').update(`${h}.${b}`).digest('base64url'), s);
  const head = JSON.parse(Buffer.from(h, 'base64url')), body = JSON.parse(Buffer.from(b, 'base64url'));
  assert.deepEqual(head, { typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' });
  assert.equal(body.sub, TW_SID); assert.equal(body.grants.identity, 'hm_conn1'); assert.equal(body.grants.voice.outgoing.application_sid, `AP${'2'.repeat(32)}`);
  assert.equal(body.exp - body.iat, 86400, 'capped at 24 hours');
  assert.throws(() => twilioAccessToken({ accountSid: TW_SID, keySid: 'SK', keySecret: 'x', appSid: 'AP', identity: 'has space' }));
  assert.match(softphoneInboundTwiml({ identity: 'hm_a', timeout: 2 }), /<Dial timeout="5"><Client>hm_a<\/Client><\/Dial>/);
});

test('SIP rules per carrier', () => {
  assert.match(sipPasswordProblem('twilio', 'short1A'), /12 characters/);
  assert.equal(sipPasswordProblem('twilio', 'LongEnough123'), '');
  assert.equal(sipPasswordProblem('telnyx', 'eightchr'), '');
  assert.equal(sipPasswordProblem('twilio', strongSipPassword()), '');
  assert.match(sipUsernameProblem('telnyx', 'ab'), /4 to 32/);
  assert.equal(normSipUri('pbx.example.com'), 'sip:pbx.example.com');
  assert.equal(normSipUri('sip:bad uri'), '');
  assert.equal(normIp('203.0.113.7/24'), '203.0.113.7/24');
  assert.equal(normIp('300.1.1.1'), '');
  assert.equal(twilioTrunkDomain('my-pbx'), 'my-pbx.pstn.twilio.com');
  assert.equal(twilioTrunkDomain('bad_domain!'), '');
  assert.match(twilioTrunkDomain('', 'Example Shop'), /^example-shop-[0-9a-f]{6}\.pstn\.twilio\.com$/);
});

test('SIP trunk + credential list requests (Twilio) and a credential connection (Telnyx)', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.headers.authorization, basic(TW_SID, TW_TOKEN));
    if (req.url.host === 'trunking.twilio.com') { assert.equal(req.form.get('DomainName'), 'my-pbx.pstn.twilio.com'); assert.equal(req.form.get('Secure'), 'true'); return { json: { sid: 'TK1', friendly_name: 'PBX', domain_name: 'my-pbx.pstn.twilio.com', secure: true } }; }
    if (req.url.pathname.endsWith('/SIP/CredentialLists.json')) return { json: { sid: 'CL1' } };
    assert.equal(req.form.get('Username'), 'desk1'); assert.equal(req.form.get('Password'), 'LongEnough123');
    return { json: { sid: 'CR1' } };
  });
  const c = { http: httpFromFetch(f), provider: 'twilio', sid: TW_SID, user: TW_SID, pass: TW_TOKEN };
  assert.equal((await twilioSip.createTrunk(c, { name: 'PBX', domainName: 'my-pbx.pstn.twilio.com', secure: true })).terminationUri, 'my-pbx.pstn.twilio.com');
  assert.equal((await twilioSip.createCredentialList(c, { name: 'Desk', username: 'desk1', password: 'LongEnough123' })).id, 'CL1');
  const g = fakeFetch((req) => { assert.deepEqual(req.json, { connection_name: 'Office', user_name: 'desk0001', password: 'pw123456', sip_uri_calling_preference: 'disabled' }); return { json: { data: { id: 'cc1', connection_name: 'Office', user_name: 'desk0001' } } }; });
  const conn = await telnyxSip.createCredentialConnection({ http: httpFromFetch(g), provider: 'telnyx', key: 'K' }, { name: 'Office', username: 'desk0001', password: 'pw123456' });
  assert.equal(conn.id, 'cc1'); assert.equal(conn.kind, 'credential');
  const h = fakeFetch(() => ({ text: 'aaa.bbb.ccc', headers: { 'content-type': 'text/plain' } }));
  assert.equal(await telnyxSip.credentialToken({ http: httpFromFetch(h), provider: 'telnyx', key: 'K' }, 'tc1'), 'aaa.bbb.ccc');
});

test('RCS: channels, sender discovery, send form, profile checklist', () => {
  assert.deepEqual(splitChannel('rcs:+14155550124'), { channel: 'rcs', address: '+14155550124' });
  assert.equal(deliveredChannel({ from: 'rcs:acme', to: '+14155550124' }), 'rcs');
  assert.equal(deliveredChannel({ from: `MG${'a'.repeat(32)}`, to: '+14155550124' }), 'pending');
  assert.equal(deliveredChannel({ from: '+14155550123', media: 1 }), 'mms');
  assert.equal(contrastAgainstWhite('#ffffff'), 1);
  assert.ok(contrastAgainstWhite('#000000') > 20);
  const svc = [{ sid: `MG${'a'.repeat(32)}`, friendlyName: 'Main', senders: [{ sid: 'XE1', sender: 'rcs:acme_agent', sender_type: 'RCS' }, { sid: 'XE2', sender: 'whatsapp:+14155550123', sender_type: 'WhatsApp' }] }];
  const senders = rcsSendersFrom(svc);
  assert.deepEqual(senders.map((s) => s.senderId), ['acme_agent']);
  assert.deepEqual(pickRcsService({ senders }), { serviceSid: `MG${'a'.repeat(32)}` });
  assert.match(pickRcsService({ senders: [] }).problem, /no RCS sender/);
  assert.match(pickRcsService({ explicit: 'MGbad' }).problem, /starts with MG/);
  assert.equal(rcsSendForm({ to: '+14155550124', serviceSid: 'MG1', fallback: false }).form.To, 'rcs:+14155550124');
  assert.equal(rcsSendForm({ to: '+14155550124', serviceSid: 'MG1', contentSid: `HX${'1'.repeat(32)}`, contentVariables: { 1: 'Sam' } }).form.ContentVariables, '{"1":"Sam"}');
  assert.match(rcsSendForm({ to: '+1', serviceSid: 'MG1', contentSid: 'HXbad' }).problem, /HX/);
  const probs = rcsProfileProblems({ displayName: 'Acme', description: '<b>bold</b>', logo: { url: 'https://cdn.example.com/l.png', width: 200, height: 200, type: 'image/png' }, accentColor: '#ffff00', email: 'hi@example.com', privacyPolicyUrl: 'https://example.com/p', termsUrl: 'https://example.com/t' });
  assert.deepEqual(probs.map((p) => p.field).sort(), ['accentColor', 'banner', 'description', 'logo']);
  assert.match(richChannelErrorText(63015), /has not joined/);
  assert.equal(richAccountOf(richAccountKey('rcs', 'rcs:acme agent')).senderId, 'acme_agent');
  const png = Buffer.alloc(24); png.writeUInt32BE(0x89504e47, 0); png.write('IHDR', 12, 'ascii'); png.writeUInt32BE(224, 16); png.writeUInt32BE(224, 20);
  assert.deepEqual(imageMeta(png), { type: 'image/png', width: 224, height: 224, bytes: 24 });
});
