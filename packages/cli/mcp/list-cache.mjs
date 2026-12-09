import { objectFromShape, normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const EMPTY_OBJECT_JSON_SCHEMA = { type: 'object', properties: {} };

const stats = { shapeBuilt: 0, shapeReused: 0, jsonBuilt: 0, jsonReused: 0, servers: 0 };
export function toolListCacheStats() { return { ...stats }; }

const zodTypeLike = (v) => v !== null && typeof v === 'object' && typeof v.parse === 'function' && typeof v.safeParse === 'function';
const isSchema = (o) => '_def' in o || '_zod' in o || zodTypeLike(o);
const isRawShape = (o) => typeof o === 'object' && o !== null && !isSchema(o) && (Object.keys(o).length === 0 || Object.values(o).some(zodTypeLike));

const _shapeObject = new WeakMap();
function canonicalSchema(s) {
  if (!isRawShape(s)) return s;
  const hit = _shapeObject.get(s);
  if (hit) { stats.shapeReused++; return hit; }
  const obj = objectFromShape(s);
  _shapeObject.set(s, obj); stats.shapeBuilt++;
  return obj;
}

const _config = new WeakMap();
function canonicalConfig(config) {
  if (!config || typeof config !== 'object') return config;
  const hit = _config.get(config);
  if (hit !== undefined) return hit;
  const out = (isRawShape(config.inputSchema) || isRawShape(config.outputSchema))
    ? { ...config, inputSchema: canonicalSchema(config.inputSchema), outputSchema: canonicalSchema(config.outputSchema) }
    : config;
  _config.set(config, out);
  return out;
}

const _json = { input: new WeakMap(), output: new WeakMap() };
const NO_OBJECT = Symbol('no object schema');
function jsonSchemaOf(schema, io) {
  if (!schema || typeof schema !== 'object') return NO_OBJECT;
  const memo = _json[io];
  const hit = memo.get(schema);
  if (hit !== undefined) { stats.jsonReused++; return hit; }
  const obj = normalizeObjectSchema(schema);
  const out = obj ? toJsonSchemaCompat(obj, { strictUnions: true, pipeStrategy: io }) : NO_OBJECT;
  memo.set(schema, out); stats.jsonBuilt++;
  return out;
}

function listTools(mcp) {
  return {
    tools: Object.entries(mcp._registeredTools)
      .filter(([, tool]) => tool.enabled)
      .map(([name, tool]) => {
        const input = jsonSchemaOf(tool.inputSchema, 'input');
        const toolDefinition = {
          name,
          title: tool.title,
          description: tool.description,
          inputSchema: input === NO_OBJECT ? EMPTY_OBJECT_JSON_SCHEMA : input,
          annotations: tool.annotations,
          execution: tool.execution,
          _meta: tool._meta,
        };
        if (tool.outputSchema) {
          const output = jsonSchemaOf(tool.outputSchema, 'output');
          if (output !== NO_OBJECT) toolDefinition.outputSchema = output;
        }
        return toolDefinition;
      }),
  };
}

export function withToolListCache(server) {
  if (!server || server._hermosoListCache) return server;
  const sdkRegister = server.registerTool, sdkSetHandlers = server.setToolRequestHandlers;
  if (typeof sdkRegister !== 'function' || typeof sdkSetHandlers !== 'function' || !server.server || typeof server.server.setRequestHandler !== 'function') return server;
  server.registerTool = function registerTool(name, config, cb) {
    return sdkRegister.call(this, name, canonicalConfig(config), cb);
  };
  server.setToolRequestHandlers = function setToolRequestHandlers() {
    const first = !this._toolHandlersInitialized;
    sdkSetHandlers.call(this);
    if (first && this._toolHandlersInitialized) this.server.setRequestHandler(ListToolsRequestSchema, () => listTools(this));
  };
  server._hermosoListCache = true;
  stats.servers++;
  return server;
}
