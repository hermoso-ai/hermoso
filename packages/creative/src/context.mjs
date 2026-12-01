
import os from 'node:os';
import path from 'node:path';

const NOOP_HOOKS = Object.freeze({
  billing: {
    reserve: async () => ({ ok: true, holdId: null }),
    settle: async () => {},
    release: async () => {},
  },
  abuse: { check: async () => ({ allow: true }) },
  audit: { record: async () => {} },
});

let corePromise = null;
async function loadCore() {
  if (!corePromise) corePromise = import('@hermoso/core').catch((err) => ({ __missing: err }));
  return corePromise;
}

/**
 * Resolve a partial context into a full one.
 * @param {object} [ctx]
 * @param {object} [ctx.providers]  { image, video, voice, text } — see @hermoso/core contract
 * @param {object} [ctx.hooks]      { billing, abuse, audit }
 * @param {Function} [ctx.fetch]    SSRF-guarded fetch (defaults to core `http.fetchSafe`, then global fetch)
 * @param {object} [ctx.storage]    blobStore { put, get, url } for persisting outputs. Opt-in: without one, every
 *                                  step returns local file:// results and the host decides where they live.
 * @param {string} [ctx.tmpDir]     scratch directory for ffmpeg / Chrome work
 * @param {object} [ctx.log]        { info, warn, error }
 * @param {AbortSignal} [ctx.signal]
 * Any other field (e.g. `transcribe`, `renderHtml`, `chromePath`) is kept as given for the steps that use it.
 */
export async function resolveContext(ctx = {}) {
  if (ctx && ctx.__resolved) return ctx;
  let providers = ctx.providers;
  let hooks = ctx.hooks;
  let fetchImpl = ctx.fetch;
  const storage = ctx.storage || null;
  if (!providers || !hooks || !fetchImpl) {
    const core = await loadCore();
    if (!core.__missing) {
      providers = providers || core.providers;
      hooks = hooks || core.hooks;
      fetchImpl = fetchImpl || core.http?.fetchSafe || core.fetchSafe;
    } else if (!providers) {
      throw new Error('@hermoso/creative: no providers given and @hermoso/core is not installed. ' +
        'Pass { providers } or install @hermoso/core.');
    }
  }
  const h = hooks || {};
  return {
    ...ctx,
    __resolved: true,
    providers,
    hooks: {
      billing: { ...NOOP_HOOKS.billing, ...(h.billing || {}) },
      abuse: { ...NOOP_HOOKS.abuse, ...(h.abuse || {}) },
      audit: { ...NOOP_HOOKS.audit, ...(h.audit || {}) },
    },
    fetch: fetchImpl || globalThis.fetch,
    storage,
    tmpDir: ctx.tmpDir || path.join(os.tmpdir(), 'hermoso-creative'),
    log: ctx.log || { info() {}, warn() {}, error() {} },
    signal: ctx.signal,
    account: ctx.account || null,
  };
}

export { NOOP_HOOKS };
