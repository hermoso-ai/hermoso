import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { deploy, DEFAULT_TARGET, targetStatus } from '../src/deploy/index.mjs';
import { buildCloudflareProject, provisionCloudflare, deployToCloudflare, wranglerToml, needsOf } from '../src/deploy/cloudflare.mjs';
import { vercelFiles, vercelConfig } from '../src/deploy/vercel.mjs';
import { hostedCaller } from '../src/context.mjs';
import { buildSite } from '../src/build.mjs';
import { generateSite } from '../src/generator/generate.mjs';
import { sqliteD1, fileKV } from '../src/dev/runtime.mjs';
import { dirBucket } from '../src/store.mjs';
import { contentTypeFor } from '../src/site.mjs';

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'launch-deploy-'));
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SITE = { files: [{ path: 'index.html', content: '<!doctype html><html><head><title>Hello</title></head><body><form data-hermoso-lead><input name="email"></form></body></html>' }, { path: 'img/a.png', content: PNG_B64, encoding: 'base64' }, { path: '_redirects', content: '/old / 301\n/docs/* /help/:splat 302\n' }] };

test('hermoso is the default target', () => {
  assert.equal(DEFAULT_TARGET, 'hermoso');
  const st = targetStatus({ HERMOSO_API_KEY: 'k' });
  assert.equal(st.hermoso.ready, true);
  assert.equal(st.hermoso.default, true);
  assert.deepEqual(st.cloudflare.missing, ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']);
});

test('deploy to Hermoso posts the site to the hosted API and connects the domain and secrets', async () => {
  const calls = [];
  const hosted = { request: async (method, p, { body } = {}) => {
    calls.push({ method, p, body });
    if (p === '/api/pages') return { ok: true, created: true, page: { slug: 'hello-site', liveUrl: 'https://hello-site.example/', previewUrl: 'https://hello-site--v1.example/', latestVersion: 1 }, note: 'Published.' };
    if (p.endsWith('/domains')) return { hostname: body.hostname, dns: [{ type: 'CNAME', name: body.hostname, content: 'sites.example' }] };
    return { ok: true };
  } };
  const r = await deploy({ slug: 'hello-site', input: SITE, domain: 'www.hello.com', secrets: { API_KEY: 'x' }, hosted, providers: {}, hooks: {}, fetch: async () => { throw new Error('no network'); } });
  assert.equal(r.target, 'hermoso');
  assert.equal(r.url, 'https://hello-site.example/');
  assert.equal(r.version, 1);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.p}`), ['POST /api/pages', 'POST /api/pages/hello-site/secrets', 'POST /api/pages/hello-site/domains']);
  const body = calls[0].body;
  assert.equal(body.slug, 'hello-site');
  assert.equal(body.live, true);
  const img = body.files.find((f) => f.path === 'img/a.png');
  assert.deepEqual(img, { path: 'img/a.png', content: PNG_B64, encoding: 'base64' });
  assert.ok(body.files.find((f) => f.path === 'index.html').content.includes('data-hermoso-lead'), 'files are sent as written (the host builds them)');
  assert.deepEqual(calls[1].body, { key: 'API_KEY', value: 'x' });
  assert.equal(r.domain.dns[0].type, 'CNAME');
});

test('without a core client the hosted call is a Bearer request that unwraps the data envelope', async () => {
  const seen = [];
  const call = hostedCaller(null, { apiKey: 'hk_123', baseUrl: 'https://api.example', fetch: async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify({ data: { page: { liveUrl: 'u' } } }), { status: 200 }); } });
  assert.deepEqual(await call('POST', '/api/pages', { a: 1 }), { page: { liveUrl: 'u' } });
  assert.equal(seen[0].url, 'https://api.example/api/pages');
  assert.equal(seen[0].init.headers.authorization, 'Bearer hk_123');
  const noKey = hostedCaller(null, { apiKey: '' });
  await assert.rejects(noKey('GET', '/api/pages'), /HERMOSO_API_KEY/);
  const err = hostedCaller(null, { apiKey: 'k', fetch: async () => new Response(JSON.stringify({ error: 'That name is taken.' }), { status: 409 }) });
  await assert.rejects(err('POST', '/api/pages', {}), /That name is taken/);
});

test('the Cloudflare project builds, and its generated Worker serves the site and runs the app backend', async () => {
  const g = await generateSite({ prompt: 'A reading list app called Shelf', kind: 'app', offline: true });
  const built = await buildSite({ files: g.files });
  const needs = needsOf(built);
  assert.deepEqual({ db: needs.db, kv: needs.kv, files: needs.files, rooms: needs.rooms }, { db: true, kv: true, files: true, rooms: true });
  const out = path.join(await tmp(), 'cf');
  const proj = await buildCloudflareProject({ slug: g.slug, built, outDir: out, ids: { d1Id: 'd1-uuid', kvId: 'kv-id', bucket: 'shelf' }, customDomains: ['www.shelf.example'] });
  const toml = await fsp.readFile(path.join(proj.dir, 'wrangler.toml'), 'utf8');
  for (const want of ['main = "worker.mjs"', 'run_worker_first = true', 'binding = "DB"', 'database_id = "d1-uuid"', 'id = "kv-id"', 'bucket_name = "shelf"', 'class_name = "HermosoRoom"', 'pattern = "www.shelf.example"', 'custom_domain = true']) assert.ok(toml.includes(want), want);
  const pub = await fsp.readdir(path.join(proj.dir, 'public'));
  assert.ok(pub.includes('index.html') && !pub.includes('functions') && !pub.includes('hermoso.json') && !pub.includes('emails'), 'server code, config and templates are not public assets');
  assert.ok((await fsp.readdir(path.join(proj.dir, 'hermoso-runtime'))).includes('worker.mjs'));

  const mod = await import(pathToFileURL(path.join(proj.dir, 'worker.mjs')).href);
  assert.equal(typeof mod.HermosoRoom, 'function');
  const data = await tmp();
  const outbox = [];
  const env = {
    ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; try { const b = await fsp.readFile(path.join(proj.dir, 'public', ...p.slice(1).split('/'))); return new Response(b, { headers: { 'content-type': contentTypeFor(p) || 'application/octet-stream' } }); } catch { return new Response('nope', { status: 404 }); } } },
    DB: await sqliteD1(path.join(data, 'db.sqlite')), KV: fileKV(path.join(data, 'kv.json')), FILES: dirBucket(path.join(data, 'r2')),
    EMAIL: { send: async (m) => { outbox.push(m); return { ok: true }; } }, MAIL_FROM: 'hello@example.com',
  };
  const w = mod.default;
  const get = (p, init = {}) => w.fetch(new Request(`https://www.shelf.example${p}`, init), env, { waitUntil() {} });
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /\/_hermoso\/forms\.js/);
  assert.equal((await get('/login')).status, 200, 'clean URLs resolve to .html assets');
  assert.equal((await get('/missing')).status, 404);
  assert.match(await (await get('/sitemap.xml')).text(), /https:\/\/www\.shelf\.example\//);
  const post = (p, body, cookie = '') => get(p, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const su = await post('/_hermoso/auth/signup', { email: 'reader@example.com', password: 'readreadread' });
  assert.equal(su.status, 200);
  const cookie = su.headers.get('set-cookie').split(';')[0];
  assert.equal((await post('/api/items', { title: 'Dune' }, cookie)).status, 200);
  assert.deepEqual((await (await get('/api/items', { headers: { cookie } })).json()).items.map((i) => i.title), ['Dune']);
  assert.equal((await post('/api/welcome', {}, cookie)).status, 200);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].subject, 'Welcome to Shelf');
  assert.equal(outbox[0].from.email, 'hello@example.com');
  const up = new FormData(); up.set('file', new Blob([Uint8Array.from(Buffer.from(PNG_B64, 'base64'))], { type: 'image/png' }), 'a.png');
  const ur = await get('/_hermoso/upload', { method: 'POST', body: up, headers: { cookie } });
  assert.equal(ur.status, 200);
  const key = (await ur.json()).key;
  assert.equal((await get(`/_hermoso/files/${key}`)).headers.get('content-type'), 'image/png');
  env.DB.close();
});

test('provisioning creates what is missing and reuses what exists; deploy runs wrangler with your token', async () => {
  const reqs = [];
  const fetchImpl = async (url, init = {}) => {
    reqs.push(`${init.method || 'GET'} ${new URL(url).pathname.replace(/^\/client\/v4\/accounts\/acc/, '')}`);
    const p = new URL(url).pathname;
    const ok = (result) => new Response(JSON.stringify({ success: true, result }), { status: 200 });
    if (p.endsWith('/d1/database') && init.method === 'POST') return ok({ uuid: 'new-d1' });
    if (p.endsWith('/d1/database')) return ok([]);
    if (p.endsWith('/storage/kv/namespaces') && init.method === 'POST') return ok({ id: 'new-kv' });
    if (p.endsWith('/storage/kv/namespaces')) return ok([{ id: 'old-kv', title: 'hello-site' }]);
    if (p.endsWith('/r2/buckets') && init.method === 'POST') return ok({});
    if (p.endsWith('/r2/buckets')) return ok({ buckets: [] });
    return new Response('{}', { status: 404 });
  };
  const ids = await provisionCloudflare({ accountId: 'acc', apiToken: 't', name: 'hello-site', needs: { db: true, kv: true, files: true }, fetchImpl });
  assert.deepEqual(ids, { d1Id: 'new-d1', d1Name: 'hello-site', kvId: 'old-kv', bucket: 'hello-site' });
  assert.ok(reqs.includes('POST /d1/database') && !reqs.includes('POST /storage/kv/namespaces') && reqs.includes('POST /r2/buckets'));

  const execs = [];
  const exec = async (cmd, args, opts) => { execs.push({ cmd, args, cwd: opts.cwd, token: opts.env.CLOUDFLARE_API_TOKEN, input: opts.input }); return { stdout: 'Uploaded hello-site\n  https://hello-site.acct.workers.dev\n' }; };
  const r = await deployToCloudflare({ slug: 'hello-site', input: SITE, outDir: path.join(await tmp(), 'p'), accountId: 'acc', apiToken: 't', secrets: { API_KEY: 'v' }, fetchImpl, exec });
  assert.equal(r.url, 'https://hello-site.acct.workers.dev');
  assert.deepEqual(execs.map((e) => e.args.slice(2).join(' ')), ['deploy', 'secret put API_KEY']);
  assert.equal(execs[0].token, 't');
  assert.equal(execs[1].input, 'v');
  await assert.rejects(provisionCloudflare({ name: 'x', needs: { db: true } }), /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(wranglerToml({ name: 'x', needs: { db: false, kv: false, files: false, rooms: false, email: false, crons: ['*/5 * * * *'] } }), /crons = \["\*\/5 \* \* \* \*"\]/);
});

test('Vercel gets static files, vercel.json redirects and a lead function; server code is refused', async () => {
  const built = await buildSite(SITE);
  const cfg = vercelConfig(built);
  assert.deepEqual(cfg.redirects, [{ source: '/old', destination: '/', statusCode: 301 }, { source: '/docs/:splat*', destination: '/help/:splat', statusCode: 302 }]);
  assert.deepEqual(cfg.rewrites[0], { source: '/_hermoso/lead', destination: '/api/hermoso-lead' });
  const { files, warnings } = await vercelFiles(built, { siteUrl: 'https://hello.example' });
  const names = files.map((f) => f.file);
  for (const want of ['index.html', 'img/a.png', '_hermoso/forms.js', 'robots.txt', 'sitemap.xml', 'api/hermoso-lead.mjs', 'api/_hermoso-runtime/leads.mjs', 'vercel.json']) assert.ok(names.includes(want), want);
  assert.ok(!names.includes('_redirects'));
  assert.ok(warnings.some((w) => /LEAD_WEBHOOK_URL/.test(w)));

  const dir = path.join(await tmp(), 'v');
  for (const f of files) { const p = path.join(dir, ...f.file.split('/')); await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, f.bytes); }
  const fn = await import(pathToFileURL(path.join(dir, 'api', 'hermoso-lead.mjs')).href);
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); };
  process.env.LEAD_WEBHOOK_URL = 'https://hooks.example/lead';
  try {
    const fd = new FormData(); fd.set('email', 'a@example.com');
    const res = await fn.POST(new Request('https://hello.example/_hermoso/lead', { method: 'POST', body: fd, headers: { accept: 'application/json' } }));
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(sent[0].url, 'https://hooks.example/lead');
    assert.equal(sent[0].body.email, 'a@example.com');
  } finally { globalThis.fetch = realFetch; delete process.env.LEAD_WEBHOOK_URL; }

  const app = await buildSite({ files: [...SITE.files, { path: 'functions/_worker.js', content: 'export default {}' }] });
  await assert.rejects(vercelFiles(app), /Workers runtime/);
  const partial = await vercelFiles(app, { allowStaticOnly: true });
  assert.ok(partial.warnings.some((w) => /left out/.test(w)));

  const posted = [];
  const r = await deploy({ target: 'vercel', slug: 'hello-site', input: SITE, token: 'vt', fetchImpl: async (url, init) => { posted.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization }); return new Response(JSON.stringify({ id: 'dpl_1', url: 'hello-site.vercel.app', readyState: 'QUEUED' }), { status: 200 }); } });
  assert.equal(r.url, 'https://hello-site.vercel.app/');
  assert.equal(posted[0].auth, 'Bearer vt');
  assert.equal(posted[0].body.name, 'hello-site');
  assert.ok(posted[0].body.files.every((f) => f.encoding === 'base64'));
});
