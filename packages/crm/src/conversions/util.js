import { createHash } from 'node:crypto';

/** SHA-256 of a UTF-8 string as lowercase hex. */
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
/** True when `s` already is a 64-character hex digest (never hashed twice). */
export const isHex64 = (s) => /^[a-f0-9]{64}$/i.test(String(s == null ? '' : s).trim());
/** The common email normalisation: trimmed, lowercased. Platforms that publish a stricter rule apply their own. */
export const normEmail = (e) => String(e || '').trim().toLowerCase();
export const hashOrKeep = (v, norm) => (isHex64(v) ? String(v).trim().toLowerCase() : sha256(norm(v)));

/** E.164 or null. A number without a country code (a leading + or 00) is never guessed. */
export function e164(p) {
  const raw = String(p || '').trim(); if (!raw) return null;
  const d = raw.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) { const n = d.slice(1).replace(/\D/g, ''); return n.length >= 8 && n.length <= 15 ? `+${n}` : null; }
  if (d.startsWith('00')) { const n = d.slice(2); return n.length >= 8 && n.length <= 15 ? `+${n}` : null; }
  return null;
}

const ZERO_DEC = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DEC = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);
/** Major units → integer minor units for the currency (rounded, never truncated: 24.99 * 100 is 2498.9999…). */
export const toMinor = (value, cur) => Math.round(Number(value) * (ZERO_DEC.has(String(cur).toUpperCase()) ? 1 : THREE_DEC.has(String(cur).toUpperCase()) ? 1000 : 100));
/** Minor units → major units with the currency's own decimals; null when unreadable. */
export const fromMinor = (minor, cur) => (minor == null || minor === '' || !Number.isFinite(Number(minor)) || !/^[A-Z]{3}$/.test(String(cur)) ? null : Math.round((Number(minor) / toMinor(1, cur)) * 1000) / 1000);

/** Unix seconds from seconds, ms, ISO or a Date. Empty → now. null when unreadable. */
export function toSeconds(v, now = Date.now()) {
  if (v == null || v === '') return Math.floor(now / 1000);
  if (v instanceof Date) return Math.floor(v.getTime() / 1000);
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) { const n = Number(v); return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n); }
  const t = Date.parse(String(v)); return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

/** A Cookie header → {name: rawValue}; the first occurrence of a name wins. */
export function parseCookieHeader(h = '') {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    if (k && !(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

/** Never let a credential reach a message: each secret, and anything shaped like a bearer token, is cut out. */
export function scrubSecrets(text, secrets = []) {
  let s = String(text ?? '');
  for (const k of secrets.filter((x) => x && String(x).length >= 6)) s = s.split(String(k)).join('[hidden]');
  return s.replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, '$1 [hidden]').replace(/access_token=[^&\s"]+/g, 'access_token=[hidden]').replace(/\s+/g, ' ').trim().slice(0, 600);
}

/** An Error carrying an HTTP-ish status and extra fields. */
export function conversionError(message, status = 400, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

export const lowerKeys = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toLowerCase(), v]));
export function urlParams(u) { try { const x = new URL(String(u)); return Object.fromEntries([...x.searchParams.entries()]); } catch { return {}; } }
export const hostOf = (u) => { try { return new URL(String(u)).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

/** The query parameters a stored URL keeps: UTMs and ad click ids. Everything else a page carries can hold anything. */
export const URL_KEEP = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'twclid', 'msclkid', 'li_fat_id', 'epik', 'rdt_cid', 'sccid', 'ScCid', 'oppref', 'aleid', 'alart', 'axwrt', 'tblci', 'ob_click_id', 'irclickid', 'awc', 'dclid']);
/** A URL kept as origin + path + attribution parameters only. */
export function stripUrl(u) {
  if (!u) return null;
  try { const x = new URL(String(u)); const keep = [...x.searchParams.entries()].filter(([k]) => URL_KEEP.has(k)); const q = new URLSearchParams(keep).toString(); return `${x.origin}${x.pathname}${q ? `?${q}` : ''}`; } catch { return null; }
}
