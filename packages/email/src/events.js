import crypto from 'node:crypto';
import { str } from './util.js';
import { classifyBounce } from './bounce.js';

export const EVENT_KINDS = Object.freeze(['delivered', 'hard_bounce', 'soft_bounce', 'block', 'complaint', 'suppressed', 'unsubscribed', 'deferred', 'other']);
const SUPPRESSING = new Set(['hard_bounce', 'complaint', 'suppressed', 'unsubscribed']);
const addr = (e) => { const v = str(e).trim(); const m = /<([^>]+)>\s*$/.exec(v); return (m ? m[1] : v).trim().toLowerCase(); };
const toList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(addr).filter((x) => /@/.test(x));
const atOf = (v) => { if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v > 1e12 ? v : v * 1000; const t = Date.parse(str(v)); return Number.isFinite(t) ? t : Date.now(); };
const verdictKind = (vd) => (vd.type === 'hard' ? 'hard_bounce' : vd.type === 'complaint' ? 'complaint' : vd.type === 'block' ? 'block' : vd.type === 'none' ? 'delivered' : 'soft_bounce');

function ev(provider, type, kind, to, at, extra = {}) {
  return { provider, type, kind, to, at, day: new Date(at).toISOString().slice(0, 10), messageId: null, reason: null, verdict: null, tags: {}, ...extra, suppresses: SUPPRESSING.has(kind), stopsAll: kind === 'complaint' };
}
const perRecipient = (list, fn) => (list.length ? list : ['']).filter(Boolean).map(fn);

const DROPPED_SUPPRESSES = /^(bounced address|spam reporting address|unsubscribed address|invalid address)$/i;
const SENDGRID_KEYS = new Set(['email', 'timestamp', 'event', 'type', 'reason', 'status', 'sg_event_id', 'sg_message_id', 'smtp-id', 'bounce_classification', 'category', 'ip', 'tls', 'cert_err', 'response', 'attempt', 'useragent', 'url', 'asm_group_id', 'marketing_campaign_id', 'marketing_campaign_name', 'pool']);
export function normalizeSendgridEvent(e) {
  const event = str(e?.event), at = atOf(Number(e?.timestamp)), to = toList(e?.email);
  const tags = Object.fromEntries(Object.entries(e || {}).filter(([k, v]) => !SENDGRID_KEYS.has(k) && (typeof v === 'string' || typeof v === 'number')).map(([k, v]) => [k, str(v)]));
  const base = { messageId: e?.sg_message_id ? str(e.sg_message_id) : null, tags, id: e?.sg_event_id ? str(e.sg_event_id) : null };
  const reason = e?.reason ? str(e.reason).slice(0, 300) : null;
  return perRecipient(to, (who) => {
    if (event === 'bounce') {
      const verdict = classifyBounce({ enhanced: /^[245]\.\d+\.\d+$/.test(str(e?.status)) ? str(e.status) : '', text: `${str(e?.reason)} ${str(e?.bounce_classification)}`, providerType: /^blocked$/i.test(str(e?.type)) ? 'blocked' : 'permanent' });
      return ev('sendgrid', `sendgrid.bounce.${str(e?.type) || 'bounce'}`, verdictKind(verdict), [who], at, { ...base, reason, verdict });
    }
    if (event === 'dropped') return ev('sendgrid', 'sendgrid.dropped', DROPPED_SUPPRESSES.test(str(e?.reason).trim()) ? 'suppressed' : 'other', [who], at, { ...base, reason });
    if (event === 'spamreport') return ev('sendgrid', 'sendgrid.spamreport', 'complaint', [who], at, base);
    if (event === 'unsubscribe' || event === 'group_unsubscribe') return ev('sendgrid', `sendgrid.${event}`, 'unsubscribed', [who], at, base);
    if (event === 'delivered') return ev('sendgrid', 'sendgrid.delivered', 'delivered', [who], at, base);
    if (event === 'deferred') return ev('sendgrid', 'sendgrid.deferred', 'deferred', [who], at, { ...base, reason });
    return ev('sendgrid', `sendgrid.${event || 'unknown'}`, 'other', [who], at, base);
  });
}

export function normalizeResendEvent(evt) {
  const type = str(evt?.type), d = evt?.data || {}, at = atOf(evt?.created_at || d.created_at), to = toList(d.to);
  const tags = d.tags && typeof d.tags === 'object' && !Array.isArray(d.tags) ? Object.fromEntries(Object.entries(d.tags).map(([k, v]) => [k, str(v)]))
    : Array.isArray(d.tags) ? Object.fromEntries(d.tags.filter((t) => t && t.name).map((t) => [t.name, str(t.value)])) : {};
  const base = { messageId: d.email_id ? str(d.email_id) : null, tags };
  return perRecipient(to, (who) => {
    if (type === 'email.bounced') {
      const b = d.bounce || {};
      const verdict = classifyBounce({ providerType: str(b.type), text: `${str(b.subType)} ${str(b.message)}` });
      return ev('resend', type, verdictKind(verdict), [who], at, { ...base, reason: [b.subType, b.message].filter(Boolean).join(': ').slice(0, 300) || null, verdict });
    }
    if (type === 'email.complained') return ev('resend', type, 'complaint', [who], at, base);
    if (type === 'email.suppressed') return ev('resend', type, 'suppressed', [who], at, base);
    if (type === 'email.delivered') return ev('resend', type, 'delivered', [who], at, base);
    if (type === 'email.delivery_delayed') return ev('resend', type, 'deferred', [who], at, base);
    return ev('resend', type || 'resend.unknown', 'other', [who], at, base);
  });
}

const POSTMARK_SOFT = new Set(['SoftBounce', 'Transient', 'DnsError', 'ChallengeVerification', 'SMTPApiError']);
const POSTMARK_HARD = new Set(['HardBounce', 'BadEmailAddress']);
export function normalizePostmarkEvent(p) {
  const rt = str(p?.RecordType), who = addr(p?.Email || p?.Recipient), at = atOf(p?.BouncedAt || p?.DeliveredAt || p?.ChangedAt || p?.ReceivedAt);
  const base = { messageId: p?.MessageID ? str(p.MessageID) : null, tags: { ...(p?.Tag ? { tag: str(p.Tag) } : {}), ...(p?.Metadata && typeof p.Metadata === 'object' ? Object.fromEntries(Object.entries(p.Metadata).map(([k, v]) => [k, str(v)])) : {}) } };
  const to = /@/.test(who) ? [who] : [];
  if (!to.length) return [];
  if (rt === 'Bounce') {
    const t = str(p?.Type), text = `${str(p?.Description)} ${str(p?.Details)}`;
    if (t === 'SpamComplaint' || t === 'SpamNotification') return [ev('postmark', `postmark.bounce.${t}`, 'complaint', to, at, base)];
    if (t === 'AutoResponder') return [ev('postmark', `postmark.bounce.${t}`, 'other', to, at, base)];
    if (t === 'Unsubscribe') return [ev('postmark', `postmark.bounce.${t}`, 'unsubscribed', to, at, base)];
    if (t === 'ManuallyDeactivated') return [ev('postmark', `postmark.bounce.${t}`, 'suppressed', to, at, base)];
    const verdict = classifyBounce({ text, providerType: t === 'Blocked' ? 'blocked' : POSTMARK_HARD.has(t) ? 'hard' : POSTMARK_SOFT.has(t) ? 'soft' : '' });
    return [ev('postmark', `postmark.bounce.${t || 'Unknown'}`, verdictKind(verdict), to, at, { ...base, reason: text.trim().slice(0, 300) || null, verdict })];
  }
  if (rt === 'SpamComplaint') return [ev('postmark', 'postmark.spamcomplaint', 'complaint', to, at, base)];
  if (rt === 'Delivery') return [ev('postmark', 'postmark.delivery', 'delivered', to, at, base)];
  if (rt === 'SubscriptionChange') {
    if (p?.SuppressSending !== true) return [ev('postmark', 'postmark.subscription.reactivated', 'other', to, at, base)];
    const why = str(p?.SuppressionReason);
    return [ev('postmark', `postmark.subscription.${why || 'suppressed'}`, why === 'ManualSuppression' ? 'unsubscribed' : why === 'SpamComplaint' ? 'complaint' : 'suppressed', to, at, base)];
  }
  return [ev('postmark', `postmark.${rt || 'unknown'}`, 'other', to, at, base)];
}

export function normalizeMailgunEvent(body) {
  const d = body?.['event-data'] || body || {};
  const event = str(d.event), who = addr(d.recipient), at = atOf(Number(d.timestamp));
  const ds = d['delivery-status'] || {};
  const base = { messageId: d.message?.headers?.['message-id'] ? str(d.message.headers['message-id']) : null, id: d.id ? str(d.id) : null, tags: { ...(Array.isArray(d.tags) && d.tags.length ? { tags: d.tags.join(',') } : {}), ...(d['user-variables'] && typeof d['user-variables'] === 'object' ? Object.fromEntries(Object.entries(d['user-variables']).map(([k, v]) => [k, str(v)])) : {}) } };
  const to = /@/.test(who) ? [who] : [];
  if (!to.length) return [];
  if (event === 'failed') {
    const reason = str(d.reason);
    if (/^suppress-(bounce|complaint|unsubscribe)$/.test(reason)) return [ev('mailgun', `mailgun.failed.${reason}`, 'suppressed', to, at, { ...base, reason })];
    const text = `${str(ds.message)} ${str(ds.description)}`;
    const verdict = classifyBounce({ code: Number(ds.code) || 0, enhanced: str(ds['enhanced-code']), text, providerType: d.severity === 'permanent' ? 'permanent' : 'temporary' });
    const kind = d.severity === 'temporary' && !verdict.mailboxFull && verdict.type === 'soft' ? 'deferred' : verdictKind(verdict);
    return [ev('mailgun', `mailgun.failed.${d.severity || 'unknown'}`, kind, to, at, { ...base, reason: text.trim().slice(0, 300) || reason || null, verdict })];
  }
  if (event === 'complained') return [ev('mailgun', 'mailgun.complained', 'complaint', to, at, base)];
  if (event === 'unsubscribed') return [ev('mailgun', 'mailgun.unsubscribed', 'unsubscribed', to, at, base)];
  if (event === 'delivered') return [ev('mailgun', 'mailgun.delivered', 'delivered', to, at, base)];
  return [ev('mailgun', `mailgun.${event || 'unknown'}`, 'other', to, at, base)];
}

export function normalizeSesEvent(input) {
  let n = input;
  if (n && n.Type === 'Notification' && typeof n.Message === 'string') { try { n = JSON.parse(n.Message); } catch { return []; } }
  if (!n || typeof n !== 'object') return [];
  const type = str(n.eventType || n.notificationType), mail = n.mail || {};
  const tags = Object.fromEntries(Object.entries(mail.tags || {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : str(v)]));
  const base = { messageId: mail.messageId ? str(mail.messageId) : null, tags };
  if (type === 'Bounce') {
    const b = n.bounce || {}, at = atOf(b.timestamp);
    return (b.bouncedRecipients || []).map((r) => {
      const who = addr(r.emailAddress); if (!/@/.test(who)) return null;
      if (/^(Suppressed|OnAccountSuppressionList)$/.test(str(b.bounceSubType))) return ev('ses', `ses.bounce.${b.bounceSubType}`, 'suppressed', [who], at, base);
      const verdict = classifyBounce({ providerType: str(b.bounceType), enhanced: /^[245]\.\d+\.\d+$/.test(str(r.status)) ? str(r.status) : '', action: str(r.action), text: `${str(b.bounceSubType)} ${str(r.diagnosticCode)}` });
      return ev('ses', `ses.bounce.${str(b.bounceType)}.${str(b.bounceSubType)}`, verdictKind(verdict), [who], at, { ...base, reason: `${str(b.bounceSubType)} ${str(r.diagnosticCode)}`.trim().slice(0, 300) || null, verdict });
    }).filter(Boolean);
  }
  if (type === 'Complaint') { const c = n.complaint || {}; return (c.complainedRecipients || []).map((r) => addr(r.emailAddress)).filter((x) => /@/.test(x)).map((who) => ev('ses', 'ses.complaint', 'complaint', [who], atOf(c.timestamp), { ...base, reason: c.complaintFeedbackType ? str(c.complaintFeedbackType) : null })); }
  if (type === 'Delivery') { const d = n.delivery || {}; return toList(d.recipients).map((who) => ev('ses', 'ses.delivery', 'delivered', [who], atOf(d.timestamp), base)); }
  if (type === 'DeliveryDelay') { const d = n.deliveryDelay || {}; return (d.delayedRecipients || []).map((r) => addr(r.emailAddress)).filter((x) => /@/.test(x)).map((who) => ev('ses', 'ses.delay', 'deferred', [who], atOf(d.timestamp), { ...base, reason: d.delayType ? str(d.delayType) : null })); }
  if (type === 'Subscription') { const s = n.subscription || {}; return toList(mail.destination).map((who) => ev('ses', 'ses.subscription', 'unsubscribed', [who], atOf(s.timestamp), base)); }
  return toList(mail.destination).map((who) => ev('ses', `ses.${type || 'unknown'}`, 'other', [who], atOf(mail.timestamp), base));
}

/** One provider's webhook payload → normalized events. `provider`: sendgrid | resend | postmark | mailgun | ses. */
export function normalizeEvents(provider, payload) {
  switch (str(provider)) {
    case 'sendgrid': return (Array.isArray(payload) ? payload : [payload]).flatMap(normalizeSendgridEvent);
    case 'resend': return normalizeResendEvent(payload);
    case 'postmark': return normalizePostmarkEvent(payload);
    case 'mailgun': return normalizeMailgunEvent(payload);
    case 'ses': return normalizeSesEvent(payload);
    default: throw new Error(`No event reader for "${str(provider)}". Known: sendgrid, resend, postmark, mailgun, ses.`);
  }
}

export const SVIX_TOLERANCE_S = 300;
/**
 * Svix (Resend's webhooks). Signed content is `${id}.${timestamp}.${body}`, HMAC-SHA256 keyed with the base64-decoded
 * part of the secret after `whsec_`; the header is a space-delimited list of `v1,<sig>`. `body` must be the RAW body.
 */
export function verifySvix({ secret, id, timestamp, signature, body, nowS = Math.floor(Date.now() / 1000), toleranceS = SVIX_TOLERANCE_S } = {}) {
  const s = str(secret);
  if (!s) return { ok: false, reason: 'no signing secret is configured' };
  if (!/^whsec_[A-Za-z0-9+/=]+$/.test(s)) return { ok: false, reason: 'the signing secret is not a whsec_ secret' };
  if (!id || !timestamp || !signature) return { ok: false, reason: 'missing svix-id, svix-timestamp or svix-signature' };
  if (!/^\d{1,12}$/.test(str(timestamp))) return { ok: false, reason: 'svix-timestamp is not a number' };
  const ts = Number(timestamp);
  if (Math.abs(nowS - ts) > toleranceS) return { ok: false, reason: 'svix-timestamp is outside the tolerance' };
  const key = Buffer.from(s.slice('whsec_'.length), 'base64');
  if (!key.length) return { ok: false, reason: 'the signing secret decodes to nothing' };
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(str(body), 'utf8');
  const want = crypto.createHmac('sha256', key).update(Buffer.concat([Buffer.from(`${id}.${ts}.`, 'utf8'), raw])).digest();
  for (const part of str(signature).split(' ')) {
    const [ver, sig] = part.split(',');
    if (ver !== 'v1' || !sig) continue;
    const got = Buffer.from(sig, 'base64');
    if (got.length === want.length && crypto.timingSafeEqual(got, want)) return { ok: true };
  }
  return { ok: false, reason: 'no matching v1 signature' };
}
/** Sign like Svix does (tests and self-checks). */
export function signSvix({ secret, id, timestamp, body }) {
  const key = Buffer.from(str(secret).slice('whsec_'.length), 'base64');
  return 'v1,' + crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${typeof body === 'string' ? body : Buffer.from(body).toString('utf8')}`).digest('base64');
}

export const SENDGRID_SIG_HEADER = 'x-twilio-email-event-webhook-signature';
export const SENDGRID_TS_HEADER = 'x-twilio-email-event-webhook-timestamp';
/** The verification key as the dashboard shows it (bare base64 SPKI DER) or as a PEM; null when it is not an EC key. */
export function sendgridPublicKey(s) {
  const v = str(s).trim();
  if (!v) return null;
  try {
    const key = /BEGIN PUBLIC KEY/.test(v) ? crypto.createPublicKey(v) : crypto.createPublicKey({ key: Buffer.from(v.replace(/\s+/g, ''), 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' ? key : null;
  } catch { return null; }
}
/** SendGrid's signed event webhook: ECDSA P-256 / SHA-256 over `timestamp + rawBody`, signature base64 DER. */
export function verifySendgrid({ publicKey, signature, timestamp, body, nowS = Math.floor(Date.now() / 1000), toleranceS = 24 * 3600 } = {}) {
  if (!publicKey) return { ok: false, reason: 'no verification key is configured' };
  const key = typeof publicKey === 'object' ? publicKey : sendgridPublicKey(publicKey);
  if (!key) return { ok: false, reason: 'the verification key is not an EC public key' };
  if (!signature || !timestamp) return { ok: false, reason: 'missing the signature or timestamp header' };
  if (!/^\d{1,13}$/.test(str(timestamp))) return { ok: false, reason: 'the timestamp is not a number' };
  if (Math.abs(nowS - Number(timestamp)) > toleranceS) return { ok: false, reason: 'the timestamp is outside the tolerance' };
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(str(body), 'utf8');
  const sig = Buffer.from(str(signature), 'base64');
  if (!sig.length) return { ok: false, reason: 'the signature is empty' };
  let ok = false;
  try { ok = crypto.verify('sha256', Buffer.concat([Buffer.from(str(timestamp), 'utf8'), raw]), key, sig); } catch { ok = false; }
  return ok ? { ok: true } : { ok: false, reason: 'the signature does not verify' };
}
export function signSendgrid({ privateKey, timestamp, body }) {
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(str(body), 'utf8');
  return crypto.sign('sha256', Buffer.concat([Buffer.from(str(timestamp), 'utf8'), raw]), privateKey).toString('base64');
}

/** Mailgun: signature = hex HMAC-SHA256(signingKey, timestamp + token). Replays outside the tolerance are refused. */
export function verifyMailgun({ signingKey, timestamp, token, signature, nowS = Math.floor(Date.now() / 1000), toleranceS = 300 } = {}) {
  if (!signingKey) return { ok: false, reason: 'no signing key is configured' };
  if (!timestamp || !token || !signature) return { ok: false, reason: 'missing timestamp, token or signature' };
  if (!/^\d{1,12}$/.test(str(timestamp))) return { ok: false, reason: 'the timestamp is not a number' };
  if (Math.abs(nowS - Number(timestamp)) > toleranceS) return { ok: false, reason: 'the timestamp is outside the tolerance' };
  const want = crypto.createHmac('sha256', str(signingKey)).update(`${timestamp}${token}`).digest('hex');
  const got = str(signature).toLowerCase();
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)) ? { ok: true } : { ok: false, reason: 'the signature does not verify' };
}
export const signMailgun = ({ signingKey, timestamp, token }) => crypto.createHmac('sha256', str(signingKey)).update(`${timestamp}${token}`).digest('hex');

/** Postmark webhooks carry no signature; protect the URL with HTTP Basic auth and check it in constant time. */
export function verifyBasicAuth(header, user, pass) {
  const want = Buffer.from(`Basic ${Buffer.from(`${str(user)}:${str(pass)}`).toString('base64')}`);
  const got = Buffer.from(str(header));
  return !!user && got.length === want.length && crypto.timingSafeEqual(got, want);
}

const SNS_CERT_RE = /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?\/[^?#]+\.pem$/;
/**
 * Amazon SNS message signature (the envelope SES notifications arrive in). The certificate is fetched only from an
 * sns.<region>.amazonaws.com HTTPS URL; SignatureVersion 1 is SHA1withRSA, 2 is SHA256withRSA. `fetch` is injectable;
 * `certCache` (a Map) avoids fetching the same certificate twice.
 */
export async function verifySnsMessage(msg, { fetch = globalThis.fetch, certCache = null } = {}) {
  const m = msg && typeof msg === 'object' ? msg : null;
  if (!m || !m.Signature || !m.SigningCertURL) return { ok: false, reason: 'not a signed SNS message' };
  if (!SNS_CERT_RE.test(str(m.SigningCertURL))) return { ok: false, reason: 'the signing certificate is not on an SNS host' };
  const keys = m.Type === 'Notification' ? ['Message', 'MessageId', ...(m.Subject != null ? ['Subject'] : []), 'Timestamp', 'TopicArn', 'Type']
    : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  const canonical = keys.map((k) => `${k}\n${str(m[k])}\n`).join('');
  let pem = certCache?.get(m.SigningCertURL);
  if (!pem) {
    let r; try { r = await fetch(m.SigningCertURL); } catch { return { ok: false, reason: 'the signing certificate could not be fetched' }; }
    if (!r.ok) return { ok: false, reason: 'the signing certificate could not be fetched' };
    pem = await r.text(); certCache?.set(m.SigningCertURL, pem);
  }
  let ok = false;
  try { ok = crypto.verify(str(m.SignatureVersion) === '2' ? 'sha256' : 'sha1', Buffer.from(canonical, 'utf8'), crypto.createPublicKey(pem), Buffer.from(str(m.Signature), 'base64')); } catch { ok = false; }
  return ok ? { ok: true } : { ok: false, reason: 'the signature does not verify' };
}
