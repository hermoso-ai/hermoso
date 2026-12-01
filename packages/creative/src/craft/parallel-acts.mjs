
/** The one person picture every act carries, or null. It must be declared on every act, be the same on every act, and
 *  be among the images that act actually sends. */
export function sharedPersonRef(list) {
  if (!Array.isArray(list) || list.length < 2) return null;
  let ref = null;
  for (const s of list) {
    if (!s || typeof s !== 'object') return null;
    const a = String(s._characterAnchor || s._identityAnchor || '').trim();
    if (!a) return null;
    if (ref === null) ref = a;
    else if (a !== ref) return null;
    const sent = [s.refImage, ...(Array.isArray(s.refImages) ? s.refImages : [])].filter(Boolean).map(String);
    if (!sent.includes(a)) return null;
  }
  return ref;
}

/** Every act carries its OWN board (a different picture per act), and sends it. */
export function everyActBoarded(list) {
  if (!Array.isArray(list) || list.length < 2) return false;
  const seen = new Set();
  for (const s of list) {
    const b = String(s?._board || '').trim();
    if (!b || seen.has(b)) return false;
    seen.add(b);
    const sent = [s.refImage, ...(Array.isArray(s.refImages) ? s.refImages : [])].filter(Boolean).map(String);
    if (!sent.includes(b)) return false;
  }
  return true;
}

/**
 * Decide, before any clip dispatches, whether every act may render at once.
 * @returns {{ parallel: boolean, why: string }}
 */
export function parallelActsPlan(list, { faceless = false, paintFirst = false, chain = false, keyframesApplied = 0 } = {}) {
  const n = Array.isArray(list) ? list.length : 0;
  if (n < 2) return { parallel: false, why: 'one act' };
  if (chain) return { parallel: false, why: 'the retired last-frame chain seeds each act from the act before it' };
  if (faceless === true) {
    if (paintFirst) return { parallel: true, why: 'faceless: every act seeds from its own approved frame' };
    if (keyframesApplied === n) return { parallel: true, why: 'faceless: an opening frame was painted for every act' };
    if (list.every((s) => s && Array.isArray(s.refImages) && s.refImages.length > 0)) return { parallel: true, why: 'faceless: every act carries the same references' };
    return { parallel: false, why: 'faceless with nothing anchoring every act: act 1 renders first and its frame carries the look' };
  }
  if (paintFirst) return { parallel: true, why: 'person: every act seeds from its own approved painted frame of the person' };
  const person = sharedPersonRef(list);
  if (person && everyActBoarded(list)) return { parallel: true, why: 'person: every act carries the same person picture and its own board' };
  if (person) return { parallel: false, why: 'person picture on every act but no board to hold the set: act 1 renders first and its frame carries the set and light' };
  return { parallel: false, why: 'person with no shared picture: act 1 renders first and its frame carries the person' };
}
