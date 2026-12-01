
/** One error class for the whole package. `status` is an HTTP-style status; `kind` is a machine-readable family. */
export class AnalyticsError extends Error {
  /**
   * @param {string} message
   * @param {{status?: number, kind?: string, code?: string, userInput?: boolean, [k: string]: any}} [extra]
   */
  constructor(message, extra = {}) {
    super(message);
    this.name = 'AnalyticsError';
    const { status = 500, kind = 'error', userInput, ...rest } = extra;
    this.status = status;
    this.kind = kind;
    this.userInput = userInput ?? (status >= 400 && status < 500);
    Object.assign(this, rest);
  }
}

/** A caller-side mistake knowable before any request: always 400, always says what to do. */
export const inputError = (message, extra = {}) => new AnalyticsError(message, { status: 400, kind: 'input', userInput: true, ...extra });

/** Codes that mean "the request never got an answer" — safe to ask a READ again. */
export const NO_ANSWER_CODES = new Set(['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'EAI_AGAIN', 'ERR_NETWORK', 'ERR_SOCKET_CONNECTION_TIMEOUT']);

/**
 * Serialize query params with REPEATED keys for arrays (`e=a&e=b`), never brackets (`e[]=a`). Some vendors (the
 * Amplitude funnel endpoint) require the repeated form and answer 400 to the bracketed one. Null/undefined dropped.
 * @param {Record<string, any>} params
 */
export function queryString(params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null) continue;
    for (const one of (Array.isArray(v) ? v : [v])) {
      if (one === undefined || one === null) continue;
      q.append(k, String(one));
    }
  }
  return q.toString();
}

/**
 * Perform one HTTP call. Returns `{status, data, text, headers}` for ANY HTTP status; throws only when no answer came
 * back (timeout, network), with `code` set so a read retry can tell the two apart.
 * @param {object} opts
 * @param {string} opts.url
 * @param {string} [opts.method]
 * @param {Record<string,string>} [opts.headers]
 * @param {Record<string,any>} [opts.query]
 * @param {any} [opts.json]   JSON body
 * @param {string} [opts.body] raw body (form-encoded etc.)
 * @param {number} [opts.timeoutMs]
 * @param {typeof fetch} [opts.fetch]
 */
export async function httpRequest({ url, method = 'GET', headers = {}, query, json, body, timeoutMs = 45_000, fetch: f } = {}) {
  const doFetch = f || globalThis.fetch;
  if (typeof doFetch !== 'function') throw new AnalyticsError('No fetch implementation available — pass `fetch` in the client config.', { status: 500, kind: 'config' });
  const qs = query ? queryString(query) : '';
  const full = qs ? `${url}${url.includes('?') ? '&' : '?'}${qs}` : url;
  const h = { accept: 'application/json', ...headers };
  let payload = body;
  if (json !== undefined) { payload = JSON.stringify(json); if (!Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['content-type'] = 'application/json'; }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl && timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await doFetch(full, { method: method.toUpperCase(), headers: h, body: payload, signal: ctrl?.signal });
  } catch (e) {
    const aborted = e?.name === 'AbortError' || ctrl?.signal?.aborted;
    throw new AnalyticsError(aborted ? `timeout of ${timeoutMs}ms exceeded` : `network error: ${e?.message || 'request failed'}`,
      { status: 0, kind: 'no_answer', code: aborted ? 'ETIMEDOUT' : (e?.code && NO_ANSWER_CODES.has(e.code) ? e.code : 'ERR_NETWORK') });
  } finally { if (timer) clearTimeout(timer); }
  const text = typeof res.text === 'function' ? await res.text() : '';
  let data = text;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } } else data = null;
  const hdrs = {};
  try { res.headers?.forEach?.((v, k) => { hdrs[k.toLowerCase()] = v; }); } catch {  }
  return { status: Number(res.status) || 0, data, text, headers: hdrs };
}

/** True when a thrown error is the vendor failing or not answering (5xx or no answer), rather than refusing. */
export function isTransient(e) {
  if (!e || typeof e !== 'object') return false;
  if (e.response) return Number(e.response.status) >= 500 && Number(e.response.status) < 600;
  return NO_ANSWER_CODES.has(String(e.code || '')) || /timeout of \d+ms exceeded/i.test(String(e.message || ''));
}

const is5xx = (st) => { const n = Number(st); return n >= 500 && n < 600; };

/** The wait before retry `n` (1-based): base·2^(n-1), plus up to 25% jitter. */
export const retryDelay = (n, base = 1000, rand = Math.random) => Math.round(base * 2 ** (n - 1) * (1 + 0.25 * rand()));

/**
 * Run one READ with bounded retry. `call(timeoutMs)` returns a response (`{status,…}`) or throws. A 5xx or no answer is
 * asked again after a growing, jittered wait (each try gets twice the previous timeout, inside the budget); a final
 * failure throws `outage(lastStatus)`. Any 2xx/4xx is returned as is; any other throw is rethrown untouched.
 * A WRITE must never go through this: it could land twice.
 */
export async function readRetried(call, {
  attempts = 3, baseMs = 1000, attemptMs = 20000, budgetMs = 55000,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, rand = Math.random,
  outage = (st) => new AnalyticsError('The service did not answer in time. Nothing was changed. Try again in a minute.', { status: 503, kind: 'vendor_outage', vendorStatus: st }),
} = {}) {
  const t0 = now();
  let last = 0;
  for (let i = 0; i < attempts; i++) {
    if (i) {
      const wait = retryDelay(i, baseMs, rand);
      if (now() - t0 + wait > budgetMs) break;
      await sleep(wait);
    }
    const left = budgetMs - (now() - t0);
    const timeout = Math.max(1000, Math.min(attemptMs * 2 ** i, left));
    try {
      const r = await call(timeout);
      if (!is5xx(r?.status)) return r;
      last = Number(r.status);
    } catch (e) {
      if (!isTransient(e)) throw e;
      last = Number(e.response?.status) || 0;
    }
  }
  throw outage(last);
}

/**
 * Resolve a credential: the config's own value wins; otherwise ask the injected `credentialStore` (from
 * `@hermoso/core`'s connectors interface) for `{account, provider}`.
 * @param {object} config
 * @param {string} provider
 * @param {string} [field]
 */
export async function resolveCredential(config = {}, provider, field = 'accessToken') {
  if (config[field]) return config[field];
  const store = config.credentialStore;
  if (store && typeof store.get === 'function') {
    const v = await store.get(config.account ?? 'default', provider);
    if (v && typeof v === 'object') return v[field] ?? v.accessToken ?? v.token ?? null;
    return v ?? null;
  }
  return null;
}

/** A not-connected error with the one shape every source uses. */
export const notConnected = (provider, message) => new AnalyticsError(message || `No ${provider} credential was supplied. Pass it in the client config.`, { status: 401, kind: 'auth', connector: provider, userInput: true });
