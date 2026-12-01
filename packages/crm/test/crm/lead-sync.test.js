import test from 'node:test';
import assert from 'node:assert/strict';
import { setHooks } from '@hermoso/core';
import {
  leadToPerson, normalizeLead, tiktokLead, chatgptLeadNormalize, verifyStandardWebhook, signStandardWebhook, webhookSecretFrom,
  syncLeads, hubspotDestination, salesforceDestination, mailchimpDestination, klaviyoDestination, contactBookDestination,
  leadPlatformsFor, syncConfigFrom, syncSince, syncNextDelayMs, SYNC_OVERLAP_MS,
} from '../../src/crm/lead-sync.js';
import { createHubSpotClient } from '../../src/crm/adapters/hubspot.js';
import { createSalesforceClient } from '../../src/crm/adapters/salesforce.js';
import { createMailchimpClient, subscriberHash } from '../../src/crm/adapters/mailchimp.js';
import { createKlaviyoClient } from '../../src/crm/adapters/klaviyo.js';
import { createContactBook } from '../../src/crm/contacts.js';
import { memoryStore } from '../../src/crm/store.js';
import { fakeFetch, captureAudit } from './fake-fetch.js';

const NOW = Date.UTC(2026, 10, 25, 12);

test('a lead\'s answers become a person whatever the form called its fields', () => {
  const meta = leadToPerson('meta', normalizeLead('meta', { id: 'm1', created_time: '2026-11-24T10:00:00+0000', form_name: 'Spring', field_data: [{ name: 'full_name', values: ['Ann Marie Lee'] }, { name: 'work_email', values: ['ANN@Example.com'] }, { name: 'phone_number', values: ['+1 415'] }] }));
  assert.deepEqual({ ...meta, note: undefined }, { key: 'meta:m1', platform: 'meta', email: 'ann@example.com', firstName: 'Ann', lastName: 'Marie Lee', phone: '+1 415', company: '', note: undefined, synthetic: false });
  assert.equal(meta.note, 'Meta lead form Spring · 2026-11-24');
  const x = leadToPerson('x', normalizeLead('x', { fields: { FIRST_NAME: 'Bo', LAST_NAME: 'Kim', CONTACT: 'bo@example.org', COMPANY_NAME: 'Kimco' }, submittedAt: 1764000000 }));
  assert.equal(x.email, 'bo@example.org');
  assert.equal(x.company, 'Kimco');
  assert.match(x.key, /^x:[0-9a-f]{24}$/);
  const tk = tiktokLead({ 'Lead ID': '77', 'Created Time': '2026-11-20 10:00:00', 'Campaign Name': 'Fall', Email: 'c@example.org' });
  assert.equal(tk.id, '77');
  assert.equal(tk.campaignName, 'Fall');
  assert.equal(tk.answers.Email, 'c@example.org');
  assert.equal('Lead ID' in tk.answers, false);
  assert.match(leadPlatformsFor(['facebook', 'gplus']).why, /"gplus"/);
  assert.deepEqual(leadPlatformsFor('instagram,twitter').platforms, ['meta', 'x']);
});

test('a Standard Webhooks delivery verifies over the raw body and rejects a replay or a wrong secret', () => {
  const secret = webhookSecretFrom(Buffer.alloc(32, 7));
  const body = JSON.stringify({ id: 'ev1', type: 'lead_form.response.created', subscription_id: 'leadsync_a_g1', data: { lead_id: 'L9', form_id: 'F1', responses: [{ field_type: 'email', label: 'Your work address', value: 'd@example.org' }, { field_type: 'multiple_choice', label: 'Budget', option: { label: '5k+' } }] } });
  const ts = String(Math.floor(NOW / 1000));
  const signature = `v1,bogus ${signStandardWebhook({ secret, id: 'msg1', timestamp: ts, body })}`;
  assert.deepEqual(verifyStandardWebhook({ secret, id: 'msg1', timestamp: ts, signature, body, now: NOW }), { ok: true });
  assert.equal(verifyStandardWebhook({ secret, id: 'msg1', timestamp: ts, signature, body: `${body} `, now: NOW }).ok, false);
  assert.match(verifyStandardWebhook({ secret, id: 'msg1', timestamp: ts, signature, body, now: NOW + 600_000 }).why, /replay/);
  assert.match(verifyStandardWebhook({ secret: 'whsec_short', id: 'msg1', timestamp: ts, signature, body, now: NOW }).why, /no signing secret/);
  const lead = chatgptLeadNormalize(JSON.parse(body));
  assert.deepEqual(lead.answers, { 'Your work address': 'd@example.org', email: 'd@example.org', Budget: '5k+' });
  assert.equal(leadToPerson('chatgpt', lead).email, 'd@example.org');
});

test('a sync pushes each lead once, skips synthetic and email-less leads, and audits the run', async () => {
  const events = captureAudit(setHooks);
  const fetch = fakeFetch([
    { method: 'POST', match: /objects\/contacts$/, reply: (call) => ({ status: 201, body: { id: call.body.properties.email.startsWith('a') ? '1' : '2' } }) },
    { method: 'GET', match: /objects\/contacts\/(\d+)/, reply: (call) => ({ body: { id: call.url.match(/contacts\/(\d+)/)[1], properties: { email: 'x@example.org' } } }) },
  ]);
  const dest = hubspotDestination(createHubSpotClient({ accessToken: 't', fetch }));
  const store = memoryStore();
  const leads = [
    { platform: 'meta', lead: { id: '1', answers: { email: 'a@example.org', first_name: 'A' }, formName: 'F' } },
    { platform: 'linkedin', lead: { id: '2', answers: { 'Email address': 'b@example.org' } } },
    { platform: 'snapchat', lead: { id: '3', answers: { email: 'test@example.org' }, synthetic: true } },
    { platform: 'meta', lead: { id: '4', answers: { phone: '+1' } } },
  ];
  const dry = await syncLeads(leads, { destination: dest, store, dryRun: true });
  assert.equal(dry.perPlatform.meta.wouldSync, 1);
  assert.equal(fetch.calls.length, 0);
  const r1 = await syncLeads(leads, { destination: dest, store });
  assert.deepEqual(r1.perPlatform.meta, { found: 2, created: 1, noEmail: 1 });
  assert.equal(r1.perPlatform.snapchat.synthetic, 1);
  assert.equal(fetch.calls[0].body.properties.message, 'Meta lead form F');
  assert.equal(fetch.calls[0].body.properties.hs_lead_status, 'NEW');
  const r2 = await syncLeads(leads, { destination: dest, store });
  assert.deepEqual(r2.perPlatform.linkedin, { found: 1, skipped: 1 });
  assert.equal(fetch.calls.length, 4);
  assert.ok(events.some((e) => e.type === 'crm.leads.sync' && e.destination === 'hubspot' && e.pushed === 2));
});

test('the abuse hook is asked before a bulk push and can refuse it; a dead connection stops the run', async () => {
  const asked = [];
  setHooks({ abuse: { async check(x) { asked.push(x); return x.meta.count > 1 ? { allow: false, reason: 'too many at once' } : { allow: true }; } } });
  const fetch = fakeFetch([{ match: /objects\/contacts$/, reply: { status: 401, body: {} } }]);
  const dest = hubspotDestination(createHubSpotClient({ accessToken: 't', fetch }));
  const two = [{ platform: 'meta', lead: { id: '1', answers: { email: 'a@example.org' } } }, { platform: 'meta', lead: { id: '2', answers: { email: 'b@example.org' } } }];
  await assert.rejects(syncLeads(two, { destination: dest, account: 'acct1' }), (e) => e.code === 'abuse_refused');
  assert.deepEqual(asked[0], { event: 'crm.bulk_push', account: 'acct1', ip: null, meta: { destination: 'hubspot', count: 2 } });
  assert.equal(fetch.calls.length, 0);
  setHooks({ abuse: { async check() { return { allow: true }; } } });
  const r = await syncLeads(two, { destination: dest });
  assert.equal(r.stoppedEarly.status, 401);
  assert.deepEqual(r.perPlatform.meta, { found: 2, failed: 1, notTried: 1 });
  assert.equal(fetch.calls.length, 1);
});

test('Salesforce, Mailchimp, Klaviyo and contact-book destinations each push the person their own way', async () => {
  const sf = fakeFetch([
    { match: /FROM%20Contact%20WHERE%20Email/, reply: { body: { records: [{ Id: '003000000000001AAA' }] } } },
  ]);
  const sfr = await syncLeads([{ platform: 'meta', lead: { id: '1', answers: { email: 'a@example.org' } } }], { destination: salesforceDestination(createSalesforceClient({ instanceUrl: 'https://acme.my.salesforce.com', accessToken: 't', fetch: sf })) });
  assert.deepEqual(sfr.perPlatform.meta, { found: 1, exists: 1 });
  assert.equal(sf.calls.length, 1);

  const mc = fakeFetch([{ method: 'PUT', match: /members\//, reply: { body: { id: 'h', status: 'transactional' } } }, { method: 'POST', match: /tags$/, reply: { status: 204 } }]);
  await syncLeads([{ platform: 'tiktok', lead: { id: '9', answers: { Email: 'Z@example.org' } } }], { destination: mailchimpDestination(createMailchimpClient({ apiKey: 'testkey0000000000-us2', fetch: mc }), { audienceId: 'aud1', tags: ['spring'] }) });
  assert.match(mc.calls[0].url, new RegExp(`/lists/aud1/members/${subscriberHash('z@example.org')}`));
  assert.equal(mc.calls[0].body.status_if_new, 'transactional');
  assert.deepEqual(mc.calls[1].body.tags.map((t) => t.name), ['spring', 'lead:tiktok']);

  const kl = fakeFetch([{ match: /profile-import$/, reply: { status: 201, body: { data: { id: 'P1', attributes: {} } } } }, { match: /relationships\/profiles$/, reply: { status: 204 } }]);
  await syncLeads([{ platform: 'x', lead: { id: '5', answers: { EMAIL: 'k@example.org' } } }], { destination: klaviyoDestination(createKlaviyoClient({ apiKey: 'pk_0123456789abcdef', fetch: kl }), { listId: 'L1' }) });
  assert.deepEqual(kl.calls[1].body, { data: [{ type: 'profile', id: 'P1' }] });

  const book = createContactBook({ store: memoryStore() });
  const r = await syncLeads([{ platform: 'web', lead: { id: 'w1', email: 'q@example.org', name: 'Quinn Ray', phone: '+14155550100' } }, { platform: 'meta', lead: { id: '7', answers: { phone_number: '+1 (415) 555-0100' } } }], { destination: contactBookDestination(book) });
  assert.equal(r.perPlatform.web.created, 1);
  assert.equal(r.perPlatform.meta.updated, 1);
  const list = await book.list();
  assert.equal(list.total, 1);
  assert.equal(list.contacts[0].firstName, 'Quinn');
});

test('schedule rules refuse out-of-range intervals and back off when the CRM is not connected', () => {
  assert.match(syncConfigFrom({ everyMinutes: 5 }).why, /from 15 to 1440/);
  assert.deepEqual(syncConfigFrom({ enabled: 'true', everyMinutes: 30, platforms: 'meta' }).config, { enabled: true, everyMinutes: 30, platforms: ['meta'] });
  assert.equal(syncSince({ lastOkAt: NOW }, NOW), new Date(NOW - SYNC_OVERLAP_MS).toISOString());
  assert.equal(syncSince({}, NOW), new Date(NOW - 7 * 86400_000).toISOString());
  assert.equal(syncNextDelayMs({ everyMinutes: 30 }, 'not_connected'), 1440 * 60_000);
  assert.equal(syncNextDelayMs({ everyMinutes: 30 }), 30 * 60_000);
});
