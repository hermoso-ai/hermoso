import { requestJson } from '../http.js';
import { sha256, scrubSecrets, conversionError } from '../util.js';
import { ttEventTransient } from '../retry.js';

export const TIKTOK_EVENT_SOURCES = ['web', 'app', 'offline', 'crm'];
export const TIKTOK_EVENT_BATCH_MAX = 1000;
export const TIKTOK_EVENT_APP_ALLOWLIST_NOTE = 'TikTok gates APP events on Events API 2.0 behind an allowlist ("currently an allowlist-only feature"). If this is refused, ask your TikTok representative for access — it is not a scope or a field.';
/** Which object each source REQUIRES. "Required for web events" / "Required for app events" / "Required for CRM events". */
export const TIKTOK_EVENT_REQUIRED_OBJECT = { web: 'page', app: 'app', crm: 'lead', offline: null };
/** The user fields TikTok requires SHA-256 on. Sending these in the clear is a privacy incident AND matches nothing. */
export const TIKTOK_EVENT_HASHED_FIELDS = ['email', 'phone', 'external_id'];

export const TIKTOK_EVENT_TEST_CODE_NOTE = 'A test_event_code is copied out of Events Manager (open the pixel / event set ▸ Test Events tab ▸ the code button in "Test Server Events"). NO API MINTS ONE. An event sent with it appears in the Test Events tab and is EXCLUDED from reporting and optimisation; an event sent WITHOUT it is a real, permanent conversion that TikTok will optimise against and that cannot be deleted.';

/**
 * Normalize-and-hash exactly as TikTok publishes it, and NEVER double-hash.
 *
 * The rule is theirs, verbatim: email "Trim ... Lowercase ... Hash the normalized email values using SHA-256";
 * phone "Normalize the phone number to E.164 format ... Country code must be included and prefixed with the +
 * sign ... SHA-256 hash the phone number after normalizing".
 *
 * A value that is ALREADY 64 lowercase hex is passed through untouched — hashing a hash is the classic silent
 * defect here, and it produces a payload TikTok accepts and matches to nobody.
 *
 * A phone with no `+` country code is REFUSED rather than guessed: inventing +1 would attribute a conversion to
 * the wrong person. `sha256` is injected so this stays pure and runnable by a check.
 */
export function tiktokHashUserField(field, value, sha256) {
  const raw = String(value ?? '').trim();
  if (!raw) return { ok: true, value: null };
  if (/^[a-f0-9]{64}$/.test(raw)) return { ok: true, value: raw, alreadyHashed: true };
  if (/^[A-F0-9]{64}$/.test(raw)) return { ok: true, value: raw.toLowerCase(), alreadyHashed: true };
  if (field === 'email') {
    if (!raw.includes('@')) return { ok: false, why: `user.email "${raw.slice(0, 6)}…" is neither an email address nor a SHA-256 hash.` };
    return { ok: true, value: sha256(raw.toLowerCase()), hashedHere: true };
  }
  if (field === 'phone') {
    const compact = raw.replace(/[\s()\-.]/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(compact)) {
      return { ok: false, why: `user.phone "${raw.slice(0, 6)}…" is not in E.164 form. TikTok requires the country code prefixed with "+" (for example "+15555550123") and no country code is ever guessed — an invented country code attributes the conversion to a different person. Pass it in E.164, or pass the SHA-256 hash you already hold.` };
    }
    return { ok: true, value: sha256(compact), hashedHere: true };
  }
  return { ok: true, value: sha256(raw), hashedHere: true };
}

/**
 * The whole Events API pre-flight. Every rule below is TikTok's and fails at TikTok anyway; checking first costs
 * nothing, names every cause at once, and catches the two that TikTok does not report usefully: a millisecond timestamp (accepted as a date in the year 55000, so the event silently falls
 * outside every attribution window) and un-hashed PII (accepted, matched to nobody, and a privacy problem for the sender rather
 * than a failure at TikTok).
 */
export function tiktokEventPayloadCheck(input = {}, sha256 = null) {
  const src = String(input.eventSource || '').toLowerCase();
  if (!src) return { ok: false, why: `eventSource is required — one of ${TIKTOK_EVENT_SOURCES.join(', ')}. It decides what event_source_id means: a Pixel Code for web, a TikTok App ID for app, an Offline Event Set ID for offline, a CRM Event Set ID for crm.` };
  if (!TIKTOK_EVENT_SOURCES.includes(src)) return { ok: false, why: `"${input.eventSource}" is not a TikTok event source. Valid: ${TIKTOK_EVENT_SOURCES.join(', ')}.` };
  if (!String(input.eventSourceId || '').trim()) {
    const what = { web: 'the Pixel CODE (not the pixel id)', app: 'the TikTok App ID', offline: 'the Offline Event Set ID', crm: 'the CRM Event Set ID' }[src];
    return { ok: false, why: `eventSourceId is required — for eventSource "${src}" that is ${what}.` };
  }
  const events = Array.isArray(input.events) ? input.events : [];
  if (!events.length) return { ok: false, why: 'events[] is required and must hold at least one event.' };
  if (events.length > TIKTOK_EVENT_BATCH_MAX) return { ok: false, why: `TikTok accepts at most ${TIKTOK_EVENT_BATCH_MAX} events per request and REJECTS THE WHOLE REQUEST above that — ${events.length} given. Split it.` };
  const need = TIKTOK_EVENT_REQUIRED_OBJECT[src];
  const notes = [];
  const out = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i] || {};
    if (!String(ev.event || '').trim()) return { ok: false, why: `events[${i}] has no event name. Use a TikTok standard event (CompletePayment, Purchase, AddToCart, CompleteRegistration, SubmitForm …) or your own custom name.` };
    if (ev.eventTime == null) return { ok: false, why: `events[${i}] has no eventTime. It is a Unix timestamp in SECONDS, UTC.` };
    const t = Number(ev.eventTime);
    if (!Number.isFinite(t) || t <= 0) return { ok: false, why: `events[${i}].eventTime must be a positive Unix timestamp in seconds.` };
    if (t > 1e11) return { ok: false, why: `events[${i}].eventTime looks like MILLISECONDS (${ev.eventTime}). TikTok wants SECONDS — divide by 1000. A millisecond value is accepted and read as a date tens of thousands of years away, so the event is silently attributed to nothing.` };
    if (need && !ev[need]) return { ok: false, why: `eventSource "${src}" requires a ${need} object on every event; events[${i}] has none.${src === 'web' ? ' For web that is { url, referrer }.' : ''}` };
    const user = { ...(ev.user || {}) };
    for (const f of TIKTOK_EVENT_HASHED_FIELDS) {
      if (user[f] == null || user[f] === '') { delete user[f]; continue; }
      const vals = Array.isArray(user[f]) ? user[f] : [user[f]];
      const hashed = [];
      for (const v of vals) {
        if (!sha256) return { ok: false, why: 'internal: no sha256 supplied to tiktokEventPayloadCheck' };
        const h = tiktokHashUserField(f, v, sha256);
        if (!h.ok) return { ok: false, why: `events[${i}]: ${h.why}` };
        if (h.value) { hashed.push(h.value); if (h.hashedHere) notes.push(`user.${f}`); }
      }
      if (hashed.length) user[f] = Array.isArray(user[f]) ? hashed : hashed[0]; else delete user[f];
    }
    const { user: _rawUser, ...evNoUser } = ev;
    out.push({ ev: evNoUser, user });
  }
  const hashedHere = [...new Set(notes)];
  return {
    ok: true, source: src, events: out, hashedHere,
    note: hashedHere.length ? `Normalized and SHA-256 hashed ${hashedHere.join(', ')} before sending, exactly as TikTok specifies — raw values are never put on the wire. Values that already were 64-character hashes were passed through untouched.` : '',
  };
}

/** The dispatched body. `test_event_code` is TOP-LEVEL, beside `data`, not inside an event. */
export function tiktokEventTrackBody({ eventSource, eventSourceId, events, testEventCode = null }) {
  return {
    event_source: String(eventSource).toLowerCase(),
    event_source_id: String(eventSourceId),
    ...(testEventCode ? { test_event_code: String(testEventCode) } : {}),
    data: events.map(({ ev, user }) => ({
      event: String(ev.event),
      event_time: Number(ev.eventTime),
      ...(ev.eventId ? { event_id: String(ev.eventId) } : {}),
      ...(Object.keys(user).length ? { user } : {}),
      ...(ev.properties ? { properties: ev.properties } : {}),
      ...(ev.page ? { page: ev.page } : {}),
      ...(ev.app ? { app: ev.app } : {}),
      ...(ev.ad ? { ad: ev.ad } : {}),
      ...(ev.lead ? { lead: ev.lead } : {}),
      ...(ev.limitedDataUse != null ? { limited_data_use: !!ev.limitedDataUse } : {}),
    })),
  };
}

/** The one sentence every surface prints about where an event went. Test and live must never read the same. */
export function tiktokEventDeliveryNote(testEventCode, count) {
  return testEventCode
    ? `TEST MODE — ${count} event(s) sent with test_event_code "${testEventCode}". They appear in the Test Events tab of Events Manager and are EXCLUDED from reporting, attribution and optimisation. Nothing here affects live campaigns. Remove testEventCode to send for real.`
    : `LIVE — ${count} real event(s) sent. These enter TikTok's reporting and conversion optimisation, they are attributed to real people, and there is no endpoint that deletes them. ${TIKTOK_EVENT_TEST_CODE_NOTE}`;
}

export const TIKTOK_API_DEFAULT = 'https://business-api.tiktok.com/open_api/v1.3';

/** A TikTok refusal → { status, kind, message }. TikTok answers most refusals as HTTP 200 with a non-zero `code`. */
export function classifyTikTokError(err, { token = '' } = {}) {
  const d = err?.response?.data || {};
  const code = Number(d?.code);
  const said = scrubSecrets(`${d?.message || err?.message || 'no answer'}${Number.isFinite(code) && code ? ` (code ${code})` : ''}${d?.request_id ? ` [request ${d.request_id}]` : ''}`, [token]);
  if (ttEventTransient(err)) return { status: code === 40100 || Number(err?.response?.status) === 429 ? 429 : 502, kind: code === 40100 ? 'rate' : 'transient', message: `TikTok could not take the events right now: ${said}` };
  if (code === 40104 || code === 40105 || Number(err?.response?.status) === 401) return { status: 401, kind: 'auth', connector: 'tiktok_ads', message: `TikTok refused the access token; reconnect TikTok (${said}).` };
  return { status: 400, kind: 'permanent', message: `TikTok refused the events: ${said}` };
}

/**
 * Send Events API 2.0 events. `events[]` rows are { event, eventTime (unix SECONDS), eventId, user{email, phone,
 * external_id, ttclid, ttp, ip, user_agent}, properties, page|app|lead, limitedDataUse }.
 * @param {{fetch?:Function, accessToken:string, eventSource:string, eventSourceId:string, events:object[], testEventCode?:string, apiBase?:string}} input
 */
export async function sendTikTokEvents(input = {}) {
  const { fetch: f, accessToken, apiBase = TIKTOK_API_DEFAULT } = input;
  if (!accessToken) throw conversionError('Pass accessToken: a TikTok Marketing API token for the advertiser.', 401, { connector: 'tiktok_ads' });
  const v = tiktokEventPayloadCheck(input, sha256);
  if (!v.ok) throw conversionError(v.why);
  const testCode = input.testEventCode ? String(input.testEventCode).trim() : null;
  const body = tiktokEventTrackBody({ eventSource: v.source, eventSourceId: input.eventSourceId, events: v.events, testEventCode: testCode });
  let data;
  try {
    ({ data } = await requestJson(f, { method: 'POST', url: `${String(apiBase).replace(/\/+$/, '')}/event/track/`, json: body, headers: { 'Access-Token': accessToken } }));
    if (data && typeof data === 'object' && Number(data.code) !== 0) {
      throw Object.assign(new Error(`TikTok code ${data.code}`), { response: { status: 200, data, headers: {} } });
    }
  } catch (e) {
    const c = classifyTikTokError(e, { token: accessToken });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'tiktok_ads', response: e.response, ...(c.connector ? { connector: c.connector } : {}) });
  }
  return { ok: true, eventSource: v.source, eventSourceId: String(input.eventSourceId), sent: body.data.length, accepted: body.data.length,
    requestId: data?.request_id || null, testEventCode: testCode, hashedHere: v.hashedHere,
    note: `${tiktokEventDeliveryNote(testCode, body.data.length)}${v.note ? ' ' + v.note : ''}${v.source === 'app' ? ' ' + TIKTOK_EVENT_APP_ALLOWLIST_NOTE : ''}` };
}
