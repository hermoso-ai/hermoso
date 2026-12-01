
const NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

export function normalizeTool(t, { group } = {}) {
  if (!t || typeof t !== 'object') throw new TypeError('A tool must be an object.');
  const name = String(t.name || '');
  if (!NAME_RE.test(name)) throw new TypeError(`Tool name "${name}" must be letters, digits, _ or -, starting with a letter.`);
  const run = t.run || t.handler || t.execute || t.call;
  if (typeof run !== 'function') throw new TypeError(`Tool "${name}" has no run function.`);
  const schema = t.inputSchema || t.input_schema || t.parameters || t.schema || t.input || { type: 'object', properties: {} };
  return {
    name,
    description: String(t.description || t.title || name),
    inputSchema: schema.type ? schema : { type: 'object', ...schema },
    annotations: { ...(t.annotations || {}) },
    group: t.group || group || 'other',
    core: !!t.core,
    run: (args, ctx) => run.call(t, args, ctx),
    summarize: typeof t.summarize === 'function' ? t.summarize : null,
    gate: typeof t.gate === 'function' ? t.gate : null,
  };
}

/** Normalize a list (or a { name: tool } map) of tools; later duplicates of a name are dropped and reported. */
export function normalizeTools(list, opts = {}) {
  const arr = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.entries(list).map(([name, t]) => ({ name, ...t })) : [];
  const out = [];
  const seen = new Set();
  const duplicates = [];
  for (const t of arr) {
    const n = normalizeTool(t, opts);
    if (seen.has(n.name)) { duplicates.push(n.name); continue; }
    seen.add(n.name);
    out.push(n);
  }
  return { tools: out, duplicates };
}

/** Missing required arguments, by name. A light check; the tool still validates its own input. */
export function missingArgs(tool, args) {
  const req = Array.isArray(tool?.inputSchema?.required) ? tool.inputSchema.required : [];
  return req.filter((k) => args == null || args[k] == null || args[k] === '');
}
