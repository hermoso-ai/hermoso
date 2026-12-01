import crypto from 'node:crypto';
import { str } from '../util.js';
import { buildMime, newMessageId } from '../mime.js';
import { EMAIL_LIMITS } from '../limits.js';
import { normalizeOutgoing, requestJson } from './common.js';
import { httpError, EmailProviderError } from './errors.js';

export const GMAIL_BASE = 'https://gmail.googleapis.com';

/** createGmailProvider({ accessToken | getAccessToken, fetch, baseUrl, timeoutMs, rand }) → { name, send(message, { threadId }) } */
export function createGmailProvider({ accessToken = '', getAccessToken = null, fetch = globalThis.fetch, baseUrl = GMAIL_BASE, timeoutMs = 120_000, rand = undefined, now = () => new Date() } = {}) {
  if (!accessToken && typeof getAccessToken !== 'function') throw new Error('Gmail needs an OAuth access token (accessToken or getAccessToken).');
  return {
    name: 'gmail',
    async send(message, { threadId = '' } = {}) {
      const m = normalizeOutgoing(message);
      const token = accessToken || await getAccessToken();
      const messageId = m.messageId || m.headers['Message-ID'] || newMessageId(m.from.email, rand);
      const headers = Object.fromEntries(Object.entries(m.headers).filter(([k]) => !/^(message-id|in-reply-to|references)$/i.test(k)));
      const raw = buildMime({ from: m.from, to: m.to, cc: m.cc, bcc: m.bcc, replyTo: m.replyTo, subject: m.subject, text: m.text || '', html: m.html || '', attachments: m.attachments, messageId, inReplyTo: m.headers['In-Reply-To'] || '', references: m.headers.References || '', headers, date: now() });
      if (raw.length > EMAIL_LIMITS.gmailRawBytes) throw new EmailProviderError(`This message is ${(raw.length / 1048576).toFixed(1)} MB once encoded and Gmail accepts at most ${(EMAIL_LIMITS.gmailRawBytes / 1048576).toFixed(0)} MB. Send a link to the file instead; nothing was sent.`, { provider: 'gmail', kind: 'size', notSent: true });
      const bnd = `gm_${crypto.randomBytes(8).toString('hex')}`;
      const body = Buffer.concat([
        Buffer.from(`--${bnd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(threadId ? { threadId: str(threadId) } : {})}\r\n--${bnd}\r\nContent-Type: message/rfc822\r\n\r\n`, 'utf8'),
        raw, Buffer.from(`\r\n--${bnd}--`, 'utf8'),
      ]);
      const r = await requestJson('gmail', fetch, `${baseUrl.replace(/\/+$/, '')}/upload/gmail/v1/users/me/messages/send?uploadType=multipart`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${bnd}` }, body }, {
        timeoutMs, label: 'Gmail',
        errorOf: (status, b) => {
          const err = b?.error || {}, reason = err.errors?.[0]?.reason || err.status || '';
          const said = err.message || '';
          if (status === 429 || /rateLimitExceeded|userRateLimitExceeded/.test(reason)) return httpError('gmail', status, said, { kind: 'rate_limit', vendorCode: reason, label: 'Gmail' });
          if (status === 403 && /dailyLimitExceeded|quotaExceeded|sending limit/i.test(`${reason} ${said}`)) return httpError('gmail', status, said, { kind: 'blocked', vendorCode: reason, label: 'Gmail' });
          return httpError('gmail', status, said, { vendorCode: reason, label: 'Gmail' });
        },
      });
      if (!r.body?.id) throw new EmailProviderError('Gmail answered without a message id, so it is not known whether this was sent. Check the Sent folder before sending it again.', { provider: 'gmail', kind: 'unknown_outcome', unknownOutcome: true });
      return { provider: 'gmail', id: str(r.body.id), threadId: str(r.body.threadId || ''), messageId, accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
