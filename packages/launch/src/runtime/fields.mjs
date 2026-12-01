
/** Field names that ask for a password, a code, a card or a wallet secret. Such a field is never stored as a lead. */
export const SENSITIVE_NAME_RE = /(^|[^a-z])(pass(word|wd|code|phrase)?|pwd|pin|otp|one[-_ ]?time[-_ ]?(code|password)|2fa|mfa|totp|cvv2?|cvc|csc|card[-_ ]?(number|num|no|code)|cc[-_ ]?(number|num|exp|csc|cvv)|credit[-_ ]?card|security[-_ ]?code|expiry|exp[-_ ]?date|ssn|social[-_ ]?security|seed([-_ ]?phrase)?|mnemonic|recovery[-_ ]?(phrase|key|words)|secret[-_ ]?(phrase|key)|private[-_ ]?key|wallet[-_ ]?(key|phrase|seed)|iban|routing[-_ ]?(number|no)|account[-_ ]?(number|no))([^a-z]|$)/i;
const SENSITIVE_AUTOCOMPLETE = /\b(current-password|new-password|one-time-code|cc-number|cc-csc|cc-exp|cc-exp-month|cc-exp-year|cc-name|cc-type)\b/i;

export const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null; };

/** Every field on an HTML page that asks for a credential: [{ path, field, why }]. */
export function credentialFields(html, path = '/index.html') {
  const out = [];
  for (const m of String(html || '').matchAll(/<(input|textarea|select)\b[^>]*>/gi)) {
    const tag = m[0];
    const type = String(attr(tag, 'type') || '').toLowerCase();
    if (type === 'hidden' && /data-hermoso/i.test(tag)) continue;
    const label = attr(tag, 'name') || attr(tag, 'id') || attr(tag, 'placeholder') || type || m[1];
    if (type === 'password') { out.push({ path, field: label, why: 'a password field' }); continue; }
    const ac = attr(tag, 'autocomplete') || '';
    if (SENSITIVE_AUTOCOMPLETE.test(ac)) { out.push({ path, field: label, why: `autocomplete="${ac}" asks for a saved password, code or card` }); continue; }
    for (const a of ['name', 'id']) { const v = attr(tag, a); if (v && SENSITIVE_NAME_RE.test(v)) { out.push({ path, field: v, why: 'its name asks for a password, code, card number or wallet secret' }); break; } }
  }
  return out;
}

const STD = { email: 'email', 'e-mail': 'email', e_mail: 'email', mail: 'email', email_address: 'email', emailaddress: 'email',
  name: 'name', full_name: 'name', fullname: 'name', your_name: 'name', first_name: 'first_name', firstname: 'first_name',
  last_name: 'last_name', lastname: 'last_name', phone: 'phone', tel: 'phone', telephone: 'phone', mobile: 'phone',
  company: 'company', organization: 'company', organisation: 'company', message: 'message', comments: 'message', note: 'message' };
const KEY_RE = /^[a-z0-9_]{1,40}$/;
export const LEAD_MAX_FIELDS = 20, LEAD_MAX_VALUE = 2000;

/**
 * A raw form body → { email, fields, dropped } or { error }. Internal fields (_page, _hp, _next) and credential-shaped
 * fields are dropped, keys are normalised, values are capped. A lead needs a valid email.
 */
export function leadFields(input) {
  const fields = {}; const dropped = [];
  for (const [k0, v0] of Object.entries(input || {})) {
    if (String(k0).startsWith('_')) continue;
    const k1 = String(k0).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (SENSITIVE_NAME_RE.test(k1)) { dropped.push(k1); continue; }
    const k = STD[k1] || k1;
    if (!KEY_RE.test(k)) { dropped.push(k1.slice(0, 40)); continue; }
    if (Object.keys(fields).length >= LEAD_MAX_FIELDS) { dropped.push(k); continue; }
    const v = Array.isArray(v0) ? v0.map(String).join(', ') : String(v0 ?? '');
    fields[k] = v.slice(0, LEAD_MAX_VALUE);
  }
  const email = String(fields.email || '').trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/.test(email)) return { error: 'Enter a valid email address.' };
  fields.email = email;
  return { email, fields, dropped };
}
