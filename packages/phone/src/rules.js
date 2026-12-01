
import crypto from 'node:crypto';

const str = (v) => String(v ?? '');
export const PHONE_PROVIDERS = Object.freeze(['twilio', 'telnyx']);
export const PHONE_LABEL = Object.freeze({ twilio: 'Twilio', telnyx: 'Telnyx' });
export const PHONE_WEBHOOK_PREFIX = '/phone/webhook/';
export const PHONE_HOOK_KINDS = Object.freeze(['sms', 'status', 'voice', 'dial', 'recording', 'softphone']);


/** A phone number in E.164 (+ then 8–15 digits), or ''. A bare 10-digit number, or 11 digits starting 1, is NANP. */
export function normE164(raw) {
  const s = str(raw).trim();
  if (!s) return '';
  const plus = s.startsWith('+') || s.startsWith('00');
  let d = s.replace(/^00/, '').replace(/[^\d]/g, '');
  if (!plus) { if (d.length === 10) d = `1${d}`; else if (!(d.length === 11 && d.startsWith('1'))) return ''; }
  if (d.length < 8 || d.length > 15 || d.startsWith('0')) return '';
  return `+${d}`;
}
/** The digits of an E.164 number, the form a conversation id uses (ids limited to [A-Za-z0-9_-]). */
export const e164Digits = (e) => str(normE164(e)).replace(/^\+/, '');
export const isNanp = (e) => /^\+1\d{10}$/.test(str(e));

export const STOP_KEYWORDS = Object.freeze(['STOP', 'STOPALL', 'STOP ALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPTOUT', 'OPT OUT', 'OPT-OUT']);
export const START_KEYWORDS = Object.freeze(['START', 'UNSTOP']);
export const START_IF_OPTED_OUT = Object.freeze(['YES']);
export const HELP_KEYWORDS = Object.freeze(['HELP', 'INFO']);
const kwNorm = (t) => str(t).normalize('NFKC').toUpperCase().replace(/[‍️]/g, '').replace(/[.!?,;:'"()’“”*_~]+/g, ' ').replace(/\s+/g, ' ').trim();
/** 'stop' | 'start' | 'help' | 'possible_stop' | null. Exact keywords only for stop/start/help; a SHORT message that
 *  contains an opt-out word ("please stop texting me") is 'possible_stop': flagged on the thread for a person to read. */
export function classifyKeyword(text, { optedOut = false } = {}) {
  const n = kwNorm(text);
  if (!n) return null;
  if (STOP_KEYWORDS.includes(n)) return 'stop';
  if (START_KEYWORDS.includes(n) || (optedOut && START_IF_OPTED_OUT.includes(n))) return 'start';
  if (HELP_KEYWORDS.includes(n)) return 'help';
  const words = n.split(' ');
  if (words.length <= 8 && /\b(STOP|UNSUBSCRIBE|OPT ?OUT|OPTOUT|REVOKE)\b/.test(n)) return 'possible_stop';
  return null;
}

export const CONSENT_SOURCES_HINT = 'where the person gave it: a web form URL, "checkout checkbox", "texted JOIN to the number", "paper form at the store"';
/** A consent record from a caller. { ok, record } or { ok:false, error }. */
export function normConsent(input = {}, now = Date.now()) {
  const i = input && typeof input === 'object' ? input : {};
  const phone = normE164(i.phone || i.to || i.number);
  if (!phone) return { ok: false, error: `"${str(i.phone || i.to).slice(0, 40) || '(empty)'}" is not a phone number. Use the international form, e.g. +14155550123.` };
  const source = str(i.source).replace(/\s+/g, ' ').trim();
  if (!source) return { ok: false, error: `Say where ${phone} gave consent (source): ${CONSENT_SOURCES_HINT}.` };
  if (source.length > 300) return { ok: false, error: 'source is at most 300 characters.' };
  const atRaw = i.at || i.consentedAt;
  const at = atRaw ? Date.parse(str(atRaw)) : Number(now);
  if (!Number.isFinite(at)) return { ok: false, error: `consentedAt "${str(atRaw).slice(0, 40)}" is not a date.` };
  if (at > Number(now) + 5 * 60_000) return { ok: false, error: 'consentedAt is in the future.' };
  const wording = str(i.wording).replace(/\s+/g, ' ').trim().slice(0, 1000);
  return { ok: true, phone, record: { source, at, ...(wording ? { wording } : {}), marketing: i.marketing !== false, ...(i.aiVoice === true ? { aiVoice: true } : {}), ...(i.by ? { by: str(i.by).slice(0, 120) } : {}), recordedAt: Number(now) } };
}
const cmap = (m) => (m && typeof m === 'object' && !Array.isArray(m) ? m : {});
export function consentOf(map, phone) { return cmap(map)[normE164(phone)] || null; }
export const isOptedOut = (map, phone) => !!consentOf(map, phone)?.optOut;
/** Record consent. A number that opted out stays opted out: only the person's own START lifts it. Returns a NEW map. */
export function withConsent(map, phone, record) {
  const p = normE164(phone); if (!p) return cmap(map);
  const prev = cmap(map)[p] || {};
  return { ...cmap(map), [p]: { ...prev, consent: record } };
}
export function withoutConsent(map, phone) {
  const p = normE164(phone); const prev = cmap(map)[p]; if (!prev) return cmap(map);
  const { consent, ...rest } = prev; const next = { ...cmap(map) };
  if (Object.keys(rest).length) next[p] = rest; else delete next[p];
  return next;
}
/** A keyword the person sent (or an opt-out the provider reported, or one the customer entered by hand). */
export function applyOptEvent(map, phone, kind, { now = Date.now(), via = 'keyword', keyword = '' } = {}) {
  const p = normE164(phone); if (!p) return cmap(map);
  const prev = cmap(map)[p] || {};
  if (kind === 'stop') return { ...cmap(map), [p]: { ...prev, optOut: { at: Number(now), via, ...(keyword ? { keyword: str(keyword).slice(0, 40) } : {}) } } };
  if (kind === 'start') { const { optOut, possibleStopAt, ...rest } = prev; return { ...cmap(map), [p]: { ...rest, ...(optOut ? { optedBackInAt: Number(now) } : {}) } }; }
  if (kind === 'possible_stop') return { ...cmap(map), [p]: { ...prev, possibleStopAt: Number(now) } };
  return cmap(map);
}
/** Rows for a listing, newest event first. */
export function consentRows(map, { optedOutOnly = false } = {}) {
  return Object.entries(cmap(map)).map(([phone, r]) => ({ phone,
    ...(r.consent ? { consent: { source: r.consent.source, at: new Date(r.consent.at).toISOString(), marketing: r.consent.marketing !== false, ...(r.consent.wording ? { wording: r.consent.wording } : {}), ...(r.consent.aiVoice ? { aiVoice: true } : {}) } } : {}),
    ...(r.optOut ? { optedOut: true, optedOutAt: new Date(r.optOut.at).toISOString(), via: r.optOut.via, ...(r.optOut.keyword ? { keyword: r.optOut.keyword } : {}) } : { optedOut: false }),
    ...(r.possibleStopAt ? { possibleStopAt: new Date(r.possibleStopAt).toISOString() } : {}),
    ...(r.optedBackInAt && !r.optOut ? { optedBackInAt: new Date(r.optedBackInAt).toISOString() } : {}),
    _t: Math.max(Number(r.optOut?.at) || 0, Number(r.consent?.at) || 0, Number(r.possibleStopAt) || 0, Number(r.optedBackInAt) || 0) }))
    .filter((r) => !optedOutOnly || r.optedOut).sort((a, b) => b._t - a._t).map(({ _t, ...r }) => r);
}

export const COMPLIANCE_DEFAULTS = Object.freeze({ quietHours: false, quietStart: 8, quietEnd: 20, optOutList: false, consentCheck: false });
/** The connection's switches, filled with the defaults. */
export function phoneCompliance(cfg = {}) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const h = (v, d) => (v != null && v !== '' && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 24 ? Number(v) : d);
  return { quietHours: c.quietHours === true, quietStart: h(c.quietStart, 8), quietEnd: h(c.quietEnd, 20), optOutList: c.optOutList === true, consentCheck: c.consentCheck === true };
}
/** A switch change from a caller. { ok, patch } or { ok:false, error }. `cur` is the connection's current switches. */
export function compliancePatch(input = {}, cur = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const k of ['quietHours', 'optOutList', 'consentCheck']) if (i[k] !== undefined) { if (typeof i[k] !== 'boolean') return { ok: false, error: `${k} is true or false.` }; out[k] = i[k]; }
  for (const k of ['quietStart', 'quietEnd']) if (i[k] !== undefined) { const n = Number(i[k]); if (!Number.isInteger(n) || n < 0 || n > 24) return { ok: false, error: `${k} is an hour from 0 to 24.` }; out[k] = n; }
  if (!Object.keys(out).length) return { ok: false, error: 'Nothing to change: pass quietHours, quietStart, quietEnd, optOutList or consentCheck.' };
  const c = phoneCompliance({ ...cur, ...out });
  if (c.quietStart >= c.quietEnd) return { ok: false, error: 'quietStart must be earlier than quietEnd (the hours sending is allowed, e.g. 8 and 20).' };
  return { ok: true, patch: out };
}

const Z = { E: 'America/New_York', C: 'America/Chicago', M: 'America/Denver', AZ: 'America/Phoenix', P: 'America/Los_Angeles', AK: 'America/Anchorage', HI: 'Pacific/Honolulu',
  AT: 'America/Halifax', NL: 'America/St_Johns', SK: 'America/Regina', ED: 'America/Edmonton', VA: 'America/Vancouver', TO: 'America/Toronto', MB: 'America/Winnipeg', MT: 'America/Montreal' };
const NANP_BY_ZONE = {
  E: '201 202 203 207 212 215 216 220 223 227 229 231 234 239 240 248 252 260 267 269 272 276 283 301 302 304 305 313 315 317 321 326 330 332 336 339 347 351 352 363 380 386 401 404 407 410 412 413 419 423 434 436 440 443 445 448 463 470 472 475 478 484 502 508 513 516 517 518 540 551 561 567 570 571 574 582 585 586 603 606 607 609 610 614 616 617 624 631 640 646 656 667 678 679 680 681 689 703 704 706 716 717 718 724 727 732 734 740 743 754 757 762 765 770 771 772 774 781 786 802 803 804 810 813 814 826 828 835 838 839 843 845 848 854 856 857 859 860 862 863 864 865 878 904 906 908 910 912 914 917 919 929 934 937 941 943 947 948 954 959 973 978 980 984 989',
  C: '205 210 214 217 218 219 224 225 228 235 251 254 256 262 270 274 281 308 309 312 314 316 318 319 320 325 327 331 334 337 346 353 361 364 402 405 409 414 417 430 432 447 464 469 479 483 501 504 507 512 515 531 534 539 557 563 572 573 580 601 605 608 612 615 618 620 629 630 636 641 651 659 660 662 682 701 708 712 713 715 726 730 731 737 763 769 773 779 785 806 812 815 816 817 830 832 847 850 861 870 872 901 903 913 918 920 930 931 936 938 940 945 952 956 972 975 979 985',
  M: '208 303 307 385 406 435 505 575 719 720 801 915 970 983 986',
  AZ: '480 520 602 623 928',
  P: '206 209 213 253 279 310 323 341 350 357 360 369 408 415 424 425 442 458 503 509 510 530 541 559 562 564 619 626 628 650 657 661 669 702 707 714 725 747 760 775 805 818 820 831 840 858 909 916 925 949 951 971',
  AK: '907', HI: '808',
  TO: '226 249 289 343 365 382 416 437 519 548 613 647 683 705 742 753 807 905 942',
  MT: '263 354 367 418 438 450 468 514 579 581 819 873',
  MB: '204 431 584', SK: '306 474 639', ED: '368 403 587 780 825 867', VA: '236 250 604 672 778', AT: '428 506 782 902', NL: '709 879',
};
const NANP_OTHER = { 787: 'America/Puerto_Rico', 939: 'America/Puerto_Rico', 340: 'America/St_Thomas', 671: 'Pacific/Guam', 670: 'Pacific/Saipan', 684: 'Pacific/Pago_Pago',
  242: 'America/Nassau', 246: 'America/Barbados', 264: 'America/Anguilla', 268: 'America/Antigua', 284: 'America/Tortola', 345: 'America/Cayman', 441: 'Atlantic/Bermuda', 473: 'America/Grenada',
  649: 'America/Grand_Turk', 658: 'America/Jamaica', 876: 'America/Jamaica', 664: 'America/Montserrat', 721: 'America/Lower_Princes', 758: 'America/St_Lucia', 767: 'America/Dominica', 784: 'America/St_Vincent',
  809: 'America/Santo_Domingo', 829: 'America/Santo_Domingo', 849: 'America/Santo_Domingo', 868: 'America/Port_of_Spain', 869: 'America/St_Kitts' };
export const NANP_ZONES = Object.freeze(Object.assign({}, ...Object.entries(NANP_BY_ZONE).map(([z, codes]) => Object.fromEntries(codes.split(' ').map((c) => [c, Z[z]]))), NANP_OTHER));
const COUNTRY_ZONES_BASE = ({ 44: 'Europe/London', 353: 'Europe/Dublin', 33: 'Europe/Paris', 49: 'Europe/Berlin', 34: 'Europe/Madrid', 39: 'Europe/Rome', 31: 'Europe/Amsterdam',
  32: 'Europe/Brussels', 41: 'Europe/Zurich', 43: 'Europe/Vienna', 45: 'Europe/Copenhagen', 46: 'Europe/Stockholm', 47: 'Europe/Oslo', 48: 'Europe/Warsaw', 351: 'Europe/Lisbon', 358: 'Europe/Helsinki',
  30: 'Europe/Athens', 420: 'Europe/Prague', 36: 'Europe/Budapest', 40: 'Europe/Bucharest', 64: 'Pacific/Auckland', 65: 'Asia/Singapore', 852: 'Asia/Hong_Kong', 81: 'Asia/Tokyo', 82: 'Asia/Seoul',
  91: 'Asia/Kolkata', 972: 'Asia/Jerusalem', 971: 'Asia/Dubai', 27: 'Africa/Johannesburg', 234: 'Africa/Lagos', 254: 'Africa/Nairobi', 63: 'Asia/Manila', 66: 'Asia/Bangkok', 60: 'Asia/Kuala_Lumpur',
  84: 'Asia/Ho_Chi_Minh', 886: 'Asia/Taipei', 90: 'Europe/Istanbul', 966: 'Asia/Riyadh', 20: 'Africa/Cairo', 57: 'America/Bogota', 51: 'America/Lima', 56: 'America/Santiago', 54: 'America/Argentina/Buenos_Aires' });
export const MULTI_ZONE_COUNTRIES = Object.freeze({
  61: ['Australia/Sydney', 'Australia/Brisbane', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth'],
  55: ['America/Noronha', 'America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco'],
  52: ['America/Cancun', 'America/Mexico_City', 'America/Mazatlan', 'America/Tijuana'],
  7: ['Asia/Kamchatka', 'Asia/Vladivostok', 'Asia/Yekaterinburg', 'Europe/Moscow', 'Europe/Kaliningrad'],
  62: ['Asia/Jayapura', 'Asia/Makassar', 'Asia/Jakarta'],
  243: ['Africa/Lubumbashi', 'Africa/Kinshasa'],
  593: ['America/Guayaquil', 'Pacific/Galapagos'],
  351: ['Europe/Lisbon', 'Atlantic/Azores'],
});
Object.assign(COUNTRY_ZONES_BASE, {
  86: 'Asia/Shanghai', 92: 'Asia/Karachi', 880: 'Asia/Dhaka', 94: 'Asia/Colombo', 977: 'Asia/Kathmandu', 95: 'Asia/Yangon', 98: 'Asia/Tehran', 964: 'Asia/Baghdad', 962: 'Asia/Amman', 961: 'Asia/Beirut',
  965: 'Asia/Kuwait', 974: 'Asia/Qatar', 968: 'Asia/Muscat', 973: 'Asia/Bahrain', 93: 'Asia/Kabul', 855: 'Asia/Phnom_Penh', 856: 'Asia/Vientiane', 976: 'Asia/Ulaanbaatar', 998: 'Asia/Tashkent', 995: 'Asia/Tbilisi',
  374: 'Asia/Yerevan', 994: 'Asia/Baku', 380: 'Europe/Kyiv', 375: 'Europe/Minsk', 381: 'Europe/Belgrade', 385: 'Europe/Zagreb', 386: 'Europe/Ljubljana', 421: 'Europe/Bratislava', 359: 'Europe/Sofia',
  370: 'Europe/Vilnius', 371: 'Europe/Riga', 372: 'Europe/Tallinn', 354: 'Atlantic/Reykjavik', 352: 'Europe/Luxembourg', 356: 'Europe/Malta', 357: 'Asia/Nicosia', 355: 'Europe/Tirane', 373: 'Europe/Chisinau',
  212: 'Africa/Casablanca', 213: 'Africa/Algiers', 216: 'Africa/Tunis', 233: 'Africa/Accra', 255: 'Africa/Dar_es_Salaam', 256: 'Africa/Kampala', 251: 'Africa/Addis_Ababa', 250: 'Africa/Kigali',
  58: 'America/Caracas', 591: 'America/La_Paz', 595: 'America/Asuncion', 598: 'America/Montevideo', 53: 'America/Havana', 509: 'America/Port-au-Prince', 502: 'America/Guatemala', 503: 'America/El_Salvador',
  504: 'America/Tegucigalpa', 505: 'America/Managua', 506: 'America/Costa_Rica', 507: 'America/Panama', 679: 'Pacific/Fiji',
});
export const COUNTRY_ZONES = Object.freeze({ ...COUNTRY_ZONES_BASE });
const validZone = (z) => { try { new Intl.DateTimeFormat('en-US', { timeZone: str(z) }); return !!str(z); } catch { return false; } };
/** Every IANA zone a number could be in (east to west), or [] when it cannot be told from the number. */
export function recipientZones(phone, override = '') {
  if (override && validZone(override)) return [str(override)];
  const p = normE164(phone); if (!p) return [];
  const d = p.slice(1);
  if (d.startsWith('1')) { const z = NANP_ZONES[d.slice(1, 4)]; return z ? [z] : []; }
  for (const n of [3, 2, 1]) { const k = d.slice(0, n); if (MULTI_ZONE_COUNTRIES[k]) return [...MULTI_ZONE_COUNTRIES[k]]; if (COUNTRY_ZONES[k]) return [COUNTRY_ZONES[k]]; }
  return [];
}
/** The IANA zone a number is in, or null when it cannot be told. For a country with several zones, the easternmost (the one whose allowed window ends first). */
export function recipientZone(phone, override = '') { return recipientZones(phone, override)[0] || null; }
/** Local hour + minute in a zone. */
export function localClock(zone, now = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date(Number(now)));
  const g = (t) => parts.find((x) => x.type === t)?.value || '';
  return { hour: Number(g('hour')) % 24, minute: Number(g('minute')), weekday: g('weekday'), text: `${g('weekday')} ${g('hour')}:${g('minute')}` };
}
/** Whether a send may go now under quiet hours. { ok, zone, local, nextAllowedAt, reason } */
export function quietHoursVerdict({ to, now = Date.now(), start = 8, end = 20, zone: override = '' } = {}) {
  const zones = recipientZones(to, override);
  const zone = zones[0];
  if (!zone) return { ok: true, zone: null, unknown: true, note: `The local time of ${normE164(to) || to} cannot be told from the number, so quiet hours were not checked (pass recipientTimezone, e.g. Australia/Sydney).` };
  const inside = (t) => zones.every((z) => { const k = localClock(z, t); const m = k.hour * 60 + k.minute; return m >= start * 60 && m < end * 60; });
  const c = localClock(zone, now);
  const multi = zones.length > 1 ? { zones } : {};
  if (inside(now)) return { ok: true, zone, local: c.text, ...multi };
  let t = Number(now) - (Number(now) % 300_000) + 300_000;
  for (let i = 0; i < 576 && !inside(t); i++, t += 300_000);
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  return { ok: false, zone, local: c.text, ...multi, nextAllowedAt: new Date(t).toISOString(), reason: 'quiet_hours',
    note: `It is ${c.text} for ${normE164(to)} (${zones.length > 1 ? `${zones.join(', ')}; the number does not say which, so every zone must be inside the hours` : zone}), outside the sending hours ${hh(start)}–${hh(end)} in the recipient's own time. Send after ${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC (sendAt), or turn quiet hours off for this connection.` };
}

/**
 * May a text go to `to` now, under the switches this connection turned on? With every switch off (the default) the
 * only refusal is a number that is not a phone number. `lastInboundAt` is the person's newest message to this
 * connection (ms), if any.
 */
export function sendVerdict({ to, consentMap = {}, settings = {}, now = Date.now(), lastInboundAt = 0, recipientTimezone = '', sendAt = 0 } = {}) {
  const phone = normE164(to);
  if (!phone) return { ok: false, phone: '', reason: 'bad_number', note: `"${str(to).slice(0, 40)}" is not a phone number. Use the international form, e.g. +14155550123.` };
  const s = phoneCompliance(settings);
  const rec = consentOf(consentMap, phone);
  const notes = [];
  if (s.optOutList && rec?.optOut) return { ok: false, phone, reason: 'opted_out', note: `${phone} is on this brand's opt-out list (${rec.optOut.via === 'keyword' ? `texted ${rec.optOut.keyword || 'STOP'}` : 'added by hand'} on ${new Date(rec.optOut.at).toISOString().slice(0, 10)}), so it was skipped. The opt-out list is on for this connection (optOutList).` };
  const replying = Number(lastInboundAt) > 0 && Number(now) - Number(lastInboundAt) < 24 * 3600_000;
  if (s.consentCheck && !rec?.consent && !replying) notes.push(`No consent record for ${phone}.`);
  let quiet = null;
  if (s.quietHours && !replying) {
    quiet = quietHoursVerdict({ to: phone, now: Number(sendAt) > Number(now) ? Number(sendAt) : now, start: s.quietStart, end: s.quietEnd, zone: recipientTimezone });
    if (!quiet.ok) return { ok: false, phone, reason: 'quiet_hours', note: quiet.note, nextAllowedAt: quiet.nextAllowedAt, notes };
    if (quiet.unknown) notes.push(quiet.note);
  }
  return { ok: true, phone, notes, ...(quiet?.zone ? { recipientZone: quiet.zone, recipientLocal: quiet.local } : {}), replying };
}

const GSM_BASIC = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';
export function smsSegments(text) {
  const t = str(text);
  let septets = 0, gsm = true;
  for (const ch of t) { if (GSM_BASIC.includes(ch)) septets += 1; else if (GSM_EXT.includes(ch)) septets += 2; else { gsm = false; break; } }
  if (gsm) return { encoding: 'GSM-7', chars: septets, segments: septets <= 160 ? (septets ? 1 : 0) : Math.ceil(septets / 153) };
  const units = [...t].reduce((n, ch) => n + (ch.codePointAt(0) > 0xffff ? 2 : 1), 0);
  return { encoding: 'UCS-2', chars: units, segments: units <= 70 ? 1 : Math.ceil(units / 67) };
}
export const SMS_TEXT_MAX = 1600;
export const MMS_MEDIA_MAX = 10;

/**
 * X-Twilio-Signature: HMAC-SHA1 under the account Auth Token over the full URL Twilio called followed by every POST
 * parameter, sorted by name, each name immediately followed by its value; base64 (twilio.com/docs/usage/webhooks/
 * webhooks-security; the algorithm the Twilio helper libraries' validateRequest implements). A repeated
 * name contributes each of its values in order.
 */
export function twilioSignature(authToken, url, params = {}) {
  const data = str(url) + Object.keys(params || {}).sort().map((k) => (Array.isArray(params[k]) ? params[k].map((v) => k + str(v)).join('') : k + str(params[k]))).join('');
  return crypto.createHmac('sha1', str(authToken)).update(Buffer.from(data, 'utf8')).digest('base64');
}
export function twilioSignatureValid(authToken, url, params, signature) {
  if (!authToken || !signature) return false;
  const a = Buffer.from(twilioSignature(authToken, url, params)), b = Buffer.from(str(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/**
 * Telnyx: headers telnyx-signature-ed25519 (base64) and telnyx-timestamp; Ed25519 over `${timestamp}|${raw body}`
 * under the account's public key (Mission Control ▸ Keys & Credentials ▸ Public Key; not readable over the API), and a
 * timestamp older than 5 minutes is refused (developers.telnyx.com/docs/messaging/messages/receiving-webhooks). `publicKey` is the base64 of the 32-byte key.
 */
export function telnyxSignatureValid(publicKey, rawBody, signature, timestamp, now = Date.now()) {
  try {
    const raw = Buffer.from(str(publicKey).trim(), 'base64');
    if (raw.length !== 32 || !signature || !timestamp) return false;
    if (Math.abs(Number(now) / 1000 - Number(timestamp)) > 300) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.concat([Buffer.from(`${timestamp}|`), Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(str(rawBody))]), key, Buffer.from(str(signature), 'base64'));
  } catch { return false; }
}
export const telnyxPublicKeyValid = (k) => { try { return Buffer.from(str(k).trim(), 'base64').length === 32; } catch { return false; } };

const xml = (s) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Where calls to a number go: { kind:'phone', to } | { kind:'sip', uri } | { kind:'stream', url } | null. */
export function normCallTarget(raw, provider = 'twilio') {
  const s = str(raw).trim();
  if (!s) return { ok: true, target: null };
  if (/^(browser|softphone)$/i.test(s)) return provider === 'twilio' ? { ok: true, target: { kind: 'client' } } : { ok: false, error: 'On Telnyx a number rings the browser softphone when the number is put on the softphone credential connection (ringNumbers).' };
  if (/^sips?:[^\s<>"]{3,250}$/i.test(s)) return { ok: true, target: { kind: 'sip', uri: s } };
  if (/^wss:\/\/[^\s<>"]{3,500}$/i.test(s)) {
    if (provider !== 'twilio') return { ok: false, error: 'A wss:// media stream is supported on Twilio numbers. On Telnyx, give the voice agent\'s SIP address (sip:…), which Vapi, Retell and ElevenLabs each provide.' };
    if (/\?/.test(s)) return { ok: false, error: 'Twilio refuses a query string on a stream URL. Give the wss:// address without "?…".' };
    return { ok: true, target: { kind: 'stream', url: s } };
  }
  const p = normE164(s);
  if (p) return { ok: true, target: { kind: 'phone', to: p } };
  return { ok: false, error: `"${s.slice(0, 60)}" is not somewhere a call can go. Give a phone number (+14155550123), a SIP address (sip:agent@example.com) or, on Twilio, a wss:// media stream.` };
}
export function describeTarget(t) {
  if (!t) return 'not forwarded (calls are declined as busy)';
  return t.kind === 'phone' ? `forwarded to ${t.to}` : t.kind === 'client' ? 'rung in the browser softphone' : t.kind === 'sip' ? `sent to the voice agent at ${t.uri}` : `streamed to ${t.url}`;
}
/** The answer to an inbound call. `actionUrl` hears how the forwarded leg ended (missed-call text-back, call log). */
const timeLimitAttr = (t) => (Number(t) > 0 ? [`timeLimit="${Math.max(30, Math.min(14400, Math.floor(Number(t))))}"`] : []);
export function inboundCallTwiml({ target = null, record = false, timeout = 20, actionUrl = '', recordingUrl = '', callerId = '', timeLimit = 0 } = {}) {
  if (!target) return '<?xml version="1.0" encoding="UTF-8"?><Response><Reject reason="busy"/></Response>';
  if (target.kind === 'stream') return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${xml(target.url)}"/></Connect></Response>`;
  const attrs = [`timeout="${Math.min(Math.max(Number(timeout) || 20, 5), 60)}"`, ...(actionUrl ? [`action="${xml(actionUrl)}"`, 'method="POST"'] : []),
    ...(record ? ['record="record-from-answer-dual"', ...(recordingUrl ? [`recordingStatusCallback="${xml(recordingUrl)}"`] : [])] : []), ...(callerId ? [`callerId="${xml(callerId)}"`] : []), ...timeLimitAttr(timeLimit)];
  const noun = target.kind === 'phone' ? `<Number>${xml(target.to)}</Number>` : target.kind === 'client' ? `<Client>${xml(target.identity || '')}</Client>` : `<Sip>${xml(target.uri)}</Sip>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial ${attrs.join(' ')}>${noun}</Dial></Response>`;
}
export const HANGUP_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>';
/** The TwiML of an outbound bridge: the customer's own phone answers first, then the person is dialled. */
export function bridgeTwiml({ to, callerId, record = false, timeLimit = 0 }) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${xml(callerId)}"${record ? ' record="record-from-answer-dual"' : ''}${timeLimitAttr(timeLimit).map((a) => ' ' + a).join('')}><Number>${xml(to)}</Number></Dial></Response>`;
}
/** Twilio DialCallStatus completed, answered, busy, no-answer, failed, canceled (twilio.com/docs/voice/twiml/dial). */
export const MISSED_DIAL_STATUSES = Object.freeze(['busy', 'no-answer', 'failed', 'canceled']);
export const dialWasMissed = (status) => MISSED_DIAL_STATUSES.includes(str(status).toLowerCase());

export function normNumberSettings(input = {}, prev = {}, provider = 'twilio') {
  const i = input && typeof input === 'object' ? input : {};
  const out = { ...(prev && typeof prev === 'object' ? prev : {}) };
  if (i.forwardTo !== undefined) { const t = normCallTarget(i.forwardTo, provider); if (!t.ok) return { ok: false, error: t.error }; if (t.target) out.forwardTo = t.target; else delete out.forwardTo; }
  if (i.record !== undefined) { if (typeof i.record !== 'boolean') return { ok: false, error: 'record is true or false.' }; out.record = i.record; }
  if (i.missedCallText !== undefined) {
    const m = str(i.missedCallText).trim();
    if (m.length > SMS_TEXT_MAX) return { ok: false, error: `missedCallText is ${m.length} characters; the limit is ${SMS_TEXT_MAX}.` };
    if (m) out.missedCallText = m; else delete out.missedCallText;
  }
  if (i.tracking !== undefined) {
    if (i.tracking === null || i.tracking === false) delete out.tracking;
    else {
      const t = i.tracking && typeof i.tracking === 'object' ? i.tracking : { campaign: i.tracking };
      const campaign = str(t.campaign).replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!campaign) return { ok: false, error: 'tracking needs campaign: the name of the ad campaign this number is printed in (e.g. "Spring search ads").' };
      const v = t.callValue == null ? null : Number(t.callValue);
      if (v != null && (!Number.isFinite(v) || v < 0 || v > 1e6)) return { ok: false, error: 'tracking.callValue is what one answered call is worth, a number from 0.' };
      out.tracking = { campaign, ...(t.platform ? { platform: str(t.platform).slice(0, 40) } : {}), ...(t.campaignId ? { campaignId: str(t.campaignId).slice(0, 80) } : {}), ...(v != null ? { callValue: v } : {}) };
    }
  }
  return { ok: true, settings: out };
}
export function describeNumberSettings(s = {}) {
  const VA = { vapi: 'Vapi', retell: 'Retell AI', elevenlabs: 'ElevenLabs' };
  return [s.voiceAgent && (!s.forwardTo || s.forwardTo.kind === 'sip') ? `answered by the ${VA[s.voiceAgent.vendor] || s.voiceAgent.vendor} voice agent ${s.voiceAgent.agentId}` : describeTarget(s.forwardTo || null), s.record ? 'calls recorded' : '', s.missedCallText ? 'a missed call gets a text back' : '', s.tracking ? `tracks calls for "${s.tracking.campaign}"` : ''].filter(Boolean).join('; ');
}

export const CALL_LOG_MAX = 2000;
export function addCall(log, row) {
  const l = Array.isArray(log) ? log.filter(Boolean) : [];
  if (!row || !row.id) return l;
  const i = l.findIndex((x) => x.id === row.id);
  const next = i >= 0 ? l.map((x, j) => (j === i ? { ...x, ...row } : x)) : [...l, row];
  return next.slice(-CALL_LOG_MAX);
}
/** CALL TRACKING: calls per campaign, answered vs missed, minutes, distinct callers, and value (callValue × answered). */
export function callTrackingReport(log, { since = 0, until = Date.now() } = {}) {
  const by = new Map();
  for (const c of Array.isArray(log) ? log : []) {
    if (!c?.tracking?.campaign || !(Number(c.at) >= Number(since) && Number(c.at) <= Number(until))) continue;
    const k = c.tracking.campaign;
    const r = by.get(k) || { campaign: k, platform: c.tracking.platform || null, campaignId: c.tracking.campaignId || null, numbers: new Set(), calls: 0, answered: 0, missed: 0, seconds: 0, callers: new Set(), callValue: c.tracking.callValue ?? null };
    r.calls++; r.numbers.add(c.to); if (c.from) r.callers.add(c.from);
    if (c.missed) r.missed++; else if (c.status === 'completed' || c.answered) { r.answered++; r.seconds += Number(c.duration) || 0; }
    by.set(k, r);
  }
  return [...by.values()].map((r) => ({ campaign: r.campaign, platform: r.platform, campaignId: r.campaignId, numbers: [...r.numbers], calls: r.calls, answered: r.answered, missed: r.missed,
    minutes: Math.round(r.seconds / 6) / 10, uniqueCallers: r.callers.size, ...(r.callValue != null ? { callValue: r.callValue, value: Math.round(r.callValue * r.answered * 100) / 100 } : {}) })).sort((a, b) => b.calls - a.calls);
}

/** account = our number's digits, peer = the person's digits. */
export function smsInboxItem({ id, dir = 'in', ours, theirs, text = '', media = [], at = Date.now(), status = '', via = '', acctKey = '', channel = '' } = {}) {
  const a = /^[A-Za-z0-9_-]{1,64}$/.test(str(acctKey)) ? str(acctKey) : e164Digits(ours), p = e164Digits(theirs);
  if (!id || !a || !p) return null;
  const m = (Array.isArray(media) ? media : []).filter((x) => x && x.url).slice(0, MMS_MEDIA_MAX);
  return { id: str(id), dir, ...(dir === 'out' ? { by: 'hermoso' } : {}), acct: a, peer: p, type: m.length ? 'mms' : 'text', text: str(text).slice(0, SMS_TEXT_MAX),
    ...(m.length ? { described: `${m.length} attachment${m.length === 1 ? '' : 's'}`, mediaUrl: str(m[0].url), mediaKind: /video/.test(str(m[0].contentType)) ? 'video' : /image/.test(str(m[0].contentType)) ? 'image' : 'file' } : {}),
    ...(status ? { status: str(status) } : {}), ...(via ? { via: str(via) } : {}), ...(channel && channel !== 'sms' ? { channel: str(channel) } : {}), at: Number(at) || 0 };
}

const TWILIO_CODES = {
  21211: 'is not a valid phone number', 21212: 'is not a valid sending number', 21606: 'is not a number on this Twilio account that can send SMS', 21610: 'has opted out (replied STOP), so Twilio blocks texts to it',
  21612: 'cannot be reached from this sending number', 21614: 'cannot receive SMS', 21408: 'is in a country this Twilio account is not permitted to text', 21422: 'is no longer available', 21452: 'has no numbers available in that area code',
  30034: 'was blocked by US carriers because the sending number is not registered for A2P 10DLC, which they require for business texts to US numbers (registrations() shows the brand and campaign)', 30007: 'was filtered by the carrier as spam', 30003: 'is unreachable (the phone is off or out of coverage)', 30005: 'is unknown to the carrier', 30006: 'is a landline or cannot receive SMS',
};
const TELNYX_CODES = { 40300: 'has opted out (replied STOP), so Telnyx blocks texts to it', 40010: 'was blocked: the number needs 10DLC registration or the content was filtered',
  20014: 'was not sent: this Telnyx account has not finished the verifications Telnyx requires. A Pretrial Telnyx account can text and call only its own verified phone number until it is upgraded (Telnyx portal ▸ Upgrade, telnyx.com/upgrade)',
  10038: 'is not available at this Telnyx account\'s level: Telnyx turns it on once the account is upgraded from Pretrial or Trial (Telnyx portal ▸ Upgrade, telnyx.com/upgrade)' };
export function providerErrorText(provider, { code = null, message = '', status = 0 } = {}, subject = 'That number') {
  const known = provider === 'twilio' ? TWILIO_CODES[Number(code)] : TELNYX_CODES[Number(code)];
  if (known) return `${subject} ${known}.${code ? ` (${PHONE_LABEL[provider]} error ${code})` : ''}`;
  const m = str(message).replace(/\s+/g, ' ').trim().slice(0, 300);
  return m ? `${PHONE_LABEL[provider] || 'The provider'} refused it: ${m}${code ? ` (error ${code})` : ''}` : `${PHONE_LABEL[provider] || 'The provider'} did not accept that${status ? ` (HTTP ${status})` : ''}.`;
}
export const REG_REF_KINDS = Object.freeze({
  twilio: Object.freeze({
    customerProfile: Object.freeze({ label: 'Customer Profile bundle', prefix: 'BU', where: 'Twilio Console ▸ Trust Hub ▸ Customer Profiles' }),
    trustProduct: Object.freeze({ label: 'A2P profile bundle', prefix: 'BU', where: 'Twilio Console ▸ Trust Hub ▸ Trust Products' }),
    brand: Object.freeze({ label: '10DLC brand', prefix: 'BN', where: 'registrations()' }),
    messagingService: Object.freeze({ label: 'Messaging Service', prefix: 'MG', where: 'registrations()' }),
  }),
  telnyx: Object.freeze({ brand: Object.freeze({ label: '10DLC brand', prefix: '', where: 'registrations()' }) }),
});
const refKind = (provider, kind) => REG_REF_KINDS[provider]?.[kind] || { label: 'registration', prefix: '', where: 'registrations()' };
/** Why an id cannot be this kind (no call needed), or null. Only Twilio's SIDs have a shape worth checking. */
export function refFormatProblem(provider, kind, id) {
  const k = refKind(provider, kind); const v = str(id).trim();
  if (provider === 'twilio' && k.prefix && !new RegExp(`^${k.prefix}[0-9a-fA-F]{32}$`).test(v)) return `"${v}" is not a Twilio ${k.label} id: those start with ${k.prefix} and are 34 characters (${k.where})`;
  return null;
}
/** One read's verdict. `record` is readRegistrationRef's answer; `error` what it threw. */
export function classifyRefRead(provider, { record = null, error = null } = {}, { accountSid = '' } = {}) {
  if (record) {
    const owner = str(record.accountSid);
    if (owner && accountSid && owner !== str(accountSid)) return { state: 'foreign', owner, name: str(record.name), status: str(record.status) };
    return { state: 'found', name: str(record.name), status: str(record.status) };
  }
  const st = Number(error?.status) || 0;
  if (error?._phoneApi && st === 404) return { state: 'missing' };
  const why = error?._phoneApi ? (st ? `${PHONE_LABEL[provider] || 'The provider'} answered HTTP ${st}${error.message ? `: ${str(error.message).replace(/\s+/g, ' ').trim().slice(0, 160)}` : ''}` : str(error.message).slice(0, 160)) : (str(error?.message).slice(0, 160) || 'no answer');
  return { state: 'unchecked', reason: why };
}
/** The rows ({field, kind, id, state, ...}) in one report: what blocks, what could not be checked, and the sentence. */
export function registrationRefsReport(provider, rows = []) {
  const P = PHONE_LABEL[provider] || 'The provider';
  const line = (r) => {
    const k = refKind(provider, r.kind);
    if (r.state === 'malformed') return `${r.field} ${r.reason}.`;
    if (r.state === 'missing') return `${r.field} ${r.id}: there is no ${k.label} with that id on the connected ${P} account (an id from another ${P} account reads the same way; ${k.where} lists the ones it has).`;
    if (r.state === 'foreign') return `${r.field} ${r.id}: that ${k.label} belongs to another ${P} account, not the connected one.`;
    if (r.state === 'unchecked') return `${r.field} ${r.id}: could not check it (${r.reason}).`;
    return `${r.field} ${r.id}: found${r.name || r.status ? ` (${[r.name, r.status].filter(Boolean).join(', ')})` : ''}.`;
  };
  const blocking = rows.filter((r) => ['missing', 'foreign', 'malformed'].includes(r.state));
  const unchecked = rows.filter((r) => r.state === 'unchecked');
  const found = rows.filter((r) => r.state === 'found');
  const text = blocking.length ? blocking.map(line).join(' ') : rows.length ? `Checked on ${P}: ${rows.map(line).join(' ')}` : '';
  return { ok: !blocking.length, blocking, unchecked, found, rows: rows.map(({ field, kind, id, state, name = '', status = '', reason = '' }) => ({ field, kind, id, state, ...(name ? { name } : {}), ...(status ? { status } : {}), ...(reason ? { reason } : {}) })), text };
}
/** A credential refusal is the connection itself (one not-connected shape); everything else is the request. */
export const credentialRefused = (status) => Number(status) === 401;
/** Never let a secret reach an error, a log or a reply. */
export function phoneScrub(text, secrets = []) {
  let t = str(text);
  for (const s of secrets) if (s && str(s).length >= 6) t = t.split(str(s)).join('[redacted]');
  return t;
}
