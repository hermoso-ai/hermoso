import { requestJson } from '../http.js';
import { conversionError, scrubSecrets } from '../util.js';

export const HUBSPOT_API_DEFAULT = 'https://api.hubapi.com';
/** HubSpot-defined association type ids, note → contact / deal. */
export const HS_NOTE_ASSOC = Object.freeze({ contact: 202, deal: 214 });
export const SF_API_VERSION_DEFAULT = 'v68.0';
/** Salesforce requires a Company on a Lead; this is written when none is known. */
export const SF_LEAD_NO_COMPANY = '[not provided]';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The existing contact id out of HubSpot's 409 (structured `errors[].context` or the "Existing ID: n" message), or null. */
export function hubspotExistingId(err) {
  if (Number(err?.response?.status ?? err?.status) !== 409) return null;
  const body = err?.response?.data || {};
  const ctxIds = [].concat(...(body?.errors || []).map((x) => [].concat(x?.context?.existingId || [], x?.context?.objectId || [])));
  const m = String(body?.message || err?.message || '').match(/Existing ID:\s*(\d+)/i);
  const id = String(ctxIds[0] || (m && m[1]) || '').trim();
  return /^\d+$/.test(id) ? id : null;
}

/** The note body for one conversion row (crmConversionRow's shape). */
export function hubspotNoteBody(row, contactId, { dealId = '' } = {}) {
  const associations = [{ to: { id: String(contactId) }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: HS_NOTE_ASSOC.contact }] }];
  if (dealId) associations.push({ to: { id: String(dealId) }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: HS_NOTE_ASSOC.deal }] });
  return { properties: { hs_timestamp: new Date(row.occurredAt || Date.now()).toISOString(), hs_note_body: `${row.title ? `<b>${esc(row.title)}</b><br>` : ''}${esc(row.body).replace(/\n/g, '<br>')}` }, associations };
}

async function hubspotUpsertContact(f, base, token, row) {
  const email = String(row.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw conversionError('HubSpot files a conversion on a contact by email, and this row has none.');
  const props = { email, ...(row.firstName ? { firstname: row.firstName } : {}), ...(row.lastName ? { lastname: row.lastName } : {}), ...(row.phone ? { phone: row.phone } : {}) };
  const h = { Authorization: `Bearer ${token}` };
  try {
    const { data } = await requestJson(f, { method: 'POST', url: `${base}/crm/v3/objects/contacts`, json: { properties: props }, headers: h });
    return String(data?.id || '');
  } catch (e) {
    const existing = hubspotExistingId(e);
    if (!existing) throw e;
    const { email: _e, ...patch } = props;
    const { data } = await requestJson(f, { method: 'PATCH', url: `${base}/crm/v3/objects/contacts/${existing}`, json: { properties: Object.keys(patch).length ? patch : { email } }, headers: h });
    return String(data?.id || existing);
  }
}

/**
 * @param {{fetch?:Function, accessToken:string, rows:object[], apiBase?:string, dealId?:string}} input
 * @returns {Promise<{ok:true, sent:number, accepted:number, failures:{index:number,message:string}[], note:string}>}
 */
export async function sendHubSpotConversions({ fetch: f, accessToken, rows = [], apiBase = HUBSPOT_API_DEFAULT, dealId = '' } = {}) {
  if (!accessToken) throw conversionError('Pass accessToken: a HubSpot token that can write contacts and notes.', 401, { connector: 'hubspot' });
  const base = String(apiBase).replace(/\/+$/, '');
  const failures = []; let accepted = 0;
  for (const [index, r] of rows.entries()) {
    try {
      const contactId = await hubspotUpsertContact(f, base, accessToken, r);
      const { data } = await requestJson(f, { method: 'POST', url: `${base}/crm/v3/objects/notes`, json: hubspotNoteBody(r, contactId, { dealId }), headers: { Authorization: `Bearer ${accessToken}` } });
      if (!data?.id) throw conversionError('HubSpot answered without an id for the note, so it cannot be confirmed.', 502);
      accepted++;
    } catch (e) {
      const s = Number(e?.response?.status ?? e?.status) || 0;
      if (s === 401) throw conversionError('HubSpot refused the access token; reconnect HubSpot.', 401, { connector: 'hubspot', kind: 'auth', platform: 'hubspot' });
      failures.push({ index, message: scrubSecrets(e?.response?.data?.message || e?.message || 'HubSpot refused it', [accessToken]).slice(0, 300) });
    }
  }
  return { ok: true, sent: rows.length, accepted, failures, note: `HubSpot recorded ${accepted} of ${rows.length} conversion(s), each as a note on the contact.` };
}

const soqlEsc = (v) => String(v ?? '').replace(/[\\'"\n\r\t\b\f]/g, (ch) => ({ '\\': '\\\\', "'": "\\'", '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' }[ch]));
/** A SOQL string literal. */
export const soqlStr = (v) => `'${soqlEsc(v)}'`;

/** A Salesforce REST client over the user's instance URL + token. */
export function salesforceClient({ fetch: f, instanceUrl, accessToken, version = SF_API_VERSION_DEFAULT }) {
  const base = `${String(instanceUrl || '').replace(/\/+$/, '')}/services/data/${version}`;
  return {
    api: async (method, path, { body, params } = {}) => (await requestJson(f, { method, url: `${base}${path}`, query: params, ...(body !== undefined ? { json: body } : {}), headers: { Authorization: `Bearer ${accessToken}` } })).data,
  };
}

/** Is there already a Contact or open Lead with this email? → { object, id } or null. */
export async function salesforceFindPerson(c, email) {
  for (const [object, sobject, extra] of [['contact', 'Contact', ''], ['lead', 'Lead', ' AND IsConverted = false']]) {
    const d = await c.api('GET', '/query', { params: { q: `SELECT Id FROM ${sobject} WHERE Email = ${soqlStr(email)}${extra} LIMIT 1` } });
    const r = (d?.records || [])[0]; if (r?.Id) return { object, id: r.Id };
  }
  return null;
}

/** The completed Task a conversion logs. WhoId links it to the Contact or Lead. */
export function salesforceTaskBody(row, whoId) {
  const when = new Date(row.occurredAt || Date.now()).toISOString();
  return { Subject: String(row.title || 'Conversion').slice(0, 255), Description: String(row.body || '').slice(0, 32000), Status: 'Completed', Priority: 'Normal', ActivityDate: when.slice(0, 10), WhoId: whoId };
}

/**
 * @param {{fetch?:Function, instanceUrl:string, accessToken:string, rows:object[], version?:string}} input
 */
export async function sendSalesforceConversions({ fetch: f, instanceUrl, accessToken, rows = [], version = SF_API_VERSION_DEFAULT } = {}) {
  if (!accessToken || !instanceUrl) throw conversionError('Pass instanceUrl and accessToken for the Salesforce org.', 401, { connector: 'salesforce' });
  const c = salesforceClient({ fetch: f, instanceUrl, accessToken, version });
  const failures = []; let accepted = 0;
  for (const [index, r] of rows.entries()) {
    try {
      const email = String(r.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) throw conversionError('Salesforce files a conversion on a person by email, and this row has none.');
      let who = await salesforceFindPerson(c, email);
      if (!who) {
        const object = r.createAs === 'contact' ? 'contact' : 'lead';
        const body = { Email: email, ...(r.firstName ? { FirstName: r.firstName } : {}), LastName: r.lastName || email.split('@')[0], ...(r.phone ? { Phone: r.phone } : {}), ...(object === 'lead' ? { Company: SF_LEAD_NO_COMPANY } : {}) };
        const made = await c.api('POST', `/sobjects/${object === 'lead' ? 'Lead' : 'Contact'}/`, { body });
        if (!made?.id) throw conversionError(`Salesforce did not create the ${object} (no id came back).`, 502);
        who = { object, id: made.id };
      }
      const t = await c.api('POST', '/sobjects/Task/', { body: salesforceTaskBody(r, who.id) });
      if (!t?.id) throw conversionError('Salesforce did not create the task (no id came back).', 502);
      accepted++;
    } catch (e) {
      const s = Number(e?.response?.status ?? e?.status) || 0;
      if (s === 401) throw conversionError('Salesforce refused the session; reconnect Salesforce.', 401, { connector: 'salesforce', kind: 'auth', platform: 'salesforce' });
      const d = e?.response?.data;
      const said = Array.isArray(d) ? d.map((x) => x?.message).filter(Boolean).join('; ') : d?.message;
      failures.push({ index, message: scrubSecrets(said || e?.message || 'Salesforce refused it', [accessToken]).slice(0, 300) });
    }
  }
  return { ok: true, sent: rows.length, accepted, failures, note: `Salesforce recorded ${accepted} of ${rows.length} conversion(s), each as a completed task on the Contact or Lead.` };
}
