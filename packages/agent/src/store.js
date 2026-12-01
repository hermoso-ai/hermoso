
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SAFE = /^[a-zA-Z0-9._-]{1,120}$/;

export function createJsonStore({ dir } = {}) {
  const mem = new Map();
  const chains = new Map();
  const file = (key) => {
    if (!SAFE.test(key)) throw new Error(`Invalid store key "${key}".`);
    return join(dir, `${key}.json`);
  };
  const serial = (key, fn) => {
    const next = (chains.get(key) || Promise.resolve()).then(fn, fn);
    chains.set(key, next.catch(() => {}));
    return next;
  };
  return {
    async get(key, fallback = null) {
      if (!dir) return mem.has(key) ? structuredClone(mem.get(key)) : fallback;
      try { return JSON.parse(await readFile(file(key), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
    },
    async set(key, value) {
      if (!dir) { mem.set(key, structuredClone(value)); return; }
      await serial(key, async () => {
        await mkdir(dir, { recursive: true });
        const tmp = `${file(key)}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(tmp, JSON.stringify(value, null, 2));
        await rename(tmp, file(key));
      });
    },
    async update(key, fn, fallback = null) {
      const run = async () => {
        const cur = dir ? await this.get(key, fallback) : (mem.has(key) ? structuredClone(mem.get(key)) : fallback);
        const next = await fn(cur);
        if (!dir) mem.set(key, structuredClone(next));
        else {
          await mkdir(dir, { recursive: true });
          const tmp = `${file(key)}.${process.pid}.${Date.now()}.tmp`;
          await writeFile(tmp, JSON.stringify(next, null, 2));
          await rename(tmp, file(key));
        }
        return next;
      };
      return serial(key, run);
    },
  };
}
