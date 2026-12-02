import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createMcpServer, serveHttp, buildRoster, cli } from '../src/index.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'hermoso.js');
const posted = [];
const TOOLS = [
  { name: 'list_campaigns', description: 'List ad campaigns.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, core: true, run: async () => [{ id: 'c1' }] },
  { name: 'post_to_x', description: 'Publish a post on X.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, run: async (a) => { posted.push(a); return { url: 'https://x.example/1' }; } },
  { name: 'set_campaign_status', description: 'Pause or activate a campaign.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' }, confirm: { type: 'boolean' } } }, run: async (a) => a },
  { name: 'broken_tool', description: 'Always fails.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, run: async () => { throw new Error('upstream down'); } },
];

async function rosterIn(dir, extra = {}) {
  return buildRoster({ tools: TOOLS, packages: false, dataDir: dir, ...extra });
}
async function connect(server) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const text = (r) => r.content.map((c) => c.text).join('');

test('lists tools with a confirm flag on writes, runs reads, gates outward and spend calls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  try {
    const roster = await rosterIn(dir);
    const { server } = createMcpServer({ tools: roster.tools, context: async () => ({ brand: await roster.brand.get() }) });
    const client = await connect(server);
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    assert.ok(byName.get_brand && byName.remember, 'brand and memory tools are on every server');
    assert.equal(byName.list_campaigns.inputSchema.properties.confirm, undefined);
    assert.equal(byName.post_to_x.inputSchema.properties.confirm.type, 'boolean');
    assert.equal(byName.list_campaigns.annotations.readOnlyHint, true);

    assert.match(text(await client.callTool({ name: 'list_campaigns', arguments: {} })), /c1/);

    const refused = await client.callTool({ name: 'post_to_x', arguments: { text: 'hi' } });
    assert.equal(refused.isError, true);
    assert.match(text(refused), /Other people will see this[\s\S]*confirm: true/);
    assert.equal(posted.length, 0);
    const ok = await client.callTool({ name: 'post_to_x', arguments: { text: 'hi', confirm: true } });
    assert.match(text(ok), /x\.example/);
    assert.deepEqual(posted, [{ text: 'hi' }], 'confirm is not passed to a tool that does not declare it');

    assert.match(text(await client.callTool({ name: 'set_campaign_status', arguments: { id: 'c1', status: 'PAUSED' } })), /PAUSED/, 'pausing is not gated');
    assert.equal((await client.callTool({ name: 'set_campaign_status', arguments: { id: 'c1', status: 'ACTIVE' } })).isError, true);
    const active = JSON.parse(text(await client.callTool({ name: 'set_campaign_status', arguments: { id: 'c1', status: 'ACTIVE', confirm: true } })));
    assert.equal(active.confirm, true, 'a tool that declares confirm receives it after the yes');

    const err = await client.callTool({ name: 'broken_tool', arguments: {} });
    assert.equal(err.isError, true);
    assert.match(text(err), /upstream down/);
    assert.match(text(await client.callTool({ name: 'nope', arguments: {} })), /Unknown tool/);

    await client.callTool({ name: 'update_brand', arguments: { name: 'Fizzwell' } });
    assert.equal((await roster.brand.get()).name, 'Fizzwell', 'brand writes persist');
    await client.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('lean scope lists the core and finds the rest', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  try {
    const roster = await rosterIn(dir);
    const { server } = createMcpServer({ tools: roster.tools, scope: 'lean' });
    const client = await connect(server);
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(names.includes('list_campaigns') && names.includes('find_tools') && names.includes('call_tool'));
    assert.ok(!names.includes('post_to_x'));
    const found = JSON.parse(text(await client.callTool({ name: 'find_tools', arguments: { query: 'publish post on X' } })));
    assert.equal(found[0].name, 'post_to_x');
    const via = await client.callTool({ name: 'call_tool', arguments: { name: 'post_to_x', args: { text: 'x' } } });
    assert.equal(via.isError, true, 'call_tool goes through the same gate');
    await client.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Streamable HTTP: token required, tools callable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  const srv = await serveHttp({ port: 0, token: 'secret-token', roster: await rosterIn(dir) });
  try {
    const url = new URL(`http://127.0.0.1:${srv.port}/mcp`);
    const denied = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(denied.status, 401);
    const health = await (await fetch(`http://127.0.0.1:${srv.port}/health`)).json();
    assert.equal(health.ok, true);

    const client = new Client({ name: 't', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer secret-token' } } }));
    const { tools } = await client.listTools();
    assert.ok(tools.some((t) => t.name === 'list_campaigns'));
    assert.match(text(await client.callTool({ name: 'list_campaigns', arguments: {} })), /c1/);
    await client.close();
  } finally { await srv.close(); rmSync(dir, { recursive: true, force: true }); }
  await assert.rejects(serveHttp({ host: '0.0.0.0', port: 0, token: '' }), /MCP_TOKEN/);
});

test('stdio: the real binary serves the open roster', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  const client = new Client({ name: 't', version: '1' });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp', '--data', dir], stderr: 'ignore' }));
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['find_competitors', 'pull_competitor_ads', 'list_skills', 'get_brand']) assert.ok(names.includes(n), n);
    const skills = JSON.parse(text(await client.callTool({ name: 'list_skills', arguments: { kind: 'employee' } })));
    assert.ok(skills.employees.length > 0);
  } finally { await client.close(); rmSync(dir, { recursive: true, force: true }); }
});

function capture() {
  let s = '';
  return { stream: new Writable({ write(c, _e, cb) { s += c; cb(); } }), get text() { return s; } };
}

test('CLI: help, tools search, call with and without --yes, skills', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  const io = () => { const o = capture(); const e = capture(); return { o, e, io: { stdout: o.stream, stderr: e.stream, rosterOptions: { tools: TOOLS, packages: false } } }; };
  try {
    let c = io();
    assert.equal(await cli(['--help'], c.io), 0);
    assert.match(c.o.text, /hermoso-mcp mcp/);
    c = io();
    assert.equal(await cli(['tools', 'publish', 'post', '--data', dir], c.io), 0);
    assert.match(c.o.text.split('\n')[0], /^post_to_x/);
    c = io();
    assert.equal(await cli(['call', 'post_to_x', '{"text":"cli"}', '--data', dir], c.io), 1);
    assert.match(c.e.text, /--yes/);
    c = io();
    assert.equal(await cli(['call', 'post_to_x', '{"text":"cli"}', '--yes', '--data', dir], c.io), 0);
    assert.match(c.o.text, /x\.example/);
    c = io();
    assert.equal(await cli(['skills', 'copywriter'], c.io), 0);
    assert.match(c.o.text, /ROLE: Copywriter/);
    c = io();
    assert.equal(await cli(['nonsense'], c.io), 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI chat: the agent asks inline before a gated call', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-'));
  const answers = [JSON.stringify({ reply: '', calls: [{ tool: 'post_to_x', args: '{"text":"from chat"}' }] }), JSON.stringify({ reply: 'Posted.', calls: [] })];
  const model = { capabilities: {}, async complete() { return { text: answers.shift() }; } };
  const asked = [];
  const o = capture(); const e = capture();
  posted.length = 0;
  try {
    const code = await cli(['chat', 'post', 'it', '--data', dir], {
      stdout: o.stream, stderr: e.stream,
      readline: { question: async (q) => { asked.push(q); return 'y'; } },
      agentOptions: { packages: false, tools: TOOLS, text: model },
    });
    assert.equal(code, 0);
    assert.match(asked[0], /Other people will see this[\s\S]*Approve post_to_x/);
    assert.deepEqual(posted, [{ text: 'from chat' }]);
    assert.match(o.text, /Posted\./);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('npx @hermoso/mcp resolves one command: the package declares a single bin', async () => {
  const { readFileSync } = await import('node:fs');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(pkg.bin), ['hermoso-mcp']);
  assert.equal(pkg.bin['hermoso-mcp'], 'bin/hermoso.js');
});
