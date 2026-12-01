import { fail } from '../util.js';
import { normalizeEconomics, openEnded, money, economicsLine, ECON_LIMITS } from './economics.js';
import { POST_PLATFORMS, PLATFORM_LABEL, isCustomPlatform, customPlatformId, platformWords, platformsOf } from './platforms.js';

export const CC_LIMITS = Object.freeze({
  campaigns: 100, participants: 5000, submissions: 20000, accruals: 60000,
  nameMax: 120, briefMax: 6000, reasonMax: 500, rules: 12, ruleMax: 200,
  trackingDaysMin: 1, trackingDaysMax: 365, trackingDaysDefault: 30,
  holdDaysMin: 0, holdDaysMax: 60, holdDaysDefault: 10,
  maxPostAgeHoursDefault: 72, maxAccountsDefault: 3, minLiveDaysMax: 365,
  budgetMaxCents: ECON_LIMITS.budgetMaxCents,
});

export const CAMPAIGN_STATUSES = Object.freeze(['draft', 'active', 'paused', 'closed']);
/** closed → active / draft is REOPEN: back to live if it ever was, else back to draft. */
export const CAMPAIGN_TRANSITIONS = Object.freeze({ draft: ['active', 'closed'], active: ['paused', 'closed'], paused: ['active', 'closed'], closed: ['active', 'draft'] });
export const VISIBILITIES = Object.freeze(['private', 'unlisted', 'public']);
export const NICHES = Object.freeze(['beauty', 'fashion', 'fitness', 'health', 'food', 'tech', 'gaming', 'travel', 'finance', 'education', 'parenting', 'pets', 'home', 'music', 'comedy', 'lifestyle', 'business', 'sports', 'auto', 'art']);

const int = (v) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x) : NaN; };
const clip = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const centsOf = (o, base) => (o[base + 'Cents'] != null ? int(o[base + 'Cents']) : o[base + 'Usd'] != null ? Math.round(Number(o[base + 'Usd']) * 100) : undefined);
const linesOf = (raw, max, each) => (Array.isArray(raw) ? raw : String(raw || '').split('\n')).map((x) => clip(x, each)).filter(Boolean).slice(0, max);

function listOf(raw, allowed, field, max) {
  const list = [...new Set((Array.isArray(raw) ? raw : String(raw || '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  const bad = list.filter((x) => !allowed.includes(x));
  if (bad.length) return fail(`${field}: ${bad.join(', ')} is not one of ${allowed.join(', ')}.`);
  if (list.length > max) return fail(`${field} holds at most ${max}.`);
  return { ok: true, list };
}
function countriesOf(raw, field) {
  const list = [...new Set((Array.isArray(raw) ? raw : String(raw || '').split(',')).map((x) => String(x).trim().toUpperCase()).filter(Boolean))];
  if (list.some((x) => !/^[A-Z]{2}$/.test(x))) return fail(`${field} are two-letter country codes, e.g. US, CA, GB.`);
  if (list.length > 30) return fail(`${field} holds at most 30.`);
  return { ok: true, list };
}

/**
 * AUTO-ACCEPT: for a manual-approval campaign, applicants who meet the bar are accepted at once. The campaign's own
 * `niches` and `countries` say what it is for; auto-accept adds only `minFollowers` on a connected account (and which
 * platforms count). Sending niches or countries INSIDE autoAccept is refused, so there is never a second set.
 */
export function normalizeAutoAccept(raw, campaignPlatforms = []) {
  if (raw == null || raw === false || raw === '') return { ok: true, autoAccept: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return fail('autoAccept is { minFollowers, platforms }, or null to turn it off.');
  if (raw.niches != null || raw.countries != null) return fail('autoAccept takes minFollowers (and platforms); the categories and countries it matches are the campaign\'s own: set niches and countries on the campaign.');
  const out = {};
  if (raw.platforms != null) { const ps = platformsOf(raw.platforms); const bad = ps.filter((p) => !campaignPlatforms.includes(p)); if (bad.length) return fail(`autoAccept.platforms: ${bad.join(', ')} is not one of this campaign's platforms (${campaignPlatforms.join(', ')}).`); out.platforms = ps; }
  if (raw.minFollowers != null) { const m = int(raw.minFollowers); if (!(m >= 0 && m <= 1e9)) return fail('autoAccept.minFollowers is 0 or more.'); out.minFollowers = m; }
  return { ok: true, autoAccept: out };
}

/**
 * Does this applicant meet the auto-accept bar? `applicant` = { accounts:[{platform, handle, verified, followers}],
 * country, niches }. Followers count only on an account the creator CONNECTED (verified): a typed handle has no
 * follower count anyone read, so auto-accept never trusts a number the creator typed. Returns { accept, unmet[] }.
 */
export function autoAcceptVerdict(c, applicant = {}) {
  const r = c?.autoAccept; if (!r) return { accept: false, unmet: ['no auto-accept criteria'] };
  const accts = (applicant.accounts || []).filter((x) => x && (!r.platforms || r.platforms.includes(x.platform)));
  const unmet = [];
  if (r.platforms && !accts.length) unmet.push(`an account on ${r.platforms.map((p) => PLATFORM_LABEL[p] || p).join(' or ')}`);
  if (r.minFollowers) { const best = Math.max(0, ...accts.filter((x) => x.verified && Number.isFinite(x.followers)).map((x) => x.followers)); if (best < r.minFollowers) unmet.push(`${r.minFollowers.toLocaleString('en-US')}+ followers on a connected account`); }
  if ((c.countries || []).length && !c.countries.includes(String(applicant.country || '').toUpperCase())) unmet.push(`based in ${c.countries.join(', ')}`);
  if ((c.niches || []).length && !(applicant.niches || []).some((x) => c.niches.includes(x))) unmet.push(`posting about ${c.niches.join(', ')}`);
  return { accept: !unmet.length, unmet };
}

/**
 * Create (prev = null) or update a campaign from a caller's fields. Live campaigns keep a fixed pool/non-pool mode and
 * a pool can only go up; a budget can go down, never below what creators have already earned (`committedCents`).
 * @returns {{ ok: true, campaign: object } | { ok: false, error: string, code?: string }}
 */
export function buildCampaign(input, prev = null, now = Date.now(), { committedCents = 0, id = null } = {}) {
  const a = input && typeof input === 'object' ? input : {};
  const c = prev ? { ...prev } : { id: id || `cc_${now.toString(36)}`, status: 'draft', createdAt: now, holdDays: CC_LIMITS.holdDaysDefault, trackingDays: CC_LIMITS.trackingDaysDefault, maxPostAgeHours: CC_LIMITS.maxPostAgeHoursDefault, joinApproval: 'open', visibility: 'unlisted', currency: 'usd', caps: { maxAccountsPerParticipant: CC_LIMITS.maxAccountsDefault }, requirements: { disclosure: true, hashtags: [], mentions: [] } };
  const locked = prev && prev.status !== 'draft';
  if (a.name != null || !prev) { const nm = clip(a.name, CC_LIMITS.nameMax); if (!nm) return fail('name: what the campaign is called (creators see it).'); c.name = nm; }
  if (a.brief != null) c.brief = clip(a.brief, CC_LIMITS.briefMax);
  if (a.brandName != null) c.brandName = clip(a.brandName, CC_LIMITS.nameMax);
  if (a.currency != null && !locked) { const cur = String(a.currency).toLowerCase(); if (!/^[a-z]{3}$/.test(cur)) return fail('currency is a three-letter code, e.g. usd.'); c.currency = cur; }
  if (a.landingUrl != null) { const u = clip(a.landingUrl, 500); if (u && !/^https:\/\//i.test(u)) return fail('landingUrl is an https link.'); c.landingUrl = u; }
  if (a.platforms != null || a.customPlatforms != null || !prev) {
    let custom = prev?.customPlatforms || [];
    if (a.customPlatforms != null) {
      const seen = new Set(); custom = [];
      for (const x of (Array.isArray(a.customPlatforms) ? a.customPlatforms : String(a.customPlatforms).split(','))) { const label = clip(typeof x === 'object' ? x?.label : x, 40); const pid = customPlatformId(label); if (!label || pid === 'c:' || seen.has(pid)) continue; seen.add(pid); custom.push({ id: pid, label }); }
      if (custom.length > 8) return fail('customPlatforms holds at most 8 platforms.');
    }
    const asked = a.platforms != null ? platformsOf(a.platforms) : (prev?.platforms || []).filter((p) => !isCustomPlatform(p));
    const bad = asked.filter((p) => !POST_PLATFORMS.includes(p) && !isCustomPlatform(p));
    if (bad.length) return fail(`${bad.join(', ')}: platforms takes the ones whose views can be read (${POST_PLATFORMS.join(', ')}); put any other platform in customPlatforms by name (e.g. "Twitch", "a podcast"): creators enter their views there and you approve them.`);
    const ps = [...new Set([...asked.filter((p) => POST_PLATFORMS.includes(p)), ...custom.map((x) => x.id)])];
    if (!ps.length) return fail(`platforms: one or more of ${POST_PLATFORMS.join(', ')}, or customPlatforms by name.`);
    c.platforms = ps; c.customPlatforms = custom;
  }
  if (a.economics != null || !prev) {
    const r = normalizeEconomics(a.economics); if (!r.ok) return r;
    if (locked && prev.economics && (r.economics.type === 'pool') !== (prev.economics.type === 'pool')) return fail('A live campaign cannot switch between a fixed pool and pay per post or views: a pool is shared by every creator at close. Close this one and start a new campaign for that.', 'locked');
    if (locked && prev.economics?.type === 'pool' && r.economics.poolCents < prev.economics.poolCents) return fail(`A live pool can be raised, not lowered (it is ${money(prev.economics.poolCents, prev.currency)}): every creator is posting for a share of it.`, 'locked');
    c.economics = r.economics;
  }
  const budget = centsOf(a, 'budget');
  if (budget != null) {
    if (!(budget > 0) || budget > CC_LIMITS.budgetMaxCents) return fail(`budgetUsd is above 0 and at most $${CC_LIMITS.budgetMaxCents / 100}.`);
    if (locked && budget < committedCents) return fail(`The budget can go down to ${money(committedCents, prev.currency)}, what creators have already earned; it cannot go below that.`, 'locked');
    c.budgetCents = budget;
  }
  if (c.economics?.type === 'pool') c.budgetCents = c.economics.poolCents;
  if (openEnded(c.economics) && !(c.budgetCents > 0)) return fail('Pay per view, a retainer, a commission or an ad-spend share needs budgetUsd: the most every creator together can earn, so the campaign can never owe more than you set.');
  if (a.trackingDays != null) { const d = int(a.trackingDays); if (!(d >= CC_LIMITS.trackingDaysMin && d <= CC_LIMITS.trackingDaysMax)) return fail(`trackingDays is ${CC_LIMITS.trackingDaysMin} to ${CC_LIMITS.trackingDaysMax}: how long after submission a post's views keep counting.`); c.trackingDays = d; }
  if (a.holdDays != null) { const d = int(a.holdDays); if (!(d >= CC_LIMITS.holdDaysMin && d <= CC_LIMITS.holdDaysMax)) return fail(`holdDays is ${CC_LIMITS.holdDaysMin} to ${CC_LIMITS.holdDaysMax}: how long approved earnings wait (your window to reject a post that turns out bad) before they can be paid.`); c.holdDays = d; }
  if (a.maxPostAgeHours != null) { const h = int(a.maxPostAgeHours); if (!(h >= 1 && h <= 24 * 365)) return fail('maxPostAgeHours is 1 to 8760: how old a post may be when it is submitted.'); c.maxPostAgeHours = h; }
  if (a.joinApproval != null) { const j = String(a.joinApproval).toLowerCase(); if (!['open', 'manual'].includes(j)) return fail('joinApproval is open (anyone with the link joins) or manual (you approve each creator who joins by the open link).'); c.joinApproval = j; }
  if (a.startsAt !== undefined) { const t = a.startsAt ? Date.parse(a.startsAt) : null; if (a.startsAt && !Number.isFinite(t)) return fail('startsAt is a date, e.g. 2027-01-01.'); c.startsAt = t; }
  if (a.endsAt !== undefined) { const t = a.endsAt ? Date.parse(a.endsAt) : null; if (a.endsAt && !Number.isFinite(t)) return fail('endsAt is a date, e.g. 2027-01-31.'); c.endsAt = t; }
  if (a.caps && typeof a.caps === 'object') {
    const caps = { ...(c.caps || {}) };
    for (const k of ['maxParticipants', 'maxAccountsPerParticipant', 'maxSubmissionsPerParticipant']) if (a.caps[k] != null) { const v = int(a.caps[k]); if (!(v >= 1)) return fail(`caps.${k} is 1 or more.`); caps[k] = v; }
    c.caps = caps;
  }
  if (a.requirements && typeof a.requirements === 'object') {
    const r = { ...(c.requirements || {}) };
    if (a.requirements.disclosure != null) r.disclosure = a.requirements.disclosure !== false;
    for (const k of ['hashtags', 'mentions']) if (a.requirements[k] != null) r[k] = platformsOf(a.requirements[k]).map((x) => x.replace(/^[#@]/, '')).slice(0, 20);
    for (const k of ['dos', 'donts']) if (a.requirements[k] != null) r[k] = linesOf(a.requirements[k], CC_LIMITS.rules, CC_LIMITS.ruleMax);
    if (a.requirements.linkInBio !== undefined) { const u = clip(a.requirements.linkInBio, 500); if (u && !/^https?:\/\//i.test(u)) return fail('requirements.linkInBio is a link (https://…).'); r.linkInBio = u; }
    if (a.requirements.minSeconds !== undefined) { const m = a.requirements.minSeconds === '' || a.requirements.minSeconds == null ? 0 : int(a.requirements.minSeconds); if (!(m >= 0 && m <= 3600)) return fail('requirements.minSeconds is 0 to 3600: the shortest a video may be.'); r.minSeconds = m; }
    if (a.requirements.minLiveDays !== undefined) { const m = a.requirements.minLiveDays === '' || a.requirements.minLiveDays == null ? 0 : int(a.requirements.minLiveDays); if (!(m >= 0 && m <= CC_LIMITS.minLiveDaysMax)) return fail(`requirements.minLiveDays is 0 to ${CC_LIMITS.minLiveDaysMax}: how many days an approved post must stay up.`); r.minLiveDays = m; }
    c.requirements = r;
  }
  if (a.requireDraftApproval != null) c.requireDraftApproval = a.requireDraftApproval === true || a.requireDraftApproval === 'true';
  if (a.notifyCreators != null) c.notifyCreators = a.notifyCreators === true || a.notifyCreators === 'true';
  if (a.visibility != null) { const v = String(a.visibility).toLowerCase(); if (!VISIBILITIES.includes(v)) return fail(`visibility is ${VISIBILITIES.join(', ')}: private takes personal invites only, unlisted takes anyone with the link, public is also listed where your host lists campaigns.`); c.visibility = v; }
  if (a.requireConnected != null) c.requireConnected = a.requireConnected === true || a.requireConnected === 'true';
  if (a.niches != null) { const r = listOf(a.niches, NICHES, 'niches', 5); if (!r.ok) return r; c.niches = r.list; }
  if (a.countries != null) { const r = countriesOf(a.countries, 'countries'); if (!r.ok) return r; c.countries = r.list; }
  if (a.contentTypes != null) { const seen = new Set(); c.contentTypes = (Array.isArray(a.contentTypes) ? a.contentTypes : String(a.contentTypes).split(',')).map((x) => clip(x, 40)).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 8); }
  if (a.autoAccept !== undefined) { const r = normalizeAutoAccept(a.autoAccept, c.platforms || []); if (!r.ok) return r; c.autoAccept = r.autoAccept; }
  c.updatedAt = now;
  return { ok: true, campaign: c };
}

export const reopenTarget = (c) => (c?.activatedAt ? 'active' : 'draft');

/** May the campaign move from its status to `to`? Activation needs the pay terms. */
export function transitionVerdict(c, to) {
  if (!CAMPAIGN_STATUSES.includes(to)) return fail(`status is one of ${CAMPAIGN_STATUSES.join(', ')}.`, 'bad_status');
  if (c.status === to) return { ok: true, same: true };
  if (!(CAMPAIGN_TRANSITIONS[c.status] || []).includes(to)) return fail(`A ${c.status} campaign cannot become ${to}.`, 'bad_transition');
  if (c.status === 'closed' && to !== reopenTarget(c)) return fail(`Reopening "${c.name || 'this campaign'}" takes it back to ${reopenTarget(c)}${reopenTarget(c) === 'draft' ? ', since it never went live' : ''}.`, 'bad_transition');
  if (to === 'active' && !c.economics) return fail('Set the payout model (economics) before going live.', 'no_economics');
  return { ok: true, ...(c.status === 'closed' ? { reopen: true } : {}) };
}

/** A pool campaign whose split shares have already gone out cannot reopen (a second split would pay the pool twice). */
export function reopenVerdict(st, c) {
  if (c.status !== 'closed') return fail(`"${c.name}" is ${c.status}, not closed.`, 'not_closed');
  if (c.economics?.type === 'pool' && (st.accruals || []).some((a) => a.campaignId === c.id && !a.cancelledAt && a.paidAt)) return fail(`"${c.name}" cannot be reopened: part of its pool has already been paid to creators, and reopening would split the pool a second time. Start a new campaign instead.`, 'pool_paid');
  return { ok: true, to: reopenTarget(c) };
}

/** Only a draft or closed campaign with no earnings standing (unpaid or paid) can be deleted; anything else is closed. */
export function deleteVerdict(st, c) {
  if (!['draft', 'closed'].includes(c.status)) return fail(`"${c.name}" is ${c.status === 'active' ? 'live' : c.status}. Close it first; only a draft or a closed campaign can be deleted.`, 'not_deletable');
  const owed = (st.accruals || []).filter((a) => a.campaignId === c.id && !a.cancelledAt);
  if (owed.length) return fail(`Creators earned ${money(owed.reduce((t, a) => t + (a.cents || 0), 0), c.currency)} in "${c.name}", so it is kept as the record of that money.`, 'money_owed');
  return { ok: true };
}

export const REQUIREMENT_IDS = Object.freeze(['link_in_bio', 'min_length', 'disclosure', 'hashtags', 'mentions', 'rules', 'min_live']);
export function requirementItems(c) {
  const r = c?.requirements || {}; const out = [];
  if (r.linkInBio) out.push({ id: 'link_in_bio', label: 'Link in bio', text: `I will put ${r.linkInBio} in my bio while my posts count.` });
  if (r.minSeconds) out.push({ id: 'min_length', label: 'Video length', text: `Every video is at least ${r.minSeconds} seconds long.` });
  if (r.disclosure !== false) out.push({ id: 'disclosure', label: 'Ad disclosure', text: 'I will label every post as an ad: the platform\'s paid-partnership label, or #ad in the caption.' });
  if ((r.hashtags || []).length) out.push({ id: 'hashtags', label: 'Hashtags', text: `Every post includes ${r.hashtags.map((h) => '#' + h).join(' ')}.` });
  if ((r.mentions || []).length) out.push({ id: 'mentions', label: 'Mentions', text: `Every post mentions ${r.mentions.map((m) => '@' + m).join(' ')}.` });
  if (r.minLiveDays) out.push({ id: 'min_live', label: 'Keep posts up', text: `Every approved post stays up for at least ${r.minLiveDays} day${r.minLiveDays === 1 ? '' : 's'}. If I take one down sooner, what it earned can be taken back from my future earnings in this campaign.` });
  if ((r.dos || []).length || (r.donts || []).length) out.push({ id: 'rules', label: 'Content rules', text: `I will follow the brand's rules: ${[...(r.dos || []).map((x) => `do: ${x}`), ...(r.donts || []).map((x) => `don't: ${x}`)].join('; ')}.` });
  return out;
}
/** The boxes a creator ticks, in order: the host's terms, then the campaign requirements (with their items). */
export function joinRequirements(c, termsVersion = '') {
  const out = [{ id: 'terms', label: 'Creator terms', text: `I accept the creator terms${termsVersion ? ` (version ${termsVersion})` : ''}.` }];
  const items = requirementItems(c);
  if (items.length) out.push({ id: 'requirements', label: 'Campaign requirements', text: 'I will follow every campaign requirement below on each post.', items });
  return out;
}
const boxName = (x) => (x.items ? `${x.label.toLowerCase()} (${x.items.map((i) => i.label.toLowerCase()).join(', ')})` : x.label.toLowerCase());
/** `agree`: { terms:true, … } or a list of ids. Returns { ok, agreements } or the boxes still missing. */
export function agreementVerdict(c, { agree, acceptTerms } = {}, termsVersion = '', now = Date.now()) {
  const got = new Set(Array.isArray(agree) ? agree.map(String) : agree && typeof agree === 'object' ? Object.entries(agree).filter(([, v]) => v === true).map(([k]) => k) : []);
  if (acceptTerms === true) got.add('terms');
  const boxes = joinRequirements(c, termsVersion);
  const ticked = (b) => got.has(b.id) || (b.items && b.items.every((i) => got.has(i.id)));
  const missing = boxes.filter((b) => !ticked(b));
  if (missing.length) return { ...fail(`To join, agree to: ${missing.map(boxName).join(', ')}.`, 'requirements'), missing: missing.map((x) => x.id) };
  const rows = [];
  for (const b of boxes) {
    if (b.items) for (const i of b.items) rows.push({ id: i.id, text: i.text, at: now, box: 'requirements' });
    else rows.push({ id: b.id, text: b.text, at: now, ...(b.id === 'terms' && termsVersion ? { version: termsVersion } : {}) });
  }
  return { ok: true, agreements: rows };
}
/** The boxes this creator has not agreed to yet: [] when they agreed to all. */
export const unagreed = (c, p, termsVersion = '') => {
  const have = new Set((p?.agreements || []).map((a) => a.id));
  return joinRequirements(c, termsVersion).filter((b) => (b.items ? !b.items.every((i) => have.has(i.id)) : !have.has(b.id)));
};

/**
 * The terms a creator is paid under. A live pay change can be logged as a new version in `c.termsLog`
 * ([{ v, at, economics, holdDays }]); each creator keeps the version current when they agreed, unless `p.terms.v` moved
 * them. With no log, everyone is on the current terms.
 */
export function termsFor(c, p = null) {
  const log = c?.termsLog;
  const cur = { v: c?.termsVersion || 1, economics: c?.economics, holdDays: c?.holdDays };
  if (!log?.length) return { ...cur, current: true };
  let e = p?.terms?.v ? log.find((x) => x.v === p.terms.v) : null;
  if (!e) { const t = p?.terms?.at ?? p?.joinedAt ?? Infinity; e = [...log].reverse().find((x) => x.at <= t) || log[0]; }
  return { ...e, current: e.v === cur.v };
}

/** The message a brand sends with an invite link. */
export function inviteText({ campaign, name, url }) {
  const brand = campaign.brandName || 'We';
  return `Hi ${name || 'there'}, ${brand === 'We' ? 'we are' : `${brand} is`} paying creators for posts in "${campaign.name}": ${economicsLine(campaign.economics, campaign.currency)}, on ${platformWords(campaign)}. ${name ? 'Your personal link to join, submit posts and see what you earn' : 'Join here'}: ${url}`;
}
