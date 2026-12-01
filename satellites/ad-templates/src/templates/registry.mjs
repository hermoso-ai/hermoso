import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY = new Map();
const ALIASES = new Map();
const LOAD_ERRORS = [];

for (const f of (await readdir(__dir)).sort()) {
  if (!f.endsWith('.mjs') || f === 'registry.mjs' || f.startsWith('dev-')) continue;
  try {
    const mod = await import(path.join(__dir, f));
    const t = mod.TEMPLATE;
    if (t?.id && typeof t.render === 'function') {
      REGISTRY.set(t.id, t);
      for (const a of Array.isArray(t.aliases) ? t.aliases : []) ALIASES.set(String(a), t.id);
    }
  } catch (e) { LOAD_ERRORS.push({ file: f, error: e?.message || String(e) }); }
}

/** Template modules that failed to load (empty when all is well). */
export const loadErrors = () => LOAD_ERRORS.slice();

/** A template by its id or one of its aliases (e.g. 'ai-chat' for 'chatgpt-chat'). */
export const getTemplate = (id) => { const k = String(id || ''); return REGISTRY.get(k) || REGISTRY.get(ALIASES.get(k)) || null; };
export const listTemplates = () => [...REGISTRY.values()].map(({ id, aliases, kind, label, slots, requires, kindFor }) => ({ id, ...(Array.isArray(aliases) && aliases.length ? { aliases: [...aliases] } : {}), kind, label, slots: slots || null, requires: requires || {}, open: typeof kindFor === 'function' }));
