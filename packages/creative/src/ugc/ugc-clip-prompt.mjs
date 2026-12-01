
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const sentence = (s) => { const t = clean(s); return t ? (/[.!?]$/.test(t) ? t : `${t}.`) : ''; };
const firstSentences = (s, maxWords = 60) => {
  const t = clean(s); if (!t) return '';
  const parts = splitSentences(t); let out = '';
  for (const p of parts) { const next = out ? `${out} ${p}` : p; if (next.split(' ').length > maxWords && out) break; out = next; if (out.split(' ').length >= maxWords * 0.6) break; }
  const w = out.split(' '); return w.length > maxWords ? `${w.slice(0, maxWords).join(' ')}.` : out;
};

export const DEFAULT_ACCENT_WORDS = "an everyday American accent for English lines, a native speaker's natural accent for any other language";

export const CLOSED_MOUTH_BEAT = 'One closed-mouth beat in the clip: lips together, no voice, between two chunks of the monologue.';

export const MOUTH_IN_VIEW_WHILE_SPEAKING = 'Whenever words play, the speaker\'s face is in frame with the mouth visible and moving with every word; the product is held below or beside the face, never in front of the mouth, and a close-up of the product or a cut that hides the mouth (a jaw, a cheek, a low angle) comes only in a moment with no words, such as the closed-mouth beat.';
export const PRODUCT_CLEAR_OF_MOUTH = 'While the on-camera person is speaking, the product is held below or beside the face, never in front of the mouth.';

const REGISTER = {
  natural: 'performed by a natural, engaged creator with genuine reactions, lively but human',
  warm: 'performed by a natural, engaged creator with genuine reactions, lively but human',
  playful: 'performed by an upbeat, playful creator with light, delighted energy',
  hyped: 'performed by a genuinely hyped creator with fast, bright, excited energy',
  explosive: 'performed by an insanely hyped creator with explosive energy',
};

export function ugcFailureFooter({ person = true, plainWardrobe = true } = {}) {
  return [
    person ? 'Facial features clear and undistorted; the same person, face, hair and clothes in every cut.' : '',
    person && plainWardrobe ? 'Every garment is plain, with no logo, lettering or graphic.' : '',
    'No on-screen text, subtitles, captions, watermarks, title or end card, and no brand name or logo on anything but the product itself.',
    'The phone or camera filming a cut is never in the picture, and no cut is staged in a mirror.',
    `Objects move only when a hand moves them; anything not held rests on a surface${person ? ', and anything worn stays on the same limb' : ''}.`,
  ].filter(Boolean).join(' ');
}

import { sameWorldLine } from '../craft/look-place.mjs';
import { ONE_TAKE_LINE, JUMP_CUT_LINE } from '../craft/one-take.mjs';
import { splitSentences } from '../craft/sentence-split.mjs';
import { PRESENTER_LINE } from './testimonial-guard.mjs';
const presenterLine = (p) => (p.presenter !== false && (p.failures || {}).person !== false ? PRESENTER_LINE : '');
export { ONE_TAKE_LINE, JUMP_CUT_LINE };
const BEAT_MARK = /\s*→\s*(?:Hard cut\b|Jump cut:|the take continues unbroken)[^.]*\.?\s*/gi;
export function ugcClipPrompt(p = {}) {
  const a = p.audio || {};
  const reg = REGISTER[String(p.energy || '').toLowerCase()] ?? (String(p.energy || '').toLowerCase() === 'calm' ? '' : REGISTER.natural);
  const narrative = firstSentences(p.narrative, 45).replace(/[.!?]+$/, '');
  const head = [clean(p.lead), clean(p.pron), clean(p.speechMap)].filter(Boolean).join(' ');
  const style = firstSentences(p.style, 55);
  const audio = [
    `Audio: ${a.voices ? 'The named speakers speak' : `${a.who || 'The creator'} speaks`} in native audio, lips synced to the words, iPhone microphone with natural room tone, ${clean(a.accent) ? 'in the accent below' : `${DEFAULT_ACCENT_WORDS} unless a line's direction names another`}.`,
    clean(a.accent),
    'The words are ONLY the lines in the SPEECH MAP at the top, each said once inside its own window, in order; nothing is added, repeated or reworded, and no claim, number or product fact is said beyond them. A note in parentheses before a line is performed, never said.',
    presenterLine(p),
    clean(a.onset) || 'The first line starts within about a second of the first frame, and after the last line nobody speaks.',
    (p.failures || {}).person !== false ? PRODUCT_CLEAR_OF_MOUTH : '',
    clean(a.voiceLine), clean(a.voices), clean(a.noAdlib),
    clean(a.music) || 'No music.',
    clean(a.closeLine),
  ].filter(Boolean).join(' ');
  const full = [
    head,
    style ? `Style & Mood: ${style}` : '',
    narrative ? `Narrative Summary: ${narrative}${reg ? `, ${reg}` : ''}.` : '',
    p.oneTake ? `Dynamic Description: ${ONE_TAKE_LINE} ${clean(p.cuts).replace(BEAT_MARK, ' ').trim()}`
      : p.jump ? `Dynamic Description: ${JUMP_CUT_LINE} ${clean(p.cuts)}`
      : `Dynamic Description: every cut is a new shot (a new angle, subject or action), with two or three small real micro-behaviours and one small human moment that is never a word; nothing already shown or done repeats. ${clean(p.cuts)}`,
    `Static Description: ${[sentence(p.staticDesc) || 'The same real, lived-in location and light in every cut.', sentence(clean(p.setting).replace(/^./, (c) => c.toUpperCase())), clean(p.casting), clean(p.wardrobe)].filter(Boolean).join(' ')}`,
    audio,
    String(p.product || '').replace(/\s+$/, ''),
    [ugcFailureFooter(p.failures || {}), clean(p.objectText), clean(p.close)].filter(Boolean).join(' '),
  ].filter(Boolean).join('\n');
  const max = Math.floor(+p.maxChars || 0);
  return max > 0 && full.length > max ? compactClipPrompt(p, { max, audio, narrative, reg, style }) : full;
}

export function boardClipPrompt(p = {}) {
  const a = p.audio || {};
  const reg = REGISTER[String(p.energy || '').toLowerCase()] ?? (String(p.energy || '').toLowerCase() === 'calm' ? '' : REGISTER.natural);
  const narrative = firstSentences(p.narrative, 40).replace(/[.!?]+$/, '');
  const n = Math.max(1, Math.round(+p.n) || 1), k = Math.max(1, Math.round(+p.k) || 1);
  const part = n > 1 ? `Clip ${k} of ${n} of one continuous film (${clean(p.role) || (k === 1 ? 'the opening' : k === n ? 'the close' : 'the middle')}): ` : '';
  const act = firstSentences(p.clipAction, 90).replace(/[.!?]+$/, '');
  const style = firstSentences(p.style, 55);
  const audio = [
    `Audio: ${a.who || 'The creator'} speaks in native audio, lips synced to the words, iPhone microphone with natural room tone, ${clean(a.accent) ? 'in the accent below' : DEFAULT_ACCENT_WORDS}.`,
    clean(a.accent),
    'The words are ONLY the monologue in the AUDIO block at the top, said once, in order, at a natural pace; nothing is added, repeated or reworded, no phrase is said in two cuts, and no claim, number or product fact is said beyond it. The cut lines carry no words.',
    presenterLine(p),
    CLOSED_MOUTH_BEAT,
    (p.failures || {}).person !== false ? MOUTH_IN_VIEW_WHILE_SPEAKING : '',
    clean(a.open), clean(a.toCut), clean(a.landing),
    clean(a.voiceLine), clean(a.noAdlib),
    'No music.',
    clean(a.closeLine),
  ].filter(Boolean).join(' ');
  return [
    [clean(p.lead), clean(p.pron), clean(p.audioBlock)].filter(Boolean).join(' '),
    style ? `Style & Mood: ${style}${clean(p.styleLock) ? ` ${clean(p.styleLock)}` : ''}` : clean(p.styleLock),
    `Narrative Summary: ${part}${narrative || 'one person talks straight to the lens'}${reg ? `, ${reg}` : ''}.${act ? ` In this clip: ${act}.` : ''}`,
    `Dynamic Description: ${Math.max(1, Math.round(+p.cutCount) || 1)} cuts, each a new shot filmed from the framing its line names. The lines say what moves; every action happens once, in its own cut, and nothing already shown or done repeats. ${clean(p.cuts)}`,
    `Static Description: ${[sentence(p.staticDesc) || 'The same real, lived-in location and light in every cut.', sentence(clean(p.setting).replace(/^./, (c) => c.toUpperCase())), clean(p.casting), clean(p.wardrobe)].filter(Boolean).join(' ')} ${sameWorldLine(p.outdoor === true)}`,
    audio,
    String(p.product || '').replace(/\s+$/, ''),
    [ugcFailureFooter(p.failures || {}), clean(p.objectText), clean(p.close)].filter(Boolean).join(' '),
  ].filter(Boolean).join('\n');
}

const SENT_SPLIT = /(?<=[.!?]["”’']?)\s+(?=[A-Z"“(\[@{→])/;
const sentencesOf = (t) => clean(t).split(SENT_SPLIT).map((x) => x.trim()).filter(Boolean);
const ROWS_AT = /\s\d+(?:\.\d)?-\d+(?:\.\d)?s\b[^:]{0,40}:\s/;
function compactSpeechMap(map = '') {
  const m = clean(map); if (!m) return '';
  const at = m.search(ROWS_AT);
  if (at < 0) return m;
  const label = (/^SPEECH MAP(?: \([^)]*\))?:/.exec(m) || ['SPEECH MAP:'])[0];
  return `${label} each line is said once, only inside its own window, in order; nobody speaks outside the windows, and nothing is added. ${m.slice(at).trim()}`;
}
function compactClipPrompt(p, { max, audio, narrative, reg, style }) {
  const units = []; let order = 0;
  const add = (line, pri, text) => { const t = clean(text); if (t) units.push({ line, pri, text: t, order: order++ }); };
  const labels = ['', 'Style & Mood:', 'Narrative Summary:', 'Dynamic Description:', 'Static Description:', '', '', ''];
  add(0, 3, sentencesOf(p.lead)[0]); add(0, 1, p.pron); add(0, 0, compactSpeechMap(p.speechMap));
  add(1, 7, sentencesOf(style)[0]);
  if (narrative) add(2, 6, `${narrative}${reg ? `, ${reg}` : ''}.`);
  if (p.oneTake) add(3, 0, ONE_TAKE_LINE); else if (p.jump) add(3, 0, JUMP_CUT_LINE);
  const shots = clean(p.cuts).split(BEAT_MARK).map((x) => x.trim()).filter(Boolean);
  shots.forEach((shot) => {
    sentencesOf(shot).forEach((x, j) => {
      const t = x.replace(/\s*\(the words are written once, in the map\)/g, '');
      const pri = j === 0 || /^(Speaks|Says|Voice-over)\b/.test(t) ? 1 : /^Sound:/.test(t) ? 6 : /^(The .{0,80} pack here is the real one|Its brand name is spelled)/.test(t) ? 5 : 3 + j / 100;
      add(3, pri, t);
    });
    if (!p.oneTake) add(3, 1, p.jump ? '→ Jump cut.' : '→ Hard cut.');
  });
  const st = sentencesOf(p.staticDesc);
  add(4, 1, st[0] || 'The same real, lived-in location and light in every cut.');
  add(4, 3, sentence(clean(p.setting).replace(/^./, (c) => c.toUpperCase())));
  add(4, 2, p.casting); add(4, 2, p.wardrobe);
  st.slice(1).forEach((x) => add(4, 6, x));
  sentencesOf(audio).forEach((x, j) => add(5, /^A note in parentheses/.test(x) ? 7 : j === 0 ? 2 : /^No music\.?$/.test(x) ? 2 : 4, x));
  sentencesOf(p.product).forEach((x, j) => add(6, j === 0 ? 2 : j === 1 ? 4 : 5 + j / 100, x));
  const _foot = sentencesOf(ugcFailureFooter(p.failures || {}));
  _foot.forEach((x, j) => add(7, j === 0 ? 2 : 4 + j / 100, x));
  add(7, 2, p.objectText);
  sentencesOf(p.close).forEach((x, j) => add(7, 4 + (_foot.length + j) / 100, x));
  const kept = new Set(), lineOn = new Set(); let len = 0;
  for (const u of [...units].sort((a, b) => a.pri - b.pri || a.order - b.order)) {
    const lab = !lineOn.has(u.line) && labels[u.line] ? labels[u.line].length + 1 : 0;
    const need = u.text.length + 1 + lab;
    if (len + need > max) continue;
    kept.add(u); lineOn.add(u.line); len += need;
  }
  const out = [];
  for (let L = 0; L < labels.length; L++) {
    const body = units.filter((u) => u.line === L && kept.has(u)).sort((a, b) => a.order - b.order).map((u) => u.text).join(' ');
    if (body) out.push(labels[L] ? `${labels[L]} ${body}` : body);
  }
  return out.join('\n').replace(/(→ Hard cut\.)(\s+→ Hard cut\.)+/g, '$1').slice(0, max);
}
