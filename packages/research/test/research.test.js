import test from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, hostedClient } from '@hermoso/core';
import {
  createResearch, createResearchTools, memoryProvider, hostedProvider, defineProvider, HOSTED_TOOLS, AD_FIELDS, ADVERTISER_FIELDS,
  normalizeAd, normalizeAds, normalizeAdvertiser, dedupeAds, sortAds, liveLabel, longevityTier, resolvePage, instagramFromHtml,
  cleanCandidates, advertiserIsBrand, CONFIDENT,
} from '../src/index.js';
import { META, META_PAGES, GOOGLE, LINKEDIN, HOME_HTML, NOW, fakeText, fakeHostedFetch } from './fixtures.js';

const provider = () => memoryProvider({ ads: { meta: META, google: GOOGLE, linkedin: LINKEDIN }, advertisers: { meta: META_PAGES } });

test('longevity tiers and labels', () => {
  assert.equal(longevityTier(2), '');
  assert.equal(longevityTier(3), 'testing');
  assert.equal(longevityTier(10), 'likely profitable');
  assert.equal(longevityTier(20), 'proven');
  assert.equal(liveLabel(45), '45d live · evergreen');
  assert.equal(liveLabel(1), '1d live');
});

test('a neutral ad is completed, and catalog templates never leak', () => {
  const a = normalizeAd(META[0], { platform: 'meta', now: NOW });
  assert.deepEqual(Object.keys(a), [...AD_FIELDS]);
  assert.equal(a.platform, 'meta');
  assert.equal(a.advertiser, 'Northwind Coffee');
  assert.equal(a.runDays, 121);
  assert.match(a.live, /evergreen/);
  assert.deepEqual(a.platforms, ['facebook', 'instagram']);
  const cat = normalizeAd(META[3], { platform: 'meta', now: NOW });
  assert.equal(cat.catalogAd, true);
  assert.equal(cat.format, 'carousel');
  assert.ok(!/\{\{/.test(cat.body + cat.headline), cat.body);
  assert.equal(cat.body, 'Shop Night Roast from Northwind Coffee');
  assert.deepEqual(cat.media[0], { type: 'image', url: 'https://cdn-a.example/c1.jpg' }, 'card words fill the template and are not carried on media');
  assert.equal(cat.runDays, 19, 'an ended ad runs from start to end, not to now');
  assert.equal(normalizeAd({ runDays: 40, body: 'x' }, { platform: 'meta', now: NOW }).live, '40d live · evergreen', 'a source with only a run length keeps it');
  assert.equal(normalizeAd(null), null);
});

test('advertisers are neutral', () => {
  assert.deepEqual(normalizeAdvertiser({ id: 7, name: 'Northwind Coffee', instagram: '@northwindcoffee', likes: '12000' }),
    { id: '7', name: 'Northwind Coffee', domain: null, instagram: 'northwindcoffee', likes: 12000, category: null, confirmed: false });
  assert.deepEqual(Object.keys(normalizeAdvertiser({ name: 'x' })), [...ADVERTISER_FIELDS]);
  assert.equal(normalizeAdvertiser({}), null);
});

test('dedupe drops a re-served asset but keeps an A/B test of the same copy', () => {
  const ads = normalizeAds('meta', META.slice(0, 3), { now: NOW });
  const kept = dedupeAds(ads);
  assert.deepEqual(kept.map((a) => a.id), ['1', '3']);
});

test('sort: longest running first, ties keep order', () => {
  const ads = normalizeAds('meta', META, { now: NOW });
  assert.equal(sortAds(ads, 'longest_running')[0].id, '1');
  assert.equal(sortAds(ads, 'newest')[0].id, '3');
  assert.throws(() => sortAds(ads, 'random'), /Unknown sort/);
});

test('page resolution: the website\'s Instagram handle is decisive over popularity', () => {
  assert.equal(instagramFromHtml(HOME_HTML), 'northwindcoffee');
  assert.equal(instagramFromHtml('<a href="https://instagram.com/p/xyz/">'), '');
  const r = resolvePage(META_PAGES, { name: 'Northwind Coffee', domain: 'northwind.example', instagram: 'northwindcoffee' });
  assert.equal(r.page.id, '100');
  assert.equal(r.score, 100);
  const namesake = resolvePage([{ id: '5', name: 'Acme Outdoor Rentals', likes: 5e6 }], { name: 'Acme', domain: 'acme.example' });
  assert.equal(namesake.page, null, 'a namesake is never a confident match');
  assert.ok(namesake.score < CONFIDENT);
  assert.ok(resolvePage([{ id: '1', name: 'Acme Co', confirmed: true }], { name: 'Acme' }).confident, 'a page the source confirmed is used');
  assert.equal(resolvePage([{ id: '1', name: 'Acme Co', confirmed: true, instagram: 'other' }], { name: 'Acme', instagram: 'acme' }).confident, false, 'unless the brand links a different Instagram');
});

test('a name-only library keeps the brand and drops a namesake', () => {
  const ads = normalizeAds('linkedin', LINKEDIN, { now: NOW });
  assert.equal(advertiserIsBrand(ads[0], 'Northwind Coffee', 'northwind.example'), true);
  assert.equal(advertiserIsBrand(ads[1], 'Northwind Coffee', 'northwind.example'), false);
});

test('an advertiser label never shows a bare advertiser id', () => {
  const [g] = normalizeAds('google', GOOGLE, { now: NOW, fallbackName: 'Northwind Coffee' });
  assert.equal(g.advertiser, 'northwind.example');
});

test('pullCompetitorAds resolves the page, dedupes, filters, and reports a failed read as null', async () => {
  const r = createResearch({ provider: provider(), fetchPage: async () => HOME_HTML });
  const out = await r.pullCompetitorAds({ name: 'Northwind Coffee', domain: 'northwind.example', platforms: ['meta', 'google', 'linkedin'] });
  assert.ok(out.ads.meta.length >= 3);
  assert.ok(out.ads.meta.every((a) => a.advertiser === 'Northwind Coffee'), 'the fan page is never mixed in');
  assert.equal(out.ads.google.length, 1);
  assert.deepEqual(out.ads.linkedin.map((a) => a.id), ['11']);

  const broken = defineProvider({ id: 'broken', platforms: ['meta'], searchAds: async () => ({ ads: [] }), findAdvertisers: async () => { throw new Error('upstream down'); }, companyAds: async () => ({ ads: [] }) });
  const r2 = createResearch({ provider: broken, fetchPage: async () => '' });
  const out2 = await r2.pullCompetitorAds({ name: 'X' });
  assert.equal(out2.ads.meta, null);
  assert.match(out2.notes[0], /upstream down/);
});

test('an uncertain page match returns no ads and a note', async () => {
  const p = memoryProvider({ ads: { meta: META }, advertisers: { meta: [{ id: '5', name: 'Acme Outdoor Rentals', likes: 5e6 }] } });
  const r = createResearch({ provider: p, fetchPage: async () => '' });
  const out = await r.pullCompetitorAds({ name: 'Acme', domain: 'acme.example' });
  assert.deepEqual(out.ads.meta, []);
  assert.match(out.notes[0], /no page confidently matches/);
});

test('billing hooks wrap every data call, and release on failure', async () => {
  const seen = [];
  setHooks({ billing: { reserve: async (r) => { seen.push(['reserve', r.op]); return { ok: true, holdId: 'h' }; }, settle: async (id) => seen.push(['settle', id]), release: async (id) => seen.push(['release', id]) } });
  try {
    const r = createResearch({ provider: provider() });
    await r.searchAds({ platform: 'meta', query: 'cold brew' });
    const bad = createResearch({ provider: defineProvider({ id: 'b', searchAds: async () => { throw new Error('x'); }, companyAds: async () => ({}), findAdvertisers: async () => ({}) }) });
    await assert.rejects(bad.searchAds({ platform: 'meta', query: 'q' }));
    assert.deepEqual(seen, [['reserve', 'research.search.meta'], ['settle', 'h'], ['reserve', 'research.search.meta'], ['release', 'h']]);
  } finally {
    setHooks({ billing: { reserve: async () => ({ ok: true, holdId: null }), settle: async () => {}, release: async () => {} } });
  }
});

test('findCompetitors cleans the model\'s brands', async () => {
  const text = fakeText({
    'company,brands': { company: 'Northwind Coffee', brands: [
      { name: 'Northwind Coffee', domain: 'www.northwind.example', kind: 'competitor', reason: 'self' },
      { name: 'Rival', domain: 'https://rival.example/shop', kind: 'competitor', reason: 'cold brew' },
      { name: 'Rival dup', domain: 'rival.example', kind: 'similar', reason: 'dup' },
      { name: 'G2', domain: 'g2.com', kind: 'similar', reason: 'reviews' },
      { name: 'Amazon', domain: 'amazon.com', kind: 'similar', reason: 'marketplace' },
    ] },
  });
  const r = createResearch({ provider: provider(), text, fetchPage: async () => HOME_HTML });
  const out = await r.findCompetitors({ domain: 'northwind.example' });
  assert.deepEqual(out.candidates.map((c) => c.domain), ['rival.example']);
  assert.match(text.calls[0].messages[0].content, /Cold brew for slow mornings/, 'the home page grounds the prompt');
  const insp = await r.findCompetitors({ domain: 'northwind.example', mode: 'inspiration' });
  assert.equal(insp.candidates[0].seed, true);
  assert.equal(cleanCandidates([{ name: 'a', domain: 'not a domain' }]).length, 0);
});

test('tools: shape, summaries and a teardown on pulled ads', async () => {
  const text = fakeText({
    'hook_taxonomy,campaigns,white_space,counter_plays,not_saying': (req) => {
      assert.match(req.messages[0].content, /Tired by 3pm/);
      return { hook_taxonomy: [{ type: 'question', count: 2, example: 'Tired by 3pm?' }], campaigns: [], white_space: [], counter_plays: [], not_saying: ['one cup'] };
    },
  });
  const tools = createResearchTools({ provider: provider(), text, fetchPage: async () => HOME_HTML });
  for (const t of tools) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(typeof t.run, 'function');
  }
  const search = tools.find((t) => t.name === 'search_ad_library');
  const out = await search.run({ platform: 'meta', query: 'Tired by' });
  assert.match(search.summarize(out), /Northwind Coffee/);
  const td = await tools.find((t) => t.name === 'competitor_teardown').run({ name: 'Northwind Coffee', domain: 'northwind.example' }, {});
  assert.equal(td.hook_taxonomy[0].type, 'question');
  assert.ok(td.adsAnalysed >= 3);
});

const PUBLIC_ARGS = {
  search_meta_ads: ['query', 'companyName', 'domain', 'pageId', 'country', 'status', 'mediaType', 'limit'],
  search_google_ads: ['domain', 'advertiserId', 'region', 'limit'],
  search_linkedin_ads: ['company', 'keyword', 'companyId', 'countries', 'limit'],
};
const OPAQUE = 'opaque/Zm9v+YmFy==';
const META_ROWS = [
  { advertiser: 'Northwind Coffee', body: 'Tired by 3pm? One cup fixes that.', cta: 'Shop now', link: 'https://northwind.example/cold-brew', dates: 'Mar 1 -> now · 121d', media: 'https://cdn-a.example/v/zzz.mp4', thumb: 'https://cdn-a.example/p.jpg' },
  { advertiser: 'Northwind Coffee', body: 'Night Roast, dark and smooth.', dates: 'Jan 1 -> Jan 20 · 19d', media: 'https://cdn-a.example/c1.jpg', thumb: 'https://cdn-a.example/c1.jpg' },
];
const hostedAnswers = {
  search_meta_ads: (a) => {
    if (a.companyName === 'Northwind Coffee') return { found: 1, ads: META_ROWS.slice(0, 1), advertiser: { name: 'Northwind Coffee', pageId: '100', confirmed: true } };
    if (a.companyName) return { found: 0, ads: [], advertiser: { confirmed: false, candidates: [{ pageId: '5', name: 'Acme Outdoor Rentals', instagram: 'acmerentals', likes: 5000000 }] } };
    return { found: 2, ads: META_ROWS };
  },
  search_google_ads: () => ({ found: 1, ads: [{ advertiser: 'AR01234567890', format: 'TEXT', url: 'https://adstransparency.google.com/x', startDate: '2026-02-01', endDate: '2026-06-29' }] }),
  search_linkedin_ads: (a) => (a.cursor === OPAQUE
    ? { found: 2, ads: [{ advertiser: 'Northwind Coffee Inc', headline: 'Team coffee', description: 'Second page', dates: '2026-05-01' }] }
    : { found: 2, ads: [{ advertiser: 'Northwind Coffee Inc', headline: 'Office coffee, solved', description: 'Cold brew for teams', cta: 'Learn more', link: 'https://northwind.example/teams', video: 'https://media.example/v/1', image: 'https://media.example/p/1.jpg', dates: '2026-04-01 → 2026-05-01', impressions: '1k-5k' }], cursor: OPAQUE }),
};
const hosted = () => {
  const f = fakeHostedFetch(hostedAnswers);
  const client = hostedClient({ apiKey: 'hk_test', baseUrl: 'https://hermoso.test', fetch: f.fetch, retryWaitsMs: [] });
  return { requests: f.requests, provider: hostedProvider({ client, now: () => NOW }) };
};
function assertOnlyPublicToolCalls(requests) {
  assert.ok(requests.length > 0);
  for (const r of requests) {
    assert.equal(r.method, 'POST');
    const m = /^\/v1\/tools\/([a-z_]+)$/.exec(r.path);
    assert.ok(m && PUBLIC_ARGS[m[1]], `only the public tool endpoints are called (got ${r.path})`);
    assert.deepEqual(r.query, {}, 'no query parameters');
    assert.equal(r.headers.authorization, 'Bearer hk_test');
    for (const [k, v] of Object.entries(r.body)) {
      if (k === 'cursor') { assert.equal(typeof v, 'string'); continue; }
      assert.ok(PUBLIC_ARGS[m[1]].includes(k), `${m[1]} was sent "${k}", which is not one of its published arguments`);
    }
    if (r.body.limit != null) assert.ok(r.body.limit >= 1 && r.body.limit <= 25);
  }
}

test('hosted provider: public tool endpoints, published arguments, neutral results', async () => {
  const { provider: p, requests } = hosted();
  assert.equal(p.id, 'hosted');
  assert.deepEqual(HOSTED_TOOLS, { meta: 'search_meta_ads', google: 'search_google_ads', linkedin: 'search_linkedin_ads' });

  const s = await p.searchAds({ platform: 'meta', query: 'cold brew', country: 'US', status: 'ALL', mediaType: 'VIDEO', limit: 30 });
  assert.deepEqual(requests.at(-1).body, { query: 'cold brew', country: 'US', status: 'ALL', mediaType: 'VIDEO', limit: 25 });
  assert.equal(s.cursor, null);
  for (const a of s.ads) assert.deepEqual(Object.keys(a), [...AD_FIELDS]);
  assert.deepEqual(s.ads[0].media, [{ type: 'video', url: 'https://cdn-a.example/v/zzz.mp4', poster: 'https://cdn-a.example/p.jpg' }]);
  assert.equal(s.ads[0].advertiser, 'Northwind Coffee');
  assert.equal(s.ads[0].startDate, '2026-03-01');
  assert.equal(s.ads[0].runDays, 121);
  assert.equal(s.ads[1].runDays, 19);
  assert.equal(s.ads[1].active, false);
  assert.equal(s.ads[1].startDate, null, 'a run line without a year gives no guessed dates');
  assert.deepEqual(s.ads[1].media, [{ type: 'image', url: 'https://cdn-a.example/c1.jpg' }]);

  const g = await p.companyAds({ platform: 'google', domain: 'northwind.example', company: 'Northwind Coffee', country: 'US' });
  assert.deepEqual(requests.at(-1).body, { domain: 'northwind.example', region: 'US', limit: 25 });
  assert.equal(g.ads[0].advertiser, 'northwind.example', 'never a bare advertiser id');
  assert.equal(g.ads[0].url, 'https://adstransparency.google.com/x');
  assert.equal(g.ads[0].format, 'text');
  assert.equal(g.ads[0].runDays, 148);

  const byPage = await p.companyAds({ platform: 'meta', pageId: '100', country: 'ALL', status: 'ACTIVE' });
  assert.deepEqual(requests.at(-1).body, { pageId: '100', country: 'ALL', status: 'ACTIVE', limit: 25 });
  assert.ok(byPage.ads.every((a) => a.active === true), 'an ACTIVE-only read marks its ads active');

  const adv = await p.findAdvertisers({ platform: 'meta', query: 'Northwind Coffee', domain: 'northwind.example' });
  assert.deepEqual(requests.at(-1).body, { companyName: 'Northwind Coffee', domain: 'northwind.example', limit: 1 });
  assert.deepEqual(adv.advertisers, [{ id: '100', name: 'Northwind Coffee', confirmed: true }]);
  const n = requests.length;
  assert.deepEqual(await p.findAdvertisers({ platform: 'google', query: 'x' }), { advertisers: [] });
  assert.equal(requests.length, n, 'no lookup is made where none is needed');

  assertOnlyPublicToolCalls(requests);
});

test('hosted provider: a cursor is opaque both ways', async () => {
  const { provider: p, requests } = hosted();
  const first = await p.searchAds({ platform: 'linkedin', query: 'cold brew', country: 'US,CA' });
  assert.deepEqual(requests.at(-1).body, { keyword: 'cold brew', countries: 'US,CA', limit: 25 });
  assert.equal(first.cursor, OPAQUE);
  assert.deepEqual(first.ads[0].media, [{ type: 'video', url: 'https://media.example/v/1', poster: 'https://media.example/p/1.jpg' }]);
  assert.equal(first.ads[0].runDays, 30);
  assert.equal(first.ads[0].impressions, '1k-5k');
  const second = await p.searchAds({ platform: 'linkedin', query: 'cold brew', cursor: first.cursor });
  assert.equal(requests.at(-1).body.cursor, OPAQUE, 'sent back byte for byte');
  assert.equal(second.ads[0].body, 'Second page');
  assert.equal(second.cursor, null);
  assertOnlyPublicToolCalls(requests);
});

test('hosted provider under createResearch: the page is resolved through the advertiser search, a namesake is refused', async () => {
  const { provider: p, requests } = hosted();
  const r = createResearch({ provider: p, fetchPage: async () => HOME_HTML });
  const out = await r.pullCompetitorAds({ name: 'Northwind Coffee', domain: 'northwind.example' });
  assert.deepEqual(out.notes, []);
  assert.equal(out.ads.meta.length, 2);
  assert.ok(out.ads.meta.every((a) => a.advertiser === 'Northwind Coffee'));
  assert.deepEqual(requests.map((q) => q.body.pageId ?? q.body.companyName), ['Northwind Coffee', '100']);

  const miss = await r.pullCompetitorAds({ name: 'Acme', domain: 'acme.example' });
  assert.deepEqual(miss.ads.meta, []);
  assert.match(miss.notes[0], /no page confidently matches Acme \(closest: Acme Outdoor Rentals\)/);
  assertOnlyPublicToolCalls(requests);
});

test('defineProvider names what is missing', () => {
  assert.throws(() => defineProvider({ id: 'half', searchAds() {} }), /missing: companyAds, findAdvertisers/);
});

test('hosted rows: the ad id and its library page are kept when the row has them', async () => {
  const { toolRowToAd } = await import('../src/providers/hosted.js');
  const a = normalizeAd(toolRowToAd({ id: 1234567890, advertiser: 'Northwind Coffee', body: 'x', url: 'https://library.example/ads/1234567890' }, { platform: 'meta', now: NOW }), { platform: 'meta', now: NOW });
  assert.equal(a.id, '1234567890');
  assert.equal(a.url, 'https://library.example/ads/1234567890');
  const b = normalizeAd(toolRowToAd({ adId: 'cr-9', advertiser: 'Northwind Coffee', body: 'y', libraryUrl: 'https://library.example/cr-9' }, { platform: 'google', now: NOW }), { platform: 'google', now: NOW });
  assert.equal(b.id, 'cr-9');
  assert.equal(b.url, 'https://library.example/cr-9');
  const c = normalizeAd(toolRowToAd({ advertiser: 'Northwind Coffee', body: 'z' }, { platform: 'meta', now: NOW }), { platform: 'meta', now: NOW });
  assert.equal(c.id, null);
  assert.equal(c.url, null);
});
