import { createHash } from 'node:crypto';

export const ATTRIB_LINKS_MAX = 5000;
export const ATTRIB_EMAIL_WINDOW_DEFAULT_DAYS = 30;
export const ATTRIB_EMAIL_WINDOW_MAX_DAYS = 90;
/** The utm_campaign a tagged link carries when the caller names none. */
export const ATTRIB_DEFAULT_CAMPAIGN = 'hermoso';
export const ATTRIB_GROUPS = Object.freeze(['channel', 'campaign', 'item', 'method']);
export const ATTRIB_METHODS = Object.freeze(['utm', 'reference', 'code', 'ad_utm', 'tag', 'email', 'referrer']);
const CONFIDENCE = { utm: 'high', reference: 'high', code: 'high', ad_utm: 'medium', tag: 'medium', email: 'medium', referrer: 'low' };
const LED_TO = new Set(['utm', 'reference', 'code', 'ad_utm', 'tag']);
const DAY = 86400_000;
const str = (v) => (v == null ? '' : String(v));

/** Channel names → the utm_source a tagged link carries. */
export const ATTRIB_SOURCES = Object.freeze({
  facebook: 'facebook', instagram: 'instagram', threads: 'threads', x: 'x', x_article: 'x', linkedin: 'linkedin', linkedin_page: 'linkedin',
  pinterest: 'pinterest', bluesky: 'bluesky', telegram: 'telegram', google_business: 'google_business', youtube: 'youtube',
  discord: 'discord', slack: 'slack', whop: 'whop', tiktok: 'tiktok', email: 'email',
});
/** A link people cannot tap. Said once in the reply, nothing tagged. */
export const ATTRIB_NOT_CLICKABLE = Object.freeze({
  instagram: 'A link in an Instagram caption is not a link people can tap, so nothing is tagged there (use the bio link instead).',
  tiktok: 'A link in a TikTok caption is not a link people can tap, so nothing is tagged there (use the bio link instead).',
});
/** The brand's own site: a UTM on an internal link starts a new visit and hides where the visitor really came from. */
export const ATTRIB_OWN_SITE_CHANNELS = Object.freeze(new Set(['wordpress', 'webflow', 'wix', 'shopify_blog']));
/** Social platforms a referrer or Shopify source can name. host fragment → channel. */
const SOCIAL_HOSTS = [[/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$|^l\.facebook\.com$/, 'facebook'], [/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)(x|twitter)\.com$|^t\.co$/, 'x'], [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'linkedin'], [/(^|\.)pinterest\.[a-z.]+$|^pin\.it$/, 'pinterest'], [/(^|\.)bsky\.app$/, 'bluesky'],
  [/(^|\.)t\.me$|(^|\.)telegram\.(org|me)$/, 'telegram'], [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube'], [/(^|\.)tiktok\.com$/, 'tiktok'], [/(^|\.)reddit\.com$/, 'reddit'], [/(^|\.)discord(app)?\.com$/, 'discord']];
const SOCIAL_SOURCE_WORDS = { facebook: 'facebook', instagram: 'instagram', threads: 'threads', twitter: 'x', x: 'x', linkedin: 'linkedin', pinterest: 'pinterest', youtube: 'youtube', tiktok: 'tiktok', bluesky: 'bluesky', reddit: 'reddit' };
/** The utm_source values ad tracking templates write, and the mediums that mean "paid". */
export const ATTRIB_AD_SOURCES = Object.freeze({ meta: 'Meta ads', facebook: 'Meta ads', google: 'Google Ads', bing: 'Microsoft Ads', microsoft: 'Microsoft Ads', tiktok: 'TikTok ads', pinterest: 'Pinterest ads', snapchat: 'Snapchat ads', reddit: 'Reddit ads', linkedin: 'LinkedIn ads', x: 'X ads', twitter: 'X ads', chatgpt: 'ChatGPT ads', openai: 'ChatGPT ads' });
const PAID_MEDIUMS = new Set(['paid', 'cpc', 'ppc', 'display', 'paid_social', 'paidsocial', 'paid-social', 'cpm', 'shopping']);
const SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|ow\.ly|buff\.ly|goo\.gl|rebrand\.ly|lnkd\.in|is\.gd|cutt\.ly|shorturl\.at|tiny\.cc|rb\.gy|pin\.it|linktr\.ee|beacons\.ai)$/i;
const STRIPE_CHECKOUT_HOSTS = /^(buy|checkout)\.stripe\.com$/i;
export function attribChannel(channel, target = '') {
  const c = str(channel).toLowerCase(), t = str(target).toLowerCase();
  if (c === 'meta') return ['instagram', 'threads'].includes(t) ? t : 'facebook';
  return c;
}
export function mediumFor(channel) { const c = str(channel).toLowerCase(); return /^(email|newsletter)$|mail/.test(c) ? 'email' : c === 'google_business' ? 'organic' : 'social'; }

const KIND_LETTER = { post: 'p', email: 'e', link: 'l', ad: 'a' };
const LETTER_KIND = { p: 'post', e: 'email', l: 'link', a: 'ad' };
/** A deterministic short token from the publish inputs: the same post asked for twice gets the same id. */
export function trackToken(parts) {
  const h = createHash('sha256').update(JSON.stringify(parts ?? null)).digest('hex');
  return BigInt(`0x${h.slice(0, 15)}`).toString(36).padStart(10, '0').slice(-10);
}
export const trackContent = (kind, token) => `hm-${KIND_LETTER[kind] || 'l'}${str(token).toLowerCase()}`;
const CONTENT_RE = /^hm-([pela])([0-9a-z]{6,16})$/i;
/** A tracking id out of a utm_content (or a client_reference_id). null when it is not one. */
export function parseTrackContent(v) {
  const m = CONTENT_RE.exec(str(v).trim());
  return m ? { content: `hm-${m[1].toLowerCase()}${m[2].toLowerCase()}`, kind: LETTER_KIND[m[1].toLowerCase()] } : null;
}
const slug = (v, max = 60) => str(v).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
/** The utm set for one tagged item, in the order it is written onto the link. */
export function trackingUtm({ channel, kind = 'post', token, campaign = '', medium = '' } = {}) {
  const ch = str(channel).toLowerCase();
  return {
    utm_source: ATTRIB_SOURCES[ch] || slug(ch) || 'hermoso',
    utm_medium: slug(medium) || mediumFor(ch),
    utm_campaign: slug(campaign) || ATTRIB_DEFAULT_CAMPAIGN,
    utm_content: trackContent(kind, token),
  };
}

export const normHost = (h) => str(h).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:?#].*$/, '').replace(/^www\./, '');
/** The brand's own hosts, cleaned and de-duplicated. A bare domain covers its subdomains. */
export function brandHosts(...lists) {
  const out = new Set();
  for (const l of lists) for (const h of [].concat(l || [])) { const n = normHost(h); if (n && /\./.test(n) && !/\s/.test(n)) out.add(n); }
  return [...out];
}
const hostIsBrand = (host, hosts) => { const h = normHost(host); return hosts.some((b) => h === b || h.endsWith(`.${b}`)); };

/** One URL → { url, tagged, reason }. Reasons: not_http, not_brand_site, has_utm, short_link, bad_url. */
export function tagUrl(url, utm, { hosts = [] } = {}) {
  let u; try { u = new URL(str(url)); } catch { return { url, tagged: false, reason: 'bad_url' }; }
  if (!/^https?:$/.test(u.protocol)) return { url, tagged: false, reason: 'not_http' };
  const stripe = STRIPE_CHECKOUT_HOSTS.test(u.hostname);
  if (SHORTENERS.test(normHost(u.hostname))) return { url, tagged: false, reason: 'short_link' };
  if (!stripe && !hostIsBrand(u.hostname, hosts)) return { url, tagged: false, reason: 'not_brand_site' };
  if ([...u.searchParams.keys()].some((k) => /^utm_/i.test(k))) return { url, tagged: false, reason: 'has_utm' };
  for (const [k, v] of Object.entries(utm || {})) u.searchParams.set(k, v);
  if (stripe && !u.searchParams.has('client_reference_id') && utm?.utm_content) u.searchParams.set('client_reference_id', utm.utm_content);
  return { url: u.toString(), tagged: true };
}
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`)\]]+/g;
/** Every URL in a piece of text → { text, tagged:[{from,to}], kept:[{url,reason}] }. Text with nothing to tag is returned as is. */
export function tagText(text, utm, opts = {}) {
  const s = str(text); const tagged = [], kept = [];
  const out = s.replace(URL_IN_TEXT, (raw) => {
    const m = /[.,;:!?]+$/.exec(raw); const tail = m ? m[0] : ''; const url = tail ? raw.slice(0, -tail.length) : raw;
    const r = tagUrl(url, utm, opts);
    if (r.tagged) { tagged.push({ from: url, to: r.url }); return r.url + tail; }
    if (r.reason !== 'not_brand_site') kept.push({ url, reason: r.reason });
    return raw;
  });
  return { text: tagged.length ? out : s, tagged, kept };
}
/** Merge rows into { links } by utm_content, newest kept, capped. A row's first createdAt survives a re-tag. */
export function upsertTrackedLinks(store, rows = [], now = Date.now()) {
  const links = { ...(store?.links && typeof store.links === 'object' ? store.links : {}) };
  for (const r of rows) {
    if (!r?.content || !parseTrackContent(r.content)) continue;
    const prev = links[r.content] || {};
    const merged = { ...prev, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== '')), createdAt: prev.createdAt || r.createdAt || now, updatedAt: now };
    if (prev.urls || r.urls) merged.urls = [...new Set([...(prev.urls || []), ...(r.urls || [])])].slice(0, 10);
    links[r.content] = merged;
  }
  const keys = Object.keys(links);
  if (keys.length > ATTRIB_LINKS_MAX) for (const k of keys.sort((a, b) => (links[a].updatedAt || 0) - (links[b].updatedAt || 0)).slice(0, keys.length - ATTRIB_LINKS_MAX)) delete links[k];
  return { links };
}
const label = (s, n = 90) => { const t = str(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
/** The row recorded for one tagged item. */
export function trackedLinkRow({ content, kind, channel, campaign, urls = [], text = '', creationId, hook, ideaId, seqId, step, via, postId, postUrl, at } = {}) {
  return { content, kind, channel, campaign: campaign || ATTRIB_DEFAULT_CAMPAIGN, urls: urls.slice(0, 10), label: label(text), creationId, hook, ideaId, seqId, step, via, postId, postUrl, createdAt: at };
}

const ms = (v) => { const t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(str(v)); return Number.isFinite(t) ? t : null; };
const lc = (v) => str(v).trim().toLowerCase();
const paramsOf = (url) => { try { const u = new URL(str(url)); return Object.fromEntries([...u.searchParams.entries()].map(([k, v]) => [k.toLowerCase(), v])); } catch { return {}; } };
const utmFromUrl = (url) => { const p = paramsOf(url); return p.utm_source || p.utm_content || p.utm_campaign ? { source: p.utm_source || '', medium: p.utm_medium || '', campaign: p.utm_campaign || '', content: p.utm_content || '', term: p.utm_term || '' } : null; };
const hostOf = (url) => { try { return normHost(new URL(str(url)).hostname); } catch { return ''; } };
/**
 * A Shopify order row (GraphQL-style: id, name, processedAt, currentTotal, buyer, attribution{lastVisit, firstVisit}, discountCodes) → a payment, or null for a test or cancelled order
 * (counted apart by the caller). Amount = the order total after returns, in the shop's currency.
 */
export function paymentFromShopifyOrder(o = {}) {
  if (!o || o.cancelled) return null;
  const a = o.attribution || null;
  const visit = (v) => (v ? { utm: v.utm ? { ...v.utm } : utmFromUrl(v.landingPage), landingPage: v.landingPage || null, referrer: v.referrerUrl || null, source: v.source || '', at: ms(v.at) } : null);
  const lv = visit(a?.lastVisit), fv = visit(a?.firstVisit);
  for (const v of [lv, fv]) if (v && (!v.utm || !(v.utm.content || v.utm.source)) && v.landingPage) v.utm = utmFromUrl(v.landingPage) || v.utm;
  return {
    source: 'shopify', id: o.id, ref: o.name || o.id, at: ms(o.processedAt || o.createdAt),
    amount: Number(o.currentTotal?.amount ?? o.total?.amount ?? 0) || 0, currency: str(o.currentTotal?.currency || o.total?.currency).toUpperCase(),
    ...(o.currentSubtotal?.amount != null ? { base: Number(o.currentSubtotal.amount) || 0 } : {}),
    email: lc(o.buyer?.email), customer: lc(o.buyer?.email) || null, test: o.test === true,
    visits: [lv, fv].filter(Boolean), journeyReady: a ? a.ready === true : null,
    codes: Array.isArray(o.discountCodes) ? o.discountCodes.slice() : [], reference: '', metadata: {},
  };
}
const stripeMajor = (amount, currency) => (/^(bif|clp|djf|gnf|jpy|kmf|krw|mga|pyg|rwf|ugx|vnd|vuv|xaf|xof|xpf)$/i.test(str(currency)) ? Number(amount || 0) : Number(amount || 0) / 100);
/**
 * Stripe → payments. Charges are the payments (a refund is subtracted where Stripe carries it on the charge); a completed
 * Checkout Session adds what Stripe kept about the purchase (client_reference_id, metadata, promotion codes, the email) to
 * the charge it made, joined by payment_intent or by invoice. A paid session with no charge in the window still counts once.
 */
export function paymentsFromStripe(charges = [], sessions = []) {
  const byPi = new Map(), byInv = new Map();
  for (const s of sessions) {
    if (!(s && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required'))) continue;
    const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id;
    const inv = typeof s.invoice === 'string' ? s.invoice : s.invoice?.id;
    if (pi) byPi.set(pi, s); if (inv) byInv.set(inv, s);
  }
  const used = new Set(); const out = [];
  const promosOf = (s) => (s?.discounts || []).map((d) => (typeof d.promotion_code === 'string' ? '' : str(d.promotion_code?.code))).filter(Boolean);
  const fromSession = (s) => ({ reference: str(s?.client_reference_id), metadata: s?.metadata || {}, codes: promosOf(s), sessionEmail: lc(s?.customer_details?.email || s?.customer_email) });
  for (const c of charges) {
    if (!c || c.status !== 'succeeded' || c.paid === false) continue;
    const pi = typeof c.payment_intent === 'string' ? c.payment_intent : c.payment_intent?.id;
    const inv = typeof c.invoice === 'string' ? c.invoice : c.invoice?.id;
    const s = (pi && byPi.get(pi)) || (inv && byInv.get(inv)) || null;
    if (s) used.add(s.id);
    const fs = fromSession(s);
    const email = lc(c.billing_details?.email || c.receipt_email) || fs.sessionEmail;
    out.push({ source: 'stripe', id: c.id, ref: c.id, at: ms(c.created), amount: +(stripeMajor(c.amount, c.currency) - stripeMajor(c.amount_refunded, c.currency)).toFixed(2), currency: str(c.currency).toUpperCase(),
      email, customer: (typeof c.customer === 'string' ? c.customer : c.customer?.id) || email || null, visits: [], codes: fs.codes, reference: fs.reference, metadata: { ...(c.metadata || {}), ...fs.metadata }, ...(c.livemode === false ? { test: true } : {}) });
  }
  for (const s of sessions) {
    if (!s || used.has(s.id) || !(s.payment_status === 'paid' || s.payment_status === 'no_payment_required') || !(Number(s.amount_total) > 0)) continue;
    const pi = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id; const inv = typeof s.invoice === 'string' ? s.invoice : s.invoice?.id;
    if (pi || inv) continue;
    const fs = fromSession(s);
    out.push({ source: 'stripe', id: s.id, ref: s.id, at: ms(s.created), amount: +stripeMajor(s.amount_total, s.currency).toFixed(2), currency: str(s.currency).toUpperCase(), email: fs.sessionEmail, customer: (typeof s.customer === 'string' ? s.customer : s.customer?.id) || fs.sessionEmail || null, visits: [], codes: fs.codes, reference: fs.reference, metadata: fs.metadata });
  }
  return out;
}
/** Email touches → Map(email → [{at, kind, seqId}]) newest first. sends: the email log's send rows; replies: its reply rows. */
export function emailTouches(sends = [], replies = []) {
  const m = new Map();
  const add = (email, row) => { const e = lc(email); if (!e || e === 'redacted' || !/@/.test(e)) return; if (!m.has(e)) m.set(e, []); m.get(e).push(row); };
  for (const s of sends) { if (!s || s.placement) continue; for (const to of [].concat(s.to || [])) add(to, { at: ms(s.at), kind: 'emailed', seqId: s.seqId || null, step: s.step ?? null, content: s.trk || null }); }
  for (const r of replies) { if (r?.kind && r.kind !== 'reply') continue; add(r?.email || r?.from, { at: ms(r?.at), kind: 'replied', seqId: r?.seqId || null }); }
  for (const list of m.values()) list.sort((a, b) => (b.at || 0) - (a.at || 0));
  return m;
}

function socialOf({ referrer, source } = {}) {
  const h = hostOf(referrer);
  if (h) for (const [re, ch] of SOCIAL_HOSTS) if (re.test(h)) return ch;
  const w = lc(source).replace(/[^a-z]/g, '');
  return SOCIAL_SOURCE_WORDS[w] || null;
}
const isOurTagSource = (src) => Object.values(ATTRIB_SOURCES).includes(lc(src));
/**
 * One payment → its match: { method, confidence, ledTo, channel, campaign, item, label, why } or { method:null }.
 * ctx: { links: {content→row}, codes: Set(lowercase), touches: Map, windowMs, postedChannels: Set }
 */
export function matchPayment(p, ctx = {}) {
  const links = ctx.links || {}, codes = ctx.codes || new Set(), touches = ctx.touches || new Map();
  const windowMs = Number(ctx.windowMs) || ATTRIB_EMAIL_WINDOW_DEFAULT_DAYS * DAY;
  const posted = ctx.postedChannels || null;
  const hit = (method, o) => ({ method, confidence: o.confidence || CONFIDENCE[method], ledTo: LED_TO.has(method), channel: o.channel || '(unknown)', campaign: o.campaign || '', item: o.item || '', label: o.label || '', kind: o.kind || '', why: o.why });
  const visits = p.visits || [];
  for (const [i, v] of visits.entries()) {
    const id = parseTrackContent(v?.utm?.content);
    if (!id) continue;
    const row = links[id.content];
    return hit('utm', { confidence: row ? 'high' : 'medium', channel: row?.channel || lc(v.utm.source) || '(unknown)', campaign: row?.campaign || v.utm.campaign, item: id.content, label: row?.label || '', kind: row?.kind || id.kind,
      why: `utm_content ${id.content} on the ${i === 0 ? 'last' : 'first'} visit before the order${row ? '' : ' (a tracking id with no record on this brand)'}` });
  }
  for (const [field, ref] of [['client_reference_id', p.reference], ['metadata utm_content', p.metadata?.utm_content], ['metadata hermoso_content', p.metadata?.hermoso_content]]) {
    const id = parseTrackContent(ref);
    if (!id) continue;
    const row = links[id.content];
    return hit('reference', { confidence: row ? 'high' : 'medium', channel: row?.channel || '(unknown)', campaign: row?.campaign || '', item: id.content, label: row?.label || '', kind: row?.kind || id.kind, why: `${p.source === 'stripe' ? 'Stripe ' : ''}${field} ${id.content}${row ? '' : ' (a tracking id with no record on this brand)'}` });
  }
  for (const c of p.codes || []) if (codes.has(lc(c))) return hit('code', { channel: 'discount code', campaign: '', item: `code ${c}`, kind: 'code', why: `discount code ${c}, which you created or named` });
  for (const [i, v] of visits.entries()) {
    const u = v?.utm; if (!u) continue;
    const src = lc(u.source), med = lc(u.medium);
    if (ATTRIB_AD_SOURCES[src] && PAID_MEDIUMS.has(med)) return hit('ad_utm', { channel: ATTRIB_AD_SOURCES[src], campaign: u.campaign, item: u.content || u.campaign || '', kind: 'ad', why: `utm_source=${u.source} utm_medium=${u.medium} on the ${i === 0 ? 'last' : 'first'} visit: an ad tracking template (the same tags set by hand look identical)` });
  }
  for (const [i, v] of visits.entries()) {
    const u = v?.utm; if (!u) continue;
    if (isOurTagSource(u.source) && lc(u.campaign) === ATTRIB_DEFAULT_CAMPAIGN) return hit('tag', { channel: lc(u.source), campaign: u.campaign, item: '', why: `utm_source=${u.source} utm_campaign=${u.campaign} on the ${i === 0 ? 'last' : 'first'} visit, without a Hermoso id` });
  }
  const t = p.email ? touches.get(lc(p.email)) : null;
  if (t && p.at) {
    const before = t.find((x) => x.at && x.at <= p.at && p.at - x.at <= windowMs);
    if (before) {
      const days = Math.max(0, Math.round((p.at - before.at) / DAY));
      return hit('email', { channel: 'email', campaign: before.seqId ? `sequence ${before.seqId}` : 'one-off email', item: before.content || (before.seqId ? `sequence ${before.seqId}${before.step != null ? ` step ${Number(before.step) + 1}` : ''}` : 'one-off email'), kind: 'email',
        why: `paid ${days} day${days === 1 ? '' : 's'} after you ${before.kind === 'replied' ? 'received their reply' : 'emailed them'} (same email address; a person match, not a click)` });
    }
  }
  for (const v of visits) {
    const ch = socialOf(v || {});
    if (ch && (!posted || posted.has(ch))) return hit('referrer', { channel: ch, campaign: '', item: '', why: `the visit came from ${ch}${v?.referrer ? ` (${hostOf(v.referrer)})` : ''}, where the brand posts; no tag says which post` });
  }
  return { method: null };
}

const addMoney = (o, cur, amt) => { o[cur] = +(((o[cur] || 0) + amt).toFixed(2)); };
const RANK = { high: 3, medium: 2, low: 1 };
export function groupKeyOf(m, by) {
  if (by === 'campaign') return m.campaign || '(no campaign)';
  if (by === 'item') return m.item || `${m.channel} (no single post)`;
  if (by === 'method') return m.method;
  return m.channel;
}
/**
 * payments + their matches → the report body. Pure. Every money figure is per currency; customers are distinct buyers
 * (email, else the payment system's customer id).
 */
export function aggregateAttribution(payments = [], matches = [], { groupBy = 'channel', links = {} } = {}) {
  const by = ATTRIB_GROUPS.includes(groupBy) ? groupBy : 'channel';
  const totals = { revenue: {}, payments: 0, customers: new Set() }, att = { revenue: {}, payments: 0, customers: new Set() }, led = { revenue: {}, payments: 0 }, un = { revenue: {}, payments: 0, customers: new Set() };
  const groups = new Map(); const methods = {};
  payments.forEach((p, i) => {
    const m = matches[i] || { method: null }; const cust = p.customer || p.email || `${p.source}:${p.id}`;
    totals.payments++; addMoney(totals.revenue, p.currency, p.amount); totals.customers.add(cust);
    if (!m.method) { un.payments++; addMoney(un.revenue, p.currency, p.amount); un.customers.add(cust); return; }
    att.payments++; addMoney(att.revenue, p.currency, p.amount); att.customers.add(cust);
    if (m.ledTo) { led.payments++; addMoney(led.revenue, p.currency, p.amount); }
    methods[m.method] = (methods[m.method] || 0) + 1;
    const k = groupKeyOf(m, by);
    const g = groups.get(k) || { key: k, channel: m.channel, campaign: m.campaign || '', item: by === 'item' ? m.item : '', label: by === 'item' ? (m.label || links[m.item]?.label || '') : '', revenue: {}, orders: 0, customers: new Set(), methods: {}, confidence: 'low', ledTo: true, sources: new Set() };
    g.orders++; addMoney(g.revenue, p.currency, p.amount); g.customers.add(cust); g.methods[m.method] = (g.methods[m.method] || 0) + 1; g.sources.add(p.source);
    if (RANK[m.confidence] > RANK[g.confidence]) g.confidence = m.confidence;
    if (!m.ledTo) g.ledTo = false;
    if (by === 'item' && links[m.item]) { const r = links[m.item]; Object.assign(g, { kind: r.kind, creationId: r.creationId || null, hook: r.hook || null, postId: r.postId || null, postUrl: r.postUrl || null, urls: r.urls || [] }); }
    groups.set(k, g);
  });
  const fin = (o) => ({ ...o, customers: o.customers ? o.customers.size : undefined });
  const rows = [...groups.values()].map((g) => ({ ...g, customers: g.customers.size, sources: [...g.sources] }))
    .sort((a, b) => b.orders - a.orders || Object.values(b.revenue).reduce((s, v) => s + v, 0) - Object.values(a.revenue).reduce((s, v) => s + v, 0));
  return { groupBy: by, totals: fin(totals), attributed: fin(att), ledTo: led, unattributed: fin(un), methods, rows };
}
const money = (o) => Object.entries(o || {}).filter(([, v]) => v).map(([c, v]) => `${v.toFixed(2)} ${c}`.trim()).join(' + ') || '0';
export const ATTRIB_METHOD_WORDS = { utm: 'a tracking id on the visit', reference: 'a tracking id on the Stripe checkout', code: 'a code you created', ad_utm: 'the UTM tags on the ads', tag: 'the default tags without an id', email: 'the buyer was someone you emailed', referrer: 'a visit from a social platform the brand posts to' };
/** The plain-language summary. "led to" only for direct matches; the remainder said plainly; never causation. */
export function attributionNote(agg, { span = '', sourcesRead = [], sourcesNotRead = [] } = {}) {
  const t = agg.totals, a = agg.attributed, u = agg.unattributed;
  if (!t.payments) return `No payments ${span ? `from ${span} ` : ''}in ${sourcesRead.join(' and ') || 'any connected source'}${sourcesNotRead.length ? ` (not read: ${sourcesNotRead.join('; ')})` : ''}, so there is nothing to attribute. That is a real zero for what was read, not a failed read.`;
  const top = agg.rows.slice(0, 4).map((r) => `${r.label ? `“${r.label}” (${r.channel}${r.kind ? ` ${r.kind}` : ''}, ${r.key})` : r.key}: ${r.orders} payment${r.orders === 1 ? '' : 's'}, ${money(r.revenue)} (${Object.keys(r.methods).map((k) => ATTRIB_METHOD_WORDS[k] || k).join('; ')}; ${r.confidence} confidence)`).join(' · ');
  return [
    `${span ? `${span}: ` : ''}${t.payments} payment${t.payments === 1 ? '' : 's'} totalling ${money(t.revenue)} from ${sourcesRead.join(' and ')}.`,
    agg.ledTo.payments ? `${agg.ledTo.payments} (${money(agg.ledTo.revenue)}) came through a tracked link, code or ad tag, so those posts, emails and ads led to them.` : 'None came through a tracked link, code or ad tag.',
    a.payments > agg.ledTo.payments ? `${a.payments - agg.ledTo.payments} more ${a.payments - agg.ledTo.payments === 1 ? 'was' : 'were'} matched more loosely (the buyer was emailed by you, or arrived from a social platform the brand posts to): a match, not proof the post or email caused the sale.` : '',
    top ? `By ${agg.groupBy}: ${top}.` : '',
    `Unattributed: ${u.payments} payment${u.payments === 1 ? '' : 's'}, ${money(u.revenue)} — nothing ties them to anything you published or sent.`,
    sourcesNotRead.length ? `Not read: ${sourcesNotRead.join('; ')}.` : '',
  ].filter(Boolean).join(' ');
}

/** GA4 rows (sessionSource, sessionMedium, sessionCampaignName, sessionManualAdContent + purchaseRevenue, transactions,
 *  keyEvents) → the rows that carry a tracking id or the default campaign, with what the record knows about each id. */
export function ga4AttributionRows(rows = [], links = {}) {
  const out = [];
  for (const r of rows) {
    const id = parseTrackContent(r.sessionManualAdContent);
    const ours = id || (lc(r.sessionCampaignName) === ATTRIB_DEFAULT_CAMPAIGN && isOurTagSource(r.sessionSource));
    if (!ours) continue;
    const row = id ? links[id.content] : null;
    out.push({ source: r.sessionSource || '', medium: r.sessionMedium || '', campaign: r.sessionCampaignName || '', content: id ? id.content : (r.sessionManualAdContent || ''), label: row?.label || '', channel: row?.channel || lc(r.sessionSource),
      purchaseRevenue: Number(r.purchaseRevenue) || 0, transactions: Number(r.transactions) || 0, keyEvents: Number(r.keyEvents) || 0, sessions: Number(r.sessions) || 0 });
  }
  return out.sort((a, b) => b.purchaseRevenue - a.purchaseRevenue || b.transactions - a.transactions);
}
