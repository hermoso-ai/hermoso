
/** Normalised product:
 * @typedef {object} Product
 * @property {string} id         stable id (p_…): the page path when there is one, else the title
 * @property {string} title
 * @property {string} url
 * @property {string} price      decimal string, two places ('' when unknown)
 * @property {string} currency   ISO 4217
 * @property {string} description
 * @property {string[]} images
 * @property {string[]} sellingPoints  lines the source itself states, never invented
 * @property {string} audience
 * @property {string} source     shopify | woocommerce | merchant | meta | site | link | brand | manual
 * @property {number} fetchedAt  when it was last read from the live source (0 = never)
 * @property {number} addedAt
 * @property {string[]} edited   fields the user typed, which a live read never overwrites
 * @property {string} [platformId]  the id on its platform (Shopify gid number, WooCommerce id, offer id, retailer id)
 */
export const PRODUCT_SOURCES = Object.freeze(['shopify', 'woocommerce', 'merchant', 'meta', 'site', 'link', 'brand', 'manual']);
export const PRODUCTS_MAX = 200;
export const IMAGES_MAX = 8;
export const POINTS_MAX = 6;
export const PRICE_FRESH_MS = 60 * 60 * 1000;
export const PRODUCT_STALE_MS = 24 * 60 * 60 * 1000;

const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

const decodeEntities = (s) => String(s || '')
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;|&#x27;/gi, "'")
  .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(+d); } catch { return ''; } });
export const stripHtml = (html) => clip(decodeEntities(String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|li|div|h\d)>/gi, '. ').replace(/<[^>]+>/g, ' ')).replace(/\s*\.\s*\./g, '.').replace(/^[\s.]+/, ''), 4000);

export function productId(rec) {
  const r = rec || {};
  let basis = '';
  if (isHttp(r.url)) { try { const u = new URL(r.url); basis = (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '')).toLowerCase(); } catch {} }
  if (!basis) basis = 't:' + clip(r.title, 160).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  let h = 5381;
  for (let i = 0; i < basis.length; i++) h = ((h << 5) + h + basis.charCodeAt(i)) >>> 0;
  return 'p_' + h.toString(36);
}

export function normalizePrice(v) {
  if (v == null || v === '') return '';
  const s = String(typeof v === 'object' ? (v.amount ?? v.price ?? v.min ?? '') : v).replace(/[^0-9.,]/g, '');
  if (!s) return '';
  let n;
  if (/,\d{2}$/.test(s) && s.indexOf('.') < s.lastIndexOf(',')) n = Number(s.replace(/\./g, '').replace(',', '.'));
  else n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n.toFixed(2) : '';
}
const CUR_SYMBOL = { USD: '$', CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹', BRL: 'R$', MXN: 'MX$', CHF: 'CHF ', SEK: 'SEK ', NOK: 'NOK ', DKK: 'DKK ' };
export function formatPrice(p) {
  const price = p && p.price; if (!price) return '';
  const cur = String((p && p.currency) || '').toUpperCase();
  const sym = CUR_SYMBOL[cur];
  const n = cur === 'JPY' ? String(Math.round(+price)) : String(price).replace(/\.00$/, '');
  return sym ? `${sym}${n}` : (cur ? `${n} ${cur}` : n);
}

export function sellingPointsFrom(html, description = '') {
  const out = [];
  for (const m of String(html || '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
    const t = clip(decodeEntities(m[1].replace(/<[^>]+>/g, ' ')), 120);
    if (t.length >= 6 && t.length <= 110 && !/^(home|shop|cart|menu|search|account|log ?in|sign ?in|faq|contact)$/i.test(t)) out.push(t.replace(/[.;]+$/, ''));
    if (out.length >= POINTS_MAX) break;
  }
  if (!out.length && description) {
    for (const s of String(description).split(/(?<=[.!?])\s+/)) { const t = clip(s, 120).replace(/[.;]+$/, ''); if (t.length >= 12 && t.length <= 110) out.push(t); if (out.length >= 3) break; }
  }
  return [...new Set(out)].slice(0, POINTS_MAX);
}

export function normalizeProduct(raw, now = Date.now()) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const images = [...new Set((Array.isArray(r.images) ? r.images : [r.image]).filter(isHttp).map(String))].slice(0, IMAGES_MAX);
  const rec = {
    id: '',
    title: clip(r.title || r.name, 160),
    url: isHttp(r.url) ? String(r.url).slice(0, 600) : '',
    price: normalizePrice(r.price),
    currency: clip(r.currency, 3).toUpperCase(),
    description: clip(r.description, 1200),
    images,
    sellingPoints: (Array.isArray(r.sellingPoints) ? r.sellingPoints : []).map((x) => clip(x, 120)).filter(Boolean).slice(0, POINTS_MAX),
    audience: clip(r.audience, 300),
    source: PRODUCT_SOURCES.includes(r.source) ? r.source : 'link',
    fetchedAt: Number.isFinite(+r.fetchedAt) && +r.fetchedAt > 0 ? +r.fetchedAt : 0,
    addedAt: Number.isFinite(+r.addedAt) && +r.addedAt > 0 ? +r.addedAt : now,
    edited: (Array.isArray(r.edited) ? r.edited : []).filter((k) => ['title', 'sellingPoints', 'audience', 'description'].includes(k)),
    ...(r.lastError ? { lastError: clip(r.lastError, 200), lastTriedAt: +r.lastTriedAt || now } : {}),
    ...(r.shopifyId ? { shopifyId: String(r.shopifyId).slice(0, 80) } : {}),
    ...(r.platformId ? { platformId: String(r.platformId).slice(0, 120) } : r.shopifyId ? { platformId: String(r.shopifyId).slice(0, 120) } : {}),
  };
  rec.id = r.id && /^p_[a-z0-9]+$/.test(String(r.id)) ? String(r.id) : productId(rec);
  return rec;
}

function ldNodes(html) {
  const nodes = [];
  const walk = (x) => { if (!x) return; if (Array.isArray(x)) x.forEach(walk); else if (typeof x === 'object') { nodes.push(x); if (x['@graph']) walk(x['@graph']); if (x.mainEntity) walk(x.mainEntity); } };
  for (const m of String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1].trim())); } catch {} }
  return nodes;
}
const metaContent = (html, prop) => {
  const p = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const a = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${p}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
  const b = a || new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${p}["']`, 'i').exec(html);
  return b ? decodeEntities(b[1]) : '';
};
const absUrl = (u, base) => { if (!String(u || '').trim()) return ''; try { const x = new URL(String(u).trim(), base); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };

export function productFromHtml(html, pageUrl) {
  const h = String(html || '');
  const node = ldNodes(h).find((n) => { const t = n['@type']; return t && /(^|\s)(product|productgroup)(\s|$)/i.test(Array.isArray(t) ? t.join(' ') : String(t)); });
  let title = '', images = [], price = '', currency = '', description = '', url = '';
  if (node) {
    title = node.name || '';
    const imgs = Array.isArray(node.image) ? node.image : (node.image ? [node.image] : []);
    images = imgs.map((im) => absUrl(typeof im === 'string' ? im : (im && (im.url || im.contentUrl)) || '', pageUrl)).filter(Boolean);
    const offersRaw = node.offers || (Array.isArray(node.hasVariant) ? node.hasVariant.map((v) => v && v.offers).filter(Boolean) : null);
    const offers = (Array.isArray(offersRaw) ? offersRaw : [offersRaw]).flatMap((o) => (o && Array.isArray(o.offers) ? o.offers : [o])).filter(Boolean);
    const o = offers.find((x) => x.price != null || x.lowPrice != null || (x.priceSpecification && x.priceSpecification.price != null)) || offers[0];
    if (o) { price = o.price ?? o.lowPrice ?? (o.priceSpecification && o.priceSpecification.price) ?? ''; currency = o.priceCurrency || (o.priceSpecification && o.priceSpecification.priceCurrency) || ''; }
    description = node.description || '';
    url = absUrl(node.url || '', pageUrl);
  }
  const ogType = metaContent(h, 'og:type');
  const ogOnly = !title;
  if (!title && (/^product(\.item)?$/i.test(ogType.trim()) || metaContent(h, 'product:price:amount') || metaContent(h, 'og:price:amount'))) title = metaContent(h, 'og:title');
  if (!title) return null;
  if (!price) { price = metaContent(h, 'product:price:amount') || metaContent(h, 'og:price:amount'); currency = currency || metaContent(h, 'product:price:currency') || metaContent(h, 'og:price:currency'); }
  if (!images.length) { const og = absUrl(metaContent(h, 'og:image:secure_url') || metaContent(h, 'og:image'), pageUrl); if (og) images = [og]; }
  if (!description) description = metaContent(h, 'og:description') || metaContent(h, 'description');
  const desc = stripHtml(description);
  if (ogOnly && !images.length && !normalizePrice(price)) return null;
  return normalizeProduct({ title: decodeEntities(title), url: url || pageUrl, images, price, currency, description: desc, sellingPoints: sellingPointsFrom(node && /<li/i.test(String(node.description || '')) ? node.description : '', desc), source: 'link' });
}

export function productFromShopify(p, base) {
  if (!p || typeof p !== 'object') return null;
  const images = (Array.isArray(p.images) ? p.images : []).map((im) => (im && (im.src || im.url)) || '').filter(isHttp);
  const v = Array.isArray(p.variants) ? (p.variants.find((x) => x && x.available !== false) || p.variants[0]) : null;
  const url = p.handle && base ? absUrl(`/products/${p.handle}`, base) : '';
  const desc = stripHtml(p.body_html || p.description || '');
  return normalizeProduct({ title: p.title, url, images, price: v ? v.price : '', currency: '', description: desc, sellingPoints: sellingPointsFrom(p.body_html || '', desc), source: 'shopify', shopifyId: p.id });
}
export function productFromShopifyAdmin(p) {
  if (!p || typeof p !== 'object') return null;
  return normalizeProduct({ title: p.title, url: p.url || '', images: [p.featuredImage, ...(Array.isArray(p.images) ? p.images : [])].filter(Boolean), price: p.price ? p.price.min : '', currency: p.price ? p.price.currency : '', description: p.description || '', sellingPoints: sellingPointsFrom('', p.description || ''), source: 'shopify', shopifyId: p.id });
}

export function shopifyJsonUrl(pageUrl) {
  try { const u = new URL(pageUrl); if (!/\/products\/[^/]+\/?$/.test(u.pathname)) return ''; u.pathname = u.pathname.replace(/\/$/, '') + '.json'; u.search = ''; u.hash = ''; return u.href; } catch { return ''; }
}

export const STOREFRONT_API_VERSION = '2026-07';
export function shopifyHandleOf(pageUrl) {
  try {
    const u = new URL(pageUrl);
    const m = /\/products\/([^/]+?)(?:\.(?:json|js))?\/?$/.exec(u.pathname);
    if (!m) return null;
    let handle = m[1]; try { handle = decodeURIComponent(handle); } catch {}
    return /^[\p{L}\p{N}_.-]{1,255}$/u.test(handle) ? { origin: u.origin, handle } : null;
  } catch { return null; }
}
export function storefrontEndpoint(origin) { return `${origin}/api/${STOREFRONT_API_VERSION}/graphql.json`; }
export function storefrontQuery(handle) {
  return JSON.stringify({
    query: 'query StorefrontProduct($h: String!) { product(handle: $h) { id title handle description descriptionHtml onlineStoreUrl featuredImage { url } images(first: 8) { nodes { url } } priceRange { minVariantPrice { amount currencyCode } } } }',
    variables: { h: String(handle || '') },
  });
}
export function productFromStorefront(body, base) {
  const p = body && body.data && body.data.product;
  if (!p || typeof p !== 'object' || !p.title) return null;
  const images = [p.featuredImage && p.featuredImage.url, ...((p.images && Array.isArray(p.images.nodes)) ? p.images.nodes.map((n) => n && n.url) : [])].filter(isHttp);
  const min = p.priceRange && p.priceRange.minVariantPrice;
  const desc = stripHtml(p.descriptionHtml || p.description || '');
  const url = isHttp(p.onlineStoreUrl) ? p.onlineStoreUrl : (p.handle && base ? absUrl(`/products/${p.handle}`, base) : '');
  const sid = (/(\d+)$/.exec(String(p.id || '')) || [])[1] || '';
  return normalizeProduct({ title: p.title, url, images, price: min ? min.amount : '', currency: min ? min.currencyCode : '', description: desc, sellingPoints: sellingPointsFrom(p.descriptionHtml || '', desc), source: 'shopify', ...(sid ? { shopifyId: sid } : {}) });
}
export function productFromShopifyJs(p, base) {
  if (!p || typeof p !== 'object' || !p.title) return null;
  const abs = (u) => { const s = String((u && typeof u === 'object' ? (u.src || u.url) : u) || ''); return absUrl(s.startsWith('//') ? 'https:' + s : s, base); };
  const images = (Array.isArray(p.images) ? p.images : []).map(abs).filter(Boolean);
  const v = Array.isArray(p.variants) ? (p.variants.find((x) => x && x.available !== false) || p.variants[0]) : null;
  const cents = v && v.price != null ? v.price : p.price;
  const price = Number.isFinite(+cents) && +cents > 0 ? (+cents / 100).toFixed(2) : '';
  const desc = stripHtml(p.description || '');
  const url = p.handle && base ? absUrl(`/products/${p.handle}`, base) : '';
  return normalizeProduct({ title: p.title, url, images, price, currency: '', description: desc, sellingPoints: sellingPointsFrom(p.description || '', desc), source: 'shopify', shopifyId: p.id });
}

export function mergeLive(cached, live, now = Date.now()) {
  const c = normalizeProduct(cached || {}, now);
  const l = normalizeProduct(live || {}, now);
  const edited = new Set(c.edited);
  const next = { ...c };
  const changed = [];
  const take = (k, v) => { if (edited.has(k)) return; const a = JSON.stringify(c[k]); const b = JSON.stringify(v); if (a !== b) { changed.push(k); next[k] = v; } };
  if (l.title) take('title', l.title);
  take('price', l.price);
  if (l.price) take('currency', l.currency || c.currency);
  else if (c.currency && !l.price) next.currency = c.currency;
  if (l.description) take('description', l.description);
  if (l.images.length) take('images', l.images);
  if (l.sellingPoints.length) take('sellingPoints', l.sellingPoints);
  if (l.url && !c.url) next.url = l.url;
  if (l.shopifyId) next.shopifyId = l.shopifyId;
  next.fetchedAt = now;
  delete next.lastError; delete next.lastTriedAt;
  if (!next.id) next.id = productId(next);
  return { product: next, changed };
}

export function markFetchFailed(cached, err, now = Date.now()) {
  const c = normalizeProduct(cached || {}, now);
  return { ...c, lastError: clip(err || 'the product page could not be read', 200), lastTriedAt: now };
}

export const productAgeMs = (p, now = Date.now()) => (p && p.fetchedAt ? Math.max(0, now - p.fetchedAt) : Infinity);
export const needsRefresh = (p, now = Date.now(), within = PRICE_FRESH_MS) => !!(p && p.url) && productAgeMs(p, now) > within;
export function priceIsCurrent(p, now = Date.now(), within = PRICE_FRESH_MS) {
  if (!p || !p.price || !p.fetchedAt) return false;
  if (p.lastError && (+p.lastTriedAt || 0) >= p.fetchedAt) return false;
  return productAgeMs(p, now) <= within;
}

export function checkedLabel(p, now = Date.now()) {
  if (!p || !p.fetchedAt) return p && p.url ? 'not checked yet' : 'no product page';
  const s = Math.round(productAgeMs(p, now) / 1000);
  const ago = s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
  return `checked ${ago}`;
}

export function readCatalogRow(raw) {
  let v = raw; if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = null; } }
  const list = Array.isArray(v && v.products) ? v.products : [];
  const seen = new Set(); const out = [];
  for (const p of list) { const n = normalizeProduct(p, +p?.addedAt || Date.now()); if (!n.title && !n.images.length) continue; if (seen.has(n.id)) continue; seen.add(n.id); out.push(n); }
  return { products: out.slice(0, PRODUCTS_MAX), seededAt: +(v && v.seededAt) || 0, syncedAt: +(v && v.syncedAt) || 0 };
}

export function upsertProducts(list, incoming, now = Date.now()) {
  const byId = new Map((Array.isArray(list) ? list : []).map((p) => [p.id, p]));
  const changes = [];
  for (const raw of Array.isArray(incoming) ? incoming : [incoming]) {
    if (!raw) continue;
    const n = normalizeProduct(raw, now);
    if (!n.title && !n.images.length) continue;
    const prev = byId.get(n.id) || [...byId.values()].find((p) => p.title && n.title && p.title.toLowerCase() === n.title.toLowerCase() && (!p.url || !n.url || p.url === n.url));
    if (prev) {
      const fresh = n.fetchedAt ? mergeLive(prev, n, n.fetchedAt) : { product: { ...prev, images: prev.images.length ? prev.images : n.images }, changed: [] };
      byId.set(prev.id, { ...fresh.product, id: prev.id });
      if (fresh.changed.length) changes.push({ id: prev.id, changed: fresh.changed });
    } else byId.set(n.id, n);
  }
  return { products: [...byId.values()].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, PRODUCTS_MAX), changes };
}

export function seedFromCatalogRows(rows, now = Date.now()) {
  return (Array.isArray(rows) ? rows : []).filter((r) => r && (r.title || r.image)).map((r, i) => normalizeProduct({ title: r.title, images: r.image ? [r.image] : [], source: 'brand', addedAt: now - i }, now));
}

/** A plain-text brief of one product for a copywriter (human or model): the price appears ONLY when it is current. */
export function plannerProductLines(p, now = Date.now()) {
  if (!p) return '';
  const lines = [`Product: ${p.title || 'the product'}`];
  if (priceIsCurrent(p, now)) lines.push(`Price: ${formatPrice(p)} (read from the live product page ${checkedLabel(p, now).replace(/^checked /, '')}; if an ad shows a price it prints exactly this, never a discount or a different number)`);
  else lines.push('Price: none confirmed right now, so no ad prints a price or a discount.');
  if (p.description) lines.push(`What the product page says: ${p.description.slice(0, 600)}`);
  if (p.sellingPoints.length) lines.push(`Its own selling points: ${p.sellingPoints.join('; ')}`);
  if (p.audience) lines.push(`Who it is for: ${p.audience}`);
  return lines.join('\n');
}

export function publicProduct(p, now = Date.now()) {
  return { ...p, priceLabel: formatPrice(p), checked: checkedLabel(p, now), stale: !!p.url && productAgeMs(p, now) > PRODUCT_STALE_MS, priceCurrent: priceIsCurrent(p, now) };
}

export function findProduct(list, ref) {
  const want = String(ref || '').trim(); if (!want) return null;
  const arr = Array.isArray(list) ? list : [];
  const byId = arr.find((p) => p.id === want); if (byId) return byId;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const q = norm(want);
  const exact = arr.find((p) => norm(p.title) === q); if (exact) return exact;
  const qt = q.split(' ').filter((w) => w.length > 1 && !/^(the|and|for|with|of|a|an)$/.test(w));
  let best = null, bestS = 0, tie = false;
  for (const p of arr) {
    const tt = norm(p.title).split(' ');
    const hit = qt.filter((w) => tt.includes(w)).length;
    if (hit < Math.min(2, qt.length)) continue;
    const s = hit * 10 - tt.filter((w) => !qt.includes(w)).length * 2;
    if (s > bestS) { best = p; bestS = s; tie = false; } else if (s === bestS) tie = true;
  }
  return tie ? null : best;
}

const gidNum = (v) => (/(\d+)\s*$/.exec(String(v || '')) || [])[1] || '';

/** Admin GraphQL selection productFromShopifyGraphql reads. */
export const SHOPIFY_PRODUCT_FIELDS = 'id title handle description descriptionHtml onlineStoreUrl featuredMedia { ... on MediaImage { image { url } } } media(first: 8) { nodes { ... on MediaImage { image { url } } } } priceRangeV2 { minVariantPrice { amount currencyCode } }';
/** A Shopify Admin GraphQL Product node → Product. */
export function productFromShopifyGraphql(p, { now = Date.now(), base = '' } = {}) {
  if (!p || typeof p !== 'object' || !p.title) return null;
  const images = [p.featuredMedia?.image?.url, ...(p.media?.nodes || []).map((n) => n?.image?.url), p.featuredImage?.url].filter(isHttp);
  const min = p.priceRangeV2?.minVariantPrice || p.priceRange?.minVariantPrice;
  const desc = stripHtml(p.descriptionHtml || p.description || '');
  const url = isHttp(p.onlineStoreUrl) ? p.onlineStoreUrl : (p.handle && base ? absUrl(`/products/${p.handle}`, base) : '');
  return normalizeProduct({ title: p.title, url, images: [...new Set(images)], price: min ? min.amount : '', currency: min ? min.currencyCode : '', description: desc, sellingPoints: sellingPointsFrom(p.descriptionHtml || '', desc), source: 'shopify', shopifyId: gidNum(p.id), fetchedAt: now }, now);
}
/** A WooCommerce REST v3 product → Product. The REST product carries no currency: pass the store's. */
export function productFromWooCommerce(p, { currency = '', now = Date.now() } = {}) {
  if (!p || typeof p !== 'object' || !p.name) return null;
  const images = (Array.isArray(p.images) ? p.images : []).map((i) => i?.src).filter(isHttp);
  const html = p.description || p.short_description || '';
  const desc = stripHtml(html);
  return normalizeProduct({ title: decodeEntities(p.name), url: p.permalink || '', images, price: p.price || p.sale_price || p.regular_price || '', currency, description: desc, sellingPoints: sellingPointsFrom(html, desc), source: 'woocommerce', platformId: p.id, fetchedAt: now }, now);
}
/** A Merchant API processed product (raw, with productAttributes) → Product. */
export function productFromMerchant(p, { now = Date.now() } = {}) {
  const a = p?.productAttributes || p?.attributes || null;
  if (!a || !a.title) return null;
  const price = a.salePrice?.amountMicros ? a.salePrice : a.price;
  return normalizeProduct({ title: a.title, url: a.link || '', images: [a.imageLink, ...(a.additionalImageLinks || [])].filter(isHttp), price: price?.amountMicros ? (Number(price.amountMicros) / 1e6).toFixed(2) : '', currency: price?.currencyCode || '', description: stripHtml(a.description || ''), sellingPoints: Array.isArray(a.productHighlights) ? a.productHighlights.slice(0, POINTS_MAX) : [], source: 'merchant', platformId: p.offerId || '', fetchedAt: now }, now);
}
/** A Meta catalog item (Graph product node, or an items_batch `data` map) → Product. Meta prices read "12.99 USD" or "$12.99". */
export function productFromMetaItem(p, { now = Date.now() } = {}) {
  if (!p || typeof p !== 'object') return null;
  const title = p.name || p.title;
  if (!title) return null;
  const rawPrice = String(p.sale_price || p.price || '');
  const cur = (/\b([A-Z]{3})\b/.exec(rawPrice) || [])[1] || String(p.currency || '').toUpperCase();
  const images = [p.image_url || p.image_link, ...(Array.isArray(p.additional_image_link) ? p.additional_image_link : [])].filter(isHttp);
  return normalizeProduct({ title, url: p.url || p.link || '', images, price: rawPrice, currency: cur, description: stripHtml(p.description || ''), source: 'meta', platformId: p.retailer_id || p.id || '', fetchedAt: now }, now);
}
/** Any supported platform record → Product. `platform`: shopify | woocommerce | merchant | meta | html. */
export function normalizeFrom(platform, record, opts = {}) {
  switch (String(platform || '').toLowerCase()) {
    case 'shopify': return record?.variants && !record?.priceRangeV2 && !record?.priceRange ? productFromShopify(record, opts.base) : productFromShopifyGraphql(record, opts);
    case 'woocommerce': case 'woo': return productFromWooCommerce(record, opts);
    case 'merchant': case 'google': return productFromMerchant(record, opts);
    case 'meta': case 'facebook': return productFromMetaItem(record, opts);
    case 'html': case 'page': return productFromHtml(record, opts.url || '');
    default: throw Object.assign(new Error(`Unknown platform "${platform}": use shopify, woocommerce, merchant, meta or html.`), { status: 400 });
  }
}
