
export const READ_ONLY_GRANT_SCOPES = Object.freeze({
  'hermoso.ad-research': Object.freeze(['/api/inspire/competitors', '/api/inspire/fanout', '/api/research/teardown', '/api/explore/chat', '/api/policy/check', '/api/video/words', '/api/video/analyze', '/api/creators/search']),
  'hermoso.ads-reporting': Object.freeze(['/api/google-ads/report', '/api/google-ads/keyword-ideas', '/api/linkedin/ads-report', '/api/microsoft-ads/report', '/api/reddit-ads/report', '/api/pinterest/ads-report', '/api/openai-ads/report', '/api/analytics/report', '/api/search-console/performance']),
});
export const GRANT_BOOKKEEPING_POSTS = Object.freeze(['/api/errors/report', '/api/agent/tool-usage']);

export const isReadOnlyGrant = (scope) => !!scope && Object.prototype.hasOwnProperty.call(READ_ONLY_GRANT_SCOPES, String(scope));

export function grantScopeRefusal({ scope, method, path, body } = {}) {
  if (!isReadOnlyGrant(scope)) return null;
  const p = String(path || '').replace(/\/+$/, '') || '/';
  if (!/^\/(api|v1)(\/|$)/.test(p)) return null;
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  if (m === 'POST' && (READ_ONLY_GRANT_SCOPES[scope].includes(p) || GRANT_BOOKKEEPING_POSTS.includes(p))) {
    if (p === '/api/explore/chat' && body && typeof body === 'object' && body.canCreate === true) return refusal();
    return null;
  }
  return refusal();
}
const refusal = () => ({ status: 403, code: 'read_only_connection', error: 'This connection was approved to read only, so it cannot change anything. To post, create or change things, connect Hermoso with full access from your AI app or the app’s API, MCP & CLI tab.' });

export function readOnlyToolServer(server) {
  const stub = () => ({ enabled: false, enable() {}, disable() {}, remove() {}, update() {} });
  return new Proxy(server, {
    get(target, prop, recv) {
      if (prop === 'registerTool') {
        return (name, config, handler) => (config && config.annotations && config.annotations.readOnlyHint === true ? target.registerTool(name, config, handler) : stub());
      }
      const v = Reflect.get(target, prop, recv);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

export const LEGACY_GRANT_CUTOFF_MS = Date.parse('2026-12-02T00:00:00Z');
