import test from 'node:test';
import assert from 'node:assert/strict';
import { adsBridge, publishBridge, loadOpenTools, normalizeTools, classifyCall } from '../src/index.js';

function fakeAds(calls) {
  return {
    createAds: () => ({
      describe: () => [{
        id: 'meta', label: 'Meta Ads',
        ops: {
          listCampaigns: { summary: 'List campaigns in an ad account.', write: false, params: { accountId: { type: 'string', required: true, desc: 'Ad account id.' } } },
          createCampaign: { summary: 'Create a campaign. Always created paused.', write: true, params: { accountId: { type: 'string', required: true }, name: { type: 'string', required: true } } },
          setStatus: { summary: 'Pause or activate.', write: true, params: { id: { type: 'string', required: true }, status: { type: 'string', enum: ['ACTIVE', 'PAUSED'] }, confirm: { type: 'boolean' } } },
          setBudget: { summary: 'Change a budget.', write: true, params: { id: { type: 'string' }, dailyBudget: { type: 'number' } } },
          deleteObject: { summary: 'Delete.', write: true, params: { id: { type: 'string' } } },
        },
      }],
      run: async (platform, op, args) => { calls.push([platform, op, args]); return { ok: true }; },
    }),
  };
}

test('ads bridge: one tool per platform operation, with gates that follow the money', async () => {
  const calls = [];
  const { tools } = normalizeTools(adsBridge(fakeAds(calls)));
  const by = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(by), ['meta_list_campaigns', 'meta_create_campaign', 'meta_set_status', 'meta_set_budget', 'meta_delete_object']);
  assert.deepEqual(by.meta_list_campaigns.inputSchema.required, ['accountId']);
  assert.equal(classifyCall(by.meta_list_campaigns, { accountId: 'a' }).kind, 'read');
  assert.equal(classifyCall(by.meta_create_campaign, { accountId: 'a', name: 'x' }).gated, false, 'born paused');
  assert.equal(classifyCall(by.meta_set_status, { id: '1', status: 'PAUSED' }).gated, false);
  assert.equal(classifyCall(by.meta_set_status, { id: '1', status: 'ACTIVE' }).kind, 'spend');
  assert.equal(classifyCall(by.meta_set_budget, { id: '1', dailyBudget: 9 }).kind, 'spend');
  assert.equal(classifyCall(by.meta_delete_object, { id: '1' }).kind, 'delete');
  await by.meta_list_campaigns.run({ accountId: 'a' });
  assert.deepEqual(calls[0], ['meta', 'listCampaigns', { accountId: 'a' }]);
  assert.deepEqual(adsBridge({}), [], 'a package without createAds yields no tools');
});

test('publish bridge: posting is outward, checking is a read, missing functions are skipped', async () => {
  const sent = [];
  const mod = {
    PUBLISH_CHANNELS: ['x', 'linkedin'],
    createContext: async () => ({ ctx: true }),
    publish: async (ctx, p) => { sent.push([ctx, p]); return { id: 'p1', url: 'https://x.example/p1' }; },
    validatePost: (c, p) => ({ channel: { id: c }, input: p }),
  };
  const { tools } = normalizeTools(publishBridge(mod));
  assert.deepEqual(tools.map((t) => t.name), ['publish_post', 'check_post']);
  const [pub, check] = tools;
  assert.deepEqual(pub.inputSchema.properties.channel.enum, ['x', 'linkedin']);
  assert.equal(classifyCall(pub, { channel: 'x', text: 'hi' }).kind, 'outward');
  assert.equal(classifyCall(check, { channel: 'x' }).kind, 'read');
  assert.deepEqual(await pub.run({ channel: 'x', text: 'hi' }), { id: 'p1', url: 'https://x.example/p1' });
  assert.deepEqual(sent[0], [{ ctx: true }, { channel: 'x', text: 'hi' }]);
});

test('a package with its own tools wins over its bridge', async () => {
  const importer = async (n) => (n === '@hermoso/ads' ? { ...fakeAds([]), getTools: () => [{ name: 'own_tool', description: 'mine', run() {} }] } : fakeAds([]));
  const r = await loadOpenTools({ packages: ['@hermoso/ads'], importer });
  assert.deepEqual(r.tools.map((t) => t.name), ['own_tool']);
  const r2 = await loadOpenTools({ packages: ['@hermoso/ads'], importer: async () => fakeAds([]) });
  assert.equal(r2.tools.length, 5);
  assert.equal(r2.tools[0].group, 'ads');
});
