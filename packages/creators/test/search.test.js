import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creatorQueryVariants, aggregateCreators, scoreCreator, shortlistCreators, dedupeCreators, matchesFilters, normalizeCreator, creatorRecord, creatorLine, creatorScanSummary, searchCreators, creatorProfile, creatorsToEnrich } from '../src/search.js';
import { createOptOutList } from '../src/optout.js';
import { recordHooks } from './helpers.js';

const post = (platform, handle, plays, likes, extra = {}) => ({ platform, handle, author: handle, desc: 'post', plays, likes, comments: 0, link: `https://example.test/${handle}/${plays}`, ...extra });

test('a niche becomes capped query variants', () => {
  assert.deepEqual(creatorQueryVariants('Calorie  tracker app', 4), ['Calorie tracker app', 'Calorie tracker app review', 'best Calorie tracker app', '#calorietrackerapp']);
  assert.equal(creatorQueryVariants('matcha', 2).length, 2);
  assert.deepEqual(creatorQueryVariants('  '), []);
});

test('posts fold into creators: median not mean, engagement per view, unknown engagement stays null', () => {
  const rows = aggregateCreators([
    post('tiktok', '@Leaf.Lab', 1000, 100), post('tiktok', 'leaf.lab', 3000, 300), post('tiktok', 'leaf.lab', 1_000_000, 1000),
    post('youtube', 'tube.chef', 5000, 0),
    { platform: 'tiktok', handle: '', plays: 9 },
  ]);
  const leaf = rows.find((r) => r.handle.toLowerCase() === 'leaf.lab');
  assert.equal(leaf.posts, 3);
  assert.equal(leaf.medianPlays, 3000);
  assert.ok(Math.abs(leaf.engagementRate - 1400 / 1004000) < 1e-9);
  assert.equal(rows.find((r) => r.handle === 'tube.chef').engagementRate, null);
  assert.equal(rows.length, 2, 'a post with no author is not a creator');
  assert.equal(leaf.profileUrl, 'https://www.tiktok.com/@Leaf.Lab');
});

test('the score rewards reach, engagement and consistency, and treats unknown engagement as neutral', () => {
  const big = scoreCreator({ medianPlays: 3_000_000, engagementRate: 0.12, posts: 5 });
  const small = scoreCreator({ medianPlays: 1000, engagementRate: 0.01, posts: 1 });
  assert.equal(big, 100);
  assert.ok(small < big);
  assert.equal(scoreCreator({ medianPlays: 1000, engagementRate: null, posts: 1 }) > scoreCreator({ medianPlays: 1000, engagementRate: 0, posts: 1 }), true);
  assert.ok(scoreCreator({ followers: 500000, posts: 0 }) > 0, 'a directory row scores on followers');
});

test('filters: floors on followers, engagement, views, country and niche; unknown numbers do not pass', () => {
  const c = normalizeCreator({ platform: 'instagram', handle: 'x', followers: 20000, engagementRate: 0.05, country: 'us', niches: ['Fitness'] });
  assert.ok(matchesFilters(c, { minFollowers: 10000, maxFollowers: 50000, minEngagement: 0.04, countries: ['US'], niches: ['fitness'] }));
  assert.ok(!matchesFilters(c, { minFollowers: 25000 }));
  assert.ok(!matchesFilters(c, { maxFollowers: 15000 }));
  assert.ok(!matchesFilters(c, { countries: ['GB'] }));
  assert.ok(!matchesFilters(c, { niches: ['gaming'] }));
  const unknown = normalizeCreator({ platform: 'tiktok', handle: 'y' });
  assert.ok(!matchesFilters(unknown, { minFollowers: 1 }));
  assert.ok(matchesFilters(unknown, { minFollowers: 1, keepUnknown: true }));
});

test('shortlist ranks, filters by platform and floors, and counts what it scanned', () => {
  const rows = aggregateCreators([post('tiktok', 'a', 900000, 90000), post('tiktok', 'b', 500, 5), post('youtube', 'c', 2_000_000, 0)]);
  const r = shortlistCreators(rows, { platforms: ['tiktok'], minAvgViews: 1000, limit: 5 });
  assert.deepEqual(r.creators.map((x) => x.handle), ['a']);
  assert.equal(r.scanned, 3);
  assert.equal(r.viewsAnalysed, 900000 + 500 + 2_000_000);
  assert.match(creatorScanSummary(r), /^Scanned 3 creators across 2\.9M views\.$/);
  assert.match(creatorLine(r.creators[0]), /@a \(tiktok\)/);
});

test('dedupe merges one creator across sources and links one person across platforms', () => {
  const fromPosts = aggregateCreators([post('tiktok', 'sol.studio', 10000, 900)]);
  const directory = [
    { platform: 'tiktok', handle: '@Sol.Studio', followers: 55000, email: 'hello@example.com', sources: ['directory'] },
    { platform: 'youtube', handle: 'solstudio', followers: 12000, email: 'HELLO@example.com', sources: ['directory'] },
    { platform: 'instagram', handle: 'other.one', followers: 3000, sources: ['directory'] },
  ];
  const out = dedupeCreators([...fromPosts, ...directory]);
  assert.equal(out.length, 3);
  const tt = out.find((x) => x.key === 'tiktok:sol.studio');
  assert.equal(tt.followers, 55000);
  assert.equal(tt.medianPlays, 10000, 'post numbers kept');
  assert.deepEqual(tt.sources.sort(), ['directory', 'posts']);
  assert.deepEqual(tt.alsoOn, ['youtube:solstudio']);
  const yt = out.find((x) => x.key === 'youtube:solstudio');
  assert.equal(yt.personKey, tt.personKey);
  assert.equal(dedupeCreators([...fromPosts, ...directory], { onePerPerson: true }).length, 2);
});

test('creatorRecord keeps the saved shape; enrich picks the top 3 per platform', () => {
  const rec = creatorRecord(normalizeCreator({ platform: 'tiktok', handle: 'z', enriched: true }), 'matcha', 0);
  assert.equal(rec.niche, 'matcha');
  assert.equal(rec.enriched, true);
  assert.equal(rec.savedAt, '1970-01-01T00:00:00.000Z');
  const many = ['a', 'b', 'c', 'd'].map((h) => ({ platform: 'tiktok', handle: h }));
  assert.equal(creatorsToEnrich(many).length, 3);
});

function fakeSource({ searchImpl, profileImpl } = {}) {
  const calls = { search: [], profile: [] };
  return {
    calls,
    name: 'fake',
    platforms: ['tiktok', 'instagram', 'youtube'],
    async search(args) { calls.search.push(args); return searchImpl ? searchImpl(args) : { creators: [], cursor: null }; },
    async profile(args) { calls.profile.push(args); return profileImpl ? profileImpl(args) : null; },
  };
}

test('searchCreators: reserve → search per variant → rank → opt-out filter → profile reads → settle', async () => {
  const { events, restore } = recordHooks();
  try {
    const optOut = createOptOutList();
    await optOut.add({ handle: 'blocked.one' });
    await optOut.add({ email: 'private@example.org' });
    const src = fakeSource({
      searchImpl: ({ platform, query }) => ({
        posts: platform === 'tiktok' ? [post('tiktok', 'good.one', 50000, 4000, { query }), post('tiktok', 'blocked.one', 90000, 9000), post('tiktok', 'emailer', 40000, 3000)] : [],
        creators: [], cursor: 'next-' + platform,
      }),
      profileImpl: ({ handle }) => (handle === 'emailer' ? { followers: 1000, email: 'private@example.org' } : { followers: 7000, email: 'biz@example.net' }),
    });
    const r = await searchCreators({ source: src, niche: 'matcha', platforms: ['tiktok'], queries: 2, optOut, limit: 10 });
    assert.equal(src.calls.search.length, 2);
    assert.deepEqual(src.calls.search.map((c) => c.query), ['matcha', 'matcha review']);
    assert.deepEqual(r.creators.map((c) => c.handle), ['good.one'], 'opted out by handle and by the email a profile read found');
    assert.ok(!src.calls.profile.some((c) => c.handle === 'blocked.one'), 'an opted-out creator is never profile-read');
    assert.equal(r.creators[0].email, 'biz@example.net');
    assert.equal(r.creators[0].enriched, true);
    assert.deepEqual(r.cursor, { tiktok: 'next-tiktok' });
    const reserve = events.find((e) => e[0] === 'reserve');
    assert.equal(reserve[1].op, 'creators.search');
    assert.deepEqual(reserve[1].units, { searches: 2, profileReads: 3 });
    const settle = events.find((e) => e[0] === 'settle');
    assert.equal(settle[1], 'h1');
    assert.equal(settle[2].units.searches, 2);
  } finally { restore(); }
});

test('searchCreators refuses with nothing searched when the opt-out list cannot be read or billing refuses', async () => {
  const src = fakeSource();
  const broken = createOptOutList({ store: { async get() { throw new Error('x'); }, async set() {} } });
  await assert.rejects(() => searchCreators({ source: src, niche: 'tea', optOut: broken }), (e) => e.code === 'optout_unreadable');
  await assert.rejects(() => searchCreators({ source: src, niche: 'tea' }), (e) => e.code === 'optout_missing');
  const { restore } = recordHooks({ reserve: () => ({ ok: false, error: 'not enough credits', code: 'insufficient' }) });
  try {
    await assert.rejects(() => searchCreators({ source: src, niche: 'tea', optOut: createOptOutList() }), (e) => e.code === 'insufficient');
  } finally { restore(); }
  assert.equal(src.calls.search.length, 0);
});

test('searchCreators releases the hold on a throw and reports a failing platform without failing the search', async () => {
  const { events, restore } = recordHooks();
  try {
    const src = fakeSource({ searchImpl: ({ platform }) => { if (platform === 'youtube') throw new Error('quota'); return { creators: [{ handle: 'dir.row', followers: 90000 }], cursor: null }; } });
    const r = await searchCreators({ source: src, niche: 'tea', platforms: ['instagram', 'youtube'], queries: 1, enrich: false, optOut: createOptOutList() });
    assert.equal(r.creators[0].handle, 'dir.row');
    assert.equal(r.creators[0].platform, 'instagram');
    assert.match(r.errors[0], /youtube .*quota/);
    const bad = fakeSource({ searchImpl: () => ({ creators: [], cursor: null }) });
    bad.search = null;
    await assert.rejects(() => searchCreators({ source: bad, niche: 'x', optOut: createOptOutList() }), (e) => e.code === 'no_source');
    assert.ok(events.some((e) => e[0] === 'settle'));
  } finally { restore(); }
});

test('creatorProfile refuses an opted-out creator before reading', async () => {
  const optOut = createOptOutList();
  await optOut.add({ handle: 'gone.quiet', platform: 'instagram' });
  const src = fakeSource({ profileImpl: () => ({ followers: 5 }) });
  await assert.rejects(() => creatorProfile({ source: src, platform: 'instagram', handle: '@gone.quiet', optOut }), (e) => e.code === 'opted_out');
  assert.equal(src.calls.profile.length, 0);
  const ok = await creatorProfile({ source: src, platform: 'tiktok', handle: 'gone.quiet', optOut });
  assert.equal(ok.followers, 5);
});
