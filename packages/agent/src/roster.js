
import { normalizeTools } from './tool-shape.js';
import { BRIDGES } from './bridges.js';

export const OPEN_PACKAGES = Object.freeze([
  '@hermoso/research',
  '@hermoso/ads',
  '@hermoso/creative',
  '@hermoso/publish',
  '@hermoso/email',
  '@hermoso/crm',
  '@hermoso/analytics',
  '@hermoso/commerce',
  '@hermoso/creators',
  '@hermoso/phone',
  '@hermoso/launch',
  '@hermoso/skills',
]);

const notInstalled = (e, name) => (e?.code === 'ERR_MODULE_NOT_FOUND' || e?.code === 'MODULE_NOT_FOUND') && String(e.message).includes(name);

export async function toolsFromModule(mod, options) {
  const m = mod?.default && !mod.getTools && !mod.createTools && !mod.tools ? mod.default : mod;
  if (typeof m?.getTools === 'function') return await m.getTools(options);
  if (typeof m?.createTools === 'function') return await m.createTools(options);
  if (m?.tools) return typeof m.tools === 'function' ? await m.tools(options) : m.tools;
  return [];
}

/**
 * loadOpenTools({ packages?, options?, importer? }) -> { tools, loaded, missing, errors, duplicates }
 *   options: { '@hermoso/research': { provider }, … } passed to each package's factory
 */
export async function loadOpenTools({ packages = OPEN_PACKAGES, options = {}, importer = (n) => import(n), bridges = BRIDGES } = {}) {
  const all = [];
  const loaded = []; const missing = []; const errors = [];
  for (const name of packages) {
    let mod;
    try { mod = await importer(name); } catch (e) {
      if (notInstalled(e, name)) missing.push(name); else errors.push({ package: name, error: e.message });
      continue;
    }
    try {
      let list = await toolsFromModule(mod, options[name]);
      if ((!Array.isArray(list) || !list.length) && bridges[name]) list = bridges[name](mod, options[name]);
      const group = name.split('/').pop();
      const { tools } = normalizeTools(list, { group });
      all.push(...tools);
      loaded.push({ package: name, tools: tools.length });
    } catch (e) {
      errors.push({ package: name, error: e.message });
    }
  }
  const { tools, duplicates } = normalizeTools(all);
  return { tools, loaded, missing, errors, duplicates };
}
