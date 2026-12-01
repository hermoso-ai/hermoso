import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { client, rejectsKind } from './helpers.js';
import { clientSecretJwt, generateAppleKeyPair, _clearAppleTokens } from '../src/platforms/apple-ads.js';

const keys = generateAppleKeyPair();
const creds = { clientId: 'SEARCHADS.abc', teamId: 'SEARCHADS.abc', keyId: 'k1', privateKey: keys.privateKey, accountId: '4242' };
const token = { method: 'POST', match: 'appleid.apple.com/auth/oauth2/token', json: { access_token: 'apl', expires_in: 3600 } };
beforeEach(() => _clearAppleTokens());

test('apple client-secret JWT: ES256 with a raw 64-byte R||S signature that verifies', () => {
  const jwt = clientSecretJwt({ ...creds, now: 1_700_000_000 });
  const [h, p, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'k1' });
  const payload = JSON.parse(Buffer.from(p, 'base64url'));
  assert.equal(payload.aud, 'https://appleid.apple.com');
  assert.equal(payload.exp - payload.iat, 1800);
  const sig = Buffer.from(s, 'base64url');
  assert.equal(sig.length, 64);
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey(keys.publicKey), dsaEncoding: 'ieee-p1363' }, sig));
});

test('apple: token exchange, ad account context header, selector query', async () => {
  const { ads, fetch } = client('apple_ads', creds, [token, { method: 'POST', match: '/v1/campaigns/query', json: { data: [{ id: 1, name: 'Brand', status: 'PAUSED', dailyBudget: { value: { amount: '50', currency: 'USD' } } }] } }]);
  const r = await ads.apple_ads.listCampaigns({});
  assert.equal(r.items[0].dailyBudget, '50');
  assert.match(fetch.calls[0].url, /scope=searchadsorg/);
  assert.equal(fetch.calls[1].headers['x-ap-context'], 'adAccountId=4242');
  assert.equal(fetch.calls[1].headers.authorization, 'Bearer apl');
  assert.deepEqual(fetch.calls[1].json, { filters: [], pagination: { offset: 0, pageSize: 1000 } });
});

test('apple createCampaign: PAUSED, manual CPT with no campaign-level bid, ISO checks', async (t) => {
  const { ads, fetch } = client('apple_ads', creds, [token, { method: 'POST', match: '/v1/campaigns', json: { data: { id: 77 } } }]);
  await rejectsKind(t, ads.apple_ads.createCampaign({ name: 'B', appId: '1', countries: ['usa'], dailyBudget: 10, currency: 'USD' }), 'validation');
  const r = await ads.apple_ads.createCampaign({ name: 'B', appId: '123', countries: ['US'], dailyBudget: 10, currency: 'USD' });
  assert.equal(r.id, '77');
  const body = fetch.calls.at(-1).json;
  assert.equal(body.status, 'PAUSED');
  assert.deepEqual(body.dailyBudget, { value: { amount: '10.00', currency: 'USD' } });
  assert.equal(body.bidStrategy.bid, undefined);
});

test('apple errors: details carry the reason; result envelope normalised', async () => {
  const { ads } = client('apple_ads', creds, [token, { method: 'GET', match: '/campaigns/9', json: { result: { id: 9, name: 'R', status: 'ENABLED' } } }]);
  assert.equal((await ads.apple_ads.getCampaign({ id: '9' })).name, 'R');
  const bad = client('apple_ads', creds, [token, { method: 'POST', match: /campaigns$/, status: 400, json: { error: { message: 'Validation errors found', details: [{ message: 'bid must be null', messageCode: 'CAMPAIGN_TARGET_CPA_MUST_BE_NULL' }] } } }]);
  await assert.rejects(bad.ads.apple_ads.createCampaign({ name: 'B', appId: '1', countries: ['US'], dailyBudget: 10, currency: 'USD' }), (e) => /ad group, not the campaign/.test(e.message));
});

test('apple refuses bad credentials clearly', async () => {
  const { ads } = client('apple_ads', creds, [{ method: 'POST', match: 'appleid.apple.com', status: 400, json: { error: 'invalid_client' } }]);
  await assert.rejects(ads.apple_ads.listCampaigns({}), (e) => e.kind === 'auth' && /invalid_client/.test(e.message));
});

test('apple createAdGroup: CPT pricing with the bid on the ad group, startTime always sent', async () => {
  const { ads, fetch } = client('apple_ads', creds, [token, { method: 'POST', match: '/v1/adgroups', json: { data: { id: 5 } } }, { method: 'POST', match: '/v1/keywords', json: { data: { id: 1 } } }]);
  await ads.apple_ads.createAdGroup({ campaignId: '77', name: 'G', bid: 1.2, currency: 'USD', keywords: ['budget app'] });
  const g = fetch.calls[1].json;
  assert.equal(g.pricingModel, 'CPT');
  assert.deepEqual(g.bidStrategy, { bidStrategyType: 'MANUAL_CPT', bidStrategyGoal: 'TAP', bid: { amount: '1.20', currency: 'USD' } });
  assert.ok(g.startTime);
  assert.equal(g.status, 'PAUSED');
  assert.deepEqual(fetch.calls[2].json, { adGroupId: 5, text: 'budget app', matchType: 'EXACT' });
});
