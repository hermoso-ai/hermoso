import { hooks } from '@hermoso/core';
import { rid, memoryStore, keyedMutex, CreatorsError } from '../util.js';
import { isOptedOut } from '../optout.js';
import { buildCampaign, transitionVerdict, reopenVerdict, deleteVerdict, agreementVerdict, unagreed, inviteText, CC_LIMITS } from './campaign.js';
import { inviteVerdict, joinVerdict, participantTransition, outreachVerdict, normalizeAccounts, statusWord } from './participants.js';
import { postSource, postIdFromUrl, isCustomPlatform, platformLabel } from './platforms.js';
import { submissionVerdict, duplicateOf, applyReading, reviewVerdict, manualViewsVerdict, readingDue } from './deliverables.js';
import { accrue, poolSplit, cancelUnpaid, balances, campaignAccrued, accruedFor } from './earnings.js';
import { manualPayouts, requestPayout, markPaid, assertPayouts } from './payouts.js';
import { manualMetricsReader } from './metrics.js';
import { mergeSales, creatorIndex } from './sales.js';
import { economicsLine } from './economics.js';

export const CAMPAIGNS_KEY = 'creators.campaigns.v1';

export function emptyState(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const arr = (x) => (Array.isArray(x) ? x : []);
  return { ...o, campaigns: arr(o.campaigns), participants: arr(o.participants), submissions: arr(o.submissions), accruals: arr(o.accruals), sales: arr(o.sales), payouts: arr(o.payouts), bans: arr(o.bans), events: arr(o.events) };
}

/**
 * @param {object} opts
 * @param {object} opts.optOut                 the opt-out list (createOptOutList) — required
 * @param {object} [opts.store]
 * @param {string} [opts.workspace]
 * @param {object} [opts.metrics]
 * @param {object} [opts.payouts]
 * @param {object} [opts.mailer]
 * @param {(p: object, c: object) => string} [opts.linkFor]
 * @param {string} [opts.termsVersion]
 * @param {() => number} [opts.now]
 */
export function createCampaignManager({ optOut, store = memoryStore(), workspace = 'default', metrics = manualMetricsReader, payouts = manualPayouts, mailer = null, linkFor = null, termsVersion = '', now = () => Date.now() } = {}) {
  if (!optOut || typeof optOut.read !== 'function') throw new CreatorsError('createCampaignManager needs the creator opt-out list (optOut).', { code: 'optout_missing', status: 500 });
  assertPayouts(payouts);
  const key = `${CAMPAIGNS_KEY}:${workspace}`;
  const lock = keyedMutex();
  const read = async () => emptyState(await store.get(key));
  const mutate = (fn) => lock(key, async () => { const st = await read(); const out = await fn(st); await store.set(key, st); return out; });
  const audit = (type, data) => hooks.audit.record({ type: `creators.campaign.${type}`, workspace, ...data });
  const log = (st, type, data) => { st.events.push({ type, at: now(), ...data }); if (st.events.length > 400) st.events = st.events.slice(-400); };
  const need = (st, kind, id) => {
    const list = { campaign: st.campaigns, creator: st.participants, post: st.submissions }[kind];
    const x = list.find((y) => y.id === id);
    if (!x) throw new CreatorsError(`No ${kind} ${id} in this workspace.`, { code: 'not_found', status: 404 });
    return x;
  };
  const refuse = (v, status = 400) => { if (!v.ok) throw new CreatorsError(v.error, { code: v.code || 'refused', status, ...(v.missing ? { missing: v.missing } : {}) }); return v; };

  async function readPost(url, platform, handle) {
    const hold = await hooks.billing.reserve({ op: 'creators.campaign.read', units: { postReads: 1 }, meta: { workspace, platform } });
    if (hold && hold.ok === false) return { ok: false, reason: hold.error || 'the read was refused before it ran' };
    try {
      const m = await metrics.read({ url, platform, handle });
      await hooks.billing.settle(hold?.holdId ?? null, { units: { postReads: 1 } });
      return m || { ok: false, reason: 'the reader returned nothing' };
    } catch (e) {
      await hooks.billing.release(hold?.holdId ?? null);
      return { ok: false, reason: String(e?.message || 'the read failed').slice(0, 200) };
    }
  }

  return {
    workspace,
    /** The whole state (a copy). */
    async state() { return read(); },

    async createCampaign(input) {
      const c = await mutate((st) => {
        if (st.campaigns.length >= CC_LIMITS.campaigns) throw new CreatorsError(`At most ${CC_LIMITS.campaigns} campaigns per workspace.`, { code: 'limit', status: 409 });
        const r = refuse(buildCampaign(input, null, now(), { id: rid('cc') }));
        st.campaigns.push(r.campaign); log(st, 'campaign_created', { campaignId: r.campaign.id });
        return r.campaign;
      });
      await audit('created', { campaignId: c.id });
      return c;
    },
    async updateCampaign(campaignId, input) {
      const c = await mutate((st) => {
        const prev = need(st, 'campaign', campaignId);
        const r = refuse(buildCampaign(input, prev, now(), { committedCents: campaignAccrued(st, prev.id) }));
        Object.assign(prev, r.campaign); log(st, 'campaign_updated', { campaignId });
        return { ...prev };
      });
      await audit('updated', { campaignId });
      return c;
    },
    async getCampaign(campaignId) { const st = await read(); const c = need(st, 'campaign', campaignId); return { ...c, payout: economicsLine(c.economics, c.currency), earnedCents: campaignAccrued(st, c.id) }; },
    async listCampaigns({ status } = {}) { const st = await read(); return st.campaigns.filter((c) => !status || c.status === status); },
    /**
     * Move a campaign: active, paused, closed, or 'reopen'. Closing splits a pool among approved posts and accrues the
     * last of the rest; reopening takes back unpaid pool shares (the pool is split once, at the final close).
     */
    async setStatus(campaignId, status) {
      const out = await mutate((st) => {
        const c = need(st, 'campaign', campaignId);
        let to = String(status || '').toLowerCase();
        if (to === 'reopen') { const v = refuse(reopenVerdict(st, c), 409); to = v.to; }
        const v = refuse(transitionVerdict(c, to));
        if (v.same) return { campaign: { ...c }, changed: false };
        const reopening = c.status === 'closed';
        if (reopening) {
          for (const a of st.accruals) if (a.campaignId === c.id && c.economics?.type === 'pool' && !a.cancelledAt && !a.paidAt && !a.payoutId) { a.cancelledAt = now(); a.cancelWhy = 'reopened'; }
          delete c.closedAt; c.reopenedAt = now();
        }
        c.status = to; c.updatedAt = now();
        if (to === 'active' && !c.activatedAt) c.activatedAt = now();
        if (to === 'closed') {
          c.closedAt = now();
          st.accruals.push(...poolSplit(st, c, now()));
          if (c.economics?.type !== 'pool') st.accruals.push(...accrue(st, c, now()).accruals);
        }
        log(st, reopening ? 'campaign_reopened' : `campaign_${to}`, { campaignId });
        return { campaign: { ...c }, changed: true, reopened: reopening };
      });
      if (out.changed) await audit(out.reopened ? 'reopened' : `status_${out.campaign.status}`, { campaignId });
      return out;
    },
    async deleteCampaign(campaignId) {
      await mutate((st) => {
        const c = need(st, 'campaign', campaignId);
        refuse(deleteVerdict(st, c), 409);
        st.campaigns = st.campaigns.filter((x) => x.id !== c.id);
        st.participants = st.participants.filter((x) => x.campaignId !== c.id);
        st.submissions = st.submissions.filter((x) => x.campaignId !== c.id);
        st.accruals = st.accruals.filter((x) => x.campaignId !== c.id);
        log(st, 'campaign_deleted', { campaignId });
      });
      await audit('deleted', { campaignId });
      return { deleted: true };
    },

    /**
     * Invite one creator ({ displayName, email, platform, handle, accounts }) or many (an array, e.g. search rows).
     * The opt-out list is read first; an opted-out creator is skipped by name. Nothing is sent: each invite carries the
     * message (and the personal link when `linkFor` is configured) for the brand to send, or contactCreator to email.
     */
    async invite(campaignId, creators) {
      const list = await optOut.read();
      const many = Array.isArray(creators);
      const rows = many ? creators : [creators];
      if (!rows.length || rows.length > 100) throw new CreatorsError('Invite 1 to 100 creators per call.', { code: 'bad_input' });
      const result = await mutate((st) => {
        const c = need(st, 'campaign', campaignId);
        const invited = [], skipped = [];
        for (const b of rows) {
          const v = inviteVerdict(st, c, b, { optOutList: list, now: now(), id: rid('cp') });
          if (!v.ok) { skipped.push({ displayName: String(b?.displayName || b?.name || b?.handle || ''), code: v.code, why: v.error }); continue; }
          st.participants.push(v.row); log(st, 'creator_invited', { campaignId: c.id, participantId: v.row.id });
          const url = linkFor ? linkFor(v.row, c) : '';
          invited.push({ creator: { ...v.row }, url, inviteText: inviteText({ campaign: c, name: v.row.displayName, url: url || '(your link)' }) });
        }
        return { invited, skipped };
      });
      for (const x of result.invited) await audit('creator_invited', { campaignId, participantId: x.creator.id });
      if (!many) { if (result.skipped.length) throw new CreatorsError(result.skipped[0].why, { code: result.skipped[0].code, status: 409 }); return result.invited[0]; }
      return result;
    },
    /** A creator joining by the open link: agree to the boxes, then joinVerdict (pending on manual approval). */
    async join(campaignId, { displayName, email, accounts, agree, acceptTerms, country, niches } = {}) {
      const list = await optOut.read();
      const out = await mutate((st) => {
        const c = need(st, 'campaign', campaignId);
        const ag = refuse(agreementVerdict(c, { agree, acceptTerms }, termsVersion, now()));
        const v = refuse(joinVerdict(st, c, { displayName, email, accounts, country, niches }, { optOutList: list, agreements: ag.agreements, now: now(), id: rid('cp') }), 409);
        st.participants.push(v.row); log(st, 'creator_joined', { campaignId, participantId: v.row.id, status: v.row.status });
        return { creator: { ...v.row }, autoAccepted: v.autoAccepted };
      });
      await audit('creator_joined', { campaignId, participantId: out.creator.id, status: out.creator.status });
      return out;
    },
    /** An invited creator ticks the boxes on their own page. */
    async agree(participantId, { agree, acceptTerms } = {}) {
      const out = await mutate((st) => {
        const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId);
        const v = refuse(agreementVerdict(c, { agree, acceptTerms }, termsVersion, now()));
        p.agreements = v.agreements; p.agreedAt = now(); log(st, 'creator_agreed', { campaignId: c.id, participantId });
        return { creator: { ...p }, status: statusWord(p) };
      });
      await audit('creator_agreed', { participantId });
      return out;
    },
    /** approve | deny | suspend | reinstate | remove. */
    async reviewCreator(participantId, action, { reason = '' } = {}) {
      const out = await mutate((st) => {
        const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId);
        const v = refuse(participantTransition(st, c, p, action), 409);
        if (['suspended', 'removed', 'denied'].includes(v.to) && p.status === 'active') p.offSince = now();
        if (action === 'reinstate' && p.offSince) { (p.offSpans ||= []).push({ from: p.offSince, to: now() }); delete p.offSince; }
        p.status = v.to; p.updatedAt = now(); p.reviewNote = String(reason || '').slice(0, CC_LIMITS.reasonMax);
        log(st, `creator_${v.to}`, { campaignId: c.id, participantId });
        return { creator: { ...p }, from: v.from, to: v.to };
      });
      await audit(`creator_${out.to}`, { participantId, from: out.from });
      return out;
    },
    async updateCreator(participantId, { displayName, email, accounts } = {}) {
      const list = await optOut.read();
      const out = await mutate((st) => {
        const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId);
        if (displayName != null) { const nm = String(displayName).trim().replace(/^@/, ''); if (!nm) throw new CreatorsError('A creator needs a name.', { code: 'bad_input' }); p.displayName = nm.slice(0, 120); }
        if (email != null) { const e = String(email).trim().toLowerCase(); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new CreatorsError('That is not an email address.', { code: 'bad_email' }); p.email = e; }
        if (accounts != null) { const a = refuse(normalizeAccounts(accounts, c)); p.accounts = a.accounts; }
        p.updatedAt = now();
        return { creator: { ...p }, optedOut: isOptedOut(list, p) };
      });
      await audit('creator_updated', { participantId });
      return out;
    },
    async listCreators({ campaignId, status } = {}) {
      const st = await read();
      return st.participants.filter((p) => (!campaignId || p.campaignId === campaignId) && (!status || statusWord(p) === status || p.status === status)).map((p) => ({ ...p, statusWord: statusWord(p), money: balances(st, p.campaignId, now())[p.id] || { waiting: 0, payable: 0, requested: 0, paid: 0 } }));
    },

    /**
     * OUTREACH. Checks, in order: the opt-out list (fail-closed), outreachVerdict (email, unsubscribed, daily cap), then
     * hooks.abuse.check. Only then is the mailer asked. Without a mailer the message comes back for the brand to send.
     */
    async contactCreator(participantId, { subject, text, account = null, ip = null } = {}) {
      const list = await optOut.read();
      const st0 = await read();
      const p0 = need(st0, 'creator', participantId); const c0 = need(st0, 'campaign', p0.campaignId);
      refuse(outreachVerdict(p0, { optOutList: list, now: now() }), 409);
      const url = linkFor ? linkFor(p0, c0) : '';
      const msg = { to: p0.email, subject: String(subject || `${c0.brandName || 'A brand'} invited you to "${c0.name}"`).slice(0, 200), text: String(text || inviteText({ campaign: c0, name: p0.displayName, url: url || '(your link)' })).slice(0, 10000) };
      const gate = await hooks.abuse.check({ event: 'creators.outreach', account, ip, meta: { workspace, campaignId: c0.id, participantId, to: p0.email } });
      if (gate && gate.allow === false) throw new CreatorsError(gate.reason || 'This message was not sent.', { code: gate.code || 'blocked', status: 429 });
      let sent = false;
      if (mailer && typeof mailer.send === 'function') { await mailer.send({ ...msg, participant: { ...p0 }, campaign: { ...c0 } }); sent = true; }
      await mutate((st) => { const p = need(st, 'creator', participantId); p.outreach = [...(p.outreach || []).filter((t) => now() - t < 7 * 86400_000), now()].slice(-20); log(st, sent ? 'creator_emailed' : 'creator_message_prepared', { campaignId: c0.id, participantId }); });
      await audit(sent ? 'creator_contacted' : 'creator_message_prepared', { participantId });
      return { sent, message: msg };
    },

    /** A creator (or the brand on their behalf) submits a post link. Cheap refusals first, then one read, then the full verdict. */
    async submitPost(participantId, url, { by = 'creator' } = {}) {
      const st0 = await read();
      const p0 = need(st0, 'creator', participantId); const c0 = need(st0, 'campaign', p0.campaignId);
      const link = String(url || '').trim();
      const src = postSource(link);
      const pre = submissionVerdict({ campaign: c0, participant: p0, url: link, source: src, metrics: { ok: true }, submissions: [] });
      if (!pre.ok && pre.code !== 'unreadable') refuse(pre);
      const dup0 = duplicateOf({ postId: postIdFromUrl(link), url: link, submissions: st0.submissions, campaigns: st0.campaigns, campaignId: c0.id, participantId: p0.id, by });
      if (dup0) throw new CreatorsError(dup0.message, { code: 'duplicate_post', status: 409 });
      if (p0.needsAgreement && unagreed(c0, p0, termsVersion).length) throw new CreatorsError(by === 'creator' ? 'Agree to the campaign\'s requirements on your page first.' : `${p0.displayName} has not agreed to the campaign's requirements yet.`, { code: 'requirements', status: 409 });
      const handle = (p0.accounts || []).find((a) => a.platform === src.platform)?.handle || '';
      const m = await readPost(link, src.platform, handle);
      const out = await mutate((st) => {
        const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId);
        const v = refuse(submissionVerdict({ campaign: c, participant: p, url: link, source: src, metrics: m, submissions: st.submissions, campaigns: st.campaigns, now: now(), by }), 409);
        const s = { id: rid('cs'), campaignId: c.id, participantId: p.id, url: link, platform: src.platform, postId: m.postId || postIdFromUrl(link), handle: m.handle || '', postedAt: m.postedAt || null, submittedAt: now(), trackUntil: now() + c.trackingDays * 86400_000, status: 'pending_review', flags: v.flags, by, comments: [] };
        applyReading(s, m, now());
        st.submissions.push(s); log(st, 'submission_received', { campaignId: c.id, submissionId: s.id });
        return { submission: { ...s } };
      });
      await audit('post_submitted', { participantId, submissionId: out.submission.id });
      return out;
    },
    /** A post on a custom platform no reader covers: the creator reports views; per-view pay counts them once approved. */
    async submitManual(participantId, { url, platform, views }, { by = 'creator' } = {}) {
      const out = await mutate((st) => {
        const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId);
        const readable = !isCustomPlatform(platform) && (metrics.platforms || []).includes(platform);
        if (!c.platforms.includes(platform) || readable) throw new CreatorsError(`platform: one of this campaign's platforms that the metrics reader cannot read (${c.platforms.filter((x) => isCustomPlatform(x) || !(metrics.platforms || []).includes(x)).map((x) => platformLabel(c, x)).join(', ') || 'none'}).`, { code: 'wrong_platform' });
        if (!/^https:\/\//i.test(String(url || ''))) throw new CreatorsError('The post link is an https link.', { code: 'bad_link' });
        const vv = refuse(manualViewsVerdict(views));
        if (c.status !== 'active') throw new CreatorsError(`This campaign is ${c.status}; it takes submissions only while it is live.`, { code: 'not_active', status: 409 });
        if (p.status !== 'active') throw new CreatorsError('You are not taking part in this campaign right now.', { code: 'not_participant', status: 409 });
        if (p.needsAgreement && unagreed(c, p, termsVersion).length) throw new CreatorsError('Agree to the campaign\'s requirements first.', { code: 'requirements', status: 409 });
        const dup = duplicateOf({ postId: '', url, submissions: st.submissions, campaigns: st.campaigns, campaignId: c.id, participantId: p.id, by });
        if (dup) throw new CreatorsError(dup.message, { code: 'duplicate_post', status: 409 });
        const s = { id: rid('cs'), campaignId: c.id, participantId: p.id, url, platform, postId: '', handle: (p.accounts || []).find((a) => a.platform === platform)?.handle || '', postedAt: null, submittedAt: now(), trackUntil: now() + c.trackingDays * 86400_000, status: 'pending_review', flags: ['views_self_reported'], by, manual: true, metrics: { views: vv.views, manual: true, reportedAt: now() }, comments: [] };
        st.submissions.push(s); log(st, 'submission_received', { campaignId: c.id, submissionId: s.id, manual: true });
        return { submission: { ...s }, note: `${platformLabel(c, platform)} views are entered by the creator and count once the brand approves them.` };
      });
      await audit('post_submitted', { participantId, submissionId: out.submission.id, manual: true });
      return out;
    },
    /** approve | reject | request_changes | resubmit | comment. Approving accrues; rejecting cancels unpaid earnings. */
    async reviewPost(submissionId, action, { reason = '', atSecond = null, by = 'brand' } = {}) {
      const out = await mutate((st) => {
        const s = need(st, 'post', submissionId); const c = need(st, 'campaign', s.campaignId);
        const text = String(reason || '').trim().slice(0, CC_LIMITS.reasonMax);
        const v = refuse(reviewVerdict(s, action, text), 409);
        let cancelled = 0;
        if (action === 'approve') { s.approvedAt = now(); s.reason = ''; if (s.manual && !s.viewsApprovedAt) s.viewsApprovedAt = now(); }
        if (action === 'reject') { cancelled = cancelUnpaid(st, s.id, now(), 'rejected'); s.rejectedAt = now(); s.reason = text; }
        if (action === 'request_changes') s.reason = text;
        s.status = v.to;
        (s.comments ||= []).push({ by: action === 'resubmit' ? 'creator' : by, text: text || (action === 'approve' ? 'Approved.' : ''), at: now(), ...(atSecond != null ? { atSecond: Number(atSecond) } : {}), ...(action !== 'comment' ? { status: s.status } : {}) });
        if (s.comments.length > 60) s.comments = s.comments.slice(-60);
        if (action === 'approve') st.accruals.push(...accrue(st, c, now()).accruals);
        if (action !== 'comment') log(st, `submission_${s.status}`, { campaignId: c.id, submissionId });
        return { submission: { ...s }, earnedCents: accruedFor(st, s.id), cancelledCents: cancelled };
      });
      if (action !== 'comment') await audit(`post_${out.submission.status}`, { submissionId });
      return out;
    },
    /** A creator's newer view count on a manual post waits as a claim until the brand accepts it. */
    async reportViews(submissionId, views) {
      return mutate((st) => {
        const s = need(st, 'post', submissionId);
        if (!s.manual) throw new CreatorsError('Views are read from the platform for this post.', { code: 'not_manual', status: 409 });
        const vv = refuse(manualViewsVerdict(views));
        if (s.status === 'approved') s.viewClaim = { views: vv.views, at: now() }; else s.metrics = { ...s.metrics, views: vv.views, reportedAt: now() };
        return { submission: { ...s } };
      });
    },
    async acceptViews(submissionId) {
      const out = await mutate((st) => {
        const s = need(st, 'post', submissionId); const c = need(st, 'campaign', s.campaignId);
        if (!s.viewClaim) throw new CreatorsError('There is no new view count waiting.', { code: 'nothing_to_accept', status: 409 });
        s.metrics = { ...s.metrics, views: s.viewClaim.views, reportedAt: s.viewClaim.at }; s.viewsApprovedAt = now(); delete s.viewClaim;
        st.accruals.push(...accrue(st, c, now()).accruals);
        return { submission: { ...s }, earnedCents: accruedFor(st, s.id) };
      });
      await audit('views_accepted', { submissionId });
      return out;
    },
    async listPosts({ campaignId, participantId, status } = {}) {
      const st = await read();
      return st.submissions.filter((s) => (!campaignId || s.campaignId === campaignId) && (!participantId || s.participantId === participantId) && (!status || s.status === status)).map((s) => ({ ...s, earnedCents: accruedFor(st, s.id) }));
    },
    /**
     * TRACKING: re-read every post that is due (inside its window, or a daily keep-up check while minLiveDays runs),
     * fold the readings in, and accrue every live campaign. Returns { read, failed, suspected[], flagged[] }.
     */
    async refreshMetrics({ limit = 200, everyMs = 12 * 3600_000 } = {}) {
      const st0 = await read(); const t = now();
      const liveIds = new Set(st0.campaigns.filter((c) => c.status === 'active' || c.status === 'paused').map((c) => c.id));
      const due = [];
      for (const s of st0.submissions) {
        if (!liveIds.has(s.campaignId)) continue;
        const d = readingDue(s, st0.campaigns.find((c) => c.id === s.campaignId), t, everyMs);
        if (d.due) due.push({ s, livenessOnly: d.livenessOnly });
        if (due.length >= limit) break;
      }
      const readings = [];
      for (const { s, livenessOnly } of due) readings.push([s.id, await readPost(s.url, s.platform, s.handle), livenessOnly]);
      const out = await mutate((st) => {
        let ok = 0, failed = 0; const suspected = [], flagged = [];
        for (const [id, m, livenessOnly] of readings) {
          const s = st.submissions.find((x) => x.id === id); if (!s) continue;
          const r = applyReading(s, m, now(), { livenessOnly });
          if (m.ok) ok++; else failed++;
          if (r.suspected) suspected.push(id);
          if (r.dropped) flagged.push(id);
        }
        let added = 0;
        for (const c of st.campaigns.filter((x) => x.status === 'active' || x.status === 'paused')) { const a = accrue(st, c, now()).accruals; st.accruals.push(...a); added += a.length; }
        return { read: ok, failed, suspected, flagged, accrued: added };
      });
      if (out.read || out.failed) await audit('metrics_refreshed', { read: out.read, failed: out.failed });
      return out;
    },

    async balances(campaignId) { const st = await read(); need(st, 'campaign', campaignId); return balances(st, campaignId, now()); },
    /** Fold a read of the brand's payments in (see sales.js for the payment shape), then accrue commissions. */
    async recordSales(payments, { testMoneyCounts = false } = {}) {
      const out = await mutate((st) => {
        const r = mergeSales(st.sales, payments, { index: creatorIndex(st.participants), campaigns: st.campaigns, participants: st.participants, now: now(), testMoneyCounts });
        st.sales = r.sales;
        for (const c of st.campaigns.filter((x) => x.status !== 'draft')) st.accruals.push(...accrue(st, c, now()).accruals);
        return { added: r.added, changed: r.changed };
      });
      if (out.added || out.changed) await audit('sales_recorded', out);
      return out;
    },
    /** Give a creator a referral code and/or tracking id (used by recordSales attribution). */
    async setReferral(participantId, { code = '', content = '' } = {}) {
      return mutate((st) => {
        const p = need(st, 'creator', participantId);
        const cd = String(code || '').trim().toUpperCase();
        if (cd && st.participants.some((x) => x.id !== p.id && String(x.referral?.code || '').toUpperCase() === cd)) throw new CreatorsError(`The code ${cd} belongs to another creator.`, { code: 'code_taken', status: 409 });
        p.referral = { ...(p.referral || {}), ...(cd ? { code: cd } : {}), content: content || p.referral?.content || `cr-${p.id}` };
        return { referral: { ...p.referral } };
      });
    },
    /** Ask the payouts adapter to pay everything payable to one creator. The default records "pay them yourself". */
    async requestPayout(participantId) {
      return mutate(async (st) => { const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId); return requestPayout(st, c, p, { payouts, now: now() }); });
    },
    /** Record a payment the brand made itself (or settle a processing payout). */
    async markPaid(participantId, opts = {}) {
      return mutate(async (st) => { const p = need(st, 'creator', participantId); const c = need(st, 'campaign', p.campaignId); return markPaid(st, c, p, { ...opts, now: now() }); });
    },
  };
}

