import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { normalizeEvents, verifySvix, signSvix, verifySendgrid, signSendgrid, verifyMailgun, signMailgun, verifyBasicAuth, verifySnsMessage } from '../src/events.js';
import { fakeFetch } from './helpers.js';

const kinds = (evs) => evs.map((e) => e.kind);

test('SendGrid: hard bounce suppresses; a "bounce" that says mailbox full is soft; blocked is a block; dropped/spam/unsub', () => {
  const evs = normalizeEvents('sendgrid', [
    { event: 'bounce', type: 'bounce', email: 'gone@example.com', status: '5.1.1', reason: '550 5.1.1 user unknown', timestamp: 1767700000, sg_event_id: 'e1', campaign: 'seq_1' },
    { event: 'bounce', type: 'bounce', email: 'full@example.com', status: '5.2.2', reason: '552 5.2.2 Mailbox full', timestamp: 1767700000 },
    { event: 'bounce', type: 'blocked', email: 'b@example.com', reason: '550 5.7.1 blocked by Spamhaus', timestamp: 1767700000 },
    { event: 'dropped', email: 'd@example.com', reason: 'Bounced Address', timestamp: 1767700000 },
    { event: 'dropped', email: 'e@example.com', reason: 'Invalid SMTPAPI header', timestamp: 1767700000 },
    { event: 'spamreport', email: 's@example.com', timestamp: 1767700000 },
    { event: 'unsubscribe', email: 'u@example.com', timestamp: 1767700000 },
    { event: 'deferred', email: 'f@example.com', timestamp: 1767700000 },
    { event: 'delivered', email: 'ok@example.com', timestamp: 1767700000 },
  ]);
  assert.deepEqual(kinds(evs), ['hard_bounce', 'soft_bounce', 'block', 'suppressed', 'other', 'complaint', 'unsubscribed', 'deferred', 'delivered']);
  assert.equal(evs[0].suppresses, true);
  assert.equal(evs[0].tags.campaign, 'seq_1', 'custom_args come back as tags');
  assert.equal(evs[1].suppresses, false, 'a full mailbox never suppresses');
  assert.equal(evs[1].verdict.reason, 'mailbox_full');
  assert.equal(evs[2].suppresses, false);
  assert.equal(evs[5].stopsAll, true);
  assert.equal(evs[0].at, 1767700000 * 1000);
});

test('Resend: Permanent is hard, Transient/MailboxFull is soft, a Permanent with mailbox-full words is soft', () => {
  const b = (type, subType, message = '') => normalizeEvents('resend', { type: 'email.bounced', created_at: '2026-01-06T10:00:00Z', data: { email_id: 'em_1', to: ['p@example.com'], bounce: { type, subType, message }, tags: { campaign: 'c9' } } })[0];
  assert.equal(b('Permanent', 'General').kind, 'hard_bounce');
  assert.equal(b('Transient', 'MailboxFull').kind, 'soft_bounce');
  assert.equal(b('Permanent', 'General', '552 5.2.2 mailbox over quota').kind, 'soft_bounce');
  assert.equal(b('Undetermined', 'Undetermined').kind, 'soft_bounce');
  assert.equal(b('Permanent', 'General').tags.campaign, 'c9');
  assert.equal(normalizeEvents('resend', { type: 'email.complained', data: { to: ['p@example.com'] } })[0].kind, 'complaint');
  assert.equal(normalizeEvents('resend', { type: 'email.suppressed', data: { to: ['p@example.com'] } })[0].kind, 'suppressed');
  assert.equal(normalizeEvents('resend', { type: 'email.delivery_delayed', data: { to: ['p@example.com'] } })[0].kind, 'deferred');
});

test('Postmark: HardBounce/SoftBounce/Blocked/SpamComplaint/SubscriptionChange, with the mailbox-full override', () => {
  const p = (o) => normalizeEvents('postmark', o)[0];
  assert.equal(p({ RecordType: 'Bounce', Type: 'HardBounce', Email: 'a@example.com', Details: 'smtp;550 5.1.1 The email account does not exist', MessageID: 'm1' }).kind, 'hard_bounce');
  assert.equal(p({ RecordType: 'Bounce', Type: 'HardBounce', Email: 'a@example.com', Details: 'smtp;552 5.2.2 mailbox full' }).kind, 'soft_bounce');
  assert.equal(p({ RecordType: 'Bounce', Type: 'SoftBounce', Email: 'a@example.com', Description: 'Unable to temporarily deliver' }).kind, 'soft_bounce');
  assert.equal(p({ RecordType: 'Bounce', Type: 'Blocked', Email: 'a@example.com', Details: 'blocked' }).kind, 'block');
  assert.equal(p({ RecordType: 'Bounce', Type: 'AutoResponder', Email: 'a@example.com' }).kind, 'other');
  assert.equal(p({ RecordType: 'SpamComplaint', Email: 'a@example.com' }).kind, 'complaint');
  assert.equal(p({ RecordType: 'Delivery', Recipient: 'a@example.com' }).kind, 'delivered');
  assert.equal(p({ RecordType: 'SubscriptionChange', Recipient: 'a@example.com', SuppressSending: true, SuppressionReason: 'ManualSuppression' }).kind, 'unsubscribed');
  assert.equal(p({ RecordType: 'SubscriptionChange', Recipient: 'a@example.com', SuppressSending: false }).kind, 'other');
});

test('Mailgun: permanent failure is hard unless the mailbox is full; temporary is a deferral; suppress-* is suppressed', () => {
  const f = (severity, ds, reason = 'generic') => normalizeEvents('mailgun', { 'event-data': { event: 'failed', severity, reason, recipient: 'a@example.com', timestamp: 1767700000.5, 'delivery-status': ds } })[0];
  assert.equal(f('permanent', { code: 550, message: '5.1.1 user unknown' }).kind, 'hard_bounce');
  assert.equal(f('permanent', { code: 552, message: '5.2.2 Mailbox full' }).kind, 'soft_bounce');
  assert.equal(f('temporary', { code: 421, message: 'try again later' }).kind, 'deferred');
  assert.equal(f('temporary', { code: 452, message: '4.2.2 over quota' }).kind, 'soft_bounce');
  assert.equal(f('permanent', {}, 'suppress-bounce').kind, 'suppressed');
  assert.equal(normalizeEvents('mailgun', { 'event-data': { event: 'complained', recipient: 'a@example.com' } })[0].kind, 'complaint');
});

test('Amazon SES via SNS: per-recipient bounces, MailboxFull soft, suppression list, complaints, delivery delays', () => {
  const sns = (msg) => ({ Type: 'Notification', Message: JSON.stringify(msg) });
  const evs = normalizeEvents('ses', sns({ notificationType: 'Bounce', mail: { messageId: 'ses-1', tags: { campaign: ['seq_2'] } }, bounce: { bounceType: 'Permanent', bounceSubType: 'General', timestamp: '2026-01-06T10:00:00Z', bouncedRecipients: [
    { emailAddress: 'gone@example.com', action: 'failed', status: '5.1.1', diagnosticCode: 'smtp; 550 5.1.1 user unknown' },
    { emailAddress: 'full@example.com', action: 'failed', status: '5.2.2', diagnosticCode: 'smtp; 552 5.2.2 mailbox full' },
  ] } }));
  assert.deepEqual(kinds(evs), ['hard_bounce', 'soft_bounce']);
  assert.equal(evs[0].tags.campaign, 'seq_2');
  assert.equal(normalizeEvents('ses', { eventType: 'Bounce', mail: {}, bounce: { bounceType: 'Transient', bounceSubType: 'MailboxFull', bouncedRecipients: [{ emailAddress: 'f@example.com' }] } })[0].kind, 'soft_bounce');
  assert.equal(normalizeEvents('ses', { eventType: 'Bounce', mail: {}, bounce: { bounceType: 'Permanent', bounceSubType: 'OnAccountSuppressionList', bouncedRecipients: [{ emailAddress: 's@example.com' }] } })[0].kind, 'suppressed');
  assert.deepEqual(kinds(normalizeEvents('ses', sns({ notificationType: 'Complaint', mail: {}, complaint: { complainedRecipients: [{ emailAddress: 'c@example.com' }] } }))), ['complaint']);
  assert.deepEqual(kinds(normalizeEvents('ses', { eventType: 'DeliveryDelay', mail: {}, deliveryDelay: { delayedRecipients: [{ emailAddress: 'd@example.com' }] } })), ['deferred']);
  assert.throws(() => normalizeEvents('nope', {}), /No event reader/);
});

test('Svix (Resend) signatures: valid, tampered body, stale timestamp, bad secret', () => {
  const secret = `whsec_${Buffer.from('a-test-signing-key-32-bytes-long!').toString('base64')}`;
  const body = '{"type":"email.bounced"}', ts = 1767700000;
  const signature = signSvix({ secret, id: 'msg_1', timestamp: ts, body });
  assert.deepEqual(verifySvix({ secret, id: 'msg_1', timestamp: ts, signature, body, nowS: ts + 10 }), { ok: true });
  assert.equal(verifySvix({ secret, id: 'msg_1', timestamp: ts, signature, body: body + ' ', nowS: ts }).ok, false);
  assert.match(verifySvix({ secret, id: 'msg_1', timestamp: ts, signature, body, nowS: ts + 3600 }).reason, /tolerance/);
  assert.equal(verifySvix({ secret: 'nope', id: 'msg_1', timestamp: ts, signature, body, nowS: ts }).ok, false);
  assert.equal(verifySvix({ id: 'msg_1', timestamp: ts, signature, body }).ok, false);
});

test('SendGrid ECDSA signatures verify and fail closed', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const body = '[{"event":"delivered"}]', ts = '1767700000';
  const signature = signSendgrid({ privateKey, timestamp: ts, body });
  assert.deepEqual(verifySendgrid({ publicKey: pub, signature, timestamp: ts, body, nowS: 1767700000 }), { ok: true });
  assert.equal(verifySendgrid({ publicKey: pub, signature, timestamp: ts, body: '[]', nowS: 1767700000 }).ok, false);
  assert.equal(verifySendgrid({ publicKey: 'garbage', signature, timestamp: ts, body, nowS: 1767700000 }).ok, false);
});

test('Mailgun HMAC signatures and Postmark basic auth', () => {
  const signature = signMailgun({ signingKey: 'k', timestamp: '1767700000', token: 'tok' });
  assert.deepEqual(verifyMailgun({ signingKey: 'k', timestamp: '1767700000', token: 'tok', signature, nowS: 1767700000 }), { ok: true });
  assert.equal(verifyMailgun({ signingKey: 'other', timestamp: '1767700000', token: 'tok', signature, nowS: 1767700000 }).ok, false);
  assert.equal(verifyMailgun({ signingKey: 'k', timestamp: '1767700000', token: 'tok', signature, nowS: 1767709999 }).ok, false);
  const header = `Basic ${Buffer.from('hook:pw').toString('base64')}`;
  assert.equal(verifyBasicAuth(header, 'hook', 'pw'), true);
  assert.equal(verifyBasicAuth(header, 'hook', 'pw2'), false);
});

test('SNS signatures: the cert is only fetched from an SNS host, and the signature is checked', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const m = { Type: 'Notification', MessageId: 'm1', TopicArn: 'arn:aws:sns:us-east-1:000000000000:t', Message: '{"x":1}', Timestamp: '2026-01-06T10:00:00Z', SignatureVersion: '2', SigningCertURL: 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem' };
  const canonical = ['Message', 'MessageId', 'Timestamp', 'TopicArn', 'Type'].map((k) => `${k}\n${m[k]}\n`).join('');
  m.Signature = crypto.sign('sha256', Buffer.from(canonical), privateKey).toString('base64');
  const fetch = fakeFetch((call) => { assert.equal(call.url, m.SigningCertURL); return { status: 200, body: pem, headers: { 'content-type': 'text/plain' } }; });
  assert.deepEqual(await verifySnsMessage(m, { fetch }), { ok: true });
  assert.equal((await verifySnsMessage({ ...m, Message: '{"x":2}' }, { fetch })).ok, false);
  assert.match((await verifySnsMessage({ ...m, SigningCertURL: 'https://evil.example.com/x.pem' }, { fetch })).reason, /not on an SNS host/);
});
