
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { hooks, keepLocalFiles } from '@hermoso/core';
import { classifyCall, createToolIndex, missingArgs } from '@hermoso/agent';

export const INSTRUCTIONS = `Hermoso is an open-source AI marketing toolkit, driven over MCP.
Independent areas, use any on its own: RESEARCH ads and competitors (find_competitors, search_ad_library, pull_competitor_ads, competitor_teardown); CREATE ad creative; PUBLISH and SCHEDULE to the user's own connected accounts; run PAID ADS; and keep a BRAND profile and MEMORY (get_brand, draft_brand, remember).
A tool missing from the list is not a missing feature: find_tools({query}) finds it and call_tool({name, args}) runs it.
Publishing, sending, spending money on an ad account and deleting need the user's yes: the server answers the first call with what would happen; show the user, get a clear yes, then repeat the call with confirm: true. New campaigns and ads are created paused.
Report results exactly as tools return them, including URLs.`;

const MAX_TEXT = 200_000;
const asText = (v) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s && s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}… [cut: ${s.length - MAX_TEXT} more characters; narrow the request]` : s ?? '';
};

/** The schema an MCP client sees: gate-capable tools get a `confirm` flag. */
export function listedSchema(tool) {
  const s = tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} };
  if (tool.annotations?.readOnlyHint || s.properties?.confirm) return s;
  return { ...s, type: 'object', properties: { ...(s.properties || {}), confirm: { type: 'boolean', description: 'Set true only after the user has approved this exact action (publishing, spending or deleting).' } } };
}

function mcpAnnotations(t) {
  const a = t.annotations || {};
  const out = {};
  for (const k of ['title', 'readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) if (k in a) out[k] = a[k];
  return out;
}

const typeOk = (want, v) => [].concat(want).some((t) => (t === 'integer' ? Number.isInteger(v) : t === 'number' ? typeof v === 'number' && Number.isFinite(v)
  : t === 'array' ? Array.isArray(v) : t === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v) : t === 'null' ? v === null : typeof v === t));

/** What is wrong with a call's top-level arguments against the tool's schema: missing required ones, wrong types, values outside an enum. */
export function argumentProblems(tool, args) {
  const s = tool?.inputSchema || {};
  const out = missingArgs(tool, args).map((k) => `${k} is required`);
  for (const [k, v] of Object.entries(args || {})) {
    const p = s.properties?.[k];
    if (!p || v == null) continue;
    if (p.type && !typeOk(p.type, v)) out.push(`${k} must be ${[].concat(p.type).join(' or ')}`);
    else if (Array.isArray(p.enum) && !p.enum.includes(v)) out.push(`${k} must be one of ${p.enum.join(', ')}`);
  }
  return out;
}

/**
 * createMcpServer({ tools, scope?, coreTools?, name?, version?, instructions?, context?, files? })
 *   tools    normalized tools (see @hermoso/agent normalizeTool)
 *   context  () => ctx passed to tool.run (brand, memory …)
 *   files    a file store (@hermoso/core fileStore): local files a tool answers are kept there and answered as its URLs
 */
export function createMcpServer({ tools, scope = 'all', coreTools = [], name = 'hermoso', version = '0.0.0', instructions = INSTRUCTIONS, context = async () => ({}), ip = null, files = null } = {}) {
  const registry = new Map(tools.map((t) => [t.name, t]));
  const index = createToolIndex(tools);
  const core = new Set([...tools.filter((t) => t.core).map((t) => t.name), ...coreTools]);

  const meta = [
    {
      name: 'find_tools',
      description: 'Find a tool by what you need to do ("schedule a post", "pause a campaign"). Returns names, descriptions and input schemas; run one with call_tool or call it directly by name.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer' } }, required: ['query'] },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'call_tool',
      description: 'Run any tool by name, including tools not in the current list.',
      inputSchema: { type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } }, required: ['name'] },
      annotations: { readOnlyHint: false },
    },
  ];

  const listed = () => {
    const shown = scope === 'lean' ? tools.filter((t) => core.has(t.name)) : tools;
    return [
      ...shown.map((t) => ({ name: t.name, description: t.description, inputSchema: listedSchema(t), annotations: mcpAnnotations(t) })),
      ...(scope === 'lean' || tools.length > 60 ? meta : []),
    ];
  };

  async function callTool(toolName, rawArgs = {}) {
    const tool = registry.get(toolName);
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown tool "${toolName}". Use find_tools to search.` }] };
    const { confirm, ...args } = rawArgs || {};
    const problems = argumentProblems(tool, args);
    if (problems.length) return { isError: true, content: [{ type: 'text', text: `${toolName} was not run: ${problems.join('; ')}.` }] };
    const verdict = await hooks.abuse.check({ event: 'mcp.call', account: null, ip, meta: { tool: toolName } });
    if (verdict && verdict.allow === false) return { isError: true, content: [{ type: 'text', text: verdict.reason || 'This request was refused.' }] };
    const effect = classifyCall(tool, args);
    if (effect.gated && confirm !== true) {
      return { isError: true, content: [{ type: 'text', text: `Not done yet. ${effect.summary} Show the user exactly what will happen, get their yes, then call ${toolName} again with the same arguments and confirm: true.` }] };
    }
    const runArgs = effect.gated && tool.inputSchema?.properties?.confirm ? { ...args, confirm: true } : args;
    try {
      const raw = await tool.run(runArgs, { ...(await context()), via: 'mcp' });
      const out = files ? await keepLocalFiles(raw, files) : raw;
      await hooks.audit.record({ type: 'mcp.tool', tool: toolName, kind: effect.kind, ok: true });
      return { content: [{ type: 'text', text: asText(out) }] };
    } catch (e) {
      await hooks.audit.record({ type: 'mcp.tool', tool: toolName, kind: effect.kind, ok: false, error: e.message });
      return { isError: true, content: [{ type: 'text', text: e.message || String(e) }] };
    }
  }

  const server = new Server({ name, version }, { capabilities: { tools: { listChanged: false } }, instructions });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listed() }));
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name: n, arguments: a = {} } = req.params;
    if (n === 'find_tools') {
      const names = index.search(a.query, { limit: Math.min(15, Math.max(1, a.limit || 8)) });
      const found = names.map((x) => registry.get(x)).map((t) => ({ name: t.name, description: t.description, inputSchema: listedSchema(t) }));
      return { content: [{ type: 'text', text: found.length ? JSON.stringify(found) : 'No tool matches. Try other words.' }] };
    }
    if (n === 'call_tool') return callTool(a.name, a.args || {});
    return callTool(n, a);
  });
  return { server, callTool, listed };
}
