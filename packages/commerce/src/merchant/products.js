import { fail, writeGate, sleepMs } from '../internal.js';
import { merchantId } from './client.js';

const need = (input) => { const a = merchantId(input?.merchantCenterId); if (!a) fail('Pass merchantCenterId (from listMerchantAccounts).'); return a; };

/** The Merchant Center accounts this Google login can reach. */
export async function listMerchantAccounts(m) {
  const d = await m.call('/accounts/v1/accounts', { params: { pageSize: 50 } });
  return (d?.accounts || []).map((a) => ({ accountId: String(a.name || '').replace(/^accounts\//, ''), name: a.accountName || a.displayName || '', raw: a }));
}

/**
 * Register the calling Google Cloud project with a Merchant Center account. Google refuses every
 * Merchant API call until this one-time link exists; "already registered" is success.
 */
export async function registerMerchantDeveloper(m, input = {}) {
  const acct = need(input);
  const email = String(input.developerEmail || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Pass developerEmail: a contact address Google records against the registration.');
  let d;
  try { d = await m.call(`/accounts/v1/accounts/${acct}/developerRegistration:registerGcp`, { method: 'post', body: { developerEmail: email } }); }
  catch (e) {
    if (!/already registered/i.test(e?.message || '')) throw e;
    return { merchantCenterId: acct, developerEmail: email, gcpIds: [], verified: true, alreadyRegistered: true, note: `The calling Cloud project is already registered against Merchant Center ${acct}; nothing was changed.` };
  }
  const ids = d?.gcpIds || [];
  return { merchantCenterId: acct, developerEmail: email, gcpIds: ids, verified: ids.length > 0,
    note: ids.length ? `Linked: Google associates project(s) ${ids.join(', ')} with Merchant Center ${acct}. Google asks for up to 5 minutes before the API starts answering.` : 'Google accepted the registration but returned no project id; re-read in a few minutes before relying on it.' };
}

/** Flatten a processed Product: merchandising fields live under `productAttributes`; price is micros. */
export function merchantProductRow(p) {
  const a = p?.productAttributes || {};
  return {
    offerId: p?.offerId || '', contentLanguage: p?.contentLanguage || '', feedLabel: p?.feedLabel || '', dataSource: p?.dataSource || '',
    title: a.title || '', description: a.description || '', link: a.link || '', brand: a.brand || '', availability: a.availability || '', condition: a.condition || '', imageLink: a.imageLink || '',
    price: a.price?.amountMicros ? `${(Number(a.price.amountMicros) / 1e6).toFixed(2)} ${a.price.currencyCode || ''}`.trim() : '',
    status: p?.productStatus || null, raw: p,
  };
}

/** Processed products (with their status and disapprovals). */
export async function listMerchantProducts(m, input = {}) {
  const acct = need(input);
  const d = await m.call(`/products/v1/accounts/${acct}/products`, { params: { pageSize: Math.min(250, Number(input.limit) || 50), pageToken: input.pageToken } });
  const products = (d?.products || []).map(merchantProductRow);
  return { merchantCenterId: acct, count: products.length, products, nextPageToken: d?.nextPageToken || null };
}

/** Account-level issues Google reports. A clean account and an unreadable one never read alike. */
export async function listMerchantIssues(m, input = {}) {
  const acct = need(input);
  const d = await m.call(`/accounts/v1/accounts/${acct}/issues`, { params: { pageSize: 100 } });
  const issues = d?.accountIssues || [];
  return { merchantCenterId: acct, count: issues.length, issues, note: issues.length ? `${issues.length} account-level issue(s) Google is reporting.` : 'Google reports no account-level issues on this Merchant Center right now.' };
}

const WRITABLE_INPUT = 'API';
const PRODUCT_DS_KINDS = new Set(['primary_product', 'supplemental_product']);
export function merchantDsKind(s) {
  if (s?.primaryProductDataSource) return 'primary_product';
  if (s?.supplementalProductDataSource) return 'supplemental_product';
  if (s?.localInventoryDataSource) return 'local_inventory';
  if (s?.regionalInventoryDataSource) return 'regional_inventory';
  if (s?.promotionDataSource) return 'promotion';
  if (s?.productReviewDataSource) return 'product_review';
  if (s?.merchantReviewDataSource) return 'merchant_review';
  return 'other';
}
/** A DataSource flattened; `dataSource` is the full resource name productInputs.insert wants. */
export function merchantDsRow(s) {
  const kind = merchantDsKind(s);
  const cfg = s?.primaryProductDataSource || s?.supplementalProductDataSource || {};
  return {
    dataSource: s?.name || '', dataSourceId: s?.dataSourceId || '', displayName: s?.displayName || '', input: s?.input || '', kind,
    feedLabel: cfg.feedLabel || '', contentLanguage: cfg.contentLanguage || '', countries: cfg.countries || [],
    destinations: (cfg.destinations || []).map((d) => d?.destination).filter(Boolean),
    writable: s?.input === WRITABLE_INPUT && PRODUCT_DS_KINDS.has(kind), raw: s,
  };
}
export async function listMerchantDataSources(m, input = {}) {
  const acct = need(input);
  const d = await m.call(`/datasources/v1/accounts/${acct}/dataSources`, { params: { pageSize: 100 } });
  const rows = (d?.dataSources || []).map(merchantDsRow);
  const writable = rows.filter((r) => r.writable);
  return { merchantCenterId: acct, count: rows.length, writableCount: writable.length, dataSources: rows,
    note: rows.length ? `${rows.length} data source(s); ${writable.length} can take a product write (an API-input product feed).` : 'Google reports no data sources on this Merchant Center. createMerchantDataSource makes an API one.' };
}

/**
 * Create an API-input primary product data source. feedLabel and contentLanguage are both-or-
 * neither and IMMUTABLE; leaving both off (the default) accepts products for any market.
 */
export async function createMerchantDataSource(m, input = {}, { beforeWrite } = {}) {
  const acct = need(input);
  const displayName = String(input.displayName || '').trim();
  if (!displayName) fail('Pass displayName: the name the merchant sees in Merchant Center.');
  const feedLabel = String(input.feedLabel || '').trim().toUpperCase();
  const contentLanguage = String(input.contentLanguage || '').trim().toLowerCase();
  if (!!feedLabel !== !!contentLanguage) fail('feedLabel and contentLanguage must be set together or not at all; both are IMMUTABLE once the data source exists. Leave both off to accept products in any language/market.');
  if (feedLabel && !/^[A-Z0-9-]{1,20}$/.test(feedLabel)) fail(`feedLabel "${feedLabel}" is not a shape Google accepts: at most 20 characters, uppercase A-Z, digits and dashes.`);
  if (contentLanguage && !/^[a-z]{2}$/.test(contentLanguage)) fail(`contentLanguage "${contentLanguage}" is not a two-letter ISO 639-1 code (for example "en").`);
  const cfg = {};
  if (feedLabel) { cfg.feedLabel = feedLabel; cfg.contentLanguage = contentLanguage; }
  if (Array.isArray(input.countries) && input.countries.length) cfg.countries = input.countries.map((c) => String(c).trim().toUpperCase()).filter(Boolean);
  if (Array.isArray(input.destinations) && input.destinations.length) cfg.destinations = input.destinations.map((x) => ({ destination: String(x).trim().toUpperCase() }));
  await writeGate(beforeWrite, 'merchant.datasource.create', { merchantCenterId: acct, displayName });
  const d = await m.call(`/datasources/v1/accounts/${acct}/dataSources`, { method: 'post', body: { displayName, primaryProductDataSource: cfg } });
  const row = merchantDsRow(d);
  return { merchantCenterId: acct, ...row, note: row.writable ? `Created. Google stored it as ${row.input} input, so products can be written into ${row.dataSource}.` : `Google created the data source but reports input "${row.input || 'unknown'}", which does not accept product writes.` };
}

/** One data source by id or full name, with `get` (the list is eventually consistent). */
export async function getMerchantDataSource(m, acct, wanted) {
  const name = String(wanted).includes('/') ? String(wanted) : `accounts/${acct}/dataSources/${merchantId(wanted)}`;
  try { return merchantDsRow(await m.call(`/datasources/v1/${name}`)); }
  catch (e) { if (e?.status === 404) fail(`No data source ${name} on Merchant Center ${acct}.`, 404); throw e; }
}

/**
 * The writable product data source a write goes to: the one named (verified writable), else the
 * single writable source matching feedLabel/contentLanguage (each confirmed with `get`). Several
 * candidates are refused, never picked. Only an upsert (`create:true`) may create one, and only when
 * both feedLabel and contentLanguage are known.
 */
export async function resolveMerchantDataSource(m, acct, input = {}, { create = false, beforeWrite } = {}) {
  const wanted = String(input.dataSource || '').trim();
  if (wanted) {
    const hit = await getMerchantDataSource(m, acct, wanted);
    if (!hit.writable) fail(`Data source "${hit.displayName}" (${hit.dataSource}) is ${hit.input || 'an unknown'} input of kind ${hit.kind}; Google only accepts product writes into an API-input product feed.`);
    return { ds: hit, created: false };
  }
  const all = (await listMerchantDataSources(m, { merchantCenterId: acct })).dataSources;
  const cl = String(input.contentLanguage || '').trim().toLowerCase();
  const fl = String(input.feedLabel || '').trim().toUpperCase();
  const listed = all.filter((r) => r.writable && (!r.feedLabel || !fl || (r.feedLabel === fl && r.contentLanguage === cl)));
  const fits = [];
  for (const r of listed) { try { fits.push(await getMerchantDataSource(m, acct, r.dataSource)); } catch (e) { if (e?.status !== 404) throw e; } }
  if (fits.length === 1) return { ds: fits[0], created: false };
  if (fits.length > 1) fail(`Merchant Center ${acct} has ${fits.length} writable product data sources: ${fits.map((r) => `${r.displayName} (${r.dataSource}${r.feedLabel ? `, ${r.feedLabel}/${r.contentLanguage}` : ''})`).join('; ')}. Pass dataSource to say which one.`);
  if (!create) fail(`Merchant Center ${acct} has no writable product feed (an API-input product data source). createMerchantDataSource makes one.`, 404);
  if (!fl || !cl) fail(`Merchant Center ${acct} has no writable product feed yet, so one has to be created, and it needs contentLanguage (e.g. "en") and feedLabel (e.g. "US"). Pass both, or create the feed and name it with dataSource. Nothing was created.`);
  const made = await createMerchantDataSource(m, { merchantCenterId: acct, displayName: String(input.dataSourceName || '').trim() || 'API feed', feedLabel: fl, contentLanguage: cl }, { beforeWrite });
  return { ds: merchantDsRow(made.raw), created: true };
}

/** The product segment: content_language~feed_label~offer_id, unpadded base64url (always encoded). */
export const merchantProductSeg = (contentLanguage, feedLabel, offerId) => Buffer.from(`${contentLanguage}~${feedLabel}~${offerId}`, 'utf8').toString('base64url');

/** `{ value | amountMicros, currencyCode }` → Google's Price (amountMicros is a string int64). */
export function merchantMoney(p, field) {
  if (p == null) return undefined;
  const cur = String(p.currencyCode || p.currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) fail(`${field} needs a three-letter ISO 4217 currencyCode (for example "USD").`);
  let micros = p.amountMicros;
  if (micros == null && p.value != null) {
    const n = Number(p.value);
    if (!Number.isFinite(n) || n < 0) fail(`${field}.value must be a non-negative number of ${cur} (for example 19.99).`);
    micros = Math.round(n * 1e6);
  }
  if (micros == null) fail(`${field} needs either value (in ${cur}) or amountMicros.`);
  const n = Number(micros);
  if (!Number.isFinite(n) || n < 0) fail(`${field}.amountMicros must be a non-negative whole number of micros.`);
  return { amountMicros: String(Math.round(n)), currencyCode: cur };
}

const NAMED_ATTRS = ['title', 'description', 'link', 'imageLink', 'availability', 'condition', 'brand', 'gtin', 'mpn', 'googleProductCategory', 'color', 'size', 'material', 'ageGroup', 'gender', 'itemGroupId', 'mobileLink', 'canonicalLink', 'identifierExists'];
/** What Google needs before a product can serve. Disclosed after a write, never refused (a supplemental row is legitimately partial). */
export const MERCHANT_SHOPPING_REQUIRED = Object.freeze(['title', 'description', 'link', 'imageLink', 'availability', 'price']);

/** The productAttributes of a write: named convenience fields, prices, and anything in `attributes` verbatim (wins). */
export function merchantBuildAttributes(input = {}) {
  const a = {};
  for (const k of NAMED_ATTRS) if (input[k] !== undefined && input[k] !== null && input[k] !== '') a[k] = input[k];
  const price = merchantMoney(input.price, 'price'); if (price) a.price = price;
  const sale = merchantMoney(input.salePrice, 'salePrice'); if (sale) a.salePrice = sale;
  if (Array.isArray(input.additionalImageLinks) && input.additionalImageLinks.length) a.additionalImageLinks = input.additionalImageLinks.map(String);
  if (Array.isArray(input.productTypes) && input.productTypes.length) a.productTypes = input.productTypes.map(String);
  if (input.attributes && typeof input.attributes === 'object') Object.assign(a, input.attributes);
  return a;
}

/** The ProductInput body an upsert sends (pure, so a test can assert it). */
export function merchantProductInputBody({ offerId, contentLanguage, feedLabel, ...input }) {
  const body = { offerId: String(offerId || '').trim(), contentLanguage, feedLabel, productAttributes: merchantBuildAttributes(input) };
  if (Array.isArray(input.customAttributes) && input.customAttributes.length) body.customAttributes = input.customAttributes.map((c) => ({ name: String(c?.name || ''), value: String(c?.value ?? '') })).filter((c) => c.name);
  return body;
}

/** UPSERT a product (whole-row insert). The reply is built from Google's stored ProductInput. */
export async function upsertMerchantProduct(m, input = {}, { beforeWrite } = {}) {
  const acct = need(input);
  const offerId = String(input.offerId || '').trim();
  if (!offerId) fail('Pass offerId: your own unique, immutable id for the product.');
  const { ds, created } = await resolveMerchantDataSource(m, acct, input, { create: true, beforeWrite });
  const contentLanguage = String(ds.contentLanguage || input.contentLanguage || '').trim().toLowerCase();
  const feedLabel = String(ds.feedLabel || input.feedLabel || '').trim().toUpperCase();
  if (!contentLanguage || !feedLabel) fail(`Data source "${ds.displayName}" accepts products in any market, so this needs contentLanguage (e.g. "en") and feedLabel (e.g. "US"). Both are IMMUTABLE on the product, and a wrong feedLabel is a product that never serves, so it is not guessed.`);
  if (ds.feedLabel && input.feedLabel && String(input.feedLabel).trim().toUpperCase() !== ds.feedLabel) fail(`Data source "${ds.displayName}" only accepts ${ds.feedLabel}/${ds.contentLanguage}, but feedLabel ${String(input.feedLabel).trim().toUpperCase()} was asked for.`);
  const body = merchantProductInputBody({ ...input, offerId, contentLanguage, feedLabel });
  await writeGate(beforeWrite, 'merchant.product.upsert', { merchantCenterId: acct, offerId });
  const d = await m.call(`/products/v1/accounts/${acct}/productInputs:insert`, { method: 'post', params: { dataSource: ds.dataSource }, body, product: offerId });
  const stored = d?.productAttributes || {};
  const missing = MERCHANT_SHOPPING_REQUIRED.filter((k) => !stored[k]);
  let processed = null, processedError = '';
  try { processed = await m.call(`/products/v1/accounts/${acct}/products/${merchantProductSeg(contentLanguage, feedLabel, offerId)}`); }
  catch (e) { processedError = e?.status === 404 ? 'Google has not built it yet' : (e?.message || 'could not read'); }
  return {
    merchantCenterId: acct, offerId: d?.offerId || offerId, productInput: d?.name || '', product: d?.product || '',
    contentLanguage: d?.contentLanguage || '', feedLabel: d?.feedLabel || '', dataSource: ds.dataSource, dataSourceDisplayName: ds.displayName, dataSourceCreated: created,
    attributes: stored, processedStatus: processed?.productStatus || null, raw: d,
    note: [
      `Google stored product input ${d?.name || '(no name returned)'} in "${ds.displayName}".`,
      created ? `The data source ${ds.dataSource} did not exist and was created for this write.` : '',
      missing.length ? `Google's record is missing ${missing.join(', ')}: a product without those cannot serve in Shopping ads or free listings.` : '',
      processed ? 'The processed product is already readable.' : `The processed product is not readable yet (${processedError || 'not found'}); Google builds it asynchronously, usually within minutes. The stored input above is the write.`,
    ].filter(Boolean).join(' '),
  };
}

/** PARTIAL UPDATE via productInputs.patch with an updateMask derived from the fields sent. */
export async function updateMerchantProduct(m, input = {}, { beforeWrite } = {}) {
  const acct = need(input);
  const offerId = String(input.offerId || '').trim();
  if (!offerId) fail('Pass offerId: the product to update.');
  const { ds } = await resolveMerchantDataSource(m, acct, input);
  const contentLanguage = String(ds.contentLanguage || input.contentLanguage || '').trim().toLowerCase();
  const feedLabel = String(ds.feedLabel || input.feedLabel || '').trim().toUpperCase();
  if (!contentLanguage || !feedLabel) fail(`Data source "${ds.displayName}" is not scoped to one market, so this needs contentLanguage and feedLabel: with offerId they ARE the product's identity.`);
  const productAttributes = merchantBuildAttributes(input);
  const fields = Object.keys(productAttributes);
  if (!fields.length) fail('Pass at least one attribute to change (price, availability, title, …). An empty updateMask is how a patch deletes fields by accident.');
  if (Array.isArray(input.customAttributes) && input.customAttributes.length) fail('Custom attributes take a different updateMask prefix and are not patched here; upsert the whole product instead.');
  const seg = merchantProductSeg(contentLanguage, feedLabel, offerId);
  await writeGate(beforeWrite, 'merchant.product.update', { merchantCenterId: acct, offerId, fields });
  let d;
  try { d = await m.call(`/products/v1/accounts/${acct}/productInputs/${seg}`, { method: 'patch', params: { dataSource: ds.dataSource, updateMask: fields.map((f) => `attributes.${f}`).join(',') }, body: { productAttributes }, product: offerId }); }
  catch (e) { if (e?.status === 404) fail(`Merchant Center ${acct} has no product ${offerId} (${contentLanguage}/${feedLabel}) in data source "${ds.displayName}", so nothing was updated.`, 404); throw e; }
  const echoed = d?.productAttributes || {};
  const confirmed = fields.filter((f) => echoed[f] !== undefined);
  const notEchoed = fields.filter((f) => echoed[f] === undefined);
  return { merchantCenterId: acct, offerId: d?.offerId || offerId, productInput: d?.name || '', contentLanguage: d?.contentLanguage || '', feedLabel: d?.feedLabel || '', dataSource: ds.dataSource, updated: fields, confirmedByGoogle: confirmed, attributes: echoed, partialResponse: true, raw: d,
    note: `Updated ${fields.join(', ')} on ${offerId}. Google confirmed ${confirmed.length ? confirmed.map((f) => `${f}=${JSON.stringify(echoed[f])}`).join(', ') : 'none of them by value'}${notEchoed.length ? ` and did not echo ${notEchoed.join(', ')}` : ''}. Only those fields were touched; Google's reply covers only them.` };
}

/**
 * DELETE one product. Without confirm:true nothing is deleted and the reply describes the product
 * read back from Google (not the id it was handed). Recoverable by re-inserting the offerId.
 */
export async function deleteMerchantProduct(m, input = {}, { beforeWrite } = {}) {
  const acct = need(input);
  const offerId = String(input.offerId || '').trim();
  if (!offerId) fail('Pass offerId: the product to delete.');
  const { ds } = await resolveMerchantDataSource(m, acct, input);
  const contentLanguage = String(ds.contentLanguage || input.contentLanguage || '').trim().toLowerCase();
  const feedLabel = String(ds.feedLabel || input.feedLabel || '').trim().toUpperCase();
  if (!contentLanguage || !feedLabel) fail(`Data source "${ds.displayName}" is not scoped to one market, so this needs contentLanguage and feedLabel: they are part of the product's identity.`);
  const seg = merchantProductSeg(contentLanguage, feedLabel, offerId);
  let target = null, targetErr = '';
  try { target = await m.call(`/products/v1/accounts/${acct}/products/${seg}`); } catch (e) { targetErr = e?.status === 404 ? '' : (e?.message || 'could not read'); }
  const ta = target?.productAttributes || {};
  const describe = target ? `"${ta.title || '(no title)'}"${ta.price?.amountMicros ? ` at ${(Number(ta.price.amountMicros) / 1e6).toFixed(2)} ${ta.price.currencyCode || ''}`.trimEnd() : ''} (offerId ${offerId}, ${contentLanguage}/${feedLabel})` : `offerId ${offerId} (${contentLanguage}/${feedLabel})`;
  const caveat = target ? '' : ` Google returned no processed product for it${targetErr ? ` (${targetErr})` : ''}: a wrong offer id, or a product Google has not finished building. It does not mean nothing would be deleted.`;
  if (input.confirm !== true) {
    return { merchantCenterId: acct, offerId, contentLanguage, feedLabel, dataSource: ds.dataSource, deleted: false, needsConfirm: true, found: !!target,
      product: target ? { title: ta.title || '', price: ta.price || null, link: ta.link || '', availability: ta.availability || '' } : null,
      note: `Nothing was deleted. This would delete ${describe} from data source "${ds.displayName}".${caveat} Call again with confirm:true to go ahead.` };
  }
  await writeGate(beforeWrite, 'merchant.product.delete', { merchantCenterId: acct, offerId });
  try { await m.call(`/products/v1/accounts/${acct}/productInputs/${seg}`, { method: 'delete', params: { dataSource: ds.dataSource }, product: offerId }); }
  catch (e) { if (e?.status === 404) fail(`Merchant Center ${acct} has no product ${offerId} (${contentLanguage}/${feedLabel}) in data source "${ds.displayName}", so nothing was deleted.`, 404); throw e; }
  let still = null;
  try { still = await m.call(`/products/v1/accounts/${acct}/products/${seg}`); } catch { still = null; }
  return { merchantCenterId: acct, offerId, contentLanguage, feedLabel, dataSource: ds.dataSource, deleted: true, stillVisible: !!still,
    note: still ? `Google accepted the delete of ${describe}. The processed product still reads back, which is normal for a few minutes while Google rebuilds it.` : `Deleted ${describe}; Google no longer returns it.` };
}

/** DELETE a data source and every product in it. The unconfirmed call counts what would go with it. */
export async function deleteMerchantDataSource(m, input = {}, { beforeWrite, sleep = sleepMs } = {}) {
  const acct = need(input);
  const wanted = String(input.dataSource || '').trim();
  if (!wanted) fail('Pass dataSource: the feed to delete.');
  const ds = await getMerchantDataSource(m, acct, wanted);
  const name = ds.dataSource;
  let inFeed = null, countErr = '';
  try { inFeed = (await listMerchantProducts(m, { merchantCenterId: acct, limit: 250 })).products.filter((p) => p.dataSource === name).length; } catch (e) { countErr = e?.message || 'could not read'; }
  const radius = inFeed === null ? `Its products could not be counted (${countErr}), so how much would go with it is unknown.` : inFeed === 0 ? 'No products are in it.' : `${inFeed} product(s) are in it and will be deleted with it.`;
  if (input.confirm !== true) return { merchantCenterId: acct, dataSource: name, displayName: ds.displayName, productsInFeed: inFeed, deleted: false, needsConfirm: true, note: `Nothing was deleted. This would delete the data source "${ds.displayName}" (${name}). ${radius} Deleting a feed is not recoverable. Call again with confirm:true to go ahead.` };
  await writeGate(beforeWrite, 'merchant.datasource.delete', { merchantCenterId: acct, dataSource: name, productsInFeed: inFeed });
  await m.call(`/datasources/v1/${name}`, { method: 'delete' });
  const gone = async () => { try { await getMerchantDataSource(m, acct, name); return false; } catch (e) { if (e?.status === 404) return true; throw e; } };
  let confirmedGone = await gone();
  if (!confirmedGone) { await sleep(2000); confirmedGone = await gone(); }
  return { merchantCenterId: acct, dataSource: name, displayName: ds.displayName, accepted: true, confirmedGone, productsInFeed: inFeed,
    note: confirmedGone ? `Deleted the data source "${ds.displayName}" (${name})${inFeed ? ` and the ${inFeed} product(s) in it` : ''}; a re-read confirms Google no longer returns it.` : `Google accepted the delete of "${ds.displayName}" but still returns it on a re-read (its reads lag its writes); confirm in a minute rather than deleting again.` };
}
