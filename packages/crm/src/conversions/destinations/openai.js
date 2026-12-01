import { createHash } from 'node:crypto';
import { requestJson } from '../http.js';

/** Throw a refusal tagged for this destination. */
export const capiFail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status, platform: 'openai_ads', kind: 'permanent' }); };

export const OAI_CAPI_BASE_DEFAULT = 'https://bzr.openai.com/v1';
export const OAI_CAPI_MAX_EVENTS = 1000;

export const OAI_CAPI_EVENT_DATA_TYPE = {
  app_installed: 'customer_action', app_opened: 'customer_action', appointment_scheduled: 'customer_action',
  checkout_started: 'contents', contents_viewed: 'contents', custom: 'custom', items_added: 'contents',
  lead_created: 'customer_action', order_created: 'contents', page_viewed: 'contents',
  registration_completed: 'customer_action', subscription_created: 'plan_enrollment', trial_started: 'plan_enrollment',
};
export const OAI_CAPI_EVENT_TYPES = Object.keys(OAI_CAPI_EVENT_DATA_TYPE);
export const OAI_CAPI_DATA_TYPES = ['contents', 'customer_action', 'plan_enrollment', 'custom'];
export const OAI_CAPI_ACTION_SOURCES = ['web', 'mobile_app', 'offline', 'physical_store', 'phone_call', 'email', 'other'];
export const OAI_CAPI_APP_EVENTS = ['app_installed', 'app_opened'];
export const OAI_CAPI_OPPCREF_EVENTS = ['checkout_started', 'items_added', 'order_created', 'page_viewed'];
export const OAI_CAPI_PAST_MS = 7 * 24 * 60 * 60 * 1000;
export const OAI_CAPI_FUTURE_MS = 10 * 60 * 1000;
export const OAI_CAPI_USER_FIELDS = ['obref', 'emails_sha256', 'phone_numbers_sha256', 'external_ids_sha256', 'first_names_sha256', 'last_names_sha256', 'countries', 'cities', 'regions', 'postal_codes', 'android_advertising_id', 'ip_address', 'user_agent'];
export const OAI_CAPI_LIST_MAX = 3;
export const OAI_CAPI_USER_ALIASES = {
  email: 'emails_sha256', emails: 'emails_sha256', email_sha256: 'emails_sha256',
  phone: 'phone_numbers_sha256', phones: 'phone_numbers_sha256', phone_number: 'phone_numbers_sha256', phone_numbers: 'phone_numbers_sha256', phoneNumber: 'phone_numbers_sha256', phone_sha256: 'phone_numbers_sha256', phone_number_sha256: 'phone_numbers_sha256',
  externalId: 'external_ids_sha256', external_id: 'external_ids_sha256', externalIds: 'external_ids_sha256', external_ids: 'external_ids_sha256', external_id_sha256: 'external_ids_sha256',
  firstName: 'first_names_sha256', first_name: 'first_names_sha256', first_names: 'first_names_sha256', first_name_sha256: 'first_names_sha256',
  lastName: 'last_names_sha256', last_name: 'last_names_sha256', last_names: 'last_names_sha256', last_name_sha256: 'last_names_sha256',
  country: 'countries', city: 'cities', region: 'regions', state: 'regions', zip: 'postal_codes', zip_code: 'postal_codes', zipCode: 'postal_codes', postal_code: 'postal_codes', postalCode: 'postal_codes',
  gaid: 'android_advertising_id', androidAdvertisingId: 'android_advertising_id',
};
export const OAI_CAPI_CONTENT_FIELDS = ['id', 'group_id', 'name', 'content_type', 'quantity', 'amount', 'currency', 'variant_dict'];
export const OAI_CAPI_CONTENTS_DATA_TYPES = ['contents', 'plan_enrollment', 'custom'];
export const OAI_CAPI_PLAN_ID_DATA_TYPES = ['plan_enrollment', 'custom'];

export const OAI_CAPI_NOT_PIXEL_PREFIXES = ['clidsrc_', 'ces_', 'adacct_', 'camp_', 'adgrp_', 'ad_', 'aud_', 'file_'];

export const capiEventsUrl = (base, pid) => `${String(base || OAI_CAPI_BASE_DEFAULT).replace(/\/+$/, '')}/events?pid=${encodeURIComponent(pid)}`;

export function assertConversionsPid(raw) {
  const pid = String(raw ?? '').trim();
  if (!pid) {
    capiFail('Pass pixelSnippetId — the Conversions API addresses a pixel by its SNIPPET id (OpenAI\'s `pixel_id`), shown in ChatGPT Ads Manager ▸ Tools ▸ Conversions. It is NOT the pixel\'s `id` (the clidsrc_… value) that an event setting takes as source_ids.');
  }
  const bad = OAI_CAPI_NOT_PIXEL_PREFIXES.find((p) => pid.toLowerCase().startsWith(p));
  if (bad) {
    capiFail(`"${pid}" is a ${bad === 'clidsrc_' ? 'conversion SOURCE id' : `\`${bad}\` object id`}, not a Pixel ID, so ChatGPT Ads would not measure this batch against your pixel. OpenAI: "Use \`id\` as a \`source_ids\` value when you create an event setting. Use \`pixel_id\` … when you send Conversions API events." Pass the pixel's \`pixel_id\` (its snippet id), from ChatGPT Ads Manager ▸ Tools ▸ Conversions.`);
  }
  return pid;
}

export function normalizeIntegrationSource(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return '';
  if (v.length > 64 || !/^[a-z0-9][a-z0-9._-]*$/.test(v)) {
    capiFail(`integrationSource must be 1–64 ASCII characters, start with a letter or digit and contain only letters, digits, periods, underscores or hyphens — got "${raw}".`);
  }
  return v;
}

export function normalizeCustomEventName(raw, where) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) capiFail(`${where}: custom_event_name is required when type is "custom".`);
  if (v.length > 64 || !/^[a-z0-9][a-z0-9_-]*[a-z0-9]$|^[a-z0-9]$/.test(v)) {
    capiFail(`${where}: customEventName must be 1–64 letters, digits, underscores or hyphens and must start and end with a letter or digit — got "${raw}".`);
  }
  if (OAI_CAPI_EVENT_TYPES.includes(v)) capiFail(`${where}: customEventName cannot reuse the standard event name "${v}". Send type:"${v}" instead of a custom event.`);
  return v;
}

export function normalizeTimestampMs(raw, where, now = Date.now()) {
  let ms;
  if (raw == null || raw === '') ms = now;
  else if (raw instanceof Date) ms = raw.getTime();
  else if (typeof raw === 'number' || /^\d+$/.test(String(raw).trim())) {
    const n = Number(raw);
    ms = n < 1e11 ? n * 1000 : n;
  } else ms = Date.parse(String(raw));
  if (!Number.isFinite(ms)) capiFail(`${where}: timestamp is not a time this library can read — pass Unix milliseconds, Unix seconds, or an ISO 8601 string.`);
  ms = Math.round(ms);
  if (ms > now + OAI_CAPI_FUTURE_MS) capiFail(`${where}: timestamp is more than 10 minutes in the future, which ChatGPT Ads rejects — and it would fail the WHOLE batch, not just this event.`);
  if (ms < now - OAI_CAPI_PAST_MS) capiFail(`${where}: timestamp is older than 7 days, which ChatGPT Ads rejects — and it would fail the WHOLE batch, not just this event. Conversions cannot be backfilled beyond that window.`);
  return ms;
}

export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const hashEmail = (email) => sha256Hex(String(email).trim().toLowerCase());

const isHex64 = (v) => /^[a-f0-9]{64}$/.test(String(v));
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;

export function normalizeUser(raw, where) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) capiFail(`${where}: user must be an object.`);
  const buckets = {};
  const push = (k, v) => { if (v == null) return; const arr = Array.isArray(v) ? v : [v]; (buckets[k] ||= []).push(...arr.filter((x) => x != null && String(x).trim() !== '')); };
  for (const [k, v] of Object.entries(raw)) {
    if (v == null || v === '') continue;
    const key = OAI_CAPI_USER_ALIASES[k] || k;
    if (!OAI_CAPI_USER_FIELDS.includes(key)) capiFail(`${where}: user.${k} is not a ChatGPT Ads user field. Valid: ${OAI_CAPI_USER_FIELDS.join(', ')} (plus the plaintext conveniences email / phone / externalId / firstName / lastName / country / city / region / zip_code / gaid, which are hashed or normalised locally).`);
    push(key, v);
  }
  const digest = (k, v, what, rawTest, hashFn) => {
    const s = String(v).trim();
    if (isHex64(s.toLowerCase())) return s.toLowerCase();
    if (rawTest && !rawTest(s)) capiFail(`${where}: user.${k} entry "${s.slice(0, 24)}" is neither a ${what} nor a 64-character SHA-256 digest.`);
    return hashFn(s);
  };
  const out = {};
  const listOut = (k, vals) => { const u = [...new Set(vals)].slice(0, OAI_CAPI_LIST_MAX); if (u.length) out[k] = u; };
  for (const [k, vals] of Object.entries(buckets)) {
    if (k === 'emails_sha256') listOut(k, vals.map((v) => digest(k, v, 'email address', (x) => x.includes('@'), hashEmail)));
    else if (k === 'phone_numbers_sha256') listOut(k, vals.map((v) => digest(k, v, 'phone number', () => true, (x) => {
      const d = x.replace(/[\s().-]/g, '').replace(/^\+/, '').replace(/^0+/, '');
      if (!/^\d{8,15}$/.test(d)) capiFail(`${where}: user.phone "${x.slice(0, 24)}" must reduce to 8–15 digits WITH the country calling code (e.g. +1 415 555 0123) — got ${d.length} digit(s).`);
      return sha256Hex(d);
    })));
    else if (k === 'external_ids_sha256') listOut(k, vals.map((v) => digest(k, v, 'identifier', (x) => !x.includes('@'), (x) => sha256Hex(x.trim()))));
    else if (k === 'first_names_sha256' || k === 'last_names_sha256') listOut(k, vals.map((v) => digest(k, v, 'name', () => true, (x) => sha256Hex(x.toLowerCase().replace(/[\s!-\/:-@\[-`{-~]/g, '')))));
    else if (k === 'countries') listOut(k, vals.map((v) => { const c = String(v).trim().toUpperCase(); if (!/^[A-Z]{2}$/.test(c)) capiFail(`${where}: user.country must be a two-letter ISO 3166-1 code such as US — got "${v}".`); return c; }));
    else if (k === 'cities') listOut(k, vals.map((v) => { const c = String(v).trim().toLowerCase(); if (c.length > 128) capiFail(`${where}: user.city has a maximum of 128 characters.`); return c; }));
    else if (k === 'regions') listOut(k, vals.map((v) => { const r = String(v).trim().toLowerCase(); if (r.length > 128) capiFail(`${where}: user.region has a maximum of 128 characters.`); return r; }));
    else if (k === 'postal_codes') listOut(k, vals.map((v) => { const z = String(v).trim(); if (z.length > 32 || !/^[A-Za-z0-9 -]+$/.test(z)) capiFail(`${where}: user.zip_code must be letters, numbers, spaces or hyphens, 32 characters at most — got "${v}".`); return z; }));
    else if (k === 'android_advertising_id') {
      const g = String(vals[0]).trim().toLowerCase();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(g)) capiFail(`${where}: user.gaid must be a Google Advertising ID in UUID format — got "${String(vals[0]).slice(0, 40)}".`);
      out.android_advertising_id = g;
    }
    else if (k === 'ip_address') {
      const ip = String(vals[0]).trim();
      const v4ok = IPV4.test(ip) && ip.split('.').every((o) => Number(o) <= 255);
      if (!v4ok && !ip.includes(':')) capiFail(`${where}: user.ip_address must be a valid IPv4 or IPv6 address — got "${ip}".`);
      out.ip_address = ip;
    }
    else out[k] = String(vals[0]);
  }
  return Object.keys(out).length ? out : null;
}

function normalizeContents(list, where, dataType) {
  if (!Array.isArray(list)) capiFail(`${where}: data.contents must be an array of item objects.`);
  if (!OAI_CAPI_CONTENTS_DATA_TYPES.includes(dataType)) {
    capiFail(`${where}: data.contents is not available when data.type is "${dataType}" — OpenAI list it for ${OAI_CAPI_CONTENTS_DATA_TYPES.join(' / ')} only, and this event's data shape is fixed by its type.`);
  }
  return list.map((item, j) => {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) capiFail(`${where}: data.contents[${j}] must be an object.`);
    const out = {};
    for (const [k, v] of Object.entries(item)) {
      if (v == null || v === '') continue;
      if (!OAI_CAPI_CONTENT_FIELDS.includes(k)) capiFail(`${where}: data.contents[${j}].${k} is not a ChatGPT Ads content field. Valid: ${OAI_CAPI_CONTENT_FIELDS.join(', ')}.`);
      if (k === 'quantity' || k === 'amount') {
        if (!Number.isInteger(Number(v))) capiFail(`${where}: data.contents[${j}].${k} must be an integer${k === 'amount' ? ' in the currency\'s minor unit (4250 for $42.50), not a decimal' : ''} — got ${JSON.stringify(v)}.`);
        out[k] = Number(v); continue;
      }
      if (k === 'currency') { out.currency = assertCurrency(v, `${where}: data.contents[${j}]`); continue; }
      if (k === 'variant_dict') {
        if (typeof v !== 'object' || Array.isArray(v)) capiFail(`${where}: data.contents[${j}].variant_dict must be an object of string keys and values.`);
        out.variant_dict = Object.fromEntries(Object.entries(v).map(([a, b]) => [String(a), String(b)])); continue;
      }
      out[k] = String(v);
    }
    if (out.amount != null && !out.currency) capiFail(`${where}: data.contents[${j}].amount needs a currency, or drop it and let the event-level currency apply.`);
    return out;
  });
}

function assertCurrency(v, where) {
  const c = String(v).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) capiFail(`${where}: currency must be a three-letter ISO 4217 code such as USD — got "${v}".`);
  return c;
}

function assertAmount(v, where) {
  const n = Number(v);
  if (!Number.isFinite(n)) capiFail(`${where}: data.amount must be a number.`);
  if (!Number.isInteger(n)) {
    capiFail(`${where}: data.amount must be an INTEGER in the currency's minor unit, not a decimal — ChatGPT Ads reads ${n} as ${n} minor units, so $${n.toFixed(2)} must be sent as ${Math.round(n * 100)}. (For a zero-decimal currency such as JPY, send the whole number.)`);
  }
  return n;
}

export function normalizeConversionEvent(raw, index, now = Date.now()) {
  const where = `events[${index}]`;
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) capiFail(`${where} must be an object.`);
  const id = String(raw.id ?? raw.eventId ?? '').trim();
  if (!id) capiFail(`${where}: id is required — a non-empty string identifying the event. Reuse the SAME id when you retry, and use the same value as the browser pixel's event_id when both sides send the conversion, or ChatGPT Ads counts it twice.`);
  const type = String(raw.type ?? raw.eventType ?? '').trim().toLowerCase();
  if (!type) capiFail(`${where}: type is required. One of: ${OAI_CAPI_EVENT_TYPES.join(', ')}.`);
  if (!OAI_CAPI_EVENT_TYPES.includes(type)) {
    const near = OAI_CAPI_EVENT_TYPES.filter((t) => t.startsWith(type.split('_')[0]));
    capiFail(`${where}: "${type}" is not a ChatGPT Ads event type.${near.length ? ` Did you mean ${near.join(' or ')}?` : ''} Valid: ${OAI_CAPI_EVENT_TYPES.join(', ')}.`);
  }
  const isApp = OAI_CAPI_APP_EVENTS.includes(type);
  const out = { id, type, timestamp_ms: normalizeTimestampMs(raw.timestamp_ms ?? raw.timestampMs ?? raw.timestamp, where, now) };
  if (type === 'custom') out.custom_event_name = normalizeCustomEventName(raw.custom_event_name ?? raw.customEventName, where);
  else if (raw.custom_event_name || raw.customEventName) capiFail(`${where}: custom_event_name is only for type "custom" — a standard event already has a name.`);

  let actionSource = String(raw.action_source ?? raw.actionSource ?? '').trim().toLowerCase();
  if (actionSource && !OAI_CAPI_ACTION_SOURCES.includes(actionSource)) capiFail(`${where}: action_source must be one of ${OAI_CAPI_ACTION_SOURCES.join(', ')} — got "${actionSource}".`);
  if (isApp) {
    if (actionSource && actionSource !== 'mobile_app') capiFail(`${where}: ChatGPT Ads requires action_source "mobile_app" for ${type} — "${actionSource}" would fail the whole batch.`);
    actionSource = 'mobile_app';
  } else if (!actionSource) actionSource = 'web';
  out.action_source = actionSource;

  const sourceUrl = String(raw.source_url ?? raw.sourceUrl ?? '').trim();
  if (sourceUrl) {
    if (!/^https?:\/\/[^/\s]+/i.test(sourceUrl)) capiFail(`${where}: source_url must be a URL with a scheme and host, such as https://shop.example.com/checkout — got "${sourceUrl}".`);
    out.source_url = sourceUrl;
  } else if (actionSource === 'web') {
    capiFail(`${where}: source_url is required for a web event — pass the page the conversion happened on (a scheme and host, e.g. https://shop.example.com/checkout/confirmation).`);
  }

  if (raw.oppref != null && String(raw.oppref).trim()) out.oppref = String(raw.oppref);
  const oppcref = String(raw.oppcref ?? '').trim();
  if (oppcref) {
    if (!OAI_CAPI_OPPCREF_EVENTS.includes(type)) capiFail(`${where}: oppcref is supported only for ${OAI_CAPI_OPPCREF_EVENTS.join(', ')} — not ${type}.`);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(oppcref)) capiFail(`${where}: oppcref must be a lowercase UUID version 4.`);
    out.oppcref = oppcref;
  }
  if (raw.opt_out != null || raw.optOut != null) out.opt_out = (raw.opt_out ?? raw.optOut) === true;
  const user = normalizeUser(raw.user, where);
  if (user) out.user = user;

  const rawData = raw.data == null ? {} : raw.data;
  if (typeof rawData !== 'object' || Array.isArray(rawData)) capiFail(`${where}: data must be an object.`);
  const expected = OAI_CAPI_EVENT_DATA_TYPE[type];
  const givenType = String(rawData.type ?? '').trim().toLowerCase();
  if (givenType && givenType !== expected) {
    capiFail(`${where}: data.type for a "${type}" event must be "${expected}" (OpenAI's supported-events table fixes it), not "${givenType}". Leave data.type out and it is filled in.`);
  }
  const data = { type: expected };
  for (const [k, v] of Object.entries(rawData)) {
    if (k === 'type' || v == null || v === '') continue;
    if (k === 'amount') { data.amount = assertAmount(v, where); continue; }
    if (k === 'currency') { data.currency = assertCurrency(v, where); continue; }
    if (k === 'contents') { data.contents = normalizeContents(v, where, expected); continue; }
    if (k === 'plan_id' || k === 'planId') {
      if (!OAI_CAPI_PLAN_ID_DATA_TYPES.includes(expected)) capiFail(`${where}: data.plan_id is only available when data.type is ${OAI_CAPI_PLAN_ID_DATA_TYPES.join(' or ')}, and a "${type}" event uses "${expected}".`);
      data.plan_id = String(v); continue;
    }
    if (expected !== 'custom') capiFail(`${where}: data.${k} is not a field of the "${expected}" data shape. Valid: type, amount, currency${OAI_CAPI_CONTENTS_DATA_TYPES.includes(expected) ? ', contents' : ''}${OAI_CAPI_PLAN_ID_DATA_TYPES.includes(expected) ? ', plan_id' : ''}. Custom properties are accepted only on a "custom" event.`);
    data[k] = v;
  }
  if (data.amount != null && !data.currency) capiFail(`${where}: data.currency is required whenever data.amount is present — OpenAI cannot read a money value with no currency.`);
  out.data = data;
  return out;
}

/** integration_source: OpenAI asks integrations sending on behalf of advertisers to identify themselves with one stable
 *  value. Overridable per call. */
export const OAI_CAPI_INTEGRATION_SOURCE = 'hermoso';
export function buildConversionsPayload({ events, validateOnly = false, integrationSource } = {}, now = Date.now()) {
  const list = Array.isArray(events) ? events : events ? [events] : [];
  if (!list.length) capiFail('Pass events — at least one conversion event to send. Nothing was sent.');
  if (list.length > OAI_CAPI_MAX_EVENTS) capiFail(`ChatGPT Ads accepts at most ${OAI_CAPI_MAX_EVENTS} events per batch and you passed ${list.length}. Split the batch — and note that ONE bad event fails the WHOLE batch, so smaller batches also fail smaller.`);
  const body = {
    validate_only: validateOnly === true,
    integration_source: normalizeIntegrationSource(integrationSource) || OAI_CAPI_INTEGRATION_SOURCE,
    events: list.map((e, i) => normalizeConversionEvent(e, i, now)),
  };
  const ids = body.events.map((e) => e.id);
  const dupes = [...new Set(ids.filter((v, i) => ids.indexOf(v) !== i))];
  return { body, count: body.events.length, duplicateIds: dupes };
}

export function classifyCapiError({ status, data, pid, message } = {}) {
  const vendor = (() => {
    if (typeof data === 'string') return data.slice(0, 400);
    if (data?.error) return [data.error.message || data.error.type, data.error.code ? `(${data.error.code})` : '', data.error.param ? `[field: ${data.error.param}]` : ''].filter(Boolean).join(' ');
    if (Array.isArray(data?.detail)) return data.detail.slice(0, 5).map((x) => `${x.msg || 'invalid'}${Array.isArray(x.loc) ? ` [field: ${x.loc.filter((v) => v !== 'body').join('.')}]` : ''}`).join(' | ');
    if (data?.detail) return String(data.detail).slice(0, 400);
    if (data?.message) return String(data.message).slice(0, 400);
    return String(message || '').slice(0, 400);
  })();
  const said = vendor ? ` ChatGPT Ads said: ${vendor}` : '';
  if (status === 401 || status === 403) {
    return { status: 400, msg: `The Conversions API key was rejected. IT IS NOT THE ADVERTISER API KEY: the Ads API key authenticates api.ads.openai.com, while server-side events go to bzr.openai.com on a separate Conversions key (ChatGPT Ads Manager ▸ Tools ▸ Conversions ▸ Conversion keys). If this key has sent events before, a refusal can be temporary: retry in a few minutes before replacing it.${said}` };
  }
  if (status === 429) {
    return { status: 429, msg: `ChatGPT Ads is rate-limiting the Conversions API. The connection is fine and nothing is broken — wait and retry the SAME batch with the SAME event ids (OpenAI deduplicate on the id, so a retry cannot double-count). Do not loop.${said}` };
  }
  if (status === 404) {
    return { status: 404, msg: `ChatGPT Ads does not recognise pixel "${pid}". The likeliest cause is the wrong id: the Conversions API takes the pixel's SNIPPET id (OpenAI's \`pixel_id\`), never the \`clidsrc_…\` source id that event settings take as source_ids. Check it in ChatGPT Ads Manager ▸ Tools ▸ Conversions.${said}` };
  }
  if (status >= 400 && status < 500) {
    return { status, msg: `ChatGPT Ads rejected the batch and recorded NOTHING — one bad event fails ALL of them, so no event in this call was measured.${said}` };
  }
  return { status: 502, msg: `ChatGPT Ads could not accept the conversion batch.${said}` };
}

export function capiMissingScopes(data) {
  const text = typeof data === 'string' ? data : (data?.error?.message || data?.message || data?.detail || '');
  const m = /missing scopes?:\s*((?:[^.\n]|\.(?!\s|$))+)/i.exec(String(text || ''));
  if (!m) return [];
  return m[1].split(/[,\s]+/).map((s) => s.trim().replace(/[.'"`]+$/, '')).filter(Boolean).slice(0, 8);
}
export function capiRefusalKind({ status, data } = {}) {
  const s = Number(status) || 0;
  if ((s === 401 || s === 403) && capiMissingScopes(data).length) return 'scope';
  if (s === 408 || s === 429 || s === 0 || s >= 500 || s === 401 || s === 403) return 'transient';
  return 'permanent';
}

export function capiDeliveryNote({ validateOnly, count, pid, duplicateIds = [], response }) {
  const accepted = response && typeof response === 'object' ? response : null;
  const dupe = duplicateIds.length ? ` NOTE: ${duplicateIds.length} event id(s) repeated inside this batch (${duplicateIds.slice(0, 5).join(', ')}) — OpenAI deduplicate on the id, so those count once.` : '';
  if (validateOnly) {
    return `VALIDATED ONLY — ChatGPT Ads accepted the shape of ${count} event(s) for pixel ${pid} and SAVED NOTHING. No conversion was recorded and nothing will appear in reporting. Call again with validateOnly:false to actually send them.${dupe}`;
  }
  return `Sent ${count} conversion event(s) to ChatGPT Ads pixel ${pid} and OpenAI accepted the batch.${dupe} Attribution is not instant: check Ads Manager later rather than expecting a number now, and an event only becomes a reported conversion if an event setting points at this pixel.${accepted && Object.keys(accepted).length ? ` OpenAI's reply: ${JSON.stringify(accepted).slice(0, 400)}` : ''}`;
}

/**
 * POST {base}/events?pid=<pixel_id> with the Conversions API key (Bearer). Everything knowable for free is refused
 * before the call, because "If one event in the batch fails, the full batch fails".
 * @param {{fetch?:Function, apiKey:string, pixelId:string, events:object[], validateOnly?:boolean, integrationSource?:string, base?:string, now?:number}} input
 */
export async function sendOpenAIConversions(input = {}) {
  const { fetch: f, apiKey, pixelId, events, validateOnly = false, integrationSource, base = OAI_CAPI_BASE_DEFAULT, now = Date.now() } = input;
  const pid = assertConversionsPid(pixelId ?? input.pixelSnippetId ?? input.pid);
  const key = String(apiKey || '').trim();
  if (!key) capiFail('Pass apiKey: the ChatGPT Ads CONVERSIONS API key (not the Advertiser API key). It is created in ChatGPT Ads Manager ▸ Tools ▸ Conversions ▸ Conversion keys and shown once.', 401);
  const { body, count, duplicateIds } = buildConversionsPayload({ events, validateOnly: validateOnly === true, integrationSource }, now);
  let data;
  try {
    ({ data } = await requestJson(f, { method: 'POST', url: capiEventsUrl(base, pid), json: body, headers: { Authorization: `Bearer ${key}` } }));
  } catch (e) {
    const status = e?.response?.status || 0;
    const { status: st, msg } = classifyCapiError({ status, data: e?.response?.data, pid, message: e?.message });
    const kind = capiRefusalKind({ status, data: e?.response?.data });
    throw Object.assign(new Error(String(msg).split(key).join('***')), { status: st, platform: 'openai_ads', kind: kind === 'scope' ? 'scope' : kind, response: e.response });
  }
  return { ok: true, pixelId: pid, sent: body.validate_only ? 0 : count, validated: count, validateOnly: body.validate_only,
    integrationSource: body.integration_source, duplicateIds, response: data && typeof data === 'object' ? data : null,
    note: capiDeliveryNote({ validateOnly: body.validate_only, count, pid, duplicateIds, response: data }) };
}
