
/** Trimmed string of anything (null/undefined → ''). */
export const s = (v) => String(v ?? '').trim();
/** Finite number or 0. */
export const n = (v) => (Number.isFinite(+v) ? +v : 0);
/** Finite number or null. */
export const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);

let counter = 0;
/** A short unique id with a prefix: `cc_lx4k…`. Uses crypto.randomUUID when available. */
export function rid(prefix = 'id') {
  const rnd = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8) : Math.random().toString(16).slice(2, 10);
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rnd}`;
}

/** A failure value the pure rules return instead of throwing: `{ ok:false, error, code? }`. */
export const fail = (error, code) => ({ ok: false, error, ...(code ? { code } : {}) });

/** An Error carrying a machine code and an HTTP-ish status, thrown by the stateful managers. */
export class CreatorsError extends Error {
  constructor(message, { code = null, status = 400, ...extra } = {}) {
    super(message);
    this.name = 'CreatorsError';
    this.code = code;
    this.status = status;
    Object.assign(this, extra);
  }
}

/** Compact number: 1.2K, 3.4M. */
export const fmt = (v) => { v = n(v); return v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K` : String(v); };
/** A rate as a percentage, or a dash when unknown. */
export const pct = (r) => (r == null ? '—' : `${(100 * r).toFixed(1)}%`);

/**
 * A minimal in-memory key/value store. Every stateful piece of this package takes a store with this shape, so a host
 * can swap in a database: `get(key) → value|undefined`, `set(key, value)`, `delete(key)`, `keys(prefix?) → string[]`.
 * All methods may be sync or async; callers always await them.
 */
export function memoryStore(seed = {}) {
  const m = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : undefined; },
    async set(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { return m.delete(k); },
    async keys(prefix = '') { return [...m.keys()].filter((k) => k.startsWith(prefix)); },
  };
}

/** Run `fn` with keys serialised per key, so concurrent read-modify-write cycles on one row cannot interleave. */
export function keyedMutex() {
  const tails = new Map();
  return async function withLock(key, fn) {
    const prev = tails.get(key) || Promise.resolve();
    let release;
    const mine = new Promise((r) => { release = r; });
    const tail = prev.then(() => mine);
    tails.set(key, tail);
    await prev;
    try { return await fn(); } finally { release(); if (tails.get(key) === tail) tails.delete(key); }
  };
}
