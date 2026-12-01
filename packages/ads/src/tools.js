import { createAds, PLATFORMS } from './index.js';
import { envCredentialStore, layeredCredentialStore } from './credentials.js';
import { defaultCredentialStore } from './core.js';

const JSON_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array']);
const snake = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, (_, a, b) => `${a}_${b}`).replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();

function paramSchema(p = {}) {
  const s = { type: JSON_TYPES.has(p.type) ? p.type : 'string' };
  if (p.desc || p.description) s.description = p.desc || p.description;
  if (Array.isArray(p.enum)) s.enum = p.enum;
  if (s.type === 'array') s.items = p.items && typeof p.items === 'object' ? p.items : {};
  return s;
}

/** The gate for one operation: activating, any budget change and deletes need a yes; everything else does not. */
export function adsGate(op) {
  return (a = {}) => {
    if (op === 'setStatus') return /^(active|enabled?|on|live|running|resume)$/i.test(String(a.status || '')) ? { kind: 'spend' } : null;
    if (op === 'setBudget') return { kind: 'spend' };
    if (op === 'deleteObject') return { kind: 'delete' };
    if ((op === 'updateCampaign' || op === 'updateAdGroup') && Object.keys(a).some((k) => /budget|bid/i.test(k) && a[k] != null && a[k] !== '')) return { kind: 'spend' };
    if ((op === 'updateCampaign' || op === 'updateAdGroup') && /^(active|enabled?)$/i.test(String(a.status || ''))) return { kind: 'spend' };
    return null;
  };
}

/**
 * getTools(options) → the ads tools. `options` go to createAds (account, credentials, fetch, hooks, platforms). The
 * client is built on first use; listing the tools needs no credentials and makes no network call.
 *
 * Credentials: without `options.credentials`, each platform's environment variables (META_ACCESS_TOKEN, ...; see
 * list_ad_platforms) are read first and @hermoso/core's credential store second, the same order as the standalone
 * ads MCP server, so `list_ad_platforms` and the calls themselves agree on what is connected.
 */
export function getTools(options = {}) {
  const credentials = options.credentials ?? layeredCredentialStore(envCredentialStore(Object.values(PLATFORMS), options.env || process.env), defaultCredentialStore());
  const account = options.account ?? 'default';
  const opts = { ...options, credentials };
  let client;
  const ads = () => (client ||= createAds(opts));
  const catalog = createAds({ ...opts }).describe();
  const tools = [{
    name: 'list_ad_platforms', group: 'ads', core: true,
    description: 'The ad platforms this install can manage, which operations each supports and which credentials each needs (and whether they are set).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async () => {
      const out = [];
      const env = options.env || process.env;
      for (const p of catalog) {
        const missing = [];
        for (const c of p.credentials || []) if (c.required && !(c.env && env[c.env])) missing.push(c.name);
        let stored = null;
        try { stored = await credentials.get(account, PLATFORMS[p.id]?.provider ?? p.id); } catch { stored = null; }
        const lacking = (p.credentials || []).filter((c) => c.required === true && (stored?.[c.name] == null || stored[c.name] === '')).map((c) => c.name);
        out.push({ id: p.id, label: p.label, connected: !!stored && !lacking.length, operations: Object.keys(p.ops || {}), credentials: (p.credentials || []).map((c) => ({ name: c.name, required: !!c.required, env: c.env || null })), envMissing: missing, notes: p.notes || [] });
      }
      return { platforms: out };
    },
    summarize: (r) => r.platforms.map((p) => `${p.id} (${p.label}): ${p.connected ? 'connected' : 'not connected'}, ${p.operations.length} operations${!p.connected && p.envMissing.length ? `; needs ${p.envMissing.join(', ')} (env or the credential store)` : ''}`).join('\n'),
  }];
  for (const p of catalog) {
    for (const [op, d] of Object.entries(p.ops || {})) {
      const params = d.params || {};
      const properties = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, paramSchema(v)]));
      const required = Object.entries(params).filter(([, v]) => v.required).map(([k]) => k);
      const write = !!d.write;
      tools.push({
        name: `${p.id}_${snake(op)}`,
        group: 'ads',
        description: `${p.label}: ${d.summary}`,
        inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}) },
        annotations: { readOnlyHint: !write, destructiveHint: op === 'deleteObject', openWorldHint: true },
        gate: adsGate(op),
        run: (a) => ads().run(p.id, op, a),
      });
    }
  }
  return tools;
}
