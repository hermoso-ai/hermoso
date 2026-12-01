import { setHooks, resetHooks } from '@hermoso/core';

/** A fetch mock: `routes` is a list of [matcher(url, init) → bool, responder(url, init) → { status, body }]. */
export function mockFetch(routes = []) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined });
    for (const [match, respond] of routes) {
      if (match(String(url), init)) {
        const { status = 200, body = {} } = await respond(String(url), init);
        return { ok: status >= 200 && status < 300, status, async json() { return body; } };
      }
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  fn.calls = calls;
  return fn;
}

/** Record every hook call; optional overrides. Returns { events, restore }. */
export function recordHooks({ reserve: onReserve, abuse } = {}) {
  const events = [];
  setHooks({
    billing: {
      reserve: async (req) => { events.push(['reserve', req]); return onReserve ? onReserve(req) : { ok: true, holdId: 'h1' }; },
      async settle(id, actual) { events.push(['settle', id, actual]); },
      async release(id) { events.push(['release', id]); },
    },
    abuse: { async check(req) { events.push(['abuse', req]); return abuse ? abuse(req) : { allow: true }; } },
    audit: { async record(ev) { events.push(['audit', ev]); } },
  });
  return { events, restore: () => resetHooks() };
}
