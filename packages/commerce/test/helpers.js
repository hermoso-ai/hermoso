export function mockFetch(respond) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const body = init.body == null ? null : String(init.body);
    let json = null; try { json = body ? JSON.parse(body) : null; } catch { json = null; }
    const form = body && /x-www-form-urlencoded/.test(headers['content-type'] || '') ? Object.fromEntries(new URLSearchParams(body)) : null;
    const u = new URL(url);
    const req = { url, path: u.pathname, query: Object.fromEntries(u.searchParams), method: init.method || 'GET', headers, body, json, form };
    calls.push(req);
    const out = await respond(req, calls.length - 1);
    const status = out?.status ?? 200;
    return new Response(out?.text ?? JSON.stringify(out?.json ?? {}), { status, headers: { 'content-type': 'application/json', ...(out?.headers || {}) } });
  };
  return { fetch, calls };
}

/** A Shopify GraphQL responder keyed by operation name: handlers[op](variables, req) → { data } | { errors } | full body. */
export function shopifyResponder(handlers) {
  return async (req) => {
    const q = req.json?.query || '';
    const op = (/^\s*(?:query|mutation)\s+(\w+)/.exec(q) || [])[1] || '';
    const h = handlers[op];
    if (!h) throw new Error(`no handler for ${op}`);
    const r = await h(req.json.variables || {}, req);
    if (r && (r.data !== undefined || r.errors)) return { json: r, status: r.status || 200 };
    return { json: { data: r } };
  };
}
