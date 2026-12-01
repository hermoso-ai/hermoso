import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listUnsubscribeHeaders, finishComplianceEmail, unsubToken, readUnsubToken, unsubUrl, unsubscribePage, normIdentity, identityComplete, complianceFooter, withFooter, countryCaution, unsubUrlsIn } from '../src/compliance.js';
import { sendOnce, sendOnceKey, emailNotSent, createClaimStore } from '../src/send-once.js';
import { EmailProviderError } from '../src/providers/errors.js';

test('RFC 8058 one-click headers: https only, optional mailto, the Post header always paired', () => {
  assert.deepEqual(listUnsubscribeHeaders('https://u.example.com/unsubscribe?t=abc'), { 'List-Unsubscribe': '<https://u.example.com/unsubscribe?t=abc>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
  assert.equal(listUnsubscribeHeaders('https://u.example.com/u', { mailto: 'unsub@example.com' })['List-Unsubscribe'], '<https://u.example.com/u>, <mailto:unsub@example.com>');
  assert.throws(() => listUnsubscribeHeaders('http://insecure.example.com/u'), /https/);
  assert.throws(() => listUnsubscribeHeaders('https://example.com/u\r\nBcc: evil@example.com'), /https/);
});

test('finishComplianceEmail: derives the headers from the body link, adds the sender line to text, and names every gap', () => {
  const html = '<p>Hi</p><p>Acme, 1 Main St, Springfield 12345</p><a href="https://u.example.com/unsubscribe?t=1&amp;x=2">Unsubscribe</a>';
  const r = finishComplianceEmail({ html, text: 'Hi', purpose: 'marketing', postal: '1 Main St, Springfield 12345', senderName: 'Acme' });
  assert.deepEqual(r.gaps, []);
  assert.equal(r.headers['List-Unsubscribe'], '<https://u.example.com/unsubscribe?t=1&x=2>');
  assert.equal(r.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(r.text, /Acme, 1 Main St, Springfield 12345/);
  const bad = finishComplianceEmail({ html: '<p>Hi</p>', text: 'Hi', purpose: 'bulk', postal: '' });
  assert.deepEqual(bad.gaps, ['an unsubscribe link', 'the List-Unsubscribe headers', 'a postal address']);
  assert.deepEqual(finishComplianceEmail({ html: '<p>Hi</p>', purpose: 'transactional' }).gaps, [], 'transactional mail is not held to the commercial footer');
  assert.deepEqual(finishComplianceEmail({ html: '<p>Hi</p><p>1 Main St 12345</p>', purpose: 'marketing', postal: '1 Main St 12345', oneToOne: true }).gaps, [], 'a one-to-one email needs the address, not the unsubscribe');
  const r2 = finishComplianceEmail({ html: '', text: 'Hi\n\n1 Main St 12345', headers: { 'list-unsubscribe': '<https://example.com/unsubscribe>' }, purpose: 'outreach', postal: '1 Main St 12345' });
  assert.deepEqual(r2.gaps, [], 'a text-only email is judged on its text; an existing header is reused case-insensitively');
  assert.equal(r2.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.deepEqual(unsubUrlsIn('<a href="http://example.com/unsubscribe">a</a><a href="https://example.com/unsubscribe">b</a>'), ['https://example.com/unsubscribe']);
});

test('the unsubscribe token is signed: it round-trips, and a forged or edited one is refused', () => {
  const t = unsubToken({ account: 'acc1', list: 'seq_9', email: 'Ann@example.com' }, 's3cret');
  assert.deepEqual(readUnsubToken(t, 's3cret'), { account: 'acc1', list: 'seq_9', email: 'ann@example.com' });
  assert.equal(readUnsubToken(t, 'other'), null);
  const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ a: 'acc1', b: 'seq_9', e: 'bob@example.com' })).toString('base64url');
  assert.equal(readUnsubToken(`${forged}.${sig}`, 's3cret'), null);
  assert.equal(readUnsubToken(`${body}.`, 's3cret'), null);
  assert.equal(readUnsubToken('garbage', 's3cret'), null);
  assert.throws(() => unsubToken({ email: 'a@example.net' }, ''), /secret/);
  assert.equal(unsubUrl('https://example.com/u', 'abc'), 'https://example.com/u?t=abc');
  assert.equal(unsubUrl('https://example.com/u?l=1', 'a b'), 'https://example.com/u?l=1&t=a%20b');
});

test('the unsubscribe page: a GET never acts (a button POSTs), and names the sender', () => {
  const p = unsubscribePage({ sender: 'Acme <b>', actionUrl: 'https://example.com/u?t=1' });
  assert.match(p, /<form method="post" action="https:\/\/example.com\/u\?t=1"/);
  assert.match(p, /Acme &lt;b&gt;/);
  assert.doesNotMatch(p, /<script/);
  assert.match(unsubscribePage({ state: 'done' }), /You are unsubscribed/);
});

test('identity, footer, and the country note', () => {
  assert.equal(normIdentity({ senderName: 'Ann', postalAddress: 'nowhere' }).ok, false);
  const id = normIdentity({ senderName: 'Ann Lee', company: 'Acme', postalAddress: '1 Main St\nSpringfield 12345', bookingLink: 'https://cal.example.com/ann' });
  assert.equal(id.ok, true);
  assert.equal(id.identity.postalAddress, '1 Main St, Springfield 12345');
  assert.equal(identityComplete(id.identity), true);
  assert.equal(normIdentity({ bookingLink: 'http://example.com' }).ok, false);
  const f = complianceFooter(id.identity, 'https://example.com/u');
  assert.equal(f, 'Ann Lee, Acme\n1 Main St, Springfield 12345\nUnsubscribe: https://example.com/u');
  assert.equal(withFooter(withFooter('Body', f), f), `Body\n\n${f}`, 'never duplicated');
  assert.match(countryCaution([{ email: 'a@example.com', country: 'de' }, { email: 'b@example.org', country: 'Canada' }]), /2 of these addresses look to be in Germany or Canada/);
  assert.equal(countryCaution([{ email: 'a@example.com' }]), '');
});

test('send-once: a claim held by an earlier run skips the send; a provable non-send releases it; an unknown outcome keeps it', async () => {
  const claims = createClaimStore();
  let sends = 0;
  const ok = () => { sends++; return { id: 'm1' }; };
  assert.deepEqual(await sendOnce({ key: 'k1', claim: claims.claim, release: claims.release, deliver: ok }), { id: 'm1' });
  assert.deepEqual(await sendOnce({ key: 'k1', claim: claims.claim, release: claims.release, deliver: ok }), { skipped: 'already_sent' });
  assert.equal(sends, 1);
  await assert.rejects(sendOnce({ key: 'k2', claim: claims.claim, release: claims.release, deliver: () => { throw new EmailProviderError('refused', { notSent: true, kind: 'invalid' }); } }));
  assert.equal(await claims.held('k2'), false, 'refused: released, a retry may send');
  await assert.rejects(sendOnce({ key: 'k3', claim: claims.claim, release: claims.release, deliver: () => { throw new EmailProviderError('timeout', { unknownOutcome: true }); } }));
  assert.equal(await claims.held('k3'), true, 'unknown: kept, never re-sent');
  assert.deepEqual(await sendOnce({ key: 'k3', claim: claims.claim, release: claims.release, deliver: ok }), { skipped: 'already_sent' });
  assert.deepEqual(await sendOnce({ key: 'k4', claim: () => { throw new Error('db down'); }, deliver: ok }), { id: 'm1' }, 'a claim store that cannot answer fails open');
  assert.deepEqual(await sendOnce({ key: '', claim: claims.claim, deliver: ok }), { id: 'm1' });
});

test('sendOnceKey is stable per job + recipients and counts repeats; emailNotSent reads every error shape', () => {
  const seq = new Map();
  const a = sendOnceKey({ jobId: 'j1', seq }, ['B@example.com', 'a@example.com']);
  const b = sendOnceKey({ jobId: 'j1', seq }, ['a@example.com', 'b@example.com']);
  assert.match(a, /^mail:j1:[0-9a-f]{16}:1$/);
  assert.equal(b.replace(/:2$/, ':1'), a, 'same recipients in any order are the same key, the second send is :2');
  assert.equal(sendOnceKey({ jobId: '', seq }, ['a@example.com']), null);
  assert.equal(emailNotSent({ notSent: true }), true);
  assert.equal(emailNotSent({ unknownOutcome: true, status: 502 }), false);
  assert.equal(emailNotSent({ response: { status: 400 } }), true);
  assert.equal(emailNotSent({ code: 'ECONNREFUSED' }), true);
  assert.equal(emailNotSent({ code: 'ECONNRESET' }), false);
});
