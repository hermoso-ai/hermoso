import { objectFromShape, normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { validateAndWarnToolName } from '@modelcontextprotocol/sdk/shared/toolNameValidation.js';

const EMPTY_OBJECT_JSON_SCHEMA = { type: 'object', properties: {} };

const stats = { shapeBuilt: 0, shapeReused: 0, jsonBuilt: 0, jsonReused: 0, servers: 0, records: 0, sdkRecords: 0 };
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

export function warmListedSchemas(def) {
  const c = canonicalConfig(def);
  if (!c || typeof c !== 'object') return;
  jsonSchemaOf(c.inputSchema, 'input');
  if (c.outputSchema) jsonSchemaOf(c.outputSchema, 'output');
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

const TASK_FORBIDDEN = { taskSupport: 'forbidden' };
class RegisteredTool {
  #mcp; #name;
  constructor(mcp, name, { title, description, inputSchema, outputSchema, annotations, _meta }, handler) {
    this.title = title;
    this.description = description;
    this.inputSchema = inputSchema || undefined;
    this.outputSchema = outputSchema || undefined;
    this.annotations = annotations;
    this.execution = TASK_FORBIDDEN;
    this._meta = _meta;
    this.handler = handler;
    this.enabled = true;
    this.#mcp = mcp; this.#name = name;
  }
  disable() { return this.update({ enabled: false }); }
  enable() { return this.update({ enabled: true }); }
  remove() { return this.update({ name: null }); }
  update(updates) {
    const mcp = this.#mcp, name = this.#name;
    if (typeof updates.name !== 'undefined' && updates.name !== name) {
      if (typeof updates.name === 'string') validateAndWarnToolName(updates.name);
      delete mcp._registeredTools[name];
      if (updates.name) mcp._registeredTools[updates.name] = this;
    }
    if (typeof updates.title !== 'undefined') this.title = updates.title;
    if (typeof updates.description !== 'undefined') this.description = updates.description;
    if (typeof updates.paramsSchema !== 'undefined') this.inputSchema = objectFromShape(updates.paramsSchema);
    if (typeof updates.outputSchema !== 'undefined') this.outputSchema = objectFromShape(updates.outputSchema);
    if (typeof updates.callback !== 'undefined') this.handler = updates.callback;
    if (typeof updates.annotations !== 'undefined') this.annotations = updates.annotations;
    if (typeof updates._meta !== 'undefined') this._meta = updates._meta;
    if (typeof updates.enabled !== 'undefined') this.enabled = updates.enabled;
    mcp.sendToolListChanged();
  }
}
const recordable = (s) => !s || (typeof s === 'object' && isSchema(s));

export function withToolListCache(server) {
  if (!server || server._hermosoListCache) return server;
  const sdkRegister = server.registerTool, sdkSetHandlers = server.setToolRequestHandlers;
  if (typeof sdkRegister !== 'function' || typeof sdkSetHandlers !== 'function' || !server.server || typeof server.server.setRequestHandler !== 'function') return server;
  const ownRecords = !!server._registeredTools && typeof server._registeredTools === 'object' && typeof server.sendToolListChanged === 'function';
  server.registerTool = function registerTool(name, config, cb) {
    const c = canonicalConfig(config);
    if (!ownRecords || !c || typeof c !== 'object' || !recordable(c.inputSchema) || !recordable(c.outputSchema)) { stats.sdkRecords++; return sdkRegister.call(this, name, c, cb); }
    if (this._registeredTools[name]) throw new Error(`Tool ${name} is already registered`);
    validateAndWarnToolName(name);
    const rec = new RegisteredTool(this, name, c, cb);
    this._registeredTools[name] = rec;
    this.setToolRequestHandlers();
    this.sendToolListChanged();
    stats.records++;
    return rec;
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
