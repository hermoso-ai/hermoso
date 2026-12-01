import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { HermosoError } from './errors.mjs';
import { defaultDataDir } from './connectors.mjs';

const now = () => Date.now();
const newId = () => `job_${crypto.randomBytes(9).toString('hex')}`;
const errText = (e) => (e && typeof e === 'object' ? (e.message || String(e)) : String(e ?? 'failed')).slice(0, 2000);
const backoff = (attempts) => Math.min(60 * 60_000, 2 ** attempts * 5000);

function worker(q, { types, handler, concurrency = 1, pollMs = 1000, leaseMs = 5 * 60_000, worker: name = `w_${crypto.randomBytes(4).toString('hex')}`, onError } = {}) {
  if (typeof handler !== 'function') throw new TypeError('work({ handler }) is required');
  let stopped = false; let active = 0; let timer = null;
  const tick = async () => {
    if (stopped) return;
    while (!stopped && active < concurrency) {
      const job = await q.claim({ types, worker: name, leaseMs });
      if (!job) break;
      active++;
      Promise.resolve().then(() => handler(job)).then(
        (result) => q.complete(job.id, result ?? null),
        (e) => q.fail(job.id, e, e && typeof e.retryInMs === 'number' ? { retryInMs: e.retryInMs } : {}),
      ).catch((e) => onError?.(e, job)).finally(() => { active--; if (!stopped) setImmediate(tick); });
    }
    if (!stopped) { clearTimeout(timer); timer = setTimeout(tick, pollMs); timer.unref?.(); }
  };
  setImmediate(tick);
  return async function stop() {
    stopped = true; clearTimeout(timer);
    while (active > 0) await new Promise((r) => setTimeout(r, 20));
  };
}

/** In-process queue. Fast and simple; jobs are lost when the process exits. */
export function memoryQueue() {
  const jobs = new Map();
  const byKey = new Map();
  const copy = (j) => (j ? structuredClone(j) : null);
  const must = (id) => { const j = jobs.get(id); if (!j) throw new HermosoError(`No job ${id}.`, { code: 'job_not_found', status: 404 }); return j; };
  const q = {
    kind: 'memory',
    async enqueue({ type, payload = null, runAt = now(), maxAttempts = 3, key = null } = {}) {
      if (!type) throw new HermosoError('enqueue({ type }) is required.', { code: 'bad_request', param: 'type' });
      if (key && byKey.has(key)) return copy(jobs.get(byKey.get(key)));
      const t = now();
      const j = { id: newId(), type, payload, status: 'queued', runAt: Number(runAt), attempts: 0, maxAttempts, key, result: null, error: null, lockedBy: null, leaseUntil: null, createdAt: t, updatedAt: t };
      jobs.set(j.id, j); if (key) byKey.set(key, j.id);
      return copy(j);
    },
    async claim({ types, worker: w = null, leaseMs = 5 * 60_000 } = {}) {
      const t = now();
      const due = [...jobs.values()].filter((j) => (!types || types.includes(j.type))
        && ((j.status === 'queued' && j.runAt <= t) || (j.status === 'running' && j.leaseUntil < t)))
        .sort((a, b) => a.runAt - b.runAt || a.createdAt - b.createdAt)[0];
      if (!due) return null;
      Object.assign(due, { status: 'running', attempts: due.attempts + 1, lockedBy: w, leaseUntil: t + leaseMs, updatedAt: t });
      return copy(due);
    },
    async complete(id, result = null) { const j = must(id); Object.assign(j, { status: 'done', result, lockedBy: null, leaseUntil: null, updatedAt: now() }); return copy(j); },
    async fail(id, error, { retryInMs } = {}) {
      const j = must(id); const t = now();
      if (j.attempts < j.maxAttempts) Object.assign(j, { status: 'queued', runAt: t + (retryInMs ?? backoff(j.attempts)), error: errText(error), lockedBy: null, leaseUntil: null, updatedAt: t });
      else Object.assign(j, { status: 'failed', error: errText(error), lockedBy: null, leaseUntil: null, updatedAt: t });
      return copy(j);
    },
    async cancel(id) { const j = must(id); if (j.status === 'queued') Object.assign(j, { status: 'cancelled', updatedAt: now() }); return copy(j); },
    async get(id) { return copy(jobs.get(id)); },
    async list({ status, type, limit = 100 } = {}) {
      return [...jobs.values()].filter((j) => (!status || j.status === status) && (!type || j.type === type)).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(copy);
    },
    work: (opts) => worker(q, opts),
    async close() {},
  };
  return q;
}

/** Open SQLite with whatever this Node has: node:sqlite (22.5+), else better-sqlite3. */
async function openSqlite(file) {
  try {
    const { DatabaseSync } = await import('node:sqlite');
    return new DatabaseSync(file);
  } catch {  }
  try {
    const require = createRequire(import.meta.url);
    const Database = require('better-sqlite3');
    return new Database(file);
  } catch {
    throw new HermosoError('A durable queue needs SQLite: use Node 22.5+ (node:sqlite) or install better-sqlite3.', { code: 'not_configured' });
  }
}

const COLS = 'id, type, payload, status, run_at, attempts, max_attempts, key, result, error, locked_by, lease_until, created_at, updated_at';
const row = (r) => (r ? {
  id: r.id, type: r.type, payload: JSON.parse(r.payload), status: r.status, runAt: Number(r.run_at), attempts: Number(r.attempts), maxAttempts: Number(r.max_attempts),
  key: r.key ?? null, result: r.result == null ? null : JSON.parse(r.result), error: r.error ?? null, lockedBy: r.locked_by ?? null,
  leaseUntil: r.lease_until == null ? null : Number(r.lease_until), createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
} : null);

/** Durable queue in one SQLite file. Survives restarts; safe for several workers in one process. */
export async function sqliteQueue({ file = path.join(defaultDataDir(), 'jobs.sqlite') } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = await openSqlite(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS hermoso_jobs (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL, run_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3, key TEXT UNIQUE, result TEXT, error TEXT,
      locked_by TEXT, lease_until INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS hermoso_jobs_due ON hermoso_jobs (status, run_at);`);
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const getRow = (id) => row(db.prepare(`SELECT ${COLS} FROM hermoso_jobs WHERE id = ?`).get(id));
  const must = (id) => { const j = getRow(id); if (!j) throw new HermosoError(`No job ${id}.`, { code: 'job_not_found', status: 404 }); return j; };
  const q = {
    kind: 'sqlite',
    async enqueue({ type, payload = null, runAt = now(), maxAttempts = 3, key = null } = {}) {
      if (!type) throw new HermosoError('enqueue({ type }) is required.', { code: 'bad_request', param: 'type' });
      return tx(() => {
        if (key) { const ex = db.prepare(`SELECT ${COLS} FROM hermoso_jobs WHERE key = ?`).get(key); if (ex) return row(ex); }
        const t = now(); const id = newId();
        db.prepare(`INSERT INTO hermoso_jobs (id, type, payload, status, run_at, attempts, max_attempts, key, created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, 0, ?, ?, ?, ?)`)
          .run(id, type, JSON.stringify(payload ?? null), Number(runAt), maxAttempts, key, t, t);
        return getRow(id);
      });
    },
    async claim({ types, worker: w = null, leaseMs = 5 * 60_000 } = {}) {
      return tx(() => {
        const t = now();
        const typeSql = types?.length ? ` AND type IN (${types.map(() => '?').join(',')})` : '';
        const due = db.prepare(`SELECT id FROM hermoso_jobs WHERE ((status = 'queued' AND run_at <= ?) OR (status = 'running' AND lease_until < ?))${typeSql} ORDER BY run_at, created_at LIMIT 1`)
          .get(t, t, ...(types || []));
        if (!due) return null;
        db.prepare(`UPDATE hermoso_jobs SET status = 'running', attempts = attempts + 1, locked_by = ?, lease_until = ?, updated_at = ? WHERE id = ?`).run(w, t + leaseMs, t, due.id);
        return getRow(due.id);
      });
    },
    async complete(id, result = null) {
      must(id);
      db.prepare(`UPDATE hermoso_jobs SET status = 'done', result = ?, locked_by = NULL, lease_until = NULL, updated_at = ? WHERE id = ?`).run(JSON.stringify(result ?? null), now(), id);
      return getRow(id);
    },
    async fail(id, error, { retryInMs } = {}) {
      return tx(() => {
        const j = must(id); const t = now();
        if (j.attempts < j.maxAttempts) db.prepare(`UPDATE hermoso_jobs SET status = 'queued', run_at = ?, error = ?, locked_by = NULL, lease_until = NULL, updated_at = ? WHERE id = ?`).run(t + (retryInMs ?? backoff(j.attempts)), errText(error), t, id);
        else db.prepare(`UPDATE hermoso_jobs SET status = 'failed', error = ?, locked_by = NULL, lease_until = NULL, updated_at = ? WHERE id = ?`).run(errText(error), t, id);
        return getRow(id);
      });
    },
    async cancel(id) { must(id); db.prepare(`UPDATE hermoso_jobs SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'queued'`).run(now(), id); return getRow(id); },
    async get(id) { return getRow(id); },
    async list({ status, type, limit = 100 } = {}) {
      const where = []; const args = [];
      if (status) { where.push('status = ?'); args.push(status); }
      if (type) { where.push('type = ?'); args.push(type); }
      return db.prepare(`SELECT ${COLS} FROM hermoso_jobs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`).all(...args, limit).map(row);
    },
    work: (opts) => worker(q, opts),
    async close() { db.close(); },
  };
  return q;
}

let current = null;
/**
 * The process-wide queue. Default: SQLite in the data directory when SQLite is available, else in-process memory
 * (with a warning, since memory jobs do not survive a restart). Replace it with setQueue(yourQueue).
 */
export async function getQueue() {
  if (current) return current;
  try { current = await sqliteQueue(); } catch (e) {
    if (e?.code !== 'not_configured') throw e;
    console.warn(`hermoso: ${e.message} Falling back to an in-memory queue.`);
    current = memoryQueue();
  }
  return current;
}
export function setQueue(q) {
  for (const f of ['enqueue', 'claim', 'complete', 'fail', 'get']) if (typeof q?.[f] !== 'function') throw new TypeError(`setQueue: queue.${f} must be a function`);
  current = q;
  return q;
}
/** Convenience facade over getQueue(). */
export const queue = {
  enqueue: async (j) => (await getQueue()).enqueue(j),
  claim: async (o) => (await getQueue()).claim(o),
  complete: async (id, r) => (await getQueue()).complete(id, r),
  fail: async (id, e, o) => (await getQueue()).fail(id, e, o),
  cancel: async (id) => (await getQueue()).cancel(id),
  get: async (id) => (await getQueue()).get(id),
  list: async (o) => (await getQueue()).list(o),
  work: async (o) => (await getQueue()).work(o),
};
