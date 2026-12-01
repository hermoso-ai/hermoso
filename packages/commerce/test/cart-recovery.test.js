import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { setHooks, resetHooks } from '@hermoso/core';
import { cartRecovery as CR, createCartRecovery, verifyShopifyWebhook, shopifyAdminClient } from '../src/shopify/index.js';
import { memoryStore } from '../src/internal.js';
import { mockFetch, shopifyResponder } from './helpers.js';

const SHOP = 'demo-store.myshopify.com';
const T0 = Date.parse('2026-06-01T10:00:00Z');
const settings = (o = {}) => ({ ...CR.defaultCartSettings(), enabled: true, action: 'sequence', sequence: 'cart-flow', ...o });
const payload = (o = {}) => ({
  token: 'tok1', id: 111, cart_token: 'cart1', email: 'Buyer@Example.com', buyer_accepts_marketing: true,
  line_items: [{ title: 'Mug', variant_title: 'Blue', quantity: 2, price: '12.50', variant_id: 4001 }],
  total_price: '25.00', currency: 'USD', updated_at: new Date(T0).toISOString(), created_at: new Date(T0).toISOString(),
  customer: { id: 9, first_name: 'Ada' }, ...o,
});

test('settings: an enabled sequence recovery needs a sequence id; bad values are refused by name', () => {
  assert.equal(CR.normCartSettings({ enabled: true, action: 'sequence' }).ok, false);
  assert.match(CR.normCartSettings({ delayMinutes: 0 }).error, /delayMinutes/);
  assert.match(CR.normCartSettings({ consent: 'maybe' }).error, /consent/);
  assert.match(CR.normCartSettings({ discountCode: 'has space' }).error, /discountCode/);
  const ok = CR.normCartSettings({ enabled: true, action: 'alert', delayHours: 2 });
  assert.equal(ok.ok, true);
  assert.equal(ok.settings.delayMinutes, 120);
  assert.deepEqual(ok.changed.sort(), ['action', 'delayMinutes', 'enabled']);
});

test('timing: a checkout becomes due exactly delayMinutes after its last update, and only once', () => {
  const co = CR.checkoutFromPayload(payload());
  assert.equal(co.email, 'buyer@example.com');
  assert.equal(co.items[0].variantId, '4001');
  let { state, rec } = CR.ingestCheckout({}, co, settings({ delayMinutes: 30 }), T0);
  assert.equal(rec.status, 'waiting');
  assert.equal(rec.dueAt, T0 + 30 * 60_000);
  assert.deepEqual(CR.dueTokens(state, T0 + 29 * 60_000), []);
  assert.deepEqual(CR.dueTokens(state, T0 + 30 * 60_000), ['tok1']);
  const later = CR.checkoutFromPayload(payload({ updated_at: new Date(T0 + 10 * 60_000).toISOString() }));
  ({ state, rec } = CR.ingestCheckout(state, later, settings({ delayMinutes: 30 }), T0 + 10 * 60_000));
  assert.equal(rec.dueAt, T0 + 40 * 60_000);
  const stale = CR.ingestCheckout(state, CR.checkoutFromPayload(payload()), settings(), T0 + 11 * 60_000);
  assert.equal(stale.stale, true);
  const c1 = CR.claim(state, 'tok1', T0 + 41 * 60_000);
  assert.equal(c1.rec.status, 'firing');
  assert.equal(CR.claim(c1.state, 'tok1', T0 + 42 * 60_000), null);
  const sent = CR.settle(c1.state, 'tok1', 'sent', { sequence: 'cart-flow' }, T0 + 42 * 60_000);
  assert.equal(sent.checkouts.tok1.status, 'sent');
  const again = CR.ingestCheckout(sent, CR.checkoutFromPayload(payload({ updated_at: new Date(T0 + 50 * 60_000).toISOString() })), settings(), T0 + 50 * 60_000);
  assert.equal(again.rec.status, 'sent');
});

test('eligibility: consent decides which contact may be used', () => {
  const rec = { email: 'a@example.net', phone: '+15551234567', emailConsent: false, smsConsent: true };
  assert.deepEqual(CR.recoveryContact(rec, { consent: 'marketing' }), { ok: true, email: '', phone: '+15551234567' });
  assert.deepEqual(CR.recoveryContact(rec, { consent: 'any' }), { ok: true, email: 'a@example.net', phone: '+15551234567' });
  assert.equal(CR.recoveryContact({ email: 'a@example.net' }, { consent: 'marketing' }).ok, false);
  assert.match(CR.recoveryContact({}, {}).why, /no email or phone/);
});

test('orders: a waiting checkout becomes completed; a sent one becomes recovered within the attribution window', () => {
  const s = settings({ attributionDays: 7 });
  let { state } = CR.ingestCheckout({}, CR.checkoutFromPayload(payload()), s, T0);
  const order = CR.orderFromPayload({ id: 5001, name: '#1001', checkout_token: 'tok1', total_price: '25.00', currency: 'USD', created_at: new Date(T0 + 5 * 60_000).toISOString() });
  const r = CR.ingestOrder(state, order, s, T0 + 5 * 60_000);
  assert.equal(r.state.checkouts.tok1.status, 'completed');
  ({ state } = CR.ingestCheckout({}, CR.checkoutFromPayload(payload()), s, T0));
  state = CR.claim(state, 'tok1', T0 + 61 * 60_000).state;
  state = CR.settle(state, 'tok1', 'sent', {}, T0 + 61 * 60_000);
  const byBuyer = CR.orderFromPayload({ id: 5002, name: '#1002', email: 'buyer@example.com', total_price: '25.00', currency: 'USD', created_at: new Date(T0 + 2 * 86400_000).toISOString() });
  const r2 = CR.ingestOrder(state, byBuyer, s, T0 + 2 * 86400_000);
  assert.equal(r2.state.checkouts.tok1.status, 'recovered');
  assert.equal(r2.hits[0].matchedBy, 'buyer');
  const late = CR.orderFromPayload({ id: 5003, email: 'buyer@example.com', created_at: new Date(T0 + 9 * 86400_000).toISOString() });
  assert.equal(CR.ingestOrder(state, late, s, T0 + 9 * 86400_000).hits.length, 0);
  const rep = CR.cartReport(r2.state, { now: T0 + 2 * 86400_000 });
  assert.equal(rep.recovered, 1);
  assert.equal(rep.recoveryRate, 100);
});

test('merge fields: the recover link wins, the cart permalink stands in, a discount is appended', () => {
  const rec = { ...CR.checkoutFromPayload(payload()), url: '' };
  const f = CR.cartMergeFields(rec, { discountCode: 'BACK10' }, SHOP);
  assert.equal(f.cart_url, `https://${SHOP}/cart/4001:2`);
  assert.equal(f.discount_url, `https://${SHOP}/cart/4001:2?discount=BACK10`);
  assert.equal(f.cart_total, '$25.00');
  assert.equal(f.greeting_name, 'Ada');
  assert.equal(CR.cartPermalink('evil.example.com', rec.items), '');
});

test('stale claims are settled as failed and never re-sent', () => {
  let { state } = CR.ingestCheckout({}, CR.checkoutFromPayload(payload()), settings(), T0);
  state = CR.claim(state, 'tok1', T0 + 61 * 60_000).state;
  const r = CR.settleStaleClaims(state, T0 + 61 * 60_000 + CR.CART_LIMITS.claimStaleMs + 1);
  assert.equal(r.settled, 1);
  assert.equal(r.state.checkouts.tok1.status, 'failed');
});

test('runner: fires a due checkout after reading it back, hands it to the sender once, then an order recovers it', async () => {
  let now = T0;
  const { fetch, calls } = mockFetch(shopifyResponder({
    CartOne: (v) => { assert.equal(v.q, 'id:111'); return { abandonedCheckouts: { nodes: [{ id: 'gid://shopify/AbandonedCheckout/111', completedAt: null, abandonedCheckoutUrl: `https://${SHOP}/recover/abc` }] } }; },
  }));
  const client = shopifyAdminClient({ shop: SHOP, accessToken: 'shpat_test', granted: 'read_orders', fetch });
  const sent = [], stopped = [];
  const rec = createCartRecovery({ client, store: memoryStore(), now: () => now, send: async (x) => { sent.push(x); return { ok: true, ref: 'flow-1' }; }, stop: async (x) => { stopped.push(x); } });
  await rec.configure({ enabled: true, action: 'sequence', sequence: 'cart-flow', delayMinutes: 60, discountCode: 'BACK10' });
  await rec.handleWebhook({ topic: 'checkouts/create', payload: payload() });
  now = T0 + 59 * 60_000;
  assert.equal((await rec.runDue()).fired, 0);
  now = T0 + 61 * 60_000;
  const out = await rec.runDue();
  assert.equal(out.sent, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].contact.email, 'buyer@example.com');
  assert.equal(sent[0].fields.cart_url, `https://${SHOP}/recover/abc`);
  assert.equal(sent[0].fields.discount_url, `https://${SHOP}/recover/abc?discount=BACK10`);
  assert.equal(calls[0].url, `https://${SHOP}/admin/api/2026-10/graphql.json`);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['x-shopify-access-token'], 'shpat_test');
  now = T0 + 200 * 60_000;
  assert.equal((await rec.runDue()).fired, 0);
  now = T0 + 300 * 60_000;
  const o = await rec.handleWebhook({ topic: 'orders/create', payload: { id: 9001, name: '#1009', checkout_token: 'tok1', total_price: '25.00', currency: 'USD', created_at: new Date(now).toISOString() } });
  assert.equal(o.settled[0].after, 'recovered');
  assert.deepEqual(stopped.map((x) => x.ref), ['flow-1']);
  assert.equal((await rec.report()).recovered, 1);
});

test('runner: a checkout Shopify reports completed is not chased; the abuse hook can refuse a send', async () => {
  let now = T0;
  let completed = true;
  const { fetch } = mockFetch(shopifyResponder({ CartOne: () => ({ abandonedCheckouts: { nodes: [{ id: 'x', completedAt: completed ? new Date(T0).toISOString() : null }] } }) }));
  const client = shopifyAdminClient({ shop: SHOP, accessToken: 'shpat_test', fetch });
  const sends = [];
  const rec = createCartRecovery({ client, now: () => now, send: async (x) => { sends.push(x); return { ok: true }; } });
  await rec.configure({ enabled: true, sequence: 'cart-flow' });
  await rec.handleWebhook({ topic: 'checkouts/update', payload: payload() });
  now = T0 + 61 * 60_000;
  assert.equal((await rec.runDue()).completed, 1);
  assert.equal(sends.length, 0);

  completed = false;
  setHooks({ abuse: { async check({ event }) { return event === 'commerce.cart_recovery.send' ? { allow: false, reason: 'rate limit' } : { allow: true }; } } });
  try {
    await rec.handleWebhook({ topic: 'checkouts/update', payload: payload({ token: 'tok2', id: 222, updated_at: new Date(now).toISOString() }) });
    now += 61 * 60_000;
    const out = await rec.runDue();
    assert.equal(out.skipped, 1);
    assert.equal(sends.length, 0);
    const row = (await rec.report({ status: 'skipped' })).rows[0];
    assert.match(row.outcome.why, /abuse check: rate limit/);
  } finally { resetHooks(); }
});

test('runner: configure refuses a token without read_orders, and needs a sender for a sequence', async () => {
  const client = { shop: SHOP, request: async () => ({}), granted: 'read_products' };
  await assert.rejects(createCartRecovery({ client, send: async () => ({ ok: true }) }).configure({ enabled: true, sequence: 's' }), /read_orders/);
  await assert.rejects(createCartRecovery({ client: { ...client, granted: null } }).configure({ enabled: true, sequence: 's' }), /send function/);
});

test('polling: abandoned checkouts read through GraphQL feed the same records', async () => {
  const { fetch, calls } = mockFetch(shopifyResponder({
    PollCarts: () => ({ abandonedCheckouts: { nodes: [{ id: 'gid://shopify/AbandonedCheckout/777', abandonedCheckoutUrl: `https://${SHOP}/r/1`, createdAt: new Date(T0).toISOString(), updatedAt: new Date(T0).toISOString(), completedAt: null,
      totalPriceSet: { shopMoney: { amount: '40.00', currencyCode: 'CAD' } }, lineItems: { nodes: [{ title: 'Tea', quantity: 1, variant: { id: 'gid://shopify/ProductVariant/55' } }] },
      customer: { id: 'gid://shopify/Customer/3', firstName: 'Lin', defaultEmailAddress: { emailAddress: 'lin@example.org', marketingState: 'SUBSCRIBED' } } }] } }),
  }));
  const rec = createCartRecovery({ client: shopifyAdminClient({ shop: SHOP, accessToken: 't', fetch }), now: () => T0, send: async () => ({ ok: true }) });
  await rec.configure({ enabled: true, sequence: 'x' });
  assert.equal((await rec.pollAbandoned({ since: new Date(T0 - 3600_000).toISOString() })).ingested, 1);
  assert.match(calls[0].json.variables.q, /status:open/);
  const r = (await rec.records()).checkouts['777'];
  assert.equal(r.status, 'waiting');
  assert.equal(r.emailConsent, true);
  assert.equal(r.currency, 'CAD');
});

test('webhook HMAC verification', () => {
  const body = JSON.stringify({ token: 'x' });
  const sig = crypto.createHmac('sha256', 'secret').update(body).digest('base64');
  assert.equal(verifyShopifyWebhook(body, sig, 'secret'), true);
  assert.equal(verifyShopifyWebhook(body, sig, 'other'), false);
  assert.equal(verifyShopifyWebhook(body, 'garbage', 'secret'), false);
});
