import { coreMemoryStore } from './core.js';


/**
 * Core's in-memory store, optionally seeded: memoryCredentialStore({ meta: { accessToken } }) puts each provider
 * under account "default". Handy for scripts and tests.
 */
export function memoryCredentialStore(initial = {}) {
  const store = coreMemoryStore();
  const seeded = Promise.all(Object.entries(initial).map(([provider, value]) => store.set('default', provider, value)));
  return {
    async get(account, provider) { await seeded; return store.get(account, provider); },
    async set(account, provider, value) { await seeded; return store.set(account, provider, value); },
    async delete(account, provider) { await seeded; return store.delete(account, provider); },
  };
}

/**
 * Reads each platform's credentials from environment variables named in the platform's
 * `credentials[].env`. Refreshed tokens are kept in memory for the life of the process.
 */
export function envCredentialStore(platforms, env = process.env) {
  const overlay = new Map();
  const byProvider = new Map(platforms.map((p) => [p.provider, p]));
  return {
    async get(account, provider) {
      if (overlay.has(provider)) return { ...overlay.get(provider) };
      const p = byProvider.get(provider);
      if (!p) return null;
      const out = {};
      for (const f of p.credentials ?? []) {
        const v = f.env ? env[f.env] : undefined;
        if (v != null && v !== '') out[f.name] = v;
      }
      return Object.keys(out).length ? out : null;
    },
    async set(account, provider, value) { overlay.set(provider, { ...value }); },
    async delete(account, provider) { overlay.delete(provider); },
  };
}

/** First store that has the provider wins; writes go to the first store. */
export function layeredCredentialStore(...stores) {
  const list = stores.filter(Boolean);
  return {
    async get(account, provider) {
      for (const s of list) { const v = await s.get(account, provider); if (v) return v; }
      return null;
    },
    async set(account, provider, value) { return list[0]?.set(account, provider, value); },
    async delete(account, provider) { return list[0]?.delete(account, provider); },
  };
}
