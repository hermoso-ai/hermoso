import { str } from './util.js';

export const MERGE_FIELDS = Object.freeze(['first_name', 'last_name', 'name', 'company', 'email', 'fact', 'first_line', 'booking_link']);
export const MERGE_RE = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]{0,39})\s*\}\}/g;
export const fieldKey = (k) => str(k).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Every merge field the templates use (lower-cased, de-duplicated). */
export function mergeFieldsUsed(...templates) {
  const out = new Set();
  for (const t of templates) for (const m of str(t).matchAll(MERGE_RE)) out.add(m[1].toLowerCase());
  return [...out];
}
/** Braces that are not a well-formed {{field}} ("{{first name}}", "{first_name}}") → the bad fragment, else ''. */
export function malformedMerge(template) {
  const stripped = str(template).replace(MERGE_RE, '');
  const m = /\{\{[^}]*\}?\}?|\}\}/.exec(stripped);
  return m ? m[0].slice(0, 40) : '';
}
/** A lead → its merge values (first/last name derived from `name` when absent; free-form fields added). */
export function leadMergeValues(lead) {
  const l = lead || {};
  const first = str(l.firstName).trim() || str(l.name).trim().split(/\s+/)[0] || '';
  const last = str(l.lastName).trim() || (str(l.name).trim().includes(' ') ? str(l.name).trim().split(/\s+/).slice(1).join(' ') : '');
  const vals = { first_name: first, last_name: last, name: str(l.name).trim() || [first, last].filter(Boolean).join(' '), company: str(l.company).trim(), email: str(l.email).trim(), fact: str(l.fact?.text).trim(), first_line: str(l.firstLine?.text).trim() };
  for (const [k, v] of Object.entries(l.fields && typeof l.fields === 'object' ? l.fields : {})) { const key = fieldKey(k); if (key && !(key in vals)) vals[key] = str(v).trim(); }
  return vals;
}
/** { ok, text } or { ok:false, missing:[field…] }. Never partially filled. */
export function renderMerge(template, lead) {
  const vals = leadMergeValues(lead), missing = [];
  const text = str(template).replace(MERGE_RE, (m, k) => { const v = vals[k.toLowerCase()]; if (!v) { if (!missing.includes(k.toLowerCase())) missing.push(k.toLowerCase()); return m; } return v; });
  return missing.length ? { ok: false, missing } : { ok: true, text };
}
/** The lead with the sender's own values ({{booking_link}}, also written {{bookingLink}}) laid under its fields. */
export const withSenderValues = (lead, identity = {}) => (lead && str(identity?.bookingLink).trim() ? { ...lead, fields: { booking_link: str(identity.bookingLink).trim(), bookinglink: str(identity.bookingLink).trim(), ...(lead.fields || {}) } } : lead);
export const senderLeads = (leads, identity) => (str(identity?.bookingLink).trim() ? Object.fromEntries(Object.entries(leads || {}).map(([k, l]) => [k, withSenderValues(l, identity)])) : leads);
