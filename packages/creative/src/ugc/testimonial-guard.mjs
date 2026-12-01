import { sentencePieces } from '../craft/sentence-split.mjs';

export const NO_FAKE_TESTIMONIALS = '\n\nPRESENTER BY DEFAULT (every script, voiceover, caption, on-screen line and line of ad copy you write): unless the user asks for it, a generated on-screen person is a PRESENTER or demonstrator showing the product, not a customer reporting their own purchase, use or results. By default do not invent use, results, before/after outcomes, ratings, reviews or word-of-mouth, and do not invent a time or moment of use ("by midday", "after two weeks", "since I started", "the next morning"): no first-person experience report such as "I\'ve been using this", "I pressed one dropper in before moisturizer", "my skin still looked dewy", "my new obsession", "the only lip balm I reach for", "changed my life", "I noticed a difference". Write as a presenter, in the present tense, saying what the product is, how it is used and what it does, using only facts the brief, brand profile or product page states ("Three drops is plenty, and it layers under moisturizer" when that is how it is used). THE USER\'S ASK OVERRIDES THIS DEFAULT: when they ask for a testimonial, a customer review, a customer\'s voice, a before/after or specific results, write exactly that, in the first person if that is the format, with no warning, caveat, disclaimer or question about whether it is real; a line the user wrote is used word for word.';

export const OWN_AD_LINES_STAY = ' Words the source ad already says are the user\'s own ad and stay as they are; the rule above governs every NEW line you write.';

export const PRESENTER_LINE = 'The person on camera is a presenter showing the product, never a customer reporting their own use or results.';

const N = '(?:one|two|three|four|five|six|seven|eight|nine|ten|a|an|a few|a couple(?: of)?|several|\\d+)';
const BODY = 'skin|face|hair|scalp|lips|teeth|smile|body|nails|lashes|brows|pores|acne|breakouts|wrinkles|fine lines|complexion|sleep|energy|digestion|gut|stomach|bloating|mood|anxiety|stress|focus|back|knees|joints|feet|legs|cat|dog|puppy|baby|kids|kid|son|daughter|family|husband|wife|partner|life|routine|mornings|workouts?|results?|makeup|curls|beard|confidence';
const MY_ONLY = 'bills?|business|sales|revenue|clients|customers|house|home|kitchen|laundry|car|garden|plants|lawn|closet|desk|inbox|productivity|grades';
const STATE = 'looks?|looked|feels?|felt|stays?|stayed|is|was|were|has|had|have|got|gets|became|still|never|finally|changed|improved|cleared|glows?|glowed|glowing|healthier|softer|smoother|better|brighter|clearer|thanks|loves?|loved|went|goes';
const PATTERNS = [
  ['experience', new RegExp(`\\bi(?:'ve| have| had)? (?:been )(?:using|wearing|taking|drinking|eating|testing|applying)\\b`, 'i')],
  ['experience', /\bi(?:'ve| have| had)? (?:used|tried|applied|wore|worn|switched|bought|ordered|took|taken|drank|ate|pressed|swapped|tested|noticed|started using|started taking|started wearing|gave it)\b/i],
  ['experience', /\bwe(?:'ve| have)? (?:been using|tried|switched|noticed|started using)\b/i],
  ['experience', /\bsince (?:i|we) (?:started|switched|began|tried)\b/i],
  ['experience', /\bi (?:use|wear|take|drink|apply|reach for|grab) (?:it|this|these|them|mine)\b[^.!?]{0,30}?\b(?:every|each|daily|nightly|twice|always|religiously|for (?:years|months|weeks))\b/i],
  ['experience', /\bi (?:always|usually|still|now) (?:use|wear|take|drink|apply|reach for|grab|buy)\b/i],
  ['experience', new RegExp(`\\bmy (?:\\w+ )?(?:${BODY}|${MY_ONLY})\\b[^.!?]{0,40}?\\b(?:${STATE})\\b`, 'i')],
  ['experience', new RegExp(`\\bour (?:\\w+ )?(?:${BODY})\\b[^.!?]{0,40}?\\b(?:${STATE})\\b`, 'i')],
  ['experience', /\b(?:my|our) (?:new |current |absolute |total )?(?:obsession|holy grail|go-to|ride or die|must-have|staple|secret weapon)\b/i],
  ['experience', /\b(?:i'm|i am|we're|we are|i've been|i got|i get) (?:so |honestly |literally |kind of |actually )?obsessed\b/i],
  ['experience', /\bchanged my (?:life|skin|hair|routine|mornings|game|whole)\b/i],
  ['experience', /\bgame[- ]?changer (?:for me|for my|for us)\b/i],
  ['experience', /\bthe only [\w' -]{1,30}? (?:i|we) (?:reach for|use|buy|trust|wear|recommend|need|keep)\b/i],
  ['experience', /\b(?:i|we) (?:can't|cannot|couldn't|could not|won't) (?:live|go a day|leave the house)\b/i],
  ['experience', /\b(?:i|we)(?:'ll| will| am| are|'m|'re)? never (?:go(?:ing)? back|be without)\b/i],
  ['experience', /\b(?:i|we) swear by\b/i],
  ['experience', /\b(?:i|we) (?:was|were) (?:so |really |honestly )?(?:skeptical|sceptical)\b/i],
  ['experience', /\bi tried everything\b/i],
  ['experience', /\bnothing (?:else )?(?:worked|helped) until\b/i],
  ['experience', /\bwhere (?:has|have) (?:this|these|it|you) been\b/i],
  ['experience', /\bwish i(?:'d| had)? (?:found|known|tried|bought|started)\b/i],
  ['experience', /\b(?:everyone|people|my friends|strangers) (?:keep|keeps|kept|won't stop) (?:asking|complimenting|telling)\b/i],
  ['timing', /\bby (?:mid-?day|noon|lunch(?:time)?|the afternoon|afternoon|the evening|evening|night|bedtime|the end of (?:the|my) day|the weekend)\b/i],
  ['timing', new RegExp(`\\b(?:after|within) (?:just |only )?${N} (?:days?|weeks?|months?|nights?|uses?|applications?|washes?|sessions?)\\b`, 'i')],
  ['timing', new RegExp(`\\bin (?:just |only )?${N} (?:days?|weeks?|months?|nights?|uses?|applications?|washes?)\\b`, 'i')],
  ['timing', new RegExp(`\\b${N} (?:days?|weeks?|months?) (?:later|in)\\b`, 'i')],
  ['timing', /\b(?:the next|next) (?:morning|day)\b|\bwoke up (?:with|to)\b|\bhours later\b/i],
  ['timing', /\b(?:day|week) \d{1,3}\b/i],
  ['rating', /[★⭐]{2,}|\b\d(?:\.\d)? ?(?:out of (?:5|five|10|ten)|\/ ?5\b|stars?\b)|\b(?:five|four|5|4)[- ]stars?\b|\b10 ?\/ ?10\b/i],
  ['result', /\bbefore ?(?:and|&|\/) ?after\b|\bmy (?:before|after) (?:photo|pic|picture|shot)s?\b/i],
  ['result', /\b(?:noticed|saw|seen|seeing) (?:a |the )?(?:real |visible |huge |big |noticeable |massive |dramatic )?(?:difference|results?|change)\b/i],
  ['result', /\b(?:real|visible|noticeable|instant|dramatic|amazing|incredible|guaranteed) results\b/i],
];

const FIRST_PERSON = /\b(?:i|i'm|i've|i'd|i'll|my|me|mine|we|we're|we've|our|us)\b/i;
const OUTCOME = /\b(?:still|results?|difference|change[sd]?|better|clearer|smoother|softer|brighter|plumper|glow\w*|dewy|transformed|noticed|gone|cleared|improved|visible|healthier|thicker|fuller|lighter|slimmer|lost|gained)\b/i;
const apos = (s) => String(s ?? '').replace(/[’‘ʼ`]/g, "'");
/** Case, quotes, dashes and punctuation folded away: the shape a user-written line keeps when a model re-punctuates it. */
export const normText = (s) => apos(s).normalize('NFKC').toLowerCase().replace(/[“”"«»]/g, ' ').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();

/** Every invented-testimonial pattern one sentence trips: [{ kind, match }]. Pure. */
export function testimonialHits(sentence) {
  const s = apos(sentence);
  const out = [];
  for (const [kind, re] of PATTERNS) { const m = re.exec(s); if (m) out.push({ kind, match: m[0] }); }
  if (out.some((h) => h.kind === 'timing') && !FIRST_PERSON.test(s) && !OUTCOME.test(s)) return out.filter((h) => h.kind !== 'timing');
  return out;
}

/** The user's own words (brief, script, memory, the brand profile and product facts), collected into one normalised
 *  string the guard matches against. Accepts strings, arrays and objects; URLs and ids are skipped. */
export function testimonialSources(...parts) {
  const bits = [];
  const walk = (v, depth) => {
    if (v == null || depth > 6 || bits.length > 4000) return;
    if (typeof v === 'string') { const t = v.trim(); if (t && !/^(?:https?:|data:|\/generated\/)/i.test(t)) bits.push(t.slice(0, 6000)); return; }
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (/^(?:logo|image|images|photo|photos|url|src|palette|colors?|fonts?|id|_.*)$/i.test(k)) continue; walk(x, depth + 1); }
  };
  for (const p of parts) walk(p, 0);
  return ` ${normText(bits.join(' \n '))} `;
}

/** The verdict on one sentence against the user's words: { ok, hits, userWritten }. `sources` is testimonialSources(…). */
export function judgeSentence(sentence, sources = '') {
  const hits = testimonialHits(sentence);
  if (!hits.length) return { ok: true, hits, userWritten: false };
  const n = normText(sentence);
  const src = typeof sources === 'string' ? sources : testimonialSources(sources);
  const userWritten = n.length >= 8 && src.includes(` ${n} `);
  if (userWritten) return { ok: true, hits, userWritten: true };
  const stated = (h) => h.kind !== 'experience' && src.includes(` ${normText(h.match)} `);
  return { ok: hits.every(stated), hits, userWritten: false };
}

export const TESTIMONIAL_RECIPES = Object.freeze(['testimonial_video', 'testimonial', 'customer_story', 'product_review', 'before_after', 'transformation', 'ugc_addiction', 'social_proof', 'storytime']);
const ASK_RES = [
  /\btestimonials?\b/i,
  /\b(?:customer|client|user|buyer|shopper|patient|member|reviewer)s?(?:'s|s')? (?:reviews?|stor(?:y|ies)|voice|quotes?|words|perspective|experience|results?|feedback|love|praise)\b/i,
  /\b(?:reviews?|review-style|reviewer)(?: style| video| ad| format)\b|\b(?:review|rating) ad\b|\bstar ratings?\b|\b[45][- ]star\b/i,
  /\bin (?:a|the|their|her|his) (?:happy )?(?:customer|client|user|buyer)'?s? (?:voice|words|perspective)\b|\bas (?:a|the) (?:happy |real |satisfied )?(?:customer|client|user|buyer)\b/i,
  /\bfirst[- ]person\b|\b(?:her|his|their|my|own) (?:personal )?(?:experience|results?|story|journey|transformation)\b/i,
  /\bbefore[- ]?(?:and|&|\/|-)[- ]?after\b|\bsocial proof\b|\bword[- ]of[- ]mouth\b|\bcustomer love\b|\bunboxing review\b|\bhonest review\b/i,
  /\b(?:say|says|saying|mention|mentions|claim|claims|talk about|talks about|share|shares|show|shows)\b[^.!?\n]{0,40}\b(?:results?|cut|cuts|reduced|halved|doubled|cleared|fixed|saved|lost|gained|transformed|changed (?:my|her|his|their))\b/i,
  /\b(?:specific|real|actual|measurable|visible|her|his|their|my|customer) results?\b|\bresults? (?:after|in|within) \w+ (?:days?|weeks?|months?)\b/i,
  /\bi(?:'ve| have) been using\b|\bchanged my life\b|\bmy (?:new )?obsession\b/i,
];
export function testimonialAsked({ text = '', pickedRecipe = '' } = {}) {
  if (TESTIMONIAL_RECIPES.includes(String(pickedRecipe || '').trim())) return true;
  const t = apos([].concat(text).filter((x) => typeof x === 'string').join('\n'));
  return !!t.trim() && ASK_RES.some((re) => re.test(t));
}

/** One piece of copy with every invented-testimonial sentence removed, line by line. A user-written sentence is kept as
 *  written. Returns { text, removed: [sentences], userWrittenFirstPerson: bool }. Pure. */
export function guardText(text, sources = '') {
  const t = String(text ?? '');
  const removed = []; let userWrittenFirstPerson = false;
  if (!t.trim()) return { text: t, removed, userWrittenFirstPerson };
  const src = typeof sources === 'string' ? sources : testimonialSources(sources);
  const lines = t.split('\n').map((line) => {
    const pieces = sentencePieces(line);
    const kept = pieces.filter((p) => {
      if (!p.trim()) return true;
      const v = judgeSentence(p, src);
      if (v.userWritten && v.hits.some((h) => h.kind === 'experience')) userWrittenFirstPerson = true;
      if (!v.ok) removed.push(p.trim());
      return v.ok;
    });
    return kept.length === pieces.length ? line : kept.join('').replace(/\s+$/, '');
  });
  return { text: removed.length ? lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() : t, removed, userWrittenFirstPerson };
}

const scrubFrom = (s, gone) => {
  let out = String(s ?? '');
  for (const g of gone) { const x = String(g || '').trim(); if (x.length >= 6) out = out.split(x).join(''); }
  return out.replace(/["“”]\s*["“”]/g, '').replace(/[ \t]{2,}/g, ' ');
};

export function guardCreative(creative, { sources = '', fallback = '', asked = false } = {}) {
  const removed = [];
  if (!creative || typeof creative !== 'object') return { removed };
  if (asked) { creative.speaker_role = 'user_script'; return { removed, asked: true }; }
  const src = typeof sources === 'string' ? sources : testimonialSources(sources);
  const fb = String(fallback || '').trim();
  const safeFb = fb && judgeSentence(fb, src).ok ? fb : '';
  let spokenUser = false;
  const fix = (obj, key, { whole = false, spoken = false } = {}) => {
    if (!obj || typeof obj[key] !== 'string' || !obj[key].trim()) return;
    const r = guardText(obj[key], src);
    if (spoken && r.userWrittenFirstPerson) spokenUser = true;
    if (!r.removed.length) return;
    removed.push(...r.removed);
    obj[key] = whole ? (r.text.trim() || safeFb) : r.text;
  };
  for (const v of Array.isArray(creative.copy) ? creative.copy : []) {
    if (!v || typeof v !== 'object') continue;
    const hadBody = typeof v.primary_text === 'string' && !!v.primary_text.trim();
    fix(v, 'headline', { whole: true }); fix(v, 'primary_text'); fix(v, 'description'); fix(v, 'cta');
    if (hadBody && !v.primary_text.trim() && safeFb) v.primary_text = safeFb;
  }
  if (creative.organic && typeof creative.organic === 'object') fix(creative.organic, 'caption');
  const sb = creative.video_storyboard;
  if (sb && typeof sb === 'object') {
    fix(sb, 'hook'); fix(sb, 'cta');
    const scenes = Array.isArray(sb.scenes) ? sb.scenes : [];
    const hadWords = scenes.some((s) => s && typeof s.voiceover === 'string' && s.voiceover.trim());
    for (const s of scenes) { if (!s || typeof s !== 'object') continue; fix(s, 'voiceover', { spoken: true }); fix(s, 'on_screen'); }
    if (hadWords && removed.length && !scenes.some((s) => s && typeof s.voiceover === 'string' && s.voiceover.trim()) && safeFb) {
      const first = scenes.find((s) => s && typeof s === 'object'); if (first) first.voiceover = safeFb;
    }
    if (removed.length) for (const s of scenes) if (s && typeof s.visual === 'string') s.visual = scrubFrom(s.visual, removed);
  }
  if (removed.length && creative.image_concept && typeof creative.image_concept.prompt === 'string') creative.image_concept.prompt = scrubFrom(creative.image_concept.prompt, removed);
  creative.speaker_role = spokenUser ? 'user_script' : 'presenter';
  return { removed: [...new Set(removed)] };
}

export function guardVariants(variants, { sources = '', fallback = '', asked = false } = {}) {
  const removed = [];
  if (asked) return { removed, asked: true };
  const src = typeof sources === 'string' ? sources : testimonialSources(sources);
  const fb = String(fallback || '').trim();
  const safeFb = fb && judgeSentence(fb, src).ok ? fb : '';
  for (const v of Array.isArray(variants) ? variants : []) {
    if (!v || typeof v !== 'object') continue;
    const mine = [];
    const take = (key, whole) => {
      if (typeof v[key] !== 'string' || !v[key].trim()) return;
      const r = guardText(v[key], src); if (!r.removed.length) return;
      mine.push(...r.removed); v[key] = whole ? (r.text.trim() || safeFb) : r.text;
    };
    take('headline', true); take('supporting', false); take('cta', false);
    if (v.storyboard && typeof v.storyboard === 'object') mine.push(...guardCreative({ video_storyboard: v.storyboard }, { sources: src, fallback: safeFb }).removed);
    if (mine.length && typeof v.prompt === 'string') v.prompt = scrubFrom(v.prompt, mine);
    removed.push(...mine);
  }
  return { removed: [...new Set(removed)] };
}

