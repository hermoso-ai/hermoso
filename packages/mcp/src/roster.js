
import { homedir } from 'node:os';
import { join } from 'node:path';
import { loadOpenTools, normalizeTools, createMemory, memoryTools, createBrandStore, brandTools } from '@hermoso/agent';

export const defaultDataDir = (env = process.env) => env.HERMOSO_DATA_DIR || join(homedir(), '.hermoso');

export async function buildRoster({ tools = [], packages, packageOptions = {}, dataDir = defaultDataDir(), memory, brand } = {}) {
  const loaded = packages === false ? { tools: [], loaded: [], missing: [], errors: [] }
    : await loadOpenTools({ ...(Array.isArray(packages) ? { packages } : {}), options: packageOptions });
  const mem = memory || createMemory({ dir: dataDir });
  const br = brand || createBrandStore({ dir: dataDir });
  const { tools: all, duplicates } = normalizeTools([...brandTools(br), ...memoryTools(mem), ...tools, ...loaded.tools]);
  return { tools: all, loaded: loaded.loaded, missing: loaded.missing, errors: loaded.errors, duplicates, memory: mem, brand: br };
}
