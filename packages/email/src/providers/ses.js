import crypto from 'node:crypto';
import { str } from '../util.js';
import { buildMime, newMessageId } from '../mime.js';
import { normalizeOutgoing, requestJson } from './common.js';
import { httpError } from './errors.js';

const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const encPath = (p) => p.split('/').map((s) => encodeURIComponent(decodeURIComponent(s)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');

/**
 * AWS Signature Version 4. → the headers to send (the given ones + host, x-amz-date, x-amz-security-token?, authorization).
 * `date` is injectable for tests.
 */
export function signV4({ method = 'POST', url, headers = {}, body = '', region, service = 'ses', credentials, date = new Date() }) {
  if (!credentials?.accessKeyId || !credentials?.secretAccessKey) throw new Error('Signing needs accessKeyId and secretAccessKey.');
  const u = new URL(url);
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), str(v).trim().replace(/\s+/g, ' ')])), host: u.host, 'x-amz-date': amzDate, ...(credentials.sessionToken ? { 'x-amz-security-token': credentials.sessionToken } : {}) };
  const names = Object.keys(h).sort();
  const query = [...u.searchParams.entries()].map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)]).sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&');
  const canonical = [method.toUpperCase(), encPath(u.pathname || '/'), query, names.map((n) => `${n}:${h[n]}\n`).join(''), names.join(';'), sha256hex(body)].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${credentials.secretAccessKey}`, day), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', key).update(toSign).digest('hex');
  return { ...h, authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

const SES_ERROR_KIND = { AccountSuspendedException: 'blocked', SendingPausedException: 'blocked', TooManyRequestsException: 'rate_limit', LimitExceededException: 'rate_limit', MailFromDomainNotVerifiedException: 'invalid', NotFoundException: 'invalid', BadRequestException: 'invalid', MessageRejected: 'invalid', AccessDeniedException: 'auth', UnrecognizedClientException: 'auth', InvalidSignatureException: 'auth', ExpiredTokenException: 'auth' };

/** createSesProvider({ region, credentials | signer, fetch, configurationSet, endpoint, timeoutMs, rand }) → { name, send(message) } */
export function createSesProvider({ region, credentials = null, signer = null, fetch = globalThis.fetch, configurationSet = '', endpoint = '', timeoutMs = 60_000, now = () => new Date(), rand = undefined } = {}) {
  if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(String(region || ''))) throw new Error('Amazon SES needs the AWS region of your SES account (region, e.g. us-east-1).');
  if (!signer && !credentials) throw new Error('Amazon SES needs your AWS credentials (credentials) or a signer.');
  const url = `${(endpoint || `https://email.${region}.amazonaws.com`).replace(/\/+$/, '')}/v2/email/outbound-emails`;
  return {
    name: 'ses',
    async send(message) {
      const m = normalizeOutgoing(message);
      const messageId = m.messageId || m.headers['Message-ID'] || newMessageId(m.from.email, rand);
      const headers = Object.fromEntries(Object.entries(m.headers).filter(([k]) => !/^(message-id|in-reply-to|references)$/i.test(k)));
      const raw = buildMime({ from: m.from, to: m.to, cc: m.cc, bcc: [], replyTo: m.replyTo, subject: m.subject, text: m.text || '', html: m.html || '', attachments: m.attachments, messageId, inReplyTo: m.headers['In-Reply-To'] || '', references: m.headers.References || '', headers, date: now() });
      const body = JSON.stringify({
        FromEmailAddress: m.from.email,
        Destination: { ToAddresses: m.to.map((a) => a.email), ...(m.cc.length ? { CcAddresses: m.cc.map((a) => a.email) } : {}), ...(m.bcc.length ? { BccAddresses: m.bcc.map((a) => a.email) } : {}) },
        Content: { Raw: { Data: raw.toString('base64') } },
        ...(Object.keys(m.tags).length ? { EmailTags: Object.entries(m.tags).map(([Name, Value]) => ({ Name: Name.replace(/[^A-Za-z0-9_-]/g, '_'), Value: String(Value).replace(/[^A-Za-z0-9_.@-]/g, '_') })) } : {}),
        ...(configurationSet ? { ConfigurationSetName: configurationSet } : {}),
      });
      const base = { 'content-type': 'application/json' };
      const signed = signer ? await signer({ method: 'POST', url, headers: base, body, region, service: 'ses' }) : signV4({ method: 'POST', url, headers: base, body, region, service: 'ses', credentials, date: now() });
      const { host: _host, ...sendHeaders } = signed;
      const r = await requestJson('ses', fetch, url, { method: 'POST', headers: sendHeaders, body }, {
        timeoutMs, label: 'Amazon SES',
        errorOf: (status, b, h) => {
          const type = String(h?.get?.('x-amzn-errortype') || b?.__type || '').split(':')[0].split('#').pop();
          const said = b?.message || b?.Message || '';
          return httpError('ses', status, said, { kind: SES_ERROR_KIND[type] || null, vendorCode: type, label: 'Amazon SES' });
        },
      });
      return { provider: 'ses', id: String(r.body?.MessageId || ''), messageId, accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
