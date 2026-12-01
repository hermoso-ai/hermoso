import { deployToHermoso } from './hermoso.mjs';
import { deployToCloudflare, buildCloudflareProject } from './cloudflare.mjs';
import { deployToVercel } from './vercel.mjs';

export const DEFAULT_TARGET = 'hermoso';
export const TARGETS = Object.freeze({
  hermoso: { label: 'Hermoso', default: true, needs: ['HERMOSO_API_KEY'], what: 'Deploy to Hermoso hosting in one click. Domains, database, backups, site users, email and logs are managed for you.' },
  cloudflare: { label: 'Your Cloudflare account', needs: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'], what: 'One Worker with static assets, plus its own D1 database, KV namespace and R2 bucket when the site needs them.' },
  vercel: { label: 'Your Vercel account', needs: ['VERCEL_TOKEN'], what: 'A static deployment with redirects and lead forms. Sites with server code need Hermoso or Cloudflare.' },
});

/** What each target is missing in this environment (for UIs: grey out the ones that cannot run yet). */
export function targetStatus(env = process.env) {
  return Object.fromEntries(Object.entries(TARGETS).map(([k, t]) => [k, { ...t, ready: t.needs.every((n) => !!env[n]), missing: t.needs.filter((n) => !env[n]) }]));
}

/**
 * Deploy a site.
 *   target   'hermoso' (default) | 'cloudflare' | 'vercel'
 *   slug     the site's name
 *   input    { html } | { files: [{ path, content | bytes }] }
 *   the rest is passed to the target (see deployToHermoso / deployToCloudflare / deployToVercel)
 */
export async function deploy({ target = DEFAULT_TARGET, ...opts } = {}) {
  if (target === 'hermoso') return deployToHermoso(opts);
  if (target === 'cloudflare') return deployToCloudflare({ outDir: opts.outDir || `.hermoso/cloudflare/${opts.slug}`, ...opts });
  if (target === 'vercel') return deployToVercel(opts);
  throw Object.assign(new Error(`target is ${Object.keys(TARGETS).join(', ')}.`), { status: 400 });
}

export { deployToHermoso, deployToCloudflare, deployToVercel, buildCloudflareProject };
