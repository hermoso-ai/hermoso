import { normalizeFiles, isTextPath, slugCheck } from '../site.mjs';
import { createContext } from '../context.mjs';

const dec = new TextDecoder();
const asPayload = (entries) => entries.map((f) => (isTextPath(f.path) ? { path: f.path.slice(1), content: dec.decode(f.bytes) } : { path: f.path.slice(1), content: Buffer.from(f.bytes).toString('base64'), encoding: 'base64' }));
const enc = encodeURIComponent;

/** The hosted site API, one method per action. call = (method, path, body) → payload (see context.mjs hostedCaller). */
export function hermosoSites(call) {
  return {
    list: () => call('GET', '/api/pages'),
    get: (slug) => call('GET', `/api/pages/${enc(slug)}`),
    publish: (body) => call('POST', '/api/pages', body),
    update: (slug, body) => call('POST', `/api/pages/${enc(slug)}/update`, body),
    rollback: (slug, body = {}) => call('POST', `/api/pages/${enc(slug)}/rollback`, body),
    unpublish: (slug) => call('POST', `/api/pages/${enc(slug)}/unpublish`, {}),
    setSecret: (slug, key, value) => call('POST', `/api/pages/${enc(slug)}/secrets`, { key, value }),
    deleteSecret: (slug, key) => call('POST', `/api/pages/${enc(slug)}/secrets/${enc(key)}/delete`, {}),
    connectDomain: (slug, hostname) => call('POST', `/api/pages/${enc(slug)}/domains`, { hostname }),
    domainStatus: (slug, hostname) => call('GET', `/api/pages/${enc(slug)}/domains/${enc(hostname)}`),
    disconnectDomain: (slug, hostname) => call('POST', `/api/pages/${enc(slug)}/domains/${enc(hostname)}/disconnect`, {}),
    setAccess: (slug, body) => call('POST', `/api/pages/${enc(slug)}/access`, body),
    reviewLink: (slug, body = {}) => call('POST', `/api/pages/${enc(slug)}/review-link`, body),
    seoAudit: (slug) => call('GET', `/api/pages/${enc(slug)}/seo-audit`),
  };
}

/**
 * Publish to Hermoso.
 *   slug, input ({ html } | { files }), title, note, live (default true)
 *   domain   optional hostname to connect (Hermoso returns the one DNS record to add)
 *   secrets  optional { NAME: value } for the site's server code (write-only)
 *   ctx      createContext() options: { apiKey, baseUrl, hosted }
 * → { target: 'hermoso', slug, url, previewUrl, version, domain?, secrets?, raw }
 */
export async function deployToHermoso({ slug, input, title, note, live = true, domain = null, secrets = null, ...ctxOptions } = {}) {
  const c = slugCheck(slug); if (c.error) throw Object.assign(new Error(c.error), { status: 400 });
  const ctx = await createContext(ctxOptions);
  const api = hermosoSites(ctx.hosted);
  const entries = normalizeFiles(input);
  const out = await api.publish({ slug: c.slug, files: asPayload(entries), ...(title ? { title } : {}), ...(note ? { note } : {}), live: live !== false });
  const page = out?.page || out || {};
  const result = { target: 'hermoso', slug: c.slug, url: page.liveUrl || null, previewUrl: page.previewUrl || null, version: page.latestVersion ?? page.liveVersion ?? null, note: out?.note || '', raw: out };
  if (secrets && typeof secrets === 'object') {
    result.secrets = [];
    for (const [k, v] of Object.entries(secrets)) { await api.setSecret(c.slug, k, v); result.secrets.push(k); }
  }
  if (domain) result.domain = await api.connectDomain(c.slug, domain);
  return result;
}
