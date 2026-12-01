
import { parseTimedTranscript } from './timed-transcript.mjs';
import { voWordBand } from './vo-density.mjs';

export const ORGANIC_BY_OWNER = new Set(['podcast_clip']);
export const REGISTERS = ['organic', 'story', 'authentic', 'commercial'];
export function spokenRegisterOf(id, { authentic = false, organic = false, story = false } = {}) {
  const r = String(id || '');
  if (story) return 'story';
  if (organic || ORGANIC_BY_OWNER.has(r)) return 'organic';
  if (authentic) return 'authentic';
  return 'commercial';
}
export function ctaPolicyFor(register, { asked = false } = {}) {
  if (asked) return 'crafted';
  if (register === 'organic' || register === 'story') return 'none';
  if (register === 'authentic') return 'soft';
  return 'crafted';
}
const CTA_ASK_RE = /\b(cta|call[- ]to[- ]action|shop now|link in bio|link below|use code|promo code|discount|% off|sale|offer|deal|free shipping|buy now|order now|sign up|subscribe|download (?:the|our) app)\b/i;
export function ctaAskedIn(text = '') { return CTA_ASK_RE.test(String(text || '')); }
const UGC_ASK_RE = /\b(ugc|user[- ]generated|creator[- ](?:style|led|video)|influencer|selfie|talking[- ]head|talk(?:s|ing)? (?:to|into) (?:the |his |her |their )?(?:camera|phone|lens)|testimonial|tiktok[- ]style|real (?:person|guy|girl|woman|man|customer|people)|raw|unpolished|lo-?fi)\b/i;
const POLISHED_ASK_RE = /\b(polished|cinematic|commercial|studio shoot|tv spot|broadcast|brand film)\b/i;
export function ugcAskedIn(text = '') { const t = String(text || ''); return UGC_ASK_RE.test(t) && !POLISHED_ASK_RE.test(t); }
export function effectiveRegister(recipeRegister = 'commercial', askText = '') {
  return recipeRegister === 'commercial' && ugcAskedIn(askText) ? 'authentic' : recipeRegister;
}

const CTA_LINE_RE = /\b(?:(?:go\s+|just\s+)?(?:get|grab|try|shop|order|buy|start with|check out|pick up|snag)\b[^.!?]{0,60}\b(?:pack|bundle|starter|set|now|today|yours|one|link|site|code|sale|store)\b|link\s+(?:is\s+)?(?:below|in (?:my|the) bio)|use (?:my |the )?code|(?:sitewide|site-wide) sale|\d+% off|shop now)/i;
const OFFER_LINE_RE = /\b(?:on sale|sitewide|site-wide|\d+% off|discount|promo(?: code)?|use (?:my |the )?code|limited[- ]time|bundle and save|free shipping|deal (?:ends|is on))\b/i;
export function stripClosingCta(scenes = [], { offerOnly = false } = {}) {
  const out = (scenes || []).map((s) => ({ ...s }));
  for (let i = out.length - 1; i >= 0; i--) {
    const vo = String(out[i]?.voiceover || '').trim();
    if (!vo) continue;
    const sents = sentencesOf(vo);
    if (!sents.length) return { scenes: out, dropped: '' };
    const last = sents[sents.length - 1];
    if (!(offerOnly ? OFFER_LINE_RE : CTA_LINE_RE).test(last.replace(/[.!?](?=.)/g, ' '))) return { scenes: out, dropped: '' };
    let keep = sents.slice(0, -1);
    if (keep.length && /^\s*[A-Z][\w'’.&-]*(?:\s+[A-Z][\w'’.&-]*){0,2}[.!]\s*$/.test(keep[keep.length - 1])) keep = keep.slice(0, -1);
    out[i].voiceover = keep.join(' ').replace(/\s{2,}/g, ' ').trim();
    return { scenes: out, dropped: last.trim() };
  }
  return { scenes: out, dropped: '' };
}

const ids = (a) => (Array.isArray(a) && a.length ? a.join(', ') : '(none)');
export const BANNED_CLICHES = ['obsessed', 'game changer', 'you have to try this', 'amazing', 'literally the best', 'so good', '10/10', "I'm shook", 'holy grail', 'trust me', 'must-have', 'changed my life'];
export const STOCK_PHRASE_PRINCIPLE = 'Nothing people only say in ads or influencer videos: no stock opener ("okay, real talk", "stop scrolling"), no hype word ("obsessed", "game changer"), no "trust me". If a line could be pasted into anyone else\'s video unchanged, it is filler: say the specific, plain thing this person would actually say.';
export function spokenRegisterLaw(lists = {}) {
  return `SPOKEN REGISTER (authentic and organic formats: ${ids(lists.authentic)}; ${ids(lists.organic)}). These people are not reading ad copy, they are TALKING. A brief that asks for UGC, a creator, a real person talking to their phone or a testimonial is in this register whatever recipe you pick. Write the lines as ONE pre-written monologue (or, with two people, a real back-and-forth), exact words, each said once, the way this person would actually say it to a friend or to their phone:
• A PRESENTER, TALKING (NO FAKE TESTIMONIALS): a real person showing the product, in the first person for what they are doing and seeing right now ("I'm pressing three drops in, and see, it's already gone"), never a customer reporting their own past use, how long they have used it, a moment of their day it helped, or a result, unless the user asked for a customer voice or results, or wrote that line. Never a feature list, never a stack of claims.
HOW REAL CREATORS TALK (a script that ticks none of these reads as an actor with ad copy, one that ticks every box in every line reads as a parody, so use them the way one real person would):
• OPEN MID-SITUATION, in a full sentence with a verb: a question to the viewer, a reaction in words, or the middle of what they are doing ("You're gonna want to see how this opens."). Never a verbless stat or thesis line ("Two years of drugstore stuff, zero results.", "I'd rather skip breakfast.").
• TALK TO THE VIEWER and point at the thing: say "you" (or "you guys", "y'all") at least once, and "this" / "these" for the product in their hand.
• CONCRETE, ON CAMERA: two or three specifics about what is in front of the camera right now (where they are, what is in their hand, what it does when they use it: "on the bathroom counter", "this little dropper", "it just sinks in"), and who it is for, in plain words ("if your skin goes tight in winter"), never a competitor's brand name and never an invented moment of their own day or their own results.
• MESSY IN THE MIDDLE, CLEAN AT THE START: about one self-correction or restart per 15 seconds ("it's like, no, more like a hotel lobby", "I, I did not expect that") and one or two mid-sentence fillers or hedges ("like", "kinda", "I feel like", "I think", "honestly" at the END of a clause), never as a line's first word. Contractions and spoken forms ("gonna", "'cause"), and at least one longer run-on thought chained with "and", "but", "so" or "'cause".
• A REACTION IS SAID, NOT ONLY PERFORMED: one short spoken reaction where it lands ("Huh.", "Wow.", "Mm, okay."), besides any bracketed cue.
• ONE SMALL HONEST CAVEAT reads true: the box is small, the cap is a bit stiff, it is a little pricey. Only something visible or stated (taste, price, smell, size or convenience), never an invented experience of using it, never safety, health or whether it works, and never one the brief rules out.
• THE BRAND ONCE, EARLY, IN PASSING: named once, inside a sentence that is doing something else ("so this little Lumea bottle, you just press the top and..."). In a paid ad the viewer must HEAR what it is, so the brand or product name is said aloud once (a label on screen is not enough); only an organic post may leave it unsaid, and a brief that asks for no name wins. Never a stand-alone reveal line ("It's <brand>.", "Then I tried this <brand> <product>.", "<product>, from <brand>.").
• CLOSE ON A PLAIN TAKE or let it trail off ("yeah, that's honestly all it does", "and that's the whole thing"); never a purchase verdict they never made ("I'd get it again"), never an imperative "just try them".
• The shape of it, in our own words and about OTHER products on purpose (take the rhythm, never the words, the details or the situation): "You type the name in here, and it prints the strip right out the side." / "Is this pillow actually worth forty bucks? Watch what it does when I let go, and I, I kind of get it." / "The clip's a little stiff at first, I'm not gonna lie, but see, it locks right onto the collar." / "Yeah, that's the lamp, that's all it does."
• It must never sound telegraphic: no strings of clipped fragments like "Thick lather. All natural. Grab one."
• Never a comma-spliced feature list either: a clause with a claim fragment tacked on ("It lathers thick, no bad stuff.", "Freezer to toaster, no bowl, no chalk.") is a spec sheet read aloud. Say it the way a person does, as one sentence with its own verb ("It actually lathers up, and there's nothing weird in it.").
• Every line is a complete, grammatical spoken sentence: the subject and verb agree ("the smell sticks around", never "the smell stick around"), and a dropped word is a typo, not a style.
• At most one or two product facts in the whole script, said casually inside a sentence the way a person drops them, and only facts the brand profile or brief actually states.
• NO taglines, puns, slogans, brand catchphrases, offer or sale announcements ("sitewide sale", "bundle and save", "limited time"), prices, codes or URLs, unless the user's own brief asked for that angle. Customer phrases in the brand memory are language to learn from, not a script to paste, and never a line the presenter says as their own experience.
• The brand voice guide flavours word choice only; on these formats it never turns a person's lines into brand copy.
• A non-verbal cue (a small laugh, a breath, a pause) is a short bracketed cue at the START of the line it belongs to, e.g. "[small laugh] I did not see that coming." Never inside a sentence, never at the end, never more than one per line.
• ${STOCK_PHRASE_PRINCIPLE}
• PACE: the SAME density as any talking ad. A relaxed, natural register changes the delivery (lighter, slower landings, a breath between phrases), never the word count: about ${voWordBand(15).min}-${voWordBand(15).max} words per 15 seconds of talking (a 30s spot about ${voWordBand(30).min}-${voWordBand(30).max}), continuous talk that fills the spot, and the last line ends about a second before the spot does. Never write an engineered or dramatic pause, and never leave seconds of the spot to play in silence; a reaction is a beat inside the talk, not a gap. Only a quiet or ASMR format is sparser.
• CAMERA: these are filmed on a phone (held, propped, or by a friend), or on the format's own set (a podcast's two-camera table). Never a slider, dolly, crane, gimbal or motion-control move; a locked tripod or macro close-up only for a hands-on demo insert.`;
}
export function ctaPolicyLaw(lists = {}) {
  return `CLOSE BY REGISTER (the user naming a CTA, an offer or a link always wins over this):
• ORGANIC (${ids(lists.organic)}) and STORY (${ids(lists.story)}): NO call to action. End on the thought, the laugh, the story's last beat or a closing image. The brand is named at most once, naturally. Never "go grab one", "link below", "shop now", a sale or an offer; a story ends on the story, never a takeaway line or a pitch.
• AUTHENTIC PAID (${ids(lists.authentic)}): at most ONE soft close in the speaker's own words, or none at all: a plain take ("yeah, that's all it does") or a casual pointer ("I'll leave the link down there"), never a purchase verdict they never made. Never an imperative "just try it", never a retail slogan, never an offer announcement.
• COMMERCIAL (every other video recipe): a crafted CTA line or tagline as the final line, said once.
• QUIET FILMS (${ids(lists.quietFilm)}): most scenes carry NO speech (sound design and music carry them); any spoken lines are short and spaced (a few trailer lines, a manifesto's short lines), never wall-to-wall narration or a feature list, and never a URL or domain spoken; the film still CLOSES on one crafted spoken tagline or CTA line, said once.`;
}
export const AUTHENTIC_HOOK_NOTE = 'On AUTHENTIC and ORGANIC formats (see SPOKEN REGISTER) the hook is the first thing a real person would say: specific and mid-situation, a full sentence with a verb, and it does NOT need a number, price, % or time token or a bold claim, and it must not read like a headline. There the brand is named in passing where it comes up (early is fine), never as its own reveal beat. The token rule, the bold-claim rule and the brand-in-the-first-body-beat rule below are for commercial formats.';

export function fitDirections(register) {
  if (register === 'organic' || register === 'story' || register === 'authentic') {
    const close = register === 'authentic'
      ? 'Keep the ending exactly as written (a soft close or none) unless it is one of the lines to fix; never add or restate a call to action, an offer or a sale.'
      : 'This format has NO call to action: never add one, and remove none that the user asked for.';
    return {
      lengthen: `This is a person TALKING (a ${register} format), not ad copy. Add length only as more of what they are showing: what they are doing with it right now, what you can see it do, a natural reaction. Never a new past use, timing or result of their own (by default they present the product; a script already in a customer's voice stays in it). NEVER add product facts, features, claims, taglines or brand phrases, and never repeat a line. Loose, natural spoken sentences with contractions. ${close}`,
      compress: `This is a person TALKING (a ${register} format), not ad copy. Shorten by rewriting each line as a shorter NATURAL spoken sentence with contractions, never by stripping it into clipped fragments or telegraphic noun phrases. Drop whole thoughts rather than words. ${close}`,
      naturalize: `This is a person TALKING (a ${register} format), not ad copy, and some lines read like a spec sheet: a clause with claim fragments spliced on by commas ("It lathers thick, no bad stuff."), or a sentence whose subject and verb do not agree ("the smell stick around"), or a shape real creators never use (the note after each line says which: a verbless fragment becomes a full sentence with a subject and a verb; a stand-alone brand reveal becomes a passing mention inside a sentence that is doing something else, "so this little bottle, you just press the top and..."; an imperative close becomes a plain take, "yeah, that's all it does"). Rewrite ONLY those lines as one natural, grammatical spoken sentence each, with its own verb and contractions ("It actually lathers up, and there's nothing weird in it."), about the same length. Keep every other line exactly as written, keep the order, add no fact, feature, claim or brand phrase. ${close}`,
    };
  }
  return {
    lengthen: 'Deepen it only with what the FACTS below actually say: the concrete moment behind a claim they make, how the product is used, what it is for. Keep the hook first and the CTA as the final line, said exactly once.',
    compress: 'Cut filler and merge ideas; never just squeeze more words in. The CTA stays as the final line, said exactly once.',
    naturalize: 'Rewrite ONLY the lines that are comma-spliced claim fragments or ungrammatical as one natural, grammatical sentence each, about the same length; keep every other line exactly as written, add no fact, and keep the CTA as the final line, said exactly once.',
  };
}

const FRAG_OPEN_RE = /^(?:and\s+|plus\s+)?(?:no|zero|none|nothing|all(?!\s+(?:day|night|week|month|year|morning|afternoon|evening|the time|summer|winter)\b)|100%|pure|real|only|without|less|more|super|extra)\b/i;
const HAS_VERB_RE = /\b(?:is|are|was|were|be|been|am|have|has|had|do|does|did|can|could|will|would|should|get|gets|got|makes?|made|feels?|felt|smells?|keeps?|kept|sticks?|stuck|goes|went|loves?|loved|uses?|used|tries|tried|wants?|needs?|likes?|liked|knows?|knew|thinks?|thought|says?|said|lasts?|works?|worked|leaves?|left|takes?|took|comes?|came|stays?|stayed|tastes?|looks?|sounds?)\b|['’](?:s|re|m|ve|d|ll)\b|n['’]t\b/i;
const PRODUCT_SUBJECT_RE = /^(?:it|this|that|they|these|those|the\s+(?:\w+\s+){0,2}\w+)\s+\w+/i;
const SV_SLIP_RE = /\b(the|this|that|my|his|her|its|our|your)\s+([a-z]{3,}[^s\s,.!?])\s+(?:(?:really|just|still|actually|always|never|totally|honestly)\s+)?(stick|last|work|smell|keep|stay|feel|taste|go|come|hold|leave|look|sound|linger)\b/i;
const SV_CAUSATIVE_RE = /\b(?:make|makes|made|let|lets|help|helps|helped|watch|see|saw|does|did|do|will|can|could|would|should|to|might|must)\s*$/i;
export function listyLines(text = '') {
  const out = [];
  const clean = String(text || '').replace(/\[[^\]]*\]/g, ' ');
  for (const s of sentencesOf(clean)) {
    const parts = s.replace(/[.!?]+["”’']?$/, '').split(/\s*[,;]\s*|\s+[—–]\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const frags = parts.slice(1).filter((p) => wc(p) <= 4 && FRAG_OPEN_RE.test(p) && !HAS_VERB_RE.test(p));
      if (frags.length >= 2 || (frags.length && PRODUCT_SUBJECT_RE.test(parts[0]) && wc(parts[0]) <= 5)) { out.push({ line: s, kind: 'splice', fragments: frags }); continue; }
    }
    const m = SV_SLIP_RE.exec(s);
    if (m && !SV_CAUSATIVE_RE.test(s.slice(0, m.index))) out.push({ line: s, kind: 'agreement', fragments: [m[0]] });
  }
  return out;
}

const SUBJECT_RE = /\b(?:someone|somebody|everyone|everybody|nobody|people|i|i['’](?:m|ve|d|ll)|you|you['’](?:re|ve|ll)|he|she|it|it['’]s|we|they|they['’]re|this|that|these|those|there|there['’]s|my|your|his|her|our|their|me)\b/i;
const BARE_VERB_OPEN_RE = /^(?:(?:actually|really|honestly|seriously|just|and|but|still|also|totally)\s+)?(?!(?:this|that|these|those|less|more|press|glass|dress|class|grass|miss|kiss|boss|yes|plus|bonus|focus|always|perhaps|sometimes|nails|jeans|pants|abs|lots|days|years|weeks|months|hours|minutes|nights|mornings)\b)[a-z]+(?:es|s)\b/i;
const REVEAL_WORDS_RE = /\b(?:it['’]?s|it is|this is|these are|here['’]?s|this|these|that|then|and|so|i|i['’]ve|just|finally|tried|switched|to|found|got|meet|the|a|an|my|new|from|called|by|of|bar|bars|one|ones|stuff|thing|brand|bottle|can|pack|box)\b/gi;
const STAT_OPEN_RE = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|a hundred)\b/i;
const IMPERATIVE_CLOSE_RE = /^(?:(?:honestly|seriously|so|trust me|look|guys),?\s+)*(?:you\s+)?(?:just\s+)?(?:try|grab|get|go\s+(?:get|grab|try)|pick\s+up|order|buy)\b/i;
const nameTokens = (names) => [...new Set((Array.isArray(names) ? names : []).flatMap((n) => String(n || '').toLowerCase().replace(/['’]s\b/g, '').split(/[^a-z0-9]+/)).filter((w) => w.length >= 2))];
export function scriptedLines(voiceovers = [], { names = [], monologue = true, closeAsked = false } = {}) {
  const out = [];
  const lines = (voiceovers || []).map((v) => String(v || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim());
  lines.forEach((text, scene) => { for (const l of listyLines(text)) out.push({ ...l, scene }); });
  if (!monologue) return out;
  const toks = nameTokens(names);
  const flagged = new Set(out.map((l) => l.line));
  let lastScene = -1; lines.forEach((t, i) => { if (t) lastScene = i; });
  const frags = []; let seenSpoken = false;
  lines.forEach((text, scene) => {
    const sents = sentencesOf(text, names);
    sents.forEach((s, k) => {
      if (flagged.has(s)) return;
      const bare = s.replace(/[.!?…"”’']+$/g, '').trim();
      const words = bare.split(/\s+/).filter(Boolean);
      if (!closeAsked && scene === lastScene && k === sents.length - 1 && IMPERATIVE_CLOSE_RE.test(bare)) { out.push({ line: s, kind: 'close', scene, why: 'an imperative close no real creator uses: end on their own verdict' }); flagged.add(s); return; }
      if (toks.length) {
        const low = bare.toLowerCase().replace(/['’]s\b/g, '');
        const named = toks.some((t) => new RegExp(`(^|[^a-z0-9])${t}(?=$|[^a-z0-9])`).test(low));
        const rest = low.replace(REVEAL_WORDS_RE, ' ').split(/[^a-z0-9]+/).filter((w) => w && !toks.includes(w));
        if (named && rest.length <= 1 && words.length <= 9) { out.push({ line: s, kind: 'reveal', scene, why: 'a stand-alone brand reveal: mention it in passing inside a sentence that is doing something else' }); flagged.add(s); return; }
      }
      if (!/\?\s*$/.test(s) && words.length >= 4 && !SUBJECT_RE.test(bare) && (!HAS_VERB_RE.test(bare) || BARE_VERB_OPEN_RE.test(bare) || (STAT_OPEN_RE.test(bare) && /,/.test(bare)))) frags.push({ line: s, kind: 'fragment', scene, why: 'no subject: say it as a full sentence with a subject and a verb', opener: !seenSpoken });
      seenSpoken = true;
    });
  });
  for (const f of frags) if (f.opener || frags.length >= 2) { const { opener, ...l } = f; out.push(l); }
  return out;
}

const CINEMA_MOVE_RE = /\b(?:(?:slow|lateral|gentle|smooth|subtle|motorized|motorised)\s+)*(?:slider|dolly|crane|jib|gimbal|steadicam|motion[- ]control)(?:[\s-]+(?:push[- ]in|pull[- ]out|push|pull|in|out|move|track(?:ing)?|shot|glide|slide|arc|rig))?(?:\s+(?:of\s+)?\d+(?:\.\d+)?\s?(?:cm|%)(?:\s+over\s+\d+(?:\.\d+)?\s?s)?)?(?:,?\s*(?:with\s+)?(?:a\s+)?programmed ease(?:-in-out|-in|-out)?|,?\s*(?:with\s+)?programmed easing)?\b/gi;
const FOCAL_RE = /\s*\b\d{2,3}\s?mm\b(?:[\s-]+(?:lens|macro|look|prime|feel|equivalent))*/gi;
const PROGRAMMED_RE = /(?:\b(?:dolly|slider|crane|jib)[- ](?:in|out))?(?:\b(?:slow|gentle|subtle)\s+)?(?:\b(?:push[- ]in|pull[- ]out|pull[- ]back|push|pull|drift))?\s*\d+(?:\.\d+)?\s?(?:%|cm)\s+over\s+\d+(?:\.\d+)?\s?s(?:,?\s*(?:with\s+)?(?:a\s+)?programmed ease(?:-in-out|-in|-out)?|,?\s*(?:with\s+)?programmed easing)?|,?\s*(?:with\s+)?(?:a\s+)?frame-perfect terminate|,?\s*(?:with\s+)?programmed ease(?:-in-out|-in|-out)?|,?\s*(?:with\s+)?programmed easing|\b(?:dolly|slider|crane|jib)[- ](?:in|out)\b/gi;
export function phoneCameraBelt(camera, { demo = false, prose = false } = {}) {
  const before = String(camera || '');
  const locked = !prose && /\b(tripod|locked|static)\b/i.test(before);
  let c = before.replace(CINEMA_MOVE_RE, prose ? 'handheld phone move' : locked ? '' : 'handheld phone').replace(/\b(with|on|using|and)\s+(?:a|an)?\s*(?=[,.;]|$)/gi, '').replace(/\b(a|an)\s+(?:a|an)\s+/gi, 'a ');
  if (!prose) c = c.replace(PROGRAMMED_RE, (m) => (/push|pull|drift/i.test(m) && !locked ? ' a gentle handheld push' : ''));
  if (!prose) c = trimDanglingLead(c.replace(FOCAL_RE, ''));
  if (!demo && !prose) c = c.replace(/\b(?:extreme\s+)?macro\b/gi, 'close-up');
  c = c.replace(/\b(with|on|and)\s+(?:a\s+)?handheld phone\s+(?:with|and)\s+(?:a\s+)?handheld phone\b/gi, '$1 handheld phone')
    .replace(/,\s*~?\s*-?(?:equivalent\s+)?(?:look|feel)\b/gi, '').replace(/\s~(?=[,\s]|$)/g, '')
    .replace(/\s{2,}/g, ' ').replace(/\s+([,.;])/g, '$1').replace(/,(\s*,)+/g, ',').replace(/^[,;\s]+|[,;\s]+$/g, '').trim();
  return { camera: c || before, changed: c !== before };
}

export function deShout(t) {
  return String(t || '').replace(/\b[A-Z][A-Z'’]{4,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
}
const escRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function saysName(spoken = '', name = '') {
  const t = String(spoken || ''), n = String(name || '').trim();
  return !!(t && n && new RegExp(`(^|[^\\w])${escRe(n)}(?=$|[^\\w])`, 'i').test(t));
}
function pronouncePairs(brand = {}, spoken = '', { saidOnly = false } = {}) {
  const name = String(brand?.name || '').trim(), say = String(brand?.pronounce || '').trim();
  const pairs = [];
  if (name && say && say.toLowerCase() !== name.toLowerCase() && (!saidOnly || !String(spoken || '').trim() || saysName(spoken, name))) pairs.push([name, say]);
  const map = brand?.pronunciations && typeof brand.pronunciations === 'object' && !Array.isArray(brand.pronunciations) ? brand.pronunciations : {};
  const text = String(spoken || '');
  for (const [w, v] of Object.entries(map)) {
    const word = String(w || '').trim(), sv = String(v || '').trim();
    if (!word || !sv || sv.toLowerCase() === word.toLowerCase() || pairs.some(([n]) => n.toLowerCase() === word.toLowerCase())) continue;
    if (!text || !new RegExp(`(^|[^\\w])${escRe(word)}(?=$|[^\\w])`, 'i').test(text)) continue;
    pairs.push([word, sv]);
  }
  return pairs.slice(0, 6);
}
const SYL_WORD = ['', 'one syllable', 'two syllables', 'three syllables', 'four syllables', 'five syllables', 'six syllables'];
function syllablesOf(say = '') {
  const n = String(say || '').split(/[-\s]+/).filter((x) => /[a-z]/i.test(x)).length;
  return n >= 2 && n < SYL_WORD.length ? ` (${SYL_WORD[n]}, each one clearly heard)` : '';
}
export function pronunciationNote(brand = {}, spoken = '') {
  const pairs = pronouncePairs(brand, spoken);
  if (!pairs.length) return '';
  const head = ' PRONUNCIATION (a delivery direction for the voice, never spoken aloud): ';
  if (pairs.length === 1) return `${head}"${pairs[0][0]}" is pronounced ${pairs[0][1]}${syllablesOf(pairs[0][1])}; it is written and spoken as "${pairs[0][0]}".`;
  return `${head}${pairs.map(([n, v]) => `"${n}" is pronounced ${v}${syllablesOf(v)}`).join('; ')}; each is written and spoken as written.`;
}
export function unRespell(t, brand = {}) {
  let s = String(t || '');
  for (const [name, say] of pronouncePairs(brand, '')) s = s.replace(new RegExp(escRe(say), 'gi'), name);
  const map = brand?.pronunciations && typeof brand.pronunciations === 'object' && !Array.isArray(brand.pronunciations) ? brand.pronunciations : {};
  for (const [w, v] of Object.entries(map)) { const word = String(w || '').trim(), sv = String(v || '').trim(); if (word && sv && sv.toLowerCase() !== word.toLowerCase()) s = s.replace(new RegExp(escRe(sv), 'gi'), word); }
  return s;
}
export function splitCues(line) {
  const cues = [];
  const text = String(line || '').replace(/\[([^\]]{1,60})\]/g, (_, c) => { const v = c.replace(/^\*+|\*+$/g, '').trim(); if (v) cues.push(v); return ' '; })
    .replace(/\s*[—–-]\s*([.,!?])/g, '$1').replace(/\s+([.,!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  return { text, cues };
}
export function cueNote(cues = []) {
  const list = (cues || []).map((c) => String(c).trim().replace(/^performs\s+/i, '')).filter(Boolean);
  if (!list.length) return '';
  const said = list.map((c) => (/^(a|an|the)\s/i.test(c) ? c : `${/^[aeiou]/i.test(c) ? 'an' : 'a'} ${c}`));
  return `(${said.join(', then ')} first, performed, never said)`;
}

const WPS = 1.95;
export const NARRATED_TAIL_S = 1.4;
const NB = '․';
const ABBREV_RE = /\b(?:Dr|Mr|Mrs|Ms|Mx|Prof|Sr|Jr|St|Mt|Ft|Capt|Lt|Sgt|Rev|vs|approx|Ave|Blvd)\.(?=\s)/g;
function protectPeriods(t, names = []) {
  let s = String(t || '');
  for (const n of (Array.isArray(names) ? names : [])) { const name = String(n || '').trim(); if (name.includes('.')) s = s.replace(new RegExp(escRe(name), 'gi'), (m) => m.replace(/\./g, NB)); }
  return s.replace(/(\w)\.(?=\w)/g, `$1${NB}`).replace(ABBREV_RE, (m) => m.replace('.', NB)).replace(/\b(No|no)\.(?=\s*\d)/g, `$1${NB}`).replace(/\.(?=\s+[a-z])/g, NB);
}
const sentencesOf = (t, names = []) => (protectPeriods(t, names).match(/[^.!?]+[.!?]*["”’']?/g) || []).map((s) => s.split(NB).join('.').trim()).filter(Boolean);
export function spokenSentences(t, { names = [] } = {}) { return sentencesOf(t, names); }
const wc = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
const CUE_SECONDS = 0.7;
export const INSERT_SECONDS = 1.6;
const BEAT_SPLIT_RE = /\s*→\s*hard cut\b[:.,]?\s*/i;
const SILENT_BEAT_RE = /\b(no face|faceless|face out of frame|faces? (?:is |are )?(?:not|never) (?:shown|visible|in frame)|in silence|silent(?:ly)?|no speech|nobody speaks|no one speaks|without (?:a word|speaking)|mouth closed|chews)\b/i;
const TALK_BEAT_RE = /\b(mid-?sentence|mid-?word|mid-?thought|says|speaks|talks|asks|answers|tells|her line|his line|closing line)\b/i;
const FACE_BEAT_RE = /\b(selfie|to (?:the )?(?:lens|camera))\b/i;
const INSERT_BEAT_RE = /\b(macro|insert|b-?roll|overhead|top-?down|tripod|locked-?off|close-?up of (?:the|a|her|his)|hands? only|product shot|packshot)\b/i;
export function subBeats(visual = '') {
  const parts = String(visual || '').split(BEAT_SPLIT_RE).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return [];
  const beats = parts.map((text) => ({ text, silent: !TALK_BEAT_RE.test(text) && (SILENT_BEAT_RE.test(text) || (!FACE_BEAT_RE.test(text) && INSERT_BEAT_RE.test(text))) }));
  return beats.some((b) => !b.silent) && beats.some((b) => b.silent) ? beats : [];
}
function sentencesWithCues(raw = '', names = []) {
  const sents = []; let carry = [];
  for (const x of sentencesOf(raw, names).map(splitCues)) { if (!x.text) { carry = carry.concat(x.cues); continue; } sents.push({ text: x.text, cues: carry.concat(x.cues) }); carry = []; }
  return sents;
}
const readSeconds = (x, wps) => Math.max(0.6, wc(x.text) / wps) + x.cues.length * CUE_SECONDS;
export function sceneBeatPlan(scene = {}, start = 0, d = 0, { wps = WPS, names = [] } = {}) {
  const beats = subBeats(scene?.visual);
  if (!beats.length || !(d > 0)) return [];
  const sents = sentencesWithCues(String(scene?.voiceover || '').trim(), names);
  const m = beats.filter((b) => !b.silent).length, nSil = beats.length - m;
  const ins = Math.min(INSERT_SECONDS, d / beats.length), avail = Math.max(0, d - ins * nSil);
  const needs = sents.map((x) => readSeconds(x, wps)), need = needs.reduce((a, b) => a + b, 0);
  const per = new Array(m).fill(0), owner = [];
  let cum = 0;
  sents.forEach((x, k) => { const j = need > 0 ? Math.min(m - 1, Math.floor((cum + needs[k] / 2) / (need / m))) : 0; owner.push(j); per[j] += needs[k]; cum += needs[k]; });
  const BREATH = 0.8, wsum = per.reduce((a, b) => a + b + BREATH, 0);
  let t = start, ti = 0;
  return beats.map((b) => {
    let len = ins, own = [];
    if (!b.silent) { const j = ti++; len = avail * (per[j] + BREATH) / wsum; own = sents.filter((_, k) => owner[k] === j); }
    const s = { a: t, b: t + len, silent: b.silent, text: b.text, sents: own }; t += len; return s;
  });
}
export function silentInsertSeconds(scene = {}, d = 0) {
  return sceneBeatPlan(scene, 0, d).filter((s) => s.silent).reduce((a, s) => a + (s.b - s.a), 0);
}
export function timedSubBeatVisual(scene = {}, start = 0, d = 0) {
  const plan = sceneBeatPlan(scene, start, d);
  if (!plan.length) return String(scene?.visual || '');
  return plan.map((s, i) => (i ? `→ Hard cut at ${f1(s.a)}s: ` : '') + s.text).join(' ');
}
export function speechWindows(scenes = [], durations = [], { total = 0, wps = WPS, tail = 0.8, names = [] } = {}) {
  const T = +total || durations.reduce((a, b) => a + (+b || 0), 0);
  const lines = [], carry = [];
  const said = (s) => !!String(s?.voiceover || '').trim();
  let lastSpeaker = -1; scenes.forEach((s, i) => { if (said(s)) lastSpeaker = i; });
  const starts = []; { let a = 0; for (let i = 0; i < scenes.length; i++) { starts.push(a); a += +durations[i] || 0; } }
  const who = (s) => (s?.speaker ? { speaker: String(s.speaker).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() } : {});
  const lay = (sents, a, b, i, s) => {
    const need = sents.reduce((x, y) => x + readSeconds(y, wps), 0), room = Math.max(0.5, b - a);
    const k = need > room ? room / need : 1;
    const pad = k < 1 ? 0 : Math.min(1.5, Math.max(0.25, (room - need) / Math.max(1, sents.length)));
    let t = a;
    for (const x of sents) {
      t = Math.min(b, t + x.cues.length * CUE_SECONDS * k);
      const len = Math.max(0.6, wc(x.text) / wps) * k;
      lines.push({ start: +f1(t), end: +f1(Math.min(b, t + len)), text: x.text, cues: x.cues, scene: i, ...who(s) });
      t = Math.min(b, t + len + pad);
    }
  };
  let t0 = 0;
  scenes.forEach((s, i) => {
    const d = +durations[i] || 0;
    const start = t0; let end = Math.min(T, t0 + d); t0 = end;
    const raw = String(s?.voiceover || '').trim();
    if (!raw) return;
    if (s?._slotCont && i > 0) { let h = i - 1; while (h > 0 && scenes[h]?._slotCont) h--; if (said(scenes[h])) return; }
    if (scenes[i + 1]?._slotCont && said(scenes[i + 1])) {
      let j = i + 1, runEnd = end; const run = [i];
      while (j < scenes.length && scenes[j]?._slotCont) { if (said(scenes[j])) run.push(j); runEnd = Math.min(T, starts[j] + (+durations[j] || 0)); j++; }
      if (run.includes(lastSpeaker) && runEnd > T - tail) runEnd = Math.max(start + 0.6, T - tail);
      const at = (t) => { let k = i; for (let h = i; h < j; h++) if (starts[h] <= t + 0.05) k = h; return k; };
      const n0 = lines.length;
      lay(sentencesWithCues(run.map((k) => String(scenes[k].voiceover || '').trim()).join(' '), names), start, runEnd, i, s);
      for (let k = n0; k < lines.length; k++) lines[k].scene = at(lines[k].start);
      for (const k of run) {
        if (lines.some((l, x) => x >= n0 && l.scene === k)) continue;
        const on = lines.find((l, x) => x >= n0 && l.start <= starts[k] + 0.05 && l.end > starts[k] + 0.05);
        carry.push(on ? { scene: k, start: on.start, end: on.end } : { scene: k, done: true });
      }
      return;
    }
    const plan = sceneBeatPlan(s, start, d, { wps, names });
    { let j = i + 1; while (j < scenes.length && !said(scenes[j])) j++; if (j < scenes.length && j > i + 1 && (!plan.length || !plan[plan.length - 1].silent)) end = Math.min(T, starts[j]); }
    if (i === lastSpeaker && end > T - tail) end = Math.max(start + 0.6, T - tail);
    if (plan.length) {
      const talk = plan.filter((x) => !x.silent);
      talk.forEach((x, j) => { if (x.sents.length) lay(x.sents, x.a, Math.max(x.a + 0.6, Math.min(j === talk.length - 1 && !plan[plan.length - 1].silent ? Math.max(x.b, end) : x.b, end)), i, s); });
      return;
    }
    const lead = s?.silentLead ? Math.min(2.5, d * 0.3) : 0;
    lay(sentencesWithCues(raw, names), start + lead, end, i, s);
  });
  {
    const runEndOf = (x) => { let e = x; while (e + 1 < scenes.length && scenes[e + 1]?._slotCont) e++; return e; };
    const headOf = (x) => { let h = x; while (h > 0 && scenes[h]?._slotCont) h--; return h; };
    for (let k = 0; k < lines.length - 1; k++) {
      const a = lines[k], b = lines[k + 1];
      const at = String(a.text || '').trim(), bt = String(b.text || '').trim();
      if (headOf(b.scene) !== runEndOf(a.thru ?? a.scene) + 1) continue;
      if (!at || !bt || /[.!?…]["'”’)\]]*$/.test(at) || (b.cues && b.cues.length) || (a.speaker || '') !== (b.speaker || '')) continue;
      const dashed = /[—–-]$/.test(at) || /^[—–-]/.test(bt);
      if (!dashed && !/[,;:]$/.test(at) && !/^[a-z]/.test(bt)) continue;
      const text = dashed ? `${at.replace(/[\s—–-]+$/, '')}— ${bt.replace(/^[\s—–-]+/, '')}` : `${at} ${bt}`;
      for (const c of carry) if (!c.done && c.start === b.start && c.end === b.end) c.start = a.start;
      if (!carry.some((c) => c.scene === b.scene)) carry.push({ scene: b.scene, start: a.start, end: b.end });
      lines.splice(k, 2, { ...a, end: b.end, text, over: true, thru: b.scene });
      k--;
    }
  }
  const last = lines.length ? lines[lines.length - 1].end : 0;
  return { lines, total: T, tailFrom: last && last <= T - tail + 0.05 ? last : null, ...(carry.length ? { carry } : {}) };
}
export function mapPointer(win, sceneIndex) {
  const ls = (win && win.lines ? win.lines : []).filter((l) => l.scene === sceneIndex);
  const c = (win && win.carry ? win.carry : []).find((x) => x.scene === sceneIndex);
  if (!ls.length) {
    if (!c) return '';
    return c.done ? 'no new words in this shot: the SPEECH MAP lines of this beat have been said (the words are written once, in the map)'
      : `the SPEECH MAP line for ${f1(c.start)}-${f1(c.end)}s runs on across this cut, mid-sentence, unbroken (the words are written once, in the map)`;
  }
  const into = c && !c.done ? `the SPEECH MAP line for ${f1(c.start)}-${f1(c.end)}s runs on across the cut into this shot, mid-sentence, unbroken, then ` : '';
  const over = ls[ls.length - 1].over ? `; ${ls.length > 1 ? 'the last of them' : 'it'} is still being said when this shot ends and runs on across the cut, mid-sentence, unbroken` : '';
  return `${into}the SPEECH MAP line${ls.length > 1 ? 's' : ''} for ${f1(ls[0].start)}-${f1(ls[ls.length - 1].end)}s${over} (the words are written once, in the map)`;
}
export function speechMapText(win, { who = '', brand = null } = {}) {
  if (!win || !win.lines || !win.lines.length) return '';
  const many = new Set(win.lines.map((l) => (l.speaker || '').toLowerCase()).filter(Boolean)).size >= 2;
  const rows = win.lines.map((l) => `${f1(l.start)}-${f1(l.end)}s${many && l.speaker ? ` ${l.speaker}` : ''}${l.cues.length ? ` ${cueNote(l.cues)}` : ''}: "${l.text}"`);
  const tail = win.tailFrom != null ? ` After ${f1(win.tailFrom)}s nobody speaks: a natural silent reaction over room tone until the end.` : '';
  const own = many ? ' Each line is said by the speaker named on it and by nobody else: the other person never repeats, echoes or answers back with its words, and nobody says a word or phrase twice in a row unless the quote itself writes it twice.' : '';
  return ` SPEECH MAP${who ? ` (${who})` : ''}: every line below is said exactly ONCE, only inside its own window, in this order; between and outside the windows nobody speaks (room tone and the scene's own sounds only). A line that has been said is never said again, and none is moved into another window. A note in parentheses before a line is a sound or action performed there (a laugh, a breath), never a word said; only the words inside the quotes are spoken.${own} ${rows.join(' · ')}.${tail}`;
}

const OFFCAM_RE = /,?\s*(?:while|as|with)\s+(?:her|his|their|the creator['’]s|the speaker['’]s)\s+(?:same\s+)?voice\s+(?:continues|carries on|runs on|keeps going|carries over|plays|runs)\s+off[- ]?(?:camera|screen)(?:\s+over\s+(?:it|the insert|this))?/gi;
const OFFCAM_ANY_RE = /\bvoice\s+(?:continues|carries on|runs on|keeps going|carries over)\s+off[- ]?(?:camera|screen)\b/i;
const ONCAM_AFTER_RE = /\b(?:then|before)\b[^.]{0,80}\b(?:cut|cuts|back)\b[^.]{0,80}\b(?:selfie|to camera|to the lens|her face|his face|on camera|face-to-camera)\b/i;
export function silenceOffCameraCarry(scenes = []) {
  let fixed = 0;
  const out = (scenes || []).map((s) => {
    const v = String(s?.visual || '');
    if (!String(s?.voiceover || '').trim() || !OFFCAM_ANY_RE.test(v) || !ONCAM_AFTER_RE.test(v)) return s;
    fixed++;
    const visual = v.replace(OFFCAM_RE, ', in silence (only the product\'s own sound, nobody speaks over this insert)').replace(OFFCAM_ANY_RE, 'nobody speaks over this insert');
    return { ...s, visual, silentLead: true };
  });
  return { scenes: out, fixed };
}

export const WARDROBE_PLAIN_LOCK = ' WARDROBE: every garment, cap, hat, bag and shoe on camera is plain and unbranded: no logo, wordmark, emblem, monogram, stripe mark, slogan, printed lettering, numbers, graphic or print of any kind on any of it (a cap is a plain cap, a sweatshirt is a plain solid-colour sweatshirt, a running shoe is a plain shoe).';
const PERSON_IN_SHOT_RE = /\b(she|he|they|her|his|him|them|woman|women|man|men|girl|guy|boy|person|people|creator|interviewer|interviewee|host|speaker|customer|friend|mom|dad|couple|stranger|passer-?by|selfie|face)\b/i;
export function personInShot(visual = '', camera = '') { return PERSON_IN_SHOT_RE.test(`${visual} ${camera}`); }
const ACCESSORY_RE = /\b((?:gym|sports|shopping|canvas|leather|weekend|overnight|travel)\s+(?:duffel|duffle|bag|tote)|duffel(?:\s+bag)?|duffle(?:\s+bag)?|backpack|rucksack|tote(?:\s+bag)?|handbag|purse|messenger bag|crossbody bag|bum bag|fanny pack)\b/gi;
export function accessoryPlainNote(text = '', { where = 'in this shot' } = {}) {
  const found = [...new Set([...String(text || '').matchAll(ACCESSORY_RE)].map((m) => m[1].toLowerCase().replace(/\s+/g, ' ')))];
  const list = found.filter((x) => !found.some((y) => y !== x && y.includes(x))).slice(0, 3);
  if (!list.length) return '';
  const what = list.length === 1 ? `The ${list[0]}` : `The ${list.slice(0, -1).join(', the ')} and the ${list[list.length - 1]}`;
  return ` ${what} ${where} ${list.length === 1 ? 'is' : 'are'} plain and unbranded: one solid colour, with no logo, emblem, wordmark, monogram, lettering, stripe mark or print of any kind.`;
}
const FIXED_SHOT_RE = /\b(tripod|propped|locked[- ]?off|overhead|top[- ]?down|bird['’]?s[- ]eye|fixed (?:camera|angle|shot)|phone (?:stand|propped|set down)|set down on|mounted)\b/i;
const TRIPOD_WORD_RE = /(?<![\w-])(?:(?:mini|small)[\s-]+)?tripod(?:([- ])(locked[- ]off|[a-z]+))?(?![\w-])/gi;
const tripodAsView = (m, sep, word) => {
  const cap = /^[A-Z][a-z]/.test(m) ? 'Locked-off' : 'locked-off', w = String(word || '').toLowerCase();
  if (!sep) return cap;
  if (/^(?:locked|locked[- ]off|mounted|steady|still|static|fixed|stable|held|based)$/.test(w) && (sep === '-' || /^(?:mounted|locked|locked[- ]off)$/.test(w))) return cap;
  if (sep === '-' && w === 'like') return cap === 'Locked-off' ? 'Steady' : 'steady';
  return `${cap} ${word}`;
};
export function trimDanglingLead(text) {
  return String(text || '').replace(/\s+(?:(?:at|with)(?:\s+(?:an?|the))?|(?:on|in|using|through|from)\s+(?:an?|the))(?=\s*(?:[,.;:)]|$))/gi, '').replace(/\s+([,.;:])/g, '$1').replace(/,(?:\s*,)+/g, ',').replace(/^[,;\s]+|[,;\s]+$/g, '');
}
export function cameraUnseen(camera = '', visual = '') {
  const cam0 = trimDanglingLead(camera), vis0 = String(visual || '');
  if (!FIXED_SHOT_RE.test(`${cam0} ${vis0}`)) return { camera: cam0, visual: vis0, note: '' };
  let said = false;
  const cam = trimDanglingLead(cam0.replace(/\b(?:on\s+(?:a|the)\s+)(?=(?:(?:mini|small)[\s-]+)?tripod(?![\w]))/gi, '').replace(TRIPOD_WORD_RE, tripodAsView).replace(/\blocked-off(?:[\s,]+locked(?:[- ]?off)?)+\b/gi, 'locked-off')
    .replace(/\blocked[- ]off\b\s*/gi, (m) => { if (said) return ''; said = true; return m; }).replace(/\s{2,}/g, ' ').trim());
  const vis = vis0
    .replace(/\b(?:(?:her|his|their|a|the)\s+)?(?:(?:phone|camera)\s+)?(?:(?:propped|mounted|set|clipped|sitting|standing)\s+)?(?:on|onto|in)\s+(?:a|the|her|his|their)\s+(?:mini\s+|small\s+)?tripod\b(?![\w-])/gi, (m) => (/^[A-Z]/.test(m) ? 'From' : 'from') + ' a fixed camera out of frame')
    .replace(/\b(?:a|the|her|his|their)\s+(?:mini\s+|small\s+)?tripod\b(?![\w-])/gi, (m) => (/^[A-Z]/.test(m) ? 'A' : 'a') + ' fixed camera out of frame')
    .replace(TRIPOD_WORD_RE, tripodAsView).replace(/\b(locked-off)(?:[\s,-]+locked(?:[- ]?off)?)+\b/gi, '$1').replace(/\s{2,}/g, ' ').trim();
  return { camera: cam, visual: vis, note: ' Filmed from outside the frame: the picture shows only the scene itself, with no camera, phone, stand or rig anywhere in view or in any reflection.' };
}

const APPAREL_RE = /\b(apparel|clothing|fashion|garments?|shoes?|sneakers?|trainers?|boots?|hoodies?|t-?shirts?|tees?|jackets?|dress(?:es)?|leggings?|activewear|athleisure|swimwear|lingerie|underwear|socks?|hats?|caps?|beanies?|handbags?|backpacks?|totes?|duffels?|duffles?|eyewear|sunglasses)\b/i;
export function isApparelProduct(text = '') { return APPAREL_RE.test(String(text || '')); }
export const OBJECT_PHYSICS = ' Objects move only when a hand moves them: nothing tips, pours or floats on its own, anything not held rests on a surface, liquid leaves only an open container, and anything worn stays on the same limb for the whole clip.';
const CAMERA_PEOPLE = 'friend|partner|boyfriend|girlfriend|husband|wife|roommate|flatmate|sister|brother|mom|mum|mother|dad|father|daughter|son|kid|colleague|coworker|interviewer|operator|camera ?(?:person|man|woman|operator)|bystander|passer-?by|someone else|somebody else|another person|second person';
export const FILMED_BY_OTHER_RE = new RegExp(`\\b(?:friend|partner|operator)[- ]held\\b|\\b(?:hand[- ]?)?(?:held|filmed|shot|recorded) by (?:(?:a|an|the|her|his|their|my|our)\\s+)?(${CAMERA_PEOPLE})\\b|\\b(?:a|an|the|her|his|their)\\s+(?:${CAMERA_PEOPLE})\\s+(?:films|is filming|shoots|is shooting|(?:holds|is holding) the (?:phone|camera))\\b|\\b(?:rear|back)[- ]camera\\b`, 'i');
const SELFIE_RE = /\b(selfie|front[- ]?(?:facing|camera|cam)|arm['’]?s[- ]length|talks? (?:in)?to (?:the )?(?:lens|camera)|to[- ]camera|handheld phone)\b/i;
const LIFT_VERB = '(?:holds?|holding|held|lifts?|lifting|raises?|raising|brings?|bringing|shows?|showing|presents?|presenting|flashes|flashing|tilts?|tilting|waves?|waving|pushes?|pushing)';
const LIFT_TO = '(?:up|lens|camera|to (?:the )?frame|into (?:the )?frame|beside (?:her|his|their) face|next to (?:her|his|their) face|toward(?:s)? (?:the )?(?:lens|camera))';
const PACK_WORDS = 'box|boxes|pack|package|packaging|carton|tin|jar|bottle|can|tube|pouch|bag|label|product';
export function selfieLiftNote(visual = '', camera = '', { names = [] } = {}) {
  const v = String(visual || ''), all = `${v} ${String(camera || '')}`;
  if (!SELFIE_RE.test(all) || FILMED_BY_OTHER_RE.test(all)) return '';
  const obj = [PACK_WORDS, ...(names || []).map((n) => String(n || '').trim()).filter((n) => n.length > 2).map(escRe)].join('|');
  const lift = new RegExp(`\\b${LIFT_VERB}\\s+(?:up\\s+)?(?:the|a|an|her|his|their|its|one|this|that)?\\s*(?:[\\w'’-]+\\s+){0,4}?(?:${obj})\\b[^.]{0,50}?\\b${LIFT_TO}\\b`, 'i');
  if (!lift.test(v)) return '';
  return ' Held up to the front camera: at chest height, angled a little toward the lens, never pressed flat to it; the saved front-camera video is un-mirrored, so its print reads left to right.';
}
export const PLAIN_CLOTHES_LINE = ' Clothing: every garment, cap, bag and shoe on this person is plain, in solid colours, with no logo, emblem, check or stripe mark, wordmark, monogram, lettering or graphic of any brand, real or invented.';
const GARMENT = '(?:tee|t-?shirts?|shirts?|hoodies?|sweatshirts?|caps?|hats?|jackets?|jerseys?|apparel|clothes|clothing|outfits?|uniforms?|merch)';
const BRANDED_WEAR_RE = new RegExp(`\\b(?:logo|branded|brand(?:ed)?)\\s+${GARMENT}\\b|\\b${GARMENT}\\s+with\\s+(?:a|an|the|our|their|its|his|her)?\\s*(?:logo|wordmark|brand)\\b|\\bmerch\\b`, 'i');
const WEARING_NAMED_RE = /\bwear(?:s|ing)?\s+(?:a|an|the|our|my|his|her|their)\s+[A-Z][\w&'’.-]*(?:\s+[A-Z][\w&'’.-]*)?\s+(?:tee|t-?shirt|shirt|hoodie|sweatshirt|cap|hat|jacket|jersey|tracksuit|sneakers|trainers|shoes)\b/;
export function brandedWardrobeAsked(text = '') { const t = String(text || ''); return BRANDED_WEAR_RE.test(t) || WEARING_NAMED_RE.test(t); }
const OFFCAM_SPK_RE = /\b(off[- ]?(?:camera|screen|frame)|unseen|behind the camera|out of frame|not on camera|never on camera|voice only)\b/i;
const spkKey = (s) => String(s || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const spokenIn = (s) => !!String(s?.voiceover || '').replace(/\[[^\]]*\]/g, ' ').trim();
export function offCameraSpeakers(scenes = []) {
  const said = new Map();
  for (const s of scenes || []) { const k = spkKey(s?.speaker); if (!k || !spokenIn(s)) continue; said.set(k, `${said.get(k) || ''} ${s.speaker} ${s.voice_dir || ''}`); }
  if (said.size < 2) return new Set();
  return new Set([...said.entries()].filter(([, t]) => OFFCAM_SPK_RE.test(t) && !/\bon[- ]camera\b/i.test(t.replace(OFFCAM_SPK_RE, ' '))).map(([k]) => k));
}
export function offCameraOpener(scenes = []) {
  const first = (scenes || []).find(spokenIn);
  const k = spkKey(first?.speaker);
  return k && offCameraSpeakers(scenes).has(k) ? String(first.speaker).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() : '';
}
export function speechOnsetFor(base = '', opener = '') {
  if (!opener) return base;
  return ` SPEECH ONSET — ${opener.toUpperCase()} SPEAKS FIRST, OFF CAMERA: the first written line is ${opener}'s, heard off camera essentially as the first shot starts. While it is said the on-camera person only listens: lips closed and still, a reaction in the eyes and brows at most, and they never mouth, say or repeat that line. Their own first line then starts promptly in its own window, with no long silent stare before it. The close matches: the last word runs near the end of its shot rather than leaving them sitting there in silence.`;
}
export function actionEndState(action = '') {
  const a = String(action || '').replace(/\s+/g, ' ').trim();
  let m = null, last = null; const re = /\b(?:ending|ends|finishing|finishes|landing|lands) (?:on|with|in|at)\s+/gi;
  while ((m = re.exec(a))) last = m;
  return last ? a.slice(last.index + last[0].length).replace(/[.;,\s]+$/, '').slice(0, 220) : '';
}
export function shotActionVisual(visual = '', action = '', prevAction = '') {
  const v = String(visual || '').trim().replace(/[.\s]+$/, '');
  const act = String(action || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
  const prev = String(prevAction || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '');
  if (!act && !prev) return String(visual || '');
  const from = prev ? (actionEndState(prev) || prev.slice(0, 220)) : '';
  if (!from) return `Opens on ${v}; ${act}`;
  return `Opens on ${v}; it picks up from where the last cut ended (${from}) without doing any of it again${act ? `, and ${act}` : ''}`;
}

export const ON_CAMERA_MOUTH = ' While these words play the speaker\'s face is in frame with the mouth visible, and the lips form every word in time with the voice: never a closed-lip smile, a laugh, a pause or a hand or product over the mouth under the line.';
export function onCameraMouthClause(spoken) {
  const t = String(spoken || '').trim();
  if (!t || /^no new words in this shot/.test(t)) return '';
  return ON_CAMERA_MOUTH;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const SPOKEN_HEAD = /^(?:voice[ -]?over|vo|narration|narrator|speech|spoken(?: words| audio| lines)?|dialogue|audio)$/i;
const SHOWN_HEAD = /^(?:on[ -]?screen(?: text)?|text on screen|(?:text )?overlays?(?: text)?|visible text|captions?|subtitles?|supers?|graphics)$/i;
export function spokenPart(transcript) {
  const raw = String(transcript || '');
  const HEAD = /(^|\n)[ \t>#*_-]*([A-Za-z][A-Za-z -]{1,24}?)[ \t*_]*(?::|(?=\n)|$)|(\s)(VOICE[ -]?OVER|ON[ -]SCREEN TEXT|ONSCREEN TEXT)[ \t*_]*:/g;
  const heads = [];
  for (const m of raw.matchAll(HEAD)) {
    const name = String(m[2] || m[4] || '').trim();
    const kind = SPOKEN_HEAD.test(name) ? 'spoken' : SHOWN_HEAD.test(name) ? 'shown' : '';
    if (kind) heads.push({ at: m.index, body: m.index + m[0].length, kind });
  }
  if (!heads.length) return raw;
  let out = raw.slice(0, heads[0].at);
  heads.forEach((h, i) => { if (h.kind === 'spoken') out += '\n' + raw.slice(h.body, i + 1 < heads.length ? heads[i + 1].at : raw.length); });
  return out;
}
export function repeatedLines(transcript, { script = '', minWords = 4 } = {}) {
  const anchors = parseTimedTranscript(spokenPart(transcript));
  const seen = new Map();
  for (const a of anchors) for (const s of sentencesOf(a.text)) {
    const n = norm(s); if (wc(n) < minWords) continue;
    if (!seen.has(n)) seen.set(n, { line: s.replace(/\s+/g, ' ').trim(), times: [] });
    seen.get(n).times.push(+(+a.at).toFixed(1));
  }
  const scriptCount = new Map();
  for (const s of sentencesOf(String(script || '').replace(/\[[^\]]*\]/g, ' '))) { const n = norm(s); scriptCount.set(n, (scriptCount.get(n) || 0) + 1); }
  return [...seen.entries()].filter(([n, v]) => v.times.length > Math.max(1, scriptCount.get(n) || 0)).map(([, v]) => v);
}
export function repeatedLinesNote(reps = []) {
  if (!reps.length) return '';
  const r = reps[0];
  return `The line "${r.line}" is said ${r.times.length === 2 ? 'twice' : `${r.times.length} times`} (at ${r.times.map((t) => `${t}s`).join(' and ')}), but the script has it once.`;
}

export const PRESENTER_SCRIPT_WORDS = { min: 18, max: 34 };
export function presenterScriptSystem() {
  return `You write the exact words one ordinary person says to their phone camera while showing a product, for one short talking video. By default they are a PRESENTER showing it, never a customer reporting their own use, timings or results; when the brief asks for a customer's voice, a review or results, write exactly that instead. Write it the way people really talk to a friend: first person for what they are doing and seeing right now; a first sentence with a verb that starts mid-situation (what is in their hand, a question to the viewer, the problem it is for); one or two concrete details about what is in front of the camera; contractions; and end on a plain take, never an order to buy. ${STOCK_PHRASE_PRINCIPLE} Use only facts the brief states and never invent numbers, prices, results, ratings or medical claims. Name the product at most once, inside a sentence that is doing something else. No hashtags, emojis, stage directions, quotation marks or em dashes. Write in the language of the brief. Between ${PRESENTER_SCRIPT_WORDS.min} and ${PRESENTER_SCRIPT_WORDS.max} words in total, so it is said in about ten seconds.`;
}
export const PRESENTER_SCRIPT_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false, properties: { script: { type: 'string' } }, required: ['script'] });
/** The writer's answer, cleaned for speech: one line, no quotes or dashes the model slipped in; '' when unusable. */
export function cleanPresenterScript(text) {
  const s = String(text || '').replace(/[\u201C\u201D"]/g, '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+/g, ' ').trim();
  const words = s ? s.split(' ').length : 0;
  return words >= 6 ? s : '';
}
