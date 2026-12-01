import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  verifyStripeSignature, stripeToHubEvent, verifyShopifyWebhook, shopifyOrderToHubEvent, verifyPaddle, paddleToHubEvent,
  chargebeeAuthOk, chargebeeHash, chargebeeBasicPassword, chargebeeToHubEvent, verifyWhopWebhook, whopToHubEvent, ingestWebhook,
  checkoutMetadataFromRefs,
} from '../../src/conversions/index.js';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const T = Math.floor(NOW / 1000);
const stripeSig = (body, secret, t = T) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

test('stripe: a valid signature verifies and parses', () => {
  const body = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
  const r = verifyStripeSignature({ rawBody: body, header: stripeSig(body, 'whsec_abc'), secret: 'whsec_abc', now: NOW });
  assert.equal(r.ok, true); assert.equal(r.event.id, 'evt_1');
});
test('stripe: tolerance rejects a replayed (stale) delivery and a wrong secret', () => {
  const body = '{"id":"evt_1"}';
  assert.deepEqual(verifyStripeSignature({ rawBody: body, header: stripeSig(body, 's3cret', T - 301), secret: 's3cret', now: NOW }), { ok: false, reason: 'stale' });
  assert.equal(verifyStripeSignature({ rawBody: body, header: stripeSig(body, 's3cret', T - 299), secret: 's3cret', now: NOW }).ok, true);
  assert.deepEqual(verifyStripeSignature({ rawBody: body, header: stripeSig(body, 'other'), secret: 's3cret', now: NOW }), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(verifyStripeSignature({ rawBody: body, header: 't=1', secret: 's3cret', now: NOW }), { ok: false, reason: 'missing_signature' });
});
test('stripe: every v1 is tried during a secret rotation, and a tampered body fails', () => {
  const body = '{"id":"evt_2"}';
  const good = createHmac('sha256', 'new').update(`${T}.${body}`).digest('hex');
  const r = verifyStripeSignature({ rawBody: Buffer.from(body), header: `t=${T},v1=${'0'.repeat(64)},v1=${good}`, secret: 'new', now: NOW });
  assert.equal(r.ok, true);
  assert.equal(verifyStripeSignature({ rawBody: body.replace('2', '3'), header: `t=${T},v1=${good}`, secret: 'new', now: NOW }).ok, false);
});
test('stripe: a paid checkout session becomes a Purchase in major units; refunds are skipped', () => {
  const ev = { type: 'checkout.session.completed', created: T, data: { object: { id: 'cs_1', payment_status: 'paid', amount_total: 4999, currency: 'usd', customer: 'cus_9',
    customer_details: { email: 'buyer@example.com' }, metadata: { hermoso_event_id: 'order-77', ...checkoutMetadataFromRefs({ fbc: 'fb.1.1700000000000.AbC', gclid: 'Cj0KCQ' }) } } } };
  const r = stripeToHubEvent(ev);
  assert.deepEqual(r.raw, { eventName: 'Purchase', eventId: 'order-77', eventTime: T, actionSource: 'web', value: 49.99, currency: 'USD', clickIds: { fbc: 'fb.1.1700000000000.AbC', gclid: 'Cj0KCQ' },
    user: { email: 'buyer@example.com', externalId: 'cus_9' } });
  const jpy = stripeToHubEvent({ type: 'checkout.session.completed', data: { object: { id: 'cs_2', payment_status: 'paid', amount_total: 5000, currency: 'jpy' } } });
  assert.equal(jpy.raw.value, 5000);
  assert.match(stripeToHubEvent({ type: 'charge.refunded' }).skip, /refund/);
  assert.match(stripeToHubEvent({ type: 'checkout.session.completed', data: { object: { payment_status: 'unpaid' } } }).skip, /unpaid/);
});

test('shopify: base64 HMAC verifies; a wrong one and a stale trigger are refused', () => {
  const body = JSON.stringify({ id: 1 });
  const h = createHmac('sha256', 'shpss_x').update(body).digest('base64');
  assert.equal(verifyShopifyWebhook({ rawBody: body, hmacHeader: h, secret: 'shpss_x' }).ok, true);
  assert.deepEqual(verifyShopifyWebhook({ rawBody: body, hmacHeader: h, secret: 'shpss_y' }), { ok: false, reason: 'bad_signature' });
  assert.deepEqual(verifyShopifyWebhook({ rawBody: body, hmacHeader: '', secret: 'shpss_x' }), { ok: false, reason: 'missing_signature' });
  assert.deepEqual(verifyShopifyWebhook({ rawBody: body, hmacHeader: h, secret: 'shpss_x', triggeredAt: new Date(NOW - 600e3).toISOString(), toleranceSec: 300, now: NOW }), { ok: false, reason: 'stale' });
  assert.equal(verifyShopifyWebhook({ rawBody: body, hmacHeader: h, secret: 'shpss_x', triggeredAt: new Date(NOW - 60e3).toISOString(), toleranceSec: 300, now: NOW }).ok, true);
});
test('shopify: order mapping skips test / cancelled / unpaid / refunded and maps POS to offline', () => {
  const base = { id: 5551234, email: 'a@example.org', total_price: '20.00', currency: 'EUR', financial_status: 'paid', processed_at: '2026-11-30T10:00:00Z',
    customer: { id: 9, first_name: 'Ana', last_name: 'Lima' }, billing_address: { country_code: 'PT', zip: '1000-001' }, line_items: [{ sku: 'SKU1', title: 'Mug', price: '10.00', quantity: 2 }],
    note_attributes: [{ name: 'hermoso_event_id', value: 'evt-web-1' }] };
  const r = shopifyOrderToHubEvent(base).raw;
  assert.equal(r.eventId, 'evt-web-1'); assert.equal(r.value, 20); assert.equal(r.currency, 'EUR'); assert.equal(r.actionSource, 'web');
  assert.deepEqual(r.items, [{ id: 'SKU1', name: 'Mug', price: 10, quantity: 2 }]);
  assert.equal(r.user.country, 'PT'); assert.equal(r.user.externalId, '9');
  assert.equal(shopifyOrderToHubEvent({ ...base, note_attributes: [] }).raw.eventId, '5551234');
  assert.equal(shopifyOrderToHubEvent({ ...base, source_name: 'pos' }).raw.actionSource, 'offline');
  assert.equal(shopifyOrderToHubEvent({ ...base, test: true }).skip, 'test order');
  assert.equal(shopifyOrderToHubEvent({ ...base, cancelled_at: '2026-11-30' }).skip, 'cancelled');
  assert.match(shopifyOrderToHubEvent({ ...base, financial_status: 'pending' }).skip, /not paid/);
  assert.match(shopifyOrderToHubEvent({ ...base, financial_status: 'refunded' }).skip, /refunds are never forwarded/);
});

test('paddle: ts;h1 signature, rotation, tolerance', () => {
  const body = JSON.stringify({ event_type: 'transaction.completed' });
  const secret = 'pdl_ntfset_test01';
  const h1 = createHmac('sha256', secret).update(`${T}:${body}`).digest('hex');
  assert.equal(verifyPaddle({ rawBody: body, header: `ts=${T};h1=${h1}`, secret, now: NOW }).ok, true);
  assert.equal(verifyPaddle({ rawBody: body, header: `ts=${T};h1=${'a'.repeat(64)};h1=${h1}`, secret, now: NOW }).ok, true);
  assert.deepEqual(verifyPaddle({ rawBody: body, header: `ts=${T - 1000};h1=${h1}`, secret, now: NOW }), { ok: false, reason: 'stale' });
  assert.deepEqual(verifyPaddle({ rawBody: body + ' ', header: `ts=${T};h1=${h1}`, secret, now: NOW }), { ok: false, reason: 'bad_signature' });
});
test('paddle: first subscription payment is Subscribe, a renewal is skipped, totals are minor units', () => {
  const ev = (origin, sub = 'sub_1') => ({ event_type: 'transaction.completed', occurred_at: '2026-11-30T11:00:00Z', data: { id: 'txn_1', status: 'completed', origin, subscription_id: sub, customer_id: 'ctm_1', currency_code: 'USD', details: { totals: { grand_total: '65215' } }, custom_data: { email: 'p@example.net' } } });
  const r = paddleToHubEvent(ev('web')).raw;
  assert.equal(r.eventName, 'Subscribe'); assert.equal(r.value, 652.15); assert.equal(r.user.email, 'p@example.net'); assert.equal(r.user.externalId, 'ctm_1');
  assert.equal(paddleToHubEvent(ev('subscription_charge')).raw.eventName, 'Purchase');
  assert.equal(paddleToHubEvent(ev('web', null)).raw.eventName, 'Purchase');
  assert.match(paddleToHubEvent(ev('subscription_recurring')).skip, /renewals are never forwarded/);
});

test('chargebee: basic auth against a stored hash; renewals skipped', () => {
  const stored = chargebeeHash('pw-123456');
  const auth = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;
  assert.equal(chargebeeAuthOk(auth('hermoso', 'pw-123456'), stored), true);
  assert.equal(chargebeeAuthOk(auth('hermoso', 'wrong'), stored), false);
  assert.equal(chargebeeAuthOk(auth('someone', 'pw-123456'), stored), false);
  assert.equal(chargebeeBasicPassword('Bearer x'), null);
  const ev = (first) => ({ id: 'ev_1', event_type: 'payment_succeeded', occurred_at: T, content: { transaction: { id: 'txn', type: 'payment', status: 'success', amount: 1999, currency_code: 'USD', subscription_id: 'sub_1' }, invoice: { id: 'inv_1', first_invoice: first }, customer: { id: 'c1', email: 'cb@example.net', first_name: 'C' } } });
  assert.deepEqual(chargebeeToHubEvent(ev(true)).raw.eventName, 'Subscribe');
  assert.equal(chargebeeToHubEvent(ev(true)).raw.value, 19.99);
  assert.equal(chargebeeToHubEvent(ev(true)).raw.eventId, 'inv_1');
  assert.match(chargebeeToHubEvent(ev(false)).skip, /renewal/);
});

test('whop: standard-webhooks signature, tolerance, mapping', () => {
  const body = JSON.stringify({ type: 'payment.succeeded', data: {} });
  const secret = 'ws_abcdefghijklmnop';
  const id = 'msg_1';
  const sig = createHmac('sha256', Buffer.from(secret)).update(`${id}.${T}.${body}`).digest('base64');
  const headers = { 'webhook-id': id, 'webhook-timestamp': String(T), 'webhook-signature': `v1,${sig}` };
  assert.equal(verifyWhopWebhook({ rawBody: body, headers, secret, now: NOW }).ok, true);
  assert.deepEqual(verifyWhopWebhook({ rawBody: body, headers: { ...headers, 'webhook-timestamp': String(T - 900) }, secret, now: NOW }), { ok: false, reason: 'stale' });
  assert.deepEqual(verifyWhopWebhook({ rawBody: body, headers: { ...headers, 'webhook-signature': 'v1,AAAA' }, secret, now: NOW }), { ok: false, reason: 'bad_signature' });
  const pay = (extra) => ({ type: 'payment.succeeded', data: { id: 'pay_1', status: 'paid', total: { amount: '29.99', currency: 'usd' }, customer_email: 'w@example.net', user: { id: 'user_1' }, paid_at: '2026-11-30T10:00:00Z', ...extra } });
  assert.equal(whopToHubEvent(pay({ billing_reason: 'subscription_create' })).raw.eventName, 'Subscribe');
  assert.equal(whopToHubEvent(pay({ billing_reason: 'one_time' })).raw.value, 29.99);
  assert.match(whopToHubEvent(pay({ billing_reason: 'subscription_cycle' })).skip, /renewal/);
  assert.match(whopToHubEvent(pay({ substatus: 'refunded' })).skip, /refunded/);
});

test('ingestWebhook: one entry point verifies, maps, or skips', () => {
  const body = JSON.stringify({ type: 'checkout.session.completed', created: T, data: { object: { id: 'cs_9', payment_status: 'paid', amount_total: 100, currency: 'usd' } } });
  const r = ingestWebhook('stripe', { rawBody: body, headers: { 'Stripe-Signature': stripeSig(body, 'k') }, secret: 'k', now: NOW });
  assert.equal(r.ok, true); assert.equal(r.raw.eventId, 'cs_9');
  assert.deepEqual(ingestWebhook('stripe', { rawBody: body, headers: { 'stripe-signature': stripeSig(body, 'other') }, secret: 'k', now: NOW }), { ok: false, reason: 'bad_signature' });
  const cb = ingestWebhook('chargebee', { rawBody: '{"event_type":"subscription_created"}', headers: { authorization: `Basic ${Buffer.from('hermoso:pw').toString('base64')}` }, secret: chargebeeHash('pw') });
  assert.equal(cb.ok, true); assert.match(cb.skip, /not a successful payment/);
  assert.deepEqual(ingestWebhook('nope', {}), { ok: false, reason: 'unknown_source' });
});
