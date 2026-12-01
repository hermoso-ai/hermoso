import { str, fail } from './util.js';
import { normEmail, cleanName } from './address.js';
import { fieldKey } from './merge.js';
import { validTimeZone } from './window.js';
import { normFact, factFromSignal } from './replies.js';
import { normLeadBasis, LEAD_BASES } from './compliance.js';
import { EMAIL_LIMITS } from './limits.js';

export const LEAD_STATUSES = Object.freeze(['active', 'replied', 'unsubscribed', 'bounced', 'do_not_contact']);
/** A lead in one of these is never sent to. */
export const LEAD_BLOCKED = Object.freeze(new Set(['unsubscribed', 'bounced', 'do_not_contact']));
/** A stable id for an address (FNV-1a), so the same person is the same row everywhere. */
export const leadIdFor = (email) => { const e = normEmail(email); if (!e) return ''; let h = 2166136261; for (let i = 0; i < e.length; i++) { h ^= e.charCodeAt(i); h = Math.imul(h, 16777619); } return `ld_${(h >>> 0).toString(36)}${e.length.toString(36)}`; };
const LEAD_KNOWN = new Set(['email', 'name', 'firstname', 'first_name', 'lastname', 'last_name', 'company', 'status', 'note', 'fields', 'id', 'basis', 'basis_note', 'basisnote', 'timezone', 'time_zone', 'fact', 'signal']);

/** One row (from a call or a sheet) → { ok, lead } or the reason it is not one. Unknown columns become free-form fields. */
export function normLead(row, now = Date.now()) {
  const r = row && typeof row === 'object' ? row : { email: row };
  const get = (...ks) => { for (const k of Object.keys(r)) if (ks.includes(k.toLowerCase().replace(/[\s-]+/g, '_'))) return r[k]; return undefined; };
  const email = normEmail(get('email', 'e_mail', 'email_address'));
  if (!email) return fail(`"${str(get('email', 'e_mail', 'email_address') ?? '').slice(0, 80) || '(empty)'}" is not an email address`);
  const fields = {};
  for (const [k, v] of Object.entries(r.fields && typeof r.fields === 'object' ? r.fields : {})) { const key = fieldKey(k); if (key && str(v).trim()) fields[key] = str(v).trim().slice(0, 500); }
  for (const [k, v] of Object.entries(r)) { const key = fieldKey(k); if (!key || LEAD_KNOWN.has(key) || LEAD_KNOWN.has(key.replace(/_/g, '')) || v == null || typeof v === 'object' || !str(v).trim()) continue; fields[key] = str(v).trim().slice(0, 500); }
  if (Object.keys(fields).length > 30) return fail(`${email} has more than 30 extra fields`);
  const status = str(get('status') || 'active').toLowerCase();
  if (!LEAD_STATUSES.includes(status)) return fail(`${email}: status must be one of ${LEAD_STATUSES.join(', ')}`);
  const basis = normLeadBasis(get('basis'));
  if (basis === null) return fail(`${email}: basis must be one of ${LEAD_BASES.join(', ')}`);
  const tz = str(get('timezone', 'time_zone')).trim();
  if (tz && !validTimeZone(tz)) return fail(`${email}: "${tz.slice(0, 40)}" is not a time zone (use a name like America/New_York)`);
  const fact = normFact(r.fact && typeof r.fact === 'object' ? r.fact : null) || (r.signal && typeof r.signal === 'object' ? factFromSignal(r.signal) : null);
  return { ok: true, lead: { id: leadIdFor(email), email, name: cleanName(get('name')), firstName: cleanName(get('first_name', 'firstname')), lastName: cleanName(get('last_name', 'lastname')), company: cleanName(get('company')), fields, status, note: str(get('note') || '').replace(/\s+/g, ' ').trim().slice(0, 500), ...(basis ? { basis } : {}), ...(str(get('basis_note', 'basisnote')).trim() ? { basisNote: str(get('basis_note', 'basisnote')).replace(/\s+/g, ' ').trim().slice(0, 300) } : {}), ...(tz ? { timeZone: tz } : {}), ...(fact ? { fact: { ...fact, at: now } } : {}), createdAt: now, updatedAt: now } };
}

/** Add rows to a lead map, de-duplicated by email. → { leads, added, updated, skipped:[{row, why}] } */
export function addLeads(map, rows, now = Date.now(), { max = EMAIL_LIMITS.leadsPerBrand } = {}) {
  const leads = { ...(map && typeof map === 'object' ? map : {}) };
  const added = [], updated = [], skipped = [], seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    const n = normLead(row, now);
    if (!n.ok) { skipped.push({ row: str(row?.email ?? row).slice(0, 80), why: n.error }); continue; }
    const l = n.lead;
    if (seen.has(l.id)) { skipped.push({ row: l.email, why: 'the same address appears twice in this call' }); continue; }
    seen.add(l.id);
    const prev = leads[l.id];
    if (!prev) { if (Object.keys(leads).length >= max) { skipped.push({ row: l.email, why: `a list holds at most ${max} leads` }); continue; } leads[l.id] = l; added.push(l.email); continue; }
    const rowNamesStatus = !!row && typeof row === 'object' && Object.keys(row).some((k) => k.toLowerCase() === 'status');
    const keepStatus = LEAD_BLOCKED.has(prev.status) || !rowNamesStatus;
    leads[l.id] = { ...prev, name: l.name || prev.name, firstName: l.firstName || prev.firstName, lastName: l.lastName || prev.lastName, company: l.company || prev.company, fields: { ...(prev.fields || {}), ...l.fields }, note: l.note || prev.note, status: keepStatus ? prev.status : l.status, ...(l.basis ? { basis: l.basis } : {}), ...(l.basisNote ? { basisNote: l.basisNote } : {}), ...(l.timeZone ? { timeZone: l.timeZone } : {}), ...(l.fact ? { fact: l.fact } : {}), updatedAt: now };
    updated.push(l.email);
  }
  return { leads, added, updated, skipped };
}
/** Find a lead by id or by email. */
export const findLead = (map, ref) => { const m = map && typeof map === 'object' ? map : {}; const r = str(ref).trim(); return m[r] || m[leadIdFor(r)] || null; };
