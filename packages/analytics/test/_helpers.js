export function mockFetch(routes = []) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = new URL(url);
    const call = { url: String(url), u, method: init.method || 'GET', headers: Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), body: init.body };
    try { call.json = init.body ? JSON.parse(init.body) : undefined; } catch { call.json = undefined; }
    calls.push(call);
    const i = routes.findIndex((r) => (typeof r.match === 'function' ? r.match(call) : String(url).includes(r.match)));
    if (i < 0) throw new Error(`unexpected request ${call.method} ${url}`);
    const r = routes[i];
    if (r.once) routes.splice(i, 1);
    if (r.throw) { const e = new Error(r.throw); e.code = r.code; throw e; }
    const status = r.status ?? 200;
    const body = typeof r.body === 'function' ? r.body(call) : r.body;
    const text = body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
    const headers = new Map(Object.entries(r.headers || {}));
    return { status, text: async () => text, headers: { forEach: (cb) => headers.forEach((v, k) => cb(v, k)) } };
  };
  fn.calls = calls;
  return fn;
}
export const noSleep = { sleep: async () => {}, rand: () => 0 };
