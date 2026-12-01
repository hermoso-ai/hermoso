import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';
import { leafMask } from '../src/platforms/google-ads.js';

const creds = { clientId: 'cid', clientSecret: 'cs', refreshToken: 'rt', developerToken: 'dev', loginCustomerId: '111-222-3333' };
const token = { method: 'POST', match: 'oauth2.googleapis.com/token', json: { access_token: 'at', expires_in: 3600 } };

test('google: refreshes from a refresh token, sends developer + manager headers, persists the token', async () => {
  const { ads, fetch, store } = client('google_ads', creds, [token,
    { method: 'POST', match: '/v26/customers/1234567890/googleAds:search', json: { results: [{ campaign: { id: '1', name: 'Search', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, campaignBudget: { amountMicros: '25000000' }, metrics: { impressions: '10', clicks: '2', costMicros: '1500000' } }] } }]);
  const r = await ads.google_ads.listCampaigns({ accountId: '123-456-7890' });
  assert.equal(r.items[0].status, 'ACTIVE');
  assert.equal(r.items[0].dailyBudget, 25);
  assert.equal(r.items[0].cost, 1.5);
  const call = fetch.calls[1];
  assert.equal(call.headers.authorization, 'Bearer at');
  assert.equal(call.headers['developer-token'], 'dev');
  assert.equal(call.headers['login-customer-id'], '1112223333');
  assert.match(call.json.query, /FROM campaign WHERE segments\.date BETWEEN/);
  assert.equal((await store.get('default', 'google_ads')).accessToken, 'at');
  assert.match(fetch.calls[0].body, /grant_type=refresh_token/);
});

test('google createCampaign: one atomic mutate, paused, EU field, micros, manual CPC without enhanced CPC, worldwide warning', async () => {
  const { ads, fetch } = client('google_ads', { ...creds, accessToken: 'at' }, [
    { method: 'POST', match: 'googleAds:mutate', json: { mutateOperationResponses: [{ campaignBudgetResult: { resourceName: 'customers/1/campaignBudgets/5' } }, { campaignResult: { resourceName: 'customers/1/campaigns/77' } }] } },
  ]);
  const r = await ads.google_ads.createCampaign({ accountId: '1', name: 'Brand', dailyBudget: 25.5, endDate: '2027-01-31' });
  assert.equal(r.id, '77');
  assert.match(r.warning, /every country/);
  const [budget, camp] = fetch.calls[0].json.mutateOperations;
  assert.equal(budget.campaignBudgetOperation.create.amountMicros, '25500000');
  const c = camp.campaignOperation.create;
  assert.equal(c.status, 'PAUSED');
  assert.equal(c.containsEuPoliticalAdvertising, 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING');
  assert.deepEqual(c.manualCpc, { enhancedCpcEnabled: false });
  assert.equal(c.endDateTime, '2027-01-31 23:59:59');
  assert.equal(c.campaignBudget, 'customers/1/campaignBudgets/-1');
});

test('google: ids are digits or refused (no GAQL injection); report FROM allowlist', async (t) => {
  const { ads, fetch } = client('google_ads', { ...creds, accessToken: 'at' }, []);
  await rejectsKind(t, ads.google_ads.getCampaign({ accountId: '1', id: "1 OR 1=1" }), 'validation');
  await rejectsKind(t, ads.google_ads.report({ accountId: '1', query: 'SELECT customer_user_access.email FROM customer_user_access' }), 'validation');
  assert.equal(fetch.calls.length, 0);
});

test('google createAd: responsive search ad limits are refused, never cut', async (t) => {
  const { ads, fetch } = client('google_ads', { ...creds, accessToken: 'at' }, []);
  await rejectsKind(t, ads.google_ads.createAd({ accountId: '1', adGroupId: '2', finalUrl: 'https://x.test', headlines: ['a', 'b', 'x'.repeat(31)], descriptions: ['d1', 'd2'] }), 'validation');
  await rejectsKind(t, ads.google_ads.createAd({ accountId: '1', adGroupId: '2', finalUrl: 'https://x.test', headlines: ['a', 'b'], descriptions: ['d1', 'd2'] }), 'validation');
  assert.equal(fetch.calls.length, 0);
});

test('google setBudget: raise gated, lower free; setStatus maps to ENABLED with confirm', async (t) => {
  const read = { method: 'POST', match: 'googleAds:search', json: { results: [{ campaignBudget: { resourceName: 'customers/1/campaignBudgets/5', amountMicros: '20000000' } }] } };
  await rejectsKind(t, client('google_ads', { ...creds, accessToken: 'at' }, [read]).ads.google_ads.setBudget({ accountId: '1', id: '7', amount: 30 }), 'confirm_required');
  const { ads, fetch } = client('google_ads', { ...creds, accessToken: 'at' }, [read, { method: 'POST', match: 'campaignBudgets:mutate', json: { results: [{}] } },
    { method: 'POST', match: 'campaigns:mutate', json: { results: [{}] } }]);
  await ads.google_ads.setBudget({ accountId: '1', id: '7', amount: 10 });
  assert.equal(fetch.calls[1].json.operations[0].update.amountMicros, '10000000');
  assert.equal(fetch.calls[1].json.operations[0].updateMask, 'amount_micros');
  await rejectsKind(t, ads.google_ads.setStatus({ accountId: '1', id: '7', status: 'ACTIVE' }), 'confirm_required');
  await ads.google_ads.setStatus({ accountId: '1', id: '7', status: 'ACTIVE', confirm: true });
  assert.equal(fetch.calls[2].json.operations[0].update.status, 'ENABLED');
});

test('google errors: quota, unapproved app, field errors with paths', async (t) => {
  const mk = (status, error) => client('google_ads', { ...creds, accessToken: 'at' }, [{ method: 'POST', match: /./, status, json: { error } }]).ads.google_ads;
  await rejectsKind(t, mk(429, { status: 'RESOURCE_EXHAUSTED', message: 'q' }).listCampaigns({ accountId: '1' }), 'rate_limit');
  await rejectsKind(t, mk(403, { status: 'PERMISSION_DENIED', details: [{ errors: [{ errorCode: { authorizationError: 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION' }, message: 'nope' }] }] }).listCampaigns({ accountId: '1' }), 'permission');
  await assert.rejects(mk(400, { status: 'INVALID_ARGUMENT', details: [{ errors: [{ errorCode: { fieldError: 'REQUIRED' }, message: 'Required field', location: { fieldPathElements: [{ fieldName: 'operations' }, { fieldName: 'create' }] } }] }] }).listCampaigns({ accountId: '1' }),
    (e) => e.kind === 'validation' && /operations\.create/.test(e.message) && e.code === 'REQUIRED');
});

test('google deleteObject: blast radius from GAQL; removes the orphaned budget too', async () => {
  const { ads, fetch } = client('google_ads', { ...creds, accessToken: 'at' }, [
    { method: 'POST', match: 'googleAds:search', json: { results: [{ campaign: { name: 'Old', status: 'PAUSED' }, metrics: { costMicros: '0' }, campaignBudget: { resourceName: 'customers/1/campaignBudgets/5', explicitlyShared: false, referenceCount: '1' } }] } },
    { method: 'POST', match: 'googleAds:search', json: { results: [] } },
    { method: 'POST', match: 'campaigns:mutate', json: { results: [{}] } },
    { method: 'POST', match: 'campaignBudgets:mutate', json: { results: [{}] } },
  ]);
  const r = await ads.google_ads.deleteObject({ accountId: '1', id: '7', level: 'campaign', confirm: true });
  assert.equal(r.removed, 'customers/1/campaigns/7');
  assert.equal(r.budgetRemoved, 'customers/1/campaignBudgets/5');
  assert.equal(fetch.calls[2].json.operations[0].remove, 'customers/1/campaigns/7');
});

test('google leafMask lists leaf paths only', () => {
  assert.equal(leafMask({ resourceName: 'x', name: 'n', targetSpend: { cpcBidCeilingMicros: '1' } }), 'name,target_spend.cpc_bid_ceiling_micros');
});

test('google updateCampaign: leaf update mask; bidding change on a live campaign needs confirm', async (t) => {
  const live = { method: 'POST', match: 'googleAds:search', json: { results: [{ campaign: { status: 'ENABLED' } }] } };
  await rejectsKind(t, client('google_ads', { ...creds, accessToken: 'at' }, [live]).ads.google_ads.updateCampaign({ accountId: '1', id: '7', biddingStrategy: 'MAXIMIZE_CLICKS', maxCpc: 2 }), 'confirm_required');
  const { ads, fetch } = client('google_ads', { ...creds, accessToken: 'at' }, [{ method: 'POST', match: 'campaigns:mutate', json: { results: [{}] } }]);
  const r = await ads.google_ads.updateCampaign({ accountId: '1', id: '7', name: 'New', endDate: '2027-03-01' });
  assert.deepEqual(r.updated, ['name', 'end_date_time']);
  assert.equal(fetch.calls[0].json.operations[0].updateMask, 'name,end_date_time');
});
