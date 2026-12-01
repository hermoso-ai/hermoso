
import { hooks } from '@hermoso/core';
import { resolveCredential, notConnected } from '../http.js';
import { paCall, paError, paBaseUrl, paEmptyNote } from './product-analytics.js';

export const POSTHOG_REQUIRED_SCOPES = ['query:read', 'insight:read', 'session_recording:read', 'person:read', 'project:read', 'organization:read', 'user:read', 'annotation:read', 'annotation:write'];

export const PA_HOGQL_ROW_CAP = 1000;
const OFFSET_RE = /(^|[\s(,])OFFSET\s+\d/i;
export function hogqlBound(query, cap = PA_HOGQL_ROW_CAP) {
  const q = String(query || '').trim().replace(/;\s*$/, '');
  if (!q) throw paError(400, 'Pass a HogQL query.', { kind: 'input' });
  if (OFFSET_RE.test(q)) throw paError(400, 'PostHog rejects OFFSET pagination for programmatic requests. Use keyset pagination instead — add a WHERE on the sorted column, e.g. `WHERE timestamp < {last seen timestamp}` for events or `WHERE id < {last id}` for persons.', { kind: 'input' });
  const ceiling = Math.max(1, Math.min(Number(cap) || PA_HOGQL_ROW_CAP, PA_HOGQL_ROW_CAP));
  const m = q.match(/\bLIMIT\s+(\d+)\s*$/i);
  if (m) {
    const asked = Number(m[1]);
    if (asked <= ceiling) return { query: q, limit: asked, capped: false };
    return { query: q.replace(/\bLIMIT\s+\d+\s*$/i, `LIMIT ${ceiling}`), limit: ceiling, capped: true };
  }
  return { query: `${q}\nLIMIT ${ceiling}`, limit: ceiling, capped: false };
}

/** `refresh:false` (typed or a query-string "false"/"0") → serve the cache; anything else → `blocking` (needed for a result). */
export function posthogRefreshMode(refresh) {
  if (refresh === false) return 'force_cache';
  const s = String(refresh ?? '').trim().toLowerCase();
  return (s === 'false' || s === '0' || s === 'no' || s === 'off') ? 'force_cache' : 'blocking';
}

export const POSTHOG_ANNOTATION_SCOPES = ['project', 'organization', 'dashboard', 'dashboard_item'];
export const POSTHOG_ANNOTATION_CONTENT_MAX = 8192;
export const POSTHOG_CREATION_TYPES = ['USR', 'GIT'];
export function posthogAnnotationScope(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return 'project';
  if (s === 'recording') throw paError(400, `PostHog's \`recording\` annotation scope is DEPRECATED and rejected by PostHog. Use one of: ${POSTHOG_ANNOTATION_SCOPES.join(', ')}.`, { kind: 'input' });
  if (!POSTHOG_ANNOTATION_SCOPES.includes(s)) throw paError(400, `Unknown PostHog annotation scope "${v}". PostHog publishes: ${POSTHOG_ANNOTATION_SCOPES.join(', ')}.`, { kind: 'input' });
  return s;
}
export function posthogCreationType(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return undefined;
  if (!POSTHOG_CREATION_TYPES.includes(s)) throw paError(400, `Unknown PostHog annotation creation_type "${v}". PostHog publishes exactly two: USR and GIT.`, { kind: 'input' });
  return s;
}
export function posthogDateMarker(v, now = () => new Date()) {
  const s = String(v ?? '').trim();
  if (!s) return now().toISOString();
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw paError(400, `dateMarker "${v}" is not a timestamp. PostHog wants an ISO 8601 timestamp.`, { kind: 'input' });
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00Z` : s;
}
export function posthogAnnotationContent(v) {
  const s = String(v ?? '').trim();
  if (!s) throw paError(400, 'content is required — it is the text shown on the chart.', { kind: 'input' });
  if (s.length > POSTHOG_ANNOTATION_CONTENT_MAX) throw paError(400, `content is ${s.length} characters and PostHog caps it at ${POSTHOG_ANNOTATION_CONTENT_MAX}.`, { kind: 'input' });
  return s;
}

/**
 * @param {{apiKey?: string, projectId: string|number, region?: 'us'|'eu', host?: string, credentialStore?: any, account?: string, fetch?: typeof fetch, queryName?: string}} config
 */
export function createPosthogClient(config = {}) {
  const base = (config.host || paBaseUrl('posthog', config.region)).replace(/\/+$/, '');
  async function ctx() {
    const token = config.apiKey || await resolveCredential(config, 'posthog', 'apiKey');
    if (!token) throw notConnected('posthog', 'No PostHog personal API key — pass `apiKey`.');
    const pid = String(config.projectId ?? '').trim();
    if (!pid) throw paError(400, 'Pass `projectId` — PostHog has no documented default project that can safely be assumed.', { kind: 'input' });
    return { token, pid, headers: { authorization: `Bearer ${token}` } };
  }
  const projectPath = (pid, rest) => `${base}/api/projects/${encodeURIComponent(pid)}/${rest}`;

  async function query(input = {}) {
    const { token, pid, headers } = await ctx();
    const bound = hogqlBound(input.query, input.limit);
    const d = await paCall('posthog', 'POST', projectPath(pid, 'query/'), { fetch: config.fetch, headers, secrets: [token],
      json: { query: { kind: 'HogQLQuery', query: bound.query }, name: String(config.queryName || 'analytics:query').slice(0, 64) } });
    const cols = d?.columns || [];
    const rows = (d?.results || []).map((r) => (Array.isArray(r) ? Object.fromEntries(cols.map((c, i) => [c, r[i]])) : r));
    return { project: pid, query: bound.query, columns: cols, rows, rowCount: rows.length, limit: bound.limit, capped: bound.capped,
      ...(rows.length ? {} : { note: paEmptyNote('posthog', 'rows for that query') }),
      ...(bound.capped ? { warning: `The LIMIT was reduced to ${bound.limit}: this reader answers questions and is not an exporter. For a bulk pull, set up a PostHog batch export.` } : {}) };
  }

  /** List saved insights, or read one (with `refresh=blocking` — without it PostHog answers `result: null`). */
  async function insight(input = {}) {
    const { token, pid, headers } = await ctx();
    const id = String(input.insightId || '').trim();
    if (!id) {
      const d = await paCall('posthog', 'GET', projectPath(pid, 'insights/'), { fetch: config.fetch, headers, secrets: [token], query: { limit: 50 } });
      const insights = (d?.results || []).map((i) => ({ id: String(i.id), shortId: i.short_id || '', name: i.name || i.derived_name || '', kind: i.query?.kind || i.filters?.insight || '', url: `${base}/project/${pid}/insights/${i.short_id || i.id}` }));
      return { project: pid, insights, count: insights.length, ...(insights.length ? {} : { note: paEmptyNote('posthog', 'saved insights in that project') }) };
    }
    const i = await paCall('posthog', 'GET', projectPath(pid, `insights/${encodeURIComponent(id)}/`), { fetch: config.fetch, headers, secrets: [token], query: { refresh: posthogRefreshMode(input.refresh) } });
    const result = i.result ?? null;
    return { project: pid, insight: { id: String(i.id), shortId: i.short_id || '', name: i.name || i.derived_name || '', kind: i.query?.kind || '', query: i.query || i.filters || null, result, lastRefresh: i.last_refresh || null, url: `${base}/project/${pid}/insights/${i.short_id || i.id}` },
      ...(result === null || (Array.isArray(result) && !result.length) ? { note: paEmptyNote('posthog', 'computed result for that insight') } : {}) };
  }

  /** Recordings are listed, described and linked (the link needs the user's own PostHog login); never downloaded. */
  async function recordings(input = {}) {
    const { token, pid, headers } = await ctx();
    const limit = Math.max(1, Math.min(Number(input.limit) || 20, 100));
    const d = await paCall('posthog', 'GET', projectPath(pid, 'session_recordings/'), { fetch: config.fetch, headers, secrets: [token], query: { limit } });
    const list = (d?.results || []).map((r) => ({
      id: r.id, distinctId: r.distinct_id || '', startTime: r.start_time || '', durationSeconds: r.recording_duration ?? null,
      activeSeconds: r.active_seconds ?? null, clickCount: r.click_count ?? null, consoleErrorCount: r.console_error_count ?? null,
      startUrl: r.start_url || '', ongoing: !!r.ongoing, url: `${base}/project/${pid}/replay/${r.id}`,
    }));
    return { project: pid, recordings: list, count: list.length, ...(list.length ? {} : { note: paEmptyNote('posthog', 'session recordings') }) };
  }

  async function persons(input = {}) {
    const { token, pid, headers } = await ctx();
    const q = { limit: Math.max(1, Math.min(Number(input.limit) || 20, 100)) };
    for (const k of ['distinct_id', 'email', 'search']) { const v = input[k] ?? input[k.replace(/_(\w)/g, (_, c) => c.toUpperCase())]; if (v) q[k] = String(v); }
    const d = await paCall('posthog', 'GET', projectPath(pid, 'persons/'), { fetch: config.fetch, headers, secrets: [token], query: q });
    const list = (d?.results || []).map((p) => ({ id: String(p.id ?? ''), uuid: p.uuid || '', distinctIds: p.distinct_ids || [], name: p.name || '', email: p.properties?.email || '', createdAt: p.created_at || '', properties: p.properties || {} }));
    return { project: pid, persons: list, count: list.length, ...(list.length ? {} : { note: paEmptyNote('posthog', 'people matching that') }) };
  }

  /** Mark a moment (an ad going live) on the user's charts. Validated before any request; the read-back is the answer. */
  async function createAnnotation(input = {}) {
    const content = posthogAnnotationContent(input.content);
    const dateMarker = posthogDateMarker(input.dateMarker);
    const scope = posthogAnnotationScope(input.scope);
    const creationType = posthogCreationType(input.creationType);
    if (scope === 'dashboard' && !input.dashboardId) throw paError(400, 'scope "dashboard" needs a dashboardId. Use scope "project" for a note that should show on everything.', { kind: 'input' });
    if (scope === 'dashboard_item' && !input.insightId) throw paError(400, 'scope "dashboard_item" (an INSIGHT) needs insightId. Use scope "project" for a note that should show on everything.', { kind: 'input' });
    const { token, pid, headers } = await ctx();
    const d = await paCall('posthog', 'POST', projectPath(pid, 'annotations/'), { fetch: config.fetch, headers, secrets: [token],
      json: { content, date_marker: dateMarker, scope, ...(creationType ? { creation_type: creationType } : {}),
        ...(scope === 'dashboard_item' ? { dashboard_item: Number(input.insightId) } : {}), ...(scope === 'dashboard' ? { dashboard_id: Number(input.dashboardId) } : {}) } });
    await hooks.audit.record({ type: 'analytics.posthog.create_annotation', project: pid, id: d?.id ?? null });
    return { project: pid, created: d?.id != null,
      annotation: { id: d?.id ?? null, content: d?.content || '', dateMarker: d?.date_marker || '', scope: d?.scope || '', creationType: d?.creation_type || '' },
      ...(d?.id == null ? { warning: 'PostHog accepted the request but returned no annotation id, so this is NOT confirmed created.' } : {}) };
  }

  return { query, insight, recordings, persons, createAnnotation };
}
