
const NUMBER_WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty',
  'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'hundreds', 'thousand', 'thousands', 'million',
  'millions', 'billion', 'dozen', 'dozens', 'twice', 'triple', 'double', 'half'];
const NUMBER_DIGIT = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17',
  eighteen: '18', nineteen: '19', twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70',
  eighty: '80', ninety: '90', hundred: '100', thousand: '1000' };
const TIME_ANCHOR_RE = /\b(this|next) (week|weekend|month|year|season|spring|summer|fall|autumn|winter)\b/gi;
const MONTHS = ['january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NOT_A_NAME = new Set(['i', 'i\'m', 'i\'ve', 'i\'ll', 'i\'d', 'ok', 'okay', 'tv']);

const lc = (s) => String(s || '').toLowerCase();
const words = (s) => lc(s).replace(/[’']/g, "'").split(/[^a-z0-9']+/).filter(Boolean);

function knownWords(...texts) {
  const set = new Set();
  for (const t of texts) for (const w of words(t)) {
    set.add(w); set.add(w.replace(/'s$/, ''));
    if (NUMBER_DIGIT[w]) set.add(NUMBER_DIGIT[w]);
    const d = Object.keys(NUMBER_DIGIT).find(k => NUMBER_DIGIT[k] === w); if (d) set.add(d);
  }
  return set;
}

export function voFactSheet({ brief = '', ask = '', brandContext = '', memory = '', instruction = '' } = {}, cap = 4000) {
  const parts = [
    brief && `The user's brief: ${String(brief).trim()}`,
    ask && String(ask).trim() !== String(brief).trim() && `What the user asked for: ${String(ask).trim()}`,
    instruction && `The user's latest instruction: ${String(instruction).trim()}`,
    brandContext && `Brand profile:\n${String(brandContext).trim()}`,
    memory && `What the user has told us before:\n${String(memory).trim()}`,
  ].filter(Boolean);
  const s = parts.join('\n\n');
  return s.length > cap ? s.slice(0, cap) : s;
}

export function voFactLaw(facts) {
  return `\n\nFACTS ONLY (strict). Every statement in the rewritten script must come from the script as written or from the FACTS below. Never add a number, a duration, a price, a date or launch timing ("this month"), a place or street, a person, a team or studio size, a process detail ("takes two hours", "no machines"), an origin story, a customer quote or a comparison that is not stated there — that is inventing a fact about a real business, and it is forbidden even when it would make the ad better. If the facts run out before you reach the word range, STOP SHORT: a shorter true script is correct, a longer invented one is not.\nFACTS:\n${facts ? facts : '(none supplied beyond the script itself — so add NO new specifics at all)'}`;
}

export function inventedSpecifics({ before = '', after = '', facts = '' } = {}) {
  const known = knownWords(before, facts);
  const found = [];
  const add = (x) => { if (!found.includes(x)) found.push(x); };
  const text = String(after || '').replace(/[’]/g, "'");
  for (const m of text.matchAll(/(?<![A-Za-z0-9])\d[\d,.]*/g)) { const n = m[0].replace(/[,.]+$/, ''); if (!known.has(n) && !known.has(n.replace(/,/g, ''))) add(n); }
  for (const w of words(text)) {
    for (const part of w.split('-')) if (NUMBER_WORDS.includes(part) && !known.has(part)) add(part);
    if (MONTHS.includes(w) && !known.has(w)) add(w);
  }
  const beforeFacts = lc(`${before}\n${facts}`);
  for (const m of text.matchAll(TIME_ANCHOR_RE)) if (!beforeFacts.includes(lc(m[0]))) add(lc(m[0]));
  for (const sentence of text.split(/(?<=[.!?…:;—–])\s+|\n+/)) {
    const toks = sentence.split(/\s+/).filter(Boolean);
    toks.forEach((raw, i) => {
      if (i === 0) return;
      const t = raw.replace(/^[^A-Za-z]+|[^A-Za-z']+$/g, '');
      if (!/^[A-Z][a-z]/.test(t)) return;
      const w = lc(t).replace(/'s$/, '');
      if (NOT_A_NAME.has(w) || known.has(w)) return;
      add(t.replace(/'s$/, ''));
    });
  }
  return found.length ? { invented: found } : null;
}

const _N1 = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const _N10 = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const _TENS_ALT = _N10.filter(Boolean).join('|');
const _ONES_ALT = _N1.join('|');
const _UNIT9 = _N1.slice(1, 10).join('|');
const _spelledRe = `(?:(?:${_TENS_ALT})(?:[- ](?:${_UNIT9}))?|${_ONES_ALT})(?:\\s+hundred(?:\\s+(?:and\\s+)?(?:(?:${_TENS_ALT})(?:[- ](?:${_UNIT9}))?|${_ONES_ALT}))?)?`;
const UNIT_GROUPS = [
  ['g', /^(?:g|grams?)$/i], ['mg', /^(?:mg|milligrams?)$/i], ['mcg', /^(?:mcg|micrograms?)$/i], ['oz', /^(?:oz|ounces?)$/i],
  ['ml', /^(?:ml|milliliters?|millilitres?)$/i], ['cal', /^(?:cal|kcal|calories?)$/i], ['%', /^(?:%|percent)$/i],
];
const unitOf = (u) => (UNIT_GROUPS.find(([, re]) => re.test(String(u || '').trim())) || [])[0] || null;
function spelledValue(t) {
  const toks = String(t || '').toLowerCase().replace(/-/g, ' ').replace(/\band\b/g, ' ').split(/\s+/).filter(Boolean);
  let cur = 0, seen = false;
  for (const w of toks) {
    const o = _N1.indexOf(w), te = _N10.indexOf(w);
    if (o >= 0) { cur += o; seen = true; } else if (te >= 2) { cur += te * 10; seen = true; } else if (w === 'hundred') { cur = (cur || 1) * 100; } else return null;
  }
  return seen ? cur : null;
}
const SPEC_RE = new RegExp(`(\\bSPF\\s*(\\d+(?:\\.\\d+)?|${_spelledRe})\\b)|((\\d+(?:\\.\\d+)?)\\s?(g|grams?|mg|milligrams?|mcg|micrograms?|oz|ounces?|ml|milliliters?|millilitres?|kcal|cal|calories?|%|percent)(?![a-z])|\\b(${_spelledRe})\\s+(grams?|milligrams?|micrograms?|ounces?|milliliters?|millilitres?|calories?|percent)\\b)`, 'gi');
const SPEC_NOUN_SKIP = new Set(['of', 'per', 'a', 'an', 'the', 'in', 'and', 'with', 'each', 'every', 'only', 'total']);
function nounAfter(text, end) {
  const toks = String(text || '').slice(end, end + 40).toLowerCase().match(/[a-z]+/g) || [];
  for (const t of toks.slice(0, 3)) if (!SPEC_NOUN_SKIP.has(t)) return t.replace(/s$/, '');
  return '';
}
export function specsIn(text) {
  const out = [];
  const src = String(text || '');
  for (const m of src.matchAll(SPEC_RE)) {
    if (m[1]) { const raw = m[2]; const v = /^\d/.test(raw) ? +raw : spelledValue(raw); if (v != null) out.push({ match: m[0], raw, value: v, unit: 'spf', spelled: !/^\d/.test(raw), index: m.index }); continue; }
    const raw = m[4] || m[6]; const u = unitOf(m[5] || m[7]); const v = m[4] ? +m[4] : spelledValue(m[6]);
    if (u && v != null) out.push({ match: m[0], raw, value: v, unit: u, spelled: !m[4], index: m.index, noun: nounAfter(src, m.index + m[0].length) });
  }
  return out;
}
const _spell = (n) => (n < 20 ? _N1[n] : n < 100 ? _N10[Math.floor(n / 10)] + (n % 10 ? '-' + _N1[n % 10] : '') : String(n));
export function reconcileSpecs(text, facts = '') {
  const known = new Map();
  const put = (k, v) => { if (!known.has(k)) known.set(k, new Set()); known.get(k).add(v); };
  for (const s of specsIn(facts)) { put(s.unit, s.value); if (s.noun) put(s.unit + '|' + s.noun, s.value); }
  const fixed = [], unsupported = [];
  let out = String(text || '');
  for (const s of specsIn(text).reverse()) {
    const vals = s.noun && known.has(s.unit + '|' + s.noun) ? known.get(s.unit + '|' + s.noun) : (s.noun && [...known.keys()].some(k => k.startsWith(s.unit + '|')) ? null : known.get(s.unit));
    if (!vals) { unsupported.push({ said: s.match, unit: s.unit }); continue; }
    if (vals.has(s.value)) continue;
    if (vals.size !== 1) { unsupported.push({ said: s.match, unit: s.unit }); continue; }
    const fact = [...vals][0];
    const rep = s.spelled && Number.isInteger(fact) && fact < 100 ? _spell(fact) : String(fact);
    const cased = /^[A-Z]/.test(s.raw) ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep;
    const i = s.index + s.match.indexOf(s.raw);
    out = out.slice(0, i) + cased + out.slice(i + s.raw.length);
    fixed.push({ said: s.match, fact, unit: s.unit });
  }
  return { text: out, fixed, unsupported };
}
