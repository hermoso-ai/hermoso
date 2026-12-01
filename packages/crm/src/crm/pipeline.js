import { str, refuse, audit } from './util.js';
import { memoryStore, assertStore, keyedUpdater } from './store.js';

export const DEALS_KEY = 'crm.deals.v1';
export const DEAL_LIMITS = Object.freeze({ deals: 20000, stages: 30, nameMax: 120, history: 50, notesMax: 4000, valueMax: 1e12 });
/** A pipeline any workspace starts with. Replace it with `setStages`. */
export const DEFAULT_STAGES = Object.freeze([
  { id: 'new', label: 'New', probability: 0.1 },
  { id: 'qualified', label: 'Qualified', probability: 0.25 },
  { id: 'proposal', label: 'Proposal', probability: 0.5 },
  { id: 'negotiation', label: 'Negotiation', probability: 0.75 },
  { id: 'won', label: 'Won', probability: 1, closed: 'won' },
  { id: 'lost', label: 'Lost', probability: 0, closed: 'lost' },
]);

const slug = (s) => str(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
const round2 = (n) => Math.round(n * 100) / 100;
export const newDealId = (rand) => `dl_${str(rand) || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8))}`;

/** Validate a stage list → { ok, stages } (ids slugged, probabilities 0..1, closed 'won'|'lost', at least one open stage). */
export function normStages(list) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return refuse('A pipeline needs at least one stage.');
  if (arr.length > DEAL_LIMITS.stages) return refuse(`A pipeline has at most ${DEAL_LIMITS.stages} stages.`);
  const out = [];
  for (const s0 of arr) {
    const s = typeof s0 === 'string' ? { label: s0 } : (s0 || {});
    const label = str(s.label || s.name || s.id).replace(/\s+/g, ' ').trim().slice(0, 60);
    const id = slug(s.id || label);
    if (!id) return refuse('Every stage needs a name.');
    if (out.some((x) => x.id === id)) return refuse(`Two stages are both "${id}". Stage ids are unique.`);
    const closed = s.closed == null || s.closed === false ? null : str(s.closed).toLowerCase();
    if (closed && !['won', 'lost'].includes(closed)) return refuse(`Stage "${label}": closed is "won", "lost" or absent.`);
    const p = s.probability == null ? (closed === 'won' ? 1 : closed === 'lost' ? 0 : null) : Number(s.probability);
    if (p == null) return refuse(`Stage "${label}" needs a probability from 0 to 1 (the share of its deals expected to close).`);
    if (!Number.isFinite(p) || p < 0 || p > 1) return refuse(`Stage "${label}": probability is a number from 0 to 1.`);
    out.push({ id, label: label || id, probability: p, ...(closed ? { closed } : {}) });
  }
  if (!out.some((s) => !s.closed)) return refuse('A pipeline needs at least one open stage (one that is not won or lost).');
  return { ok: true, stages: out };
}

export const pipelineShape = (v) => ({ stages: Array.isArray(v?.stages) && v.stages.length ? v.stages : DEFAULT_STAGES.map((s) => ({ ...s })), deals: v?.deals && typeof v.deals === 'object' && !Array.isArray(v.deals) ? v.deals : {} });
const stageOf = (state, id) => state.stages.find((s) => s.id === slug(id)) || null;

function normValue(input, prev = {}) {
  const out = {};
  if (input.value !== undefined) {
    if (input.value === null || input.value === '') { out.value = null; out.currency = null; return { ok: true, out }; }
    const v = Number(input.value);
    if (!Number.isFinite(v) || v < 0 || v > DEAL_LIMITS.valueMax) return refuse('value is a number, 0 or more.');
    const cur = str(input.currency ?? prev.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return refuse('A value needs its currency: a 3-letter code such as USD or EUR.');
    out.value = round2(v); out.currency = cur;
  } else if (input.currency != null) {
    const cur = str(input.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return refuse('currency is a 3-letter code such as USD or EUR.');
    out.currency = cur;
  }
  return { ok: true, out };
}
const normDate = (v) => { const s = str(v).trim(); if (!s) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(`${s}T00:00:00Z`))) return undefined; return s; };

/** Create a deal. input: { name, stage?, value?, currency?, contactIds?, ownerId?, closeDate?, notes?, source? } */
export function createDeal(state0, input = {}, { now = Date.now(), rand = null } = {}) {
  const state = pipelineShape(state0);
  const name = str(input.name).replace(/\s+/g, ' ').trim();
  if (!name) return refuse('A deal needs a name.');
  if (name.length > DEAL_LIMITS.nameMax) return refuse(`A deal name is at most ${DEAL_LIMITS.nameMax} characters.`);
  if (Object.keys(state.deals).length >= DEAL_LIMITS.deals) return refuse(`A workspace holds at most ${DEAL_LIMITS.deals} deals.`);
  const stage = input.stage != null ? stageOf(state, input.stage) : state.stages.find((s) => !s.closed);
  if (!stage) return refuse(`"${str(input.stage).slice(0, 40)}" is not a stage. The stages are: ${state.stages.map((s) => s.id).join(', ')}.`);
  const v = normValue(input); if (!v.ok) return v;
  const closeDate = normDate(input.closeDate); if (closeDate === undefined) return refuse('closeDate is a date like 2026-12-31.');
  const id = newDealId(typeof rand === 'function' ? rand() : rand);
  const deal = {
    id, name, stage: stage.id, value: v.out.value ?? null, currency: v.out.currency ?? null,
    contactIds: [...new Set((Array.isArray(input.contactIds) ? input.contactIds : input.contactId ? [input.contactId] : []).map(str).filter(Boolean))].slice(0, 50),
    ownerId: str(input.ownerId).slice(0, 80) || null, closeDate, notes: str(input.notes).slice(0, DEAL_LIMITS.notesMax), source: str(input.source).slice(0, 60) || null,
    history: [{ stage: stage.id, at: now }], createdAt: now, updatedAt: now, ...(stage.closed ? { closedAt: now } : {}),
  };
  return { ok: true, deal, state: { ...state, deals: { ...state.deals, [id]: deal } } };
}

/** Move a deal to another stage (optionally setting its value at the same time). Records the history; a no-op move is refused. */
export function moveDeal(state0, dealId, toStage, { now = Date.now(), value, currency, reason = '' } = {}) {
  const state = pipelineShape(state0);
  const d = state.deals[str(dealId)]; if (!d) return refuse(`No deal "${str(dealId).slice(0, 60)}".`, { status: 404 });
  const stage = stageOf(state, toStage); if (!stage) return refuse(`"${str(toStage).slice(0, 40)}" is not a stage. The stages are: ${state.stages.map((s) => s.id).join(', ')}.`);
  if (stage.id === d.stage) return refuse(`The deal is already in ${stage.label}.`);
  const v = normValue({ value, currency }, d); if (!v.ok) return v;
  const history = [...(d.history || []), { stage: stage.id, from: d.stage, at: now, ...(reason ? { reason: str(reason).slice(0, 200) } : {}) }].slice(-DEAL_LIMITS.history);
  const next = { ...d, ...v.out, stage: stage.id, history, updatedAt: now };
  if (stage.closed) next.closedAt = now; else delete next.closedAt;
  return { ok: true, deal: next, from: d.stage, state: { ...state, deals: { ...state.deals, [d.id]: next } } };
}

/** Change a deal's other fields (name, value, currency, contactIds, ownerId, closeDate, notes). The stage moves only through moveDeal. */
export function updateDeal(state0, dealId, input = {}, { now = Date.now() } = {}) {
  const state = pipelineShape(state0);
  const d = state.deals[str(dealId)]; if (!d) return refuse(`No deal "${str(dealId).slice(0, 60)}".`, { status: 404 });
  if (input.stage != null) return refuse('Move a deal between stages with moveDeal, so its history is kept.');
  const next = { ...d };
  if (input.name != null) { const n = str(input.name).replace(/\s+/g, ' ').trim(); if (!n || n.length > DEAL_LIMITS.nameMax) return refuse(`name is 1 to ${DEAL_LIMITS.nameMax} characters.`); next.name = n; }
  const v = normValue(input, d); if (!v.ok) return v; Object.assign(next, v.out);
  if (input.contactIds !== undefined) next.contactIds = [...new Set((Array.isArray(input.contactIds) ? input.contactIds : []).map(str).filter(Boolean))].slice(0, 50);
  if (input.ownerId !== undefined) next.ownerId = str(input.ownerId).slice(0, 80) || null;
  if (input.closeDate !== undefined) { const cd = normDate(input.closeDate); if (cd === undefined) return refuse('closeDate is a date like 2026-12-31.'); next.closeDate = cd; }
  if (input.notes !== undefined) next.notes = str(input.notes).slice(0, DEAL_LIMITS.notesMax);
  next.updatedAt = now;
  return { ok: true, deal: next, state: { ...state, deals: { ...state.deals, [d.id]: next } } };
}

export function removeDeal(state0, dealId) {
  const state = pipelineShape(state0);
  const d = state.deals[str(dealId)]; if (!d) return refuse(`No deal "${str(dealId).slice(0, 60)}".`, { status: 404 });
  const deals = { ...state.deals }; delete deals[d.id];
  return { ok: true, deal: d, state: { ...state, deals } };
}

/**
 * Replace the stages. A stage that still holds deals cannot be dropped unless `moveTo` names where they go.
 * → { ok, state, moved }
 */
export function setStages(state0, list, { moveTo = '', now = Date.now() } = {}) {
  const state = pipelineShape(state0);
  const n = normStages(list); if (!n.ok) return n;
  const keep = new Set(n.stages.map((s) => s.id));
  const orphans = Object.values(state.deals).filter((d) => !keep.has(d.stage));
  let deals = state.deals, moved = 0;
  if (orphans.length) {
    const target = n.stages.find((s) => s.id === slug(moveTo));
    if (!target) return refuse(`${orphans.length} deal(s) sit in stages this list drops (${[...new Set(orphans.map((d) => d.stage))].join(', ')}). Pass moveTo: the stage they move to.`, { status: 409 });
    deals = { ...deals };
    for (const d of orphans) { deals[d.id] = { ...d, stage: target.id, history: [...(d.history || []), { stage: target.id, from: d.stage, at: now, reason: 'stage removed' }].slice(-DEAL_LIMITS.history), updatedAt: now }; moved++; }
  }
  return { ok: true, moved, state: { ...state, stages: n.stages, deals } };
}

/** Deals filtered: { stage, contactId, ownerId, open (true = not closed), search }. Newest change first. */
export function listDeals(state0, { stage = '', contactId = '', ownerId = '', open = null, search = '' } = {}) {
  const state = pipelineShape(state0);
  const closedIds = new Set(state.stages.filter((s) => s.closed).map((s) => s.id));
  const q = str(search).trim().toLowerCase();
  return Object.values(state.deals).filter((d) => (!stage || d.stage === slug(stage)) && (!contactId || (d.contactIds || []).includes(str(contactId))) && (!ownerId || d.ownerId === str(ownerId))
    && (open == null || (open ? !closedIds.has(d.stage) : closedIds.has(d.stage))) && (!q || d.name.toLowerCase().includes(q))).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/**
 * The pipeline at a glance: per stage (in stage order) the count, the value per currency and the weighted value per
 * currency (value × the stage's probability); then the totals, open vs won vs lost, and the win rate of closed deals.
 */
export function pipelineTotals(state0) {
  const state = pipelineShape(state0);
  const add = (m, cur, v) => { if (cur && v != null) m[cur] = round2((m[cur] || 0) + v); };
  const byStage = state.stages.map((s) => ({ stage: s.id, label: s.label, probability: s.probability, ...(s.closed ? { closed: s.closed } : {}), count: 0, value: {}, weighted: {} }));
  const idx = new Map(byStage.map((r, i) => [r.stage, i]));
  const totals = { deals: 0, open: { count: 0, value: {}, weighted: {} }, won: { count: 0, value: {} }, lost: { count: 0, value: {} }, unstaged: 0 };
  for (const d of Object.values(state.deals)) {
    totals.deals++;
    const i = idx.get(d.stage); if (i == null) { totals.unstaged++; continue; }
    const row = byStage[i], st = state.stages[i];
    row.count++; add(row.value, d.currency, d.value); add(row.weighted, d.currency, d.value == null ? null : d.value * st.probability);
    const bucket = st.closed === 'won' ? totals.won : st.closed === 'lost' ? totals.lost : totals.open;
    bucket.count++; add(bucket.value, d.currency, d.value);
    if (!st.closed) add(totals.open.weighted, d.currency, d.value == null ? null : d.value * st.probability);
  }
  const closed = totals.won.count + totals.lost.count;
  return { byStage, totals, winRate: closed ? round2(totals.won.count / closed) : null };
}

/**
 * createDealBoard({ store?, workspace?, now?, rand? }) — one workspace's pipeline. Every write is audited (`crm.deals.*`).
 */
export function createDealBoard({ store = memoryStore(), workspace = 'default', now = () => Date.now(), rand = null } = {}) {
  assertStore(store);
  const update = keyedUpdater(store);
  const key = `${DEALS_KEY}:${workspace}`;
  const need = (r) => { if (!r.ok) throw Object.assign(new Error(r.error), { status: r.status || 400, userInput: true }); return r; };
  const write = async (type, fn, detail) => {
    const r = need(await update(key, (cur) => { const x = fn(cur); return { value: x.ok ? x.state : undefined, result: x }; }));
    await audit({ type, workspace, ...detail(r) });
    const { state, ...rest } = r; return rest;
  };
  return {
    workspace,
    async stages() { return pipelineShape(await store.get(key)).stages; },
    setStages: (list, opts = {}) => write('crm.deals.stages', (cur) => setStages(cur, list, { ...opts, now: now() }), (r) => ({ stages: r.state.stages.length, moved: r.moved })),
    create: (input) => write('crm.deals.create', (cur) => createDeal(cur, input, { now: now(), rand }), (r) => ({ dealId: r.deal.id, stage: r.deal.stage })),
    move: (id, stage, opts = {}) => write('crm.deals.move', (cur) => moveDeal(cur, id, stage, { ...opts, now: now() }), (r) => ({ dealId: r.deal.id, from: r.from, to: r.deal.stage })),
    update: (id, input) => write('crm.deals.update', (cur) => updateDeal(cur, id, input, { now: now() }), (r) => ({ dealId: r.deal.id })),
    remove: (id) => write('crm.deals.remove', (cur) => removeDeal(cur, id), (r) => ({ dealId: r.deal.id })),
    async get(id) { return pipelineShape(await store.get(key)).deals[str(id)] || null; },
    async list(filter = {}) { return listDeals(await store.get(key), filter); },
    async totals() { return pipelineTotals(await store.get(key)); },
  };
}
