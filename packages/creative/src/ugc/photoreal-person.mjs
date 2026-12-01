
const ILLUSTRATED_WORDS = 'cartoons?|cartoony|cartoonish|animation|anime|2d|flat[- ]?vector|vector art|cel[- ]?shad\\w*|claymation|stop[- ]?motion|pixar|3d[- ](?:render\\w*|animat\\w*|character)|hand[- ]?drawn|motion graphics';
const ILLUSTRATED_WEAK = 'animated|illustrated|illustration|watercolou?r|doodle|manga|comic[- ]?(?:book|strip)|isometric';
const MEDIUM_NOUNS = 'ads?|advert\\w*|commercials?|spots?|videos?|films?|movies?|clips?|reels?|shorts?|tiktoks?|trailers?|teasers?|promos?|explainers?|stor(?:y|ies)|series|episodes?|sequences?|pieces?|versions?|takes?|edits?|one|styles?|styled|looks?|aesthetics?|feel|vibes?|treatments?|medium|format|renders?|rendering|animation|worlds?|universe|scenes?|settings?|characters?|mascots?|people|person|wom[ae]n|m[ae]n|girls?|boys?|guys?|kids?|child(?:ren)?|figures?|creatures?|avatars?|hosts?|narrators?|presenters?|text|type|typography|titles?|infographics?|views?';
const ART_OBJECTS = 'labels?|labell?ing|packag\\w*|packs?|packets?|tins?|cans?|box(?:es)?|bottles?|jars?|bags?|pouch(?:es)?|wrappers?|wraps?|cartons?|sleeves?|lids?|caps?|logos?|wordmarks?|prints?|patterns?|motifs?|designs?|graphics?|artworks?|illustrations?|drawings?|paintings?|covers?|books?|storybooks?|notebooks?|magazines?|pages?|cards?|postcards?|posters?|murals?|tattoos?|t-?shirts?|tees?|shirts?|hoodies?|sweaters?|jackets?|socks?|stickers?|decals?|signs?|signage|billboards?|banners?|screens?|displays?|tvs?|televisions?|monitors?|laptops?|phones?|tablets?|mugs?|cups?|totes?|wallpapers?|walls?|menus?|maps?|tiles?|fabrics?|toys?|figurines?|plush\\w*|puppets?|merch\\w*|branding';
const GAP_STOP = 'and|or|but|in|into|on|at|for|with|to|of|as|like|by|about|the|an?|every|each|this|that|her|his|its|their|our|your|while|when|then|is|are';
const ILLUSTRATED_RE = new RegExp(`\\b(?:${ILLUSTRATED_WORDS})\\b`, 'i');
const NEGATED_RE = new RegExp(`\\b(?:not|no|never|non|without|instead of|rather than|avoid(?:ing)?|nothing|none of|pas|sans|jamais|sin|nunca|kein\\w*|nicht|ohne|senza|mai|sem|nem)\\b[\\s,a-z-]{0,24}?\\b(?:${ILLUSTRATED_WORDS}|${ILLUSTRATED_WEAK})\\b`, 'gi');
const OBJECT_HAS_RE = new RegExp(`\\b(?:${ART_OBJECTS})\\b(?:['’]s)?\\s+(?:(?:that|which)\\s+)?(?:has|have|had|having|with|shows?|showing|features?|featuring|bears?|bearing|carries|carrying|sports?|sporting|printed with|covered (?:in|with)|decorated with|full of|of|is|are)\\s+(?:(?!(?:as|in|into|like|but|and|then|while)\\b)[a-z0-9'’-]+\\s+){0,3}?(?:${ILLUSTRATED_WORDS})\\b`, 'gi');
const OBJECT_MOD_RE = new RegExp(`\\b(?:${ILLUSTRATED_WORDS})\\b[\\s-]+(?:(?:style|styled|themed|inspired|looking)[\\s-]+)?(?:(?!(?:${GAP_STOP}|${MEDIUM_NOUNS})\\b)[a-z0-9'’-]+[\\s-]+){0,2}?(?:${ART_OBJECTS})\\b`, 'gi');
const OBJECT_ON_RE = new RegExp(`\\b(?:${ILLUSTRATED_WORDS})\\b(?:[\\s-]+(?!(?:${GAP_STOP}|${MEDIUM_NOUNS})\\b)[a-z0-9'’-]+){0,3}?\\s+(?:(?:printed|painted|drawn|stuck|playing|showing)\\s+)?(?:(?:on|onto|across|around|inside|upon|over)\\s+(?:the|its|her|his|their|an?|that|this|our|your|my|each|every)\\s+(?:[a-z0-9'’-]+\\s+){0,2}?(?:${ART_OBJECTS})\\b|in\\s+the\\s+background\\b)`, 'gi');
const MEDIUM_LEADS = `(?:make|makes|making|made|keep|want|wants|wanted|need|needs|prefer|get|turn|render|rendered|draw|drawn|film|filmed|shoot|shot|do|done|try)\\s+(?:it|this|that|them|these|everything|something|the\\s+(?:whole\\s+)?(?:thing|ad|video|spot|film|clip))|(?:it|this|that|everything|ad|video|spot|film|clip|thing|one|style|look)(?:['’]s|\\s+(?:is|was|be|(?:should|must|could|can|will|would|to|has to|needs to)\\s+be))|as|in|into|like|but|fully|entirely|completely|purely|something|all`;
const WEAK_ASK_RE = new RegExp(`\\b(?:${ILLUSTRATED_WEAK})\\b[\\s-]+(?:(?!(?:${GAP_STOP})\\b)[a-z0-9'’-]+\\s+){0,2}?(?:${MEDIUM_NOUNS})\\b|\\b(?:${MEDIUM_LEADS})\\s+(?:(?:an?|the|all|fully|entirely|completely|more|into|as|in|to be)\\s+){0,2}(?:${ILLUSTRATED_WEAK})\\b(?=\\s*(?:$|[.,;:!?)/|\\n—–]|\\s(?:and|or|but|with|for|in|on|at|to|about|please|too|instead|not|if|so|rather|by|of|from)\\b))|(?:^|\\n)\\s*(?:(?:an?|the|fully|all)\\s+)?(?:${ILLUSTRATED_WEAK})\\b(?=\\s*(?:$|[.,;:!?)/|\\n—–]))`, 'i');
export function illustratedAsked(text) {
  const t = String(text || '').replace(NEGATED_RE, ' ').replace(OBJECT_HAS_RE, ' ').replace(OBJECT_MOD_RE, ' ').replace(OBJECT_ON_RE, ' ');
  return ILLUSTRATED_RE.test(t) || WEAK_ASK_RE.test(t);
}

export function mediumAskText(creative, brief = '') {
  return [brief, creative?.concept, creative?.recipe_label, creative?.render_style].map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean).join('\n');
}
export function illustratedPlan(creative, { brief = '', animated = false } = {}) {
  const m = String(creative?.medium || '').toLowerCase();
  if (m === 'illustrated') return true;
  if (m === 'photoreal' || m === 'live_action' || m === 'live-action') return false;
  return animated === true || illustratedAsked(mediumAskText(creative, brief));
}
const LIVE_ASK_RE = /\b(?:live[- ]action|photoreal\w*|photo[- ]?realistic|real (?:people|person|footage|humans?|actors?|life))\b/i;
export function mediumAskedIn(...texts) {
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = String(texts[i] || '');
    if (!t.trim()) continue;
    if (illustratedAsked(t)) return 'illustrated';
    if (t.replace(NEGATED_RE, '\u0000') !== t || LIVE_ASK_RE.test(t)) return 'live';
  }
  return '';
}

export const LIVE_ACTION_LEAD = 'LIVE-ACTION FILM, PHOTOGRAPHED ON A REAL CAMERA: every frame of this ad is real camera footage of real people and real objects — true skin with visible pores and fine facial hair, individual hair strands, real fabric weave, real surfaces, real optics with natural depth of field and faint sensor grain. One photographic medium from the first frame to the last. ';

export function boardSpeaksOnCamera(sb) {
  return (Array.isArray(sb?.scenes) ? sb.scenes : []).some(s => String(s?.voiceover || '').trim().split(/\s+/).filter(Boolean).length > 0 && String(s?.audio_delivery || '').toLowerCase() !== 'voiceover');
}

export function personRefModel(videoModels) {
  return (Array.isArray(videoModels) ? videoModels : []).find(m => m && m.personRef === true && !m.deprecated) || null;
}

export function orderedMedium({ personOnCamera = false, askText = '', illustrated = null } = {}) {
  if (illustrated == null ? illustratedAsked(askText) : illustrated) return 'illustrated';
  return personOnCamera ? 'photoreal' : '';
}

const AGE_TERMS = /\b(?:early|mid|late)[- ]?(?:teens|20s|30s|40s|50s|60s|70s)\b|\b\d{2}s\b|\b\d{2}[- ]?year[- ]?old\b|\b(?:teen(?:age)?|twenty|thirty|forty|fifty|sixty)[- ]?something\b|\b(?:young|older|elderly|middle[- ]aged)\b/gi;
const HAIR_TERMS = /\b(?:hair|locs|dreadlocks|braids?|braided|bob|curls|curly|coily|afro|ponytail|bun|balayage|highlights|bangs|fringe|buzz ?cut|shaved head|bald|waves|wavy|straight hair|pixie|blonde|brunette|redhead|auburn|espresso|copper|platinum|grey|gray|silver)\b/gi;
const FACE_TERMS = /\b(?:freckles?|moles?|beauty mark|dimples?|cheekbones?|skin|complexion|eyes?|eyebrows?|brows|lashes|smoky eye|makeup|lips?|beard|stubble|moustache|mustache|glasses|jawline|features|tattoos?|piercings?)\b/gi;
const PERSON_NOUN = /\b(?:woman|man|girl|guy|lady|gentleman|person|creator|presenter|host|model|talent|actor|actress|mom|mum|dad|mother|father)\b/i;
export function castingDescription(sb) {
  const src = [String(sb?.static_description || ''), ...(Array.isArray(sb?.scenes) ? sb.scenes : []).map(s => String(s?.visual || ''))];
  const n = (s, re) => (s.match(re) || []).length;
  let best = '', bestScore = 0, more = '';
  for (const text of src) {
    const sents = text.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+/).map(x => x.trim());
    for (let i = 0; i < sents.length; i++) {
      const s = sents[i];
      if (!s || !PERSON_NOUN.test(s)) continue;
      const score = n(s, AGE_TERMS) * 2 + n(s, HAIR_TERMS) + n(s, FACE_TERMS);
      if (score <= bestScore) continue;
      let tail = '';
      for (let j = i + 1; j < sents.length && j <= i + 2; j++) {
        const t = sents[j];
        if (!/^(?:She|He|They|Her|His|Their)\b/.test(t) || !(n(t, HAIR_TERMS) >= 1 || n(t, FACE_TERMS) >= 2)) break;
        tail += ` ${t}`;
      }
      bestScore = score; best = s; more = tail.trim();
    }
  }
  if (bestScore < 2) return '';
  if (more) best = best.length + 1 + more.length <= 320 ? `${best} ${more}` : `${best.slice(0, Math.max(80, 318 - more.length)).replace(/[,;]?\s+\S*$/, '')}… ${more}`;
  return best.slice(0, 320);
}
