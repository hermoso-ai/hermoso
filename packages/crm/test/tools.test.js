import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools, memoryStore } from '../src/index.js';
import { fakeFetch } from './crm/fake-fetch.js';
import { mockFetch } from './conversions/helpers.js';

const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

test('getTools() with no options builds every tool in the open shape, with unique snake_case names', () => {
  const raw = getTools();
  assert.ok(raw.length >= 6);
  const { tools, duplicates } = normalizeTools(raw, { group: 'crm' });
  assert.equal(duplicates.length, 0);
  assert.equal(tools.length, raw.length);
  for (const t of raw) {
    assert.match(t.name, /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, t.name);
    assert.equal(t.group, 'crm');
    assert.equal(typeof t.description, 'string');
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false, `${t.name} schema is closed`);
    assert.equal(typeof t.run, 'function');
  }
});

test('sending, pushing and deleting tools are gated; lookups are reads; local edits are plain writes', () => {
  const t = byName(normalizeTools(getTools()).tools);
  const kind = (name, args = {}) => classifyCall(t[name], args).kind;
  for (const n of ['delete_crm_contacts', 'crm_merge_contacts', 'delete_crm_deal', 'delete_conversions_destination']) assert.equal(kind(n, { refs: ['a', 'b'], id: 'x' }), 'delete', n);
  assert.equal(kind('send_leads_to_crm', { destination: 'hubspot', leads: [{}] }), 'outward');
  assert.equal(classifyCall(t.send_leads_to_crm, { destination: 'hubspot', leads: [{}] }).gated, true);
  assert.equal(classifyCall(t.send_leads_to_crm, { destination: 'hubspot', leads: [{}], dryRun: true }).gated, false);
  assert.equal(kind('send_conversions', { events: [{}] }), 'outward');
  assert.equal(classifyCall(t.send_conversions, { events: [{}], validateOnly: true }).gated, false);
  for (const n of ['crm_list_contacts', 'crm_get_contact', 'crm_find_duplicate_contacts', 'crm_list_contact_fields', 'crm_list_deals', 'crm_pipeline_summary', 'crm_list_leads',
    'crm_find_leads', 'crm_score_leads', 'crm_find_company_contacts', 'crm_list_connected_contacts', 'crm_hubspot_deals_report', 'conversions_list_destinations', 'conversions_report']) assert.equal(kind(n), 'read', n);
  for (const n of ['crm_create_contacts', 'crm_update_contact', 'crm_set_contact_consent', 'crm_define_contact_field', 'crm_create_deal', 'crm_set_pipeline_stages', 'crm_set_lead_status', 'conversions_add_destination']) assert.equal(kind(n), 'write', n);
  assert.equal(kind('crm_update_deal', { id: 'dl_1', stage: 'won', value: 500, currency: 'USD' }), 'write');
});

test('contacts end to end: create, dedupe on email, update by email, get, list, delete', async () => {
  const t = byName(getTools({ store: memoryStore() }));
  const made = await t.crm_create_contacts.run({ contacts: [{ name: 'Ann Lee', email: 'ann@example.com', tags: ['vip'] }, { email: 'bo@example.com', company: 'Acme' }] });
  assert.equal(made.created.length, 2);
  const again = await t.crm_create_contacts.run({ contacts: [{ email: 'ANN@example.com', phone: '+14155550123' }] });
  assert.deepEqual(again.created, []);
  assert.equal(again.updated[0], made.ids[0]);
  const upd = await t.crm_update_contact.run({ ref: 'ann@example.com', company: 'Example Co', tags: ['customer'], replaceTags: true });
  assert.equal(upd.company, 'Example Co');
  assert.deepEqual(upd.tags, ['customer']);
  assert.deepEqual(upd.phones, ['+14155550123']);
  const got = await t.crm_get_contact.run({ ref: '+14155550123' });
  assert.equal(got.id, made.ids[0]);
  const list = await t.crm_list_contacts.run({ tag: 'customer' });
  assert.equal(list.matched, 1);
  assert.match(t.crm_list_contacts.summarize(list), /Ann Lee/);
  const del = await t.delete_crm_contacts.run({ refs: ['bo@example.com', 'nobody@example.com'] });
  assert.equal(del.removed.length, 1);
  assert.deepEqual(del.notFound, ['nobody@example.com']);
  await assert.rejects(t.crm_get_contact.run({ ref: 'bo@example.com' }), /No contact matches/);
});

test('deals end to end: create, move with history, summary per currency, delete', async () => {
  const t = byName(getTools());
  const d = await t.crm_create_deal.run({ name: 'Acme annual', value: 1200, currency: 'usd', closeDate: '2026-12-31' });
  assert.equal(d.stage, 'new');
  const moved = await t.crm_update_deal.run({ id: d.id, stage: 'won', reason: 'signed', notes: 'paid upfront' });
  assert.deepEqual(moved.moved, { from: 'new', to: 'won' });
  assert.equal(moved.deal.notes, 'paid upfront');
  assert.equal(moved.deal.history.at(-1).reason, 'signed');
  const s = await t.crm_pipeline_summary.run({});
  assert.equal(s.totals.won.count, 1);
  assert.equal(s.winRate, 1);
  assert.equal((await t.crm_list_deals.run({ open: false })).count, 1);
  await t.delete_crm_deal.run({ id: d.id });
  assert.equal((await t.crm_list_deals.run({})).count, 0);
  await assert.rejects(t.crm_create_deal.run({ name: 'x', value: 5 }), /currency/);
});

test('a connected CRM without credentials fails with what to configure; with a client, leads sync once each', async () => {
  const none = byName(getTools({ env: {} }));
  await assert.rejects(none.crm_list_connected_contacts.run({ provider: 'hubspot' }), /HubSpot is not connected.*HUBSPOT_ACCESS_TOKEN/);
  await assert.rejects(none.send_leads_to_crm.run({ destination: 'salesforce', leads: [{ email: 'a@example.com' }] }), /Salesforce is not connected/);

  const fetch = fakeFetch([
    { method: 'POST', match: /\/crm\/v3\/objects\/contacts$/, reply: { status: 201, body: { id: '501' } } },
    { method: 'GET', match: /\/crm\/v3\/objects\/contacts\/501/, reply: { body: { id: '501', properties: { email: 'lead@example.com', firstname: 'Lia' } } } },
  ]);
  const t = byName(getTools({ hubspot: { accessToken: 'tok-1' }, fetch, env: {} }));
  const lead = { platform: 'meta', lead: { id: 'L-1', created_time: '2026-11-20T10:00:00Z', field_data: [{ name: 'email', values: ['lead@example.com'] }, { name: 'full_name', values: ['Lia Park'] }] } };
  const dry = await t.send_leads_to_crm.run({ destination: 'hubspot', leads: [lead], dryRun: true });
  assert.equal(dry.perPlatform.meta.wouldSync, 1);
  assert.equal(fetch.calls.length, 0);
  const live = await t.send_leads_to_crm.run({ destination: 'hubspot', leads: [lead] });
  assert.equal(live.perPlatform.meta.created, 1);
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer tok-1');
  assert.equal(fetch.calls[0].body.properties.email, 'lead@example.com');
  const twice = await t.send_leads_to_crm.run({ destination: 'hubspot', leads: [lead] });
  assert.equal(twice.perPlatform.meta.skipped, 1);
  assert.match(t.send_leads_to_crm.summarize(twice), /hubspot/);
});

test('conversions hub end to end: add a destination, send, read it back', async () => {
  const fetch = mockFetch((c) => (c.origin === 'https://graph.facebook.com' ? { body: { events_received: (c.json?.data || []).length, fbtrace_id: 'T' } } : { status: 404, body: {} }));
  const t = byName(getTools({ fetch, conversions: { credentials: async () => ({ accessToken: 'meta-tok' }) } }));
  await assert.rejects(t.send_conversions.run({ events: [{ eventName: 'Purchase', eventId: 'o-1' }] }), /No destinations/);
  const dest = await t.conversions_add_destination.run({ platform: 'meta', config: { pixelId: '1234567890' } });
  assert.equal((await t.conversions_list_destinations.run({}))[0].id, dest.id);
  const r = await t.send_conversions.run({ events: [{ eventName: 'Purchase', eventId: 'o-1', value: 30, currency: 'USD', user: { email: 'buyer@example.com' } }] });
  assert.equal(r.destinations[0].eventsAccepted, 1);
  assert.equal(fetch.calls[0].query.access_token, 'meta-tok');
  assert.match(t.send_conversions.summarize(r), /Meta/);
  const ev = await t.conversions_report.run({ view: 'events' });
  assert.equal(ev.events.length, 1);
  await t.delete_conversions_destination.run({ id: dest.id });
  assert.equal((await t.conversions_list_destinations.run({})).length, 0);
});

test('lead signals need a configured source, and run through one when given', async () => {
  const none = byName(getTools());
  await assert.rejects(none.crm_find_leads.run({ keywords: ['crm'] }), /lead source/);
  const source = async (lookup) => [{ company: 'Acme', domain: 'acme.example.com', link: 'https://acme.example.com/jobs', signal: { type: lookup.type, source: 'jobs', url: 'https://acme.example.com/jobs', date: '2026-11-28', text: 'Head of growth', why: 'hiring a head of growth' } }];
  const t = byName(getTools({ leadSource: source }));
  const r = await t.crm_find_leads.run({ signals: [{ type: 'hiring', query: 'head of growth' }] });
  assert.equal(r.ok, true);
  assert.equal(r.leads.length, 1);
  assert.match(t.crm_find_leads.summarize(r), /Acme/);
  const scored = await t.crm_score_leads.run({ rows: r.leads, description: 'growth teams at software companies' });
  assert.equal(scored.companies.length, 1);
});
