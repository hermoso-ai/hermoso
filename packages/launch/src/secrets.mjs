import crypto from 'node:crypto';
import { secretNameRefusal } from './runtime/backend.mjs';

export const SECRETS_KEY = (slug) => `secrets/${slug}.json`;
export const MAX_SECRETS = 50, MAX_SECRET_BYTES = 8192;
export const secretKeyFrom = (raw) => crypto.createHash('sha256').update(String(raw || '')).digest();
export function seal(map, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(map), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64'), names: Object.keys(map).sort(), at: Date.now() };
}
export function unseal(rec, key) {
  if (!rec?.data) return {};
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
  d.setAuthTag(Buffer.from(rec.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(rec.data, 'base64')), d.final()]).toString('utf8'));
}

/** Secrets over an R2-shaped bucket: { names(slug), set(slug, name, value), delete(slug, name), open(slug) → env entries }. */
export function secretStore(bucket, rawKey) {
  if (!rawKey) throw new Error('Site secrets need a key: set LAUNCH_SECRET_KEY (any long random string you keep).');
  const key = secretKeyFrom(rawKey);
  const read = async (slug) => { const o = await bucket.get(SECRETS_KEY(slug)); return o ? JSON.parse(await o.text()) : null; };
  const write = (slug, map) => bucket.put(SECRETS_KEY(slug), JSON.stringify(seal(map, key)));
  return {
    async names(slug) { return (await read(slug))?.names || []; },
    async set(slug, name, value) {
      const why = secretNameRefusal(name); if (why) throw Object.assign(new Error(why), { status: 400 });
      const v = String(value ?? '');
      if (!v || Buffer.byteLength(v) > MAX_SECRET_BYTES) throw Object.assign(new Error(`A secret value is 1 to ${MAX_SECRET_BYTES} bytes.`), { status: 400 });
      const map = unseal(await read(slug), key);
      if (!(name in map) && Object.keys(map).length >= MAX_SECRETS) throw Object.assign(new Error(`A site holds at most ${MAX_SECRETS} secrets.`), { status: 400 });
      map[name] = v; await write(slug, map); return { ok: true, names: Object.keys(map).sort() };
    },
    async delete(slug, name) { const map = unseal(await read(slug), key); const had = name in map; delete map[name]; await write(slug, map); return { ok: true, deleted: had, names: Object.keys(map).sort() }; },
    async open(slug) { return unseal(await read(slug), key); },
  };
}
