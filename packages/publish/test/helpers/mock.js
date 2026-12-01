
import { createContext } from '../../src/context.js';
import { memoryKv } from '../../src/kv.js';

export function mockFetch(routes = []) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    let body = init.body;
    let parsed = body;
    if (typeof body === 'string') {
      try { parsed = JSON.parse(body); } catch { parsed = Object.fromEntries(new URLSearchParams(body)); }
    }
    const call = { method, url: String(url), headers: init.headers || {}, body: parsed, rawBody: body };
    calls.push(call);
    const route = routes.find((r) => (!r.method || r.method === method) && (typeof r.match === 'function' ? r.match(call) : r.match instanceof RegExp ? r.match.test(call.url) : call.url.includes(r.match)) && (r.times === undefined || r.times > 0));
    if (!route) throw new Error(`unmatched request: ${method} ${call.url}`);
    if (route.times !== undefined) route.times--;
    route.hits = (route.hits || 0) + 1;
    const spec = typeof route.reply === 'function' ? await route.reply(call, route.hits) : route.reply || {};
    if (spec.networkError) throw Object.assign(new TypeError('fetch failed'), { cause: { code: spec.networkError } });
    if (spec.timeout) throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    const status = spec.status ?? 200;
    const text = spec.text !== undefined ? spec.text : spec.json !== undefined ? JSON.stringify(spec.json) : '';
    return new Response(status === 204 ? null : text, { status, headers: spec.headers || { 'content-type': 'application/json' } });
  };
  fetch.calls = calls;
  fetch.count = (pred) => calls.filter((c) => (typeof pred === 'function' ? pred(c) : c.url.includes(pred))).length;
  return fetch;
}

export function clock(start = Date.UTC(2026, 11, 1, 12, 0, 0)) {
  let t = start;
  return { now: () => t, sleep: async (ms) => { t += ms; }, advance: (ms) => { t += ms; } };
}

export function memCreds(byProvider = {}) {
  const m = new Map(Object.entries(byProvider));
  return {
    async get(_accountId, provider) { return m.get(provider) || null; },
    async set(_accountId, provider, v) { m.set(provider, v); },
    async delete(_accountId, provider) { m.delete(provider); },
  };
}

export function recordingHooks(over = {}) {
  const events = [];
  return {
    events,
    billing: {
      reserve: async (a) => { events.push(['reserve', a]); return over.reserve ? over.reserve(a) : { ok: true, holdId: 'h1' }; },
      settle: async (...a) => { events.push(['settle', ...a]); },
      release: async (...a) => { events.push(['release', ...a]); },
    },
    abuse: { check: async (a) => { events.push(['abuse', a]); return over.abuse ? over.abuse(a) : { allow: true }; } },
    audit: { record: async (e) => { events.push(['audit', e]); } },
  };
}

export async function testCtx({ routes = [], creds = {}, hooks, providers, queue } = {}) {
  const fetch = mockFetch(routes);
  const c = clock();
  const h = hooks || recordingHooks();
  const ctx = await createContext({ fetch, kv: memoryKv(), credentials: memCreds(creds), hooks: h, now: c.now, sleep: c.sleep, providers, queue, log: { warn() {}, info() {} } });
  return { ctx, fetch, clock: c, hooks: h };
}

export const bytesRoute = (match, type = 'image/jpeg') => ({ method: 'GET', match, reply: { status: 200, text: 'BYTES', headers: { 'content-type': type } } });
