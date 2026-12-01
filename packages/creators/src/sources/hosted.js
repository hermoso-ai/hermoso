import { CreatorsError, s } from '../util.js';

export const HOSTED_BASE_URL = 'https://app.hermoso.ai';

async function call(fetchFn, url, apiKey, body) {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  let j = null;
  try { j = await res.json(); } catch { j = null; }
  if (!res.ok) {
    const msg = j?.error?.message || (typeof j?.error === 'string' ? j.error : '') || `HTTP ${res.status}`;
    throw new CreatorsError(`The Hermoso API refused the request: ${msg}`, { code: j?.error?.code || j?.code || 'hosted_error', status: res.status });
  }
  return j;
}

/** The structured payload out of either envelope (`/v1/tools` → `data`, `/api` → `data`). */
const payload = (j) => (j && typeof j === 'object' && j.data && typeof j.data === 'object' ? j.data : {});

/**
 * @param {{ apiKey?: string, baseUrl?: string, fetch?: typeof fetch, queries?: number }} [opts]
 *   apiKey defaults to process.env.HERMOSO_API_KEY.
 * @returns {import('./index.js').CreatorSource}
 */
export function hostedCreatorSource({ apiKey = globalThis.process?.env?.HERMOSO_API_KEY, baseUrl = globalThis.process?.env?.HERMOSO_API_BASE || HOSTED_BASE_URL, fetch: fetchFn = globalThis.fetch, queries = 3 } = {}) {
  const base = String(baseUrl || HOSTED_BASE_URL).replace(/\/+$/, '');
  const need = () => { if (!apiKey) throw new CreatorsError('The hosted creator source needs a Hermoso API key (apiKey, or HERMOSO_API_KEY in the environment).', { code: 'no_api_key', status: 401 }); };
  return {
    name: 'hosted',
    platforms: ['tiktok', 'instagram', 'youtube'],
    expandsQueries: true,
    enrichesInSearch: true,
    async search({ query, platform, filters = {} } = {}) {
      need();
      const body = { niche: s(query), platforms: [s(platform).toLowerCase()] };
      if (filters.limit != null) body.limit = Number(filters.limit);
      if (queries != null) body.queries = Number(queries);
      if (filters.minAvgViews != null) body.minAvgViews = Number(filters.minAvgViews);
      if (filters.minEngagement != null) body.minEngagement = Number(filters.minEngagement);
      if (filters.enrich != null) body.enrich = filters.enrich !== false;
      const d = payload(await call(fetchFn, `${base}/v1/tools/find_creators`, apiKey, body));
      const creators = (Array.isArray(d.creators) ? d.creators : []).map((c) => ({ ...c, sources: ['hosted'] }));
      return { creators, cursor: null };
    },
    async profile({ platform, handle } = {}) {
      need();
      const d = payload(await call(fetchFn, `${base}/api/creators/enrich`, apiKey, { creators: [{ platform: s(platform).toLowerCase(), handle: s(handle).replace(/^@/, '') }] }));
      const row = (Array.isArray(d.creators) ? d.creators : [])[0];
      if (!row || !row.read) return null;
      return { platform: row.platform, handle: row.handle, followers: row.followers ?? null, email: row.email ?? null, phone: row.phone ?? null, link: row.link ?? null, category: row.category ?? null, avatar: row.avatar ?? '', bio: row.bio ?? '' };
    },
  };
}
