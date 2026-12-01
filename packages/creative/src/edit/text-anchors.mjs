import { resolveWordAnchor } from '@hermoso/video-captions/word-times.mjs';

export const TEXT_ANCHOR_SHIFT_OPS = Object.freeze(['trim', 'speed', 'join', 'timeline', 'tighten']);
export const TEXT_ANCHOR_HOLD = 2;

const DUR_MIN = 0.3, DUR_MAX = 30;

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const r3 = (n) => Math.round(n * 1000) / 1000;

export function textAnchorSpec(v, key = 'at') {
  const o = typeof v === 'string' ? { word: v } : v;
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad(`${key} is {word: "the words as they are said", occurrence?: 2}.`);
  const word = String(o.word ?? '').trim();
  if (!word) throw bad(`${key}.word needs the word or phrase that is said; got ${JSON.stringify(o.word ?? '')}.`);
  if (word.length > 120) throw bad(`${key}.word is a word or a short phrase (at most 120 characters).`);
  let occurrence = 1;
  if (o.occurrence != null) {
    occurrence = Math.trunc(+o.occurrence);
    if (!Number.isFinite(occurrence) || occurrence === 0 || Math.abs(occurrence) > 100) throw bad(`${key}.occurrence is 1 for the first time it is said, 2 for the second, -1 for the last.`);
  }
  return { word, occurrence };
}

export function textAnchorOf(op) {
  if (!op || typeof op !== 'object') return null;
  const hasAt = op.at != null, hasUntil = op.until != null, hasDur = op.duration != null;
  if (!hasAt) {
    if (hasUntil) throw bad('until needs at: the words appear on `at` and leave on `until`.');
    if (hasDur) throw bad('duration goes with at (how long words timed to a spoken word stay); with start/end, end already says when they go.');
    return null;
  }
  if (op.start != null || op.end != null) throw bad('A text op is timed by seconds (start/end) or by a spoken word (at/until), not both.');
  const at = textAnchorSpec(op.at, 'at');
  const until = hasUntil ? textAnchorSpec(op.until, 'until') : null;
  let duration = null;
  if (hasDur) {
    if (until) throw bad('A text op takes until or duration, not both.');
    duration = +op.duration;
    if (!Number.isFinite(duration) || duration < DUR_MIN || duration > DUR_MAX) throw bad(`duration is how many seconds the words stay, ${DUR_MIN} to ${DUR_MAX}.`);
  }
  return { at, until, duration };
}

export function anchoredTextOps(ops) {
  const list = Array.isArray(ops) ? ops : [];
  const out = [];
  let shifted = '';
  list.forEach((o, i) => {
    if (o?.op === 'text' && textAnchorOf(o)) {
      if (shifted) throw bad(`Text timed to a spoken word goes before the ${shifted}: words are timed on the video as it comes in, and the ${shifted} moves them. Put the text op first, then the ${shifted}.`);
      out.push(i);
    }
    if (TEXT_ANCHOR_SHIFT_OPS.includes(o?.op) && !shifted) shifted = o.op === 'speed' ? 'speed change' : o.op;
  });
  return out;
}

const saidLine = (words) => words.slice(0, 60).map((w) => w.word).join(' ') + (words.length > 60 ? ' …' : '');

export function resolveTextAnchors(ops, words, { dur = 0 } = {}) {
  const list = Array.isArray(ops) ? ops.slice() : [];
  const idx = anchoredTextOps(list);
  const placed = [];
  if (!idx.length) return { ops: list, placed };
  const heard = Array.isArray(words) ? words : [];
  for (const i of idx) {
    const o = list[i], a = textAnchorOf(o);
    const shown = String(o.text || o.sub || '').trim().slice(0, 60);
    if (!heard.length) throw bad(`The text "${shown}" was not placed: no speech could be heard in this video, so there is no spoken word to time it to. Give it start/end in seconds instead.`);
    let first;
    try { first = resolveWordAnchor(heard, { atWord: a.at.word, occurrence: a.at.occurrence }); }
    catch (e) {
      if (/occurrence/.test(e.message)) throw bad(`The text "${shown}" was not placed: ${e.message}`);
      throw bad(`The text "${shown}" was not placed: "${a.at.word}" is never said in this video. What was said: ${saidLine(heard)}.`);
    }
    const start = first.start;
    let end;
    if (a.until) {
      const after = heard.slice(first.index);
      let last;
      try { last = resolveWordAnchor(after, { afterWord: a.until.word, occurrence: a.until.occurrence }); }
      catch { throw bad(`The text "${shown}" was not placed: "${a.until.word}" is not said after "${a.at.word}"${a.until.occurrence !== 1 ? ` ${a.until.occurrence} times` : ''}. What was said from there: ${saidLine(after)}.`); }
      end = last.end;
    } else {
      end = start + (a.duration ?? TEXT_ANCHOR_HOLD);
      if (a.duration == null) end = Math.max(end, first.end + 0.3);

    }
    if (dur > 0) end = Math.min(end, dur);
    if (end < start + 0.2) end = start + 0.2;
    const { at, until, duration, ...rest } = o;
    list[i] = { ...rest, start: r3(start), end: r3(end) };
    placed.push({ text: shown, at: first.word, ...(a.until ? { until: a.until.word } : {}), start: r3(start), end: r3(end) });
  }
  return { ops: list, placed };
}
