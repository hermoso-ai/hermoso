import { CreatorsError } from './util.js';

export const OPTOUT_KEY = 'creators.optout.v1';
export const OPTOUT_PLATFORMS = Object.freeze(['tiktok', 'instagram', 'youtube', 'facebook', 'x', 'threads']);

/** A handle or a pasted profile URL → the bare lowercase handle, or '' when it is not a possible handle. */
export function normHandle(h) {
  let v = String(h ?? '').trim().toLowerCase();
  const m = v.match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:tiktok\.com|instagram\.com|youtube\.com|facebook\.com|x\.com|twitter\.com|threads\.(?:net|com))\/(?:c\/|channel\/|user\/)?@?([^/?#\s]+)/);
  if (m) v = m[1];
  v = v.replace(/^@+/, '');
  return /^[a-z0-9._-]{1,100}$/.test(v) ? v : '';
}

/** An email, lowercased, or '' when it is not one. */
export function normEmail(e) {
  const v = String(e ?? '').trim().toLowerCase().replace(/^mailto:/, '');
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254 ? v : '';
}

/** An empty, well-formed list. */
export const emptyOptOut = () => ({ handles: {}, emails: {} });

/** A stored value of any age or shape, made well-formed. Unknown fields are dropped. */
export function normalizeOptOut(v) {
  const out = emptyOptOut();
  if (!v || typeof v !== 'object') return out;
  for (const [k, r] of Object.entries(v.handles || {})) {
    const h = normHandle(k);
    if (h) out.handles[h] = { at: Number(r?.at) || 0, platforms: Array.isArray(r?.platforms) ? r.platforms.filter((p) => OPTOUT_PLATFORMS.includes(p)) : [], note: String(r?.note || '').slice(0, 200) };
  }
  for (const [k, r] of Object.entries(v.emails || {})) {
    const e = normEmail(k);
    if (e) out.emails[e] = { at: Number(r?.at) || 0, note: String(r?.note || '').slice(0, 200) };
  }
  return out;
}

/** Fold one request into the list. Returns `{ list, added }` or throws a plain Error naming what was wrong. */
export function addOptOut(list, { handle, email, platform, note } = {}, now = Date.now()) {
  const next = normalizeOptOut(list);
  const h = handle != null && handle !== '' ? normHandle(handle) : '';
  const e = email != null && email !== '' ? normEmail(email) : '';
  if (handle && !h) throw new Error('handle is not a valid creator handle or profile link.');
  if (email && !e) throw new Error('email is not a valid email address.');
  if (!h && !e) throw new Error('Pass handle (a creator handle or profile link) and/or email.');
  const p = platform ? String(platform).toLowerCase() : '';
  if (p && !OPTOUT_PLATFORMS.includes(p)) throw new Error(`platform must be one of ${OPTOUT_PLATFORMS.join(', ')}, or left out for every platform.`);
  const added = [];
  if (h) {
    const prev = next.handles[h];
    const platforms = !p ? [] : prev && prev.platforms.length === 0 ? [] : [...new Set([...(prev?.platforms || []), p])];
    next.handles[h] = { at: prev?.at || now, platforms, note: String(note || prev?.note || '').slice(0, 200) };
    added.push(`@${h}${platforms.length ? ` (${platforms.join(', ')})` : ''}`);
  }
  if (e) {
    next.emails[e] = { at: next.emails[e]?.at || now, note: String(note || next.emails[e]?.note || '').slice(0, 200) };
    added.push(e);
  }
  return { list: next, added };
}

/** Take an entry off the list (an opt-out entered by mistake). */
export function removeOptOut(list, { handle, email } = {}) {
  const next = normalizeOptOut(list);
  const h = normHandle(handle), e = normEmail(email);
  const removed = [];
  if (h && next.handles[h]) { delete next.handles[h]; removed.push(`@${h}`); }
  if (e && next.emails[e]) { delete next.emails[e]; removed.push(e); }
  return { list: next, removed };
}

/** Is this creator (any row shape that carries platform / handle / username / email / accounts) on the list? */
export function isOptedOut(list, c) {
  if (!list || !c) return false;
  const handles = list.handles || {}, emails = list.emails || {};
  const check = (plat, raws) => {
    for (const raw of raws) {
      const h = normHandle(raw);
      if (!h || !handles[h]) continue;
      const ps = handles[h].platforms || [];
      if (!ps.length || !plat || ps.includes(plat)) return true;
    }
    return false;
  };
  if (check(String(c.platform || '').toLowerCase(), [c.handle, c.username, c.uniqueId, c.profileUrl])) return true;
  for (const a of Array.isArray(c.accounts) ? c.accounts : []) if (check(String(a?.platform || '').toLowerCase(), [a?.handle, a?.url])) return true;
  for (const raw of [c.email, ...(Array.isArray(c.emails) ? c.emails : [])]) { const e = normEmail(raw); if (e && emails[e]) return true; }
  return false;
}

/** Drop every opted-out creator. Returns the kept rows (same objects, same order) and how many were dropped. */
export function filterOptedOut(list, creators) {
  const rows = Array.isArray(creators) ? creators : [];
  const kept = rows.filter((c) => !isOptedOut(list, c));
  return { kept, removed: rows.length - kept.length };
}

/** Rows for a listing, newest first. */
export function optOutRows(list) {
  const l = normalizeOptOut(list);
  return [
    ...Object.entries(l.handles).map(([h, r]) => ({ kind: 'handle', value: `@${h}`, platforms: r.platforms.length ? r.platforms : 'all', at: r.at, note: r.note })),
    ...Object.entries(l.emails).map(([e, r]) => ({ kind: 'email', value: e, at: r.at, note: r.note })),
  ].sort((a, b) => b.at - a.at);
}

/**
 * The durable list behind a store (in-memory by default). `read()` is FAIL-CLOSED: a store error is rethrown as a
 * CreatorsError with code `optout_unreadable`, so every caller refuses rather than proceeding without the list.
 * @param {{ store?: object, key?: string, now?: () => number }} [opts]
 */
export function createOptOutList({ store, key = OPTOUT_KEY, now = () => Date.now() } = {}) {
  let mem = emptyOptOut();
  const st = store || { async get() { return mem; }, async set(_k, v) { mem = v; } };
  return {
    async read() {
      try { return normalizeOptOut(await st.get(key)); }
      catch (e) { throw new CreatorsError('The creator opt-out list could not be read, so nothing was searched or sent. Try again in a moment.', { code: 'optout_unreadable', status: 503, cause: e }); }
    },
    async add(entry) { const cur = await this.read(); const r = addOptOut(cur, entry, now()); await st.set(key, r.list); return r; },
    async remove(entry) { const cur = await this.read(); const r = removeOptOut(cur, entry); await st.set(key, r.list); return r; },
    async rows() { return optOutRows(await this.read()); },
    async has(creator) { return isOptedOut(await this.read(), creator); },
  };
}
