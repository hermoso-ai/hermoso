
import path from 'node:path';
import os from 'node:os';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, copyFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { getTemplate, listTemplates, loadErrors } from './templates/registry.mjs';
import { preflightCopy, setAssetHosts } from './templates/preflight.mjs';
import { applyTemplateChrome } from './lib/template-chrome-words.mjs';
import { templatePhotoRefusal, imageSizeOfUri } from './lib/photo-fit.mjs';
import { normalizeInlineImage } from './lib/inline-image-ref.mjs';
import { judgeEgressHost } from './lib/chrome-egress.mjs';

const execFileP = promisify(execFile);

export { getTemplate, listTemplates, loadErrors };

const CHROME_CANDIDATES = () => [
  process.env.CHROME_PATH,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

/** Find a Chrome / Chromium binary: CHROME_PATH, then common install paths, then a puppeteer browser cache. */
export function findChrome() {
  for (const p of CHROME_CANDIDATES()) if (existsSync(p)) return p;
  const cache = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
  try {
    for (const ver of readdirSync(cache).sort().reverse()) {
      for (const sub of readdirSync(path.join(cache, ver))) {
        const base = path.join(cache, ver, sub);
        for (const rel of ['chrome', 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome.exe']) {
          if (existsSync(path.join(base, rel))) return path.join(base, rel);
        }
      }
    }
  } catch {}
  return null;
}

const IMAGE_KEY = /image|logo|photo|src|background|icon|screen/i;
const MAX_FETCH_BYTES = 25 * 1024 * 1024;
const EXT_BY_MIME = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

/** Fetch a public URL with the SSRF guard applied to every redirect hop. Returns { buf, mime }. */
export async function fetchPublic(url, { fetchImpl = globalThis.fetch, accept = /^(image|video)\//, maxBytes = MAX_FETCH_BYTES, lookup } = {}) {
  let u = new URL(url);
  for (let hop = 0; hop < 5; hop++) {
    if (!/^https?:$/.test(u.protocol)) throw new Error(`refusing to fetch ${u.protocol} URL`);
    const j = await judgeEgressHost(u.hostname, lookup ? { lookup } : undefined);
    if (!j.ok) throw new Error(`refusing to fetch ${u.hostname}: ${j.reason}`);
    const res = await fetchImpl(u, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
    if (!res.ok) throw new Error(`fetching ${u.hostname} answered HTTP ${res.status}`);
    const mime = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!accept.test(mime)) throw new Error(`${u.hostname} returned ${mime || 'no content type'}, not a picture`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) throw new Error(`the file at ${u.hostname} is empty or too large`);
    return { buf, mime };
  }
  throw new Error('too many redirects');
}

async function saveInto(outDir, buf, ext) {
  const name = `asset-${createHash('sha1').update(buf).digest('hex').slice(0, 16)}.${ext}`;
  const file = path.join(outDir, name);
  if (!existsSync(file)) await writeFile(file, buf);
  return `/generated/${name}`;
}

/**
 * Make every image field in `config` local to `outDir`. Mutates and returns { config, notes }.
 * @param {object} config
 * @param {string} outDir
 * @param {object} [opts] { fetchImpl, allowLocalFiles=true, lookup }
 */
export async function localizeImages(config, outDir, { fetchImpl = globalThis.fetch, allowLocalFiles = true, lookup } = {}) {
  const notes = [];
  const one = async (v, key) => {
    if (typeof v !== 'string' || !v) return v;
    if (/^data:/i.test(v)) {
      const n = normalizeInlineImage(v);
      if (n.dropped) { notes.push(`An inline picture (${key}) was incomplete and was left out.`); return ''; }
      return n.url;
    }
    if (v.startsWith('/generated/')) return v;
    if (/^https?:\/\//i.test(v)) {
      try {
        const { buf, mime } = await fetchPublic(v, { fetchImpl, lookup });
        return await saveInto(outDir, buf, EXT_BY_MIME[mime] || 'bin');
      } catch (e) {
        if (/logo/i.test(key)) { notes.push(`The logo could not be fetched (${e.message}); the brand name is shown instead.`); return ''; }
        throw Object.assign(new Error(`The picture for "${key}" could not be fetched: ${e.message}`), { status: 400 });
      }
    }
    if (allowLocalFiles && path.isAbsolute(v) && existsSync(v)) {
      const ext = path.extname(v).slice(1).toLowerCase() || 'bin';
      const name = `asset-${createHash('sha1').update(v + (await stat(v)).mtimeMs).digest('hex').slice(0, 16)}.${ext}`;
      const dest = path.join(outDir, name);
      if (!existsSync(dest)) await copyFile(v, dest);
      return `/generated/${name}`;
    }
    return v;
  };
  const walk = async (o) => {
    if (!o || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v === 'string' && (IMAGE_KEY.test(k) || (k === 'video' && o.type === 'clip'))) o[k] = await one(v, k);
      else if (Array.isArray(v) && IMAGE_KEY.test(k)) {
        for (let i = 0; i < v.length; i++) { if (typeof v[i] === 'string') v[i] = await one(v[i], k); else await walk(v[i]); }
      } else if (v && typeof v === 'object') await walk(v);
    }
  };
  await walk(config);
  return { config, notes };
}

async function imageDims(outDir, src) {
  if (/^data:/i.test(src)) return imageSizeOfUri(src);
  if (!src.startsWith('/generated/')) return null;
  try {
    const { stdout } = await execFileP('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(outDir, path.basename(src))]);
    const [w, h] = stdout.trim().split(',').map(Number);
    return w > 0 && h > 0 ? { w, h } : null;
  } catch { return null; }
}

/**
 * Render one template.
 * @param {string} id               template id (see listTemplates()); falls back to config.template
 * @param {object} config           the template's config (see each module's header and `slots`)
 * @param {object} [opts]
 * @param {string} [opts.outDir]    where outputs (and localized pictures) go; default a fresh temp dir
 * @param {string} [opts.chromePath] Chrome binary; default findChrome()
 * @param {object} [opts.brand]     { name, domain, logo, colors, fonts } — used by end cards and custom designs
 * @param {string} [opts.language]  the ad's language, for the words a template draws itself ("Delivered", "now")
 * @param {Function} [opts.fitCopy] async (text, { maxChars, slot }) => shorter text | null — rewrites a line that
 *                                  still overflows its box after the font step-down (e.g. a text-model call)
 * @param {object} [opts.beats]     a measured beat grid (lib/motion-beats.mjs measureTrackBeats) for beat-synced cuts
 * @param {Function} [opts.fetchImpl] fetch used to localize remote pictures
 * @param {string[]} [opts.assetHosts] extra host names a template may fetch a logo from at render time (added to the
 *                                  process-wide list; see setAssetHosts and HERMOSO_ALLOWED_ASSET_HOSTS). Empty by default.
 * @returns {Promise<{ template, kind, video?, image?, images?, durationSeconds?, notes: string[], copyNotes: object[], raw }>}
 */
export async function renderTemplate(id, config = {}, opts = {}) {
  const wanted = String(id || config?.template || '').trim();
  if (!wanted) throw Object.assign(new Error(`Name a template. Available: ${listTemplates().map((t) => t.id).join(', ')}.`), { status: 400 });
  const tpl = getTemplate(wanted);
  if (!tpl) throw Object.assign(new Error(`"${wanted}" is not an ad template. Available: ${listTemplates().map((t) => t.id).join(', ')}.`), { status: 400 });
  const cfg = JSON.parse(JSON.stringify({ ...config, template: config.template || wanted }));
  if (tpl.validate && !tpl.validate(cfg)) {
    const slots = (tpl.slots || []).map((s) => s.key).join(', ');
    throw Object.assign(new Error(`The ${tpl.label} config is incomplete.${slots ? ` Its fields: ${slots}.` : ''}`), { status: 400 });
  }
  if (opts.assetHosts) setAssetHosts(opts.assetHosts);
  const chromePath = opts.chromePath || findChrome();
  if (!chromePath) throw Object.assign(new Error('No Chrome found. Install Chrome/Chromium or set CHROME_PATH.'), { status: 501 });
  const outDir = path.resolve(opts.outDir || path.join(os.tmpdir(), `ad-templates-${Date.now().toString(36)}`));
  await mkdir(outDir, { recursive: true });

  const brand = { ...(opts.brand || {}) };
  const notes = [];
  if (brand.logo) {
    const b = { logo: brand.logo };
    notes.push(...(await localizeImages(b, outDir, opts)).notes);
    brand.logo = b.logo;
  }
  notes.push(...(await localizeImages(cfg, outDir, opts)).notes);
  if (opts.language) applyTemplateChrome(tpl.id, cfg, opts.language);

  const refusal = await templatePhotoRefusal(tpl, cfg, (s) => imageDims(outDir, s));
  if (refusal) throw Object.assign(new Error(refusal), { status: 400 });

  let copyNotes = [];
  try { copyNotes = preflightCopy(cfg, tpl.slots); } catch {}

  const kind = typeof tpl.kindFor === 'function' ? tpl.kindFor(cfg) : tpl.kind;
  const raw = await tpl.render({
    config: cfg, brand, chromePath, genDir: outDir,
    ...(opts.fitCopy ? { fitCopy: opts.fitCopy } : {}),
    ...(opts.beats ? { beats: opts.beats, track: opts.track || '' } : {}),
  });
  const abs = (p) => (p ? path.resolve(outDir, p) : undefined);
  return {
    template: tpl.id,
    kind,
    ...(raw.videoPath ? { video: abs(raw.videoPath) } : {}),
    ...(raw.imagePath ? { image: abs(raw.imagePath) } : {}),
    ...(raw.imagePaths ? { images: raw.imagePaths.map(abs) } : {}),
    ...(raw.durationSeconds != null ? { durationSeconds: raw.durationSeconds } : {}),
    notes: [...notes, ...(Array.isArray(raw.notes) ? raw.notes : [])],
    copyNotes,
    outDir,
    raw,
  };
}

export {
  DANGLING_TAIL, endsDangling, NEVER_END_TAIL, popNeverEndTail, noWidow, completePhrase, dedupeUrls, distributeImages,
  validateSlots, slotsSummary, applyPath, preflightCopy, fitInPage, fitTextToBox, remoteDataURI, imageDataURI,
  logoPlateInPage, endCardPalette, endCardWanted, endCardConfig, setAssetHosts, assetHostAllowed,
} from './templates/preflight.mjs';
export { resolveFont, resolveFontStack, resolveFontLive, resolveFontStackLive, GOOGLE_FONTS } from './templates/font-map.mjs';
export { CARD_KINDS, normalizeCard, cardHtml } from './templates/overlays/cards.mjs';
export { photoPlacement, photoTooSmall, templatePhotoRefusal, PHOTO_MIN_EDGE } from './lib/photo-fit.mjs';
export { templateChrome, applyTemplateChrome } from './lib/template-chrome-words.mjs';
export { validateMotionSpec, MOTION_SPEC_HELP, MOTION_LIMITS } from './lib/motion-spec.mjs';
export { measureTrackBeats, beatSyncSpec } from './lib/motion-beats.mjs';
export { normalizeMoves, movePrompt, applyClips } from './lib/motion-moves.mjs';
export { resolveTextStyle, textStyleOrNull, TEXT_STYLE_PRESETS, TEXT_STYLE_PRESET_IDS, TEXT_FONTS } from './lib/text-style.mjs';
export { SLIDE_LOOKS, SLIDE_LOOK_IDS } from './lib/native-text.mjs';
export { normalizeInlineImage } from './lib/inline-image-ref.mjs';
export { replaceImageSlotRefs, replaceConfigImageRefs, configImageRefs } from './lib/html-image-refs.mjs';
export { judgeEgressHost, chromeEgressArgs } from './lib/chrome-egress.mjs';
export { isPrivateAddr } from './lib/private-addr.mjs';
export { setAppIcon } from './lib/app-icons.mjs';
