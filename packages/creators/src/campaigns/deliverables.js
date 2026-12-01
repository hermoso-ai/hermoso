import { fail } from '../util.js';
import { PLATFORM_LABEL, platformWords, isCustomPlatform } from './platforms.js';

export const SUBMISSION_STATUSES = Object.freeze(['pending_review', 'changes_requested', 'approved', 'rejected']);
export const REVIEW_ACTIONS = Object.freeze({
  approve: { from: ['pending_review', 'changes_requested'], to: 'approved' },
  reject: { from: ['pending_review', 'changes_requested', 'approved'], to: 'rejected', needsText: true },
  request_changes: { from: ['pending_review'], to: 'changes_requested', needsText: true },
  resubmit: { from: ['changes_requested'], to: 'pending_review' },
  comment: { from: SUBMISSION_STATUSES, to: null, needsText: true },
});

const DISCLOSURE_TAGS = 'ad|ads|advert|advertisement|sponsored|sponsor|paidpartnership|paidpartner|partner|partnership|collab|gifted|anzeige|werbung|publicidad|publicité|publicite|publi|pub|patrocinado|sponsorisé|sponsorise';
const DISCLOSURE_RE = new RegExp(`#(${DISCLOSURE_TAGS})(?![\\p{L}\\p{N}_])|(^|\\n)\\s*\\[?(ad|advert|advertisement|sponsored|anzeige|werbung|publicidad|publicité|publicite)\\]?\\s*[:|\\-–—]|\\bpaid partnership\\b|\\bsponsored by\\b|\\bin partnership with\\b`, 'iu');
export const hasDisclosure = (text) => DISCLOSURE_RE.test(String(text || ''));

/** A link reduced to what names the same post: no query, no fragment, no trailing slash, host without www. */
export function postKeyOfUrl(url) {
  try { const u = new URL(String(url || '').trim()); return `${u.hostname.replace(/^www\.|^m\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}`; } catch { return ''; }
}

/**
 * ONE POST EARNS IN ONE CAMPAIGN, ONCE. `submissions` is every submission the brand holds (all its campaigns); a
 * rejected one does not count (the creator may fix and resend). Matched on the platform's post id when either side has
 * one, else on the link. Returns null, or { submission, sameCampaign, mine, message }.
 */
export function duplicateOf({ postId, url, submissions, campaigns = [], campaignId, participantId, by = 'creator' }) {
  const pid = String(postId || ''), key = postKeyOfUrl(url);
  const hit = (submissions || []).find((x) => x && x.status !== 'rejected' && ((pid && x.postId === pid) || (key && postKeyOfUrl(x.url) === key)));
  if (!hit) return null;
  const same = hit.campaignId === campaignId, mine = hit.participantId === participantId;
  const name = (campaigns.find((c) => c.id === hit.campaignId) || {}).name || 'another campaign';
  const message = same
    ? (mine ? (by === 'brand' ? 'This creator already submitted that post to this campaign.' : 'You already submitted that post to this campaign.') : 'That post was already submitted to this campaign by another creator.')
    : `That post is already submitted to "${name}". A post earns in one campaign only; submit a new post for this one.`;
  return { submission: hit, sameCampaign: same, mine, message };
}

/**
 * May this creator submit this post? `metrics` is the reader's answer. Hard refusals are things the campaign's own
 * terms rule out (wrong platform, a post published before the campaign, someone else's account, a duplicate, the cap);
 * everything softer becomes a FLAG for the brand to weigh, never a refusal.
 * @returns {{ ok: true, flags: string[] } | { ok: false, error: string, code: string }}
 */
export function submissionVerdict({ campaign, participant, url, source, metrics, submissions, campaigns = [], now = Date.now(), by = 'creator' }) {
  if (campaign.status !== 'active') return fail(`This campaign is ${campaign.status}; it takes submissions only while it is live.`, 'not_active');
  if (participant.status !== 'active') return fail(participant.status === 'pending' ? 'Your request to join is waiting for the brand to approve it.' : 'You are not taking part in this campaign any more.', 'not_participant');
  if (!source) return fail('That is not a link to one public post on a platform this campaign tracks.', 'bad_link');
  if (!campaign.platforms.includes(source.platform)) return fail(`This campaign tracks ${platformWords(campaign)}; that link is ${PLATFORM_LABEL[source.platform] || source.platform}.`, 'wrong_platform');
  if (!metrics?.ok) return fail(`The post could not be read: ${metrics?.reason || 'the platform did not return it'}. Check it is public and try again.`, 'unreadable');
  const label = PLATFORM_LABEL[source.platform] || source.platform;
  const mine = (participant.accounts || []).filter((a) => a.platform === source.platform && (!campaign.requireConnected || a.verified)).map((a) => a.handle);
  if (!mine.length) return fail(campaign.requireConnected ? `This campaign takes posts from connected accounts: connect your ${label} account, then submit.` : `Add your ${label} account to this campaign first, then submit posts from it.`, campaign.requireConnected ? 'not_connected' : 'no_account');
  if (campaign.requireConnected && !metrics.handle) return fail('The platform did not say who posted this, so it cannot be matched to your connected account.', 'author_unverified');
  if (metrics.handle && !mine.includes(String(metrics.handle).toLowerCase())) return fail(`That post is by @${metrics.handle}, which is not one of the ${label} accounts you added (${mine.map((h) => '@' + h).join(', ')}).`, 'not_their_account');
  const start = campaign.startsAt || campaign.activatedAt || campaign.createdAt;
  if (metrics.postedAt && start && metrics.postedAt < start - 60_000) return fail('That post was published before this campaign started; only posts made for it count.', 'before_start');
  if (metrics.postedAt && campaign.maxPostAgeHours && now - metrics.postedAt > campaign.maxPostAgeHours * 3600_000) return fail(`That post is older than ${campaign.maxPostAgeHours} hours; submit posts within ${campaign.maxPostAgeHours} hours of publishing them.`, 'too_old');
  const dup = duplicateOf({ postId: metrics.postId, url, submissions, campaigns, campaignId: campaign.id, participantId: participant.id, by });
  if (dup) return fail(dup.message, 'duplicate_post');
  const cap = campaign.caps?.maxSubmissionsPerParticipant;
  if (cap && (submissions || []).filter((x) => x.participantId === participant.id && x.campaignId === campaign.id && x.status !== 'rejected').length >= cap) return fail(`This campaign takes at most ${cap} posts per creator.`, 'cap');
  const flags = [];
  const req = campaign.requirements || {};
  const text = String(metrics.caption || '');
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (req.disclosure !== false && !metrics.paidPartnership && !hasDisclosure(text)) flags.push('no_disclosure');
  for (const h of req.hashtags || []) if (!new RegExp(`#${esc(h)}\\b`, 'i').test(text)) { flags.push('missing_hashtag'); break; }
  for (const m of req.mentions || []) if (!new RegExp(`@${esc(m)}\\b`, 'i').test(text)) { flags.push('missing_mention'); break; }
  if (req.minSeconds && metrics.durationSeconds != null && metrics.durationSeconds < req.minSeconds) flags.push('too_short');
  if (!metrics.handle) flags.push('author_unverified');
  return { ok: true, flags };
}

/**
 * 0–100: how much the post's numbers look like real people watching. Explainable on purpose: every point taken off
 * names its reason, and nothing is ever rejected on the score alone. Signals: engagement far below what real views
 * carry, a view count that went DOWN between readings (views removed), views that jump while engagement stands still,
 * and comments with no likes.
 */
export function authenticityScore(sub) {
  const m = sub?.metrics || {}; const series = Array.isArray(sub?.series) ? sub.series : [];
  let score = 100; const reasons = [];
  const take = (pts, why) => { score -= pts; reasons.push(why); };
  const v = m.views || 0, eng = (m.likes || 0) + (m.comments || 0) + (m.shares || 0);
  if (v >= 5000 && m.likes != null) {
    const rate = eng / v;
    if (rate < 0.001) take(45, `engagement is ${(rate * 100).toFixed(2)}% of views; real audiences rarely go below 0.5%`);
    else if (rate < 0.004) take(20, `engagement is ${(rate * 100).toFixed(2)}% of views, low for real viewers`);
  }
  if (m.likes === 0 && (m.comments || 0) > 20) take(15, 'comments with no likes');
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1], b = series[i];
    if (b.views != null && a.views != null && b.views < a.views * 0.9 && a.views > 1000) { take(25, 'the view count went down between readings (the platform removed views)'); break; }
  }
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1], b = series[i];
    const dv = (b.views || 0) - (a.views || 0), de = ((b.likes || 0) + (b.comments || 0)) - ((a.likes || 0) + (a.comments || 0));
    if (dv > 20000 && dv > (a.views || 0) * 2 && de < dv * 0.0005) { take(30, `views jumped by ${dv.toLocaleString('en-US')} between readings with almost no new engagement`); break; }
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}

/**
 * Apply one reading to a submission (mutates it): numbers, series, authenticity, flags. A FAILED read keeps the last
 * good numbers — a failed read is not a zero. Only when the platform ANSWERED without the post three reads in a row over
 * at least a day is the post marked possibly taken down (its unpaid earnings wait; the brand decides).
 * `livenessOnly`: past the tracking window a read only checks the post is still up; its views stop counting.
 * Returns { suspected?, dropped? } for the caller to notify on.
 */
export function applyReading(sub, m, now = Date.now(), { livenessOnly = false } = {}) {
  sub.lastReadAt = now;
  if (!m?.ok) {
    sub.readFails = (sub.readFails || 0) + 1; sub.readError = m?.reason || 'the platform did not return the post';
    if (m && m.ok === false && (m.gone === true || /returned no|did not find|no post|no video|not found/i.test(m.reason || '')) && sub.status === 'approved') {
      sub.goneReads = (sub.goneReads || 0) + 1; sub.goneSince = sub.goneSince || now;
      if (sub.goneReads >= 3 && now - sub.goneSince >= 86400_000 && !sub.takedown?.suspectedAt) {
        sub.takedown = { suspectedAt: now, reason: m.reason };
        (sub.flags ||= []).includes('possibly_taken_down') || sub.flags.push('possibly_taken_down');
        return { suspected: true };
      }
    }
    return {};
  }
  sub.readFails = 0; sub.readError = '';
  if (sub.goneReads || sub.takedown?.suspectedAt) {
    sub.goneReads = 0; delete sub.goneSince;
    if (sub.takedown && !sub.takedown.confirmedAt) sub.takedown.clearedAt = now;
    sub.flags = (sub.flags || []).filter((f) => f !== 'possibly_taken_down');
  }
  sub.liveAt = now;
  if (livenessOnly) return {};
  sub.metrics = { views: m.views ?? null, likes: m.likes ?? null, comments: m.comments ?? null, shares: m.shares ?? null, saves: m.saves ?? null, at: now };
  if (m.thumb) sub.thumb = m.thumb;
  (sub.series ||= []).push({ at: now, views: m.views ?? null, likes: m.likes ?? null, comments: m.comments ?? null });
  if (sub.series.length > 120) sub.series = sub.series.slice(-120);
  const before = sub.authenticity?.score ?? 100;
  sub.authenticity = authenticityScore(sub);
  const flags = new Set(sub.flags || []);
  if (m.views == null) flags.add('views_hidden'); else flags.delete('views_hidden');
  if (sub.authenticity.score < 60) flags.add('low_authenticity'); else flags.delete('low_authenticity');
  sub.flags = [...flags];
  return { dropped: before >= 60 && sub.authenticity.score < 60 };
}

/** Is this submission due a reading? Inside its tracking window, or past it but still inside minLiveDays (a daily check). */
export function readingDue(sub, campaign, now = Date.now(), everyMs = 12 * 3600_000) {
  if (sub.manual || sub.status === 'rejected') return { due: false };
  if (now <= (sub.trackUntil || 0)) return { due: now - (sub.lastReadAt || 0) >= everyMs - 60_000, livenessOnly: false };
  const minLive = campaign?.requirements?.minLiveDays || 0;
  const until = minLive && sub.status === 'approved' && sub.approvedAt && !takenDown(sub) ? sub.approvedAt + minLive * 86400_000 : 0;
  return { due: now <= until && now - (sub.lastReadAt || 0) >= 86400_000 - 60_000, livenessOnly: true };
}

/** A brand's review action on a submission. Returns { ok, to } or a refusal naming the legal move. */
export function reviewVerdict(sub, action, text = '') {
  const act = String(action || '').toLowerCase();
  const rule = REVIEW_ACTIONS[act];
  if (!rule) return fail(`action is ${Object.keys(REVIEW_ACTIONS).join(', ')}.`, 'bad_action');
  if (!rule.from.includes(sub.status)) return fail(`That post is ${sub.status.replace('_', ' ')}; ${act.replace('_', ' ')} applies to a post that is ${rule.from.map((x) => x.replace('_', ' ')).join(' or ')}.`, 'bad_transition');
  if (rule.needsText && !String(text || '').trim()) return fail(act === 'reject' ? 'A rejection needs a reason; the creator sees it.' : act === 'comment' ? 'Write the comment.' : 'Say what to change; the creator sees it.', 'reason_required');
  return { ok: true, to: rule.to ?? sub.status };
}

/** A post on a custom platform: the creator reports its views; per-view pay counts the number once the brand approves it. */
export function manualViewsVerdict(raw) {
  const v = Math.round(Number(raw));
  if (!(Number.isFinite(v) && v >= 0 && v <= 5e9)) return fail('views: the number of views the post has now, 0 or more.', 'views');
  return { ok: true, views: v };
}

/** A post the creator took down that the brand confirmed (and did not restore) earns nothing more. */
export const takenDown = (sub) => !!(sub?.takedown?.confirmedAt && !sub.takedown.restoredAt);
/** A post whose reads keep coming back empty: its unpaid earnings wait until it reads again or the brand decides. */
export const takedownSuspected = (sub) => !!(sub?.takedown?.suspectedAt && !sub.takedown.confirmedAt && !sub.takedown.restoredAt && !sub.takedown.clearedAt);

/** Views that count: the latest reading, at or above the campaign minimum; a manual count only once approved. */
export function countedViews(c, sub) {
  const v = sub?.manual && !sub.viewsApprovedAt ? 0 : sub?.metrics?.views;
  if (!(v > 0)) return 0;
  return v >= (c.economics?.minViewsToEarn || 0) ? v : 0;
}

export { isCustomPlatform };
