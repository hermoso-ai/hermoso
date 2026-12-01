#!/usr/bin/env node
import { createHermosoServer } from './server.js';

const s = await createHermosoServer();
const { port, builder } = await s.listen();
console.log(`Hermoso on http://localhost:${port}  ·  ${s.listedTools} tools from ${s.roster.loaded.length} packages`);
console.log(`  MCP:      POST http://localhost:${port}/mcp            (Authorization: Bearer <token>)`);
console.log(`  Agent:    POST http://localhost:${port}/api/agent/chat`);
console.log(`  Tools:    http://localhost:${port}/tools/`);
console.log(`  Files:    http://localhost:${port}/files/   (what the tools make; links in tool results are signed)`);
if (builder) console.log(`  Launch:   http://localhost:${process.env.LAUNCH_BUILDER_PORT || 5173}  (the chat builder; runs on your own model key)`);
if (s.roster.missing.length) console.log(`  Not installed: ${s.roster.missing.join(', ')}`);
for (const e of s.roster.errors) console.log(`  Could not load ${e.package}: ${e.error}`);
if (s.tokenNote) console.log(`  ${s.tokenNote}`);
const stop = async () => { await s.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
