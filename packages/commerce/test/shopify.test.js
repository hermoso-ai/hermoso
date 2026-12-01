import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, resetHooks } from '@hermoso/core';
import {
  shopifyAdminClient, shopifyGql, shopifyErrorKind, shopifyThrottleWaitMs, shopifyGqlErrorDigest, normalizeShopDomain,
  shopifyCreateDiscount, shopifyDiscountPlan, shopifyListOrders, shopifyOrderPeriod, shopifyOrderRef, shopifySalesAggregate, shopifyTrackedMarks, shopifyOrderRow,
  shopifyChangeInventory,
} from '../src/shopify/index.js';
import { mockFetch, shopifyResponder } from './helpers.js';

const SHOP = 'demo-store.myshopify.com';
const client = (fetch, extra = {}) => ({ ...shopifyAdminClient({ shop: SHOP, accessToken: 'shpat_abc', fetch }), sleep: async () => {}, ...extra });

test('client: POSTs the query to the versioned Admin GraphQL endpoint with the token header', async () => {
  const { fetch, calls } = mockFetch(() => ({ json: { data: { shop: { name: 'Demo' } } } }));
  const c = shopifyAdminClient({ shop: 'demo-store', accessToken: 'shpat_abc', fetch });
  assert.deepEqual(await c.request('query Shop { shop { name } }', { a: 1 }), { shop: { name: 'Demo' } });
  assert.equal(calls[0].url, `https://${SHOP}/admin/api/2026-10/graphql.json`);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['x-shopify-access-token'], 'shpat_abc');
  assert.deepEqual(calls[0].json, { query: 'query Shop { shop { name } }', variables: { a: 1 } });
  assert.equal(normalizeShopDomain('https://Demo-Store.myshopify.com/admin'), SHOP);
  assert.equal(normalizeShopDomain('evil.com'), '');
});

test('GraphQL errors: THROTTLED is retried with the wait the cost extension asks for, then succeeds', async () => {
  const waits = [];
  let n = 0;
  const { fetch, calls } = mockFetch(() => (++n < 3
    ? { json: { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }], extensions: { cost: { requestedQueryCost: 102, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 2, restoreRate: 50 } } } } }
    : { json: { data: { orders: { nodes: [] } } } }));
  const { data } = await shopifyGql(client(fetch, { sleep: async (ms) => waits.push(ms) }), 'query X { orders { nodes { id } } }', {}, { need: 'none' });
  assert.deepEqual(data, { orders: { nodes: [] } });
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [2250, 2250]);
  assert.equal(shopifyThrottleWaitMs(null), null);
});

test('GraphQL errors: a throttle that never clears is a 429; ACCESS_DENIED names the scope; userErrors read as Shopify said', async () => {
  const throttled = mockFetch(() => ({ json: { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] } }));
  await assert.rejects(shopifyGql(client(throttled.fetch), 'query X { a }', {}, { need: 'none' }), (e) => e.status === 429 && /rate-limiting/.test(e.message));
  assert.equal(throttled.calls.length, 4);

  const denied = mockFetch(() => ({ json: { errors: [{ message: 'Access denied for orders field.', extensions: { code: 'ACCESS_DENIED' }, path: ['orders'] }] } }));
  await assert.rejects(shopifyGql(client(denied.fetch), 'query Orders { orders { nodes { id } } }'), (e) => e.status === 403 && /read_orders/.test(e.message) && /ACCESS_DENIED/.test(e.vendorDetail));

  const frozen = mockFetch(() => ({ status: 402, json: { errors: 'Unavailable Shop' } }));
  await assert.rejects(shopifyGql(client(frozen.fetch), 'query X { a }', {}, { need: 'none' }), /frozen/);

  assert.equal(shopifyErrorKind({ errors: [{ message: 'x', extensions: { code: 'THROTTLED' } }] }), 'throttled');
  assert.equal(shopifyErrorKind({ status: 401 }), 'auth');
  const digest = shopifyGqlErrorDigest({ status: 200, errors: [{ message: 'bad token shpat_secret123 for a@example.com', extensions: { code: 'X' } }] });
  assert.doesNotMatch(digest.text, /shpat_secret123|a@b\.co/);
});

test('scope pre-check refuses before any network call when the grant is known', async () => {
  const { fetch, calls } = mockFetch(() => ({ json: { data: {} } }));
  await assert.rejects(shopifyGql(client(fetch, { granted: 'read_products' }), 'query O { orders { nodes { id } } }'), /read_orders/);
  assert.equal(calls.length, 0);
});

test('protected customer data: redacted fields keep the rest of the answer and are reported withheld', async () => {
  const { fetch } = mockFetch(() => ({ json: { data: { orders: { nodes: [{ id: 'gid://shopify/Order/1', name: '#1001', email: null, totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'USD' } } }], pageInfo: { hasNextPage: false } } },
    errors: [{ message: 'This app is not approved to use the email field.', path: ['orders', 'nodes', '0', 'email'] }] } }));
  const out = await shopifyListOrders(client(fetch), { days: 7 }, { now: Date.parse('2026-06-10T00:00:00Z') });
  assert.equal(out.count, 1);
  assert.equal(out.withheld, true);
  assert.equal(out.orders[0].buyer.email, null);
  assert.equal(out.orders[0].buyer.withheld, true);
});

test('orders: period rules, order references and the sales aggregate', () => {
  const now = Date.parse('2026-06-10T00:00:00Z');
  assert.match(shopifyOrderPeriod({ from: '2026-01-01' }, { now }).refusal, /last 60 days/);
  assert.ok(shopifyOrderPeriod({ from: '2026-01-01' }, { now, granted: 'read_orders,read_all_orders' }).from);
  assert.deepEqual(shopifyOrderRef('#1523'), { name: '#1523' });
  assert.deepEqual(shopifyOrderRef('5551234567890'), { gid: 'gid://shopify/Order/5551234567890', name: '#5551234567890' });
  const rows = [
    shopifyOrderRow({ id: '1', name: '#1', discountCodes: ['SPRING'], currentTotalPriceSet: { shopMoney: { amount: '50.00', currencyCode: 'USD' } }, totalPriceSet: { shopMoney: { amount: '60.00', currencyCode: 'USD' } }, customerJourneySummary: { ready: true, lastVisit: { source: 'Facebook', utmParameters: { source: 'fb', medium: 'paid', campaign: 'launch' } } } }),
    shopifyOrderRow({ id: '2', name: '#2', test: true, currentTotalPriceSet: { shopMoney: { amount: '5.00', currencyCode: 'USD' } } }),
  ];
  const agg = shopifySalesAggregate(rows, { marks: shopifyTrackedMarks({ codes: ['spring'], campaigns: ['launch'] }) });
  assert.equal(agg.totals.orders, 1);
  assert.equal(agg.totals.testOrdersLeftOut, 1);
  assert.equal(agg.tracked.orders, 1);
  assert.equal(agg.tracked.orderList[0].matchedBy.length, 2);
});

test('discounts: the plan validates; without confirm nothing is created; with confirm the mutation body is DiscountCodeBasicInput', async () => {
  const now = Date.parse('2026-06-10T12:00:00Z');
  assert.match(shopifyDiscountPlan({ code: 'A B', percentOff: 10 }).refusal, /space/);
  assert.match(shopifyDiscountPlan({ code: 'X', percentOff: 10, amountOff: 5 }).refusal, /exactly one/);
  assert.match(shopifyDiscountPlan({ code: 'X', percentOff: 10, minSubtotal: 5, minQuantity: 2 }).refusal, /not both/);
  const handlers = {
    ShopTimezone: () => ({ shop: { ianaTimezone: 'America/Toronto' } }),
    CreateCode: (v) => { assert.equal(v.basicCodeDiscount.code, 'SPRING20'); assert.deepEqual(v.basicCodeDiscount.customerGets, { value: { percentage: 0.2 }, items: { all: true } }); assert.deepEqual(v.basicCodeDiscount.minimumRequirement, { subtotal: { greaterThanOrEqualToSubtotal: '50' } }); assert.equal(v.basicCodeDiscount.usageLimit, 100); return { discountCodeBasicCreate: { codeDiscountNode: { id: 'gid://shopify/DiscountCodeNode/9' }, userErrors: [] } }; },
    OneDiscount: () => ({ discountNode: { id: 'gid://shopify/DiscountCodeNode/9', discount: { __typename: 'DiscountCodeBasic', title: 'SPRING20', status: 'ACTIVE', startsAt: new Date(now).toISOString(), endsAt: null, usageLimit: 100, appliesOncePerCustomer: false, asyncUsageCount: 0, codes: { nodes: [{ code: 'SPRING20' }] }, customerGets: { value: { percentage: 0.2 } }, minimumRequirement: { greaterThanOrEqualToSubtotal: { amount: '50.0', currencyCode: 'USD' } } } } }),
  };
  const { fetch, calls } = mockFetch(shopifyResponder(handlers));
  const c = client(fetch, { granted: 'write_discounts' });
  const opts = { code: 'SPRING20', percentOff: 20, minSubtotal: 50, usageLimit: 100 };
  const preview = await shopifyCreateDiscount(c, opts, { now });
  assert.equal(preview.needsConfirm, true);
  assert.equal(calls.filter((x) => /mutation/.test(x.json.query)).length, 0);
  const audits = [];
  setHooks({ audit: { record: async (e) => { audits.push(e); } } });
  try {
    const made = await shopifyCreateDiscount(c, { ...opts, confirm: true }, { now });
    assert.equal(made.created, true);
    assert.equal(made.verified, true);
    assert.match(made.note, /20% off/);
    assert.deepEqual(audits.map((a) => a.op), ['shopify.discount.create']);
  } finally { resetHooks(); }
});

test('discounts: userErrors are passed through with the field named and nothing claimed', async () => {
  const { fetch } = mockFetch(shopifyResponder({
    ShopTimezone: () => ({ shop: { ianaTimezone: '' } }),
    CreateCode: () => ({ discountCodeBasicCreate: { codeDiscountNode: null, userErrors: [{ code: 'TAKEN', field: ['basicCodeDiscount', 'code'], message: 'Code must be unique' }] } }),
  }));
  await assert.rejects(shopifyCreateDiscount(client(fetch), { code: 'DUP', amountOff: 5, confirm: true }), (e) => /basicCodeDiscount\.code: Code must be unique/.test(e.message) && /Nothing was created/.test(e.message) && e.shopifyCodes[0] === 'TAKEN');
});

test('inventory: preview reads current stock; confirm sends compare-and-swap quantities with an idempotency key', async () => {
  const level = (n) => ({ inventoryItem: { id: 'gid://shopify/InventoryItem/7', tracked: true, inventoryLevels: { nodes: [{ location: { id: 'gid://shopify/Location/1', name: 'Main' }, quantities: [{ name: 'available', quantity: n }, { name: 'on_hand', quantity: n }] }] } } });
  let stock = 5;
  const { fetch, calls } = mockFetch(shopifyResponder({
    OpsLocations: () => ({ locations: { nodes: [{ id: 'gid://shopify/Location/1', name: 'Main', isActive: true }], pageInfo: { hasNextPage: false } } }),
    OpsVariantStock: () => ({ productVariant: { id: 'gid://shopify/ProductVariant/3', title: 'Default Title', sku: 'MUG', product: { id: 'gid://shopify/Product/2', title: 'Mug' }, ...level(stock) } }),
    OpsInvSet: (v) => { stock = v.input.quantities[0].quantity; return { inventorySetQuantities: { inventoryAdjustmentGroup: { reason: v.input.reason }, userErrors: [] } }; },
  }));
  const c = client(fetch);
  const change = { mode: 'set', changes: [{ variantId: '3', location: 'Main', quantity: 12 }] };
  const p = await shopifyChangeInventory(c, change);
  assert.equal(p.needsConfirm, true);
  assert.equal(p.changes[0].expected, 5);
  const done = await shopifyChangeInventory(c, { ...change, confirm: true, changes: [{ ...change.changes[0], expected: 5 }] });
  assert.equal(done.verified, true);
  const set = calls.find((x) => /OpsInvSet/.test(x.json.query)).json.variables;
  assert.deepEqual(set.input.quantities[0], { inventoryItemId: 'gid://shopify/InventoryItem/7', locationId: 'gid://shopify/Location/1', quantity: 12, changeFromQuantity: 5 });
  assert.match(set.idempotencyKey, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(set.input.referenceDocumentUri, /^gid:\/\/commerce\/InventoryChange\//);
  stock = 4;
  await assert.rejects(shopifyChangeInventory(c, { ...change, confirm: true, changes: [{ ...change.changes[0], expected: 12 }] }), (e) => e.status === 409);
});
