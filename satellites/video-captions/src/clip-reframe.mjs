
export const MIN_SLACK_PX = 24;

export const CENTRE_TOLERANCE = 0.06;

export const REFRAME_SAMPLES = 3;
export const SAMPLE_INSET = 0.15;

export const SUBJECT_MAX = 1.5;

const clamp01 = (n) => n < 0 ? 0 : n > 1 ? 1 : n;

export function coverScale(srcW, srcH, outW, outH) {
  const ok = [srcW, srcH, outW, outH].every(n => Number.isFinite(n) && n > 0);
  if (!ok) return null;
  const factor = Math.max(outW / srcW, outH / srcH);
  const scaledW = srcW * factor, scaledH = srcH * factor;
  return { scaledW, scaledH, slackW: Math.max(0, scaledW - outW), slackH: Math.max(0, scaledH - outH) };
}

export function reframeWorthIt(geo) {
  return !!geo && (geo.slackW >= MIN_SLACK_PX || geo.slackH >= MIN_SLACK_PX);
}

export const SUBJECT_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    found: { type: 'boolean', description: 'true only if there is ONE clear main subject in these frames; false if the shot is a wide landscape, a slide, a crowd with no focus, or otherwise has no single subject' },
    x: { type: 'number', description: 'horizontal centre of that subject as a fraction of frame width: 0 is the very left edge, 0.5 the middle, 1 the very right edge' },
    y: { type: 'number', description: 'vertical centre of that subject as a fraction of frame height: 0 is the very top, 0.5 the middle, 1 the very bottom' },
    what: { type: 'string', description: 'two or three words naming the subject, e.g. "man in blue shirt"' },
  },
  required: ['found', 'x', 'y', 'what'],
};

export const SUBJECT_SYSTEM = [
  'You are looking at a few stills sampled from ONE short video clip that is about to be cropped to a narrower shape.',
  'Report where the MAIN SUBJECT sits in the frame, so the crop can be centred on them instead of on the middle of the picture.',
  'If a person is on camera, the subject is that person — use the centre of their HEAD, not their body.',
  'If several stills show the subject in different places, give the position that best represents the WHOLE clip (roughly the average), not just the first still.',
  'x and y are FRACTIONS of the frame between 0 and 1, never percentages and never pixels.',
  'Answer found=false when there is no single clear subject — a landscape, a slide of text, a crowd. A false answer is better than a guess: the crop then stays centred.',
].join(' ');

export function parseSubject(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.found === false) return null;
  const x = Number(raw.x), y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (Math.abs(x) > SUBJECT_MAX || Math.abs(y) > SUBJECT_MAX) return null;
  return { x: clamp01(x), y: clamp01(y), what: String(raw.what || '').slice(0, 60) };
}

export function slackFractions(subject, geo, outW, outH) {
  if (!subject || !geo) return null;
  const f = (frac, scaled, out, slack) => slack >= 1 ? clamp01((frac * scaled - out / 2) / slack) : 0.5;
  return {
    fx: f(subject.x, geo.scaledW, outW, geo.slackW),
    fy: f(subject.y, geo.scaledH, outH, geo.slackH),
  };
}

export const isCentred = (frac) =>
  !frac || (Math.abs(frac.fx - 0.5) < CENTRE_TOLERANCE && Math.abs(frac.fy - 0.5) < CENTRE_TOLERANCE);

export function cropFilters(outW, outH, frac) {
  const base = `scale=${outW}:${outH}:force_original_aspect_ratio=increase`;
  if (!frac) return [base, `crop=${outW}:${outH}`, 'setsar=1'];
  const fx = clamp01(Number(frac.fx)) || 0, fy = clamp01(Number(frac.fy)) || 0;
  return [base, `crop=${outW}:${outH}:(in_w-out_w)*${fx.toFixed(4)}:(in_h-out_h)*${fy.toFixed(4)}`, 'setsar=1'];
}

export function sampleTimes(start, end, n = REFRAME_SAMPLES) {
  const span = Math.max(0, end - start);
  if (!(span > 0) || n < 1) return [];
  if (n === 1) return [start + span / 2];
  const lo = start + span * SAMPLE_INSET, hi = end - span * SAMPLE_INSET;
  return Array.from({ length: n }, (_, i) => lo + (hi - lo) * (i / (n - 1)));
}

export async function subjectFraction({ srcW, srcH, outW, outH, start, end, sample, ask }) {
  const geo = coverScale(srcW, srcH, outW, outH);
  if (!geo) return { frac: null, why: 'unknown-source-size' };
  if (!reframeWorthIt(geo)) return { frac: null, why: 'no-slack' };
  if (typeof sample !== 'function' || typeof ask !== 'function') return { frac: null, why: 'no-vision' };

  let frames;
  try { frames = await sample(sampleTimes(start, end)); } catch { return { frac: null, why: 'sample-failed' }; }
  if (!Array.isArray(frames) || !frames.length) return { frac: null, why: 'no-frames' };

  let raw;
  try { raw = await ask(frames); } catch { return { frac: null, why: 'vision-failed' }; }

  const subject = parseSubject(raw);
  if (!subject) return { frac: null, why: 'no-subject' };

  const frac = slackFractions(subject, geo, outW, outH);
  if (isCentred(frac)) return { frac: null, why: 'already-centred', subject };
  return { frac, why: 'subject', subject };
}
