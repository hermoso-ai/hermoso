import { hooks } from '@hermoso/core';
import { rid, CreatorsError } from '../util.js';
import { money } from './economics.js';
import { payableRows } from './earnings.js';

export const PAYOUT_STATUSES = Object.freeze(['paid', 'processing', 'manual', 'failed']);

/** The default adapter: records "pay this creator yourself" and moves nothing. */
export const manualPayouts = Object.freeze({
  name: 'manual',
  async pay({ participant, cents, currency }) {
    return { status: 'manual', instructions: `Pay ${participant.displayName} ${money(cents, currency)} yourself, then record it with markPaid so their page shows it as paid. Nothing was charged or sent.` };
  },
});

/** Throws unless `p` looks like a payouts adapter. */
export function assertPayouts(p) {
  if (!p || typeof p.pay !== 'function') throw new CreatorsError('A payouts adapter with a pay() method is required (manualPayouts is the default).', { code: 'no_payouts', status: 500 });
  return p;
}

/**
 * Request a payout of everything payable to one creator in one campaign. Mutates `st` (the brand's campaign state):
 * the rows are claimed by a payout record; on 'paid' they are marked paid; on 'failed' or 'manual' they are released
 * back to payable (a manual payout is recorded so the brand has the instruction, but the money is still owed).
 * @returns {Promise<{ payout: object, rows: object[] }>}
 */
export async function requestPayout(st, c, p, { payouts = manualPayouts, now = Date.now() } = {}) {
  assertPayouts(payouts);
  const rows = payableRows(st, c.id, { participantId: p.id, now });
  const cents = rows.reduce((t, a) => t + a.cents, 0);
  if (!(cents > 0)) throw new CreatorsError(`${p.displayName} has nothing payable in "${c.name}" right now.`, { code: 'nothing_payable', status: 409 });
  const payoutId = rid('po');
  for (const a of rows) a.payoutId = payoutId;
  const record = { id: payoutId, campaignId: c.id, participantId: p.id, cents, currency: c.currency || 'usd', rowIds: rows.map((a) => a.id), adapter: payouts.name || 'custom', createdAt: now, status: 'requested' };
  (st.payouts ||= []).push(record);
  let r;
  try { r = await payouts.pay({ campaign: c, participant: p, rows: rows.map((a) => ({ ...a })), cents, currency: record.currency, payoutId }); }
  catch (e) { r = { status: 'failed', error: String(e?.message || 'the payouts adapter failed') }; }
  const status = PAYOUT_STATUSES.includes(r?.status) ? r.status : 'failed';
  record.status = status;
  if (r?.reference) record.reference = String(r.reference).slice(0, 200);
  if (r?.instructions) record.instructions = String(r.instructions).slice(0, 1000);
  if (r?.error) record.error = String(r.error).slice(0, 500);
  if (status === 'paid') { for (const a of rows) a.paidAt = now; record.paidAt = now; }
  if (status === 'failed' || status === 'manual') for (const a of rows) delete a.payoutId;
  await hooks.audit.record({ type: `creators.campaign.payout_${status}`, campaignId: c.id, participantId: p.id, payoutId, cents });
  return { payout: record, rows };
}

/**
 * Record a payment made outside the adapter (the manual default), or settle a 'processing' payout. Marks the named
 * payout's rows, or every payable row for the creator, as paid.
 */
export async function markPaid(st, c, p, { payoutId = null, reference = '', now = Date.now() } = {}) {
  let rows;
  if (payoutId) {
    const rec = (st.payouts || []).find((x) => x.id === payoutId && x.participantId === p.id);
    if (!rec) throw new CreatorsError('No such payout for this creator.', { code: 'not_found', status: 404 });
    rows = (st.accruals || []).filter((a) => rec.rowIds.includes(a.id) && !a.cancelledAt && !a.paidAt);
    rec.status = 'paid'; rec.paidAt = now; if (reference) rec.reference = String(reference).slice(0, 200);
  } else {
    rows = payableRows(st, c.id, { participantId: p.id, now });
    if (!rows.length) throw new CreatorsError(`${p.displayName} has nothing payable to mark paid.`, { code: 'nothing_payable', status: 409 });
    const cents = rows.reduce((t, a) => t + a.cents, 0);
    (st.payouts ||= []).push({ id: rid('po'), campaignId: c.id, participantId: p.id, cents, currency: c.currency || 'usd', rowIds: rows.map((a) => a.id), adapter: 'recorded', createdAt: now, paidAt: now, status: 'paid', ...(reference ? { reference: String(reference).slice(0, 200) } : {}) });
  }
  for (const a of rows) { a.paidAt = now; a.payoutId = a.payoutId || payoutId || 'recorded'; }
  await hooks.audit.record({ type: 'creators.campaign.payout_recorded', campaignId: c.id, participantId: p.id, cents: rows.reduce((t, a) => t + a.cents, 0) });
  return { paidCents: rows.reduce((t, a) => t + a.cents, 0), rows: rows.length };
}

/** A 'processing' payout that the host reports failed: its rows go back to payable. */
export async function markFailed(st, payoutId, { error = '' } = {}) {
  const rec = (st.payouts || []).find((x) => x.id === payoutId);
  if (!rec) throw new CreatorsError('No such payout.', { code: 'not_found', status: 404 });
  if (rec.status === 'paid') throw new CreatorsError('That payout is already paid.', { code: 'already_paid', status: 409 });
  rec.status = 'failed'; if (error) rec.error = String(error).slice(0, 500);
  for (const a of st.accruals || []) if (a.payoutId === payoutId && !a.paidAt) delete a.payoutId;
  await hooks.audit.record({ type: 'creators.campaign.payout_failed', campaignId: rec.campaignId, participantId: rec.participantId, payoutId });
  return rec;
}
