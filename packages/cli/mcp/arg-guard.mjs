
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

const TRIAL_FLAGS = ['dryRun', 'dry_run', 'validateOnly', 'previewOnly'];
const TRIAL_ALSO = Object.freeze({
  schedule_post: { say: 'a time (`at`, or `useQueue: true`) and the post itself (`message`, `imageUrl` or `videoUrl`)', eg: () => ({ at: `${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}T10:00`, message: 'Hello' }) },
});
export function trialOnlyText(tool, schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || typeof schema?.safeParse !== 'function') return '';
  const sent = Object.keys(args).filter((k) => args[k] != null && k !== 'context'), named = namedArgKeys(schema);
  if (!sent.length || !sent.every((k) => TRIAL_FLAGS.includes(k) && args[k] === true && named.includes(k))) return '';
  const issues = schema.safeParse(args).error?.issues || [];
  if (!issues.length || !issues.every((i) => i.path?.length === 1 && args[i.path[0]] == null)) return '';
  const said = missingArgsText(tool, schema, args, issues).text, needs = /did not run: it needs ([\s\S]*?)\.(?: Example: |$)/.exec(said)?.[1];
  if (!needs) return '';
  const also = Object.prototype.hasOwnProperty.call(TRIAL_ALSO, tool) ? TRIAL_ALSO[tool] : null;
  const eg = { ..._sampleObject(schema, issues.map((i) => i.path)), ...(also ? also.eg() : {}), ...Object.fromEntries(sent.map((k) => [k, true])) };
  return `Nothing to try yet, so nothing ran. With \`${sent[0]}: true\`, also send ${needs}${also ? `, ${also.say}` : ''}. Example: ${tool}(${JSON.stringify(eg)}).`;
}
export const trialOnlyArgs = (text) => Object.defineProperty({}, UNKNOWN_ARGS_REFUSED_SYM, { value: { trialOnly: text }, enumerable: false });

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
  if (tool === 'call_tool' && missing.some((i) => i.path.length === 1 && i.path[0] === 'name')) return { text: noToolNameText(args), rest };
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
  const m = missingArgsText(tool, schema, args, issues), lost = lossyIdText(schema, args), lostAt = new Set(lost ? _idNumbers(schema, args).filter((n) => !n.exact).map((n) => n.path.join('.')) : []);
  const said = m.rest.filter((i) => !lostAt.has((i.path || []).join('.'))).slice(0, 8).map((i) => `${(i.path || []).join('.') || '(root)'}: ${i.message}`).join('; ');
  const named = was && was !== tool ? `${was} (now ${tool})` : tool;
  if (lost) return `${lost}${m.text ? ` ${named}${m.text.slice(String(tool).length)}` : ''}${said ? ` Also wrong: ${said}.` : ''}`;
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
  list_tiktok_comments: Object.freeze({ limit: 'maxCount', count: 'maxCount' }),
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
const ACCOUNTS_BY_CHANNEL = new Set(['schedule_post', 'reschedule_post', 'manage_post_drafts', 'validate_post']), NO_ACCOUNT = /^(?:|none|null|nil|undefined|n\/a|empty|clear|-)$/i;
export function settleAccountsArg(tool, args) {
  if (!ACCOUNTS_BY_CHANNEL.has(String(tool || '')) || !args || typeof args !== 'object' || args.accounts == null) return args;
  let a = args.accounts; const ch = Array.isArray(args.channels) ? args.channels.filter((c) => typeof c === 'string') : typeof args.channels === 'string' ? [args.channels] : [];
  if ((typeof a === 'string' || Array.isArray(a)) && ch.length === 1) a = { [ch[0]]: a };
  if (!a || typeof a !== 'object' || Array.isArray(a)) return args;
  let changed = a !== args.accounts; const o = {};
  for (const [k, v] of Object.entries(a)) { if (typeof v === 'string' && v !== 'all' && !NO_ACCOUNT.test(v.trim())) { o[k] = v.split(',').map((x) => x.trim()).filter(Boolean); changed = true; } else o[k] = v; }
  return changed ? { ...args, accounts: o } : args;
}
export const CALL_ARGS_SHAPE = 'args must be an object holding the tool\'s own arguments, e.g. args: {"limit": 5}, not text or a list';
const CALL_ARGS_TOOLS = Object.freeze(['call_tool', 'stage_ad_change']);
export function callArgsKey(tool, args) {
  if (!args || typeof args !== 'object' || Object.prototype.hasOwnProperty.call(args, 'args')) return 'args';
  return Object.keys(ARG_RENAMES[String(tool || '')] || {}).find((k) => Object.prototype.hasOwnProperty.call(args, k)) || 'args';
}
export const CALL_NAME_WORDS = Object.freeze(['tool', 'tool_name', 'toolName']);
export function settleCallName(tool, args) {
  if (tool !== 'call_tool' || !args || typeof args !== 'object' || Array.isArray(args) || (args.name != null && args.name !== '')) return args;
  const sent = CALL_NAME_WORDS.filter((k) => Object.prototype.hasOwnProperty.call(args, k) && args[k] != null), said = new Set(sent.map((k) => (typeof args[k] === 'string' ? args[k].trim() : '')));
  if (said.size !== 1 || said.has('')) return args;
  const out = { ...args, name: [...said][0] }; for (const k of CALL_NAME_WORDS) delete out[k];
  return out;
}
export function noToolNameText(args) {
  const own = Object.keys(args && typeof args === 'object' ? args : {}).filter((k) => !['name', 'args', 'revision', 'context', ...CALL_NAME_WORDS].includes(k) && /^[A-Za-z][\w-]{0,39}$/.test(k)).slice(0, 4);
  return `call_tool did not run: it needs the name of the tool to run, in \`name\`.${own.length ? ` That tool's own arguments (${own.map((k) => `\`${k}\``).join(', ')}) go inside \`args\`.` : ''} Example: call_tool({"name":"list_library","args":{"limit":5}}). find_tools({query}) finds the name.`;
}
export function settleCallArgs(tool, args) {
  args = settleCallName(tool, args);
  if (!CALL_ARGS_TOOLS.includes(String(tool || '')) || !args || typeof args !== 'object' || Array.isArray(args)) return args;
  const key = callArgsKey(tool, args);
  if (typeof args[key] !== 'string') return args;
  let v; try { v = JSON.parse(args[key]); } catch { return args; }
  return v && typeof v === 'object' && !Array.isArray(v) ? { ...args, [key]: v } : args;
}
const SUBJECT_WORDS = ['topic', 'query', 'q', 'keyword', 'keywords', 'search', 'searchTerm', 'search_term', 'term', 'subject', 'hashtag', 'niche'];
const REPLY_WORDS = [...POST_WORDS, 'reply', 'replyText', 'reply_text'], TT_POST_WORDS = ['itemId', 'item_id', 'video_id', 'postId', 'post_id', 'url', 'link', 'videoUrl', 'video_url'];
const SUBJECT_OF = Object.freeze({ search_posts: 'topic', find_creators: 'niche', search_tiktok: 'query', search_instagram: 'query', search_youtube: 'query', search_reddit: 'query', search_threads: 'query' });
const TT_COMMENT_TOOLS = Object.freeze(['list_tiktok_comments', 'list_tiktok_comment_replies', 'comment_on_tiktok_video', 'reply_to_tiktok_comment', 'moderate_tiktok_comment']);
export const tiktokPostIdOf = (v) => { const t = String(typeof v === 'number' ? '' : v ?? '').trim(); return /^\d{8,25}$/.test(t) ? t : (/^(?:https?:\/\/)?(?:[a-z]+\.)?tiktok\.com\/[^?#]*\/(?:video|photo)\/(\d{8,25})(?:[/?#]|$)/i.exec(t)?.[1] || ''); };
export function otherNameRenames(tool, declared, args) {
  const t = String(tool || '');
  if (!Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return [];
  const has = (k) => Object.prototype.hasOwnProperty.call(args, k), out = [];
  const read = (to, words, as, fits = (v) => typeof v === 'string' && v.trim()) => {
    if (!to || !declared.includes(to) || has(to)) return;
    const from = words.filter((k) => k !== to && has(k) && !declared.includes(k));
    if (from.length === 1 && fits(args[from[0]])) out.push({ from: from[0], to, ...(as ? { as } : {}) });
  };
  if (Object.hasOwn(SUBJECT_OF, t)) { read(SUBJECT_OF[t], SUBJECT_WORDS); read('platforms', ['platform'], 'platforms'); }
  if (/^(reply_to_|comment_on_)/.test(t)) {
    read(['message', 'text', 'body', 'comment'].find((k) => declared.includes(k)), t.startsWith('comment_on_') ? [...REPLY_WORDS, 'comment'] : REPLY_WORDS);
    read('commentId', ['comment_id']);
  }
  if (t === 'manage_google_ads_campaign_negatives' && args.action === 'add') read('keywords', ['negatives', 'negativeKeywords', 'negative_keywords'], undefined, Array.isArray);
  if (TT_COMMENT_TOOLS.includes(t)) read('videoId', declared.includes('commentId') ? TT_POST_WORDS : [...TT_POST_WORDS, 'id'], 'tiktok_post', (v) => !!tiktokPostIdOf(v));
  return out;
}
export const RETIRED_ARGS = Object.freeze({
  update_settings: Object.freeze({ xSpendingLimitUsd: 'xSpendingLimitUsd is no longer needed: X has no spending limit of its own any more. X uses credits, and the auto-reload limit covers it.' }),
});
export const retiredArgs = (tool, declared, args) => (args && typeof args === 'object' && !Array.isArray(args) && Array.isArray(declared) ? Object.entries(RETIRED_ARGS[String(tool || '')] || {}).filter(([from]) => Object.prototype.hasOwnProperty.call(args, from) && !declared.includes(from)).map(([from, said]) => ({ from, said })) : []);
export function argRenames(tool, declared, args) {
  const gone = retiredArgs(tool, declared, args); if (gone.length) return gone;
  const posts = postArgRenames(tool, declared, args); if (posts.length) return posts;
  const out = otherNameRenames(tool, declared, args);
  const map = ARG_RENAMES[String(tool || '')];
  if (!map || !Array.isArray(declared) || !args || typeof args !== 'object' || Array.isArray(args)) return out;
  for (const [from, to] of Object.entries(map)) {
    if (!Object.prototype.hasOwnProperty.call(args, from) || declared.includes(from) || !declared.includes(to)) continue;
    if (Object.prototype.hasOwnProperty.call(args, to) || out.some((r) => r.to === to)) continue;
    out.push({ from, to });
  }
  return out;
}
export function certainRename(declared, schema, args) {
  if (!Array.isArray(declared) || typeof schema?.safeParse !== 'function' || !args || typeof args !== 'object' || Array.isArray(args)) return [];
  const stray = unknownArgs(declared, args); if (stray.length !== 1) return [];
  const from = stray[0], v = args[from], issues = schema.safeParse(args).error?.issues || [], to = String(issues[0]?.path?.[0] ?? '');
  if (issues.length !== 1 || issues[0].path.length !== 1 || !declared.includes(to) || Object.prototype.hasOwnProperty.call(args, to)) return [];
  if (v == null || BRAND_ARG_KEYS.includes(from) || notForReal(from, v)) return [];
  const flat = (k) => k.toLowerCase().replace(/_/g, ''), same = declared.filter((d) => flat(d) === flat(from));
  const sure = same.length ? same.length === 1 && same[0] === to : to === 'id' && /(?:_id|[a-z0-9]I[dD])$/.test(from) && !declared.some((d) => d !== 'id' && /id$/i.test(d));
  return sure && schema.safeParse(applyArgRenames(args, [{ from, to }])).success ? [{ from, to }] : [];
}
const PLAIN_NUMBER = /^\s*-?(?:0|[1-9]\d{0,11})(?:\.\d{1,9})?\s*$/;
const STAYS_STRICT = /^(ids?|parent|amounts?|prices?|pricing|costs?|budgets?|bids?|spend|spending|credits?|cents|micros?|usd|money|values?|payouts?|paywall|roas|cpa|cpc|cpm|ctr|revenue|pool|fee|charge|subtotal|total|margins?|percent|percentage|commission|economics|actions?|multiplier|modifier|adjust|adjustments?|goals?|raise|raises|bonus|sales?|quantity|confirm|expected|expect|minimum|off|threshold|reload|brackets|metadata|status|target|impression|share|version|revision|cap|tags|fields|locales|industry)$/;
const PLAIN_COUNT = /^(?:limit|offset|lifetimeDays|volumeDb|pitchSemitones)$/;
const SAYS_MONEY_OR_ID = /[$€£]|\b(?:ids?|usd|currency|money|dollars?|cents|micros?|budget|bids?|spend(?:ing)?|credits?|prices?|priced|costs?|payout|minor units?)\b/i;
const _nameWords = (k) => String(k).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/);
const _aboutAt = (schema, path) => {
  let at = [schema]; const said = [];
  for (const p of path) {
    at = at.flatMap((x) => { const d = _def(_bare(x)); return d.type === 'union' ? d.options : [x]; }).map((x) => { const d = _def(_bare(x)); return d.type === 'object' ? d.shape?.[p] : d.type === 'array' ? d.element : d.type === 'record' ? d.valueType : null; }).filter(Boolean);
    said.push(...at.map(_about));
  }
  return said.join(' ');
};
const _hasNumberText = (v, depth = 0) => (typeof v === 'string' ? v.length <= 24 && PLAIN_NUMBER.test(v) : !!v && typeof v === 'object' && depth < 8 && Object.values(v).some((x) => _hasNumberText(x, depth + 1)));
const _setAt = (o, path, v) => { if (!path.length) return v; const [k, ...rest] = path, c = Array.isArray(o) ? [...o] : { ...o }; c[k] = _setAt(o[k], rest, v); return c; };
export function numbersFromText(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || typeof schema?.safeParse !== 'function' || !_hasNumberText(args)) return args;
  let out = args;
  for (const i of schema.safeParse(args).error?.issues || []) {
    if (i.code !== 'invalid_type' || !/^(?:number|int)$/.test(String(i.expected)) || !i.path?.length) continue;
    const v = i.path.reduce((o, k) => (o == null ? o : o[k]), args);
    if (typeof v !== 'string' || !PLAIN_NUMBER.test(v)) continue;
    if (i.path.some((k) => typeof k === 'string' && _nameWords(k).some((w) => STAYS_STRICT.test(w))) || (PLAIN_COUNT.test(String(i.path[i.path.length - 1])) ? /\bcredits?\b|[$€£]/i : SAYS_MONEY_OR_ID).test(_aboutAt(schema, i.path))) continue;
    out = _setAt(out, i.path, Number(v));
  }
  return out;
}
const ID_NAME = /^(?:ids?|cursor)$/, PAGE_NAME = /^(?:page|pagination|next(?:page)?|continuation)_?token$/i, PAGE_FIELD = /^(?:after|offset|bookmark|starting_?after|ending_?before)$/i;
const SAYS_ID = /\b(?:ids?|cursor|page token|pagination|paging|(?:next|previous)[- ]page|next(?:After|Before|Token|Cursor|Offset))\b/i;
const NOT_AN_ID = /\b(?:phones?|dates?|YYYY|ISO|currency|budget|bids?|prices?|amounts?|usd|dollars?|cents)\b|[$€£]/i;
const NOT_ID_NAME = /^(?:confirm|confirmed|amounts?|prices?|costs?|budgets?|bids?|spend|values?|percent|revenue|text|title|caption|query|prompt|code|names?|username|number|url|urls|language|keywords?|filter|search|answer|background|replace|replaces|plan|pack)$/;
const TYPED_BACK = /\btyped? (?:it )?back\b|\bto confirm\b/i;
const OWN_CODE = /(?:sku|retailer|offer|external|item_?group|tax|vat)_?ids?$|^skus?$|identity_?no$/i, SAYS_OWN_CODE = /\bSKUs?\b|\byour own (?:unique )?id\b|\bown id in the feed\b|\btax id\b/i;
const _isIdField = (key, about) => {
  const w = _nameWords(key); if (w[0] === 'confirm' || TYPED_BACK.test(about) || OWN_CODE.test(key) || SAYS_OWN_CODE.test(about)) return false;
  if (w.some((x) => ID_NAME.test(x)) || PAGE_NAME.test(key) || (PAGE_FIELD.test(key) && !about)) return true;
  return SAYS_ID.test(about) && !NOT_AN_ID.test(about) && !w.some((x) => NOT_ID_NAME.test(x));
};
const _hasNumber = (v, depth = 0) => typeof v === 'number' || (!!v && typeof v === 'object' && depth < 8 && Object.values(v).some((x) => _hasNumber(x, depth + 1)));
const _fromJson = (j) => {
  j = j && typeof j === 'object' ? j : {}; const many = j.anyOf || j.oneOf || (Array.isArray(j.type) ? j.type.map((type) => ({ ...j, type })) : null);
  const def = many ? { type: 'union', options: many.map(_fromJson) } : j.type === 'object' || j.properties ? { type: 'object', shape: Object.fromEntries(Object.entries(j.properties || {}).map(([k, v]) => [k, _fromJson(v)])), ...(j.additionalProperties && typeof j.additionalProperties === 'object' ? { valueType: _fromJson(j.additionalProperties) } : {}) }
    : j.type === 'array' ? { type: 'array', element: _fromJson(j.items) } : { type: j.type === 'integer' ? 'int' : j.type || 'any' };
  return { description: j.description, _zod: { def } };
};
const LETTERED_ID = /\bstarts? with [a-z]{2,12}_/;
function _idNumbers(schema, args) {
  const out = [], open = (xs) => xs.flatMap((x) => { const b = _bare(x), d = _def(b); return d.type === 'union' ? open(d.options) : d.type ? [b] : []; });
  const walk = (nodes, v, path, key, about) => {
    if (path.length > 8) return;
    const at = open(nodes);
    if (typeof v === 'number') {
      if (key && at.some((x) => _def(x).type === 'string') && at.every((x) => !/^(?:number|int|bigint|any|unknown)$/.test(_def(x).type)) && _isIdField(key, about)) out.push({ path, value: v, exact: Number.isSafeInteger(v) || LETTERED_ID.test(about) });
    } else if (Array.isArray(v)) {
      const el = at.map((x) => _def(x).element).filter(Boolean); if (el.length) v.forEach((x, i) => walk(el, x, [...path, i], key, el.map(_about).find(Boolean) || about));
    } else if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) {
        const named = at.map((x) => _def(x).shape).filter((sh) => sh && Object.prototype.hasOwnProperty.call(sh, k)).map((sh) => sh[k]);
        if (named.length) { walk(named, v[k], [...path, k], k, named.map(_about).find(Boolean) || ''); continue; }
        const each = at.map((x) => _def(x).valueType).filter(Boolean); if (each.length) walk(each, v[k], [...path, k], key, each.map(_about).find(Boolean) || about);
      }
    }
  };
  if (schema && args && typeof args === 'object' && !Array.isArray(args) && _hasNumber(args)) walk([typeof schema.safeParse === 'function' ? schema : _fromJson(schema)], args, [], '', '');
  return out;
}
export function idsFromNumbers(schema, args) {
  let out = args; for (const n of _idNumbers(schema, args)) if (n.exact) out = _setAt(out, n.path, String(n.value)); return out;
}
export function lossyIdText(schema, args) {
  const lost = _idNumbers(schema, args).filter((n) => !n.exact); if (!lost.length) return '';
  const names = [...new Set(lost.map((n) => n.path.filter((k) => typeof k !== 'number').join('.')))].slice(0, 4), many = names.length > 1;
  return `${names.map((k) => `\`${k}\``).join(', ')} ${many ? 'were' : 'was'} sent as a number, and a number this long, or with a decimal point, can lose digits, so nothing was run. Send ${many ? 'them' : 'it'} again as text, in quotes, copied exactly from the answer that gave ${many ? 'them' : 'it'}.`;
}
export const SAID = Object.freeze({ __proto__: null,
  posted: ['published'], sent: ['published', 'outgoing'], live: ['published', 'active'], queued: ['scheduled'], upcoming: ['scheduled'], error: ['failed'], errored: ['failed', 'error'], failed: ['error'], failure: ['failed', 'error'],
  enabled: ['active', 'running'], active: ['enabled', 'running'], running: ['active', 'enabled'], finished: ['completed', 'complete', 'done'], completed: ['complete', 'done'], complete: ['completed', 'done'], done: ['completed', 'complete'],
  canceled: ['cancelled'], cancelled: ['canceled'], deleted: ['removed'], removed: ['deleted'],
  ascending: ['asc'], asc: ['ascending'], descending: ['desc'], desc: ['descending'],
  latest: ['newest', 'recent', 'recency'], newest: ['recent', 'recency', 'latest'], recent: ['newest', 'recency', 'latest'], relevance: ['relevancy', 'relevant'], relevant: ['relevancy', 'relevance'],
  daily: ['day'], day: ['daily'], weekly: ['week'], week: ['weekly'], monthly: ['month'], month: ['monthly'], hourly: ['hour'], hour: ['hourly'], yearly: ['year'], year: ['yearly'],
  photo: ['image'], picture: ['image'], women: ['female'], woman: ['female'], men: ['male'], man: ['male'], inbound: ['incoming'], received: ['incoming'], outbound: ['outgoing'],
  twitter: ['x'], fb: ['facebook'], ig: ['instagram'], insta: ['instagram'], yt: ['youtube'], google: ['googleads'], tiktok: ['tiktokads'], directmessage: ['dm'], any: ['all'], all: ['any'],
  adset: ['adgroup', 'adsquad'], adgroup: ['adset', 'adsquad'],
});
const _flatWord = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
export function choiceSaid(values, word) {
  if (typeof word !== 'string' || !/^\s*[a-z0-9][\w\s./:+-]{0,60}$/i.test(word)) return undefined;
  const w = _flatWord(word), of = (names) => values.filter((v) => typeof v === 'string' && names.includes(_flatWord(v)));
  const days = /^(?:last|past)?(\d{1,3})(?:d|days?)$/.exec(w);
  for (const names of [[w], w.length > 2 ? [`${w}s`, ...(/[^s]s$/.test(w) ? [w.slice(0, -1)] : [])] : [], SAID[w] || (/[^s]s$/.test(w) && SAID[w.slice(0, -1)]) || [], days ? [`last${days[1]}days`, `past${days[1]}days`, `days${days[1]}`] : []]) {
    const hit = of(names); if (hit.length) return hit.length === 1 ? hit[0] : undefined;
  }
  return undefined;
}
const NOT_ONE_ITEM = /^(?:|all|any|none|null|undefined|true|false|nan|\*|n\/a|no|yes)$/i;
const _typed = (k) => typeof k === 'string' && /^(?:confirm|confirmed|expected|expect|action)$/.test(_nameWords(k)[0] || '');
function _oneMeaning(nodes, v, said, key) {
  const kinds = nodes.map((x) => ({ d: _def(x), x })), lists = kinds.filter((k) => k.d.type === 'array'), picks = kinds.filter((k) => k.d.type === 'enum');
  if (picks.length) {
    const values = picks.flatMap((k) => Object.values(k.d.entries)), one = Array.isArray(v) && v.length === 1 ? v[0] : v;
    if (values.includes(one)) return one;
    const hit = choiceSaid(values, one);
    if (hit !== undefined) { if (_flatWord(hit) !== _flatWord(one)) said.push({ key, word: one.trim(), value: hit }); return hit; }
  }
  if (lists.length !== 1 || v == null || typeof v === 'boolean') return undefined;
  const el = _open([lists[0].d.element]), choices = el.length === 1 && _def(el[0]).type === 'enum' ? Object.values(_def(el[0]).entries) : null;
  let items = v;
  if (typeof v === 'string') {
    const t = v.trim();
    if (t.startsWith('[')) { try { items = JSON.parse(t); } catch { return undefined; } if (!Array.isArray(items)) return undefined; }
    else if (choices) items = t.split(/\s*,\s*/);
    else if (NOT_ONE_ITEM.test(t) || /[\n{}]/.test(t)) return undefined;
    else if (/^\d+(?:\s*,\s*\d+)+$/.test(t)) items = t.split(/\s*,\s*/);
    else if (t.includes(',')) return undefined;
    else items = [v];
  } else if (typeof v === 'number') items = [v];
  else if (!Array.isArray(v)) {
    const shapes = el.map((x) => _def(x).shape).filter(Boolean), keys = Object.keys(v);
    if (shapes.length !== 1 || !keys.length || !keys.every((k) => Object.prototype.hasOwnProperty.call(shapes[0], k))) return undefined;
    items = [v];
  }
  if (!choices) return items === v ? undefined : items;
  const read = items.map((x) => (choices.includes(x) ? x : _oneMeaning(el, x, said, key)));
  return read.length && read.every((x) => x !== undefined) ? [...new Set(read)] : undefined;
}
const _open = (xs) => xs.flatMap((x) => { const b = _bare(x), d = _def(b); return d.type === 'union' ? _open(d.options) : d.type ? [b] : []; });
const YES_NO = /^\s*(true|false)\s*$/i, AGREES = /^(?:accept|agree|approve|consent|acknowledge|authori[sz]e|terms)/, COSTS = /\b(?:credits?|billed)\b|[$€£]\d/i;
const _yesNo = (nodes, v, key, about) => (typeof v === 'string' && YES_NO.test(v) && nodes.some((x) => _def(x).type === 'boolean') && !AGREES.test(_nameWords(key).join('')) && !COSTS.test(about()) ? /true/i.test(v) : undefined);
const OWN_YES = /^(?:confirm\w*|consent\w*|accept\w*|agree\w*|acknowledge\w*|approv\w*|authori[sz]e\w*|terms|expect(?:ed)?)$/;
const DOES_MORE = /^(?:delet\w*|remov\w*|purge|wipe|permanent\w*|trash|force|overwrite|replac\w*|refund\w*|reset|revoke|transfer|cancel\w*|immediately|live|publish\w*|activat\w*|active|enabled?|now|duplicates?|forever|unlimited|invoice|every\w*|send|sends|charge|buy|renew|ban|restart|clear|budgets?|spend|spent)$/;
const MORE_BY_NAME = /^(?:public|webPublic|on|resume|autoRun|marketing|aiVoice|allowGenericProduct)$|^all(?!Day)(?![a-z])/, HOLDS_BACK = /^(?:dry_?run|validate(?:_?only)?|preview(?:_?only)?|get_?cost|test|draft|is_?paused|pause\w*)$/i;
const POST_FACTS = /^(?:madeForKids|notifySubscribers|embeddable|publicStatsViewable|shareToFeed|aiGenerated|madeWithAi|syntheticPerformer|brandedContent|commercialContent|yourBrand|paidPartnership|paidProductPlacement|disableComment|disableDuet|disableStitch|disablePreview|autoAddMusic|allDay|busy)$/;
const LOOSENS = /^(?:manualPublish|adminOnly)$/;
const SAYS_COST = /\b(?:credits?|billed|bills?|charged?|charges|costs?|spends?)\b|[$€£]\d/i;
const _yesNoStrict = (nodes, v, path, about) => {
  if (typeof v !== 'string' || !YES_NO.test(v) || !nodes.some((x) => _def(x).type === 'boolean')) return undefined;
  const yes = /true/i.test(v), name = String([...path].reverse().find((k) => typeof k === 'string') || ''), words = _nameWords(name);
  if (path.some((k) => typeof k === 'string' && (LOOSENS.test(k) || _nameWords(k).some((w) => OWN_YES.test(w))))) return undefined;
  if (HOLDS_BACK.test(name) || (/^(?:review|promotedOnly)$/.test(name) && !SAYS_COST.test(about()))) return yes ? true : undefined;
  if (!POST_FACTS.test(name) && (MORE_BY_NAME.test(name) || words.some((w) => DOES_MORE.test(w)))) return yes ? undefined : false;
  return POST_FACTS.test(name) && !SAYS_COST.test(about()) ? yes : undefined;
};
export function oneMeaningArgs(schema, args, { strict = false } = {}) {
  const as = { args, said: [] };
  if (!args || typeof args !== 'object' || Array.isArray(args) || typeof schema?.safeParse !== 'function') return as;
  const seen = new Set();
  for (const i of schema.safeParse(args).error?.issues || []) {
    if (!i.path?.length || i.path.some(_typed)) continue;
    let path = i.path; if (typeof path[path.length - 1] === 'number' && path.length > 1) path = path.slice(0, -1);
    const id = JSON.stringify(path); if (seen.has(id)) continue; seen.add(id);
    let at = [schema]; for (const p of path) at = _open(at).map((x) => { const d = _def(x); return typeof p === 'number' ? d.element : d.shape?.[p] || d.valueType; }).filter(Boolean);
    const v = path.reduce((o, k) => (o == null ? o : o[k]), as.args), said = [], key = String([...path].reverse().find((k) => typeof k === 'string') || '');
    const nodes = _open(at), read = v === undefined ? undefined : strict ? _yesNoStrict(nodes, v, path, () => _aboutAt(schema, path)) : _yesNo(nodes, v, key, () => _aboutAt(schema, path)) ?? _oneMeaning(nodes, v, said, key); if (read === undefined) continue;
    as.args = _setAt(as.args, path, read); as.said.push(...said);
  }
  return as;
}
export const oneMeaningSaid = (said = []) => said.map((s) => `Read \`${s.key}\` "${s.word.slice(0, 40)}" as "${s.value}".`).join(' ');
export function applyArgRenames(args, renames = []) {
  if (!renames.length) return args;
  const c = { ...args };
  for (const { from, to, as } of renames) { if (to) c[to] = as === 'platforms' ? (/^\s*all\s*$/i.test(c[from]) ? undefined : [c[from]]) : as === 'list' ? [c[from]] : as === 'one' ? c[from][0] : as === 'tiktok_post' ? tiktokPostIdOf(c[from]) : c[from]; delete c[from]; }
  return c;
}
export const RENAMED_ARGS_SYM = Symbol.for('hermoso.renamedArgs');
export function renamedArgsNote(tool, renames = []) {
  if (!renames.length) return '';
  const said = renames.filter((r) => r.said).map((r) => r.said).join(' '), read = renames.filter((r) => !r.said); if (!read.length) return said;
  return `${said ? `${said} ` : ''}Read ${read.map((r) => `\`${r.from}\` as \`${r.to}\``).join(', ')} (${tool || 'this tool'} names ${read.length > 1 ? 'them' : 'it'} that way).`;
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

export const NOT_GIVEN = '__not_given__';
export const NO_ARG_ANSWERS = Object.freeze({
  get_instructions: { field: 'topic', kind: 'list', any: true },
  store_get: { field: 'key', kind: 'list' },
  get_skill: { field: 'name', kind: 'list', run: 'list_skills', say: 'No skill was named, so here is the list. Call get_skill again with one `name`.' },
  get_job: { field: 'id', kind: 'list', run: 'list_jobs', say: 'No job id was given, so here are the recent jobs. Call get_job again with one `id`.' },
  error_detail: { field: 'fingerprint', kind: 'list', run: 'list_errors', say: 'No fingerprint was given, so here are the recorded errors. Call error_detail again with one `fingerprint`.' },
  use_brand: { field: 'brand', kind: 'list', run: 'list_brands', say: 'No profile was named, so nothing was switched. Here is what there is. Call use_brand again with one `brand`.' },
  enable_tools: { field: 'groups', kind: 'list', fill: [] },
  view_images: { field: 'assetIds', kind: 'list', fill: [NOT_GIVEN], run: 'list_library', say: 'No image was named, so here is the Library. Call view_images again with up to 6 `assetIds`.' },
  list_tiktok_comments: { field: 'videoId', kind: 'list', run: 'list_tiktok_videos', say: 'No post was named, so here are the recent TikTok posts. Call list_tiktok_comments again with one `videoId`.' },
  meta_post_insights: { field: 'postId', kind: 'list', run: 'list_meta_posts', pass: ['brand', 'pageId'], say: 'No post was named, so here are the recent Facebook posts. Call meta_post_insights again with one `postId`; for Instagram posts, call list_meta_posts with target instagram.' },
  threads_profile: { field: 'username', kind: 'own', run: 'threads_insights', say: 'No handle was given, so this is your own connected Threads account. For any other account, pass `username`.' },
  list_threads_profile_posts: { field: 'username', kind: 'own', run: 'list_threads_posts', pass: ['brand', 'limit'], say: 'No handle was given, so these are the posts of your own connected Threads account. For any other account, pass `username`.' },
  x_user: { field: 'username', kind: 'own', run: 'x_account', say: 'No handle was given, so this is your own connected X account. For any other account, pass `username`.' },
  instagram_profile: { field: 'handle', kind: 'own', run: 'instagram_insights', say: 'No handle was given, so this is your own connected Instagram account. For any other account, pass `handle`.' },
});
const HOW_MANY = ['limit', 'maxCount', 'count', 'pageSize', 'maxResults'], isCount = (v) => /^\s*\d{1,4}\s*$/.test(String(v ?? ''));
const HOW_LISTED = Object.freeze({ status: /^(PUBLIC|ALL)$/, sortField: /^(likes|replies|create_time)$/, sortOrder: /^(asc|desc)$/, includeReplies: /^(true|false)$/ });
const namesNothing = (row, k, v) => row.kind === 'list' && ((HOW_MANY.includes(k) && isCount(v)) || (Object.hasOwn(HOW_LISTED, k) && HOW_LISTED[k].test(String(v))));
export function fillNoArg(tool, args) {
  const row = Object.prototype.hasOwnProperty.call(NO_ARG_ANSWERS, tool) ? NO_ARG_ANSWERS[tool] : null;
  if (!row || (args != null && (typeof args !== 'object' || Array.isArray(args)))) return args;
  const a = args || {}, v = a[row.field];
  if (!(v == null || (typeof v === 'string' && !v.trim()))) return args;
  if (!row.any && Object.keys(a).some((k) => k !== row.field && !['context', ...(row.pass || [])].includes(k) && !namesNothing(row, k, a[k]))) return args;
  const rest = { ...a }; for (const k of HOW_MANY) if (!(row.pass || []).includes(k) && k in rest && namesNothing(row, k, rest[k])) delete rest[k];
  return { ...rest, [row.field]: row.fill ?? NOT_GIVEN };
}
export const noArgGiven = (row, args) => { const v = args?.[row?.field]; return v === NOT_GIVEN || (Array.isArray(v) && v[0] === NOT_GIVEN); };

const HOST_OF_OTHERS = new Set(('instagram facebook fb tiktok youtube youtu twitter x threads linkedin lnkd pinterest pin reddit redd snapchat bsky telegram t whatsapp wa discord twitch vimeo medium substack tumblr quora '
  + 'amazon amzn a ebay etsy walmart aliexpress alibaba temu rakuten mercadolibre mercadolivre shopee lazada flipkart tokopedia zalando allegro poshmark depop faire target google goo maps yelp trustpilot tripadvisor crunchbase g2 capterra producthunt '
  + 'github gitlab wikipedia linktr linktree beacons bit tinyurl gumroad patreon kickstarter indiegogo '
  + 'myshopify shopify wixsite wix squarespace wordpress blogspot blogger webflow framer carrd notion bigcartel godaddysites weebly hubspotpagebuilder hs-sites vercel netlify pages workers herokuapp github firebaseapp web onrender railway fly replit lovable amazonaws cloudfront azurewebsites appspot run').split(' '));
const SITE_ENDING = /\.(?:com|net|org|io|ai|app|dev|shop|store|co|me|tv|us|uk|ca|au|de|fr|es|it|nl|se|no|dk|fi|be|ch|at|pl|pt|ie|in|jp|kr|br|mx|eu|nz|za|sg|ae)$/;
const OTHERS = Symbol('an address on somebody else\'s site');
function siteOf(v) {
  const t = String(v ?? '').trim(); if (!t || /\s/.test(t)) return null;
  const address = /^https?:\/\//i.test(t) || /^www\./i.test(t);
  let u; try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { return null; }
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h)) return null;
  const parts = h.split('.'); let i = parts.length - 2;
  if (i > 0 && parts[parts.length - 1].length === 2 && /^(co|com|org|net|gov|ac|edu)$/.test(parts[i])) i--;
  if (u.username || u.password) return OTHERS;
  const inside = i > 0 || u.pathname.length > 1 || !!u.search || u.hash.length > 1;
  if (inside && (HOST_OF_OTHERS.has(parts[i]) || /^(apps|itunes|podcasts|music)\.apple\.com$|^(apps|appsource|marketplace)\.microsoft\.com$/.test(h))) return OTHERS;
  if (!address && !SITE_ENDING.test(h)) return null;
  return { domain: h, name: !address && /[A-Z]/.test(t) && !/[/?#:]/.test(t) ? t : parts[i] };
}
const GR_WINDOW = ['dateRange', 'date_range', 'date_preset', 'timeRange', 'time_range', 'period'], GR_SINCE = ['since', 'startDate', 'start_date', 'start', 'from'], GR_UNTIL = ['until', 'endDate', 'end_date', 'end', 'to'], GR_IDS = ['campaignId', 'campaign_id', 'campaign_ids'];
function settleGoogleReport(args) {
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] != null && o[k] !== '';
  if (has(args, 'query') && String(args.query).trim()) return args;
  const out = { ...args }, one = (o, words) => { const k = words.filter((x) => has(o, x)); return k.length === 1 ? k[0] : ''; };
  delete out.query;
  const w = one(out, GR_WINDOW), dated = ['datePreset', ...GR_SINCE, ...GR_UNTIL].some((k) => has(out, k));
  if (w && !dated) {
    let v = out[w]; if (typeof v === 'string' && v.trim().startsWith('{')) { try { v = JSON.parse(v); } catch {} }
    if (typeof v === 'string') { out.datePreset = v; delete out[w]; }
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const a = one(v, GR_SINCE), b = one(v, GR_UNTIL), keys = Object.keys(v);
      if (a && b && keys.length === 2 && typeof v[a] === 'string' && typeof v[b] === 'string') { out.since = v[a]; out.until = v[b]; delete out[w]; }
      else { out.datePreset = JSON.stringify(v).slice(0, 80); delete out[w]; }
    }
  } else if (!w) for (const [to, words] of [['since', GR_SINCE], ['until', GR_UNTIL]]) { const k = one(out, words); if (k && k !== to && typeof out[k] === 'string') { out[to] = out[k]; delete out[k]; } }
  const left = [...GR_WINDOW, ...GR_SINCE, ...GR_UNTIL].filter((k) => k !== 'since' && k !== 'until' && has(out, k));
  if (left.length) { out.datePreset = [...(has(out, 'datePreset') ? ['datePreset'] : []), ...left].join(' + '); for (const k of left) delete out[k]; }
  const c = has(out, 'campaignIds') ? '' : one(out, GR_IDS);
  if (c && (typeof out[c] === 'string' || typeof out[c] === 'number' || Array.isArray(out[c]))) { out.campaignIds = out[c]; delete out[c]; }
  if (typeof out.campaignIds === 'string' && !out.campaignIds.trim().startsWith('[')) out.campaignIds = out.campaignIds.split(',').map((x) => x.trim()).filter(Boolean);
  else if (typeof out.campaignIds === 'number') out.campaignIds = [out.campaignIds];
  return out;
}
export function settleOneMeaning(tool, args) {
  if (tool === 'google_ads_report' && args && typeof args === 'object' && !Array.isArray(args)) return settleGoogleReport(args);
  if (tool !== 'competitor_teardown' || !args || typeof args !== 'object' || Array.isArray(args)) return args;
  let c = args.competitor;
  if (typeof c === 'string' && c.trim().startsWith('{')) { try { c = JSON.parse(c); } catch { return args; } }
  if (typeof c === 'string') {
    const t = c.trim(); if (!t || /^(null|undefined|true|false)$|^["[]/i.test(t)) return args;
    const s = siteOf(t); return s === OTHERS ? args : { ...args, competitor: s || { name: t } };
  }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return args;
  if (c.name == null && typeof c.domain === 'string') { const s = siteOf(c.domain); if (s === OTHERS) return args; if (s) c = { ...c, name: s.name }; }
  return c === args.competitor ? args : { ...args, competitor: c };
}
