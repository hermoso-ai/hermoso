import { fetchOf } from '../internal.js';

export const SHOPIFY_API_VERSION = '2026-10';
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** `mystore`, `mystore.myshopify.com`, `https://mystore.myshopify.com/admin` → `mystore.myshopify.com`, or ''. */
export function normalizeShopDomain(v) {
  let s = String(v ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (s && !s.includes('.')) s = `${s}.myshopify.com`;
  return SHOP_RE.test(s) ? s : '';
}

/**
 * How long to wait before retrying a throttled call, from Shopify's own cost extension:
 * `{ requestedQueryCost, throttleStatus: { currentlyAvailable, restoreRate } }`. null when the
 * answer carried no cost information.
 */
export function shopifyThrottleWaitMs(cost) {
  const t = cost?.throttleStatus;
  const need = Number(cost?.requestedQueryCost);
  const have = Number(t?.currentlyAvailable);
  const rate = Number(t?.restoreRate);
  if (!Number.isFinite(need) || !Number.isFinite(have) || !(rate > 0)) return null;
  const deficit = Math.max(0, need - have);
  return Math.ceil((deficit / rate) * 1000) + 250;
}

/**
 * @param {object} o
 * @param {string} o.shop          the store's myshopify.com domain
 * @param {string} o.accessToken   the store's Admin API access token
 * @param {string} [o.apiVersion]  Admin API version (default SHOPIFY_API_VERSION)
 * @param {string} [o.granted]     the scopes string the token was granted (enables friendly pre-checks)
 * @param {Function} [o.fetch]
 * @param {Function} [o.onVendorError]  receives a redacted digest of every failed call
 * @param {Function} [o.sleep]
 */
export function shopifyAdminClient({ shop, accessToken, apiVersion = SHOPIFY_API_VERSION, granted = null, fetch, onVendorError, sleep } = {}) {
  const host = normalizeShopDomain(shop);
  if (!host) throw Object.assign(new Error(`“${String(shop ?? '').slice(0, 80)}” is not a Shopify store domain. Pass the store's myshopify.com address, e.g. my-store.myshopify.com.`), { status: 400 });
  if (!accessToken) throw Object.assign(new Error('Pass accessToken: the store’s Admin API access token.'), { status: 400 });
  const f = fetchOf(fetch);
  const url = `https://${host}/admin/api/${apiVersion}/graphql.json`;
  let lastCost = null;
  async function request(query, variables = {}) {
    let res;
    try {
      res = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Shopify-Access-Token': accessToken }, body: JSON.stringify({ query, variables }) });
    } catch (e) {
      throw Object.assign(new Error(`Shopify did not answer (${String(e?.message || 'network error').slice(0, 120)})`), { status: 0, code: e?.code });
    }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    lastCost = json?.extensions?.cost || null;
    const errs = Array.isArray(json?.errors) ? json.errors : json?.errors ? [{ message: typeof json.errors === 'string' ? json.errors : JSON.stringify(json.errors) }] : [];
    if (!res.ok || errs.length) {
      const msg = errs[0]?.message || (typeof json?.error === 'string' ? json.error : '') || `HTTP ${res.status}`;
      throw Object.assign(new Error(msg), { status: res.ok ? 0 : res.status, errors: errs, body: { data: json?.data ?? null, errors: { graphQLErrors: errs } }, cost: lastCost, retryAfter: Number(res.headers?.get?.('retry-after')) || null });
    }
    return json?.data ?? null;
  }
  return { shop: host, granted, request, onVendorError, sleep, get lastCost() { return lastCost; } };
}
