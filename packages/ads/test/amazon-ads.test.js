import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { client, rejectsKind } from './helpers.js';

const creds = { clientId: 'amzn1.app', clientSecret: 's', refreshToken: 'r', accessToken: 'az', expiresAt: Date.now() + 3600000, region: 'EU' };

test('amazon: regional host, client id + profile scope headers, vendor media type', async () => {
  const { ads, fetch } = client('amazon_ads', creds, [{ method: 'POST', match: 'advertising-api-eu.amazon.com/sp/campaigns/list', json: { campaigns: [{ campaignId: 1, name: 'A', state: 'PAUSED', budget: { budget: 20 } }] } }]);
  const r = await ads.amazon_ads.listCampaigns({ accountId: '999' });
  assert.equal(r.items[0].dailyBudget, 20);
  const h = fetch.calls[0].headers;
  assert.equal(h['amazon-advertising-api-clientid'], 'amzn1.app');
  assert.equal(h['amazon-advertising-api-scope'], '999');
  assert.equal(h['content-type'], 'application/vnd.spCampaign.v3+json');
});

test('amazon createCampaign: PAUSED; a 207 row error fails the call', async () => {
  const { ads, fetch } = client('amazon_ads', creds, [{ method: 'POST', match: /sp\/campaigns$/, status: 207, json: { campaigns: { success: [{ index: 0, campaignId: '55' }], error: [] } } }]);
  const r = await ads.amazon_ads.createCampaign({ accountId: '9', name: 'SP', dailyBudget: 12 });
  assert.equal(r.id, '55');
  assert.equal(fetch.calls[0].json.campaigns[0].state, 'PAUSED');
  const bad = client('amazon_ads', creds, [{ method: 'POST', match: /./, status: 207, json: { campaigns: { success: [], error: [{ index: 0, errors: [{ errorType: 'duplicateValueError', errorValue: { duplicateValueError: { message: 'Name already exists', reason: 'DUPLICATE_VALUE' } } }] }] } } }]);
  await assert.rejects(bad.ads.amazon_ads.createCampaign({ accountId: '9', name: 'SP', dailyBudget: 12 }), (e) => e.kind === 'validation' && /Name already exists/.test(e.message));
});

test('amazon createAd: SKU xor ASIN', async (t) => {
  const { ads } = client('amazon_ads', creds, []);
  await rejectsKind(t, ads.amazon_ads.createAd({ accountId: '9', campaignId: '1', adGroupId: '2' }), 'validation');
  await rejectsKind(t, ads.amazon_ads.createAd({ accountId: '9', campaignId: '1', adGroupId: '2', sku: 'a', asin: 'B000000000' }), 'validation');
});

test('amazon report: create, poll, gzip download from storage host; 31-day limit', async (t) => {
  const { ads } = client('amazon_ads', creds, [
    { method: 'POST', match: '/reporting/reports', json: { reportId: 'r1', status: 'PENDING' } },
    { method: 'GET', match: '/reporting/reports/r1', json: { status: 'COMPLETED', url: 'https://offline-report-storage.s3.amazonaws.com/r1.json.gz' } },
    { method: 'GET', match: 's3.amazonaws.com', bytes: gzipSync(JSON.stringify([{ campaignId: 1, cost: 2.5 }])), headers: { 'content-type': 'application/octet-stream' } },
  ]);
  const r = await ads.amazon_ads.report({ accountId: '9', since: '2026-11-01', until: '2026-11-07', pollMs: 0 });
  assert.deepEqual(r.rows, [{ campaignId: 1, cost: 2.5 }]);
  await rejectsKind(t, client('amazon_ads', creds, []).ads.amazon_ads.report({ accountId: '9', since: '2026-09-01', until: '2026-11-01' }), 'validation');
});

test('amazon delete archives permanently after the gate', async () => {
  const { ads, fetch } = client('amazon_ads', creds, [
    { method: 'POST', match: '/sp/productAds/list', json: { productAds: [{ adId: 3, state: 'PAUSED' }] } },
    { method: 'POST', match: '/sp/productAds/delete', status: 207, json: { productAds: { success: [{ adId: '3' }], error: [] } } },
  ]);
  const r = await ads.amazon_ads.deleteObject({ accountId: '9', id: '3', level: 'ad', confirm: true });
  assert.equal(r.status, 'ARCHIVED');
  assert.deepEqual(fetch.calls[1].json, { adIdFilter: { include: ['3'] } });
});
