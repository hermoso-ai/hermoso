import { ACCESS_PATH, esc, safeEqual } from './constants.mjs';

export { ACCESS_PATH };
export const REVIEW_PARAM = 'hermoso_review';
export const ACCESS_LIMITS = Object.freeze({ minPassword: 6, maxPassword: 200, iterations: 60_000, sessionDays: 7, maxReviewHours: 720, maxPaths: 20 });
export const accessCookie = (slug) => `hacc_${String(slug).replace(/-/g, '_')}`;
export const reviewCookie = (slug) => `hrev_${String(slug).replace(/-/g, '_')}`;

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const randomHex = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function sign(key, data) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}
export async function hashPassword(password, salt, iter = ACCESS_LIMITS.iterations) {
  const k = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: iter, hash: 'SHA-256' }, k, 256));
}

/** New access input + the current setting → { access } (null means public) or { error }. */
export async function accessSettings(input = {}, cur = null) {
  if (input.public === true) return { access: null };
  let paths = cur?.paths?.length ? cur.paths : ['/'];
  if (input.paths != null) {
    const list = (Array.isArray(input.paths) ? input.paths : String(input.paths).split(',')).map((p) => String(p).trim()).filter(Boolean);
    if (!list.length || list.length > ACCESS_LIMITS.maxPaths || list.some((p) => !/^\/[A-Za-z0-9._~\-/]*$/.test(p) || p.startsWith('/_hermoso'))) return { error: `paths are up to ${ACCESS_LIMITS.maxPaths} path prefixes such as /members or /drafts ("/" is the whole site).` };
    paths = [...new Set(list)];
  }
  let password = cur?.password || null;
  if (input.password != null) {
    const pw = String(input.password);
    if (pw.length < ACCESS_LIMITS.minPassword || pw.length > ACCESS_LIMITS.maxPassword) return { error: `The password is ${ACCESS_LIMITS.minPassword} to ${ACCESS_LIMITS.maxPassword} characters.` };
    const salt = randomHex(12);
    password = { salt, hash: await hashPassword(pw, salt), iter: ACCESS_LIMITS.iterations };
  }
  if (input.password === null) password = null;
  const previews = input.previews != null ? input.previews !== false : (cur ? cur.previews !== false : true);
  if (!password && !previews) return { access: null };
  const key = input.revoke === true || !cur?.key ? randomHex(32) : cur.key;
  return { access: { v: 1, key, ...(password ? { password } : {}), paths: password ? paths : [], previews } };
}

/** A short description of the setting. */
export function accessWords(a) {
  if (!a) return 'public (anyone with the address)';
  const parts = [];
  if (a.password) parts.push(a.paths?.length === 1 && a.paths[0] === '/' ? 'the whole site needs the password' : `${(a.paths || []).join(', ')} need the password`);
  if (a.previews) parts.push(a.password ? 'preview links need the password or a review link' : 'preview links open only with a review link');
  return parts.join('; ');
}

/** A signed review-link token: version 0 means every version (and the live address). */
export async function reviewToken(access, slug, { version = 0, expiresAt }) {
  const exp = Math.floor(Number(expiresAt) / 1000);
  return `${exp}.${Number(version) || 0}.${await sign(access.key, `review.${slug}.${Number(version) || 0}.${exp}`)}`;
}
async function reviewOk(access, slug, token, version, now) {
  const m = /^(\d{9,11})\.(\d{1,6})\.([A-Za-z0-9_-]{20,})$/.exec(String(token || ''));
  if (!m || !access?.key) return false;
  if (Number(m[1]) * 1000 < now) return false;
  if (Number(m[2]) !== 0 && Number(m[2]) !== Number(version || 0)) return false;
  return safeEqual(m[3], await sign(access.key, `review.${slug}.${m[2]}.${m[1]}`));
}
async function sessionOk(access, slug, val, now) {
  const m = /^(\d{9,11})\.([A-Za-z0-9_-]{20,})$/.exec(String(val || ''));
  if (!m || Number(m[1]) * 1000 < now) return false;
  return safeEqual(m[2], await sign(access.key, `pw.${slug}.${m[1]}`));
}
async function sessionValue(access, slug, now) { const exp = Math.floor(now / 1000) + ACCESS_LIMITS.sessionDays * 86400; return `${exp}.${await sign(access.key, `pw.${slug}.${exp}`)}`; }
const cookieOf = (request, name) => { const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(request.headers.get('cookie') || ''); return m ? decodeURIComponent(m[1]) : null; };

export function gatePage({ next = '/', wrong = false } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Private page</title>`
    + '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fafafa;color:#0a0a0a;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;padding:16px}main{width:100%;max-width:360px}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 16px;color:#444}input,button{box-sizing:border-box;width:100%;font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #d4d4d4;margin:0 0 10px}button{background:#0a0a0a;color:#fff;border-color:#0a0a0a;cursor:pointer}.err{color:#b42318}</style>'
    + `</head><body><main><h1>This page is private</h1><p>Enter the password its owner gave you.</p>${wrong ? '<p class="err" role="alert">That password is not right.</p>' : ''}`
    + `<form method="post" action="${ACCESS_PATH}"><input type="hidden" name="next" value="${esc(next)}"><input type="password" name="password" aria-label="Password" placeholder="Password" required autofocus autocomplete="current-password"><button type="submit">Open</button></form></main></body></html>`;
}

const gateHeaders = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
/**
 * The gate, run before anything else is served. → null (let the request through) or { status, headers, body }.
 * target: { slug, version|null }.
 */
export async function accessGate(request, site, target, { now = Date.now() } = {}) {
  const a = site?.access;
  if (!a || !a.key) return null;
  const url = new URL(request.url);
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  const isPreview = !!target.version;
  const gatedPath = !!a.password && (a.paths || []).some((p) => p === '/' || url.pathname === p || url.pathname.startsWith(p.endsWith('/') ? p : p + '/'));
  if (!((isPreview && a.previews) || gatedPath || url.pathname === ACCESS_PATH)) return null;
  const tok = url.searchParams.get(REVIEW_PARAM);
  if (tok) {
    if (!(await reviewOk(a, target.slug, tok, target.version || 0, now))) return { status: 403, headers: gateHeaders, body: gatePage({ next: url.pathname }).replace('This page is private', 'This review link has expired') };
    url.searchParams.delete(REVIEW_PARAM);
    const exp = Number(tok.split('.')[0]) * 1000;
    return { status: 302, headers: { location: url.pathname + (url.search || ''), 'set-cookie': `${reviewCookie(target.slug)}=${encodeURIComponent(tok)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(1, Math.floor((exp - now) / 1000))}${secure}`, 'cache-control': 'no-store' } };
  }
  if (url.pathname === ACCESS_PATH && request.method.toUpperCase() === 'POST') {
    let pw = '', next = '/';
    try { const f = await request.formData(); pw = String(f.get('password') || ''); next = String(f.get('next') || '/'); } catch {  }
    if (!/^\/(?!\/)[^\s\\]*$/.test(next)) next = '/';
    const good = a.password && pw.length <= ACCESS_LIMITS.maxPassword && safeEqual(await hashPassword(pw, a.password.salt, a.password.iter || ACCESS_LIMITS.iterations), a.password.hash);
    if (!good) return { status: 401, headers: gateHeaders, body: gatePage({ next, wrong: true }) };
    return { status: 303, headers: { location: next, 'set-cookie': `${accessCookie(target.slug)}=${encodeURIComponent(await sessionValue(a, target.slug, now))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ACCESS_LIMITS.sessionDays * 86400}${secure}`, 'cache-control': 'no-store' } };
  }
  if (await reviewOk(a, target.slug, cookieOf(request, reviewCookie(target.slug)), target.version || 0, now)) return null;
  if (a.password && await sessionOk(a, target.slug, cookieOf(request, accessCookie(target.slug)), now)) return null;
  if (!a.password) return { status: 403, headers: gateHeaders, body: gatePage({ next: url.pathname }).replace('Enter the password its owner gave you.', 'This preview opens with a review link from its owner.').replace(/<form[\s\S]*<\/form>/, '') };
  return { status: 401, headers: gateHeaders, body: gatePage({ next: url.pathname + url.search }) };
}
