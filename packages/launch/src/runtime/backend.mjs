import { RESERVED_PREFIX, CRON_PATH, SECRET_NAME_RE, RESERVED_SECRET_NAMES, safeEqual } from './constants.mjs';

export const BACKEND_PREFIX = RESERVED_PREFIX;
export { CRON_PATH };
export const UPLOAD_LIMITS = Object.freeze({ maxBytes: 10 * 1024 * 1024, types: Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'video/mp4', 'audio/mpeg']) });
export const AUTH_LIMITS = Object.freeze({ minPassword: 8, sessionDays: 30, magicLinkMinutes: 15, pbkdf2Iterations: 100_000, attemptsPerHour: 20 });
export const USERS_TABLE = '_hermoso_users';

/** null, or why a secret name may not be used. */
export function secretNameRefusal(name) {
  const n = String(name || '');
  if (!SECRET_NAME_RE.test(n)) return `A secret name is UPPER_CASE letters, digits and underscores, starting with a letter (e.g. STRIPE_SECRET_KEY); "${n.slice(0, 40)}" is not.`;
  if (RESERVED_SECRET_NAMES.includes(n)) return `${n} is the name of a built-in binding; pick another.`;
  return null;
}
/** Which requests go to the site's own code: /api/* by default, or the prefixes hermoso.json names. */
export function routesToFunctions(pathname, cfg) {
  const prefixes = Array.isArray(cfg?.api) && cfg.api.length ? cfg.api : ['/api/'];
  return prefixes.some((p) => typeof p === 'string' && p.startsWith('/') && pathname.startsWith(p));
}

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomToken = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
export async function pbkdf2(password, salt, iterations = AUTH_LIMITS.pbkdf2Iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations, hash: 'SHA-256' }, key, 256));
}
const hexOf = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hexOf(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const bad = (status, error) => json(status, { ok: false, error });
const cookieOf = (req, name) => { const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.get('cookie') || ''); return m ? m[1] : null; };
const SESSION_COOKIE = 'hs_session';
const sessionCookie = (token, origin, maxAge) => `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${origin.startsWith('https:') ? '; Secure' : ''}`;

const USERS_DDL = `CREATE TABLE IF NOT EXISTS ${USERS_TABLE} (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, pw TEXT, salt TEXT, google TEXT, created INTEGER NOT NULL, disabled INTEGER NOT NULL DEFAULT 0)`;
export async function ensureUsers(env) { await env.DB.prepare(USERS_DDL).run(); }
const DISABLED_MSG = 'This account is disabled. Contact the site’s owner.';
const isDisabled = (u) => !!Number(u?.disabled || 0);
async function newSession(env, origin, user) {
  const token = randomToken();
  await env.KV.put(`session:${token}`, JSON.stringify({ id: user.id, email: user.email, at: Date.now() }), { expirationTtl: AUTH_LIMITS.sessionDays * 86400 });
  return sessionCookie(token, origin, AUTH_LIMITS.sessionDays * 86400);
}
/** The signed-in end user of this site, or null. The site's own code can call it with the same env. */
export async function currentUser(request, env) {
  const t = cookieOf(request, SESSION_COOKIE);
  if (!t || !/^[A-Za-z0-9_-]{20,}$/.test(t)) return null;
  const v = await env.KV.get(`session:${t}`);
  if (!v) return null;
  const s = JSON.parse(v);
  const revoked = Number((await env.KV.get(`revoked:${s.id}`)) || 0);
  if (revoked && revoked >= Number(s.at || 0)) { await env.KV.delete(`session:${t}`); return null; }
  return s;
}
async function rateHit(env, key, max) {
  const k = `rate:${key}:${Math.floor(Date.now() / 3600_000)}`;
  const n = Number((await env.KV.get(k)) || 0) + 1;
  await env.KV.put(k, String(n), { expirationTtl: 3700 });
  return n > max;
}
async function readBody(request) {
  const ct = request.headers.get('content-type') || '';
  if (ct.includes('application/json')) { try { return await request.json(); } catch { return {}; } }
  if (ct.includes('form')) { const f = await request.formData(); return Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === 'string')); }
  return {};
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
async function authRoute(request, env, sub, origin) {
  await ensureUsers(env);
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
  if (sub === 'me') { const u = await currentUser(request, env); return json(200, { ok: true, user: u ? { id: u.id, email: u.email } : null }); }
  if (sub === 'logout') { const t = cookieOf(request, SESSION_COOKIE); if (t) await env.KV.delete(`session:${t}`); return json(200, { ok: true }, { 'set-cookie': sessionCookie('', origin, 0) }); }
  if (sub === 'google') {
    const id = env.GOOGLE_CLIENT_ID; if (!id) return bad(501, 'Google sign-in needs the site secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.');
    const state = randomToken(16); await env.KV.put(`oauth:${state}`, '1', { expirationTtl: 600 });
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [k, v] of Object.entries({ client_id: id, redirect_uri: `${origin}/_hermoso/auth/google/callback`, response_type: 'code', scope: 'openid email', state, prompt: 'select_account' })) u.searchParams.set(k, v);
    return new Response(null, { status: 302, headers: { location: u.toString() } });
  }
  if (sub === 'google/callback') {
    const url = new URL(request.url); const state = url.searchParams.get('state') || '';
    if (!state || !(await env.KV.get(`oauth:${state}`))) return bad(400, 'That sign-in link expired. Try again.');
    await env.KV.delete(`oauth:${state}`);
    const tokenRes = await fetch(env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: url.searchParams.get('code') || '', client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET || '', redirect_uri: `${origin}/_hermoso/auth/google/callback`, grant_type: 'authorization_code' }) });
    const tok = await tokenRes.json().catch(() => ({}));
    const info = tok.id_token ? JSON.parse(atob(tok.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) : null;
    if (!info?.email || info.email_verified === false) return bad(400, 'Google did not confirm an email address.');
    const email = String(info.email).toLowerCase();
    let u = await env.DB.prepare(`SELECT id, email, disabled FROM ${USERS_TABLE} WHERE email = ?`).bind(email).first();
    if (isDisabled(u)) return bad(403, DISABLED_MSG);
    if (!u) { u = { id: randomToken(12), email }; await env.DB.prepare(`INSERT INTO ${USERS_TABLE} (id, email, google, created) VALUES (?, ?, ?, ?)`).bind(u.id, email, String(info.sub || ''), Date.now()).run(); }
    return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': await newSession(env, origin, u) } });
  }
  if (request.method !== 'POST' && sub !== 'magic') return bad(405, 'POST only.');
  if (await rateHit(env, `auth:${ip}`, AUTH_LIMITS.attemptsPerHour)) return bad(429, 'Too many attempts. Try again in an hour.');
  const b = sub === 'magic' && request.method === 'GET' ? {} : await readBody(request);
  const email = String(b.email || '').trim().toLowerCase();
  if (sub === 'signup' || sub === 'login') {
    if (!EMAIL_RE.test(email)) return bad(400, 'Enter a valid email address.');
    const password = String(b.password || '');
    if (sub === 'signup') {
      if (password.length < AUTH_LIMITS.minPassword) return bad(400, `Use a password of at least ${AUTH_LIMITS.minPassword} characters.`);
      if (await env.DB.prepare(`SELECT id FROM ${USERS_TABLE} WHERE email = ?`).bind(email).first()) return bad(409, 'That email already has an account. Sign in instead.');
      const salt = randomToken(12), id = randomToken(12);
      await env.DB.prepare(`INSERT INTO ${USERS_TABLE} (id, email, pw, salt, created) VALUES (?, ?, ?, ?, ?)`).bind(id, email, await pbkdf2(password, salt), salt, Date.now()).run();
      return json(200, { ok: true, user: { id, email } }, { 'set-cookie': await newSession(env, origin, { id, email }) });
    }
    const u = await env.DB.prepare(`SELECT id, email, pw, salt, disabled FROM ${USERS_TABLE} WHERE email = ?`).bind(email).first();
    if (!u || !u.pw || !safeEqual(await pbkdf2(password, u.salt), u.pw)) return bad(401, 'That email and password do not match.');
    if (isDisabled(u)) return bad(403, DISABLED_MSG);
    return json(200, { ok: true, user: { id: u.id, email: u.email } }, { 'set-cookie': await newSession(env, origin, u) });
  }
  if (sub === 'magic-link') {
    if (!EMAIL_RE.test(email)) return bad(400, 'Enter a valid email address.');
    if (!env.EMAIL) return bad(501, 'Magic links need email sending for this site.');
    const token = randomToken();
    await env.KV.put(`magic:${token}`, email, { expirationTtl: AUTH_LIMITS.magicLinkMinutes * 60 });
    await env.EMAIL.send({ to: email, subject: 'Your sign-in link', text: `Sign in: ${origin}/_hermoso/auth/magic?token=${token}\nThe link works once, for ${AUTH_LIMITS.magicLinkMinutes} minutes.` });
    return json(200, { ok: true, sent: true });
  }
  if (sub === 'magic') {
    const token = new URL(request.url).searchParams.get('token') || String(b.token || '');
    const em = token ? await env.KV.get(`magic:${token}`) : null;
    if (!em) return bad(400, 'That sign-in link expired or was already used.');
    await env.KV.delete(`magic:${token}`);
    let u = await env.DB.prepare(`SELECT id, email, disabled FROM ${USERS_TABLE} WHERE email = ?`).bind(em).first();
    if (isDisabled(u)) return bad(403, DISABLED_MSG);
    if (!u) { u = { id: randomToken(12), email: em }; await env.DB.prepare(`INSERT INTO ${USERS_TABLE} (id, email, created) VALUES (?, ?, ?)`).bind(u.id, em, Date.now()).run(); }
    return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': await newSession(env, origin, u) } });
  }
  return bad(404, 'No such auth route.');
}

const RESET_FORM = (token, msg = '') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Choose a new password</title><style>body{font:16px system-ui,sans-serif;max-width:360px;margin:12vh auto;padding:0 16px;color:#111}input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;margin:6px 0;border:1px solid #ccc;border-radius:6px}button{background:#111;color:#fff;border:0}p.e{color:#b00}</style><h1>Choose a new password</h1>${msg ? `<p class="e">${msg}</p>` : ''}<form method="post"><input type="hidden" name="token" value="${String(token).replace(/[^A-Za-z0-9_-]/g, '')}"><input type="password" name="password" minlength="${AUTH_LIMITS.minPassword}" required autocomplete="new-password" placeholder="New password (${AUTH_LIMITS.minPassword}+ characters)"><button>Save</button></form>`;
const RESET_GONE = 'That link expired or was already used. Ask the site’s owner for a new one.';
async function resetRoute(request, env, origin) {
  await ensureUsers(env);
  const html = (s, body) => new Response(body, { status: s, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  if (request.method === 'GET') { const t = new URL(request.url).searchParams.get('token') || ''; return /^[A-Za-z0-9_-]{20,}$/.test(t) && (await env.KV.get(`reset:${t}`)) ? html(200, RESET_FORM(t)) : html(400, RESET_FORM('', RESET_GONE)); }
  if (request.method !== 'POST') return bad(405, 'GET or POST.');
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
  if (await rateHit(env, `auth:${ip}`, AUTH_LIMITS.attemptsPerHour)) return bad(429, 'Too many attempts. Try again in an hour.');
  const wantsJson = (request.headers.get('content-type') || '').includes('json');
  const b = await readBody(request);
  const token = String(b.token || ''), password = String(b.password || '');
  const id = /^[A-Za-z0-9_-]{20,}$/.test(token) ? await env.KV.get(`reset:${token}`) : null;
  if (!id) return wantsJson ? bad(400, RESET_GONE) : html(400, RESET_FORM('', RESET_GONE));
  if (password.length < AUTH_LIMITS.minPassword) { const m = `Use a password of at least ${AUTH_LIMITS.minPassword} characters.`; return wantsJson ? bad(400, m) : html(400, RESET_FORM(token, m)); }
  const u = await env.DB.prepare(`SELECT id, email, disabled FROM ${USERS_TABLE} WHERE id = ?`).bind(id).first();
  await env.KV.delete(`reset:${token}`);
  if (!u) return bad(400, 'That account no longer exists.');
  if (isDisabled(u)) return bad(403, DISABLED_MSG);
  const salt = randomToken(12);
  await env.DB.prepare(`UPDATE ${USERS_TABLE} SET pw = ?, salt = ? WHERE id = ?`).bind(await pbkdf2(password, salt), salt, id).run();
  await env.KV.put(`revoked:${id}`, String(Date.now()));
  await new Promise((r) => setTimeout(r, 2));
  const cookie = await newSession(env, origin, u);
  return wantsJson ? json(200, { ok: true, user: { id: u.id, email: u.email } }, { 'set-cookie': cookie }) : new Response(null, { status: 302, headers: { location: '/', 'set-cookie': cookie } });
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fill = (tpl, data, esc) => String(tpl || '').replace(/\{\{\s*([A-Za-z0-9_.]{1,60})\s*\}\}/g, (_, k) => { const v = k.split('.').reduce((o, p) => (o == null ? o : o[p]), data); return esc ? escHtml(v ?? '') : String(v ?? ''); });
const htmlToText = (h) => String(h || '').replace(/<(script|style|title|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
/** A template + data → { subject, html, text }, or throws (code E_TEMPLATE_NOT_FOUND). */
export function renderTemplate(templates, name, data = {}) {
  const t = templates?.[name];
  if (!t) throw Object.assign(new Error(`No email template named ${String(name).slice(0, 40)}. Templates live in emails/<name>.html; this site has: ${Object.keys(templates || {}).join(', ') || 'none'}.`), { code: 'E_TEMPLATE_NOT_FOUND' });
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(t.html || '');
  const subject = fill(t.subject || (title ? title[1].replace(/\s+/g, ' ').trim() : name), data, false);
  const html = fill(t.html, data, true);
  return { subject, html, text: t.text ? fill(t.text, data, false) : htmlToText(html) };
}
const recipients = (to) => (Array.isArray(to) ? to : [to]).map((x) => String(typeof x === 'object' && x ? x.email || x.address || '' : x || '').trim().toLowerCase()).filter(Boolean);
export function siteEmail(env) {
  const raw = env.EMAIL; if (!raw) return null;
  const log = (o) => { try { console.log(JSON.stringify({ hermoso: 'email', ...o })); } catch {  } };
  return {
    async send(msg = {}) {
      let m = { ...msg };
      if (m.template) { const r = renderTemplate(env.SITE?.emails, m.template, m.data || {}); m = { ...m, subject: m.subject || r.subject, html: m.html || r.html, text: m.text || r.text }; }
      const { template: _t, data: _d, ...out } = m; void _t; void _d;
      if (!out.from && env.SITE?.mailFrom) out.from = { email: env.SITE.mailFrom, name: env.SITE.title || env.SITE.slug || 'Website' };
      const to = recipients(out.to);
      const base = { to: to.join(','), subject: String(out.subject || '').slice(0, 200), template: msg.template || null };
      if (env.KV) for (const addr of to) {
        if (await env.KV.get(`suppress:${addr}`)) { log({ ...base, status: 'suppressed' }); throw Object.assign(new Error(`${addr} is on this site's suppression list (it bounced, complained, or the owner added it), so nothing was sent.`), { code: 'E_RECIPIENT_SUPPRESSED' }); }
      }
      try { const r = await raw.send(out); log({ ...base, status: 'sent' }); return r; } catch (e) {
        if (String(e?.code || '') === 'E_RECIPIENT_SUPPRESSED' && env.KV) { for (const addr of to) await env.KV.put(`suppress:${addr}`, JSON.stringify({ reason: 'hard_bounce', at: Date.now(), source: 'send' })); log({ ...base, status: 'bounced' }); }
        else log({ ...base, status: 'failed', error: String(e?.message || e).slice(0, 160) });
        throw e;
      }
    },
  };
}
/** The env the site's code and the helpers see: the same bindings, with EMAIL wrapped. A Proxy, never a spread
 *  (Worker bindings do not survive an object spread). */
export function siteEnv(env) {
  if (!env || !env.EMAIL) return env;
  const email = siteEmail(env);
  return new Proxy(env, { get: (t, k) => (k === 'EMAIL' ? email : Reflect.get(t, k)) });
}

async function uploadRoute(request, env, origin) {
  if (request.method !== 'POST') return bad(405, 'POST a file.');
  const len = Number(request.headers.get('content-length') || 0);
  if (len > UPLOAD_LIMITS.maxBytes + 4096) return bad(413, `A file may be up to ${UPLOAD_LIMITS.maxBytes / 1048576} MB.`);
  const f = (await request.formData()).get('file');
  if (!f || typeof f === 'string') return bad(400, 'Send the file as multipart form field "file".');
  if (!UPLOAD_LIMITS.types.includes(f.type)) return bad(415, `That file type (${f.type || 'unknown'}) is not accepted.`);
  if (f.size > UPLOAD_LIMITS.maxBytes) return bad(413, `A file may be up to ${UPLOAD_LIMITS.maxBytes / 1048576} MB.`);
  const user = await currentUser(request, env);
  const key = `${user ? user.id : 'anon'}/${Date.now().toString(36)}-${randomToken(6)}`;
  await env.FILES.put(key, await f.arrayBuffer(), { httpMetadata: { contentType: f.type }, customMetadata: { name: String(f.name || '').slice(0, 120) } });
  return json(200, { ok: true, key, url: `${origin}/_hermoso/files/${key}`, bytes: f.size, type: f.type });
}
async function fileRoute(env, key) {
  if (!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(key)) return bad(404, 'No such file.');
  const o = await env.FILES.get(key);
  if (!o) return bad(404, 'No such file.');
  return new Response(o.body, { status: 200, headers: { 'content-type': o.httpMetadata?.contentType || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline', 'cache-control': 'private, max-age=300' } });
}

async function checkoutRoute(request, env, origin) {
  if (!env.STRIPE_SECRET_KEY) return bad(501, 'Checkout needs the site secret STRIPE_SECRET_KEY (your own Stripe secret or restricted key).');
  const b = await readBody(request);
  const price = String(b.price || '');
  const item = !/^price_[A-Za-z0-9]+$/.test(price) ? env.SITE?.prices?.[price] : null;
  if (!item && !/^price_[A-Za-z0-9]+$/.test(price)) return bad(400, 'Pass price: a key from hermoso.json payments.prices, or a Stripe price id (price_…).');
  const okPath = (p, d) => (/^\/(?!\/)[^\s\\]*$/.test(String(p || '')) ? String(p) : d);
  const user = await currentUser(request, env).catch(() => null);
  const form = new URLSearchParams({ mode: b.mode === 'subscription' ? 'subscription' : 'payment', ...(item ? { 'line_items[0][price_data][currency]': item.currency, 'line_items[0][price_data][unit_amount]': String(item.amount), 'line_items[0][price_data][product_data][name]': item.name } : { 'line_items[0][price]': price }), 'line_items[0][quantity]': String(Math.min(99, Math.max(1, Number(b.quantity) || 1))), success_url: origin + okPath(b.success, '/?paid=1'), cancel_url: origin + okPath(b.cancel, '/'), ...(user ? { client_reference_id: user.id, customer_email: user.email } : {}) });
  const r = await fetch(`${env.STRIPE_API || 'https://api.stripe.com'}/v1/checkout/sessions`, { method: 'POST', headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) return bad(502, `Stripe refused: ${String(j.error?.message || r.status).slice(0, 160)}`);
  return json(200, { ok: true, url: j.url, id: j.id });
}
/** Stripe's webhook signature: t=…,v1=… over `${t}.${body}` with the endpoint secret, 5 minutes tolerance. */
export async function stripeSignatureOk(header, body, secret, now = Date.now()) {
  const parts = Object.fromEntries(String(header || '').split(',').map((x) => x.split('=')));
  if (!parts.t || !parts.v1 || Math.abs(now / 1000 - Number(parts.t)) > 300) return false;
  return safeEqual(await hmacHex(secret, `${parts.t}.${body}`), parts.v1);
}
async function stripeWebhookRoute(request, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) return bad(501, 'Set the site secret STRIPE_WEBHOOK_SECRET (whsec_…).');
  const body = await request.text();
  if (!(await stripeSignatureOk(request.headers.get('stripe-signature'), body, env.STRIPE_WEBHOOK_SECRET))) return bad(400, 'Bad signature.');
  const ev = JSON.parse(body);
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS _hermoso_payments (id TEXT PRIMARY KEY, type TEXT, user_id TEXT, email TEXT, amount INTEGER, currency TEXT, created INTEGER)').run();
  const o = ev.data?.object || {};
  await env.DB.prepare('INSERT OR IGNORE INTO _hermoso_payments (id, type, user_id, email, amount, currency, created) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(String(ev.id), String(ev.type), o.client_reference_id || null, o.customer_details?.email || o.customer_email || null, Number(o.amount_total ?? o.amount ?? 0), String(o.currency || ''), Date.now()).run();
  return json(200, { received: true });
}

export class HermosoRoom {
  constructor(state, env) { this.state = state; this.env = env; this.peers = new Set(); }
  async fetch(request) {
    if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return bad(426, 'Connect with a WebSocket.');
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    server.accept(); this.peers.add(server);
    server.addEventListener('message', (e) => { const msg = String(e.data).slice(0, 16_384); for (const p of this.peers) if (p !== server) { try { p.send(msg); } catch { this.peers.delete(p); } } });
    server.addEventListener('close', () => this.peers.delete(server));
    return new Response(null, { status: 101, webSocket: client });
  }
}

/** Answers /_hermoso/* backend routes with the site's bindings; null for anything else. */
export async function backendRoute(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (!p.startsWith(BACKEND_PREFIX)) return null;
  const origin = env.SITE?.origin || url.origin;
  const rest = p.slice(BACKEND_PREFIX.length);
  if (rest === 'auth/reset') return env.DB && env.KV ? resetRoute(request, env, origin) : bad(501, 'Accounts need this site’s database and key-value store.');
  if (rest.startsWith('auth/')) return env.DB && env.KV ? authRoute(request, env, rest.slice(5), origin) : bad(501, 'Accounts need this site’s database and key-value store.');
  if (rest === 'upload') return env.FILES ? uploadRoute(request, env, origin) : bad(501, 'Uploads are not set up for this site.');
  if (rest.startsWith('files/')) return env.FILES ? fileRoute(env, rest.slice(6)) : bad(404, 'No such file.');
  if (rest === 'checkout') return checkoutRoute(request, env, origin);
  if (rest === 'stripe/webhook') return env.DB ? stripeWebhookRoute(request, env) : bad(501, 'Payments need this site’s database.');
  if (rest.startsWith('realtime/')) {
    const room = rest.slice(9);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(room)) return bad(400, 'A room name is letters, digits, dashes and underscores.');
    if (!env.ROOMS) return bad(501, 'Realtime is not set up for this site.');
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
  }
  return null;
}

/**
 * The site's script: the helper routes answer first, with the site's bindings; everything else reaches the user's own
 * fetch with the signed-in end user in x-hermoso-user-id / x-hermoso-user-email (any copy the browser sent is removed
 * first, so the site can trust them). POST /_hermoso/cron with the site's HERMOSO_CRON_KEY runs scheduled() on hosts that
 * have no native cron triggers.
 */
export function wrapSiteWorker(userModule) {
  const user = userModule && (userModule.default || userModule);
  return {
    async fetch(request, env0, ctx) {
      const env = siteEnv(env0);
      if (new URL(request.url).pathname === CRON_PATH) {
        const key = String(env.HERMOSO_CRON_KEY || ''), got = String(request.headers.get('x-hermoso-cron') || '');
        if (!key || !got || !safeEqual(key, got) || request.method !== 'POST') return bad(404, 'Not found.');
        if (!user || typeof user.scheduled !== 'function') return json(200, { ok: true, ran: false, why: 'this site has no scheduled() handler' });
        const b = await readBody(request);
        const waits = [];
        const c2 = { waitUntil: (pr) => { waits.push(pr); if (ctx?.waitUntil) ctx.waitUntil(pr); }, passThroughOnException: () => {} };
        try { await user.scheduled({ cron: String(b.cron || ''), scheduledTime: Number(b.scheduledTime) || Date.now(), type: 'scheduled', noRetry() {} }, env, c2); await Promise.allSettled(waits); }
        catch (e) { console.error('scheduled() threw:', e?.stack || e); return json(500, { ok: false, ran: true, error: String(e?.message || e).slice(0, 300) }); }
        return json(200, { ok: true, ran: true });
      }
      const helper = await backendRoute(request, env);
      if (helper) return helper;
      if (!user || typeof user.fetch !== 'function') return bad(404, 'This site has no server code for this address.');
      const h = new Headers(request.headers); h.delete('x-hermoso-user-id'); h.delete('x-hermoso-user-email');
      const u = env.KV ? await currentUser(request, env) : null;
      if (u) { h.set('x-hermoso-user-id', u.id); h.set('x-hermoso-user-email', u.email); }
      return user.fetch(new Request(request, { headers: h }), env, ctx);
    },
    async scheduled(event, env, ctx) { if (user && typeof user.scheduled === 'function') return user.scheduled(event, siteEnv(env), ctx); },
  };
}
