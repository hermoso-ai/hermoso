import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';
import { _resetAppLovinBudget } from '../src/platforms/applovin-ads.js';

beforeEach(() => _resetAppLovinBudget());

const al = { campaignKey: 'cmk', reportKey: 'rpk', accountId: '42', accountType: 'WEB' };

test('applovin: raw key header on the management host only; create reads back and pauses a live result', async () => {
  const { ads, fetch } = client('applovin_ads', al, [
    { method: 'POST', match: '/manage/v1/campaign/create', json: { id: 7 } },
    { method: 'GET', match: '/manage/v1/campaign/list', json: [{ id: 7, status: 'LIVE', type: 'WEB' }] },
    { method: 'POST', match: '/manage/v1/campaign/update', json: {} },
  ]);
  const r = await ads.applovin_ads.createCampaign({ name: 'Web', dailyBudget: 100, countries: ['us'], goalValue: 20, websiteUrl: 'https://x.test' });
  assert.equal(r.status, 'PAUSED');
  assert.match(r.note, /paused straight away/);
  assert.equal(fetch.calls[0].headers.authorization, 'cmk');
  assert.match(fetch.calls[0].url, /account_id=42/);
  assert.deepEqual(fetch.calls[2].json, { id: '7', type: 'WEB', status: 'PAUSED' });
});

test('applovin: local error budget refuses before AppLovin locks the account; lockout header honoured', async (t) => {
  const failing = client('applovin_ads', al, [{ match: /./, status: 400, json: { error: 'bad' }, repeat: true }]);
  for (let i = 0; i < 20; i++) await assert.rejects(failing.ads.applovin_ads.listCampaigns({}));
  const before = failing.fetch.calls.length;
  await rejectsKind(t, failing.ads.applovin_ads.listCampaigns({}), 'rate_limit');
  assert.equal(failing.fetch.calls.length, before, 'refused locally, nothing sent');

  _resetAppLovinBudget();
  const locked = client('applovin_ads', al, [{ match: /./, status: 429, text: '', headers: { 'x-al-error-code': '100007' }, repeat: true }]);
  await rejectsKind(t, locked.ads.applovin_ads.listCampaigns({}), 'rate_limit');
  await assert.rejects(locked.ads.applovin_ads.listCampaigns({}), (e) => /locked/.test(e.message));
  assert.equal(locked.fetch.calls.length, 1);
});

test('applovin: any budget change on a live campaign needs confirm; missing campaign key is not_connected', async (t) => {
  const { ads } = client('applovin_ads', al, [{ match: '/campaign/list', json: [{ id: 7, status: 'LIVE', type: 'WEB' }] }]);
  await rejectsKind(t, ads.applovin_ads.setBudget({ id: '7', amount: 1 }), 'confirm_required');
  const noKey = client('applovin_ads', { accountId: '42' }, []);
  await rejectsKind(t, noKey.ads.applovin_ads.listCampaigns({}), 'not_connected');
});

test('outbrain: token header, campaign born disabled with language inside targeting, every budget change confirmed', async (t) => {
  const { ads, fetch } = client('outbrain_ads', { token: 'ob' }, [
    { method: 'POST', match: '/marketers/m1/budgets', json: { id: 'b1' } },
    { method: 'POST', match: '/amplify/v0.1/campaigns', json: { id: 'c1', enabled: false } },
    { method: 'GET', match: '/budgets/b1', json: { id: 'b1', name: 'B', amount: 100 } },
  ]);
  const r = await ads.outbrain_ads.createCampaign({ accountId: 'm1', name: 'Native', cpc: 0.5, dailyBudget: 50 });
  assert.equal(r.status, 'PAUSED');
  assert.equal(fetch.calls[0].headers['ob-token-v1'], 'ob');
  assert.equal(fetch.calls[0].json.pacing, 'SPEND_ASAP');
  assert.equal(fetch.calls[1].json.enabled, false);
  assert.deepEqual(fetch.calls[1].json.targeting, { language: 'en' });
  await rejectsKind(t, ads.outbrain_ads.setBudget({ id: 'b1', amount: 10 }), 'confirm_required');
});

test('outbrain: a failed campaign create removes the budget it just made', async () => {
  const { ads, fetch } = client('outbrain_ads', { token: 'ob' }, [
    { method: 'POST', match: '/budgets', json: { id: 'b9' } },
    { method: 'POST', match: '/campaigns', status: 400, json: { message: 'cpc too low' } },
    { method: 'DELETE', match: '/budgets/b9', status: 204, text: '' },
  ]);
  await assert.rejects(ads.outbrain_ads.createCampaign({ accountId: 'm1', name: 'N', cpc: 0.01, dailyBudget: 50 }), /cpc too low/);
  assert.equal(fetch.calls[2].method, 'DELETE');
});

test('taboola: mints a client-credentials token, then reads campaigns', async () => {
  const { ads, fetch } = client('taboola_ads', { clientId: 'a', clientSecret: 'b', accountId: 'acme' }, [
    { method: 'POST', match: '/oauth/token', json: { access_token: 'tb', expires_in: 43200 } },
    { match: '/acme/campaigns/', json: { results: [{ id: 1, name: 'C', is_active: true, status: 'RUNNING' }] } },
  ]);
  const r = await ads.taboola_ads.listCampaigns({});
  assert.equal(r.items[0].name, 'C');
  assert.match(fetch.calls[0].body, /grant_type=client_credentials/);
  assert.equal(fetch.calls[1].headers.authorization, 'Bearer tb');
});

const ttd = { token: 'ttd', partnerId: 'p1' };
test('trade desk: TTD-Auth, v3 reads, campaign born without ad groups', async () => {
  const { ads, fetch } = client('trade_desk', ttd, [
    { method: 'POST', match: '/v3/advertiser/query/partner', json: { Result: [{ AdvertiserId: 'adv', AdvertiserName: 'Acme' }] } },
    { method: 'POST', match: '/workflows/campaign', json: { campaign: { id: 'cmp' } } },
  ]);
  assert.equal((await ads.trade_desk.listAccounts()).items[0].id, 'adv');
  assert.equal(fetch.calls[0].headers['ttd-auth'], 'ttd');
  const r = await ads.trade_desk.createCampaign({ accountId: 'adv', name: 'Q1' });
  assert.match(r.note, /cannot spend/);
});

test('trade desk: campaigns cannot be switched on whole; pausing pauses enabled ad groups; budgets confirmed; archive confirmed', async (t) => {
  const { ads, fetch } = client('trade_desk', ttd, [
    { method: 'POST', match: '/adgroup/query/campaign', json: { Result: [{ AdGroupId: 'g1', IsEnabled: true }, { AdGroupId: 'g2', IsEnabled: false }] } },
    { method: 'PATCH', match: '/workflows/adgroup', json: {} },
    { method: 'GET', match: '/v3/adgroup/g1', json: { RTBAttributes: { BudgetSettings: { Budget: { Amount: 100 } } } } },
  ]);
  await rejectsKind(t, ads.trade_desk.setStatus({ id: 'cmp', level: 'campaign', status: 'ACTIVE', confirm: true }), 'validation');
  const r = await ads.trade_desk.setStatus({ id: 'cmp', level: 'campaign', status: 'PAUSED' });
  assert.deepEqual(r.pausedAdGroups, ['g1']);
  assert.deepEqual(fetch.calls[1].json, { id: 'g1', primaryInput: { isEnabled: false } });
  await rejectsKind(t, ads.trade_desk.setBudget({ id: 'g1', amount: 50 }), 'confirm_required');
  await rejectsKind(t, ads.trade_desk.deleteObject({ id: 'g1', level: 'adGroup' }), 'confirm_required');
});
