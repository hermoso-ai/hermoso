import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { buildSite } from './build.mjs';
import { slugCheck, LIMITS, stripInjected, isHtmlPath } from './site.mjs';
import { SITE_KEY, VERSION_KEY, FILE_KEY, HOST_KEY } from './runtime/multisite.mjs';
import { accessSettings, accessWords, reviewToken, ACCESS_LIMITS, REVIEW_PARAM } from './runtime/access.mjs';

export { SITE_KEY, VERSION_KEY, FILE_KEY, HOST_KEY };

const objectOf = (key, buf, meta = {}) => ({
  key, size: buf.length, body: new Uint8Array(buf), httpMetadata: meta.httpMetadata || {}, customMetadata: meta.customMetadata || {},
  text: async () => Buffer.from(buf).toString('utf8'), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length),
});
const toBuf = (data) => (typeof data === 'string' ? Buffer.from(data) : data instanceof ArrayBuffer ? Buffer.from(new Uint8Array(data)) : Buffer.from(data));

/** An R2-shaped bucket over a directory. Keys cannot climb out of it. */
export function dirBucket(dir) {
  const root = path.resolve(dir);
  const fileOf = (key) => { const f = path.resolve(root, String(key)); if (!f.startsWith(root + path.sep)) throw new Error('That key is not allowed.'); return f; };
  return {
    kind: 'dir', dir: root,
    async put(key, data, opts = {}) {
      const f = fileOf(key); await fsp.mkdir(path.dirname(f), { recursive: true });
      const tmp = `${f}.${process.pid}.${Date.now()}.tmp`; await fsp.writeFile(tmp, toBuf(data)); await fsp.rename(tmp, f);
      if (opts.httpMetadata || opts.customMetadata) await fsp.writeFile(f + '.meta.json', JSON.stringify({ httpMetadata: opts.httpMetadata || {}, customMetadata: opts.customMetadata || {} }));
      return { key };
    },
    async get(key) {
      try {
        const f = fileOf(key); const buf = await fsp.readFile(f);
        const meta = JSON.parse(await fsp.readFile(f + '.meta.json', 'utf8').catch(() => '{}'));
        return objectOf(key, buf, meta);
      } catch (e) { if (e.code === 'ENOENT' || e.code === 'EISDIR') return null; throw e; }
    },
    async head(key) { const o = await this.get(key); return o ? { key, size: o.size, httpMetadata: o.httpMetadata } : null; },
    async delete(keys) { for (const key of [].concat(keys)) { const f = fileOf(key); await fsp.unlink(f).catch(() => {}); await fsp.unlink(f + '.meta.json').catch(() => {}); } },
    async list({ prefix = '' } = {}) {
      const out = [];
      const walk = async (d) => { let ents = []; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; } for (const e of ents) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else if (!e.name.endsWith('.meta.json') && !e.name.endsWith('.tmp')) { const key = path.relative(root, f).split(path.sep).join('/'); if (key.startsWith(prefix)) { const st = await fsp.stat(f); out.push({ key, size: st.size, uploaded: st.mtime }); } } } };
      await walk(root);
      return { objects: out.sort((a, b) => a.key.localeCompare(b.key)), truncated: false };
    },
  };
}
/** An R2-shaped bucket in memory (tests, previews). */
export function memoryBucket() {
  const m = new Map();
  return {
    kind: 'memory',
    async put(key, data, opts = {}) { m.set(key, { buf: toBuf(data), meta: opts }); return { key }; },
    async get(key) { const v = m.get(key); return v ? objectOf(key, v.buf, v.meta) : null; },
    async head(key) { const v = m.get(key); return v ? { key, size: v.buf.length } : null; },
    async delete(keys) { for (const k of [].concat(keys)) m.delete(k); },
    async list({ prefix = '' } = {}) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key, size: m.get(key).buf.length })), truncated: false }; },
  };
}

const readJson = async (bucket, key) => { const o = await bucket.get(key); if (!o) return null; return JSON.parse(await o.text()); };
const putJson = (bucket, key, v) => bucket.put(key, JSON.stringify(v), { httpMetadata: { contentType: 'application/json' } });
const LIVE_HISTORY_MAX = 30;
const pushHistory = (hist, n, at = Date.now()) => { const h = Array.isArray(hist) ? hist.filter((x) => x && Number.isInteger(x.n)) : []; if (!Number.isInteger(n) || (h.length && h[h.length - 1].n === n)) return h.slice(-LIVE_HISTORY_MAX); return [...h, { n, at }].slice(-LIVE_HISTORY_MAX); };
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');

/**
 * A site store over a bucket.
 *   urls: { live(slug), version(slug, n) } — how addresses are written in views (default http://<slug>.localhost:8787/)
 */
export function createSiteStore({ bucket, urls = null } = {}) {
  const U = urls || { live: (s) => `http://${s}.localhost:8787/`, version: (s, n) => `http://${s}--v${n}.localhost:8787/` };
  const need = async (raw) => {
    const c = slugCheck(raw); if (c.error) throw Object.assign(new Error(c.error), { status: 400 });
    const site = await readJson(bucket, SITE_KEY(c.slug));
    if (!site) throw Object.assign(new Error(`There is no site named ${c.slug}.`), { status: 404 });
    return site;
  };
  const view = (site) => site && ({
    slug: site.slug, title: site.title || '', status: site.status, live: site.status === 'live', liveVersion: site.status === 'live' ? site.live : null, latestVersion: site.latest,
    liveUrl: U.live(site.slug), previewUrl: site.latest ? U.version(site.slug, site.latest) : null, backend: !!site.backend, access: accessWords(site.access),
    versions: (site.versionInfo || []).map((v) => ({ version: v.n, at: new Date(v.at).toISOString(), files: v.files, bytes: v.bytes, live: site.status === 'live' && v.n === site.live, url: U.version(site.slug, v.n), ...(v.note ? { note: v.note } : {}) })),
    updatedAt: site.updatedAt ? new Date(site.updatedAt).toISOString() : null,
  });

  return {
    bucket, view,
    async get(slug) { return view(await need(slug)); },
    async settings(slug) { return need(slug); },
    async list() {
      const { objects } = await bucket.list({ prefix: 'sites/' });
      const slugs = [...new Set(objects.map((o) => /^sites\/([^/]+)\/site\.json$/.exec(o.key)?.[1]).filter(Boolean))];
      return Promise.all(slugs.map(async (s) => view(await readJson(bucket, SITE_KEY(s)))));
    },
    /**
     * Publish a new version. input: { slug, html?, files?, live = true, note, consent, headSnippet, keepFiles }.
     * keepFiles: true starts from the previous version's files (an update that sends only what changed; remove: [paths]).
     */
    async publish(input = {}) {
      const c = slugCheck(input.slug ?? input.name); if (c.error) throw Object.assign(new Error(c.error), { status: 400 });
      const slug = c.slug;
      const prev = await readJson(bucket, SITE_KEY(slug));
      let raw = input.prebuilt ? null : input;
      if (input.keepFiles && prev?.latest) {
        const old = await this.readVersion(slug, prev.latest, { strip: true });
        const sent = new Map((input.files || []).map((f) => [String(f.path).replace(/^\.?\/?/, '/'), f]));
        if (input.html) sent.set('/index.html', { path: 'index.html', content: input.html });
        const remove = new Set((input.remove || []).map((p) => String(p).replace(/^\.?\/?/, '/')));
        const files = [...old.filter((f) => !sent.has(f.path) && !remove.has(f.path)).map((f) => ({ path: f.path, bytes: f.bytes })), ...sent.values()];
        raw = { files };
      }
      const built = input.prebuilt || await buildSite(raw, { consent: !!input.consent, headSnippet: input.headSnippet || '' });
      for (const f of built.files) if (!(await bucket.head?.(FILE_KEY(slug, f.hash)))) await bucket.put(FILE_KEY(slug, f.hash), f.bytes, { httpMetadata: { contentType: f.type } });
      const n = (prev?.latest || 0) + 1, at = Date.now();
      await putJson(bucket, VERSION_KEY(slug, n), { ...built.manifest, n, at });
      const versions = [...(prev?.versions || []), n].slice(-LIMITS.maxVersionsKept);
      const goLive = input.live !== false;
      const live = goLive ? n : (prev?.status === 'live' ? prev.live : null);
      const bytes = built.files.reduce((t, f) => t + f.bytes.length, 0);
      const s = built.settings;
      const site = {
        v: 1, slug, title: String(input.title || s.title || prev?.title || slug).slice(0, LIMITS.maxTitle),
        status: live ? 'live' : 'preview', live, latest: n, versions, updatedAt: at, createdAt: prev?.createdAt || at,
        indexNowKey: prev?.indexNowKey || randomHex(16),
        liveHistory: goLive ? pushHistory(pushHistory(prev?.liveHistory, prev?.status === 'live' ? prev.live : null), n, at) : (prev?.liveHistory || []),
        versionInfo: [...(prev?.versionInfo || []), { n, at, files: built.files.length, bytes, forms: s.forms, ...(input.note ? { note: String(input.note).slice(0, 200) } : {}) }].slice(-LIMITS.maxVersionsKept),
        ...(s.backend ? { backend: true, config: s.config || {} } : {}),
        ...(s.emails ? { emails: s.emails } : {}),
        ...(s.prices ? { prices: s.prices } : {}),
        ...(s.consent ? { consent: s.consent } : prev?.consent ? { consent: prev.consent } : {}),
        ...(prev?.access ? { access: prev.access } : {}),
        ...(prev?.verify ? { verify: prev.verify } : {}),
        ...(prev?.ab && versions.includes(prev.ab.b) && prev.ab.b !== live ? { ab: prev.ab } : {}),
      };
      await putJson(bucket, SITE_KEY(slug), site);
      for (const old of (prev?.versions || []).filter((x) => !versions.includes(x))) await bucket.delete(VERSION_KEY(slug, old));
      return { ok: true, created: !prev, site: view(site), forms: s.forms };
    },
    /** The files of one version: [{ path, bytes, type }]; strip:true removes what the build added to HTML. */
    async readVersion(slug, n, { strip = false } = {}) {
      const m = await readJson(bucket, VERSION_KEY(slug, n));
      if (!m) throw Object.assign(new Error(`${slug} has no version ${n}.`), { status: 404 });
      const out = [];
      for (const [p, f] of Object.entries(m.files).sort(([a], [b]) => a.localeCompare(b))) {
        const o = await bucket.get(FILE_KEY(slug, f.h));
        if (!o) throw Object.assign(new Error(`${p} is missing from the store.`), { status: 502 });
        let bytes = Buffer.from(o.body);
        if (strip && isHtmlPath(p)) bytes = Buffer.from(stripInjected(bytes.toString('utf8')));
        out.push({ path: p, bytes, type: f.t });
      }
      return out;
    },
    async manifest(slug, n) { return readJson(bucket, VERSION_KEY(slug, n)); },
    /** Go back to the last good version (or a named one). Code and files roll back; database rows, uploads and secrets do not. */
    async rollback(slugRaw, { version = null } = {}) {
      const site = await need(slugRaw);
      const have = new Set(site.versions || []);
      let target = version != null ? Number(version) : null;
      if (target == null) {
        const hist = (site.liveHistory || []).map((x) => x.n);
        for (let i = hist.length - 1; i >= 0; i--) if (hist[i] !== site.live && have.has(hist[i])) { target = hist[i]; break; }
        if (target == null) target = [...have].filter((x) => x < (site.live || Infinity)).sort((a, b) => b - a)[0] ?? null;
      }
      if (!target || !have.has(target)) throw Object.assign(new Error(`There is no earlier version to go back to (kept: ${[...have].join(', ') || 'none'}).`), { status: 400 });
      const next = { ...site, status: 'live', live: target, updatedAt: Date.now(), liveHistory: pushHistory(site.liveHistory, target) };
      await putJson(bucket, SITE_KEY(site.slug), next);
      return { ok: true, site: view(next), note: 'The site files and server code went back; the database rows, uploaded files and secrets did not (they are not versioned with the files).' };
    },
    async setLive(slugRaw, version) {
      const site = await need(slugRaw); const n = Number(version);
      if (!(site.versions || []).includes(n)) throw Object.assign(new Error(`${site.slug} has no version ${n}.`), { status: 404 });
      const next = { ...site, status: 'live', live: n, updatedAt: Date.now(), liveHistory: pushHistory(site.liveHistory, n) };
      await putJson(bucket, SITE_KEY(site.slug), next); return { ok: true, site: view(next) };
    },
    async unpublish(slugRaw) { const site = await need(slugRaw); const next = { ...site, status: 'offline', updatedAt: Date.now() }; await putJson(bucket, SITE_KEY(site.slug), next); return { ok: true, site: view(next) }; },
    async remove(slugRaw) {
      const site = await need(slugRaw);
      const { objects } = await bucket.list({ prefix: `sites/${site.slug}/` });
      await bucket.delete(objects.map((o) => o.key));
      return { ok: true, deleted: objects.length };
    },
    /** Password, private previews, public. input as accessSettings takes it. */
    async setAccess(slugRaw, input = {}) {
      const site = await need(slugRaw);
      const r = await accessSettings(input, site.access || null);
      if (r.error) throw Object.assign(new Error(r.error), { status: 400 });
      const next = { ...site, updatedAt: Date.now() }; if (r.access) next.access = r.access; else delete next.access;
      await putJson(bucket, SITE_KEY(site.slug), next);
      return { ok: true, access: accessWords(r.access) };
    },
    async reviewLink(slugRaw, { version = 0, hours = 72 } = {}) {
      const site = await need(slugRaw);
      if (!site.access) throw Object.assign(new Error('The site is public; a review link is only needed once it is private (setAccess).'), { status: 400 });
      const h = Math.max(1, Math.min(ACCESS_LIMITS.maxReviewHours, Number(hours) || 72));
      const tok = await reviewToken(site.access, site.slug, { version, expiresAt: Date.now() + h * 3600_000 });
      const u = new URL(version ? U.version(site.slug, version) : U.live(site.slug)); u.searchParams.set(REVIEW_PARAM, tok);
      return { ok: true, url: u.toString(), expiresInHours: h };
    },
    /** A/B test: split visitors between the live version and version b (percent to b). split 0 or b null ends it. */
    async abTest(slugRaw, { b = null, split = 50 } = {}) {
      const site = await need(slugRaw);
      const next = { ...site, updatedAt: Date.now() };
      if (!b || !Number(split)) delete next.ab;
      else { if (!(site.versions || []).includes(Number(b)) || Number(b) === site.live) throw Object.assign(new Error('b is a kept version other than the live one.'), { status: 400 }); next.ab = { b: Number(b), split: Math.min(100, Math.max(1, Number(split))) }; }
      await putJson(bucket, SITE_KEY(site.slug), next); return { ok: true, ab: next.ab || null };
    },
    async setVerify(slugRaw, { google = null } = {}) {
      const site = await need(slugRaw);
      if (google && !/^google[0-9a-f]{16}$/.test(google)) throw Object.assign(new Error('google is the verification file name without .html (google + 16 hex).'), { status: 400 });
      const next = { ...site, verify: { ...(site.verify || {}), ...(google ? { google } : {}) } };
      await putJson(bucket, SITE_KEY(site.slug), next); return { ok: true };
    },
    /** Point a custom hostname at a site (DNS is the operator's job: the hostname must reach this runtime). */
    async mapHost(slugRaw, hostname) {
      const site = await need(slugRaw); const h = String(hostname || '').trim().toLowerCase();
      if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)) throw Object.assign(new Error(`"${h}" is not a hostname such as www.example.com.`), { status: 400 });
      await putJson(bucket, HOST_KEY(h), { v: 1, hostname: h, slug: site.slug, at: Date.now() });
      return { ok: true, hostname: h, slug: site.slug };
    },
  };
}
