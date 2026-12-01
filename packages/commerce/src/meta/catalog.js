export const META_CATALOG_FIELDS = 'id,name,vertical,product_count,feed_count,is_catalog_segment,is_local_catalog';

export const META_PRODUCT_SET_FIELDS = 'id,name,product_count,filter,auto_creation_type';

export const META_PRODUCT_FIELDS = 'id,retailer_id,name,price,availability,condition,brand,url,image_url,review_status';

export const META_CATALOG_PAGE_MAX = 100;

export const META_CATALOG_BINDING = Object.freeze({
  campaign: { field: 'product_catalog_id', param: 'productCatalogId', label: 'product catalog' },
  adset: { field: 'product_set_id', param: 'productSetId', label: 'product set' },
});

export const META_CATALOG_DEFAULT_EVENT = 'PURCHASE';

const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');

export function catalogBindVerdict(level, input = {}, { events = [] } = {}) {
  const lvl = String(level || '').toLowerCase();
  if (lvl !== 'campaign' && lvl !== 'adset') {
    return { ok: false, error: `catalogBindVerdict: level must be "campaign" or "adset" — got "${level}".` };
  }
  const catalogId = digits(input.productCatalogId);
  const setId = digits(input.productSetId);
  const rawCatalog = String(input.productCatalogId ?? '').trim();
  const rawSet = String(input.productSetId ?? '').trim();
  if (rawCatalog && !catalogId) return { ok: false, error: `productCatalogId must be the numeric catalog id from listMetaCatalogs — "${rawCatalog}" is not one. A catalog NAME is not an id.` };
  if (rawSet && !setId) return { ok: false, error: `productSetId must be the numeric product-set id from listMetaProductSets — "${rawSet}" is not one. A product-set NAME is not an id.` };
  if (lvl === 'campaign' && setId && !catalogId) {
    return { ok: false, error: `A product SET binds to the AD SET, not the campaign. Pass the CATALOG id here as productCatalogId (Meta: campaign promoted_object is {"product_catalog_id": …}), and pass productSetId ${setId} when you create the ad set under it.` };
  }
  if (lvl === 'adset' && catalogId && !setId) {
    return { ok: false, error: `A product CATALOG binds to the CAMPAIGN, not the ad set. The ad set takes a product SET — call listMetaProductSets for catalog ${catalogId}, pick one, and pass it as productSetId (Meta: ad-set promoted_object is {"product_set_id": …}). Every catalog has at least one set, so there is always one to pick.` };
  }
  if (lvl === 'campaign') {
    if (!catalogId) return { ok: true, promoted: null };
    return { ok: true, promoted: { product_catalog_id: catalogId } };
  }
  if (!setId) return { ok: true, promoted: null };
  if (String(input.pixelId ?? '').trim()) {
    return { ok: false, error: `An ad set has exactly ONE promoted_object and you gave it two: a product set (${setId}) and a pixel. Meta documents a catalog ad set as {"product_set_id": …} and never alongside a pixel_id. Drop pixelId to build the catalog ad set — its conversion event is set with conversionEvent, which Meta defaults to ${META_CATALOG_DEFAULT_EVENT} — or drop productSetId to build an ordinary pixel-optimized ad set.` };
  }
  const ev = String(input.conversionEvent || '').toUpperCase();
  if (ev && events.length && !events.includes(ev)) {
    return { ok: false, error: `conversionEvent must be one of ${events.join(', ')}.` };
  }
  return { ok: true, promoted: { product_set_id: setId, custom_event_type: ev || META_CATALOG_DEFAULT_EVENT } };
}

export function catalogEmptyNote({ count, businesses = 0, unreadable = 0 }) {
  if (count > 0) return '';
  if (!businesses) {
    return 'This Meta login administers NO business portfolio, and Meta serves product catalogs off the portfolio rather than off the Page — so there is nowhere to look, and this says nothing about whether the merchant has a catalog. Ask them to add this user to their Meta business portfolio in Business Settings, then issue a new token.';
  }
  const seen = `${businesses} business portfolio${businesses === 1 ? '' : 's'}`;
  const unread = unreadable ? ` ${unreadable} portfolio${unreadable === 1 ? ' was' : 's were'} unreadable, so this list is INCOMPLETE — it is not a count.` : '';
  return `NO PRODUCT CATALOG IS VISIBLE ON ${seen.toUpperCase()} — DO NOT REPORT THIS AS “THE MERCHANT HAS NO CATALOG”. Meta serves catalogs off the business portfolio, so a catalog owned by a portfolio this login does not administer is invisible here however complete it is in Commerce Manager. Check that (a) the catalog exists in Commerce Manager, and (b) this Meta user is an admin of the portfolio that owns it.${unread}`;
}

export function catalogProductCountNote(catalogs = []) {
  const empty = catalogs.filter(c => Number(c.productCount) === 0);
  if (!empty.length) return '';
  return `${empty.length === 1 ? 'One catalog holds' : `${empty.length} catalogs hold`} ZERO products (${empty.slice(0, 3).map(c => `“${c.name || c.id}”`).join(', ')}${empty.length > 3 ? `, +${empty.length - 3}` : ''}). An empty catalog binds to an ad set without error and then serves nothing at all — the ad is live, spending, and showing no products. Check the feed in Commerce Manager before pointing an ad at one.`;
}

export function catalogFailureNote(what = 'that catalog read') {
  return `Meta would not answer ${what}. The likeliest cause is that the token does not carry \`catalog_management\`, which is the permission Meta requires to read a business's product catalogs (re-issuing a token only helps if the app requests that permission). The other documented causes are: the connected user is not an admin of the portfolio that owns the catalog, or the business has not accepted the Marketing API Terms of Service (Meta requires that before any catalog is readable, and it is accepted by creating a catalog in Business Manager).`;
}

export function catalogBindReadback(po) {
  if (!po || typeof po !== 'object') return '';
  const set = po.product_set_id ? String(po.product_set_id) : '';
  const cat = po.product_catalog_id ? String(po.product_catalog_id) : '';
  if (!set && !cat) return '';
  const ev = po.custom_event_type ? String(po.custom_event_type) : '';
  if (set) return `product set ${set}${ev ? ` optimizing for ${ev}` : ''} (read back from Meta)`;
  return `product catalog ${cat} (read back from Meta)`;
}

export const META_CATALOG_FLOW_NOTE = `A catalog ad is bound at THREE levels and they are three different fields: the CAMPAIGN carries {"product_catalog_id"}, the AD SET carries {"product_set_id"}, and the AD CREATIVE carries its own product_set_id. Bind the campaign and the ad set here; build the creative with the same productSetId.`;

const pageLimit = (v, d) => Math.min(Math.max(parseInt(v, 10) || d, 1), META_CATALOG_PAGE_MAX);

/**
 * Every catalog of every business portfolio this token administers, plus the portfolio roster
 * (createMetaCatalog needs a portfolio id). `graph` is metaGraph({ accessToken }).
 * `blocked(row)` (optional) hides a portfolio or catalog the host does not allow.
 */
export async function listMetaCatalogs(graph, { blocked = () => false } = {}) {
  let businesses;
  try { businesses = ((await graph('GET', '/me/businesses', { fields: 'id,name', limit: 50 }))?.data || []).filter((b) => !blocked({ id: b.id, name: b.name, business: { id: b.id, name: b.name } })); }
  catch (e) { throw Object.assign(new Error(`${catalogFailureNote('the business-portfolio list')} (Meta said: ${e.message})`), { status: e.status || 400, metaCode: e.metaCode }); }
  const per = await Promise.all(businesses.map(async (b) => {
    try { return { business: b, catalogs: (await graph('GET', `/${b.id}/owned_product_catalogs`, { fields: META_CATALOG_FIELDS, limit: 50 }))?.data || [], error: '' }; }
    catch (e) { return { business: b, catalogs: [], error: e.message }; }
  }));
  const catalogs = [], unreadable = [];
  for (const row of per) {
    if (row.error) { unreadable.push({ businessId: String(row.business.id), business: row.business.name || '', error: row.error }); continue; }
    for (const c of row.catalogs) {
      const cat = { id: String(c.id), name: c.name || '', vertical: c.vertical || '', productCount: c.product_count ?? null, feedCount: c.feed_count ?? null, isSegment: !!c.is_catalog_segment, isLocal: !!c.is_local_catalog, business: row.business.name || '', businessId: String(row.business.id) };
      if (!blocked(cat)) catalogs.push(cat);
    }
  }
  const empty = catalogEmptyNote({ count: catalogs.length, businesses: businesses.length, unreadable: unreadable.length });
  const zero = catalogProductCountNote(catalogs);
  return { count: catalogs.length, catalogs, portfolios: businesses.map((b) => ({ id: String(b.id), name: b.name || '' })), ...(unreadable.length ? { unreadable } : {}), ...(empty ? { note: empty } : {}), ...(zero ? { warning: zero } : {}), flow: META_CATALOG_FLOW_NOTE };
}

/** The product sets of one catalog: what an ad set actually targets. */
export async function listMetaProductSets(graph, q = {}) {
  const catalogId = String(q.catalogId || '').replace(/[^0-9]/g, '');
  if (!catalogId) throw Object.assign(new Error('Pass catalogId: the numeric catalog id from listMetaCatalogs. A catalog NAME is not an id.'), { status: 400 });
  try {
    const d = await graph('GET', `/${catalogId}/product_sets`, { fields: META_PRODUCT_SET_FIELDS, limit: pageLimit(q.limit, 50) });
    const sets = (d?.data || []).map((s) => ({ id: String(s.id), name: s.name || '', productCount: s.product_count ?? null, filter: s.filter ?? null, autoCreated: s.auto_creation_type || '' }));
    return { catalogId, count: sets.length, sets,
      ...(sets.length ? {} : { note: `Catalog ${catalogId} has NO product sets, and an ad set binds to a SET rather than a catalog, so nothing here can be advertised yet.` }),
      ...(sets.some((s) => Number(s.productCount) === 0) ? { warning: 'At least one set holds ZERO products: an empty set binds without error and then serves nothing.' } : {}) };
  } catch (e) { throw Object.assign(new Error(`${catalogFailureNote(`the product sets of catalog ${catalogId}`)} (Meta said: ${e.message})`), { status: e.status || 400, metaCode: e.metaCode }); }
}

/** A page of a catalog's products. A REJECTED product is counted by product_count and never serves. */
export async function listMetaCatalogProducts(graph, q = {}) {
  const catalogId = String(q.catalogId || '').replace(/[^0-9]/g, '');
  if (!catalogId) throw Object.assign(new Error('Pass catalogId: the numeric catalog id from listMetaCatalogs.'), { status: 400 });
  try {
    const d = await graph('GET', `/${catalogId}/products`, { fields: META_PRODUCT_FIELDS, limit: pageLimit(q.limit, 25), ...(q.after ? { after: q.after } : {}) });
    const products = (d?.data || []).map((p) => ({ id: String(p.id), retailerId: p.retailer_id || '', name: p.name || '', price: p.price || '', availability: p.availability || '', condition: p.condition || '', brand: p.brand || '', url: p.url || '', imageUrl: p.image_url || '', reviewStatus: p.review_status || '' }));
    const rejected = products.filter((p) => /reject/i.test(p.reviewStatus));
    return { catalogId, count: products.length, products, after: d?.paging?.cursors?.after || null,
      ...(products.length ? {} : { note: `No products came back for catalog ${catalogId}. This is a page, not a count: the catalog may be empty or its feed may not have run yet.` }),
      ...(rejected.length ? { warning: `${rejected.length} product${rejected.length === 1 ? ' is' : 's are'} REJECTED by Meta (${rejected.slice(0, 3).map((p) => `“${p.name || p.retailerId || p.id}”`).join(', ')}${rejected.length > 3 ? `, +${rejected.length - 3}` : ''}) and will never be shown in an ad.` } : {}) };
  } catch (e) { throw Object.assign(new Error(`${catalogFailureNote(`the products of catalog ${catalogId}`)} (Meta said: ${e.message})`), { status: e.status || 400, metaCode: e.metaCode }); }
}
