#!/usr/bin/env node
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './server.js';

const args = process.argv.slice(2);
const flag = (name) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : undefined; };
const port = Number(flag('port') ?? process.env.PORT) || 3030;
const host = flag('host') || process.env.HOST || '127.0.0.1';
const token = process.env.FREE_TOOLS_TOKEN || '';
const open = process.env.FREE_TOOLS_PUBLIC === '1';
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const loopback = ['127.0.0.1', '::1', 'localhost'].includes(host);

if (!loopback && !token && !open) {
  console.error(`Refusing to listen on ${host} without a token: the AI tools run on your model keys. Set FREE_TOOLS_TOKEN (callers send Authorization: Bearer <token>), or FREE_TOOLS_PUBLIC=1 to let anyone use them.`);
  process.exit(1);
}
if (!existsSync(join(dist, 'index.html'))) console.warn('No build found. Run `npm run build` first.');

createServer(createApp({ distDir: dist, trustProxy: process.env.TRUST_PROXY === '1', token: open ? '' : token }))
  .listen(port, host, () => console.log(`Free tools on http://${host.includes(':') ? `[${host}]` : host}:${port}${token && !open ? '  (AI tools need the token)' : ''}`));
