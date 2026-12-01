import http from 'node:http';
import path from 'node:path';
import { promises as fsp, mkdirSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createSitesHandler, SITE_KEY, VERSION_KEY, FILE_KEY } from '../runtime/multisite.mjs';
import { wrapSiteWorker } from '../runtime/backend.mjs';
import { dirBucket, createSiteStore } from '../store.mjs';
import { secretStore } from '../secrets.mjs';

export const LOG_FILE_BYTES = 2 * 1024 * 1024;

/** A D1-shaped database over node:sqlite (Node 22.5+). */
export async function sqliteD1(file) {
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { throw new Error('The local database needs Node 22.5 or newer (node:sqlite).'); }
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    async all() { return { results: db.prepare(sql).all(...args), success: true }; },
    async first(col) { const r = db.prepare(sql).get(...args) || null; return col && r ? r[col] : r; },
    async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    async raw() { return db.prepare(sql).all(...args).map((r) => Object.values(r)); },
  });
  return { prepare: (sql) => stmt(sql), async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; }, async exec(sql) { db.exec(sql); return { count: 1 }; }, close: () => db.close() };
}
/** A KV-shaped store over a JSON file. */
export function fileKV(file) {
  let m = null;
  const load = async () => { if (m) return m; try { m = JSON.parse(await fsp.readFile(file, 'utf8')); } catch { m = {}; } return m; };
  const save = async () => { await fsp.mkdir(path.dirname(file), { recursive: true }); const tmp = `${file}.${process.pid}.tmp`; await fsp.writeFile(tmp, JSON.stringify(m)); await fsp.rename(tmp, file); };
  return {
    async get(k) { const s = await load(); const v = s[k]; if (!v) return null; if (v.exp && v.exp < Date.now()) { delete s[k]; await save(); return null; } return v.v; },
    async put(k, v, o = {}) { const s = await load(); s[k] = { v: String(v), ...(o.expirationTtl ? { exp: Date.now() + o.expirationTtl * 1000 } : {}) }; await save(); },
    async delete(k) { const s = await load(); delete s[k]; await save(); },
    async list({ prefix = '' } = {}) { const s = await load(); return { keys: Object.keys(s).filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
}
/** An outbox standing in for an email sender. Addresses at bounce.test are refused the way a sender refuses a suppressed address. */
export function outboxEmail(dataDir, slug) {
  const outbox = path.join(dataDir, 'outbox.jsonl');
  const row = async (m, status) => { await fsp.mkdir(dataDir, { recursive: true }); await fsp.appendFile(outbox, JSON.stringify({ at: new Date().toISOString(), site: slug, from: m.from || `no-reply@${slug}`, to: m.to, subject: m.subject, text: m.text, html: m.html, status }) + '\n'); };
  return {
    async send(m) {
      const to = (Array.isArray(m.to) ? m.to : [m.to]).map((x) => String(x?.email || x || '').toLowerCase());
      if (to.some((a) => a.endsWith('@bounce.test'))) { await row(m, 'bounced'); throw Object.assign(new Error('E_RECIPIENT_SUPPRESSED: the recipient is suppressed (hard bounce)'), { code: 'E_RECIPIENT_SUPPRESSED' }); }
      await row(m, 'sent');
      return { messageId: `local_${Date.now()}` };
    },
  };
}

const als = new AsyncLocalStorage();
let consolePatched = false;
function patchConsole() {
  if (consolePatched) return; consolePatched = true;
  for (const level of ['debug', 'log', 'info', 'warn', 'error']) {
    const orig = console[level].bind(console);
    console[level] = (...a) => { const s = als.getStore(); if (s) s.write(level, a.map((x) => (typeof x === 'string' ? x : x instanceof Error ? (x.stack || x.message) : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(' ')); else orig(...a); };
  }
}
function siteLog(dataDir, slug) {
  const file = path.join(dataDir, 'logs', `${slug}.jsonl`);
  let chain = Promise.resolve();
  const write = (level, message, extra = {}) => {
    const line = JSON.stringify({ at: new Date().toISOString(), level, message: String(message).slice(0, 4000), ...extra }) + '\n';
    chain = chain.then(async () => { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.appendFile(file, line); const st = await fsp.stat(file); if (st.size > LOG_FILE_BYTES) { const t = await fsp.readFile(file, 'utf8'); await fsp.writeFile(file, t.slice(Math.floor(t.length / 2)).replace(/^[^\n]*\n/, '')); } }).catch(() => {});
    return chain;
  };
  return { write, flush: () => chain };
}

/**
 * The local runtime over one directory:
 *   <dir>/bucket   the versioned site store
 *   <dir>/data     d1/<slug>.sqlite, kv/<slug>.json, r2/<slug>/, logs/<slug>.jsonl, outbox.jsonl
 * options: { baseDomain: 'localhost', port, scheme: 'http', secretKey, email: (slug) => sender, leadSink }
 */
export function createLocalRuntime({ dir, baseDomain = 'localhost', port = 8787, scheme = 'http', secretKey = process.env.LAUNCH_SECRET_KEY || 'local-launch-secret', email = null, leadSink = null } = {}) {
  const root = path.resolve(dir);
  const dataDir = path.join(root, 'data');
  const bucket = dirBucket(path.join(root, 'bucket'));
  const portPart = () => (port && !((scheme === 'http' && port === 80) || (scheme === 'https' && port === 443)) ? `:${port}` : '');
  const urls = { live: (s) => `${scheme}://${s}.${baseDomain}${portPart()}/`, version: (s, n) => `${scheme}://${s}--v${n}.${baseDomain}${portPart()}/` };
  const store = createSiteStore({ bucket, urls });
  const secrets = secretStore(bucket, secretKey);
  patchConsole();
  const logs = new Map();
  const logOf = (slug) => { if (!logs.has(slug)) logs.set(slug, siteLog(dataDir, slug)); return logs.get(slug); };
  const dbs = new Map();
  const dbOf = async (slug) => { if (!dbs.has(slug)) dbs.set(slug, await sqliteD1(path.join(dataDir, 'd1', `${slug}.sqlite`))); return dbs.get(slug); };
  const workers = new Map();
  const readText = async (slug, h) => { const o = await bucket.get(FILE_KEY(slug, h)); return o ? await o.text() : ''; };

  async function emailsOf(slug, site) {
    if (!site?.emails || !site.live) return null;
    const man = JSON.parse(await (await bucket.get(VERSION_KEY(slug, site.live))).text());
    const out = {};
    for (const [name, t] of Object.entries(site.emails)) {
      const r = async (p) => { const f = p && man?.files?.[p]; return f ? readText(slug, f.h) : ''; };
      out[name] = { html: await r(t.html), ...(t.text ? { text: await r(t.text) } : {}) };
    }
    return out;
  }
  async function envFor(slug, site = null) {
    const s = site || JSON.parse(await (await bucket.get(SITE_KEY(slug))).text());
    const emails = await emailsOf(slug, s);
    return {
      DB: await dbOf(slug),
      FILES: dirBucket(path.join(dataDir, 'r2', slug)),
      KV: fileKV(path.join(dataDir, 'kv', `${slug}.json`)),
      EMAIL: email ? email(slug) : outboxEmail(dataDir, slug),
      SITE: { slug, origin: urls.live(slug).replace(/\/$/, ''), title: s.title || slug, ...(emails ? { emails } : {}), ...(s.prices ? { prices: s.prices } : {}) },
      ...(await secrets.open(slug)),
    };
  }
  async function siteWorker(slug, site) {
    const man = site?.live ? JSON.parse(await (await bucket.get(VERSION_KEY(slug, site.live))).text()) : null;
    const entry = man?.files?.['/functions/_worker.js'];
    const key = entry ? entry.h : 'none';
    let hit = workers.get(slug);
    if (!hit || hit.key !== key) {
      let mod = null;
      if (entry) mod = await import('data:text/javascript;base64,' + Buffer.from(await readText(slug, entry.h)).toString('base64'));
      hit = { key, worker: wrapSiteWorker(mod) };
      workers.set(slug, hit);
    }
    const env = await envFor(slug, site);
    const log = logOf(slug);
    const run = async (what, fn) => {
      const t0 = Date.now();
      try {
        const out = await als.run({ write: (level, msg) => log.write(level, msg) }, fn);
        if (what.method) log.write(out?.status >= 500 ? 'error' : 'request', `${what.method} ${what.path} ${out?.status}`, { status: out?.status, ms: Date.now() - t0 });
        else log.write('request', `cron ${what.cron}`, { ms: Date.now() - t0 });
        return out;
      } catch (e) {
        log.write('error', `Uncaught ${e?.stack || e?.message || e}`, { ...(what.method ? { status: 500 } : {}), ms: Date.now() - t0 });
        if (what.method) return new Response(JSON.stringify({ ok: false, error: 'The site’s server code failed on this request.' }), { status: 500, headers: { 'content-type': 'application/json' } });
        throw e;
      }
    };
    const worker = {
      fetch: (request, e, ctx) => run({ method: request.method, path: new URL(request.url).pathname }, () => hit.worker.fetch(request, e, ctx || { waitUntil() {} })),
      scheduled: (event, e, ctx) => run({ cron: event.cron }, () => hit.worker.scheduled(event, e, ctx || { waitUntil() {} })),
    };
    return { worker, env };
  }
  const handle = createSitesHandler({ bucket, baseDomain, siteWorker, leadSink, memoMs: 0 });
  let server = null;
  return {
    dir: root, dataDir, bucket, store, secrets, urls, handle, envFor,
    siteWorker: async (slug) => siteWorker(slug, await store.settings(slug)),
    flushLogs: (slug) => logOf(slug).flush(),
    /** Run a site's scheduled() once, the way a cron trigger would. */
    async scheduled(slug, cron = '* * * * *') { const w = await siteWorker(slug, await store.settings(slug)); return w.worker.scheduled({ cron, scheduledTime: Date.now(), type: 'scheduled' }, w.env); },
    /** fetch() against a site without a server: fetch('spring-sale', '/pricing'). */
    async fetch(slug, p = '/', init = {}) { const u = new URL(p, urls.live(slug)); return handle(new Request(u, init)); },
    listen(p = port) {
      server = http.createServer(async (req, res) => {
        try {
          const chunks = []; for await (const c of req) chunks.push(c);
          const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
          headers.set('x-forwarded-for', req.socket.remoteAddress || '');
          const r = await handle(new Request(`${scheme}://${req.headers.host || `localhost:${p}`}${req.url}`, { method: req.method, headers, body }));
          const out = {}; r.headers.forEach((v, k) => { out[k] = v; });
          res.writeHead(r.status, out);
          res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
        } catch (e) { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('local runtime error: ' + (e?.message || e)); }
      });
      return new Promise((resolve) => server.listen(p, () => resolve(server)));
    },
    async close() { if (server) await new Promise((r) => server.close(r)); for (const db of dbs.values()) db.close?.(); dbs.clear(); },
  };
}
