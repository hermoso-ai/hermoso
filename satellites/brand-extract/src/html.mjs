

/** "https://www.Example.com/shop?x" → "example.com". '' when the input is not a host. */
export function cleanHost(d) {
  if (!d) return '';
  const s = String(d).trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/^www\./, '')
    .split('/')[0].split('?')[0].split('#')[0];
  if (!s) return '';
  try { if (!new URL('https://' + s).hostname) return ''; } catch { return ''; }
  return s;
}

/** A bare domain or a URL → a full https URL (an http:// URL is kept as given). */
export function toUrl(input) {
  const s = String(input || '').trim();
  return /^https?:\/\//i.test(s) ? s : 'https://' + s.replace(/^\/+/, '');
}

/**
 * The same site under its other name: "www." added or removed, same scheme, path and query. Many sites answer only on
 * one of the two, so a reader that fails on one tries the other once. '' when there is no twin to try.
 */
export function wwwTwinUrl(url) {
  let u; try { u = new URL(String(url || '')); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^[0-9.]+$/.test(h) || h.includes(':')) return '';
  u.hostname = h.startsWith('www.') ? h.slice(4) : 'www.' + h;
  if (!u.hostname.includes('.')) return '';
  return u.href;
}


/**
 * '' when a homepage response is the site, else why it is not. An HTTP error status or a known bot-challenge page is
 * NOT a read of the site: treating a "403 Forbidden" page as the homepage names the brand "403" and takes the
 * challenge page's placeholder icon as its logo.
 */
export function homepageUnusableReason(status, html) {
  const st = Number(status) || 0;
  if (st >= 400) return `http_${st}`;
  const h = String(html ?? '').slice(0, 30000);
  if (/\/\.well-known\/sgcaptcha\//i.test(h)) return 'challenge_sgcaptcha';
  if (/<title>\s*Just a moment\.{3}\s*<\/title>/i.test(h) && /challenge-platform|cf_chl_|cf-chl-/i.test(h)) return 'challenge_cloudflare';
  if (/<title>\s*(?:Attention Required!|Access denied)\s*\|\s*Cloudflare\s*<\/title>/i.test(h)) return 'challenge_cloudflare';
  if (/^\s*<html[^>]*>\s*<head>\s*<meta http-equiv=["']?refresh["']?[^>]*>\s*<\/head>\s*<\/html>\s*$/i.test(h) && h.length < 600 && /\.well-known|captcha|challenge/i.test(h)) return 'challenge_refresh';
  return '';
}

/** A failure reason that means "they refused US", not "nothing is there". */
export function isRefusal(reason) {
  return /^(?:http_(?:401|403|406|429|503)|challenge_)/.test(String(reason || ''));
}

const PARKED_RES = [
  /\bis parked\b/i,
  /\bparked (?:free|domain|page|by)\b/i,
  /\bthis domain (?:name )?(?:is|may be|might be|could be) for sale\b/i,
  /\b(?:buy|get|make an offer on) this domain\b/i,
  /\bdomain (?:name )?(?:is )?for sale\b/i,
  /\bsedo ?parking\b|\bparkingcrew\b/i,
];
/** True when text read from a "website" is a registrar's parking page. */
export function parkedPageText(text) {
  const t = String(text || '');
  return t.length > 0 && t.length < 3000 && PARKED_RES.some((re) => re.test(t));
}

/** The language the page declares on <html lang>, lowercased ("en", "fr-ca"), or ''. */
export function htmlDeclaredLanguage(html) {
  const m = String(html || '').match(/<html\b[^>]*\blang\s*=\s*["']?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?)/i);
  return m ? m[1].toLowerCase().replace('_', '-') : '';
}


/** Visible text of an HTML page (scripts and styles dropped, whitespace collapsed). */
export const htmlToText = (h) => String(h || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

const HTML_NAMED_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', sol: '/', colon: ':', equals: '=', quest: '?', num: '#', percnt: '%' };
/**
 * A scraped attribute is HTML, not a URL: decode it before resolving it. Some site builders emit every og:image as
 * hex entities (`https&#x3A;&#x2F;&#x2F;…`), which `new URL(raw, base)` would read as a relative path.
 */
export function decodeHtmlAttr(v) {
  const s = String(v ?? '');
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m; }
    const k = e.toLowerCase(); return Object.prototype.hasOwnProperty.call(HTML_NAMED_ENT, k) ? HTML_NAMED_ENT[k] : m;
  });
}

/** The content of a <meta name|property=…>, decoded, or ''. */
export function metaContent(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop.replace(/[.:]/g, '\\$&')}["'][^>]*>`, 'i');
  const m = String(html || '').match(re);
  const c = m && (m[0].match(/content=["']([^"']*)["']/i) || [])[1];
  return c ? decodeHtmlAttr(c).replace(/\s+/g, ' ').trim() : '';
}

/** Every JSON-LD node on the page, flattened (arrays and @graph walked). */
export function jsonLdNodes(html) {
  const nodes = [];
  const walk = (x, d = 0) => {
    if (!x || d > 6) return;
    if (Array.isArray(x)) { x.forEach((y) => walk(y, d + 1)); return; }
    if (typeof x !== 'object') return;
    nodes.push(x);
    if (x['@graph']) walk(x['@graph'], d + 1);
  };
  for (const m of String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch {}
  }
  return nodes;
}


const TEMPLATE_RE = /\$\{|\{\{|\}\}|\{%|%\}|<%|%>|\$%7B|%7B%7B|%7D%7D|%7B%25|%3C%25/i;
/** '' when a scraped reference may be resolved, else a short reason (an unfilled template, a non-image data: URI …). */
export function scrapedRefJunk(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 'empty';
  if (/^data:/i.test(s)) return /^data:image\/[a-z0-9.+-]+[;,]/i.test(s) ? '' : 'data_uri_not_image';
  if (TEMPLATE_RE.test(s)) return 'template_placeholder';
  if (/^(javascript|about|blob|mailto|tel):/i.test(s)) return 'not_a_resource';
  return '';
}

/** Decode, refuse junk, then resolve against the page. null when the reference names no resource. */
export function resolveScrapedUrl(raw, base) {
  const u = decodeHtmlAttr(raw);
  if (scrapedRefJunk(u)) return null;
  try { return new URL(u, base).href; } catch { return null; }
}

/**
 * A website builder's thumbnail address → the full picture, so a scraped product photo is never a blurred 100px
 * placeholder. Known shapes: Wix `/v1/fill/w_98,…`, Shopify `_100x.jpg` / `?width=`, Squarespace `?format=100w`.
 */
export function fullSizeImageUrl(url) {
  const u = String(url || '');
  const wix = u.match(/^(https?:\/\/static\.wixstatic\.com\/media\/([^/?#]+))(?:\/v1\/[^?#]*)?(?:[?#].*)?$/i);
  if (wix) return `${wix[1]}/v1/fit/w_2000,h_2000,al_c,q_90/${wix[2]}`;
  if (/(?:cdn\.shopify\.com|\/cdn\/shop\/)/i.test(u)) {
    return u.replace(/_(?:\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande)(?:_crop_[a-z]+)?(?:@\dx)?(\.[a-z0-9]+)(?=$|[?#])/i, '$1')
      .replace(/([?&])(?:width|height|crop)=[^&#]*&?/gi, '$1').replace(/[?&]+(?=$|#)/, '');
  }
  if (/squarespace-cdn\.com/i.test(u)) return u.replace(/([?&]format=)\d+w\b/i, '$12500w');
  return u;
}

/**
 * The real image in an <img> tag. Lazy-loading themes put an empty `data:` placeholder in `src` and the real file in
 * `data-src`, so lazy attributes win, the largest srcset entry is used, and a `data:` value is never the answer.
 * keepSize: the address exactly as written (skip fullSizeImageUrl), for pages read from an archive that only holds
 * the sizes it captured.
 */
export function imgTagSrc(tag, { keepSize = false } = {}) {
  const t = String(tag || '');
  const attr = (n) => { const m = t.match(new RegExp('\\s' + n + '\\s*=\\s*["\']([^"\']+)["\']', 'i')); return m ? m[1].trim() : ''; };
  const largest = (v) => { let best = '', bw = -1; for (const part of String(v || '').split(',')) { const [u, d] = part.trim().split(/\s+/); const w = parseFloat(d) || 0; if (u && w >= bw) { best = u; bw = w; } } return best; };
  for (const c of [attr('data-src'), attr('data-lazy-src'), attr('data-original'), attr('data-lazy'), largest(attr('data-srcset')), attr('src'), largest(attr('srcset'))]) {
    if (c && !/^data:/i.test(c)) return keepSize ? c : fullSizeImageUrl(c);
  }
  return '';
}

/** Bytes that are a picture: the content type to serve, sniffed from the bytes (never the upstream header), or ''. */
export function imageBytesType(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(0);
  if (b.length < 4) return '';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b[0] === 0 && b[1] === 0 && (b[2] === 1 || b[2] === 2) && b[3] === 0) return 'image/x-icon';
  const head = Buffer.from(b.subarray(0, 512)).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return '';
}
