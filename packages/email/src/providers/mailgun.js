import { normalizeOutgoing, requestJson, fmt } from './common.js';
import { httpError } from './errors.js';

export const MAILGUN_BASES = Object.freeze({ us: 'https://api.mailgun.net', eu: 'https://api.eu.mailgun.net' });

/** The form for one normalized message (a FormData). */
export function mailgunForm(m, { tracking = false } = {}) {
  const f = new FormData();
  f.append('from', fmt(m.from));
  for (const a of m.to) f.append('to', fmt(a));
  for (const a of m.cc) f.append('cc', fmt(a));
  for (const a of m.bcc) f.append('bcc', fmt(a));
  f.append('subject', m.subject);
  if (m.text) f.append('text', m.text);
  if (m.html) f.append('html', m.html);
  if (m.replyTo) f.append('h:Reply-To', fmt(m.replyTo));
  for (const [k, v] of Object.entries(m.headers)) f.append(`h:${k}`, v);
  for (const [k, v] of Object.entries(m.tags)) { if (k === 'tag' || k === 'tags') for (const t of String(v).split(',').filter(Boolean)) f.append('o:tag', t.trim()); else f.append(`v:${k}`, v); }
  if (!tracking) f.append('o:tracking', 'no');
  for (const a of m.attachments) f.append('attachment', new Blob([a.bytes], { type: a.mime }), a.name);
  return f;
}

/** createMailgunProvider({ apiKey, domain, region: 'us'|'eu', baseUrl, fetch, tracking, timeoutMs }) → { name, send(message) } */
export function createMailgunProvider({ apiKey, domain, region = 'us', baseUrl = '', fetch = globalThis.fetch, tracking = false, timeoutMs = 60_000 } = {}) {
  if (!apiKey) throw new Error('Mailgun needs your API key (apiKey).');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(domain || ''))) throw new Error('Mailgun needs your sending domain (domain).');
  const base = (baseUrl || MAILGUN_BASES[region] || MAILGUN_BASES.us).replace(/\/+$/, '');
  return {
    name: 'mailgun',
    async send(message) {
      const m = normalizeOutgoing(message);
      const r = await requestJson('mailgun', fetch, `${base}/v3/${encodeURIComponent(domain)}/messages`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`api:${apiKey}`).toString('base64')}` }, body: mailgunForm(m, { tracking }) }, {
        timeoutMs, label: 'Mailgun',
        errorOf: (status, body) => {
          const said = typeof body === 'object' ? body?.message || '' : String(body || '');
          if (status === 401 || status === 403) return httpError('mailgun', status, said, { kind: /disabled|suspend/i.test(said) ? 'blocked' : 'auth', label: 'Mailgun' });
          return httpError('mailgun', status, said, { label: 'Mailgun' });
        },
      });
      return { provider: 'mailgun', id: String(r.body?.id || ''), messageId: String(r.body?.id || m.headers['Message-ID'] || ''), accepted: [...m.to, ...m.cc, ...m.bcc].map((a) => a.email), rejected: [] };
    },
  };
}
