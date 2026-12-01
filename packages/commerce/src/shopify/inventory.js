import crypto from 'node:crypto';
import { fail, writeGate } from '../internal.js';
import { shopifyGql, shopifyUserErrs } from './gql.js';

const opsGql = (c, query, variables, { need = 'inventory_read', top = '' } = {}) => shopifyGql(c, query, variables, { need, top, nothing: need === 'inventory_write' ? 'changed' : '' });
/** A deterministic UUID-shaped key from the parts of a change (Shopify's @idempotent key). */
export const shopifyIdemKey = (...parts) => { const h = crypto.createHash('sha256').update(parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('|')).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

/** Inventory adjustment reasons Shopify accepts. */
export const SHOPIFY_INVENTORY_REASONS = Object.freeze(['correction', 'cycle_count_available', 'damaged', 'movement_created', 'movement_updated', 'movement_received', 'movement_canceled', 'other', 'promotion', 'quality_control', 'received', 'reservation_created', 'reservation_deleted', 'reservation_updated', 'restock', 'safety_stock', 'shrinkage']);
export const SHOPIFY_READ_QUANTITIES = Object.freeze(['available', 'on_hand', 'committed', 'incoming', 'reserved', 'damaged', 'safety_stock', 'quality_control']);
export const SHOPIFY_SET_NAMES = Object.freeze(['available', 'on_hand']);
export const SHOPIFY_ADJUST_NAMES = Object.freeze(['available', 'damaged', 'incoming', 'quality_control', 'reserved', 'safety_stock']);

export const SHOPIFY_INVENTORY_MAX_CHANGES = 100;

const num = (gid) => String(gid || '').split('/').pop();
const gidOf = (type, v) => { const s = String(v ?? '').trim(); if (new RegExp(`^gid://shopify/${type}/\\d+$`).test(s)) return s; if (/^\d+$/.test(s)) return `gid://shopify/${type}/${s}`; return null; };

/** The store's locations (active only unless includeInactive). */
export async function shopifyListLocations(c, { includeInactive = false } = {}) {
  const { data } = await opsGql(c, 'query OpsLocations($n: Int!, $inactive: Boolean) { locations(first: $n, includeInactive: $inactive) { nodes { id name isActive fulfillsOnlineOrders address { formatted } } pageInfo { hasNextPage } } }',
    { n: 100, inactive: includeInactive === true }, { need: 'locations', top: 'locations' });
  const locations = (data?.locations?.nodes || []).map((l) => ({ id: l.id, name: l.name || '', active: l.isActive !== false, fulfillsOnlineOrders: l.fulfillsOnlineOrders === true, address: Array.isArray(l.address?.formatted) ? l.address.formatted.join(', ') : (l.address?.formatted || '') }));
  return { shop: c.shop, count: locations.length, locations, more: data?.locations?.pageInfo?.hasNextPage === true,
    note: locations.length ? `${locations.length} location${locations.length === 1 ? '' : 's'} on ${c.shop}.` : `${c.shop} lists no${includeInactive ? '' : ' active'} locations.` };
}

/** A location the caller named (its gid, its number, or its exact name) resolved against the store's list. */
export function shopifyFindLocation(locations, ref) {
  const s = String(ref ?? '').trim();
  if (!s) return null;
  const g = gidOf('Location', s);
  if (g) return locations.find((l) => l.id === g) || null;
  const hits = locations.filter((l) => l.name.toLowerCase() === s.toLowerCase());
  return hits.length === 1 ? hits[0] : null;
}

const LEVELS = `inventoryItem { id tracked inventoryLevels(first: 50) { nodes { location { id name } quantities(names: ${JSON.stringify(SHOPIFY_READ_QUANTITIES)}) { name quantity } } } }`;
const VARIANT = `id title sku product { id title } ${LEVELS}`;
const variantRow = (v) => ({ variantId: v.id, title: v.title || '', product: v.product?.title || '', productId: v.product?.id || null, sku: v.sku || null, inventoryItemId: v.inventoryItem?.id || null, tracked: v.inventoryItem?.tracked !== false,
  levels: (v.inventoryItem?.inventoryLevels?.nodes || []).map((n) => ({ locationId: n.location?.id || null, location: n.location?.name || '', ...Object.fromEntries((n.quantities || []).map((q) => [q.name, q.quantity])) })) });

/** Stock for a product (every variant), a variant, or a SKU, per location. */
export async function shopifyGetInventory(c, o = {}) {
  let variants = [], title = '';
  if (o.productId) {
    const id = gidOf('Product', o.productId);
    if (!id) fail(`productId must be gid://shopify/Product/… or its number (it was “${String(o.productId).slice(0, 60)}”).`, 400);
    const { data } = await opsGql(c, `query OpsProductStock($id: ID!) { product(id: $id) { id title variants(first: 100) { nodes { ${VARIANT} } } } }`, { id }, { need: 'inventory_read', top: 'product' });
    if (!data?.product) fail(`This store has no product ${id}.`, 404);
    title = data.product.title || ''; variants = (data.product.variants?.nodes || []).map(variantRow);
  } else if (o.variantId) {
    const id = gidOf('ProductVariant', o.variantId);
    if (!id) fail(`variantId must be gid://shopify/ProductVariant/… or its number (it was “${String(o.variantId).slice(0, 60)}”).`, 400);
    const { data } = await opsGql(c, `query OpsVariantStock($id: ID!) { productVariant(id: $id) { ${VARIANT} } }`, { id }, { need: 'inventory_read', top: 'productVariant' });
    if (!data?.productVariant) fail(`This store has no variant ${id}.`, 404);
    variants = [variantRow(data.productVariant)];
  } else if (o.sku) {
    const sku = String(o.sku).trim();
    if (/["\\]/.test(sku)) fail('sku cannot contain quotes or backslashes.', 400);
    const { data } = await opsGql(c, `query OpsSkuStock($q: String!) { productVariants(first: 10, query: $q) { nodes { ${VARIANT} } } }`, { q: `sku:"${sku}"` }, { need: 'inventory_read', top: 'productVariants' });
    variants = (data?.productVariants?.nodes || []).map(variantRow).filter((v) => String(v.sku || '').toLowerCase() === sku.toLowerCase());
    if (!variants.length) fail(`No variant on ${c.shop} has the SKU “${sku}”.`, 404);
  } else fail('Pass productId (every variant of a product), variantId, or sku.', 400);
  const lines = variants.map((v) => `${v.product || title}${v.title && v.title !== 'Default Title' ? ` · ${v.title}` : ''}${v.sku ? ` (SKU ${v.sku})` : ''}${v.tracked ? '' : ' · not tracked by Shopify'}: ${v.levels.length ? v.levels.map((l) => `${l.location} ${l.available ?? '?'} available, ${l.on_hand ?? '?'} on hand, ${l.committed ?? 0} committed${l.incoming ? `, ${l.incoming} incoming` : ''}`).join('; ') : 'stocked at no location'}`);
  return { shop: c.shop, count: variants.length, variants, lines,
    note: `${variants.length} variant${variants.length === 1 ? '' : 's'}${title ? ` of ${title}` : ''} on ${c.shop}.` };
}

async function resolveChanges(c, changes, { mode, name }) {
  const locs = (await shopifyListLocations(c, { includeInactive: false })).locations;
  const out = [];
  for (const ch of changes) {
    const loc = shopifyFindLocation(locs, ch?.locationId ?? ch?.location);
    if (!loc) fail(`“${String(ch?.locationId ?? ch?.location ?? '').slice(0, 60)}” is not one of ${c.shop}'s active locations (${locs.map((l) => l.name).join(', ') || 'none'}). Nothing was changed.`, 400);
    let v = null;
    if (ch?.variantId || ch?.sku) v = (await shopifyGetInventory(c, ch.variantId ? { variantId: ch.variantId } : { sku: ch.sku })).variants[0];
    else if (ch?.inventoryItemId) {
      const id = gidOf('InventoryItem', ch.inventoryItemId);
      if (!id) fail(`inventoryItemId must be gid://shopify/InventoryItem/… or its number. Nothing was changed.`, 400);
      const { data } = await opsGql(c, `query OpsItem($id: ID!) { inventoryItem(id: $id) { id tracked sku variant { id title product { id title } } inventoryLevels(first: 50) { nodes { location { id name } quantities(names: ${JSON.stringify(SHOPIFY_READ_QUANTITIES)}) { name quantity } } } } }`, { id }, { need: 'inventory_read', top: 'inventoryItem' });
      const it = data?.inventoryItem; if (!it) fail(`This store has no inventory item ${id}. Nothing was changed.`, 404);
      v = variantRow({ id: it.variant?.id, title: it.variant?.title, sku: it.sku, product: it.variant?.product, inventoryItem: it });
    } else fail('Each change needs variantId, sku or inventoryItemId, and locationId (or the location name). Nothing was changed.', 400);
    if (!v?.inventoryItemId) fail(`That variant has no inventory item. Nothing was changed.`, 400);
    if (!v.tracked) fail(`Shopify does not track stock for ${v.product}${v.title && v.title !== 'Default Title' ? ` · ${v.title}` : ''}. Turn on "Track quantity" for it in Shopify first. Nothing was changed.`, 400);
    const lvl = v.levels.find((l) => l.locationId === loc.id);
    if (!lvl) fail(`${v.product}${v.title && v.title !== 'Default Title' ? ` · ${v.title}` : ''} is not stocked at ${loc.name}. Nothing was changed.`, 400);
    const q = Number(ch.quantity);
    if (!Number.isInteger(q) || (mode === 'set' && q < 0)) fail(`quantity must be a whole number${mode === 'set' ? ' of 0 or more' : ' (negative to subtract)'} (it was ${ch.quantity}). Nothing was changed.`, 400);
    if (mode === 'adjust' && q === 0) fail('An adjustment of 0 changes nothing. Nothing was changed.', 400);
    if (lvl[name] == null) fail(`Shopify did not report the ${name.replace(/_/g, ' ')} quantity for ${v.product} at ${loc.name}, so it cannot be changed safely. Nothing was changed.`, 502);
    const current = Number(lvl[name]);
    const exp = ch.expected == null || ch.expected === '' ? null : Number(ch.expected);
    if (exp != null && !Number.isInteger(exp)) fail(`expected must be the whole number the preview showed (it was ${ch.expected}). Nothing was changed.`, 400);
    out.push({ label: `${v.product}${v.title && v.title !== 'Default Title' ? ` · ${v.title}` : ''}${v.sku ? ` (SKU ${v.sku})` : ''} at ${loc.name}`, variantId: v.variantId, inventoryItemId: v.inventoryItemId, locationId: loc.id, location: loc.name,
      current, expected: exp, after: mode === 'set' ? q : current + q, ...(mode === 'set' ? { quantity: q } : { delta: q }) });
  }
  return out;
}

/**
 * Set or adjust stock. `o = { mode: 'set'|'adjust', name, reason, changes: [{ variantId|sku|inventoryItemId, locationId|location, quantity, expected? }], confirm, idempotencyKey?, referenceDocumentUri?, appName? }`.
 */
export async function shopifyChangeInventory(c, o = {}, { beforeWrite = () => {} } = {}) {
  const mode = String(o.mode || 'set').toLowerCase();
  if (!['set', 'adjust'].includes(mode)) fail('mode must be set (make quantity the new count) or adjust (add quantity; negative subtracts). Nothing was changed.', 400);
  const name = String(o.name || 'available').toLowerCase();
  const allowed = mode === 'set' ? SHOPIFY_SET_NAMES : SHOPIFY_ADJUST_NAMES;
  if (!allowed.includes(name)) fail(`name must be one of ${allowed.join(', ')} for ${mode} (Shopify manages committed itself). Nothing was changed.`, 400);
  const reason = String(o.reason || 'correction').toLowerCase();
  if (!SHOPIFY_INVENTORY_REASONS.includes(reason)) fail(`reason must be one of ${SHOPIFY_INVENTORY_REASONS.join(', ')}. Nothing was changed.`, 400);
  const changes = Array.isArray(o.changes) ? o.changes : [];
  if (!changes.length) fail('Pass changes: [{ variantId (or sku), locationId (or the location name), quantity }]. Nothing was changed.', 400);
  if (changes.length > SHOPIFY_INVENTORY_MAX_CHANGES) fail(`At most ${SHOPIFY_INVENTORY_MAX_CHANGES} changes a call (this had ${changes.length}). Nothing was changed.`, 400);
  let ref = null;
  if (o.referenceDocumentUri) { const s = String(o.referenceDocumentUri).trim(); if (!/^[a-z][a-z0-9+.-]*:\S+$/i.test(s)) fail('referenceDocumentUri must be a URI with a scheme, e.g. gid://my-app/PurchaseOrder/PO-1 or https://…. Nothing was changed.', 400); ref = s.slice(0, 500); }
  const rows = await resolveChanges(c, changes, { mode, name });
  const word = (r) => `${r.label}: ${name.replace(/_/g, ' ')} ${r.current} → ${r.after}${mode === 'adjust' ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : ''}`;
  if (o.confirm !== true) {
    return { needsConfirm: true, changed: false, shop: c.shop, mode, name, reason, changes: rows.map((r) => ({ ...r, expected: r.current })),
      note: `${mode === 'set' ? 'Setting' : 'Adjusting'} stock on ${c.shop} (reason ${reason}): ${rows.map(word).join('; ')}. This is what the storefront sells against. Show the user this and call again with confirm:true (pass each change's expected = the "now" number shown here, so a sale in between is refused rather than overwritten) only once they agree. Nothing was changed.` };
  }
  const stale = rows.filter((r) => r.expected != null && r.expected !== r.current);
  if (stale.length) fail(`The stock moved since the preview: ${stale.map((r) => `${r.label} is now ${r.current}, not ${r.expected}`).join('; ')}. Preview again and confirm the new numbers. Nothing was changed.`, 409, { stale: true });
  await writeGate(beforeWrite, `shopify.inventory.${mode}`, { shop: c.shop, changes: rows.length });
  const key = o.idempotencyKey ? String(o.idempotencyKey).slice(0, 255) : shopifyIdemKey('inventory', c.shop, mode, name, rows.map((r) => [r.inventoryItemId, r.locationId, r.current, r.quantity ?? r.delta]));
  const app = String(o.appName || 'commerce').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'commerce';
  const uri = ref || `gid://${app}/InventoryChange/${key.slice(0, 8)}`;
  let data;
  if (mode === 'set') {
    ({ data } = await opsGql(c, 'mutation OpsInvSet($input: InventorySetQuantitiesInput!, $idempotencyKey: String!) { inventorySetQuantities(input: $input) @idempotent(key: $idempotencyKey) { inventoryAdjustmentGroup { reason referenceDocumentUri changes { name delta quantityAfterChange } } userErrors { code field message } } }',
      { input: { name, reason, referenceDocumentUri: uri, quantities: rows.map((r) => ({ inventoryItemId: r.inventoryItemId, locationId: r.locationId, quantity: r.quantity, changeFromQuantity: r.current })) }, idempotencyKey: key }, { need: 'inventory_write' }));
    shopifyUserErrs(data?.inventorySetQuantities);
  } else {
    ({ data } = await opsGql(c, 'mutation OpsInvAdjust($input: InventoryAdjustQuantitiesInput!, $idempotencyKey: String!) { inventoryAdjustQuantities(input: $input) @idempotent(key: $idempotencyKey) { inventoryAdjustmentGroup { reason referenceDocumentUri changes { name delta quantityAfterChange } } userErrors { code field message } } }',
      { input: { name, reason, referenceDocumentUri: uri, changes: rows.map((r) => ({ inventoryItemId: r.inventoryItemId, locationId: r.locationId, delta: r.delta, changeFromQuantity: r.current, ...(name === 'available' ? {} : { ledgerDocumentUri: `${app}://inventory-ledger/${key}/${num(r.inventoryItemId)}-${num(r.locationId)}` }) })) }, idempotencyKey: key }, { need: 'inventory_write' }));
    shopifyUserErrs(data?.inventoryAdjustQuantities);
  }
  const after = [];
  for (const r of rows) {
    try { const v = (await shopifyGetInventory(c, { variantId: r.variantId })).variants[0]; const l = v?.levels.find((x) => x.locationId === r.locationId); after.push({ ...r, now: l ? Number(l[name] ?? 0) : null }); }
    catch { after.push({ ...r, now: null }); }
  }
  const off = after.filter((r) => r.now !== r.after);
  return { changed: true, verified: off.length ? (after.some((r) => r.now == null) ? null : false) : true, shop: c.shop, mode, name, reason, referenceDocumentUri: uri, changes: after, idempotencyKey: key,
    note: off.length
      ? `Shopify accepted the stock change on ${c.shop}, but the read-back differs: ${off.map((r) => `${r.label} reads ${r.now ?? 'unreadable'}, expected ${r.after}`).join('; ')}. A sale or another app may have moved it since.`
      : `Stock changed on ${c.shop} (reason ${reason}): ${after.map((r) => `${r.label}: ${name.replace(/_/g, ' ')} ${r.current} → ${r.now}`).join('; ')}. Read back from Shopify.` };
}
