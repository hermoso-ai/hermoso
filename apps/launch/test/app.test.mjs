import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { createBuilder } = await import('../server.mjs');

const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const via = (port, host, p, { method = 'GET', body = null, headers = {} } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host, ...headers, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b, headers: res.headers })); });
  req.on('error', reject); if (body) req.write(JSON.stringify(body)); req.end();
});
const sse = async (res) => (await res.text()).split('\n\n').filter(Boolean).map((p) => JSON.parse(p.replace(/^data: /, '')));

const INDEX = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Standup board for small teams</title><meta name="description" content="Post what you did today and see what your team did, live."><link rel="stylesheet" href="/style.css"></head><body><h1>Standup</h1><form id="post"><input name="text" aria-label="What did you do today?" required><button>Post</button></form><ul id="posts"></ul><script src="/board.js"></script></body></html>';
const WORKER = `const json = (s, b) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
export default {
  async fetch(request, env) {
    const uid = request.headers.get('x-hermoso-user-id'), email = request.headers.get('x-hermoso-user-email');
    if (!uid) return json(401, { ok: false, error: 'Please sign in.' });
    await env.DB.exec('CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, text TEXT, at INTEGER)');
    if (request.method === 'POST') { const b = await request.json(); await env.DB.prepare('INSERT INTO posts (email, text, at) VALUES (?, ?, ?)').bind(email, String(b.text || '').slice(0, 500), Date.now()).run(); return json(200, { ok: true }); }
    const r = await env.DB.prepare('SELECT email, text FROM posts ORDER BY id DESC LIMIT 50').all();
    return json(200, { ok: true, posts: r.results });
  },
};
`;
const call = (id, name, input) => ({ id, name, input });
function scripted() {
  const steps = [
    () => ({ text: 'A board with accounts and a posts API.', toolCalls: [call('1', 'write_file', { path: 'index.html', content: INDEX }), call('2', 'write_file', { path: 'style.css', content: 'body{font:16px system-ui;margin:2rem}' }), call('3', 'write_file', { path: 'board.js', content: "fetch('/api/posts').then(function(r){return r.json();}).then(function(j){(j.posts||[]).forEach(function(p){var li=document.createElement('li');li.textContent=p.email+': '+p.text;document.getElementById('posts').appendChild(li);});});\n" }), call('4', 'write_file', { path: 'functions/_worker.js', content: WORKER }), call('5', 'write_file', { path: 'hermoso.json', content: '{"api":["/api/"]}' }), call('6', 'check', {})] }),
    (req) => { assert.match(req.messages.at(-1).content, /CHECK PASSED/); return { toolCalls: [call('7', 'http', { method: 'POST', path: '/_hermoso/auth/signup', json: { email: 'lead@example.com', password: 'standup-123' } }), call('8', 'http', { method: 'POST', path: '/api/posts', json: { text: 'Shipped the board' } }), call('9', 'http', { path: '/api/posts' })] }; },
    (req) => { assert.match(req.messages.at(-1).content, /Shipped the board/); return { toolCalls: [call('10', 'finish', { summary: 'Built a standup board: sign in, post, and see the team’s posts.' })] }; },
    () => ({ toolCalls: [call('11', 'edit_file', { path: 'index.html', edits: [{ old: '<h1>Standup</h1>', new: '<h1>Team standup</h1><p>Post once a day.</p>' }] }), call('12', 'finish', { summary: 'Renamed the heading and added a line of guidance.' })] }),
  ];
  let i = 0;
  return { text: { complete: async (req) => steps[i++](req) } };
}

test('chat builds an app live, follow-ups edit it, and Deploy to Hermoso publishes it', async () => {
  const published = [];
  const hosted = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    published.push({ url: req.url, auth: req.headers.authorization, body: b ? JSON.parse(b) : null });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: { ok: true, page: { slug: 'team-standup-board', liveUrl: 'https://team-standup-board.example/', latestVersion: 1 } } }));
  });
  await new Promise((r) => hosted.listen(0, r));
  const env = { HERMOSO_API_KEY: 'hk_test', HERMOSO_API_BASE: `http://127.0.0.1:${hosted.address().port}` };
  const previewPort = await freePort();
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'launch-app-'));
  const builder = await createBuilder({ port: 0, previewPort, dataDir, env, sessionOptions: { providers: scripted(), hooks: {}, fetch: async () => null } });
  const { port } = await builder.listen();
  const base = `http://127.0.0.1:${port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const ui = await (await fetch(base + '/')).text();
    assert.match(ui, /What do you want to build\?/);
    assert.match(await (await fetch(base + '/app.js')).text(), /\/api\/chat/);
    const t = await (await fetch(base + '/api/targets')).json();
    assert.equal(t.default, 'hermoso');
    assert.equal(t.agent, 'configured');

    const ev = await sse(await post('/api/chat', { message: 'Team standup board: sign in, post what you did today, see everyone’s posts.' }));
    assert.equal(ev[0].type, 'project');
    const slug = ev[0].slug;
    assert.equal(slug, 'team-standup-board');
    assert.ok(ev.some((e) => e.type === 'file' && e.path === 'functions/_worker.js'));
    assert.ok(ev.some((e) => e.type === 'check' && e.status === 'passed'));
    assert.ok(ev.some((e) => e.type === 'http' && e.path === '/api/posts' && e.status === 200));
    const done = ev.at(-1);
    assert.equal(done.type, 'done');
    assert.equal(done.ok, true);
    assert.match(done.reply, /standup board/);

    const host = `${slug}.localhost:${previewPort}`;
    assert.match((await via(previewPort, host, '/')).body, /<h1>Standup<\/h1>/);
    const su = await via(previewPort, host, '/_hermoso/auth/signup', { method: 'POST', body: { email: 'dev@example.com', password: 'standup-456' } });
    const cookie = su.headers['set-cookie'][0].split(';')[0];
    const posts = JSON.parse((await via(previewPort, host, '/api/posts', { headers: { cookie } })).body);
    assert.deepEqual(posts.posts.map((p) => p.text), ['Shipped the board']);

    const ev2 = await sse(await post('/api/chat', { slug, message: 'Call it Team standup and add a line of guidance.' }));
    assert.ok(ev2.some((e) => e.type === 'file' && e.action === 'edit' && e.path === 'index.html' && e.added === 1));
    assert.match((await via(previewPort, host, '/')).body, /Team standup/);

    const proj = await (await fetch(`${base}/api/projects/${slug}`)).json();
    assert.ok(proj.files.some((f) => f.path === 'functions/_worker.js'));
    assert.equal(proj.history.length, 4);
    const css = await (await fetch(`${base}/api/projects/${slug}/file?path=style.css`)).json();
    assert.match(css.content, /system-ui/);
    const saved = await (await post(`/api/projects/${slug}/file`, { path: 'style.css', content: 'body{font:18px system-ui;margin:2rem}' })).json();
    assert.equal(saved.ok, true);
    assert.match((await via(previewPort, host, '/style.css')).body, /18px/);

    await (await post('/api/undo', { slug })).json();
    assert.match((await via(previewPort, host, '/')).body, /<h1>Standup<\/h1>/);

    const dep = await (await post('/api/deploy', { slug })).json();
    assert.equal(dep.target, 'hermoso', JSON.stringify(dep));
    assert.equal(dep.url, 'https://team-standup-board.example/');
    assert.equal(published[0].url, '/api/pages');
    assert.equal(published[0].auth, 'Bearer hk_test');
    const sent = Object.fromEntries(published[0].body.files.map((f) => [f.path, f.content]));
    assert.equal(sent['functions/_worker.js'], WORKER);
    assert.ok(!sent['index.html'].includes('hermoso:begin'));
    const bad = await post('/api/deploy', { slug, target: 'vercel' });
    assert.equal(bad.status, 400);

    const tpl = await (await post('/api/projects/template', { prompt: 'A bakery in Lisbon called Pão Bom', kind: 'landing' })).json();
    assert.equal(tpl.slug, 'pao-bom');
    assert.equal((await via(previewPort, `pao-bom.localhost:${previewPort}`, '/')).status, 200);
  } finally {
    await builder.close();
    await new Promise((r) => hosted.close(r));
  }
});

test('the builder runs on the user\'s own key: none set means no model (never hosted), and Settings adds one', async () => {
  const previewPort = await freePort();
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'launch-byo-'));
  const builder = await createBuilder({ port: 0, previewPort, dataDir, env: { HERMOSO_API_KEY: 'hk_test_only_for_deploy' } });
  const { port } = await builder.listen();
  const base = `http://127.0.0.1:${port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const t = await (await fetch(base + '/api/targets')).json();
    assert.equal(t.agent, null, 'a Hermoso key alone never runs the builder model');
    const r = await post('/api/chat', { message: 'A bakery site' });
    assert.equal(r.status, 400);
    const err = (await r.json()).error;
    assert.match(err, /Settings/); assert.match(err, /MCP/);
    assert.equal((await post('/api/settings', { provider: 'someone-else', apiKey: 'x'.repeat(20) })).status, 400);
    const st = await (await post('/api/settings', { provider: 'anthropic', apiKey: 'test-key-not-real-0001', model: 'claude-test' })).json();
    assert.deepEqual([st.provider, st.source, st.hasKey, st.model], ['anthropic', 'settings', true, 'claude-test']);
    const shown = await (await fetch(base + '/api/settings')).text();
    assert.ok(!shown.includes('test-key-not-real-0001'), 'the key is never sent back');
    assert.equal((await (await fetch(base + '/api/targets')).json()).agent, 'anthropic');
    const mode = (await fsp.stat(path.join(dataDir, 'settings.json'))).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally { await builder.close(); }
});
