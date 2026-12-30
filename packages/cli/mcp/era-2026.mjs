import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { callArgsKey } from './arg-guard.mjs';

export const MODERN_VERSION = '2026-07-28';
export const MODERN_VERSIONS = Object.freeze([MODERN_VERSION]);
export const SUPPORTED_VERSIONS = Object.freeze([MODERN_VERSION, '2025-11-25']);
export const META_VERSION = 'io.modelcontextprotocol/protocolVersion';
export const META_CAPS = 'io.modelcontextprotocol/clientCapabilities';
export const META_CLIENT = 'io.modelcontextprotocol/clientInfo';
export const META_SERVER = 'io.modelcontextprotocol/serverInfo';
export const META_SUB = 'io.modelcontextprotocol/subscriptionId';
export const EXT_SKILLS = 'io.modelcontextprotocol/skills';
export const EXT_TASKS = 'io.modelcontextprotocol/tasks';
export const ERR = Object.freeze({ HEADER_MISMATCH: -32020, MISSING_CAPABILITY: -32021, UNSUPPORTED_VERSION: -32022, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INVALID_REQUEST: -32600, INTERNAL: -32603 });

export function eraConfig(env = process.env) {
  const raw = String(env.MCP_ERA_2026 ?? '').trim().toLowerCase();
  const mode = ['1', 'on', 'all', 'true'].includes(raw) ? 'all' : raw === 'hosts' ? 'hosts' : raw === 'optin' ? 'optin' : 'off';
  let hosts = null;
  if (mode === 'hosts' && env.MCP_ERA_2026_HOSTS) { try { hosts = new RegExp(String(env.MCP_ERA_2026_HOSTS), 'i'); } catch { hosts = null; } }
  return { mode, on: mode !== 'off', hosts };
}
const eraAsk = (req) => String(req?.query?.era ?? req?.headers?.['x-hermoso-mcp-era'] ?? '').trim().toLowerCase();
export const eraOptedOut = (req) => eraAsk(req) === 'legacy';
export function eraAllowed(cfg, req, clientName = '') {
  if (!cfg || !cfg.on) return false;
  const ask = eraAsk(req);
  if (ask === 'legacy') return false;
  if (ask === MODERN_VERSION || ask === '2026') return true;
  if (cfg.mode === 'all') return true;
  if (cfg.mode === 'hosts' && cfg.hosts) return cfg.hosts.test(String(req?.headers?.['user-agent'] || '')) || cfg.hosts.test(String(clientName || ''));
  return false;
}

const metaOf = (msg) => (msg && msg.params && typeof msg.params === 'object' && msg.params._meta && typeof msg.params._meta === 'object' ? msg.params._meta : null);
export const isModernVersion = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= MODERN_VERSION;
export function classifyModern(req) {
  const hv = String(req?.headers?.['mcp-protocol-version'] || '').trim();
  const body = req?.body;
  if (Array.isArray(body)) return isModernVersion(hv) ? { modern: true, batch: true } : null;
  if (!body || typeof body !== 'object' || typeof body.method !== 'string') return null;
  if (body.method === 'initialize') return null;
  const meta = metaOf(body);
  const mv = meta ? meta[META_VERSION] : undefined;
  if (!isModernVersion(hv) && !isModernVersion(mv)) return null;
  return { modern: true, batch: false, msg: body, meta: meta || {}, headerVersion: hv, metaVersion: typeof mv === 'string' ? mv : '' };
}
export function clientInfoOfMeta(meta) {
  const ci = meta && meta[META_CLIENT];
  return ci && typeof ci === 'object' ? { name: String(ci.name || '').slice(0, 64), version: String(ci.version || '').slice(0, 24) } : { name: '', version: '' };
}
export function clientCapsOfMeta(meta) {
  const c = meta && meta[META_CAPS];
  return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
}
export const declaresTasks = (caps) => !!(caps && caps.extensions && typeof caps.extensions === 'object' && caps.extensions[EXT_TASKS] && typeof caps.extensions[EXT_TASKS] === 'object');
export const declaresFormElicitation = (caps) => {
  const e = caps && caps.elicitation;
  if (!e || typeof e !== 'object') return false;
  return Object.keys(e).length === 0 || !!(e.form && typeof e.form === 'object');
};

export function decodeHeaderValue(v) {
  const s = String(v ?? '');
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(s);
  if (!m) return s;
  try { return Buffer.from(m[1], 'base64').toString('utf8'); } catch { return null; }
}
const NAME_SOURCE = { 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri', 'tasks/get': 'taskId', 'tasks/update': 'taskId', 'tasks/cancel': 'taskId' };
export function validateModernHeaders(req, c) {
  const msg = c.msg;
  const hv = c.headerVersion;
  if (!hv) return { status: 400, code: ERR.HEADER_MISMATCH, message: 'Header mismatch: the MCP-Protocol-Version header is required.' };
  if (!c.metaVersion) return { status: 400, code: ERR.HEADER_MISMATCH, message: `Header mismatch: MCP-Protocol-Version is '${hv}' but the request has no _meta["${META_VERSION}"].` };
  if (hv !== c.metaVersion) return { status: 400, code: ERR.HEADER_MISMATCH, message: `Header mismatch: MCP-Protocol-Version header value '${hv}' does not match body value '${c.metaVersion}'.` };
  if (!MODERN_VERSIONS.includes(c.metaVersion)) return { status: 400, code: ERR.UNSUPPORTED_VERSION, message: 'Unsupported protocol version', data: { supported: [...MODERN_VERSIONS], requested: c.metaVersion } };
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return null;
  const hm = req.headers['mcp-method'];
  if (hm === undefined) return { status: 400, code: ERR.HEADER_MISMATCH, message: 'Header mismatch: the Mcp-Method header is required.' };
  if (String(hm) !== msg.method) return { status: 400, code: ERR.HEADER_MISMATCH, message: `Header mismatch: Mcp-Method header value '${String(hm).slice(0, 60)}' does not match body value '${msg.method.slice(0, 60)}'.` };
  const field = NAME_SOURCE[msg.method];
  if (field) {
    const body = msg.params && typeof msg.params[field] === 'string' ? msg.params[field] : null;
    const raw = req.headers['mcp-name'];
    if (raw === undefined) return { status: 400, code: ERR.HEADER_MISMATCH, message: `Header mismatch: the Mcp-Name header is required for ${msg.method}.` };
    const hn = decodeHeaderValue(raw);
    if (hn === null || body === null || hn !== body) return { status: 400, code: ERR.HEADER_MISMATCH, message: `Header mismatch: Mcp-Name header value does not match body value${body === null ? ` (params.${field} is missing)` : ''}.` };
  }
  return null;
}

export const CACHEABLE = new Set(['server/discover', 'tools/list', 'prompts/list', 'resources/list', 'resources/read', 'resources/templates/list', 'skills/list', 'skills/get']);
export const MODERN_TTL_MS = Object.freeze({ 'server/discover': 300_000, 'tools/list': 60_000, 'prompts/list': 300_000, 'resources/list': 300_000, 'resources/templates/list': 300_000, 'resources/read': 300_000, 'skills/list': 300_000, 'skills/get': 300_000 });
export function modernResult(method, result, serverInfo, { cacheScope = 'private', ttlMs } = {}) {
  const r = result && typeof result === 'object' && !Array.isArray(result) ? { ...result } : {};
  if (typeof r.resultType !== 'string') r.resultType = 'complete';
  if (CACHEABLE.has(method)) {
    if (!Number.isFinite(r.ttlMs)) r.ttlMs = Number.isFinite(ttlMs) ? ttlMs : (MODERN_TTL_MS[method] ?? 0);
    if (r.cacheScope !== 'public' && r.cacheScope !== 'private') r.cacheScope = cacheScope;
  }
  r._meta = { ...(r._meta && typeof r._meta === 'object' ? r._meta : {}), [META_SERVER]: serverInfo };
  return r;
}
export function modernCapabilities(legacyCaps = {}) {
  const c = {};
  if (legacyCaps.tools) c.tools = { listChanged: false };
  if (legacyCaps.resources) c.resources = {};
  if (legacyCaps.prompts) c.prompts = { listChanged: false };
  if (legacyCaps.completions) c.completions = {};
  c.resources ||= {};
  c.extensions = { [EXT_SKILLS]: {}, [EXT_TASKS]: {} };
  return c;
}

let _key = null;
let _secret = null;
export function setStateSecret(s) { _secret = String(s || ''); _key = null; }
function stateKey() {
  if (_key) return _key;
  const base = _secret || process.env.MCP_STATE_SECRET || '';
  _key = createHmac('sha256', base || randomBytes(32)).update('hermoso-mcp-era-2026-state').digest();
  return _key;
}
export function _resetStateKeyForTests() { _key = null; _secret = null; }
const b64u = (buf) => Buffer.from(buf).toString('base64url');
function sign(prefix, obj) {
  const body = b64u(JSON.stringify(obj));
  const sig = b64u(createHmac('sha256', stateKey()).update(prefix + '.' + body).digest()).slice(0, 32);
  return `${prefix}.${body}.${sig}`;
}
function verify(prefix, token) {
  const s = String(token || '');
  const parts = s.split('.');
  if (parts.length !== 3 || parts[0] !== prefix) return null;
  const want = b64u(createHmac('sha256', stateKey()).update(prefix + '.' + parts[1]).digest()).slice(0, 32);
  const a = Buffer.from(parts[2]); const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
}
export const principalOf = (user) => createHash('sha256').update('acct:' + String(user?.accountId ?? '') + '|user:' + String(user?.userId ?? '')).digest('hex').slice(0, 24);
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
export const argsDigest = (name, args) => createHash('sha256').update(String(name) + '\n' + canon(stripConfirm(name, args))).digest('hex').slice(0, 32);

export const CONFIRM_KEY = 'hermoso_confirm';
export const CONFIRM_STATE_TTL_MS = 10 * 60_000;
const SECRET_FIELD_RE = /pass(word|code|phrase)?|secret|token|api[-_ ]?key|\bkey\b|credential|cvc|cvv|card[-_ ]?number|\bpin\b|otp|2fa|private/i;
export const SECRET_TOOL_RE = /^(connect_connector|set_connector_key|.*_(api_key|secret|token|password|credentials?))$/;
export function assertNoSecretFields(requestedSchema) {
  const props = requestedSchema && requestedSchema.properties && typeof requestedSchema.properties === 'object' ? requestedSchema.properties : {};
  for (const [k, def] of Object.entries(props)) {
    const t = def && def.type;
    if (!(t === 'boolean' || (t === 'string' && (Array.isArray(def.enum) || Array.isArray(def.oneOf))))) throw new Error(`elicitation form field "${k}" must be a boolean or an enum (form mode never collects free text here)`);
    if (SECRET_FIELD_RE.test(k) || SECRET_FIELD_RE.test(String(def.title || '')) || SECRET_FIELD_RE.test(String(def.description || ''))) throw new Error(`elicitation form field "${k}" looks like a credential; form mode MUST NOT request sensitive information`);
  }
  return true;
}
const MAX_MESSAGE = 6000;
export function confirmForm(toolName, message) {
  const requestedSchema = {
    type: 'object',
    properties: { confirm: { type: 'boolean', title: 'Yes, go ahead', description: 'Do exactly what is described above.', default: false } },
  };
  assertNoSecretFields(requestedSchema);
  const text = String(message || '').trim() || `Run ${toolName}?`;
  return { method: 'elicitation/create', params: { mode: 'form', message: text.length > MAX_MESSAGE ? text.slice(0, MAX_MESSAGE - 1) + '…' : text, requestedSchema } };
}
export function mintConfirmState({ user, name, args, now = Date.now() }) {
  return sign('rs1', { p: principalOf(user), m: 'tools/call', n: String(name), d: argsDigest(name, args), e: now + CONFIRM_STATE_TTL_MS, k: b64u(randomBytes(12)) });
}
export function checkConfirmState(state, { user, name, args, now = Date.now() }) {
  const s = verify('rs1', state);
  if (!s) return { ok: false, why: 'unverifiable' };
  if (s.p !== principalOf(user)) return { ok: false, why: 'principal' };
  if (!(Number(s.e) > now)) return { ok: false, why: 'expired' };
  if (s.m !== 'tools/call' || s.n !== String(name)) return { ok: false, why: 'request' };
  if (s.d !== argsDigest(name, args)) return { ok: false, why: 'arguments' };
  return { ok: true, nonce: String(s.k || '') };
}
export function makeNonceLedger({ max = 10_000 } = {}) {
  const used = new Map();
  return {
    consume(nonce, now = Date.now()) {
      for (const [k, exp] of used) { if (exp <= now) used.delete(k); else break; }
      if (!nonce || used.has(nonce)) return false;
      used.set(nonce, now + CONFIRM_STATE_TTL_MS);
      while (used.size > max) used.delete(used.keys().next().value);
      return true;
    },
    size: () => used.size,
  };
}
const PROSE_CONFIRM_RE = /\bcall (?:it |this |me )?again with confirm\s*:\s*true\b|\bthen call again with\b[^.\n]*\bconfirm\s*:\s*true\b/i;
export function needsConfirmOf(result) {
  if (!result || result.isError) return false;
  const sc = result.structuredContent;
  if (sc && typeof sc === 'object' && !Array.isArray(sc) && sc.needsConfirm === true) return true;
  return PROSE_CONFIRM_RE.test(resultText(result));
}
export const needsMoreThanAYes = (result) => /\bconfirm[A-Z][A-Za-z]+\b/.test(resultText(result) + ' ' + JSON.stringify(result?.structuredContent ?? ''));
export const resultText = (result) => (Array.isArray(result?.content) ? result.content.filter((c) => c && c.type === 'text').map((c) => String(c.text || '')).join('\n') : '');
const MODEL_CONFIRM_SENTENCE_RE = /[^.!?\n]*\b(?:confirm\s*:\s*true|confirm=true|"confirm"\s*:\s*true|only on (?:a|their) yes|ask the user (?:first|before)|get (?:an explicit|the user'?s?) yes)\b[^.!?\n]*[.!?]?/gi;
const QUOTE_ROWS_RE = /\n?quote(?:\.[\w.]+)? \((?:first \d+ of )?\d+\):\n(?:(?!\S[^\n]* \((?:first \d+ of )?\d+\):$)[^\n]*(?:\n|$))*/gm;
export function confirmMessageOf(result) {
  const sc = result && result.structuredContent && typeof result.structuredContent === 'object' ? result.structuredContent : {};
  const src = [sc.summary, sc.note, resultText(result)].find((v) => typeof v === 'string' && v.trim()) || '';
  const out = src.replace(QUOTE_ROWS_RE, '\n').replace(/^\s*⚠\s*/u, '').replace(MODEL_CONFIRM_SENTENCE_RE, '').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return out || src.trim();
}
export function withConfirm(name, args) {
  const a = args && typeof args === 'object' ? { ...args } : {};
  if (name === 'call_tool') { const k = callArgsKey(name, a); a[k] = { ...(a[k] && typeof a[k] === 'object' ? a[k] : {}), confirm: true }; return a; }
  a.confirm = true; return a;
}
export function stripConfirm(name, args) {
  const a = args && typeof args === 'object' ? { ...args } : {};
  const k = callArgsKey(name, a);
  if (name === 'call_tool' && a[k] && typeof a[k] === 'object') { const inner = { ...a[k] }; delete inner.confirm; a[k] = inner; return a; }
  delete a.confirm; return a;
}
const innerToolName = (name, args) => (name === 'call_tool' ? String(args?.name || '') : String(name || ''));
export const elicitableTool = (name, args) => !SECRET_TOOL_RE.test(innerToolName(name, args));
export function inputRequiredResult({ toolName, message, state }) {
  return { resultType: 'input_required', inputRequests: { [CONFIRM_KEY]: confirmForm(toolName, message) }, requestState: state };
}
export function confirmAnswer(inputResponses) {
  const r = inputResponses && typeof inputResponses === 'object' ? inputResponses[CONFIRM_KEY] : null;
  if (!r || typeof r !== 'object') return null;
  if (r.action === 'accept') return r.content?.confirm === true || r.content?.confirm === 'true' ? 'accepted' : 'unticked';
  if (r.action === 'decline') return 'declined';
  if (r.action === 'cancel') return 'dismissed';
  return null;
}
export function notConfirmedResult(name, answer) {
  if (answer === 'dismissed') return { content: [{ type: 'text', text: `The confirmation form was closed without an answer (some hosts cannot show forms, for example a headless run), so ${name} did not run and nothing was changed or charged. If the user has already said yes to exactly this in the conversation, call ${name} again with confirm:true; otherwise ask them first.` }], structuredContent: { declined: false, dismissed: true, ran: false } };
  if (answer === 'unticked') return { content: [{ type: 'text', text: `The form came back without "Yes, go ahead" ticked, so ${name} did not run. Nothing was changed and nothing was charged. Ask the user whether they meant yes; if so, call ${name} again without confirm and they can tick the box.` }], structuredContent: { declined: true, unticked: true, ran: false } };
  return { content: [{ type: 'text', text: `The user said no, so ${name} did not run. Nothing was changed and nothing was charged.` }], structuredContent: { declined: true, ran: false } };
}

export const isDirPreview = (result) => !!(result && !result.isError && result.structuredContent && result.structuredContent.confirmation
  && result.structuredContent.confirmation.status === 'preview' && typeof result.structuredContent.confirmation.code === 'string' && result.structuredContent.confirmation.code);
export function dirPreviewText(result, code) {
  const paras = resultText(result).split(/\n{2,}/).filter((p) => !/^\s*PREVIEW ONLY\b/.test(p) && !/^\s*Confirmation code:/.test(p) && !/^\s*The confirmation form could not be shown\b/.test(p));
  const t = paras.join('\n\n').trim();
  return code ? t.split(String(code)).join('(code withheld)') : t;
}
export const confirmStateNonce = (state) => { const s = verify('rs1', state); return s ? String(s.k || '') : ''; };
export function withDirCode(name, args, arg, code) {
  const a = args && typeof args === 'object' ? { ...args } : {};
  if (name === 'call_tool') { const k = callArgsKey(name, a); a[k] = { ...(a[k] && typeof a[k] === 'object' ? a[k] : {}), [arg]: code }; return a; }
  a[arg] = code; return a;
}
export function dirNotDoneResult(dir, answer) {
  const how = answer === 'dismissed' ? 'cancelled' : answer === 'unticked' ? 'did not tick "Yes, go ahead"' : 'declined';
  return {
    content: [{ type: 'text', text: `Not done: the user ${how} on the confirmation form. Nothing was published, sent or changed.\n\n${dir.text}` }],
    structuredContent: { confirmation: { status: 'declined', via: 'elicitation', action: dir.action, destinations: dir.destinations } },
  };
}

export const TASK_POLL_MS = 5000;
export const TASK_TTL_MS = 24 * 3600_000;
const JOB_ID_RE = /\bjob_[A-Za-z0-9]{6,40}\b/g;
export function pendingJobIdsOf(result) {
  if (!result || result.isError) return [];
  const sc = result.structuredContent && typeof result.structuredContent === 'object' ? result.structuredContent : {};
  const ids = new Set();
  if (sc.stillRendering === true) {
    if (typeof sc.jobId === 'string') ids.add(sc.jobId);
    if (Array.isArray(sc.jobIds)) for (const j of sc.jobIds) if (typeof j === 'string') ids.add(j);
  }
  if (!ids.size) {
    const t = resultText(result);
    if (/\bget_job\b/.test(t) && /still rendering|rendering;|is rendering|queued as job/i.test(t)) for (const m of t.match(JOB_ID_RE) || []) ids.add(m);
  }
  return [...ids].filter((id) => /^job_[A-Za-z0-9]{6,40}$/.test(id)).slice(0, 8);
}
export const taskJobIdsFor = (caps, result) => (declaresTasks(caps) ? pendingJobIdsOf(result) : []);
export function mintTaskId({ user, tool, jobIds, client = '', now = Date.now() }) {
  return sign('ht1', { p: principalOf(user), t: String(tool || ''), j: jobIds, c: now, ...(client ? { n: String(client).slice(0, 64) } : {}) });
}
export const isOurTicket = (taskId) => { const s = verify('ht1', taskId); return !!s && Array.isArray(s.j) && s.j.length > 0; };
export function readTaskId(taskId, user) {
  const s = verify('ht1', taskId);
  if (!s || !Array.isArray(s.j) || !s.j.length) return null;
  if (s.p !== principalOf(user)) return null;
  return { tool: String(s.t || ''), jobIds: s.j.map(String), createdAt: Number(s.c) || Date.now(), client: typeof s.n === 'string' ? s.n : '' };
}
const iso = (ms) => new Date(Number(ms) || Date.now()).toISOString();
const CANCELLED_RE = /^Cancelled\b/i;
export function taskStatusOf(jobs) {
  if (jobs.some((j) => j === undefined)) return { status: 'working', message: 'The render could not be read just now; poll again.' };
  if (jobs.some((j) => j === null)) return { status: 'failed', missing: true };
  const live = jobs.filter((j) => j.status === 'queued' || j.status === 'running');
  if (live.length) {
    if (live.length === 1 && live[0].timing?.say) return { status: 'working', message: `${live[0].timing.say}${live[0].timing.percent ? ` ${live[0].timing.percent}%.` : ''}` };
    const p = Math.round((live.reduce((s, j) => s + (Number(j.progress) || 0), 0) / live.length) * 100);
    const stage = live.map((j) => j.stage).find(Boolean);
    return { status: 'working', message: `${live.some((j) => j.status === 'running') ? 'Rendering' : 'Queued'}${p ? ` (${p}%)` : ''}${stage ? `: ${String(stage).slice(0, 120)}` : ''}.` };
  }
  if (jobs.every((j) => j.status === 'error' && CANCELLED_RE.test(String(j.error || '')))) return { status: 'cancelled', message: String(jobs[0].error || 'Cancelled.') };
  return { status: 'completed', message: jobs.some((j) => j.status === 'error') ? 'Finished with an error.' : 'Done.' };
}
export function taskObject({ taskId, createdAt, jobs, status, message }) {
  const upd = Math.max(Number(createdAt) || 0, ...jobs.filter(Boolean).map((j) => Number(j.updatedAt) || 0));
  return { taskId, status, ...(message ? { statusMessage: message } : {}), createdAt: iso(createdAt), lastUpdatedAt: iso(upd || createdAt), ttlMs: TASK_TTL_MS, pollIntervalMs: TASK_POLL_MS };
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
function skillRoots() {
  const server = path.join(HERE, '..', 'cli');
  const base = existsSync(path.join(server, 'package.json')) ? server : path.join(HERE, '..');
  return { cli: path.join(base, 'skills'), plugin: path.join(base, 'directory-plugin', 'skills'), mcpOnly: path.join(base, 'mcp-skills'), curated: path.join(base, 'directory-plugins') };
}
export const CURATED_SKILL_DIRS = Object.freeze({ 'directory-research': 'ad-research', 'directory-scheduler': 'social-scheduler', 'directory-scheduler-plugin': 'social-scheduler', 'directory-reports': 'ads-reporting', 'directory-creators': 'creator-campaigns', 'directory-launch': 'launch-your-business', 'directory-ads-manager': 'ads-manager', 'directory-seo': 'seo-ai-search' });
export const CURATED_SKILL_EXTRA = Object.freeze({ 'directory-scheduler': Object.freeze(['inbox-replies']) });
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function parseFrontmatter(text) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  if (!src.startsWith('---\n')) return null;
  const end = src.indexOf('\n---', 4);
  if (end < 0) return null;
  const lines = src.slice(4, end).split('\n');
  const fm = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const m = /^([A-Za-z0-9_-]+):(?:\s(.*))?$/.exec(line);
    if (!m) return null;
    const key = m[1]; let v = (m[2] ?? '').trim();
    if (/^[>|][-+]?$/.test(v)) {
      const folded = v[0] === '>'; const chomp = v[1] || '';
      const block = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) block.push(lines[++i]);
      while (block.length && !block[block.length - 1].trim()) block.pop();
      const ind = Math.min(...block.filter((l) => l.trim()).map((l) => /^(\s*)/.exec(l)[1].length));
      const body = block.map((l) => (l.trim() ? l.slice(ind) : ''));
      let out = folded ? body.reduce((acc, l, idx) => (idx === 0 ? l : l === '' ? acc + '\n' : (body[idx - 1] === '' ? acc + l : acc + ' ' + l)), '') : body.join('\n');
      if (chomp !== '-') out += '\n';
      fm[key] = out;
    } else if (v === '') {
      return null;
    } else if (v.startsWith('"')) {
      if (!v.endsWith('"') || v.length < 2) return null;
      try { fm[key] = JSON.parse(v); } catch { return null; }
    } else if (v.startsWith("'")) {
      if (!v.endsWith("'") || v.length < 2) return null;
      fm[key] = v.slice(1, -1).replace(/''/g, "'");
    } else if (/^[[{&*!|>%@`]/.test(v)) {
      return null;
    } else {
      v = v.replace(/\s+#.*$/, '');
      fm[key] = v === 'true' ? true : v === 'false' ? false : (v === 'null' || v === '~') ? null : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
    }
  }
  return fm;
}
export function toolRefsOf(text) {
  return [...new Set((String(text || '').match(/`([a-z][a-z0-9]*(?:_[a-z0-9]+)+)`/g) || []).map((s) => s.slice(1, -1)))];
}
function walkFiles(dir, rel = '') {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name.startsWith('.')) continue;
    const p = path.join(dir, ent.name); const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...walkFiles(p, r)); else if (ent.isFile()) out.push({ abs: p, rel: r });
  }
  return out;
}
const MIME = { md: 'text/markdown', txt: 'text/plain', json: 'application/json', py: 'text/x-python', js: 'text/javascript', mjs: 'text/javascript', sh: 'text/x-shellscript', yaml: 'application/yaml', yml: 'application/yaml', csv: 'text/csv', html: 'text/html', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml' };
const mimeOf = (rel) => MIME[String(rel).split('.').pop().toLowerCase()] || 'application/octet-stream';
const TEXTUAL = /^(text\/|application\/(json|yaml)|image\/svg)/;
const SKILL_LIMIT_FILES = 512, SKILL_LIMIT_BYTES = 16 * 1024 * 1024;
export function loadSkillDir(dir) {
  try {
    const name = path.basename(dir);
    if (!NAME_RE.test(name) || !existsSync(path.join(dir, 'SKILL.md'))) return null;
    const md = readFileSync(path.join(dir, 'SKILL.md'));
    const fm = parseFrontmatter(md.toString('utf8'));
    if (!fm || fm.name !== name || typeof fm.description !== 'string' || !fm.description.trim()) return null;
    const files = new Map(); const resources = []; let total = 0; let refsText = '';
    for (const f of walkFiles(dir)) {
      const bytes = readFileSync(f.abs);
      const uri = `skill://${name}/${f.rel}`;
      const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
      total += bytes.length;
      files.set(uri, { abs: f.abs, mimeType: mimeOf(f.rel), size: bytes.length, digest });
      resources.push({ uri, digest, size: bytes.length });
      if (/\.md$/i.test(f.rel)) refsText += '\n' + bytes.toString('utf8');
    }
    if (resources.length > SKILL_LIMIT_FILES || total > SKILL_LIMIT_BYTES) return null;
    const shell = /\bBash\b/.test(String(fm['allowed-tools'] || ''));
    return { name, uri: `skill://${name}/SKILL.md`, frontmatter: fm, resources, files, toolRefs: toolRefsOf(refsText), shell };
  } catch { return null; }
}
let _catalog = null;
export function skillCatalog({ roots = skillRoots(), fresh = false } = {}) {
  if (_catalog && !fresh) return _catalog;
  const load = (root) => { try { return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => loadSkillDir(path.join(root, d.name))).filter(Boolean); } catch { return []; } };
  const general = new Map();
  for (const s of load(roots.plugin)) general.set(s.name, s);
  const mcpOnly = new Map(roots.mcpOnly ? load(roots.mcpOnly).map((s) => [s.name, s]) : []);
  for (const s of mcpOnly.values()) if (!general.has(s.name)) general.set(s.name, s);
  for (const s of load(roots.cli)) if (!s.shell && !general.has(s.name)) general.set(s.name, s);
  const curated = {};
  for (const [tok, dir] of Object.entries(CURATED_SKILL_DIRS)) {
    curated[tok] = new Map(load(path.join(roots.curated, dir, 'skills')).map((s) => [s.name, s]));
    for (const n of CURATED_SKILL_EXTRA[tok] || []) if (mcpOnly.has(n) && !curated[tok].has(n)) curated[tok].set(n, mcpOnly.get(n));
  }
  _catalog = { general, curated };
  return _catalog;
}
export function skillsForConnection({ curatedToken = null, callable, known, catalog = skillCatalog() }) {
  const pool = curatedToken && catalog.curated[curatedToken] ? catalog.curated[curatedToken] : catalog.general;
  const out = [];
  for (const s of pool.values()) {
    const refs = s.toolRefs.filter((t) => !known || known.has(t));
    if (callable && refs.some((t) => !callable.has(t))) continue;
    out.push(s);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
export const skillEntry = (s) => ({ uri: s.uri, frontmatter: s.frontmatter, resources: s.resources });
export function readSkillFile(skills, uri) {
  for (const s of skills) {
    const f = s.files.get(uri);
    if (!f) continue;
    const bytes = readFileSync(f.abs);
    if (bytes.length !== f.size || 'sha256:' + createHash('sha256').update(bytes).digest('hex') !== f.digest) throw Object.assign(new Error('skill file changed since it was listed'), { code: ERR.INTERNAL });
    return TEXTUAL.test(f.mimeType) ? [{ uri, mimeType: f.mimeType, text: bytes.toString('utf8') }] : [{ uri, mimeType: f.mimeType, blob: bytes.toString('base64') }];
  }
  return null;
}
export const skillResourceRows = (skills) => skills.map((s) => ({ uri: s.uri, name: s.name, description: String(s.frontmatter.description || '').trim(), mimeType: 'text/markdown' }));
