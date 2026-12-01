import { AdsError } from './errors.js';


/** Validate a plain amount. Zero is allowed only when `allowZero`. */
export function checkAmount(amount, { field = 'amount', allowZero = false } = {}) {
  const n = typeof amount === 'string' && amount.trim() !== '' ? Number(amount) : amount;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw new AdsError('validation', `${field} must be a number in the account currency (e.g. 25.50)`, { field });
  }
  if (n < 0 || (!allowZero && n === 0)) {
    throw new AdsError('validation', `${field} must be greater than zero`, { field });
  }
  return n;
}

/** 25.5 -> 2550 (minor units: cents, pence...). */
export const toMinor = (amount, field) => Math.round(checkAmount(amount, { field }) * 100);
export const fromMinor = (v) => (v == null || v === '' ? null : Number(v) / 100);

/** 25.5 -> 25500000 (micros: 1,000,000 = one unit). */
export const toMicros = (amount, field) => Math.round(checkAmount(amount, { field }) * 1e6);
export const fromMicros = (v) => (v == null || v === '' ? null : Number(v) / 1e6);

/** Plain amount rounded to cents, for platforms that take major units. */
export const toMajor = (amount, field) => Math.round(checkAmount(amount, { field }) * 100) / 100;
