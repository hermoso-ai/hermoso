import { str, fail } from './util.js';
import { normEmail } from './address.js';
import { warmupCap } from './brake.js';

export const MAIL_PRESETS = Object.freeze([
  { id: 'google', label: 'Google Workspace or Gmail', smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' }, imap: { host: 'imap.gmail.com', port: 993, security: 'tls' }, password: 'app', note: 'Use an app password from your Google Account (2-Step Verification must be on).' },
  { id: 'zoho', label: 'Zoho Mail', smtp: { host: 'smtp.zoho.com', port: 465, security: 'tls' }, imap: { host: 'imap.zoho.com', port: 993, security: 'tls' }, password: 'app', note: 'Use an application-specific password if two-factor sign-in is on.' },
  { id: 'zoho_pro', label: 'Zoho Mail (paid, your own domain)', smtp: { host: 'smtppro.zoho.com', port: 465, security: 'tls' }, imap: { host: 'imappro.zoho.com', port: 993, security: 'tls' }, password: 'app', note: 'Use an application-specific password if two-factor sign-in is on.' },
  { id: 'fastmail', label: 'Fastmail', smtp: { host: 'smtp.fastmail.com', port: 465, security: 'tls' }, imap: { host: 'imap.fastmail.com', port: 993, security: 'tls' }, password: 'app', note: 'Use an app password from Fastmail Settings, Privacy & Security.' },
  { id: 'yahoo', label: 'Yahoo Mail', smtp: { host: 'smtp.mail.yahoo.com', port: 465, security: 'tls' }, imap: { host: 'imap.mail.yahoo.com', port: 993, security: 'tls' }, password: 'app', note: 'Use an app password from Yahoo Account Security.' },
  { id: 'icloud', label: 'iCloud Mail', smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' }, imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' }, password: 'app', note: 'Use an app-specific password from your Apple Account.' },
  { id: 'outlook', label: 'Outlook or Microsoft 365', oauth: 'outlook', note: 'Outlook and Microsoft 365 connect with a Microsoft sign-in (Microsoft Graph). Microsoft does not accept an app password from other apps.' },
  { id: 'other', label: 'Another provider', password: 'any', note: 'Your provider’s help pages list its SMTP and IMAP server names and ports.' },
]);
export const presetById = (id) => MAIL_PRESETS.find((p) => p.id === str(id).trim().toLowerCase()) || null;
const SECURITY = ['tls', 'starttls'];
export const SMTP_PORTS = Object.freeze([465, 587, 2525]);
export const IMAP_PORTS = Object.freeze([993, 143]);
export const defaultSecurity = (proto, port) => (proto === 'smtp' ? (Number(port) === 465 ? 'tls' : 'starttls') : (Number(port) === 993 ? 'tls' : 'starttls'));

/**
 * The connect form → the stored connection, or the field that is wrong. The password is checked for presence only (a
 * real sign-in proves it). Never echoes the password.
 *   input: { email, password, preset, username, smtpHost, smtpPort, smtpSecurity, imapHost, imapPort, imapSecurity, fromName }
 */
export function normMailboxConnect(input = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const address = normEmail(i.email ?? i.address);
  if (!address) return fail('Enter the mailbox’s email address.');
  const preset = presetById(i.preset || (i.smtpHost ? 'other' : ''));
  if (!preset) return fail(`Choose the mailbox's provider: ${MAIL_PRESETS.map((p) => p.id).join(', ')}.`);
  if (preset.oauth) return fail(preset.note, { oauth: preset.oauth });
  const password = str(i.password ?? i.appPassword);
  if (!password.trim()) return fail('Enter the mailbox’s password (an app password for most providers).');
  if (password.length > 512 || /[\r\n\0]/.test(password)) return fail('That password cannot be right: it has a line break or is too long.');
  const pick = (proto) => {
    const base = preset[proto] || {};
    const host = str(i[`${proto}Host`] ?? base.host).trim().toLowerCase();
    const port = Number(i[`${proto}Port`] ?? base.port);
    const security = str(i[`${proto}Security`] ?? base.security ?? defaultSecurity(proto, port)).toLowerCase();
    const what = proto === 'smtp' ? 'sending (SMTP)' : 'incoming (IMAP)';
    if (!host) return fail(`Enter the ${what} server name.`);
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return fail(`"${host.slice(0, 80)}" is not a server name.`);
    if (!Number.isInteger(port)) return fail(`Enter the ${what} port.`);
    if (!(proto === 'smtp' ? SMTP_PORTS : IMAP_PORTS).includes(port)) return fail(`The ${what} port is one of ${(proto === 'smtp' ? SMTP_PORTS : IMAP_PORTS).join(', ')}.`);
    if (!SECURITY.includes(security)) return fail(`${proto === 'smtp' ? 'SMTP' : 'IMAP'} security is "tls" (an encrypted port such as 465 or 993) or "starttls" (587 or 143).`);
    return { ok: true, v: { host, port, security } };
  };
  const s = pick('smtp'); if (!s.ok) return s;
  const m = pick('imap'); if (!m.ok) return m;
  const username = str(i.username ?? i.user).trim() || address;
  if (username.length > 254 || /[\r\n\0]/.test(username)) return fail('That user name cannot be right.');
  const fromName = str(i.fromName).replace(/[\r\n\0]+/g, ' ').trim().slice(0, 120);
  return { ok: true, conn: { v: 1, address, username, password, preset: preset.id, smtp: s.v, imap: m.v, ...(fromName ? { fromName } : {}) } };
}
/** What may be shown about a stored connection: everything but the password. */
export const publicMailboxConn = (c) => (c && typeof c === 'object' ? { address: c.address, username: c.username, preset: c.preset, smtp: c.smtp, imap: c.imap, ...(c.fromName ? { fromName: c.fromName } : {}) } : null);

/** Which half of a connection test failed, in one of five plain kinds. `e.kind` comes from bounce.classifySmtpReply or a transport. */
export function connectFailureKind(e, { needsApp = false } = {}) {
  const m = str(e?.message);
  if (e?.kind === 'auth') {
    if (/application-specific|app password|app-specific|5\.7\.9\b|InvalidSecondFactor|web login required|WEBALERT/i.test(m)) return 'app_password';
    if (/not (allowed|enabled|permitted)|disabled|5\.7\.139|basic authentication|SmtpClientAuthentication|IMAP access|access (is )?denied for this account|account (is )?(locked|suspended|blocked)|5\.7\.8 .*(disabled|not allowed)/i.test(m)) return 'not_allowed';
    return needsApp && /5\.7\.8|authentication failed|invalid credentials|AUTHENTICATIONFAILED|username and password not accepted/i.test(m) ? 'app_password' : 'wrong_password';
  }
  if (['network', 'timeout', 'tls', 'closed'].includes(e?.kind) || (e?.kind === 'config' && /could not be found|did not answer/i.test(m))) return 'unreachable';
  if (e?.kind === 'blocked') return 'not_allowed';
  return 'other';
}

export const CEILING_GENERIC = 200;
export const MAILBOX_KINDS = Object.freeze({
  gmail: { label: 'Gmail', ceiling: 500 },
  google_workspace: { label: 'Google Workspace', ceiling: 2000 },
  outlook: { label: 'Outlook', ceiling: 5000 },
  icloud: { label: 'iCloud Mail', ceiling: 1000 },
  fastmail: { label: 'Fastmail', ceiling: 4000 },
  zoho: { label: 'Zoho Mail' },
  yahoo: { label: 'Yahoo Mail' },
  other: { label: 'Mailbox' },
});
const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
const KIND_BY_DOMAIN = Object.freeze({ 'icloud.com': 'icloud', 'me.com': 'icloud', 'mac.com': 'icloud', 'fastmail.com': 'fastmail', 'fastmail.fm': 'fastmail', 'zoho.com': 'zoho', 'zohomail.com': 'zoho', 'yahoo.com': 'yahoo', 'ymail.com': 'yahoo', 'rocketmail.com': 'yahoo' });
/** { provider: 'gmail'|'outlook'|'smtp', address, preset? } → { id, label } */
export function mailboxKind(m = {}) {
  const provider = str(m.provider), domain = str(m.address).toLowerCase().split('@')[1] || '', preset = str(m.preset).toLowerCase();
  const id = provider === 'outlook' ? 'outlook'
    : provider === 'gmail' ? (GMAIL_DOMAINS.has(domain) || !domain ? 'gmail' : 'google_workspace')
    : GMAIL_DOMAINS.has(domain) ? 'gmail'
    : preset === 'google' ? 'google_workspace'
    : preset === 'zoho' || preset === 'zoho_pro' ? 'zoho'
    : MAILBOX_KINDS[preset] && preset !== 'other' ? preset
    : KIND_BY_DOMAIN[domain] || 'other';
  return { id, label: MAILBOX_KINDS[id].label };
}
/** The ceiling a mailbox starts with: its provider's published daily limit, never above `capMax`. */
export const mailboxCeilingDefault = (kindId, capMax = Infinity) => Math.max(1, Math.min(Number(capMax) || Infinity, MAILBOX_KINDS[kindId]?.ceiling || CEILING_GENERIC));
/** The mailbox's ceiling: the number that was set (capSet), or its default. */
export function mailboxCeiling(st = {}, { capDefault = CEILING_GENERIC, capMax = Infinity } = {}) {
  const set = Number(st?.dailyCap) > 0 && st.capSet === true;
  return Math.max(1, Math.min(Number(capMax) || Infinity, set ? Number(st.dailyCap) : Number(capDefault) || CEILING_GENERIC));
}
/** Settings patch: { dailyCap, ramp: { start, days } | false, bouncePause: { on } }. Refused, never clamped. */
export function normMailboxSettings(patch = {}, prev = {}, { capMax = 400, now = Date.now() } = {}) {
  const p = patch && typeof patch === 'object' ? patch : {};
  const out = { firstSeenAt: Number(prev.firstSeenAt) || now, ...(prev.capSet ? { dailyCap: Math.min(Number(prev.dailyCap), capMax), capSet: true } : {}), ramp: prev.ramp?.on ? { ...prev.ramp } : { on: false }, ...(prev.paused ? { paused: prev.paused } : {}), ...(prev.bouncePause ? { bouncePause: prev.bouncePause } : {}) };
  if (p.dailyCap != null) {
    const c = Number(p.dailyCap);
    if (!Number.isInteger(c) || c < 1 || c > capMax) return fail(`dailyCap is the most emails this mailbox sends in 24 hours, across every sequence and one-off send: a whole number from 1 to ${capMax}. Nothing was changed.`);
    out.dailyCap = c; out.capSet = true;
  }
  if (p.ramp === false || p.ramp?.on === false) out.ramp = { on: false };
  else if (p.ramp != null) {
    const start = Number(p.ramp.start ?? 10), days = Number(p.ramp.days ?? 21);
    if (!Number.isInteger(start) || start < 1) return fail('ramp.start is how many emails the mailbox sends on its first day: a whole number from 1.');
    if (!Number.isInteger(days) || days < 7 || days > 42) return fail('ramp.days is how long the warm-up lasts: a whole number of days from 7 to 42.');
    out.ramp = { on: true, start, days, since: p.ramp.restart === true || !prev.ramp?.on ? now : (Number(prev.ramp.since) || now) };
  }
  if (p.bouncePause != null) out.bouncePause = { on: p.bouncePause === true || p.bouncePause?.on === true };
  return { ok: true, settings: out };
}
/** Today's limit for a mailbox: its ceiling, or less while it warms up. → { cap, ramping, day, of, fullCap, fullAt } */
export function mailboxDayCap(settings = {}, now = Date.now(), opts = {}) {
  const full = mailboxCeiling(settings, opts);
  return warmupCap(full, settings.ramp?.on ? { ...settings.ramp, since: Number(settings.ramp.since) || Number(settings.firstSeenAt) || now } : null, now);
}
/** One line a person or an agent reads about a mailbox's day. */
export function rampLine(dc, iso = (ms) => new Date(ms).toISOString().slice(0, 10)) {
  return dc.ramping ? `warming up: day ${dc.day} of ${dc.of}, ${dc.cap} a day today, ${dc.fullCap} a day from ${iso(dc.fullAt)}` : `up to ${dc.cap} a day`;
}

export function pickMailbox(candidates = []) {
  const c = candidates.map((x, i) => ({ ...x, i })).filter((x) => Number(x.remaining) > 0);
  if (!c.length) return null;
  c.sort((a, b) => (b.remaining - a.remaining) || ((a.sentThisRun || 0) - (b.sentThisRun || 0)) || (a.i - b.i));
  return c[0].key;
}
export const mailboxKey = (provider, accountId) => `${str(provider)}:${str(accountId)}`;
