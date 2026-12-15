
export const VALIDATE_POST_SKIPS = Object.freeze(['draft', 'dryRun', 'brands', 'confirm']);
const SKIP = new Set(VALIDATE_POST_SKIPS);

export const VALIDATE_POST_DECLARED = Object.freeze(['channels', 'message', 'captions', 'imageUrl', 'videoUrl', 'imageUrls', 'title', 'link', 'accounts', 'at', 'useQueue', 'timezone', 'channelOptions']);

export const CHANNELS_NOTE = 'the channels to check against; omit to check only the media';

export function validatePostArgNames(scheduleNames = []) {
  return scheduleNames.filter((k) => !SKIP.has(k));
}

export function bare(v, seen = new Map()) {
  if (!v || !v._zod || typeof v._zod.constr !== 'function' || !v._zod.def) return v;
  if (seen.has(v)) return seen.get(v);
  try {
    const d = v._zod.def; const nd = { ...d };
    const kid = (x) => bare(x, seen);
    for (const k of ['innerType', 'element', 'valueType', 'keyType', 'catchall', 'left', 'right', 'in', 'out']) if (d[k]) nd[k] = kid(d[k]);
    if (Array.isArray(d.options)) nd.options = d.options.map(kid);
    if (d.type === 'object' && d.shape && typeof d.shape === 'object') nd.shape = Object.fromEntries(Object.entries(d.shape).map(([k, x]) => [k, kid(x)]));
    const out = new v._zod.constr(nd);
    seen.set(v, out);
    return out;
  } catch { return v; }
}

export function validatePostShape(scheduleShape = {}, extra = {}) {
  const out = { ...extra };
  for (const k of VALIDATE_POST_DECLARED) {
    const v = scheduleShape?.[k];
    if (!v) continue;
    out[k] = k === 'channels' && typeof v.optional === 'function' ? bare(v).optional().describe(CHANNELS_NOTE) : bare(v);
  }
  return out;
}

function bareJson(j) {
  if (Array.isArray(j)) return j.map(bareJson);
  if (!j || typeof j !== 'object') return j;
  const out = {};
  for (const [k, v] of Object.entries(j)) if (!(k === 'description' && typeof v === 'string')) out[k] = bareJson(v);
  return out;
}

export function validatePostJsonSchema(scheduleSchema = {}) {
  const sp = scheduleSchema?.properties || {};
  const properties = {};
  for (const k of VALIDATE_POST_DECLARED) {
    if (!sp[k] || typeof sp[k] !== 'object') continue;
    properties[k] = k === 'channels' ? { ...bareJson(sp[k]), description: CHANNELS_NOTE } : bareJson(sp[k]);
  }
  return { type: 'object', properties, additionalProperties: true };
}
