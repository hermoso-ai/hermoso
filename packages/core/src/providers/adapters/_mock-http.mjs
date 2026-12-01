export const reply = (status, body, headers = {}) => new Response(typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body), {
  status, headers: { 'content-type': typeof body === 'string' || body instanceof Uint8Array ? 'application/octet-stream' : 'application/json', ...headers },
});
export const bytes = (data, type) => new Response(data, { status: 200, headers: { 'content-type': type } });

export function mockFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || 'GET').toUpperCase();
    const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    let json = null; let form = null;
    if (typeof init.body === 'string') { try { json = JSON.parse(init.body); } catch { json = null; } }
    if (init.body instanceof FormData) form = init.body;
    const call = { url: u, method, headers, body: init.body, json, form };
    calls.push(call);
    for (const [m, pat, handler] of routes) {
      if (m !== method) continue;
      if (pat instanceof RegExp ? !pat.test(u) : !u.includes(pat)) continue;
      const out = await handler(call);
      return out instanceof Response ? out : reply(200, out);
    }
    return reply(404, { error: { message: `no mock for ${method} ${u}` } });
  };
  return { fetch, calls, last: (pat) => [...calls].reverse().find((c) => (pat instanceof RegExp ? pat.test(c.url) : c.url.includes(pat))) };
}

/** Options every adapter test passes: the mock, a key, no waiting between polls, and an empty environment. */
export const testOpts = (fetch, extra = {}) => ({ fetch, apiKey: 'test-key', pollMs: 0, env: {}, ...extra });
