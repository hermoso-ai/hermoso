import crypto from 'node:crypto';
import { str } from './util.js';
import { normEmail, formatAddress, encodeHeaderText, isAscii } from './address.js';

export const safeFileName = (name, fallback = 'attachment') => (str(name).replace(/[\r\n\0"\\/:*?<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || fallback);
const b64Lines = (buf) => Buffer.from(buf).toString('base64').replace(/(.{76})/g, '$1\r\n').replace(/\r\n$/, '');

/**
 * A Message-ID we mint for a message we send. On a send-only mailbox it is the only id of the message we can ever quote
 * back, so a follow-up's In-Reply-To and References name it. `rand` is injectable for tests.
 */
export function newMessageId(fromEmail, rand) {
  const domain = (normEmail(fromEmail).split('@')[1]) || 'localhost';
  const r = rand == null ? crypto.randomUUID().replace(/-/g, '') : str(rand);
  return `<${r.replace(/[^a-zA-Z0-9.-]/g, '') || 'id'}@${domain}>`;
}

/**
 * One complete message as a Buffer (CRLF line endings). `headers` are extra RFC 5322 headers
 * ({ 'List-Unsubscribe': '<mailto:…>' }); a value with a line break throws, because a header that can be broken is a
 * header that can be forged. Attachments: [{ name, mime, bytes }].
 */
export function buildMime({ from, to = [], cc = [], bcc = [], replyTo = null, subject, text, html, attachments = [], messageId, inReplyTo, references, headers = {}, date, boundary } = {}) {
  const bnd = str(boundary) || `=_mime_${crypto.randomBytes(9).toString('hex')}`;
  const lines = [];
  const add = (k, v) => { if (v == null || v === '') return; if (/[\r\n\0]/.test(str(v).replace(/\r\n /g, ''))) throw new Error(`The ${k} header cannot contain a line break.`); lines.push(`${k}: ${v}`); };
  const fromLine = formatAddress(from); if (!fromLine) throw new Error('The message has no sender address.');
  add('From', fromLine);
  add('To', to.map(formatAddress).filter(Boolean).join(', '));
  add('Cc', cc.map(formatAddress).filter(Boolean).join(', '));
  add('Bcc', bcc.map(formatAddress).filter(Boolean).join(', '));
  if (replyTo) add('Reply-To', formatAddress(replyTo));
  add('Subject', encodeHeaderText(subject));
  add('Date', (date instanceof Date ? date : new Date(date || Date.now())).toUTCString().replace('GMT', '+0000'));
  add('Message-ID', messageId);
  add('In-Reply-To', inReplyTo);
  add('References', references);
  for (const [k, v] of Object.entries(headers || {})) { if (!/^[A-Za-z][A-Za-z0-9-]{0,60}$/.test(k)) throw new Error(`"${k}" is not a header name.`); add(k, v); }
  add('MIME-Version', '1.0');
  const alt = `${bnd}_alt`;
  const altPart = [
    `Content-Type: multipart/alternative; boundary="${alt}"`, '',
    `--${alt}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64Lines(Buffer.from(str(text), 'utf8')),
    `--${alt}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64Lines(Buffer.from(str(html), 'utf8')),
    `--${alt}--`,
  ];
  if (!attachments.length) return Buffer.from([...lines, ...altPart, ''].join('\r\n'), 'utf8');
  const out = [...lines, `Content-Type: multipart/mixed; boundary="${bnd}"`, '', `--${bnd}`, ...altPart];
  for (const f of attachments) {
    const name = safeFileName(f.name);
    const mime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(str(f.mime)) ? str(f.mime) : 'application/octet-stream';
    const fn = isAscii(name) ? `"${name}"` : `"${encodeHeaderText(name).replace(/\r\n /g, ' ')}"`;
    const fnStar = isAscii(name) ? '' : `;\r\n filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
    out.push(`--${bnd}`, `Content-Type: ${mime}; name=${fn}`, `Content-Disposition: attachment; filename=${fn}${fnStar}`, 'Content-Transfer-Encoding: base64', '', b64Lines(f.bytes));
  }
  out.push(`--${bnd}--`, '');
  return Buffer.from(out.join('\r\n'), 'utf8');
}
/** "Re: " once, never stacked. Gmail threads a reply only when the subjects match and References / In-Reply-To are set. */
export const replySubject = (subject) => (/^\s*re:/i.test(str(subject)) ? str(subject).trim() : `Re: ${str(subject).trim()}`);
export const forwardSubject = (s) => (/^\s*(fwd?|fw):/i.test(str(s)) ? str(s).trim() : `Fwd: ${str(s).trim()}`);

function decodeCharset(buf, charset) {
  const cs = str(charset).trim().toLowerCase().replace(/^"|"$/g, '') || 'utf-8';
  try { return new TextDecoder(cs === 'us-ascii' || cs === 'ascii' ? 'utf-8' : cs, { fatal: false }).decode(buf); } catch { return Buffer.from(buf).toString('latin1'); }
}
function qpDecode(s, header = false) {
  const t = header ? s.replace(/_/g, ' ') : s.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9a-f]{2}$/i.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(t.charCodeAt(i) & 0xff);
  }
  return Buffer.from(bytes);
}
/** RFC 2047 encoded words in a header value → text. Adjacent encoded words separated by white space are joined. */
export function decodeWords(v) {
  return str(v).replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (m, cs, enc, txt) => {
    try { return decodeCharset(enc.toLowerCase() === 'b' ? Buffer.from(txt, 'base64') : qpDecode(txt, true), cs); } catch { return m; }
  });
}
/** Header block → { list: [[name, value]], get(name) first value, all(name) }. Names compared lower-case; values unfolded. */
export function parseHeaders(text) {
  const lines = str(text).replace(/\r\n/g, '\n').split('\n');
  const list = [];
  for (const l of lines) {
    if (/^[ \t]/.test(l) && list.length) { list[list.length - 1][1] += ' ' + l.trim(); continue; }
    const i = l.indexOf(':'); if (i <= 0) continue;
    list.push([l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]);
  }
  return { list, get: (n) => (list.find(([k]) => k === n.toLowerCase()) || [])[1] || '', all: (n) => list.filter(([k]) => k === n.toLowerCase()).map(([, v]) => v) };
}
/** "text/plain; charset=\"utf-8\"" → { type: 'text/plain', params: { charset: 'utf-8' } } */
export function parseContentType(v) {
  const s = str(v); const [type, ...rest] = s.split(';');
  const params = {};
  for (const m of rest.join(';').matchAll(/([a-z0-9*._-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]+))/gi)) params[m[1].toLowerCase()] = (m[2] ?? m[3] ?? '').replace(/\\(.)/g, '$1');
  return { type: (type || 'text/plain').trim().toLowerCase() || 'text/plain', params };
}
function splitHead(buf) {
  const s = buf.toString('latin1');
  let i = s.indexOf('\r\n\r\n'), skip = 4;
  const j = s.indexOf('\n\n'); if (i < 0 || (j >= 0 && j < i)) { i = j; skip = 2; }
  if (i < 0) return { head: s, body: Buffer.alloc(0) };
  return { head: s.slice(0, i), body: buf.subarray(i + skip) };
}
/** A part's file name: Content-Disposition filename (RFC 2231 forms first), else the Content-Type `name`. */
export function partFileName(dispParams = {}, typeParams = {}) {
  const from = (params, key) => {
    const ext = params[`${key}*`];
    const conts = Object.keys(params).filter((k) => new RegExp(`^${key}\\*\\d+\\*?$`).test(k)).sort((a, b) => parseInt(a.split('*')[1], 10) - parseInt(b.split('*')[1], 10));
    const rfc2231 = (v, encoded) => { if (!encoded) return v; const m = /^([^']*)'[^']*'(.*)$/.exec(v); const pct = m ? m[2] : v; try { return decodeCharset(Buffer.from(pct.replace(/%([0-9a-f]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1'), m ? m[1] : 'utf-8'); } catch { return v; } };
    if (ext != null) return rfc2231(str(ext), true);
    if (conts.length) { const first = conts[0].endsWith('*'); const joined = conts.map((k) => str(params[k])).join(''); return first ? rfc2231(joined, true) : joined; }
    return params[key] != null ? decodeWords(str(params[key])) : '';
  };
  return (from(dispParams, 'filename') || from(typeParams, 'name')).replace(/[\r\n\0]+/g, ' ').trim();
}
/** Minimal HTML → text for a received message (display only; the outgoing allowlist lives in html.js). */
export function receivedHtmlToText(html) {
  return str(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
}
/**
 * One message (a Buffer or string) → { headers, type, text, html, parts, embedded: [parsed message/rfc822],
 * reportHeaders: [parsed text/rfc822-headers], reports: [{ type, groups }] (delivery-status, feedback-report),
 * attachments: [{ n, name, type, size }] }. `keepData` keeps each attachment's decoded bytes as `data`.
 */
export function parseMessage(buf, depth = 0, { keepData = false } = {}) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(str(buf), 'utf8');
  const { head, body } = splitHead(b);
  const headers = parseHeaders(head);
  const out = { headers, type: parseContentType(headers.get('content-type') || 'text/plain'), text: '', html: '', parts: [], embedded: [], reportHeaders: [], reports: [], attachments: [] };
  const walk = (hdrs, raw, d) => {
    const ct = parseContentType(hdrs.get('content-type') || 'text/plain');
    const cte = str(hdrs.get('content-transfer-encoding')).trim().toLowerCase();
    if (ct.type.startsWith('multipart/') && ct.params.boundary && d < 8) {
      const bnd = '--' + ct.params.boundary, s = raw.toString('latin1');
      const chunks = s.split(new RegExp(`(?:^|\\r?\\n)${bnd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*(?=\\r?\\n|$)`));
      for (const c of chunks.slice(1)) {
        const cc = c.replace(/^\r?\n/, '');
        if (!cc.trim()) continue;
        const sp = splitHead(Buffer.from(cc, 'latin1'));
        walk(parseHeaders(sp.head), sp.body, d + 1);
      }
      return;
    }
    let data = raw;
    if (cte === 'base64') data = Buffer.from(raw.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
    else if (cte === 'quoted-printable') data = qpDecode(raw.toString('latin1'));
    if (ct.type === 'message/rfc822' && d < 4) { out.embedded.push(parseMessage(data, depth + 1)); return; }
    if (ct.type === 'text/rfc822-headers') { out.reportHeaders.push(parseHeaders(data.toString('latin1'))); return; }
    if (ct.type === 'message/delivery-status' || ct.type === 'message/feedback-report' || ct.type === 'message/global-delivery-status') {
      const groups = data.toString('utf8').replace(/\r\n/g, '\n').split(/\n\s*\n/).map((g) => parseHeaders(g)).filter((g) => g.list.length);
      out.reports.push({ type: ct.type, groups }); return;
    }
    const dispRaw = str(hdrs.get('content-disposition')), disp = dispRaw.toLowerCase();
    const name = partFileName(parseContentType(dispRaw).params, ct.params);
    const isText = ct.type === 'text/plain' || ct.type === 'text/html';
    const part = { type: ct.type, attachment: /^attachment/.test(disp) || (!!name && !/^inline/.test(disp) && !isText), size: data.length, ...(name ? { name } : {}) };
    if (ct.type === 'text/plain' && !part.attachment) { part.text = decodeCharset(data, ct.params.charset); if (!out.text) out.text = part.text; }
    else if (ct.type === 'text/html' && !part.attachment) { part.html = decodeCharset(data, ct.params.charset); if (!out.html) out.html = part.html; }
    if (part.attachment) out.attachments.push({ n: out.attachments.length, name: name || `attachment-${out.attachments.length + 1}`, type: ct.type, size: data.length, ...(keepData ? { data } : {}) });
    out.parts.push(part);
  };
  walk(headers, body, depth);
  if (!out.text && out.html) out.text = receivedHtmlToText(out.html);
  return out;
}
/** The new words of a reply: everything above the quoted original ("On … wrote:", "-----Original Message-----", ">" lines). */
export function replyTextOf(text) {
  const lines = str(text).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*>/.test(l)) break;
    if (/^\s*-{2,}\s*original message\s*-{2,}/i.test(l) || /^\s*_{5,}\s*$/.test(l)) break;
    if (/^\s*(on|le|am|el|il|em|op)\b.{0,200}(wrote|écrit|schrieb|escribió|scritto|escreveu|schreef)\s*:?\s*$/i.test(l)) break;
    if (/^\s*on .{0,200}$/i.test(l) && /wrote:\s*$/i.test(lines[i + 1] || '')) break;
    if (/^\s*from:\s.+/i.test(l) && /^\s*(sent|date):\s/i.test(lines[i + 1] || '')) break;
    out.push(l);
  }
  return out.join('\n').trim();
}
/** Every <message-id> in a header value (In-Reply-To, References). */
export const messageIdsIn = (v) => [...str(v).matchAll(/<([^<>\s]+)>/g)].map((m) => `<${m[1]}>`);
/** The first address in a From / To style header, lower-cased. */
export function firstAddress(v) { const m = /<([^<>\s]+@[^<>\s]+)>/.exec(str(v)) || /([^\s<>"',;:]+@[^\s<>"',;:]+)/.exec(str(v)); return m ? m[1].toLowerCase() : ''; }
