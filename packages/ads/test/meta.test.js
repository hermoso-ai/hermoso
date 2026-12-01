import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';

const creds = { accessToken: 'tok' };
const form = (call) => Object.fromEntries(new URLSearchParams(call.body));

test('meta listCampaigns: Graph version, bearer auth, cursor', async () => {
  const { ads, fetch } = client('meta', creds, [
    { match: '/act_1/campaigns', json: { data: [{ id: '5', name: 'A', status: 'ACTIVE', effective_status: 'ACTIVE', objective: 'OUTCOME_TRAFFIC', daily_budget: '1000' }], paging: { cursors: { after: 'c2' }, next: 'https://x' } } },
  ]);
  const r = await ads.meta.listCampaigns({ accountId: '1' });
  assert.equal(r.items[0].id, '5');
  assert.equal(r.next, 'c2');
  assert.match(fetch.calls[0].url, /graph\.facebook\.com\/v27\.0\/act_1\/campaigns/);
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer tok');
});

test('meta createCampaign: born paused, special categories always sent, zero-decimal currency, uncapped bid strategy', async () => {
  const { ads, fetch, audit } = client('meta', creds, [
    { method: 'GET', match: /act_1\?fields=currency/, json: { currency: 'JPY' } },
    { method: 'POST', match: '/act_1/campaigns', json: { id: '9' } },
    { method: 'GET', match: '/9?', json: { id: '9', status: 'PAUSED' } },
  ]);
  const r = await ads.meta.createCampaign({ accountId: 'act_1', name: 'Launch', dailyBudget: 500 });
  assert.equal(r.id, '9');
  const body = form(fetch.calls[1]);
  assert.equal(body.status, 'PAUSED');
  assert.equal(body.special_ad_categories, '[]');
  assert.equal(body.daily_budget, '500', 'JPY has no minor unit');
  assert.equal(body.bid_strategy, 'LOWEST_COST_WITHOUT_CAP');
  assert.equal(audit.length, 1);
});

test('meta createCampaign without budget declares ad-set budgets; USD converts to cents', async () => {
  const { ads, fetch } = client('meta', creds, [
    { method: 'POST', match: '/act_1/campaigns', json: { id: '9' } },
    { method: 'GET', match: '/9?', json: { id: '9' } },
  ]);
  await ads.meta.createCampaign({ accountId: '1', name: 'X' });
  assert.equal(form(fetch.calls[0]).is_adset_budget_sharing_enabled, 'false');

  const usd = client('meta', creds, [
    { match: /fields=currency/, json: { currency: 'USD' } },
    { method: 'POST', match: '/campaigns', json: { id: '3' } },
    { match: '/3?', json: {} },
  ]);
  await usd.ads.meta.createCampaign({ accountId: '1', name: 'X', dailyBudget: 25.5 });
  assert.equal(form(usd.fetch.calls[1]).daily_budget, '2550');
});

test('meta refuses: live create, special category without countries, unknown objective', async (t) => {
  const { ads, fetch } = client('meta', creds, []);
  await rejectsKind(t, ads.meta.createCampaign({ accountId: '1', name: 'X', status: 'ACTIVE' }), 'refused');
  await rejectsKind(t, ads.meta.createCampaign({ accountId: '1', name: 'X', specialAdCategories: ['HOUSING'] }), 'validation');
  await rejectsKind(t, ads.meta.createCampaign({ accountId: '1', name: 'X', objective: 'CONVERSIONS' }), 'validation');
  assert.equal(fetch.calls.length, 0, 'nothing was sent');
});

test('meta setStatus: activation needs confirm, pausing does not', async (t) => {
  const { ads, fetch } = client('meta', creds, [
    { method: 'POST', match: '/7', json: { success: true }, repeat: true },
    { method: 'GET', match: '/7?', json: { id: '7', status: 'ACTIVE', effective_status: 'IN_PROCESS' }, repeat: true },
  ]);
  await rejectsKind(t, ads.meta.setStatus({ id: '7', status: 'ACTIVE' }), 'confirm_required');
  assert.equal(fetch.calls.length, 0);
  const on = await ads.meta.setStatus({ id: '7', status: 'ACTIVE', confirm: true });
  assert.match(on.note, /not delivering yet/);
  await ads.meta.setStatus({ id: '7', status: 'PAUSED' });
  assert.equal(form(fetch.calls[2]).status, 'PAUSED');
});

test('meta errors: user message wins, token death, rate limits, missing scope', async (t) => {
  const mk = (error, status = 400) => client('meta', creds, [{ match: '/act_1/campaigns', status, json: { error } }]).ads;
  await assert.rejects(mk({ code: 10, message: 'x', error_user_title: 'Too few followers', error_user_msg: 'The account does not meet the requirement' }).meta.listCampaigns({ accountId: '1' }),
    (e) => e.kind === 'validation' && /does not meet the requirement/.test(e.message));
  await rejectsKind(t, mk({ code: 190, message: 'Session expired' }, 401).meta.listCampaigns({ accountId: '1' }), 'auth');
  await rejectsKind(t, mk({ code: 17, message: 'User request limit reached' }).meta.listCampaigns({ accountId: '1' }), 'rate_limit');
  await rejectsKind(t, mk({ code: 200, message: '(#200) Requires ads_management permission' }, 403).meta.listCampaigns({ accountId: '1' }), 'permission');
  await rejectsKind(t, mk({ code: 100, error_subcode: 2490408, message: 'Invalid' }).meta.listCampaigns({ accountId: '1' }), 'validation');
});

test('meta createAdGroup: refuses a second budget under a budgeted campaign; fills EU DSA from account defaults', async (t) => {
  const cbo = client('meta', creds, [{ match: '/c1?', json: { objective: 'OUTCOME_TRAFFIC', daily_budget: '1000' } }]);
  await rejectsKind(t, cbo.ads.meta.createAdGroup({ accountId: '1', campaignId: 'c1', name: 'S', dailyBudget: 10, countries: ['US'] }), 'validation');

  const { ads, fetch } = client('meta', creds, [
    { match: '/c1?', json: { objective: 'OUTCOME_SALES' } },
    { match: /fields=currency/, json: { currency: 'EUR' } },
    { match: /default_dsa_beneficiary/, json: { default_dsa_beneficiary: 'Brand', default_dsa_payor: 'Brand GmbH' } },
    { method: 'POST', match: '/act_1/adsets', json: { id: 's1' } },
    { match: '/s1?', json: { id: 's1', status: 'PAUSED' } },
  ]);
  const r = await ads.meta.createAdGroup({ accountId: '1', campaignId: 'c1', name: 'S', dailyBudget: 20, countries: ['DE'] });
  const body = form(fetch.calls[3]);
  assert.equal(body.status, 'PAUSED');
  assert.equal(body.dsa_beneficiary, 'Brand');
  assert.equal(body.dsa_payor, 'Brand GmbH');
  assert.equal(body.daily_budget, '2000');
  assert.equal(body.destination_type, undefined, 'no WEBSITE under Sales without a pixel');
  assert.equal(JSON.parse(body.targeting).targeting_automation.advantage_audience, 0);
  assert.ok(r.notes?.length);
});

test('meta createCreative opts out of Advantage+ creative enhancements by default; video needs a thumbnail', async (t) => {
  const { ads, fetch } = client('meta', creds, [{ method: 'POST', match: '/adcreatives', json: { id: 'cr1' } }]);
  await ads.meta.createCreative({ accountId: '1', pageId: 'p', imageHash: 'h', link: 'https://x.test', message: 'Hi' });
  const dof = JSON.parse(form(fetch.calls[0]).degrees_of_freedom_spec).creative_features_spec;
  assert.equal(dof.text_optimizations.enroll_status, 'OPT_OUT');
  assert.equal(Object.values(dof).every((v) => v.enroll_status === 'OPT_OUT'), true);
  await rejectsKind(t, ads.meta.createCreative({ accountId: '1', pageId: 'p', videoId: 'v' }), 'validation');
});

test('meta deleteObject: gated on blast radius, then deletes ads, ad sets, campaign (no cascade)', async (t) => {
  const routes = () => [
    { method: 'GET', match: /\/c1\?fields=id%2Cname/, json: { id: 'c1', name: 'Spring', effective_status: 'PAUSED' } },
    { method: 'GET', match: /c1\/adsets\?summary/, json: { summary: { total_count: 1 } } },
    { method: 'GET', match: /c1\/ads\?summary/, json: { summary: { total_count: 2 } } },
  ];
  const gated = client('meta', creds, routes());
  await assert.rejects(gated.ads.meta.deleteObject({ id: 'c1', level: 'campaign', confirm: true }), (e) => e.kind === 'confirm_required' && /confirmChildren: 3/.test(e.message));

  const { ads, fetch } = client('meta', creds, [
    ...routes(),
    { method: 'GET', match: /c1\/ads\?fields=id/, json: { data: [{ id: 'a1' }, { id: 'a2' }] } },
    { method: 'GET', match: /c1\/adsets\?fields=id/, json: { data: [{ id: 's1' }] } },
    { method: 'DELETE', match: /./, json: { success: true }, repeat: true },
  ]);
  const r = await ads.meta.deleteObject({ id: 'c1', level: 'campaign', confirm: true, confirmName: 'Spring', confirmChildren: 3 });
  assert.deepEqual(r.deleted.map((d) => d.id), ['a1', 'a2', 's1', 'c1']);
  assert.deepEqual(fetch.calls.filter((c) => c.method === 'DELETE').map((c) => c.url.split('/').pop()), ['a1', 'a2', 's1', 'c1']);
});

test('meta setBudget: raise needs confirm, lowering is free, currency respected', async (t) => {
  const routes = () => [
    { match: /\/s1\?fields=daily_budget%2Clifetime/, json: { daily_budget: '2000', account_id: '1', effective_status: 'ACTIVE' } },
    { match: /fields=currency/, json: { currency: 'USD' } },
  ];
  await rejectsKind(t, client('meta', creds, routes()).ads.meta.setBudget({ id: 's1', amount: 30 }), 'confirm_required');
  const { ads, fetch } = client('meta', creds, [...routes(), { method: 'POST', match: '/s1', json: { success: true } }, { match: /\/s1\?fields=daily_budget$/, json: { daily_budget: '1000' } }]);
  const r = await ads.meta.setBudget({ id: 's1', amount: 10 });
  assert.equal(form(fetch.calls[2]).daily_budget, '1000');
  assert.equal(r.dailyBudget, 10);
});

test('meta searchTargeting maps friendly types to Graph search types', async () => {
  const { ads, fetch } = client('meta', creds, [{ match: '/search', json: { data: [{ id: '6003', name: 'Yoga', audience_size_lower_bound: 1, path: ['Fitness'] }] } }]);
  const r = await ads.meta.searchTargeting({ type: 'interests', query: 'yoga' });
  assert.equal(r.items[0].name, 'Yoga');
  assert.match(fetch.calls[0].url, /type=adinterest/);
});
