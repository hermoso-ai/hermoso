import { fail, isAuthored, sleepMs } from '../internal.js';
import { shopifyErrorsOf, shopifyNoteVendorError } from './gql-error.js';
import { shopifyThrottleWaitMs } from './client.js';

/** Each need: the scopes that satisfy it (a write scope includes its read) and the words a merchant reads. */
export const SHOPIFY_SCOPE_NEEDS = Object.freeze({
  orders: { ok: ['read_orders', 'write_orders'], words: 'read orders', scope: 'read_orders' },
  orders_write: { ok: ['write_orders'], words: 'change orders', scope: 'write_orders' },
  customers: { ok: ['read_customers', 'write_customers'], words: 'read customers', scope: 'read_customers' },
  discounts_read: { ok: ['read_discounts', 'write_discounts'], words: 'read discount codes', scope: 'read_discounts' },
  discounts_write: { ok: ['write_discounts'], words: 'manage discount codes', scope: 'write_discounts' },
  inventory_read: { ok: ['read_inventory', 'write_inventory'], words: 'read inventory', scope: 'read_inventory' },
  inventory_write: { ok: ['write_inventory'], words: 'change inventory', scope: 'write_inventory' },
  locations: { ok: ['read_locations', 'write_locations'], words: 'read store locations', scope: 'read_locations' },
  products_read: { ok: ['read_products', 'write_products'], words: 'read products', scope: 'read_products' },
  none: { ok: [], words: '', scope: '' },
});

/** The sentence for a token that lacks a scope. */
export const shopifyScopeMessage = (need, nothing = '') => {
  const n = SHOPIFY_SCOPE_NEEDS[need] || SHOPIFY_SCOPE_NEEDS.orders;
  return `This store's access token does not carry the ${n.scope} scope, which is needed to ${n.words}. Add it to the app that issued the token, approve it on the store, and use the new token.${nothing ? ` Nothing was ${nothing}.` : ''}`;
};

/** null when the stored grant covers `need` (or the grant is unknown: Shopify answers for itself). */
export function shopifyScopeRefusal(granted, need = 'orders', nothing = '') {
  if (need === 'none' || granted == null || String(granted).trim() === '') return null;
  const have = new Set(String(granted).split(',').map((s) => s.trim()).filter(Boolean));
  return (SHOPIFY_SCOPE_NEEDS[need]?.ok || []).some((s) => have.has(s)) ? null : shopifyScopeMessage(need, nothing);
}
export const shopifyHasScope = (granted, need) => granted != null && String(granted).trim() !== '' && shopifyScopeRefusal(granted, need) === null;

/** "This app is not approved to use the phoneNumber field." / "…to access the Order object". */
export const isPcdError = (x) => /not approved to (use|access)/i.test(String(x?.message || ''));
export const isAccessDenied = (x) => x?.extensions?.code === 'ACCESS_DENIED' || /access denied/i.test(String(x?.message || ''));
export const isThrottled = (x) => x?.extensions?.code === 'THROTTLED' || /throttled/i.test(String(x?.message || ''));

export const SHOPIFY_PCD_REFUSAL = 'Shopify has not approved this app to read the store’s orders and customers (protected customer data). Nothing was read, so this is not a sign the store has no orders.';
export const SHOPIFY_PCD_FIELDS = 'Shopify has not approved access to customer names and emails for this app, so they are not shown. That does not mean the buyers have none.';

/**
 * Classify a caught Shopify error without calling anything: what kind it is and what to say.
 * `kind` is one of throttled | protected_data | access_denied | frozen | rate_limited |
 * refused | unreachable | auth.
 */
export function shopifyErrorKind(e) {
  const errs = shopifyErrorsOf(e);
  const st = Number(e?.status || e?.response?.code || e?.response?.status) || 0;
  if (errs.length && errs.every(isThrottled)) return 'throttled';
  if (errs.length && errs.every(isPcdError)) return 'protected_data';
  if (errs.some(isAccessDenied)) return 'access_denied';
  if (st === 401) return 'auth';
  if (st === 402) return 'frozen';
  if (st === 429) return 'rate_limited';
  if (String(errs[0]?.message || '').trim()) return 'refused';
  return 'unreachable';
}

/**
 * One GraphQL call. Returns `{ data, withheld: [path] }`.
 * @param {object} c  `{ shop, request, granted?, sleep?, onVendorError? }`
 * @param {string} query
 * @param {object} [variables]
 * @param {object} [o]
 * @param {string} [o.need]     a key of SHOPIFY_SCOPE_NEEDS
 * @param {string} [o.top]      the top-level field whose absence means nothing was read
 * @param {string} [o.nothing]  "created", "changed"… appended as "Nothing was X." on refusals of writes
 * @param {number} [o.retries]  throttle retries (default 3)
 */
export async function shopifyGql(c, query, variables = {}, { need = 'orders', top = '', nothing = '', retries = 3 } = {}) {
  const pre = shopifyScopeRefusal(c.granted, need, nothing);
  if (pre) fail(pre, 403, { reapprove: true, scope: SHOPIFY_SCOPE_NEEDS[need]?.scope });
  const sleep = c.sleep || sleepMs;
  const op = (/^\s*(?:query|mutation)\s+(\w+)/.exec(query) || [])[1] || 'shopify';
  const tail = nothing ? ` Nothing was ${nothing}.` : '';
  for (let attempt = 0; ; attempt++) {
    try { return { data: await c.request(query, variables), withheld: [] }; }
    catch (e) {
      if (isAuthored(e)) throw e;
      const errs = shopifyErrorsOf(e);
      const v = shopifyNoteVendorError(c, op, e);
      const vx = { vendorDetail: v.text, shopifyCodes: v.codes };
      const kind = shopifyErrorKind(e);
      if (kind === 'throttled' && attempt < retries) { await sleep(shopifyThrottleWaitMs(e?.cost) ?? 2000 * (attempt + 1)); continue; }
      if (kind === 'protected_data') {
        const data = e?.body?.data ?? e?.data ?? null;
        const paths = errs.map((x) => (Array.isArray(x.path) ? x.path.join('.') : String(x.message || '')));
        if (!data || (top && data[top] == null)) fail(SHOPIFY_PCD_REFUSAL, 403, { protectedData: true, withheld: paths, ...vx });
        return { data, withheld: paths };
      }
      if (kind === 'access_denied') fail(shopifyScopeMessage(need === 'none' ? 'orders' : need, nothing), 403, { reapprove: true, scope: SHOPIFY_SCOPE_NEEDS[need]?.scope, ...vx });
      if (kind === 'auth') fail(`Shopify no longer accepts this store's access token (HTTP 401): it was revoked or the app was uninstalled. Issue a new token.${tail}`, 401, { notConnected: true, ...vx });
      if (kind === 'frozen') fail(`Shopify says this store is frozen (unpaid or paused), so it cannot be ${nothing ? 'changed' : 'read'} until the store is active again.${tail}`, 400, vx);
      if (kind === 'throttled' || kind === 'rate_limited') fail(`Shopify is rate-limiting this store right now. Wait a minute and try again.${tail}`, 429, { retryAfter: e?.retryAfter || null, ...vx });
      if (kind === 'refused') fail(`Shopify refused that: ${String(errs[0].message).trim().slice(0, 300)}.${tail}`, 400, vx);
      throw Object.assign(new Error(`Shopify did not answer (${String(e?.message || 'network error').slice(0, 120)}).${tail || ' Nothing was changed.'} Try again in a moment.`), { status: 502, ...vx });
    }
  }
}

/**
 * A mutation's `userErrors` in Shopify's own words, field named. Throws when there are any:
 * Shopify changed nothing when it refused.
 */
export function shopifyUserErrs(payload, { key = 'userErrors', nothing = 'changed' } = {}) {
  const errs = Array.isArray(payload?.[key]) ? payload[key] : [];
  if (!errs.length) return;
  const said = errs.slice(0, 3).map((x) => `${Array.isArray(x?.field) && x.field.length ? `${x.field.join('.')}: ` : ''}${String(x?.message || x?.code || '').trim().replace(/\.+$/, '')}`).filter(Boolean).join('; ');
  fail(`Shopify refused that: ${said.slice(0, 400) || 'no reason given'}. Nothing was ${nothing}.`, 400, { shopifyCodes: errs.map((x) => x?.code).filter(Boolean), userErrors: errs });
}
