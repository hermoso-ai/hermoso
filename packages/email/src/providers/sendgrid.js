import { normalizeOutgoing, requestJson } from './common.js';
import { httpError } from './errors.js';

export const SENDGRID_SEND_URL = 'https://api.sendgrid.com/v3/mail/send';
const RESERVED = /^(to|from|subject|reply-to|cc|bcc|content-type|content-transfer-encoding|received|dkim-signature|x-sg-id|x-sg-eid)$/i;
export const SENDGRID_TRACKING_OFF = Object.freeze({ click_tracking: { enable: false, enable_text: false }, open_tracking: { enable: false }, subscription_tracking: { enable: false }, ganalytics: { enable: false } });
const who = (a) => (a.name ? { email: a.email, name: a.name } : { email: a.email });

/** The v3 body for one normalized message. Exported so a host can inspect or log it. */
export function sendgridPayload(m, { tracking = false, sandbox = false } = {}) {
  const hdrs = Object.fromEntries(Object.entries(m.headers || {}).filter(([k]) => !RESERVED.test(k)));
  return {
    personalizations: [{ to: m.to.map(who), ...(m.cc.length ? { cc: m.cc.map(who) } : {}), ...(m.bcc.length ? { bcc: m.bcc.map(who) } : {}) }],
    from: who(m.from),
    ...(m.replyTo ? { reply_to: who(m.replyTo) } : {}),
    subject: m.subject,
    content: [...(m.text ? [{ type: 'text/plain', value: m.text }] : []), ...(m.html ? [{ type: 'text/html', value: m.html }] : [])],
    ...(Object.keys(hdrs).length ? { headers: hdrs } : {}),
    ...(Object.keys(m.tags || {}).length ? { custom_args: m.tags } : {}),
    ...(m.attachments.length ? { attachments: m.attachments.map((a) => ({ content: a.bytes.toString('base64'), filename: a.name, type: a.mime, disposition: 'attachment' })) } : {}),
    ...(tracking ? {} : { tracking_settings: SENDGRID_TRACKING_OFF }),
    ...(sandbox ? { mail_settings: { sandbox_mode: { enable: true } } } : {}),
  };
}

/** createSendgridProvider({ apiKey, fetch, url, tracking, sandbox, timeoutMs }) → { name, send(message) } */
export function createSendgridProvider({ apiKey, fetch = globalThis.fetch, url = SENDGRID_SEND_URL, tracking = false, sandbox = false, timeoutMs = 60_000 } = {}) {
  if (!apiKey) throw new Error('SendGrid needs your API key (apiKey).');
  return {
    name: 'sendgrid',
    async send(message) {
      const m = normalizeOutgoing(message);
      const r = await requestJson('sendgrid', fetch, url, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(sendgridPayload(m, { tracking, sandbox })) }, {
        timeoutMs, label: 'SendGrid',
        errorOf: (status, body) => {
          const errs = Array.isArray(body?.errors) ? body.errors : [];
          const said = errs.map((e) => e.message).filter(Boolean).join('; ');
          if (status === 413) return httpError('sendgrid', status, said, { kind: 'size', label: 'SendGrid' });
          if (status === 403 && /suspend|disabled|blocked/i.test(said)) return httpError('sendgrid', status, said, { kind: 'blocked', label: 'SendGrid' });
          return httpError('sendgrid', status, said, { label: 'SendGrid', vendorCode: errs[0]?.field || '' });
        },
      });
      return { provider: 'sendgrid', id: r.headers?.get?.('x-message-id') || '', messageId: m.headers['Message-ID'] || '', accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
