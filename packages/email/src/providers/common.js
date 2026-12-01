import { str } from '../util.js';
import { parseAddress, parseAddressList, formatAddress } from '../address.js';
import { safeFileName } from '../mime.js';
import { httpError, networkError } from './errors.js';

/**
 * A caller's message → the one shape every adapter reads. Throws (a 400-style Error) on anything that cannot be sent:
 * a bad address, a header that carries a line break, an attachment without bytes.
 *   { from, to, cc?, bcc?, replyTo?, subject, text?, html?, headers?, attachments?: [{ name, mime|contentType, bytes|content(base64) }],
 *     tags?: { k: v }, messageId?, inReplyTo?, references? }
 */
export function normalizeOutgoing(msg = {}) {
  const bad = (m) => { throw Object.assign(new Error(m), { status: 400, kind: 'invalid', notSent: true }); };
  const from = parseAddress(msg.from); if (!from) bad('The message needs a valid from address.');
  const T = parseAddressList(msg.to, 'to'); if (!T.ok) bad(T.error);
  const C = parseAddressList(msg.cc, 'cc'); if (!C.ok) bad(C.error);
  const B = parseAddressList(msg.bcc, 'bcc'); if (!B.ok) bad(B.error);
  if (!T.list.length) bad('The message needs at least one address in `to`.');
  const replyTo = msg.replyTo ? parseAddress(msg.replyTo) : null;
  if (msg.replyTo && !replyTo) bad('replyTo is not a valid address.');
  const subject = str(msg.subject);
  if (/[\r\n\0]/.test(subject)) bad('The subject cannot contain a line break.');
  const headers = {};
  for (const [k, v] of Object.entries(msg.headers || {})) {
    if (!/^[A-Za-z][A-Za-z0-9-]{0,60}$/.test(k)) bad(`"${k}" is not a header name.`);
    if (/[\r\n\0]/.test(str(v))) bad(`The ${k} header cannot contain a line break.`);
    headers[k] = str(v);
  }
  if (msg.inReplyTo) headers['In-Reply-To'] = str(msg.inReplyTo);
  if (msg.references) headers.References = Array.isArray(msg.references) ? msg.references.join(' ') : str(msg.references);
  for (const k of ['In-Reply-To', 'References']) if (headers[k] && /[\r\n\0]/.test(headers[k])) bad(`The ${k} header cannot contain a line break.`);
  const attachments = (Array.isArray(msg.attachments) ? msg.attachments : []).map((a) => {
    const bytes = Buffer.isBuffer(a?.bytes) ? a.bytes : a?.bytes instanceof Uint8Array ? Buffer.from(a.bytes) : typeof a?.content === 'string' ? Buffer.from(a.content, 'base64') : null;
    if (!bytes || !bytes.length) bad(`The attachment "${str(a?.name) || 'file'}" has no bytes.`);
    const mime = str(a.mime || a.contentType || a.type);
    return { name: safeFileName(a.name || a.filename), mime: /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mime) ? mime : 'application/octet-stream', bytes };
  });
  if (!str(msg.text).trim() && !str(msg.html).trim()) bad('The message needs a text or html body.');
  const tags = Object.fromEntries(Object.entries(msg.tags && typeof msg.tags === 'object' ? msg.tags : {}).map(([k, v]) => [str(k), str(v)]));
  return { from, to: T.list, cc: C.list, bcc: B.list, replyTo, subject, text: str(msg.text), html: str(msg.html), headers, attachments, tags, messageId: msg.messageId ? str(msg.messageId) : '' };
}
export const fmt = formatAddress;
export const allRecipients = (m) => [...m.to, ...m.cc, ...m.bcc].map((a) => a.email);

/** One JSON (or other body) request through an injectable fetch. → { status, headers, body } or throws EmailProviderError. */
export async function requestJson(provider, fetchFn, url, init, { timeoutMs = 60_000, label = provider, errorOf = null } = {}) {
  if (typeof fetchFn !== 'function') throw new TypeError(`${label}: no fetch is available (pass options.fetch).`);
  let res;
  try { res = await fetchFn(url, { ...init, ...(timeoutMs && typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(timeoutMs) } : {}) }); }
  catch (e) { throw networkError(provider, e, { label }); }
  const raw = await res.text().catch(() => '');
  let body = null; try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
  if (!res.ok) {
    if (errorOf) { const e = errorOf(res.status, body, res.headers); if (e) throw e; }
    const said = body && typeof body === 'object' ? (body.message || body.Message || body.error?.message || body.errors?.[0]?.message || '') : str(body);
    throw httpError(provider, res.status, said, { label });
  }
  return { status: res.status, headers: res.headers, body };
}
