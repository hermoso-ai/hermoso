
import { hooks } from '@hermoso/core';
import { resolveCredential, notConnected } from '../http.js';
import { paCall, paError, paBaseUrl, paEmptyNote, basicAuth } from './product-analytics.js';

/** The event spec `e` is a JSON object url-encoded into the query. `subprop_value` is ALWAYS an array. */
export function amplitudeEventParam(spec) {
  if (spec == null) throw paError(400, 'Pass an event.', { kind: 'input' });
  if (typeof spec === 'string') return JSON.stringify({ event_type: spec });
  const out = { event_type: String(spec.eventType || spec.event_type || '') };
  if (!out.event_type) throw paError(400, 'An Amplitude event needs an event_type.', { kind: 'input' });
  const filters = spec.filters || spec.where;
  if (Array.isArray(filters) && filters.length) {
    out.filters = filters.map((f) => ({
      subprop_type: f.subprop_type || f.type || 'event', subprop_key: f.subprop_key || f.key, subprop_op: f.subprop_op || f.op || 'is',
      subprop_value: [].concat(f.subprop_value ?? f.value ?? []).map(String),
    }));
  }
  const groupBy = spec.groupBy || spec.group_by;
  if (Array.isArray(groupBy) && groupBy.length) out.group_by = groupBy.map((g) => (typeof g === 'string' ? { type: 'event', value: g } : { type: g.type || 'event', value: g.value }));
  return JSON.stringify(out);
}

export const AMPLITUDE_SEGMENT_OPS = Object.freeze(['is', 'is not', 'contains', 'does not contain', 'less', 'less or equal', 'greater', 'greater or equal', 'set is', 'set is not']);
const PERFORMED_OPS = ['>=', '<=', '=', '>', '<'];
const TIME_TYPES = ['rolling', 'forEachInterval'];
export function amplitudeSegmentParam(segments) {
  if (segments == null || segments === '') return undefined;
  let list = segments;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { throw paError(400, 'segments must be a list of conditions like [{"prop":"gp:utm_campaign","op":"is","values":["summer"]}] — that string is not JSON.', { kind: 'input' }); } }
  if (!Array.isArray(list)) list = [list];
  if (!list.length) return undefined;
  return JSON.stringify(list.map((c, i) => {
    if (!c || typeof c !== 'object') throw paError(400, `segments[${i}] must be an object like {"prop":"country","op":"is","values":["Canada"]}.`, { kind: 'input' });
    if (c.type === 'event' || c.event_type || c.eventType) {
      const ev = String(c.event_type || c.eventType || '').trim();
      if (!ev) throw paError(400, `segments[${i}] is a "who performed" condition and needs event_type.`, { kind: 'input' });
      const op = String(c.op || '>=');
      if (!PERFORMED_OPS.includes(op)) throw paError(400, `segments[${i}].op "${op}" is not accepted on a "who performed" condition — use ${PERFORMED_OPS.join(', ')}.`, { kind: 'input' });
      const tt = String(c.time_type || c.timeType || 'rolling');
      if (!TIME_TYPES.includes(tt)) throw paError(400, `segments[${i}].time_type "${tt}" is refused by Amplitude's API. Use "rolling" with time_value = a number of days.`, { kind: 'input' });
      const tv = Number(c.time_value ?? c.timeValue ?? 30);
      if (!(tv > 0)) throw paError(400, `segments[${i}].time_value must be a positive number of days.`, { kind: 'input' });
      return { type: 'event', event_type: ev, op, value: Number(c.value ?? 1), time_type: tt, time_value: tv, filters: Array.isArray(c.filters) ? c.filters : [] };
    }
    const prop = String(c.prop || c.property || '').trim();
    if (!prop) throw paError(400, `segments[${i}] needs prop — a built-in property, a custom one as gp:<name>, or userdata_cohort.`, { kind: 'input' });
    const op = String(c.op || 'is').trim();
    if (!AMPLITUDE_SEGMENT_OPS.includes(op)) throw paError(400, `segments[${i}].op "${op}" is not one Amplitude takes. Use one of: ${AMPLITUDE_SEGMENT_OPS.join(', ')}.`, { kind: 'input' });
    const values = [].concat(c.values ?? c.value ?? []).map(String);
    if (!values.length) throw paError(400, `segments[${i}] needs at least one value in values[].`, { kind: 'input' });
    return { prop, op, values };
  }));
}
/** A series is empty when there is nothing in it, or every value is zero (Amplitude's no-data shape). */
export function ampSeriesEmpty(series) {
  const flat = [].concat(...(Array.isArray(series) ? series : [])).flat(Infinity);
  return !flat.length || flat.every((v) => Number(v) === 0);
}
export function amplitudeDate(v, fallbackDaysAgo, now = Date.now()) {
  const s = String(v || '').trim();
  if (/^\d{8}$/.test(s)) return s;
  const d = s ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s) : new Date(now - (fallbackDaysAgo || 0) * 864e5);
  if (Number.isNaN(d.getTime())) throw paError(400, `"${v}" is not a date. Amplitude takes YYYYMMDD (YYYY-MM-DD is accepted and converted).`, { kind: 'input' });
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}
/** A saved chart id, accepted bare or extracted from the chart URL (the segment after "/chart/"). */
export function amplitudeChartId(v) {
  const s = String(v ?? '').trim();
  if (!s) throw paError(400, 'Pass chartId — the id from the saved chart\'s URL (the segment after "/chart/").', { kind: 'input' });
  if (/^https?:\/\//i.test(s) || s.includes('/')) {
    const m = s.match(/\/chart\/([A-Za-z0-9_-]+)/);
    if (!m) throw paError(400, `"${s}" does not contain an Amplitude chart id.`, { kind: 'input' });
    return m[1];
  }
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw paError(400, `"${s}" is not an Amplitude chart id.`, { kind: 'input' });
  return s;
}
export const AMPLITUDE_ANNOTATION_TIME_FORMAT = 'ISO 8601 (YYYY-MM-DDThh:mm:ssTZD), e.g. "2026-08-18T14:30:00+00:00"';
/** Annotation timestamps are ISO 8601, passed VERBATIM (re-serialising would move the marker). YYYYMMDD is refused. */
export function amplitudeAnnotationTime(v, field) {
  const s = String(v ?? '').trim();
  if (!s) throw paError(400, `${field} is required and must be ${AMPLITUDE_ANNOTATION_TIME_FORMAT}.`, { kind: 'input' });
  if (/^\d{8}$/.test(s)) throw paError(400, `${field} "${s}" is the YYYYMMDD form the rest of the Dashboard API takes, but annotations want ${AMPLITUDE_ANNOTATION_TIME_FORMAT}.`, { kind: 'input' });
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) throw paError(400, `${field} "${s}" is not ${AMPLITUDE_ANNOTATION_TIME_FORMAT}.`, { kind: 'input' });
  if (Number.isNaN(new Date(s).getTime())) throw paError(400, `${field} "${s}" looks like ISO 8601 but is not a real timestamp.`, { kind: 'input' });
  return s;
}
const newOrActive = (v) => {
  if (v == null || v === '') return undefined;
  const s = String(v).toLowerCase();
  if (s !== 'new' && s !== 'active') throw paError(400, 'users must be "new" or "active" (the default).', { kind: 'input' });
  return s;
};

/** @param {{apiKey?: string, secretKey?: string, region?: 'us'|'eu', credentialStore?: any, account?: string, fetch?: typeof fetch}} config */
export function createAmplitudeClient(config = {}) {
  const base = (config.host || paBaseUrl('amplitude', config.region)).replace(/\/+$/, '');
  async function ctx() {
    let pair = config.apiKey && config.secretKey ? `${config.apiKey}:${config.secretKey}` : await resolveCredential(config, 'amplitude', 'credentials');
    if (!pair) throw notConnected('amplitude', 'No Amplitude credentials — pass `apiKey` and `secretKey`.');
    const [key] = String(pair).split(':');
    return { pair, secrets: [pair, key] };
  }
  async function get(path, query = {}) {
    const c = await ctx();
    return paCall('amplitude', 'GET', `${base}${path}`, { fetch: config.fetch, headers: { authorization: basicAuth(c.pair) }, secrets: c.secrets, query });
  }
  const segs = (input) => amplitudeSegmentParam(input.segments ?? input.segment ?? input.s);

  async function segmentation(input = {}) {
    const evs = [].concat(input.events || input.event || []);
    if (!evs.length) throw paError(400, 'Pass at least one event.', { kind: 'input' });
    if (Array.isArray(input.groupBy) && input.groupBy.length > 2) throw paError(400, 'Amplitude segmentation groups by at most TWO properties (g and g2).', { kind: 'input' });
    const s = segs(input);
    const q = {
      e: amplitudeEventParam(evs[0]), m: String(input.metric || 'uniques'), start: amplitudeDate(input.start, 30), end: amplitudeDate(input.end, 0),
      ...(evs[1] ? { e2: amplitudeEventParam(evs[1]) } : {}), ...(input.interval ? { i: Number(input.interval) } : {}),
      ...(input.groupBy ? { g: String([].concat(input.groupBy)[0]) } : {}),
      ...(input.groupBy2 || (Array.isArray(input.groupBy) && input.groupBy[1]) ? { g2: String(input.groupBy2 || input.groupBy[1]) } : {}),
      ...(s ? { s } : {}), ...(input.limit ? { limit: Math.min(Number(input.limit), 1000) } : {}),
      ...(String(input.metric) === 'formula' ? { formula: String(input.formula || '') } : {}),
    };
    if (String(input.metric) === 'formula' && !q.formula) throw paError(400, 'metric "formula" requires a `formula`.', { kind: 'input' });
    const d = await get('/api/2/events/segmentation', q);
    const series = d?.data?.series || [];
    return { series, seriesLabels: d?.data?.seriesLabels || [], xValues: d?.data?.xValues || [], ...(ampSeriesEmpty(series) ? { note: paEmptyNote('amplitude', 'segmentation data in that window') } : {}) };
  }

  /** `e` REPEATS once per step (`e=…&e=…`); the bracketed form answers 400 "No events". */
  async function funnel(input = {}) {
    const steps = [].concat(input.events || []);
    if (steps.length < 2) throw paError(400, 'An Amplitude funnel needs at least two events — pass `events` as an ordered array.', { kind: 'input' });
    if (Array.isArray(input.groupBy) && input.groupBy.length > 1) throw paError(400, 'Amplitude funnels accept at most ONE group-by (`g`).', { kind: 'input' });
    const s = segs(input);
    const n = newOrActive(input.users ?? input.n);
    const q = { e: steps.map(amplitudeEventParam), start: amplitudeDate(input.start, 30), end: amplitudeDate(input.end, 0),
      ...(input.mode ? { mode: String(input.mode) } : {}), ...(input.conversionWindowSeconds ? { cs: Number(input.conversionWindowSeconds) } : {}),
      ...(n ? { n } : {}), ...(s ? { s } : {}), ...(input.groupBy ? { g: String([].concat(input.groupBy)[0]) } : {}) };
    const d = await get('/api/2/funnels', q);
    const rows = d?.data || [];
    return { steps: steps.map((x) => (typeof x === 'string' ? x : x.eventType || x.event_type)), rows, conversionWindowSeconds: q.cs ?? 2592000, mode: q.mode || 'ordered',
      ...(rows.length ? {} : { note: paEmptyNote('amplitude', 'funnel data in that window') }),
      ...(q.cs ? {} : { windowNote: 'No conversion window was given, so Amplitude\'s default of 30 days applies — state that when reporting.' }) };
  }

  async function retention(input = {}) {
    if (Array.isArray(input.groupBy) && input.groupBy.length > 1) throw paError(400, 'Amplitude retention accepts at most ONE group-by.', { kind: 'input' });
    if (String(input.retentionMode) === 'bracket' && !input.brackets) throw paError(400, 'retentionMode "bracket" requires `brackets`.', { kind: 'input' });
    const s = segs(input);
    const d = await get('/api/2/retention', {
      se: amplitudeEventParam(input.startEvent || '_new'), re: amplitudeEventParam(input.returnEvent || '_active'),
      start: amplitudeDate(input.start, 30), end: amplitudeDate(input.end, 0),
      ...(input.retentionMode ? { rm: String(input.retentionMode) } : {}), ...(input.brackets ? { rb: JSON.stringify(input.brackets) } : {}),
      ...(input.interval ? { i: Number(input.interval) } : {}), ...(s ? { s } : {}), ...(input.groupBy ? { g: String([].concat(input.groupBy)[0]) } : {}),
    });
    const rows = d?.data || {};
    return { retention: rows, ...(Object.keys(rows).length ? {} : { note: paEmptyNote('amplitude', 'retention data in that window') }) };
  }

  async function activeUsers(input = {}) {
    const s = segs(input);
    const d = await get('/api/2/users', { start: amplitudeDate(input.start, 30), end: amplitudeDate(input.end, 0), m: String(input.metric || 'active'),
      ...(input.interval ? { i: Number(input.interval) } : {}), ...(s ? { s } : {}), ...(input.groupBy ? { g: String([].concat(input.groupBy)[0]) } : {}) });
    const series = d?.data?.series || [];
    return { series, xValues: d?.data?.xValues || [], seriesLabels: d?.data?.seriesLabels || [], ...(ampSeriesEmpty(series) ? { note: paEmptyNote('amplitude', 'active-user counts in that window') } : {}) };
  }

  /** Search-then-read: a numeric Amplitude ID reads activity; anything else searches. */
  async function user(input = {}) {
    const q = String(input.user || '').trim();
    if (!q) throw paError(400, 'Pass a user — an Amplitude ID, a device id, a user id, or a user-id prefix.', { kind: 'input' });
    if (/^\d+$/.test(q) && !input.search) {
      const d = await get('/api/2/useractivity', { user: q, ...(input.limit ? { limit: Math.min(Number(input.limit), 1000) } : {}) });
      const evs = d?.events || [];
      return { amplitudeId: q, userData: d?.userData || null, events: evs, count: evs.length, ...(evs.length ? {} : { note: paEmptyNote('amplitude', 'recent activity for that user') }) };
    }
    const d = await get('/api/2/usersearch', { user: q });
    const matches = d?.matches || [];
    return { query: q, matches, count: matches.length, ...(matches.length ? {} : { note: paEmptyNote('amplitude', 'users matching that identifier') }) };
  }

  /** A saved chart; the payload is handed back labelled with the form it arrived in ("responses vary by chart type"). */
  async function chart(input = {}) {
    const chartId = amplitudeChartId(input.chartId || input.chart_id || input.chart);
    const d = await get(`/api/3/chart/${encodeURIComponent(chartId)}/csv`, {});
    return typeof d === 'string' ? { chartId, format: 'text', text: d, data: null } : { chartId, format: 'json', text: null, data: d ?? null };
  }

  async function createAnnotation(input = {}) {
    const label = String(input.label || '').trim();
    if (!label) throw paError(400, 'label is required — the title of the annotation.', { kind: 'input' });
    const start = amplitudeAnnotationTime(input.start, 'start');
    const end = input.end ? amplitudeAnnotationTime(input.end, 'end') : null;
    const c = await ctx();
    const d = await paCall('amplitude', 'POST', `${base}/api/3/annotations`, { fetch: config.fetch, headers: { authorization: basicAuth(c.pair) }, secrets: c.secrets,
      json: { label, start, ...(end ? { end } : {}), ...(input.details ? { details: String(input.details) } : {}), ...(input.category ? { category: String(input.category) } : {}), ...(input.chartId ? { chart_id: amplitudeChartId(input.chartId) } : {}) } });
    const a = d?.data || d || {};
    await hooks.audit.record({ type: 'analytics.amplitude.create_annotation', id: a.id ?? null, global: !input.chartId });
    return { created: a.id != null, annotation: { id: a.id ?? null, label: a.label || label, start: a.start || start }, global: !input.chartId,
      ...(a.id == null ? { warning: 'Amplitude accepted the request but returned no annotation id, so this is NOT confirmed created.' } : {}) };
  }

  return { get, segmentation, funnel, retention, activeUsers, user, chart, createAnnotation };
}
