import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTool, normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools, memoryStore } from '../src/index.js';
import { mockFetch } from './helpers.js';

const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

test('getTools() needs no options, no env and no network, and every tool normalizes', () => {
  const saved = process.env.HERMOSO_API_KEY;
  delete process.env.HERMOSO_API_KEY;
  try {
    const realFetch = globalThis.fetch;
    globalThis.fetch = () => { throw new Error('getTools must not touch the network'); };
    try {
      const tools = getTools();
      assert.ok(tools.length >= 6);
      for (const t of tools) {
        const n = normalizeTool(t);
        assert.equal(n.group, 'creators');
        assert.match(n.name, /^[a-z][a-z0-9_]*$/, `${n.name} is snake_case`);
        assert.equal(n.inputSchema.type, 'object');
        assert.equal(n.inputSchema.additionalProperties, false, `${n.name} closes its schema`);
        assert.ok(n.description.length > 20, `${n.name} has a description`);
      }
      const { tools: norm, duplicates } = normalizeTools(tools);
      assert.deepEqual(duplicates, []);
      assert.equal(new Set(norm.map((t) => t.name)).size, tools.length, 'names are unique');
    } finally { globalThis.fetch = realFetch; }
  } finally { if (saved != null) process.env.HERMOSO_API_KEY = saved; }
});

test('reads classify as read; sending, deleting and spending tools are gated', () => {
  const t = byName(getTools());
  const kind = (name, args = {}) => classifyCall(t[name], args).kind;
  for (const r of ['find_creators', 'creator_profile', 'list_saved_creators', 'list_creator_campaigns', 'get_creator_campaign', 'list_campaign_creators', 'list_campaign_posts', 'creator_campaign_earnings', 'list_creator_opt_outs']) assert.equal(kind(r), 'read', r);
  for (const o of ['invite_creators', 'send_creator_message']) assert.equal(kind(o, { campaignId: 'cc_1' }), 'outward', o);
  for (const d of ['remove_saved_creator', 'delete_creator_campaign', 'remove_creator_opt_out']) assert.equal(kind(d, { ref: 'x' }), 'delete', d);
  assert.equal(kind('request_creator_payout', { participantId: 'cp_1' }), 'spend');
  assert.equal(kind('set_creator_campaign_status', { campaignId: 'cc_1', status: 'active' }), 'spend');
  assert.equal(kind('set_creator_campaign_status', { campaignId: 'cc_1', status: 'reopen' }), 'spend');
  assert.equal(kind('set_creator_campaign_status', { campaignId: 'cc_1', status: 'paused' }), 'write');
  assert.equal(kind('update_creator_campaign', { campaignId: 'cc_1', budgetCents: 100000 }), 'spend');
  assert.equal(kind('update_creator_campaign', { campaignId: 'cc_1', brief: 'new brief' }), 'write');
  assert.equal(kind('create_creator_campaign', { name: 'Spring', budgetCents: 100000, economics: { perPostCents: 1000 } }), 'write');
  for (const w of ['save_creator', 'update_saved_creator', 'review_campaign_post', 'submit_campaign_post', 'mark_creator_paid', 'add_creator_opt_out']) assert.ok(!classifyCall(t[w], {}).gated, w);
});

test('find_creators with no credentials fails naming what to configure, before any network call', async () => {
  const saved = process.env.HERMOSO_API_KEY;
  delete process.env.HERMOSO_API_KEY;
  try {
    const fetch = mockFetch([]);
    const t = byName(getTools({ fetch }));
    await assert.rejects(() => t.find_creators.run({ niche: 'matcha' }), (e) => /HERMOSO_API_KEY/.test(e.message) && e.code === 'no_source');
    assert.equal(fetch.calls.length, 0);
  } finally { if (saved != null) process.env.HERMOSO_API_KEY = saved; }
});

test('end to end: find (hosted source, stubbed fetch) → save → list, and an opt-out hides the creator', async () => {
  const fetch = mockFetch([
    [(u) => u.endsWith('/v1/tools/find_creators'), () => ({ body: { object: 'tool_result', data: { creators: [
      { platform: 'tiktok', handle: 'tea.time', name: 'Tea Time', followers: 52000, posts: 3, medianPlays: 41000, engagementRate: 0.06 },
      { platform: 'tiktok', handle: 'leaf.daily', name: 'Leaf Daily', followers: 18000, posts: 2, medianPlays: 12000, engagementRate: 0.04 },
    ] } } })],
  ]);
  const t = byName(getTools({ apiKey: 'test-key', baseUrl: 'https://api.example.com', fetch, store: memoryStore() }));
  const found = await t.find_creators.run({ niche: 'matcha', platforms: ['tiktok'] });
  assert.equal(fetch.calls[0].url, 'https://api.example.com/v1/tools/find_creators');
  assert.equal(fetch.calls[0].headers.authorization, 'Bearer test-key');
  assert.deepEqual(found.creators.map((c) => c.handle).sort(), ['leaf.daily', 'tea.time']);
  assert.match(t.find_creators.summarize(found), /@tea\.time/);

  const s = await t.save_creator.run({ creator: found.creators.find((c) => c.handle === 'tea.time'), tags: ['shortlist'], notes: 'great hooks' });
  assert.equal(s.created, true);
  await t.update_saved_creator.run({ ref: 'tiktok:tea.time', status: 'contacted' });
  const listed = await t.list_saved_creators.run({ includeTags: true });
  assert.equal(listed.creators.length, 1);
  assert.equal(listed.creators[0].status, 'contacted');
  assert.deepEqual(listed.tags, [{ tag: 'shortlist', count: 1 }]);
  assert.match(t.list_saved_creators.summarize(listed), /@tea\.time/);

  await t.add_creator_opt_out.run({ handle: '@tea.time' });
  assert.equal((await t.list_saved_creators.run({})).creators.length, 0, 'an opted-out creator never comes back');
  assert.equal((await t.list_creator_opt_outs.run({})).length, 1);
  await assert.rejects(() => t.save_creator.run({ creator: { platform: 'tiktok', handle: 'tea.time' } }), (e) => e.code === 'opted_out');
  assert.deepEqual(await t.remove_creator_opt_out.run({ handle: 'tea.time' }), { removed: ['@tea.time'] });
});

test('end to end: campaign → invite → submit a post by hand → approve → earnings → payout record', async () => {
  const sent = [];
  const t = byName(getTools({ store: memoryStore(), mailer: { async send(m) { sent.push(m); } }, linkFor: (p) => `https://example.com/c/${p.id}` }));
  const c = await t.create_creator_campaign.run({ name: 'Spring drop', brandName: 'Example Co', customPlatforms: ['Twitch'], economics: { perPostCents: 1000 }, holdDays: 0 });
  assert.equal(c.status, 'draft');
  assert.match(t.create_creator_campaign.summarize(c), /draft campaign/);
  await t.set_creator_campaign_status.run({ campaignId: c.id, status: 'active' });
  assert.equal((await t.list_creator_campaigns.run({ status: 'active' })).length, 1);

  const inv = await t.invite_creators.run({ campaignId: c.id, creators: [{ displayName: 'Tea Time', email: 'creator@example.com' }, { name: '' }] });
  assert.equal(inv.invited.length, 1);
  assert.equal(inv.skipped.length, 1);
  const pid = inv.invited[0].creator.id;
  assert.equal(inv.invited[0].url, `https://example.com/c/${pid}`);

  const msg = await t.send_creator_message.run({ participantId: pid });
  assert.equal(msg.sent, true);
  assert.equal(sent[0].to, 'creator@example.com');

  await t.review_campaign_creator.run({ participantId: pid, action: 'suspend', reason: 'check' });
  await t.review_campaign_creator.run({ participantId: pid, action: 'reinstate' });
  const creators = await t.list_campaign_creators.run({ campaignId: c.id });
  assert.equal(creators.length, 1);

  await assert.rejects(() => t.submit_campaign_post.run({ participantId: pid, url: 'https://example.com/live/1', platform: 'c:twitch', views: 5000 }), (e) => e.code === 'requirements');
});

test('the deliverable flow runs end to end through the tools with a shared manager', async () => {
  const { createCampaignManager, createOptOutList } = await import('../src/index.js');
  const store = memoryStore();
  const optOut = createOptOutList({ store });
  const campaigns = createCampaignManager({ store, optOut });
  const t = byName(getTools({ store, optOut, campaigns }));
  const c = await t.create_creator_campaign.run({ name: 'Live streams', customPlatforms: ['Twitch'], economics: { perPostCents: 1000 }, holdDays: 0 });
  await t.set_creator_campaign_status.run({ campaignId: c.id, status: 'active' });
  const { invited } = await t.invite_creators.run({ campaignId: c.id, creators: [{ displayName: 'Stream Host' }] });
  const pid = invited[0].creator.id;
  await campaigns.agree(pid, { agree: ['terms', 'disclosure'] });

  const sub = await t.submit_campaign_post.run({ participantId: pid, url: 'https://example.com/live/1', platform: 'c:twitch', views: 5000 });
  assert.equal(sub.submission.status, 'pending_review');
  const posts = await t.list_campaign_posts.run({ campaignId: c.id });
  assert.equal(posts.length, 1);
  assert.match(t.list_campaign_posts.summarize(posts), /pending_review/);

  const ap = await t.review_campaign_post.run({ submissionId: sub.submission.id, action: 'approve' });
  assert.equal(ap.earnedCents, 1000);

  const earn = await t.creator_campaign_earnings.run({ campaignId: c.id });
  assert.equal(earn.totals.payable, 1000);
  assert.match(t.creator_campaign_earnings.summarize(earn), /Stream Host/);

  const po = await t.request_creator_payout.run({ participantId: pid });
  assert.equal(po.payout.status, 'manual', 'the default adapter moves no money');
  const paid = await t.mark_creator_paid.run({ participantId: pid, reference: 'transfer-1' });
  assert.equal(paid.paidCents, 1000);
  assert.equal((await t.creator_campaign_earnings.run({ campaignId: c.id })).totals.paid, 1000);

  const ref = await t.set_creator_referral.run({ participantId: pid, code: 'host10' });
  assert.equal(ref.referral.code, 'HOST10');
  const rec = await t.record_creator_sales.run({ payments: [{ source: 'shop', id: 'o1', at: new Date().toISOString(), amount: 40, currency: 'usd', codes: ['HOST10'] }] });
  assert.equal(rec.added, 1);

  const got = await t.get_creator_campaign.run({ campaignId: c.id });
  assert.equal(got.posts.approved, 1);
  await assert.rejects(() => t.delete_creator_campaign.run({ campaignId: c.id }), (e) => e.code === 'not_deletable');
});
