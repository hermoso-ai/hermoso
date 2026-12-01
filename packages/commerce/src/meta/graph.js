import { fetchOf } from '../internal.js';

export const META_GRAPH_VERSION = 'v25.0';

/** Meta's Graph error body → an Error with metaCode / metaSubcode and the best sentence. */
export function metaGraphError(status, body, what = 'That Meta request') {
  const ge = body?.error || {};
  const code = Number(ge.code) || null;
  const sub = Number(ge.error_subcode) || null;
  if (code === 3964) return Object.assign(new Error('Meta will not let this user delete that product feed: they are not an ADMIN of the feed. The connection is fine; someone who administers the catalog assigns this user the Admin role in Meta Business Settings ▸ Data sources ▸ Catalogs. Nothing was changed. [Meta code 3964]'), { status: 403, metaCode: 3964, metaSubcode: sub });
  const said = String(ge.error_user_msg || '').trim();
  const msg = said ? `${ge.error_user_title ? `${ge.error_user_title}: ` : ''}${said}` : String(ge.message || (typeof body === 'string' ? body : '') || `HTTP ${status}`);
  const st = code === 190 ? 401 : (code === 10 || code === 200 || (code >= 200 && code < 300)) ? 403 : code === 4 || code === 17 || code === 32 || code === 613 ? 429 : status >= 400 ? (status === 500 ? 502 : status) : 400;
  return Object.assign(new Error(`${what} failed: ${msg}${code ? ` [Meta code ${code}${sub ? `/${sub}` : ''}]` : ''}`), { status: st, metaCode: code, metaSubcode: sub, vendorMessage: ge.message || null, fbtraceId: ge.fbtrace_id || null });
}

/**
 * @param {object} o
 * @param {string} o.accessToken
 * @param {Function} [o.fetch]
 * @param {string} [o.version]
 * @param {string} [o.baseUrl]
 * @returns {(method: string, path: string, params?: object) => Promise<any>}
 */
export function metaGraph({ accessToken, fetch, version = META_GRAPH_VERSION, baseUrl = 'https://graph.facebook.com' } = {}) {
  if (!accessToken) throw Object.assign(new Error('Pass accessToken: a Meta token carrying catalog_management.'), { status: 400 });
  const f = fetchOf(fetch);
  const root = `${baseUrl.replace(/\/+$/, '')}/${version}`;
  const enc = (params) => { const out = {}; for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null) out[k] = typeof v === 'object' ? JSON.stringify(v) : String(v); return out; };
  return async function graph(method, path, params = {}) {
    const M = String(method || 'GET').toUpperCase();
    const url = new URL(`${root}${path.startsWith('/') ? path : `/${path}`}`);
    const p = { ...enc(params), access_token: accessToken };
    let init = { method: M, headers: { Accept: 'application/json' } };
    if (M === 'GET' || M === 'DELETE') for (const [k, v] of Object.entries(p)) url.searchParams.set(k, v);
    else init = { ...init, headers: { ...init.headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(p).toString() };
    let res;
    try { res = await f(url.toString(), init); }
    catch (e) { throw Object.assign(new Error(`Meta did not answer (${String(e?.message || 'network error').slice(0, 120)}).`), { status: 502 }); }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (!res.ok || json?.error) throw metaGraphError(res.status, json, `${M} ${path.split('?')[0]}`);
    return json;
  };
}
