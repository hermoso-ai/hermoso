
const enc = encodeURIComponent;

/** params → "?a=1&b=2" (null / undefined dropped; an array repeats the key). */
export function queryString(params) {
  if (!params || typeof params !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    for (const one of Array.isArray(v) ? v : [v]) parts.push(`${enc(k)}=${enc(String(one))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** { a: 1 } → "a=1" for an application/x-www-form-urlencoded body (empty values dropped). */
export function formBody(o) {
  return new URLSearchParams(Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]))).toString();
}

/**
 * One call. `body` is JSON-encoded unless `form` is true (then it must already be a string) or it is a string/Buffer.
 * → { status, data (parsed JSON, the text, or null on an empty body), headers (lower-cased object) }
 */
export async function request({ fetch = globalThis.fetch, method = 'GET', url, params, body, headers = {}, form = false, timeoutMs = 45000 } = {}) {
  if (typeof fetch !== 'function') throw Object.assign(new Error('no fetch implementation available'), { network: true });
  const h = { ...headers };
  let payload;
  if (body !== undefined && body !== null) {
    if (form || typeof body === 'string' || body instanceof Uint8Array) payload = body;
    else { payload = JSON.stringify(body); if (!Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['content-type'] = 'application/json'; }
  }
  const ctl = typeof AbortController === 'function' && timeoutMs ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(`${url}${queryString(params)}`, { method: method.toUpperCase(), headers: h, ...(payload !== undefined ? { body: payload } : {}), ...(ctl ? { signal: ctl.signal } : {}), redirect: 'manual' });
  } catch (e) {
    throw Object.assign(new Error(`network error: ${String(e?.code || e?.name || e?.message || 'unknown').slice(0, 80)}`), { network: true, cause: e });
  } finally { if (timer) clearTimeout(timer); }
  const text = typeof res.text === 'function' ? await res.text() : '';
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  const out = {};
  if (res.headers && typeof res.headers.forEach === 'function') res.headers.forEach((v, k) => { out[String(k).toLowerCase()] = v; });
  else if (res.headers && typeof res.headers === 'object') for (const [k, v] of Object.entries(res.headers)) out[k.toLowerCase()] = v;
  return { status: Number(res.status) || 0, data, headers: out };
}

export const ok2xx = (r) => r && r.status >= 200 && r.status < 300;
/** Scrub anything bearer-shaped out of a vendor sentence before it reaches a caller or a log. */
export const scrubBearer = (s) => String(s ?? '').replace(/Bearer\s+\S+/gi, 'Bearer ***');
