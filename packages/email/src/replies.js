import { str, DAY_MS } from './util.js';

export const REPLY_LABELS = Object.freeze(['interested', 'not_interested', 'out_of_office', 'wrong_person', 'unsubscribe', 'auto_reply', 'other']);
export const LABEL_TEXT = Object.freeze({ interested: 'Interested', not_interested: 'Not interested', out_of_office: 'Out of office', wrong_person: 'Wrong person', unsubscribe: 'Unsubscribe request', auto_reply: 'Bounce or auto-reply', other: 'Other' });
/** What each label does to the lead. stopCompany: the reply counts as the company having answered (company rules). */
export const LABEL_EFFECT = Object.freeze({
  interested: { stop: true, noEnrol: false, flag: true, stopCompany: true, draft: true, crmStatus: 'IN_PROGRESS' },
  not_interested: { stop: true, noEnrol: true, flag: false, stopCompany: true, draft: false, crmStatus: 'UNQUALIFIED' },
  out_of_office: { stop: false, noEnrol: false, pause: true, flag: false, stopCompany: false, draft: false, crmStatus: 'BAD_TIMING' },
  wrong_person: { stop: true, noEnrol: true, flag: false, stopCompany: false, draft: false, crmStatus: 'UNQUALIFIED' },
  unsubscribe: { stop: true, noEnrol: true, unsubscribe: true, flag: false, stopCompany: true, draft: false, crmStatus: 'UNQUALIFIED' },
  auto_reply: { stop: false, noEnrol: false, flag: false, stopCompany: false, draft: false, crmStatus: 'ATTEMPTED_TO_CONTACT' },
  other: { stop: true, noEnrol: false, flag: false, stopCompany: true, draft: true, crmStatus: 'CONNECTED' },
});
export const NO_ENROL_LABELS = Object.freeze(new Set(REPLY_LABELS.filter((l) => LABEL_EFFECT[l].noEnrol)));
const LABEL_ALIAS = { interest: 'interested', positive: 'interested', yes: 'interested', no: 'not_interested', notinterested: 'not_interested', negative: 'not_interested', ooo: 'out_of_office', away: 'out_of_office', vacation: 'out_of_office', wrong: 'wrong_person', wrongperson: 'wrong_person', referral: 'wrong_person', unsub: 'unsubscribe', unsubscribed: 'unsubscribe', opt_out: 'unsubscribe', stop: 'unsubscribe', bounce: 'auto_reply', bounced: 'auto_reply', auto: 'auto_reply', autoreply: 'auto_reply', automatic: 'auto_reply' };
/** A label from a caller: one of REPLY_LABELS (or a plain alias), '' for "clear it", null when it is not a label. */
export function normReplyLabel(v) {
  const s = str(v).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return '';
  if (REPLY_LABELS.includes(s)) return s;
  return LABEL_ALIAS[s] || LABEL_ALIAS[s.replace(/_/g, '')] || null;
}

const UNSUB_RE = /\b(unsubscribe|opt[ -]?out|remove me|take me off|stop (emailing|contacting|sending|messaging)|do not (email|contact)|don'?t (email|contact)( me)?|no more emails)\b|^\s*stop\s*[.!]?\s*$/i;
const NOT_INTERESTED_RE = /\b(not interested|no,? thanks?\b|no thank you|not (a )?(good )?fit|not for us|we('re| are) (all set|good for now|covered)|we already (have|use) (a|an|one|someone)|not (looking|in the market) (for|right now))/i;
const WRONG_PERSON_RE = /\b(no longer (with|at) (the |this )?(company|firm|business|team|[A-Z][\w&.-]+)|no longer work(s|ing)? (at|for|here)|(has|have) left (the|this) (company|business|firm|organi[sz]ation)|not the (right|correct|best) (person|contact|one)|wrong (person|contact|email)|i('m| am) not (the|in charge of|responsible for)|(does|do)n'?t work here|does not work here|not my (area|department)|you('ll| will)? (want|need) to (speak|talk) (to|with)|please (contact|reach out to|email) (my colleague|[a-z]+@))/i;
const INTERESTED_RE = /\b(i'?m interested|we'?re interested|interested in (learning|hearing|a|the|this|more|seeing)|sounds (good|great|interesting)|let'?s (talk|chat|set (something )?up|schedule|book|do it|connect)|tell me more|send (me|us) (more|some|the) (info|information|details|pricing)|book a (call|time|meeting|demo)|happy to (chat|talk|connect|jump on)|what('?s| is) your (availability|calendar)|when are you (free|available)|can you do (a )?(call|meeting))\b/i;
const NEGATED_RE = /\b(not|no longer|isn'?t|aren'?t|don'?t|do not|never)\s+(interested|a fit|looking)\b/i;
const OOO_SUBJECT_RE = /^\s*(automatic reply|auto(matic)?[- ]?(reply|response)|out of (the )?office|ooo\b|autoreply|away from (the )?office|abwesenheit|absence|ausente|fuera de la oficina|r[ée]ponse automatique|risposta automatica|afwezig)/i;
const OOO_BODY_RE = /\b(out of (the )?office|on (annual |parental |maternity |paternity |sick |medical )?leave|on (vacation|holiday)|away from (my|the) (desk|office)|limited access to (my )?e-?mail|(will|i'?ll) be back|back in the office|i('m| am) (currently )?(away|out|travelling|traveling|off)|return(ing)? (on|to (the )?office)|until (monday|tuesday|wednesday|thursday|friday|\d))/i;
const DSN_HINT_RE = /^(undeliver|delivery status notification|mail delivery (failed|subsystem)|returned mail|failure notice|delivery failure)/i;

/**
 * The label the RULES can decide, or null. `row`: { kind:'reply'|'bounce'|'complaint', auto, stop, subject, text, at, from, email }.
 * → { label, by:'rule', why, resumeAt?, referral? } | null
 */
export function ruleLabel(row, { now = Date.now() } = {}) {
  const r = row && typeof row === 'object' ? row : {};
  const at = Number(r.at) || now;
  const subject = str(r.subject), text = str(r.text).slice(0, 4000);
  if (r.kind === 'bounce') return { label: 'auto_reply', by: 'rule', why: 'a delivery failure notice' };
  if (r.kind === 'complaint') return { label: 'unsubscribe', by: 'rule', why: 'reported the email as spam' };
  const wrong = WRONG_PERSON_RE.test(text);
  if (r.auto || OOO_SUBJECT_RE.test(subject)) {
    if (wrong) return { label: 'wrong_person', by: 'rule', why: 'an automatic reply saying this person has left', ...referralOf(text, r) };
    if (OOO_SUBJECT_RE.test(subject) || OOO_BODY_RE.test(text)) return { label: 'out_of_office', by: 'rule', why: 'an out-of-office reply', resumeAt: resumeAfter(text, at) };
    return { label: 'auto_reply', by: 'rule', why: 'an automatic reply (marked so in its headers)' };
  }
  if (DSN_HINT_RE.test(subject)) return { label: 'auto_reply', by: 'rule', why: 'a delivery notice' };
  const short = text.replace(/\s+/g, ' ').trim().length <= 400;
  if (UNSUB_RE.test(text.slice(0, 600)) && !NOT_INTERESTED_RE.test(text.slice(0, 600))) return { label: 'unsubscribe', by: 'rule', why: 'asked not to be emailed' };
  if (wrong && short) return { label: 'wrong_person', by: 'rule', why: 'said they are not the right person', ...referralOf(text, r) };
  if ((short || r.stop) && NOT_INTERESTED_RE.test(text.slice(0, 600))) return { label: 'not_interested', by: 'rule', why: 'said they are not interested' };
  if (r.stop) return { label: 'unsubscribe', by: 'rule', why: 'asked not to be emailed' };
  if (short && INTERESTED_RE.test(text) && !NEGATED_RE.test(text)) return { label: 'interested', by: 'rule', why: 'asked to talk or to hear more' };
  return null;
}
/** Another address the reply points to (a colleague), never the sender's own or the mailbox's. → { referral } or {}. */
export function referralOf(text, r = {}) {
  const not = new Set([str(r.from), str(r.email), str(r.mailbox)].map((x) => x.toLowerCase()).filter(Boolean));
  for (const m of str(text).matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) { const e = m[0].toLowerCase().replace(/\.$/, ''); if (!not.has(e)) return { referral: e }; }
  return {};
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const OOO_DEFAULT_DAYS = 7, OOO_MAX_DAYS = 60;
export function parseReturnDate(text, fromMs = Date.now()) {
  const t = str(text).toLowerCase().replace(/\s+/g, ' ');
  const cue = /(back|return(ing)?|until|till|through|thru|in the office|from|after|on leave until)\b[^.\n]{0,40}/g;
  const from = new Date(fromMs);
  const pick = (y, m, d) => { const ms = Date.UTC(y, m, d); return Number.isFinite(ms) && ms >= Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()) ? ms : null; };
  const yearFor = (m, d) => { const y = from.getUTCFullYear(); return Date.UTC(y, m, d) < Date.UTC(y, from.getUTCMonth(), from.getUTCDate()) - DAY_MS ? y + 1 : y; };
  for (const c of t.matchAll(cue)) {
    const s = c[0];
    let m;
    if ((m = /(\d{4})-(\d{2})-(\d{2})/.exec(s))) { const v = pick(+m[1], +m[2] - 1, +m[3]); if (v) return v; }
    if ((m = /(\d{1,2})(?:st|nd|rd|th)? (?:of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,? (\d{4}))?/.exec(s))) { const mo = MONTHS.indexOf(m[2]); const v = pick(m[3] ? +m[3] : yearFor(mo, +m[1]), mo, +m[1]); if (v) return v; }
    if ((m = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?/.exec(s))) { const mo = MONTHS.indexOf(m[1]); const v = pick(m[3] ? +m[3] : yearFor(mo, +m[2]), mo, +m[2]); if (v) return v; }
    if ((m = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(s))) { const want = WEEKDAYS.indexOf(m[1]); let d = (want - from.getUTCDay() + 7) % 7; if (d === 0) d = 7; return Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + d); }
    if (/\btomorrow\b/.test(s)) return Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 1);
    if (/next week/.test(s)) return Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 7);
  }
  return null;
}
/** When the lead's sequence resumes: the day after the return date (09:00 UTC; the window then applies), capped. */
export function resumeAfter(text, atMs, given = '') {
  let ret = null;
  const g = str(given).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(g)) { const ms = Date.parse(`${g}T00:00:00Z`); if (Number.isFinite(ms)) ret = ms; }
  if (ret == null) ret = parseReturnDate(text, atMs);
  const at = Number(atMs) || Date.now();
  let resume = ret == null ? at + OOO_DEFAULT_DAYS * DAY_MS : ret + DAY_MS + 9 * 3600_000;
  if (resume < at) resume = at + OOO_DEFAULT_DAYS * DAY_MS;
  if (resume > at + OOO_MAX_DAYS * DAY_MS) resume = at + OOO_MAX_DAYS * DAY_MS;
  return resume;
}

/** sequences (with enrollments) + the leads map + reply rows → per sequence { enrolled, contacted, replied, labels, unlabelled }. */
export function pipelineCounts(sequences = [], leads = {}, replies = []) {
  const latest = new Map();
  for (const r of [...(Array.isArray(replies) ? replies : [])].sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0))) if (r.seqId && r.label) latest.set(`${r.seqId}|${r.leadId}`, r.label);
  return (Array.isArray(sequences) ? sequences : []).map((s) => {
    const labels = Object.fromEntries(REPLY_LABELS.map((l) => [l, 0]));
    let enrolled = 0, contacted = 0, replied = 0, unlabelled = 0;
    for (const e of Object.values(s.enrollments || {})) {
      enrolled++;
      if ((e.sent || []).length) contacted++;
      const l = latest.get(`${s.id}|${e.leadId}`) || (e.reply ? leads?.[e.leadId]?.label?.v : '') || '';
      if (l) { labels[l] = (labels[l] || 0) + 1; if (l !== 'auto_reply') replied++; }
      else if (e.status === 'replied') { replied++; unlabelled++; }
    }
    return { id: s.id, name: s.name, enrolled, contacted, replied, labels, unlabelled };
  });
}

export const FREE_MAIL_DOMAINS = Object.freeze(new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'live.com', 'msn.com', 'aol.com', 'icloud.com', 'me.com', 'mac.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.de', 'gmx.net', 'web.de', 'mail.com', 'zoho.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'qq.com', '163.com', '126.com', 'fastmail.com', 'hey.com', 'tutanota.com', 'tuta.io', 'orange.fr', 'free.fr', 'laposte.net', 'libero.it', 't-online.de', 'btinternet.com', 'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'rocketmail.com', 'live.co.uk', 'outlook.co.uk']));
const hostOf = (v) => { const s = str(v).trim().toLowerCase(); if (!s) return ''; try { return new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, ''); } catch { return ''; } };
/** The company's domain for a lead: its own website/domain field first, else the address's domain unless it is a consumer one. */
export function companyDomainOf(lead = {}) {
  const f = lead?.fields && typeof lead.fields === 'object' ? lead.fields : {};
  for (const k of ['website', 'domain', 'company_domain', 'company_website', 'url', 'site']) { const h = hostOf(f[k]); if (h && h.includes('.')) return h; }
  const d = str(lead?.email).split('@')[1]?.toLowerCase() || '';
  return d && !FREE_MAIL_DOMAINS.has(d) ? d : '';
}
const decodeEnt = (s) => str(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(+n); } catch { return ' '; } }).replace(/&[a-z]+;/gi, ' ');
const tidy = (s) => decodeEnt(s).replace(/\s+/g, ' ').trim();
export const FACT_MAX_CHARS = 220;
const clipFact = (s) => { const t = tidy(s); if (t.length <= FACT_MAX_CHARS) return t; const cut = t.slice(0, FACT_MAX_CHARS); const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? ')); return end > 60 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`; };
const JUNK_FACT_RE = /^(home|welcome|index|untitled|loading|just a moment|access denied|403|404|page not found|coming soon|log ?in|sign ?in)\b/i;
/** A short fact from the company's OWN page: its meta description, else its first real paragraph. → { text, source:'site', url } | null */
export function factFromHtml(html, url = '') {
  const h = str(html).slice(0, 600_000);
  if (!h) return null;
  const meta = (name) => { for (const m of h.matchAll(/<meta\b[^>]*>/gi)) { const tag = m[0]; const nm = (/(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1]; if (str(nm).toLowerCase() !== name) continue; const c = (/content\s*=\s*"([^"]*)"/i.exec(tag) || /content\s*=\s*'([^']*)'/i.exec(tag) || [])[1]; if (c && tidy(c)) return c; } return ''; };
  for (const cand of [meta('description'), meta('og:description'), meta('twitter:description')]) {
    const t = tidy(cand);
    if (t.length >= 30 && !JUNK_FACT_RE.test(t)) return { text: clipFact(t), source: 'site', url: str(url) };
  }
  const body = h.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<(nav|header|footer)[\s\S]*?<\/\1>/gi, ' ');
  for (const m of body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = tidy(m[1].replace(/<[^>]+>/g, ' '));
    if (t.length >= 60 && /[a-z]/.test(t) && !/cookie|javascript|privacy policy|©|all rights reserved/i.test(t)) return { text: clipFact(t), source: 'site', url: str(url) };
  }
  return null;
}
/** A fact from a lead-signal row: what the company did, with the link to it. */
export function factFromSignal(sig = {}) {
  const s = sig && typeof sig === 'object' ? sig : {};
  const text = tidy(s.why && s.text ? `${s.why}: "${str(s.text).slice(0, 140)}"` : (s.text || s.why));
  if (text.length < 10 || !/^https?:\/\//.test(str(s.url))) return null;
  return { text: clipFact(text), source: 'signal', url: str(s.url), ...(s.date ? { date: str(s.date).slice(0, 10) } : {}) };
}
/** A fact a caller hands us: { text, url } with an http(s) source. A fact with no source is not stored. */
export function normFact(v) {
  if (!v || typeof v !== 'object') return null;
  const text = tidy(v.text ?? v.fact);
  const url = str(v.url ?? v.source ?? v.sourceUrl).trim();
  if (text.length < 5 || !/^https?:\/\/\S+$/.test(url)) return null;
  return { text: clipFact(text), source: ['site', 'signal', 'ads', 'agent'].includes(str(v.kind)) ? str(v.kind) : 'agent', url: url.slice(0, 500) };
}

export const COMPANY_RULES_DEFAULT = Object.freeze({ onePerCompany: true, stopCompanyOnReply: true, skipContactedDays: 90 });
export const CONTACTED_DAYS_MAX = 730;
/** A NEW sequence starts with the defaults on; an EXISTING one without rules keeps none unless the edit names one. */
export function normCompanyRules(input = {}, prev = null, { isNew = false } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const named = ['onePerCompany', 'stopCompanyOnReply', 'skipContactedDays'].some((k) => i[k] !== undefined);
  const base = prev?.companyRules || (isNew ? COMPANY_RULES_DEFAULT : null);
  if (!named) return { ok: true, rules: base ? { ...base } : null };
  const cur = { ...(base || { onePerCompany: false, stopCompanyOnReply: false, skipContactedDays: 0 }) };
  for (const k of ['onePerCompany', 'stopCompanyOnReply']) if (i[k] !== undefined) { if (typeof i[k] !== 'boolean') return { ok: false, error: `${k} is true or false.` }; cur[k] = i[k]; }
  if (i.skipContactedDays !== undefined) {
    const n = i.skipContactedDays === false || i.skipContactedDays === null ? 0 : Number(i.skipContactedDays);
    if (!Number.isInteger(n) || n < 0 || n > CONTACTED_DAYS_MAX) return { ok: false, error: `skipContactedDays is a whole number of days from 0 (off) to ${CONTACTED_DAYS_MAX}.` };
    cur.skipContactedDays = n;
  }
  return { ok: true, rules: cur };
}
/** Another lead of the same company that holds this sequence's turn (the first-enrolled goes first), or null. */
export function companyTurnHolder(seq, enr, leads = {}) {
  if (!seq?.companyRules?.onePerCompany || !enr) return null;
  const dom = companyDomainOf(leads[enr.leadId] || { email: enr.email });
  if (!dom) return null;
  const order = Object.keys(seq.enrollments || {}), mine = order.indexOf(enr.leadId);
  for (const e of Object.values(seq.enrollments || {})) {
    if (e.leadId === enr.leadId || !(e.status === 'active' || e.status === 'held')) continue;
    if (companyDomainOf(leads[e.leadId] || { email: e.email }) !== dom) continue;
    const started = (e.sent || []).length > 0 || !!e.claim;
    const mineStarted = (enr.sent || []).length > 0 || !!enr.claim;
    if (mineStarted && !started) continue;
    if (started || (Number(e.enrolledAt) || 0) < (Number(enr.enrolledAt) || 0) || ((Number(e.enrolledAt) || 0) === (Number(enr.enrolledAt) || 0) && order.indexOf(e.leadId) < mine)) return e;
  }
  return null;
}
/** address → the newest time any of these sequences sent to it. */
export function lastContactedMap(sequences = []) {
  const m = new Map();
  for (const s of Array.isArray(sequences) ? sequences : []) for (const e of Object.values(s.enrollments || {})) for (const x of e.sent || []) { const at = Number(x.at) || 0; const k = str(e.email).toLowerCase(); if (at > (m.get(k) || 0)) m.set(k, at); }
  return m;
}

export const PLACEMENT_PLACES = Object.freeze(['inbox', 'promotions', 'spam', 'not_arrived']);
/** Authentication-Results values (RFC 8601) → { spf, dkim, dmarc } each 'pass' | 'fail' | 'softfail' | 'none' | … | ''. */
export function parseAuthResults(values = []) {
  const out = { spf: '', dkim: '', dmarc: '' };
  for (const v of (Array.isArray(values) ? values : [values]).map(str).filter(Boolean)) for (const k of ['spf', 'dkim', 'dmarc']) {
    if (out[k] === 'pass') continue;
    const m = new RegExp(`(?:^|[;\\s])${k}=([a-z]+)`, 'i').exec(v);
    if (m) out[k] = m[1].toLowerCase();
  }
  return out;
}
export function placementOf({ found = false, folder = '', junk = false, promotions = false, otherTab = false } = {}) {
  if (!found) return 'not_arrived';
  if (junk || /^(junk|spam|bulk)/i.test(str(folder)) || /\[gmail\][/.]spam/i.test(str(folder))) return 'spam';
  if (promotions || otherTab) return 'promotions';
  return 'inbox';
}
