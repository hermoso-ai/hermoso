import { fail } from '../util.js';
import { isOptedOut, normEmail } from '../optout.js';
import { normalizeHandle, platformWords, platformLabel } from './platforms.js';
import { CC_LIMITS, autoAcceptVerdict } from './campaign.js';

export const PARTICIPANT_STATUSES = Object.freeze(['pending', 'active', 'denied', 'suspended', 'removed']);
export const PARTICIPANT_ACTIONS = Object.freeze({
  approve: ['pending', 'active'],
  deny: ['pending', 'denied'],
  suspend: ['active', 'suspended'],
  reinstate: ['suspended', 'active'],
  remove: [null, 'removed'],
});
export const OUTREACH_PER_DAY = 3;
export const NAME_MAX = 120;

/** An invited creator who has not agreed to anything is ON THE LIST, not TAKING PART. */
export const hasNotAgreed = (p) => !!(p && p.needsAgreement && !(p.agreements || []).length);
export const takingPart = (p) => !!p && p.status === 'active' && !hasNotAgreed(p);
/** The status a person reads: 'invited' for an invite nobody answered, the stored status otherwise. */
export const statusWord = (p) => (p?.status === 'active' && hasNotAgreed(p) ? 'invited' : p?.status);

/** A person's identity keys (email and each account), so a ban or a duplicate check follows all of them. */
export const personKeys = (p) => [p?.email ? `e:${String(p.email).trim().toLowerCase()}` : null, ...(p?.accounts || []).map((a) => (a?.platform && a?.handle ? `a:${a.platform}:${String(a.handle).trim().replace(/^@/, '').toLowerCase()}` : null))].filter(Boolean);
/** The ban (if any) in `st.bans` ([{ keys:[…], at, reason }]) that covers someone with this email / these accounts. */
export function banFor(st, who) {
  const keys = new Set(personKeys(who));
  return (st.bans || []).find((b) => !b.liftedAt && (b.keys || []).some((k) => keys.has(k))) || null;
}

/**
 * Accounts a creator listed → normalised, deduped, limited to the campaign's platforms and its per-creator cap.
 * @returns {{ ok: true, accounts: object[] } | { ok: false, error: string }}
 */
export function normalizeAccounts(raw, c) {
  const list = (Array.isArray(raw) ? raw : []).map((a) => ({ platform: String(a?.platform || '').toLowerCase().replace(/^twitter$/, 'x'), handle: normalizeHandle(a?.handle || a?.url), ...(a?.verified ? { verified: true, followers: Number.isFinite(a.followers) ? a.followers : null } : {}) })).filter((a) => a.platform && a.handle);
  const bad = list.filter((a) => !c.platforms.includes(a.platform));
  if (bad.length) return fail(`This campaign tracks ${platformWords(c)}; ${bad.map((a) => platformLabel(c, a.platform)).join(', ')} is not one of them.`, 'wrong_platform');
  const max = c.caps?.maxAccountsPerParticipant || CC_LIMITS.maxAccountsDefault;
  const uniq = [...new Map(list.map((a) => [`${a.platform}:${a.handle}`, a])).values()];
  if (uniq.length > max) return fail(`At most ${max} accounts per creator on this campaign.`, 'too_many_accounts');
  return { ok: true, accounts: uniq };
}

const live = (p) => p.status !== 'removed' && p.status !== 'denied';
/** Is the campaign full? (Only creators taking part count.) */
export function capVerdict(st, c, exceptId = null) {
  const max = c.caps?.maxParticipants; if (!max) return { ok: true };
  const nIn = (st.participants || []).filter((p) => p.campaignId === c.id && p.status === 'active' && p.id !== exceptId).length;
  return nIn >= max ? fail(`This campaign is full (${max} creators).`, 'full') : { ok: true };
}

/**
 * May the brand invite this creator? `b` = { displayName|name, email, platform, handle, accounts }. Refuses: a closed
 * campaign, an opted-out creator, a banned person, the same person already in it (by account, email, or — when nothing
 * else tells two rows apart — by name), and a full campaign. Returns { ok, row } (the participant to add) or a refusal.
 */
export function inviteVerdict(st, c, b = {}, { optOutList, now = Date.now(), id } = {}) {
  if (!optOutList) return fail('The creator opt-out list must be read before inviting anyone.', 'optout_missing');
  const name = String(b.displayName || b.name || b.handle || '').trim().replace(/^@/, '');
  if (!name) return fail('displayName: what to call the creator.', 'bad_input');
  if (name.length > NAME_MAX) return fail(`displayName is at most ${NAME_MAX} characters.`, 'too_long');
  if (c.status === 'closed') return fail(`"${c.name}" is closed: reopen it to invite creators.`, 'closed');
  const one = b.platform && b.handle ? [{ platform: b.platform, handle: b.handle }] : [];
  const acc = normalizeAccounts(b.accounts || one, c); if (!acc.ok) return acc;
  const email = b.email ? normEmail(b.email) : '';
  if (b.email && !email) return fail('That is not an email address.', 'bad_email');
  const who = { email, accounts: acc.accounts };
  if (isOptedOut(optOutList, who)) return fail(`${name} asked not to be contacted through creator search, so they cannot be invited.`, 'opted_out');
  if (banFor(st, who)) return fail(`${name} is banned from your campaigns: unban them first.`, 'banned');
  const mine = (st.participants || []).filter((p) => p.campaignId === c.id && live(p));
  if (!acc.accounts.length && !email) { const d = mine.find((p) => String(p.displayName || '').trim().toLowerCase() === name.toLowerCase()); if (d) return fail(`${d.displayName} is already in this campaign; add an email or a handle to invite a different person with the same name.`, 'already_in'); }
  const dupeAcct = acc.accounts.length && mine.find((p) => (p.accounts || []).some((a) => acc.accounts.some((x) => x.platform === a.platform && x.handle === a.handle)));
  if (dupeAcct) return fail(`${acc.accounts.map((a) => `${a.platform} @${a.handle}`).join(', ')} is already in this campaign as ${dupeAcct.displayName}.`, 'already_in');
  const dupeMail = email && mine.find((p) => p.email === email);
  if (dupeMail) return fail(`${email} is already in this campaign as ${dupeMail.displayName}.`, 'already_in');
  const cap = capVerdict(st, c); if (!cap.ok) return cap;
  return { ok: true, row: { id, campaignId: c.id, displayName: name, email, status: 'active', via: b.via === 'search' ? 'search' : 'invite', accounts: acc.accounts, joinedAt: now, needsAgreement: true, agreements: [], outreach: [] } };
}

/**
 * A creator joining by the campaign's open link. Private campaigns take personal invites only; a manual-approval
 * campaign holds joiners as pending unless they meet auto-accept. Returns { ok, row, autoAccepted } or a refusal.
 */
export function joinVerdict(st, c, b = {}, { optOutList, agreements = [], now = Date.now(), id } = {}) {
  if (!optOutList) return fail('The creator opt-out list must be read before anyone joins.', 'optout_missing');
  if (c.status !== 'active' && c.status !== 'paused') return fail(c.status === 'closed' ? 'This campaign is closed.' : 'This campaign is not open yet.', 'not_open');
  if (c.visibility === 'private') return fail('This campaign takes personal invites only.', 'private');
  if (c.endsAt && now > c.endsAt) return fail('This campaign has ended.', 'ended');
  const name = String(b.displayName || b.name || '').trim().replace(/^@/, '');
  if (!name) return fail('displayName: what to call you.', 'bad_input');
  const acc = normalizeAccounts(b.accounts || [], c); if (!acc.ok) return acc;
  if (c.requireConnected && acc.accounts.some((a) => !a.verified)) return fail('This campaign takes connected accounts only: sign in on each platform instead of typing a handle.', 'not_connected');
  const email = b.email ? normEmail(b.email) : '';
  const who = { email, accounts: acc.accounts };
  if (isOptedOut(optOutList, who)) return fail('This account is on the creator opt-out list. Remove it from the list first if you want to join.', 'opted_out');
  if (banFor(st, who)) return fail('This brand is not taking you on its campaigns.', 'banned');
  const mine = (st.participants || []).filter((p) => p.campaignId === c.id && live(p));
  if (acc.accounts.some((a) => mine.some((p) => (p.accounts || []).some((x) => x.platform === a.platform && x.handle === a.handle))) || (email && mine.some((p) => p.email === email))) return fail('You are already in this campaign.', 'already_in');
  let status = 'active', autoAccepted = false;
  if (c.joinApproval === 'manual') {
    const v = autoAcceptVerdict(c, { accounts: acc.accounts, country: b.country, niches: b.niches });
    if (v.accept) autoAccepted = true; else status = 'pending';
  }
  if (status === 'active') { const cap = capVerdict(st, c); if (!cap.ok) return cap; }
  return { ok: true, autoAccepted, row: { id, campaignId: c.id, displayName: name, email, status, via: 'link', accounts: acc.accounts, joinedAt: now, agreements, outreach: [], ...(autoAccepted ? { autoAccepted: true } : {}), ...(b.country ? { country: String(b.country).toUpperCase() } : {}), ...(Array.isArray(b.niches) ? { niches: b.niches } : {}) } };
}

/**
 * A participant state change. Returns { ok, from, to } or a refusal naming the legal move. Approving checks the cap.
 */
export function participantTransition(st, c, p, action) {
  const act = String(action || '').toLowerCase();
  const move = PARTICIPANT_ACTIONS[act];
  if (!move) return fail(`action is ${Object.keys(PARTICIPANT_ACTIONS).join(', ')}.`, 'bad_action');
  const [from, to] = move;
  if (from && p.status !== from) return fail(`${p.displayName} is ${p.status}; ${act} applies to a ${from} creator.`, 'bad_transition');
  if (!from && p.status === 'removed') return fail(`${p.displayName} is already removed.`, 'bad_transition');
  if (act === 'approve') { const cap = capVerdict(st, c, p.id); if (!cap.ok) return cap; }
  return { ok: true, from: p.status, to };
}

/**
 * May the brand contact this creator now? An email on file, not unsubscribed, not on the opt-out list, and under the
 * per-day cap. (The abuse hook is asked separately, at send time.)
 */
export function outreachVerdict(p, { optOutList, now = Date.now(), perDay = OUTREACH_PER_DAY } = {}) {
  if (!optOutList) return fail('The creator opt-out list must be read before contacting anyone.', 'optout_missing');
  if (['removed', 'denied'].includes(p.status)) return fail(`${p.displayName} is ${p.status}; there is nothing to send them.`, 'not_participant');
  if (isOptedOut(optOutList, p)) return fail(`${p.displayName} asked not to be contacted, so nothing was sent.`, 'opted_out');
  if (!p.email) return fail(`${p.displayName} has no email on file. Add one, or send their link yourself.`, 'no_email');
  if (p.emailOptOut) return fail(`${p.displayName} unsubscribed from campaign emails. Send them their link yourself.`, 'unsubscribed');
  const day = (p.outreach || []).filter((t) => now - t < 86400_000);
  if (day.length >= perDay) return fail(`${p.displayName} was already contacted ${perDay} times in the last 24 hours. Try again tomorrow.`, 'outreach_limit');
  return { ok: true };
}
