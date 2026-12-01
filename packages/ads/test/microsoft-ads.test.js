import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind, makeZip } from './helpers.js';

const creds = { clientId: 'c', refreshToken: 'r', accessToken: 'at', developerToken: 'dev', customerId: '555' };

test('microsoft listCampaigns: flags enum as comma string, extra fields, customer headers', async () => {
  const { ads, fetch } = client('microsoft_ads', creds, [
    { method: 'POST', match: 'campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByAccountId', json: { Campaigns: [{ Id: 1, Name: 'A', Status: 'Active', DailyBudget: 20, BudgetId: null }], PartialErrors: [] } },
  ]);
  const r = await ads.microsoft_ads.listCampaigns({ accountId: '77' });
  assert.equal(r.items[0].dailyBudget, 20);
  const c = fetch.calls[0];
  assert.equal(c.json.CampaignType, 'Search,Shopping,DynamicSearchAds,Audience,PerformanceMax');
  assert.equal(c.json.ReturnAdditionalFields, 'LifetimeBudgetFields,CpvCpmBiddingScheme');
  assert.equal(c.headers.developertoken, 'dev');
  assert.equal(c.headers.customerid, '555');
  assert.equal(c.headers.customeraccountid, '77');
});

test('microsoft: HTTP 200 with PartialErrors is a failure', async (t) => {
  const { ads } = client('microsoft_ads', creds, [{ method: 'POST', match: /./, json: { CampaignIds: [null], PartialErrors: [{ Code: 1100, Message: 'Campaign name is invalid', FieldPath: 'Name' }] } }, { method: 'POST', match: 'Account/Query', json: { Account: { TimeZone: 'EasternTimeUSCanada' } } }]);
  await assert.rejects(ads.microsoft_ads.createCampaign({ accountId: '7', name: 'X', dailyBudget: 10, timeZone: 'X' }), (e) => e.kind === 'validation' && /Campaign name is invalid/.test(e.message));
});

test('microsoft createCampaign: account time zone, paused, worldwide warning; customer-management calls carry no customer headers', async () => {
  const { ads, fetch } = client('microsoft_ads', creds, [
    { method: 'POST', match: 'clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Account/Query', json: { Account: { TimeZone: 'EasternTimeUSCanada' } } },
    { method: 'POST', match: '/Campaigns', json: { CampaignIds: [42], PartialErrors: [] } },
  ]);
  const r = await ads.microsoft_ads.createCampaign({ accountId: '7', name: 'Search', dailyBudget: 15.239 });
  assert.equal(r.id, '42');
  assert.match(r.warning, /worldwide/);
  assert.equal(fetch.calls[0].headers.customerid, undefined);
  const camp = fetch.calls[1].json.Campaigns[0];
  assert.equal(camp.Status, 'Paused');
  assert.equal(camp.TimeZone, 'EasternTimeUSCanada');
  assert.equal(camp.DailyBudget, 15.24);
});

test('microsoft errors: 105 is credentials/environment, 106 is access', async (t) => {
  const mk = (code) => client('microsoft_ads', creds, [
    { method: 'POST', match: 'login.microsoftonline.com', json: { access_token: 'again', expires_in: 3600 } },
    { method: 'POST', match: 'bingads', status: 400, json: { ApplicationFault: { TrackingId: 't', OperationErrors: [{ Code: code, Message: 'm' }] } }, repeat: true },
  ]).ads;
  await rejectsKind(t, mk(105).microsoft_ads.listCampaigns({ accountId: '1' }), 'auth');
  await rejectsKind(t, mk(106).microsoft_ads.listCampaigns({ accountId: '1' }), 'permission');
});

test('microsoft setBudget: refuses shared budgets, gates raises', async (t) => {
  const shared = client('microsoft_ads', creds, [{ method: 'POST', match: 'QueryByIds', json: { Campaigns: [{ Id: 1, DailyBudget: 10, BudgetId: 99 }] } }]);
  await rejectsKind(t, shared.ads.microsoft_ads.setBudget({ accountId: '1', id: '1', amount: 5 }), 'refused');
  const own = client('microsoft_ads', creds, [{ method: 'POST', match: 'QueryByIds', json: { Campaigns: [{ Id: 1, DailyBudget: 10, BudgetId: 0 }] } }]);
  await rejectsKind(t, own.ads.microsoft_ads.setBudget({ accountId: '1', id: '1', amount: 50 }), 'confirm_required');
});

test('microsoft report: submit, poll, download zipped CSV with preamble and footer', async () => {
  const csv = '﻿"Report Name: x"\r\n"Report Time: y"\r\n\r\nCampaignName,CampaignId,Impressions,Spend\r\nBrand,1,100,2.50\r\n\r\n"©2026 Microsoft Corporation. All rights reserved. "\r\n';
  const { ads } = client('microsoft_ads', creds, [
    { method: 'POST', match: 'GenerateReport/Submit', json: { ReportRequestId: 'rq1' } },
    { method: 'POST', match: 'GenerateReport/Poll', json: { ReportRequestStatus: { Status: 'Success', ReportDownloadUrl: 'https://download.test/r.zip' } } },
    { method: 'GET', match: 'download.test', bytes: makeZip('r.csv', csv), headers: { 'content-type': 'application/zip' } },
  ]);
  const r = await ads.microsoft_ads.report({ accountId: '1', since: '2026-11-01', until: '2026-11-07', pollMs: 0 });
  assert.deepEqual(r.rows, [{ CampaignName: 'Brand', CampaignId: '1', Impressions: '100', Spend: '2.50' }]);
});

test('microsoft report: finished with no URL means no data; still pending returns a resumable id', async () => {
  const none = client('microsoft_ads', creds, [{ method: 'POST', match: 'Poll', json: { ReportRequestStatus: { Status: 'Success' } } }]);
  assert.equal((await none.ads.microsoft_ads.report({ accountId: '1', reportRequestId: 'x' })).rows.length, 0);
  const pending = client('microsoft_ads', creds, [{ method: 'POST', match: 'Poll', json: { ReportRequestStatus: { Status: 'Pending' } }, repeat: true }]);
  const r = await pending.ads.microsoft_ads.report({ accountId: '1', reportRequestId: 'rq9', maxPolls: 2, pollMs: 0 });
  assert.equal(r.pending, true);
  assert.equal(r.reportRequestId, 'rq9');
});

test('microsoft refresh sends the ads resource scope', async () => {
  const { ads, fetch } = client('microsoft_ads', { ...creds, accessToken: undefined }, [
    { method: 'POST', match: 'login.microsoftonline.com', json: { access_token: 'new', refresh_token: 'rotated', expires_in: 3600 } },
    { method: 'POST', match: 'QueryByAccountId', json: { Campaigns: [] } },
  ]);
  await ads.microsoft_ads.listCampaigns({ accountId: '1' });
  assert.equal(new URLSearchParams(fetch.calls[0].body).get('scope'), 'https://ads.microsoft.com/msads.manage offline_access');
  assert.equal(fetch.calls[1].headers.authorization, 'Bearer new');
});
