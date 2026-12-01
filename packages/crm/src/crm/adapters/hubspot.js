import { request, ok2xx, formBody, scrubBearer } from '../http.js';
import { str, crmError, audit } from '../util.js';
import { normActivity, activityHeadline } from '../activity.js';

export const HUBSPOT_API = 'https://api.hubapi.com';
export const HUBSPOT_TOKEN_URL = 'https://api.hubapi.com/oauth/v1/token';
export const HUBSPOT_CONTACT_PROPS = Object.freeze(['email', 'firstname', 'lastname', 'lifecyclestage', 'hs_lead_status', 'createdate', 'hs_analytics_source', 'hs_analytics_source_data_1', 'hs_analytics_source_data_2', 'phone', 'company', 'website']);
export const HUBSPOT_DEAL_PROPS = Object.freeze(['amount', 'dealname', 'dealstage', 'pipeline', 'closedate', 'createdate', 'hs_analytics_source', 'hs_analytics_source_data_1', 'hs_analytics_source_data_2', 'hubspot_owner_id', 'deal_currency_code', 'hs_lastmodifieddate']);
export const HUBSPOT_COMPANY_PROPS = Object.freeze(['name', 'domain', 'website', 'industry', 'numberofemployees', 'annualrevenue', 'lifecyclestage', 'hs_lead_status', 'country', 'city', 'hubspot_owner_id', 'createdate', 'hs_analytics_source', 'hs_analytics_source_data_1', 'hs_analytics_source_data_2', 'num_associated_contacts', 'num_associated_deals', 'total_revenue', 'linkedin_company_page']);
export const HUBSPOT_ASSOC = Object.freeze({
  notes: { contact: 202, deal: 214 }, calls: { contact: 194, deal: 206 }, emails: { contact: 198, deal: 210 },
  meetings: { contact: 200, deal: 212 }, tasks: { contact: 204, deal: 216 }, deals: { contact: 3 },
});
export const HUBSPOT_DEAL_FIELDS = Object.freeze({ name: 'dealname', stage: 'dealstage', amount: 'amount', closeDate: 'closedate', ownerId: 'hubspot_owner_id', currency: 'deal_currency_code', pipeline: 'pipeline' });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * HubSpot's error envelope {status:'error', message, category, errors:[{message, context}]} → one thrown error with our
 * status. errors[] is where a validation refusal names the field, so it is appended to the top-level sentence.
 */
export function hubspotError(r) {
  const st = Number(r?.status) || 502, d = r?.data && typeof r.data === 'object' ? r.data : {};
  const named = Array.isArray(d.errors) ? d.errors.map((x) => str(x?.message)).filter(Boolean).join('; ') : '';
  const top = str(d.message || d.error_description || d.error || (typeof r?.data === 'string' ? r.data : '') || 'HubSpot call failed');
  const msg = scrubBearer(named && !top.includes(named) ? `${top}: ${named}` : top).slice(0, 500);
  const base = { vendor: 'hubspot', vendorStatus: st, body: r?.data };
  if (st === 401) return crmError('HubSpot no longer accepts this connection. Reconnect HubSpot (a new token or a new sign-in).', 401, { ...base, reconnect: true });
  if (st === 403) return crmError(`HubSpot refused that call: ${msg}. The token or the connected user lacks a scope for it.`, 403, base);
  if (st === 404) return crmError(`HubSpot has no such record (${msg}).`, 404, base);
  if (st === 409) return crmError(`HubSpot reported a conflict: ${msg}`, 409, base);
  if (st === 429) return crmError('HubSpot is rate-limiting this account right now (its limits are per 10 seconds and per day). The connection is fine; wait a few seconds and try again.', 429, { ...base, retryAfter: Number(r?.headers?.['retry-after']) || null });
  return crmError(msg, st >= 500 ? 502 : st, base);
}

/**
 * createHubSpotClient({ accessToken, refreshToken?, clientId?, clientSecret?, fetch?, baseUrl?, onTokens? })
 * → { api(method, path, { params, body }) → parsed body, refresh() }
 */
export function createHubSpotClient({ accessToken, refreshToken = '', clientId = '', clientSecret = '', fetch = globalThis.fetch, baseUrl = HUBSPOT_API, tokenUrl = HUBSPOT_TOKEN_URL, onTokens = null } = {}) {
  if (!accessToken && !refreshToken) throw new TypeError('createHubSpotClient needs an accessToken (or a refreshToken with clientId and clientSecret)');
  let token = accessToken || '';
  let refreshing = null;
  async function refresh() {
    if (!refreshToken || !clientId || !clientSecret) return null;
    if (!refreshing) refreshing = (async () => {
      const r = await request({ fetch, method: 'POST', url: tokenUrl, form: true, body: formBody({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
      if (!ok2xx(r) || !r.data?.access_token) throw crmError('HubSpot would not renew this connection. Reconnect HubSpot.', 401, { vendor: 'hubspot', reconnect: true, body: r.data });
      token = r.data.access_token;
      if (r.data.refresh_token) refreshToken = r.data.refresh_token;
      if (typeof onTokens === 'function') await onTokens({ accessToken: token, refreshToken, expiresIn: Number(r.data.expires_in) || 1800 });
      return token;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function api(method, path, { params, body } = {}) {
    if (!token) await refresh();
    const call = () => request({ fetch, method, url: `${baseUrl}${path}`, params, body, headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
    let r;
    try { r = await call(); } catch (e) { throw crmError(`HubSpot did not answer (${e.message}). Try again in a moment.`, 502, { vendor: 'hubspot', network: true }); }
    if (r.status === 401 && refreshToken && clientId) {
      await refresh();
      try { r = await call(); } catch (e) { throw crmError(`HubSpot did not answer (${e.message}). Try again in a moment.`, 502, { vendor: 'hubspot', network: true }); }
    }
    if (ok2xx(r)) return r.data ?? {};
    throw hubspotError(r);
  }
  return { vendor: 'hubspot', api, refresh };
}

export const hubspotContactRow = (c) => { const p = c?.properties || {}; return { id: str(c?.id), email: p.email || '', firstName: p.firstname || '', lastName: p.lastname || '', lifecycleStage: p.lifecyclestage || '', leadStatus: p.hs_lead_status || '', createdAt: p.createdate || c?.createdAt || '', source: p.hs_analytics_source || '', sourceDetail1: p.hs_analytics_source_data_1 || '', sourceDetail2: p.hs_analytics_source_data_2 || '', phone: p.phone || '', company: p.company || '', website: p.website || '' }; };

/** One page of contacts, or a search (email / first / last name, partial match). → { contacts[], after } */
export async function hubspotListContacts(c, input = {}) {
  const limit = Math.min(100, Math.max(1, Number(input.limit) || 25));
  const q = str(input.search).trim();
  let page;
  if (q) {
    const term = /[*]/.test(q) ? q : `*${q}*`;
    page = await c.api('POST', '/crm/v3/objects/contacts/search', { body: { filterGroups: ['email', 'firstname', 'lastname'].map((propertyName) => ({ filters: [{ propertyName, operator: 'CONTAINS_TOKEN', value: term }] })), properties: HUBSPOT_CONTACT_PROPS, limit, ...(input.after ? { after: str(input.after) } : {}), sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }] } });
  } else {
    page = await c.api('GET', '/crm/v3/objects/contacts', { params: { limit, properties: HUBSPOT_CONTACT_PROPS.join(','), ...(input.after ? { after: str(input.after) } : {}) } });
  }
  return { count: (page?.results || []).length, contacts: (page?.results || []).map(hubspotContactRow), after: page?.paging?.next?.after || null };
}
/** Every contact, following `paging.next.after`, up to `max`. → { contacts[], capped } */
export async function hubspotAllContacts(c, { max = 10000, search = '' } = {}) {
  const out = []; let after = null;
  do {
    const p = await hubspotListContacts(c, { limit: 100, after, search });
    out.push(...p.contacts); after = p.after;
    if (out.length >= max) return { contacts: out.slice(0, max), capped: !!after || out.length > max };
  } while (after);
  return { contacts: out, capped: false };
}
export async function hubspotGetContact(c, id) {
  return hubspotContactRow(await c.api('GET', `/crm/v3/objects/contacts/${encodeURIComponent(str(id))}`, { params: { properties: HUBSPOT_CONTACT_PROPS.join(',') } }));
}
/** PURE: the existing contact id out of HubSpot's 409 ("Contact already exists. Existing ID: 12345"), or null. */
export function hubspotExistingId(e) {
  if (e?.status !== 409 && e?.vendorStatus !== 409) return null;
  const body = e?.body || {};
  const ctxIds = [].concat(...(body?.errors || []).map((x) => [].concat(x?.context?.existingId || [], x?.context?.objectId || [])));
  const m = str(body?.message || e?.message).match(/Existing ID:\s*(\d+)/i);
  const id = str(ctxIds[0] || (m && m[1])).trim();
  return /^\d+$/.test(id) ? id : null;
}
/**
 * CREATE, OR UPDATE THE ONE THAT ALREADY EXISTS, keyed by email. HubSpot answers a duplicate email with 409 and the
 * existing id; that id turns this into an upsert. input: { email, firstname?, lastname?, phone?, company?, website?,
 * lifecyclestage?, hs_lead_status?, message?, hubspotOwnerId?, properties? } → { action: 'created'|'updated', contact }
 */
export async function hubspotUpsertContact(c, input = {}) {
  const email = str(input.email).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw crmError('Pass a valid email: it is the key HubSpot de-duplicates contacts on.', 400);
  const props = { email };
  for (const k of ['firstname', 'lastname', 'phone', 'company', 'website', 'lifecyclestage', 'hs_lead_status', 'message']) if (input[k] != null && str(input[k]).trim()) props[k] = str(input[k]).trim();
  for (const [k, v] of Object.entries(input.properties || {})) if (v != null && /^[a-z0-9_]+$/.test(k)) props[k] = str(v);
  const owner = input.hubspotOwnerId ?? input.ownerId;
  if (owner != null && str(owner).trim()) { const o = str(owner).trim(); if (!/^\d{1,20}$/.test(o)) throw crmError('hubspotOwnerId must be a HubSpot owner id (digits), not an email or a user id.', 400); props.hubspot_owner_id = o; }
  let id, action;
  try { const r = await c.api('POST', '/crm/v3/objects/contacts', { body: { properties: props } }); id = str(r?.id); action = 'created'; }
  catch (e) {
    const existing = hubspotExistingId(e);
    if (!existing) throw e;
    const { email: _key, ...patch } = props;
    const r = await c.api('PATCH', `/crm/v3/objects/contacts/${existing}`, { body: { properties: Object.keys(patch).length ? patch : { email } } });
    id = str(r?.id || existing); action = 'updated';
  }
  const contact = await hubspotGetContact(c, id);
  await audit({ type: `crm.hubspot.contact.${action}`, contactId: id });
  return { action, contact };
}
/** A contact named by id or by email → its id (an email is looked up; a miss is said, never guessed). */
export async function hubspotContactIdOf(c, ref) {
  const r = str(ref).trim(); if (!r) return '';
  if (/^\d+$/.test(r)) return r;
  if (!EMAIL_RE.test(r)) throw crmError('contact is a HubSpot contact id or the contact\'s email address.', 400);
  const page = await c.api('POST', '/crm/v3/objects/contacts/search', { body: { filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: r.toLowerCase() }] }], properties: ['email'], limit: 1 } });
  const id = page?.results?.[0]?.id; if (!id) throw crmError(`No HubSpot contact has the email ${r}.`, 404);
  return str(id);
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export const hubspotOwnerRow = (o) => ({ id: str(o?.id ?? ''), name: [o?.firstName, o?.lastName].filter(Boolean).join(' ').trim() || o?.email || `owner ${o?.id}`, email: o?.email || '', archived: !!o?.archived, teams: (Array.isArray(o?.teams) ? o.teams : []).map((t) => ({ id: str(t?.id ?? ''), name: t?.name || '', primary: !!t?.primary })), userId: o?.userId != null ? str(o.userId) : null });
export const hubspotCompanyRow = (co, owners = null) => { const p = co?.properties || {}; const ownerId = p.hubspot_owner_id ? str(p.hubspot_owner_id) : null; return { id: str(co?.id), name: p.name || '', domain: p.domain || '', website: p.website || '', industry: p.industry || '', employees: num(p.numberofemployees), annualRevenue: num(p.annualrevenue), lifecycleStage: p.lifecyclestage || '', leadStatus: p.hs_lead_status || '', country: p.country || '', city: p.city || '', ownerId, ownerName: ownerId ? (owners?.get(ownerId)?.name || null) : null, createdAt: p.createdate || '', source: p.hs_analytics_source || '', sourceDetail1: p.hs_analytics_source_data_1 || '', sourceDetail2: p.hs_analytics_source_data_2 || '', contacts: num(p.num_associated_contacts), deals: num(p.num_associated_deals), totalRevenue: num(p.total_revenue), linkedinPage: p.linkedin_company_page || '' }; };
/** Every owner page (`archived: true` for deactivated users). → { owners[], capped } */
export async function hubspotOwners(c, { archived = false, maxPages = 10 } = {}) {
  const out = []; let after = null;
  for (let i = 0; i < maxPages; i++) {
    const page = await c.api('GET', '/crm/v3/owners', { params: { limit: 100, ...(archived ? { archived: true } : {}), ...(after ? { after } : {}) } });
    out.push(...(page?.results || []).map(hubspotOwnerRow));
    after = page?.paging?.next?.after || null; if (!after) return { owners: out, capped: false };
  }
  return { owners: out, capped: true };
}
/** Owner names for a report: a failed read never fails the report it decorates. → { map|null, error? } */
export async function hubspotOwnersMapSafe(c) {
  try {
    const { owners } = await hubspotOwners(c);
    const [arch] = await Promise.allSettled([hubspotOwners(c, { archived: true })]);
    const all = [...owners, ...(arch.status === 'fulfilled' ? arch.value.owners : [])];
    return { map: new Map(all.map((o) => [o.id, o])) };
  } catch (e) { return { map: null, error: `Owner names could not be read from HubSpot (${e.message}); owners are shown by id.` }; }
}
export async function hubspotListCompanies(c, input = {}) {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(input.limit) || 25)));
  const q = str(input.search).trim().slice(0, 200);
  const filters = [];
  if (input.lifecycleStage != null && str(input.lifecycleStage).trim()) { const v = str(input.lifecycleStage).trim(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) throw crmError('lifecycleStage must be a HubSpot lifecycle stage internal value, e.g. lead, opportunity, customer.', 400); filters.push({ propertyName: 'lifecyclestage', operator: 'EQ', value: v }); }
  const owner = input.hubspotOwnerId ?? input.ownerId;
  if (owner != null && str(owner).trim()) { const v = str(owner).trim(); if (!/^\d{1,20}$/.test(v)) throw crmError('hubspotOwnerId must be a HubSpot owner id (digits).', 400); filters.push({ propertyName: 'hubspot_owner_id', operator: 'EQ', value: v }); }
  if (input.industry != null && str(input.industry).trim()) { const v = str(input.industry).trim(); if (!/^[A-Z0-9_]{1,80}$/.test(v)) throw crmError('industry must be HubSpot\'s internal industry value, e.g. COMPUTER_SOFTWARE.', 400); filters.push({ propertyName: 'industry', operator: 'EQ', value: v }); }
  if (input.createdSince) { const ms = Date.parse(str(input.createdSince)); if (!Number.isFinite(ms)) throw crmError('createdSince must be a YYYY-MM-DD date.', 400); filters.push({ propertyName: 'createdate', operator: 'GTE', value: String(ms) }); }
  const page = q || filters.length
    ? await c.api('POST', '/crm/v3/objects/companies/search', { body: { ...(q ? { query: q } : {}), ...(filters.length ? { filterGroups: [{ filters }] } : {}), properties: HUBSPOT_COMPANY_PROPS, limit, ...(input.after ? { after: str(input.after) } : {}), sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }] } })
    : await c.api('GET', '/crm/v3/objects/companies', { params: { limit, properties: HUBSPOT_COMPANY_PROPS.join(','), ...(input.after ? { after: str(input.after) } : {}) } });
  const raw = page?.results || [];
  const owners = raw.some((x) => x?.properties?.hubspot_owner_id) ? await hubspotOwnersMapSafe(c) : null;
  const companies = raw.map((x) => hubspotCompanyRow(x, owners?.map || null));
  return { count: companies.length, total: typeof page?.total === 'number' ? page.total : null, companies, domains: [...new Set(companies.map((x) => x.domain.toLowerCase()).filter(Boolean))], after: page?.paging?.next?.after || null, ...(owners?.error ? { ownersNote: owners.error } : {}) };
}

/** A deal create or update → { properties }. A named field and its native name in `properties` cannot both be given. */
export function hubspotDealPatch(input = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const props = {};
  const fail = (error) => ({ ok: false, error });
  if (i.name != null) { const n = str(i.name).trim(); if (!n || n.length > 120) return fail('name is 1 to 120 characters.'); props.dealname = n; }
  if (i.stage != null) { const s = str(i.stage).trim(); if (!s || s.length > 100) return fail('stage is the HubSpot stage id (the pipelines list carries them).'); props.dealstage = s; }
  if (i.amount !== undefined) { if (i.amount === null) props.amount = ''; else { const a = Number(i.amount); if (!Number.isFinite(a)) return fail('amount is a number (null clears it).'); props.amount = String(a); } }
  if (i.closeDate !== undefined) { if (i.closeDate === null) props.closedate = ''; else { const s = str(i.closeDate).trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s))) return fail('closeDate is a date like 2026-12-31 (null clears it).'); props.closedate = `${s}T00:00:00.000Z`; } }
  if (i.ownerId != null) props.hubspot_owner_id = str(i.ownerId).trim();
  if (i.currency != null) { const cur = str(i.currency).trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(cur)) return fail('currency is a three-letter ISO 4217 code, e.g. USD.'); props.deal_currency_code = cur; }
  if (i.pipeline != null) props.pipeline = str(i.pipeline).trim();
  const extra = i.properties && typeof i.properties === 'object' && !Array.isArray(i.properties) ? i.properties : {};
  if (Object.keys(extra).length > 50) return fail('properties holds at most 50 fields.');
  for (const [k, v] of Object.entries(extra)) {
    if (!/^[a-z0-9_]{1,100}$/.test(k)) return fail(`properties.${k.slice(0, 40)}: a HubSpot property's internal name is lower-case letters, digits and underscores.`);
    if (Object.prototype.hasOwnProperty.call(props, k)) return fail(`${k} is given twice (once as a named field, once in properties).`);
    props[k] = v == null ? '' : str(v);
  }
  if (!Object.keys(props).length) return fail('Pass at least one thing to change: stage, amount, closeDate, ownerId, name, currency or properties.');
  return { ok: true, body: { properties: props } };
}
export function hubspotDealRow(d = {}) {
  const p = d.properties || {};
  return { id: str(d.id), name: str(p.dealname), stage: str(p.dealstage), pipeline: str(p.pipeline), amount: p.amount === '' || p.amount == null ? null : Number(p.amount), currency: str(p.deal_currency_code), closeDate: p.closedate ? str(p.closedate).slice(0, 10) : null, ownerId: str(p.hubspot_owner_id), createdAt: str(p.createdate || d.createdAt), updatedAt: str(p.hs_lastmodifieddate || d.updatedAt) };
}
export async function hubspotGetDeal(c, id) {
  const did = str(id).trim(); if (!/^\d+$/.test(did)) throw crmError('Pass dealId: the HubSpot deal id.', 400);
  return hubspotDealRow(await c.api('GET', `/crm/v3/objects/deals/${encodeURIComponent(did)}`, { params: { properties: HUBSPOT_DEAL_PROPS.join(',') } }));
}
/** Create a deal (name, stage and pipeline are what HubSpot requires), associated to a contact when given. Read back. */
export async function hubspotCreateDeal(c, input = {}) {
  if (!str(input.name).trim()) throw crmError('A new deal needs a name.', 400);
  if (!str(input.stage).trim()) throw crmError('A new deal needs its stage (a HubSpot stage id from the pipelines list).', 400);
  const p = hubspotDealPatch({ pipeline: 'default', ...input }); if (!p.ok) throw crmError(p.error, 400);
  const contactId = input.contact != null || input.contactId != null ? await hubspotContactIdOf(c, input.contact ?? input.contactId) : '';
  const body = { ...p.body, ...(contactId ? { associations: [{ to: { id: contactId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: HUBSPOT_ASSOC.deals.contact }] }] } : {}) };
  const r = await c.api('POST', '/crm/v3/objects/deals', { body });
  if (!r?.id) throw crmError('HubSpot answered without an id for the deal, so it cannot be confirmed.', 502);
  const deal = await hubspotGetDeal(c, r.id);
  await audit({ type: 'crm.hubspot.deal.create', dealId: deal.id });
  return { deal, contactId: contactId || null };
}
/** Change a deal, then read it back. A 403 means the token lacks crm.objects.deals.write. */
export async function hubspotUpdateDeal(c, dealId, input = {}) {
  const did = str(dealId).trim(); if (!/^\d+$/.test(did)) throw crmError('Pass dealId: the HubSpot deal id.', 400);
  const p = hubspotDealPatch(input); if (!p.ok) throw crmError(p.error, 400);
  try { await c.api('PATCH', `/crm/v3/objects/deals/${encodeURIComponent(did)}`, { body: p.body }); }
  catch (e) { if (e.status === 403) throw crmError(`Changing a HubSpot deal needs the crm.objects.deals.write scope, which this connection does not hold. Nothing was changed. (HubSpot said: ${str(e.message).slice(0, 200)})`, 403, { code: 'hubspot_deals_write_scope' }); throw e; }
  const deal = await hubspotGetDeal(c, did);
  await audit({ type: 'crm.hubspot.deal.update', dealId: did, fields: Object.keys(p.body.properties) });
  return { deal };
}
/** Deals created between `since` and `until` (ms or dates), following pagination up to `max`. → { deals[] (raw), capped } */
export async function hubspotSearchDeals(c, { since, until, stage = '', pipeline = '', max = 2000 } = {}) {
  const s = typeof since === 'number' ? since : Date.parse(str(since)), u = typeof until === 'number' ? until : Date.parse(str(until));
  const filters = [];
  if (Number.isFinite(s)) filters.push({ propertyName: 'createdate', operator: 'GTE', value: String(s) });
  if (Number.isFinite(u)) filters.push({ propertyName: 'createdate', operator: 'LTE', value: String(u) });
  if (stage) filters.push({ propertyName: 'dealstage', operator: 'EQ', value: str(stage) });
  if (pipeline) filters.push({ propertyName: 'pipeline', operator: 'EQ', value: str(pipeline) });
  const deals = []; let after = null;
  for (let i = 0; i < 50; i++) {
    const page = await c.api('POST', '/crm/v3/objects/deals/search', { body: { ...(filters.length ? { filterGroups: [{ filters }] } : {}), properties: HUBSPOT_DEAL_PROPS, limit: 100, ...(after ? { after } : {}), sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }] } });
    deals.push(...(page?.results || []));
    after = page?.paging?.next?.after || null;
    if (!after) return { deals, capped: false };
    if (deals.length >= max) return { deals, capped: true };
  }
  return { deals, capped: true };
}
/** PURE: deals grouped by stage, by source and by month, with stage labels resolved through the pipelines list. */
export function hubspotDealsRollup(deals, pipelines = []) {
  const stage = {};
  for (const p of pipelines) for (const st of (p.stages || [])) stage[st.id] = { label: st.label || st.id, pipeline: p.label || p.id, won: (st.metadata?.isClosed === 'true' || st.metadata?.isClosed === true) && Number(st.metadata?.probability) === 1 };
  const amt = (d) => Number(d?.properties?.amount) || 0;
  const byStage = {}, bySource = {}, monthly = {};
  let total = 0, wonN = 0, wonAmt = 0;
  const month = (m) => { monthly[m] = monthly[m] || { month: m, created: 0, createdAmount: 0, closedWon: 0, closedWonAmount: 0 }; return monthly[m]; };
  for (const d of deals) {
    const p = d.properties || {}; const sInfo = stage[p.dealstage] || { label: p.dealstage || '(no stage)', pipeline: p.pipeline || '', won: false };
    const sk = `${sInfo.pipeline ? `${sInfo.pipeline} / ` : ''}${sInfo.label}`; byStage[sk] = byStage[sk] || { stage: sInfo.label, pipeline: sInfo.pipeline, count: 0, amount: 0 }; byStage[sk].count++; byStage[sk].amount += amt(d);
    const src = p.hs_analytics_source || '(unknown)'; bySource[src] = bySource[src] || { source: src, count: 0, amount: 0 }; bySource[src].count++; bySource[src].amount += amt(d);
    const cm = str(p.createdate).slice(0, 7); if (cm) { const r = month(cm); r.created++; r.createdAmount += amt(d); }
    if (sInfo.won) { wonN++; wonAmt += amt(d); const wm = str(p.closedate || p.createdate).slice(0, 7); if (wm) { const r = month(wm); r.closedWon++; r.closedWonAmount += amt(d); } }
    total += amt(d);
  }
  const r2 = (x) => +Number(x).toFixed(2);
  return {
    byStage: Object.values(byStage).map((x) => ({ ...x, amount: r2(x.amount) })).sort((a, b) => b.amount - a.amount),
    bySource: Object.values(bySource).map((x) => ({ ...x, amount: r2(x.amount) })).sort((a, b) => b.amount - a.amount),
    monthly: Object.values(monthly).map((x) => ({ ...x, createdAmount: r2(x.createdAmount), closedWonAmount: r2(x.closedWonAmount) })).sort((a, b) => (a.month < b.month ? -1 : 1)),
    totals: { deals: deals.length, amount: r2(total), closedWon: wonN, closedWonAmount: r2(wonAmt) },
  };
}
/** PURE: deals by original source → drill-down 1 (the platform) → drill-down 2 (the campaign or keyword). */
export function hubspotDealsByCampaign(deals = []) {
  const out = {};
  for (const d of deals) {
    const p = d?.properties || {};
    const source = p.hs_analytics_source || '(unknown)', platform = p.hs_analytics_source_data_1 || '(none)', campaign = p.hs_analytics_source_data_2 || '(none)';
    const k = `${source}\u0000${platform}\u0000${campaign}`;
    out[k] = out[k] || { source, platform, campaign, count: 0, amount: 0 };
    out[k].count++; out[k].amount += Number(p.amount) || 0;
  }
  return Object.values(out).map((x) => ({ ...x, amount: +x.amount.toFixed(2) })).sort((a, b) => b.amount - a.amount || b.count - a.count);
}
/** PURE: deals grouped by owner (count + amount); an unknown or unreadable owner keeps its id. */
export function hubspotDealsByOwner(deals, owners = null) {
  const by = {};
  for (const d of deals) {
    const p = d?.properties || {}; const id = p.hubspot_owner_id ? str(p.hubspot_owner_id) : '';
    const k = id || '(unassigned)';
    by[k] = by[k] || { ownerId: id || null, owner: id ? (owners?.get(id)?.name || `owner ${id}`) : '(unassigned)', count: 0, amount: 0 };
    by[k].count++; by[k].amount += Number(p.amount) || 0;
  }
  return Object.values(by).map((x) => ({ ...x, amount: +x.amount.toFixed(2) })).sort((a, b) => b.amount - a.amount || b.count - a.count);
}
/** Deals created in a window (default the last 90 days) by stage, source, month, campaign and owner. */
export async function hubspotDealsReport(c, input = {}, { now = Date.now() } = {}) {
  const sinceMs = input.since ? Date.parse(input.since) : now - 90 * 86400_000;
  const untilMs = input.until ? Date.parse(input.until) + 86400_000 - 1 : now;
  if (!Number.isFinite(sinceMs) || !Number.isFinite(untilMs) || sinceMs >= untilMs) throw crmError('since / until must be YYYY-MM-DD dates with since before until.', 400);
  const pipelines = (await c.api('GET', '/crm/v3/pipelines/deals'))?.results || [];
  const { deals, capped } = await hubspotSearchDeals(c, { since: sinceMs, until: untilMs });
  const owners = deals.some((d) => d?.properties?.hubspot_owner_id) ? await hubspotOwnersMapSafe(c) : null;
  return { since: new Date(sinceMs).toISOString().slice(0, 10), until: new Date(untilMs).toISOString().slice(0, 10), ...hubspotDealsRollup(deals, pipelines), byCampaign: hubspotDealsByCampaign(deals), byOwner: hubspotDealsByOwner(deals, owners?.map || null), ...(owners?.error ? { ownersNote: owners.error } : {}), pipelines: pipelines.map((p) => ({ id: str(p.id), label: str(p.label), stages: (p.stages || []).map((s) => ({ id: str(s.id), label: str(s.label) })) })), capped };
}

const esc = (s) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** PURE: one validated activity → the engagement object type and its create body, associated to the contact (and deal). */
export function hubspotActivityBody(act, { contactId = '', dealId = '' } = {}) {
  const type = { note: 'notes', call: 'calls', email: 'emails', meeting: 'meetings', task: 'tasks' }[act.type];
  const ts = new Date(act.at).toISOString(), head = activityHeadline(act);
  const dir = act.direction === 'inbound';
  let properties;
  if (type === 'notes') properties = { hs_timestamp: ts, hs_note_body: `${act.subject ? `<b>${esc(act.subject)}</b><br>` : act.channel !== 'other' ? `<b>${esc(head)}</b><br>` : ''}${esc(act.body).replace(/\n/g, '<br>')}` };
  else if (type === 'calls') properties = { hs_timestamp: ts, hs_call_title: head, hs_call_body: act.body, hs_call_status: 'COMPLETED', ...(act.direction ? { hs_call_direction: dir ? 'INBOUND' : 'OUTBOUND' } : {}), ...(act.durationMs ? { hs_call_duration: String(act.durationMs) } : {}) };
  else if (type === 'emails') properties = { hs_timestamp: ts, hs_email_subject: head, hs_email_text: act.body, hs_email_status: 'SENT', hs_email_direction: dir ? 'INCOMING_EMAIL' : 'EMAIL' };
  else if (type === 'meetings') properties = { hs_timestamp: ts, hs_meeting_title: head, hs_meeting_body: act.body, hs_meeting_start_time: ts, hs_meeting_end_time: new Date(act.at + (act.durationMs || 30 * 60000)).toISOString(), hs_meeting_outcome: 'COMPLETED' };
  else properties = { hs_timestamp: new Date(act.dueAt).toISOString(), hs_task_subject: head, hs_task_body: act.body, hs_task_status: 'NOT_STARTED', ...(act.ownerId ? { hubspot_owner_id: act.ownerId } : {}) };
  if (act.ownerId && type !== 'tasks') properties.hubspot_owner_id = act.ownerId;
  const associations = [];
  if (contactId) associations.push({ to: { id: str(contactId) }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: HUBSPOT_ASSOC[type].contact }] });
  if (dealId) associations.push({ to: { id: str(dealId) }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: HUBSPOT_ASSOC[type].deal }] });
  return { objectType: type, body: { properties, associations } };
}
/** Log a note / call / email / meeting / task on a contact (id or email) and/or a deal. */
export async function hubspotLogActivity(c, input = {}) {
  const a = normActivity({ ...input, ownerId: input.hubspotOwnerId ?? input.ownerId }); if (!a.ok) throw crmError(a.error, 400);
  const contactId = await hubspotContactIdOf(c, input.contact ?? input.contactId ?? input.email);
  const dealId = str(input.dealId).trim(); if (dealId && !/^\d+$/.test(dealId)) throw crmError('dealId is a HubSpot deal id.', 400);
  if (!contactId && !dealId) throw crmError('Pass contact (a HubSpot contact id or email) and/or dealId: what the activity is logged on.', 400);
  const { objectType, body } = hubspotActivityBody(a.act, { contactId, dealId });
  const r = await c.api('POST', `/crm/v3/objects/${objectType}`, { body });
  if (!r?.id) throw crmError('HubSpot answered without an id for the activity, so it cannot be confirmed. Check the contact\'s timeline before logging it again.', 502);
  await audit({ type: 'crm.hubspot.activity', objectType, contactId: contactId || null, dealId: dealId || null });
  return { id: str(r.id), type: a.act.type, objectType, contactId: contactId || null, dealId: dealId || null };
}
