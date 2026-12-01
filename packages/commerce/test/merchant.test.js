import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  merchantClient, merchantErr, merchantWriteUnclear, upsertMerchantProduct, updateMerchantProduct, deleteMerchantProduct, merchantProductSeg, merchantProductInputBody,
  listMerchantAccounts, mcPromotionBody, mcPrice, mcInventoryMerge, mcProductSegment, setMerchantInventory, mcProgramRows, mcServingVerdict, mcShippingPlan, mcAbsentOrFailed, merchantAccountStatus,
  manageMerchantSettings, mcsLookback,
} from '../src/merchant/index.js';
import { mockFetch } from './helpers.js';

const ACCT = '1234567';
const DS = `accounts/${ACCT}/dataSources/99`;
const apiDs = { name: DS, dataSourceId: '99', displayName: 'API feed', input: 'API', primaryProductDataSource: { feedLabel: 'US', contentLanguage: 'en' } };
const m = (respond) => { const f = mockFetch(respond); return { ...f, m: merchantClient({ accessToken: 'ya29.token', fetch: f.fetch }) }; };

test('client: bearer token, base URL, query params; errors mapped to the fix that applies', async () => {
  const { m: c, calls } = m(() => ({ json: { accounts: [{ name: `accounts/${ACCT}`, accountName: 'Demo' }] } }));
  assert.deepEqual((await listMerchantAccounts(c)).map((a) => a.accountId), [ACCT]);
  assert.equal(calls[0].url, 'https://merchantapi.googleapis.com/accounts/v1/accounts?pageSize=50');
  assert.equal(calls[0].headers.authorization, 'Bearer ya29.token');
  assert.match(merchantErr({ status: 403, message: 'Promotion program not enabled for: 1.' }).message, /PROGRAM the merchant has not switched on/);
  const wrongAcct = merchantErr({ status: 401, message: 'The caller does not have access to the accounts: [1]', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', metadata: { ACCOUNT_IDS: '[1]' } }] });
  assert.equal(wrongAcct.status, 404);
  assert.equal(merchantErr({ status: 400, message: 'Market Insights is not enabled for account 1.' }).status, 400);
});

test('write that nobody can confirm: a 5xx or a timeout may have landed; a 4xx is a clear no', () => {
  assert.equal(merchantWriteUnclear({ status: 400 }, 'sku1'), null);
  assert.equal(merchantWriteUnclear({ status: 0, code: 'ECONNREFUSED' }, 'sku1'), null);
  assert.match(merchantWriteUnclear({ status: 503, vendorMessage: 'backend' }, 'sku1').message, /may have gone through/);
  assert.match(merchantWriteUnclear({ status: 0, code: 'ETIMEDOUT' }, 'sku1').message, /did not answer in time/);
});

test('product insert: resolves the API data source, then POSTs productInputs:insert with the ProductInput shape', async () => {
  const { m: c, calls } = m((r) => {
    if (r.path.endsWith('/dataSources') && r.method === 'GET') return { json: { dataSources: [apiDs, { name: `accounts/${ACCT}/dataSources/5`, input: 'FILE', primaryProductDataSource: {} }] } };
    if (r.path === `/datasources/v1/${DS}`) return { json: apiDs };
    if (r.path.endsWith('productInputs:insert')) return { json: { name: `accounts/${ACCT}/productInputs/en~US~sku/1`, offerId: 'sku/1', contentLanguage: 'en', feedLabel: 'US', productAttributes: r.json.productAttributes } };
    if (r.path.includes('/products/')) return { status: 404, json: { error: { code: 404, message: 'not found' } } };
    throw new Error(`unexpected ${r.method} ${r.path}`);
  });
  const out = await upsertMerchantProduct(c, { merchantCenterId: ACCT, offerId: 'sku/1', title: 'Mug', description: 'A mug', link: 'https://shop.example/mug', imageLink: 'https://shop.example/mug.jpg', availability: 'in_stock', price: { value: 12.99, currencyCode: 'usd' } });
  const ins = calls.find((x) => x.path.endsWith('productInputs:insert'));
  assert.equal(ins.method, 'POST');
  assert.equal(ins.query.dataSource, DS);
  assert.deepEqual(ins.json, { offerId: 'sku/1', contentLanguage: 'en', feedLabel: 'US', productAttributes: { title: 'Mug', description: 'A mug', link: 'https://shop.example/mug', imageLink: 'https://shop.example/mug.jpg', availability: 'in_stock', price: { amountMicros: '12990000', currencyCode: 'USD' } } });
  assert.match(out.note, /not readable yet/);
  const seg = merchantProductSeg('en', 'US', 'sku/1');
  assert.ok(calls.some((x) => x.path === `/products/v1/accounts/${ACCT}/products/${seg}`));
  assert.doesNotMatch(seg, /[/+=]/);
  assert.deepEqual(merchantProductInputBody({ offerId: 'a', contentLanguage: 'en', feedLabel: 'US', customAttributes: [{ name: 'x', value: 1 }] }).customAttributes, [{ name: 'x', value: '1' }]);
});

test('product update: PATCH with an updateMask of exactly the fields sent', async () => {
  const { m: c, calls } = m((r) => {
    if (r.path.endsWith('/dataSources')) return { json: { dataSources: [apiDs] } };
    if (r.path === `/datasources/v1/${DS}`) return { json: apiDs };
    if (r.method === 'PATCH') return { json: { offerId: 'sku1', productAttributes: { availability: 'out_of_stock' } } };
    throw new Error('unexpected');
  });
  const out = await updateMerchantProduct(c, { merchantCenterId: ACCT, offerId: 'sku1', availability: 'out_of_stock', price: { amountMicros: 5000000, currencyCode: 'USD' } });
  const p = calls.find((x) => x.method === 'PATCH');
  assert.equal(p.query.updateMask, 'attributes.availability,attributes.price');
  assert.deepEqual(out.confirmedByGoogle, ['availability']);
  await assert.rejects(updateMerchantProduct(c, { merchantCenterId: ACCT, offerId: 'sku1' }), /at least one attribute/);
});

test('product delete: without confirm:true nothing is deleted and the product read back is described', async () => {
  const { m: c, calls } = m((r) => {
    if (r.path.endsWith('/dataSources')) return { json: { dataSources: [apiDs] } };
    if (r.path === `/datasources/v1/${DS}`) return { json: apiDs };
    if (r.method === 'GET' && r.path.includes('/products/')) return { json: { productAttributes: { title: 'Mug', price: { amountMicros: '12990000', currencyCode: 'USD' } } } };
    if (r.method === 'DELETE') return { json: {} };
    throw new Error('unexpected');
  });
  const preview = await deleteMerchantProduct(c, { merchantCenterId: ACCT, offerId: 'sku1' });
  assert.equal(preview.deleted, false);
  assert.equal(preview.needsConfirm, true);
  assert.match(preview.note, /"Mug" at 12\.99 USD/);
  assert.equal(calls.filter((x) => x.method === 'DELETE').length, 0);
  const done = await deleteMerchantProduct(c, { merchantCenterId: ACCT, offerId: 'sku1', confirm: true });
  assert.equal(done.deleted, true);
  const del = calls.find((x) => x.method === 'DELETE');
  assert.equal(del.query.dataSource, DS);
});

test('data source resolution refuses to pick between two writable feeds', async () => {
  const two = [apiDs, { ...apiDs, name: `accounts/${ACCT}/dataSources/100`, displayName: 'Second' }];
  const { m: c } = m((r) => (r.path.endsWith('/dataSources') ? { json: { dataSources: two } } : { json: two.find((d) => r.path.endsWith(d.name)) }));
  await assert.rejects(updateMerchantProduct(c, { merchantCenterId: ACCT, offerId: 's', title: 'x' }), /2 writable product data sources/);
});

test('promotions, prices and the inventory merge', () => {
  assert.throws(() => mcPromotionBody({ promotionId: 'p', targetCountry: 'US', contentLanguage: 'en', redemptionChannel: 'ONLINE', longTitle: '20% off', couponValueType: 'PERCENT_OFF', offerType: 'NO_CODE', promotionDestinations: ['SHOPPING_ADS'], productApplicability: 'ALL_PRODUCTS', eventApplicability: 'X', startDate: '2026-12-01', endDate: '2026-12-02', percentOff: 20 }), /mutually exclusive/);
  const b = mcPromotionBody({ promotionId: 'bf', targetCountry: 'us', contentLanguage: 'EN', redemptionChannel: 'online', longTitle: '20% off coats', couponValueType: 'percent_off', offerType: 'no_code', promotionDestinations: 'shopping_ads', productApplicability: 'all_products', startDate: '2026-12-01', endDate: '2026-12-01', percentOff: 20 });
  assert.deepEqual(b.attributes.promotionEffectiveTimePeriod, { startTime: '2026-12-01T00:00:00Z', endTime: '2026-12-01T23:59:59Z' });
  assert.equal(b.targetCountry, 'US');
  assert.deepEqual(mcPrice('12.99 USD'), { amountMicros: '12990000', currencyCode: 'USD' });
  assert.throws(() => mcPrice('12.99'), /no currency/);
  assert.deepEqual(mcInventoryMerge({ price: 1, quantity: '3' }, { quantity: '5', salePrice: null }), { merged: { price: 1, quantity: '5' }, preserved: ['price'], cleared: ['salePrice'] });
  assert.equal(mcProductSegment({ offerId: 'a~b', contentLanguage: 'en', feedLabel: 'US' }).encoded, true);
  assert.throws(() => mcsLookback(14), /7, 30, 40/);
});

test('local inventory: reads the stored entry and re-sends untouched fields (insert replaces)', async () => {
  const { m: c, calls } = m((r) => {
    if (r.method === 'GET') return { json: { localInventories: [{ storeCode: 'S1', localInventoryAttributes: { price: { amountMicros: '9000000', currencyCode: 'USD' }, availability: 'in stock' } }] } };
    return { json: { name: 'x', localInventoryAttributes: r.json.localInventoryAttributes } };
  });
  const out = await setMerchantInventory(c, { merchantCenterId: ACCT, offerId: 'sku1', contentLanguage: 'en', feedLabel: 'US', kind: 'local', storeCode: 'S1', quantity: 4 });
  const ins = calls.find((x) => x.method === 'POST');
  assert.match(ins.path, /localInventories:insert$/);
  assert.deepEqual(ins.json, { storeCode: 'S1', localInventoryAttributes: { price: { amountMicros: '9000000', currencyCode: 'USD' }, availability: 'in stock', quantity: '4' } });
  assert.deepEqual(out.preserved.sort(), ['availability', 'price']);
});

test('account status: ENABLED with no active region is NOT serving; absent vs failed', async () => {
  const rows = mcProgramRows([{ name: 'accounts/1/programs/shopping-ads', state: 'ENABLED', activeRegionCodes: [], unmetRequirements: [{ title: 'BUSINESS_INFORMATION', affectedRegionCodes: ['US'] }] }]);
  assert.equal(rows[0].serving, false);
  assert.match(mcServingVerdict(rows), /NOT SERVING ANYWHERE/);
  assert.equal(mcAbsentOrFailed(404, true), 'absent');
  assert.equal(mcAbsentOrFailed(404, false), 'failed');
  const { m: c } = m((r) => {
    if (r.path.endsWith('/programs')) return { json: { programs: [{ name: 'accounts/1/programs/free-listings', state: 'ENABLED', activeRegionCodes: ['US'] }] } };
    if (r.path.endsWith('/shippingSettings')) return { status: 404, json: { error: { message: 'ShippingSetting not found' } } };
    if (r.path.endsWith('/homepage')) return { json: { uri: 'https://shop.example', claimed: true } };
    return { json: {} };
  });
  const st = await merchantAccountStatus(c, { merchantCenterId: ACCT });
  assert.equal(st.serving, true);
  assert.equal(st.shipping.configured, false);
  assert.equal(st.partial, false);
});

test('shipping settings: an overwrite needs confirm; a first write is two inserts', async () => {
  const plan = mcShippingPlan({ etag: 'e1', services: [{ serviceName: 'Std', active: true }] }, { action: 'upsert', services: [{ name: 'Std', countries: ['US'], currency: 'USD', rate: 5, handlingDays: [0, 1], transitDays: [2, 5] }] });
  assert.equal(plan.needsConfirm, true);
  assert.deepEqual(plan.updated, ['Std']);
  let stored = null, inserts = 0;
  const { m: c } = m((r) => {
    if (r.method === 'GET' && r.path.endsWith('/shippingSettings')) return stored ? { json: stored } : { status: 404, json: { error: { message: 'not found' } } };
    if (r.path.endsWith('shippingSettings:insert')) { inserts++; if (inserts === 1) return { json: { etag: 'OAI=' } }; stored = { ...r.json, etag: 'E2' }; return { json: stored }; }
    throw new Error('unexpected');
  });
  const out = await manageMerchantSettings(c, { merchantCenterId: ACCT, section: 'shipping', action: 'upsert', services: [{ name: 'Std', countries: ['US'], currency: 'USD', rate: 0, handlingDays: [0, 1], transitDays: [2, 5] }] }, { sleep: async () => {} });
  assert.equal(inserts, 2);
  assert.equal(out.firstWriteTwoStep, true);
  assert.equal(out.verified, true);
});

test('homepage and program writes run the write gate and reach Google', async () => {
  const { makeMerchantSettings } = await import('../src/merchant/settings.js');
  let homepage = { uri: 'https://shop.example', claimed: false };
  let program = { name: `accounts/${ACCT}/programs/free-listings`, state: 'NOT_ENROLLED', activeRegionCodes: [] };
  const calls = [];
  const merchantCall = async (_req, path, opts = {}) => {
    calls.push(`${opts.method || 'get'} ${path}`);
    if (path.endsWith('/homepage:claim')) { homepage = { ...homepage, claimed: true }; return homepage; }
    if (path.endsWith('/homepage')) return homepage;
    if (path.endsWith('/programs/free-listings:enable')) { program = { ...program, state: 'ENABLED', activeRegionCodes: ['US'] }; return {}; }
    if (path.endsWith('/programs/free-listings')) return program;
    throw new Error(`unexpected ${path}`);
  };
  const gated = [];
  const run = makeMerchantSettings({ merchantCall, sleep: async () => {}, beforeWrite: (op, meta) => { gated.push([op, meta.merchantCenterId]); } });

  const claimed = await run(null, { merchantCenterId: ACCT, section: 'homepage', action: 'claim' });
  assert.equal(claimed.verified, true);
  assert.equal(claimed.homepage.claimed, true);

  const enabled = await run(null, { merchantCenterId: ACCT, section: 'programs', action: 'enable', program: 'free-listings' });
  assert.equal(enabled.verified, true);
  assert.equal(enabled.program.state, 'ENABLED');

  assert.deepEqual(gated, [['merchant.settings.homepage.claim', ACCT], ['merchant.settings.programs.enable', ACCT]]);
  assert.ok(calls.includes(`post /accounts/v1/accounts/${ACCT}/homepage:claim`));
  assert.ok(calls.includes(`post /accounts/v1/accounts/${ACCT}/programs/free-listings:enable`));

  const asked = await run(null, { merchantCenterId: ACCT, section: 'homepage', action: 'unclaim' });
  assert.equal(asked.needsConfirm, true);
  assert.equal(gated.length, 2);
});
