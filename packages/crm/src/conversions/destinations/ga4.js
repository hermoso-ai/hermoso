import { requestJson } from '../http.js';
import { parseCookieHeader, conversionError } from '../util.js';

export const GA_MP_URL = 'https://www.google-analytics.com/mp/collect';
export const GA_MP_DEBUG_URL = 'https://www.google-analytics.com/debug/mp/collect';
/** GA4 accepts timestamp_micros up to 72 hours back; anything older is dropped, so it is better sent without one. */
export const MP_MAX_BACKDATE_MS = 72 * 3600 * 1000 - 5 * 60 * 1000;
export const GA_SEND_CONCURRENCY = 6;

const clip = (v, n = 100) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);

/** The GA4 client id from a `_ga` cookie value (GA1.1.<random>.<ts>) → "<random>.<ts>", else ''. */
export function gaClientIdOf(v) {
  const m = /^GA\d+\.\d+\.(\d+\.\d+)$/.exec(String(v || '').trim());
  return m ? m[1].slice(0, 60) : '';
}

/**
 * The session id (and number) from a `_ga_<stream>` cookie value. Two formats are in the wild:
 *   GS1.1.1731300000.3.1.1731300100.0.0.0           (session id is field 3, number field 4)
 *   GS2.1.s1731300000$o3$g1$t1731300100$j60$l0$h0   (s = session id, o = session number)
 * → { sessionId, sessionNumber } or null.
 */
export function gaSessionOf(v) {
  const s = String(v || '').trim();
  let m = /^GS1\.\d+\.(\d{6,})\.(\d+)\./.exec(s);
  if (m) return { sessionId: m[1], sessionNumber: m[2] };
  m = /^GS2\.\d+\.(.+)$/.exec(s);
  if (m) {
    const f = {};
    for (const part of m[1].split('$')) { const k = part[0]; const val = part.slice(1); if (k && /^\d+$/.test(val)) f[k] = val; }
    if (f.s && f.s.length >= 6) return { sessionId: f.s, sessionNumber: f.o || '' };
  }
  return null;
}

/** The `_ga_<suffix>` cookie name for a measurement id ("G-ABC123" → "_ga_ABC123"). */
export const gaSessionCookieName = (measurementId) => '_ga_' + String(measurementId || '').replace(/^G-/i, '');

/**
 * Both ids from a Cookie header. When the stream's own `_ga_<suffix>` is absent, the only other `_ga_*` cookie is
 * used if there is exactly one. → { clientId, sessionId, sessionNumber } with '' for anything absent.
 */
export function gaIdsFromCookieHeader(cookieHeader, measurementId = '') {
  const c = parseCookieHeader(cookieHeader);
  const clientId = gaClientIdOf(c._ga);
  let raw = measurementId ? c[gaSessionCookieName(measurementId)] : undefined;
  if (!raw) {
    const others = Object.keys(c).filter((k) => /^_ga_[A-Z0-9]+$/i.test(k));
    if (others.length === 1) raw = c[others[0]];
  }
  const sess = gaSessionOf(raw) || { sessionId: '', sessionNumber: '' };
  return { clientId, sessionId: sess.sessionId, sessionNumber: sess.sessionNumber };
}

/**
 * One Measurement Protocol body. `atMs` is when the event HAPPENED. engagement_time_msec makes it count toward an
 * active user; session_id puts it in a session.
 */
export function mpCollectBody({ clientId, name, params = {}, sessionId = '', userId = '', atMs = null, consent = null, now = Date.now() } = {}) {
  const p = { engagement_time_msec: 1, ...params };
  if (sessionId && /^\d{6,}$/.test(String(sessionId))) p.session_id = String(sessionId);
  const body = { client_id: String(clientId || 'server'), events: [{ name, params: p }] };
  const uid = clip(userId, 256);
  if (uid) body.user_id = uid;
  if (Number.isFinite(atMs) && atMs <= now && now - atMs < MP_MAX_BACKDATE_MS) body.timestamp_micros = Math.round(atMs) * 1000;
  if (consent && (consent.ad_user_data || consent.ad_personalization)) body.consent = consent;
  return body;
}

/** A hub-mapped GA row ({clientId, userId, timestampMicros, event, consent}) → the request body. */
export function gaBody(row) {
  return { client_id: row.clientId, ...(row.userId ? { user_id: row.userId } : {}), ...(row.timestampMicros ? { timestamp_micros: row.timestampMicros } : {}), events: [row.event], ...(row.consent ? { consent: row.consent } : {}) };
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

/**
 * One POST per row. Returns the hub's reply shape {ok, sent, accepted (null on a live send: GA never says), failures, note}.
 * @param {{fetch?:Function, measurementId:string, apiSecret:string, rows:object[], validateOnly?:boolean}} input
 */
export async function sendGa4Events({ fetch: f, measurementId, apiSecret, rows = [], validateOnly = false } = {}) {
  if (!/^G-[A-Z0-9]{4,16}$/i.test(String(measurementId || ''))) throw conversionError('Pass measurementId: the web stream’s G-… id.');
  if (String(apiSecret || '').length < 8) throw conversionError('Pass apiSecret: a Measurement Protocol API secret (GA ▸ Admin ▸ Data streams ▸ Measurement Protocol API secrets).');
  const query = { measurement_id: measurementId, api_secret: apiSecret };
  const res = await pool(rows, GA_SEND_CONCURRENCY, async (row) => {
    try { const r = await requestJson(f, { method: 'POST', url: validateOnly ? GA_MP_DEBUG_URL : GA_MP_URL, query, json: gaBody(row), timeoutMs: 15000, throwOnError: false }); return { status: r.status, data: r.data }; }
    catch (e) { return { status: 0, err: String(e?.message || 'no answer').slice(0, 80) }; }
  });
  const failures = []; let ok = 0;
  res.forEach((r, index) => {
    if (r.status >= 200 && r.status < 300) {
      const vm = validateOnly && Array.isArray(r.data?.validationMessages) ? r.data.validationMessages : [];
      if (vm.length) failures.push({ index, message: `Google Analytics would refuse it: ${vm.map((m) => `${m.fieldPath ? `${m.fieldPath}: ` : ''}${m.description || m.validationCode || ''}`).join('; ').slice(0, 300)}` });
      else ok++;
      return;
    }
    failures.push({ index, message: r.status ? `Google Analytics answered HTTP ${r.status}` : `Google Analytics did not answer (${r.err})` });
  });
  if (validateOnly) return { ok: true, sent: rows.length, accepted: ok, failures, note: `Google Analytics’ validation server passed ${ok} of ${rows.length}; nothing was recorded.` };
  return { ok: true, sent: rows.length, accepted: null, failures, note: `Sent ${ok} of ${rows.length} to Google Analytics. GA does not say what it counted (it answers the same to a wrong secret), so check Realtime in GA, or send once with validateOnly:true to check the ids.` };
}
