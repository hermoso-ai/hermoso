import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools } from '../src/index.mjs';

const WORKER = `export default { async fetch(request) { const u = request.headers.get('x-hermoso-user-email'); return new Response(JSON.stringify({ ok: true, user: u }), { headers: { 'content-type': 'application/json' } }); } };\n`;

test('the tools load in the shared shape; deploy is gated, file work is not', () => {
  const tools = getTools({ dir: path.join(os.tmpdir(), 'launch-shape') });
  const { tools: norm, duplicates } = normalizeTools(tools, { group: 'launch' });
  assert.deepEqual(duplicates, []);
  const by = Object.fromEntries(norm.map((t) => [t.name, t]));
  for (const n of ['launch_guide', 'launch_create_project', 'launch_write_file', 'launch_edit_file', 'launch_check', 'launch_http', 'deploy_site']) assert.ok(by[n], n);
  assert.equal(classifyCall(by.deploy_site, { slug: 'x' }).kind, 'outward');
  assert.equal(classifyCall(by.launch_write_file, {}).gated, false);
  assert.equal(classifyCall(by.launch_delete_file, {}).gated, false);
  assert.equal(classifyCall(by.launch_read_file, {}).kind, 'read');
});

test('an outside agent writes an app with server code, checks it, signs up over http and deploys to Hermoso', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'launch-tools-'));
  const deployed = [];
  const t = Object.fromEntries(getTools({ dir, deployImpl: async (o) => { deployed.push(o); return { target: o.target, url: `https://${o.slug}.example.com` }; } }).map((x) => [x.name, x]));
  assert.match((await t.launch_guide.run({})).guide, /RUNTIME/);
  await t.launch_create_project.run({ slug: 'team-board' });
  await assert.rejects(t.launch_create_project.run({ slug: 'team-board' }), /already exists/);
  await t.launch_write_file.run({ slug: 'team-board', path: 'index.html', content: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Team board</title><meta name="description" content="A board"></head><body><h1>Board</h1></body></html>' });
  await t.launch_write_file.run({ slug: 'team-board', path: 'functions/_worker.js', content: WORKER });
  await t.launch_write_file.run({ slug: 'team-board', path: 'hermoso.json', content: '{"api":["/api/"]}' });
  await t.launch_edit_file.run({ slug: 'team-board', path: 'index.html', edits: [{ old: '<h1>Board</h1>', new: '<h1>Team board</h1>' }] });
  assert.match(await fsp.readFile(path.join(dir, 'projects', 'team-board', 'index.html'), 'utf8'), /Team board<\/h1>/, 'a project is a plain folder');
  const c = await t.launch_check.run({ slug: 'team-board' });
  assert.equal(c.ok, true, c.report);
  const s = await t.launch_http.run({ slug: 'team-board', method: 'POST', path: '/_hermoso/auth/signup', json: { email: 'lead@example.com', password: 'board-12345' } });
  assert.ok(s.status < 400, s.body);
  const me = await t.launch_http.run({ slug: 'team-board', path: '/api/me' });
  assert.match(me.body, /lead@example\.com/, 'the cookie from sign-up is kept for the next call');
  await t.launch_delete_file.run({ slug: 'team-board', path: 'hermoso.json' });
  assert.equal((await t.launch_list_files.run({ slug: 'team-board' })).files.some((f) => f.path === 'hermoso.json'), false);
  const d = await t.deploy_site.run({ slug: 'team-board' });
  assert.equal(d.target, 'hermoso', 'Deploy to Hermoso is the default');
  assert.equal(deployed[0].input.files.length, 2);
});
