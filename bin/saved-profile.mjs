
export async function savedProfileState({ apiBase, token, profile, fetchImpl = globalThis.fetch, timeoutMs = 8000 }) {
  if (!profile || profile === 'default' || !token) return 'ok';
  let res;
  try { res = await fetchImpl(`${String(apiBase).replace(/\/+$/, '')}/api/brands`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) }); }
  catch { return 'unknown'; }
  if (!res || !res.ok) return 'unknown';
  let j; try { j = await res.json(); } catch { return 'unknown'; }
  const brands = (j && (j.data?.brands || j.brands)) || null;
  if (!Array.isArray(brands) || !brands.length) return 'unknown';
  return brands.some((b) => b && String(b.id) === String(profile)) ? 'ok' : 'missing';
}

export async function resolveSavedProfile(cfg, { env = process.env, apiBase, token, fetchImpl } = {}) {
  const c = { ...(cfg || {}) };
  const saved = c.profile && c.profile !== 'default' ? String(c.profile) : '';
  if (!saved || env.HERMOSO_PROFILE || c.owner || c.profileVerified === saved) return { profile: saved, cfg: c, changed: false, warning: '' };
  const st = await savedProfileState({ apiBase, token, profile: saved, fetchImpl });
  if (st === 'ok') { c.profileVerified = saved; return { profile: saved, cfg: c, changed: true, warning: '' }; }
  if (st === 'unknown') return { profile: saved, cfg: c, changed: false, warning: '' };
  delete c.profile; delete c.profileVerified;
  return { profile: '', cfg: c, changed: true, warning: `hermoso: the saved profile "${saved}" is not on this account any more, so this runs on your default profile (cleared from ~/.hermoso/config.json; list_brands shows your profiles, use_brand picks one).` };
}
