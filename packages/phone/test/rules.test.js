import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normE164, e164Digits, isNanp, classifyKeyword, applyOptEvent, consentRows, isOptedOut, normConsent, withConsent, withoutConsent,
  phoneCompliance, compliancePatch, recipientZone, quietHoursVerdict, sendVerdict, smsSegments, normCallTarget, inboundCallTwiml,
  bridgeTwiml, dialWasMissed, normNumberSettings, callTrackingReport, addCall, providerErrorText, refFormatProblem, classifyRefRead,
  registrationRefsReport, phoneScrub, smsInboxItem, SMS_TEXT_MAX,
} from '../src/rules.js';

test('normE164: international, NANP shorthands, and refusals', () => {
  assert.equal(normE164('+1 (415) 555-0123'), '+14155550123');
  assert.equal(normE164('4155550123'), '+14155550123');
  assert.equal(normE164('14155550123'), '+14155550123');
  assert.equal(normE164('0044 20 7946 0958'), '+442079460958');
  assert.equal(normE164('+44 20 7946 0958'), '+442079460958');
  assert.equal(normE164('020 7946 0958'), '', 'a national number without a country code is not guessed');
  assert.equal(normE164('+0123456789'), '');
  assert.equal(normE164('+1234567'), '', 'fewer than 8 digits');
  assert.equal(normE164('+1 234 567 890 123 456'), '', 'more than 15 digits');
  assert.equal(normE164(''), '');
  assert.equal(e164Digits('+1 415 555 0123'), '14155550123');
  assert.ok(isNanp('+14155550123'));
  assert.ok(!isNanp('+442079460958'));
});

test('classifyKeyword: exact STOP/START/HELP words, YES only while opted out, short possible stops', () => {
  for (const w of ['STOP', 'stop', ' Stop! ', 'STOPALL', 'stop all', 'unsubscribe', 'Cancel', 'END', 'quit', 'revoke', 'opt out', 'OPT-OUT', 'optout']) assert.equal(classifyKeyword(w), 'stop', w);
  assert.equal(classifyKeyword('START'), 'start');
  assert.equal(classifyKeyword('unstop'), 'start');
  assert.equal(classifyKeyword('yes'), null, 'YES is an ordinary answer');
  assert.equal(classifyKeyword('yes', { optedOut: true }), 'start');
  assert.equal(classifyKeyword('HELP'), 'help');
  assert.equal(classifyKeyword('info'), 'help');
  assert.equal(classifyKeyword('please stop texting me'), 'possible_stop');
  assert.equal(classifyKeyword('I want to unsubscribe'), 'possible_stop');
  assert.equal(classifyKeyword('can you tell me when the store opens tomorrow and whether I should stop by'), null, 'long messages are not flagged');
  assert.equal(classifyKeyword('see you at the bus stop'), 'possible_stop');
  assert.equal(classifyKeyword(''), null);
});

test('consent + opt-out records: STOP sticks until START, consent kept separately', () => {
  const now = Date.parse('2026-01-10T12:00:00Z');
  const c = normConsent({ phone: '(415) 555-0123', source: 'checkout checkbox', at: '2026-01-01T00:00:00Z' }, now);
  assert.ok(c.ok);
  let m = withConsent({}, c.phone, c.record);
  m = applyOptEvent(m, '+14155550123', 'stop', { now, keyword: 'STOP' });
  assert.ok(isOptedOut(m, '4155550123'));
  assert.ok(m['+14155550123'].consent, 'consent record survives an opt-out');
  m = applyOptEvent(m, '+14155550123', 'start', { now: now + 1000 });
  assert.ok(!isOptedOut(m, '+14155550123'));
  const rows = consentRows(m);
  assert.equal(rows[0].phone, '+14155550123');
  assert.equal(rows[0].optedOut, false);
  assert.ok(rows[0].optedBackInAt);
  m = withoutConsent(m, '+14155550123');
  assert.ok(!m['+14155550123']?.consent);
  assert.equal(normConsent({ phone: '+14155550123' }).ok, false, 'a source is required');
  assert.equal(normConsent({ phone: '+14155550123', source: 'web form', at: '2999-01-01' }, now).ok, false, 'future consent refused');
});

test('compliance switches: off by default, validated patches', () => {
  assert.deepEqual(phoneCompliance({}), { quietHours: false, quietStart: 8, quietEnd: 20, optOutList: false, consentCheck: false });
  assert.equal(compliancePatch({}).ok, false);
  assert.equal(compliancePatch({ quietHours: 'yes' }).ok, false);
  assert.equal(compliancePatch({ quietStart: 21 }, { quietEnd: 20 }).ok, false);
  assert.deepEqual(compliancePatch({ quietHours: true, quietStart: 9 }).patch, { quietHours: true, quietStart: 9 });
});

test('quiet hours run in the recipient\'s local time, from the number', () => {
  assert.equal(recipientZone('+12125550123'), 'America/New_York');
  assert.equal(recipientZone('+14155550123'), 'America/Los_Angeles');
  assert.equal(recipientZone('+442079460958'), 'Europe/London');
  assert.equal(recipientZone('+61255550123'), 'Australia/Sydney', 'a multi-zone country answers its easternmost zone (the earliest-ending window)');
  assert.equal(recipientZone('+5511999999999'), 'America/Noronha');
  assert.equal(recipientZone('+525512345678'), 'America/Cancun');
  assert.equal(recipientZone('+8613800138000'), 'Asia/Shanghai');
  assert.equal(recipientZone('+99999999999'), null);
  assert.equal(recipientZone('+61255550123', 'Australia/Sydney'), 'Australia/Sydney');
  const lateNy = Date.parse('2026-01-15T03:30:00Z');
  const v = quietHoursVerdict({ to: '+12125550123', now: lateNy });
  assert.equal(v.ok, false);
  assert.equal(v.reason, 'quiet_hours');
  assert.equal(v.nextAllowedAt, '2026-01-15T13:00:00.000Z', 'next 08:00 New York');
  assert.equal(quietHoursVerdict({ to: '+12125550123', now: Date.parse('2026-01-15T15:00:00Z') }).ok, true);
  const au = quietHoursVerdict({ to: '+61255550123', now: Date.parse('2026-06-15T00:00:00Z') });
  assert.equal(au.ok, true);
  assert.equal(quietHoursVerdict({ to: '+61255550123', now: Date.parse('2026-06-15T10:30:00Z') }).ok, false, '20:30 in Sydney is past the hours even though Perth is at 18:30');
  assert.equal(quietHoursVerdict({ to: '+61255550123', now: Date.parse('2026-06-14T23:00:00Z') }).ok, false, '09:00 Sydney but 07:00 Perth');
  assert.deepEqual(au.zones, ['Australia/Sydney', 'Australia/Brisbane', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth']);
  assert.equal(quietHoursVerdict({ to: '+99999999999', now: lateNy }).unknown, true);
});

test('sendVerdict: nothing enforced by default; each switch does exactly its job', () => {
  const now = Date.parse('2026-01-15T03:30:00Z');
  const optedOut = applyOptEvent({}, '+12125550123', 'stop', { now: now - 1000, keyword: 'STOP' });
  assert.equal(sendVerdict({ to: '+12125550123', consentMap: optedOut, now }).ok, true, 'all switches off');
  assert.equal(sendVerdict({ to: 'not a number' }).reason, 'bad_number');
  assert.equal(sendVerdict({ to: '+12125550123', consentMap: optedOut, settings: { optOutList: true }, now }).reason, 'opted_out');
  assert.equal(sendVerdict({ to: '+12125550123', settings: { quietHours: true }, now }).reason, 'quiet_hours');
  assert.equal(sendVerdict({ to: '+12125550123', settings: { quietHours: true }, now, lastInboundAt: now - 3600_000 }).ok, true, 'a reply within 24h is not held');
  const cc = sendVerdict({ to: '+14155550123', settings: { consentCheck: true }, now: Date.parse('2026-01-15T20:00:00Z') });
  assert.equal(cc.ok, true, 'the consent check never blocks');
  assert.match(cc.notes[0], /No consent record/);
});

test('smsSegments: GSM-7 vs UCS-2, extension characters, multipart sizes', () => {
  assert.deepEqual(smsSegments('a'.repeat(160)), { encoding: 'GSM-7', chars: 160, segments: 1 });
  assert.equal(smsSegments('a'.repeat(161)).segments, 2);
  assert.equal(smsSegments('a'.repeat(306)).segments, 2);
  assert.equal(smsSegments('a'.repeat(307)).segments, 3);
  assert.equal(smsSegments('€'.repeat(80)).chars, 160, 'extension characters take two septets');
  assert.equal(smsSegments('hi 😀').encoding, 'UCS-2');
  assert.equal(smsSegments('é'.repeat(70)).encoding, 'GSM-7');
  assert.equal(smsSegments('ā'.repeat(70)).segments, 1);
  assert.equal(smsSegments('ā'.repeat(71)).segments, 2);
  assert.equal(smsSegments('').segments, 0);
  assert.equal(SMS_TEXT_MAX, 1600);
});

test('call targets and TwiML/TeXML documents', () => {
  assert.deepEqual(normCallTarget('+1 415 555 0123').target, { kind: 'phone', to: '+14155550123' });
  assert.deepEqual(normCallTarget('sip:agent@example.com').target, { kind: 'sip', uri: 'sip:agent@example.com' });
  assert.deepEqual(normCallTarget('wss://stream.example.com/x').target, { kind: 'stream', url: 'wss://stream.example.com/x' });
  assert.equal(normCallTarget('wss://stream.example.com/x', 'telnyx').ok, false, 'streams are Twilio only');
  assert.equal(normCallTarget('wss://stream.example.com/x?a=1').ok, false, 'no query string on a stream');
  assert.deepEqual(normCallTarget('browser').target, { kind: 'client' });
  assert.equal(normCallTarget('nowhere').ok, false);
  assert.equal(normCallTarget('').target, null);
  assert.match(inboundCallTwiml({}), /<Reject reason="busy"\/>/);
  const fwd = inboundCallTwiml({ target: { kind: 'phone', to: '+14155550123' }, record: true, timeout: 99, actionUrl: 'https://h.example.com/dial?a=1&b=2', recordingUrl: 'https://h.example.com/recording', timeLimit: 10 });
  assert.match(fwd, /<Dial timeout="60" action="https:\/\/h\.example\.com\/dial\?a=1&amp;b=2" method="POST" record="record-from-answer-dual" recordingStatusCallback="https:\/\/h\.example\.com\/recording" timeLimit="30"><Number>\+14155550123<\/Number><\/Dial>/);
  assert.match(inboundCallTwiml({ target: { kind: 'stream', url: 'wss://s.example.com/a' } }), /<Connect><Stream url="wss:\/\/s\.example\.com\/a"\/><\/Connect>/);
  assert.match(inboundCallTwiml({ target: { kind: 'sip', uri: 'sip:a@example.org' } }), /<Sip>sip:a@example\.org<\/Sip>/);
  assert.match(bridgeTwiml({ to: '+14155550124', callerId: '+14155550123', record: true }), /<Dial callerId="\+14155550123" record="record-from-answer-dual"><Number>\+14155550124<\/Number><\/Dial>/);
  assert.ok(dialWasMissed('no-answer') && dialWasMissed('BUSY') && !dialWasMissed('completed'));
});

test('number settings + call tracking report', () => {
  const s = normNumberSettings({ forwardTo: '+14155550124', record: true, missedCallText: 'Sorry we missed you', tracking: { campaign: 'Spring search', callValue: 40 } });
  assert.ok(s.ok);
  assert.deepEqual(s.settings.forwardTo, { kind: 'phone', to: '+14155550124' });
  assert.equal(normNumberSettings({ record: 'yes' }).ok, false);
  assert.equal(normNumberSettings({ missedCallText: 'x'.repeat(1601) }).ok, false);
  assert.equal(normNumberSettings({ tracking: {} }).ok, false);
  assert.equal(normNumberSettings({ forwardTo: '' }, s.settings).settings.forwardTo, undefined, 'empty clears forwarding');
  let log = [];
  const t = { campaign: 'Spring search', callValue: 40 };
  log = addCall(log, { id: 'CA1', at: 1000, to: '+14155550123', from: '+14155550124', tracking: t, status: 'completed', answered: true, duration: 90 });
  log = addCall(log, { id: 'CA2', at: 2000, to: '+14155550123', from: '+14155550125', tracking: t, missed: true });
  log = addCall(log, { id: 'CA1', duration: 120 });
  assert.equal(log.length, 2, 'merged by id');
  const [r] = callTrackingReport(log, { since: 0, until: 5000 });
  assert.equal(r.calls, 2); assert.equal(r.answered, 1); assert.equal(r.missed, 1); assert.equal(r.minutes, 2); assert.equal(r.uniqueCallers, 2); assert.equal(r.value, 40);
});

test('carrier error codes in plain words; secrets scrubbed', () => {
  assert.match(providerErrorText('twilio', { code: 21610 }, '+14155550123'), /^\+14155550123 has opted out .*\(Twilio error 21610\)$/);
  assert.match(providerErrorText('telnyx', { code: 40300 }), /opted out/);
  assert.match(providerErrorText('twilio', { code: 99999, message: 'Something odd' }), /^Twilio refused it: Something odd \(error 99999\)$/);
  assert.match(providerErrorText('telnyx', { status: 500 }), /HTTP 500/);
  assert.equal(phoneScrub('token abcdef123 leaked', ['abcdef123']), 'token [redacted] leaked');
});

test('registration ids: shape checks and read-back verdicts', () => {
  assert.match(refFormatProblem('twilio', 'brand', 'XX123'), /start with BN/);
  assert.equal(refFormatProblem('twilio', 'brand', `BN${'0'.repeat(32)}`), null);
  assert.equal(refFormatProblem('telnyx', 'brand', 'anything'), null);
  assert.equal(classifyRefRead('twilio', { record: { accountSid: 'AC2', name: 'x' } }, { accountSid: 'AC1' }).state, 'foreign');
  assert.equal(classifyRefRead('twilio', { error: { _phoneApi: true, status: 404 } }).state, 'missing');
  assert.equal(classifyRefRead('twilio', { error: { _phoneApi: true, status: 503, message: 'down' } }).state, 'unchecked');
  const rep = registrationRefsReport('twilio', [{ field: 'brandId', kind: 'brand', id: 'BN1', state: 'missing' }, { field: 'svc', kind: 'messagingService', id: 'MG1', state: 'unchecked', reason: 'timeout' }]);
  assert.equal(rep.ok, false); assert.equal(rep.blocking.length, 1); assert.equal(rep.unchecked.length, 1);
});

test('smsInboxItem: thread keys from digits, media typed, text bounded', () => {
  const it = smsInboxItem({ id: 'SM1', dir: 'in', ours: '+14155550123', theirs: '+14155550124', text: 'hi', media: [{ url: 'https://m.example.com/a.jpg', contentType: 'image/jpeg' }], at: 5 });
  assert.equal(it.acct, '14155550123'); assert.equal(it.peer, '14155550124'); assert.equal(it.type, 'mms'); assert.equal(it.mediaKind, 'image');
  assert.equal(smsInboxItem({ id: '', ours: '+14155550123', theirs: '+14155550124' }), null);
});
