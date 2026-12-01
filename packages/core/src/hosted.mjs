import crypto from 'node:crypto';
import { HermosoError } from './errors.mjs';

export const DEFAULT_BASE_URL = 'https://app.hermoso.ai';
const VERSION = '0.1.0';
const WAITS_MS = [2000, 5000, 10000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} [o]
 * @param {string} [o.apiKey]   default: HERMOSO_API_KEY
 * @param {string} [o.baseUrl]  default: HERMOSO_API_BASE, else https://app.hermoso.ai
 * @param {string} [o.workspace] act in this workspace (profile) id; sent as X-Hermoso-User
 * @param {Function} [o.fetch]  a fetch implementation (tests)
 * @param {number[]} [o.retryWaitsMs]
 * @param {number} [o.timeoutMs] per request, default 120000
 */
export function hostedClient({ apiKey = process.env.HERMOSO_API_KEY, baseUrl = process.env.HERMOSO_API_BASE || DEFAULT_BASE_URL, workspace, fetch: f = globalThis.fetch, retryWaitsMs = WAITS_MS, timeoutMs = 120_000 } = {}) {
  const base = String(baseUrl).replace(/\/+$/, '');

  async function request(method, path, { query, body, headers = {}, idempotencyKey, raw = false, contentType } = {}) {
    if (!apiKey && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(base)) {
      throw new HermosoError('No Hermoso API key. Set HERMOSO_API_KEY (create one at app.hermoso.ai under Settings, API keys), or pass apiKey.', { code: 'not_configured', status: 401 });
    }
    const qs = query ? Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '') : [];
    const url = `${base}${path}${qs.length ? `?${new URLSearchParams(qs.map(([k, v]) => [k, String(v)]))}` : ''}`;
    const isRead = method === 'GET' || method === 'HEAD';
    const h = {
      accept: 'application/json',
      'user-agent': `hermoso-open/${VERSION}`,
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      ...(workspace ? { 'x-hermoso-user': workspace } : {}),
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      ...headers,
    };
    let payload;
    if (body !== undefined) {
      if (body instanceof Uint8Array || typeof body === 'string') { payload = body; h['content-type'] = contentType || 'application/octet-stream'; }
      else { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    }
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await f(url, { method, headers: h, body: payload, signal: AbortSignal.timeout(timeoutMs) });
      } catch (e) {
        if (isRead && attempt < retryWaitsMs.length) { await sleep(retryWaitsMs[attempt]); continue; }
        throw new HermosoError(isRead
          ? `Could not reach Hermoso (${e?.message || e}).`
          : `Could not reach Hermoso (${e?.message || e}). The request may or may not have been received; check before sending it again.`, { code: 'network', retryable: isRead, cause: e });
      }
      const ct = res.headers.get('content-type') || '';
      const frontDoor = !/json/i.test(ct) && (res.status === 429 || (isRead && [502, 503, 504].includes(res.status)));
      if (frontDoor && attempt < retryWaitsMs.length) { await sleep(retryWaitsMs[attempt]); continue; }
      if (raw && res.ok) return res;
      let data = null;
      const text = await res.text();
      if (text) { try { data = JSON.parse(text); } catch { data = null; } }
      if (!res.ok) {
        const e = data?.error;
        const message = (e && typeof e === 'object' ? e.message : typeof e === 'string' ? e : data?.message) || `Hermoso answered HTTP ${res.status}.`;
        throw new HermosoError(message, {
          status: res.status, code: (e && e.code) || data?.code || `http_${res.status}`, type: e?.type, param: e?.param,
          requestId: data?.request_id || res.headers.get('x-request-id') || undefined, retryable: res.status === 429 || res.status >= 500,
          details: e && typeof e === 'object' ? e : undefined,
        });
      }
      if (data && typeof data === 'object' && !Array.isArray(data) && 'data' in data && !('object' in data)) return data.data;
      return data;
    }
  }

  const client = {
    baseUrl: base,
    request,
    get: (path, query, opts) => request('GET', path, { ...opts, query }),
    post: (path, body, opts) => request('POST', path, { ...opts, body }),
    patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
    put: (path, body, opts) => request('PUT', path, { ...opts, body }),
    del: (path, query, opts) => request('DELETE', path, { ...opts, query }),

    /** The live model catalog: ids, labels, aspect ratios, sizes, lengths, audio. */
    listModels: (type) => request('GET', '/v1/models', { query: { type } }),
    /** Queue one image or video render; answers the Job. Body: { type, prompt, model?, aspect_ratio?, duration_seconds?, ref_image?, ref_images?, use_brand?, image_size? } */
    createGeneration: (body, { idempotencyKey = crypto.randomUUID() } = {}) => request('POST', '/v1/generations', { body, idempotencyKey }),
    getJob: (id) => request('GET', `/v1/jobs/${encodeURIComponent(id)}`),
    listJobs: (query) => request('GET', '/v1/jobs', { query }),
    cancelJob: (id) => request('POST', `/v1/jobs/${encodeURIComponent(id)}/cancel`),
    /**
     * Poll a job until it is `done` or `error`. Resolves with the finished Job; a job that ends in `error` rejects
     * with its own message. An unknown status keeps polling (the status set may grow).
     */
    async waitForJob(id, { intervalMs = 4000, timeoutMs: limit = 20 * 60_000, onProgress } = {}) {
      const until = Date.now() + limit;
      for (;;) {
        const job = await client.getJob(id);
        onProgress?.(job);
        if (job?.status === 'done') return job;
        if (job?.status === 'error') throw new HermosoError(job.error_message || 'The render failed.', { code: job.cancelled ? 'cancelled' : 'job_failed', details: job });
        if (Date.now() > until) throw new HermosoError(`Job ${id} did not finish within ${Math.round(limit / 1000)}s. It may still finish: poll it again later.`, { code: 'timeout', retryable: true, details: job });
        await sleep(intervalMs);
      }
    },
    /** Every tool this key can call (the same set the MCP server lists). */
    listTools: (query) => request('GET', '/v1/tools', { query }),
    getTool: (name) => request('GET', `/v1/tools/${encodeURIComponent(name)}`),
    /** Call a tool by name; answers { text, data }. `wait: 0` answers a job handle at once for render tools. */
    callTool: (name, args = {}, { wait, idempotencyKey } = {}) => request('POST', `/v1/tools/${encodeURIComponent(name)}`, { body: args, query: { wait }, idempotencyKey }),
    /** Host a file: { url } to fetch one, or { data, contentType, fileName } to upload bytes. Answers the Media. */
    uploadMedia({ url, data, contentType, fileName } = {}) {
      if (url) return request('POST', '/v1/media', { body: { url }, idempotencyKey: crypto.randomUUID() });
      return request('POST', '/v1/media', { body: data, contentType, headers: fileName ? { 'x-file-name': fileName } : {}, idempotencyKey: crypto.randomUUID() });
    },
    getCredits: () => request('GET', '/v1/credits'),
    listBrands: () => request('GET', '/v1/brands'),
    listConnections: () => request('GET', '/v1/connections'),
    listChannels: () => request('GET', '/v1/channels'),
  };
  return client;
}
