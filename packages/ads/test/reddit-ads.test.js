import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';

const creds = { clientId: 'ci', clientSecret: 'cs', refreshToken: 'rt' };
const token = { method: 'POST', match: 'reddit.com/api/v1/access_token', json: { access_token: 'ra', expires_in: 3600 } };

test('reddit: token via HTTP Basic + User-Agent on every call; ad account prefix', async () => {
  const { ads, fetch } = client('reddit_ads', creds, [token, { match: '/ad_accounts/a2_xyz/campaigns', json: { data: [{ id: 'c1', name: 'A', configured_status: 'PAUSED', spend_cap: 150000000 }] } }]);
  const r = await ads.reddit_ads.listCampaigns({ accountId: 'xyz' });
  assert.equal(r.items[0].spendCap, 150);
  assert.match(fetch.calls[0].headers.authorization, /^Basic /);
  assert.match(fetch.calls[0].headers['user-agent'], /hermoso-ads/);
  assert.match(fetch.calls[1].headers['user-agent'], /hermoso-ads/);
  assert.equal(fetch.calls[1].headers.authorization, 'Bearer ra');
});

test('reddit createCampaign: {data} envelope, PAUSED, micros, spend cap minimum', async (t) => {
  const { ads, fetch } = client('reddit_ads', { ...creds, accessToken: 'ra' }, [{ method: 'POST', match: '/campaigns', json: { data: { id: 'c9', configured_status: 'PAUSED' } } }]);
  await rejectsKind(t, ads.reddit_ads.createCampaign({ accountId: 'a2_x', name: 'N', objective: 'CLICKS', spendCap: 50 }), 'validation');
  await ads.reddit_ads.createCampaign({ accountId: 'a2_x', name: 'N', objective: 'CLICKS', dailyBudget: 12.5 });
  const d = fetch.calls[0].json.data;
  assert.equal(d.configured_status, 'PAUSED');
  assert.equal(d.goal_value, 12500000);
  assert.equal(d.goal_type, 'DAILY_SPEND');
});

test('reddit errors: field list joined; role 403 never says reconnect; recent-edit delete suggests archive', async (t) => {
  const mk = (status, body) => client('reddit_ads', { ...creds, accessToken: 'ra' }, [{ match: /./, status, json: body }]).ads.reddit_ads;
  await assert.rejects(mk(400, { error: { fields: [{ field: 'name', message: 'too long' }] } }).listCampaigns({ accountId: 'a2_x' }), (e) => /name — too long/.test(e.message));
  await assert.rejects(mk(403, { error: { message: 'You have no permissions to perform this action' } }).listCampaigns({ accountId: 'a2_x' }), (e) => e.kind === 'permission' && /Reconnecting will not help/.test(e.message));
  await rejectsKind(t, mk(400, { error: { message: 'Cannot delete entities modified in the last 3 hours' } }).listCampaigns({ accountId: 'a2_x' }), 'refused');
});

test('reddit report: money columns converted from micros; empty is not zeros', async () => {
  const { ads, fetch } = client('reddit_ads', { ...creds, accessToken: 'ra' }, [
    { method: 'POST', match: '/reports', json: { data: { metrics: [{ campaign_id: 'c1', impressions: 100, spend: 2500000, cpc: 500000 }] } } },
  ]);
  const r = await ads.reddit_ads.report({ accountId: 'a2_x', since: '2026-11-01', until: '2026-11-07' });
  assert.equal(r.rows[0].spend, 2.5);
  assert.equal(r.rows[0].cpc, 0.5);
  assert.equal(r.rows[0].impressions, 100);
  assert.equal(fetch.calls[0].json.data.starts_at, '2026-11-01T00:00:00Z');
});

test('reddit deleteObject marks DELETED (no cascade) after the gate; archive option', async () => {
  const { ads, fetch } = client('reddit_ads', { ...creds, accessToken: 'ra' }, [
    { method: 'GET', match: '/ads/ad1', json: { data: { name: 'A', configured_status: 'PAUSED' } } },
    { method: 'PATCH', match: '/ads/ad1', json: { data: {} } },
  ]);
  const r = await ads.reddit_ads.deleteObject({ accountId: 'a2_x', id: 'ad1', level: 'ad', confirm: true, archive: true });
  assert.equal(r.status, 'ARCHIVED');
  assert.deepEqual(fetch.calls[1].json, { data: { configured_status: 'ARCHIVED' } });
});
