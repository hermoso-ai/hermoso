import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerTools, MCP_INSTRUCTIONS, TOOL_GROUP_NAMES, TOOL_GROUPS, canonToolGroups, toolPriceOf } from './tools.mjs';
import { FLAGGED_OFF_TOOLS } from './roster-scope.mjs';
import { connectedProviders } from './client.mjs';

export { TOOL_GROUP_NAMES, TOOL_GROUPS };

const ALL_GROUPS = [...TOOL_GROUP_NAMES];

export const isFlaggedOff = (name) => FLAGGED_OFF_TOOLS.has(String(name || ''));
export async function litFlags(name) {
  if (!isFlaggedOff(name)) return null;
  const c = await connectedProviders();
  return c && c.readOk && c.flagsOn instanceof Set ? { connected: new Set(), readOk: false, flagsOn: c.flagsOn } : null;
}
export async function openRegistry({ connectors = null } = {}) {
  const server = new McpServer({ name: 'hermoso-cli', version: '1.0.0' }, { instructions: MCP_INSTRUCTIONS });
  registerTools(server, connectors ? { only: ALL_GROUPS, connectors } : { only: ALL_GROUPS });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'hermoso-cli', version: '1.0.0' }, { capabilities: {} });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    async close() { try { await client.close(); } catch {} try { await server.close(); } catch {} },
  };
}

export async function listTools(client) {
  const out = [];
  let cursor;
  do {
    const page = await client.listTools(cursor ? { cursor } : {});
    out.push(...(page.tools || []));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

function rosterFor(only) {
  const handles = new Map();
  const mk = (name) => {
    const h = { enabled: true, enable() { h.enabled = true; return h; }, disable() { h.enabled = false; return h; } };
    if (name != null) handles.set(name, h);
    return h;
  };
  registerTools({ registerTool: (n, def) => { const h = mk(n); h.def = def; return h; }, registerResource: () => mk(null) },
    only ? { only } : {});
  return handles;
}

export const groupLabel = (g) => (g === undefined || g === null ? '?' : g);
export const offlinePrice = (name, group) => (group && group !== '?' ? toolPriceOf(name, group, null) : null);

export function inventory() {
  const full = rosterFor(ALL_GROUPS);
  const recorded = canonToolGroups();
  const groupOf = Object.create(null);
  if (recorded) Object.assign(groupOf, recorded);
  else for (const g of ALL_GROUPS) {
    for (const [name, h] of rosterFor([g])) {
      if (h.enabled && groupOf[name] === undefined) groupOf[name] = g;
    }
  }
  return [...full.entries()].map(([name, h]) => ({
    name,
    group: groupLabel(groupOf[name]),
    title: h.def?.title || '',
    description: String(h.def?.description || ''),
  }));
}

export function coerceArg(schema, key, raw) {
  const prop = schema?.properties?.[key];
  if (!prop) return { unknown: true };
  const type = Array.isArray(prop.type) ? prop.type.find((t) => t !== 'null') : prop.type;
  if (raw === true) {
    if (type === 'boolean') return { ok: true, value: true };
    return { message: `--${key} needs a value` };
  }
  const s = String(raw);
  if (type === 'boolean') {
    if (/^(true|yes|1|on)$/i.test(s)) return { ok: true, value: true };
    if (/^(false|no|0|off)$/i.test(s)) return { ok: true, value: false };
    return { message: `--${key} expects true or false, got "${s}"` };
  }
  if (type === 'number' || type === 'integer') {
    const n = Number(s);
    if (!Number.isFinite(n)) return { message: `--${key} expects a number, got "${s}"` };
    return { ok: true, value: n };
  }
  if (type === 'array') {
    if (s.trim().startsWith('[')) { try { return { ok: true, value: JSON.parse(s) }; } catch {   } }
    const items = Array.isArray(prop.items) ? prop.items[0] : prop.items;
    const itemType = items?.type;
    const parts = s.split(',').map((v) => v.trim()).filter(Boolean);
    if (itemType === 'number' || itemType === 'integer') {
      const nums = parts.map(Number);
      if (nums.some((n) => !Number.isFinite(n))) return { message: `--${key} expects a list of numbers, got "${s}"` };
      return { ok: true, value: nums };
    }
    if (itemType === 'object') return { message: `--${key} takes objects. Pass it inside --json '{"${key}":[…]}'` };
    return { ok: true, value: parts };
  }
  if (type === 'object') {
    try { return { ok: true, value: JSON.parse(s) }; }
    catch { return { message: `--${key} takes an object. Pass it inside --json '{"${key}":{…}}'` }; }
  }
  return { ok: true, value: s };
}

export function schemaFields(schema) {
  const req = new Set(schema?.required || []);
  return Object.entries(schema?.properties || {}).map(([name, p]) => ({
    name,
    required: req.has(name),
    type: Array.isArray(p.type) ? p.type.join('|') : (p.type || (p.anyOf ? 'any' : '')),
    enum: p.enum || null,
    description: String(p.description || ''),
  }));
}
