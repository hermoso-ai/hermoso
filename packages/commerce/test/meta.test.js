import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  metaGraph, catalogBindVerdict, listMetaCatalogs, catalogCreateVerdict, createMetaCatalog, deleteMetaCatalog, updateMetaCatalog,
  metaCatalogContents, batchRequests, batchItemData, pushSync, syncRemovals, runCatalogSync, shopifyCatalogItems,
} from '../src/meta/index.js';
import { memoryStore } from '../src/internal.js';
import { mockFetch } from './helpers.js';

const graphOf = (respond) => { const f = mockFetch(respond); return { ...f, graph: metaGraph({ accessToken: 'EAAtoken', fetch: f.fetch }) }; };

test('graph: GET sends params as the query, POST form-encodes them; errors keep Meta code and the user sentence', async () => {
  const { graph, calls } = graphOf((r) => (r.method === 'GET' ? { json: { id: '1' } } : r.path === '/v25.0/bad' ? { status: 400, json: { error: { code: 100, error_subcode: 33, message: 'Unsupported get request', error_user_msg: 'The object does not exist.' } } } : { json: { success: true } }));
  await graph('GET', '/123', { fields: 'id,name' });
  assert.equal(calls[0].url, 'https://graph.facebook.com/v25.0/123?fields=id%2Cname&access_token=EAAtoken');
  await graph('POST', '/123', { name: 'New' });
  assert.deepEqual(calls[1].form, { name: 'New', access_token: 'EAAtoken' });
  await assert.rejects(graph('POST', '/bad', {}), (e) => e.metaCode === 100 && e.metaSubcode === 33 && /The object does not exist/.test(e.message));
});

test('binding: catalog on the campaign, set on the ad set; swaps and two promoted objects are refused by name', () => {
  assert.deepEqual(catalogBindVerdict('campaign', { productCatalogId: '111' }), { ok: true, promoted: { product_catalog_id: '111' } });
  assert.deepEqual(catalogBindVerdict('adset', { productSetId: '222' }), { ok: true, promoted: { product_set_id: '222', custom_event_type: 'PURCHASE' } });
  assert.match(catalogBindVerdict('campaign', { productSetId: '222' }).error, /binds to the AD SET/);
  assert.match(catalogBindVerdict('adset', { productCatalogId: '111' }).error, /binds to the CAMPAIGN/);
  assert.match(catalogBindVerdict('adset', { productSetId: '222', pixelId: '9' }).error, /exactly ONE promoted_object/);
  assert.match(catalogBindVerdict('campaign', { productCatalogId: 'My Catalog' }).error, /NAME is not an id/);
});

test('list: every portfolio’s catalogs plus the portfolio roster; zero catalogs is not "no catalog"', async () => {
  const { graph } = graphOf((r) => (r.path === '/v25.0/me/businesses' ? { json: { data: [{ id: '10', name: 'Acme' }] } } : { json: { data: [{ id: '500', name: 'Main', product_count: 0 }] } }));
  const out = await listMetaCatalogs(graph);
  assert.deepEqual(out.portfolios, [{ id: '10', name: 'Acme' }]);
  assert.equal(out.catalogs[0].businessId, '10');
  assert.match(out.warning, /ZERO products/);
  const empty = graphOf((r) => (r.path === '/v25.0/me/businesses' ? { json: { data: [] } } : { json: { data: [] } }));
  assert.match((await listMetaCatalogs(empty.graph)).note, /administers NO business portfolio/);
});

test('create: a repeated name is refused with the existing id; the summary is the read-back', async () => {
  assert.match(catalogCreateVerdict({ businessId: '10', name: 'Main' }, { existing: [{ id: '500', name: 'main' }] }).error, /id 500/);
  assert.match(catalogCreateVerdict({ businessId: '10', name: 'X', vertical: 'hotelz' }).error, /not a Meta catalog vertical/);
  const { graph, calls } = graphOf((r) => {
    if (r.path === '/v25.0/10/owned_product_catalogs' && r.method === 'GET') return { json: { data: [] } };
    if (r.path === '/v25.0/10/owned_product_catalogs') return { json: { id: '777' } };
    if (r.path === '/v25.0/777') return { json: { id: '777', name: 'Spring', vertical: 'commerce', product_count: 0, business: { id: '10', name: 'Acme' } } };
    throw new Error(r.path);
  });
  const out = await createMetaCatalog(graph, { businessId: '10', name: 'Spring' });
  assert.deepEqual(calls.find((x) => x.method === 'POST').form, { name: 'Spring', vertical: 'commerce', access_token: 'EAAtoken' });
  assert.match(out.summary, /Created and read back from Meta: product catalog “Spring” \(id 777\)/);
});

test('update: an empty update is refused; a value Meta did not store is reported NOT CONFIRMED', async () => {
  await assert.rejects(updateMetaCatalog(async () => ({}), { catalogId: '777' }), /Nothing to update/);
  const { graph } = graphOf((r) => (r.method === 'POST' ? { json: { success: true } } : { json: { id: '777', name: 'Old name' } }));
  const out = await updateMetaCatalog(graph, { catalogId: '777', name: 'New name' });
  assert.match(out.summary, /NOT CONFIRMED/);
});

test('delete gate: refused without confirm; a populated catalog needs its name and product count echoed', async () => {
  let deleted = false;
  const { graph, calls } = graphOf((r) => {
    if (r.method === 'DELETE') { deleted = true; return { json: { success: true } }; }
    if (r.path === '/v25.0/777/product_sets') return { json: { data: [{ id: '1', name: 'All', product_count: 3 }] } };
    if (r.path === '/v25.0/777') return deleted ? { status: 400, json: { error: { code: 100, error_subcode: 33, message: 'gone' } } } : { json: { id: '777', name: 'Spring', product_count: 3, business: { id: '10', name: 'Acme' } } };
    throw new Error(r.path);
  });
  await assert.rejects(deleteMetaCatalog(graph, { catalogId: '777' }), (e) => e.needsConfirm && /confirm:true plus confirmName="Spring" and confirmChildren=4/.test(e.message));
  await assert.rejects(deleteMetaCatalog(graph, { catalogId: '777', confirm: true, confirmName: 'Wrong', confirmChildren: 4 }), /exact name/);
  await assert.rejects(deleteMetaCatalog(graph, { catalogId: '777', confirm: true, confirmName: 'spring', confirmChildren: 3 }), /confirmChildren=4/);
  assert.equal(calls.filter((x) => x.method === 'DELETE').length, 0);
  const out = await deleteMetaCatalog(graph, { catalogId: '777', confirm: true, confirmName: 'Spring', confirmChildren: 4 });
  assert.equal(out.deleted, true);
  assert.equal(calls.find((x) => x.method === 'DELETE').query.allow_delete_catalog_with_live_product_set, undefined);
});

test('items_batch: request shape, validation before anything is sent, and the delete confirm gate', async () => {
  const row = batchItemData({ retailerId: 'SKU1', name: 'Mug', url: 'https://shop.example/mug', imageUrl: 'https://shop.example/mug.jpg', price: 12.5, currency: 'usd' });
  assert.deepEqual(row, { id: 'SKU1', title: 'Mug', link: 'https://shop.example/mug', image_link: 'https://shop.example/mug.jpg', price: '12.50 USD', availability: 'in stock', condition: 'new', description: 'Mug' });
  assert.equal(batchItemData({ retailerId: 'J', name: 'x', url: 'https://a.b/c', imageUrl: 'https://a.b/i', price: 1200, currency: 'JPY' }).price, '1200 JPY');
  assert.throws(() => batchRequests([{ method: 'CREATE', product: { retailerId: 'A', name: 'x' } }]), /needs url, imageUrl, price/);
  assert.throws(() => batchRequests([{ method: 'DELETE', product: { retailerId: 'A' } }, { method: 'DELETE', product: { retailerId: 'A' } }]), /appears twice/);

  const { graph, calls } = graphOf((r) => {
    if (r.path === '/v25.0/777/items_batch') return { json: { handles: ['H1'] } };
    if (r.path === '/v25.0/777/check_batch_request_status') return { json: { data: [{ handle: 'H1', status: 'finished', errors_total_count: 0 }] } };
    throw new Error(r.path);
  });
  const c = { catalogId: '777', graph, sleep: async () => {} };
  const requests = [{ method: 'UPDATE', product: { retailerId: 'SKU1', price: 9, currency: 'USD' } }, { method: 'DELETE', product: { retailerId: 'OLD' } }];
  const gated = await metaCatalogContents(c, { action: 'batch', requests });
  assert.equal(gated.needsConfirm, true);
  assert.equal(calls.length, 0);
  const out = await metaCatalogContents(c, { action: 'batch', requests, confirm: true });
  assert.equal(out.sent, true);
  const post = calls.find((x) => x.path === '/v25.0/777/items_batch');
  assert.equal(post.method, 'POST');
  assert.equal(post.form.item_type, 'PRODUCT_ITEM');
  assert.equal(post.form.allow_upsert, 'true');
  assert.deepEqual(JSON.parse(post.form.requests), [{ method: 'UPDATE', data: { id: 'SKU1', price: '9.00 USD' } }, { method: 'DELETE', data: { id: 'OLD' } }]);
});

test('sync: removals only ever touch our own previous ids; a whole store run pushes UPDATE rows and remembers them', async () => {
  assert.deepEqual(syncRemovals(['sync_shopify_s_1', 'sync_shopify_s_2', 'theirs_9'], [{ id: 'sync_shopify_s_1' }], 'sync_shopify_s_'), ['sync_shopify_s_2']);
  const shop = { shop: 'demo-store.myshopify.com', request: async () => ({ shop: { name: 'Demo', currencyCode: 'USD', myshopifyDomain: 'demo-store.myshopify.com' }, products: { nodes: [
    { id: 'gid://shopify/Product/1', title: 'Mug', description: '<p>Big mug</p>', vendor: 'Demo', onlineStoreUrl: 'https://demo.example/products/mug', featuredMedia: { image: { url: 'https://cdn.example/mug.jpg' } }, media: { nodes: [] },
      variants: { nodes: [{ id: 'gid://shopify/ProductVariant/11', price: '10.00', compareAtPrice: '15.00', availableForSale: true, barcode: '012345678905', selectedOptions: [{ name: 'Color', value: 'Blue' }] }], pageInfo: { hasNextPage: false } } },
    { id: 'gid://shopify/Product/2', title: 'Hidden', onlineStoreUrl: null, variants: { nodes: [], pageInfo: { hasNextPage: false } } },
  ], pageInfo: { hasNextPage: false } } }) };
  const items = await shopifyCatalogItems(shop, {});
  assert.equal(items.skipped, 1);
  assert.deepEqual(items.items[0], { id: 'sync_shopify_demo-store_11', item_group_id: 'sync_shopify_demo-store_p1', title: 'Mug', description: 'Big mug', availability: 'in stock', condition: 'new', price: '15.00 USD', sale_price: '10.00 USD', link: 'https://demo.example/products/mug?variant=11', image_link: 'https://cdn.example/mug.jpg', brand: 'Demo', gtin: '012345678905', color: 'Blue' });

  const sends = [];
  const { graph } = graphOf((r) => {
    if (r.path.endsWith('/items_batch')) { sends.push(JSON.parse(r.form.requests)); return { json: { handles: [`H${sends.length}`] } }; }
    return { json: { data: [{ status: 'finished', errors_total_count: 0 }] } };
  });
  const state = memoryStore();
  const first = await runCatalogSync({ graph, catalogId: '777', shopify: shop, state, sleep: async () => {} });
  assert.equal(first.itemsSent, 1);
  assert.equal(sends[0][0].method, 'UPDATE');
  const r = await pushSync({ items: [], removals: ['x'], send: async () => ({ handle: null }), status: async () => null, sleep: async () => {} }).catch((e) => e);
  assert.match(r.message, /no batch handle/);
});
