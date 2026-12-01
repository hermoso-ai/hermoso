import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HermosoError } from './errors.mjs';

export const defaultDataDir = () => process.env.HERMOSO_DATA_DIR || path.join(os.homedir(), '.hermoso-open');

/**
 * The account a call uses when it names none: HERMOSO_ACCOUNT, else "default". A self-hosted install is usually one
 * workspace, so "omit for the default" means this id everywhere (publishing, ads, analytics, commerce).
 */
export const DEFAULT_ACCOUNT = 'default';
export const defaultAccountId = (env = process.env) => (env.HERMOSO_ACCOUNT && String(env.HERMOSO_ACCOUNT).trim()) || DEFAULT_ACCOUNT;

function keyFrom(secret) {
  const s = String(secret).trim();
  if (/^[0-9a-f]{64}$/i.test(s)) return Buffer.from(s, 'hex');
  const b = Buffer.from(s, 'base64');
  if (b.length === 32 && /^[A-Za-z0-9+/=_-]+$/.test(s)) return b;
  return crypto.scryptSync(s, 'hermoso-credential-store', 32);
}

function loadOrCreateKeyFile(file) {
  try { return Buffer.from(fsSync.readFileSync(file, 'utf8').trim(), 'hex'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fsSync.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const key = crypto.randomBytes(32);
  fsSync.writeFileSync(file, key.toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
  return key;
}

const validId = (s, what) => {
  if (what === 'account' && (s == null || s === '')) return defaultAccountId();
  if (typeof s !== 'string' || !s || s.length > 200) throw new HermosoError(`${/^[aeiou]/i.test(what) ? 'An' : 'A'} ${what} id is required.`, { code: 'bad_request', param: what });
  return s;
};

export function encrypt(key, plaintext) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return { v: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
export function decrypt(key, box) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
}

/**
 * The default store: one encrypted file.
 * @param {object} [o]
 * @param {string} [o.file]   default <dataDir>/credentials.enc
 * @param {string} [o.secret] default HERMOSO_SECRET_KEY, else a key file at <dataDir>/secret.key
 */
export function fileCredentialStore({ dir = defaultDataDir(), file = path.join(dir, 'credentials.enc'), secret = process.env.HERMOSO_SECRET_KEY, keyFile = path.join(dir, 'secret.key') } = {}) {
  let key = null;
  const getKey = () => (key ||= secret ? keyFrom(secret) : loadOrCreateKeyFile(keyFile));
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  async function read() {
    let raw;
    try { raw = await fs.readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
    try { return JSON.parse(decrypt(getKey(), JSON.parse(raw))); } catch (e) {
      throw new HermosoError('The credential store could not be decrypted: the key (HERMOSO_SECRET_KEY or secret.key) does not match the file.', { code: 'decrypt_failed', cause: e });
    }
  }
  async function write(all) {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(encrypt(getKey(), JSON.stringify(all))), { mode: 0o600 });
    await fs.rename(tmp, file);
  }
  return {
    kind: 'file',
    get: (account, provider) => serial(async () => (await read())[validId(account, 'account')]?.[validId(provider, 'provider')] ?? null),
    set: (account, provider, value) => serial(async () => {
      const all = await read(); (all[validId(account, 'account')] ||= {})[validId(provider, 'provider')] = value; await write(all);
    }),
    delete: (account, provider) => serial(async () => {
      const a = validId(account, 'account'), p = validId(provider, 'provider');
      const all = await read(); const had = !!all[a]?.[p];
      if (had) { delete all[a][p]; if (!Object.keys(all[a]).length) delete all[a]; await write(all); }
      return had;
    }),
    list: (account) => serial(async () => Object.keys((await read())[validId(account, 'account')] || {})),
  };
}

/** In-memory store (tests, or a host that keeps credentials elsewhere and syncs them in). */
export function memoryCredentialStore() {
  const m = new Map();
  const k = (a, p) => `${validId(a, 'account')}\u0000${validId(p, 'provider')}`;
  return {
    kind: 'memory',
    async get(a, p) { const v = m.get(k(a, p)); return v === undefined ? null : structuredClone(v); },
    async set(a, p, v) { m.set(k(a, p), structuredClone(v)); },
    async delete(a, p) { return m.delete(k(a, p)); },
    async list(a) { const pre = `${validId(a, 'account')}\u0000`; return [...m.keys()].filter((x) => x.startsWith(pre)).map((x) => x.slice(pre.length)); },
  };
}

let current = null;
/** The process-wide store (lazily the file store). Replace it with setCredentialStore(yourStore). */
export const credentialStore = {
  get: (...a) => (current ||= fileCredentialStore()).get(...a),
  set: (...a) => (current ||= fileCredentialStore()).set(...a),
  delete: (...a) => (current ||= fileCredentialStore()).delete(...a),
  list: (...a) => (current ||= fileCredentialStore()).list(...a),
};
export function setCredentialStore(store) {
  for (const f of ['get', 'set', 'delete', 'list']) if (typeof store?.[f] !== 'function') throw new TypeError(`setCredentialStore: store.${f} must be a function`);
  current = store;
  return credentialStore;
}
