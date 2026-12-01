import { hooks } from '@hermoso/core';

/**
 * Throw an error a caller can show as-is. `status` follows HTTP meaning (400 = the request was
 * wrong, 403 = a permission, 404 = not found, 409 = a conflict, 5xx = the platform).
 * @param {string} message
 * @param {number} [status]
 * @param {object} [extra]
 * @returns {never}
 */
export function fail(message, status = 400, extra = {}) {
  throw Object.assign(new Error(message), { status, userInput: status < 500, authored: true, ...extra });
}

/** True for an error this package wrote itself (its message is already the answer). */
export const isAuthored = (e) => !!(e && (e.authored || e._authored));

/**
 * Record a write through the host's audit hook. Never throws: an audit failure must not turn a
 * write that happened into one that reports failure.
 * @param {string} op e.g. 'shopify.discount.create'
 * @param {object} [meta]
 */
export async function auditWrite(op, meta = {}) {
  try { await hooks?.audit?.record?.({ event: 'commerce.write', op, at: new Date().toISOString(), ...meta }); } catch {  }
}

/**
 * Run the caller's `beforeWrite` (a last chance to stop a write, e.g. a cancellation flag) and
 * record the attempt through the audit hook. Every write path in this package calls this
 * immediately before the request that changes something.
 */
export async function writeGate(beforeWrite, op, meta = {}) {
  if (typeof beforeWrite === 'function') await beforeWrite(op, meta);
  await auditWrite(op, meta);
}

/**
 * Ask the host's abuse hook whether an outbound message may go. Returns `{ allow, reason }`.
 * Open builds answer `{ allow: true }`.
 */
export async function abuseCheck(event, meta = {}, { account = null, ip = null } = {}) {
  const fn = hooks?.abuse?.check;
  if (typeof fn !== 'function') return { allow: true };
  const r = await fn({ event, account, ip, meta });
  return r && r.allow === false ? { allow: false, reason: r.reason || 'refused by the abuse check' } : { allow: true };
}

/** The fetch to use: the one passed in, else the global. */
export function fetchOf(f) {
  const fn = f || globalThis.fetch;
  if (typeof fn !== 'function') throw new Error('No fetch implementation: pass { fetch } or run on Node 22.5+.');
  return fn;
}

export const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A tiny async key/value store. Anything with the same `get(key)` / `set(key, value)` /
 * `update(key, fn)` shape (a database row, Redis, a file) can replace it.
 * `update` runs `fn(current)` and stores what it returns (or leaves the value when it returns
 * undefined), serialised per key so two concurrent updates cannot lose each other.
 */
export function memoryStore(seed = {}) {
  const m = new Map(Object.entries(seed));
  const locks = new Map();
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    async get(key) { return clone(m.get(key)); },
    async set(key, value) { m.set(key, clone(value)); return value; },
    async delete(key) { m.delete(key); },
    async keys(prefix = '') { return [...m.keys()].filter((k) => k.startsWith(prefix)); },
    async update(key, fn) {
      const prev = locks.get(key) || Promise.resolve();
      let out;
      const run = prev.then(async () => {
        const cur = clone(m.get(key));
        const next = await fn(cur);
        if (next !== undefined) m.set(key, clone(next));
        out = next === undefined ? cur : next;
      });
      locks.set(key, run.catch(() => {}));
      await run;
      return out;
    },
  };
}
