
function lockMap() {
  const tails = new Map();
  return async (key, fn) => {
    const prev = tails.get(key) || Promise.resolve();
    let release;
    const next = new Promise((r) => { release = r; });
    const tail = prev.then(() => next);
    tails.set(key, tail);
    await prev;
    try { return await fn(); } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function memoryKv() {
  const m = new Map();
  const lock = lockMap();
  return {
    async get(k) { return clone(m.get(k)); },
    async set(k, v) { m.set(k, clone(v)); },
    async delete(k) { m.delete(k); },
    async list(prefix = '') { return [...m.keys()].filter((k) => k.startsWith(prefix)); },
    async update(k, fn) {
      return lock(k, async () => {
        const next = await fn(clone(m.get(k)));
        if (next === undefined) m.delete(k); else m.set(k, clone(next));
        return clone(next);
      });
    },
  };
}

/** A kv on top of core's blobStore (put/get), storing each key as a JSON blob under `publish-state/`. */
export function blobKv(blob, { prefix = 'publish-state/' } = {}) {
  const lock = lockMap();
  const path = (k) => prefix + [...Buffer.from(String(k), 'utf8')].map((b) => {
    const c = String.fromCharCode(b);
    return /[A-Za-z0-9-]/.test(c) ? c : `_${b.toString(16).padStart(2, '0')}`;
  }).join('');
  const read = async (k) => {
    try {
      const v = await blob.get(path(k));
      if (v == null) return undefined;
      const payload = v.data ?? v.body ?? v;
      const text = typeof payload === 'string' ? payload : Buffer.from(payload).toString('utf8');
      return JSON.parse(text);
    } catch (e) {
      if (e && (e.code === 'ENOENT' || e.status === 404 || e.notFound)) return undefined;
      throw e;
    }
  };
  const write = (k, v) => blob.put(path(k), Buffer.from(JSON.stringify(v)), { contentType: 'application/json' });
  return {
    get: read,
    set: write,
    async delete(k) { if (blob.delete) await blob.delete(path(k)); else await write(k, null); },
    async update(k, fn) {
      return lock(k, async () => {
        const next = await fn(await read(k));
        if (next === undefined) { if (blob.delete) await blob.delete(path(k)); } else await write(k, next);
        return next;
      });
    },
  };
}
