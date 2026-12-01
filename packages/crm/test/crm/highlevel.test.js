import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHighLevelClient, highlevelSearchContacts, highlevelUpsertContact, highlevelLogActivity, highlevelUpdateOpportunity,
  highlevelListOpportunities, hlContactBody, hlOppSearchParams, hlScopeGap, HL_API_VERSION,
} from '../../src/crm/adapters/highlevel.js';
import { fakeFetch } from './fake-fetch.js';

const base = { locationId: 'LOC1', userId: 'U1' };

test('every call carries the bearer and the Version header; an exact lookup uses the duplicate search', async () => {
  const fetch = fakeFetch([{ method: 'GET', match: /\/contacts\/search\/duplicate\?/, reply: { body: { contact: { id: 'C1', email: 'a@example.com', firstName: 'Ann' } } } }]);
  const c = createHighLevelClient({ ...base, accessToken: 'tok', fetch });
  const r = await highlevelSearchContacts(c, { email: 'A@example.com' });
  assert.equal(r.contacts[0].id, 'C1');
  const call = fetch.calls[0];
  assert.equal(call.headers.authorization, 'Bearer tok');
  assert.equal(call.headers.Version, HL_API_VERSION);
  assert.equal(call.u.searchParams.get('locationId'), 'LOC1');
  assert.equal(call.u.searchParams.get('email'), 'a@example.com');
});

test('a rotated refresh token is persisted BEFORE the new access token is used', async () => {
  const order = [];
  const fetch = fakeFetch([
    { method: 'POST', match: /\/contacts\/search$/, times: 1, reply: () => { order.push('401'); return { status: 401, body: { message: 'Invalid JWT' } }; } },
    { method: 'POST', match: /\/oauth\/token$/, reply: () => { order.push('refresh'); return { body: { access_token: 'tok2', refresh_token: 'ref2', expires_in: 86399 } }; } },
    { method: 'POST', match: /\/contacts\/search$/, reply: (call) => { order.push(`retry ${call.headers.authorization}`); return { body: { contacts: [], total: 0 } }; } },
  ]);
  const c = createHighLevelClient({ ...base, accessToken: 'tok1', refreshToken: 'ref1', clientId: 'cid', clientSecret: 'cs', fetch, onTokens: async (p) => { order.push(`persist ${p.refreshToken}`); } });
  const r = await highlevelSearchContacts(c, { q: 'ann', limit: 5 });
  assert.deepEqual(r.contacts, []);
  assert.deepEqual(order, ['401', 'refresh', 'persist ref2', 'retry Bearer tok2']);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(fetch.calls[1].rawBody)), { client_id: 'cid', client_secret: 'cs', grant_type: 'refresh_token', refresh_token: 'ref1', user_type: 'Location' });
  assert.deepEqual(fetch.calls[0].body, { locationId: 'LOC1', pageLimit: 5, page: 1, query: 'ann' });
});

test('a renewal without a new refresh token is refused rather than stored', async () => {
  const fetch = fakeFetch([
    { match: /\/contacts\/C1$/, reply: { status: 401, body: {} } },
    { match: /\/oauth\/token$/, reply: { body: { access_token: 'tok2' } } },
  ]);
  const c = createHighLevelClient({ ...base, accessToken: 'tok1', refreshToken: 'ref1', clientId: 'cid', clientSecret: 'cs', fetch });
  await assert.rejects(c.api('GET', '/contacts/C1'), (e) => e.code === 'HL_NO_ROTATED_REFRESH' && e.reconnect === true);
  assert.equal(fetch.calls.length, 2);
});

test('a missing scope is refused by name before any call', async () => {
  const fetch = fakeFetch([]);
  const c = createHighLevelClient({ ...base, accessToken: 't', scopes: ['contacts.readonly'], fetch });
  await assert.rejects(highlevelUpdateOpportunity(c, 'O1', { status: 'won' }), (e) => e.code === 'highlevel_scope_missing' && e.scope === 'opportunities.write');
  assert.equal(fetch.calls.length, 0);
  assert.equal(hlScopeGap('get_contact', []), '');
});

test('upsert: an exact match is updated (company dropped), otherwise created; both read back', async () => {
  const fetch = fakeFetch([
    { match: /duplicate\?.*email=a%40example\.com/, reply: { body: { contact: { id: 'C1', email: 'a@example.com' } } } },
    { match: /duplicate\?.*email=new%40example\.com/, reply: { body: {} } },
    { method: 'PUT', match: /\/contacts\/C1$/, reply: { body: { succeded: true } } },
    { method: 'POST', match: /\/contacts\/$/, reply: { status: 201, body: { contact: { id: 'C2' } } } },
    { method: 'GET', match: /\/contacts\/C1$/, reply: { body: { contact: { id: 'C1', email: 'a@example.com', tags: ['lead:meta'] } } } },
    { method: 'GET', match: /\/contacts\/C2$/, reply: { body: { contact: { id: 'C2', email: 'new@example.com', companyName: 'Acme' } } } },
  ]);
  const c = createHighLevelClient({ ...base, accessToken: 't', fetch });
  const u = await highlevelUpsertContact(c, { email: 'a@example.com', company: 'Acme', tags: ['lead:meta'] });
  assert.equal(u.action, 'updated');
  assert.deepEqual(fetch.calls.find((x) => x.method === 'PUT').body, { email: 'a@example.com', tags: ['lead:meta'] });
  const n = await highlevelUpsertContact(c, { email: 'new@example.com', company: 'Acme' });
  assert.equal(n.action, 'created');
  assert.deepEqual(fetch.calls.find((x) => x.method === 'POST').body, { email: 'new@example.com', companyName: 'Acme', locationId: 'LOC1' });
  assert.equal(n.contact.company, 'Acme');
});

test('bodies and params refuse what HighLevel cannot do', () => {
  assert.match(hlContactBody({ company: 'X' }, { create: false }).error, /company name/);
  assert.match(hlContactBody({}, { create: true }).error, /at least an email/);
  assert.deepEqual(hlContactBody({ fields: { abcdefghijklmnop: 1, 'contact.size': 'L' } }).body.customFields, [{ id: 'abcdefghijklmnop', field_value: 1 }, { key: 'size', field_value: 'L' }]);
  assert.match(hlOppSearchParams({ updatedSince: '2026-01-01' }).error, /cannot list opportunities by when/);
  assert.match(hlOppSearchParams({ limit: 500 }).error, /limit/);
});

test('activities: a task is a task, anything else is a note headed by its subject; opportunities page and update', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /\/contacts\/C1\/tasks$/, reply: { status: 201, body: { task: { id: 'T1' } } } },
    { method: 'POST', match: /\/contacts\/C1\/notes$/, reply: { status: 201, body: { note: { id: 'N1' } } } },
    { method: 'GET', match: /\/opportunities\/search\?/, reply: { body: { opportunities: [{ id: 'O1', name: 'Deal', status: 'open', monetaryValue: 100 }], meta: { total: 45 } } } },
    { method: 'PUT', match: /\/opportunities\/O1$/, reply: { body: {} } },
    { method: 'GET', match: /\/opportunities\/O1$/, reply: { body: { opportunity: { id: 'O1', name: 'Deal', status: 'won', monetaryValue: 250 } } } },
  ]);
  const c = createHighLevelClient({ ...base, accessToken: 't', fetch });
  await highlevelLogActivity(c, { contactId: 'C1', type: 'task', body: 'Call back', dueAt: '2026-11-28T17:00:00Z', subject: 'Follow up' });
  assert.deepEqual(fetch.calls[0].body, { title: 'Follow up', body: 'Call back', dueDate: '2026-11-28T17:00:00.000Z', completed: false });
  const note = await highlevelLogActivity(c, { contactId: 'C1', channel: 'whatsapp', direction: 'inbound', body: 'Asked about price' });
  assert.equal(note.id, 'N1');
  assert.equal(fetch.calls[1].body.body, 'WhatsApp activity (inbound)\nAsked about price');
  assert.equal(fetch.calls[1].body.userId, 'U1');
  const l = await highlevelListOpportunities(c, { status: 'open', limit: 20 });
  assert.equal(l.nextPage, 2);
  assert.equal(fetch.calls[2].u.searchParams.get('location_id'), 'LOC1');
  const u = await highlevelUpdateOpportunity(c, 'O1', { status: 'won', amount: 250 });
  assert.equal(u.opportunity.amount, 250);
  assert.deepEqual(fetch.calls[3].body, { status: 'won', monetaryValue: 250 });
});
