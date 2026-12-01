import { hooks } from '@hermoso/core';

export const str = (v) => (v == null ? '' : String(v));
export const clip = (v, n) => { const s = str(v).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
/** A validation refusal as a value (pure modules return it instead of throwing). */
export const refuse = (error, extra = {}) => ({ ok: false, error, ...extra });
/** A thrown error with an HTTP-ish status, for the network adapters. */
export const crmError = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, userInput: status < 500, ...extra });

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

export const STOP_KEYWORDS = Object.freeze(['STOP', 'STOPALL', 'STOP ALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPTOUT', 'OPT OUT', 'OPT-OUT']);
export const START_KEYWORDS = Object.freeze(['START', 'UNSTOP']);
/** YES re-opts in only for a number that is currently opted out (it is also an ordinary answer). */
export const START_IF_OPTED_OUT = Object.freeze(['YES']);
export const HELP_KEYWORDS = Object.freeze(['HELP', 'INFO']);
const kwNorm = (t) => str(t).normalize('NFKC').toUpperCase().replace(/[‍️]/g, '').replace(/[.!?,;:'"()’“”*_~]+/g, ' ').replace(/\s+/g, ' ').trim();
/** 'stop' | 'start' | 'help' | 'possible_stop' | null. A SHORT message containing an opt-out word is 'possible_stop'. */
export function classifyKeyword(text, { optedOut = false } = {}) {
  const n = kwNorm(text);
  if (!n) return null;
  if (STOP_KEYWORDS.includes(n)) return 'stop';
  if (START_KEYWORDS.includes(n) || (optedOut && START_IF_OPTED_OUT.includes(n))) return 'start';
  if (HELP_KEYWORDS.includes(n)) return 'help';
  if (n.split(' ').length <= 8 && /\b(STOP|UNSUBSCRIBE|OPT ?OUT|OPTOUT|REVOKE)\b/.test(n)) return 'possible_stop';
  return null;
}

export const ROLE_LOCAL_PARTS = Object.freeze(new Set([
  'abuse', 'accounts', 'accounting', 'admin', 'administrator', 'billing', 'careers', 'contact', 'customerservice', 'customer-service',
  'do-not-reply', 'donotreply', 'enquiries', 'enquiry', 'feedback', 'finance', 'hello', 'help', 'helpdesk', 'hostmaster', 'hr',
  'info', 'information', 'inquiries', 'inquiry', 'jobs', 'legal', 'mail', 'mailer-daemon', 'marketing', 'media', 'news',
  'newsletter', 'no-reply', 'noc', 'noreply', 'office', 'orders', 'partners', 'postmaster', 'press', 'privacy', 'recruiting',
  'reservations', 'root', 'sales', 'security', 'service', 'support', 'team', 'usenet', 'uucp', 'webmaster', 'www',
]));
export function roleAccountOf(local) {
  const l = str(local).toLowerCase().replace(/^"|"$/g, '').split('+')[0];
  return ROLE_LOCAL_PARTS.has(l) ? l : '';
}
/** Free mailbox providers anyone can sign up to: the address belongs to a person, not a company domain. */
export const FREE_PROVIDER_DOMAINS = Object.freeze(new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'yahoo.fr', 'yahoo.de', 'yahoo.co.jp', 'yahoo.com.br', 'ymail.com', 'rocketmail.com',
  'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'hotmail.fr', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com',
  'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.de', 'gmx.net', 'web.de', 'yandex.ru', 'yandex.com', 'mail.ru', 'zoho.com',
  'tutanota.com', 'tuta.io', 'qq.com', '163.com', '126.com', 'naver.com', 'daum.net', 'seznam.cz', 'libero.it', 'orange.fr', 'free.fr',
  'laposte.net', 't-online.de', 'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'bigpond.com', 'rediffmail.com', 'inbox.com', 'mail.com', 'email.com',
]));

/** Record a write or a sync. An audit sink that throws never breaks the write it describes. */
export async function audit(event) {
  try { await hooks.audit?.record?.({ at: new Date().toISOString(), ...event }); } catch {  }
}
/** Ask the abuse hook before a bulk outbound push. → { allow, reason? }. A missing hook allows. */
export async function abuseCheck({ event, account = null, ip = null, meta = {} } = {}) {
  const r = await hooks.abuse?.check?.({ event, account, ip, meta });
  return r && r.allow === false ? { allow: false, reason: str(r.reason || 'refused by policy') } : { allow: true };
}
