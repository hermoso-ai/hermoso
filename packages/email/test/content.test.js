import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMime, parseMessage, newMessageId, replySubject, decodeWords } from '../src/mime.js';
import { emailThreadHeaders, normalizeMessageId, replySubjectNote } from '../src/thread.js';
import { sanitizeEmailHtml, htmlToText, renderMergeHtml } from '../src/html.js';
import { renderBody, withOptOut, asksToStop } from '../src/body.js';
import { renderMerge, malformedMerge, mergeFieldsUsed } from '../src/merge.js';
import { parseAddressList, normEmail, formatAddress } from '../src/address.js';
import { checkMessage } from '../src/limits.js';
import { addLeads, normLead } from '../src/leads.js';
import { ruleLabel, parseReturnDate, companyDomainOf, normFact, pipelineCounts } from '../src/replies.js';
import { verifyEmails, suggestDomain, inHouseVerdict, parseForVerify, mergeDeep } from '../src/verify.js';
import { normMailboxConnect, mailboxKind, mailboxCeilingDefault, mailboxDayCap, pickMailbox, normMailboxSettings, connectFailureKind } from '../src/mailbox.js';
import { withHooks } from './helpers.js';

test('MIME round trip: headers, non-ASCII subject and attachment name, a header with a line break is refused', () => {
  const raw = buildMime({ from: { email: 'ann@example.com', name: 'Ann Lée' }, to: [{ email: 'bob@example.net' }], subject: 'Grüße aus Köln', text: 'Hallo', html: '<p>Hallo</p>', attachments: [{ name: 'Résumé.pdf', mime: 'application/pdf', bytes: Buffer.from('x') }], messageId: '<m1@example.com>', boundary: 'BND', date: new Date('2026-01-06T10:00:00Z') });
  const pm = parseMessage(raw);
  assert.equal(decodeWords(pm.headers.get('subject')), 'Grüße aus Köln');
  assert.equal(pm.text, 'Hallo');
  assert.equal(pm.html, '<p>Hallo</p>');
  assert.equal(pm.attachments[0].name, 'Résumé.pdf');
  assert.equal(pm.headers.get('date'), 'Tue, 06 Jan 2026 10:00:00 +0000');
  assert.throws(() => buildMime({ from: 'a@example.net', to: [], subject: 's', headers: { 'X-A': 'x\r\nBcc: e@example.com' } }), /line break/);
  assert.equal(newMessageId('ann@example.com', 'abc'), '<abc@example.com>');
  assert.match(newMessageId('ann@example.com'), /^<[0-9a-f]{32}@example\.com>$/);
  assert.equal(replySubject('Re: Hi'), 'Re: Hi');
  assert.equal(replySubject('Hi'), 'Re: Hi');
});

test('thread headers: the parent is last, brackets are added, junk is refused', () => {
  const r = emailThreadHeaders({ inReplyTo: 'p2@example.com', references: '<p0@example.com>, <p1@example.com> <p2@example.com>' });
  assert.deepEqual(r.headers, { 'In-Reply-To': '<p2@example.com>', References: '<p0@example.com> <p1@example.com> <p2@example.com>' });
  assert.ok(emailThreadHeaders({ inReplyTo: 'not an id' }).error);
  assert.deepEqual(emailThreadHeaders({}), {});
  assert.equal(normalizeMessageId('<a@b>'), '<a@b>');
  assert.equal(replySubjectNote('Re: x'), null);
  assert.ok(replySubjectNote('x'));
});

test('HTML is cut to the allowlist: no script, no image pixel, no style, only safe links', () => {
  const h = sanitizeEmailHtml('<div onclick="x()">Hi <b>there</b><img src="https://t.example/p.gif"><script>steal()</script><a href="javascript:alert(1)">x</a> <a href="https://ok.example/a?b=1&amp;c=2">ok</a><span style="color:red">red</span></div>');
  assert.equal(h, '<p>Hi <b>there</b>x <a href="https://ok.example/a?b=1&amp;c=2">ok</a>red</p>');
  assert.equal(htmlToText('<p>Hi <a href="https://example.org">site</a></p><ul><li>one</li><li>two</li></ul>'), 'Hi site (https://example.org)\n\n- one\n- two');
  assert.deepEqual(renderMergeHtml('<p>Hi {{first_name}}</p>', { first_name: '<b>Bob</b>' }), { ok: true, text: '<p>Hi &lt;b&gt;Bob&lt;/b&gt;</p>' });
});

test('markdown bodies, the opt-out line, and stop words', () => {
  const r = renderBody('Hi **Bob**\n\n- one\n- two\n\n[site](https://example.org) and ![img](https://t.example/p.gif)');
  assert.match(r.html, /<strong>Bob<\/strong>/);
  assert.match(r.html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.doesNotMatch(r.html, /<img/);
  assert.match(r.text, /site \(https:\/\/example\.org\)/);
  assert.equal(withOptOut(withOptOut('Body')), 'Body\n\nIf you would rather not hear from me, reply and say so and I will stop.');
  assert.equal(asksToStop('Please unsubscribe me'), true);
  assert.equal(asksToStop('STOP'), true);
  assert.equal(asksToStop('Sounds great'), false);
});

test('merge fields: never partially filled; malformed braces are caught', () => {
  assert.deepEqual(renderMerge('Hi {{first_name}} at {{company}}', { name: 'Bob Stone', company: '' }), { ok: false, missing: ['company'] });
  assert.deepEqual(renderMerge('Hi {{ FIRST_NAME }}', { name: 'Bob Stone' }), { ok: true, text: 'Hi Bob' });
  assert.equal(malformedMerge('Hi {{first name}}'), '{{first name}}');
  assert.equal(malformedMerge('Hi {{first_name}}'), '');
  assert.deepEqual(mergeFieldsUsed('{{a}} {{b}}', '{{A}}'), ['a', 'b']);
});

test('addresses and the per-provider message check', () => {
  assert.equal(normEmail(' Bob@example.net '), 'bob@example.net');
  assert.equal(normEmail('bob@beta'), '');
  assert.equal(normEmail('a@example.net\r\nBcc: x@example.org'), '');
  const l = parseAddressList('"Lee, Ann" <ann@example.com>; bob@example.net, bob@example.net');
  assert.deepEqual(l.list.map((a) => a.email), ['ann@example.com', 'bob@example.net']);
  assert.equal(l.list[0].name, 'Lee, Ann');
  assert.equal(formatAddress({ email: 'ann@example.com', name: 'Ann "A" Lee' }), '"Ann A Lee" <ann@example.com>');
  assert.equal(checkMessage({ provider: 'outlook', to: 'a@example.net', subject: 'x'.repeat(256), body: 'b' }).ok, false);
  assert.equal(checkMessage({ provider: 'resend', to: Array.from({ length: 51 }, (_, i) => `p${i}@example.com`), subject: 's', body: 'b' }).ok, false);
  assert.equal(checkMessage({ provider: 'gmail', to: 'a@example.net', subject: 's', body: 'b' }).ok, true);
});

test('leads: import never re-opens an unsubscribed person; unknown columns become fields; a fact needs a source', () => {
  let r = addLeads({}, [{ email: 'Ann@example.org', 'First Name': 'Ann', Title: 'CTO', status: 'unsubscribed' }], 1);
  const id = Object.keys(r.leads)[0];
  assert.equal(r.leads[id].fields.title, 'CTO');
  r = addLeads(r.leads, [{ email: 'ann@example.org', status: 'active', company: 'Acme' }], 2);
  assert.equal(r.leads[id].status, 'unsubscribed');
  assert.equal(r.leads[id].company, 'Acme');
  assert.equal(normLead({ email: 'x' }).ok, false);
  assert.equal(normLead({ email: 'a@example.net', timezone: 'Nowhere/Land' }).ok, false);
  assert.equal(normFact({ text: 'Raised a round', url: '' }), null);
  assert.equal(normFact({ text: 'Raised a round', url: 'https://news.example/acme' }).source, 'agent');
});

test('reply labels by rule, return dates, company domains, pipeline counts', () => {
  const now = Date.UTC(2026, 0, 6);
  assert.equal(ruleLabel({ kind: 'reply', text: 'Please remove me from your list' }).label, 'unsubscribe');
  assert.equal(ruleLabel({ kind: 'reply', text: 'Not interested, thanks' }).label, 'not_interested');
  assert.equal(ruleLabel({ kind: 'reply', text: 'Sounds good, let\'s talk next week' }).label, 'interested');
  assert.equal(ruleLabel({ kind: 'reply', text: 'I am no longer with the company. Please contact jo@example.org' }).referral, 'jo@example.org');
  const ooo = ruleLabel({ kind: 'reply', subject: 'Out of office', text: 'I will be back on 12 January.', at: now }, { now });
  assert.equal(ooo.label, 'out_of_office');
  assert.equal(new Date(ooo.resumeAt).toISOString(), '2026-01-13T09:00:00.000Z');
  assert.equal(ruleLabel({ kind: 'reply', text: 'Hmm, can you clarify what you mean by the second point in more detail please?'.repeat(8) }), null, 'ambiguous: left for a model or a person');
  assert.equal(new Date(parseReturnDate('back on Monday', Date.UTC(2026, 0, 7))).toISOString(), '2026-01-12T00:00:00.000Z');
  const GM = ['a', 'gmail.com'].join('@');
  assert.equal(companyDomainOf({ email: GM }), '');
  assert.equal(companyDomainOf({ email: GM, fields: { website: 'https://www.example.org/about' } }), 'example.org');
  const p = pipelineCounts([{ id: 's1', name: 'S', enrollments: { a: { leadId: 'a', sent: [{}] }, b: { leadId: 'b', sent: [], status: 'replied' } } }], {}, [{ seqId: 's1', leadId: 'a', label: 'interested', at: 1 }]);
  assert.deepEqual([p[0].contacted, p[0].replied, p[0].labels.interested, p[0].unlabelled], [1, 2, 1, 1]);
});

test('verification: syntax, typos, roles, DNS, and a FULL mailbox is risky (never invalid); the deep check goes through billing', async () => {
  assert.equal(parseForVerify('a..b@example.com').problem, 'has a misplaced dot before the @');
  assert.deepEqual(suggestDomain('gmial.com'), { domain: 'gmail.com', known: true });
  assert.equal(inHouseVerdict(parseForVerify('noreply@example.org'), { dns: { mail: 'yes' } }).status, 'invalid');
  assert.equal(inHouseVerdict(parseForVerify('sales@example.org'), { dns: { mail: 'yes' } }).status, 'risky');
  assert.equal(mergeDeep({ status: 'valid', reason: '' }, { settled: true, status: 'invalid', reason: 'mailbox_full: The mailbox is full' }).status, 'risky');
  assert.equal(mergeDeep({ status: 'valid', reason: '' }, { settled: true, status: 'invalid', mailboxFull: true }).mailbox, 'full');
  const billing = [];
  const err = (code) => Object.assign(new Error(code), { code });
  await withHooks({ billing: { reserve: async (q) => { billing.push(['reserve', q.op, q.units]); return { ok: true, holdId: 'h1' }; }, settle: async (id, n) => { billing.push(['settle', id, n]); }, release: async (id) => { billing.push(['release', id]); } } }, async () => {
    const r = await verifyEmails(['ann@example.org', 'ANN@example.org', 'bad@example.net', 'oops', 'full@example.org'], {
      resolveMx: async (d) => { if (d === 'example.org') return [{ exchange: 'mx.acme.io', priority: 10 }]; throw err('ENOTFOUND'); },
      resolveHost: async () => { throw err('ENOTFOUND'); },
      deep: async (e) => (e === 'full@example.org' ? { settled: true, status: 'invalid', reason: '552 5.2.2 mailbox full' } : { settled: true, status: 'valid', reason: 'The mailbox exists.' }),
    });
    const by = Object.fromEntries(r.results.map((x) => [x.email, x.status]));
    assert.deepEqual(by, { 'ann@example.org': 'valid', 'bad@example.net': 'invalid', oops: 'invalid', 'full@example.org': 'risky' });
    assert.equal(r.duplicates[0].email, 'ann@example.org');
  });
  assert.deepEqual(billing, [['reserve', 'email.verify.deep', { checks: 2 }], ['settle', 'h1', { units: { checks: 2 } }]]);
});

test('mailboxes: presets, refusing Outlook passwords, kinds and ceilings, warm-up, rotation', () => {
  const c = normMailboxConnect({ email: 'Ann@example.org', password: 'app-pass', preset: 'google' });
  assert.deepEqual([c.ok, c.conn.smtp.host, c.conn.imap.port, c.conn.username], [true, 'smtp.gmail.com', 993, 'ann@example.org']);
  assert.equal(normMailboxConnect({ email: 'a@example.net', password: 'x', preset: 'outlook' }).oauth, 'outlook');
  assert.equal(normMailboxConnect({ email: 'a@example.net', password: 'x', preset: 'other', smtpHost: 'mail.b.com', smtpPort: 25, imapHost: 'mail.b.com', imapPort: 993 }).ok, false, 'port 25 is not a submission port');
  assert.equal(mailboxKind({ provider: 'smtp', address: ['a', 'gmail.com'].join('@') }).id, 'gmail');
  assert.equal(mailboxKind({ provider: 'smtp', address: 'a@example.org', preset: 'google' }).id, 'google_workspace');
  assert.equal(mailboxCeilingDefault('google_workspace', 400), 400);
  assert.equal(mailboxCeilingDefault('yahoo'), 200);
  const st = normMailboxSettings({ dailyCap: 100, ramp: { start: 10, days: 10 } }, {}, { capMax: 400, now: 1_000_000 }).settings;
  assert.equal(mailboxDayCap(st, 1_000_000 + 5 * 86_400_000).cap, 55);
  assert.equal(normMailboxSettings({ dailyCap: 5000 }, {}, { capMax: 400 }).ok, false);
  assert.equal(pickMailbox([{ key: 'a', remaining: 5 }, { key: 'b', remaining: 9 }, { key: 'c', remaining: 0 }]), 'b');
  assert.equal(pickMailbox([{ key: 'a', remaining: 0 }]), null);
  assert.equal(connectFailureKind({ kind: 'auth', message: '534-5.7.9 Application-specific password required' }), 'app_password');
  assert.equal(connectFailureKind({ kind: 'timeout' }), 'unreachable');
});
