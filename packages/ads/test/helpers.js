import { createAds, memoryCredentialStore } from '../src/index.js';

/**
 * A scripted fetch. Each route is { method?, match: RegExp|string|fn(url, init), status?, json?, text?, headers? }
 * or a function (url, init) => route-ish. Routes are consumed in order of first match; a route with
 * `repeat: true` is not consumed. Unmatched requests fail the test loudly: no live call can slip out.
 */
export function mockFetch(routes = []) {
  const calls = [];
  const pending = [...routes];
  const fn = async (url, init = {}) => {
    const method = (init.method ?? 'GET').toUpperCase();
    let body = init.body;
    let json;
    if (typeof body === 'string') { try { json = JSON.parse(body); } catch { json = undefined; } }
    const call = { url: String(url), method, headers: lower(init.headers), body, json };
    calls.push(call);
    const idx = pending.findIndex((r) => matches(r, call));
    if (idx === -1) throw new Error(`mockFetch: no route for ${method} ${url}`);
    const r = pending[idx];
    if (!r.repeat) pending.splice(idx, 1);
    const resp = typeof r.respond === 'function' ? r.respond(call) : r;
    const status = resp.status ?? 200;
    const text = resp.text ?? (resp.json !== undefined ? JSON.stringify(resp.json) : '');
    return new Response(status === 204 ? null : (resp.bytes ?? text), { status, headers: resp.headers ?? { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  fn.last = () => calls[calls.length - 1];
  fn.pending = pending;
  return fn;
}

function lower(h = {}) {
  const out = {};
  for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = v;
  return out;
}

function matches(r, call) {
  if (r.method && r.method.toUpperCase() !== call.method) return false;
  if (typeof r.match === 'function') return r.match(call.url, call);
  if (r.match instanceof RegExp) return r.match.test(call.url);
  if (typeof r.match === 'string') return call.url.includes(r.match);
  return true;
}

export function client(provider, creds, routes, extra = {}) {
  const fetch = mockFetch(routes);
  const store = memoryCredentialStore({ [provider]: creds });
  const audit = [];
  const ads = createAds({
    credentials: store, fetch, publicFetch: fetch,
    hooks: { abuse: { check: async () => ({ allow: true }) }, audit: { record: async (e) => { audit.push(e); } } },
    ...extra,
  });
  return { ads, fetch, store, audit };
}

/** Assert an async call rejects with an AdsError of `kind`. */
export async function rejectsKind(t, promise, kind) {
  const assert = (await import('node:assert/strict')).default;
  await assert.rejects(promise, (e) => { assert.equal(e.kind, kind, `expected kind ${kind}, got ${e.kind}: ${e.message}`); return true; });
}

/** Build a one-file ZIP (stored, no compression) for report-download tests. */
export function makeZip(name, content) {
  const data = Buffer.from(content);
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(0, 42);
  const cdOffset = local.length + nameBuf.length + data.length;
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10); eocd.writeUInt32LE(central.length + nameBuf.length, 12); eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}
