import { readdirSync } from 'node:fs';

const DIR = new URL('./', import.meta.url);
const FILES = readdirSync(DIR).filter((f) => /^[a-z0-9][a-z0-9-]*\.mjs$/.test(f) && f !== 'index.mjs').sort();

/** Every adapter, in id order: [{ id, label, docs, keyEnv, kinds, models, anyModel, create }]. */
export const ADAPTERS = Object.freeze((await Promise.all(FILES.map((f) => import(new URL(f, DIR)))))
  .map((m) => m.adapter)
  .filter((a) => a && typeof a.create === 'function')
  .sort((a, b) => a.id.localeCompare(b.id)));

/** A plain description of each adapter (no functions), for docs, setup screens and `hermoso providers`. */
export const describeAdapters = () => ADAPTERS.map(({ id, label, docs, keyEnv, kinds, models, anyModel }) => ({ id, label, docs, keyEnv, kinds, models, anyModel }));
