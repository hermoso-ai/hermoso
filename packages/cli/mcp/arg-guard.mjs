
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
const PRODUCT_KEY = /^products?$|^product[_-]?(photo|image|url|name)s?$/i;
const PRODUCT_INSTEAD = Object.freeze({
  edit_image: 'edit_image changes the picture you give it and cannot bring in a product photo. To put the product in, call generate_image with refImages: [this picture, the product photo] and say the change in prompt.',
  resize_ad: 'resize_ad keeps the ad as it is, its product included. To change the product first, call generate_image with refImages: [this ad, the product photo], then resize the result.',
});
export function productInstead(tool, unknown = []) {
  const k = (Array.isArray(unknown) ? unknown : []).find((x) => PRODUCT_KEY.test(x));
  return k && PRODUCT_INSTEAD[tool] ? `Nothing was run and nothing was charged: \`${k}\` is not something ${tool} can use. ${PRODUCT_INSTEAD[tool]} If the picture already shows the right product, call again without \`${k}\`.` : '';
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

const _flagWord = (k) => String(k || '').toLowerCase().replace(/[^a-z]/g, '');
const ASK_STRONG = /^(is|as|do|just|only|please)*(dry(run)?|noop|whatif|simulat(e|ed|ion)|(test|trial|mock|preview|validat(e|ion)|check|estimate|quote|price|cost|simulation)(run|only|mode|first)|(get|show|check|return|calc|calculate|estimate|only|tell)(the|me|my)?(cost|price|pricing|quote|estimate|credits)s?(only|first)?|(cost|price|credit)s?(check|estimate|quote|preview)|readonly|(dont|donot|do?not|no|skip|without)(run|running|post|posting|publish|publishing|send|sending|execute|executing|submit|submitting|spend|spending|charge|charging|delete|deleting))(run|only|mode)?$/;
const ASK_WEAK = new Set(['preview', 'test', 'testing', 'istest', 'validate', 'validation', 'check', 'price', 'pricing', 'cost', 'costs', 'quote', 'estimate', 'draft', 'isdraft', 'asdraft', 'saveasdraft', 'draftmode', 'justpreview', 'onlypreview', 'justtest', 'sandbox', 'rehearse', 'rehearsal', 'mock', 'trial', 'practice', 'pretend', 'demo']);
const ASK_NEGATED = new Set(['execute', 'publish', 'published', 'publishnow', 'send', 'sendnow', 'post', 'postnow', 'live', 'golive', 'commit', 'apply', 'run', 'submit', 'confirm', 'confirmed', 'proceed', 'forreal']);
const ASK_MODE_KEYS = new Set(['mode', 'runmode', 'executionmode', 'executemode', 'status', 'action', 'intent']);
const _isNo = (v) => v === undefined || v === null || v === false || v === 0 || (typeof v === 'string' && /^(false|0|no|off|none|null|undefined|)$/i.test(v.trim()));
const _isYes = (v) => v === true || v === 1 || (typeof v === 'string' && /^(true|1|yes|on)$/i.test(v.trim()));
const _near = (w) => w.length >= 6 && w.length <= 13   && ['dryrun', 'getcost', 'validateonly', 'previewonly', 'quoteonly'].some((s) => lev(w, s) <= 1) || w === 'dryrn';
export const saysNotForReal = (key) => { const w = _flagWord(key); return !!w && (ASK_STRONG.test(w) || _near(w)); };
const SURE = /^(is)?(dryrun|getcost|validateonly|validationonly|simulate|simulateonly|simulation)$/;
export const surelyNotForReal = (key, value) => ruleOn() && SURE.test(_flagWord(key)) && _isYes(value);
const ruleOn = () => !/^(off|0|false)$/i.test(String((typeof process !== 'undefined' && process.env?.HERMOSO_NOT_FOR_REAL) || '').trim());
export function notForReal(key, value) {
  const w = _flagWord(key);
  if (!w || !ruleOn()) return false;
  if (ASK_STRONG.test(w) || _near(w)) return !_isNo(value);
  if (ASK_WEAK.has(w)) return _isYes(value);
  if (ASK_NEGATED.has(w)) return value === false || (typeof value === 'string' && /^(false|no)$/i.test(value.trim()));
  if (ASK_MODE_KEYS.has(w) && typeof value === 'string') { const v = _flagWord(value); return ASK_STRONG.test(v) || _near(v) || ASK_WEAK.has(v); }
  return false;
}
export const asksPrice = (key) => /cost|price|pricing|quote|estimate|credit/.test(_flagWord(key));
export function unheardNotForReal(raw, parsed, depth = 0) {
  if (!raw || typeof raw !== 'object' || depth > 5) return [];
  const out = [];
  if (Array.isArray(raw)) {
    if (parsed !== undefined && (!Array.isArray(parsed) || parsed.length !== raw.length)) return [];
    raw.slice(0, 200).forEach((v, i) => out.push(...unheardNotForReal(v, parsed === undefined ? undefined : parsed[i], depth + 1)));
    return [...new Set(out)];
  }
  const heard = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  if (parsed !== undefined && !heard) return [];
  for (const k of Object.keys(raw)) {
    if (depth === 0 && (k.startsWith('_') || META_ARGS.includes(k))) continue;
    const has = !!heard && Object.prototype.hasOwnProperty.call(heard, k);
    if (!has && notForReal(k, raw[k])) out.push(k);
    else if (raw[k] && typeof raw[k] === 'object') out.push(...unheardNotForReal(raw[k], has ? heard[k] : undefined, depth + 1));
  }
  return [...new Set(out)];
}
export function namedArgKeys(schema) {
  if (!schema || typeof schema !== 'object') return [];
  if (typeof schema.safeParse !== 'function') { const pr = schema.properties && typeof schema.properties === 'object' ? schema.properties : null; if (pr) return Object.keys(pr); if (schema.type === 'object') return []; return Object.keys(schema); }
  const d = schema._zod?.def || schema._def || {}, shape = typeof schema.shape === 'object' ? schema.shape : typeof d.shape === 'function' ? d.shape() : d.shape;
  if (shape && typeof shape === 'object') return Object.keys(shape);
  return d.innerType || d.in || d.schema ? namedArgKeys(d.innerType || d.in || d.schema) : [];
}
export function askedOnly(schema, raw, parsed) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const named = new Set(namedArgKeys(schema));
  return [...new Set([...unheardNotForReal(Object.fromEntries(Object.entries(raw).filter(([k]) => !named.has(k))), {}), ...unheardNotForReal(raw, parsed)])];
}
export function notForRealNote(tool, keys = [], declared = [], { cost = '' } = {}) {
  const name = tool || 'this tool', many = keys.length > 1;
  const keepBack = /^(post_to_|post_x_|schedule_post)/.test(name) && keys.some((k) => /draft|publish|post|send|live/.test(_flagWord(k)) && !/^(dont|donot|no|skip|without)/.test(_flagWord(k)) && !asksPrice(k));
  const price = keys.some(asksPrice), has = (k) => (Array.isArray(declared) && declared.includes(k) ? k : '');
  const instead = price ? has('get_cost') || has('dryRun') || has('dry_run') || has('validateOnly') : has('dryRun') || has('dry_run') || has('validateOnly') || has('previewOnly') || has('get_cost');
  return `NOTHING WAS DONE: ${name} did not run, so nothing was posted, sent, changed or charged. ${keys.map((k) => `\`${k}\``).join(' and ')} ${many ? 'ask' : 'asks'} for ${price ? 'a price' : 'a trial run'}, not the real thing, and ${name} does not take ${many ? 'them' : 'it'}.`
    + (cost ? ` ${cost}` : '')
    + (keepBack ? ' To keep the post as a draft, use manage_post_drafts; to have it go out later, use schedule_post.' : instead ? ` For that, call it with ${instead}: true.` : '')
    + ` To do it for real, get the user's yes first, then call it again without ${keys.map((k) => `\`${k}\``).join(' and ')}.`;
}
export const notForRealData = (keys = []) => ({ error: 'nothing_done', nothingDone: true, askedOnly: [...keys] });

export function priceOnlyMissing(schema, args) {
  if (!args || typeof args !== 'object' || args.get_cost !== true || typeof schema?.safeParse !== 'function' || !namedArgKeys(schema).includes('get_cost')) return null;
  const issues = schema.safeParse(args).error?.issues || [];
  return issues.length && issues.every((i) => i.path?.length === 1 && args[i.path[0]] == null) ? [...new Set(issues.map((i) => String(i.path[0])))] : null;
}
export const priceOnlyArgs = (tool, missing) => Object.defineProperty({ get_cost: true }, UNKNOWN_ARGS_REFUSED_SYM, { value: { priceOnly: missing, tool }, enumerable: false });

const _def = (x) => x?._zod?.def || x?._def || {};
const _WRAPS = new Set(['optional', 'nullable', 'default', 'prefault', 'catch', 'readonly', 'nonoptional']);
const _bare = (x) => { for (let i = 0; i < 12; i++) { const d = _def(x); if (_WRAPS.has(d.type)) x = d.innerType; else if (d.type === 'pipe') x = _def(d.in).type === 'transform' ? d.out : d.in; else if (d.type === 'lazy') x = d.getter(); else break; } return x; };
const _about = (x) => { for (let i = 0; i < 12 && x; i++) { if (x.description) return String(x.description); const d = _def(x), n = d.innerType || d.in; if (!n) break; x = n; } return ''; };
const _choices = (x) => { const d = _def(x = _bare(x)); if (d.type === 'enum') return Object.values(d.entries); if (d.type === 'literal') return [...d.values]; if (d.type === 'array') return _choices(d.element); if (d.type === 'union') { const all = d.options.map(_choices); return all.every((c) => c.length) ? all.flat() : []; } return []; };
const _needed = (x) => { try { return !x.safeParse(undefined).success; } catch { return true; } };
const _HARSH = /delete|remove|cancel|clear|wipe|revoke|stop|disconnect|reject|unpublish|archive|admin|activ|enable/i;
const _short = (t, max) => {
  t = String(t).replace(/\s+/g, ' ').trim().replace(/^REQUIRED\b[\s:.,—–-]*/i, '').split(/\.\s+(?=[A-Z])|;\s|\s[—–]\s/)[0];
  if (t.length > max) t = `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
  if (t.split('(').length > t.split(')').length) t = t.slice(0, t.lastIndexOf('('));
  return t.replace(/[.:,\s]+$/, '');
};
function _sample(x, key, paths, depth = 0) {
  const about = _about(x); x = _bare(x); const d = _def(x);
  if (d.type === 'enum' || d.type === 'literal') { const c = _choices(x); return c.find((v) => !_HARSH.test(String(v))) ?? c[0]; }
  if (d.type === 'object' && depth < 5) return _sampleObject(x, paths, depth + 1);
  if (d.type === 'array') { const v = depth < 5 ? _sample(d.element, key, paths, depth + 1) : null; return v == null ? [] : x.safeParse([v]).error?.issues?.some((i) => i.code === 'too_small' && !i.path.length) ? [v, v] : [v]; }
  if (d.type === 'union') return _sample(d.options[0], key, paths, depth + 1);
  if (d.type === 'number' || d.type === 'int') return [1, 5, 10, 100].find((n) => x.safeParse(n).success) ?? 1;
  if (d.type === 'boolean') return true;
  if (d.type === 'record' || d.type === 'object') return {};
  const eg = /e\.g\.?,?\s*(?:'([^'\n]{1,80})'|"([^"\n]{1,80})"|“([^”\n]{1,80})”|`([^`\n]{1,80})`|(https?:\/\/[^\s,;)]+))/i.exec(about), said = eg && eg.slice(1).find(Boolean);
  if (said && x.safeParse(said).success) return said;
  return /urls?$|^(image|video|media|link)$/i.test(key) ? 'https://…' : `<${key}>`;
}
function _sampleObject(x, paths, depth = 0) {
  const shape = _def(_bare(x)).shape || {}, out = {};
  for (const [k, v] of Object.entries(shape)) { if (/^confirm/i.test(k)) continue;   const under = paths.filter((p) => p[0] === k).map((p) => p.slice(1)); if (under.length || _needed(v)) out[k] = _sample(v, k, under, depth); }
  return out;
}
export function missingArgsText(tool, schema, args, issues) {
  issues ||= schema?.safeParse?.(args ?? {})?.error?.issues || [];
  const at = (p) => p.reduce((o, k) => (o != null && typeof o === 'object' ? o[k] : undefined), args ?? {});
  const missing = issues.filter((i) => i.path?.length && i.code !== 'custom' && at(i.path) == null), rest = issues.filter((i) => !missing.includes(i));
  if (!missing.length) return { text: '', rest: issues };
  try {
    const seen = new Map(); for (const i of missing) seen.set(i.path.map((k, n) => (typeof k === 'number' ? `[${k}]` : `${n ? '.' : ''}${k}`)).join(''), i.path);
    const max = seen.size > 2 ? 50 : 110, fields = [...seen].slice(0, 6).map(([name, path]) => {
      let x = schema; for (const k of path) { const d = _def(_bare(x)); x = d.type === 'array' ? d.element : d.shape?.[k] || d.valueType; }
      const c = x ? _choices(x) : [], what = c.length ? `${c.slice(0, 12).join(', ')}${c.length > 12 ? ` and ${c.length - 12} more` : ''}` : _short(_about(x), max);
      return `\`${name}\`${what ? ` (${what})` : ''}`;
    });
    const list = fields.length > 1 ? `${fields.slice(0, -1).join(', ')} and ${fields.at(-1)}` : fields[0];
    const example = JSON.stringify(_sampleObject(schema, missing.map((i) => i.path.filter((k) => typeof k !== 'number'))));
    return { text: `${tool || 'This tool'} did not run: it needs ${list}.${example.length <= 300 ? ` Example: ${tool || 'this tool'}(${example}).` : ''}`, rest };
  } catch { return { text: '', rest: issues }; }
}

export function argsRefusedText(tool, schema, args, issues = [], was = '') {
  const m = missingArgsText(tool, schema, args, issues), said = m.rest.slice(0, 8).map((i) => `${(i.path || []).join('.') || '(root)'}: ${i.message}`).join('; ');
  const named = was && was !== tool ? `${was} (now ${tool})` : tool;
  return m.text ? `${named}${m.text.slice(String(tool).length)}${said ? ` Also wrong: ${said}.` : ''}` : `Arguments for ${named} did not validate — ${said}.`;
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
const POST_WORDS = ['message', 'text', 'caption', 'content', 'body'], isPostTool = (t) => /^(post_to_[a-z_]+|schedule_post)$/.test(String(t || ''));
export function postArgRenames(tool, declared, args) {
  if (!isPostTool(tool) || !Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return [];
  const has = (k) => Object.prototype.hasOwnProperty.call(args, k), out = [];
  const to = ['message', 'text'].find((k) => declared.includes(k));
  if (to && !has(to)) { const from = POST_WORDS.filter((k) => has(k) && !declared.includes(k) && typeof args[k] === 'string'); if (from.length === 1) out.push({ from: from[0], to }); }
  if (has('imageUrl') && !declared.includes('imageUrl') && declared.includes('imageUrls') && !has('imageUrls') && typeof args.imageUrl === 'string') out.push({ from: 'imageUrl', to: 'imageUrls', as: 'list' });
  if (has('imageUrls') && !declared.includes('imageUrls') && declared.includes('imageUrl') && !has('imageUrl') && Array.isArray(args.imageUrls) && args.imageUrls.length === 1) out.push({ from: 'imageUrls', to: 'imageUrl', as: 'one' });
  return out;
}
export function settleAccountsArg(tool, args) {
  if (tool !== 'schedule_post' || !args || typeof args !== 'object' || args.accounts == null) return args;
  let a = args.accounts; const ch = Array.isArray(args.channels) ? args.channels.filter((c) => typeof c === 'string') : typeof args.channels === 'string' ? [args.channels] : [];
  if ((typeof a === 'string' || Array.isArray(a)) && ch.length === 1) a = { [ch[0]]: a };
  if (!a || typeof a !== 'object' || Array.isArray(a)) return args;
  let changed = a !== args.accounts; const o = {};
  for (const [k, v] of Object.entries(a)) { if (typeof v === 'string' && v !== 'all') { o[k] = v.split(',').map((x) => x.trim()).filter(Boolean); changed = true; } else o[k] = v; }
  return changed ? { ...args, accounts: o } : args;
}
export const CALL_ARGS_SHAPE = 'args must be an object holding the tool\'s own arguments, e.g. args: {"limit": 5}, not text or a list';
const CALL_ARGS_TOOLS = Object.freeze(['call_tool', 'stage_ad_change']);
export function callArgsKey(tool, args) {
  if (!args || typeof args !== 'object' || Object.prototype.hasOwnProperty.call(args, 'args')) return 'args';
  return Object.keys(ARG_RENAMES[String(tool || '')] || {}).find((k) => Object.prototype.hasOwnProperty.call(args, k)) || 'args';
}
export function settleCallArgs(tool, args) {
  if (!CALL_ARGS_TOOLS.includes(String(tool || '')) || !args || typeof args !== 'object' || Array.isArray(args)) return args;
  const key = callArgsKey(tool, args);
  if (typeof args[key] !== 'string') return args;
  let v; try { v = JSON.parse(args[key]); } catch { return args; }
  return v && typeof v === 'object' && !Array.isArray(v) ? { ...args, [key]: v } : args;
}
export function argRenames(tool, declared, args) {
  const posts = postArgRenames(tool, declared, args); if (posts.length) return posts;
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
  for (const { from, to, as } of renames) { c[to] = as === 'list' ? [c[from]] : as === 'one' ? c[from][0] : c[from]; delete c[from]; }
  return c;
}
export const RENAMED_ARGS_SYM = Symbol.for('hermoso.renamedArgs');
export function renamedArgsNote(tool, renames = []) {
  if (!renames.length) return '';
  return `Read ${renames.map((r) => `\`${r.from}\` as \`${r.to}\``).join(', ')} (${tool || 'this tool'} names ${renames.length > 1 ? 'them' : 'it'} that way).`;
}

export const BRAND_ARG_KEYS = Object.freeze(['brand', 'brandId', 'brand_id']);
export const CALL_BRAND_SYM = Symbol.for('hermoso.callBrand');
export const CALL_BRAND_TOOLS = Object.freeze(['generate_image', 'generate_video', 'render_ad', 'make_template_ad', 'make_motion_film', 'make_thumbnail', 'generate_avatar', 'edit_image', 'clone_static', 'resize_ad', 'headline_variants', 'hook_variants', 'multiply_ad', 'make_static_ads', 'edit_video', 'add_subtitles', 'dub_video', 'upscale_video', 'reframe_video', 'post_edit', 'stitch_video', 'generate_voice']);
const _brandVal = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : '');
export function callBrandPlan(tool, declared, args, { profileBrand = false } = {}) {
  if (!Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return null;
  if (/apple_ads/.test(String(tool || ''))) { const b = declared.includes('brand') ? '' : _brandVal(args.brand); return b ? { brand: b, drop: ['brand'] } : null; }
  if (CALL_BRAND_TOOLS.includes(String(tool || '')) && !profileBrand) declared = declared.filter((k) => k !== 'brand');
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
