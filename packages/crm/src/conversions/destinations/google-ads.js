import { createHash } from 'node:crypto';
import { requestJson } from '../http.js';
import { conversionError, scrubSecrets } from '../util.js';

export const DM_BASE = 'https://datamanager.googleapis.com/v1';
/** The ONLY scope the ingestion methods accept (discovery: every IngestionService and UserListService method). */
export const DM_SCOPE = 'https://www.googleapis.com/auth/datamanager';
/** limits page: "10,000 AudienceMember resources", "2,000 Event resources", "10 user identifiers in the UserData". */
export const DM_MAX_MEMBERS = 10000;
export const DM_MAX_EVENTS = 2000;
export const DM_MAX_IDENTIFIERS = 10;
/** Upload key types that make a list Customer Match (create-audience guide). GA4 audiences read PSEUDONYMOUS_ID and are not. */
export const DM_CUSTOMER_MATCH_KEYS = Object.freeze(['CONTACT_ID', 'MOBILE_ID', 'USER_ID']);

const sha = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const dmIsHashed = (v) => /^[0-9a-f]{64}$/i.test(String(v || '').trim());
const str = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));
const fail = (error) => ({ error });

/** formatting guide: lowercase + trim; for gmail.com / googlemail.com ALSO remove every dot before the @ and the
 *  `+` and everything after it in the local part. Other domains keep their dots and plus signs. null = not an email. */
export function dmNormalizeEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1 || at === e.length - 1 || /\s/.test(e) || !/\.[a-z0-9-]+$/.test(e.slice(at + 1))) return null;
  let local = e.slice(0, at); const domain = e.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') { local = local.split('+')[0].replace(/\./g, ''); if (!local) return null; }
  return `${local}@${domain}`;
}
/** E.164 ("a +, the country code, then digits only"). A number without a country code is never guessed. */
export function dmNormalizePhone(v) {
  const raw = String(v || '').trim(); if (!raw) return null;
  const d = raw.replace(/[^\d+]/g, '');
  let n = null;
  if (d.startsWith('+')) n = d.slice(1).replace(/\D/g, '');
  else if (d.startsWith('00')) n = d.slice(2);
  if (!n || n.length < 8 || n.length > 15) return null;
  return `+${n}`;
}
const NAME_PREFIX = /^(mr|mrs|ms|miss|mx|dr|prof|sir|madam)\.?\s+/;
const NAME_SUFFIX = /[\s,]+(jr|sr|ii|iii|iv|v|phd|md|esq)\.?$/;
export function dmNormalizeName(v, kind = 'given') {
  let s = String(v || '').trim().toLowerCase(); if (!s) return null;
  if (kind === 'given') s = s.replace(NAME_PREFIX, ''); else s = s.replace(NAME_SUFFIX, '');
  s = s.trim(); return s || null;
}
export const dmHashEmail = (v) => (dmIsHashed(v) ? String(v).trim().toLowerCase() : (dmNormalizeEmail(v) ? sha(dmNormalizeEmail(v)) : null));
export const dmHashPhone = (v) => (dmIsHashed(v) ? String(v).trim().toLowerCase() : (dmNormalizePhone(v) ? sha(dmNormalizePhone(v)) : null));
export const dmHashName = (v, kind) => (dmIsHashed(v) ? String(v).trim().toLowerCase() : (dmNormalizeName(v, kind) ? sha(dmNormalizeName(v, kind)) : null));

/** Google's own worked examples (send-audience-members guide): raw value → the hex digest Google printed. */
export const DM_VECTORS = [
  { kind: 'email', raw: 'dana@example.com', hex: '07e2f1394b0ea80e2adca010ea8318df697001a005ba7452720edda4b0ce57b3' },
  { kind: 'email', raw: 'DanaM@example.com', hex: '1df6b43bc68dd38eca94e6a65b4f466ae537b796c81a526918b40ac4a7b906c7' },
  { kind: 'email', raw: 'ALEXF@example.com', hex: '19de0a9906ebee29fe82087be5ec44f3c01e40730bc808b663c71f19dd6b12f2' },
  { kind: 'email', raw: ['quinn', 'CYMBALGROUP.com'].join('@'), hex: '05bb62526f091b45d20e243d194766cca8869137421047dc53fa4876d111a6f0' },
  { kind: 'email', raw: ['cloudySanFrancisco', 'GMAIL.com'].join('@'), hex: '223ebda6f6889b1494551ba902d9d381daf2f642bae055888e96343d53e9f9c4' },
  { kind: 'phone', raw: '+1-800-555-0100', hex: 'fb4f73a6ec5fdb7077d564cdd22c3554b43ce49168550c3b12c547b78c517b30' },
  { kind: 'phone', raw: '+1 800-555-0101', hex: '61d6c2976b5d92b1ad63073a12fddd26040cd980067d03a93dd1cc50f1a3ac68' },
  { kind: 'phone', raw: '+1-800-555-0110', hex: '525c2390a4e2a9766fa8ddc341dd10414603baebefa401f5a5e29f55e176525d' },
];

/**
 * One person → Data Manager `UserIdentifier[]` (hex digests). Accepts email/emails, phone/phones, and an address made
 * of firstName + lastName + countryCode + postalCode — Google: "If you provide an address … you must include all four"
 * (regionCode and postalCode are NOT hashed). Returns {identifiers, rejected:[reason]}; at most 10 identifiers.
 */
export function dmUserIdentifiers(p = {}) {
  const ids = []; const rejected = [];
  const list = (a, b) => [...(Array.isArray(a) ? a : a != null && a !== '' ? [a] : []), ...(Array.isArray(b) ? b : b != null && b !== '' ? [b] : [])];
  for (const e of list(p.email, p.emails)) { const h = dmHashEmail(e); if (h) ids.push({ emailAddress: h }); else rejected.push('an email that is not an email address'); }
  for (const ph of list(p.phone, p.phones)) { const h = dmHashPhone(ph); if (h) ids.push({ phoneNumber: h }); else rejected.push('a phone without a +country code (E.164)'); }
  const fn = p.firstName ?? p.givenName, ln = p.lastName ?? p.familyName, cc = p.countryCode ?? p.regionCode ?? p.country, pc = p.postalCode ?? p.zip;
  if ([fn, ln, cc, pc].some((x) => x != null && String(x).trim())) {
    const g = dmHashName(fn, 'given'), f = dmHashName(ln, 'family');
    const region = String(cc || '').trim().toUpperCase(); const postal = String(pc || '').trim();
    if (g && f && /^[A-Z]{2}$/.test(region) && postal) ids.push({ address: { givenName: g, familyName: f, regionCode: region, postalCode: postal } });
    else rejected.push('an address missing one of firstName, lastName, countryCode (2 letters) and postalCode, which Google needs together');
  }
  const seen = new Set(); const uniq = ids.filter((x) => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; });
  return { identifiers: uniq.slice(0, DM_MAX_IDENTIFIERS), rejected, truncated: Math.max(0, uniq.length - DM_MAX_IDENTIFIERS) };
}

/** The ingestion `Destination`. Direct access sets loginAccount to the operating account; a manager login sets it to the manager. */
export function dmDestination({ customerId, loginCustomerId = '', productDestinationId = '' }) {
  const cid = String(customerId || '').replace(/\D/g, ''); const lc = String(loginCustomerId || '').replace(/\D/g, '');
  return { operatingAccount: { accountType: 'GOOGLE_ADS', accountId: cid }, loginAccount: { accountType: 'GOOGLE_ADS', accountId: lc || cid },
    ...(productDestinationId ? { productDestinationId: String(productDestinationId) } : {}) };
}
/** Resource-management requests carry the access path as headers instead (`login-account`), never ingestion ones. */
export function dmHeaders(tok, loginCustomerId = '') {
  const h = { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' };
  const lc = String(loginCustomerId || '').replace(/\D/g, '');
  if (lc) h['login-account'] = `accountTypes/GOOGLE_ADS/accounts/${lc}`;
  return h;
}
export const dmParent = (customerId) => `accountTypes/GOOGLE_ADS/accounts/${String(customerId || '').replace(/\D/g, '')}`;

const EVENT_SOURCE = { web: 'WEB', app: 'APP', offline: 'IN_STORE', phone_call: 'PHONE', business_messaging: 'MESSAGE', chat: 'MESSAGE', crm: 'OTHER', email: 'OTHER', system_generated: 'OTHER', other: 'OTHER' };
const consentVal = (v) => { const s = String(v || '').toUpperCase(); return s === 'GRANTED' || s === 'CONSENT_GRANTED' || s === 'TRUE' ? 'CONSENT_GRANTED' : s === 'DENIED' || s === 'CONSENT_DENIED' || s === 'FALSE' ? 'CONSENT_DENIED' : null; };
/** Hub/consent shape {adUserData, adPersonalization} → Data Manager Consent, or null when neither is stated. */
export function dmConsent(c) {
  if (!c || typeof c !== 'object') return null;
  const o = {}; const a = consentVal(c.adUserData), p = consentVal(c.adPersonalization);
  if (a) o.adUserData = a; if (p) o.adPersonalization = p;
  return Object.keys(o).length ? o : null;
}

/**
 * ONE conversion → a Data Manager `Event`. Input is either the conversions hub's canonical event (eventId, eventTime in
 * unix seconds, value, currency, actionSource, user{…}, clickIds{gclid,gbraid,wbraid}, items[], consent) or the
 * direct-tool shape (transactionId, conversionTime, conversionValue, gclid, email …). Google requires eventTimestamp
 * and eventSource, and at least one identifier: a gclid / gbraid / wbraid, or userData (send-events guide).
 */
export function dmEvent(ev = {}, { index = 0 } = {}) {
  const at = `events[${index}]`;
  const u = ev.user && typeof ev.user === 'object' ? ev.user : ev;
  const c = { ...(ev.clickIds || {}), ...(ev.gclid ? { gclid: ev.gclid } : {}), ...(ev.gbraid ? { gbraid: ev.gbraid } : {}), ...(ev.wbraid ? { wbraid: ev.wbraid } : {}) };
  const tRaw = ev.eventTime ?? ev.conversionTime ?? ev.timestamp;
  let ms = null;
  if (typeof tRaw === 'number' || /^\d+(\.\d+)?$/.test(String(tRaw ?? ''))) { const n = Number(tRaw); ms = n > 1e12 ? n : n * 1000; }
  else if (tRaw) { const p = Date.parse(String(tRaw)); ms = Number.isFinite(p) ? p : null; }
  if (ms == null) return fail(`${at} needs a conversion time (eventTime / conversionTime: unix seconds or an ISO date).`);
  const out = { eventTimestamp: new Date(ms).toISOString(), eventSource: EVENT_SOURCE[String(ev.actionSource || '').toLowerCase()] || (ev.eventSource && /^[A-Z_]+$/.test(ev.eventSource) ? ev.eventSource : 'WEB') };
  const tx = str(ev.transactionId ?? ev.eventId ?? ev.orderId, 200); if (tx) out.transactionId = tx;
  const val = ev.conversionValue ?? ev.value;
  if (val != null && val !== '') { const v = Number(val); if (!Number.isFinite(v) || v < 0) return fail(`${at}.value must be a number of 0 or more.`); out.conversionValue = v; }
  const cur = str(ev.currency ?? ev.currencyCode, 3).toUpperCase(); if (cur) { if (!/^[A-Z]{3}$/.test(cur)) return fail(`${at}.currency must be a 3-letter ISO code.`); out.currency = cur; }
  if (out.conversionValue > 0 && !out.currency) return fail(`${at} has a value but no currency.`);
  const ad = {}; for (const k of ['gclid', 'gbraid', 'wbraid', 'dclid']) if (c[k]) ad[k] = String(c[k]).slice(0, 500);
  if (u.ipAddress && !Object.keys(ad).length) ad.landingPageDeviceInfo = { ipAddress: String(u.ipAddress).slice(0, 64), ...(u.userAgent ? { userAgent: String(u.userAgent).slice(0, 512) } : {}) };
  if (Object.keys(ad).length) out.adIdentifiers = ad;
  const id = dmUserIdentifiers({ email: u.email, phone: u.phone, firstName: u.firstName, lastName: u.lastName, countryCode: u.country ?? u.countryCode, postalCode: u.zip ?? u.postalCode });
  if (id.identifiers.length) out.userData = { userIdentifiers: id.identifiers };
  if (!out.adIdentifiers && !out.userData) return fail(`${at} has nothing Google can match: send a gclid / gbraid / wbraid / dclid, or an email or E.164 phone (or a full name + country + postal code).`);
  const items = Array.isArray(ev.items) ? ev.items.filter((i) => i && (i.id || i.sku)).slice(0, 200) : [];
  if (items.length) out.cartData = { items: items.map((i) => ({ merchantProductId: String(i.id ?? i.sku).slice(0, 100), quantity: String(Math.max(1, Math.round(Number(i.quantity) || 1))), ...(i.price != null && Number.isFinite(Number(i.price)) ? { unitPrice: Number(i.price) } : {}) })) };
  const cs = dmConsent(ev.consent); if (cs) out.consent = cs;
  return { event: out };
}

/** Google's error envelope (google.rpc.Status) → one sentence that keeps the reason, the field and the request id. */
export function dmErrorText(data, status) {
  const e = data?.error || {};
  const details = Array.isArray(e.details) ? e.details : [];
  const reason = details.map((d) => d?.reason).filter(Boolean)[0] || '';
  const fields = details.flatMap((d) => (Array.isArray(d?.fieldViolations) ? d.fieldViolations : [])).map((v) => `${v.field}: ${v.description}${v.reason ? ` (${v.reason})` : ''}`);
  const reqId = details.map((d) => d?.requestId).filter(Boolean)[0] || '';
  const msg = String(e.message || '').trim() || `HTTP ${status || e.code || '?'}`;
  return `${msg}${reason && !msg.includes(reason) ? ` [${reason}]` : ''}${fields.length ? ` — ${fields.slice(0, 5).join('; ')}` : ''}${reqId ? ` (request ${reqId})` : ''}`.slice(0, 900);
}
/** True when Google refused because the token does not carry the datamanager scope (reconnect, not a bug). */
export function dmScopeMissing(data, status) {
  const e = data?.error || {};
  const s = JSON.stringify(e);
  return status === 403 && /ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes|insufficientPermissions/i.test(s);
}
/** True when the Data Manager API is not enabled on the calling Cloud project (an operator problem, never the user's). */
export const dmServiceDisabled = (data, status) => status === 403 && /SERVICE_DISABLED|has not been used in project|is disabled/i.test(JSON.stringify(data?.error || {}));

/** requestStatus:retrieve → a short per-destination summary. */
export function dmStatusView(d = {}) {
  return (Array.isArray(d.requestStatusPerDestination) ? d.requestStatusPerDestination : []).map((r) => {
    const st = r.audienceMembersIngestionStatus?.userDataIngestionStatus || r.audienceMembersRemovalStatus?.userDataRemovalStatus || null;
    return { status: r.requestStatus || 'REQUEST_STATUS_UNKNOWN', destination: r.destination?.productDestinationId || null,
      records: st?.recordCount != null ? Number(st.recordCount) : r.eventsIngestionStatus?.recordCount != null ? Number(r.eventsIngestionStatus.recordCount) : null,
      matchRate: st?.uploadMatchRateRange || null,
      errors: (r.errorInfo?.errorCounts || []).map((x) => `${String(x.reason || '').replace(/^PROCESSING_ERROR_(REASON_)?/, '')} ×${x.recordCount || '?'}`),
      warnings: (r.warningInfo?.warningCounts || []).map((x) => `${String(x.reason || '').replace(/^PROCESSING_WARNING_(REASON_)?/, '')} ×${x.recordCount || '?'}`) };
  });
}

/** A Data Manager refusal → { status, kind, message }. */
export function classifyGoogleAdsError(err, { token = '' } = {}) {
  const s = Number(err?.response?.status) || 0;
  const d = err?.response?.data;
  const text = scrubSecrets(d && typeof d === 'object' ? dmErrorText(d, s) : (d || err?.message || 'no answer'), [token]);
  if (s === 401) return { status: 401, kind: 'auth', connector: 'google_ads', message: `Google refused the access token; reconnect Google Ads (${text}).` };
  if (dmScopeMissing(d, s)) return { status: 401, kind: 'auth', connector: 'google_ads', message: `The Google token does not carry the datamanager scope (${DM_SCOPE}); reconnect Google Ads granting it (${text}).` };
  if (dmServiceDisabled(d, s)) return { status: 503, kind: 'permanent', message: `The Data Manager API is not enabled on the Google Cloud project that owns the OAuth client; enable it there (${text}).` };
  if (s === 429) return { status: 429, kind: 'rate', message: `Google is rate-limiting the upload; wait and send the same batch again (${text}).` };
  if (!s || s >= 500) return { status: 502, kind: 'transient', message: `Google could not take the conversions right now (${text}).` };
  return { status: s, kind: 'permanent', message: `Google refused the conversions: ${text}` };
}

/**
 * Upload conversions for one UPLOAD_CLICKS conversion action. Rows are hub events or the direct shape dmEvent reads.
 * The same transactionId sent again is treated by Google as an adjustment, not a second sale.
 * @param {{fetch?:Function, accessToken:string, customerId:string, loginCustomerId?:string, conversionActionId:string,
 *          events:object[], validateOnly?:boolean, consent?:object, base?:string}} input
 */
export async function sendGoogleAdsConversions(input = {}) {
  const { fetch: f, accessToken, customerId, loginCustomerId = '', conversionActionId, events, validateOnly = false, consent, base = DM_BASE } = input;
  if (!accessToken) throw conversionError(`Pass accessToken: a Google OAuth token carrying ${DM_SCOPE}.`, 401, { connector: 'google_ads' });
  const cid = String(customerId || '').replace(/\D/g, '');
  if (!cid) throw conversionError('Pass customerId: the Google Ads account (digits, dashes allowed).');
  const conv = String(conversionActionId || '').replace(/\D/g, '');
  if (!conv) throw conversionError('Pass conversionActionId: an UPLOAD_CLICKS ("Website (Import from clicks)") conversion action id.');
  const raw = Array.isArray(events) ? events : [];
  if (!raw.length) throw conversionError(`Pass events: 1 to ${DM_MAX_EVENTS} conversions, each with a time and a gclid / gbraid / wbraid or the customer's email or phone.`);
  if (raw.length > DM_MAX_EVENTS) throw conversionError(`Google takes at most ${DM_MAX_EVENTS} conversions per upload; this had ${raw.length}. Nothing was sent.`);
  const out = [];
  for (let i = 0; i < raw.length; i++) { const r = dmEvent(raw[i], { index: i }); if (r.error) throw conversionError(`${r.error} Nothing was sent.`); out.push(r.event); }
  const body = { destinations: [dmDestination({ customerId: cid, loginCustomerId, productDestinationId: conv })], events: out, encoding: 'HEX', ...(validateOnly ? { validateOnly: true } : {}) };
  const cs = dmConsent(consent); if (cs) body.consent = cs;
  let d;
  try {
    ({ data: d } = await requestJson(f, { method: 'POST', url: `${String(base).replace(/\/+$/, '')}/events:ingest`, json: body, headers: { Authorization: `Bearer ${accessToken}` } }));
  } catch (e) {
    const c = classifyGoogleAdsError(e, { token: accessToken });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'google_ads', response: e.response, ...(c.connector ? { connector: c.connector } : {}) });
  }
  const warnings = (d?.fieldWarnings || []).map((w) => `${w.field || ''}: ${w.description || w.reason || ''}`).slice(0, 10);
  return { ok: true, customerId: cid, conversionActionId: conv, sent: out.length, accepted: out.length, validateOnly: !!validateOnly, requestId: d?.requestId || null, warnings,
    note: validateOnly ? `Dry run passed: Google validated ${out.length} conversion(s) for conversion action ${conv}. Nothing was recorded.${warnings.length ? ` Warnings: ${warnings.join(' | ')}` : ''}`
      : `Google accepted ${out.length} conversion(s) for conversion action ${conv} on account ${cid}${d?.requestId ? ` (request ${d.requestId})` : ''}; identifiers were hashed before sending.${warnings.length ? ` Warnings: ${warnings.join(' | ')}` : ''} Google matches them asynchronously; requestStatus:retrieve with the requestId reports what was processed.` };
}

/** requestStatus:retrieve: what Google did with an upload. */
export async function googleAdsUploadStatus({ fetch: f, accessToken, requestId, base = DM_BASE } = {}) {
  if (!requestId) throw conversionError('Pass requestId (returned by sendGoogleAdsConversions).');
  try {
    const { data } = await requestJson(f, { url: `${String(base).replace(/\/+$/, '')}/requestStatus:retrieve`, query: { requestId }, headers: { Authorization: `Bearer ${accessToken}` } });
    return { ok: true, requestId, destinations: dmStatusView(data) };
  } catch (e) {
    const c = classifyGoogleAdsError(e, { token: accessToken });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'google_ads' });
  }
}
