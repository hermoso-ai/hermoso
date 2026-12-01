
import { twilioSignature, twilioSignatureValid, telnyxSignatureValid, telnyxPublicKeyValid, MMS_MEDIA_MAX, e164Digits } from './rules.js';
import { telnyxWebhookEvent } from './providers.js';
import { splitChannel, richAccountKey, WA_SANDBOX_ACCOUNT, WA_SANDBOX_NUMBER } from './rcs.js';

export { twilioSignature, twilioSignatureValid, telnyxSignatureValid, telnyxPublicKeyValid, telnyxWebhookEvent };

const header = (headers, name) => {
  if (!headers) return '';
  if (typeof headers.get === 'function') return String(headers.get(name) || '');
  const k = Object.keys(headers).find((x) => x.toLowerCase() === name.toLowerCase());
  const v = k ? headers[k] : '';
  return Array.isArray(v) ? String(v[0] || '') : String(v || '');
};

/**
 * The parameters of a delivery: `{ json }` for a JSON body, otherwise `{ form }` (a GET's query merged under the body).
 * @param {Buffer|string} rawBody
 * @param {{contentType?: string, method?: string, query?: Record<string,string>}} [opts]
 */
export function parseWebhookParams(rawBody, { contentType = '', method = 'POST', query = {} } = {}) {
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''));
  if (/json/i.test(contentType)) { try { return { json: JSON.parse(raw.toString('utf8') || '{}') }; } catch { return { json: null }; } }
  const form = Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
  return { form: { ...(String(method).toUpperCase() === 'GET' ? query : {}), ...form } };
}

/**
 * Is this delivery the carrier's? 'signed' | 'unsigned' | 'bad'.
 * Twilio signs the FULL public URL it called (scheme, host, path and query) plus the POST parameters.
 * @param {{provider: 'twilio'|'telnyx', url?: string, method?: string, rawBody?: Buffer|string, headers?: object,
 *          params?: {form?: object}, authToken?: string, publicKey?: string, now?: number}} input
 */
export function webhookProof({ provider, url = '', method = 'POST', rawBody = '', headers = {}, params = {}, authToken = '', publicKey = '', now = Date.now() } = {}) {
  if (provider === 'twilio') {
    if (!authToken) return 'unsigned';
    return twilioSignatureValid(authToken, url, String(method).toUpperCase() === 'GET' ? {} : (params.form || {}), header(headers, 'x-twilio-signature')) ? 'signed' : 'bad';
  }
  if (!publicKey) return 'unsigned';
  const sig = header(headers, 'telnyx-signature-ed25519'), ts = header(headers, 'telnyx-timestamp');
  if (!sig || !ts) return 'bad';
  return telnyxSignatureValid(publicKey, rawBody, sig, ts, now) ? 'signed' : 'bad';
}

/**
 * A Twilio messaging delivery (incoming text, MMS, RCS or WhatsApp Sandbox message, or a status callback).
 * -> { kind: 'received', id, from, to, rawFrom, rawTo, text, media[], channel, acctKey }
 *  | { kind: 'status', id, status, error }
 *  | { kind: 'other' }
 */
export function twilioMessagingEvent(form = {}, { kind = '' } = {}) {
  const f = form || {};
  const isStatus = kind ? kind === 'status' : !!f.MessageStatus && String(f.SmsStatus || f.MessageStatus).toLowerCase() !== 'received';
  if (isStatus) {
    if (!f.MessageSid) return { kind: 'other' };
    return { kind: 'status', id: String(f.MessageSid), status: String(f.MessageStatus), error: f.ErrorCode ? { code: f.ErrorCode } : null };
  }
  if (!f.MessageSid) return { kind: 'other' };
  const media = Array.from({ length: Math.min(Number(f.NumMedia) || 0, MMS_MEDIA_MAX) }, (_, i) => ({ url: f[`MediaUrl${i}`], contentType: f[`MediaContentType${i}`] })).filter((m) => m.url);
  const fr = splitChannel(f.From), tt = splitChannel(f.To);
  const ch = fr.channel !== 'sms' ? fr.channel : tt.channel;
  const acctKey = ch === 'rcs' ? richAccountKey('rcs', tt.address) : ch === 'whatsapp' && e164Digits(tt.address) === e164Digits(WA_SANDBOX_NUMBER) ? WA_SANDBOX_ACCOUNT : '';
  if (ch !== 'sms' && !acctKey) return { kind: 'other' };
  return { kind: 'received', id: String(f.MessageSid), from: fr.address, to: tt.address, rawFrom: String(f.From || ''), rawTo: String(f.To || ''), text: String(f.Body || ''), media, at: '',
    acctKey, channel: ch === 'whatsapp' ? 'whatsapp_sandbox' : ch };
}

/**
 * A voice delivery (Twilio TwiML or Telnyx TeXML: the same parameter names).
 * -> { callId, from, to, accountSid, dialStatus, callStatus, duration, recordingSid, recordingSeconds }
 */
export function voiceEvent(form = {}) {
  const f = form || {};
  return { callId: String(f.CallSid || ''), from: String(f.From || ''), to: String(f.To || ''), accountSid: String(f.AccountSid || ''),
    dialStatus: String(f.DialCallStatus || '').toLowerCase(), callStatus: String(f.CallStatus || '').toLowerCase(),
    duration: Number(f.DialCallDuration || f.CallDuration) || 0, recordingSid: String(f.RecordingSid || ''), recordingSeconds: Number(f.RecordingDuration) || 0 };
}
