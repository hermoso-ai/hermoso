
let corePromise = null;
export function loadCore() {
  if (!corePromise) corePromise = import('@hermoso/core').catch((err) => ({ __missing: err }));
  return corePromise;
}

const NOOP_HOOKS = Object.freeze({
  billing: { reserve: async () => ({ ok: true, holdId: null }), settle: async () => {}, release: async () => {} },
  abuse: { check: async () => ({ allow: true }) },
  audit: { record: async () => {} },
});

export const DEFAULT_BASE_URL = 'https://app.hermoso.ai';

/**
 * The context every generator and deploy call runs with.
 *   providers  { text, image } — default: @hermoso/core providers (hosted Hermoso with HERMOSO_API_KEY)
 *   hooks      default: @hermoso/core hooks (no-ops in the open build)
 *   hosted     a client for the Hermoso REST API; default: @hermoso/core hostedClient({ apiKey, baseUrl })
 *   fetch      default: @hermoso/core http.fetchSafe (SSRF-guarded), else global fetch
 */
export async function createContext({ providers, hooks, hosted, fetch: fetchImpl, apiKey, baseUrl, account = null, env = process.env } = {}) {
  const needCore = !providers || !hooks || !hosted || !fetchImpl;
  const core = needCore ? await loadCore() : {};
  const key = apiKey ?? env.HERMOSO_API_KEY ?? '';
  const base = String(baseUrl || env.HERMOSO_API_BASE || env.HERMOSO_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const coreFetch = core?.http?.fetchSafe || core?.fetchSafe;
  const f = fetchImpl || (typeof coreFetch === 'function' ? coreFetch : globalThis.fetch);
  let client = hosted || null;
  if (!client && typeof core?.hostedClient === 'function' && key) client = core.hostedClient({ apiKey: key, baseUrl: base });
  return {
    providers: providers || core?.providers || null,
    hooks: { ...NOOP_HOOKS, ...(core?.hooks || {}), ...(hooks || {}) },
    hosted: hostedCaller(client, { apiKey: key, baseUrl: base, fetch: f }),
    fetch: f,
    account,
    apiKey: key,
    baseUrl: base,
  };
}

/**
 * One calling convention for the Hermoso REST API: call(method, path, body) → the payload inside the `{ data }` envelope.
 * Uses the core client's request(method, path, { body }) when it has one; otherwise a plain Bearer fetch.
 */
export function hostedCaller(client, { apiKey = '', baseUrl = DEFAULT_BASE_URL, fetch: fetchImpl = globalThis.fetch } = {}) {
  const unwrap = (j) => (j && typeof j === 'object' && Object.prototype.hasOwnProperty.call(j, 'data') ? j.data : j);
  if (client && typeof client.request === 'function') return async (method, path, body) => client.request(method, path, body === undefined ? {} : { body });
  if (client && typeof client.call === 'function') return async (method, path, body) => unwrap(await client.call(method, path, body));
  return async (method, path, body) => {
    if (!apiKey) throw Object.assign(new Error('Deploy to Hermoso needs HERMOSO_API_KEY (create one at app.hermoso.ai under MCP & CLI), or pick another target: cloudflare or vercel.'), { code: 'NO_API_KEY', status: 401 });
    const r = await fetchImpl(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch { j = null; }
    if (!r.ok) throw Object.assign(new Error(typeof j?.error === 'string' ? j.error : `Hermoso answered ${r.status}`), { status: r.status, body: j });
    return unwrap(j);
  };
}
