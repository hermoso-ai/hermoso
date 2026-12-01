import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';

const creds = { accessToken: 'pt' };

test('pinterest createCampaign: array body, PAUSED, micros; per-item exceptions in a 200 fail the call', async (t) => {
  const { ads, fetch } = client('pinterest_ads', creds, [{ method: 'POST', match: '/ad_accounts/1/campaigns', json: { items: [{ data: { id: 'c1' }, exceptions: [] }] } }]);
  const r = await ads.pinterest_ads.createCampaign({ accountId: '1', name: 'Spring', objective: 'CONSIDERATION', dailyBudget: 20 });
  assert.equal(r.id, 'c1');
  assert.ok(Array.isArray(fetch.calls[0].json));
  assert.equal(fetch.calls[0].json[0].status, 'PAUSED');
  assert.equal(fetch.calls[0].json[0].daily_spend_cap, 20000000);

  const bad = client('pinterest_ads', creds, [{ method: 'POST', match: /./, json: { items: [{ data: null, exceptions: { code: 1, message: 'Invalid objective' } }] } }]);
  await assert.rejects(bad.ads.pinterest_ads.createCampaign({ accountId: '1', name: 'S', objective: 'SALES' }), (e) => e.kind === 'validation' && /Invalid objective/.test(e.message));
  await rejectsKind(t, ads.pinterest_ads.createCampaign({ accountId: '1', name: 'S', objective: 'SALES', dailyBudget: 1, lifetimeBudget: 2 }), 'validation');
});

test('pinterest createAdGroup: bid and GEO required; billing event checked against the objective', async (t) => {
  const camp = { method: 'GET', match: '/campaigns/c1', json: { objective_type: 'CONSIDERATION', is_campaign_budget_optimization: true }, repeat: true };
  const { ads, fetch } = client('pinterest_ads', creds, [camp, { method: 'POST', match: '/ad_groups', json: { items: [{ data: { id: 'g1' } }] } }]);
  await rejectsKind(t, ads.pinterest_ads.createAdGroup({ accountId: '1', campaignId: 'c1', name: 'G', bid: 1 }), 'validation');
  await rejectsKind(t, ads.pinterest_ads.createAdGroup({ accountId: '1', campaignId: 'c1', name: 'G', bid: 1, countries: ['US'], billableEvent: 'IMPRESSION' }), 'validation');
  await ads.pinterest_ads.createAdGroup({ accountId: '1', campaignId: 'c1', name: 'G', bid: 1.5, countries: ['US'] });
  const g = fetch.calls.at(-1).json[0];
  assert.equal(g.billable_event, 'CLICKTHROUGH');
  assert.equal(g.budget_type, 'CBO_ADGROUP');
  assert.equal(g.bid_in_micro_currency, 1500000);
  assert.deepEqual(g.targeting_spec, { GEO: ['US'] });
});

test('pinterest deleteObject archives (no delete in v5) after the gate', async () => {
  const { ads, fetch } = client('pinterest_ads', creds, [
    { method: 'GET', match: '/campaigns/c1', json: { name: 'Old', status: 'PAUSED' } },
    { method: 'GET', match: '/ad_groups?', json: { items: [] } },
    { method: 'PATCH', match: '/campaigns', json: { items: [{ data: { id: 'c1', status: 'ARCHIVED' } }] } },
  ]);
  const r = await ads.pinterest_ads.deleteObject({ accountId: '1', id: 'c1', level: 'campaign', confirm: true });
  assert.equal(r.status, 'ARCHIVED');
  assert.deepEqual(fetch.calls[2].json, [{ id: 'c1', status: 'ARCHIVED' }]);
});

test('pinterest: sandboxed (trial) pins and trial access are explained; report needs ids below account level', async (t) => {
  const trial = client('pinterest_ads', creds, [{ match: /./, status: 403, json: { code: 29, message: 'Trial access may not create Pins' } }]);
  await assert.rejects(trial.ads.pinterest_ads.listCampaigns({ accountId: '1' }), (e) => e.kind === 'permission' && /Standard access/.test(e.message));
  const { ads } = client('pinterest_ads', creds, []);
  await rejectsKind(t, ads.pinterest_ads.report({ accountId: '1', level: 'campaign' }), 'validation');
});

test('pinterest refresh uses HTTP Basic client auth', async () => {
  const { ads, fetch } = client('pinterest_ads', { refreshToken: 'r', clientId: 'a', clientSecret: 'b' }, [
    { method: 'POST', match: '/v5/oauth/token', json: { access_token: 'new', expires_in: 2592000 } },
    { match: '/ad_accounts', json: { items: [] } },
  ]);
  await ads.pinterest_ads.listAccounts();
  assert.equal(fetch.calls[0].headers.authorization, 'Basic ' + Buffer.from('a:b').toString('base64'));
});
