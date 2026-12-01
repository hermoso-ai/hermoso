import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeFrom, productFromShopifyGraphql, productFromWooCommerce, productFromMerchant, productFromMetaItem, productFromHtml, productFromShopifyJs,
  normalizePrice, mergeLive, markFetchFailed, priceIsCurrent, findProduct, upsertProducts, productId,
} from '../src/product-catalog.js';

const NOW = Date.parse('2026-06-01T12:00:00Z');

test('Shopify Admin GraphQL product → normalised product', () => {
  const p = productFromShopifyGraphql({ id: 'gid://shopify/Product/42', title: 'Mug', descriptionHtml: '<p>Holds coffee.</p><ul><li>Dishwasher safe</li><li>350 ml capacity</li></ul>', onlineStoreUrl: 'https://shop.example/products/mug',
    featuredMedia: { image: { url: 'https://cdn.example/a.jpg' } }, media: { nodes: [{ image: { url: 'https://cdn.example/a.jpg' } }, { image: { url: 'https://cdn.example/b.jpg' } }] }, priceRangeV2: { minVariantPrice: { amount: '12.5', currencyCode: 'USD' } } }, { now: NOW });
  assert.equal(p.source, 'shopify');
  assert.equal(p.price, '12.50');
  assert.equal(p.currency, 'USD');
  assert.deepEqual(p.images, ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg']);
  assert.deepEqual(p.sellingPoints, ['Dishwasher safe', '350 ml capacity']);
  assert.equal(p.platformId, '42');
  assert.equal(p.fetchedAt, NOW);
  assert.equal(p.id, productId({ url: 'https://shop.example/products/mug' }));
});

test('WooCommerce, Merchant and Meta records → the same shape', () => {
  const w = productFromWooCommerce({ id: 7, name: 'Tea &amp; Cup', permalink: 'https://w.example/p/tea', price: '9.00', images: [{ src: 'https://w.example/t.jpg' }], short_description: 'Loose leaf.' }, { currency: 'EUR', now: NOW });
  assert.deepEqual([w.title, w.price, w.currency, w.source, w.platformId], ['Tea & Cup', '9.00', 'EUR', 'woocommerce', '7']);
  const g = productFromMerchant({ offerId: 'sku1', productAttributes: { title: 'Lamp', link: 'https://m.example/lamp', imageLink: 'https://m.example/l.jpg', price: { amountMicros: '49990000', currencyCode: 'GBP' }, description: 'Warm light' } }, { now: NOW });
  assert.deepEqual([g.title, g.price, g.currency, g.source, g.platformId], ['Lamp', '49.99', 'GBP', 'merchant', 'sku1']);
  const m = productFromMetaItem({ retailer_id: 'R1', name: 'Sock', price: '1,299.00 JPY', url: 'https://x.example/s', image_url: 'https://x.example/s.jpg' }, { now: NOW });
  assert.deepEqual([m.price, m.currency, m.source, m.platformId], ['1299.00', 'JPY', 'meta', 'R1']);
  assert.equal(normalizeFrom('woo', { id: 1, name: 'A', price: '2' }, { currency: 'USD' }).price, '2.00');
  assert.throws(() => normalizeFrom('etsy', {}), /Unknown platform/);
});

test('page and theme payloads; EU and US price formats', () => {
  const html = '<script type="application/ld+json">{"@type":"Product","name":"Boot","image":["/b.jpg"],"offers":{"price":"120","priceCurrency":"CAD"}}</script>';
  const p = productFromHtml(html, 'https://b.example/products/boot');
  assert.deepEqual([p.title, p.price, p.currency, p.images[0]], ['Boot', '120.00', 'CAD', 'https://b.example/b.jpg']);
  assert.equal(productFromShopifyJs({ title: 'Cap', handle: 'cap', price: 2500, images: ['//cdn.example/c.jpg'] }, 'https://c.example').price, '25.00');
  assert.equal(normalizePrice('1.299,00'), '1299.00');
  assert.equal(normalizePrice('1,299.00'), '1299.00');
  assert.equal(productFromHtml('<html><title>Nothing</title></html>', 'https://x.example'), null);
});

test('cache semantics: a live read wins except edited fields; a failed read never refreshes', () => {
  const cached = { title: 'My Mug', url: 'https://s.example/mug', price: '10.00', currency: 'USD', edited: ['title'], fetchedAt: NOW - 7200_000 };
  const { product, changed } = mergeLive(cached, { title: 'Mug', url: 'https://s.example/mug', price: '12.00', currency: 'USD' }, NOW);
  assert.equal(product.title, 'My Mug');
  assert.equal(product.price, '12.00');
  assert.deepEqual(changed, ['price']);
  assert.equal(priceIsCurrent(product, NOW), true);
  const failed = markFetchFailed(product, 'HTTP 503', NOW + 1000);
  assert.equal(priceIsCurrent(failed, NOW + 1000), false);
  const { products } = upsertProducts([], [{ title: 'Blue Ceramic Mug', url: 'https://s.example/mug2' }, { title: 'Red Ceramic Mug', url: 'https://s.example/mug3' }], NOW);
  assert.equal(findProduct(products, 'blue mug').title, 'Blue Ceramic Mug');
  assert.equal(findProduct(products, 'ceramic mug'), null);
});
