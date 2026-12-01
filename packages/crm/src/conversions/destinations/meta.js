
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { requestJson } from '../http.js';
import { metaCapiErrorText, metaCapiTransient } from '../retry.js';
import { conversionError, scrubSecrets } from '../util.js';

/** Meta's Using the API guide: "You can send up to 1,000 events in `data`." Refused above it, never split silently. */
export const META_CAPI_BATCH_MAX = 1000;
/** Meta's server event parameters and Using the API guide: "If any `event_time` in `data` is greater than 7 days in the past, we return an error for the entire
 *  request and process no events." */
export const META_CAPI_MAX_AGE_S = 7 * 86400;
/** Meta's Using the API guide: "For offline and physical store events with `physical_store` as `action_source`, you should upload
 *  transactions within 62 days of the conversion." */
export const META_CAPI_STORE_MAX_AGE_S = 62 * 86400;
/** Meta's server event parameters: browser and server events "sent within 48 hours of each other" are deduplicated on event_name + event_id. */
export const META_CAPI_DEDUP_WINDOW_H = 48;
/** Meta's conversion tracking guide: "Custom event names must be strings, and cannot exceed 50 characters in length." */
export const META_CAPI_CUSTOM_NAME_MAX = 50;
/** Meta's Using the API guide: "There is no specific rate limit for the Conversions API. Conversions API calls are counted as Marketing API
 *  calls." So no number is invented here: a throttle is Meta's Marketing API answer, read by classifyMetaError. */
export const META_CAPI_RATE_NOTE = 'Meta publishes no separate rate limit for the Conversions API: each call counts as a Marketing API call, and up to 1,000 events go in one call.';

/** Meta's server event parameters: action_source, verbatim. */
export const META_CAPI_ACTION_SOURCES = Object.freeze(['email', 'website', 'app', 'phone_call', 'chat', 'physical_store', 'system_generated', 'business_messaging', 'other']);

/** Meta's Pixel reference: the standard events table, verbatim names (case matters to Meta: a different case is a custom event). */
export const META_CAPI_STANDARD_EVENTS = Object.freeze(['AddPaymentInfo', 'AddToCart', 'AddToWishlist', 'CompleteRegistration', 'Contact',
  'CustomizeProduct', 'Donate', 'FindLocation', 'InitiateCheckout', 'Lead', 'Purchase', 'Schedule', 'Search', 'StartTrial',
  'SubmitApplication', 'Subscribe', 'ViewContent']);

/** Meta's server event parameters: customer_segmentation enum, verbatim. */
export const META_CAPI_SEGMENTS = Object.freeze(['new_customer_to_business', 'new_customer_to_business_line', 'new_customer_to_product_area',
  'new_customer_to_medium', 'existing_customer_to_business', 'existing_customer_to_business_line', 'existing_customer_to_product_area',
  'existing_customer_to_medium', 'customer_in_loyalty_program']);

/** Meta's data processing options: "Current accepted values are `1000` for California, `1001` for Colorado, … `1013` for Rhode Island or `0` to
 *  request that we perform geolocation." The fourteen states Limited Data Use applies in, keyed by postal code. */
export const META_LDU_STATE_CODES = Object.freeze({ ca: 1000, co: 1001, ct: 1002, fl: 1003, or: 1004, tx: 1005, mt: 1006, de: 1007,
  ne: 1008, nh: 1009, nj: 1010, mn: 1011, md: 1012, ri: 1013 });
/** Meta's data processing options: data_processing_options_country: "`1` for the United States of America, or `0` to request that Meta perform geolocation." */
export const META_LDU_COUNTRY_US = 1;

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const sha256hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const isSha256Hex = (v) => SHA256_HEX_RE.test(String(v == null ? '' : v).trim());

const COUNTRY_BY_NAME = (() => {
  const out = new Map();
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) { const code = a + b; let n = ''; try { n = dn.of(code); } catch { n = ''; } if (n && n !== code) out.set(n.toLowerCase().replace(/[^\p{L}]/gu, ''), code.toLowerCase()); }
  } catch {  }
  for (const [k, v] of [['usa', 'us'], ['unitedstatesofamerica', 'us'], ['uk', 'gb'], ['greatbritain', 'gb']]) out.set(k, v);
  return out;
})();
const US_STATE_BY_NAME = Object.freeze({ alabama: 'al', alaska: 'ak', arizona: 'az', arkansas: 'ar', california: 'ca', colorado: 'co',
  connecticut: 'ct', delaware: 'de', districtofcolumbia: 'dc', florida: 'fl', georgia: 'ga', hawaii: 'hi', idaho: 'id', illinois: 'il',
  indiana: 'in', iowa: 'ia', kansas: 'ks', kentucky: 'ky', louisiana: 'la', maine: 'me', maryland: 'md', massachusetts: 'ma',
  michigan: 'mi', minnesota: 'mn', mississippi: 'ms', missouri: 'mo', montana: 'mt', nebraska: 'ne', nevada: 'nv', newhampshire: 'nh',
  newjersey: 'nj', newmexico: 'nm', newyork: 'ny', northcarolina: 'nc', northdakota: 'nd', ohio: 'oh', oklahoma: 'ok', oregon: 'or',
  pennsylvania: 'pa', rhodeisland: 'ri', southcarolina: 'sc', southdakota: 'sd', tennessee: 'tn', texas: 'tx', utah: 'ut', vermont: 'vt',
  virginia: 'va', washington: 'wa', westvirginia: 'wv', wisconsin: 'wi', wyoming: 'wy', puertorico: 'pr' });

const fail = (error) => ({ value: '', error });
const ok = (value, note = '') => ({ value, error: '', note });

/** Meta's customer information parameters: em: "Trim any leading and trailing spaces. Convert all characters to lowercase." No dot or +tag stripping:
 *  Meta publishes none, and the neighbouring platform's rule (Reddit) is exactly how a matchless digest ships. */
export function normEmail(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return ok('');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return fail('is not an email address');
  return ok(s);
}
/** Meta's customer information parameters: ph: "Remove symbols, letters, and any leading zeros. Phone numbers must include a country code … Input: US
 *  phone number (650)555-1212, Normalized format: 16505551212." The US example ADDS the 1, so a 10-digit number with a
 *  known US/CA country gets it, and the reply says so. Any other number without a country code is sent as Meta's
 *  rule leaves it and FLAGGED, because no country code is ever guessed. */
export function normPhone(v, { country = '' } = {}) {
  const raw = String(v ?? '').trim();
  if (!raw) return ok('');
  const hadPlus = /^\s*\+/.test(raw) || /^\s*00/.test(raw);
  let d = raw.replace(/\D+/g, '').replace(/^0+/, '');
  if (!d) return fail('has no digits');
  const cc = String(country || '').trim().toLowerCase();
  if (!hadPlus && d.length === 10 && (cc === 'us' || cc === 'ca')) return ok('1' + d, 'A 10-digit phone number with a US or Canadian country was given its country code 1, as Meta’s own example does.');
  if (!hadPlus && d.length <= 10) return ok(d, 'A phone number looked like it had no country code. Meta matches phone numbers only with one, so send it as +<country code><number>.');
  return ok(d);
}
/** Meta's customer information parameters: fn / ln: "Lowercase only with no punctuation. If using special characters, the text must be encoded in UTF-8."
 *  Examples: Mary → mary, 정 → 정, Valéry → valéry. Letters of every script survive; punctuation and digits do not. */
export function normName(v) {
  const s = String(v ?? '').trim().toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\s]/gu, '').replace(/\s+/g, ' ').trim();
  return ok(s);
}
/** Meta's customer information parameters: ct: "Lowercase only with no punctuation, no special characters, and no spaces." Examples paris, newyork. */
export function normCity(v) { return ok(String(v ?? '').trim().toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '')); }
/** Meta's customer information parameters: st: the 2-character ANSI code in lowercase; outside the US "lowercase with no punctuation, no special
 *  characters, and no spaces". A full US state NAME is mapped to its code; anything else is kept as Meta says. */
export function normState(v) {
  const s = String(v ?? '').trim().toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  if (!s) return ok('');
  return ok(US_STATE_BY_NAME[s] || s);
}
/** Meta's customer information parameters: zp: "Use lowercase with no spaces and no dash. Use only the first 5 digits for U.S. zip codes." UK example
 *  m11ae. A ZIP+4 (nine digits, with or without the dash) keeps its first five. */
export function normZip(v, { country = '' } = {}) {
  const s = String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '');
  if (!s) return ok('');
  const cc = String(country || '').trim().toLowerCase();
  if (/^\d{9}$/.test(s) || (cc === 'us' && /^\d{5,}$/.test(s))) return ok(s.slice(0, 5));
  return ok(s);
}
/** Meta's customer information parameters: country: lowercase ISO alpha-2; "United States" → "us". */
export function normCountry(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return ok('');
  if (/^[a-z]{2}$/.test(s)) return ok(s);
  const hit = COUNTRY_BY_NAME.get(s.replace(/[^\p{L}]/gu, ''));
  return hit ? ok(hit) : fail('is not a two-letter country code or a country name this library recognises');
}
/** Meta's customer information parameters: ge: "an initial in lowercase … f for female, m for male". */
export function normGender(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return ok('');
  const g = s[0];
  return g === 'f' || g === 'm' ? ok(g) : fail('must be f or m');
}
/** Meta's customer information parameters: db: "YYYYMMDD … with or without punctuation … Year from 1900 to current year … Input 2/16/1997 → 19970216".
 *  Accepts YYYYMMDD, YYYY-MM-DD and M/D/YYYY. A slashed date whose day and month could swap (both ≤ 12) is REFUSED,
 *  because reading 03/04 the wrong way hashes a real-looking date that matches nobody. */
export function normDob(v, { now = Date.now() } = {}) {
  const s = String(v ?? '').trim();
  if (!s) return ok('');
  let y, m, d;
  let mm = /^(\d{4})[-./]?(\d{2})[-./]?(\d{2})$/.exec(s);
  if (mm) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) {
    const a = +mm[1], b = +mm[2]; y = +mm[3];
    if (a > 12 && b <= 12) { d = a; m = b; } else if (b > 12 && a <= 12) { m = a; d = b; }
    else if (a === b) { m = a; d = b; }
    else return fail('is ambiguous (day and month could swap); send it as YYYY-MM-DD');
  } else return fail('must be a date: YYYY-MM-DD, YYYYMMDD or M/D/YYYY');
  const thisYear = new Date(now).getUTCFullYear();
  if (y < 1900 || y > thisYear || m < 1 || m > 12 || d < 1 || d > 31) return fail('is not a real date between 1900 and this year');
  return ok(`${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`);
}
/** Meta's external_id reference: external_id: "Hashing is recommended" and "You must be consistent across channels". So the default is to
 *  hash (trimmed, as given), and `hashExternalId:false` keeps it as given for a pixel that already sends it raw. */
export function normExternalId(v) { return ok(String(v ?? '').trim()); }

/** Field → { meta key, normalizer, hashed }. The meta key is Meta's own customer information parameter name; callers may use it or ours. */
export const META_CAPI_USER_FIELDS = Object.freeze({
  email: { key: 'em', norm: normEmail, hashed: true, aliases: ['em'] },
  phone: { key: 'ph', norm: normPhone, hashed: true, aliases: ['ph'] },
  firstName: { key: 'fn', norm: normName, hashed: true, aliases: ['fn', 'first_name'] },
  lastName: { key: 'ln', norm: normName, hashed: true, aliases: ['ln', 'last_name'] },
  dateOfBirth: { key: 'db', norm: normDob, hashed: true, aliases: ['db', 'dob'] },
  gender: { key: 'ge', norm: normGender, hashed: true, aliases: ['ge'] },
  city: { key: 'ct', norm: normCity, hashed: true, aliases: ['ct'] },
  state: { key: 'st', norm: normState, hashed: true, aliases: ['st'] },
  zip: { key: 'zp', norm: normZip, hashed: true, aliases: ['zp', 'postcode', 'postal_code'] },
  country: { key: 'country', norm: normCountry, hashed: true, aliases: [] },
  externalId: { key: 'external_id', norm: normExternalId, hashed: true, aliases: ['external_id'] },
});

const listOf = (v) => (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v]));
function pick(o, name, spec) {
  if (o[name] != null && o[name] !== '') return o[name];
  for (const a of spec.aliases || []) if (o[a] != null && o[a] !== '') return o[a];
  return undefined;
}

/**
 * Meta's fbp and fbc reference: fbc "must be of the form version.subdomainIndex.creationTime.fbclid … version is always fb … If you're
 * generating this field on a server, and not saving an _fbc cookie, use the value 1 … creationTime … use the timestamp
 * when you first observed or received this fbclid value." "ClickID value is case sensitive - do not apply any
 * modifications". So a raw fbclid becomes fb.1.<ms>.<fbclid>, untouched otherwise.
 */
export function fbcFrom({ fbc = '', fbclid = '', clickedAtMs = 0, nowMs = Date.now() } = {}) {
  const c = String(fbc || '').trim();
  if (c) return /^fb\.\d\.\d{10,13}\..+$/.test(c) ? { value: c, error: '' } : { value: '', error: 'fbc must look like fb.1.<time in ms>.<fbclid>, the _fbc cookie value' };
  const id = String(fbclid || '').trim();
  if (!id) return { value: '', error: '' };
  if (/\s/.test(id)) return { value: '', error: 'fbclid has spaces in it, so it is not a Meta click id' };
  const t = Number(clickedAtMs) > 0 ? Math.round(Number(clickedAtMs)) : nowMs;
  return { value: `fb.1.${t}.${id}`, error: '', built: true };
}
/** Meta's fbp and fbc reference: fbp "The format is fb.${subdomain_index}.${creation_time}.${random_number}". */
export function fbpOk(v) { const s = String(v || '').trim(); return !s || /^fb\.\d\.\d{10,13}\.\d+$/.test(s); }

/**
 * Build user_data from a caller's plaintext-or-hashed inputs. Every Meta's customer information parameters: "Hashing required" field is normalized and
 * SHA-256 hashed here; client_ip_address, client_user_agent, fbc, fbp, lead_id, subscription_id, fb_login_id,
 * page_id, page_scoped_user_id, ctwa_clid, ig_account_id and ig_sid go as given ("Do not hash").
 * An already-hashed value (64 hex) passes through lowercased and is never hashed twice.
 * Returns { user_data, keys, notes, error }.
 */
export function buildUserData(input = {}, { nowMs = Date.now(), hashExternalId = true } = {}) {
  const u = input && typeof input === 'object' ? input : {};
  const out = {}; const notes = []; const keys = [];
  const country = (() => { const c = normCountry(listOf(pick(u, 'country', META_CAPI_USER_FIELDS.country))[0]); return c.error ? '' : c.value; })();
  for (const [name, spec] of Object.entries(META_CAPI_USER_FIELDS)) {
    const vals = listOf(pick(u, name, spec));
    if (!vals.length) continue;
    const digests = [];
    for (const raw of vals) {
      const s = String(raw ?? '').trim();
      if (!s) continue;
      if (isSha256Hex(s)) { digests.push(s.toLowerCase()); continue; }
      const n = spec.norm(s, { country, now: nowMs });
      if (n.error) return { error: `${name} ${n.error}.` };
      if (n.note && !notes.includes(n.note)) notes.push(n.note);
      if (!n.value) continue;
      digests.push(spec.hashed && !(name === 'externalId' && hashExternalId === false) ? sha256hex(n.value) : n.value);
    }
    if (!digests.length) continue;
    out[spec.key] = [...new Set(digests)];
    keys.push(spec.key);
  }
  const ip = String(u.clientIpAddress ?? u.client_ip_address ?? u.ip ?? '').trim();
  if (ip) {
    if (!isIP(ip)) return { error: 'clientIpAddress must be a real IPv4 or IPv6 address (Meta never takes a hashed one).' };
    out.client_ip_address = ip; keys.push('client_ip_address');
  }
  const ua = String(u.clientUserAgent ?? u.client_user_agent ?? u.userAgent ?? '').trim();
  if (ua) { out.client_user_agent = ua; keys.push('client_user_agent'); }
  const fbc = fbcFrom({ fbc: u.fbc, fbclid: u.fbclid, clickedAtMs: u.fbclidAtMs, nowMs });
  if (fbc.error) return { error: fbc.error + '.' };
  if (fbc.value) { out.fbc = fbc.value; keys.push('fbc'); if (fbc.built) notes.push('The fbclid was turned into an fbc value (fb.1.<time>.<fbclid>), as Meta describes for a server that does not keep the _fbc cookie.'); }
  if (u.fbp) { if (!fbpOk(u.fbp)) return { error: 'fbp must look like fb.1.<time in ms>.<number>, the _fbp cookie value.' }; out.fbp = String(u.fbp).trim(); keys.push('fbp'); }
  const passthrough = [['leadId', 'lead_id', /^\d{10,20}$/], ['subscriptionId', 'subscription_id', null], ['fbLoginId', 'fb_login_id', /^\d+$/],
    ['pageId', 'page_id', /^\d+$/], ['pageScopedUserId', 'page_scoped_user_id', /^\d+$/], ['ctwaClid', 'ctwa_clid', null],
    ['igAccountId', 'ig_account_id', /^\d+$/], ['igSid', 'ig_sid', null]];
  for (const [ours, meta, re] of passthrough) {
    const v = u[ours] ?? u[meta];
    if (v == null || String(v).trim() === '') continue;
    const s = String(v).trim();
    if (re && !re.test(s)) return { error: `${ours} is not a valid Meta id.` };
    out[meta] = s; keys.push(meta);
  }
  if (!keys.length) return { error: 'needs at least one way to match the person: email, phone, name, address fields, externalId, clientIpAddress with clientUserAgent, fbc / fbclid, fbp or a Meta leadId.' };
  return { user_data: out, keys, notes, error: '' };
}

/** Event name: a standard name in any case maps to Meta's spelling (said in the note); anything else is a custom
 *  event of at most 50 characters (Meta's conversion tracking guide). */
export function eventNameFor(v) {
  const s = String(v ?? '').trim();
  if (!s) return { error: 'eventName is required (Purchase, Lead, CompleteRegistration, AddToCart, InitiateCheckout, ViewContent, Contact, Subscribe, or a custom name).' };
  const std = META_CAPI_STANDARD_EVENTS.find((n) => n.toLowerCase() === s.toLowerCase());
  if (std) return { name: std, standard: true, note: std !== s ? `"${s.slice(0, 50)}" was sent as Meta's standard event ${std} (Meta treats any other spelling as a different, custom event).` : '' };
  if (s.length > META_CAPI_CUSTOM_NAME_MAX) return { error: `a custom event name can be at most ${META_CAPI_CUSTOM_NAME_MAX} characters; this one is ${s.length}.` };
  return { name: s, standard: false, note: '' };
}

/** event_time → unix SECONDS, inside Meta's window. A 13-digit value is milliseconds and is converted (said). */
export function eventTimeFor(v, { nowMs = Date.now(), actionSource = 'website' } = {}) {
  const nowS = Math.floor(nowMs / 1000);
  if (v == null || v === '') return { s: nowS, note: '' };
  let n = typeof v === 'number' ? v : (/^\d+$/.test(String(v).trim()) ? Number(String(v).trim()) : NaN);
  let note = '';
  if (!Number.isFinite(n)) { const t = Date.parse(String(v)); if (!Number.isFinite(t)) return { error: 'eventTime must be a unix time in seconds or an ISO date.' }; n = Math.floor(t / 1000); }
  else if (n > 1e12) { n = Math.floor(n / 1000); note = 'eventTime looked like milliseconds and was converted to seconds, which is what Meta takes.'; }
  const max = actionSource === 'physical_store' ? META_CAPI_STORE_MAX_AGE_S : META_CAPI_MAX_AGE_S;
  if (nowS - n > max) return { error: `eventTime is ${Math.floor((nowS - n) / 86400)} days old. Meta takes events up to ${max / 86400} days old${actionSource === 'physical_store' ? ' for physical_store' : ''} and refuses the WHOLE request otherwise.` };
  if (n - nowS > 3600) return { error: 'eventTime is in the future.' };
  return { s: n, note };
}

/**
 * Limited Data Use, as Meta's three fields. `ldu` is one of:
 *   'off'   → data_processing_options: []      ("explicitly specify that this event shouldn't be processed with LDU")
 *   'on'    → ['LDU'], country 0, state 0      (Meta geolocates the event)
 *   'xx'    → ['LDU'], country 1, state <code> (a US state Limited Data Use applies in, by postal code)
 *   null    → nothing sent (Meta's default, the same as off)
 * Meta's data processing options: "If you set a country, you must also set a state." Meta's server event parameters: the state "is required if you send LDU … and do not
 * provide an IP address", which the geolocate form satisfies with 0.
 */
export function dataProcessingFor(ldu) {
  if (ldu == null || ldu === '') return { fields: {} };
  const s = String(ldu).trim().toLowerCase();
  if (s === 'off' || s === 'false' || s === 'none') return { fields: { data_processing_options: [] } };
  if (s === 'on' || s === 'true' || s === 'auto' || s === 'geo') return { fields: { data_processing_options: ['LDU'], data_processing_options_country: 0, data_processing_options_state: 0 } };
  if (META_LDU_STATE_CODES[s] != null) return { fields: { data_processing_options: ['LDU'], data_processing_options_country: META_LDU_COUNTRY_US, data_processing_options_state: META_LDU_STATE_CODES[s] } };
  return { error: `limitedDataUse is "off", "on" (Meta works out the state) or one of the US states it applies in: ${Object.keys(META_LDU_STATE_CODES).join(', ')}.` };
}

const MONEY_RE = /^-?\d+(\.\d+)?$/;
/** custom_data from the caller: the standard custom data parameters (Meta's custom data reference) this module accepts. Purchase needs currency AND value (Meta's Pixel reference). */
export function buildCustomData(input = {}, eventName = '') {
  const c = input && typeof input === 'object' ? input : {};
  const out = {};
  if (c.value != null && c.value !== '') {
    const v = Number(c.value);
    if (!Number.isFinite(v) || !MONEY_RE.test(String(c.value).trim())) return { error: 'value must be a number.' };
    out.value = v;
  }
  if (c.currency != null && c.currency !== '') {
    const cur = String(c.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return { error: 'currency must be a three-letter ISO 4217 code such as USD.' };
    out.currency = cur;
  }
  if (eventName === 'Purchase' && (out.value == null || !out.currency)) return { error: 'a Purchase needs both value and currency (Meta requires them on Purchase).' };
  if (out.value != null && !out.currency) return { error: 'value needs a currency.' };
  if (c.orderId != null && c.orderId !== '') out.order_id = String(c.orderId).trim();
  if (Array.isArray(c.contentIds) && c.contentIds.length) out.content_ids = c.contentIds.map((x) => String(x));
  if (c.contentType) { const t = String(c.contentType).trim(); if (!['product', 'product_group'].includes(t)) return { error: 'contentType is product or product_group.' }; out.content_type = t; }
  if (Array.isArray(c.contents) && c.contents.length) {
    const rows = [];
    for (const r of c.contents) {
      if (!r || r.id == null || String(r.id).trim() === '') return { error: 'each contents entry needs an id.' };
      const row = { id: String(r.id) };
      if (r.quantity != null) { const q = Number(r.quantity); if (!Number.isInteger(q) || q < 0) return { error: 'contents quantity must be a whole number.' }; row.quantity = q; }
      if (r.itemPrice != null || r.item_price != null) { const p = Number(r.itemPrice ?? r.item_price); if (!Number.isFinite(p)) return { error: 'contents itemPrice must be a number.' }; row.item_price = p; }
      if (r.deliveryCategory || r.delivery_category) { const dc = String(r.deliveryCategory || r.delivery_category); if (!['in_store', 'curbside', 'home_delivery'].includes(dc)) return { error: 'contents deliveryCategory is in_store, curbside or home_delivery.' }; row.delivery_category = dc; }
      rows.push(row);
    }
    out.contents = rows;
  }
  if (c.numItems != null) { const n = Number(c.numItems); if (!Number.isInteger(n) || n < 0) return { error: 'numItems must be a whole number.' }; out.num_items = n; }
  if (c.contentName) out.content_name = String(c.contentName).slice(0, 500);
  if (c.contentCategory) out.content_category = String(c.contentCategory).slice(0, 500);
  if (c.searchString) out.search_string = String(c.searchString).slice(0, 500);
  if (c.predictedLtv != null) { const p = Number(c.predictedLtv); if (!Number.isFinite(p)) return { error: 'predictedLtv must be a number.' }; out.predicted_ltv = p; }
  if (c.customerSegmentation) { const s = String(c.customerSegmentation); if (!META_CAPI_SEGMENTS.includes(s)) return { error: `customerSegmentation is one of ${META_CAPI_SEGMENTS.join(', ')}.` }; out.customer_segmentation = s; }
  if (c.leadEventSource) out.lead_event_source = String(c.leadEventSource).slice(0, 100);
  if (c.eventSource) out.event_source = String(c.eventSource).slice(0, 50);
  return { custom_data: Object.keys(out).length ? out : null, error: '' };
}

const URL_RE = /^https?:\/\/[^\s]+$/i;
/**
 * ONE server event. Returns { event, notes, error }. `error` names the field, never a value.
 * Meta's parameters reference: "Website events … require the client_user_agent, action_source, and event_source_url parameters, while
 * non-web events require only action_source" — enforced here so a website event missing either is refused for free.
 */
export function buildServerEvent(input = {}, { nowMs = Date.now(), ldu = null, hashExternalId = true } = {}) {
  const e = input && typeof input === 'object' ? input : {};
  const en = eventNameFor(e.eventName ?? e.event_name);
  if (en.error) return { error: en.error };
  const as = String(e.actionSource ?? e.action_source ?? '').trim().toLowerCase();
  if (!as) return { error: `actionSource is required: one of ${META_CAPI_ACTION_SOURCES.join(', ')} (Meta asks you to state it accurately).` };
  if (!META_CAPI_ACTION_SOURCES.includes(as)) return { error: `actionSource must be one of ${META_CAPI_ACTION_SOURCES.join(', ')}.` };
  const t = eventTimeFor(e.eventTime ?? e.event_time, { nowMs, actionSource: as });
  if (t.error) return { error: t.error };
  const ud = buildUserData(e.user ?? e.userData ?? e.user_data ?? e, { nowMs, hashExternalId: e.hashExternalId === false ? false : hashExternalId });
  if (ud.error) return { error: ud.error };
  const cd = buildCustomData(e.custom ?? e.customData ?? e.custom_data ?? e, en.name);
  if (cd.error) return { error: cd.error };
  const url = String(e.eventSourceUrl ?? e.event_source_url ?? '').trim();
  if (url && !URL_RE.test(url)) return { error: 'eventSourceUrl must be the full http(s) address of the page where it happened.' };
  if (as === 'website') {
    if (!url) return { error: 'a website event needs eventSourceUrl (the page where it happened). Meta requires it for website events.' };
    if (!ud.user_data.client_user_agent) return { error: 'a website event needs clientUserAgent (the browser user agent). Meta requires it for website events.' };
  }
  const event = { event_name: en.name, event_time: t.s, action_source: as, user_data: ud.user_data };
  const eid = e.eventId ?? e.event_id;
  if (eid != null && String(eid).trim() !== '') event.event_id = String(eid).trim().slice(0, 400);
  if (url) event.event_source_url = url;
  const ref = String(e.referrerUrl ?? e.referrer_url ?? '').trim();
  if (ref) { if (!URL_RE.test(ref)) return { error: 'referrerUrl must be a full http(s) address.' }; event.referrer_url = ref; }
  if (cd.custom_data) event.custom_data = cd.custom_data;
  if (e.optOut === true || e.opt_out === true) event.opt_out = true;
  const dp = dataProcessingFor(e.limitedDataUse ?? e.ldu ?? ldu);
  if (dp.error) return { error: dp.error };
  Object.assign(event, dp.fields);
  const notes = [...(ud.notes || [])];
  if (en.note) notes.push(en.note);
  if (t.note) notes.push(t.note);
  if (!event.event_id) notes.push('An event without eventId cannot be deduplicated against the same event from the browser pixel, and a retry of it can count twice.');
  return { event, keys: ud.keys, notes, error: '' };
}

/** A whole batch. Refuses over Meta's limit, never splits it on the caller's behalf. */
export function buildBatch(events, opts = {}) {
  const rows = Array.isArray(events) ? events : (events ? [events] : []);
  if (!rows.length) return { error: 'Pass at least one event in `events`.' };
  if (rows.length > META_CAPI_BATCH_MAX) return { error: `Meta takes at most ${META_CAPI_BATCH_MAX} events in one request, and this one has ${rows.length}. Send them in batches of ${META_CAPI_BATCH_MAX} or fewer. Nothing was sent.` };
  const data = []; const notes = new Set(); const keys = new Set();
  const seen = new Set();
  for (let i = 0; i < rows.length; i++) {
    const b = buildServerEvent(rows[i], opts);
    if (b.error) return { error: `events[${i}]: ${b.error} Nothing was sent.`, index: i };
    if (b.event.event_id) {
      const k = `${b.event.event_name}\u0000${b.event.event_id}`;
      if (seen.has(k)) return { error: `events[${i}] repeats the eventName and eventId of an earlier event in this batch; Meta keeps only the first of the two. Nothing was sent.`, index: i };
      seen.add(k);
    }
    data.push(b.event);
    for (const n of b.notes) notes.add(n);
    for (const k of b.keys) keys.add(k);
  }
  return { data, notes: [...notes], keys: [...keys], error: '' };
}

/** test_event_code: Meta's main body parameters: "Code used to verify that your server events are received correctly". Meta generates it in
 *  Events Manager (Test Events) as a short code like TEST123. */
export function testCodeFor(v) {
  const s = String(v ?? '').trim();
  if (!s) return { code: '' };
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(s)) return { error: 'testEventCode must be the code Events Manager shows under Test Events, for example TEST12345.' };
  return { code: s };
}
/** Meta's Using the API guide: "Events sent with test_event_code are not dropped. They flow into Events Manager and are used for targeting
 *  and ads measurement purposes." Said on every test send, because "test" reads as "harmless". */
export const META_TEST_EVENTS_ARE_REAL = 'Events sent with a test code are NOT thrown away: Meta says they still flow into Events Manager and are used for targeting and ads measurement. Use real events, or a pixel that does not run live ads.';

/** THE READ-BACK. Meta's Using the API and end-to-end guides: the answer is {events_received, messages, fbtrace_id}. Accepted is not matched. */
export function readBack(resp, sent) {
  const r = resp && typeof resp === 'object' ? resp : {};
  const received = Number.isFinite(Number(r.events_received)) ? Number(r.events_received) : null;
  const messages = Array.isArray(r.messages) ? r.messages.map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).map((m) => m.slice(0, 300)) : [];
  const trace = r.fbtrace_id ? String(r.fbtrace_id) : '';
  const all = received != null && received === sent;
  return { eventsReceived: received, sent, messages, fbtraceId: trace, allReceived: all };
}

/**
 * A FAILED BATCH IS NOT "NOTHING SENT". Meta's Using the API guide: "If any event in a batch is invalid, the request returns an error — but
 * valid events with an event_id are still accepted. Fix the invalid events and resend the whole batch; the events we
 * already stored are dropped as duplicates". So the honest sentence after a Meta error depends on whether every event
 * carried an event_id.
 */
export function partialFailureNote(events) {
  const all = Array.isArray(events) && events.length > 0 && events.every((e) => e && e.event_id);
  return all
    ? 'Meta may still have kept the valid events from this batch (it keeps valid events that carry an eventId even when the request fails). Every event here has an eventId, so fixing the problem and sending the same batch again is safe: Meta drops the ones it already has.'
    : 'Meta may still have kept some valid events from this batch. Events without an eventId cannot be told apart, so resending them can count them twice; add an eventId to each before sending again.';
}

/** Meta's dataset quality API: GET /dataset_quality?dataset_id=…&fields=web{…}. Every field below is named on the page's "query all" example. */
export const META_DQ_FIELDS = 'web{event_name,event_match_quality{composite_score,match_key_feedback{identifier,coverage{percentage}},diagnostics},event_coverage{percentage,goal_percentage,description},dedupe_key_feedback{dedupe_key,browser_events_with_dedupe_key{percentage,description},server_events_with_dedupe_key{percentage,description},overall_browser_coverage_from_dedupe_key{percentage,description}},data_freshness{upload_frequency,description},value_diagnostics{issue_type,issue_count,event_count,issue_rate,issue_example},event_delay{events_delayed_over_2h,events_delayed_over_24h,total_events,pct_delayed_over_2h,pct_delayed_over_24h}}';
/** Meta's dataset quality API: "EMQ is currently available only for web events." */
export const META_DQ_WEB_ONLY = 'Meta reports event match quality for WEBSITE events only; app, offline, CRM and physical-store events have no score here.';

/** Turn the dataset_quality answer into rows a person can read. Pure. An event with no score is said as such. */
export function datasetQualityRows(resp) {
  const web = Array.isArray(resp?.web) ? resp.web : [];
  return web.map((w) => {
    const emq = w?.event_match_quality || {};
    const pct = (x) => (x && Number.isFinite(Number(x.percentage)) ? Number(x.percentage) : null);
    return {
      eventName: String(w?.event_name || ''),
      matchQuality: Number.isFinite(Number(emq.composite_score)) ? Number(emq.composite_score) : null,
      matchKeys: (emq.match_key_feedback || []).map((k) => ({ identifier: String(k?.identifier || ''), coverage: pct(k?.coverage) })),
      issues: (emq.diagnostics || []).map((d) => ({ name: String(d?.name || ''), solution: String(d?.solution || '').slice(0, 600), affectedPercent: Number.isFinite(Number(d?.percentage)) ? Number(d.percentage) : null, affectedEvents: d?.affected_event_count ?? null, totalEvents: d?.total_event_count ?? null })),
      serverCoverage: pct(w?.event_coverage),
      coverageGoal: Number.isFinite(Number(w?.event_coverage?.goal_percentage)) ? Number(w.event_coverage.goal_percentage) : null,
      dedupe: (w?.dedupe_key_feedback || []).map((d) => ({ key: String(d?.dedupe_key || ''), browser: pct(d?.browser_events_with_dedupe_key), server: pct(d?.server_events_with_dedupe_key), overall: pct(d?.overall_browser_coverage_from_dedupe_key) })),
      freshness: w?.data_freshness?.upload_frequency || null,
      valueIssues: (w?.value_diagnostics || []).map((v) => ({ type: String(v?.issue_type || ''), rate: Number.isFinite(Number(v?.issue_rate)) ? Number(v.issue_rate) : null, count: v?.issue_count ?? null })),
      delay: w?.event_delay ? { over2hPct: w.event_delay.pct_delayed_over_2h ?? null, over24hPct: w.event_delay.pct_delayed_over_24h ?? null } : null,
    };
  });
}

/** The sent-event map keeps this many keys (oldest dropped). Meta itself dedups for 48 h; the map covers far longer. */
export const META_CAPI_SENT_KEEP = 20000;
/** Each run sends at most this many events, in batches of META_CAPI_BATCH_MAX; the rest wait for the next run. */
export const META_CAPI_RUN_MAX = 5000;

/** Sent-map key. Meta dedups on event_name + event_id (Meta's Using the API guide: "if we receive the same event_id and event_name more than
 *  once, we keep only the first copy"), so ours does too. */
export const sentKey = (ev) => `${ev.event_name}:${ev.event_id}`;

/** Keep the newest META_CAPI_SENT_KEEP keys. Pure. */
export function pruneSent(map, keep = META_CAPI_SENT_KEEP) {
  const m = map && typeof map === 'object' ? { ...map } : {};
  const ks = Object.keys(m);
  if (ks.length <= keep) return m;
  for (const k of ks.sort((a, b) => (m[a] || 0) - (m[b] || 0)).slice(0, ks.length - keep)) delete m[k];
  return m;
}

/**
 * The queue step, pure: given candidate events (built), the sent map and the pending list from an earlier failure,
 * decide what to send now. Pending first (a failed send is RETRIED, never dropped), then new candidates not already
 * sent or pending. An event past Meta's age limit cannot be sent any more; it is returned in `expired` so the run
 * REPORTS it rather than dropping it without a word.
 */
export function planRun({ candidates = [], sent = {}, pending = [], nowMs = Date.now(), max = META_CAPI_RUN_MAX } = {}) {
  const nowS = Math.floor(nowMs / 1000);
  const tooOld = (ev) => nowS - Number(ev.event_time) > (ev.action_source === 'physical_store' ? META_CAPI_STORE_MAX_AGE_S : META_CAPI_MAX_AGE_S);
  const queue = []; const expired = []; const seen = new Set();
  for (const p of pending) { const ev = p?.event; if (!ev || !ev.event_id) continue; const k = sentKey(ev); if (sent[k] || seen.has(k)) continue; seen.add(k); if (tooOld(ev)) { expired.push({ key: k, source: p.source || '', attempts: p.attempts || 0, lastError: p.lastError || '' }); continue; } queue.push({ ...p, event: ev }); }
  for (const c of candidates) { const ev = c?.event; if (!ev || !ev.event_id) continue; const k = sentKey(ev); if (sent[k] || seen.has(k)) continue; seen.add(k); if (tooOld(ev)) { expired.push({ key: k, source: c.source || '', attempts: 0, lastError: 'older than Meta takes' }); continue; } queue.push({ source: c.source || '', attempts: 0, event: ev }); }
  return { send: queue.slice(0, max), later: queue.slice(max), expired };
}

/** A Shopify order (GraphQL-style row: id, test, cancelled, financialStatus, buyer.email, currentTotal|total, sourceName, processedAt, name) → a Purchase candidate. Returns { event } or { skip }.
 *  event_id is the order's own numeric id, the id a store's browser pixel most often sets as eventID on the thank-you
 *  page, so the two dedupe (Meta's server event parameters: "An order number or transaction ID are two potential identifiers"). */
export function shopifyOrderEvent(order = {}, { nowMs = Date.now(), ldu = null, shop = '' } = {}) {
  const o = order || {};
  if (o.test) return { skip: 'test order' };
  if (o.cancelled) return { skip: 'cancelled' };
  const fs = String(o.financialStatus || '').toUpperCase();
  if (fs && !['PAID', 'PARTIALLY_REFUNDED', 'PARTIALLY_PAID'].includes(fs)) return { skip: `not paid (${fs.toLowerCase()})` };
  const id = String(o.id || '').replace(/^gid:\/\/shopify\/Order\//, '');
  if (!/^\d+$/.test(id)) return { skip: 'no order id' };
  const email = o.buyer?.email || '';
  if (!email) return { skip: o.buyer?.withheld ? 'buyer email withheld by Shopify' : 'no buyer email' };
  const total = o.currentTotal || o.total || null;
  if (!total || total.amount == null || !total.currency) return { skip: 'no order total' };
  const pos = String(o.sourceName || '').toLowerCase() === 'pos';
  const b = buildServerEvent({ eventName: 'Purchase', actionSource: pos ? 'physical_store' : 'other', eventTime: o.processedAt || o.createdAt,
    eventId: id, email, value: total.amount, currency: total.currency, orderId: o.name || id }, { nowMs, ldu });
  if (b.error) return { skip: b.error };
  return { event: b.event };
}

/** A Meta instant-form lead ({id, createdAt}) → a Conversion Leads event (Meta's Conversion Leads payload spec): lead_id, action_source
 *  system_generated, custom_data.event_source "crm" and lead_event_source. */
export function metaLeadEvent(lead = {}, { nowMs = Date.now(), ldu = null, eventName = 'Lead', leadEventSource = 'Hermoso' } = {}) {
  const id = String(lead?.id || lead?.leadId || '').trim();
  if (!/^\d{10,20}$/.test(id)) return { skip: 'no Meta lead id' };
  const at = lead.createdAt || lead.created_time || lead.submittedAt || '';
  const b = buildServerEvent({ eventName, actionSource: 'system_generated', eventTime: at || undefined, eventId: `lead-${id}`, leadId: id,
    leadEventSource, eventSource: 'crm' }, { nowMs, ldu });
  if (b.error) return { skip: b.error };
  return { event: b.event };
}

/** An email lead who REPLIED → a Lead. The lead LIST itself is people the brand plans to email, not conversions, so a
 *  lead is sent only once it has replied, and only a reply that happened after the source was switched on. */
export function emailReplyEvent(lead = {}, { nowMs = Date.now(), ldu = null, sinceMs = 0, eventName = 'Lead' } = {}) {
  if (String(lead?.status || '') !== 'replied') return { skip: 'has not replied' };
  const at = Number(lead.updatedAt) || 0;
  if (!at || at < sinceMs) return { skip: 'replied before this was switched on' };
  if (!lead.email) return { skip: 'no email' };
  const b = buildServerEvent({ eventName, actionSource: 'email', eventTime: Math.floor(at / 1000), eventId: `email-reply-${String(lead.id || lead.email)}`,
    email: lead.email, firstName: lead.firstName || undefined, lastName: lead.lastName || undefined }, { nowMs, ldu });
  if (b.error) return { skip: b.error };
  return { event: b.event };
}


export const META_GRAPH_BASE_DEFAULT = 'https://graph.facebook.com';
export const META_GRAPH_VERSION_DEFAULT = 'v27.0';
/** Graph codes that mean "throttled": wait and resend the same batch (Meta dedups on event_name + event_id). */
const META_RATE_CODES = new Set([4, 17, 32, 341, 613, 80004]);

/**
 * A Graph refusal → { status, kind, message }. kind: 'auth' (the token is dead: reconnect), 'rate', 'transient',
 * 'permanent' (the request itself is wrong; the same body fails again). The token is never in the message.
 */
export function classifyMetaError(err, { token = '', events = [] } = {}) {
  const ge = err?.response?.data?.error || {};
  const code = Number(ge.code);
  const text = scrubSecrets(metaCapiErrorText(err, token), [token]);
  const tail = events.length ? ` ${partialFailureNote(events)}` : '';
  if (code === 190 || Number(err?.response?.status) === 401) return { status: 401, kind: 'auth', message: `Meta refused the access token (${text}). Reconnect Meta or replace the token.`, connector: 'meta' };
  if (META_RATE_CODES.has(code) || Number(err?.response?.status) === 429) return { status: 429, kind: 'rate', message: `Meta is rate-limiting this app or ad account; wait and send the same batch again (${text}).${tail}` };
  if (metaCapiTransient(err)) return { status: 502, kind: 'transient', message: `Meta could not take the batch right now (${text}).${tail}` };
  return { status: 400, kind: 'permanent', message: `Meta refused the batch: ${text}.${tail}` };
}

/**
 * Send events to the user's own pixel. Inputs are the caller's plain or hashed values (buildBatch hashes them).
 * @param {{fetch?:Function, accessToken:string, pixelId:string, events:object[], testEventCode?:string,
 *          limitedDataUse?:string|null, hashExternalId?:boolean, graphBase?:string, graphVersion?:string, now?:number}} input
 */
export async function sendMetaConversions(input = {}) {
  const { fetch: f, accessToken, pixelId, events, testEventCode, limitedDataUse = null, hashExternalId = true,
    graphBase = META_GRAPH_BASE_DEFAULT, graphVersion = META_GRAPH_VERSION_DEFAULT, now = Date.now() } = input;
  if (!accessToken) throw conversionError('Pass accessToken: a Meta token that can send events for this pixel.', 401, { connector: 'meta' });
  const px = String(pixelId || '').trim();
  if (!/^\d{5,25}$/.test(px)) throw conversionError('pixelId must be the numeric Meta pixel (dataset) id.');
  const tc = testCodeFor(testEventCode); if (tc.error) throw conversionError(`${tc.error} Nothing was sent.`);
  const b = buildBatch(events, { nowMs: now, ldu: limitedDataUse, hashExternalId });
  if (b.error) throw conversionError(b.error);
  let resp;
  try {
    ({ data: resp } = await requestJson(f, { method: 'POST', url: `${String(graphBase).replace(/\/+$/, '')}/${graphVersion}/${px}/events`,
      query: { access_token: accessToken }, json: { data: b.data, ...(tc.code ? { test_event_code: tc.code } : {}) } }));
  } catch (e) {
    const c = classifyMetaError(e, { token: accessToken, events: b.data });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'meta', response: e.response, ...(c.connector ? { connector: c.connector } : {}) });
  }
  const rb = readBack(resp, b.data.length);
  const ldNote = b.data.some((e) => Array.isArray(e.data_processing_options) && e.data_processing_options.includes('LDU')) ? ' Limited Data Use was set on these events.' : '';
  return { ok: true, pixelId: px, sent: b.data.length, eventsReceived: rb.eventsReceived, allReceived: rb.allReceived, messages: rb.messages,
    fbtraceId: rb.fbtraceId, matchKeys: b.keys, testEventCode: tc.code || null,
    note: `${rb.eventsReceived == null ? `Meta answered without saying how many of the ${b.data.length} event(s) it received, so do not report them as received.`
      : rb.allReceived ? `Meta received all ${b.data.length} event(s) on pixel ${px}.` : `Meta received ${rb.eventsReceived} of ${b.data.length} event(s) on pixel ${px}; the rest were not received.`}`
      + `${rb.messages.length ? ` Meta said: ${rb.messages.join(' | ')}.` : ''}`
      + ` Received is not matched: Meta matches each event against ${b.keys.join(', ')} on its side.`
      + `${tc.code ? ` ${META_TEST_EVENTS_ARE_REAL}` : ''}${ldNote}${b.notes.length ? ` ${b.notes.join(' ')}` : ''}` };
}

/** Meta's dataset quality API: GET /dataset_quality for the user's pixel → readable rows. */
export async function fetchMetaDatasetQuality({ fetch: f, accessToken, pixelId, graphBase = META_GRAPH_BASE_DEFAULT, graphVersion = META_GRAPH_VERSION_DEFAULT } = {}) {
  if (!accessToken) throw conversionError('Pass accessToken.', 401, { connector: 'meta' });
  try {
    const { data } = await requestJson(f, { url: `${String(graphBase).replace(/\/+$/, '')}/${graphVersion}/dataset_quality`, query: { access_token: accessToken, dataset_id: pixelId, fields: META_DQ_FIELDS } });
    return { ok: true, pixelId: String(pixelId), events: datasetQualityRows(data), note: META_DQ_WEB_ONLY };
  } catch (e) {
    const c = classifyMetaError(e, { token: accessToken });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'meta' });
  }
}
