import { fail, writeGate } from '../internal.js';

const str = (v, max = 5000) => (v == null ? '' : String(v).trim().slice(0, max));
const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');
const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const listOf = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

export const CATALOG_CONTENT_ACTIONS = Object.freeze(['list_feeds', 'create_feed', 'update_feed', 'delete_feed', 'fetch_feed', 'list_uploads',
  'create_set', 'update_set', 'delete_set', 'get_product', 'add_product', 'update_product', 'delete_product', 'batch', 'batch_status']);
export const CATALOG_CONTENT_READS = Object.freeze(['list_feeds', 'list_uploads', 'get_product', 'batch_status']);
export const FEED_INTERVALS = Object.freeze(['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY']);
export const FEED_DAYS = Object.freeze(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']);
export const PRODUCT_AVAILABILITY = Object.freeze(['in stock', 'out of stock', 'preorder', 'available for order', 'discontinued', 'pending']);
export const PRODUCT_CONDITIONS = Object.freeze(['new', 'refurbished', 'used', 'used_like_new', 'used_good', 'used_fair', 'cpo', 'open_box_new']);
export const PRODUCT_VISIBILITY = Object.freeze(['published', 'staging']);
export const PRODUCT_GENDERS = Object.freeze(['female', 'male', 'unisex']);
export const BATCH_METHODS = Object.freeze(['CREATE', 'UPDATE', 'DELETE']);
export const BATCH_MAX = 5000;

export const BATCH_WAIT_MS = 20_000;

export const FEED_FIELDS = 'id,name,product_count,created_time,schedule,update_schedule,deletion_enabled,default_currency,country,latest_upload{id,start_time,end_time,error_count,warning_count,num_detected_items,num_persisted_items,num_deleted_items}';
export const UPLOAD_FIELDS = 'id,start_time,end_time,input_method,url,error_count,warning_count,num_detected_items,num_persisted_items,num_invalid_items,num_deleted_items';
export const SET_FIELDS = 'id,name,product_count,filter,retailer_id,product_catalog{id}';
export const ITEM_FIELDS = 'id,retailer_id,name,description,price,sale_price,currency,availability,condition,brand,url,image_url,visibility,review_status,inventory,retailer_product_group_id,product_catalog{id}';

const sched = (s) => (s && typeof s === 'object' && (s.url || s.interval) ? { interval: s.interval || null, url: s.url || null, hour: s.hour ?? null, minute: s.minute ?? null, dayOfWeek: s.day_of_week || null, timezone: s.timezone || null } : null);
export function uploadView(u = {}) {
  return { id: String(u.id || ''), url: u.url || null, startTime: u.start_time || null, endTime: u.end_time || null, inputMethod: u.input_method || null,
    errorCount: u.error_count ?? null, warningCount: u.warning_count ?? null, itemsDetected: u.num_detected_items ?? null, itemsPersisted: u.num_persisted_items ?? null,
    itemsInvalid: u.num_invalid_items ?? null, itemsDeleted: u.num_deleted_items ?? null };
}
export function feedView(f = {}) {
  return { id: String(f.id || ''), name: f.name || '', productCount: f.product_count ?? null, createdTime: f.created_time || null, schedule: sched(f.schedule), updateSchedule: sched(f.update_schedule),
    deletionEnabled: f.deletion_enabled ?? null, defaultCurrency: f.default_currency || null, country: f.country || null, latestUpload: f.latest_upload ? uploadView(f.latest_upload) : null };
}
export function setView(s = {}) { return { id: String(s.id || ''), name: s.name || '', productCount: s.product_count ?? null, filter: s.filter ? (typeof s.filter === 'string' ? safeJson(s.filter) : s.filter) : null, retailerId: s.retailer_id || null }; }
export function itemView(p = {}) {
  return { id: String(p.id || ''), retailerId: p.retailer_id || '', name: p.name || '', description: p.description ?? null, price: p.price || null, salePrice: p.sale_price || null, currency: p.currency || null,
    availability: p.availability || null, condition: p.condition || null, brand: p.brand || null, url: p.url || null, imageUrl: p.image_url || null, visibility: p.visibility || null,
    reviewStatus: p.review_status || null, inventory: p.inventory ?? null, groupId: p.retailer_product_group_id || null };
}
function safeJson(s) { try { return JSON.parse(s); } catch { return s; } }
const when = (t) => (t ? String(t).replace('T', ' ').replace(/\+0000$/, ' UTC') : '');
const schedLine = (s) => (s ? `${String(s.interval || '').toLowerCase()}${s.hour != null ? ` at ${String(s.hour).padStart(2, '0')}:${String(s.minute ?? 0).padStart(2, '0')}${s.timezone ? ` ${s.timezone}` : ' Pacific'}` : ''}${s.dayOfWeek ? ` on ${s.dayOfWeek.toLowerCase()}` : ''} from ${s.url || '?'}` : '');
export const feedLine = (f) => `“${f.name || '(unnamed)'}” — feed ${f.id} · ${f.productCount ?? '—'} product(s)${f.schedule ? ` · full refresh ${schedLine(f.schedule)}` : ''}${f.updateSchedule ? ` · updates ${schedLine(f.updateSchedule)}` : ''}${!f.schedule && !f.updateSchedule ? ' · no schedule (fetch_feed imports a file)' : ''}${f.latestUpload ? ` · last import ${when(f.latestUpload.startTime)}: ${uploadCounts(f.latestUpload)}` : ''}`;
export const uploadCounts = (u) => `${u.itemsDetected ?? '?'} read, ${u.itemsPersisted ?? '?'} saved, ${u.errorCount ?? '?'} error(s), ${u.warningCount ?? '?'} warning(s)${u.itemsDeleted ? `, ${u.itemsDeleted} removed` : ''}${u.endTime ? '' : ' (still running)'}`;
export const uploadLine = (u) => `upload ${u.id} · ${when(u.startTime) || 'not started'} · ${u.inputMethod || 'fetch'} · ${uploadCounts(u)}`;
export const setLine = (s) => `“${s.name || '(unnamed)'}” — set ${s.id} · ${s.productCount ?? '—'} product(s)${s.filter && Object.keys(s.filter).length ? ` · filter ${JSON.stringify(s.filter).slice(0, 160)}` : ' · every product'}`;
export const itemLine = (p) => `${p.name || p.retailerId || p.id} [${p.retailerId}] — ${p.price || '—'}${p.salePrice ? ` (sale ${p.salePrice})` : ''} · ${p.availability || '—'}${p.visibility === 'staging' ? ' · staging (hidden)' : ''}${p.reviewStatus ? ` · review ${p.reviewStatus}` : ''} · id ${p.id}`;

const httpUrl = (v, what) => { const u = str(v, 2000); if (!/^(https?|ftp|sftp):\/\/\S+$/i.test(u)) fail(`${what} must be a full http(s) or ftp address (it was “${str(v, 80)}”). Nothing was changed.`); return u; };
const intIn = (v, lo, hi, what) => { if (v == null || v === '') return undefined; const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) fail(`${what} must be a whole number from ${lo} to ${hi}. Nothing was changed.`); return n; };

export function feedScheduleInput(o = {}, { required = false } = {}) {
  const any = ['url', 'interval', 'hour', 'minute', 'dayOfWeek', 'dayOfMonth', 'intervalCount', 'timezone', 'username', 'password'].some((k) => o[k] != null && o[k] !== '');
  if (!any) { if (required) fail('A scheduled feed needs url (the product file Meta fetches) and interval (HOURLY, DAILY, WEEKLY or MONTHLY). Nothing was changed.'); return null; }
  const url = httpUrl(o.url, 'url');
  const interval = str(o.interval || 'DAILY').toUpperCase();
  if (!FEED_INTERVALS.includes(interval)) fail(`interval must be one of ${FEED_INTERVALS.join(', ')} (it was “${str(o.interval, 30)}”). Meta fetches at most once an hour. Nothing was changed.`);
  const s = { interval, url };
  const hour = intIn(o.hour, 0, 23, 'hour'); if (hour !== undefined) s.hour = hour;
  const minute = intIn(o.minute, 0, 59, 'minute'); if (minute !== undefined) s.minute = minute;
  const ic = intIn(o.intervalCount, 1, 1000, 'intervalCount'); if (ic !== undefined) s.interval_count = ic;
  if (o.dayOfWeek != null && o.dayOfWeek !== '') { const d = str(o.dayOfWeek).toUpperCase(); if (!FEED_DAYS.includes(d)) fail(`dayOfWeek must be one of ${FEED_DAYS.join(', ')}. Nothing was changed.`); s.day_of_week = d; }
  const dom = intIn(o.dayOfMonth, 1, 31, 'dayOfMonth'); if (dom !== undefined) s.day_of_month = dom;
  if (interval === 'WEEKLY' && !s.day_of_week) fail('A WEEKLY feed needs dayOfWeek. Nothing was changed.');
  if (interval === 'MONTHLY' && !s.day_of_month) fail('A MONTHLY feed needs dayOfMonth (1-31). Nothing was changed.');
  if (o.timezone) { const tz = str(o.timezone, 64); if (!/^[A-Za-z]+(?:\/[A-Za-z0-9_+\-]+)*$/.test(tz)) fail(`timezone must be an IANA name like America/Toronto (it was “${tz}”). Nothing was changed.`); s.timezone = tz; }
  if (o.username != null && o.username !== '') s.username = str(o.username, 200);
  if (o.password != null && o.password !== '') s.password = String(o.password).slice(0, 200);
  return s;
}

export function setFilterInput(v) {
  if (v === undefined) return undefined;
  let f = v;
  if (typeof f === 'string') { const t = f.trim(); if (!t) return {}; try { f = JSON.parse(t); } catch { fail('filter must be Meta\'s rule object, e.g. {"product_type":{"contains":"shirt"}} or {"retailer_id":{"is_any":["A1","A2"]}}. Nothing was changed.'); } }
  if (!f || typeof f !== 'object' || Array.isArray(f)) fail('filter must be an object such as {"brand":{"eq":"Acme"}} ({} = every product). Nothing was changed.');
  const json = JSON.stringify(f);
  if (json.length > 500 * 1024) fail('filter is larger than Meta\'s 500 KiB limit. Nothing was changed.');
  return f;
}
const money = (v, what) => { if (v == null || v === '') return undefined; const n = Number(String(v).replace(/[^0-9.\-]/g, '')); if (!Number.isFinite(n) || n < 0) fail(`${what} must be a number like 12.99. Nothing was changed.`); return n; };
const fmtPrice = (n, cur) => `${Number(n).toFixed(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'].includes(cur) ? 0 : 2)} ${cur}`;
const enumOf = (v, allowed, what) => { if (v == null || v === '') return undefined; const s = str(v).toLowerCase(); const hit = allowed.find((a) => a.toLowerCase() === s); if (!hit) fail(`${what} must be one of ${allowed.join(', ')} (it was “${str(v, 40)}”). Nothing was changed.`); return hit; };

export function batchItemData(p = {}, { method = 'CREATE', defaultCurrency = null } = {}) {
  if (!p || typeof p !== 'object') fail('Each product is an object with retailerId and its fields. Nothing was changed.');
  const id = str(p.retailerId ?? p.retailer_id ?? p.id, 100);
  if (!id) fail('Every product needs retailerId (your SKU, unique in the catalog, ≤100 characters). Nothing was changed.');
  if (method === 'DELETE') return { id };
  const d = { id };
  const create = method === 'CREATE';
  const set = (k, v) => { if (v !== undefined && v !== '') d[k] = v; };
  set('title', p.name != null ? str(p.name, 200) : undefined);
  set('description', p.description != null ? str(p.description, 9999) : undefined);
  if (p.url != null) set('link', httpUrl(p.url, 'url'));
  if (p.imageUrl != null) set('image_link', httpUrl(p.imageUrl, 'imageUrl'));
  const extra = listOf(p.additionalImageUrls).slice(0, 20).map((u) => httpUrl(u, 'additionalImageUrls'));
  if (extra.length) d.additional_image_link = extra;
  const cur = str(p.currency || defaultCurrency || '', 3).toUpperCase();
  const price = money(p.price, 'price'), sale = money(p.salePrice, 'salePrice');
  if ((price !== undefined || sale !== undefined) && !/^[A-Z]{3}$/.test(cur)) fail('A price needs currency, a three-letter code like USD or EUR. Nothing was changed.');
  if (price !== undefined) d.price = fmtPrice(price, cur);
  if (sale !== undefined) { if (price !== undefined && sale >= price) fail('salePrice must be lower than price (Meta refuses a sale price that is not a discount). Nothing was changed.'); d.sale_price = fmtPrice(sale, cur); }
  if (p.salePriceStartDate || p.salePriceEndDate) { if (!(p.salePriceStartDate && p.salePriceEndDate)) fail('A sale window needs both salePriceStartDate and salePriceEndDate (ISO 8601). Nothing was changed.'); d.sale_price_effective_date = `${str(p.salePriceStartDate, 40)}/${str(p.salePriceEndDate, 40)}`; }
  set('availability', enumOf(p.availability, PRODUCT_AVAILABILITY, 'availability'));
  set('condition', enumOf(p.condition, PRODUCT_CONDITIONS, 'condition'));
  set('visibility', enumOf(p.visibility, PRODUCT_VISIBILITY, 'visibility'));
  set('gender', enumOf(p.gender, PRODUCT_GENDERS, 'gender'));
  for (const [k, m, n] of [['brand', 'brand', 100], ['googleProductCategory', 'google_product_category', 250], ['category', 'google_product_category', 250], ['productType', 'product_type', 750], ['gtin', 'gtin', 50], ['mpn', 'mpn', 100], ['color', 'color', 200], ['size', 'size', 200], ['material', 'material', 200], ['pattern', 'pattern', 100], ['itemGroupId', 'item_group_id', 100]]) {
    if (p[k] != null && p[k] !== '' && d[m] === undefined) d[m] = str(p[k], n);
  }
  for (let i = 0; i < 5; i++) if (p[`customLabel${i}`] != null && p[`customLabel${i}`] !== '') d[`custom_label_${i}`] = str(p[`customLabel${i}`], 100);
  if (p.inventory != null && p.inventory !== '') { const n = Number(p.inventory); if (!Number.isInteger(n) || n < 0) fail('inventory must be a whole number ≥ 0. Nothing was changed.'); d.quantity_to_sell_on_facebook = n; }
  if (create) {
    const miss = [['title', 'name'], ['link', 'url'], ['image_link', 'imageUrl'], ['price', 'price']].filter(([k]) => d[k] === undefined).map(([, w]) => w);
    if (miss.length) fail(`A new product needs ${miss.join(', ')} (and currency with the price). Nothing was changed.`);
    if (!d.availability) d.availability = 'in stock';
    if (!d.condition) d.condition = 'new';
    if (!d.description) d.description = d.title;
  } else if (Object.keys(d).length === 1) fail(`Nothing to change on ${id}: pass the fields to update (name, price, availability, imageUrl…). Nothing was changed.`);
  return d;
}

export function batchRequests(rows, { defaultCurrency = null } = {}) {
  const list = listOf(rows);
  if (!list.length) fail('Pass requests: [{ method: CREATE | UPDATE | DELETE, product: { retailerId, … } }]. Nothing was changed.');
  if (list.length > BATCH_MAX) fail(`A batch takes at most ${BATCH_MAX} products (Meta's limit); this one has ${list.length}. Split it. Nothing was changed.`);
  const seen = new Set();
  return list.map((r, i) => {
    const method = str(r?.method || 'UPDATE').toUpperCase();
    if (!BATCH_METHODS.includes(method)) fail(`requests[${i}].method must be CREATE, UPDATE or DELETE. Nothing was changed.`);
    let data; try { data = batchItemData(r?.product ?? r?.data ?? r, { method, defaultCurrency }); } catch (e) { fail(`requests[${i}]: ${e.message}`); }
    if (seen.has(data.id)) fail(`retailerId ${data.id} appears twice in this batch; each product once. Nothing was changed.`);
    seen.add(data.id);
    return { method, data };
  });
}

const needConfirm = (o) => o.confirm !== true && o.confirm !== 'true';
const actionOf = (o) => {
  const a = str(o.action || (o.handle ? 'batch_status' : o.feedId ? 'list_uploads' : 'list_feeds')).toLowerCase();
  if (!CATALOG_CONTENT_ACTIONS.includes(a)) fail(`action must be one of ${CATALOG_CONTENT_ACTIONS.join(', ')} (it was “${str(o.action, 40)}”). Nothing was changed.`);
  return a;
};
const idOf = (v, what, tool) => { const d = digits(v); if (!d) fail(`Pass ${what} — the numeric id ${tool} shows. Nothing was changed.`); return d; };

async function readNode(c, id, fields) {
  try { return { node: await c.graph('GET', `/${id}`, { fields }), ok: true }; }
  catch (e) { const gone = Number(e?.metaCode) === 100 && [33].includes(Number(e?.metaSubcode)); return { node: null, ok: gone, gone, error: e }; }
}
async function catalogFeeds(c) { const d = await c.graph('GET', `/${c.catalogId}/product_feeds`, { fields: FEED_FIELDS, limit: 100 }); return (d?.data || []).map(feedView); }
async function ownFeed(c, feedId) {
  const feeds = await catalogFeeds(c);
  const f = feeds.find((x) => x.id === feedId);
  if (!f) fail(`Feed ${feedId} is not in catalog ${c.catalogId} (its feeds: ${feeds.map((x) => `${x.id} “${x.name}”`).join(', ') || 'none'}). Nothing was changed.`, 404);
  return f;
}
async function ownSet(c, setId) {
  const r = await readNode(c, setId, SET_FIELDS);
  if (!r.node) fail(r.gone ? `Product set ${setId} does not exist (it may already be deleted). Nothing was changed.` : `Meta would not return product set ${setId}${r.error?.message ? ` (${r.error.message})` : ''}. Nothing was changed.`, r.gone ? 404 : 400);
  if (String(r.node.product_catalog?.id || '') !== c.catalogId) fail(`Product set ${setId} belongs to another catalog, not ${c.catalogId}. listMetaProductSets shows this catalog's sets. Nothing was changed.`, 403);
  return setView(r.node);
}
async function itemByRetailer(c, retailerId) {
  const d = await c.graph('GET', `/${c.catalogId}/products`, { fields: ITEM_FIELDS, filter: JSON.stringify({ retailer_id: { eq: retailerId } }), limit: 5 });
  const hit = (d?.data || []).find((p) => p.retailer_id === retailerId);
  return hit ? itemView(hit) : null;
}
async function ownItem(c, o) {
  if (o.productId) {
    const id = idOf(o.productId, 'productId', 'listMetaCatalogProducts');
    const r = await readNode(c, id, ITEM_FIELDS);
    if (!r.node) fail(r.gone ? `Product ${id} does not exist in Meta (it may already be deleted). Nothing was changed.` : `Meta would not return product ${id}${r.error?.message ? ` (${r.error.message})` : ''}. Nothing was changed.`, r.gone ? 404 : 400);
    if (String(r.node.product_catalog?.id || '') !== c.catalogId) fail(`Product ${id} belongs to another catalog, not ${c.catalogId}. Nothing was changed.`, 403);
    return itemView(r.node);
  }
  const rid = str(o.retailerId ?? o.product?.retailerId, 100);
  if (!rid) fail('Name the product by productId (from listMetaCatalogProducts) or retailerId (your SKU). Nothing was changed.');
  const p = await itemByRetailer(c, rid);
  if (!p) fail(`Catalog ${c.catalogId} has no product with retailerId ${rid}. Nothing was changed.`, 404);
  return p;
}
export function batchStatusView(s = {}) {
  const errors = listOf(s.errors).map((e) => ({ retailerId: e?.id ?? e?.retailer_id ?? null, line: e?.line ?? null, message: str(e?.message, 500) }));
  const warnings = listOf(s.warnings).map((e) => ({ retailerId: e?.id ?? null, line: e?.line ?? null, message: str(e?.message, 500) }));
  return { handle: s.handle || null, status: s.status || null, errorsTotalCount: s.errors_total_count ?? errors.length, errors, warnings, invalidIds: listOf(s.ids_of_invalid_requests).map(String) };
}
async function readBatch(c, handle) {
  const d = await c.graph('GET', `/${c.catalogId}/check_batch_request_status`, { handle, load_ids_of_invalid_requests: 'true' });
  return batchStatusView({ handle, ...((d?.data || [])[0] || {}) });
}
async function waitBatch(c, handle) {
  const sleep = c.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  let st = null;
  for (let waited = 0; waited <= (c.batchWaitMs ?? BATCH_WAIT_MS); waited += 1500) {
    try { st = await readBatch(c, handle); } catch { st = st || null; }
    if (st && /^finished$/i.test(String(st.status || ''))) return st;
    await sleep(1500);
  }
  return st;
}
const batchLine = (st) => `batch ${st.handle}: ${st.status || 'unknown'}${st.errorsTotalCount ? ` · ${st.errorsTotalCount} error(s)` : ''}${st.warnings.length ? ` · ${st.warnings.length} warning(s)` : ''}`;
async function sendBatch(c, requests) {
  const out = await c.graph('POST', `/${c.catalogId}/items_batch`, { item_type: 'PRODUCT_ITEM', allow_upsert: 'true', requests: JSON.stringify(requests) });
  const handle = listOf(out?.handles)[0] || null;
  const validation = listOf(out?.validation_status).map((v) => ({ retailerId: v?.retailer_id ?? null, errors: listOf(v?.errors).map((e) => str(e?.message, 300)), warnings: listOf(v?.warnings).map((e) => str(e?.message, 300)) })).filter((v) => v.errors.length || v.warnings.length);
  return { handle, validation };
}

export async function metaCatalogContents(c, o = {}, { beforeWrite: userBeforeWrite } = {}) {
  if (!c?.catalogId) fail('Pass catalogId — the numeric catalog id from listMetaCatalogs. Nothing was changed.');
  const action = actionOf(o);
  const base = { catalogId: c.catalogId, action };
  const beforeWrite = () => writeGate(userBeforeWrite, `meta.catalog.${action}`, { catalogId: c.catalogId });
  if (action === 'list_feeds') {
    const feeds = await catalogFeeds(c);
    return { ...base, count: feeds.length, feeds, lines: feeds.map(feedLine),
      note: feeds.length ? `${pl(feeds.length, 'product feed')} in catalog ${c.catalogId}.` : `Catalog ${c.catalogId} has no product feed. create_feed adds one that imports a CSV, TSV or XML product file from a URL on a schedule.` };
  }
  if (action === 'create_feed') {
    const name = str(o.name, 100); if (!name) fail('A feed needs a name. Nothing was changed.');
    const s = feedScheduleInput(o, { required: false });
    const params = { name };
    if (s) params[o.updateOnly === true ? 'update_schedule' : 'schedule'] = JSON.stringify(s);
    const del = o.updateOnly === true ? false : o.deletionEnabled !== false;
    params.deletion_enabled = String(del);
    if (o.defaultCurrency) { const cur = str(o.defaultCurrency, 3).toUpperCase(); if (!/^[A-Z]{3}$/.test(cur)) fail('defaultCurrency is a three-letter code like USD. Nothing was changed.'); params.default_currency = cur; }
    if (o.country) { const cc = str(o.country, 2).toUpperCase(); if (!/^[A-Z]{2}$/.test(cc)) fail('country is a two-letter code like US. Nothing was changed.'); params.country = cc; }
    await beforeWrite();
    const made = await c.graph('POST', `/${c.catalogId}/product_feeds`, params);
    if (!made?.id) fail('Meta accepted the feed but returned no id, so nothing can be confirmed. list_feeds shows whether it exists.', 502);
    const r = await readNode(c, made.id, FEED_FIELDS);
    const f = r.node ? feedView(r.node) : { id: String(made.id), name };
    return { ...base, created: true, verified: !!r.node, feed: f, lines: [feedLine(f)],
      note: `${r.node ? 'Created' : 'Meta accepted'} feed ${f.id} “${f.name}”.${s ? ` Meta fetches ${s.url} ${s.interval.toLowerCase()}${o.updateOnly === true ? ' and only adds or updates products' : del ? ' as a FULL refresh: products missing from the file are removed' : ' and adds or updates what the file holds'}.` : ' It has no schedule: fetch_feed imports a file now.'} Removing products missing from the file is ${del ? 'ON (Meta cannot switch it off again)' : 'off'}.${r.node ? '' : ' Reading it back failed.'}` };
  }
  if (action === 'update_feed') {
    const feedId = idOf(o.feedId, 'feedId', 'list_feeds');
    const before = await ownFeed(c, feedId);
    const params = {};
    if (o.name != null && str(o.name)) params.name = str(o.name, 100);
    const s = feedScheduleInput(o);
    if (s) params[o.updateOnly === true ? 'update_schedule' : 'schedule'] = JSON.stringify(s);
    if (o.deletionEnabled === true) params.deletion_enabled = 'true';
    if (o.deletionEnabled === false && before.deletionEnabled === true) fail(`Feed ${feedId} already removes products missing from its file, and Meta cannot switch that off once on. Create an update-only feed instead. Nothing was changed.`);
    if (o.defaultCurrency) params.default_currency = str(o.defaultCurrency, 3).toUpperCase();
    if (!Object.keys(params).length) fail('Nothing to change: pass name, a schedule (url + interval …) or defaultCurrency. Nothing was changed.');
    await beforeWrite();
    await c.graph('POST', `/${feedId}`, params);
    const r = await readNode(c, feedId, FEED_FIELDS);
    const f = r.node ? feedView(r.node) : before;
    const okName = !params.name || f.name === params.name;
    const okSched = !s || ((o.updateOnly === true ? f.updateSchedule : f.schedule)?.url === s.url);
    return { ...base, updated: true, verified: r.node ? okName && okSched : null, feed: f, lines: [feedLine(f)],
      note: r.node ? (okName && okSched ? `Feed ${feedId} now reads: ${feedLine(f)}.` : `Meta answered success, but feed ${feedId} does not read back as sent (NOT CONFIRMED): ${feedLine(f)}.`) : `Meta accepted the change to feed ${feedId}; reading it back failed.` };
  }
  if (action === 'delete_feed') {
    const feedId = idOf(o.feedId, 'feedId', 'list_feeds');
    const f = await ownFeed(c, feedId);
    if (needConfirm(o)) return { ...base, needsConfirm: true, deleted: false, feed: f, note: `This permanently deletes feed ${feedLine(f)}. Meta: deleting a feed DISABLES the ads that use its products (a new feed with the same product ids turns them back on). Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    await c.graph('DELETE', `/${feedId}`, {});
    let still = null; try { still = (await catalogFeeds(c)).some((x) => x.id === feedId); } catch { still = undefined; }
    return { ...base, deleted: still === false, verified: still === undefined ? null : still === false, feedId,
      note: still === false ? `Deleted feed ${feedId} “${f.name}”; it no longer reads back in the catalog.` : still === undefined ? `Meta accepted deleting feed ${feedId}; the read-back failed.` : `Meta accepted deleting feed ${feedId}, but it still reads back (NOT CONFIRMED).` };
  }
  if (action === 'fetch_feed') {
    const feedId = idOf(o.feedId, 'feedId', 'list_feeds');
    const f = await ownFeed(c, feedId);
    const url = httpUrl(o.url || f.schedule?.url || f.updateSchedule?.url, 'url');
    const params = { url };
    if (o.updateOnly === true) params.update_only = 'true';
    if (o.username) params.username = str(o.username, 200);
    if (o.password) params.password = String(o.password).slice(0, 200);
    const before = new Set((await c.graph('GET', `/${feedId}/uploads`, { fields: 'id', limit: 25 }).catch(() => ({ data: [] })))?.data?.map((u) => String(u.id)) || []);
    await beforeWrite();
    const out = await c.graph('POST', `/${feedId}/uploads`, params);
    let up = null;
    try { const d = await c.graph('GET', `/${feedId}/uploads`, { fields: UPLOAD_FIELDS, limit: 5 }); up = (d?.data || []).map(uploadView).find((u) => (out?.id ? u.id === String(out.id) : !before.has(u.id))) || null; } catch { up = null; }
    return { ...base, started: true, feedId, uploadId: String(out?.id || up?.id || '') || null, upload: up, lines: up ? [uploadLine(up)] : [],
      note: `Meta is importing ${url} into feed ${feedId}${o.updateOnly === true ? ' (add and update only, nothing removed)' : (f.deletionEnabled ? ' as a full refresh (products missing from the file are removed)' : '')}. It runs in the background: list_uploads with this feedId shows the outcome${up ? `; so far: ${uploadCounts(up)}` : ''}.` };
  }
  if (action === 'list_uploads') {
    const feedId = idOf(o.feedId, 'feedId', 'list_feeds');
    await ownFeed(c, feedId);
    const d = await c.graph('GET', `/${feedId}/uploads`, { fields: UPLOAD_FIELDS, limit: Math.min(50, Math.max(1, Number(o.limit) || 10)) });
    const uploads = (d?.data || []).map(uploadView);
    let errors = null;
    const which = o.uploadId ? digits(o.uploadId) : (uploads[0]?.errorCount ? uploads[0].id : '');
    if (which) {
      if (!uploads.some((u) => u.id === which)) fail(`Upload ${which} is not one of feed ${feedId}'s recent uploads. Nothing was read.`, 404);
      try { const e = await c.graph('GET', `/${which}/errors`, { fields: 'id,summary,description,severity,error_type,total_count', limit: 25 }); errors = (e?.data || []).map((x) => ({ severity: x.severity || null, summary: str(x.summary || x.description, 400), count: x.total_count ?? null, type: x.error_type || null })); }
      catch (e) { errors = null; }
    }
    return { ...base, feedId, count: uploads.length, uploads, ...(errors ? { errorSample: errors, errorSampleOf: which } : {}),
      lines: [...uploads.map(uploadLine), ...(errors || []).map((x) => `${x.severity || 'error'} on upload ${which}: ${x.summary}${x.count ? ` (×${x.count})` : ''}`)],
      note: uploads.length ? `${pl(uploads.length, 'upload')} of feed ${feedId}, newest first.${which && errors == null ? ` The error sample of upload ${which} could not be read.` : ''}` : `Feed ${feedId} has not imported a file yet.` };
  }
  if (action === 'create_set') {
    const name = str(o.name, 100); if (!name) fail('A product set needs a name. Nothing was changed.');
    const filter = setFilterInput(o.filter);
    if (filter === undefined) fail('A product set needs filter, Meta\'s rule object (e.g. {"product_type":{"contains":"shirt"}}); pass {} for every product. Nothing was changed.');
    const params = { name, filter: JSON.stringify(filter) };
    if (o.retailerId) params.retailer_id = str(o.retailerId, 100);
    await beforeWrite();
    const made = await c.graph('POST', `/${c.catalogId}/product_sets`, params);
    const r = made?.id ? await readNode(c, made.id, SET_FIELDS) : { node: null };
    const s = r.node ? setView(r.node) : { id: String(made?.id || ''), name };
    return { ...base, created: !!made?.id, verified: !!r.node, set: s, lines: [setLine(s)],
      note: `${r.node ? 'Created' : 'Meta accepted'} product set ${setLine(s)}.${s.productCount === 0 ? ' It matches NO product right now: an ad bound to an empty set runs and shows nothing. Check the filter.' : ''} Pass its id as productSetId to build a catalog ad set.` };
  }
  if (action === 'update_set') {
    const setId = idOf(o.setId, 'setId', 'listMetaProductSets');
    const before = await ownSet(c, setId);
    const params = {};
    if (o.name != null && str(o.name)) params.name = str(o.name, 100);
    const filter = setFilterInput(o.filter);
    if (filter !== undefined) params.filter = JSON.stringify(filter);
    if (!Object.keys(params).length) fail('Nothing to change: pass name and/or filter. Nothing was changed.');
    await beforeWrite();
    await c.graph('POST', `/${setId}`, params);
    const r = await readNode(c, setId, SET_FIELDS);
    const s = r.node ? setView(r.node) : before;
    const ok = !params.name || s.name === params.name;
    return { ...base, updated: true, verified: r.node ? ok : null, set: s, before, lines: [setLine(s)],
      note: r.node ? `${ok ? 'Product set now' : 'NOT CONFIRMED — Meta answered success, but the set reads'} ${setLine(s)} (was ${before.productCount ?? '—'} product(s)).${s.productCount === 0 ? ' It matches NO product now: any ad set bound to it keeps spending and shows nothing.' : ''}` : `Meta accepted the change to set ${setId}; reading it back failed.` };
  }
  if (action === 'delete_set') {
    const setId = idOf(o.setId, 'setId', 'listMetaProductSets');
    const s = await ownSet(c, setId);
    const force = o.allowLive === true;
    if (needConfirm(o)) return { ...base, needsConfirm: true, deleted: false, set: s, note: `This permanently deletes product set ${setLine(s)}. Its products stay in the catalog. Meta refuses while the set is used by an active ad or shop collection${force ? '; allowLive:true overrides that, and an ad set bound to it keeps spending with nothing to show' : ' (allowLive:true overrides that)'}. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    await c.graph('DELETE', `/${setId}`, force ? { allow_live_product_set_deletion: 'true' } : {});
    const r = await readNode(c, setId, 'id');
    return { ...base, deleted: !!r.gone, verified: r.gone ? true : r.node ? false : null, setId,
      note: r.gone ? `Deleted product set “${s.name}” (${setId}); it no longer resolves. Its products are still in the catalog.` : r.node ? `Meta accepted deleting set ${setId}, but it still resolves (NOT CONFIRMED).` : `Meta accepted deleting set ${setId}; the read-back failed.` };
  }
  if (action === 'get_product') { const p = await ownItem(c, o); return { ...base, product: p, lines: [itemLine(p)], note: `Product in catalog ${c.catalogId}, as Meta holds it now:` }; }
  if (action === 'batch_status') {
    const handle = str(o.handle, 400); if (!handle) fail('Pass handle — the one a batch call returned. Nothing was read.');
    const st = await readBatch(c, handle);
    return { ...base, batch: st, lines: [batchLine(st), ...st.errors.slice(0, 20).map((e) => `error${e.retailerId ? ` on ${e.retailerId}` : ''}: ${e.message}`), ...st.warnings.slice(0, 10).map((e) => `warning${e.retailerId ? ` on ${e.retailerId}` : ''}: ${e.message}`)],
      note: `${batchLine(st)}.${/^finished$/i.test(st.status || '') ? '' : ' Meta is still processing it; read it again in a moment.'}` };
  }
  if (action === 'add_product' || action === 'update_product') {
    const adding = action === 'add_product';
    const input = { ...(o.product || {}) };
    if (adding) {
      const data = batchItemData(input, { method: 'CREATE' });
      const existing = await itemByRetailer(c, data.id).catch(() => undefined);
      if (existing && o.replace !== true) fail(`Catalog ${c.catalogId} already has retailerId ${data.id} (product ${existing.id}, “${existing.name}”). update_product changes it; replace:true overwrites it with this one. Nothing was changed.`, 409);
      await beforeWrite();
      return productWrite(c, base, 'CREATE', data, null);
    }
    const cur = await ownItem(c, { productId: o.productId, retailerId: o.retailerId ?? input.retailerId });
    const data = batchItemData({ ...input, retailerId: cur.retailerId }, { method: 'UPDATE', defaultCurrency: cur.currency });
    await beforeWrite();
    return productWrite(c, base, 'UPDATE', data, cur);
  }
  if (action === 'delete_product') {
    const p = await ownItem(c, o);
    if (needConfirm(o)) return { ...base, needsConfirm: true, deleted: false, product: p, note: `This permanently removes ${itemLine(p)} from the catalog; any ad showing it stops showing it. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    await c.graph('DELETE', `/${p.id}`, {});
    const r = await readNode(c, p.id, 'id');
    let gone = r.gone;
    if (!r.gone && !r.node) gone = !(await itemByRetailer(c, p.retailerId).catch(() => true));
    return { ...base, deleted: !!gone, verified: gone ? true : r.node ? false : null, productId: p.id,
      note: gone ? `Removed “${p.name}” (${p.retailerId}) from catalog ${c.catalogId}; it no longer reads back.` : `Meta accepted removing ${p.retailerId}, but it still reads back (NOT CONFIRMED).` };
  }
  if (action === 'batch') {
    const requests = batchRequests(o.requests, { defaultCurrency: str(o.currency, 3).toUpperCase() || null });
    const n = (m) => requests.filter((r) => r.method === m).length;
    const dels = n('DELETE');
    if (dels && needConfirm(o)) return { ...base, needsConfirm: true, sent: false, count: requests.length, deletes: dels,
      note: `This batch REMOVES ${pl(dels, 'product')} from catalog ${c.catalogId} (${requests.filter((r) => r.method === 'DELETE').slice(0, 10).map((r) => r.data.id).join(', ')}${dels > 10 ? ', …' : ''})${requests.length > dels ? ` and creates or updates ${requests.length - dels}` : ''}. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    const sent = await sendBatch(c, requests);
    if (!sent.handle) return { ...base, sent: false, count: requests.length, validation: sent.validation, lines: sent.validation.map((v) => `${v.retailerId}: ${[...v.errors, ...v.warnings].join('; ')}`),
      note: `Meta returned no batch handle, so nothing was queued${sent.validation.length ? `; it rejected ${pl(sent.validation.length, 'row')}` : ''}. Nothing was changed.` };
    const st = await waitBatch(c, sent.handle);
    const finished = /^finished$/i.test(String(st?.status || ''));
    return { ...base, sent: true, count: requests.length, creates: n('CREATE'), updates: n('UPDATE'), deletes: dels, handle: sent.handle, batch: st, validation: sent.validation,
      lines: st ? [batchLine(st), ...st.errors.slice(0, 20).map((e) => `error${e.retailerId ? ` on ${e.retailerId}` : ''}: ${e.message}`)] : [],
      note: `Sent ${pl(requests.length, 'product change')} to catalog ${c.catalogId} (${n('CREATE')} create, ${n('UPDATE')} update, ${dels} delete). ${finished ? `Meta finished it${st.errorsTotalCount ? ` with ${pl(st.errorsTotalCount, 'error')}: those rows did not apply` : ' with no errors'}.` : `Meta is still processing it: batch_status with handle ${sent.handle} reads the outcome.`}` };
  }
  fail('Unknown action.');
}

async function productWrite(c, base, method, data, before) {
  const sent = await sendBatch(c, [{ method, data }]);
  const verb = method === 'CREATE' ? 'Added' : 'Updated';
  if (!sent.handle) fail(`Meta refused ${data.id}: ${sent.validation.flatMap((v) => v.errors).join('; ') || 'no batch handle came back'}. Nothing was changed.`);
  const st = await waitBatch(c, sent.handle);
  const finished = /^finished$/i.test(String(st?.status || ''));
  const errs = (st?.errors || []).map((e) => e.message).filter(Boolean);
  let p = null; try { p = await itemByRetailer(c, data.id); } catch { p = null; }
  const asked = method === 'UPDATE' ? Object.keys(data).filter((k) => k !== 'id') : [];
  const lines = [p ? itemLine(p) : `${data.id}: not readable yet`, ...errs.map((m) => `error: ${m}`), ...(st?.warnings || []).slice(0, 5).map((w) => `warning: ${w.message}`)];
  if (finished && errs.length) return { ...base, changed: false, verified: false, handle: sent.handle, batch: st, product: p || before, lines, note: `Meta refused ${data.id}: ${errs.join('; ')}. ${p ? 'The catalog still holds the version shown.' : 'It is not in the catalog.'}` };
  return { ...base, changed: true, verified: p ? true : null, handle: sent.handle, batch: st, product: p, lines,
    note: p ? `${verb} ${itemLine(p)}${asked.length ? ` (asked: ${asked.join(', ')})` : ''}.${p.reviewStatus && /reject/i.test(p.reviewStatus) ? ' Meta has REJECTED it, so no ad will show it; fix it in Commerce Manager.' : ''}` : `Meta ${finished ? 'finished' : 'is still processing'} batch ${sent.handle}, but ${data.id} does not read back yet. batch_status with that handle shows the outcome.` };
}
export function metaCatalogContentsText(d = {}) { return [d.note || 'Done.', ...(Array.isArray(d.lines) ? d.lines.slice(0, 60).map((l) => `• ${l}`) : [])].join('\n'); }
