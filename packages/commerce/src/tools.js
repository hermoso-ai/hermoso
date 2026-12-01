
import * as shopify from './shopify/index.js';
import * as merchant from './merchant/index.js';
import * as meta from './meta/index.js';
import * as woo from './woocommerce/index.js';
import { normalizeFrom } from './product-catalog.js';
import { memoryStore, fail } from './internal.js';

const GROUP = 'commerce';
const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: true };
const OUTWARD = { readOnlyHint: false, destructiveHint: false, openWorldHint: true, outward: true };
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: true };

const S = (description) => ({ type: 'string', description });
const N = (description) => ({ type: 'number', description });
const I = (description) => ({ type: 'integer', description });
const B = (description) => ({ type: 'boolean', description });
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });

const CONFIRM = B('Set by the host once the user has approved this exact change. Do not set it yourself.');
const PREVIEW = B('true: show exactly what would change and change nothing (no approval needed).');

const s = (v) => String(v ?? '').trim();
const pick = (a, keys) => Object.fromEntries(keys.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
const lines = (list, n = 15) => (Array.isArray(list) && list.length ? `\n${list.slice(0, n).map((l) => (String(l).startsWith('•') ? l : `• ${l}`)).join('\n')}${list.length > n ? `\n…and ${list.length - n} more` : ''}` : '');
const noteOf = (out) => out?.note || out?.summary || '';
const asNote = (out) => noteOf(out) || JSON.stringify(out).slice(0, 1500);

/** A gate that steps aside for a preview call, else asks for approval of `kind` with `summary(args)`. */
const gateUnlessPreview = (kind, summary) => (a = {}) => (a.preview === true ? null : { kind, summary: summary(a) });

function notConnected(platform, how) {
  fail(`${platform} is not connected. ${how}`, 401, { notConnected: true });
}

/**
 * The commerce tools.
 * @param {object} [options]
 * @param {object} [options.shopify]      a Shopify client (shopifyAdminClient) or `{ shop, accessToken, granted? }`
 * @param {object} [options.merchant]     a Merchant client (merchantClient) or `{ accessToken | getAccessToken, merchantCenterId? }`
 * @param {Function|object} [options.meta] a Graph caller (metaGraph) or `{ accessToken }`
 * @param {object} [options.woocommerce]  a WooCommerce connection (wooConnection) or `{ base, key, secret, root?, auth? }`
 * @param {object} [options.credentials]  a credential store: `get(account, provider)` for shopify | google_merchant | meta | woocommerce
 * @param {object} [options.cartRecovery] `{ send, alert, stop, now?, minuteMs? }` handed to createCartRecovery (send delivers a recovery message)
 * @param {object} [options.store]        `{ get, set, update }` for cart-recovery records and catalog-sync state (default: in memory)
 * @param {Function} [options.fetch]      fetch for every platform (default: global fetch)
 * @param {Function} [options.sleep]      wait function (tests shorten waits)
 * @param {object} [options.env]          environment (default process.env)
 */
export function createCommerceTools(options = {}) {
  const env = options.env || (typeof process !== 'undefined' ? process.env : {}) || {};
  const store = options.store || memoryStore();
  const cache = new Map();
  const accountOf = (ctx) => s(ctx?.account) || 'default';

  async function stored(ctx, ...providers) {
    const cs = options.credentials;
    if (!cs || typeof cs.get !== 'function') return null;
    for (const p of providers) { const v = await cs.get(accountOf(ctx), p); if (v) return v; }
    return null;
  }
  async function memo(key, ctx, build) {
    const k = `${key}:${accountOf(ctx)}`;
    if (!cache.has(k)) cache.set(k, await build());
    return cache.get(k);
  }

  const shopifyClient = (ctx) => memo('shopify', ctx, async () => {
    const o = options.shopify;
    if (o && typeof o.request === 'function' && o.shop) return o;
    const c = { ...(await stored(ctx, 'shopify')), ...(o || {}) };
    const shop = s(c.shop || env.SHOPIFY_SHOP);
    const accessToken = s(c.accessToken || env.SHOPIFY_ACCESS_TOKEN || env.SHOPIFY_TOKEN);
    if (!shop || !accessToken) notConnected('Shopify', 'Pass getTools({ shopify: { shop, accessToken } }) (an Admin API token for my-store.myshopify.com), store "shopify" credentials, or set SHOPIFY_SHOP and SHOPIFY_ACCESS_TOKEN.');
    const client = shopify.shopifyAdminClient({ shop, accessToken, granted: c.granted ?? (env.SHOPIFY_SCOPES || null), fetch: c.fetch || options.fetch });
    return options.sleep ? { ...client, sleep: options.sleep } : client;
  });

  const merchantCtx = (ctx) => memo('merchant', ctx, async () => {
    const o = options.merchant;
    if (o && typeof o.call === 'function') return { m: o, merchantCenterId: s(o.merchantCenterId || env.GOOGLE_MERCHANT_CENTER_ID) };
    const c = { ...(await stored(ctx, 'google_merchant', 'merchant')), ...(o || {}) };
    const accessToken = s(c.accessToken || env.GOOGLE_MERCHANT_ACCESS_TOKEN);
    if (!accessToken && typeof c.getAccessToken !== 'function') notConnected('Google Merchant Center', 'Pass getTools({ merchant: { accessToken } }) (an OAuth token with the content scope), store "google_merchant" credentials, or set GOOGLE_MERCHANT_ACCESS_TOKEN.');
    const m = merchant.merchantClient({ accessToken: accessToken || undefined, getAccessToken: c.getAccessToken, fetch: c.fetch || options.fetch });
    return { m, merchantCenterId: s(c.merchantCenterId || env.GOOGLE_MERCHANT_CENTER_ID) };
  });
  async function merchantFor(ctx, a) {
    const { m, merchantCenterId } = await merchantCtx(ctx);
    const id = s(a.merchantCenterId) || merchantCenterId;
    if (!id) fail('Pass merchantCenterId (merchant_list_accounts lists them), or set a default with GOOGLE_MERCHANT_CENTER_ID.');
    return { m, input: { ...a, merchantCenterId: id } };
  }

  const metaGraph = (ctx) => memo('meta', ctx, async () => {
    const o = options.meta;
    if (typeof o === 'function') return o;
    const c = { ...(await stored(ctx, 'meta')), ...(o || {}) };
    const accessToken = s(c.accessToken || env.META_ACCESS_TOKEN);
    if (!accessToken) notConnected('Meta', 'Pass getTools({ meta: { accessToken } }) (a token with catalog_management), store "meta" credentials, or set META_ACCESS_TOKEN.');
    return meta.metaGraph({ accessToken, fetch: c.fetch || options.fetch });
  });

  const wooConn = (ctx) => memo('woocommerce', ctx, async () => {
    const o = options.woocommerce;
    if (o && typeof o.http === 'function' && o.base) return o;
    const c = { ...(await stored(ctx, 'woocommerce')), ...(o || {}) };
    const base = s(c.base || c.url || env.WOOCOMMERCE_URL);
    const key = s(c.key || c.consumerKey || env.WOOCOMMERCE_KEY);
    const secret = s(c.secret || c.consumerSecret || env.WOOCOMMERCE_SECRET);
    if (!base || !key || !secret) notConnected('WooCommerce', 'Pass getTools({ woocommerce: { base, key, secret } }) (a Read/Write REST key from WooCommerce ▸ Settings ▸ Advanced ▸ REST API), store "woocommerce" credentials, or set WOOCOMMERCE_URL, WOOCOMMERCE_KEY and WOOCOMMERCE_SECRET.');
    return woo.wooConnection({ base, key, secret, root: c.root, auth: c.auth, storeName: c.storeName || '', fetch: c.fetch || options.fetch });
  });

  const recovery = (ctx) => memo('cart-recovery', ctx, async () => {
    const r = options.cartRecovery || {};
    return shopify.createCartRecovery({ client: await shopifyClient(ctx), store, send: r.send, alert: r.alert, stop: r.stop, account: ctx?.account || null,
      ...(typeof r.now === 'function' ? { now: r.now } : {}), ...(r.minuteMs ? { minuteMs: r.minuteMs } : {}) });
  });

  const catalogCtx = async (ctx, catalogId) => {
    const id = s(catalogId).replace(/[^0-9]/g, '');
    if (!id) fail('Pass catalogId: the numeric catalog id from meta_list_catalogs.');
    return { graph: await metaGraph(ctx), catalogId: id, ...(options.sleep ? { sleep: options.sleep } : {}), ...(options.batchWaitMs != null ? { batchWaitMs: options.batchWaitMs } : {}) };
  };

  const PERIOD = {
    days: I('The last N days (default 30). Shopify shows apps the last 60 days of orders unless the token has read_all_orders.'),
    from: S('Start date, e.g. 2026-10-01 (instead of days).'),
    to: S('End date, e.g. 2026-10-31.'),
  };
  const MC_ID = S('Merchant Center account id (merchant_list_accounts). Optional when a default is configured.');
  const MONEY = { type: 'object', properties: { value: N('Amount, e.g. 19.99'), currencyCode: S('ISO 4217 code, e.g. USD') }, required: ['currencyCode'], additionalProperties: false };
  const MC_ATTRS = {
    title: S('Product title.'), description: S('Product description.'), link: S('Product page URL.'), imageLink: S('Main image URL.'),
    availability: S('in_stock, out_of_stock, preorder or backorder.'), condition: S('new, refurbished or used.'), brand: S('Brand name.'),
    gtin: S('GTIN / barcode.'), mpn: S('Manufacturer part number.'), price: MONEY, salePrice: MONEY,
  };
  const META_PRODUCT = {
    type: 'object',
    description: 'The product fields to set. A new product needs retailerId, name, url, imageUrl, price and currency.',
    properties: {
      retailerId: S('Your SKU / id for the product, unique in the catalog.'), name: S('Title.'), description: S('Description.'),
      url: S('Product page URL.'), imageUrl: S('Main image URL.'), additionalImageUrls: { type: 'array', items: { type: 'string' } },
      price: N('Price, e.g. 19.99.'), salePrice: N('Sale price, below price.'), currency: S('Three-letter code, e.g. USD.'),
      availability: S('in stock, out of stock, preorder, available for order or discontinued.'), condition: S('new, refurbished, used…'),
      brand: S('Brand.'), visibility: S('published or staging.'), inventory: I('Quantity in stock.'),
    },
    additionalProperties: true,
  };
  const PRICE_KEYS = ['price', 'salePrice', 'availability', 'regularPrice', 'compareAtPrice', 'percentOff', 'amountOff'];
  const touchesPrice = (o) => !!o && PRICE_KEYS.some((k) => o[k] !== undefined && o[k] !== null && o[k] !== '');

  const shopifySummary = (out) => `${asNote(out)}${lines((out?.orders || []).map((o) => `${o.name} · ${o.createdAt?.slice(0, 10) || ''} · ${o.total ? `${o.total.amount} ${o.total.currency}` : ''} · ${o.financialStatus || ''}${o.discountCodes?.length ? ` · code ${o.discountCodes.join(', ')}` : ''}${o.attribution?.lastVisit?.utm?.campaign ? ` · campaign ${o.attribution.lastVisit.utm.campaign}` : ''}`))}`;

  return [
    {
      name: 'shopify_list_orders', group: GROUP,
      description: 'List the Shopify store\'s orders for a period (newest first, with totals, discount codes and the campaign of the last visit), or read one order in full by number (#1001) or id.',
      inputSchema: obj({ id: S('One order: its number as the store shows it (#1001) or its gid.'), ...PERIOD,
        status: S('open, closed, cancelled or not_closed.'), financialStatus: S('paid, pending, refunded, partially_refunded…'),
        discountCode: S('Only orders that used this code.'), limit: I('Up to 50 (default 25).'), cursor: S('Next page cursor from a previous call.') }),
      annotations: READ,
      run: async (a, ctx) => shopify.shopifyListOrders(await shopifyClient(ctx), a),
      summarize: (out) => (out?.order ? asNote(out) : shopifySummary(out)),
    },
    {
      name: 'shopify_sales_report', group: GROUP,
      description: 'Sales for a period on the Shopify store, totalled and broken down by discount code, UTM source / medium / campaign and sales channel. Pass the codes and campaigns you run to see what they brought in.',
      inputSchema: obj({ ...PERIOD, codes: { type: 'array', items: { type: 'string' }, description: 'Discount codes to track.' },
        campaigns: { type: 'array', items: { type: 'string' }, description: 'utm_campaign values to track.' }, includeTest: B('Count test orders (default false).') }),
      annotations: READ,
      run: async (a, ctx) => shopify.shopifySalesReport(await shopifyClient(ctx), a),
      summarize: asNote,
    },
    {
      name: 'shopify_list_discounts', group: GROUP,
      description: 'List the Shopify store\'s discount codes with their value, status, usage and end date.',
      inputSchema: obj({ status: { type: 'string', enum: ['active', 'expired', 'scheduled'] }, search: S('Match the discount title.'), limit: I('Up to 50 (default 25).'), cursor: S('Next page cursor.') }),
      annotations: READ,
      run: async (a, ctx) => shopify.shopifyListDiscounts(await shopifyClient(ctx), a),
      summarize: (out) => `${asNote(out)}${lines((out?.codes || []).map((c) => c.line))}`,
    },
    {
      name: 'shopify_create_discount', group: GROUP,
      description: 'Create a live Shopify discount code (percent or fixed amount off, optional minimum, dates and usage limits). Customers can use it at checkout, so it needs the user\'s approval; preview:true shows it first.',
      inputSchema: obj({
        code: S('What customers type at checkout, e.g. SUMMER20 (no spaces).'), title: S('Internal title (default: the code).'),
        percentOff: N('e.g. 20 for 20% off.'), amountOff: N('Fixed amount off in the store\'s currency.'), appliesOnEachItem: B('amountOff applies to each item rather than the order.'),
        minSubtotal: N('Minimum order subtotal.'), minQuantity: I('Minimum number of items.'),
        startsAt: S('Start (default now), e.g. 2026-12-01.'), endsAt: S('End, e.g. 2026-12-31.'), usageLimit: I('Total uses allowed.'), oncePerCustomer: B('One use per customer.'),
        productIds: { type: 'array', items: { type: 'string' }, description: 'Limit to these products.' }, variantIds: { type: 'array', items: { type: 'string' } },
        preview: PREVIEW, confirm: CONFIRM,
      }, ['code']),
      annotations: OUTWARD,
      gate: gateUnlessPreview('outward', (a) => `Creates the live discount code "${s(a.code)}" on the Shopify store${a.percentOff != null ? ` (${a.percentOff}% off)` : a.amountOff != null ? ` (${a.amountOff} off)` : ''}; customers can use it at checkout.`),
      run: async (a, ctx) => shopify.shopifyCreateDiscount(await shopifyClient(ctx), { ...a, confirm: a.preview === true ? false : a.confirm === true }),
      summarize: asNote,
    },
    {
      name: 'shopify_disable_discount', group: GROUP,
      description: 'Stop a Shopify discount code working at checkout, now (it can be switched back on in Shopify admin). Customers are affected, so it needs approval.',
      inputSchema: obj({ code: S('The code customers type.'), id: S('Or the discount id.'), preview: PREVIEW, confirm: CONFIRM }),
      annotations: OUTWARD,
      gate: gateUnlessPreview('outward', (a) => `Stops the discount code "${s(a.code || a.id)}" working at checkout for every customer.`),
      run: async (a, ctx) => shopify.shopifyDisableDiscount(await shopifyClient(ctx), { ...pick(a, ['code', 'id']), confirm: a.preview === true ? false : a.confirm === true }),
      summarize: asNote,
    },
    {
      name: 'shopify_get_inventory', group: GROUP,
      description: 'Stock on the Shopify store per location (available, on hand, committed, incoming…) for a product\'s variants, one variant, or a SKU.',
      inputSchema: obj({ productId: S('Every variant of this product.'), variantId: S('One variant.'), sku: S('Or a SKU.') }),
      annotations: READ,
      run: async (a, ctx) => shopify.shopifyGetInventory(await shopifyClient(ctx), a),
      summarize: (out) => `${asNote(out)}${lines(out?.lines)}`,
    },
    {
      name: 'shopify_change_inventory', group: GROUP,
      description: 'Set or adjust Shopify stock at a location (what the storefront sells against). Run with preview:true first to read the current counts, then pass each change\'s expected = that count so a sale in between is caught.',
      inputSchema: obj({
        mode: { type: 'string', enum: ['set', 'adjust'], description: 'set makes quantity the new count; adjust adds it (negative subtracts).' },
        name: S('Which quantity: available (default) or on_hand for set; available, damaged, incoming… for adjust.'),
        reason: S('correction (default), received, restock, damaged, shrinkage, cycle_count_available…'),
        changes: { type: 'array', items: { type: 'object', properties: { variantId: { type: 'string' }, sku: { type: 'string' }, inventoryItemId: { type: 'string' }, location: { type: 'string', description: 'Location name or id.' }, locationId: { type: 'string' }, quantity: { type: 'integer' }, expected: { type: 'integer', description: 'The current count the preview showed.' } }, required: ['quantity'], additionalProperties: false } },
        preview: PREVIEW, confirm: CONFIRM,
      }, ['changes']),
      annotations: OUTWARD,
      gate: gateUnlessPreview('outward', (a) => `Changes stock on the Shopify store (${(a.changes || []).length} change${(a.changes || []).length === 1 ? '' : 's'}, mode ${a.mode || 'set'}); shoppers can only buy what is in stock.`),
      run: async (a, ctx) => shopify.shopifyChangeInventory(await shopifyClient(ctx), { ...pick(a, ['mode', 'name', 'reason', 'changes']), confirm: a.preview === true ? false : a.confirm === true }),
      summarize: asNote,
    },
    {
      name: 'cart_recovery_configure', group: GROUP,
      description: 'Set up Shopify abandoned-checkout recovery: on/off, how long a checkout sits idle before a recovery fires, whether to hand the buyer to a follow-up sequence or send an alert, consent rule, optional discount code. Returns the saved settings.',
      inputSchema: obj({
        enabled: B('Turn recovery on or off.'), delayMinutes: I('Idle minutes before a recovery fires (1 to a week, default 60).'),
        action: { type: 'string', enum: ['sequence', 'alert', 'both'], description: 'sequence hands the buyer to your follow-up sender; alert sends a checkout event.' },
        sequence: S('The id your sender uses for the follow-up (template, flow or list).'), discountCode: S('A store discount code to add to the recover link.'),
        consent: { type: 'string', enum: ['marketing', 'any'], description: 'marketing: only contacts that accept marketing (default).' },
        minTotal: N('Skip carts below this total.'), attributionDays: I('Days after a recovery in which an order counts as recovered (1-30).'),
      }),
      annotations: WRITE,
      run: async (a, ctx) => {
        const r = await recovery(ctx);
        const cur = await r.settings();
        const enabled = a.enabled ?? cur.enabled;
        const action = a.action ?? cur.action;
        if (enabled === true && (action === 'sequence' || action === 'both') && typeof options.cartRecovery?.send !== 'function') fail('Recovery by sequence needs a sender: pass getTools({ cartRecovery: { send } }) (e.g. an email or SMS sender), or use action "alert". Nothing was changed.');
        if (enabled === true && (action === 'alert' || action === 'both') && typeof options.cartRecovery?.alert !== 'function') fail('Recovery by alert needs an alert handler: pass getTools({ cartRecovery: { alert } }). Nothing was changed.');
        return r.configure(a);
      },
      summarize: (out) => `Saved cart recovery settings: ${JSON.stringify(out.settings)}${out.changed?.length ? ` (changed ${out.changed.join(', ')})` : ' (nothing changed)'}.`,
    },
    {
      name: 'cart_recovery_poll', group: GROUP,
      description: 'Read the Shopify store\'s open abandoned checkouts (default: updated in the last day) and queue each one for recovery once its idle delay passes. Use when webhooks are not set up.',
      inputSchema: obj({ since: S('Only checkouts updated since this time, e.g. 2026-11-30T00:00:00Z.'), first: I('Up to 250 (default 100).') }),
      annotations: WRITE,
      run: async (a, ctx) => (await recovery(ctx)).pollAbandoned(a),
      summarize: (out) => (out.ignored ? `Not polled: ${out.ignored}.` : `${out.ingested} abandoned checkout(s) read and queued.`),
    },
    {
      name: 'send_cart_recoveries', group: GROUP,
      description: 'Send the abandoned-checkout recoveries that are due now: each checkout is read back from Shopify first (a completed one is skipped), checked for consent, and handed to the configured sender at most once. Buyers receive a message, so it needs approval.',
      inputSchema: obj({ limit: I('At most this many (default 50).'), confirm: CONFIRM }),
      annotations: OUTWARD,
      run: async (a, ctx) => {
        const r = await recovery(ctx);
        if (typeof options.cartRecovery?.send !== 'function' && typeof options.cartRecovery?.alert !== 'function') fail('No sender is configured: pass getTools({ cartRecovery: { send } }) (and/or alert). Nothing was sent.');
        return r.runDue({ limit: a.limit });
      },
      summarize: (out) => `Due checkouts handled: ${out.fired} (sent ${out.sent}, no usable contact ${out.noContact}, skipped ${out.skipped}, failed ${out.failed}, already completed ${out.completed}, retry later ${out.later}).${out.nextDueAt ? ` Next due ${new Date(out.nextDueAt).toISOString()}.` : ''}`,
    },
    {
      name: 'cart_recovery_report', group: GROUP,
      description: 'Abandoned-checkout recovery results: checkouts, recoveries sent, recovered orders, recovery rate and revenue, plus the open cart value, with one row per checkout.',
      inputSchema: obj({ days: I('Look-back in days (default 30).'), status: S('Only rows with this status: waiting, sent, recovered, completed, no_contact, skipped, failed.'), limit: I('Rows (default 25).') }),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a, ctx) => (await recovery(ctx)).report(a),
      summarize: (out) => `${asNote(out)}${lines((out?.rows || []).map((r) => `${r.checkout} · ${r.status} · ${r.total ?? ''} ${r.currency || ''} · ${r.items || ''}`), 10)}`,
    },

    {
      name: 'merchant_list_accounts', group: GROUP,
      description: 'List the Google Merchant Center accounts the connected Google login can reach (their ids are what the other merchant_ tools take).',
      inputSchema: obj({}),
      annotations: READ,
      run: async (_a, ctx) => { const { m } = await merchantCtx(ctx); return { accounts: (await merchant.listMerchantAccounts(m)).map(({ raw, ...r }) => r) }; },
      summarize: (out) => (out.accounts.length ? out.accounts.map((x) => `${x.accountId} · ${x.name}`).join('\n') : 'This Google login reaches no Merchant Center account.'),
    },
    {
      name: 'merchant_account_status', group: GROUP,
      description: 'Whether a Merchant Center account is actually serving (Shopping ads, free listings), what is blocking it (unmet program requirements, unclaimed homepage, missing shipping or business info, terms not accepted), and the account-level issues Google reports.',
      inputSchema: obj({ merchantCenterId: MC_ID }),
      annotations: READ,
      run: async (a, ctx) => {
        const { m, input } = await merchantFor(ctx, a);
        const status = await merchant.merchantAccountStatus(m, input);
        let issues = null;
        try { issues = await merchant.listMerchantIssues(m, input); } catch (e) { issues = { error: e.message }; }
        return { ...status, issues };
      },
      summarize: (out) => `${out.note}${out.warning ? ` ${out.warning}` : ''}${out.issues?.error ? ` Account issues could not be read (${out.issues.error}).` : out.issues ? ` ${out.issues.note}` : ''}${lines((out.unmetRequirements || []).map((r) => `${r.program}: ${r.title}${r.fixWhere ? ` (${r.fixWhere})` : ''}`), 10)}`,
    },
    {
      name: 'merchant_list_products', group: GROUP,
      description: 'List the products in a Merchant Center account as Google processed them, with title, price, availability and status (including disapprovals).',
      inputSchema: obj({ merchantCenterId: MC_ID, limit: I('Up to 250 (default 50).'), pageToken: S('Next page token.') }),
      annotations: READ,
      run: async (a, ctx) => {
        const { m, input } = await merchantFor(ctx, a);
        const out = await merchant.listMerchantProducts(m, input);
        return { ...out, products: out.products.map(({ raw, ...p }) => p) };
      },
      summarize: (out) => `${out.count} product(s) in Merchant Center ${out.merchantCenterId}${out.nextPageToken ? ' (more: pass pageToken)' : ''}.${lines(out.products.map((p) => `${p.offerId} · ${p.title} · ${p.price} · ${p.availability}`), 20)}`,
    },
    {
      name: 'merchant_upsert_product', group: GROUP,
      description: 'Add a product to a Merchant Center account, or replace it whole, in the API product feed (title, description, link, image, availability and price are what Shopping needs). Shoppers see it in Shopping ads and free listings, so it needs approval.',
      inputSchema: obj({ merchantCenterId: MC_ID, offerId: S('Your own unique, permanent product id.'), contentLanguage: S('e.g. en (needed when the feed is not tied to one market).'),
        feedLabel: S('e.g. US.'), dataSource: S('A specific API data source to write to.'), ...MC_ATTRS, confirm: CONFIRM }, ['offerId']),
      annotations: OUTWARD,
      gate: (a = {}) => ({ kind: 'outward', summary: `Publishes product ${s(a.offerId)}${a.title ? ` "${s(a.title)}"` : ''} to Google Merchant Center${a.price?.value != null ? ` at ${a.price.value} ${a.price.currencyCode || ''}` : ''}; shoppers see it on Google.` }),
      run: async (a, ctx) => { const { m, input } = await merchantFor(ctx, a); const { confirm, ...rest } = input; const out = await merchant.upsertMerchantProduct(m, rest); delete out.raw; return out; },
      summarize: asNote,
    },
    {
      name: 'merchant_update_product', group: GROUP,
      description: 'Change some fields of a Merchant Center product (price, sale price, availability, title…) and leave the rest. A price or availability change is what shoppers see, so it needs approval.',
      inputSchema: obj({ merchantCenterId: MC_ID, offerId: S('The product to change.'), contentLanguage: S('e.g. en.'), feedLabel: S('e.g. US.'), dataSource: S('The API data source holding it.'), ...MC_ATTRS, confirm: CONFIRM }, ['offerId']),
      annotations: WRITE,
      gate: (a = {}) => (touchesPrice(a) ? { kind: 'outward', summary: `Changes what shoppers see on Google for product ${s(a.offerId)}: ${['price', 'salePrice', 'availability'].filter((k) => a[k] != null).map((k) => `${k} ${typeof a[k] === 'object' ? `${a[k].value} ${a[k].currencyCode || ''}`.trim() : a[k]}`).join(', ')}.` } : null),
      run: async (a, ctx) => { const { m, input } = await merchantFor(ctx, a); const { confirm, ...rest } = input; return merchant.updateMerchantProduct(m, rest); },
      summarize: asNote,
    },
    {
      name: 'delete_merchant_product', group: GROUP,
      description: 'Delete a product from a Merchant Center account (it stops showing on Google; re-inserting the offer id brings it back). preview:true describes the product first.',
      inputSchema: obj({ merchantCenterId: MC_ID, offerId: S('The product to delete.'), contentLanguage: S('e.g. en.'), feedLabel: S('e.g. US.'), dataSource: S('The API data source holding it.'), preview: PREVIEW, confirm: CONFIRM }, ['offerId']),
      annotations: DELETE,
      gate: gateUnlessPreview('delete', (a) => `Deletes product ${s(a.offerId)} from Google Merchant Center; it stops showing on Google.`),
      run: async (a, ctx) => { const { m, input } = await merchantFor(ctx, a); return merchant.deleteMerchantProduct(m, { ...input, confirm: a.preview === true ? false : a.confirm === true }); },
      summarize: asNote,
    },
    {
      name: 'merchant_list_promotions', group: GROUP,
      description: 'List a Merchant Center account\'s promotions with their dates, offer and approval status per destination ("created" is not "approved").',
      inputSchema: obj({ merchantCenterId: MC_ID, limit: I('Up to 250 (default 50).') }),
      annotations: READ,
      run: async (a, ctx) => { const { m, input } = await merchantFor(ctx, a); const out = await merchant.listMerchantPromotions(m, input); return { ...out, promotions: out.promotions.map(({ raw, ...p }) => p) }; },
      summarize: (out) => `${out.note}${lines(out.promotions.map((p) => `${p.promotionId} · ${p.longTitle} · ${p.startTime.slice(0, 10)}→${p.endTime.slice(0, 10)} · ${p.destinationStatuses.map((d) => `${d.destination} ${d.status}`).join(', ') || 'no status yet'}`))}`,
    },
    {
      name: 'merchant_create_promotion', group: GROUP,
      description: 'Create a Merchant Center promotion (a sale or code shoppers see on Google Shopping). Google reviews it before it shows, which can take days. Needs approval.',
      inputSchema: obj({
        merchantCenterId: MC_ID, promotionId: S('Your own id, e.g. black-friday-2026.'), targetCountry: S('Two-letter country, e.g. US.'), contentLanguage: S('Two-letter language, e.g. en.'),
        longTitle: S('The text shoppers see, e.g. "20% off all winter coats".'),
        couponValueType: S('PERCENT_OFF, MONEY_OFF, FREE_SHIPPING_STANDARD, FREE_GIFT…'), percentOff: N('For PERCENT_OFF.'),
        moneyOffAmount: { type: 'object', properties: { amountMicros: { type: 'string' }, currencyCode: { type: 'string' } }, additionalProperties: false, description: 'For MONEY_OFF: {"amountMicros":"10000000","currencyCode":"USD"} is 10 off.' },
        offerType: { type: 'string', enum: ['NO_CODE', 'GENERIC_CODE'] }, genericRedemptionCode: S('The code shoppers type, for GENERIC_CODE.'),
        redemptionChannel: { type: 'array', items: { type: 'string', enum: ['ONLINE', 'IN_STORE'] } },
        promotionDestinations: { type: 'array', items: { type: 'string' }, description: 'e.g. ["SHOPPING_ADS","FREE_LISTINGS"].' },
        productApplicability: { type: 'string', enum: ['ALL_PRODUCTS', 'SPECIFIC_PRODUCTS'] },
        startDate: S('e.g. 2026-11-27.'), endDate: S('e.g. 2026-12-01.'), promotionUrl: S('Landing page URL.'), confirm: CONFIRM,
      }, ['promotionId', 'targetCountry', 'contentLanguage', 'longTitle', 'couponValueType', 'offerType', 'redemptionChannel', 'promotionDestinations']),
      annotations: OUTWARD,
      gate: (a = {}) => ({ kind: 'outward', summary: `Creates the Google Shopping promotion "${s(a.longTitle)}" (${s(a.targetCountry)}); shoppers see it once Google approves it.` }),
      run: async (a, ctx) => { const { m, input } = await merchantFor(ctx, a); const { confirm, ...rest } = input; const out = await merchant.createMerchantPromotion(m, rest); if (out.promotion) delete out.promotion.raw; return out; },
      summarize: asNote,
    },

    {
      name: 'meta_list_catalogs', group: GROUP,
      description: 'List the Meta product catalogs in every business portfolio the connected login administers, with product and feed counts (catalog ads and shops use these).',
      inputSchema: obj({}),
      annotations: READ,
      run: async (_a, ctx) => meta.listMetaCatalogs(await metaGraph(ctx)),
      summarize: (out) => `${out.count} catalog(s).${out.note ? ` ${out.note}` : ''}${out.warning ? ` ${out.warning}` : ''}${lines(out.catalogs.map((c) => `${c.id} · ${c.name} · ${c.productCount ?? '?'} products · ${c.business || ''}`))}`,
    },
    {
      name: 'meta_list_product_sets', group: GROUP,
      description: 'List a Meta catalog\'s product sets (what a catalog ad set actually targets), with product counts and filters.',
      inputSchema: obj({ catalogId: S('Numeric catalog id.'), limit: I('Up to 100.') }, ['catalogId']),
      annotations: READ,
      run: async (a, ctx) => meta.listMetaProductSets(await metaGraph(ctx), a),
      summarize: (out) => `${out.count} set(s) in catalog ${out.catalogId}.${out.note ? ` ${out.note}` : ''}${out.warning ? ` ${out.warning}` : ''}${lines(out.sets.map((x) => `${x.id} · ${x.name} · ${x.productCount ?? '?'} products`))}`,
    },
    {
      name: 'meta_list_catalog_products', group: GROUP,
      description: 'A page of a Meta catalog\'s products with price, availability and review status (a rejected product never serves).',
      inputSchema: obj({ catalogId: S('Numeric catalog id.'), limit: I('Up to 100 (default 25).'), after: S('Next page cursor.') }, ['catalogId']),
      annotations: READ,
      run: async (a, ctx) => meta.listMetaCatalogProducts(await metaGraph(ctx), a),
      summarize: (out) => `${out.count} product(s) from catalog ${out.catalogId}${out.after ? ' (more: pass after)' : ''}.${out.note ? ` ${out.note}` : ''}${out.warning ? ` ${out.warning}` : ''}${lines(out.products.map((p) => `${p.retailerId} · ${p.name} · ${p.price} · ${p.availability}${p.reviewStatus ? ` · ${p.reviewStatus}` : ''}`), 20)}`,
    },
    {
      name: 'meta_create_catalog', group: GROUP,
      description: 'Create a Meta product catalog in a business portfolio (by id or exact name). A catalog cannot be moved to another portfolio later.',
      inputSchema: obj({ name: S('Catalog name.'), businessId: S('Portfolio id.'), business: S('Or the portfolio name.'), vertical: S('commerce (default), hotels, flights, destinations, home_listings, vehicles…') }, ['name']),
      annotations: WRITE,
      run: async (a, ctx) => meta.createMetaCatalog(await metaGraph(ctx), a),
      summarize: (out) => out.summary || `Created catalog ${out.catalogId}.`,
    },
    {
      name: 'delete_meta_catalog', group: GROUP,
      description: 'Permanently delete a Meta catalog and everything in it. preview:true says what goes with it; a catalog holding products also needs confirmName (its exact name) and confirmChildren (the count preview shows).',
      inputSchema: obj({ catalogId: S('Numeric catalog id.'), confirmName: S('The catalog\'s exact name, as preview shows it.'), confirmChildren: I('How many products and sets go with it, as preview shows it.'), preview: PREVIEW, confirm: CONFIRM }, ['catalogId']),
      annotations: DELETE,
      gate: gateUnlessPreview('delete', (a) => `Permanently deletes Meta catalog ${s(a.catalogId)}${a.confirmName ? ` "${s(a.confirmName)}"` : ''} and its products; ads using it stop.`),
      run: async (a, ctx) => {
        const graph = await metaGraph(ctx);
        if (a.preview === true) {
          const r = await meta.metaCatalogBlastRadius(graph, a);
          const needs = meta.catalogDeleteGate(r.radius, {})?.need || [];
          const parts = r.radius.children.map((c) => `${c.count} ${c.label}`).join(' + ');
          const how = needs.length
            ? `To delete, call again with confirm:true, confirmName "${r.radius.name}" and confirmChildren ${r.radius.total}${parts ? ` (the count it requires: ${parts})` : ''}.`
            : 'It holds nothing, so confirm:true alone deletes it; no confirmName or confirmChildren is needed.';
          return { catalogId: r.catalogId, name: r.catalog?.name || '', productCount: r.catalog?.product_count ?? null, sets: r.sets.length, needs, confirmName: r.radius.name, confirmChildren: r.radius.total, summary: `${r.summary} ${how}` };
        }
        return meta.deleteMetaCatalog(graph, { ...pick(a, ['catalogId', 'confirmName', 'confirmChildren']), confirm: a.confirm === true });
      },
      summarize: (out) => out.summary || asNote(out),
    },
    {
      name: 'meta_save_catalog_product', group: GROUP,
      description: 'Add a product to a Meta catalog, or update fields of one already there (name it by retailerId or productId). Prices and availability are what shoppers see in catalog ads, so a change to them needs approval.',
      inputSchema: obj({ catalogId: S('Numeric catalog id.'), mode: { type: 'string', enum: ['add', 'update'], description: 'add a new product, or update one (default update).' },
        productId: S('Meta product id, for update.'), retailerId: S('Or your SKU, for update.'), product: META_PRODUCT, replace: B('add: overwrite a product with the same retailerId.'), confirm: CONFIRM }, ['catalogId', 'product']),
      annotations: WRITE,
      gate: (a = {}) => (a.mode === 'add' || touchesPrice(a.product) ? { kind: 'outward', summary: `${a.mode === 'add' ? 'Adds' : 'Updates'} ${s(a.product?.retailerId || a.retailerId || a.productId)}${a.product?.name ? ` "${s(a.product.name)}"` : ''} in Meta catalog ${s(a.catalogId)}${a.product?.price != null ? ` at ${a.product.price} ${s(a.product.currency)}` : ''}; shoppers see it in catalog ads.` } : null),
      run: async (a, ctx) => meta.metaCatalogContents(await catalogCtx(ctx, a.catalogId), { action: a.mode === 'add' ? 'add_product' : 'update_product', ...pick(a, ['productId', 'retailerId', 'product', 'replace']) }),
      summarize: (out) => meta.metaCatalogContentsText(out),
    },
    {
      name: 'delete_meta_catalog_product', group: GROUP,
      description: 'Remove one product from a Meta catalog (any ad showing it stops showing it). preview:true shows the product first.',
      inputSchema: obj({ catalogId: S('Numeric catalog id.'), productId: S('Meta product id.'), retailerId: S('Or your SKU.'), preview: PREVIEW, confirm: CONFIRM }, ['catalogId']),
      annotations: DELETE,
      gate: gateUnlessPreview('delete', (a) => `Removes ${s(a.retailerId || a.productId)} from Meta catalog ${s(a.catalogId)}; ads stop showing it.`),
      run: async (a, ctx) => meta.metaCatalogContents(await catalogCtx(ctx, a.catalogId), { action: 'delete_product', ...pick(a, ['productId', 'retailerId']), confirm: a.preview === true ? false : a.confirm === true }),
      summarize: (out) => meta.metaCatalogContentsText(out),
    },
    {
      name: 'meta_sync_catalog', group: GROUP,
      description: 'Push the whole Shopify or WooCommerce store into a Meta catalog (create and update every product, remove ones the store no longer has since the last sync) and read Meta\'s verdict back. Catalog ads show the result, so it needs approval.',
      inputSchema: obj({ catalogId: S('Numeric catalog id.'), store: { type: 'string', enum: ['shopify', 'woocommerce'], description: 'Which store to read (needed when both are connected).' }, confirm: CONFIRM }, ['catalogId']),
      annotations: OUTWARD,
      gate: (a = {}) => ({ kind: 'outward', summary: `Pushes every ${a.store || 'store'} product into Meta catalog ${s(a.catalogId)} and removes ones no longer in the store; catalog ads show the result.` }),
      run: async (a, ctx) => {
        const graph = await metaGraph(ctx);
        const want = s(a.store).toLowerCase();
        const tryGet = async (fn) => { try { return await fn(ctx); } catch (e) { if (e?.notConnected) return null; throw e; } };
        const shop = want === 'woocommerce' ? null : await tryGet(shopifyClient);
        const wc = want === 'shopify' ? null : await tryGet(wooConn);
        if (!shop && !wc) fail('Connect a store first: Shopify (getTools({ shopify }) or SHOPIFY_SHOP + SHOPIFY_ACCESS_TOKEN) or WooCommerce (getTools({ woocommerce }) or WOOCOMMERCE_URL + KEY + SECRET). Nothing was changed.', 401, { notConnected: true });
        return meta.runCatalogSync({ graph, catalogId: a.catalogId, shopify: shop || undefined, woo: wc || undefined, store: want || undefined, state: store, wooCall: woo.wooCall, ...(options.sleep ? { sleep: options.sleep } : {}), ...(options.batchWaitMs != null ? { waitMs: options.batchWaitMs } : {}) });
      },
      summarize: asNote,
    },

    {
      name: 'woo_list_orders', group: GROUP,
      description: 'List the WooCommerce store\'s orders (newest first, filter by status, dates or search), or read one order in full with its notes and refunds.',
      inputSchema: obj({ id: S('One order number.'), status: S('any (default), pending, processing, on-hold, completed, cancelled, refunded, failed (comma-separated).'),
        from: S('Created after, e.g. 2026-11-01.'), to: S('Created before.'), search: S('Search text.'), page: I('Page number.'), limit: I('Per page, up to 100 (default 20).') }),
      annotations: READ,
      run: async (a, ctx) => woo.wooListOrders(await wooConn(ctx), a),
      summarize: (out) => (out.order ? out.note : `${out.note}${lines(out.orders.map((o) => woo.wooOrderLine(o)))}`),
    },
    {
      name: 'woo_refund_order', group: GROUP,
      description: 'Refund a WooCommerce order in full, by line items, or by an amount, through its payment gateway (or recorded only). Run preview:true first; the confirmed call must pass confirmAmount = the amount the preview showed. Money goes back to the buyer, so it needs approval.',
      inputSchema: obj({ id: S('Order number.'), full: B('Refund everything still refundable.'), lineItems: { type: 'array', items: { type: 'object', properties: { lineItemId: { type: 'string' }, quantity: { type: 'integer' } }, additionalProperties: false } },
        amount: N('Or a sum of money.'), reason: S('Reason (shown on the order).'), restock: B('Put refunded items back in stock (default true).'), apiRefund: B('Refund through the gateway (default true); false only records it.'),
        confirmAmount: S('The amount the preview showed, e.g. "24.00".'), preview: PREVIEW, confirm: CONFIRM }, ['id']),
      annotations: OUTWARD,
      gate: gateUnlessPreview('outward', (a) => `Refunds ${a.confirmAmount || a.amount || (a.full ? 'everything refundable on' : 'part of')} order #${s(a.id)} on the WooCommerce store; the buyer gets the money back.`),
      run: async (a, ctx) => woo.wooRefundOrder(await wooConn(ctx), { ...pick(a, ['id', 'full', 'lineItems', 'amount', 'reason', 'restock', 'apiRefund', 'confirmAmount']), confirm: a.preview === true ? false : a.confirm === true }),
      summarize: asNote,
    },
    {
      name: 'woo_get_stock', group: GROUP,
      description: 'Stock on the WooCommerce store for a product (and its variations), a variation, or a SKU.',
      inputSchema: obj({ productId: S('Product id.'), variationId: S('Variation id.'), sku: S('Or a SKU.') }),
      annotations: READ,
      run: async (a, ctx) => woo.wooGetStock(await wooConn(ctx), a),
      summarize: (out) => `${out.note}${lines(out.lines)}`,
    },
    {
      name: 'woo_set_stock', group: GROUP,
      description: 'Set or adjust WooCommerce stock. Run preview:true first, then pass each change\'s expected = the count the preview showed, so a sale in between is caught. Shoppers can only buy what is in stock, so it needs approval.',
      inputSchema: obj({ mode: { type: 'string', enum: ['set', 'adjust'] },
        changes: { type: 'array', items: { type: 'object', properties: { productId: { type: 'string' }, variationId: { type: 'string' }, sku: { type: 'string' }, quantity: { type: 'integer' }, expected: { type: 'integer' } }, required: ['quantity'], additionalProperties: false } },
        preview: PREVIEW, confirm: CONFIRM }, ['changes']),
      annotations: OUTWARD,
      gate: gateUnlessPreview('outward', (a) => `Changes stock on the WooCommerce store (${(a.changes || []).length} item${(a.changes || []).length === 1 ? '' : 's'}, mode ${a.mode || 'set'}).`),
      run: async (a, ctx) => woo.wooSetStock(await wooConn(ctx), { ...pick(a, ['mode', 'changes']), confirm: a.preview === true ? false : a.confirm === true }),
      summarize: asNote,
    },
    {
      name: 'woo_list_products', group: GROUP,
      description: 'List the WooCommerce store\'s products (search, SKU, status, category), or read one in full with its variations.',
      inputSchema: obj({ id: S('One product id.'), query: S('Search text.'), sku: S('Exact SKU.'), status: S('any (default), publish, draft, pending or private.'), categoryId: S('Category id.'), page: I('Page number.'), limit: I('Up to 100 (default 20).') }),
      annotations: READ,
      run: async (a, ctx) => woo.wooProducts(await wooConn(ctx), { action: a.id ? 'get' : 'list', ...a }),
      summarize: (out) => woo.wooCatalogText(out),
    },
    {
      name: 'woo_update_product', group: GROUP,
      description: 'Change a WooCommerce product\'s title, description, SKU, tags or price (price + compareAtPrice runs a sale). A price change on a published product is what shoppers pay, so it needs approval.',
      inputSchema: obj({ id: S('Product id.'), title: S('Title.'), description: S('Description (HTML allowed).'), shortDescription: S('Short description.'), sku: S('SKU.'),
        tags: { type: 'array', items: { type: 'string' } }, price: N('What shoppers pay.'), compareAtPrice: N('The "was" price for a sale (above price).'), confirm: CONFIRM }, ['id']),
      annotations: WRITE,
      gate: (a = {}) => (touchesPrice(a) ? { kind: 'outward', summary: `Changes the price of WooCommerce product ${s(a.id)} to ${a.price ?? '?'}${a.compareAtPrice != null ? ` (was ${a.compareAtPrice})` : ''}; shoppers pay the new price.` } : null),
      run: async (a, ctx) => woo.wooProducts(await wooConn(ctx), { action: 'update', ...a, confirm: a.confirm === true }),
      summarize: (out) => woo.wooCatalogText(out),
    },
    {
      name: 'woo_list_coupons', group: GROUP,
      description: 'List the WooCommerce store\'s coupons (code, value, on/off, usage, expiry), or read one by code.',
      inputSchema: obj({ code: S('One coupon by code.'), status: { type: 'string', enum: ['on', 'off'] }, limit: I('Up to 100 (default 20).'), page: I('Page number.') }),
      annotations: READ,
      run: async (a, ctx) => woo.wooCoupons(await wooConn(ctx), { action: a.code ? 'get' : 'list', ...a }),
      summarize: (out) => woo.wooCatalogText(out),
    },
    {
      name: 'woo_create_coupon', group: GROUP,
      description: 'Create a live WooCommerce coupon (percent or amount off, free shipping, minimum, expiry, usage limits). Shoppers can use it at checkout, so it needs approval.',
      inputSchema: obj({ code: S('What shoppers type, e.g. SUMMER20.'), percentOff: N('e.g. 20.'), amountOff: N('Fixed amount off.'), appliesOnEachItem: B('amountOff per eligible item rather than the cart.'),
        freeShipping: B('Grant free shipping.'), minSubtotal: N('Minimum cart subtotal.'), endsAt: S('Expiry date.'), usageLimit: I('Total uses.'), oncePerCustomer: B('One use per customer.'),
        description: S('Internal description.'), preview: PREVIEW, confirm: CONFIRM }, ['code']),
      annotations: OUTWARD,
      gate: gateUnlessPreview('outward', (a) => `Creates the live coupon "${s(a.code)}" on the WooCommerce store${a.percentOff != null ? ` (${a.percentOff}% off)` : a.amountOff != null ? ` (${a.amountOff} off)` : ''}; shoppers can use it at checkout.`),
      run: async (a, ctx) => { const { preview, ...rest } = a; return woo.wooCoupons(await wooConn(ctx), { action: 'create', ...rest, confirm: preview === true ? false : a.confirm === true }); },
      summarize: (out) => woo.wooCatalogText(out),
    },

    {
      name: 'normalize_product', group: GROUP,
      description: 'Turn a raw product record from Shopify, WooCommerce, Merchant Center, Meta, or a product page\'s HTML into one product shape (title, url, price, currency, description, images, selling points the source states). No network.',
      inputSchema: obj({ platform: { type: 'string', enum: ['shopify', 'woocommerce', 'merchant', 'meta', 'html'] }, record: { description: 'The raw product object, or the page HTML for html.' },
        currency: S('Store currency (WooCommerce records carry none).'), url: S('The page URL, for html.'), base: S('The store origin, for public Shopify JSON.') }, ['platform', 'record']),
      annotations: { readOnlyHint: true, openWorldHint: false },
      run: async (a) => {
        const product = normalizeFrom(a.platform, a.record, pick(a, ['currency', 'url', 'base']));
        if (!product) fail(`That ${a.platform} record has no product title, so it is not a product.`);
        return { product };
      },
      summarize: (out) => `${out.product.title} · ${out.product.price ? `${out.product.price} ${out.product.currency}` : 'no price'} · ${out.product.url || 'no url'}`,
    },
  ];
}
