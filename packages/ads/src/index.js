import { AdsError, isAdsError } from './errors.js';
import { RequestContext } from './http.js';
import { OPS, COMMON_PARAMS } from './ops.js';
import { requireArgs } from './safety.js';
import { coreHooks, defaultCredentialStore, publicFetch } from './core.js';
import { PLATFORMS } from './platforms/index.js';

export { AdsError, isAdsError } from './errors.js';
export { OPS, COMMON_PARAMS, LEVELS } from './ops.js';
export { memoryCredentialStore, envCredentialStore, layeredCredentialStore } from './credentials.js';
export { STATUS, normalizeStatus, checkLength } from './safety.js';
export { toMinor, toMicros, fromMinor, fromMicros } from './money.js';
export { PLATFORMS };
export { defaultCredentialStore as coreCredentialStore } from './core.js';

const NOOP_HOOKS = {
  abuse: { check: async () => ({ allow: true }) },
  audit: { record: async () => {} },
};

/**
 * createAds({ account, credentials, fetch, publicFetch, hooks, platforms })
 *
 *   const ads = createAds();                       // core's credential store, account "default"
 *   await ads.meta.listCampaigns({ accountId: 'act_123' });
 *   await ads.run('google_ads', 'report', { accountId: '1234567890', level: 'campaign' });
 *
 * - account: which of your users/workspaces the credentials belong to (credential-store key).
 * - credentials: a credentialStore (get/set/delete). Defaults to @hermoso/core's.
 * - fetch: used for vendor API calls (tests inject a mock).
 * - publicFetch: SSRF-guarded fetch for user-supplied URLs (defaults to core's fetchSafe).
 * - hooks: { abuse, audit } overrides; defaults to core's hooks, read at call time so a host's
 *   setHooks() applies even after this client was created.
 */
export function createAds(opts = {}) {
  const account = opts.account ?? 'default';
  const store = opts.credentials ?? defaultCredentialStore();
  const enabled = (opts.platforms ?? Object.keys(PLATFORMS)).map((id) => {
    const p = PLATFORMS[id];
    if (!p) throw new Error(`Unknown ads platform "${id}". Known: ${Object.keys(PLATFORMS).join(', ')}`);
    return p;
  });
  const byId = new Map(enabled.map((p) => [p.id, p]));

  const hooks = () => {
    const h = opts.hooks ?? coreHooks() ?? {};
    return { abuse: h.abuse ?? NOOP_HOOKS.abuse, audit: h.audit ?? NOOP_HOOKS.audit };
  };

  async function run(platformId, op, args = {}) {
    const p = byId.get(platformId);
    if (!p) throw new AdsError('validation', `Unknown platform "${platformId}". Known: ${[...byId.keys()].join(', ')}`, { field: 'platform' });
    const def = p.ops[op];
    if (!OPS[op]) throw new AdsError('validation', `Unknown operation "${op}". Known: ${Object.keys(OPS).join(', ')}`, { field: 'op' });
    if (!def) throw new AdsError('unsupported', `${p.label} does not support ${op}.`, { platform: p.id, op });

    const required = Object.entries(def.params ?? {}).filter(([, d]) => d.required).map(([n]) => n);
    try {
      requireArgs(args, required, `${p.label} ${op}`);
      const write = OPS[op].write;
      const h = hooks();
      if (write) {
        const verdict = await h.abuse.check({ event: `ads.${op}`, account, meta: { platform: p.id, level: args.level } });
        if (verdict && verdict.allow === false) {
          throw new AdsError('refused', verdict.reason ?? 'This action was refused by the host policy.', { platform: p.id, op });
        }
      }
      const ctx = new RequestContext({
        platform: p, op, account, store,
        fetch: opts.fetch, publicFetch: opts.publicFetch ?? publicFetch() ?? opts.fetch, hooks: h,
      });
      const result = await def.run(ctx, args);
      if (write) await h.audit.record({ event: `ads.${op}`, account, platform: p.id, level: args.level, id: args.id ?? result?.id });
      return result;
    } catch (e) {
      if (isAdsError(e)) { e.platform ??= p.id; e.op ??= op; throw e; }
      throw new AdsError('vendor', `${p.label} ${op} failed: ${e?.message ?? e}`, { platform: p.id, op });
    }
  }

  function describe(platformId) {
    const list = platformId ? [byId.get(platformId)].filter(Boolean) : enabled;
    return list.map((p) => ({
      id: p.id,
      label: p.label,
      money: p.money,
      credentials: (p.credentials ?? []).map(({ name, required, env, desc }) => ({ name, required: !!required, env, desc })),
      notes: p.notes ?? [],
      ops: Object.fromEntries(Object.entries(p.ops).map(([name, d]) => [name, {
        summary: d.summary ?? OPS[name].summary,
        write: OPS[name].write,
        params: Object.fromEntries(Object.entries(d.params ?? {}).map(([k, v]) => [k, { ...(COMMON_PARAMS[k] ?? {}), ...v }])),
      }])),
    }));
  }

  const client = { account, run, describe, platforms: enabled.map((p) => ({ id: p.id, label: p.label })) };
  for (const p of enabled) {
    client[p.id] = Object.fromEntries(Object.keys(p.ops).map((op) => [op, (args) => run(p.id, op, args)]));
  }
  return client;
}
export { getTools, adsGate } from './tools.js';
