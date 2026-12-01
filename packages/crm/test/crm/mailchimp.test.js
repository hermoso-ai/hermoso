import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMailchimpClient, subscriberHash, mailchimpDataCenter, mailchimpKeyRefusal, mailchimpUpsertMember, mailchimpSetTags,
  mailchimpAllMembers, mailchimpGetMember, mailchimpAddEvent, mailchimpArchiveMember, mailchimpAudiences, mailchimpScrub,
} from '../../src/crm/adapters/mailchimp.js';
import { fakeFetch } from './fake-fetch.js';

const KEY = ['0123456789abcdef0123456789abcdef', 'us8'].join('-'); // a fake key assembled at runtime
const HASH = '55502f40dc8b7c769880b10874abc9d0';

test('the subscriber hash is the md5 of the lower-cased email', () => {
  assert.equal(subscriberHash('test@example.com'), HASH);
  assert.equal(subscriberHash('  TEST@Example.com '), HASH);
});

test('the data center comes from the key; bad keys are refused before any call', () => {
  assert.equal(mailchimpDataCenter(KEY), 'us8');
  assert.equal(mailchimpDataCenter('abc', 'https://us21.admin.mailchimp.com/'), 'us21');
  assert.match(mailchimpKeyRefusal('0123456789abcdef0123456789abcdef'), /no data center/);
  assert.match(mailchimpKeyRefusal(''), /Paste a Mailchimp API key/);
  assert.throws(() => createMailchimpClient({ apiKey: 'short' }), /does not look like/);
  assert.equal(mailchimpScrub(`key ${KEY} leaked`, ''), 'key [key] leaked');
});

test('a member upsert is a PUT on the hash, Basic-authenticated, transactional unless consent was collected', async () => {
  const fetch = fakeFetch([
    { method: 'PUT', match: new RegExp(`^https://us8\\.api\\.mailchimp\\.com/3\\.0/lists/abc123/members/${HASH}\\?skip_merge_validation=true$`), reply: (call) => ({ body: { id: HASH, email_address: call.body.email_address, status: call.body.status_if_new, merge_fields: call.body.merge_fields } }) },
    { method: 'POST', match: new RegExp(`/members/${HASH}/tags$`), reply: { status: 204 } },
  ]);
  const c = createMailchimpClient({ apiKey: KEY, fetch });
  const r = await mailchimpUpsertMember(c, { audienceId: 'abc123', email: 'Test@Example.com', firstName: 'Ann', mergeFields: { PHONE: '+1' }, tags: ['lead', 'meta'] });
  assert.equal(r.status, 'transactional');
  const put = fetch.calls[0];
  assert.equal(put.headers.authorization, `Basic ${Buffer.from(`crm:${KEY}`).toString('base64')}`);
  assert.deepEqual(put.body, { email_address: 'test@example.com', status_if_new: 'transactional', merge_fields: { PHONE: '+1', FNAME: 'Ann' } });
  assert.deepEqual(fetch.calls[1].body, { tags: [{ name: 'lead', status: 'active' }, { name: 'meta', status: 'active' }] });
  await mailchimpUpsertMember(c, { audienceId: 'abc123', email: 'test@example.com', consented: true });
  assert.equal(fetch.calls[2].body.status_if_new, 'subscribed');
  await assert.rejects(mailchimpUpsertMember(c, { audienceId: 'abc123', email: 'nope' }), /Not an email/);
  await assert.rejects(mailchimpUpsertMember(c, { audienceId: 'bad id!', email: 'a@example.org' }), /audienceId is required/);
});

test('tags add and remove in one call; events validate their name', async () => {
  const fetch = fakeFetch([{ method: 'POST', match: /\/tags$|\/events$/, reply: { status: 204 } }]);
  const c = createMailchimpClient({ apiKey: KEY, fetch });
  const t = await mailchimpSetTags(c, { audienceId: 'a1', email: 'test@example.com', add: ['vip'], remove: ['cold'] });
  assert.deepEqual(t, { added: ['vip'], removed: ['cold'] });
  assert.deepEqual(fetch.calls[0].body.tags, [{ name: 'vip', status: 'active' }, { name: 'cold', status: 'inactive' }]);
  await mailchimpAddEvent(c, { audienceId: 'a1', email: 'test@example.com', name: 'lead_qualified', properties: { value: 10 }, occurredAt: '2026-11-25T10:00:00Z' });
  assert.deepEqual(fetch.calls[1].body, { name: 'lead_qualified', properties: { value: '10' }, occurred_at: '2026-11-25T10:00:00.000Z', is_syncing: false });
  await assert.rejects(mailchimpAddEvent(c, { audienceId: 'a1', email: 'test@example.com', name: 'x' }), /2 to 30/);
  await assert.rejects(mailchimpSetTags(c, { audienceId: 'a1', email: 'test@example.com' }), /at least one tag/);
});

test('members are paged by offset until the total is read', async () => {
  const fetch = fakeFetch([{ method: 'GET', match: /\/lists\/a1\/members\?/, reply: (call) => {
    const off = Number(call.u.searchParams.get('offset'));
    const n = off === 0 ? 1000 : 500;
    return { body: { total_items: 1500, members: Array.from({ length: n }, (_, i) => ({ id: `${off + i}`, email_address: `m${off + i}@example.com`, status: 'subscribed', tags: [{ name: 't' }] })) } };
  } }]);
  const r = await mailchimpAllMembers(createMailchimpClient({ apiKey: KEY, fetch }), { audienceId: 'a1', status: 'subscribed' });
  assert.equal(r.members.length, 1500);
  assert.equal(r.capped, false);
  assert.deepEqual(fetch.calls.map((x) => [x.u.searchParams.get('offset'), x.u.searchParams.get('count'), x.u.searchParams.get('status')]), [['0', '1000', 'subscribed'], ['1000', '1000', 'subscribed']]);
  assert.deepEqual(r.members[0].tags, ['t']);
});

test('errors: 401 says reconnect, 429 is the connection limit, 404 on a member read is "not there"', async () => {
  const fetch = fakeFetch([
    { match: /\/lists\?/, times: 1, reply: { status: 401, body: { title: 'API Key Invalid', detail: `Your API key ${KEY} may be invalid` } } },
    { match: /\/lists\?/, reply: { status: 429, body: { title: 'Too Many Requests' } } },
    { match: /\/members\//, reply: { status: 404, body: { title: 'Resource Not Found' } } },
  ]);
  const c = createMailchimpClient({ apiKey: KEY, fetch });
  await assert.rejects(mailchimpAudiences(c), (e) => e.status === 401 && e.reconnect === true && !e.message.includes(KEY));
  await assert.rejects(mailchimpAudiences(c), (e) => e.status === 429 && /10 at a time/.test(e.message));
  assert.equal(await mailchimpGetMember(c, { audienceId: 'a1', email: 'gone@example.org' }), null);
  await assert.rejects(mailchimpArchiveMember(c, { audienceId: 'a1', email: 'gone@example.org' }), (e) => e.status === 404);
});
