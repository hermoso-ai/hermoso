import crypto from 'node:crypto';
import { str, fail, escHtml } from './util.js';
import { normEmail } from './address.js';

/** RFC 8058 one-click headers for an https unsubscribe URL (and, optionally, a mailto fallback). */
export function listUnsubscribeHeaders(url, { mailto = '' } = {}) {
  const u = str(url).trim();
  if (!/^https:\/\/[^\s<>]+$/i.test(u)) throw new Error('A one-click unsubscribe URL must be https (RFC 8058).');
  const m = str(mailto).trim();
  const parts = [`<${u}>`, ...(m ? [`<${/^mailto:/i.test(m) ? m : `mailto:${m}`}>`] : [])];
  return { 'List-Unsubscribe': parts.join(', '), 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}
const headerKey = (headers, name) => Object.keys(headers || {}).find((k) => k.toLowerCase() === name.toLowerCase());
/** Every unsubscribe URL in an email's HTML whose path matches `pathRe`, decoded, in order. */
export function unsubUrlsIn(html, pathRe = /\/unsubscribe\b/) {
  const out = [];
  const re = /href="([^"]*)"/g; let m;
  while ((m = re.exec(str(html)))) { const u = m[1].replace(/&amp;/g, '&'); if (/^https:\/\//i.test(u) && pathRe.test(u) && !out.includes(u)) out.push(u); }
  return out;
}
export const COMMERCIAL_PURPOSES = Object.freeze(['marketing', 'bulk', 'outreach']);

/**
 * Run on every send, after the HTML and the plain-text part exist.
 *   purpose      'transactional' | 'marketing' | 'bulk' | 'outreach'
 *   postal       the sender's postal address line ('' when unset)
 *   senderName   the sender's name, written before the address when the address does not already name it
 *   oneToOne     a hand-written email to one named person: an address line, no unsubscribe required
 *   unsubPath    which links count as the unsubscribe link (RegExp)
 * Returns { text, headers, gaps }: `gaps` empty means the email may go; otherwise each entry names what is missing.
 */
export function finishComplianceEmail({ html = '', text = '', headers = null, purpose = 'transactional', postal = '', senderName = '', oneToOne = false, unsubPath = /\/unsubscribe\b/ } = {}) {
  const h = { ...(headers || {}) };
  const urls = unsubUrlsIn(html, unsubPath);
  if (urls.length && !headerKey(h, 'List-Unsubscribe')) Object.assign(h, listUnsubscribeHeaders(urls[0]));
  if (headerKey(h, 'List-Unsubscribe') && !headerKey(h, 'List-Unsubscribe-Post')) h['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  const p = str(postal).replace(/[<>\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const line = p ? (str(senderName).trim() && !p.toLowerCase().includes(str(senderName).trim().toLowerCase()) ? `${str(senderName).trim()}, ${p}` : p) : '';
  const htmlHasSender = !!line && (str(html).trim() ? (str(html).includes(escHtml(p)) || str(html).includes(p)) : str(text).includes(p));
  let outText = str(text);
  if (line && htmlHasSender && outText && !outText.includes(p)) outText = `${outText.replace(/\s+$/, '')}\n\n${line}\n`;
  const gaps = [];
  if (COMMERCIAL_PURPOSES.includes(purpose)) {
    if (!oneToOne && !urls.length && !headerKey(h, 'List-Unsubscribe')) gaps.push('an unsubscribe link');
    if (!oneToOne && !headerKey(h, 'List-Unsubscribe')) gaps.push('the List-Unsubscribe headers');
    if (!line) gaps.push('a postal address');
    else if (!htmlHasSender) gaps.push('the sender name and postal address');
  }
  return { text: outText, headers: h, gaps };
}

export function normIdentity(v = {}, prev = {}) {
  const i = v && typeof v === 'object' ? v : {};
  const one = (k) => (i[k] != null ? str(i[k]).replace(/\s+/g, ' ').trim() : str(prev[k] || ''));
  const out = { senderName: one('senderName'), company: one('company'), postalAddress: i.postalAddress != null ? str(i.postalAddress).replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).join(', ') : str(prev.postalAddress || '') };
  if (out.senderName.length > 120 || out.company.length > 120) return fail('The sender name and company are at most 120 characters each.');
  if (out.postalAddress.length > 300) return fail('The postal address is at most 300 characters.');
  if (out.postalAddress && (out.postalAddress.length < 10 || !/\d|po box|p\.o\./i.test(out.postalAddress))) return fail('Enter a full postal address (street or PO box, city, postcode, country).');
  const bl = i.bookingLink != null ? str(i.bookingLink).trim() : str(prev.bookingLink || '');
  if (bl) { let u = null; try { u = new URL(bl); } catch { u = null; } if (!u || u.protocol !== 'https:' || bl.length > 500 || /\s/.test(bl)) return fail('The booking link is a full https:// address of your booking page, at most 500 characters.'); out.bookingLink = u.href; }
  return { ok: true, identity: out };
}
export const identityComplete = (id) => !!(id && str(id.senderName || id.company).trim() && str(id.postalAddress).trim());
export const IDENTITY_NEEDED = 'Every outreach email carries the sender’s name and postal address. Add them first (senderName or company, and postalAddress), then start the sequence.';
export function complianceFooter(identity = {}, unsubUrl = '') {
  const who = [str(identity.senderName).trim(), str(identity.company).trim()].filter(Boolean).join(', ');
  const lines = [who, str(identity.postalAddress).split(/\s*\n\s*/).map((l) => l.trim()).filter(Boolean).join(', ')].filter(Boolean);
  if (unsubUrl) lines.push(`Unsubscribe: ${unsubUrl}`);
  return lines.join('\n');
}
/** Body + the footer, separated by a blank line. Never duplicated. */
export function withFooter(body, footer) {
  const b = str(body).replace(/\s+$/, ''), f = str(footer).trim();
  if (!f || b.endsWith(f)) return b;
  return `${b}\n\n${f}`;
}
export const SENDER_RESPONSIBILITY = 'You are the sender of these emails and are responsible for having consent or another lawful reason to email each person.';
export const LIST_CONFIRM_TEXT = 'These addresses were not bought or rented. Each person either asked to hear from me, or has a business email address published openly with no "no solicitation" note, and my message is relevant to their role.';

const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(str(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
/** { account, list, email } signed with `secret` (HMAC-SHA256, its own key purpose). */
export function unsubToken({ account = '', list = '', email }, secret) {
  if (!str(secret)) throw new Error('An unsubscribe token needs a secret.');
  const body = b64u(JSON.stringify({ a: str(account), b: str(list), e: str(email).toLowerCase() }));
  const sig = b64u(crypto.createHmac('sha256', `email-unsub:${str(secret)}`).update(body).digest()).slice(0, 32);
  return `${body}.${sig}`;
}
/** → { account, list, email } or null (malformed, forged or edited). */
export function readUnsubToken(token, secret) {
  const [body, sig] = str(token).split('.');
  if (!body || !sig || body.length > 800 || !str(secret)) return null;
  const want = b64u(crypto.createHmac('sha256', `email-unsub:${str(secret)}`).update(body).digest()).slice(0, 32);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const v = JSON.parse(unb64u(body).toString('utf8')); return v && v.e && normEmail(v.e) ? { account: str(v.a), list: str(v.b), email: v.e } : null; } catch { return null; }
}
/** `${baseUrl}?t=<token>`: the URL for the body link and the List-Unsubscribe header. */
export const unsubUrl = (baseUrl, token) => `${str(baseUrl)}${str(baseUrl).includes('?') ? '&' : '?'}t=${encodeURIComponent(token)}`;

/**
 * The page a recipient sees when they unsubscribe. It carries the SENDER's name and no other branding. A GET never acts
 * (a link scanner follows every link in an email): it shows one button, which POSTs; a mail client's RFC 8058 one-click
 * POST acts at once. Inline styles only (no script). state: 'confirm' | 'done' | 'bad' | 'error'.
 */
export function unsubscribePage({ state = 'confirm', sender = '', actionUrl = '' } = {}) {
  const who = str(sender).trim();
  const h1 = (t) => `<h1 style="font-size:22px;margin:0 0 12px">${escHtml(t)}</h1>`;
  const p = (t) => `<p style="font-size:15px;line-height:1.55;margin:0 0 16px;color:#333">${escHtml(t)}</p>`;
  let body;
  if (state === 'bad') body = h1('This link does not work') + p('It may have been copied only in part. Reply to the email and ask not to be contacted, and the sender will stop.');
  else if (state === 'error') body = h1('Something went wrong') + p('Your request was not saved. Please try the link again in a few minutes.');
  else if (state === 'done') body = h1('You are unsubscribed') + p(`You will not get more of these emails${who ? ` from ${who}` : ''}.`);
  else body = h1('Unsubscribe') + p(`Stop getting these emails${who ? ` from ${who}` : ''}?`) + `<form method="post" action="${escHtml(actionUrl)}" style="margin:0"><button type="submit" style="font:inherit;font-size:15px;font-weight:600;color:#fff;background:#1a1a1a;border:0;border-radius:10px;padding:12px 20px;cursor:pointer">Unsubscribe</button></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Unsubscribe</title></head><body style="margin:0;background:#f6f7f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a"><div style="max-width:460px;margin:10vh auto;background:#fff;border:1px solid #e3e6e8;border-radius:14px;padding:28px 24px;box-sizing:border-box;width:calc(100% - 32px)">${body}</div></body></html>`;
}

export const LEAD_BASES = Object.freeze(['customer', 'opted_in', 'public_business_address', 'other']);
export const BASIS_LABELS = Object.freeze({ customer: 'A customer', opted_in: 'Opted in', public_business_address: 'Publicly posted business address', other: 'Other' });
/** '' (none given), a basis, or null (given and not one). */
export function normLeadBasis(v) { const s = str(v).trim().toLowerCase().replace(/[\s-]+/g, '_'); if (!s) return ''; if (LEAD_BASES.includes(s)) return s; return ({ optin: 'opted_in', opted: 'opted_in', consent: 'opted_in', public: 'public_business_address', publicly_posted: 'public_business_address' })[s] ?? null; }
const STRICT = Object.freeze({ ca: 'Canada', de: 'Germany', at: 'Austria' });
const COUNTRY_NAMES = Object.freeze({ canada: 'ca', germany: 'de', deutschland: 'de', austria: 'at', 'österreich': 'at' });
export function strictCountryOf(lead = {}) {
  const c = str(lead.country || lead.fields?.country).trim().toLowerCase();
  const code = c.length === 2 ? c : COUNTRY_NAMES[c] || '';
  if (STRICT[code]) return STRICT[code];
  const tld = str(lead.email).toLowerCase().split('.').pop();
  return STRICT[tld] || '';
}
export function countryCaution(leads = []) {
  const hits = {}; for (const l of leads) { const n = strictCountryOf(l); if (n) hits[n] = (hits[n] || 0) + 1; }
  const names = Object.keys(hits); if (!names.length) return '';
  const total = Object.values(hits).reduce((a, b) => a + b, 0);
  return `${total} of these ${total === 1 ? 'address looks' : 'addresses look'} to be in ${names.join(' or ')}, where the rules on unsolicited business email are stricter. This is information only.`;
}
