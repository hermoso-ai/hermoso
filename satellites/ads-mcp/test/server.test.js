import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createAds, memoryCredentialStore, envCredentialStore, PLATFORMS } from '@hermoso/ads';
import { buildTools, callTool, toolName } from '../src/tools.js';
import { createAdsMcpServer } from '../src/server.js';

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body });
    const r = routes.find((x) => String(url).includes(x.match));
    if (!r) throw new Error(`no route for ${url}`);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

const noHooks = { abuse: { check: async () => ({ allow: true }) }, audit: { record: async () => {} } };

test('one tool per operation (not per platform), each with a platform enum and honest annotations', () => {
  const ads = createAds({ credentials: memoryCredentialStore(), fetch: fakeFetch([]), hooks: noHooks });
  const tools = buildTools(ads);
  const names = tools.map((t) => t.name);
  assert.ok(tools.length <= 25, `roster stays small (${tools.length})`);
  for (const n of ['ads_platforms', 'ads_describe', 'ads_list_campaigns', 'ads_create_campaign', 'ads_set_status', 'ads_set_budget', 'ads_delete', 'ads_report', 'ads_search_targeting']) assert.ok(names.includes(n), n);
  const list = tools.find((t) => t.name === 'ads_list_campaigns');
  assert.equal(list.params.platform.enum.length, Object.keys(PLATFORMS).length);
  assert.equal(list.annotations.readOnlyHint, true);
  const del = tools.find((t) => t.name === 'ads_delete');
  assert.equal(del.annotations.destructiveHint, true);
  assert.ok(!del.params.platform.enum.includes('taboola_ads'), 'only platforms that support the op');
  assert.equal(toolName('deleteObject'), 'ads_delete');
  assert.equal(toolName('listAdGroups'), 'ads_list_ad_groups');
});

test('callTool returns AdsErrors as structured isError content', async () => {
  const ads = createAds({ credentials: memoryCredentialStore({ meta: { accessToken: 't' } }), fetch: fakeFetch([]), hooks: noHooks });
  const tool = buildTools(ads).find((t) => t.name === 'ads_set_status');
  const r = await callTool(tool, { platform: 'meta', id: '1', status: 'ACTIVE' });
  assert.equal(r.isError, true);
  assert.equal(JSON.parse(r.content[0].text).kind, 'confirm_required');
  const nc = await callTool(buildTools(createAds({ credentials: memoryCredentialStore(), fetch: fakeFetch([]), hooks: noHooks })).find((t) => t.name === 'ads_list_accounts'), { platform: 'tiktok_ads' });
  assert.equal(JSON.parse(nc.content[0].text).kind, 'not_connected');
});

test('env credential store reads each platform\'s documented variables', async () => {
  const store = envCredentialStore(Object.values(PLATFORMS), { META_ACCESS_TOKEN: 'm', GOOGLE_ADS_REFRESH_TOKEN: 'g', X_ADS_CONSUMER_KEY: 'x' });
  assert.deepEqual(await store.get('default', 'meta'), { accessToken: 'm' });
  assert.deepEqual(await store.get('default', 'google_ads'), { refreshToken: 'g' });
  assert.deepEqual(await store.get('default', 'x_ads'), { consumerKey: 'x' });
  assert.equal(await store.get('default', 'snapchat_ads'), null);
});

test('end to end over MCP: list tools, call ads_platforms and ads_list_campaigns', async () => {
  const fetch = fakeFetch([{ match: '/act_1/campaigns', json: { data: [{ id: '9', name: 'Spring', status: 'PAUSED', effective_status: 'PAUSED', objective: 'OUTCOME_TRAFFIC' }] } }]);
  const ads = createAds({ credentials: memoryCredentialStore({ meta: { accessToken: 't' } }), fetch, hooks: noHooks, platforms: ['meta', 'google_ads'] });
  const server = createAdsMcpServer({ ads });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);

  const { tools } = await client.listTools();
  assert.ok(tools.some((t) => t.name === 'ads_create_campaign'));
  const lc = tools.find((t) => t.name === 'ads_list_campaigns');
  assert.deepEqual(lc.inputSchema.properties.platform.enum, ['meta', 'google_ads']);
  assert.ok(lc.inputSchema.required.includes('platform'));

  const p = await client.callTool({ name: 'ads_platforms', arguments: {} });
  assert.equal(JSON.parse(p.content[0].text).platforms.length, 2);

  const r = await client.callTool({ name: 'ads_list_campaigns', arguments: { platform: 'meta', accountId: '1' } });
  assert.equal(r.isError, undefined);
  assert.equal(JSON.parse(r.content[0].text).items[0].name, 'Spring');
  assert.match(fetch.calls[0].url, /graph\.facebook\.com\/v27\.0\/act_1\/campaigns/);

  const bad = await client.callTool({ name: 'ads_set_budget', arguments: { platform: 'google_ads', accountId: '1', id: '2', amount: 10 } });
  assert.equal(bad.isError, true);
  assert.equal(JSON.parse(bad.content[0].text).kind, 'not_connected');
  await client.close();
});
