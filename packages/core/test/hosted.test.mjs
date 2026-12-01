import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostedClient } from '../src/index.mjs';

const json = (status, body, headers = {}) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init) => {
    const u = new URL(url); calls.push({ method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const h = routes[`${init.method} ${u.pathname}`];
    if (!h) return json(404, { error: { type: 'invalid_request_error', code: 'not_found', message: 'no route' } });
    return h(calls[calls.length - 1], calls);
  };
  f.calls = calls;
  return f;
}

test('a generation is queued with auth and an idempotency key, then polled to done', async () => {
  let polls = 0;
  const f = fakeFetch({
    'POST /v1/generations': () => json(202, { object: 'job', id: 'j1', status: 'queued' }),
    'GET /v1/jobs/j1': () => json(200, { object: 'job', id: 'j1', status: ++polls < 2 ? 'running' : 'done', url: 'https://app.hermoso.ai/generated/a.png', model: 'Label' }),
  });
  const h = hostedClient({ apiKey: 'test-key', fetch: f });
  const job = await h.createGeneration({ type: 'image', prompt: 'p' });
  const done = await h.waitForJob(job.id, { intervalMs: 1 });
  assert.equal(done.url, 'https://app.hermoso.ai/generated/a.png');
  assert.equal(f.calls[0].headers.authorization, 'Bearer test-key');
  assert.match(f.calls[0].headers['idempotency-key'], /^[0-9a-f-]{36}$/);
});

test('the error envelope becomes a HermosoError with type, code, param and status', async () => {
  const f = fakeFetch({ 'POST /v1/generations': () => json(402, { error: { type: 'billing_error', code: 'insufficient_credits', message: 'Not enough credits.', param: 'model' } }) });
  await assert.rejects(hostedClient({ apiKey: 'k', fetch: f }).createGeneration({ type: 'image', prompt: 'p' }),
    (e) => e.name === 'HermosoError' && e.status === 402 && e.code === 'insufficient_credits' && e.type === 'billing_error' && e.param === 'model' && e.message === 'Not enough credits.');
});

test('a job that ends in error rejects with its own message', async () => {
  const f = fakeFetch({ 'GET /v1/jobs/j2': () => json(200, { id: 'j2', status: 'error', error_message: 'The model refused.' }) });
  await assert.rejects(hostedClient({ apiKey: 'k', fetch: f }).waitForJob('j2', { intervalMs: 1 }), /The model refused/);
});

test('reads retry a refusal that never reached the app; writes do not retry a real failure', async () => {
  let n = 0;
  const f = fakeFetch({
    'GET /v1/credits': () => (++n < 3 ? new Response('busy', { status: 503, headers: { 'content-type': 'text/plain' } }) : json(200, { balance: 5 })),
    'POST /v1/tools/x': () => json(500, { error: { type: 'api_error', code: 'internal', message: 'boom' } }),
  });
  const h = hostedClient({ apiKey: 'k', fetch: f, retryWaitsMs: [1, 1, 1] });
  assert.deepEqual(await h.getCredits(), { balance: 5 });
  await assert.rejects(h.callTool('x', {}), /boom/);
  assert.equal(f.calls.filter((c) => c.path === '/v1/tools/x').length, 1);
});

test('an older {data} envelope is unwrapped; a list object is not', async () => {
  const f = fakeFetch({
    'GET /v1/brands': () => json(200, { data: [{ id: 'b1' }] }),
    'GET /v1/models': () => json(200, { object: 'list', data: [{ id: 'm' }] }),
  });
  const h = hostedClient({ apiKey: 'k', fetch: f });
  assert.deepEqual(await h.listBrands(), [{ id: 'b1' }]);
  assert.deepEqual(await h.listModels(), { object: 'list', data: [{ id: 'm' }] });
});

test('no key against a remote base is a clear not_configured error', async () => {
  await assert.rejects(hostedClient({ apiKey: '', baseUrl: 'https://app.hermoso.ai', fetch: async () => json(200, {}) }).getCredits(), (e) => e.code === 'not_configured');
});
