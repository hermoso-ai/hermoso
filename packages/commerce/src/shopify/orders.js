import { fail } from "../internal.js";
import { shopifyGql, shopifyHasScope, SHOPIFY_PCD_FIELDS, SHOPIFY_PCD_REFUSAL, isPcdError } from "./gql.js";

export { shopifyGql, isPcdError, SHOPIFY_PCD_FIELDS, SHOPIFY_PCD_REFUSAL };
export const SHOPIFY_ORDERS_SCOPE = "read_orders";
export const SHOPIFY_CUSTOMERS_SCOPE = "read_customers";

/** Order: “Only the last 60 days’ worth of orders … by default” (read_all_orders lifts it). */
export const SHOPIFY_ORDER_WINDOW_DAYS = 60;
/** One page of the order list (Shopify allows 250; 50 keeps a page readable). */
export const SHOPIFY_ORDER_PAGE_MAX = 50;
/** The report reads 50 orders a request and stops at 2,500 orders, saying so. */
export const SHOPIFY_REPORT_PAGE = 50;
export const SHOPIFY_REPORT_MAX_ORDERS = 2500;
/** Customers per request when paging buyers. */
export const SHOPIFY_BUYER_PAGE = 100;
export const SHOPIFY_FINANCIAL_STATUSES = Object.freeze(["paid", "pending", "authorized", "partially_paid", "partially_refunded", "refunded", "voided", "expired"]);
export const SHOPIFY_ORDER_STATUSES = Object.freeze(["open", "closed", "cancelled", "not_closed"]);
export const SHOPIFY_MARKETING_STATES = Object.freeze(["INVALID", "NOT_SUBSCRIBED", "PENDING", "SUBSCRIBED", "UNSUBSCRIBED"]);

const DAY = 86400_000;
/** Does the stored grant include customers? Unknown → false, so an order read never asks for a field it may not have. */
export const shopifyHasCustomers = (granted) => shopifyHasScope(granted, "customers");

const iso = (v) => { if (v == null || v === '') return null; const s = String(v).trim(); const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };
const allOrders = (granted) => granted != null && /(^|,)\s*read_all_orders\s*(,|$)/.test(String(granted));

/** The period asked for, validated, never stretched or clipped: `{ from, to }` or `{ refusal }`. Default: the last 30 days. */
export function shopifyOrderPeriod(o = {}, { now = Date.now(), granted = null } = {}) {
  const hasDays = o.days != null && o.days !== '';
  if (hasDays && (o.from || o.since)) return { refusal: 'Pass days (the last N days) or from/to dates, not both.' };
  let from, to;
  if (hasDays) {
    const d = Number(o.days);
    if (!Number.isInteger(d) || d < 1) return { refusal: `days must be a whole number of 1 or more (it was ${o.days}).` };
    from = new Date(now - d * DAY).toISOString(); to = new Date(now).toISOString();
  } else {
    from = iso(o.from ?? o.since); to = iso(o.to ?? o.until);
    if (from === undefined) return { refusal: `from “${o.from ?? o.since}” is not a date. Use a date like 2026-10-01.` };
    if (to === undefined) return { refusal: `to “${o.to ?? o.until}” is not a date. Use a date like 2026-10-31.` };
    if (!from) from = new Date(now - 30 * DAY).toISOString();
    if (!to) to = new Date(now).toISOString();
  }
  if (Date.parse(to) <= Date.parse(from)) return { refusal: `The end (${to}) is not after the start (${from}).` };
  if (!allOrders(granted) && Date.parse(from) < now - SHOPIFY_ORDER_WINDOW_DAYS * DAY - 60_000) {
    return { refusal: `Shopify lets an app read the last ${SHOPIFY_ORDER_WINDOW_DAYS} days of orders, and this period starts ${from.slice(0, 10)}. Ask for a period starting on or after ${new Date(now - SHOPIFY_ORDER_WINDOW_DAYS * DAY).toISOString().slice(0, 10)}.` };
  }
  return { from, to };
}

export function shopifyOrderSearch({ from, to, status = '', financialStatus = '', discountCode = '', includeTest = true } = {}) {
  const st = String(status || '').trim().toLowerCase();
  const fs = String(financialStatus || '').trim().toLowerCase();
  if (st && !SHOPIFY_ORDER_STATUSES.includes(st)) fail(`status must be one of ${SHOPIFY_ORDER_STATUSES.join(', ')}.`, 400);
  if (fs && !SHOPIFY_FINANCIAL_STATUSES.includes(fs)) fail(`financialStatus must be one of ${SHOPIFY_FINANCIAL_STATUSES.join(', ')}.`, 400);
  const dc = String(discountCode || '').trim();
  if (/["\\]/.test(dc)) fail('discountCode cannot contain quotes or backslashes.', 400);
  return [from ? `created_at:>='${from}'` : '', to ? `created_at:<'${to}'` : '', st ? `status:${st}` : '', fs ? `financial_status:${fs}` : '', dc ? `discount_code:"${dc}"` : '', includeTest ? '' : 'test:false'].filter(Boolean).join(' ');
}

const MONEY = '{ shopMoney { amount currencyCode } }';
const VISIT = 'source occurredAt landingPage referrerUrl utmParameters { source medium campaign content term }';
const orderFields = ({ customers, full }) => `id name createdAt processedAt cancelledAt test displayFinancialStatus displayFulfillmentStatus currencyCode email
  totalPriceSet ${MONEY} currentTotalPriceSet ${MONEY} totalDiscountsSet ${MONEY} discountCodes sourceName
  customerJourneySummary { ready daysToConversion customerOrderIndex lastVisit { ${VISIT} } ${full ? `firstVisit { ${VISIT} }` : 'firstVisit { utmParameters { source medium campaign } }'} }
  ${customers ? 'customer { id displayName }' : ''}
  ${full ? `subtotalPriceSet ${MONEY} totalRefundedSet ${MONEY} customerAcceptsMarketing lineItems(first: 50) { nodes { title quantity sku variantTitle discountedTotalSet ${MONEY} } pageInfo { hasNextPage } }` : ''}`;

const money = (set) => (set?.shopMoney ? { amount: String(set.shopMoney.amount), currency: set.shopMoney.currencyCode || '' } : null);
const utmOf = (v) => (v?.utmParameters ? { source: v.utmParameters.source || '', medium: v.utmParameters.medium || '', campaign: v.utmParameters.campaign || '', ...(v.utmParameters.content ? { content: v.utmParameters.content } : {}), ...(v.utmParameters.term ? { term: v.utmParameters.term } : {}) } : null);

const withheldHas = (withheld, field) => withheld.some((p) => p.split('.').includes(field));

/** Shopify’s Order → a row. A withheld name/email is null with `withheld: true`. */
export function shopifyOrderRow(o = {}, { withheld = [], full = false } = {}) {
  const j = o.customerJourneySummary || null;
  const nameHidden = withheldHas(withheld, 'displayName') || (withheldHas(withheld, 'customer') && !o.customer);
  const emailHidden = withheldHas(withheld, 'email');
  const row = {
    id: String(o.id || ''), name: o.name || '', createdAt: o.createdAt || null, processedAt: o.processedAt || null,
    cancelled: !!o.cancelledAt, test: o.test === true, financialStatus: o.displayFinancialStatus || null, fulfillmentStatus: o.displayFulfillmentStatus || null,
    total: money(o.totalPriceSet), currentTotal: money(o.currentTotalPriceSet), discounts: money(o.totalDiscountsSet),
    discountCodes: Array.isArray(o.discountCodes) ? o.discountCodes.slice() : [], sourceName: o.sourceName || null,
    attribution: j ? { ready: j.ready === true, lastVisit: j.lastVisit ? { source: j.lastVisit.source || '', utm: utmOf(j.lastVisit), ...(full ? { landingPage: j.lastVisit.landingPage || null, referrerUrl: j.lastVisit.referrerUrl || null, at: j.lastVisit.occurredAt || null } : {}) } : null,
      firstVisit: j.firstVisit ? { ...(full ? { source: j.firstVisit.source || '', landingPage: j.firstVisit.landingPage || null, at: j.firstVisit.occurredAt || null } : {}), utm: utmOf(j.firstVisit) } : null,
      ...(full ? { daysToConversion: j.daysToConversion ?? null, customerOrderIndex: j.customerOrderIndex ?? null } : {}) } : null,
    buyer: { name: nameHidden ? null : (o.customer?.displayName ?? null), email: emailHidden ? null : (o.email ?? null), ...(nameHidden || emailHidden ? { withheld: true } : {}) },
  };
  if (full) {
    row.subtotal = money(o.subtotalPriceSet); row.refunded = money(o.totalRefundedSet);
    if (o.currentSubtotalPriceSet) row.currentSubtotal = money(o.currentSubtotalPriceSet);
    row.acceptsMarketing = o.customerAcceptsMarketing === true;
    row.lineItems = (o.lineItems?.nodes || []).map((l) => ({ title: l.title || '', variant: l.variantTitle || null, sku: l.sku || null, quantity: l.quantity ?? null, total: money(l.discountedTotalSet) }));
    row.moreLineItems = o.lineItems?.pageInfo?.hasNextPage === true;
  }
  return row;
}

export const SHOPIFY_ORDER_ID_DIGITS = 10;
/** An order reference → `{ gid }` and/or `{ name }`: a gid, a long internal id, or the store’s own order number (#1001, 1001-A). */
export function shopifyOrderRef(v) {
  const s = String(v ?? '').trim();
  if (/^gid:\/\/shopify\/Order\/\d+$/.test(s)) return { gid: s };
  if (new RegExp(`^\\d{${SHOPIFY_ORDER_ID_DIGITS},}$`).test(s)) return { gid: `gid://shopify/Order/${s}`, name: `#${s}` };
  if (/^#?\d{1,9}$/.test(s)) return { name: `#${s.replace(/^#/, '')}` };
  if (/^#?[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(s)) return { name: s };
  return null;
}
const sameName = (a, b) => { const k = (x) => String(x || '').trim().toLowerCase().replace(/^#/, ''); return k(a) === k(b) && k(a) !== ''; };
const fmtMoney = (m) => (m ? `${m.amount} ${m.currency}`.trim() : 'unknown');

/** List orders (compact rows, newest first) for a period, or one order in full when `id` is passed. Read-only. */
export async function shopifyListOrders(c, o = {}, { now = Date.now() } = {}) {
  const customers = shopifyHasCustomers(c.granted);
  if (o.id != null && String(o.id).trim() !== '') {
    const ref = shopifyOrderRef(o.id);
    if (!ref) fail(`“${String(o.id).slice(0, 80)}” is not an order. Pass the order number as the store shows it (for example #1001), or its id (gid://shopify/Order/…).`, 400);
    let data = null, withheld = [];
    if (ref.gid) ({ data, withheld } = await shopifyGql(c, `query OneOrder($id: ID!) { order(id: $id) { ${orderFields({ customers, full: true })} } }`, { id: ref.gid }, { top: 'order' }));
    if (!data?.order && ref.name) {
      const found = await shopifyGql(c, `query OrderByName($q: String!) { orders(first: 5, query: $q) { nodes { id name } } }`, { q: `name:${ref.name}` }, { top: 'orders' });
      const hit = (found.data?.orders?.nodes || []).find((n) => sameName(n?.name, ref.name));
      if (hit?.id) ({ data, withheld } = await shopifyGql(c, `query OneOrder($id: ID!) { order(id: $id) { ${orderFields({ customers, full: true })} } }`, { id: hit.id }, { top: 'order' }));
    }
    if (!data?.order) fail(`This store has no order ${ref.name && !ref.gid ? ref.name : ref.gid ? `${ref.gid}${ref.name ? ` or numbered ${ref.name}` : ''}` : String(o.id)} that this token can read (Shopify shows apps the last ${SHOPIFY_ORDER_WINDOW_DAYS} days of orders${allOrders(c.granted) ? ', and this store allows older ones' : ''}).`, 404);
    const order = shopifyOrderRow(data.order, { withheld, full: true });
    return { shop: c.shop, order, withheld: withheld.length > 0,
      note: `${order.name} on ${c.shop}: ${fmtMoney(order.total)}${order.cancelled ? ' (cancelled)' : ''}, ${String(order.financialStatus || '').toLowerCase()}${order.discountCodes.length ? `, code ${order.discountCodes.join(', ')}` : ''}.${withheld.length ? ` ${SHOPIFY_PCD_FIELDS}` : ''}` };
  }
  const per = shopifyOrderPeriod(o, { now, granted: c.granted });
  if (per.refusal) fail(per.refusal, 400);
  const n = Math.max(1, Math.min(SHOPIFY_ORDER_PAGE_MAX, Math.floor(Number(o.limit) || 25)));
  const q = shopifyOrderSearch({ ...per, status: o.status, financialStatus: o.financialStatus, discountCode: o.discountCode, includeTest: o.includeTest !== false });
  const { data, withheld } = await shopifyGql(c, `query ListOrders($n: Int!, $after: String, $q: String) { orders(first: $n, after: $after, query: $q, sortKey: CREATED_AT, reverse: true) { nodes { ${orderFields({ customers, full: false })} } pageInfo { hasNextPage endCursor } } }`,
    { n, after: String(o.cursor || '') || null, q }, { top: 'orders' });
  const orders = (data?.orders?.nodes || []).map((x) => shopifyOrderRow(x, { withheld }));
  const pageInfo = data?.orders?.pageInfo || { hasNextPage: false, endCursor: null };
  const span = `${per.from.slice(0, 10)} to ${per.to.slice(0, 10)}`;
  return { shop: c.shop, from: per.from, to: per.to, query: q, count: orders.length, orders, pageInfo, withheld: withheld.length > 0,
    note: (orders.length ? `${orders.length} order${orders.length === 1 ? '' : 's'} on ${c.shop} from ${span}, newest first${pageInfo.hasNextPage ? '; more on the next page (pass cursor)' : ''}.` : `No orders on ${c.shop} from ${span}${o.status || o.financialStatus || o.discountCode ? ' matching those filters' : ''}.`)
      + (withheld.length ? ` ${SHOPIFY_PCD_FIELDS}` : '') };
}

const keyOf = (s) => String(s || '').trim().toLowerCase();

/** The identifiers that mark a sale as one you track: discount codes and campaign tags, each with where it came from. */
export function shopifyTrackedMarks({ codes = [], campaigns = [], extraCodes = [], extraCampaigns = [] } = {}) {
  const code = new Map(), campaign = new Map();
  for (const x of codes) if (keyOf(x)) code.set(keyOf(x), 'a discount code you track');
  for (const x of extraCodes) if (keyOf(x) && !code.has(keyOf(x))) code.set(keyOf(x), 'named in this request');
  for (const x of campaigns) if (keyOf(x)) campaign.set(keyOf(x), 'a campaign tagged in Shopify ▸ Marketing');
  for (const x of extraCampaigns) if (keyOf(x) && !campaign.has(keyOf(x))) campaign.set(keyOf(x), 'named in this request');
  return { code, campaign };
}

const add = (m, k, cur, amt, extra = {}) => { const r = m.get(k) || { key: k, orders: 0, sales: {}, ...extra }; r.orders++; r.sales[cur] = +(((r.sales[cur] || 0) + amt).toFixed(2)); m.set(k, r); };
const rows = (m) => [...m.values()].sort((a, b) => b.orders - a.orders || a.key.localeCompare(b.key)).map((r) => ({ ...r, sales: Object.fromEntries(Object.entries(r.sales).map(([k, v]) => [k, v.toFixed(2)])) }));
const fmtSales = (s) => Object.entries(s || {}).map(([cur, v]) => `${typeof v === 'number' ? v.toFixed(2) : v} ${cur}`).join(' + ') || '0';

/** Aggregate order rows (from shopifyOrderRow) into the sales report. Pure. Sales are totals after returns; cancelled counted apart; test orders left out unless asked. */
export function shopifySalesAggregate(orders = [], { marks = shopifyTrackedMarks(), includeTest = false } = {}) {
  const t = { orders: 0, cancelled: 0, test: 0, sales: {}, gross: {}, discounts: {} };
  const byCode = new Map(), bySource = new Map(), byMedium = new Map(), byCampaign = new Map(), byShopifySource = new Map();
  const her = { orders: 0, sales: {}, byCode: new Map(), byCampaign: new Map(), list: [] };
  let notReady = 0, noJourney = 0;
  for (const o of orders) {
    if (o.test && !includeTest) { t.test++; continue; }
    if (o.cancelled) { t.cancelled++; continue; }
    const cur = o.currentTotal?.currency || o.total?.currency || '';
    const amt = Number(o.currentTotal?.amount ?? o.total?.amount ?? 0) || 0;
    t.orders++; t.sales[cur] = (t.sales[cur] || 0) + amt;
    t.gross[cur] = (t.gross[cur] || 0) + (Number(o.total?.amount) || 0);
    t.discounts[cur] = (t.discounts[cur] || 0) + (Number(o.discounts?.amount) || 0);
    const codes = o.discountCodes?.length ? o.discountCodes : ['(no code)'];
    for (const dc of codes) add(byCode, dc, cur, amt);
    const a = o.attribution;
    let utm = null;
    if (!a) { noJourney++; add(byShopifySource, '(no visit recorded)', cur, amt); }
    else if (!a.ready) { notReady++; add(byShopifySource, '(not attributed yet)', cur, amt); }
    else { utm = a.lastVisit?.utm || null; add(byShopifySource, a.lastVisit?.source || '(no visit recorded)', cur, amt); }
    add(bySource, utm?.source || '(no UTM)', cur, amt); add(byMedium, utm?.medium || '(no UTM)', cur, amt); add(byCampaign, utm?.campaign || '(no UTM)', cur, amt);
    const why = [];
    for (const dc of o.discountCodes || []) if (marks.code.has(keyOf(dc))) { why.push(`code ${dc} (${marks.code.get(keyOf(dc))})`); add(her.byCode, dc, cur, amt); }
    const camps = [...new Set([a?.lastVisit?.utm?.campaign, a?.firstVisit?.utm?.campaign].filter(Boolean))];
    for (const cp of camps) if (marks.campaign.has(keyOf(cp))) { why.push(`utm_campaign ${cp} (${marks.campaign.get(keyOf(cp))})`); add(her.byCampaign, cp, cur, amt); }
    if (why.length) { her.orders++; her.sales[cur] = (her.sales[cur] || 0) + amt; if (her.list.length < 50) her.list.push({ id: o.id, name: o.name, total: o.currentTotal || o.total, matchedBy: why }); }
  }
  const fix = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.toFixed(2)]));
  return {
    totals: { orders: t.orders, sales: fix(t.sales), gross: fix(t.gross), discounts: fix(t.discounts), cancelledOrders: t.cancelled, testOrdersLeftOut: includeTest ? 0 : t.test },
    byDiscountCode: rows(byCode), byUtmSource: rows(bySource), byUtmMedium: rows(byMedium), byUtmCampaign: rows(byCampaign), byShopifySource: rows(byShopifySource),
    attribution: { model: 'Shopify’s last visit before the order', notAttributedYet: notReady, noVisitRecorded: noJourney },
    tracked: { orders: her.orders, sales: fix(her.sales), byDiscountCode: rows(her.byCode), byUtmCampaign: rows(her.byCampaign), orderList: her.list,
      knownCodes: marks.code.size, knownCampaigns: marks.campaign.size },
  };
}

/** utm_campaign values of Shopify marketing activities whose remoteId starts with `remoteIdPrefix`. A failed read is null, never []. */
export async function shopifyTaggedCampaigns(c, { remoteIdPrefix = '' } = {}) {
  if (!remoteIdPrefix) return [];
  try {
    const d = await c.request('query TaggedActs { marketingActivities(first: 100, sortKey: CREATED_AT, reverse: true) { nodes { isExternal utmParameters { campaign } marketingEvent { remoteId } } } }', {});
    return (d?.marketingActivities?.nodes || []).filter((a) => String(a?.marketingEvent?.remoteId || '').startsWith(remoteIdPrefix) && a?.utmParameters?.campaign).map((a) => a.utmParameters.campaign);
  } catch { return null; }
}

/** Page through a period (2,500 orders at most, said plainly when cut short) and aggregate it. */
export async function shopifySalesReport(c, o = {}, { now = Date.now(), trackedCodes = [], remoteIdPrefix = '' } = {}) {
  const per = shopifyOrderPeriod(o, { now, granted: c.granted });
  if (per.refusal) fail(per.refusal, 400);
  const includeTest = o.includeTest === true;
  const q = shopifyOrderSearch({ ...per, includeTest: true });
  const all = []; let after = null, more = true, withheldAny = false;
  while (more && all.length < SHOPIFY_REPORT_MAX_ORDERS) {
    const { data, withheld } = await shopifyGql(c, `query ReportOrders($n: Int!, $after: String, $q: String) { orders(first: $n, after: $after, query: $q, sortKey: CREATED_AT) { nodes { ${orderFields({ customers: false, full: false })} } pageInfo { hasNextPage endCursor } } }`,
      { n: SHOPIFY_REPORT_PAGE, after, q }, { top: 'orders' });
    if (withheld.length) withheldAny = true;
    for (const x of data?.orders?.nodes || []) all.push(shopifyOrderRow(x, { withheld }));
    more = data?.orders?.pageInfo?.hasNextPage === true; after = data?.orders?.pageInfo?.endCursor || null;
    if (more && !after) break;
  }
  const complete = !more;
  const campaigns = await shopifyTaggedCampaigns(c, { remoteIdPrefix });
  const marks = shopifyTrackedMarks({ codes: trackedCodes, campaigns: campaigns || [], extraCodes: [].concat(o.codes || []), extraCampaigns: [].concat(o.campaigns || []) });
  const agg = shopifySalesAggregate(all, { marks, includeTest });
  const span = `${per.from.slice(0, 10)} to ${per.to.slice(0, 10)}`;
  const top = (list) => list.slice(0, 3).map((r) => `${r.key} ${r.orders} order${r.orders === 1 ? '' : 's'} (${fmtSales(r.sales)})`).join('; ');
  const her = agg.tracked;
  const herLine = !marks.code.size && !marks.campaign.size
    ? `No tracked discount code or campaign tag was given for this store${campaigns === null ? ' (Shopify ▸ Marketing could not be read just now)' : ''}, so no sale is attributed to them.`
    : `Tracked: ${her.orders} order${her.orders === 1 ? '' : 's'} (${fmtSales(her.sales)}) used a tracked code or arrived through a tracked campaign.`;
  const note = [
    `${c.shop}, ${span}: ${agg.totals.orders} order${agg.totals.orders === 1 ? '' : 's'}, ${fmtSales(agg.totals.sales)} in sales after returns${agg.totals.cancelledOrders ? `, plus ${agg.totals.cancelledOrders} cancelled` : ''}${agg.totals.testOrdersLeftOut ? `, ${agg.totals.testOrdersLeftOut} test order${agg.totals.testOrdersLeftOut === 1 ? '' : 's'} left out` : ''}.`,
    complete ? '' : `This covers the first ${all.length} orders of the period only: ask for a shorter period to see all of it.`,
    agg.byDiscountCode.length ? `By discount code: ${top(agg.byDiscountCode)}.` : '',
    agg.byUtmCampaign.length ? `By campaign (last visit before the order): ${top(agg.byUtmCampaign)}.` : '',
    agg.attribution.notAttributedYet ? `${agg.attribution.notAttributedYet} recent order${agg.attribution.notAttributedYet === 1 ? ' is' : 's are'} not attributed by Shopify yet.` : '',
    herLine,
  ].filter(Boolean).join(' ');
  return { shop: c.shop, from: per.from, to: per.to, complete, ordersRead: all.length, ...agg, taggedCampaignsRead: campaigns !== null, withheld: withheldAny, note };
}

export const SHOPIFY_CONSENT_SKIP = Object.freeze({
  NOT_SUBSCRIBED: 'never agreed to marketing email',
  UNSUBSCRIBED: 'unsubscribed from marketing email',
  PENDING: 'has not confirmed their marketing email subscription yet',
  INVALID: 'Shopify marks the email address as invalid',
});
export const shopifyConsentOk = (state) => String(state || '').toUpperCase() === 'SUBSCRIBED';

const BUYER_FIELDS = 'id displayName firstName lastName numberOfOrders amountSpent { amount currencyCode } lastOrder { processedAt } defaultEmailAddress { emailAddress marketingState marketingUpdatedAt }';

export function shopifyBuyerLead(cust = {}, { shop = '', withheld = [] } = {}) {
  const id = String(cust.id || '');
  const num = id.split('/').pop();
  const em = cust.defaultEmailAddress || null;
  const emailHidden = withheld.some((p) => p.includes('defaultEmailAddress') || p.includes('emailAddress'));
  const who = em?.emailAddress || `customer ${num}`;
  if (emailHidden && !em) return { skip: { who, why: 'Shopify has not approved access to customer emails for this app yet', withheld: true } };
  if (!em?.emailAddress) return { skip: { who, why: 'no email address on file' } };
  const state = String(em.marketingState || '').toUpperCase();
  if (!shopifyConsentOk(state)) return { skip: { who, why: SHOPIFY_CONSENT_SKIP[state] || `marketing state ${state || 'unknown'}` } };
  const nameHidden = withheld.some((p) => p.includes('displayName') || p.includes('firstName') || p.includes('lastName'));
  const spent = cust.amountSpent ? `${cust.amountSpent.amount} ${cust.amountSpent.currencyCode}` : '';
  return { lead: {
    email: em.emailAddress,
    ...(nameHidden ? {} : { name: cust.displayName || '', first_name: cust.firstName || '', last_name: cust.lastName || '' }),
    fields: { source: 'shopify', shopify_shop: shop, shopify_customer_id: num, orders_count: String(cust.numberOfOrders ?? ''), total_spent: spent, last_order_date: cust.lastOrder?.processedAt ? String(cust.lastOrder.processedAt).slice(0, 10) : '', marketing_consent_at: em.marketingUpdatedAt ? String(em.marketingUpdatedAt).slice(0, 10) : '' },
  }, nameHidden };
}

/** One page of past buyers (customers with an order; `since` = ordered on or after) as lead rows. Only SUBSCRIBED emails become leads. */
export async function shopifyBuyerPage(c, o = {}) {
  const lim = Math.max(1, Math.min(500, Math.floor(Number(o.limit) || 500)));
  const since = iso(o.since);
  if (since === undefined) fail(`since “${o.since}” is not a date. Use a date like 2026-01-01.`, 400);
  const q = ['orders_count:>0', since ? `order_date:>='${since.slice(0, 10)}'` : ''].filter(Boolean).join(' ');
  const leads = [], skipped = []; let after = String(o.cursor || '') || null, more = true, read = 0, withheldAll = [], namesHidden = false;
  while (more && read < lim) {
    const n = Math.min(SHOPIFY_BUYER_PAGE, lim - read);
    const { data, withheld } = await shopifyGql(c, `query Buyers($n: Int!, $after: String, $q: String) { customers(first: $n, after: $after, query: $q, sortKey: UPDATED_AT, reverse: true) { nodes { ${BUYER_FIELDS} } pageInfo { hasNextPage endCursor } } }`,
      { n, after, q }, { need: 'customers', top: 'customers' });
    withheldAll = withheldAll.concat(withheld);
    const nodes = data?.customers?.nodes || [];
    nodes.forEach((cust, i) => {
      const own = withheld.filter((p) => p.startsWith(`customers.nodes.${i}.`));
      const r = shopifyBuyerLead(cust, { shop: c.shop, withheld: own });
      if (r.lead) { leads.push(r.lead); if (r.nameHidden) namesHidden = true; } else skipped.push(r.skip);
    });
    read += nodes.length;
    more = data?.customers?.pageInfo?.hasNextPage === true; after = data?.customers?.pageInfo?.endCursor || null;
    if (!nodes.length || (more && !after)) break;
  }
  const emailsHidden = skipped.some((s) => s.withheld);
  if (emailsHidden && !leads.length) fail(SHOPIFY_PCD_FIELDS, 403, { protectedData: true, withheld: withheldAll.slice(0, 20) });
  return { leads, skipped, read, nextCursor: more ? after : null, query: q, emailsHidden, namesHidden };
}

/** customers/redact: the ids of lead rows imported from `shop` that belong to the customer Shopify names. */
export function shopifyRedactLeadIds(leads = {}, { shop = '', customerId = '', email = '' } = {}) {
  const cid = String(customerId || '').split('/').pop();
  const em = String(email || '').trim().toLowerCase();
  return Object.values(leads || {}).filter((l) => l?.fields?.shopify_shop === shop && ((cid && String(l.fields.shopify_customer_id || '') === cid) || (em && String(l.email || '').toLowerCase() === em))).map((l) => l.id);
}

/** Orders for a period with the full first and last visit (utm content/term, landing page, referrer). */
export async function shopifyAttributionOrders(c, o = {}, { now = Date.now() } = {}) {
  const per = shopifyOrderPeriod(o, { now, granted: c.granted });
  if (per.refusal) return { refusal: per.refusal };
  const fields = `id name createdAt processedAt cancelledAt test displayFinancialStatus currencyCode email
    totalPriceSet ${MONEY} currentTotalPriceSet ${MONEY} currentSubtotalPriceSet ${MONEY} totalDiscountsSet ${MONEY} discountCodes sourceName
    customerJourneySummary { ready daysToConversion customerOrderIndex lastVisit { ${VISIT} } firstVisit { ${VISIT} } }`;
  const q = shopifyOrderSearch({ ...per, includeTest: true });
  const orders = []; let after = null, more = true, withheldAny = false;
  while (more && orders.length < SHOPIFY_REPORT_MAX_ORDERS) {
    const { data, withheld } = await shopifyGql(c, `query AttributionOrders($n: Int!, $after: String, $q: String) { orders(first: $n, after: $after, query: $q, sortKey: CREATED_AT) { nodes { ${fields} } pageInfo { hasNextPage endCursor } } }`,
      { n: SHOPIFY_REPORT_PAGE, after, q }, { top: 'orders' });
    if (withheld.length) withheldAny = true;
    for (const x of data?.orders?.nodes || []) orders.push(shopifyOrderRow(x, { withheld, full: true }));
    more = data?.orders?.pageInfo?.hasNextPage === true; after = data?.orders?.pageInfo?.endCursor || null;
    if (more && !after) break;
  }
  return { from: per.from, to: per.to, orders, complete: !more, withheld: withheldAny };
}
