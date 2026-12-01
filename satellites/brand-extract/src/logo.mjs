
import { imgTagSrc, imageBytesType } from './html.mjs';
import { safeFetch, BROWSER_UA } from './fetch.mjs';

const IMG_PROSE_ATTR = /\s(?:alt|title|aria-label)\s*=\s*(?:"[^"]*"|'[^']*')/gi;
const LOGO_MARKETING_NAME = /(^|[-_/.])(hero|promo|banner|billboard)([-_/.]|$)/i;
export function imgTagIsLogoish(tag) {
  const ident = String(tag || '').replace(IMG_PROSE_ATTR, ' ');
  if (!/logo/i.test(ident) || /favicon|sprite|\bicon\b/i.test(ident)) return false;
  const u = String(imgTagSrc(tag) || '').split('?')[0];
  return !!u && !LOGO_MARKETING_NAME.test(u);
}

const LOGO_JUNK_CTX_RE = /press|featured|as.?seen|award|certif|badge|partner|b-?corp|trustpilot|stamp|accredit|secured|payment|klarna|afterpay|visa|mastercard|paypal|logo[-_ ]?(?:item|list|bar|strip|grid|row|wall|cloud|carousel|slider|marquee|ticker)|logos[-_ ]?(?:section|block|row|list)|in[-_ ]the[-_ ]press|trusted[-_ ]by|brands?[-_ ]we|clients?[-_ ]logos?|sponsor/i;
const LOGO_RETAILER_CTX_RE = /target|walmart|amazon|costco|kroger|cvs|walgreens|whole.?foods|safeway|publix|albertsons|sprouts|sephora|ulta|best.?buy|home.?depot|lowes|sam'?s.?club|sams.?club|thrive.?market|instacart|gopuff|doordash|ubereats|shopify|etsy|buy.?on|available.?at|shop.?at|find.?us.?at|now.?at/i;
const LOGO_WHITE_VARIANT_RE = /(^|[-_ .])(white|wht|inverse|inverted|reverse|reversed|knockout|on[-_]?dark|light)([-_ .]|$)/i;
const LOGO_OWN_WRAPPER_RE = /header__logo|site[-_]?logo|brand[-_]?logo|logo[-_]?link|navbar[-_]?brand|class=["'][^"']*\blogo\b[^"']*["'][^>]*>\s*<a\b|<h1\b[^>]*logo/i;

export function logoTokensFor(host, brandName) {
  const label = String(host || '').replace(/^www\./, '').split('.')[0] || '';
  const bn = String(brandName || '').toLowerCase();
  return [...new Set([label, bn.replace(/[^a-z0-9]+/g, ''), ...bn.split(/\s+/).filter((w) => w.length > 3)])].filter((t) => t && t.length > 3);
}

export function scoreLogoImgTag(tag, { html = '', at = -1, headerEnd = -1, tokens = [] } = {}) {
  const src = imgTagSrc(tag); if (!src) return null;
  const hasToken = (x) => { const y = String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); return tokens.some((t) => y.includes(t)); };
  const file = src.split('?')[0].split('/').pop() || '';
  const alt = (tag.match(/alt=["']([^"']*)["']/i) || [])[1] || '';
  const w = parseInt((tag.match(/\swidth=["']?(\d+)/i) || [])[1] || '0', 10), hgt = parseInt((tag.match(/\sheight=["']?(\d+)/i) || [])[1] || '0', 10);
  if (w && hgt && w < 24 && hgt < 24) return null;
  let score = 40;
  if (hasToken(file) || hasToken(alt)) score += 40;
  if (headerEnd > 0 && at >= 0 && at < headerEnd) score += 25;
  const ctxBefore = at >= 0 ? html.slice(Math.max(0, at - 400), at) : '';
  if (LOGO_OWN_WRAPPER_RE.test(ctxBefore)) score += 20;
  if (LOGO_JUNK_CTX_RE.test(file) || LOGO_JUNK_CTX_RE.test(alt) || LOGO_JUNK_CTX_RE.test(ctxBefore)) score -= 65;
  if (LOGO_RETAILER_CTX_RE.test(file) || LOGO_RETAILER_CTX_RE.test(alt) || LOGO_RETAILER_CTX_RE.test(ctxBefore)) score -= 65;
  if (/^logo\s*\d+$/i.test(alt.trim()) || /^logo[-_]?\d+\b/i.test(file)) score -= 25;
  if (alt && !hasToken(alt) && tokens.length && alt.length > 2) score -= 15;
  if (LOGO_WHITE_VARIANT_RE.test(file)) score -= 30;
  return { url: src, score, file, alt };
}

/**
 * Every on-page logo source, scored and sorted best first: [{ url, score, ctx }].
 * `abs(u)` resolves a scraped reference against the page (html.mjs resolveScrapedUrl), returning null for junk.
 */
export function rankSiteLogos(html, abs, { host = '', brandName = '' } = {}) {
  html = String(html || '');
  const tokens = logoTokensFor(host, brandName);
  const headerEnd = (() => { const i = html.search(/<header[\s>]/i); if (i < 0) return -1; const j = html.indexOf('</header>', i); return j < 0 ? i + 30000 : j; })();
  const out = []; const seen = new Map();
  const push = (u, score, ctx) => {
    const a = u && abs(u); if (!a || !/^https?:/.test(a)) return;
    const prev = seen.get(a);
    if (prev) { if (score > prev.score) { prev.score = score; prev.ctx = ctx; } return; }
    const c = { url: a, score, ctx }; seen.set(a, c); out.push(c);
  };
  for (const tag of (html.match(/<img[^>]+>/gi) || [])) {
    if (!imgTagIsLogoish(tag)) continue;
    const r = scoreLogoImgTag(tag, { html, at: html.indexOf(tag), headerEnd, tokens });
    if (r) push(r.url, r.score, 'img ' + (r.file || ''));
  }
  for (const m of (html.match(/"logo"\s*:\s*(?:\{\s*[^}]*"url"\s*:\s*)?"([^"]+)"/gi) || []).slice(0, 3)) {
    const u = ((m.match(/"([^"]+)"\s*$/) || [])[1] || '').replace(/\\\//g, '/').replace(/\\u0026/g, '&');
    push(u, 75, 'json-ld logo');
  }
  { const m = html.match(/<meta[^>]+property=["']og:logo["'][^>]*>/i); const u = m && (m[0].match(/content=["']([^"']+)["']/i) || [])[1]; if (u) push(u, 65, 'og:logo'); }
  for (const m of (html.match(/<link[^>]+rel=["'][^"']*(?:apple-touch-icon|icon)[^"']*["'][^>]*>/gi) || [])) {
    const u = (m.match(/href=["']([^"']+)["']/i) || [])[1];
    if (u) push(u, /apple-touch-icon/i.test(m) ? 50 : 35, /apple-touch-icon/i.test(m) ? 'apple-touch-icon' : 'icon');
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * The best positive-scoring logo URL, or ''. Synchronous, so it never GUESSES /favicon.ico: an unproven guess stored
 * as a logo is worse than none. The served-icon check (servedIcon) fetches and proves it.
 */
export function siteLogoFrom(html, abs, opts = {}) {
  const best = rankSiteLogos(html, abs, opts).find((c) => c.score > 0);
  return best ? best.url : '';
}

/**
 * True when a logo pick is really the site's icon (a declared icon link or a favicon-shaped file) and not a mark the
 * site calls its logo. A stand-in icon should not be stamped beside the brand's name as if it were the logo.
 */
export function isSiteIconPick({ url = '', ctx = '' } = {}) {
  const c = String(ctx || '');
  if (/^\s*<img\b|^img\b|json-ld|og:logo|web/i.test(c)) return false;
  if (/<link\b[^>]*\brel=["'][^"']*icon/i.test(c) || /^(?:apple-touch-|mask-|shortcut )?icon\b/i.test(c)) return true;
  return /(?:^|[/_-])(?:favicon|apple-touch-icon|mask-icon|android-chrome|mstile)[^/]*$/i.test(String(url).split(/[?#]/)[0]);
}


/**
 * How large an icon link claims to be. `sizes="180x180"` counts as written. No `sizes`: an apple-touch-icon is 180 by
 * Apple's spec, a plain icon is assumed small (32). A favicon SVG is drawn for a browser tab, so it ranks 160: under a
 * full-colour 180px touch icon, over any small raster. `sizes="any"` on a non-SVG is an .ico: small.
 */
export function iconLinkSize(tag) {
  const t = String(tag || '');
  const rel = (t.match(/\srel\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  const href = (t.match(/\shref\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  const sizes = (t.match(/\ssizes\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
  const svg = /\.svg(?:[?#]|$)/i.test(href) || /image\/svg/i.test(t);
  const dims = [...sizes.matchAll(/(\d+)\s*x\s*(\d+)/gi)].map((m) => Math.min(+m[1], +m[2]));
  if (dims.length) return Math.max(...dims);
  if (svg) return 160;
  if (/apple-touch-icon/i.test(rel)) return 180;
  return 32;
}

/** A store builder's resized copy → the uploaded file (`favicon.png?crop=center&height=16&width=16`). '' when unchanged. */
export function unsizedIconUrl(u) {
  try {
    const x = new URL(u);
    let hit = false;
    for (const k of ['width', 'height', 'crop']) if (x.searchParams.has(k)) { x.searchParams.delete(k); hit = true; }
    return hit ? x.href : '';
  } catch { return ''; }
}

/** Every place the site's icon may live, best first. Safari's monochrome mask-icon is a stencil, so it is skipped. */
export function siteIconCandidates(html, abs) {
  const out = []; const seen = new Set();
  const add = (u) => { const a = u && abs(u); if (!a || !/^https?:\/\//i.test(a) || seen.has(a)) return; seen.add(a); out.push(a); };
  const declared = [];
  for (const tag of (String(html || '').match(/<link\b[^>]*>/gi) || [])) {
    const rel = (tag.match(/\srel\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    if (!/(^|\s)(icon|shortcut icon|apple-touch-icon(-precomposed)?)(\s|$)/i.test(rel) || /mask-icon/i.test(rel)) continue;
    const href = (tag.match(/\shref\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    if (!href || /^data:/i.test(href.trim())) continue;
    declared.push({ href, size: iconLinkSize(tag), order: declared.length });
  }
  declared.sort((a, b) => (b.size - a.size) || (a.order - b.order));
  for (const d of declared) { const a = abs(d.href); if (a && d.size < 180) add(unsizedIconUrl(a)); add(d.href); }
  add('/favicon.ico');
  add('/apple-touch-icon.png');
  return out;
}

/**
 * The first candidate URL that really serves an image. A 200 alone is not evidence: many sites answer 200 with an
 * HTML "not found" page for any path, so the bytes must sniff as a picture. Returns { url, type } or null.
 */
export async function firstServedImage(urls, fetchOpts = {}) {
  for (const u of urls) {
    try {
      const r = await safeFetch(u, { ...fetchOpts, maxBytes: 1024 * 1024, timeoutMs: fetchOpts.timeoutMs ?? 6000, headers: { 'User-Agent': BROWSER_UA, Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8' } });
      if (r.status < 200 || r.status >= 300) continue;
      const type = imageBytesType(r.buffer);
      if (type) return { url: r.url, type, bytes: r.buffer.length };
    } catch {}
  }
  return null;
}


/** Width and height of a PNG, JPEG, GIF or WebP from its bytes, or null. */
export function rasterSize(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const k = b.toString('latin1', 12, 16);
    if (k === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (k === 'VP8L') { const v = b.readUInt32LE(21); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}

const normLetters = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

/** The JSON a vision read of a logo answers with, and its instruction (for callers that have a vision model). */
export const LOGO_READ_SCHEMA = { type: 'object', additionalProperties: false, properties: { text: { type: 'string', description: 'every word written in the logo, exactly as spelled, or empty when it has no lettering' } }, required: ['text'] };
export const LOGO_READ_SYSTEM = 'You read logos. Write down every word that is written as letters in the image, exactly as spelled, in reading order, separated by spaces. A pictorial mark, monogram shape or icon with no readable letters has no words: answer an empty string. Do not describe the picture and do not guess a company name that is not written.';
/** Without a read: a mark this much wider than tall is lettering. */
export const WORDMARK_MIN_RATIO = 2.6;

/**
 * Does the logo already spell the brand's name? { kind: 'wordmark' | 'symbol' | 'unknown', text, ratio, by }.
 * A design that lays the logo and the name side by side prints the name twice when the logo is a wordmark.
 * `read` is a vision answer's text (null when there was none); `size` is rasterSize of the file. With no read, a wide
 * mark is a wordmark and anything else is unknown (which keeps the name: a missing name is worse than a repeated one).
 */
export function logoKindFrom({ read = null, size = null, brandName = '' } = {}) {
  const ratio = size && size.w > 0 && size.h > 0 ? Math.round((size.w / size.h) * 100) / 100 : null;
  if (typeof read === 'string') {
    const t = normLetters(read), n = normLetters(brandName);
    const spells = !!t && !!n && (t.includes(n) || (t.length >= 4 && n.includes(t)));
    return { kind: spells ? 'wordmark' : 'symbol', text: read.trim().slice(0, 80), ratio, by: 'read' };
  }
  if (ratio != null && ratio >= WORDMARK_MIN_RATIO) return { kind: 'wordmark', text: '', ratio, by: 'shape' };
  return { kind: 'unknown', text: '', ratio, by: 'shape' };
}
