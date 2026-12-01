import { request, ok2xx, formBody, scrubBearer } from '../http.js';
import { str, refuse, crmError, audit } from '../util.js';
import { normActivity, activityHeadline } from '../activity.js';

export const HL_API_BASE = 'https://services.leadconnectorhq.com';
export const HL_TOKEN_URL = `${HL_API_BASE}/oauth/token`;
export const HL_API_VERSION = '2021-07-28';
export const HL_CRM_ACTIONS = Object.freeze({
  search_contacts: 'contacts.readonly', get_contact: 'contacts.readonly', create_contact: 'contacts.write', update_contact: 'contacts.write',
  log_activity: 'contacts.write', list_opportunities: 'opportunities.readonly', get_opportunity: 'opportunities.readonly',
  update_opportunity: 'opportunities.write', list_pipelines: 'opportunities.readonly', list_users: 'users.readonly',
});
export const HL_OPP_STATUSES = Object.freeze(['open', 'won', 'lost', 'abandoned']);
export const HL_LIMITS = Object.freeze({ pageMax: 100, pageDefault: 20, nameMax: 80, fieldsMax: 50 });

/** The scope an action needs and the connection did not record, or '' (also '' when nothing was recorded: the vendor judges). */
export function hlScopeGap(action, granted = []) {
  const need = HL_CRM_ACTIONS[action]; if (!need) return '';
  const g = Array.isArray(granted) ? granted.map(String) : [];
  return g.length && !g.includes(need) ? need : '';
}

/** HighLevel's error answer → our status and its own words. */
export function hlError(r, what = 'that request') {
  const st = Number(r?.status) || 502, d = r?.data && typeof r.data === 'object' ? r.data : {};
  const said = scrubBearer(Array.isArray(d.message) ? d.message.join('; ') : (d.message || d.error || (typeof r?.data === 'string' ? r.data : ''))).slice(0, 300);
  const base = { vendor: 'highlevel', vendorStatus: st };
  if (st === 401) return crmError('The sub-account connection was refused. Reconnect HighLevel.', 401, { ...base, reconnect: true });
  if (st === 403) return crmError(`The sub-account refused ${what}: ${said || 'forbidden'}. The app may not hold the scope for it.`, 403, base);
  if (st === 404) return crmError(`${what}: not found (${said || 'no such item'}).`, 404, base);
  if (st === 422 || st === 400) return crmError(`HighLevel turned down ${what}: ${said || 'invalid request'}.`, 400, base);
  if (st === 429) return crmError('The sub-account is rate-limiting requests right now. The connection is fine; try again in a minute.', 429, base);
  return crmError(`${what} failed (${st}): ${said}`, st >= 500 ? 502 : st, base);
}

/**
 * createHighLevelClient({ accessToken, refreshToken?, clientId?, clientSecret?, locationId, userId?, scopes?, fetch?, onTokens?, onPersistFail? })
 * → { api(method, path, { params, body, what }), locationId, userId, scopes, refresh() }
 */
export function createHighLevelClient({ accessToken = '', refreshToken = '', clientId = '', clientSecret = '', userType = 'Location', locationId, userId = '', scopes = [], fetch = globalThis.fetch, baseUrl = HL_API_BASE, onTokens = null, onPersistFail = null } = {}) {
  if (!locationId) throw crmError('locationId is required: the sub-account the token was issued for.', 400, { vendor: 'highlevel' });
  let token = accessToken, refreshing = null;
  async function refresh() {
    if (!refreshToken || !clientId) throw crmError('The sub-account token was refused and no refresh token is configured. Reconnect HighLevel.', 401, { vendor: 'highlevel', reconnect: true });
    if (!refreshing) refreshing = (async () => {
      const r = await request({ fetch, method: 'POST', url: `${baseUrl}/oauth/token`, form: true, body: formBody({ client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken, user_type: userType }), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
      if (!ok2xx(r) || !r.data?.access_token) throw crmError('HighLevel would not renew this connection. Reconnect HighLevel.', 401, { vendor: 'highlevel', reconnect: true });
      if (!r.data.refresh_token) throw crmError('HighLevel renewed the session without a new refresh token, so the connection cannot be kept. Reconnect HighLevel.', 401, { vendor: 'highlevel', reconnect: true, code: 'HL_NO_ROTATED_REFRESH' });
      const pair = { accessToken: r.data.access_token, refreshToken: r.data.refresh_token, expiresInSeconds: Number(r.data.expires_in) || 86400 };
      if (typeof onTokens === 'function') {
        try { await onTokens(pair); }
        catch (e) { if (typeof onPersistFail === 'function') { try { await onPersistFail(e, pair); } catch {  } } else throw e; }
      }
      token = pair.accessToken; refreshToken = pair.refreshToken;
      return token;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function api(method, path, { params, body, what = 'that request' } = {}) {
    if (!token) await refresh();
    const call = () => request({ fetch, method, url: `${baseUrl}${path}`, params, body, headers: { authorization: `Bearer ${token}`, Version: HL_API_VERSION, accept: 'application/json' } });
    let r;
    try { r = await call(); } catch (e) { throw crmError(`HighLevel did not answer ${what} (${e.message}). Nothing was changed; try again in a moment.`, 502, { vendor: 'highlevel', network: true }); }
    if (r.status === 401 && refreshToken) {
      await refresh();
      try { r = await call(); } catch (e) { throw crmError(`HighLevel did not answer ${what} (${e.message}). Nothing was changed; try again in a moment.`, 502, { vendor: 'highlevel', network: true }); }
    }
    if (ok2xx(r)) return r.data ?? {};
    throw hlError(r, what);
  }
  return { vendor: 'highlevel', api, refresh, locationId: str(locationId), userId: str(userId), scopes: Array.isArray(scopes) ? scopes : [] };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const asTags = (v) => (Array.isArray(v) ? v : str(v).split(',')).map((t) => str(t).trim()).filter(Boolean).slice(0, 30);
/** fields { <custom field id or key>: value } → HighLevel customFields [{ id | key, field_value }]. */
function hlCustomFields(fields) {
  if (fields == null) return { ok: true, list: null };
  if (typeof fields !== 'object' || Array.isArray(fields)) return refuse('fields is an object of { custom field id or key: value }.');
  const e = Object.entries(fields); if (e.length > HL_LIMITS.fieldsMax) return refuse(`At most ${HL_LIMITS.fieldsMax} custom fields at once.`);
  return { ok: true, list: e.map(([k, v]) => ({ ...(/^[A-Za-z0-9]{15,}$/.test(k) ? { id: k } : { key: k.replace(/^contact\./, '') }), field_value: v })) };
}
/**
 * The unified contact fields (firstName, lastName, email, phone, company, ownerId, tags, fields…) → a create or update
 * body. `company` maps to companyName, which the update call does not carry, so an update that names it is refused.
 */
export function hlContactBody(input = {}, { locationId = '', create = false } = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const b = {};
  for (const [k, max] of [['firstName', HL_LIMITS.nameMax], ['lastName', HL_LIMITS.nameMax], ['name', 160]]) {
    if (i[k] == null) continue; const v = str(i[k]).trim(); if (v.length > max) return refuse(`${k} is ${v.length} characters; the limit is ${max}.`); b[k] = v;
  }
  if (i.email != null) { const e = str(i.email).trim().toLowerCase(); if (e && !EMAIL_RE.test(e)) return refuse(`"${e.slice(0, 80)}" is not an email address.`); b.email = e; }
  if (i.phone != null) { const p = str(i.phone).trim(); if (p.length > 40) return refuse('phone is at most 40 characters.'); b.phone = p; }
  if (i.company != null) { if (!create) return refuse('HighLevel does not change a contact\'s company name through its update call; change it in HighLevel. Nothing was changed.'); b.companyName = str(i.company).trim().slice(0, 255); }
  if (i.ownerId != null || i.assignedTo != null) b.assignedTo = str(i.assignedTo ?? i.ownerId).trim();
  if (i.tags != null) b.tags = asTags(i.tags);
  for (const k of ['source', 'website', 'timezone', 'address1', 'city', 'state', 'postalCode', 'country']) if (i[k] != null) b[k] = str(i[k]).trim();
  if (i.dnd != null) b.dnd = i.dnd === true;
  const cf = hlCustomFields(i.fields ?? i.properties); if (!cf.ok) return cf; if (cf.list) b.customFields = cf.list;
  if (create) { if (!b.email && !b.phone && !b.firstName && !b.lastName && !b.name) return refuse('A new contact needs at least an email, a phone or a name.'); b.locationId = str(locationId); }
  else if (!Object.keys(b).length) return refuse('Pass at least one field to change (firstName, lastName, email, phone, ownerId, tags, fields…).');
  return { ok: true, body: b };
}
export function hlContactRow(c = {}) {
  return { id: str(c.id), name: str(c.contactName || c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')), firstName: str(c.firstName), lastName: str(c.lastName), email: str(c.email), phone: str(c.phone), company: str(c.companyName), ownerId: str(c.assignedTo), tags: Array.isArray(c.tags) ? c.tags : [], source: str(c.source), dnd: c.dnd === true, ...(c.dateAdded ? { createdAt: str(c.dateAdded) } : {}), ...(c.dateUpdated ? { updatedAt: str(c.dateUpdated) } : {}) };
}
/** The search body: free text (`q`) over the sub-account, a page at a time. */
export function hlSearchBody({ q = '', limit, page } = {}, locationId = '') {
  const lim = limit == null || limit === '' ? HL_LIMITS.pageDefault : Number(limit);
  if (!Number.isInteger(lim) || lim < 1 || lim > HL_LIMITS.pageMax) return refuse(`limit is a whole number from 1 to ${HL_LIMITS.pageMax}.`);
  const pg = page == null || page === '' ? 1 : Number(page);
  if (!Number.isInteger(pg) || pg < 1) return refuse('page is a whole number from 1.');
  return { ok: true, body: { locationId: str(locationId), pageLimit: lim, page: pg, ...(str(q).trim() ? { query: str(q).trim().slice(0, 200) } : {}) } };
}
/** A deal update (name, stage, amount, ownerId, status, fields) → the opportunity update body. */
export function hlOppUpdateBody(input = {}) {
  const i = input && typeof input === 'object' ? input : {};
  const b = {};
  if (i.name != null) { const n = str(i.name).trim(); if (!n || n.length > 120) return refuse('name is 1 to 120 characters.'); b.name = n; }
  if (i.stage != null) b.pipelineStageId = str(i.stage).trim();
  if (i.pipelineId != null) b.pipelineId = str(i.pipelineId).trim();
  const st = i.status ?? i.properties?.status;
  if (st != null) { const s = str(st).trim().toLowerCase(); if (!HL_OPP_STATUSES.includes(s)) return refuse(`status is one of ${HL_OPP_STATUSES.join(', ')}.`); b.status = s; }
  if (i.amount !== undefined) { if (i.amount === null) b.monetaryValue = 0; else { const a = Number(i.amount); if (!Number.isFinite(a) || a < 0) return refuse('amount is a number, 0 or more.'); b.monetaryValue = a; } }
  if (i.ownerId != null || i.assignedTo != null) b.assignedTo = str(i.assignedTo ?? i.ownerId).trim();
  const cf = hlCustomFields(i.fields); if (!cf.ok) return cf; if (cf.list) b.customFields = cf.list;
  if (i.currency != null || i.closeDate != null) return refuse('A HighLevel opportunity has no currency or close date of its own to change. Nothing was changed.');
  if (!Object.keys(b).length) return refuse('Pass at least one thing to change: stage, status, amount, ownerId, name or fields.');
  return { ok: true, body: b };
}
export function hlOppRow(o = {}) {
  return { id: str(o.id), name: str(o.name), status: str(o.status), amount: o.monetaryValue == null ? null : Number(o.monetaryValue), pipelineId: str(o.pipelineId), stageId: str(o.pipelineStageId), ownerId: str(o.assignedTo), contactId: str(o.contactId || o.contact?.id), ...(o.contact?.name ? { contactName: str(o.contact.name) } : {}), ...(o.source ? { source: str(o.source) } : {}), ...(o.createdAt ? { createdAt: str(o.createdAt) } : {}), ...(o.updatedAt ? { updatedAt: str(o.updatedAt) } : {}) };
}
export function hlOppSearchParams({ q = '', stage = '', pipelineId = '', status = '', ownerId = '', contactId = '', limit, page, updatedSince } = {}, locationId = '') {
  if (updatedSince) return refuse('HighLevel cannot list opportunities by when they changed; leave updatedSince out (filter by stage, status, owner or contact instead).');
  const lim = limit == null || limit === '' ? HL_LIMITS.pageDefault : Number(limit);
  if (!Number.isInteger(lim) || lim < 1 || lim > HL_LIMITS.pageMax) return refuse(`limit is a whole number from 1 to ${HL_LIMITS.pageMax}.`);
  const s = str(status).trim().toLowerCase(); if (s && ![...HL_OPP_STATUSES, 'all'].includes(s)) return refuse(`status is one of ${HL_OPP_STATUSES.join(', ')} or all.`);
  const pg = page == null || page === '' ? 1 : Number(page); if (!Number.isInteger(pg) || pg < 1) return refuse('page is a whole number from 1.');
  return { ok: true, params: { location_id: str(locationId), limit: lim, page: pg, ...(q ? { q: str(q).slice(0, 200) } : {}), ...(stage ? { pipeline_stage_id: str(stage) } : {}), ...(pipelineId ? { pipeline_id: str(pipelineId) } : {}), ...(s ? { status: s } : {}), ...(ownerId ? { assigned_to: str(ownerId) } : {}), ...(contactId ? { contact_id: str(contactId) } : {}) } };
}
export const hlPipelineRows = (d = {}) => (d.pipelines || []).map((p) => ({ id: str(p.id), name: str(p.name), stages: (p.stages || []).map((s) => ({ id: str(s.id), name: str(s.name), position: s.position ?? null })) }));
export const hlUserRows = (d = {}) => (d.users || []).map((u) => ({ id: str(u.id), name: str(u.name || [u.firstName, u.lastName].filter(Boolean).join(' ')), email: str(u.email), ...(u.roles?.role ? { role: str(u.roles.role) } : {}) }));
/** PURE: one validated activity → a task (type task) or a note whose first line is the headline. */
export function hlActivityCall(act, { userId = '' } = {}) {
  if (act.type === 'task') return { kind: 'task', path: 'tasks', body: { title: activityHeadline(act), body: act.body, dueDate: new Date(act.dueAt).toISOString(), completed: false, ...(act.ownerId ? { assignedTo: act.ownerId } : {}) } };
  const when = new Date(act.at).toISOString().slice(0, 16).replace('T', ' ');
  return { kind: 'note', path: 'notes', body: { body: `${activityHeadline(act)}\n${act.type !== 'note' ? `[${act.type}, ${when} UTC]\n` : ''}${act.body}`, ...(userId ? { userId } : {}) } };
}

const gate = (c, action) => { const gap = hlScopeGap(action, c.scopes); if (gap) throw crmError(`This sub-account's connection was not granted ${gap}, which ${action.replace('_', ' ')} needs. Reconnect HighLevel (or reinstall the app on the sub-account) with that scope. Nothing was changed.`, 409, { vendor: 'highlevel', code: 'highlevel_scope_missing', scope: gap }); };
const bad = (r) => { if (!r.ok) throw crmError(r.error, 400, { vendor: 'highlevel' }); return r; };
const needId = (v, what) => { const s = str(v).trim(); if (!s) throw crmError(`Pass ${what}.`, 400, { vendor: 'highlevel' }); return s; };

/** Search contacts: an exact email / phone lookup (the one duplicate match), or free text a page at a time. */
export async function highlevelSearchContacts(c, input = {}) {
  gate(c, 'search_contacts');
  if (input.email || input.phone) {
    const d = await c.api('GET', '/contacts/search/duplicate', { params: { locationId: c.locationId, ...(input.email ? { email: str(input.email).trim().toLowerCase() } : { number: str(input.phone).trim() }) }, what: 'the contact lookup' });
    return { contacts: d?.contact ? [hlContactRow(d.contact)] : [], total: d?.contact ? 1 : 0 };
  }
  const b = bad(hlSearchBody({ q: input.q ?? input.query, limit: input.limit, page: input.page }, c.locationId));
  const d = await c.api('POST', '/contacts/search', { body: b.body, what: 'the contact search' });
  const rows = (d?.contacts || []).map(hlContactRow);
  const total = d?.total ?? null;
  return { contacts: rows, total, page: b.body.page, ...(total != null && b.body.page * b.body.pageLimit < total ? { nextPage: b.body.page + 1 } : {}) };
}
export async function highlevelGetContact(c, contactId) {
  gate(c, 'get_contact');
  const d = await c.api('GET', `/contacts/${encodeURIComponent(needId(contactId, 'contactId'))}`, { what: 'the contact' });
  return hlContactRow(d?.contact || {});
}
export async function highlevelCreateContact(c, input = {}) {
  gate(c, 'create_contact');
  const b = bad(hlContactBody(input, { locationId: c.locationId, create: true }));
  const d = await c.api('POST', '/contacts/', { body: b.body, what: 'the new contact' });
  const id = str(d?.contact?.id); if (!id) throw crmError('HighLevel answered without the contact\'s id, so it cannot be confirmed.', 502, { vendor: 'highlevel' });
  const contact = await highlevelGetContact(c, id);
  await audit({ type: 'crm.highlevel.contact.create', contactId: id });
  return { action: 'created', contact };
}
export async function highlevelUpdateContact(c, contactId, input = {}) {
  gate(c, 'update_contact');
  const id = needId(contactId, 'contactId');
  const b = bad(hlContactBody(input, { create: false }));
  await c.api('PUT', `/contacts/${encodeURIComponent(id)}`, { body: b.body, what: 'the contact change' });
  const contact = await highlevelGetContact(c, id);
  await audit({ type: 'crm.highlevel.contact.update', contactId: id });
  return { action: 'updated', contact };
}
/** Upsert by email (else phone): the exact duplicate match is updated, otherwise a contact is created. */
export async function highlevelUpsertContact(c, input = {}) {
  if (!input.email && !input.phone) throw crmError('An upsert needs an email or a phone to match on.', 400, { vendor: 'highlevel' });
  const found = await highlevelSearchContacts(c, { email: input.email, phone: input.email ? undefined : input.phone });
  if (!found.contacts.length) return highlevelCreateContact(c, input);
  const { company, ...rest } = input;
  const changes = Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null));
  if (!Object.keys(changes).length) return { action: 'exists', contact: found.contacts[0] };
  return highlevelUpdateContact(c, found.contacts[0].id, changes);
}
/** Log a note (any channel) or a task on a contact. */
export async function highlevelLogActivity(c, input = {}) {
  gate(c, 'log_activity');
  const a = normActivity({ ...input, ownerId: input.assignedTo ?? input.ownerId }); if (!a.ok) throw crmError(a.error, 400, { vendor: 'highlevel' });
  const contactId = needId(input.contactId, 'contactId');
  const call = hlActivityCall(a.act, { userId: c.userId });
  const d = await c.api('POST', `/contacts/${encodeURIComponent(contactId)}/${call.path}`, { body: call.body, what: `the ${call.kind}` });
  const got = d?.[call.kind] || {};
  await audit({ type: 'crm.highlevel.activity', kind: call.kind, contactId });
  return { kind: call.kind, id: str(got.id), contactId };
}
export async function highlevelListOpportunities(c, input = {}) {
  gate(c, 'list_opportunities');
  const p = bad(hlOppSearchParams({ ...input, ownerId: input.assignedTo ?? input.ownerId }, c.locationId));
  const d = await c.api('GET', '/opportunities/search', { params: p.params, what: 'the opportunities list' });
  const rows = (d?.opportunities || []).map(hlOppRow);
  const total = d?.meta?.total ?? null;
  return { opportunities: rows, total, page: p.params.page, ...(total != null && p.params.page * p.params.limit < total ? { nextPage: p.params.page + 1 } : {}) };
}
export async function highlevelGetOpportunity(c, id) {
  gate(c, 'get_opportunity');
  const d = await c.api('GET', `/opportunities/${encodeURIComponent(needId(id, 'opportunityId'))}`, { what: 'the opportunity' });
  return hlOppRow(d?.opportunity || {});
}
export async function highlevelUpdateOpportunity(c, id, input = {}) {
  gate(c, 'update_opportunity');
  const oid = needId(id, 'opportunityId');
  const b = bad(hlOppUpdateBody(input));
  await c.api('PUT', `/opportunities/${encodeURIComponent(oid)}`, { body: b.body, what: 'the opportunity change' });
  const opportunity = await highlevelGetOpportunity(c, oid);
  await audit({ type: 'crm.highlevel.opportunity.update', opportunityId: oid, fields: Object.keys(b.body) });
  return { opportunity };
}
export async function highlevelPipelines(c) {
  gate(c, 'list_pipelines');
  return hlPipelineRows(await c.api('GET', '/opportunities/pipelines', { params: { locationId: c.locationId }, what: 'the pipelines' }));
}
export async function highlevelUsers(c) {
  gate(c, 'list_users');
  return hlUserRows(await c.api('GET', '/users/', { params: { locationId: c.locationId }, what: 'the users' }));
}
