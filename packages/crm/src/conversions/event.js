import { sha256, isHex64, normEmail, e164, hashOrKeep, toSeconds, lowerKeys as lower, urlParams, hostOf, stripUrl } from './util.js';
import { hubPlatformId, HUB_PLATFORMS } from './platforms.js';

export const HUB_MAX_EVENTS_PER_CALL = 1000;
export const HUB_MAX_STORED = 5000;
export const HUB_MAX_DESTINATIONS = 40;
export const HUB_LOOKBACK_DAYS = 90;


export const HUB_STANDARD_EVENTS = Object.freeze(['Purchase', 'Lead', 'QualifiedLead', 'CompleteRegistration', 'AddToCart', 'InitiateCheckout',
  'AddPaymentInfo', 'Subscribe', 'StartTrial', 'ViewContent', 'Search', 'Contact', 'SubmitApplication', 'Schedule', 'PageView', 'AddToWishlist']);
export const HUB_CONVERSION_EVENTS = Object.freeze(['Purchase', 'Lead', 'QualifiedLead', 'CompleteRegistration', 'Subscribe', 'StartTrial', 'SubmitApplication', 'Schedule', 'Contact']);
export const HUB_ACTION_SOURCES = Object.freeze(['web', 'app', 'offline', 'crm', 'phone_call', 'system_generated', 'business_messaging', 'email', 'chat', 'other']);
export const HUB_ATTRIBUTION_MODELS = Object.freeze(['last_click', 'first_touch', 'linear', 'position_based', 'time_decay']);
export const HUB_CLICK_ID_KEYS = Object.freeze(['fbc', 'fbp', 'fbclid', 'gclid', 'gbraid', 'wbraid', 'ttclid', 'ttp', 'li_fat_id', 'epik', 'rdt_cid', 'twclid', 'msclkid', 'sccid', 'oppref', 'aleid', 'axwrt', 'alart', 'tblci', 'ob_click_id', 'irclickid', 'awc', 'dclid', 'tdid', 'uid2', 'uid2_token', 'ga']);

const fail = (msg) => ({ error: msg });
const str = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));

/**
 * Normalise one incoming event. Returns {event} or {error}. Click ids are read from `user.clickIds`, from flat keys on
 * the event or user, AND from `sourceUrl`'s query string (a landing URL carrying gclid / fbclid / ttclid … is the most
 * common way they arrive), so a caller who only forwards the page URL still gets click attribution.
 */
export function normalizeHubEvent(raw, { now = Date.now(), index = 0 } = {}) {
  const at = `events[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail(`${at} must be an object.`);
  const eventName = str(raw.eventName ?? raw.event ?? raw.name, 80);
  if (!eventName) return fail(`${at}.eventName is required (Purchase, Lead, CompleteRegistration … or your own name).`);
  const eventId = str(raw.eventId ?? raw.event_id ?? raw.id, 200);
  if (!eventId) return fail(`${at}.eventId is required: the one id every platform deduplicates on (your order or lead id, the same one the browser pixel sends).`);
  const eventTime = toSeconds(raw.eventTime ?? raw.event_time ?? raw.timestamp, now);
  if (eventTime == null) return fail(`${at}.eventTime must be unix seconds, milliseconds or an ISO date.`);
  if (eventTime > Math.floor(now / 1000) + 600) return fail(`${at}.eventTime is in the future.`);
  let value = null;
  if (raw.value != null && raw.value !== '') { value = Number(raw.value); if (!Number.isFinite(value) || value < 0) return fail(`${at}.value must be a number of 0 or more.`); }
  const currency = str(raw.currency, 3).toUpperCase() || null;
  if (currency && !/^[A-Z]{3}$/.test(currency)) return fail(`${at}.currency must be a 3-letter ISO code such as USD.`);
  if (value != null && value > 0 && !currency) return fail(`${at} has a value but no currency. Add currency (for example USD).`);
  const sourceUrl = str(raw.sourceUrl ?? raw.eventSourceUrl ?? raw.url, 2000) || null;
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) return fail(`${at}.sourceUrl must be a full http(s) URL.`);
  const u = raw.user && typeof raw.user === 'object' ? raw.user : {};
  const q = sourceUrl ? urlParams(sourceUrl) : {};
  const ql = lower(q);
  const cRaw = { ...lower(u.clickIds || {}), ...lower(raw.clickIds || {}) };
  for (const k of HUB_CLICK_ID_KEYS) { const v = cRaw[k] ?? u[k] ?? raw[k] ?? ql[k]; if (v != null && String(v).trim()) cRaw[k] = String(v).trim(); }
  if (cRaw.sccid == null && (u.ScCid || ql.sccid)) cRaw.sccid = String(u.ScCid || ql.sccid);
  if (cRaw.uid2_token == null && cRaw.uid2token) cRaw.uid2_token = cRaw.uid2token;
  if (cRaw.ga == null && (u.gaClientId || cRaw.gaclientid || cRaw._ga)) cRaw.ga = String(u.gaClientId || cRaw.gaclientid || cRaw._ga);
  if (!cRaw.fbc && cRaw.fbclid) cRaw.fbc = `fb.1.${eventTime * 1000}.${cRaw.fbclid}`;
  const clickIds = Object.fromEntries(HUB_CLICK_ID_KEYS.filter((k) => k !== 'fbclid' && cRaw[k]).map((k) => [k, str(cRaw[k], 500)]));
  const phoneRaw = str(u.phone, 40);
  const user = {
    email: str(u.email, 254) || null, phone: phoneRaw || null, firstName: str(u.firstName ?? u.first_name, 80) || null, lastName: str(u.lastName ?? u.last_name, 80) || null,
    externalId: str(u.externalId ?? u.external_id, 200) || null, ipAddress: str(u.ipAddress ?? u.ip, 64) || null, userAgent: str(u.userAgent ?? u.user_agent, 512) || null,
    country: str(u.country ?? u.countryCode, 2).toLowerCase() || null, city: str(u.city, 80) || null, state: str(u.state, 40) || null, zip: str(u.zip ?? u.postalCode, 20) || null,
    dob: str(u.dob ?? u.dateOfBirth, 10) || null, gender: str(u.gender, 1).toLowerCase() || null, leadId: str(u.leadId, 64) || null, visitorId: str(u.visitorId ?? raw.visitorId, 200) || null,
    madid: str(u.madid ?? u.maid, 100) || null,
  };
  if (user.email && !isHex64(user.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)) return fail(`${at}.user.email "${user.email}" is not an email address.`);
  let actionSource = str(raw.actionSource ?? raw.action_source, 30).toLowerCase() || null;
  if (actionSource === 'website') actionSource = 'web';
  if (actionSource && !HUB_ACTION_SOURCES.includes(actionSource)) return fail(`${at}.actionSource must be one of ${HUB_ACTION_SOURCES.join(', ')}.`);
  if (!actionSource) actionSource = sourceUrl ? 'web' : 'other';
  const items = Array.isArray(raw.items) ? raw.items.slice(0, 200).map((it) => ({ id: str(it?.id ?? it?.sku, 100), name: str(it?.name, 200) || null, price: it?.price != null && Number.isFinite(Number(it.price)) ? Number(it.price) : null, quantity: Math.max(1, Math.floor(Number(it?.quantity) || 1)), category: str(it?.category, 100) || null })).filter((it) => it.id) : [];
  const c = raw.campaign && typeof raw.campaign === 'object' ? raw.campaign : {};
  const campaign = (c.id || c.name || ql.utm_campaign) ? { id: str(c.id, 64) || null, name: str(c.name, 300) || null, platform: hubPlatformId(c.platform) || null, utm: str(ql.utm_campaign, 300) || null } : null;
  const consent = raw.consent && typeof raw.consent === 'object' ? { adUserData: str(raw.consent.adUserData, 10).toUpperCase() || null, adPersonalization: str(raw.consent.adPersonalization, 10).toUpperCase() || null } : null;
  return { event: {
    eventName, eventId, eventTime, value, currency, actionSource, sourceUrl, referrer: str(raw.referrer, 2000) || null,
    user, clickIds, items, campaign, consent, limitedDataUse: raw.limitedDataUse === true,
    platformData: raw.platformData && typeof raw.platformData === 'object' ? raw.platformData : null,
  } };
}

export function normalizeHubBatch(events, opts = {}) {
  if (!Array.isArray(events) || !events.length) return fail('Pass events: a list of 1 to 1,000 conversion events.');
  if (events.length > HUB_MAX_EVENTS_PER_CALL) return fail(`At most ${HUB_MAX_EVENTS_PER_CALL} events per call; this had ${events.length}. Nothing was sent.`);
  const out = []; const ids = new Set();
  for (let i = 0; i < events.length; i++) {
    const r = normalizeHubEvent(events[i], { ...opts, index: i });
    if (r.error) return fail(`${r.error} Nothing was sent.`);
    const k = `${r.event.eventName}|${r.event.eventId}`;
    if (ids.has(k)) return fail(`events[${i}] repeats eventId "${r.event.eventId}" for ${r.event.eventName} in the same call. Each conversion is sent once. Nothing was sent.`);
    ids.add(k); out.push(r.event);
  }
  return { events: out };
}

/**
 * CLICK IDS CARRIED FORWARD. A sale recorded server-side (a Stripe webhook, a CRM) rarely carries the gclid / fbc / ttclid
 * of the ad click that started it, but the same person's earlier page view often did. Any click id this person was seen
 * with in the platform's own window before the conversion (and not already on it) is added, newest first, so the
 * platform can match a sale to its click without the caller ever storing one. Returns {event, carried:[keys]}.
 */
export function hubCarryClickIds(ev, stored = [], { windowDays = 90 } = {}) {
  const me = hubIdentity(ev.user);
  const mine = Object.entries(me).filter(([, v]) => v).map(([t, v]) => `${t}:${v}`);
  if (!mine.length || !stored.length) return { event: ev, carried: [] };
  const { personOf } = stitch([...stored, { id: me }]);
  const p = personOf({ id: me });
  const t = ev.eventTime * 1000;
  const prior = stored.filter((e) => e.clickIds && e.eventTime <= t && e.eventTime >= t - windowDays * 864e5 && personOf(e) === p).sort((a, b) => b.eventTime - a.eventTime);
  const clickIds = { ...ev.clickIds }; const carried = [];
  for (const e of prior) for (const [k, v] of Object.entries(e.clickIds)) if (!clickIds[k] && v) { clickIds[k] = v; carried.push(k); }
  return { event: carried.length ? { ...ev, clickIds } : ev, carried };
}

/** Hashed identifiers for identity stitching. Plain email, phone and external ids NEVER reach the store. */
export function hubIdentity(u = {}) {
  const ph = u.phone ? e164(u.phone) : null;
  return {
    e: u.email ? hashOrKeep(u.email, normEmail) : null,
    p: ph ? sha256(ph) : (u.phone && isHex64(u.phone) ? u.phone.toLowerCase() : null),
    x: u.externalId ? sha256(String(u.externalId).trim()) : null,
    v: u.visitorId ? String(u.visitorId).slice(0, 200) : null,
  };
}
export function hubStoredEvent(ev, { source = 'api', receivedAt = Date.now(), deliveries = [] } = {}) {
  const url = stripUrl(ev.sourceUrl); const q = url ? lower(urlParams(url)) : {};
  return {
    eventId: ev.eventId, eventName: ev.eventName, eventTime: ev.eventTime * 1000, receivedAt, source, actionSource: ev.actionSource,
    value: ev.value, currency: ev.currency, sourceUrl: url, referrer: ev.referrer ? hostOf(ev.referrer) || null : null,
    utm: q.utm_source || q.utm_medium || q.utm_campaign ? { source: q.utm_source || null, medium: q.utm_medium || null, campaign: q.utm_campaign || null, content: q.utm_content || null } : null,
    clickIds: Object.keys(ev.clickIds || {}).length ? { ...ev.clickIds } : null,
    campaign: ev.campaign || null, id: hubIdentity(ev.user),
    has: { email: !!ev.user.email, phone: !!ev.user.phone, externalId: !!ev.user.externalId, clickId: Object.keys(ev.clickIds || {}).some((k) => !['fbp', 'ttp', 'ga', 'tdid', 'uid2', 'uid2_token'].includes(k)) },
    items: ev.items.length ? ev.items.slice(0, 20).map((i) => ({ id: i.id, price: i.price, quantity: i.quantity })) : undefined,
    deliveries,
  };
}
/** Same eventName + eventId replaces the stored copy (re-sending an event with the same eventId replaces the stored copy). */
export function hubMergeStored(existing = [], incoming = [], max = HUB_MAX_STORED) {
  const key = (e) => `${e.eventName}|${e.eventId}`;
  const map = new Map(existing.map((e) => [key(e), e]));
  for (const e of incoming) { const prev = map.get(key(e)); map.set(key(e), prev ? { ...e, deliveries: [...(e.deliveries || []), ...(prev.deliveries || [])].slice(0, 30) } : e); }
  const all = [...map.values()].sort((a, b) => b.eventTime - a.eventTime);
  if (all.length <= max) return { events: all, dropped: 0 };
  let over = all.length - max; const drop = new Set();
  for (let i = all.length - 1; i >= 0 && over > 0; i--) if (!HUB_CONVERSION_EVENTS.includes(all[i].eventName)) { drop.add(i); over--; }
  const kept = all.filter((_, i) => !drop.has(i));
  return { events: kept.slice(0, max), dropped: all.length - Math.min(kept.length, max) };
}
/** What a caller sees of a stored event: never a hash, only whether an identifier was there. */
export function hubEventView(e) {
  return { eventId: e.eventId, eventName: e.eventName, eventTime: new Date(e.eventTime).toISOString(), receivedAt: new Date(e.receivedAt).toISOString(), source: e.source, actionSource: e.actionSource,
    value: e.value, currency: e.currency, sourceUrl: e.sourceUrl, referrer: e.referrer, utm: e.utm, campaign: e.campaign, touch: touchOf(e),
    hasEmail: !!e.has?.email, hasPhone: !!e.has?.phone, hasExternalId: !!e.has?.externalId, hasClickId: !!e.has?.clickId,
    deliveries: (e.deliveries || []).map((d) => ({ destinationId: d.destinationId, platform: d.platform, status: d.status, at: d.at ? new Date(d.at).toISOString() : null, ...(d.reason ? { reason: d.reason } : {}), ...(d.traceId ? { traceId: d.traceId } : {}) })) };
}

const CLICK_PLATFORM = { gclid: 'google_ads', gbraid: 'google_ads', wbraid: 'google_ads', fbc: 'meta', ttclid: 'tiktok_ads', li_fat_id: 'linkedin', epik: 'pinterest_ads', rdt_cid: 'reddit_ads', twclid: 'x_ads', msclkid: 'microsoft_ads', sccid: 'snapchat_ads', oppref: 'openai_ads', aleid: 'applovin_ads', axwrt: 'applovin_ads', tblci: 'taboola_ads', ob_click_id: 'outbrain_ads', irclickid: 'impact', awc: 'awin', dclid: 'campaign_manager' };
const PAID_MEDIUMS = new Set(['cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'paid-social', 'display', 'cpm', 'cpv', 'ads', 'ad', 'paidsearch', 'paid_search', 'sem']);
const SEARCH_HOSTS = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|baidu\.com|yandex\.[a-z]+|ecosia\.org|search\.brave\.com|naver\.com)$/;
const AI_HOSTS = /(^|\.)(chatgpt\.com|chat\.openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com)$/;
const SOCIAL_HOSTS = { 'facebook.com': 'facebook', 'm.facebook.com': 'facebook', 'l.facebook.com': 'facebook', 'lm.facebook.com': 'facebook', 'instagram.com': 'instagram', 'l.instagram.com': 'instagram', 't.co': 'x', 'x.com': 'x', 'twitter.com': 'x', 'linkedin.com': 'linkedin', 'lnkd.in': 'linkedin', 'tiktok.com': 'tiktok', 'youtube.com': 'youtube', 'pinterest.com': 'pinterest', 'reddit.com': 'reddit', 'out.reddit.com': 'reddit', 'threads.net': 'threads', 'threads.com': 'threads', 'snapchat.com': 'snapchat', 'bsky.app': 'bluesky' };
const UTM_PLATFORM = { facebook: 'meta', fb: 'meta', instagram: 'meta', ig: 'meta', meta: 'meta', google: 'google_ads', adwords: 'google_ads', youtube: 'google_ads', tiktok: 'tiktok_ads', linkedin: 'linkedin', pinterest: 'pinterest_ads', reddit: 'reddit_ads', twitter: 'x_ads', x: 'x_ads', bing: 'microsoft_ads', microsoft: 'microsoft_ads', snapchat: 'snapchat_ads', chatgpt: 'openai_ads', openai: 'openai_ads', applovin: 'applovin_ads', amazon: 'amazon_ads', taboola: 'taboola_ads', outbrain: 'outbrain_ads', thetradedesk: 'trade_desk', tradedesk: 'trade_desk', ttd: 'trade_desk' };

/** The touch one stored event represents: {kind, platform?, campaign?}. Strongest evidence first: a click id, paid UTMs,
 *  the referrer, then direct. Kinds: ad_click, organic_search, referral, lead_form, email, social, ai_referral, direct. */
export function touchOf(e) {
  const camp = e.campaign?.id || e.campaign?.name || e.utm?.campaign || null;
  for (const k of Object.keys(CLICK_PLATFORM)) if (e.clickIds?.[k] && k !== 'fbp') return { kind: 'ad_click', platform: CLICK_PLATFORM[k], campaign: camp };
  const med = String(e.utm?.medium || '').toLowerCase(), src = String(e.utm?.source || '').toLowerCase();
  if (e.utm && PAID_MEDIUMS.has(med)) return { kind: 'ad_click', platform: UTM_PLATFORM[src] || src || null, campaign: camp };
  if (e.utm && /e-?mail|newsletter/.test(med)) return { kind: 'email', platform: src || null, campaign: camp };
  if (e.utm && /social/.test(med)) return { kind: 'social', platform: src || null, campaign: camp };
  if (e.campaign?.platform) return { kind: 'ad_click', platform: e.campaign.platform, campaign: camp };
  if (e.has && e.source === 'meta_leads') return { kind: 'lead_form', platform: 'meta', campaign: camp };
  const h = String(e.referrer || '');
  if (h) {
    if (SEARCH_HOSTS.test(h)) return { kind: 'organic_search', platform: h.split('.').slice(-2, -1)[0] || h, campaign: null };
    if (AI_HOSTS.test(h)) return { kind: 'ai_referral', platform: h, campaign: null };
    if (SOCIAL_HOSTS[h]) return { kind: 'social', platform: SOCIAL_HOSTS[h], campaign: null };
    return { kind: 'referral', platform: h, campaign: null };
  }
  if (e.utm && src) return { kind: 'referral', platform: src, campaign: camp };
  return { kind: 'direct', platform: null, campaign: camp };
}
export const touchLabel = (t) => (t.platform ? `${t.kind}:${t.platform}` : t.kind);

/** Identity stitching: any two identifiers seen on one event are the same person. Returns key → person id. */
export function stitch(events) {
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); };
  const keysOf = (e) => Object.entries(e.id || {}).filter(([, v]) => v).map(([t, v]) => `${t}:${v}`);
  for (const e of events) { const ks = keysOf(e); for (const k of ks) if (!parent.has(k)) parent.set(k, k); for (let i = 1; i < ks.length; i++) union(ks[0], ks[i]); }
  const personOf = (e) => { const ks = keysOf(e); return ks.length ? find(ks[0]) : null; };
  return { personOf, keysOf };
}
const isConversion = (e) => HUB_CONVERSION_EVENTS.includes(e.eventName);
const isSale = (e) => e.eventName === 'Purchase';

/** Resolve "which customer": a plain email / phone / externalId / visitorId, or a key from a previous reply. */
export function customerKeyFrom(input = {}) {
  if (input.customer && /^[epxv]:/.test(String(input.customer))) return String(input.customer);
  if (input.email) return `e:${hashOrKeep(input.email, normEmail)}`;
  if (input.phone) { const p = e164(input.phone); return p ? `p:${sha256(p)}` : null; }
  if (input.externalId) return `x:${sha256(String(input.externalId).trim())}`;
  if (input.visitorId) return `v:${String(input.visitorId)}`;
  if (input.customer) { const c = String(input.customer); return c.includes('@') ? `e:${sha256(normEmail(c))}` : e164(c) ? `p:${sha256(e164(c))}` : `x:${sha256(c.trim())}`; }
  return null;
}
const money = (rows) => { const out = {}; for (const r of rows) if (r.value != null && r.currency) out[r.currency] = Math.round(((out[r.currency] || 0) + r.value) * 100) / 100; return out; };

/** One customer's journey: every touch and conversion, oldest first, with lifetime value per currency. */
export function hubJourney(events, key) {
  const { personOf } = stitch(events);
  const hit = events.find((e) => Object.entries(e.id || {}).some(([t, v]) => v && `${t}:${v}` === key));
  const target = hit ? personOf(hit) : null;
  if (!target) return null;
  const mine = events.filter((e) => personOf(e) === target).sort((a, b) => a.eventTime - b.eventTime);
  const conv = mine.filter(isConversion);
  const firstSale = mine.find(isSale);
  const steps = mine.map((e) => { const t = touchOf(e); return { at: new Date(e.eventTime).toISOString(), eventName: e.eventName, conversion: isConversion(e), touch: touchLabel(t), platform: t.platform, campaign: t.campaign, value: e.value, currency: e.currency, page: e.sourceUrl ? e.sourceUrl.split('?')[0] : null }; });
  return {
    customer: key, identifiers: { email: mine.some((e) => e.has?.email), phone: mine.some((e) => e.has?.phone), externalId: mine.some((e) => e.has?.externalId), visitor: mine.some((e) => e.id?.v) },
    firstSeen: steps[0]?.at || null, lastSeen: steps[steps.length - 1]?.at || null, events: steps.length,
    touches: steps.filter((s) => !s.conversion).length, conversions: conv.length, purchases: mine.filter(isSale).length,
    lifetimeValue: money(mine.filter(isSale)), firstChannel: firstChannelOf(mine),
    daysToFirstPurchase: firstSale ? Math.round((firstSale.eventTime - mine[0].eventTime) / 864e5 * 10) / 10 : null,
    steps: steps.slice(-200),
  };
}
function firstChannelOf(mine) {
  for (const e of mine) { const t = touchOf(e); if (t.kind !== 'direct') return touchLabel(t); }
  const s = mine.find(isSale); return s?.campaign?.platform || 'none';
}
/** Every customer with a conversion in range, most valuable first (the "touchpoints per customer" list). */
export function hubCustomers(events, { from = 0, to = Infinity, limit = 50 } = {}) {
  const { personOf, keysOf } = stitch(events);
  const by = new Map();
  for (const e of events) { const p = personOf(e); if (!p) continue; (by.get(p) || by.set(p, []).get(p)).push(e); }
  const out = [];
  for (const [p, list] of by) {
    const inRange = list.filter((e) => isConversion(e) && e.eventTime >= from && e.eventTime < to);
    if (!inRange.length) continue;
    list.sort((a, b) => a.eventTime - b.eventTime);
    const pref = keysOf(list.find((e) => e.id?.e) || list.find((e) => e.id?.x) || list[0]).sort((a, b) => 'expv'.indexOf(a[0]) - 'expv'.indexOf(b[0]))[0];
    out.push({ customer: pref, firstSeen: new Date(list[0].eventTime).toISOString(), touches: list.filter((e) => !isConversion(e)).length, conversions: list.filter(isConversion).length,
      purchases: list.filter(isSale).length, lifetimeValue: money(list.filter(isSale)), firstChannel: firstChannelOf(list), path: compressPath(list.filter((e) => !isConversion(e)).map((e) => touchLabel(touchOf(e)))).slice(-8) });
    void p;
  }
  const total = (m) => Object.values(m).reduce((s, v) => s + v, 0);
  return out.sort((a, b) => total(b.lifetimeValue) - total(a.lifetimeValue) || b.conversions - a.conversions).slice(0, limit);
}
const compressPath = (labels) => labels.filter((l, i) => l !== 'direct' && l !== labels[i - 1]);

/** The most frequent touch sequences before a conversion in range. */
export function hubPaths(events, { from = 0, to = Infinity, limit = 20, lookbackDays = HUB_LOOKBACK_DAYS } = {}) {
  const { personOf } = stitch(events);
  const by = new Map();
  for (const e of events) { const p = personOf(e); if (p) (by.get(p) || by.set(p, []).get(p)).push(e); }
  const groups = new Map();
  for (const list of by.values()) {
    list.sort((a, b) => a.eventTime - b.eventTime);
    for (const conv of list.filter((e) => isConversion(e) && e.eventTime >= from && e.eventTime < to)) {
      const before = list.filter((e) => e !== conv && e.eventTime <= conv.eventTime && e.eventTime >= conv.eventTime - lookbackDays * 864e5 && !isConversion(e));
      const steps = compressPath([...before.map((e) => touchLabel(touchOf(e))), ...(touchOf(conv).kind !== 'direct' ? [touchLabel(touchOf(conv))] : [])]);
      if (steps.length < 2) continue;
      const k = steps.join(' → ');
      const g = groups.get(k) || { steps, conversions: 0, sales: 0, revenue: {}, days: [] };
      g.conversions++; if (isSale(conv)) { g.sales++; if (conv.value != null && conv.currency) g.revenue[conv.currency] = Math.round(((g.revenue[conv.currency] || 0) + conv.value) * 100) / 100; }
      if (before.length) g.days.push((conv.eventTime - before[0].eventTime) / 864e5);
      groups.set(k, g);
    }
  }
  return [...groups.values()].map((g) => ({ steps: g.steps, conversions: g.conversions, sales: g.sales, revenue: g.revenue, avgDays: g.days.length ? Math.round(g.days.reduce((s, d) => s + d, 0) / g.days.length * 10) / 10 : null }))
    .sort((a, b) => b.conversions - a.conversions).slice(0, limit);
}

/** Buyers by first-purchase month and first channel, revenue cumulative at months 0, 1, 3, 6 and 12. */
export function hubLtv(events, { fromMonth = '0000-00', toMonth = '9999-99', now = Date.now() } = {}) {
  const { personOf } = stitch(events);
  const by = new Map();
  for (const e of events) { const p = personOf(e); if (p) (by.get(p) || by.set(p, []).get(p)).push(e); }
  const cohorts = new Map();
  const month = (t) => new Date(t).toISOString().slice(0, 7);
  const mDiff = (a, b) => { const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + (mb - ma); };
  for (const list of by.values()) {
    list.sort((a, b) => a.eventTime - b.eventTime);
    const sales = list.filter((e) => isSale(e) && e.currency && e.value != null);
    if (!sales.length) continue;
    const cm = month(sales[0].eventTime); if (cm < fromMonth || cm > toMonth) continue;
    const channel = firstChannelOf(list);
    for (const cur of new Set(sales.map((s) => s.currency))) {
      const k = `${cm}|${channel}|${cur}`;
      const g = cohorts.get(k) || { cohort: cm, channel, currency: cur, customers: 0, revenue: { m0: 0, m1: 0, m3: 0, m6: 0, m12: 0 } };
      g.customers++;
      for (const s of sales.filter((x) => x.currency === cur)) { const d = mDiff(cm, month(s.eventTime)); for (const m of [0, 1, 3, 6, 12]) if (d <= m) g.revenue[`m${m}`] = Math.round((g.revenue[`m${m}`] + s.value) * 100) / 100; }
      cohorts.set(k, g);
    }
  }
  const nowM = month(now);
  const reached = (g, k) => mDiff(g.cohort, nowM) >= Number(k.slice(1));
  return [...cohorts.values()].map((g) => ({ ...g,
    revenuePerCustomer: Object.fromEntries(Object.entries(g.revenue).map(([k, v]) => [k, reached(g, k) ? Math.round(v / g.customers * 100) / 100 : null])),
    revenue: Object.fromEntries(Object.entries(g.revenue).map(([k, v]) => [k, reached(g, k) ? v : null])) }))
    .sort((a, b) => a.cohort.localeCompare(b.cohort) || b.customers - a.customers);
}

/** Per destination: what it received in the period and how many real sales reached it. */
export function hubAccuracy(events, destinations, { from = 0, to = Infinity } = {}) {
  const inRange = events.filter((e) => e.eventTime >= from && e.eventTime < to);
  return destinations.map((d) => {
    const P = HUB_PLATFORMS[d.platform] || {};
    const latest = (e) => (e.deliveries || []).find((x) => x.destinationId === d.id) || null;
    const sales = inRange.filter(isSale);
    const takes = (e) => !d.eventNames || d.eventNames.includes(e.eventName);
    const salesTaken = sales.filter(takes);
    let sent = 0, accepted = 0, failed = 0, notSent = 0;
    for (const s of salesTaken) { const l = latest(s); if (!l || l.status === 'skipped') { notSent++; continue; } sent++; if (l.status === 'sent') accepted++; else failed++; }
    const dels = inRange.filter((e) => { const l = latest(e); return l && l.status !== 'skipped'; });
    const delOk = dels.filter((e) => latest(e).status === 'sent').length;
    const match = { events: dels.length, identified: dels.filter((e) => e.has?.email || e.has?.phone || e.has?.externalId || e.has?.clickId).length, email: dels.filter((e) => e.has?.email).length, phone: dels.filter((e) => e.has?.phone).length, externalId: dels.filter((e) => e.has?.externalId).length, clickId: dels.filter((e) => e.has?.clickId).length };
    const reasons = {}; for (const s of salesTaken) { const l = latest(s); if (l && l.status === 'skipped' && l.reason) reasons[l.reason] = (reasons[l.reason] || 0) + 1; }
    return { destinationId: d.id, platform: d.platform, platformLabel: P.label || d.platform, label: d.label || null, sales: salesTaken.length, sent, accepted, failed, notSent,
      accuracy: sent ? Math.round(accepted / sent * 1000) / 1000 : null, deliveries: { events: dels.length, accepted: delOk, failed: dels.length - delOk }, match,
      notSentReasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([reason, count]) => ({ reason, count })) };
  });
}

/** A campaign reference from one touch: what the profit join can match on (id, then utm_campaign, then name). */
const campRef = (e) => {
  const t = touchOf(e);
  const id = e.campaign?.id || null, name = e.campaign?.name || null, utm = e.campaign?.utm || e.utm?.campaign || null;
  if (!id && !name && !utm) return null;
  return { platform: e.campaign?.platform || (t.kind === 'ad_click' ? t.platform : null), campaignId: id, utmCampaign: utm, campaignName: name };
};
const refKey = (r) => `${r.platform || ''}|${r.campaignId || ''}|${String(r.utmCampaign || '').toLowerCase()}|${String(r.campaignName || '').toLowerCase()}`;

/**
 * Split each sale / lead in range across the campaigns of the touches before it, under one model. Returns rows of
 * {ref, sales, revenue{cur}, leads, qualifiedLeads} with fractional credit for the multi-touch models. last_click
 * counts each conversion whole for its own campaign when it names one, else the last campaign touch.
 */
export function hubAttribute(events, { from = 0, to = Infinity, model = 'last_click', lookbackDays = HUB_LOOKBACK_DAYS, halfLifeDays = 7 } = {}) {
  if (!HUB_ATTRIBUTION_MODELS.includes(model)) return fail(`model must be one of ${HUB_ATTRIBUTION_MODELS.join(', ')}.`);
  const { personOf } = stitch(events);
  const by = new Map(); const anon = [];
  for (const e of events) { const p = personOf(e); if (p) (by.get(p) || by.set(p, []).get(p)).push(e); else anon.push(e); }
  const rows = new Map(); let unattributed = { sales: 0, revenue: {}, leads: 0 };
  const credit = (ref, conv, w) => {
    const k = refKey(ref); const r = rows.get(k) || { ref, sales: 0, revenue: {}, leads: 0, qualifiedLeads: 0 };
    if (isSale(conv)) { r.sales += w; if (conv.value != null && conv.currency) r.revenue[conv.currency] = (r.revenue[conv.currency] || 0) + conv.value * w; }
    else if (conv.eventName === 'QualifiedLead') r.qualifiedLeads += w; else if (conv.eventName === 'Lead') r.leads += w;
    rows.set(k, r);
  };
  const lists = [...by.values(), ...anon.map((e) => [e])];
  for (const list of lists) {
    list.sort((a, b) => a.eventTime - b.eventTime);
    for (const conv of list.filter((e) => (isSale(e) || e.eventName === 'Lead' || e.eventName === 'QualifiedLead') && e.eventTime >= from && e.eventTime < to)) {
      const own = campRef(conv);
      const touches = list.filter((e) => e.eventTime <= conv.eventTime && e.eventTime >= conv.eventTime - lookbackDays * 864e5).map((e) => ({ e, ref: campRef(e) })).filter((x) => x.ref);
      if (model === 'last_click' && own) { credit(own, conv, 1); continue; }
      if (!touches.length) { if (isSale(conv)) { unattributed.sales++; if (conv.value != null && conv.currency) unattributed.revenue[conv.currency] = (unattributed.revenue[conv.currency] || 0) + conv.value; } else unattributed.leads++; continue; }
      const n = touches.length; let w;
      if (model === 'last_click') w = touches.map((_, i) => (i === n - 1 ? 1 : 0));
      else if (model === 'first_touch') w = touches.map((_, i) => (i === 0 ? 1 : 0));
      else if (model === 'linear') w = touches.map(() => 1 / n);
      else if (model === 'position_based') w = n === 1 ? [1] : n === 2 ? [0.5, 0.5] : touches.map((_, i) => (i === 0 || i === n - 1 ? 0.4 : 0.2 / (n - 2)));
      else { const raw = touches.map(({ e }) => Math.pow(0.5, (conv.eventTime - e.eventTime) / 864e5 / halfLifeDays)); const s = raw.reduce((a, b) => a + b, 0); w = raw.map((x) => x / s); }
      touches.forEach((t, i) => { if (w[i] > 0) credit(t.ref, conv, w[i]); });
    }
  }
  const r2 = (x) => Math.round(x * 1000) / 1000;
  return { model, rows: [...rows.values()].map((r) => ({ ...r, sales: r2(r.sales), leads: r2(r.leads), qualifiedLeads: r2(r.qualifiedLeads), revenue: Object.fromEntries(Object.entries(r.revenue).map(([c, v]) => [c, Math.round(v * 100) / 100])) })),
    unattributed: { ...unattributed, revenue: Object.fromEntries(Object.entries(unattributed.revenue).map(([c, v]) => [c, Math.round(v * 100) / 100])) } };
}
