
export const PALETTE_MAX = 8;
export const FONTS_MAX = 4;
export const FONT_NAME_MAX = 60;
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const s = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const show = (v) => JSON.stringify(s(v).slice(0, 40));

export function hexRefusal(v) {
  if (typeof v !== 'string') return `Each colour must be written as text like "#3D4C41".`;
  const t = v.trim();
  if (!t) return 'A colour is empty. Remove it or write it like "#3D4C41".';
  if (HEX_RE.test(t)) return '';
  if (/^[0-9a-fA-F]{6}$/.test(t)) return `${show(t)} needs a # in front: "#${t}".`;
  if (/^#?[0-9a-fA-F]{3}$/.test(t)) return `${show(t)} is a short colour code. Write all six digits, like "#AABBCC".`;
  return `${show(t)} is not a colour code. Write it as # and six digits or letters A–F, like "#3D4C41".`;
}

export function parseBrandPalette(input) {
  if (input == null) return { error: 'palette must be a list of colour codes, like ["#3D4C41", "#EEE4DA"].' };
  const list = typeof input === 'string' ? input.split(/[\s,]+/).filter(Boolean) : input;
  if (!Array.isArray(list)) return { error: 'palette must be a list of colour codes, like ["#3D4C41", "#EEE4DA"].' };
  if (list.length > PALETTE_MAX) return { error: `A palette holds up to ${PALETTE_MAX} colours; this one has ${list.length}.` };
  const out = [], seen = new Set();
  for (const c of list) {
    const why = hexRefusal(c);
    if (why) return { error: why };
    const t = c.trim();
    if (seen.has(t.toLowerCase())) return { error: `${t} is in the palette twice.` };
    seen.add(t.toLowerCase()); out.push(t);
  }
  return { value: out };
}

const ROLE_HEX_RE = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi;
export function colorRolesForPalette(roles, palette) {
  const text = s(roles).trim(); if (!text) return '';
  const list = (Array.isArray(palette) ? palette : []).map((c) => s(typeof c === 'string' ? c : c?.hex || c?.color).trim().toLowerCase()).filter((c) => HEX_RE.test(c));
  if (!list.length) return text;
  const keep = new Set(list);
  return text.split(/\s*[,;]\s*/).filter((part) => part && !(part.match(ROLE_HEX_RE) || []).some((h) => !keep.has(h.toLowerCase()))).join(', ').trim();
}

export function fontNameRefusal(v) {
  if (typeof v !== 'string') return 'Each font must be a family name written as text, like "Josefin Sans".';
  const t = v.trim();
  if (!t) return 'A font name is empty.';
  if (t.length > FONT_NAME_MAX) return `${show(t)}… is longer than ${FONT_NAME_MAX} characters; write just the family name.`;
  if (/[\u0000-\u001f"'`<>{};\\]/.test(t)) return `${show(t)} contains a character a font name cannot have (quotes, < > { } ; or \\).`;
  return '';
}

export function parseBrandFonts(input, existing = []) {
  const cur = (Array.isArray(existing) ? existing : []).filter((x) => typeof x === 'string' && x.trim());
  if (Array.isArray(input)) {
    if (input.length > FONTS_MAX) return { error: `Up to ${FONTS_MAX} fonts; the first is used for headlines and the second for body text.` };
    const out = [];
    for (const f of input) { const why = fontNameRefusal(f); if (why) return { error: why }; const t = f.trim(); if (out.some((o) => o.toLowerCase() === t.toLowerCase())) return { error: `${t} is listed twice.` }; out.push(t); }
    return { value: out };
  }
  if (input && typeof input === 'object') {
    const keys = Object.keys(input).filter((k) => input[k] !== undefined);
    const bad = keys.filter((k) => k !== 'headline' && k !== 'body');
    if (bad.length) return { error: `fonts takes headline and body (or a list); ${bad.map((k) => JSON.stringify(k)).join(', ')} is not one of them.` };
    if (!keys.length) return { error: 'fonts needs a headline or a body font (or a list).' };
    let head = cur[0] || '', body = cur[1] || '';
    const rest = cur.slice(2);
    for (const role of ['headline', 'body']) {
      if (input[role] === undefined) continue;
      const v = input[role] == null ? '' : input[role];
      if (typeof v === 'string' && !v.trim()) { if (role === 'headline') head = ''; else body = ''; continue; }
      const why = fontNameRefusal(v); if (why) return { error: why };
      if (role === 'headline') head = v.trim(); else body = v.trim();
    }
    const out = [head, body, ...rest].filter(Boolean);
    const dedup = []; for (const f of out) if (!dedup.some((d) => d.toLowerCase() === f.toLowerCase())) dedup.push(f);
    return { value: dedup };
  }
  if (typeof input === 'string') return { error: 'fonts takes a list (headline first, then body) or {headline, body}, not a single string.' };
  return { error: 'fonts takes a list (headline first, then body) or {headline, body}.' };
}

export function brandFontRoles(fonts) {
  const f = (Array.isArray(fonts) ? fonts : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
  return { headline: f[0] || '', body: f[1] || f[0] || '', extra: f.slice(2) };
}

export function describeBrandFonts(fonts) {
  const f = (Array.isArray(fonts) ? fonts : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim());
  if (!f.length) return '';
  if (f.length === 1) return `${f[0]} (headlines and body)`;
  return [`${f[0]} (headlines)`, `${f[1]} (body)`, ...f.slice(2)].join(', ');
}
