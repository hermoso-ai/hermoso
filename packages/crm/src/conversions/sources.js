import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { fromMinor } from './util.js';
import { refsFromCheckoutMetadata, clickIdsFromRefs } from './click-ids.js';

export const SALES_SOURCES = Object.freeze(['stripe', 'shopify', 'paddle', 'chargebee', 'whop']);
/** Replay window for timestamped signatures. A replay inside it records nothing new: the hub dedupes on the eventId. */
export const DEFAULT_TOLERANCE_SEC = 300;
export const PADDLE_SECRET_RE = /^pdl_ntfset_[A-Za-z0-9_]{10,}$/;
export const PADDLE_API_KEY_RE = /^pdl_(live|sdbx)_apikey_[A-Za-z0-9_]{10,}$/;
export const PADDLE_API = Object.freeze({ live: 'https://api.paddle.com', sandbox: 'https://sandbox-api.paddle.com' });
export const paddleApiBase = (apiKey) => (/^pdl_sdbx_/.test(String(apiKey || '')) ? PADDLE_API.sandbox : PADDLE_API.live);
export const WHOP_SECRET_RE = /^ws_[A-Za-z0-9_-]{10,}$/;
/** The Basic-auth username a Chargebee webhook is configured with (the password is the secret). */
export const CHARGEBEE_USER_DEFAULT = 'hermoso';

const S = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));
const md = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const asBuf = (raw) => (Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw ?? ''), 'utf8'));
const sec = (iso) => { const t = Date.parse(S(iso, 60)); return Number.isFinite(t) ? Math.floor(t / 1000) : undefined; };
const parseJson = (body) => { try { return { ok: true, event: JSON.parse(body.toString('utf8')) }; } catch { return { ok: false, reason: 'bad_json' }; } };
/** A header by name, case-insensitively, from a plain object or a Headers instance. */
const header = (headers, k) => {
  if (headers && typeof headers.get === 'function') return String(headers.get(k) ?? '');
  const key = Object.keys(headers || {}).find((h) => h.toLowerCase() === k.toLowerCase());
  const v = key ? headers[key] : undefined;
  return Array.isArray(v) ? v[0] : (v == null ? '' : String(v));
};

/** The browser's dedup id, visitor id and email when the site put them on the sale. */
export function siteIds(meta) {
  const m = md(meta);
  return { eventId: S(m.hermoso_event_id || m.hermosoEventId || m.event_id || m.eventId, 200) || null,
    visitorId: S(m.hermoso_visitor || m.hermosoVisitor || m.visitor_id || m.visitorId, 200) || null, email: S(m.email, 254) || null };
}

/** Verify a Stripe delivery. Returns {ok:true, event} or {ok:false, reason}. ALL v1 signatures are tried (rotation). */
export function verifyStripeSignature({ rawBody, header: sig, secret, now = Date.now(), toleranceSec = DEFAULT_TOLERANCE_SEC } = {}) {
  if (!secret) return { ok: false, reason: 'no_secret' };
  const items = S(sig, 4000).split(',').map((p) => p.trim());
  const t = (items.find((p) => p.startsWith('t=')) || '').slice(2);
  const sigs = items.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !sigs.length) return { ok: false, reason: 'missing_signature' };
  if (!/^\d{1,12}$/.test(t)) return { ok: false, reason: 'bad_timestamp' };
  if (Math.abs(Math.floor(now / 1000) - Number(t)) > toleranceSec) return { ok: false, reason: 'stale' };
  const body = asBuf(rawBody);
  const want = createHmac('sha256', String(secret)).update(`${t}.`).update(body).digest();
  const match = sigs.some((hex) => { if (!/^[a-f0-9]{64}$/i.test(hex)) return false; const got = Buffer.from(hex, 'hex'); return got.length === want.length && timingSafeEqual(got, want); });
  if (!match) return { ok: false, reason: 'bad_signature' };
  return parseJson(body);
}
/**
 * A verified Stripe event → {raw} or {skip}. A completed, paid Checkout Session is a Purchase; its dedup id is the
 * site's event id in metadata, else client_reference_id, else the session id. Amounts are Stripe minor units.
 */
export function stripeToHubEvent(event) {
  const type = S(event?.type, 80);
  if (/refund/.test(type)) return { skip: 'a refund (refunds are never forwarded)' };
  if (type !== 'checkout.session.completed') return { skip: `not a completed checkout (${type || 'unknown'})` };
  const o = md(event.data?.object);
  if (o.payment_status && !['paid', 'no_payment_required'].includes(o.payment_status)) return { skip: `payment status ${o.payment_status}` };
  const cur = String(o.currency || '').toUpperCase();
  const value = o.amount_total != null ? fromMinor(o.amount_total, cur) : null;
  const site = siteIds(o.metadata);
  const cd = md(o.customer_details);
  const clickIds = clickIdsFromRefs(refsFromCheckoutMetadata(o.metadata));
  return { raw: { eventName: 'Purchase', eventId: site.eventId || S(o.client_reference_id) || S(o.id), eventTime: Number(event.created) || undefined, actionSource: 'web',
    ...(value != null ? { value, currency: cur } : {}), ...(Object.keys(clickIds).length ? { clickIds } : {}),
    user: { ...(cd.email || site.email ? { email: cd.email || site.email } : {}), ...(cd.phone ? { phone: cd.phone } : {}), ...(typeof o.customer === 'string' ? { externalId: o.customer } : {}), ...(site.visitorId ? { visitorId: site.visitorId } : {}) } } };
}

/**
 * Verify a Shopify webhook: base64 HMAC-SHA256 of the raw body, constant-time compared. Shopify signs no timestamp,
 * so replays are caught by the hub's dedup on the order id; pass `triggeredAt` (X-Shopify-Triggered-At) and
 * `toleranceSec` to also refuse a stale delivery.
 */
export function verifyShopifyWebhook({ rawBody, hmacHeader, secret, triggeredAt = '', toleranceSec = 0, now = Date.now() } = {}) {
  if (!secret) return { ok: false, reason: 'no_secret' };
  const given = S(hmacHeader, 200);
  if (!given) return { ok: false, reason: 'missing_signature' };
  const body = asBuf(rawBody);
  const want = Buffer.from(createHmac('sha256', String(secret)).update(body).digest('base64'));
  const got = Buffer.from(given);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, reason: 'bad_signature' };
  if (toleranceSec > 0) {
    const t = Date.parse(S(triggeredAt, 60));
    if (!Number.isFinite(t)) return { ok: false, reason: 'bad_timestamp' };
    if (Math.abs(now - t) > toleranceSec * 1000) return { ok: false, reason: 'stale' };
  }
  return parseJson(body);
}
/**
 * A Shopify order (the REST webhook payload of orders/paid or orders/create, or the GraphQL-style compact row) →
 * {raw} or {skip}. Test, cancelled and unpaid orders are skipped. A point-of-sale order is `offline`; a web order is
 * `web`. The dedup id is the order's numeric id (what a store's thank-you-page pixel most often sets as its event id)
 * unless a note attribute carries the browser's own.
 */
export function shopifyOrderToHubEvent(order = {}) {
  const o = md(order);
  if (o.test === true) return { skip: 'test order' };
  if (o.cancelled_at || o.cancelled === true) return { skip: 'cancelled' };
  const fs = S(o.financial_status || o.financialStatus, 40).toUpperCase();
  if (fs === 'REFUNDED' || fs === 'VOIDED') return { skip: `a ${fs.toLowerCase()} order (refunds are never forwarded)` };
  if (fs && !['PAID', 'PARTIALLY_REFUNDED', 'PARTIALLY_PAID'].includes(fs)) return { skip: `not paid (${fs.toLowerCase()})` };
  const id = S(o.id, 80).replace(/^gid:\/\/shopify\/Order\//, '');
  if (!/^\d+$/.test(id)) return { skip: 'no order id' };
  const notes = Object.fromEntries((Array.isArray(o.note_attributes) ? o.note_attributes : []).map((a) => [S(a?.name, 80), S(a?.value, 200)]));
  const site = siteIds(notes);
  const cust = md(o.customer), bill = md(o.billing_address);
  const email = S(o.email || o.contact_email || cust.email || o.buyer?.email, 254) || null;
  const total = o.current_total_price ?? o.total_price ?? o.currentTotal?.amount ?? o.total?.amount;
  const cur = S(o.currency || o.presentment_currency || o.currentTotal?.currency || o.total?.currency, 3).toUpperCase();
  if (total == null || total === '' || !/^[A-Z]{3}$/.test(cur)) return { skip: 'no order total' };
  const pos = S(o.source_name || o.sourceName).toLowerCase() === 'pos';
  const items = (Array.isArray(o.line_items) ? o.line_items : []).map((li) => ({ id: S(li?.sku || li?.variant_id || li?.product_id, 100), name: S(li?.title || li?.name, 200) || undefined, price: li?.price != null ? Number(li.price) : undefined, quantity: Number(li?.quantity) || 1 })).filter((i) => i.id);
  return { raw: { eventName: 'Purchase', eventId: site.eventId || id, eventTime: sec(o.processed_at || o.processedAt || o.created_at || o.createdAt), actionSource: pos ? 'offline' : 'web',
    value: Math.round(Number(total) * 1000) / 1000, currency: cur, ...(items.length ? { items } : {}),
    ...(o.landing_site && /^https?:\/\//.test(o.landing_site) ? { sourceUrl: o.landing_site } : {}),
    user: { ...(email ? { email } : {}), ...(S(o.phone || cust.phone) ? { phone: S(o.phone || cust.phone, 40) } : {}),
      ...(S(cust.first_name || bill.first_name) ? { firstName: S(cust.first_name || bill.first_name, 80) } : {}), ...(S(cust.last_name || bill.last_name) ? { lastName: S(cust.last_name || bill.last_name, 80) } : {}),
      ...(S(bill.country_code) ? { country: S(bill.country_code, 2) } : {}), ...(S(bill.city) ? { city: S(bill.city, 80) } : {}), ...(S(bill.province_code) ? { state: S(bill.province_code, 40) } : {}), ...(S(bill.zip) ? { zip: S(bill.zip, 20) } : {}),
      ...(S(o.browser_ip || o.client_details?.browser_ip) ? { ipAddress: S(o.browser_ip || o.client_details?.browser_ip, 64) } : {}),
      ...(S(cust.id) ? { externalId: S(cust.id) } : {}), ...(site.visitorId ? { visitorId: site.visitorId } : {}) } } };
}

/** Verify a Paddle delivery. Returns {ok:true, event} or {ok:false, reason}. */
export function verifyPaddle({ rawBody, header: sig, secret, now = Date.now(), toleranceSec = DEFAULT_TOLERANCE_SEC } = {}) {
  if (!secret) return { ok: false, reason: 'no_secret' };
  const parts = Object.create(null); const h1 = [];
  for (const kv of S(sig, 2000).split(';')) { const i = kv.indexOf('='); if (i < 1) continue; const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim(); if (k === 'h1') h1.push(v); else parts[k] = v; }
  const ts = parts.ts;
  if (!ts || !h1.length) return { ok: false, reason: 'missing_signature' };
  if (!/^\d{1,12}$/.test(ts)) return { ok: false, reason: 'bad_timestamp' };
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > toleranceSec) return { ok: false, reason: 'stale' };
  const body = asBuf(rawBody);
  const want = createHmac('sha256', String(secret)).update(`${ts}:`).update(body).digest();
  const match = h1.some((hex) => { if (!/^[a-f0-9]{64}$/i.test(hex)) return false; const got = Buffer.from(hex, 'hex'); return got.length === want.length && timingSafeEqual(got, want); });
  if (!match) return { ok: false, reason: 'bad_signature' };
  return parseJson(body);
}
/** transaction.completed → {raw} or {skip}. `email` is the customer's, looked up by the caller (Paddle sends none). */
export function paddleToHubEvent(event, { email = null } = {}) {
  if (!event || event.event_type !== 'transaction.completed') return { skip: `not a completed transaction (${S(event?.event_type, 60) || 'unknown'})` };
  const d = md(event.data);
  if (S(d.status) && S(d.status) !== 'completed') return { skip: `transaction status ${S(d.status)}` };
  const origin = S(d.origin, 60);
  if (/^subscription_(recurring|payment_method_change|update)$/.test(origin)) return { skip: `a ${origin.replace(/_/g, ' ')} payment (renewals are never forwarded)` };
  const cur = S(d.currency_code, 3).toUpperCase();
  const totals = md(md(d.details).totals);
  const value = fromMinor(totals.grand_total ?? totals.total, cur);
  const site = siteIds(d.custom_data);
  const subscribe = !!S(d.subscription_id) && origin !== 'subscription_charge';
  const mail = site.email || S(email, 254) || null;
  return { raw: { eventName: subscribe ? 'Subscribe' : 'Purchase', eventId: site.eventId || S(d.id), eventTime: sec(d.billed_at || d.updated_at || event.occurred_at), actionSource: 'web',
    ...(value != null ? { value, currency: cur } : {}),
    user: { ...(mail ? { email: mail } : {}), ...(S(d.customer_id) ? { externalId: S(d.customer_id) } : {}), ...(site.visitorId ? { visitorId: site.visitorId } : {}) } } };
}
/** GET /customers/{id} on the user's Paddle API key → the email, or null. Needs the customer.read permission. */
export async function paddleCustomerEmail({ fetch: f = globalThis.fetch, apiKey, customerId } = {}) {
  if (!apiKey || !customerId) return null;
  const res = await f(`${paddleApiBase(apiKey)}/customers/${encodeURIComponent(customerId)}`, { headers: { Authorization: `Bearer ${apiKey}`, accept: 'application/json' } });
  if (!res.ok) return null;
  const d = await res.json().catch(() => null);
  return S(d?.data?.email, 254) || null;
}

/** A Basic Authorization header → the password, or null. The username must match. */
export function chargebeeBasicPassword(authHeader, { user = CHARGEBEE_USER_DEFAULT } = {}) {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(S(authHeader, 600));
  if (!m) return null;
  let s; try { s = Buffer.from(m[1], 'base64').toString('utf8'); } catch { return null; }
  const i = s.indexOf(':');
  if (i < 0 || s.slice(0, i) !== user) return null;
  return s.slice(i + 1) || null;
}
/** The stored form of a Chargebee password: SHA-256 hex, compared in constant time (the password is shown once). */
export const chargebeeHash = (password) => createHash('sha256').update(String(password), 'utf8').digest('hex');
export function chargebeeAuthOk(authHeader, storedHash, opts = {}) {
  const p = chargebeeBasicPassword(authHeader, opts);
  if (!p || !/^[a-f0-9]{64}$/.test(S(storedHash, 80))) return false;
  const a = Buffer.from(chargebeeHash(p), 'hex'), b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
/** payment_succeeded → {raw} or {skip}. */
export function chargebeeToHubEvent(event) {
  if (!event || event.event_type !== 'payment_succeeded') return { skip: `not a successful payment (${S(event?.event_type, 60) || 'unknown'})` };
  const c = md(event.content), t = md(c.transaction), inv = md(c.invoice), cust = md(c.customer);
  if (S(t.type) && S(t.type) !== 'payment') return { skip: `transaction type ${S(t.type)}` };
  if (S(t.status) && S(t.status) !== 'success') return { skip: `transaction status ${S(t.status)}` };
  const subId = S(t.subscription_id || inv.subscription_id);
  if (subId && inv.first_invoice === false) return { skip: 'a renewal payment (renewals are never forwarded)' };
  const cur = S(t.currency_code || inv.currency_code, 3).toUpperCase();
  const value = fromMinor(t.amount ?? inv.amount_paid ?? inv.total, cur);
  const site = siteIds(inv.meta_data || c.subscription?.meta_data || cust.meta_data);
  const mail = S(cust.email, 254) || site.email || null;
  return { raw: { eventName: subId ? 'Subscribe' : 'Purchase', eventId: site.eventId || S(inv.id) || S(t.id) || S(event.id), eventTime: Number(t.date) || Number(event.occurred_at) || undefined, actionSource: 'web',
    ...(value != null ? { value, currency: cur } : {}),
    user: { ...(mail ? { email: mail } : {}), ...(S(cust.phone) ? { phone: S(cust.phone, 40) } : {}), ...(S(cust.first_name) ? { firstName: S(cust.first_name, 80) } : {}), ...(S(cust.last_name) ? { lastName: S(cust.last_name, 80) } : {}),
      ...(S(cust.id || t.customer_id) ? { externalId: S(cust.id || t.customer_id) } : {}), ...(site.visitorId ? { visitorId: site.visitorId } : {}) } } };
}

/** Verify a Whop (Standard Webhooks) delivery. Returns {ok:true, event, id} or {ok:false, reason}. */
export function verifyWhopWebhook({ rawBody, headers = {}, secret, now = Date.now(), toleranceSec = DEFAULT_TOLERANCE_SEC } = {}) {
  if (!secret) return { ok: false, reason: 'no_secret' };
  const id = header(headers, 'webhook-id'), ts = header(headers, 'webhook-timestamp'), sigs = header(headers, 'webhook-signature');
  if (!id || !ts || !sigs) return { ok: false, reason: 'missing_headers' };
  if (!/^\d{1,12}$/.test(ts)) return { ok: false, reason: 'bad_timestamp' };
  if (Math.abs(Math.floor(now / 1000) - Number(ts)) > toleranceSec) return { ok: false, reason: 'stale' };
  const body = asBuf(rawBody);
  const want = createHmac('sha256', Buffer.from(String(secret), 'utf8')).update(`${id}.${ts}.`).update(body).digest();
  const match = sigs.split(' ').some((part) => {
    const [ver, b64] = part.split(',');
    if (ver !== 'v1' || !b64) return false;
    let got; try { got = Buffer.from(b64, 'base64'); } catch { return false; }
    return got.length === want.length && timingSafeEqual(got, want);
  });
  if (!match) return { ok: false, reason: 'bad_signature' };
  const p = parseJson(body);
  return p.ok ? { ok: true, event: p.event, id } : p;
}
/** payment.succeeded → {raw} or {skip}. */
export function whopToHubEvent(event) {
  if (!event || event.type !== 'payment.succeeded') return { skip: `not a successful payment (${S(event?.type, 60) || 'unknown'})` };
  const p = md(event.data);
  if (S(p.status) && S(p.status) !== 'paid') return { skip: `payment status ${S(p.status)}` };
  if (/refund/.test(S(p.substatus))) return { skip: `payment ${S(p.substatus).replace(/_/g, ' ')}` };
  const reason = S(p.billing_reason, 60).toLowerCase();
  if (/cycle|renew/.test(reason)) return { skip: `a renewal payment (${reason}; renewals are never forwarded)` };
  const total = md(p.total);
  const cur = S(total.currency || p.currency, 3).toUpperCase();
  const amt = total.amount ?? null;
  const value = amt != null && amt !== '' && Number.isFinite(Number(amt)) && /^[A-Z]{3}$/.test(cur) ? Math.round(Number(amt) * 1000) / 1000 : null;
  const site = siteIds(p.metadata);
  const subscribe = reason === 'subscription_create' || (!!S(p.membership_id) && !reason);
  const mail = S(p.customer_email, 254) || site.email || null;
  const uid = S(md(p.user).id || p.user_id);
  return { raw: { eventName: subscribe ? 'Subscribe' : 'Purchase', eventId: site.eventId || S(p.id), eventTime: sec(p.paid_at || p.created_at) || Number(event.timestamp) || undefined, actionSource: 'web',
    ...(value != null ? { value, currency: cur } : {}),
    user: { ...(mail ? { email: mail } : {}), ...(uid ? { externalId: uid } : {}), ...(site.visitorId ? { visitorId: site.visitorId } : {}) } } };
}

/**
 * One entry point: verify a delivery for `source` and map it. Returns {ok:true, raw} | {ok:true, skip} |
 * {ok:false, reason}. `secret` is the webhook secret (Chargebee: the stored password hash).
 */
export function ingestWebhook(source, { rawBody, headers = {}, secret, now = Date.now(), toleranceSec, email = null, chargebeeUser } = {}) {
  const tol = toleranceSec ?? DEFAULT_TOLERANCE_SEC;
  const mapped = (v, map) => { if (!v.ok) return v; const r = map(v.event); return r.raw ? { ok: true, raw: r.raw } : { ok: true, skip: r.skip }; };
  switch (source) {
    case 'stripe': return mapped(verifyStripeSignature({ rawBody, header: header(headers, 'stripe-signature'), secret, now, toleranceSec: tol }), stripeToHubEvent);
    case 'shopify': return mapped(verifyShopifyWebhook({ rawBody, hmacHeader: header(headers, 'x-shopify-hmac-sha256'), secret, triggeredAt: header(headers, 'x-shopify-triggered-at'), toleranceSec: toleranceSec ?? 0, now }), shopifyOrderToHubEvent);
    case 'paddle': return mapped(verifyPaddle({ rawBody, header: header(headers, 'paddle-signature'), secret, now, toleranceSec: tol }), (e) => paddleToHubEvent(e, { email }));
    case 'whop': return mapped(verifyWhopWebhook({ rawBody, headers, secret, now, toleranceSec: tol }), whopToHubEvent);
    case 'chargebee': {
      if (!chargebeeAuthOk(header(headers, 'authorization'), secret, chargebeeUser ? { user: chargebeeUser } : {})) return { ok: false, reason: 'bad_auth' };
      const p = parseJson(asBuf(rawBody));
      return mapped(p, chargebeeToHubEvent);
    }
    default: return { ok: false, reason: 'unknown_source' };
  }
}
