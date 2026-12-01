import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';

const creds = { clientId: 'c', clientSecret: 's', refreshToken: 'r', accessToken: 'sa', expiresAt: Date.now() + 3600000 };

test('snapchat createCampaign: plural wrapper, PAUSED, micros, retired objectives refused', async (t) => {
  const { ads, fetch } = client('snapchat_ads', creds, [{ method: 'POST', match: '/adaccounts/acc/campaigns', json: { request_status: 'SUCCESS', campaigns: [{ sub_request_status: 'SUCCESS', campaign: { id: 'c1' } }] } }]);
  await rejectsKind(t, ads.snapchat_ads.createCampaign({ accountId: 'acc', name: 'N', objective: 'WEB_CONVERSION' }), 'validation');
  const r = await ads.snapchat_ads.createCampaign({ accountId: 'acc', name: 'N', objective: 'TRAFFIC', dailyBudget: 20 });
  assert.equal(r.id, 'c1');
  const c = fetch.calls[0].json.campaigns[0];
  assert.equal(c.status, 'PAUSED');
  assert.equal(c.daily_budget_micro, 20000000);
  assert.equal(c.objective_v2_properties.objective_v2_type, 'TRAFFIC');
});

test('snapchat: a failed sub-request inside a SUCCESS envelope is an error', async () => {
  const { ads } = client('snapchat_ads', creds, [{ method: 'POST', match: /./, json: { request_status: 'SUCCESS', campaigns: [{ sub_request_status: 'ERROR', sub_request_error_reason: 'Start time is in the past' }] } }]);
  await assert.rejects(ads.snapchat_ads.createCampaign({ accountId: 'acc', name: 'N', objective: 'TRAFFIC' }), (e) => /Start time is in the past/.test(e.message));
});

test('snapchat: 34-character headline and minimum daily budget are refused before any call', async (t) => {
  const { ads, fetch } = client('snapchat_ads', creds, []);
  await assert.rejects(ads.snapchat_ads.createCreative({ accountId: 'acc', mediaId: 'm', name: 'C', profileId: 'p', headline: 'x'.repeat(35) }), (e) => e.field === 'headline' && e.max === 34);
  await rejectsKind(t, ads.snapchat_ads.createCampaign({ accountId: 'acc', name: 'N', objective: 'TRAFFIC', dailyBudget: 4 }), 'validation');
  assert.equal(fetch.calls.length, 0);
});

test('snapchat setStatus: JSON Patch on the nested path', async () => {
  const { ads, fetch } = client('snapchat_ads', creds, [
    { method: 'GET', match: '/adsquads/s1', json: { adsquads: [{ adsquad: { id: 's1', campaign_id: 'c1', status: 'ACTIVE' } }] } },
    { method: 'PATCH', match: '/campaigns/c1/adsquads/s1', json: { request_status: 'SUCCESS' } },
  ]);
  await ads.snapchat_ads.setStatus({ id: 's1', level: 'adGroup', status: 'PAUSED' });
  const p = fetch.calls[1];
  assert.equal(p.headers['content-type'], 'application/json-patch+json');
  assert.deepEqual(p.json, [{ op: 'replace', path: '/status', value: 'PAUSED' }]);
});

test('snapchat report: spend converted from micros', async () => {
  const { ads } = client('snapchat_ads', creds, [{ match: '/campaigns/c1/stats', json: { request_status: 'SUCCESS', total_stats: [{ sub_request_status: 'SUCCESS', total_stat: { id: 'c1', stats: { impressions: 10, spend: 3000000 } } }] } }]);
  const r = await ads.snapchat_ads.report({ id: 'c1', since: '2026-11-01', until: '2026-11-07' });
  assert.equal(r.rows[0].stats.spend, 3);
});
