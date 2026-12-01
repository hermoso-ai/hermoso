import { fail, writeGate } from '../internal.js';
import { merchantId } from './client.js';

/** local = per physical store (storeCode); regional = per Google region (region). */
export const MC_INVENTORY_KINDS = ['local', 'regional'];

export const MC_LOCAL_AVAILABILITY_DOC = ['In stock', 'Limited availability', 'On display to order', 'Out of stock'];

const bad = (msg) => fail(msg);

const b64url = (s) => Buffer.from(String(s), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const MC_PRODUCT_SEGMENT_UNSAFE = /[/%~]/;

export function mcProductSegment({ offerId, contentLanguage, feedLabel } = {}) {
  const offer = String(offerId ?? '').trim();
  const lang = String(contentLanguage ?? '').trim().toLowerCase();
  const label = String(feedLabel ?? '').trim();
  if (!offer) bad('offerId is required — the product\'s own id in the feed (listMerchantProducts shows it).');
  if (!lang) bad('contentLanguage is required — the two-letter language of the product feed, e.g. "en". It is part of the product\'s address in the Merchant API, not an optional filter.');
  if (!label) bad('feedLabel is required — usually the target country of the feed, e.g. "US". It is part of the product\'s address in the Merchant API, not an optional filter.');
  const plain = `${lang}~${label}~${offer}`;
  const needsEncoding = MC_PRODUCT_SEGMENT_UNSAFE.test(offer) || MC_PRODUCT_SEGMENT_UNSAFE.test(lang) || MC_PRODUCT_SEGMENT_UNSAFE.test(label);
  return { segment: needsEncoding ? b64url(plain) : plain, plain, encoded: needsEncoding };
}

export function mcPrice(v, field = 'price') {
  if (v == null || v === '') return null;
  if (typeof v === 'object') {
    const cur = String(v.currencyCode ?? '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) bad(`${field}.currencyCode must be a three-letter ISO 4217 code, e.g. "USD".`);
    if (v.amountMicros != null && v.amountMicros !== '') {
      const micros = String(v.amountMicros).trim();
      if (!/^-?\d+$/.test(micros)) bad(`${field}.amountMicros must be a whole number of micros (1 USD = 1000000). Pass ${field} as "12.99 USD" if you have a decimal amount.`);
      return { amountMicros: micros, currencyCode: cur };
    }
    if (v.amount != null && v.amount !== '') return { amountMicros: toMicros(v.amount, field), currencyCode: cur };
    bad(`${field} needs an amount — pass either { amountMicros, currencyCode } or the string "12.99 USD".`);
  }
  const s = String(v).trim();
  const m = /^([A-Za-z]{3})\s*([0-9]+(?:\.[0-9]+)?)$/.exec(s) || /^([0-9]+(?:\.[0-9]+)?)\s*([A-Za-z]{3})$/.exec(s);
  if (!m) bad(`${field} "${s}" is not a price Google can read. Pass "12.99 USD" or { amountMicros: "12990000", currencyCode: "USD" } — a bare number is refused because a price with no currency is not a price.`);
  const [amount, cur] = /^[A-Za-z]{3}/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
  return { amountMicros: toMicros(amount, field), currencyCode: cur.toUpperCase() };
}
function toMicros(amount, field) {
  const s = String(amount).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) bad(`${field} amount "${s}" is not a number.`);
  const neg = s.startsWith('-');
  const [whole, frac = ''] = s.replace(/^-/, '').split('.');
  if (frac.length > 6) bad(`${field} amount "${s}" has more than six decimal places, which is finer than micros can express.`);
  return `${neg ? '-' : ''}${whole}${frac.padEnd(6, '0')}`.replace(/^(-?)0+(?=\d)/, '$1');
}

export function mcInventoryMerge(existingAttrs, patchAttrs) {
  const before = (existingAttrs && typeof existingAttrs === 'object') ? existingAttrs : {};
  const patch = (patchAttrs && typeof patchAttrs === 'object') ? patchAttrs : {};
  const merged = { ...before };
  const cleared = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) { delete merged[k]; cleared.push(k); continue; }
    if (v === undefined) continue;
    merged[k] = v;
  }
  const named = new Set(Object.keys(patch));
  const preserved = Object.keys(before).filter(k => !named.has(k));
  return { merged, preserved, cleared };
}

export function mcAvailabilityWarning(kind, value) {
  const v = String(value ?? '').trim();
  if (!v || kind !== 'local') return '';
  const ok = MC_LOCAL_AVAILABILITY_DOC.some(a => a.toLowerCase() === v.toLowerCase());
  return ok ? '' : `availability "${v}" is not one of the four values Google's local inventory data specification publishes (${MC_LOCAL_AVAILABILITY_DOC.join(', ')}), and they must be submitted in English. The API has no enum for this field so Google accepted it, but an unrecognised value will not serve. This is a warning, not a refusal — check it before relying on the write.`;
}

export const MC_INVENTORY_DELAY_NOTE = 'Google states it can take up to 30 minutes for a new or updated inventory entry to appear on the product itself, so a product read straight after this write can still show the old price or availability and be correct. What is reported here is what Google stored on the inventory resource, read back.';

const invKind = (v) => {
  const k = String(v ?? '').trim().toLowerCase();
  if (!MC_INVENTORY_KINDS.includes(k)) bad(`kind must be "local" (per physical store, keyed by storeCode) or "regional" (per Google region, keyed by region). Got "${v ?? ''}".`);
  return k;
};
/** The product's parent resource for inventory calls, with the segment reported. */
export function mcInventoryParent(input) {
  const acct = merchantId(input.merchantCenterId);
  if (!acct) bad('Pass merchantCenterId (from listMerchantAccounts).');
  const seg = mcProductSegment(input);
  return { acct, ...seg, parent: `accounts/${acct}/products/${seg.segment}` };
}

/** Read a product's local and/or regional overrides. An empty list is normal: the product's own values apply. */
export async function getMerchantInventory(m, input = {}) {
  const p = mcInventoryParent(input);
  const wanted = input.kind ? [invKind(input.kind)] : MC_INVENTORY_KINDS;
  const out = {};
  for (const kind of wanted) {
    const res = kind === 'local' ? 'localInventories' : 'regionalInventories';
    const d = await m.call(`/inventories/v1/${p.parent}/${res}`, { params: { pageSize: 250 } });
    out[kind] = (d?.[res] || []).map((r) => ({ key: kind === 'local' ? (r.storeCode || '') : (r.region || ''), name: r.name || '', attributes: (kind === 'local' ? r.localInventoryAttributes : r.regionalInventoryAttributes) || {} }));
  }
  const total = Object.values(out).reduce((n, a) => n + a.length, 0);
  return { merchantCenterId: p.acct, offerId: String(input.offerId || ''), productKey: p.plain, encodedProductKey: p.encoded ? p.segment : '', ...out, count: total,
    note: total ? `${total} inventory override(s) on ${p.plain}. An override REPLACES the product's own price and availability for that store or region.` : `No inventory overrides on ${p.plain}: the product's own price and availability apply everywhere.` };
}

/**
 * Set one store's (local) or region's (regional) override. Only the attributes named are changed:
 * the stored entry is read and merged first, because Google's insert replaces the whole entry.
 * A failed read refuses rather than risk wiping stored fields.
 */
export async function setMerchantInventory(m, input = {}, { beforeWrite } = {}) {
  const p = mcInventoryParent(input);
  const kind = invKind(input.kind);
  const res = kind === 'local' ? 'localInventories' : 'regionalInventories';
  const attrField = kind === 'local' ? 'localInventoryAttributes' : 'regionalInventoryAttributes';
  const key = String((kind === 'local' ? input.storeCode : input.region) ?? '').trim();
  if (!key) bad(kind === 'local' ? 'storeCode is required: the store ID from the merchant\'s Business Profile (Required and Immutable on LocalInventory).' : 'region is required: the Merchant Center region id (Required and Immutable on RegionalInventory).');
  const patch = {};
  const put = (k, v) => { if (v !== undefined) patch[k] = v; };
  put('availability', input.availability === null ? null : (input.availability != null ? String(input.availability).trim() : undefined));
  put('price', input.price === null ? null : (input.price != null ? mcPrice(input.price, 'price') : undefined));
  put('salePrice', input.salePrice === null ? null : (input.salePrice != null ? mcPrice(input.salePrice, 'salePrice') : undefined));
  if (input.salePriceEffectiveDate !== undefined) patch.salePriceEffectiveDate = input.salePriceEffectiveDate;
  if (kind === 'local') {
    put('quantity', input.quantity === null ? null : (input.quantity != null ? String(Math.max(0, Math.trunc(Number(input.quantity) || 0))) : undefined));
    put('pickupMethod', input.pickupMethod === null ? null : (input.pickupMethod != null ? String(input.pickupMethod).trim() : undefined));
    put('pickupSla', input.pickupSla === null ? null : (input.pickupSla != null ? String(input.pickupSla).trim() : undefined));
    put('instoreProductLocation', input.instoreProductLocation === null ? null : (input.instoreProductLocation != null ? String(input.instoreProductLocation).trim() : undefined));
  }
  if (!Object.keys(patch).length) bad(`Nothing to set. Pass at least one of availability, price, salePrice${kind === 'local' ? ', quantity, pickupMethod, pickupSla, instoreProductLocation' : ''}. Pass an explicit null to CLEAR a stored field.`);
  if (kind === 'local' && patch.pickupMethod && String(patch.pickupMethod).toLowerCase() !== 'not supported' && patch.pickupSla === undefined) bad('pickupMethod must be sent together with pickupSla unless it is "not supported". Nothing was written.');
  let existing = null;
  try {
    const cur = await m.call(`/inventories/v1/${p.parent}/${res}`, { params: { pageSize: 250 } });
    existing = (cur?.[res] || []).find((r) => String((kind === 'local' ? r.storeCode : r.region) || '') === key) || null;
  } catch (e) {
    if (e?.status === 404) existing = null;
    else { e.message = `The existing inventory entry for ${kind === 'local' ? 'store' : 'region'} "${key}" could not be read, and Google's insert REPLACES the whole entry, so writing now could wipe fields already set. Nothing was written. Underlying error: ${e.message}`; throw e; }
  }
  const { merged, preserved, cleared } = mcInventoryMerge(existing?.[attrField], patch);
  const body = { ...(kind === 'local' ? { storeCode: key } : { region: key }), [attrField]: merged };
  await writeGate(beforeWrite, `merchant.inventory.${kind}`, { merchantCenterId: p.acct, offerId: String(input.offerId || ''), key });
  const d = await m.call(`/inventories/v1/${p.parent}/${res}:insert`, { method: 'post', body });
  const warn = mcAvailabilityWarning(kind, merged.availability);
  return { merchantCenterId: p.acct, kind, key, offerId: String(input.offerId || ''), productKey: p.plain, encodedProductKey: p.encoded ? p.segment : '', replaced: !!existing, preserved, cleared, attributes: d?.[attrField] || {}, name: d?.name || '', warning: warn,
    note: `${existing ? 'Replaced' : 'Created'} the ${kind} inventory entry for ${kind === 'local' ? 'store' : 'region'} "${key}" on ${p.plain}.${preserved.length ? ` ${preserved.join(', ')} ${preserved.length === 1 ? 'was' : 'were'} read back off the stored entry and re-sent unchanged.` : ''}${cleared.length ? ` Cleared: ${cleared.join(', ')}.` : ''} ${MC_INVENTORY_DELAY_NOTE}${warn ? ` WARNING: ${warn}` : ''}` };
}
