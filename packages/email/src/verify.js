import { hooks } from '@hermoso/core';
import { str } from './util.js';
import { isMailboxFull } from './bounce.js';

export const VERIFY_STATUSES = Object.freeze(['valid', 'invalid', 'risky', 'unknown']);
export const VERIFY_LIMITS = Object.freeze({ perCall: 20000, freshDays: 30, dnsConcurrency: 16, deepConcurrency: 8 });

const LOCAL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i;
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
/** One raw value → { email, local, domain, problem } ('' problem = well formed). */
export function parseForVerify(raw) {
  let s = str(raw).trim();
  const angle = /<([^<>]+)>\s*$/.exec(s); if (angle) s = angle[1].trim();
  s = s.replace(/^mailto:/i, '').trim();
  const email = s.toLowerCase();
  if (!email) return { email: '', problem: 'empty' };
  if (/\s/.test(email)) return { email, problem: 'has a space in it' };
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1 || email.indexOf('@') !== at) return { email, problem: email.includes('@') ? 'has more than one @ or nothing on one side of it' : 'has no @' };
  const local = email.slice(0, at), domain = email.slice(at + 1).replace(/\.$/, '');
  if (email.length > 254) return { email, local, domain, problem: 'is longer than an address may be (254 characters)' };
  if (local.length > 64) return { email, local, domain, problem: 'has more than 64 characters before the @' };
  if (local.startsWith('"') || domain.startsWith('[')) return { email, local, domain, problem: 'uses a quoted name or an IP address, which mailbox providers refuse' };
  if (!LOCAL_RE.test(local)) return { email, local, domain, problem: local.includes('..') || local.startsWith('.') || local.endsWith('.') ? 'has a misplaced dot before the @' : 'has a character an address cannot carry before the @' };
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((l) => !LABEL_RE.test(l))) return { email, local, domain, problem: 'has a domain that is not a valid name' };
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/i.test(labels[labels.length - 1])) return { email, local, domain, problem: 'ends in something that is not a top-level domain' };
  return { email: `${local}@${domain}`, local, domain, problem: '' };
}

export const ROLE_LOCALS = new Set(['admin', 'administrator', 'abuse', 'accounts', 'accounting', 'billing', 'careers', 'contact', 'contactus', 'customerservice', 'customercare', 'enquiries', 'enquiry', 'feedback', 'finance', 'hello', 'help', 'helpdesk', 'hi', 'hostmaster', 'hr', 'info', 'information', 'inquiries', 'inquiry', 'invoices', 'it', 'jobs', 'legal', 'mail', 'mailer-daemon', 'marketing', 'media', 'newsletter', 'no-reply', 'noreply', 'do-not-reply', 'donotreply', 'office', 'orders', 'partners', 'payments', 'postmaster', 'press', 'privacy', 'recruiting', 'reservations', 'root', 'sales', 'security', 'service', 'shop', 'spam', 'staff', 'support', 'team', 'webmaster', 'welcome']);
const UNDELIVERABLE_ROLES = new Set(['no-reply', 'noreply', 'do-not-reply', 'donotreply', 'mailer-daemon']);
export const roleOf = (local) => { const base = str(local).toLowerCase().split('+')[0]; return ROLE_LOCALS.has(base) ? base : ''; };

export const POPULAR_DOMAINS = Object.freeze(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'yahoo.fr', 'ymail.com', 'hotmail.com', 'hotmail.co.uk', 'hotmail.fr', 'outlook.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'protonmail.com', 'proton.me', 'gmx.com', 'gmx.de', 'web.de', 'mail.com', 'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'yandex.com', 'zoho.com', 'qq.com', '163.com']);
export const TYPO_DOMAINS = Object.freeze({
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com', 'gmail.cmo': 'gmail.com', 'gmail.comm': 'gmail.com', 'gmail.nl': 'gmail.com', 'gmali.com': 'gmail.com', 'gmeil.com': 'gmail.com', 'gimail.com': 'gmail.com', 'gmsil.com': 'gmail.com', 'gmaik.com': 'gmail.com',
  'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.co': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'yhoo.com': 'yahoo.com', 'yahho.com': 'yahoo.com', 'yaoo.com': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotamil.com': 'hotmail.com', 'hotmail.co': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'hormail.com': 'hotmail.com', 'hotnail.com': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outloo.com': 'outlook.com', 'outlook.co': 'outlook.com', 'outlook.con': 'outlook.com', 'outllok.com': 'outlook.com', 'otlook.com': 'outlook.com',
  'iclod.com': 'icloud.com', 'icoud.com': 'icloud.com', 'icloud.co': 'icloud.com', 'icloud.con': 'icloud.com', 'iclould.com': 'icloud.com',
  'aol.co': 'aol.com', 'aol.con': 'aol.com', 'protonmail.co': 'protonmail.com', 'comcast.com': 'comcast.net',
});
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
/** { domain, known }: `known` = a listed misspelling (risky); otherwise a near miss (a hint only). */
export function suggestDomain(domain) {
  const d = str(domain).toLowerCase();
  if (!d || POPULAR_DOMAINS.includes(d)) return null;
  if (TYPO_DOMAINS[d]) return { domain: TYPO_DOMAINS[d], known: true };
  let best = null;
  for (const p of POPULAR_DOMAINS) { const n = editDistance(d, p); if (n === 1 && (!best || p.length < best.length)) best = p; }
  return best ? { domain: best, known: false } : null;
}

const NOT_FOUND = new Set(['ENOTFOUND', 'NXDOMAIN']);
const NO_DATA = new Set(['ENODATA', 'NODATA']);
/** → { mail: 'yes' | 'no' | 'implicit' | 'unknown', why, mx? } for ONE domain. Never throws. Resolvers are node:dns/promises shaped. */
export async function checkDomain(domain, { resolveMx, resolveHost }) {
  let mx;
  try { mx = await resolveMx(domain); }
  catch (e) {
    const code = str(e?.code).toUpperCase();
    if (NOT_FOUND.has(code)) return { mail: 'no', why: 'the domain does not exist' };
    if (!NO_DATA.has(code)) return { mail: 'unknown', why: 'the domain could not be looked up just now' };
    mx = [];
  }
  const recs = (Array.isArray(mx) ? mx : []).filter((r) => r && typeof r === 'object');
  if (recs.length && recs.every((r) => !str(r.exchange).replace(/\.$/, ''))) return { mail: 'no', why: 'the domain says it accepts no email (null MX)' };
  const hosts = recs.map((r) => str(r.exchange).replace(/\.$/, '').toLowerCase()).filter(Boolean);
  if (hosts.some((h) => h === 'localhost' || /^(0\.0\.0\.0|127\.)/.test(h))) return { mail: 'no', why: 'the domain\'s mail server points nowhere' };
  if (hosts.length) return { mail: 'yes', why: 'the domain has a mail server', mx: hosts.slice(0, 3) };
  try { const a = await resolveHost(domain); if (Array.isArray(a) && a.length) return { mail: 'implicit', why: 'the domain has no mail server record, only a web address; mail to it often goes nowhere' }; }
  catch (e) { const code = str(e?.code).toUpperCase(); if (!NOT_FOUND.has(code) && !NO_DATA.has(code)) return { mail: 'unknown', why: 'the domain could not be looked up just now' }; }
  return { mail: 'no', why: 'the domain has no mail server' };
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** The in-house verdict. `disposable` true / false / null (could not tell: said, never guessed). */
export function inHouseVerdict(parsed, { dns = null, disposable = null, free = null } = {}) {
  const base = { email: parsed.email, depth: 'domain', mailbox: 'not_checked' };
  if (parsed.problem) return { ...base, status: 'invalid', reason: `The address ${parsed.problem}.`, checks: { syntax: 'fail' } };
  const sug = suggestDomain(parsed.domain);
  const fix = sug ? `${parsed.local}@${sug.domain}` : '';
  const role = roleOf(parsed.local);
  const checks = { syntax: 'pass', domain: dns ? dns.mail : 'unknown', disposable: disposable === null ? 'unknown' : disposable ? 'yes' : 'no', role: role ? 'yes' : 'no', ...(sug ? { typo: sug.known ? 'yes' : 'maybe' } : {}), ...(free != null ? { freeProvider: free ? 'yes' : 'no' } : {}) };
  const out = (status, reason) => ({ ...base, status, reason, checks, ...(fix ? { didYouMean: fix } : {}) });
  if (dns?.mail === 'no') return out('invalid', `${cap(dns.why)}${fix ? `; did you mean ${fix}?` : ''}.`);
  if (UNDELIVERABLE_ROLES.has(role)) return out('invalid', 'It is a no-reply address, which does not receive mail.');
  if (sug?.known) return out('risky', `${parsed.domain} is a common misspelling; did you mean ${fix}?`);
  if (disposable) return out('risky', 'It is a disposable (throwaway) mailbox.');
  if (!dns || dns.mail === 'unknown') return out('unknown', `${cap(dns?.why || 'the domain could not be looked up just now')}; check it again later.`);
  if (dns.mail === 'implicit') return out('risky', `${cap(dns.why)}.`);
  if (role) return out('risky', `It is a role address (${role}@): a shared inbox, not one person.`);
  return out('valid', `The domain takes email${fix ? ` (if it is a typo, the fix is ${fix})` : ''}. Whether this exact mailbox exists was not checked.`);
}
const DOTLESS = new Set(['gmail.com', 'googlemail.com']);
export function mailboxIdentity(email) {
  const at = email.lastIndexOf('@'); let local = email.slice(0, at); const domain = email.slice(at + 1);
  local = local.split('+')[0];
  if (DOTLESS.has(domain)) local = local.replace(/\./g, '');
  return `${local}@${domain === 'googlemail.com' ? 'gmail.com' : domain}`;
}
export function dedupe(raws) {
  const seen = new Map(), boxes = new Map(), unique = [], dupCount = new Map(), sameMailbox = [];
  for (const raw of raws) {
    const p = parseForVerify(raw);
    const k = p.email || str(raw).trim();
    if (!k) continue;
    if (seen.has(k)) { dupCount.set(k, (dupCount.get(k) || 1) + 1); continue; }
    seen.set(k, true); unique.push(p);
    if (!p.problem) { const mk = mailboxIdentity(p.email); if (boxes.has(mk) && boxes.get(mk) !== p.email) sameMailbox.push({ email: p.email, sameAs: boxes.get(mk) }); else boxes.set(mk, p.email); }
  }
  return { unique, duplicates: [...dupCount].map(([email, times]) => ({ email, times })), sameMailbox };
}
/**
 * Merge a deep-check answer over the in-house verdict. `d`: { settled, status, reason, catchAll?, mailboxFull?, diagnostic? }.
 * Unsettled answers change nothing. A full mailbox is RISKY (it exists), never invalid, whatever the service said.
 */
export function mergeDeep(v, d) {
  if (!d) return v;
  if (!d.settled) return { ...v, mailbox: 'not_checked', deepNote: 'The mailbox check could not settle this address.' };
  if (d.mailboxFull || isMailboxFull({ text: `${str(d.reason)} ${str(d.diagnostic)}` })) return { ...v, depth: 'mailbox', mailbox: 'full', status: 'risky', reason: 'The mailbox exists but is full, so mail to it bounces for now. It is not removed: try again later.' };
  const mailbox = d.status === 'valid' ? 'exists' : d.status === 'invalid' ? 'does_not_exist' : d.catchAll ? 'catch_all' : 'unclear';
  const keepRisky = v.status === 'risky' && d.status === 'valid';
  return { ...v, depth: 'mailbox', mailbox, status: keepRisky ? 'risky' : d.status, reason: keepRisky ? `${v.reason} The mailbox exists.` : d.reason, ...(d.catchAll ? { catchAll: true } : {}) };
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
/**
 * Verify addresses. deps: { resolveMx, resolveHost, isDisposable?(email), isFree?(email), domainCache?, deep?(email),
 * account?, onProgress? }. The deep check runs only on addresses not already invalid, and is reserved and settled
 * through hooks.billing (units = addresses asked, settled = addresses the service actually settled).
 */
export async function verifyEmails(raws, deps = {}) {
  const { unique, duplicates, sameMailbox } = dedupe(Array.isArray(raws) ? raws.slice(0, VERIFY_LIMITS.perCall) : []);
  const cache = deps.domainCache || new Map();
  const domains = [...new Set(unique.filter((p) => !p.problem).map((p) => p.domain))];
  await pool(domains.filter((d) => !cache.has(d)), VERIFY_LIMITS.dnsConcurrency, async (d) => { cache.set(d, await checkDomain(d, deps)); });
  const first = await Promise.all(unique.map(async (p) => {
    if (p.problem) return inHouseVerdict(p);
    const [disposable, free] = await Promise.all([deps.isDisposable ? deps.isDisposable(p.email) : null, deps.isFree ? deps.isFree(p.email) : null]);
    return inHouseVerdict(p, { dns: cache.get(p.domain), disposable, free });
  }));
  let results = first;
  if (deps.deep) {
    const ask = first.filter((v) => v.status !== 'invalid');
    const hold = await hooks.billing.reserve({ op: 'email.verify.deep', units: { checks: ask.length }, meta: { account: deps.account || null } });
    if (hold && hold.ok === false) throw Object.assign(new Error(hold.message || 'The mailbox check could not be started.'), { status: 402 });
    try {
      results = await pool(first, VERIFY_LIMITS.deepConcurrency, async (v) => { if (v.status === 'invalid') return v; let d = null; try { d = await deps.deep(v.email); } catch { d = { settled: false }; } return mergeDeep(v, d); });
      await hooks.billing.settle(hold?.holdId ?? null, { units: { checks: results.filter((r) => r.depth === 'mailbox').length } });
    } catch (e) { await hooks.billing.release(hold?.holdId ?? null); throw e; }
  }
  deps.onProgress?.(results.length);
  return { results, counts: countByStatus(results), duplicates, sameMailbox };
}
export function countByStatus(results) {
  const c = Object.fromEntries(VERIFY_STATUSES.map((s) => [s, 0]));
  for (const r of results) if (r && c[r.status] != null) c[r.status]++;
  return c;
}
export const verdictLine = (r) => `${r.email}: ${r.status}. ${r.reason}${r.didYouMean && !/did you mean|the fix is/i.test(r.reason) ? ` Did you mean ${r.didYouMean}?` : ''}`;
