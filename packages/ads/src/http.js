import { AdsError, kindForStatus } from './errors.js';


export function buildUrl(base, path, query) {
  const url = new URL(path && /^https?:/i.test(path) ? path : (base.replace(/\/+$/, '') + '/' + String(path ?? '').replace(/^\/+/, '')));
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null) continue;
    url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return url.toString();
}

async function readBody(res) {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

/** Pull the most human message out of a vendor error body. Platforms can override. */
export function genericVendorMessage(body) {
  if (body == null) return null;
  if (typeof body === 'string') return body.slice(0, 500);
  const e = body.error ?? body.errors?.[0] ?? body;
  if (typeof e === 'string') return e;
  return e?.error_user_msg ?? e?.message ?? e?.msg ?? e?.description ?? e?.error_description
    ?? body.message ?? body.error_description ?? null;
}

export class RequestContext {
  constructor({ platform, op, account, store, fetch, publicFetch, hooks }) {
    this.platform = platform;
    this.op = op;
    this.account = account;
    this.store = store;
    this._fetch = fetch;
    this.publicFetch = publicFetch;
    this.hooks = hooks;
    this._creds = undefined;
  }

  get fetch() { return this._fetch ?? globalThis.fetch; }

  async creds() {
    if (this._creds) return this._creds;
    const p = this.platform;
    const stored = this.store ? await this.store.get(this.account, p.provider) : null;
    const missing = (p.credentials ?? []).filter((f) => {
      if (!f.required) return false;
      if (f.required === 'unlessRefresh' && stored?.refreshToken) return false;
      return stored?.[f.name] == null || stored[f.name] === '';
    });
    if (!stored || missing.length) {
      throw new AdsError('not_connected',
        `${p.label} is not connected. Store credentials for provider "${p.provider}"` +
        (missing.length ? ` (missing: ${missing.map((f) => f.name + (f.env ? ` / ${f.env}` : '')).join(', ')})` : '') + '. See https://github.com/hermoso-ai/hermoso/blob/main/packages/ads/docs/bring-your-own-app.md, or use hosted Hermoso (https://hermoso.ai), which connects with one click where supported.',
        { platform: p.id, hint: { provider: p.provider, fields: (p.credentials ?? []).map((f) => f.name) } });
    }
    let creds = { ...stored };
    if (p.refresh && ((!creds.accessToken && (creds.refreshToken || p.mintsToken)) || (creds.expiresAt && Date.now() > Number(creds.expiresAt) - 60_000))) {
      creds = await this.refreshCreds(creds);
    }
    this._creds = creds;
    return creds;
  }

  async refreshCreds(creds) {
    const p = this.platform;
    if (!p.refresh) return creds;
    const next = await p.refresh(creds, this);
    if (!next) return creds;
    const merged = { ...creds, ...next };
    if (this.store?.set) await this.store.set(this.account, p.provider, merged);
    this._creds = merged;
    return merged;
  }

  /**
   * request({ method, path|url, query, headers, json, form, body, base, auth, raw })
   * Returns the parsed body (or { status, headers, body } with raw: true).
   */
  async request(opts, _retried = false) {
    const p = this.platform;
    const creds = opts.auth === false ? null : await this.creds();
    const base = opts.base ?? (typeof p.baseUrl === 'function' ? p.baseUrl(creds ?? {}) : p.baseUrl);
    const url = buildUrl(base, opts.url ?? opts.path, opts.query);
    const headers = { accept: 'application/json', ...(creds && p.authHeaders ? await p.authHeaders(creds, { ...opts, url }, this) : {}), ...(opts.headers ?? {}) };
    let body = opts.body;
    if (opts.json !== undefined) {
      body = JSON.stringify(opts.json);
      if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
    } else if (opts.form !== undefined) {
      const f = new URLSearchParams();
      for (const [k, v] of Object.entries(opts.form)) if (v != null) f.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
      body = f.toString();
      headers['content-type'] = 'application/x-www-form-urlencoded';
    }
    const method = (opts.method ?? 'GET').toUpperCase();

    let res;
    try {
      res = await this.fetch(url, { method, headers, body });
    } catch (e) {
      throw new AdsError('vendor', `${p.label} could not be reached: ${e?.message ?? e}`, { platform: p.id, op: this.op });
    }
    const parsed = await readBody(res);

    if (!res.ok) {
      const err = this.toError(res.status, parsed, res.headers);
      if (err.kind === 'auth' && !_retried && p.refresh && (creds?.refreshToken || p.mintsToken) && opts.auth !== false) {
        await this.refreshCreds(creds);
        return this.request(opts, true);
      }
      throw err;
    }
    if (p.checkBody) {
      const inner = p.checkBody(parsed);
      if (inner) {
        const err = this.toError(inner.status ?? 400, parsed, res.headers, inner);
        if (err.kind === 'auth' && !_retried && p.refresh && (creds?.refreshToken || p.mintsToken) && opts.auth !== false) {
          await this.refreshCreds(creds);
          return this.request(opts, true);
        }
        throw err;
      }
    }
    return opts.raw ? { status: res.status, headers: res.headers, body: parsed } : parsed;
  }

  toError(status, body, headers, preset) {
    const p = this.platform;
    const mapped = preset ?? (p.parseError ? p.parseError(status, body, headers) : null) ?? {};
    const kind = mapped.kind ?? kindForStatus(status);
    const secrets = Object.values(this._creds || {}).filter((v) => typeof v === 'string' && v.length >= 8);
    const redact = (t) => secrets.reduce((acc, v) => acc.split(v).join('[redacted]'), String(t));
    const vendor = redact(mapped.message ?? genericVendorMessage(body) ?? `HTTP ${status}`);
    const retryAfter = headers?.get?.('retry-after') ?? undefined;
    const lead = {
      auth: `${p.label} rejected the credentials (expired or revoked); reconnect.`,
      permission: `${p.label} refused: the token lacks a permission or a role on this account.`,
      rate_limit: `${p.label} is rate limiting; wait before retrying.`,
      not_found: `${p.label} could not find that object.`,
    }[kind];
    const message = mapped.userMessage ? redact(mapped.userMessage) : lead ? `${lead} ${vendor}` : `${p.label}: ${vendor}`;
    return new AdsError(kind, message, {
      platform: p.id, op: this.op, status, code: mapped.code, vendor, retryAfter: retryAfter ? Number(retryAfter) || retryAfter : undefined,
    });
  }
}
