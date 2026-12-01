import http from 'node:http';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBuildSession, createLocalRuntime, deploy, targetStatus, DEFAULT_TARGET, templateSite, site as siteRules } from '@hermoso/launch';
import { createModelSettings, BYO_PROVIDERS } from './settings.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const KINDS = ['landing', 'waitlist', 'app'];

export async function createBuilder({ port = Number(process.env.LAUNCH_PORT || 5173), previewPort = Number(process.env.LAUNCH_PREVIEW_PORT || 8787), dataDir = process.env.LAUNCH_DATA_DIR || '.hermoso/builder', env = process.env, sessionOptions = {}, deployImpl = deploy } = {}) {
  const rt = createLocalRuntime({ dir: dataDir, port: previewPort });
  const sessions = new Map();
  const models = sessionOptions.providers ? null : createModelSettings({ file: path.join(dataDir, 'settings.json'), env });
  await models?.ready();
  const ctxOptions = { apiKey: env.HERMOSO_API_KEY, baseUrl: env.HERMOSO_API_BASE, ...sessionOptions, ...(models ? { providers: models.providers } : {}) };
  const NO_MODEL = 'Add your model key in Settings (Anthropic, OpenAI or Google) to chat with the builder. Or build with your own AI: connect the Hermoso MCP server or CLI to Claude, ChatGPT, Cursor or Claude Code and use the launch_* tools; deploy works from either.';

  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };
  const readBody = async (req) => { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > 2_000_000) fail('That request is too large.', 413); chunks.push(c); } try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { fail('Send JSON.'); } };

  async function freeSlug(base) {
    let s = siteRules.suggestSlug(base || 'my-site');
    if (siteRules.slugCheck(s).error) s = 'my-site';
    const taken = new Set((await rt.store.list()).map((x) => x.slug));
    for (let i = 2; taken.has(s) || sessions.has(s); i++) s = `${siteRules.suggestSlug(base).slice(0, 34)}-${i}`;
    return s;
  }
  /** The session for a project: in memory, or reopened from its latest stored version (history starts fresh). */
  async function sessionFor(slug) {
    if (sessions.has(slug)) return sessions.get(slug);
    const view = await rt.store.get(slug).catch(() => null);
    if (!view) fail(`There is no project named ${slug}.`, 404);
    const files = (await rt.store.readVersion(slug, view.latestVersion, { strip: true })).map((f) => ({ path: f.path, bytes: f.bytes }));
    const entry = { session: await createBuildSession({ runtime: rt, slug, files, ...ctxOptions }), busy: false };
    sessions.set(slug, entry);
    return entry;
  }
  const projectView = async (slug) => {
    const { session } = await sessionFor(slug);
    const view = await rt.store.get(slug).catch(() => null);
    return { slug, previewUrl: view?.liveUrl || rt.urls.live(slug), version: view?.latestVersion || null, files: session.project.list(), history: session.history, check: session.lastCheck ? { ok: session.lastCheck.ok, report: session.lastCheck.report } : null };
  };

  const routes = {
    'GET /api/targets': async () => ({ default: DEFAULT_TARGET, targets: targetStatus(env), agent: sessionOptions.providers ? 'configured' : models.status().provider, noModel: NO_MODEL }),
    'GET /api/settings': async () => (models ? models.status() : { provider: 'configured', source: 'host', providers: BYO_PROVIDERS }),
    'POST /api/settings': async (b) => { if (!models) fail('The model is configured by the host.', 409); return models.set(b); },
    'GET /api/projects': async () => ({ projects: (await rt.store.list()).map((p) => ({ slug: p.slug, title: p.title, previewUrl: p.liveUrl, updatedAt: p.updatedAt })) }),
    /** Start a project from a template with no model calls (works without any key). */
    'POST /api/projects/template': async (b) => {
      const kind = KINDS.includes(b.kind) ? b.kind : 'landing';
      const t = await templateSite({ prompt: String(b.prompt || ''), kind, offline: true });
      const slug = await freeSlug(t.slug);
      const entry = { session: await createBuildSession({ runtime: rt, slug, files: t.files, template: kind, ...ctxOptions }), busy: false };
      sessions.set(slug, entry);
      await entry.session.check();
      return projectView(slug);
    },
    'POST /api/undo': async (b) => { const { session } = await sessionFor(String(b.slug || '')); await session.undo(); return projectView(session.slug); },
    'POST /api/deploy': async (b) => {
      const slug = String(b.slug || '');
      const { session } = await sessionFor(slug);
      const target = b.target || DEFAULT_TARGET;
      const domain = b.domain ? String(b.domain).trim() : '';
      const r = await deployImpl({ target, slug, input: { files: session.project.toFiles() }, ...ctxOptions, domain: domain || null, customDomains: domain ? [domain] : [], ...(target === 'cloudflare' ? { outDir: path.join(dataDir, 'cloudflare', slug) } : {}) });
      return { target: r.target, url: r.url || null, previewUrl: r.previewUrl || null, dir: r.dir || null, warnings: r.warnings || [], note: r.note || '' };
    },
  };

  /** POST /api/chat { slug?, message, kind? } → a server-sent event stream of the agent's work, ending with `done`. */
  async function chat(req, res) {
    const b = await readBody(req);
    const message = String(b.message || '').trim();
    if (!message) fail('Say what to build or change.');
    if (models && !models.status().provider) fail(NO_MODEL, 400);
    let slug = b.slug ? String(b.slug) : null;
    if (!slug) {
      slug = await freeSlug(b.name || message.split(/[.,:;\n]/)[0].split(/\s+/).slice(0, 4).join(' '));
      const kind = KINDS.includes(b.kind) ? b.kind : null;
      const { starterFiles } = await import('@hermoso/launch');
      sessions.set(slug, { session: await createBuildSession({ runtime: rt, slug, files: kind ? starterFiles({ prompt: message, kind }) : [], template: kind, ...ctxOptions }), busy: false });
    }
    const entry = await sessionFor(slug);
    if (entry.busy) fail('The agent is still working on this project. Wait for it to finish.', 409);
    entry.busy = true;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
    const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    send({ type: 'project', slug, previewUrl: rt.urls.live(slug) });
    try {
      await entry.session.send(message, { onEvent: send });
    } catch (e) {
      send({ type: 'error', error: e.message || 'Something went wrong.', code: e.code || null });
    } finally { entry.busy = false; res.end(); }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'POST' && url.pathname === '/api/chat') return await chat(req, res);
      const pm = /^\/api\/projects\/([a-z0-9-]{3,40})(\/file)?$/.exec(url.pathname);
      if (req.method === 'GET' && pm && !pm[2]) return json(res, 200, await projectView(pm[1]));
      if (req.method === 'GET' && pm && pm[2]) {
        const { session } = await sessionFor(pm[1]);
        return json(res, 200, session.project.read(url.searchParams.get('path') || 'index.html'));
      }
      if (req.method === 'POST' && pm && pm[2]) {
        const b = await readBody(req);
        const { session } = await sessionFor(pm[1]);
        session.writeFile(String(b.path || ''), String(b.content ?? ''));
        const r = await session.check();
        return json(res, 200, { ok: r.ok, report: r.report, version: r.version });
      }
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) return json(res, 200, await route(req.method === 'POST' ? await readBody(req) : {}));
      if (req.method !== 'GET') return json(res, 405, { error: 'Not allowed.' });
      const p = url.pathname === '/' ? '/index.html' : url.pathname;
      const f = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
      if (!f.startsWith(PUBLIC + path.sep)) return json(res, 404, { error: 'Not found.' });
      const body = await fsp.readFile(f).catch(() => null);
      if (!body) return json(res, 404, { error: 'Not found.' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch (e) {
      if (res.headersSent) { try { res.end(); } catch {  } return; }
      json(res, e.status && e.status < 600 ? e.status : 500, { error: e.message || 'Something went wrong.', code: e.code || null });
    }
  });
  return {
    server, runtime: rt, sessions,
    async listen() {
      await rt.listen(previewPort);
      await new Promise((r) => server.listen(port, r));
      return { port: server.address().port, previewPort };
    },
    async close() { await new Promise((r) => server.close(r)); await rt.close(); },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const b = await createBuilder();
  const { port, previewPort } = await b.listen();
  console.log(`Launch builder: http://localhost:${port}  (previews on http://<name>.localhost:${previewPort})`);
}
