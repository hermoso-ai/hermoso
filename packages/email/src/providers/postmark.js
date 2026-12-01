import { normalizeOutgoing, requestJson, fmt } from './common.js';
import { httpError } from './errors.js';

export const POSTMARK_SEND_URL = 'https://api.postmarkapp.com/email';

export function postmarkPayload(m, { stream = 'outbound', tracking = false } = {}) {
  const tag = m.tags.tag || m.tags.Tag || '';
  const meta = Object.fromEntries(Object.entries(m.tags).filter(([k]) => k !== 'tag' && k !== 'Tag'));
  return {
    From: fmt(m.from), To: m.to.map(fmt).join(', '),
    ...(m.cc.length ? { Cc: m.cc.map(fmt).join(', ') } : {}), ...(m.bcc.length ? { Bcc: m.bcc.map(fmt).join(', ') } : {}),
    Subject: m.subject,
    ...(m.html ? { HtmlBody: m.html } : {}), ...(m.text ? { TextBody: m.text } : {}),
    ...(m.replyTo ? { ReplyTo: fmt(m.replyTo) } : {}),
    ...(Object.keys(m.headers).length ? { Headers: Object.entries(m.headers).map(([Name, Value]) => ({ Name, Value })) } : {}),
    ...(m.attachments.length ? { Attachments: m.attachments.map((a) => ({ Name: a.name, Content: a.bytes.toString('base64'), ContentType: a.mime })) } : {}),
    MessageStream: stream,
    ...(tag ? { Tag: tag } : {}),
    ...(Object.keys(meta).length ? { Metadata: meta } : {}),
    ...(tracking ? {} : { TrackOpens: false, TrackLinks: 'None' }),
  };
}

/** createPostmarkProvider({ serverToken, fetch, stream, tracking, url, timeoutMs }) → { name, send(message) } */
export function createPostmarkProvider({ serverToken, fetch = globalThis.fetch, stream = 'outbound', tracking = false, url = POSTMARK_SEND_URL, timeoutMs = 60_000 } = {}) {
  if (!serverToken) throw new Error('Postmark needs your Server API token (serverToken).');
  return {
    name: 'postmark',
    async send(message) {
      const m = normalizeOutgoing(message);
      const r = await requestJson('postmark', fetch, url, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Postmark-Server-Token': serverToken }, body: JSON.stringify(postmarkPayload(m, { stream, tracking })) }, {
        timeoutMs, label: 'Postmark',
        errorOf: (status, body) => {
          const code = Number(body?.ErrorCode) || 0, said = body?.Message || '';
          if (code === 10) return httpError('postmark', status, said, { kind: 'auth', vendorCode: '10', label: 'Postmark' });
          if (code === 406) return httpError('postmark', status, said, { kind: 'recipient', vendorCode: '406', label: 'Postmark', recipients: m.to.map((a) => ({ email: a.email, kind: 'suppressed', reason: said })) });
          if (code === 405 || code === 412) return httpError('postmark', status, said, { kind: 'blocked', vendorCode: String(code), label: 'Postmark' });
          return httpError('postmark', status, said, { vendorCode: code ? String(code) : '', label: 'Postmark' });
        },
      });
      return { provider: 'postmark', id: String(r.body?.MessageID || ''), messageId: m.headers['Message-ID'] || '', accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
