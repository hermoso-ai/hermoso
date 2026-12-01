import { request, ok2xx, formBody, scrubBearer } from '../http.js';
import { str, crmError, audit } from '../util.js';

export const SF_API_VERSION = 'v68.0';
export const SF_LOGIN_HOSTS = Object.freeze({ production: 'https://login.salesforce.com', sandbox: 'https://test.salesforce.com' });
export const SF_PAGE_MAX = 200;
export const SF_OFFSET_MAX = 2000;
export const SF_LEAD_NO_COMPANY = '[not provided]';

/** The four objects, their key prefixes and the fields a row shows. Owner.Name is polymorphic on Lead (a user or a queue). */
export const SF_OBJECTS = Object.freeze({
  contact: { sobject: 'Contact', prefix: '003', label: 'contact', fields: ['Id', 'FirstName', 'LastName', 'Name', 'Email', 'Phone', 'MobilePhone', 'Title', 'AccountId', 'Account.Name', 'OwnerId', 'Owner.Name', 'LeadSource', 'MailingCity', 'MailingCountry', 'CreatedDate', 'LastModifiedDate'] },
  lead: { sobject: 'Lead', prefix: '00Q', label: 'lead', fields: ['Id', 'FirstName', 'LastName', 'Name', 'Email', 'Phone', 'Company', 'Title', 'Status', 'LeadSource', 'Industry', 'IsConverted', 'OwnerId', 'Owner.Name', 'City', 'Country', 'CreatedDate', 'LastModifiedDate'] },
  account: { sobject: 'Account', prefix: '001', label: 'account', fields: ['Id', 'Name', 'Website', 'Industry', 'Type', 'Phone', 'BillingCity', 'BillingCountry', 'NumberOfEmployees', 'AnnualRevenue', 'OwnerId', 'Owner.Name', 'CreatedDate', 'LastModifiedDate'] },
  opportunity: { sobject: 'Opportunity', prefix: '006', label: 'opportunity', fields: ['Id', 'Name', 'StageName', 'Amount', 'CloseDate', 'Probability', 'IsClosed', 'IsWon', 'AccountId', 'Account.Name', 'OwnerId', 'Owner.Name', 'LeadSource', 'Type', 'NextStep', 'CreatedDate', 'LastModifiedDate'] },
});
export const SF_OBJECT_NAMES = Object.freeze(Object.keys(SF_OBJECTS));

/** Plain field names → the API name, and which objects each applies to. A native `fields` entry of the same request loses. */
export const SF_UNIFIED = Object.freeze({
  firstName: { api: 'FirstName', on: ['contact', 'lead'] }, lastName: { api: 'LastName', on: ['contact', 'lead'] },
  email: { api: 'Email', on: ['contact', 'lead'] }, phone: { api: 'Phone', on: ['contact', 'lead', 'account'] },
  title: { api: 'Title', on: ['contact', 'lead'] }, company: { api: 'Company', on: ['lead'] }, status: { api: 'Status', on: ['lead'] },
  name: { api: 'Name', on: ['account', 'opportunity'] }, website: { api: 'Website', on: ['account', 'lead'] }, industry: { api: 'Industry', on: ['account', 'lead'] },
  stage: { api: 'StageName', on: ['opportunity'] }, amount: { api: 'Amount', on: ['opportunity'] }, closeDate: { api: 'CloseDate', on: ['opportunity'] },
  salesforceAccountId: { api: 'AccountId', on: ['contact', 'opportunity'] }, salesforceOwnerId: { api: 'OwnerId', on: ['contact', 'lead', 'account', 'opportunity'] },
  leadSource: { api: 'LeadSource', on: ['contact', 'lead', 'opportunity'] }, description: { api: 'Description', on: ['contact', 'lead', 'account', 'opportunity'] },
});
/** What a create needs before Salesforce is asked (standard required fields; an org's own rules answer for themselves). */
export const SF_REQUIRED = Object.freeze({ contact: ['LastName'], lead: ['LastName', 'Company'], account: ['Name'], opportunity: ['Name', 'StageName', 'CloseDate'] });
export const SF_ACTIVITY_CHANNELS = Object.freeze(['call', 'email', 'meeting', 'whatsapp', 'sms', 'instagram', 'messenger', 'telegram', 'other']);

const fail = (message, status = 400, extra = {}) => { throw crmError(message, status, { vendor: 'salesforce', ...extra }); };

/** SOQL quoted string literal. */
export function soqlStr(v) { return `'${soqlEsc(v)}'`; }
const soqlEsc = (v) => str(v).replace(/[\\'"\n\r\t\b\f]/g, (ch) => ({ '\\': '\\\\', "'": "\\'", '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' }[ch]));
/** A LIKE "contains" literal: the user's % and _ are escaped so they match themselves. */
export const soqlLikeContains = (v) => `'%${soqlEsc(v).replace(/[%_]/g, (ch) => `\\${ch}`)}%'`;
export const SF_FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,79}(\.[A-Za-z][A-Za-z0-9_]{0,79})?$/;
export const sfFieldName = (f) => (SF_FIELD_RE.test(str(f)) ? str(f) : null);
export const SF_ID_RE = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;

export function sfObject(o) {
  const k = str(o).trim().toLowerCase().replace(/s$/, '');
  const key = k === 'deal' ? 'opportunity' : k === 'opportunitie' ? 'opportunity' : k === 'person' ? 'contact' : k === 'compan' || k === 'company' ? 'account' : k;
  if (!SF_OBJECTS[key]) fail(`object must be one of ${SF_OBJECT_NAMES.join(', ')} (it was "${o ?? ''}").`);
  return { key, ...SF_OBJECTS[key] };
}
/** An id for this object: the right shape and the object's own key prefix, or a refusal that names both. */
export function sfId(id, obj) {
  const s = str(id).trim();
  if (!SF_ID_RE.test(s)) fail(`"${s.slice(0, 40)}" is not a Salesforce record id (15 or 18 letters and digits).`);
  if (obj && s.slice(0, 3) !== obj.prefix) fail(`${s} is not a ${obj.label} id: ${obj.label} ids start with ${obj.prefix}${({ '003': ' (that one is a contact)', '00Q': ' (that one is a lead)', '001': ' (that one is an account)', '006': ' (that one is an opportunity)' })[s.slice(0, 3)] || ''}.`);
  return s;
}
/** Which object an id belongs to, by its key prefix; null for any other object. */
export const sfObjectOfId = (id) => SF_OBJECT_NAMES.find((k) => str(id).startsWith(SF_OBJECTS[k].prefix)) || null;

const isoDateTime = (v) => { const s = str(v).trim(); if (!s) return null; const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s); return Number.isFinite(t) ? new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z') : undefined; };
const isoDate = (v) => { const s = str(v).trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(`${s}T00:00:00Z`))) return undefined; return s; };

/**
 * The body of a create or update: unified fields, then native `fields` (API names). A unified field the object does not
 * have is refused by name; a native name that is not an API name is refused; `null` clears a field on update.
 */
export function sfBody(objKey, input = {}, { forCreate = false } = {}) {
  const body = {};
  const native = input.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : {};
  const nk = Object.keys(native);
  if (nk.length > 100) fail('fields takes at most 100 entries.');
  for (const k of nk) {
    if (!sfFieldName(k) || k.includes('.')) fail(`"${str(k).slice(0, 60)}" is not a field API name (e.g. LeadSource or Industry__c). sfDescribe lists them.`);
    const v = native[k];
    if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) fail(`fields.${k} must be text, a number, true/false or null.`);
    body[k] = v;
  }
  for (const [u, spec] of Object.entries(SF_UNIFIED)) {
    if (input[u] === undefined) continue;
    if (!spec.on.includes(objKey)) fail(`${u} does not apply to a ${objKey}${u === 'company' ? ' (a contact takes its company from its account: pass salesforceAccountId)' : ''}.`);
    let v = input[u];
    if (v !== null && u === 'amount') { const n = Number(v); if (!Number.isFinite(n)) fail(`amount must be a number (it was ${v}).`); v = n; }
    else if (v !== null && u === 'closeDate') { const d = isoDate(v); if (!d) fail(`closeDate must be a date like 2026-12-31 (it was "${v}").`); v = d; }
    else if (v !== null && (u === 'salesforceAccountId' || u === 'salesforceOwnerId')) v = sfId(v, u === 'salesforceAccountId' ? SF_OBJECTS.account : null);
    else if (v !== null) v = str(v);
    body[spec.api] = v;
  }
  if (forCreate) {
    for (const k of Object.keys(body)) if (body[k] === null) delete body[k];
    if (objKey === 'lead' && (body.Company == null || str(body.Company).trim() === '')) body.Company = SF_LEAD_NO_COMPANY;
    const missing = SF_REQUIRED[objKey].filter((f) => body[f] == null || str(body[f]).trim() === '');
    if (missing.length) fail(`A new ${objKey} needs ${missing.join(', ')}${objKey === 'opportunity' ? ' (name, stage and closeDate; sfDescribe lists the stages)' : ''}.`);
  } else if (!Object.keys(body).length) fail('Nothing to change: pass at least one field.');
  return body;
}

/** Extra fields a caller asked to see, validated. */
export function sfExtraFields(list) {
  const arr = Array.isArray(list) ? list : str(list).split(',');
  const out = [];
  for (const f of arr.map((x) => str(x).trim()).filter(Boolean)) { if (!sfFieldName(f)) fail(`"${f.slice(0, 60)}" is not a field API name.`); if (!out.includes(f)) out.push(f); }
  if (out.length > 40) fail('fields lists at most 40 extra fields.');
  return out;
}
const selectOf = (obj, extra = []) => [...new Set([...obj.fields, ...extra])].join(', ');

/** A Salesforce record → our row: the plain names first, every other field it carried under `fields`. */
export function sfRow(objKey, r = {}) {
  const pick = (k) => (r[k] === undefined ? null : r[k]);
  const rel = (k) => (r[k] && typeof r[k] === 'object' ? r[k].Name ?? null : null);
  const base = { id: str(r.Id), object: objKey };
  const row = objKey === 'contact' ? { ...base, name: pick('Name'), firstName: pick('FirstName'), lastName: pick('LastName'), email: pick('Email'), phone: pick('Phone') || pick('MobilePhone'), title: pick('Title'), accountId: pick('AccountId'), accountName: rel('Account'), leadSource: pick('LeadSource') }
    : objKey === 'lead' ? { ...base, name: pick('Name'), firstName: pick('FirstName'), lastName: pick('LastName'), email: pick('Email'), phone: pick('Phone'), company: pick('Company'), title: pick('Title'), status: pick('Status'), leadSource: pick('LeadSource'), industry: pick('Industry'), converted: r.IsConverted === true }
      : objKey === 'account' ? { ...base, name: pick('Name'), website: pick('Website'), industry: pick('Industry'), type: pick('Type'), phone: pick('Phone'), employees: pick('NumberOfEmployees'), annualRevenue: pick('AnnualRevenue'), city: pick('BillingCity'), country: pick('BillingCountry') }
        : { ...base, name: pick('Name'), stage: pick('StageName'), amount: pick('Amount'), closeDate: pick('CloseDate'), probability: pick('Probability'), closed: r.IsClosed === true, won: r.IsWon === true, accountId: pick('AccountId'), accountName: rel('Account'), leadSource: pick('LeadSource'), type: pick('Type'), nextStep: pick('NextStep') };
  row.ownerId = pick('OwnerId'); row.ownerName = rel('Owner'); row.createdAt = pick('CreatedDate'); row.updatedAt = pick('LastModifiedDate');
  const known = new Set([...SF_OBJECTS[objKey].fields.map((f) => f.split('.')[0]), 'attributes']);
  const extra = {}; for (const [k, v] of Object.entries(r)) if (!known.has(k)) extra[k] = v && typeof v === 'object' && v.attributes ? (({ attributes, ...x }) => x)(v) : v;
  if (Object.keys(extra).length) row.fields = extra;
  return row;
}

/** Salesforce's error answer ({ status, data }) → an error with our status and Salesforce's own words. */
export function sfError(r) {
  const st = Number(r?.status) || 0;
  const d = r?.data;
  const list = Array.isArray(d) ? d : (d && typeof d === 'object' && (d.errorCode || d.message) ? [d] : []);
  const code = str(list[0]?.errorCode || d?.error);
  const said = scrubBearer(list.map((x) => `${x.message || x.errorCode}${Array.isArray(x.fields) && x.fields.length ? ` (${x.fields.join(', ')})` : ''}`).join('; ')).slice(0, 500) || str(d?.error_description || '').slice(0, 300);
  const mk = (msg, status, extra = {}) => crmError(msg, status, { vendor: 'salesforce', vendorStatus: st, sfCode: code || undefined, sfErrors: list.length ? list.slice(0, 10) : undefined, ...extra });
  if (st === 401) return mk('Salesforce no longer accepts this connection. Reconnect Salesforce.', 401, { reconnect: true });
  if (code === 'API_DISABLED_FOR_ORG' || code === 'API_CURRENTLY_DISABLED') return mk('This Salesforce org does not allow API access (the edition or the user\'s profile lacks "API Enabled"). A Salesforce admin can turn it on; the connection itself is fine.', 403);
  if (code === 'REQUEST_LIMIT_EXCEEDED') return mk(`Salesforce says this org has used its API request allowance for now (${said}). The connection is fine; try again later.`, 429);
  if (st === 404 || code === 'NOT_FOUND' || code === 'ENTITY_IS_DELETED') return mk(`Salesforce has no such record (${said || 'not found'}). It may have been deleted or merged.`, 404);
  if (code === 'DUPLICATES_DETECTED') return mk(`Salesforce's duplicate rules refused it: ${said}. Update the existing record instead, or ask the org admin about the rule.`, 409);
  if (st === 403 || /^INSUFFICIENT_ACCESS/.test(code)) return mk(`Salesforce refused that for the connected user: ${said}. Their profile or sharing settings do not allow it.`, 403);
  if (st === 400 || st === 300) return mk(`Salesforce refused that: ${said || code || 'bad request'}.`, 400);
  if (st >= 500) return mk(`Salesforce had a problem on its side (${said || st}). Nothing is wrong with the connection; try again in a moment.`, 502);
  return mk(`Salesforce did not answer as expected (HTTP ${st || 'none'}). Try again in a moment.`, 502);
}

/** The identity URL (token `id`) → { orgId, userId }, or null. */
export function sfIdentityIds(idUrl) {
  const m = /\/id\/([A-Za-z0-9]{15,18})\/([A-Za-z0-9]{15,18})\/?$/.exec(str(idUrl));
  return m ? { orgId: m[1], userId: m[2] } : null;
}
/** What a token response says about the org: instance URL, identity URL, org/user ids, and sandbox vs production. */
export function sfTokenConfig(d = {}) {
  let host = ''; try { host = new URL(str(d.id)).host; } catch { host = ''; }
  const ids = sfIdentityIds(d.id) || {};
  return { instanceUrl: str(d.instance_url), idUrl: str(d.id), orgId: ids.orgId || '', userId: ids.userId || '', env: /^test\.salesforce\.com$/i.test(host) ? 'sandbox' : 'production' };
}
/** A Salesforce host a token may be sent to: https and a Salesforce-owned domain, no explicit port. */
export function sfInstanceOk(u) {
  try { const x = new URL(str(u)); return x.protocol === 'https:' && /(^|\.)(salesforce\.com|force\.com|salesforce\.mil|cloudforce\.com|salesforce-setup\.com|sfcrmproducts\.cn)$/i.test(x.hostname) && !x.port; } catch { return false; }
}

/**
 * createSalesforceClient({ instanceUrl, accessToken, refreshToken?, clientId?, clientSecret?, env?, loginHost?, apiVersion?,
 *   fetch?, onTokens?, allowInstance? })
 * → { api(method, path, { params, body }) → parsed body, refresh(), instanceUrl() }
 * `allowInstance(url) → boolean` replaces the Salesforce-domain check (for a private-cloud host); by default only a
 * Salesforce-owned https host ever receives the token.
 */
export function createSalesforceClient({ instanceUrl, accessToken = '', refreshToken = '', clientId = '', clientSecret = '', env = 'production', loginHost = '', apiVersion = SF_API_VERSION, fetch = globalThis.fetch, onTokens = null, allowInstance = sfInstanceOk } = {}) {
  let base = str(instanceUrl).replace(/\/$/, '');
  if (!allowInstance(base)) throw crmError('instanceUrl must be the org\'s https Salesforce address (the instance_url of its token response).', 400, { vendor: 'salesforce' });
  const host = str(loginHost).replace(/\/$/, '') || SF_LOGIN_HOSTS[env === 'sandbox' ? 'sandbox' : 'production'];
  let token = accessToken, refreshing = null;
  async function refresh() {
    if (!refreshToken || !clientId) throw crmError('Salesforce rejected the session and no refresh token is configured. Reconnect Salesforce.', 401, { vendor: 'salesforce', reconnect: true });
    if (!refreshing) refreshing = (async () => {
      const r = await request({ fetch, method: 'POST', url: `${host}/services/oauth2/token`, form: true, body: formBody({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
      if (!ok2xx(r) || !r.data?.access_token) throw crmError(`Salesforce would not renew this connection${r.data?.error_description ? ` (${scrubBearer(r.data.error_description).slice(0, 160)})` : ''}. Reconnect Salesforce.`, 401, { vendor: 'salesforce', reconnect: true });
      token = r.data.access_token;
      if (r.data.refresh_token) refreshToken = r.data.refresh_token;
      const cfg = r.data.instance_url && r.data.id ? sfTokenConfig(r.data) : null;
      if (cfg?.instanceUrl && allowInstance(cfg.instanceUrl)) base = cfg.instanceUrl.replace(/\/$/, '');
      if (typeof onTokens === 'function') await onTokens({ accessToken: token, refreshToken, instanceUrl: base, ...(cfg ? { orgId: cfg.orgId, userId: cfg.userId, env: cfg.env } : {}) });
      return token;
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function api(method, path, { params, body } = {}) {
    if (!token) await refresh();
    const call = () => request({ fetch, method, url: `${base}/services/data/${apiVersion}${path}`, params, body, headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
    let r;
    try { r = await call(); } catch (e) { throw crmError(`Salesforce did not answer (${e.message}). Try again in a moment.`, 502, { vendor: 'salesforce', network: true }); }
    if (r.status === 401) {
      await refresh();
      try { r = await call(); } catch (e) { throw crmError(`Salesforce did not answer (${e.message}). Try again in a moment.`, 502, { vendor: 'salesforce', network: true }); }
    }
    if (ok2xx(r)) return r.data ?? {};
    throw sfError(r);
  }
  return { vendor: 'salesforce', api, refresh, instanceUrl: () => base, apiVersion };
}

/**
 * Run a SOQL query and follow `nextRecordsUrl` until done or `max` records. The caller is responsible for binding
 * values through soqlStr / soqlLikeContains. → { totalSize, records[], done, capped }
 */
export async function sfQuery(c, soql, { max = 10000 } = {}) {
  const q = str(soql).trim(); if (!/^select\s/i.test(q)) fail('A SOQL query starts with SELECT.');
  let d = await c.api('GET', '/query', { params: { q } });
  const records = [...(d?.records || [])];
  while (d && d.done === false && d.nextRecordsUrl && records.length < max) {
    const next = str(d.nextRecordsUrl).replace(/^\/services\/data\/v[\d.]+/, '');
    d = await c.api('GET', next);
    records.push(...(d?.records || []));
  }
  return { totalSize: d?.totalSize ?? records.length, records: records.slice(0, max), done: records.length <= max && d?.done !== false, capped: records.length > max || d?.done === false };
}

/** LIST / SEARCH records of one object, most recently changed first. */
export async function sfList(c, input = {}) {
  const obj = sfObject(input.object);
  const limit = Math.min(SF_PAGE_MAX, Math.max(1, Number(input.limit) || 25));
  const offset = input.offset == null || input.offset === '' ? 0 : Number(input.offset);
  if (!Number.isInteger(offset) || offset < 0 || offset > SF_OFFSET_MAX) fail(`offset must be a whole number from 0 to ${SF_OFFSET_MAX} (Salesforce's SOQL ceiling).`);
  const extra = sfExtraFields(input.fields);
  const phone = input.phone != null ? str(input.phone).trim() : '';
  if (phone && obj.key === 'opportunity') fail('phone does not filter opportunities.');
  if (phone && phone.replace(/\D/g, '').length < 6) fail('phone needs at least 6 digits.');
  const q = phone || str(input.search).trim();
  if (q) {
    if (q.length < 2) fail('search needs at least 2 characters.');
    if (q.length > 200) fail('search is at most 200 characters.');
    const d = await c.api('GET', '/parameterizedSearch', { params: { q, ...(phone ? { in: 'PHONE' } : {}), sobject: obj.sobject, [`${obj.sobject}.fields`]: selectOf(obj, extra), [`${obj.sobject}.limit`]: limit } });
    const rows = (d?.searchRecords || []).map((r) => sfRow(obj.key, r)).filter((r) => !(obj.key === 'lead' && r.converted && input.includeConverted !== true));
    return { object: obj.key, search: q, count: rows.length, records: rows };
  }
  const where = [];
  if (input.email != null && str(input.email).trim()) { if (!['contact', 'lead'].includes(obj.key)) fail('email filters contacts and leads.'); where.push(`Email = ${soqlStr(str(input.email).trim())}`); }
  if (input.stage != null && str(input.stage).trim()) { if (obj.key !== 'opportunity') fail('stage filters opportunities.'); where.push(`StageName = ${soqlStr(str(input.stage).trim())}`); }
  if (input.status != null && str(input.status).trim()) { if (obj.key !== 'lead') fail('status filters leads.'); where.push(`Status = ${soqlStr(str(input.status).trim())}`); }
  if (input.salesforceOwnerId) where.push(`OwnerId = ${soqlStr(sfId(input.salesforceOwnerId))}`);
  if (input.salesforceAccountId) { if (!['contact', 'opportunity'].includes(obj.key)) fail('salesforceAccountId filters contacts and opportunities.'); where.push(`AccountId = ${soqlStr(sfId(input.salesforceAccountId, SF_OBJECTS.account))}`); }
  if (input.updatedSince) { const t = isoDateTime(input.updatedSince); if (!t) fail(`updatedSince must be a date or date-time like 2026-11-01 (it was "${input.updatedSince}").`); where.push(`LastModifiedDate >= ${t}`); }
  if (input.open === true && obj.key === 'opportunity') where.push('IsClosed = false');
  if (obj.key === 'lead' && input.includeConverted !== true) where.push('IsConverted = false');
  const soql = `SELECT ${selectOf(obj, extra)} FROM ${obj.sobject}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY LastModifiedDate DESC LIMIT ${limit}${offset ? ` OFFSET ${offset}` : ''}`;
  const d = await c.api('GET', '/query', { params: { q: soql } });
  const rows = (d?.records || []).map((r) => sfRow(obj.key, r));
  const more = rows.length === limit && offset + limit <= SF_OFFSET_MAX;
  return { object: obj.key, count: rows.length, records: rows, ...(more ? { nextOffset: offset + limit } : {}) };
}

/** ONE record, with an opportunity's contact roles. */
export async function sfGet(c, input = {}) {
  const obj = sfObject(input.object || sfObjectOfId(input.id) || '');
  const id = sfId(input.id, obj);
  const extra = sfExtraFields(input.fields);
  const d = await c.api('GET', '/query', { params: { q: `SELECT ${selectOf(obj, extra)} FROM ${obj.sobject} WHERE Id = ${soqlStr(id)} LIMIT 1` } });
  const r = (d?.records || [])[0];
  if (!r) fail(`Salesforce has no ${obj.label} ${id} the connected user can see. It may have been deleted, merged or converted.`, 404);
  const row = sfRow(obj.key, r);
  if (obj.key === 'opportunity') {
    try {
      const cr = await c.api('GET', '/query', { params: { q: `SELECT ContactId, Contact.Name, Contact.Email, Role, IsPrimary FROM OpportunityContactRole WHERE OpportunityId = ${soqlStr(id)} LIMIT 50` } });
      row.contacts = (cr?.records || []).map((x) => ({ id: x.ContactId, name: x.Contact?.Name ?? null, email: x.Contact?.Email ?? null, role: x.Role ?? null, primary: x.IsPrimary === true }));
    } catch (e) { row.contactsError = str(e.message).slice(0, 200); }
  }
  return { object: obj.key, record: row };
}

/** CREATE one record, then read it back. */
export async function sfCreate(c, input = {}) {
  const obj = sfObject(input.object);
  const body = sfBody(obj.key, input, { forCreate: true });
  const d = await c.api('POST', `/sobjects/${obj.sobject}/`, { body });
  if (!d?.id || d.success === false) fail(`Salesforce did not create the ${obj.label}: ${(d?.errors || []).map((x) => x.message || x).join('; ') || 'no id came back'}.`, 502);
  const back = await sfGet(c, { object: obj.key, id: d.id });
  const defaulted = obj.key === 'lead' && body.Company === SF_LEAD_NO_COMPANY && !(input.company || input.fields?.Company);
  await audit({ type: 'crm.salesforce.create', object: obj.key, id: d.id });
  return { action: 'created', object: obj.key, id: d.id, record: back.record, ...(defaulted ? { companyDefaulted: true } : {}) };
}

/** UPDATE fields on one record (null clears), then read it back. */
export async function sfUpdate(c, input = {}) {
  const obj = sfObject(input.object || sfObjectOfId(input.id) || '');
  const id = sfId(input.id, obj);
  const body = sfBody(obj.key, input);
  await c.api('PATCH', `/sobjects/${obj.sobject}/${id}`, { body });
  const back = await sfGet(c, { object: obj.key, id });
  await audit({ type: 'crm.salesforce.update', object: obj.key, id, fields: Object.keys(body) });
  return { action: 'updated', object: obj.key, id, changed: Object.keys(body), record: back.record };
}

/**
 * UPSERT by an external-id field (PATCH /sobjects/<Obj>/<Field>/<value>): Salesforce creates the record when no row has
 * that value and updates it when one does. The field must be marked External ID in the org. Read back by that value.
 */
export async function sfUpsertByExternalId(c, input = {}) {
  const obj = sfObject(input.object);
  const field = sfFieldName(input.externalIdField);
  if (!field || field.includes('.')) fail('externalIdField is the API name of a field marked External ID (e.g. External_Id__c).');
  const value = str(input.externalId).trim(); if (!value) fail('externalId is the value to match on.');
  const body = sfBody(obj.key, { ...input, fields: { ...(input.fields || {}) } });
  delete body[field];
  const d = await c.api('PATCH', `/sobjects/${obj.sobject}/${field}/${encodeURIComponent(value)}`, { body });
  const back = await c.api('GET', '/query', { params: { q: `SELECT ${selectOf(obj)} FROM ${obj.sobject} WHERE ${field} = ${soqlStr(value)} LIMIT 1` } });
  const r = (back?.records || [])[0];
  if (!r) fail(`Salesforce accepted the upsert of ${obj.label} ${field}=${value} but it does not read back.`, 502);
  const action = d?.created === true ? 'created' : 'updated';
  await audit({ type: `crm.salesforce.upsert.${action}`, object: obj.key, id: r.Id });
  return { action, object: obj.key, id: str(r.Id), record: sfRow(obj.key, r) };
}

/** DELETE: a dry run that names the record until confirm:true; then deleted and checked gone (it sits in the Recycle Bin). */
export async function sfDelete(c, input = {}) {
  const obj = sfObject(input.object || sfObjectOfId(input.id) || '');
  const id = sfId(input.id, obj);
  const cur = await sfGet(c, { object: obj.key, id });
  const who = `${obj.label} ${cur.record.name || id} (${id})`;
  if (input.confirm !== true) return { dryRun: true, object: obj.key, id, record: cur.record, note: `DRY RUN: nothing was deleted. This would delete ${who}. Salesforce moves it to the org's Recycle Bin (restorable there for 15 days). Call again with confirm:true.` };
  await c.api('DELETE', `/sobjects/${obj.sobject}/${id}`);
  let gone = false;
  try { const d = await c.api('GET', '/query', { params: { q: `SELECT Id FROM ${obj.sobject} WHERE Id = ${soqlStr(id)} LIMIT 1` } }); gone = !(d?.records || []).length; } catch (e) { gone = e.status === 404; }
  if (!gone) fail(`Salesforce accepted the delete of ${who}, but it still reads back. Nothing else was changed; check the record in Salesforce.`, 502);
  await audit({ type: 'crm.salesforce.delete', object: obj.key, id });
  return { deleted: true, object: obj.key, id };
}

/** FIELD DISCOVERY: every field a create or update can set, which are required, and each picklist's active values. */
export async function sfDescribe(c, input = {}) {
  const obj = sfObject(input.object);
  const d = await c.api('GET', `/sobjects/${obj.sobject}/describe`);
  const all = (d?.fields || []).filter((f) => f.createable || f.updateable);
  const q = str(input.search).trim().toLowerCase();
  const fields = all.filter((f) => !q || str(f.name).toLowerCase().includes(q) || str(f.label).toLowerCase().includes(q)).map((f) => ({
    name: f.name, label: f.label, type: f.type, required: !!(f.createable && !f.nillable && !f.defaultedOnCreate && f.type !== 'boolean'), createable: !!f.createable, updateable: !!f.updateable,
    ...(f.length ? { length: f.length } : {}), ...(f.custom ? { custom: true } : {}), ...(Array.isArray(f.referenceTo) && f.referenceTo.length ? { referenceTo: f.referenceTo } : {}),
    ...(Array.isArray(f.picklistValues) && f.picklistValues.length ? { picklist: f.picklistValues.filter((p) => p.active !== false).map((p) => ({ value: p.value, label: p.label, ...(p.defaultValue ? { default: true } : {}) })) } : {}),
  }));
  const out = { object: obj.key, sobject: obj.sobject, count: fields.length, required: fields.filter((f) => f.required).map((f) => f.name), fields };
  if (obj.key === 'opportunity') {
    try {
      const st = await c.api('GET', '/query', { params: { q: 'SELECT MasterLabel, ApiName, IsClosed, IsWon, DefaultProbability, SortOrder FROM OpportunityStage WHERE IsActive = true ORDER BY SortOrder' } });
      out.stages = (st?.records || []).map((s) => ({ value: s.ApiName || s.MasterLabel, label: s.MasterLabel, closed: s.IsClosed === true, won: s.IsWon === true, probability: s.DefaultProbability ?? null }));
    } catch { out.stages = (fields.find((f) => f.name === 'StageName')?.picklist || []).map((p) => ({ value: p.value, label: p.label })); }
  }
  return out;
}

/** OWNERS: the active standard users records can be assigned to. */
export async function sfOwners(c, input = {}) {
  const limit = Math.min(SF_PAGE_MAX, Math.max(1, Number(input.limit) || 100));
  const q = str(input.search).trim();
  const where = ['IsActive = true', "UserType = 'Standard'"]; if (q) where.push(`(Name LIKE ${soqlLikeContains(q)} OR Email LIKE ${soqlLikeContains(q)})`);
  const d = await c.api('GET', '/query', { params: { q: `SELECT Id, Name, Email, Username, Title FROM User WHERE ${where.join(' AND ')} ORDER BY Name LIMIT ${limit}` } });
  const owners = (d?.records || []).map((u) => ({ id: u.Id, name: u.Name, email: u.Email ?? null, username: u.Username ?? null, title: u.Title ?? null }));
  return { count: owners.length, owners };
}

/** LOG AN ACTIVITY: a completed Task on a contact or lead (WhoId) or an account or opportunity (WhatId). */
export async function sfLogActivity(c, input = {}, { now = Date.now() } = {}) {
  const id = sfId(input.recordId || input.id);
  const objKey = sfObjectOfId(id);
  if (!objKey) fail(`${id} is not a contact (003), lead (00Q), account (001) or opportunity (006) id.`);
  const body = str(input.body).trim();
  if (!body) fail('body is the text to log, and it is empty.');
  if (body.length > 32000) fail('body is at most 32,000 characters (the Task Comments limit).');
  const channel = str(input.channel || 'other').toLowerCase();
  if (!SF_ACTIVITY_CHANNELS.includes(channel)) fail(`channel must be one of ${SF_ACTIVITY_CHANNELS.join(', ')}.`);
  const direction = input.direction == null || input.direction === '' ? '' : str(input.direction).toLowerCase();
  if (direction && !['inbound', 'outbound'].includes(direction)) fail('direction must be inbound or outbound.');
  const when = input.occurredAt ? isoDateTime(input.occurredAt) : new Date(now).toISOString();
  if (!when) fail(`occurredAt must be a date or date-time (it was "${input.occurredAt}").`);
  const chLabel = channel === 'sms' ? 'SMS' : channel === 'whatsapp' ? 'WhatsApp' : channel[0].toUpperCase() + channel.slice(1);
  const subject = str(input.subject || `${chLabel} activity${direction ? ` (${direction})` : ''}`).slice(0, 255);
  const task = { Subject: subject, Description: body, Status: 'Completed', Priority: 'Normal', ActivityDate: when.slice(0, 10), ...(['contact', 'lead'].includes(objKey) ? { WhoId: id } : { WhatId: id }), ...(channel === 'call' ? { TaskSubtype: 'Call' } : channel === 'email' ? { TaskSubtype: 'Email' } : {}) };
  const d = await c.api('POST', '/sobjects/Task/', { body: task });
  if (!d?.id) fail('Salesforce did not create the task (no id came back).', 502);
  const back = await c.api('GET', '/query', { params: { q: `SELECT Id, Subject, Status, ActivityDate, WhoId, WhatId FROM Task WHERE Id = ${soqlStr(d.id)} LIMIT 1` } });
  const t = (back?.records || [])[0] || null;
  if (!t) fail(`Salesforce created task ${d.id} but it does not read back.`, 502);
  await audit({ type: 'crm.salesforce.activity', recordId: id, taskId: d.id });
  return { taskId: d.id, recordId: id, object: objKey, task: { id: t.Id, subject: t.Subject, status: t.Status, date: t.ActivityDate, whoId: t.WhoId ?? null, whatId: t.WhatId ?? null } };
}

/** Is there already a Contact or an unconverted Lead with this email? → { object, id } or null. Contacts win. */
export async function sfFindPerson(c, email) {
  for (const objKey of ['contact', 'lead']) {
    const obj = SF_OBJECTS[objKey];
    const d = await c.api('GET', '/query', { params: { q: `SELECT Id FROM ${obj.sobject} WHERE Email = ${soqlStr(email)}${objKey === 'lead' ? ' AND IsConverted = false' : ''} LIMIT 1` } });
    const r = (d?.records || [])[0]; if (r?.Id) return { object: objKey, id: r.Id };
  }
  return null;
}

/**
 * UPSERT A PERSON BY EMAIL: the existing Contact (or unconverted Lead) is updated with the fields given (or left as it is
 * with `onExisting: 'skip'`); nobody found → a new Lead (or Contact with `createAs: 'contact'`). Read back either way.
 * input: { email, firstName?, lastName?, company?, phone?, title?, leadSource?, description?, fields? }
 * → { action: 'created'|'updated'|'exists', object, id, record? }
 */
export async function sfUpsertPerson(c, input = {}, { onExisting = 'update', createAs = 'lead' } = {}) {
  const email = str(input.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Pass a valid email: it is what a person is matched on.');
  const existing = await sfFindPerson(c, email);
  const pick = (objKey) => { const out = { fields: input.fields }; for (const [k, spec] of Object.entries(SF_UNIFIED)) if (input[k] !== undefined && spec.on.includes(objKey)) out[k] = input[k]; return out; };
  if (existing) {
    if (onExisting === 'skip') return { action: 'exists', object: existing.object, id: existing.id };
    const patch = pick(existing.object); delete patch.email;
    const hasAny = Object.keys(patch).some((k) => k !== 'fields' && patch[k] !== undefined) || (patch.fields && Object.keys(patch.fields).length);
    if (!hasAny) return { action: 'exists', object: existing.object, id: existing.id };
    const u = await sfUpdate(c, { object: existing.object, id: existing.id, ...patch });
    return { action: 'updated', object: existing.object, id: existing.id, record: u.record };
  }
  const objKey = createAs === 'contact' ? 'contact' : 'lead';
  const made = await sfCreate(c, { object: objKey, ...pick(objKey), email, lastName: input.lastName || email.split('@')[0] });
  return { action: 'created', object: objKey, id: made.id, record: made.record, ...(made.companyDefaulted ? { companyDefaulted: true } : {}) };
}
