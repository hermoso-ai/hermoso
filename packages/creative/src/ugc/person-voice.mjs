
const VOICE_SEX_MAP = new Map([["male", "male"], ["female", "female"], ["male-adult", "male"], ["male-young", "male"], ["male-older", "male"], ["female-adult", "female"], ["female-young", "female"], ["female-older", "female"]]);
export const VOICE_SEX = VOICE_SEX_MAP;
/** Teach the module the sex of named voices: { voiceName: "male" | "female" } or capability rows [{ id, sex }]. */
export function registerVoiceSex(rows) {
  const list = Array.isArray(rows) ? rows : Object.entries(rows || {}).map(([id, sex]) => ({ id, sex }));
  for (const r of list) { const sx = String(r?.sex || r?.gender || "").toLowerCase(); if (r?.id && (sx === "male" || sx === "female")) VOICE_SEX_MAP.set(String(r.id).trim().toLowerCase(), sx); }
}
/** "male" | "female" | null for a voice name. */
export function voiceSex(name) {
  const k = String(name || "").trim().toLowerCase();
  return VOICE_SEX_MAP.get(k) || null;
}

export function defaultPersonVoices({ male = "male-adult", female = "female-adult" } = {}) {
  return Object.freeze({ male: Object.freeze({ young: "male-young", adult: male, older: "male-older" }), female: Object.freeze({ young: "female-young", adult: female, older: "female-older" }) });
}

const MALE_RE = /\b(man|men|male|guy|dude|boy|gentleman|husband|father|dad|son|brother|bro|mr|he|him|his|himself|beard|bearded|moustache|mustache)\b/i;
const FEMALE_RE = /\b(woman|women|female|girl|lady|wife|mother|mom|mum|daughter|sister|mrs|ms|miss|she|her|hers|herself)\b/i;
/** Gender stated in a profile's words ("a man in his 30s…"); null when it says nothing, or says both. */
export function genderFromText(text) {
  const s = String(text || '');
  const m = MALE_RE.test(s), f = FEMALE_RE.test(s);
  return m && !f ? 'male' : f && !m ? 'female' : null;
}
/** Age band stated in a profile's words; null when it says nothing. */
export function ageFromText(text) {
  const s = String(text || '').toLowerCase();
  const n = /\b(?:in (?:his|her|their) (?:early |mid |late |mid-)?|aged? |age )(\d)0s\b/.exec(s) || /\b(\d{2})[ -]?(?:year[ -]old|yo)\b/.exec(s) || /\b(?:early|mid|late)[- ]?(\d)0s\b/.exec(s);
  if (n) { const d = Number(n[1]); const years = d < 10 ? d * 10 : d; return years < 30 ? 'young' : years < 55 ? 'adult' : 'older'; }
  if (/\b(teen|teenage|young|youthful|college|student|twenty-?something|gen[ -]?z)\b/.test(s)) return 'young';
  if (/\b(elderly|senior|older|grey-haired|gray-haired|retired|grandm|grandp|granny|grandpa)\b/.test(s)) return 'older';
  if (/\b(middle-aged|middle aged)\b/.test(s)) return 'adult';
  return null;
}
const normGender = (g) => (g === 'male' || g === 'female' ? g : null);
const normAge = (a) => (a === 'young' || a === 'adult' || a === 'older' ? a : null);

export function pickPersonVoice({ voice = null, voiceClone = null, personaVoice = null, person = {}, voices = defaultPersonVoices() } = {}) {
  const named = String(voice || '').trim();
  if (named) return { voice: named, why: 'caller' };
  if (voiceClone) return { voice: null, why: 'clone' };
  const gender = normGender(person?.gender), age = normAge(person?.age) || 'adult';
  const persona = String(personaVoice || '').trim();
  if (persona) {
    const ps = voiceSex(persona);
    if (!gender || !ps || ps === gender) return { voice: persona, why: 'persona' };
    if (gender) return { voice: voices[gender][age], why: 'person', overrode: persona };
  }
  if (gender) return { voice: voices[gender][age], why: 'person' };
  return { voice: null, why: 'unknown' };
}

/** The sentence a caller reads when nothing tells us who is speaking — an ASK, free, never a guessed gender. */
export function personVoiceAskError(voices = defaultPersonVoices()) {
  const order = (g) => [...new Set([g.adult, g.young, g.older])].join(' or ');
  const f = order(voices.female), m = order(voices.male);
  return Object.assign(new Error(`I couldn’t tell who is speaking in that photo, so I didn’t pick a voice for them. Nothing was rendered. Send it again with a voice: ${f} for a woman, ${m} for a man.`),
    { status: 400, code: 'voice_needed', _authored: true, _userInput: true, _debug: 'person voice unknown' });
}

export const PERSON_TRAITS_SYSTEM = 'You look at a portrait that will be animated into a talking video, and say what kind of voice the viewer would expect to hear from the one main person in it. Answer from how they present in the picture. Use "unclear" when there is no clear single person, or you genuinely cannot tell.';
export const PERSON_TRAITS_PROMPT = 'The main person in this photo will speak to camera. Would a viewer expect a male or a female voice, and does the person look young (under ~30), adult (~30-55) or older (55+)?';
export const PERSON_TRAITS_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false, properties: {
  voice: { type: 'string', enum: ['male', 'female', 'unclear'] },
  age: { type: 'string', enum: ['young', 'adult', 'older', 'unclear'] },
}, required: ['voice', 'age'] });
/** The model's answer → { gender, age } with 'unclear' as null. */
export function parsePersonTraits(o) {
  return { gender: normGender(o?.voice), age: normAge(o?.age) };
}

export function speakingGender({ castLook = '', castVoice = '', cast: isCast = false, personText = '', planGender = '', narrator = false } = {}) {
  const plan = normGender(planGender);
  const cast = genderFromText(castLook);
  if (cast) return cast;
  if (isCast) return voiceSex(castVoice) || null;
  if (narrator && plan) return plan;
  return genderFromText(personText) || plan || null;
}
const AGE_WORDS = { young: 'young adult', adult: 'adult', older: 'older' };
/** The one sentence that tells a native-audio model whose voice speaks. '' when the sex is unknown. */
export function voiceSexLine({ gender = null, age = null, narrator = false } = {}) {
  const g = normGender(gender); if (!g) return '';
  const a = normAge(age);
  const who = g === 'female' ? "a woman's" : "a man's";
  return ` VOICE: every spoken line is ${who} voice${a ? ` (${AGE_WORDS[a]})` : ''}${narrator ? ', the narrator\'s' : ''}, clearly ${g}, the same voice from the first line to the last.`;
}

const ADULT_NOUN_RE = /\b(woman|women|man|men|mother|mom|mum|father|dad|wife|husband|grandm\w*|grandp\w*|lady|gentleman|adult)\b/i;
const CHILD_NOUN_RE = /\b(child|children|kid|kids|toddler|baby|girl|boy|teen|teenager|little one)\b/i;
export function characterAgeLock(personSentence = '') {
  const s = String(personSentence || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const age = ageFromText(s);
  if (CHILD_NOUN_RE.test(s) && !ADULT_NOUN_RE.test(s)) return '';
  if (!ADULT_NOUN_RE.test(s) && age !== 'adult' && age !== 'older') return '';
  return ` CHARACTER AGE AND BUILD, AS PLANNED: "${s.replace(/"/g, "'").slice(0, 260)}". A grown adult with an adult face, adult proportions and an adult body whatever the style or the scale: a tiny or stylized character is still a grown-up, never drawn as a child, a toddler or a teenager.`;
}
