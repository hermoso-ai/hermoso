import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { createProject } from './agent/project.mjs';
import { runChecks } from './agent/checks.mjs';
import { RUNTIME_GUIDE } from './agent/prompt.mjs';
import { starterFiles } from './generator/generate.mjs';
import { createLocalRuntime } from './dev/runtime.mjs';
import { deploy, targetStatus, DEFAULT_TARGET, TARGETS } from './deploy/index.mjs';
import { slugCheck } from './site.mjs';

const GROUP = 'launch';
const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const SLUG = { type: 'string', description: 'The project name: 3-40 lowercase letters, digits or dashes.' };
const PATH = { type: 'string', description: 'A relative path such as index.html, css/site.css or functions/_worker.js.' };
const LOCAL = () => null;
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}\n… (${t.length - n} more characters)` : t; };

/**
 * getTools({ dir?, port?, runtime?, deployImpl?, env?, ctx? }) → the Launch tools.
 *   dir        where projects and the local runtime live
 *   port       the preview port the runtime's URLs name (default 8787; apps/server serves previews on its own port)
 *   runtime    an existing createLocalRuntime() to share (apps/server passes its own)
 *   ctx        createContext() options for deploys: { apiKey, baseUrl, hosted, fetch }
 */
export function getTools(options = {}) {
  const env = options.env || process.env;
  const dir = path.resolve(options.dir || env.LAUNCH_DATA_DIR || path.join(env.HERMOSO_DATA_DIR || path.join(os.homedir(), '.hermoso'), 'launch'));
  const projectsDir = path.join(dir, 'projects');
  const deployImpl = options.deployImpl || deploy;
  let rt = options.runtime || null;
  const runtime = () => (rt ||= createLocalRuntime({ dir: path.join(dir, 'runtime'), port: options.port ?? Number(env.LAUNCH_PREVIEW_PORT || 8787) }));
  const jars = new Map();

  const slugOf = (raw) => { const c = slugCheck(String(raw || '')); if (c.error) throw Object.assign(new Error(c.error), { status: 400 }); return c.slug; };
  const folder = (slug) => path.join(projectsDir, slug);

  async function walk(root, rel = '') {
    const out = [];
    for (const e of await fsp.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) out.push(...await walk(root, r)); else out.push(r);
    }
    return out;
  }
  async function load(slug) {
    const root = folder(slug);
    const st = await fsp.stat(root).catch(() => null);
    if (!st) throw Object.assign(new Error(`There is no project named ${slug}. Create it with launch_create_project.`), { status: 404 });
    const files = await Promise.all((await walk(root)).map(async (p) => ({ path: p, bytes: new Uint8Array(await fsp.readFile(path.join(root, p))) })));
    return createProject(files);
  }
  async function save(slug, project) {
    const root = folder(slug);
    for (const c of project.takeChanges()) {
      const f = path.join(root, c.path.replace(/^\//, ''));
      if (!f.startsWith(root + path.sep)) continue;
      if (c.kind === 'delete') { await fsp.rm(f, { force: true }); continue; }
      const entry = project.toFiles().find((x) => `/${x.path}` === c.path || x.path === c.path.replace(/^\//, ''));
      if (!entry) continue;
      await fsp.mkdir(path.dirname(f), { recursive: true });
      await fsp.writeFile(f, entry.bytes);
    }
  }
  const withProject = async (raw, fn) => { const slug = slugOf(raw); const p = await load(slug); const out = await fn(p, slug); await save(slug, p); return out; };

  return [
    {
      name: 'launch_guide', group: GROUP, core: true,
      description: 'Read first when building a site or app with Launch: how a project is laid out and the backend every site gets (accounts, SQL database, uploads, payments, email, realtime), with the exact APIs your code calls. You write the code with the launch_* file tools, run launch_check until it passes, then deploy_site.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async () => ({ guide: RUNTIME_GUIDE, workflow: 'launch_create_project → launch_write_file / launch_edit_file → launch_check (fix what it reports) → launch_http to exercise server code → deploy_site', targets: Object.keys(TARGETS), defaultTarget: DEFAULT_TARGET }),
      summarize: (o) => `${o.workflow}\n\n${o.guide}`,
    },
    {
      name: 'launch_create_project', group: GROUP, gate: LOCAL, core: true,
      description: 'Start a new site or app project. starter "none" (default) is an empty folder you fill; landing, waitlist and app are small starters to edit. Returns the project folder and its local preview URL.',
      inputSchema: { type: 'object', properties: { slug: SLUG, starter: { type: 'string', enum: ['none', 'landing', 'waitlist', 'app'] }, description: { type: 'string', description: 'One line about the site, used to fill a starter.' } }, required: ['slug'], additionalProperties: false },
      annotations: WRITE,
      run: async (a) => {
        const slug = slugOf(a.slug);
        const root = folder(slug);
        if (await fsp.stat(root).catch(() => null)) throw Object.assign(new Error(`A project named ${slug} already exists. Pick another name, or edit it.`), { status: 409 });
        await fsp.mkdir(root, { recursive: true });
        const starter = a.starter && a.starter !== 'none' ? a.starter : null;
        const files = starter ? starterFiles({ prompt: String(a.description || ''), kind: starter, name: slug }) : [];
        for (const f of files) {
          const p = path.join(root, String(f.path).replace(/^\//, ''));
          await fsp.mkdir(path.dirname(p), { recursive: true });
          await fsp.writeFile(p, f.bytes ? Buffer.from(f.bytes) : String(f.content ?? ''));
        }
        return { slug, folder: root, files: files.map((f) => String(f.path).replace(/^\//, '')), previewUrl: runtime().urls.live(slug), next: 'Write the files, then run launch_check.' };
      },
    },
    {
      name: 'launch_list_projects', group: GROUP,
      description: 'List the Launch projects on this machine.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async () => ({ projects: (await fsp.readdir(projectsDir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => ({ slug: e.name, folder: folder(e.name), previewUrl: runtime().urls.live(e.name) })) }),
    },
    {
      name: 'launch_list_files', group: GROUP,
      description: 'List a project\'s files with their sizes.',
      inputSchema: { type: 'object', properties: { slug: SLUG }, required: ['slug'], additionalProperties: false },
      annotations: READ,
      run: async (a) => ({ files: (await load(slugOf(a.slug))).list() }),
    },
    {
      name: 'launch_read_file', group: GROUP,
      description: 'Read one file of a project.',
      inputSchema: { type: 'object', properties: { slug: SLUG, path: PATH }, required: ['slug', 'path'], additionalProperties: false },
      annotations: READ,
      run: async (a) => (await load(slugOf(a.slug))).read(a.path),
    },
    {
      name: 'launch_write_file', group: GROUP, gate: LOCAL, core: true,
      description: 'Create or replace a whole file (HTML, CSS, browser JS, server code in functions/_worker.js, hermoso.json settings, SVG...). For small changes to an existing file use launch_edit_file.',
      inputSchema: { type: 'object', properties: { slug: SLUG, path: PATH, content: { type: 'string' } }, required: ['slug', 'path', 'content'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => withProject(a.slug, (p) => p.write(a.path, a.content)),
    },
    {
      name: 'launch_edit_file', group: GROUP, gate: LOCAL,
      description: 'Exact search/replace edits on one file, applied in order, all or none. Each old text must occur once (or set all: true).',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['slug', 'path', 'edits'],
        properties: { slug: SLUG, path: PATH, edits: { type: 'array', items: { type: 'object', properties: { old: { type: 'string' }, new: { type: 'string' }, all: { type: 'boolean' } }, required: ['old', 'new'] } } },
      },
      annotations: WRITE,
      run: (a) => withProject(a.slug, (p) => p.edit(a.path, a.edits)),
    },
    {
      name: 'launch_delete_file', group: GROUP,
      description: 'Remove one file from a project folder (the deployed site is not touched until the next deploy).',
      inputSchema: { type: 'object', properties: { slug: SLUG, path: PATH }, required: ['slug', 'path'], additionalProperties: false },
      annotations: WRITE,
      gate: LOCAL,
      run: (a) => withProject(a.slug, (p) => p.remove(a.path)),
    },
    {
      name: 'launch_check', group: GROUP, gate: LOCAL, core: true,
      description: 'Build the project, run it in the local runtime with its backend and exercise it like a visitor: broken pages, missing assets, scripts that do not parse and server errors are reported. Fix what it says and run it again until it passes.',
      inputSchema: { type: 'object', properties: { slug: SLUG }, required: ['slug'], additionalProperties: false },
      annotations: { ...WRITE, idempotentHint: true },
      run: async (a) => {
        const slug = slugOf(a.slug);
        const r = await runChecks({ runtime: runtime(), slug, project: await load(slug) });
        return { ok: r.ok, report: r.report, problems: r.problems, warnings: r.warnings, version: r.version, previewUrl: r.previewUrl || runtime().urls.live(slug) };
      },
      summarize: (r) => `${r.ok ? 'CHECK PASSED' : 'CHECK FAILED'} (version ${r.version ?? '?'}, ${r.previewUrl})\n${r.report}`,
    },
    {
      name: 'launch_http', group: GROUP, gate: LOCAL,
      description: 'Call the project\'s last checked version like a browser: pages, its own API and the runtime routes (sign up at POST /_hermoso/auth/signup, then call signed-in routes; cookies are kept per project). Use it to test server code.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['slug'],
        properties: { slug: SLUG, method: { type: 'string' }, path: { type: 'string' }, json: { description: 'A JSON body.' }, form: { type: 'object', description: 'Form fields.' }, headers: { type: 'object' }, fresh: { type: 'boolean', description: 'Forget cookies first (a new visitor).' } },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      run: async (a) => {
        const slug = slugOf(a.slug);
        if (a.fresh || !jars.has(slug)) jars.set(slug, new Map());
        const jar = jars.get(slug);
        const method = String(a.method || 'GET').toUpperCase();
        const headers = { accept: 'application/json, text/html;q=0.9', ...(a.headers || {}) };
        if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
        let body;
        if (a.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(a.json); }
        else if (a.form) { body = new FormData(); for (const [k, v] of Object.entries(a.form)) body.set(k, String(v)); }
        const res = await runtime().fetch(slug, String(a.path || '/'), { method, headers, body, redirect: 'manual' });
        const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
        for (const c of cookies) { const [pair] = c.split(';'); const i = pair.indexOf('='); if (i > 0) { const v = pair.slice(i + 1).trim(); if (v) jar.set(pair.slice(0, i).trim(), v); else jar.delete(pair.slice(0, i).trim()); } }
        return { status: res.status, location: res.headers.get('location') || null, contentType: res.headers.get('content-type') || '', body: clip(await res.text(), 8000) };
      },
      summarize: (r) => `HTTP ${r.status}${r.location ? ` → ${r.location}` : ''}\ncontent-type: ${r.contentType}\n\n${r.body}`,
    },
    {
      name: 'launch_deploy_targets', group: GROUP,
      description: 'Where a project can be deployed from here and what each target still needs. hermoso (the default) needs a Hermoso API key; cloudflare and vercel deploy to your own account.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: async () => ({ default: DEFAULT_TARGET, targets: targetStatus(env) }),
    },
    {
      name: 'deploy_site', group: GROUP, core: true,
      description: 'Put a project live. target "hermoso" (default) is Deploy to Hermoso: address, domains, database, backups, site users, email and logs managed for you. "cloudflare" or "vercel" deploy to your own account. Run launch_check first. The site becomes public, so this needs the user\'s yes.',
      inputSchema: { type: 'object', properties: { slug: SLUG, target: { type: 'string', enum: Object.keys(TARGETS) }, domain: { type: 'string', description: 'A custom domain to connect (optional).' } }, required: ['slug'], additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true },
      run: async (a, ctx = {}) => {
        const slug = slugOf(a.slug);
        const project = await load(slug);
        const target = a.target || DEFAULT_TARGET;
        const r = await deployImpl({ target, slug, input: { files: project.toFiles() }, ...(options.ctx || {}), ...(ctx.launch || {}), domain: a.domain || null, customDomains: a.domain ? [a.domain] : [], ...(target === 'cloudflare' ? { outDir: path.join(dir, 'cloudflare', slug) } : {}) });
        return { target: r.target, url: r.url || null, previewUrl: r.previewUrl || null, dir: r.dir || null, version: r.version ?? null, warnings: r.warnings || [], note: r.note || '' };
      },
    },
  ];
}
