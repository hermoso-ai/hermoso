
import { PhoneApiError } from './providers.js';

const str = (v) => String(v ?? '');
const num = (v) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const iso = (v) => { if (!v) return null; const t = Date.parse(str(v)); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const TW_API = 'https://api.twilio.com', TW_MSG = 'https://messaging.twilio.com', TW_LKP = 'https://lookups.twilio.com', TW_PRC = 'https://pricing.twilio.com', TN_API = 'https://api.telnyx.com/v2';

function twForm(obj = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) for (const x of v) p.append(k, str(x)); else p.append(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : str(v));
  }
  return p.toString();
}
async function tw(c, method, url, { form = null, query = null } = {}) {
  const r = await c.http({ method, url, params: query || undefined, data: form ? twForm(form) : undefined, auth: { username: c.user, password: c.pass }, headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {} });
  if (r.status >= 200 && r.status < 300) return r.data ?? {};
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  throw new PhoneApiError('twilio', r.status, d.code ?? null, str(d.message || d.detail || `HTTP ${r.status}`));
}
const twA = (c, p) => `${c.base?.api || TW_API}/2010-04-01/Accounts/${encodeURIComponent(c.sid)}${p}`;
const twM = (c, p) => `${c.base?.messaging || TW_MSG}${p}`;
const twL = (c, p) => `${c.base?.lookups || c.base?.api || TW_LKP}${p}`;
const twP = (c, p) => `${c.base?.pricing || c.base?.api || TW_PRC}${p}`;
async function tn(c, method, p, { body = null, query = null, form = null } = {}) {
  const r = await c.http({ method, url: `${c.base?.api || TN_API}${p}`, params: query || undefined, data: form ? twForm(form) : (body || undefined), headers: { Authorization: `Bearer ${c.key}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.status >= 200 && r.status < 300) return r.data ?? {};
  const e = Array.isArray(r.data?.errors) ? r.data.errors[0] || {} : {};
  throw new PhoneApiError('telnyx', r.status, e.code != null ? Number(e.code) || e.code : null, str(e.detail || e.title || r.data?.message || r.data?.detail || `HTTP ${r.status}`));
}
const tnData = (d) => (d && typeof d === 'object' && d.data !== undefined ? d.data : d);
const needsTexmlAcct = (c) => {
  if (!c.texmlAccountSid) throw Object.assign(new PhoneApiError('telnyx', 409, null, 'Acting on a Telnyx call needs the Telnyx TeXML account id (texmlAccountSid). It arrives as AccountSid on the first TeXML webhook for a number set up here: call one of the numbers once, then pass it.'), { own: true });
  return encodeURIComponent(c.texmlAccountSid);
};

/** One line type, said the same way for both providers. */
const LINE_TYPES = Object.freeze({ mobile: 'mobile', landline: 'landline', 'fixed line': 'landline', 'fixed line or mobile': 'landline_or_mobile', fixedvoip: 'voip', nonfixedvoip: 'voip', voip: 'voip', 'toll free': 'toll_free', tollfree: 'toll_free', premium: 'premium', 'premium rate': 'premium', sharedcost: 'shared_cost', 'shared cost': 'shared_cost', uan: 'uan', voicemail: 'voicemail', pager: 'pager', personal: 'personal', 'personal number': 'personal', unknown: 'unknown' });
export const normLineType = (t) => LINE_TYPES[str(t).trim().toLowerCase()] || (str(t).trim() ? str(t).trim().toLowerCase().replace(/\s+/g, '_') : null);
/** Can this line take a text? Only what the line type says; null = could not tell. */
export const textable = (lineType) => (lineType == null || lineType === 'unknown' ? null : !['landline', 'toll_free', 'premium', 'shared_cost', 'pager', 'voicemail', 'uan'].includes(lineType));

/** An alphanumeric sender ID both providers accept: 1 to 11 letters, digits or spaces, with at least one letter. */
export function alphaSenderProblem(raw) {
  const s = str(raw);
  if (!s.trim()) return 'senderId is the name the text shows instead of a number, e.g. "ACME".';
  if (s.length > 11) return `"${s.slice(0, 20)}" is ${s.length} characters; an alphanumeric sender ID is at most 11.`;
  if (!/^[A-Za-z0-9 ]+$/.test(s)) return 'An alphanumeric sender ID takes letters, digits and spaces only.';
  if (!/[A-Za-z]/.test(s)) return 'An alphanumeric sender ID needs at least one letter (all digits reads as a phone number).';
  if (s !== s.trim()) return 'An alphanumeric sender ID cannot start or end with a space.';
  return '';
}
/** Where a sender ID cannot be used: the US and Canada do not take them, so a fallback number is how those texts still go. */
export const ALPHA_SENDER_NOTE = 'Recipients in the US and Canada never see an alphanumeric sender ID (carriers there refuse it); texts to them need a number. Some countries also require the sender ID to be registered with their carriers first.';

const xml = (s) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The instruction that blind-transfers a live call: dial `to` (a phone number, or a sip: address) as `callerId`. */
export function transferTwiml({ to, callerId = '' }) {
  const t = str(to).trim();
  const target = /^sips?:/i.test(t) ? `<Sip>${xml(t)}</Sip>` : `<Number>${xml(t)}</Number>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial${callerId ? ` callerId="${xml(callerId)}"` : ''}>${target}</Dial></Response>`;
}
/** A live call can be acted on only while it is ringing, queued or in progress. */
export const callIsLive = (status) => ['queued', 'ringing', 'in-progress', 'initiated'].includes(str(status).toLowerCase());

/**
 * What a call of `minutes` costs from a per-minute rate. Twilio bills outbound PSTN calls per started minute, so the
 * minutes are rounded up. → { perMinute, minutes, total, currency }
 */
export function callCostEstimate({ perMinute, minutes = 1, currency = 'USD' } = {}) {
  if (perMinute == null || perMinute === '') return null;
  const r = Number(perMinute); if (!Number.isFinite(r) || r < 0) return null;
  const m = Math.max(1, Math.ceil(Number(minutes) || 1));
  return { perMinute: Math.round(r * 10000) / 10000, minutes: m, total: Math.round(r * m * 10000) / 10000, currency: str(currency || 'USD').toUpperCase() };
}

/**
 * The per-minute rate that applies from `from` (Twilio's voice pricing API: outbound_call_prices: each rate names the origin prefixes it is for,
 * "ALL" being the default). The longest prefix the origin starts with wins, then "ALL"; with no origin known the HIGHEST rate
 * is taken, so a quote is never under the bill. null = no rate.
 */
export function rateForOrigin(rates = [], from = '') {
  const rows = (Array.isArray(rates) ? rates : []).map((p) => ({ r: num(p.current_price ?? p.base_price), pre: (p.origination_prefixes || []).map(str) })).filter((x) => x.r != null);
  if (!rows.length) return null;
  const d = str(from).replace(/\D/g, '');
  if (d) {
    let best = null, len = -1;
    for (const x of rows) for (const pfx of x.pre) if (pfx !== 'ALL' && d.startsWith(pfx) && pfx.length > len) { best = x.r; len = pfx.length; }
    if (best != null) return best;
    const all = rows.find((x) => x.pre.includes('ALL') || !x.pre.length);
    if (all) return all.r;
  }
  return Math.max(...rows.map((x) => x.r));
}

const dirOf = (d) => (/^in/i.test(str(d)) ? 'inbound' : /^out/i.test(str(d)) ? 'outbound' : str(d) || null);
export function phoneCallRow(c = {}, provider = '') {
  return { ...c, id: str(c.id), channel: 'phone', provider: provider || str(c.provider), direction: dirOf(c.direction), status: str(c.status) || null, from: str(c.from), to: str(c.to), durationSeconds: c.durationSeconds ?? num(c.duration), startedAt: c.startedAt || null };
}
export function whatsappCallRow(w = {}, displayNumber = '') {
  const out = w.direction === 'outbound';
  const peer = w.peer ? (/^\d+$/.test(str(w.peer)) ? `+${w.peer}` : str(w.peer)) : '';
  const ours = displayNumber || `WhatsApp ${str(w.phoneNumberId)}`;
  return { id: str(w.callId), channel: 'whatsapp', provider: 'whatsapp', direction: out ? 'outbound' : 'inbound', status: w.outcome || null, from: out ? ours : peer, to: out ? peer : ours, who: str(w.who), durationSeconds: w.durationSeconds ?? null, startedAt: w.at || null, phoneNumberId: str(w.phoneNumberId), conversationId: w.conversationId || null };
}
export const CALL_CHANNELS = Object.freeze(['all', 'phone', 'whatsapp']);
/** Filter + newest-first + limit, the same for every channel. `before` is an ISO date or an epoch. */
export function filterCalls(rows = [], { status = '', direction = '', number = '', search = '', before = '', since = '', limit = 50 } = {}) {
  const b = before ? Date.parse(str(before)) || Number(before) || 0 : 0, s = since ? Date.parse(str(since)) || Number(since) || 0 : 0;
  const digits = (v) => str(v).replace(/\D/g, '');
  const n = digits(number), q = str(search).trim().toLowerCase(), st = str(status).trim().toLowerCase(), dr = dirOf(direction);
  const at = (r) => Date.parse(str(r.startedAt)) || 0;
  return (Array.isArray(rows) ? rows : []).filter((r) => {
    if (st && str(r.status).toLowerCase() !== st) return false;
    if (direction && r.direction !== dr) return false;
    if (n && !(digits(r.from).endsWith(n) || digits(r.to).endsWith(n))) return false;
    if (q && ![r.from, r.to, r.who, r.id].some((v) => str(v).toLowerCase().includes(q))) return false;
    if (b && at(r) >= b) return false;
    if (s && at(r) && at(r) < s) return false;
    return true;
  }).sort((x, y) => at(y) - at(x)).slice(0, Math.min(Math.max(Number(limit) || 50, 1), 200));
}

export const FOLLOWUP_ACTIONS = Object.freeze(['otp_status', 'resend_otp', 'verify_otp', 'appeal', 'update_campaign', 'resubmit_brand', 'brand_feedback', 'edit_tollfree']);
export const FOLLOWUP_SUPPORT = Object.freeze({
  twilio: { otp_status: false, resend_otp: true, verify_otp: false, appeal: true, update_campaign: true, resubmit_brand: true, brand_feedback: false, edit_tollfree: true },
  telnyx: { otp_status: true, resend_otp: true, verify_otp: true, appeal: true, update_campaign: true, resubmit_brand: true, brand_feedback: true, edit_tollfree: true },
});
export const FOLLOWUP_REFUSAL = Object.freeze({
  'twilio:verify_otp': 'Twilio verifies a sole-proprietor brand when the owner replies to the text Twilio sent to their mobile (Twilio has no API to type the code in). resend_otp sends it again.',
  'twilio:otp_status': 'Twilio does not report the code\'s delivery; the account\'s registrations show the brand\'s identity status, which turns VERIFIED once the owner has replied.',
  'twilio:brand_feedback': 'Twilio reports why a brand failed in the brand\'s own errors, which the account\'s registrations show.',
});
/** Which writes are filings with the carrier (confirm-gated, and possibly billed by the provider). */
export const FOLLOWUP_WRITES = Object.freeze(['resend_otp', 'verify_otp', 'appeal', 'update_campaign', 'resubmit_brand', 'edit_tollfree']);
/** 2 to 5 sample texts of 20 to 1,024 characters (the rule in Twilio's A2P campaign update API; Telnyx takes up to five). */
export function samplesProblem(samples) {
  const s = (Array.isArray(samples) ? samples : []).map((x) => str(x).trim()).filter(Boolean);
  if (s.length < 2 || s.length > 5) return 'samples is 2 to 5 example texts.';
  const bad = s.find((x) => x.length < 20 || x.length > 1024);
  return bad ? `Each sample text is 20 to 1,024 characters ("${bad.slice(0, 40)}…" is ${bad.length}).` : '';
}

export const twilioOps = {
  async lookup(c, number) {
    const d = await tw(c, 'get', twL(c, `/v2/PhoneNumbers/${encodeURIComponent(number)}`), { query: { Fields: 'line_type_intelligence' } });
    const l = d.line_type_intelligence || {};
    const lineType = normLineType(l.type);
    return { phoneNumber: str(d.phone_number || number), valid: d.valid === true ? true : d.valid === false ? false : null, country: str(d.country_code) || null, nationalFormat: str(d.national_format) || null,
      carrier: str(l.carrier_name) || null, lineType, textable: textable(lineType), mcc: str(l.mobile_country_code) || null, mnc: str(l.mobile_network_code) || null,
      ...(l.error_code ? { errorCode: l.error_code } : {}), ...(Array.isArray(d.validation_errors) && d.validation_errors.length ? { validationErrors: d.validation_errors } : {}) };
  },
  async services(c) { const d = await tw(c, 'get', twM(c, '/v1/Services'), { query: { PageSize: 50 } }); return (d.services || []).map((s) => ({ id: str(s.sid), name: str(s.friendly_name) })); },
  async listAlphaSenders(c, { serviceSid = '' } = {}) {
    const svcs = serviceSid ? [{ id: serviceSid, name: '' }] : (await twilioOps.services(c)).slice(0, 20);
    const out = [];
    for (const s of svcs) {
      const d = await tw(c, 'get', twM(c, `/v1/Services/${encodeURIComponent(s.id)}/AlphaSenders`), { query: { PageSize: 50 } });
      for (const a of d.alpha_senders || []) out.push({ id: str(a.sid), senderId: str(a.alpha_sender), messagingServiceSid: str(a.service_sid || s.id), messagingServiceName: s.name || null, capabilities: a.capabilities || [], createdAt: iso(a.date_created) });
    }
    return out;
  },
  async createAlphaSender(c, { serviceSid, senderId }) { const a = await tw(c, 'post', twM(c, `/v1/Services/${encodeURIComponent(serviceSid)}/AlphaSenders`), { form: { AlphaSender: senderId } }); return { id: str(a.sid), senderId: str(a.alpha_sender), messagingServiceSid: str(a.service_sid || serviceSid) }; },
  async deleteAlphaSender(c, { serviceSid, id }) { await tw(c, 'delete', twM(c, `/v1/Services/${encodeURIComponent(serviceSid)}/AlphaSenders/${encodeURIComponent(id)}`)); return { deleted: true }; },
  async resendOtp(c, brandId) { const o = await tw(c, 'post', twM(c, `/v1/a2p/BrandRegistrations/${encodeURIComponent(brandId)}/SmsOtp`)); return { brandId: str(o.brand_registration_sid || brandId) }; },
  async resubmitBrand(c, brandId) { const b = await tw(c, 'post', twM(c, `/v1/a2p/BrandRegistrations/${encodeURIComponent(brandId)}`)); return { brandId: str(b.sid || brandId), status: str(b.status || 'resubmitted') }; },
  async getCampaign(c, { serviceSid, campaignId }) {
    const k = await tw(c, 'get', twM(c, `/v1/Services/${encodeURIComponent(serviceSid)}/Compliance/Usa2p/${encodeURIComponent(campaignId)}`));
    return { id: str(k.sid), status: str(k.campaign_status), description: str(k.description), messageFlow: str(k.message_flow), samples: k.message_samples || [], hasLinks: k.has_embedded_links === true, hasPhone: k.has_embedded_phone === true, ageGated: k.age_gated === true, directLending: k.direct_lending === true, privacyPolicyUrl: str(k.privacy_policy_url) || null, termsUrl: str(k.terms_and_conditions_url) || null, errors: k.errors || [] };
  },
  /** Twilio's A2P campaign update API: needs every required field again, so the current campaign is read and only what changed is laid over it. */
  async updateCampaign(c, { serviceSid, campaignId, current, patch }) {
    const m = { ...current, ...Object.fromEntries(Object.entries(patch || {}).filter(([, v]) => v !== undefined)) };
    const k = await tw(c, 'post', twM(c, `/v1/Services/${encodeURIComponent(serviceSid)}/Compliance/Usa2p/${encodeURIComponent(campaignId)}`), { form: {
      Description: m.description, MessageFlow: m.messageFlow, MessageSamples: m.samples, HasEmbeddedLinks: !!m.hasLinks, HasEmbeddedPhone: !!m.hasPhone, AgeGated: !!m.ageGated, DirectLending: !!m.directLending,
      PrivacyPolicyUrl: m.privacyPolicyUrl || undefined, TermsAndConditionsUrl: m.termsUrl || undefined } });
    return { id: str(k.sid || campaignId), status: str(k.campaign_status) };
  },
  async getTollFree(c, id) { const v = await tw(c, 'get', twM(c, `/v1/Tollfree/Verifications/${encodeURIComponent(id)}`)); return { id: str(v.sid), status: str(v.status), rejectionReason: str(v.rejection_reason || ''), editAllowed: v.edit_allowed === true, editExpiration: iso(v.edit_expiration), phoneNumber: str(v.tollfree_phone_number) }; },
  async editTollFree(c, id, f = {}) {
    const v = await tw(c, 'post', twM(c, `/v1/Tollfree/Verifications/${encodeURIComponent(id)}`), { form: {
      BusinessName: f.businessName, BusinessWebsite: f.website, NotificationEmail: f.email, UseCaseCategories: f.useCaseCategories, UseCaseSummary: f.useCaseSummary, ProductionMessageSample: f.messageSample,
      OptInImageUrls: f.optInImageUrls, OptInType: f.optInType, MessageVolume: f.messageVolume, BusinessStreetAddress: f.address1, BusinessCity: f.city, BusinessStateProvinceRegion: f.state, BusinessPostalCode: f.postalCode,
      BusinessContactFirstName: f.contactFirstName, BusinessContactLastName: f.contactLastName, BusinessContactEmail: f.contactEmail, BusinessContactPhone: f.contactPhone, AdditionalInformation: f.additionalInformation,
      BusinessRegistrationNumber: f.registrationNumber, BusinessType: f.businessType, PrivacyPolicyUrl: f.privacyPolicyUrl, TermsAndConditionsUrl: f.termsUrl, EditReason: f.editReason } });
    return { id: str(v.sid || id), status: str(v.status) };
  },
  async voicePrice(c, { to, from = '' }) {
    const d = await tw(c, 'get', twP(c, `/v2/Voice/Numbers/${encodeURIComponent(to)}`), { query: from ? { OriginationNumber: from } : null });
    return { country: str(d.country) || null, isoCountry: str(d.iso_country) || null, perMinute: rateForOrigin(d.outbound_call_prices, from), currency: str(d.price_unit || 'USD').toUpperCase(), rates: (d.outbound_call_prices || []).map((p) => ({ perMinute: num(p.current_price ?? p.base_price), originationPrefixes: p.origination_prefixes || [] })) };
  },
  async updateCall(c, id, { status = '', twiml = '' } = {}) {
    const x = await tw(c, 'post', twA(c, `/Calls/${encodeURIComponent(id)}.json`), { form: { ...(status ? { Status: status } : {}), ...(twiml ? { Twiml: twiml } : {}) } });
    return { id: str(x.sid || id), status: str(x.status) };
  },
  async sipCredentials(c, listSid) { const d = await tw(c, 'get', twA(c, `/SIP/CredentialLists/${encodeURIComponent(listSid)}/Credentials.json`), { query: { PageSize: 50 } }); return (d.credentials || []).map((x) => ({ id: str(x.sid), username: str(x.username) })); },
  async setSipPassword(c, listSid, credSid, password) { const x = await tw(c, 'post', twA(c, `/SIP/CredentialLists/${encodeURIComponent(listSid)}/Credentials/${encodeURIComponent(credSid)}.json`), { form: { Password: password } }); return { id: str(x.sid || credSid), username: str(x.username) }; },
};

const tnAlpha = (a = {}) => ({ id: str(a.id), senderId: str(a.alphanumeric_sender_id), messagingProfileId: str(a.messaging_profile_id) || null, usFallback: str(a.us_long_code_fallback) || null });
const tnRcsAgent = (a = {}) => ({ id: str(a.agent_id), brandId: str(a.brand_id), displayName: str(a.display_name), useCase: str(a.use_case), status: str(a.status), basicsStatus: a.basics_status ?? null, campaignStatus: a.campaign_status ?? null, testingStatus: a.testing_status ?? null,
  carrierApprovals: (a.carrier_approvals || []).map((x) => ({ carrier: x.carrier || x.scope_type || null, status: str(x.status), submittedAt: x.submitted_at || null, approvedAt: x.approved_at || null, rejectedReason: x.rejected_reason || null })),
  testDevices: (a.test_devices || []).map((d) => ({ id: str(d.test_device_id), phoneNumber: str(d.phone_number), inviteStatus: str(d.invite_status) })), configuration: a.configuration || null });
const tnRcsBrand = (b = {}) => ({ id: str(b.brand_id), displayName: str(b.display_name), legalName: str(b.legal_name), status: str(b.status), website: str(b.website_url) || null });
export const telnyxOps = {
  async lookup(c, number) {
    const d = tnData(await tn(c, 'get', `/number_lookup/${encodeURIComponent(number)}`, { query: { type: 'carrier' } })) || {};
    const k = d.carrier || {}, p = d.portability || {};
    const lineType = normLineType(k.type || p.line_type);
    return { phoneNumber: str(d.phone_number || number), valid: d.valid_number === true ? true : d.valid_number === false ? false : null, country: str(d.country_code) || null, nationalFormat: str(d.national_format) || null,
      carrier: str(k.name || k.normalized_carrier || p.spid_carrier_name) || null, lineType, textable: textable(lineType), mcc: str(k.mobile_country_code) || null, mnc: str(k.mobile_network_code) || null,
      ...(p.ported_status ? { ported: p.ported_status === 'Y' } : {}), ...(k.error_code ? { errorCode: k.error_code } : {}) };
  },
  async listAlphaSenders(c, { messagingProfileId = '' } = {}) { const d = await tn(c, 'get', '/alphanumeric_sender_ids', { query: { 'page[size]': 100, ...(messagingProfileId ? { 'filter[messaging_profile_id]': messagingProfileId } : {}) } }); return (d.data || []).map(tnAlpha); },
  async createAlphaSender(c, { senderId, messagingProfileId, usFallback = '' }) { return tnAlpha(tnData(await tn(c, 'post', '/alphanumeric_sender_ids', { body: { alphanumeric_sender_id: senderId, messaging_profile_id: messagingProfileId, ...(usFallback ? { us_long_code_fallback: usFallback } : {}) } }))); },
  async deleteAlphaSender(c, { id }) { await tn(c, 'delete', `/alphanumeric_sender_ids/${encodeURIComponent(id)}`); return { deleted: true }; },
  async otpStatus(c, brandId) { const o = tnData(await tn(c, 'get', `/10dlc/brand/${encodeURIComponent(brandId)}/smsOtp`)) || {}; return { brandId: str(o.brandId || brandId), mobilePhone: str(o.mobilePhone) || null, sentAt: o.requestDate || null, verifiedAt: o.verifyDate || null, delivery: str(o.deliveryStatus) || null, deliveryDetails: str(o.deliveryStatusDetails) || null }; },
  async resendOtp(c, brandId, { pinSms, successSms }) { const o = tnData(await tn(c, 'post', `/10dlc/brand/${encodeURIComponent(brandId)}/smsOtp`, { body: { pinSms, successSms } })) || {}; return { brandId: str(o.brandId || brandId), referenceId: str(o.referenceId) || null }; },
  async verifyOtp(c, brandId, pin) { await tn(c, 'put', `/10dlc/brand/${encodeURIComponent(brandId)}/smsOtp`, { body: { otpPin: str(pin) } }); return { brandId, verified: true }; },
  async appeal(c, campaignId, reason) { const a = tnData(await tn(c, 'post', `/10dlc/campaign/${encodeURIComponent(campaignId)}/appeal`, { body: { appeal_reason: reason } })) || {}; return { campaignId, appealedAt: a.appealed_at || null }; },
  async getCampaign(c, campaignId) { const k = tnData(await tn(c, 'get', `/10dlc/campaign/${encodeURIComponent(campaignId)}`)) || {}; return { id: str(k.campaignId || campaignId), status: str(k.campaignStatus || k.status), submission: str(k.submissionStatus) || null, messageFlow: str(k.messageFlow) || null, samples: [k.sample1, k.sample2, k.sample3, k.sample4, k.sample5].filter(Boolean), failureReasons: k.failureReasons || null }; },
  /** Telnyx's 10DLC campaign update API: Telnyx lets only the sample texts (and the flow / help text) change after filing. */
  async updateCampaign(c, campaignId, { samples, messageFlow, helpMessage } = {}) {
    const s = Array.isArray(samples) ? samples : [];
    const body = Object.fromEntries(Object.entries({ sample1: s[0], sample2: s[1], sample3: s[2], sample4: s[3], sample5: s[4], messageFlow, helpMessage }).filter(([, v]) => v != null && v !== ''));
    const k = tnData(await tn(c, 'put', `/10dlc/campaign/${encodeURIComponent(campaignId)}`, { body })) || {};
    return { id: str(k.campaignId || campaignId), status: str(k.campaignStatus || k.status) };
  },
  async revetBrand(c, brandId) { const b = tnData(await tn(c, 'put', `/10dlc/brand/${encodeURIComponent(brandId)}/revet`)) || {}; return { brandId: str(b.brandId || brandId), status: str(b.status || b.identityStatus) || null, identityStatus: str(b.identityStatus) || null }; },
  async brandFeedback(c, brandId) { const f = tnData(await tn(c, 'get', `/10dlc/brand/feedback/${encodeURIComponent(brandId)}`)) || {}; return (f.category || []).map((x) => ({ id: str(x.id), title: str(x.displayName), description: str(x.description), fields: x.fields || [] })); },
  async getTollFree(c, id) { return tnData(await tn(c, 'get', `/messaging_tollfree/verification/requests/${encodeURIComponent(id)}`)) || {}; },
  /** Telnyx's toll-free verification API: PATCH takes the whole request again: the current one is read and only what changed is laid over it. */
  async editTollFree(c, id, current = {}, f = {}) {
    const keep = Object.fromEntries(Object.entries(current).filter(([k]) => !['id', 'verificationStatus', 'reason', 'createdAt', 'updatedAt', 'verificationRequestId'].includes(k)));
    const over = Object.fromEntries(Object.entries({ businessName: f.businessName, corporateWebsite: f.website, businessAddr1: f.address1, businessCity: f.city, businessState: f.state, businessZip: f.postalCode,
      businessContactFirstName: f.contactFirstName, businessContactLastName: f.contactLastName, businessContactEmail: f.contactEmail, businessContactPhone: f.contactPhone, messageVolume: f.messageVolume,
      useCase: f.useCase, useCaseSummary: f.useCaseSummary, productionMessageContent: f.messageSample, optInWorkflow: f.optInWorkflow, optInWorkflowImageURLs: Array.isArray(f.optInImageUrls) && f.optInImageUrls.length ? f.optInImageUrls.map((u) => ({ url: u })) : undefined,
      additionalInformation: f.additionalInformation ?? (f.editReason ? [current.additionalInformation, f.editReason].filter(Boolean).join(' ') : undefined), businessRegistrationNumber: f.registrationNumber, entityType: f.businessType, privacyPolicyURL: f.privacyPolicyUrl, termsAndConditionURL: f.termsUrl })
      .filter(([, v]) => v !== undefined && v !== ''));
    const v = tnData(await tn(c, 'patch', `/messaging_tollfree/verification/requests/${encodeURIComponent(id)}`, { body: { ...keep, ...over } })) || {};
    return { id: str(v.id || v.verificationRequestId || id), status: str(v.verificationStatus) || null };
  },
  async updateCall(c, id, { status = '', texml = '' } = {}) {
    const x = await tn(c, 'post', `/texml/Accounts/${needsTexmlAcct(c)}/Calls/${encodeURIComponent(id)}`, { form: { ...(status ? { Status: status } : {}), ...(texml ? { Texml: texml } : {}) } });
    return { id: str(x.sid || id), status: str(x.status) };
  },
  async rcsCapabilities(c, agentId, numbers = []) { const d = await tn(c, 'post', '/messaging/rcs/bulk_capabilities', { body: { agent_id: agentId, phone_numbers: numbers } }); return (d.data || []).map((x) => ({ phoneNumber: str(x.phone_number), agentId: str(x.agent_id), rcs: Array.isArray(x.features) && x.features.length > 0, features: x.features || [] })); },
  async rcsBrands(c) { const d = await tn(c, 'get', '/rcs/brands'); return (Array.isArray(d) ? d : d.data || []).map(tnRcsBrand); },
  async rcsBrand(c, id) { return tnRcsBrand(tnData(await tn(c, 'get', `/rcs/brands/${encodeURIComponent(id)}`))); },
  async rcsAgents(c, { brandId = '' } = {}) { const d = await tn(c, 'get', '/rcs/agents', { query: brandId ? { brand_id: brandId } : null }); return (Array.isArray(d) ? d : d.data || []).map(tnRcsAgent); },
  async rcsAgent(c, id) { return tnRcsAgent(tnData(await tn(c, 'get', `/rcs/agents/${encodeURIComponent(id)}`))); },
  async createRcsAgent(c, { brandId, displayName, useCase, configuration }) { return tnRcsAgent(tnData(await tn(c, 'post', '/rcs/agents', { body: { brand_id: brandId, display_name: displayName, use_case: useCase, configuration } }))); },
  async updateRcsAgent(c, id, patch = {}) { const body = Object.fromEntries(Object.entries({ display_name: patch.displayName, use_case: patch.useCase, configuration: patch.configuration }).filter(([, v]) => v !== undefined && v !== '')); return tnRcsAgent(tnData(await tn(c, 'patch', `/rcs/agents/${encodeURIComponent(id)}`, { body }))); },
  async submitRcsAgent(c, id) { return tnRcsAgent(tnData(await tn(c, 'post', `/rcs/agents/${encodeURIComponent(id)}/submit`))); },
  async launchRcsAgent(c, id, { campaign, testing }) { return tnRcsAgent(tnData(await tn(c, 'post', `/rcs/agents/${encodeURIComponent(id)}/launch`, { body: { campaign, testing } }))); },
  async rcsTestDevices(c, id) { const d = await tn(c, 'get', `/rcs/agents/${encodeURIComponent(id)}/test_devices`); return (Array.isArray(d) ? d : d.data || []).map((x) => ({ id: str(x.test_device_id), phoneNumber: str(x.phone_number), inviteStatus: str(x.invite_status) })); },
  async addRcsTestDevice(c, id, phoneNumber) { const x = tnData(await tn(c, 'post', `/rcs/agents/${encodeURIComponent(id)}/test_devices`, { body: { phone_number: phoneNumber } })) || {}; return { id: str(x.test_device_id), phoneNumber: str(x.phone_number || phoneNumber), inviteStatus: str(x.invite_status) }; },
  async removeRcsTestDevice(c, id, deviceId) { await tn(c, 'delete', `/rcs/agents/${encodeURIComponent(id)}/test_devices/${encodeURIComponent(deviceId)}`); return { removed: true }; },
};

export const RCS_ACTIONS = Object.freeze(['capabilities', 'list_brands', 'get_brand', 'list_agents', 'get_agent', 'create_agent', 'update_agent', 'submit_agent', 'launch_agent', 'list_test_devices', 'add_test_device', 'remove_test_device', 'deactivate_agent']);
/** Which RCS actions carry a carrier fee (Telnyx's own words in Telnyx's RCS API) and so ask for confirm. */
export const RCS_FEE_ACTIONS = Object.freeze({
  submit_agent: 'Telnyx charges its one-time agent vetting fee (a repeated submit does not charge again)',
  launch_agent: 'Telnyx charges its one-time launch fee and starts the monthly agent fee (a repeated launch does not charge again; a carrier rejection is not refunded automatically)',
});
export const RCS_REFUSAL = Object.freeze({
  'twilio:capabilities': 'Twilio publishes no RCS capability check: a message sent RCS-first through the Messaging Service falls back to SMS by itself when the phone cannot take RCS (sendSms with channel "rcs"). The check is on Telnyx.',
  'twilio:agents': 'On Twilio an RCS sender is created and carrier-approved only in the Twilio Console; rcsSendersFrom() lists the senders the account holds and rcsSetupSteps() the steps. Creating, updating, submitting and test phones over the API are on Telnyx.',
  deactivate_agent: 'Telnyx has no API that deactivates an RCS agent; ask Telnyx support (telnyx.com/contact-us) or the Telnyx portal (Messaging ▸ RCS) to close it.',
});

export const RCS_USE_CASES = Object.freeze(['MULTI_USE', 'PROMOTIONAL', 'TRANSACTIONAL', 'OTP']);
/**
 * The agent "basics" Telnyx requires (Telnyx's RCS API: configuration.basics: description 1-100, logo_url, hero_url, brand_color #hex,
 * privacy_policy_url, terms_and_conditions_url, and at least one of phone_number {number,label} / website {url,label} /
 * email {address,label}), from the same profile words rcsProfileProblems() checks. → { basics, problems[] }
 */
export function rcsBasicsFrom(p = {}) {
  const x = p && typeof p === 'object' ? p : {};
  const url = (v) => (/^https?:\/\/\S+$/i.test(str(v).trim()) ? str(v).trim() : '');
  const basics = {
    description: str(x.description).trim().slice(0, 100), logo_url: url(x.logoUrl || x.logo), hero_url: url(x.bannerUrl || x.banner || x.heroUrl), brand_color: str(x.accentColor || x.brandColor).trim(),
    privacy_policy_url: url(x.privacyPolicyUrl), terms_and_conditions_url: url(x.termsUrl),
    ...(x.phone ? { phone_number: { number: str(x.phone).trim(), label: str(x.phoneLabel || 'Call us').slice(0, 25) } } : {}),
    ...(x.website ? { website: { url: url(x.website), label: str(x.websiteLabel || 'Website').slice(0, 25) } } : {}),
    ...(x.email ? { email: { address: str(x.email).trim(), label: str(x.emailLabel || 'Email us').slice(0, 25) } } : {}),
  };
  const problems = [];
  if (!basics.description) problems.push('description (what the business does, up to 100 characters)');
  if (!basics.logo_url) problems.push('logoUrl (a public https link to the 224x224 logo)');
  if (!basics.hero_url) problems.push('bannerUrl (a public https link to the 1440x448 banner)');
  if (!/^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(basics.brand_color)) problems.push('accentColor (a #hex colour)');
  if (!basics.privacy_policy_url) problems.push('privacyPolicyUrl');
  if (!basics.terms_and_conditions_url) problems.push('termsUrl');
  if (basics.phone_number && !/^\+[1-9][0-9]{1,14}$/.test(basics.phone_number.number)) problems.push('phone (E.164, like +14155550123)');
  if (basics.website && !basics.website.url) problems.push('website (a public https link)');
  if (basics.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(basics.email.address)) problems.push('email');
  if (!basics.phone_number && !basics.website && !basics.email) problems.push('one contact: phone, website or email');
  return { basics, problems };
}
