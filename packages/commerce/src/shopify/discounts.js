import { fail, writeGate } from '../internal.js';
import { shopifyGql, shopifyUserErrs, shopifyScopeRefusal } from './gql.js';

export const SHOPIFY_DISCOUNT_WRITE_SCOPE = 'write_discounts';
/** percentOff is taken as a person says it (20 = 20% off) and sent as percentOff / 100. */
export const SHOPIFY_PERCENT_MAX = 100;
export const SHOPIFY_DISCOUNT_PAGE_MAX = 50;
/** DiscountStatus, lower-case as the list filter takes it. */
export const SHOPIFY_DISCOUNT_STATUSES = Object.freeze(['active', 'expired', 'scheduled']);

export const shopifyDiscountScopeRefusal = (granted, need = 'write') => shopifyScopeRefusal(granted, need === 'read' ? 'discounts_read' : 'discounts_write', 'created or changed');
const gql = async (c, query, variables, { need = 'write', nothing = 'created or changed' } = {}) => (await shopifyGql(c, query, variables, { need: need === 'read' ? 'discounts_read' : 'discounts_write', nothing })).data;
const userErrs = (p, nothing) => shopifyUserErrs(p, { nothing });

const num = (v) => (v === '' || v == null ? NaN : Number(v));
const isoOrNull = (v) => { if (v == null || v === '') return null; const t = Date.parse(String(v)); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };

export const shopifyDiscountGid = (v) => { const s = String(v ?? '').trim(); return /^gid:\/\/shopify\/Discount(Code)?Node\/\d+$/.test(s) ? s : /^\d+$/.test(s) ? `gid://shopify/DiscountCodeNode/${s}` : ''; };

export function shopifyDiscountPlan(o = {}, { now = Date.now() } = {}) {
  const code = String(o.code ?? '').trim();
  if (!code) return { refusal: 'Pass code: the text customers type at checkout, for example SUMMER20. Nothing was created.' };
  if (/\s/.test(code)) return { refusal: `The code “${code}” contains a space. Customers type the code at checkout, so use letters, numbers or dashes without spaces. Nothing was created.` };
  const hasPct = o.percentOff != null && o.percentOff !== '';
  const hasAmt = o.amountOff != null && o.amountOff !== '';
  if (hasPct === hasAmt) return { refusal: 'Pass exactly one of percentOff (for example 20 for 20% off) or amountOff (a fixed amount in the store’s currency, for example 10). Nothing was created.' };
  let value;
  if (hasPct) {
    const p = num(o.percentOff);
    if (!Number.isFinite(p) || p <= 0 || p > SHOPIFY_PERCENT_MAX) return { refusal: `percentOff must be more than 0 and at most 100 (it was ${o.percentOff}). Nothing was created.` };
    value = { percentage: Number((p / 100).toFixed(6)) };
  } else {
    const a = num(o.amountOff);
    if (!Number.isFinite(a) || a <= 0) return { refusal: `amountOff must be more than 0 (it was ${o.amountOff}). Nothing was created.` };
    value = { discountAmount: { amount: String(a), appliesOnEachItem: o.appliesOnEachItem === true } };
  }
  const hasSub = o.minSubtotal != null && o.minSubtotal !== '';
  const hasQty = o.minQuantity != null && o.minQuantity !== '';
  if (hasSub && hasQty) return { refusal: 'Pass a minimum purchase amount (minSubtotal) or a minimum number of items (minQuantity), not both: Shopify takes one or the other. Nothing was created.' };
  let minimumRequirement;
  if (hasSub) { const s = num(o.minSubtotal); if (!Number.isFinite(s) || s <= 0) return { refusal: `minSubtotal must be more than 0 (it was ${o.minSubtotal}). Nothing was created.` }; minimumRequirement = { subtotal: { greaterThanOrEqualToSubtotal: String(s) } }; }
  if (hasQty) { const q = num(o.minQuantity); if (!Number.isInteger(q) || q <= 0) return { refusal: `minQuantity must be a whole number above 0 (it was ${o.minQuantity}). Nothing was created.` }; minimumRequirement = { quantity: { greaterThanOrEqualToQuantity: String(q) } }; }
  const startsAt = o.startsAt == null || o.startsAt === '' ? new Date(now).toISOString() : isoOrNull(o.startsAt);
  if (startsAt === undefined) return { refusal: `startsAt “${o.startsAt}” is not a date. Use a date like 2026-12-01 or 2026-12-01T09:00:00-05:00. Nothing was created.` };
  const endsAt = isoOrNull(o.endsAt);
  if (endsAt === undefined) return { refusal: `endsAt “${o.endsAt}” is not a date. Use a date like 2026-12-31 or 2026-12-31T23:59:00-05:00. Nothing was created.` };
  if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) return { refusal: `endsAt (${endsAt}) is not after startsAt (${startsAt}), so the code would never work. Nothing was created.` };
  if (endsAt && Date.parse(endsAt) <= now) return { refusal: `endsAt (${endsAt}) is already in the past, so the code would never work. Nothing was created.` };
  let usageLimit = null;
  if (o.usageLimit != null && o.usageLimit !== '') { const u = num(o.usageLimit); if (!Number.isInteger(u) || u <= 0) return { refusal: `usageLimit must be a whole number above 0, the total number of times the code can be used (it was ${o.usageLimit}). Leave it out for no limit. Nothing was created.` }; usageLimit = u; }
  const title = String(o.title ?? '').trim() || code;
  const idsOf = (v, kind) => { const list = Array.isArray(v) ? v : v == null || v === '' ? [] : [v]; const out = []; for (const x of list) { const m = String(x ?? '').trim().match(new RegExp(`^(?:gid://shopify/${kind}/)?(\\d+)$`)); if (!m) return null; out.push(`gid://shopify/${kind}/${m[1]}`); } return out; };
  const productGids = idsOf(o.productIds, 'Product'), variantGids = idsOf(o.variantIds, 'ProductVariant');
  if (!productGids || !variantGids) return { refusal: 'productIds / variantIds are Shopify product and variant ids (numbers or gid://shopify/… ids). Nothing was created.' };
  const items = productGids.length || variantGids.length ? { products: { ...(productGids.length ? { productsToAdd: productGids } : {}), ...(variantGids.length ? { productVariantsToAdd: variantGids } : {}) } } : { all: true };
  const input = {
    title, code, startsAt, endsAt: endsAt || null,
    context: { all: 'ALL' },
    customerGets: { value, items },
    usageLimit,
    appliesOncePerCustomer: o.oncePerCustomer === true,
    ...(minimumRequirement ? { minimumRequirement } : {}),
  };
  return { input };
}

export async function shopifyShopTimezone(c) {
  if (c && typeof c._tz === 'string') return c._tz;
  let tz = '';
  try { const d = await c.request('query ShopTimezone { shop { ianaTimezone } }', {}); tz = String(d?.shop?.ianaTimezone || ''); } catch { tz = ''; }
  try { if (tz) new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { tz = ''; }
  if (c) c._tz = tz;
  return tz;
}

export function shopifyWhen(isoTime, tz = '') {
  if (isoTime == null || isoTime === '') return '';
  const t = Date.parse(String(isoTime));
  if (!Number.isFinite(t)) return String(isoTime);
  const fmt = (zone) => new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(t));
  try { return fmt(tz || 'UTC'); } catch { return fmt('UTC'); }
}
const plural = (n, one, many = one + 's') => `${n} ${Number(n) === 1 ? one : many}`;

export function shopifyDiscountSentence(d = {}, { tz = '', preview = false } = {}) {
  const v = d.value || {};
  const off = v.percentage != null ? `${+(v.percentage * 100).toFixed(4)}% off` : v.amount ? `${v.amount.amount} ${v.amount.currencyCode || ''} off${v.appliesOnEachItem ? ' each item' : ''}`.replace(/\s+off/, ' off') : (d.summary || `a ${shopifyDiscountKindLabel(d.kind)} discount`);
  const min = d.minimum?.subtotal ? `, on orders of ${d.minimum.subtotal.amount} ${d.minimum.subtotal.currencyCode || ''} or more`.replace(/\s+or more/, ' or more') : d.minimum?.quantity ? `, when buying ${d.minimum.quantity} or more items` : '';
  const when = `${d.startsAt ? `from ${shopifyWhen(d.startsAt, tz)}` : ''}${d.endsAt ? ` until ${shopifyWhen(d.endsAt, tz)}` : ', no end date'}`;
  const lim = `${d.usageLimit ? `, ${plural(d.usageLimit, 'use')} in total` : ''}${d.oncePerCustomer ? ', once per customer' : ''}`;
  const tail = preview ? '' : ` Status ${d.status || 'not reported by Shopify'}${d.usageCount != null ? `, used ${plural(d.usageCount, 'time')}` : ''}.`;
  return `${shopifyDiscountName(d)}: ${off}${min}, ${when}${lim}.${tail}`;
}

const CODE_COMMON = `title status startsAt endsAt usageLimit appliesOncePerCustomer asyncUsageCount createdAt codes(first: 1) { nodes { code } }`;
const MIN_REQ = `minimumRequirement { ... on DiscountMinimumSubtotal { greaterThanOrEqualToSubtotal { amount currencyCode } } ... on DiscountMinimumQuantity { greaterThanOrEqualToQuantity } }`;
export const SHOPIFY_DISCOUNT_SELECTION = `__typename
  ... on DiscountCodeBasic { ${CODE_COMMON} summary
    customerGets { value { ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount currencyCode } appliesOnEachItem } } }
    ${MIN_REQ} }
  ... on DiscountCodeBxgy { ${CODE_COMMON} summary }
  ... on DiscountCodeFreeShipping { ${CODE_COMMON} summary ${MIN_REQ} }
  ... on DiscountCodeApp { ${CODE_COMMON} appDiscountType { title } }`;
export const SHOPIFY_DISCOUNT_KINDS = Object.freeze({ DiscountCodeBasic: 'amount off', DiscountCodeBxgy: 'buy X get Y', DiscountCodeFreeShipping: 'free shipping', DiscountCodeApp: 'app' });

export const shopifyDiscountKindLabel = (kind) => SHOPIFY_DISCOUNT_KINDS[kind] || (kind ? `${String(kind).replace(/^Discount/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()} (Shopify type ${kind})` : 'unknown');

export const shopifyDiscountName = (d = {}) => d.code || d.title || `a ${shopifyDiscountKindLabel(d.kind)} discount with no code Shopify returned`;

export function shopifyDiscountRow(id, d = {}) {
  d = d || {};
  const v = d.customerGets?.value || {};
  const m = d.minimumRequirement || {};
  const kind = d.__typename || 'unknown';
  const app = d.appDiscountType?.title ? String(d.appDiscountType.title) : '';
  return {
    id: String(id || ''), kind, kindLabel: shopifyDiscountKindLabel(kind), code: d.codes?.nodes?.[0]?.code || '', title: d.title || '', status: d.status || '',
    summary: d.summary || (kind === 'DiscountCodeApp' ? `${app || 'a discount'} made by an app` : ''), startsAt: d.startsAt || null, endsAt: d.endsAt || null, usageLimit: d.usageLimit ?? null, oncePerCustomer: d.appliesOncePerCustomer === true,
    usageCount: d.asyncUsageCount ?? null,
    value: v.percentage != null ? { percentage: v.percentage } : v.amount ? { amount: v.amount, appliesOnEachItem: v.appliesOnEachItem === true } : null,
    minimum: m.greaterThanOrEqualToSubtotal ? { subtotal: m.greaterThanOrEqualToSubtotal } : m.greaterThanOrEqualToQuantity != null ? { quantity: Number(m.greaterThanOrEqualToQuantity) } : null,
  };
}

export function shopifyDiscountLine(r = {}, tz = '') {
  const used = r.usageCount != null ? ` · used ${r.usageLimit ? `${r.usageCount} of ${plural(r.usageLimit, 'time')}` : plural(r.usageCount, 'time')}` : '';
  const what = r.summary || (r.kind && r.kind !== 'DiscountCodeBasic' ? `${r.kindLabel || shopifyDiscountKindLabel(r.kind)} discount` : '');
  return `• ${shopifyDiscountName(r)} · ${r.status || 'status not reported by Shopify'}${what ? ` · ${what}` : ''}${used}${r.endsAt ? ` · ends ${shopifyWhen(r.endsAt, tz)}` : ''}${r.id ? ` (${r.id})` : ''}`;
}

export async function shopifyGetDiscount(c, { id = '', code = '' } = {}) {
  const gid = shopifyDiscountGid(id);
  const want = String(code || '').trim();
  if (!gid && !want) fail('Pass id (a discount node id) or code (the text customers type). Nothing was changed.', 400);
  if (gid) {
    const d = await gql(c, `query OneDiscount($id: ID!) { discountNode(id: $id) { id discount { ${SHOPIFY_DISCOUNT_SELECTION} } } }`, { id: gid }, { need: 'read', nothing: 'changed' });
    const n = d?.discountNode;
    if (!n?.id) fail(`This store has no discount ${gid}. Listing the store’s discount codes shows the ones it has. Nothing was changed.`, 404);
    return shopifyDiscountRow(n.id, n.discount);
  }
  const d = await gql(c, `query FindDiscount($q: String!) { discountNodes(first: 10, query: $q) { nodes { id discount { ${SHOPIFY_DISCOUNT_SELECTION} } } } }`, { q: `method:code code:${JSON.stringify(want)}` }, { need: 'read', nothing: 'changed' });
  const rows = (d?.discountNodes?.nodes || []).map((n) => shopifyDiscountRow(n.id, n.discount));
  const hit = rows.find((r) => r.code.toLowerCase() === want.toLowerCase());
  if (!hit) fail(`This store has no discount code “${want}”. Listing the store’s discount codes shows the ones it has. Nothing was changed.`, 404);
  return hit;
}

export async function shopifyListDiscounts(c, { status = '', search = '', limit = 25, cursor = '' } = {}) {
  const st = String(status || '').trim().toLowerCase();
  if (st && !SHOPIFY_DISCOUNT_STATUSES.includes(st)) fail(`status must be one of ${SHOPIFY_DISCOUNT_STATUSES.join(', ')}.`, 400);
  const n = Math.max(1, Math.min(SHOPIFY_DISCOUNT_PAGE_MAX, Math.floor(Number(limit) || 25)));
  const q = ['method:code', st ? `status:${st}` : '', String(search || '').trim() ? `title:${JSON.stringify(String(search).trim())}` : ''].filter(Boolean).join(' ');
  const d = await gql(c, `query ListDiscounts($n: Int!, $after: String, $q: String) { discountNodes(first: $n, after: $after, query: $q, sortKey: ID, reverse: true) { nodes { id discount { ${SHOPIFY_DISCOUNT_SELECTION} } } pageInfo { hasNextPage endCursor } } }`,
    { n, after: String(cursor || '') || null, q }, { need: 'read', nothing: 'changed' });
  const tz = await shopifyShopTimezone(c);
  const codes = (d?.discountNodes?.nodes || []).map((x) => { const r = shopifyDiscountRow(x.id, x.discount); return { ...r, line: shopifyDiscountLine(r, tz) }; });
  const pageInfo = d?.discountNodes?.pageInfo || {};
  const asked = String(search || '').trim();
  return { shop: c.shop, count: codes.length, codes, pageInfo, timezone: tz || 'UTC',
    note: codes.length ? `${plural(codes.length, 'discount code')} on ${c.shop}${st ? ` (${st})` : ''}${asked ? ` matching “${asked}”` : ''}${pageInfo.hasNextPage ? '; more on the next page (pass cursor)' : ''}. Times are in the store’s time zone${tz ? '' : ' (Shopify did not say which, so they are in UTC)'}. Usage counts are updated by Shopify in the background and can lag a few minutes behind.`
      : asked ? `No discount code matches “${asked}” on ${c.shop}${st ? ` with status ${st}` : ''}.` : `No discount codes on ${c.shop}${st ? ` with status ${st}` : ''}.` };
}

export async function shopifyCreateDiscount(c, opts = {}, { now = Date.now(), beforeWrite = () => {} } = {}) {
  const plan = shopifyDiscountPlan(opts, { now });
  if (plan.refusal) fail(plan.refusal, 400);
  const i = plan.input;
  const tz = await shopifyShopTimezone(c);
  const preview = shopifyDiscountSentence({ code: i.code, title: i.title,
    value: i.customerGets.value.percentage != null ? { percentage: i.customerGets.value.percentage } : { amount: { amount: i.customerGets.value.discountAmount.amount, currencyCode: 'in the store’s currency' }, appliesOnEachItem: i.customerGets.value.discountAmount.appliesOnEachItem },
    minimum: i.minimumRequirement?.subtotal ? { subtotal: { amount: i.minimumRequirement.subtotal.greaterThanOrEqualToSubtotal, currencyCode: 'in the store’s currency' } } : i.minimumRequirement?.quantity ? { quantity: Number(i.minimumRequirement.quantity.greaterThanOrEqualToQuantity) } : null,
    startsAt: i.startsAt, endsAt: i.endsAt, usageLimit: i.usageLimit, oncePerCustomer: i.appliesOncePerCustomer }, { tz, preview: true });
  if (opts.confirm !== true) {
    return { needsConfirm: true, created: false, shop: c.shop, plan: i,
      note: `This creates a live discount code on ${c.shop}, for every customer on every product: ${preview} Customers can use it at checkout from the start time, and every use is money off the store’s sales. Show the user this and call again with confirm:true only once they agree. Nothing was created.` };
  }
  const pre = shopifyDiscountScopeRefusal(c.granted, 'write');
  if (pre) fail(pre, 403, { reapprove: true, scope: SHOPIFY_DISCOUNT_WRITE_SCOPE });
  await writeGate(beforeWrite, 'shopify.discount.create', { shop: c.shop, code: i.code });
  const d = await gql(c, `mutation CreateCode($basicCodeDiscount: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $basicCodeDiscount) { codeDiscountNode { id } userErrors { code field message } } }`, { basicCodeDiscount: i }, { nothing: 'created' });
  userErrs(d?.discountCodeBasicCreate, 'created');
  const id = d?.discountCodeBasicCreate?.codeDiscountNode?.id;
  if (!id) fail(`Shopify answered but returned no discount, so whether “${i.code}” exists is not known. List the store’s discount codes before trying again, so the code is not made twice.`, 502);
  let row = null;
  try { row = await shopifyGetDiscount(c, { id }); } catch { row = null; }
  return { created: true, shop: c.shop, id, discount: row, verified: !!row,
    note: row ? `Created on ${c.shop}. ${shopifyDiscountSentence(row, { tz })}` : `Shopify created discount ${id} for “${i.code}”, but reading it back failed, so its stored details are not confirmed. Listing the store’s discount codes shows it.` };
}

export async function shopifyDisableDiscount(c, { id = '', code = '', confirm = false } = {}, { beforeWrite = () => {} } = {}) {
  const cur = await shopifyGetDiscount(c, { id, code });
  const tz = await shopifyShopTimezone(c);
  if (cur.kind !== 'DiscountCodeBasic' && !cur.code) fail(`Discount ${cur.id} is not a basic discount code. Disable it in Shopify admin under Discounts. Nothing was changed.`, 400);
  if (cur.status === 'EXPIRED') return { disabled: false, alreadyInactive: true, shop: c.shop, discount: cur, note: `“${cur.code || cur.title}” is already not usable (status EXPIRED${cur.endsAt ? `, ended ${shopifyWhen(cur.endsAt, tz)}` : ''}). Nothing was changed.` };
  if (confirm !== true) {
    return { needsConfirm: true, disabled: false, shop: c.shop, discount: cur,
      note: `This stops “${cur.code || cur.title}” working at checkout on ${c.shop} for every customer, now. ${shopifyDiscountSentence(cur, { tz })} It can be switched back on later in Shopify admin under Discounts. Show the user this and call again with confirm:true only once they agree. Nothing was changed.` };
  }
  await writeGate(beforeWrite, 'shopify.discount.disable', { shop: c.shop, id: cur.id });
  const d = await gql(c, `mutation DisableCode($id: ID!) { discountCodeDeactivate(id: $id) { codeDiscountNode { id codeDiscount { ... on DiscountCodeBasic { status endsAt } } } userErrors { code field message } } }`, { id: cur.id }, { nothing: 'changed' });
  userErrs(d?.discountCodeDeactivate, 'changed');
  let row = null;
  try { row = await shopifyGetDiscount(c, { id: cur.id }); } catch { row = null; }
  const off = row ? row.status === 'EXPIRED' : null;
  return { disabled: off === true, verified: off, shop: c.shop, discount: row || cur,
    note: off === true ? `Disabled “${cur.code || cur.title}” on ${c.shop}: Shopify now reports it EXPIRED${row.endsAt ? ` (ended ${shopifyWhen(row.endsAt, tz)})` : ''}, so it no longer works at checkout.`
      : off === false ? `Shopify accepted the change, but “${cur.code || cur.title}” still reads ${row.status}. Check it in Shopify admin under Discounts.`
        : `Shopify accepted the change, but reading “${cur.code || cur.title}” back failed, so whether it is off is not confirmed. Listing the store’s discount codes shows its status.` };
}
