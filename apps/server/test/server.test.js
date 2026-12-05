import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { promises as fsp } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { configureProviders, createMockProvider, memoryQueue } from '@hermoso/core';
import { createHermosoServer } from '../src/server.js';

async function ensureFreeToolsBuilt() {
  const dir = path.dirname(createRequire(import.meta.url).resolve('@hermoso/free-tools/package.json'));
  try { await fsp.access(path.join(dir, 'dist', 'index.html')); return; } catch {  }
  const { build } = await import(pathToFileURL(path.join(dir, 'build.mjs')).href);
  await build({ outDir: path.join(dir, 'dist') });
}

const rpc = (base, token, method, params, id = 1) => fetch(`${base}/mcp`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
  body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
}).then((r) => r.json());

test('the self-host server: health, auth, MCP, agent, webhooks, free tools, Launch previews', async (t) => {
  await ensureFreeToolsBuilt();
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-server-'));
  const mock = createMockProvider({ text: () => ({ text: '{"reply":"Hello from the agent.","calls":[]}', json: { reply: 'Hello from the agent.', calls: [] } }) });
  configureProviders({ reset: true, text: mock, image: mock });
  t.after(() => configureProviders({ reset: true }));
  const env = { HERMOSO_SERVER_TOKEN: 'test-token-0123456789', LINE_CHANNEL_SECRET: 'line-secret', WORKER_INTERVAL_MS: '0', LAUNCH_BUILDER: 'off' };
  const s = await createHermosoServer({ env, dataDir, port: 0, queue: memoryQueue() });
  const { port } = await s.listen({ host: '127.0.0.1' });
  t.after(() => s.close());
  const base = `http://127.0.0.1:${port}`;

  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.ok, true);
  assert.ok(health.tools > 300, `tools: ${health.tools}`);
  assert.deepEqual(health.missing, []);
  assert.deepEqual(health.errors, []);
  for (const p of ['@hermoso/ads', '@hermoso/creative', '@hermoso/publish', '@hermoso/email', '@hermoso/phone', '@hermoso/crm', '@hermoso/analytics', '@hermoso/commerce', '@hermoso/creators', '@hermoso/research', '@hermoso/launch']) assert.ok(health.packages.some((x) => x.package === p && x.tools > 0), p);

  assert.equal((await fetch(`${base}/api/tools`)).status, 401);
  assert.equal((await fetch(`${base}/mcp`, { method: 'POST', body: '{}' })).status, 401);

  const init = await rpc(base, env.HERMOSO_SERVER_TOKEN, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'hermoso');
  const list = await rpc(base, env.HERMOSO_SERVER_TOKEN, 'tools/list', {});
  const names = list.result.tools.map((x) => x.name);
  assert.equal(health.tools, list.result.tools.length, '/health counts what tools/list answers');

  const kept = await s.files.put('out/test/ad.png', Buffer.from('PNGDATA'));
  assert.match(kept.url, new RegExp(`^http://localhost:${port}/files/out/test/ad\\.png\\?exp=\\d+&sig=`));
  const signed = kept.url.replace('localhost', '127.0.0.1');
  const got = await fetch(signed);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal(await got.text(), 'PNGDATA');
  assert.equal((await fetch(signed, { headers: { range: 'bytes=0-2' } })).status, 206);
  assert.equal((await fetch(signed.replace(/sig=[^&]+/, 'sig=forged'))).status, 403);
  assert.equal((await fetch(`${base}/files/out/test/ad.png`)).status, 403);
  assert.equal((await fetch(`${base}/files/out/test/ad.png`, { headers: { authorization: `Bearer ${env.HERMOSO_SERVER_TOKEN}` } })).status, 200);
  assert.equal((await fetch(`${base}/files/.signing-key`, { headers: { authorization: `Bearer ${env.HERMOSO_SERVER_TOKEN}` } })).status, 404);

  const noChannel = await rpc(base, env.HERMOSO_SERVER_TOKEN, 'tools/call', { name: 'check_post', arguments: { text: 'hi' } });
  assert.equal(noChannel.result.isError, true);
  assert.match(noChannel.result.content[0].text, /channel is required/);

  const noAcct = await rpc(base, env.HERMOSO_SERVER_TOKEN, 'tools/call', { name: 'publish_post', arguments: { channel: 'bluesky', text: 'hi', confirm: true } });
  assert.match(noAcct.result.content[0].text, /bluesky is not connected/);
  for (const n of ['publish_post', 'meta_list_campaigns', 'render_ad', 'send_email', 'send_sms', 'crm_list_contacts', 'ga4_report', 'shopify_list_orders', 'find_creators', 'find_competitors', 'launch_write_file', 'deploy_site', 'find_tools']) assert.ok(names.includes(n), n);
  const gated = await rpc(base, env.HERMOSO_SERVER_TOKEN, 'tools/call', { name: 'deploy_site', arguments: { slug: 'demo-site' } });
  assert.equal(gated.result.isError, true);
  assert.match(gated.result.content[0].text, /confirm: true/);

  const call = (name, args) => rpc(base, env.HERMOSO_SERVER_TOKEN, 'tools/call', { name, arguments: args });
  assert.equal((await call('launch_create_project', { slug: 'demo-site' })).result.isError, undefined);
  await call('launch_write_file', { slug: 'demo-site', path: 'index.html', content: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo site for tests</title><meta name="description" content="A demo"></head><body><h1>Hello from Launch</h1></body></html>' });
  const checked = await call('launch_check', { slug: 'demo-site' });
  assert.match(checked.result.content[0].text, /"ok":true/);
  const page = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/', headers: { host: `demo-site.localhost:${port}` } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }).on('error', reject);
  });
  assert.equal(page.status, 200);
  assert.match(page.body, /Hello from Launch/);

  const chat = await (await fetch(`${base}/api/agent/chat`, { method: 'POST', headers: { authorization: `Bearer ${env.HERMOSO_SERVER_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hi' }) })).json();
  assert.ok(chat.sessionId);
  assert.equal(typeof chat.reply, 'string');

  const body = JSON.stringify({ destination: 'U1', events: [] });
  const sig = crypto.createHmac('sha256', 'line-secret').update(body).digest('base64');
  assert.equal((await fetch(`${base}/webhooks/publish/line`, { method: 'POST', headers: { 'x-line-signature': sig, 'content-type': 'application/json' }, body })).status, 200);
  assert.equal((await fetch(`${base}/webhooks/publish/line`, { method: 'POST', headers: { 'x-line-signature': 'forged', 'content-type': 'application/json' }, body })).status, 401);
  assert.equal((await fetch(`${base}/webhooks/crm/stripe`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/webhooks/email/resend`, { method: 'POST', body: '{}' })).status, 401);
  const log = await (await fetch(`${base}/api/webhooks`, { headers: { authorization: `Bearer ${env.HERMOSO_SERVER_TOKEN}` } })).json();
  assert.equal(log.deliveries[0].source, 'line');

  const tools = await fetch(`${base}/tools/`);
  assert.equal(tools.status, 200);
  assert.equal((await fetch(`${base}/api/tools/hook-generator`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
});

test('the scheduler worker publishes a due post exactly once', async () => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-worker-'));
  const posted = [];
  const fetchImpl = async (url, init) => { posted.push(String(url)); return new Response(JSON.stringify({ data: { id: '777' } }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const credentials = { async get(_a, provider) { return provider === 'x' ? { accessToken: 'X' } : null; }, async set() {}, async delete() {}, async list() { return []; } };
  const queue = memoryQueue();
  const s = await createHermosoServer({ env: { HERMOSO_SERVER_TOKEN: 't'.repeat(24), WORKER_INTERVAL_MS: '0', LAUNCH_BUILDER: 'off' }, dataDir, port: 0, queue, publishOptions: { fetch: fetchImpl, credentials }, packages: ['@hermoso/publish'] });
  const tools = Object.fromEntries(s.roster.tools.map((x) => [x.name, x]));
  const row = await tools.schedule_post.run({ runAt: new Date(Date.now() + 1000).toISOString(), targets: [{ channel: 'x' }], text: 'launch day' });
  assert.equal(row.status, 'queued');
  await new Promise((r) => setTimeout(r, 1200));
  await s.runWorkerOnce();
  await s.runWorkerOnce();
  assert.equal(posted.filter((u) => u.includes('/2/tweets')).length, 1);
  const done = await tools.get_scheduled.run({ id: row.id });
  assert.equal(done.status, 'published');
  await s.close();
});
