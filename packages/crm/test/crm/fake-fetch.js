
export function fakeFetch(routes = []) {
  const calls = [];
  const queue = routes.map((r) => ({ ...r, used: 0 }));
  async function fetch(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    let body = init.body;
    const ct = Object.entries(init.headers || {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '';
    if (typeof body === 'string' && /json/.test(ct)) { try { body = JSON.parse(body); } catch {  } }
    const call = { url, u, method, headers: init.headers || {}, body, rawBody: init.body };
    calls.push(call);
    const route = queue.find((r) => (!r.method || r.method === method) && r.match.test(url) && (r.times == null || r.used < r.times));
    if (!route) return respond({ status: 599, body: { error: `no fake route for ${method} ${url}` } });
    route.used++;
    const out = typeof route.reply === 'function' ? await route.reply(call) : route.reply;
    return respond(out || { status: 200, body: {} });
  }
  fetch.calls = calls;
  return fetch;
}

function respond({ status = 200, body = null, headers = {} } = {}) {
  const text = body == null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { status, headers: { forEach: (fn) => h.forEach((v, k) => fn(v, k)) }, text: async () => text };
}

/** An in-memory audit sink installed through the core hooks seam. */
export function captureAudit(setHooks) {
  const events = [];
  setHooks({ audit: { async record(e) { events.push(e); } } });
  return events;
}
