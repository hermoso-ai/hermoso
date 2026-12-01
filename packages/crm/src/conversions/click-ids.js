import { parseCookieHeader, urlParams, lowerKeys } from './util.js';
import { HUB_CLICK_ID_KEYS } from './event.js';

const dec = (v) => { try { return decodeURIComponent(v || ''); } catch { return String(v || ''); } };

/** Stored reference key → the checkout-metadata field it is stamped into (and read back from at webhook time). */
export const EVIDENCE_FIELD = Object.freeze({
  oppref: 'purchase_oppref', obref: 'purchase_obref', gaCid: 'purchase_ga_cid', ttclid: 'purchase_ttclid', ttp: 'purchase_ttp',
  fbc: 'fbc', fbp: 'fbp', gclid: 'purchase_gclid', rdtCid: 'purchase_rdt_cid', liFatId: 'purchase_li_fat_id',
});
export const CLICK_REF_KEYS = Object.freeze(Object.keys(EVIDENCE_FIELD));
const CAP = { oppref: 200, obref: 200, gaCid: 60, ttclid: 500, ttp: 200, fbc: 500, fbp: 200, gclid: 200, rdtCid: 200, liFatId: 200 };

const FERNET_RE = /^gAAAA[A-Za-z0-9_-]+={0,2}$/;
const TS_MIN = 1577836800, TS_MAX = 4102444800;

export function isWholeFernet(tok) {
  const t = String(tok || '');
  if (!FERNET_RE.test(t) || t.length < 97 || t.length > 400) return false;
  let b;
  try { b = Buffer.from(t.replace(/=+$/, ''), 'base64url'); } catch { return false; }
  if (b.length < 73 || b[0] !== 0x80) return false;
  const ts = Number(b.readBigUInt64BE(1));
  return ts >= TS_MIN && ts < TS_MAX;
}

/** A stored landing URL is often length-capped. The shape test cannot see a truncation that lands on a valid length;
 *  what proves the token whole is what comes AFTER it: another parameter, a fragment, or a URL shorter than the cap. */
export const LANDING_CAP = 200;
export function opprefFromLanding(landing, { cap = LANDING_CAP } = {}) {
  const src = String(landing || '');
  const m = /[?&]oppref=([^&#\s]+)/.exec(src);
  if (!m) return '';
  const after = src.charAt(m.index + m[0].length);
  if (!(after === '&' || after === '#' || src.length < cap)) return '';
  let tok = m[1];
  try { tok = decodeURIComponent(tok); } catch {  }
  return isWholeFernet(tok) ? tok : '';
}
/** Which ChatGPT Ads click id a send should carry, and where it came from. The live one always wins. */
export function pickOppref({ live = '', landing = '' } = {}) {
  const l = String(live || '').trim();
  if (l) return { oppref: l, from: 'request' };
  const s = opprefFromLanding(landing);
  return s ? { oppref: s, from: 'stored' } : { oppref: '', from: 'none' };
}

/** The click references one request's cookies carry. Only non-empty keys are present: `{}` means nothing to remember. */
export function clickRefsFromCookies(cookieHeader = '') {
  const c = parseCookieHeader(cookieHeader);
  const refs = {};
  const set = (k, v) => { const s = String(v || '').trim().slice(0, CAP[k]); if (s) refs[k] = s; };
  set('oppref', dec(c.__oppref)); set('obref', dec(c.__obref));
  const ga = /^GA\d+\.\d+\.(.+)$/.exec(String(c._ga || ''));
  if (ga) set('gaCid', ga[1]);
  set('ttclid', c.ttclid); set('ttp', c._ttp);
  if (/^fb\.1\./.test(String(c._fbc || ''))) set('fbc', c._fbc);
  if (/^fb\.1\./.test(String(c._fbp || ''))) set('fbp', c._fbp);
  const gcl = /^GCL\.\d+\.(.+)$/.exec(dec(c._gcl_aw));
  if (gcl) set('gclid', gcl[1]);
  set('rdtCid', dec(c._rdt_cid)); set('liFatId', dec(c.li_fat_id));
  return refs;
}
/** The click ids a landing URL carries, under the hub's canonical keys (fbclid becomes fbc, fb.1.<clickMs>.<fbclid>). */
export function clickIdsFromUrl(url, { clickedAtMs = Date.now() } = {}) {
  const q = lowerKeys(urlParams(url));
  const out = {};
  for (const k of HUB_CLICK_ID_KEYS) if (q[k] != null && String(q[k]).trim()) out[k] = String(q[k]).trim();
  if (out.fbclid && !out.fbc) out.fbc = `fb.1.${Math.round(clickedAtMs)}.${out.fbclid}`;
  delete out.fbclid;
  return out;
}
/** Hub clickIds (from a URL or an event) → stored reference keys. */
export function refsFromClickIds(c = {}) {
  return cleanClickRefs({ oppref: c.oppref, fbc: c.fbc, fbp: c.fbp, ttclid: c.ttclid, ttp: c.ttp, gclid: c.gclid, rdtCid: c.rdt_cid, liFatId: c.li_fat_id,
    gaCid: c.ga ? String(c.ga).split('.').slice(-2).join('.') : undefined });
}
/** Stored reference keys → hub clickIds, so a stored first touch can ride on a server-side event. */
export function clickIdsFromRefs(r = {}) {
  const s = cleanClickRefs(r);
  return Object.fromEntries(Object.entries({ oppref: s.oppref, fbc: s.fbc, fbp: s.fbp, ttclid: s.ttclid, ttp: s.ttp, gclid: s.gclid, rdt_cid: s.rdtCid, li_fat_id: s.liFatId, ga: s.gaCid }).filter(([, v]) => v));
}

/** Keep only known keys with a non-empty string value, capped. Anything else is dropped rather than stored. */
export function cleanClickRefs(refs) {
  const out = {};
  if (!refs || typeof refs !== 'object') return out;
  for (const k of CLICK_REF_KEYS) {
    const v = refs[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, CAP[k]);
  }
  return out;
}

/** FIRST TOUCH, PER KEY: a stored value is never replaced; a key never carried is added. firstSeenAt is stamped once.
 *  `changed` is false when nothing was added, so a caller can skip the write. */
export function mergeFirstTouch(stored, fresh, nowIso = new Date().toISOString()) {
  const cur = stored && typeof stored === 'object' ? stored : {};
  const add = cleanClickRefs(fresh);
  const refs = { ...cur };
  let changed = false;
  for (const k of CLICK_REF_KEYS) {
    if (add[k] && !(typeof cur[k] === 'string' && cur[k])) { refs[k] = add[k]; changed = true; }
  }
  if (changed && !cur.firstSeenAt) refs.firstSeenAt = nowIso;
  return { refs, changed };
}

/** Stamp click references into checkout metadata (so the payment webhook can recover them). */
export function checkoutMetadataFromRefs(refs) {
  const s = cleanClickRefs(refs);
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [EVIDENCE_FIELD[k], v]));
}
/** Read them back from checkout metadata → stored reference keys. */
export function refsFromCheckoutMetadata(md = {}) {
  const m = md && typeof md === 'object' ? md : {};
  return cleanClickRefs(Object.fromEntries(CLICK_REF_KEYS.map((k) => [k, m[EVIDENCE_FIELD[k]]])));
}

/** Fill checkout evidence from stored refs, key by key, ONLY where the live request carried nothing. The ChatGPT
 *  click id has one more fallback: a whole token in the saved landing URL. */
export function withStoredRefs(evidence, stored, landing = '') {
  const ev = { ...(evidence || {}) };
  const s = cleanClickRefs(stored);
  const filled = [];
  for (const k of CLICK_REF_KEYS) {
    const f = EVIDENCE_FIELD[k];
    if (ev[f]) continue;
    if (s[k]) { ev[f] = s[k]; filled.push(k); }
  }
  if (!ev.purchase_oppref) {
    const tok = opprefFromLanding(landing);
    if (tok) { ev.purchase_oppref = tok; filled.push('oppref'); }
  }
  return { evidence: ev, filled };
}

const refKey = (visitorKey) => `conversions.clickrefs.${String(visitorKey)}`;
/**
 * Remember the click references a visitor (or account, or customer) carried, first touch per key.
 * `store` is any {get(key), set(key, value)} (sync or async). Returns {refs, changed}.
 */
export async function rememberClickRefs(store, visitorKey, fresh, { now = Date.now() } = {}) {
  if (!store || !visitorKey) return { refs: cleanClickRefs(fresh), changed: false };
  const cur = (await store.get(refKey(visitorKey))) || {};
  const m = mergeFirstTouch(cur, fresh, new Date(now).toISOString());
  if (m.changed) await store.set(refKey(visitorKey), m.refs);
  return m;
}
/** The stored first-touch references for a visitor, or {}. */
export async function recallClickRefs(store, visitorKey) {
  if (!store || !visitorKey) return {};
  return (await store.get(refKey(visitorKey))) || {};
}
