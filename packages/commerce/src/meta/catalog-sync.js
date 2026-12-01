import { fail, writeGate, memoryStore, sleepMs } from '../internal.js';
const str = (v, max = 5000) => (v == null ? '' : String(v).trim().slice(0, max));

export const SYNC_KEY = 'meta-catalog-sync';
export const SYNC_ACTIONS = Object.freeze(['list', 'get', 'create', 'run', 'stop']);
export const SYNC_INTERVAL_HOURS = Object.freeze([1, 6, 12, 24]);
export const SYNC_DEFAULT_INTERVAL_HOURS = 24;
/** A store with more variants fails the run by name rather than syncing the first N. */
export const SYNC_MAX_ITEMS = 10_000;

export const SYNC_BATCH_SIZE = 2_500;

export const SYNC_STALE_RUN_MS = 45 * 60_000;

export const SYNC_STORES = Object.freeze(['shopify', 'woocommerce']);
export const META_ZERO_DECIMAL = Object.freeze(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);

const slug = (s) => String(s || '').toLowerCase().replace(/\.myshopify\.com$/, '').replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'store';
const num = (gid) => String(gid || '').split('/').pop();
/** Retailer-id namespace for a store, so a run never touches items it did not create. */
export const syncPrefix = (store, key, ns = 'sync') => `${ns}_${store === 'woocommerce' ? 'woo' : 'shopify'}_${slug(key)}_`;
const stripHtml = (h) => String(h || '').replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
export const priceText = (amount, currency) => { const n = Number(amount); const cur = String(currency || '').toUpperCase(); return Number.isFinite(n) && n >= 0 && /^[A-Z]{3}$/.test(cur) ? `${n.toFixed(META_ZERO_DECIMAL.includes(cur) ? 0 : 2)} ${cur}` : null; };
const gtinOf = (v) => { const d = String(v || '').replace(/\s/g, ''); return /^\d{8}$|^\d{12,14}$/.test(d) ? d : null; };

function variantAttrs(opts = []) {
  const out = {}; const rest = [];
  for (const o of opts) {
    const n = str(o?.name, 60), v = str(o?.value ?? o?.option, 100);
    if (!n || !v || /^title$/i.test(n) && /^default title$/i.test(v)) continue;
    if (/^sizes?$/i.test(n) && !out.size) out.size = v;
    else if (/^colou?rs?$/i.test(n) && !out.color) out.color = v;
    else if (/^materials?$/i.test(n) && !out.material) out.material = v;
    else if (/^patterns?$/i.test(n) && !out.pattern) out.pattern = v;
    else rest.push(`${n.replace(/[:,]/g, ' ')}:${v.replace(/[:,]/g, ' ')}`);
  }
  if (rest.length) out.additional_variant_attribute = rest.slice(0, 3).join(',');
  return out;
}

export const SHOPIFY_SYNC_Q = `query CatalogSync($n: Int!, $after: String) {
  shop { name currencyCode myshopifyDomain }
  products(first: $n, after: $after, query: "status:active", sortKey: ID) {
    nodes { id title description vendor productType handle onlineStoreUrl
      featuredMedia { ... on MediaImage { image { url } } }
      media(first: 10) { nodes { ... on MediaImage { image { url } } } }
      variants(first: 100) { nodes { id title sku barcode price compareAtPrice availableForSale selectedOptions { name value } media(first: 1) { nodes { ... on MediaImage { image { url } } } } } pageInfo { hasNextPage } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export async function shopifyCatalogItems(c, { shopKey, maxItems = SYNC_MAX_ITEMS, pageSize = 50, ns = 'sync' } = {}) {
  let after = null, pages = 0, shop = null; const items = []; let skipped = 0; const skippedWhy = { unpublished: 0, noImage: 0 };
  do {
    const d = await c.request(SHOPIFY_SYNC_Q, { n: pageSize, after });
    if (!d?.products) throw Object.assign(new Error('Shopify answered without the products list, so the store could not be read whole. Nothing was sent or removed.'), { status: 502 });
    shop = shop || d.shop || {};
    const cur = shop.currencyCode || 'USD';
    const prefix = syncPrefix('shopify', shopKey || shop.myshopifyDomain || c.shop, ns);
    for (const p of d.products.nodes || []) {
      if ((p.variants?.pageInfo?.hasNextPage)) fail(`Product “${p.title}” has more than 100 variants, which this sync does not read. Nothing was sent or removed.`, 422);
      if (!p.onlineStoreUrl) { skipped++; skippedWhy.unpublished++; continue; }
      const pImgs = [p.featuredMedia?.image?.url, ...(p.media?.nodes || []).map((m) => m?.image?.url)].filter(Boolean);
      if (!pImgs.length) { skipped++; skippedWhy.noImage++; continue; }
      const group = `${prefix}p${num(p.id)}`;
      for (const v of p.variants?.nodes || []) {
        const img = v.media?.nodes?.[0]?.image?.url || pImgs[0];
        const price = Number(v.price), compare = Number(v.compareAtPrice);
        const onSale = Number.isFinite(compare) && compare > price;
        const data = { id: `${prefix}${num(v.id)}`, item_group_id: group, title: str(p.title, 200), description: str(stripHtml(p.description) || p.title, 9999),
          availability: v.availableForSale ? 'in stock' : 'out of stock', condition: 'new',
          price: priceText(onSale ? compare : price, cur), ...(onSale ? { sale_price: priceText(price, cur) } : {}),
          link: `${p.onlineStoreUrl}${String(p.onlineStoreUrl).includes('?') ? '&' : '?'}variant=${num(v.id)}`, image_link: img,
          ...(pImgs.filter((u) => u !== img).length ? { additional_image_link: pImgs.filter((u) => u !== img).slice(0, 9) } : {}),
          brand: str(p.vendor || shop.name || '', 100) || undefined, ...(p.productType ? { product_type: str(p.productType, 750) } : {}),
          ...(gtinOf(v.barcode) ? { gtin: gtinOf(v.barcode) } : {}), ...(v.sku ? { mpn: str(v.sku, 100) } : {}), ...variantAttrs(v.selectedOptions) };
        if (!data.price) { skipped++; continue; }
        Object.keys(data).forEach((k) => data[k] === undefined && delete data[k]);
        items.push(data);
        if (items.length > maxItems) fail(`This store has more than ${maxItems.toLocaleString('en-US')} variants to sync, more than one sync carries. Nothing was sent or removed: nothing is synced partly.`, 422);
      }
    }
    after = d.products.pageInfo?.hasNextPage ? d.products.pageInfo.endCursor : null;
    if (++pages > 1000) fail('The store kept returning pages. Nothing was sent or removed.', 502);
  } while (after);
  return { items, skipped, skippedWhy, currency: shop?.currencyCode || null, storeName: shop?.name || c.shop || '', prefix: syncPrefix('shopify', shopKey || shop?.myshopifyDomain || c.shop, ns) };
}

export async function wooCatalogItems(c, wooCall, { maxItems = SYNC_MAX_ITEMS, ns = 'sync' } = {}) {
  const host = (() => { try { return new URL(c.base).host; } catch { return c.base; } })();
  const prefix = syncPrefix('woocommerce', host, ns);
  const { data: curData } = await wooCall(c, 'GET', '/data/currencies/current', { what: 'the store currency' });
  const cur = String(curData?.code || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) fail('The WooCommerce store did not say which currency it sells in, so no price could be sent. Nothing was sent or removed.', 502);
  const items = []; let skipped = 0; const skippedWhy = { unpublished: 0, noImage: 0 };
  const push = (data) => { items.push(data); if (items.length > maxItems) fail(`This store has more than ${maxItems.toLocaleString('en-US')} products and variations to sync, more than one sync carries. Nothing was sent or removed: nothing is synced partly.`, 422); };
  let page = 1, total = 1;
  do {
    const { data, headers } = await wooCall(c, 'GET', '/products', { query: { status: 'publish', per_page: 100, page }, what: 'the products' });
    if (!Array.isArray(data)) fail('WooCommerce answered without a products list, so the store could not be read whole. Nothing was sent or removed.', 502);
    total = Number(headers?.['x-wp-totalpages'] ?? headers?.get?.('x-wp-totalpages') ?? 1) || 1;
    for (const p of data) {
      if (p.catalog_visibility === 'hidden') { skipped++; skippedWhy.unpublished++; continue; }
      const imgs = (p.images || []).map((i) => i?.src).filter(Boolean);
      if (!imgs.length) { skipped++; skippedWhy.noImage++; continue; }
      const desc = str(stripHtml(p.description || p.short_description) || p.name, 9999);
      const base = { title: str(p.name, 200), description: desc, condition: 'new', brand: str(c.storeName || host, 100) };
      const mk = (v, id, isVar) => {
        const reg = Number(v.regular_price || v.price), sale = Number(v.sale_price);
        const onSale = v.sale_price !== '' && v.sale_price != null && Number.isFinite(sale) && sale < reg;
        const img = (isVar && v.image?.src) || imgs[0];
        const d = { id: `${prefix}${id}`, ...(p.type === 'variable' ? { item_group_id: `${prefix}p${p.id}` } : {}), ...base,
          availability: v.stock_status === 'outofstock' ? 'out of stock' : v.stock_status === 'onbackorder' ? 'available for order' : 'in stock',
          price: priceText(reg, cur), ...(onSale ? { sale_price: priceText(sale, cur) } : {}),
          link: v.permalink || p.permalink, image_link: img, ...(imgs.filter((u) => u !== img).length ? { additional_image_link: imgs.filter((u) => u !== img).slice(0, 9) } : {}),
          ...(v.sku ? { mpn: str(v.sku, 100) } : {}), ...(isVar ? variantAttrs((v.attributes || []).map((a) => ({ name: a.name, value: a.option }))) : {}) };
        if (!d.price || !d.link) { skipped++; return; }
        push(d);
      };
      if (p.type === 'variable') {
        let vp = 1, vt = 1;
        do {
          const { data: vars, headers: vh } = await wooCall(c, 'GET', `/products/${p.id}/variations`, { query: { per_page: 100, page: vp }, what: `the variations of “${p.name}”` });
          if (!Array.isArray(vars)) fail(`WooCommerce answered without the variations of “${p.name}”. Nothing was sent or removed.`, 502);
          vt = Number(vh?.['x-wp-totalpages'] ?? vh?.get?.('x-wp-totalpages') ?? 1) || 1;
          for (const v of vars) if (v.status === undefined || v.status === 'publish') mk(v, v.id, true);
        } while (++vp <= vt);
      } else mk(p, p.id, false);
    }
  } while (++page <= total);
  return { items, skipped, skippedWhy, currency: cur, storeName: c.storeName || host, prefix };
}

export function syncRemovals(prevIds = [], items = [], prefix = '') {
  const now = new Set(items.map((i) => i.id));
  return [...new Set(prevIds)].filter((id) => typeof id === 'string' && id.startsWith(prefix) && !now.has(id));
}

export async function pushSync({ items, removals, send, status, sleep = sleepMs, waitMs = 60_000 }) {
  const reqs = [...items.map((data) => ({ method: 'UPDATE', data })), ...removals.map((id) => ({ method: 'DELETE', data: { id } }))];
  const handles = [];
  for (let i = 0; i < reqs.length; i += SYNC_BATCH_SIZE) {
    const chunk = reqs.slice(i, i + SYNC_BATCH_SIZE);
    const out = await send(chunk);
    if (!out?.handle) fail(`Meta returned no batch handle for rows ${i + 1}-${i + chunk.length}${out?.validation?.length ? ` (${out.validation.slice(0, 3).map((v) => `${v.retailerId}: ${v.errors.join('; ')}`).join(' · ')})` : ''}.`, 502);
    handles.push(out.handle);
  }
  const invalid = new Set(); const errors = []; let unfinished = 0;
  for (const h of handles) {
    let st = null;
    for (let waited = 0; waited <= waitMs; waited += 3000) {
      try { st = await status(h); } catch {   }
      if (st && /^finished$/i.test(String(st.status || ''))) break;
      await sleep(3000);
    }
    if (!st || !/^finished$/i.test(String(st.status || ''))) { unfinished++; continue; }
    for (const id of st.ids_of_invalid_requests || []) invalid.add(String(id));
    for (const e of st.errors || []) if (errors.length < 10) errors.push(`${e?.id || e?.retailer_id || 'a row'}: ${str(e?.message, 200)}`);
    if (!(st.ids_of_invalid_requests || []).length && st.errors_total_count) for (let k = 0; k < Number(st.errors_total_count); k++) invalid.add(`#${h}:${k}`);
  }
  const rejectedItems = items.filter((i) => invalid.has(i.id)).length + [...invalid].filter((x) => x.startsWith('#')).length;
  const deletedOk = removals.filter((id) => !invalid.has(id)).length;
  return { handles, unfinished, itemsSent: Math.max(0, items.length - rejectedItems), itemsRejected: rejectedItems, itemsDeleted: unfinished ? null : deletedOk, errors };
}

export function syncView(s = {}) {
  return { id: s.id, store: s.store, storeName: s.storeName || '', catalogId: s.catalogId, catalogName: s.catalogName || '', intervalHours: s.intervalHours,
    runStatus: s.runStatus || 'pending', lastRunStartedAt: s.lastRunStartedAt || null, lastRunFinishedAt: s.lastRunFinishedAt || null, nextRunAt: s.nextRunAt || null,
    lastError: s.lastError || null, itemsSent: s.itemsSent ?? 0, itemsSkipped: s.itemsSkipped ?? 0, itemsDeleted: s.itemsDeleted ?? 0, itemsRejected: s.itemsRejected ?? 0,
    createdAt: s.createdAt || null, createdBy: s.createdByName || null };
}
const at = (t) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
export const syncLine = (s) => `${s.storeName || s.store} → catalog “${s.catalogName || s.catalogId}” (${s.catalogId}) · every ${s.intervalHours}h · ${s.runStatus}${s.lastRunFinishedAt ? ` · last run ${at(s.lastRunFinishedAt)}: ${s.itemsSent} sent, ${s.itemsSkipped} skipped, ${s.itemsDeleted} removed${s.itemsRejected ? `, ${s.itemsRejected} rejected by Meta` : ''}` : ''}${s.lastError ? ` · ⚠ ${s.lastError}` : ''} · sync ${s.id}`;
export function syncIntervalOf(v) {
  if (v == null || v === '') return SYNC_DEFAULT_INTERVAL_HOURS;
  const n = Number(v);
  if (!SYNC_INTERVAL_HOURS.includes(n)) fail(`intervalHours must be one of ${SYNC_INTERVAL_HOURS.join(', ')} (it was “${str(v, 20)}”). Nothing was changed.`);
  return n;
}

export function syncStoreOf(want, connected = {}) {
  const w = str(want).toLowerCase().replace(/^woo$/, 'woocommerce');
  if (w && !SYNC_STORES.includes(w)) fail(`store must be shopify or woocommerce (it was “${str(want, 30)}”). Nothing was changed.`);
  const have = SYNC_STORES.filter((s) => connected[s]);
  if (w) { if (!connected[w]) fail(`No ${w === 'shopify' ? 'Shopify store' : 'WooCommerce store'} was passed to sync from. Nothing was changed.`); return w; }
  if (have.length === 1) return have[0];
  if (!have.length) fail('No store was passed to sync from: pass a Shopify client or a WooCommerce connection. Nothing was changed.');
  fail('Both a Shopify and a WooCommerce store were passed: pass store "shopify" or "woocommerce". Nothing was changed.');
}
export const syncIsRunning = (s, now = Date.now()) => s?.runStatus === 'running' && now - Number(s.lastRunStartedAt || 0) < SYNC_STALE_RUN_MS;
export function metaCatalogSyncText(d = {}) { return [d.note || 'Done.', ...(Array.isArray(d.lines) ? d.lines.slice(0, 40).map((l) => `• ${l}`) : [])].join('\n'); }

/**
 * Run one sync: read the whole store, diff removals against the last completed run, push through
 * items_batch, read Meta's status back, and remember what was sent.
 * @param {object} o
 * @param {Function} o.graph      metaGraph({ accessToken })
 * @param {string} o.catalogId
 * @param {object} [o.shopify]    a Shopify context (shopifyAdminClient)
 * @param {object} [o.woo]        a WooCommerce connection (wooConnection)
 * @param {string} [o.store]      'shopify' | 'woocommerce' when both are passed
 * @param {object} [o.state]      `{ get, set, update }` remembering the ids each sync sent (default: in memory)
 * @param {string} [o.ns]         retailer-id namespace prefix (default 'sync')
 */
export async function runCatalogSync({ graph, catalogId, shopify, woo, store, state = memoryStore(), ns = 'sync', maxItems = SYNC_MAX_ITEMS, waitMs = 60_000, sleep = sleepMs, beforeWrite, wooCall } = {}) {
  const cid = String(catalogId || '').replace(/[^0-9]/g, '');
  if (!cid) fail('Pass catalogId: the numeric catalog id. Nothing was changed.');
  if (typeof graph !== 'function') fail('Pass graph: metaGraph({ accessToken }). Nothing was changed.');
  const which = syncStoreOf(store, { shopify: !!shopify, woocommerce: !!woo });
  if (which === 'woocommerce' && typeof wooCall !== 'function') fail('Pass wooCall (from the woocommerce module) with a WooCommerce connection. Nothing was changed.');
  const read = which === 'shopify' ? await shopifyCatalogItems(shopify, { maxItems, ns }) : await wooCatalogItems(woo, wooCall, { maxItems, ns });
  const key = `${SYNC_KEY}:${cid}:${read.prefix}`;
  const prev = (await state.get(key)) || {};
  const removals = syncRemovals(prev.ids || [], read.items, read.prefix);
  await writeGate(beforeWrite, 'meta.catalog.sync', { catalogId: cid, store: which, items: read.items.length, removals: removals.length });
  const pushed = await pushSync({
    items: read.items, removals, sleep, waitMs,
    send: async (requests) => { const o = await graph('POST', `/${cid}/items_batch`, { item_type: 'PRODUCT_ITEM', allow_upsert: 'true', requests: JSON.stringify(requests) }); return { handle: (o?.handles || [])[0] || null, validation: (o?.validation_status || []).map((v) => ({ retailerId: v?.retailer_id, errors: (v?.errors || []).map((x) => x?.message) })).filter((v) => v.errors.length) }; },
    status: async (handle) => ((await graph('GET', `/${cid}/check_batch_request_status`, { handle, load_ids_of_invalid_requests: 'true' }))?.data || [])[0] || null,
  });
  const keep = new Set(read.items.map((i) => i.id));
  if (pushed.unfinished || pushed.itemsDeleted == null) for (const id of prev.ids || []) keep.add(id);
  await state.set(key, { ids: [...keep], at: Date.now(), store: which, storeName: read.storeName });
  return { catalogId: cid, store: which, storeName: read.storeName, currency: read.currency, itemsSent: pushed.itemsSent, itemsRejected: pushed.itemsRejected, itemsDeleted: pushed.itemsDeleted, itemsSkipped: read.skipped, skippedWhy: read.skippedWhy, unfinishedBatches: pushed.unfinished, handles: pushed.handles, errors: pushed.errors,
    note: `${read.items.length} item(s) read from ${read.storeName || which}; ${pushed.itemsSent} accepted by Meta${pushed.itemsRejected ? `, ${pushed.itemsRejected} rejected` : ''}, ${pushed.itemsDeleted ?? 'unknown'} removed, ${read.skipped} skipped (${read.skippedWhy.unpublished} not on the online store, ${read.skippedWhy.noImage} with no image).${pushed.unfinished ? ` ${pushed.unfinished} batch(es) were still processing; their outcome is not counted.` : ''}` };
}
