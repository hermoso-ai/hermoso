
import { AnalyticsError, httpRequest, readRetried, isTransient, inputError, resolveCredential, notConnected } from '../http.js';

export const GA4_READ_ATTEMPTS = 3;
export const GA4_READ_BASE_MS = 1000;
export const GA4_READ_ATTEMPT_MS = 20000;
export const GA4_READ_BUDGET_MS = 55000;
export const GA4_WRITE_TIMEOUT_MS = 45000;
export const GA4_MAX_ROWS = 250_000;
export const GA4_OUTAGE_SENTENCE = 'Google Analytics did not answer this report in time, so these numbers could not be read. Nothing was changed. Try again in a minute; if it keeps happening, ask for a shorter date range or fewer dimensions.';
export const GA4_WRITE_NO_ANSWER_SENTENCE = 'Google Analytics did not answer, so it could not be confirmed whether this change was saved. List it first to check before trying again, so it is not made twice.';
const READ_POST_RE = /:(runReport|runRealtimeReport|runPivotReport|batchRunReports|batchRunPivotReports|checkCompatibility|runFunnelReport)(\?|$)/;

/** True when a GA4 call with this verb/path changes nothing, so it may be asked again. */
export function ga4IsRead(method, path) {
  const m = String(method || 'get').toLowerCase();
  if (m === 'get') return true;
  return m === 'post' && READ_POST_RE.test(String(path || ''));
}
/** The one error a persistent read failure becomes: 503 always. */
export function ga4OutageError(vendorStatus = 0) {
  return new AnalyticsError(GA4_OUTAGE_SENTENCE, { status: 503, kind: 'vendor_outage', vendorStatus: Number(vendorStatus) || 0 });
}
/** A write that never got an answer: not retried, and the sentence says the outcome is unknown. */
export function ga4WriteNoAnswerError() {
  return new AnalyticsError(GA4_WRITE_NO_ANSWER_SENTENCE, { status: 504, kind: 'vendor_outage', vendorStatus: 0 });
}

export const GA4_MAX_DATE_RANGES = 4;
export const GA4_AGGREGATIONS = Object.freeze(['TOTAL', 'MINIMUM', 'MAXIMUM', 'COUNT']);
export const GA4_ORDER_TYPES = Object.freeze(['ALPHANUMERIC', 'CASE_INSENSITIVE_ALPHANUMERIC', 'NUMERIC']);
export const GA4_COMPARE_MODES = Object.freeze(['previous_period', 'previous_year']);

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const REL_RE = /^(?:today|yesterday|\d+daysAgo)$/;
const relDays = (s) => (s === 'today' ? 0 : s === 'yesterday' ? 1 : Number(String(s).replace('daysAgo', '')));
const toIso = (d) => d.toISOString().slice(0, 10);
const absOf = (s, today) => { if (ISO_RE.test(s)) return s; const d = new Date(`${toIso(today)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - relDays(s)); return toIso(d); };

function checkDate(s, what) {
  const v = String(s);
  if (!ISO_RE.test(v) && !REL_RE.test(v)) throw inputError(`${what} must be YYYY-MM-DD, "today", "yesterday" or "NdaysAgo" (e.g. "7daysAgo") — "${v}" is none of those.`);
  return v;
}

/**
 * The period before (or the same period a year before) one range. Relative ranges stay relative so GA4 resolves them
 * in the PROPERTY's time zone; absolute ranges shift by calendar arithmetic. A year-back of a relative range is
 * resolved against `today` (UTC), since "N+365 days ago" drifts a day across a leap year.
 */
export function ga4ShiftRange({ startDate, endDate }, mode, today = new Date()) {
  if (!GA4_COMPARE_MODES.includes(mode)) throw inputError(`compare must be one of ${GA4_COMPARE_MODES.join(', ')} — "${mode}" is not.`);
  const s = String(startDate), e = String(endDate);
  if (mode === 'previous_period' && REL_RE.test(s) && REL_RE.test(e)) {
    const sn = relDays(s), en = relDays(e);
    if (sn < en) throw inputError('startDate is after endDate.');
    const len = sn - en + 1;
    return { startDate: `${sn + len}daysAgo`, endDate: `${en + len}daysAgo` };
  }
  const as = absOf(s, today), ae = absOf(e, today);
  const ds = new Date(`${as}T00:00:00Z`), de = new Date(`${ae}T00:00:00Z`);
  if (ds > de) throw inputError('startDate is after endDate.');
  if (mode === 'previous_period') {
    const len = Math.round((de - ds) / 864e5) + 1;
    const ps = new Date(ds), pe = new Date(ds);
    ps.setUTCDate(ps.getUTCDate() - len); pe.setUTCDate(pe.getUTCDate() - 1);
    return { startDate: toIso(ps), endDate: toIso(pe) };
  }
  const back = (d) => { const y = d.getUTCFullYear() - 1, m = d.getUTCMonth(), day = d.getUTCDate(); const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return toIso(new Date(Date.UTC(y, m, Math.min(day, last)))); };
  return { startDate: back(ds), endDate: back(de) };
}

/** The dateRanges[] to send. `dateRanges` wins; else startDate/endDate (+ `compare` adds the earlier period). */
export function ga4DateRanges(input = {}, today = new Date()) {
  if (Array.isArray(input.dateRanges) && input.dateRanges.length) {
    if (input.compare) throw inputError('Pass either dateRanges (your own periods) or compare (the period before / a year before startDate–endDate), not both.');
    if (input.dateRanges.length > GA4_MAX_DATE_RANGES) throw inputError(`GA4 takes at most ${GA4_MAX_DATE_RANGES} date ranges in one report — you sent ${input.dateRanges.length}.`);
    return input.dateRanges.map((r, i) => {
      if (!r || typeof r !== 'object') throw inputError(`dateRanges[${i}] must be {startDate, endDate, name?}.`);
      const out = { startDate: checkDate(r.startDate, `dateRanges[${i}].startDate`), endDate: checkDate(r.endDate, `dateRanges[${i}].endDate`) };
      if (r.name != null && r.name !== '') {
        const n = String(r.name);
        if (/^(date_range_|RESERVED_)/.test(n)) throw inputError(`A date range name cannot begin with "date_range_" or "RESERVED_" (GA4's own rule) — rename "${n}".`);
        out.name = n;
      }
      return out;
    });
  }
  const cur = { startDate: checkDate(input.startDate || '28daysAgo', 'startDate'), endDate: checkDate(input.endDate || 'today', 'endDate') };
  if (!input.compare) return [cur];
  return [{ ...cur, name: 'current' }, { ...ga4ShiftRange(cur, input.compare, today), name: input.compare === 'previous_year' ? 'previous_year' : 'previous_period' }];
}

/** metricAggregations: `totals:true` is the common case; a multi-range report always asks for TOTAL. */
export function ga4Aggregations(input = {}, rangeCount = 1) {
  const set = new Set();
  if (input.totals === true || input.totals === 'true') set.add('TOTAL');
  for (const a of Array.isArray(input.aggregations) ? input.aggregations : []) {
    const v = String(a).toUpperCase();
    if (!GA4_AGGREGATIONS.includes(v)) throw inputError(`aggregations takes ${GA4_AGGREGATIONS.join(', ')} — "${a}" is not one.`);
    set.add(v);
  }
  if (rangeCount > 1) set.add('TOTAL');
  return [...set];
}

/** orderBys from `orderBy` [{metric|dimension, desc, orderType}] and the older `orderByMetric`/`orderDesc`. */
export function ga4OrderBys(input = {}) {
  const out = [];
  for (const [i, o] of (Array.isArray(input.orderBy) ? input.orderBy : []).entries()) {
    if (!o || typeof o !== 'object' || (!o.metric === !o.dimension)) throw inputError(`orderBy[${i}] needs exactly one of metric or dimension, e.g. {"dimension":"date"} or {"metric":"sessions","desc":true}.`);
    if (o.metric) { out.push({ metric: { metricName: String(o.metric) }, desc: o.desc === true }); continue; }
    const ot = o.orderType ? String(o.orderType).toUpperCase() : null;
    if (ot && !GA4_ORDER_TYPES.includes(ot)) throw inputError(`orderType takes ${GA4_ORDER_TYPES.join(', ')} — "${o.orderType}" is not one.`);
    out.push({ dimension: { dimensionName: String(o.dimension), ...(ot ? { orderType: ot } : {}) }, desc: o.desc === true });
  }
  if (!out.length && input.orderByMetric) out.push({ metric: { metricName: String(input.orderByMetric) }, desc: input.orderDesc !== false });
  return out;
}

/** comparisons[]: {name, dimensionFilter} (filter validated) or a saved {comparison:"comparisons/123"}. */
export function ga4Comparisons(input = {}, compileFilter = ga4FilterExpression) {
  const list = Array.isArray(input.comparisons) ? input.comparisons : [];
  return list.map((c, i) => {
    if (!c || typeof c !== 'object') throw inputError(`comparisons[${i}] must be {name, dimensionFilter} or {comparison: "comparisons/123"}.`);
    if (c.comparison) {
      const r = String(c.comparison);
      if (!/^comparisons\/\d+$/.test(r)) throw inputError(`comparisons[${i}].comparison must be a saved comparison like "comparisons/1234".`);
      return { comparison: r, ...(c.name ? { name: String(c.name) } : {}) };
    }
    if (!c.dimensionFilter) throw inputError(`comparisons[${i}] needs a dimensionFilter (a basic comparison) or a saved comparison id.`);
    if (!c.name) throw inputError(`comparisons[${i}] needs a name — it becomes the value of the "comparison" column.`);
    return { name: String(c.name), dimensionFilter: compileFilter(`comparisons[${i}].dimensionFilter`, c.dimensionFilter) };
  });
}

export function ga4Currency(v) {
  if (v == null || v === '') return null;
  const s = String(v).toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw inputError(`currencyCode is an ISO 4217 code like "USD" or "EUR" — "${v}" is not.`);
  return s;
}

/** Flatten Google's parallel header/value arrays into named objects. */
export function ga4FlattenRows(resp = {}) {
  const dh = (resp.dimensionHeaders || []).map((x) => x.name), mh = (resp.metricHeaders || []).map((x) => x.name);
  return (resp.rows || []).map((r) => {
    const o = {};
    (r.dimensionValues || []).forEach((v, i) => { o[dh[i] || `dim${i}`] = v.value; });
    (r.metricValues || []).forEach((v, i) => { o[mh[i] || `metric${i}`] = v.value; });
    return o;
  });
}

/** Flatten totals/minimums/maximums the same way rows are flattened. An empty totals entry (no data) is dropped. */
export function ga4AggregateRows(resp = {}) {
  const dh = (resp.dimensionHeaders || []).map((x) => x.name), mh = (resp.metricHeaders || []).map((x) => x.name);
  const flat = (rows) => (rows || []).map((r) => {
    const o = {};
    (r.dimensionValues || []).forEach((v, i) => { if (dh[i] === 'dateRange' || dh[i] === 'comparison') o[dh[i]] = v.value; });
    (r.metricValues || []).forEach((v, i) => { o[mh[i] || `metric${i}`] = v.value; });
    return o;
  }).filter((o) => Object.keys(o).length);
  const out = {};
  for (const k of ['totals', 'minimums', 'maximums']) if (resp[k]?.length) out[k] = flat(resp[k]);
  return out;
}

/**
 * Period-over-period change computed from GA4's own totals. Only for exactly two date ranges; `pct` is null when the
 * earlier value is 0 (a change from nothing has no percentage).
 */
export function ga4PeriodChange(totals, ranges, metrics) {
  if (!Array.isArray(totals) || ranges.length !== 2) return null;
  const nameOf = (r, i) => r.name || `date_range_${i}`;
  const whole = (t) => !t.comparison || t.comparison === 'RESERVED_TOTAL';
  const cur = totals.find((t) => t.dateRange === nameOf(ranges[0], 0) && whole(t));
  const prev = totals.find((t) => t.dateRange === nameOf(ranges[1], 1) && whole(t));
  if (!cur || !prev) return null;
  const out = {};
  for (const m of metrics) {
    const a = Number(cur[m]), b = Number(prev[m]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    out[m] = { current: a, previous: b, change: +(a - b).toFixed(4), pct: b === 0 ? null : +(((a - b) / b) * 100).toFixed(2) };
  }
  return out;
}

const TRUNC_WORDS = {
  DATA_TRUNCATION_TYPE_RULES_BASED_MODELS: 'rules-based attribution data starts at a later date',
  DATA_TRUNCATION_TYPE_DATA_DRIVEN_ATTRIBUTION: 'data-driven attribution data starts at a later date',
  DATA_TRUNCATION_TYPE_DV360: 'Display & Video 360 data older than two years is not returned',
  DATA_TRUNCATION_TYPE_CM360: 'Campaign Manager 360 data older than two years is not returned',
  DATA_TRUNCATION_TYPE_ITEM_SCOPED_ECOMMERCE_METRICS: 'the item-scoped ecommerce metrics only have data after a certain date',
  DATA_TRUNCATION_TYPE_EVENT_SCOPED_ECOMMERCE_METRICS: 'the event-scoped ecommerce metrics only have data after a certain date',
  DATA_TRUNCATION_TYPE_DATE_RANGE: 'the date range may not be fully served',
  DATA_TRUNCATION_TYPE_PROPERTY: 'part of the range is older than the property keeps event data',
  DATA_TRUNCATION_TYPE_CONVERSIONS: 'the conversions data is truncated',
  DATA_TRUNCATION_TYPE_GOOGLE_ADS: 'Google Ads data older than 36 months is not returned',
};
export const GA4_TRUNCATION_TYPES = Object.keys(TRUNC_WORDS);

const pctOf = (read, space) => {
  const r = Number(read), s = Number(space);
  return Number.isFinite(r) && Number.isFinite(s) && s > 0 ? Math.round((r / s) * 1000) / 10 : null;
};

/** The completeness verdict for one runReport answer. Absence of a field is Google's own "whole". */
export function ga4ReportHonesty(metadata, dateRanges = []) {
  const m = metadata && typeof metadata === 'object' ? metadata : {};
  const ranges = Array.isArray(dateRanges) ? dateRanges : [];
  const sampling = (Array.isArray(m.samplingMetadatas) ? m.samplingMetadatas : []).map((s, i) => ({
    dateRange: ranges[i] ? (ranges[i].name || `${ranges[i].startDate}..${ranges[i].endDate}`) : `range ${i + 1}`,
    samplesRead: s?.samplesReadCount != null ? Number(s.samplesReadCount) : null,
    samplingSpace: s?.samplingSpaceSize != null ? Number(s.samplingSpaceSize) : null,
    percent: pctOf(s?.samplesReadCount, s?.samplingSpaceSize),
  }));
  const dataTruncation = (Array.isArray(m.dataTruncationReasons) ? m.dataTruncationReasons : []).map((t) => ({
    type: String(t?.dataTruncationType || 'DATA_TRUNCATION_TYPE_UNSPECIFIED'),
    message: t?.dataTruncationMessage ? String(t.dataTruncationMessage) : '',
    beforeDate: t?.dataTruncationDate ? String(t.dataTruncationDate) : null,
    dateRanges: (Array.isArray(t?.dataTruncationDateRanges) ? t.dataTruncationDateRanges : []).map((r) => ({ startDate: r?.startDate || null, endDate: r?.endDate || null })),
  })).filter((t, i, all) => all.findIndex((u) => JSON.stringify(u) === JSON.stringify(t)) === i);
  const restrictedMetrics = (m.schemaRestrictionResponse?.activeMetricRestrictions || [])
    .map((r) => ({ metric: String(r?.metricName || ''), types: (r?.restrictedMetricTypes || []).map(String) })).filter((r) => r.metric);
  const out = {
    sampled: sampling.length > 0,
    ...(sampling.length ? { sampling } : {}),
    otherRowRollup: m.dataLossFromOtherRow === true,
    thresholded: m.subjectToThresholding === true,
    dataTruncated: dataTruncation.length > 0,
    ...(dataTruncation.length ? { dataTruncation } : {}),
    ...(m.emptyReason ? { emptyReason: String(m.emptyReason) } : {}),
    ...(restrictedMetrics.length ? { restrictedMetrics } : {}),
  };
  out.completenessNotes = ga4HonestyNotes(out);
  return out;
}

/** The sentences a reader must hear, one per thing Google said. Empty when Google reported the data whole. */
export function ga4HonestyNotes(h = {}) {
  const notes = [];
  if (h.sampled) notes.push(`SAMPLED: GA4 estimated these numbers from part of the data (${(h.sampling || []).map((s) => `${s.dateRange}: ${s.percent == null ? 'share not reported' : `${s.percent}% of events read`}`).join('; ')}). Say they are estimates when reporting them.`);
  if (h.dataTruncated) notes.push(`TRUNCATED BY GA4: ${(h.dataTruncation || []).map((t) => `${t.message || TRUNC_WORDS[t.type] || t.type}${t.beforeDate ? ` (data before ${t.beforeDate} is missing)` : ''}${t.dateRanges.length ? ` (affected: ${t.dateRanges.map((r) => `${r.startDate} to ${r.endDate}`).join(', ')})` : ''}`).join('; ')}. Totals for the affected dates are incomplete.`);
  if (h.otherRowRollup) notes.push('ROLLED UP: GA4 grouped some low-volume rows into a single "(other)" row because the report had too many distinct values. The totals are complete; the per-row breakdown is not.');
  if (h.thresholded) notes.push('THRESHOLDED: GA4 may have withheld rows with too few users to protect privacy (usually when Google signals or demographics are involved). Small rows can be missing.');
  if (h.restrictedMetrics?.length) notes.push(`RESTRICTED: this login is not allowed to see ${h.restrictedMetrics.map((r) => r.metric).join(', ')} (${[...new Set(h.restrictedMetrics.flatMap((r) => r.types))].join(', ')}), so those values are not real numbers.`);
  if (h.emptyReason) notes.push(`EMPTY: GA4 says ${h.emptyReason}.`);
  return notes;
}

export const GA4_FILTER_MEMBERS = ['andGroup', 'orGroup', 'notExpression', 'filter'];
const FILTER_EXAMPLE = '{"filter":{"fieldName":"sessionSource","stringFilter":{"matchType":"EXACT","value":"google"}}}';

/** Validate ONE FilterExpression at the top level and hand it back unchanged (undefined when absent). */
export function ga4FilterExpression(paramName, value) {
  if (value == null || value === '') return undefined;
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw inputError(`${paramName} must be a GA4 FilterExpression object, and the string given is not valid JSON. Example: ${FILTER_EXAMPLE}`); }
  }
  if (typeof v !== 'object' || Array.isArray(v)) throw inputError(`${paramName} must be a GA4 FilterExpression OBJECT (not an array or a bare value). Example: ${FILTER_EXAMPLE}`);
  const keys = Object.keys(v).filter((k) => v[k] !== undefined);
  const known = keys.filter((k) => GA4_FILTER_MEMBERS.includes(k));
  const unknown = keys.filter((k) => !GA4_FILTER_MEMBERS.includes(k));
  if (unknown.length) throw inputError(`${paramName} has ${unknown.length === 1 ? 'an unrecognised key' : 'unrecognised keys'} (${unknown.join(', ')}). A GA4 FilterExpression is exactly one of ${GA4_FILTER_MEMBERS.join(' | ')}. Example: ${FILTER_EXAMPLE}`);
  if (known.length !== 1) {
    throw inputError(known.length === 0
      ? `${paramName} is empty. A GA4 FilterExpression is exactly one of ${GA4_FILTER_MEMBERS.join(' | ')}. Example: ${FILTER_EXAMPLE}`
      : `${paramName} sets ${known.length} of ${GA4_FILTER_MEMBERS.join(' / ')} (${known.join(', ')}). It is a oneof — Google accepts exactly one, and sending two silently drops one. Wrap them in {"andGroup":{"expressions":[…]}} instead.`);
  }
  return v;
}

export const GA4_METRIC_UNITS = ['STANDARD', 'CURRENCY', 'FEET', 'METERS', 'KILOMETERS', 'MILES', 'MILLISECONDS', 'SECONDS', 'MINUTES', 'HOURS'];
export const GA4_METRIC_SCOPES = ['EVENT'];
export const GA4_RESTRICTED_METRIC_TYPES = ['COST_DATA', 'REVENUE_DATA'];
export const GA4_CUSTOM_METRIC_CAP = 50;
export const GA4_CUSTOM_METRIC_CAP_360 = 125;
export const GA4_COMPATIBILITY = ['COMPATIBILITY_UNSPECIFIED', 'COMPATIBLE', 'INCOMPATIBLE'];

export function ga4MeasurementUnit(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) throw inputError(`measurementUnit is required — one of: ${GA4_METRIC_UNITS.join(', ')}. Use STANDARD for a count, CURRENCY for money, SECONDS/MINUTES/HOURS for durations.`);
  if (!GA4_METRIC_UNITS.includes(s)) throw inputError(`Unknown GA4 measurementUnit "${v}". Google publishes: ${GA4_METRIC_UNITS.join(', ')}.`);
  return s;
}
export function ga4MetricScope(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return 'EVENT';
  if (!GA4_METRIC_SCOPES.includes(s)) throw inputError(`GA4 custom METRICS are event-scoped only — "${v}" is not a metric scope. (Custom DIMENSIONS take EVENT | USER | ITEM; metrics take EVENT only.)`);
  return s;
}
/** Required with CURRENCY, refused without it — Google's 400 for either names neither field. */
export function ga4RestrictedMetricTypes(v, measurementUnit) {
  const list = [].concat(v ?? []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
  const bad = list.filter((x) => !GA4_RESTRICTED_METRIC_TYPES.includes(x));
  if (bad.length) throw inputError(`Unknown GA4 restrictedMetricType ${bad.map((b) => `"${b}"`).join(', ')}. Google publishes: ${GA4_RESTRICTED_METRIC_TYPES.join(', ')}.`);
  if (measurementUnit === 'CURRENCY' && !list.length) throw inputError('measurementUnit CURRENCY REQUIRES restrictedMetricType. Pass ["REVENUE_DATA"] for money coming in, or ["COST_DATA"] for money going out.');
  if (measurementUnit !== 'CURRENCY' && list.length) throw inputError(`restrictedMetricType is only accepted on a CURRENCY metric. This one is ${measurementUnit}.`);
  return list;
}
export function ga4MetricParameterName(v) {
  const s = String(v ?? '').trim();
  if (!s) throw inputError('parameterName is required — the event parameter GA4 already collects (e.g. "order_value").');
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(s)) throw inputError(`parameterName "${s}" is not a legal GA4 event parameter name: alphanumeric and underscore only, starting with a letter.`);
  if (s.length > 40) throw inputError(`parameterName "${s}" is ${s.length} characters and Google caps an event-scoped custom metric's at 40.`);
  return s;
}
export function ga4CompatibilityFilter(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return undefined;
  if (!GA4_COMPATIBILITY.includes(s)) throw inputError(`Unknown compatibilityFilter "${v}". Google publishes: ${GA4_COMPATIBILITY.join(', ')}.`);
  return s;
}
/** The answer is the INCOMPATIBLE list. UNSPECIFIED is not a pass; an empty evaluation is not a pass either. */
export function ga4CompatibilitySummary(d) {
  const dims = (d?.dimensionCompatibilities || []).map((x) => ({ apiName: x?.dimensionMetadata?.apiName || '', uiName: x?.dimensionMetadata?.uiName || '', compatibility: x?.compatibility || 'COMPATIBILITY_UNSPECIFIED', kind: 'dimension' }));
  const mets = (d?.metricCompatibilities || []).map((x) => ({ apiName: x?.metricMetadata?.apiName || '', uiName: x?.metricMetadata?.uiName || '', compatibility: x?.compatibility || 'COMPATIBILITY_UNSPECIFIED', kind: 'metric' }));
  const all = [...dims, ...mets];
  const incompatible = all.filter((x) => x.compatibility === 'INCOMPATIBLE');
  const unspecified = all.filter((x) => x.compatibility === 'COMPATIBILITY_UNSPECIFIED');
  return {
    dimensions: dims, metrics: mets, incompatible,
    compatible: all.length > 0 && incompatible.length === 0 && unspecified.length === 0,
    checked: all.length,
    ...(all.length ? {} : { note: 'Google returned no compatibility rows at all — that is NOT a pass. Nothing was evaluated (usually an empty dimensions AND metrics list).' }),
    ...(unspecified.length ? { warning: `Google returned COMPATIBILITY_UNSPECIFIED for ${unspecified.map((u) => u.apiName).join(', ')} — treat as unknown, not compatible.` } : {}),
  };
}

/** A GA4 property id: numeric only. A "G-" measurement id is refused by name. */
export function ga4PropertyId(v) {
  const id = String(v || '').trim().replace(/^properties\//, '');
  if (/^G-/i.test(id)) throw inputError(`"${id}" is a Measurement ID, not a Property ID — the Analytics API only accepts the numeric property id (e.g. 123456789).`);
  if (!/^\d+$/.test(id)) throw inputError(`"${id}" is not a GA4 property id. It must be numeric (e.g. 123456789).`);
  return id;
}

/**
 * @param {{accessToken?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, retry?: object}} config
 */
export function createGa4Client(config = {}) {
  const host = config.dataHost || 'https://analyticsdata.googleapis.com';
  async function call(path, body, method) {
    const tok = await resolveCredential(config, 'google_analytics');
    if (!tok) throw notConnected('google_analytics', 'No Google Analytics access token — pass `accessToken` (an OAuth token with analytics.readonly).');
    const versioned = /^v1(alpha|beta)\//.test(path) ? path : `v1beta/${path}`;
    const verb = method || (body ? 'post' : 'get');
    const send = (timeoutMs) => httpRequest({ fetch: config.fetch, method: verb, url: `${host}/${versioned}`, headers: { authorization: `Bearer ${tok}` }, json: body || undefined, timeoutMs });
    let r;
    if (ga4IsRead(verb, versioned)) r = await readRetried(send, { attempts: GA4_READ_ATTEMPTS, baseMs: GA4_READ_BASE_MS, attemptMs: GA4_READ_ATTEMPT_MS, budgetMs: GA4_READ_BUDGET_MS, outage: ga4OutageError, ...(config.retry || {}) });
    else {
      try { r = await send(GA4_WRITE_TIMEOUT_MS); } catch (e) { if (isTransient(e)) throw ga4WriteNoAnswerError(); throw e; }
    }
    if (r.status >= 400) {
      const g = (r.data && r.data.error) || {};
      if (r.status === 403) throw new AnalyticsError(`Google Analytics refused this property: ${g.message || 'no access'}. The connected Google account needs at least Viewer on it — check GA4 ▸ Admin ▸ Property access management.`, { status: 403, kind: 'forbidden' });
      if (r.status === 401) throw new AnalyticsError(`Google Analytics rejected the access token: ${g.message || 'unauthenticated'}. Refresh or reconnect the Google login.`, { status: 401, kind: 'auth', connector: 'google_analytics' });
      if (r.status === 429) throw new AnalyticsError(`Google Analytics quota reached for this property: ${g.message || 'resource exhausted'}. This is the property's token quota, not a broken connection.`, { status: 429, kind: 'throttled' });
      throw new AnalyticsError(`Google Analytics: ${g.message || 'request failed'}`, { status: r.status, kind: r.status < 500 ? 'badrequest' : 'vendor' });
    }
    return r.data;
  }

  /** runReport with filters, comparisons, totals, period change, sort, paging and the completeness verdict. */
  async function runReport(input = {}) {
    const property = ga4PropertyId(input.property || input.propertyId);
    const metrics = (Array.isArray(input.metrics) && input.metrics.length ? input.metrics : ['activeUsers', 'sessions', 'screenPageViews']).map((n) => ({ name: String(n) }));
    const dimensions = (Array.isArray(input.dimensions) ? input.dimensions : []).map((n) => ({ name: String(n) }));
    const dimensionFilter = ga4FilterExpression('dimensionFilter', input.dimensionFilter);
    const metricFilter = ga4FilterExpression('metricFilter', input.metricFilter);
    const dateRanges = ga4DateRanges(input, input.today || new Date());
    const metricAggregations = ga4Aggregations(input, dateRanges.length);
    const orderBys = ga4OrderBys(input);
    const comparisons = ga4Comparisons(input, ga4FilterExpression);
    const currencyCode = ga4Currency(input.currencyCode);
    const offset = Math.max(0, Math.floor(Number(input.offset) || 0));
    const d = await call(`properties/${property}:runReport`, {
      dateRanges, metrics, ...(dimensions.length ? { dimensions } : {}),
      ...(metricAggregations.length ? { metricAggregations } : {}), ...(comparisons.length ? { comparisons } : {}),
      ...(input.keepEmptyRows === true ? { keepEmptyRows: true } : {}), ...(currencyCode ? { currencyCode } : {}),
      ...(dimensionFilter ? { dimensionFilter } : {}), ...(metricFilter ? { metricFilter } : {}),
      limit: Math.min(Math.max(Number(input.limit) || 50, 1), GA4_MAX_ROWS),
      ...(offset > 0 ? { offset: String(offset) } : {}),
      ...(orderBys.length ? { orderBys } : {}),
    });
    const rows = ga4FlattenRows(d);
    const dh = (d.dimensionHeaders || []).map((x) => x.name), mh = (d.metricHeaders || []).map((x) => x.name);
    const total = Number(d.rowCount || rows.length);
    const truncated = offset + rows.length < total;
    const agg = ga4AggregateRows(d);
    const change = ga4PeriodChange(agg.totals, dateRanges, mh);
    return {
      property, rows, dateRanges, ...agg, ...(change ? { change } : {}),
      ...(comparisons.length ? { comparisons: comparisons.map((c) => c.name || c.comparison) } : {}),
      ...(d.metadata?.currencyCode ? { currencyCode: d.metadata.currencyCode } : {}), ...(d.metadata?.timeZone ? { timeZone: d.metadata.timeZone } : {}),
      rowCount: total, returned: rows.length, offset, truncated, ...(truncated ? { nextOffset: offset + rows.length } : {}),
      dimensions: dh, metrics: mh,
      filtered: !!(dimensionFilter || metricFilter),
      ...(dimensionFilter ? { dimensionFilter } : {}), ...(metricFilter ? { metricFilter } : {}),
      ...ga4ReportHonesty(d.metadata, dateRanges),
    };
  }

  /** Who is on the site now. Realtime accepts activeUsers / screenPageViews but NOT sessions. */
  async function runRealtimeReport(input = {}) {
    const property = ga4PropertyId(input.property || input.propertyId);
    const d = await call(`properties/${property}:runRealtimeReport`, {
      metrics: (Array.isArray(input.metrics) && input.metrics.length ? input.metrics : ['activeUsers']).map((n) => ({ name: String(n) })),
      ...(Array.isArray(input.dimensions) && input.dimensions.length ? { dimensions: input.dimensions.map((n) => ({ name: String(n) })) } : {}),
      limit: Math.min(Math.max(Number(input.limit) || 50, 1), 1000),
    });
    const rows = ga4FlattenRows(d);
    const au = rows[0]?.activeUsers;
    return { property, rows, activeUsers: au == null ? (rows.length ? null : 0) : Number(au) };
  }

  /** Free pre-flight: can these fields appear in ONE report together? */
  async function checkCompatibility(input = {}) {
    const property = ga4PropertyId(input.property || input.propertyId);
    const metrics = (Array.isArray(input.metrics) && input.metrics.length ? input.metrics : ['activeUsers', 'sessions', 'screenPageViews']).map((n) => ({ name: String(n) }));
    const dimensions = (Array.isArray(input.dimensions) ? input.dimensions : []).map((n) => ({ name: String(n) }));
    const dimensionFilter = ga4FilterExpression('dimensionFilter', input.dimensionFilter);
    const metricFilter = ga4FilterExpression('metricFilter', input.metricFilter);
    const compatibilityFilter = ga4CompatibilityFilter(input.compatibilityFilter);
    const d = await call(`properties/${property}:checkCompatibility`, {
      metrics, ...(dimensions.length ? { dimensions } : {}),
      ...(dimensionFilter ? { dimensionFilter } : {}), ...(metricFilter ? { metricFilter } : {}),
      ...(compatibilityFilter ? { compatibilityFilter } : {}),
    });
    return { property, ...ga4CompatibilitySummary(d), ...(compatibilityFilter ? { compatibilityFilter } : {}) };
  }

  return { call, runReport, runRealtimeReport, checkCompatibility };
}
