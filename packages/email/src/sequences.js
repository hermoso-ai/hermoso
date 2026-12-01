import crypto from 'node:crypto';
import { str, fail, DAY_MS } from './util.js';
import { normEmail } from './address.js';
import { EMAIL_LIMITS, EMAIL_PROVIDERS, EMAIL_CLAIM_STALE_MS, isEmailProvider } from './limits.js';
import { sanitizeEmailHtml, htmlToText, textToHtml, renderMergeHtml } from './html.js';
import { OPT_OUT_DEFAULT, withOptOut, withOptOutHtml } from './body.js';
import { mergeFieldsUsed, malformedMerge, renderMerge, leadMergeValues } from './merge.js';
import { normWindow, nextSendTime, inWindow, windowFor, validTimeZone } from './window.js';
import { LEAD_BLOCKED, findLead } from './leads.js';
import { normCompanyRules, companyTurnHolder, companyDomainOf, NO_ENROL_LABELS, LABEL_TEXT } from './replies.js';
import { warmupCap } from './brake.js';
import { safeFileName } from './mime.js';

export const MSG_CHANNELS = Object.freeze(['sms', 'whatsapp', 'instagram', 'facebook', 'imessage', 'rcs', 'telegram', 'line', 'x', 'bluesky', 'slack']);
export const MSG_TEXT_MAX = Object.freeze({ sms: 1600, whatsapp: 4096, instagram: 1000, facebook: 2000, imessage: 10000, rcs: 1600, telegram: 4096, line: 5000, x: 10000, bluesky: 1000, slack: 4000 });
const MSG_LABEL = Object.freeze({ sms: 'text', whatsapp: 'WhatsApp', instagram: 'Instagram DM', facebook: 'Messenger', imessage: 'iMessage', rcs: 'RCS', telegram: 'Telegram', line: 'LINE', x: 'X DM', bluesky: 'Bluesky DM', slack: 'Slack DM' });
const MSG_ALIASES = Object.freeze({ messenger: 'facebook', text: 'sms', twitter: 'x', tg: 'telegram' });
export const msgLabel = (c) => MSG_LABEL[c] || c;
const isMsg = (c) => MSG_CHANNELS.includes(c);

function waitOf(s, n, label) {
  const waitRaw = s.waitDays ?? s.wait_days ?? (n === 0 ? 0 : undefined), wait = Number(waitRaw);
  if (n === 0) { if (waitRaw != null && wait !== 0) return fail('Step 1 is sent when a lead is enrolled, so its waitDays is 0. The wait belongs on the steps after it.'); return { ok: true, wait: 0 }; }
  if (!Number.isInteger(wait) || wait < 1 || wait > EMAIL_LIMITS.waitDaysMax) return fail(`${label} needs waitDays: a whole number of days after the step before it, from 1 to ${EMAIL_LIMITS.waitDaysMax}.`);
  return { ok: true, wait };
}
export function normMessageStep(s, n, chan) {
  const label = `Step ${n + 1} (${MSG_LABEL[chan]})`;
  const text = str(s.text ?? s.body).replace(/\r\n?/g, '\n').trim();
  let template = null;
  if (chan === 'whatsapp' && s.template != null && s.template !== '') {
    const t = typeof s.template === 'string' ? { name: s.template } : (s.template && typeof s.template === 'object' ? s.template : {});
    const name = str(t.name).trim();
    if (!/^[a-z0-9_]{1,512}$/.test(name)) return fail(`${label}: template.name is the approved WhatsApp template's name (lower-case letters, digits and underscores).`);
    const language = str(t.language).trim();
    if (language && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) return fail(`${label}: template.language is a code like en or en_US.`);
    const variables = (Array.isArray(t.variables) ? t.variables : []).map((v) => str(v).trim());
    if (variables.length > 20) return fail(`${label}: a template takes at most 20 variables here.`);
    for (const v of variables) { const b = malformedMerge(v); if (b) return fail(`${label} has a template variable with a merge field that is not written correctly: "${b}".`); }
    template = { name, ...(language ? { language } : {}), variables };
  } else if (s.template != null && s.template !== '' && chan !== 'whatsapp') return fail(`${label}: only a WhatsApp step takes a template.`);
  if (!text && !template) return fail(chan === 'whatsapp' ? `${label} needs its text, or an approved template (WhatsApp delivers only a template outside 24 hours of the person's last message), or both.` : `${label} needs its text.`);
  if (text.length > MSG_TEXT_MAX[chan]) return fail(`${label}: the text is ${text.length} characters; one ${MSG_LABEL[chan]} message carries at most ${MSG_TEXT_MAX[chan]}.`);
  const badT = malformedMerge(text); if (badT) return fail(`${label} has a merge field that is not written correctly: "${badT}". Write it like {{first_name}}.`);
  const W = waitOf(s, n, label); if (!W.ok) return W;
  const fromRaw = str(s.from ?? '').trim();
  let from = '';
  if (chan === 'sms' && fromRaw) { from = '+' + fromRaw.replace(/\D/g, ''); if (!/^\+\d{8,15}$/.test(from)) return fail(`${label}: from is your own number the text is sent from, e.g. +14155550123.`); }
  if (chan === 'whatsapp' && fromRaw) { from = fromRaw.replace(/\D/g, ''); if (!/^\d{5,25}$/.test(from)) return fail(`${label}: from is the WhatsApp phone number id the message is sent from.`); }
  if (chan === 'imessage' && fromRaw) { from = /^[+\d][\d\s().-]{7,}$/.test(fromRaw) ? '+' + fromRaw.replace(/\D/g, '') : fromRaw.slice(0, 100); if (from.startsWith('+') && !/^\+\d{8,15}$/.test(from)) return fail(`${label}: from is your iMessage line, e.g. +14155550123.`); }
  if (['rcs', 'telegram', 'line', 'x', 'bluesky', 'slack'].includes(chan) && fromRaw) return fail(`${label}: this step is sent from your one connected ${MSG_LABEL[chan].replace(/ DM$/, '')} account and takes no from.`);
  const account = (chan === 'instagram' || chan === 'facebook') ? str(s.account ?? '').trim().replace(/\D/g, '') : '';
  return { ok: true, step: { channel: chan, subject: '', body: text, waitDays: W.wait, format: 'text', ...(from ? { from } : {}), ...(account ? { account } : {}), ...(template ? { template } : {}) } };
}

export const SEQ_STATUSES = Object.freeze(['active', 'paused']);
export const ENROLL_STATUSES = Object.freeze(['active', 'held', 'replied', 'bounced', 'unsubscribed', 'stopped', 'finished']);
export const MAILBOXES_PER_SEQUENCE = 10;
const newId = (p, rand) => `${p}_${str(rand) || crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
const mbKeyOf = (m) => `${str(m?.provider)}:${str(m?.account)}`;

/** A step's attachments as given: links, or { url, name }. Only http(s) links (a file is fetched when the step is sent). */
export function normStepAttachments(raw, label = 'The email') {
  if (raw == null || raw === '') return { ok: true, list: [] };
  const arr = Array.isArray(raw) ? raw : [raw];
  if (arr.length > EMAIL_LIMITS.attachmentsPerMessage) return fail(`${label} has ${arr.length} attachments and an email takes at most ${EMAIL_LIMITS.attachmentsPerMessage}.`);
  const list = [], seen = new Set();
  for (const a of arr) {
    const url = str(typeof a === 'string' ? a : a?.url).trim();
    if (!url) continue;
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return fail(`${label}: each attachment is a link to a file (https://…).`);
    if (seen.has(url)) continue;
    seen.add(url);
    const name = typeof a === 'object' && a ? safeFileName(a.name, '') : '';
    list.push({ url, ...(name ? { name } : {}) });
  }
  return { ok: true, list };
}

export const SEQ_RAMP_DEFAULT = Object.freeze({ start: 10, days: 21 });
export const SEQ_RAMP_LIMITS = Object.freeze({ startMin: 1, daysMin: 7, daysMax: 42 });
export function normSequenceRamp(v, prev, now = Date.now()) {
  if (v === undefined) return { ok: true, ramp: prev && prev.on ? prev : null };
  if (v == null || v === false || (typeof v === 'object' && v.on === false)) return { ok: true, ramp: null };
  const o = v === true ? {} : v;
  if (typeof o !== 'object' || Array.isArray(o)) return fail('ramp is { start, days } (start slow and build up to the daily number), or false to send the full number from the first day.');
  const start = Number(o.start ?? prev?.start ?? SEQ_RAMP_DEFAULT.start), days = Number(o.days ?? prev?.days ?? SEQ_RAMP_DEFAULT.days);
  if (!Number.isInteger(start) || start < SEQ_RAMP_LIMITS.startMin || start > EMAIL_LIMITS.sequenceDailyMax) return fail(`ramp.start is how many emails the sequence sends on its first day: a whole number from ${SEQ_RAMP_LIMITS.startMin} to ${EMAIL_LIMITS.sequenceDailyMax}.`);
  if (!Number.isInteger(days) || days < SEQ_RAMP_LIMITS.daysMin || days > SEQ_RAMP_LIMITS.daysMax) return fail(`ramp.days is how long the build-up lasts: a whole number of days from ${SEQ_RAMP_LIMITS.daysMin} to ${SEQ_RAMP_LIMITS.daysMax}.`);
  const since = o.restart === true || !(prev && prev.on) ? now : (Number(prev.since) || now);
  return { ok: true, ramp: { on: true, start, days, since } };
}
/** Today's pace for a sequence: its daily number, or less while it builds up. → { pace, full, ramping, day, of, fullAt } */
export function sequencePace(seq, now = Date.now()) {
  const full = Math.max(1, Number(seq?.dailyCap) || EMAIL_LIMITS.dailyCapDefault);
  const w = warmupCap(full, seq?.ramp?.on === true ? seq.ramp : null, now);
  return { pace: w.cap, full, ramping: w.ramping, ...(w.ramping ? { day: w.day, of: w.of, fullAt: w.fullAt } : {}) };
}
/** How many messages a sequence sent in the last 24 hours, read off its enrolments. */
export function sequenceSentToday(seq, now = Date.now()) {
  let n = 0;
  for (const e of Object.values(seq?.enrollments || {})) for (const x of (Array.isArray(e.sent) ? e.sent : [])) if (Number(x.at) > now - DAY_MS && Number(x.at) <= now + 60_000) n++;
  return n;
}
/** The moment a sequence that has used today's pace may send again (its oldest send of the last 24 hours, plus a day). */
export function sequencePaceFreeAt(seq, now = Date.now()) {
  let first = Infinity;
  for (const e of Object.values(seq?.enrollments || {})) for (const x of (Array.isArray(e.sent) ? e.sent : [])) if (Number(x.at) > now - DAY_MS && Number(x.at) < first) first = Number(x.at);
  return Number.isFinite(first) ? first + DAY_MS : now + 3600_000;
}
export const sequenceFields = (seq) => mergeFieldsUsed(...(seq?.steps || []).flatMap((s) => [s.subject, s.body, ...(s.template?.variables || [])]));

/**
 * Validate a create or an edit. → { ok, sequence } with enrolments carried over from `prev`. Step 1 (the first EMAIL
 * step) needs a subject. Nothing outside a documented range is clamped: it is refused with the range.
 */
export function validateSequence(input, { prev = null, now = Date.now(), rand = '', fallbackTimeZone = 'UTC' } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const name = str(i.name ?? prev?.name).replace(/\s+/g, ' ').trim();
  if (!name) return fail('A sequence needs a name.');
  if (name.length > 80) return fail(`The sequence name is ${name.length} characters; the limit is 80.`);
  const rawBoxes = Array.isArray(i.mailboxes) && i.mailboxes.length ? i.mailboxes : (i.mailbox != null ? [i.mailbox] : (Array.isArray(prev?.mailboxes) && prev.mailboxes.length ? prev.mailboxes : (prev?.mailbox ? [prev.mailbox] : [])));
  if (rawBoxes.length > MAILBOXES_PER_SEQUENCE) return fail(`A sequence sends from at most ${MAILBOXES_PER_SEQUENCE} mailboxes; this one names ${rawBoxes.length}.`);
  const boxes = [], seenBox = new Set();
  for (const mb of rawBoxes) {
    const provider = str(mb?.provider).toLowerCase();
    if (!isEmailProvider(provider) || !str(mb?.account).trim()) return fail('A sequence needs the mailbox it sends from: mailbox { provider, account } (or mailboxes: [several], sent from in turn).');
    const box = { provider, account: str(mb.account).trim(), address: normEmail(mb.address) || (prev?.mailboxes || [prev?.mailbox]).find((x) => x && mbKeyOf(x) === mbKeyOf({ provider, account: mb.account }))?.address || '' };
    if (seenBox.has(mbKeyOf(box))) continue;
    seenBox.add(mbKeyOf(box)); boxes.push(box);
  }
  const rawSteps = i.steps ?? prev?.steps;
  const hasEmail = Array.isArray(rawSteps) && rawSteps.some((x) => { const c = str(x?.channel).trim().toLowerCase(); return !isMsg(MSG_ALIASES[c] || c); });
  if (!boxes.length && hasEmail) return fail('A sequence with an email step needs the mailbox it sends from: mailbox { provider, account } (or mailboxes: [several]). A sequence of only message steps needs none.');
  const subjMax = boxes.length ? Math.min(...boxes.map((b) => EMAIL_LIMITS.subjectChars[b.provider])) : 998;
  const subjWho = boxes.find((b) => EMAIL_LIMITS.subjectChars[b.provider] === subjMax) || { provider: 'smtp' };
  if (!Array.isArray(rawSteps) || !rawSteps.length) return fail('A sequence needs at least one step: steps [{ subject, body }, { waitDays, body }, …].');
  if (rawSteps.length > EMAIL_LIMITS.stepsPerSequence) return fail(`A sequence holds at most ${EMAIL_LIMITS.stepsPerSequence} steps; this one has ${rawSteps.length}.`);
  const steps = [];
  const checkText = (label, subject, body, first) => {
    if (first && !subject) return fail('Step 1 needs a subject. A later step may leave it out to be sent as a reply in the same thread.');
    if (/[\r\n]/.test(subject)) return fail(`${label}: the subject cannot contain a line break.`);
    if ([...subject].length > subjMax) return fail(`${label}: the subject is ${[...subject].length} characters and ${EMAIL_PROVIDERS[subjWho.provider].label} takes at most ${subjMax}.`);
    if (!body.trim()) return fail(`${label} needs a body.`);
    if (body.length > EMAIL_LIMITS.bodyChars) return fail(`${label}: the body is ${body.length} characters; the limit is ${EMAIL_LIMITS.bodyChars}.`);
    const bad = malformedMerge(subject) || malformedMerge(body);
    if (bad) return fail(`${label} has a merge field that is not written correctly: "${bad}". Write it like {{first_name}}.`);
    return null;
  };
  for (let n = 0; n < rawSteps.length; n++) {
    const s = rawSteps[n] && typeof rawSteps[n] === 'object' ? rawSteps[n] : {};
    const chan0 = str(s.channel).trim().toLowerCase(); const chan = MSG_ALIASES[chan0] || chan0;
    if (chan && chan !== 'email' && !isMsg(chan)) return fail(`Step ${n + 1}: channel is one of email, ${MSG_CHANNELS.join(', ')}.`);
    if (isMsg(chan)) { const M = normMessageStep(s, n, chan); if (!M.ok) return M; steps.push(M.step); continue; }
    const firstEmail = !steps.some((x) => !isMsg(x.channel));
    const isHtml = s.html != null && str(s.html).trim() !== '';
    const subject = str(s.subject).trim(), body = isHtml ? sanitizeEmailHtml(s.html) : str(s.body).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    const label = `Step ${n + 1}`;
    if (firstEmail && n > 0 && !subject) return fail(`${label} is the sequence's first email, so it needs a subject (a message step before it does not start an email thread).`);
    const bad = checkText(label, subject, body, n === 0 || firstEmail); if (bad) return bad;
    const W = waitOf(s, n, label); if (!W.ok) return W;
    const format = isHtml ? 'html' : (s.format == null ? 'markdown' : str(s.format).toLowerCase());
    if (format !== 'markdown' && format !== 'text' && format !== 'html') return fail(`${label}: format is "markdown" or "text" (or pass the words as html).`);
    const rawV = Array.isArray(s.variants) ? s.variants : [];
    if (rawV.length > 3) return fail(`${label}: a step carries at most 3 variants beside itself (4 versions in all).`);
    const variants = [];
    for (let v = 0; v < rawV.length; v++) {
      const x = rawV[v] && typeof rawV[v] === 'object' ? rawV[v] : {};
      const vs = str(x.subject).trim() || subject, vb = format === 'html' ? sanitizeEmailHtml(x.html ?? x.body) : str(x.body).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
      if (!subject && str(x.subject).trim()) return fail(`${label} is a reply in the same thread, so its variants have no subject either.`);
      const vbad = checkText(`${label} variant ${'BCD'[v]}`, vs, vb, n === 0); if (vbad) return vbad;
      variants.push({ ...(vs !== subject ? { subject: vs } : {}), body: vb });
    }
    const A = normStepAttachments(s.attachments, label); if (!A.ok) return A;
    steps.push({ subject, body, waitDays: W.wait, format, ...(variants.length ? { variants } : {}), ...(A.list.length ? { attachments: A.list } : {}) });
  }
  const Wd = normWindow(i.window ?? prev?.window, { fallbackTimeZone }); if (!Wd.ok) return Wd;
  const capRaw = i.dailyCap ?? prev?.dailyCap ?? EMAIL_LIMITS.dailyCapDefault, dailyCap = Number(capRaw);
  if (!Number.isInteger(dailyCap) || dailyCap < 1 || dailyCap > EMAIL_LIMITS.sequenceDailyMax) return fail(`dailyCap is how many emails this sequence sends in 24 hours, across its mailboxes: a whole number from 1 to ${EMAIL_LIMITS.sequenceDailyMax} (default ${EMAIL_LIMITS.dailyCapDefault}).`);
  const R = normSequenceRamp(i.ramp, prev?.ramp, now); if (!R.ok) return R;
  const optOutLine = str(i.optOutLine ?? prev?.optOutLine ?? OPT_OUT_DEFAULT).replace(/\s+/g, ' ').trim();
  if (!optOutLine) return fail('Every sequence message ends with one line that tells the reader how to opt out. It can be reworded, not removed.');
  if (optOutLine.length > 300) return fail(`The opt-out line is ${optOutLine.length} characters; keep it to one line of at most 300.`);
  const status = str(i.status ?? prev?.status ?? 'active').toLowerCase();
  if (!SEQ_STATUSES.includes(status)) return fail('status is "active" or "paused".');
  const review = (i.review ?? prev?.review) === true;
  const CR = normCompanyRules(i, prev, { isNew: !prev }); if (!CR.ok) return CR;
  const OR = i.onReply !== undefined ? normOnReply(i.onReply, { sequenceIds: i.sequenceIds || [], selfId: prev?.id || '' }) : { ok: true, onReply: prev?.onReply || null };
  if (!OR.ok) return OR;
  const enrollments = prev?.enrollments && typeof prev.enrollments === 'object' ? prev.enrollments : {};
  if (prev && steps.length < prev.steps.length && Object.values(enrollments).some((e) => (e.status === 'active' || e.status === 'held') && e.step >= steps.length)) return fail('Leads are already waiting on a step this edit removes. Stop those leads or keep the step.');
  const keep = new Set(boxes.map(mbKeyOf));
  const stranded = Object.values(enrollments).filter((e) => (e.status === 'active' || e.status === 'held') && (e.sent || []).some((x) => !isMsg(x.channel)) && (e.mailbox || prev?.mailbox) && !keep.has(e.mailbox ? mbKeyOf(e.mailbox) : mbKeyOf(prev?.mailbox)));
  if (prev && stranded.length) return fail(`${stranded.length} lead${stranded.length === 1 ? ' is' : 's are'} part-way through this sequence on a mailbox this edit removes, and a follow-up has to come from the mailbox that sent the first message. Keep that mailbox, or stop those leads first.`);
  return { ok: true, sequence: { id: prev?.id || newId('seq', rand), name, mailbox: boxes[0] || null, mailboxes: boxes, steps, window: Wd.window, dailyCap, ...(R.ramp ? { ramp: R.ramp } : {}), optOutLine, status, ...(review ? { review: true } : {}), ...(CR.rules ? { companyRules: CR.rules } : {}), ...(OR.onReply ? { onReply: OR.onReply } : {}), createdAt: prev?.createdAt || now, updatedAt: now, enrollments } };
}

/**
 * Enrol leads. A lead is skipped, with the reason, when it is blocked (unsubscribed / bounced / do not contact), already
 * replied, already in this sequence, labelled not-to-enrol, contacted inside the company-rule window, at a company that
 * already replied, or missing a field a step uses. `suppressed(email)` (optional, sync) also skips.
 */
export function enrollLeads(seq, leadMap, refs, now = Date.now(), { afterReply = false, mailbox = null, contacted = null, suppressed = null } = {}) {
  const enrollments = { ...(seq.enrollments || {}) };
  const enrolled = [], skipped = [];
  const need = sequenceFields(seq);
  for (const ref of Array.isArray(refs) ? refs : []) {
    const l = findLead(leadMap, ref);
    if (!l) { skipped.push({ lead: str(ref).slice(0, 80), why: 'not on the lead list (add it first)' }); continue; }
    const who = l.email || l.name || l.id;
    if (LEAD_BLOCKED.has(l.status)) { skipped.push({ lead: who, why: `marked ${l.status.replace(/_/g, ' ')}, so nothing is sent to this address` }); continue; }
    if (suppressed && l.email && suppressed(l.email)) { skipped.push({ lead: who, why: 'on the suppression list' }); continue; }
    if (l.status === 'replied' && !afterReply) { skipped.push({ lead: who, why: 'already replied, so a sequence does not write to them again' }); continue; }
    if (enrollments[l.id]) { skipped.push({ lead: who, why: `already in this sequence (${enrollments[l.id].status})` }); continue; }
    if (l.label?.v && NO_ENROL_LABELS.has(l.label.v)) { skipped.push({ lead: who, why: `their reply was labelled "${LABEL_TEXT[l.label.v]}", so they are not enrolled again` }); continue; }
    const cr = seq.companyRules || null, last = contacted && cr?.skipContactedDays > 0 ? Number(contacted.get(l.email)) || 0 : 0;
    if (last && now - last < cr.skipContactedDays * DAY_MS && !afterReply) { skipped.push({ lead: who, why: `already emailed on ${new Date(last).toISOString().slice(0, 10)}, inside this sequence's ${cr.skipContactedDays}-day window` }); continue; }
    const dom = cr?.stopCompanyOnReply ? companyDomainOf(l) : '';
    const answered = dom ? Object.values(enrollments).find((e) => e.status === 'replied' && e.leadId !== l.id && companyDomainOf(leadMap?.[e.leadId] || { email: e.email }) === dom) : null;
    if (answered && !afterReply) { skipped.push({ lead: who, why: `${answered.email} at ${dom} already replied to this sequence` }); continue; }
    const vals = leadMergeValues(l), missing = need.filter((f) => !vals[f]);
    if (missing.length) { skipped.push({ lead: who, why: `no value for ${missing.map((f) => `{{${f}}}`).join(', ')}, which this sequence uses` }); continue; }
    const tz = seq.window?.leadTimeZone && l.timeZone && validTimeZone(l.timeZone) ? l.timeZone : '';
    const e0 = { leadId: l.id, email: l.email, step: 0, status: 'active', enrolledAt: now, sent: [], ...(tz ? { tz } : {}), ...(afterReply ? { afterReply: true } : {}), ...(mailbox ? { mailbox } : {}) };
    enrollments[l.id] = { ...e0, nextAt: nextSendTime(now, windowFor(seq, e0)) };
    enrolled.push(l.email || l.id);
  }
  return { sequence: { ...seq, enrollments, updatedAt: now }, enrolled, skipped };
}
/** Stop one lead in one sequence. `status` is why it stopped; a finished or already-stopped lead is left as it is. */
export function stopEnrollment(seq, leadId, status, now = Date.now(), detail = {}) {
  const e = seq?.enrollments?.[leadId];
  if (!e) return { sequence: seq, changed: false };
  if (!(e.status === 'active' || e.status === 'held')) return { sequence: seq, changed: false, already: e.status };
  const next = { ...e, status, stoppedAt: now, nextAt: null, ...detail }; delete next.claim;
  return { sequence: { ...seq, enrollments: { ...seq.enrollments, [leadId]: next }, updatedAt: now }, changed: true };
}
/** The idempotency key of ONE step for ONE lead. A second send under the same key is the thing that must not happen. */
export const stepKey = (seqId, leadId, step) => `${seqId}:${leadId}:${step}`;

/** Which version of a step a lead gets: the same one every time (a hash of the lead and the step). */
export function variantIndex(leadId, step, n) {
  if (!(n > 1)) return 0;
  let h = 2166136261; const k = `${str(leadId)}:${Number(step) || 0}`;
  for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % n;
}

/**
 * What a run should do with one enrolment right now:
 *   { action:'wait' } · { action:'send', … } · { action:'draft', … } (review before send) ·
 *   { action:'resolve', claim } (a claim nobody resolved: ask, never re-send) · { action:'hold', why } ·
 *   { action:'stop', status } · { action:'company_wait', holder, domain }
 */
export function enrollmentAction(seq, enr, lead, now = Date.now(), { leads = null } = {}) {
  if (!enr || enr.status !== 'active') return { action: 'wait' };
  if (!lead) return { action: 'stop', status: 'stopped', why: 'the lead was removed from the list' };
  if (LEAD_BLOCKED.has(lead.status)) return { action: 'stop', status: lead.status === 'do_not_contact' ? 'stopped' : lead.status, why: `the lead is marked ${lead.status.replace(/_/g, ' ')}` };
  if (lead.status === 'replied' && !enr.afterReply) return { action: 'stop', status: 'replied', why: 'the lead replied' };
  if (enr.claim) return (now - (Number(enr.claim.at) || 0) >= EMAIL_CLAIM_STALE_MS) ? { action: 'resolve', claim: enr.claim } : { action: 'wait' };
  if (enr.step >= seq.steps.length) return { action: 'stop', status: 'finished' };
  if (seq.status !== 'active') return { action: 'wait' };
  if (!(Number(enr.nextAt) > 0) || enr.nextAt > now) return { action: 'wait' };
  const W = windowFor(seq, enr);
  if (!inWindow(now, W)) return { action: 'wait', until: nextSendTime(now, W) };
  const holder = companyTurnHolder(seq, enr, leads && typeof leads === 'object' ? leads : { [lead.id]: lead });
  if (holder) return { action: 'company_wait', holder: { leadId: holder.leadId, email: holder.email, nextAt: holder.nextAt || null }, domain: companyDomainOf(lead) };
  const step = seq.steps[enr.step];
  if (isMsg(step.channel)) {
    const T = step.body ? renderMerge(step.body, lead) : { ok: true, text: '' };
    const V = (step.template?.variables || []).map((v) => renderMerge(v, lead));
    const miss = [...new Set([...(T.ok ? [] : T.missing), ...V.flatMap((x) => (x.ok ? [] : x.missing))])];
    if (miss.length) return { action: 'hold', why: `no value for ${miss.map((f) => `{{${f}}}`).join(', ')} on this lead, so step ${enr.step + 1} was not sent` };
    const rvS = enr.review && enr.review.step === enr.step ? enr.review : null;
    const extra = { ...(step.from ? { from: step.from } : {}), ...(step.account ? { account: step.account } : {}), ...(step.template ? { template: { name: step.template.name, ...(step.template.language ? { language: step.template.language } : {}), variables: V.map((x) => x.text) } } : {}) };
    const base = { channel: step.channel, step: enr.step, threaded: false, subject: '', format: 'text', variant: 0, ...extra };
    if (seq.review && rvS?.status === 'approved') return { action: 'send', ...base, body: rvS.body, reviewed: true };
    if (seq.review && rvS) return { action: 'wait', review: rvS.status };
    if (seq.review) return { action: 'draft', ...base, body: T.text };
    return { action: 'send', ...base, body: T.text };
  }
  const threaded = enr.step > 0 && !step.subject;
  const rv = enr.review && enr.review.step === enr.step ? enr.review : null;
  const files = Array.isArray(step.attachments) && step.attachments.length ? { attachments: step.attachments } : {};
  if (seq.review && rv?.status === 'approved') return { action: 'send', step: enr.step, threaded, subject: threaded ? '' : rv.subject, body: rv.body, format: rv.format || step.format, variant: rv.variant || 0, reviewed: true, ...(Array.isArray(rv.attachments) ? (rv.attachments.length ? { attachments: rv.attachments } : {}) : files) };
  if (seq.review && rv) return { action: 'wait', review: rv.status };
  const nv = 1 + (Array.isArray(step.variants) ? step.variants.length : 0);
  const variant = variantIndex(enr.leadId, enr.step, nv);
  const words = variant ? { subject: step.variants[variant - 1].subject || step.subject, body: step.variants[variant - 1].body } : step;
  const subjTpl = threaded ? '' : words.subject;
  const S = subjTpl ? renderMerge(subjTpl, lead) : { ok: true, text: '' };
  const html = step.format === 'html';
  const B = html ? renderMergeHtml(words.body, leadMergeValues(lead)) : renderMerge(words.body, lead);
  const missing = [...new Set([...(S.ok ? [] : S.missing), ...(B.ok ? [] : B.missing)])];
  if (missing.length) return { action: 'hold', why: `no value for ${missing.map((f) => `{{${f}}}`).join(', ')} on this lead, so step ${enr.step + 1} was not sent` };
  const finalBody = html ? withOptOutHtml(B.text, seq.optOutLine) : withOptOut(B.text, seq.optOutLine);
  if (seq.review) return { action: 'draft', step: enr.step, threaded, subject: S.text, body: finalBody, format: step.format, variant, ...files };
  return { action: 'send', step: enr.step, threaded, subject: S.text, body: finalBody, format: step.format, variant, ...files };
}
/** Park a due step as a draft for review (the words already rendered, the opt-out line included). */
export function draftStep(seq, leadId, act, now = Date.now(), extra = {}) {
  const e = seq.enrollments[leadId];
  const review = { id: `dr_${str(seq.id).slice(-8)}_${leadId.slice(-8)}_${act.step}`, step: act.step, status: 'pending', subject: act.subject, body: act.body, format: act.format, variant: act.variant || 0, threaded: !!act.threaded, ...(act.channel ? { channel: act.channel } : {}), at: now, ...(Array.isArray(act.attachments) && act.attachments.length ? { attachments: act.attachments } : {}), ...extra };
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: { ...e, review } }, updatedAt: now };
}
/** A reviewer's answer to a draft: 'approve' (with optional edited words), 'skip' this step, or 'stop' the lead. */
export function reviewDraft(seq, leadId, decision, now = Date.now(), { subject, body, html } = {}) {
  const e = seq?.enrollments?.[leadId]; const rv = e?.review;
  if (!e || !rv || rv.status !== 'pending' || rv.step !== e.step || e.status !== 'active') return { ok: false, error: 'That draft is not waiting for review any more.' };
  if (decision === 'approve') {
    const next = { ...rv, status: 'approved', approvedAt: now };
    if (subject != null && !rv.threaded) { const s = str(subject).trim(); if (!s || /[\r\n]/.test(s)) return { ok: false, error: 'An edited subject needs words and no line break.' }; next.subject = s; }
    if (html != null && str(html).trim()) { const h = sanitizeEmailHtml(html); if (!htmlToText(h).trim()) return { ok: false, error: 'An edited body needs words.' }; if (h.length > EMAIL_LIMITS.bodyChars) return { ok: false, error: `The body is ${h.length} characters; the limit is ${EMAIL_LIMITS.bodyChars}.` }; next.body = withOptOutHtml(h, seq.optOutLine); next.format = 'html'; next.edited = true; }
    else if (body != null) { const b = str(body).replace(/\r\n?/g, '\n').replace(/\s+$/, ''); if (!b.trim()) return { ok: false, error: 'An edited body needs words.' }; if (b.length > EMAIL_LIMITS.bodyChars) return { ok: false, error: `The body is ${b.length} characters; the limit is ${EMAIL_LIMITS.bodyChars}.` }; next.body = isMsg(rv.channel) ? b : rv.format === 'html' ? withOptOutHtml(textToHtml(b), seq.optOutLine) : withOptOut(b, seq.optOutLine); next.edited = true; }
    return { ok: true, sequence: { ...seq, enrollments: { ...seq.enrollments, [leadId]: { ...e, review: next, nextAt: Math.min(Number(e.nextAt) || now, now) } }, updatedAt: now } };
  }
  if (decision === 'skip') {
    const nextStep = e.step + 1, done = nextStep >= seq.steps.length;
    const n = { ...e, step: nextStep, status: done ? 'finished' : 'active', nextAt: done ? null : nextSendTime(now + seq.steps[nextStep].waitDays * DAY_MS, windowFor(seq, e)), skipped: [...(e.skipped || []), rv.step], ...(done ? { finishedAt: now } : {}) };
    delete n.review;
    return { ok: true, sequence: { ...seq, enrollments: { ...seq.enrollments, [leadId]: n }, updatedAt: now } };
  }
  if (decision === 'stop') { const r = stopEnrollment(seq, leadId, 'stopped', now, { stopWhy: 'stopped at review' }); return { ok: true, sequence: r.sequence }; }
  return { ok: false, error: 'decision is "approve", "skip" (this email is not sent and the person carries on with the rest) or "stop" (remove the person from the sequence).' };
}
/** Write the claim BEFORE the provider is called. */
export function claimStep(seq, leadId, now = Date.now(), extra = {}) {
  const e = seq.enrollments[leadId];
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: { ...e, claim: { key: stepKey(seq.id, leadId, e.step), step: e.step, at: now, ...extra } } } };
}
/** The send landed: record its ids, clear the claim, move to the next step or finish. */
export function recordStepSent(seq, leadId, ids = {}, now = Date.now()) {
  const e = seq.enrollments[leadId];
  const sent = [...(e.sent || []), { step: e.step, at: now, ...ids }];
  const nextStep = e.step + 1, done = nextStep >= seq.steps.length;
  const next = { ...e, sent, step: nextStep, status: done ? 'finished' : 'active', nextAt: done ? null : nextSendTime(now + seq.steps[nextStep].waitDays * DAY_MS, windowFor(seq, e)), ...(done ? { finishedAt: now } : {}), ...(!e.mailbox && ids.mailbox ? { mailbox: ids.mailbox } : {}) };
  delete next.claim; delete next.holdWhy; delete next.review; delete next.lastError;
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: next }, updatedAt: now };
}
/** Drop a claim without recording anything (the step was not attempted, or provably did not go). */
export function releaseClaim(seq, leadId) {
  const e = seq?.enrollments?.[leadId]; if (!e?.claim) return seq;
  const n = { ...e }; delete n.claim;
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: n } };
}
/** Skip the current step (the person opted out of its channel): not sent, recorded with why, the rest goes on. */
export function skipStep(seq, leadId, why, now = Date.now()) {
  const e = seq?.enrollments?.[leadId]; if (!e) return seq;
  const nextStep = e.step + 1, done = nextStep >= seq.steps.length;
  const n = { ...e, step: nextStep, status: done ? 'finished' : 'active', nextAt: done ? null : nextSendTime(now + seq.steps[nextStep].waitDays * DAY_MS, windowFor(seq, e)), skipped: [...(e.skipped || []), e.step], lastSkipWhy: str(why).slice(0, 300), ...(done ? { finishedAt: now } : {}) };
  delete n.claim; delete n.review; delete n.holdWhy; delete n.lastError;
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: n }, updatedAt: now };
}
/** The send did not happen: drop the claim; with retryAt the lead waits and tries again, otherwise it is held with the reason. */
export function recordStepFailed(seq, leadId, why, now = Date.now(), { retryAt = null } = {}) {
  const e = seq.enrollments[leadId];
  const next = retryAt ? { ...e, nextAt: retryAt, lastError: str(why).slice(0, 300) } : { ...e, status: 'held', holdWhy: str(why).slice(0, 300), heldAt: now };
  delete next.claim;
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: next }, updatedAt: now };
}
/** A claim nobody could resolve: the lead is held and the sequence says, in words, that it cannot tell. */
export function recordStepUnknown(seq, leadId, now = Date.now()) {
  const e = seq.enrollments[leadId];
  const st = e.claim?.step ?? e.step;
  const next = { ...e, status: 'held', heldAt: now, unknownStep: st, holdWhy: `Step ${st + 1} was started and its result was never recorded, so it may or may not have been sent. Check the mailbox's Sent folder, then stop this lead or enrol it again. It is not re-sent automatically.` };
  delete next.claim;
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: next }, updatedAt: now };
}
/**
 * A sent step SOFT-bounced (a full mailbox, a temporary refusal): the lead is NOT stopped or suppressed; its next step
 * waits at least until `until` so the sequence does not pile follow-ups onto a mailbox that cannot take them.
 */
export function deferEnrollment(seq, leadId, until, why, now = Date.now()) {
  const e = seq?.enrollments?.[leadId]; if (!e || e.status !== 'active') return seq;
  const at = Math.max(Number(e.nextAt) || 0, Number(until) || now);
  return { ...seq, enrollments: { ...seq.enrollments, [leadId]: { ...e, nextAt: nextSendTime(at, windowFor(seq, e)), lastSoftBounce: { at: now, why: str(why).slice(0, 200) }, softBounces: (Number(e.softBounces) || 0) + 1 } }, updatedAt: now };
}
/** Counts and what goes out next, for one sequence. */
export function sequenceSummary(seq, now = Date.now()) {
  const by = Object.fromEntries(ENROLL_STATUSES.map((s) => [s, 0]));
  const atStep = (seq.steps || []).map(() => 0);
  const upcoming = [];
  for (const e of Object.values(seq.enrollments || {})) {
    by[e.status] = (by[e.status] || 0) + 1;
    if (e.status === 'active' && e.step < atStep.length) { atStep[e.step]++; if (e.nextAt) upcoming.push({ lead: e.email || e.leadId || '', step: e.step + 1, at: e.nextAt }); }
  }
  upcoming.sort((a, b) => a.at - b.at);
  const reviewing = Object.values(seq.enrollments || {}).filter((e) => e.status === 'active' && e.review?.status === 'pending').length;
  return { id: seq.id, name: seq.name, status: seq.status, mailboxes: seq.mailboxes || [seq.mailbox], steps: seq.steps.length, dailyCap: seq.dailyCap, paceToday: sequencePace(seq, now).pace, sentToday: sequenceSentToday(seq, now), window: seq.window, enrolled: Object.keys(seq.enrollments || {}).length, counts: by, waitingAtStep: atStep, ...(seq.review ? { review: true, awaitingReview: reviewing } : {}), next: upcoming.slice(0, 10).map((u) => ({ ...u, at: new Date(u.at).toISOString(), due: u.at <= now })) };
}
/** Per step and variant: sent, replied, bounced, unsubscribed, read off the enrolments. */
export function variantStats(seq) {
  const L = ['A', 'B', 'C', 'D'];
  const steps = (seq?.steps || []).map((s) => Array.from({ length: 1 + (Array.isArray(s.variants) ? s.variants.length : 0) }, (_, v) => ({ variant: L[v], sent: 0, replied: 0, bounced: 0, unsubscribed: 0 })));
  for (const e of Object.values(seq?.enrollments || {})) {
    const sent = Array.isArray(e.sent) ? e.sent : [];
    for (const x of sent) { const row = steps[x.step]?.[Number(x.variant) || 0]; if (row) row.sent++; }
    const last = sent[sent.length - 1];
    if (last && ['replied', 'bounced', 'unsubscribed'].includes(e.status)) { const row = steps[last.step]?.[Number(last.variant) || 0]; if (row) row[e.status]++; }
  }
  return steps.map((vs, i) => ({ step: i + 1, variants: vs.map((v) => ({ ...v, replyRate: v.sent ? Math.round((v.replied / v.sent) * 1000) / 10 : 0 })) }));
}

const REPLY_CHANNELS = ['email', 'sms', 'whatsapp', 'instagram', 'facebook', 'imessage'];
function normOneRule(o, { sequenceIds, selfId, at }) {
  const r = typeof o === 'string' ? { enroll: o } : (o && typeof o === 'object' ? o : {});
  const target = str(r.enroll).trim();
  if (!target) return fail(`onReply${at}.enroll is the id of the sequence a person moves to when they reply.`);
  if (target === selfId && selfId) return fail(`onReply${at}.enroll names this same sequence. Name another one.`);
  if (sequenceIds.length && !sequenceIds.includes(target)) return fail(`onReply${at}.enroll must be the id of another sequence; "${target.slice(0, 60)}" is not one.`);
  const kw = (Array.isArray(r.keywords) ? r.keywords : (r.keywords ? [r.keywords] : [])).map((k) => str(k).trim().toLowerCase()).filter(Boolean);
  if (kw.length > 20 || kw.some((k) => k.length > 60)) return fail(`onReply${at}.keywords takes at most 20 words or short phrases.`);
  const ch = str(r.channel).trim().toLowerCase().replace(/^messenger$/, 'facebook');
  if (ch && !REPLY_CHANNELS.includes(ch)) return fail(`onReply${at}.channel is one of ${REPLY_CHANNELS.join(', ')}.`);
  return { ok: true, rule: { enroll: target, ...(kw.length ? { keywords: kw } : {}), ...(ch ? { channel: ch } : {}) } };
}
export function normOnReply(v, { sequenceIds = [], selfId = '' } = {}) {
  if (v == null || v === '' || v === false || (Array.isArray(v) && !v.length) || (!Array.isArray(v) && typeof v === 'object' && !v.enroll)) return { ok: true, onReply: null };
  if (!Array.isArray(v)) { const r = normOneRule(v, { sequenceIds, selfId, at: '' }); return r.ok ? { ok: true, onReply: r.rule } : r; }
  if (v.length > 10) return fail('onReply holds at most 10 branches.');
  const rules = [];
  for (let i = 0; i < v.length; i++) { const r = normOneRule(v[i], { sequenceIds, selfId, at: `[${i}]` }); if (!r.ok) return r; rules.push(r.rule); }
  return { ok: true, onReply: rules.length === 1 ? rules[0] : rules };
}
export const replyRules = (onReply) => (Array.isArray(onReply) ? onReply : (onReply?.enroll ? [onReply] : []));
/** The sequence a reply moves the person into, or '' (no rule matches). */
export function replyTarget(onReply, text, channel = 'email') {
  const t = str(text).toLowerCase();
  for (const r of replyRules(onReply)) {
    if (r.channel && r.channel !== channel) continue;
    if (!r.keywords?.length || r.keywords.some((k) => t.includes(k))) return r.enroll;
  }
  return '';
}
