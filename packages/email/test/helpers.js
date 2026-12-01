import { setHooks, resetHooks } from '@hermoso/core';

const lowerHeaders = (h) => {
  if (!h) return {};
  if (typeof h.forEach === 'function' && !(h instanceof Array) && typeof h.get === 'function') { const o = {}; h.forEach((v, k) => { o[k.toLowerCase()] = v; }); return o; }
  return Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
};
/** handler(call, n) → { status, body (object|string), headers } | throws (a network error). */
export function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init = {}) => {
    const call = { url: String(url), method: init.method || 'GET', headers: lowerHeaders(init.headers), body: init.body };
    calls.push(call);
    const r = await handler(call, calls.length);
    const body = r.body == null ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    return new Response(body, { status: r.status ?? 200, headers: r.headers ?? { 'content-type': 'application/json' } });
  };
  f.calls = calls;
  return f;
}
export const json = (call) => JSON.parse(typeof call.body === 'string' ? call.body : Buffer.from(call.body).toString('utf8'));
export const netError = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });

/** Run fn with some hooks replaced, then restore the open-build defaults with resetHooks(). */
export async function withHooks(partial, fn) {
  setHooks(partial);
  try { return await fn(); } finally { resetHooks(); }
}
export const T0 = Date.UTC(2026, 0, 6, 10, 0);
