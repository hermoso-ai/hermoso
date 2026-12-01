
const DEFAULTS = Object.freeze({
  billing: Object.freeze({
    /** @returns {Promise<{ok: boolean, holdId: string|null, reason?: string}>} */
    async reserve(_req) { return { ok: true, holdId: null }; },
    /** @returns {Promise<void>} */
    async settle(_holdId, _actual) {},
    /** @returns {Promise<void>} */
    async release(_holdId) {},
  }),
  abuse: Object.freeze({
    /** @returns {Promise<{allow: boolean, reason?: string}>} */
    async check(_req) { return { allow: true }; },
  }),
  audit: Object.freeze({
    /** @returns {Promise<void>} */
    async record(_event) {},
  }),
});

const current = { billing: { ...DEFAULTS.billing }, abuse: { ...DEFAULTS.abuse }, audit: { ...DEFAULTS.audit } };

/**
 * The live hooks object. Its methods always delegate to the current implementation, so a module that grabbed
 * `hooks` at import time still sees implementations injected later.
 */
/** Units as an object of non-negative counts. A number n becomes { calls: n }; anything else becomes {}. */
export function normalizeUnits(units) {
  if (typeof units === 'number') return Number.isFinite(units) && units >= 0 ? { calls: units } : {};
  if (!units || typeof units !== 'object' || Array.isArray(units)) return {};
  const out = {};
  for (const [k, v] of Object.entries(units)) { const n = Number(v); if (Number.isFinite(n) && n >= 0) out[k] = n; }
  return out;
}

export const hooks = Object.freeze({
  billing: Object.freeze({
    reserve: (req) => current.billing.reserve({ ...(req ?? {}), units: normalizeUnits(req?.units) }),
    settle: (holdId, actual) => current.billing.settle(holdId ?? null, typeof actual === 'number'
      ? { units: normalizeUnits(actual) }
      : { ...(actual ?? {}), units: normalizeUnits(actual?.units) }),
    release: (holdId) => current.billing.release(holdId ?? null),
  }),
  abuse: Object.freeze({ check: (req) => current.abuse.check(req ?? {}) }),
  audit: Object.freeze({ record: (event) => current.audit.record(event ?? {}) }),
});

/**
 * Inject implementations. Partial: only the functions you pass are replaced, the rest keep their current value.
 *   setHooks({ billing: { reserve, settle, release }, abuse: { check }, audit: { record } })
 */
export function setHooks(partial = {}) {
  for (const group of ['billing', 'abuse', 'audit']) {
    const g = partial[group];
    if (!g) continue;
    for (const [name, fn] of Object.entries(g)) {
      if (!(name in DEFAULTS[group])) throw new TypeError(`setHooks: unknown hook ${group}.${name}`);
      if (typeof fn !== 'function') throw new TypeError(`setHooks: ${group}.${name} must be a function`);
      current[group][name] = fn;
    }
  }
  return hooks;
}

/** Back to the no-op defaults (tests, or a host shutting its integrations down). */
export function resetHooks() {
  for (const group of ['billing', 'abuse', 'audit']) current[group] = { ...DEFAULTS[group] };
  return hooks;
}
