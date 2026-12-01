import { str, refuse, normE164, classifyKeyword, audit } from './util.js';
import { coerceValue as coerceFieldValue, fieldDefMap, createField, updateField, deleteField, fieldsShape, fieldView, fieldsMatch, filterError } from './fields.js';
import { memoryStore, assertStore, keyedUpdater } from './store.js';

export const CONTACTS_KEY = 'crm.contacts.v1';
export const CONTACT_FIELDS_KEY = 'crm.contactfields.v1';
export const CONTACT_LIMITS = Object.freeze({
  perWorkspace: 20000,
  perCall: 1000,
  fields: 40,
  tags: 30,
  sources: 20,
  textMax: 500,
  notesMax: 4000,
});

export const CONTACT_PLATFORMS = Object.freeze({
  email: { label: 'Email', sends: true },
  sms: { label: 'SMS', sends: true },
  whatsapp: { label: 'WhatsApp', sends: true },
  instagram: { label: 'Instagram', sends: true },
  facebook: { label: 'Messenger', sends: true },
  imessage: { label: 'iMessage', sends: true },
  telegram: { label: 'Telegram', sends: true },
  line: { label: 'LINE', sends: true },
  x: { label: 'X', sends: true },
  tiktok: { label: 'TikTok', sends: false },
  bluesky: { label: 'Bluesky', sends: true },
  linkedin: { label: 'LinkedIn', sends: false },
  youtube: { label: 'YouTube', sends: false },
  threads: { label: 'Threads', sends: false },
  slack: { label: 'Slack', sends: true },
  discord: { label: 'Discord', sends: false },
  wechat: { label: 'WeChat', sends: false },
});
export const isPlatform = (p) => Object.prototype.hasOwnProperty.call(CONTACT_PLATFORMS, str(p));
const PLATFORM_ALIAS = Object.freeze({ messenger: 'facebook', fb: 'facebook', ig: 'instagram', twitter: 'x', text: 'sms', phone: 'sms', wa: 'whatsapp', mail: 'email', imsg: 'imessage', apple: 'imessage' });
export const normPlatform = (p) => { const s = str(p).trim().toLowerCase(); return isPlatform(s) ? s : (PLATFORM_ALIAS[s] || ''); };

/** Where a contact came from. Any other string is kept as given (lower-cased, 40 chars): the user's own label. */
export const CONTACT_SOURCES = Object.freeze(['manual', 'import', 'email_leads', 'sms_consents', 'inbox', 'creators', 'shopify', 'stripe', 'hubspot', 'salesforce', 'mailchimp', 'klaviyo', 'highlevel', 'sequence', 'lead_form']);
export const CONSENT_STATES = Object.freeze(['opted_in', 'opted_out']);

const EMAIL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export function normContactEmail(v) { const s = str(v).trim().toLowerCase(); return s && s.length <= 254 && EMAIL_RE.test(s) ? s : ''; }
export const normPhone = (v) => normE164(v);
/** A handle as people write it: "@Ann.Lee" → "ann.lee". */
export const normHandle = (v) => str(v).trim().replace(/^@+/, '').replace(/^https?:\/\/[^/]+\//i, '').replace(/[/?#].*$/, '').toLowerCase().slice(0, 100);
const normId = (v) => str(v).trim().slice(0, 120);

/** Every identity key of one contact: what two records of the same person can share. */
export function identityKeys(c) {
  const out = [];
  for (const e of c?.emails || []) out.push(`email:${e}`);
  for (const p of c?.phones || []) out.push(`phone:${p}`);
  for (const ch of c?.channels || []) {
    if (ch.platform === 'whatsapp' || ch.platform === 'sms') { if (ch.id) out.push(`phone:${ch.id}`); continue; }
    if (ch.platform === 'email') { if (ch.id) out.push(`email:${ch.id}`); continue; }
    if (ch.platform === 'imessage') { if (ch.id) out.push(ch.id.startsWith('+') ? `phone:${ch.id}` : `email:${ch.id}`); continue; }
    if (ch.id) out.push(`${ch.platform}:${ch.id}`);
    if (ch.handle) out.push(`${ch.platform}@${ch.handle}`);
  }
  return [...new Set(out)];
}

/** One channel entry as a caller writes it: { platform, id?, handle?, account? } → a channel, or why not. */
export function normChannel(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const platform = normPlatform(r.platform);
  if (!platform) return refuse(`"${str(r.platform).slice(0, 30)}" is not a channel. Use one of ${Object.keys(CONTACT_PLATFORMS).join(', ')}.`);
  if (platform === 'email') { const e = normContactEmail(r.id ?? r.handle ?? r.address); return e ? { ok: true, email: e } : refuse(`"${str(r.id ?? r.handle).slice(0, 60)}" is not an email address.`); }
  if (platform === 'sms' || platform === 'whatsapp') {
    const p = normPhone(r.id ?? r.phone ?? r.handle);
    if (!p) return refuse(`"${str(r.id ?? r.phone ?? r.handle).slice(0, 40)}" is not a phone number. Write it with its country code, like +14155550123.`);
    return { ok: true, phone: p, channel: platform === 'whatsapp' ? { platform, id: p } : null };
  }
  if (platform === 'imessage') {
    const v = r.id ?? r.phone ?? r.handle ?? r.address; const p = normPhone(v), e = p ? '' : normContactEmail(v);
    if (!p && !e) return refuse(`"${str(v).slice(0, 60)}" is not an iMessage address: a phone number with its country code, or an Apple Account email.`);
    const account = normId(r.account ?? r.accountId);
    return { ok: true, ...(p ? { phone: p } : { email: e }), channel: { platform, id: p || e, ...(account ? { account } : {}) } };
  }
  const id = normId(r.id ?? r.platformIdentifier);
  const handle = normHandle(r.handle ?? r.username ?? r.displayIdentifier);
  if (!id && !handle) return refuse(`A ${CONTACT_PLATFORMS[platform].label} channel needs the person's id or handle.`);
  const account = normId(r.account ?? r.accountId);
  const last = Number(r.lastInboundAt) || Date.parse(r.lastInboundAt || '') || 0;
  return { ok: true, channel: { platform, ...(id ? { id } : {}), ...(handle ? { handle } : {}), ...(account ? { account } : {}), ...(last > 0 ? { lastInboundAt: last } : {}) } };
}

const fieldKey = (k) => str(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
const KNOWN = new Set(['id', 'name', 'first_name', 'firstname', 'last_name', 'lastname', 'company', 'email', 'emails', 'phone', 'phones', 'mobile', 'phone_number', 'cell', 'whatsapp', 'channels', 'tags', 'tag', 'notes', 'note', 'fields', 'consent', 'subscribed', 'source', 'source_ref', 'sourceref', 'replace_tags', 'replacetags', 'instagram', 'facebook', 'telegram', 'line', 'x', 'twitter', 'tiktok', 'bluesky', 'linkedin', 'youtube', 'threads']);
const asList = (v) => (Array.isArray(v) ? v : (v == null || v === '' ? [] : String(v).split(/[,;]\s*/)));
export function normTags(v) { return [...new Set(asList(v).map((t) => str(t).trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean))].slice(0, CONTACT_LIMITS.tags); }
export function normSource(v) { const s = str(v).trim().toLowerCase().replace(/\s+/g, '_').slice(0, 40); return s || 'manual'; }

/**
 * One row → { ok, row: { name, firstName, lastName, company, emails[], phones[], channels[], tags[], fields{}, notes,
 * consent{}, subscribed? }, warnings[] } or why it is not one. A row needs at least one way to recognise the person.
 * `fieldDefs` (slug → definition) checks every value of a DEFINED field against its type.
 */
export function normContactRow(raw, now = Date.now(), { needIdentity = true, fieldDefs = null } = {}) {
  const r = raw && typeof raw === 'object' ? raw : { email: raw };
  const get = (...ks) => { for (const k of Object.keys(r)) if (ks.includes(fieldKey(k))) return r[k]; return undefined; };
  const emails = [], phones = [], channels = [], bad = [];
  for (const e of [...asList(get('email')), ...asList(get('emails'))]) { const n = normContactEmail(e); if (n) emails.push(n); else if (str(e).trim()) bad.push(`"${str(e).slice(0, 60)}" is not an email address`); }
  for (const p of [...asList(get('phone')), ...asList(get('phones')), ...asList(get('mobile')), ...asList(get('phone_number')), ...asList(get('cell'))]) { const n = normPhone(p); if (n) phones.push(n); else if (str(p).trim()) bad.push(`"${str(p).slice(0, 40)}" is not a phone number (write it with its country code, like +14155550123)`); }
  const wa = get('whatsapp'); if (wa != null && str(wa).trim()) { const n = normPhone(wa); if (n) { phones.push(n); channels.push({ platform: 'whatsapp', id: n }); } else bad.push(`"${str(wa).slice(0, 40)}" is not a WhatsApp number`); }
  for (const p of ['instagram', 'facebook', 'telegram', 'line', 'x', 'twitter', 'tiktok', 'bluesky', 'linkedin', 'youtube', 'threads']) {
    const v = get(p); if (v == null || !str(v).trim()) continue;
    const c = normChannel(typeof v === 'object' ? { platform: p, ...v } : { platform: p, handle: v });
    if (c.ok && c.channel) channels.push(c.channel); else if (!c.ok) bad.push(c.error);
  }
  for (const ch of Array.isArray(r.channels) ? r.channels : []) {
    const c = normChannel(ch);
    if (!c.ok) { bad.push(c.error); continue; }
    if (c.email) emails.push(c.email);
    if (c.phone) phones.push(c.phone);
    if (c.channel) channels.push(c.channel);
  }
  if (bad.length && !emails.length && !phones.length && !channels.length && needIdentity) return refuse(bad[0]);
  if (needIdentity && !emails.length && !phones.length && !channels.length) return refuse('A contact needs at least one of: an email, a phone number, or a channel (an Instagram, Messenger, WhatsApp, Telegram… id or handle).');
  const fields = {};
  const fieldErrs = [];
  const addField = (k, v) => {
    const key = fieldKey(k); if (!key || v == null || typeof v === 'object') return;
    const def = fieldDefs && fieldDefs[key];
    if (def) { const c = coerceFieldValue(def, v); if (!c.ok) { fieldErrs.push(`fields.${key}: ${c.error}`); return; } if (c.value) fields[key] = c.value; return; }
    const s = str(v).trim(); if (s) fields[key] = s.slice(0, CONTACT_LIMITS.textMax);
  };
  for (const [k, v] of Object.entries(r.fields && typeof r.fields === 'object' ? r.fields : {})) addField(k, v);
  for (const [k, v] of Object.entries(r)) { if (KNOWN.has(fieldKey(k))) continue; addField(k, v); }
  if (fieldErrs.length) return refuse(fieldErrs[0]);
  if (Object.keys(fields).length > CONTACT_LIMITS.fields) return refuse(`A contact holds at most ${CONTACT_LIMITS.fields} custom fields.`);
  const consent = {};
  const cin = r.consent && typeof r.consent === 'object' ? r.consent : {};
  for (const [p0, v] of Object.entries(cin)) {
    const p = normPlatform(p0); if (!p) return refuse(`consent names "${str(p0).slice(0, 30)}", which is not a channel.`);
    const state = str(typeof v === 'object' ? v?.state : v).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!CONSENT_STATES.includes(state)) return refuse(`consent.${p} is "opted_in" or "opted_out".`);
    consent[p] = { state, at: now, source: normSource(typeof v === 'object' ? v?.source : '') || 'manual', ...(typeof v === 'object' && v?.note ? { note: str(v.note).slice(0, 200) } : {}) };
  }
  const name = str(get('name')).replace(/\s+/g, ' ').trim().slice(0, 120);
  const firstName = str(get('first_name', 'firstname')).trim().slice(0, 60), lastName = str(get('last_name', 'lastname')).trim().slice(0, 60);
  const notes = str(get('notes', 'note')).trim().slice(0, CONTACT_LIMITS.notesMax);
  const sub = get('subscribed');
  return { ok: true, warnings: bad, row: {
    name: name || [firstName, lastName].filter(Boolean).join(' '), firstName, lastName, company: str(get('company')).trim().slice(0, 120),
    emails: [...new Set(emails)], phones: [...new Set(phones)], channels: dedupeChannels(channels),
    tags: normTags([...asList(get('tags')), ...asList(get('tag'))]), fields, notes, consent,
    ...(sub === true || sub === false ? { subscribed: sub } : {}),
  } };
}
function dedupeChannels(list) {
  const out = [];
  for (const c of list) {
    const same = out.find((x) => x.platform === c.platform && ((c.id && x.id === c.id) || (c.handle && x.handle === c.handle) || (!c.id && !x.id && c.handle === x.handle)));
    if (same) {
      if (c.id && !same.id) same.id = c.id;
      if (c.handle && !same.handle) same.handle = c.handle;
      if (c.account) same.account = c.account;
      if (c.lastInboundAt > (same.lastInboundAt || 0)) same.lastInboundAt = c.lastInboundAt;
    } else out.push({ ...c });
  }
  return out;
}

export const emptyContacts = () => ({ contacts: {}, syncs: {} });
export const contactsShape = (v) => ({ contacts: v?.contacts && typeof v.contacts === 'object' && !Array.isArray(v.contacts) ? v.contacts : {}, syncs: v?.syncs && typeof v.syncs === 'object' ? v.syncs : {} });
export const newContactId = (rand) => `ct_${str(rand) || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8))}`;

/** identity key → contact id, over the whole state. */
export function identityIndex(contacts) {
  const idx = new Map();
  for (const c of Object.values(contacts || {})) for (const k of identityKeys(c)) if (!idx.has(k)) idx.set(k, c.id);
  return idx;
}
const keepSources = (list) => { const seen = new Map(); for (const s of list) seen.set(`${s.kind}|${s.ref || ''}`, s); return [...seen.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, CONTACT_LIMITS.sources); };
const laterConsent = (a, b) => (!a ? b : !b ? a : ((b.at || 0) >= (a.at || 0) ? b : a));
/** Lay `b` over `a` (the same person): lists union, a value only where `b` has one, the newest consent per channel wins. */
export function mergeInto(a, b, now = Date.now()) {
  const consent = { ...(a.consent || {}) };
  for (const [p, v] of Object.entries(b.consent || {})) consent[p] = laterConsent(consent[p], v);
  const unsubAt = Math.max(a.subscribed === false ? (a.unsubscribedAt || 1) : 0, b.subscribed === false ? (b.unsubscribedAt || 1) : 0);
  const subAt = Math.max(a.subscribedAt || 0, b.subscribedAt || 0);
  const subscribed = !(unsubAt && unsubAt >= subAt);
  return {
    ...a,
    name: b.name || a.name || '', firstName: b.firstName || a.firstName || '', lastName: b.lastName || a.lastName || '', company: b.company || a.company || '',
    emails: [...new Set([...(a.emails || []), ...(b.emails || [])])], phones: [...new Set([...(a.phones || []), ...(b.phones || [])])],
    channels: dedupeChannels([...(a.channels || []), ...(b.channels || [])]),
    tags: [...new Set([...(a.tags || []), ...(b.tags || [])])].slice(0, CONTACT_LIMITS.tags),
    fields: { ...(a.fields || {}), ...(b.fields || {}) }, notes: b.notes || a.notes || '',
    consent, subscribed, ...(subscribed ? {} : { unsubscribedAt: unsubAt }), ...(subAt ? { subscribedAt: subAt } : {}),
    sources: keepSources([...(a.sources || []), ...(b.sources || [])]),
    ...(Math.max(a.lastInboundAt || 0, b.lastInboundAt || 0) ? { lastInboundAt: Math.max(a.lastInboundAt || 0, b.lastInboundAt || 0) } : {}),
    createdAt: Math.min(a.createdAt || now, b.createdAt || now), updatedAt: now,
  };
}

/**
 * Add or update rows. Each row is matched to every existing contact it shares an identity with; when it matches several,
 * they are the same person and are MERGED into the oldest (the others' ids are reported in `merged`).
 * opts: { source, ref?, now, rand?(i), limit, fieldDefs }. A row may carry `id` (update that contact), `replaceTags`,
 * `source` and `sourceRef`.
 * → { state, created[], updated[], merged[{ into, from[] }], skipped[{ row, why }], ids[] (per input row, '' when skipped) }
 */
export function upsertContacts(state0, rows, { source = 'manual', ref = '', now = Date.now(), rand = null, limit = CONTACT_LIMITS.perWorkspace, fieldDefs = null } = {}) {
  const state = contactsShape(state0);
  const contacts = { ...state.contacts };
  const idx = identityIndex(contacts);
  const created = [], updated = [], merged = [], skipped = [], ids = [];
  const src = normSource(source);
  (Array.isArray(rows) ? rows : []).forEach((raw, i) => {
    const n = normContactRow(raw, now, { needIdentity: !(raw?.id && contacts[str(raw.id)]), fieldDefs });
    if (!n.ok) { skipped.push({ row: str(raw?.email || raw?.name || raw?.phone || i).slice(0, 80), why: n.error }); ids.push(''); return; }
    const row = n.row;
    const rowSource = { kind: normSource(raw?.source || src), ...(raw?.sourceRef || ref ? { ref: str(raw?.sourceRef || ref).slice(0, 120) } : {}), at: now };
    const fresh = { ...row, subscribed: row.subscribed !== false, ...(row.subscribed === false ? { unsubscribedAt: now } : row.subscribed === true ? { subscribedAt: now } : {}), sources: [rowSource], createdAt: now, updatedAt: now };
    const explicit = raw?.id && contacts[str(raw.id)] ? str(raw.id) : '';
    const hits = [...new Set([explicit, ...identityKeys(fresh).map((k) => idx.get(k))].filter((x) => x && contacts[x]))];
    if (!hits.length) {
      if (Object.keys(contacts).length >= limit) { skipped.push({ row: row.emails[0] || row.phones[0] || row.name || String(i), why: `a workspace holds at most ${limit} contacts` }); ids.push(''); return; }
      const id = newContactId(typeof rand === 'function' ? rand(i) : null);
      contacts[id] = { id, ...fresh };
      for (const k of identityKeys(contacts[id])) if (!idx.has(k)) idx.set(k, id);
      created.push(id); ids.push(id); return;
    }
    hits.sort((a, b) => (contacts[a].createdAt || 0) - (contacts[b].createdAt || 0) || (a < b ? -1 : 1));
    const into = hits[0];
    let c = contacts[into];
    for (const other of hits.slice(1)) { c = mergeInto(c, contacts[other], now); delete contacts[other]; }
    c = mergeInto(c, raw?.replaceTags === true ? { ...fresh, tags: [] } : fresh, now);
    if (raw?.replaceTags === true) c.tags = row.tags;
    c.id = into;
    contacts[into] = c;
    for (const k of identityKeys(c)) idx.set(k, into);
    if (hits.length > 1) merged.push({ into, from: hits.slice(1) });
    if (!created.includes(into) && !updated.includes(into)) updated.push(into);
    ids.push(into);
  });
  return { state: { ...state, contacts }, created, updated, merged, skipped, ids };
}

/** A contact by id, email, phone, or "platform:id" / "platform@handle" / "@handle". */
export function findContact(state, ref) {
  const contacts = contactsShape(state).contacts, r = str(ref).trim();
  if (!r) return null;
  if (contacts[r]) return contacts[r];
  const e = normContactEmail(r), p = /^\+?[\d\s().-]{8,}$/.test(r) ? normPhone(r) : '';
  const keys = e ? [`email:${e}`] : p ? [`phone:${p}`] : [];
  const m = /^([a-z]+)[:@](.+)$/i.exec(r);
  if (m && normPlatform(m[1])) { const pl = normPlatform(m[1]); keys.push(`${pl}:${m[2].trim()}`, `${pl}@${normHandle(m[2])}`); }
  if (/^@/.test(r)) for (const pl of Object.keys(CONTACT_PLATFORMS)) keys.push(`${pl}@${normHandle(r)}`);
  if (!keys.length) return null;
  const idx = identityIndex(contacts);
  for (const k of keys) { const id = idx.get(k); if (id) return contacts[id]; }
  return null;
}

/**
 * Merge contacts the caller says are the same person (by any ref) into the OLDEST of them, whatever their identities
 * say. → { ok, state, into, from[] } or { ok:false, error }.
 */
export function mergeContacts(state0, refs, now = Date.now()) {
  const state = contactsShape(state0); const contacts = { ...state.contacts };
  const found = [], missing = [];
  for (const r of Array.isArray(refs) ? refs : []) { const c = findContact({ contacts }, r); if (c) { if (!found.includes(c.id)) found.push(c.id); } else missing.push(str(r).slice(0, 80)); }
  if (missing.length) return refuse(`No contact matches ${missing.map((m) => `"${m}"`).join(', ')}.`, { status: 404 });
  if (found.length < 2) return refuse('Name at least two different contacts to merge.');
  found.sort((a, b) => (contacts[a].createdAt || 0) - (contacts[b].createdAt || 0) || (a < b ? -1 : 1));
  const [into, ...from] = found;
  let c = contacts[into];
  for (const id of from) { c = mergeInto(c, contacts[id], now); delete contacts[id]; }
  contacts[into] = { ...c, id: into };
  return { ok: true, state: { ...state, contacts }, into, from };
}

/**
 * Groups of contacts that share an identity key (an import from elsewhere can leave them), plus POSSIBLE duplicates:
 * the same normalized name at the same company with no shared identity (never merged automatically).
 * → { exact: [{ key, ids[] }], possible: [{ name, company, ids[] }] }
 */
export function findDuplicates(state) {
  const contacts = Object.values(contactsShape(state).contacts);
  const byKey = new Map();
  for (const c of contacts) for (const k of identityKeys(c)) { if (!byKey.has(k)) byKey.set(k, new Set()); byKey.get(k).add(c.id); }
  const exact = [...byKey.entries()].filter(([, s]) => s.size > 1).map(([key, s]) => ({ key, ids: [...s].sort() }));
  const inExact = new Set(exact.flatMap((g) => g.ids));
  const norm = (s) => str(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const byName = new Map();
  for (const c of contacts) {
    const n = norm(c.name || [c.firstName, c.lastName].filter(Boolean).join(' '));
    if (!n || n.split(' ').length < 2) continue;
    const k = `${n}|${norm(c.company)}`;
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(c);
  }
  const possible = [...byName.values()].filter((g) => g.length > 1 && !g.every((c) => inExact.has(c.id))).map((g) => ({ name: g[0].name, company: g[0].company || '', ids: g.map((c) => c.id).sort() }));
  return { exact, possible };
}

/** Record an opt-in or opt-out on one channel (or on every channel: platform 'all'). The user's record; nothing is sent. */
export function setConsent(c, platform, state, { now = Date.now(), source = 'manual', word = '', note = '' } = {}) {
  const st = str(state).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!CONSENT_STATES.includes(st)) return refuse('state is "opted_in" or "opted_out".');
  if (str(platform) === 'all') {
    return { ok: true, contact: { ...c, subscribed: st === 'opted_in', ...(st === 'opted_out' ? { unsubscribedAt: now } : { subscribedAt: now }), consent: { ...(c.consent || {}) }, updatedAt: now } };
  }
  const p = normPlatform(platform); if (!p) return refuse(`"${str(platform).slice(0, 30)}" is not a channel.`);
  const rec = { state: st, at: now, source: normSource(source), ...(word ? { word: str(word).slice(0, 30) } : {}), ...(note ? { note: str(note).slice(0, 200) } : {}) };
  return { ok: true, contact: { ...c, consent: { ...(c.consent || {}), [p]: rec }, updatedAt: now } };
}

/** May a message on this platform go to this person? Only their own recorded "no" says it may not. */
export function reachable(c, platform) {
  if (!c) return { ok: true };
  if (c.subscribed === false) return { ok: false, all: true, why: 'they opted out of every channel' };
  const k = c.consent?.[platform];
  if (k?.state === 'opted_out') return { ok: false, why: `they opted out of ${CONTACT_PLATFORMS[platform]?.label || platform}${k.word ? ` (they wrote "${k.word}")` : ''}` };
  return { ok: true };
}

/** The opt word in a message, judged the carrier way (an exact STOP / START keyword), for any messaging channel. */
export function optWord(text) {
  const k = classifyKeyword(text);
  return k === 'stop' ? 'stop' : k === 'start' ? 'start' : null;
}
/**
 * A person wrote to the workspace on `platform`. Their contact is found or made (source "inbox"), the channel's last
 * inbound time is stamped (it opens a 24-hour customer-service window on platforms that have one), and a STOP / START
 * is recorded. input: { platform, id?, handle?, phone?, email?, name?, account?, text?, at? }
 * → { state, contactId, created, opt: 'stop'|'start'|null }
 */
export function recordInbound(state0, input = {}, now = Date.now(), rand = null) {
  const platform = normPlatform(input.platform);
  const none = () => ({ state: contactsShape(state0), contactId: '', created: false, opt: null });
  if (!platform) return none();
  const at = Number(input.at) || now;
  const row = { name: input.name || '', source: 'inbox', sourceRef: platform };
  if (platform === 'sms' || platform === 'whatsapp') { const p = normPhone(input.phone || input.id); if (!p) return none(); row.phone = p; row.channels = [{ platform, id: p }]; }
  else if (platform === 'imessage') { const p = normPhone(input.phone || input.id), e = p ? '' : normContactEmail(input.email || input.id); if (!p && !e) return none(); if (p) row.phone = p; else row.email = e; row.channels = [{ platform, id: p || e, ...(input.account ? { account: input.account } : {}) }]; }
  else if (platform === 'email') row.email = input.email || input.id;
  else row.channels = [{ platform, ...(input.id ? { id: input.id } : {}), ...(input.handle ? { handle: input.handle } : {}), ...(input.account ? { account: input.account } : {}) }];
  const r = upsertContacts(state0, [row], { source: 'inbox', ref: platform, now, rand: rand ? () => rand : null });
  const id = r.ids[0];
  if (!id) return { state: r.state, contactId: '', created: false, opt: null };
  let c = r.state.contacts[id];
  const pid = platform === 'sms' || platform === 'whatsapp' ? normPhone(input.phone || input.id) : platform === 'imessage' ? (normPhone(input.phone || input.id) || normContactEmail(input.email || input.id)) : str(input.id);
  c = { ...c, lastInboundAt: Math.max(c.lastInboundAt || 0, at), channels: (c.channels || []).map((ch) => (ch.platform === platform && ((pid && ch.id === pid) || (!pid && input.handle && ch.handle === normHandle(input.handle))) ? { ...ch, lastInboundAt: Math.max(ch.lastInboundAt || 0, at), ...(input.account && !ch.account ? { account: str(input.account) } : {}) } : ch)) };
  const opt = platform === 'email' ? null : optWord(input.text);
  if (opt) c = setConsent(c, platform, opt === 'stop' ? 'opted_out' : 'opted_in', { now: at, source: 'keyword', word: str(input.text).trim().slice(0, 20) }).contact;
  return { state: { ...r.state, contacts: { ...r.state.contacts, [id]: c } }, contactId: id, created: r.created.includes(id), opt };
}

export function contactView(c) {
  if (!c) return null;
  const consent = Object.fromEntries(Object.entries(c.consent || {}).map(([p, v]) => [p, { state: v.state, at: new Date(v.at || 0).toISOString(), source: v.source, ...(v.word ? { word: v.word } : {}), ...(v.note ? { note: v.note } : {}) }]));
  return {
    id: c.id, name: c.name || '', ...(c.firstName ? { firstName: c.firstName } : {}), ...(c.lastName ? { lastName: c.lastName } : {}), company: c.company || '',
    emails: c.emails || [], phones: c.phones || [],
    channels: (c.channels || []).map((ch) => ({ platform: ch.platform, ...(ch.id ? { id: ch.id } : {}), ...(ch.handle ? { handle: ch.handle } : {}), ...(ch.account ? { account: ch.account } : {}), ...(ch.lastInboundAt ? { lastInboundAt: new Date(ch.lastInboundAt).toISOString() } : {}) })),
    reachableOn: sendablePlatforms(c),
    subscribed: c.subscribed !== false, consent, tags: c.tags || [], fields: c.fields || {}, notes: c.notes || '',
    sources: (c.sources || []).map((s) => ({ kind: s.kind, ...(s.ref ? { ref: s.ref } : {}), at: new Date(s.at || 0).toISOString() })),
    ...(c.lastInboundAt ? { lastInboundAt: new Date(c.lastInboundAt).toISOString() } : {}),
    createdAt: new Date(c.createdAt || 0).toISOString(), updatedAt: new Date(c.updatedAt || 0).toISOString(),
  };
}
/** The channels an outbound message could reach this person on, from what is recorded (opt-outs excluded). */
export function sendablePlatforms(c) {
  const out = [];
  if ((c.emails || []).length) out.push('email');
  if ((c.phones || []).length) out.push('sms');
  if ((c.phones || []).length || (c.channels || []).some((x) => x.platform === 'whatsapp')) out.push('whatsapp');
  if ((c.channels || []).some((x) => x.platform === 'instagram' && x.id)) out.push('instagram');
  if ((c.channels || []).some((x) => x.platform === 'facebook' && x.id)) out.push('facebook');
  if ((c.channels || []).some((x) => x.platform === 'imessage' && x.id)) out.push('imessage');
  for (const p of ['telegram', 'line', 'x', 'slack']) if ((c.channels || []).some((x) => x.platform === p && x.id)) out.push(p);
  if ((c.channels || []).some((x) => x.platform === 'bluesky' && (x.id || x.handle))) out.push('bluesky');
  return out.filter((p) => reachable(c, p).ok);
}
/** Filter and page the list. `customFields` ({ slug: value }) is matched by type when `fieldDefs` is given. */
export function listContacts(state, { search = '', tag = '', platform = '', subscribed = null, source = '', optedOut = '', customFields = null, fieldDefs = {}, limit = 50, offset = 0 } = {}) {
  const all = Object.values(contactsShape(state).contacts).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const q = str(search).trim().toLowerCase(), t = str(tag).trim().toLowerCase(), pl = normPlatform(platform), src = str(source).trim().toLowerCase(), oo = normPlatform(optedOut);
  const hit = all.filter((c) => {
    if (q && ![c.name, c.company, ...(c.emails || []), ...(c.phones || []), ...(c.channels || []).flatMap((x) => [x.id, x.handle]), ...(c.tags || [])].some((v) => str(v).toLowerCase().includes(q))) return false;
    if (t && !(c.tags || []).some((x) => x.toLowerCase() === t)) return false;
    if (pl && !(CONTACT_PLATFORMS[pl].sends ? sendablePlatforms(c).includes(pl) : (c.channels || []).some((x) => x.platform === pl))) return false;
    if (subscribed === true && c.subscribed === false) return false;
    if (subscribed === false && c.subscribed !== false) return false;
    if (src && !(c.sources || []).some((s) => s.kind === src)) return false;
    if (oo && c.consent?.[oo]?.state !== 'opted_out') return false;
    if (customFields && !fieldsMatch(c.fields, customFields, fieldDefs)) return false;
    return true;
  });
  const lim = Math.max(1, Math.min(200, Number(limit) || 50)), off = Math.max(0, Number(offset) || 0);
  const counts = { total: all.length, unsubscribed: all.filter((c) => c.subscribed === false).length, byPlatform: {}, bySource: {} };
  for (const c of all) { for (const p of sendablePlatforms(c)) counts.byPlatform[p] = (counts.byPlatform[p] || 0) + 1; for (const s of new Set((c.sources || []).map((x) => x.kind))) counts.bySource[s] = (counts.bySource[s] || 0) + 1; }
  const tags = {}; for (const c of all) for (const x of c.tags || []) tags[x] = (tags[x] || 0) + 1;
  return { contacts: hit.slice(off, off + lim), matched: hit.length, total: all.length, counts, tags, ...(off + lim < hit.length ? { nextOffset: off + lim } : {}) };
}

/** A contact as an outreach lead row. `leadIdFor(email)` comes from the caller's sequence engine, so ids never disagree. */
export const contactLeadId = (contactId) => `ld_c_${str(contactId).replace(/^ct_/, '')}`;
export function leadFromContact(c, leadIdFor, prev = null, now = Date.now()) {
  const email = (c.emails || [])[0] || '';
  const id = email && typeof leadIdFor === 'function' ? leadIdFor(email) : contactLeadId(c.id);
  const fields = { ...(prev?.fields || {}), ...(c.fields || {}) };
  if ((c.phones || [])[0] && !fields.phone) fields.phone = c.phones[0];
  const firstName = c.firstName || (c.name ? c.name.split(' ')[0] : '') || prev?.firstName || '';
  const status = prev?.status || (c.subscribed === false ? 'unsubscribed' : 'active');
  return { ...(prev || {}), id, email, name: c.name || prev?.name || '', firstName, lastName: c.lastName || prev?.lastName || '', company: c.company || prev?.company || '', fields, status, contactId: c.id, createdAt: prev?.createdAt || now, updatedAt: now };
}
/**
 * Where a message on `platform` goes for this contact: { ok, to, account?, lastInboundAt? } or { ok:false, why }.
 * Instagram and Messenger reach only a person who has written to the account there (their scoped id is how the platform
 * names them), so a contact known only by handle is held with that reason.
 */
export function messageTarget(c, platform, lead = null) {
  const R = reachable(c, platform); if (!R.ok) return { ok: false, optedOut: true, all: !!R.all, why: `not sent: ${R.why}` };
  const f = lead?.fields || {};
  const anyPhone = () => (c?.phones || [])[0] || normPhone(f.phone || f.mobile || f.phone_number || f.cell);
  if (platform === 'sms') { const to = anyPhone(); return to ? { ok: true, to } : { ok: false, why: 'this person has no phone number on their contact' }; }
  if (platform === 'whatsapp') { const ch = (c?.channels || []).find((x) => x.platform === 'whatsapp' && x.id); const to = ch?.id || (c?.phones || [])[0] || normPhone(f.whatsapp || f.phone || f.mobile); return to ? { ok: true, to, lastInboundAt: ch?.lastInboundAt || 0 } : { ok: false, why: 'this person has no WhatsApp number on their contact' }; }
  if (platform === 'instagram' || platform === 'facebook') {
    const ch = (c?.channels || []).filter((x) => x.platform === platform && x.id).sort((a, b) => (b.lastInboundAt || 0) - (a.lastInboundAt || 0))[0];
    const label = platform === 'instagram' ? 'Instagram' : 'Messenger';
    if (!ch) return { ok: false, why: `${label} lets a business message only people who have written to it there, and this person has not (no ${label} conversation is recorded on their contact)` };
    return { ok: true, to: ch.id, account: ch.account || '', lastInboundAt: ch.lastInboundAt || 0 };
  }
  if (platform === 'imessage') { const ch = (c?.channels || []).filter((x) => x.platform === 'imessage' && x.id).sort((a, b) => (b.lastInboundAt || 0) - (a.lastInboundAt || 0))[0]; const to = ch?.id || anyPhone(); return to ? { ok: true, to, account: ch?.account || '', lastInboundAt: ch?.lastInboundAt || 0 } : { ok: false, why: 'this person has no phone number or iMessage address on their contact' }; }
  if (platform === 'email') { const to = (c?.emails || [])[0] || lead?.email || ''; return to ? { ok: true, to } : { ok: false, why: 'this person has no email address on their contact' }; }
  if (platform === 'rcs') { const R2 = reachable(c, 'sms'); if (!R2.ok) return { ok: false, optedOut: true, all: !!R2.all, why: `not sent: ${R2.why}` }; const to = anyPhone(); return to ? { ok: true, to } : { ok: false, why: 'this person has no phone number on their contact' }; }
  if (['telegram', 'line', 'x', 'slack', 'bluesky'].includes(platform)) {
    const ch = (c?.channels || []).filter((x) => x.platform === platform && (x.id || (platform === 'bluesky' && x.handle))).sort((a, b) => (b.lastInboundAt || 0) - (a.lastInboundAt || 0))[0];
    const why = {
      telegram: 'a Telegram bot can message only people who have started a chat with it, and no Telegram chat is recorded on their contact',
      line: 'a LINE Official Account can message only its friends, and no LINE user id is recorded on their contact',
      x: 'an X direct message needs the person\'s X user id, and only a handle (or nothing) is recorded on their contact',
      slack: 'a Slack direct message needs the person\'s Slack member id, and none is recorded on their contact',
      bluesky: 'no Bluesky account is recorded on their contact',
    }[platform];
    if (!ch) return { ok: false, why };
    return { ok: true, to: ch.id || ch.handle, account: ch.account || '', lastInboundAt: ch.lastInboundAt || 0 };
  }
  return { ok: false, why: `${platform} is not a channel a message step sends on` };
}
/** The customer-service window Meta and WhatsApp enforce: 24 hours from the person's last message. */
export const MESSAGING_WINDOW_MS = 24 * 3600_000;
export const windowOpen = (lastInboundAt, now = Date.now()) => Number(lastInboundAt) > 0 && now - Number(lastInboundAt) < MESSAGING_WINDOW_MS;

/** Delete contacts by ref. → { state, removed[], notFound[] } */
export function removeContacts(state0, refs) {
  const state = contactsShape(state0); const contacts = { ...state.contacts }; const removed = [], notFound = [];
  for (const r of Array.isArray(refs) ? refs : []) { const c = findContact({ contacts }, r); if (c) { delete contacts[c.id]; removed.push(c.id); } else notFound.push(str(r).slice(0, 80)); }
  return { state: { ...state, contacts }, removed, notFound };
}

/**
 * createContactBook({ store?, workspace?, now?, rand?, limit? }) — one workspace's contacts and custom field definitions.
 * Every write records an audit event (`crm.contacts.*`); nothing here sends anything.
 */
export function createContactBook({ store = memoryStore(), workspace = 'default', now = () => Date.now(), rand = null, limit = CONTACT_LIMITS.perWorkspace } = {}) {
  assertStore(store);
  const update = keyedUpdater(store);
  const cKey = `${CONTACTS_KEY}:${workspace}`, fKey = `${CONTACT_FIELDS_KEY}:${workspace}`;
  const readContacts = async () => contactsShape(await store.get(cKey));
  const readFields = async () => fieldsShape(await store.get(fKey));
  const need = (r) => { if (!r.ok) throw Object.assign(new Error(r.error), { status: r.status || 400, userInput: true }); return r; };

  return {
    workspace,
    async upsert(rows, opts = {}) {
      const list = Array.isArray(rows) ? rows : [rows];
      if (list.length > CONTACT_LIMITS.perCall) throw Object.assign(new Error(`One call takes at most ${CONTACT_LIMITS.perCall} rows; this one has ${list.length}. Split it.`), { status: 400, userInput: true });
      const defs = fieldDefMap(await readFields());
      const res = await update(cKey, (cur) => {
        const r = upsertContacts(cur, list, { ...opts, now: opts.now ?? now(), rand: opts.rand ?? rand, limit, fieldDefs: defs });
        return { value: r.state, result: r };
      });
      await audit({ type: 'crm.contacts.upsert', workspace, created: res.created.length, updated: res.updated.length, merged: res.merged.length, skipped: res.skipped.length });
      const { state, ...rest } = res;
      return rest;
    },
    async get(ref) { return contactView(findContact(await readContacts(), ref)); },
    async raw(ref) { return findContact(await readContacts(), ref); },
    async list(opts = {}) {
      const defs = fieldDefMap(await readFields());
      if (opts.customFields) { const err = filterError(opts.customFields, defs); if (err) throw Object.assign(new Error(err), { status: 400, userInput: true }); }
      const r = listContacts(await readContacts(), { ...opts, fieldDefs: defs });
      return { ...r, contacts: r.contacts.map(contactView) };
    },
    async remove(refs) {
      const r = await update(cKey, (cur) => { const x = removeContacts(cur, Array.isArray(refs) ? refs : [refs]); return { value: x.removed.length ? x.state : undefined, result: x }; });
      if (r.removed.length) await audit({ type: 'crm.contacts.remove', workspace, removed: r.removed.length });
      return { removed: r.removed, notFound: r.notFound };
    },
    async merge(refs) {
      const r = await update(cKey, (cur) => { const x = mergeContacts(cur, refs, now()); return { value: x.ok ? x.state : undefined, result: x }; });
      need(r);
      await audit({ type: 'crm.contacts.merge', workspace, into: r.into, from: r.from.length });
      return { into: r.into, from: r.from, contact: contactView(findContact(await readContacts(), r.into)) };
    },
    async duplicates() { return findDuplicates(await readContacts()); },
    async setConsent(ref, platform, state, opts = {}) {
      const r = await update(cKey, (cur) => {
        const s = contactsShape(cur); const c = findContact(s, ref);
        if (!c) return { result: refuse(`No contact matches "${str(ref).slice(0, 80)}".`, { status: 404 }) };
        const x = setConsent(c, platform, state, { ...opts, now: opts.now ?? now() });
        return x.ok ? { value: { ...s, contacts: { ...s.contacts, [c.id]: x.contact } }, result: x } : { result: x };
      });
      need(r);
      await audit({ type: 'crm.contacts.consent', workspace, contactId: r.contact.id, platform: str(platform), state: str(state) });
      return contactView(r.contact);
    },
    async recordInbound(input) {
      const r = await update(cKey, (cur) => { const x = recordInbound(cur, input, now(), typeof rand === 'function' ? rand() : rand); return { value: x.contactId ? x.state : undefined, result: x }; });
      if (r.contactId) await audit({ type: 'crm.contacts.inbound', workspace, contactId: r.contactId, created: r.created, opt: r.opt });
      return { contactId: r.contactId, created: r.created, opt: r.opt };
    },
    async defineField(input) {
      const r = need(await update(fKey, (cur) => { const x = createField(cur, input, { now: now(), rand }); return { value: x.ok ? x.state : undefined, result: x }; }));
      await audit({ type: 'crm.fields.create', workspace, slug: r.field.slug });
      return fieldView(r.field);
    },
    async updateField(ref, input) {
      const r = need(await update(fKey, (cur) => { const x = updateField(cur, ref, input, { now: now() }); return { value: x.ok ? x.state : undefined, result: x }; }));
      const holding = r.removedOptions.length ? Object.values((await readContacts()).contacts).filter((c) => r.removedOptions.some((o) => str(c.fields?.[r.field.slug]).toLowerCase() === o.toLowerCase())).length : 0;
      await audit({ type: 'crm.fields.update', workspace, slug: r.field.slug });
      return { field: fieldView(r.field), removedOptions: r.removedOptions, contactsHoldingRemovedOption: holding };
    },
    async deleteField(ref) {
      const r = need(await update(fKey, (cur) => { const x = deleteField(cur, ref); return { value: x.ok ? x.state : undefined, result: x }; }));
      await audit({ type: 'crm.fields.delete', workspace, slug: r.field.slug });
      return fieldView(r.field);
    },
    async fields() {
      const defs = (await readFields()).fields, cs = Object.values((await readContacts()).contacts);
      return defs.map((f) => fieldView(f, cs.filter((c) => c.fields?.[f.slug] != null && c.fields[f.slug] !== '').length));
    },
  };
}
