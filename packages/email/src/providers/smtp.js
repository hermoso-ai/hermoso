import { str } from '../util.js';
import { buildMime, newMessageId } from '../mime.js';
import { classifySmtpReply, enhancedIn } from '../bounce.js';
import { normalizeOutgoing } from './common.js';
import { EmailProviderError, smtpError, NEVER_LEFT } from './errors.js';

/** createSmtpProvider({ transport, envelopeFrom, rand, now }) → { name, send(message) } */
export function createSmtpProvider({ transport, envelopeFrom = '', rand = undefined, now = () => new Date() } = {}) {
  if (!transport || typeof transport.sendMail !== 'function') throw new Error('SMTP needs a transport with sendMail({ envelope, raw }) (for example a nodemailer transport).');
  return {
    name: 'smtp',
    async send(message) {
      const m = normalizeOutgoing(message);
      const messageId = m.messageId || m.headers['Message-ID'] || newMessageId(m.from.email, rand);
      const headers = Object.fromEntries(Object.entries(m.headers).filter(([k]) => !/^(message-id|in-reply-to|references)$/i.test(k)));
      const raw = buildMime({ from: m.from, to: m.to, cc: m.cc, bcc: [], replyTo: m.replyTo, subject: m.subject, text: m.text || '', html: m.html || '', attachments: m.attachments, messageId, inReplyTo: m.headers['In-Reply-To'] || '', references: m.headers.References || '', headers, date: now() });
      const rcpt = [...m.to, ...m.cc, ...m.bcc].map((a) => a.email);
      let info;
      try { info = await transport.sendMail({ envelope: { from: envelopeFrom || m.from.email, to: rcpt }, raw }); }
      catch (e) { throw smtpSendError(e); }
      const rejected = (Array.isArray(info?.rejected) ? info.rejected : []).map((x) => str(typeof x === 'object' ? x.address : x).toLowerCase());
      const rejectedErrors = Array.isArray(info?.rejectedErrors) ? info.rejectedErrors : [];
      const rejectedRows = rejected.map((email) => { const err = rejectedErrors.find((x) => str(x?.recipient).toLowerCase() === email) || {}; const kind = classifySmtpReply({ code: Number(err.responseCode) || 0, text: str(err.response) }); return { email, kind: kind === 'other' ? 'recipient' : kind, reason: str(err.response).slice(0, 300) }; });
      if (rejected.length && rejected.length >= rcpt.length) throw new EmailProviderError(`The mail server refused every recipient: ${rejectedRows.map((r) => `${r.email} (${r.reason || r.kind})`).join('; ')}. Nothing was sent.`, { provider: 'smtp', kind: rejectedRows.every((r) => r.kind === 'mailbox_full') ? 'mailbox_full' : 'recipient', notSent: true, retryable: rejectedRows.every((r) => r.kind === 'mailbox_full' || r.kind === 'temporary'), recipients: rejectedRows });
      return { provider: 'smtp', id: messageId, messageId, response: str(info?.response).slice(0, 300), accepted: rcpt.filter((x) => !rejected.includes(x)), rejected: rejectedRows };
    },
  };
}

/** A transport error → EmailProviderError: a server reply is a refusal (not sent); a dropped connection after the body is unknown. */
export function smtpSendError(e) {
  const code = Number(e?.responseCode) || 0, text = str(e?.response || '');
  if (code) {
    const rcpt = Array.isArray(e?.rejected) && e.rejected.length === 1 ? str(e.rejected[0]).toLowerCase() : str(e?.recipient || '').toLowerCase();
    return smtpError('smtp', { code, enhanced: enhancedIn(text), text, rcpt });
  }
  const c = str(e?.code);
  if (c === 'EAUTH') return new EmailProviderError(`The mail server refused the sign-in: ${str(e?.message).slice(0, 200)}. Nothing was sent.`, { provider: 'smtp', kind: 'auth', notSent: true });
  if (NEVER_LEFT.has(c) || (c === 'ESOCKET' && /connect|getaddrinfo|ECONNREFUSED/i.test(str(e?.message))) || (c === 'ETIMEDOUT' && str(e?.command).toUpperCase() === 'CONN')) return new EmailProviderError(`The mail server could not be reached (${c}). Nothing was sent.`, { provider: 'smtp', kind: 'network', notSent: true, retryable: true, cause: e });
  if (c === 'EENVELOPE' || c === 'EMESSAGE') return new EmailProviderError(`The message could not be sent: ${str(e?.message).slice(0, 200)}. Nothing was sent.`, { provider: 'smtp', kind: 'invalid', notSent: true, cause: e });
  return new EmailProviderError('The mail server took the message and the connection ended before it confirmed the send, so it may or may not have gone out. It is not sent again on its own.', { provider: 'smtp', kind: 'unknown_outcome', unknownOutcome: true, cause: e });
}
