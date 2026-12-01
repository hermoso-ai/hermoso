
export const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export const NEEDS_REPAIR_RE = new RegExp(
  LONE_SURROGATE_RE.source
  + '|\\u0000'
  + '|\\\\u0000'
  + '|\\\\u[dD][89a-fA-F][0-9a-fA-F]{2}'
);

export function needsWellFormedRepair(text) {
  return NEEDS_REPAIR_RE.test(String(text ?? ''));
}

export function wellFormedString(s) {
  let out = String(s ?? '');
  if (out.indexOf('\u0000') !== -1) out = out.split('\u0000').join('');
  return out.replace(LONE_SURROGATE_RE, '\uFFFD');
}

export function wellFormedValue(v) {
  if (typeof v === 'string') return wellFormedString(v);
  if (Array.isArray(v)) {
    let copy = null;
    for (let i = 0; i < v.length; i++) {
      const nv = wellFormedValue(v[i]);
      if (nv !== v[i] && !copy) copy = v.slice();
      if (copy) copy[i] = nv;
    }
    return copy || v;
  }
  if (!v || typeof v !== 'object') return v;
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return v;
  let copy = null;
  for (const k of Object.keys(v)) {
    const nv = wellFormedValue(v[k]);
    const nk = wellFormedString(k);
    if ((nv !== v[k] || nk !== k) && !copy) copy = { ...v };
    if (copy) { if (nk !== k) delete copy[k]; copy[nk] = nv; }
  }
  return copy || v;
}

export function sliceWellFormed(s, n) {
  const str = String(s ?? '');
  if (!(n > 0)) return '';
  if (n >= str.length) return str;
  const c = str.charCodeAt(n - 1);
  return str.slice(0, (c >= 0xD800 && c <= 0xDBFF) ? n - 1 : n);
}
