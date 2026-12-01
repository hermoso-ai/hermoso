import { normalizeOutgoing, requestJson, fmt } from './common.js';
import { httpError } from './errors.js';

export const RESEND_SEND_URL = 'https://api.resend.com/emails';
const tagSafe = (s) => String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 256);

export function resendPayload(m) {
  return {
    from: fmt(m.from), to: m.to.map(fmt),
    ...(m.cc.length ? { cc: m.cc.map(fmt) } : {}), ...(m.bcc.length ? { bcc: m.bcc.map(fmt) } : {}),
    ...(m.replyTo ? { reply_to: [fmt(m.replyTo)] } : {}),
    subject: m.subject,
    ...(m.html ? { html: m.html } : {}), ...(m.text ? { text: m.text } : {}),
    ...(Object.keys(m.headers).length ? { headers: m.headers } : {}),
    ...(m.attachments.length ? { attachments: m.attachments.map((a) => ({ filename: a.name, content: a.bytes.toString('base64'), content_type: a.mime })) } : {}),
    ...(Object.keys(m.tags).length ? { tags: Object.entries(m.tags).map(([name, value]) => ({ name: tagSafe(name), value: tagSafe(value) })) } : {}),
  };
}

/** createResendProvider({ apiKey, fetch, url, timeoutMs }) → { name, send(message, { idempotencyKey }) } */
export function createResendProvider({ apiKey, fetch = globalThis.fetch, url = RESEND_SEND_URL, timeoutMs = 60_000 } = {}) {
  if (!apiKey) throw new Error('Resend needs your API key (apiKey).');
  return {
    name: 'resend',
    async send(message, { idempotencyKey = '' } = {}) {
      const m = normalizeOutgoing(message);
      const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey).slice(0, 256) } : {}) };
      const r = await requestJson('resend', fetch, url, { method: 'POST', headers, body: JSON.stringify(resendPayload(m)) }, {
        timeoutMs, label: 'Resend',
        errorOf: (status, body) => {
          const said = body?.message || '', name = body?.name || '';
          if (status === 409) return httpError('resend', status, said, { kind: 'invalid', vendorCode: name, label: 'Resend' });
          if (status === 429 && /quota/i.test(name)) return httpError('resend', status, said, { kind: 'blocked', vendorCode: name, label: 'Resend' });
          return httpError('resend', status, said, { vendorCode: name, label: 'Resend' });
        },
      });
      return { provider: 'resend', id: String(r.body?.id || ''), messageId: m.headers['Message-ID'] || '', accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
