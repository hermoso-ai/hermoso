import { str, refuse } from './util.js';

export const FIELD_TYPES = Object.freeze(['text', 'number', 'date', 'boolean', 'select']);
export const FIELD_LIMITS = Object.freeze({
  defs: 40,
  nameMax: 60,
  options: 50,
  optionMax: 100,
  textMax: 500,
});
/** Slugs the contact itself owns (name, email…) can never be a custom field: a value there would be read as the contact's own. */
export const RESERVED_SLUGS = Object.freeze(['id', 'name', 'first_name', 'last_name', 'company', 'email', 'emails', 'phone', 'phones', 'tags', 'notes', 'consent', 'subscribed', 'channels', 'source', 'fields']);

/** The slug rule the contacts store uses for every field key, so a definition and a stored value can never disagree. */
export const slugOf = (k) => str(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
export const fieldsShape = (v) => ({ fields: Array.isArray(v?.fields) ? v.fields.filter((f) => f && f.slug && FIELD_TYPES.includes(f.type)) : [] });
export const newFieldId = (rand) => `cf_${str(rand) || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8))}`;

/** A definition by id or slug (or by its name as written). */
export function findField(state, ref) {
  const r = str(ref).trim(); if (!r) return null;
  const list = fieldsShape(state).fields;
  return list.find((f) => f.id === r) || list.find((f) => f.slug === slugOf(r)) || null;
}
/** slug → definition, for the contact save path. */
export const fieldDefMap = (state) => Object.fromEntries(fieldsShape(state).fields.map((f) => [f.slug, f]));

function normOptions(raw, label) {
  const arr = Array.isArray(raw) ? raw : (raw == null || raw === '' ? [] : str(raw).split(/[,;]\s*/));
  const out = [];
  for (const o of arr) {
    const s = str(o).replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (s.length > FIELD_LIMITS.optionMax) return refuse(`${label}: the option "${s.slice(0, 40)}…" is ${s.length} characters; an option is at most ${FIELD_LIMITS.optionMax}.`);
    if (!out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  if (out.length > FIELD_LIMITS.options) return refuse(`${label} has ${out.length} options; a select field holds at most ${FIELD_LIMITS.options}.`);
  return { ok: true, options: out };
}

/** Create one definition. → { ok, state, field } or { ok:false, error }. */
export function createField(state0, input = {}, { now = Date.now(), rand = null } = {}) {
  const state = fieldsShape(state0);
  const name = str(input.name).replace(/\s+/g, ' ').trim();
  if (!name) return refuse('A custom field needs a name.');
  if (name.length > FIELD_LIMITS.nameMax) return refuse(`The field name is ${name.length} characters; the limit is ${FIELD_LIMITS.nameMax}.`);
  const slug = slugOf(input.slug || name);
  if (!slug) return refuse('The field name (or slug) needs at least one letter or digit.');
  if (RESERVED_SLUGS.includes(slug)) return refuse(`"${slug}" is part of every contact already (${RESERVED_SLUGS.join(', ')}), so it cannot be a custom field. Give it another name.`);
  const type = str(input.type || 'text').trim().toLowerCase();
  if (!FIELD_TYPES.includes(type)) return refuse(`type is one of ${FIELD_TYPES.join(', ')}.`);
  if (state.fields.some((f) => f.slug === slug)) return refuse(`A field with the slug "${slug}" already exists. Update it, or give this one another name.`, { status: 409 });
  if (state.fields.length >= FIELD_LIMITS.defs) return refuse(`A workspace defines at most ${FIELD_LIMITS.defs} custom fields.`);
  let options = [];
  if (type === 'select') {
    const o = normOptions(input.options, `The select field "${name}"`); if (!o.ok) return o;
    if (!o.options.length) return refuse('A select field needs its options (e.g. options: ["Gold", "Silver"]).');
    options = o.options;
  } else if (input.options != null && (Array.isArray(input.options) ? input.options.length : str(input.options).trim())) return refuse(`Only a select field takes options; "${name}" is ${type}.`);
  const field = { id: newFieldId(typeof rand === 'function' ? rand() : rand), name, slug, type, ...(type === 'select' ? { options } : {}), createdAt: now, updatedAt: now };
  return { ok: true, field, state: { ...state, fields: [...state.fields, field] } };
}

/**
 * Rename a definition or change a select's options. The type and the slug never change.
 * → { ok, state, field, removedOptions[] } (the caller can count the contacts still holding a removed option).
 */
export function updateField(state0, ref, input = {}, { now = Date.now() } = {}) {
  const state = fieldsShape(state0);
  const f = findField(state, ref); if (!f) return refuse(`No custom field "${str(ref).slice(0, 60)}". List them first.`, { status: 404 });
  if (input.type != null && str(input.type).trim().toLowerCase() !== f.type) return refuse(`A field's type cannot be changed after it is created ("${f.name}" is ${f.type}). Create a new field with the type you want.`);
  if (input.slug != null && slugOf(input.slug) !== f.slug) return refuse('A field\'s slug cannot be changed (it is how every value is stored). Create a new field instead.');
  const next = { ...f };
  if (input.name != null) {
    const name = str(input.name).replace(/\s+/g, ' ').trim();
    if (!name) return refuse('The field name cannot be empty.');
    if (name.length > FIELD_LIMITS.nameMax) return refuse(`The field name is ${name.length} characters; the limit is ${FIELD_LIMITS.nameMax}.`);
    next.name = name;
  }
  let removedOptions = [];
  if (input.options != null) {
    if (f.type !== 'select') return refuse(`Only a select field takes options; "${f.name}" is ${f.type}.`);
    const o = normOptions(input.options, `The select field "${next.name}"`); if (!o.ok) return o;
    if (!o.options.length) return refuse('A select field keeps at least one option.');
    removedOptions = (f.options || []).filter((x) => !o.options.some((y) => y.toLowerCase() === x.toLowerCase()));
    next.options = o.options;
  }
  next.updatedAt = now;
  return { ok: true, field: next, removedOptions, state: { ...state, fields: state.fields.map((x) => (x.id === f.id ? next : x)) } };
}

export function deleteField(state0, ref) {
  const state = fieldsShape(state0);
  const f = findField(state, ref); if (!f) return refuse(`No custom field "${str(ref).slice(0, 60)}".`, { status: 404 });
  return { ok: true, field: f, state: { ...state, fields: state.fields.filter((x) => x.id !== f.id) } };
}

const TRUE_WORDS = new Set(['true', 'yes', 'y', '1', 'on']);
const FALSE_WORDS = new Set(['false', 'no', 'n', '0', 'off']);
/**
 * A value as the field's type, in its one stored spelling. → { ok, value } or { ok:false, error }.
 * number: a finite number ("1,200.50" reads as 1200.5), stored as JavaScript writes it; date: a calendar day, YYYY-MM-DD
 * (a full ISO time keeps its UTC day); boolean: true/false/yes/no/1/0; select: one of the options (any case).
 */
export function coerceValue(def, raw) {
  if (!def) { const s = str(raw).trim(); return { ok: true, value: s.slice(0, FIELD_LIMITS.textMax) }; }
  const label = `"${def.name}"`;
  if (raw === null || raw === undefined) return refuse(`${label} needs a value (null clears it).`);
  if (typeof raw === 'object') return refuse(`${label} takes one ${def.type} value, not a list or an object.`);
  const s = str(raw).trim();
  if (def.type === 'text') {
    if (s.length > FIELD_LIMITS.textMax) return refuse(`${label} is ${s.length} characters; a field value is at most ${FIELD_LIMITS.textMax}.`);
    return { ok: true, value: s };
  }
  if (def.type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(s.replace(/,(?=\d{3}(\D|$))/g, ''));
    if (s === '' || !Number.isFinite(n)) return refuse(`${label} is a number field; "${s.slice(0, 40)}" is not a number.`);
    return { ok: true, value: String(n) };
  }
  if (def.type === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) {
      const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      if (d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]) return { ok: true, value: s };
      return refuse(`${label} is a date field; ${s} is not a day on the calendar.`);
    }
    const t = /^\d{4}-\d{2}-\d{2}T/.test(s) ? Date.parse(s) : NaN;
    if (Number.isFinite(t)) return { ok: true, value: new Date(t).toISOString().slice(0, 10) };
    return refuse(`${label} is a date field; write the day as YYYY-MM-DD (e.g. 2026-11-25).`);
  }
  if (def.type === 'boolean') {
    const w = typeof raw === 'boolean' ? String(raw) : s.toLowerCase();
    if (TRUE_WORDS.has(w)) return { ok: true, value: 'true' };
    if (FALSE_WORDS.has(w)) return { ok: true, value: 'false' };
    return refuse(`${label} is a yes/no field; "${s.slice(0, 40)}" is neither (use true or false).`);
  }
  const hit = (def.options || []).find((o) => o.toLowerCase() === s.toLowerCase());
  if (!hit) return refuse(`${label} is one of: ${(def.options || []).join(', ')}. "${s.slice(0, 40)}" is not one of them.`);
  return { ok: true, value: hit };
}

/** A stored value read back as its type (number, boolean, or the string). */
export function typedValue(def, stored) {
  if (stored == null || stored === '') return null;
  if (!def) return str(stored);
  if (def.type === 'number') { const n = Number(stored); return Number.isFinite(n) ? n : str(stored); }
  if (def.type === 'boolean') return str(stored) === 'true' ? true : str(stored) === 'false' ? false : str(stored);
  return str(stored);
}

/**
 * Do a contact's stored fields hold every value in `want` ({ slug: value })? Each is compared as its field's type ("5"
 * and 5 are the same number; "Gold" and "gold" the same option); a slug with no definition is compared as text,
 * case-insensitively. A wanted value that is not a valid value of its field matches nobody (never "everyone").
 */
export function fieldsMatch(contactFields, want, defs = {}) {
  const have = contactFields && typeof contactFields === 'object' ? contactFields : {};
  for (const [k0, v] of Object.entries(want && typeof want === 'object' ? want : {})) {
    const k = slugOf(k0), def = defs[k];
    const stored = have[k];
    if (v === null) { if (stored != null && stored !== '') return false; continue; }
    if (stored == null || stored === '') return false;
    const w = coerceValue(def, v); if (!w.ok) return false;
    if (def ? w.value !== str(stored) : w.value.toLowerCase() !== str(stored).trim().toLowerCase()) return false;
  }
  return true;
}
/** Refuse a filter that names a typed field with a value that field can never hold, before anything runs. */
export function filterError(want, defs = {}) {
  for (const [k0, v] of Object.entries(want && typeof want === 'object' ? want : {})) {
    if (v === null) continue;
    const def = defs[slugOf(k0)]; if (!def) continue;
    const w = coerceValue(def, v); if (!w.ok) return `customFields.${slugOf(k0)}: ${w.error}`;
  }
  return '';
}

/** One definition for a caller, with how many contacts hold a value for it (when the caller counted). */
export function fieldView(f, count = null) {
  return { id: f.id, name: f.name, slug: f.slug, type: f.type, ...(f.type === 'select' ? { options: f.options || [] } : {}), ...(count != null ? { contactsWithValue: count } : {}), createdAt: new Date(f.createdAt || 0).toISOString(), updatedAt: new Date(f.updatedAt || 0).toISOString() };
}
