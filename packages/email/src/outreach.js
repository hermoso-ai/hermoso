import { hooks } from '@hermoso/core';
import { str, DAY_MS } from './util.js';
import { createMemoryStore, assertStore } from './store.js';
import { renderBody } from './body.js';
import { replySubject } from './mime.js';
import { footerHtml } from './html.js';
import { complianceFooter, withFooter, identityComplete, IDENTITY_NEEDED, listUnsubscribeHeaders, unsubToken, unsubUrl, LIST_CONFIRM_TEXT, normIdentity } from './compliance.js';
import { addLeads as addLeadRows, findLead, leadIdFor, LEAD_BLOCKED, normLead } from './leads.js';
import * as SQ from './sequences.js';
import { mailboxDayCap, pickMailbox, mailboxKey } from './mailbox.js';
import { healthVerdict } from './brake.js';
import { sendOnce, createClaimStore } from './send-once.js';
import { emailThreadHeaders } from './thread.js';
import { ruleLabel, lastContactedMap, LABEL_EFFECT } from './replies.js';
import { SOFT_RETRY_MS } from './bounce.js';
import { EMAIL_LIMITS } from './limits.js';

export const LIST_CONFIRM_NEEDED = `Confirm the list first: bought or rented lists are not allowed. Pass listConfirmed: true to state that ${LIST_CONFIRM_TEXT.charAt(0).toLowerCase()}${LIST_CONFIRM_TEXT.slice(1)} Nothing was added.`;
const HEALTH_KEEP_MS = 30 * DAY_MS;

/**
 * createOutreach({ store, namespace, mailboxes, suppression, brake, claims, identity, unsubscribe, account, channelSender, now })
 *   mailboxes: { [`${provider}:${account}`]: { provider (an adapter from providers/), address, name?, settings?: { dailyCap, capSet, ramp, firstSeenAt } } }
 *   channelSender(step, lead) → { id } — sends a non-email step (sms, whatsapp…) from the user's own account (optional)
 */
export function createOutreach({ store = createMemoryStore(), namespace = 'outreach', mailboxes = {}, suppression = null, brake = null, claims = createClaimStore({ store }), identity = null, unsubscribe = null, account = null, channelSender = null, now: clock = () => Date.now() } = {}) {
  assertStore(store, 'Outreach');
  const K = { leads: `${namespace}:leads`, seqs: `${namespace}:sequences`, replies: `${namespace}:replies`, health: `${namespace}:health`, mbx: `${namespace}:mailboxes`, identity: `${namespace}:identity` };
  const leadsOf = async () => (await store.get(K.leads)) || {};
  const seqsOf = async () => (await store.get(K.seqs)) || {};
  const seqApply = (id, fn) => store.update(K.seqs, (all) => { const s = all?.[id]; if (!s) return null; const n = fn(s); return n ? { ...all, [id]: n } : null; });
  const leadSet = (id, patch) => store.update(K.leads, (all) => (all?.[id] ? { ...all, [id]: { ...all[id], ...patch, updatedAt: clock() } } : null));
  const healthAdd = (keys, kind, at = clock()) => store.update(K.health, (h) => { const out = { ...(h || {}) }; for (const k of keys.filter(Boolean)) { const r = { ...(out[k] || {}) }; r[kind] = [...(r[kind] || []).filter((t) => t > at - HEALTH_KEEP_MS), at]; out[k] = r; } return out; });
  const mbState = async () => (await store.get(K.mbx)) || {};
  const identityOf = async () => identity || (await store.get(K.identity)) || null;
  const audit = (type, data) => hooks.audit.record({ type, account, ...data });

  async function stopEverywhere(leadId, status, why) {
    await store.update(K.seqs, (all) => { const out = { ...(all || {}) }; let ch = false; for (const [id, s] of Object.entries(out)) { const r = SQ.stopEnrollment(s, leadId, status, clock(), { stopWhy: why }); if (r.changed) { out[id] = r.sequence; ch = true; } } return ch ? out : null; });
  }
  async function markLead(email, status, why, source) {
    const id = leadIdFor(email); if (!id) return;
    await store.update(K.leads, (all) => { const l = all?.[id]; if (l) return LEAD_BLOCKED.has(l.status) ? null : { ...all, [id]: { ...l, status, updatedAt: clock() } }; const n = normLead({ email, status, note: why }, clock()); return n.ok ? { ...(all || {}), [id]: n.lead } : null; });
    await stopEverywhere(id, status, why);
    if (suppression && source) await suppression.add([email], { source, reason: why });
    await audit('email.lead.blocked', { email, status, why });
  }
  async function judgeMailbox(key, what) {
    const h = ((await store.get(K.health)) || {})[key]; if (!h) return null;
    const v = healthVerdict(h, clock(), { what });
    if (v.pause) { await store.update(K.mbx, (st) => ({ ...(st || {}), [key]: { ...((st || {})[key] || {}), paused: { kind: v.kind, why: v.why, at: clock() } } })); await audit('email.mailbox.paused', { mailbox: key, kind: v.kind, why: v.why }); }
    return v;
  }

  function buildMessage(seq, enr, lead, act, mb, ident) {
    const firstEmail = (enr.sent || []).find((x) => !SQ.MSG_CHANNELS.includes(x.channel) && x.subject);
    const subject = act.threaded ? replySubject(firstEmail?.subject || seq.steps.find((s) => s.subject)?.subject || '') : act.subject;
    let link = '';
    const headers = {};
    if (unsubscribe?.baseUrl && unsubscribe?.secret) { link = unsubUrl(unsubscribe.baseUrl, unsubToken({ account: account || '', list: seq.id, email: lead.email }, unsubscribe.secret)); Object.assign(headers, listUnsubscribeHeaders(link, { mailto: unsubscribe.mailto || '' })); }
    const ids = (enr.sent || []).map((x) => x.messageId).filter(Boolean);
    if (act.threaded && ids.length) Object.assign(headers, emailThreadHeaders({ inReplyTo: ids[ids.length - 1], references: ids }).headers || {});
    const { text, html } = renderBody(act.body, act.format);
    const foot = complianceFooter(ident, link);
    return { from: { email: mb.address, name: mb.name || ident?.senderName || '' }, to: [{ email: lead.email, name: [lead.firstName, lead.lastName].filter(Boolean).join(' ') || lead.name || '' }], subject, text: withFooter(text, foot), html: `${html}${footerHtml(ident, link)}`, headers, tags: { campaign: seq.id, step: String(act.step) } };
  }

  async function sendEmailStep(seq, enr, lead, act, ctx) {
    const pinned = enr.mailbox || ((enr.sent || []).length || enr.claim ? seq.mailbox : null);
    const pool = (pinned ? [pinned] : (seq.mailboxes?.length ? seq.mailboxes : [seq.mailbox])).filter(Boolean);
    const st = await mbState();
    const cands = [];
    for (const m of pool) {
      const key = mailboxKey(m.provider, m.account), live = mailboxes[key];
      if (!live || st[key]?.paused || ctx.paused.has(key)) continue;
      const cap = mailboxDayCap({ ...(live.settings || {}), ...(st[key]?.settings || {}) }, clock(), { capDefault: live.ceiling || 200 }).cap;
      const used = brake ? (await brake.usage({ mailbox: key })).day : 0;
      cands.push({ key, live, cap, remaining: cap - used, sentThisRun: ctx.sentRun.get(key) || 0 });
    }
    const pick = pickMailbox(cands);
    if (!pick) {
      const why = cands.length ? 'Every mailbox of this sequence has reached its daily ceiling; this one goes when it frees up.' : 'No connected, unpaused mailbox of this sequence can send this step. Connect or resume one and it goes.';
      await seqApply(seq.id, (x) => (x.enrollments?.[enr.leadId]?.status === 'active' && !x.enrollments[enr.leadId].claim ? SQ.recordStepFailed(x, enr.leadId, why, clock(), { retryAt: clock() + 3600_000 }) : null));
      return { waited: why };
    }
    const c = cands.find((x) => x.key === pick), mb = c.live;
    if (suppression) { const hit = await suppression.check(lead.email); if (hit) { await seqApply(seq.id, (x) => SQ.stopEnrollment(x, enr.leadId, hit.source === 'bounce' ? 'bounced' : 'unsubscribed', clock(), { stopWhy: 'on the suppression list' }).sequence); return { stopped: 'suppressed' }; } }
    let slot = null;
    if (brake) {
      const r = await brake.reserve({ mailbox: pick, to: [lead.email], cap: c.cap });
      if (!r.ok) { await seqApply(seq.id, (x) => (x.enrollments?.[enr.leadId]?.status === 'active' && !x.enrollments[enr.leadId].claim ? SQ.recordStepFailed(x, enr.leadId, `Sending limit reached (${r.why.replace(/_/g, ' ')}${r.domain ? ` for ${r.domain}` : ''}); this one goes when it frees up.`, clock(), { retryAt: r.freeAt }) : null)); return { waited: r.why }; }
      slot = r.slot;
    }
    const verdict = await hooks.abuse.check({ event: 'email.outreach.send', account, ip: null, meta: { sequence: seq.id, mailbox: pick, provider: mb.provider?.name } });
    if (verdict && verdict.allow === false) { if (slot) await brake.release(slot); await seqApply(seq.id, (x) => SQ.recordStepFailed(x, enr.leadId, verdict.message || verdict.reason || 'Sending is not allowed right now.')); return { held: verdict.reason || 'abuse' }; }
    const msg = buildMessage(seq, enr, lead, act, mb, ctx.identity);
    const key = SQ.stepKey(seq.id, enr.leadId, act.step);
    await seqApply(seq.id, (x) => SQ.claimStep(x, enr.leadId, clock(), { mailbox: pick }));
    try {
      const res = await sendOnce({ key, claim: (k) => claims.claim(k), release: (k) => claims.release(k), deliver: () => mb.provider.send(msg, { idempotencyKey: key, onDraft: (draftId) => seqApply(seq.id, (x) => (x.enrollments?.[enr.leadId]?.claim ? { ...x, enrollments: { ...x.enrollments, [enr.leadId]: { ...x.enrollments[enr.leadId], claim: { ...x.enrollments[enr.leadId].claim, draftId } } } } : null)) }) });
      if (res?.skipped) { await seqApply(seq.id, (x) => SQ.recordStepUnknown(x, enr.leadId, clock())); if (slot) await brake.release(slot); return { unknown: true }; }
      const ids = { id: res.id || '', messageId: res.messageId || '', subject: msg.subject, mailbox: { provider: pick.split(':')[0], account: pick.split(':').slice(1).join(':'), address: mb.address }, variant: act.variant || 0, ...(res.conversationId ? { conversationId: res.conversationId } : {}) };
      await seqApply(seq.id, (x) => SQ.recordStepSent(x, enr.leadId, ids, clock()));
      await healthAdd([pick, `seq:${seq.id}`], 'sends');
      ctx.sentRun.set(pick, (ctx.sentRun.get(pick) || 0) + 1);
      await audit('email.outreach.sent', { sequence: seq.id, lead: enr.leadId, step: act.step, mailbox: pick, id: ids.id, messageId: ids.messageId });
      return { sent: true, ids };
    } catch (e) {
      if (e?.unknownOutcome) { await audit('email.outreach.unknown', { sequence: seq.id, lead: enr.leadId, step: act.step }); return { unknown: true, error: e }; }
      if (slot && e?.notSent) await brake.release(slot);
      const kind = e?.kind || 'other', why = str(e?.message).slice(0, 300);
      const full = kind === 'mailbox_full' || (e.recipients || []).some((r) => r.kind === 'mailbox_full');
      if (full) {
        await seqApply(seq.id, (x) => SQ.recordStepFailed(x, enr.leadId, `${lead.email}'s mailbox is full; this step is tried again later.`, clock(), { retryAt: clock() + SOFT_RETRY_MS.mailbox_full }));
        if (suppression) await suppression.applyEvent({ kind: 'soft_bounce', to: [lead.email], at: clock(), reason: 'mailbox full' });
        return { softBounced: true };
      }
      if (kind === 'recipient') { await seqApply(seq.id, (x) => SQ.releaseClaim(x, enr.leadId)); await markLead(lead.email, 'bounced', `the mail server refused the address: ${why}`, 'bounce'); await healthAdd([pick, `seq:${seq.id}`], 'bounces'); await judgeMailbox(pick, `The mailbox ${mb.address}`); return { bounced: true }; }
      if (kind === 'auth' || kind === 'blocked') { await seqApply(seq.id, (x) => SQ.recordStepFailed(x, enr.leadId, why, clock(), { retryAt: clock() + 3600_000 })); await healthAdd([pick], kind === 'auth' ? 'auth' : 'blocked'); await judgeMailbox(pick, `The mailbox ${mb.address}`); ctx.paused.add(pick); return { mailboxPaused: kind }; }
      if (e?.retryable) { await seqApply(seq.id, (x) => SQ.recordStepFailed(x, enr.leadId, why, clock(), { retryAt: clock() + (kind === 'rate_limit' ? 3600_000 : SOFT_RETRY_MS.temporary) })); return { later: kind }; }
      await healthAdd([pick, `seq:${seq.id}`], 'fails');
      await seqApply(seq.id, (x) => SQ.recordStepFailed(x, enr.leadId, why));
      await judgeMailbox(pick, `The mailbox ${mb.address}`);
      return { held: why };
    }
  }

  return {
    keys: K,
    async setIdentity(v) { const prev = (await store.get(K.identity)) || {}; const r = normIdentity(v, prev); if (!r.ok) return r; await store.set(K.identity, r.identity); return r; },
    /** Add leads. Bought or rented lists are not allowed: the caller states so with listConfirmed: true. */
    async addLeads(rows, { listConfirmed = false } = {}) {
      if (listConfirmed !== true) return { ok: false, error: LIST_CONFIRM_NEEDED };
      if ((Array.isArray(rows) ? rows : []).length > EMAIL_LIMITS.leadsPerCall) return { ok: false, error: `At most ${EMAIL_LIMITS.leadsPerCall} leads in one call.` };
      let out;
      await store.update(K.leads, (all) => { out = addLeadRows(all || {}, rows, clock()); return out.leads; });
      await audit('email.leads.added', { added: out.added.length, updated: out.updated.length, skipped: out.skipped.length, listConfirmedAt: clock() });
      return { ok: true, added: out.added, updated: out.updated, skipped: out.skipped };
    },
    leads: leadsOf,
    async saveSequence(input, { id = null } = {}) {
      const all = await seqsOf();
      const prev = id ? all[id] : null;
      if (id && !prev) return { ok: false, error: `There is no sequence ${id}.` };
      if (!prev && Object.keys(all).length >= EMAIL_LIMITS.sequencesPerBrand) return { ok: false, error: `At most ${EMAIL_LIMITS.sequencesPerBrand} sequences.` };
      const r = SQ.validateSequence({ ...input, sequenceIds: Object.keys(all) }, { prev, now: clock() });
      if (!r.ok) return r;
      await store.update(K.seqs, (cur) => ({ ...(cur || {}), [r.sequence.id]: r.sequence }));
      await audit('email.sequence.saved', { sequence: r.sequence.id, created: !prev });
      return r;
    },
    sequences: seqsOf,
    async enroll(seqId, refs, opts = {}) {
      const leads = await leadsOf(), all = await seqsOf(), s = all[seqId];
      if (!s) return { ok: false, error: `There is no sequence ${seqId}.` };
      const supp = suppression ? new Set((await suppression.filter(Object.values(leads).map((l) => l.email))).map((h) => h.email)) : null;
      let res;
      await seqApply(seqId, (x) => { res = SQ.enrollLeads(x, leads, refs, clock(), { ...opts, contacted: lastContactedMap(Object.values(all)), suppressed: supp ? (e) => supp.has(e) : null }); return res.sequence; });
      await audit('email.sequence.enrolled', { sequence: seqId, enrolled: res.enrolled.length, skipped: res.skipped.length });
      return { ok: true, enrolled: res.enrolled, skipped: res.skipped };
    },
    async review(seqId, leadId, decision, edits = {}) { let r; await seqApply(seqId, (x) => { r = SQ.reviewDraft(x, leadId, decision, clock(), edits); return r.ok ? r.sequence : null; }); return r || { ok: false, error: `There is no sequence ${seqId}.` }; },
    async stopLead(ref, status = 'do_not_contact') { const l = findLead(await leadsOf(), ref); if (!l) return { ok: false, error: 'Not on the lead list.' }; await leadSet(l.id, { status }); await stopEverywhere(l.id, status === 'do_not_contact' ? 'stopped' : status, 'stopped by a person'); if (suppression && status !== 'replied') await suppression.add([l.email], { source: status === 'bounced' ? 'bounce' : status === 'unsubscribed' ? 'unsubscribe' : 'manual' }); return { ok: true }; },
    async pauseMailbox(key, why = 'paused by a person') { await store.update(K.mbx, (st) => ({ ...(st || {}), [key]: { ...((st || {})[key] || {}), paused: { kind: 'manual', why, at: clock() } } })); return { ok: true }; },
    async resumeMailbox(key) { await store.update(K.mbx, (st) => { const s = { ...((st || {})[key] || {}) }; delete s.paused; return { ...(st || {}), [key]: s }; }); await store.update(K.health, (h) => { if (!h?.[key]) return null; const r = { ...h[key] }; for (const k of ['auth', 'blocked', 'complaints']) delete r[k]; return { ...h, [key]: r }; }); return { ok: true }; },
    mailboxState: mbState,
    /** One pass: send what is due, within every limit. → { sent, held, unknown, waited, softBounced, bounced, notes } */
    async run({ maxSends = EMAIL_LIMITS.sendsPerRun } = {}) {
      const out = { sent: [], held: [], unknown: [], waited: 0, softBounced: 0, bounced: 0, drafted: 0, notes: [] };
      const ident = await identityOf();
      const leads = await leadsOf(), all = await seqsOf();
      const work = [];
      for (const s of Object.values(all)) for (const e of Object.values(s.enrollments || {})) { const a = SQ.enrollmentAction(s, e, leads[e.leadId], clock(), { leads }); if (a.action !== 'wait') work.push({ id: s.id, e, a }); }
      work.sort((x, y) => (x.e.nextAt || 0) - (y.e.nextAt || 0));
      const ctx = { paused: new Set(), sentRun: new Map(), identity: ident };
      const seqLeft = new Map();
      let budget = maxSends;
      for (const { id, e, a } of work) {
        const s = (await seqsOf())[id]; if (!s) continue;
        if (a.action === 'stop') { await seqApply(id, (x) => SQ.stopEnrollment(x, e.leadId, a.status, clock(), a.why ? { stopWhy: a.why } : {}).sequence); continue; }
        if (a.action === 'hold') { await seqApply(id, (x) => (x.enrollments?.[e.leadId]?.status === 'active' ? SQ.recordStepFailed(x, e.leadId, a.why) : null)); out.held.push({ lead: e.email, sequence: s.name, why: a.why }); continue; }
        if (a.action === 'resolve') {
          const prov = a.claim?.mailbox ? mailboxes[a.claim.mailbox]?.provider : null;
          if (prov?.draftFate && a.claim?.draftId) { const f = await prov.draftFate(a.claim.draftId); if (f.fate === 'sent') { await seqApply(id, (x) => SQ.recordStepSent(x, e.leadId, { id: a.claim.draftId, recovered: true }, clock())); continue; } if (f.fate === 'draft') { await seqApply(id, (x) => SQ.releaseClaim(x, e.leadId)); continue; } }
          await seqApply(id, (x) => (x.enrollments?.[e.leadId]?.claim ? SQ.recordStepUnknown(x, e.leadId, clock()) : null)); out.unknown.push({ lead: e.email, sequence: s.name, step: (e.claim?.step ?? e.step) + 1 }); continue;
        }
        if (a.action === 'company_wait') { await seqApply(id, (x) => (x.enrollments?.[e.leadId]?.status === 'active' && !x.enrollments[e.leadId].claim ? SQ.recordStepFailed(x, e.leadId, `Waiting: ${a.holder.email} at ${a.domain} is being written to first (one person per company at a time).`, clock(), { retryAt: Math.max(Number(a.holder.nextAt) || 0, clock() + 6 * 3600_000) }) : null)); out.waited++; continue; }
        if (a.action === 'draft') { await seqApply(id, (x) => (x.enrollments?.[e.leadId]?.status === 'active' && !x.enrollments[e.leadId].review ? SQ.draftStep(x, e.leadId, a, clock()) : null)); out.drafted++; continue; }
        if (a.action !== 'send') continue;
        if (budget <= 0) { out.notes.push('The run reached its send limit; the rest go on the next run.'); break; }
        if (!seqLeft.has(id)) seqLeft.set(id, SQ.sequencePace(s, clock()).pace - SQ.sequenceSentToday(s, clock()));
        if (seqLeft.get(id) <= 0) { await seqApply(id, (x) => (x.enrollments?.[e.leadId]?.status === 'active' && !x.enrollments[e.leadId].claim ? SQ.recordStepFailed(x, e.leadId, `This sequence has sent today's ${SQ.sequencePace(x, clock()).pace}; this one goes when the day frees up.`, clock(), { retryAt: SQ.sequencePaceFreeAt(x, clock()) }) : null)); out.waited++; continue; }
        const lead = leads[e.leadId];
        if (SQ.MSG_CHANNELS.includes(a.channel)) {
          if (!channelSender) { await seqApply(id, (x) => SQ.recordStepFailed(x, e.leadId, `Step ${a.step + 1} is a ${a.channel} step and no channel sender is connected.`)); out.held.push({ lead: e.email, sequence: s.name, why: 'no channel sender' }); continue; }
          const v = await hooks.abuse.check({ event: 'email.outreach.message', account, ip: null, meta: { sequence: id, channel: a.channel } });
          if (v && v.allow === false) { await seqApply(id, (x) => SQ.recordStepFailed(x, e.leadId, v.message || v.reason || 'Sending is not allowed right now.')); continue; }
          await seqApply(id, (x) => SQ.claimStep(x, e.leadId, clock(), { channel: a.channel }));
          try { const r = await sendOnce({ key: SQ.stepKey(id, e.leadId, a.step), claim: (k) => claims.claim(k), release: (k) => claims.release(k), deliver: () => channelSender(a, lead) }); await seqApply(id, (x) => SQ.recordStepSent(x, e.leadId, { channel: a.channel, id: str(r?.id) }, clock())); budget--; seqLeft.set(id, seqLeft.get(id) - 1); out.sent.push({ lead: e.email || e.leadId, sequence: s.name, step: a.step + 1, channel: a.channel }); }
          catch (err) { if (err?.unknownOutcome) { out.unknown.push({ lead: e.email, sequence: s.name, step: a.step + 1 }); continue; } await seqApply(id, (x) => SQ.recordStepFailed(x, e.leadId, str(err?.message).slice(0, 300))); out.held.push({ lead: e.email, sequence: s.name, why: str(err?.message).slice(0, 200) }); }
          continue;
        }
        if (!identityComplete(ident)) { if (!out.notes.includes(IDENTITY_NEEDED)) out.notes.push(IDENTITY_NEEDED); continue; }
        const r = await sendEmailStep(s, e, lead, a, ctx);
        if (r.sent) { budget--; seqLeft.set(id, seqLeft.get(id) - 1); out.sent.push({ lead: e.email, sequence: s.name, step: a.step + 1, messageId: r.ids.messageId }); }
        else if (r.softBounced) out.softBounced++;
        else if (r.bounced) out.bounced++;
        else if (r.unknown) out.unknown.push({ lead: e.email, sequence: s.name, step: a.step + 1 });
        else if (r.held) out.held.push({ lead: e.email, sequence: s.name, why: r.held });
        else if (r.waited) out.waited++;
        else if (r.mailboxPaused) out.notes.push(`A mailbox was paused (${r.mailboxPaused}).`);
      }
      return out;
    },
    /** What was sent from one mailbox, in the shape inbound.js classifiers take as `tracked`. */
    async tracked(key = null) {
      const rows = [];
      for (const s of Object.values(await seqsOf())) for (const e of Object.values(s.enrollments || {})) for (const x of e.sent || []) {
        const mk = x.mailbox ? mailboxKey(x.mailbox.provider, x.mailbox.account) : null;
        if (key && mk !== key) continue;
        rows.push({ rfcMessageId: x.messageId || '', conversationId: x.conversationId || '', email: e.email, leadId: e.leadId, seqId: s.id, mailbox: mk });
      }
      return rows;
    },
    /**
     * Fold what reply detection found (inbound.js rows) into leads, sequences, the suppression list and mailbox health.
     * A hard bounce suppresses; a SOFT bounce (a full mailbox) only delays the lead; a complaint or a "stop" unsubscribes;
     * an automatic reply changes nothing except an out-of-office return date; a real reply stops the sequence (and may
     * branch into another one).
     */
    async recordInbound(rows = []) {
      const out = { replied: 0, unsubscribed: 0, bounced: 0, softBounced: 0, auto: 0, branched: 0 };
      for (const r0 of Array.isArray(rows) ? rows : []) {
        if (!r0 || !r0.leadId) continue;
        const r = { ...r0, at: Number(r0.at) || clock() };
        const lab = r.label ? { label: r.label } : ruleLabel(r, { now: clock() });
        await store.update(K.replies, (list) => [...(list || []).slice(-499), { ...r, ...(lab ? { label: lab.label } : {}), id: r.id || `rp_${r.leadId}_${r.at}` }]);
        const lead = findLead(await leadsOf(), r.leadId);
        if (r.kind === 'complaint') { out.unsubscribed++; await markLead(r.email, 'unsubscribed', 'reported an email as spam', 'complaint'); if (r.mailbox) { await healthAdd([r.mailbox], 'complaints'); await judgeMailbox(r.mailbox, 'The mailbox'); } continue; }
        if (r.kind === 'bounce') {
          if (r.soft || r.verdict?.type === 'soft') {
            out.softBounced++;
            if (r.seqId) await seqApply(r.seqId, (x) => SQ.deferEnrollment(x, r.leadId, clock() + (SOFT_RETRY_MS[r.reason] || SOFT_RETRY_MS.mailbox_full), r.reason === 'mailbox_full' ? 'the mailbox is full' : 'a temporary refusal', clock()));
            if (suppression) await suppression.applyEvent({ kind: 'soft_bounce', to: [r.email], at: r.at, reason: r.reason || 'soft' });
            continue;
          }
          if (r.blocked || r.verdict?.type === 'block') { if (r.mailbox) { await healthAdd([r.mailbox], 'blocked'); await judgeMailbox(r.mailbox, 'The mailbox'); } continue; }
          out.bounced++; await markLead(r.email, 'bounced', 'the address bounced', 'bounce');
          if (r.mailbox) { await healthAdd([r.mailbox, r.seqId ? `seq:${r.seqId}` : ''], 'bounces'); await judgeMailbox(r.mailbox, 'The mailbox'); }
          continue;
        }
        if (lab?.label === 'out_of_office' || r.auto) {
          out.auto++;
          if (lab?.resumeAt && r.seqId) await seqApply(r.seqId, (x) => SQ.deferEnrollment(x, r.leadId, lab.resumeAt, 'out of office', clock()));
          if (lab?.label !== 'wrong_person') continue;
        }
        if (r.stop || lab?.label === 'unsubscribe') { out.unsubscribed++; await markLead(r.email, 'unsubscribed', 'asked not to be emailed', 'unsubscribe'); continue; }
        out.replied++;
        if (lead) await leadSet(lead.id, { status: 'replied', ...(lab ? { label: { v: lab.label, at: clock(), by: 'rule' } } : {}) });
        await stopEverywhere(r.leadId, 'replied', 'the lead replied');
        if (lab && LABEL_EFFECT[lab.label]?.noEnrol && suppression && lab.label === 'unsubscribe') await suppression.add([r.email], { source: 'unsubscribe' });
        const s = r.seqId ? (await seqsOf())[r.seqId] : null;
        const target = s ? SQ.replyTarget(s.onReply, r.text, 'email') : '';
        if (target && !(lab && LABEL_EFFECT[lab.label]?.noEnrol)) { const mb = s.enrollments?.[r.leadId]?.mailbox || null; const res = await this.enroll(target, [r.leadId], { afterReply: true, mailbox: mb }); if (res.ok && res.enrolled.length) out.branched++; }
        await audit('email.reply', { lead: r.leadId, sequence: r.seqId || null, label: lab?.label || null });
      }
      return out;
    },
    async replies() { return (await store.get(K.replies)) || []; },
  };
}
