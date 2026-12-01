
/** Paths the runtime answers itself. A site file under this prefix is refused at build time. */
export const RESERVED_PREFIX = '/_hermoso/';
export const LEAD_PATH = '/_hermoso/lead';
export const FORMS_JS_PATH = '/_hermoso/forms.js';
export const CONSENT_JS_PATH = '/_hermoso/consent.js';
export const ACCESS_PATH = '/_hermoso/access';
export const CRON_PATH = '/_hermoso/cron';

/** Optional server code: an ordinary Workers module (export default { fetch, scheduled }). */
export const FUNCTIONS_ENTRY = '/functions/_worker.js';
/** Optional site config: { api: ['/api/'], crons: ['*\/5 * * * *'], redirects: [...], payments: { prices: {...} } }. */
export const SITE_CONFIG = '/hermoso.json';
/** Netlify-style redirect rules: `/from /to [status]` per line. */
export const REDIRECTS_FILE = '/_redirects';
/** Email templates: emails/<name>.html (+ optional emails/<name>.txt). Private once registered. */
export const EMAIL_DIR = '/emails/';

/** Server code and config files are never served to visitors. */
export const PRIVATE_PATH_RE = /^\/(functions\/|hermoso\.json$|_redirects$)/;
/** A path the runtime never serves: server code, config and (once registered) the email templates. */
export const notServedPath = (p, site) => PRIVATE_PATH_RE.test(String(p)) || (!!site?.emails && String(p).startsWith(EMAIL_DIR));

/** Binding names a site secret may not take. */
export const RESERVED_SECRET_NAMES = Object.freeze(['DB', 'FILES', 'KV', 'ROOMS', 'EMAIL', 'SITE', 'ASSETS', 'HERMOSO_CRON_KEY', 'LEAD_WEBHOOK_URL']);
export const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

export const CONTENT_TYPES = Object.freeze({
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json',
  txt: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8', csv: 'text/csv; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
  pdf: 'application/pdf',
});
const TEXT_EXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'map', 'webmanifest', 'txt', 'xml', 'csv', 'svg']);
export const extOf = (p) => { const m = /\.([a-z0-9]+)$/i.exec(String(p || '')); return m ? m[1].toLowerCase() : ''; };
export const contentTypeFor = (p) => (String(p || '') === REDIRECTS_FILE ? 'text/plain; charset=utf-8' : CONTENT_TYPES[extOf(p)] || null);
export const isHtmlPath = (p) => /\.html?$/i.test(String(p || ''));
export const isTextPath = (p) => String(p || '') === REDIRECTS_FILE || TEXT_EXT.has(extOf(p));

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function safeEqual(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
