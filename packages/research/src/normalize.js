
import { liveLabel } from './longevity.js';

export const AD_FIELDS = Object.freeze(['id', 'platform', 'advertiser', 'advertiserId', 'domain', 'headline', 'body', 'cta', 'link', 'media', 'format', 'startDate', 'endDate', 'active', 'runDays', 'live', 'platforms', 'url', 'impressions', 'catalogAd']);
export const ADVERTISER_FIELDS = Object.freeze(['id', 'name', 'domain', 'instagram', 'likes', 'category', 'confirmed']);

const DAY = 86_400_000;
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const orNull = (v) => (str(v).trim() ? str(v).trim() : null);

/** A date in any common shape (unix seconds, ms, ISO, YYYY-MM-DD) -> ISO date, or null. */
export function toIsoDate(v) {
  if (v == null || v === '') return null;
  let d;
  if (typeof v === 'number' || /^\d+$/.test(str(v))) {
    const n = Number(v);
    d = new Date(n < 1e12 ? n * 1000 : n);
  } else d = new Date(str(v));
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
}

/** Whole days between start and end (or now, when the ad is still running). */
export function runDays(startIso, endIso, now = Date.now()) {
  if (!startIso) return null;
  const s = Date.parse(startIso);
  const e = endIso ? Date.parse(endIso) : now;
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  return Math.max(0, Math.round((e - s) / DAY));
}

const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;
export const hasTemplateToken = (s) => typeof s === 'string' && /\{\{[^{}]*\}\}/.test(s);
export const CATALOG_AD_NOTE = 'Catalog (dynamic product) ad: the platform fills in each viewer’s product at delivery, so the library holds no fixed copy.';
const tidy = (s) => s.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/^[\s\-–—:|,.;·]+|[\s\-–—:|·]+$/g, '').trim();
const hasWords = (s) => /[\p{L}\p{N}]/u.test(s);

export function fillTemplate(text, vals = {}) {
  if (!hasTemplateToken(text)) return text;
  const out = tidy(str(text).replace(TOKEN, (_, raw) => {
    const k = String(raw).toLowerCase().replace(/^(product|catalog|item)\./, '').replace(/[^a-z_]/g, '');
    return vals[k] || (k === 'title' ? vals.name : k === 'body' ? vals.description : '') || '';
  }));
  return hasWords(out) ? out : '';
}

const AD_ID = /^AR\d{8,}$/i;
const hostOf = (u) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

/** An ad's advertiser label: its name, else its domain, else the brand searched; never a bare advertiser id. */
export function advertiserLabel(ad, fallback = '') {
  const n = str(ad?.advertiser).trim();
  const id = str(ad?.advertiserId).trim();
  if (n && !AD_ID.test(n) && n !== id) return n;
  return hostOf(str(ad?.domain)) || str(fallback).trim() || '';
}

const MEDIA_TYPES = new Set(['image', 'video']);
const looksVideo = (u) => /\.(mp4|mov|webm|m3u8)(\?|$)/i.test(u);

function mediaOf(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    const item = typeof m === 'string' ? { url: m } : m;
    const url = str(item?.url).trim();
    if (!url) continue;
    const type = MEDIA_TYPES.has(item.type) ? item.type : looksVideo(url) ? 'video' : 'image';
    out.push(type === 'video' ? { type, url, poster: orNull(item.poster) } : { type, url });
  }
  return out;
}

/**
 * One ad in the schema above, from whatever subset a provider returned. Returns null for something that is not an ad.
 * opts: { platform, fallbackName, now }
 */
export function normalizeAd(input, { platform, fallbackName = '', now = Date.now() } = {}) {
  if (!input || typeof input !== 'object') return null;
  const cards = (Array.isArray(input.media) ? input.media : []).filter((m) => m && typeof m === 'object');
  const media = mediaOf(input.media);
  const advertiser = advertiserLabel(input, fallbackName);

  const real = (v) => (typeof v === 'string' && v && !hasTemplateToken(v) && hasWords(v) ? v : '');
  const vals = {
    brand: advertiser,
    name: cards.map((c) => real(c.headline)).find(Boolean) || real(input.headline) || '',
    description: cards.map((c) => real(c.body)).find(Boolean) || '',
  };
  const rawBody = str(input.body);
  const rawHeadline = str(input.headline);
  const catalogAd = input.catalogAd === true || hasTemplateToken(rawBody) || hasTemplateToken(rawHeadline);
  let body = fillTemplate(rawBody, vals);
  if (catalogAd && !body) body = vals.description || vals.name || CATALOG_AD_NOTE;

  const startDate = toIsoDate(input.startDate);
  const endDate = toIsoDate(input.endDate);
  const active = typeof input.active === 'boolean' ? input.active : null;
  const given = Number(input.runDays);
  const days = startDate ? runDays(startDate, active === true ? null : endDate, now)
    : input.runDays != null && Number.isFinite(given) && given >= 0 ? Math.round(given) : null;

  return {
    id: orNull(input.id),
    platform: platform || str(input.platform) || null,
    advertiser,
    advertiserId: orNull(input.advertiserId),
    domain: orNull(input.domain),
    headline: fillTemplate(rawHeadline, vals),
    body,
    cta: orNull(input.cta),
    link: orNull(input.link),
    media,
    format: str(input.format).toLowerCase() || (media.length > 1 ? 'carousel' : media[0]?.type || 'text'),
    startDate,
    endDate,
    active,
    runDays: days,
    live: days == null ? null : liveLabel(days),
    platforms: Array.isArray(input.platforms) ? input.platforms.map((p) => str(p).toLowerCase()).filter(Boolean) : [],
    url: orNull(input.url),
    impressions: input.impressions ?? null,
    catalogAd,
  };
}

/** Normalize a provider's ads for a platform, dropping anything that is not readable as an ad. */
export function normalizeAds(platform, rows, opts = {}) {
  if (!['meta', 'google', 'linkedin'].includes(platform)) throw new Error(`Unknown ad platform "${platform}". Use meta, google or linkedin.`);
  return (Array.isArray(rows) ? rows : [])
    .map((r) => normalizeAd(r, { ...opts, platform }))
    .filter((a) => a && (a.id || a.body || a.headline || a.media.length || a.url));
}

/** One advertiser (a page or account in a library): { id, name, domain, instagram, likes, category, confirmed }. */
export function normalizeAdvertiser(input) {
  if (!input || typeof input !== 'object') return null;
  const id = orNull(input.id);
  const name = str(input.name).trim();
  if (!id && !name) return null;
  const raw = input.likes ?? input.followers;
  const likes = raw == null || raw === '' ? null : Number(raw);
  return {
    id,
    name,
    domain: orNull(input.domain),
    instagram: orNull(str(input.instagram).replace(/^@/, '')),
    likes: Number.isFinite(likes) ? likes : null,
    category: orNull(input.category),
    confirmed: input.confirmed === true,
  };
}

const flat = (s) => str(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const SUFFIX = new Set(['inc', 'llc', 'ltd', 'limited', 'plc', 'corp', 'corporation', 'co', 'company', 'holdings', 'holding', 'group', 'international', 'intl', 'global', 'the', 'uk', 'us', 'usa', 'gmbh', 'ag', 'sa', 'official', 'brands', 'brand']);
const baseOf = (h) => h.split('.').slice(-2).join('.');
const NEUTRAL = /(^|\.)(linkedin|facebook|instagram|twitter|x|youtube|tiktok|apple|google|bit|lnkd|goo|t)\.(com|in|ly|gl|co|me)$/i;

export function advertiserIsBrand(ad, companyName, domain = '') {
  const brand = flat(companyName);
  const adv = flat(ad?.advertiser);
  const dBase = domain ? baseOf(hostOf(domain)) : '';
  const dest = hostOf(str(ad?.link));
  const landsOnBrand = !!(dBase && dest && (dest === dBase || dest.endsWith('.' + dBase)));
  if (landsOnBrand) return true;
  if (!brand || !adv) return false;
  const bw = brand.split(' '); const aw = adv.split(' ');
  const exact = aw.length >= bw.length && bw.every((w, i) => aw[i] === w) && aw.slice(bw.length).every((w) => SUFFIX.has(w));
  const landsElsewhere = !!(dest && !NEUTRAL.test(dest) && dBase && !landsOnBrand);
  return exact && !landsElsewhere;
}
