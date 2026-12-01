import { str } from './util.js';

export const BOUNCE_TYPES = Object.freeze(['hard', 'soft', 'block', 'sender', 'complaint', 'none']);
/** How long a soft bounce asks the next attempt to wait, by reason. */
export const SOFT_RETRY_MS = Object.freeze({ mailbox_full: 24 * 3600_000, temporary: 3600_000, unknown: 6 * 3600_000 });

const FULL_RE = /mailbox (is )?full|inbox (is )?full|mail ?box[^.;]{0,30}\bfull\b|(account|mailbox|inbox|user|recipient)[^.;]{0,40}(is |are )?(over|exceeded|exceeds|exceeding)[^.;]{0,20}(quota|storage|size limit)|over ?quota|quota (exceeded|full|reached)|exceed(s|ed)? (the |its |their |his |her )?(storage|quota|mailbox size)|insufficient (system )?storage|out of (storage|space)|storage (space )?(is )?full|not enough (storage|space)|mailbox size limit|exceeded storage allocation|user quota|overquota|mailboxfull/i;
const SENDER_QUOTA_RE = /sending (quota|limit|rate)|send(ing)? limit|daily (user )?sending|message rate|rate limit|too many (messages|emails|connections)/i;
const SIZE_RE = /message (is )?too (large|big)|message size|size (limit )?exceed|exceeds? (the )?(maximum )?(message )?size|too large|5\.3\.4/i;

/** The enhanced status code (RFC 3463) written at the start of a reply or anywhere in a diagnostic, e.g. "5.2.2". */
export function enhancedIn(text) { const m = /(?:^|[\s;:(#-])([245])\.(\d{1,3})\.(\d{1,3})(?=$|[\s;:,.)-])/.exec(str(text)); return m ? `${m[1]}.${m[2]}.${m[3]}` : ''; }
/** The 3-digit reply code at the start of a diagnostic ("smtp; 552-5.2.2 …" or "552 …"). */
export function replyCodeIn(text) { const m = /(?:^|smtp;\s*|[\s:])([245]\d\d)(?=[\s-])/i.exec(str(text)); return m ? Number(m[1]) : 0; }

/**
 * Is this refusal a full mailbox? `{ code, enhanced, text }` — any of them may be missing (enhanced and code are also
 * read out of the text). X.2.2 is always full; 552 with no enhanced code and nothing about size is RFC 5321's
 * "exceeded storage allocation"; otherwise the words decide.
 */
export function isMailboxFull({ code = 0, enhanced = '', text = '' } = {}) {
  const t = str(text), e = str(enhanced) || enhancedIn(t), c = Number(code) || replyCodeIn(t);
  if (/^[45]\.2\.2$/.test(e)) return true;
  if (SENDER_QUOTA_RE.test(t)) return false;
  if (e && /^[45]\.3\.4$/.test(e)) return false;
  if (FULL_RE.test(t)) return true;
  if (c === 552 && !e && !SIZE_RE.test(t)) return true;
  return false;
}

/**
 * An SMTP reply (RFC 5321 code + RFC 3463 enhanced status + its text) → what kind of refusal it is:
 *   'auth' | 'blocked' | 'mailbox_full' | 'recipient' | 'size' | 'temporary' | 'other'
 * Pure; also run on stored sentences and on provider diagnostics.
 */
export function classifySmtpReply({ code = 0, enhanced = '', text = '' } = {}) {
  const t = str(text).toLowerCase(), e = str(enhanced) || enhancedIn(text), c = Number(code) || replyCodeIn(text);
  if (c === 535 || c === 534 || e === '5.7.8' || e === '5.7.30' || e === '5.7.9' || e === '5.7.14' || (c === 530 && /auth/.test(t)) || /authentication (failed|unsuccessful|is not supported|disabled)|username and password not accepted|invalid (login|credentials)|application-specific password/.test(t)) return 'auth';
  if (/suspend|disabled account|account (is )?(locked|blocked)|sending (has been )?(disabled|blocked|suspended)|daily (user )?sending (quota|limit) exceeded|5\.4\.5/.test(t) || e === '5.4.5' || (e === '4.7.0' && /suspend|blocked/.test(t))) return 'blocked';
  if (isMailboxFull({ code: c, enhanced: e, text })) return 'mailbox_full';
  if (/spam|blocklist|blacklist|block ?list|reputation|policy|rejected due to|denied|not permitted to send|unsolicited/.test(t) && (c >= 500 || /^5\.7\./.test(e))) return 'blocked';
  if (/^5\.7\./.test(e)) return 'blocked';
  if (/^[45]\.3\.4$/.test(e) || (c === 552 && SIZE_RE.test(t))) return 'size';
  if (/^5\.1\.\d{1,2}$/.test(e) || /^5\.2\.1$/.test(e) || /^5\.4\.4$/.test(e) || ((c === 550 || c === 551 || c === 553) && /(user|mailbox|recipient|address).{0,30}(unknown|not found|does not exist|unavailable|invalid|disabled|rejected)|no such (user|mailbox|recipient)|undeliverable/.test(t))) return 'recipient';
  if ((c >= 400 && c < 500) || /^4\./.test(e)) return 'temporary';
  return 'other';
}

const PERMANENT_HINT = /^(permanent|hard|hardbounce|hard_bounce|bounce|failed-permanent|permanent-failure)$/i;
const TRANSIENT_HINT = /^(transient|soft|softbounce|soft_bounce|temporary|undetermined|deferred|delayed|failed-temporary)$/i;

/**
 * The verdict for one bounced recipient.
 *   input: { code, enhanced, text (diagnostic), action (DSN: failed|delayed|delivered|relayed|expanded),
 *            providerType (a provider's own label: Permanent, Transient, HardBounce, SoftBounce, blocked, …),
 *            complaint (true for a spam report) }
 * → { type, reason, suppress, retryable, retryAfterMs, mailboxFull, code, enhanced }
 * `type` is one of BOUNCE_TYPES; only 'hard' and 'complaint' suppress the address.
 */
export function classifyBounce(input = {}) {
  const text = str(input.text), enhanced = str(input.enhanced) || enhancedIn(text), code = Number(input.code) || replyCodeIn(text);
  const base = { code: code || null, enhanced: enhanced || null };
  const v = (type, reason, extra = {}) => ({ ...base, type, reason, suppress: type === 'hard' || type === 'complaint', retryable: type === 'soft', retryAfterMs: type === 'soft' ? (SOFT_RETRY_MS[reason] || SOFT_RETRY_MS.unknown) : 0, mailboxFull: reason === 'mailbox_full', ...extra });
  if (input.complaint === true) return v('complaint', 'complaint');
  const action = str(input.action).toLowerCase();
  if (/^(delivered|relayed|expanded)$/.test(action)) return v('none', 'delivered');
  if (isMailboxFull({ code, enhanced, text })) return v('soft', 'mailbox_full');
  if (action === 'delayed') return v('soft', 'temporary');
  const hint = str(input.providerType).trim();
  if (/^blocked$/i.test(hint) && !code && !enhanced && !text) return v('block', 'policy');
  const kind = classifySmtpReply({ code, enhanced, text });
  if (kind === 'auth') return v('sender', 'auth');
  if (kind === 'size') return v('sender', 'size');
  if (kind === 'blocked') return /suspend|disabled account|sending (has been )?(disabled|blocked|suspended)|daily (user )?sending|5\.4\.5/i.test(text) || enhanced === '5.4.5' ? v('sender', 'sending_blocked') : v('block', 'policy');
  if (kind === 'recipient') return v('hard', /^5\.4\.4$|^5\.1\.2$|^5\.1\.10$/.test(enhanced) ? 'bad_domain' : 'unknown_user');
  if (kind === 'temporary') return v('soft', 'temporary');
  if (/^blocked$/i.test(hint)) return v('block', 'policy');
  if (PERMANENT_HINT.test(hint)) return v('hard', 'permanent');
  if (TRANSIENT_HINT.test(hint)) return v('soft', 'temporary');
  if (action === 'failed' || code >= 500 || /^5\./.test(enhanced)) return v('hard', 'permanent');
  return v('soft', 'unknown');
}

/**
 * Delivery-status groups (RFC 3464, from mime.parseMessage `reports[].groups`) → one verdict per recipient.
 * → [{ recipient, action, status, diag, verdict }]
 */
export function classifyDsnGroups(groups = []) {
  return (groups || []).filter((g) => g.get('final-recipient') || g.get('action')).map((g) => {
    const recipient = (str(g.get('final-recipient') || g.get('original-recipient')).split(';').pop() || '').trim().toLowerCase();
    const action = str(g.get('action')).toLowerCase(), status = str(g.get('status')).trim(), diag = str(g.get('diagnostic-code'));
    return { recipient, action, status, diag, verdict: classifyBounce({ action, enhanced: /^[245]\.\d{1,3}\.\d{1,3}$/.test(status) ? status : '', text: diag }) };
  });
}

/** Collapse several per-recipient verdicts to the strongest: complaint > hard > block > sender > soft > none. */
export function strongestVerdict(verdicts = []) {
  const rank = { complaint: 6, hard: 5, block: 4, sender: 3, soft: 2, none: 1 };
  return [...verdicts].filter(Boolean).sort((a, b) => (rank[b.type] || 0) - (rank[a.type] || 0))[0] || null;
}
