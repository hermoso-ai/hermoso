import { FORMS_JS_PATH, LEAD_PATH, RESERVED_PREFIX, CRON_PATH, notServedPath, esc } from './constants.mjs';
import { CONSENT_JS, CONSENT_JS_PATH, privacyPage, servesPrivacy } from './consent.mjs';
import { accessGate } from './access.mjs';
import { matchRedirect, notFoundPath } from './redirects.mjs';
import { routesToFunctions } from './backend.mjs';
import { leadSubmit } from './leads.mjs';

export function securityHeaders({ https = true, preview = false } = {}) {
  const h = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' };
  if (https) h['strict-transport-security'] = 'max-age=31536000';
  if (preview) h['x-robots-tag'] = 'noindex, nofollow';
  return h;
}

/** { slug, version|null } for a host under the base domain (slug.base or slug--v3.base), or null. */
export function parseHost(host, baseDomain) {
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const base = String(baseDomain || '').toLowerCase();
  if (!base || !h.endsWith('.' + base)) return null;
  const label = h.slice(0, -(base.length + 1));
  if (!label || label.includes('.')) return null;
  const m = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)--v([1-9][0-9]{0,5})$/.exec(label);
  if (m) return m[1].includes('--') ? null : { slug: m[1], version: Number(m[2]) };
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label) || label.includes('--')) return null;
  return { slug: label, version: null };
}

/** The manifest path that answers a URL path: exact, then /x.html, then /x/index.html. null = not found. */
export function resolvePath(pathname, files) {
  let p;
  try { p = decodeURIComponent(String(pathname || '/')); } catch { return null; }
  if (!p.startsWith('/') || p.includes('\0') || p.split('/').some((s) => s === '..')) return null;
  const has = (k) => Object.prototype.hasOwnProperty.call(files || {}, k);
  if (p.endsWith('/')) return has(p + 'index.html') ? p + 'index.html' : null;
  if (has(p)) return p;
  if (has(p + '.html')) return p + '.html';
  if (has(p + '/index.html')) return p + '/index.html';
  return null;
}

export const FORMS_JS = `(function(){
  function emailOf(f){var e=f.querySelector('input[type=email]');if(e&&e.value)return e.value;var n=f.querySelector('[name=email],[name=Email],[name=EMAIL],[name=e-mail],[name=email_address]');return n&&n.value||'';}
  function done(f,ok,msg){var s=f.parentNode&&f.parentNode.querySelector('[data-hermoso-success]');if(ok&&s){s.hidden=false;s.style.display='';f.style.display='none';return;}
    var p=f.querySelector('[data-hermoso-message]');if(!p){p=document.createElement('p');p.setAttribute('data-hermoso-message','');p.setAttribute('role','status');f.appendChild(p);}
    p.textContent=msg;if(ok){Array.prototype.forEach.call(f.elements,function(el){if(el.type!=='hidden')el.disabled=true;});}}
  document.addEventListener('submit',function(ev){var f=ev.target;if(!f||!f.hasAttribute||!f.hasAttribute('data-hermoso-form'))return;
    var email=emailOf(f);try{document.dispatchEvent(new CustomEvent('hermoso:lead',{detail:{email:email}}));}catch(_){}
    if(!window.fetch||!window.FormData)return;ev.preventDefault();var btn=f.querySelector('[type=submit],button:not([type])');if(btn)btn.disabled=true;
    fetch(${JSON.stringify(LEAD_PATH)},{method:'POST',body:new FormData(f),headers:{'accept':'application/json'},credentials:'same-origin'}).then(function(r){return r.json().catch(function(){return{ok:r.ok};});}).then(function(j){
      if(btn)btn.disabled=false;var nx=f.querySelector('input[name=_next]');if(j&&j.ok&&nx&&/^\\/(?!\\/)/.test(nx.value)){location.href=nx.value;return;}
      done(f,!!(j&&j.ok),j&&j.ok?(f.getAttribute('data-success')||'Thanks! We got it.'):(j&&j.error)||'That did not go through. Please try again.');
    }).catch(function(){if(btn)btn.disabled=false;f.submit();});
  },false);
})();`;

export function notice(title, body, { link = '', linkText = '' } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>`
    + '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fafafa;color:#0a0a0a;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;padding:16px}main{max-width:440px;text-align:center}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 16px;color:#444}a{color:#0a0a0a}</style>'
    + `</head><body><main><h1>${esc(title)}</h1><p>${esc(body)}</p>${link ? `<a href="${esc(link)}">${esc(linkText || link)}</a>` : ''}</main></body></html>`;
}
export const htmlRes = (status, body, headers) => new Response(body, { status, headers: { ...headers, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

/** Search Console HTML-file verification: site.verify.google is the file name without .html (google + 16 hex). */
export const googleVerifyFile = (pathname, site) => { const g = String(site?.verify?.google || ''); return /^google[0-9a-f]{16}$/.test(g) && pathname === `/${g}.html` ? `google-site-verification: ${g}.html` : null; };

export const AB_COOKIE = (slug) => `hab_${slug.replace(/-/g, '_')}`;
/** null when the site runs no test; else { variant: 'a'|'b', setCookie? } (sticky per visitor). site.ab = { b, split }. */
export function abVariant(request, site, slug, rand = Math.random) {
  const ab = site && site.ab;
  if (!ab || !ab.b || !(site.versions || []).includes(ab.b) || ab.b === site.live) return null;
  const name = AB_COOKIE(slug);
  const m = new RegExp(`(?:^|;\\s*)${name}=(a|b)(?:;|$)`).exec(request.headers.get('cookie') || '');
  if (m) return { variant: m[1] };
  const split = Math.min(100, Math.max(0, Number(ab.split ?? 50)));
  const variant = rand() * 100 < split ? 'b' : 'a';
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return { variant, setCookie: `${name}=${variant}; Path=/; Max-Age=2592000; SameSite=Lax${secure}` };
}

const xmlEsc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** robots.txt / sitemap.xml / the IndexNow key file, or null when the site ships its own (or the path is another). */
export function seoFile(url, manifest, site, { preview = false } = {}) {
  const files = manifest?.files || {};
  const origin = `${url.protocol}//${url.host}`;
  if (url.pathname === '/robots.txt' && !files['/robots.txt']) return { type: 'text/plain; charset=utf-8', body: preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n` };
  if (url.pathname === '/sitemap.xml' && !files['/sitemap.xml'] && !preview) {
    const pages = Object.keys(files).filter((p) => /\.html?$/i.test(p) && !/(^|\/)404\.html?$/i.test(p) && !notServedPath(p, site)).sort()
      .map((p) => origin + (p === '/index.html' ? '/' : p.replace(/\/index\.html?$/i, '/').replace(/\.html?$/i, '')));
    const at = site?.updatedAt ? new Date(site.updatedAt).toISOString().slice(0, 10) : '';
    return { type: 'application/xml; charset=utf-8', body: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((u) => `  <url><loc>${xmlEsc(u)}</loc>${at ? `<lastmod>${at}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n` };
  }
  if (site?.indexNowKey && /^[a-f0-9]{32}$/.test(site.indexNowKey) && url.pathname === `/${site.indexNowKey}.txt`) return { type: 'text/plain; charset=utf-8', body: site.indexNowKey };
  return null;
}

/**
 * Serve one request for one site version.
 *   site      the site's settings: { status, access, consent, backend, config, verify, indexNowKey, updatedAt, emails }
 *   manifest  { files: { '/path': { t: content type, b: bytes, h: hash } }, redirects: [...] }
 *   read      async (path, file) → body (Uint8Array | ReadableStream | string) or null
 *   worker    the wrapped site worker (wrapSiteWorker) when the site ships server code; workerEnv its bindings
 *   version   a preview version number (null on the live address); ab: { variant, setCookie } from abVariant
 *   leadSink  optional async (lead) => void; else leads go to the site's DB or LEAD_WEBHOOK_URL
 */
export async function serveSite(request, { slug = '', site = {}, manifest = null, read, worker = null, workerEnv = {}, version = null, ab = null, leadSink = null, ctx = undefined } = {}) {
  const url = new URL(request.url);
  const https = url.protocol === 'https:';
  const host = request.headers.get('host') || url.host;
  const base = securityHeaders({ https, preview: !!version });
  const method = request.method.toUpperCase();
  const asset = (body, type, cache = 'public, max-age=300') => new Response(method === 'HEAD' ? null : body, { status: 200, headers: { ...base, 'content-type': type, 'cache-control': cache } });

  if (url.pathname === FORMS_JS_PATH && (method === 'GET' || method === 'HEAD')) return asset(FORMS_JS, 'text/javascript; charset=utf-8');
  if (url.pathname === CONSENT_JS_PATH && (method === 'GET' || method === 'HEAD')) return asset(CONSENT_JS, 'text/javascript; charset=utf-8');
  if (site.status && site.status !== 'live' && !(site.status === 'preview' && version)) return htmlRes(404, notice('This page is not published', 'Its owner has taken it offline.'), base);

  if (site.access && !(site.backend && url.pathname === CRON_PATH && method === 'POST')) {
    const g = await accessGate(request, site, { slug, version });
    if (g) return new Response(method === 'HEAD' ? null : (g.body ?? null), { status: g.status, headers: { ...base, 'x-robots-tag': 'noindex', ...g.headers } });
  }
  if (url.pathname === LEAD_PATH) {
    if (method !== 'POST') return htmlRes(405, notice('Not here', 'This address takes form submissions only.'), { ...base, allow: 'POST' });
    return leadSubmit(request, workerEnv, { slug, version, variant: ab?.variant || null, headers: base, notice, sink: leadSink });
  }
  if (site.backend && worker && ((url.pathname.startsWith(RESERVED_PREFIX) && url.pathname !== FORMS_JS_PATH) || routesToFunctions(url.pathname, site.config))) {
    try { return await worker.fetch(request, workerEnv, ctx); }
    catch { return htmlRes(502, notice('Temporarily unavailable', 'This site’s server code did not answer. Please try again shortly.'), base); }
  }
  if (notServedPath(url.pathname, site)) return htmlRes(404, notice('Not found', 'There is no file at this address.'), base);
  if (method !== 'GET' && method !== 'HEAD') return htmlRes(405, notice('Not allowed', 'Pages are read-only.'), { ...base, allow: 'GET, HEAD' });
  if (url.pathname.startsWith(RESERVED_PREFIX)) return htmlRes(404, notice('Not found', 'There is no file at this address.'), base);
  if (!manifest?.files) return htmlRes(404, notice('No such version', 'This version of the page is missing.'), base);

  const seo = seoFile(url, manifest, site, { preview: !!version });
  if (seo) return asset(seo.body, seo.type);
  const gv = googleVerifyFile(url.pathname, site);
  if (gv) return asset(gv, 'text/html; charset=utf-8', 'no-store');
  if (servesPrivacy(url.pathname, manifest.files, site.consent)) return htmlRes(200, privacyPage(site.consent, { host: String(host).replace(/:\d+$/, '') }), base);

  let servePath = url.pathname;
  const rd = matchRedirect(url.pathname, url.search, manifest.redirects);
  if (rd && rd.status !== 200) return new Response(null, { status: rd.status, headers: { ...base, location: rd.location, 'cache-control': 'public, max-age=300' } });
  if (rd) servePath = rd.location.split('?')[0];
  const p = resolvePath(servePath, manifest.files);
  const fallback = !p ? notFoundPath(servePath, manifest.files) : null;
  const key = p || fallback;
  if (!key || notServedPath(key, site)) return htmlRes(404, notice('Not found', 'There is no file at this address.', { link: '/', linkText: 'Go to the home page' }), base);
  const f = manifest.files[key];
  const etag = f.h ? `"${f.h}"` : null;
  if (!fallback && etag && request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ...base, etag } });
  const body = await read(key, f);
  if (body == null) return htmlRes(404, notice('Not found', 'This file is missing.'), base);
  const isHtml = /^text\/html/.test(f.t || '');
  return new Response(method === 'HEAD' ? null : body, {
    status: fallback ? 404 : 200,
    headers: { ...base, ...(ab?.setCookie ? { 'set-cookie': ab.setCookie } : {}), ...(ab ? { 'x-hermoso-variant': ab.variant, vary: 'Cookie' } : {}), 'content-type': f.t || 'application/octet-stream', ...(etag ? { etag } : {}), 'cache-control': isHtml || version == null ? 'public, max-age=0, must-revalidate' : 'public, max-age=3600' },
  });
}
