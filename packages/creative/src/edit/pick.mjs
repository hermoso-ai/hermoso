const VERDICT_RANK = { pro: 2, ok: 1, amateur: 0 };
const scored = (rv) => !!rv && Number.isFinite(Number(rv.score)) && rv.score !== null;
export const editPasses = (rv) => scored(rv) && rv.verdict !== 'amateur' && rv.linked !== false;

export function pickBestEdit(reviews = []) {
  if (!Array.isArray(reviews) || !reviews.length) return -1;
  const all = reviews.map((rv, i) => ({ rv, i }));
  const passing = all.filter((x) => editPasses(x.rv));
  const pool = passing.length ? passing : all.filter((x) => scored(x.rv));
  if (!pool.length) return reviews.length - 1;
  let best = pool[0];
  for (const x of pool.slice(1)) {
    const d = Number(x.rv.score) - Number(best.rv.score) || (VERDICT_RANK[x.rv.verdict] ?? 0) - (VERDICT_RANK[best.rv.verdict] ?? 0);
    if (d >= 0) best = x;

  }
  return best.i;
}

export function markChosenEdit(actions) {
  if (!Array.isArray(actions)) return null;
  const at = [];
  actions.forEach((a, i) => { if (a && a.op === 'post_edit' && a._done && a._done.video) at.push(i); });
  if (at.length < 2) return null;
  const pick = pickBestEdit(at.map((i) => actions[i]._done.review || null));
  const chosenAt = at[pick], lastAt = at[at.length - 1];
  for (const i of at) { actions[i]._done.chosen = i === chosenAt; if (i !== chosenAt) actions[i]._done.alternate = true; }
  if (chosenAt !== lastAt) { const t = actions[chosenAt]; actions[chosenAt] = actions[lastAt]; actions[lastAt] = t; }
  return actions[lastAt];
}

export function seamWindows(timeline, { maxSeams = 3, maxFrames = 32 } = {}) {
  const segs = Array.isArray(timeline?.segments) ? timeline.segments : [];
  const total = Number(timeline?.seconds) || 0;
  const out = [];
  for (let k = 1; k < segs.length && out.length < maxSeams; k++) {
    const at = Number(segs[k]?.at);
    if (!(at > 0.2 && at < total - 0.2)) continue;
    const prev = segs[k - 1] || {};
    const prevEnd = (Number(prev.at) || 0) + (Number(prev.seconds) || 0);
    const end = Math.min(total, Math.max(at, prevEnd));

    const from = Math.max(0, at - 0.45), to = Math.min(total, end + 0.55);
    const fps = Math.max(4, Math.min(15, Math.floor(maxFrames / Math.max(0.1, to - from))));
    out.push({ at: +at.toFixed(3), end: +end.toFixed(3), from: +from.toFixed(3), to: +to.toFixed(3), fps });
  }
  return out;
}
