export function mockFetch(handler) {
  const calls = [];
  const f = async (url, init = {}) => {
    const u = new URL(url);
    let body = init.body;
    let json = null;
    if (typeof body === 'string') { try { json = JSON.parse(body); } catch { json = null; } }
    const call = { url: String(url), origin: u.origin, path: u.pathname, query: Object.fromEntries(u.searchParams.entries()), method: init.method || 'GET', headers: { ...(init.headers || {}) }, body, json };
    calls.push(call);
    const r = (await handler(call, calls.length - 1)) ?? { status: 200, body: {} };
    if (r instanceof Error) throw r;
    const text = r.text != null ? r.text : (r.body === undefined ? '' : JSON.stringify(r.body));
    return new Response(text === '' && (r.status === 204) ? null : text, { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...(r.headers || {}) } });
  };
  f.calls = calls;
  return f;
}
export const header = (call, name) => {
  const k = Object.keys(call.headers).find((h) => h.toLowerCase() === name.toLowerCase());
  return k ? call.headers[k] : undefined;
};
