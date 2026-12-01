import { createHash } from 'node:crypto';
import { request, ok2xx } from '../http.js';
import { str, crmError, audit } from '../util.js';

export const MAILCHIMP_API_PATH = '/3.0';
export const MAILCHIMP_MEMBER_STATUSES = Object.freeze(['subscribed', 'unsubscribed', 'cleaned', 'pending', 'transactional', 'archived']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fail = (message, status = 400, extra = {}) => { throw crmError(message, status, { vendor: 'mailchimp', ...extra }); };

/** The subscriber hash Mailchimp uses as a member's id: MD5 of the lower-cased, trimmed email. */
export function subscriberHash(email) {
  return createHash('md5').update(str(email).trim().toLowerCase()).digest('hex');
}
/** Hide the key (and anything key-shaped) in any text that might reach a caller or a log. */
export function mailchimpScrub(text, key) {
  let s = str(text);
  if (key) s = s.split(str(key)).join('[key]');
  return s.replace(/\b[0-9a-f]{32}-[a-z]{2,4}\d{1,3}\b/gi, '[key]');
}
/** The data center: the key's `-us8` suffix, or the one given (the part of the account's address before .admin.mailchimp.com). */
export function mailchimpDataCenter(key, server = '') {
  const s = str(server).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.(admin|api)\.mailchimp\.com.*$/, '');
  if (s) { if (!/^[a-z]{2,4}\d{1,3}$/.test(s)) fail('The data center is the short code in your Mailchimp web address, like us8 in us8.admin.mailchimp.com.'); return s; }
  const m = str(key).trim().match(/-([a-z]{2,4}\d{1,3})$/i);
  return m ? m[1].toLowerCase() : null;
}
/** A pasted key refused BY NAME before anything is sent, or null when it looks usable. */
export function mailchimpKeyRefusal(key, server = '') {
  const k = str(key).trim();
  if (!k) return 'Paste a Mailchimp API key (Mailchimp ▸ Profile ▸ Extras ▸ API keys ▸ Create A Key).';
  if (/\s/.test(k) || k.length < 20 || k.length > 200) return 'That does not look like a Mailchimp API key. Copy the whole key from Mailchimp ▸ Profile ▸ Extras ▸ API keys; it usually ends in a data center like -us8.';
  try { if (!mailchimpDataCenter(k, server)) return 'That key has no data center at its end (like -us8). Add the data center too: it is the short code in your Mailchimp web address, like us8 in us8.admin.mailchimp.com.'; }
  catch (e) { return e.message; }
  return null;
}
export const mailchimpBase = (dc) => `https://${dc}.api.mailchimp.com${MAILCHIMP_API_PATH}`;

/** One sentence per failure kind. Only a key Mailchimp rejects (401) carries `reconnect`. */
export function mailchimpError(r, { what = 'that', key = '' } = {}) {
  const st = Number(r?.status) || 0;
  const title = str(r?.data?.title), detail = mailchimpScrub(str(r?.data?.detail || (typeof r?.data === 'string' && !/^\s*</.test(r.data) ? r.data : '')).replace(/\s+/g, ' ').trim().slice(0, 300), key);
  const base = { vendor: 'mailchimp', vendorStatus: st };
  if (st === 401) return crmError('Mailchimp no longer accepts this API key (it was revoked or disabled in Mailchimp). Paste a current key.', 401, { ...base, reconnect: true });
  if (st === 403) return crmError(`Mailchimp refused ${what}${detail ? ` (${detail})` : ''}: the key cannot do this. Either it was limited to less access when it was made, or the Mailchimp user who made it lacks the role for it. Nothing was changed.`, 403, base);
  if (st === 429) return crmError(`Mailchimp is busy with too many requests from this account at once (it allows 10 at a time), so ${what} did not run and nothing was changed. Try again in a minute.`, 429, base);
  if (st === 404) return crmError(`Mailchimp has no ${what} with that id${detail ? ` (${detail})` : ''}.`, 404, base);
  if (st === 405) return crmError(`Mailchimp will not do ${what} in this state${detail ? `: ${detail}` : ''}.`, 409, base);
  if (st >= 400 && st < 500) return crmError(`Mailchimp refused ${what}: ${detail || title || `HTTP ${st}`}.`, 400, { ...base, title });
  return crmError(`Mailchimp did not answer ${what} (HTTP ${st || 'no response'}). Nothing was changed; try again in a moment.`, 502, base);
}

/** createMailchimpClient({ apiKey, server?, fetch?, baseUrl? }) → { request(method, path, { params, body, what }) } */
export function createMailchimpClient({ apiKey, server = '', fetch = globalThis.fetch, baseUrl = '' } = {}) {
  const refusal = mailchimpKeyRefusal(apiKey, server); if (refusal && !baseUrl) fail(refusal);
  const dc = baseUrl ? '' : mailchimpDataCenter(apiKey, server);
  const base = baseUrl || mailchimpBase(dc);
  const auth = `Basic ${Buffer.from(`crm:${apiKey}`).toString('base64')}`;
  async function call(method, path, { params, body, what } = {}) {
    let r;
    try { r = await request({ fetch, method, url: `${base}${path}`, params, body, headers: { authorization: auth, accept: 'application/json' } }); }
    catch (e) { throw crmError(`Mailchimp did not answer ${what || 'that call'} (${mailchimpScrub(e.message, apiKey).slice(0, 80)}). Nothing was changed; try again in a moment.`, 502, { vendor: 'mailchimp', network: true }); }
    if (ok2xx(r)) return r.data ?? {};
    throw mailchimpError(r, { what, key: apiKey });
  }
  return { vendor: 'mailchimp', dc, base, request: call };
}

const clampInt = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const needId = (s, what) => { const v = str(s).trim(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) fail(`${what} is required: the Mailchimp id from the matching list call.`); return v; };
const page = (input, max, d) => ({ count: clampInt(input.limit, 1, max, d), offset: clampInt(input.offset, 0, 100000, 0) });

/** GET / (API Root): which account this key opens. */
export async function mailchimpIdentify(c) {
  const d = await c.request('GET', '/', { params: { fields: 'account_id,account_name,email,role,pricing_plan_type,account_timezone,total_subscribers,contact' }, what: 'reading the account this key opens' });
  return { id: str(d.account_id), name: str(d.account_name || d.contact?.company || 'Mailchimp'), email: str(d.email), role: str(d.role), plan: str(d.pricing_plan_type), timezone: str(d.account_timezone), totalSubscribers: Number.isFinite(d.total_subscribers) ? d.total_subscribers : null };
}
const audienceRow = (l) => ({ id: l.id, name: l.name || '', members: l.stats?.member_count ?? null, totalContacts: l.stats?.total_contacts ?? null, unsubscribed: l.stats?.unsubscribe_count ?? null, doubleOptin: l.double_optin === true, fromName: l.campaign_defaults?.from_name || '', fromEmail: l.campaign_defaults?.from_email || '', created: l.date_created || null, lastSent: l.stats?.campaign_last_sent || null });
/** GET /lists (audiences), newest first. → { count, total, audiences[] } */
export async function mailchimpAudiences(c, input = {}) {
  const d = await c.request('GET', '/lists', { params: { ...page(input, 1000, 20), include_total_contacts: true, sort_field: 'date_created', sort_dir: 'DESC' }, what: 'reading your audiences' });
  const audiences = (d.lists || []).map(audienceRow);
  return { count: audiences.length, total: d.total_items ?? audiences.length, audiences };
}
/** GET /lists/{id}/segments — saved, static (tags) and fuzzy segments with their member counts. */
export async function mailchimpSegments(c, input = {}) {
  const id = needId(input.audienceId, 'audienceId');
  const d = await c.request('GET', `/lists/${encodeURIComponent(id)}/segments`, { params: page(input, 1000, 30), what: 'reading that audience\'s segments' });
  const segments = (d.segments || []).map((s) => ({ id: s.id, name: s.name || '', members: s.member_count ?? null, type: s.type || null, updated: s.updated_at || null }));
  return { audienceId: id, count: segments.length, total: d.total_items ?? segments.length, segments };
}

export const mailchimpMemberRow = (m) => ({ id: m?.id || '', email: str(m?.email_address), status: m?.status || null, firstName: m?.merge_fields?.FNAME || '', lastName: m?.merge_fields?.LNAME || '', phone: m?.merge_fields?.PHONE || '', mergeFields: m?.merge_fields || {}, tags: (m?.tags || []).map((t) => t.name), source: m?.source || '', signupAt: m?.timestamp_signup || m?.timestamp_opt || null, changedAt: m?.last_changed || null, rating: m?.member_rating ?? null });
/** One page of an audience's members (offset pagination). `status` filters; `since` = changed since. */
export async function mailchimpMembers(c, input = {}) {
  const id = needId(input.audienceId, 'audienceId');
  const params = { ...page(input, 1000, 100), ...(input.status ? { status: str(input.status) } : {}), ...(input.since ? { since_last_changed: new Date(input.since).toISOString() } : {}) };
  if (input.status && !MAILCHIMP_MEMBER_STATUSES.includes(str(input.status))) fail(`status is one of ${MAILCHIMP_MEMBER_STATUSES.join(', ')}.`);
  const d = await c.request('GET', `/lists/${encodeURIComponent(id)}/members`, { params, what: 'reading that audience\'s members' });
  const members = (d.members || []).map(mailchimpMemberRow);
  const next = params.offset + members.length;
  return { audienceId: id, count: members.length, total: d.total_items ?? members.length, members, ...(members.length && next < (d.total_items ?? 0) ? { nextOffset: next } : {}) };
}
/** Every member, page by page (1,000 a call), up to `max`. */
export async function mailchimpAllMembers(c, input = {}, { max = 50000 } = {}) {
  const out = []; let offset = 0; let total = null;
  for (;;) {
    const p = await mailchimpMembers(c, { ...input, limit: 1000, offset });
    out.push(...p.members); total = p.total;
    if (p.nextOffset == null || out.length >= max) break;
    offset = p.nextOffset;
  }
  return { total, members: out.slice(0, max), capped: out.length > max || (total != null && out.length < total) };
}
/** GET /lists/{id}/members/{hash}. → the member, or null when the address is not in the audience. */
export async function mailchimpGetMember(c, { audienceId, email }) {
  const id = needId(audienceId, 'audienceId');
  try { return mailchimpMemberRow(await c.request('GET', `/lists/${encodeURIComponent(id)}/members/${subscriberHash(email)}`, { what: 'that member' })); }
  catch (e) { if (e.status === 404) return null; throw e; }
}
/**
 * PUT /lists/{id}/members/{subscriber_hash} {email_address, status_if_new, merge_fields}. status_if_new 'transactional'
 * adds the person WITHOUT subscribing them; 'subscribed' only when the caller says marketing consent was collected.
 * An existing member's status is never touched. `mergeFields` passes any other merge tag (e.g. { PHONE, COMPANY }).
 */
export async function mailchimpUpsertMember(c, { audienceId, email, firstName, lastName, mergeFields = null, consented = false, tags = null } = {}) {
  const id = needId(audienceId, 'audienceId');
  const e = str(email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('Not an email address.');
  const hash = subscriberHash(e);
  const merge = { ...(mergeFields && typeof mergeFields === 'object' ? mergeFields : {}), ...(firstName ? { FNAME: str(firstName).slice(0, 100) } : {}), ...(lastName ? { LNAME: str(lastName).slice(0, 100) } : {}) };
  const d = await c.request('PUT', `/lists/${encodeURIComponent(id)}/members/${hash}`, { params: { skip_merge_validation: true }, body: { email_address: e, status_if_new: consented ? 'subscribed' : 'transactional', ...(Object.keys(merge).length ? { merge_fields: merge } : {}) }, what: 'saving the contact' });
  if (Array.isArray(tags) && tags.length) await mailchimpSetTags(c, { audienceId: id, email: e, add: tags });
  await audit({ type: 'crm.mailchimp.member.upsert', audienceId: id, member: hash });
  return { id: d?.id || hash, status: d?.status || null, member: mailchimpMemberRow(d) };
}
/** POST /lists/{id}/members/{hash}/tags {tags:[{name, status:'active'|'inactive'}]} — add and remove tags in one call. */
export async function mailchimpSetTags(c, { audienceId, email, add = [], remove = [] } = {}) {
  const id = needId(audienceId, 'audienceId');
  const e = str(email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('Not an email address.');
  const tags = [...new Set([].concat(add || []).map((t) => str(t).trim()).filter(Boolean))].map((name) => ({ name: name.slice(0, 100), status: 'active' }))
    .concat([...new Set([].concat(remove || []).map((t) => str(t).trim()).filter(Boolean))].map((name) => ({ name: name.slice(0, 100), status: 'inactive' })));
  if (!tags.length) fail('Name at least one tag to add or remove.');
  await c.request('POST', `/lists/${encodeURIComponent(id)}/members/${subscriberHash(e)}/tags`, { body: { tags }, what: 'tagging the contact' });
  await audit({ type: 'crm.mailchimp.member.tags', audienceId: id, added: tags.filter((t) => t.status === 'active').length, removed: tags.filter((t) => t.status === 'inactive').length });
  return { added: tags.filter((t) => t.status === 'active').map((t) => t.name), removed: tags.filter((t) => t.status === 'inactive').map((t) => t.name) };
}
/**
 * POST /lists/{id}/members/{hash}/events {name, properties, occurred_at, is_syncing}. The name is 2-30 characters
 * (letters, digits, underscores, dashes); `isSyncing: true` records it without triggering automations.
 */
export async function mailchimpAddEvent(c, { audienceId, email, name, properties = null, occurredAt = null, isSyncing = false } = {}) {
  const id = needId(audienceId, 'audienceId');
  const e = str(email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('Not an email address.');
  const n = str(name).trim(); if (!/^[A-Za-z0-9_-]{2,30}$/.test(n)) fail('An event name is 2 to 30 letters, digits, underscores or dashes.');
  const props = properties && typeof properties === 'object' ? Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, str(v)])) : null;
  await c.request('POST', `/lists/${encodeURIComponent(id)}/members/${subscriberHash(e)}/events`, { body: { name: n, ...(props ? { properties: props } : {}), ...(occurredAt ? { occurred_at: new Date(occurredAt).toISOString() } : {}), is_syncing: isSyncing === true }, what: 'recording the event' });
  await audit({ type: 'crm.mailchimp.member.event', audienceId: id, name: n });
  return { recorded: true, name: n };
}
/** DELETE /lists/{id}/members/{hash} archives the member (restorable); a dry run until confirm:true. */
export async function mailchimpArchiveMember(c, { audienceId, email, confirm = false } = {}) {
  const id = needId(audienceId, 'audienceId');
  const m = await mailchimpGetMember(c, { audienceId: id, email });
  if (!m) fail(`${str(email)} is not in that audience.`, 404);
  if (confirm !== true) return { dryRun: true, member: m, note: `Nothing changed. This would archive ${m.email} in that audience (Mailchimp can restore an archived member). Call again with confirm:true.` };
  await c.request('DELETE', `/lists/${encodeURIComponent(id)}/members/${subscriberHash(m.email)}`, { what: 'archiving the member' });
  await audit({ type: 'crm.mailchimp.member.archive', audienceId: id });
  return { dryRun: false, archived: m.email };
}
