
import { deliveredChannel } from './rcs.js';
const str = (v) => String(v ?? '');
const TW_API = 'https://api.twilio.com';
const TW_MSG = 'https://messaging.twilio.com';
const TW_HUB = 'https://trusthub.twilio.com';
const TN_API = 'https://api.telnyx.com/v2';
export const PHONE_BASES = Object.freeze({ twilio: { api: TW_API, messaging: TW_MSG, trusthub: TW_HUB }, telnyx: { api: TN_API } });

export class PhoneApiError extends Error {
  constructor(provider, status, code, message) { super(message); this.provider = provider; this.status = status; this.code = code; this._phoneApi = true; }
}
const iso = (v) => { if (!v) return null; const t = Date.parse(str(v)); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const num = (v) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

function twForm(obj = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) for (const x of v) p.append(k, str(x)); else p.append(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : str(v));
  }
  return p.toString();
}
async function twCall(c, method, url, { form = null, query = null } = {}) {
  const r = await c.http({ method, url, params: query || undefined, data: form ? twForm(form) : undefined, auth: { username: c.user, password: c.pass },
    headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {} });
  if (r.status >= 200 && r.status < 300) return r.data ?? {};
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  throw new PhoneApiError('twilio', r.status, d.code ?? null, str(d.message || d.detail || `HTTP ${r.status}`));
}
const twA = (c, p) => `${c.base?.api || TW_API}/2010-04-01/Accounts/${encodeURIComponent(c.sid)}${p}`;
const twM = (c, p) => `${c.base?.messaging || TW_MSG}${p}`;
const twH = (c, p) => `${c.base?.trusthub || c.base?.messaging || TW_HUB}${p}`;
const twBundlePath = (kind) => { if (kind === 'customerProfile') return 'CustomerProfiles'; if (kind === 'trustProduct') return 'TrustProducts'; throw new Error(`no Trust Hub bundle kind "${kind}"`); };
const twCaps = (x = {}) => ({ sms: !!(x.sms ?? x.SMS), mms: !!(x.mms ?? x.MMS), voice: !!(x.voice ?? x.Voice) });
const twNumber = (n = {}) => ({ id: str(n.sid), phoneNumber: str(n.phone_number), name: str(n.friendly_name), capabilities: twCaps(n.capabilities || {}), smsUrl: str(n.sms_url), voiceUrl: str(n.voice_url), status: str(n.status), type: str(n.type), messagingServiceSid: null, createdAt: iso(n.date_created) });
const twMessage = (m = {}) => ({ id: str(m.sid), from: str(m.from), to: str(m.to), text: str(m.body), status: str(m.status), direction: /inbound/.test(str(m.direction)) ? 'in' : 'out',
  segments: num(m.num_segments), media: num(m.num_media), error: m.error_code ? { code: m.error_code, message: str(m.error_message) } : null, price: m.price != null ? { amount: num(m.price), currency: str(m.price_unit).toUpperCase() } : null,
  at: iso(m.date_sent || m.date_created), messagingServiceSid: m.messaging_service_sid || null, channel: deliveredChannel({ from: m.from, to: m.to, media: m.num_media }) });
const twCall_ = (x = {}) => ({ id: str(x.sid), from: str(x.from), to: str(x.to), status: str(x.status), direction: str(x.direction), duration: num(x.duration), startedAt: iso(x.start_time), endedAt: iso(x.end_time), price: x.price != null ? { amount: num(x.price), currency: str(x.price_unit).toUpperCase() } : null, parentCallId: x.parent_call_sid || null });

const twilio = {
  label: 'Twilio',
  async identify(c) {
    try {
      const a = await twCall(c, 'get', twA(c, '.json'));
      return { id: str(a.sid), name: str(a.friendly_name), status: str(a.status), type: str(a.type) };
    } catch (e) {
      if (c.user === c.sid || !(e?.status === 401 || e?.status === 403)) throw e;
      await twCall(c, 'get', twA(c, '/IncomingPhoneNumbers.json'), { query: { PageSize: 1 } });
      return { id: str(c.sid), name: '', status: '', type: '' };
    }
  },
  async searchNumbers(c, { country = 'US', type = 'local', areaCode, contains, sms, mms, voice, region, postalCode, limit = 20 } = {}) {
    const res = type === 'toll_free' ? 'TollFree' : type === 'mobile' ? 'Mobile' : 'Local';
    const q = { PageSize: Math.min(Math.max(Number(limit) || 20, 1), 50) };
    if (areaCode) q.AreaCode = areaCode; if (contains) q.Contains = contains; if (region) q.InRegion = region; if (postalCode) q.InPostalCode = postalCode;
    if (sms != null) q.SmsEnabled = !!sms; if (mms != null) q.MmsEnabled = !!mms; if (voice != null) q.VoiceEnabled = !!voice;
    const d = await twCall(c, 'get', twA(c, `/AvailablePhoneNumbers/${encodeURIComponent(str(country).toUpperCase())}/${res}.json`), { query: q });
    return (d.available_phone_numbers || []).map((n) => ({ phoneNumber: str(n.phone_number), name: str(n.friendly_name), locality: str(n.locality), region: str(n.region), postalCode: str(n.postal_code), country: str(n.iso_country), capabilities: twCaps(n.capabilities || {}), addressRequired: str(n.address_requirements || 'none'), type }));
  },
  async listNumbers(c, { limit = 100 } = {}) {
    const d = await twCall(c, 'get', twA(c, '/IncomingPhoneNumbers.json'), { query: { PageSize: Math.min(Math.max(Number(limit) || 100, 1), 1000) } });
    return (d.incoming_phone_numbers || []).map(twNumber);
  },
  async buyNumber(c, { phoneNumber, smsUrl, voiceUrl, statusUrl, name, addressSid, bundleSid } = {}) {
    const n = await twCall(c, 'post', twA(c, '/IncomingPhoneNumbers.json'), { form: { PhoneNumber: phoneNumber, FriendlyName: name, SmsUrl: smsUrl, SmsMethod: smsUrl ? 'POST' : undefined, VoiceUrl: voiceUrl, VoiceMethod: voiceUrl ? 'POST' : undefined, StatusCallback: statusUrl, AddressSid: addressSid, BundleSid: bundleSid } });
    return { number: twNumber(n), pending: false };
  },
  async updateNumber(c, id, { smsUrl, voiceUrl, name } = {}) {
    const form = {};
    if (smsUrl !== undefined) { form.SmsUrl = smsUrl; if (smsUrl) form.SmsMethod = 'POST'; }
    if (voiceUrl !== undefined) { form.VoiceUrl = voiceUrl; if (voiceUrl) form.VoiceMethod = 'POST'; }
    if (name !== undefined) form.FriendlyName = name;
    const p = new URLSearchParams(); for (const [k, v] of Object.entries(form)) p.append(k, str(v));
    const r = await c.http({ method: 'post', url: twA(c, `/IncomingPhoneNumbers/${encodeURIComponent(id)}.json`), data: p.toString(), auth: { username: c.user, password: c.pass }, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (r.status >= 200 && r.status < 300) return twNumber(r.data || {});
    const d = r.data || {}; throw new PhoneApiError('twilio', r.status, d.code ?? null, str(d.message || `HTTP ${r.status}`));
  },
  async releaseNumber(c, id) { await twCall(c, 'delete', twA(c, `/IncomingPhoneNumbers/${encodeURIComponent(id)}.json`)); return { released: true }; },
  async sendMessage(c, { from, to, text, mediaUrls = [], statusUrl, sendAt, messagingServiceSid, extra = null } = {}) {
    const m = await twCall(c, 'post', twA(c, '/Messages.json'), { form: { To: to, ...(messagingServiceSid ? { MessagingServiceSid: messagingServiceSid } : { From: from }), Body: text || undefined, MediaUrl: mediaUrls.length ? mediaUrls : undefined, StatusCallback: statusUrl, ...(sendAt ? { ScheduleType: 'fixed', SendAt: sendAt } : {}), ...(extra || {}) } });
    return twMessage(m);
  },
  /** Every Messaging Service with its channel senders (RCS, WhatsApp, Messenger), Twilio's channel senders API: how a Console-created RCS sender is seen. */
  async listChannelSenders(c, { maxServices = 20 } = {}) {
    const d = await twCall(c, 'get', twM(c, '/v1/Services'), { query: { PageSize: 50 } });
    const out = [];
    for (const s of (d.services || []).slice(0, maxServices)) {
      const x = await twCall(c, 'get', twM(c, `/v1/Services/${encodeURIComponent(s.sid)}/ChannelSenders`), { query: { PageSize: 50 } });
      out.push({ sid: str(s.sid), friendlyName: str(s.friendly_name), inboundUrl: str(s.inbound_request_url), senders: x.senders || [] });
    }
    return out;
  },
  async getMessage(c, id) { return twMessage(await twCall(c, 'get', twA(c, `/Messages/${encodeURIComponent(id)}.json`))); },
  async listMessages(c, { to, from, after, limit = 50 } = {}) {
    const q = { PageSize: Math.min(Math.max(Number(limit) || 50, 1), 1000) }; if (to) q.To = to; if (from) q.From = from; if (after) q['DateSent>'] = str(after).slice(0, 10);
    const d = await twCall(c, 'get', twA(c, '/Messages.json'), { query: q });
    return (d.messages || []).map(twMessage);
  },
  async listCalls(c, { to, from, status, after, limit = 50 } = {}) {
    const q = { PageSize: Math.min(Math.max(Number(limit) || 50, 1), 1000) }; if (to) q.To = to; if (from) q.From = from; if (status) q.Status = status; if (after) q['StartTime>'] = str(after).slice(0, 10);
    const d = await twCall(c, 'get', twA(c, '/Calls.json'), { query: q });
    return (d.calls || []).map(twCall_);
  },
  async getCall(c, id) { return twCall_(await twCall(c, 'get', twA(c, `/Calls/${encodeURIComponent(id)}.json`))); },
  async createCall(c, { to, from, twiml, statusUrl, timeout } = {}) {
    return twCall_(await twCall(c, 'post', twA(c, '/Calls.json'), { form: { To: to, From: from, Twiml: twiml, StatusCallback: statusUrl, Timeout: timeout } }));
  },
  async callRecordings(c, callId) {
    const d = await twCall(c, 'get', twA(c, `/Calls/${encodeURIComponent(callId)}/Recordings.json`));
    return (d.recordings || []).map((r) => ({ id: str(r.sid), callId: str(r.call_sid), duration: num(r.duration), status: str(r.status), at: iso(r.date_created), mediaUrl: twA(c, `/Recordings/${encodeURIComponent(r.sid)}.mp3`), transcript: null }));
  },
  /** The bytes of a recording; Twilio serves media only with the account's own credentials. */
  async recordingMedia(c, rec) {
    const r = await c.http({ method: 'get', url: rec.mediaUrl, auth: { username: c.user, password: c.pass }, responseType: 'arraybuffer' });
    if (r.status >= 200 && r.status < 300) return { bytes: Buffer.from(r.data), contentType: 'audio/mpeg' };
    throw new PhoneApiError('twilio', r.status, null, `HTTP ${r.status}`);
  },
  async registrations(c) {
    const [brands, services, tf] = await Promise.all([
      twCall(c, 'get', twM(c, '/v1/a2p/BrandRegistrations'), { query: { PageSize: 50 } }),
      twCall(c, 'get', twM(c, '/v1/Services'), { query: { PageSize: 50 } }),
      twCall(c, 'get', twM(c, '/v1/Tollfree/Verifications'), { query: { PageSize: 50 } }),
    ]);
    const svc = (services.services || []);
    const campaigns = [];
    for (const s of svc.slice(0, 20)) {
      const d = await twCall(c, 'get', twM(c, `/v1/Services/${encodeURIComponent(s.sid)}/Compliance/Usa2p`), { query: { PageSize: 20 } });
      for (const k of d.compliance || []) campaigns.push({ id: str(k.sid), messagingServiceSid: str(s.sid), messagingServiceName: str(s.friendly_name), brandId: str(k.brand_registration_sid), status: str(k.campaign_status), useCase: str(k.us_app_to_person_usecase), description: str(k.description), samples: k.message_samples || [], errors: k.errors || [], createdAt: iso(k.date_created) });
    }
    return {
      brands: (brands.data || []).map((b) => ({ id: str(b.sid), status: str(b.status), type: str(b.brand_type), identityStatus: str(b.identity_status), score: num(b.brand_score), tcrId: str(b.tcr_id), errors: b.errors || [], createdAt: iso(b.date_created) })),
      messagingServices: svc.map((s) => ({ id: str(s.sid), name: str(s.friendly_name), usecase: str(s.usecase), registered: s.us_app_to_person_registered === true })),
      campaigns,
      tollFree: (tf.verifications || tf.data || []).map((v) => ({ id: str(v.sid), phoneNumber: str(v.tollfree_phone_number), status: str(v.status), rejectionReason: str(v.rejection_reason || ''), editAllowed: v.edit_allowed === true, createdAt: iso(v.date_created) })),
    };
  },
  async readRegistrationRef(c, kind, id) {
    const e = encodeURIComponent(str(id));
    const url = { customerProfile: twH(c, `/v1/CustomerProfiles/${e}`), trustProduct: twH(c, `/v1/TrustProducts/${e}`), brand: twM(c, `/v1/a2p/BrandRegistrations/${e}`), messagingService: twM(c, `/v1/Services/${e}`) }[kind];
    if (!url) throw new Error(`no Twilio registration kind "${kind}"`);
    const x = await twCall(c, 'get', url);
    return { id: str(x.sid), accountSid: str(x.account_sid), name: str(x.friendly_name || ''), status: str(x.status || x.identity_status || '') };
  },
  async createBrand(c, { customerProfileBundleSid, a2pProfileBundleSid, brandType } = {}) {
    const b = await twCall(c, 'post', twM(c, '/v1/a2p/BrandRegistrations'), { form: { CustomerProfileBundleSid: customerProfileBundleSid, A2PProfileBundleSid: a2pProfileBundleSid, BrandType: brandType } });
    return { id: str(b.sid), status: str(b.status), type: str(b.brand_type) };
  },
  async readPolicy(c, sid) {
    const p = await twCall(c, 'get', twH(c, `/v1/Policies/${encodeURIComponent(str(sid))}`));
    return { id: str(p.sid), name: str(p.friendly_name), requirements: p.requirements || {} };
  },
  async listCustomerProfiles(c) {
    const d = await twCall(c, 'get', twH(c, '/v1/CustomerProfiles'), { query: { PageSize: 50 } });
    return (d.results || []).map((p) => ({ id: str(p.sid), name: str(p.friendly_name), status: str(p.status), policySid: str(p.policy_sid), email: str(p.email) }));
  },
  async listTrustProducts(c) {
    const d = await twCall(c, 'get', twH(c, '/v1/TrustProducts'), { query: { PageSize: 50 } });
    return (d.results || []).map((p) => ({ id: str(p.sid), name: str(p.friendly_name), status: str(p.status), policySid: str(p.policy_sid) }));
  },
  async listBundleAssignments(c, kind, bu) {
    const d = await twCall(c, 'get', twH(c, `/v1/${twBundlePath(kind)}/${encodeURIComponent(str(bu))}/EntityAssignments`), { query: { PageSize: 50 } });
    return (d.results || []).map((x) => str(x.object_sid));
  },
  async createBundle(c, kind, { name, email, policySid, statusCallback } = {}) {
    const b = await twCall(c, 'post', twH(c, `/v1/${twBundlePath(kind)}`), { form: { FriendlyName: name, Email: email, PolicySid: policySid, StatusCallback: statusCallback } });
    return { id: str(b.sid), status: str(b.status) };
  },
  async createEndUser(c, { name, type, attributes = {} } = {}) {
    const u = await twCall(c, 'post', twH(c, '/v1/EndUsers'), { form: { FriendlyName: name, Type: type, Attributes: JSON.stringify(attributes) } });
    return { id: str(u.sid), type: str(u.type) };
  },
  async createAddress(c, { name, customerName, street, streetSecondary, city, region, postalCode, isoCountry } = {}) {
    const a = await twCall(c, 'post', twA(c, '/Addresses.json'), { form: { FriendlyName: name, CustomerName: customerName, Street: street, StreetSecondary: streetSecondary, City: city, Region: region, PostalCode: postalCode, IsoCountry: isoCountry } });
    return { id: str(a.sid) };
  },
  async createSupportingDocument(c, { name, type, attributes = {} } = {}) {
    const d = await twCall(c, 'post', twH(c, '/v1/SupportingDocuments'), { form: { FriendlyName: name, Type: type, Attributes: JSON.stringify(attributes) } });
    return { id: str(d.sid), status: str(d.status) };
  },
  async assignToBundle(c, kind, bu, objectSid) {
    const x = await twCall(c, 'post', twH(c, `/v1/${twBundlePath(kind)}/${encodeURIComponent(str(bu))}/EntityAssignments`), { form: { ObjectSid: objectSid } });
    return { id: str(x.sid), objectSid: str(x.object_sid) };
  },
  async evaluateBundle(c, kind, bu, policySid) {
    const e = await twCall(c, 'post', twH(c, `/v1/${twBundlePath(kind)}/${encodeURIComponent(str(bu))}/Evaluations`), { form: { PolicySid: policySid } });
    return { id: str(e.sid), status: str(e.status), results: Array.isArray(e.results) ? e.results : [] };
  },
  async submitBundle(c, kind, bu) {
    const b = await twCall(c, 'post', twH(c, `/v1/${twBundlePath(kind)}/${encodeURIComponent(str(bu))}`), { form: { Status: 'pending-review' } });
    return { id: str(b.sid), status: str(b.status) };
  },
  async deleteTrustHubObject(c, kind, sid) {
    const path = { customerProfile: 'CustomerProfiles', trustProduct: 'TrustProducts', endUser: 'EndUsers', supportingDocument: 'SupportingDocuments' }[kind];
    if (!path) throw new Error(`no Trust Hub kind "${kind}"`);
    await twCall(c, 'delete', twH(c, `/v1/${path}/${encodeURIComponent(str(sid))}`));
    return { deleted: true };
  },
  async createMessagingService(c, { name, inboundUrl } = {}) {
    const s = await twCall(c, 'post', twM(c, '/v1/Services'), { form: { FriendlyName: name, InboundRequestUrl: inboundUrl, InboundMethod: inboundUrl ? 'POST' : undefined } });
    return { id: str(s.sid), name: str(s.friendly_name) };
  },
  async addNumberToService(c, serviceSid, numberId) {
    const n = await twCall(c, 'post', twM(c, `/v1/Services/${encodeURIComponent(serviceSid)}/PhoneNumbers`), { form: { PhoneNumberSid: numberId } });
    return { id: str(n.sid), phoneNumber: str(n.phone_number), serviceId: str(n.service_sid) };
  },
  async createCampaign(c, { messagingServiceSid, brandId, description, messageFlow, samples = [], useCase, hasLinks, hasPhone, optInMessage, optOutMessage, helpMessage, optInKeywords, optOutKeywords, helpKeywords, privacyPolicyUrl, termsUrl } = {}) {
    const k = await twCall(c, 'post', twM(c, `/v1/Services/${encodeURIComponent(messagingServiceSid)}/Compliance/Usa2p`), { form: {
      BrandRegistrationSid: brandId, Description: description, MessageFlow: messageFlow, MessageSamples: samples, UsAppToPersonUsecase: useCase, HasEmbeddedLinks: !!hasLinks, HasEmbeddedPhone: !!hasPhone,
      OptInMessage: optInMessage, OptOutMessage: optOutMessage, HelpMessage: helpMessage, OptInKeywords: optInKeywords, OptOutKeywords: optOutKeywords, HelpKeywords: helpKeywords, PrivacyPolicyUrl: privacyPolicyUrl, TermsAndConditionsUrl: termsUrl } });
    return { id: str(k.sid), status: str(k.campaign_status), brandId: str(k.brand_registration_sid), messagingServiceSid: str(k.messaging_service_sid) };
  },
  async submitTollFree(c, v = {}) {
    const r = await twCall(c, 'post', twM(c, '/v1/Tollfree/Verifications'), { form: {
      TollfreePhoneNumberSid: v.numberId, BusinessName: v.businessName, BusinessWebsite: v.website, NotificationEmail: v.email, UseCaseCategories: v.useCaseCategories, UseCaseSummary: v.useCaseSummary,
      ProductionMessageSample: v.messageSample, OptInImageUrls: v.optInImageUrls, OptInType: v.optInType, MessageVolume: v.messageVolume, CustomerProfileSid: v.customerProfileSid,
      BusinessType: v.businessType, BusinessRegistrationNumber: v.registrationNumber, PrivacyPolicyUrl: v.privacyPolicyUrl, TermsAndConditionsUrl: v.termsUrl, AdditionalInformation: v.additionalInformation } });
    return { id: str(r.sid), status: str(r.status) };
  },
};

async function tnCall(c, method, p, { body = null, query = null } = {}) {
  const r = await c.http({ method, url: `${c.base?.api || TN_API}${p}`, params: query || undefined, data: body || undefined, headers: { Authorization: `Bearer ${c.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.status >= 200 && r.status < 300) return r.data ?? {};
  const e = Array.isArray(r.data?.errors) ? r.data.errors[0] || {} : {};
  throw new PhoneApiError('telnyx', r.status, e.code != null ? Number(e.code) || e.code : null, str(e.detail || e.title || r.data?.message || `HTTP ${r.status}`));
}
const tnFeatures = (f = []) => { const s = new Set((Array.isArray(f) ? f : []).map((x) => str(x?.name || x).toLowerCase())); return { sms: s.has('sms'), mms: s.has('mms'), voice: s.has('voice') }; };
const tnNumber = (n = {}) => ({ id: str(n.id), phoneNumber: str(n.phone_number), name: str(n.customer_reference || ''), capabilities: null, status: str(n.status), type: str(n.phone_number_type), connectionId: n.connection_id || null, messagingProfileId: n.messaging_profile_id && n.messaging_profile_id !== 'UNAVAILABLE' ? n.messaging_profile_id : null, campaignId: n.messaging_campaign_id || null, createdAt: iso(n.purchased_at), deletionLocked: n.deletion_lock_enabled === true });
const tnMessage = (m = {}) => { const to = Array.isArray(m.to) ? m.to[0] || {} : {}; return { id: str(m.id), from: str(m.from?.phone_number || m.from), to: str(to.phone_number || m.to), text: str(m.text), status: str(to.status || m.status), direction: m.direction === 'inbound' ? 'in' : 'out',
  segments: num(m.parts), media: Array.isArray(m.media) ? m.media.length : 0, mediaItems: (m.media || []).map((x) => ({ url: str(x.url), contentType: str(x.content_type) })), error: Array.isArray(m.errors) && m.errors.length ? { code: m.errors[0].code, message: str(m.errors[0].detail || m.errors[0].title) } : null,
  price: m.cost?.amount != null ? { amount: num(m.cost.amount), currency: str(m.cost.currency) } : null, at: iso(m.received_at || m.sent_at || m.completed_at) }; };
const tnTexmlCall = (x = {}) => ({ id: str(x.sid), from: str(x.from), to: str(x.to), status: str(x.status), direction: str(x.direction), duration: num(x.duration), startedAt: iso(x.start_time), endedAt: iso(x.end_time), price: x.price != null ? { amount: num(x.price), currency: str(x.price_unit) } : null });
const needsAcct = (c) => { if (!c.texmlAccountSid) throw Object.assign(new PhoneApiError('telnyx', 409, null, 'Reading Telnyx call history needs the Telnyx TeXML account id (texmlAccountSid). It arrives as AccountSid on the first TeXML webhook for a number set up here: call one of the numbers once, then pass it.'), { own: true }); return encodeURIComponent(c.texmlAccountSid); };

const telnyx = {
  label: 'Telnyx',
  async identify(c) { const b = (await tnCall(c, 'get', '/balance')).data || {}; return { id: '', name: 'Telnyx account', balance: num(b.balance), currency: str(b.currency), status: 'active', type: '' }; },
  async searchNumbers(c, { country = 'US', type = 'local', areaCode, contains, sms, mms, voice, region, locality, limit = 20 } = {}) {
    const q = { 'filter[country_code]': str(country).toUpperCase(), 'filter[phone_number_type]': type, 'filter[limit]': Math.min(Math.max(Number(limit) || 20, 1), 50) };
    if (areaCode) q['filter[national_destination_code]'] = areaCode; if (contains) q['filter[phone_number][contains]'] = contains; if (region) q['filter[administrative_area]'] = region; if (locality) q['filter[locality]'] = locality;
    const feats = [sms && 'sms', mms && 'mms', voice && 'voice'].filter(Boolean); if (feats.length) q['filter[features][]'] = feats;
    const d = await tnCall(c, 'get', '/available_phone_numbers', { query: q });
    return (d.data || []).map((n) => { const reg = (k) => str((n.region_information || []).find((r) => r.region_type === k)?.region_name); return { phoneNumber: str(n.phone_number), name: str(n.vanity_format || n.phone_number), locality: reg('location') || reg('rate_center'), region: reg('state'), country: reg('country_code') || str(country).toUpperCase(), capabilities: tnFeatures(n.features), monthlyCost: n.cost_information ? { amount: num(n.cost_information.monthly_cost), upfront: num(n.cost_information.upfront_cost), currency: str(n.cost_information.currency) } : null, type }; });
  },
  async listNumbers(c, { limit = 100 } = {}) {
    const size = Math.min(Math.max(Number(limit) || 100, 1), 250);
    const d = await tnCall(c, 'get', '/phone_numbers', { query: { 'page[size]': size } });
    let feats = null;
    try { const m = await tnCall(c, 'get', '/phone_numbers/messaging', { query: { 'page[size]': size } }); feats = new Map((m.data || []).map((x) => [str(x.phone_number), x.features || {}])); } catch { feats = null; }
    return (d.data || []).map((n) => { const row = tnNumber(n); const f = feats?.get(row.phoneNumber); return f ? { ...row, capabilities: { sms: !!f.sms, mms: !!f.mms, voice: !!row.connectionId } } : row; });
  },
  async buyNumber(c, { phoneNumber, messagingProfileId, connectionId } = {}) {
    const o = (await tnCall(c, 'post', '/number_orders', { body: { phone_numbers: [{ phone_number: phoneNumber }], ...(messagingProfileId ? { messaging_profile_id: messagingProfileId } : {}), ...(connectionId ? { connection_id: connectionId } : {}) } })).data || {};
    const row = (o.phone_numbers || [])[0] || {};
    return { orderId: str(o.id), status: str(o.status), pending: o.status === 'pending', number: { id: str(row.id), phoneNumber: str(row.phone_number || phoneNumber), status: str(row.status), type: str(row.phone_number_type) } };
  },
  async getOrder(c, id) { const o = (await tnCall(c, 'get', `/number_orders/${encodeURIComponent(id)}`)).data || {}; return { orderId: str(o.id), status: str(o.status), numbers: (o.phone_numbers || []).map((p) => ({ id: str(p.id), phoneNumber: str(p.phone_number), status: str(p.status), requirementsMet: p.requirements_met !== false })) }; },
  async updateNumber(c, id, { connectionId, name } = {}) { const b = {}; if (connectionId !== undefined) b.connection_id = connectionId || null; if (name !== undefined) b.customer_reference = name; return tnNumber((await tnCall(c, 'patch', `/phone_numbers/${encodeURIComponent(id)}`, { body: b })).data || {}); },
  async setNumberMessagingProfile(c, id, profileId) { const d = (await tnCall(c, 'patch', `/phone_numbers/${encodeURIComponent(id)}/messaging`, { body: { messaging_profile_id: profileId } })).data || {}; return { id: str(d.id), messagingProfileId: d.messaging_profile_id || null }; },
  async releaseNumber(c, id) { await tnCall(c, 'delete', `/phone_numbers/${encodeURIComponent(id)}`); return { released: true }; },
  async messagingProfiles(c) { const d = await tnCall(c, 'get', '/messaging_profiles', { query: { 'page[size]': 250 } }); return (d.data || []).map((p) => ({ id: str(p.id), name: str(p.name), webhookUrl: str(p.webhook_url), enabled: p.enabled !== false })); },
  async createMessagingProfile(c, { name, webhookUrl } = {}) { const p = (await tnCall(c, 'post', '/messaging_profiles', { body: { name, whitelisted_destinations: ['*'], webhook_url: webhookUrl, webhook_api_version: '2' } })).data || {}; return { id: str(p.id), name: str(p.name), webhookUrl: str(p.webhook_url) }; },
  async updateMessagingProfile(c, id, { webhookUrl } = {}) { const p = (await tnCall(c, 'patch', `/messaging_profiles/${encodeURIComponent(id)}`, { body: { webhook_url: webhookUrl, webhook_api_version: '2' } })).data || {}; return { id: str(p.id), webhookUrl: str(p.webhook_url) }; },
  async texmlApps(c) { const d = await tnCall(c, 'get', '/texml_applications', { query: { 'page[size]': 250 } }); return (d.data || []).map((a) => ({ id: str(a.id), name: str(a.friendly_name), voiceUrl: str(a.voice_url) })); },
  async createTexmlApp(c, { name, voiceUrl, statusUrl } = {}) { const a = (await tnCall(c, 'post', '/texml_applications', { body: { friendly_name: name, voice_url: voiceUrl, voice_method: 'post', ...(statusUrl ? { status_callback: statusUrl, status_callback_method: 'post' } : {}) } })).data || {}; return { id: str(a.id), name: str(a.friendly_name), voiceUrl: str(a.voice_url) }; },
  async updateTexmlApp(c, id, { name, voiceUrl, statusUrl } = {}) { const a = (await tnCall(c, 'patch', `/texml_applications/${encodeURIComponent(id)}`, { body: { friendly_name: name, voice_url: voiceUrl, voice_method: 'post', ...(statusUrl ? { status_callback: statusUrl } : {}) } })).data || {}; return { id: str(a.id), voiceUrl: str(a.voice_url) }; },
  async sendMessage(c, { from, to, text, mediaUrls = [], statusUrl, sendAt } = {}) {
    const m = (await tnCall(c, 'post', '/messages', { body: { from, to, text, ...(mediaUrls.length ? { media_urls: mediaUrls, type: 'MMS' } : {}), ...(statusUrl ? { webhook_url: statusUrl, use_profile_webhooks: false } : {}), ...(sendAt ? { send_at: sendAt } : {}) } })).data || {};
    return tnMessage(m);
  },
  async getMessage(c, id) { return tnMessage((await tnCall(c, 'get', `/messages/${encodeURIComponent(id)}`)).data || {}); },
  async listMessages() { return null; },
  async listCalls(c, { to, from, status, after, limit = 50 } = {}) {
    const q = { PageSize: Math.min(Math.max(Number(limit) || 50, 1), 1000) }; if (to) q.To = to; if (from) q.From = from; if (status) q.Status = status; if (after) q['StartTime>'] = str(after).slice(0, 10);
    const d = await tnCall(c, 'get', `/texml/Accounts/${needsAcct(c)}/Calls`, { query: q });
    return (d.calls || []).map(tnTexmlCall);
  },
  async getCall(c, id) { return tnTexmlCall(await tnCall(c, 'get', `/texml/Accounts/${needsAcct(c)}/Calls/${encodeURIComponent(id)}`)); },
  async createCall(c, { to, from, twiml, statusUrl, timeout, applicationId, timeLimit } = {}) {
    const d = await tnCall(c, 'post', `/texml/Accounts/${needsAcct(c)}/Calls`, { body: { To: to, From: from, ApplicationSid: applicationId, Texml: twiml, ...(statusUrl ? { StatusCallback: statusUrl } : {}), ...(timeout ? { Timeout: timeout } : {}), ...(Number(timeLimit) > 0 ? { TimeLimit: Math.max(30, Math.min(14400, Math.floor(Number(timeLimit)))) } : {}) } });
    return { id: str(d.call_sid || d.sid || ''), from: str(d.from || from), to: str(d.to || to), status: str(d.status || 'accepted') };
  },
  async callRecordings(c, callId) {
    const [r, t] = await Promise.all([tnCall(c, 'get', `/texml/Accounts/${needsAcct(c)}/Recordings.json`, { query: { PageSize: 100 } }), tnCall(c, 'get', `/texml/Accounts/${needsAcct(c)}/Transcriptions.json`, { query: { PageSize: 100 } }).catch(() => ({ transcriptions: [] }))]);
    const tx = new Map((t.transcriptions || []).filter((x) => x.status === 'completed').map((x) => [str(x.recording_sid), str(x.transcription_text)]));
    return (r.recordings || []).filter((x) => !callId || str(x.call_sid) === str(callId)).map((x) => ({ id: str(x.sid), callId: str(x.call_sid), duration: num(x.duration), status: str(x.status), at: iso(x.date_created || x.start_time), mediaUrl: str(x.media_url), transcript: tx.get(str(x.sid)) || null }));
  },
  async recordingMedia(c, rec) {
    const r = await c.http({ method: 'get', url: rec.mediaUrl, responseType: 'arraybuffer', headers: /telnyx\.com/.test(rec.mediaUrl) ? { Authorization: `Bearer ${c.key}` } : {} });
    if (r.status >= 200 && r.status < 300) return { bytes: Buffer.from(r.data), contentType: str(r.headers?.['content-type'] || 'audio/mpeg') };
    throw new PhoneApiError('telnyx', r.status, null, `HTTP ${r.status}`);
  },
  async registrations(c) {
    const [b, tf] = await Promise.all([tnCall(c, 'get', '/10dlc/brand', { query: { recordsPerPage: 100 } }), tnCall(c, 'get', '/messaging_tollfree/verification/requests', { query: { page: 1, page_size: 100 } })]);
    const brands = (b.records || []).map((x) => ({ id: str(x.brandId), status: str(x.status), type: str(x.entityType), identityStatus: str(x.identityStatus), name: str(x.displayName || x.companyName), tcrId: str(x.tcrBrandId), errors: x.failureReasons || [], createdAt: iso(x.createdAt) }));
    const campaigns = [];
    for (const br of brands.slice(0, 20)) {
      const k = await tnCall(c, 'get', '/10dlc/campaign', { query: { brandId: br.id, recordsPerPage: 100 } });
      for (const x of k.records || []) campaigns.push({ id: str(x.campaignId), brandId: str(x.brandId), status: str(x.campaignStatus || x.status), submission: str(x.submissionStatus), useCase: str(x.usecase), description: str(x.description), numbers: num(x.assignedPhoneNumbersCount), errors: x.failureReasons || [], createdAt: iso(x.createdAt) });
    }
    return { brands, campaigns, messagingServices: [], tollFree: (tf.records || []).map((v) => ({ id: str(v.id), phoneNumbers: (v.phoneNumbers || []).map((p) => str(p.phoneNumber || p)), status: str(v.verificationStatus), reason: str(v.reason || ''), createdAt: iso(v.createdAt) })) };
  },
  async readRegistrationRef(c, kind, id) {
    if (kind !== 'brand') throw new Error(`no Telnyx registration kind "${kind}"`);
    const d = await tnCall(c, 'get', `/10dlc/brand/${encodeURIComponent(str(id))}`); const x = d?.data && typeof d.data === 'object' ? d.data : d || {};
    return { id: str(x.brandId || x.id), accountSid: '', name: str(x.displayName || x.companyName || ''), status: str(x.status || x.identityStatus || '') };
  },
  async createBrand(c, b = {}) {
    const x = await tnCall(c, 'post', '/10dlc/brand', { body: Object.fromEntries(Object.entries({ entityType: b.entityType, displayName: b.displayName, companyName: b.companyName, country: b.country || 'US', email: b.email, vertical: b.vertical, ein: b.ein, phone: b.phone, street: b.street, city: b.city, state: b.state, postalCode: b.postalCode, website: b.website, firstName: b.firstName, lastName: b.lastName, businessContactEmail: b.businessContactEmail }).filter(([, v]) => v != null && v !== '')) });
    return { id: str(x.brandId), status: str(x.status), identityStatus: str(x.identityStatus) };
  },
  async createCampaign(c, k = {}) {
    const s = Array.isArray(k.samples) ? k.samples : [];
    const x = await tnCall(c, 'post', '/10dlc/campaignBuilder', { body: Object.fromEntries(Object.entries({ brandId: k.brandId, description: k.description, usecase: k.useCase, messageFlow: k.messageFlow, sample1: s[0], sample2: s[1], sample3: s[2], sample4: s[3], sample5: s[4], optinMessage: k.optInMessage, optoutMessage: k.optOutMessage, helpMessage: k.helpMessage, embeddedLink: k.hasLinks, embeddedPhone: k.hasPhone, privacyPolicyLink: k.privacyPolicyUrl, termsAndConditionsLink: k.termsUrl, resellerId: k.resellerId, subscriberOptin: true, subscriberOptout: true, subscriberHelp: true }).filter(([, v]) => v != null && v !== '')) });
    return { id: str(x.campaignId), status: str(x.campaignStatus || x.submissionStatus), brandId: str(x.brandId) };
  },
  async assignNumberToCampaign(c, { phoneNumber, campaignId } = {}) { const x = await tnCall(c, 'post', '/10dlc/phone_number_campaigns', { body: { phoneNumber, campaignId } }); return { phoneNumber: str(x.phoneNumber), campaignId: str(x.campaignId), status: str(x.assignmentStatus) }; },
  async submitTollFree(c, v = {}) {
    const x = await tnCall(c, 'post', '/messaging_tollfree/verification/requests', { body: Object.fromEntries(Object.entries({ businessName: v.businessName, corporateWebsite: v.website, businessAddr1: v.address1, businessAddr2: v.address2, businessCity: v.city, businessState: v.state, businessZip: v.postalCode, businessContactFirstName: v.contactFirstName, businessContactLastName: v.contactLastName, businessContactEmail: v.email, businessContactPhone: v.contactPhone, messageVolume: v.messageVolume, phoneNumbers: (v.phoneNumbers || []).map((p) => ({ phoneNumber: p })), useCase: v.useCase, useCaseSummary: v.useCaseSummary, productionMessageContent: v.messageSample, optInWorkflow: v.optInWorkflow, optInWorkflowImageURLs: (v.optInImageUrls || []).map((u) => ({ url: u })), additionalInformation: v.additionalInformation, businessRegistrationNumber: v.registrationNumber, entityType: v.businessType, privacyPolicyURL: v.privacyPolicyUrl, termsAndConditionURL: v.termsUrl }).filter(([, val]) => val != null && val !== '' && !(Array.isArray(val) && !val.length))) });
    return { id: str(x.id || x.verificationRequestId), status: str(x.verificationStatus || 'In Progress') };
  },
  async optOuts(c, { messagingProfileId } = {}) { const d = await tnCall(c, 'get', '/messaging_optouts', { query: { 'page[size]': 250, ...(messagingProfileId ? { 'filter[messaging_profile_id]': messagingProfileId } : {}) } }); return (d.data || []).map((o) => ({ phone: str(o.from), to: str(o.to), keyword: str(o.keyword), at: iso(o.created_at) })); },
  async outboundVoiceProfiles(c) { const d = await tnCall(c, 'get', '/outbound_voice_profiles', { query: { 'page[size]': 100 } }); return (d.data || []).map((p) => ({ id: str(p.id), name: str(p.name), destinations: Array.isArray(p.whitelisted_destinations) ? p.whitelisted_destinations : [], maxRate: p.max_destination_rate ?? null, dailyLimit: str(p.daily_spend_limit || ''), dailyLimitOn: p.daily_spend_limit_enabled === true })); },
  async createOutboundVoiceProfile(c, { name, destinations, maxRate, dailyLimitUsd } = {}) {
    const p = (await tnCall(c, 'post', '/outbound_voice_profiles', { body: { name, traffic_type: 'conversational', service_plan: 'global', whitelisted_destinations: destinations, ...(maxRate != null ? { max_destination_rate: maxRate } : {}), ...(dailyLimitUsd ? { daily_spend_limit: String(dailyLimitUsd), daily_spend_limit_enabled: true } : {}) } })).data || {};
    return { id: str(p.id), name: str(p.name) };
  },
  async setTexmlAppOutboundProfile(c, appId, profileId) { const a = (await tnCall(c, 'patch', `/texml_applications/${encodeURIComponent(appId)}`, { body: { outbound: { outbound_voice_profile_id: profileId } } })).data || {}; return { id: str(a.id || appId), outboundVoiceProfileId: str(a.outbound?.outbound_voice_profile_id || profileId) }; },
  async setMessagingProfileDailyLimit(c, id, usd) { const p = (await tnCall(c, 'patch', `/messaging_profiles/${encodeURIComponent(id)}`, { body: { daily_spend_limit: String(usd), daily_spend_limit_enabled: true } })).data || {}; return { id: str(p.id || id), dailyLimit: str(p.daily_spend_limit || usd) }; },
  async detailRecords(c, recordType, { since = '', timeField = 'created_at', page = 1, size = 50 } = {}) {
    const q = { 'filter[record_type]': recordType, sort: timeField, 'page[number]': page, 'page[size]': Math.min(Math.max(Number(size) || 50, 1), 50) };
    if (since) q[`filter[${timeField}][gte]`] = since; else q['filter[date_range]'] = 'last_week';
    const d = await tnCall(c, 'get', '/detail_records', { query: q });
    return { records: Array.isArray(d.data) ? d.data : [], totalPages: num(d.meta?.total_pages) || 0 };
  },
  async portabilityCheck(c, numbers = []) { const d = await tnCall(c, 'post', '/portability_checks', { body: { phone_numbers: numbers } }); return (d.data || []).map((x) => ({ phoneNumber: str(x.phone_number), portable: x.portable === true, fastPortable: x.fast_portable === true, reason: str(x.not_portable_reason || '') })); },
  async createPortOrders(c, { numbers = [], customerReference } = {}) { const d = await tnCall(c, 'post', '/porting_orders', { body: { phone_numbers: numbers, ...(customerReference ? { customer_reference: customerReference } : {}) } }); return (Array.isArray(d.data) ? d.data : [d.data || {}]).map(tnPortOrder); },
  async getPortOrder(c, id) { return tnPortOrder((await tnCall(c, 'get', `/porting_orders/${encodeURIComponent(id)}`)).data || {}); },
  async listPortOrders(c, { status = '' } = {}) { const d = await tnCall(c, 'get', '/porting_orders', { query: { 'page[size]': 100, ...(status ? { 'filter[status]': status } : {}) } }); return (d.data || []).map(tnPortOrder); },
  async updatePortOrder(c, id, body = {}) { return tnPortOrder((await tnCall(c, 'patch', `/porting_orders/${encodeURIComponent(id)}`, { body })).data || {}); },
  async confirmPortOrder(c, id) { return tnPortOrder((await tnCall(c, 'post', `/porting_orders/${encodeURIComponent(id)}/actions/confirm`)).data || {}); },
  async cancelPortOrder(c, id) { return tnPortOrder((await tnCall(c, 'post', `/porting_orders/${encodeURIComponent(id)}/actions/cancel`)).data || {}); },
  async portRequirements(c, id) { const d = await tnCall(c, 'get', `/porting_orders/${encodeURIComponent(id)}/requirements`); return (d.data || []).map((r) => ({ type: str(r.requirement_type?.name || r.requirement_type_id || r.field_type || ''), status: str(r.requirement_status || r.status || ''), description: str(r.requirement_type?.description || '') })); },
  async uploadDocument(c, { url, file, filename } = {}) { const d = (await tnCall(c, 'post', '/documents', { body: { ...(url ? { url } : {}), ...(file ? { file } : {}), ...(filename ? { filename } : {}) } })).data || {}; return { id: str(d.id), status: str(d.status) }; },
  async verifyProfiles(c) { const d = await tnCall(c, 'get', '/verify_profiles', { query: { 'page[size]': 100 } }); return (d.data || []).map((p) => ({ id: str(p.id), name: str(p.name) })); },
  async createVerifyProfile(c, { name, appName, codeLength = 6, timeoutSecs = 600, destinations } = {}) { const p = (await tnCall(c, 'post', '/verify_profiles', { body: { name, sms: { app_name: str(appName || name).slice(0, 30), code_length: codeLength, default_verification_timeout_secs: timeoutSecs, ...(destinations ? { whitelisted_destinations: destinations } : {}) } } })).data || {}; return { id: str(p.id), name: str(p.name) }; },
  async sendVerificationSms(c, { phoneNumber, verifyProfileId, timeoutSecs } = {}) { const v = (await tnCall(c, 'post', '/verifications/sms', { body: { phone_number: phoneNumber, verify_profile_id: verifyProfileId, ...(timeoutSecs ? { timeout_secs: timeoutSecs } : {}) } })).data || {}; return { id: str(v.id), status: str(v.status), phoneNumber: str(v.phone_number || phoneNumber), timeoutSecs: num(v.timeout_secs) }; },
  async checkVerification(c, { phoneNumber, verifyProfileId, code } = {}) { const v = (await tnCall(c, 'post', `/verifications/by_phone_number/${encodeURIComponent(phoneNumber)}/actions/verify`, { body: { code: str(code), verify_profile_id: verifyProfileId } })).data || {}; return { phoneNumber: str(v.phone_number || phoneNumber), accepted: str(v.response_code) === 'accepted' }; },
};
const tnPortOrder = (o = {}) => ({ id: str(o.id), status: str(o.status?.value || o.status || ''), reference: str(o.customer_reference || ''), supportKey: str(o.support_key || ''), numbers: (o.phone_numbers || []).map((p) => ({ phoneNumber: str(p.phone_number), status: str(p.porting_order_status || p.activation_status || ''), portability: str(p.portability_status || '') })), numberCount: num(o.porting_phone_numbers_count) || (o.phone_numbers || []).length,
  requirementsMet: o.requirements_met === true, documents: { loa: o.documents?.loa || null, invoice: o.documents?.invoice || null }, focDate: str(o.activation_settings?.foc_datetime_actual || o.activation_settings?.foc_datetime_requested || ''),
  exceptions: (o.status?.details || []).map((d) => ({ code: str(d.code), description: str(d.description), action: str(d.remediation?.action || ''), fields: Array.isArray(d.remediation?.fields) ? d.remediation.fields : [], document: d.remediation?.required_document || null })), createdAt: iso(o.created_at), updatedAt: iso(o.updated_at) });

export const PHONE_API = Object.freeze({ twilio, telnyx });

/** Parse a Telnyx messaging webhook body. { kind:'received'|'status'|'other', message } */
export function telnyxWebhookEvent(body) {
  const d = body?.data || {};
  const t = str(d.event_type);
  const p = d.payload || {};
  if (t === 'message.received') return { kind: 'received', id: str(p.id), from: str(p.from?.phone_number), to: str((p.to || [])[0]?.phone_number), text: str(p.text), media: (p.media || []).map((m) => ({ url: str(m.url), contentType: str(m.content_type) })), at: iso(p.received_at) || iso(d.occurred_at), autoresponse: str(p.autoresponse_type || '') };
  if (t === 'message.sent' || t === 'message.finalized') { const to = (p.to || [])[0] || {}; return { kind: 'status', id: str(p.id), status: str(to.status), error: Array.isArray(p.errors) && p.errors.length ? { code: p.errors[0].code, message: str(p.errors[0].detail || p.errors[0].title) } : null }; }
  return { kind: 'other', type: t };
}
