import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools, PLATFORMS, memoryCredentialStore } from '../src/index.js';

test('getTools: one tool per platform and operation, all 16 platforms, the shared shape', () => {
  const { tools, duplicates } = normalizeTools(getTools(), { group: 'ads' });
  assert.deepEqual(duplicates, []);
  for (const id of Object.keys(PLATFORMS)) assert.ok(tools.some((t) => t.name.startsWith(`${id}_`)), id);
  assert.equal(Object.keys(PLATFORMS).length, 16);
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.equal(classifyCall(by.meta_list_campaigns, {}).kind, 'read');
  assert.equal(classifyCall(by.meta_create_campaign, { name: 'x' }).gated, false, 'created paused: a plain write');
  assert.equal(classifyCall(by.meta_set_status, { status: 'PAUSED' }).gated, false);
  assert.equal(classifyCall(by.meta_set_status, { status: 'ACTIVE' }).kind, 'spend');
  assert.equal(classifyCall(by.google_ads_set_budget, {}).kind, 'spend');
  assert.equal(classifyCall(by.meta_delete_object, {}).kind, 'delete');
  assert.equal(classifyCall(by.google_ads_update_campaign, { dailyBudget: 50 }).kind, 'spend');
});

test('a tool runs through the client with stored credentials and a stubbed transport', async () => {
  const calls = [];
  const fetch = async (url) => { calls.push(String(url)); return new Response(JSON.stringify({ data: [{ id: '1', name: 'Spring', status: 'PAUSED', objective: 'OUTCOME_SALES' }] }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const credentials = memoryCredentialStore({ meta: { accessToken: 'token-for-tests' } });
  const t = Object.fromEntries(getTools({ credentials, fetch }).map((x) => [x.name, x]));
  const out = await t.meta_list_campaigns.run({ accountId: 'act_123' });
  assert.ok(calls[0].includes('act_123'));
  assert.ok(JSON.stringify(out).includes('Spring'));
  const plats = await t.list_ad_platforms.run({});
  assert.equal(plats.platforms.length, 16);
});

test('getTools reads ad platform credentials from the environment, like the standalone ads MCP server', async () => {
  const planted = 'EAA-not-a-real-value-1';
  const fetch = async () => new Response(JSON.stringify({ error: { message: `Malformed access token ${planted}`, type: 'OAuthException', code: 190 } }), { status: 400, headers: { 'content-type': 'application/json' } });
  const tools = getTools({ env: { META_ACCESS_TOKEN: planted }, fetch });
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  const listed = await by.list_ad_platforms.run({});
  assert.equal(listed.platforms.find((p) => p.id === 'meta').connected, true);
  assert.equal(listed.platforms.find((p) => p.id === 'pinterest_ads').connected, false);
  await assert.rejects(by.meta_list_accounts.run({}), (e) => e.kind === 'auth' && /rejected the credentials/.test(e.message) && !e.message.includes(planted) && /\[redacted\]/.test(e.message));
});
