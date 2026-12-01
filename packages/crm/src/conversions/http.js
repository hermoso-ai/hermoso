
export class HttpError extends Error {
  constructor(message, { status = 0, data = null, headers = {}, cause } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    if (status) this.response = { status, data, headers };
    if (cause) this.cause = cause;
  }
}

const withQuery = (url, query) => {
  if (!query) return url;
  const u = new URL(url);
  for (const [k, v] of Object.entries(query)) if (v != null && v !== '') u.searchParams.set(k, String(v));
  return u.toString();
};

/**
 * @param {Function} fetchImpl  a fetch-compatible function (default globalThis.fetch)
 * @param {{method?:string, url:string, query?:object, headers?:object, json?:any, form?:object, body?:string,
 *          timeoutMs?:number, throwOnError?:boolean}} req
 * @returns {Promise<{status:number, data:any, headers:object}>}
 */
export async function requestJson(fetchImpl, { method = 'GET', url, query = null, headers = {}, json, form, body, timeoutMs = 30000, throwOnError = true } = {}) {
  const f = fetchImpl || globalThis.fetch;
  if (typeof f !== 'function') throw new HttpError('No fetch implementation is available; pass `fetch`.');
  const h = { accept: 'application/json', ...headers };
  let payload = body;
  if (json !== undefined) { payload = JSON.stringify(json); if (!Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['content-type'] = 'application/json'; }
  else if (form !== undefined) { payload = new URLSearchParams(Object.entries(form).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
  const init = { method: method.toUpperCase(), headers: h, ...(payload !== undefined ? { body: payload } : {}) };
  if (timeoutMs && typeof AbortSignal !== 'undefined' && AbortSignal.timeout) init.signal = AbortSignal.timeout(timeoutMs);
  let res;
  try { res = await f(withQuery(url, query), init); }
  catch (e) { throw new HttpError(`no answer (${e?.code || e?.name || e?.message || 'network error'})`, { cause: e }); }
  const text = typeof res.text === 'function' ? await res.text() : (res.body == null ? '' : String(res.body));
  let data = text;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } } else data = null;
  const hdrs = {};
  try { if (res.headers && typeof res.headers.forEach === 'function') res.headers.forEach((v, k) => { hdrs[String(k).toLowerCase()] = v; }); } catch {  }
  const status = Number(res.status) || 0;
  if (throwOnError && (status < 200 || status >= 300)) throw new HttpError(`HTTP ${status}`, { status, data, headers: hdrs });
  return { status, data, headers: hdrs };
}
