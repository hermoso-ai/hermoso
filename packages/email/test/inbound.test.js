import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage, replyTextOf } from '../src/mime.js';
import { classifyImapMessage, classifyGraphMessage, MESSAGE_CLASS_PROP } from '../src/inbound.js';

const tracked = [
  { rfcMessageId: '<a1@example.test>', conversationId: 'c1', email: 'ann@example.com', leadId: 'ld_ann', seqId: 'seq_1' },
  { rfcMessageId: '<b1@example.test>', conversationId: 'c2', email: 'bob@example.net', leadId: 'ld_bob', seqId: 'seq_1' },
];
const dsn = ({ recipient, action, status, diag, orig = '<a1@example.test>' }) => Buffer.from([
  'From: Mail Delivery Subsystem <mailer-daemon@example.net>',
  'To: me@example.test',
  'Subject: Delivery Status Notification (Failure)',
  'MIME-Version: 1.0',
  'Content-Type: multipart/report; report-type=delivery-status; boundary="B"',
  '',
  '--B',
  'Content-Type: text/plain',
  '',
  'Your message could not be delivered.',
  '--B',
  'Content-Type: message/delivery-status',
  '',
  'Reporting-MTA: dns; mx.google.com',
  '',
  `Final-Recipient: rfc822; ${recipient}`,
  `Action: ${action}`,
  `Status: ${status}`,
  `Diagnostic-Code: ${diag}`,
  '',
  '--B',
  'Content-Type: text/rfc822-headers',
  '',
  `Message-ID: ${orig}`,
  'Subject: Hello',
  '',
  '--B--',
  '',
].join('\r\n'));

test('a DSN for a FULL mailbox is a SOFT bounce (not hard, not suppressing)', () => {
  const c = classifyImapMessage(parseMessage(dsn({ recipient: 'ann@example.com', action: 'failed', status: '5.2.2', diag: 'smtp; 552-5.2.2 The email account that you tried to reach is over quota' })), { mailboxAddress: 'me@example.test', tracked });
  assert.equal(c.kind, 'bounce');
  assert.equal(c.leadId, 'ld_ann');
  assert.equal(c.hard, false);
  assert.equal(c.soft, true);
  assert.equal(c.reason, 'mailbox_full');
});

test('a 4.2.2 over-quota DSN with action failed is still soft', () => {
  const c = classifyImapMessage(parseMessage(dsn({ recipient: 'ann@example.com', action: 'failed', status: '4.2.2', diag: 'smtp; 452 4.2.2 mailbox full' })), { tracked });
  assert.equal(c.soft, true);
  assert.equal(c.hard, false);
});

test('a DSN for an unknown user is HARD; a delayed DSN is not a bounce at all', () => {
  const hard = classifyImapMessage(parseMessage(dsn({ recipient: 'ann@example.com', action: 'failed', status: '5.1.1', diag: 'smtp; 550 5.1.1 user unknown' })), { tracked });
  assert.equal(hard.kind, 'bounce');
  assert.equal(hard.hard, true);
  assert.equal(hard.status, '5.1.1');
  const delayed = classifyImapMessage(parseMessage(dsn({ recipient: 'ann@example.com', action: 'delayed', status: '4.4.7', diag: 'smtp; 421 try later' })), { tracked });
  assert.equal(delayed, null);
});

test('a DSN that names the recipient but not our Message-ID is matched by address', () => {
  const c = classifyImapMessage(parseMessage(dsn({ recipient: 'bob@example.net', action: 'failed', status: '5.1.1', diag: '550 no such user', orig: '<unknown@example.com>' })), { tracked });
  assert.equal(c.leadId, 'ld_bob');
});

test('a reply quoting our Message-ID is matched; "stop" is read; an auto-reply is marked', () => {
  const reply = Buffer.from(['From: Ann <ann@example.com>', 'To: me@example.test', 'Subject: Re: Hello', 'In-Reply-To: <a1@example.test>', 'References: <a1@example.test>', 'Message-ID: <r1@example.com>', '', 'Please remove me from your list.', '', 'On Tue, me wrote:', '> Hello'].join('\r\n'));
  const pm = parseMessage(reply); pm.replyText = replyTextOf(pm.text);
  assert.equal(pm.replyText, 'Please remove me from your list.');
  const c = classifyImapMessage(pm, { mailboxAddress: 'me@example.test', tracked });
  assert.deepEqual([c.kind, c.leadId, c.stop, c.auto, c.fromLead], ['reply', 'ld_ann', true, false, true]);
  const ooo = parseMessage(Buffer.from(['From: bob@example.net', 'Subject: Automatic reply: Hello', 'Auto-Submitted: auto-replied', 'In-Reply-To: <b1@example.test>', '', 'I am out of the office until Monday.'].join('\r\n')));
  const c2 = classifyImapMessage(ooo, { tracked });
  assert.equal(c2.auto, true);
  assert.equal(c2.stop, false);
});

test('our own message and an unrelated message are ignored', () => {
  const own = parseMessage(Buffer.from(['From: me@example.test', 'In-Reply-To: <a1@example.test>', '', 'x'].join('\r\n')));
  assert.equal(classifyImapMessage(own, { mailboxAddress: 'me@example.test', tracked }), null);
  const other = parseMessage(Buffer.from(['From: zed@example.net', 'Subject: hi', '', 'x'].join('\r\n')));
  assert.equal(classifyImapMessage(other, { tracked }), null);
});

test('an ARF spam complaint is a complaint tied to what we sent', () => {
  const arf = Buffer.from(['From: fbl@example.net', 'Content-Type: multipart/report; report-type=feedback-report; boundary="F"', '', '--F', 'Content-Type: text/plain', '', 'complaint', '--F', 'Content-Type: message/feedback-report', '', 'Feedback-Type: abuse', 'User-Agent: x', '', '--F', 'Content-Type: message/rfc822', '', 'Message-ID: <b1@example.test>', 'Subject: Hello', '', 'body', '--F--', ''].join('\r\n'));
  const c = classifyImapMessage(parseMessage(arf), { tracked });
  assert.deepEqual([c.kind, c.leadId, c.feedbackType, c.stop], ['complaint', 'ld_bob', 'abuse', true]);
});

test('Outlook (Graph): an NDR for a full mailbox is soft; a plain NDR is hard; a reply in the conversation is a reply', () => {
  const ndr = (preview) => ({ conversationId: 'c1', subject: 'Undeliverable: Hello', bodyPreview: preview, from: { emailAddress: { address: 'postmaster@example.net' } }, singleValueExtendedProperties: [{ id: 'String 0x1A', value: 'REPORT.IPM.Note.NDR' }] });
  const soft = classifyGraphMessage(ndr("Your message to ann@example.com couldn't be delivered. The recipient's mailbox is full."), { tracked });
  assert.deepEqual([soft.kind, soft.hard, soft.soft, soft.reason], ['bounce', false, true, 'mailbox_full']);
  const hard = classifyGraphMessage(ndr("Your message to ann@example.com couldn't be delivered. 550 5.1.1 RESOLVER.ADR.RecipNotFound"), { tracked });
  assert.equal(hard.hard, true);
  const reply = classifyGraphMessage({ conversationId: 'c2', subject: 'Re: Hello', bodyPreview: 'Sounds good, tell me more', from: { emailAddress: { address: 'bob@example.net' } } }, { mailboxAddress: 'me@example.test', tracked });
  assert.deepEqual([reply.kind, reply.leadId, reply.stop], ['reply', 'ld_bob', false]);
  assert.equal(MESSAGE_CLASS_PROP, 'String 0x001A');
});
