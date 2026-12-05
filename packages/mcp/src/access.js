import crypto from 'node:crypto';
import path from 'node:path';
import { promises as fsp } from 'node:fs';

export const LINK_PREFIX = 'hck_';
export const RELAY_PREFIX = 'hrk_';
export const PAIRING_TTL_MS = 10 * 60_000;
const FILE = 'connector-access.json';
const USAGE_FILE = 'connector-access-usage.json';
const KEY_RE = /^(hck|hrk)_[A-Za-z0-9_-]{43}$/;
const MAX_TOOLS = 2000;
const MAX_PENDING_CODES = 50;

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const sameHex = (a, b) => { const x = Buffer.from(String(a), 'hex'); const y = Buffer.from(String(b), 'hex'); return x.length === 32 && x.length === y.length && crypto.timingSafeEqual(x, y); };
const newKey = (prefix) => prefix + crypto.randomBytes(32).toString('base64url');
const B32 = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A pairing code: 24 characters (about 118 bits) in groups of four, e.g. hp-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx. */
function newPairingCode() {
  const bytes = crypto.randomBytes(24);
  const chars = [...bytes].map((b) => B32[b % B32.length]).join('');
  return 'hp-' + chars.match(/.{4}/g).join('-');
}
/** The code as typed (any case, spaces or dashes) to the form it is stored under. */
export const normalizePairingCode = (raw) => {
  const s = String(raw || '').toLowerCase().replace(/[\s-]/g, '');
  return s.length === 26 && s.startsWith('hp') ? s.slice(2) : s;
};

/** The key in a connector URL path (/mcp/<key>), or null. */
export const keyFromPath = (pathname) => { const m = /^\/mcp\/((?:hck|hrk)_[A-Za-z0-9_-]{43})\/?$/.exec(String(pathname || '')); return m ? m[1] : null; };
export const looksLikeAccessKey = (s) => KEY_RE.test(String(s || ''));

/** Parse "30d", "12h", "90m" or a number of days into milliseconds; null for none. */
export function parseDuration(v) {
  if (v == null || v === '' || v === true) return null;
  const m = /^(\d+)\s*([dhm]?)$/i.exec(String(v).trim());
  if (!m) throw new Error('Give a duration like 30d, 12h or 90m.');
  const n = Number(m[1]); const unit = (m[2] || 'd').toLowerCase();
  const ms = n * (unit === 'd' ? 86_400_000 : unit === 'h' ? 3_600_000 : 60_000);
  if (!(ms > 0) || ms > 3650 * 86_400_000) throw new Error('A duration must be more than zero and at most ten years.');
  return ms;
}

const publicRecord = (k) => ({ id: k.id, kind: k.kind, name: k.name, readOnly: !!k.readOnly, tools: k.tools ? [...k.tools] : null, createdAt: k.createdAt, expiresAt: k.expiresAt || null, lastUsedAt: k.lastUsedAt || null, revokedAt: k.revokedAt || null });

/**
 * accessStore({ dataDir, now? }) → { createKey, list, revoke, verify, createPairingCode, redeemPairingCode, allows }
 * The file is re-read when it changes on disk, so a key made or revoked with the CLI applies to a running server.
 */
export function accessStore({ dataDir, now = () => Date.now() } = {}) {
  if (!dataDir) throw new Error('accessStore needs a dataDir.');
  const file = path.join(dataDir, FILE);
  const usageFile = path.join(dataDir, USAGE_FILE);
  const usage = new Map();
  let usageSaved = 0;
  async function usageOf() {
    let fromDisk = {};
    try { const v = JSON.parse(await fsp.readFile(usageFile, 'utf8').catch(() => '{}') || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) fromDisk = v; } catch {  }
    for (const [k, v] of usage) if (!fromDisk[k] || fromDisk[k] < v) fromDisk[k] = v;
    return fromDisk;
  }
  let cache = null; let cacheStamp = '';
  let chain = Promise.resolve();
  const lockFile = `${file}.lock`;
  async function withFileLock(fn) {
    await fsp.mkdir(dataDir, { recursive: true });
    const owner = crypto.randomBytes(12).toString('hex');
    const until = Date.now() + 20_000;
    for (;;) {
      try { const h = await fsp.open(lockFile, 'wx', 0o600); try { await h.writeFile(owner); } finally { await h.close(); } break; }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const st = await fsp.stat(lockFile).catch(() => null);
        if (st && Date.now() - st.mtimeMs > 15_000) {
          const aside = `${lockFile}.${owner}.stale`;
          if (await fsp.rename(lockFile, aside).then(() => true, () => false)) await fsp.rm(aside, { force: true }).catch(() => {});
          continue;
        }
        if (Date.now() > until) throw new Error('The connector access file is locked by another process. Try again.');
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    try { return await fn(); }
    finally { if ((await fsp.readFile(lockFile, 'utf8').catch(() => '')) === owner) await fsp.rm(lockFile, { force: true }).catch(() => {}); }
  }
  const locked = (fn) => { const run = chain.then(() => withFileLock(async () => fn(await load({ fresh: true })))); chain = run.catch(() => {}); return run; };

  async function load({ fresh = false } = {}) {
    let st = null;
    try { st = await fsp.stat(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (!st) { cache = { keys: [], pairing: [] }; cacheStamp = ''; return cache; }
    const stamp = `${st.ino}:${st.mtimeMs}:${st.size}`;
    if (cache && !fresh && stamp === cacheStamp) return cache;
    const text = await fsp.readFile(file, 'utf8');
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`${FILE} in the data directory is not valid JSON; fix or remove it.`); }
    cache = { keys: Array.isArray(data.keys) ? data.keys : [], pairing: Array.isArray(data.pairing) ? data.pairing : [] };
    cacheStamp = stamp;
    return cache;
  }
  async function save(data) {
    await fsp.mkdir(dataDir, { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    await fsp.rename(tmp, file);
    await fsp.chmod(file, 0o600).catch(() => {});
    const st = await fsp.stat(file);
    cache = data; cacheStamp = `${st.ino}:${st.mtimeMs}:${st.size}`;
  }
  const cleanTools = (tools) => {
    if (tools == null) return null;
    const list = [...new Set([].concat(tools).map((t) => String(t).trim()).filter((t) => /^[A-Za-z0-9_.-]{1,80}$/.test(t)))];
    if (list.length > MAX_TOOLS) throw Object.assign(new Error(`At most ${MAX_TOOLS} tools per key.`), { status: 400 });
    return list;
  };

  async function createKey({ kind = 'link', name = '', readOnly = false, tools = null, expiresInMs = null } = {}) {
    if (kind !== 'link' && kind !== 'relay') throw new Error('kind must be link or relay.');
    const key = newKey(kind === 'relay' ? RELAY_PREFIX : LINK_PREFIX);
    const rec = { id: crypto.randomBytes(6).toString('hex'), kind, name: String(name || (kind === 'relay' ? 'Relay' : 'Connector link')).slice(0, 80), hash: sha256(key), readOnly: !!readOnly, tools: cleanTools(tools), createdAt: new Date(now()).toISOString(), expiresAt: expiresInMs ? new Date(now() + expiresInMs).toISOString() : null, revokedAt: null };
    await locked(async (d) => { await save({ ...d, keys: [...d.keys, rec] }); });
    return { key, record: publicRecord(rec) };
  }

  async function list() { const u = await usageOf().catch(() => ({})); return (await load()).keys.map((k) => publicRecord({ ...k, lastUsedAt: u[k.id] || null })); }

  async function revoke(id) {
    return locked(async (d) => {
      const k = d.keys.find((x) => x.id === String(id) && !x.revokedAt);
      if (!k) return false;
      k.revokedAt = new Date(now()).toISOString();
      await save(d);
      return true;
    });
  }

  /** The key's record when it is live (known, not revoked, not expired), else null. */
  async function verify(key) {
    if (!looksLikeAccessKey(key)) return null;
    const h = sha256(key);
    const d = await load();
    const k = d.keys.find((x) => sameHex(x.hash, h));
    if (!k || k.revokedAt) return null;
    if (k.expiresAt && Date.parse(k.expiresAt) <= now()) return null;
    usage.set(k.id, new Date(now()).toISOString());
    if (now() - usageSaved > 60_000) {
      usageSaved = now();
      usageOf().then(async (u) => { const tmp = `${usageFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`; await fsp.writeFile(tmp, JSON.stringify(u) + '\n', { mode: 0o600 }); await fsp.rename(tmp, usageFile); }).catch(() => {});
    }
    return publicRecord({ ...k, lastUsedAt: usage.get(k.id) });
  }

  async function createPairingCode({ name = '', readOnly = false, tools = null } = {}) {
    const code = newPairingCode();
    const expiresAt = new Date(now() + PAIRING_TTL_MS).toISOString();
    const cap = cleanTools(tools);
    await locked(async (d) => {
      const live = d.pairing.filter((p) => Date.parse(p.expiresAt) > now());
      if (live.length >= MAX_PENDING_CODES) throw Object.assign(new Error('Too many unused pairing codes. Wait ten minutes for them to expire.'), { status: 429 });
      await save({ ...d, pairing: [...live, { hash: sha256(normalizePairingCode(code)), name: String(name || 'Relay').slice(0, 80), readOnly: !!readOnly, ...(cap ? { tools: cap } : {}), expiresAt }] });
    });
    return { code, expiresAt };
  }

  /**
   * Redeem a pairing code once: { key, record } for a new relay key limited to `tools` (intersected with what
   * `available` allows), else null for an unknown, used or expired code.
   */
  async function redeemPairingCode(raw, { tools = null, available = null, client = '' } = {}) {
    const norm = normalizePairingCode(raw);
    if (!/^[a-z2-9]{24}$/.test(norm)) return null;
    const h = sha256(norm);
    const p = await locked(async (d) => {
      const i = d.pairing.findIndex((x) => sameHex(x.hash, h));
      if (i < 0) return null;
      const [hit] = d.pairing.splice(i, 1);
      await save({ ...d, pairing: d.pairing.filter((x) => Date.parse(x.expiresAt) > now()) });
      return Date.parse(hit.expiresAt) > now() ? hit : null;
    });
    if (!p) return null;
    let allowed = cleanTools(tools) || [];
    if (available) { const av = new Set(available); allowed = allowed.filter((t) => av.has(t)); }
    if (Array.isArray(p.tools)) { const cap = new Set(p.tools); allowed = allowed.filter((t) => cap.has(t)); }
    const label = [p.name, String(client || '').replace(/[^\w .:/-]/g, '').slice(0, 60)].filter(Boolean).join(' · ');
    return createKey({ kind: 'relay', name: label, readOnly: p.readOnly, tools: allowed });
  }

  return { file, createKey, list, revoke, verify, createPairingCode, redeemPairingCode };
}

/** Whether a key's record lets it see and call `tool` (a normalized tool with name and annotations). */
export function keyAllows(record, tool) {
  if (!record || !tool) return false;
  if (record.tools && !record.tools.includes(tool.name)) return false;
  if (record.readOnly && tool.annotations?.readOnlyHint !== true) return false;
  return true;
}
