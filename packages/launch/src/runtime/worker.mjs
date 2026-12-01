import { serveSite } from './serve.mjs';
import { wrapSiteWorker } from './backend.mjs';

/** env plus SITE (a Proxy: Worker bindings do not survive an object spread). */
export function withSite(env, siteBinding) {
  return new Proxy(env || {}, { get: (t, k) => (k === 'SITE' ? { ...(Reflect.get(t, 'SITE') || {}), ...siteBinding } : Reflect.get(t, k)) });
}

/**
 * site      { slug, title, backend, config, access, consent, verify, indexNowKey, updatedAt, emails, prices }
 *           (emails: { name: { html, text } } — the template bodies, so env.EMAIL can render them)
 * manifest  { files: { '/path': { t, b, h } }, redirects }
 * userModule the site's functions/_worker.js module, or null
 */
export function createSiteWorker({ site, manifest, userModule = null }) {
  const worker = site.backend ? wrapSiteWorker(userModule) : null;
  const binding = (origin, env) => ({ slug: site.slug, origin, title: site.title || site.slug, ...(site.emails ? { emails: site.emails } : {}), ...(site.prices ? { prices: site.prices } : {}), ...(env?.MAIL_FROM ? { mailFrom: env.MAIL_FROM } : {}) });
  const settings = { ...site, status: 'live', emails: site.emails ? Object.keys(site.emails) : null };
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const workerEnv = withSite(env, binding(url.origin, env));
      return serveSite(request, {
        slug: site.slug, site: settings, manifest, worker, workerEnv, ctx,
        read: async (p) => {
          const r = await env.ASSETS.fetch(new Request(new URL(p, url.origin)));
          return r.ok ? r.body : null;
        },
      });
    },
    async scheduled(event, env, ctx) {
      if (worker) return worker.scheduled(event, withSite(env, binding(env.SITE_ORIGIN || '', env)), ctx);
    },
  };
}
