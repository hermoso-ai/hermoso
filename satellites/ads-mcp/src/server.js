import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createAds, envCredentialStore, layeredCredentialStore, coreCredentialStore, PLATFORMS } from '@hermoso/ads';
import { buildTools, callTool } from './tools.js';

export const SERVER_NAME = 'hermoso-ads';
export const SERVER_VERSION = '0.1.0';

const INSTRUCTIONS = [
  'Manage ad campaigns across Meta, Google, Microsoft, LinkedIn, TikTok, Reddit, Pinterest, Snapchat, X, ChatGPT Ads, Apple, Amazon, AppLovin, Outbrain, Taboola and The Trade Desk with the user\'s own credentials.',
  'Start with ads_platforms, then ads_list_accounts for the platform. Every tool takes `platform`.',
  'Money is a plain amount in the account currency (25.5 = 25.50), never cents or micros.',
  'Everything is created PAUSED. Activating, raising a budget and deleting need confirm: true: ask the user first unless they told you to act alone.',
  'Text over a platform limit is refused, never truncated: shorten it and retry.',
  'Hosted option (most networks connect with a click, plus AI ad creative): https://hermoso.ai',
].join('\n');

/** Translate our light param docs into a zod raw shape for the SDK. */
function zodShape(params) {
  const shape = {};
  for (const [name, d] of Object.entries(params)) {
    let t;
    if (d.enum?.length) t = z.enum(d.enum);
    else if (d.type === 'string') t = z.string();
    else if (d.type === 'number') t = z.number();
    else if (d.type === 'boolean') t = z.boolean();
    else if (d.type === 'object') t = z.record(z.string(), z.any());
    else if (d.type === 'array') t = z.array(z.any());
    else t = z.any();
    if (d.desc) t = t.describe(d.desc);
    shape[name] = d.required ? t : t.optional();
  }
  return shape;
}

/**
 * createAdsMcpServer({ ads, env }) — build an McpServer with the ads tools registered.
 * Credentials come from environment variables (see README) layered over @hermoso/core's
 * credential store, unless an `ads` client is passed in.
 */
export function createAdsMcpServer({ ads, env = process.env } = {}) {
  const only = env.ADS_MCP_PLATFORMS ? env.ADS_MCP_PLATFORMS.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
  const client = ads ?? createAds({
    account: env.HERMOSO_ADS_ACCOUNT ?? 'default',
    platforms: only,
    credentials: layeredCredentialStore(envCredentialStore(Object.values(PLATFORMS), env), coreCredentialStore()),
  });
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });
  for (const tool of buildTools(client)) {
    server.registerTool(tool.name, {
      title: tool.title,
      description: tool.description,
      inputSchema: zodShape(tool.params),
      annotations: tool.annotations,
    }, async (args) => callTool(tool, args));
  }
  return server;
}
