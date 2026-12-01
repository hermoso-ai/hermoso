
export function fakeFetch(handler) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const headers = {};
    for (const [k, v] of Object.entries(init.headers || {})) headers[k.toLowerCase()] = String(v);
    const body = init.body == null ? '' : typeof init.body === 'string' ? init.body : Buffer.from(init.body).toString('utf8');
    const ct = headers['content-type'] || '';
    const req = { url: new URL(url), method: init.method || 'GET', headers, body,
      form: /x-www-form-urlencoded/.test(ct) ? new URLSearchParams(body) : null,
      json: /json/.test(ct) && body ? JSON.parse(body) : null };
    calls.push(req);
    const r = (await handler(req)) || {};
    const status = r.status ?? 200;
    const text = r.text ?? (r.json !== undefined ? JSON.stringify(r.json) : '');
    return new Response(status === 204 ? null : text, { status, headers: { 'content-type': r.json !== undefined ? 'application/json' : 'text/plain', ...(r.headers || {}) } });
  };
  fetch.calls = calls;
  return fetch;
}

export const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
export const TW_SID = `AC${'a'.repeat(32)}`;
export const TW_TOKEN = 'test-auth-token-123456';
