import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';

const creds = { apiKey: 'sk-ads-abcdefghijk' };

test('chatgpt ads createCampaign: paused, micros, idempotency key, daily minimum', async (t) => {
  const { ads, fetch } = client('openai_ads', creds, [{ method: 'POST', match: '/v1/campaigns', json: { id: 'cmp_1', status: 'paused' } }]);
  await rejectsKind(t, ads.openai_ads.createCampaign({ name: 'Launch', dailyBudget: 10 }), 'validation');
  const r = await ads.openai_ads.createCampaign({ name: 'Launch', dailyBudget: 30 });
  assert.equal(r.id, 'cmp_1');
  const c = fetch.calls[0];
  assert.equal(c.json.status, 'paused');
  assert.equal(c.json.budget.daily_spend_limit_micros, 30000000);
  assert.match(c.headers['idempotency-key'], /^[0-9a-f-]{36}$/);
  assert.equal(c.headers.authorization, 'Bearer sk-ads-abcdefghijk');
});

test('chatgpt ads createAd: title/body limits refused, never cut; video refused', async (t) => {
  const { ads, fetch } = client('openai_ads', creds, []);
  await assert.rejects(ads.openai_ads.createAd({ adGroupId: 'g', name: 'Ad one', title: 'x'.repeat(51), body: 'b', targetUrl: 'https://x.test', fileId: 'f' }), (e) => e.field === 'title' && e.max === 50);
  await assert.rejects(ads.openai_ads.createAd({ adGroupId: 'g', name: 'Ad one', title: 'Title', body: 'x'.repeat(101), targetUrl: 'https://x.test', fileId: 'f' }), (e) => e.field === 'body' && e.max === 100);
  await rejectsKind(t, ads.openai_ads.uploadAsset({ url: 'https://x.test/clip.mp4' }), 'validation');
  assert.equal(fetch.calls.length, 0);
});

test('chatgpt ads: array params use key[]=; the key is scrubbed from errors', async () => {
  const { ads, fetch } = client('openai_ads', creds, [{ match: '/campaigns', json: { data: [], has_more: false } }]);
  await ads.openai_ads.listCampaigns();
  assert.match(fetch.calls[0].url, /include\[\]=serving_issues/);
  const bad = client('openai_ads', creds, [{ match: /./, status: 401, json: { error: { message: 'Incorrect API key provided: sk-ads-abc*****ijk' } } }]);
  await assert.rejects(bad.ads.openai_ads.listCampaigns(), (e) => e.kind === 'auth' && !/sk-ads/.test(e.message) && /Advertiser API key/.test(e.message));
});

test('chatgpt ads updateAdGroup: a partial bidding_config is refused (it would wipe fields)', async (t) => {
  const { ads } = client('openai_ads', creds, [{ match: '/ad_groups/g1', json: { id: 'g1', status: 'paused' } }]);
  await rejectsKind(t, ads.openai_ads.updateAdGroup({ id: 'g1', biddingConfig: { max_bid_micros: 1 } }), 'validation');
});

test('chatgpt ads delete archives (irreversible) after the gate; activation via action endpoint', async (t) => {
  const { ads, fetch } = client('openai_ads', creds, [
    { method: 'GET', match: '/ads/ad_1', json: { id: 'ad_1', name: 'Ad', status: 'paused' } },
    { method: 'POST', match: '/ads/ad_1/archive', json: {} },
    { method: 'POST', match: '/ads/ad_1/activate', json: {} },
  ]);
  const r = await ads.openai_ads.deleteObject({ id: 'ad_1', level: 'ad', confirm: true });
  assert.equal(r.status, 'ARCHIVED');
  await rejectsKind(t, ads.openai_ads.setStatus({ id: 'ad_1', level: 'ad', status: 'ACTIVE' }), 'confirm_required');
  await ads.openai_ads.setStatus({ id: 'ad_1', level: 'ad', status: 'ACTIVE', confirm: true });
  assert.match(fetch.calls.at(-1).url, /\/ads\/ad_1\/activate$/);
});
