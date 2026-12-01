import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostedCreatorSource, officialCreatorSource, HOSTED_BASE_URL } from '../src/sources/index.js';
import { cmParams, igHandle } from '../src/sources/official.js';
import { mockFetch } from './helpers.js';

test('hosted search: POST /v1/tools/find_creators with a bearer key and the tool arguments as the body', async () => {
  const fetch = mockFetch([[(u) => u.endsWith('/v1/tools/find_creators'), () => ({ body: { object: 'tool_result', tool: 'find_creators', text: '…', data: { creators: [{ key: 'tiktok:leaf.lab', platform: 'tiktok', handle: 'leaf.lab', posts: 3, medianPlays: 12000 }], summary: 'Scanned 9 creators' } } })]]);
  const src = hostedCreatorSource({ apiKey: 'hmk_test', fetch });
  assert.equal(src.expandsQueries, true);
  assert.equal(src.enrichesInSearch, true);
  const r = await src.search({ query: 'matcha', platform: 'TikTok', filters: { limit: 5, minEngagement: 0.03, enrich: true } });
  const call = fetch.calls[0];
  assert.equal(call.url, `${HOSTED_BASE_URL}/v1/tools/find_creators`);
  assert.equal(call.method, 'POST');
  assert.equal(call.headers.authorization, 'Bearer hmk_test');
  assert.equal(call.headers['content-type'], 'application/json');
  assert.deepEqual(call.body, { niche: 'matcha', platforms: ['tiktok'], limit: 5, queries: 3, minEngagement: 0.03, enrich: true });
  assert.equal(r.creators[0].handle, 'leaf.lab');
  assert.deepEqual(r.creators[0].sources, ['hosted']);
  assert.equal(r.cursor, null);
});

test('hosted profile: POST /api/creators/enrich; an unread row is null; errors carry the status', async () => {
  const fetch = mockFetch([
    [(u, i) => u.endsWith('/api/creators/enrich') && JSON.parse(i.body).creators[0].handle === 'found', () => ({ body: { data: { creators: [{ platform: 'instagram', handle: 'found', read: true, followers: 4200, email: 'biz@example.com' }] } } })],
    [(u) => u.endsWith('/api/creators/enrich'), () => ({ body: { data: { creators: [{ platform: 'instagram', handle: 'missing' }] } } })],
  ]);
  const src = hostedCreatorSource({ apiKey: 'k', baseUrl: 'https://example.test/', fetch });
  const p = await src.profile({ platform: 'instagram', handle: '@found' });
  assert.equal(fetch.calls[0].url, 'https://example.test/api/creators/enrich');
  assert.deepEqual(fetch.calls[0].body, { creators: [{ platform: 'instagram', handle: 'found' }] });
  assert.equal(p.followers, 4200);
  assert.equal(await src.profile({ platform: 'instagram', handle: 'missing' }), null);
  const err = hostedCreatorSource({ apiKey: 'k', fetch: mockFetch([[() => true, () => ({ status: 402, body: { error: { message: 'Not enough credits', code: 'insufficient_credits' } } })]]) });
  await assert.rejects(() => err.search({ query: 'x', platform: 'tiktok' }), (e) => e.status === 402 && e.code === 'insufficient_credits');
  await assert.rejects(() => hostedCreatorSource({ apiKey: '', fetch }).search({ query: 'x', platform: 'tiktok' }), (e) => e.code === 'no_api_key');
});

test('hosted source honours HERMOSO_API_BASE when no baseUrl is passed', async () => {
  const prev = process.env.HERMOSO_API_BASE;
  process.env.HERMOSO_API_BASE = 'https://self-hosted.example.test/';
  try {
    const fetch = mockFetch([[(u) => u.endsWith('/api/creators/enrich'), () => ({ body: { data: { creators: [] } } })]]);
    await hostedCreatorSource({ apiKey: 'k', fetch }).profile({ platform: 'instagram', handle: 'x' });
    assert.equal(fetch.calls[0].url, 'https://self-hosted.example.test/api/creators/enrich');
  } finally { if (prev === undefined) delete process.env.HERMOSO_API_BASE; else process.env.HERMOSO_API_BASE = prev; }
});

test('official source needs at least one authorised platform and offers only those', () => {
  assert.throws(() => officialCreatorSource({}), (e) => e.code === 'no_credentials');
  assert.deepEqual(officialCreatorSource({ youtube: { apiKey: 'y' } }).platforms, ['youtube']);
});

test('official Instagram search: creator marketplace on the brand account, follower floors snapped to Meta bands', async () => {
  const fetch = mockFetch([[(u) => u.includes('/creator_marketplace_creators'), () => ({ body: { data: [{ id: '1789', username: 'trail.tess', biography: 'trails', country: 'us', email: 'tess@example.org', insights: { data: [{ name: 'total_followers', values: [{ value: 48000 }] }] } }], paging: { cursors: { after: 'AFTER1' }, next: 'https://next' } } })]]);
  const src = officialCreatorSource({ instagram: { accessToken: 'IGTOKEN', igUserId: '1784000' }, fetch });
  const r = await src.search({ query: '#trail running', platform: 'instagram', filters: { minFollowers: 30000, countries: ['us'], limit: 10 } });
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.origin + u.pathname, 'https://graph.facebook.com/v21.0/1784000/creator_marketplace_creators');
  assert.equal(fetch.calls[0].method, 'GET');
  assert.equal(u.searchParams.get('query'), 'trail running');
  assert.equal(u.searchParams.get('creator_min_followers'), '25000');
  assert.equal(u.searchParams.get('creator_countries'), '["US"]');
  assert.equal(u.searchParams.get('limit'), '10');
  assert.equal(u.searchParams.get('access_token'), 'IGTOKEN');
  assert.match(u.searchParams.get('fields'), /insights\.metrics\(total_followers\)/);
  assert.equal(r.creators[0].handle, 'trail.tess');
  assert.equal(r.creators[0].followers, 48000);
  assert.equal(r.creators[0].country, 'US');
  assert.equal(r.cursor, 'AFTER1');
  assert.equal(cmParams({ cursor: 'C' }).after, 'C');
});

test('official Instagram profile: business_discovery; Meta\'s not-found code is null, other errors throw', async () => {
  const fetch = mockFetch([
    [(u) => u.includes('business_discovery.username(nobody.here)'), () => ({ status: 400, body: { error: { code: 110, error_subcode: 2207013, message: 'Invalid user id' } } })],
    [(u) => u.includes('business_discovery.username(rate.limited)'), () => ({ status: 400, body: { error: { code: 4, message: 'Application request limit reached' } } })],
    [(u) => u.includes('business_discovery'), () => ({ body: { business_discovery: { id: '1789001', username: 'clay.studio', name: 'Clay Studio', followers_count: 9100, media_count: 210, website: 'https://clay.test' } } })],
  ]);
  const src = officialCreatorSource({ instagram: { accessToken: 'T', igUserId: '42' }, fetch });
  const p = await src.profile({ platform: 'instagram', handle: 'https://www.instagram.com/Clay.Studio/' });
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.pathname, '/v21.0/42');
  assert.match(u.searchParams.get('fields'), /^business_discovery\.username\(clay\.studio\)\{id,username,name,biography,followers_count/);
  assert.equal(p.id, '1789001');
  assert.equal(p.followers, 9100);
  assert.equal(await src.profile({ platform: 'instagram', handle: 'nobody.here' }), null);
  await assert.rejects(() => src.profile({ platform: 'instagram', handle: 'rate.limited' }), (e) => e.code === 'instagram_error');
  await assert.rejects(() => src.profile({ platform: 'instagram', handle: 'bad handle!' }), (e) => e.code === 'bad_handle');
  assert.equal(fetch.calls.length, 3, 'an impossible handle costs no request');
  assert.equal(igHandle('@Ok_Name').handle, 'ok_name');
});

test('official YouTube: channel search then one statistics call; profile by handle; key as a query param', async () => {
  const fetch = mockFetch([
    [(u) => u.includes('/youtube/v3/search'), () => ({ body: { items: [{ id: { channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa' } }, { id: { channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb' } }], nextPageToken: 'PAGE2' } })],
    [(u) => u.includes('/youtube/v3/channels'), (u) => {
      if (new URL(u).searchParams.get('forHandle')) return { body: { items: [{ id: 'UCcccccccccccccccccccccc', snippet: { title: 'Bread Lab', customUrl: '@breadlab', country: 'GB' }, statistics: { subscriberCount: '81000', videoCount: '90' } }] } };
      return { body: { items: [
        { id: 'UCbbbbbbbbbbbbbbbbbbbbbb', snippet: { title: 'Two', customUrl: '@two.channel' }, statistics: { hiddenSubscriberCount: true } },
        { id: 'UCaaaaaaaaaaaaaaaaaaaaaa', snippet: { title: 'One', customUrl: '@onechannel', country: 'us' }, statistics: { subscriberCount: '1200' } },
      ] } };
    }],
  ]);
  const src = officialCreatorSource({ youtube: { apiKey: 'YTKEY' }, fetch });
  const r = await src.search({ query: 'sourdough', platform: 'youtube', filters: { limit: 2, countries: ['us'] } });
  const s1 = new URL(fetch.calls[0].url);
  assert.equal(s1.pathname, '/youtube/v3/search');
  assert.equal(s1.searchParams.get('type'), 'channel');
  assert.equal(s1.searchParams.get('q'), 'sourdough');
  assert.equal(s1.searchParams.get('maxResults'), '2');
  assert.equal(s1.searchParams.get('regionCode'), 'US');
  assert.equal(s1.searchParams.get('key'), 'YTKEY');
  const s2 = new URL(fetch.calls[1].url);
  assert.equal(s2.searchParams.get('id'), 'UCaaaaaaaaaaaaaaaaaaaaaa,UCbbbbbbbbbbbbbbbbbbbbbb');
  assert.deepEqual(r.creators.map((c) => c.handle), ['onechannel', 'two.channel'], 'search order kept');
  assert.equal(r.creators[0].followers, 1200);
  assert.equal(r.creators[1].followers, null, 'a hidden subscriber count is unknown, not 0');
  assert.equal(r.cursor, 'PAGE2');
  const p = await src.profile({ platform: 'youtube', handle: '@breadlab' });
  assert.equal(new URL(fetch.calls[2].url).searchParams.get('forHandle'), '@breadlab');
  assert.equal(p.followers, 81000);
  await assert.rejects(() => src.search({ query: 'x', platform: 'tiktok' }), (e) => e.code === 'unsupported_platform');
});

test('official YouTube with an OAuth token sends it as a bearer header, not a key', async () => {
  const fetch = mockFetch([[() => true, () => ({ body: { items: [] } })]]);
  const src = officialCreatorSource({ youtube: { accessToken: 'ya29.tok' }, fetch });
  await src.search({ query: 'x', platform: 'youtube' });
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer ya29.tok');
  assert.equal(new URL(fetch.calls[0].url).searchParams.get('key'), null);
});
