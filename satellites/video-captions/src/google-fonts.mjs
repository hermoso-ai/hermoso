import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const GOOGLE_FAMILY_RE = /^[A-Za-z0-9][A-Za-z0-9 ]{0,49}$/;
export const GOOGLE_FONT_CACHE = path.join(tmpdir(), 'hm-gfonts');
const FACE_MAX = 3 * 1024 * 1024, FAMILY_MAX = 16 * 1024 * 1024;
const REG = new Map();
const INFLIGHT = new Map();
const err = (m, status = 400) => Object.assign(new Error(m), { status, _userInput: status === 400 });
const slug = (f) => f.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const titleCase = (f) => f.replace(/\b([a-z])/g, (m) => m.toUpperCase());

/** The registered faces for a family, or null when it has not been fetched in this process. Sync, for renderers. */
export function googleFontFaces(family) { return REG.get(String(family || '').trim().toLowerCase()) || null; }

/** Parse the v1 CSS API's @font-face blocks. Pure, exported for tests. */
export function parseFontFaceCss(css) {
  const out = [];
  for (const m of String(css || '').matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const b = m[1];
    const fam = /font-family:\s*'([^']+)'/.exec(b)?.[1];
    const style = /font-style:\s*(\w+)/.exec(b)?.[1] || 'normal';
    const weight = +(/font-weight:\s*(\d+)/.exec(b)?.[1] || 400);
    const url = /src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)\s]+)\)/.exec(b)?.[1];
    if (fam && url) out.push({ family: fam, style: style === 'italic' ? 'italic' : 'normal', weight, url });
  }
  return out;
}

async function fetchCss(name, fetchImpl) {
  const q = encodeURIComponent(name).replace(/%20/g, '+');
  const r = await fetchImpl(`https://fonts.googleapis.com/css?family=${q}:300,400,500,600,700,800,900,400i,700i`, { headers: { 'User-Agent': 'hermoso-fonts/1' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (r.status === 400 || r.status === 404) return null;
  if (!r.ok) throw err(`Google Fonts answered HTTP ${r.status} for "${name}".`, 502);
  return await r.text();
}

const _famCache = new Map();
export async function googleFamilyName(name, { fetchImpl = fetch } = {}) {
  const want = String(name || '').replace(/\s+/g, ' ').trim();
  if (!GOOGLE_FAMILY_RE.test(want)) return null;
  const key = want.toLowerCase();
  if (_famCache.has(key)) return _famCache.get(key);
  try {
    let css = await fetchCss(want, fetchImpl);
    if (css == null && titleCase(want) !== want) css = await fetchCss(titleCase(want), fetchImpl);
    const fam = parseFontFaceCss(css)[0]?.family || null;
    if (_famCache.size >= 2000) _famCache.clear();
    _famCache.set(key, fam);
    return fam;
  } catch { return undefined; }
}

/**
 * Fetch (once) and register a Google Fonts family. Returns the registry entry. A name Google does not have is a 400
 * naming it; a network failure is a 502 (a font we could not reach is not a font that does not exist).
 */
export async function ensureGoogleFont(family, { fetchImpl = fetch } = {}) {
  const want = String(family || '').replace(/\s+/g, ' ').trim();
  if (!GOOGLE_FAMILY_RE.test(want)) throw err(`"${family}" is not a font family name (letters, digits and spaces only).`);
  const key = want.toLowerCase();
  if (REG.has(key)) return REG.get(key);
  if (INFLIGHT.has(key)) return INFLIGHT.get(key);
  const p = (async () => {
    const dir = path.join(GOOGLE_FONT_CACHE, slug(want));
    try {
      const files = (await readdir(dir)).filter((f) => f.endsWith('.ttf'));
      const meta = JSON.parse(await readFile(path.join(dir, 'family.json'), 'utf8'));
      if (files.length && meta?.family && Array.isArray(meta.faces)) { const e = { family: meta.family, dir, faces: meta.faces.map((f) => ({ ...f, file: path.join(dir, path.basename(f.file)) })) }; REG.set(key, e); return e; }
    } catch {  }
    let css = await fetchCss(want, fetchImpl);
    if (css == null && titleCase(want) !== want) css = await fetchCss(titleCase(want), fetchImpl);
    const faces = parseFontFaceCss(css);
    if (!faces.length) throw err(`Google Fonts has no family called "${want}". Check the spelling at fonts.google.com, or use one of the built-in faces (sans, serif, elegant, condensed, hand).`);
    await mkdir(dir, { recursive: true });
    const kept = []; let total = 0;
    for (const f of faces) {
      const r = await fetchImpl(f.url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > FACE_MAX || total + buf.length > FAMILY_MAX) continue;
      total += buf.length;
      const file = path.join(dir, `${f.weight}${f.style === 'italic' ? 'i' : ''}.ttf`);
      await writeFile(file, buf);
      kept.push({ weight: f.weight, style: f.style, file });
    }
    if (!kept.length) throw err(`Couldn't download the "${want}" font files from Google Fonts.`, 502);
    const e = { family: faces[0].family, dir, faces: kept };
    await writeFile(path.join(dir, 'family.json'), JSON.stringify({ family: e.family, faces: kept.map((k) => ({ ...k, file: path.basename(k.file) })) })).catch(() => {});
    REG.set(key, e);
    return e;
  })();
  INFLIGHT.set(key, p);
  try { return await p; } finally { INFLIGHT.delete(key); }
}

const _b64 = new Map();
/** @font-face rules (data: URIs) for a registered family, or '' when it is not registered. Sync. */
export function googleFontFaceCss(family, cssFamily = null) {
  const e = googleFontFaces(family);
  if (!e) return '';
  return e.faces.map((f) => {
    if (!_b64.has(f.file)) { try { _b64.set(f.file, readFileSync(f.file).toString('base64')); } catch { _b64.set(f.file, null); } }
    const d = _b64.get(f.file);
    return d ? `@font-face{font-family:'${cssFamily || e.family}';src:url(data:font/ttf;base64,${d}) format('truetype');font-weight:${f.weight};font-style:${f.style}}` : '';
  }).join('');
}
