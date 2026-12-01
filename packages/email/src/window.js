import { str, fail } from './util.js';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export function validTimeZone(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: str(tz) }); return !!str(tz); } catch { return false; } }
/** Wall-clock parts of an instant in a zone. */
export function zonedParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, dow: DAY_NAMES.indexOf(str(p.weekday).toLowerCase().slice(0, 3)) };
}
/** The instant a wall-clock time names in a zone (a few passes settle a daylight-saving offset change). */
export function zonedToUtc(y, m, d, h, mi, tz) {
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(guess, tz);
    const diff = Date.UTC(y, m - 1, d, h, mi) - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    if (!diff) break;
    guess += diff;
  }
  return guess;
}
const hm = (s) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(str(s).trim()); return m ? (+m[1]) * 60 + (+m[2]) : -1; };
export const WINDOW_DEFAULT = Object.freeze({ days: Object.freeze([1, 2, 3, 4, 5]), start: '09:00', end: '17:00', timeZone: 'UTC' });

/** A window from a caller → { ok, window } | { ok:false, error }. leadTimeZone: read the hours in each lead's own zone. */
export function normWindow(w, { fallbackTimeZone = 'UTC' } = {}) {
  const src = w && typeof w === 'object' ? w : {};
  let days = src.days == null ? [...WINDOW_DEFAULT.days] : (Array.isArray(src.days) ? src.days : [src.days]).map((d) => (typeof d === 'number' ? d : DAY_NAMES.indexOf(str(d).toLowerCase().slice(0, 3))));
  if (!days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return fail('window.days must be days of the week: mon, tue, wed, thu, fri, sat, sun (or 0 to 6, Sunday is 0).');
  days = [...new Set(days)].sort((a, b) => a - b);
  const start = src.start == null ? WINDOW_DEFAULT.start : str(src.start).trim(), end = src.end == null ? WINDOW_DEFAULT.end : str(src.end).trim();
  if (hm(start) < 0 || hm(end) < 0) return fail('window.start and window.end are 24-hour times like "09:00" and "17:00".');
  if (hm(end) <= hm(start)) return fail(`The sending window must end after it starts on the same day; "${start}" to "${end}" does not.`);
  const timeZone = str(src.timeZone || src.timezone || '').trim() || fallbackTimeZone || 'UTC';
  if (!validTimeZone(timeZone)) return fail(`"${timeZone}" is not a time zone. Use a name like "America/New_York" or "Europe/Berlin".`);
  const leadTimeZone = (src.leadTimeZone ?? src.perLeadTimeZone) === true;
  return { ok: true, window: { days, start: start.padStart(5, '0'), end: end.padStart(5, '0'), timeZone, ...(leadTimeZone ? { leadTimeZone: true } : {}) } };
}
/** The first instant at or after `fromMs` that falls inside the window. Bounded: a window always opens within 8 days. */
export function nextSendTime(fromMs, window) {
  const w = window || WINDOW_DEFAULT, s = hm(w.start), e = hm(w.end);
  for (let i = 0; i < 9; i++) {
    const p = zonedParts(fromMs + i * 86400_000, w.timeZone);
    if (!w.days.includes(p.dow)) continue;
    const open = zonedToUtc(p.y, p.m, p.d, Math.floor(s / 60), s % 60, w.timeZone);
    const close = zonedToUtc(p.y, p.m, p.d, Math.floor(e / 60), e % 60, w.timeZone);
    if (i === 0) { if (fromMs < open) return open; if (fromMs < close) return fromMs; continue; }
    return open;
  }
  return fromMs + 8 * 86400_000;
}
export const inWindow = (ms, window) => nextSendTime(ms, window) === ms;
/** The window one enrolment is sent in: the sequence's, in the lead's own zone when the sequence says so (stored on the enrolment as `tz`). */
export const windowFor = (seq, enr) => (seq?.window?.leadTimeZone && enr?.tz && validTimeZone(enr.tz) ? { ...seq.window, timeZone: enr.tz } : (seq?.window || WINDOW_DEFAULT));
