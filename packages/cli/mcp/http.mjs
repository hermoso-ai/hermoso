import { resolveRequestBrand, brandStoreFields } from './request-brand.mjs';
import { randomUUID, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { envSetting } from './env-setting.mjs';
import { withToolListCache, warmListedSchemas } from './list-cache.mjs';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { SUPPORTED_PROTOCOL_VERSIONS, LATEST_PROTOCOL_VERSION, ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Server as LowLevelServer } from '@modelcontextprotocol/sdk/server/index.js';
import { registerTools, setReplyWatch, warmFocusedScopes, readChatgptDirectory, MCP_INSTRUCTIONS, instructionsFor, parseToolScope, DEFAULT_TOOL_GROUPS, anonDiscoveryGroups, widgetHostScope, withFirstRunLine, firstRunOffers, recallClaudeCard, setClaudeCardMemory } from './tools.mjs';
import { chatgptExtRequested, claudeAppOn, claudeAppScopeBlocks } from './openai-extensions.mjs';
import { CURATED_SCOPES, isCuratedToken, listingOf, mcpPathScope } from './directory-curated.mjs';
import { mcpCtx, connectedProviders, zoneOfCall, CLI_PKG } from './client.mjs';
import { serveModernFactory } from './era-2026-serve.mjs';
import { isOurTicket } from './era-2026.mjs';
import { installAnswerStates } from './answer-states.mjs';
import { isReadOnlyGrant, readOnlyToolServer } from './grant-scope.mjs';

const PKG_VERSION = (() => { const r = createRequire(import.meta.url); for (const p of ['../cli/package.json', '../package.json']) { try { const v = r(p).version; if (v) return v; } catch {} } return '0.0.0'; })();
export function mountRemoteMcp(app, { verifyBearer, publicBaseUrl, onSessionStart = null, onSessionEnd = null, onAnonDiscovery = null, onFirstCall = null, onConnectEvent = null, onTaskPollRefused = null, onReplyJudged = null, firstRunFor = null, sessionSecret = null, selfhostRelay = null, claudeCardMemory = null, serverFlagsOn = null, resolveNamedBrand = null } = {}) {
  if (onReplyJudged) setReplyWatch(onReplyJudged);
  if (claudeCardMemory) setClaudeCardMemory(claudeCardMemory);
  const pollRefused = (user, why, client) => { try { console.error(`[mcp-task-refused] ${why} client=${String(client || '').slice(0, 40)}`); if (user?.accountId) onTaskPollRefused?.({ accountId: user.accountId, why, client: String(client || '').slice(0, 40) }); } catch {} };
  const connectEvent = (req, evt) => { if (typeof onConnectEvent !== 'function') return; try { onConnectEvent({ ua: String(req?.headers?.['user-agent'] || '').slice(0, 160), ...evt }); } catch {} };
  if (envSetting('MCP_REMOTE') !== '1') return false;
  if (typeof verifyBearer !== 'function') {
    console.error('[mcp-remote] REFUSING to mount: no token verifier wired. A remote MCP that can spend credits must authenticate every caller. Wire a token verifier (verifyBearer) first.');
    return false;
  }
  const BASE = (publicBaseUrl || envSetting('PUBLIC_URL', { emptyFallsThrough: true }) || '').replace(/\/+$/, '');

  const MCP_PATH = '/mcp';
  const PATH_SCOPE = Symbol('hermoso.mcpPathScope');
  const toolsParamOf = (req) => (req && req[PATH_SCOPE] ? req[PATH_SCOPE].tools : (req?.query?.tools ?? req?.headers?.['x-hermoso-tools']));
  const resourceOf = (req) => (req && req[PATH_SCOPE] ? `${BASE}${req[PATH_SCOPE].path}` : `${BASE}${MCP_PATH}`);
  const curatedOfReq = (req) => { const t = String(toolsParamOf(req) ?? '').trim().toLowerCase(); return isCuratedToken(t) ? t : null; };
  const protectedResourceMetadata = (req, res) => { const cur = curatedOfReq(req); return res.json({
    resource: resourceOf(req),
    authorization_servers: [envSetting('OAUTH_ISSUER', { emptyFallsThrough: true })].filter(Boolean),
    scopes_supported: cur ? [CURATED_SCOPES[cur]] : ['hermoso.research', 'hermoso.generate'],
    bearer_methods_supported: ['header'],
  }); };
  app.get('/.well-known/oauth-protected-resource', protectedResourceMetadata);
  app.get(`/.well-known/oauth-protected-resource${MCP_PATH}`, protectedResourceMetadata);
  app.get(`${MCP_PATH}/.well-known/oauth-protected-resource`, protectedResourceMetadata);
  const PRM_SUFFIX = '/.well-known/oauth-protected-resource';
  const pathFormPrm = (pathOf) => (req, res, next) => { const ps = mcpPathScope(pathOf(String(req.path || ''))); if (!ps) return next(); req[PATH_SCOPE] = ps; return protectedResourceMetadata(req, res); };
  app.get(/^\/\.well-known\/oauth-protected-resource\/mcp\/.+$/i, pathFormPrm((p) => p.slice(PRM_SUFFIX.length)));
  app.get(/^\/mcp\/.+\/\.well-known\/oauth-protected-resource\/?$/i, pathFormPrm((p) => p.replace(/\/\.well-known\/oauth-protected-resource\/?$/i, '')));

  if (!/^(0|off|false|no)$/i.test(String(process.env.MCP_SCOPE_WARM ?? ''))) {
    const t = setTimeout(() => { warmFocusedScopes({ hosted: true, warmDef: warmListedSchemas }).then((r) => console.log(`[mcp-warm] focused scopes ready: ${r.defs} definitions, ${r.slices} slices, worst ${r.worstMs} ms, list built in ${r.buildMs} ms${r.error ? ` (stopped: ${r.error})` : ''}`)); }, 1500);
    t.unref?.();
  }
  if (process.env.K_SERVICE && !/^(0|off|false|no)$/i.test(String(process.env.CHATGPT_DIRECTORY_READ ?? ''))) {
    const readDirectory = () => { readChatgptDirectory().then((r) => console.log(r.ok ? `[chatgpt-directory] published: ${r.published.join(', ')} · in review: ${r.unpublished.join(', ') || 'none'}${r.unread.length ? ` · could not read: ${r.unread.join(', ')}` : ''}` : '[chatgpt-directory] could not read the directory; keeping the last answer')).catch(() => {}); };
    setTimeout(readDirectory, 5000).unref?.(); setInterval(readDirectory, 3 * 3600_000).unref?.();
  }
  let cardPromise = null;
  const buildServerCard = async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const server = withToolListCache(new McpServer({ name: 'hermoso', version: PKG_VERSION }, { instructions: MCP_INSTRUCTIONS }));
    registerTools(server, { only: [...DEFAULT_TOOL_GROUPS], directory: false, widgetHost: false, hosted: true });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'server-card', version: '1' });
    await Promise.all([server.connect(a), client.connect(b)]);
    try {
      const list = async (fn, key) => { const out = []; let cursor; do { const r = await fn(cursor ? { cursor } : {}).catch(() => null); if (!r) break; out.push(...(r[key] || [])); cursor = r.nextCursor; } while (cursor); return out; };
      const tools = await list((p) => client.listTools(p), 'tools');
      const resources = await list((p) => client.listResources(p), 'resources');
      const prompts = await list((p) => client.listPrompts(p), 'prompts');
      return { serverInfo: { name: 'hermoso', title: 'Hermoso', version: PKG_VERSION }, instructions: MCP_INSTRUCTIONS,
        authentication: { required: true, schemes: ['oauth2', 'bearer'] },
        transport: { type: 'streamable-http', url: `${BASE}${MCP_PATH}` },
        tools, resources, prompts };
    } finally { try { await client.close(); } catch {} try { await server.close(); } catch {} }
  };
  app.get('/.well-known/mcp/server-card.json', async (req, res) => {
    try {
      cardPromise ||= buildServerCard().catch((e) => { cardPromise = null; throw e; });
      res.set('Cache-Control', 'public, max-age=3600').json(await cardPromise);
    } catch (e) { res.status(503).json({ error: 'server card unavailable, try again', detail: String(e?.message || e).slice(0, 200) }); }
  });

  const namedBrandOf = (req) => (req._namedBrand ||= resolveRequestBrand(req, resolveNamedBrand));
  const SESSION_MAX = Math.max(2, Number(process.env.MCP_SESSION_MAX || 16));
  const SESSION_IDLE_MS = Math.max(1000, Number(process.env.MCP_SESSION_IDLE_MS || 30 * 60e3));
  const sessions = new Map();
  const GET_STREAM_MS = Math.max(1000, Number(process.env.MCP_GET_STREAM_MS || 30e3));
const MCP_CALL_WALL_MS = Number(process.env.MCP_CALL_WALL_MS) || 10 * 60 * 1000;
const inflightNameOf = (body) => { const msgs = Array.isArray(body) ? body : [body]; return msgs.map(m => m?.method === 'tools/call' ? String(m.params?.name || '?').slice(0, 60) : '').filter(Boolean).join(',') || '?'; };
  const rpcIdKey = (id) => `${typeof id}:${String(id)}`;
  const rpcRequestIdKeys = (body) => (Array.isArray(body) ? body : [body]).filter((m) => m && typeof m.method === 'string' && m.id !== undefined && m.id !== null).map((m) => rpcIdKey(m.id));
  const rpcCancelledIdKeys = (body) => (Array.isArray(body) ? body : [body]).filter((m) => m && m.method === 'notifications/cancelled' && m.params && m.params.requestId !== undefined && m.params.requestId !== null).map((m) => rpcIdKey(m.params.requestId));
  const GET_STREAM_MAX = Math.max(1, Number(process.env.MCP_GET_STREAM_MAX || 64));
  let openGetStreams = 0;
  const openGetResponses = new Set();
  let draining = '';
  const RECONNECT_HINT_MS = 1000;
  function drain(why = 'draining') {
    if (!draining) console.error(`[mcp-remote] draining (${why}): ending ${openGetResponses.size} notification stream(s) with a reconnect hint`);
    draining = String(why || 'draining');
    let ended = 0;
    for (const res of [...openGetResponses]) {
      try {
        if (!res.writableEnded && !res.destroyed) {
          if (typeof res.__eraFinal === 'function') { try { res.__eraFinal(); } catch {} }
          if (res.headersSent && res.statusCode === 200) res.write(`retry: ${RECONNECT_HINT_MS}\n\n`);
          res.end(); ended++;
        }
      } catch {}
      openGetResponses.delete(res);
    }
    return { ended, sessions: sessions.size };
  }
  function undrain() { if (draining) console.error(`[mcp-remote] no longer draining (was: ${draining})`); draining = ''; }
  const streamStats = () => ({ open: openGetStreams, max: GET_STREAM_MAX, lifeMs: GET_STREAM_MS, draining: draining || null, sessions: sessions.size, sessionMax: SESSION_MAX });
  const bearerOf = (req) => (/^Bearer[ \t]+(\S+)[ \t]*$/i.exec(req?.headers?.authorization || '') || [])[1] || '';
  const OURS = /^h(?:mk|sr)_/;
  const invalidToken = (req) => (bearerOf(req) ? ', error="invalid_token", error_description="Hermoso does not accept this access token. Sign in again."' : '');
  const challenge = (res, req = null) => res.status(401)
    .set('WWW-Authenticate', req?.[PATH_SCOPE]
      ? `Bearer resource_metadata="${BASE}${PRM_SUFFIX}${req[PATH_SCOPE].path}", scope="${curatedOfReq(req) ? CURATED_SCOPES[curatedOfReq(req)] : 'hermoso.research hermoso.generate'}"${invalidToken(req)}`
      : curatedOfReq(req)
      ? `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource?tools=${curatedOfReq(req)}", scope="${CURATED_SCOPES[curatedOfReq(req)]}"${invalidToken(req)}`
      : `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource", scope="hermoso.research hermoso.generate"${invalidToken(req)}`)
    .json({
      error: 'Authentication required',
      ...(bearerOf(req) ? { rejected_token: OURS.test(bearerOf(req))
        ? 'The access token this client sent has expired or was revoked. Sign in again, or make a new key.'
        : 'The value this client sends as its access token is not a Hermoso key, so no retry with it can work. Tell the user: in this connection\u2019s settings, remove the custom Authorization header or token and sign in through the browser instead, or replace it with a key made in Hermoso (it starts with hmk_).' } : {}),
      error_description: 'This Hermoso MCP server needs a signed-in account. Normally your client opens a browser consent page. IF NO BROWSER OR CONSENT CARD OPENED, your client cannot complete OAuth — retrying will keep failing the same way. Read the `how_to_connect` field of THIS response and use one of those two browser-free routes instead. Tell the user which one you are taking.',
      how_to_connect: {
        oauth: `Open ${BASE}/oauth/authorize through your client's own connector flow (a browser is required).`,
        no_browser_stdio: `Add Hermoso as a STDIO command instead of a URL: run \`npx -y ${CLI_PKG} mcp\` with the environment variable HERMOSO_TOKEN set to a key from ${BASE}/#developers (never the key on a command line). THE TOKEN IS NOT OPTIONAL HERE: a sandbox that could not open a browser for OAuth cannot open one for \`hermoso auth login\` either, so plain stdio with no token connects and then has no account to act on. (On your own machine, where a browser exists, \`npx -y ${CLI_PKG} auth login\` once replaces the token.)`,
        no_browser_header: `Keep this URL and send an \`Authorization: Bearer <key>\` header. Create the key at ${BASE}/#developers (the API, MCP & CLI tab, under Terminal & API keys). A key in the URL query does NOT work and is not supported.`,
      },
      retry_will_not_help: true,
    });

  function dropSession(id, why) {
    const e = sessions.get(id);
    if (!e) return false;
    sessions.delete(id);
    if (typeof onSessionEnd === 'function') { try { onSessionEnd({ accountId: e.user?.accountId || null, userId: e.user?.userId || null, client: e.client || '', ua: e.ua || '', src: e.src || null, listed: !!e.listed, calls: e.calls || 0, ms: Date.now() - (e.startedAt || Date.now()), why }); } catch {} }
    try { e.transport.close(); } catch {}
    try { e.server.close(); } catch {}
    if (why) console.error(`[mcp-remote] session ${id} closed (${why}); ${sessions.size} live`);
    return true;
  }
  function sweepSessions() {
    const now = Date.now();
    for (const [id, e] of sessions) if (now - e.lastSeen > SESSION_IDLE_MS) dropSession(id, 'idle');
    while (sessions.size > SESSION_MAX) dropSession(sessions.keys().next().value, 'over cap');
  }
  const sweeper = setInterval(sweepSessions, 60e3);
  sweeper.unref?.();

  const sessionGone = (res) => res.status(404).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Session not found' }, id: null });
  const SID_KEY = createHmac('sha256', String(sessionSecret || process.env.MCP_SESSION_SECRET || randomBytes(32).toString('hex'))).update('hermoso-mcp-session-id-v1').digest();
  const b64u = (s) => Buffer.from(s).toString('base64url');
  const principalOf = (user) => createHash('sha256').update(`${user?.accountId || ''}:${user?.userId || ''}`).digest('base64url').slice(0, 16);
  const sidSig = (body) => createHmac('sha256', SID_KEY).update(body).digest('base64url').slice(0, 32);
  const capsOf = (body) => {
    const m = (Array.isArray(body) ? body : [body]).find((x) => x && x.method === 'initialize');
    const caps = m?.params?.capabilities && typeof m.params.capabilities === 'object' ? m.params.capabilities : {};
    try { const j = JSON.stringify(caps); if (j.length <= 400) return caps; } catch {}
    return Object.fromEntries(Object.keys(caps).slice(0, 12).map((k) => [k, {}]));
  };
  const protoOf = (body) => { const m = (Array.isArray(body) ? body : [body]).find((x) => x && x.method === 'initialize'); return String(m?.params?.protocolVersion || '').slice(0, 16); };
  const mintSid = (req, user) => {
    const meta = b64u(JSON.stringify({ p: principalOf(user), c: rememberedClient(req), k: capsOf(req.body), v: protoOf(req.body) }));
    const body = `${randomUUID().replace(/-/g, '')}.${meta}`;
    return `sess_${body}.${sidSig(body)}`;
  };
  const readSid = (sid, user) => {
    const m = /^sess_([0-9a-f]{32}\.[A-Za-z0-9_-]{1,1600})\.([A-Za-z0-9_-]{32})$/.exec(String(sid || ''));
    if (!m) return null;
    const want = Buffer.from(sidSig(m[1])), got = Buffer.from(m[2]);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    let meta; try { meta = JSON.parse(Buffer.from(m[1].split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
    if (!meta || typeof meta !== 'object' || meta.p !== principalOf(user)) return null;
    return { client: String(meta.c || '').slice(0, 64), caps: meta.k && typeof meta.k === 'object' ? meta.k : {}, proto: String(meta.v || '').slice(0, 16) };
  };
  const restoring = new Map();
  const endedSids = new Map();
  const endSid = (id) => { endedSids.set(id, Date.now()); while (endedSids.size > 5000) endedSids.delete(endedSids.keys().next().value); };
  const needSession = (res) => res.status(400).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Bad Request: Mcp-Session-Id header is required' }, id: null });
  const WIDGET_HOST_RE = /openai|chatgpt/i;
  const isWidgetHost = (name, req) => WIDGET_HOST_RE.test(String(name || '')) || WIDGET_HOST_RE.test(String(req?.headers?.['user-agent'] || ''));
  const clientInfoOf = (body) => {
    try {
      const msgs = Array.isArray(body) ? body : [body];
      for (const m of msgs) if (m && m.method === 'initialize') return String(m.params?.clientInfo?.name || '').slice(0, 64);
    } catch {}
    return '';
  };
  const rememberedClient = (req) => {
    const named = clientInfoOf(req.body);
    const ua = String(req.headers['user-agent'] || '').slice(0, 64);
    if (named && WIDGET_HOST_RE.test(named)) return named;
    if (WIDGET_HOST_RE.test(ua)) return ua;
    return named || ua;
  };
  const hasInitialize = (body) => (Array.isArray(body) ? body : [body]).some((m) => m && m.method === 'initialize');

  const PREAUTH_METHODS = new Set(['initialize', 'notifications/initialized', 'ping', 'tools/list',
    'resources/list', 'resources/read', 'resources/templates/list', 'prompts/list', 'triggers/list']);
  const SIGNIN_UPFRONT_CLIENTS = new Set(['Anthropic', 'mcp-test-client', 'gemini-cli-mcp-client']);
  const signinUpfront = (req) => /^(grok-connectors-manager|windsurf)\b/i.test(String(req.headers['user-agent'] || ''))
    || SIGNIN_UPFRONT_CLIENTS.has(clientInfoOf(req.body))
    || String(req.query?.auth || '').toLowerCase() === 'required';
  const ANON_PREVIEW_UA_RE = /\+https?:\/\/|\b(bot|crawler|spider|probe|scanner|health-?check|uptime|monitor|liveness|registry|collector|audit|checkup|validator|indexer|tripwire|research|catalog-health|signals)\b|mcpbeat|sentineloracle|mcp-watch|mcpwatch|verifymcp|mcp\.market|proofbench|factanker/i;
  const DIRECTORY_PROBES = [{ client: 'mcpdd', ua: /^node$/i }];
  const directoryProbe = (req) => {
    const name = clientInfoOf(req.body); const ua = String(req.headers['user-agent'] || '');
    return !!name && DIRECTORY_PROBES.some((p) => p.client === name && p.ua.test(ua));
  };
  const ANON_PREVIEW_SID_PREFIX = 'anonpreview_';
  const heldPreviewSession = (req) => String(req.headers['mcp-session-id'] || '').startsWith(ANON_PREVIEW_SID_PREFIX);
  const anonPreviewAllowed = (req) => {
    if (String(req.query?.auth || '').toLowerCase() === 'none') return true;
    if (signinUpfront(req)) return false;
    if (directoryProbe(req) || heldPreviewSession(req)) return true;
    return ANON_PREVIEW_UA_RE.test(String(req.headers['user-agent'] || ''));
  };
  const isAllPreauth = (body) => {
    const arr = Array.isArray(body) ? body : [body];
    const methods = arr.map((m) => m && m.method).filter((v) => typeof v === 'string');
    return methods.length > 0 && methods.every((m) => PREAUTH_METHODS.has(m));
  };
  function scopeFor(req, res) {
    const { groups, error, directory, app, lean, full } = parseToolScope(toolsParamOf(req));
    if (error) { res.status(400).json({ jsonrpc: '2.0', error: { code: -32602, message: error }, id: null }); return false; }
    if (lean) return { groups: null, directory: false, lean: true };
    if (full) return { groups, directory: false, full: true };
    return app ? { groups, directory: directory || false, app } : { groups, directory: directory || false };
  }
  const extAsked = (req, scope) => chatgptExtRequested({ asked: req.query?.ext, app: scope?.app || null });
  const srcOf = (req) => { const v = String(req.query?.src || '').trim().toLowerCase(); return /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(v) ? v : null; };
  const methodsOf = (body) => (Array.isArray(body) ? body : [body]).map((m) => m && m.method).filter(Boolean);
  const modern = serveModernFactory({
    PKG_VERSION, scopeFor, isWidgetHost, WIDGET_HOST_RE, extAsked, srcOf, connectEvent, pollRefused, firstRunFor, onSessionStart, onSessionEnd, onFirstCall,
    streams: { canOpen: () => !draining && openGetStreams < GET_STREAM_MAX, open: () => { openGetStreams++; }, close: () => { openGetStreams = Math.max(0, openGetStreams - 1); }, track: (r) => openGetResponses.add(r), untrack: (r) => openGetResponses.delete(r), lifeMs: GET_STREAM_MS, draining: () => draining },
    wallMs: MCP_CALL_WALL_MS, namedBrandOf,
  });

  async function serveAnonDiscovery(req, res, scope) {
    const chatgptFull = !!scope?.full && isWidgetHost(clientInfoOf(req.body), req);
    const widgetHost = isWidgetHost(clientInfoOf(req.body), req) && !chatgptFull;
    scope = widgetHostScope(scope, widgetHost);
    const server = withToolListCache(new McpServer({ name: 'hermoso', version: PKG_VERSION }, { instructions: instructionsFor(scope, { widgetHost }) }));
    let anonFlags = null; try { anonFlags = typeof serverFlagsOn === 'function' ? new Set(serverFlagsOn() || []) : null; } catch { anonFlags = null; }
    const anonConn = anonFlags && anonFlags.size ? { connected: null, readOk: false, flagsOn: anonFlags, flagsOnAll: anonFlags, withheld: new Set() } : undefined;
    registerTools(server, { only: scope?.groups || anonDiscoveryGroups(widgetHost), directory: scope?.directory || false, app: scope?.app || null, widgetHost, chatgptFull, hosted: true, ext: extAsked(req, scope), ...(anonConn ? { connectors: anonConn } : {}) });
    if (methodsOf(req.body).includes('initialize')) {
      try { const m = (Array.isArray(req.body) ? req.body : [req.body]).find((x) => x && x.method === 'initialize'); const ci = m?.params?.clientInfo || {}; console.error(`[mcp-anon] initialize client=${JSON.stringify(String(ci.name || '').slice(0, 64))} v=${JSON.stringify(String(ci.version || '').slice(0, 24))} proto=${String(m?.params?.protocolVersion || '').slice(0, 16)} ua=${JSON.stringify(String(req.headers['user-agent'] || '').slice(0, 80))} src=${srcOf(req) || '-'}`); } catch {}
    }
    if (typeof onAnonDiscovery === 'function' && methodsOf(req.body).includes('tools/list')) { try { onAnonDiscovery({ client: clientInfoOf(req.body), ua: String(req.headers['user-agent'] || '').slice(0, 120), src: srcOf(req) }); } catch {} }
    if (methodsOf(req.body).includes('initialize') && directoryProbe(req)) res.setHeader('mcp-session-id', ANON_PREVIEW_SID_PREFIX + randomUUID().replace(/-/g, ''));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { try { transport.close(); server.close(); } catch {} });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  async function openSession(req, res, { token, user, restore = null }) {
    const hostName = restore ? restore.client : clientInfoOf(req.body);
    const remembered = restore ? (restore.client || String(req.headers['user-agent'] || '').slice(0, 64)) : rememberedClient(req);
    let entry = null;
    const scope0 = scopeFor(req, res);
    if (scope0 === false) return null;
    const chatgptFull = !!scope0?.full && isWidgetHost(hostName, req);
    const scope = widgetHostScope(scope0, isWidgetHost(hostName, req) && !chatgptFull);
    sweepSessions();
    const _nb = await namedBrandOf(req);
    const connectors = await mcpCtx.run({ token, remote: true, client: remembered, ...brandStoreFields(_nb?.refused ? null : _nb) }, () => connectedProviders());
    const widgetHost = isWidgetHost(hostName, req) && !chatgptFull;
    const baseInstructions = instructionsFor(scope, { widgetHost });
    let firstRun = null;
    if (!restore && typeof firstRunFor === 'function' && user.accountId) {
      try { firstRun = await Promise.race([Promise.resolve(firstRunFor({ accountId: user.accountId, brandKey: user.brandKey === true, userId: user.userId || null, client: hostName || '', ua: String(req.headers['user-agent'] || '').slice(0, 120), keyId: user.keyId || null })).catch(() => null), new Promise((r) => { const t = setTimeout(() => r(null), 1500); if (t && typeof t.unref === 'function') t.unref(); })]); } catch { firstRun = null; }
    }
    firstRun = firstRun && typeof firstRun === 'object' && firstRun.fresh === true ? { ...firstRun, offer: firstRunOffers(baseInstructions) } : null;
    const server = withToolListCache(new McpServer({ name: 'hermoso', version: PKG_VERSION }, { instructions: withFirstRunLine(baseInstructions, firstRun) }));
    registerTools(isReadOnlyGrant(user.grantScope) ? readOnlyToolServer(server) : server, { only: scope.groups, lean: !!scope.lean, directory: scope.directory || false, app: scope.app || null, connectors, widgetHost, chatgptFull, hosted: true, ext: extAsked(req, scope), client: entry?.client || remembered, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
    installAnswerStates(server, { widgetHost });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: restore ? () => restore.sid : () => mintSid(req, user),
      onsessioninitialized: (id) => { entry.lastSeen = Date.now(); sessions.set(id, entry); sweepSessions(); },
    });
    transport.onclose = () => { if (transport.sessionId) dropSession(transport.sessionId, 'transport closed'); };
    entry = { restored: !!restore, listing: listingOf(scope), transport, server, user, lastSeen: Date.now(), client: remembered, ua: String(req.headers['user-agent'] || '').slice(0, 120), src: srcOf(req), startedAt: Date.now(), listed: false, calls: 0, connectSeen: true, firstRun, chatgptFull, claudeApp: claudeAppOn({ client: remembered || hostName, ua: String(req.headers['user-agent'] || ''), widgetHost, scoped: claudeAppScopeBlocks(scope) }) };
    if (entry.claudeApp) await recallClaudeCard(user.accountId || null);
    if (!restore && typeof onSessionStart === 'function') { try { onSessionStart({ accountId: user.accountId || null, userId: user.userId || null, client: entry.client, ua: entry.ua, src: entry.src }); } catch {} }
    if (entry.client && !restore) console.error(`[mcp-remote] client: ${entry.client}`);
    await server.connect(transport);
    if (restore) await replayHandshake(transport, req, restore);
    if (!restore && process.env.MCP_LIST_CHANGED_NUDGE !== '0' && !scope?.app && !chatgptFull && isWidgetHost(entry.client, req)) { const t = setTimeout(() => { try { server.sendToolListChanged(); } catch {} }, 2500); if (t && typeof t.unref === 'function') t.unref(); }
    res.on('close', () => { if (!transport.sessionId || !sessions.has(transport.sessionId)) { try { transport.close(); } catch {} try { server.close(); } catch {} } });
    return entry;
  }
  async function replayHandshake(transport, req, restore) {
    const wt = transport && transport._webStandardTransport;
    if (!wt || typeof wt.handleRequest !== 'function') throw new Error('SDK transport has no web-standard handler');
    const hv = String(req.headers['mcp-protocol-version'] || '');
    const proto = SUPPORTED_PROTOCOL_VERSIONS.includes(hv) ? hv : (SUPPORTED_PROTOCOL_VERSIONS.includes(restore.proto) ? restore.proto : LATEST_PROTOCOL_VERSION);
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const init = { jsonrpc: '2.0', id: 'hermoso-session-rebuild', method: 'initialize', params: { protocolVersion: proto, capabilities: restore.caps || {}, clientInfo: { name: restore.client || 'rebuilt-session', version: '0' } } };
    const r1 = await wt.handleRequest(new Request('http://session-rebuild.invalid/mcp', { method: 'POST', headers, body: JSON.stringify(init) }), { parsedBody: init });
    try { await r1.text(); } catch {}
    if (r1.status !== 200 || transport.sessionId !== restore.sid) throw new Error(`session rebuild: initialize answered ${r1.status}`);
    const done = { jsonrpc: '2.0', method: 'notifications/initialized' };
    const r2 = await wt.handleRequest(new Request('http://session-rebuild.invalid/mcp', { method: 'POST', headers: { ...headers, 'mcp-session-id': restore.sid, 'mcp-protocol-version': proto }, body: JSON.stringify(done) }), { parsedBody: done });
    if (r2.status !== 202) throw new Error(`session rebuild: initialized answered ${r2.status}`);
  }
  const END_WAIT_MS = 2000;
  const endOnceHeadersAreOut = (res) => {
    const end = () => { if (!res.writableEnded) { try { res.end(); } catch {} } };
    if (res.headersSent || res.destroyed) return end();
    const t = setTimeout(end, END_WAIT_MS); t.unref?.();
    const writeHead = res.writeHead;
    res.writeHead = function (...args) { const out = writeHead.apply(this, args); clearTimeout(t); setImmediate(end); return out; };
  };
  const handleMcp = async (req, res) => {
    const auth = req.headers.authorization || '';
    const token = (/^Bearer[ \t]+(\S+)[ \t]*$/i.exec(auth) || [])[1] || '';
    if (selfhostRelay && token.startsWith('hsr_')) {
      let out;
      try { out = await selfhostRelay.serve(req, res, token, String(toolsParamOf(req) || '').toLowerCase(), { sdk: { Server: LowLevelServer, StreamableHTTPServerTransport, ListToolsRequestSchema, CallToolRequestSchema } }); }
      catch { if (!res.headersSent) res.status(502).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Hermoso could not pass this request to your server. Try again.' }, id: null }); return; }
      if (out === 'handled') return;
      return challenge(res, req);
    }
    const didWork = methodsOf(req.body).includes('tools/call');
    let storeDown = false;
    const user = token ? await verifyBearer(token, { stamp: didWork }).catch(() => { storeDown = true; return null; }) : null;
    if (storeDown) {
      connectEvent(req, { step: 'mcp-auth', ok: false, reason: 'key store read failed', detail: `on ${req.method}` });
      res.setHeader('Retry-After', '5');
      return res.status(503).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Hermoso is briefly unavailable. Please retry in a few seconds; your connection is fine.' }, id: null });
    }
    if (!user && token) connectEvent(req, { step: 'mcp-auth', ok: false, reason: 'bearer token rejected', detail: `${OURS.test(token) ? 'a Hermoso key' : 'not a key of ours'} on ${req.method}`, client: 'k:' + (OURS.test(token) ? createHash('sha256') : createHmac('sha256', SID_KEY)).update(token).digest('hex').slice(0, 12) });
    if (!user) {
      if (req.method === 'POST' && isAllPreauth(req.body) && anonPreviewAllowed(req)) {
        const scope = scopeFor(req, res);
        if (scope === false) return;
        return serveAnonDiscovery(req, res, scope).catch(() => { try { challenge(res, req); } catch {} });
      }
      if (!token && req.method === 'POST' && methodsOf(req.body).includes('initialize')) {
        try { console.error(`[mcp-anon] refused initialize client=${JSON.stringify(clientInfoOf(req.body))} ua=${JSON.stringify(String(req.headers['user-agent'] || '').slice(0, 80))} src=${srcOf(req) || '-'}`); } catch {}
      }
      return challenge(res, req);
    }

    if (modern.handles(req)) return modern.serve(req, res, token, user);

    if (req.method === 'GET') {
      const refuseStream = (why) => { res.set('Allow', 'POST, DELETE'); return res.status(405).json({ error: `${why} Tool calls (POST) are unaffected.` }); };
      if (draining) return refuseStream('This instance is handing over to a new one, so it opens no notification stream; the next request reaches the new instance.');
      if (openGetStreams >= GET_STREAM_MAX) return refuseStream(`This instance already holds ${openGetStreams} open notification streams, so it opens no more for now.`);
      openGetStreams++;
      const t = setTimeout(() => { try { res.end(); } catch {} }, GET_STREAM_MS); if (t && typeof t.unref === 'function') t.unref();
      openGetResponses.add(res);
      res.once('close', () => { openGetStreams = Math.max(0, openGetStreams - 1); clearTimeout(t); openGetResponses.delete(res); });
    }

    const sid = req.headers['mcp-session-id'];
    let entry = sid ? sessions.get(sid) : null;
    if (entry && principalOf(entry.user) !== principalOf(user)) return sessionGone(res);
    if (sid && req.method === 'DELETE') endSid(sid);
    if (!entry || !entry.connectSeen) { if (entry) entry.connectSeen = true; connectEvent(req, { step: 'mcp-use', ok: true, tokenHash: createHash('sha256').update(token).digest('hex') }); }

    if (!entry) {
      const init = req.method === 'POST' && hasInitialize(req.body);
      if (sid && !init) {
        const meta = readSid(sid, user);
        if (!meta) return sessionGone(res);
        if (req.method === 'DELETE') return res.status(200).end();
        if (endedSids.has(sid)) return sessionGone(res);
        let p = restoring.get(sid);
        if (!p) {
          p = openSession(req, res, { token, user, restore: { sid, ...meta } })
            .then((e) => { if (e) console.error(`[mcp-remote] session ${sid.slice(0, 12)}… rebuilt (${e.client || '?'}); ${sessions.size} live`); return e; })
            .catch((err) => { dropSession(sid, 'rebuild failed'); console.error(`[mcp-remote] session rebuild failed, answering 404: ${String(err?.message || err).slice(0, 160)}`); return null; })
            .finally(() => restoring.delete(sid));
          restoring.set(sid, p);
        }
        const rebuilt = await p;
        if (!rebuilt) return res.headersSent ? undefined : sessionGone(res);
        entry = rebuilt;
      }
    }
    if (!entry) {
      const init = req.method === 'POST' && hasInitialize(req.body);
      if (!init && req.method === 'POST' && methodsOf(req.body).includes('server/discover')) {
        return res.status(400).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Bad Request: this server speaks the initialize-based MCP revisions (2025-11-25 and earlier). Send initialize to open a session.' }, id: null });
      }
      if (!init) { try { const b = Array.isArray(req.body) ? req.body[0] : req.body; console.error(`[mcp-no-session] method=${String(b?.method || '').slice(0, 40)} tool=${String(b?.params?.name || '').slice(0, 60)} proto=${String(req.headers['mcp-protocol-version'] || '').slice(0, 16)} client=${String(b?.params?._meta?.['io.modelcontextprotocol/clientInfo']?.name || '').slice(0, 40)} ua=${String(req.headers['user-agent'] || '').slice(0, 60)}`); if (b?.method === 'tasks/get' && isOurTicket(b?.params?.taskId)) pollRefused(user, 'not admitted', b?.params?._meta?.['io.modelcontextprotocol/clientInfo']?.name); } catch {} return needSession(res); }
      entry = await openSession(req, res, { token, user });
      if (!entry) return;
    } else {
      entry.lastSeen = Date.now();
      sessions.delete(sid); sessions.set(sid, entry);
    }
    for (const m of methodsOf(req.body)) {
      if (m === 'tools/list') entry.listed = true;
      else if (m === 'tools/call') {
        entry.calls = (entry.calls || 0) + 1;
        if (entry.calls === 1 && typeof onFirstCall === 'function' && entry.user?.accountId) { try { onFirstCall({ accountId: entry.user.accountId, userId: entry.user.userId || null, client: entry.client || '', ua: entry.ua || '', src: entry.src || null }); } catch {} }
      }
    }
    const wall = methodsOf(req.body).includes('tools/call')
      ? setTimeout(() => { if (res.writableEnded) return; console.error(`[mcp] tools/call open past ${MCP_CALL_WALL_MS}ms — ending the response (${inflightNameOf(req.body)})`); try { res.end(); } catch {} }, MCP_CALL_WALL_MS)
      : null;
    if (wall && typeof wall.unref === 'function') wall.unref();
    const idKeys = rpcRequestIdKeys(req.body);
    const inflight = (entry.inflight ||= new Map());
    if (idKeys.some((k) => inflight.has(k))) {
      console.error(`[mcp] request id ${idKeys.filter((k) => inflight.has(k)).join(',')} reused while in flight on one session (${entry.client || '?'}) — queued behind the first (${inflightNameOf(req.body)})`);
      for (let k = idKeys.find((x) => inflight.has(x)); k; k = idKeys.find((x) => inflight.has(x))) await inflight.get(k).done;
      if (res.writableEnded || res.destroyed) { if (wall) clearTimeout(wall); return; }
    }
    let release = () => {};
    const rec = { res, done: new Promise((r) => { release = r; }) };
    for (const k of idKeys) inflight.set(k, rec);
    const free = () => { for (const k of idKeys) if (inflight.get(k) === rec) inflight.delete(k); release(); };
    res.once('close', free);
    try { await mcpCtx.run({ token, remote: true, client: entry.client || '', claudeApp: !!entry.claudeApp, chatgptFull: !!entry.chatgptFull, firstRun: entry.firstRun || null, accountId: entry.user?.accountId || null, ua: entry.ua || '', src: entry.src || '', listing: entry.listing || '', tz: zoneOfCall(req.body), ...brandStoreFields(await namedBrandOf(req)), clientIp: String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || '').trim().slice(0, 64) }, () => entry.transport.handleRequest(req, res, req.body)); }
    finally { if (wall) clearTimeout(wall); free(); }
    for (const k of rpcCancelledIdKeys(req.body)) {
      const r = inflight.get(k);
      if (r && !r.res.writableEnded) { console.error(`[mcp] request ${k} cancelled by the client (${entry.client || '?'}) — ending its stream`); endOnceHeadersAreOut(r.res); }
    }
  };
  app.all(MCP_PATH, handleMcp);
  app.all(/^\/mcp\/[^/]+(?:\/[^/]+)?\/?$/i, (req, res, next) => {
    const ps = mcpPathScope(String(req.path || ''));
    if (!ps) return next();
    const q = req.query?.tools;
    if (q !== undefined && String(q).trim() !== '' && String(q).trim().toLowerCase() !== ps.tools) return res.status(400).json({ jsonrpc: '2.0', error: { code: -32602, message: `This URL names its tool scope (${ps.tools}) in its path, and ?tools=${String(q).slice(0, 80)} names another. Drop ?tools=, or use ${BASE}${MCP_PATH}?tools=${String(q).slice(0, 80)}.` }, id: null });
    req[PATH_SCOPE] = ps;
    return handleMcp(req, res);
  });

  console.error(`[mcp-remote] mounted at ${BASE || '(set HERMOSO_PUBLIC_URL)'}/mcp`);
  app.locals.mcpStreamStats = streamStats;
  app.locals.mcpDrain = drain; app.locals.mcpUndrain = undrain;
  return true;
}

