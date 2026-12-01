import { requestJson } from '../http.js';
import { sha256, isHex64, scrubSecrets, conversionError } from '../util.js';

export const REDDIT_ADS_API_DEFAULT = 'https://ads-api.reddit.com/api/v3';
export const REDDIT_TRACKING_TYPES = Object.freeze(['PAGE_VISIT', 'VIEW_CONTENT', 'SEARCH', 'ADD_TO_CART', 'ADD_TO_WISHLIST', 'PURCHASE', 'LEAD', 'SIGN_UP', 'CUSTOM']);
export const REDDIT_ACTION_SOURCES = Object.freeze(['WEBSITE', 'APP', 'OTHER', 'PHYSICAL_STORE']);
export const REDDIT_EVENT_CAP = 1000;
export const REDDIT_EVENT_MAX_AGE_MS = 7 * 864e5;
/** Reddit's API wants an identifying User-Agent on every call. */
export const REDDIT_USER_AGENT_DEFAULT = 'hermoso-conversions/1.0';

const bad = (m) => conversionError(m, 400, { platform: 'reddit_ads', kind: 'permanent' });

/**
 * CANONICALISE, THEN HASH, and Reddit's canonicalisation is not the obvious one. Its worked example:
 * `Al.ice+Apple@Example.Com` and `alice@example.com` must produce the SAME digest, so the local part loses its dots
 * and everything after a `+`. Skipping that step produces a hash that is valid, accepted, and matches nobody.
 */
export function redditHashEmail(v, where = 'email') {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (isHex64(s)) return s.toLowerCase();
  const at = s.lastIndexOf('@');
  if (at < 1 || at === s.length - 1) throw bad(`${where} is not an email address. Pass a plain address (it is canonicalised and SHA-256 hashed here) or a 64-character hex hash.`);
  const local = s.slice(0, at).toLowerCase().split('+')[0].replace(/\./g, '');
  const domain = s.slice(at + 1).toLowerCase();
  if (!local) throw bad(`${where} has no local part left after Reddit's canonicalisation (lowercase, drop dots, drop anything after a +).`);
  return sha256(`${local}@${domain}`);
}

/**
 * E.164 then hash. Reddit's example: `+1 (415) 555-0144 ext. 789` and `+14155550144` must hash the same. The
 * extension comes off FIRST ("remove the extension", then strip non-numerics); the other order appends its digits.
 * A number without its country and area code is refused rather than hashed into the void.
 */
export function redditHashPhone(v, where = 'phone') {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (isHex64(s)) return s.toLowerCase();
  const digits = s.replace(/(?:[\s,;]*(?:extension|extn|ext|x)\.?\s*\d+|\s*#\s*\d+)\s*$/i, '').replace(/\D/g, '');
  if (digits.length < 8) throw bad(`${where} is not a phone number Reddit can match. It must carry the country and area code, e.g. +14155550144.`);
  return sha256(`+${digits}`);
}

const oneOf = (v, list, what) => {
  if (v == null || v === '') return null;
  const s = String(v).trim().toUpperCase();
  if (!list.includes(s)) throw bad(`"${v}" is not a Reddit ${what}. Valid: ${list.join(', ')}.`);
  return s;
};

/** Reddit's event_at is epoch MILLISECONDS; a seconds-epoch lands in 1970 and is attributed to nothing, so it is widened. */
export function redditEventAt(v, i = 0, now = Date.now()) {
  if (v == null || v === '') return now;
  if (typeof v === 'number' && Number.isFinite(v)) return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
  if (/^\d+$/.test(String(v).trim())) { const n = Number(v); return n < 1e11 ? n * 1000 : n; }
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw bad(`events[${i}].eventAt "${v}" is not a time. Pass an ISO timestamp or a Unix epoch.`);
  return d.getTime();
}

/** One caller event → Reddit's wire event. Emails and phones are canonicalised and hashed here. */
export function redditConversionEvent(e, i = 0, now = Date.now()) {
  if (!e || typeof e !== 'object') throw bad(`events[${i}] must be an object.`);
  const tracking = oneOf(e.trackingType, REDDIT_TRACKING_TYPES, 'conversion tracking type') || 'PAGE_VISIT';
  const custom = String(e.customEventName || '').trim();
  if (tracking === 'CUSTOM' && !custom) throw bad(`events[${i}] is CUSTOM, so it needs a customEventName. It is free-form and CASE-SENSITIVE.`);
  if (custom && [...custom].length > 64) throw bad(`events[${i}].customEventName is ${[...custom].length} characters; Reddit's limit is 64.`);
  const at = redditEventAt(e.eventAt, i, now);
  const age = now - at;
  if (age > REDDIT_EVENT_MAX_AGE_MS) throw bad(`events[${i}] happened ${Math.round(age / 864e5)} days ago. Reddit only accepts conversions sent within seven days of the event.`);
  const u = e.user || {};
  const user = {
    ...(u.email ? { email: redditHashEmail(u.email, `events[${i}].user.email`) } : {}),
    ...(u.phone ? { phone_number: redditHashPhone(u.phone, `events[${i}].user.phone`) } : {}),
    ...(u.externalId ? { external_id: String(u.externalId) } : {}),
    ...(u.ipAddress ? { ip_address: String(u.ipAddress) } : {}),
    ...(u.userAgent ? { user_agent: String(u.userAgent) } : {}),
    ...(u.idfa ? { idfa: String(u.idfa) } : {}),
    ...(u.aaid ? { aaid: String(u.aaid) } : {}),
    ...(u.uuid ? { uuid: String(u.uuid) } : {}),
    ...(u.limitedDataUse
      ? { data_processing_options: { modes: ['LDU'],
          country: (() => { const c = String(u.limitedDataUse.country || '').trim().toUpperCase();
            if (!c) throw bad(`events[${i}].user.limitedDataUse needs a country; an LDU flag without one restricts nothing.`); return c; })(),
          ...(u.limitedDataUse.region ? { region: String(u.limitedDataUse.region).toUpperCase() } : {}) } }
      : {}),
    ...(u.screenWidth != null || u.screenHeight != null
      ? { screen_dimensions: { ...(u.screenWidth != null ? { width: Math.round(Number(u.screenWidth)) } : {}), ...(u.screenHeight != null ? { height: Math.round(Number(u.screenHeight)) } : {}) } }
      : {}),
  };
  const m = e.metadata || {};
  const metadata = {
    ...(m.conversionId ? { conversion_id: String(m.conversionId) } : {}),
    ...(m.currency ? { currency: String(m.currency).toUpperCase() } : {}),
    ...(m.itemCount != null ? { item_count: Math.round(Number(m.itemCount)) } : {}),
    ...(m.value != null ? { value: Number(m.value) } : {}),
    ...(Array.isArray(m.products) && m.products.length
      ? { products: m.products.map((p, j) => {
          const id = String(p?.id || '').trim();
          if (!id) throw bad(`events[${i}].metadata.products[${j}] needs an id.`);
          return { id, ...(p.name ? { name: String(p.name) } : {}), ...(p.category ? { category: String(p.category) } : {}),
            ...(p.quantity != null ? { quantity: Math.round(Number(p.quantity)) } : {}), ...(p.itemPrice != null ? { item_price: Number(p.itemPrice) } : {}) };
        }) }
      : {}),
  };
  return {
    event_at: at,
    action_source: oneOf(e.actionSource, REDDIT_ACTION_SOURCES, 'action source') || 'WEBSITE',
    type: { tracking_type: tracking, ...(custom ? { custom_event_name: custom } : {}) },
    ...(e.clickId ? { click_id: String(e.clickId) } : {}),
    ...(e.eventSourceUrl ? { event_source_url: String(e.eventSourceUrl) } : {}),
    ...(Object.keys(user).length ? { user } : {}),
    ...(Object.keys(metadata).length ? { metadata } : {}),
  };
}

/** A Reddit refusal → { status, kind, message }. */
export function classifyRedditError(err, { token = '' } = {}) {
  const s = Number(err?.response?.status) || 0;
  const d = err?.response?.data;
  const said = scrubSecrets(typeof d === 'string' ? d : d?.error?.message || d?.message || (d ? JSON.stringify(d) : err?.message || 'no answer'), [token]);
  if (s === 401) return { status: 401, kind: 'auth', connector: 'reddit_ads', message: `Reddit refused the access token; reconnect Reddit Ads (${said}).` };
  if (s === 403) return { status: 403, kind: 'permanent', message: `Reddit refused the conversion upload (403). Posting conversions needs the "adsconversions" permission on the connection; reconnect Reddit Ads with it (${said}).` };
  if (s === 429) return { status: 429, kind: 'rate', message: `Reddit is rate-limiting this token; wait and send the same batch again (${said}).` };
  if (!s || s >= 500) return { status: 502, kind: 'transient', message: `Reddit could not take the conversions right now (${said}).` };
  return { status: s, kind: 'permanent', message: `Reddit refused the conversions: ${said}` };
}

/**
 * @param {{fetch?:Function, accessToken:string, pixelId:string, events:object[], testId?:string, apiBase?:string, userAgent?:string, now?:number}} input
 */
export async function sendRedditConversions(input = {}) {
  const { fetch: f, accessToken, pixelId, events, testId, apiBase = REDDIT_ADS_API_DEFAULT, userAgent = REDDIT_USER_AGENT_DEFAULT, now = Date.now() } = input;
  if (!accessToken) throw conversionError('Pass accessToken: a Reddit Ads token with the adsconversions scope.', 401, { connector: 'reddit_ads' });
  const px = String(pixelId || '').trim();
  if (!px) throw bad('Pass pixelId: the Reddit pixel the conversions belong to (Events Manager).');
  const rows = Array.isArray(events) ? events : [];
  if (!rows.length) throw bad('Pass at least one event: events:[{trackingType, eventAt, metadata, user:{email}}].');
  if (rows.length > REDDIT_EVENT_CAP) throw bad(`Reddit accepts at most ${REDDIT_EVENT_CAP} conversion events per request (you passed ${rows.length}). Split them into batches.`);
  const wire = rows.map((e, i) => redditConversionEvent(e, i, now));
  const withKeys = wire.filter((e) => e.user && Object.keys(e.user).length).length;
  const body = { data: { events: wire, ...(testId ? { test_id: String(testId) } : {}) } };
  let data;
  try {
    ({ data } = await requestJson(f, { method: 'POST', url: `${String(apiBase).replace(/\/+$/, '')}/pixels/${encodeURIComponent(px)}/conversion_events`, json: body,
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': userAgent } }));
  } catch (e) {
    const c = classifyRedditError(e, { token: accessToken });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'reddit_ads', response: e.response, ...(c.connector ? { connector: c.connector } : {}) });
  }
  return { ok: true, pixelId: px, sent: wire.length, withMatchKeys: withKeys, testId: testId || null, raw: data?.data || null,
    note: `${data?.data?.message || `Sent ${wire.length} conversion event(s)`} to Reddit pixel ${px}. ${withKeys} of ${wire.length} carried match keys; events with none can be counted but not attributed to a click. Emails and phone numbers were canonicalised and SHA-256 hashed before sending.${testId ? ' Sent as TEST events: they appear in Events Manager ▸ Testing and not in reporting.' : ''}` };
}
