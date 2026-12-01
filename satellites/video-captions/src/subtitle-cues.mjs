
export const CUES_MAX = 400;
export const CUE_TEXT_MAX = 90;
export const CUE_MIN_SECONDS = 0.1;
export const CUE_OVERLAP_TOL = 0.02;

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const EMOJI_RE = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|⃣/u;
const EMOJI_OK_RE = /^[©®™←-⇿✓✔♥❤]$/u;

/** The first emoji in a string, or ''. */
export function firstEmoji(s) {
  for (const ch of String(s ?? '')) if (EMOJI_RE.test(ch) && !EMOJI_OK_RE.test(ch)) return ch;
  return '';
}

/**
 * Validate a caller's cue track. `raw` is [{text, start, end}] in seconds on the video's own clock. With `dur` (the
 * probed length) every cue must end inside the video. Returns the cues sorted by start, text exactly as written (only
 * surrounding whitespace dropped). Throws a 400 naming the cue and the fix.
 */
export function normalizeSubtitleCues(raw, { dur = null } = {}) {
  if (!Array.isArray(raw)) throw bad('cues is a list of your own subtitle lines: [{text, start, end}] in seconds.');
  if (!raw.length) throw bad('cues is empty. Leave it out to transcribe the speech, or give at least one {text, start, end}.');
  if (raw.length > CUES_MAX) throw bad(`cues has ${raw.length} lines; the limit is ${CUES_MAX}.`);
  const out = raw.map((c, i) => {
    const w = `cue ${i + 1}`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw bad(`${w} must be {text, start, end}.`);
    const extra = Object.keys(c).filter((k) => !['text', 'start', 'end', 'textStyle'].includes(k));
    if (extra.length) throw bad(`${w} does not take ${extra.join(', ')}; a cue is {text, start, end} (and optionally its own textStyle).`);
    if (c.textStyle != null && !(typeof c.textStyle === 'string' || (typeof c.textStyle === 'object' && !Array.isArray(c.textStyle)))) throw bad(`${w}.textStyle is a look: a preset name or an object of fields.`);
    const text = typeof c.text === 'string' ? c.text.trim() : '';
    if (!text) throw bad(`${w} has no text.`);
    if ([...text].length > CUE_TEXT_MAX) throw bad(`${w} is ${[...text].length} characters; one subtitle holds at most ${CUE_TEXT_MAX}. Split it into two timed cues.`);
    const emo = firstEmoji(text);
    if (emo) throw bad(`${w} ("${text}") has an emoji (${emo}); burned subtitles cannot draw emoji, so it would be lost. Take it out, or typeset that line as an overlay, which can draw emoji.`);
    if (/[{}\\]/.test(text)) throw bad(`${w} ("${text}") has a { } or \\ character, which the subtitle burner reads as a styling code, so the line would not read as written. Take it out.`);
    const num = (v, k) => { const n = typeof v === 'string' && v.trim() !== '' ? +v : v; if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw bad(`${w}.${k} is seconds from the start of the video, 0 or more; got ${JSON.stringify(v)}.`); return n; };
    const start = num(c.start, 'start'), end = num(c.end, 'end');
    if (end - start < CUE_MIN_SECONDS) throw bad(`${w} ends at ${end}s, ${end <= start ? 'not after' : 'too soon after'} it starts (${start}s); a cue needs at least ${CUE_MIN_SECONDS}s on screen.`);
    if (dur != null && Number.isFinite(+dur) && end > +dur + 0.05) throw bad(`${w} ends at ${end}s, after the video ends (${(+dur).toFixed(2)}s).`);
    return { text, start, end, i, ...(c.textStyle != null ? { textStyle: c.textStyle } : {}) };
  }).sort((a, b) => a.start - b.start || a.i - b.i);
  for (let k = 1; k < out.length; k++) {
    if (out[k].start < out[k - 1].end - CUE_OVERLAP_TOL) throw bad(`cue ${out[k].i + 1} starts at ${out[k].start}s, before cue ${out[k - 1].i + 1} ends (${out[k - 1].end}s); subtitles on the same video take turns. End the first one sooner.`);
  }
  return out.map(({ text, start, end, textStyle }) => ({ text, start, end, ...(textStyle != null ? { textStyle } : {}) }));
}
