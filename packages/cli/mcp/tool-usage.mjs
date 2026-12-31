import { mcpCtx, toolCtx, brandScope, apiPost, CLI_PKG } from './client.mjs';

const SINK = Symbol.for('hermoso.toolUsageSink');
export function setToolUsageSink(fn) { globalThis[SINK] = typeof fn === 'function' ? fn : null; }

let _localServer = null;
export function noteLocalServer(server) { if (server && typeof server === 'object') _localServer = server; }
const localClient = () => { try { return String(_localServer?.server?.getClientVersion?.()?.name || '').slice(0, 64); } catch { return ''; } };

const NAME_RE = /^[a-z][a-z0-9_]{0,63}$/, WORD_RE = /^[a-z][a-z0-9_]{0,23}$/;
const FLUSH_MS = 15_000, FLUSH_AT = 25, DISTINCT_MAX = 400;
let _buf = new Map(), _n = 0, _timer = null, _hooked = false, _inflight = null;

export function recordToolUsage(tool, { ok = true, answered = false, credits = 0, reason = '', text = '', code = '', status = 0, word = '' } = {}) {
  try {
    const name = String(tool || '');
    if (!NAME_RE.test(name)) return;
    const cr = Number(credits) > 0 ? Math.round(Number(credits) * 10) / 10 : 0;
    const ctx = mcpCtx.getStore();
    const sink = globalThis[SINK];
    if (ctx || sink) {
      if (ctx && typeof sink === 'function') sink({ tool: name, ok: !!ok, answered: !ok && !!answered, credits: cr, accountId: ctx.accountId || null, client: String(ctx.client || ''), ua: String(ctx.ua || ''), surface: ctx.surface || 'hosted', src: String(ctx.src || ''), listing: String(ctx.listing || ''), ...(!ok && !answered ? { reason: String(reason || '').slice(0, 400), text: String(text || '').slice(0, 2000), code: String(code || '').slice(0, 80), status: Number(status) || 0 } : {}) });
      return;
    }
    if (String(process.env.HERMOSO_USAGE || '').toLowerCase() === 'off') return;
    const ans = !ok && !!answered;
    const k = `${name}|${ok ? 1 : ans ? 2 : 0}`;
    let e = _buf.get(k);
    if (!e) { if (_buf.size >= DISTINCT_MAX) return; e = { tool: name, calls: 0, errors: 0, answered: 0, credits: 0 }; _buf.set(k, e); }
    e.calls++; if (ans) e.answered++; else if (!ok) { e.errors++; const w = WORD_RE.test(String(word)) ? String(word) : 'other'; e.why = { ...(e.why || {}), [w]: (e.why?.[w] || 0) + 1 }; } e.credits = Math.round((e.credits + cr) * 10) / 10; _n++;
    if (!_hooked) { _hooked = true; try { process.on('beforeExit', () => { if (_buf.size) flushToolUsage(); }); } catch {} }
    if (_n >= FLUSH_AT) flushToolUsage();
    else if (!_timer) { _timer = setTimeout(() => { _timer = null; flushToolUsage(); }, FLUSH_MS); if (typeof _timer.unref === 'function') _timer.unref(); }
  } catch {}
}

export function flushToolUsage() {
  if (_inflight || !_buf.size) return _inflight || Promise.resolve();
  const calls = [..._buf.values()];
  _buf = new Map(); _n = 0;
  if (_timer) { clearTimeout(_timer); _timer = null; }
  const send = () => apiPost('/api/agent/tool-usage', { client: localClient(), version: CLI_PKG.split('@').pop(), calls });
  _inflight = Promise.resolve().then(() => toolCtx.exit(() => brandScope.exit(send))).catch(() => {}).finally(() => { _inflight = null; });
  return _inflight;
}

export function _toolUsageBuffered() { return [..._buf.values()].map((e) => ({ ...e })); }
