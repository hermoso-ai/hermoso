import { str } from '../util.js';
import { classifySmtpReply } from '../bounce.js';

export class EmailProviderError extends Error {
  constructor(message, { provider = '', status = 0, kind = 'other', notSent = false, unknownOutcome = false, retryable = false, vendorMessage = '', vendorCode = '', recipients = null, cause = undefined } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'EmailProviderError';
    Object.assign(this, { provider, status, kind, notSent, unknownOutcome, retryable, vendorMessage, vendorCode, ...(recipients ? { recipients } : {}) });
  }
}
export const scrubSecrets = (s) => str(s).replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ***').replace(/\b(SG\.[A-Za-z0-9._-]{10,}|re_[A-Za-z0-9_]{10,}|key-[a-f0-9]{20,})\b/g, '***').replace(/(api[_-]?key|token|password|secret)=([^&\s"']+)/gi, '$1=***').slice(0, 400);

/** Connection failures that provably never sent a byte. */
export const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNECTION', 'EDNS']);

const RETRYABLE_KINDS = new Set(['rate_limit', 'temporary', 'network', 'mailbox_full']);
/** An HTTP refusal (the provider answered) → EmailProviderError. `said` is the provider's own sentence. */
export function httpError(provider, status, said = '', { kind = null, vendorCode = '', recipients = null, label = provider } = {}) {
  const words = scrubSecrets(said).replace(/[.\s]+$/, '');
  const k = kind || (status === 401 || status === 403 ? 'auth' : status === 429 ? 'rate_limit' : status === 413 ? 'size' : status >= 500 ? 'temporary' : status >= 400 ? 'invalid' : 'other');
  const msg = k === 'auth' ? `${label} refused the credentials (${status})${words ? `: ${words}` : ''}. Check the API key or reconnect; nothing was sent.`
    : k === 'rate_limit' ? `${label} is rate-limiting this account${words ? `: ${words}` : ''}. Nothing was sent; try again later.`
    : k === 'temporary' ? `${label} had a problem on its side (${status})${words ? `: ${words}` : ''}. Nothing was sent; try again in a moment.`
    : `${label} refused the message (${status})${words ? `: ${words}` : ''}. Nothing was sent.`;
  return new EmailProviderError(msg, { provider, status, kind: k, notSent: true, retryable: RETRYABLE_KINDS.has(k), vendorMessage: words, vendorCode, recipients });
}
/** A fetch that threw (no HTTP answer) → never-left (notSent) or unknown outcome. */
export function networkError(provider, e, { label = provider } = {}) {
  const code = str(e?.code || e?.cause?.code);
  if (NEVER_LEFT.has(code)) return new EmailProviderError(`${label} could not be reached (${code}). Nothing was sent; try again in a moment.`, { provider, kind: 'network', notSent: true, retryable: true, cause: e });
  return new EmailProviderError(`${label} did not answer the send, so it is not known whether this was sent. It is not sent again on its own; check the provider's activity log before sending it again.`, { provider, kind: 'unknown_outcome', unknownOutcome: true, cause: e });
}
/** An SMTP reply (code + enhanced + text) → EmailProviderError (the server answered: provably not sent). */
export function smtpError(provider, { code = 0, enhanced = '', text = '', rcpt = '' } = {}, { label = 'The mail server' } = {}) {
  const kind0 = classifySmtpReply({ code, enhanced, text });
  const kind = kind0 === 'other' ? (code >= 500 ? 'invalid' : 'other') : kind0;
  const words = scrubSecrets(text);
  const msg = `${label} refused ${rcpt ? `the recipient ${rcpt}` : 'the message'}: ${code || ''}${enhanced && !words.startsWith(enhanced) ? ` ${enhanced}` : ''} ${words}`.replace(/\s+/g, ' ').trim();
  return new EmailProviderError(msg, { provider, status: Number(code) || 0, kind, notSent: true, retryable: RETRYABLE_KINDS.has(kind), vendorMessage: words, vendorCode: enhanced || str(code), recipients: rcpt ? [{ email: rcpt, kind, reason: words }] : null });
}
