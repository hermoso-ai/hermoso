
import { lookup } from 'node:dns/promises';
import net from 'node:net';

export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const BROWSER_HEADERS = Object.freeze({
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cache-Control': 'no-cache',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
  'sec-ch-ua': '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"macOS"',
});

/** True when an IP address is not on the public internet. */
export function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) ||
      a >= 224;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === '::' || s === '::1') return true;
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || s.startsWith('64:ff9b:') || s.startsWith('2001:db8');
  }
  return true;
}

/** Throws unless `url` is http(s) on a host that resolves only to public addresses. */
export async function assertPublicUrl(url, { allowPrivate = false, resolve = lookup } = {}) {
  let u;
  try { u = new URL(String(url)); } catch { throw Object.assign(new Error(`not a web address: ${String(url).slice(0, 80)}`), { code: 'BAD_URL' }); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw Object.assign(new Error(`only http(s) is fetched: ${u.protocol}`), { code: 'BAD_URL' });
  if (allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) throw Object.assign(new Error(`private host refused: ${host}`), { code: 'PRIVATE_HOST' });
  const addrs = net.isIP(host) ? [{ address: host }] : await resolve(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw Object.assign(new Error(`private host refused: ${host}`), { code: 'PRIVATE_HOST' });
  }
  return u;
}

async function readCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > maxBytes ? buf.subarray(0, maxBytes) : buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    if (n >= maxBytes) { try { await reader.cancel(); } catch {} break; }
  }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return buf.length > maxBytes ? buf.subarray(0, maxBytes) : buf;
}

/**
 * Fetch one URL under the guard.
 * @returns {Promise<{ status:number, url:string, headers:Headers, buffer:Buffer, text:string }>}
 *   `url` is the final address after redirects. A non-2xx status is returned, not thrown: callers decide.
 */
export async function safeFetch(url, {
  fetch: fetchImpl = globalThis.fetch,
  allowPrivate = false,
  headers = { 'User-Agent': BROWSER_UA },
  timeoutMs = 10000,
  maxBytes = 8 * 1024 * 1024,
  maxRedirects = 5,
  method = 'GET',
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('no fetch available (Node 20+ or pass { fetch })');
  let current = String(url);
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicUrl(current, { allowPrivate });
    const res = await fetchImpl(current, { method, headers, redirect: 'manual', signal });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).href;
      try { await res.body?.cancel?.(); } catch {}
      continue;
    }
    const buffer = await readCapped(res, maxBytes);
    return { status: res.status, url: current, headers: res.headers, buffer, text: buffer.toString('utf8') };
  }
  throw Object.assign(new Error(`too many redirects from ${String(url).slice(0, 80)}`), { code: 'REDIRECT_LOOP' });
}

/** Text of a URL, or '' on any failure or non-2xx status. */
export async function fetchText(url, opts = {}) {
  try {
    const r = await safeFetch(url, opts);
    return r.status >= 200 && r.status < 300 ? r.text : '';
  } catch { return ''; }
}
