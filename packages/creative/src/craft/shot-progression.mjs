
export const FRAMING_BANDS = [
  { id: 'TIGHT', desc: 'a tight/macro framing — the detail fills the frame, the camera is close in' },
  { id: 'MID', desc: 'a medium framing — the subject and its immediate surroundings, the camera at conversational distance' },
  { id: 'WIDE', desc: 'a wide framing — the whole scene and the space around it, the camera well back' },
];

export function actFramingBand(k, n) {
  const i = Number(k), total = Number(n);
  if (!Number.isFinite(i) || !Number.isFinite(total) || i < 1 || total < 2 || i >= total) return null;
  const ORDER = ['TIGHT', 'WIDE', 'MID'];
  const id = ORDER[(i - 1) % ORDER.length];
  return FRAMING_BANDS.find(b => b.id === id) || null;
}

export function shotBriefOf(scene) {
  const s = String(scene?._shotBrief || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.length <= 220) return s;
  const cut = s.slice(0, 220);
  return cut.slice(0, Math.max(120, cut.lastIndexOf(' '))).trim() + '…';
}

export function shotProgressionLaw({ actIndex, actCount, prevShot = '', band = undefined } = {}) {
  const k = Number(actIndex), n = Number(actCount);
  if (!Number.isFinite(k) || !Number.isFinite(n) || k < 1 || n < 2 || k >= n) return '';
  const b = band === undefined ? actFramingBand(k, n) : band;
  const prev = String(prevShot || '').replace(/\s+/g, ' ').trim();
  const parts = [];
  parts.push(` ACT PROGRESSION — THIS IS ACT ${k + 1} OF ${n}, AND THE CAMERA HAS ALREADY MOVED ON.`
    + ` This clip is one act of ONE continuous film; act${k > 1 ? 's' : ''} ${k > 1 ? `1 to ${k}` : '1'} ha${k > 1 ? 've' : 's'} already played on screen before this frame.`
    + ` By now the story has moved past this act's written brief: begin from the state the last act handed over, not from that act's opening.`);
  if (prev) parts.push(` The act immediately before this one ENDED ON: "${prev}". This act picks the action up AFTER that moment and NEVER re-opens on it.`);
  parts.push(' ONE-WAY SHOT PROGRESSION — a shot an earlier act already showed is SPENT:'
    + ' never re-open on, cut back to, or repeat any composition, camera angle, camera distance, lens or surface placement that an earlier act already used — not as this act\'s opening frame and not anywhere inside it.'
    + ' Moving the camera closer or further back from an earlier set-up does not make it new: change what the camera looks at and where it stands.'
    + ' Whatever has happened to the subject and product stays done: a finished pour, an opened seal, a served plate or an unwrapped box is never shown again in its earlier condition, and each act finds them in a later condition than the last.'
    + ' Every act moves the action forward to its next stage and stays there.');
  if (b) parts.push(` OPENING FRAME OF THIS ACT: it opens on ${b.desc} — a DIFFERENT camera distance from the act before it. Hold that as the act's first frame, then move on from there.`);
  parts.push(' WHAT CARRIES ACROSS THE CUT, AND IT IS ONLY THIS: the SAME product (identical colour, finish, shape and real label), the SAME location and set dressing, the SAME lighting rig, colour grade and lens character — the world is unchanged and this is plainly the same shoot, the same day, the same room.'
    + ' COMPOSITION DOES NOT CARRY: the camera has moved, the framing is new and the action has advanced. Repeating the previous act\'s framing is a defect, not continuity.');
  return parts.join('');
}

export function actHasOwnVisuals(act, prev) {
  const refs = (s) => [String(s?.refImage || ''), ...(Array.isArray(s?.refImages) ? s.refImages.map(String) : [])].filter(Boolean).join('\0');
  const a = refs(act), b = refs(prev);
  return !!a && a !== b;
}

export const LOCKED_SETUP_LAW = ' CONTINUITY, ONE LOCKED SETUP: this clip continues the SAME shot as the clip before it, from the same locked camera: identical framing, lens, camera height, background, lighting and colour, wardrobe and position. No camera move, no new angle, no change of light. Only the person\'s words and small natural movements continue.';
export function applyShotProgression(list, { paintFirst = false, chain = false, willKeyframe = false, locked = false } = {}) {
  const acts = Array.isArray(list) ? list : [];
  if (locked) { for (let k = 1; k < acts.length; k++) if (acts[k]) acts[k].prompt = String(acts[k].prompt || '') + LOCKED_SETUP_LAW; return { applied: 0, acts: [], locked: Math.max(0, acts.length - 1), skipped: 'one locked setup: every act continues the same framing and light' }; }
  if (paintFirst) return { applied: 0, acts: [], skipped: 'paint-first: each act is seed-locked to a user-approved frame' };
  if (chain) return { applied: 0, acts: [], skipped: 'chain lane: each act deliberately continues the previous act\'s last frame' };
  if (acts.length < 2) return { applied: 0, acts: [], skipped: 'single act: there is no earlier act to progress from' };
  const out = [];
  for (let k = 1; k < acts.length; k++) {
    const s = acts[k];
    if (!s) continue;
    const band = (willKeyframe || actHasOwnVisuals(s, acts[k - 1])) ? null : actFramingBand(k, acts.length);
    const prevShot = shotBriefOf(acts[k - 1]);
    const law = shotProgressionLaw({ actIndex: k, actCount: acts.length, prevShot, band });
    if (!law) continue;
    s.prompt = String(s.prompt || '') + law;
    out.push({ index: k, band: band ? band.id : null, prevShot });
  }
  return { applied: out.length, acts: out };
}

export const LONG_TAKE_SECONDS = 15;

export function withinClipProgressionLaw(opts) {
  const o = opts || {};
  const n = Number(o.shotCount);
  const secs = Number(o.seconds);
  if (!Number.isFinite(n) || n < 1 || o.continuousTake) return '';
  const longTake = n < 2 && Number.isFinite(secs) && secs > LONG_TAKE_SECONDS;
  if (n < 2 && !longTake) return '';
  const unit = longTake ? 'moment' : 'beat';
  const head = longTake
    ? ` WITHIN-CLIP SHOT PROGRESSION — THIS IS ONE CONTINUOUS ${Math.round(secs)}-SECOND TAKE AND NO TWO MOMENTS OF IT ARE THE SAME SHOT.`
    : ` WITHIN-CLIP SHOT PROGRESSION — THIS CLIP HAS ${n} BEATS AND NO TWO OF THEM ARE THE SAME SHOT.`;
  const close = longTake
    ? ' THE TAKE ENDS SOMEWHERE ELSE: its last moment is framed from a different place, at a different size and on a different part of the scene than its first.'
    : ` THE CLIP ENDS SOMEWHERE ELSE: beat ${n} is framed from a different place, at a different size and on a different part of the scene than beat 1.`;
  return head
    + ' A shot this clip has already shown is SPENT: never return to, re-open on, cut back to or replay a composition, camera angle, camera distance, lens or surface placement this clip has already used.'
    + ` A CLOSER OR WIDER VERSION OF A FRAMING IS STILL THAT FRAMING: from one ${unit} to the next, change the subject of the frame and the camera's position (another action, another part of the scene, another side), not only the distance.`
    + ` THE CAMERA MOVE IS ONE-WAY TOO: a move this clip has already performed — a push-in, a pull-back, a dolly, an orbit, a tilt, a rise, a settle — is never performed a second time, and the camera never accelerates and settles twice onto the same composition. Each ${unit} picks the camera up where the last one left it and takes it somewhere new.`
    + close
    + ` WHAT HAS HAPPENED STAYS DONE: a pour, an opened seal, a plated dish or an unwrapped box is never shown again as it was before, and each ${unit} finds the subject further along than the ${unit} before it.`
    + ' THE WORLD IS UNCHANGED THROUGHOUT — same product, same location and set dressing, same lighting rig, colour grade and lens character — it is only the COMPOSITION that must never repeat: reusing an earlier framing is a defect, not continuity.';
}
