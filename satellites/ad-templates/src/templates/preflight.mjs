
export const DANGLING_TAIL = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'with', 'without',
  'your', 'my', 'our', 'their', 'its', 'his', 'her', 'any', 'no', 'some', 'every', 'each',
  'this', 'that', 'these', 'those', 'at', 'by', 'from', 'as', 'is', 'are', 'was', 'were',
  'be', 'been', 'it', 'you', 'we', 'they', 'if', 'so', 'than', 'then', 'into', 'onto',
  'over', 'under', 'up', 'out', 'off', 'per', 'via', 'about', 'up-to', '&', 'plus', 'more',
]);

const wordsOf = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
const bareWord = (w) => String(w || '').toLowerCase().replace(/[^a-z&-]/g, '');

export function endsDangling(text) {
  const w = wordsOf(text);
  if (!w.length) return false;
  return DANGLING_TAIL.has(bareWord(w[w.length - 1]));
}

export const NEVER_END_TAIL = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'of', 'to', 'in', 'on', 'at', 'by', 'for',
  'from', 'with', 'without', 'into', 'onto', 'per', 'via', 'about', 'than', 'as',
  'your', 'my', 'our', 'their', 'its', 'his', 'her', 'whose',
  'any', 'every', 'each', 'some', 'no', '&', 'plus',
]);

export function popNeverEndTail(text) {
  const w = wordsOf(text);
  while (w.length > 1 && NEVER_END_TAIL.has(bareWord(w[w.length - 1]))) w.pop();
  const out = w.join(' ');
  return out || String(text ?? '').trim();
}

export function noWidow(text) {
  const norm = String(text ?? '').replace(/\s+/g, ' ').trim();
  const w = norm.split(' ').filter(Boolean);
  if (w.length < 3) return norm;
  const tail = w[w.length - 2] + w[w.length - 1];
  if (tail.length > 16) return norm;
  return w.slice(0, -1).join(' ') + ' ' + w[w.length - 1];
}

export function completePhrase(raw, { maxWords = Infinity, maxChars = Infinity } = {}) {
  const norm = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!norm) return { text: '', clamped: false };
  const w = wordsOf(norm);
  if (w.length <= maxWords && norm.length <= maxChars) return { text: norm, clamped: false };
  let out = w.slice(0, Number.isFinite(maxWords) ? maxWords : w.length);
  while (out.length > 1 && out.join(' ').length > maxChars) out.pop();
  while (out.length > 1 && DANGLING_TAIL.has(bareWord(out[out.length - 1]))) out.pop();
  let text = out.join(' ');
  if (!text || text.length > maxChars) text = norm.slice(0, maxChars).replace(/\s+\S*$/, '').trim() || norm.slice(0, maxChars).trim();
  return { text, clamped: text !== norm };
}

export function dedupeUrls(arr) {
  const seen = new Set(); const out = [];
  for (const u of Array.isArray(arr) ? arr : []) {
    const s = typeof u === 'string' ? u.trim() : '';
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

export function distributeImages(available, n) {
  const pool = dedupeUrls(available);
  const images = [];
  for (let i = 0; i < n; i++) images.push(pool.length ? pool[i % pool.length] : null);
  return { images, distinct: pool.length, reused: pool.length > 0 && pool.length < n };
}

export function validateSlots(slots) {
  if (!Array.isArray(slots) || !slots.length) return false;
  return slots.every((s) => s && typeof s.key === 'string' && s.key && Number.isFinite(s.maxChars) && s.maxChars > 0);
}
export function slotsSummary(slots) {
  return (Array.isArray(slots) ? slots : [])
    .map((s) => `${s.label || s.key} ≤${s.maxChars} chars${s.maxWords ? `/≤${s.maxWords} words` : ''}`)
    .join(', ');
}

export function applyPath(obj, path, fn) {
  const parts = String(path).split('.');
  const walk = (node, i) => {
    if (node == null || i >= parts.length) return;
    let key = parts[i];
    const isArr = key.endsWith('[]');
    if (isArr) key = key.slice(0, -2);
    const isLeaf = i === parts.length - 1;
    const target = key ? node[key] : node;
    if (isArr) {
      if (!Array.isArray(target)) return;
      for (let j = 0; j < target.length; j++) {
        if (isLeaf) { if (typeof target[j] === 'string') target[j] = fn(target[j]); }
        else walk(target[j], i + 1);
      }
    } else if (isLeaf) {
      if (typeof node[key] === 'string') node[key] = fn(node[key]);
    } else {
      walk(node[key], i + 1);
    }
  };
  walk(obj, 0);
  return obj;
}

export function preflightCopy(config, slots) {
  const notes = [];
  for (const s of Array.isArray(slots) ? slots : []) {
    if (!s || !s.path || s.clamp === false) continue;
    applyPath(config, s.path, (v) => {
      const { text, clamped } = completePhrase(v, { maxChars: s.maxChars, maxWords: s.maxWords });
      const final = popNeverEndTail(text);
      if (clamped || final !== text) notes.push({ slot: s.key, from: String(v).slice(0, 48), to: final });
      return final;
    });
  }
  return notes;
}

export function fitInPage(targets) {
  const report = { fitted: [], overflow: [] };
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  for (const t of targets || []) {
    const nodes = Array.prototype.slice.call(document.querySelectorAll(t.sel));
    for (let idx = 0; idx < nodes.length; idx++) {
      const el = nodes[idx];
      const restore = [];
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.display === 'none') { restore.push([p, p.style.display]); p.style.display = 'block'; }
      }
      const fits = () => {
        if (el.scrollWidth > el.clientWidth + 1) return false;
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 || r.left < -1) return false;
        if (r.bottom > vh + 1) return false;
        if (t.maxBottom && r.bottom > t.maxBottom + 1) return false;
        return true;
      };
      const startPx = parseFloat(getComputedStyle(el).fontSize) || 0;
      const floor = t.floorPx || Math.max(24, Math.round(startPx * 0.55));
      let px = startPx; let stepped = false;
      while (px > floor && !fits()) { px = Math.max(floor, px - 2); el.style.fontSize = px + 'px'; stepped = true; }
      if (stepped && Math.round(px) !== Math.round(startPx)) report.fitted.push({ slot: t.slot || t.sel, sel: t.sel, fromPx: Math.round(startPx), toPx: Math.round(px) });
      if (!fits()) report.overflow.push({ slot: t.slot || t.sel, sel: t.sel, nodeIndex: idx, text: (el.textContent || '').trim().slice(0, 80), px: Math.round(px), boxW: Math.round(el.clientWidth) });
      for (let k = 0; k < restore.length; k++) restore[k][0].style.display = restore[k][1];
    }
  }
  return report;
}

export async function fitTextToBox(page, targets) {
  try { return await page.evaluate(fitInPage, targets); }
  catch { return { fitted: [], overflow: [] }; }
}

const ASSET_HOSTS = new Set();
const hostOf = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
export function setAssetHosts(hosts = []) { for (const h of [].concat(hosts || [])) { const n = hostOf(h); if (n) ASSET_HOSTS.add(n); } }
const envHosts = () => ['HERMOSO_ALLOWED_ASSET_HOSTS', 'AD_TEMPLATES_ASSET_HOSTS']
  .flatMap((k) => String(process.env[k] || '').split(',')).map(hostOf).filter(Boolean);
/** Is `host` an allowed asset host (setAssetHosts, `assetHosts`, or the env var)? */
export const assetHostAllowed = (host) => {
  const h = hostOf(host);
  if (!h) return false;
  return ASSET_HOSTS.has(h) || envHosts().includes(h);
};
export async function remoteDataURI(src) {
  let u; try { u = new URL(String(src || '')); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (!assetHostAllowed(u.hostname)) return null;
  try {
    const res = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const mime = String(res.headers.get('content-type') || '').split(';')[0].trim();
    if (!/^image\//.test(mime)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

export async function imageDataURI(src, genDir) {
  if (!src || typeof src !== 'string') return null;
  if (src.startsWith('data:')) return /^data:image\//i.test(src) ? src : null;
  if (!src.startsWith('/generated/')) return remoteDataURI(src);
  if (!genDir) return null;
  try {
    const { readFile } = await import('node:fs/promises');
    const { join, basename } = await import('node:path');
    const file = join(genDir, basename(src.split('?')[0]));
    const buf = await readFile(file);
    const ext = (file.split('.').pop() || 'png').toLowerCase();
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch { return null; }
}

export function logoPlateInPage(bgHex, selector, onImg = false, minRatio = 3) {
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const ratio = (x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  const hexL = (hex) => { const h = String(hex).replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16); return L((n >> 16) & 255, (n >> 8) & 255, n & 255); };
  const bgOf = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(p).backgroundColor || '');
      if (!m) continue; const v = m[1].split(',').map((x) => parseFloat(x));
      if (v.length < 4 || v[3] > 0.9) return L(v[0], v[1], v[2]);
    }
    return L(255, 255, 255);
  };
  const out = [];
  for (const img of Array.prototype.slice.call(document.querySelectorAll(selector || '.logo img'))) {
    try {
      let sized = false;
      if (!img.getBoundingClientRect().width) {
        const cs = getComputedStyle(img), mh = parseFloat(cs.maxHeight), mw = parseFloat(cs.maxWidth);
        let ar = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
        const m = /^data:image\/svg\+xml;base64,(.*)$/i.exec(img.currentSrc || img.src || '');
        if (m) { try { const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(atob(m[1])); if (vb && +vb[2]) ar = +vb[1] / +vb[2]; } catch {} }
        let hpx = Number.isFinite(mh) ? mh * 0.8 : 160;
        if (ar && Number.isFinite(mw) && hpx * ar > mw) hpx = mw / ar;
        img.style.height = Math.round(hpx) + 'px'; img.style.width = ar ? Math.round(hpx * ar) + 'px' : 'auto'; sized = true;
      }
      const w = Math.max(1, Math.min(400, img.naturalWidth || 400)), hh = Math.max(1, Math.round(w * ((img.naturalHeight || 1) / (img.naturalWidth || 1))));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
      const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, w, hh);
      const d = cx.getImageData(0, 0, w, hh).data;
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < d.length; i += 4) { const al = d[i + 3] / 255; if (al < 0.5) continue; r += d[i] * al; g += d[i + 1] * al; b += d[i + 2] * al; a += al; }
      if (!a) { out.push({ plated: false, contrast: null, plate: null, sized }); continue; }
      const Lm = L(r / a, g / a, b / a);
      const Lbg = bgHex ? hexL(bgHex) : bgOf(img);
      const contrast = ratio(Lm, Lbg);
      const plated = contrast < (+minRatio > 0 ? +minRatio : 3);
      let plate = null;
      if (plated && onImg) {
        plate = ratio(Lm, 1) >= ratio(Lm, L(20, 20, 20)) ? '#FFFFFF' : '#141414';
        const ih = img.getBoundingClientRect().height || 60;
        Object.assign(img.style, { background: plate, padding: `${Math.round(ih * 0.22)}px ${Math.round(ih * 0.3)}px`, borderRadius: `${Math.round(ih * 0.16)}px`, boxSizing: 'content-box' });
        img.setAttribute('data-plated', '');
      } else if (plated && img.parentElement) {
        plate = ratio(Lm, 1) >= ratio(Lm, L(20, 20, 20)) ? '#FFFFFF' : '#141414';
        const pre = img.getBoundingClientRect(), ih = pre.height || 60, wrap = img.parentElement;
        wrap.classList.add('plate');
        Object.assign(wrap.style, { background: plate, padding: `${Math.round(ih * 0.26)}px ${Math.round(ih * 0.34)}px`, borderRadius: `${Math.round(ih * 0.16)}px`,
          display: 'inline-flex', width: 'fit-content', maxWidth: '100%', flex: '0 0 auto', alignItems: 'center', justifyContent: 'center', boxShadow: '0 12px 32px rgba(0,0,0,.22)' });
        if (pre.width && img.getBoundingClientRect().width < pre.width * 0.9) { img.style.width = Math.round(pre.width) + 'px'; img.style.height = Math.round(pre.height) + 'px'; }
      }
      out.push({ plated, contrast: Math.round(contrast * 100) / 100, plate, sized });
    } catch { out.push({ plated: false, contrast: null, plate: null, sized: false }); }
  }
  return out;
}

const _luma = (h) => { const x = String(h).slice(1); const n = parseInt(x.length === 3 ? x.split('').map(c => c + c).join('') : x, 16); return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255); };
export function endCardPalette(ec, relLuma = _luma) {
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(String(ec?.color || '').trim()) ? ec.color.trim() : '';
  const luma = hex ? relLuma(hex) : 999;
  const bg = hex && luma < 90 ? hex : '#141414';
  const fg = '#ffffff';
  const accent = hex && luma >= 90 ? hex : '#ffffff';
  const accentInk = relLuma(accent) >= 128 ? '#141414' : '#ffffff';
  return { bg, fg, accent, accentInk };
}

export function endCardWanted(config) {
  const ec = config && config.endCard;
  return !!(ec && typeof ec === 'object' && !Array.isArray(ec) && ec.off !== true);
}

/**
 * The end-card fields a template draws: config.endCard over the brand's name, domain and logo.
 * @param {object} config  the template config (its endCard, when present)
 * @param {object} [brand] { name, domain, logo }
 * @returns {object}
 */
export function endCardConfig(config, brand) {
  const b = brand && typeof brand === 'object' ? brand : {};
  const ec = { name: b.name, domain: b.domain, ...((config && config.endCard) || {}) };
  if (typeof ec.logo !== 'string' && typeof b.logo === 'string' && b.logo) ec.logo = b.logo;
  return ec;
}
