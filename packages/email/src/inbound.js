import { str } from './util.js';
import { normEmail } from './address.js';
import { decodeWords } from './mime.js';
import { asksToStop as defaultAsksToStop } from './body.js';
import { classifyBounce, classifyDsnGroups, strongestVerdict, isMailboxFull } from './bounce.js';

const AUTO_SUBJECT_RE = /^\s*(automatic reply|auto(matic)?[- ]?reply|out of (the )?office|autoreply)\b/i;
const BOUNCE_SUBJECT_RE = /^(undeliver|delivery status notification|mail delivery (failed|subsystem)|returned mail|failure notice|delivery failure)/i;

/**
 * A parsed message (mime.parseMessage) → null (not ours) |
 *   { kind:'reply', email, leadId, seqId, conversationId, from, fromLead, stop, auto }
 *   { kind:'bounce', email, leadId, seqId, conversationId, from, hard, soft, blocked, reason, status, verdict }
 *   { kind:'complaint', email, leadId, seqId, conversationId, from, stop:true, feedbackType }
 * `stop` = the reply asks to be left alone. `auto` = an automatic responder (record it, change nothing).
 */
export function classifyImapMessage(msg, { mailboxAddress = '', tracked = [], asksToStop = defaultAsksToStop } = {}) {
  if (!msg?.headers) return null;
  const h = msg.headers, byId = new Map(tracked.filter((t) => t.rfcMessageId).map((t) => [t.rfcMessageId.toLowerCase(), t]));
  const idsIn = (v) => [...str(v).matchAll(/<([^<>\s]+)>/g)].map((m) => `<${m[1]}>`.toLowerCase());
  const hitByIds = (hdrs) => { for (const id of [...idsIn(hdrs.get('in-reply-to')), ...idsIn(hdrs.get('references')).reverse(), ...idsIn(hdrs.get('message-id'))]) { const t = byId.get(id); if (t) return t; } return null; };
  const from = (() => { const v = h.get('from'); const m = /<([^<>\s]+@[^<>\s]+)>/.exec(v) || /([^\s<>"',;:]+@[^\s<>"',;:]+)/.exec(v); return m ? normEmail(m[1]) || str(m[1]).toLowerCase() : ''; })();
  const report = str(msg.type?.params?.['report-type']).toLowerCase();
  const original = () => { for (const e of msg.embedded || []) { const t = hitByIds(e.headers); if (t) return t; } for (const rh of msg.reportHeaders || []) { const t = hitByIds(rh); if (t) return t; } return null; };
  const subject = decodeWords(h.get('subject'));
  if (msg.type?.type === 'multipart/report' && report === 'feedback-report') {
    const fb = (msg.reports || []).flatMap((r) => r.groups).map((g) => g.get('feedback-type')).find(Boolean) || '';
    const t = original() || hitByIds(h);
    if (!t) return null;
    return { kind: 'complaint', email: t.email, leadId: t.leadId, seqId: t.seqId || null, conversationId: t.conversationId || '', from, stop: true, auto: true, feedbackType: str(fb).toLowerCase() || 'abuse' };
  }
  const isDsn = msg.type?.type === 'multipart/report' && /delivery-status/.test(report);
  const looksBounce = isDsn || /^(mailer-daemon|postmaster)@/i.test(from) || BOUNCE_SUBJECT_RE.test(subject);
  if (looksBounce) {
    const recips = classifyDsnGroups((msg.reports || []).flatMap((r) => r.groups));
    const failed = recips.filter((r) => r.verdict.type !== 'none' && r.action !== 'delayed' && (r.action === 'failed' || /^5\./.test(r.status)));
    if (isDsn && recips.length && !failed.length) return null;
    let t = original();
    if (!t && failed.length) { const addrs = new Set(failed.map((r) => r.recipient)); const named = tracked.filter((x) => addrs.has(x.email)); t = named[named.length - 1] || null; }
    const bodyText = str(msg.text).slice(0, 4000);
    if (!t) { const low = `${subject} ${bodyText}`.toLowerCase(); const named = [...new Map(tracked.filter((x) => x.email && low.includes(x.email)).map((x) => [x.email, x])).values()]; if (named.length === 1) t = named[0]; }
    if (!t) return null;
    const verdict = failed.length ? strongestVerdict(failed.filter((r) => !r.recipient || r.recipient === t.email).map((r) => r.verdict)) || strongestVerdict(failed.map((r) => r.verdict))
      : classifyBounce({ action: 'failed', text: `${subject}\n${bodyText}` });
    return { kind: 'bounce', email: t.email, leadId: t.leadId, seqId: t.seqId || null, conversationId: t.conversationId || '', from, stop: false, auto: true, hard: verdict.type === 'hard', soft: verdict.type === 'soft', blocked: verdict.type === 'block', reason: verdict.reason, status: failed[0]?.status || verdict.enhanced || '', verdict };
  }
  const t = hitByIds(h);
  if (!t || !from || from === normEmail(mailboxAddress)) return null;
  const auto = /^(auto-replied|auto-generated|auto-notified)/i.test(str(h.get('auto-submitted')).trim()) || /^(auto_reply|auto-reply|bulk|junk)$/i.test(str(h.get('precedence')).trim()) || !!h.get('x-autoreply') || !!h.get('x-autorespond') || AUTO_SUBJECT_RE.test(subject);
  return { kind: 'reply', email: t.email, leadId: t.leadId, seqId: t.seqId || null, conversationId: t.conversationId || '', from, fromLead: from === t.email, stop: asksToStop(msg.replyText ?? msg.text), auto };
}

export const MESSAGE_CLASS_PROP = 'String 0x001A';
const isClassProp = (id) => /^string\s+0x0*1a$/i.test(str(id).trim());
export const isNdrClass = (cls) => /^REPORT\..+\.NDR$/i.test(str(cls).trim());
const isAutoSubmitted = (m) => (Array.isArray(m?.internetMessageHeaders) ? m.internetMessageHeaders : []).some((x) => str(x?.name).toLowerCase() === 'auto-submitted' && str(x?.value).trim().toLowerCase() !== 'no');

/**
 * One Graph message that arrived in an Outlook mailbox, against what we sent from it.
 *   tracked: [{ conversationId, email, leadId, seqId }]
 * → null | { kind:'reply'|'bounce', leadId, seqId, email, stop, auto, (bounce:) hard, soft, reason }
 * A bounce is matched by conversation first; failing that, by the ONE tracked address named in its preview.
 */
export function classifyGraphMessage(msg, { mailboxAddress = '', tracked = [], asksToStop = defaultAsksToStop } = {}) {
  const m = msg && typeof msg === 'object' ? msg : null; if (!m || m['@removed']) return null;
  const from = normEmail(m.from?.emailAddress?.address || m.sender?.emailAddress?.address);
  const conv = str(m.conversationId);
  const cls = str((m.singleValueExtendedProperties || []).find((p) => isClassProp(p?.id))?.value);
  const preview = `${str(m.subject)} ${str(m.bodyPreview)}`;
  const inConv = conv ? tracked.filter((t) => t.conversationId === conv) : [];
  if (isNdrClass(cls)) {
    let hit = inConv[inConv.length - 1] || null;
    if (!hit) { const low = preview.toLowerCase(); const named = [...new Map(tracked.filter((t) => t.email && low.includes(t.email)).map((t) => [t.email, t])).values()]; if (named.length === 1) hit = named[0]; }
    if (!hit) return null;
    const verdict = classifyBounce({ action: 'failed', text: preview });
    const full = isMailboxFull({ text: preview });
    return { kind: 'bounce', leadId: hit.leadId, seqId: hit.seqId || null, email: hit.email, stop: false, auto: true, hard: !full && verdict.type === 'hard', soft: full || verdict.type === 'soft', blocked: verdict.type === 'block', reason: full ? 'mailbox_full' : verdict.reason, verdict };
  }
  if (!inConv.length || !from || from === normEmail(mailboxAddress)) return null;
  const hit = inConv.find((t) => t.email === from) || inConv[inConv.length - 1];
  return { kind: 'reply', leadId: hit.leadId, seqId: hit.seqId || null, email: hit.email, fromLead: hit.email === from, from, stop: asksToStop(m.bodyPreview), auto: isAutoSubmitted(m) || AUTO_SUBJECT_RE.test(str(m.subject)) };
}
