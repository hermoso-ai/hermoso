
/**
 * @typedef {object} HttpRequest
 * @property {string} [method]       get | post | put | patch | delete (case-insensitive)
 * @property {string} url
 * @property {Record<string, any>} [params]  query parameters; an array value repeats its key
 * @property {any} [data]            a string or Buffer is sent as is; any other value is sent as JSON
 * @property {Record<string, string>} [headers]
 * @property {{username: string, password: string}} [auth]  HTTP Basic credentials
 * @property {'json'|'text'|'arraybuffer'} [responseType]
 * @property {number} [maxRedirects]  0 = do not follow redirects (the 3xx is returned)
 */

/**
 * @param {typeof globalThis.fetch} [fetchImpl]
 * @returns {(req: HttpRequest) => Promise<{status: number, data: any, headers: Record<string, string>}>}
 */
export function httpFromFetch(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new TypeError('httpFromFetch: a fetch function is required');
  return async function http({ method = 'get', url, params, data, headers = {}, auth, responseType, maxRedirects } = {}) {
    const u = new URL(String(url));
    for (const [k, v] of Object.entries(params || {})) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) for (const x of v) u.searchParams.append(k, String(x));
      else u.searchParams.append(k, String(v));
    }
    const h = { ...headers };
    if (auth) h.Authorization = `Basic ${Buffer.from(`${auth.username ?? ''}:${auth.password ?? ''}`).toString('base64')}`;
    let body;
    if (data !== undefined && data !== null) {
      if (typeof data === 'string' || data instanceof Uint8Array) body = data;
      else {
        body = JSON.stringify(data);
        if (!Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/json';
      }
    }
    const res = await fetchImpl(u.toString(), { method: String(method).toUpperCase(), headers: h, ...(body !== undefined ? { body } : {}), ...(maxRedirects === 0 ? { redirect: 'manual' } : {}) });
    const outHeaders = {};
    if (res.headers && typeof res.headers.forEach === 'function') res.headers.forEach((v, k) => { outHeaders[String(k).toLowerCase()] = v; });
    let out;
    if (responseType === 'arraybuffer') out = Buffer.from(await res.arrayBuffer());
    else {
      const text = await res.text();
      if (responseType === 'text') out = text;
      else if (!text) out = {};
      else { try { out = JSON.parse(text); } catch { out = text; } }
    }
    return { status: res.status, data: out, headers: outHeaders };
  };
}
