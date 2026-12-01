
export const TAKES = Object.freeze(['one', 'jump', 'multi']);

/** The take grammar of one plan. `recipe` is the recipe ROW, `shorts` the stamped Shorts block. */
export function takeOf({ take = '', recipe = null, shorts = null, briefTier = '' } = {}) {
  if (TAKES.includes(take)) return take;
  if (briefTier === 'director') return 'multi';
  if (shorts && typeof shorts === 'object' && shorts.preset) return shorts.oneTake === true ? 'one' : 'multi';
  const t = recipe && typeof recipe === 'object' ? recipe.take : '';
  return t === 'one' || t === 'jump' ? t : 'multi';
}
export const isOneSetup = (take) => take === 'one' || take === 'jump';

export function referenceTake({ cuts = null, transcript = '' } = {}) {
  if (!Number.isFinite(cuts) || cuts < 0) return '';
  if (cuts > 0) return 'multi';
  const t = String(transcript || '');
  const vo = (t.match(/VOICEOVER:\s*([^\n]*)/i) || [])[1];
  const speaks = vo != null ? !/^\s*["“]?none\b/i.test(vo) : /\w{3,}/.test(t);
  return speaks ? 'one' : '';
}

export const ONE_TAKE_LINE = 'ONE continuous take from one camera that never changes setup for the whole clip: no cuts, no new angle, no zoom or deliberate camera move (a hand-held phone keeps only its natural micro-shake), the same framing and the same light from the first frame to the last, with two or three small real micro-behaviours and one small human moment that is never a word.';
export const JUMP_CUT_LINE = 'JUMP CUTS INSIDE ONE SETUP: every cut is a jump cut within the same shot setup: the same place, the same camera position, the same background, the same light, colour and time of day from the first frame to the last. At a cut only the moment changes, and at most the same person is framed a little closer or wider. Never a new location, never a new angle onto something else, never an insert from another camera, never a change of light. Two or three small real micro-behaviours, and one small human moment that is never a word.';
export const CONTINUOUS_TX = ' → the take continues unbroken into the next timecode: NO cut, NO transition, NO dissolve, the same single shot running on.';
export const JUMP_TX = ' → Jump cut: the same setup and the same light.';
export const txFor = (take) => (take === 'one' ? CONTINUOUS_TX : take === 'jump' ? JUMP_TX : ' → Hard cut.');
export function actHeadFor(take, { seconds, beats }) {
  const s = Math.round(+seconds || 0);
  if (take === 'one') return `One continuous ${s}s SINGLE-TAKE clip — one unbroken take from one locked camera, NO internal cuts, the same framing, background, light and colour grade throughout. `;
  if (take === 'jump') return `One continuous ${s}s clip of ONE camera setup — ${beats} moments joined by JUMP CUTS at the marked times, the same place, camera position, light and colour grade in every one. `;
  return '';
}

export function takePlannerLine(take) {
  if (take === 'one') return 'ONE TAKE: this format is one continuous shot from one camera that never changes setup: the same framing, background, light and time of day from the first second to the last, and no scene changes the light or the time of day. Write it as ONE scene whose voiceover is the whole script. Only when its on-screen words must change at set times may it have several scenes, and then each is a MOMENT of that same take (same camera, framing and light; no cut, no insert, no B-roll) whose visual says only what the person does next. This overrides the storyboard rule of eight cuts. Longer than one take, it is one such scene per act, every act the same setup.';
  if (take === 'jump') return 'JUMP CUTS IN ONE SETUP: every scene is the same camera setup — the same place, camera position, background, light and time of day. A new scene is a jump cut in time, at most framing the same person a little closer or wider. No insert from another camera, no B-roll, no new location, and nothing that changes the light or the time of day.';
  return '';
}
export const takeMenuTag = (row) => (row?.take === 'one' ? ' [one take: one camera, no cuts]' : row?.take === 'jump' ? ' [jump cuts in one setup]' : '');

export function mergeOneTake(storyboard, { maxSeconds = 15 } = {}) {
  const sc = storyboard && Array.isArray(storyboard.scenes) ? storyboard.scenes : null;
  if (!sc || sc.length < 2) return false;
  const total = sc.reduce((n, s) => n + (+s?.seconds || 0), 0);
  if (!(total > 0) || total > maxSeconds + 0.01) return false;
  if (sc.slice(1).some((s) => String(s?.on_screen || '').trim())) return false;
  const first = sc[0] || {};
  const join = (k) => sc.map((s) => String(s?.[k] || '').trim()).filter(Boolean).join(' ');
  storyboard.scenes = [{ ...first, seconds: +total.toFixed(2), voiceover: join('voiceover'), on_screen: String(first.on_screen || '').trim(),
    visual: `${String(first.visual || '').trim()} ONE continuous take from one camera that never changes setup for the whole clip: no cuts, no angle change, no deliberate camera move, the same light throughout.`.trim(),
    ...(first.action || sc.some((s) => s?.action) ? { action: join('action') } : {}) }];
  return true;
}
