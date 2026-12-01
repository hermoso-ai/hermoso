import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCampaignManager, officialMetricsReader, manualMetricsReader, manualPayouts, isoDurationSeconds, statusWord } from '../src/campaigns/index.js';
import { createOptOutList } from '../src/optout.js';
import { mockFetch, recordHooks } from './helpers.js';

const DAY = 86400_000;
const T0 = Date.UTC(2027, 3, 1);
const VID = 'https://www.youtube.com/shorts/vid12345678';

function ytFetch(views = 40000, { published = new Date(T0 + 3600_000).toISOString(), title = 'My matcha ritual #ad' } = {}) {
  return mockFetch([
    [(u) => u.includes('/youtube/v3/videos'), () => ({ body: { items: [{ id: 'vid12345678', snippet: { publishedAt: published, title, description: '', channelId: 'UCzzzzzzzzzzzzzzzzzzzzzz' }, statistics: { viewCount: String(views), likeCount: String(Math.round(views / 20)), commentCount: '40' }, contentDetails: { duration: 'PT45S' } }] } })],
    [(u) => u.includes('/youtube/v3/channels'), () => ({ body: { items: [{ snippet: { customUrl: '@Tea.Time' } }] } })],
  ]);
}

async function setup({ fetch = ytFetch(), payouts, mailer, now } = {}) {
  let t = T0;
  const clock = now || (() => t);
  const optOut = createOptOutList();
  const mgr = createCampaignManager({ optOut, metrics: officialMetricsReader({ youtube: { apiKey: 'YTKEY' }, fetch }), payouts, mailer, now: clock, linkFor: (p) => `https://brand.test/c/${p.id}` });
  const c = await mgr.createCampaign({ name: 'Matcha month', brandName: 'Leafy', platforms: ['youtube'], customPlatforms: ['Twitch'], economics: { perPostUsd: 10, ratePer1kUsd: 1 }, budgetUsd: 1000, holdDays: 7 });
  await mgr.setStatus(c.id, 'active');
  return { mgr, c, optOut, fetch, advance: (ms) => { t += ms; }, at: () => t };
}

test('end to end: invite → agree → submit (read back) → approve → earnings wait, then become payable', async () => {
  const { events, restore } = recordHooks();
  try {
    const { mgr, c, fetch, advance } = await setup();
    const inv = await mgr.invite(c.id, { displayName: 'Tea Time', platform: 'youtube', handle: '@tea.time', email: 'tea@example.com' });
    assert.equal(statusWord(inv.creator), 'invited');
    assert.equal(inv.url, `https://brand.test/c/${inv.creator.id}`);
    assert.match(inv.inviteText, /Leafy is paying creators for posts in "Matcha month"/);
    await assert.rejects(() => mgr.submitPost(inv.creator.id, VID), (e) => e.code === 'requirements', 'an invited creator agrees before posting');
    await mgr.agree(inv.creator.id, { agree: ['terms', 'disclosure'] });
    const sub = await mgr.submitPost(inv.creator.id, VID);
    assert.equal(sub.submission.status, 'pending_review');
    assert.equal(sub.submission.metrics.views, 40000);
    assert.deepEqual(sub.submission.flags, []);
    const read = new URL(fetch.calls[0].url);
    assert.equal(read.pathname, '/youtube/v3/videos');
    assert.equal(read.searchParams.get('id'), 'vid12345678');
    assert.equal(read.searchParams.get('key'), 'YTKEY');
    assert.ok(events.some((e) => e[0] === 'reserve' && e[1].op === 'creators.campaign.read'), 'a post read goes through the billing hook');
    const ap = await mgr.reviewPost(sub.submission.id, 'approve');
    assert.equal(ap.earnedCents, 1000 + 4000);
    assert.deepEqual((await mgr.balances(c.id))[inv.creator.id], { waiting: 5000, payable: 0, requested: 0, paid: 0 });
    advance(8 * DAY);
    assert.deepEqual((await mgr.balances(c.id))[inv.creator.id], { waiting: 0, payable: 5000, requested: 0, paid: 0 });
    const audits = events.filter((e) => e[0] === 'audit').map((e) => e[1].type);
    for (const t of ['creators.campaign.created', 'creators.campaign.status_active', 'creators.campaign.creator_invited', 'creators.campaign.post_submitted', 'creators.campaign.post_approved']) assert.ok(audits.includes(t), t);
  } finally { restore(); }
});

test('the payouts hook default records "pay them yourself" and moves nothing; markPaid records it', async () => {
  const { mgr, c, advance } = await setup();
  const { creator } = await mgr.invite(c.id, { displayName: 'Tea', platform: 'youtube', handle: 'tea.time' });
  await mgr.agree(creator.id, { agree: ['terms', 'disclosure'] });
  const { submission } = await mgr.submitPost(creator.id, VID);
  await mgr.reviewPost(submission.id, 'approve');
  await assert.rejects(() => mgr.requestPayout(creator.id), (e) => e.code === 'nothing_payable', 'nothing is payable inside the review window');
  advance(8 * DAY);
  const r = await mgr.requestPayout(creator.id);
  assert.equal(r.payout.status, 'manual');
  assert.equal(r.payout.adapter, 'manual');
  assert.match(r.payout.instructions, /Pay Tea \$50\.00 yourself/);
  assert.deepEqual((await mgr.balances(c.id))[creator.id], { waiting: 0, payable: 5000, requested: 0, paid: 0 }, 'still owed');
  const m = await mgr.markPaid(creator.id, { reference: 'bank transfer 0042' });
  assert.equal(m.paidCents, 5000);
  assert.deepEqual((await mgr.balances(c.id))[creator.id], { waiting: 0, payable: 0, requested: 0, paid: 5000 });
  assert.equal(manualPayouts.name, 'manual');
});

test('a host payouts adapter that pays marks the rows paid; a failing one leaves them payable', async () => {
  const seen = [];
  const paying = { name: 'host', async pay(x) { seen.push(x); return { status: 'paid', reference: 'tr_1' }; } };
  const { mgr, c, advance } = await setup({ payouts: paying });
  const { creator } = await mgr.invite(c.id, { displayName: 'Tea', platform: 'youtube', handle: 'tea.time' });
  await mgr.agree(creator.id, { agree: ['terms', 'disclosure'] });
  const { submission } = await mgr.submitPost(creator.id, VID);
  await mgr.reviewPost(submission.id, 'approve');
  advance(8 * DAY);
  const r = await mgr.requestPayout(creator.id);
  assert.equal(r.payout.status, 'paid');
  assert.equal(seen[0].cents, 5000);
  assert.equal(seen[0].currency, 'usd');
  assert.equal((await mgr.balances(c.id))[creator.id].paid, 5000);
  const failing = { name: 'host', async pay() { throw new Error('bank offline'); } };
  const s2 = await setup({ payouts: failing });
  const p2 = (await s2.mgr.invite(s2.c.id, { displayName: 'Tea', platform: 'youtube', handle: 'tea.time' })).creator;
  await s2.mgr.agree(p2.id, { agree: ['terms', 'disclosure'] });
  await s2.mgr.reviewPost((await s2.mgr.submitPost(p2.id, VID)).submission.id, 'approve');
  s2.advance(8 * DAY);
  assert.equal((await s2.mgr.requestPayout(p2.id)).payout.status, 'failed');
  assert.equal((await s2.mgr.balances(s2.c.id))[p2.id].payable, 5000);
});

test('opt-out is enforced end to end: no invite, no join, no contact — even for someone already invited', async () => {
  const { events, restore } = recordHooks();
  try {
    const sent = [];
    const mailer = { async send(m) { sent.push(m); } };
    const { mgr, c, optOut } = await setup({ mailer });
    await optOut.add({ handle: 'never.me' });
    await assert.rejects(() => mgr.invite(c.id, { displayName: 'Never', platform: 'youtube', handle: 'never.me' }), (e) => e.code === 'opted_out');
    const bulk = await mgr.invite(c.id, [{ displayName: 'Never', platform: 'youtube', handle: 'never.me' }, { displayName: 'Fine', platform: 'youtube', handle: 'fine.one', email: 'fine@example.org' }]);
    assert.deepEqual(bulk.invited.map((x) => x.creator.displayName), ['Fine']);
    assert.equal(bulk.skipped[0].code, 'opted_out');
    await assert.rejects(() => mgr.join(c.id, { displayName: 'Never', accounts: [{ platform: 'youtube', handle: 'never.me' }], agree: ['terms', 'disclosure'] }), (e) => e.code === 'opted_out');
    const fine = bulk.invited[0].creator;
    const ok = await mgr.contactCreator(fine.id, { account: 'acct_1' });
    assert.equal(ok.sent, true);
    assert.equal(sent.length, 1);
    const abuseIdx = events.findIndex((e) => e[0] === 'abuse');
    assert.ok(abuseIdx >= 0);
    assert.equal(events[abuseIdx][1].event, 'creators.outreach');
    await optOut.add({ email: 'fine@example.org' });
    await assert.rejects(() => mgr.contactCreator(fine.id), (e) => e.code === 'opted_out');
    assert.equal(sent.length, 1, 'nothing sent to a creator who opted out after being invited');
  } finally { restore(); }
});

test('outreach: the abuse hook runs before the mailer and can stop the send; without a mailer the message comes back', async () => {
  const sent = [];
  const { restore } = recordHooks({ abuse: () => ({ allow: false, reason: 'Too many messages from this account', code: 'rate' }) });
  try {
    const { mgr, c } = await setup({ mailer: { async send(m) { sent.push(m); } } });
    const { creator } = await mgr.invite(c.id, { displayName: 'Fine', platform: 'youtube', handle: 'fine.one', email: 'fine@example.org' });
    await assert.rejects(() => mgr.contactCreator(creator.id), (e) => e.code === 'rate' && e.status === 429);
    assert.equal(sent.length, 0);
  } finally { restore(); }
  const { mgr, c } = await setup();
  const { creator } = await mgr.invite(c.id, { displayName: 'Fine', platform: 'youtube', handle: 'fine.one', email: 'fine@example.org' });
  const r = await mgr.contactCreator(creator.id);
  assert.equal(r.sent, false);
  assert.equal(r.message.to, 'fine@example.org');
  assert.match(r.message.text, /https:\/\/brand\.test\/c\//);
  await mgr.contactCreator(creator.id); await mgr.contactCreator(creator.id);
  await assert.rejects(() => mgr.contactCreator(creator.id), (e) => e.code === 'outreach_limit');
});

test('illegal moves through the manager are refused and change nothing', async () => {
  const { mgr, c } = await setup();
  await assert.rejects(() => mgr.setStatus(c.id, 'draft'), (e) => e.code === 'bad_transition');
  const { creator } = await mgr.invite(c.id, { displayName: 'Tea', platform: 'youtube', handle: 'tea.time' });
  await assert.rejects(() => mgr.reviewCreator(creator.id, 'approve'), (e) => e.code === 'bad_transition');
  await mgr.agree(creator.id, { agree: ['terms', 'disclosure'] });
  const { submission } = await mgr.submitPost(creator.id, VID);
  await assert.rejects(() => mgr.reviewPost(submission.id, 'reject'), (e) => e.code === 'reason_required');
  await mgr.reviewPost(submission.id, 'reject', { reason: 'not on brief' });
  await assert.rejects(() => mgr.reviewPost(submission.id, 'approve'), (e) => e.code === 'bad_transition');
  assert.equal((await mgr.listPosts({ campaignId: c.id }))[0].status, 'rejected');
  await mgr.reviewCreator(creator.id, 'suspend');
  await assert.rejects(() => mgr.submitPost(creator.id, 'https://www.youtube.com/shorts/other1234567'), (e) => e.code === 'not_participant');
  await mgr.reviewCreator(creator.id, 'reinstate');
  assert.equal((await mgr.listCreators({ campaignId: c.id }))[0].offSpans.length, 1);
  await assert.rejects(() => mgr.deleteCampaign(c.id), (e) => e.code === 'not_deletable');
});

test('joins by the open link and manual posts on a custom platform', async () => {
  const { mgr, c } = await setup();
  const j = await mgr.join(c.id, { displayName: 'Streamer', email: 'stream@example.net', accounts: [{ platform: 'c:twitch', handle: 'streamer' }], agree: ['terms', 'disclosure'] });
  assert.equal(j.creator.status, 'active');
  await assert.rejects(() => mgr.join(c.id, { displayName: 'No boxes', accounts: [] }), (e) => e.code === 'requirements');
  await assert.rejects(() => mgr.submitManual(j.creator.id, { url: VID, platform: 'youtube', views: 5 }), (e) => e.code === 'wrong_platform', 'a readable platform is read, never typed');
  const m = await mgr.submitManual(j.creator.id, { url: 'https://twitch.example/v/1', platform: 'c:twitch', views: 30000 });
  assert.deepEqual(m.submission.flags, ['views_self_reported']);
  const a = await mgr.reviewPost(m.submission.id, 'approve');
  assert.equal(a.earnedCents, 1000 + 3000, 'approving a manual post approves the count it came with');
  await mgr.reportViews(m.submission.id, 50000);
  assert.equal((await mgr.acceptViews(m.submission.id)).earnedCents, 1000 + 5000);
});

test('tracking: refreshMetrics re-reads due posts and accrues new views', async () => {
  let views = 40000;
  const fetch = mockFetch([
    [(u) => u.includes('/youtube/v3/videos'), () => ({ body: { items: [{ id: 'vid12345678', snippet: { publishedAt: new Date(T0 + 3600_000).toISOString(), title: '#ad', channelId: 'UCz' }, statistics: { viewCount: String(views), likeCount: String(views / 20), commentCount: '1' } }] } })],
    [(u) => u.includes('/youtube/v3/channels'), () => ({ body: { items: [{ snippet: { customUrl: '@tea.time' } }] } })],
  ]);
  const { mgr, c, advance } = await setup({ fetch });
  const { creator } = await mgr.invite(c.id, { displayName: 'Tea', platform: 'youtube', handle: 'tea.time' });
  await mgr.agree(creator.id, { agree: ['terms', 'disclosure'] });
  const { submission } = await mgr.submitPost(creator.id, VID);
  await mgr.reviewPost(submission.id, 'approve');
  assert.equal((await mgr.refreshMetrics()).read, 0, 'not due yet');
  views = 90000; advance(13 * 3600_000);
  const r = await mgr.refreshMetrics();
  assert.equal(r.read, 1);
  assert.equal((await mgr.listPosts({ campaignId: c.id }))[0].earnedCents, 1000 + 9000);
});

test('closing a pool campaign splits it; reopening takes unpaid shares back', async () => {
  const optOut = createOptOutList();
  let t = T0;
  const mgr = createCampaignManager({ optOut, metrics: officialMetricsReader({ youtube: { apiKey: 'k' }, fetch: ytFetch(1000) }), now: () => t });
  const c = await mgr.createCampaign({ name: 'Pool', platforms: ['youtube'], economics: { poolUsd: 300 } });
  await mgr.setStatus(c.id, 'active');
  const { creator } = await mgr.invite(c.id, { displayName: 'Tea', platform: 'youtube', handle: 'tea.time' });
  await mgr.agree(creator.id, { agree: ['terms', 'disclosure'] });
  await mgr.reviewPost((await mgr.submitPost(creator.id, VID)).submission.id, 'approve');
  await mgr.setStatus(c.id, 'closed');
  assert.equal((await mgr.balances(c.id))[creator.id].waiting, 30000);
  await mgr.setStatus(c.id, 'reopen');
  assert.equal((await mgr.balances(c.id))[creator.id], undefined);
});

test('official metrics reader: Instagram via business_discovery media, matched on the shortcode', async () => {
  const fetch = mockFetch([[(u) => u.includes('business_discovery'), () => ({ body: { business_discovery: { username: 'clay.studio', media: { data: [
    { id: '1', permalink: 'https://www.instagram.com/reel/OTHER1/', like_count: 1 },
    { id: '2', permalink: 'https://www.instagram.com/reel/AbC123/', like_count: 300, comments_count: 12, view_count: 9000, caption: 'new glaze #ad', timestamp: '2027-04-01T10:00:00+0000' },
  ] } } } })]]);
  const reader = officialMetricsReader({ instagram: { accessToken: 'TOK', igUserId: '42' }, fetch });
  const m = await reader.read({ url: 'https://www.instagram.com/reel/AbC123/?igsh=x', handle: '@Clay.Studio' });
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.pathname, '/v21.0/42');
  assert.match(u.searchParams.get('fields'), /^business_discovery\.username\(clay\.studio\)\{username,media\.limit\(50\)\{id,caption/);
  assert.equal(u.searchParams.get('access_token'), 'TOK');
  assert.deepEqual([m.ok, m.views, m.likes, m.comments, m.handle, m.postId], [true, 9000, 300, 12, 'clay.studio', 'instagram:AbC123']);
  const miss = await reader.read({ url: 'https://www.instagram.com/reel/ZZZ/', handle: 'clay.studio' });
  assert.equal(miss.ok, false);
  assert.ok(!miss.gone, 'not among the latest posts is not "taken down"');
  assert.equal((await reader.read({ url: VID })).ok, false, 'an unconfigured platform reads nothing');
  assert.equal((await manualMetricsReader.read({ url: VID })).ok, false);
  assert.equal(isoDurationSeconds('PT1M5S'), 65);
});

test('official metrics reader: a YouTube video that is gone answers gone, never an error turned into a removal', async () => {
  const reader = officialMetricsReader({ youtube: { apiKey: 'k' }, fetch: mockFetch([[(u) => u.includes('/videos'), () => ({ body: { items: [] } })]]) });
  const m = await reader.read({ url: VID });
  assert.deepEqual([m.ok, m.gone], [false, true]);
  const err = officialMetricsReader({ youtube: { apiKey: 'k' }, fetch: mockFetch([[() => true, () => ({ status: 403, body: { error: { message: 'quotaExceeded' } } })]]) });
  const e = await err.read({ url: VID });
  assert.equal(e.ok, false);
  assert.equal(e.gone, undefined);
});
