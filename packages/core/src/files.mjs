import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { localBlobStore, checkKey, guessType } from './storage.mjs';
import { defaultDataDir } from './connectors.mjs';

const DAY = 86_400;

function loadSecret(dir, secret) {
  if (secret) return Buffer.from(String(secret));
  const file = path.join(dir, '.signing-key');
  try { return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = crypto.randomBytes(32);
  try { fs.writeFileSync(file, key.toString('hex') + '\n', { mode: 0o600, flag: 'wx' }); } catch (e) {
    if (e.code === 'EEXIST') return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
    throw e;
  }
  return key;
}

/**
 * @param {object} [o]
 * @param {string} [o.dir]         where files live (default <HERMOSO_DATA_DIR>/files)
 * @param {string|Function} [o.baseUrl]  the server's public origin (or a function answering it, for a port known only
 *                                 after listen); URLs become <baseUrl>/files/<key>?exp=…&sig=…
 * @param {string} [o.secret]      signing key (default FILES_SECRET, else a key file in `dir`)
 * @param {number} [o.ttlSeconds]  how long a signed URL works (default HERMOSO_FILE_URL_TTL, else 30 days)
 */
export function fileStore({ dir = path.join(defaultDataDir(), 'files'), baseUrl = '', secret = process.env.FILES_SECRET, ttlSeconds = Number(process.env.HERMOSO_FILE_URL_TTL) || 30 * DAY } = {}) {
  const local = localBlobStore({ dir, publicBaseUrl: '/files' });
  let key = null;
  const signingKey = () => (key ||= loadSecret(dir, secret));
  const origin = () => String((typeof baseUrl === 'function' ? baseUrl() : baseUrl) || '').replace(/\/+$/, '');
  const sign = (k, exp) => crypto.createHmac('sha256', signingKey()).update(`${k}\n${exp}`).digest('base64url');
  const encKey = (k) => k.split('/').map(encodeURIComponent).join('/');

  async function url(k, { expiresIn = ttlSeconds } = {}) {
    checkKey(k);
    const base = origin();
    if (!base) return pathToFileURL(path.join(dir, k)).href;
    const exp = Math.floor(Date.now() / 1000) + Math.max(60, Number(expiresIn) || ttlSeconds);
    return `${base}/files/${encKey(k)}?exp=${exp}&sig=${sign(k, exp)}`;
  }
  return {
    kind: 'files',
    dir,
    get baseUrl() { return origin(); },
    async put(k, data, opts = {}) {
      const r = await local.put(k, data, opts);
      return { ...r, url: await url(k) };
    },
    get: (k) => local.get(k),
    url,
    delete: (k) => local.delete(k),
    exists: (k) => local.exists(k),
    /** True when `sig` is this store's signature for `k` and `exp` (unix seconds) has not passed. */
    verify(k, exp, sig) {
      const e = Number(exp);
      if (!Number.isFinite(e) || e < Date.now() / 1000 || typeof sig !== 'string') return false;
      const want = Buffer.from(sign(k, e)); const got = Buffer.from(sig);
      return want.length === got.length && crypto.timingSafeEqual(want, got);
    },
    /** The absolute path of a key (after checking it). */
    pathOf: (k) => path.join(dir, checkKey(k)),
    /** The same store answering links on another origin (e.g. the host a request came in on). */
    at: (otherBase) => fileStore({ dir, baseUrl: otherBase, secret, ttlSeconds }),
  };
}

/**
 * Answer GET/HEAD /files/<key> from a fileStore. `authorized` lets a bearer token in as well as a valid signature.
 * Writes the response itself (node:http); returns false when the path is not under /files/.
 */
export async function serveFile(store, req, res, { authorized = false } = {}) {
  const u = new URL(req.url || '/', 'http://x');
  if (!u.pathname.startsWith('/files/')) return false;
  const deny = (status, msg) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify({ error: msg })); return true; };
  if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405, 'GET only.');
  let k;
  try { k = checkKey(decodeURIComponent(u.pathname.slice('/files/'.length))); } catch { return deny(400, 'Bad file path.'); }
  if (k.endsWith('.meta.json') || k.startsWith('.') || k.includes('/.')) return deny(404, 'Not found.');
  if (!authorized && !store.verify(k, u.searchParams.get('exp'), u.searchParams.get('sig'))) return deny(403, 'This link is not valid or has expired.');
  const file = store.pathOf(k);
  let st;
  try { st = await fsp.stat(file); } catch { return deny(404, 'Not found.'); }
  if (!st.isFile()) return deny(404, 'Not found.');
  let contentType = guessType(k);
  try { contentType = JSON.parse(await fsp.readFile(`${file}.meta.json`, 'utf8')).contentType || contentType; } catch {  }
  const headers = { 'content-type': contentType, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  let start = 0, end = st.size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); res.end(); return true; }
    status = 206; headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['content-length'] = String(end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(file, { start, end }).pipe(res);
  return true;
}

const MEDIA_EXT = /\.(png|jpe?g|webp|gif|svg|mp4|webm|mov|m4a|mp3|wav|srt|vtt|pdf|zip)$/i;

/**
 * Copy every LOCAL file a tool answered (file:// URLs, or absolute paths to an existing media file) into the store
 * and put the store's URL in its place. Anything else (http URLs, text, numbers) is returned unchanged. A file that
 * appears several times is stored once.
 * @param {*} value       a tool result
 * @param {object} store  a fileStore (or any store whose put() answers { url })
 * @param {object} [o]    { prefix: key prefix (default "out"), now }
 */
export async function keepLocalFiles(value, store, { prefix = 'out', now = new Date() } = {}) {
  if (!store?.put) return value;
  const done = new Map();
  const day = now.toISOString().slice(0, 10);
  const localPath = (s) => {
    if (s.startsWith('file://')) { try { return fileURLToPath(s); } catch { return null; } }
    if (path.isAbsolute(s) && MEDIA_EXT.test(s) && !s.includes('\n') && s.length < 1024) return s;
    return null;
  };
  async function keep(s) {
    const p = localPath(s);
    if (!p) return s;
    if (store.dir && path.resolve(p).startsWith(path.resolve(store.dir) + path.sep)) {
      return store.url(path.relative(store.dir, p).split(path.sep).join('/'));
    }
    if (done.has(p)) return done.get(p);
    let data;
    try { const st = await fsp.stat(p); if (!st.isFile()) return s; data = await fsp.readFile(p); } catch { return s; }
    const name = path.basename(p).replace(/[^A-Za-z0-9._-]/g, '-').slice(-120) || 'file';
    const k = `${prefix}/${day}/${crypto.randomBytes(6).toString('hex')}-${name}`;
    const put = await store.put(k, data, { contentType: guessType(name) });
    const out = put?.url || s;
    done.set(p, out);
    return out;
  }
  async function walk(v, depth) {
    if (depth > 12 || v == null) return v;
    if (typeof v === 'string') return keep(v);
    if (Array.isArray(v)) { const r = []; for (const x of v) r.push(await walk(x, depth + 1)); return r; }
    if (typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array)) {
      const r = {};
      for (const [kk, x] of Object.entries(v)) r[kk] = await walk(x, depth + 1);
      return r;
    }
    return v;
  }
  return walk(value, 0);
}
