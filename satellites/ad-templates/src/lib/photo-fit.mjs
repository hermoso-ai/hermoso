
export const PHOTO_MAX_UPSCALE = 1.5;
export const PHOTO_MIN_KEEP = 0.62;
export const PHOTO_MIN_EDGE = 320;

/** The pixel size of an image from its own header bytes (PNG, JPEG, WebP, GIF), or null when it cannot tell. Pure. */
export function imageSizeOf(buf) {
  if (!buf || buf.length < 24) return null;
  const u32be = (o) => buf.readUInt32BE(o), u16be = (o) => buf.readUInt16BE(o), u16le = (o) => buf.readUInt16LE(o);
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { w: u32be(16), h: u32be(20) };
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return { w: u16le(6), h: u16le(8) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o + 9 < buf.length) {
      if (buf[o] !== 0xff) { o++; continue; }
      const m = buf[o + 1];
      if (m === 0xff) { o++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16be(o + 7), h: u16be(o + 5) };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { o += 2; continue; }
      o += 2 + u16be(o + 2);
    }
    return null;
  }
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buf.toString('latin1', 12, 16);
    if (kind === 'VP8X' && buf.length >= 30) return { w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
    if (kind === 'VP8L' && buf.length >= 25) return { w: 1 + (u16le(21) & 0x3fff), h: 1 + (((u16le(22) >> 6) | (buf[24] << 2)) & 0x3fff) };
    if (kind === 'VP8 ' && buf.length >= 30) return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
  }
  return null;
}

/** The size of a raster data: URI, or null (an SVG has no pixel limit; anything unreadable is "could not tell"). Pure. */
export function imageSizeOfUri(uri) {
  const m = /^data:image\/([a-z0-9.+-]+);base64,/i.exec(String(uri || '').slice(0, 80));
  if (!m || /svg/i.test(m[1])) return null;
  const at = String(uri).indexOf(',') + 1;
  try { return imageSizeOf(Buffer.from(String(uri).slice(at, at + 400000), 'base64')); } catch { return null; }
}

/**
 * Where a photo goes in a frame.
 *   box:    the area it would fill, in device pixels (over-scan included)
 *   motion: the largest scale its move reaches (a Ken-Burns push)
 *   stage:  the area a framed photo may take, in device pixels
 *   framedMotion: the largest scale a framed photo's own move reaches
 * Returns { mode: 'full' } or { mode: 'framed', w, h } with the framed size in device pixels. dims null (could not tell) is framed at
 * the stage's own size: nothing is known about the pixels, and the whole photo is the safe way to show it.
 */
export function photoPlacement(dims, { box, motion = 1, stage, framedMotion = 1 } = {}) {
  if (!dims || !(dims.w > 0 && dims.h > 0)) return { mode: 'framed', w: stage.w, h: stage.h, known: false };
  const cover = Math.max(box.w / dims.w, box.h / dims.h);
  const upscale = cover * motion;
  const keep = Math.min((box.w / dims.w) / cover, (box.h / dims.h) / cover);
  if (upscale <= PHOTO_MAX_UPSCALE && keep >= PHOTO_MIN_KEEP) return { mode: 'full', upscale, keep, known: true };
  const s = Math.min(stage.w / dims.w, stage.h / dims.h, PHOTO_MAX_UPSCALE / framedMotion);
  return { mode: 'framed', w: Math.round(dims.w * s), h: Math.round(dims.h * s), scale: s, upscale, keep, known: true, resolutionLimited: upscale > PHOTO_MAX_UPSCALE };
}

export const photoTooSmall = (dims) => !!dims && Math.max(dims.w, dims.h) < PHOTO_MIN_EDGE;

/** One plain sentence for a photo that cannot work, said before anything renders. */
export const PHOTO_TOO_SMALL_TEXT = (dims) => `This photo is only ${dims.w} x ${dims.h} pixels, too small to look sharp in this video, so nothing was made. Send a larger photo, at least ${PHOTO_MIN_EDGE} pixels on its longest side, and it will work.`;

/** What the result says when a photo is framed for its size, so nobody reads a frame as a mistake. */
export const PHOTO_FRAMED_NOTE = (dims) => `The photo is ${dims.w} x ${dims.h} pixels, so it sits in a frame instead of filling the screen, which keeps it sharp. A larger, taller photo can fill the whole screen.`;

/** The photo fields TEMPLATE.photoNeed names, off a config. */
export function photoNeedSources(need, config = {}) {
  if (!need) return [];
  const v = config[need.path];
  return (Array.isArray(v) ? v : [v]).filter((s) => typeof s === 'string' && s);
}

/**
 * The refusal for a template whose photo IS the ad, or '' to go ahead. Asked before anything renders, and again by the template itself
 * so no door skips it. Only when every photo it was handed is known to be too small: one usable photo makes the ad, and a size that
 * cannot be read is not a reason to refuse.
 */
export async function templatePhotoRefusal(tpl, config, readDims) {
  const need = tpl?.photoNeed;
  if (!need || config?.wordsOnly === true) return '';
  const srcs = photoNeedSources(need, config);
  if (!srcs.length) return '';
  const dims = await Promise.all(srcs.map((s) => Promise.resolve().then(() => readDims(s)).catch(() => null)));
  if (dims.some((d) => !d || !photoTooSmall(d))) return '';
  const biggest = dims.reduce((a, d) => (Math.max(d.w, d.h) > Math.max(a.w, a.h) ? d : a));
  return PHOTO_TOO_SMALL_TEXT(biggest);
}

/**
 * THE IN-PAGE BELT. window.__keepSharp(maxUp, motion) shrinks any picture the page paints past maxUp inside its own box. It reads the
 * layout box and the device scale rather than getBoundingClientRect, so a template's starting transform (a card parked off-screen, a
 * spring at scale 0) does not change the answer; `motion` is the move the template adds on top. Skipped on purpose: an SVG (no pixel limit),
 * a picture under a blur filter (the blur IS the design, a backdrop), anything marked data-keep-size, and a tiny mark where a logo or an
 * avatar reads fine soft. Returns what it changed, so a caller can name it in the result's notes.
 */
export const KEEP_SHARP_SCRIPT = `window.__keepSharp = function (maxUp, motion) {
  var limit = maxUp || ${PHOTO_MAX_UPSCALE}, move = motion || 1, dpr = window.devicePixelRatio || 1, changed = [];
  // The photo's own edge colour, averaged off a small copy. A tainted canvas (a remote picture in a custom design) or a see-through edge
  // leaves the box's own background showing, which is what happened before this ran.
  var edgeColour = function (im) {
    try {
      var N = 24, c = document.createElement('canvas'); c.width = c.height = N;
      var x = c.getContext('2d'); x.drawImage(im, 0, 0, N, N);
      var d = x.getImageData(0, 0, N, N).data, r = 0, g = 0, b = 0, a = 0, n = 0;
      for (var i = 0; i < N * N; i++) { var px = i % N, py = Math.floor(i / N); if (px && py && px < N - 1 && py < N - 1) continue; r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; a += d[i * 4 + 3]; n++; }
      if (a / n < 240) return '';
      return 'rgb(' + Math.round(r / n) + ',' + Math.round(g / n) + ',' + Math.round(b / n) + ')';
    } catch (e) { return ''; }
  };
  var blurred = function (el) { for (var n = el; n && n.nodeType === 1; n = n.parentElement) { if (/blur\\(/.test(getComputedStyle(n).filter || '')) return true; } return false; };
  Array.prototype.forEach.call(document.images, function (im) {
    if (!im.naturalWidth || !im.naturalHeight || im.hasAttribute('data-keep-size')) return;
    if (/^data:image\\/svg|\\.svg(\\?|#|$)/i.test(im.currentSrc || im.src || '')) return;
    // A picture waiting for its beat sits under display:none and has no box yet, so its hidden ancestors are shown for the measure.
    // data-show names the display an ancestor really uses (a grid lays its tiles out differently from a block).
    var hidden = [];
    for (var n = im; n && n.nodeType === 1; n = n.parentElement) { if (getComputedStyle(n).display === 'none') { hidden.push([n, n.style.display]); n.style.display = n.getAttribute('data-show') || 'block'; } }
    var bw = im.clientWidth, bh = im.clientHeight;
    hidden.forEach(function (h) { h[0].style.display = h[1]; });
    if (!bw || !bh || Math.max(bw, bh) * dpr < 160) return;
    if (blurred(im)) return;
    var fit = getComputedStyle(im).objectFit;
    var sx = bw / im.naturalWidth, sy = bh / im.naturalHeight;
    var paint = (fit === 'cover' ? Math.max(sx, sy) : fit === 'contain' || fit === 'scale-down' ? Math.min(sx, sy) : Math.max(sx, sy)) * dpr * move;
    if (paint <= limit) return;
    var s = Math.min(limit / (dpr * move), bw / im.naturalWidth, bh / im.naturalHeight);
    var pw = Math.max(0, (bw - im.naturalWidth * s) / 2), ph = Math.max(0, (bh - im.naturalHeight * s) / 2);
    im.style.boxSizing = 'border-box';
    im.style.objectFit = 'contain';
    im.style.objectPosition = 'center';
    im.style.padding = ph.toFixed(2) + 'px ' + pw.toFixed(2) + 'px';
    var edge = edgeColour(im); if (edge) im.style.backgroundColor = edge;
    changed.push({ w: im.naturalWidth, h: im.naturalHeight, painted: +paint.toFixed(2) });
  });
  return changed;
};`;

/** Run the belt in a puppeteer page. Fail-open: a page that cannot run it renders exactly as before. */
export async function keepPhotosSharp(page, { motion = 1 } = {}) {
  try {
    await page.evaluate(KEEP_SHARP_SCRIPT);
    return (await page.evaluate((m) => window.__keepSharp(undefined, m), motion)) || [];
  } catch { return []; }
}
