import { RESERVED_PREFIX } from './constants.mjs';

export const MAX_REDIRECTS = 200;
const STATUSES = new Set([200, 301, 302, 303, 307, 308]);
const okFrom = (s) => /^\/[^\s?#]*$/.test(s) && !s.startsWith(RESERVED_PREFIX) && (s.indexOf('*') === -1 || s.indexOf('*') === s.length - 1);
const okTo = (s, status) => (status === 200 ? /^\/[^\s#]*$/.test(s) && !s.startsWith(RESERVED_PREFIX) && !s.includes('*') : /^(\/[^\s]*|https?:\/\/[^\s/]+[^\s]*)$/.test(s));

function oneRule(from, to, statusRaw, where) {
  const status = statusRaw == null || statusRaw === '' ? 301 : Number(String(statusRaw).replace(/!$/, ''));
  if (!STATUSES.has(status)) return { error: `${where}: status ${statusRaw} is not one of 301, 302, 303, 307, 308 or 200.` };
  if (!okFrom(String(from ?? ''))) return { error: `${where}: "${String(from ?? '').slice(0, 80)}" is not a path to redirect from (it starts with /, and a * may only end it).` };
  if (!okTo(String(to ?? ''), status)) return { error: `${where}: "${String(to ?? '').slice(0, 80)}" is not a place to send visitors (${status === 200 ? 'a 200 rewrite serves another path of this site' : 'a path such as /new or a full https:// address'}).` };
  return { rule: { from: String(from), to: String(to), status } };
}

/** `_redirects` text → { rules, errors }. */
export function parseRedirects(text) {
  const rules = [], errors = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    const t = line.replace(/(^|\s)#.*$/, '').trim();
    if (!t) return;
    const parts = t.split(/\s+/);
    if (parts.length < 2 || parts.length > 3) { errors.push(`_redirects line ${i + 1}: write "/from /to" or "/from /to 301".`); return; }
    const r = oneRule(parts[0], parts[1], parts[2], `_redirects line ${i + 1}`);
    if (r.error) errors.push(r.error); else rules.push(r.rule);
  });
  return { rules, errors };
}

/** hermoso.json { redirects } → { rules, errors }. */
export function redirectsFromConfig(cfg) {
  const rules = [], errors = [];
  if (cfg && cfg.redirects != null && !Array.isArray(cfg.redirects)) return { rules, errors: ['hermoso.json redirects is a list: [{ "from": "/old", "to": "/new", "status": 301 }].'] };
  (cfg && Array.isArray(cfg.redirects) ? cfg.redirects : []).forEach((x, i) => {
    if (!x || typeof x !== 'object') { errors.push(`hermoso.json redirects[${i}] is { from, to, status }.`); return; }
    const r = oneRule(x.from, x.to, x.status, `hermoso.json redirects[${i}]`);
    if (r.error) errors.push(r.error); else rules.push(r.rule);
  });
  return { rules, errors };
}

/** Both sources, `_redirects` first, capped. → { rules, errors } */
export function siteRedirects({ redirectsText = null, config = null } = {}) {
  const a = redirectsText == null ? { rules: [], errors: [] } : parseRedirects(redirectsText);
  const b = redirectsFromConfig(config);
  const rules = [...a.rules, ...b.rules], errors = [...a.errors, ...b.errors];
  if (rules.length > MAX_REDIRECTS) errors.push(`That is ${rules.length} redirects; a site takes up to ${MAX_REDIRECTS}.`);
  return { rules: rules.slice(0, MAX_REDIRECTS), errors };
}

const reEsc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
/** The first rule that answers a request path → { status, location } (the query carried over), or null. */
export function matchRedirect(pathname, search, rules) {
  if (!Array.isArray(rules) || !rules.length) return null;
  const p0 = String(pathname || '/');
  for (const r of rules) {
    const names = [];
    const splat = r.from.endsWith('*');
    let src = reEsc(splat ? r.from.slice(0, -1) : r.from).replace(/:([A-Za-z][A-Za-z0-9_]*)/g, (_, n) => { names.push(n); return '([^/]+)'; });
    if (splat) { names.push('splat'); src += '(.*)'; } else if (src.length > 1) src = src.replace(/\/$/, '') + '/?';
    const m = new RegExp(`^${src}$`).exec(p0);
    if (!m) continue;
    let to = r.to;
    names.map((n, i) => [n, m[i + 1] ?? '']).sort((a, b) => b[0].length - a[0].length).forEach(([n, v]) => { to = to.split(`:${n}`).join(v); });
    if (search && !to.includes('?')) to += search;
    if (r.status !== 200 && to === p0 + (search || '')) continue;
    return { status: r.status, location: to };
  }
  return null;
}

/** The nearest 404.html for a missing path; null when the site ships none. */
export function notFoundPath(pathname, files) {
  const has = (k) => Object.prototype.hasOwnProperty.call(files || {}, k);
  const segs = String(pathname || '/').split('/').filter(Boolean);
  for (let i = segs.length; i >= 0; i--) { const p = `/${segs.slice(0, i).join('/')}${i ? '/' : ''}404.html`; if (has(p)) return p; }
  return null;
}
