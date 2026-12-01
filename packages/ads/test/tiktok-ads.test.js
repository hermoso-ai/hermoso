import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';
import { requestId } from '../src/platforms/tiktok-ads.js';

const creds = { accessToken: 'tt', appId: 'app', secret: 'sec' };
const ok = (data) => ({ code: 0, message: 'OK', data });

test('tiktok: Access-Token header (not Bearer), advertiser list', async () => {
  const { ads, fetch } = client('tiktok_ads', creds, [{ match: '/oauth2/advertiser/get/', json: ok({ list: [{ advertiser_id: 7, advertiser_name: 'Shop' }] }) }]);
  const r = await ads.tiktok_ads.listAccounts();
  assert.deepEqual(r.items, [{ id: '7', name: 'Shop' }]);
  assert.equal(fetch.calls[0].headers['access-token'], 'tt');
  assert.equal(fetch.calls[0].headers.authorization, undefined);
});

test('tiktok: HTTP 200 carrying a non-zero code is an error, classified by code', async (t) => {
  const mk = (code, message = 'm') => client('tiktok_ads', creds, [{ match: /./, json: { code, message } }]).ads.tiktok_ads;
  await rejectsKind(t, mk(40100).listCampaigns({ accountId: '1' }), 'rate_limit');
  await rejectsKind(t, mk(40105).listCampaigns({ accountId: '1' }), 'auth');
  await rejectsKind(t, mk(40002, 'objective_type is invalid').listCampaigns({ accountId: '1' }), 'validation');
  await rejectsKind(t, mk(40700, 'Please complete payment method setup').listCampaigns({ accountId: '1' }), 'refused');
});

test('tiktok createCampaign: forces DISABLE (vendor default is ENABLE); refuses retired objectives', async (t) => {
  const { ads, fetch } = client('tiktok_ads', creds, [{ method: 'POST', match: '/campaign/create/', json: ok({ campaign_id: 99, operation_status: 'DISABLE' }) }]);
  await rejectsKind(t, ads.tiktok_ads.createCampaign({ accountId: '1', name: 'X', objective: 'CATALOG_SALES' }), 'validation');
  const r = await ads.tiktok_ads.createCampaign({ accountId: '1', name: 'X', objective: 'TRAFFIC', dailyBudget: 50, fields: { operation_status: 'ENABLE' } });
  assert.equal(r.id, '99');
  const body = fetch.calls[0].json;
  assert.equal(body.operation_status, 'DISABLE', 'a raw field cannot override born-paused');
  assert.equal(body.budget_mode, 'BUDGET_MODE_DAY');
  assert.equal(body.budget, 50);
});

test('tiktok createAdGroup: billing event derived from the goal; pixel rules enforced locally', async (t) => {
  const { ads, fetch } = client('tiktok_ads', creds, [{ method: 'POST', match: '/adgroup/create/', json: ok({ adgroup_id: 5 }) }]);
  await rejectsKind(t, ads.tiktok_ads.createAdGroup({ accountId: '1', campaignId: '9', name: 'G', dailyBudget: 20, locationIds: ['6252001'], optimizationGoal: 'CONVERT' }), 'validation');
  await rejectsKind(t, ads.tiktok_ads.createAdGroup({ accountId: '1', campaignId: '9', name: 'G', dailyBudget: 20, locationIds: ['6252001'], pixelId: 'p' }), 'validation');
  await ads.tiktok_ads.createAdGroup({ accountId: '1', campaignId: '9', name: 'G', dailyBudget: 20, locationIds: ['6252001'], optimizationGoal: 'REACH' });
  const b = fetch.calls[0].json;
  assert.equal(b.billing_event, 'CPM');
  assert.equal(b.operation_status, 'DISABLE');
  assert.deepEqual(b.location_ids, ['6252001']);
});

test('tiktok createAd: DISABLE inside each creative (the top-level flag is ignored), Spark rules', async (t) => {
  const { ads, fetch } = client('tiktok_ads', creds, [{ method: 'POST', match: '/ad/create/', json: ok({ creatives: [{ ad_id: 3, operation_status: 'ENABLE' }] }) }]);
  await rejectsKind(t, ads.tiktok_ads.createAd({ accountId: '1', adGroupId: '5', name: 'A', identityId: 'i', identityType: 'CUSTOMIZED_USER', tiktokItemId: '1' }), 'validation');
  await rejectsKind(t, ads.tiktok_ads.createAd({ accountId: '1', adGroupId: '5', name: 'A', identityId: 'i', identityType: 'CUSTOMIZED_USER', videoId: 'v' }), 'validation');
  const r = await ads.tiktok_ads.createAd({ accountId: '1', adGroupId: '5', name: 'A', identityId: 'i', identityType: 'CUSTOMIZED_USER', videoId: 'v', coverImageId: 'c', text: 'Try it' });
  const body = fetch.calls[0].json;
  assert.equal(body.creatives[0].operation_status, 'DISABLE');
  assert.equal(body.operation_status, 'DISABLE');
  assert.match(r.warning, /stored this ad as ENABLE/);
});

test('tiktok uploadAsset: video answers an array, image an object; undisplayable media is flagged', async () => {
  const { ads } = client('tiktok_ads', creds, [
    { method: 'POST', match: '/file/video/ad/upload/', json: ok([{ video_id: 'v1', video_cover_url: 'https://c', displayable: false }]) },
    { method: 'POST', match: '/file/image/ad/upload/', json: ok({ image_id: 'i1', image_url: 'https://i' }) },
  ]);
  const v = await ads.tiktok_ads.uploadAsset({ accountId: '1', url: 'https://x.test/a.mp4' });
  assert.equal(v.videoId, 'v1');
  assert.match(v.warning, /not displayable/);
  const i = await ads.tiktok_ads.uploadAsset({ accountId: '1', url: 'https://x.test/a.png' });
  assert.equal(i.imageId, 'i1');
});

test('tiktok setStatus / delete use the status endpoint; delete is gated', async (t) => {
  const { ads, fetch } = client('tiktok_ads', creds, [
    { method: 'POST', match: '/campaign/status/update/', json: ok({}), repeat: true },
    { method: 'GET', match: '/campaign/get/', json: ok({ list: [{ campaign_id: 9, campaign_name: 'X', operation_status: 'DISABLE' }] }) },
    { method: 'GET', match: '/adgroup/get/', json: ok({ list: [] }) },
  ]);
  await rejectsKind(t, ads.tiktok_ads.setStatus({ accountId: '1', id: '9', status: 'ACTIVE' }), 'confirm_required');
  await ads.tiktok_ads.setStatus({ accountId: '1', id: '9', status: 'PAUSED' });
  assert.equal(fetch.calls[0].json.operation_status, 'DISABLE');
  await ads.tiktok_ads.deleteObject({ accountId: '1', id: '9', level: 'campaign', confirm: true });
  assert.equal(fetch.calls.at(-1).json.operation_status, 'DELETE');
});

test('tiktok Smart+: idempotency key is a positive int64 decimal string, stable per payload', async () => {
  const a = requestId({ x: 1 });
  assert.match(a, /^\d+$/);
  assert.ok(BigInt(a) < 2n ** 63n);
  assert.equal(a, requestId({ x: 1 }));
  assert.notEqual(a, requestId({ x: 2 }));
  const { ads, fetch } = client('tiktok_ads', creds, [{ method: 'POST', match: '/smart_plus/campaign/create/', json: ok({ campaign_id: 5 }) }]);
  await ads.tiktok_ads.createCampaign({ accountId: '1', name: 'S', objective: 'WEB_CONVERSIONS', dailyBudget: 50, smartPlus: true });
  const body = fetch.calls[0].json;
  assert.equal(body.budget_mode, 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET');
  assert.match(body.request_id, /^\d+$/);
  assert.equal(body.operation_status, 'DISABLE');
});

test('tiktok report: integrated report, partial pages flagged', async () => {
  const { ads, fetch } = client('tiktok_ads', creds, [{ match: '/report/integrated/get/', json: ok({ list: [{ metrics: { spend: '1' } }], page_info: { page: 1, total_page: 3 } }) }]);
  const r = await ads.tiktok_ads.report({ accountId: '1', since: '2026-11-01', until: '2026-11-07' });
  assert.equal(r.partial, true);
  assert.equal(r.next, '2');
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.searchParams.get('data_level'), 'AUCTION_CAMPAIGN');
  assert.equal(u.searchParams.get('dimensions'), '["campaign_id"]');
});
