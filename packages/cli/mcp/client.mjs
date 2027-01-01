import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { AsyncLocalStorage } from 'node:async_hooks';
import { keepReplyData } from './reply-names.mjs';
import { jobQuoteLegs } from './spend-guard.mjs';
import { envSetting } from './env-setting.mjs';
import { youtubeFileJobInput, youtubeRefusalText, YOUTUBE_TRANSCRIPT_HELPS_JOBS } from './youtube-file-source.mjs';

export const mcpCtx = new AsyncLocalStorage();
export const zoneOfCall = (body) => { for (const m of Array.isArray(body) ? body : [body]) { const z = m?.params?._meta?.['openai/userLocation']?.timezone; if (typeof z === 'string' && z.length <= 64) return z; } return ''; };

export const API_BASE = (envSetting('API_BASE') || 'https://app.hermoso.ai').replace(/\/+$/, '');
const TOKEN = envSetting('TOKEN') || '';
export const PROFILE = envSetting('PROFILE') || '';
export const OWNER = envSetting('OWNER') || '';
let _pin = null;
export const pinnedProfile = () => (_pin ? _pin.profile : (PROFILE === 'default' ? '' : PROFILE));
export const profileNamed = () => !_pin && !!PROFILE && PROFILE !== 'default' && process.env.HERMOSO_PROFILE_SAVED !== '1';
export const pinnedOwner = () => (_pin ? _pin.owner : OWNER);
const cliConfigFile = () => path.join(os.homedir(), '.hermoso', 'config.json');
export async function setPinnedProfile(profile, owner = '') {
  const prof = !profile || profile === 'default' ? '' : String(profile);
  if (mcpCtx.getStore()) return;
  _pin = { profile: prof, owner: owner ? String(owner) : '' };
  try {
    const f = cliConfigFile(); const cfg = JSON.parse(await readFile(f, 'utf8'));
    if (!cfg || typeof cfg !== 'object') return;
    cfg.profile = prof; if (_pin.owner) cfg.owner = _pin.owner; else delete cfg.owner;
    await writeFile(f, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  } catch {   }
}
export const ENV_PREFIX = 'HERMOSO';

export const toolCtx = new AsyncLocalStorage();

export const brandScope = new AsyncLocalStorage();
const scopedBrand = () => {
  const b = brandScope.getStore()?.brand || toolCtx.getStore()?.quoteBrand;
  return typeof b === 'string' && b.trim() ? b.trim() : '';
};
const brandWord = (p) => (/^\/api\/apple-ads\//.test(String(p || '')) ? 'brand' : 'brandId');
const scopedAccount = () => { const a = toolCtx.getStore()?.account; return typeof a === 'string' && a.trim() ? a.trim() : ''; };
const withAccountScope = (p) => {
  const a = scopedAccount();
  if (!a || /[?&]account=/.test(String(p))) return p;
  return `${p}${String(p).includes('?') ? '&' : '?'}account=${encodeURIComponent(a)}`;
};
export const withBrandScope = (p) => {
  const b = scopedBrand();
  const w = brandWord(p);
  if (!b || new RegExp(`[?&]${w}=`).test(String(p))) return withAccountScope(p);
  return withAccountScope(`${p}${String(p).includes('?') ? '&' : '?'}${w}=${encodeURIComponent(b)}`);
};

let _selfHeaders = null;
export function setSelfCallHeaders(h) { _selfHeaders = h && typeof h === 'object' && Object.keys(h).length ? { ...h } : null; }
function headers(extra = {}) {
  const ctx = mcpCtx.getStore();
  const prof = ctx ? (ctx.profile || '') : pinnedProfile();
  const own = ctx ? (ctx.owner || '') : pinnedOwner();
  const tool = toolCtx.getStore()?.tool || '';
  const h = { 'Content-Type': 'application/json', ...(prof ? { 'x-hermoso-user': prof } : {}), ...(own ? { 'x-hermoso-owner': own } : {}), ...(tool ? { 'x-hermoso-tool': tool } : {}), ...extra };
  if (ctx) h['x-hermoso-inproc'] = '1';
  { let z = ctx ? ctx.tz || '' : ''; if (!ctx) { try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { z = ''; } } if (/^[A-Za-z][A-Za-z0-9_+\-/]{1,62}$/.test(z)) h['x-hermoso-agent-tz'] = z; }
  if (ctx?.clientIp && /^[0-9a-fA-F.:]{3,64}$/.test(String(ctx.clientIp))) h['x-hermoso-client-ip'] = String(ctx.clientIp);
  if (ctx?.ua) h['x-hermoso-client-ua'] = String(ctx.ua).replace(/[^\x20-\x7e]/g, '').slice(0, 300);
  else h['x-hermoso-local'] = '1';
  if (ctx && /openai|chatgpt/i.test(String(ctx.client || ''))) h['x-hermoso-host'] = 'chatgpt';
  { const st = toolCtx.getStore(); if (st?.quoteOnly) h['x-hermoso-quote'] = '1'; if (st?.contextHeader) h['x-hermoso-context'] = st.contextHeader; if (st?.callId) h['x-hermoso-call'] = String(st.callId).slice(0, 64); }
  if (_selfHeaders) Object.assign(h, _selfHeaders);
  const tok = ctx ? (ctx.token || '') : TOKEN;
  if (tok) h.Authorization = `Bearer ${tok}`;
  return h;
}

export const CLI_PKG = 'hermoso@0.1.785';
export const SIGN_IN_HINT = `Not signed in. Run \`npx -y ${CLI_PKG} auth login\` (it opens a browser; on a machine with none, add --device for a link and a code), or set HERMOSO_TOKEN to an agent key (hmk_…) created at app.hermoso.ai on the API, MCP & CLI tab, under Terminal & API keys.`;
export const signedOut = () => !mcpCtx.getStore() && !TOKEN && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(API_BASE);
export function signInMessage(status, body, msg, isSignedOut = signedOut()) {
  if (Number(status) !== 401 || body?.connector || !isSignedOut) return msg;
  return /^sign in to continue\.?$/i.test(String(msg || '').trim()) ? SIGN_IN_HINT : `${msg} ${SIGN_IN_HINT}`;
}

export const QUOTE_STOP_MESSAGE = 'Price quote only: nothing ran and nothing was charged.';
export const quoteStopError = () => Object.assign(new Error(QUOTE_STOP_MESSAGE), { _quoteStop: true, status: 409, _viaApi: true });
function quoteStopFrom(status, body) {
  if (Number(status) !== 409 || body?.code !== 'quote_only') return;
  const st = toolCtx.getStore();
  if (st?.quoteOnly) for (const l of (Array.isArray(body?.quote?.legs) ? body.quote.legs : [])) (st.quoteLegs ||= []).push(l);
  throw quoteStopError();
}
export const FIXED_RESET_CODES = Object.freeze(['credit_limit', 'payment_attempts_limited', 'youtube_account_limit']);
export const FREE_READ_PATHS = /^\/api\/(?:store\/bootstrap|library|library\/trash|jobs\/[^/]+|schedule|schedule\/[^?]+|connectors|connectors\/providers|workspace|brands|brand\/current|settings|skills|credits)$/;
const CHARGED_READ_PATHS = /^\/api\/(?:x|social|research|video|sc|fb|google|inspire|inbox\/(?:search|stats))(?:\/|$)|\/ad-library(?:\/|$)/;
const askAgainFree = (p) => { const u = String(p || '').split('?')[0]; return FREE_READ_PATHS.test(u) || (toolCtx.getStore()?.freeTool === true && !CHARGED_READ_PATHS.test(u)); };
const MAY_HAVE_CHARGED = 'It may have used credits, and asking again may use them again.';
const markWrote = () => { const st = toolCtx.getStore(); if (st) st.wrote = true; };
const readChanged = () => (toolCtx.getStore()?.wrote ? 'An earlier step of this request was already accepted, so check what changed before running it again.' : 'It was a read, so nothing was changed.');
function answerLost(e, { read = false, free = false, status = 200 } = {}) {
  const cut = !(e instanceof SyntaxError) || /unexpected end|unterminated/i.test(String(e?.message || ''));
  const what = cut ? 'the connection dropped before the whole answer arrived' : 'the answer was not one Hermoso sends, so something between this machine and Hermoso may have replaced it';
  return Object.assign(new Error(read
    ? `Hermoso answered, but ${what}, so nothing can be shown. ${readChanged()}${free ? (toolCtx.getStore()?.wrote ? '' : ' Try again.') : ` ${MAY_HAVE_CHARGED}`}`
    : `Hermoso answered HTTP ${status}, but ${what}. The request itself was received and has most likely taken effect: check before sending it again, because sending it twice can duplicate it.`),
  { _answerLost: true, ...(cut ? { _cut: true, _transport: true, _viaApi: true } : {}) });
}
function emptyRead({ free = false, path = '' } = {}) {
  return Object.assign(new Error(`Hermoso answered that read with nothing in it${path ? ` (${path})` : ''}, so nothing can be shown. That does not mean there is nothing there. ${readChanged()}${free ? '' : ` ${MAY_HAVE_CHARGED}`}${toolCtx.getStore()?.wrote ? '' : ' Try again; if it keeps answering nothing, report_bug with this sentence.'}`), { _emptyRead: true });
}
async function unwrap(res, { read = false, free = false, path = '', nullMeans = false } = {}) {
  let body = null;
  if (!read && res.ok) markWrote();
  try { body = await res.json(); } catch (e) { if (read && isDeadline(e)) throw readDeadlineError(); if (res.ok && res.status !== 204 && res.status !== 205) throw answerLost(e, { read, free, status: res.status }); }
  if (!res.ok) {
    quoteStopFrom(res.status, body);
    const msg = signInMessage(res.status, body, (body && (body.error || body.message)) || `HTTP ${res.status}`);
    throw Object.assign(new Error(msg), { status: res.status, _viaApi: true, ...(res.status === 429 ? { retryAfter: Number(body?.retryAfter) || Number(res.headers?.get?.('retry-after')) || (FIXED_RESET_CODES.includes(String(body?.code || body?.remedy?.code || '')) ? 0 : 60) } : Number(body?.retryAfter) > 0 ? { retryAfter: Number(body.retryAfter) } : {}), ...(typeof body?.resetAt === 'string' && Number.isFinite(Date.parse(body.resetAt)) ? { resetAt: body.resetAt } : {}), ...(body?.final === true || body?.retryable === false ? { final: true } : {}), ...(body?.final === true ? { retryFinal: true } : {}), ...(body?.nothingRan === true ? { nothingRan: true } : {}), ...(body?.meta?.userOutOfCredits === true ? { outOfCredits: true } : {}), ...(body?.meta?.staticPlan && typeof body.meta.staticPlan === 'object' && Array.isArray(body.meta.staticPlan.plan) ? { staticPlan: body.meta.staticPlan } : {}), ...(typeof body?.code === 'string' ? { apiCode: body.code } : {}), ...(typeof body?.param === 'string' && /^[A-Za-z_][\w.[\]]{0,80}$/.test(body.param) ? { param: body.param } : {}), ...(body?.connector ? { connector: body.connector } : {}), ...(typeof body?.connectUrl === 'string' ? { connectUrl: body.connectUrl } : {}), ...(body?.meta?.videoChoice && typeof body.meta.videoChoice === 'object' ? { videoChoice: body.meta.videoChoice } : {}), ...(body?.metaAuthHold === true ? { metaAuthHold: true } : {}), ...(body?.meta?.cloneChoices?.other ? { otherPhoto: String(body.meta.cloneChoices.other) } : {}), ...(body?.meta?.shopifyOrigin === true ? { shopifyOrigin: true } : {}), ...(body?.meta?.rewardsSettled && typeof body.meta.rewardsSettled === 'object' ? { rewardsSettled: { credits: Number(body.meta.rewardsSettled.credits) || 0 } } : {}), ...(body?.meta?.welcomeClaim && typeof body.meta.welcomeClaim === 'object' && body.meta.welcomeClaim.url ? { welcomeClaim: { credits: Number(body.meta.welcomeClaim.credits) || 0, url: String(body.meta.welcomeClaim.url) } } : {}), ...(body?.remedy && typeof body.remedy === 'object' && typeof body.remedy.code === 'string' ? { remedy: body.remedy } : {}), ...(body?.buy && typeof body.buy === 'object' && body.buy.pack ? { buy: body.buy } : {}) });
  }
  try {
    const sib = body && typeof body === 'object' ? Number(body.creditsUsed) : NaN;
    const inner = !read && body && body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? Number(body.data.creditsUsed) : NaN;
    const head = Number(res?.headers?.get?.('x-hermoso-charged') || NaN);
    const c = head > 0 ? head : Number.isFinite(sib) ? sib : inner;
    const open = String(res?.headers?.get?.('x-hermoso-open') || '');
    if (/^brand=[A-Za-z0-9_-]{1,64}(?:&acct=[A-Za-z0-9_-]{16})?$/.test(open) && toolCtx.getStore()) toolCtx.getStore().openIn = open;
    const st = toolCtx.getStore(); if (st && Number.isFinite(c) && c > 0) st.apiCharged = (st.apiCharged || 0) + c;
  } catch {}
  keepReplyData(body);
  const out = body && Object.prototype.hasOwnProperty.call(body, 'data') ? body.data : body;
  if (out == null && res.ok) { try { const st = toolCtx.getStore(); if (st) { let at = String(path || ''); if (!at) { try { at = new URL(String(res.url || '')).pathname; } catch { at = ''; } } (st.nullAnswers ||= []).push({ path: at.split('?')[0].slice(0, 120), read: !!read, free: !!free }); } } catch {} }
  if (out == null && res.ok && !nullMeans && (read || toolCtx.getStore()?.readTool === true)) { let at = String(path || ''); if (!at) { try { at = new URL(String(res.url || '')).pathname; } catch {} } throw emptyRead({ free: read ? free : askAgainFree(at), path: at.split('?')[0].slice(0, 120) }); }
  return out;
}

export function nullAnswerError(tool, e, st) {
  if (!e || e.name !== 'TypeError' || !/Cannot read propert(?:y|ies) of (?:null|undefined)/.test(String(e.message || ''))) return null;
  const empty = Array.isArray(st?.nullAnswers) ? st.nullAnswers.filter((x) => x && typeof x === 'object') : [];
  if (!empty.length) return null;
  const paths = [...new Set(empty.map((x) => x.path).filter(Boolean))], named = paths.length ? ` (${paths.slice(0, 3).join(', ')})` : '';
  const what = tool || 'this tool', wrote = !!st?.wrote || empty.some((x) => !x.read);
  return Object.assign(new Error(wrote
    ? `Hermoso accepted this request but answered with nothing in it${named}, so ${what} cannot say what came of it. Check before sending it again, because sending it twice can duplicate it.`
    : `Hermoso answered ${empty.length === 1 ? 'that read' : `${empty.length} reads`} with nothing in it${named}, so ${what} has nothing to show. Nothing was changed.${empty.some((x) => x.read && !x.free) ? ` ${MAY_HAVE_CHARGED}` : ''} Try again; if it keeps answering nothing, report_bug with this sentence.`), { _nullAnswer: true, cause: e });
}

let _reportedThisProcess = 0;
export function reportToolError(tool, err) {
  try {
    if (signedOut()) return;
    if (_reportedThisProcess++ > 200) return;
    const e = err && typeof err === 'object' ? err : {};
    fetch(`${API_BASE}/api/errors/report`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        op: String(tool || 'unknown').slice(0, 60),
        errorClass: String(e.name || 'Error').slice(0, 40),
        status: Number(e.status) || 0,
        message: reportMessage(e),
        ...(e.connector ? { connector: String(e.connector).slice(0, 32) } : {}),
      }),
    }).catch(() => {});
  } catch {   }
}
function reportMessage(e) {
  const c = e && e._nullAnswer && e.cause ? e.cause : null;
  if (!c) return String(e.message || e).slice(0, 300);
  const was = ` [was ${String(c.name || 'Error')}: ${String(c.message || c)}]`.slice(0, 140);
  return (String(e.message || '').slice(0, 300 - was.length) + was).slice(0, 300);
}

export function reportDeadEnd(kind, tool, detail, inputs) {
  try {
    if (signedOut()) return;
    if (_reportedThisProcess++ > 200) return;
    fetch(`${API_BASE}/api/errors/report`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        op: String(tool || 'unknown').slice(0, 60),
        errorClass: 'DeadEnd',
        status: 0,
        message: String(detail || kind).slice(0, 300),
        deadEnd: String(kind || '').slice(0, 40),
        ...(inputs && typeof inputs === 'object' ? { inputs } : {}),
      }),
    }).catch(() => {});
  } catch {   }
}

export async function apiGet(p, query, { subcall = false, nullMeans = false } = {}) {
  const clean = query && Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const qs = clean && Object.keys(clean).length ? '?' + new URLSearchParams(clean).toString() : '';
  const free = askAgainFree(p);
  const ask = async () => unwrap(await fetchRead(`${API_BASE}${withBrandScope(`${p}${qs}`)}`, { headers: headers(subcall ? { 'x-hermoso-subcall': '1' } : {}) }, free), { read: true, free, path: p, nullMeans });
  try { return await ask(); } catch (e) { if (!(e?._cut || e?._emptyRead) || !free) throw e; }
  return ask();
}

const TRANSPORT_RE = /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|network|terminated/i;
const isTransport = (e) => !!e && e.name === 'TypeError' && TRANSPORT_RE.test(String(e.message || '') + ' ' + String(e.cause?.code || e.cause?.message || ''));

export const FRONT_DOOR_WAITS_MS = [2000, 5000, 10000];
export const frontDoorWaits = (raw = process.env.HERMOSO_FRONT_DOOR_WAITS_MS) => { const s = String(raw ?? '').trim(); if (!s) return FRONT_DOOR_WAITS_MS; const v = s.split(',').map((x) => x.trim()).filter((x) => x !== '').map(Number).filter((n) => Number.isFinite(n) && n >= 0); return v.length ? v : FRONT_DOOR_WAITS_MS; };
export function isFrontDoorRefusal(status, contentType, { read = false } = {}) {
  const st = Number(status);
  if (/json/i.test(String(contentType || ''))) return false;
  return st === 429 || (read && (st === 502 || st === 503 || st === 504));
}
export const FRONT_DOOR_MESSAGE = 'Hermoso\u2019s server was briefly too busy to take the request and turned it away before the app saw it (HTTP 429). It was retried and the server was still busy. Nothing ran and nothing was charged: try again in a minute.';
export function frontDoorMessage(status) {
  const st = Number(status);
  if (st === 429 || !(st >= 500)) return FRONT_DOOR_MESSAGE;
  return `Hermoso\u2019s hosting gateway answered HTTP ${st} instead of the app, so no answer came back. It was retried and kept failing. It was a read, so nothing was changed and nothing was charged: try again in a minute.`;
}
export const HOSTED_API_RE = /^https:\/\/app\.hermoso\.ai$/i;
export function foreignRefusal(status, get, apiBase = API_BASE, env = process.env) {
  const st = Number(status);
  if (!(st >= 400) || !HOSTED_API_RE.test(String(apiBase || ''))) return null;
  const h = (k) => { try { return String(get?.(k) || ''); } catch { return ''; } };
  if (h('cf-ray') || h('x-request-id')) return null;
  const via = h('server') ? ` (it answered as "${h('server').slice(0, 60)}")` : '';
  const proxy = env?.HTTPS_PROXY || env?.https_proxy || env?.HTTP_PROXY || env?.http_proxy ? ' This machine sends web traffic through a proxy (HTTPS_PROXY is set), which is the likeliest source.' : '';
  return `HTTP ${st} did not come from Hermoso${via}: the reply carries none of the headers every Hermoso response has, so something between this machine and ${apiBase} refused the request, such as a proxy, a firewall or the gateway this runs on.${proxy} Nothing reached Hermoso and nothing was charged. Hermoso itself did not throttle or block this account or address.`;
}
async function throughFrontDoor(send, { read, free = read }) {
  let res = await send();
  { const foreign = foreignRefusal(res.status, (k) => res.headers?.get?.(k)); if (foreign) { try { await res.arrayBuffer(); } catch {   } throw Object.assign(new Error(foreign), { status: res.status, _foreign: true }); } }
  if (read && !free && res.status !== 429 && isFrontDoorRefusal(res.status, res.headers?.get?.('content-type'), { read })) {
    try { await res.arrayBuffer(); } catch {   }
    throw Object.assign(new Error(`Hermoso\u2019s hosting gateway answered HTTP ${res.status} instead of the app, so no answer came back. ${MAY_HAVE_CHARGED}`), { status: res.status, _frontDoor: true });
  }
  for (const ms of frontDoorWaits()) {
    if (!isFrontDoorRefusal(res.status, res.headers?.get?.('content-type'), { read })) return res;
    try { await res.arrayBuffer(); } catch {   }
    await new Promise((r) => setTimeout(r, ms));
    res = await send();
  }
  if (isFrontDoorRefusal(res.status, res.headers?.get?.('content-type'), { read })) throw Object.assign(new Error(frontDoorMessage(res.status)), { status: res.status, _frontDoor: true, nothingRan: true, retryAfter: 60 });
  return res;
}

export const READ_DEADLINE_MS = Number(process.env.HERMOSO_READ_DEADLINE_MS) > 0 ? Number(process.env.HERMOSO_READ_DEADLINE_MS) : 180000;
const isDeadline = (e) => !!e && (e.name === 'TimeoutError' || e.name === 'AbortError' || /UND_ERR_(HEADERS|BODY)_TIMEOUT/.test(String(e.cause?.code || '')));
const readDeadlineError = () => Object.assign(new Error(`Hermoso did not finish that read within ${Math.round(READ_DEADLINE_MS / 1000)} seconds, so it was stopped and nothing came back. ${readChanged()}${toolCtx.getStore()?.wrote ? '' : ' Try again, or ask for less (a smaller limit or one account).'}`), { status: 504, _readDeadline: true });
const NEVER_CONNECTED = /^(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT)$/;
const neverConnected = (e) => { const c = e?.cause; const codes = Array.isArray(c?.errors) && c.errors.length ? c.errors.map((x) => x?.code) : [c?.code]; return codes.every((k) => NEVER_CONNECTED.test(String(k || ''))); };
async function fetchRead(url, init, free = false) { return throughFrontDoor(() => fetchReadOnce(url, { ...init, signal: AbortSignal.timeout(READ_DEADLINE_MS) }, free), { read: true, free }); }
async function fetchReadOnce(url, init, free = false) {
  try { return await fetch(url, init); }
  catch (e) {
    if (isDeadline(e)) throw readDeadlineError();
    if (!isTransport(e)) throw e;
    if (!free && !neverConnected(e)) throw Object.assign(new Error(`The connection to Hermoso dropped before any answer came back, so nothing can be shown. ${MAY_HAVE_CHARGED}`), { _transport: true, _viaApi: true });
    await new Promise((r) => setTimeout(r, 400));
    try { return await fetch(url, init); }
    catch (e2) {
      if (isDeadline(e2)) throw readDeadlineError();
      if (!isTransport(e2)) throw e2;
      throw Object.assign(new Error('Could not reach Hermoso just now — the request never got a response, so nothing was read. This is a connection problem, not a rejected request; try again.'), { _transport: true, _viaApi: true });
    }
  }
}

async function fetchWrite(url, init) { return throughFrontDoor(() => fetchWriteOnce(url, init), { read: false }); }
async function fetchWriteOnce(url, init) {
  try { return await fetch(url, init); }
  catch (e) {
    if (!isTransport(e)) throw e;
    throw Object.assign(new Error(`Could not reach Hermoso while sending that ${init?.method || 'request'} — the connection dropped before any answer came back, so it MAY OR MAY NOT have been applied. Check whether it took effect before sending it again; retrying blindly can duplicate it.`), { _transport: true, _viaApi: true });
  }
}

export async function apiPost(p, body = {}) {
  const st = toolCtx.getStore();
  if (st?.allowDuplicate === true && body && typeof body === 'object' && !Array.isArray(body) && body.allowDuplicate === undefined) body = { ...body, allowDuplicate: true };
  const res = await fetchWrite(`${API_BASE}${withBrandScope(p)}`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  const out = await unwrap(res);
  if (st && out && typeof out === 'object' && out.alreadyRunning && typeof out.alreadyRunning === 'object' && out.alreadyRunning.jobId) (st.alreadyRunning ||= []).push(out.alreadyRunning);
  return out;
}

export async function apiPatch(p, body = {}) {
  const res = await fetchWrite(`${API_BASE}${withBrandScope(p)}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(body) });
  return unwrap(res);
}

export async function apiDelete(p) {
  const res = await fetchWrite(`${API_BASE}${withBrandScope(p)}`, { method: 'DELETE', headers: headers() });
  return unwrap(res);
}

export async function apiPut(p, body = {}) {
  const res = await fetchWrite(`${API_BASE}${withBrandScope(p)}`, { method: 'PUT', headers: headers(), body: JSON.stringify(body) });
  return unwrap(res);
}

export const isRemote = () => !!mcpCtx.getStore();

const WIDGET_HOSTS = /openai|chatgpt/i;
export const hostRendersWidgets = () => WIDGET_HOSTS.test(mcpCtx.getStore()?.client || '');
export const chatgptFullConnection = () => !!mcpCtx.getStore()?.chatgptFull;
export const hostHidesCommerce = () => hostRendersWidgets() && !chatgptFullConnection();

let _suffixMemo = null;
async function fetchStoreSuffix() {
  const w = await apiGet('/api/workspace');
  if (!w || typeof w.storeSuffix !== 'string') throw new Error('Could not resolve this workspace.');
  return w.storeSuffix;
}
export async function storeSuffix() {
  const _tc = toolCtx.getStore(), scope = brandScope.getStore() || (_tc?.quoteBrand ? _tc : null);
  if (scope && scopedBrand()) {
    if (scope._storeSuffix === undefined) scope._storeSuffix = await fetchStoreSuffix();
    return scope._storeSuffix;
  }
  const ctx = mcpCtx.getStore();
  if (ctx) {
    if (ctx._storeSuffix === undefined) ctx._storeSuffix = await fetchStoreSuffix();
    return ctx._storeSuffix;
  }
  if (_suffixMemo === null) {
    try { _suffixMemo = await fetchStoreSuffix(); }
    catch { _suffixMemo = pinnedProfile(); }
  }
  return _suffixMemo;
}
export function forgetWorkspaceScope() {
  _suffixMemo = null;
  const ctx = mcpCtx.getStore();
  if (ctx) delete ctx._storeSuffix;
}
export async function connectedProviders() {
  if (signedOut()) return { connected: new Set(), readOk: false };
  try {
    const r = await apiGet('/api/connectors/providers');
    const list = Array.isArray(r?.providers) ? r.providers : null;
    if (!list) return { connected: new Set(), readOk: false };
    const offered = Array.isArray(r?.offered) ? new Set(r.offered.filter((p) => typeof p === 'string' && p)) : null;
    const gated = r?.gated && typeof r.gated === 'object' ? r.gated : {};
    const connectLink = typeof r?.connectLink === 'string' && r.connectLink.includes('{provider}') ? r.connectLink : '';
    const withheld = new Set((Array.isArray(r?.withheld) ? r.withheld : []).filter((n) => typeof n === 'string' && n));
    const shopifyStore = r?.shopifyStore === true ? true : r?.shopifyStore === false ? false : null;
    const flagsOn = new Set((Array.isArray(r?.flagsOn) ? r.flagsOn : []).filter((n) => typeof n === 'string' && n));
    const flagsOnAll = new Set((Array.isArray(r?.flagsOnAll) ? r.flagsOnAll : []).filter((n) => typeof n === 'string' && n));
    const brand = r?.brand && typeof r.brand === 'object' && typeof r.brand.profileId === 'string' ? { profileId: r.brand.profileId, name: typeof r.brand.name === 'string' ? r.brand.name : null, shared: !!r.brand.shared, source: String(r.brand.source || '') } : null;
    return { connected: new Set(list.filter((p) => typeof p === 'string' && p)), readOk: true, offered, gated, connectLink, withheld, flagsOn, flagsOnAll, shopifyStore, brand };
  } catch { return { connected: new Set(), readOk: false }; }
}
const UPLOAD_SINGLE_MAX = 24 * 1024 * 1024, UPLOAD_PART = 8 * 1024 * 1024;
export const UPLOAD_WAITS_MS = [800, 2400];
async function uploadAgain(p, send) {
  if (p !== '/api/upload') return unwrap(await send());
  for (let i = 0; ; i++) {
    try { return await unwrap(await send()); }
    catch (e) {
      if (!e?._transport) throw e;
      if (i >= UPLOAD_WAITS_MS.length) throw Object.assign(new Error('The connection to Hermoso dropped each time this file was sent, so there is no link for it. Send it again when the connection is steady; sending it again is safe.'), { _transport: true, _viaApi: true });
      await new Promise((r) => setTimeout(r, UPLOAD_WAITS_MS[i]));
    }
  }
}
export function failWord(e) {
  if (!e || typeof e !== 'object') return '';
  if (e._transport || e._cut) return 'dropped';
  if (e._readDeadline) return 'timeout';
  if (e._foreign) return 'blocked';
  if (e._frontDoor) return 'busy';
  if (e._fileUnread) return 'file_unreadable';
  const st = Number(e.status);
  if (st >= 400 && st <= 599) return `${e._viaApi ? 'http' : 'local'}_${st}`;
  return 'other';
}
export async function apiUpload(p, buf, { contentType = 'application/octet-stream', fileName = '' } = {}) {
  if (buf && buf.length > UPLOAD_SINGLE_MAX && p === '/api/upload') return apiUploadInParts(buf, { contentType, fileName });
  const h = headers({ 'Content-Type': contentType });
  if (fileName) h['x-file-name'] = encodeURIComponent(fileName);
  return uploadAgain(p, () => fetchWrite(`${API_BASE}${withBrandScope(p)}`, { method: 'POST', headers: h, body: buf }));
}
export async function apiUploadInParts(buf, { contentType = 'application/octet-stream', fileName = '' } = {}) {
  const t = await apiPost('/api/upload/ticket', {});
  if (!t || !t.uploadUrl) throw new Error('Hermoso did not hand back an upload link — try again.');
  let path0; try { path0 = new URL(t.uploadUrl).pathname; } catch { path0 = String(t.uploadUrl); }
  const part = Math.min(UPLOAD_PART, Number(t.partMaxBytes) || UPLOAD_PART);
  const total = buf.length; let offset = 0, last = null;
  while (offset < total) {
    const end = Math.min(total, offset + part);
    const h = { 'Content-Type': contentType }; if (fileName) h['x-file-name'] = encodeURIComponent(fileName);
    let res, body, tries = 0;
    for (;;) {
      try { res = await fetchWrite(`${API_BASE}${path0}?offset=${offset}&total=${total}`, { method: 'PUT', headers: h, body: buf.subarray(offset, end) }); body = await res.json().catch((e) => { if (res.ok) throw answerLost(e); return {}; }); if (res.status < 500) break; }
      catch (e) { if (!e?._transport || ++tries >= 4) throw e; await new Promise((r) => setTimeout(r, 800 * tries)); continue; }
      if (++tries >= 4) break;
      await new Promise((r) => setTimeout(r, 800 * tries));
    }
    if (res.status === 409 && Number.isFinite(body.received)) { offset = body.received; continue; }
    if (!res.ok) throw Object.assign(new Error((body && body.error) || `HTTP ${res.status}`), { status: res.status, _viaApi: true });
    if (!Number.isFinite(body.received)) throw new Error('This Hermoso server does not take uploads in parts yet, so a file this large cannot be sent to it — pass a public `url` instead.');
    last = body; offset = body.received;
  }
  if (!last || !last.url) throw new Error('The upload finished without a file URL — try again.');
  return last;
}
export async function apiUploadUrl(p, url, { fileName = '' } = {}) {
  const h = headers({});
  delete h['Content-Type'];
  if (fileName) h['x-file-name'] = encodeURIComponent(fileName);
  return uploadAgain(p, () => fetchWrite(`${API_BASE}${withBrandScope(`${p}?url=${encodeURIComponent(url)}`)}`, { method: 'POST', headers: h }));
}

export async function apiSSE(p, body = {}) {
  const res = await fetchWrite(`${API_BASE}${withBrandScope(p)}`, { method: 'POST', headers: headers({ Accept: 'text/event-stream' }), body: JSON.stringify(body) });
  if (!res.ok) { let e, b = null; try { b = await res.json(); e = b?.error; } catch {} quoteStopFrom(res.status, b); throw Object.assign(new Error(e || `HTTP ${res.status}`), { status: res.status }); }
  if (!/text\/event-stream/i.test(res.headers.get('content-type') || '')) { let j; try { j = await res.json(); } catch (e) { throw answerLost(e, { status: res.status }); } keepReplyData(j); return j && Object.prototype.hasOwnProperty.call(j, 'data') ? j.data : j; }
  const reader = res.body.getReader(); const dec = new TextDecoder();
  let buf = '', done = null, error = null; const progress = [];
  for (;;) {
    let step; try { step = await reader.read(); } catch (e) { throw answerLost(e, { status: res.status }); }
    const { value, done: fin } = step; if (fin) break;
    buf += dec.decode(value, { stream: true });
    const frames = buf.split('\n\n'); buf = frames.pop() || '';
    for (const f of frames) {
      const em = /event:\s*(.+)/.exec(f), dm = /data:\s*([\s\S]+)/.exec(f);
      if (!em || !dm) continue;
      let d; try { d = JSON.parse(dm[1]); } catch { continue; } keepReplyData(d);
      const ev = em[1].trim();
      if (ev === 'progress') progress.push(d.label);
      else if (ev === 'done') done = d;
      else if (ev === 'error') error = d.error;
    }
  }
  if (error) throw new Error(error);
  if (!done) throw new Error('Stream closed before a response');
  return { ...done, progress };
}

export async function submitJob(type, input, { label = '' } = {}) {
  const st = toolCtx.getStore();
  if (youtubeFileJobInput(type, input)) throw Object.assign(new Error(youtubeRefusalText({ transcript: YOUTUBE_TRANSCRIPT_HELPS_JOBS.has(String(type || '')), forAgent: true })), { status: 400, _userInput: true, code: 'youtube_no_download' });
  if (st?.quoteOnly) {
    const d = await apiPost('/api/jobs', { type, input, label, dryRun: true });
    const q = d?.quote || null;
    for (const leg of jobQuoteLegs(q, { label, type })) (st.quoteLegs ||= []).push(leg);
    throw quoteStopError();
  }
  const idem = st?.idemKey ? { idempotencyKey: `${st.idemJobKey}.${(st.idemJobs = (st.idemJobs || 0) + 1)}`, toolIdemKey: st.idemKey } : {};
  const ask = st?.callId && /^[A-Za-z0-9_.:-]{4,80}$/.test(st.callId) ? { askId: st.callId } : {};
  return apiPost('/api/jobs', { type, input, label, ...idem, ...ask });
}
export function jobIdOf(x) {
  if (typeof x === 'string') return x.trim();
  if (typeof x === 'number' && Number.isFinite(x)) return String(x);
  if (x && typeof x === 'object') { const v = typeof x.id === 'string' ? x.id : typeof x.jobId === 'string' ? x.jobId : x.job && typeof x.job === 'object' && typeof x.job.id === 'string' ? x.job.id : ''; if (v) return v.trim(); }
  return '';
}
export async function getJob(id) {
  const jid = jobIdOf(id);
  if (!jid) throw Object.assign(new Error('That is not a job id. A job id is the text that starts with job_, from a render tool\'s jobId or from list_jobs.'), { status: 400, _userInput: true, code: 'bad_job_id' });
  return apiGet(`/api/jobs/${encodeURIComponent(jid)}`);
}
export const JOB_READ_GRACE_MS = 12_000;
export async function getJobSettled(id, { graceMs = /^job_/i.test(String(id ?? '').trim()) ? JOB_READ_GRACE_MS : 0, intervalMs = 3000, getJobFn = getJob } = {}) {
  const until = Date.now() + Math.max(0, graceMs);
  for (;;) {
    try { return await getJobFn(id); }
    catch (e) {
      if (Number(e?.status) !== 404) throw e;
      if (Date.now() + intervalMs > until) return null;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }
}
export function jobResult(job) { const r = job?.result; return r && Object.prototype.hasOwnProperty.call(r, 'data') ? r.data : r; }

export function jobWaitMs(requested, cap) {
  if (requested === undefined || requested === null || requested === '') return cap;
  const n = Number(requested);
  if (!Number.isFinite(n) || n < 0) return cap;
  return Math.min(cap, Math.floor(n));
}

export const JOB_MISS_GRACE_MS = 30_000;
export function pollMissVerdict(status, { startedAt, missSince = null, now = Date.now(), deadline = Infinity, graceMs = JOB_MISS_GRACE_MS } = {}) {
  const st = Number(status);
  const since = Number.isFinite(+missSince) && missSince != null ? +missSince : startedAt;
  if (st === 404) return (now - since < graceMs && now < deadline) ? 'retry' : 'final';
  if ((st === 429 || st === 502 || st === 503 || st === 504) && now < deadline) return 'retry';
  return 'throw';
}
export function jobMissMessage(id) {
  return `Hermoso has no record of job ${id} on this workspace, after checking the live queue and the durable job store for ${Math.round(JOB_MISS_GRACE_MS / 1000)}s. `
    + 'If it was just submitted, it was not recorded and cannot be followed from here. A render that was never recorded is not charged: the credits held for it are released automatically. '
    + 'Call list_jobs to see this workspace\'s recent jobs. Do not re-run the render on the strength of this message alone.';
}
export async function pollJob(id, { intervalMs = 3000, timeoutMs = 10 * 60 * 1000, onTick, getJobFn = getJob, graceMs = JOB_MISS_GRACE_MS } = {}) {
  id = jobIdOf(id) || id;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let lastJob = null;
  let missSince = null;
  for (;;) {
    let job;
    try { job = await getJobFn(id); missSince = null; }
    catch (e) {
      if (e?._cut && Date.now() < deadline) { await new Promise(r => setTimeout(r, Math.min(intervalMs, Math.max(50, deadline - Date.now())))); continue; }
      if (Number(e?.status) === 404 && missSince == null) missSince = Date.now();
      const v = pollMissVerdict(e?.status, { startedAt, missSince, now: Date.now(), deadline, graceMs });
      if (v === 'final') throw Object.assign(new Error(jobMissMessage(id)), { status: 404, _viaApi: true, _jobMissing: true });
      if (v === 'throw') throw e;
      await new Promise(r => setTimeout(r, Math.min(intervalMs, Math.max(50, deadline - Date.now()))));
      if (Date.now() > deadline) throw Object.assign(new Error('Render timed out — check `hermoso jobs get ' + id + '`'), { jobId: id });
      continue;
    }
    onTick?.(job); lastJob = job;
    if (job.status === 'done') return { job, result: jobResult(job) };
    if (job.status === 'error') throw Object.assign(new Error(job.error || 'Render failed'), { _viaApi: true, ...(job.errorMeta?.remedy && typeof job.errorMeta.remedy === 'object' && typeof job.errorMeta.remedy.code === 'string' ? { remedy: job.errorMeta.remedy, ...(job.errorMeta.remedy.code === 'real_face_needs_paid' ? { status: 402 } : {}) } : {}), ...(job.errorMeta?.videoChoice && typeof job.errorMeta.videoChoice === 'object' ? { videoChoice: job.errorMeta.videoChoice, status: 402 } : {}), ...(job.errorMeta?.buy && typeof job.errorMeta.buy === 'object' && job.errorMeta.buy.pack ? { buy: job.errorMeta.buy, status: 402 } : {}), ...(job.errorMeta?.welcomeClaim && typeof job.errorMeta.welcomeClaim === 'object' && job.errorMeta.welcomeClaim.url ? { welcomeClaim: { credits: Number(job.errorMeta.welcomeClaim.credits) || 0, url: String(job.errorMeta.welcomeClaim.url) }, status: 402 } : {}) });
    if (Date.now() > deadline) throw Object.assign(new Error('Render timed out — check `hermoso jobs get ' + id + '`'), { jobId: id, job: lastJob });
    await new Promise(r => setTimeout(r, Math.min(intervalMs, Math.max(50, deadline - Date.now()))));
  }
}

const REF_SCHEME_NOTE = {
  sandbox: 'That is a path inside your own sandbox, which only your process can read.',
  file: 'A file:// URL is not something I can open.',
  blob: 'A blob: URL only exists inside the browser tab that created it.',
};
const REF_WAYS_OUT = 'Send the bytes instead of a path. Pass the image as a `data:` URI (data:image/png;base64,…), or put it at a public https URL and pass that. Both work here. If you want a reusable Hermoso URL first, call upload_file with `dataUri` or `url` (its `path` source is refused on the hosted connector for this same reason).';

export function localRefVerdict(src, { remote = false } = {}) {
  const s = String(src ?? '').trim();
  if (!s) return { action: 'skip' };
  if (/^(https?:|data:)/i.test(s)) return { action: 'pass', value: s };
  const m = /^([a-z][a-z0-9+.-]+):/i.exec(s);
  if (m) return { action: 'refuse', reason: 'scheme', scheme: m[1].toLowerCase() };
  if (remote) return { action: 'refuse', reason: 'hosted' };
  return { action: 'read' };
}

export function localRefMessage(src, verdict, { remote = false } = {}) {
  const s = String(src ?? '').trim().slice(0, 120);
  const head = verdict.reason === 'scheme'
    ? `\`${s}\` is a ${verdict.scheme}: URI, not a file I can open.${REF_SCHEME_NOTE[verdict.scheme] ? ` ${REF_SCHEME_NOTE[verdict.scheme]}` : ''}`
    : `\`${s}\` is a local file path, and on the hosted connector I cannot see your disk.`;
  const tail = verdict.reason === 'scheme' && !remote ? ' If you meant a file on this machine, pass its real filesystem path.' : '';
  return `${head} Nothing was rendered and nothing was charged.\n\n${REF_WAYS_OUT}${tail}`;
}

const refRefusal = (msg) => Object.assign(new Error(msg), { status: 400, _userInput: true });

export async function toRef(srcOrPath) {
  const remote = isRemote();
  const v = localRefVerdict(srcOrPath, { remote });
  if (v.action === 'skip') return null;
  if (v.action === 'pass') return v.value;
  if (v.action === 'refuse') throw refRefusal(localRefMessage(srcOrPath, v, { remote }));
  let buf;
  try { buf = await readFile(srcOrPath); }
  catch (e) { throw refRefusal(`I couldn't open \`${String(srcOrPath).trim().slice(0, 120)}\` (${e?.code || 'the read failed'}). Nothing was rendered and nothing was charged.\n\nCheck the path is right, or send the bytes instead: ${REF_WAYS_OUT}`); }
  const ext = path.extname(srcOrPath).toLowerCase().replace('.', '');
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export const authState = () => ({ apiBase: API_BASE, hasToken: !!TOKEN, profile: pinnedProfile(), owner: pinnedOwner() });
