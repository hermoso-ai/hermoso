
export class HttpError extends Error {
  constructor(message, { status = 0, body = null, platform = '', code = '' } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
    if (platform) this.platform = platform;
    if (code) this.code = code;
  }
}

/** The platform's own words for an error body, wherever it puts them. */
export function vendorMessage(body) {
  if (!body || typeof body !== 'object') return typeof body === 'string' ? body.slice(0, 400) : '';
  const e = body.error;
  if (e && typeof e === 'object') {
    if (e.error_user_msg) return [e.error_user_title, e.error_user_msg].filter(Boolean).join(': ');
    if (e.message) return e.message;
  }
  if (typeof e === 'string' && body.error_description) return `${e}: ${body.error_description}`;
  if (body.detail) return body.title ? `${body.title}: ${body.detail}` : body.detail;
  if (Array.isArray(body.errors) && body.errors.length) return body.errors.map((x) => x.message || x.detail || JSON.stringify(x)).join('; ');
  return body.message || body.description || body.error_description || (typeof e === 'string' ? e : '') || '';
}

function buildUrl(url, query) {
  if (!query) return url;
  const u = new URL(url);
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    u.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return u.toString();
}

/**
 * @returns {Promise<{status:number, data:any, headers:Headers}>}
 */
export async function request(ctx, { method = 'GET', url, query, json, form, body, headers = {}, timeoutMs = 30000, maxBytes, platform = '', raw = false } = {}) {
  const h = { ...headers };
  let payload = body;
  if (json !== undefined) { payload = JSON.stringify(json); h['content-type'] = 'application/json'; }
  else if (form !== undefined) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(form)) if (v !== undefined && v !== null) p.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    payload = p.toString();
    h['content-type'] = 'application/x-www-form-urlencoded';
  }
  let res;
  try {
    res = await ctx.fetch(buildUrl(url, query), { method, headers: h, body: payload, timeoutMs, ...(maxBytes ? { maxBytes } : {}), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const code = e?.cause?.code || e?.code || (e?.name === 'TimeoutError' ? 'ETIMEDOUT' : '');
    throw new HttpError(`${platform || 'The platform'} could not be reached (${code || e?.message || 'network error'}).`, { status: 0, platform, code });
  }
  if (raw) return { status: res.status, data: res, headers: res.headers };
  const text = await res.text();
  let data = text;
  if (text) { try { data = JSON.parse(text); } catch {  } } else data = null;
  if (!res.ok) {
    const msg = vendorMessage(data) || `HTTP ${res.status}`;
    throw new HttpError(`${platform || 'The platform'} refused the request: ${msg}`, { status: res.status, body: data, platform });
  }
  return { status: res.status, data, headers: res.headers };
}

/**
 * A multipart/form-data body as a Buffer. Core's fetchSafe takes only replayable bodies (string or bytes), so uploads
 * are built here rather than with FormData.
 * @param {Array<[string, string | {data: Buffer|Uint8Array, filename?: string, contentType?: string}]>} parts
 */
export function multipart(parts) {
  const boundary = `----hermoso${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
  const chunks = [];
  for (const [name, v] of parts) {
    if (v && typeof v === 'object' && v.data) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${v.filename || 'file'}"\r\nContent-Type: ${v.contentType || 'application/octet-stream'}\r\n\r\n`));
      chunks.push(Buffer.from(v.data));
      chunks.push(Buffer.from('\r\n'));
    } else {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${String(v)}\r\n`));
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

/**
 * Poll `read()` until `done(result)` is true. Waits on the SAME object id every time: a slow platform is never
 * answered by creating a second container or upload, which is how duplicates are made.
 * @returns {Promise<{ok:boolean, last:any}>}
 */
export async function pollUntil(ctx, { read, done, fail = () => null, waits = [0, 500, 1000, 2000, 3000, 5000, 10000], budgetMs = 5 * 60 * 1000 }) {
  const t0 = ctx.now();
  let last = null;
  for (let i = 0; ; i++) {
    const wait = waits[Math.min(i, waits.length - 1)];
    if (wait) await ctx.sleep(wait);
    try { last = await read(); } catch (e) { last = { readError: e }; }
    const f = last && !last.readError ? fail(last) : null;
    if (f) throw f;
    if (last && !last.readError && done(last)) return { ok: true, last };
    if (ctx.now() - t0 >= budgetMs) return { ok: false, last };
  }
}
