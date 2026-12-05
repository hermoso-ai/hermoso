import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as core from '@hermoso/core';
import * as publish from '@hermoso/publish';
import * as email from '@hermoso/email';
import * as phone from '@hermoso/phone';
import * as crm from '@hermoso/crm';
import { createAgent } from '@hermoso/agent';
import { createMcpServer, buildRoster, accessStore, keyAllows, keyFromPath, looksLikeAccessKey, parseDuration } from '@hermoso/mcp';
import { createLocalRuntime } from '@hermoso/launch';
import { createApp as createFreeTools } from '@hermoso/free-tools/src/server.js';
import { createWebhooks } from './webhooks.js';

const VERSION = (() => { try { return createRequire(import.meta.url)('../package.json').version; } catch { return '0.0.0'; } })();
const MAX_BODY = 16 * 1024 * 1024;

const sameToken = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * The bearer token: HERMOSO_SERVER_TOKEN (or MCP_TOKEN), else one generated into the data directory.
 * `source` is 'env', 'file' (read back), 'generated' (written to the file now) or 'unsaved' (generated, but the file could
 * not be written, so it lasts until the server stops).
 */
export async function serverToken({ env = process.env, dataDir }) {
  if (env.HERMOSO_SERVER_TOKEN || env.MCP_TOKEN) return { token: env.HERMOSO_SERVER_TOKEN || env.MCP_TOKEN, generated: false, source: 'env' };
  const file = path.join(dataDir, 'server-token');
  const existing = (await fsp.readFile(file, 'utf8').catch(() => '')).trim();
  if (existing) return { token: existing, generated: false, file, source: 'file' };
  const token = crypto.randomBytes(32).toString('base64url');
  try {
    await fsp.mkdir(dataDir, { recursive: true });
    await fsp.writeFile(file, token + '\n', { mode: 0o600 });
    return { token, generated: true, file, source: 'generated' };
  } catch (e) {
    return { token, generated: true, file, source: 'unsaved', error: e?.code || 'write failed' };
  }
}

/** The start-up line about the token. Logs are often shipped elsewhere, so the token itself is printed only when it could
 *  not be saved anywhere (it is then the one way to learn it); otherwise only its first characters and where to read it. */
export function tokenNote({ token, source, file, error }) {
  const masked = `${String(token).slice(0, 4)}…`;
  if (source === 'env') return `Access token for /mcp and /api: ${masked} (from HERMOSO_SERVER_TOKEN)`;
  if (source === 'unsaved') return `Generated an access token for /mcp and /api, but could not save it to ${file} (${error}), so it is shown once here and changes when the server restarts: ${token}\n  Set HERMOSO_SERVER_TOKEN to keep one.`;
  const verb = source === 'generated' ? 'Generated an access token' : 'Access token';
  return `${verb} for /mcp and /api: ${masked} (read it with: cat ${file})`;
}

async function readRaw(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error('Request too large.'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
const sendJson = (res, status, body, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra }); res.end(JSON.stringify(body)); };

/**
 * createHermosoServer({ env?, dataDir?, port?, host?, packages?, packageOptions?, worker?, launchBuilder? })
 * Returns { server, listen(), close(), roster, agent, token, runWorkerOnce() }.
 */
/** An IPv6 address → its /64 (the first four groups, `::` expanded), so one network is one throttle bucket. */
export function ipv6Prefix64(ip) {
  const a = String(ip).split('%')[0].toLowerCase();
  const [head, tail = null] = a.split('::');
  const h = head ? head.split(':') : []; const t = tail ? tail.split(':') : [];
  const groups = tail === null ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return groups.slice(0, 4).map((g) => (g || '0').replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export async function createHermosoServer(opts = {}) {
  const env = opts.env || process.env;
  const dataDir = path.resolve(opts.dataDir || env.HERMOSO_DATA_DIR || './data');
  process.env.HERMOSO_DATA_DIR ||= dataDir;
  const port = Number(opts.port ?? env.PORT ?? 3000);
  const publicUrl = env.HERMOSO_PUBLIC_URL || '';
  const accountId = env.HERMOSO_ACCOUNT || undefined;
  const tokenInfo = await serverToken({ env, dataDir });
  const { token } = tokenInfo;

  let boundPort = port;
  const localUrl = () => env.HERMOSO_LOCAL_URL || `http://localhost:${boundPort}`;
  const files = opts.files || core.fileStore({ dir: path.join(dataDir, 'files'), baseUrl: () => publicUrl || localUrl() });

  const queue = opts.queue || core.queue;
  const publishCtx = await publish.createContext({ queue, ...(opts.publishOptions || {}) });

  const launchDir = path.join(dataDir, 'launch');
  const launchRt = createLocalRuntime({ dir: path.join(launchDir, 'runtime'), port: Number(env.LAUNCH_PREVIEW_PUBLIC_PORT || port) });

  const packageOptions = {
    '@hermoso/publish': { context: publishCtx },
    '@hermoso/launch': { dir: launchDir, runtime: launchRt },
    ...(opts.packageOptions || {}),
  };
  const roster = await buildRoster({ dataDir, packageOptions, ...(opts.packages ? { packages: opts.packages } : {}) });
  const agent = await createAgent({ dataDir, packageOptions, memory: roster.memory, brand: roster.brand, files, account: accountId || null, ...(opts.packages ? { packages: opts.packages } : {}), ...(opts.agentOptions || {}) });
  const webhooks = createWebhooks({ env, dataDir, publishCtx, publish, email, phone, crm, queue, publicUrl, accountId });
  const freeDir = path.dirname(createRequire(import.meta.url).resolve('@hermoso/free-tools/package.json'));
  if (!existsSync(path.join(freeDir, 'dist', 'index.html'))) {
    try { execFileSync(process.execPath, [path.join(freeDir, 'build.mjs')], { cwd: freeDir, stdio: 'ignore', timeout: 60_000 }); }
    catch (e) { console.error(`[hermoso] could not build the free tools pages: ${e.message}`); }
  }
  const freeTools = createFreeTools({ distDir: path.join(freeDir, 'dist'), trustProxy: env.TRUST_PROXY === '1' });
  const freePublic = env.FREE_TOOLS_PUBLIC === '1';

  const requestOrigin = (req) => {
    const fwd = env.TRUST_PROXY === '1';
    const host = String((fwd && req.headers['x-forwarded-host']) || req.headers.host || '').split(',')[0].trim();
    const proto = String((fwd && req.headers['x-forwarded-proto']) || 'http').split(',')[0].trim();
    return /^[A-Za-z0-9.\-:[\]]+$/.test(host) && /^https?$/.test(proto) ? `${proto}://${host}` : localUrl();
  };
  const bearerOf = (req) => String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const authorized = (req) => sameToken(bearerOf(req), token);
  const access = opts.access || accessStore({ dataDir });
  const clientIp = (req) => {
    const fwd = env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop() : '';
    const ip = String(fwd || req.socket.remoteAddress || '');
    return ip.includes(':') && !ip.startsWith('::ffff:') ? ipv6Prefix64(ip) : ip;
  };
  const pairFailures = new Map();
  const PAIR_TABLE_MAX = Number(opts.pairTableMax) || 10_000;
  const PAIR_WINDOW_MS = Number(opts.pairWindowMs) || 3_600_000;
  const sweepPairFailures = () => { if (pairFailures.size < PAIR_TABLE_MAX) return; const t = Date.now(); for (const [k, v] of pairFailures) if (v.reset < t) pairFailures.delete(k); };
  const pairBlocked = (req) => { const a = pairFailures.get(clientIp(req)); return !!a && a.reset > Date.now() && a.n >= 30; };
  const pairFailed = (req) => {
    const ip = clientIp(req); const t = Date.now();
    sweepPairFailures();
    let a = pairFailures.get(ip);
    if (!a || a.reset < t) { if (pairFailures.size >= PAIR_TABLE_MAX) return; a = { n: 0, reset: t + PAIR_WINDOW_MS }; pairFailures.set(ip, a); }
    a.n++;
  };
  const pairTableFull = (req) => { sweepPairFailures(); return pairFailures.size >= PAIR_TABLE_MAX && !pairFailures.has(clientIp(req)); };
  const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
  const toolListOf = (v) => {
    if (v == null) return null;
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) throw badRequest('tools must be a list of tool names.');
    return v;
  };
  const boolOf = (v, name) => { if (v == null) return false; if (typeof v !== 'boolean') throw badRequest(`${name} must be true or false.`); return v; };
  const durationOf = (v) => { try { return parseDuration(v); } catch (e) { throw badRequest(e.message); } };
  const mcpScope = env.MCP_SCOPE === 'lean' ? 'lean' : 'all';
  const listedTools = createMcpServer({ tools: roster.tools, version: VERSION, scope: mcpScope }).listed().length;
  const mcpContext = async () => ({ brand: await roster.brand.get(), memory: roster.memory, account: accountId });

  async function mcp(req, res, key = null) {
    if (req.method !== 'POST') return sendJson(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. This server is stateless: POST only.' }, id: null }, { allow: 'POST' });
    let body;
    try { body = JSON.parse((await readRaw(req)).toString('utf8') || 'null'); }
    catch (e) { return sendJson(res, e.status || 400, { jsonrpc: '2.0', error: { code: -32700, message: e.message }, id: null }); }
    const tools = key ? roster.tools.filter((t) => keyAllows(key, t)) : roster.tools;
    const { server } = createMcpServer({ tools, version: VERSION, context: mcpContext, ip: req.socket.remoteAddress || null, scope: mcpScope, files: publicUrl ? files : files.at(requestOrigin(req)) });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  async function api(req, res, pathname, query) {
    if (pathname === '/api/access/keys' && req.method === 'GET') return sendJson(res, 200, { keys: await access.list() });
    if (pathname === '/api/tools' && req.method === 'GET') return sendJson(res, 200, { tools: roster.tools.map((t) => ({ name: t.name, group: t.group, core: t.core, description: t.description })) });
    if (pathname === '/api/webhooks' && req.method === 'GET') return sendJson(res, 200, { deliveries: await webhooks.recent({ limit: Number(query.get('limit')) || 50 }) });
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only.' });
    let b;
    try { b = JSON.parse((await readRaw(req)).toString('utf8') || '{}'); } catch { return sendJson(res, 400, { error: 'Send JSON.' }); }
    if (pathname === '/api/agent/chat') {
      if (!String(b.message || '').trim()) return sendJson(res, 400, { error: 'Say something to the agent.' });
      return sendJson(res, 200, await agent.run({ message: String(b.message), sessionId: b.sessionId }));
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return sendJson(res, 400, { error: 'Send a JSON object.' });
    if (pathname === '/api/access/keys') {
      const r = await access.createKey({ kind: 'link', name: b.name, readOnly: boolOf(b.readOnly, 'readOnly'), tools: toolListOf(b.tools), expiresInMs: durationOf(b.expires) });
      const origin = publicUrl || requestOrigin(req);
      return sendJson(res, 200, { ...r, url: `${origin}/mcp/${r.key}`, note: 'Shown once. Paste the url into the connector settings of claude.ai or ChatGPT. Revoke it with POST /api/access/keys/<id>/revoke.' });
    }
    const rv = /^\/api\/access\/keys\/([a-f0-9]{12})\/revoke$/.exec(pathname);
    if (rv) return (await access.revoke(rv[1])) ? sendJson(res, 200, { revoked: rv[1] }) : sendJson(res, 404, { error: 'No live key with that id.' });
    if (pathname === '/api/access/pairing-codes') return sendJson(res, 200, { ...(await access.createPairingCode({ name: b.name, readOnly: boolOf(b.readOnly, 'readOnly'), tools: toolListOf(b.tools) })), note: 'Single use, valid for ten minutes. Enter it with this server\'s address where you are asked to pair a self-hosted Hermoso.' });
    if (pathname === '/api/agent/approve') return sendJson(res, 200, await agent.approve(String(b.token || ''), { sessionId: b.sessionId }));
    if (pathname === '/api/agent/reject') return sendJson(res, 200, await agent.reject(String(b.token || ''), { sessionId: b.sessionId }));
    return sendJson(res, 404, { error: 'Not found.' });
  }

  async function pair(req, res) {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only.' }, { allow: 'POST' });
    if (pairBlocked(req)) return sendJson(res, 429, { error: 'Too many failed pairing attempts from this address. Try again later.' });
    if (pairTableFull(req)) return sendJson(res, 429, { error: 'This server is refusing new pairing attempts for now after many failed ones. Try again later.' });
    let b;
    try { b = JSON.parse((await readRaw(req)).toString('utf8') || 'null'); } catch { return sendJson(res, 400, { error: 'Send JSON.' }); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return sendJson(res, 400, { error: 'Send a JSON object.' });
    if (!Array.isArray(b.tools) || !b.tools.length || b.tools.length > 2000 || !b.tools.every((x) => typeof x === 'string')) return sendJson(res, 400, { error: 'tools must be a non-empty list of tool names.' });
    const r = await access.redeemPairingCode(String(b.code || ''), { tools: b.tools, available: roster.tools.map((t) => t.name), client: b.client });
    if (!r) { pairFailed(req); return sendJson(res, 401, { error: 'This pairing code is not valid, was already used or has expired. Make a new one on your Hermoso server.' }); }
    const served = roster.tools.filter((t) => keyAllows(r.record, t)).map((t) => t.name);
    if (!served.length) { await access.revoke(r.record.id); return sendJson(res, 409, { error: 'This server has none of the tools that app uses, so nothing was paired.' }); }
    return sendJson(res, 200, { token: r.key, id: r.record.id, tools: served, readOnly: r.record.readOnly, server: 'hermoso', version: VERSION });
  }

  /** <slug>.localhost (or <slug>.LAUNCH_BASE_DOMAIN) → the Launch runtime. */
  const previewSlug = (host) => {
    const name = String(host || '').split(':')[0].toLowerCase();
    const base = (env.LAUNCH_BASE_DOMAIN || 'localhost').toLowerCase();
    if (!name.endsWith(`.${base}`)) return null;
    const sub = name.slice(0, -(base.length + 1));
    return /^[a-z0-9-]{3,60}$/.test(sub) ? sub : null;
  };
  async function preview(req, res) {
    const raw = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readRaw(req);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const r = await launchRt.handle(new Request(new URL(req.url, `http://${req.headers.host}`), { method: req.method, headers, body: raw, redirect: 'manual' }));
    const out = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
    const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
    if (cookies.length) out['set-cookie'] = cookies;
    res.writeHead(r.status, out);
    res.end(Buffer.from(await r.arrayBuffer()));
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const { pathname } = url;
    try {
      if (previewSlug(req.headers.host)) return await preview(req, res);
      if (pathname === '/health') return sendJson(res, 200, { ok: true, version: VERSION, tools: listedTools, packages: roster.loaded, missing: roster.missing, errors: roster.errors });
      if (pathname.startsWith('/files/')) return void await core.serveFile(files, req, res, { authorized: authorized(req) });
      if (pathname.startsWith('/webhooks/')) {
        const raw = req.method === 'GET' ? Buffer.alloc(0) : await readRaw(req);
        const r = await webhooks.handle({ method: req.method, pathname, query: Object.fromEntries(url.searchParams), raw, headers: req.headers, url: req.url });
        if (!r) return sendJson(res, 404, { error: 'Not found.' });
        if (r.text != null) { res.writeHead(r.status, { 'content-type': r.type || 'text/plain; charset=utf-8' }); return res.end(r.text); }
        return sendJson(res, r.status, r.body);
      }
      if (pathname.startsWith('/api/tools/')) {
        if (!freePublic && req.method === 'POST' && !authorized(req)) return sendJson(res, 401, { error: 'The AI free tools on this server need its token (or set FREE_TOOLS_PUBLIC=1).' }, { 'www-authenticate': 'Bearer' });
        return freeTools(req, res);
      }
      if (pathname === '/tools') { res.writeHead(301, { location: '/tools/' }); return res.end(); }
      if (pathname.startsWith('/tools/')) {
        const rest = pathname.slice('/tools'.length);
        if (!rest.endsWith('/') && !path.extname(rest)) { res.writeHead(301, { location: `${pathname}/` }); return res.end(); }
        req.url = rest + url.search;
        return freeTools(req, res);
      }
      const linkKey = keyFromPath(pathname);
      if (linkKey) {
        const rec = await access.verify(linkKey);
        if (!rec) return sendJson(res, 401, { error: 'This connector link is not valid, has expired or was revoked. Make a new one on your Hermoso server.' });
        return await mcp(req, res, rec);
      }
      if (pathname === '/relay/pair') return await pair(req, res);
      if (pathname === '/mcp' && !authorized(req) && looksLikeAccessKey(bearerOf(req))) {
        const rec = await access.verify(bearerOf(req));
        if (rec) return await mcp(req, res, rec);
      }
      if (pathname === '/mcp' || pathname.startsWith('/api/')) {
        if (!authorized(req)) return sendJson(res, 401, { error: 'Missing or wrong bearer token.' }, { 'www-authenticate': 'Bearer' });
        return pathname === '/mcp' ? await mcp(req, res) : await api(req, res, pathname, url.searchParams);
      }
      if (pathname === '/') return sendJson(res, 200, { name: 'Hermoso', version: VERSION, health: '/health', mcp: '/mcp', agent: '/api/agent/chat', freeTools: '/tools/', docs: 'https://github.com/hermoso-ai/hermoso' });
      return sendJson(res, 404, { error: 'Not found.' });
    } catch (e) {
      if (res.headersSent) { try { res.end(); } catch {  } return; }
      sendJson(res, e.status && e.status < 600 ? e.status : 500, { error: e.message || 'Something went wrong.' });
    }
  });

  const workerId = `server-${process.pid}`;
  async function runWorkerOnce() {
    try { return await publish.workQueue(publishCtx, { workerId }); }
    catch (e) { console.error(`[hermoso] scheduler: ${e.message}`); return null; }
  }
  let timer = null;
  let builder = null;

  return {
    server, roster, agent, token, webhooks, access, launchRuntime: launchRt, runWorkerOnce, publishCtx, files, listedTools,
    tokenNote: tokenNote(tokenInfo),
    async listen({ host = env.HOST || '0.0.0.0' } = {}) {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
      boundPort = server.address().port;
      const every = Number(env.WORKER_INTERVAL_MS || 15_000);
      if (opts.worker !== false && every > 0) { timer = setInterval(runWorkerOnce, every); timer.unref?.(); runWorkerOnce(); }
      if ((opts.launchBuilder ?? env.LAUNCH_BUILDER) !== 'off' && opts.launchBuilder !== false) {
        try {
          const { createBuilder } = await import('@hermoso/launch-app/server.mjs');
          builder = await createBuilder({ port: Number(env.LAUNCH_BUILDER_PORT || 5173), previewPort: Number(env.LAUNCH_BUILDER_PREVIEW_PORT || 8787), dataDir: path.join(dataDir, 'launch-builder'), env });
          await builder.listen();
        } catch (e) { console.error(`[hermoso] Launch builder not started: ${e.message}`); builder = null; }
      }
      return { port: server.address().port, builder: !!builder };
    },
    async close() {
      if (timer) clearInterval(timer);
      if (builder) await builder.close().catch(() => {});
      await new Promise((r) => server.close(r));
      await launchRt.close?.();
    },
  };
}
