#!/usr/bin/env node

import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createAdsMcpServer, SERVER_VERSION } from '../src/server.js';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };

if (flag('version')) { console.log(SERVER_VERSION); process.exit(0); }
if (flag('help')) {
  console.log('Usage: hermoso-ads-mcp [--http] [--port 3333] [--host 127.0.0.1]\nCredentials are read from environment variables; see the README.');
  process.exit(0);
}

if (!flag('http')) {
  const server = createAdsMcpServer();
  await server.connect(new StdioServerTransport());
} else {
  const port = Number(opt('port', process.env.PORT ?? 3333));
  const host = opt('host', '127.0.0.1');
  const token = process.env.ADS_MCP_HTTP_TOKEN ?? '';
  const local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!local && !token) {
    console.error('Refusing to listen on a non-local address without ADS_MCP_HTTP_TOKEN: this server can spend money on your ad accounts.');
    process.exit(1);
  }
  const authorized = (req) => {
    if (!token) return true;
    const got = Buffer.from(String(req.headers.authorization ?? ''));
    const want = Buffer.from(`Bearer ${token}`);
    return got.length === want.length && timingSafeEqual(got, want);
  };

  createServer(async (req, res) => {
    if (!req.url?.startsWith('/mcp')) { res.writeHead(404).end(); return; }
    if (!authorized(req)) { res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"unauthorized"}'); return; }
    const server = createAdsMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      let body;
      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
      }
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e?.message ?? e) }));
    }
  }).listen(port, host, () => console.error(`hermoso-ads-mcp listening on http://${host}:${port}/mcp`));
}
