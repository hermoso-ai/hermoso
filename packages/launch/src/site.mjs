import { RESERVED_PREFIX, LEAD_PATH, FORMS_JS_PATH, CONSENT_JS_PATH, contentTypeFor, extOf, isHtmlPath, isTextPath } from './runtime/constants.mjs';
import { attr } from './runtime/fields.mjs';

export { contentTypeFor, isHtmlPath, isTextPath };
export { credentialFields, leadFields } from './runtime/fields.mjs';

export const LIMITS = Object.freeze({
  maxFiles: 500,
  maxFileBytes: 25 * 1024 * 1024,
  maxSiteBytes: 100 * 1024 * 1024,
  maxPathLength: 200,
  maxVersionsKept: 20,
  maxTitle: 120,
});

const fail = (msg, status = 400, extra = {}) => { throw Object.assign(new Error(msg), { status, ...extra }); };

export const SLUG_MIN = 3, SLUG_MAX = 40;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
export const RESERVED_SLUGS = Object.freeze(new Set(['www', 'app', 'api', 'admin', 'root', 'mail', 'email', 'smtp', 'ns', 'ns1', 'ns2', 'ftp', 'cdn', 'static', 'assets']));
export function slugCheck(raw) {
  const s = String(raw == null ? '' : raw).trim().toLowerCase();
  if (!s) return { error: 'Pass a name for the site: lower-case letters, digits and dashes, e.g. spring-sale.' };
  if (s.length < SLUG_MIN || s.length > SLUG_MAX) return { error: `A site name is ${SLUG_MIN} to ${SLUG_MAX} characters; "${s.slice(0, 60)}" is ${s.length}.` };
  if (!SLUG_RE.test(s)) return { error: `"${s.slice(0, 60)}" is not a site name: use lower-case letters, digits and single dashes, starting and ending with a letter or digit.` };
  if (s.includes('--')) return { error: `"${s}" has a double dash, which is reserved for preview links (name--v2). Use single dashes.` };
  if (/^xn-/.test(s)) return { error: `"${s}" looks like a punycode name. Use plain letters and digits.` };
  if (RESERVED_SLUGS.has(s)) return { error: `"${s}" is reserved. Pick a name that says what the site is, e.g. ${s}-launch.` };
  return { slug: s };
}
/** "Spring Sale 2027!" → spring-sale-2027 (not checked; run slugCheck on it). */
export function suggestSlug(name) {
  const s = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, SLUG_MAX).replace(/-$/, '');
  return s.length >= SLUG_MIN ? s : `${s || 'site'}-site`.slice(0, SLUG_MAX);
}

const SEG_RE = /^[A-Za-z0-9_~@()+,=-][A-Za-z0-9._~@()+,=-]*$/;
/** '/index.html' from 'index.html', './index.html' or '/index.html'; null when the path is not one we can serve. */
export function normPath(raw) {
  let p = String(raw == null ? '' : raw).trim().replace(/\\/g, '/');
  if (p.startsWith('./')) p = p.slice(2);
  if (!p.startsWith('/')) p = '/' + p;
  if (p.length > LIMITS.maxPathLength + 1 || p.endsWith('/')) return null;
  const segs = p.slice(1).split('/');
  if (!segs.length || segs.some((s) => !s || s === '.' || s === '..' || !SEG_RE.test(s))) return null;
  return p;
}
const utf8 = new TextEncoder();
const b64decode = (s) => { const bin = atob(String(s).replace(/\s/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

/**
 * The site's files as a caller sent them → [{ path, bytes: Uint8Array }]. Accepts { html } (it becomes /index.html) and/or
 * files: [{ path, content, encoding?: 'utf-8'|'base64' }] or [{ path, bytes }]. Validates names, types, counts and sizes.
 */
export function normalizeFiles({ html, files } = {}, { requireIndex = true, limits = LIMITS } = {}) {
  const list = [];
  if (html !== undefined && html !== null && String(html) !== '') list.push({ path: '/index.html', bytes: utf8.encode(String(html)) });
  if (files != null && !Array.isArray(files)) fail('files is a list: [{ path, content }].');
  for (const f of Array.isArray(files) ? files : []) {
    if (!f || typeof f !== 'object') fail('Each file is { path, content } (or { path, bytes }).');
    const raw = f.path ?? f.file ?? f.name;
    const p = normPath(raw);
    if (!p) fail(`"${String(raw ?? '').slice(0, 120) || '(empty)'}" is not a file path a site can have: use a relative path like index.html, css/site.css or img/hero.webp (no ../ and no hidden files).`);
    if (p.startsWith(RESERVED_PREFIX)) fail(`${p} is reserved for the runtime's own files. Put the file somewhere else.`);
    if (!contentTypeFor(p)) fail(`${p}: a site holds web files only (html, css, js, json, txt, xml, svg, images, fonts, audio, video, pdf). ".${extOf(p) || '(none)'}" is not one of them.`);
    let bytes;
    if (f.bytes != null) bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
    else {
      const data = f.content ?? f.data;
      if (data == null) fail(`${p} has no content.`);
      const encoding = String(f.encoding || 'utf-8').toLowerCase() === 'base64' ? 'base64' : 'utf-8';
      if (encoding === 'utf-8' && !isTextPath(p)) fail(`${p} is a binary file: send it with encoding "base64".`);
      bytes = encoding === 'base64' ? b64decode(data) : utf8.encode(String(data));
    }
    list.push({ path: p, bytes });
  }
  const seen = new Set();
  for (const f of list) { if (seen.has(f.path)) fail(`${f.path} is listed twice.`); seen.add(f.path); }
  if (list.length > limits.maxFiles) fail(`That is ${list.length} files; a site takes up to ${limits.maxFiles}.`);
  if (requireIndex && !list.some((f) => f.path === '/index.html')) fail('A site needs an index.html at the top level.');
  let total = 0;
  for (const f of list) {
    if (f.bytes.length > limits.maxFileBytes) fail(`${f.path} is ${mb(f.bytes.length)}; one file may be up to ${mb(limits.maxFileBytes)}.`);
    total += f.bytes.length;
  }
  if (total > limits.maxSiteBytes) fail(`The files are ${mb(total)}; a site may be up to ${mb(limits.maxSiteBytes)} in all.`);
  return list;
}
export const mb = (b) => `${(b / 1048576).toFixed(b < 1048576 ? 2 : 1)} MB`;

export const MARK_BEGIN = '<!-- hermoso:begin -->';
export const MARK_END = '<!-- hermoso:end -->';
const MARK_BLOCK_RE = /<!-- hermoso:begin -->[\s\S]*?<!-- hermoso:end -->\n?/g;
const ADDED_INPUT_RE = /<input\b[^>]*\sdata-hermoso(?:=["'][^"']*["'])?[^>]*>/gi;
export function stripInjected(html) {
  return String(html || '').replace(MARK_BLOCK_RE, '').replace(ADDED_INPUT_RE, '')
    .replace(new RegExp(`<form action="${LEAD_PATH}" method="post" data-hermoso-form`, 'gi'), '<form')
    .replace(/\sdata-hermoso-form(?:=["'][^"']*["'])?/gi, '');
}
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const LEAD_ATTR = 'data-hermoso-lead';
const LEAD_ATTR_RE = /\sdata-hermoso-lead(?=[\s=>/])/i;
const LEAD_ACTION_RE = /^\.?\/?_hermoso\/lead\/?$/;
export function optsIntoLeads(tag) {
  if (LEAD_ATTR_RE.test(tag)) return true;
  const action = attr(tag, 'action');
  return action != null && LEAD_ACTION_RE.test(action.trim());
}
/** Point opted-in forms at the lead endpoint, with a hidden page field and a honeypot. → { html, forms } */
export function wireForms(html, { path = '/index.html' } = {}) {
  let forms = 0;
  const out = String(html || '').replace(/<form\b[^>]*>/gi, (tag) => {
    if (!optsIntoLeads(tag)) return tag;
    forms++;
    let t = tag.replace(/\s(action|method|data-hermoso-form)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/\sdata-hermoso-form(?=[\s>/])/gi, '');
    if (!LEAD_ATTR_RE.test(t)) t = t.replace(/^<form\b/i, '<form ' + LEAD_ATTR);
    t = t.replace(/^<form\b/i, '<form action="' + LEAD_PATH + '" method="post" data-hermoso-form');
    return t + '<input type="hidden" name="_page" value="' + escAttr(path) + '" data-hermoso><input type="text" name="_hp" value="" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-10000px;width:1px;height:1px;opacity:0" data-hermoso>';
  });
  return { html: out, forms };
}
/**
 * Add the forms helper (and, when asked, the cookie banner and an analytics snippet) to <head>, and wire the forms.
 * Idempotent. → { html, forms }
 */
export function injectHtml(html, { path = '/index.html', consent = false, headSnippet = '' } = {}) {
  let h = stripInjected(html);
  const head = [MARK_BEGIN];
  if (consent) head.push(`<script src="${CONSENT_JS_PATH}"></script>`);
  if (headSnippet) head.push(String(headSnippet));
  head.push(`<script defer src="${FORMS_JS_PATH}"></script>`, MARK_END);
  const block = head.join('\n') + '\n';
  const charset = /<head\b[^>]*>\s*(<meta\s+charset\s*=[^>]*>)/i;
  if (charset.test(h)) h = h.replace(charset, (m) => `${m}${block}`);
  else if (/<head\b[^>]*>/i.test(h)) h = h.replace(/<head\b[^>]*>/i, (m) => `${m}${block}`);
  else if (/<html\b[^>]*>/i.test(h)) h = h.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>\n${block}</head>`);
  else h = `${block}${h}`;
  return wireForms(h, { path });
}
export const titleOf = (html) => { const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || '')); return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxTitle) : ''; };
