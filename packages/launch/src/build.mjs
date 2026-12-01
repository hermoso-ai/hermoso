import { normalizeFiles, injectHtml, titleOf, isHtmlPath, contentTypeFor } from './site.mjs';
import { FUNCTIONS_ENTRY, SITE_CONFIG, REDIRECTS_FILE, EMAIL_DIR } from './runtime/constants.mjs';
import { siteRedirects } from './runtime/redirects.mjs';

export const EMAIL_LIMITS = Object.freeze({ maxTemplates: 20, maxTemplateBytes: 100 * 1024, nameRe: /^[a-z0-9][a-z0-9_-]{0,39}$/ });
const dec = new TextDecoder();
const enc = new TextEncoder();
const hexOf = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (bytes) => hexOf(await crypto.subtle.digest('SHA-256', bytes));

/** emails/<name>.html (+ <name>.txt) paths → { templates: { name: { html: path, text?: path } }, errors }. */
export function templateFilesOf(paths) {
  const t = {}, errors = [];
  for (const p of paths) {
    if (!p.startsWith(EMAIL_DIR)) continue;
    const m = /^\/emails\/([^/]+)\.(html|txt)$/.exec(p);
    if (!m) { errors.push(`${p}: an email template is emails/<name>.html, with an optional emails/<name>.txt.`); continue; }
    if (!EMAIL_LIMITS.nameRe.test(m[1])) { errors.push(`${p}: a template name is lower-case letters, digits, - and _ (up to 40).`); continue; }
    (t[m[1]] ||= {})[m[2] === 'html' ? 'html' : 'text'] = p;
  }
  for (const [n, v] of Object.entries(t)) if (!v.html) errors.push(`emails/${n}.txt has no emails/${n}.html beside it.`);
  if (Object.keys(t).length > EMAIL_LIMITS.maxTemplates) errors.push(`A site holds at most ${EMAIL_LIMITS.maxTemplates} email templates.`);
  return { templates: Object.fromEntries(Object.entries(t).filter(([, v]) => v.html)), errors };
}

/** hermoso.json payments.prices → { prices: { key: { name, amount, currency } } | null, errors }. */
export function parsePrices(cfg) {
  const raw = cfg?.payments?.prices;
  if (raw == null) return { prices: null, errors: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { prices: null, errors: ['hermoso.json payments.prices is an object: { "pro": { "name": "Pro", "amount": 1900, "currency": "usd" } }.'] };
  const prices = {}, errors = [];
  for (const [k, v] of Object.entries(raw)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(k)) { errors.push(`payments.prices key "${k.slice(0, 40)}" is lower-case letters, digits, - and _.`); continue; }
    if (!v || !String(v.name || '').trim() || !Number.isInteger(v.amount) || v.amount < 50 || !/^[a-z]{3}$/.test(String(v.currency || ''))) { errors.push(`payments.prices.${k} needs name, amount (an integer in the smallest currency unit, at least 50) and a 3-letter currency.`); continue; }
    prices[k] = { name: String(v.name).slice(0, 120), amount: v.amount, currency: String(v.currency) };
  }
  return { prices: Object.keys(prices).length ? prices : null, errors };
}

/**
 * Build a site.
 *   input     { html?, files? } as normalizeFiles takes them, or already-normalized [{ path, bytes }]
 *   options   { consent: false, headSnippet: '', requireIndex: true }
 * → { files: [{ path, bytes, type, hash }], manifest, settings }   or throws an Error listing every problem.
 */
export async function buildSite(input, { consent = false, headSnippet = '', requireIndex = true } = {}) {
  const entries = Array.isArray(input) ? normalizeFiles({ files: input }, { requireIndex }) : normalizeFiles(input, { requireIndex });
  const byPath = new Map(entries.map((e) => [e.path, e.bytes]));
  const text = (p) => (byPath.has(p) ? dec.decode(byPath.get(p)) : null);
  const errors = [];

  let cfg = null;
  if (byPath.has(SITE_CONFIG)) {
    try { cfg = JSON.parse(text(SITE_CONFIG) || '{}'); } catch { errors.push('hermoso.json is not valid JSON.'); }
    if (cfg != null && (typeof cfg !== 'object' || Array.isArray(cfg))) { errors.push('hermoso.json is an object, e.g. {"api": ["/api/"]}.'); cfg = null; }
  }
  const backend = byPath.has(FUNCTIONS_ENTRY) || !!(cfg && (cfg.api != null || cfg.crons != null));
  const config = {};
  if (cfg?.api != null) {
    if (!Array.isArray(cfg.api) || cfg.api.some((p) => typeof p !== 'string' || !/^\/[A-Za-z0-9._~\-/]*$/.test(p) || p.startsWith('/_hermoso'))) errors.push('hermoso.json api is a list of path prefixes, e.g. ["/api/"].');
    else config.api = cfg.api;
  }
  if (cfg?.crons != null) {
    if (!Array.isArray(cfg.crons) || cfg.crons.length > 5 || cfg.crons.some((c) => typeof c !== 'string' || c.trim().split(/\s+/).length !== 5)) errors.push('hermoso.json crons is up to 5 cron expressions, e.g. ["*/15 * * * *"].');
    else config.crons = cfg.crons;
  }
  const pr = parsePrices(cfg); errors.push(...pr.errors);
  const rd = siteRedirects({ redirectsText: text(REDIRECTS_FILE), config: cfg }); errors.push(...rd.errors);
  const tpl = templateFilesOf([...byPath.keys()]); errors.push(...tpl.errors);
  for (const v of Object.values(tpl.templates)) for (const p of Object.values(v)) if (byPath.get(p).length > EMAIL_LIMITS.maxTemplateBytes) errors.push(`${p} is larger than ${EMAIL_LIMITS.maxTemplateBytes / 1024} KB.`);
  if (errors.length) throw Object.assign(new Error(`The site did not build: ${errors.slice(0, 5).join(' ')}`), { status: 400, errors });

  const emailBodies = Object.keys(tpl.templates).length
    ? Object.fromEntries(Object.entries(tpl.templates).map(([n, v]) => [n, { html: text(v.html), ...(v.text ? { text: text(v.text) } : {}) }])) : null;

  const out = []; const manifestFiles = {}; let forms = 0;
  for (const e of entries) {
    let bytes = e.bytes, f = 0;
    if (isHtmlPath(e.path) && !e.path.startsWith(EMAIL_DIR)) {
      const inj = injectHtml(dec.decode(bytes), { path: e.path, consent, headSnippet });
      f = inj.forms; bytes = enc.encode(inj.html);
    }
    const hash = await sha256(bytes);
    const type = contentTypeFor(e.path);
    out.push({ path: e.path, bytes, type, hash });
    manifestFiles[e.path] = { h: hash, t: type, b: bytes.length, ...(f ? { f } : {}) };
    forms += f;
  }
  const index = byPath.has('/index.html') ? titleOf(text('/index.html')) : '';
  return {
    files: out,
    manifest: { v: 1, files: manifestFiles, ...(rd.rules.length ? { redirects: rd.rules } : {}) },
    settings: {
      title: index, forms, backend,
      ...(backend ? { config } : {}),
      ...(emailBodies ? { emails: tpl.templates, emailBodies } : {}),
      ...(pr.prices ? { prices: pr.prices } : {}),
      ...(consent ? { consent: { banner: true, privacy: true, siteName: index || '', updatedAt: Date.now() } } : {}),
    },
  };
}
