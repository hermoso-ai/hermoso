
import { hooks } from '@hermoso/core';
import { httpFromFetch } from './http.js';
import { PHONE_API, PhoneApiError } from './providers.js';
import { twilioOps, telnyxOps } from './ops.js';
import { twilioSip, telnyxSip, softphoneIdentity, softphoneOutboundTwiml } from './softphone.js';
import { runA2pBundles } from './a2p.js';
import { VOICE_API } from './voice-agents.js';
import * as R from './rules.js';
import { memoryPhoneStore } from './store.js';
import { parseWebhookParams, webhookProof, twilioMessagingEvent, voiceEvent, telnyxWebhookEvent } from './webhooks.js';
import { rcsSendForm, rcsSendersFrom, pickRcsService, deliveredChannel, richChannelErrorText, richAccountKey, WA_SANDBOX_ACCOUNT, WA_SANDBOX_NUMBER, splitChannel } from './rcs.js';

const str = (v) => String(v ?? '');
const TWIML_EMPTY = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
const sleep = (ms) => (ms > 0 ? new Promise((ok) => setTimeout(ok, ms)) : Promise.resolve());

/** An error said in the account holder's words. `kind` is 'not_connected' (credentials refused), 'input' or 'provider'. */
export class PhoneError extends Error {
  constructor(message, { status = 400, code = null, kind = 'input', provider = '', extra = {} } = {}) {
    super(message); this.name = 'PhoneError'; this.status = status; this.code = code; this.kind = kind; this.provider = provider; Object.assign(this, extra);
  }
}
const bad = (message, status = 400, extra = {}) => new PhoneError(message, { status, kind: 'input', extra });

/**
 * A carrier refusal in plain words. A 401 is the connection itself (credentials no longer accepted); a state of ours
 * (`own`, no call made) is never worded as the carrier refusing; secrets never reach the message.
 */
export function phoneError(e, { secrets = [], subject = 'That' } = {}) {
  if (!e || !e._phoneApi) return e;
  const p = e.provider;
  const L = R.PHONE_LABEL[p] || 'The provider';
  if (R.credentialRefused(e.status)) return new PhoneError(`${L} no longer accepts these credentials. Check the ${p === 'twilio' ? 'Account SID and Auth Token (or API key)' : 'API key'}.`, { status: 401, kind: 'not_connected', provider: p });
  if (e.own) return new PhoneError(R.phoneScrub(str(e.message), secrets), { status: 409, kind: 'input', provider: p });
  const msg = R.phoneScrub(R.providerErrorText(p, { code: e.code, message: e.message, status: e.status }, subject || 'That'), secrets);
  return new PhoneError(msg, { status: e.status === 429 ? 429 : e.status >= 500 ? 502 : e.status === 404 ? 404 : 400, code: e.code ?? null, kind: 'provider', provider: p });
}

/**
 * @typedef {object} PhoneClientConfig
 * @property {'twilio'|'telnyx'} [provider]   inferred from the credentials when left out
 * @property {string} [accountSid]            Twilio Account SID (AC…)
 * @property {string} [authToken]             Twilio Auth Token (also verifies X-Twilio-Signature)
 * @property {string} [apiKeySid]             Twilio API Key SID (SK…), with apiKeySecret, instead of the Auth Token
 * @property {string} [apiKeySecret]
 * @property {string} [apiKey]                Telnyx API key
 * @property {string} [publicKey]             Telnyx webhook public key (base64), verifies telnyx-signature-ed25519
 * @property {string} [texmlAccountSid]       Telnyx TeXML account id (learned from the first voice webhook when left out)
 * @property {string} [texmlAppId]            Telnyx TeXML application to place calls through
 * @property {string} [webhookBaseUrl]        public base URL of this connection's webhooks; each kind is <base>/<kind>
 * @property {object} [compliance]            initial switches (rules.js phoneCompliance); all off by default
 * @property {import('./store.js').PhoneStore} [store]
 * @property {typeof fetch} [fetch]           injectable fetch (default globalThis.fetch)
 * @property {Function} [http]                an axios-shaped request function instead of `fetch`
 * @property {object} [base]                  API base URL overrides (tests, regional endpoints)
 * @property {string|null} [account]          the account id passed to the shared hooks
 * @property {string} [softphoneSeed]         seed for the browser softphone identity
 * @property {string} [retellApiKey]          lets a number answered by a Retell agent register its calls (no SIP trunk)
 * @property {number} [readBackDelayMs]       pause between read-back attempts of unsigned webhooks (default 1500)
 */

/** @param {PhoneClientConfig} config */
export function createPhoneClient(config = {}) {
  const provider = str(config.provider || (config.apiKey && !config.accountSid ? 'telnyx' : 'twilio')).toLowerCase();
  if (!R.PHONE_PROVIDERS.includes(provider)) throw new TypeError(`provider is one of ${R.PHONE_PROVIDERS.join(', ')}`);
  const http = config.http || httpFromFetch(config.fetch || globalThis.fetch);
  let c;
  if (provider === 'twilio') {
    if (!/^AC[0-9a-fA-F]{32}$/.test(str(config.accountSid))) throw new TypeError('Twilio needs accountSid (AC followed by 32 hex characters).');
    if (!config.authToken && !(config.apiKeySid && config.apiKeySecret)) throw new TypeError('Twilio needs authToken, or apiKeySid with apiKeySecret.');
    c = { http, provider, sid: config.accountSid, user: config.apiKeySid || config.accountSid, pass: config.apiKeySid ? config.apiKeySecret : config.authToken, base: config.base };
  } else {
    if (!config.apiKey) throw new TypeError('Telnyx needs apiKey.');
    if (config.publicKey && !R.telnyxPublicKeyValid(config.publicKey)) throw new TypeError('publicKey is the base64 of the 32-byte Telnyx public key.');
    c = { http, provider, key: config.apiKey, texmlAccountSid: str(config.texmlAccountSid), base: config.base };
  }
  const secrets = [config.authToken, config.apiKeySecret, config.apiKey, config.publicKey].filter(Boolean);
  const store = config.store || memoryPhoneStore();
  const account = config.account ?? null;
  const L = R.PHONE_LABEL[provider];
  const api = PHONE_API[provider];
  const ops = provider === 'twilio' ? twilioOps : telnyxOps;
  const sip = provider === 'twilio' ? twilioSip : telnyxSip;
  const delay = config.readBackDelayMs == null ? 1500 : Number(config.readBackDelayMs) || 0;
  const base = str(config.webhookBaseUrl).replace(/\/+$/, '');
  const hookUrl = (kind) => (base ? `${base}/${kind}` : '');
  const ours = (url) => !!base && !!url && str(url).startsWith(`${base}/`);
  const audit = (event, meta = {}) => Promise.resolve(hooks.audit.record({ event, account, meta: { provider, ...meta } })).catch(() => {});
  const admit = async (event, meta = {}, ip = null) => {
    const v = await hooks.abuse.check({ event, account, ip, meta: { provider, ...meta } });
    if (v && v.allow === false) throw new PhoneError(str(v.reason || 'This was not allowed.'), { status: 403, kind: 'input', provider, extra: { blocked: true } });
  };

  async function conn() {
    if (provider === 'telnyx' && !c.texmlAccountSid) { const s = await store.getConfig('tnAccountSid'); if (s) c.texmlAccountSid = str(s); }
    return c;
  }
  const run = async (fn, subject) => { try { return await fn(await conn(), api); } catch (e) { throw phoneError(e, { secrets, subject }); } };
  const runWith = async (mod, fn, subject) => { try { return await fn(await conn(), mod); } catch (e) { throw phoneError(e, { secrets, subject }); } };
  const compliance = async () => R.phoneCompliance((await store.getConfig('compliance')) || config.compliance || {});

  async function listNumbers() {
    const list = await run((cc, a) => a.listNumbers(cc, {}));
    let profiles = null;
    if (provider === 'telnyx') { try { profiles = await run((cc, a) => a.messagingProfiles(cc)); } catch { profiles = null; } }
    const ns = await store.allNumberSettings();
    const tnProfileId = await store.getConfig('tnProfileId'), tnTexmlAppId = (await store.getConfig('tnTexmlAppId')) || config.texmlAppId;
    const rows = list.map((n) => {
      const inbox = provider === 'twilio' ? ours(n.smsUrl) : !!(n.messagingProfileId && tnProfileId && n.messagingProfileId === tnProfileId);
      const voice = provider === 'twilio' ? ours(n.voiceUrl) : !!(n.connectionId && tnTexmlAppId && str(n.connectionId) === str(tnTexmlAppId));
      const s = ns[n.phoneNumber] || {};
      const elsewhere = !voice && (provider === 'twilio' ? (n.voiceUrl ? (() => { try { return new URL(n.voiceUrl).host; } catch { return n.voiceUrl; } })() : '') : (n.connectionId ? `Telnyx connection ${n.connectionId}` : ''));
      return { ...n, provider, inbox, voiceHandledHere: voice, settings: s, handling: elsewhere ? `calls answered by ${elsewhere}` : R.describeNumberSettings(s),
        ...(profiles && n.messagingProfileId ? { messagingProfile: profiles.find((p) => p.id === n.messagingProfileId)?.name || n.messagingProfileId } : {}) };
    });
    await store.setConfig('numbers', rows.map((r) => ({ id: r.id, phoneNumber: r.phoneNumber })).slice(0, 500));
    return rows;
  }
  async function numberOf(ref) {
    const want = str(ref).trim();
    if (!want) throw bad('Which number? Pass number: the phone number (+14155550123) or its id.');
    const e = R.normE164(want);
    const hit = (await listNumbers()).find((n) => n.id === want || (e && n.phoneNumber === e));
    if (!hit) throw bad(`${want} is not a number on this ${L} account.`, 404);
    return hit;
  }
  async function pickFrom(from) {
    const want = R.normE164(from);
    if (want) return want;
    let list = (await store.getConfig('numbers')) || [];
    if (!list.length) { try { list = (await listNumbers()).map((n) => ({ phoneNumber: n.phoneNumber })); } catch { list = []; } }
    if (list.length === 1) return list[0].phoneNumber;
    throw bad(list.length ? `Which number does it send from? Pass from: one of ${list.slice(0, 8).map((n) => n.phoneNumber).join(', ')}.` : `This ${L} account has no number to send from. searchNumbers finds one to buy.`);
  }
  async function searchNumbers(q = {}) {
    const type = ['local', 'toll_free', 'mobile'].includes(str(q.type || 'local')) ? str(q.type || 'local') : 'local';
    const country = str(q.country || 'US').toUpperCase().slice(0, 2);
    const flag = (v) => (v === undefined || v === '' ? undefined : v === true || v === 'true');
    const rows = await run((cc, a) => a.searchNumbers(cc, { country, type, areaCode: q.areaCode ? str(q.areaCode).replace(/\D/g, '').slice(0, 5) : undefined, contains: q.contains ? str(q.contains).slice(0, 16) : undefined,
      sms: flag(q.sms), mms: flag(q.mms), voice: flag(q.voice), region: q.region ? str(q.region).slice(0, 40) : undefined, postalCode: q.postalCode ? str(q.postalCode).slice(0, 12) : undefined,
      locality: q.locality ? str(q.locality).slice(0, 60) : undefined, limit: q.limit }));
    const full = rows.filter((n) => /^\+\d{8,15}$/.test(str(n.phoneNumber))), hidden = rows.length - full.length;
    const kind = type.replace('_', '-');
    const hiddenNote = hidden ? `${L} hid the digits of ${hidden} ${kind} number${hidden === 1 ? '' : 's'} in ${country}, so ${hidden === 1 ? 'it cannot' : 'they cannot'} be bought.${provider === 'telnyx' ? ' Telnyx shows full numbers only for US local numbers until the account is upgraded from Pretrial.' : ''}` : '';
    return { provider, country, type, count: full.length, numbers: full, ...(hidden ? { hidden } : {}),
      note: full.length ? `${full.length} ${kind} number${full.length === 1 ? '' : 's'} available in ${country} on ${L}.${hiddenNote ? ` ${hiddenNote}` : ''}` : hiddenNote || `${L} has no ${kind} numbers matching that in ${country}. Try another area code or fewer filters.` };
  }
  /** The Telnyx messaging profile that points at this connection's sms webhook, made once. */
  async function ensureTelnyxProfile() {
    const have = await store.getConfig('tnProfileId'); if (have) return have;
    const url = hookUrl('sms'); if (!url) throw bad('Set webhookBaseUrl first: the Telnyx messaging profile points at <webhookBaseUrl>/sms.');
    const existing = (await run((cc, a) => a.messagingProfiles(cc))).find((p) => p.webhookUrl === url);
    const id = existing ? existing.id : (await run((cc, a) => a.createMessagingProfile(cc, { name: 'Hermoso', webhookUrl: url }))).id;
    await store.setConfig('tnProfileId', id);
    return id;
  }
  /** The Telnyx TeXML application whose voice URL is this connection's voice webhook, made once. */
  async function ensureTexmlApp() {
    const have = (await store.getConfig('tnTexmlAppId')) || config.texmlAppId; if (have) return have;
    const url = hookUrl('voice'); if (!url) throw bad('Set webhookBaseUrl (or texmlAppId) first: the TeXML application points at <webhookBaseUrl>/voice.');
    const existing = (await run((cc, a) => a.texmlApps(cc))).find((x) => x.voiceUrl === url);
    const id = existing ? existing.id : (await run((cc, a) => a.createTexmlApp(cc, { name: 'Hermoso voice', voiceUrl: url, statusUrl: hookUrl('dial') }))).id;
    await store.setConfig('tnTexmlAppId', id);
    return id;
  }
  async function buyNumber(b = {}) {
    const phoneNumber = R.normE164(b.phoneNumber || b.number);
    if (!phoneNumber) throw bad('Pass phoneNumber: one of the numbers searchNumbers returned, e.g. +14155550123.');
    const inbox = b.connectInbox !== false && !!base;
    if (b.confirm !== true) return { dryRun: true, provider, phoneNumber, connectInbox: inbox, note: `Nothing was bought. With confirm:true ${phoneNumber} is bought on this ${L} account, which ${L} bills monthly at its own price${inbox ? ', and its texts and calls are pointed at this connection\'s webhooks' : ''}.` };
    await admit('phone.number.buy', { phoneNumber }, b.ip);
    let r;
    if (provider === 'twilio') r = await run((cc, a) => a.buyNumber(cc, { phoneNumber, name: b.name ? str(b.name).slice(0, 64) : undefined, addressSid: b.addressSid, bundleSid: b.bundleSid, ...(inbox ? { smsUrl: hookUrl('sms'), voiceUrl: hookUrl('voice'), statusUrl: hookUrl('status') } : {}) }), phoneNumber);
    else {
      const profile = inbox ? await ensureTelnyxProfile() : undefined, app = inbox ? await ensureTexmlApp() : undefined;
      r = await run((cc, a) => a.buyNumber(cc, { phoneNumber, messagingProfileId: profile, connectionId: app }), phoneNumber);
    }
    let named = '';
    if (provider === 'telnyx') {
      try {
        const listed = (await listNumbers()).find((n) => n.phoneNumber === phoneNumber);
        if (listed) {
          r = { ...r, number: { ...(r.number || {}), id: listed.id, status: listed.status || r.number?.status } };
          if (b.name) { try { await run((cc, a) => a.updateNumber(cc, listed.id, { name: str(b.name).slice(0, 64) }), phoneNumber); r.number.name = str(b.name).slice(0, 64); } catch (e) { named = ` The name was not saved (${str(e?.message).slice(0, 120)}).`; } }
        } else if (b.name) named = ' The name can be set once the number lists (configureNumber with name).';
      } catch {  }
    }
    await audit('phone.number.bought', { phoneNumber, id: r.number?.id || r.orderId || '' });
    return { ok: true, provider, ...r, connectInbox: inbox, note: `${L} ${r.pending ? `accepted the order for ${phoneNumber} (order ${r.orderId}, still pending)` : `bought ${phoneNumber} (${r.number?.id || ''})`}.${named}` };
  }
  async function configureNumber(b = {}) {
    const n = await numberOf(b.number || b.phoneNumber);
    const prev = await store.getNumberSettings(n.phoneNumber);
    const s = R.normNumberSettings(b, prev, provider);
    if (!s.ok) throw bad(s.error);
    const answeredElsewhere = provider === 'twilio' ? (n.voiceUrl && !ours(n.voiceUrl)) : (n.connectionId && !n.voiceHandledHere);
    const voiceAsked = ['record', 'missedCallText'].some((k) => b[k] !== undefined) || (b.forwardTo !== undefined && str(b.forwardTo).trim() !== '') || b.connectVoice === true || (b.tracking !== undefined && !answeredElsewhere);
    const changed = [];
    const replace = b.replaceExisting === true;
    if (provider === 'twilio') {
      const patch = {};
      if (b.connectInbox === true && !n.inbox) { if (!base) throw bad('Set webhookBaseUrl first.'); if (n.smsUrl && !replace) throw bad(`${n.phoneNumber}'s incoming texts already go to ${n.smsUrl}. Pass replaceExisting:true to send them here instead (that address stops receiving them).`, 409); patch.smsUrl = hookUrl('sms'); changed.push('texts come to this connection'); }
      if (b.connectInbox === false && n.inbox) { patch.smsUrl = ''; changed.push('texts no longer come to this connection'); }
      if (voiceAsked && !n.voiceHandledHere && base) { if (n.voiceUrl && !replace) throw bad(`${n.phoneNumber}'s calls already go to ${n.voiceUrl}. Pass replaceExisting:true to handle them here instead.`, 409); patch.voiceUrl = hookUrl('voice'); }
      if (b.name !== undefined) patch.name = str(b.name).slice(0, 64);
      if (Object.keys(patch).length) await run((cc, a) => a.updateNumber(cc, n.id, patch), n.phoneNumber);
    } else {
      if (b.connectInbox === true && !n.inbox) {
        if (n.messagingProfileId && !replace) throw bad(`${n.phoneNumber} is on the Telnyx messaging profile "${n.messagingProfile || n.messagingProfileId}". Pass replaceExisting:true to move it to this connection's profile (its 10DLC campaign assignment stays with the number).`, 409);
        const pid = await ensureTelnyxProfile(); await run((cc, a) => a.setNumberMessagingProfile(cc, n.id, pid), n.phoneNumber); changed.push('texts come to this connection');
      }
      if (b.connectInbox === false && n.inbox) { await run((cc, a) => a.setNumberMessagingProfile(cc, n.id, ''), n.phoneNumber); changed.push('texts no longer come to this connection'); }
      if (voiceAsked && !n.voiceHandledHere && (base || config.texmlAppId)) {
        if (n.connectionId && !replace) throw bad(`${n.phoneNumber}'s calls already go to Telnyx connection ${n.connectionId}. Pass replaceExisting:true to handle them here instead.`, 409);
        const app = await ensureTexmlApp(); await run((cc, a) => a.updateNumber(cc, n.id, { connectionId: app }), n.phoneNumber);
      }
      if (b.name !== undefined) await run((cc, a) => a.updateNumber(cc, n.id, { name: str(b.name).slice(0, 64) }), n.phoneNumber);
    }
    if (voiceAsked || JSON.stringify(s.settings) !== JSON.stringify(prev || {})) { await store.setNumberSettings(n.phoneNumber, s.settings); changed.push(R.describeNumberSettings(s.settings)); }
    await audit('phone.number.configured', { phoneNumber: n.phoneNumber, settings: s.settings });
    return { ok: true, provider, number: n.phoneNumber, settings: s.settings, note: `${n.phoneNumber}: ${changed.filter(Boolean).join('; ') || 'nothing to change'}.` };
  }
  async function releaseNumber(b = {}) {
    const n = await numberOf(b.number || b.phoneNumber);
    if (b.confirm !== true) return { dryRun: true, provider, number: n, note: `Nothing was released. With confirm:true ${n.phoneNumber} goes back to ${L}: it stops receiving texts and calls, ${L} stops billing it, and it usually cannot be got back.` };
    await run((cc, a) => a.releaseNumber(cc, n.id), n.phoneNumber);
    await store.setNumberSettings(n.phoneNumber, null);
    await store.setConfig('numbers', ((await store.getConfig('numbers')) || []).filter((x) => x.id !== n.id));
    await audit('phone.number.released', { phoneNumber: n.phoneNumber });
    return { ok: true, released: true, provider, phoneNumber: n.phoneNumber, note: `${n.phoneNumber} was released back to ${L}.` };
  }

  async function lastInboundAt(oursN, theirs) {
    const rows = await store.listMessages({ acct: R.e164Digits(oursN), peer: R.e164Digits(theirs), limit: 3000 });
    return rows.filter((m) => m && m.dir === 'in').reduce((t, m) => Math.max(t, Number(m.at) || 0), 0);
  }
  async function rcsRichFor(b = {}) {
    if (provider !== 'twilio') throw bad('RCS here goes through a Twilio account.');
    const services = await run((cc, a) => a.listChannelSenders(cc), 'The Messaging Services');
    const senders = rcsSendersFrom(services);
    const pick = pickRcsService({ explicit: b.messagingServiceSid, saved: (await store.getConfig('twRcsServiceSid')) || '', senders });
    if (pick.problem) throw bad(`${pick.problem} Nothing was sent.`, 409);
    const sender = senders.find((x) => x.messagingServiceSid === pick.serviceSid);
    return { serviceSid: pick.serviceSid, senderId: sender?.senderId || '', fallback: !(b.fallback === false || b.fallback === 'false'), contentSid: str(b.contentSid).trim(), contentVariables: b.contentVariables ?? null };
  }
  /**
   * Send a text (or MMS, RCS, WhatsApp Sandbox message) to one or more numbers. The connection's compliance switches
   * apply per recipient (rules.js sendVerdict); a skipped or refused recipient is reported, never thrown.
   * @param {{to: string|string[], from?: string, text?: string, mediaUrls?: string[], sendAt?: string, recipientTimezone?: string,
   *          channel?: 'sms'|'rcs'|'whatsapp_sandbox', messagingServiceSid?: string, fallback?: boolean, contentSid?: string,
   *          contentVariables?: object, via?: string, ip?: string}} b
   */
  async function sendSms(b = {}) {
    const ch = str(b.channel || 'sms').toLowerCase();
    if (!['sms', 'rcs', 'whatsapp_sandbox'].includes(ch)) throw bad('channel is "sms", "rcs" or "whatsapp_sandbox".');
    const body = str(b.text ?? b.body ?? '');
    const mediaUrls = (Array.isArray(b.mediaUrls) ? b.mediaUrls : b.mediaUrls ? [b.mediaUrls] : []).map((x) => str(x).trim()).filter(Boolean);
    if (mediaUrls.length > R.MMS_MEDIA_MAX) throw bad(`An MMS carries at most ${R.MMS_MEDIA_MAX} attachments; this names ${mediaUrls.length}.`);
    const notPublic = mediaUrls.find((u) => !/^https:\/\//i.test(u)); if (notPublic) throw bad(`"${notPublic.slice(0, 80)}" is not a public https link; the carrier fetches each attachment itself. Nothing was sent.`);
    if (ch !== 'sms' && provider !== 'twilio') throw bad(`${ch === 'rcs' ? 'RCS' : 'The WhatsApp Sandbox'} goes through a Twilio account, and this connection is ${L}. Nothing was sent.`);
    const rich = ch === 'rcs' ? await rcsRichFor(b) : null;
    if (!body.trim() && !mediaUrls.length && !(ch === 'rcs' && rich?.contentSid)) throw bad('Write the text (or attach media) first. Nothing was sent.');
    if (body.length > R.SMS_TEXT_MAX) throw bad(`The text is ${body.length} characters; one message carries at most ${R.SMS_TEXT_MAX}. Nothing was sent.`);
    if (ch !== 'sms' && b.sendAt) throw bad(`${ch === 'rcs' ? 'An RCS' : 'A WhatsApp Sandbox'} message is sent now; scheduling is for texts. Nothing was sent.`);
    const recips = (Array.isArray(b.to) ? b.to : str(b.to).split(',')).map((x) => str(x).trim()).filter(Boolean);
    if (!recips.length) throw bad('Who is it to? Pass to: a phone number, or a list of them. Nothing was sent.');
    if (recips.length > 100) throw bad(`One call sends to at most 100 numbers; this names ${recips.length}. Nothing was sent.`);
    const fromN = ch === 'sms' ? await pickFrom(b.from) : ch === 'rcs' ? `rcs:${rich?.senderId || rich?.serviceSid || ''}` : `whatsapp:${WA_SANDBOX_NUMBER}`;
    let sendAtIso = '';
    if (b.sendAt) { const t = Date.parse(str(b.sendAt)); if (!Number.isFinite(t)) throw bad(`sendAt "${str(b.sendAt).slice(0, 40)}" is not a date. Nothing was sent.`); if (t > Date.now() + 60_000) sendAtIso = new Date(t).toISOString(); }
    const msid = str(b.messagingServiceSid || (await store.getConfig('twMessagingServiceSid')) || '');
    if (sendAtIso && provider === 'twilio' && !msid) throw bad('Twilio schedules a message only through a Messaging Service: pass messagingServiceSid (MG…). Nothing was sent.');
    const seg = R.smsSegments(body);
    await admit('phone.sms.send', { from: fromN, to: recips, channel: ch, segments: mediaUrls.length ? 1 : seg.segments, media: mediaUrls.length }, b.ip);
    const consent = await store.getConsentMap().catch(() => ({}));
    const settings = await compliance();
    const results = [];
    for (const raw of recips) {
      const last = await lastInboundAt(fromN, raw).catch(() => 0);
      const v = R.sendVerdict({ to: raw, consentMap: consent, settings, lastInboundAt: last, recipientTimezone: b.recipientTimezone, sendAt: sendAtIso ? Date.parse(sendAtIso) : 0 });
      if (!v.ok) { results.push({ to: v.phone || raw, sent: false, reason: v.reason, note: v.note, ...(v.nextAllowedAt ? { nextAllowedAt: v.nextAllowedAt } : {}) }); continue; }
      try {
        let args = { from: fromN, to: v.phone, text: body, mediaUrls, statusUrl: hookUrl('status') || undefined, sendAt: sendAtIso || undefined, messagingServiceSid: sendAtIso ? msid : undefined };
        if (ch === 'rcs') {
          const f = rcsSendForm({ to: v.phone, serviceSid: rich.serviceSid, fallback: rich.fallback !== false, contentSid: rich.contentSid, contentVariables: rich.contentVariables });
          if (f.problem) throw bad(`${f.problem} Nothing was sent.`, 400, { rcsForm: true });
          const { To, MessagingServiceSid, ...extra } = f.form;
          args = { ...args, to: To, messagingServiceSid: MessagingServiceSid, extra, sendAt: undefined };
        }
        if (ch === 'whatsapp_sandbox') args = { ...args, from: `whatsapp:${WA_SANDBOX_NUMBER}`, to: `whatsapp:${v.phone}`, messagingServiceSid: undefined, sendAt: undefined };
        await conn();
        const m = await api.sendMessage(c, args);
        const acctKey = ch === 'rcs' ? richAccountKey('rcs', rich.senderId || '') : ch === 'whatsapp_sandbox' ? WA_SANDBOX_ACCOUNT : '';
        if (ch === 'sms' || acctKey) await store.addMessage(R.smsInboxItem({ id: m.id, dir: 'out', ours: fromN, theirs: v.phone, text: body, media: mediaUrls.map((u) => ({ url: u, contentType: 'image/*' })), at: Date.now(), status: m.status, via: b.via || 'api', acctKey, channel: ch }));
        await audit('phone.sms.sent', { from: fromN, to: v.phone, id: m.id, channel: ch });
        results.push({ to: v.phone, sent: true, id: m.id, status: m.status, ...(ch === 'sms' ? { segments: m.segments ?? seg.segments } : { channel: ch === 'rcs' ? deliveredChannel(m) : 'whatsapp' }), ...(v.notes?.length ? { notes: v.notes } : {}) });
      } catch (e) {
        if (e?.rcsForm) throw e;
        if (e?._phoneApi && R.credentialRefused(e.status)) throw phoneError(e, { secrets });
        const pe = e?._phoneApi ? phoneError(e, { secrets, subject: v.phone }) : e;
        results.push({ to: v.phone, sent: false, reason: 'provider', note: (ch !== 'sms' && richChannelErrorText(e?.code)) || str(pe?.message || 'not sent').slice(0, 300) });
      }
    }
    const sent = results.filter((r) => r.sent).length;
    return { ok: sent > 0, provider, from: fromN, sent, notSent: results.length - sent, results, ...(sendAtIso ? { sendAt: sendAtIso } : {}), encoding: seg.encoding, segmentsPerMessage: seg.segments, ...(ch !== 'sms' ? { channel: ch } : {}) };
  }

  async function recordConsent(input = {}) {
    const r = R.normConsent(input);
    if (!r.ok) throw bad(r.error);
    await store.updateConsentMap((m) => R.withConsent(m, r.phone, r.record));
    await audit('phone.consent.recorded', { phone: r.phone, source: r.record.source });
    return { ok: true, phone: r.phone, consent: r.record };
  }
  async function removeConsent(phone) {
    const p = R.normE164(phone); if (!p) throw bad(`"${str(phone).slice(0, 40)}" is not a phone number.`);
    await store.updateConsentMap((m) => R.withoutConsent(m, p));
    await audit('phone.consent.removed', { phone: p });
    return { ok: true, phone: p };
  }
  /** Put a number on (optedOut:true) or take it off the opt-out list by hand. */
  async function setOptOut(phone, optedOut = true) {
    const p = R.normE164(phone); if (!p) throw bad(`"${str(phone).slice(0, 40)}" is not a phone number.`);
    await store.updateConsentMap((m) => R.applyOptEvent(m, p, optedOut ? 'stop' : 'start', { via: 'manual' }));
    await audit(optedOut ? 'phone.optout.added' : 'phone.optout.removed', { phone: p, via: 'manual' });
    return { ok: true, phone: p, optedOut: !!optedOut };
  }
  async function listConsent({ optedOutOnly = false } = {}) { return R.consentRows(await store.getConsentMap(), { optedOutOnly }); }
  async function getCompliance() { return compliance(); }
  async function setCompliance(patch = {}) {
    const cur = await compliance();
    const r = R.compliancePatch(patch, cur);
    if (!r.ok) throw bad(r.error);
    const next = R.phoneCompliance({ ...cur, ...r.patch });
    await store.setConfig('compliance', next);
    await audit('phone.compliance.changed', { compliance: next });
    return next;
  }

  /**
   * Place a call. Either `bridgeTo` (your own phone rings first; when it is answered `to` is dialled from `from`) or
   * `agent` (a voice agent's sip: address, or on Twilio a wss:// media stream, places the call to `to`).
   */
  async function placeCall(b = {}) {
    const to = R.normE164(b.to); if (!to) throw bad('Pass to: the number to call, e.g. +14155550123.');
    const from = await pickFrom(b.from);
    const agent = b.agent ? R.normCallTarget(b.agent, provider) : null;
    if (agent && !agent.ok) throw bad(agent.error);
    if (agent?.target?.kind === 'phone') throw bad('agent is a SIP address or (Twilio) a wss:// stream. To connect your own phone, pass bridgeTo instead.');
    const fwd = (await store.getNumberSettings(from))?.forwardTo;
    const bridgeTo = agent?.target ? '' : (R.normE164(b.bridgeTo) || (fwd?.kind === 'phone' ? fwd.to : ''));
    if (!agent?.target && !bridgeTo) throw bad(`Which phone rings first? Pass bridgeTo (your own phone): it rings, and when it is answered ${to} is dialled from ${from}. Or pass agent (a voice agent's SIP address).`);
    await admit('phone.call.place', { from, to, ...(bridgeTo ? { bridgeTo } : {}), agent: !!agent?.target }, b.ip);
    const timeLimit = Number(b.timeLimit) > 0 ? Number(b.timeLimit) : 0;
    const twiml = agent?.target ? R.inboundCallTwiml({ target: agent.target, record: b.record === true, timeLimit }) : R.bridgeTwiml({ to, callerId: from, record: b.record === true, timeLimit });
    const callTo = agent?.target ? to : bridgeTo;
    const appId = provider === 'telnyx' ? await ensureTexmlApp() : undefined;
    const r = await run((cc, a) => a.createCall(cc, { to: callTo, from, twiml, statusUrl: hookUrl('dial') || undefined, timeout: 30, applicationId: appId, ...(timeLimit ? { timeLimit } : {}) }), callTo);
    await store.addCall({ id: r.id || `out:${Date.now()}`, provider, dir: 'out', from, to, status: r.status, at: Date.now(), ...(bridgeTo ? { bridgeTo } : {}), ...(agent?.target ? { agent: agent.target.uri || agent.target.url } : {}) }).catch(() => {});
    await audit('phone.call.placed', { from, to, id: r.id, agent: !!agent?.target });
    return { ok: true, provider, call: r, note: agent?.target ? `${L} is calling ${to} from ${from} and connecting the voice agent.` : `${L} is ringing ${bridgeTo}; when it is answered, ${to} is dialled from ${from}.` };
  }
  /** The carrier's call list joined with the call log kept here (tracking, missed, texted back, recording). */
  async function listCalls(q = {}) {
    const limit = Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200);
    const log = await store.listCalls();
    const byId = new Map(log.map((x) => [x.id, x]));
    let rows = null, note = '';
    try { rows = await run((cc, a) => a.listCalls(cc, { to: q.number ? R.normE164(q.number) : undefined, from: q.from ? R.normE164(q.from) : undefined, status: q.status, after: q.since, limit })); }
    catch (e) { if (e?.kind === 'not_connected') throw e; note = `${str(e?.message).slice(0, 200)} Showing the calls logged here.`; }
    if (rows) rows = rows.map((x) => { const k = byId.get(x.id); return { ...x, ...(k ? { tracking: k.tracking || null, missed: !!k.missed, textedBack: !!k.textedBack, recordingId: k.recordingId || null, forwardedTo: k.forwardedTo || null } : {}) }; });
    else rows = log.filter((x) => !q.number || x.to === R.normE164(q.number)).slice(-limit).reverse().map(({ at, ...x }) => ({ ...x, startedAt: Number(at) ? new Date(Number(at)).toISOString() : null }));
    return { provider, count: rows.length, calls: rows, ...(note ? { note } : {}) };
  }
  async function callRecordings(callId) { const id = str(callId).trim(); if (!id) throw bad('Pass callId.'); return run((cc, a) => a.callRecordings(cc, id), 'That call'); }
  async function recordingMedia(rec) { return run((cc, a) => a.recordingMedia(cc, rec), 'That recording'); }
  async function callTrackingReport({ days = 30, since } = {}) {
    const d = Math.min(Math.max(parseInt(days, 10) || 30, 1), 365);
    const t = since ? Date.parse(since) : Date.now() - d * 86400_000;
    return R.callTrackingReport(await store.listCalls(), { since: Number.isFinite(t) ? t : Date.now() - d * 86400_000 });
  }

  async function registrations() { return run((cc, a) => a.registrations(cc), 'The registrations'); }
  /** Read back each registration id before anything is filed; say which is wrong. */
  async function checkRegistrationRefs(refs = []) {
    const rows = await Promise.all(refs.map((r) => ({ ...r, id: str(r.id).trim() })).filter((r) => r.id).map(async (r) => {
      const problem = R.refFormatProblem(provider, r.kind, r.id);
      if (problem) return { ...r, state: 'malformed', reason: problem };
      try { return { ...r, ...R.classifyRefRead(provider, { record: await api.readRegistrationRef(await conn(), r.kind, r.id) }, { accountSid: c.sid || '' }) }; }
      catch (e) {
        if (e?._phoneApi && R.credentialRefused(e.status)) throw phoneError(e, { secrets });
        const v = R.classifyRefRead(provider, { error: e });
        return { ...r, ...v, ...(v.reason ? { reason: R.phoneScrub(v.reason, secrets) } : {}) };
      }
    }));
    return R.registrationRefsReport(provider, rows);
  }
  /** Twilio only: build the two Trust Hub bundles from the business details (a2p.js). Dry run unless confirm. */
  async function createBrandBundles(input = {}, { confirm = false } = {}) {
    if (provider !== 'twilio') throw bad('Telnyx files a 10DLC brand straight from the business details (registerBrand); there are no bundles to build.');
    try {
      const r = await runA2pBundles(api, await conn(), input, { confirm });
      if (confirm && r.ok && !r.reused) await audit('phone.a2p.bundles_submitted', { customerProfile: r.customerProfileBundleSid, a2pProfile: r.a2pProfileBundleSid });
      return r;
    } catch (e) { throw phoneError(e, { secrets, subject: 'The registration' }); }
  }
  /** File a 10DLC brand (the carrier bills its registration fee). Dry run unless confirm. */
  async function registerBrand(b = {}) {
    const need = provider === 'twilio' ? ['customerProfileBundleSid', 'a2pProfileBundleSid'] : ['entityType', 'displayName', 'email', 'vertical'];
    const miss = need.filter((k) => !str(b[k]).trim());
    if (miss.length) throw bad(provider === 'twilio' ? `Twilio files a 10DLC brand from two Trust Hub bundles: ${miss.join(' and ')} (BU…). createBrandBundles builds both from the business details. Nothing was filed.` : `Telnyx needs ${miss.join(', ')} to file a 10DLC brand. Nothing was filed.`);
    const refs = await checkRegistrationRefs(provider === 'twilio' ? [{ field: 'customerProfileBundleSid', kind: 'customerProfile', id: b.customerProfileBundleSid }, { field: 'a2pProfileBundleSid', kind: 'trustProduct', id: b.a2pProfileBundleSid }] : []);
    if (!refs.ok) throw bad(`${refs.text} Nothing was filed.`, 400, { refs: refs.rows });
    if (b.confirm !== true) return { dryRun: true, provider, checked: refs.rows, note: `${refs.text ? `${refs.text} ` : ''}Nothing was filed. With confirm:true the brand is filed with ${L}, which bills the registration fee to this account.` };
    const r = await run((cc, a) => a.createBrand(cc, b), 'The brand');
    await audit('phone.10dlc.brand_filed', { id: r.id });
    return { ok: true, provider, brand: r, note: `${L} took the 10DLC brand (${r.id}), status ${r.status || 'pending'}.` };
  }
  /** File a 10DLC campaign (vetting and monthly fees billed by the carrier). Dry run unless confirm. */
  async function registerCampaign(b = {}) {
    const samples = (Array.isArray(b.samples) ? b.samples : []).map((x) => str(x).trim()).filter(Boolean);
    const brandId = str(b.brandId).trim();
    const miss = [...(brandId ? [] : ['brandId']), ...['description', 'useCase'].filter((k) => !str(b[k]).trim())];
    if (provider === 'twilio') { if (!str(b.messagingServiceSid).trim()) miss.push('messagingServiceSid'); if (!str(b.messageFlow).trim()) miss.push('messageFlow'); if (samples.length < 2) miss.push('samples (2 to 5)'); }
    if (miss.length) throw bad(`To file a 10DLC campaign ${L} needs ${miss.join(', ')}. Nothing was filed.`);
    const refs = await checkRegistrationRefs([{ field: 'brandId', kind: 'brand', id: brandId }, ...(provider === 'twilio' ? [{ field: 'messagingServiceSid', kind: 'messagingService', id: b.messagingServiceSid }] : [])]);
    if (!refs.ok) throw bad(`${refs.text} Nothing was filed.`, 400, { refs: refs.rows });
    if (b.confirm !== true) return { dryRun: true, provider, checked: refs.rows, note: `${refs.text} Nothing was filed. With confirm:true the campaign goes to ${L} for carrier review, which bills the vetting and monthly campaign fees to this account.` };
    const r = await run((cc, a) => a.createCampaign(cc, { ...b, brandId, samples }), 'The campaign');
    await audit('phone.10dlc.campaign_filed', { id: r.id, brandId });
    return { ok: true, provider, campaign: r, note: `${L} took the campaign (${r.id}), status ${r.status || 'pending'}.` };
  }

  /** An unsigned call event is read back from the carrier, under this connection's own key, between the same numbers. */
  async function callReadsBack(callId, { from, to } = {}) {
    if (!callId) return null;
    let back = null;
    for (let i = 0; i < 2 && !back; i++) { try { back = await api.getCall(await conn(), callId); } catch { if (i === 0) await sleep(Math.min(delay, 600)); } }
    if (!back?.id) return null;
    if (from && R.normE164(back.from) && R.normE164(back.from) !== R.normE164(from)) return null;
    if (to && R.normE164(back.to) && R.normE164(back.to) !== R.normE164(to)) return null;
    return back;
  }
  async function ingestMessage(proof, msg) {
    if (!(await store.seenOnce(`msg:${msg.id}`))) return { duplicate: true };
    if (proof !== 'signed') {
      let back = null;
      try { back = await api.getMessage(await conn(), msg.id); } catch { back = null; }
      const bare = (x) => splitChannel(x).address;
      if (!back || back.direction !== 'in' || bare(back.from) !== bare(msg.rawFrom || msg.from) || bare(back.to) !== bare(msg.rawTo || msg.to)) return { ignored: 'did not read back' };
      msg = { ...msg, text: back.text || msg.text };
    }
    const item = R.smsInboxItem({ id: msg.id, dir: 'in', ours: msg.to, theirs: msg.from, text: msg.text, media: msg.media, at: Date.parse(msg.at || '') || Date.now(), acctKey: msg.acctKey || '', channel: msg.channel || '' });
    if (!item || !(await store.addMessage(item))) return { duplicate: true };
    let keyword = null;
    if ((await compliance()).optOutList) {
      const map = await store.getConsentMap().catch(() => ({}));
      keyword = R.classifyKeyword(msg.text, { optedOut: R.isOptedOut(map, msg.from) });
      if (keyword && keyword !== 'help') {
        await store.updateConsentMap((m) => R.applyOptEvent(m, msg.from, keyword, { via: 'keyword', keyword: str(msg.text).trim().slice(0, 20) }));
        await audit('phone.optout.keyword', { phone: R.normE164(msg.from), keyword });
      }
    } else keyword = R.classifyKeyword(msg.text);
    return { message: item, keyword };
  }
  async function statusFrom(proof, id, status, error) {
    if (!id || !(await store.seenOnce(`st:${id}:${status}`))) return null;
    if (proof === 'signed') { await store.updateMessage(id, { status: str(status), ...(error ? { error } : {}) }); return { id, status }; }
    try { const m = await api.getMessage(await conn(), id); if (m?.id) { await store.updateMessage(m.id, { status: str(m.status), ...(m.error ? { error: m.error } : {}) }); return { id: m.id, status: m.status }; } } catch {  }
    return null;
  }
  /** A missed call, read back from the carrier, then texted back from the number that was called. */
  async function missedTextBack({ callId, from, to }) {
    const s = await store.getNumberSettings(R.normE164(to));
    if (!s?.missedCallText || !R.normE164(from)) return false;
    let back = null;
    for (let i = 0; i < 3 && !back; i++) { try { back = await api.getCall(await conn(), callId); } catch { await sleep(delay); } }
    if (!back || R.normE164(back.from) !== R.normE164(from) || R.normE164(back.to) !== R.normE164(to)) return false;
    try { const r = await sendSms({ to: from, from: to, text: s.missedCallText, via: 'missed_call' }); return r.sent > 0; } catch { return false; }
  }
  /**
   * Handle one webhook delivery to <webhookBaseUrl>/<kind>. Returns what to answer the carrier with, and what happened.
   * `url` must be the full public URL the carrier called (Twilio signs it).
   * @param {{kind: string, url?: string, method?: string, headers?: object, rawBody?: Buffer|string, query?: object, now?: number}} d
   * @returns {Promise<{status: number, contentType: string, body: string, proof?: string, event?: object}>}
   */
  async function handleWebhook({ kind, url = '', method = 'POST', headers = {}, rawBody = '', query = {}, now } = {}) {
    const k = str(kind);
    if (!R.PHONE_HOOK_KINDS.includes(k)) return { status: 404, contentType: 'text/plain', body: 'unknown' };
    const ct = typeof headers?.get === 'function' ? str(headers.get('content-type')) : str(Object.entries(headers || {}).find(([h]) => h.toLowerCase() === 'content-type')?.[1]);
    const params = parseWebhookParams(rawBody, { contentType: ct, method, query });
    const proof = webhookProof({ provider, url, method, rawBody, headers, params, authToken: provider === 'twilio' ? config.authToken : '', publicKey: config.publicKey, ...(now ? { now } : {}) });
    if (proof === 'bad') return { status: 403, contentType: 'text/plain', body: 'invalid signature', proof };
    const f = params.form || {};
    if (k === 'sms' || k === 'status') {
      const answer = provider === 'twilio' ? { status: 200, contentType: 'text/xml', body: TWIML_EMPTY, proof } : { status: 200, contentType: 'application/json', body: '{"ok":true}', proof };
      const ev = provider === 'twilio' ? twilioMessagingEvent(f, { kind: k }) : telnyxWebhookEvent(params.json || {});
      if (ev.kind === 'received') return { ...answer, event: { kind: 'message', ...(await ingestMessage(proof, ev)) } };
      if (ev.kind === 'status') return { ...answer, event: { kind: 'status', ...(await statusFrom(proof, ev.id, ev.status, ev.error) || { id: ev.id, ignored: true }) } };
      return { ...answer, event: { kind: 'other', type: ev.type || '' } };
    }
    if (k === 'softphone') {
      if (provider !== 'twilio') return { status: 404, contentType: 'text/plain', body: 'unknown' };
      const identity = softphoneIdentity(config.softphoneSeed || 'phone');
      const fromClient = str(f.From || f.Caller);
      const hang = { status: 200, contentType: 'text/xml', body: R.HANGUP_TWIML, proof };
      if (fromClient !== `client:${identity}`) return hang;
      if (proof !== 'signed') { try { const back = await api.getCall(await conn(), str(f.CallSid)); if (!back?.id || back.from !== fromClient) return hang; } catch { return hang; } }
      const to = R.normE164(f.To); if (!to) return hang;
      const mine = ((await store.getConfig('numbers')) || []).map((n) => n.phoneNumber);
      const callerId = mine.includes(R.normE164(f.callerId)) ? R.normE164(f.callerId) : mine[0] || '';
      if (!callerId) return hang;
      await store.addCall({ id: str(f.CallSid || `soft:${Date.now()}`), provider, dir: 'out', from: callerId, to, status: 'ringing', via: 'softphone', at: Date.now() }).catch(() => {});
      return { status: 200, contentType: 'text/xml', body: softphoneOutboundTwiml({ to, callerId, record: f.record === 'true', actionUrl: hookUrl('dial') }), proof, event: { kind: 'softphone_call', to, from: callerId } };
    }
    const v = voiceEvent(f);
    const from = R.normE164(v.from), to = R.normE164(v.to);
    if (provider === 'telnyx' && v.accountSid && !c.texmlAccountSid && v.callId) {
      try { await api.getCall({ ...c, texmlAccountSid: v.accountSid }, v.callId); c.texmlAccountSid = v.accountSid; await store.setConfig('tnAccountSid', v.accountSid); } catch {  }
    }
    if (k === 'voice') {
      if (proof !== 'signed' && !(await callReadsBack(v.callId, { from, to }))) return { status: 200, contentType: 'text/xml', body: R.HANGUP_TWIML, proof, event: { kind: 'call', ignored: 'did not read back' } };
      const s = (await store.getNumberSettings(to)) || {};
      let target = s.forwardTo || null, aiCallId = '';
      if (target?.kind === 'client') target = { ...target, identity: softphoneIdentity(config.softphoneSeed || 'phone') };
      if (!target && s.voiceAgent?.vendor === 'retell' && s.voiceAgent.agentId && config.retellApiKey) {
        try { const reg = await VOICE_API.retell.registerCall({ http, provider: 'retell', key: config.retellApiKey }, { agentId: s.voiceAgent.agentId, from, to, direction: 'inbound' }); target = { kind: 'sip', uri: reg.sipUri }; aiCallId = reg.callId; } catch {  }
      }
      const xmlOut = R.inboundCallTwiml({ target, record: !!s.record, actionUrl: hookUrl('dial'), recordingUrl: hookUrl('recording') });
      let textedBack = false;
      if (v.callId && (await store.seenOnce(`call:${v.callId}`))) {
        await store.addCall({ id: v.callId, provider, dir: 'in', from, to, status: target ? 'ringing' : 'declined', at: Date.now(), ...(target ? { forwardedTo: target.to || target.uri || target.url || 'browser' } : {}), ...(s.voiceAgent ? { ai: s.voiceAgent.vendor, agentId: s.voiceAgent.agentId, ...(aiCallId ? { aiCallId } : {}) } : {}), ...(s.tracking ? { tracking: s.tracking } : {}), ...(!target ? { missed: true } : {}) }).catch(() => {});
        if (!target && s.missedCallText) { textedBack = await missedTextBack({ callId: v.callId, from, to }); if (textedBack) await store.addCall({ id: v.callId, textedBack: true }).catch(() => {}); }
      }
      return { status: 200, contentType: 'text/xml', body: xmlOut, proof, event: { kind: 'call', callId: v.callId, from, to, target, textedBack } };
    }
    if (k === 'dial') {
      const answer = { status: 200, contentType: 'text/xml', body: R.HANGUP_TWIML, proof };
      if (!v.callId) return answer;
      if (proof !== 'signed' && !(await callReadsBack(v.callId, { from, to }))) return { ...answer, event: { kind: 'dial', ignored: 'did not read back' } };
      const st = v.dialStatus || v.callStatus;
      const missed = !!v.dialStatus && R.dialWasMissed(st);
      await store.addCall({ id: v.callId, status: st || 'completed', duration: v.duration, missed, answered: st === 'completed' || st === 'answered' }).catch(() => {});
      let textedBack = false;
      if (missed && (await store.seenOnce(`missed:${v.callId}`))) { textedBack = await missedTextBack({ callId: v.callId, from, to }); if (textedBack) await store.addCall({ id: v.callId, textedBack: true }).catch(() => {}); }
      return { ...answer, event: { kind: 'dial', callId: v.callId, status: st, missed, textedBack } };
    }
    if (k === 'recording') {
      if (v.callId && v.recordingSid && proof === 'signed') await store.addCall({ id: v.callId, recordingId: v.recordingSid, recordingSeconds: v.recordingSeconds }).catch(() => {});
      return { status: 204, contentType: 'text/plain', body: '', proof, event: { kind: 'recording', callId: v.callId, recordingId: v.recordingSid } };
    }
    return { status: 404, contentType: 'text/plain', body: 'unknown' };
  }

  return Object.freeze({
    provider, label: L, store,
    /** Raw carrier methods (providers.js), each wrapped so errors come back as PhoneError. */
    api: new Proxy({}, { get: (_, name) => (typeof api[name] === 'function' ? (...args) => run((cc, a) => a[name](cc, ...args)) : undefined) }),
    /** ops.js methods for this carrier (lookup, pricing, alpha senders, 10DLC follow-ups, call control, RCS on Telnyx). */
    ops: new Proxy({}, { get: (_, name) => (typeof ops[name] === 'function' ? (...args) => runWith(ops, (cc, m) => m[name](cc, ...args)) : undefined) }),
    /** softphone.js methods for this carrier (API keys, TwiML apps, SIP trunks / connections, telephony credentials). */
    sip: new Proxy({}, { get: (_, name) => (typeof sip[name] === 'function' ? (...args) => runWith(sip, (cc, m) => m[name](cc, ...args)) : undefined) }),
    hookUrl,
    identify: () => run((cc, a) => a.identify(cc)),
    listNumbers, searchNumbers, buyNumber, configureNumber, releaseNumber, ensureTelnyxProfile, ensureTexmlApp,
    sendSms, recordConsent, removeConsent, setOptOut, listConsent, getCompliance, setCompliance,
    placeCall, listCalls, callRecordings, recordingMedia, callTrackingReport,
    registrations, checkRegistrationRefs, createBrandBundles, registerBrand, registerCampaign,
    handleWebhook,
  });
}

export { PhoneApiError };
