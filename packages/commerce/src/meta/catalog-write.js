import { deleteRadius as adsRadius, deleteGate as adsDeleteGate, deleteVerdict as adsDeleteVerdict, deleteNote as adsDeleteNote, blastSentence as adsBlastSentence } from '../delete-gate.js';
import { writeGate } from '../internal.js';

const s = (v) => String(v ?? '').trim();
const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');

export const META_CATALOG_VERTICALS = Object.freeze([
  'adoptable_pets', 'apps_and_software', 'articles_and_publications', 'commerce', 'destinations', 'flights',
  'generic', 'home_listings', 'hotels', 'local_service_businesses', 'media_titles', 'offer_items', 'services',
  'offline_commerce', 'transactable_items', 'vehicles',
]);

export const META_CATALOG_DEFAULT_VERTICAL = 'commerce';

export const META_CATALOG_UPDATE_FIELDS = Object.freeze({
  name: { label: 'name' },
  default_image_url: { url: true, label: 'default image URL' },
  fallback_image_url: { url: true, label: 'fallback image URL' },
  da_display_settings: { json: true, label: 'dynamic-ad display settings' },
  destination_catalog_settings: { json: true, label: 'destination catalog settings' },
  flight_catalog_settings: { json: true, label: 'flight catalog settings' },
  store_catalog_settings: { json: true, label: 'store catalog settings' },
  partner_integration: { json: true, label: 'partner integration' },
  additional_vertical_option: { label: 'additional vertical option', enum: ['LOCAL_DA_CATALOG', 'LOCAL_PRODUCTS'] },
});

export const META_CATALOG_UPDATE_ALIASES = Object.freeze(Object.fromEntries(
  Object.keys(META_CATALOG_UPDATE_FIELDS).map((f) => [f.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), f]),
));

export const META_CATALOG_NAME_MAX = 200;

export const META_CATALOG_NODE_FIELDS = 'id,name,vertical,product_count,feed_count,business{id,name}';

export const META_CATALOG_DELETE_WARNING =
  'Meta does not let a product catalog be removed from a business portfolio and then restored, and it cannot be transferred to another portfolio — there is no archive and no undo. Its product sets go with it, and any ad set still bound to one of those sets stops having products to show.';

export const META_CATALOG_TOS_NOTE =
  'One thing worth ruling out if this keeps failing: Meta requires the business portfolio to have accepted the catalog Terms of Service before ANY catalog call works, and Meta’s documented way to accept them is to create a first catalog by hand in Business Manager (Commerce Manager ▸ Catalogs ▸ Create catalog). Meta publishes no error code for this, so it cannot be detected from the response — it is a one-time step per portfolio that no API call can do on the user’s behalf.';

export function resolveCatalogPortfolio(input = {}, { portfolios = [], portfoliosKnown = true } = {}) {
  const raw = s(input.businessId);
  if (/^\d+$/.test(raw)) return { ok: true, businessId: raw, resolved: null };
  const asked = s(input.businessName) || raw;
  if (!asked) return { ok: true, businessId: '', resolved: null };
  if (!portfoliosKnown) {
    return { ok: false, error: `The list of business portfolios could not be read from Meta, so “${asked}” could not be resolved to an id. That is a failed read and NOT proof the portfolio is missing — do not conclude it does not exist. Pass the numeric businessId instead, or run listMetaCatalogs again.` };
  }
  const rows = (portfolios || []).map((p) => ({ id: s(p?.id), name: s(p?.name) })).filter((p) => p.id);
  const norm = (v) => s(v).toLowerCase().replace(/\s+/g, ' ');
  const roster = rows.length
    ? rows.map((p) => `“${p.name || '(unnamed)'}” (id ${p.id})`).join(', ')
    : '(this login administers no business portfolio at all)';
  const exact = rows.filter((p) => norm(p.name) === norm(asked));
  if (exact.length === 1) return { ok: true, businessId: exact[0].id, resolved: { from: asked, to: exact[0].name, id: exact[0].id, how: 'exact' } };
  if (exact.length > 1) {
    return { ok: false, error: `“${asked}” matches ${exact.length} business portfolios on this login (${exact.map((p) => `id ${p.id}`).join(', ')}), so it is ambiguous and nothing was created. The owning portfolio is PERMANENT — Meta will not move a catalog between portfolios — so this is refused rather than guessed. Pass the numeric businessId of the one you mean.` };
  }
  const part = rows.filter((p) => norm(p.name).includes(norm(asked)) || norm(asked).includes(norm(p.name)));
  if (part.length === 1) return { ok: true, businessId: part[0].id, resolved: { from: asked, to: part[0].name, id: part[0].id, how: 'partial' } };
  if (part.length > 1) {
    return { ok: false, error: `“${asked}” could be any of ${part.length} business portfolios — ${part.map((p) => `“${p.name}” (id ${p.id})`).join(', ')} — so it is ambiguous and nothing was created. The owning portfolio cannot be changed afterwards, so pass the numeric businessId of the one you mean.` };
  }
  return { ok: false, error: `No business portfolio called “${asked}” is visible to this Meta login, so nothing was created. The portfolios it does administer are: ${roster}. Pass one of those names, or its numeric businessId. If the portfolio you expect is missing, this login is not an admin of it — Meta serves portfolios off the person, not the merchant.` };
}

export function catalogCreateVerdict(input = {}, { existing = [], existingKnown = true } = {}) {
  const businessId = digits(input.businessId);
  const rawBiz = s(input.businessId);
  if (!businessId) {
    return { ok: false, error: rawBiz
      ? `businessId must be the numeric business-portfolio id — “${rawBiz}” is not one. A portfolio NAME is not an id; listMetaCatalogs reports the id of every portfolio this login administers.`
      : 'Name the business portfolio the catalog belongs to — either its numeric businessId or its businessName. A catalog is owned by a PORTFOLIO, not by a Page or an ad account, and Meta will not let it be moved to another portfolio afterwards, so this is the one field that cannot be corrected later. It is never defaulted to “the only portfolio” for that reason. listMetaCatalogs reports every portfolio this login administers, with its id.' };
  }
  const name = s(input.name);
  if (!name) return { ok: false, error: 'Give the catalog a name. It is what every later call identifies it by — including the delete gate, which requires the name to be echoed back.' };
  if (name.length > META_CATALOG_NAME_MAX) {
    return { ok: false, error: `That catalog name is ${name.length} characters; Meta stores at most ${META_CATALOG_NAME_MAX}. A truncated name cannot be echoed back to the delete gate later, so it is refused here rather than silently cut.` };
  }
  const vertical = s(input.vertical).toLowerCase() || META_CATALOG_DEFAULT_VERTICAL;
  if (!META_CATALOG_VERTICALS.includes(vertical)) {
    return { ok: false, error: `“${s(input.vertical)}” is not a Meta catalog vertical. Meta accepts: ${META_CATALOG_VERTICALS.join(', ')}. It is refused rather than defaulted because Meta silently treats an absent vertical as “${META_CATALOG_DEFAULT_VERTICAL}” — so a typo would build an e-commerce catalog for someone who asked for something else, and they would find out when their feed refused to import. A catalog's vertical cannot be changed after it is created.` };
  }
  const warnings = [];
  if (!existingKnown) {
    warnings.push('The portfolio’s existing catalogs could not be read, so this was NOT checked for a duplicate name. Meta does not refuse a repeated name — it creates a second catalog with the same name and no way to tell them apart — so confirm afterwards that only one catalog carries this name.');
  } else if (input.allowDuplicateName !== true) {
    const clash = (existing || []).filter((c) => s(c?.name).toLowerCase() === name.toLowerCase());
    if (clash.length) {
      return { ok: false, error: `Business portfolio ${businessId} already has ${clash.length === 1 ? 'a catalog' : `${clash.length} catalogs`} called “${name}” (id ${clash.map((c) => s(c.id)).join(', ')}). Meta does NOT refuse a repeated name — it would silently create a SECOND catalog with the same name and nothing to tell them apart, so this refusal is this library's, not Meta's. If you meant to reach the existing one, use that id. If a previous create appeared to fail, this is very likely the catalog it actually made. If you genuinely want a second catalog with the same name, pass allowDuplicateName:true.` };
    }
  }
  if ((existing || []).some((c) => s(c?.name).toLowerCase() === name.toLowerCase()) && input.allowDuplicateName === true) {
    warnings.push(`This portfolio now has TWO catalogs with the same name “${name}”, because allowDuplicateName was set. Nothing in Meta's UI or in any tool listing will distinguish them apart from their ids, so quote the id whenever you refer to either.`);
  }
  return { ok: true, body: { name, vertical }, warnings };
}

export function catalogCreateReadback(node, { warnings = [] } = {}) {
  if (!node || !s(node.id)) {
    return 'Meta accepted the create but the catalog could not be read back, so there is nothing to confirm from. Do NOT tell the user the catalog exists — say Meta accepted it and the confirmation could not be read, and check Commerce Manager.';
  }
  const biz = node.business && s(node.business.name) ? ` in business portfolio “${s(node.business.name)}” (${s(node.business.id)})` : '';
  const head = `Created and read back from Meta: product catalog “${s(node.name)}” (id ${s(node.id)}), vertical ${s(node.vertical) || META_CATALOG_DEFAULT_VERTICAL}${biz}. It holds ${Number(node.product_count) || 0} product(s).`;
  const next = ' It is EMPTY until products are added — a catalog with no products binds to an ad set without error and then serves nothing. Add products through the merchant’s feed or Commerce Manager, or connect their Shopify catalog.';
  return `${head}${Number(node.product_count) ? '' : next}${warnings.length ? ` ⚠ ${warnings.join(' ')}` : ''}`;
}

export function catalogUpdateVerdict(input = {}) {
  const catalogId = digits(input.catalogId);
  const rawId = s(input.catalogId);
  if (!catalogId) {
    return { ok: false, error: rawId
      ? `catalogId must be the numeric catalog id from listMetaCatalogs — “${rawId}” is not one. A catalog NAME is not an id.`
      : 'Pass catalogId — the numeric catalog id from listMetaCatalogs.' };
  }
  const body = {}; const asked = {};
  for (const [alias, field] of Object.entries(META_CATALOG_UPDATE_ALIASES)) {
    if (input[alias] == null || s(input[alias]) === '') continue;
    const spec = META_CATALOG_UPDATE_FIELDS[field];
    let v = input[alias];
    if (spec.json && typeof v === 'object') v = JSON.stringify(v);
    v = s(v);
    if (spec.enum && !spec.enum.includes(v.toUpperCase())) {
      return { ok: false, error: `${alias} must be one of ${spec.enum.join(', ')} — “${v.slice(0, 40)}” is not. Meta answers an unknown value here with a generic “Invalid parameter” that names neither the field nor the accepted set.` };
    }
    if (spec.enum) v = v.toUpperCase();
    if (spec.url && !/^https?:\/\//i.test(v)) {
      return { ok: false, error: `${alias} must be a public http(s) URL — “${v.slice(0, 60)}” is not one. Meta fetches this image from its own servers, so a data: URI, a relative path or a localhost URL can never work, and Meta answers a bad one with {"success":true} for a value it did not store.` };
    }
    if (field === 'name' && v.length > META_CATALOG_NAME_MAX) {
      return { ok: false, error: `That catalog name is ${v.length} characters; Meta stores at most ${META_CATALOG_NAME_MAX}.` };
    }
    body[field] = v; asked[field] = v;
  }
  if (!Object.keys(body).length) {
    return { ok: false, error: `Nothing to update. Pass at least one of: ${Object.keys(META_CATALOG_UPDATE_ALIASES).join(', ')}. Meta answers an empty update with {"success":true} — the identical answer a real change gets — so an empty call would be reported as a successful rename that never happened. A catalog's VERTICAL and its owning business portfolio cannot be changed at all after creation.` };
  }
  return { ok: true, catalogId, body, asked };
}

export function catalogWriteReadback(after, asked = {}, before = null) {
  const keys = Object.keys(asked || {});
  if (!after || !s(after.id)) {
    return `COULD NOT TELL — Meta accepted the update (it answers {"success":true} and never returns the catalog), but the read-back that would prove it failed. Do NOT tell the user the catalog was changed; say Meta accepted the change and the confirmation could not be read, and check Commerce Manager.`;
  }
  const parts = []; const mismatched = [];
  for (const f of keys) {
    const want = s(asked[f]); const got = s(after[f]);
    const label = META_CATALOG_UPDATE_FIELDS[f]?.label || f;
    if (META_CATALOG_UPDATE_FIELDS[f]?.json) { parts.push(`${label} was submitted`); continue; }
    if (got && want && got === want) { parts.push(`${label} is now “${got}”`); continue; }
    mismatched.push(`${label} reads back as ${got ? `“${got}”` : 'empty'} and not as the “${want}” that was sent`);
  }
  const wasName = before && s(before.name) && s(after.name) && s(before.name) !== s(after.name)
    ? ` It was previously called “${s(before.name)}”.` : '';
  const head = `Read back from Meta: catalog ${s(after.id)}${parts.length ? ` — ${parts.join('; ')}` : ''}.`;
  const bad = mismatched.length
    ? ` ⚠ NOT CONFIRMED: ${mismatched.join('; ')}. Meta answered {"success":true} regardless — it does that for fields it ignores too — so do not report this as changed.`
    : '';
  return `${head}${wasName}${bad}`;
}

export function catalogRadius({ id, name, productCount, sets = [], countsKnown = true, liveSets = null } = {}) {
  const children = [];
  const p = Number(productCount);
  if (Number.isFinite(p) && p > 0) children.push({ label: p === 1 ? 'product' : 'products', count: p });
  const nSets = Array.isArray(sets) ? sets.length : Number(sets) || 0;
  if (nSets > 0) children.push({ label: nSets === 1 ? 'product set' : 'product sets', count: nSets });
  return adsRadius({
    platform: 'meta', label: 'product catalog', id: s(id), name: s(name),
    children, childrenKnown: countsKnown !== false,
    organic: true,
    emptyLine: 'holds no products and no product sets — there is nothing inside it to lose.',
    terminal: 'delete', reversible: false, cascades: true,
    vendorNote: META_CATALOG_DELETE_WARNING + (liveSets ? ` ${liveSets} of its product sets are bound to a live ad set.` : ''),
  });
}

export function catalogDeleteForceVerdict({ id, name, liveSetsKnown = false, liveSets = 0 } = {}, { force } = {}) {
  if (force !== true) return null;
  return {
    warning: `allow_delete_catalog_with_live_product_set was set, so Meta will delete catalog “${s(name) || s(id)}” even though ${liveSetsKnown && liveSets ? `${liveSets} of its product sets ${liveSets === 1 ? 'is' : 'are'}` : 'one or more of its product sets may be'} bound to a LIVE ad set. Any campaign serving from those sets keeps spending and stops having products to show. Pause those ad sets first if that is not what you want.`,
  };
}

export { adsDeleteGate as catalogDeleteGate, adsDeleteVerdict as catalogDeleteVerdict, adsDeleteNote as catalogDeleteNote, adsBlastSentence as catalogBlastSentence };

const err400 = (m) => Object.assign(new Error(m), { status: 400 });

/** The catalog node read back out of Meta, or null when the read could not run (distinct from "not there"). */
export async function readMetaCatalog(graph, catalogId) {
  try { const d = await graph('GET', `/${catalogId}`, { fields: META_CATALOG_NODE_FIELDS }); return d?.id ? d : null; } catch { return null; }
}

/** CREATE a catalog in a business portfolio (by id, or by an unambiguous portfolio name). */
export async function createMetaCatalog(graph, input = {}, { beforeWrite } = {}) {
  let portfolios = [], portfoliosKnown = true;
  if (!/^\d+$/.test(String(input.businessId ?? '').trim())) {
    try { portfolios = ((await graph('GET', '/me/businesses', { fields: 'id,name', limit: 50 }))?.data || []).map((b) => ({ id: String(b.id), name: b.name || '' })); } catch { portfoliosKnown = false; }
  }
  const pr = resolveCatalogPortfolio(input, { portfolios, portfoliosKnown });
  if (!pr.ok) throw err400(pr.error);
  const businessId = pr.businessId;
  let existing = [], existingKnown = true;
  if (businessId) { try { existing = (await graph('GET', `/${businessId}/owned_product_catalogs`, { fields: 'id,name', limit: 100 }))?.data || []; } catch { existingKnown = false; } }
  const v = catalogCreateVerdict({ ...input, businessId }, { existing, existingKnown });
  if (!v.ok) throw err400(v.error);
  await writeGate(beforeWrite, 'meta.catalog.create', { businessId, name: v.body.name });
  let created;
  try { created = await graph('POST', `/${businessId}/owned_product_catalogs`, v.body); }
  catch (e) { e.message = `${e.message} ${META_CATALOG_TOS_NOTE}`; throw e; }
  if (!created?.id) throw Object.assign(new Error('Meta accepted the request but returned no catalog id, so nothing can be confirmed. Check Commerce Manager before trying again: a catalog may exist.'), { status: 502 });
  const node = await readMetaCatalog(graph, created.id);
  const warnings = pr.resolved ? [`Portfolio “${pr.resolved.from}” was resolved to “${pr.resolved.to}” (id ${pr.resolved.id}); a catalog cannot be moved to another portfolio afterwards.`, ...v.warnings] : v.warnings;
  return { catalogId: String(created.id), catalog: node || null, businessId, ...(pr.resolved ? { resolvedPortfolio: pr.resolved } : {}), summary: catalogCreateReadback(node, { warnings }), ...(warnings.length ? { warning: warnings.join(' ') } : {}) };
}

/** UPDATE a catalog (POST /{catalog_id}); the summary compares Meta's re-read with what was asked. */
export async function updateMetaCatalog(graph, input = {}, { beforeWrite } = {}) {
  const v = catalogUpdateVerdict(input);
  if (!v.ok) throw err400(v.error);
  const before = await readMetaCatalog(graph, v.catalogId);
  await writeGate(beforeWrite, 'meta.catalog.update', { catalogId: v.catalogId, fields: Object.keys(v.body) });
  await graph('POST', `/${v.catalogId}`, v.body);
  const after = await readMetaCatalog(graph, v.catalogId);
  return { catalogId: v.catalogId, catalog: after || null, before: before || null, confirmed: !!after, summary: catalogWriteReadback(after, v.asked, before) };
}

/** What deleting a catalog would take with it (free, read-only). The catalog itself must resolve. */
export async function metaCatalogBlastRadius(graph, q = {}) {
  const catalogId = String(q.catalogId || '').replace(/[^0-9]/g, '');
  if (!catalogId) throw err400('Pass catalogId: the numeric catalog id from listMetaCatalogs.');
  const node = await readMetaCatalog(graph, catalogId);
  if (!node) throw Object.assign(new Error(`Meta would not return catalog ${catalogId}, so there is nothing to describe and nothing safe to delete: the id is wrong, it was already deleted, or it belongs to a portfolio this login does not administer. ${META_CATALOG_TOS_NOTE}`), { status: 404 });
  let sets = [], countsKnown = true;
  try { sets = (await graph('GET', `/${catalogId}/product_sets`, { fields: 'id,name,product_count', limit: 100 }))?.data || []; } catch { countsKnown = false; }
  const radius = catalogRadius({ id: catalogId, name: node.name, productCount: node.product_count, sets, countsKnown });
  return { catalogId, catalog: node, sets, radius, summary: adsBlastSentence(radius) };
}

/**
 * DELETE a catalog. Refused unless `confirm:true`, plus `confirmName` and `confirmChildren` when the
 * catalog holds products or sets. `allowDeleteWithLiveProductSet:true` forces past Meta's own block.
 */
export async function deleteMetaCatalog(graph, input = {}, { beforeWrite } = {}) {
  const { catalogId, catalog: node, sets, radius } = await metaCatalogBlastRadius(graph, input);
  const refusal = adsDeleteGate(radius, { confirm: input.confirm === true, confirmName: input.confirmName, confirmChildren: input.confirmChildren });
  if (refusal) throw Object.assign(new Error(refusal.error), { status: 400, need: refusal.need, needsConfirm: true });
  const forced = catalogDeleteForceVerdict({ id: catalogId, name: node.name, liveSetsKnown: false, liveSets: sets.length }, { force: input.allowDeleteWithLiveProductSet === true });
  await writeGate(beforeWrite, 'meta.catalog.delete', { catalogId, name: node.name });
  await graph('DELETE', `/${catalogId}`, input.allowDeleteWithLiveProductSet === true ? { allow_delete_catalog_with_live_product_set: 'true' } : {});
  const after = await readMetaCatalog(graph, catalogId);
  const verdict = adsDeleteVerdict({ readOk: true, stillResolves: !!after });
  return { catalogId, deleted: verdict === 'gone', verdict, summary: adsDeleteNote(radius, verdict, forced?.warning || '') };
}
