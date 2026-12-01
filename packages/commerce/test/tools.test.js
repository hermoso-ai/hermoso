import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTool, normalizeTools, classifyCall } from '@hermoso/agent';
import { getTools } from '../src/index.js';
import { mockFetch, shopifyResponder } from './helpers.js';

const SHOP = 'demo-store.myshopify.com';
const byName = (tools) => Object.fromEntries(tools.map((t) => [t.name, t]));

const GATED = {
  shopify_create_discount: [{ code: 'SPRING20', percentOff: 20 }, 'outward'],
  shopify_disable_discount: [{ code: 'SPRING20' }, 'outward'],
  shopify_change_inventory: [{ changes: [{ sku: 'MUG-1', location: 'Main', quantity: 5 }] }, 'outward'],
  send_cart_recoveries: [{}, 'outward'],
  merchant_upsert_product: [{ offerId: 'MUG-1', title: 'Mug' }, 'outward'],
  merchant_update_product: [{ offerId: 'MUG-1', price: { value: 9.99, currencyCode: 'USD' } }, 'outward'],
  merchant_create_promotion: [{ promotionId: 'bf', longTitle: '20% off' }, 'outward'],
  delete_merchant_product: [{ offerId: 'MUG-1' }, 'delete'],
  delete_meta_catalog: [{ catalogId: '500' }, 'delete'],
  delete_meta_catalog_product: [{ catalogId: '500', retailerId: 'MUG-1' }, 'delete'],
  meta_save_catalog_product: [{ catalogId: '500', mode: 'add', product: { retailerId: 'MUG-1', price: 12 } }, 'outward'],
  meta_sync_catalog: [{ catalogId: '500' }, 'outward'],
  woo_refund_order: [{ id: '1001', full: true }, 'outward'],
  woo_set_stock: [{ changes: [{ sku: 'MUG-1', quantity: 3 }] }, 'outward'],
  woo_update_product: [{ id: '5', price: 19.99 }, 'outward'],
  woo_create_coupon: [{ code: 'SPRING', percentOff: 10 }, 'outward'],
};
const READS = ['shopify_list_orders', 'shopify_sales_report', 'shopify_list_discounts', 'shopify_get_inventory', 'cart_recovery_report',
  'merchant_list_accounts', 'merchant_account_status', 'merchant_list_products', 'merchant_list_promotions',
  'meta_list_catalogs', 'meta_list_product_sets', 'meta_list_catalog_products', 'woo_list_orders', 'woo_get_stock', 'woo_list_products', 'woo_list_coupons', 'normalize_product'];

test('getTools() needs no options, makes no network call, and every tool is in the shared shape', () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('getTools must not touch the network'); };
  try {
    const tools = getTools();
    assert.ok(tools.length >= 20);
    for (const t of tools) {
      const n = normalizeTool(t);
      assert.equal(n.group, 'commerce');
      assert.match(t.name, /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/, `${t.name} is snake_case`);
      assert.equal(t.inputSchema.type, 'object');
      assert.equal(t.inputSchema.additionalProperties, false, `${t.name} schema is closed`);
      assert.ok(t.description.length > 20);
    }
    const { tools: normalized, duplicates } = normalizeTools(tools);
    assert.deepEqual(duplicates, []);
    assert.equal(normalized.length, tools.length);
    assert.equal(new Set(tools.map((t) => t.name)).size, tools.length);
  } finally { globalThis.fetch = realFetch; }
});

test('sending, publishing, price changes, refunds and deletes are gated; lookups are reads; previews are not gated', () => {
  const t = byName(getTools({ env: {} }));
  for (const [name, [args, kind]] of Object.entries(GATED)) {
    assert.ok(t[name], `${name} exists`);
    const c = classifyCall(t[name], args);
    assert.equal(c.gated, true, `${name} is gated`);
    assert.equal(c.kind, kind, `${name} is ${kind}`);
    assert.ok(c.summary.length > 10);
    if (t[name].inputSchema.properties.preview) assert.equal(classifyCall(t[name], { ...args, preview: true }).gated, false, `${name} preview is not gated`);
  }
  for (const name of READS) { assert.ok(t[name], `${name} exists`); assert.equal(classifyCall(t[name], {}).kind, 'read', `${name} is a read`); }
  assert.equal(classifyCall(t.woo_update_product, { id: '5', title: 'New name' }).kind, 'write');
  assert.equal(classifyCall(t.merchant_update_product, { offerId: 'MUG-1', title: 'Mug' }).kind, 'write');
  assert.equal(classifyCall(t.meta_save_catalog_product, { catalogId: '500', product: { retailerId: 'MUG-1', name: 'Mug' } }).kind, 'write');
  assert.equal(classifyCall(t.cart_recovery_configure, { enabled: true }).kind, 'write');
  assert.equal(classifyCall(t.meta_create_catalog, { name: 'Main' }).kind, 'write');
});

test('a platform that is not configured fails with a sentence naming what to set', async () => {
  const t = byName(getTools({ env: {} }));
  await assert.rejects(t.shopify_list_orders.run({}, {}), (e) => e.status === 401 && e.notConnected && /SHOPIFY_SHOP/.test(e.message));
  await assert.rejects(t.merchant_list_accounts.run({}, {}), (e) => e.notConnected && /GOOGLE_MERCHANT_ACCESS_TOKEN/.test(e.message));
  await assert.rejects(t.meta_list_catalogs.run({}, {}), (e) => e.notConnected && /META_ACCESS_TOKEN/.test(e.message));
  await assert.rejects(t.woo_list_orders.run({}, {}), (e) => e.notConnected && /WOOCOMMERCE_URL/.test(e.message));
  await assert.rejects(t.meta_sync_catalog.run({ catalogId: '500' }, {}), (e) => e.notConnected);
});

test('end to end: shopify_create_discount previews without writing, then creates once the host approves', async () => {
  const now = new Date().toISOString();
  const { fetch, calls } = mockFetch(shopifyResponder({
    ShopTimezone: () => ({ shop: { ianaTimezone: 'America/Toronto' } }),
    CreateCode: (v) => { assert.equal(v.basicCodeDiscount.code, 'SPRING20'); return { discountCodeBasicCreate: { codeDiscountNode: { id: 'gid://shopify/DiscountCodeNode/9' }, userErrors: [] } }; },
    OneDiscount: () => ({ discountNode: { id: 'gid://shopify/DiscountCodeNode/9', discount: { __typename: 'DiscountCodeBasic', title: 'SPRING20', status: 'ACTIVE', startsAt: now, endsAt: null, usageLimit: null, appliesOncePerCustomer: false, asyncUsageCount: 0, codes: { nodes: [{ code: 'SPRING20' }] }, customerGets: { value: { percentage: 0.2 } }, minimumRequirement: null } } }),
  }));
  const t = byName(getTools({ env: {}, shopify: { shop: SHOP, accessToken: 'shpat_test', fetch } }));
  const preview = await t.shopify_create_discount.run({ code: 'SPRING20', percentOff: 20, preview: true, confirm: true }, {});
  assert.equal(preview.needsConfirm, true);
  assert.equal(calls.filter((c) => /mutation/.test(c.json.query)).length, 0, 'a preview never writes, even with confirm set');
  const made = await t.shopify_create_discount.run({ code: 'SPRING20', percentOff: 20, confirm: true }, {});
  assert.equal(made.created, true);
  assert.equal(made.verified, true);
  assert.match(t.shopify_create_discount.summarize(made), /Created on demo-store\.myshopify\.com/);
  assert.equal(calls[0].url, `https://${SHOP}/admin/api/2026-10/graphql.json`);
  assert.equal(calls[0].headers['x-shopify-access-token'], 'shpat_test');
});

test('end to end: cart recovery polls Shopify, sends a due recovery once through the injected sender, and reports it', async () => {
  const T0 = Date.parse('2026-06-01T10:00:00Z');
  let clock = T0;
  const { fetch } = mockFetch(shopifyResponder({
    PollCarts: () => ({ abandonedCheckouts: { nodes: [{ id: 'gid://shopify/AbandonedCheckout/777', abandonedCheckoutUrl: `https://${SHOP}/r/1`, createdAt: new Date(T0).toISOString(), updatedAt: new Date(T0).toISOString(), completedAt: null,
      totalPriceSet: { shopMoney: { amount: '40.00', currencyCode: 'CAD' } }, lineItems: { nodes: [{ title: 'Tea', quantity: 1, variant: { id: 'gid://shopify/ProductVariant/55' } }] },
      customer: { id: 'gid://shopify/Customer/3', firstName: 'Lin', defaultEmailAddress: { emailAddress: 'lin@example.com', marketingState: 'SUBSCRIBED' } } }] } }),
    CartOne: () => ({ abandonedCheckouts: { nodes: [{ id: 'gid://shopify/AbandonedCheckout/777', completedAt: null, abandonedCheckoutUrl: `https://${SHOP}/r/1` }] } }),
  }));
  const sent = [];
  const t = byName(getTools({ env: {}, shopify: { shop: SHOP, accessToken: 't', fetch }, cartRecovery: { now: () => clock, send: async ({ contact, fields }) => { sent.push({ email: contact.email, url: fields.cart_url }); return { ok: true, ref: 'r1' }; } } }));

  const bad = byName(getTools({ env: {}, shopify: { shop: SHOP, accessToken: 't', fetch } }));
  await assert.rejects(bad.cart_recovery_configure.run({ enabled: true, sequence: 'x' }, {}), /needs a sender/);

  const cfg = await t.cart_recovery_configure.run({ enabled: true, delayMinutes: 30, sequence: 'cart-flow' }, {});
  assert.equal(cfg.settings.enabled, true);
  assert.equal((await t.cart_recovery_poll.run({ since: new Date(T0 - 3600_000).toISOString() }, {})).ingested, 1);
  clock = T0 + 10 * 60_000;
  assert.equal((await t.send_cart_recoveries.run({}, {})).sent, 0, 'not due before the idle delay');
  clock = T0 + 31 * 60_000;
  const run = await t.send_cart_recoveries.run({}, {});
  assert.equal(run.sent, 1);
  assert.deepEqual(sent, [{ email: 'lin@example.com', url: `https://${SHOP}/r/1` }]);
  assert.equal((await t.send_cart_recoveries.run({}, {})).fired, 0, 'never sent twice');
  const rep = await t.cart_recovery_report.run({}, {});
  assert.equal(rep.recoveriesSent, 1);
  assert.match(t.cart_recovery_report.summarize(rep), /777 · sent/);
});

test('end to end: Meta catalogs from a credential store keyed by account, WooCommerce orders over REST, and normalize_product', async () => {
  const meta = mockFetch((r) => (r.path === '/v25.0/me/businesses' ? { json: { data: [{ id: '10', name: 'Acme' }] } } : { json: { data: [{ id: '500', name: 'Main', product_count: 3 }] } }));
  const asked = [];
  const credentials = { get: async (account, provider) => { asked.push([account, provider]); return provider === 'meta' ? { accessToken: 'meta-token' } : null; } };
  const t = byName(getTools({ env: {}, credentials, fetch: meta.fetch }));
  const cats = await t.meta_list_catalogs.run({}, { account: 'acct-1' });
  assert.equal(cats.catalogs[0].id, '500');
  assert.deepEqual(asked, [['acct-1', 'meta']]);
  assert.equal(meta.calls[0].query.access_token, 'meta-token');
  assert.match(t.meta_list_catalogs.summarize(cats), /500 · Main · 3 products · Acme/);

  const KEY = 'ck_' + 'a'.repeat(40), SECRET = 'cs_' + 'b'.repeat(40);
  const wooF = mockFetch((r) => (r.path === '/wp-json/wc/v3/orders'
    ? { json: [{ id: 41, number: '1001', status: 'processing', currency: 'EUR', total: '24.00', date_created_gmt: '2026-11-30T10:00:00', line_items: [{ id: 1, name: 'Mug', quantity: 2, total: '24.00', taxes: [] }], refunds: [] }], headers: { 'x-wp-total': '1', 'x-wp-totalpages': '1' } }
    : { status: 404, json: { code: 'rest_no_route' } }));
  const w = byName(getTools({ env: {}, woocommerce: { base: 'https://shop.example.com', key: KEY, secret: SECRET, fetch: wooF.fetch } }));
  const orders = await w.woo_list_orders.run({ status: 'processing' }, {});
  assert.equal(orders.orders.length, 1);
  assert.equal(wooF.calls[0].query.status, 'processing');
  assert.match(w.woo_list_orders.summarize(orders), /1001/);

  const p = await t.normalize_product.run({ platform: 'woocommerce', record: { name: 'Mug', permalink: 'https://shop.example.com/mug', price: '12.00', images: [{ src: 'https://shop.example.com/mug.jpg' }] }, currency: 'EUR' });
  assert.equal(p.product.title, 'Mug');
  assert.equal(p.product.price, '12.00');
  assert.equal(p.product.currency, 'EUR');
});

test('delete_meta_catalog preview states the exact confirm count it requires, and what it is made of', async () => {
  const f = mockFetch((r) => {
    if (r.path.endsWith('/product_sets')) return { json: { data: [{ id: '1' }, { id: '2' }] } };
    return { json: { id: '500', name: 'Main', product_count: 40 } };
  });
  const t = byName(getTools({ env: {}, credentials: { get: async () => ({ accessToken: 'tok' }) }, fetch: f.fetch }));
  const p = await t.delete_meta_catalog.run({ catalogId: '500', preview: true }, { account: 'a' });
  assert.equal(p.confirmChildren, 42);
  assert.deepEqual(p.needs, ['confirmName', 'confirmChildren']);
  assert.match(p.summary, /confirmChildren 42 \(the count it requires: 40 products \+ 2 product sets\)/);
});
