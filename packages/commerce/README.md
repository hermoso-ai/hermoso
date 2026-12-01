# @hermoso/commerce

Commerce plumbing for marketing agents and apps, on **your own store credentials**:

- **Shopify** (Admin GraphQL): abandoned-checkout recovery (webhooks or polling, idle timer, consent, one recovery per checkout, order attribution), orders and sales reports by discount code / UTM campaign, discount codes (create / list / disable), inventory (locations, stock, set / adjust with compare-and-swap), and error mapping for `userErrors`, `THROTTLED` (cost-aware retry), `ACCESS_DENIED` and protected customer data.
- **Google Merchant Center** (Merchant API): products (insert, partial update, delete), data sources, local / regional inventory, promotions, account status ("ENABLED" is not "serving"), account settings (shipping, returns, business info, homepage, programs) and conversion sources.
- **Meta product catalogs** (Graph API): list catalogs / sets / products, campaign and ad-set binding rules, catalog create / update / delete (blast-radius gated), feeds, product sets, products and `items_batch`, and a store → catalog sync.
- **WooCommerce** (REST v3): connection discovery (Basic over https, OAuth 1.0a over http), orders, refunds (idempotent), stock, products, categories and coupons.
- **One product shape** across Shopify, WooCommerce, Merchant Center, Meta and product pages (`productCatalog`).

Zero runtime dependencies besides `@hermoso/core`. Node 22.5+.

## Credentials

Every network function takes the user's own credentials and an injectable `fetch` (default `globalThis.fetch`):

| Platform | You pass |
|---|---|
| Shopify | `shopifyAdminClient({ shop: 'my-store.myshopify.com', accessToken, granted? })`: an Admin API token from your custom app or your own OAuth app. `granted` (the token's scope string) enables friendly pre-checks. |
| Merchant Center | `merchantClient({ accessToken })` or `{ getAccessToken }`: an OAuth token with `https://www.googleapis.com/auth/content`. Register your Cloud project once with `registerMerchantDeveloper`. |
| Meta | `metaGraph({ accessToken })`: a token with `catalog_management` (and `business_management` to list portfolios). |
| WooCommerce | `wooConnection({ base, key, secret })`: a Read/Write REST key from WooCommerce ▸ Settings ▸ Advanced ▸ REST API. `wooDiscover()` finds the REST root and auth mode. |

## Hooks used (`@hermoso/core`)

- `hooks.abuse.check({ event: 'commerce.cart_recovery.send', … })` before every outbound recovery hand-off; a refusal settles the checkout as `skipped` with the reason.
- `hooks.audit.record({ event: 'commerce.write', op, … })` before every write (`shopify.discount.create`, `merchant.product.upsert`, `meta.catalog.delete`, `woocommerce.order.refund`, …). Every write function also takes `{ beforeWrite }`, called first, so a host can stop a write.
- Billing hooks are not used: none of these operations is metered.

Hooks are read at call time, so `setHooks()` after import is honoured.

## Safety rules

- Writes that change what shoppers pay or see (discounts, stock, published products, coupons, refunds, deletes) answer with a preview and change nothing until called with `confirm: true`. A Meta catalog that holds products also needs `confirmName` and `confirmChildren` echoed back.
- Replies after a write are built from the platform's read-back, never from the request.
- A failed read is never reported as empty; a write nobody can confirm (timeout, 5xx) is reported as "may have gone through".

## Usage

```js
import { shopify, merchant, meta, productCatalog } from '@hermoso/commerce';

// Abandoned-checkout recovery: decide when and to whom; your sender decides how.
const client = shopify.shopifyAdminClient({ shop: 'my-store.myshopify.com', accessToken: process.env.SHOPIFY_TOKEN, granted: 'read_orders' });
const recovery = shopify.createCartRecovery({
  client,
  send: async ({ contact, fields }) => { await myEmail.send(contact.email, 'Your cart is waiting', fields.cart_url); return { ok: true }; },
});
await recovery.configure({ enabled: true, delayMinutes: 60, sequence: 'cart-email', discountCode: 'COMEBACK10' });
await recovery.subscribe({ callbackUrl: 'https://example.com/shopify/webhooks' });
// in your webhook route:  if (shopify.verifyShopifyWebhook(raw, hmac, secret)) await recovery.handleWebhook({ topic, payload });
setInterval(() => recovery.runDue(), 60_000);

// Merchant Center: insert a product into your API feed.
const m = merchant.merchantClient({ accessToken: googleToken });
await merchant.upsertMerchantProduct(m, { merchantCenterId: '123', offerId: 'MUG-1', contentLanguage: 'en', feedLabel: 'US',
  title: 'Mug', description: 'Stoneware mug', link: 'https://shop.example/mug', imageLink: 'https://shop.example/mug.jpg',
  availability: 'in_stock', price: { value: 12.99, currencyCode: 'USD' } });

// Meta: keep a catalog filled from the Shopify store.
await meta.runCatalogSync({ graph: meta.metaGraph({ accessToken: metaToken }), catalogId: '456', shopify: client });

// One product shape.
const p = productCatalog.normalizeFrom('woocommerce', wooProduct, { currency: 'EUR' });
```

Subpath imports: `@hermoso/commerce/shopify`, `/merchant`, `/meta`, `/woocommerce`, `/product-catalog`.

## Agent and MCP tools

`getTools(options)` returns the tools in the shared shape (`@hermoso/agent` loads them; group `commerce`): `shopify_list_orders`, `shopify_sales_report`, `shopify_list_discounts`, `shopify_create_discount`, `shopify_disable_discount`, `shopify_get_inventory`, `shopify_change_inventory`, `cart_recovery_configure`, `cart_recovery_poll`, `send_cart_recoveries`, `cart_recovery_report`, `merchant_list_accounts`, `merchant_account_status`, `merchant_list_products`, `merchant_upsert_product`, `merchant_update_product`, `delete_merchant_product`, `merchant_list_promotions`, `merchant_create_promotion`, `meta_list_catalogs`, `meta_list_product_sets`, `meta_list_catalog_products`, `meta_create_catalog`, `delete_meta_catalog`, `meta_save_catalog_product`, `delete_meta_catalog_product`, `meta_sync_catalog`, `woo_list_orders`, `woo_refund_order`, `woo_get_stock`, `woo_set_stock`, `woo_list_products`, `woo_update_product`, `woo_list_coupons`, `woo_create_coupon`, `normalize_product`.

Credentials come from `options` (`shopify`, `merchant`, `meta`, `woocommerce`: a client or its constructor's arguments), a credential store (`options.credentials.get(account, 'shopify' | 'google_merchant' | 'meta' | 'woocommerce')`), or env (`SHOPIFY_SHOP` + `SHOPIFY_ACCESS_TOKEN`, `GOOGLE_MERCHANT_ACCESS_TOKEN` + `GOOGLE_MERCHANT_CENTER_ID`, `META_ACCESS_TOKEN`, `WOOCOMMERCE_URL` + `WOOCOMMERCE_KEY` + `WOOCOMMERCE_SECRET`). Recovery messages go through `options.cartRecovery.send`. Discounts, coupons, price and stock changes, refunds, recovery sends and catalog pushes need the user's approval; deletes are gated as deletes; `preview: true` shows what a gated call would change without changing anything.

## Tests

`npm test` (mocked HTTP only; no network).

Apache-2.0
