import crypto from 'node:crypto';
import { fail, writeGate, fetchOf } from '../internal.js';

export const WOO_NS = 'wc/v3';
/** The refund meta_data key that carries a confirmed refund's idempotency key. */
export const WOO_REFUND_KEY = 'commerce_refund_key';
export const WOO_PER_PAGE_MAX = 100;

export const WOO_STOCK_MAX = 100;

export const WOO_ORDER_STATUSES = Object.freeze(['pending', 'processing', 'on-hold', 'completed', 'cancelled', 'refunded', 'failed']);
const LIST_STATUSES = new Set([...WOO_ORDER_STATUSES, 'any', 'trash', 'checkout-draft']);
const ADDR_KEYS = ['first_name', 'last_name', 'company', 'address_1', 'address_2', 'city', 'state', 'postcode', 'country', 'phone'];
const ADDR_ALIASES = { firstName: 'first_name', lastName: 'last_name', address1: 'address_1', address2: 'address_2', line1: 'address_1', line2: 'address_2', zip: 'postcode', postalCode: 'postcode', province: 'state', region: 'state', countryCode: 'country' };


export function normalizeWooStoreUrl(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u; try { u = new URL(s); } catch { return ''; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return '';
  const path = u.pathname.replace(/\/(wp-admin|wp-json|wp-login\.php|shop|my-account|checkout|cart)(\/.*)?$/i, '').replace(/\/+$/, '');
  return `${u.protocol}//${u.host}${path}`;
}
export function wooStoreRefusal(url) {
  if (!url) return 'Paste your store address, e.g. https://yourstore.com (the address of the shop itself, not wp-admin).';
  let u; try { u = new URL(url); } catch { return 'That is not a web address. Paste your store address, e.g. https://yourstore.com.'; }
  if (/(^|\.)wordpress\.com$/i.test(u.hostname)) return 'That is a WordPress.com address. WooCommerce on WordPress.com is reached through the store\'s own domain: paste that address. Nothing was saved.';
  return null;
}

export function wooKeyRefusal({ consumerKey, consumerSecret } = {}) {
  const k = String(consumerKey ?? '').trim(), s = String(consumerSecret ?? '').trim();
  if (!k || !s) return 'Paste the consumer key (ck_…) AND the consumer secret (cs_…) from WooCommerce ▸ Settings ▸ Advanced ▸ REST API ▸ Add key, with Read/Write permission.';
  if (!/^ck_[A-Za-z0-9]{20,80}$/.test(k)) return 'The consumer key should start with ck_ (WooCommerce ▸ Settings ▸ Advanced ▸ REST API). Nothing was saved.';
  if (!/^cs_[A-Za-z0-9]{20,80}$/.test(s)) return 'The consumer secret should start with cs_. WooCommerce shows it once, when the key is made; if it is lost, make a new key. Nothing was saved.';
  return null;
}

export function wooScrub(text, ...secrets) {
  let t = String(text ?? '');
  for (const s of secrets) if (s && String(s).length > 6) t = t.split(String(s)).join('[redacted]');
  return t.replace(/\b(c[ks]_[A-Za-z0-9]{12})[A-Za-z0-9]+/g, '$1…').replace(/(consumer_secret|oauth_signature)=[^&\s]+/gi, '$1=[redacted]');
}

const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
const qs = (q) => Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${enc(k)}=${enc(Array.isArray(v) ? v.join(',') : v)}`).join('&');

export function wooUrl(conn, p, query = {}) {
  const path = '/' + String(p || '').replace(/^\/+/, '');
  const q = qs(query);
  if (conn.root === 'rest_route') return `${conn.base}/?rest_route=${enc(`/${WOO_NS}${path}`).replace(/%2F/g, '/')}${q ? '&' + q : ''}`;
  return `${conn.base}/wp-json/${WOO_NS}${path}${q ? '?' + q : ''}`;
}

export function wooOAuthParams(method, url, key, secret, { now = Date.now(), nonce = crypto.randomBytes(16).toString('hex') } = {}) {
  const u = new URL(url);
  const params = { oauth_consumer_key: key, oauth_nonce: nonce, oauth_signature_method: 'HMAC-SHA256', oauth_timestamp: String(Math.floor(now / 1000)) };
  const all = [...[...u.searchParams.entries()], ...Object.entries(params)].map(([k, v]) => [enc(k), enc(v)]);
  all.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)));
  const path = u.pathname === '/' ? '' : u.pathname;
  const base = [String(method).toUpperCase(), enc(`${u.protocol}//${u.host}${path}`), enc(all.map(([k, v]) => `${k}=${v}`).join('&'))].join('&');
  params.oauth_signature = crypto.createHmac('sha256', `${secret}&`).update(base).digest('base64');
  return params;
}

export function wooAuthed(conn, method, url) {
  if (conn.auth === 'oauth1') { const p = wooOAuthParams(method, url, conn.key, conn.secret, { now: conn.now ? conn.now() : Date.now() }); return { url: url + (url.includes('?') ? '&' : '?') + qs(p), headers: {} }; }
  if (conn.auth === 'query') return { url: url + (url.includes('?') ? '&' : '?') + qs({ consumer_key: conn.key, consumer_secret: conn.secret }), headers: {} };
  return { url, headers: { Authorization: 'Basic ' + Buffer.from(`${conn.key}:${conn.secret}`, 'utf8').toString('base64') } };
}

const NOT_CONNECTED = 'WooCommerce no longer accepts the saved REST key (it was revoked, deleted or its user lost access). Make a new Read/Write key in WooCommerce ▸ Settings ▸ Advanced ▸ REST API and use it. Nothing was changed.';

export function wooError(r, { what = 'that', secrets = [] } = {}) {
  const code = String(r?.json?.code || '');
  const said = wooScrub(String(r?.json?.message || '').replace(/<[^>]+>/g, '').trim(), ...secrets);
  if (r?.status === 0) return Object.assign(new Error(`The store did not answer (${wooScrub(r.err || 'network error', ...secrets)}). Nothing was changed; try again in a moment.`), { status: 502 });
  if (/does not have (write|read) permissions/i.test(said)) return Object.assign(new Error(`WooCommerce refused ${what}: this key is ${/write/i.test(said) ? 'Read-only' : 'Write-only'}. Make a key with Read/Write permission (WooCommerce ▸ Settings ▸ Advanced ▸ REST API) and connect the store again with it. Nothing was changed.`), { status: 403, _userInput: true, wooCode: code });
  if (r?.status === 401 || code === 'woocommerce_rest_authentication_error') return Object.assign(new Error(NOT_CONNECTED), { status: 401, connector: 'woocommerce', _userInput: true, wooCode: code });
  if (r?.status === 403) return Object.assign(new Error(`WooCommerce refused ${what}: ${said || 'the key is not allowed to'}. A key made with Read permission cannot change anything: make a Read/Write key (WooCommerce ▸ Settings ▸ Advanced ▸ REST API) and connect again. Nothing was changed.`), { status: 403, _userInput: true, wooCode: code });
  if (r?.status === 404) return Object.assign(new Error(`${said || 'Not found'} (WooCommerce answered 404 for ${what}). Nothing was changed.`), { status: 404, _userInput: true, wooCode: code });
  if (r?.status >= 400 && r?.status < 500) return Object.assign(new Error(`WooCommerce refused ${what}: ${said || code || `HTTP ${r.status}`}. Nothing was changed.`), { status: 400, _userInput: true, wooCode: code });
  if (r?.json == null && r?.status >= 200 && r?.status < 300) return Object.assign(new Error(`The store answered ${what} with a web page instead of WooCommerce data (a security plugin or cache in front of /wp-json can do this). Nothing was changed.`), { status: 502 });
  return Object.assign(new Error(`The store answered HTTP ${r?.status || 0} for ${what}${said ? `: ${said}` : ''}. Nothing was changed; try again in a moment.`), { status: 502, wooCode: code });
}
const missingKeyAnswer = (r) => r?.status === 401;

export async function wooCall(conn, method, p, { query = {}, json, what = 'that' } = {}) {
  const raw = wooUrl(conn, p, query);
  const go = async (mode) => { const a = wooAuthed({ ...conn, auth: mode }, method, raw); return conn.http(a.url, { method, headers: { Accept: 'application/json', ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...a.headers }, data: json !== undefined ? JSON.stringify(json) : undefined }); };
  let r = await go(conn.auth || 'basic');
  if ((conn.auth || 'basic') === 'basic' && missingKeyAnswer(r) && String(conn.base).startsWith('https://')) { const q = await go('query'); if (q.status >= 200 && q.status < 300) { conn.auth = 'query'; r = q; } }
  if (r.status >= 200 && r.status < 300 && r.json != null) return { data: r.json, headers: r.headers || {} };
  throw wooError(r, { what, secrets: [conn.key, conn.secret] });
}

export async function wooDiscover({ http, base, key, secret }) {
  let root = null, index = null, lastStatus = 0, lastErr = '';
  for (const [r0, url] of [['wp-json', `${base}/wp-json/`], ['rest_route', `${base}/?rest_route=/`]]) {
    const r = await http(url, { method: 'GET', headers: { Accept: 'application/json' } });
    lastStatus = r.status; lastErr = r.err || '';
    if (r.status >= 300 && r.status < 400) fail(`The store redirected to ${String(r.headers?.location || 'another address').slice(0, 160)}. Paste that final address instead. Nothing was saved.`);
    if (r.status === 200 && r.json && Array.isArray(r.json.namespaces)) { root = r0; index = r.json; break; }
    if (r.status === 0) break;
  }
  if (!root) fail(lastStatus === 0 ? `Could not reach ${base} (${lastErr || 'no answer'}). Check the address and that the store is online. Nothing was saved.` : `${base} does not answer as a WordPress site (no REST API at /wp-json/ or ?rest_route=/). Check the address, and that no security plugin has switched the REST API off. Nothing was saved.`);
  if (!index.namespaces.includes(WOO_NS)) fail(`${base} is a WordPress site but WooCommerce's REST API (wc/v3) is not on it. Check WooCommerce is installed and active. Nothing was saved.`);
  const auth = base.startsWith('http://') ? 'oauth1' : 'basic';
  const conn = { http, base, root, key, secret, auth };
  let cur;
  try { cur = (await wooCall(conn, 'GET', '/data/currencies/current', { what: 'the key check' })).data; }
  catch (e) {
    if (e.status === 401) fail('WooCommerce did not accept that key and secret. Check you copied both whole (the secret is shown only once, when the key is made), and that the key is not revoked. Nothing was saved.');
    throw e;
  }
  const name = String(index.name || '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").trim();
  return { root, auth: conn.auth, name, currency: String(cur?.code || ''), home: String(index.home || index.url || base) };
}
export function wooAccountLabel({ name, base }) { let host = ''; try { host = new URL(base).host; } catch {} return `${name || host || 'WooCommerce'}${name && host ? ` · ${host}` : ''}`; }

const money = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const fm = (n, cur) => `${Number(n).toFixed(2)} ${cur || ''}`.trim();
const decodeEnt = (t) => String(t).replace(/&rarr;/g, '→').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#8217;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const iso = (gmt) => (gmt ? `${String(gmt).replace(/Z?$/, '')}Z` : null);
const name2 = (a) => [a?.first_name, a?.last_name].filter(Boolean).join(' ');
const addrLine = (a) => (a ? [name2(a), a.company, a.address_1, a.address_2, a.city, a.state, a.postcode, a.country].filter(Boolean).join(', ') : '');

export const wooRefundedTotal = (o) => money((o?.refunds || []).reduce((s, r) => s + Math.abs(Number(r.total) || 0), 0));
export function wooOrderView(o = {}) {
  const total = money(o.total), refunded = wooRefundedTotal(o);
  return {
    id: Number(o.id), number: String(o.number ?? o.id ?? ''), status: o.status || null, currency: o.currency || '',
    total, refunded, refundable: money(Math.max(0, total - refunded)), createdAt: iso(o.date_created_gmt), paidAt: iso(o.date_paid_gmt), completedAt: iso(o.date_completed_gmt),
    paymentMethod: o.payment_method || '', paymentMethodTitle: o.payment_method_title || '', customerNote: o.customer_note || '',
    customer: { name: name2(o.billing), email: o.billing?.email || '', phone: o.billing?.phone || '' },
    billing: o.billing || null, shipping: o.shipping || null,
    lineItems: (o.line_items || []).map((l) => ({ id: Number(l.id), name: l.name || '', productId: Number(l.product_id) || null, variationId: Number(l.variation_id) || null, sku: l.sku || null, quantity: Number(l.quantity) || 0, total: money(l.total), tax: money(l.total_tax), taxes: (l.taxes || []).map((t) => ({ id: Number(t.id), total: Number(t.total) || 0 })) })),
    shippingTotal: money(o.shipping_total), refunds: (o.refunds || []).map((r) => ({ id: Number(r.id), amount: money(Math.abs(Number(r.total) || 0)), reason: r.reason || '' })),
    metaData: (o.meta_data || []).filter((m) => m && !String(m.key || '').startsWith('_')).map((m) => ({ key: m.key, value: m.value })),
  };
}
export function wooOrderLine(v) {
  return `#${v.number} · ${v.createdAt ? v.createdAt.slice(0, 10) : 'no date'} · ${v.status} · ${fm(v.total, v.currency)}${v.refunded ? ` (refunded ${fm(v.refunded, v.currency)})` : ''} · ${v.customer.name || v.customer.email || 'no name'}${v.customer.email && v.customer.name ? ` <${v.customer.email}>` : ''} · ${v.lineItems.map((l) => `${l.quantity}× ${l.name}`).join(', ')} (id ${v.id})`;
}
const dateQ = (d, end) => { if (!d) return undefined; const s = String(d).trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T${end ? '23:59:59' : '00:00:00'}`; const t = Date.parse(s); if (!Number.isFinite(t)) fail(`"${s.slice(0, 40)}" is not a date. Use YYYY-MM-DD.`); return new Date(t).toISOString().slice(0, 19); };

export async function wooLoadOrder(c, idIn) {
  const s = String(idIn ?? '').trim().replace(/^#/, '');
  if (!/^\d+$/.test(s)) fail(`"${String(idIn ?? '').slice(0, 40)}" is not an order. Pass the order number (e.g. 1234). Nothing was changed.`);
  try { return (await wooCall(c, 'GET', `/orders/${s}`, { what: `order ${s}` })).data; }
  catch (e) {
    if (e.status !== 404) throw e;
    const { data } = await wooCall(c, 'GET', '/orders', { query: { search: s, per_page: 5, status: 'any' }, what: 'the order search' });
    const hit = (Array.isArray(data) ? data : []).find((o) => String(o.number) === s);
    if (hit) return hit;
    fail(`This store has no order ${s}. Nothing was changed.`, 404);
  }
}
export async function wooListOrders(c, o = {}) {
  if (o.id != null && o.id !== '') {
    const ord = await wooLoadOrder(c, o.id);
    const v = wooOrderView(ord);
    const [notes, refunds] = await Promise.all([
      wooCall(c, 'GET', `/orders/${v.id}/notes`, { what: 'the order notes' }).then((r) => r.data).catch(() => null),
      wooCall(c, 'GET', `/orders/${v.id}/refunds`, { what: 'the refunds' }).then((r) => r.data).catch(() => null),
    ]);
    v.notes = Array.isArray(notes) ? notes.map((n) => ({ id: Number(n.id), at: iso(n.date_created_gmt), note: decodeEnt(String(n.note || '').replace(/<[^>]+>/g, '')), toCustomer: n.customer_note === true, by: n.author || '' })) : null;
    if (Array.isArray(refunds)) v.refunds = refunds.map((r) => ({ id: Number(r.id), at: iso(r.date_created_gmt), amount: money(r.amount), reason: r.reason || '', refundedPayment: r.refunded_payment === true, lineItems: (r.line_items || []).map((l) => ({ name: l.name, quantity: Math.abs(Number(l.quantity) || 0) })) }));
    return { order: v, note: [wooOrderLine(v), `Ship to: ${addrLine(v.shipping) || 'none'}.`, v.paymentMethodTitle ? `Paid with ${v.paymentMethodTitle}.` : '', v.refunds.length ? `Refunds: ${v.refunds.map((r) => `${fm(r.amount, v.currency)}${r.reason ? ` (${r.reason})` : ''}`).join('; ')}.` : '', v.notes ? `${v.notes.length} note(s)${v.notes.length ? `: ${v.notes.slice(0, 5).map((n) => `${n.toCustomer ? '[to buyer] ' : ''}${n.note.slice(0, 120)}`).join(' | ')}` : ''}.` : 'The notes could not be read.'].filter(Boolean).join(' ') };
  }
  const status = (Array.isArray(o.status) ? o.status : String(o.status || 'any').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const bad = status.filter((x) => !LIST_STATUSES.has(x));
  if (bad.length) fail(`status ${bad.join(', ')} is not a WooCommerce order status. Use any, ${WOO_ORDER_STATUSES.join(', ')}, trash or checkout-draft.`);
  const perPage = Math.min(WOO_PER_PAGE_MAX, Math.max(1, Math.floor(Number(o.perPage ?? o.limit) || 20)));
  const page = Math.max(1, Math.floor(Number(o.page) || 1));
  const query = { status: status.join(','), page, per_page: perPage, after: dateQ(o.after ?? o.from), before: dateQ(o.before ?? o.to, true), dates_are_gmt: (o.after || o.from || o.before || o.to) ? 'true' : undefined, search: o.search ? String(o.search).slice(0, 100) : undefined, customer: o.customerId ? Number(o.customerId) : undefined, orderby: 'date', order: 'desc' };
  const { data, headers } = await wooCall(c, 'GET', '/orders', { query, what: 'the order list' });
  const orders = (Array.isArray(data) ? data : []).map(wooOrderView);
  const total = Number(headers['x-wp-total']) || orders.length, pages = Number(headers['x-wp-totalpages']) || 1;
  return { orders, total, page, pages, note: orders.length ? `${orders.length} of ${total} order(s)${pages > page ? ` (page ${page} of ${pages}; pass page ${page + 1} for more)` : ''}, newest first.` : `No orders match${o.search ? ` "${o.search}"` : ''}${status.join(',') !== 'any' ? ` with status ${status.join(', ')}` : ''}. That is the store's answer, not a failed read.` };
}

function addrInput(a, label) {
  if (a == null) return null;
  if (typeof a !== 'object') fail(`${label} must be an object (first_name, last_name, address_1, city, state, postcode, country, …).`);
  const out = {};
  for (const [k0, v] of Object.entries(a)) { const k = ADDR_ALIASES[k0] || k0; if ((ADDR_KEYS.includes(k) || (label === 'billing' && k === 'email')) && v != null) out[k] = String(v).trim(); }
  if (out.country && !/^[A-Za-z]{2}$/.test(out.country)) fail(`${label}.country must be two letters, e.g. US. Nothing was changed.`);
  if (out.country) out.country = out.country.toUpperCase();
  if (!Object.keys(out).length) fail(`${label} has no field WooCommerce takes (first_name, last_name, company, address_1, address_2, city, state, postcode, country, phone${label === 'billing' ? ', email' : ''}). Nothing was changed.`);
  return out;
}

const STATUS_EFFECT = {
  cancelled: 'puts reduced stock back and emails the store owner; WooCommerce\'s cancellation email to the buyer is off unless the store turned it on',
  completed: 'emails the buyer that the order is complete',
  processing: 'emails the buyer an order confirmation',
  refunded: 'marks it fully refunded WITHOUT moving money (wooRefundOrder returns the money) and emails the buyer',
  'on-hold': 'emails the buyer that the order is on hold',
  failed: 'puts reduced stock back and emails the buyer that the order failed', pending: 'puts reduced stock back',
};
export async function wooUpdateOrder(c, o = {}, { beforeWrite = () => {} } = {}) {
  const ord = await wooLoadOrder(c, o.id ?? o.orderId);
  const v = wooOrderView(ord);
  const put = {}, gated = [], plain = [];
  if (o.status != null && o.status !== '') {
    const st = String(o.status).trim().toLowerCase().replace(/^wc-/, '').replace(/^canceled$/, 'cancelled');
    if (!WOO_ORDER_STATUSES.includes(st)) fail(`status must be one of ${WOO_ORDER_STATUSES.join(', ')}. Nothing was changed.`);
    if (st !== v.status) { put.status = st; gated.push(`status ${v.status} → ${st} (${STATUS_EFFECT[st] || 'may email the buyer'})`); }
  }
  const sh = addrInput(o.shipping ?? o.shippingAddress, 'shipping'); if (sh) { put.shipping = sh; gated.push(`shipping address → ${addrLine({ ...v.shipping, ...sh })}`); }
  const bi = addrInput(o.billing ?? o.billingAddress, 'billing'); if (bi) { put.billing = bi; gated.push(`billing details → ${addrLine({ ...v.billing, ...bi })}${bi.email ? ` <${bi.email}>` : ''}`); }
  if (o.metaData != null) {
    const list = Array.isArray(o.metaData) ? o.metaData : Object.entries(o.metaData || {}).map(([key, value]) => ({ key, value }));
    const md = list.filter((m) => m && String(m.key || '').trim()).map((m) => ({ key: String(m.key).trim(), value: m.value == null ? '' : m.value }));
    if (md.some((m) => m.key.startsWith('_'))) fail('A meta key starting with "_" is WooCommerce\'s own internal data and is not written. Nothing was changed.');
    if (md.length) { put.meta_data = md; plain.push(`meta ${md.map((m) => `${m.key}=${String(typeof m.value === 'string' ? m.value : JSON.stringify(m.value)).slice(0, 60)}`).join(', ')}`); }
  }
  const noteText = String(o.note ?? '').trim();
  const toCustomer = o.noteToCustomer === true || o.customerNote === true;
  if (noteText) (toCustomer ? gated : plain).push(toCustomer ? `a note the BUYER sees and is emailed: "${noteText.slice(0, 200)}"` : `an internal note: "${noteText.slice(0, 200)}"`);
  if (!Object.keys(put).length && !noteText) fail('Nothing to change. Pass status, note (noteToCustomer:true emails it to the buyer), shipping, billing or metaData. Nothing was changed.');
  if (gated.length && o.confirm !== true) {
    return { needsConfirm: true, updated: false, order: v, changes: [...gated, ...plain], note: `Order #${v.number} (${fm(v.total, v.currency)}, ${v.status}) WOULD get: ${[...gated, ...plain].join('; ')}. Nothing was changed. Show the user, get a yes, then call again with confirm:true.` };
  }
  await writeGate(beforeWrite, 'woocommerce.order.update', { store: c.base, order: v.id });
  if (Object.keys(put).length) await wooCall(c, 'PUT', `/orders/${v.id}`, { json: put, what: `the change to order #${v.number}` });
  let noteId = null;
  if (noteText) noteId = Number((await wooCall(c, 'POST', `/orders/${v.id}/notes`, { json: { note: noteText, customer_note: toCustomer }, what: 'the order note' })).data?.id) || null;
  const back = wooOrderView(await wooLoadOrder(c, v.id));
  const checks = [];
  if (put.status) checks.push(back.status === put.status);
  if (put.shipping) checks.push(Object.entries(put.shipping).every(([k, x]) => String(back.shipping?.[k] ?? '') === x));
  if (put.billing) checks.push(Object.entries(put.billing).every(([k, x]) => String(back.billing?.[k] ?? '') === x));
  if (put.meta_data) checks.push(put.meta_data.every((m) => back.metaData.some((b) => b.key === m.key && JSON.stringify(b.value) === JSON.stringify(m.value))));
  if (noteText) checks.push(!!noteId);
  const verified = checks.every(Boolean);
  const restock = put.status && ['cancelled', 'failed', 'pending'].includes(put.status) ? ' WooCommerce puts back the stock this order had reduced.' : '';
  return { updated: true, verified, order: back, noteId, changes: [...gated, ...plain], note: `Order #${back.number} updated and read back${verified ? '' : ' (BUT the store does not show every change: check it in WooCommerce)'}: ${[...gated, ...plain].join('; ')}. It is now ${back.status}.${restock}` };
}

const OFFLINE_GATEWAYS = new Set(['', 'bacs', 'cheque', 'cod']);

export function wooRefundPlan(v, o = {}) {
  const lines = [], items = [];
  if (o.full === true) {
    for (const l of v.lineItems) if (l.quantity > 0) items.push({ id: l.id, quantity: l.quantity, refund_total: l.total, refund_tax: l.taxes.map((t) => ({ id: t.id, refund_total: Math.abs(t.total) })) });
    if (v.refunded > 0) items.length = 0;
    return { amount: v.refundable, items, lines: [`everything still refundable: ${fm(v.refundable, v.currency)}`] };
  }
  let sum = 0;
  for (const want of (Array.isArray(o.lineItems) ? o.lineItems : [])) {
    const id = String(want?.lineItemId ?? want?.id ?? '').trim();
    const l = v.lineItems.find((x) => String(x.id) === id) || (v.lineItems.filter((x) => x.sku && x.sku === id).length === 1 ? v.lineItems.find((x) => x.sku === id) : null);
    if (!l) fail(`Order #${v.number} has no line ${id || '(none given)'}. Its lines: ${v.lineItems.map((x) => `${x.name} (${x.id}${x.sku ? `, ${x.sku}` : ''})`).join('; ')}. Nothing was refunded.`);
    const q = want.quantity == null ? l.quantity : Math.floor(Number(want.quantity));
    if (!(q >= 1 && q <= l.quantity)) fail(`quantity for ${l.name} must be 1 to ${l.quantity}. Nothing was refunded.`);
    const part = money(l.total * q / l.quantity), tax = l.taxes.map((t) => ({ id: t.id, refund_total: money(Math.abs(t.total) * q / l.quantity) }));
    sum += part + tax.reduce((s, t) => s + t.refund_total, 0);
    items.push({ id: l.id, quantity: q, refund_total: part, refund_tax: tax });
    lines.push(`${q}× ${l.name}`);
  }
  let amount = money(sum);
  if (o.amount != null && o.amount !== '') {
    const a = Number(o.amount);
    if (!(a > 0)) fail('amount must be a sum of money above 0, e.g. "10.00". Nothing was refunded.');
    amount = money(a); lines.push(`${fm(amount, v.currency)} of money${items.length ? ' (instead of what the lines are worth)' : ''}`);
  }
  if (!(amount > 0)) fail('Say what to refund: full:true, lineItems [{lineItemId, quantity}], or amount. Nothing was refunded.');
  return { amount, items, lines };
}
export async function wooRefundOrder(c, o = {}, { beforeWrite = () => {} } = {}) {
  const ord = await wooLoadOrder(c, o.id ?? o.orderId);
  const v = wooOrderView(ord);
  if (!(v.refundable > 0)) fail(`Order #${v.number} has nothing left to refund (${fm(v.total, v.currency)} paid, ${fm(v.refunded, v.currency)} refunded). Nothing was refunded.`);
  if (o.currency && String(o.currency).toUpperCase() !== String(v.currency).toUpperCase()) fail(`This order is in ${v.currency}, not ${String(o.currency).toUpperCase()}. Nothing was refunded.`);
  const plan = wooRefundPlan(v, o);
  if (plan.amount > v.refundable + 0.001) fail(`That is ${fm(plan.amount, v.currency)}, more than the ${fm(v.refundable, v.currency)} still refundable on order #${v.number}. Nothing was refunded.`);
  const apiRefund = o.apiRefund !== false;
  const restock = o.restock !== false && plan.items.length > 0;
  const offline = OFFLINE_GATEWAYS.has(v.paymentMethod);
  const how = apiRefund
    ? (offline ? `Order #${v.number} was paid by ${v.paymentMethodTitle || 'a method with no payment gateway'}, which cannot refund automatically: WooCommerce will REFUSE an automatic refund. Pass apiRefund:false to RECORD the refund in WooCommerce and return the money yourself.` : `WooCommerce sends it back through ${v.paymentMethodTitle || v.paymentMethod} (if that gateway cannot refund automatically, WooCommerce refuses and nothing is recorded).`)
    : 'It is RECORDED in WooCommerce only: no money moves, the store returns it by hand.';
  const amountStr = plan.amount.toFixed(2);
  if (o.confirm !== true) {
    return { needsConfirm: true, refunded: false, order: v, amount: plan.amount, currency: v.currency, confirmAmount: amountStr, apiRefund, restock, gateway: v.paymentMethodTitle || v.paymentMethod || null,
      note: `Refund preview for order #${v.number}: ${fm(plan.amount, v.currency)} (${plan.lines.join('; ')}). ${how}${restock ? ' The refunded items go back into stock (restock:false keeps them out).' : ''} ${fm(v.refundable, v.currency)} is still refundable. Nothing was refunded. Show the user, get a yes, then call again with confirm:true and confirmAmount:"${amountStr}".` };
  }
  if (String(o.confirmAmount ?? '').trim() === '' || Math.abs(Number(o.confirmAmount) - plan.amount) > 0.005) fail(`confirmAmount must be the amount the preview showed. This refund is ${amountStr} ${v.currency}${o.confirmAmount != null ? `, not ${o.confirmAmount}` : ''}: show the user that amount and send confirmAmount:"${amountStr}". Nothing was refunded.`, 409, { confirmAmount: amountStr });
  const rkey = crypto.createHash('sha256').update(JSON.stringify([v.id, amountStr, plan.items.map((i) => [i.id, i.quantity]), String(o.idempotencyKey || '')])).digest('hex').slice(0, 24);
  const prior = await wooCall(c, 'GET', `/orders/${v.id}/refunds`, { query: { per_page: 100 }, what: 'the refunds' }).then((r) => (Array.isArray(r.data) ? r.data : [])).catch(() => []);
  const dup = prior.find((r) => (r.meta_data || []).some((m) => m.key === WOO_REFUND_KEY && m.value === rkey));
  if (dup) return { refunded: true, alreadyDone: true, refundId: Number(dup.id), amount: money(dup.amount), currency: v.currency, order: v, note: `This exact refund (${fm(money(dup.amount), v.currency)} on order #${v.number}) was already made (refund ${dup.id}). Nothing was refunded twice. To make the same refund again on purpose, call again with idempotencyKey set to any new text.` };
  await writeGate(beforeWrite, 'woocommerce.order.refund', { store: c.base, order: v.id, amount: amountStr });
  const body = { amount: amountStr, reason: String(o.reason || '').slice(0, 500) || undefined, api_refund: apiRefund, api_restock: restock, meta_data: [{ key: WOO_REFUND_KEY, value: rkey }], ...(plan.items.length ? { line_items: plan.items } : {}) };
  let made;
  try { made = (await wooCall(c, 'POST', `/orders/${v.id}/refunds`, { json: body, what: `the refund on order #${v.number}` })).data; }
  catch (e) {
    if (apiRefund && /does not support automatic refunds|refund failed|gateway/i.test(e.message)) fail(`${v.paymentMethodTitle || 'This order\'s payment method'} cannot refund automatically, so WooCommerce refused and nothing was refunded or restocked. Return the money yourself, then call again with apiRefund:false to record the refund in WooCommerce.`, 400, { wooCode: e.wooCode, gatewayCannotRefund: true });
    if (apiRefund && e.status === 400) fail(`${e.message.replace(/ Nothing was changed\.$/, '')}. Nothing was refunded. If the payment method cannot refund automatically, return the money yourself and call again with apiRefund:false to record it.`, 400, { wooCode: e.wooCode });
    throw e;
  }
  const back = wooOrderView(await wooLoadOrder(c, v.id));
  const verified = Math.abs(back.refunded - (v.refunded + plan.amount)) < 0.01;
  return { refunded: true, verified, refundId: Number(made?.id) || null, amount: money(made?.amount ?? plan.amount), currency: v.currency, refundedPayment: made?.refunded_payment === true, order: back,
    note: `Refunded ${fm(plan.amount, v.currency)} on order #${back.number}${made?.refunded_payment === true ? ` through ${v.paymentMethodTitle || v.paymentMethod}` : apiRefund ? '' : ' (recorded only: return the money yourself)'}; read back: ${fm(back.refunded, back.currency)} refunded in total, order now ${back.status}.${restock ? ' The items went back into stock.' : ''}${verified ? '' : ' The order does not show the new total yet: check it in WooCommerce before trying again.'}` };
}

const stockRow = (p, parent = null) => ({ productId: Number(parent?.id ?? (p.parent_id || p.id)), variationId: parent || p.type === 'variation' ? Number(p.id) : null,
  name: parent ? `${parent.name} – ${(p.attributes || []).map((a) => a.option).filter(Boolean).join(', ') || p.sku || p.id}` : String(p.name || ''), sku: p.sku || null,
  manageStock: p.manage_stock, stockQuantity: p.stock_quantity == null ? null : Number(p.stock_quantity), stockStatus: p.stock_status || null, backorders: p.backorders || null, type: parent ? 'variation' : p.type || null });
export const wooStockLine = (r) => `${r.name}${r.sku ? ` [${r.sku}]` : ''}: ${r.manageStock === true ? `${r.stockQuantity} in stock` : r.manageStock === 'parent' ? 'stock kept on the parent product' : `stock not tracked (${r.stockStatus || 'no status'})`}${r.variationId ? ` (variation ${r.variationId} of ${r.productId})` : ` (product ${r.productId})`}`;

async function resolveItem(c, ref = {}) {
  const pid = ref.productId != null && ref.productId !== '' ? String(ref.productId).replace(/\D/g, '') : '';
  const vid = ref.variationId != null && ref.variationId !== '' ? String(ref.variationId).replace(/\D/g, '') : '';
  if (vid) {
    if (pid) { const { data } = await wooCall(c, 'GET', `/products/${pid}/variations/${vid}`, { what: `variation ${vid}` }); const { data: par } = await wooCall(c, 'GET', `/products/${pid}`, { what: `product ${pid}` }); return { item: data, parent: par }; }
    const { data } = await wooCall(c, 'GET', `/products/${vid}`, { what: `variation ${vid}` });
    if (data?.type !== 'variation' && !data?.parent_id) return { item: data, parent: null };
    const { data: par } = await wooCall(c, 'GET', `/products/${data.parent_id}`, { what: `product ${data.parent_id}` });
    const { data: vv } = await wooCall(c, 'GET', `/products/${data.parent_id}/variations/${vid}`, { what: `variation ${vid}` });
    return { item: vv, parent: par };
  }
  if (pid) return { item: (await wooCall(c, 'GET', `/products/${pid}`, { what: `product ${pid}` })).data, parent: null };
  const sku = String(ref.sku ?? '').trim();
  if (!sku) fail('Name each item by productId, variationId or sku. Nothing was changed.');
  const { data } = await wooCall(c, 'GET', '/products', { query: { sku, per_page: 10 }, what: `SKU ${sku}` });
  const hits = (Array.isArray(data) ? data : []).filter((p) => String(p.sku) === sku);
  if (hits.length === 1) { const p = hits[0]; if (p.type === 'variation' && p.parent_id) { const { data: par } = await wooCall(c, 'GET', `/products/${p.parent_id}`, { what: 'the parent product' }); return { item: p, parent: par }; } return { item: p, parent: null }; }
  if (hits.length > 1) fail(`More than one product has SKU ${sku}. Name it by productId. Nothing was changed.`);
  fail(`No product or variation has SKU ${sku}. Nothing was changed.`, 404);
}
export async function wooGetStock(c, o = {}) {
  const { item, parent } = await resolveItem(c, o);
  const rows = [stockRow(item, parent)];
  if (!parent && item.type === 'variable') {
    const { data } = await wooCall(c, 'GET', `/products/${item.id}/variations`, { query: { per_page: 100 }, what: 'the variations' });
    for (const v of (Array.isArray(data) ? data : [])) rows.push(stockRow(v, item));
  }
  return { items: rows, lines: rows.map(wooStockLine), note: `${rows.length} item(s), read from the store now.` };
}

export async function wooSetStock(c, o = {}, { beforeWrite = () => {} } = {}) {
  const mode = String(o.mode || 'set').toLowerCase();
  if (!['set', 'adjust'].includes(mode)) fail('mode is set or adjust. Nothing was changed.');
  const list = Array.isArray(o.changes) ? o.changes : [];
  if (!list.length) fail('changes is a list of { productId or variationId or sku, quantity }. Nothing was changed.');
  if (list.length > WOO_STOCK_MAX) fail(`At most ${WOO_STOCK_MAX} changes a call. Nothing was changed.`);
  const plan = [];
  for (const ch of list) {
    const q = Number(ch.quantity);
    if (!Number.isInteger(q) || (mode === 'set' && q < 0)) fail(`quantity must be a whole number${mode === 'set' ? ' of 0 or more' : ''} (it was ${JSON.stringify(ch.quantity)}). Nothing was changed.`);
    let { item, parent } = await resolveItem(c, ch);
    if (parent && item.manage_stock === 'parent') { item = parent; parent = null; }
    const row = stockRow(item, parent);
    if (row.type === 'variable' && row.manageStock !== true) fail(`${row.name} is a variable product whose stock is kept per variation. Name the variation (variationId or its sku). Nothing was changed.`);
    const now = row.manageStock === true ? (row.stockQuantity ?? 0) : null;
    const after = mode === 'set' ? q : (now ?? 0) + q;
    if (after < 0 && row.backorders === 'no') fail(`${row.name} would go to ${after}, below 0, and the product does not allow backorders. Nothing was changed.`);
    plan.push({ ...row, now, after, tracked: row.manageStock === true, expected: ch.expected == null || ch.expected === '' ? undefined : Number(ch.expected) });
  }
  const words = plan.map((p) => `${p.name}${p.sku ? ` [${p.sku}]` : ''}: ${p.tracked ? `${p.now} → ${p.after}` : `stock not tracked now → tracking ON at ${p.after}`}`);
  if (o.confirm !== true) return { needsConfirm: true, changed: false, mode, changes: plan.map(({ expected, ...p }) => p), note: `WOULD change stock: ${words.join('; ')}. Nothing was changed. Show the user, get a yes, then call again with confirm:true and each change's expected set to its "now" number (null where stock is not tracked yet), so a sale in between is refused instead of overwritten.` };
  const stale = plan.filter((p) => p.tracked && p.expected !== p.now);
  if (stale.length) fail(`The store's count changed since the preview, or expected is missing: ${stale.map((p) => `${p.name} is now ${p.now}${p.expected !== undefined ? ` (expected ${p.expected})` : ' (send expected)'}`).join('; ')}. Nothing was changed. Preview again and confirm the new numbers.`, 409);
  await writeGate(beforeWrite, 'woocommerce.stock.change', { store: c.base, changes: plan.length });
  const byParent = new Map(), simple = [];
  for (const p of plan) { const body = { id: p.variationId || p.productId, stock_quantity: p.after, ...(p.tracked ? {} : { manage_stock: true }) }; if (p.variationId) (byParent.get(p.productId) || byParent.set(p.productId, []).get(p.productId)).push(body); else simple.push(body); }
  const errs = [];
  const take = (d) => { for (const u of d?.update || []) if (u?.error) errs.push(`${u.id}: ${wooScrub(u.error.message || u.error.code)}`); };
  if (simple.length) take((await wooCall(c, 'POST', '/products/batch', { json: { update: simple }, what: 'the stock change' })).data);
  for (const [pid, upd] of byParent) take((await wooCall(c, 'POST', `/products/${pid}/variations/batch`, { json: { update: upd }, what: 'the stock change' })).data);
  const back = [];
  for (const p of plan) { const r = await resolveItem(c, { productId: p.productId, variationId: p.variationId }); const row = stockRow(r.item, r.parent); back.push({ ...row, wanted: p.after, ok: row.manageStock === true && row.stockQuantity === p.after }); }
  const verified = back.every((b) => b.ok) && !errs.length;
  return { changed: true, verified, mode, changes: back, errors: errs, note: `Stock changed and read back: ${back.map((b) => `${b.name}${b.sku ? ` [${b.sku}]` : ''} now ${b.stockQuantity}${b.ok ? '' : ` (wanted ${b.wanted})`}`).join('; ')}.${errs.length ? ` WooCommerce refused: ${errs.join('; ')}.` : ''}` };
}

/**
 * A connection over fetch: `{ base, key, secret, root?, auth? }` + a `http` that never follows
 * redirects (a redirect to another host would carry the key). Call wooDiscover() first to learn
 * `root` and `auth`, or pass them.
 */
export function wooConnection({ base, key, secret, root = 'wp-json', auth, fetch, storeName = '', now } = {}) {
  const b = normalizeWooStoreUrl(base);
  if (!b) fail('Pass base: the store address, e.g. https://yourstore.com.');
  const refusal = wooStoreRefusal(b) || wooKeyRefusal({ consumerKey: key, consumerSecret: secret });
  if (refusal) fail(refusal);
  return { http: wooFetchHttp(fetch), base: b, root, key, secret, auth: auth || (b.startsWith('http://') ? 'oauth1' : 'basic'), storeName, ...(now ? { now } : {}) };
}
/** `http(url, { method, headers, data })` over fetch → `{ status, json, headers, text }` (status 0 + err on a network failure). */
export function wooFetchHttp(fetch) {
  const f = fetchOf(fetch);
  return async (url, { method = 'GET', headers = {}, data } = {}) => {
    try {
      const res = await f(url, { method, headers, ...(data !== undefined ? { body: data } : {}), redirect: 'manual' });
      const text = await res.text();
      let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      const h = {}; if (res.headers?.forEach) res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; }); else Object.assign(h, res.headers || {});
      return { status: res.status, json, headers: h, text };
    } catch (e) { return { status: 0, json: null, headers: {}, text: '', err: String(e?.message || 'network error') }; }
  };
}
