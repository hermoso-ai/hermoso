
import { createServer as createHttpServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileStore, serveFile } from '@hermoso/core';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './server.js';
import { buildRoster, defaultDataDir } from './roster.js';

export const VERSION = (() => { try { return createRequire(import.meta.url)('../package.json').version; } catch { return '0.0.0'; } })();

async function factory(opts) {
  const roster = opts.roster || await buildRoster(opts);
  const context = async () => ({ brand: await roster.brand.get(), memory: roster.memory });
  const files = opts.files === false ? null : opts.files || fileStore({ dir: join(opts.dataDir || defaultDataDir(), 'files'), baseUrl: opts.baseUrl || '' });
  return { roster, files, make: (extra = {}) => createMcpServer({ tools: roster.tools, scope: opts.scope, coreTools: opts.coreTools, version: VERSION, context, files, ...extra }) };
}

/** Serve over stdio. stdout is the protocol channel: log to stderr only. */
export async function serveStdio(opts = {}) {
  const { roster, make } = await factory(opts);
  const { server, listed } = make();
  await server.connect(new StdioServerTransport());
  console.error(`[hermoso-mcp] ready on stdio · ${listed().length} tools${roster.missing.length ? ` · not installed: ${roster.missing.join(', ')}` : ''}`);
  return server;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
const sameToken = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

/**
 * Serve Streamable HTTP at /mcp (stateless: a fresh server per request, so any number of clients can connect).
 * Binding beyond loopback requires a bearer token (MCP_TOKEN), because the tools act on the user's accounts.
 */
export async function serveHttp({ port = 3333, host = '127.0.0.1', token = process.env.MCP_TOKEN, path = '/mcp', ...opts } = {}) {
  if (!LOOPBACK.has(host) && !token) throw new Error('Set MCP_TOKEN (a long random string) before serving MCP beyond this machine.');
  let bound = null;
  const publicUrl = opts.publicUrl || process.env.HERMOSO_PUBLIC_URL || '';
  const origin = () => publicUrl || (bound ? `http://${host.includes(':') ? `[${host}]` : host}:${bound}` : '');
  const { roster, files, make } = await factory({ ...opts, baseUrl: origin });
  const listedCount = make().listed().length;
  const http = createHttpServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, tools: listedCount, version: VERSION })); }
    if (files && url.pathname.startsWith('/files/')) {
      const authed = !!token && sameToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), token);
      return void await serveFile(files, req, res, { authorized: authed || (!token && LOOPBACK.has(host)) });
    }
    if (url.pathname !== path) { res.writeHead(404).end(); return; }
    if (token && !sameToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), token)) {
      res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' });
      return res.end(JSON.stringify({ error: 'Missing or wrong bearer token.' }));
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST', 'content-type': 'application/json' });
      return res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. This server is stateless: POST only.' }, id: null }));
    }
    let body;
    try {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 4_000_000) throw new Error('Request too large.'); chunks.push(c); }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
    } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32700, message: e.message }, id: null }));
    }
    const ip = req.socket.remoteAddress || null;
    const { server } = make({ ip });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null })); }
    }
  });
  await new Promise((resolve, reject) => { http.once('error', reject); http.listen(port, host, resolve); });
  const addr = http.address();
  bound = addr.port;
  console.error(`[hermoso-mcp] ready on http://${host}:${addr.port}${path} · ${listedCount} tools${token ? ' · bearer token required' : ''}`);
  return { http, port: addr.port, close: () => new Promise((r) => http.close(r)) };
}
