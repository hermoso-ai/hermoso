
import { resolveCredential, notConnected, queryString } from '../http.js';
import { paCall, paError, paBaseUrl, paEmptyNote, paSettle, basicAuth } from './product-analytics.js';

export const MIXPANEL_TZ_NOTE = 'Dates are YYYY-MM-DD and BOTH ENDS ARE INCLUSIVE. Mixpanel resolves them in the PROJECT\'s timezone (UTC unless the project owner changed it), so a one-day window can straddle a different 24 hours than you expect.';
export const MIXPANEL_MAINTENANCE = {
  segmentation: 'The Segmentation Query API is in maintenance mode — Mixpanel recommends building an Insights report in-app and reading it with the Insights Query API. It still answers today.',
  funnels: 'The Funnels Query API is in maintenance mode — Mixpanel recommends building a Funnels report in-app and reading it with the Insights Query API. It still answers today.',
};
export const MIXPANEL_LIMIT_CEILING = 1000;
export const MIXPANEL_EVENT_ENDPOINTS = {
  vocabulary: { path: 'events/names', window: 'the last 31 days' },
  today: { path: 'events/top', window: 'today only, versus yesterday' },
  properties: { path: 'events/properties/top', window: 'all time' },
};
export const MIXPANEL_UNITS = {
  retention: ['day', 'week', 'month'],
  segmentation: ['minute', 'hour', 'day', 'month'],
  funnelBucket: ['day', 'week', 'month'],
  funnelLength: ['second', 'minute', 'hour', 'day'],
};
/** Mixpanel units are singular; a trailing "s" is forgiven. Anything else is refused by name. */
export function mixpanelUnit(kind, v) {
  const allowed = MIXPANEL_UNITS[kind] || [];
  const raw = String(v ?? '').trim().toLowerCase();
  if (!raw) return null;
  const one = raw.endsWith('s') && allowed.includes(raw.slice(0, -1)) ? raw.slice(0, -1) : raw;
  if (!allowed.includes(one)) throw paError(400, `"${v}" is not a Mixpanel ${kind} unit. Mixpanel accepts: ${allowed.join(', ')} (singular).`, { kind: 'input' });
  return one;
}
export function mixpanelDate(v, fallbackDaysAgo, now = Date.now()) {
  const s = String(v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = s ? new Date(s) : new Date(now - (fallbackDaysAgo || 0) * 864e5);
  if (Number.isNaN(d.getTime())) throw paError(400, `"${v}" is not a date. Mixpanel takes YYYY-MM-DD.`, { kind: 'input' });
  return d.toISOString().slice(0, 10);
}
const LENGTH_SECONDS = { second: 1, minute: 60, hour: 3600, day: 86400 };
export const MIXPANEL_FUNNEL_MAX_DAYS = 90;
/** The conversion window is bounded at 90 DAYS (in its own unit), and an over-long one is REFUSED, never trimmed. */
export function mixpanelFunnelWindow(length, lengthUnit) {
  const unit = mixpanelUnit('funnelLength', lengthUnit) || (length == null ? null : 'day');
  if (length == null || String(length).trim() === '') return {};
  const n = Number(length);
  if (!Number.isFinite(n) || n <= 0) throw paError(400, `"${length}" is not a funnel conversion window. Pass a positive number of ${unit}s.`, { kind: 'input' });
  const maxForUnit = Math.floor((MIXPANEL_FUNNEL_MAX_DAYS * 86400) / LENGTH_SECONDS[unit]);
  if (n > maxForUnit) throw paError(400, `A Mixpanel funnel conversion window may not exceed ${MIXPANEL_FUNNEL_MAX_DAYS} days, and ${n} ${unit}${n === 1 ? '' : 's'} is longer than that. The maximum in ${unit}s is ${maxForUnit}.`, { kind: 'input' });
  return { length: n, length_unit: unit };
}
/** Birth retention (the default) REQUIRES born_event; refused for free rather than spending one of 60 hourly queries. */
export function mixpanelRetentionGuard({ retentionType, bornEvent } = {}) {
  const type = String(retentionType || 'birth').trim().toLowerCase();
  if (type !== 'birth' && type !== 'compounded') throw paError(400, `"${retentionType}" is not a Mixpanel retention type. Use "birth" or "compounded".`, { kind: 'input' });
  if (type === 'birth' && !String(bornEvent || '').trim()) throw paError(400, 'Mixpanel requires bornEvent for BIRTH retention, and birth is the default. Pass bornEvent (the first event that puts someone in the cohort), or retentionType "compounded", which needs none.', { kind: 'input' });
  return type;
}
/** `interval` and `unit` are ALTERNATIVES on retention — Mixpanel answers the pair with HTTP 500. */
export function mixpanelRetentionBuckets({ interval, unit } = {}) {
  const hasInterval = interval != null && String(interval).trim() !== '';
  const hasUnit = !!String(unit ?? '').trim();
  if (hasInterval && hasUnit) throw paError(400, `Mixpanel cannot take both interval and unit on a retention query (it answers HTTP 500 to the pair). Pass unit "${String(unit).trim()}" alone, or interval ${interval} alone; intervalCount works with either.`, { kind: 'input' });
  return { hasInterval, hasUnit };
}
/** A data-free window can arrive as a populated container of zeroes: judge the NUMBERS, not the container. */
export function mixpanelEmpty(value) {
  const nums = [];
  const walk = (v, depth) => {
    if (depth > 8 || nums.length > 5000) return;
    if (typeof v === 'number') { nums.push(v); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(value, 0);
  return !nums.length || nums.every((n) => Number(n) === 0);
}
/** A funnel carries structural integers (steps, worst) that stay non-zero when nobody entered: judge starting_amount. */
export function mixpanelFunnelEmpty(data) {
  const rows = Object.values(data || {});
  return !rows.length || rows.every((r) => Number(r?.analysis?.starting_amount || 0) === 0);
}
/** /engage: a page past the first needs the session_id from the previous page. */
export function mixpanelEngagePage({ page, sessionId } = {}) {
  if (page === undefined || page === null || page === '') return {};
  const n = Math.floor(Number(page));
  if (!Number.isFinite(n) || n < 0) throw paError(400, `page "${page}" is not a page number. Mixpanel pages start at ZERO.`, { kind: 'input' });
  const sid = String(sessionId ?? '').trim();
  if (n > 0 && !sid) throw paError(400, 'Mixpanel requires the `sessionId` from the PREVIOUS page whenever page is above 0. Call once with no page, then pass back the sessionId with page 1.', { kind: 'input' });
  return { page: n, ...(sid ? { session_id: sid } : {}) };
}
/** One profile page; says how to ask for the next one. Deliberately not a loop. */
export function mixpanelEngageMore(d) {
  const size = Number(d?.page_size), page = Number(d?.page);
  const got = Array.isArray(d?.results) ? d.results.length : 0;
  const hasMore = Number.isFinite(size) && size > 0 && got >= size;
  if (!hasMore) return { hasMore: false };
  const p = Number.isFinite(page) ? page : 0;
  return { hasMore: true, nextPage: p + 1, sessionId: d?.session_id || '', pageNote: `More profiles exist. Ask for ONE more page with page ${p + 1} and sessionId "${d?.session_id || ''}". Each page spends one of 60 hourly queries.` };
}
const mpLimit = (v, ceiling = MIXPANEL_LIMIT_CEILING) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, ceiling) : undefined; };

/**
 * @param {{serviceAccount?: string, projectId: string|number, workspaceId?: string|number, region?: 'us'|'eu'|'in', credentialStore?: any, account?: string, fetch?: typeof fetch}} config
 *   `serviceAccount` is "username:secret".
 */
export function createMixpanelClient(config = {}) {
  const base = (config.host || paBaseUrl('mixpanel', config.region)).replace(/\/+$/, '');
  async function ctx() {
    const token = config.serviceAccount || await resolveCredential(config, 'mixpanel', 'serviceAccount');
    if (!token) throw notConnected('mixpanel', 'No Mixpanel service account — pass `serviceAccount` as "username:secret".');
    const pid = String(config.projectId ?? '').trim();
    if (!pid) throw paError(400, 'Pass `projectId` — Mixpanel requires project_id on every service-account request.', { kind: 'input' });
    const wid = String(config.workspaceId ?? '').trim();
    const [user] = String(token).split(':');
    return { token, pid, wid, secrets: [token, user], scope: { project_id: pid, ...(wid ? { workspace_id: wid } : {}) } };
  }
  const meta = (c) => ({ project: c.pid, ...(c.wid ? { workspace: c.wid } : {}) });
  async function get(path, params = {}) {
    const c = await ctx();
    const data = await paCall('mixpanel', 'GET', `${base}/query/${path}`, { fetch: config.fetch, headers: { authorization: basicAuth(c.token) }, secrets: c.secrets, query: { ...c.scope, ...params } });
    return { data, ...meta(c) };
  }
  async function post(path, body = {}) {
    const c = await ctx();
    const data = await paCall('mixpanel', 'POST', `${base}/query/${path}`, { fetch: config.fetch, headers: { authorization: basicAuth(c.token), 'content-type': 'application/x-www-form-urlencoded' }, secrets: c.secrets, query: c.scope, body: queryString(body) });
    return { data, ...meta(c) };
  }

  /** A saved Insights report by bookmark id (from the report's URL; Mixpanel publishes no list). */
  async function insights(input = {}) {
    const id = String(input.bookmarkId || '').trim();
    if (!id) throw paError(400, 'Pass bookmarkId — the id of a saved Mixpanel report, from its URL (the part after "report-").', { kind: 'input' });
    const { data, ...m } = await get('insights', { bookmark_id: id });
    const series = data?.series || data?.data?.series || null;
    return { ...m, bookmarkId: id, series, headers: data?.headers || null, computedAt: data?.computed_at || null,
      dateRange: data?.date_range || data?.data?.date_range || null, timezone: MIXPANEL_TZ_NOTE,
      ...(mixpanelEmpty(series) ? { note: paEmptyNote('mixpanel', 'data for that saved report in its configured window') } : {}) };
  }

  async function retention(input = {}) {
    const retentionType = mixpanelRetentionGuard(input);
    mixpanelRetentionBuckets(input);
    const params = {
      from_date: mixpanelDate(input.fromDate, 30), to_date: mixpanelDate(input.toDate, 0), retention_type: retentionType,
      ...(input.bornEvent ? { born_event: String(input.bornEvent) } : {}), ...(input.event ? { event: String(input.event) } : {}),
      ...(input.unit ? { unit: mixpanelUnit('retention', input.unit) } : {}),
      ...(input.interval ? { interval: Number(input.interval) } : {}), ...(input.intervalCount ? { interval_count: Number(input.intervalCount) } : {}),
      ...(input.bornWhere ? { born_where: String(input.bornWhere) } : {}), ...(input.where ? { where: String(input.where) } : {}),
      ...(input.on ? { on: String(input.on) } : {}), ...(mpLimit(input.limit) ? { limit: mpLimit(input.limit) } : {}),
    };
    const { data, ...m } = await get('retention', params);
    const cohorts = Object.entries(data || {}).map(([date, v]) => ({ date, first: v?.first ?? null, counts: v?.counts || [] }));
    return { ...m, retentionType, cohorts, count: cohorts.length, from: params.from_date, to: params.to_date, timezone: MIXPANEL_TZ_NOTE,
      ...(mixpanelEmpty(data) ? { note: paEmptyNote('mixpanel', 'retention cohorts in that window') } : {}) };
  }

  async function segmentation(input = {}) {
    const ev = String(input.event || '').trim();
    if (!ev) throw paError(400, 'Pass a single event name — /segmentation takes ONE event.', { kind: 'input' });
    const { data, ...m } = await get('segmentation', {
      event: ev, from_date: mixpanelDate(input.fromDate, 30), to_date: mixpanelDate(input.toDate, 0),
      ...(input.on ? { on: String(input.on) } : {}), ...(input.where ? { where: String(input.where) } : {}),
      ...(input.unit ? { unit: mixpanelUnit('segmentation', input.unit) } : {}), ...(input.type ? { type: String(input.type) } : {}),
      ...(input.interval ? { interval: Number(input.interval) } : {}), ...(mpLimit(input.limit, 10000) ? { limit: mpLimit(input.limit, 10000) } : {}),
    });
    const values = data?.data?.values || {};
    return { ...m, event: ev, series: data?.data?.series || [], values, maintenance: MIXPANEL_MAINTENANCE.segmentation, timezone: MIXPANEL_TZ_NOTE,
      ...(mixpanelEmpty(values) ? { note: paEmptyNote('mixpanel', `data for "${ev}" in that window`) } : {}) };
  }

  async function funnels(input = {}) {
    const id = String(input.funnelId || '').trim();
    if (!id) {
      const { data, ...m } = await get('funnels/list', {});
      const list = (Array.isArray(data) ? data : data?.data || []).map((f) => ({ funnelId: String(f.funnel_id ?? f.id ?? ''), name: f.name || '' }));
      return { ...m, funnels: list, count: list.length, maintenance: MIXPANEL_MAINTENANCE.funnels, ...(list.length ? {} : { note: paEmptyNote('mixpanel', 'saved funnels') }) };
    }
    const { data, ...m } = await get('funnels', {
      funnel_id: id, from_date: mixpanelDate(input.fromDate, 30), to_date: mixpanelDate(input.toDate, 0),
      ...mixpanelFunnelWindow(input.length, input.lengthUnit),
      ...(input.unit ? { unit: mixpanelUnit('funnelBucket', input.unit) } : {}), ...(input.interval ? { interval: Number(input.interval) } : {}),
      ...(input.on ? { on: String(input.on) } : {}), ...(input.where ? { where: String(input.where) } : {}),
    });
    const steps = data?.data || {};
    return { ...m, funnelId: id, data: steps, meta: data?.meta || null, maintenance: MIXPANEL_MAINTENANCE.funnels, timezone: MIXPANEL_TZ_NOTE,
      ...(mixpanelFunnelEmpty(steps) ? { note: paEmptyNote('mixpanel', 'funnel data in that window') } : {}) };
  }

  /** The event vocabulary (31 days), today's top events (opt-in), or one event's properties. */
  async function events(input = {}) {
    const ev = String(input.event || '').trim();
    if (ev) {
      const P = MIXPANEL_EVENT_ENDPOINTS.properties;
      const r = await paSettle('Mixpanel event properties', get(P.path, { event: ev, ...(mpLimit(input.limit) ? { limit: mpLimit(input.limit) } : {}) }));
      if (!r.ok) throw r.error;
      const properties = Object.entries(r.value.data || {}).map(([name, v]) => ({ name, count: v?.count ?? null }));
      return { project: r.value.project, ...(r.value.workspace ? { workspace: r.value.workspace } : {}), event: ev, window: P.window, properties, count: properties.length,
        ...(properties.length ? {} : { note: paEmptyNote('mixpanel', `properties on "${ev}"`) }) };
    }
    const E = String(input.window || '').trim().toLowerCase() === 'today' ? MIXPANEL_EVENT_ENDPOINTS.today : MIXPANEL_EVENT_ENDPOINTS.vocabulary;
    const { data, ...m } = await get(E.path, { type: String(input.type || 'general'), ...(mpLimit(input.limit) ? { limit: mpLimit(input.limit) } : {}) });
    const rows = Array.isArray(data) ? data : (data?.events || []);
    const list = rows.map((e) => (typeof e === 'string' ? { event: e, amount: null, percentChange: null } : { event: e.event || e.name || '', amount: e.amount ?? null, percentChange: e.percent_change ?? null }));
    return { ...m, window: E.window, events: list, count: list.length, ...(list.length ? {} : { note: paEmptyNote('mixpanel', `events in ${E.window}`) }) };
  }

  async function cohorts() {
    const { data, ...m } = await post('cohorts/list', {});
    const rows = Array.isArray(data) ? data : (data?.results || []);
    const list = rows.map((c) => ({ id: c.id ?? null, name: c.name || '', count: c.count ?? null, description: c.description || '' }));
    return { ...m, cohorts: list, count: list.length, ...(list.length ? {} : { note: paEmptyNote('mixpanel', 'cohorts') }) };
  }

  async function profiles(input = {}) {
    const cohort = input.cohortId != null && String(input.cohortId).trim() !== '' ? Number(input.cohortId) : null;
    if (cohort != null && (!Number.isInteger(cohort) || cohort <= 0)) throw paError(400, `cohortId "${input.cohortId}" is not a Mixpanel cohort id (a positive integer).`, { kind: 'input' });
    const body = { ...(cohort ? { filter_by_cohort: JSON.stringify({ id: cohort }) } : {}), ...(input.where ? { where: String(input.where) } : {}),
      ...(input.outputProperties ? { output_properties: JSON.stringify([].concat(input.outputProperties).map(String)) } : {}), ...mixpanelEngagePage(input) };
    const { data, ...m } = await post('engage', body);
    const list = (data?.results || []).map((p) => ({ distinctId: p.$distinct_id ?? null, properties: p.$properties || {} }));
    return { ...m, profiles: list, count: list.length, total: data?.total ?? null, ...mixpanelEngageMore(data), ...(list.length ? {} : { note: paEmptyNote('mixpanel', 'profiles matching that') }) };
  }

  return { get, post, insights, retention, segmentation, funnels, events, cohorts, profiles };
}
