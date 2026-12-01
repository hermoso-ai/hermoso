
export const STUDIO_WORD_DENSITY = [
  { maxSeconds: 10, min: 12, max: 20 },
  { maxSeconds: 12, min: 20, max: 28 },
  { maxSeconds: 15, min: 28, max: 35 },
];

export const VO_SPEECH_WPS = 1.95;

export function voSpeechWps(model, rates = null) {
  if (model && typeof model === "object") {
    if (+model.speechWps > 0) return +model.speechWps;
    return voSpeechWps(model.id, rates);
  }
  const id = String(model || "").trim();
  const r = rates && typeof rates === "object" && Object.prototype.hasOwnProperty.call(rates, id) ? +rates[id] : 0;
  return r > 0 ? r : VO_SPEECH_WPS;
}

export const VO_TTS_WPS = 2.76;

export const VO_WINDOW_FILL = 0.93;
export const VO_WORD_BAND_SPREAD = 2;

export const EXPLAINER_CHANNEL_DENSITY = { kids: 0.88, fairytale: 0.85 };

export function explainerWordBudget(windowSeconds, channel = '') {
  const w = Math.max(0, +windowSeconds || 0);
  if (!(w > 0)) return { target: 0, min: 0, max: 0 };
  const k = EXPLAINER_CHANNEL_DENSITY[String(channel || '').trim().toLowerCase()] || 1;
  const target = Math.max(1, Math.round(w * VO_WINDOW_FILL * VO_TTS_WPS * k));
  return { target, min: Math.max(8, target - VO_WORD_BAND_SPREAD), max: target + VO_WORD_BAND_SPREAD };
}

export const VO_ACT_TAIL = 1.2;
export const VO_SEAM_TAIL = 0.3;

export const VO_FAST_WPS = 2.4;

export function voWordBand(clipSeconds) {
  const d = Math.max(0, +clipSeconds || 0);
  if (!d) return { min: 0, max: 0 };
  const top = STUDIO_WORD_DENSITY[STUDIO_WORD_DENSITY.length - 1];
  if (d > top.maxSeconds) { const k = d / top.maxSeconds; return { min: Math.round(top.min * k), max: Math.round(top.max * k) }; }
  const rung = STUDIO_WORD_DENSITY.find(r => d <= r.maxSeconds) || top;
  if (d >= STUDIO_WORD_DENSITY[0].maxSeconds) return { min: rung.min, max: rung.max };
  const k = d / STUDIO_WORD_DENSITY[0].maxSeconds;
  return { min: Math.round(STUDIO_WORD_DENSITY[0].min * k), max: Math.round(STUDIO_WORD_DENSITY[0].max * k) };
}

export function voActWordCap(clipSeconds, tail = VO_ACT_TAIL, wps = VO_SPEECH_WPS, talk = false) {
  const d = Math.max(0, +clipSeconds || 0);
  if (!d) return 0;
  const holdable = Math.round(Math.max(4, d - Math.max(0, +tail || 0)) * (+wps > 0 ? +wps : VO_SPEECH_WPS));
  const floor = voWordBand(d).min;
  return Math.max(floor, talk ? Math.min(holdable, voTalkWordCeiling(d)) : holdable);
}

export const STUDIO_TALK_CEILING = [
  { maxSeconds: 10, max: 26 },
  { maxSeconds: 12, max: 33 },
  { maxSeconds: 15, max: 40 },
];
export function voTalkWordCeiling(clipSeconds) {
  const d = Math.max(0, +clipSeconds || 0);
  if (!d) return 0;
  const top = STUDIO_TALK_CEILING[STUDIO_TALK_CEILING.length - 1];
  if (d > top.maxSeconds) return Math.round(top.max * d / top.maxSeconds);
  if (d < STUDIO_TALK_CEILING[0].maxSeconds) return Math.round(STUDIO_TALK_CEILING[0].max * d / STUDIO_TALK_CEILING[0].maxSeconds);
  return (STUDIO_TALK_CEILING.find(r => d <= r.maxSeconds) || top).max;
}

export function voWordBandForClips(clips = []) {
  return (Array.isArray(clips) ? clips : []).reduce((acc, d) => {
    const b = voWordBand(d); return { min: acc.min + b.min, max: acc.max + b.max };
  }, { min: 0, max: 0 });
}

export function spokenSecondsForWords(words, wps = VO_FAST_WPS) {
  const w = Math.max(0, Math.round(+words) || 0);
  const r = +wps > 0 ? +wps : VO_FAST_WPS;
  return Math.round((w / r) * 10) / 10;
}

export function voLengthShortfall({ words = 0, askedSeconds = 0, wps = VO_FAST_WPS } = {}) {
  const asked = Math.max(0, +askedSeconds || 0);
  if (!(asked > 0)) return null;
  const w = Math.max(0, Math.round(+words) || 0);
  if (!w) return null;
  const floorWords = voWordBand(asked).min;
  if (floorWords > 0 && w >= floorWords) return null;
  const spokenSeconds = spokenSecondsForWords(w, wps);
  const tolerance = Math.max(2, asked * 0.15);
  if (spokenSeconds >= asked - tolerance) return null;
  return { askedSeconds: Math.round(asked), spokenSeconds, words: w, floorWords, deficitSeconds: Math.round((asked - spokenSeconds) * 10) / 10 };
}

export function retimeSpokenBeats(scenes = [], { wps = VO_SPEECH_WPS, tail = VO_ACT_TAIL, minBeat = 0.5, wordsOf = null, insertsOf = null } = {}) {
  const count = wordsOf || ((t) => String(t || '').replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter(Boolean).length);
  const list = scenes.map(s => ({ seconds: Math.max(0, +s.seconds || 0), words: count(s.voiceover), inserts: insertsOf ? Math.max(0, +insertsOf(s) || 0) : 0 }));
  const total = list.reduce((a, s) => a + s.seconds, 0);
  if (!list.length || !total) return { scenes: scenes.map(s => ({ ...s })), deficitSeconds: 0, changed: false };
  const lastSpoken = list.map((s, i) => (s.words ? i : -1)).filter(i => i >= 0).pop();
  const need = list.map((s, i) => s.words ? s.words / wps + (i === lastSpoken ? tail : 0) + s.inserts : 0);
  let deficit = 0;
  list.forEach((s, i) => { if (s.seconds < need[i]) deficit += need[i] - s.seconds; });
  if (deficit <= 0.05) return { scenes: scenes.map(s => ({ ...s })), deficitSeconds: 0, changed: false };
  const slack = list.map((s, i) => Math.max(0, s.seconds - Math.max(need[i], minBeat)));
  const slackTotal = slack.reduce((a, b) => a + b, 0);
  const take = Math.min(deficit, slackTotal);
  const out = list.map((s, i) => ({ ...s }));
  if (take > 0) {
    list.forEach((s, i) => { if (slack[i] > 0) out[i].seconds = s.seconds - slack[i] * (take / slackTotal); });
    let left = take;
    const order = list.map((_, i) => i).filter(i => list[i].seconds < need[i]).sort((a, b) => b - a);
    for (const i of order) { const add = Math.min(need[i] - list[i].seconds, left); out[i].seconds = list[i].seconds + add; left -= add; }
  }
  const round = (x) => Math.round(x * 10) / 10;
  return {
    scenes: scenes.map((s, i) => ({ ...s, seconds: round(out[i].seconds) })),
    deficitSeconds: round(Math.max(0, deficit - take)),
    changed: take > 0,
  };
}

const _ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const _TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function numberToWords(n) {
  n = Math.round(Number(n)); if (!Number.isFinite(n)) return '';
  if (n < 0) return 'minus ' + numberToWords(-n);
  if (n < 20) return _ONES[n];
  if (n < 100) return _TENS[Math.floor(n / 10)] + (n % 10 ? '-' + _ONES[n % 10] : '');
  if (n < 1000) return _ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + numberToWords(n % 100) : '');
  if (n < 1000000) return numberToWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + numberToWords(n % 1000) : '');
  if (n < 1000000000) return numberToWords(Math.floor(n / 1000000)) + ' million' + (n % 1000000 ? ' ' + numberToWords(n % 1000000) : '');
  return String(n);
}
const _CURRENCY = { '$': ['dollar', 'dollars', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '€': ['euro', 'euros', 'cent', 'cents'] };
export function spokenNumerals(text) {
  let t = String(text || '');
  if (!t) return t;
  t = t.replace(/([$£€])\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s?([kKmM])?(?![\w.])/g, (m, sym, whole, cents, mag) => {
    const [one, many, c1, cmany] = _CURRENCY[sym]; let n = Number(String(whole).replace(/,/g, ''));
    if (mag) n = n * (/k/i.test(mag) ? 1000 : 1000000);
    const c = cents != null ? Number(cents.length === 1 ? cents + '0' : cents) : 0;
    const dollars = n === 0 && c ? '' : numberToWords(n) + ' ' + (n === 1 ? one : many);
    if (!c) return dollars;
    const centsWords = numberToWords(c) + ' ' + (c === 1 ? c1 : cmany);
    return dollars ? dollars + ' and ' + centsWords : centsWords;
  });
  t = t.replace(/(\d+)(?:\.(\d+))?\s?%/g, (m, a, b) => numberToWords(a) + (b ? ' point ' + b.split('').map(d => _ONES[+d]).join(' ') : '') + ' percent');
  t = t.replace(/\b(\d+)(?:\.(\d+))?\s?[xX](?![\w-])/g, (m, a, b) => numberToWords(a) + (b ? ' point ' + b.split('').map(d => _ONES[+d]).join(' ') : '') + ' times');
  return t;
}


export const EXPLAINER_BREATH = 0.6;
export const EXPLAINER_MIN_BREATH = 0.25;
export const EXPLAINER_MAX_TEMPO = 1;
export function explainerSectionWindow(targetSeconds, sections) {
  const n = Math.max(1, Math.round(+sections) || 1), t = Math.max(0, +targetSeconds || 0);
  return Math.round((t / n) * 100) / 100;
}
export function explainerSectionBudget(windowSeconds, channel = '') {
  return explainerWordBudget(Math.max(1, (+windowSeconds || 0) - EXPLAINER_BREATH), channel);
}
export function explainerLinesOverBudget(sections = [], maxWords = 0) {
  const wc = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
  const max = Math.max(1, +maxWords || 0);
  return (Array.isArray(sections) ? sections : []).map((s, i) => ({ n: i + 1, words: wc(s?.narration), line: String(s?.narration || '') })).filter((x) => x.words > max);
}
export function fitExplainerLength(voSeconds = [], targetSeconds = 0, { breath = EXPLAINER_BREATH, minBreath = EXPLAINER_MIN_BREATH, maxTempo = EXPLAINER_MAX_TEMPO } = {}) {
  const v = (Array.isArray(voSeconds) ? voSeconds : []).map((d) => Math.max(0, +d || 0));
  const n = v.length, T = Math.max(0, +targetSeconds || 0), S = v.reduce((a, b) => a + b, 0);
  if (!n) return { slides: [], total: 0, tempo: 1, overSeconds: 0 };
  const r2 = (x) => Math.round(x * 100) / 100;
  let tempo = 1, pads;
  if (!(T > 0)) pads = v.map(() => breath);
  else if (S + n * minBreath <= T) pads = v.map(() => (T - S) / n);
  else { tempo = Math.max(1, Math.min(maxTempo, EXPLAINER_MAX_TEMPO, S / Math.max(0.1, T - n * minBreath))); pads = v.map(() => minBreath); }
  const speech = v.map((d) => d / tempo);
  const slides = speech.map((d, i) => ({ slideSeconds: r2(d + pads[i]), speechSeconds: r2(d), tempo: +tempo.toFixed(4) }));
  let total = r2(slides.reduce((a, s) => a + s.slideSeconds, 0));
  const exact = speech.reduce((a, d, i) => a + d + pads[i], 0);
  const overSeconds = T > 0 && exact > T + 1e-6 ? r2(exact - T) : 0;
  if (T > 0 && !overSeconds) { const last = slides[n - 1]; last.slideSeconds = r2(last.slideSeconds + (T - total)); total = T; }
  return { slides, total, tempo: +tempo.toFixed(4), overSeconds };
}
