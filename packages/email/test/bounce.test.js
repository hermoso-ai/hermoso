import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMailboxFull, classifySmtpReply, classifyBounce, classifyDsnGroups, strongestVerdict, enhancedIn, replyCodeIn } from '../src/bounce.js';
import { parseHeaders } from '../src/mime.js';

test('a full mailbox is recognised in every common wording and code', () => {
  const cases = [
    { code: 452, enhanced: '4.2.2', text: 'The recipient\'s inbox is out of storage space.' },
    { code: 552, enhanced: '5.2.2', text: 'The email account that you tried to reach is over quota.' },
    { code: 550, enhanced: '5.2.2', text: 'STOREDRV.Deliver; mailbox full' },
    { text: '552-5.2.2 The email account that you tried to reach is over quota and inactive' },
    { text: 'smtp; 552 5.2.2 Mailbox full' },
    { code: 552, text: 'Requested mail action aborted: exceeded storage allocation' },
    { code: 452, text: 'Insufficient system storage' },
    { code: 550, text: 'Recipient address rejected: user over quota' },
    { text: 'Quota exceeded for this mailbox' },
    { text: 'MailboxFull' },
    { enhanced: '4.2.2' },
  ];
  for (const c of cases) assert.equal(isMailboxFull(c), true, JSON.stringify(c));
});

test('things that are NOT a full mailbox stay out of it', () => {
  assert.equal(isMailboxFull({ code: 550, enhanced: '5.1.1', text: 'User unknown' }), false);
  assert.equal(isMailboxFull({ code: 552, enhanced: '5.3.4', text: 'Message size exceeds fixed limit' }), false);
  assert.equal(isMailboxFull({ code: 552, text: 'Message too large' }), false);
  assert.equal(isMailboxFull({ code: 550, enhanced: '5.4.5', text: 'Daily user sending quota exceeded' }), false);
  assert.equal(isMailboxFull({ code: 421, text: 'Too many connections, rate limit' }), false);
});

test('enhanced status and reply code are read out of free text', () => {
  assert.equal(enhancedIn('smtp; 552-5.2.2 over quota'), '5.2.2');
  assert.equal(enhancedIn('Status: 4.4.1 timeout'), '4.4.1');
  assert.equal(replyCodeIn('smtp; 552-5.2.2 over quota'), 552);
  assert.equal(replyCodeIn('550 5.1.1 no such user'), 550);
});

test('classifySmtpReply: sender auth, sender quota, full mailbox, policy, recipient, size, temporary', () => {
  assert.equal(classifySmtpReply({ code: 535, enhanced: '5.7.8', text: 'Username and Password not accepted' }), 'auth');
  assert.equal(classifySmtpReply({ code: 550, enhanced: '5.4.5', text: 'Daily user sending quota exceeded' }), 'blocked');
  assert.equal(classifySmtpReply({ code: 452, enhanced: '4.2.2', text: 'mailbox full' }), 'mailbox_full');
  assert.equal(classifySmtpReply({ code: 552, enhanced: '5.2.2', text: 'mailbox unavailable: mailbox full' }), 'mailbox_full', 'full wins over the "mailbox unavailable" recipient wording');
  assert.equal(classifySmtpReply({ code: 550, enhanced: '5.7.1', text: 'Service unavailable, client host blocked using Spamhaus' }), 'blocked');
  assert.equal(classifySmtpReply({ code: 550, enhanced: '5.1.1', text: 'The email account that you tried to reach does not exist' }), 'recipient');
  assert.equal(classifySmtpReply({ code: 550, text: 'No such user here' }), 'recipient');
  assert.equal(classifySmtpReply({ code: 550, enhanced: '5.2.1', text: 'account disabled' }), 'recipient');
  assert.equal(classifySmtpReply({ code: 552, enhanced: '5.3.4', text: 'Message size exceeds fixed maximum message size' }), 'size');
  assert.equal(classifySmtpReply({ code: 451, enhanced: '4.3.0', text: 'Temporary local problem' }), 'temporary');
  assert.equal(classifySmtpReply({ code: 554, text: 'Transaction failed' }), 'other');
});

test('classifyBounce: a full mailbox is SOFT and never suppresses, even when the provider calls it permanent', () => {
  for (const input of [
    { code: 552, enhanced: '5.2.2', text: 'mailbox full', providerType: 'Permanent' },
    { action: 'failed', enhanced: '5.2.2', text: 'smtp; 552 5.2.2 over quota' },
    { providerType: 'HardBounce', text: 'The recipient inbox is full' },
    { providerType: 'bounce', text: '452 4.2.2 The recipient\'s inbox is out of storage space' },
  ]) {
    const v = classifyBounce(input);
    assert.equal(v.type, 'soft', JSON.stringify(input));
    assert.equal(v.reason, 'mailbox_full');
    assert.equal(v.suppress, false);
    assert.equal(v.retryable, true);
    assert.equal(v.mailboxFull, true);
    assert.ok(v.retryAfterMs >= 3600_000);
  }
});

test('classifyBounce: hard, block, sender, temporary, complaint, delivered', () => {
  const hard = classifyBounce({ code: 550, enhanced: '5.1.1', text: 'user unknown' });
  assert.deepEqual([hard.type, hard.suppress, hard.reason], ['hard', true, 'unknown_user']);
  assert.equal(classifyBounce({ enhanced: '5.4.4', text: 'Unable to route' }).reason, 'bad_domain');
  const block = classifyBounce({ code: 550, enhanced: '5.7.1', text: 'rejected due to poor reputation' });
  assert.deepEqual([block.type, block.suppress], ['block', false], 'a reputation block never suppresses the address');
  assert.equal(classifyBounce({ code: 535, text: 'authentication failed' }).type, 'sender');
  assert.equal(classifyBounce({ code: 550, enhanced: '5.4.5', text: 'sending has been suspended' }).reason, 'sending_blocked');
  assert.equal(classifyBounce({ code: 451, text: 'try again later' }).type, 'soft');
  assert.equal(classifyBounce({ action: 'delayed', enhanced: '4.4.7' }).type, 'soft');
  assert.equal(classifyBounce({ complaint: true }).type, 'complaint');
  assert.equal(classifyBounce({ complaint: true }).suppress, true);
  assert.equal(classifyBounce({ action: 'delivered' }).type, 'none');
  assert.equal(classifyBounce({ providerType: 'Permanent' }).type, 'hard', 'a bare permanent label is hard');
  assert.equal(classifyBounce({ providerType: 'Undetermined' }).type, 'soft', 'undetermined never suppresses');
  assert.equal(classifyBounce({ providerType: 'blocked' }).type, 'block');
  assert.equal(classifyBounce({}).type, 'soft', 'no information at all is soft (fail toward not suppressing)');
});

test('classifyDsnGroups reads each recipient; strongestVerdict ranks them', () => {
  const g = (s) => parseHeaders(s);
  const rows = classifyDsnGroups([
    g('Final-Recipient: rfc822; full@example.com\nAction: failed\nStatus: 5.2.2\nDiagnostic-Code: smtp; 552 5.2.2 mailbox full'),
    g('Final-Recipient: rfc822; gone@example.com\nAction: failed\nStatus: 5.1.1\nDiagnostic-Code: smtp; 550 5.1.1 user unknown'),
    g('Final-Recipient: rfc822; later@example.com\nAction: delayed\nStatus: 4.4.7'),
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].recipient, 'full@example.com');
  assert.equal(rows[0].verdict.type, 'soft');
  assert.equal(rows[1].verdict.type, 'hard');
  assert.equal(rows[2].verdict.type, 'soft');
  assert.equal(strongestVerdict(rows.map((r) => r.verdict)).type, 'hard');
  assert.equal(strongestVerdict([]), null);
});
