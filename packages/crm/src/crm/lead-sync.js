import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { str, crmError, audit, abuseCheck } from './util.js';
import { memoryStore, assertStore, keyedUpdater } from './store.js';
import { hubspotUpsertContact } from './adapters/hubspot.js';
import { sfUpsertPerson } from './adapters/salesforce.js';
import { mailchimpUpsertMember } from './adapters/mailchimp.js';
import { klaviyoUpsertProfile, klaviyoAddToList } from './adapters/klaviyo.js';
import { highlevelUpsertContact } from './adapters/highlevel.js';

/** Every platform a sync can take leads from, in report order. */
export const LEAD_PLATFORMS = Object.freeze([
  { id: 'meta', label: 'Meta' }, { id: 'linkedin', label: 'LinkedIn' }, { id: 'tiktok', label: 'TikTok' }, { id: 'x', label: 'X' },
  { id: 'snapchat', label: 'Snapchat' }, { id: 'chatgpt', label: 'ChatGPT Ads' }, { id: 'reddit', label: 'Reddit' }, { id: 'web', label: 'Web form' },
]);
export const LEAD_PLATFORM_IDS = LEAD_PLATFORMS.map((p) => p.id);
/** Reddit's Ads API exposes lead FORMS and no read of their submissions: its leads come from a manual download. */
export const REDDIT_NO_LEAD_API = 'Reddit has no API that returns lead-form submissions (only the forms themselves), so its leads are downloaded from Reddit Ads Manager and imported by hand.';

/** Which platforms a call asked for. Unknown names are REFUSED by name, never dropped. */
export function leadPlatformsFor(input) {
  if (input == null || input === '' || (Array.isArray(input) && !input.length)) return { ok: true, platforms: [...LEAD_PLATFORM_IDS], explicit: false };
  const raw = (Array.isArray(input) ? input : str(input).split(',')).map((s) => str(s).trim().toLowerCase()).filter(Boolean);
  const alias = { facebook: 'meta', instagram: 'meta', openai: 'chatgpt', openai_ads: 'chatgpt', chatgpt_ads: 'chatgpt', twitter: 'x', x_ads: 'x', tiktok_ads: 'tiktok', snap: 'snapchat', snapchat_ads: 'snapchat', reddit_ads: 'reddit', site: 'web', form: 'web' };
  const ids = raw.map((s) => alias[s] || s);
  const bad = ids.filter((s) => !LEAD_PLATFORM_IDS.includes(s));
  if (bad.length) return { ok: false, why: `Unknown platform${bad.length > 1 ? 's' : ''} ${bad.map((b) => `"${b}"`).join(', ')}. platforms takes any of: ${LEAD_PLATFORM_IDS.join(', ')}.` };
  return { ok: true, platforms: [...new Set(ids)], explicit: true };
}

const rowHash = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 24);
const iso = (v) => { if (v == null || v === '') return ''; const n = Number(v); const t = Number.isFinite(n) && !/[-:T]/.test(String(v)) ? (n < 1e12 ? n * 1000 : n) : Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : String(v); };

/** One TikTok lead CSV row → the normalized lead. The id and time columns are found by NAME, never by position. */
export function tiktokLead(row = {}, { formName = '' } = {}) {
  const keys = Object.keys(row || {});
  const idKey = keys.find((k) => /^(lead[ _-]?id|leadid)$/i.test(k.trim()));
  const timeKey = keys.find((k) => /creat|submit/i.test(k) && /time|date|at$/i.test(k));
  const campKey = keys.find((k) => /^campaign[ _-]?name$/i.test(k.trim()));
  const answers = {};
  for (const k of keys) if (k !== idKey && k !== timeKey) answers[k] = row[k];
  return { id: idKey && row[idKey] ? str(row[idKey]) : rowHash(row), answers, formName, campaignName: campKey ? str(row[campKey]) : '', submittedAt: timeKey ? iso(row[timeKey]) : '' };
}
/** One X lead ({ submittedAt, fields:{EMAIL,…}, raw }) → the normalized lead. X documents no lead id on its export row. */
export function xLead(l = {}, { formName = '', formId = '' } = {}) {
  const raw = l.raw || {};
  const id = raw.lead_id || raw.id || raw.submission_id || '';
  return { id: id ? str(id) : rowHash(raw && Object.keys(raw).length ? raw : l), answers: { ...(l.fields || {}) }, formName: formName || formId, campaignName: raw.campaign_name || '', submittedAt: iso(l.submittedAt) };
}
/** One Snapchat lead → the normalized lead. A Snap test delivery is marked synthetic and never synced. */
export function snapLead(l = {}) {
  const answers = { email: l.email || '', first_name: l.firstName || '', last_name: l.lastName || '', phone: l.phone || '', company: l.companyName || '' };
  for (const [k, v] of Object.entries(l.customFields || {})) answers[k] = v;
  return { id: l.leadId ? str(l.leadId) : rowHash(l), answers, formName: l.formName || l.formId || '', campaignName: l.campaignName || '', submittedAt: iso(l.createdAt || l.receivedAt), synthetic: l.test === true };
}
/** One Meta lead ({ id, created_time, field_data:[{name, values[]}], form_name?, campaign_name? }) → the normalized lead. */
export function metaLead(l = {}) {
  const answers = {};
  for (const f of Array.isArray(l.field_data) ? l.field_data : []) if (f?.name) answers[f.name] = Array.isArray(f.values) ? f.values.join(', ') : str(f.values);
  return { id: l.id ? str(l.id) : rowHash(l), answers, formName: str(l.form_name || l.form_id), campaignName: str(l.campaign_name), submittedAt: iso(l.created_time) };
}
/** A row of the platform `platform` → the normalized lead (a row already carrying `answers` passes through). */
export function normalizeLead(platform, row, opts = {}) {
  if (row && typeof row === 'object' && row.answers && typeof row.answers === 'object') return row;
  if (platform === 'tiktok') return tiktokLead(row, opts);
  if (platform === 'x') return xLead(row, opts);
  if (platform === 'snapchat') return snapLead(row);
  if (platform === 'chatgpt') return row?.data ? chatgptLeadNormalize(row) : row;
  if (platform === 'meta' && Array.isArray(row?.field_data)) return metaLead(row);
  if (platform === 'web' && row && !row.answers) return { id: str(row.id), answers: { email: row.email || '', phone: row.phone || '', full_name: row.name || '', ...(row.fields || {}) }, formName: str(row.formName || row.formId), campaignName: '', submittedAt: str(row.submittedAt) };
  return { id: str(row?.id), answers: row?.answers || row?.fields || {}, formName: str(row?.formName || row?.formId), campaignName: str(row?.campaignName || row?.campaign), submittedAt: str(row?.submittedAt || row?.createdAt), ...(row?.synthetic ? { synthetic: true } : {}) };
}

export const LEAD_WEBHOOK_SECRET_RE = /^whsec_[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;
export const LEAD_SUBSCRIPTION_RE = /^leadsync_[^~]+_g[1-9][0-9]*$/;
export const STANDARD_WEBHOOK_TOLERANCE_SEC = 300;
/** A fresh signing secret in the exact shape the vendor accepts. `bytes` is injectable so a test can pin it. */
export function webhookSecretFrom(bytes) {
  if (!bytes || bytes.length !== 32) throw new Error('a lead-sync signing secret is 32 random bytes');
  return `whsec_${Buffer.from(bytes).toString('base64')}`;
}
/** Standard Webhooks v1 verification. Every input is explicit, so a test can run it with a fixed clock. */
export function verifyStandardWebhook({ secret, id, timestamp, signature, body, now = Date.now(), toleranceSec = STANDARD_WEBHOOK_TOLERANCE_SEC } = {}) {
  if (!secret || !LEAD_WEBHOOK_SECRET_RE.test(str(secret))) return { ok: false, why: 'no signing secret on record' };
  if (!id || !timestamp || !signature) return { ok: false, why: 'missing webhook-id, webhook-timestamp or webhook-signature' };
  if (!/^\d+$/.test(str(timestamp))) return { ok: false, why: 'webhook-timestamp is not Unix seconds' };
  if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > toleranceSec) return { ok: false, why: 'webhook-timestamp outside the replay window' };
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(str(body), 'utf8');
  const key = Buffer.from(str(secret).slice('whsec_'.length), 'base64');
  const expect = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(raw).digest();
  for (const part of str(signature).split(' ')) {
    const [ver, sig] = part.split(',');
    if (ver !== 'v1' || !sig) continue;
    const got = Buffer.from(sig, 'base64');
    if (got.length === expect.length && timingSafeEqual(got, expect)) return { ok: true };
  }
  return { ok: false, why: 'signature does not match' };
}
/** Sign a body the way the vendor does (for tests and a local end-to-end run). */
export function signStandardWebhook({ secret, id, timestamp, body }) {
  const key = Buffer.from(str(secret).slice('whsec_'.length), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}
/** One lead_form.response.created event → the normalized lead. A name/email/phone answer is ALSO keyed by its field type. */
export function chatgptLeadNormalize(ev = {}) {
  const d = ev?.data || {};
  const answers = {};
  for (const r of (Array.isArray(d.responses) ? d.responses : [])) {
    const v = r?.field_type === 'multiple_choice' ? (r?.option?.label ?? '') : (r?.value ?? '');
    const label = str(r?.label || r?.field_id).trim();
    if (label) answers[label] = v;
    if (['email', 'phone', 'name'].includes(r?.field_type) && !answers[r.field_type]) answers[r.field_type === 'name' ? 'full_name' : r.field_type] = v;
  }
  return {
    id: str(d.lead_id || ev?.id), answers, formName: str(d.form_id), formId: str(d.form_id),
    campaignName: '', campaignId: d.campaign_id || null, adGroupId: d.ad_group_id || null, adId: d.ad_id || null,
    submittedAt: d.submitted_at || (ev?.created_at ? new Date(Number(ev.created_at) * 1000).toISOString() : ''),
    synthetic: ev?.synthetic === true, eventId: str(ev?.id), subscriptionId: str(ev?.subscription_id),
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * Any lead's answers → { key: "<platform>:<id>", email, firstName, lastName, phone, company, note, synthetic }.
 * Meta names fields with underscores (full_name, work_email), LinkedIn labels them ("First name"), X exports UPPER_SNAKE
 * keys (FIRST_NAME, PHONE_NUMBER), a TikTok CSV uses the form's own column headers: all are matched by pattern.
 */
export function leadToPerson(platform, lead) {
  const answers = lead.answers || lead.fields || {};
  const pick = (re) => { for (const [k, v] of Object.entries(answers)) if (re.test(k) && v) return str(v).trim(); return ''; };
  let email = pick(/e-?mail/i); if (!email) email = Object.values(answers).map((v) => str(v).trim()).find((v) => EMAIL_RE.test(v)) || '';
  let firstName = pick(/^first|first[ _-]?name|given/i), lastName = pick(/^last|last[ _-]?name|surname|family/i);
  if (!firstName && !lastName) { const full = pick(/full[ _-]?name|^name$/i); if (full) { const parts = full.split(/\s+/); firstName = parts.shift() || ''; lastName = parts.join(' '); } }
  const phone = pick(/phone|mobile|tel/i), company = pick(/company|organi[sz]ation|business/i);
  const formName = lead.formName || lead.formId || '';
  const label = LEAD_PLATFORMS.find((p) => p.id === platform)?.label || platform;
  const note = `${label} lead form${formName ? ` ${formName}` : ''}${lead.campaignName || lead.campaign ? ` · campaign ${lead.campaignName || lead.campaign}` : ''}${lead.submittedAt || lead.createdAt ? ` · ${str(lead.submittedAt || lead.createdAt).slice(0, 10)}` : ''}`;
  return { key: `${platform}:${lead.id}`, platform, email: EMAIL_RE.test(email) ? email.toLowerCase() : '', firstName, lastName, phone, company, note, synthetic: lead.synthetic === true };
}

export const hubspotDestination = (client, { leadStatus = 'NEW' } = {}) => ({
  name: 'hubspot', needsEmail: true,
  async push(p) { const r = await hubspotUpsertContact(client, { email: p.email, firstname: p.firstName, lastname: p.lastName, phone: p.phone, company: p.company, hs_lead_status: leadStatus, message: p.note }); return { action: r.action, id: r.contact.id }; },
});
/** A person already in Salesforce (Contact or unconverted Lead) is LEFT AS IT IS; anyone new becomes a Lead. */
export const salesforceDestination = (client, { leadSource = '', onExisting = 'skip' } = {}) => ({
  name: 'salesforce', needsEmail: true,
  async push(p) { const r = await sfUpsertPerson(client, { email: p.email, firstName: p.firstName || undefined, lastName: p.lastName || undefined, company: p.company || undefined, phone: p.phone || undefined, description: p.note.slice(0, 1000), ...(leadSource ? { leadSource } : {}) }, { onExisting }); return { action: r.action, id: r.id, object: r.object }; },
});
/** Added as transactional (not subscribed) unless `consented`, tagged with the platform (and any extra tags). */
export const mailchimpDestination = (client, { audienceId, consented = false, tags = [], tagPlatform = true } = {}) => ({
  name: 'mailchimp', needsEmail: true,
  async push(p) { const r = await mailchimpUpsertMember(client, { audienceId, email: p.email, firstName: p.firstName, lastName: p.lastName, mergeFields: p.phone ? { PHONE: p.phone } : null, consented, tags: [...tags, ...(tagPlatform ? [`lead:${p.platform}`] : [])] }); return { action: 'upserted', id: r.id }; },
});
/** Upserted as a profile (never subscribed) and, with `listId`, added to that list. */
export const klaviyoDestination = (client, { listId = '' } = {}) => ({
  name: 'klaviyo', needsEmail: true,
  async push(p) { const r = await klaviyoUpsertProfile(client, { email: p.email, firstName: p.firstName, lastName: p.lastName, phone: p.phone || undefined, organization: p.company || undefined, properties: { lead_source: p.note } }); if (listId && r.id) await klaviyoAddToList(client, listId, [r.id]); return { action: 'upserted', id: r.id }; },
});
export const highlevelDestination = (client, { tags = [] } = {}) => ({
  name: 'highlevel', needsEmail: false,
  async push(p) { const r = await highlevelUpsertContact(client, { email: p.email || undefined, phone: p.phone || undefined, firstName: p.firstName || undefined, lastName: p.lastName || undefined, company: p.company || undefined, source: p.note.slice(0, 200), tags: [...tags, `lead:${p.platform}`] }); return { action: r.action, id: r.contact.id }; },
});
/** The local contact book (createContactBook): merged by email / phone like every other contact. */
export const contactBookDestination = (book) => ({
  name: 'contacts', needsEmail: false,
  async push(p) { const r = await book.upsert([{ email: p.email || undefined, phone: p.phone || undefined, first_name: p.firstName, last_name: p.lastName, company: p.company, notes: p.note, source: 'lead_form', sourceRef: p.key }]); if (r.skipped.length) throw crmError(r.skipped[0].why, 400); return { action: r.created.length ? 'created' : 'updated', id: r.ids[0] }; },
});

export const LEAD_SYNC_KEY = 'crm.leadsync.v1';
export const LEAD_SYNC_KEEP = 5000;

/**
 * Push leads into one destination, each once.
 *   leads: [{ platform, lead }] (normalized leads) or [person] (from leadToPerson)
 *   opts: { destination, store?, workspace?, dryRun?, account?, includeSynthetic? }
 * → { dryRun, perPlatform: { <platform>: { found, created?, updated?, upserted?, exists?, skipped?, noEmail?, synthetic?, wouldSync?, failed? } },
 *     results[], stoppedEarly? }
 * A 401 / 403 / 429 from the destination stops the run (every further write would fail the same way); what was synced
 * before it is remembered.
 */
export async function syncLeads(leads, { destination, store = memoryStore(), workspace = 'default', dryRun = false, account = null, includeSynthetic = false } = {}) {
  if (!destination || typeof destination.push !== 'function') throw new TypeError('syncLeads needs a destination with push(person)');
  assertStore(store);
  const persons = (Array.isArray(leads) ? leads : []).map((x) => (x && x.key && 'email' in x ? x : leadToPerson(x.platform, normalizeLead(x.platform, x.lead || x))));
  const key = `${LEAD_SYNC_KEY}:${destination.name}:${workspace}`;
  const synced = ((await store.get(key)) || {}).ids || {};
  const per = {}, results = [];
  const row = (p) => (per[p.platform] = per[p.platform] || { found: 0 });
  for (const p of persons) row(p).found++;
  const pending = persons.filter((p) => !synced[p.key] && (includeSynthetic || !p.synthetic) && (p.email || (!destination.needsEmail && p.phone)));
  if (!dryRun && pending.length) {
    const verdict = await abuseCheck({ event: 'crm.bulk_push', account, meta: { destination: destination.name, count: pending.length } });
    if (!verdict.allow) throw crmError(`This push was not allowed: ${verdict.reason}.`, 403, { code: 'abuse_refused' });
  }
  let stoppedEarly = null;
  for (const p of persons) {
    const r = row(p);
    if (synced[p.key]) { r.skipped = (r.skipped || 0) + 1; continue; }
    if (p.synthetic && !includeSynthetic) { r.synthetic = (r.synthetic || 0) + 1; continue; }
    if (!p.email && (destination.needsEmail || !p.phone)) { r.noEmail = (r.noEmail || 0) + 1; results.push({ key: p.key, action: 'no_email' }); continue; }
    if (stoppedEarly) { r.notTried = (r.notTried || 0) + 1; continue; }
    if (dryRun) { r.wouldSync = (r.wouldSync || 0) + 1; results.push({ key: p.key, action: 'would_sync', email: p.email }); continue; }
    try {
      const out = await destination.push(p);
      synced[p.key] = { id: out.id ?? null, at: Date.now() };
      r[out.action] = (r[out.action] || 0) + 1;
      results.push({ key: p.key, action: out.action, id: out.id ?? null, email: p.email, ...(out.object ? { object: out.object } : {}) });
    } catch (e) {
      r.failed = (r.failed || 0) + 1;
      results.push({ key: p.key, action: 'failed', email: p.email, error: str(e?.message).slice(0, 200) });
      if ([401, 403, 429].includes(e?.status)) stoppedEarly = { status: e.status, why: str(e.message).slice(0, 200) };
    }
  }
  if (!dryRun) {
    const update = keyedUpdater(store);
    await update(key, (cur) => {
      const ids = { ...((cur || {}).ids || {}), ...synced };
      const keys = Object.keys(ids);
      if (keys.length > LEAD_SYNC_KEEP) for (const k of keys.sort((a, b) => (ids[a].at || 0) - (ids[b].at || 0)).slice(0, keys.length - LEAD_SYNC_KEEP)) delete ids[k];
      return { value: { ids }, result: null };
    });
    await audit({ type: 'crm.leads.sync', destination: destination.name, workspace, pushed: results.filter((x) => !['no_email', 'failed'].includes(x.action)).length, failed: results.filter((x) => x.action === 'failed').length });
  }
  return { dryRun, destination: destination.name, gathered: persons.length, perPlatform: per, results: results.slice(0, 500), ...(stoppedEarly ? { stoppedEarly } : {}) };
}

export const SYNC_MIN_MINUTES = 15;
export const SYNC_MAX_MINUTES = 1440;
export const SYNC_DEFAULT_MINUTES = 60;
export const SYNC_BACKOFF_MINUTES = 1440;
export const SYNC_FIRST_WINDOW_DAYS = 7;
export const SYNC_OVERLAP_MS = 2 * 86400_000;

/** Validate a schedule ask. Out-of-range minutes are REFUSED by name, never clamped. */
export function syncConfigFrom(input = {}, prior = {}) {
  const enabled = input.enabled === undefined ? !!prior.enabled : input.enabled === true || input.enabled === 'true';
  let every = prior.everyMinutes || SYNC_DEFAULT_MINUTES;
  if (input.everyMinutes != null && input.everyMinutes !== '') {
    const n = Number(input.everyMinutes);
    if (!Number.isInteger(n) || n < SYNC_MIN_MINUTES || n > SYNC_MAX_MINUTES) return { ok: false, why: `everyMinutes must be a whole number from ${SYNC_MIN_MINUTES} to ${SYNC_MAX_MINUTES} (a day), not ${JSON.stringify(input.everyMinutes)}.` };
    every = n;
  }
  let platforms = prior.platforms || null;
  if (input.platforms !== undefined) { const p = leadPlatformsFor(input.platforms); if (!p.ok) return { ok: false, why: p.why }; platforms = p.explicit ? p.platforms : null; }
  return { ok: true, config: { enabled, everyMinutes: every, platforms } };
}
/** The window a scheduled run reads: since the last SUCCESSFUL run minus the overlap, else the first window. */
export function syncSince(state = {}, now = Date.now()) {
  const last = Number(state.lastOkAt) || 0;
  return new Date(last ? last - SYNC_OVERLAP_MS : now - SYNC_FIRST_WINDOW_DAYS * 86400_000).toISOString();
}
/** When the next run is due, given how this one ended. Not connected → the daily back-off. */
export function syncNextDelayMs(config = {}, outcome = 'ok') {
  const m = outcome === 'not_connected' ? Math.max(SYNC_BACKOFF_MINUTES, config.everyMinutes || 0) : (config.everyMinutes || SYNC_DEFAULT_MINUTES);
  return m * 60_000;
}
