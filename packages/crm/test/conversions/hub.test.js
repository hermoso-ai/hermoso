import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { hooks, setHooks } from '@hermoso/core';
import { createConversionsHub, createMemoryStore } from '../../src/conversions/index.js';
import { mockFetch } from './helpers.js';

const h = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const NOW = Date.parse('2026-11-30T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const noSleep = async () => {};
const audits = [];
beforeEach(() => {
  audits.length = 0;
  setHooks({ abuse: { async check() { return { allow: true }; } }, audit: { async record(e) { audits.push(e); } } });
});

/** One fetch that answers every platform the way a healthy vendor would. */
const healthy = () => mockFetch((c) => {
  if (c.origin === 'https://graph.facebook.com') return { body: { events_received: (c.json?.data || []).length, fbtrace_id: 'T' } };
  if (c.origin === 'https://business-api.tiktok.com') return { body: { code: 0, message: 'OK', request_id: 'r' } };
  if (c.origin === 'https://api.linkedin.com') return { status: 201, text: '' };
  if (c.origin === 'https://datamanager.googleapis.com') return { body: { requestId: 'g' } };
  if (c.origin === 'https://ads-api.reddit.com') return { body: { data: { message: 'ok' } } };
  return { status: 404, body: {} };
});
const purchase = (over = {}) => ({ eventName: 'Purchase', eventId: 'order-1', eventTime: NOW_S, value: 30, currency: 'USD', sourceUrl: 'https://shop.example/thanks?gclid=G-123&utm_source=google&utm_medium=cpc&utm_campaign=bf',
  user: { email: 'Buyer@Example.com', userAgent: 'Mozilla/5.0', ipAddress: '203.0.113.4' }, ...over });

async function hubWith(fetch, extra = {}) {
  const hub = createConversionsHub({ fetch, now: () => NOW, sleep: noSleep, ...extra });
  await hub.addDestination({ platform: 'meta', pixelId: '1234567890', credentials: { accessToken: 'meta-tok' } });
  await hub.addDestination({ platform: 'google_ads', conversionActionId: '777', customerId: '1112223333', eventNames: ['Purchase'], credentials: { accessToken: 'g-tok' } });
  await hub.addDestination({ platform: 'linkedin', conversionId: '555', eventNames: ['Purchase', 'Lead'], credentials: { accessToken: 'li-tok' } });
  return hub;
}

test('routing: one event fans out to every destination, each in its own shape; click ids from the URL ride along', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  const r = await hub.send({ events: [purchase()] });
  assert.deepEqual(r.destinations.map((d) => [d.platform, d.eventsSent, d.eventsAccepted]), [['google_ads', 1, 1], ['linkedin', 1, 1], ['meta', 1, 1]]);
  const metaCall = f.calls.find((c) => c.origin === 'https://graph.facebook.com');
  assert.equal(metaCall.query.access_token, 'meta-tok');
  assert.deepEqual(metaCall.json.data[0].user_data.em, [h('buyer@example.com')]);
  assert.equal(metaCall.json.data[0].event_id, 'order-1');
  const g = f.calls.find((c) => c.origin === 'https://datamanager.googleapis.com');
  assert.deepEqual(g.json.events[0].adIdentifiers, { gclid: 'G-123' });
  assert.equal(r.stored, true);
  assert.equal(audits.filter((a) => a.type === 'conversions.send').length, 3);
});

test('eventNames filter: a Lead is not sent to a Purchase-only destination', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  const r = await hub.send({ events: [{ eventName: 'Lead', eventId: 'lead-1', eventTime: NOW_S, actionSource: 'crm', user: { email: 'l@example.org' } }] });
  const g = r.destinations.find((d) => d.platform === 'google_ads');
  assert.equal(g.eventsSent, 0);
  assert.equal(f.calls.filter((c) => c.origin === 'https://datamanager.googleapis.com').length, 0);
  assert.equal(r.destinations.find((d) => d.platform === 'linkedin').eventsSent, 1);
});

test('idempotency: the same event id is never sent twice to a destination that took it; resend:true overrides', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  await hub.send({ events: [purchase()] });
  const before = f.calls.length;
  const r2 = await hub.send({ events: [purchase()] });
  assert.equal(f.calls.length, before);
  assert.ok(r2.destinations.every((d) => d.eventsSent === 0 && d.skipped[0]?.reason === 'already sent to this destination'));
  await hub.send({ events: [purchase()], resend: true });
  assert.equal(f.calls.length, before + 3);
  const stored = await hub.events();
  assert.equal(stored.length, 1);
});

test('dedupe inside one call: a repeated eventId is refused before anything is sent', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  await assert.rejects(hub.send({ events: [purchase(), purchase()] }), /repeats eventId/);
  assert.equal(f.calls.length, 0);
});

test('retry: a transient failure is resent once with the identical body; a permanent one is not', async () => {
  let n = 0;
  const f = mockFetch((c) => {
    if (c.origin === 'https://graph.facebook.com') { n++; return n === 1 ? { status: 503, body: {} } : { body: { events_received: 1 } }; }
    return { status: 201, text: '' };
  });
  const hub = createConversionsHub({ fetch: f, now: () => NOW, sleep: noSleep });
  await hub.addDestination({ platform: 'meta', pixelId: '1234567890', credentials: { accessToken: 't' } });
  const r = await hub.send({ events: [purchase()] });
  const metaCalls = f.calls.filter((c) => c.origin === 'https://graph.facebook.com');
  assert.equal(metaCalls.length, 2);
  assert.equal(metaCalls[0].body, metaCalls[1].body);
  assert.equal(r.destinations[0].eventsAccepted, 1);

  const p = mockFetch(() => ({ status: 400, body: { error: { message: 'Invalid parameter', code: 100 } } }));
  const hub2 = createConversionsHub({ fetch: p, now: () => NOW, sleep: noSleep });
  await hub2.addDestination({ platform: 'meta', pixelId: '1234567890', credentials: { accessToken: 't' } });
  const r2 = await hub2.send({ events: [purchase()] });
  assert.equal(p.calls.length, 1);
  assert.equal(r2.destinations[0].kind, 'permanent');
  assert.equal(r2.pending, 0);
});

test('LinkedIn is never auto-resent (eventId is not an idempotency key there)', async () => {
  const f = mockFetch(() => ({ status: 503, body: {} }));
  const hub = createConversionsHub({ fetch: f, now: () => NOW, sleep: noSleep });
  await hub.addDestination({ platform: 'linkedin', conversionId: '1', eventNames: ['Purchase'], credentials: { accessToken: 't' } });
  const r = await hub.send({ events: [purchase()] });
  assert.equal(f.calls.length, 1);
  assert.equal(r.destinations[0].kind, 'transient');
  assert.equal(r.pending, 0);
});

test('pending queue: a send still failing is parked, then drained on the backoff and marked sent', async () => {
  let up = false; let t = NOW;
  const f = mockFetch(() => (up ? { body: { events_received: 1 } } : { status: 502, body: {} }));
  const store = createMemoryStore();
  const hub = createConversionsHub({ fetch: f, store, now: () => t, sleep: noSleep });
  await hub.addDestination({ platform: 'meta', pixelId: '1234567890', credentials: { accessToken: 't' } });
  const r = await hub.send({ events: [purchase()] });
  assert.equal(r.pending, 1);
  assert.equal(r.destinations[0].willRetry, true);
  const parked = await hub.pending();
  assert.equal(parked.length, 1);
  assert.equal(JSON.stringify(parked).includes('"accessToken"'), false);
  assert.equal((await hub.drainPending()).sent, 0);
  t = NOW + 6 * 60_000; up = true;
  const d = await hub.drainPending();
  assert.equal(d.sent, 1);
  assert.equal((await hub.pending()).length, 0);
  const ev = (await hub.events())[0];
  assert.equal(ev.deliveries[0].status, 'sent');
});

test('dry runs: validateOnly reaches only platforms with a validate mode; nothing is stored', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  const r = await hub.send({ events: [purchase()], validateOnly: true });
  assert.equal(r.destinations.find((d) => d.platform === 'meta').mode, 'skip');
  assert.equal(r.destinations.find((d) => d.platform === 'google_ads').mode, 'validate');
  const g = f.calls.find((c) => c.origin === 'https://datamanager.googleapis.com');
  assert.equal(g.json.validateOnly, true);
  assert.equal(f.calls.some((c) => c.origin === 'https://graph.facebook.com'), false);
  assert.equal(r.stored, false);
  assert.equal((await hub.events()).length, 0);
});

test('abuse hook: a refusal stops the fan-out before any outbound call', async () => {
  const f = healthy();
  const hub = await hubWith(f, { account: 'acct-1' });
  const seen = [];
  setHooks({ abuse: { async check(a) { seen.push(a); return { allow: false, reason: 'blocked' }; } } });
  await assert.rejects(hub.send({ events: [purchase()] }), (e) => e.status === 403 && /blocked/.test(e.message));
  assert.equal(f.calls.length, 0);
  assert.equal(seen[0].event, 'conversions.send');
  assert.equal(seen[0].account, 'acct-1');
  assert.ok(hooks.abuse.check);
});

test('click ids carried forward: a server-side sale picks up the gclid its earlier page view carried', async () => {
  const f = healthy();
  const hub = createConversionsHub({ fetch: f, now: () => NOW, sleep: noSleep });
  await hub.send({ events: [{ eventName: 'PageView', eventId: 'pv-1', eventTime: NOW_S - 3600, sourceUrl: 'https://shop.example/?gclid=CLICK-9', user: { email: 'b@example.org' } }], forward: false });
  await hub.addDestination({ platform: 'google_ads', conversionActionId: '7', customerId: '1', eventNames: ['Purchase'], credentials: { accessToken: 't' } });
  const r = await hub.send({ events: [{ eventName: 'Purchase', eventId: 'o-2', eventTime: NOW_S, value: 5, currency: 'USD', actionSource: 'crm', user: { email: 'B@Example.org' } }] });
  assert.equal(r.carriedClickIds, 1);
  assert.deepEqual(f.calls[0].json.events[0].adIdentifiers, { gclid: 'CLICK-9' });
  const j = await hub.journey({ email: 'b@example.org' });
  assert.equal(j.events, 2); assert.equal(j.purchases, 1); assert.deepEqual(j.lifetimeValue, { USD: 5 });
  assert.equal(j.firstChannel, 'ad_click:google_ads');
});

test('attribution + accuracy read the stored events', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  await hub.send({ events: [purchase({ campaign: { id: 'c-1', platform: 'google' } })] });
  const a = await hub.attribute({ model: 'last_click' });
  assert.equal(a.rows.length, 1); assert.equal(a.rows[0].ref.campaignId, 'c-1'); assert.deepEqual({ USD: 30 }, a.rows[0].revenue);
  const acc = await hub.accuracy();
  assert.ok(acc.every((x) => x.sales === 1 && x.accepted === 1 && x.accuracy === 1));
});

test('webhook ingest: a verified Stripe delivery is sent; a bad signature is refused', async () => {
  const f = healthy();
  const hub = await hubWith(f);
  const body = JSON.stringify({ type: 'checkout.session.completed', created: NOW_S, data: { object: { id: 'cs_1', payment_status: 'paid', amount_total: 1500, currency: 'usd', customer_details: { email: 'p@example.org' } } } });
  const sig = `t=${NOW_S},v1=${createHmac('sha256', 'whsec').update(`${NOW_S}.${body}`).digest('hex')}`;
  const r = await hub.ingest('stripe', { rawBody: body, headers: { 'stripe-signature': sig }, secret: 'whsec' });
  assert.equal(r.eventsReceived, 1);
  await assert.rejects(hub.ingest('stripe', { rawBody: body, headers: { 'stripe-signature': sig }, secret: 'nope' }), (e) => e.status === 401 && e.code === 'bad_signature');
});

test('destinations: views never show credentials or secrets; required fields and unsupported platforms are refused', async () => {
  const hub = createConversionsHub({ fetch: healthy(), now: () => NOW });
  const v = await hub.addDestination({ platform: 'chatgpt', pixelSnippetId: '123456', apiKey: 'sk-capi-1234567890', credentials: { x: 1 } });
  assert.equal(v.platform, 'openai_ads'); assert.equal(v.config.apiKey, '••••7890'); assert.equal(v.hasCredentials, true); assert.equal('credentials' in v, false);
  await assert.rejects(hub.addDestination({ platform: 'linkedin', conversionId: '1' }), /ignores the event name/);
  await assert.rejects(hub.addDestination({ platform: 'meta' }), /needs pixelId/);
  await assert.rejects(hub.addDestination({ platform: 'apple_ads' }), /no conversions API/);
  assert.equal((await hub.listDestinations()).length, 1);
  await hub.removeDestination(v.id);
  assert.equal((await hub.listDestinations()).length, 0);
});
