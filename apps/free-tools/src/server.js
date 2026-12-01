import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { toolBySlug } from './catalog.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 15 * 1024 * 1024;
const MAX_TEXT = 8000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

export class InputError extends Error {}

const isHttp = (s) => { try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };

export function validateInputs(tool, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const f of tool.inputs) {
    let val = src[f.name];
    if (val == null || (typeof val === 'string' && val.trim() === '')) {
      if (f.required) throw new InputError(`${f.label} is required.`);
      if (f.default !== undefined) out[f.name] = f.default;
      continue;
    }
    if (f.type === 'number') {
      const n = Number(val);
      if (!Number.isFinite(n)) throw new InputError(`${f.label} must be a number.`);
      out[f.name] = n; continue;
    }
    if (typeof val !== 'string') throw new InputError(`${f.label} must be text.`);
    val = val.trim();
    if (f.type === 'select') {
      if (!f.options.some((o) => o.value === val)) throw new InputError(`${f.label} must be one of the listed options.`);
    } else if (f.type === 'url') {
      const withScheme = /^https?:\/\//i.test(val) ? val : 'https://' + val;
      if (!isHttp(withScheme)) throw new InputError(`${f.label} must be a web link.`);
      val = withScheme;
    } else if (f.type === 'image') {
      if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(val) && !isHttp(val)) throw new InputError(`${f.label} must be an uploaded picture or an image link.`);
    } else if (val.length > MAX_TEXT) {
      throw new InputError(`${f.label} is too long. Keep it under ${MAX_TEXT} characters.`);
    }
    out[f.name] = val;
  }
  return out;
}

function textOf(r) {
  if (typeof r === 'string') return r;
  const t = r?.text ?? r?.content;
  if (Array.isArray(t)) return t.map((b) => (typeof b === 'string' ? b : b?.text || '')).join('');
  return typeof t === 'string' ? t : '';
}
function jsonOf(r) {
  const j = r?.json ?? r?.output;
  if (j && typeof j === 'object') return j;
  const t = textOf(r).trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try { return JSON.parse(t); } catch { return null; }
}
const firstUrl = (x) => (typeof x === 'string' ? x : x?.url || null);
const imageOf = (r) => firstUrl(typeof r === 'string' ? r : r?.url ?? r?.image ?? r?.images?.[0]);
const videoOf = (r) => firstUrl(typeof r === 'string' ? r : r?.url ?? r?.video ?? r?.videos?.[0]);
const val = (x, i) => (typeof x === 'function' ? x(i) : x);

export async function runTool(tool, inputs, providers) {
  const run = tool.run;
  if (tool.kind === 'text') {
    const r = await providers.text.complete({ system: run.system, messages: [{ role: 'user', content: run.user(inputs) }], schema: run.schema });
    if (run.schema) {
      const json = jsonOf(r);
      if (json) return { json };
    }
    const text = textOf(r);
    if (!text) throw new Error('The model returned nothing.');
    return { text };
  }
  if (tool.kind === 'image') {
    const r = await providers.image.generate({ prompt: run.prompt(inputs), refs: (run.refs ? run.refs(inputs) : []).filter(Boolean), aspect: val(run.aspect, inputs) });
    const image = imageOf(r);
    if (!image) throw new Error('No picture came back.');
    return { image };
  }
  if (tool.kind === 'video') {
    const r = await providers.video.generate({ prompt: run.prompt(inputs), refImage: val(run.refImage, inputs) || undefined, durationSeconds: run.durationSeconds, aspect: val(run.aspect, inputs) });
    const video = videoOf(r);
    if (!video) throw new Error('No video came back.');
    return { video };
  }
  throw new InputError('This tool runs in your browser.');
}

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': typeof body === 'object' && !Buffer.isBuffer(body) ? TYPES['.json'] : 'text/plain; charset=utf-8', ...headers });
  res.end(data);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new InputError('The request is too large. Try a smaller picture.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new InputError('The request body must be JSON.')); } });
    req.on('error', reject);
  });
}
function clientIp(req, trustProxy) {
  if (trustProxy) { const f = req.headers['x-forwarded-for']; if (f) return String(f).split(',')[0].trim(); }
  return req.socket?.remoteAddress || '';
}

const NOOP_HOOKS = {
  abuse: { check: async () => ({ allow: true }) },
  billing: { reserve: async () => ({ ok: true, holdId: null }), settle: async () => {}, release: async () => {} },
};

/**
 * createApp({providers, hooks, distDir, trustProxy, cors}) -> (req, res) => void
 * Anything not injected falls back to @hermoso/core, loaded on first use.
 */
/**
 * The free tools as a node:http handler. `token`, when set, is required (Authorization: Bearer <token>) on every AI
 * tool call, because those run on your model keys; the pages and the health check stay public.
 */
export function createApp({ providers, hooks, distDir = join(HERE, '..', 'dist'), trustProxy = false, cors = '*', token = '' } = {}) {
  let core = null;
  async function deps() {
    if ((!providers || !hooks) && !core) core = await import('@hermoso/core');
    const h = hooks || core.hooks || {};
    return {
      providers: providers || core.providers,
      hooks: { abuse: h.abuse || NOOP_HOOKS.abuse, billing: h.billing || NOOP_HOOKS.billing },
    };
  }
  const corsHeaders = cors ? { 'access-control-allow-origin': cors, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization' } : {};
  const tokenOk = (req) => {
    if (!token) return true;
    const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    const want = Buffer.from(String(token));
    return got.length === want.length && timingSafeEqual(got, want);
  };

  async function api(req, res, path) {
    if (req.method === 'OPTIONS') return send(res, 204, '', corsHeaders);
    if (path === '/api/tools/health') return send(res, 200, { ok: true }, corsHeaders);
    const m = /^\/api\/tools\/([a-z0-9-]+)\/?$/.exec(path);
    if (!m) return send(res, 404, { error: 'Not found.' }, corsHeaders);
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' }, { ...corsHeaders, allow: 'POST' });
    if (!tokenOk(req)) return send(res, 401, { error: 'This server needs its token for the AI tools (Authorization: Bearer <token>).' }, { ...corsHeaders, 'www-authenticate': 'Bearer' });
    const tool = toolBySlug(m[1]);
    if (!tool) return send(res, 404, { error: 'No tool with that name.' }, corsHeaders);
    if (tool.kind === 'browser') return send(res, 400, { error: 'This tool runs in your browser. Open its page to use it.' }, corsHeaders);

    let inputs;
    try { const body = await readJson(req); inputs = validateInputs(tool, body.inputs ?? body); }
    catch (e) { return send(res, e.status || 400, { error: e instanceof InputError ? e.message : 'Bad request.' }, corsHeaders); }

    let d;
    try { d = await deps(); } catch { return send(res, 503, { error: 'No model provider is set up. See the README for how to connect one.' }, corsHeaders); }

    const verdict = await d.hooks.abuse.check({ event: 'free-tool', ip: clientIp(req, trustProxy), meta: { slug: tool.slug } });
    if (verdict && verdict.allow === false) return send(res, 429, { error: verdict.reason || 'Too many requests. Try again later.' }, corsHeaders);

    const hold = await d.hooks.billing.reserve({ op: 'free-tool.' + tool.kind, units: { calls: 1 }, meta: { slug: tool.slug } });
    if (hold && hold.ok === false) return send(res, 402, { error: hold.reason || 'This request could not be started.' }, corsHeaders);
    const holdId = hold ? hold.holdId : null;
    try {
      const out = await runTool(tool, inputs, d.providers);
      await d.hooks.billing.settle(holdId, { units: { calls: 1 } });
      return send(res, 200, { ok: true, kind: tool.kind, slug: tool.slug, ...out }, corsHeaders);
    } catch (e) {
      try { await d.hooks.billing.release(holdId); } catch {  }
      return send(res, 502, { error: 'The tool could not finish. Please try again.', detail: String(e && e.message || e).slice(0, 300) }, corsHeaders);
    }
  }

  async function serveStatic(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD' });
    let rel;
    try { rel = decodeURIComponent(path); } catch { return send(res, 400, 'Bad path'); }
    const file = normalize(join(distDir, rel));
    if (file !== distDir && !file.startsWith(distDir + sep)) return send(res, 403, 'Forbidden');
    let target = file;
    try {
      const s = await stat(file);
      if (s.isDirectory()) {
        if (!path.endsWith('/')) { res.writeHead(301, { location: path + '/' }); return res.end(); }
        target = join(file, 'index.html');
      }
      const body = await readFile(target);
      res.writeHead(200, { 'content-type': TYPES[extname(target)] || 'application/octet-stream' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      try { const nf = await readFile(join(distDir, '404.html')); res.writeHead(404, { 'content-type': TYPES['.html'] }); return res.end(nf); }
      catch { return send(res, 404, 'Not found. If you have not built the site yet, run: npm run build'); }
    }
  }

  return function handler(req, res) {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    const p = path.startsWith('/api/') ? api(req, res, path) : serveStatic(req, res, path);
    p.catch(() => { if (!res.headersSent) send(res, 500, { error: 'Something went wrong.' }); else res.end(); });
  };
}
