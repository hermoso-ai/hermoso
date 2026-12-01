
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function memoryStore(seed = {}) {
  const m = new Map(Object.entries(seed).map(([k, v]) => [k, clone(v)]));
  return {
    async get(key) { return clone(m.get(key)); },
    async set(key, value) { m.set(key, clone(value)); },
    async delete(key) { m.delete(key); },
    keys() { return [...m.keys()]; },
  };
}

/** Assert the shape early, so a wrong object fails at construction rather than at the first write. */
export function assertStore(store) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') throw new TypeError('store must have async get(key) and set(key, value)');
  return store;
}

/**
 * Read, change, write one key with a per-key queue, so two concurrent writers in one process never lose each other's
 * change. `fn(current) → { value, result }`; `value === undefined` means "no change".
 */
export function keyedUpdater(store) {
  const queues = new Map();
  return function update(key, fn) {
    const prev = queues.get(key) || Promise.resolve();
    const run = prev.catch(() => {}).then(async () => {
      const cur = await store.get(key);
      const { value, result } = await fn(cur);
      if (value !== undefined) await store.set(key, value);
      return result;
    });
    queues.set(key, run);
    run.finally(() => { if (queues.get(key) === run) queues.delete(key); }).catch(() => {});
    return run;
  };
}
