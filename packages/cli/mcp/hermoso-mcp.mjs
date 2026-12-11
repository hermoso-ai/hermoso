#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerTools, instructionsFor, parseToolScope } from './tools.mjs';
import { API_BASE, connectedProviders } from './client.mjs';
import { envSetting } from './env-setting.mjs';

import { createRequire } from 'node:module';
const PKG_VERSION = (() => { try { return createRequire(import.meta.url)('../package.json').version || '0.0.0'; } catch { return '0.0.0'; } })();

const _scope = parseToolScope(envSetting('TOOLS', { emptyFallsThrough: true }));
if (_scope.error) { console.error(`[hermoso-mcp] ${_scope.error}`); process.exit(1); }
const server = new McpServer({ name: 'hermoso-mcp', version: PKG_VERSION }, {
  instructions: instructionsFor(_scope),
});
const _conn = await connectedProviders();
registerTools(server, { only: _scope.groups, lean: !!_scope.lean, directory: _scope.directory || false, app: _scope.app || null, connectors: _conn });

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`[hermoso-mcp] ready · API ${API_BASE}`);
