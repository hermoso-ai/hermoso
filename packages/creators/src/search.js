import { hooks } from '@hermoso/core';
import { s, n, numOrNull, fmt, pct, CreatorsError } from './util.js';
import { filterOptedOut, emptyOptOut } from './optout.js';
import { assertCreatorSource } from './sources/index.js';

export const CREATOR_PLATFORMS = Object.freeze(['tiktok', 'instagram', 'youtube']);
export const CREATOR_QUERY_MAX = 4;
export const CREATOR_MIN_POSTS = 1;
export const CREATOR_DEFAULT_LIMIT = 12;
export const CREATOR_LIMIT_MAX = 30;
export const CREATOR_ENRICH_PLATFORMS = Object.freeze(['tiktok', 'instagram', 'youtube']);
export const CREATOR_ENRICH_PER_PLATFORM = 3;

/** How many profile reads a search of these platforms makes by itself (0 when enrichment is off). */
export function creatorEnrichReads(platforms = [], enrich = true) {
  if (enrich === false) return 0;
  return [...new Set((platforms || []).map((p) => s(p).toLowerCase()))].filter((p) => CREATOR_ENRICH_PLATFORMS.includes(p)).length * CREATOR_ENRICH_PER_PLATFORM;
}
/** The creators a search reads profiles for: the top CREATOR_ENRICH_PER_PLATFORM of each enrichable platform, in rank order. */
export function creatorsToEnrich(creators = []) {
  const per = new Map();
  return (creators || []).filter((c) => {
    const p = s(c?.platform).toLowerCase();
    if (!CREATOR_ENRICH_PLATFORMS.includes(p)) return false;
    const k = (per.get(p) || 0) + 1; per.set(p, k);
    return k <= CREATOR_ENRICH_PER_PLATFORM;
  });
}

/**
 * A niche becomes a handful of searches. "calorie tracker app" → the phrase, a review-intent phrase, a "best" phrase
 * and the hashtag form. Capped: every variant is a search call on every platform.
 */
export function creatorQueryVariants(niche, max = CREATOR_QUERY_MAX) {
  const q = s(niche).replace(/\s+/g, ' ');
  if (!q) return [];
  const tag = '#' + q.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const out = [q, `${q} review`, `best ${q}`, tag];
  return [...new Set(out.filter(Boolean))].slice(0, Math.max(1, Math.min(CREATOR_QUERY_MAX, max)));
}

export const creatorKey = (platform, handle) => `${s(platform).toLowerCase()}:${s(handle).replace(/^@/, '').toLowerCase()}`;

export function creatorProfileUrl(platform, handle) {
  const h = s(handle).replace(/^@/, '');
  switch (s(platform).toLowerCase()) {
    case 'tiktok': return h ? `https://www.tiktok.com/@${h}` : '';
    case 'instagram': return h ? `https://www.instagram.com/${h}/` : '';
    case 'youtube': return h ? `https://www.youtube.com/@${h}` : '';
    case 'x': return h ? `https://x.com/${h}` : '';
    case 'threads': return h ? `https://www.threads.net/@${h}` : '';
    default: return '';
  }
}

/**
 * THE NORMALISED CREATOR PROFILE every source and every surface speaks. Missing numbers are null (unknown), never 0.
 * @typedef {object} CreatorProfile
 * @property {string} key        `platform:handle`, lowercase
 * @property {string} platform   tiktok | instagram | youtube | …
 * @property {string} handle     without "@"
 * @property {string} name
 * @property {string} profileUrl
 * @property {number|null} followers
 * @property {number|null} engagementRate  interactions per view (or per follower where views are not published), 0–1
 * @property {string|null} email
 * @property {string|null} phone
 * @property {string|null} link      the bio link
 * @property {string|null} category
 * @property {string|null} country   ISO-2
 * @property {string[]} niches
 * @property {string} [bio]
 * @property {string} [avatar]
 * @property {string} [id]           the platform's own id, when a source returns it
 * @property {string[]} sources      which sources produced this row (posts, directory, profile …)
 */
export function normalizeCreator(raw = {}) {
  const platform = s(raw.platform).toLowerCase();
  const handle = s(raw.handle ?? raw.username).replace(/^@/, '');
  if (!platform || !handle) return null;
  const strOrNull = (v) => (s(v) ? s(v) : null);
  return {
    ...raw,
    key: creatorKey(platform, handle),
    platform,
    handle,
    name: s(raw.name) || handle,
    profileUrl: s(raw.profileUrl) || creatorProfileUrl(platform, handle),
    followers: numOrNull(raw.followers),
    engagementRate: raw.engagementRate == null ? null : numOrNull(raw.engagementRate),
    email: strOrNull(raw.email),
    phone: strOrNull(raw.phone),
    link: strOrNull(raw.link),
    category: strOrNull(raw.category),
    country: raw.country ? s(raw.country).toUpperCase() : null,
    niches: Array.isArray(raw.niches) ? raw.niches.map((x) => s(x).toLowerCase()).filter(Boolean) : [],
    sources: Array.isArray(raw.sources) ? [...new Set(raw.sources)] : raw.source ? [s(raw.source)] : [],
  };
}

/**
 * Posts → creators. Each post carries `platform` and `{desc, author, handle, cover, video, plays, likes, comments, link,
 * query, followers}`. A creator is one handle on one platform; the same handle on two platforms is two rows (their
 * audiences differ and so do their numbers — `dedupeCreators` links them without merging the numbers).
 */
export function aggregateCreators(posts = []) {
  const map = new Map();
  for (const p of Array.isArray(posts) ? posts : []) {
    const handle = s(p?.handle).replace(/^@/, '');
    if (!handle) continue;
    const key = creatorKey(p.platform, handle);
    let c = map.get(key);
    if (!c) { c = { key, platform: s(p.platform).toLowerCase(), handle, name: s(p.author) || handle, posts: 0, plays: 0, likes: 0, comments: 0, playsList: [], likesList: [], top: null, samples: [], queries: new Set(), followers: null, profileUrl: creatorProfileUrl(p.platform, handle) }; map.set(key, c); }
    const plays = n(p.plays), likes = n(p.likes), comments = n(p.comments);
    c.posts += 1; c.plays += plays; c.likes += likes; c.comments += comments; c.playsList.push(plays); c.likesList.push(likes);
    if (!c.top || plays > n(c.top.plays)) c.top = { desc: s(p.desc).slice(0, 160), plays, likes, link: s(p.link), cover: s(p.cover), video: s(p.video) };
    if (c.samples.length < 4 && s(p.link)) c.samples.push({ link: s(p.link), cover: s(p.cover), video: s(p.video), plays, likes, desc: s(p.desc).slice(0, 120) });
    if (p.query) c.queries.add(s(p.query));
    if (p.followers != null && Number.isFinite(+p.followers)) c.followers = +p.followers;
  }
  return [...map.values()].map((c) => {
    const sorted = c.playsList.slice().sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
    const avg = c.posts ? Math.round(c.plays / c.posts) : 0;
    const er = c.plays > 0 && (c.likes + c.comments) > 0 ? (c.likes + c.comments) / c.plays : null;
    const likesList = c.likesList.slice().sort((a, b) => a - b);
    const medianLikes = likesList.length ? likesList[Math.floor((likesList.length - 1) / 2)] : 0;
    const er2 = er == null && c.plays === 0 && c.followers > 0 && (c.likes + c.comments) > 0 ? Math.min(1, (c.likes + c.comments) / c.posts / c.followers) : er;
    const { playsList, likesList: _ll, queries, ...rest } = c;
    return { ...rest, avgPlays: avg, medianPlays: median, medianLikes, engagementRate: er2, queries: [...queries], sources: ['posts'] };
  });
}

/**
 * 0–100. Reach (log of median plays — median, so one viral outlier does not crown a creator), engagement rate where
 * known, and consistency (how many of the niche's posts were theirs). Weights: reach 50, engagement 30, consistency 20.
 * A directory row with no posts scores on followers in place of median plays.
 */
export function scoreCreator(c) {
  const reachBase = n(c.medianPlays) || n(c.medianLikes) * 20 || n(c.followers) / 10;
  const reach = Math.min(1, Math.log10(reachBase + 1) / 6.5);
  const er = c.engagementRate == null ? 0.5 : Math.min(1, n(c.engagementRate) / 0.12);
  const consistency = Math.min(1, Math.max(0, (n(c.posts) - 1) / 4));
  return Math.round(100 * (0.5 * reach + 0.3 * er + 0.2 * consistency));
}

/**
 * DEDUPE ACROSS SOURCES AND PLATFORMS.
 *   • Same platform + handle from several sources (posts, a directory, a profile read) → ONE row: post numbers from the
 *     post-derived row, profile facts (followers, contact, country, bio) filled from whichever source has them, and
 *     `sources` listing every source.
 *   • The same PERSON on two platforms (a shared public email, or a source that names the other account in `links`)
 *     stays two rows — audiences and numbers differ — but each carries `alsoOn: ['youtube:handle', …]` and a shared
 *     `personKey`, so a shortlist can show one person once (`onePerPerson`).
 */
export function dedupeCreators(rows = [], { onePerPerson = false } = {}) {
  const byKey = new Map();
  for (const raw of Array.isArray(rows) ? rows : []) {
    const c = raw?.key && raw?.platform && raw?.handle ? raw : normalizeCreator(raw);
    if (!c) continue;
    const prev = byKey.get(c.key);
    if (!prev) { byKey.set(c.key, { ...c, sources: [...new Set(c.sources || [])] }); continue; }
    const merged = { ...prev };
    for (const [k, v] of Object.entries(c)) {
      if (k === 'sources') continue;
      const empty = merged[k] == null || merged[k] === '' || (Array.isArray(merged[k]) && !merged[k].length);
      if (empty && v != null && v !== '') merged[k] = v;
    }
    if (prev.followers == null && c.followers != null) merged.followers = c.followers;
    merged.posts = Math.max(n(prev.posts), n(c.posts)) || prev.posts || c.posts;
    merged.sources = [...new Set([...(prev.sources || []), ...(c.sources || [])])];
    byKey.set(c.key, merged);
  }
  const all = [...byKey.values()];
  const parent = new Map(all.map((c) => [c.key, c.key]));
  const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const byEmail = new Map();
  for (const c of all) {
    const e = s(c.email).toLowerCase();
    if (e) { if (byEmail.has(e)) union(byEmail.get(e), c.key); else byEmail.set(e, c.key); }
    for (const l of Array.isArray(c.links) ? c.links : []) { const lk = typeof l === 'string' ? l.toLowerCase() : creatorKey(l?.platform, l?.handle); if (byKey.has(lk)) union(c.key, lk); }
  }
  const groups = new Map();
  for (const c of all) { const r = find(c.key); (groups.get(r) || groups.set(r, []).get(r)).push(c.key); }
  const out = all.map((c) => {
    const g = groups.get(find(c.key));
    return g.length > 1 ? { ...c, personKey: g.slice().sort()[0], alsoOn: g.filter((k) => k !== c.key) } : { ...c, personKey: c.key, alsoOn: [] };
  });
  if (!onePerPerson) return out;
  const seen = new Set();
  return out.sort((a, b) => scoreCreator(b) - scoreCreator(a)).filter((c) => (seen.has(c.personKey) ? false : seen.add(c.personKey)));
}

/**
 * The buyer's filters. Every floor treats an UNKNOWN number as not meeting it (a creator whose followers were never read
 * does not pass `minFollowers`), except where the caller says `keepUnknown: true`.
 * @param {object} c
 * @param {{ minFollowers?, maxFollowers?, minEngagement?, minAvgViews?, niches?, countries?, platforms?, minPosts?, keepUnknown? }} f
 */
export function matchesFilters(c, f = {}) {
  const keepUnknown = f.keepUnknown === true;
  const want = Array.isArray(f.platforms) && f.platforms.length ? new Set(f.platforms.map((p) => s(p).toLowerCase())) : null;
  if (want && !want.has(c.platform)) return false;
  if (n(f.minPosts) > 0 && n(c.posts) < n(f.minPosts)) return false;
  if (n(f.minAvgViews) > 0 && n(c.avgPlays) < n(f.minAvgViews)) return false;
  if (n(f.minEngagement) > 0 && !(c.engagementRate != null ? c.engagementRate >= n(f.minEngagement) : keepUnknown)) return false;
  if (f.minFollowers != null && n(f.minFollowers) > 0 && !(c.followers != null ? c.followers >= n(f.minFollowers) : keepUnknown)) return false;
  if (f.maxFollowers != null && n(f.maxFollowers) > 0 && !(c.followers != null ? c.followers <= n(f.maxFollowers) : keepUnknown)) return false;
  const countries = (f.countries || []).map((x) => s(x).toUpperCase()).filter(Boolean);
  if (countries.length && !(c.country ? countries.includes(s(c.country).toUpperCase()) : keepUnknown)) return false;
  const niches = (f.niches || []).map((x) => s(x).toLowerCase()).filter(Boolean);
  if (niches.length) {
    const hay = [...(c.niches || []), s(c.category).toLowerCase(), ...(c.queries || []).map((q) => s(q).toLowerCase())].join(' ');
    if (!niches.some((x) => hay.includes(x))) return false;
  }
  return true;
}

/**
 * Rank, filter, cut. Returns the rows with `score` attached plus the scan totals (creators scanned, views analysed).
 */
export function shortlistCreators(creators = [], { limit = CREATOR_DEFAULT_LIMIT, minAvgViews = 0, minEngagement = 0, platforms = null, minPosts = CREATOR_MIN_POSTS, ...filters } = {}) {
  const all = (Array.isArray(creators) ? creators : []).map((c) => ({ ...c, score: scoreCreator(c) }));
  const kept = all
    .filter((c) => matchesFilters(c, { ...filters, platforms, minAvgViews, minEngagement, minPosts: (c.sources || []).includes('posts') ? minPosts : 0 }))
    .sort((a, b) => b.score - a.score || n(b.medianPlays) - n(a.medianPlays) || n(b.followers) - n(a.followers));
  const viewsAnalysed = all.reduce((t, c) => t + n(c.plays), 0);
  const likesAnalysed = all.reduce((t, c) => t + n(c.likes), 0);
  return { creators: kept.slice(0, Math.max(1, limit)), scanned: all.length, viewsAnalysed, likesAnalysed, kept: kept.length };
}

/** One line per creator for text surfaces (agents, CLI). */
export function creatorLine(c) {
  return `• @${c.handle} (${c.platform})${c.name && c.name !== c.handle ? ` — ${c.name}` : ''}: ${n(c.posts)} post${n(c.posts) === 1 ? '' : 's'} in this niche, ${c.medianPlays ? `median ${fmt(c.medianPlays)} views` : `median ${fmt(c.medianLikes || 0)} likes`}, ${c.engagementRate == null ? 'engagement unknown' : `${pct(c.engagementRate)} engagement`}${c.followers != null ? `, ${fmt(c.followers)} followers` : ''}, score ${c.score ?? scoreCreator(c)}${c.email ? `, email ${c.email}` : ''}${c.phone ? `, phone ${c.phone}` : ''}${c.link ? `, link ${c.link}` : ''}${c.top?.link ? ` — top: ${c.top.link}` : ''}`;
}

/** The scan header: how big a pool the shortlist was drawn from. */
export function creatorScanSummary({ scanned, viewsAnalysed, likesAnalysed = 0 }) {
  const reach = n(viewsAnalysed) > 0 ? `${fmt(viewsAnalysed)} views` : n(likesAnalysed) > 0 ? `${fmt(likesAnalysed)} likes` : `${fmt(viewsAnalysed)} views`;
  return `Scanned ${scanned} creator${scanned === 1 ? '' : 's'} across ${reach}.`;
}

/** The record a saved shortlist row carries. */
export function creatorRecord(c, niche, now = Date.now()) {
  return {
    key: c.key, platform: c.platform, handle: c.handle, name: c.name, profileUrl: c.profileUrl, followers: c.followers ?? null,
    email: c.email ?? null, phone: c.phone ?? null, link: c.link ?? null, category: c.category ?? null, country: c.country ?? null,
    posts: c.posts ?? 0, medianPlays: c.medianPlays ?? 0, medianLikes: c.medianLikes || 0, avgPlays: c.avgPlays ?? 0,
    engagementRate: c.engagementRate ?? null, score: c.score ?? scoreCreator(c), top: c.top ?? null, samples: c.samples || [],
    niche: s(niche), savedAt: new Date(now).toISOString(),
    ...(c.enriched ? { enriched: true } : {}),
  };
}


/**
 * Search for creators in a niche through a CreatorSource.
 *
 * Order of operations, each a rule:
 *   1. Validate input (free).
 *   2. Read the opt-out list — fail-closed: an unreadable list refuses with nothing spent.
 *   3. `hooks.billing.reserve` for the worst case (platforms × queries + profile reads). A refused hold refuses.
 *   4. One `source.search` per (platform, query variant); a failure is reported, not fatal.
 *   5. Fold posts into creators, merge directory rows, dedupe, filter, rank.
 *   6. Drop opted-out creators BEFORE any profile read; read profiles for the top few; drop by email again.
 *   7. Settle the hold with the calls actually made (release on a throw).
 *
 * @param {object} args
 * @param {import('./sources/index.js').CreatorSource} args.source
 * @param {string} args.niche
 * @param {string[]} [args.platforms]
 * @param {object}  [args.filters]   see matchesFilters
 * @param {number}  [args.limit]
 * @param {number}  [args.queries]   query variants per platform (1–4, default 3)
 * @param {boolean} [args.enrich]    read profiles for the top few (default true)
 * @param {string|object} [args.cursor]  passed through to the source per platform: `{ [platform]: cursor }`
 * @param {{ read: () => Promise<object> }} [args.optOut]  the opt-out list (createOptOutList); required unless `optOutList` is given
 * @param {object} [args.optOutList]  an already-read list
 * @param {string} [args.account]     passed to the billing hook
 */
export async function searchCreators({ source, niche, platforms = CREATOR_PLATFORMS, filters = {}, limit = CREATOR_DEFAULT_LIMIT, queries = 3, enrich = true, cursor = null, optOut = null, optOutList = null, account = null } = {}) {
  assertCreatorSource(source);
  const q = s(niche);
  if (!q) throw new CreatorsError('niche: a product category, topic or hashtag to search for.', { code: 'bad_input' });
  const plats = [...new Set((Array.isArray(platforms) ? platforms : [platforms]).map((p) => s(p).toLowerCase()).filter(Boolean))];
  const bad = plats.filter((p) => !(source.platforms || CREATOR_PLATFORMS).includes(p));
  if (!plats.length || bad.length) throw new CreatorsError(`platforms: one or more of ${(source.platforms || CREATOR_PLATFORMS).join(', ')}${bad.length ? ` (${bad.join(', ')} is not searchable through this source)` : ''}.`, { code: 'bad_platform' });
  const lim = Math.min(CREATOR_LIMIT_MAX, Math.max(1, Number(limit) || CREATOR_DEFAULT_LIMIT));
  const variants = source.expandsQueries ? [q] : creatorQueryVariants(q, Number(queries) || 3);

  if (!optOutList && !optOut) throw new CreatorsError('searchCreators needs the creator opt-out list (optOut: createOptOutList(...)).', { code: 'optout_missing', status: 500 });
  const list = optOutList || (await optOut.read());

  const calls = plats.length * variants.length;
  const selfEnriching = source.enrichesInSearch === true;
  const reads = enrich === false || selfEnriching ? 0 : Math.min(creatorEnrichReads(plats, true), lim);
  const hold = await hooks.billing.reserve({ op: 'creators.search', units: { searches: calls, profileReads: reads }, meta: { account, niche: q, platforms: plats, searches: calls, profileReads: reads } });
  if (hold && hold.ok === false) throw new CreatorsError(hold.error || 'The search was refused before it ran; nothing was spent.', { code: hold.code || 'billing_refused', status: 402 });
  const holdId = hold?.holdId ?? null;
  let made = 0;
  try {
    const posts = [], directory = [], errors = [], cursors = {};
    for (const platform of plats) {
      for (const qv of variants) {
        made++;
        try {
          const r = await source.search({ query: qv, platform, filters: { ...filters, limit: lim, enrich: enrich !== false }, cursor: cursor && typeof cursor === 'object' ? cursor[platform] ?? null : cursor });
          for (const c of r?.creators || []) {
            const row = normalizeCreator({ ...c, platform: c.platform || platform });
            if (!row) continue;
            if (Array.isArray(c.posts) && c.posts.length) for (const p of c.posts) posts.push({ ...p, platform: row.platform, handle: row.handle, author: row.name, query: qv, followers: row.followers });
            directory.push({ ...row, posts: Array.isArray(c.posts) ? 0 : n(c.posts), queries: [...new Set([...(c.queries || []), qv])] });
          }
          for (const p of r?.posts || []) posts.push({ ...p, platform: s(p.platform || platform).toLowerCase(), query: qv });
          if (r?.cursor) cursors[platform] = r.cursor;
        } catch (e) {
          errors.push(`${platform} “${qv}”: ${s(e?.message) || 'the search failed'}`);
        }
      }
    }
    const fromPosts = aggregateCreators(posts);
    const merged = dedupeCreators([...fromPosts, ...directory]);
    const short = shortlistCreators(merged, { limit: lim, platforms: plats, ...filters });
    short.creators = filterOptedOut(list, short.creators).kept;
    if (reads > 0 && typeof source.profile === 'function') {
      for (const c of creatorsToEnrich(short.creators)) {
        made++;
        try {
          const prof = await source.profile({ platform: c.platform, handle: c.handle });
          if (!prof) continue;
          c.enriched = true;
          for (const k of ['followers', 'email', 'phone', 'link', 'category', 'country', 'avatar', 'bio', 'id']) if (c[k] == null && prof[k] != null && prof[k] !== '') c[k] = prof[k];
          if (c.engagementRate == null && c.medianPlays === 0 && c.followers > 0 && n(c.likes) + n(c.comments) > 0) c.engagementRate = Math.min(1, (n(c.likes) + n(c.comments)) / Math.max(1, n(c.posts)) / c.followers);
          c.score = scoreCreator(c);
        } catch {  }
      }
    }
    short.creators = filterOptedOut(list, short.creators).kept;
    await hooks.billing.settle(holdId, { units: { searches: Math.min(made, calls), profileReads: Math.max(0, made - calls) } });
    return {
      niche: q, platforms: plats, creators: short.creators, scanned: short.scanned, kept: short.kept,
      viewsAnalysed: short.viewsAnalysed, likesAnalysed: short.likesAnalysed, summary: creatorScanSummary(short),
      cursor: Object.keys(cursors).length ? cursors : null, errors,
    };
  } catch (e) {
    await hooks.billing.release(holdId);
    throw e;
  }
}

/** Read one creator's profile through a source, refusing an opted-out creator before the read and after it. */
export async function creatorProfile({ source, platform, handle, optOut = null, optOutList = null, account = null }) {
  assertCreatorSource(source);
  if (typeof source.profile !== 'function') throw new CreatorsError('This creator source does not read profiles.', { code: 'unsupported' });
  const list = optOutList || (optOut ? await optOut.read() : null);
  if (!list) throw new CreatorsError('creatorProfile needs the creator opt-out list.', { code: 'optout_missing', status: 500 });
  const probe = { platform: s(platform).toLowerCase(), handle: s(handle).replace(/^@/, '') };
  if (filterOptedOut(list, [probe]).removed) throw new CreatorsError('This creator asked not to be included in creator search.', { code: 'opted_out', status: 404 });
  const hold = await hooks.billing.reserve({ op: 'creators.profile', units: { profileReads: 1 }, meta: { account, ...probe } });
  if (hold && hold.ok === false) throw new CreatorsError(hold.error || 'The profile read was refused; nothing was spent.', { code: hold.code || 'billing_refused', status: 402 });
  try {
    const raw = await source.profile(probe);
    const row = raw ? normalizeCreator({ ...probe, ...raw, sources: ['profile'] }) : null;
    await hooks.billing.settle(hold?.holdId ?? null, { units: { profileReads: 1 } });
    if (!row || filterOptedOut(list, [row]).removed) return null;
    return { ...row, enriched: true };
  } catch (e) {
    await hooks.billing.release(hold?.holdId ?? null);
    throw e;
  }
}

export { emptyOptOut };
