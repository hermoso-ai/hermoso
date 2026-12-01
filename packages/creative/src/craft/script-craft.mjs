
const STAGE_TAG = /\[[^\]]+\]/g;
export function spokenWords(text) {
  return String(text == null ? '' : text).replace(STAGE_TAG, ' ').split(/\s+/).filter(Boolean).length;
}

export const HOOK_MAX_WORDS = 8;

export const HOOK_LAW = [
  'COLD OPEN — THE FIRST SENTENCE IS AT MOST ' + HOOK_MAX_WORDS + ' WORDS.',
  'The opening spoken sentence of the FIRST beat is a short flat statement of the single most surprising concrete thing (or one sharp direct question), stated without windup:',
  'no greeting, no "in this video", no throat-clearing, no setup clause before the hook lands. Understatement makes a big number bigger.',
  'THEN THE SAME BEAT KEEPS WRITING — the rest of that beat\'s line fills out to its normal word budget. This caps the first SENTENCE, never the first BEAT:',
  'an opening beat that stops after eight words plays as dead air for the rest of its clip.',
].join(' ');

export function firstSentence(text) {
  const bare = String(text == null ? '' : text).replace(STAGE_TAG, ' ').replace(/\s+/g, ' ').trim();
  if (!bare) return '';
  const m = /^[^.!?]*[.!?]+/.exec(bare);
  return (m ? m[0] : bare).trim();
}

export const HOOK_BREVITY_EXEMPT_CHANNELS = ['kids'];
export function hookBrevityApplies(channel = '') {
  return !HOOK_BREVITY_EXEMPT_CHANNELS.includes(String(channel || '').trim().toLowerCase());
}

export function hookBrevityVerdict({ text = '', channel = '', maxWords = HOOK_MAX_WORDS } = {}) {
  if (!hookBrevityApplies(channel)) return null;
  const sentence = firstSentence(text);
  if (!sentence) return null;
  const words = spokenWords(sentence);
  if (!words || words <= maxWords) return null;
  return { words, maxWords, sentence };
}

export const THROUGH_LINE_LAW = [
  'THROUGH-LINE — ONE physical object runs through every beat and ESCALATES.',
  'Name one concrete, renderable physical object (or a process with a visible physical state) that appears in EVERY scene and changes monotonically along ONE axis in ONE direction — fuller, emptier, taller, shorter, more crowded — never merely recurring as decoration.',
  'Each scene shows it at its CURRENT state, and the FINAL scene RESOLVES it. If the last beat cannot resolve it, choose a different object.',
  'In an ad the through-line is usually the thing the product acts ON — the pile, the mess, the empty jar, the tangle — escalating until the product arrives and settles it, so the product\'s entry IS the payoff.',
  'On a product-only film with no person the PRODUCT can be its own through-line at escalating states (sealed, opened, poured, empty).',
  'It is the SAME object throughout: describe it once, concretely, and keep that description identical in every scene so it renders as one prop rather than a new one each time.',
  'Leave it empty when the spot genuinely has no such spine (a straight talking-head testimonial) — an invented one is worse than none.',
].join(' ');

const TL_STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'into', 'onto', 'over',
  'its', 'his', 'her', 'their', 'that', 'this', 'these', 'those', 'it', 'one', 'more', 'less', 'until', 'while',
  'growing', 'shrinking', 'filling', 'emptying', 'rising', 'falling', 'burning', 'down', 'up', 'out', 'off',
  'getting', 'becoming', 'slowly', 'gradually', 'every', 'each', 'across', 'through', 'same',
]);
export function throughLineTokens(phrase) {
  return [...new Set(String(phrase == null ? '' : phrase).toLowerCase().match(/[a-z][a-z'-]*/g) || [])]
    .filter(w => w.length >= 4 && !TL_STOP.has(w))
    .map(w => w.replace(/(?:ies|es|s)$/, m => (m === 'ies' ? 'y' : '')))
    .filter(w => w.length >= 3);
}
export function throughLineMentions(sceneText, throughLine) {
  const toks = throughLineTokens(throughLine);
  if (!toks.length) return true;
  const hay = String(sceneText == null ? '' : sceneText).toLowerCase();
  return toks.some(t => hay.includes(t));
}

export function throughLineVerdict({ throughLine = '', scenes = [] } = {}) {
  const tl = String(throughLine || '').trim();
  if (!tl) return null;
  const rows = (Array.isArray(scenes) ? scenes : []).filter(Boolean);
  if (rows.length < 2) return null;
  if (!throughLineTokens(tl).length) return { throughLine: tl, missing: [], unusable: true };
  const text = (s) => [s.visual, s.on_screen, s.voiceover, s.sfx].filter(Boolean).join(' ');
  const missing = rows.map((s, i) => (throughLineMentions(text(s), tl) ? 0 : i + 1)).filter(Boolean);
  if (!missing.length) return null;
  return { throughLine: tl, missing, sceneCount: rows.length, finalMissing: missing.includes(rows.length) };
}

export function scriptCraftNote({ hook = null, throughLine = null } = {}) {
  const bits = [];
  if (hook) bits.push(`the ad opens on a ${hook.words}-word sentence ("${hook.sentence}") where a cold open lands hardest at ${hook.maxWords} or fewer`);
  if (throughLine) {
    bits.push(throughLine.unusable
      ? `the through-line is named too vaguely to stage ("${throughLine.throughLine}") — name a concrete physical object`
      : `the through-line "${throughLine.throughLine}" is missing from scene${throughLine.missing.length > 1 ? 's' : ''} ${throughLine.missing.join(', ')} of ${throughLine.sceneCount}${throughLine.finalMissing ? ', including the final beat that is supposed to resolve it' : ''}`);
  }
  return bits.length ? ` ⚠ Script shape: ${bits.join('; ')}.` : '';
}
