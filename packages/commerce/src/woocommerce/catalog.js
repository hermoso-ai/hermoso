import { wooCall } from './api.js';
import { fail, writeGate } from '../internal.js';

const str = (v, max = 5000) => (v == null ? '' : String(v).trim().slice(0, max));
const listOf = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const pl = (n, w, many = w + 's') => `${n} ${n === 1 ? w : many}`;
const idOf = (v, what) => { const s = String(v ?? '').trim().replace(/^#/, ''); if (!/^\d+$/.test(s)) fail(`“${String(v ?? '').slice(0, 40)}” is not a ${what} id (a number). Nothing was changed.`); return Number(s); };
const moneyStr = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : undefined; };
const needConfirm = (o) => o.confirm !== true;
const actionOf = (o, allowed, dflt) => { const a = str(o.action || dflt).toLowerCase(); if (!allowed.includes(a)) fail(`action must be one of ${allowed.join(', ')} (it was “${str(o.action, 40)}”). Nothing was changed.`); return a; };
const limitOf = (o, max = 100, dflt = 20) => { const n = Number(o.limit ?? dflt); return Number.isInteger(n) && n >= 1 ? Math.min(max, n) : dflt; };
const dec = (t) => String(t ?? '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#8217;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export const WOO_PRODUCT_STATUSES = Object.freeze(['publish', 'draft', 'pending', 'private']);
const STATUS_WORDS = { active: 'publish', activate: 'publish', published: 'publish', live: 'publish', deactivate: 'draft', inactive: 'draft', archive: 'private', archived: 'private', hidden: 'private' };
const statusOf = (v, dflt = null) => { if (v == null || v === '') return dflt; const s = str(v).toLowerCase(); const m = STATUS_WORDS[s] || s; if (!WOO_PRODUCT_STATUSES.includes(m)) fail(`status must be publish (active), draft, pending or private (archived) — it was “${str(v, 30)}”. Nothing was changed.`); return m; };

export function wooPriceFields(v = {}) {
  const out = {};
  if (v.regularPrice !== undefined || v.salePrice !== undefined) {
    if (v.regularPrice !== undefined) { const r = moneyStr(v.regularPrice); if (r === undefined) fail('regularPrice must be a sum like 19.99. Nothing was changed.'); out.regular_price = r ?? ''; }
    if (v.salePrice !== undefined) { const s = moneyStr(v.salePrice); if (s === undefined) fail('salePrice must be a sum like 14.99, or empty to end the sale. Nothing was changed.'); out.sale_price = s ?? ''; }
    return out;
  }
  if (v.price === undefined && v.compareAtPrice === undefined) return out;
  const p = moneyStr(v.price), cmp = moneyStr(v.compareAtPrice);
  if (v.price !== undefined && (p === undefined || p === null)) fail(`price must be a sum like 19.99 (it was “${str(v.price, 30)}”). Nothing was changed.`);
  if (cmp === undefined) fail('compareAtPrice must be a sum like 24.99, or empty. Nothing was changed.');
  if (cmp && p && Number(cmp) <= Number(p)) fail(`compareAtPrice (${cmp}) must be above price (${p}): it is the "was" price the sale is taken from. Nothing was changed.`);
  if (cmp && p) { out.regular_price = cmp; out.sale_price = p; } else if (p) { out.regular_price = p; out.sale_price = ''; } else if (v.compareAtPrice !== undefined && !cmp) out.sale_price = '';
  return out;
}

export function wooProductView(p = {}, variations = null) {
  return { id: Number(p.id), name: dec(p.name), slug: p.slug || '', type: p.type || null, status: p.status || null, sku: p.sku || '', permalink: p.permalink || null,
    regularPrice: p.regular_price ?? null, salePrice: p.sale_price || null, price: p.price ?? null, stockStatus: p.stock_status || null,
    description: p.description ?? null, shortDescription: p.short_description ?? null,
    categories: (p.categories || []).map((x) => ({ id: Number(x.id), name: dec(x.name) })), tags: (p.tags || []).map((x) => dec(x.name)),
    images: (p.images || []).map((i) => ({ id: Number(i.id), src: i.src || null, alt: i.alt || '' })),
    attributes: (p.attributes || []).map((a) => ({ id: Number(a.id) || 0, name: dec(a.name), options: a.options || [], variation: a.variation === true, visible: a.visible === true, position: a.position ?? 0 })),
    meta: (p.meta_data || []).filter((m) => m && !String(m.key || '').startsWith('_')).map((m) => ({ id: m.id, key: m.key, value: m.value })),
    ...(variations ? { variations: variations.map((v) => ({ id: Number(v.id), sku: v.sku || '', regularPrice: v.regular_price ?? null, salePrice: v.sale_price || null, status: v.status || null, options: (v.attributes || []).map((a) => `${dec(a.name)}: ${a.option}`) })) } : { variationIds: p.variations || [] }) };
}
const prodLine = (p) => `“${p.name}” · ${p.status}${p.type && p.type !== 'simple' ? ` · ${p.type}` : ''}${p.regularPrice ? ` · ${p.salePrice ? `${p.salePrice} (was ${p.regularPrice})` : p.regularPrice}` : ''}${p.sku ? ` · SKU ${p.sku}` : ''} · ${pl(p.images.length, 'image')}${p.tags.length ? ` · tags ${p.tags.join(', ')}` : ''}${p.categories.length ? ` · in ${p.categories.map((x) => x.name).join(', ')}` : ''} · id ${p.id}`;
async function loadProduct(c, id, { withVariations = false } = {}) {
  const pid = idOf(id, 'product');
  const { data } = await wooCall(c, 'GET', `/products/${pid}`, { what: `product ${pid}` });
  if (data?.type === 'variation') fail(`${pid} is a variation of product ${data.parent_id}, not a product. Pass ${data.parent_id}. Nothing was changed.`);
  let vars = null;
  if (withVariations && data?.type === 'variable') vars = (await wooCall(c, 'GET', `/products/${pid}/variations`, { query: { per_page: 100 }, what: 'the variations' })).data || [];
  return wooProductView(data, vars || (withVariations ? [] : null));
}
const put = async (c, pid, body, what) => (await wooCall(c, 'PUT', `/products/${pid}`, { json: body, what })).data;
const imgsIn = (list) => listOf(list).map((m) => { const src = str(typeof m === 'string' ? m : (m?.url || m?.src), 2000); if (!/^https?:\/\//i.test(src)) fail(`Each image needs a public URL (it was “${src.slice(0, 80) || 'empty'}”). Host the file somewhere public first. Nothing was changed.`); return { src, ...(m?.alt || m?.altText ? { alt: str(m.alt || m.altText, 255) } : {}) }; });
const optsIn = (list) => listOf(list).map((o) => { const name = str(o?.name, 200); const values = listOf(o?.values ?? o?.options).map((v) => str(v, 200)).filter(Boolean); if (!name || !values.length) fail('Each option is { name, values: [...] }, e.g. { name: "Size", values: ["S", "M"] }. Nothing was changed.'); return { name, options: values, variation: o?.variation !== false, visible: o?.visible !== false }; });
const varAttrs = (v) => (Array.isArray(v.options) ? v.options : v.options && typeof v.options === 'object' ? Object.entries(v.options).map(([name, value]) => ({ name, value })) : []).map((x) => ({ name: str(x.name, 200), option: str(x.value ?? x.option, 200) }));
function fieldsIn(o, { partial }) {
  const b = {};
  const name = o.title ?? o.name;
  if (name !== undefined) b.name = str(name, 400);
  if (!partial && !b.name) fail('A product needs a title. Nothing was changed.');
  if (o.description !== undefined || o.descriptionHtml !== undefined) b.description = String(o.descriptionHtml ?? o.description ?? '');
  if (o.shortDescription !== undefined) b.short_description = String(o.shortDescription ?? '');
  if (o.handle !== undefined || o.slug !== undefined) b.slug = str(o.handle ?? o.slug, 200);
  if (o.sku !== undefined && !partial) b.sku = str(o.sku, 100);
  if (o.sku !== undefined && partial) b.sku = str(o.sku, 100);
  if (o.tags !== undefined) b.tags = listOf(o.tags).map((t) => ({ name: str(t, 200) })).filter((t) => t.name);
  if (o.categoryIds !== undefined) b.categories = listOf(o.categoryIds).map((x) => ({ id: idOf(x, 'category') }));
  if (o.featured !== undefined) b.featured = o.featured === true;
  return b;
}

export const WOO_PRODUCT_ACTIONS = Object.freeze(['list', 'get', 'create', 'update', 'duplicate', 'set_status', 'delete', 'tags', 'add_variants', 'update_variants', 'delete_variants', 'add_options', 'delete_options', 'add_images', 'remove_images', 'reorder_images', 'meta', 'store']);
export async function wooProducts(c, o = {}, { beforeWrite: userBeforeWrite } = {}) {
  const beforeWrite = () => writeGate(userBeforeWrite, `woocommerce.products.${String(o.action || '')}`, { store: c.base });
  const action = actionOf(o, WOO_PRODUCT_ACTIONS, o.id ? 'get' : 'list');
  if (action === 'store') {
    const idx = await c.http(c.root === 'rest_route' ? `${c.base}/?rest_route=/` : `${c.base}/wp-json/`, { method: 'GET', headers: { Accept: 'application/json' } }).catch(() => null);
    const opts = async (g) => { try { return Object.fromEntries(((await wooCall(c, 'GET', `/settings/${g}`, { what: `the ${g} settings` })).data || []).map((x) => [x.id, x.value])); } catch (e) { if (e.status === 401) throw e; return null; } };
    const gen = await opts('general'), prod = await opts('products');
    if (!gen) fail('The store did not return its general settings (WooCommerce ▸ Settings ▸ General). The key may lack permission to read settings. Nothing was changed.', 502);
    const [country, state] = String(gen.woocommerce_default_country || '').split(':');
    const store = { name: dec(idx?.json?.name || c.store || ''), url: idx?.json?.url || idx?.json?.home || c.base, currency: gen.woocommerce_currency || null, country: country || null, state: state || null,
      address: [gen.woocommerce_store_address, gen.woocommerce_store_address_2, gen.woocommerce_store_city, gen.woocommerce_store_postcode].filter(Boolean).join(', ') || null,
      sellsTo: gen.woocommerce_allowed_countries || null, shipsTo: gen.woocommerce_ship_to_countries || null, taxesEnabled: gen.woocommerce_calc_taxes === 'yes', couponsEnabled: gen.woocommerce_enable_coupons === 'yes',
      weightUnit: prod?.woocommerce_weight_unit || null, dimensionUnit: prod?.woocommerce_dimension_unit || null, platform: 'woocommerce' };
    return { action, store, lines: [`${store.name || c.base} · ${store.url}`, `currency ${store.currency || '?'} · based in ${store.country || '?'}${store.state ? ` (${store.state})` : ''} · sells to ${store.sellsTo || '?'}`, `taxes ${store.taxesEnabled ? 'on' : 'off'} · coupons ${store.couponsEnabled ? 'on' : 'OFF (WooCommerce ▸ Settings ▸ General)'} · weights in ${store.weightUnit || '?'}`],
      note: 'The store’s own settings, read from WooCommerce now.' };
  }
  if (action === 'list') {
    const st = o.status && str(o.status).toLowerCase() !== 'any' ? statusOf(o.status) : null;
    const query = { per_page: limitOf(o), page: Math.max(1, Number(o.page) || 1), status: st || 'any', search: str(o.query ?? o.title, 200) || undefined, sku: str(o.sku, 100) || undefined, category: o.categoryId ? String(idOf(o.categoryId, 'category')) : undefined, orderby: 'modified', order: 'desc' };
    const { data, headers } = await wooCall(c, 'GET', '/products', { query, what: 'the products' });
    const products = (Array.isArray(data) ? data : []).map((p) => wooProductView(p));
    const total = Number(headers?.['x-wp-total'] ?? NaN);
    return { action, count: products.length, total: Number.isFinite(total) ? total : null, products, lines: products.map(prodLine),
      note: products.length ? `${pl(products.length, 'product')}${Number.isFinite(total) ? ` of ${total}` : ''}, most recently changed first${Number.isFinite(total) && total > query.page * query.per_page ? `; page ${query.page + 1} has more` : ''}.` : 'No products match.' };
  }
  if (action === 'get') { const p = await loadProduct(c, o.id, { withVariations: true }); return { action, product: p, lines: [...(p.variations || []).map((v) => `variation ${v.options.join(', ')} · ${v.salePrice ? `${v.salePrice} (was ${v.regularPrice})` : v.regularPrice ?? '?'}${v.sku ? ` · SKU ${v.sku}` : ''} · id ${v.id}`), ...p.images.map((m, i) => `image ${i + 1}: ${m.alt || ''} · id ${m.id}`)], note: `${prodLine(p)}.${p.attributes.length ? ` Options: ${p.attributes.map((a) => `${a.name} (${a.options.join(', ')})`).join('; ')}.` : ''}` }; }
  if (action === 'create') {
    const body = fieldsIn(o, { partial: false });
    body.status = statusOf(o.status, 'draft');
    const opts = o.options ? optsIn(o.options) : [];
    const variants = listOf(o.variants);
    if (!variants.length) Object.assign(body, wooPriceFields(o));
    if (opts.length) { body.type = 'variable'; body.attributes = opts.map((a, i) => ({ ...a, position: i })); }
    else if (variants.length > 1) fail('Several variants need options (e.g. Size). Pass options: [{ name, values }] and give each variant its values. Nothing was changed.');
    else if (variants.length === 1) Object.assign(body, wooPriceFields(variants[0]), variants[0].sku !== undefined ? { sku: str(variants[0].sku, 100) } : {});
    if (o.images) body.images = imgsIn(o.images);
    if (body.status === 'publish' && needConfirm(o)) return { action, needsConfirm: true, created: false, plan: body, note: `This creates “${body.name}” PUBLISHED: shoppers can find and buy it on the store at once. Show the user, and call again with confirm:true once they agree, or leave status out to create it as a draft. Nothing was changed.` };
    await beforeWrite();
    const { data } = await wooCall(c, 'POST', '/products', { json: body, what: 'the new product' });
    const pid = Number(data?.id);
    let varNote = '';
    if (pid && opts.length && variants.length) {
      const create = variants.map((v) => ({ ...wooPriceFields(v), ...(v.sku !== undefined ? { sku: str(v.sku, 100) } : {}), attributes: varAttrs(v) }));
      try { const r = (await wooCall(c, 'POST', `/products/${pid}/variations/batch`, { json: { create }, what: 'the variations' })).data; const errs = (r?.create || []).filter((x) => x?.error); if (errs.length) varNote = ` ${errs.length} variation(s) were refused: ${errs.map((x) => x.error.message).join('; ')}.`; }
      catch (e) { varNote = ` The product was created, but its variations were NOT: ${e.message}`; }
    }
    let back = null; try { back = pid ? await loadProduct(c, pid, { withVariations: true }) : null; } catch { back = null; }
    return { action, created: !!pid, verified: back ? true : null, product: back || { id: pid }, note: back ? `Created ${prodLine(back)}${back.variations?.length ? ` with ${pl(back.variations.length, 'variation')}` : ''}.${varNote}${back.status !== 'publish' ? ' Shoppers do not see it until it is published (action:"set_status", status publish).' : ''}` : `WooCommerce created product ${pid || ''} but reading it back failed.${varNote}` };
  }
  if (action === 'set_status' || action === 'delete') {
    const ids = [...new Set([...listOf(o.ids), ...listOf(o.productIds), ...(o.id ? [o.id] : [])].map((x) => idOf(x, 'product')))];
    if (!ids.length) fail('Pass id (one product) or ids (several). Nothing was changed.');
    if (ids.length > 100) fail('At most 100 products a call. Nothing was changed.');
    const want = action === 'delete' ? null : statusOf(o.status);
    if (action === 'set_status' && !want) fail('Pass status: publish (active), draft, pending or private (archived). Nothing was changed.');
    const cur = []; for (const id of ids) cur.push(await loadProduct(c, id));
    const changing = action === 'delete' ? cur : cur.filter((p) => p.status !== want);
    if (!changing.length) return { action, changed: false, products: cur, note: `${cur.map((p) => `“${p.name}”`).join(', ')} ${cur.length === 1 ? 'is' : 'are'} already ${want}. Nothing was changed.` };
    const permanent = o.permanent === true;
    const buyerFacing = action === 'delete' || changing.some((p) => p.status === 'publish' || want === 'publish');
    if (buyerFacing && needConfirm(o)) return { action, needsConfirm: true, changed: false, products: changing,
      note: action === 'delete' ? `This ${permanent ? 'PERMANENTLY deletes' : 'moves to the WooCommerce trash (restorable from Products ▸ Trash)'} ${changing.map((p) => `“${p.name}”`).join(', ')}${changing.some((p) => p.status === 'publish') ? '; shoppers stop seeing it at once' : ''}. Show the user, and call again with confirm:true only once they agree. Nothing was changed.`
        : `This sets ${changing.map((p) => `“${p.name}” (now ${p.status})`).join(', ')} to ${want}. ${want === 'publish' ? 'Shoppers can find and buy a published product.' : 'Shoppers stop seeing it at once.'} Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    const results = [];
    if (action === 'delete') {
      for (const p of changing) {
        try { await wooCall(c, 'DELETE', `/products/${p.id}`, { query: permanent ? { force: 'true' } : {}, what: `deleting “${p.name}”` }); } catch (e) { results.push({ id: p.id, name: p.name, ok: false, error: e.message }); continue; }
        let st; try { st = (await wooCall(c, 'GET', `/products/${p.id}`, { what: 'the read-back' })).data?.status; } catch (e) { st = e.status === 404 ? 'gone' : undefined; }
        results.push({ id: p.id, name: p.name, ok: st === undefined ? null : permanent ? st === 'gone' : st === 'trash' || st === 'gone', status: st || null });
      }
    } else {
      const { data } = await wooCall(c, 'POST', '/products/batch', { json: { update: changing.map((p) => ({ id: p.id, status: want })) }, what: 'the status change' });
      for (const p of changing) { const u = (data?.update || []).find((x) => Number(x.id) === p.id); results.push({ id: p.id, name: p.name, ok: u?.error ? false : u?.status === want ? true : null, status: u?.status || null, ...(u?.error ? { error: u.error.message } : {}) }); }
    }
    const done = results.filter((r) => r.ok === true);
    return { action, changed: done.length > 0, verified: results.every((r) => r.ok === true) ? true : results.some((r) => r.ok === false) ? false : null, results,
      lines: results.map((r) => `“${r.name}”: ${r.ok === true ? (action === 'delete' ? (r.status === 'trash' ? 'in the trash' : 'deleted') : `now ${r.status}`) : r.ok === null ? 'accepted; the read-back did not confirm it' : r.error || `still ${r.status}`}`),
      note: `${action === 'delete' ? (permanent ? 'Deleted' : 'Trashed') : `Set to ${want}`}: ${done.length} of ${results.length}.` };
  }
  if (action === 'meta') {
    const p = await loadProduct(c, o.id);
    const set = Array.isArray(o.set) ? o.set : o.set && typeof o.set === 'object' ? Object.entries(o.set).map(([key, value]) => ({ key, value })) : [];
    const del = listOf(o.delete).map((k) => str(typeof k === 'object' ? k.key : k, 255)).filter(Boolean);
    if (!set.length && !del.length) return { action, product: p, meta: p.meta, lines: p.meta.map((m) => `${m.key} = ${typeof m.value === 'string' ? m.value.slice(0, 120) : JSON.stringify(m.value).slice(0, 120)}`), note: `${pl(p.meta.length, 'custom field')} on “${p.name}” (keys starting with _ are WooCommerce’s own and are not shown).` };
    const bad = [...set.map((m) => str(m?.key, 255)), ...del].filter((k) => !k || k.startsWith('_'));
    if (bad.length) fail('Keys are required and may not start with _ (WooCommerce’s own fields). Nothing was changed.');
    await beforeWrite();
    const meta_data = [...set.map((m) => ({ key: str(m.key, 255), value: m.value ?? '' })), ...del.map((key) => ({ key, value: null }))];
    const back = wooProductView(await put(c, p.id, { meta_data }, 'the custom fields'));
    const ok = set.every((m) => back.meta.some((x) => x.key === str(m.key, 255) && JSON.stringify(x.value) === JSON.stringify(m.value ?? ''))) && del.every((k) => !back.meta.some((x) => x.key === k));
    return { action, changed: true, verified: ok, meta: back.meta, note: `${set.length ? `Set ${set.map((m) => m.key).join(', ')}` : ''}${set.length && del.length ? '; ' : ''}${del.length ? `removed ${del.join(', ')}` : ''} on “${p.name}”${ok ? '' : ' — not every key reads back as sent'}.` };
  }
  if (action === 'tags') {
    const ids = [...new Set([...listOf(o.ids), ...listOf(o.productIds), ...(o.id ? [o.id] : [])].map((x) => idOf(x, 'product')))];
    const add = listOf(o.addTags ?? o.add).map((t) => str(t, 200)).filter(Boolean), rem = listOf(o.removeTags ?? o.remove).map((t) => str(t, 200).toLowerCase()).filter(Boolean);
    if (!ids.length || (!add.length && !rem.length)) fail('Pass ids (or id) and addTags and/or removeTags. Nothing was changed.');
    if (ids.length > 100) fail('At most 100 products a call. Nothing was changed.');
    const cur = []; for (const id of ids) cur.push((await wooCall(c, 'GET', `/products/${id}`, { what: `product ${id}` })).data);
    const update = cur.map((p) => { const keep = (p.tags || []).filter((t) => !rem.includes(dec(t.name).toLowerCase())).map((t) => ({ id: t.id })); const have = new Set((p.tags || []).map((t) => dec(t.name).toLowerCase())); return { id: p.id, tags: [...keep, ...add.filter((t) => !have.has(t.toLowerCase())).map((name) => ({ name }))] }; });
    await beforeWrite();
    const { data } = await wooCall(c, 'POST', '/products/batch', { json: { update }, what: 'the tag change' });
    const results = (data?.update || []).map((u) => { const low = (u.tags || []).map((t) => dec(t.name).toLowerCase()); return { id: Number(u.id), name: dec(u.name), tags: (u.tags || []).map((t) => dec(t.name)), ok: u.error ? false : add.every((t) => low.includes(t.toLowerCase())) && rem.every((t) => !low.includes(t)), ...(u.error ? { error: u.error.message } : {}) }; });
    return { action, changed: true, verified: results.length === ids.length && results.every((r) => r.ok), results, lines: results.map((r) => `“${r.name}”: ${r.error || `tags ${r.tags.join(', ') || 'none'}`}`), note: `${add.length ? `Added ${add.join(', ')}` : ''}${add.length && rem.length ? ' and ' : ''}${rem.length ? `removed ${rem.join(', ')}` : ''} on ${pl(ids.length, 'product')}.` };
  }
  if (action === 'duplicate') {
    const src = await loadProduct(c, o.id);
    await beforeWrite();
    const { data } = await wooCall(c, 'POST', `/products/${src.id}/duplicate`, { what: `duplicating “${src.name}”` });
    const nid = Number(data?.id);
    if (!nid) fail(`WooCommerce answered but returned no copy of “${src.name}”, so whether one exists is not known. Check the products list before trying again.`, 502);
    const title = str(o.newTitle || o.title, 400);
    if (title) await put(c, nid, { name: title }, 'naming the copy');
    let back = null; try { back = await loadProduct(c, nid, { withVariations: true }); } catch { back = null; }
    return { action, created: true, verified: back ? true : null, product: back || { id: nid }, note: back ? `Duplicated “${src.name}” as ${prodLine(back)}. WooCommerce makes every copy a DRAFT, and gives it a new SKU with a suffix (SKUs are unique).` : `WooCommerce made copy ${nid}; reading it back failed.` };
  }
  const p = await loadProduct(c, o.id, { withVariations: ['update_variants', 'delete_variants', 'add_variants'].includes(action) });
  if (action === 'update') {
    const body = fieldsIn(o, { partial: true });
    if (o.status !== undefined) fail('Status is changed with action:"set_status" (it can take a product off sale). Nothing was changed.');
    const price = p.type === 'variable' ? {} : wooPriceFields(o);
    if ((o.price !== undefined || o.regularPrice !== undefined) && p.type === 'variable') fail(`“${p.name}” is a variable product: prices live on its variations (action:"update_variants"). Nothing was changed.`);
    Object.assign(body, price);
    if (!Object.keys(body).length) fail('Nothing to change: pass title, description, shortDescription, handle, sku, tags, categoryIds, featured, price / compareAtPrice (or regularPrice / salePrice). Nothing was changed.');
    if (Object.keys(price).length && p.status === 'publish' && needConfirm(o)) return { action, needsConfirm: true, changed: false, product: p, note: `“${p.name}” is published, so this changes what shoppers pay now: ${p.salePrice ? `${p.salePrice} (was ${p.regularPrice})` : p.regularPrice ?? '?'} → ${price.sale_price ? `${price.sale_price} (was ${price.regular_price ?? p.regularPrice})` : price.regular_price ?? p.regularPrice}. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    const back = wooProductView(await put(c, p.id, body, `updating “${p.name}”`));
    const ok = (body.name === undefined || back.name === dec(body.name)) && (price.regular_price === undefined || Number(back.regularPrice) === Number(price.regular_price));
    return { action, updated: true, verified: ok, product: back, note: `Updated: ${prodLine(back)}.` };
  }
  if (action === 'add_options' || action === 'delete_options') {
    let attributes;
    if (action === 'add_options') {
      const add = optsIn(o.options);
      const clash = add.filter((a) => p.attributes.some((x) => x.name.toLowerCase() === a.name.toLowerCase()));
      if (clash.length) fail(`“${p.name}” already has ${clash.map((a) => a.name).join(', ')}. Nothing was changed.`);
      attributes = [...p.attributes.map((a) => (a.id ? { id: a.id, options: a.options, variation: a.variation, visible: a.visible, position: a.position } : { name: a.name, options: a.options, variation: a.variation, visible: a.visible, position: a.position })), ...add.map((a, i) => ({ ...a, position: p.attributes.length + i }))];
    } else {
      const names = listOf(o.names ?? o.options).map((x) => str(typeof x === 'object' ? x.name : x, 200).toLowerCase()).filter(Boolean);
      const miss = names.filter((n) => !p.attributes.some((a) => a.name.toLowerCase() === n));
      if (!names.length || miss.length) fail(`Pass names of options on “${p.name}”: ${p.attributes.map((a) => a.name).join(', ') || 'it has none'}. Nothing was changed.`);
      if (needConfirm(o)) return { action, needsConfirm: true, changed: false, product: p, note: `This removes ${names.join(', ')} from “${p.name}”; variations that used ${names.length === 1 ? 'it' : 'them'} no longer match a choice a shopper can make. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
      attributes = p.attributes.filter((a) => !names.includes(a.name.toLowerCase())).map((a) => (a.id ? { id: a.id, options: a.options, variation: a.variation, visible: a.visible, position: a.position } : { name: a.name, options: a.options, variation: a.variation, visible: a.visible, position: a.position }));
    }
    await beforeWrite();
    const body = { attributes, ...(action === 'add_options' && p.type === 'simple' && attributes.some((a) => a.variation) ? { type: 'variable' } : {}) };
    const back = wooProductView(await put(c, p.id, body, 'the options'));
    const ok = attributes.every((a) => back.attributes.some((x) => (a.id ? x.id === a.id : x.name.toLowerCase() === String(a.name).toLowerCase()))) && back.attributes.length === attributes.length;
    return { action, changed: true, verified: ok, product: back, note: `“${p.name}” now has options ${back.attributes.map((a) => `${a.name} (${a.options.join(', ')})`).join('; ') || 'none'}${body.type ? '; it became a variable product, so its prices move onto variations (action:"add_variants")' : ''}.` };
  }
  if (action === 'add_variants' || action === 'update_variants' || action === 'delete_variants') {
    if (p.type !== 'variable') fail(`“${p.name}” is a ${p.type} product without variations. Add options first (action:"add_options"), then variants. Its own price is changed with action:"update". Nothing was changed.`);
    const pathB = `/products/${p.id}/variations/batch`;
    if (action === 'delete_variants') {
      const ids = [...new Set(listOf(o.variantIds).map((x) => idOf(x, 'variation')))];
      const unknown = ids.filter((v) => !p.variations.some((x) => x.id === v));
      if (!ids.length || unknown.length) fail(`Pass variantIds of “${p.name}”: ${p.variations.map((v) => v.id).join(', ') || 'it has none'}. Nothing was changed.`);
      if (needConfirm(o)) return { action, needsConfirm: true, changed: false, product: p, note: `This permanently deletes ${pl(ids.length, 'variation')} of “${p.name}” (${ids.map((v) => p.variations.find((x) => x.id === v).options.join(', ')).join('; ')}). Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
      await beforeWrite();
      await wooCall(c, 'POST', pathB, { json: { delete: ids }, what: 'deleting the variations' });
    } else {
      const list = listOf(o.variants);
      if (!list.length) fail(`Pass variants: [${action === 'update_variants' ? '{ id, price?, compareAtPrice?, sku? }' : '{ price, compareAtPrice?, sku?, options: [{ name, value }] }'}]. Nothing was changed.`);
      if (list.length > 100) fail('At most 100 variants a call. Nothing was changed.');
      if (action === 'update_variants') {
        const update = list.map((v) => { const id = idOf(v.id ?? v.variantId, 'variation'); if (!p.variations.some((x) => x.id === id)) fail(`${id} is not a variation of “${p.name}”. Nothing was changed.`); const b = { id, ...wooPriceFields(v), ...(v.sku !== undefined ? { sku: str(v.sku, 100) } : {}), ...(v.status !== undefined ? { status: statusOf(v.status) } : {}) }; if (Object.keys(b).length < 2) fail('Each variant needs something to change: price, compareAtPrice, regularPrice, salePrice, sku or status. Nothing was changed.'); return b; });
        if (p.status === 'publish' && update.some((u) => u.regular_price !== undefined || u.sale_price !== undefined) && needConfirm(o)) return { action, needsConfirm: true, changed: false, product: p, note: `“${p.name}” is published, so this changes what shoppers pay now: ${update.filter((u) => u.regular_price !== undefined || u.sale_price !== undefined).map((u) => { const cur = p.variations.find((x) => x.id === u.id); return `${cur.options.join(', ')} ${cur.salePrice || cur.regularPrice} → ${u.sale_price || u.regular_price || cur.regularPrice}`; }).join('; ')}. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
        await beforeWrite();
        const { data } = await wooCall(c, 'POST', pathB, { json: { update }, what: 'the variation change' });
        const errs = (data?.update || []).filter((x) => x?.error); if (errs.length) fail(`WooCommerce refused: ${errs.map((x) => `${x.id}: ${x.error.message}`).join('; ')}. The others may have changed; action:"get" shows them.`);
      } else {
        const create = list.map((v) => { const attrs = varAttrs(v); if (!attrs.length) fail(`Each new variant names its option values, e.g. options: [{ name: "${p.attributes.find((a) => a.variation)?.name || 'Size'}", value: "…" }]. Nothing was changed.`); return { ...wooPriceFields(v), ...(v.sku !== undefined ? { sku: str(v.sku, 100) } : {}), attributes: attrs }; });
        await beforeWrite();
        const { data } = await wooCall(c, 'POST', pathB, { json: { create }, what: 'the new variations' });
        const errs = (data?.create || []).filter((x) => x?.error); if (errs.length && errs.length === create.length) fail(`WooCommerce refused every new variation: ${errs.map((x) => x.error.message).join('; ')}. Nothing was changed.`);
      }
    }
    const back = await loadProduct(c, p.id, { withVariations: true });
    return { action, changed: true, verified: true, product: back, lines: (back.variations || []).map((v) => `${v.options.join(', ')} · ${v.salePrice ? `${v.salePrice} (was ${v.regularPrice})` : v.regularPrice ?? '?'}${v.sku ? ` · SKU ${v.sku}` : ''} · id ${v.id}`), note: `“${p.name}” has ${pl(back.variations.length, 'variation')} now (read back).` };
  }
  if (action === 'add_images' || action === 'remove_images' || action === 'reorder_images') {
    let images;
    if (action === 'add_images') { const add = imgsIn(o.images); if (!add.length) fail('Pass images: [{ url, alt? }]. Nothing was changed.'); images = [...p.images.map((m) => ({ id: m.id })), ...add]; }
    else {
      const ids = listOf(o.imageIds).map((x) => idOf(x, 'image'));
      const unknown = ids.filter((m) => !p.images.some((x) => x.id === m));
      if (!ids.length || unknown.length) fail(`Pass imageIds of images on “${p.name}”: ${p.images.map((m) => m.id).join(', ') || 'it has none'}. Nothing was changed.`);
      if (action === 'remove_images') {
        if (needConfirm(o)) return { action, needsConfirm: true, changed: false, product: p, note: `This takes ${pl(ids.length, 'image')} off “${p.name}”${p.status === 'publish' ? ', which shoppers see now' : ''}. The files stay in the WordPress Media Library. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
        images = p.images.filter((m) => !ids.includes(m.id)).map((m) => ({ id: m.id }));
      } else { if (new Set(ids).size !== ids.length) fail('Each image once. Nothing was changed.'); images = [...ids, ...p.images.map((m) => m.id).filter((m) => !ids.includes(m))].map((id) => ({ id })); }
    }
    await beforeWrite();
    const back = wooProductView(await put(c, p.id, { images }, 'the images'));
    const ok = action === 'add_images' ? back.images.length >= images.length : back.images.map((m) => m.id).join(',') === images.map((m) => m.id).join(',');
    return { action, changed: true, verified: ok, product: back, imageIds: back.images.map((m) => m.id), note: `“${p.name}” has ${pl(back.images.length, 'image')} now${back.images[0] ? `; the main image is ${back.images[0].alt ? `“${back.images[0].alt}”` : `id ${back.images[0].id}`}` : ''}.${ok ? '' : ' It does not read back exactly as sent; check the product in WooCommerce.'}` };
  }
  fail('Unknown action.');
}

export const WOO_CATEGORY_ACTIONS = Object.freeze(['list', 'get', 'create', 'update', 'delete', 'add_products', 'remove_products']);
const catView = (k = {}) => ({ id: Number(k.id), name: dec(k.name), slug: k.slug || '', parent: Number(k.parent) || null, description: k.description || '', count: k.count ?? null, image: k.image?.src || null });
const catLine = (k) => `“${k.name}” (${k.slug}) · ${pl(k.count ?? 0, 'product')}${k.parent ? ` · under ${k.parent}` : ''} · id ${k.id}`;
async function loadCat(c, id) { const cid = idOf(id, 'category'); return catView((await wooCall(c, 'GET', `/products/categories/${cid}`, { what: `category ${cid}` })).data); }
export async function wooCategories(c, o = {}, { beforeWrite: userBeforeWrite } = {}) {
  const beforeWrite = () => writeGate(userBeforeWrite, `woocommerce.categories.${String(o.action || '')}`, { store: c.base });
  const action = actionOf(o, WOO_CATEGORY_ACTIONS, o.id ? 'get' : 'list');
  if (action === 'list') {
    const { data } = await wooCall(c, 'GET', '/products/categories', { query: { per_page: limitOf(o), search: str(o.query ?? o.title, 200) || undefined, orderby: 'name' }, what: 'the categories' });
    const cats = (Array.isArray(data) ? data : []).map(catView);
    return { action, categories: cats, lines: cats.map(catLine), note: cats.length ? `${pl(cats.length, 'category', 'categories')}.` : 'No categories match.' };
  }
  if (action === 'create') {
    const name = str(o.title ?? o.name, 200); if (!name) fail('A category needs a title. Nothing was changed.');
    await beforeWrite();
    const { data } = await wooCall(c, 'POST', '/products/categories', { json: { name, ...(o.handle ? { slug: str(o.handle, 200) } : {}), ...(o.description !== undefined ? { description: String(o.description) } : {}), ...(o.parentId ? { parent: idOf(o.parentId, 'category') } : {}), ...(o.imageUrl ? { image: { src: str(o.imageUrl, 2000) } } : {}) }, what: 'the new category' });
    let back = null; try { back = await loadCat(c, data?.id); } catch { back = null; }
    const pids = listOf(o.productIds).map((x) => idOf(x, 'product'));
    let added = null; if (back && pids.length) { added = await catMembers(c, back.id, pids, true); try { back = await loadCat(c, back.id); } catch {   } }
    return { action, created: !!data?.id, verified: back ? true : null, category: back || catView(data), note: `Created category ${catLine(back || catView(data))}.${added ? ` ${added.note}` : ''}` };
  }
  const k = await loadCat(c, o.id);
  if (action === 'get') {
    const { data } = await wooCall(c, 'GET', '/products', { query: { category: String(k.id), per_page: 20, status: 'any' }, what: 'its products' });
    const prods = (Array.isArray(data) ? data : []).map((p) => ({ id: Number(p.id), name: dec(p.name), status: p.status }));
    return { action, category: { ...k, sample: prods }, lines: prods.map((p) => `“${p.name}” · ${p.status} · id ${p.id}`), note: catLine(k) };
  }
  if (action === 'update') {
    const body = { ...(o.title !== undefined || o.name !== undefined ? { name: str(o.title ?? o.name, 200) } : {}), ...(o.handle !== undefined ? { slug: str(o.handle, 200) } : {}), ...(o.description !== undefined ? { description: String(o.description) } : {}), ...(o.parentId !== undefined ? { parent: o.parentId ? idOf(o.parentId, 'category') : 0 } : {}), ...(o.imageUrl !== undefined ? { image: o.imageUrl ? { src: str(o.imageUrl, 2000) } : null } : {}) };
    if (!Object.keys(body).length) fail('Nothing to change: pass title, handle, description, parentId or imageUrl. Nothing was changed.');
    await beforeWrite();
    const back = catView((await wooCall(c, 'PUT', `/products/categories/${k.id}`, { json: body, what: 'the category' })).data);
    return { action, updated: true, verified: body.name === undefined || back.name === dec(body.name), category: back, note: `Updated ${catLine(back)}.` };
  }
  if (action === 'delete') {
    if (needConfirm(o)) return { action, needsConfirm: true, deleted: false, category: k, note: `This permanently deletes the category ${catLine(k)} (WooCommerce keeps no trash for categories). Its products are NOT deleted; a product left in no category falls back to “Uncategorized”. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    await wooCall(c, 'DELETE', `/products/categories/${k.id}`, { query: { force: 'true' }, what: `deleting “${k.name}”` });
    let gone = null; try { await loadCat(c, k.id); gone = false; } catch (e) { gone = e.status === 404 ? true : null; }
    return { action, deleted: gone === true, verified: gone, note: gone ? `Deleted the category “${k.name}”; it no longer reads back.` : `WooCommerce accepted deleting “${k.name}”${gone === null ? '; the read-back failed' : ', but it still reads back'}.` };
  }
  if (action === 'add_products' || action === 'remove_products') {
    const pids = [...new Set(listOf(o.productIds).map((x) => idOf(x, 'product')))];
    if (!pids.length) fail('Pass productIds. Nothing was changed.');
    if (pids.length > 100) fail('At most 100 products a call. Nothing was changed.');
    await beforeWrite();
    const r = await catMembers(c, k.id, pids, action === 'add_products');
    return { action, changed: true, verified: r.ok, results: r.results, lines: r.results.map((x) => `“${x.name}”: ${x.error || (x.in ? 'in it' : 'not in it')}`), note: `${r.note}` };
  }
  fail('Unknown action.');
}
async function catMembers(c, cid, pids, adding) {
  const cur = []; for (const id of pids) cur.push((await wooCall(c, 'GET', `/products/${id}`, { what: `product ${id}` })).data);
  const update = cur.map((p) => { const ids = (p.categories || []).map((x) => Number(x.id)).filter((x) => x !== cid); return { id: p.id, categories: (adding ? [...ids, cid] : ids).map((id) => ({ id })) }; });
  const { data } = await wooCall(c, 'POST', '/products/batch', { json: { update }, what: 'the category change' });
  const results = (data?.update || []).map((u) => ({ id: Number(u.id), name: dec(u.name), in: (u.categories || []).some((x) => Number(x.id) === cid), ...(u.error ? { error: u.error.message } : {}) }));
  const ok = results.length === pids.length && results.every((x) => !x.error && x.in === adding);
  return { ok, results, note: `${adding ? 'Added' : 'Removed'} ${pl(pids.length, 'product')} ${adding ? 'to' : 'from'} the category; ${ok ? 'each reads back' : 'not every product reads back as changed (see the lines)'}${!adding ? '. A product left in no category falls back to “Uncategorized”' : ''}.` };
}

export const WOO_COUPON_ACTIONS = Object.freeze(['list', 'get', 'create', 'update', 'activate', 'deactivate', 'delete']);
export const WOO_COUPON_TYPES = Object.freeze(['percent', 'fixed_cart', 'fixed_product']);
export function wooCouponView(x = {}) {
  return { id: Number(x.id), code: x.code || '', status: x.status || null, active: x.status === 'publish', type: x.discount_type || null, amount: x.amount ?? null, description: x.description || '',
    expires: x.date_expires_gmt ? `${String(x.date_expires_gmt).replace(/Z?$/, '')}Z` : null, usageCount: x.usage_count ?? null, usageLimit: x.usage_limit ?? null, usageLimitPerUser: x.usage_limit_per_user ?? null,
    minimum: Number(x.minimum_amount) > 0 ? x.minimum_amount : null, maximum: Number(x.maximum_amount) > 0 ? x.maximum_amount : null, freeShipping: x.free_shipping === true, individualUse: x.individual_use === true,
    productIds: x.product_ids || [], categoryIds: x.product_categories || [], excludeSaleItems: x.exclude_sale_items === true, emails: x.email_restrictions || [] };
}
const couponWhat = (k) => `${k.type === 'percent' ? `${Number(k.amount)}% off` : `${k.amount} off${k.type === 'fixed_product' ? ' each eligible item' : ' the cart'}`}${k.freeShipping ? ' + free shipping' : ''}${k.minimum ? `, on ${k.minimum} or more` : ''}${k.productIds.length ? `, on ${pl(k.productIds.length, 'product')}` : ''}${k.categoryIds.length ? `, in ${pl(k.categoryIds.length, 'category', 'categories')}` : ''}`;
const couponLine = (k) => `${k.code.toUpperCase()} · ${k.active ? 'ON' : k.status === 'trash' ? 'in the trash' : `OFF (${k.status})`} · ${couponWhat(k)}${k.usageCount != null ? ` · used ${k.usageCount}${k.usageLimit ? ` of ${k.usageLimit}` : ''}` : ''}${k.expires ? ` · expires ${k.expires.slice(0, 10)}` : ''} · id ${k.id}`;
async function loadCoupon(c, o) {
  if (o.id) { const id = idOf(o.id, 'coupon'); return wooCouponView((await wooCall(c, 'GET', `/coupons/${id}`, { what: `coupon ${id}` })).data); }
  const code = str(o.code, 100); if (!code) fail('Pass id or code. Nothing was changed.');
  const { data } = await wooCall(c, 'GET', '/coupons', { query: { search: code, status: 'any', per_page: 20 }, what: `coupon ${code}` });
  const hits = (Array.isArray(data) ? data : []).filter((x) => String(x.code).toLowerCase() === code.toLowerCase() && x.status !== 'trash');
  if (!hits.length) fail(`The store has no coupon “${code}”. Nothing was changed.`, 404);
  if (hits.length > 1) fail(`The store has ${hits.length} coupons with the code “${code}” (${hits.map((x) => `id ${x.id}, ${x.status === 'publish' ? 'on' : 'off'}`).join('; ')}). Pass the id of the one you mean. Nothing was changed.`, 409);
  return wooCouponView(hits[0]);
}
function couponBody(o, { partial }) {
  const b = {};
  if (o.code !== undefined) { const cd = str(o.code, 100); if (!cd || /\s/.test(cd)) fail('code is the text shoppers type, without spaces. Nothing was changed.'); b.code = cd; }
  if (!partial && !b.code) fail('Pass code: the text shoppers type at checkout, e.g. SUMMER20. Nothing was changed.');
  const hasP = o.percentOff != null && o.percentOff !== '', hasA = o.amountOff != null && o.amountOff !== '';
  if (hasP && hasA) fail('Pass percentOff or amountOff, not both. Nothing was changed.');
  if (hasP) { const p = Number(o.percentOff); if (!Number.isFinite(p) || p <= 0 || p > 100) fail('percentOff must be more than 0 and at most 100. Nothing was changed.'); b.discount_type = 'percent'; b.amount = String(p); }
  if (hasA) { const a = Number(o.amountOff); if (!Number.isFinite(a) || a <= 0) fail('amountOff must be more than 0. Nothing was changed.'); b.discount_type = o.appliesOnEachItem === true ? 'fixed_product' : 'fixed_cart'; b.amount = a.toFixed(2); }
  if (!partial && !hasP && !hasA && o.freeShipping !== true) fail('Pass percentOff, amountOff, or freeShipping:true. Nothing was changed.');
  if (!partial && !hasP && !hasA) { b.discount_type = 'fixed_cart'; b.amount = '0'; }
  if (o.title !== undefined || o.description !== undefined) b.description = str(o.description ?? o.title, 1000);
  if (o.endsAt !== undefined) { if (o.endsAt === null || o.endsAt === '') b.date_expires_gmt = null; else { const t = Date.parse(String(o.endsAt)); if (!Number.isFinite(t)) fail(`endsAt “${str(o.endsAt, 40)}” is not a date. Nothing was changed.`); if (t <= Date.now()) fail('endsAt is already past, so the coupon would never work. Nothing was changed.'); b.date_expires_gmt = new Date(t).toISOString().slice(0, 19); } }
  if (o.usageLimit !== undefined) { if (o.usageLimit === null) b.usage_limit = null; else { const u = Number(o.usageLimit); if (!Number.isInteger(u) || u <= 0) fail('usageLimit is a whole number above 0, or null. Nothing was changed.'); b.usage_limit = u; } }
  if (o.oncePerCustomer !== undefined) b.usage_limit_per_user = o.oncePerCustomer === true ? 1 : null;
  if (o.minSubtotal !== undefined) { const m = moneyStr(o.minSubtotal); if (m === undefined) fail('minSubtotal must be a sum like 50.00. Nothing was changed.'); b.minimum_amount = m ?? ''; }
  if (o.freeShipping !== undefined) b.free_shipping = o.freeShipping === true;
  if (o.individualUse !== undefined) b.individual_use = o.individualUse === true;
  if (o.excludeSaleItems !== undefined) b.exclude_sale_items = o.excludeSaleItems === true;
  if (o.productIds !== undefined) b.product_ids = listOf(o.productIds).map((x) => idOf(x, 'product'));
  if (o.categoryIds !== undefined) b.product_categories = listOf(o.categoryIds).map((x) => idOf(x, 'category'));
  if (o.emails !== undefined) b.email_restrictions = listOf(o.emails).map((e) => str(e, 200)).filter(Boolean);
  return b;
}
export async function wooCoupons(c, o = {}, { beforeWrite: userBeforeWrite } = {}) {
  const beforeWrite = () => writeGate(userBeforeWrite, `woocommerce.coupons.${String(o.action || '')}`, { store: c.base });
  const action = actionOf(o, WOO_COUPON_ACTIONS, o.id || o.code ? 'get' : 'list');
  if (action === 'list') {
    const st = o.status == null || o.status === '' ? 'any' : { on: 'publish', active: 'publish', off: 'draft', inactive: 'draft' }[str(o.status).toLowerCase()] || fail('status is on or off (leave it out for both). Nothing was changed.');
    const { data, headers } = await wooCall(c, 'GET', '/coupons', { query: { per_page: limitOf(o), page: Math.max(1, Number(o.page) || 1), search: str(o.query ?? o.code, 100) || undefined, status: st, orderby: 'date', order: 'desc' }, what: 'the coupons' });
    const list = (Array.isArray(data) ? data : []).map(wooCouponView);
    const total = Number(headers?.['x-wp-total'] ?? NaN);
    return { action, coupons: list, total: Number.isFinite(total) ? total : null, lines: list.map(couponLine), note: list.length ? `${pl(list.length, 'coupon')}${Number.isFinite(total) ? ` of ${total}` : ''}, newest first.` : 'No coupons match.' };
  }
  if (action === 'create') {
    const body = couponBody(o, { partial: false });
    const { data: same } = await wooCall(c, 'GET', '/coupons', { query: { search: body.code, status: 'any', per_page: 20 }, what: `coupon ${body.code}` });
    const dup = (Array.isArray(same) ? same : []).filter((x) => String(x.code).toLowerCase() === body.code.toLowerCase() && x.status !== 'trash');
    if (dup.length) fail(`A coupon with the code “${body.code}” already exists (id ${dup[0].id}, ${dup[0].status === 'publish' ? 'on' : 'off'}). Change that one (action:"update" or "activate") or pick another code. Nothing was created.`, 409);
    const preview = wooCouponView({ ...body, status: 'publish' });
    if (needConfirm(o)) return { action, needsConfirm: true, created: false, plan: body, note: `This creates a live coupon on the store: ${couponLine({ ...preview, id: 'new' }).replace(/ · id new$/, '')}. Shoppers can use it at checkout at once, and every use is money off the store’s sales. Show the user, and call again with confirm:true only once they agree. Nothing was created.` };
    await beforeWrite();
    const { data } = await wooCall(c, 'POST', '/coupons', { json: { ...body, status: 'publish' }, what: 'the new coupon' });
    let back = null; try { back = await loadCoupon(c, { id: data?.id }); } catch { back = null; }
    return { action, created: !!data?.id, verified: back ? back.code === String(body.code).toLowerCase() || back.code === body.code : null, coupon: back || wooCouponView(data), note: `Created ${couponLine(back || wooCouponView(data))}.` };
  }
  const k = await loadCoupon(c, o);
  if (action === 'get') return { action, coupon: k, note: couponLine(k) };
  if (action === 'activate' || action === 'deactivate') {
    const on = action === 'activate', want = on ? 'publish' : 'draft';
    if (k.status === want) return { action, changed: false, coupon: k, note: `${k.code.toUpperCase()} is already ${on ? 'on' : 'off'}. Nothing was changed.` };
    if (k.status === 'trash' && on) fail(`${k.code.toUpperCase()} is in the trash. Restore it in WooCommerce ▸ Marketing ▸ Coupons ▸ Trash first. Nothing was changed.`);
    if (needConfirm(o)) return { action, needsConfirm: true, changed: false, coupon: k, note: on ? `This switches ${k.code.toUpperCase()} back on (${couponWhat(k)}): shoppers can use it at checkout from now. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` : `This switches ${k.code.toUpperCase()} off: it stops working at checkout for every shopper, now (it is kept as a draft and can be switched back on). Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    const back = wooCouponView((await wooCall(c, 'PUT', `/coupons/${k.id}`, { json: { status: want }, what: 'the coupon' })).data);
    return { action, changed: true, verified: back.status === want, coupon: back, note: back.status === want ? `${k.code.toUpperCase()} is ${on ? 'ON: it works at checkout again' : 'OFF: it no longer works at checkout'}.` : `WooCommerce accepted it, but the coupon reads ${back.status}.` };
  }
  if (action === 'update') {
    const body = couponBody(o, { partial: true });
    if (!Object.keys(body).length) fail('Nothing to change: pass code, percentOff or amountOff, endsAt, usageLimit, oncePerCustomer, minSubtotal, freeShipping, individualUse, excludeSaleItems, productIds, categoryIds, emails or description. Nothing was changed.');
    if (k.active && needConfirm(o)) return { action, needsConfirm: true, changed: false, coupon: k, plan: body, note: `${k.code.toUpperCase()} is ON, so this changes what shoppers get now (${Object.keys(body).join(', ')}). Now: ${couponLine(k)}. Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    const back = wooCouponView((await wooCall(c, 'PUT', `/coupons/${k.id}`, { json: body, what: 'the coupon' })).data);
    return { action, changed: true, verified: (body.amount === undefined || Number(back.amount) === Number(body.amount)) && (body.code === undefined || back.code === body.code.toLowerCase()), coupon: back, note: `Updated: ${couponLine(back)}.` };
  }
  if (action === 'delete') {
    const permanent = o.permanent === true;
    if (needConfirm(o)) return { action, needsConfirm: true, deleted: false, coupon: k, note: `This ${permanent ? 'PERMANENTLY deletes' : 'moves to the trash'} ${couponLine(k)}; it stops working at checkout. To pause it instead, use action:"deactivate". Show the user, and call again with confirm:true only once they agree. Nothing was changed.` };
    await beforeWrite();
    await wooCall(c, 'DELETE', `/coupons/${k.id}`, { query: permanent ? { force: 'true' } : {}, what: 'deleting the coupon' });
    let st; try { st = (await wooCall(c, 'GET', `/coupons/${k.id}`, { what: 'the read-back' })).data?.status; } catch (e) { st = e.status === 404 ? 'gone' : undefined; }
    const ok = st === undefined ? null : permanent ? st === 'gone' : st === 'trash' || st === 'gone';
    return { action, deleted: ok === true, verified: ok, note: ok ? `${k.code.toUpperCase()} is ${st === 'trash' ? 'in the trash (restorable in WooCommerce ▸ Marketing ▸ Coupons)' : 'deleted'}.` : `WooCommerce accepted deleting ${k.code.toUpperCase()}${ok === null ? '; the read-back failed' : `, but it still reads ${st}`}.` };
  }
  fail('Unknown action.');
}

export const WOO_CATALOG = Object.freeze({
  products: { fn: wooProducts, path: 'products', actions: WOO_PRODUCT_ACTIONS },
  categories: { fn: wooCategories, path: 'categories', actions: WOO_CATEGORY_ACTIONS },
  coupons: { fn: wooCoupons, path: 'coupons', actions: WOO_COUPON_ACTIONS },
});
export const WOO_CATALOG_TOOLS = Object.freeze(Object.keys(WOO_CATALOG));
export function wooCatalogText(d = {}) { return [d.note || 'Done.', ...(Array.isArray(d.lines) ? d.lines.slice(0, 60).map((l) => `• ${l}`) : [])].join('\n'); }
