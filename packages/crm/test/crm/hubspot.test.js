import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHubSpotClient, hubspotUpsertContact, hubspotAllContacts, hubspotListContacts, hubspotExistingId, hubspotDealsReport,
  hubspotCreateDeal, hubspotUpdateDeal, hubspotLogActivity, hubspotDealPatch, hubspotListCompanies,
} from '../../src/crm/adapters/hubspot.js';
import { fakeFetch } from './fake-fetch.js';

const contact = (id, email) => ({ id, properties: { email, firstname: 'Ann', lastname: 'Lee', createdate: '2026-11-01' } });

test('a new email is created, sent with the bearer token, and read back', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /\/crm\/v3\/objects\/contacts$/, reply: { status: 201, body: { id: '501' } } },
    { method: 'GET', match: /\/crm\/v3\/objects\/contacts\/501/, reply: { body: contact('501', 'ann@example.com') } },
  ]);
  const c = createHubSpotClient({ accessToken: 'tok-1', fetch });
  const r = await hubspotUpsertContact(c, { email: ' Ann@Example.com ', firstname: 'Ann', hubspotOwnerId: '42', properties: { custom_score: 7, 'Bad Key': 'x' } });
  assert.equal(r.action, 'created');
  assert.equal(r.contact.email, 'ann@example.com');
  const post = fetch.calls[0];
  assert.equal(post.headers.authorization, 'Bearer tok-1');
  assert.deepEqual(post.body, { properties: { email: 'ann@example.com', firstname: 'Ann', custom_score: '7', hubspot_owner_id: '42' } });
  assert.match(fetch.calls[1].u.searchParams.get('properties'), /hs_analytics_source_data_2/);
  await assert.rejects(hubspotUpsertContact(c, { email: 'nope' }), /valid email/);
  await assert.rejects(hubspotUpsertContact(c, { email: 'a@example.com', hubspotOwnerId: 'jo@example.com' }), /owner id/);
});

test('a duplicate email (409 with the existing id) becomes an update of that contact', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /\/contacts$/, reply: { status: 409, body: { status: 'error', message: 'Contact already exists. Existing ID: 777', category: 'CONFLICT' } } },
    { method: 'PATCH', match: /\/contacts\/777$/, reply: { body: { id: '777' } } },
    { method: 'GET', match: /\/contacts\/777/, reply: { body: contact('777', 'ann@example.com') } },
  ]);
  const c = createHubSpotClient({ accessToken: 't', fetch });
  const r = await hubspotUpsertContact(c, { email: 'ann@example.com', phone: '+1 415' });
  assert.equal(r.action, 'updated');
  assert.deepEqual(fetch.calls[1].body, { properties: { phone: '+1 415' } });
  assert.equal(hubspotExistingId({ status: 409, body: { errors: [{ context: { existingId: ['88'] } }] } }), '88');
  assert.equal(hubspotExistingId({ status: 400, body: { message: 'Existing ID: 1' } }), null);
});

test('an expired OAuth token is refreshed once, persisted through onTokens, and the call retried', async () => {
  const saved = [];
  const fetch = fakeFetch([
    { method: 'GET', match: /\/contacts\?/, times: 1, reply: { status: 401, body: { message: 'expired' } } },
    { method: 'POST', match: /\/oauth\/v1\/token$/, reply: { body: { access_token: 'tok-2', refresh_token: 'ref-1', expires_in: 1800 } } },
    { method: 'GET', match: /\/contacts\?/, reply: (call) => ({ body: { results: [contact('1', `${call.headers.authorization}@example.com`)] } }) },
  ]);
  const c = createHubSpotClient({ accessToken: 'tok-1', refreshToken: 'ref-1', clientId: 'cid', clientSecret: 'sec', fetch, onTokens: (t) => saved.push(t) });
  const r = await hubspotListContacts(c, {});
  assert.equal(r.contacts[0].email, 'Bearer tok-2@example.com');
  const tokenCall = fetch.calls[1];
  assert.equal(tokenCall.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(tokenCall.rawBody)), { grant_type: 'refresh_token', client_id: 'cid', client_secret: 'sec', refresh_token: 'ref-1' });
  assert.deepEqual(saved, [{ accessToken: 'tok-2', refreshToken: 'ref-1', expiresIn: 1800 }]);
});

test('a refused refresh says reconnect; a 401 on a private-app token says reconnect too', async () => {
  const dead = fakeFetch([
    { match: /\/contacts\?/, reply: { status: 401, body: {} } },
    { match: /\/oauth\/v1\/token/, reply: { status: 400, body: { status: 'BAD_REFRESH_TOKEN' } } },
  ]);
  await assert.rejects(hubspotListContacts(createHubSpotClient({ accessToken: 'a', refreshToken: 'r', clientId: 'c', clientSecret: 's', fetch: dead }), {}), (e) => e.status === 401 && e.reconnect === true);
  const priv = fakeFetch([{ match: /\/contacts\?/, reply: { status: 401, body: {} } }]);
  await assert.rejects(hubspotListContacts(createHubSpotClient({ accessToken: 'pat', fetch: priv }), {}), (e) => e.reconnect === true);
  assert.equal(priv.calls.length, 1);
});

test('errors map to statuses with HubSpot\'s own field-level words', async () => {
  const fetch = fakeFetch([
    { match: /companies/, times: 1, reply: { status: 429, headers: { 'retry-after': '3' }, body: { message: 'Too many' } } },
    { match: /companies/, times: 1, reply: { status: 400, body: { message: 'Property values were not valid', errors: [{ message: 'A value for firstname must be provided' }] } } },
    { match: /companies/, reply: { status: 403, body: { message: 'MISSING_SCOPES Bearer abc.def' } } },
  ]);
  const c = createHubSpotClient({ accessToken: 't', fetch });
  await assert.rejects(hubspotListCompanies(c, {}), (e) => e.status === 429 && e.retryAfter === 3);
  await assert.rejects(hubspotListCompanies(c, {}), (e) => e.status === 400 && /firstname must be provided/.test(e.message));
  await assert.rejects(hubspotListCompanies(c, {}), (e) => e.status === 403 && !/abc\.def/.test(e.message));
  await assert.rejects(hubspotListCompanies(c, { industry: 'software' }), /internal industry value/);
});

test('pagination follows paging.next.after; search uses wildcard tokens', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /contacts\/search/, times: 1, reply: { body: { results: [contact('1', 'a@example.com')], paging: { next: { after: 'P2' } } } } },
    { method: 'POST', match: /contacts\/search/, reply: (call) => ({ body: { results: [contact('2', `after-${call.body.after}@example.com`)] } }) },
  ]);
  const r = await hubspotAllContacts(createHubSpotClient({ accessToken: 't', fetch }), { search: 'ann' });
  assert.deepEqual(r.contacts.map((x) => x.email), ['a@example.com', 'after-P2@example.com']);
  assert.equal(fetch.calls[0].body.filterGroups[0].filters[0].value, '*ann*');
  assert.equal(fetch.calls[0].body.limit, 100);
});

test('deals: create with a contact association, update refused without the write scope, report rolls up', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /contacts\/search/, reply: { body: { results: [{ id: '9' }] } } },
    { method: 'POST', match: /objects\/deals$/, reply: { status: 201, body: { id: '300' } } },
    { method: 'GET', match: /objects\/deals\/300/, reply: { body: { id: '300', properties: { dealname: 'Big', dealstage: 'appointmentscheduled', amount: '1000', pipeline: 'default' } } } },
    { method: 'PATCH', match: /objects\/deals\/300/, reply: { status: 403, body: { message: 'This app hasn\'t been granted all required scopes' } } },
    { method: 'GET', match: /pipelines\/deals/, reply: { body: { results: [{ id: 'default', label: 'Sales', stages: [{ id: 'won', label: 'Closed won', metadata: { isClosed: 'true', probability: '1.0' } }, { id: 'open', label: 'Open' }] }] } } },
    { method: 'POST', match: /deals\/search/, times: 1, reply: { body: { results: [{ id: '1', properties: { amount: '100', dealstage: 'won', createdate: '2026-10-02', closedate: '2026-10-20', hs_analytics_source: 'PAID_SOCIAL', hs_analytics_source_data_1: 'Facebook', hs_analytics_source_data_2: 'summer' } }], paging: { next: { after: 'n' } } } } },
    { method: 'POST', match: /deals\/search/, reply: { body: { results: [{ id: '2', properties: { amount: '50', dealstage: 'open', createdate: '2026-11-02' } }] } } },
  ]);
  const c = createHubSpotClient({ accessToken: 't', fetch });
  const d = await hubspotCreateDeal(c, { name: 'Big', stage: 'appointmentscheduled', amount: 1000, contact: 'ann@example.com' });
  assert.equal(d.deal.amount, 1000);
  const create = fetch.calls.find((x) => x.method === 'POST' && /objects\/deals$/.test(x.url));
  assert.deepEqual(create.body.associations, [{ to: { id: '9' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 3 }] }]);
  assert.equal(create.body.properties.pipeline, 'default');
  await assert.rejects(hubspotUpdateDeal(c, '300', { stage: 'won' }), (e) => e.code === 'hubspot_deals_write_scope');
  assert.match(hubspotDealPatch({ amount: 5, properties: { amount: '6' } }).error, /given twice/);
  const rep = await hubspotDealsReport(c, { since: '2026-10-01', until: '2026-11-30' });
  assert.equal(rep.totals.deals, 2);
  assert.equal(rep.totals.closedWon, 1);
  assert.equal(rep.totals.closedWonAmount, 100);
  assert.deepEqual(rep.byCampaign[0], { source: 'PAID_SOCIAL', platform: 'Facebook', campaign: 'summer', count: 1, amount: 100 });
  assert.deepEqual(rep.monthly.map((m) => m.month), ['2026-10', '2026-11']);
});

test('an activity is an engagement object associated to the contact and the deal', async () => {
  const fetch = fakeFetch([{ method: 'POST', match: /objects\/calls$/, reply: { status: 201, body: { id: 'e1' } } }]);
  const r = await hubspotLogActivity(createHubSpotClient({ accessToken: 't', fetch }), { contact: '9', dealId: '300', channel: 'call', direction: 'inbound', body: 'Talked pricing', durationMinutes: 5, occurredAt: '2026-11-25T15:00:00Z' });
  assert.equal(r.objectType, 'calls');
  const b = fetch.calls[0].body;
  assert.equal(b.properties.hs_call_direction, 'INBOUND');
  assert.equal(b.properties.hs_call_duration, '300000');
  assert.deepEqual(b.associations.map((a) => a.types[0].associationTypeId), [194, 206]);
});
