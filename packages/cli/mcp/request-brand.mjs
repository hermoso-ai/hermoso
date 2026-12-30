
export function requestBrandRef(req) {
  const h = req?.headers || {}, q = req?.query || {};
  const one = (v) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
  const owner = one(h['x-hermoso-owner']);
  if (one(req?.brandRef?.profileId)) return { ref: one(req.brandRef.profileId), owner: '', from: 'the brandId in the connector URL' };
  if (q.brand !== undefined) return one(q.brand) ? { ref: one(q.brand), owner: '', from: 'the brand in the connector URL' } : { ref: '', owner: '', from: 'the brand in the connector URL', unreadable: true };
  const user = one(h['x-hermoso-user']) || one(h['x-heist-user']);
  if (user) return { ref: user, owner, from: 'the X-Hermoso-User header' };
  return owner ? { ref: '', owner, from: 'the X-Hermoso-Owner header', unreadable: true } : null;
}

export async function resolveRequestBrand(req, resolve) {
  const n = requestBrandRef(req);
  if (!n) return null;
  if (n.unreadable) return { refused: `${n.from[0].toUpperCase()}${n.from.slice(1)} does not name one brand, so nothing was done. Send the brand's id, which list_brands prints.`, code: 'brand_unreadable' };
  let r = null;
  try { r = typeof resolve === 'function' ? await resolve(req, n.ref) : null; } catch { r = null; }
  if (!r || (!r.error && !r.profileId)) return { refused: `We couldn’t check which brand “${n.ref}” is right now, so nothing was done. Try again in a moment.`, code: 'brand_unconfirmed' };
  if (r.error) return { refused: `${r.error} (The brand was named by ${n.from}.)`, code: r.code || 'brand_not_found' };
  const theirs = String(r.ownerAccountId || ''), mine = String(req?.user?.accountId || '');
  if (n.owner && n.owner !== (theirs || mine)) return { refused: `“${n.ref}” is not a brand of the account named in the X-Hermoso-Owner header, so nothing was done. list_brands prints both values for each brand.`, code: 'brand_owner_mismatch' };
  return { profileId: String(r.profileId), ownerAccountId: theirs, name: String(r.name || r.profileId), from: n.from };
}

export const brandStoreFields = (b) => (!b ? {} : b.refused ? { brandRefusal: { message: b.refused, code: b.code } } : { profile: b.profileId, owner: b.ownerAccountId, namedBrand: { id: b.profileId, name: b.name, from: b.from } });

const ANSWERS_ANYWAY = new Set(['list_brands', 'find_tools', 'get_instructions', 'enable_tools', 'call_tool']);
export function namedBrandRefusal(tool, store) {
  const r = store?.brandRefusal;
  if (!r || ANSWERS_ANYWAY.has(String(tool || ''))) return null;
  return { content: [{ type: 'text', text: r.message }], structuredContent: { error: r.code, message: r.message }, isError: true };
}
export function namedBrandHolds(store, wantId = '') {
  const n = store?.namedBrand;
  if (!n || (wantId && String(wantId) === String(n.id))) return '';
  return `This connection names its brand on every request (${n.from}: ${n.name}, id ${n.id}), and that wins over a switch. To work in another brand, change that setting, or pass brand on the call.`;
}
export const planBrandRefusal = ({ plan, here }) => `This plan was made for “${plan.name}”, and you named ${here ? `“${here}”` : 'another brand'}. Nothing was made or charged. To make it for “${plan.name}”, name that brand (${plan.profileId || plan.id}); to make it for ${here ? `“${here}”` : 'the other one'}, plan it there first.`;
