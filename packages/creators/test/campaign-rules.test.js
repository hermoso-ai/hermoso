import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeEconomics, earningsBreakdown, economicsLine, economicsExample, openEnded, payParts,
  buildCampaign, transitionVerdict, reopenVerdict, deleteVerdict, autoAcceptVerdict, agreementVerdict, unagreed,
  inviteVerdict, joinVerdict, participantTransition, outreachVerdict, statusWord,
  submissionVerdict, hasDisclosure, duplicateOf, authenticityScore, applyReading, reviewVerdict, readingDue,
  accrue, poolSplit, cancelUnpaid, balances, retainerPeriods,
  postSource, postIdFromUrl, normalizeHandle,
  attributePayment, creatorIndex, mergeSales, commissionCents, creatorLink, normalizeCode, suggestCode,
  followersFrom, youtubeIdentityFrom, creatorScopes,
  emptyState,
} from '../src/campaigns/index.js';
import { addOptOut, emptyOptOut } from '../src/optout.js';

const DAY = 86400_000;
const T0 = Date.UTC(2027, 0, 1);
const live = (over = {}) => {
  const r = buildCampaign({ name: 'Spring drop', brandName: 'Leafy', platforms: ['tiktok', 'instagram'], economics: { type: 'custom', perPostUsd: 20, ratePer1kUsd: 2, milestones: [{ views: 100000, bonusUsd: 50 }] }, budgetUsd: 500, ...over }, null, T0, { id: 'cc_1' });
  assert.ok(r.ok, r.error);
  return { ...r.campaign, status: 'active', activatedAt: T0 };
};

test('economics: composable parts, derived type, validation by field name', () => {
  const e = normalizeEconomics({ perPostUsd: 20, ratePer1kUsd: 2, milestones: [{ views: 100000, bonusUsd: 50 }], maxPayoutPerPostUsd: 300 });
  assert.equal(e.economics.type, 'cpm');
  assert.deepEqual(payParts(e.economics), ['post', 'views', 'milestones']);
  assert.equal(openEnded(e.economics), true);
  assert.equal(normalizeEconomics({ perPostUsd: 10 }).economics.type, 'flat');
  assert.equal(normalizeEconomics({ poolUsd: 1000 }).economics.type, 'pool');
  assert.match(normalizeEconomics({}).error, /Say what a creator earns/);
  assert.match(normalizeEconomics({ poolUsd: 100, retainer: { monthlyUsd: 10 } }).error, /pool/);
  assert.match(normalizeEconomics({ perPostUsd: 1, milestones: [{ views: 10, bonusUsd: 1 }, { views: 10, bonusUsd: 2 }] }).error, /Two milestones/);
  assert.match(normalizeEconomics({ perPostUsd: 5, minPayoutPerPostUsd: 10, maxPayoutPerPostUsd: 6 }).error, /minPayoutPerPost/);
  const b = earningsBreakdown(150000, e.economics);
  assert.deepEqual([b.perPostCents, b.viewsCents, b.milestoneCents, b.rawCents, b.totalCents, b.capped], [2000, 30000, 5000, 37000, 30000, true]);
  assert.equal(earningsBreakdown(10, normalizeEconomics({ perPostUsd: 1, minPayoutPerPostUsd: 5 }).economics).totalCents, 0, 'below the minimum payout pays nothing');
  assert.match(economicsLine(e.economics), /\$2\.00 per 1,000 verified views \+ \$20\.00 per approved post \+ \$50\.00 at 100,000 views/);
  assert.match(economicsExample(e.economics, 50000), /= \$120\.00\.$/);
});

test('buildCampaign validates fields and keeps live money terms safe', () => {
  assert.match(buildCampaign({ economics: { perPostUsd: 1 }, platforms: ['tiktok'] }).error, /^name/);
  assert.match(buildCampaign({ name: 'x', platforms: ['myspace'], economics: { perPostUsd: 1 } }).error, /customPlatforms/);
  assert.match(buildCampaign({ name: 'x', platforms: ['tiktok'], economics: { ratePer1kUsd: 1 } }).error, /budgetUsd/);
  const custom = buildCampaign({ name: 'x', platforms: ['tiktok'], customPlatforms: ['Twitch'], economics: { perPostUsd: 1 } });
  assert.deepEqual(custom.campaign.platforms, ['tiktok', 'c:twitch']);
  const c = live();
  assert.equal(buildCampaign({ economics: { poolUsd: 100 } }, c, T0).code, 'locked');
  assert.equal(buildCampaign({ budgetUsd: 10 }, c, T0, { committedCents: 5000 }).code, 'locked');
  assert.ok(buildCampaign({ budgetUsd: 60 }, c, T0, { committedCents: 5000 }).ok);
  assert.match(buildCampaign({ autoAccept: { minFollowers: 1, countries: ['US'] } }, c, T0).error, /campaign's own/);
});

test('campaign state machine: legal moves pass, illegal ones are refused by code', () => {
  const draft = { ...live(), status: 'draft', activatedAt: undefined };
  assert.ok(transitionVerdict(draft, 'active').ok);
  assert.equal(transitionVerdict({ ...draft, economics: null }, 'active').code, 'no_economics');
  assert.equal(transitionVerdict(draft, 'paused').code, 'bad_transition');
  assert.ok(transitionVerdict(live(), 'paused').ok);
  assert.equal(transitionVerdict(live(), 'draft').code, 'bad_transition');
  assert.equal(transitionVerdict(live(), 'nope').code, 'bad_status');
  const closed = { ...live(), status: 'closed' };
  assert.ok(transitionVerdict(closed, 'active').reopen);
  assert.equal(transitionVerdict(closed, 'draft').code, 'bad_transition', 'a campaign that went live reopens to active');
  assert.ok(transitionVerdict(live(), 'active').same);
  const pool = { ...closed, economics: { type: 'pool', poolCents: 1000 } };
  assert.equal(reopenVerdict({ accruals: [{ campaignId: pool.id, cents: 5, paidAt: 1 }] }, pool).code, 'pool_paid');
  assert.equal(deleteVerdict({ accruals: [] }, live()).code, 'not_deletable');
  assert.equal(deleteVerdict({ accruals: [{ campaignId: 'cc_1', cents: 100 }] }, closed).code, 'money_owed');
  assert.ok(deleteVerdict({ accruals: [] }, closed).ok);
});

test('participant state machine: every legal action, and refusals for the rest', () => {
  const c = live(); const st = { participants: [] };
  const p = (status) => ({ id: 'p', displayName: 'Ana', status });
  assert.equal(participantTransition(st, c, p('pending'), 'approve').to, 'active');
  assert.equal(participantTransition(st, c, p('pending'), 'deny').to, 'denied');
  assert.equal(participantTransition(st, c, p('active'), 'suspend').to, 'suspended');
  assert.equal(participantTransition(st, c, p('suspended'), 'reinstate').to, 'active');
  assert.equal(participantTransition(st, c, p('denied'), 'remove').to, 'removed');
  assert.equal(participantTransition(st, c, p('active'), 'approve').code, 'bad_transition');
  assert.equal(participantTransition(st, c, p('pending'), 'suspend').code, 'bad_transition');
  assert.equal(participantTransition(st, c, p('removed'), 'remove').code, 'bad_transition');
  assert.equal(participantTransition(st, c, p('active'), 'promote').code, 'bad_action');
  const full = { ...c, caps: { maxParticipants: 1 } };
  assert.equal(participantTransition({ participants: [{ id: 'q', campaignId: c.id, status: 'active' }] }, full, p('pending'), 'approve').code, 'full');
});

test('invites: opt-out, bans, duplicates and closed campaigns are refused; an invite is active but "invited"', () => {
  const c = live();
  const optOutList = addOptOut(emptyOptOut(), { handle: 'no.contact' }).list;
  assert.equal(inviteVerdict({ participants: [] }, c, { displayName: 'X', platform: 'tiktok', handle: 'no.contact' }, { optOutList }).code, 'opted_out');
  assert.equal(inviteVerdict({ participants: [] }, c, { displayName: 'X' }, {}).code, 'optout_missing');
  const ok = inviteVerdict({ participants: [] }, c, { displayName: 'Ana', platform: 'tiktok', handle: '@Ana.Makes', email: 'ana@example.com' }, { optOutList, id: 'p1', now: T0 });
  assert.ok(ok.ok);
  assert.equal(ok.row.status, 'active');
  assert.equal(statusWord(ok.row), 'invited');
  const st = { participants: [ok.row], bans: [{ keys: ['e:ban@example.org'] }] };
  assert.equal(inviteVerdict(st, c, { displayName: 'Dup', platform: 'tiktok', handle: 'ana.makes' }, { optOutList }).code, 'already_in');
  assert.equal(inviteVerdict(st, c, { displayName: 'Ana' }, { optOutList }).code, 'already_in');
  assert.equal(inviteVerdict(st, c, { displayName: 'B', email: 'ban@example.org' }, { optOutList }).code, 'banned');
  assert.equal(inviteVerdict(st, { ...c, status: 'closed' }, { displayName: 'C' }, { optOutList }).code, 'closed');
  assert.equal(inviteVerdict(st, c, { displayName: 'D', platform: 'youtube', handle: 'd' }, { optOutList }).code, 'wrong_platform');
});

test('joins: manual approval holds creators as pending unless they meet auto-accept on a connected account', () => {
  const c = { ...live({ joinApproval: 'manual', autoAccept: { minFollowers: 10000 }, countries: ['US'] }) };
  const optOutList = emptyOptOut();
  const typed = joinVerdict({ participants: [] }, c, { displayName: 'T', accounts: [{ platform: 'tiktok', handle: 't', followers: 99999 }], country: 'US' }, { optOutList });
  assert.equal(typed.row.status, 'pending', 'a typed follower count is never trusted');
  const proven = joinVerdict({ participants: [] }, c, { displayName: 'V', accounts: [{ platform: 'tiktok', handle: 'v', verified: true, followers: 20000 }], country: 'us' }, { optOutList });
  assert.equal(proven.row.status, 'active');
  assert.equal(proven.autoAccepted, true);
  assert.deepEqual(autoAcceptVerdict(c, { accounts: [{ platform: 'tiktok', verified: true, followers: 20000 }], country: 'CA' }).unmet, ['based in US']);
  assert.equal(joinVerdict({ participants: [] }, { ...c, visibility: 'private' }, { displayName: 'P' }, { optOutList }).code, 'private');
  assert.equal(joinVerdict({ participants: [] }, c, { displayName: 'O', email: 'o@example.net' }, { optOutList: addOptOut(emptyOptOut(), { email: 'o@example.net' }).list }).code, 'opted_out');
});

test('agreements: every box must be ticked; a requirement box can be ticked item by item', () => {
  const c = live({ requirements: { hashtags: ['leafy'], minLiveDays: 14 } });
  const miss = agreementVerdict(c, { agree: ['terms'] });
  assert.equal(miss.code, 'requirements');
  assert.deepEqual(miss.missing, ['requirements']);
  const ok = agreementVerdict(c, { agree: ['terms', 'disclosure', 'hashtags', 'min_live'] }, 'v1', T0);
  assert.ok(ok.ok);
  assert.deepEqual(unagreed(c, { agreements: ok.agreements }), []);
});

test('outreach: opted-out creators can never be contacted; email, unsubscribe and the daily cap are enforced', () => {
  const p = { displayName: 'Ana', status: 'active', email: 'ana@example.com', accounts: [{ platform: 'tiktok', handle: 'ana.makes' }], outreach: [] };
  assert.ok(outreachVerdict(p, { optOutList: emptyOptOut(), now: T0 }).ok);
  assert.equal(outreachVerdict(p, { optOutList: addOptOut(emptyOptOut(), { handle: 'ana.makes' }).list }).code, 'opted_out');
  assert.equal(outreachVerdict(p, { optOutList: addOptOut(emptyOptOut(), { email: 'ANA@example.com' }).list }).code, 'opted_out');
  assert.equal(outreachVerdict(p, {}).code, 'optout_missing');
  assert.equal(outreachVerdict({ ...p, email: '' }, { optOutList: emptyOptOut() }).code, 'no_email');
  assert.equal(outreachVerdict({ ...p, emailOptOut: true }, { optOutList: emptyOptOut() }).code, 'unsubscribed');
  assert.equal(outreachVerdict({ ...p, outreach: [T0 - 1, T0 - 2, T0 - 3] }, { optOutList: emptyOptOut(), now: T0 }).code, 'outreach_limit');
  assert.equal(outreachVerdict({ ...p, status: 'removed' }, { optOutList: emptyOptOut() }).code, 'not_participant');
});

test('post links: platform, id and handle parsing', () => {
  assert.deepEqual(postSource('https://www.tiktok.com/@ana/video/7312345678901234567'), { platform: 'tiktok' });
  assert.equal(postSource('https://www.tiktok.com/@ana'), null, 'a profile is not a post');
  assert.equal(postSource('https://www.instagram.com/reel/AbC123/').platform, 'instagram');
  assert.equal(postIdFromUrl('https://youtu.be/dQw4w9WgXcQ'), 'youtube:dQw4w9WgXcQ');
  assert.equal(postIdFromUrl('https://www.youtube.com/watch?v=abc&t=3'), 'youtube:abc');
  assert.equal(postIdFromUrl('https://x.com/a/status/123'), 'x:123');
  assert.equal(normalizeHandle('https://www.instagram.com/Some.One/'), 'some.one');
});

test('submissions: hard refusals, soft flags, one post one campaign', () => {
  const c = live({ requirements: { hashtags: ['leafy'], mentions: ['leafyco'] } });
  const p = { id: 'p1', status: 'active', accounts: [{ platform: 'tiktok', handle: 'ana.makes' }] };
  const url = 'https://www.tiktok.com/@ana.makes/video/111';
  const src = postSource(url);
  const m = { ok: true, handle: 'ana.makes', postId: 'tiktok:111', postedAt: T0 + 1000, caption: 'loving it #leafy', views: 1000, likes: 100 };
  const v = submissionVerdict({ campaign: c, participant: p, url, source: src, metrics: m, submissions: [], now: T0 + 2000 });
  assert.deepEqual(v.flags, ['no_disclosure', 'missing_mention']);
  assert.deepEqual(submissionVerdict({ campaign: c, participant: p, url, source: src, metrics: { ...m, caption: '#ad #leafy @leafyco' }, submissions: [], now: T0 + 2000 }).flags, []);
  const refuse = (over, code) => assert.equal(submissionVerdict({ campaign: c, participant: p, url, source: src, metrics: m, submissions: [], now: T0 + 2000, ...over }).code, code);
  refuse({ campaign: { ...c, status: 'paused' } }, 'not_active');
  refuse({ participant: { ...p, status: 'pending' } }, 'not_participant');
  refuse({ source: null }, 'bad_link');
  refuse({ source: { platform: 'youtube' } }, 'wrong_platform');
  refuse({ metrics: { ok: false, reason: 'private' } }, 'unreadable');
  refuse({ metrics: { ...m, handle: 'someone.else' } }, 'not_their_account');
  refuse({ metrics: { ...m, postedAt: T0 - DAY } }, 'before_start');
  refuse({ now: T0 + 100 * 3600_000 }, 'too_old');
  refuse({ submissions: [{ id: 's0', campaignId: 'cc_other', participantId: 'p9', postId: 'tiktok:111', status: 'approved' }], campaigns: [{ id: 'cc_other', name: 'Winter' }] }, 'duplicate_post');
  refuse({ campaign: { ...c, requireConnected: true } }, 'not_connected');
  assert.equal(duplicateOf({ url: `${url}?is_from_webapp=1`, submissions: [{ url, status: 'rejected' }] }), null, 'a rejected post may be resubmitted');
  assert.ok(hasDisclosure('Sponsored: my favourite tea'));
  assert.ok(!hasDisclosure('check my ads manager and my partner'));
});

test('deliverable tracking: readings, a failed read keeps numbers, authenticity flags, takedown suspicion', () => {
  const s = { status: 'approved', series: [] };
  applyReading(s, { ok: true, views: 2000, likes: 200, comments: 10 }, T0);
  assert.equal(s.metrics.views, 2000);
  applyReading(s, { ok: false, reason: 'timeout' }, T0 + 1);
  assert.equal(s.metrics.views, 2000, 'a failed read is not a zero');
  assert.equal(s.goneReads, undefined, 'an error is never a removal');
  const r = applyReading(s, { ok: true, views: 90000, likes: 210, comments: 10 }, T0 + 2);
  assert.ok(s.flags.includes('low_authenticity'));
  assert.equal(r.dropped, true);
  assert.ok(authenticityScore(s).reasons.some((x) => /jumped/.test(x)));
  const gone = { status: 'approved' };
  for (let i = 0; i < 3; i++) applyReading(gone, { ok: false, reason: 'the platform did not find that post', gone: true }, T0 + i * DAY);
  assert.ok(gone.flags.includes('possibly_taken_down'));
  applyReading(gone, { ok: true, views: 5 }, T0 + 4 * DAY);
  assert.ok(!gone.flags.includes('possibly_taken_down'));
  assert.ok(gone.takedown.clearedAt);
  const c = live({ requirements: { minLiveDays: 30 } });
  assert.deepEqual(readingDue({ status: 'pending_review', trackUntil: T0 + DAY, lastReadAt: 0 }, c, T0), { due: true, livenessOnly: false });
  assert.deepEqual(readingDue({ status: 'approved', approvedAt: T0, trackUntil: T0 + DAY, lastReadAt: T0 }, c, T0 + 3 * DAY), { due: true, livenessOnly: true });
});

test('review state machine: legal moves, illegal ones refused, reasons required', () => {
  const s = (status) => ({ status });
  assert.equal(reviewVerdict(s('pending_review'), 'approve').to, 'approved');
  assert.equal(reviewVerdict(s('changes_requested'), 'approve').to, 'approved');
  assert.equal(reviewVerdict(s('approved'), 'reject', 'off brief').to, 'rejected');
  assert.equal(reviewVerdict(s('pending_review'), 'request_changes', 'brighter').to, 'changes_requested');
  assert.equal(reviewVerdict(s('changes_requested'), 'resubmit').to, 'pending_review');
  assert.equal(reviewVerdict(s('approved'), 'comment', 'nice').to, 'approved');
  assert.equal(reviewVerdict(s('pending_review'), 'reject').code, 'reason_required');
  assert.equal(reviewVerdict(s('rejected'), 'approve').code, 'bad_transition');
  assert.equal(reviewVerdict(s('approved'), 'request_changes', 'x').code, 'bad_transition');
  assert.equal(reviewVerdict(s('pending_review'), 'resubmit').code, 'bad_transition');
  assert.equal(reviewVerdict(s('pending_review'), 'publish').code, 'bad_action');
});

test('earnings: accrue is idempotent, capped by the budget, and waits the review window', () => {
  const c = live({ budgetUsd: 100 });
  const st = emptyState({ campaigns: [c], participants: [{ id: 'p1', campaignId: c.id, status: 'active', joinedAt: T0 }], submissions: [
    { id: 's1', campaignId: c.id, participantId: 'p1', platform: 'tiktok', status: 'approved', approvedAt: T0, metrics: { views: 10000 } },
    { id: 's2', campaignId: c.id, participantId: 'p1', platform: 'tiktok', status: 'approved', approvedAt: T0 + 1, metrics: { views: 1_000_000 } },
  ] });
  const a = accrue(st, c, T0);
  assert.deepEqual(a.accruals.map((x) => x.cents), [4000, 6000], '$20 + $20 for 10K views, then what is left of $100');
  assert.equal(a.exhausted, true);
  st.accruals.push(...a.accruals);
  assert.equal(accrue(st, c, T0).accruals.length, 0, 'a second run adds nothing');
  assert.deepEqual(balances(st, c.id, T0)['p1'], { waiting: 10000, payable: 0, requested: 0, paid: 0 });
  assert.deepEqual(balances(st, c.id, T0 + 11 * DAY)['p1'], { waiting: 0, payable: 10000, requested: 0, paid: 0 });
  assert.equal(cancelUnpaid(st, 's2', T0, 'rejected'), 6000);
});

test('a pool is split by views at close; a retainer accrues in arrears', () => {
  const r = buildCampaign({ name: 'Pool', platforms: ['tiktok'], economics: { poolUsd: 1000 } }, null, T0, { id: 'cc_pool' });
  const c = { ...r.campaign, status: 'closed', activatedAt: T0 };
  const st = emptyState({ submissions: [
    { id: 'a', campaignId: c.id, participantId: 'p1', status: 'approved', metrics: { views: 3000 } },
    { id: 'b', campaignId: c.id, participantId: 'p2', status: 'approved', metrics: { views: 1000 } },
    { id: 'x', campaignId: c.id, participantId: 'p3', status: 'rejected', metrics: { views: 9000 } },
  ] });
  assert.deepEqual(poolSplit(st, c, T0).map((x) => [x.submissionId, x.cents]), [['a', 75000], ['b', 25000]]);
  const rc = live({ economics: { retainer: { monthlyUsd: 300, minPostsPerMonth: 1 } }, budgetUsd: 5000 });
  const p = { id: 'p1', campaignId: rc.id, status: 'active', joinedAt: T0 };
  const months = retainerPeriods({ submissions: [{ participantId: 'p1', status: 'approved', submittedAt: T0 + DAY }] }, rc, p, Date.UTC(2027, 2, 5));
  assert.deepEqual(months.map((m) => [m.period, m.earned]), [['2027-01', true], ['2027-02', false], ['2027-03', false]]);
});

test('sales attribution: a code beats a link, links respect the window, refunds lower the base', () => {
  const c = live({ economics: { perPostUsd: 1, commission: { percent: 10, windowDays: 7 } }, budgetUsd: 1000 });
  const parts = [{ id: 'p1', campaignId: c.id, joinedAt: T0, referral: { code: 'ANA10', content: 'cr-p1' } }, { id: 'p2', campaignId: c.id, joinedAt: T0, referral: { content: 'cr-p2' } }];
  const idx = creatorIndex(parts);
  assert.equal(attributePayment({ codes: ['ana10'], visits: [{ utm: { content: 'cr-p2' }, at: T0 }], at: T0 }, idx).participantId, 'p1');
  assert.equal(attributePayment({ visits: [{ utm: { content: 'cr-p2' }, at: T0 }], at: T0 + 3 * DAY }, idx, { windowDaysOf: () => 7 }).method, 'link');
  assert.equal(attributePayment({ visits: [{ utm: { content: 'cr-p2' }, at: T0 }], at: T0 + 9 * DAY }, idx, { windowDaysOf: () => 7 }), null);
  const pay = { source: 'store', id: 'o1', at: T0 + DAY, amount: 100, currency: 'USD', codes: ['ANA10'] };
  let r = mergeSales([], [pay, { ...pay, id: 'o2', currency: 'EUR' }], { index: idx, campaigns: [c], participants: parts, now: T0 });
  assert.deepEqual(r.sales.map((x) => x.status), ['counted', 'currency']);
  r = mergeSales(r.sales, [{ ...pay, amount: 60 }], { index: idx, campaigns: [c], participants: parts, now: T0 });
  assert.equal(r.sales[0].refundedCents, 4000);
  assert.equal(commissionCents({ bps: 1000, flatCents: 50 }, 6000), 650);
  assert.match(creatorLink('https://shop.test/p', { content: 'cr-p1', campaignSlug: 'Spring Drop' }), /utm_campaign=spring-drop&utm_content=cr-p1/);
  assert.equal(creatorLink('http://insecure.test', { content: 'x' }), null);
  assert.equal(normalizeCode('ab').ok, false);
  assert.equal(suggestCode('Ana Lu', new Set(['analu10'])), 'ANALU10-2');
});

test('connected accounts: scopes never broaden, identity reads', () => {
  assert.deepEqual(creatorScopes('tiktok', ['user.info.basic', 'video.publish']), ['user.info.basic']);
  assert.equal(followersFrom('tiktok', { data: { user: { follower_count: 1234 } } }), 1234);
  assert.equal(followersFrom('youtube', {}), null);
  assert.equal(youtubeIdentityFrom({ rows: [['vid1', 10]] }, { author_url: 'https://www.youtube.com/@bread.lab', author_name: 'Bread Lab' }).handle, 'bread.lab');
  assert.match(youtubeIdentityFrom({ rows: [] }, {}).error, /no videos/);
});
