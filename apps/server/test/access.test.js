import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { configureProviders, createMockProvider, memoryQueue } from '@hermoso/core';
import { cli, normalizePairingCode, parseDuration } from '@hermoso/mcp';
import { createHermosoServer } from '../src/server.js';

const rpc = (url, method, params, headers = {}) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
});
const listNames = async (url, headers) => { const r = await rpc(url, 'tools/list', {}, headers); assert.equal(r.status, 200); return (await r.json()).result.tools.map((t) => t.name); };

test('connector links and relay pairing', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-access-'));
  const mock = createMockProvider({ text: () => ({ text: '{}', json: {} }) });
  configureProviders({ reset: true, text: mock, image: mock });
  t.after(() => configureProviders({ reset: true }));
  const env = { HERMOSO_SERVER_TOKEN: 'master-token-0123456789', WORKER_INTERVAL_MS: '0', LAUNCH_BUILDER: 'off' };
  const s = await createHermosoServer({ env, dataDir, port: 0, queue: memoryQueue() });
  const { port } = await s.listen({ host: '127.0.0.1' });
  t.after(() => s.close());
  const base = `http://127.0.0.1:${port}`;
  const master = { authorization: `Bearer ${env.HERMOSO_SERVER_TOKEN}` };
  const post = (p, body, headers = master) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const all = await listNames(`${base}/mcp`, master);
  const readOnlyTool = s.roster.tools.find((x) => x.annotations?.readOnlyHint === true).name;
  const writeTool = s.roster.tools.find((x) => x.annotations?.readOnlyHint !== true && x.name === 'schedule_post').name;

  assert.equal((await post('/api/access/keys', { name: 'x' }, {})).status, 401);

  const full = await (await post('/api/access/keys', { name: 'claude' })).json();
  assert.match(full.key, /^hck_[A-Za-z0-9_-]{43}$/);
  assert.equal(full.url, `${base}/mcp/${full.key}`);
  assert.deepEqual(await listNames(`${base}/mcp/${full.key}`), all);
  assert.equal((await fetch(`${base}/api/tools`, { headers: { authorization: `Bearer ${full.key}` } })).status, 401);
  assert.equal((await post('/api/agent/chat', { message: 'hi' }, { authorization: `Bearer ${full.key}` })).status, 401);
  assert.equal((await post('/api/access/keys', { name: 'y' }, { authorization: `Bearer ${full.key}` })).status, 401);
  await fsp.mkdir(path.join(dataDir, 'files'), { recursive: true });
  await fsp.writeFile(path.join(dataDir, 'files', 'probe.txt'), 'probe');
  assert.equal((await fetch(`${base}/files/probe.txt`, { headers: master })).status, 200, 'the master token reads the file');
  assert.equal((await fetch(`${base}/files/probe.txt`, { headers: { authorization: `Bearer ${full.key}` } })).status, 403, 'a link key does not');
  assert.equal((await fetch(`${base}/files/probe.txt?key=${full.key}`)).status, 403);
  assert.equal((await rpc(`${base}/mcp/${env.HERMOSO_SERVER_TOKEN}`, 'tools/list', {})).status, 404);
  assert.equal((await rpc(`${base}/mcp/hck_${'A'.repeat(43)}`, 'tools/list', {})).status, 401);

  const ro = await (await post('/api/access/keys', { name: 'reports', readOnly: true })).json();
  const roNames = await listNames(`${base}/mcp/${ro.key}`);
  assert.ok(roNames.includes(readOnlyTool));
  assert.ok(!roNames.includes(writeTool));
  for (const n of roNames.filter((x) => x !== 'find_tools' && x !== 'call_tool')) assert.equal(s.roster.tools.find((x) => x.name === n).annotations?.readOnlyHint, true, n);
  const esc = await (await rpc(`${base}/mcp/${ro.key}`, 'tools/call', { name: 'call_tool', arguments: { name: writeTool, args: {} } })).json();
  assert.equal(esc.result.isError, true);
  assert.match(esc.result.content[0].text, /Unknown tool/);
  const direct = await (await rpc(`${base}/mcp/${ro.key}`, 'tools/call', { name: writeTool, arguments: {} })).json();
  assert.equal(direct.result.isError, true);

  const two = await (await post('/api/access/keys', { name: 'two', tools: ['get_brand', 'list_scheduled', 'no_such_tool'] })).json();
  assert.deepEqual((await listNames(`${base}/mcp`, { authorization: `Bearer ${two.key}` })).sort(), ['get_brand', 'list_scheduled']);
  const ok = await (await rpc(`${base}/mcp`, 'tools/call', { name: 'get_brand', arguments: {} }, { authorization: `Bearer ${two.key}` })).json();
  assert.ok(!ok.result.isError, JSON.stringify(ok.result));
  const found = await (await rpc(`${base}/mcp`, 'tools/call', { name: 'find_tools', arguments: { query: 'schedule post' } }, { authorization: `Bearer ${two.key}` })).json();
  const foundText = JSON.stringify(found.result);
  assert.ok(!foundText.includes('"schedule_post"') && !/\bschedule_post\b/.test(foundText), foundText.slice(0, 300));

  assert.equal((await post('/api/access/keys', { name: 'x', tools: 'get_brand,list_scheduled' })).status, 400);
  assert.equal((await post('/api/access/keys', { name: 'x', readOnly: 'true' })).status, 400);
  assert.equal((await post('/api/access/keys', { name: 'x', expires: '0d' })).status, 400);
  assert.equal((await post('/api/access/keys', { name: 'x', expires: 'soon' })).status, 400);

  const listed = await (await fetch(`${base}/api/access/keys`, { headers: master })).json();
  assert.equal(listed.keys.length, 3, 'the refused requests above made no key');
  assert.ok(!JSON.stringify(listed).includes(full.key) && !JSON.stringify(listed).includes('hash'));
  assert.equal((await post(`/api/access/keys/${full.record.id}/revoke`, {})).status, 200);
  assert.equal((await rpc(`${base}/mcp/${full.key}`, 'tools/list', {})).status, 401);
  assert.equal((await rpc(`${base}/mcp/${ro.key}`, 'tools/list', {})).status, 200);
  const stored = await fsp.readFile(path.join(dataDir, 'connector-access.json'), 'utf8');
  assert.ok(!stored.includes(full.key) && !stored.includes(ro.key), 'only hashes are stored');
  assert.equal(((await fsp.stat(path.join(dataDir, 'connector-access.json'))).mode & 0o777), 0o600);

  let printed = '';
  const io = { stdout: { write: (x) => { printed += x; } }, stderr: { write: (x) => { printed += x; } } };
  assert.equal(await cli(['access', 'create', '--name', 'cli', '--read-only', '--data', dataDir], io), 0);
  const cliKey = /\/mcp\/(hck_[A-Za-z0-9_-]{43})/.exec(printed)[1];
  assert.ok((await listNames(`${base}/mcp/${cliKey}`)).includes(readOnlyTool));
  const cliId = /id ([a-f0-9]{12})/.exec(printed)[1];
  assert.equal(await cli(['access', 'revoke', cliId, '--data', dataDir], io), 0);
  assert.equal((await rpc(`${base}/mcp/${cliKey}`, 'tools/list', {})).status, 401);
  printed = '';
  assert.equal(await cli(['access', 'create', '--name', '--read-only', '--data', dataDir], io), 1);
  assert.match(printed, /--name needs a value/);
  assert.equal(await cli(['access', 'create', '--name', 'x', '--tools', '--data', dataDir], io), 1);

  printed = '';
  assert.equal(await cli(['pair', '--name', 'hosted', '--data', dataDir], io), 0);
  const code = /(hp-[a-z2-9-]+)/.exec(printed)[1];
  assert.equal((await post('/relay/pair', { code: 'hp-aaaa-bbbb-cccc-dddd-eeee-ffff', tools: ['get_brand'] }, {})).status, 401);
  assert.equal((await post('/relay/pair', { code }, {})).status, 400);
  assert.equal((await post('/relay/pair', { code, tools: [] }, {})).status, 400);
  assert.equal((await fetch(`${base}/relay/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null' })).status, 400);
  const paired = await post('/relay/pair', { code: code.toUpperCase().replace(/-/g, ' '), tools: ['get_brand', 'list_scheduled', 'not_here'], client: 'Hosted relay' }, {});
  assert.equal(paired.status, 200);
  const pj = await paired.json();
  assert.match(pj.token, /^hrk_/);
  assert.deepEqual(pj.tools.sort(), ['get_brand', 'list_scheduled']);
  assert.equal((await post('/relay/pair', { code, tools: ['get_brand'] }, {})).status, 401, 'single use');
  const relay = { authorization: `Bearer ${pj.token}` };
  assert.deepEqual((await listNames(`${base}/mcp`, relay)).sort(), ['get_brand', 'list_scheduled']);
  const outside = await (await rpc(`${base}/mcp`, 'tools/call', { name: writeTool, arguments: {} }, relay)).json();
  assert.equal(outside.result.isError, true);
  assert.equal((await fetch(`${base}/api/tools`, { headers: relay })).status, 401);
  assert.equal((await post(`/api/access/keys/${pj.id}/revoke`, {})).status, 200);
  assert.equal((await rpc(`${base}/mcp`, 'tools/list', {}, relay)).status, 401);

  const pc = await (await post('/api/access/pairing-codes', { readOnly: true })).json();
  const p2 = await (await post('/relay/pair', { code: pc.code, tools: [readOnlyTool, writeTool] }, {})).json();
  assert.deepEqual(p2.tools, [readOnlyTool]);
  assert.equal(p2.readOnly, true);

  const pc3 = await (await post('/api/access/pairing-codes', { tools: ['get_brand'] })).json();
  const p3 = await (await post('/relay/pair', { code: pc3.code, tools: ['get_brand', 'list_scheduled'] }, {})).json();
  assert.deepEqual(p3.tools, ['get_brand']);
  const before = (await (await fetch(`${base}/api/access/keys`, { headers: master })).json()).keys.filter((k) => !k.revokedAt).length;
  const pc4 = await (await post('/api/access/pairing-codes', {})).json();
  assert.equal((await post('/relay/pair', { code: pc4.code, tools: ['not_here'] }, {})).status, 409);
  assert.equal((await (await fetch(`${base}/api/access/keys`, { headers: master })).json()).keys.filter((k) => !k.revokedAt).length, before);
});

test('IPv6 callers are throttled per /64', async () => {
  const { ipv6Prefix64 } = await import('../src/server.js');
  assert.equal(ipv6Prefix64('2001:db8::9:2:3:4'), '2001:db8:0:0::/64');
  assert.equal(ipv6Prefix64('2001:db8:0:0:aaaa::1'), '2001:db8:0:0::/64');
  assert.equal(ipv6Prefix64('2001:0db8:0001:0002:3:4:5:6'), '2001:db8:1:2::/64');
  assert.equal(ipv6Prefix64('::1'), '0:0:0:0::/64');
});

test('pairing code and duration parsing', () => {
  assert.equal(normalizePairingCode('hp-abcd-efgh-jkmn-pqrs-tuvw-xyz2'), 'abcdefghjkmnpqrstuvwxyz2');
  assert.equal(normalizePairingCode('HP ABCD EFGH JKMN PQRS TUVW XYZ2'), 'abcdefghjkmnpqrstuvwxyz2');
  assert.equal(normalizePairingCode('hpcd-efgh-jkmn-pqrs-tuvw-xyz2'), 'hpcdefghjkmnpqrstuvwxyz2');
  assert.equal(parseDuration('30d'), 30 * 86_400_000);
  assert.equal(parseDuration(null), null);
  assert.throws(() => parseDuration('0d'));
  assert.throws(() => parseDuration('99999d'));
});

test('the key file stays consistent when the server and the CLI write at once', async () => {
  const { accessStore } = await import('@hermoso/mcp');
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-access-'));
  const a = accessStore({ dataDir }); const b = accessStore({ dataDir });
  const made = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).createKey({ name: `k${i}` })));
  assert.equal((await a.list()).length, 20, 'no write was lost');
  await Promise.all(made.map((m, i) => (i % 2 ? b : a).revoke(m.record.id)));
  assert.equal((await b.list()).filter((k) => !k.revokedAt).length, 0, 'no revocation was undone');
  for (const m of made) assert.equal(await a.verify(m.key), null);
});

test('pairing attempts are throttled per address', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-access-'));
  const s = await createHermosoServer({ env: { HERMOSO_SERVER_TOKEN: 'master-token-0123456789', WORKER_INTERVAL_MS: '0', LAUNCH_BUILDER: 'off' }, dataDir, port: 0, queue: memoryQueue() });
  const { port } = await s.listen({ host: '127.0.0.1' });
  t.after(() => s.close());
  let last = 0;
  const master = { authorization: 'Bearer master-token-0123456789', 'content-type': 'application/json' };
  const pairOnce = async (code, headers = {}) => (await fetch(`http://127.0.0.1:${port}/relay/pair`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ code, tools: ['get_brand'] }) })).status;
  for (let i = 0; i < 35; i++) {
    const { code } = await (await fetch(`http://127.0.0.1:${port}/api/access/pairing-codes`, { method: 'POST', headers: master, body: '{}' })).json();
    assert.equal(await pairOnce(code), 200);
  }
  assert.equal(await pairOnce('hp-wrong'), 401);
  for (let i = 0; i < 30; i++) last = await pairOnce('hp-wrong');
  assert.equal(last, 429);
});

test('behind a proxy, the address is the one the proxy saw, and a full table clears as entries expire', async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hermoso-access-'));
  const env = { HERMOSO_SERVER_TOKEN: 'master-token-0123456789', WORKER_INTERVAL_MS: '0', LAUNCH_BUILDER: 'off', TRUST_PROXY: '1' };
  const boot = async (extra) => { const s = await createHermosoServer({ env, dataDir, port: 0, queue: memoryQueue(), ...extra }); const { port } = await s.listen({ host: '127.0.0.1' }); t.after(() => s.close()); return port; };
  const pairFrom = async (port, xff) => (await fetch(`http://127.0.0.1:${port}/relay/pair`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': xff }, body: JSON.stringify({ code: 'hp-wrong', tools: ['get_brand'] }) })).status;
  const a = await boot({});
  let last = 0;
  for (let i = 0; i < 31; i++) last = await pairFrom(a, `10.0.0.${i}, 203.0.113.7`);
  assert.equal(last, 429);
  assert.equal(await pairFrom(a, '203.0.113.8'), 401, 'a second address has its own bucket');
  const b = await boot({ pairTableMax: 2, pairWindowMs: 400 });
  assert.equal(await pairFrom(b, '203.0.113.1'), 401);
  assert.equal(await pairFrom(b, '203.0.113.2'), 401);
  assert.equal(await pairFrom(b, '203.0.113.3'), 429, 'the table is full: a new address is refused rather than tracked');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await pairFrom(b, '203.0.113.3'), 401, 'once the entries expire the table makes room again');
});
