import path from 'node:path';
import crypto from 'node:crypto';
import { promises as fsp, existsSync } from 'node:fs';
import { USERS_TABLE } from './runtime/backend.mjs';

export const DB_LIMITS = Object.freeze({ keepSnapshots: 7, timeTravelDays: 30 });
export const BACKUP_KEY = (slug, id) => `backups/${slug}/${id}.sql`;
export const BACKUP_INDEX_KEY = (slug) => `backups/${slug}/index.json`;
export const newBackupId = (at = Date.now()) => `${at.toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const sqlLit = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : v instanceof Uint8Array ? `X'${Buffer.from(v).toString('hex')}'` : `'${String(v).replace(/'/g, "''")}'`);
const qid = (s) => `"${String(s).replace(/"/g, '""')}"`;
const SKIP_TABLE = (n) => /^(sqlite_|_cf_|d1_)/i.test(n);
/** A whole SQLite database (node:sqlite DatabaseSync) as one SQL script: schema, rows, then indexes, triggers, views. */
export function sqliteDump(db) {
  const objs = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'trigger' THEN 2 ELSE 3 END, name").all();
  const out = ['PRAGMA foreign_keys=OFF;'];
  let rows = 0, tables = 0;
  for (const o of objs.filter((x) => x.type === 'table' && !SKIP_TABLE(x.name))) {
    tables++;
    out.push(`${o.sql};`);
    const cols = db.prepare(`PRAGMA table_info(${qid(o.name)})`).all().map((c) => c.name);
    for (const r of db.prepare(`SELECT * FROM ${qid(o.name)}`).all()) { rows++; out.push(`INSERT INTO ${qid(o.name)} (${cols.map(qid).join(', ')}) VALUES (${cols.map((c) => sqlLit(r[c])).join(', ')});`); }
  }
  for (const o of objs.filter((x) => x.type !== 'table' && !SKIP_TABLE(x.tbl_name || '') && !SKIP_TABLE(x.name))) out.push(`${o.sql};`);
  return { sql: out.join('\n') + '\n', tables, rows };
}
export const userTables = (db) => db.prepare("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND sql IS NOT NULL").all().filter((x) => !SKIP_TABLE(x.name));
export function sqlSummary(sql) { const s = String(sql || ''); return { tables: (s.match(/^CREATE TABLE/gmi) || []).length, rows: (s.match(/^INSERT INTO/gmi) || []).length, bytes: Buffer.byteLength(s) }; }
/** Push a snapshot, newest last → { index, drop: [ids beyond the keep count] }. */
export function backupIndexPush(index, entry, keep = DB_LIMITS.keepSnapshots) {
  const list = [...(Array.isArray(index?.list) ? index.list : []), entry].sort((a, b) => a.at - b.at);
  return { index: { list: list.slice(-keep), updatedAt: Date.now() }, drop: list.length > keep ? list.slice(0, list.length - keep).map((x) => x.id) : [] };
}
/** restore input → { snapshot } | { timestamp } | { error }. A point in time needs D1 Time Travel (Cloudflare). */
export function restoreTarget(input = {}, { timeTravel = false, now = Date.now() } = {}) {
  const has = ['snapshot', 'timestamp'].filter((k) => input[k] != null && input[k] !== '');
  if (has.length !== 1) return { error: 'Name exactly one: snapshot (an id from listBackups) or timestamp (an ISO time to go back to, on Cloudflare D1).' };
  if (has[0] === 'snapshot') return /^[a-z0-9]{6,40}$/.test(String(input.snapshot)) ? { snapshot: String(input.snapshot) } : { error: 'snapshot is an id from listBackups.' };
  if (!timeTravel) return { error: 'Going back to a point in time uses D1 Time Travel, which only Cloudflare has; restore a snapshot instead.' };
  const t = Date.parse(String(input.timestamp));
  if (!Number.isFinite(t) || t > now || t < now - DB_LIMITS.timeTravelDays * 86400_000) return { error: `timestamp is an ISO time within the last ${DB_LIMITS.timeTravelDays} days.` };
  return { timestamp: new Date(t).toISOString() };
}

export const LOG_LIMITS = Object.freeze({ maxLines: 500, defaultLines: 100, maxHours: 72 });
export function logQuery(input = {}, now = Date.now()) {
  const limit = Math.max(1, Math.min(LOG_LIMITS.maxLines, Math.floor(Number(input.limit) || LOG_LIMITS.defaultLines)));
  const hours = Math.max(0.1, Math.min(LOG_LIMITS.maxHours, Number(input.hours) || 24));
  const level = input.level == null || input.level === '' ? null : String(input.level).toLowerCase();
  if (level && !['error', 'warn', 'request', 'all'].includes(level)) return { error: 'level is error, warn, request or all.' };
  return { limit, from: now - hours * 3600_000, to: now, hours, level: level === 'all' ? null : level, contains: input.contains ? String(input.contains).slice(0, 100) : '' };
}
const levelMatch = (want, l) => !want || (want === 'warn' ? ['warn', 'error'].includes(l) : want === l);
export function localLogLines(text, q) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    if (!line) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    const at = Date.parse(r.at);
    if (!(at >= q.from && at <= q.to) || !levelMatch(q.level, r.level)) continue;
    if (q.contains && !String(r.message || '').includes(q.contains)) continue;
    rows.push({ at: r.at, level: r.level, message: String(r.message || '').slice(0, 2000), ...(r.status ? { status: r.status } : {}), ...(r.ms != null ? { ms: r.ms } : {}) });
  }
  return rows.slice(-q.limit);
}
export function telemetryBody(scriptName, q) {
  const filters = [{ key: '$workers.scriptName', operation: 'eq', type: 'string', value: scriptName }];
  if (q.level === 'error') filters.push({ key: '$metadata.level', operation: 'eq', type: 'string', value: 'error' });
  if (q.level === 'warn') filters.push({ key: '$metadata.level', operation: 'in', type: 'string', value: 'warn,error' });
  if (q.contains) filters.push({ key: '$metadata.message', operation: 'includes', type: 'string', value: q.contains });
  return { queryId: `site-logs-${scriptName}`, timeframe: { from: q.from, to: q.to }, view: 'events', limit: q.limit, parameters: { filters, filterCombination: 'and' } };
}
export function telemetryRows(j, q) {
  return (j?.result?.events?.events || []).map((e) => {
    const m = e.$metadata || {};
    const level = String(m.level || (m.error ? 'error' : 'log')).toLowerCase();
    return { at: new Date(Number(e.timestamp) || Date.now()).toISOString(), level: e.$workers?.outcome && e.$workers.outcome !== 'ok' && level === 'log' ? 'error' : level, message: String(m.message || m.error || (typeof e.source === 'string' ? e.source : JSON.stringify(e.source || ''))).slice(0, 2000) };
  }).filter((r) => levelMatch(q.level, r.level)).sort((a, b) => a.at.localeCompare(b.at)).slice(-q.limit);
}

export const SUPPRESS_PREFIX = 'suppress:';
export const SUPPRESS_REASONS = Object.freeze(['hard_bounce', 'complaint', 'manual']);
export const isEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/.test(String(s || ''));
export const normEmail = (s) => String(s || '').trim().toLowerCase();
export function emailReport(sends, suppressed, { days = 30, now = Date.now() } = {}) {
  const recent = sends.filter((s) => Date.parse(s.at) >= now - days * 86400_000);
  const by = (k) => recent.filter((s) => s.status === k).length;
  const templates = {};
  for (const s of recent) if (s.template) templates[s.template] = (templates[s.template] || 0) + 1;
  return { days, sent: by('sent'), refused: by('suppressed'), bounced: by('bounced'), failed: by('failed'), templates, last: recent.slice(-20).reverse(), suppressed: [...suppressed].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 200), suppressedCount: suppressed.length };
}

export const USER_LIMITS = Object.freeze({ maxList: 200, defaultList: 50, resetMinutes: 60 });
export const USER_ACTIONS = Object.freeze(['disable', 'enable', 'reset_password']);
export const userView = (r) => r && { id: r.id, email: r.email, createdAt: r.created ? new Date(Number(r.created)).toISOString() : null, disabled: !!Number(r.disabled || 0), password: !!r.pw, google: !!r.google };
export const userLookup = (who) => { const w = String(who || '').trim(); if (!w) return { error: 'Name the user by id or email.' }; return isEmail(w) ? { email: normEmail(w) } : /^[A-Za-z0-9_-]{6,40}$/.test(w) ? { id: w } : { error: `"${w.slice(0, 60)}" is neither a user id nor an email.` }; };
export const resetEmail = ({ origin, token, siteName }) => ({
  subject: `Reset your password for ${siteName}`,
  text: `The owner of ${siteName} reset your password, so your old one no longer works and you are signed out.\n\nChoose a new password here (the link works once, for ${USER_LIMITS.resetMinutes} minutes):\n${origin}/_hermoso/auth/reset?token=${token}\n\nIf you did not expect this, you can ignore it; the site's owner can send a new link.`,
});

/** Write files [{ path, bytes }] to a folder. */
export async function exportToDir(files, dir) {
  for (const f of files) { const out = path.join(dir, ...String(f.path).replace(/^\/+/, '').split('/')); await fsp.mkdir(path.dirname(out), { recursive: true }); await fsp.writeFile(out, f.bytes); }
  return { dir: path.resolve(dir), files: files.length };
}
export const GITHUB_REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
export const GITHUB_BRANCH_RE = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]{1,100}$/;
/**
 * Commit the site's files to a GitHub repository with a token you give (Contents write; Administration write to create
 * the repository). The branch becomes exactly these files in ONE new commit on top of its history, never a force push.
 */
export async function pushToGitHub({ token, repo, branch = 'main', files, message = 'Update site', api = 'https://api.github.com', fetchImpl = fetch, create = true }) {
  if (!GITHUB_REPO_RE.test(String(repo || ''))) throw Object.assign(new Error('repo is "owner/name".'), { status: 400 });
  if (!GITHUB_BRANCH_RE.test(String(branch))) throw Object.assign(new Error('branch is a plain branch name, e.g. main.'), { status: 400 });
  const h = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'hermoso-launch', 'content-type': 'application/json' };
  const call = async (method, p, body) => { const r = await fetchImpl(`${api}${p}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ok: r.ok, j: await r.json().catch(() => ({})) }; };
  const fail = (what, r) => { throw Object.assign(new Error(r.status === 401 ? 'GitHub refused the token (401).' : `GitHub could not ${what} (${r.status}: ${String(r.j?.message || '').slice(0, 200)}).`), { status: r.status === 401 || r.status === 403 || r.status === 404 ? 400 : 502 }); };
  const [owner, name] = repo.split('/');
  const enc = encodeURIComponent;
  let createdRepo = false;
  let rr = await call('GET', `/repos/${owner}/${name}`);
  if (rr.status === 404 && create) {
    const me = await call('GET', '/user'); if (!me.ok) fail('read the token’s account', me);
    const mk = await call('POST', String(me.j.login).toLowerCase() === owner.toLowerCase() ? '/user/repos' : `/orgs/${owner}/repos`, { name, private: true, auto_init: true });
    if (!mk.ok) fail(`create ${repo}`, mk);
    createdRepo = true; rr = await call('GET', `/repos/${owner}/${name}`);
  }
  if (!rr.ok) fail(`open ${repo}`, rr);
  const branchPath = branch.split('/').map(enc).join('/');
  let parent = null;
  const ref = await call('GET', `/repos/${owner}/${name}/git/ref/heads/${branchPath}`);
  if (ref.ok) parent = ref.j.object?.sha;
  else if (ref.status !== 404) fail(`read the branch ${branch}`, ref);
  else { const def = await call('GET', `/repos/${owner}/${name}/git/ref/heads/${enc(rr.j.default_branch || 'main')}`); if (def.ok) parent = def.j.object?.sha; }
  const tree = [];
  for (const f of files) {
    const b = await call('POST', `/repos/${owner}/${name}/git/blobs`, { content: Buffer.from(f.bytes).toString('base64'), encoding: 'base64' });
    if (!b.ok) fail(`upload ${f.path}`, b);
    tree.push({ path: String(f.path).replace(/^\/+/, ''), mode: '100644', type: 'blob', sha: b.j.sha });
  }
  const t = await call('POST', `/repos/${owner}/${name}/git/trees`, { tree }); if (!t.ok) fail('write the file tree', t);
  const c = await call('POST', `/repos/${owner}/${name}/git/commits`, { message, tree: t.j.sha, parents: parent ? [parent] : [] }); if (!c.ok) fail('make the commit', c);
  const up = ref.ok ? await call('PATCH', `/repos/${owner}/${name}/git/refs/heads/${branchPath}`, { sha: c.j.sha, force: false }) : await call('POST', `/repos/${owner}/${name}/git/refs`, { ref: `refs/heads/${branch}`, sha: c.j.sha });
  if (!up.ok) fail(`move ${branch} to the new commit`, up);
  return { commit: c.j.sha, url: `https://github.com/${owner}/${name}/tree/${branch}`, createdRepo, files: tree.length };
}

/** The local runtime's files under dataDir (d1/<slug>.sqlite, kv/<slug>.json, logs/<slug>.jsonl, outbox.jsonl). */
export function localAdapter(dataDir) {
  const dbFile = (slug) => path.join(dataDir, 'd1', `${slug}.sqlite`);
  const kvFile = (slug) => path.join(dataDir, 'kv', `${slug}.json`);
  const openDb = async (slug, create = false) => { if (!create && !existsSync(dbFile(slug))) return null; const { DatabaseSync } = await import('node:sqlite'); await fsp.mkdir(path.dirname(dbFile(slug)), { recursive: true }); return new DatabaseSync(dbFile(slug)); };
  const kvLoad = async (slug) => { try { return JSON.parse(await fsp.readFile(kvFile(slug), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } };
  const kvSave = async (slug, m) => { await fsp.mkdir(path.dirname(kvFile(slug)), { recursive: true }); const tmp = `${kvFile(slug)}.${process.pid}.tmp`; await fsp.writeFile(tmp, JSON.stringify(m)); await fsp.rename(tmp, kvFile(slug)); };
  const read = async (f) => { try { return await fsp.readFile(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw e; } };
  const lines = (t) => t.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  return {
    kind: 'local', timeTravel: false,
    async query(slug, sql, params = []) { const db = await openDb(slug); if (!db) return { results: [], missing: true }; try { const st = db.prepare(sql); return /^\s*(select|pragma|with)\b/i.test(sql) ? { results: st.all(...params) } : { results: [], changes: Number(st.run(...params).changes) }; } finally { db.close(); } },
    async dump(slug) { const db = await openDb(slug); if (!db) return { sql: 'PRAGMA foreign_keys=OFF;\n', tables: 0, rows: 0, empty: true }; try { return sqliteDump(db); } finally { db.close(); } },
    async restoreSql(slug, sql) {
      const db = await openDb(slug, true);
      try { db.exec('BEGIN IMMEDIATE'); try { for (const t of userTables(db)) db.exec(`DROP ${t.type === 'view' ? 'VIEW' : 'TABLE'} IF EXISTS ${qid(t.name)}`); db.exec(sql); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } finally { db.close(); }
      return sqlSummary(sql);
    },
    async kvGet(slug, k) { const v = (await kvLoad(slug))[k]; if (!v || (v.exp && v.exp < Date.now())) return null; return v.v; },
    async kvPut(slug, k, v, ttlSeconds) { const m = await kvLoad(slug); m[k] = { v: String(v), ...(ttlSeconds ? { exp: Date.now() + ttlSeconds * 1000 } : {}) }; await kvSave(slug, m); },
    async kvDelete(slug, k) { const m = await kvLoad(slug); delete m[k]; await kvSave(slug, m); },
    async kvList(slug, prefix) { const m = await kvLoad(slug); return Object.entries(m).filter(([k, v]) => k.startsWith(prefix) && !(v.exp && v.exp < Date.now())).map(([k, v]) => ({ key: k, value: v.v })); },
    async logs(slug, q) { return { rows: localLogLines(await read(path.join(dataDir, 'logs', `${slug}.jsonl`)), q), source: 'the local runtime log' }; },
    async sends(slug) {
      const own = lines(await read(path.join(dataDir, 'logs', `${slug}.jsonl`))).map((r) => { try { const m = JSON.parse(r.message); return m?.hermoso === 'email' ? { at: r.at, to: m.to, subject: m.subject, template: m.template || null, status: m.status, via: 'site' } : null; } catch { return null; } }).filter(Boolean);
      const admin = lines(await read(path.join(dataDir, 'outbox.jsonl'))).filter((r) => r.site === slug && r.via === 'admin').map((r) => ({ at: r.at, to: r.to, subject: r.subject, template: null, status: r.status || 'sent', via: 'admin' }));
      return [...own, ...admin].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    },
    async sendMail(slug, msg) { await fsp.mkdir(dataDir, { recursive: true }); await fsp.appendFile(path.join(dataDir, 'outbox.jsonl'), JSON.stringify({ at: new Date().toISOString(), site: slug, from: msg.from, to: msg.to, subject: msg.subject, text: msg.text, status: 'sent', via: 'admin' }) + '\n'); return { ok: true }; },
  };
}

/**
 * Your own Cloudflare account. token: an API token with D1, Workers KV Storage, (Workers Observability for logs) and
 * (Email Sending for mail). name(slug) is the D1 database / KV namespace title / Worker script name the deploy created.
 */
export function cloudflareAdapter({ accountId, token, name = (slug) => slug, mailFrom = null, api = 'https://api.cloudflare.com/client/v4', fetchImpl = fetch }) {
  const cache = new Map();
  const cf = async (method, p, body, raw = false) => {
    const r = await fetchImpl(`${api}/accounts/${accountId}${p}`, { method, headers: { authorization: `Bearer ${token}`, ...(raw ? { 'content-type': 'text/plain' } : body ? { 'content-type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch { j = null; }
    if (!r.ok || (j && j.success === false)) throw Object.assign(new Error(`Cloudflare answered ${r.status}${j?.errors?.[0]?.message ? `: ${String(j.errors[0].message).slice(0, 160)}` : ''}`), { status: 502, cfStatus: r.status });
    return j ?? text;
  };
  const d1Id = async (slug) => { const k = `d1:${slug}`; if (cache.has(k)) return cache.get(k); const j = await cf('GET', `/d1/database?name=${encodeURIComponent(name(slug))}&per_page=10`); const hit = (j.result || []).find((d) => d.name === name(slug)); if (hit) cache.set(k, hit.uuid); return hit?.uuid || null; };
  const kvId = async (slug) => { const k = `kv:${slug}`; if (cache.has(k)) return cache.get(k); for (let page = 1; page <= 20; page++) { const j = await cf('GET', `/storage/kv/namespaces?per_page=100&page=${page}`); const hit = (j.result || []).find((n) => n.title === name(slug)); if (hit) { cache.set(k, hit.id); return hit.id; } if ((j.result || []).length < 100) break; } return null; };
  const need = async (slug, fn, what) => { const id = await fn(slug); if (!id) throw Object.assign(new Error(`${slug} has no ${what} yet.`), { status: 404 }); return id; };
  const enc = encodeURIComponent;
  return {
    kind: 'cloudflare', timeTravel: true,
    async query(slug, sql, params = []) { const id = await d1Id(slug); if (!id) return { results: [], missing: true }; const j = await cf('POST', `/d1/database/${id}/query`, { sql, params }); const r = (j.result || [])[0] || {}; return { results: r.results || [], changes: r.meta?.changes }; },
    async dump(slug) {
      const id = await d1Id(slug); if (!id) return { sql: 'PRAGMA foreign_keys=OFF;\n', tables: 0, rows: 0, empty: true };
      let j = await cf('POST', `/d1/database/${id}/export`, { output_format: 'polling' });
      for (let i = 0; i < 30 && j.result?.status !== 'complete'; i++) {
        if (j.result?.status === 'error') throw Object.assign(new Error(`D1 export failed: ${String(j.result?.error || '').slice(0, 160)}`), { status: 502 });
        await new Promise((r) => setTimeout(r, i < 3 ? 300 : 1000));
        j = await cf('POST', `/d1/database/${id}/export`, { output_format: 'polling', current_bookmark: j.result?.at_bookmark });
      }
      const url = j.result?.result?.signed_url; if (!url) throw Object.assign(new Error('D1 export did not finish in time; try again.'), { status: 504 });
      const r = await fetchImpl(url); if (!r.ok) throw Object.assign(new Error(`the D1 export file answered ${r.status}`), { status: 502 });
      const sql = await r.text();
      return { ...sqlSummary(sql), sql };
    },
    async restoreSql(slug, sql) {
      const id = await need(slug, d1Id, 'database');
      const tabs = (await this.query(slug, "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND sql IS NOT NULL")).results.filter((x) => !SKIP_TABLE(x.name));
      await cf('POST', `/d1/database/${id}/query`, { sql: `${tabs.map((t) => `DROP ${t.type === 'view' ? 'VIEW' : 'TABLE'} IF EXISTS ${qid(t.name)};`).join('\n')}\n${sql}` });
      return sqlSummary(sql);
    },
    async timeTravel(slug, timestamp) { const id = await need(slug, d1Id, 'database'); const j = await cf('POST', `/d1/database/${id}/time_travel/restore?timestamp=${enc(timestamp)}`); return { bookmark: j.result?.bookmark || null }; },
    async kvGet(slug, k) { const id = await need(slug, kvId, 'key-value store'); try { const t = await cf('GET', `/storage/kv/namespaces/${id}/values/${enc(k)}`); return typeof t === 'string' ? t : JSON.stringify(t); } catch (e) { if (e.cfStatus === 404) return null; throw e; } },
    async kvPut(slug, k, v, ttlSeconds) { const id = await need(slug, kvId, 'key-value store'); await cf('PUT', `/storage/kv/namespaces/${id}/values/${enc(k)}${ttlSeconds ? `?expiration_ttl=${Math.max(60, ttlSeconds)}` : ''}`, String(v), true); },
    async kvDelete(slug, k) { const id = await need(slug, kvId, 'key-value store'); await cf('DELETE', `/storage/kv/namespaces/${id}/values/${enc(k)}`); },
    async kvList(slug, prefix) { const id = await kvId(slug); if (!id) return []; const out = []; let cursor = ''; for (let i = 0; i < 10; i++) { const j = await cf('GET', `/storage/kv/namespaces/${id}/keys?prefix=${enc(prefix)}&limit=1000${cursor ? `&cursor=${enc(cursor)}` : ''}`); for (const k of j.result || []) out.push({ key: k.name, value: await this.kvGet(slug, k.name) }); cursor = j.result_info?.cursor || ''; if (!cursor) break; } return out; },
    async logs(slug, q) { const j = await cf('POST', '/workers/observability/telemetry/query', telemetryBody(name(slug), q)); return { rows: telemetryRows(j, q), source: 'Workers Logs' }; },
    async sends(slug, q = logQuery({ hours: 72, limit: 500 })) {
      const b = telemetryBody(name(slug), { ...q, level: null }); b.parameters.filters.push({ key: 'hermoso', operation: 'eq', type: 'string', value: 'email' });
      const j = await cf('POST', '/workers/observability/telemetry/query', b);
      return (j?.result?.events?.events || []).map((e) => { const m = e.source && typeof e.source === 'object' ? e.source : (() => { try { return JSON.parse(e.$metadata?.message || ''); } catch { return null; } })(); return m && m.hermoso === 'email' ? { at: new Date(Number(e.timestamp) || Date.now()).toISOString(), to: m.to, subject: m.subject, template: m.template || null, status: m.status, via: 'site' } : null; }).filter(Boolean);
    },
    async sendMail(slug, msg) {
      const from = msg.from || (typeof mailFrom === 'function' ? mailFrom(slug) : mailFrom);
      if (!from) throw Object.assign(new Error('Sending mail from the admin tools needs mailFrom (an address on a domain set up for Email Sending).'), { status: 501 });
      const j = await cf('POST', '/email/sending/send', { to: msg.to, from: { address: from, name: msg.fromName || slug }, subject: msg.subject, text: msg.text, ...(msg.html ? { html: msg.html } : {}) });
      const r = j.result || {}; return { ok: !(r.permanent_bounces || []).length && !(r.suppressed_recipients || []).length };
    },
  };
}

/**
 * The admin tools over one adapter. backups: an R2-shaped bucket where snapshots are kept. origin(slug): the site's address
 * (for reset links). siteName(slug): its display name.
 */
export function createSiteAdmin({ adapter, backups, origin = (slug) => `https://${slug}`, siteName = (slug) => slug }) {
  const readIndex = async (slug) => { const o = await backups.get(BACKUP_INDEX_KEY(slug)); return o ? JSON.parse(await o.text()) : { list: [] }; };
  const tableExists = async (slug, t) => (await adapter.query(slug, "SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [t])).results.length > 0;
  const findUser = async (slug, who) => {
    const l = userLookup(who); if (l.error) throw Object.assign(new Error(l.error), { status: 400 });
    if (!(await tableExists(slug, USERS_TABLE))) throw Object.assign(new Error(`${slug} has no users yet.`), { status: 404 });
    const r = (await adapter.query(slug, `SELECT * FROM ${USERS_TABLE} WHERE ${l.id ? 'id' : 'email'} = ?`, [l.id || l.email])).results[0];
    if (!r) throw Object.assign(new Error(`No user ${who} on ${slug}.`), { status: 404 });
    return r;
  };
  const admin = {
    /** Take a snapshot now (kind: manual | daily | safety). */
    async backup(slug, { kind = 'manual' } = {}) {
      const d = await adapter.dump(slug);
      const id = newBackupId(); const at = Date.now();
      await backups.put(BACKUP_KEY(slug, id), d.sql);
      const { index, drop } = backupIndexPush(await readIndex(slug), { id, at, kind, tables: d.tables, rows: d.rows, bytes: Buffer.byteLength(d.sql) });
      for (const x of drop) await backups.delete(BACKUP_KEY(slug, x));
      await backups.put(BACKUP_INDEX_KEY(slug), JSON.stringify(index));
      return { id, at: new Date(at).toISOString(), kind, tables: d.tables, rows: d.rows };
    },
    async listBackups(slug) { return (await readIndex(slug)).list.map((x) => ({ ...x, at: new Date(x.at).toISOString() })).reverse(); },
    async exportDb(slug) { return adapter.dump(slug); },
    /** Restore a snapshot (or, on Cloudflare, a point in time). A safety snapshot is taken first. */
    async restore(slug, input = {}) {
      const t = restoreTarget(input, { timeTravel: !!adapter.timeTravel }); if (t.error) throw Object.assign(new Error(t.error), { status: 400 });
      const safety = await admin.backup(slug, { kind: 'safety' });
      if (t.timestamp) return { ok: true, ...(await adapter.timeTravel(slug, t.timestamp)), safety: safety.id };
      const o = await backups.get(BACKUP_KEY(slug, t.snapshot)); if (!o) throw Object.assign(new Error(`No snapshot ${t.snapshot}.`), { status: 404 });
      return { ok: true, restored: t.snapshot, ...(await adapter.restoreSql(slug, await o.text())), safety: safety.id };
    },
    async logs(slug, input = {}) { const q = logQuery(input); if (q.error) throw Object.assign(new Error(q.error), { status: 400 }); return adapter.logs(slug, q); },
    async listUsers(slug, { limit = USER_LIMITS.defaultList, offset = 0 } = {}) {
      if (!(await tableExists(slug, USERS_TABLE))) return { users: [], total: 0 };
      const n = Math.max(1, Math.min(USER_LIMITS.maxList, Number(limit) || USER_LIMITS.defaultList));
      const rows = (await adapter.query(slug, `SELECT * FROM ${USERS_TABLE} ORDER BY created DESC LIMIT ? OFFSET ?`, [n, Math.max(0, Number(offset) || 0)])).results;
      const total = (await adapter.query(slug, `SELECT COUNT(*) AS n FROM ${USERS_TABLE}`)).results[0]?.n || 0;
      return { users: rows.map(userView), total: Number(total) };
    },
    /** disable | enable | reset_password. Disable and reset end every session the user has. */
    async updateUser(slug, who, action) {
      if (!USER_ACTIONS.includes(action)) throw Object.assign(new Error(`action is ${USER_ACTIONS.join(', ')}.`), { status: 400 });
      const u = await findUser(slug, who);
      if (action === 'enable') { await adapter.query(slug, `UPDATE ${USERS_TABLE} SET disabled = 0 WHERE id = ?`, [u.id]); return { ok: true, user: userView({ ...u, disabled: 0 }) }; }
      await adapter.kvPut(slug, `revoked:${u.id}`, String(Date.now()));
      if (action === 'disable') { await adapter.query(slug, `UPDATE ${USERS_TABLE} SET disabled = 1 WHERE id = ?`, [u.id]); return { ok: true, user: userView({ ...u, disabled: 1 }) }; }
      const token = crypto.randomBytes(24).toString('base64url');
      await adapter.query(slug, `UPDATE ${USERS_TABLE} SET pw = NULL, salt = NULL WHERE id = ?`, [u.id]);
      await adapter.kvPut(slug, `reset:${token}`, u.id, USER_LIMITS.resetMinutes * 60);
      const mail = resetEmail({ origin: origin(slug), token, siteName: siteName(slug) });
      await adapter.sendMail(slug, { to: u.email, ...mail });
      return { ok: true, user: userView({ ...u, pw: null }), emailed: u.email };
    },
    async deleteUser(slug, who) {
      const u = await findUser(slug, who);
      await adapter.query(slug, `DELETE FROM ${USERS_TABLE} WHERE id = ?`, [u.id]);
      await adapter.kvPut(slug, `revoked:${u.id}`, String(Date.now()));
      return { ok: true, deleted: u.email };
    },
    async emailReport(slug, { days = 30 } = {}) {
      const sends = await adapter.sends(slug, logQuery({ hours: LOG_LIMITS.maxHours, limit: LOG_LIMITS.maxLines }));
      const suppressed = (await adapter.kvList(slug, SUPPRESS_PREFIX)).map((r) => { let v = {}; try { v = JSON.parse(r.value); } catch { v = {}; } return { email: r.key.slice(SUPPRESS_PREFIX.length), reason: v.reason || 'manual', at: v.at || null }; });
      return emailReport(sends, suppressed, { days });
    },
    /** add: true puts an address on the site's suppression list (env.EMAIL refuses it); false takes it off. */
    async setSuppression(slug, email, { add = true, reason = 'manual' } = {}) {
      const e = normEmail(email); if (!isEmail(e)) throw Object.assign(new Error(`"${String(email).slice(0, 60)}" is not an email address.`), { status: 400 });
      if (add) await adapter.kvPut(slug, `${SUPPRESS_PREFIX}${e}`, JSON.stringify({ reason: SUPPRESS_REASONS.includes(reason) ? reason : 'manual', at: Date.now(), source: 'owner' }));
      else await adapter.kvDelete(slug, `${SUPPRESS_PREFIX}${e}`);
      return { ok: true, email: e, suppressed: !!add };
    },
    /** Leads stored in the site's own database by lead forms. */
    async listLeads(slug, { limit = 100 } = {}) {
      if (!(await tableExists(slug, '_hermoso_leads'))) return { leads: [] };
      const rows = (await adapter.query(slug, 'SELECT * FROM _hermoso_leads ORDER BY id DESC LIMIT ?', [Math.max(1, Math.min(1000, Number(limit) || 100))])).results;
      return { leads: rows.map((r) => ({ at: new Date(Number(r.at)).toISOString(), email: r.email, page: r.page, fields: JSON.parse(r.fields || '{}'), ...(r.variant ? { variant: r.variant } : {}) })) };
    },
  };
  return admin;
}
