import { test } from 'node:test';
import assert from 'node:assert/strict';
import { client, rejectsKind } from './helpers.js';
import { oauth1Header, xUrl, pct } from '../src/platforms/x-ads.js';

const creds = { consumerKey: 'ck', consumerSecret: 'cs', accessToken: 'at', accessTokenSecret: 'ats' };

test('x OAuth 1.0a signature matches the published reference vector', () => {
  const url = xUrl('https://api.twitter.com', '/1.1/statuses/update.json', { include_entities: 'true', status: 'Hello Ladies + Gentlemen, a signed OAuth request!' });
  const reference = {
    consumerKey: 'xvz1evFS4wEEPTGEFPHBog', consumerSecret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
    accessToken: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb', tokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE',
    nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg', timestamp: 1318622958,
  };
  const header = oauth1Header({ method: 'POST', url, ...reference, token: reference.accessToken });
  assert.match(header, /oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"/);
});

test('x percent-encoding is RFC 3986 (the signed bytes are the sent bytes)', () => {
  assert.equal(pct("a!*()'b :"), 'a%21%2A%28%29%27b%20%3A');
  assert.equal(xUrl('https://h', '/p', { t: '2026-11-01T00:00:00Z' }), 'https://h/p?t=2026-11-01T00%3A00%3A00Z');
});

test('x createCampaign: lists usable funding instruments when none given; PAUSED in the query string', async () => {
  const { ads, fetch } = client('x_ads', creds, [
    { match: '/funding_instruments', json: { data: [{ id: 'fi1', type: 'CREDIT_CARD', able_to_fund: true }, { id: 'fi2', able_to_fund: false }] } },
    { method: 'POST', match: '/accounts/18ce/campaigns', json: { data: { id: 'cmp1' } } },
  ]);
  await assert.rejects(ads.x_ads.createCampaign({ accountId: '18ce', name: 'Launch' }), (e) => e.kind === 'validation' && /fi1/.test(e.message) && !/fi2/.test(e.message));
  await ads.x_ads.createCampaign({ accountId: '18ce', name: 'Launch', fundingInstrumentId: 'fi1', dailyBudget: 50 });
  const call = fetch.calls[1];
  const q = new URL(call.url).searchParams;
  assert.equal(q.get('entity_status'), 'PAUSED');
  assert.equal(q.get('daily_budget_amount_local_micro'), '50000000');
  assert.equal(call.body, undefined, 'writes are query-string form params');
  assert.match(call.headers.authorization, /^OAuth .*oauth_signature=/);
});

test('x: promoted posts cannot be paused; errors are classified', async (t) => {
  const { ads } = client('x_ads', creds, []);
  await rejectsKind(t, ads.x_ads.setStatus({ accountId: '1', id: 'p', level: 'ad', status: 'PAUSED' }), 'validation');
  const bad = client('x_ads', creds, [{ match: /./, status: 401, json: { errors: [{ code: 'UNAUTHORIZED_ACCESS', message: 'This request is not properly authenticated' }] } }]);
  await assert.rejects(bad.ads.x_ads.listAccounts(), (e) => e.kind === 'auth' && /signature/.test(e.message));
  const noAds = client('x_ads', creds, [{ match: /./, status: 403, json: { errors: [{ code: 'UNAUTHORIZED_CLIENT_APPLICATION', message: 'x' }] } }]);
  await rejectsKind(t, noAds.ads.x_ads.listAccounts(), 'permission');
});

test('x updateAdGroup reports fields X silently ignored', async () => {
  const { ads } = client('x_ads', creds, [
    { method: 'GET', match: '/line_items/li1', json: { data: { id: 'li1', name: 'Old', entity_status: 'PAUSED' } } },
    { method: 'PUT', match: '/line_items/li1', json: { data: {} } },
    { method: 'GET', match: '/line_items/li1', json: { data: { id: 'li1', name: 'Old', entity_status: 'PAUSED' } } },
  ]);
  const r = await ads.x_ads.updateAdGroup({ accountId: '1', id: 'li1', name: 'New' });
  assert.deepEqual(r.unchanged, ['name']);
});
