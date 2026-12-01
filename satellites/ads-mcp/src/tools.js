import { OPS, COMMON_PARAMS, isAdsError } from '@hermoso/ads';


const snake = (s) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

export const toolName = (op) => (op === 'deleteObject' ? 'ads_delete' : `ads_${snake(op)}`);

/**
 * Build tool specs from an ads client. Each spec is SDK-agnostic:
 * { name, title, description, op, platforms[], params: {name: {type, desc, enum}}, annotations, handler(args) }
 */
export function buildTools(ads) {
  const described = ads.describe();
  const tools = [];

  tools.push({
    name: 'ads_platforms',
    title: 'List ad platforms',
    description: 'List the ad platforms this server can manage, whether each has credentials, and which operations each supports. Call this first.',
    params: {},
    annotations: { readOnlyHint: true },
    handler: async () => {
      const out = [];
      for (const p of described) {
        out.push({ id: p.id, label: p.label, ops: Object.keys(p.ops), credentials: p.credentials.map((c) => c.env ?? c.name) });
      }
      return { platforms: out, note: 'Money is always a plain amount in the account currency. Creates are always paused; activating, raising a budget and deleting need confirm: true.' };
    },
  });

  tools.push({
    name: 'ads_describe',
    title: 'Describe a platform',
    description: 'Show one platform\'s operations, their parameters (including platform-specific ones like objective enums), credential fields and vendor notes.',
    params: { platform: { type: 'string', enum: described.map((p) => p.id), required: true, desc: 'Platform id.' } },
    annotations: { readOnlyHint: true },
    handler: async ({ platform }) => ads.describe(platform)[0] ?? { error: `Unknown platform ${platform}` },
  });

  for (const [op, meta] of Object.entries(OPS)) {
    const supporting = described.filter((p) => p.ops[op]);
    if (!supporting.length) continue;
    const params = {};
    for (const p of supporting) {
      for (const [name, d] of Object.entries(p.ops[op].params ?? {})) {
        const prev = params[name];
        params[name] = prev
          ? { ...prev, platforms: [...prev.platforms, p.id] }
          : { type: d.type ?? COMMON_PARAMS[name]?.type ?? 'any', enum: undefined, desc: d.desc ?? COMMON_PARAMS[name]?.desc ?? '', platforms: [p.id] };
      }
    }
    for (const d of Object.values(params)) {
      if (d.platforms.length < supporting.length) d.desc = `${d.desc} [${d.platforms.join(', ')}]`.trim();
      delete d.platforms;
    }
    params.platform = { type: 'string', enum: supporting.map((p) => p.id), required: true, desc: 'Which ad platform.' };
    params.params = { type: 'object', desc: 'Any other platform-specific parameters (see ads_describe).' };

    const destructive = op === 'deleteObject' || op === 'setStatus' || op === 'setBudget';
    tools.push({
      name: toolName(op),
      title: op,
      op,
      description: `${meta.summary} Platforms: ${supporting.map((p) => p.id).join(', ')}.` +
        (meta.write ? ' Ask the account owner before anything that spends or deletes.' : ''),
      params,
      annotations: meta.write
        ? { readOnlyHint: false, destructiveHint: destructive, idempotentHint: false, openWorldHint: true }
        : { readOnlyHint: true, openWorldHint: true },
      handler: async (args) => {
        const { platform, params: extra, ...rest } = args ?? {};
        return ads.run(platform, op, { ...(extra ?? {}), ...rest });
      },
    });
  }
  return tools;
}

/** Run a tool handler and turn the result (or an AdsError) into MCP content. */
export async function callTool(tool, args) {
  try {
    const result = await tool.handler(args ?? {});
    return { content: [{ type: 'text', text: JSON.stringify(result ?? { ok: true }, null, 2) }] };
  } catch (e) {
    const body = isAdsError(e) ? e.toJSON() : { error: String(e?.message ?? e), kind: 'vendor' };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] };
  }
}
