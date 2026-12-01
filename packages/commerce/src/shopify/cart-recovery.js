
const str = (v) => (v == null ? '' : String(v));
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export const CART_TOPICS = Object.freeze(['checkouts/create', 'checkouts/update', 'orders/create']);
export const CART_TOPIC_ENUM = Object.freeze({ 'checkouts/create': 'CHECKOUTS_CREATE', 'checkouts/update': 'CHECKOUTS_UPDATE', 'orders/create': 'ORDERS_CREATE' });
export const CART_SCOPE = 'read_orders';
/** sequence: hand the buyer to your follow-up sender; alert: notify your own systems; both. */
export const CART_ACTIONS = Object.freeze(['sequence', 'alert', 'both']);
export const CART_CONSENT = Object.freeze(['marketing', 'any']);
export const CART_LIMITS = Object.freeze({
  delayDefault: 60,
  delayMin: 1,
  delayMax: 7 * 24 * 60,
  attributionDefault: 7,
  attributionMax: 30,
  keep: 2000,
  keepDays: 90,
  mergeFieldMax: 500,
  claimStaleMs: 15 * 60_000,
  readRetries: 3,
});

export const CART_STATUSES = Object.freeze({
  waiting: 'idle timer running',
  firing: 'recovery being sent',
  sent: 'recovery sent, no order yet',
  recovered: 'ordered after the recovery went out',
  completed: 'ordered before any recovery was needed',
  no_contact: 'abandoned with no contact that may be used',
  skipped: 'abandoned, recovery not sent (see why)',
  failed: 'abandoned, recovery could not be sent (see why)',
});
const FINAL_UNFIRED = new Set(['no_contact', 'skipped', 'failed']);

export const defaultCartSettings = () => ({ enabled: false, delayMinutes: CART_LIMITS.delayDefault, action: 'sequence', sequence: '', discountCode: '', consent: 'marketing', minTotal: 0, attributionDays: CART_LIMITS.attributionDefault, listConfirmed: false });
const fail = (error) => ({ ok: false, error });

/** Lay `input` over `prev` → `{ ok, settings, changed[] }` or `{ ok:false, error }`. Unknown values are refused by name. */
export function normCartSettings(input = {}, prev = null) {
  const cur = { ...defaultCartSettings(), ...(prev || {}) };
  const out = { ...cur }; const changed = [];
  const set = (k, v) => { if (out[k] !== v) changed.push(k); out[k] = v; };
  const i = input && typeof input === 'object' ? input : {};
  if (i.enabled !== undefined) { if (typeof i.enabled !== 'boolean') return fail('enabled is true or false.'); set('enabled', i.enabled); }
  const d = i.delayMinutes ?? i.delay ?? (i.delayHours != null ? num(i.delayHours) * 60 : undefined);
  if (d !== undefined) {
    const m = Math.round(Number(d));
    if (!Number.isFinite(m) || m < CART_LIMITS.delayMin || m > CART_LIMITS.delayMax) return fail(`delayMinutes is how long a checkout sits idle before the recovery fires: ${CART_LIMITS.delayMin} to ${CART_LIMITS.delayMax} (a week).`);
    set('delayMinutes', m);
  }
  if (i.action !== undefined) { const a = str(i.action).trim().toLowerCase(); if (!CART_ACTIONS.includes(a)) return fail(`action is one of ${CART_ACTIONS.join(', ')}: sequence hands the buyer to your follow-up sender, alert sends a checkout_abandoned event to your alert handler, both does both.`); set('action', a); }
  if (i.sequence !== undefined || i.sequenceId !== undefined) set('sequence', str(i.sequence ?? i.sequenceId).trim().slice(0, 80));
  if (i.discountCode !== undefined) { const c = str(i.discountCode).trim(); if (c && !/^[\w\-.]{1,64}$/.test(c)) return fail('discountCode is the store\'s own discount code as typed at checkout (letters, digits, - _ .), up to 64 characters; "" removes it.'); set('discountCode', c); }
  if (i.consent !== undefined) { const c = str(i.consent).trim().toLowerCase(); if (!CART_CONSENT.includes(c)) return fail('consent is marketing (use an email or phone only when Shopify says the buyer accepts marketing on it) or any (use whatever contact the checkout carries).'); set('consent', c); }
  if (i.minTotal !== undefined) { const m = Number(i.minTotal); if (!Number.isFinite(m) || m < 0) return fail('minTotal is a cart total below which no recovery fires (0 = every cart).'); set('minTotal', Math.round(m * 100) / 100); }
  if (i.attributionDays !== undefined) { const a = Math.round(Number(i.attributionDays)); if (!Number.isFinite(a) || a < 1 || a > CART_LIMITS.attributionMax) return fail(`attributionDays is 1 to ${CART_LIMITS.attributionMax}: how long after a recovery an order by the same buyer counts as recovered.`); set('attributionDays', a); }
  if (i.listConfirmed !== undefined) set('listConfirmed', i.listConfirmed === true);
  if (out.enabled && (out.action === 'sequence' || out.action === 'both') && !out.sequence) return fail('A recovery that hands buyers to a follow-up needs sequence: the id your sender uses for that follow-up (a template, a flow, a list). Or set action:"alert" to only notify your own systems.');
  return { ok: true, settings: out, changed };
}
export const wantsSequence = (s) => s?.action === 'sequence' || s?.action === 'both';
export const wantsAlert = (s) => s?.action === 'alert' || s?.action === 'both';

const ms = (v) => { const t = Date.parse(str(v)); return Number.isFinite(t) ? t : 0; };
const subscribed = (c) => str(c?.state).toLowerCase() === 'subscribed';
const money2 = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const cleanEmail = (v) => { const s = str(v).trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 254 ? s : ''; };
const cleanPhone = (v) => { const s = str(v).trim(); const d = s.replace(/[^\d+]/g, ''); return /^\+?\d{7,15}$/.test(d) ? d : ''; };
const variantNum = (v) => { const m = /(\d+)\s*$/.exec(str(v)); return m ? m[1] : ''; };

/** A checkouts/create or checkouts/update webhook body → the fields recovery needs, or null when it names no checkout. Nothing the buyer or store wrote is cut. */
export function checkoutFromPayload(p) {
  if (!p || typeof p !== 'object') return null;
  const token = str(p.token).trim();
  if (!token) return null;
  const cust = p.customer && typeof p.customer === 'object' ? p.customer : {};
  const email = cleanEmail(p.email || cust.email);
  const smsPhone = cleanPhone(p.sms_marketing_phone);
  const phone = smsPhone || cleanPhone(p.phone || cust.phone || p.shipping_address?.phone || p.billing_address?.phone);
  const items = (Array.isArray(p.line_items) ? p.line_items : []).map((l) => ({
    title: str(l?.title || l?.name).trim(), variant: str(l?.variant_title).trim(),
    quantity: Math.max(1, Math.round(num(l?.quantity)) || 1), price: money2(l?.price), variantId: variantNum(l?.variant_id),
  })).filter((l) => l.title || l.variantId);
  return {
    token, id: str(p.id || '').replace(/\D/g, '') || '', cartToken: str(p.cart_token).trim(),
    email, phone,
    emailConsent: p.buyer_accepts_marketing === true || subscribed(cust.email_marketing_consent) || cust.accepts_marketing === true,
    smsConsent: p.buyer_accepts_sms_marketing === true || subscribed(cust.sms_marketing_consent),
    customerId: variantNum(cust.id || cust.admin_graphql_api_id),
    firstName: str(cust.first_name || p.billing_address?.first_name || p.shipping_address?.first_name).trim(),
    lastName: str(cust.last_name || p.billing_address?.last_name || p.shipping_address?.last_name).trim(),
    items, total: money2(p.total_price), currency: str(p.presentment_currency || p.currency).toUpperCase().slice(0, 3),
    url: /^https:\/\//i.test(str(p.abandoned_checkout_url)) ? str(p.abandoned_checkout_url) : '',
    createdAt: ms(p.created_at), updatedAt: ms(p.updated_at), completedAt: ms(p.completed_at), closedAt: ms(p.closed_at),
  };
}

/**
 * A node from the Admin GraphQL `abandonedCheckouts` query (see ABANDONED_CHECKOUT_FIELDS) → the
 * same shape checkoutFromPayload returns, so polling and webhooks feed the same records. The
 * checkout's numeric id stands in for the webhook token.
 */
export function checkoutFromGraphql(n) {
  if (!n || typeof n !== 'object') return null;
  const id = variantNum(n.id);
  if (!id) return null;
  const cust = n.customer || {};
  const em = cust.defaultEmailAddress || {};
  const ph = cust.defaultPhoneNumber || {};
  const items = (n.lineItems?.nodes || []).map((l) => ({
    title: str(l?.title).trim(), variant: str(l?.variantTitle || l?.variant?.title).trim(),
    quantity: Math.max(1, Math.round(num(l?.quantity)) || 1),
    price: money2(l?.originalUnitPriceSet?.shopMoney?.amount), variantId: variantNum(l?.variant?.id),
  })).filter((l) => l.title || l.variantId);
  const total = n.totalPriceSet?.presentmentMoney || n.totalPriceSet?.shopMoney || {};
  return {
    token: id, id, cartToken: '',
    email: cleanEmail(em.emailAddress), phone: cleanPhone(ph.phoneNumber),
    emailConsent: str(em.marketingState).toUpperCase() === 'SUBSCRIBED',
    smsConsent: str(ph.smsMarketingConsent?.state || ph.marketingState).toUpperCase() === 'SUBSCRIBED',
    customerId: variantNum(cust.id), firstName: str(cust.firstName).trim(), lastName: str(cust.lastName).trim(),
    items, total: money2(total.amount), currency: str(total.currencyCode).toUpperCase().slice(0, 3),
    url: /^https:\/\//i.test(str(n.abandonedCheckoutUrl)) ? str(n.abandonedCheckoutUrl) : '',
    createdAt: ms(n.createdAt), updatedAt: ms(n.updatedAt), completedAt: ms(n.completedAt), closedAt: 0,
  };
}
/** The selection checkoutFromGraphql reads. */
export const ABANDONED_CHECKOUT_FIELDS = `id abandonedCheckoutUrl createdAt updatedAt completedAt
  totalPriceSet { shopMoney { amount currencyCode } presentmentMoney { amount currencyCode } }
  lineItems(first: 100) { nodes { title quantity variantTitle variant { id title } originalUnitPriceSet { shopMoney { amount currencyCode } } } }
  customer { id firstName lastName defaultEmailAddress { emailAddress marketingState } defaultPhoneNumber { phoneNumber smsMarketingConsent { state } } }`;
/** An orders/create webhook body → what matching needs. */
export function orderFromPayload(p) {
  if (!p || typeof p !== 'object') return null;
  const id = str(p.id || '').replace(/\D/g, '') || variantNum(p.admin_graphql_api_id);
  if (!id) return null;
  return {
    id, name: str(p.name).trim(), checkoutToken: str(p.checkout_token).trim(), cartToken: str(p.cart_token).trim(),
    email: cleanEmail(p.email || p.contact_email || p.customer?.email), phone: cleanPhone(p.phone || p.customer?.phone),
    customerId: variantNum(p.customer?.id), total: money2(p.total_price ?? p.current_total_price), currency: str(p.currency || p.presentment_currency).toUpperCase().slice(0, 3),
    createdAt: ms(p.created_at) || 0, test: p.test === true,
  };
}

/** The store's cart permalink for these items (/cart/<variant id>:<quantity>,…), or '' when a line has no variant. */
export function cartPermalink(shop, items, discountCode = '') {
  const host = str(shop).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(host)) return '';
  const lines = Array.isArray(items) ? items : [];
  if (!lines.length || lines.some((l) => !l.variantId)) return '';
  const base = `https://${host}/cart/${lines.map((l) => `${l.variantId}:${l.quantity || 1}`).join(',')}`;
  return discountCode ? `${base}?discount=${encodeURIComponent(discountCode)}` : base;
}
export const withDiscount = (url, code) => (!url || !code ? url : `${url}${url.includes('?') ? '&' : '?'}discount=${encodeURIComponent(code)}`);
export function formatMoney(amount, currency) {
  const a = Number(amount); if (!Number.isFinite(a)) return '';
  try { if (/^[A-Z]{3}$/.test(currency)) return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(a); } catch {}
  return `${a.toFixed(2)}${currency ? ` ${currency}` : ''}`;
}
export function itemsLine(items, max = 480) {
  const s = (Array.isArray(items) ? items : []).map((l) => `${l.title}${l.variant && !/^default title$/i.test(l.variant) ? ` (${l.variant})` : ''}${l.quantity > 1 ? ` x${l.quantity}` : ''}`).join(', ');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const fits = (u) => (u && u.length <= CART_LIMITS.mergeFieldMax ? u : '');
/** The cart as merge fields (each ≤ 500 characters). A link that would not fit is never cut: the next link is tried, else the field is left out. */
export function cartMergeFields(rec, settings, shop) {
  const link = fits(rec.url) || fits(cartPermalink(shop, rec.items));
  const f = { greeting_name: rec.firstName || 'there', cart_url: link, cart_items: itemsLine(rec.items), cart_total: formatMoney(rec.total, rec.currency), cart_item_count: String((rec.items || []).reduce((n, l) => n + (l.quantity || 1), 0)), shopify_checkout: rec.token };
  if (settings?.discountCode) { f.discount_code = settings.discountCode; f.discount_url = fits(withDiscount(rec.url, settings.discountCode)) || fits(cartPermalink(shop, rec.items, settings.discountCode)); }
  for (const k of Object.keys(f)) if (!f[k]) delete f[k];
  return f;
}
export const CART_MERGE_FIELDS = Object.freeze(['greeting_name', 'cart_url', 'cart_items', 'cart_total', 'cart_item_count', 'discount_code', 'discount_url', 'first_name']);

/** Which contact recovery may use under the consent rule → `{ ok, email, phone }` or `{ ok:false, why }`. */
export function recoveryContact(rec, settings) {
  const any = settings?.consent === 'any';
  const email = rec.email && (any || rec.emailConsent) ? rec.email : '';
  const phone = rec.phone && (any || rec.smsConsent) ? rec.phone : '';
  if (email || phone) return { ok: true, email, phone };
  if (!rec.email && !rec.phone) return { ok: false, why: 'the checkout has no email or phone (the buyer left before typing one)' };
  return { ok: false, why: 'the buyer did not accept email or SMS marketing in Shopify (consent: "any" would use the contact anyway)' };
}

export const recordsShape = (v) => ({ checkouts: v?.checkouts && typeof v.checkouts === 'object' && !Array.isArray(v.checkouts) ? v.checkouts : {} });

/** A checkout event → the record it leaves. A record past `waiting` keeps its status: one recovery per checkout. An event older than the record is ignored. */
export function ingestCheckout(state0, co, settings, now = Date.now(), { minuteMs = 60_000 } = {}) {
  const state = recordsShape(state0);
  if (!co?.token) return { state, changed: false };
  const prev = state.checkouts[co.token] || null;
  if (prev && co.updatedAt && prev.updatedAt && co.updatedAt < prev.updatedAt) return { state, changed: false, rec: prev, stale: true };
  const last = co.updatedAt || now;
  const rec = {
    ...(prev || {}), token: co.token, id: co.id || prev?.id || '', cartToken: co.cartToken || prev?.cartToken || '',
    email: co.email || prev?.email || '', phone: co.phone || prev?.phone || '',
    emailConsent: co.emailConsent || !!prev?.emailConsent, smsConsent: co.smsConsent || !!prev?.smsConsent,
    customerId: co.customerId || prev?.customerId || '', firstName: co.firstName || prev?.firstName || '', lastName: co.lastName || prev?.lastName || '',
    items: co.items?.length ? co.items : (prev?.items || []), total: co.items?.length || !prev ? co.total : prev.total, currency: co.currency || prev?.currency || '',
    url: co.url || prev?.url || '', createdAt: prev?.createdAt || co.createdAt || now, updatedAt: last, events: (prev?.events || 0) + 1, seenAt: now,
  };
  if (co.completedAt) {
    rec.completedAt = co.completedAt;
    const was = prev?.status || '';
    if (was === 'sent' || was === 'firing') { rec.status = 'recovered'; rec.dueAt = null; rec.order = rec.order || { id: '', name: '', total: rec.total, currency: rec.currency, at: co.completedAt, matchedBy: 'checkout' }; }
    else if (was !== 'recovered' && was !== 'completed') { rec.status = 'completed'; rec.dueAt = null; if (FINAL_UNFIRED.has(was)) rec.before = was; }
  } else if (!prev || rec.status === 'waiting' || !rec.status || (rec.status === 'no_contact' && (co.email || co.phone))) {
    if (rec.status === 'no_contact') { rec.before = 'no_contact'; delete rec.outcome; }
    rec.status = 'waiting';
    rec.dueAt = last + (settings?.delayMinutes || CART_LIMITS.delayDefault) * minuteMs;
  }
  return { state: { ...state, checkouts: { ...state.checkouts, [co.token]: rec } }, changed: true, rec, prev };
}

/** An order → every record it settles: its own checkout (token, then cart token), a waiting checkout of the same buyer, and a sent one of the same buyer within the attribution window. */
export function ingestOrder(state0, order, settings, now = Date.now()) {
  const state = recordsShape(state0);
  if (!order?.id) return { state, hits: [] };
  const checkouts = { ...state.checkouts }; const hits = []; let filled = 0;
  const window = (settings?.attributionDays || CART_LIMITS.attributionDefault) * 86400_000;
  const at = order.createdAt || now;
  const same = (r) => (order.email && r.email && order.email === r.email) || (order.phone && r.phone && order.phone === r.phone) || (order.customerId && r.customerId && order.customerId === r.customerId);
  for (const r of Object.values(checkouts)) {
    let by = '';
    if (order.checkoutToken && r.token === order.checkoutToken) by = 'checkout';
    else if (order.cartToken && r.cartToken && r.cartToken === order.cartToken) by = 'cart';
    else if (same(r) && (r.status === 'waiting' || ((r.status === 'sent' || r.status === 'firing') && r.firedAt && at - r.firedAt <= window && at >= r.firedAt) || ((r.status === 'recovered' || r.status === 'completed') && !r.order?.id && r.completedAt))) by = 'buyer';
    if (!by) continue;
    if (r.order?.id === order.id) continue;
    if (r.status === 'recovered' || r.status === 'completed') { if (!r.order?.id && (by !== 'buyer' || (r.completedAt && Math.abs(at - r.completedAt) <= 3600_000))) { checkouts[r.token] = { ...r, order: { ...orderRow(order, r.order?.matchedBy || by) } }; filled++; } continue; }
    const before = r.status;
    const fired = before === 'sent' || before === 'firing';
    checkouts[r.token] = { ...r, status: fired ? 'recovered' : 'completed', dueAt: null, order: orderRow(order, by), ...(fired ? { recoveredAfterMin: Math.max(0, Math.round((at - (r.firedAt || at)) / 60000)) } : {}), ...(FINAL_UNFIRED.has(before) ? { before } : {}) };
    hits.push({ token: r.token, before, after: checkouts[r.token].status, matchedBy: by, sequence: r.outcome?.sequence || '', leadId: r.outcome?.leadId || '', contactId: r.outcome?.contactId || '' });
  }
  return { state: { ...state, checkouts }, hits, changed: hits.length > 0 || filled > 0 };
}
const orderRow = (o, by) => ({ id: o.id, name: o.name, total: o.total, currency: o.currency, at: o.createdAt || Date.now(), matchedBy: by, ...(o.test ? { test: true } : {}) });

export const dueTokens = (state, now = Date.now()) => Object.values(recordsShape(state).checkouts).filter((r) => r.status === 'waiting' && r.dueAt && r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt).map((r) => r.token);

export function nextDueAt(state) {
  let t = null;
  for (const r of Object.values(recordsShape(state).checkouts)) {
    const at = r.status === 'waiting' ? r.dueAt : r.status === 'firing' ? (r.claimAt || 0) + CART_LIMITS.claimStaleMs : null;
    if (at && (t == null || at < t)) t = at;
  }
  return t;
}

/** Claim a due record before any send → `{ state, rec }`, or null when it is not due. */
export function claim(state0, token, now = Date.now()) {
  const state = recordsShape(state0); const r = state.checkouts[token];
  if (!r || r.status !== 'waiting' || !r.dueAt || r.dueAt > now) return null;
  const rec = { ...r, status: 'firing', claimAt: now };
  return { state: { ...state, checkouts: { ...state.checkouts, [token]: rec } }, rec };
}

/** Put a claimed record back to waiting until `at` (a read-back that failed, a transient refusal). */
export function release(state0, token, at, { tries = 0 } = {}) {
  const state = recordsShape(state0); const r = state.checkouts[token];
  if (!r || r.status !== 'firing') return state;
  const rec = { ...r, status: 'waiting', dueAt: at, readTries: tries }; delete rec.claimAt;
  return { ...state, checkouts: { ...state.checkouts, [token]: rec } };
}

/** Settle a claimed record. An order that arrived while it fired already moved it (recovered/completed): that wins. */
export function settle(state0, token, status, outcome = {}, now = Date.now()) {
  const state = recordsShape(state0); const r = state.checkouts[token];
  if (!r) return state;
  const fired = status === 'sent';
  let rec;
  if (r.status === 'firing') rec = { ...r, status, dueAt: null, ...(fired ? { firedAt: now } : {}), outcome: { ...(r.outcome || {}), ...outcome, at: now } };
  else rec = { ...r, ...(fired ? { firedAt: r.firedAt || now } : {}), outcome: { ...(r.outcome || {}), ...outcome, at: now } };
  delete rec.claimAt;
  return { ...state, checkouts: { ...state.checkouts, [token]: rec } };
}

/** Settle claims older than claimStaleMs as failed (never re-sent: nobody is contacted twice). */
export function settleStaleClaims(state0, now = Date.now()) {
  const state = recordsShape(state0); let n = 0; const checkouts = { ...state.checkouts };
  for (const r of Object.values(checkouts)) if (r.status === 'firing' && now - (r.claimAt || 0) > CART_LIMITS.claimStaleMs) {
    checkouts[r.token] = { ...r, status: 'failed', dueAt: null, outcome: { ...(r.outcome || {}), why: 'the run sending this recovery was interrupted; it is not sent again so nobody is contacted twice (check your sender: a follow-up that started is still running)', at: now } };
    delete checkouts[r.token].claimAt; n++;
  }
  return { state: n ? { ...state, checkouts } : state, settled: n };
}

/** Keep the newest CART_LIMITS.keep records, none older than keepDays (a waiting or firing one is always kept). */
export function prune(state0, now = Date.now()) {
  const state = recordsShape(state0);
  const live = (r) => r.status === 'waiting' || r.status === 'firing';
  const rows = Object.values(state.checkouts).filter((r) => live(r) || now - (r.updatedAt || r.seenAt || 0) <= CART_LIMITS.keepDays * 86400_000)
    .sort((a, b) => (live(b) - live(a)) || ((b.updatedAt || 0) - (a.updatedAt || 0))).slice(0, CART_LIMITS.keep);
  return rows.length === Object.keys(state.checkouts).length ? state : { ...state, checkouts: Object.fromEntries(rows.map((r) => [r.token, r])) };
}

/** customers/redact: drop every record of this buyer → `{ state, removed }`. */
export function redactBuyer(state0, who = {}) {
  const state = recordsShape(state0);
  const email = cleanEmail(who.email), phone = cleanPhone(who.phone), cid = variantNum(who.customerId ?? who.id);
  const hit = (r) => (email && r.email === email) || (phone && r.phone === phone) || (cid && r.customerId === cid);
  const keep = Object.values(state.checkouts).filter((r) => !hit(r));
  const removed = Object.keys(state.checkouts).length - keep.length;
  return { state: removed ? { ...state, checkouts: Object.fromEntries(keep.map((r) => [r.token, r])) } : state, removed };
}
export const buyerRecordCount = (state, who = {}) => Object.keys(recordsShape(state).checkouts).length - Object.keys(redactBuyer(state, who).state.checkouts).length;

/** Recovery rate and revenue over `days` (by when the checkout was abandoned), plus the rows. */
export function cartReport(state0, { days = 30, status = '', limit = 25, now = Date.now() } = {}) {
  const state = recordsShape(state0);
  const d = Math.max(1, Math.min(CART_LIMITS.keepDays, Math.round(Number(days)) || 30));
  const since = now - d * 86400_000;
  const all = Object.values(state.checkouts).filter((r) => (r.updatedAt || r.seenAt || 0) >= since).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const counts = Object.fromEntries(Object.keys(CART_STATUSES).map((k) => [k, 0]));
  for (const r of all) counts[r.status] = (counts[r.status] || 0) + 1;
  const sent = counts.sent + counts.recovered;
  const abandoned = sent + counts.no_contact + counts.skipped + counts.failed + counts.firing;
  const revenue = {}, atRisk = {};
  for (const r of all) {
    if (r.status === 'recovered' && r.order && !r.order.test) revenue[r.order.currency || r.currency || '?'] = Math.round(((revenue[r.order.currency || r.currency || '?'] || 0) + num(r.order.total)) * 100) / 100;
    if (['sent', 'no_contact', 'skipped', 'failed', 'waiting'].includes(r.status)) atRisk[r.currency || '?'] = Math.round(((atRisk[r.currency || '?'] || 0) + num(r.total)) * 100) / 100;
  }
  const rate = sent ? Math.round((counts.recovered / sent) * 1000) / 10 : null;
  const st = str(status).trim().toLowerCase();
  const rows = (st && CART_STATUSES[st] ? all.filter((r) => r.status === st) : all).slice(0, Math.max(1, Math.min(100, Math.round(Number(limit)) || 25))).map(reportRow);
  return { days: d, checkouts: all.length, abandoned, recoveriesSent: sent, recovered: counts.recovered, recoveryRate: rate, recoveredRevenue: revenue, openCartValue: atRisk, counts, rows };
}
export function reportRow(r) {
  return {
    checkout: r.token, status: r.status, statusMeans: CART_STATUSES[r.status] || '', updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
    total: r.total, currency: r.currency, items: itemsLine(r.items, 200), email: r.email || null, phone: r.phone || null, emailConsent: !!r.emailConsent, smsConsent: !!r.smsConsent,
    ...(r.dueAt && r.status === 'waiting' ? { firesAt: new Date(r.dueAt).toISOString() } : {}),
    ...(r.firedAt ? { recoverySentAt: new Date(r.firedAt).toISOString() } : {}),
    ...(r.outcome ? { outcome: { ...(r.outcome.sequence ? { sequence: r.outcome.sequence } : {}), ...(r.outcome.enrolled != null ? { enrolled: r.outcome.enrolled } : {}), ...(r.outcome.alert != null ? { alerted: r.outcome.alert } : {}), ...(r.outcome.contactId ? { contactId: r.outcome.contactId } : {}), ...(r.outcome.why ? { why: r.outcome.why } : {}) } } : {}),
    ...(r.order ? { order: { id: r.order.id, name: r.order.name, total: r.order.total, currency: r.order.currency, at: new Date(r.order.at).toISOString(), matchedBy: r.order.matchedBy, ...(r.order.test ? { test: true } : {}) } } : {}),
  };
}
export function reportNote(rep) {
  if (!rep.checkouts) return `No checkouts recorded in the last ${rep.days} days. Checkouts are recorded from the moment recovery is turned on.`;
  const money = (o) => Object.entries(o).map(([c, a]) => formatMoney(a, c === '?' ? '' : c)).join(' + ') || formatMoney(0, 'USD');
  return `Last ${rep.days} days: ${rep.checkouts} checkout${rep.checkouts === 1 ? '' : 's'}, ${rep.abandoned} abandoned, ${rep.recoveriesSent} recover${rep.recoveriesSent === 1 ? 'y' : 'ies'} sent, ${rep.recovered} recovered${rep.recoveryRate != null ? ` (${rep.recoveryRate}% recovery rate)` : ''}, ${money(rep.recoveredRevenue)} recovered revenue. ${rep.counts.completed} bought before any recovery was needed, ${rep.counts.waiting} still inside the idle delay, ${rep.counts.no_contact} had no usable contact.`;
}
