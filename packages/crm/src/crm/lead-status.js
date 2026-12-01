import { str, audit } from './util.js';
import { memoryStore, assertStore, keyedUpdater } from './store.js';

export const LEAD_STATUS_KEY = 'crm.leads.status.v1';
export const LEAD_WEB_KEY = 'crm.leads.web.v1';
export const LEAD_STATUSES = Object.freeze(['new', 'contacted', 'qualified', 'converted', 'lost']);
export const LEAD_LIMITS = Object.freeze({ statuses: 20000, web: 5000, fields: 40, fieldLen: 1000 });

const fail = (msg) => ({ error: msg });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLATFORM_RE = /^[a-z][a-z_]{1,20}$/;

/** "meta:123" from {platform, leadId}; null when malformed. */
export function leadKey(platform, leadId) {
  const p = str(platform).trim().toLowerCase(), id = str(leadId).trim();
  if (!PLATFORM_RE.test(p) || !id || id.length > 200 || /\s/.test(id)) return null;
  return `${p}:${id}`;
}

/** Validate one status update → { key, rec } or { error }. value is a non-negative number with a 3-letter currency. */
export function leadUpdateCheck(input = {}, { now = Date.now(), by = '' } = {}) {
  let platform = input.platform, leadId = input.leadId;
  if (!leadId && input.key) { const k = str(input.key); const i = k.indexOf(':'); platform = k.slice(0, i); leadId = k.slice(i + 1); }
  const key = leadKey(platform, leadId);
  if (!key) return fail('Name the lead: platform (meta, linkedin, tiktok, x, snapchat, chatgpt or web) and leadId.');
  const status = str(input.status).trim().toLowerCase();
  if (!LEAD_STATUSES.includes(status)) return fail(`status must be one of ${LEAD_STATUSES.join(', ')}.`);
  const rec = { status, at: now, ...(by ? { by: str(by).slice(0, 80) } : {}) };
  if (input.value !== undefined && input.value !== null && input.value !== '') {
    const v = Number(input.value);
    if (!Number.isFinite(v) || v < 0 || v > 1e9) return fail('value must be a number from 0 to 1,000,000,000.');
    const cur = str(input.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return fail('A value needs its currency: a 3-letter code such as USD or EUR.');
    rec.value = Math.round(v * 100) / 100; rec.currency = cur;
  }
  return { key, rec };
}

/** Fold one update into the state (keeps the previous status as `from`, prunes the oldest past the cap). */
export function leadFoldStatus(store = {}, key, rec, { cap = LEAD_LIMITS.statuses } = {}) {
  const leads = { ...(store.leads || {}) };
  const prev = leads[key];
  const keepValue = rec.value === undefined && prev && prev.value !== undefined ? { value: prev.value, currency: prev.currency } : {};
  leads[key] = { ...rec, ...keepValue, ...(prev ? { from: prev.status } : {}) };
  const keys = Object.keys(leads);
  if (keys.length > cap) for (const k of keys.sort((a, b) => (leads[a].at || 0) - (leads[b].at || 0)).slice(0, keys.length - cap)) delete leads[k];
  return { leads, previous: prev ? prev.status : null };
}

/** A lead from the workspace's own form. Needs an email or a phone. → { lead } or { error }. */
export function webLeadCheck(input = {}, { now = Date.now(), rand = () => Math.random().toString(36).slice(2, 10) } = {}) {
  const email = str(input.email).trim().toLowerCase();
  const phone = str(input.phone).trim();
  if (email && !EMAIL_RE.test(email)) return fail(`"${email.slice(0, 80)}" is not an email address.`);
  if (phone && !/^\+?[0-9 ()\-.]{6,24}$/.test(phone)) return fail('phone must be a phone number, ideally in international format (+15551234567).');
  if (!email && !phone) return fail('A lead needs an email or a phone.');
  const fields = {};
  if (input.fields != null) {
    if (typeof input.fields !== 'object' || Array.isArray(input.fields)) return fail('fields is an object of the form\'s answers: {"company": "Acme", "budget": "5k"}.');
    for (const [k, v] of Object.entries(input.fields).slice(0, LEAD_LIMITS.fields)) {
      const key = str(k).trim().slice(0, 80); if (!key) continue;
      fields[key] = Array.isArray(v) ? v.map(str).join(', ').slice(0, LEAD_LIMITS.fieldLen) : str(v).slice(0, LEAD_LIMITS.fieldLen);
    }
  }
  let sourceUrl = str(input.sourceUrl).trim();
  if (sourceUrl) { try { const u = new URL(sourceUrl); if (!/^https?:$/.test(u.protocol)) throw new Error('scheme'); sourceUrl = u.href.slice(0, 500); } catch { return fail('sourceUrl must be the http(s) address of the page the form is on.'); } }
  const submittedAt = input.submittedAt ? Date.parse(input.submittedAt) : now;
  if (!Number.isFinite(submittedAt)) return fail('submittedAt must be an ISO date and time.');
  const id = str(input.leadId).trim() ? str(input.leadId).trim().slice(0, 120) : `web_${now.toString(36)}${rand()}`;
  if (/\s/.test(id)) return fail('leadId cannot contain spaces.');
  return { lead: { id, platform: 'web', email, phone, name: str(input.name).trim().slice(0, 200), fields, formName: str(input.formName).trim().slice(0, 200), formId: str(input.formId).trim().slice(0, 120),
    sourceUrl, submittedAt: new Date(submittedAt).toISOString(), createdAt: new Date(now).toISOString() } };
}
/** Add a web lead (an existing id is replaced, never duplicated). */
export function webLeadFold(store = {}, lead, { cap = LEAD_LIMITS.web } = {}) {
  const rest = (store.leads || []).filter((l) => l.id !== lead.id);
  return { leads: [lead, ...rest].slice(0, cap), replaced: rest.length !== (store.leads || []).length };
}

/** Join statuses onto gathered leads [{platform, id, email, name, phone, formName, createdAt, answers}]; no status = `new`. */
export function leadsWithStatus(gathered = [], store = {}) {
  const st = store.leads || {};
  return gathered.map((l) => {
    const k = leadKey(l.platform, l.id);
    const s = k ? st[k] : null;
    return { ...l, key: k, status: s ? s.status : 'new', ...(s && s.value !== undefined ? { value: s.value, currency: s.currency } : {}), ...(s ? { statusAt: new Date(s.at).toISOString() } : {}) };
  });
}
export function leadFilter(rows, { status = '', platform = '', search = '' } = {}) {
  const st = str(status).trim().toLowerCase(), pf = str(platform).trim().toLowerCase(), q = str(search).trim().toLowerCase();
  return rows.filter((r) => (!st || r.status === st) && (!pf || r.platform === pf) && (!q || [r.email, r.name, r.phone, r.formName].some((x) => str(x).toLowerCase().includes(q))));
}
/** Every status present, with 0 when none has it; value summed per currency. */
export function leadCounts(rows) {
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
  const value = {};
  for (const r of rows) {
    counts[r.status] = (counts[r.status] || 0) + 1;
    if (r.value != null && r.currency) value[r.currency] = Math.round(((value[r.currency] || 0) + r.value) * 100) / 100;
  }
  return { counts, total: rows.length, value };
}

/**
 * createLeadBoard({ store?, workspace?, now? }) — statuses and web leads for one workspace.
 * `list(gathered, filter)` joins the stored statuses onto whatever lead rows the caller read from its platforms.
 */
export function createLeadBoard({ store = memoryStore(), workspace = 'default', now = () => Date.now() } = {}) {
  assertStore(store);
  const update = keyedUpdater(store);
  const sKey = `${LEAD_STATUS_KEY}:${workspace}`, wKey = `${LEAD_WEB_KEY}:${workspace}`;
  const bad = (m) => Object.assign(new Error(m), { status: 400, userInput: true });
  return {
    async setStatus(input, { by = '' } = {}) {
      const c = leadUpdateCheck(input, { now: now(), by }); if (c.error) throw bad(c.error);
      const r = await update(sKey, (cur) => { const f = leadFoldStatus(cur || {}, c.key, c.rec); return { value: { leads: f.leads }, result: { key: c.key, ...f.leads[c.key], previous: f.previous } }; });
      await audit({ type: 'crm.leads.status', workspace, key: c.key, status: c.rec.status, previous: r.previous });
      return r;
    },
    async addWebLead(input) {
      const c = webLeadCheck(input, { now: now() }); if (c.error) throw bad(c.error);
      const r = await update(wKey, (cur) => { const f = webLeadFold(cur || {}, c.lead); return { value: { leads: f.leads }, result: { lead: c.lead, replaced: f.replaced } }; });
      await audit({ type: 'crm.leads.web', workspace, leadId: c.lead.id, replaced: r.replaced });
      return r;
    },
    async webLeads() { return ((await store.get(wKey)) || {}).leads || []; },
    async list(gathered = [], filter = {}) {
      const st = (await store.get(sKey)) || {};
      const web = filter.includeWeb === false ? [] : ((await store.get(wKey)) || {}).leads || [];
      const rows = leadFilter(leadsWithStatus([...gathered, ...web], st), filter);
      return { leads: rows, ...leadCounts(rows) };
    },
  };
}
