export function rawReferenceSet(input = {}) {
  const out = new Set();
  const add = (v) => { if (typeof v === 'string' && v.trim()) out.add(v.trim()); };
  for (const r of Array.isArray(input.requiredRefs) ? input.requiredRefs : []) add(r);
  add(input.qaProductRef);
  for (const r of Array.isArray(input.qaProductRefs) ? input.qaProductRefs : []) add(r);
  add(input.creatorImage);
  return out;
}

export function demoteRawActSeeds(list, { raw = new Set(), referenceMode = false, paintFirst = false } = {}) {
  let demoted = 0, skipped = 0;
  if (paintFirst || !Array.isArray(list) || !raw || !raw.size) return { demoted, skipped };
  for (const act of list) {
    if (!act || typeof act !== 'object') continue;
    const seed = typeof act.refImage === 'string' ? act.refImage.trim() : '';
    if (!seed || !raw.has(seed)) continue;
    if (!referenceMode) { act._rawSeed = true; skipped++; continue; }
    act.refImages = [seed, ...(Array.isArray(act.refImages) ? act.refImages : [])].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).slice(0, 5);
    act.refImage = null;
    if (!act._refMode) act._refMode = 'reference';
    demoted++;
  }
  return { demoted, skipped };
}

export function endFrameOf(nextAct) {
  if (!nextAct || nextAct._rawSeed) return null;
  return nextAct.refImage || null;
}

export function actSeedPaintPlan(list, { raw = new Set(), row = null, referenceMode = false, paintFirst = false, chain = false, keyframes = false, hasGenKey = true } = {}) {
  if (!hasGenKey || paintFirst || chain || keyframes || referenceMode || !Array.isArray(list)) return [];
  if (!row || row.i2v === false) return [];
  const out = [];
  list.forEach((act, i) => {
    if (!act || act._board || !act._productSeed) return;
    const seed = typeof act.refImage === 'string' ? act.refImage.trim() : '';
    if (seed && raw.has(seed)) out.push(i);
  });
  return out;
}
