import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wooConnection, wooCall, wooOAuthParams, wooUrl, wooRefundOrder, wooProducts, wooCoupons, wooProductView, wooPriceFields, wooScrub, normalizeWooStoreUrl } from '../src/woocommerce/index.js';
import { mockFetch } from './helpers.js';

const KEY = 'ck_' + 'a'.repeat(40), SECRET = 'cs_' + 'b'.repeat(40);
const conn = (respond, extra = {}) => { const f = mockFetch(respond); return { ...f, c: wooConnection({ base: 'shop.example.com', key: KEY, secret: SECRET, fetch: f.fetch, ...extra }) }; };

test('connection: https uses Basic auth on /wp-json/wc/v3; a stripped header is retried once with query-string keys', async () => {
  let n = 0;
  const { c, calls } = conn(() => (++n === 1 ? { status: 401, json: { code: 'woocommerce_rest_cannot_view' } } : { json: [{ id: 1 }], headers: { 'x-wp-total': '1' } }));
  const { data, headers } = await wooCall(c, 'GET', '/products', { query: { per_page: 5 } });
  assert.deepEqual(data, [{ id: 1 }]);
  assert.equal(headers['x-wp-total'], '1');
  assert.equal(calls[0].url, 'https://shop.example.com/wp-json/wc/v3/products?per_page=5');
  assert.equal(calls[0].headers.authorization, 'Basic ' + Buffer.from(`${KEY}:${SECRET}`).toString('base64'));
  assert.match(calls[1].url, /consumer_key=ck_a+&consumer_secret=cs_b+/);
  assert.equal(c.auth, 'query');
  assert.equal(normalizeWooStoreUrl('shop.example.com/wp-admin/'), 'https://shop.example.com');
  assert.equal(wooUrl({ base: 'https://s.example', root: 'rest_route' }, '/orders', { page: 2 }), 'https://s.example/?rest_route=/wc/v3/orders&page=2');
  assert.doesNotMatch(wooScrub(`bad ${SECRET}`, KEY, SECRET), /cs_b{10}/);
});

test('OAuth 1.0a over http is deterministic for a fixed nonce and time, and never sends the secret', () => {
  const a = wooOAuthParams('GET', 'http://s.example/wp-json/wc/v3/orders?page=1', KEY, SECRET, { now: 1_700_000_000_000, nonce: 'n1' });
  const b = wooOAuthParams('GET', 'http://s.example/wp-json/wc/v3/orders?page=1', KEY, SECRET, { now: 1_700_000_000_000, nonce: 'n1' });
  assert.equal(a.oauth_signature, b.oauth_signature);
  assert.equal(a.oauth_signature_method, 'HMAC-SHA256');
  assert.ok(!Object.values(a).includes(SECRET));
});

test('refund: preview first, then confirmAmount must equal the previewed amount; a retry with the same key is not refunded twice', async () => {
  const order = { id: 77, number: '77', status: 'processing', currency: 'USD', total: '30.00', payment_method: 'stripe', payment_method_title: 'Card', refunds: [], line_items: [{ id: 5, name: 'Mug', quantity: 2, total: '30.00', taxes: [] }] };
  const refunds = [];
  const { c, calls } = conn((r) => {
    if (r.path.endsWith('/orders/77') && r.method === 'GET') return { json: { ...order, refunds: refunds.map((x) => ({ id: x.id, total: `-${x.amount}` })) } };
    if (r.path.endsWith('/orders/77/refunds') && r.method === 'GET') return { json: refunds };
    if (r.path.endsWith('/orders/77/refunds') && r.method === 'POST') { const x = { id: refunds.length + 1, amount: r.json.amount, refunded_payment: true, meta_data: r.json.meta_data }; refunds.push(x); return { json: x }; }
    throw new Error(`${r.method} ${r.path}`);
  });
  const p = await wooRefundOrder(c, { id: 77, lineItems: [{ lineItemId: 5, quantity: 1 }] });
  assert.equal(p.needsConfirm, true);
  assert.equal(p.confirmAmount, '15.00');
  await assert.rejects(wooRefundOrder(c, { id: 77, lineItems: [{ lineItemId: 5, quantity: 1 }], confirm: true, confirmAmount: '20.00' }), (e) => e.status === 409);
  const done = await wooRefundOrder(c, { id: 77, lineItems: [{ lineItemId: 5, quantity: 1 }], confirm: true, confirmAmount: '15.00' });
  assert.equal(done.refunded, true);
  const post = calls.find((x) => x.method === 'POST');
  assert.equal(post.json.amount, '15.00');
  assert.deepEqual(post.json.line_items, [{ id: 5, quantity: 1, refund_total: 15, refund_tax: [] }]);
  assert.equal(post.json.meta_data[0].key, 'commerce_refund_key');
  const again = await wooRefundOrder(c, { id: 77, lineItems: [{ lineItemId: 5, quantity: 1 }], confirm: true, confirmAmount: '15.00' });
  assert.equal(again.alreadyDone, true);
  assert.equal(calls.filter((x) => x.method === 'POST').length, 1);
});

test('catalog: product view mapping, price/compare-at mapping, publish is confirm-gated, an existing coupon code is refused', async () => {
  const v = wooProductView({ id: 3, name: 'Tea &amp; Cup', type: 'simple', status: 'publish', regular_price: '20.00', sale_price: '15.00', images: [{ id: 9, src: 'https://s.example/t.jpg' }], categories: [{ id: 2, name: 'Kitchen' }], tags: [{ name: 'gift' }], meta_data: [{ key: '_internal', value: 1 }, { key: 'origin', value: 'JP' }] });
  assert.equal(v.name, 'Tea & Cup');
  assert.deepEqual(v.meta, [{ id: undefined, key: 'origin', value: 'JP' }]);
  assert.deepEqual(wooPriceFields({ price: 15, compareAtPrice: 20 }), { regular_price: '20.00', sale_price: '15.00' });
  assert.throws(() => wooPriceFields({ price: 20, compareAtPrice: 15 }), /must be above price/);

  const { c, calls } = conn((r) => {
    if (r.path.endsWith('/coupons') && r.method === 'GET') return { json: [{ id: 4, code: 'spring', status: 'publish' }] };
    throw new Error(`${r.method} ${r.path}`);
  });
  const gated = await wooProducts(c, { action: 'create', title: 'New', price: 10, status: 'publish' });
  assert.equal(gated.needsConfirm, true);
  assert.equal(calls.length, 0);
  await assert.rejects(wooCoupons(c, { action: 'create', code: 'SPRING', percentOff: 10 }), (e) => e.status === 409 && /already exists/.test(e.message));
});
