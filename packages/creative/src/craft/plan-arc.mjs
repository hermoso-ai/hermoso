
const ACT_LABEL_RE = /^\s*(?:\*\*)?\s*(?:ACT|Act|act)\s+(?:\d+|one|two|three|four|ONE|TWO|THREE|FOUR|[IVX]+)\b(?:\s*[—–:-]\s*[A-Z0-9][A-Z0-9 +&/'’-]*[A-Z0-9])?(?:\s*\(\s*[A-Z][A-Z0-9 +&/'’-]*\))?\s*(?:\(\s*\d+(?:\.\d+)?\s*(?:s|sec|seconds)?\s*(?:[-–—]|to)\s*\d+(?:\.\d+)?\s*(?:s|sec|seconds)?\s*\))?\s*(?:\*\*)?\s*[.,:—–-]?\s*/;

/** The shot text without a leading "ACT 1 — HOOK + SETUP (0-15s)." label. Unchanged when there is none. */
export function stripActLabel(visual = '') {
  const v = String(visual || '');
  const m = ACT_LABEL_RE.exec(v);
  if (!m || !m[0].trim()) return v;
  const rest = v.slice(m[0].length).trim();
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : v;
}

export function stripActLabels(scenes = []) {
  let fixed = 0;
  const out = (Array.isArray(scenes) ? scenes : []).map((s) => {
    const v = String(s?.visual || '');
    const w = stripActLabel(v);
    if (w !== v) { fixed++; return { ...s, visual: w }; }
    return s;
  });
  return { scenes: out, fixed };
}
