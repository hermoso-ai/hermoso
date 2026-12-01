import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable, Transform } from 'node:stream';
import { HermosoError } from './errors.mjs';

/** TRUE for any address that is not a public internet destination. Input: an IP literal, optionally [bracketed]. */
export function isPrivateAddr(ip) {
  const v = String(ip).toLowerCase().trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (net.isIPv4(v)) {
    const [a, b, c] = v.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
      || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
  }
  if (!net.isIPv6(v)) return true;
  const m6 = /^::(?:ffff:)?([0-9a-f.:]+)$/i.exec(v);
  if (m6) {
    const tail = m6[1];
    const dotted = tail.match(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/);
    if (dotted) return isPrivateAddr(dotted[0]);
    const parts = tail.split(':');
    if (parts.length === 2) {
      const a = parseInt(parts[0] || '0', 16); const b = parseInt(parts[1] || '0', 16);
      if (!Number.isNaN(a) && !Number.isNaN(b)) return isPrivateAddr([(a >> 8) & 255, a & 255, (b >> 8) & 255, b & 255].join('.'));
    }
    return true;
  }
  const h = expandV6(v);
  if (h && h[0] === 0x64 && h[1] === 0xff9b) {
    if (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) return isPrivateAddr(v4Of(h[6], h[7]));
    return true;
  }
  if (h && h[0] === 0x2002) return isPrivateAddr(v4Of(h[1], h[2]));
  if (h && h[0] === 0x2001 && h[1] === 0) return isPrivateAddr(v4Of(h[2], h[3])) || isPrivateAddr(v4Of(h[6] ^ 0xffff, h[7] ^ 0xffff));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || /^fe[89ab]/.test(v) || /^fe[c-f]/.test(v);
}
const v4Of = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
function expandV6(v) {
  let t = v;
  const dotted = t.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (dotted) { const [a, b, c, d] = dotted.slice(1).map(Number); t = `${t.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`; }
  const [head, tail] = t.includes('::') ? t.split('::') : [t, null];
  const hs = head ? head.split(':') : [];
  const ts = tail == null ? [] : (tail ? tail.split(':') : []);
  const groups = tail == null ? hs : [...hs, ...Array(8 - hs.length - ts.length).fill('0'), ...ts];
  return groups.length === 8 ? groups.map((g) => parseInt(g, 16)) : null;
}

const INTERNAL_NAME = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|metadata\.google\.internal)\.?$/i;
const blocked = (why) => new HermosoError(`Refused to fetch a private or internal address (${why}).`, { code: 'blocked_host', status: 400 });

/**
 * Validate a URL before fetching it: http(s) only, no internal names, no private literals, and no name that
 * resolves to a private address right now. Returns the normalised URL object (fetch THAT, never the raw string).
 * The connect-time check in fetchSafe still runs; this is the early, readable refusal.
 */
export async function assertPublicUrl(raw, { isPrivate = isPrivateAddr, lookup = dns.promises.lookup } = {}) {
  let u;
  try { u = new URL(String(raw)); } catch { throw new HermosoError('Not a valid URL.', { code: 'bad_url', status: 400 }); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new HermosoError(`Only http and https URLs can be fetched (got ${u.protocol}).`, { code: 'bad_url', status: 400 });
  if (u.username || u.password) throw new HermosoError('URLs with credentials in them are not fetched.', { code: 'bad_url', status: 400 });
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (INTERNAL_NAME.test(host)) throw blocked(host);
  if (net.isIP(host)) { if (isPrivate(host)) throw blocked(host); return u; }
  let addrs = [];
  try { addrs = await lookup(host, { all: true }); } catch {  }
  if (addrs.some((a) => isPrivate(a.address))) throw blocked(`${host} resolves to an internal address`);
  return u;
}

function guardedLookup(isPrivate) {
  return (hostname, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: options.family || 4 }];
      if (!list.length || list.some((a) => isPrivate(a.address))) return cb(Object.assign(blocked(`${hostname} resolves to an internal address`), { code: 'EBLOCKED' }));
      if (options.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);

function oneHop(u, { method, headers, body, timeoutMs, isPrivate, signal }) {
  return new Promise((resolve, reject) => {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isPrivate(host)) return reject(blocked(host));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, { method, headers, lookup: guardedLookup(isPrivate), signal, agent: false, timeout: timeoutMs }, resolve);
    req.on('timeout', () => req.destroy(new HermosoError(`Timed out after ${timeoutMs}ms fetching ${u.host}.`, { code: 'timeout', retryable: true })));
    req.on('error', (e) => reject(e?.code === 'EBLOCKED' ? Object.assign(e, { code: 'blocked_host' }) : e));
    if (body != null) req.end(body); else req.end();
  });
}

/**
 * fetch(), guarded. Same arguments as fetch for the common cases, plus:
 *   maxRedirects (5), timeoutMs per hop (30000), maxBytes (100 MB; larger bodies are cut with an error),
 *   isPrivate (a replacement predicate, for tests that must reach a local server).
 * The body may be a string, Buffer/Uint8Array or URLSearchParams. Streams and FormData are not accepted: a request
 * that might be resent after a redirect has to be replayable.
 */
export async function fetchSafe(input, init = {}) {
  const { method: m = 'GET', headers: h = {}, body: b, maxRedirects = 5, timeoutMs = 30_000, maxBytes = 100 * 1024 * 1024, isPrivate = isPrivateAddr, signal } = init;
  let method = String(m).toUpperCase();
  let headers = Object.fromEntries(new Headers(h).entries());
  let body = b == null ? null : (typeof b === 'string' || b instanceof Uint8Array ? b : b instanceof URLSearchParams ? b.toString() : null);
  if (b != null && body == null) throw new HermosoError('fetchSafe takes a string, Buffer or URLSearchParams body.', { code: 'bad_body' });
  if (b instanceof URLSearchParams && !headers['content-type']) headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
  let u = await assertPublicUrl(input instanceof URL ? input.href : input, { isPrivate });
  for (let hop = 0; ; hop++) {
    const res = await oneHop(u, { method, headers, body, timeoutMs, isPrivate, signal });
    if (REDIRECT.has(res.statusCode) && res.headers.location) {
      res.resume();
      if (hop >= maxRedirects) throw new HermosoError(`Too many redirects (more than ${maxRedirects}).`, { code: 'too_many_redirects' });
      const next = await assertPublicUrl(new URL(res.headers.location, u).href, { isPrivate });
      if (next.origin !== u.origin) { delete headers.authorization; delete headers.cookie; delete headers['proxy-authorization']; }
      if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST')) {
        method = method === 'HEAD' ? 'HEAD' : 'GET'; body = null; delete headers['content-type']; delete headers['content-length'];
      }
      u = next;
      continue;
    }
    let seen = 0;
    const limited = res.pipe(new Transform({
      transform(chunk, _enc, cb) {
        seen += chunk.length;
        if (seen > maxBytes) return cb(new HermosoError(`Response from ${u.host} is larger than ${maxBytes} bytes.`, { code: 'too_large' }));
        cb(null, chunk);
      },
    }));
    res.on('error', (e) => limited.destroy(e));
    const outHeaders = new Headers();
    for (const [k, v] of Object.entries(res.headers)) for (const one of [].concat(v)) if (one != null) outHeaders.append(k, String(one));
    const nullBody = method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304;
    if (nullBody) limited.resume();
    const response = new Response(nullBody ? null : Readable.toWeb(limited), { status: res.statusCode, statusText: res.statusMessage, headers: outHeaders });
    Object.defineProperty(response, 'url', { value: u.href });
    Object.defineProperty(response, 'redirected', { value: hop > 0 });
    return response;
  }
}
