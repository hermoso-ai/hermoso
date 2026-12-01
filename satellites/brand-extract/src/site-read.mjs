
import { safeFetch, BROWSER_UA, BROWSER_HEADERS } from './fetch.mjs';
import { homepageUnusableReason, isRefusal, wwwTwinUrl } from './html.mjs';

export const ARCHIVE_BASE = 'https://web.archive.org';

/** The Internet Archive's latest copy of a page (original bytes, 'id_') or of an image ('im_'). '' for anything else. */
export function archiveUrl(url, mode = 'id_') {
  let u; try { u = new URL(String(url || '')); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  if (u.hostname === 'web.archive.org') return u.href;
  return `${ARCHIVE_BASE}/web/2${mode === 'im_' ? 'im_' : 'id_'}/${u.href}`;
}
export const archiveAssetUrl = (url) => archiveUrl(url, 'im_');
/** The page a Wayback address is a copy of, or ''. */
export function archivedOriginal(url) {
  const m = /^https?:\/\/web\.archive\.org\/web\/\d*(?:id_|im_)?\/(https?:\/\/.+)$/i.exec(String(url || ''));
  return m ? m[1] : '';
}

/**
 * The ladder over an injected reader. Pure but for `read`, so it can be tested against any server.
 *   read(address, profile) → html, or THROWS an Error whose `.reason` is homepageUnusableReason's answer.
 *     profile: 'plain' | 'browser' | 'archive'.
 * → { html, url, via } — `url` is the LIVE address the page's relative links resolve against (for an archived copy
 *   too: its links are the site's own); `via` is 'site' | 'browser' | 'archive'. Throws the FIRST failure when every
 *   step failed.
 */
export async function readHomepageLadder(url, { read, twin = '', archive = true, log = () => {} } = {}) {
  let first = null;
  const attempt = async (u) => {
    try { return { html: await read(u, 'plain'), url: u, via: 'site' }; } catch (e) {
      if (!first) first = e;
      if (!isRefusal(e?.reason)) return null;
      try { const html = await read(u, 'browser'); log(`${u} refused the plain request (${e.reason}); read with a whole browser request`); return { html, url: u, via: 'browser' }; } catch { return null; }
    }
  };
  const a = await attempt(url); if (a) return a;
  if (twin) { const b = await attempt(twin); if (b) return b; }
  const ar = archive ? archiveUrl(url) : '';
  if (ar) {
    try {
      const html = await read(ar, 'archive');
      log(`${url} could not be read (${first?.reason || first?.message || 'error'}); read the Internet Archive's copy`);
      return { html, url: twin && /^https?:\/\/www\./i.test(twin) ? twin : url, via: 'archive' };
    } catch {  }
  }
  throw first || new Error('site unreadable');
}

/** The default reader: guarded fetch, a body that is not the site throws with a `.reason`. */
export function makeHomepageReader(opts = {}) {
  return async (u, profile = 'plain') => {
    const headers = profile === 'browser' ? { ...BROWSER_HEADERS } : { 'User-Agent': BROWSER_UA };
    let r;
    try { r = await safeFetch(u, { ...opts, headers, timeoutMs: opts.timeoutMs ?? (profile === 'archive' ? 15000 : 9000) }); }
    catch (e) { throw Object.assign(new Error(`site unreadable: ${e.message}`), { reason: e.code === 'PRIVATE_HOST' ? 'private_host' : '' }); }
    const why = homepageUnusableReason(r.status, r.text);
    if (why) throw Object.assign(new Error(`site unreadable: ${why}`), { code: 'site_unreadable', reason: why });
    return r.text;
  };
}

/** Read a homepage down the whole ladder with the guarded fetch. Same answer shape as readHomepageLadder. */
export async function readHomepage(url, { archive = true, log, ...fetchOpts } = {}) {
  return readHomepageLadder(url, { read: makeHomepageReader(fetchOpts), twin: wwwTwinUrl(url), archive, log });
}
