import { str, fail } from './util.js';

const ADDR_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** A lower-cased, validated address, or '' when it is not one we will send to. */
export function normEmail(v) {
  const s = str(v).trim().toLowerCase();
  if (!s || s.length > 254 || /[\r\n\0]/.test(s)) return '';
  return ADDR_RE.test(s) ? s : '';
}
export const cleanName = (v) => str(v).replace(/[\r\n\0]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

/** "Ann Lee <ann@example.com>", "ann@example.com" or {email,name} → {email,name} | null. */
export function parseAddress(v) {
  if (v && typeof v === 'object') { const email = normEmail(v.email ?? v.address); return email ? { email, name: cleanName(v.name) } : null; }
  const s = str(v).trim();
  const m = /^(.*)<([^<>]+)>\s*$/.exec(s);
  if (m) { const email = normEmail(m[2]); return email ? { email, name: cleanName(m[1].replace(/^"|"$/g, '').replace(/"\s*$/, '')) } : null; }
  const email = normEmail(s);
  return email ? { email, name: '' } : null;
}

export function splitAddressText(text) {
  const out = []; let cur = '', q = false, a = false;
  for (const ch of str(text)) {
    if (ch === '"') q = !q; else if (ch === '<' && !q) a = true; else if (ch === '>' && !q) a = false;
    if ((ch === ',' || ch === ';') && !q && !a) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/** A to/cc/bcc argument (one value, an array, or a comma/semicolon list) → { ok, list } | { ok:false, error }. De-duplicated. */
export function parseAddressList(v, field = 'to') {
  const raw = Array.isArray(v) ? v : (v == null || v === '' ? [] : (typeof v === 'string' ? splitAddressText(v) : [v]));
  const list = [], bad = [], seen = new Set();
  for (const r of raw) {
    if (typeof r === 'string' && !r.trim()) continue;
    const a = parseAddress(r);
    if (!a) { bad.push(typeof r === 'string' ? r.trim().slice(0, 80) : JSON.stringify(r).slice(0, 80)); continue; }
    if (seen.has(a.email)) continue;
    seen.add(a.email); list.push(a);
  }
  if (bad.length) return fail(`${field} has ${bad.length === 1 ? 'an address' : 'addresses'} that cannot be sent to: ${bad.slice(0, 5).join(', ')}. Nothing was sent.`);
  return { ok: true, list };
}

export const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047 "B" encoded-words, each at most 75 characters, split on character boundaries and folded. ASCII passes through. */
export function encodeHeaderText(s) {
  const v = str(s).replace(/[\r\n\0]+/g, ' ');
  if (isAscii(v)) return v;
  const words = []; let cur = '';
  for (const ch of v) { if (Buffer.byteLength(cur + ch, 'utf8') > 39) { words.push(cur); cur = ''; } cur += ch; }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}

/** {email,name} → `"Name" <email>` (or an encoded name), `email` when there is no name, '' when the address is bad. */
export function formatAddress(a) {
  const p = typeof a === 'string' ? parseAddress(a) : a;
  const email = normEmail(p?.email); if (!email) return '';
  const name = cleanName(p?.name);
  if (!name) return email;
  return `${isAscii(name) ? `"${name.replace(/["\\]/g, '')}"` : encodeHeaderText(name)} <${email}>`;
}
