
export const SALE_METHODS = Object.freeze(['code', 'link', 'ref', 'manual']);
const DAY = 86400_000;
const str = (v) => (v == null ? '' : String(v));
const lc = (v) => str(v).trim().toLowerCase();

/** A creator code: letters, digits, - and _, 3 to 32, compared without case. */
export const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/;
export function normalizeCode(raw) {
  const v = str(raw).trim();
  if (!v) return { ok: true, code: '' };
  if (!CODE_RE.test(v)) return { ok: false, error: 'A code is 3 to 32 letters, digits, - or _ (what a buyer types at checkout), e.g. MAYA10.' };
  return { ok: true, code: v.toUpperCase() };
}
/** A code suggested from the creator's name: MAYA10, then MAYA10-2 … when taken. */
export function suggestCode(name, taken = new Set(), suffix = '10') {
  const base = (str(name).normalize('NFKD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 12) || 'CREATOR') + suffix;
  let c = base; for (let i = 2; taken.has(c.toLowerCase()); i++) c = `${base}-${i}`;
  return c;
}

/** The brand's creator index: lowercase code → owner, tracking id → owner. Two creators can never share a code. */
export function creatorIndex(participants = []) {
  const codes = new Map(), contents = new Map();
  for (const p of participants) {
    const r = p?.referral; if (!r) continue;
    const who = { campaignId: p.campaignId, participantId: p.id };
    if (r.code) codes.set(lc(r.code), who);
    if (r.content) contents.set(lc(r.content), who);
  }
  return { codes, contents };
}

const at = (v) => { const t = typeof v === 'number' ? v : Date.parse(str(v)); return Number.isFinite(t) ? t : null; };
/** One payment → { campaignId, participantId, method, why } or null. */
export function attributePayment(p, index, { windowDaysOf = () => 30 } = {}) {
  if (!p) return null;
  for (const c of p.codes || []) { const who = index.codes.get(lc(c)); if (who) return { ...who, method: 'code', code: str(c).toUpperCase(), why: `the order used the creator's code ${str(c).toUpperCase()}` }; }
  for (const [i, v] of (p.visits || []).entries()) {
    const content = lc(v?.utm?.content); const who = content ? index.contents.get(content) : null;
    if (!who) continue;
    const win = Number(windowDaysOf(who.campaignId)) || 30;
    const vt = at(v.at), pt = at(p.at);
    if (vt != null && pt != null && pt - vt > win * DAY) continue;
    return { ...who, method: 'link', why: `the creator's link was on the ${i === 0 ? 'last' : 'first'} visit before the order` };
  }
  for (const ref of [p.reference, p.metadata?.utm_content]) {
    const who = ref ? index.contents.get(lc(ref)) : null;
    if (who) return { ...who, method: 'ref', why: 'the checkout was opened from the creator\'s link' };
  }
  return null;
}

/** The commission base of a payment, in cents: the subtotal after returns when the store gives it. */
export const baseCentsOf = (p) => Math.max(0, Math.round((Number(p?.base ?? p?.amount) || 0) * 100));

/** Whether an attributed payment counts for this campaign and creator: { ok:true } or { ok:false, status, why }. */
export function saleCounts(p, { campaign, participant, testMoneyCounts = false }) {
  const cur = lc(campaign?.currency || 'usd');
  if (lc(p.currency) !== cur) return { ok: false, status: 'currency', why: `paid in ${str(p.currency).toUpperCase() || 'another currency'}; this campaign pays in ${cur.toUpperCase()}, so it is listed, not counted` };
  if (p.test && !testMoneyCounts) return { ok: false, status: 'test', why: 'a test payment' };
  const t = at(p.at);
  const joined = participant?.joinedAt || participant?.createdAt || 0;
  if (t != null && joined && t < joined) return { ok: false, status: 'before_join', why: 'paid before the creator joined the campaign' };
  const end = Math.min(campaign?.closedAt || Infinity, campaign?.endsAt || Infinity);
  if (t != null && t > end) return { ok: false, status: 'after_end', why: 'paid after the campaign ended' };
  return { ok: true };
}

/** Commission on one sale under { bps, flatCents }: never negative, rounded down. */
export function commissionCents(terms, baseCents) {
  if (!terms || !(baseCents > 0)) return 0;
  return Math.floor((baseCents * (terms.bps || 0)) / 10000) + (terms.flatCents || 0);
}

/**
 * Merge one read of payments into the brand's sale rows. A sale seen again keeps its first credit (one creator per
 * order, decided once) and takes the NEW amount (a refund lowers it, and the commission follows). A sale not in this
 * read is left exactly as it was: a read that did not return an order says nothing about the order.
 */
export function mergeSales(prev = [], payments = [], { index, campaigns = [], participants = [], now = Date.now(), testMoneyCounts = false } = {}) {
  const byKey = new Map(prev.map((x) => [x.key, { ...x }]));
  const camp = new Map(campaigns.map((c) => [c.id, c])); const part = new Map(participants.map((p) => [p.id, p]));
  let added = 0, changed = 0;
  for (const p of payments) {
    if (!p?.source || !p?.id) continue;
    const key = `${p.source}:${p.id}`;
    const cur = byKey.get(key);
    const baseCents = baseCentsOf(p);
    if (cur) {
      if (cur.baseCents !== baseCents) { cur.baseCents = baseCents; cur.changedAt = now; if (baseCents < (cur.origBaseCents || 0)) cur.refundedCents = (cur.origBaseCents || 0) - baseCents; changed++; }
      cur.readAt = now; byKey.set(key, cur); continue;
    }
    const m = attributePayment(p, index, { windowDaysOf: (cid) => camp.get(cid)?.economics?.commission?.windowDays || 30 });
    if (!m) continue;
    const c = camp.get(m.campaignId), pp = part.get(m.participantId);
    if (!c || !pp) continue;
    const v = saleCounts(p, { campaign: c, participant: pp, testMoneyCounts });
    byKey.set(key, { key, campaignId: m.campaignId, participantId: m.participantId, source: p.source, ref: str(p.ref || p.id).slice(0, 60), at: at(p.at) || now, method: m.method, why: m.why, currency: lc(p.currency), baseCents, origBaseCents: baseCents, refundedCents: 0, status: v.ok ? 'counted' : v.status, ...(v.ok ? {} : { notCounted: v.why }), ...(p.test ? { test: true } : {}), readAt: now, createdAt: now });
    added++;
  }
  return { sales: [...byKey.values()].sort((a, b) => (a.at || 0) - (b.at || 0)), added, changed };
}

/**
 * The creator's tracking link: the landing page with utm_source=creator, utm_medium=creator, utm_campaign=<slug> and
 * their id in utm_content. A landing URL that already carries utm_ tags keeps them and gets only the id. Pass
 * `refParam` (e.g. 'client_reference_id') for checkout hosts in `refHosts` that read a client reference.
 */
export function creatorLink(landingUrl, { content, campaignSlug, refParam = '', refHosts = [] } = {}) {
  let u; try { u = new URL(str(landingUrl)); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const has = [...u.searchParams.keys()].some((k) => /^utm_/i.test(k));
  if (!has) { u.searchParams.set('utm_source', 'creator'); u.searchParams.set('utm_medium', 'creator'); u.searchParams.set('utm_campaign', str(campaignSlug).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'creator-campaign'); }
  u.searchParams.set('utm_content', content);
  if (refParam && refHosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) u.searchParams.set(refParam, content);
  return u.toString();
}
