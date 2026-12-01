import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiReply, saveSettings, decide, hoursAllow, validateSettings } from '../src/autoreply.js';
import { getPostMetrics } from '../src/publish.js';
import { collectMetrics } from '../src/metrics.js';
import { testCtx } from './helpers/mock.js';

const G = 'https://graph.facebook.com/v27.0';
const IG = { instagram: { igUserId: 'ig1', accessToken: 'T' } };
const provider = (out) => {
  const calls = [];
  return { calls, text: { complete: async (req) => { calls.push(req); return { text: JSON.stringify(out) }; } } };
};
const ev = { channel: 'instagram', kind: 'comment', id: 'c1', from: { handle: 'ana' }, text: 'Do you ship to Canada?' };
const base = { enabled: true, channels: { instagram: ['comment', 'dm'] }, notes: 'We ship to the US and Canada.', faqs: [{ q: 'Shipping time?', a: '3-5 days' }] };

test('test mode drafts a reply and sends nothing', async () => {
  const p = provider({ action: 'reply', reply: 'Yes, we ship to Canada!', intent: 'question', confidence: 0.9 });
  const { ctx, fetch } = await testCtx({ creds: IG, providers: p });
  await saveSettings(ctx, { accountId: 'a', settings: { ...base, mode: 'test' } });
  const r = await aiReply(ctx, { accountId: 'a', event: ev });
  assert.equal(r.action, 'reply');
  assert.equal(r.sent, false);
  assert.equal(fetch.calls.length, 0);
  assert.match(p.calls[0].system, /We ship to the US and Canada/);
  assert.match(p.calls[0].system, /Shipping time\?/);
  assert.equal(p.calls[0].schema.properties.action.enum.length, 3);
});

test('live mode replies once per event', async () => {
  const p = provider({ action: 'reply', reply: 'Yes!', intent: 'question', confidence: 0.9 });
  const { ctx, fetch } = await testCtx({ creds: IG, providers: p, routes: [{ method: 'POST', match: `${G}/c1/replies`, reply: { json: { id: 'r1' } } }] });
  await saveSettings(ctx, { accountId: 'a', settings: { ...base, mode: 'live' } });
  assert.equal((await aiReply(ctx, { accountId: 'a', event: ev })).sent, true);
  assert.equal((await aiReply(ctx, { accountId: 'a', event: ev })).reason, 'already handled');
  assert.equal(fetch.count('/replies'), 1);
  assert.equal(p.calls.length, 1);
});

test('house rules: complaints, low confidence, never-answer topics and over-long replies go to a person', () => {
  const s = validateSettings({ ...base, neverAnswer: ['lawsuit'] });
  assert.equal(decide({ action: 'reply', reply: 'Sorry!', intent: 'complaint', confidence: 0.99 }, s, { channel: 'instagram', kind: 'comment' }).action, 'handoff');
  assert.equal(decide({ action: 'reply', reply: 'Maybe', intent: 'question', confidence: 0.3 }, s, { channel: 'instagram', kind: 'comment' }).action, 'handoff');
  assert.equal(decide({ action: 'reply', reply: 'ok', intent: 'question', confidence: 0.9 }, s, { channel: 'instagram', kind: 'comment', text: 'about the lawsuit' }).action, 'handoff');
  const long = decide({ action: 'reply', reply: 'x'.repeat(2500), intent: 'question', confidence: 0.9 }, s, { channel: 'instagram', kind: 'comment' });
  assert.equal(long.action, 'handoff');
  assert.equal(long.draft.length, 2500, 'the draft is kept whole, never cut');
  assert.equal(decide({ action: 'reply', reply: 'buy now', intent: 'spam', confidence: 1 }, s, {}).action, 'skip');
  assert.equal(decide(null, s, {}).action, 'handoff');
});

test('off channels, hours, handoff keywords and the daily cap', async () => {
  const p = provider({ action: 'reply', reply: 'Hi', intent: 'greeting', confidence: 0.9 });
  const { ctx } = await testCtx({ creds: IG, providers: p, routes: [{ method: 'POST', match: '/replies', reply: { json: { id: 'r' } } }] });
  await saveSettings(ctx, { accountId: 'a', settings: { ...base, mode: 'live', dailyCap: 1, handoffKeywords: ['manager'] } });
  assert.equal((await aiReply(ctx, { accountId: 'a', event: { ...ev, channel: 'facebook' } })).action, 'off');
  assert.equal((await aiReply(ctx, { accountId: 'a', event: { ...ev, id: 'k', text: 'get me a manager' } })).action, 'handoff');
  assert.equal((await aiReply(ctx, { accountId: 'a', event: { ...ev, id: 'n1' } })).sent, true);
  assert.match((await aiReply(ctx, { accountId: 'a', event: { ...ev, id: 'n2' } })).reason, /daily cap/);
  const sat = Date.UTC(2026, 11, 5, 15, 0);
  assert.equal(hoursAllow({ tz: 'UTC', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', mode: 'within' }, sat), false);
  assert.equal(hoursAllow({ tz: 'UTC', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', mode: 'outside' }, sat), true);
});

test('metrics: Instagram insights normalised; a metric the platform does not report is null, not 0', async () => {
  const { ctx } = await testCtx({ creds: IG, routes: [{ method: 'GET', match: `${G}/m1/insights`, reply: { json: { data: [{ name: 'views', values: [{ value: 120 }] }, { name: 'likes', values: [{ value: 9 }] }, { name: 'saved', values: [{ value: 2 }] }] } } }] });
  const m = await getPostMetrics(ctx, { accountId: 'a', channel: 'instagram', postId: 'm1' });
  assert.equal(m.views, 120);
  assert.equal(m.saves, 2);
  assert.equal(m.impressions, null);
  assert.equal(m.clicks, null);
  assert.ok(m.readAt);
});

test('metrics: X public metrics and YouTube statistics', async () => {
  const { ctx } = await testCtx({
    creds: { x: { accessToken: 'X' }, youtube: { accessToken: 'Y' } },
    routes: [
      { method: 'GET', match: '/2/tweets/5', reply: { json: { data: { public_metrics: { impression_count: 1000, like_count: 10, reply_count: 2, retweet_count: 3, quote_count: 1, bookmark_count: 4 } } } } },
      { method: 'GET', match: 'youtube/v3/videos', reply: { json: { items: [{ statistics: { viewCount: '77', likeCount: '5', commentCount: '1' } }] } } },
    ],
  });
  const x = await getPostMetrics(ctx, { accountId: 'a', channel: 'x', postId: '5' });
  assert.deepEqual([x.impressions, x.likes, x.comments, x.shares, x.saves], [1000, 10, 2, 4, 4]);
  const y = await getPostMetrics(ctx, { accountId: 'a', channel: 'youtube', postId: 'v' });
  assert.equal(y.views, 77);
});

test('collectMetrics reports a failed read for that post instead of zeros', async () => {
  const { ctx } = await testCtx({
    creds: IG,
    routes: [
      { method: 'GET', match: `${G}/ok/insights`, reply: { json: { data: [{ name: 'views', values: [{ value: 5 }] }] } } },
      { method: 'GET', match: `${G}/gone/insights`, reply: { status: 400, json: { error: { message: 'Object does not exist' } } } },
    ],
  });
  const r = await collectMetrics(ctx, { accountId: 'a', posts: [{ channel: 'instagram', postId: 'ok' }, { channel: 'instagram', postId: 'gone' }, { channel: 'discord', postId: '1' }] });
  assert.equal(r[0].ok, true);
  assert.equal(r[1].ok, false);
  assert.match(r[1].error, /does not exist/);
  assert.match(r[2].error, /does not report per-post metrics/);
});
