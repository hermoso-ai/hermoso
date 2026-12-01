import { hooks } from '@hermoso/core';
import { str, clip, refuse, roleAccountOf, FREE_PROVIDER_DOMAINS, audit } from './util.js';

const DAY = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export const SIGNAL_LIMITS = Object.freeze({
  maxLookups: 8, defaultLookups: 6,
  defaultResults: 15, maxResults: 40,
  defaultDays: 30, minDays: 1, maxDays: 90,
  defaultBudget: 10, maxBudget: 60,
  queryMax: 160, keywordsMax: 5, competitorsMax: 3,
  contactCompanies: 5, contactPages: 4,
  wave: 3,
});

const NOT_A_COMPANY_SITE = /(^|\.)(fb\.me|facebook\.com|fb\.com|instagram\.com|threads\.net|threads\.com|messenger\.com|m\.me|wa\.me|whatsapp\.com|linkedin\.com|lnkd\.in|x\.com|twitter\.com|t\.co|tiktok\.com|youtube\.com|youtu\.be|reddit\.com|redd\.it|pinterest\.com|bit\.ly|tinyurl\.com|linktr\.ee|calendly\.com|cal\.com|typeform\.com|forms\.gle|google\.com|goo\.gl|apple\.com|apple\.co|microsoft\.com|amazon\.com|amzn\.to|shopify\.com|myshopify\.com|etsy\.com|ebay\.com|eventbrite\.com|zoom\.us|notion\.site|substack\.com|medium\.com|github\.com|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|indeed\.com|glassdoor\.com|trustpilot\.com|g2\.com|capterra\.com|crunchbase\.com|wikipedia\.org)$/i;
/** A link → the company's own host ("www." dropped), or '' when the link is not a company website. */
export function companyHost(link) {
  const t = str(link).trim(); if (!t) return '';
  let h = '';
  try { h = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) || NOT_A_COMPANY_SITE.test(h)) return '';
  return h;
}
const SHARED_HOSTING = /(?:^|\.)(?:web\.app|firebaseapp\.com|vercel\.app|netlify\.app|github\.io|pages\.dev|herokuapp\.com|azurewebsites\.net|appspot\.com|onrender\.com|fly\.dev|glitch\.me|wixsite\.com|myshopify\.com|webflow\.io|framer\.website|carrd\.co|squarespace\.com|blogspot\.com|wordpress\.com)$/;
/** The part of a host two pages of one company share (example.co.uk for shop.example.co.uk). Simple on purpose. */
export function siteRoot(host) {
  const p = str(host).toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
  if (SHARED_HOSTING.test(p.join('.'))) return p.slice(-3).join('.');
  if (p.length <= 2) return p.join('.');
  const sld = p[p.length - 2];
  return (p[p.length - 1].length === 2 && /^(co|com|org|net|gov|ac|edu)$/.test(sld) ? p.slice(-3) : p.slice(-2)).join('.');
}
export const normName = (s) => str(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(inc|llc|ltd|limited|gmbh|corp|co|company|sas|bv|plc|pty)\b/g, ' ').replace(/\s+/g, ' ').trim();
const titleCase = (slug) => str(slug).replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim();
export const toMs = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return v > 1e12 ? v : v > 1e9 ? v * 1000 : null; const t = Date.parse(str(v)); return Number.isFinite(t) ? t : null; };
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
/** A web result's description opens with its date: "4 days ago ...", "5 hours ago ...", "Oct 30, 2026 ...". */
export function resultDate(description, now = Date.now()) {
  const d = str(description).trim();
  let m = d.match(/^(\d+)\s+(minute|hour|day|week|month)s?\s+ago\b/i);
  if (m) { const n = Number(m[1]); const u = { minute: 60000, hour: 3600000, day: DAY, week: 7 * DAY, month: 30 * DAY }[m[2].toLowerCase()]; return now - n * u; }
  m = d.match(/^([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})\b/);
  if (m) { const t = Date.parse(m[1].replace('.', '')); return Number.isFinite(t) ? t : null; }
  return null;
}
/** The web-search recency window a `days` value maps to. */
export const webWindow = (days) => (days <= 1 ? 'last-day' : days <= 7 ? 'last-week' : days <= 31 ? 'last-month' : 'last-year');
const webRows = (d) => (d && Array.isArray(d.results) ? d.results : Array.isArray(d) ? d : []);
function hostOf(u) { try { return new URL(str(u)).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } }

/** One lead row, the shape every reader and every source returns. */
export const makeLead = (o) => ({ company: '', domain: '', author: '', link: '', ...o });
/** The signal on a lead row. */
export const makeSignal = (type, o) => ({ type, source: SIGNAL_TYPES[type]?.source || str(o.source) || type, url: str(o.url), date: iso(toMs(o.date)), text: clip(o.text, 240), why: clip(o.why, 200) });

export const SIGNAL_TYPES = Object.freeze({
  new_ads_meta: { source: 'Meta Ad Library', finds: 'companies', label: 'Companies that just started advertising on Facebook or Instagram', hint: 'query = words their ads would use ("meal prep delivery")' },
  new_ads_linkedin: { source: 'LinkedIn Ad Library', finds: 'companies', label: 'Companies running LinkedIn ads on a topic (B2B)', hint: 'query = words their ads would use ("payroll software")' },
  posts_reddit: {
    source: 'Reddit', finds: 'posts', label: 'People asking or complaining on Reddit',
    hint: 'query = what a buyer would type ("looking for a CRM for a small agency", "Mailchimp alternative")',
    read: (d, c) => {
      const since = c.now - c.days * DAY;
      const list = d?.data?.children ? d.data.children.map((x) => x?.data) : (Array.isArray(d?.posts || d?.results) ? (d.posts || d.results) : []);
      return list.map((p) => {
        const at = toMs(p?.created_utc) ?? toMs(p?.created_at_iso);
        if (!p || !p.title || (at != null && at < since)) return null;
        const url = p.permalink ? (/^https?:/.test(p.permalink) ? p.permalink : `https://www.reddit.com${p.permalink}`) : str(p.url);
        return makeLead({ author: p.author ? `u/${p.author}` : '', link: url,
          signal: makeSignal('posts_reddit', { url, date: at, text: [p.title, p.selftext].filter(Boolean).join(': '), why: `Posted in r/${p.subreddit || '?'} and matches "${c.query}"${p.num_comments != null ? ` (${p.num_comments} comments)` : ''}` }) });
      }).filter(Boolean);
    },
  },
  posts_threads: { source: 'Threads', finds: 'posts', label: 'People asking or complaining on Threads', hint: 'query = a few plain words ("need a wedding photographer")' },
  posts_tiktok: { source: 'TikTok', finds: 'posts', label: 'Recent TikTok posts on a topic', hint: 'query = the topic or product words' },
  posts_youtube: { source: 'YouTube', finds: 'posts', label: 'Recent YouTube videos on a topic', hint: 'query = the topic or product words' },
  hiring: {
    source: 'Job boards (web search)', finds: 'companies', label: 'Companies hiring for a role',
    hint: 'query = the role ("head of growth", "email marketing manager")',
    web: (q) => `${q} (site:greenhouse.io OR site:lever.co OR site:ashbyhq.com OR site:workable.com)`,
    read: (d, c) => webRows(d).map((r) => {
      let slug = '';
      try {
        const u = new URL(str(r.url)); const host = u.hostname.toLowerCase(); const seg = u.pathname.split('/').filter(Boolean);
        if (/greenhouse\.io$|lever\.co$|ashbyhq\.com$|workable\.com$/i.test(u.hostname)) slug = seg[0] === 'embed' ? '' : (seg[0] || '');
        if (host === 'jobs.workable.com' && seg[0] === 'view') { const at = str(seg[seg.length - 1]).match(/-at-([a-z0-9-]{2,60})$/i); slug = at ? at[1] : ''; }
      } catch {  }
      if (!slug || /^(jobs?|job_app|search|j)$/i.test(slug)) return null;
      const title = str(r.title);
      const isAgg = /^(jobgether|remotive|jobot)$/i.test(slug);
      const agg = isAgg ? title.match(/\|\s*([A-Z0-9][^|]{1,50}?)\s+[-–—]\s+[A-Za-z ]+$/) : null;
      if (isAgg && !agg) return null;
      const named = agg || title.match(/(?:\bat|@)\s+([A-Z0-9][^|@]{1,50}?)(?:\s+[-|–—]\s+.*)?$/);
      return makeLead({ company: named ? named[1].trim() : titleCase(slug), link: str(r.url), signal: makeSignal('hiring', { url: r.url, date: resultDate(r.description, c.now), text: r.title, why: `Job opening matching "${c.query}"` }) });
    }).filter(Boolean),
  },
  funding: {
    source: 'News (web search)', finds: 'companies', label: 'Companies that announced funding',
    hint: 'query = the kind of company ("logistics startup", "dental software")',
    web: (q) => `${q} (raises OR raised OR "funding round" OR "seed round" OR "series a")`,
    read: (d, c) => webRows(d).map((r) => {
      const h = hostOf(r.url);
      if (!h || NOT_A_COMPANY_SITE.test(h)) return null;
      const m = str(r.title).match(/^(.{2,60}?)\s+(raises|raised|secures|secured|closes|closed|lands|landed|announces|nabs|bags|gets|launches with)\b/i);
      if (!m || /\b(startups|companies|firms|brands|founders|investors|vcs)$/i.test(m[1].trim())) return null;
      return makeLead({ company: m[1].replace(/^(israeli|french|german|british|uk|us|indian|ai)\s+(startup|company|firm)\s+/i, '').trim(), link: str(r.url), signal: makeSignal('funding', { url: r.url, date: resultDate(r.description, c.now), text: r.title, why: `Funding news matching "${c.query}"` }) });
    }).filter(Boolean),
  },
  web: {
    source: 'Web search', finds: 'pages', label: 'Any web search (reviews, launches, complaints, directories)',
    hint: 'query = anything, search operators included ("site:trustpilot.com \\"slow support\\" acme")',
    web: (q) => q,
    read: (d, c) => webRows(d).map((r) => {
      const h = hostOf(r.url);
      if (!h || /(^|\.)linkedin\.com$/i.test(h)) return null;
      const dom = companyHost(r.url);
      return makeLead({ company: dom ? '' : clip(str(r.title).split(/\s[-|–—:]\s/)[0], 60), domain: dom, link: str(r.url), signal: makeSignal('web', { url: r.url, date: resultDate(r.description, c.now), text: `${str(r.title)}: ${str(r.description)}`, why: `Web result for "${c.query}"` }) });
    }).filter(Boolean),
  },
});
/** A source's own "nothing matched" answer (an HTTP 404 with `not_found`): an EMPTY result, not a failed read. */
export const sourceFoundNothing = (e) => (e?.response?.status === 404 || e?.status === 404) && (e?.response?.data?.error === 'not_found' || e?.notFound === true);
export const SIGNAL_TYPE_NAMES = Object.freeze(Object.keys(SIGNAL_TYPES));
export const signalTypeList = () => SIGNAL_TYPE_NAMES.map((t) => `${t} (${SIGNAL_TYPES[t].label.charAt(0).toLowerCase()}${SIGNAL_TYPES[t].label.slice(1)})`).join('; ');
const unknownType = (t) => refuse(`"${clip(t, 40) || '(empty)'}" is not a signal type. The types are: ${SIGNAL_TYPE_NAMES.join(', ')}. Any type takes your own query, and "web" takes any web search.`, { code: 'unknown_signal_type' });

const num = (v, d, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== '' && v != null ? Math.min(hi, Math.max(lo, n)) : d; };
const words = (v, max) => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(/[,\n;]+/) : []).map((x) => clip(x, SIGNAL_LIMITS.queryMax)).filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).slice(0, max);
const cleanCountry = (v) => { const s = str(v).trim().toUpperCase(); return /^[A-Z]{2}$/.test(s) ? s : ''; };

/** The shared, validated options of one search. Refuses what cannot be honoured (an unknown type, a bad country). */
export function readOptions(input = {}) {
  const i = input && typeof input === 'object' ? input : {};
  if (i.country != null && str(i.country).trim() && !cleanCountry(i.country)) return refuse('country is a 2-letter code such as US, GB or DE.');
  const types = words(i.types, 20);
  for (const t of types) if (!SIGNAL_TYPES[t]) return unknownType(t);
  return { ok: true, options: {
    description: clip(i.description, 600), keywords: words(i.keywords, SIGNAL_LIMITS.keywordsMax), competitors: words(i.competitors, SIGNAL_LIMITS.competitorsMax), types,
    country: cleanCountry(i.country), language: clip(i.language, 40), industry: clip(i.industry, 80), size: clip(i.size, 40),
    audience: ['business', 'consumer', 'any'].includes(str(i.audience)) ? str(i.audience) : '', companiesOnly: i.companiesOnly === true,
    days: num(i.days, SIGNAL_LIMITS.defaultDays, SIGNAL_LIMITS.minDays, SIGNAL_LIMITS.maxDays),
    limit: num(i.limit ?? i.maxResults, SIGNAL_LIMITS.defaultResults, 1, SIGNAL_LIMITS.maxResults),
    maxLookups: num(i.maxLookups, SIGNAL_LIMITS.defaultLookups, 1, SIGNAL_LIMITS.maxLookups),
    budget: num(i.budget, SIGNAL_LIMITS.defaultBudget, 0, SIGNAL_LIMITS.maxBudget),
  } };
}

const DEFAULT_TYPES = ['new_ads_meta', 'posts_reddit', 'hiring', 'new_ads_linkedin', 'posts_threads', 'funding'];
const DEFAULT_TYPES_BUSINESS = ['hiring', 'new_ads_meta', 'new_ads_linkedin', 'funding', 'web', 'posts_reddit'];
/** The signal types that name companies. */
export const COMPANY_TYPES = Object.freeze(['hiring', 'new_ads_meta', 'new_ads_linkedin', 'funding', 'web']);
const isPostType = (t) => /^posts_/.test(t);
const keywordQuery = (type, kw) => (type === 'posts_reddit' ? `${kw} recommendations` : kw);
const competitorQueries = (c) => [{ type: 'posts_reddit', query: `${c} alternative` }, { type: 'posts_threads', query: `${c} alternative` }, { type: 'web', query: `"${c}" (alternative OR switching OR "moving away from")` }];
/**
 * The lookups one search runs. Explicit `signals` are taken as written. Otherwise keywords and competitors are spread
 * over the default types, round-robin, so one keyword cannot use every lookup.
 * → { ok, lookups:[{type, query, days}], needsPlan } — needsPlan: only a description was given.
 */
export function planLookups(input = {}, options) {
  const o = options, i = input && typeof input === 'object' ? input : {};
  if (Array.isArray(i.signals) && i.signals.length) {
    if (i.signals.length > SIGNAL_LIMITS.maxLookups) return refuse(`One search runs at most ${SIGNAL_LIMITS.maxLookups} lookups; this one names ${i.signals.length}. Split it into two searches.`);
    const lookups = [];
    for (const s of i.signals) {
      const type = str(s?.type).trim();
      if (!SIGNAL_TYPES[type]) return unknownType(type);
      const query = clip(s?.query ?? s?.keyword ?? s?.q, SIGNAL_LIMITS.queryMax);
      if (!query) return refuse(`The ${type} signal needs a query: ${SIGNAL_TYPES[type].hint}.`);
      lookups.push({ type, query, days: num(s?.days, o.days, SIGNAL_LIMITS.minDays, SIGNAL_LIMITS.maxDays) });
    }
    return { ok: true, lookups, needsPlan: false };
  }
  const types = o.types.length ? o.types : o.companiesOnly ? COMPANY_TYPES : o.audience === 'business' ? DEFAULT_TYPES_BUSINESS : DEFAULT_TYPES;
  const pool = [];
  const perKw = o.keywords.map((kw) => types.map((t) => ({ type: t, query: keywordQuery(t, kw) })));
  for (let r = 0; r < types.length; r++) for (const row of perKw) if (row[r]) pool.push(row[r]);
  const perCo = o.competitors.map((c) => competitorQueries(c).filter((x) => (!o.types.length || o.types.includes(x.type)) && (!o.companiesOnly || COMPANY_TYPES.includes(x.type))));
  const head = pool.slice(0, o.keywords.length), tail = pool.slice(o.keywords.length);
  const comp = []; for (let r = 0; r < 3; r++) for (const row of perCo) if (row[r]) comp.push(row[r]);
  const ordered = [...head, ...comp.slice(0, o.competitors.length), ...tail, ...comp.slice(o.competitors.length)];
  const seen = new Set(), lookups = [];
  for (const l of ordered) { const k = `${l.type}:${l.query.toLowerCase()}`; if (seen.has(k)) continue; seen.add(k); lookups.push({ ...l, days: o.days }); if (lookups.length >= o.maxLookups) break; }
  if (lookups.length) return { ok: true, lookups, needsPlan: false };
  if (o.description) return { ok: true, lookups: [], needsPlan: true };
  return refuse(`Say who to look for: description (who the customer sells to, in plain words), keywords (words a buyer or their ads would use), competitors, or signals [{ type, query }]. The signal types are: ${signalTypeList()}.`);
}

export const PLAN_MAX_TOKENS = 700;
export const PLAN_SYS = `You turn a description of who a business sells to into a short list of public lookups that find companies or people showing a buying signal right now. Answer with JSON only.
Each lookup has a type and a query. Types:
${Object.entries(SIGNAL_TYPES).map(([t, s]) => `- ${t}: ${s.label}. ${s.hint}.`).join('\n')}
Rules: write queries the way the source is searched (short plain words; a role title for hiring; the kind of company for funding). Prefer the types most likely to surface this buyer. Never write a query that names a private person. Use the language and country given when they are given.
When the buyer is a BUSINESS: most lookups should be hiring and new_ads (they name real companies) and at most one should search posts. A hiring query is a role the TARGET companies themselves would hire for, plus a word naming that kind of company when the role alone would also match other kinds ("media buyer agency", not "media buyer"). A new_ads query is words the target companies' OWN ads would say about themselves (an agency advertising its services: "we scale brands with Meta ads"). A web query is how such a company describes itself on its own homepage ("paid social agency for ecommerce brands"), so the results are the companies' own sites.`;
export const PLAN_SCHEMA = { type: 'object', additionalProperties: false, required: ['lookups'], properties: { lookups: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['type', 'query'], properties: { type: { type: 'string', enum: SIGNAL_TYPE_NAMES }, query: { type: 'string' } } } } } };
export const planPrompt = (o) => `Who they sell to: ${o.description}${o.keywords.length ? `\nKeywords given: ${o.keywords.join(', ')}` : ''}${o.competitors.length ? `\nCompetitors given: ${o.competitors.join(', ')}` : ''}${o.country ? `\nCountry: ${o.country}` : ''}${o.language ? `\nLanguage: ${o.language}` : ''}${o.audience === 'business' ? '\nThe buyer is a business: lead with hiring and new_ads lookups.' : ''}${o.companiesOnly ? `\nFind COMPANIES, not posts: use only these types: ${COMPANY_TYPES.join(', ')}.` : ''}${o.industry ? `\nIndustry: ${o.industry}` : ''}${o.size ? `\nCompany size: ${o.size}` : ''}${o.types.length ? `\nUse only these types: ${o.types.join(', ')}` : ''}\nWrite exactly ${o.maxLookups} lookups, the most promising first.`;
/** What the writing call returned → lookups, with anything off the list dropped (never repaired into something else). */
export function planFromModel(out, o) {
  const seen = new Set(), lookups = [];
  for (const l of (out && Array.isArray(out.lookups) ? out.lookups : [])) {
    const type = str(l?.type).trim(), query = clip(l?.query, SIGNAL_LIMITS.queryMax);
    if (!SIGNAL_TYPES[type] || !query || (o.types.length && !o.types.includes(type)) || (o.companiesOnly && !COMPANY_TYPES.includes(type))) continue;
    const k = `${type}:${query.toLowerCase()}`; if (seen.has(k)) continue; seen.add(k);
    lookups.push({ type, query, days: o.days });
    if (lookups.length >= o.maxLookups) break;
  }
  if (o.audience !== 'business') return lookups;
  return [...lookups.filter((x) => !isPostType(x.type)), ...lookups.filter((x) => isPostType(x.type))];
}

/**
 * Which lookups a hard budget covers. `per` = units one lookup costs, `reserve` = units already committed (the planning
 * call). Lookups run in the order given; the first that would pass the budget and every one after it are not run.
 */
export function fitBudget(lookups, budget, per, reserve = 0) {
  const run = [], skipped = []; let committed = Math.max(0, Number(reserve) || 0);
  for (const l of Array.isArray(lookups) ? lookups : []) {
    if (!skipped.length && committed + per <= budget) { run.push(l); committed += per; } else skipped.push(l);
  }
  return { run, skipped, committed };
}

const mergeKey = (l) => (l.domain ? `d:${siteRoot(l.domain)}` : l.company && SIGNAL_TYPES[l.signal.type]?.finds === 'companies' ? `c:${normName(l.company)}` : l.author ? `a:${l.signal.source}:${l.author.toLowerCase()}` : `u:${l.signal.url}`);
/** One row per company (by domain, else by name; a post by its author), newest signal first, ids L1..Ln. */
export function mergeLeads(rows, { limit = SIGNAL_LIMITS.defaultResults } = {}) {
  const by = new Map();
  for (const l of Array.isArray(rows) ? rows : []) {
    if (!l || !l.signal || !(l.signal.url || l.company || l.author)) continue;
    const k = mergeKey(l); const prev = by.get(k);
    if (!prev) { by.set(k, { ...l, also: [] }); continue; }
    const newer = (Date.parse(l.signal.date || 0) || 0) > (Date.parse(prev.signal.date || 0) || 0);
    const keep = newer ? { ...l, also: prev.also } : prev, other = newer ? prev.signal : l.signal;
    if (!keep.domain) keep.domain = l.domain || prev.domain;
    if (!keep.company) keep.company = l.company || prev.company;
    if (!keep.link) keep.link = l.link || prev.link;
    if (other.url !== keep.signal.url && keep.also.length < 4) keep.also.push({ type: other.type, source: other.source, url: other.url, date: other.date, why: other.why });
    by.set(k, keep);
  }
  const recent = (a, b) => (Date.parse(b.signal.date || 0) || 0) - (Date.parse(a.signal.date || 0) || 0) || (b.also.length - a.also.length);
  const all = [...by.values()].sort(recent);
  const groups = new Map();
  for (const l of all) { const g = l._lk ?? l.signal.type; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(l); }
  const picked = [];
  for (let r = 0; picked.length < limit && picked.length < all.length; r++) for (const g of groups.values()) { if (g[r] && picked.length < limit) picked.push(g[r]); }
  return { found: all.length, leads: picked.sort(recent).map(({ _lk, ...l }, i) => ({ id: `L${i + 1}`, ...l })) };
}
/** The compact row an agent reads: enough to choose, with the rest behind the id. */
export const compactLead = (l) => ({ id: l.id, ...(l.company ? { company: l.company } : {}), ...(l.domain ? { domain: l.domain } : {}), ...(l.author ? { author: l.author } : {}),
  signal: { type: l.signal.type, source: l.signal.source, url: l.signal.url, date: l.signal.date ? l.signal.date.slice(0, 10) : null, text: clip(l.signal.text, 140), why: l.signal.why }, ...(l.also && l.also.length ? { moreSignals: l.also.length } : {}) });
export const leadLine = (l) => `[${l.id}] ${l.company || l.author || '(unnamed)'}${l.domain ? ` (${l.domain})` : ''} · ${l.signal.source}${l.signal.date ? ` ${str(l.signal.date).slice(0, 10)}` : ''}: ${l.signal.why}. "${clip(l.signal.text, 110)}" ${l.signal.url}${l.moreSignals || (l.also && l.also.length) ? ` (+${l.moreSignals || l.also.length} more)` : ''}`;

/**
 * Run one search end to end through the caller's `source`.
 *   source(lookup, ctx) → raw data (read by the type's reader) or an array of lead rows (makeLead/makeSignal). A source
 *   that cannot serve a type throws or returns null; that lookup is reported under `failed`, never as "0 found".
 *   plan({ system, prompt, schema, maxTokens }) → { lookups } — only needed when the input is a plain description.
 * The billing hook is asked for the units the budget covers before anything runs, and settled with the units used.
 * → { ok, options, lookups:{ran[], skipped[], failed[]}, found, leads[] }
 */
export async function findLeads(input = {}, { source, plan = null, now = Date.now(), unitsPerLookup = 1, planUnits = 1 } = {}) {
  if (typeof source !== 'function') throw new TypeError('findLeads needs a source(lookup, ctx) function');
  const ro = readOptions(input); if (!ro.ok) return ro;
  const o = ro.options;
  let p = planLookups(input, o); if (!p.ok) return p;
  let reserve = 0;
  if (p.needsPlan) {
    if (typeof plan !== 'function') return refuse('Only a description was given, and no planner is configured. Pass keywords, competitors or signals [{ type, query }], or configure plan().');
    const out = await plan({ system: PLAN_SYS, prompt: planPrompt(o), schema: PLAN_SCHEMA, maxTokens: PLAN_MAX_TOKENS });
    p = { ok: true, lookups: planFromModel(out, o) }; reserve = planUnits;
    if (!p.lookups.length) return refuse('The plan came back with no usable lookups. Pass keywords or signals [{ type, query }] instead.');
  }
  const fit = fitBudget(p.lookups, o.budget, unitsPerLookup, reserve);
  const hold = await hooks.billing?.reserve?.({ op: 'crm.find_leads', units: { lookups: fit.committed }, meta: { lookups: fit.run.length } });
  if (hold && hold.ok === false) return refuse(str(hold.reason || 'The search was not allowed to run.'), { code: 'billing_refused' });
  const rows = [], ran = [], failed = [];
  try {
    for (let i = 0; i < fit.run.length; i += SIGNAL_LIMITS.wave) {
      const wave = fit.run.slice(i, i + SIGNAL_LIMITS.wave);
      const res = await Promise.allSettled(wave.map(async (l) => source(l, { now, country: o.country, language: o.language, days: l.days, query: l.query, type: l.type, webQuery: SIGNAL_TYPES[l.type].web ? SIGNAL_TYPES[l.type].web(l.query) : l.query, isoDay })));
      res.forEach((r, j) => {
        const l = wave[j], idx = i + j, ctx = { now, days: l.days, query: l.query, country: o.country };
        if (r.status === 'rejected') { if (sourceFoundNothing(r.reason)) { ran.push({ ...l, found: 0 }); return; } failed.push({ ...l, why: clip(r.reason?.message || 'the source failed', 160) }); return; }
        if (r.value == null) { failed.push({ ...l, why: 'the source does not serve this signal type' }); return; }
        const got = Array.isArray(r.value) ? r.value : (SIGNAL_TYPES[l.type].read ? SIGNAL_TYPES[l.type].read(r.value, ctx) : null);
        if (!got) { failed.push({ ...l, why: 'the source returned data this type has no reader for; return lead rows instead' }); return; }
        for (const row of got) rows.push({ ...row, _lk: idx });
        ran.push({ ...l, found: got.length });
      });
    }
  } catch (e) { if (hold?.holdId != null) await hooks.billing?.release?.(hold.holdId); throw e; }
  const used = reserve + ran.length * unitsPerLookup;
  if (hold?.holdId != null) await hooks.billing?.settle?.(hold.holdId, { units: { lookups: used } });
  const merged = mergeLeads(rows, { limit: o.limit });
  await audit({ type: 'crm.signals.search', lookups: ran.length, failed: failed.length, found: merged.found });
  return { ok: true, options: o, lookups: { ran, skipped: fit.skipped, failed }, unitsUsed: used, ...merged };
}

export const HANDOFF_RULE = 'Only email an address that is openly published as a business contact, where the page carries no "no solicitation" note, and with a message relevant to that role. Addresses were read from the company\'s own pages; none was guessed or tested against a mail server.';
const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,62}\.)+[a-z]{2,24}/gi;
const JUNK_EMAIL = /\.(png|jpe?g|gif|webp|svg|avif|css|js|woff2?)$|@(example|domain|email|yourdomain|yourcompany|company|test|sentry|sentry-next)\.|@[0-9.]+$|@(sentry\.io|wixpress\.com|sentry\.wixpress\.com)$|^(you|your|name|email|user|username|firstname|john\.?doe|jane\.?doe)@/i;
const EXTRA_ROLES = new Set(['hello', 'hi', 'hey', 'press', 'media', 'pr', 'partnerships', 'partners', 'partner', 'business', 'bizdev', 'team', 'founders', 'enquiries', 'inquiries', 'enquiry', 'inquiry', 'office', 'general', 'reception', 'bookings', 'booking', 'orders', 'wholesale', 'trade', 'care', 'customercare', 'customerservice', 'service', 'ask', 'mail', 'email', 'connect', 'talk', 'getintouch', 'studio', 'shop', 'store', 'events', 'community', 'partnership', 'advertising', 'ads', 'sponsorship', 'sponsors', 'collab', 'collabs', 'kontakt', 'contacto', 'bonjour', 'hola', 'ciao', 'hallo']);
export function contactRole(local) {
  const l = str(local).toLowerCase().split('+')[0];
  return roleAccountOf(l) || (EXTRA_ROLES.has(l) ? l : '');
}
export const stripTags = (html) => str(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
/**
 * The addresses ONE page publishes for contacting the business at `siteHost`.
 *   • a mailto: link → kept (its role, or "named" when it is a person's address the page links for contact);
 *   • an address written in the page text → kept only when it is a ROLE address (hello@, sales@, press@ …);
 *   • an address at another company's domain is dropped; one at a free provider is kept only from a mailto link.
 * An address the site hides from automated readers is NOT decoded: `protectedAddress` reports that it is there.
 */
export function pageContacts(html, pageUrl, siteHost, now = Date.now()) {
  const root = siteRoot(siteHost), out = new Map();
  const full = new RegExp(`^${EMAIL_RE.source}$`, 'i');
  const add = (raw, kind) => {
    const email = str(raw).trim().toLowerCase().replace(/^mailto:/, '').replace(/[.,;:)]+$/, '');
    if (!email || email.length > 120 || JUNK_EMAIL.test(email) || !full.test(email)) return;
    const local = email.slice(0, email.lastIndexOf('@')), dom = email.slice(email.lastIndexOf('@') + 1);
    const own = siteRoot(dom) === root, free = FREE_PROVIDER_DOMAINS.has(dom);
    if (!own && !(free && kind === 'mailto')) return;
    const role = contactRole(local);
    if (!role && kind !== 'mailto') return;
    const prev = out.get(email);
    if (prev && (prev.kind === 'mailto' || kind !== 'mailto')) return;
    out.set(email, { email, role: role || 'named', kind, sourceUrl: str(pageUrl), foundAt: new Date(now).toISOString(), ...(own ? {} : { offDomain: true }) });
  };
  const h = str(html);
  for (const m of h.matchAll(/href\s*=\s*["']\s*mailto:([^"'?>\s]+)/gi)) { let a = m[1]; try { a = decodeURIComponent(a); } catch {  } for (const one of a.split(/[,;]/)) add(one, 'mailto'); }
  for (const m of stripTags(h).matchAll(EMAIL_RE)) add(m[0], 'text');
  return { contacts: [...out.values()], protectedAddress: /data-cfemail=|\/cdn-cgi\/l\/email-protection|__cf_email__/i.test(h) };
}
const NO_SOLICIT_RE = /no\s+solicit(?:ation|ations|ing|ors)\b|do\s+not\s+solicit|(?:do(?:es)?\s+not|don['’]t|won['’]t|will\s+not|cannot|can['’]t)\s+(?:accept|respond\s+to|reply\s+to|welcome|want)\s+(?:any\s+)?(?:unsolicited|sales|marketing|vendor|seo|cold)\b[^.<]{0,60}|no\s+unsolicited\s+(?:e-?mails?|messages|offers|sales|pitches|proposals|marketing|commercial)|unsolicited\s+(?:commercial\s+)?(?:e-?mails?|messages|offers|proposals|pitches)\s+(?:are|is|will\s+be)\s+(?:not|un)(?:\s*welcome|\s+accepted|\s+read|\s+answered)?|no\s+(?:sales|vendor|marketing|seo)\s+(?:pitches|calls|e-?mails?|inquiries|enquiries|solicitations|offers)|not\s+for\s+(?:sales|vendor|marketing)\s+(?:inquiries|enquiries|pitches|solicitations)|keine\s+werbung|pas\s+de\s+d[ée]marchage|no\s+se\s+aceptan\s+ofertas\s+comerciales/i;
export function noSolicitationNote(html, pageUrl) {
  const text = stripTags(html); const m = text.match(NO_SOLICIT_RE);
  if (!m) return null;
  const at = m.index || 0;
  return { sourceUrl: str(pageUrl), text: clip(text.slice(Math.max(0, at - 60), at + m[0].length + 80), 220) };
}
const CONTACT_WORDS = /contact|kontakt|contacto|contatt|get-?in-?touch|reach-?us|about|a-propos|ueber-uns|uber-uns|impressum|imprint|team|press|support|help|legal/i;
/** The same-site pages worth one more read, most contact-like first: links the homepage carries, then two usual paths. */
export function contactPageLinks(html, baseUrl, { max = SIGNAL_LIMITS.contactPages - 1 } = {}) {
  let base; try { base = new URL(baseUrl); } catch { return []; }
  const root = siteRoot(base.hostname), found = new Map();
  const rank = (s) => (/contact|kontakt|contacto|contatt|get-?in-?touch|reach-?us/i.test(s) ? 0 : /impressum|imprint/i.test(s) ? 1 : /about|a-propos|ueber-uns|uber-uns/i.test(s) ? 2 : 3);
  for (const m of str(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1].trim(), label = stripTags(m[2]);
    if (/^(mailto:|tel:|javascript:|sms:|whatsapp:)/i.test(href) || !(CONTACT_WORDS.test(href) || CONTACT_WORDS.test(label))) continue;
    let u; try { u = new URL(href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || siteRoot(u.hostname) !== root || /\.(pdf|jpe?g|png|zip|docx?)$/i.test(u.pathname)) continue;
    u.hash = ''; const key = u.origin + u.pathname.replace(/\/+$/, '');
    if (key === base.origin + base.pathname.replace(/\/+$/, '')) continue;
    const r = rank(`${u.pathname} ${label}`);
    if (!found.has(key) || found.get(key).r > r) found.set(key, { url: u.href, r });
  }
  const links = [...found.values()].sort((a, b) => a.r - b.r).map((x) => x.url);
  for (const p of ['/contact', '/about']) { const u = new URL(p, base).href; if (links.length < max && !links.some((l) => l.replace(/\/+$/, '') === u)) links.push(u); }
  return links.slice(0, max);
}
/** The companies one contact call reads: explicit rows, a bare domain, or rows of an earlier search. Deduped by site. */
export function contactTargets(input = {}, searchLeads = null) {
  const i = input && typeof input === 'object' ? input : {};
  let rows = Array.isArray(i.companies) ? i.companies : [];
  if (i.domain || i.url || i.website) rows = [{ domain: i.domain || i.url || i.website, company: i.company }, ...rows];
  if (searchLeads) {
    const ids = (Array.isArray(i.ids) ? i.ids : i.id ? [i.id] : []).map((x) => str(x).trim().toUpperCase());
    const picked = ids.length ? searchLeads.filter((l) => ids.includes(l.id)) : searchLeads.filter((l) => l.domain).slice(0, SIGNAL_LIMITS.contactCompanies);
    const missing = ids.filter((id) => !searchLeads.some((l) => l.id === id));
    if (missing.length) return refuse(`No lead ${missing.join(', ')} in that search. Its ids run L1 to L${searchLeads.length}.`);
    rows = [...rows, ...picked.map((l) => ({ domain: l.domain, company: l.company, leadId: l.id, signal: l.signal }))];
  }
  const seen = new Set(), targets = [], noSite = [];
  for (const r of rows) {
    const row = typeof r === 'string' ? { domain: r } : (r && typeof r === 'object' ? r : {});
    const host = companyHost(row.domain || row.url || row.website);
    if (!host) { noSite.push({ company: clip(row.company || row.domain || row.url || '(unnamed)', 80), ...(row.leadId ? { leadId: row.leadId } : {}), why: 'no company website is known for this row (pass its domain)' }); continue; }
    if (seen.has(siteRoot(host))) continue; seen.add(siteRoot(host));
    targets.push({ domain: host, company: clip(row.company, 80), ...(row.leadId ? { leadId: row.leadId } : {}), ...(row.signal && typeof row.signal === 'object' ? { signal: { type: str(row.signal.type), url: str(row.signal.url), why: clip(row.signal.why, 200) } } : {}) });
  }
  if (!targets.length && !noSite.length) return refuse('Name the companies: companies [{ domain, company }], one domain, or ids from an earlier search.');
  if (targets.length > SIGNAL_LIMITS.contactCompanies) return refuse(`One call reads at most ${SIGNAL_LIMITS.contactCompanies} companies; this one names ${targets.length}. Read them in batches.`);
  return { ok: true, targets, noSite };
}
/**
 * Read one company's pages through the caller's `fetchPage(url) → { ok, html }` and collect its public addresses.
 * → { domain, company, status: 'found'|'none_published'|'unreadable', contacts[], pagesRead[], noSolicitation?, protectedAddress?, why? }
 */
export async function readCompanyContacts(target, { fetchPage, now = Date.now(), maxPages = SIGNAL_LIMITS.contactPages } = {}) {
  const home = `https://${target.domain}/`;
  const pagesRead = [], found = new Map(); let noSolicitation = null, protectedAddress = false;
  const one = async (url) => {
    const r = await fetchPage(url);
    if (!r || r.ok === false || typeof r.html !== 'string') return null;
    pagesRead.push(url);
    const pc = pageContacts(r.html, url, target.domain, now);
    for (const c of pc.contacts) { const prev = found.get(c.email); if (!prev || (prev.kind !== 'mailto' && c.kind === 'mailto')) found.set(c.email, c); }
    protectedAddress = protectedAddress || pc.protectedAddress;
    noSolicitation = noSolicitation || noSolicitationNote(r.html, url);
    return r.html;
  };
  let homeHtml;
  try { homeHtml = await one(home); } catch (e) { return { ...target, status: 'unreadable', contacts: [], pagesRead, why: clip(e?.message || 'the homepage did not load', 120) }; }
  if (homeHtml == null) return { ...target, status: 'unreadable', contacts: [], pagesRead, why: 'the homepage did not load' };
  for (const url of contactPageLinks(homeHtml, home, { max: maxPages - 1 })) { try { await one(url); } catch {  } }
  const contacts = [...found.values()];
  return { ...target, status: contacts.length ? 'found' : 'none_published', contacts, pagesRead, ...(noSolicitation ? { noSolicitation } : {}), ...(protectedAddress ? { protectedAddress: true } : {}) };
}
/** The rows an outreach list takes. A company whose page carries a "no solicitation" note gives NO row. */
export function leadRows(companies) {
  const rows = [];
  for (const c of Array.isArray(companies) ? companies : []) {
    if (!c || c.status !== 'found' || c.noSolicitation) continue;
    for (const a of c.contacts || []) {
      if (a.deadDomain) continue;
      rows.push({ email: a.email, ...(c.company ? { company: c.company } : {}), basis: 'public_business_address', basis_note: `Published at ${a.sourceUrl}, read ${str(a.foundAt).slice(0, 10)}`,
        role: a.role, source_url: a.sourceUrl, website: c.domain, ...(c.signal?.why ? { signal: c.signal.why } : {}), ...(c.signal?.url ? { signal_url: c.signal.url } : {}) });
    }
  }
  return rows;
}
export const contactLine = (c) => (c.status === 'found'
  ? `• ${c.company || c.domain} (${c.domain}): ${c.contacts.map((a) => `${a.email} [${a.role}${a.offDomain ? ', free mailbox' : ''}${a.deadDomain ? ', domain receives no mail' : ''}] from ${a.sourceUrl}`).join('; ')}${c.noSolicitation ? ` ⚠ NO SOLICITATION NOTE at ${c.noSolicitation.sourceUrl}: "${c.noSolicitation.text}" (left out of the rows to enrol)` : ''}`
  : c.status === 'none_published'
    ? `• ${c.company || c.domain} (${c.domain}): no public business address on ${c.pagesRead.length} page${c.pagesRead.length === 1 ? '' : 's'} read${c.protectedAddress ? ' (the site hides its address from automated readers; use its contact form)' : ''}${c.noSolicitation ? `; it carries a no solicitation note at ${c.noSolicitation.sourceUrl}` : ''}`
    : `• ${c.company || c.domain} (${c.domain}): COULD NOT READ the site (${c.why}). This is not "no address": try again or open the site.`);
