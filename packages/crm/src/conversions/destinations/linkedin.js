
import { createHash } from 'node:crypto';
import { requestJson } from '../http.js';
import { conversionError, scrubSecrets } from '../util.js';

/** LinkedIn's permission for every endpoint here. `r_ads` is additionally required. */
export const LI_CAPI_SCOPE = 'rw_conversions';

/**
 * The conversion behaviours LinkedIn accepts on a rule's `type`. Verbatim from the Conversion Rule API Schema —
 * NOT allowlisted for the sake of it: LinkedIn 400s an unknown value, and a 400 arriving after the user has been
 * told "creating your conversion rule" is worse than refusing for free with the list in hand.
 */
export const LI_CAPI_TYPES = ['ADD_TO_CART', 'DOWNLOAD', 'INSTALL', 'KEY_PAGE_VIEW', 'LEAD', 'PURCHASE', 'SIGN_UP',
  'OTHER', 'SAVE', 'START_CHECKOUT', 'SCHEDULE', 'VIEW_CONTENT', 'VIEW_VIDEO', 'ADD_BILLING_INFO', 'BOOK_APPOINTMENT',
  'REQUEST_QUOTE', 'SEARCH', 'SUBSCRIBE', 'AD_CLICK', 'AD_VIEW', 'COMPLETE_SIGNUP', 'SUBMIT_APPLICATION', 'PHONE_CALL',
  'INVITE', 'LOGIN', 'SHARE', 'DONATE', 'ADD_TO_LIST', 'START_TRIAL', 'OUTBOUND_CLICK', 'CONTACT', 'QUALIFIED_LEAD'];

/** Schema: "Default is LAST_TOUCH_BY_CAMPAIGN". */
export const LI_CAPI_ATTRIBUTION_TYPES = ['LAST_TOUCH_BY_CAMPAIGN', 'LAST_TOUCH_BY_CONVERSION'];

/** Schema `valueType`, default DYNAMIC (the event's own `conversionValue` wins). */
export const LI_CAPI_VALUE_TYPES = ['DYNAMIC', 'FIXED', 'NO_VALUE'];

/**
 * Attribution windows. 1/7/30/90 are universal; 365 is accepted ONLY for the five types LinkedIn names, and its own
 * error message spells out the rest of the list: "365 is not an available post-click window selection.
 * Available: [1, 7, 28, 30, 90]". Note LinkedIn's ERROR text mentions 28 while its SCHEMA table does not — we
 * publish the SCHEMA's set and let LinkedIn accept 28 if it wishes; offering a value only one of two vendor pages
 * documents is how an invented capability gets shipped.
 */
export const LI_CAPI_WINDOWS = [1, 7, 30, 90];
export const LI_CAPI_WINDOW_365 = 365;
export const LI_CAPI_WINDOW_365_TYPES = ['SUBMIT_APPLICATION', 'PURCHASE', 'ADD_TO_CART', 'QUALIFIED_LEAD', 'LEAD'];

/** `autoAssociationType` on POST /rest/conversions. Absent = associate with NOTHING, which is our default. */
export const LI_CAPI_AUTO_ASSOC = ['ALL_CAMPAIGNS', 'OBJECTIVE_BASED'];
/** LinkedIn: ALL_CAMPAIGNS "Automatically associates up to 200 ACTIVE campaigns with the conversion rule." */
export const LI_CAPI_AUTO_ASSOC_CAP = 200;

/** The only `conversionMethod` that can receive streamed events. Never caller-settable. */
export const LI_CAPI_METHOD = 'CONVERSIONS_API';

/** ConversionEventUser.userIds idType enum, verbatim. SHA256_IP_ADDRESS was added in a recent version. */
export const LI_CAPI_ID_TYPES = ['SHA256_EMAIL', 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', 'ACXIOM_ID',
  'PLAINTEXT_IP_ADDRESS', 'SHA256_IP_ADDRESS', 'GOOGLE_AID'];

/** "You can send up to 5,000 conversion events in a single batch request." */
export const LI_CAPI_BATCH_MAX = 5000;
/** "The timestamp must be within the past 90 days." */
export const LI_CAPI_EVENT_MAX_AGE_MS = 90 * 864e5;
/** "The maximum supported size of the list is 1 at the moment. If the list contains multiple values, only the first value is used." */
export const LI_CAPI_EXTERNAL_IDS_MAX = 1;
/** "Send a maximum of 600 requests per minute … and a maximum of 500,000 requests per day from your member access token." */
export const LI_CAPI_RATE_PER_MIN = 600;
export const LI_CAPI_RATE_PER_DAY = 500000;

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
/** IPv4 only — LinkedIn: "Currently, only IPv4 addresses are supported" for BOTH the plaintext and hashed forms. */
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const LEAD_URN_RE = /^urn:li:leadGenFormResponse:[\w.:-]+$/;

const sha256hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
/**
 * LinkedIn's email rule, VERBATIM: "It must be converted to lower case, without any whitespaces and then hashed in
 * SHA256 format. The result should be a HEX-encoded string with a maximum length of 64 characters."
 *
 * Reddit's canonicalisation (dots and +tags removed from the local part) is deliberately NOT applied: Reddit publishes
 * a worked example requiring it, LinkedIn publishes no such rule, so `Al.ice+Apple@Example.Com` legitimately hashes
 * differently for the two. Copying a neighbouring platform's normalization ships a valid, accepted hash that matches
 * nobody; do exactly what is published and no more.
 *
 * Already-hashed input is passed through lowercased and NEVER double-hashed.
 */
export function hashEmail(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return '';
  if (SHA256_HEX_RE.test(s)) return s.toLowerCase();
  return sha256hex(s.toLowerCase().replace(/\s+/g, ''));
}

/**
 * SHA256_IP_ADDRESS: "hashed using SHA256 … The result should be a HEX-encoded string of exactly 64 characters."
 * LinkedIn documents NO salt on our side (the salt it mentions is the one IT applies to a PLAINTEXT_IP_ADDRESS),
 * so we add none. Returns '' for anything that is not IPv4 rather than hashing a malformed string into a
 * plausible-looking digest.
 */
export function hashIp(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return '';
  if (SHA256_HEX_RE.test(s)) return s.toLowerCase();
  if (!IPV4_RE.test(s)) return '';
  return sha256hex(s);
}

/** True when `v` is already a 64-char hex digest. Exported so a route can refuse a "hash" that plainly is not one. */
export const isSha256Hex = (v) => SHA256_HEX_RE.test(String(v == null ? '' : v).trim());

/**
 * The attribution-window refusal, as a PURE function so a check RUNS it rather than reading the route.
 * Returns a message string, or '' when the combination is legal.
 */
export function windowError(type, postClick, viewThrough) {
  const allows365 = LI_CAPI_WINDOW_365_TYPES.includes(String(type || '').toUpperCase());
  for (const [label, v] of [['postClickAttributionWindowSize', postClick], ['viewThroughAttributionWindowSize', viewThrough]]) {
    if (v == null || v === '') continue;
    const n = Number(v);
    if (LI_CAPI_WINDOWS.includes(n)) continue;
    if (n === LI_CAPI_WINDOW_365) {
      if (allows365) continue;
      return `${label} of 365 days is only supported for conversion types ${LI_CAPI_WINDOW_365_TYPES.join(', ')} — `
        + `this rule is type ${type}. Use one of ${LI_CAPI_WINDOWS.join(', ')}.`;
    }
    return `${label} must be one of ${LI_CAPI_WINDOWS.join(', ')}`
      + (allows365 ? ` or ${LI_CAPI_WINDOW_365} (allowed for type ${type})` : '') + ` — got ${v}.`;
  }
  return '';
}

/**
 * Normalise a caller's timestamp to epoch MILLISECONDS.
 *
 * LinkedIn warns in terms: "If your source records conversion timestamp in seconds, please insert 000 at the end to
 * transform it to milliseconds." A seconds value sent as-is lands in 1970 and LinkedIn answers a 90-day validation
 * error that names the wrong problem, so the caller hunts a clock bug that is really a unit bug. A 10-digit epoch
 * is unambiguously seconds (millisecond epochs have had 13 digits since 2001 and will until 2286), so we convert —
 * and DISCLOSE it, because silently repairing input is how a real upstream bug stays invisible.
 */
export function normalizeHappenedAt(value, nowMs = Date.now()) {
  const raw = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim())
    : value instanceof Date ? value.getTime()
      : typeof value === 'string' ? Date.parse(value)
        : Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return { ms: null, error: 'conversionHappenedAt must be an epoch timestamp in milliseconds (or an ISO date).', note: '' };
  let ms = raw; let note = '';
  if (raw < 1e12) { ms = Math.round(raw * 1000); note = 'conversionHappenedAt looked like epoch SECONDS and was converted to milliseconds.'; }
  const age = nowMs - ms;
  if (age > LI_CAPI_EVENT_MAX_AGE_MS) {
    return { ms, note, error: `conversionHappenedAt is ${Math.floor(age / 864e5)} days old — LinkedIn rejects any conversion older than 90 days.` };
  }
  if (ms - nowMs > 36e5) return { ms, note, error: 'conversionHappenedAt is in the future.' };
  return { ms, note, error: '' };
}

/**
 * Build the `user` object from a caller's plaintext-or-hashed inputs, hashing everything that must be hashed.
 *
 * THE SHAPE RULE THAT IS EASY TO GET WRONG AND THAT LINKEDIN 422s: `userIds` is REQUIRED even when the user is
 * identified some other way — "If you include userInfo or externalIds or lead without any valid idType in userIds,
 * you must use an empty list [] for userIds." So we always emit the key.
 *
 * Returns { user, idKinds, notes, error }. `error` is a caller-facing refusal string; nothing in it echoes a value.
 */
export function buildConversionUser(input = {}) {
  const notes = [];
  const userIds = [];
  const add = (idType, idValue) => { if (idValue) userIds.push({ idType, idValue }); };

  add('SHA256_EMAIL', hashEmail(input.email ?? input.emailSha256));
  if (input.email && input.emailSha256) {
    const fromPlain = hashEmail(input.email);
    const given = String(input.emailSha256).trim().toLowerCase();
    if (!isSha256Hex(given)) return { error: 'emailSha256 is not a 64-character hex SHA-256 digest.' };
    if (fromPlain !== given) {
      return { error: 'email and emailSha256 disagree — the supplied digest is not the SHA-256 of the supplied address under '
        + "LinkedIn's normalization (lowercase, whitespace removed). Send one or the other, not both." };
    }
  }
  if (input.emailSha256 && !input.email && !isSha256Hex(String(input.emailSha256).trim())) {
    return { error: 'emailSha256 is not a 64-character hex SHA-256 digest. To have it hashed here, pass the plain address as `email` instead.' };
  }

  if (input.liFatId) add('LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', String(input.liFatId).trim());
  if (input.acxiomId) add('ACXIOM_ID', String(input.acxiomId).trim());
  if (input.googleAid) add('GOOGLE_AID', String(input.googleAid).trim());

  const rawIp = input.ipAddress ?? input.ip;
  if (rawIp) {
    const s = String(rawIp).trim();
    if (input.ipPlaintext === true) {
      if (!IPV4_RE.test(s)) return { error: 'ipAddress must be an IPv4 address — LinkedIn supports IPv4 only.' };
      add('PLAINTEXT_IP_ADDRESS', s);
    } else {
      const h = hashIp(s);
      if (!h) return { error: 'ipAddress must be an IPv4 address (or a 64-char SHA-256 digest of one) — LinkedIn supports IPv4 only.' };
      add('SHA256_IP_ADDRESS', h);
      if (!isSha256Hex(s)) notes.push('The IP address was SHA-256 hashed before sending; the plaintext never left this server.');
    }
  }

  const user = { userIds };

  const first = String(input.firstName || '').trim();
  const last = String(input.lastName || '').trim();
  if (first || last) {
    if (!first || !last) return { error: 'userInfo needs BOTH firstName and lastName — LinkedIn rejects one without the other. Omit both, or send both.' };
    user.userInfo = { firstName: first, lastName: last };
    for (const k of ['companyName', 'title']) if (input[k]) user.userInfo[k] = String(input[k]).trim();
    if (input.countryCode) {
      const cc = String(input.countryCode).trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(cc)) return { error: 'countryCode must be a two-letter ISO country code (e.g. "US").' };
      user.userInfo.countryCode = cc;
    }
  }

  if (input.lead) {
    const lead = String(input.lead).trim();
    if (!LEAD_URN_RE.test(lead)) return { error: 'lead must be a LinkedIn lead-gen form response URN, e.g. "urn:li:leadGenFormResponse:1234".' };
    user.lead = lead;
  }

  if (input.externalIds != null) {
    const list = (Array.isArray(input.externalIds) ? input.externalIds : [input.externalIds])
      .map((v) => String(v == null ? '' : v).trim()).filter(Boolean);
    if (list.length > LI_CAPI_EXTERNAL_IDS_MAX) {
      return { error: `LinkedIn accepts at most ${LI_CAPI_EXTERNAL_IDS_MAX} externalId per event and silently ignores the rest — send one.` };
    }
    if (list.length) user.externalIds = list;
  }

  const hasAny = userIds.length > 0 || !!user.userInfo || !!user.lead || !!(user.externalIds && user.externalIds.length);
  if (!hasAny) {
    return { error: 'A conversion event needs at least one way to identify the person: email, liFatId (the li_fat_id click id), '
      + 'ipAddress, googleAid, acxiomId, both firstName and lastName, an externalId, or a lead URN.' };
  }

  return { user, idKinds: userIds.map((u) => u.idType), notes, error: '' };
}

/** `urn:lla:llaPartnerConversion:<id>` — note the `lla` namespace, NOT `li`. Accepts a bare id or a full URN. */
export function conversionUrn(idOrUrn) {
  const s = String(idOrUrn == null ? '' : idOrUrn).trim();
  if (!s) return '';
  if (/^urn:lla:llaPartnerConversion:\d+$/.test(s)) return s;
  if (/^\d+$/.test(s)) return `urn:lla:llaPartnerConversion:${s}`;
  return '';
}

/** `urn:li:sponsoredCampaign:<id>`. Accepts a bare id or a full URN. */
export function campaignUrn(idOrUrn) {
  const s = String(idOrUrn == null ? '' : idOrUrn).trim();
  if (!s) return '';
  if (/^urn:li:sponsoredCampaign:\d+$/.test(s)) return s;
  if (/^\d+$/.test(s)) return `urn:li:sponsoredCampaign:${s}`;
  return '';
}

/**
 * Build ONE `/rest/conversionEvents` element. Returns { event, notes, error }.
 * `conversionValue.amount` is a DECIMAL STRING in LinkedIn's schema ("50.0"), not a number — sending a JSON number
 * is a different type and a 400.
 */
export function buildConversionEvent(input = {}, nowMs = Date.now()) {
  const conversion = conversionUrn(input.conversionId ?? input.conversion);
  if (!conversion) return { error: 'conversionId must be a LinkedIn conversion rule id (e.g. 123456) or its urn:lla:llaPartnerConversion:… URN.' };

  const t = normalizeHappenedAt(input.conversionHappenedAt ?? input.happenedAt ?? nowMs, nowMs);
  if (t.error) return { error: t.error };

  const u = buildConversionUser(input);
  if (u.error) return { error: u.error };

  const event = { conversion, conversionHappenedAt: t.ms, user: u.user };

  if (input.amount != null && input.amount !== '') {
    const amt = Number(input.amount);
    if (!Number.isFinite(amt) || amt < 0) return { error: 'amount must be a non-negative number.' };
    const cc = String(input.currencyCode || 'USD').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cc)) return { error: 'currencyCode must be a three-letter ISO currency code (e.g. "USD").' };
    event.conversionValue = { currencyCode: cc, amount: String(amt) };
  }
  if (input.eventId) event.eventId = String(input.eventId).trim();

  const notes = [...(u.notes || [])];
  if (t.note) notes.push(t.note);
  return { event, notes, error: '' };
}

/**
 * eventId is NOT a retry guard. LinkedIn's deduplication page scopes it precisely: "If we receive an Insight Tag event
 * and a Conversions API event from the same account with the same eventId, we discard the Conversions API event." It
 * dedupes BROWSER against SERVER. Nothing published says two Conversions API events sharing an eventId are collapsed,
 * so a retried POST can double-count and must be guarded by the caller's own idempotency, never by eventId. The hub
 * therefore never auto-resends to LinkedIn after an ambiguous failure.
 */
export const LI_CAPI_EVENT_ID_IS_NOT_IDEMPOTENCY = true;

export const LINKEDIN_API_DEFAULT = 'https://api.linkedin.com';
/** LinkedIn's Marketing API version header, YYYYMM. Overridable per call. */
export const LINKEDIN_VERSION_DEFAULT = '202611';
export const LINKEDIN_VERSION_RE = /^20\d{2}(0[1-9]|1[0-2])$/;

export function linkedinHeaders(token, version = LINKEDIN_VERSION_DEFAULT, extra = {}) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0', 'LinkedIn-Version': LINKEDIN_VERSION_RE.test(String(version)) ? String(version) : LINKEDIN_VERSION_DEFAULT, ...extra };
}

/** A LinkedIn refusal → { status, kind, message }. A 401 is the token; a 403 is usually the missing rw_conversions scope. */
export function classifyLinkedInError(err, { token = '' } = {}) {
  const s = Number(err?.response?.status) || 0;
  const d = err?.response?.data;
  const said = scrubSecrets(typeof d === 'string' ? d : d?.message || (d ? JSON.stringify(d) : err?.message || ''), [token]);
  if (s === 401) return { status: 401, kind: 'auth', connector: 'linkedin', message: `LinkedIn refused the access token; reconnect LinkedIn (${said}).` };
  if (s === 403) return { status: 403, kind: 'permanent', message: `LinkedIn refused the upload (403). Sending conversions needs the ${LI_CAPI_SCOPE} permission on the connected member, and the member needs a role on the ad account that owns the conversion rule (${said}).` };
  if (s === 429) return { status: 429, kind: 'rate', message: `LinkedIn is throttling this token (it allows ${LI_CAPI_RATE_PER_MIN} requests a minute); wait before sending again (${said}).` };
  if (!s || s >= 500) return { status: 502, kind: 'transient', message: `LinkedIn could not take the conversions right now (${said || 'no answer'}).` };
  return { status: s, kind: 'permanent', message: `LinkedIn refused the conversions: ${said}` };
}

/**
 * Send conversion events. Each input row is buildConversionEvent's input (conversionId or the call's default,
 * conversionHappenedAt, email / liFatId / ipAddress / name / externalIds / lead, amount + currencyCode, eventId).
 * @param {{fetch?:Function, accessToken:string, conversionId?:string|number, events:object[], apiBase?:string, version?:string, now?:number}} input
 */
export async function sendLinkedInConversions(input = {}) {
  const { fetch: f, accessToken, conversionId, events, apiBase = LINKEDIN_API_DEFAULT, version = LINKEDIN_VERSION_DEFAULT, now = Date.now() } = input;
  if (!accessToken) throw conversionError('Pass accessToken: a LinkedIn member token with rw_conversions.', 401, { connector: 'linkedin' });
  const rows = Array.isArray(events) ? events : (events ? [events] : []);
  if (!rows.length) throw conversionError('Pass at least one event in `events`, each with a conversionId, when it happened, and at least one way to identify the person.');
  if (rows.length > LI_CAPI_BATCH_MAX) throw conversionError(`LinkedIn accepts at most ${LI_CAPI_BATCH_MAX} conversion events per request; send them in batches of ${LI_CAPI_BATCH_MAX}.`);
  const built = []; const notes = new Set();
  for (let i = 0; i < rows.length; i++) {
    const b = buildConversionEvent({ conversionId, ...rows[i] }, now);
    if (b.error) throw conversionError(`events[${i}]: ${b.error}`);
    built.push(b.event); for (const n of b.notes || []) notes.add(n);
  }
  const batch = built.length > 1;
  try {
    await requestJson(f, { method: 'POST', url: `${String(apiBase).replace(/\/+$/, '')}/rest/conversionEvents`, json: batch ? { elements: built } : built[0],
      headers: linkedinHeaders(accessToken, version, batch ? { 'X-RestLi-Method': 'BATCH_CREATE' } : {}) });
  } catch (e) {
    const c = classifyLinkedInError(e, { token: accessToken });
    throw conversionError(c.message, c.status, { kind: c.kind, platform: 'linkedin', response: e.response, ...(c.connector ? { connector: c.connector } : {}) });
  }
  const idKinds = new Set();
  for (const e of built) {
    for (const u of (e.user?.userIds || [])) idKinds.add(u.idType);
    if (e.user?.userInfo) idKinds.add('name'); if (e.user?.lead) idKinds.add('lead'); if (e.user?.externalIds?.length) idKinds.add('externalId');
  }
  return { ok: true, sent: built.length, accepted: built.length, batch, identifiers: [...idKinds],
    note: `LinkedIn ACCEPTED ${built.length} conversion event(s); accepted is not matched. Matching happens on LinkedIn's side against ${[...idKinds].join(', ') || 'no identifier'}, and there is no API that reports the match rate.${notes.size ? ` ${[...notes].join(' ')}` : ''}` };
}
