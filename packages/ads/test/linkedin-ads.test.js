import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';

const creds = { accessToken: 'li' };

test('linkedin: version + Rest.li headers; account list joins roles', async () => {
  const { ads, fetch } = client('linkedin', creds, [
    { match: 'adAccountUsers?q=authenticatedUser', json: { elements: [{ account: 'urn:li:sponsoredAccount:5', role: 'ACCOUNT_MANAGER' }] } },
    { match: '/adAccounts?ids=List(5)', json: { results: { 5: { name: 'Acme', status: 'ACTIVE', currency: 'USD' } } } },
  ]);
  const r = await ads.linkedin_ads.listAccounts();
  assert.deepEqual(r.items[0], { id: '5', name: 'Acme', status: 'ACTIVE', currency: 'USD', role: 'ACCOUNT_MANAGER' });
  assert.equal(fetch.calls[0].headers['linkedin-version'], '202611');
  assert.equal(fetch.calls[0].headers['x-restli-protocol-version'], '2.0.0');
});

test('linkedin createCampaign: campaign group born DRAFT, id from x-restli-id header', async () => {
  const { ads, fetch } = client('linkedin', creds, [
    { method: 'POST', match: '/adAccounts/5/adCampaignGroups', status: 201, text: '', headers: { 'x-restli-id': 'urn:li:sponsoredCampaignGroup:88' } },
  ]);
  const r = await ads.linkedin_ads.createCampaign({ accountId: '5', name: 'Q1' });
  assert.equal(r.id, '88');
  assert.equal(fetch.calls[0].json.status, 'DRAFT');
  assert.equal(fetch.calls[0].json.account, 'urn:li:sponsoredAccount:5');
  assert.ok(fetch.calls[0].json.runSchedule.start > 0, 'runSchedule is always sent');
});

test('linkedin createAdGroup: facet URN prefixes, money as strings in account currency, targeting required', async (t) => {
  const { ads, fetch } = client('linkedin', creds, [
    { method: 'GET', match: /\/adAccounts\/5$/, json: { currency: 'EUR' }, repeat: true },
    { method: 'POST', match: '/adCampaigns', status: 201, text: '', headers: { 'x-restli-id': '901' } },
  ]);
  await rejectsKind(t, ads.linkedin_ads.createAdGroup({ accountId: '5', campaignId: '88', name: 'C', dailyBudget: 50 }), 'validation');
  const r = await ads.linkedin_ads.createAdGroup({ accountId: '5', campaignId: '88', name: 'C', dailyBudget: 50, bid: 7.5, costType: 'CPC', locations: ['103644278'], titles: ['urn:li:title:9'] });
  assert.equal(r.id, '901');
  const body = fetch.calls.find((c) => c.method === 'POST').json;
  assert.equal(body.status, 'DRAFT');
  assert.deepEqual(body.dailyBudget, { amount: '50.00', currencyCode: 'EUR' });
  assert.deepEqual(body.unitCost, { amount: '7.50', currencyCode: 'EUR' });
  assert.deepEqual(body.targetingCriteria.include.and[0], { or: { 'urn:li:adTargetingFacet:locations': ['urn:li:geo:103644278'] } });
  assert.deepEqual(body.targetingCriteria.include.and[1].or['urn:li:adTargetingFacet:titles'], ['urn:li:title:9']);
  assert.equal(body.campaignGroup, 'urn:li:sponsoredCampaignGroup:88');
});

test('linkedin createAd: refuses a landing page on a text-only post (LinkedIn would drop it)', async (t) => {
  const { ads, fetch } = client('linkedin', creds, []);
  await rejectsKind(t, ads.linkedin_ads.createAd({ accountId: '5', adGroupId: '901', organizationId: '1', commentary: 'Hi', landingPage: 'https://x.test' }), 'validation');
  await rejectsKind(t, ads.linkedin_ads.createAd({ accountId: '5', adGroupId: '901', postUrn: 'urn:li:activity:1' }), 'validation');
  assert.equal(fetch.calls.length, 0);
});

test('linkedin setStatus uses PARTIAL_UPDATE; creatives use intendedStatus with an encoded URN path', async () => {
  const { ads, fetch } = client('linkedin', creds, [{ method: 'POST', match: /./, status: 204, text: '', repeat: true }]);
  await ads.linkedin_ads.setStatus({ accountId: '5', id: '901', level: 'adGroup', status: 'PAUSED' });
  assert.equal(fetch.calls[0].headers['x-restli-method'], 'PARTIAL_UPDATE');
  assert.deepEqual(fetch.calls[0].json, { patch: { $set: { status: 'PAUSED' } } });
  await ads.linkedin_ads.setStatus({ accountId: '5', id: '77', level: 'ad', status: 'ACTIVE', confirm: true });
  assert.match(fetch.calls[1].url, /creatives\/urn%3Ali%3AsponsoredCreative%3A77$/);
  assert.deepEqual(fetch.calls[1].json, { patch: { $set: { intendedStatus: 'ACTIVE' } } });
});

test('linkedin deleteObject: drafts are deleted, anything that ran goes to PENDING_DELETION', async () => {
  const draft = client('linkedin', creds, [
    { method: 'GET', match: '/adCampaigns/901', json: { name: 'C', status: 'DRAFT' } },
    { method: 'GET', match: '/creatives?q=criteria', json: { elements: [] } },
    { method: 'DELETE', match: '/adCampaigns/901', status: 204, text: '' },
  ]);
  assert.equal((await draft.ads.linkedin_ads.deleteObject({ accountId: '5', id: '901', level: 'adGroup', confirm: true })).deleted, true);
  const ran = client('linkedin', creds, [
    { method: 'GET', match: '/adCampaigns/901', json: { name: 'C', status: 'PAUSED' } },
    { method: 'GET', match: '/creatives?q=criteria', json: { elements: [] } },
    { method: 'POST', match: '/adCampaigns/901', status: 204, text: '' },
  ]);
  const r = await ran.ads.linkedin_ads.deleteObject({ accountId: '5', id: '901', level: 'adGroup', confirm: true });
  assert.equal(r.status, 'PENDING_DELETION');
  assert.deepEqual(ran.fetch.calls[2].json, { patch: { $set: { status: 'PENDING_DELETION' } } });
});

test('linkedin errors: unregistered ad account, retired version', async (t) => {
  const mk = (status, message) => client('linkedin', creds, [{ match: /./, status, json: { message } }]).ads;
  await assert.rejects(mk(403, 'Not permitted to create the creative').linkedin_ads.listCampaigns({ accountId: '5' }), (e) => e.kind === 'permission' && /registered to your developer app/.test(e.message));
  await assert.rejects(mk(426, 'Requested version 202401 is not active').linkedin_ads.listCampaigns({ accountId: '5' }), (e) => /retired/.test(e.message));
});

test('linkedin searchTargeting falls back to the full facet list for closed facets', async () => {
  const { ads } = client('linkedin', creds, [
    { match: 'q=typeahead', status: 400, json: { message: 'Facet is not available for the finder typeahead' } },
    { match: 'q=adTargetingFacet', json: { elements: [{ urn: 'urn:li:seniority:5', name: 'Director' }, { urn: 'urn:li:seniority:6', name: 'VP' }] } },
  ]);
  const r = await ads.linkedin_ads.searchTargeting({ type: 'seniorities', query: 'dir' });
  assert.deepEqual(r.items, [{ id: 'urn:li:seniority:5', name: 'Director', facet: 'seniorities' }]);
});
