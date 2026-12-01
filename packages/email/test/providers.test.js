import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSendgridProvider, createResendProvider, createPostmarkProvider, createMailgunProvider, createSesProvider, createSmtpProvider, createGmailProvider, createOutlookProvider, signV4, createProvider, providerFromCredentials, EmailProviderError } from '../src/providers/index.js';
import { parseMessage } from '../src/mime.js';
import { fakeFetch, json, netError } from './helpers.js';

const MSG = Object.freeze({
  from: 'Ann Lee <ann@example.com>', to: ['bob@example.net', 'Cat <cat@example.test>'], cc: 'dan@example.org', bcc: ['eve@example.test'], replyTo: 'replies@example.com',
  subject: 'Hello there', text: 'Hi Bob', html: '<p>Hi Bob</p>',
  headers: { 'List-Unsubscribe': '<https://example.com/u?t=1>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  attachments: [{ name: 'a.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1') }],
  tags: { campaign: 'seq_1' }, inReplyTo: '<p1@example.com>', references: ['<p0@example.com>', '<p1@example.com>'],
});

test('SendGrid: request shape, tracking off, message id header, error mapping', async () => {
  const fetch = fakeFetch(() => ({ status: 202, body: '', headers: { 'x-message-id': 'sg-123' } }));
  const p = createSendgridProvider({ apiKey: 'SG.test-key-value-1234', fetch });
  const r = await p.send(MSG);
  assert.equal(r.id, 'sg-123');
  const c = fetch.calls[0];
  assert.equal(c.url, 'https://api.sendgrid.com/v3/mail/send');
  assert.equal(c.method, 'POST');
  assert.equal(c.headers.authorization, 'Bearer SG.test-key-value-1234');
  const b = json(c);
  assert.deepEqual(b.personalizations[0].to, [{ email: 'bob@example.net' }, { email: 'cat@example.test', name: 'Cat' }]);
  assert.deepEqual(b.personalizations[0].bcc, [{ email: 'eve@example.test' }]);
  assert.deepEqual(b.from, { email: 'ann@example.com', name: 'Ann Lee' });
  assert.deepEqual(b.reply_to, { email: 'replies@example.com' });
  assert.deepEqual(b.content.map((x) => x.type), ['text/plain', 'text/html'], 'plain text BEFORE html');
  assert.equal(b.headers['List-Unsubscribe'], '<https://example.com/u?t=1>');
  assert.equal(b.headers['In-Reply-To'], '<p1@example.com>');
  assert.equal(b.headers.References, '<p0@example.com> <p1@example.com>');
  assert.deepEqual(b.custom_args, { campaign: 'seq_1' });
  assert.equal(b.tracking_settings.click_tracking.enable, false);
  assert.equal(b.attachments[0].content, Buffer.from('%PDF-1').toString('base64'));

  const bad = createSendgridProvider({ apiKey: 'SG.x', fetch: fakeFetch(() => ({ status: 401, body: { errors: [{ message: 'The provided authorization grant is invalid' }] } })) });
  await assert.rejects(bad.send(MSG), (e) => e instanceof EmailProviderError && e.kind === 'auth' && e.notSent === true && /invalid/.test(e.vendorMessage));
  const rl = createSendgridProvider({ apiKey: 'SG.x', fetch: fakeFetch(() => ({ status: 429, body: { errors: [{ message: 'too many requests' }] } })) });
  await assert.rejects(rl.send(MSG), (e) => e.kind === 'rate_limit' && e.retryable === true);
  const net = createSendgridProvider({ apiKey: 'SG.x', fetch: async () => { throw netError('ECONNREFUSED'); } });
  await assert.rejects(net.send(MSG), (e) => e.kind === 'network' && e.notSent === true);
  const timeout = createSendgridProvider({ apiKey: 'SG.x', fetch: async () => { throw Object.assign(new Error('The operation was aborted'), { name: 'TimeoutError' }); } });
  await assert.rejects(timeout.send(MSG), (e) => e.kind === 'unknown_outcome' && e.unknownOutcome === true && e.notSent === false);
});

test('header injection is refused before any request is made', async () => {
  const fetch = fakeFetch(() => ({ status: 202 }));
  const p = createSendgridProvider({ apiKey: 'SG.x', fetch });
  await assert.rejects(p.send({ ...MSG, headers: { 'X-Note': 'a\r\nBcc: evil@example.com' } }), /line break/);
  await assert.rejects(p.send({ ...MSG, subject: 'a\nb' }), /line break/);
  await assert.rejects(p.send({ ...MSG, to: ['not an address'] }), /cannot be sent to/);
  assert.equal(fetch.calls.length, 0);
});

test('Resend: request shape, Idempotency-Key, tags made safe, error mapping', async () => {
  const fetch = fakeFetch(() => ({ status: 200, body: { id: 're-1' } }));
  const p = createResendProvider({ apiKey: 're_testkey_123456', fetch });
  const r = await p.send({ ...MSG, tags: { 'camp aign': 'seq 1!' } }, { idempotencyKey: 'seq_1:ld_a:0' });
  assert.equal(r.id, 're-1');
  const c = fetch.calls[0];
  assert.equal(c.url, 'https://api.resend.com/emails');
  assert.equal(c.headers['idempotency-key'], 'seq_1:ld_a:0');
  const b = json(c);
  assert.equal(b.from, '"Ann Lee" <ann@example.com>');
  assert.deepEqual(b.to, ['bob@example.net', '"Cat" <cat@example.test>']);
  assert.deepEqual(b.reply_to, ['replies@example.com']);
  assert.deepEqual(b.tags, [{ name: 'camp_aign', value: 'seq_1_' }]);
  assert.equal(b.attachments[0].filename, 'a.pdf');
  assert.equal(b.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  const v = createResendProvider({ apiKey: 're_x', fetch: fakeFetch(() => ({ status: 422, body: { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field' } })) });
  await assert.rejects(v.send(MSG), (e) => e.kind === 'invalid' && e.vendorCode === 'validation_error' && e.notSent);
  const idem = createResendProvider({ apiKey: 're_x', fetch: fakeFetch(() => ({ status: 409, body: { name: 'invalid_idempotent_request', message: 'Same key, different body' } })) });
  await assert.rejects(idem.send(MSG), (e) => e.status === 409 && e.notSent);
});

test('Postmark: request shape, tracking off, inactive recipient (406) is a recipient refusal', async () => {
  const fetch = fakeFetch(() => ({ status: 200, body: { ErrorCode: 0, Message: 'OK', MessageID: 'pm-1' } }));
  const p = createPostmarkProvider({ serverToken: 'pm-token', fetch, stream: 'outreach' });
  assert.equal((await p.send(MSG)).id, 'pm-1');
  const c = fetch.calls[0];
  assert.equal(c.url, 'https://api.postmarkapp.com/email');
  assert.equal(c.headers['x-postmark-server-token'], 'pm-token');
  assert.equal(c.headers.accept, 'application/json');
  const b = json(c);
  assert.equal(b.To, 'bob@example.net, "Cat" <cat@example.test>');
  assert.equal(b.Bcc, 'eve@example.test');
  assert.equal(b.MessageStream, 'outreach');
  assert.equal(b.TrackLinks, 'None');
  assert.ok(b.Headers.some((h) => h.Name === 'In-Reply-To' && h.Value === '<p1@example.com>'));
  assert.deepEqual(b.Metadata, { campaign: 'seq_1' });
  const inactive = createPostmarkProvider({ serverToken: 't', fetch: fakeFetch(() => ({ status: 422, body: { ErrorCode: 406, Message: 'You tried to send to a recipient that has been marked as inactive.' } })) });
  await assert.rejects(inactive.send(MSG), (e) => e.kind === 'recipient' && e.recipients.length === 2 && e.vendorCode === '406');
  const tok = createPostmarkProvider({ serverToken: 't', fetch: fakeFetch(() => ({ status: 401, body: { ErrorCode: 10, Message: 'Bad or missing Server API token.' } })) });
  await assert.rejects(tok.send(MSG), (e) => e.kind === 'auth');
});

test('Mailgun: Basic auth, EU base, form fields, attachment', async () => {
  const fetch = fakeFetch(() => ({ status: 200, body: { id: '<2026.abc@example.com>', message: 'Queued. Thank you.' } }));
  const p = createMailgunProvider({ apiKey: 'key-test-1', domain: 'mg.example.com', region: 'eu', fetch });
  const r = await p.send(MSG);
  assert.equal(r.id, '<2026.abc@example.com>');
  const c = fetch.calls[0];
  assert.equal(c.url, 'https://api.eu.mailgun.net/v3/mg.example.com/messages');
  assert.equal(c.headers.authorization, `Basic ${Buffer.from('api:key-test-1').toString('base64')}`);
  const f = c.body;
  assert.ok(f instanceof FormData);
  assert.deepEqual(f.getAll('to'), ['bob@example.net', '"Cat" <cat@example.test>']);
  assert.equal(f.get('h:Reply-To'), 'replies@example.com');
  assert.equal(f.get('h:List-Unsubscribe'), '<https://example.com/u?t=1>');
  assert.equal(f.get('v:campaign'), 'seq_1');
  assert.equal(f.get('o:tracking'), 'no');
  assert.equal(f.get('attachment').name, 'a.pdf');
  const bad = createMailgunProvider({ apiKey: 'k', domain: 'mg.example.com', fetch: fakeFetch(() => ({ status: 401, body: 'Forbidden', headers: { 'content-type': 'text/plain' } })) });
  await assert.rejects(bad.send(MSG), (e) => e.kind === 'auth');
  assert.throws(() => createMailgunProvider({ apiKey: 'k', domain: 'not a domain' }), /sending domain/);
});

test('SigV4 matches the published AWS test vector (get-vanilla)', () => {
  const h = signV4({ method: 'GET', url: 'https://example.amazonaws.com/', headers: {}, body: '', region: 'us-east-1', service: 'service', credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' }, date: new Date('2015-08-30T12:36:00Z') });
  assert.equal(h.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31');
});

test('Amazon SES v2: signed raw send, Bcc only in Destination, error type mapping', async () => {
  const fetch = fakeFetch(() => ({ status: 200, body: { MessageId: 'ses-1' } }));
  const p = createSesProvider({ region: 'eu-west-1', credentials: { accessKeyId: 'AKID', secretAccessKey: 'SECRET', sessionToken: 'TOKEN' }, fetch, configurationSet: 'outreach', rand: 'fixed', now: () => new Date('2026-01-06T10:00:00Z') });
  const r = await p.send(MSG);
  assert.equal(r.id, 'ses-1');
  assert.equal(r.messageId, '<fixed@example.com>');
  const c = fetch.calls[0];
  assert.equal(c.url, 'https://email.eu-west-1.amazonaws.com/v2/email/outbound-emails');
  assert.match(c.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKID\/20260106\/eu-west-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=[0-9a-f]{64}$/);
  assert.equal(c.headers['x-amz-security-token'], 'TOKEN');
  assert.equal(c.headers.host, undefined, 'fetch sets Host itself');
  const b = json(c);
  assert.deepEqual(b.Destination.BccAddresses, ['eve@example.test']);
  assert.equal(b.ConfigurationSetName, 'outreach');
  const raw = Buffer.from(b.Content.Raw.Data, 'base64').toString('utf8');
  const pm = parseMessage(raw);
  assert.equal(pm.headers.get('bcc'), '', 'no Bcc header in the raw message');
  assert.equal(pm.headers.get('message-id'), '<fixed@example.com>');
  assert.equal(pm.headers.get('in-reply-to'), '<p1@example.com>');
  assert.equal(pm.headers.get('list-unsubscribe-post'), 'List-Unsubscribe=One-Click');
  assert.equal(pm.attachments[0].name, 'a.pdf');
  const sus = createSesProvider({ region: 'us-east-1', credentials: { accessKeyId: 'A', secretAccessKey: 'S' }, fetch: fakeFetch(() => ({ status: 400, body: { message: 'Sending paused for this account' }, headers: { 'content-type': 'application/json', 'x-amzn-errortype': 'SendingPausedException:http://internal/' } })) });
  await assert.rejects(sus.send(MSG), (e) => e.kind === 'blocked' && e.vendorCode === 'SendingPausedException');
  const thr = createSesProvider({ region: 'us-east-1', signer: async () => ({ authorization: 'custom' }), fetch: fakeFetch((call) => { assert.equal(call.headers.authorization, 'custom'); return { status: 429, body: { message: 'Maximum sending rate exceeded.' }, headers: { 'content-type': 'application/json', 'x-amzn-errortype': 'TooManyRequestsException' } }; }) });
  await assert.rejects(thr.send(MSG), (e) => e.kind === 'rate_limit' && e.retryable);
});

test('SMTP: an injected transport gets the envelope (with Bcc) and a raw MIME message (without it)', async () => {
  const seen = [];
  const transport = { sendMail: async (o) => { seen.push(o); return { response: '250 2.0.0 OK queued as ABC123', accepted: o.envelope.to, rejected: [] }; } };
  const p = createSmtpProvider({ transport, rand: 'r1', now: () => new Date('2026-01-06T10:00:00Z') });
  const r = await p.send(MSG);
  assert.equal(r.messageId, '<r1@example.com>');
  assert.deepEqual(seen[0].envelope, { from: 'ann@example.com', to: ['bob@example.net', 'cat@example.test', 'dan@example.org', 'eve@example.test'] });
  const pm = parseMessage(seen[0].raw);
  assert.equal(pm.headers.get('bcc'), '');
  assert.equal(pm.headers.get('subject'), 'Hello there');
  assert.equal(pm.headers.get('references'), '<p0@example.com> <p1@example.com>');
  assert.equal(pm.text, 'Hi Bob');
});

test('SMTP refusals: a full mailbox (452 4.2.2 / 552 5.2.2) is mailbox_full and retryable, 550 5.1.1 is a recipient refusal, EAUTH is auth, a drop after DATA is unknown', async () => {
  const fail = (err) => createSmtpProvider({ transport: { sendMail: async () => { throw err; } } });
  await assert.rejects(fail({ responseCode: 452, response: '452 4.2.2 The recipient\'s inbox is out of storage space', rejected: ['bob@example.net'] }).send(MSG), (e) => e.kind === 'mailbox_full' && e.retryable && e.notSent && e.recipients[0].email === 'bob@example.net');
  await assert.rejects(fail({ responseCode: 552, response: '552-5.2.2 The email account that you tried to reach is over quota' }).send(MSG), (e) => e.kind === 'mailbox_full');
  await assert.rejects(fail({ responseCode: 550, response: '550 5.1.1 The email account that you tried to reach does not exist', rejected: ['bob@example.net'] }).send(MSG), (e) => e.kind === 'recipient' && !e.retryable);
  await assert.rejects(fail({ code: 'EAUTH', message: 'Invalid login: 535 5.7.8 Username and Password not accepted' }).send(MSG), (e) => e.kind === 'auth');
  await assert.rejects(fail({ code: 'ECONNECTION', message: 'connect ECONNREFUSED' }).send(MSG), (e) => e.kind === 'network' && e.notSent);
  await assert.rejects(fail({ code: 'ETIMEDOUT', command: 'DATA', message: 'Timeout' }).send(MSG), (e) => e.kind === 'unknown_outcome' && e.unknownOutcome);
  const partial = createSmtpProvider({ transport: { sendMail: async (o) => ({ accepted: o.envelope.to.slice(1), rejected: ['bob@example.net'], rejectedErrors: [{ recipient: 'bob@example.net', responseCode: 552, response: '552 5.2.2 mailbox full' }] }) } });
  const r = await partial.send(MSG);
  assert.deepEqual(r.rejected, [{ email: 'bob@example.net', kind: 'mailbox_full', reason: '552 5.2.2 mailbox full' }]);
  assert.throws(() => createSmtpProvider({}), /transport/);
});

test('Gmail: multipart upload with the raw message and threadId; quota and rate errors', async () => {
  const fetch = fakeFetch(() => ({ status: 200, body: { id: 'g1', threadId: 't1', labelIds: ['SENT'] } }));
  const p = createGmailProvider({ getAccessToken: async () => 'ya29.token', fetch, rand: 'gm' });
  const r = await p.send(MSG, { threadId: 't1' });
  assert.deepEqual([r.id, r.threadId, r.messageId], ['g1', 't1', '<gm@example.com>']);
  const c = fetch.calls[0];
  assert.equal(c.url, 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart');
  assert.equal(c.headers.authorization, 'Bearer ya29.token');
  assert.match(c.headers['content-type'], /^multipart\/related; boundary=gm_[0-9a-f]+$/);
  const body = Buffer.from(c.body).toString('utf8');
  assert.match(body, /\{"threadId":"t1"\}/);
  assert.match(body, /Content-Type: message\/rfc822/);
  assert.match(body, /Bcc: eve@example.test/, 'Gmail itself strips Bcc from what recipients see');
  const q = createGmailProvider({ accessToken: 't', fetch: fakeFetch(() => ({ status: 429, body: { error: { code: 429, message: 'User-rate limit exceeded', errors: [{ reason: 'userRateLimitExceeded' }] } } })) });
  await assert.rejects(q.send(MSG), (e) => e.kind === 'rate_limit');
  const noId = createGmailProvider({ accessToken: 't', fetch: fakeFetch(() => ({ status: 200, body: {} })) });
  await assert.rejects(noId.send(MSG), (e) => e.unknownOutcome === true);
});

test('Outlook (Graph): draft → onDraft → send → read back; a refused send drops the draft; silence asks the draft', async () => {
  const fetch = fakeFetch((call) => {
    if (call.method === 'POST' && call.url.endsWith('/me/messages')) return { status: 201, body: { id: 'd1', conversationId: 'conv1', isDraft: true } };
    if (call.method === 'POST' && call.url.endsWith('/attachments')) return { status: 201, body: { id: 'att1' } };
    if (call.method === 'POST' && call.url.endsWith('/send')) return { status: 202, body: '' };
    if (call.method === 'GET') return { status: 200, body: { id: 'd1', isDraft: false, conversationId: 'conv1', internetMessageId: '<x@example.net>' } };
    return { status: 500, body: {} };
  });
  const drafts = [];
  const p = createOutlookProvider({ accessToken: 'tok', fetch, readBackWaitMs: 0 });
  const r = await p.send(MSG, { onDraft: (id) => drafts.push(id) });
  assert.deepEqual([r.id, r.readBack, r.messageId, r.conversationId], ['d1', 'sent', '<x@example.net>', 'conv1']);
  assert.deepEqual(drafts, ['d1']);
  const create = json(fetch.calls[0]);
  assert.equal(create.body.contentType, 'HTML');
  assert.deepEqual(create.bccRecipients, [{ emailAddress: { address: 'eve@example.test' } }]);
  assert.equal(fetch.calls[0].headers.prefer, 'IdType="ImmutableId"');
  assert.equal(json(fetch.calls[1])['@odata.type'], '#microsoft.graph.fileAttachment');

  const calls = [];
  const refused = createOutlookProvider({ accessToken: 'tok', readBackWaitMs: 0, fetch: fakeFetch((call) => { calls.push(`${call.method} ${call.url.replace('https://graph.microsoft.com/v1.0', '')}`); if (call.method === 'POST' && call.url.endsWith('/me/messages')) return { status: 201, body: { id: 'd2' } }; if (call.url.endsWith('/send')) return { status: 403, body: { error: { code: 'ErrorSendAsDenied', message: 'not allowed' } } }; return { status: 204, body: '' }; }) });
  await assert.rejects(refused.send({ ...MSG, attachments: [] }), (e) => e.kind === 'auth' && e.notSent);
  assert.ok(calls.includes('DELETE /me/messages/d2'), 'the refused draft is removed');

  const silent = createOutlookProvider({ accessToken: 'tok', readBackWaitMs: 0, fetch: fakeFetch((call) => { if (call.method === 'POST' && call.url.endsWith('/me/messages')) return { status: 201, body: { id: 'd3' } }; if (call.url.endsWith('/send')) throw Object.assign(new Error('aborted'), { name: 'TimeoutError' }); return { status: 404, body: { error: { code: 'ErrorItemNotFound' } } }; }) });
  await assert.rejects(silent.send({ ...MSG, attachments: [] }), (e) => e.unknownOutcome === true, 'silence plus an unreadable draft is "cannot tell", never a re-send');
});

test('createProvider and providerFromCredentials (core credentialStore)', async () => {
  assert.equal(createProvider('resend', { apiKey: 're_x', fetch: () => {} }).name, 'resend');
  assert.throws(() => createProvider('carrier-pigeon'), /Unknown email provider/);
  const store = { get: async (acct, prov) => (acct === 'a1' && prov === 'postmark' ? { serverToken: 'tok' } : null) };
  assert.equal((await providerFromCredentials(store, 'a1', 'postmark')).name, 'postmark');
  await assert.rejects(providerFromCredentials(store, 'a2', 'postmark'), /No postmark credentials/);
});
