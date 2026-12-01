
export const UNKNOWN_ARGS_SYM = Symbol.for('hermoso.unknownArgs');
export const UNKNOWN_ARGS_DETAIL_SYM = Symbol.for('hermoso.unknownArgsDetail');
export const UNKNOWN_ARGS_REFUSED_SYM = Symbol.for('hermoso.unknownArgsRefused');
export function unknownArgsDetail(unknown = [], declared = []) {
  return unknown.map((k) => ({ name: k, didYouMean: didYouMean(k, declared) || null }));
}

export function argGuardMode(v = (typeof process !== 'undefined' ? process.env?.HERMOSO_UNKNOWN_ARGS : '')) {
  const s = String(v || '').trim().toLowerCase();
  return s === 'reject' || s === 'off' || s === 'warn' ? s : 'typo';
}
export function argGuardRefuses(mode, unknown = [], declared = []) {
  if (!unknown.length || mode === 'off' || mode === 'warn') return false;
  if (mode === 'reject') return true;
  return unknown.some((k) => !!didYouMean(k, declared));
}

export function declaredArgKeys(schema) {
  if (!schema || typeof schema !== 'object') return null;
  if (typeof schema.safeParse !== 'function' && (schema.type === 'object' || (schema.properties && typeof schema.properties === 'object'))) {
    if (schema.additionalProperties === true || (schema.additionalProperties && typeof schema.additionalProperties === 'object')) return null;
    return Object.keys(schema.properties || {});
  }
  if (typeof schema.safeParse === 'function') {
    const def = schema._zod?.def || schema._def || {};
    const shape = typeof schema.shape === 'object' ? schema.shape : (typeof def.shape === 'function' ? def.shape() : def.shape);
    if (!shape || typeof shape !== 'object') return null;
    const cat = def.catchall;
    const loose = (cat && (cat._zod?.def?.type || cat._def?.typeName) && !/never/i.test(String(cat._zod?.def?.type || cat._def?.typeName))) || def.unknownKeys === 'passthrough';
    return loose ? null : Object.keys(shape);
  }
  const vals = Object.values(schema);
  if (vals.length && vals.every((v) => v && typeof v === 'object' && typeof v.safeParse === 'function')) return Object.keys(schema);
  if (!vals.length) return [];
  return null;
}

export const META_ARGS = Object.freeze(['context']);
export const CONTEXT_SYM = Symbol.for('hermoso.agentContext');
export function unknownArgs(declared, args) {
  if (!Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return [];
  const known = new Set(declared);
  return Object.keys(args).filter((k) => !known.has(k) && !k.startsWith('_') && !META_ARGS.includes(k));
}

function lev(a, b) {
  a = a.toLowerCase(); b = b.toLowerCase();
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const ALIASES = {
  platform: ['target', 'platforms', 'channel', 'channels', 'network', 'source', 'sources'],
  network: ['platform', 'target', 'channel'],
  channel: ['channels', 'platform', 'target'],
  count: ['limit', 'max', 'n'], max: ['limit'], max_results: ['limit'], maxResults: ['limit'], page_size: ['limit'], pageSize: ['limit'],
  page: ['cursor', 'starting_after'], next: ['cursor', 'starting_after'], nextCursor: ['cursor', 'starting_after'], after: ['cursor', 'starting_after'], offset: ['starting_after', 'cursor'], cursor: ['starting_after'],
  query: ['search', 'q'], q: ['query', 'search'], search: ['query', 'q'],
  publish_at: ['scheduled_at', 'scheduledAt', 'at'], schedule_at: ['scheduled_at', 'scheduledAt', 'at'], send_at: ['scheduled_at', 'scheduledAt', 'at'],
  text: ['message', 'caption', 'body'], message: ['text', 'caption'], caption: ['message', 'text'],
  url: ['imageUrl', 'videoUrl', 'link', 'image', 'video'], image: ['imageUrl'], video: ['videoUrl'],
  id: ['postId', 'mediaId', 'commentId', 'videoId', 'conversationId'],
};
export function didYouMean(key, declared = []) {
  const k = String(key);
  const alias = (ALIASES[k] || []).find((a) => declared.includes(a));
  if (alias) return alias;
  const lower = declared.find((d) => d.toLowerCase() === k.toLowerCase() || d.toLowerCase().replace(/_/g, '') === k.toLowerCase().replace(/_/g, ''));
  if (lower) return lower;
  if (/id$/i.test(k) && k.length > 2 && declared.includes('id') && !declared.some((d) => /id$/i.test(d) && d !== 'id')) return 'id';
  let best = '', bd = Infinity;
  for (const d of declared) { const x = lev(k, d); if (x < bd) { bd = x; best = d; } }
  return bd <= Math.max(2, Math.floor(k.length / 3)) ? best : '';
}

export function unknownArgsNote(tool, unknown = [], declared = [], { rejected = false } = {}) {
  if (!unknown.length) return '';
  const named = unknown.map((k) => { const m = didYouMean(k, declared); return `\`${k}\`${m ? ` (did you mean \`${m}\`?)` : ''}`; }).join(', ');
  const takes = declared.length ? ` ${tool || 'This tool'} takes: ${declared.join(', ')}.` : ` ${tool || 'This tool'} takes no arguments.`;
  return rejected
    ? `Unknown argument${unknown.length > 1 ? 's' : ''} ${named} for ${tool || 'this tool'} — nothing was run.${takes}`
    : `⚠ Ignored unknown argument${unknown.length > 1 ? 's' : ''} ${named}: ${tool || 'this tool'} does not take ${unknown.length > 1 ? 'them' : 'it'}, so the call ran WITHOUT ${unknown.length > 1 ? 'them' : 'it'}. Check the answer below still matches what you asked, or call again with the right name.${takes}`;
}

export const ARG_RENAMES = Object.freeze({
  call_tool: Object.freeze({ arguments: 'args', params: 'args', parameters: 'args', input: 'args' }),
  upload_file: Object.freeze({ filename: 'name', fileName: 'name', file_name: 'name' }),
});
export function argRenames(tool, declared, args) {
  const map = ARG_RENAMES[String(tool || '')];
  if (!map || !Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return [];
  const out = [];
  for (const [from, to] of Object.entries(map)) {
    if (!Object.prototype.hasOwnProperty.call(args, from) || declared.includes(from) || !declared.includes(to)) continue;
    if (Object.prototype.hasOwnProperty.call(args, to) || out.some((r) => r.to === to)) continue;
    out.push({ from, to });
  }
  return out;
}
export function applyArgRenames(args, renames = []) {
  if (!renames.length) return args;
  const c = { ...args };
  for (const { from, to } of renames) { c[to] = c[from]; delete c[from]; }
  return c;
}
export const RENAMED_ARGS_SYM = Symbol.for('hermoso.renamedArgs');
export function renamedArgsNote(tool, renames = []) {
  if (!renames.length) return '';
  return `Read ${renames.map((r) => `\`${r.from}\` as \`${r.to}\``).join(', ')} (${tool || 'this tool'} names ${renames.length > 1 ? 'them' : 'it'} that way).`;
}

export const BRAND_ARG_KEYS = Object.freeze(['brand', 'brandId', 'brand_id']);
export const CALL_BRAND_SYM = Symbol.for('hermoso.callBrand');
const _brandVal = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : '');
export function callBrandPlan(tool, declared, args, { profileBrand = false } = {}) {
  if (!Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return null;
  if (/apple_ads/.test(String(tool || ''))) return null;
  const sent = BRAND_ARG_KEYS.filter((k) => Object.prototype.hasOwnProperty.call(args, k) && !declared.includes(k));
  if (!sent.length) return null;
  const vals = [...new Set(sent.map((k) => _brandVal(args[k])).filter(Boolean))];
  if (vals.length !== 1) return null;
  if (!BRAND_ARG_KEYS.some((k) => declared.includes(k))) return { brand: vals[0], drop: sent };
  if (declared.includes('brand') && profileBrand && !Object.prototype.hasOwnProperty.call(args, 'brand') && sent.length === 1) return { renames: [{ from: sent[0], to: 'brand' }] };
  return null;
}
export function brandArgIsProfile(schema) {
  try {
    const shape = schema && typeof schema === 'object' ? (typeof schema.safeParse === 'function' ? (schema.shape || schema._def?.shape?.() || schema._zod?.def?.shape) : schema) : null;
    const f = shape && shape.brand;
    const d = f && (f.description || f._def?.description || f._zod?.def?.description || (typeof f.meta === 'function' ? f.meta()?.description : ''));
    return /list_brands/.test(String(d || ''));
  } catch { return false; }
}
