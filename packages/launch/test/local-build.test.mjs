import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { generateSite, templateSite } from '../src/generator/generate.mjs';
import { createLocalRuntime } from '../src/dev/runtime.mjs';
import { createSiteAdmin, localAdapter, exportToDir } from '../src/admin.mjs';
import { auditSite } from '../src/seo.mjs';
import { MARK_BEGIN } from '../src/site.mjs';

const tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'launch-test-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SPEC = {
  name: 'Stride', tagline: 'A habit tracker for runners', description: 'Log every run and keep your streak going.',
  palette: { accent: '#e11d48', background: '#ffffff', text: '#111111' }, font: 'sans',
  hero: { headline: 'Keep your running streak alive', subheadline: 'Log a run in five seconds and see your week at a glance.', cta: 'Start free', imagePrompt: 'a runner at dawn checking a phone' },
  sections: [
    { type: 'features', title: 'What you get', items: [{ title: 'Fast logging', body: 'One tap after every run.' }, { title: 'Streaks', body: 'See how many weeks in a row you ran.' }] },
    { type: 'faq', title: 'Questions', items: [{ title: 'Is it free?', body: 'Yes, while in beta.' }] },
  ],
  signup: { title: 'Get early access', button: 'Join', success: 'You are in.' },
  seo: { title: 'Stride: the habit tracker for runners', description: 'Log every run in seconds and keep your weekly running streak alive with Stride.' },
  app: { itemName: 'run', dashboardTitle: 'Your runs', welcomeEmailSubject: 'Welcome to Stride', welcomeEmailBody: 'Lace up.' },
};
const fakeProviders = (calls) => ({
  text: { complete: async (req) => { calls.push(['text', req]); return { text: '```json\n' + JSON.stringify(SPEC) + '\n```' }; } },
  image: { generate: async (req) => { calls.push(['image', req]); return { url: PNG }; } },
});
const cookieFrom = (r) => (r.headers.get('set-cookie') || '').split(';')[0];

test('a template landing site builds and serves locally with forms, SEO files, redirects and the 404', async () => {
  const calls = [];
  const holds = [];
  const g = await templateSite({ prompt: 'A habit tracker for runners called Stride', kind: 'landing', providers: fakeProviders(calls), hooks: { billing: { reserve: async (h) => { holds.push(h.op); return { ok: true, holdId: null }; }, settle: async () => {}, release: async () => {} } } });
  assert.equal(g.slug, 'stride');
  assert.deepEqual(calls.map((c) => c[0]), ['text', 'image']);
  assert.ok(calls[0][1].schema && calls[0][1].system, 'the text call carries the system prompt and the schema');
  assert.deepEqual(holds, ['launch.spec', 'launch.image'], 'every model call goes through the billing hook');
  assert.ok(g.files.some((f) => f.path === 'img/hero.png' && f.bytes?.length > 10), 'the hero image is part of the site');
  g.files.push({ path: '_redirects', content: '/old /\n/blog/* /:splat 302\n' });

  const dir = await tmp();
  const rt = createLocalRuntime({ dir, port: 8799 });
  const pub = await rt.store.publish({ slug: g.slug, files: g.files, consent: true });
  assert.equal(pub.created, true);
  assert.equal(pub.site.liveUrl, 'http://stride.localhost:8799/');

  const home = await rt.fetch('stride', '/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /<h1>Keep your running streak alive<\/h1>/);
  assert.ok(html.includes(MARK_BEGIN) && html.includes('/_hermoso/forms.js') && html.includes('/_hermoso/consent.js'));
  assert.match(html, /<form action="\/_hermoso\/lead" method="post" data-hermoso-form[^>]*data-hermoso-lead/);
  assert.match(html, /src="\/img\/hero\.png"/);
  assert.match(html, /application\/ld\+json/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');

  assert.equal((await rt.fetch('stride', '/img/hero.png')).headers.get('content-type'), 'image/png');
  assert.match(await (await rt.fetch('stride', '/_hermoso/forms.js')).text(), /data-hermoso-form/);
  assert.match(await (await rt.fetch('stride', '/robots.txt')).text(), /Sitemap: http:\/\/stride\.localhost:8799\/sitemap\.xml/);
  const sm = await (await rt.fetch('stride', '/sitemap.xml')).text();
  assert.match(sm, /<loc>http:\/\/stride\.localhost:8799\/<\/loc>/);
  assert.doesNotMatch(sm, /404/);
  assert.match(await (await rt.fetch('stride', '/privacy')).text(), /Privacy/);
  const r1 = await rt.fetch('stride', '/old', { redirect: 'manual' });
  assert.equal(r1.status, 301); assert.equal(r1.headers.get('location'), '/');
  const r2 = await rt.fetch('stride', '/blog/hello?x=1', { redirect: 'manual' });
  assert.equal(r2.status, 302); assert.equal(r2.headers.get('location'), '/hello?x=1');
  const nf = await rt.fetch('stride', '/nope');
  assert.equal(nf.status, 404); assert.match(await nf.text(), /Page not found/);
  assert.equal((await rt.fetch('stride', '/_redirects')).status, 404, 'config files are never served');

  const form = new FormData(); form.set('email', 'Ana@Example.com'); form.set('password', 'secret'); form.set('_page', '/');
  const lead = await rt.fetch('stride', '/_hermoso/lead', { method: 'POST', body: form, headers: { accept: 'application/json' } });
  assert.deepEqual(await lead.json(), { ok: true });
  const bot = new FormData(); bot.set('email', 'bot@example.com'); bot.set('_hp', 'x');
  assert.equal((await rt.fetch('stride', '/_hermoso/lead', { method: 'POST', body: bot, headers: { accept: 'application/json' } })).status, 200);
  const admin = createSiteAdmin({ adapter: localAdapter(rt.dataDir), backups: rt.bucket, origin: (s) => rt.urls.live(s).replace(/\/$/, '') });
  const leads = (await admin.listLeads('stride')).leads;
  assert.equal(leads.length, 1);
  assert.equal(leads[0].email, 'ana@example.com');
  assert.equal(leads[0].fields.password, undefined);

  const v = await rt.store.readVersion('stride', 1);
  const dec = new TextDecoder();
  const audit = auditSite(v.filter((f) => /\.html$/.test(f.path)).map((f) => ({ path: f.path, html: dec.decode(f.bytes) })), { files: Object.fromEntries(v.map((f) => [f.path, {}])) });
  assert.equal(audit.counts.error, 0, JSON.stringify(audit.findings.filter((f) => f.level === 'error')));

  const out = await exportToDir(await rt.store.readVersion('stride', 1, { strip: true }), path.join(dir, 'export'));
  const exported = await fsp.readFile(path.join(out.dir, 'index.html'), 'utf8');
  assert.ok(!exported.includes(MARK_BEGIN) && !exported.includes('data-hermoso-form'));
  await rt.close();
});

test('a generated app runs its backend locally: accounts, its own API and database, email templates, logs, backups, users', async () => {
  const g = await generateSite({ prompt: 'A habit tracker for runners called Stride', kind: 'app', spec: SPEC, images: false });
  assert.ok(g.files.some((f) => f.path === 'functions/_worker.js'));
  const dir = await tmp();
  const rt = createLocalRuntime({ dir, port: 8798 });
  await rt.store.publish({ slug: 'stride', files: g.files });
  const site = await rt.store.settings('stride');
  assert.equal(site.backend, true);
  assert.deepEqual(site.config, { api: ['/api/'] });
  assert.equal((await rt.fetch('stride', '/functions/_worker.js')).status, 404, 'server code is never served');
  assert.equal((await rt.fetch('stride', '/emails/welcome.html')).status, 404, 'email templates are private');
  assert.equal((await rt.fetch('stride', '/login')).status, 200);

  const post = (p, body, cookie = '') => rt.fetch('stride', p, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  assert.equal((await rt.fetch('stride', '/api/items')).status, 401, 'the API needs a signed-in user');
  const su = await post('/_hermoso/auth/signup', { email: 'runner@example.com', password: 'longenough' });
  assert.equal(su.status, 200);
  const cookie = cookieFrom(su);
  assert.match(cookie, /^hs_session=/);
  assert.equal((await post('/_hermoso/auth/signup', { email: 'runner@example.com', password: 'longenough' })).status, 409);
  assert.equal((await post('/_hermoso/auth/login', { email: 'runner@example.com', password: 'wrong-password' })).status, 401);
  const me = await (await rt.fetch('stride', '/_hermoso/auth/me', { headers: { cookie } })).json();
  assert.equal(me.user.email, 'runner@example.com');

  assert.equal((await post('/api/welcome', {}, cookie)).status, 200);
  const outbox = (await fsp.readFile(path.join(rt.dataDir, 'outbox.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(outbox.at(-1).subject, 'Welcome to Stride');
  assert.match(outbox.at(-1).html, /You signed up as runner@example\.com/);

  assert.equal((await post('/api/items', { title: '5k easy' }, cookie)).status, 200);
  assert.equal((await post('/api/items', { title: '10k tempo' }, cookie)).status, 200);
  const items = await (await rt.fetch('stride', '/api/items', { headers: { cookie } })).json();
  assert.deepEqual(items.items.map((i) => i.title), ['10k tempo', '5k easy']);
  const spoof = await rt.fetch('stride', '/api/items', { headers: { 'x-hermoso-user-id': items.items[0].id } });
  assert.equal(spoof.status, 401, 'a user id header sent by the browser is removed');

  await rt.flushLogs('stride');
  const admin = createSiteAdmin({ adapter: localAdapter(rt.dataDir), backups: rt.bucket, origin: (s) => rt.urls.live(s).replace(/\/$/, '') });
  const logs = await admin.logs('stride', { level: 'request' });
  assert.ok(logs.rows.some((r) => /POST \/api\/items 200/.test(r.message)));
  const rep = await admin.emailReport('stride');
  assert.equal(rep.sent, 1);
  assert.equal(rep.templates.welcome, 1);

  const snap = await admin.backup('stride');
  assert.ok(snap.rows >= 3);
  await post('/api/items', { title: 'after the snapshot' }, cookie);
  const restored = await admin.restore('stride', { snapshot: snap.id });
  assert.equal(restored.restored, snap.id);
  assert.ok(restored.safety);
  const after = await (await rt.fetch('stride', '/api/items', { headers: { cookie } })).json();
  assert.deepEqual(after.items.map((i) => i.title), ['10k tempo', '5k easy']);
  assert.equal((await admin.listBackups('stride')).length, 2);
  assert.match((await admin.exportDb('stride')).sql, /CREATE TABLE items/);
  await assert.rejects(admin.restore('stride', { timestamp: new Date().toISOString() }), /Time Travel/);
  assert.equal((await admin.listBackups('stride')).length, 2, 'a refused restore takes no safety snapshot');

  const list = await admin.listUsers('stride');
  assert.equal(list.total, 1);
  await admin.updateUser('stride', 'runner@example.com', 'disable');
  assert.equal((await rt.fetch('stride', '/api/items', { headers: { cookie } })).status, 401, 'disabling ends the session');
  assert.equal((await post('/_hermoso/auth/login', { email: 'runner@example.com', password: 'longenough' })).status, 403);
  await admin.updateUser('stride', 'runner@example.com', 'enable');
  const reset = await admin.updateUser('stride', 'runner@example.com', 'reset_password');
  assert.equal(reset.emailed, 'runner@example.com');
  const mail = (await fsp.readFile(path.join(rt.dataDir, 'outbox.jsonl'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l)).at(-1);
  const token = /token=([A-Za-z0-9_-]+)/.exec(mail.text)[1];
  assert.equal((await post('/_hermoso/auth/login', { email: 'runner@example.com', password: 'longenough' })).status, 401, 'the old password stops working');
  const rs = await post('/_hermoso/auth/reset', { token, password: 'brand-new-pass' });
  assert.equal(rs.status, 200);
  assert.equal((await post('/_hermoso/auth/login', { email: 'runner@example.com', password: 'brand-new-pass' })).status, 200);
  await admin.setSuppression('stride', 'runner@example.com', { add: true });
  assert.equal((await admin.emailReport('stride')).suppressedCount, 1);
  await admin.deleteUser('stride', 'runner@example.com');
  assert.equal((await admin.listUsers('stride')).total, 0);
  await rt.close();
});

test('secrets reach the server code, private pages need the password, previews, rollback and A/B', async () => {
  const dir = await tmp();
  const rt = createLocalRuntime({ dir, port: 8797, secretKey: 'test-key' });
  const worker = 'export default { async fetch(req, env) { return new Response(JSON.stringify({ key: env.API_KEY || null, site: env.SITE.slug })); } };';
  await rt.store.publish({ slug: 'demo-site', files: [{ path: 'index.html', content: '<!doctype html><html><head><title>One</title></head><body>v1</body></html>' }, { path: 'functions/_worker.js', content: worker }] });
  await rt.secrets.set('demo-site', 'API_KEY', 'sk_test_123');
  assert.deepEqual(await rt.secrets.names('demo-site'), ['API_KEY']);
  assert.deepEqual(await (await rt.fetch('demo-site', '/api/x')).json(), { key: 'sk_test_123', site: 'demo-site' });
  await assert.rejects(rt.secrets.set('demo-site', 'DB', 'x'), /built-in binding/);
  const raw = await fsp.readFile(path.join(dir, 'bucket', 'secrets', 'demo-site.json'), 'utf8');
  assert.ok(!raw.includes('sk_test_123'), 'secret values are sealed at rest');

  await rt.store.publish({ slug: 'demo-site', files: [{ path: 'index.html', content: '<!doctype html><html><head><title>Two</title></head><body>v2</body></html>' }] });
  assert.match(await (await rt.fetch('demo-site', '/')).text(), /v2/);
  const prev = await rt.handle(new Request('http://demo-site--v1.localhost:8797/'));
  assert.match(await prev.text(), /v1/);
  assert.equal(prev.headers.get('x-robots-tag'), 'noindex, nofollow');
  const rb = await rt.store.rollback('demo-site');
  assert.equal(rb.site.liveVersion, 1);
  assert.match(await (await rt.fetch('demo-site', '/')).text(), /v1/);

  await rt.store.setAccess('demo-site', { password: 'open-sesame' });
  const gated = await rt.fetch('demo-site', '/');
  assert.equal(gated.status, 401);
  const f = new FormData(); f.set('password', 'open-sesame'); f.set('next', '/');
  const ok = await rt.fetch('demo-site', '/_hermoso/access', { method: 'POST', body: f, redirect: 'manual' });
  assert.equal(ok.status, 303);
  assert.equal((await rt.fetch('demo-site', '/', { headers: { cookie: cookieFrom(ok) } })).status, 200);
  const link = await rt.store.reviewLink('demo-site', { hours: 1 });
  const viaLink = await rt.handle(new Request(link.url, { redirect: 'manual' }));
  assert.equal(viaLink.status, 302);
  await rt.store.setAccess('demo-site', { public: true });
  assert.equal((await rt.fetch('demo-site', '/')).status, 200);

  await rt.store.abTest('demo-site', { b: 2, split: 100 });
  const ab = await rt.fetch('demo-site', '/');
  assert.equal(ab.headers.get('x-hermoso-variant'), 'b');
  assert.match(await ab.text(), /v2/);
  await rt.store.unpublish('demo-site');
  assert.equal((await rt.fetch('demo-site', '/')).status, 404);
  await rt.close();
});

test('the local runtime answers over a real HTTP socket', async () => {
  const dir = await tmp();
  const rt = createLocalRuntime({ dir, port: 0 });
  await rt.store.publish({ slug: 'socket-test', html: '<!doctype html><html><head><title>Hi</title></head><body>hello over http</body></html>' });
  const server = await rt.listen(0);
  const port = server.address().port;
  const http = await import('node:http');
  const body = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/', headers: { host: `socket-test.localhost:${port}` } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, b })); }).on('error', reject);
  });
  assert.equal(body.status, 200);
  assert.match(body.b, /hello over http/);
  await rt.close();
});
