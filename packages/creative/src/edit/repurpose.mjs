const clean = (s, n = 400) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const even = (x) => { const v = Math.max(2, Math.round(+x || 0)); return v % 2 ? v + 1 : v; };
const bad = (msg) => Object.assign(new Error(msg), { status: 400, _userInput: true });

export const PLACEMENT_SIZES = Object.freeze({
  '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080],
  '4:3': [1440, 1080], '3:4': [1080, 1440], '2:3': [1080, 1620], '3:2': [1620, 1080], '21:9': [2520, 1080], '9:21': [1080, 2520],
});

export const PLACEMENT_WORDS = Object.freeze({
  tiktok: '9:16', reels: '9:16', reel: '9:16', shorts: '9:16', short: '9:16', stories: '9:16', story: '9:16', vertical: '9:16', snapchat: '9:16', 'youtube shorts': '9:16', 'instagram reels': '9:16', 'facebook reels': '9:16', 'instagram stories': '9:16',
  feed: '4:5', 'instagram feed': '4:5', 'facebook feed': '4:5', instagram: '4:5', facebook: '4:5', meta: '4:5', portrait: '4:5',
  square: '1:1', linkedin: '1:1', 'linkedin feed': '1:1',
  youtube: '16:9', landscape: '16:9', horizontal: '16:9', widescreen: '16:9', x: '16:9', twitter: '16:9', web: '16:9', website: '16:9',
  pinterest: '2:3', pin: '2:3',
  cinema: '21:9', ultrawide: '21:9', banner: '21:9',
});

export const PLACEMENTS_EVERYWHERE = Object.freeze(['9:16', '4:5', '1:1', '16:9']);
export const PLACEMENTS_MAX = 8;
const EVERY_RE = /^(everywhere|all|every placement|all placements|every platform|all platforms|default)$/i;

function ratioOf(w, h) { const g = (a, b) => (b ? g(b, a % b) : a); const d = g(Math.round(w), Math.round(h)) || 1; return `${Math.round(w / d)}:${Math.round(h / d)}`; }

export function placementOf(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  const s = clean(obj ? (obj.placement ?? obj.aspectRatio ?? obj.aspect ?? '') : raw, 60);
  const low = s.toLowerCase();
  let aspect = null, w = 0, h = 0, id = '';
  if (obj && +obj.width > 0 && +obj.height > 0) { w = even(obj.width); h = even(obj.height); aspect = ratioOf(w, h); id = `${w}x${h}`; }
  else if (PLACEMENT_SIZES[s]) { aspect = s; [w, h] = PLACEMENT_SIZES[s]; id = s.replace(':', 'x'); }
  else if (PLACEMENT_WORDS[low]) { aspect = PLACEMENT_WORDS[low]; [w, h] = PLACEMENT_SIZES[aspect]; id = low.replace(/[^a-z0-9]+/g, '-'); }
  else {
    const px = /^(\d{2,4})\s*[x×]\s*(\d{2,4})$/i.exec(s);
    const rt = /^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/.exec(s);
    if (px) { w = even(px[1]); h = even(px[2]); aspect = ratioOf(w, h); id = `${w}x${h}`; }
    else if (rt) {
      const a = +rt[1], b = +rt[2];
      if (!(a > 0 && b > 0)) throw bad(`"${s}" is not a canvas.`);

      if (a >= b) { w = 1920; h = even(1920 * b / a); } else { h = 1920; w = even(1920 * a / b); }
      aspect = `${rt[1]}:${rt[2]}`; id = aspect.replace(':', 'x');
    }
  }
  if (!aspect) throw bad(`"${s.slice(0, 40) || '(empty)'}" isn't a placement. Use a canvas (9:16, 4:5, 1:1, 16:9, 4:3, 3:4, 2:3, 21:9 or any W:H), a pixel size (1200x628), or a platform word (tiktok, reels, stories, feed, square, youtube, linkedin, pinterest), or "everywhere".`);
  const r = w / h;
  if (r < 1 / 3 - 1e-6 || r > 3 + 1e-6) throw bad(`${s} is too extreme a canvas: a placement is between 1:3 and 3:1.`);
  if (w < 240 || h < 240 || w > 3840 || h > 3840) throw bad(`${w}x${h} is outside 240 to 3840 pixels a side.`);
  const label = obj && obj.label ? clean(obj.label, 60) : (PLACEMENT_WORDS[low] ? low : aspect);
  return { id, aspect, w, h, label, ...(obj && obj.reframe ? { reframe: clean(obj.reframe, 12).toLowerCase() } : {}) };
}

export function normalizePlacements(list) {
  const ask = list == null || list === '' || (Array.isArray(list) && !list.length) ? ['everywhere'] : (Array.isArray(list) ? list : String(list).split(','));
  const out = [];
  for (const item of ask) {
    if (typeof item === 'string' && EVERY_RE.test(item.trim())) { for (const a of PLACEMENTS_EVERYWHERE) if (!out.some((p) => p.w === PLACEMENT_SIZES[a][0] && p.h === PLACEMENT_SIZES[a][1])) out.push(placementOf(a)); continue; }
    const p = placementOf(item);
    if (!out.some((x) => x.w === p.w && x.h === p.h)) out.push(p);
  }
  if (out.length > PLACEMENTS_MAX) throw bad(`At most ${PLACEMENTS_MAX} placements in one pack; you asked for ${out.length}.`);
  return out;
}

export const REFRAME_STRATEGIES = Object.freeze(['pad', 'crop', 'ai']);
export const PAD_DEFAULTS = Object.freeze({ blur: 0.5, dim: 0.12 });

export function padSpec(raw = {}) {
  const fill0 = clean(raw.fill ?? 'blur', 24).toLowerCase();
  const fill = fill0 === 'blur' || fill0 === '' ? 'blur' : /^#?[0-9a-f]{6}$/i.test(fill0) ? '#' + fill0.replace('#', '') : fill0 === 'black' ? '#000000' : fill0 === 'white' ? '#ffffff' : null;
  if (!fill) throw bad(`fill is 'blur' (default), 'black', 'white' or a #rrggbb colour; got "${fill0}".`);
  const num = (v, lo, hi, d) => (v == null || v === '' ? d : Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : NaN);
  const blur = num(raw.blur, 0, 1, PAD_DEFAULTS.blur), dim = num(raw.dim, 0, 0.6, PAD_DEFAULTS.dim);
  const pos = raw.position == null || raw.position === '' ? 0.5 : raw.position === 'top' ? 0 : raw.position === 'bottom' ? 1 : raw.position === 'center' || raw.position === 'centre' ? 0.5 : num(raw.position, 0, 1, 0.5);
  if ([blur, dim, pos].some(Number.isNaN)) throw bad('pad: blur (0-1), dim (0-0.6) and position (top, center, bottom or 0-1) are numbers.');
  return { fill, blur, dim, position: pos };
}

export function padFilter({ W, H, fill = 'blur', blur = PAD_DEFAULTS.blur, dim = PAD_DEFAULTS.dim, position = 0.5, srcW = 0, srcH = 0 }) {
  W = even(W); H = even(H);
  const y = `(H-h)*${(+position).toFixed(3)}`;
  if (fill !== 'blur') {
    const c = String(fill).replace('#', '0x');
    return `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[fg];color=c=${c}:s=${W}x${H}[bg];[bg][fg]overlay=(W-w)/2:${y}:shortest=1,format=yuv420p[v]`;
  }

  const sw = even(W / 8), sh = even(H / 8);
  const sigma = (2 + 10 * blur).toFixed(2);
  const bright = (-dim).toFixed(3);
  return `[0:v]split=2[a][b];[a]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},gblur=sigma=${sigma},scale=${W}:${H}:flags=bicubic,eq=brightness=${bright}:saturation=0.9,setsar=1[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[fg];[bg][fg]overlay=(W-w)/2:${y}:shortest=1,format=yuv420p[v]`;
}

export function cropFilter({ W, H, focusX = 0.5, focusY = 0.5 }) {
  W = even(W); H = even(H);
  return `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:(iw-${W})*${(+focusX).toFixed(3)}:(ih-${H})*${(+focusY).toFixed(3)},setsar=1,format=yuv420p[v]`;
}

export const sameShape = (aw, ah, bw, bh) => aw > 0 && ah > 0 && bw > 0 && bh > 0 && Math.abs(Math.log((aw / ah) / (bw / bh))) < 0.01;

export function assetSlug(name, fallback = 'video') {
  const s = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || fallback;
}
export function fileName({ asset = 'video', placement = '', w = 0, h = 0, variant = '', lang = '', ext = 'mp4' }) {
  return [assetSlug(asset), variant ? assetSlug(variant, 'v') : '', assetSlug(placement, 'canvas'), `${w}x${h}`, lang ? assetSlug(lang, 'xx') : ''].filter(Boolean).join('_') + '.' + ext;
}

export const REPURPOSE_MAX_SECONDS = 600;
export const REPURPOSE_LANGUAGES_MAX = 4;

export function repurposeVideoSpec(input = {}, { languageOf = null, aiAspects = [] } = {}) {
  if (!clean(input.video || input.videoUrl || input.url, 2000)) throw bad('Which video? Pass `video`: a video URL or a local file.');
  const strat0 = clean(input.reframe || 'pad', 12).toLowerCase();
  const strategy = strat0 === 'blur' || strat0 === 'blur-pad' || strat0 === 'blurpad' ? 'pad' : strat0 === 'outpaint' || strat0 === 'generate' || strat0 === 'generative' ? 'ai' : strat0;
  if (!REFRAME_STRATEGIES.includes(strategy)) throw bad(`reframe is 'pad' (default: the whole frame over a blurred fill), 'crop' (fill the canvas, edges cut) or 'ai' (the new canvas generated around the frame by an image model); got "${strat0}".`);
  const pad = padSpec(input.pad && typeof input.pad === 'object' ? input.pad : {});
  const placements = normalizePlacements(input.placements);
  const notes = [];
  for (const p of placements) {
    const s0 = p.reframe ? (p.reframe === 'blur' ? 'pad' : p.reframe === 'outpaint' ? 'ai' : p.reframe) : strategy;
    if (!REFRAME_STRATEGIES.includes(s0)) throw bad(`placement ${p.label}: reframe is pad, crop or ai.`);
    p.strategy = s0;
    if (s0 === 'ai' && !aiAspects.includes(p.aspect)) { p.strategy = 'pad'; notes.push(`${p.label} (${p.aspect}) has no AI reframe, so it is blur-padded.`); }
  }
  const langs = [];
  for (const l of (Array.isArray(input.languages) ? input.languages : input.languages ? String(input.languages).split(',') : [])) {
    const t = clean(l, 40); if (!t) continue;
    const L = languageOf ? languageOf(t) : { name: t, iso: t.slice(0, 2).toLowerCase() };
    if (!L) throw bad(`I can't dub into "${t}".`);
    if (!langs.some((x) => x.iso === L.iso)) langs.push(L);
  }
  if (langs.length > REPURPOSE_LANGUAGES_MAX) throw bad(`At most ${REPURPOSE_LANGUAGES_MAX} dub languages in one pack.`);
  const cap = input.captions;
  const captions = cap === true || (cap && typeof cap === 'object') || (typeof cap === 'string' && cap.trim() && !/^(false|off|no|none)$/i.test(cap.trim()));
  const textStyle = cap && typeof cap === 'object' ? cap : (typeof cap === 'string' && !/^(true|on|yes)$/i.test(cap.trim()) && captions ? cap.trim() : (input.textStyle ?? null));
  const wpc = input.wordsPerCue == null ? 4 : Math.round(+input.wordsPerCue);
  if (!(wpc >= 1 && wpc <= 8)) throw bad('wordsPerCue is 1 to 8 words a caption.');
  const keepOriginal = input.keepOriginal !== false || !langs.length;

  const versions = [...(keepOriginal ? [{ lang: null }] : []), ...langs.map((L) => ({ lang: L }))];
  return { placements, strategy, pad, languages: langs, versions, captions: !!captions, textStyle: captions ? textStyle : null, wordsPerCue: wpc, asset: assetSlug(input.name || input.asset || '', 'video'), notes };
}

export const IMAGE_FORMATS = Object.freeze(['1:1', '4:5', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2']);
export const IMAGE_FORMATS_DEFAULT = Object.freeze(['1:1', '4:5', '9:16', '16:9']);
export const IMAGE_VARIANTS_MAX = 6, IMAGE_OUTPUTS_MAX = 24;
function closestFormat(w, h, list = IMAGE_FORMATS) {
  const r = w / h; let best = list[0], d0 = Infinity;
  for (const x of list) { const [a, b] = x.split(':').map(Number); const d = Math.abs(Math.log((a / b) / r)); if (d < d0) { d0 = d; best = x; } }
  return best;
}

export function normalizeImageFormats(list) {
  const ask = list == null || (Array.isArray(list) && !list.length) ? IMAGE_FORMATS_DEFAULT : (Array.isArray(list) ? list : String(list).split(','));
  const out = [];
  for (const item of ask) {
    if (typeof item === 'string' && EVERY_RE.test(item.trim())) { for (const a of IMAGE_FORMATS_DEFAULT) if (!out.some((f) => f.aspect === a)) out.push({ id: a.replace(':', 'x'), aspect: a, label: a, w: PLACEMENT_SIZES[a][0], h: PLACEMENT_SIZES[a][1] }); continue; }
    const p = placementOf(item);
    const aspect = IMAGE_FORMATS.includes(p.aspect) ? p.aspect : closestFormat(p.w, p.h);
    if (!out.some((f) => f.aspect === aspect)) out.push({ id: p.id, aspect, label: p.label, w: PLACEMENT_SIZES[aspect][0], h: PLACEMENT_SIZES[aspect][1], ...(aspect !== p.aspect ? { asked: p.aspect } : {}) });
  }
  return out;
}

export function normalizeImageVariants(list, { includeOriginal = true } = {}) {
  const out = includeOriginal ? [{ id: 'original', kind: 'original', name: 'original' }] : [];
  for (const [i, v0] of (Array.isArray(list) ? list : []).entries()) {
    const v = typeof v0 === 'string' ? { edit: v0 } : (v0 && typeof v0 === 'object' ? v0 : null);
    if (!v) continue;
    const name = clean(v.name, 40);
    if (clean(v.headline)) out.push({ id: `v${i + 1}`, kind: 'headline', headline: clean(v.headline, 160), name: name || `headline-${i + 1}` });
    else if (clean(v.language, 40)) out.push({ id: `v${i + 1}`, kind: 'language', language: clean(v.language, 40), name: name || clean(v.language, 40) });
    else if (Array.isArray(v.swap) && v.swap.length) {
      const pairs = v.swap.map((p) => ({ from: clean(p?.from, 300), to: clean(p?.to, 300) })).filter((p) => p.from && p.to && p.from !== p.to).slice(0, 12);
      if (!pairs.length) throw bad(`variant ${i + 1}: swap is [{from, to}], the exact words on the ad and what replaces them.`);
      out.push({ id: `v${i + 1}`, kind: 'swap', swap: pairs, name: name || `swap-${i + 1}` });
    } else if (clean(v.edit || v.instruction, 1200)) out.push({ id: `v${i + 1}`, kind: 'edit', edit: clean(v.edit || v.instruction, 1200), name: name || `edit-${i + 1}` });
    else throw bad(`variant ${i + 1} says nothing to change: give it a headline, a language, a swap [{from, to}] or an edit in words.`);
  }
  const seen = new Set();
  for (const v of out) { let n = assetSlug(v.name, v.id); while (seen.has(n)) n = `${n}-2`; seen.add(n); v.name = n; }
  if (out.length - (includeOriginal ? 1 : 0) > IMAGE_VARIANTS_MAX) throw bad(`At most ${IMAGE_VARIANTS_MAX} variants in one call.`);
  return out;
}

export function variantLines(variant, lines, { headline = '', translated = null } = {}) {
  const L = (lines || []).map((l) => clean(l.text ?? l, 300)).filter(Boolean);
  if (variant.kind === 'headline') { const hi = L.findIndex((t) => t === clean(headline)); return hi >= 0 ? L.map((t, i) => (i === hi ? variant.headline : t)) : [variant.headline, ...L]; }
  if (variant.kind === 'language') return Array.isArray(translated) ? translated.map((t) => clean(t, 300)).filter(Boolean) : [];
  if (variant.kind === 'swap') return L.map((t) => variant.swap.reduce((s, p) => (s.toLowerCase().includes(p.from.toLowerCase()) ? s.replace(new RegExp(p.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), p.to) : s), t));
  return L;

}

export function imageMatrix({ variants, formats, sourceAspect, asset = 'ad' }) {
  const rows = [];
  for (const v of variants) {
    const needMaster = v.kind !== 'original';
    if (needMaster) rows.push({ variant: v.id, step: 'master', aspect: sourceAspect, from: 'source' });
    for (const f of formats) {
      if (f.aspect === sourceAspect) { rows.push({ variant: v.id, step: v.kind === 'original' ? 'source' : 'master-as-format', aspect: f.aspect, format: f.id, from: null }); continue; }
      rows.push({ variant: v.id, step: 'derive', aspect: f.aspect, format: f.id, from: needMaster ? 'master' : 'source' });
    }
  }
  const renders = rows.filter((r) => r.step === 'master' || r.step === 'derive').length;
  if (renders > IMAGE_OUTPUTS_MAX) throw Object.assign(new Error(`That is ${renders} image renders; one call makes at most ${IMAGE_OUTPUTS_MAX}. Ask for fewer variants or formats.`), { status: 400, _userInput: true });
  return { rows, renders, asset: assetSlug(asset, 'ad') };
}

export const LINE_CHECK_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false, required: ['lines'], properties: { lines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['line', 'present', 'seen'], properties: { line: { type: 'string' }, present: { type: 'boolean' }, seen: { type: 'string' } } } } } });
export const LINE_CHECK_SYSTEM = 'You proofread a rendered ad image against the exact lines of text it must carry. Read every visible line in the image. For EACH expected line, present=true only if that line appears in the image with the same words and spelling (ignore case, line breaks, punctuation spacing and emoji); otherwise present=false and `seen` is what the image shows in its place (empty if nothing). Answer one row per expected line, in the order given.';

export function lostLines(expected, rows) {
  const norm = (s) => clean(s, 400).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const R = Array.isArray(rows) ? rows : [];
  return (expected || []).filter((line) => { const r = R.find((x) => norm(x?.line) === norm(line)); return !r || r.present !== true; }).map((line) => { const r = R.find((x) => norm(x?.line) === norm(line)); return { line, seen: clean(r?.seen, 200) }; });
}

export const PRESENTER_BLOCK_SECONDS = 10, PRESENTER_MAX_SECONDS = 120, PRESENTER_MIN_SECONDS = 3;

export const PRESENTER_WORDS_PER_SECOND = 2.6;
export const presenterWordBudget = (seconds) => Math.max(4, Math.round((Math.max(0, +seconds || 0) - 0.5) * PRESENTER_WORDS_PER_SECOND));
export function presenterBlockPlan(seconds, renderDurations = [4, 6, 8, 10]) {
  const D = +seconds || 0;
  if (!(D >= PRESENTER_MIN_SECONDS)) throw bad(`That video is ${D.toFixed(1)}s; a presenter needs at least ${PRESENTER_MIN_SECONDS}s.`);
  if (D > PRESENTER_MAX_SECONDS + 0.5) throw bad(`That video is ${Math.round(D)}s; a presenter covers up to ${PRESENTER_MAX_SECONDS}s. Trim it first (post_edit trim).`);
  const maxR = Math.max(...renderDurations);
  const n = Math.max(1, Math.ceil(D / Math.min(PRESENTER_BLOCK_SECONDS, maxR) - 1e-6));
  const out = +(D / n).toFixed(3);
  const render = renderDurations.slice().sort((a, b) => a - b).find((r) => r >= out - 0.05) || maxR;
  const blocks = [];
  for (let i = 0; i < n; i++) blocks.push({ index: i, start: +(i * out).toFixed(3), out: i === n - 1 ? +(D - i * out).toFixed(3) : out, render, narrated: true });
  return { blocks, total: +D.toFixed(3), wordsPerBlock: presenterWordBudget(out) };
}

export function splitScript(script, blocks) {
  const words = clean(script, 8000).split(' ').filter(Boolean);
  if (!words.length) return blocks.map(() => '');
  const total = blocks.reduce((t, b) => t + b.out, 0) || 1;
  const out = []; let at = 0;
  for (let i = 0; i < blocks.length; i++) {
    const left = words.length - at;
    if (i === blocks.length - 1) { out.push(words.slice(at).join(' ')); break; }
    let want = Math.max(1, Math.round(words.length * blocks[i].out / total));
    want = Math.min(want, left - (blocks.length - 1 - i));

    let cut = at + want;
    const hi = words.length - (blocks.length - 1 - i);

    for (let k = 0; k <= 4; k++) {
      const up = cut + k, dn = cut - k;
      if (up <= hi && /[.!?]["”']?$/.test(words[up - 1] || '')) { cut = up; break; }
      if (k && dn > at && /[.!?]["”']?$/.test(words[dn - 1] || '')) { cut = dn; break; }
    }
    out.push(words.slice(at, cut).join(' ')); at = cut;
  }
  return out;
}

export function lineFits(line, seconds) {
  const n = clean(line, 2000).split(' ').filter(Boolean).length;
  return n <= Math.floor(seconds * PRESENTER_WORDS_PER_SECOND) + 1;
}
