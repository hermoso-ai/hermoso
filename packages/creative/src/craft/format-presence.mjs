
export const PERSON_LED_RECIPES = new Set([
  'ugc_selfie', 'ugc_unboxing', 'ugc_demo', 'ugc_tryon', 'ugc_shopping', 'ugc_delivery',
  'gadget_saved_me', 'secret_hack', 'ugc_addiction', 'couple_sharing', 'testimonial_video',
  'grwm', 'reaction', 'qna', 'myth_bust', 'founder_pov', 'storytime', 'street_interview', 'skit', 'day_in_life',
  'podcast_clip', 'yapper',
  'tryon_photo',
]);
export const PERSON_FREE_RECIPES = new Set([
  'ugc_product', 'product_film', 'food_film', 'kinetic_type', 'explainer',
  'studio_product', 'flat_lay', 'amazon_listing', 'infographic', 'bold_poster', 'quote_card', 'stat_card',
  'levitating_product',
]);

export function recipePresence(id) {
  const r = String(id || '');
  if (PERSON_LED_RECIPES.has(r)) return 'person';
  if (PERSON_FREE_RECIPES.has(r)) return 'none';
  return 'open';
}

const TALENT_NONE_RE = /\b(?:faceless|no\s+(?:people|person|humans?|faces?|talent|actors?|presenter|creator|one\s+on\s+camera)|without\s+(?:people|humans?|a\s+person|a\s+creator)|product[-\s]only|hands[-\s]only|nobody\s+on\s+camera)\b/i;
const TALENT_PERSON_RE = /\b(?:creator[-\s]led|person[-\s]led|talking[-\s]head|on[-\s]camera\s+(?:creator|person|talent|presenter|host|spokesperson)|(?:with|featuring|starring)\s+(?:a|an|our|my)\s+(?:creator|presenter|spokesperson|influencer|host|actor|actress|model|chef|founder|person|woman|man)|a\s+(?:creator|person|presenter|host)\s+(?:on\s+camera|talking|reviewing|holding|using))\b/i;
const SELF_CAST_RE = /\b(?:(?:of|starring|featuring)\s+(?:me|myself)\b|(?:me|myself)\s+(?:holding|using|wearing|talking|showing|reviewing|unboxing|drinking|eating|applying|trying|tasting|opening|pouring|cooking|smiling|demoing|demonstrating|on\s+camera|in\s+(?:it|the\s+(?:ad|video|photo|picture|shot)))\b|this\s+is\s+(?:me|my\s+(?:face|photo|selfie))\b|i['’]?m\s+(?:holding|using|wearing|talking|showing|reviewing|unboxing)\b|i\s+am\s+(?:holding|using|wearing|talking|showing|reviewing|unboxing)\b|my\s+(?:own\s+)?(?:face|selfie|likeness)\b|(?:put|cast)\s+me\s+in\b)/i;
export function talentAsked(text = '', field = null) {
  const f = String(field || '').trim().toLowerCase();
  if (['creator', 'person', 'people', 'on_camera', 'creator_led', 'creator-led', 'true'].includes(f)) return 'person';
  if (['product_only', 'product-only', 'none', 'faceless', 'no_person', 'false'].includes(f)) return 'none';
  const t = String(text || '');
  if (TALENT_NONE_RE.test(t)) return 'none';
  if (TALENT_PERSON_RE.test(t) || SELF_CAST_RE.test(t)) return 'person';
  return null;
}
const PRESENCE_Q_RE = /creator[-\s]?led|product[-\s]?only|person\s+on\s+camera|who\s+(?:is|should\s+be)\s+on\s+camera/i;
export function isPresenceQuestion(q) {
  if (!q) return false;
  const opts = (Array.isArray(q.options) ? q.options : []).map((o) => (typeof o === 'string' ? o : `${o?.label || ''} ${o?.subtitle || ''}`)).join(' ');
  return PRESENCE_Q_RE.test(String(q.question || '')) || PRESENCE_Q_RE.test(opts);
}
export function dropAnsweredPresence(clarify) {
  if (!clarify || typeof clarify !== 'object') return clarify ?? null;
  if (Array.isArray(clarify.questions)) { const qs = clarify.questions.filter((q) => !isPresenceQuestion(q)); return qs.length ? { ...clarify, questions: qs } : null; }
  return isPresenceQuestion(clarify) ? null : clarify;
}

export const CREATOR_MODES = ['on_camera', 'auxiliary', 'none'];
export const creatorModeTalent = (m) => (m === 'on_camera' ? true : (m === 'auxiliary' || m === 'none') ? false : null);

export function resolvePresence({ recipe = '', declared = null, asked = null, creatorMode = null } = {}) {
  const d = typeof declared === 'boolean' ? declared : null;
  let talent = d, source = d == null ? 'none' : 'plan';
  const fmt = recipePresence(recipe);
  const mode = creatorModeTalent(creatorMode);
  if (asked === 'person') { talent = true; source = 'asked'; }
  else if (asked === 'none') { talent = false; source = 'asked'; }
  else if (fmt === 'person') { talent = true; source = 'format'; }
  else if (fmt === 'none') { talent = false; source = 'format'; }
  else if (mode != null) { talent = mode; source = 'creator_mode'; }
  return { talent, source, format: fmt, flipped: d != null && talent != null && d !== talent };
}

const FORMAT_WORD_RE = /\b(?:ugc|creator|influencer|testimonial|review|unboxing|try[-\s]?on|tutorial|demo|talking|selfie|grwm|vlog|skit|interview|podcast|founder|faceless|product[-\s]only|hands|product\s+(?:film|shot|video|photo)|packshot|cinematic|commercial|tv\s+spot|trailer|anthem|kinetic|typograph\w*|motion[-\s]design|explainer|animated|animation|cartoon|anime|claymation|stop[-\s]motion|carousel|slideshow|meme|poster|infographic|listing|flat[-\s]?lay|lifestyle|asmr|b[-\s]?roll|voice[-\s]?over|narrat\w*|person|people|someone|woman|man|model|actor|presenter|host|chef)\b/i;
const MEDIUM_WORD_RE = /\b(?:video|videos|reel|reels|clip|short|shorts|film|spot|image|images|photo|photos|picture|static|still|carousel|story|stories|post|gif|banner|thumbnail|\d{1,3}\s*[-–]?\s*(?:s|sec|secs|second|seconds|min|minute)s?)\b/i;
export function isBareAsk({ text = '', forcedRecipe = '', reference = false, refine = false } = {}) {
  if (forcedRecipe || reference || refine) return false;
  const t = String(text || '').trim();
  if (!t) return false;
  if (FORMAT_WORD_RE.test(t) || MEDIUM_WORD_RE.test(t)) return false;
  if (t.length > 320) return false;
  return t.split(/\s+/).length <= 30;
}
export const BARE_ASK_QUESTION = {
  question: 'Creator-led or product-only?',
  options: [
    { label: 'Creator-led', subtitle: 'A person on camera shows and talks about it' },
    { label: 'Product-only', subtitle: 'Just the product, no person (hands at most)' },
  ],
};

export function presenceNote({ talent, source, format } = {}) {
  if (talent == null) return '';
  const who = talent ? 'a person on camera' : 'nobody on camera (hands at most)';
  const why = source === 'asked' ? 'as you asked'
    : source === 'format' ? (talent ? 'this format is creator-led' : 'this format is product-only')
    : source === 'creator_mode' ? 'the concept\'s creator mode'
    : 'the planner\'s pick for this brief';
  const flip = talent ? "pass talent:'product_only' (or say product-only) for a version without a person" : "pass talent:'creator' (or say creator-led) to put a person on camera";
  return `People: ${who}, ${why}.${source === 'asked' ? '' : ` To change it, ${flip}.`}${format === 'none' && source === 'format' ? ' A person is never added to this format unless you ask.' : ''}`;
}
