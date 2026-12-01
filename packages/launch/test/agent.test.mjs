import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createBuildSession } from '../src/agent/session.mjs';
import { createLocalRuntime, sqliteD1, fileKV } from '../src/dev/runtime.mjs';
import { generateSite } from '../src/generator/generate.mjs';
import { buildCloudflareProject } from '../src/deploy/cloudflare.mjs';
import { dirBucket } from '../src/store.mjs';
import { contentTypeFor } from '../src/site.mjs';
import { syntaxCheck, pageRefs } from '../src/agent/checks.mjs';

const tmp = (p = 'launch-agent-') => fsp.mkdtemp(path.join(os.tmpdir(), p));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000050001a5f645400000000049454e44ae426082', 'hex');

const page = (title, body, scripts = []) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Pawsome Walks</title>
<meta name="description" content="Book a dog walk in Austin in under a minute: pick a day and a slot, and we take it from there.">
<link rel="stylesheet" href="/css/site.css">
</head>
<body>
<header><a class="brand" href="/">Pawsome Walks</a><nav><a href="/book">Book a walk</a><a href="/dashboard">My walks</a></nav></header>
<main>
${body}
</main>
${scripts.map((s) => `<script src="${s}"></script>`).join('\n')}
</body>
</html>
`;
const APP = {
  'index.html': page('Dog walks in Austin', `<h1>Happy dogs, every day</h1>
<p>Thirty-minute walks around your block, morning or afternoon.</p>
<img src="/img/hero.png" alt="A dog on a leash in a park" width="800" height="600">
<a class="btn" href="/book">Book a walk</a>
<form data-hermoso-lead data-success="Thanks! We will be in touch."><label>Email <input type="email" name="email" required></label><button>Get updates</button></form>`, ['/js/nav.js']),
  'book.html': page('Book a walk', `<h1>Book a walk</h1>
<section id="auth"><h2>Sign in or create an account</h2>
<form id="auth-form"><label>Email <input type="email" name="email" required autocomplete="email"></label>
<label>Password <input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
<button name="mode" value="login">Sign in</button> <button name="mode" value="signup">Create account</button></form>
<p id="auth-msg" role="status"></p></section>
<section id="booking" hidden><h2>Your walk</h2>
<form id="book-form"><label>Dog's name <input name="dog" required maxlength="60"></label>
<label>Day <input type="date" name="day" required></label>
<label>Slot <select name="slot"><option value="morning">Morning</option><option value="afternoon">Afternoon</option></select></label>
<button>Book</button></form><p id="book-msg" role="status"></p></section>`, ['/js/nav.js', '/js/book.js']),
  'dashboard.html': page('My walks', `<h1>My walks</h1><ul id="walks"></ul><p id="msg" role="status"></p>`, ['/js/nav.js', '/js/dashboard.js']),
  '404.html': page('Not found', '<h1>Page not found</h1><p><a href="/">Back home</a></p>'),
  'css/site.css': `*{box-sizing:border-box}body{margin:0;font:17px/1.6 system-ui,sans-serif;color:#1a1a1a;background:#fffdf8}
header{display:flex;justify-content:space-between;align-items:center;padding:16px 20px}header nav a{margin-left:16px}
main{max-width:860px;margin:0 auto;padding:0 20px 60px}img{max-width:100%;height:auto;border-radius:12px}
.btn,button{background:#b45309;color:#fff;border:0;border-radius:8px;padding:10px 16px;font:inherit;cursor:pointer;text-decoration:none;display:inline-block}
label{display:block;margin:10px 0}input,select{font:inherit;padding:8px;border:1px solid #ccc;border-radius:6px;width:100%;max-width:360px}
:focus-visible{outline:3px solid #2563eb;outline-offset:2px}
`,
  'js/nav.js': `(function(){var here=location.pathname;document.querySelectorAll('header nav a').forEach(function(a){if(a.getAttribute('href')===here)a.setAttribute('aria-current','page');});})();\n`,
  'js/book.js': `(function(){
  function api(path,body){return fetch(path,{method:body?'POST':'GET',headers:{'content-type':'application/json'},credentials:'same-origin',body:body?JSON.stringify(body):undefined}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Something went wrong');return j;});});}
  function signedIn(){document.getElementById('auth').hidden=true;document.getElementById('booking').hidden=false;}
  api('/_hermoso/auth/me').then(function(j){if(j.user)signedIn();});
  var mode='login';document.querySelectorAll('#auth-form button').forEach(function(b){b.addEventListener('click',function(){mode=b.value;});});
  document.getElementById('auth-form').addEventListener('submit',function(e){e.preventDefault();var f=e.target;
    api('/_hermoso/auth/'+mode,{email:f.email.value,password:f.password.value}).then(signedIn).catch(function(err){document.getElementById('auth-msg').textContent=err.message;});});
  document.getElementById('book-form').addEventListener('submit',function(e){e.preventDefault();var f=e.target;
    api('/api/bookings',{dog:f.dog.value,day:f.day.value,slot:f.slot.value}).then(function(){location.href='/dashboard';}).catch(function(err){document.getElementById('book-msg').textContent=err.message;});});
})();\n`,
  'functions/_worker.js': `const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const SLOTS = ['morning', 'afternoon'];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const uid = request.headers.get('x-hermoso-user-id');
    const email = request.headers.get('x-hermoso-user-email');
    if (url.pathname === '/api/health') return json(200, { ok: true });
    if (!uid) return json(401, { ok: false, error: 'Please sign in.' });
    if (url.pathname === '/api/bookings' && request.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, dog, day, slot FROM bookings WHERE user_id = ? ORDER BY day, id').bind(uid).all();
      return json(200, { ok: true, bookings: r.results });
    }
    if (url.pathname === '/api/bookings' && request.method === 'POST') {
      const b = await request.json().catch(() => ({}));
      const dog = String(b.dog || '').trim().slice(0, 60), day = String(b.day || ''), slot = String(b.slot || '');
      if (!dog || !/^\\d{4}-\\d{2}-\\d{2}$/.test(day) || !SLOTS.includes(slot)) return json(400, { ok: false, error: 'Give the dog name, a day (YYYY-MM-DD) and a slot.' });
      const r = await env.DB.prepare('INSERT INTO bookings (user_id, dog, day, slot, created) VALUES (?, ?, ?, ?, ?)').bind(uid, dog, day, slot, Date.now()).run();
      if (env.EMAIL) await env.EMAIL.send({ to: email, template: 'booking', data: { dog, day, slot } });
      return json(200, { ok: true, id: r.meta.last_row_id });
    }
    const m = /^\\/api\\/bookings\\/(\\d+)$/.exec(url.pathname);
    if (m && request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM bookings WHERE id = ? AND user_id = ?').bind(Number(m[1]), uid).run();
      return json(200, { ok: true });
    }
    return json(404, { ok: false, error: 'Not found.' });
  },
};
`,
  'emails/booking.html': `<!doctype html><html><head><meta charset="utf-8"><title>Your walk for {{dog}} is booked</title></head><body><p>{{dog}} is booked for a {{slot}} walk on {{day}}.</p></body></html>\n`,
  'hermoso.json': `{ "api": ["/api/"] }\n`,
};
const DASHBOARD_JS = `(function(){
  var list=document.getElementById('walks'),msg=document.getElementById('msg');
  function load(){fetch('/api/bookings',{credentials:'same-origin'}).then(function(r){return r.json();}).then(function(j){
    if(!j.ok){msg.innerHTML='<a href="/book">Sign in</a> to see your walks.';return;}
    list.innerHTML='';j.bookings.forEach(function(b){var li=document.createElement('li');li.textContent=b.dog+': '+b.day+' ('+b.slot+')';list.appendChild(li);});
    if(!j.bookings.length)msg.textContent='No walks booked yet.';});}
  load();
})();\n`;
const TABLE_FIX = {
  old: "    if (!uid) return json(401, { ok: false, error: 'Please sign in.' });\n",
  new: "    if (!uid) return json(401, { ok: false, error: 'Please sign in.' });\n    await env.DB.prepare('CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, dog TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL, created INTEGER NOT NULL)').run();\n",
};

/** A text model that follows a script: each step sees the request (so it can assert on what came back) and answers. */
function scriptedModel(steps) {
  const calls = [];
  let i = 0;
  return {
    calls,
    text: { async complete(req) {
      calls.push(req);
      const step = steps[i++];
      if (!step) throw new Error(`the script ran out at model call ${i}`);
      return step(req);
    } },
    image: { async generate(req) { calls.push({ image: req }); return { kind: 'image', url: null, data: PNG, mimeType: 'image/png' }; } },
  };
}
let n = 0;
const tc = (name, input) => ({ id: `t${++n}`, name, input });
const lastTools = (req) => req.messages.filter((m) => m.role === 'tool');
const lastToolText = (req) => lastTools(req).at(-1)?.content || '';
const toolResults = (req, k) => lastTools(req).slice(-k).map((m) => m.content);

test('the agent writes a multi-file app with server code, runs it, finds its bugs, fixes them with diffs, and keeps going on follow-ups', async () => {
  const dir = await tmp();
  const rt = createLocalRuntime({ dir, port: 8790 });
  const holds = [];
  const model = scriptedModel([
    (req) => {
      assert.match(req.system, /functions\/_worker\.js, ONE self-contained ES module/);
      assert.ok(req.tools.some((t) => t.name === 'edit_file') && req.tools.some((t) => t.name === 'http'));
      assert.match(req.messages.at(-1).content, /Build this:\nA booking app for a dog-walking service/);
      return { text: 'Plan: landing page, booking page with accounts, a dashboard, and a bookings API on the site database.', toolCalls: [...Object.entries(APP).map(([p, c]) => tc('write_file', { path: p, content: c })), tc('generate_image', { path: 'img/hero.png', prompt: 'a happy dog on a leash in a sunny Austin park', aspect: '4:3' })] };
    },
    (req) => { assert.match(lastToolText(req), /Saved img\/hero\.png/); return { text: '', toolCalls: [tc('check', {})] }; },
    (req) => {
      const rep = lastToolText(req);
      assert.match(rep, /CHECK FAILED/);
      assert.match(rep, /dashboard\.html loads \/js\/dashboard\.js, which answers 404/);
      return { text: 'The dashboard script is missing; adding it, then testing the API.', toolCalls: [tc('write_file', { path: 'js/dashboard.js', content: DASHBOARD_JS }), tc('check', {}), tc('http', { method: 'POST', path: '/_hermoso/auth/signup', json: { email: 'owner@example.com', password: 'walkies-123' }, fresh: true }), tc('http', { method: 'POST', path: '/api/bookings', json: { dog: 'Biscuit', day: '2027-03-14', slot: 'morning' } })] };
    },
    (req) => {
      const [chk, signup, book] = toolResults(req, 3);
      assert.match(chk, /CHECK PASSED/);
      assert.match(signup, /^HTTP 200/);
      assert.match(book, /^HTTP 500/);
      return { text: 'The bookings API fails. Reading the server code.', toolCalls: [tc('read_file', { path: 'functions/_worker.js' }), tc('check', {})] };
    },
    (req) => {
      const [src, chk] = toolResults(req, 2);
      assert.match(src, /INSERT INTO bookings/);
      assert.match(chk, /CHECK PASSED|server code error/);
      return { text: 'The table is never created. Adding CREATE TABLE IF NOT EXISTS.', toolCalls: [tc('edit_file', { path: 'functions/_worker.js', edits: [TABLE_FIX] }), tc('http', { method: 'POST', path: '/api/bookings', json: { dog: 'Biscuit', day: '2027-03-14', slot: 'morning' } }), tc('http', { method: 'GET', path: '/api/bookings' }), tc('http', { method: 'POST', path: '/api/bookings', json: { dog: '', day: 'soon', slot: 'night' } }), tc('http', { method: 'GET', path: '/api/bookings', fresh: true })] };
    },
    (req) => {
      const [edit, book, list, invalid, anon] = toolResults(req, 5);
      assert.match(edit, /Edited functions\/_worker\.js \(\+1 −0 lines\)/);
      assert.match(book, /^HTTP 200[\s\S]*"ok":true/);
      assert.match(list, /"dog":"Biscuit"/);
      assert.match(invalid, /^HTTP 400/);
      assert.match(anon, /^HTTP 401/);
      return { text: '', toolCalls: [tc('check', {}), tc('finish', { summary: 'Built Pawsome Walks: a landing page with a sign-up form, booking with accounts, a dashboard of your walks, and a bookings API with a confirmation email.' })] };
    },
    (req) => {
      const msg = req.messages.at(-1).content;
      assert.match(msg, /^Change request:\nAdd a pricing page/);
      assert.match(msg, /- functions\/_worker\.js/);
      assert.ok(req.messages.some((m) => m.role === 'assistant' && /Built Pawsome Walks/.test(m.content)), 'earlier turns are remembered as a summary');
      return { text: '', toolCalls: [
        tc('write_file', { path: 'pricing.html', content: page('Pricing', '<h1>Pricing</h1><p>A 30-minute walk is $25.</p><a class="btn" href="/book">Book a walk</a>', ['/js/nav.js']) }),
        tc('edit_file', { path: 'index.html', edits: [{ old: '<a href="/dashboard">My walks</a>', new: '<a href="/pricing">Pricing</a><a href="/dashboard">My walks</a>' }] }),
        tc('edit_file', { path: 'book.html', edits: [{ old: 'this text is not in the file', new: 'x' }] }),
      ] };
    },
    (req) => {
      const [, idx, bad] = toolResults(req, 3);
      assert.match(idx, /Edited index\.html \(\+1 −1 lines\)/);
      assert.match(bad, /^Error: Edit 1 on book\.html: the "old" text was not found/);
      return { text: '', toolCalls: [tc('check', {}), tc('http', { path: '/pricing' }), tc('finish', { summary: 'Added a pricing page and linked it from the home page.' })] };
    },
  ]);

  const session = await createBuildSession({
    runtime: rt, slug: 'pawsome-walks', providers: model, fetch: async () => { throw new Error('no network in tests'); },
    hooks: { billing: { reserve: async (h) => { holds.push(h.op); return { ok: true, holdId: null }; }, settle: async () => {}, release: async () => {} }, abuse: { check: async () => ({ allow: true }) } },
  });
  const events = [];
  const t1 = await session.send('A booking app for a dog-walking service in Austin called Pawsome Walks: people sign up, book a morning or afternoon walk for their dog, and see their walks.', { onEvent: (e) => events.push(e) });
  assert.equal(t1.ok, true, t1.check.report);
  assert.match(t1.reply, /Built Pawsome Walks/);
  assert.equal(t1.steps, 6);
  assert.ok(holds.filter((h) => h === 'launch.agent.step').length === 6 && holds.includes('launch.image'), 'every model call and image goes through the billing hook');
  const changed = Object.fromEntries(t1.changes.map((c) => [c.path, c.kind]));
  assert.equal(changed['/functions/_worker.js'], 'create');
  assert.equal(changed['/js/dashboard.js'], 'create');
  assert.equal(changed['/img/hero.png'], 'create');
  assert.ok(events.some((e) => e.type === 'check' && e.status === 'failed') && events.some((e) => e.type === 'check' && e.status === 'passed'));
  assert.ok(events.some((e) => e.type === 'http' && e.status === 500) && events.at(-1).type === 'done');

  const get = (p, init) => rt.fetch('pawsome-walks', p, init);
  assert.match(await (await get('/')).text(), /Happy dogs, every day/);
  assert.equal((await get('/img/hero.png')).headers.get('content-type'), 'image/png');
  assert.equal((await get('/dashboard')).status, 200);
  assert.equal((await get('/functions/_worker.js')).status, 404);
  const su = await get('/_hermoso/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'second@example.com', password: 'another-pass' }) });
  const cookie = su.headers.get('set-cookie').split(';')[0];
  const post = await get('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ dog: 'Mochi', day: '2027-03-15', slot: 'afternoon' }) });
  assert.equal(post.status, 200);
  const mine = await (await get('/api/bookings', { headers: { cookie } })).json();
  assert.deepEqual(mine.bookings.map((b) => b.dog), ['Mochi'], 'each user sees only their own bookings');
  const outbox = (await fsp.readFile(path.join(rt.dataDir, 'outbox.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(outbox.some((m) => m.subject === 'Your walk for Mochi is booked'), 'the booking email renders from its template');

  const t2 = await session.send('Add a pricing page: a 30-minute walk is $25.');
  assert.equal(t2.ok, true, t2.check.report);
  assert.deepEqual(t2.changes.map((c) => [c.path, c.kind, c.removed]).sort(), [['/index.html', 'edit', 1], ['/pricing.html', 'create', 0]]);
  assert.equal(t2.changes.find((c) => c.path === '/index.html').added, 1, 'a one-line diff, not a rewrite');
  assert.equal((await get('/pricing')).status, 200);
  assert.match(await (await get('/')).text(), /href="\/pricing"/);
  assert.equal(session.history.length, 4);

  await session.undo();
  assert.equal((await get('/pricing')).status, 404);
  assert.ok(!session.project.has('pricing.html'));

  const proj = await buildCloudflareProject({ slug: 'pawsome-walks', input: { files: session.project.toFiles() }, outDir: path.join(await tmp(), 'cf'), ids: { d1Id: 'x', kvId: 'y', bucket: 'z' } });
  const mod = await import(pathToFileURL(path.join(proj.dir, 'worker.mjs')).href);
  const data = await tmp();
  const env = {
    ASSETS: { fetch: async (r) => { const p = new URL(r.url).pathname; try { return new Response(await fsp.readFile(path.join(proj.dir, 'public', ...p.slice(1).split('/'))), { headers: { 'content-type': contentTypeFor(p) || 'application/octet-stream' } }); } catch { return new Response('', { status: 404 }); } } },
    DB: await sqliteD1(path.join(data, 'db.sqlite')), KV: fileKV(path.join(data, 'kv.json')), FILES: dirBucket(path.join(data, 'r2')),
  };
  const cf = (p, init) => mod.default.fetch(new Request(`https://walks.example${p}`, init), env, { waitUntil() {} });
  const s2 = await cf('/_hermoso/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'cf@example.com', password: 'cloudflare-1' }) });
  const c2 = s2.headers.get('set-cookie').split(';')[0];
  assert.equal((await cf('/api/bookings', { method: 'POST', headers: { 'content-type': 'application/json', cookie: c2 }, body: JSON.stringify({ dog: 'Rex', day: '2027-04-01', slot: 'morning' }) })).status, 200);
  assert.deepEqual((await (await cf('/api/bookings', { headers: { cookie: c2 } })).json()).bookings.map((b) => b.dog), ['Rex']);
  env.DB.close();
  await rt.close();
});

test('a text-only model drives the same tools through the JSON protocol, and finish is refused while the check fails', async () => {
  const rt = createLocalRuntime({ dir: await tmp(), port: 8791 });
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Countdown to launch day</title><meta name="description" content="A countdown to our launch day, with a reminder sign-up."></head><body><h1>Launch day</h1><p id="left"></p><script src="/app.js"></script></body></html>';
  const model = scriptedModel([
    () => ({ text: JSON.stringify({ say: 'Writing the page.', actions: [{ tool: 'write_file', input: { path: 'index.html', content: html } }, { tool: 'finish', input: { summary: 'Done.' } }] }) }),
    (req) => {
      const last = req.messages.at(-1);
      assert.equal(last.role, 'user');
      assert.match(last.content, /\[2\] finish: Not finished: the check fails[\s\S]*loads \/app\.js, which answers 404/);
      return { text: '```json\n' + JSON.stringify({ actions: [{ tool: 'write_file', input: { path: 'app.js', content: 'document.getElementById("left").textContent = "Soon.";\n' } }, { tool: 'write_file', input: { path: 'broken.js', content: 'function ( {' } }, { tool: 'check', input: {} }] }) + '\n```' };
    },
    (req) => {
      assert.match(req.messages.at(-1).content, /broken\.js does not parse/);
      return { text: JSON.stringify({ actions: [{ tool: 'delete_file', input: { path: 'broken.js' } }] }) };
    },
    () => ({ text: 'All set: a countdown page.' }),
  ]);
  const session = await createBuildSession({ runtime: rt, slug: 'launch-day', providers: model, hooks: {}, hosted: {}, fetch: async () => null });
  const r = await session.send('A countdown page for our launch day.');
  assert.equal(r.ok, true, r.check.report);
  assert.equal(r.reply, 'All set: a countdown page.');
  assert.deepEqual(session.project.paths(), ['/app.js', '/index.html']);
  assert.ok(!model.calls[0].messages.some((m) => m.role === 'tool'), 'no native tool messages in protocol mode');
  await rt.close();
});

test('generateSite uses the agent by default and templates only on request; checks catch broken scripts and refs', async () => {
  const model = scriptedModel([
    (req) => {
      const listing = req.messages.at(-1).content;
      assert.match(listing, /- index\.html/, 'a starter kind gives the agent template files to begin from');
      assert.match(listing, /starts from the "waitlist" starter/);
      return { toolCalls: [{ id: 'a', name: 'edit_file', input: { path: 'index.html', edits: [{ old: '<h1>', new: '<h1 class="big">' }] } }, { id: 'b', name: 'finish', input: { summary: 'Tuned the starter.' } }] };
    },
  ]);
  const g = await generateSite({ prompt: 'A waitlist for a calm budgeting app called Penny', kind: 'waitlist', providers: model, hooks: {}, hosted: {}, fetch: async () => null });
  assert.equal(g.ok, true);
  assert.equal(g.reply, 'Tuned the starter.');
  assert.match(g.files.find((f) => f.path === 'index.html').content, /<h1 class="big">/);
  const t = await generateSite({ prompt: 'x', offline: true });
  assert.ok(t.spec && t.files.length);
  await assert.rejects(generateSite({ prompt: 'x', providers: {}, hooks: {}, hosted: {}, fetch: async () => null }), /No text model/);

  assert.equal(await syntaxCheck('export default { fetch() { return 1; } };'), null);
  assert.match(await syntaxCheck('const = 1;'), /SyntaxError/);
  assert.deepEqual(pageRefs('<link rel="stylesheet" href="css/a.css"><script src="https://cdn.example/x.js"></script><img src="../img/b.png"><a href="/about">x</a><a href="#top">t</a>', '/blog/post.html'), { assets: ['/img/b.png', '/blog/css/a.css'], links: ['/about'] });
});
