import { createHash } from 'node:crypto';


export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const isHashed = (s) => /^[a-f0-9]{64}$/i.test(String(s ?? '').trim());

const pass = (v, norm) => {
  if (v == null || String(v).trim() === '') return null;
  if (isHashed(v)) return String(v).trim().toLowerCase();
  const n = norm(String(v));
  return n ? sha256(n) : null;
};

/** Trim + lowercase (most platforms). */
export const hashEmail = (v) => pass(v, (s) => s.trim().toLowerCase());

/** Digits only, leading zeros dropped (country code expected in the number). */
export const hashPhoneDigits = (v) => pass(v, (s) => s.replace(/\D/g, '').replace(/^0+/, ''));

/**
 * Email normalisation for platforms that canonicalise the mailbox: drop dots in the local part
 * and anything after "+", then lowercase.
 */
export const hashEmailCanonical = (v) => pass(v, (s) => {
  const t = s.trim().toLowerCase();
  const at = t.lastIndexOf('@');
  if (at < 1) return t;
  const local = t.slice(0, at).split('+')[0].replace(/\./g, '');
  return `${local}${t.slice(at)}`;
});
