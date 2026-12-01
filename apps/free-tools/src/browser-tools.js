
const str = (v) => (v == null ? '' : String(v)).trim();
const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] || '');
export const charLength = (s) => [...String(s ?? '')].length;

export function buildUtm({ url, source, medium, campaign, term, content }) {
  let raw = str(url);
  if (!raw) throw new Error('Add the page link you want to tag.');
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  let u;
  try { u = new URL(raw); } catch { throw new Error('That link does not look right. Try something like example.com/page.'); }
  const tag = (v) => str(v).toLowerCase().replace(/\s+/g, '_');
  const pairs = { utm_source: source, utm_medium: medium, utm_campaign: campaign, utm_term: term, utm_content: content };
  for (const [k, v] of Object.entries(pairs)) {
    if (tag(v)) u.searchParams.set(k, tag(v));
    else u.searchParams.delete(k);
  }
  return u.toString();
}

export const TEXT_LIMITS = [
  { platform: 'Facebook and Instagram', field: 'Primary text', shown: 125, max: 2200 },
  { platform: 'Facebook and Instagram', field: 'Headline', shown: 40, max: 255 },
  { platform: 'Facebook and Instagram', field: 'Description', shown: 30, max: 255 },
  { platform: 'Google search ads', field: 'Headline', shown: 30, max: 30 },
  { platform: 'Google search ads', field: 'Description', shown: 90, max: 90 },
  { platform: 'LinkedIn', field: 'Intro text', shown: 150, max: 600 },
  { platform: 'LinkedIn', field: 'Headline', shown: 70, max: 200 },
  { platform: 'TikTok', field: 'Ad text', shown: 100, max: 100 },
  { platform: 'X', field: 'Post', shown: 280, max: 280 },
  { platform: 'YouTube', field: 'Title', shown: 70, max: 100 },
  { platform: 'Pinterest', field: 'Title', shown: 40, max: 100 },
  { platform: 'Instagram', field: 'Caption', shown: 125, max: 2200 },
];

export function countChars(text) {
  const n = charLength(text);
  const words = str(text) ? str(text).split(/\s+/).length : 0;
  const rows = TEXT_LIMITS.map((l) => ({
    ...l,
    length: n,
    status: n > l.max ? 'Too long' : n > l.shown ? 'Cut off with "more"' : 'Fits',
  }));
  return { length: n, words, rows };
}

export const PLACEMENTS = [
  { id: 'square', label: 'Square feed post', w: 1080, h: 1080 },
  { id: 'portrait', label: 'Portrait feed post (4:5)', w: 1080, h: 1350 },
  { id: 'vertical', label: 'Stories, Reels, TikTok, Shorts (9:16)', w: 1080, h: 1920 },
  { id: 'landscape', label: 'Landscape video (16:9)', w: 1920, h: 1080 },
  { id: 'link', label: 'Link ad (1.91:1)', w: 1200, h: 628 },
  { id: 'pin', label: 'Pin (2:3)', w: 1000, h: 1500 },
  { id: 'thumb', label: 'Video thumbnail (16:9)', w: 1280, h: 720 },
];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
export function parseRatio(r) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:x/]\s*(\d+(?:\.\d+)?)\s*$/.exec(String(r || ''));
  if (!m) throw new Error('Write the ratio like 9:16 or 4:5.');
  const a = Number(m[1]), b = Number(m[2]);
  if (!(a > 0 && b > 0)) throw new Error('Both sides of the ratio must be above zero.');
  return a / b;
}

export function aspectInfo({ width, height, ratio }) {
  const w = Math.round(Number(width)), h = Math.round(Number(height));
  if (!(w > 0 && h > 0)) throw new Error('Enter the width and height of your picture or video in pixels.');
  const g = gcd(w, h);
  const out = { simplified: `${w / g}:${h / g}`, decimal: Math.round((w / h) * 1000) / 1000 };
  if (str(ratio)) {
    const target = parseRatio(ratio);
    let cw = w, ch = Math.round(w / target);
    if (ch > h) { ch = h; cw = Math.round(h * target); }
    out.crop = { width: cw, height: ch, cutWidth: w - cw, cutHeight: h - ch };
  }
  out.fits = PLACEMENTS.map((p) => ({ ...p, sameShape: Math.abs(p.w / p.h - w / h) < 0.01 }));
  return out;
}

export const HOOK_TEMPLATES = [
  'Stop scrolling if you are {audience} who is tired of {pain}.',
  'I tried {product} for 30 days. Here is what happened.',
  'Nobody tells {audience} this about {pain}.',
  'The reason you still struggle with {pain} is not what you think.',
  'POV: you finally found a way to {benefit}.',
  '3 signs you need {product} (number 2 surprised me).',
  'If you {pain}, watch this before you buy anything else.',
  'This is how {audience} {benefit} without the usual hassle.',
  'I was today years old when I learned you can {benefit}.',
  'Things I wish I knew before dealing with {pain}.',
  'Unpopular opinion: {pain} is easier to fix than people say.',
  'Here is what {product} actually does, in 15 seconds.',
  'Do not buy {product} until you see this.',
  'The one change that helped me {benefit}.',
  'Why are more {audience} switching to {product}?',
  'Wait until you see what happens at the end.',
  'Rating {product} honestly, as someone who {pain}.',
  'You are doing it wrong if you still {pain}.',
  'Me before {product} vs. me after.',
  'Want to {benefit}? Start here.',
];

export const HEADLINE_TEMPLATES = [
  '{benefit}, without {pain}',
  'The easier way to {benefit}',
  '{product}: made for {audience}',
  'How {audience} {benefit}',
  'Finally, {product} that works',
  'Say goodbye to {pain}',
  '{benefit} in less time',
  'Why {audience} love {product}',
  'Meet {product}',
  'Tired of {pain}? Try {product}',
  'The smarter way to {benefit}',
  '{product} for people who {pain}',
  'Get {benefit} today',
  'Built for {audience}',
  'What if you could {benefit}?',
  '{benefit}. That is it.',
  'Stop {pain}. Start {benefit}.',
  'The {product} everyone is talking about',
  'You deserve to {benefit}',
  'Ready to {benefit}?',
];

function formulaVars(inputs) {
  const v = {
    product: str(inputs.product) || 'this',
    audience: str(inputs.audience) || 'people',
    benefit: str(inputs.benefit) || 'get better results',
    pain: str(inputs.pain) || 'the same old problem',
  };
  return v;
}
const tidy = (s) => s.replace(/\s+/g, ' ').replace(/\s([.,?!])/g, (_, p) => p).trim();
const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function hookFormulas(inputs) {
  const v = formulaVars(inputs);
  return HOOK_TEMPLATES.map((t) => capFirst(tidy(fill(t, v))));
}
export function headlineFormulas(inputs) {
  const v = formulaVars(inputs);
  return HEADLINE_TEMPLATES.map((t) => capFirst(tidy(fill(t, v))));
}

export function cleanHashtags(text, { max = 0 } = {}) {
  const words = String(text || '').split(/[\s,;]+/).filter(Boolean);
  const seen = new Set(), tags = [], removed = [];
  for (const w of words) {
    const core = w.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (!core || /^\d+$/.test(core)) { removed.push(w); continue; }
    const key = core.toLowerCase();
    if (seen.has(key)) { removed.push(w); continue; }
    seen.add(key); tags.push('#' + core);
  }
  const kept = max > 0 ? tags.slice(0, max) : tags;
  return { tags: kept, removed, dropped: tags.slice(kept.length), text: kept.join(' ') };
}
export const HASHTAG_MAX = { instagram: 30, tiktok: 0, linkedin: 5, x: 2, youtube: 15, any: 0 };

export const CTAS = {
  sales: { button: ['Shop now', 'Buy now', 'Get offer', 'Order now'], lines: ['Get yours today', 'Shop the collection', 'Try it risk free', 'Order now and get it this week', 'Grab yours before it sells out'] },
  leads: { button: ['Sign up', 'Get quote', 'Apply now', 'Contact us'], lines: ['Get your free guide', 'Book a quick call', 'Get a quote in 2 minutes', 'Join the waitlist', 'Talk to our team'] },
  traffic: { button: ['Learn more', 'See more', 'Read more'], lines: ['See how it works', 'Read the full story', 'Take a look inside', 'Find out more', 'See it in action'] },
  installs: { button: ['Install now', 'Download', 'Use app', 'Play game'], lines: ['Download it free', 'Get the app', 'Start in seconds', 'Try it on your phone today', 'Join for free'] },
  bookings: { button: ['Book now', 'Get directions', 'Call now'], lines: ['Book your spot', 'Reserve a table', 'Pick a time that works', 'See open slots', 'Visit us this week'] },
  signups: { button: ['Sign up', 'Subscribe', 'Get started'], lines: ['Start free', 'Create your account', 'Try it free for 14 days', 'Join today', 'Get started in a minute'] },
  awareness: { button: ['Learn more', 'Watch more', 'Follow'], lines: ['Follow for more', 'Meet the team behind it', 'See what we are about', 'Watch the full video', 'Say hello'] },
};
export const ctaFor = (goal) => CTAS[goal] || CTAS.sales;

function normCdf(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
export function abTest({ aVisitors, aConversions, bVisitors, bConversions }) {
  const na = Number(aVisitors), ca = Number(aConversions), nb = Number(bVisitors), cb = Number(bConversions);
  for (const [n, c] of [[na, ca], [nb, cb]]) {
    if (!(n > 0) || !(c >= 0)) throw new Error('Enter how many people saw each version and how many of them acted.');
    if (c > n) throw new Error('A version cannot have more actions than people who saw it.');
  }
  const ra = ca / na, rb = cb / nb, p = (ca + cb) / (na + nb);
  const se = Math.sqrt(p * (1 - p) * (1 / na + 1 / nb));
  const z = se > 0 ? (rb - ra) / se : 0;
  const pValue = 2 * (1 - normCdf(Math.abs(z)));
  const confidence = Math.max(0, Math.min(1, 1 - pValue));
  const lift = ra > 0 ? (rb - ra) / ra : null;
  const winner = confidence >= 0.95 ? (rb > ra ? 'B' : 'A') : null;
  return { rateA: ra, rateB: rb, lift, z, pValue, confidence, winner };
}

export function scriptTimer(text, wpm = 150) {
  const words = str(text) ? str(text).split(/\s+/).length : 0;
  const rate = Number(wpm) > 0 ? Number(wpm) : 150;
  const seconds = Math.round((words / rate) * 60);
  return { words, seconds, fits: [6, 15, 30, 60, 90].map((s) => ({ seconds: s, fits: seconds <= s, wordsAllowed: Math.floor((s / 60) * rate) })) };
}

export const GRADE_LOOKS = {
  natural: {},
  warm: { temperature: 30, contrast: 8, saturation: 6, fade: 10, grain: 12 },
  cool: { temperature: -28, contrast: 6, saturation: -6 },
  punchy: { contrast: 22, saturation: 26 },
  soft: { temperature: 12, contrast: -16, fade: 10 },
  vintage: { temperature: 20, contrast: -8, saturation: -18, fade: 24, grain: 26, vignette: 50 },
  mono: { saturation: -100, contrast: 20, grain: 14 },
};
export const GRADE_SLIDERS = ['exposure', 'contrast', 'saturation', 'temperature', 'fade', 'grain', 'vignette'];

export function gradeValues(look, overrides = {}) {
  const base = GRADE_LOOKS[look] || {};
  const out = {};
  for (const k of GRADE_SLIDERS) {
    const o = overrides[k];
    out[k] = o !== undefined && o !== '' && Number.isFinite(Number(o)) && Number(o) !== 0 ? Number(o) : Number(base[k]) || 0;
  }
  return out;
}

export function gradePixels(src, w, h, p, seed = 7) {
  const dst = new Uint8ClampedArray(src.length);
  const v = (k) => (Number(p[k]) || 0) / 100;
  const ev = Math.pow(2, v('exposure')), con = 1 + v('contrast') * 0.7, sat = 1 + v('saturation');
  const t = v('temperature'), fade = Math.max(0, v('fade')) * 0.14, grain = Math.max(0, v('grain')) * 0.16, vig = Math.max(0, v('vignette')) * 0.75;
  let s = seed >>> 0 || 1;
  const rand = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const cx = (w - 1) / 2, cy = (h - 1) / 2, rmax = Math.hypot(cx, cy) || 1;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let r = (src[i] / 255) * ev * (1 + t * 0.14), g = (src[i + 1] / 255) * ev, b = (src[i + 2] / 255) * ev * (1 - t * 0.14);
      const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat;
      r = (r - 0.5) * con + 0.5; g = (g - 0.5) * con + 0.5; b = (b - 0.5) * con + 0.5;
      if (fade) { r = fade + r * (1 - fade); g = fade + g * (1 - fade); b = fade + b * (1 - fade); }
      if (vig) { const d = Math.hypot(x - cx, y - cy) / rmax; const k = d <= 0.35 ? 0 : ((d - 0.35) / 0.65) ** 2; const m = 1 - vig * Math.min(1, k); r *= m; g *= m; b *= m; }
      if (grain) { const n = (rand() - 0.5) * grain; r += n; g += n; b += n; }
      dst[i] = r * 255; dst[i + 1] = g * 255; dst[i + 2] = b * 255; dst[i + 3] = src[i + 3];
    }
  }
  return dst;
}

export const SAFE_ZONES = {
  tiktok: { label: 'TikTok', top: 0.08, bottom: 0.2, left: 0.06, right: 0.13 },
  reels: { label: 'Instagram Reels', top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 },
  stories: { label: 'Instagram and Facebook Stories', top: 0.14, bottom: 0.14, left: 0.06, right: 0.06 },
  shorts: { label: 'YouTube Shorts', top: 0.12, bottom: 0.25, left: 0.06, right: 0.12 },
};
export function safeRect(platform, W = 1080, H = 1920) {
  const z = SAFE_ZONES[platform] || SAFE_ZONES.tiktok;
  return { x: Math.round(W * z.left), y: Math.round(H * z.top), w: Math.round(W * (1 - z.left - z.right)), h: Math.round(H * (1 - z.top - z.bottom)) };
}

function canvas(w, h) {
  const c = globalThis.document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  return c;
}
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) return reject(new Error('Choose a picture first.'));
    const img = new globalThis.Image();
    if (!String(src).startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That picture could not be opened. Try uploading the file instead of a link.'));
    img.src = src;
  });
}
function drawCover(g, img, x, y, w, h, mode = 'cover') {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = mode === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  g.restore();
}
function wrap(g, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = []; let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width <= maxW || !line) line = test;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && g.measureText(last + '... more').width > maxW) last = last.slice(0, -1);
    kept[maxLines - 1] = last.trimEnd() + '... more';
    return kept;
  }
  return lines;
}
const FONT = (w, s) => `${w} ${s}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function avatar(g, x, y, r, name) {
  g.fillStyle = '#d9d9d9'; g.beginPath(); g.arc(x + r, y + r, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#555'; g.font = FONT(700, r); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText((str(name)[0] || 'B').toUpperCase(), x + r, y + r + 1);
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

export async function renderGrade(inputs) {
  const img = await loadImage(inputs.image);
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const scale = Math.min(1, 2400 / Math.max(iw, ih));
  const c = canvas(iw * scale, ih * scale), g = c.getContext('2d');
  g.drawImage(img, 0, 0, c.width, c.height);
  const data = g.getImageData(0, 0, c.width, c.height);
  data.data.set(gradePixels(data.data, c.width, c.height, gradeValues(inputs.look, inputs)));
  g.putImageData(data, 0, 0);
  return c;
}

export async function renderResize(inputs) {
  const img = await loadImage(inputs.image);
  const p = PLACEMENTS.find((x) => x.id === inputs.size) || PLACEMENTS[0];
  const c = canvas(p.w, p.h), g = c.getContext('2d');
  g.fillStyle = /^#[0-9a-f]{3,8}$/i.test(str(inputs.background)) ? str(inputs.background) : '#ffffff';
  g.fillRect(0, 0, p.w, p.h);
  drawCover(g, img, 0, 0, p.w, p.h, inputs.fit === 'contain' ? 'contain' : 'cover');
  return c;
}

export async function renderSafeZone(inputs) {
  const W = 1080, H = 1920;
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, W, H);
  if (inputs.image) drawCover(g, await loadImage(inputs.image), 0, 0, W, H);
  const r = safeRect(inputs.platform, W, H);
  g.fillStyle = 'rgba(200, 30, 30, 0.35)';
  g.fillRect(0, 0, W, r.y); g.fillRect(0, r.y + r.h, W, H - r.y - r.h);
  g.fillRect(0, r.y, r.x, r.h); g.fillRect(r.x + r.w, r.y, W - r.x - r.w, r.h);
  g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.setLineDash([24, 16]); g.strokeRect(r.x, r.y, r.w, r.h); g.setLineDash([]);
  g.fillStyle = '#ffffff'; g.font = FONT(700, 40); g.textAlign = 'center';
  g.fillText('Keep text and logos inside the box', W / 2, r.y + 60);
  return c;
}

export async function renderMockup(inputs) {
  const img = inputs.image ? await loadImage(inputs.image) : null;
  const name = str(inputs.brand) || 'Your brand';
  const text = str(inputs.text);
  const headline = str(inputs.headline);
  const cta = str(inputs.cta) || 'Learn more';
  const W = 390, S = 3;
  const vertical = inputs.platform === 'ig-story' || inputs.platform === 'tiktok';
  const H = vertical ? Math.round(W * 16 / 9) : 0;

  if (vertical) {
    const c = canvas(W * S, H * S), g = c.getContext('2d'); g.scale(S, S);
    g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
    if (img) drawCover(g, img, 0, 0, W, H);
    const grad = g.createLinearGradient(0, H * 0.55, 0, H); grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.7)');
    g.fillStyle = grad; g.fillRect(0, H * 0.55, W, H * 0.45);
    g.fillStyle = '#fff';
    if (inputs.platform === 'ig-story') {
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(8, 8, W - 16, 2.5);
      avatar(g, 12, 20, 16, name); g.fillStyle = '#fff'; g.font = FONT(600, 14); g.fillText(name, 52, 33); g.font = FONT(400, 12); g.fillText('Sponsored', 52, 48);
      g.font = FONT(600, 15); const tw = g.measureText(cta).width + 40;
      roundRect(g, (W - tw) / 2, H - 70, tw, 38, 19); g.fillStyle = '#fff'; g.fill();
      g.fillStyle = '#111'; g.textAlign = 'center'; g.fillText(cta, W / 2, H - 46); g.textAlign = 'left';
    } else {
      g.font = FONT(700, 16); g.fillText('@' + name.replace(/\s+/g, '').toLowerCase(), 14, H - 150);
      g.font = FONT(400, 14); wrap(g, text, W - 90, 2).forEach((l, i) => g.fillText(l, 14, H - 126 + i * 19));
      g.font = FONT(600, 12); g.fillText('Sponsored', 14, H - 80);
      roundRect(g, 14, H - 66, W - 90, 36, 4); g.fillStyle = '#fe2c55'; g.fill();
      g.fillStyle = '#fff'; g.font = FONT(600, 15); g.textAlign = 'center'; g.fillText(cta, 14 + (W - 90) / 2, H - 42); g.textAlign = 'left';
      for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(W - 30, H - 330 + i * 64, 16, 0, Math.PI * 2); g.fill(); }
    }
    return c;
  }

  const ar = img ? Math.max(0.8, Math.min(1.91, (img.naturalWidth || img.width) / (img.naturalHeight || img.height))) : 1;
  const mh = Math.round(W / ar);
  const probe = canvas(1, 1).getContext('2d'); probe.font = FONT(400, 15);
  const lines = wrap(probe, text, W - 24, 3);
  const fb = inputs.platform !== 'ig-feed';
  const top = 60 + (fb ? lines.length * 20 + 8 : 0);
  const bottom = fb ? 64 + 44 : 48 + lines.length * 19 + 16;
  const total = top + mh + bottom;
  const c = canvas(W * S, total * S), g = c.getContext('2d'); g.scale(S, S);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, total);
  avatar(g, 12, 12, 18, name);
  g.fillStyle = '#050505'; g.font = FONT(600, 15); g.fillText(name, 58, 28);
  g.fillStyle = '#65676b'; g.font = FONT(400, 13); g.fillText('Sponsored', 58, 46);
  let y = 60;
  if (fb) { g.fillStyle = '#050505'; g.font = FONT(400, 15); lines.forEach((l, i) => g.fillText(l, 12, y + 15 + i * 20)); y += lines.length * 20 + 8; }
  if (img) drawCover(g, img, 0, y, W, mh); else { g.fillStyle = '#eee'; g.fillRect(0, y, W, mh); }
  y += mh;
  if (fb) {
    g.fillStyle = '#f0f2f5'; g.fillRect(0, y, W, 64);
    g.fillStyle = '#65676b'; g.font = FONT(400, 12); g.fillText(str(inputs.domain || '').toUpperCase() || 'YOURSITE.COM', 12, y + 22);
    g.fillStyle = '#050505'; g.font = FONT(600, 15); let h = headline || name; while (h.length > 1 && g.measureText(h).width > W - 150) h = h.slice(0, -1); g.fillText(h, 12, y + 44);
    g.font = FONT(600, 14); const bw = g.measureText(cta).width + 24;
    roundRect(g, W - bw - 12, y + 14, bw, 36, 6); g.fillStyle = '#e2e5e9'; g.fill();
    g.fillStyle = '#050505'; g.fillText(cta, W - bw, y + 37);
    y += 64;
    g.fillStyle = '#65676b'; g.font = FONT(600, 14); ['Like', 'Comment', 'Share'].forEach((t, i) => { g.textAlign = 'center'; g.fillText(t, (W / 3) * i + W / 6, y + 27); });
    g.textAlign = 'left';
  } else {
    g.fillStyle = '#efefef'; g.fillRect(0, y, W, 44);
    g.fillStyle = '#0095f6'; g.font = FONT(600, 14); g.fillText(cta, 12, y + 27);
    y += 48;
    g.fillStyle = '#000'; g.font = FONT(400, 14);
    const cl = wrap(g, (name.replace(/\s+/g, '').toLowerCase()) + ' ' + text, W - 24, 3);
    cl.forEach((l, i) => g.fillText(l, 12, y + 16 + i * 19));
  }
  return c;
}
