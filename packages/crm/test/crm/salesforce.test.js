import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSalesforceClient, sfList, sfQuery, sfCreate, sfUpsertPerson, sfUpsertByExternalId, sfDelete, sfError, sfBody, soqlStr,
  soqlLikeContains, sfInstanceOk, sfTokenConfig, sfLogActivity, sfDescribe,
} from '../../src/crm/adapters/salesforce.js';
import { fakeFetch } from './fake-fetch.js';

const INST = 'https://acme.my.salesforce.com';
const q = (call) => call.u.searchParams.get('q');
const client = (fetch, extra = {}) => createSalesforceClient({ instanceUrl: INST, accessToken: 'at-1', fetch, ...extra });

test('SOQL literals are escaped and field names validated before a query is built', () => {
  assert.equal(soqlStr("o'brien\\x"), "'o\\'brien\\\\x'");
  assert.equal(soqlLikeContains('50%_off'), "'%50\\%\\_off%'");
  assert.throws(() => sfBody('contact', { fields: { 'Bad Name': 1 } }), /not a field API name/);
  assert.throws(() => sfBody('contact', { company: 'Acme' }), /takes its company from its account/);
  assert.deepEqual(sfBody('lead', { email: 'a@example.com', lastName: 'Lee' }, { forCreate: true }), { Email: 'a@example.com', LastName: 'Lee', Company: '[not provided]' });
  assert.throws(() => sfBody('opportunity', { name: 'X' }, { forCreate: true }), /needs StageName, CloseDate/);
  assert.equal(sfInstanceOk('https://acme.my.salesforce.com'), true);
  assert.equal(sfInstanceOk('https://evil.example.com'), false);
  assert.throws(() => createSalesforceClient({ instanceUrl: 'https://evil.example.com', accessToken: 'x' }), /instanceUrl/);
});

test('an expired session is refreshed at the login host, the new instance URL is followed and persisted', async () => {
  const saved = [];
  const fetch = fakeFetch([
    { method: 'GET', match: /^https:\/\/acme\.my\.salesforce\.com\/services\/data\/v68\.0\/query/, reply: { status: 401, body: [{ errorCode: 'INVALID_SESSION_ID', message: 'Session expired' }] } },
    { method: 'POST', match: /^https:\/\/test\.salesforce\.com\/services\/oauth2\/token$/, reply: { body: { access_token: 'at-2', instance_url: 'https://acme2.my.salesforce.com', id: 'https://test.salesforce.com/id/00D000000000001AAA/005000000000001AAA' } } },
    { method: 'GET', match: /^https:\/\/acme2\.my\.salesforce\.com\/services\/data\/v68\.0\/query/, reply: (call) => ({ body: { totalSize: 1, done: true, records: [{ Id: '003000000000001AAA', Name: call.headers.authorization }] } }) },
  ]);
  const c = client(fetch, { refreshToken: 'rt', clientId: 'cid', clientSecret: 'cs', env: 'sandbox', onTokens: (t) => saved.push(t) });
  const r = await sfList(c, { object: 'contacts', email: "o'hara@example.com" });
  assert.equal(r.records[0].name, 'Bearer at-2');
  assert.match(q(fetch.calls[0]), /WHERE Email = 'o\\'hara@example\.com' ORDER BY LastModifiedDate DESC LIMIT 25$/);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(fetch.calls[1].rawBody)), { grant_type: 'refresh_token', client_id: 'cid', client_secret: 'cs', refresh_token: 'rt' });
  assert.equal(c.instanceUrl(), 'https://acme2.my.salesforce.com');
  assert.deepEqual(saved[0], { accessToken: 'at-2', refreshToken: 'rt', instanceUrl: 'https://acme2.my.salesforce.com', orgId: '00D000000000001AAA', userId: '005000000000001AAA', env: 'sandbox' });
  assert.equal(sfTokenConfig({ id: 'https://login.salesforce.com/id/00D000000000001/005000000000001' }).env, 'production');
});

test('without a refresh token a 401 says reconnect', async () => {
  const fetch = fakeFetch([{ match: /query/, reply: { status: 401, body: [] } }]);
  await assert.rejects(sfList(client(fetch), { object: 'lead' }), (e) => e.status === 401 && e.reconnect === true);
});

test('sfQuery follows nextRecordsUrl until done', async () => {
  const fetch = fakeFetch([
    { match: /\/query\?q=/, reply: { body: { totalSize: 3, done: false, records: [{ Id: '1' }, { Id: '2' }], nextRecordsUrl: '/services/data/v68.0/query/01gABC-2000' } } },
    { match: /\/query\/01gABC-2000$/, reply: { body: { totalSize: 3, done: true, records: [{ Id: '3' }] } } },
  ]);
  const r = await sfQuery(client(fetch), 'SELECT Id FROM Lead');
  assert.deepEqual(r.records.map((x) => x.Id), ['1', '2', '3']);
  assert.equal(r.capped, false);
  await assert.rejects(sfQuery(client(fetch), 'DELETE FROM Lead'), /starts with SELECT/);
});

test('upsert a person by email: an existing contact is updated, a new person becomes a lead, skip leaves it', async () => {
  const rec = (Id, extra = {}) => ({ Id, Email: 'ann@example.com', LastName: 'Lee', ...extra });
  const fetch = fakeFetch([
    { match: /FROM\+Contact\+WHERE\+Email|FROM%20Contact%20WHERE%20Email/, times: 1, reply: { body: { records: [{ Id: '003000000000009AAA' }] } } },
    { method: 'PATCH', match: /sobjects\/Contact\/003000000000009AAA$/, reply: { status: 204 } },
    { match: /FROM%20Contact%20WHERE%20Id/, reply: { body: { records: [rec('003000000000009AAA', { Phone: '+1' })] } } },
    { match: /FROM%20Contact%20WHERE%20Email/, reply: { body: { records: [] } } },
    { match: /FROM%20Lead%20WHERE%20Email/, reply: { body: { records: [] } } },
    { method: 'POST', match: /sobjects\/Lead\/$/, reply: { status: 201, body: { id: '00Q000000000001AAA', success: true, errors: [] } } },
    { match: /FROM%20Lead%20WHERE%20Id/, reply: { body: { records: [rec('00Q000000000001AAA', { Company: '[not provided]' })] } } },
  ]);
  const c = client(fetch);
  const up = await sfUpsertPerson(c, { email: 'ann@example.com', phone: '+1' });
  assert.equal(up.action, 'updated');
  assert.equal(up.object, 'contact');
  assert.deepEqual(fetch.calls.find((x) => x.method === 'PATCH').body, { Phone: '+1' });
  const made = await sfUpsertPerson(c, { email: 'new@example.com', firstName: 'N' });
  assert.equal(made.action, 'created');
  assert.equal(made.companyDefaulted, true);
  const post = fetch.calls.find((x) => x.method === 'POST');
  assert.deepEqual(post.body, { FirstName: 'N', Email: 'new@example.com', LastName: 'new', Company: '[not provided]' });
});

test('upsert by an external id uses PATCH on the id field and reads back by it', async () => {
  const fetch = fakeFetch([
    { method: 'PATCH', match: /sobjects\/Lead\/Ext_Id__c\/L%2F42$/, reply: { status: 201, body: { id: '00Q000000000002AAA', created: true } } },
    { match: /WHERE%20Ext_Id__c%20%3D%20'L%2F42'/, reply: { body: { records: [{ Id: '00Q000000000002AAA', LastName: 'Lee' }] } } },
  ]);
  const r = await sfUpsertByExternalId(client(fetch), { object: 'lead', externalIdField: 'Ext_Id__c', externalId: 'L/42', lastName: 'Lee', fields: { Ext_Id__c: 'ignored' } });
  assert.equal(r.action, 'created');
  assert.deepEqual(fetch.calls[0].body, { LastName: 'Lee' });
});

test('Salesforce error codes map to statuses with its own words', () => {
  assert.equal(sfError({ status: 400, data: [{ errorCode: 'DUPLICATES_DETECTED', message: 'Use one of these records?' }] }).status, 409);
  assert.equal(sfError({ status: 403, data: [{ errorCode: 'REQUEST_LIMIT_EXCEEDED', message: 'TotalRequests Limit exceeded.' }] }).status, 429);
  assert.equal(sfError({ status: 403, data: [{ errorCode: 'API_DISABLED_FOR_ORG', message: 'x' }] }).status, 403);
  const v = sfError({ status: 400, data: [{ errorCode: 'REQUIRED_FIELD_MISSING', message: 'Required fields are missing', fields: ['LastName'] }] });
  assert.equal(v.status, 400);
  assert.match(v.message, /\(LastName\)/);
  assert.equal(sfError({ status: 503, data: 'down' }).status, 502);
});

test('a create that Salesforce rejects surfaces the reason; delete is a dry run until confirmed', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /sobjects\/Account\/$/, reply: { status: 400, body: [{ errorCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'Website is required' }] } },
    { match: /FROM%20Account%20WHERE%20Id/, times: 1, reply: { body: { records: [{ Id: '001000000000001AAA', Name: 'Acme' }] } } },
  ]);
  const c = client(fetch);
  await assert.rejects(sfCreate(c, { object: 'account', name: 'Acme' }), /Website is required/);
  const dry = await sfDelete(c, { id: '001000000000001AAA' });
  assert.equal(dry.dryRun, true);
  assert.ok(!fetch.calls.some((x) => x.method === 'DELETE'));
  await assert.rejects(sfDelete(c, { object: 'contact', id: '001000000000001AAA' }), /not a contact id/);
});

test('an activity is a completed Task on WhoId for people and WhatId for accounts and deals', async () => {
  const fetch = fakeFetch([
    { method: 'POST', match: /sobjects\/Task\/$/, reply: { status: 201, body: { id: '00T000000000001AAA' } } },
    { match: /FROM%20Task/, reply: { body: { records: [{ Id: '00T000000000001AAA', Subject: 'Call activity (outbound)', Status: 'Completed', ActivityDate: '2026-11-25', WhatId: '006000000000001AAA' }] } } },
    { match: /describe$/, reply: { body: { fields: [{ name: 'StageName', label: 'Stage', type: 'picklist', createable: true, updateable: true, nillable: false, picklistValues: [{ value: 'Prospecting', label: 'Prospecting', active: true }, { value: 'Old', active: false }] }, { name: 'Id', createable: false, updateable: false }] } } },
    { match: /OpportunityStage/, reply: { status: 400, body: [{ errorCode: 'INVALID_TYPE', message: 'no' }] } },
  ]);
  const c = client(fetch);
  const r = await sfLogActivity(c, { recordId: '006000000000001AAA', channel: 'call', direction: 'outbound', body: 'Quoted', occurredAt: '2026-11-25' });
  assert.equal(r.object, 'opportunity');
  assert.deepEqual(fetch.calls[0].body, { Subject: 'Call activity (outbound)', Description: 'Quoted', Status: 'Completed', Priority: 'Normal', ActivityDate: '2026-11-25', WhatId: '006000000000001AAA', TaskSubtype: 'Call' });
  const d = await sfDescribe(c, { object: 'deal' });
  assert.deepEqual(d.required, ['StageName']);
  assert.deepEqual(d.stages, [{ value: 'Prospecting', label: 'Prospecting' }]);
});
