export * as shopify from './shopify/index.js';
export * as merchant from './merchant/index.js';
export * as meta from './meta/index.js';
export * as woocommerce from './woocommerce/index.js';
export * as productCatalog from './product-catalog.js';
export * as deleteGate from './delete-gate.js';
export { memoryStore, fail } from './internal.js';

export { shopifyAdminClient, createCartRecovery, verifyShopifyWebhook, shopifyGql, shopifyListOrders, shopifyCreateDiscount } from './shopify/index.js';
export { merchantClient, upsertMerchantProduct, updateMerchantProduct, deleteMerchantProduct } from './merchant/index.js';
export { metaGraph, listMetaCatalogs, createMetaCatalog, deleteMetaCatalog, metaCatalogContents, runCatalogSync } from './meta/index.js';
export { wooConnection, wooDiscover, wooCall, wooProducts } from './woocommerce/index.js';
export { normalizeProduct, normalizeFrom } from './product-catalog.js';

import { createCommerceTools } from './tools.js';
export { createCommerceTools };
/** The commerce tools; each platform's client is built on first use from options, a credential store, or env. */
export function getTools(options) { return createCommerceTools(options); }
