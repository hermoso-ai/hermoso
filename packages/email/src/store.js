
const clone = (v) => (v === undefined ? undefined : structuredClone(v));

/** In-memory default store. `initial` seeds it ({ key: value }). */
export function createMemoryStore(initial = {}) {
  const m = new Map(Object.entries(initial || {}).map(([k, v]) => [k, clone(v)]));
  let chain = Promise.resolve();
  return {
    kind: 'memory',
    async get(key) { return clone(m.get(key)); },
    async set(key, value) { m.set(key, clone(value)); },
    async delete(key) { m.delete(key); },
    update(key, fn) {
      const run = chain.then(async () => {
        const cur = clone(m.get(key));
        const next = await fn(cur);
        if (next === null || next === undefined) return cur;
        m.set(key, clone(next));
        return clone(next);
      });
      chain = run.catch(() => {});
      return run;
    },
    /** Every key with this prefix (tests and small hosts). */
    async keys(prefix = '') { return [...m.keys()].filter((k) => k.startsWith(prefix)); },
  };
}

/** Throws early with a clear sentence when something that is not a store is passed. */
export function assertStore(store, who = 'This component') {
  for (const k of ['get', 'set', 'update']) if (typeof store?.[k] !== 'function') throw new TypeError(`${who} needs a store with get, set and update (createMemoryStore() is the default).`);
  return store;
}
