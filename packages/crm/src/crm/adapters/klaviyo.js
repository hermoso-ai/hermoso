import { request, ok2xx } from '../http.js';
import { str, crmError, audit } from '../util.js';

export const KLAVIYO_API = 'https://a.klaviyo.com';
export const KLAVIYO_REVISION = '2026-10-15';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fail = (message, status = 400, extra = {}) => { throw crmError(message, status, { vendor: 'klaviyo', ...extra }); };

export function klaviyoScrub(text, key) {
  let s = str(text);
  if (key) s = s.split(str(key)).join('[key]');
  return s.replace(/\bpk_[A-Za-z0-9_]{6,}/g, 'pk_[hidden]');
}
/** A pasted key refused BY NAME before anything is sent, or null when it looks usable. */
export function klaviyoKeyRefusal(key) {
  const k = str(key).trim();
  if (!k) return 'Paste a Klaviyo private API key (Klaviyo ▸ Settings ▸ API keys ▸ Create Private API Key).';
  if (/^[A-Za-z0-9]{6}$/.test(k)) return 'That is Klaviyo\'s PUBLIC key (the six-character site id), which cannot read or create anything. Paste a PRIVATE key: it starts with pk_.';
  if (!/^pk_[A-Za-z0-9_]{10,}$/.test(k)) return 'That does not look like a Klaviyo private API key. A private key starts with pk_ (Klaviyo ▸ Settings ▸ API keys).';
  return null;
}
const errDetail = (data) => { const e = Array.isArray(data?.errors) ? data.errors[0] : null; return str(e?.detail || e?.title || (typeof data === 'string' ? data : '')).replace(/\s+/g, ' ').trim().slice(0, 300); };
const SCOPE_ROW = { accounts: 'Accounts', campaigns: 'Campaigns', events: 'Events', flows: 'Flows', images: 'Images', lists: 'List', metrics: 'Metrics', profiles: 'Profiles', segments: 'Segments', templates: 'Templates', subscriptions: 'Subscriptions' };
export function klaviyoScopeLabel(scope) {
  const [area, lvl] = str(scope).split(':');
  const row = SCOPE_ROW[area]; if (!row) return str(scope);
  return `${row}: ${lvl === 'write' ? 'Full Access' : 'Read Access'}`;
}
/** One sentence per failure kind. Only a key Klaviyo no longer accepts carries `reconnect`. */
export function klaviyoError(r, { scope = '', what = 'that', key = '' } = {}) {
  const st = Number(r?.status) || 0;
  const detail = klaviyoScrub(errDetail(r?.data), key);
  const code = str(Array.isArray(r?.data?.errors) && r.data.errors[0]?.code);
  const base = { vendor: 'klaviyo', vendorStatus: st, code: code || undefined };
  if (st === 401 || (st === 400 && /authenticat|api[ _-]?key/i.test(`${code} ${detail}`))) return crmError('Klaviyo no longer accepts this private key (it was deleted or revoked in Klaviyo). Paste a current key.', 401, { ...base, reconnect: true });
  if (st === 403) return crmError(`Klaviyo refused ${what}: the private key is missing the ${scope || 'needed'} scope${scope ? ` (${klaviyoScopeLabel(scope)} on Klaviyo's key screen)` : ''}. Klaviyo keys cannot be edited, so make a new private key with it and use that. Nothing was changed.`, 403, { ...base, scope });
  if (st === 429) {
    const ra = Number(r?.headers?.['retry-after']);
    return crmError(`Klaviyo's rate limit for ${what} was reached, so nothing was changed.${Number.isFinite(ra) && ra > 0 ? ` Try again in ${Math.ceil(ra)} seconds.` : ' Try again in a minute.'}`, 429, { ...base, retryAfter: Number.isFinite(ra) ? ra : null });
  }
  if (st === 409) return crmError(`Klaviyo reported a conflict on ${what}${detail ? `: ${detail}` : ''}.`, 409, { ...base, duplicateProfileId: r?.data?.errors?.[0]?.meta?.duplicate_profile_id || null });
  if (st === 404) return crmError(`Klaviyo has no ${what} with that id${detail ? ` (${detail})` : ''}.`, 404, base);
  if (st >= 400 && st < 500) return crmError(`Klaviyo refused ${what}: ${detail || `HTTP ${st}`}.`, 400, base);
  return crmError(`Klaviyo did not answer ${what} (HTTP ${st || 'no response'}). Nothing was changed; try again in a moment.`, 502, base);
}

/** createKlaviyoClient({ apiKey, fetch?, baseUrl?, revision? }) → { request(method, path, { params, body, scope, what }) } */
export function createKlaviyoClient({ apiKey, fetch = globalThis.fetch, baseUrl = KLAVIYO_API, revision = KLAVIYO_REVISION } = {}) {
  const refusal = klaviyoKeyRefusal(apiKey); if (refusal) fail(refusal);
  async function call(method, path, { params, body, scope, what } = {}) {
    const headers = { authorization: `Klaviyo-API-Key ${apiKey}`, revision, accept: 'application/vnd.api+json', ...(body !== undefined ? { 'content-type': 'application/vnd.api+json' } : {}) };
    let r;
    try { r = await request({ fetch, method, url: `${baseUrl}${path}`, params, body, headers }); }
    catch (e) { throw crmError(`Klaviyo did not answer ${what || 'that call'} (${klaviyoScrub(e.message, apiKey).slice(0, 80)}). Nothing was changed; try again in a moment.`, 502, { vendor: 'klaviyo', network: true }); }
    if (ok2xx(r)) return r.data ?? {};
    throw klaviyoError(r, { scope, what, key: apiKey });
  }
  return { vendor: 'klaviyo', request: call };
}

/** The `page[cursor]` out of a `links.next` URL, or null. */
export const klaviyoCursor = (links) => { try { const n = links?.next; return n ? (new URL(n).searchParams.get('page[cursor]') || null) : null; } catch { return null; } };
const clampInt = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/** A filter string literal (JSON-ish double quotes, backslash and quote escaped). */
export const klaviyoQuote = (s) => `"${str(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const needId = (s, what) => { const v = str(s).trim(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) fail(`${what} is required: the Klaviyo id from the matching list call.`); return v; };

/** GET /api/accounts: which account this key opens. */
export async function klaviyoIdentify(c) {
  const d = await c.request('GET', '/api/accounts', { scope: 'accounts:read', what: 'reading the account this key opens' });
  const a = (Array.isArray(d.data) ? d.data[0] : d.data) || {};
  const at = a.attributes || {}; const ci = at.contact_information || {};
  return { id: str(a.id), name: str(ci.organization_name).trim() || 'Klaviyo', senderName: str(ci.default_sender_name), senderEmail: str(ci.default_sender_email), website: str(ci.website_url), timezone: str(at.timezone), currency: str(at.preferred_currency), testAccount: at.test_account === true };
}

async function groups(c, kind, input = {}) {
  const scope = `${kind}:read`, path = `/api/${kind}`;
  const params = { 'page[size]': clampInt(input.limit, 1, 10, 10), sort: '-updated' };
  if (input.cursor) params['page[cursor]'] = str(input.cursor);
  if (input.name) params.filter = `equals(name,${klaviyoQuote(input.name)})`;
  const d = await c.request('GET', path, { params, scope, what: `reading your ${kind}` });
  const rows = [];
  for (const x of (d.data || [])) {
    const at = x.attributes || {};
    let profileCount = null;
    if (input.counts !== false) {
      try { const one = await c.request('GET', `${path}/${encodeURIComponent(x.id)}`, { params: { [`additional-fields[${kind === 'lists' ? 'list' : 'segment'}]`]: 'profile_count' }, scope, what: `the profile count of ${at.name || x.id}` }); profileCount = Number.isFinite(one?.data?.attributes?.profile_count) ? one.data.attributes.profile_count : null; }
      catch (e) { if (e.status === 401) throw e; profileCount = null; }
    }
    rows.push({ id: x.id, name: at.name || '', created: at.created || null, updated: at.updated || null, profileCount, ...(kind === 'lists' ? { optIn: at.opt_in_process || null } : { isActive: at.is_active ?? null, isProcessing: at.is_processing ?? null, isStarred: at.is_starred ?? null }) });
  }
  return { count: rows.length, [kind]: rows, nextCursor: klaviyoCursor(d.links) };
}
export const klaviyoLists = (c, input) => groups(c, 'lists', input);
export const klaviyoSegments = (c, input) => groups(c, 'segments', input);
/** POST /api/lists — create a list by name. */
export async function klaviyoCreateList(c, { name } = {}) {
  const n = str(name).trim(); if (!n) fail('A list needs a name.');
  const d = await c.request('POST', '/api/lists', { body: { data: { type: 'list', attributes: { name: n.slice(0, 100) } } }, scope: 'lists:write', what: 'creating the list' });
  await audit({ type: 'crm.klaviyo.list.create', listId: d?.data?.id || null });
  return { id: d?.data?.id || null, name: d?.data?.attributes?.name || n };
}

export const klaviyoProfileRow = (p) => { const a = p?.attributes || {}; return { id: str(p?.id), email: str(a.email), phone: str(a.phone_number), firstName: str(a.first_name), lastName: str(a.last_name), organization: str(a.organization), title: str(a.title), externalId: a.external_id ?? null, properties: a.properties || {}, created: a.created || null, updated: a.updated || null }; };
/** One page of profiles (cursor pagination), optionally filtered by email or updated-since. */
export async function klaviyoProfiles(c, input = {}) {
  const filters = [];
  if (input.email) filters.push(`equals(email,${klaviyoQuote(str(input.email).trim().toLowerCase())})`);
  if (input.updatedSince) { const t = Date.parse(str(input.updatedSince)); if (!Number.isFinite(t)) fail('updatedSince is a date.'); filters.push(`greater-than(updated,${new Date(t).toISOString()})`); }
  const params = { 'page[size]': clampInt(input.limit, 1, 100, 20), ...(input.cursor ? { 'page[cursor]': str(input.cursor) } : {}), ...(filters.length ? { filter: filters.length === 1 ? filters[0] : `and(${filters.join(',')})` } : {}) };
  const d = await c.request('GET', '/api/profiles', { params, scope: 'profiles:read', what: 'reading profiles' });
  return { count: (d.data || []).length, profiles: (d.data || []).map(klaviyoProfileRow), nextCursor: klaviyoCursor(d.links) };
}
/** Every profile matching the filter, following cursors up to `max`. */
export async function klaviyoAllProfiles(c, input = {}, { max = 10000 } = {}) {
  const out = []; let cursor = null;
  do {
    const p = await klaviyoProfiles(c, { ...input, limit: 100, cursor });
    out.push(...p.profiles); cursor = p.nextCursor;
  } while (cursor && out.length < max);
  return { profiles: out.slice(0, max), capped: !!cursor };
}
/** The profile with this email, or null. */
export async function klaviyoFindProfile(c, email) {
  const e = str(email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('Not an email address.');
  return (await klaviyoProfiles(c, { email: e, limit: 1 })).profiles[0] || null;
}
/**
 * POST /api/profile-import — create or update a profile keyed by email (or phone / external id). This does NOT
 * subscribe anyone. input: { email, phone?, firstName?, lastName?, organization?, title?, externalId?, properties? }
 */
export async function klaviyoUpsertProfile(c, { email, phone, firstName, lastName, organization, title, externalId, properties } = {}) {
  const e = str(email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('Not an email address.');
  const attributes = { email: e, ...(phone ? { phone_number: str(phone) } : {}), ...(firstName ? { first_name: str(firstName).slice(0, 100) } : {}), ...(lastName ? { last_name: str(lastName).slice(0, 100) } : {}), ...(organization ? { organization: str(organization).slice(0, 200) } : {}), ...(title ? { title: str(title).slice(0, 200) } : {}), ...(externalId ? { external_id: str(externalId) } : {}), ...(properties && Object.keys(properties).length ? { properties } : {}) };
  const d = await c.request('POST', '/api/profile-import', { body: { data: { type: 'profile', attributes } }, scope: 'profiles:write', what: 'saving the profile' });
  await audit({ type: 'crm.klaviyo.profile.upsert', profileId: d?.data?.id || null });
  return { id: d?.data?.id || null, profile: d?.data ? klaviyoProfileRow(d.data) : null };
}
/** POST /api/lists/{id}/relationships/profiles — at most 1,000 profiles a call, so larger sets go in batches. */
export async function klaviyoAddToList(c, listId, profileIds) {
  const id = needId(listId, 'listId');
  const ids = [...new Set([].concat(profileIds || []).map((s) => str(s).trim()).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 1000) await c.request('POST', `/api/lists/${encodeURIComponent(id)}/relationships/profiles`, { body: { data: ids.slice(i, i + 1000).map((p) => ({ type: 'profile', id: p })) }, scope: 'lists:write', what: 'adding the profiles to the list' });
  if (ids.length) await audit({ type: 'crm.klaviyo.list.add', listId: id, profiles: ids.length });
  return { added: ids.length };
}
/** DELETE /api/lists/{id}/relationships/profiles — the same batching. Removing from a list is not unsubscribing. */
export async function klaviyoRemoveFromList(c, listId, profileIds) {
  const id = needId(listId, 'listId');
  const ids = [...new Set([].concat(profileIds || []).map((s) => str(s).trim()).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 1000) await c.request('DELETE', `/api/lists/${encodeURIComponent(id)}/relationships/profiles`, { body: { data: ids.slice(i, i + 1000).map((p) => ({ type: 'profile', id: p })) }, scope: 'lists:write', what: 'removing the profiles from the list' });
  if (ids.length) await audit({ type: 'crm.klaviyo.list.remove', listId: id, profiles: ids.length });
  return { removed: ids.length };
}

/**
 * POST /api/events — record a custom event (a metric by name) on a profile by email. `value` is the event's monetary
 * value; `uniqueId` makes a retry idempotent (Klaviyo de-duplicates on it). Answers 202 with no body.
 * input: { email, metric, properties?, value?, valueCurrency?, time?, uniqueId?, profile? (extra profile attributes) }
 */
export async function klaviyoCreateEvent(c, input = {}) {
  const e = str(input.email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) fail('Not an email address.');
  const metric = str(input.metric).trim(); if (!metric) fail('Name the event: metric is its name, e.g. "Lead Qualified".');
  if (metric.length > 128) fail('A metric name is at most 128 characters.');
  const attributes = {
    properties: input.properties && typeof input.properties === 'object' ? input.properties : {},
    metric: { data: { type: 'metric', attributes: { name: metric } } },
    profile: { data: { type: 'profile', attributes: { email: e, ...(input.profile && typeof input.profile === 'object' ? input.profile : {}) } } },
  };
  if (input.value != null && input.value !== '') { const v = Number(input.value); if (!Number.isFinite(v)) fail('value is a number.'); attributes.value = v; }
  if (input.valueCurrency) { const cur = str(input.valueCurrency).trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(cur)) fail('valueCurrency is a 3-letter code such as USD.'); attributes.value_currency = cur; }
  if (input.time) { const t = Date.parse(str(input.time)); if (!Number.isFinite(t)) fail('time is a date and time.'); attributes.time = new Date(t).toISOString(); }
  if (input.uniqueId) attributes.unique_id = str(input.uniqueId).slice(0, 255);
  await c.request('POST', '/api/events', { body: { data: { type: 'event', attributes } }, scope: 'events:write', what: 'recording the event' });
  await audit({ type: 'crm.klaviyo.event', metric });
  return { recorded: true, metric, ...(attributes.unique_id ? { uniqueId: attributes.unique_id } : {}) };
}
