import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HermosoError } from './errors.mjs';
import { defaultDataDir } from './connectors.mjs';

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', json: 'application/json', txt: 'text/plain', html: 'text/html', pdf: 'application/pdf' };
export const guessType = (key) => TYPES[String(key).split('.').pop().toLowerCase()] || 'application/octet-stream';

/** Keys are relative paths of safe characters; no `..`, no leading slash. */
export function checkKey(key) {
  const k = String(key ?? '');
  if (!k || k.length > 512 || k.startsWith('/') || k.split('/').some((s) => s === '..' || s === '.' || s === '') || !/^[A-Za-z0-9._\-/]+$/.test(k)) {
    throw new HermosoError(`Invalid blob key "${k.slice(0, 80)}": use letters, digits, . _ - and / only.`, { code: 'bad_key', param: 'key' });
  }
  return k;
}
const toBuffer = (data) => (Buffer.isBuffer(data) ? data : data instanceof Uint8Array ? Buffer.from(data) : typeof data === 'string' ? Buffer.from(data) : (() => { throw new HermosoError('put(key, data): data must be a Buffer, Uint8Array or string.', { code: 'bad_request' }); })());

/**
 * Files in a directory. `publicBaseUrl` is where your server serves that directory (default `/files`).
 */
export function localBlobStore({ dir = path.join(defaultDataDir(), 'blobs'), publicBaseUrl = process.env.HERMOSO_PUBLIC_FILES_URL || '/files' } = {}) {
  const abs = (key) => path.join(dir, checkKey(key));
  const meta = (key) => `${abs(key)}.meta.json`;
  const base = publicBaseUrl.replace(/\/+$/, '');
  return {
    kind: 'local',
    dir,
    async put(key, data, { contentType } = {}) {
      const buf = toBuffer(data); const ct = contentType || guessType(key);
      await fs.mkdir(path.dirname(abs(key)), { recursive: true });
      const tmp = `${abs(key)}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await fs.writeFile(tmp, buf); await fs.rename(tmp, abs(key));
      await fs.writeFile(meta(key), JSON.stringify({ contentType: ct }));
      return { key, url: `${base}/${key}`, size: buf.length, contentType: ct };
    },
    async get(key) {
      try {
        const data = await fs.readFile(abs(key));
        let contentType = guessType(key);
        try { contentType = JSON.parse(await fs.readFile(meta(key), 'utf8')).contentType || contentType; } catch {  }
        return { data, contentType };
      } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    async url(key) { return `${base}/${checkKey(key)}`; },
    async delete(key) { await fs.rm(abs(key), { force: true }); await fs.rm(meta(key), { force: true }); },
    async exists(key) { try { await fs.access(abs(key)); return true; } catch { return false; } },
  };
}

const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encPath = (p) => p.split('/').map(enc).join('/');
const amzDate = (d) => d.toISOString().replace(/[:-]|\.\d{3}/g, '');

function signingKey(secret, date, region, service) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), service), 'aws4_request');
}

/**
 * A SigV4 presigned URL (query-string auth). Exported so it can be checked against the published test vector.
 */
export function presignUrl({ method = 'GET', url, region, accessKeyId, secretAccessKey, sessionToken, expiresIn = 3600, now = new Date(), service = 's3' }) {
  const u = new URL(url);
  const t = amzDate(now); const day = t.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const q = new URLSearchParams(u.search);
  q.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  q.set('X-Amz-Credential', `${accessKeyId}/${scope}`);
  q.set('X-Amz-Date', t);
  q.set('X-Amz-Expires', String(expiresIn));
  if (sessionToken) q.set('X-Amz-Security-Token', sessionToken);
  q.set('X-Amz-SignedHeaders', 'host');
  const canonQuery = [...q.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canon = [method, encPath(decodeURIComponent(u.pathname)), canonQuery, `host:${u.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', t, scope, hash(canon)].join('\n');
  const sig = hmac(signingKey(secretAccessKey, day, region, service), toSign).toString('hex');
  return `${u.origin}${encPath(decodeURIComponent(u.pathname))}?${canonQuery}&X-Amz-Signature=${sig}`;
}

/** Authorization headers for one request (header auth). */
export function signHeaders({ method, url, region, accessKeyId, secretAccessKey, sessionToken, body = Buffer.alloc(0), headers = {}, now = new Date(), service = 's3' }) {
  const u = new URL(url);
  const t = amzDate(now); const day = t.slice(0, 8);
  const payloadHash = hash(body);
  const h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host: u.host, 'x-amz-date': t, 'x-amz-content-sha256': payloadHash, ...(sessionToken ? { 'x-amz-security-token': sessionToken } : {}) };
  const names = Object.keys(h).sort();
  const canonQuery = [...u.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canon = [method, encPath(decodeURIComponent(u.pathname)), canonQuery, names.map((n) => `${n}:${h[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const sig = hmac(signingKey(secretAccessKey, day, region, service), ['AWS4-HMAC-SHA256', t, scope, hash(canon)].join('\n')).toString('hex');
  return { ...h, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` };
}

/**
 * Any S3-compatible bucket.
 *   s3BlobStore({ endpoint: 'https://<account>.r2.cloudflarestorage.com', region: 'auto', bucket, accessKeyId, secretAccessKey, publicBaseUrl })
 * `publicBaseUrl` set: url() answers public links. Unset: url() answers presigned GET links (expiresIn seconds).
 * Defaults read S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_BASE_URL.
 */
export function s3BlobStore({
  endpoint = process.env.S3_ENDPOINT, region = process.env.S3_REGION || 'us-east-1', bucket = process.env.S3_BUCKET,
  accessKeyId = process.env.S3_ACCESS_KEY_ID, secretAccessKey = process.env.S3_SECRET_ACCESS_KEY, sessionToken = process.env.S3_SESSION_TOKEN,
  publicBaseUrl = process.env.S3_PUBLIC_BASE_URL, forcePathStyle = true, prefix = '', fetch: f = globalThis.fetch,
} = {}) {
  if (!bucket || !accessKeyId || !secretAccessKey) throw new HermosoError('s3BlobStore needs bucket, accessKeyId and secretAccessKey (or S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY).', { code: 'not_configured' });
  const ep = new URL(endpoint || `https://s3.${region}.amazonaws.com`);
  const objectUrl = (key) => {
    const k = `${prefix}${checkKey(key)}`;
    return forcePathStyle ? `${ep.origin}/${bucket}/${k}` : `${ep.protocol}//${bucket}.${ep.host}/${k}`;
  };
  const creds = { region, accessKeyId, secretAccessKey, sessionToken };
  async function send(method, key, { body, contentType } = {}) {
    const url = objectUrl(key);
    const headers = signHeaders({ method, url, body: body || Buffer.alloc(0), headers: contentType ? { 'content-type': contentType } : {}, ...creds });
    delete headers.host;
    return f(url, { method, headers, body });
  }
  return {
    kind: 's3',
    async put(key, data, { contentType } = {}) {
      const buf = toBuffer(data); const ct = contentType || guessType(key);
      const res = await send('PUT', key, { body: buf, contentType: ct });
      if (!res.ok) throw new HermosoError(`Storage refused the upload (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`, { code: 'storage_error', status: res.status });
      return { key, url: await this.url(key), size: buf.length, contentType: ct };
    },
    async get(key) {
      const res = await send('GET', key);
      if (res.status === 404) return null;
      if (!res.ok) throw new HermosoError(`Storage read failed (HTTP ${res.status}).`, { code: 'storage_error', status: res.status });
      return { data: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || guessType(key) };
    },
    async url(key, { expiresIn = 3600 } = {}) {
      if (publicBaseUrl) return `${publicBaseUrl.replace(/\/+$/, '')}/${prefix}${checkKey(key)}`;
      return presignUrl({ url: objectUrl(key), expiresIn, ...creds });
    },
    async delete(key) {
      const res = await send('DELETE', key);
      if (!res.ok && res.status !== 404) throw new HermosoError(`Storage delete failed (HTTP ${res.status}).`, { code: 'storage_error', status: res.status });
    },
    async exists(key) {
      const res = await send('HEAD', key);
      if (res.status === 404) return false;
      if (!res.ok) throw new HermosoError(`Storage check failed (HTTP ${res.status}).`, { code: 'storage_error', status: res.status });
      return true;
    },
  };
}

let current = null;
/** The process-wide store: S3 when S3_BUCKET is set, else a local directory. Replace with setBlobStore(). */
export function getBlobStore() {
  return (current ||= process.env.S3_BUCKET ? s3BlobStore() : localBlobStore());
}
export function setBlobStore(store) {
  for (const f of ['put', 'get', 'url']) if (typeof store?.[f] !== 'function') throw new TypeError(`setBlobStore: store.${f} must be a function`);
  current = store;
  return store;
}
/** Convenience facade over getBlobStore(). */
export const blobStore = {
  put: (...a) => getBlobStore().put(...a),
  get: (...a) => getBlobStore().get(...a),
  url: (...a) => getBlobStore().url(...a),
  delete: (...a) => getBlobStore().delete(...a),
  exists: (...a) => getBlobStore().exists(...a),
};
