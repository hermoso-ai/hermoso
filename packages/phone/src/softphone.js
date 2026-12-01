
import crypto from 'node:crypto';
import { PhoneApiError } from './providers.js';

const str = (v) => String(v ?? '');
const TW_API = 'https://api.twilio.com', TW_TRUNK = 'https://trunking.twilio.com', TN_API = 'https://api.telnyx.com/v2';

function twForm(obj = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) { if (v == null || v === '') continue; p.append(k, typeof v === 'boolean' ? (v ? 'true' : 'false') : str(v)); }
  return p.toString();
}
async function tw(c, method, url, { form = null, query = null } = {}) {
  const r = await c.http({ method, url, params: query || undefined, data: form ? twForm(form) : undefined, auth: { username: c.user, password: c.pass }, headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {} });
  if (r.status >= 200 && r.status < 300) return r.data ?? {};
  const d = r.data && typeof r.data === 'object' ? r.data : {};
  throw new PhoneApiError('twilio', r.status, d.code ?? null, str(d.message || d.detail || `HTTP ${r.status}`));
}
const twA = (c, p) => `${c.base?.api || TW_API}/2010-04-01/Accounts/${encodeURIComponent(c.sid)}${p}`;
const twT = (c, p) => `${c.base?.trunking || c.base?.api || TW_TRUNK}${p}`;
async function tn(c, method, p, { body = null, query = null, text = false } = {}) {
  const r = await c.http({ method, url: `${c.base?.api || TN_API}${p}`, params: query || undefined, data: body || undefined, headers: { Authorization: `Bearer ${c.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(text ? { responseType: 'text' } : {}) });
  if (r.status >= 200 && r.status < 300) return r.data ?? {};
  const e = Array.isArray(r.data?.errors) ? r.data.errors[0] || {} : {};
  throw new PhoneApiError('telnyx', r.status, e.code != null ? Number(e.code) || e.code : null, str(e.detail || e.title || r.data?.message || `HTTP ${r.status}`));
}

const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
export const SOFTPHONE_TOKEN_TTL = 3600;
/** A browser identity Twilio accepts: letters, digits and underscore only. */
export const softphoneIdentity = (seed) => `hm_${str(seed).replace(/[^A-Za-z0-9]/g, '').slice(0, 24) || 'phone'}`;
export function twilioAccessToken({ accountSid, keySid, keySecret, appSid, identity, ttl = SOFTPHONE_TOKEN_TTL, now = Date.now() } = {}) {
  if (!accountSid || !keySid || !keySecret || !appSid || !/^[A-Za-z0-9_]{1,121}$/.test(str(identity))) throw new Error('twilioAccessToken: accountSid, keySid, keySecret, appSid and an identity of letters, digits and underscores are required');
  const iat = Math.floor(now / 1000), exp = iat + Math.min(Math.max(Number(ttl) || SOFTPHONE_TOKEN_TTL, 60), 86400);
  const head = b64u({ typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' });
  const body = b64u({ jti: `${keySid}-${iat}`, iss: keySid, sub: accountSid, iat, exp, grants: { identity, voice: { incoming: { allow: true }, outgoing: { application_sid: appSid } } } });
  const sig = crypto.createHmac('sha256', keySecret).update(`${head}.${body}`).digest('base64url');
  return { token: `${head}.${body}.${sig}`, expiresAt: new Date(exp * 1000).toISOString(), identity };
}
/** The TwiML App's answer to a browser call: dial `to` from `callerId` (a number on the account), the caller hearing ringback. */
const xml = (s) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function softphoneOutboundTwiml({ to, callerId, record = false, actionUrl = '' }) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${xml(callerId)}" answerOnBridge="true"${record ? ' record="record-from-answer-dual"' : ''}${actionUrl ? ` action="${xml(actionUrl)}" method="POST"` : ''}><Number>${xml(to)}</Number></Dial></Response>`;
}
/** An inbound call rung in the browser(s) signed in as `identity` (twilio.com/docs/voice/twiml/client). */
export function softphoneInboundTwiml({ identity, timeout = 25, actionUrl = '', record = false, recordingUrl = '' }) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="${Math.min(Math.max(Number(timeout) || 25, 5), 60)}"${actionUrl ? ` action="${xml(actionUrl)}" method="POST"` : ''}${record ? ` record="record-from-answer-dual"${recordingUrl ? ` recordingStatusCallback="${xml(recordingUrl)}"` : ''}` : ''}><Client>${xml(identity)}</Client></Dial></Response>`;
}

const twTrunk = (t = {}) => ({ id: str(t.sid), name: str(t.friendly_name), terminationUri: str(t.domain_name), secure: t.secure === true, cnamLookup: t.cnam_lookup_enabled === true, transferMode: str(t.transfer_mode || ''), recording: t.recording || null, createdAt: str(t.date_created || '') });
export const twilioSip = {
  async createApiKey(c, name) { const k = await tw(c, 'post', twA(c, '/Keys.json'), { form: { FriendlyName: str(name).slice(0, 64) } }); return { sid: str(k.sid), secret: str(k.secret) }; },
  async deleteApiKey(c, sid) { await tw(c, 'delete', twA(c, `/Keys/${encodeURIComponent(sid)}.json`)); return { deleted: true }; },
  async getApp(c, sid) { const a = await tw(c, 'get', twA(c, `/Applications/${encodeURIComponent(sid)}.json`)); return { sid: str(a.sid), name: str(a.friendly_name), voiceUrl: str(a.voice_url) }; },
  async createApp(c, { name, voiceUrl }) { const a = await tw(c, 'post', twA(c, '/Applications.json'), { form: { FriendlyName: str(name).slice(0, 64), VoiceUrl: voiceUrl, VoiceMethod: 'POST' } }); return { sid: str(a.sid), name: str(a.friendly_name), voiceUrl: str(a.voice_url) }; },
  async updateApp(c, sid, { voiceUrl }) { const a = await tw(c, 'post', twA(c, `/Applications/${encodeURIComponent(sid)}.json`), { form: { VoiceUrl: voiceUrl, VoiceMethod: 'POST' } }); return { sid: str(a.sid), voiceUrl: str(a.voice_url) }; },
  async deleteApp(c, sid) { await tw(c, 'delete', twA(c, `/Applications/${encodeURIComponent(sid)}.json`)); return { deleted: true }; },

  async listTrunks(c) { const d = await tw(c, 'get', twT(c, '/v1/Trunks'), { query: { PageSize: 50 } }); return (d.trunks || []).map(twTrunk); },
  async getTrunk(c, id) {
    const e = encodeURIComponent(id);
    const [t, o, cl, acl, pn] = await Promise.all([tw(c, 'get', twT(c, `/v1/Trunks/${e}`)), tw(c, 'get', twT(c, `/v1/Trunks/${e}/OriginationUrls`), { query: { PageSize: 20 } }),
      tw(c, 'get', twT(c, `/v1/Trunks/${e}/CredentialLists`), { query: { PageSize: 20 } }), tw(c, 'get', twT(c, `/v1/Trunks/${e}/IpAccessControlLists`), { query: { PageSize: 20 } }), tw(c, 'get', twT(c, `/v1/Trunks/${e}/PhoneNumbers`), { query: { PageSize: 100 } })]);
    return { ...twTrunk(t),
      originationUris: (o.origination_urls || []).map((u) => ({ id: str(u.sid), uri: str(u.sip_url), priority: u.priority ?? null, weight: u.weight ?? null, enabled: u.enabled !== false })),
      credentialLists: (cl.credential_lists || []).map((x) => ({ id: str(x.sid), name: str(x.friendly_name) })),
      ipAccessControlLists: (acl.ip_access_control_lists || []).map((x) => ({ id: str(x.sid), name: str(x.friendly_name) })),
      numbers: (pn.phone_numbers || []).map((n) => ({ id: str(n.sid), phoneNumber: str(n.phone_number) })) };
  },
  async createTrunk(c, { name, domainName, secure, cnamLookup }) { return twTrunk(await tw(c, 'post', twT(c, '/v1/Trunks'), { form: { FriendlyName: str(name).slice(0, 64), DomainName: domainName, Secure: secure, CnamLookupEnabled: cnamLookup } })); },
  async updateTrunk(c, id, { name, domainName, secure, cnamLookup }) { return twTrunk(await tw(c, 'post', twT(c, `/v1/Trunks/${encodeURIComponent(id)}`), { form: { FriendlyName: name, DomainName: domainName, Secure: secure, CnamLookupEnabled: cnamLookup } })); },
  async deleteTrunk(c, id) { await tw(c, 'delete', twT(c, `/v1/Trunks/${encodeURIComponent(id)}`)); return { deleted: true }; },
  async addOrigination(c, id, { uri, priority = 10, weight = 10, name = 'PBX' }) { const u = await tw(c, 'post', twT(c, `/v1/Trunks/${encodeURIComponent(id)}/OriginationUrls`), { form: { SipUrl: uri, Priority: priority, Weight: weight, Enabled: true, FriendlyName: str(name).slice(0, 64) } }); return { id: str(u.sid), uri: str(u.sip_url) }; },
  async removeOrigination(c, id, urlSid) { await tw(c, 'delete', twT(c, `/v1/Trunks/${encodeURIComponent(id)}/OriginationUrls/${encodeURIComponent(urlSid)}`)); return { removed: true }; },
  async createCredentialList(c, { name, username, password }) {
    const l = await tw(c, 'post', twA(c, '/SIP/CredentialLists.json'), { form: { FriendlyName: str(name).slice(0, 64) } });
    await tw(c, 'post', twA(c, `/SIP/CredentialLists/${encodeURIComponent(l.sid)}/Credentials.json`), { form: { Username: username, Password: password } });
    return { id: str(l.sid) };
  },
  async createIpAcl(c, { name, ips = [] }) {
    const l = await tw(c, 'post', twA(c, '/SIP/IpAccessControlLists.json'), { form: { FriendlyName: str(name).slice(0, 64) } });
    for (const ip of ips) { const [addr, cidr] = str(ip).split('/'); await tw(c, 'post', twA(c, `/SIP/IpAccessControlLists/${encodeURIComponent(l.sid)}/IpAddresses.json`), { form: { FriendlyName: addr, IpAddress: addr, ...(cidr ? { CidrPrefixLength: cidr } : {}) } }); }
    return { id: str(l.sid) };
  },
  async attachCredentialList(c, id, listSid) { await tw(c, 'post', twT(c, `/v1/Trunks/${encodeURIComponent(id)}/CredentialLists`), { form: { CredentialListSid: listSid } }); return { ok: true }; },
  async attachIpAcl(c, id, aclSid) { await tw(c, 'post', twT(c, `/v1/Trunks/${encodeURIComponent(id)}/IpAccessControlLists`), { form: { IpAccessControlListSid: aclSid } }); return { ok: true }; },
  async addNumber(c, id, numberSid) { const n = await tw(c, 'post', twT(c, `/v1/Trunks/${encodeURIComponent(id)}/PhoneNumbers`), { form: { PhoneNumberSid: numberSid } }); return { id: str(n.sid), phoneNumber: str(n.phone_number) }; },
  async removeNumber(c, id, numberSid) { await tw(c, 'delete', twT(c, `/v1/Trunks/${encodeURIComponent(id)}/PhoneNumbers/${encodeURIComponent(numberSid)}`)); return { removed: true }; },
};

const tnConn = (kind) => (x = {}) => ({ id: str(x.id), kind, name: str(x.connection_name), active: x.active !== false, username: kind === 'credential' ? str(x.user_name) : '', outboundVoiceProfileId: str(x.outbound?.outbound_voice_profile_id || ''), transport: str(x.transport_protocol || ''), createdAt: str(x.created_at || '') });
const TN_KIND_PATH = Object.freeze({ credential: '/credential_connections', fqdn: '/fqdn_connections', ip: '/ip_connections' });
export const telnyxSip = {
  async listConnections(c) {
    const out = [];
    for (const [kind, p] of Object.entries(TN_KIND_PATH)) { const d = await tn(c, 'get', p, { query: { 'page[size]': 100 } }); out.push(...(d.data || []).map(tnConn(kind))); }
    return out;
  },
  async getConnection(c, kind, id) {
    const p = TN_KIND_PATH[kind]; if (!p) throw new Error(`no Telnyx connection kind "${kind}"`);
    const x = tnConn(kind)((await tn(c, 'get', `${p}/${encodeURIComponent(id)}`)).data || {});
    if (kind === 'fqdn') { const f = await tn(c, 'get', '/fqdns', { query: { 'filter[connection_id]': id, 'page[size]': 50 } }); x.fqdns = (f.data || []).map((y) => ({ id: str(y.id), fqdn: str(y.fqdn), port: y.port ?? null })); }
    if (kind === 'ip') { const f = await tn(c, 'get', '/ips', { query: { 'filter[connection_id]': id, 'page[size]': 50 } }); x.ips = (f.data || []).map((y) => ({ id: str(y.id), ip: str(y.ip_address), port: y.port ?? null })); }
    return x;
  },
  async createCredentialConnection(c, { name, username, password, outboundVoiceProfileId = '' }) {
    return tnConn('credential')((await tn(c, 'post', '/credential_connections', { body: { connection_name: str(name).slice(0, 100), user_name: username, password, sip_uri_calling_preference: 'disabled', ...(outboundVoiceProfileId ? { outbound: { outbound_voice_profile_id: outboundVoiceProfileId } } : {}) } })).data || {});
  },
  async createFqdnConnection(c, { name, host, port = 5060, transport = 'UDP', outboundVoiceProfileId = '' }) {
    const conn = tnConn('fqdn')((await tn(c, 'post', '/fqdn_connections', { body: { connection_name: str(name).slice(0, 100), transport_protocol: transport, ...(outboundVoiceProfileId ? { outbound: { outbound_voice_profile_id: outboundVoiceProfileId } } : {}) } })).data || {});
    await tn(c, 'post', '/fqdns', { body: { connection_id: conn.id, fqdn: host, port: Number(port) || 5060, dns_record_type: 'a' } });
    return conn;
  },
  async createIpConnection(c, { name, ips = [], transport = 'UDP', outboundVoiceProfileId = '' }) {
    const conn = tnConn('ip')((await tn(c, 'post', '/ip_connections', { body: { connection_name: str(name).slice(0, 100), transport_protocol: transport, ...(outboundVoiceProfileId ? { outbound: { outbound_voice_profile_id: outboundVoiceProfileId } } : {}) } })).data || {});
    for (const ip of ips) { const [addr, port] = str(ip).split(':'); await tn(c, 'post', '/ips', { body: { connection_id: conn.id, ip_address: addr, ...(port ? { port: Number(port) } : {}) } }); }
    return conn;
  },
  async updateConnection(c, kind, id, { name, outboundVoiceProfileId, password }) {
    const p = TN_KIND_PATH[kind]; if (!p) throw new Error(`no Telnyx connection kind "${kind}"`);
    const body = { ...(name ? { connection_name: str(name).slice(0, 100) } : {}), ...(outboundVoiceProfileId ? { outbound: { outbound_voice_profile_id: outboundVoiceProfileId } } : {}), ...(kind === 'credential' && password ? { password } : {}) };
    return tnConn(kind)((await tn(c, 'patch', `${p}/${encodeURIComponent(id)}`, { body })).data || {});
  },
  async deleteConnection(c, kind, id) { const p = TN_KIND_PATH[kind]; if (!p) throw new Error(`no Telnyx connection kind "${kind}"`); await tn(c, 'delete', `${p}/${encodeURIComponent(id)}`); return { deleted: true }; },
  async setNumberConnection(c, numberId, connectionId) { const n = (await tn(c, 'patch', `/phone_numbers/${encodeURIComponent(numberId)}`, { body: { connection_id: connectionId || null } })).data || {}; return { id: str(n.id), phoneNumber: str(n.phone_number), connectionId: n.connection_id || null }; },
  async numbersOnConnection(c, connectionId) { const d = await tn(c, 'get', '/phone_numbers', { query: { 'filter[connection_id]': connectionId, 'page[size]': 250 } }); return (d.data || []).map((n) => ({ id: str(n.id), phoneNumber: str(n.phone_number) })); },
  async outboundVoiceProfiles(c) { const d = await tn(c, 'get', '/outbound_voice_profiles', { query: { 'page[size]': 100 } }); return (d.data || []).map((p) => ({ id: str(p.id), name: str(p.name), enabled: p.enabled !== false })); },
  async createTelephonyCredential(c, { connectionId, name, tag = 'hermoso-softphone', expiresAt = '' }) { const x = (await tn(c, 'post', '/telephony_credentials', { body: { connection_id: connectionId, name: str(name).slice(0, 100), tag, ...(expiresAt ? { expires_at: expiresAt } : {}) } })).data || {}; return { id: str(x.id), sipUsername: str(x.sip_username || ''), expiresAt: str(x.expires_at || '') }; },
  async credentialToken(c, id) { const t = await tn(c, 'post', `/telephony_credentials/${encodeURIComponent(id)}/token`, { text: true }); const s = typeof t === 'string' ? t.trim() : str(t?.data || t?.token || ''); if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(s)) throw new PhoneApiError('telnyx', 502, null, 'Telnyx returned no login token'); return s; },
  async deleteTelephonyCredential(c, id) { await tn(c, 'delete', `/telephony_credentials/${encodeURIComponent(id)}`); return { deleted: true }; },
};

/** A Twilio trunk's termination domain from a name: letters, digits and '-' then ".pstn.twilio.com" (Twilio's trunking API). */
export function twilioTrunkDomain(raw, seed = '') {
  const s = str(raw).trim().toLowerCase();
  if (s) { const d = s.endsWith('.pstn.twilio.com') ? s : `${s}.pstn.twilio.com`; return /^[a-z0-9-]{1,63}(\.[a-z0-9-]+)*\.pstn\.twilio\.com$/.test(d) ? d : ''; }
  return `${(str(seed).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'hermoso')}-${crypto.randomBytes(3).toString('hex')}.pstn.twilio.com`;
}
/** The rules each provider states for a SIP password: Twilio ≥12 with a digit and mixed case; Telnyx 8–128. */
export function sipPasswordProblem(provider, pw) {
  const p = str(pw);
  if (provider === 'twilio') return p.length >= 12 && /\d/.test(p) && /[a-z]/.test(p) && /[A-Z]/.test(p) ? '' : 'Twilio needs a SIP password of at least 12 characters with a digit, a lowercase and an uppercase letter.';
  return p.length >= 8 && p.length <= 128 ? '' : 'Telnyx needs a SIP password of 8 to 128 characters.';
}
export function sipUsernameProblem(provider, u) {
  const s = str(u);
  if (provider === 'twilio') return s && s.length <= 32 && !/\s/.test(s) ? '' : 'Twilio takes a SIP username of up to 32 characters, no spaces.';
  return /^[A-Za-z0-9]{4,32}$/.test(s) ? '' : 'Telnyx takes a SIP username of 4 to 32 letters and digits (no spaces or symbols).';
}
export const strongSipPassword = () => { const b = crypto.randomBytes(18).toString('base64url').replace(/[-_]/g, 'x'); return `Hm${b.slice(0, 18)}7a`; };
export const sipUsername = () => `hm${crypto.randomBytes(6).toString('hex')}`;
export function normSipUri(raw) {
  const s = str(raw).trim();
  if (!s) return '';
  const u = /^sips?:/i.test(s) ? s : `sip:${s}`;
  return /^sips?:[A-Za-z0-9._~%!$&'()*+,;=:@-]{3,250}$/.test(u) ? u : '';
}
export function normIp(raw) {
  const s = str(raw).trim();
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(s);
  if (!m || m.slice(1, 5).some((x) => Number(x) > 255) || (m[5] && Number(m[5]) > 32)) return '';
  return s;
}
