import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createKlaviyoClient, klaviyoKeyRefusal, klaviyoUpsertProfile, klaviyoAddToList, klaviyoAllProfiles, klaviyoFindProfile,
  klaviyoCreateEvent, klaviyoLists, klaviyoError, KLAVIYO_REVISION,
} from '../../src/crm/adapters/klaviyo.js';
import { fakeFetch } from './fake-fetch.js';

const KEY = 'pk_0123456789abcdef0123';

test('a public key or a malformed key is refused before any call', () => {
  assert.match(klaviyoKeyRefusal('AbC123'), /PUBLIC key/);
  assert.match(klaviyoKeyRefusal('sk_live_x'), /starts with pk_/);
  assert.equal(klaviyoKeyRefusal(KEY), null);
  assert.throws(() => createKlaviyoClient({ apiKey: 'nope' }), /private API key/);
});

test('a profile upsert is a JSON:API profile-import with the key and the pinned revision', async () => {
  const fetch = fakeFetch([{ method: 'POST', match: /^https:\/\/a\.klaviyo\.com\/api\/profile-import$/, reply: (call) => ({ status: 201, body: { data: { type: 'profile', id: 'P1', attributes: call.body.data.attributes } } }) }]);
  const r = await klaviyoUpsertProfile(createKlaviyoClient({ apiKey: KEY, fetch }), { email: ' Ann@Example.com ', firstName: 'Ann', organization: 'Acme', properties: { source: 'meta' } });
  assert.equal(r.id, 'P1');
  assert.equal(r.profile.email, 'ann@example.com');
  const call = fetch.calls[0];
  assert.equal(call.headers.authorization, `Klaviyo-API-Key ${KEY}`);
  assert.equal(call.headers.revision, KLAVIYO_REVISION);
  assert.equal(call.headers['content-type'], 'application/vnd.api+json');
  assert.deepEqual(call.body, { data: { type: 'profile', attributes: { email: 'ann@example.com', first_name: 'Ann', organization: 'Acme', properties: { source: 'meta' } } } });
});

test('adding to a list goes 1,000 profiles a call', async () => {
  const fetch = fakeFetch([{ method: 'POST', match: /\/api\/lists\/L1\/relationships\/profiles$/, reply: { status: 204 } }]);
  const ids = Array.from({ length: 2500 }, (_, i) => `p${i}`);
  const r = await klaviyoAddToList(createKlaviyoClient({ apiKey: KEY, fetch }), 'L1', [...ids, 'p0']);
  assert.equal(r.added, 2500);
  assert.deepEqual(fetch.calls.map((x) => x.body.data.length), [1000, 1000, 500]);
  assert.deepEqual(fetch.calls[0].body.data[0], { type: 'profile', id: 'p0' });
});

test('profiles are paged by the cursor in links.next and filtered by email', async () => {
  const fetch = fakeFetch([{ method: 'GET', match: /\/api\/profiles\?/, reply: (call) => {
    const cur = call.u.searchParams.get('page[cursor]');
    return cur
      ? { body: { data: [{ id: 'P3', attributes: { email: 'c@example.com' } }], links: { next: null } } }
      : { body: { data: [{ id: 'P1', attributes: { email: 'a@example.com' } }, { id: 'P2', attributes: { email: 'b@example.com' } }], links: { next: 'https://a.klaviyo.com/api/profiles?page%5Bcursor%5D=CUR2' } } };
  } }]);
  const c = createKlaviyoClient({ apiKey: KEY, fetch });
  const all = await klaviyoAllProfiles(c, { updatedSince: '2026-11-01' });
  assert.deepEqual(all.profiles.map((p) => p.id), ['P1', 'P2', 'P3']);
  assert.equal(fetch.calls[1].u.searchParams.get('page[cursor]'), 'CUR2');
  assert.equal(fetch.calls[0].u.searchParams.get('filter'), 'greater-than(updated,2026-11-01T00:00:00.000Z)');
  await klaviyoFindProfile(c, 'Q"x@example.org');
  assert.equal(fetch.calls[2].u.searchParams.get('filter'), 'equals(email,"q\\"x@example.org")');
});

test('an event names its metric and profile; value and unique id ride along', async () => {
  const fetch = fakeFetch([{ method: 'POST', match: /\/api\/events$/, reply: { status: 202 } }]);
  const r = await klaviyoCreateEvent(createKlaviyoClient({ apiKey: KEY, fetch }), { email: 'a@example.com', metric: 'Lead Qualified', properties: { form: 'spring' }, value: '49.5', valueCurrency: 'eur', time: '2026-11-25T10:00:00Z', uniqueId: 'meta:123' });
  assert.equal(r.recorded, true);
  assert.deepEqual(fetch.calls[0].body, { data: { type: 'event', attributes: {
    properties: { form: 'spring' }, metric: { data: { type: 'metric', attributes: { name: 'Lead Qualified' } } },
    profile: { data: { type: 'profile', attributes: { email: 'a@example.com' } } }, value: 49.5, value_currency: 'EUR', time: '2026-11-25T10:00:00.000Z', unique_id: 'meta:123',
  } } });
  await assert.rejects(klaviyoCreateEvent(createKlaviyoClient({ apiKey: KEY, fetch }), { email: 'a@example.com' }), /metric is its name/);
});

test('errors: a missing scope is named with its key-screen row, 429 carries Retry-After, 401 says reconnect', async () => {
  const fetch = fakeFetch([
    { match: /\/api\/lists\?/, times: 1, reply: { status: 403, body: { errors: [{ code: 'permission_denied', detail: 'You do not have permission' }] } } },
    { match: /\/api\/lists\?/, times: 1, reply: { status: 429, headers: { 'Retry-After': '12' }, body: { errors: [{ detail: 'throttled' }] } } },
    { match: /\/api\/lists\?/, reply: { status: 401, body: { errors: [{ code: 'not_authenticated', detail: `bad key ${KEY}` }] } } },
  ]);
  const c = createKlaviyoClient({ apiKey: KEY, fetch });
  await assert.rejects(klaviyoLists(c, {}), (e) => e.status === 403 && /lists:read scope \(List: Read Access/.test(e.message));
  await assert.rejects(klaviyoLists(c, {}), (e) => e.status === 429 && e.retryAfter === 12 && /12 seconds/.test(e.message));
  await assert.rejects(klaviyoLists(c, {}), (e) => e.status === 401 && e.reconnect === true);
  assert.equal(klaviyoError({ status: 409, data: { errors: [{ detail: 'dup', meta: { duplicate_profile_id: 'P9' } }] } }).duplicateProfileId, 'P9');
});

test('lists carry profile counts read one by one, and a failed count stays unknown', async () => {
  const fetch = fakeFetch([
    { match: /\/api\/lists\?/, reply: { body: { data: [{ id: 'L1', attributes: { name: 'Leads' } }, { id: 'L2', attributes: { name: 'VIP' } }], links: { next: null } } } },
    { match: /\/api\/lists\/L1\?/, reply: { body: { data: { attributes: { profile_count: 42 } } } } },
    { match: /\/api\/lists\/L2\?/, reply: { status: 500, body: {} } },
  ]);
  const r = await klaviyoLists(createKlaviyoClient({ apiKey: KEY, fetch }), { name: 'Leads' });
  assert.deepEqual(r.lists.map((l) => l.profileCount), [42, null]);
  assert.equal(fetch.calls[0].u.searchParams.get('filter'), 'equals(name,"Leads")');
});
