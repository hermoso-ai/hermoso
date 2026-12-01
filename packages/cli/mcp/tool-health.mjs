
export const HEALTH_WINDOW_MS = 60 * 60 * 1000;
export const HEALTH_SAMPLES_MAX = 20;
export const HEALTH_TOOLS_MAX = 400;
export const HEALTH_FAILING_RATE = 0.6;
export const HEALTH_DEGRADED_RATE = 0.25;
export const HEALTH_MIN_CALLS = 3;

const _tools = new Map();

export function recordToolOutcome(name, opts) {
  try {
    const { ok, ms = 0, now = Date.now() } = opts || {};
    const n = String(name || '');
    if (!n) return;
    let arr = _tools.get(n);
    if (arr) _tools.delete(n); else arr = [];
    arr.push({ at: now, ok: !!ok, ms: Number(ms) || 0 });
    if (arr.length > HEALTH_SAMPLES_MAX) arr.splice(0, arr.length - HEALTH_SAMPLES_MAX);
    _tools.set(n, arr);
    while (_tools.size > HEALTH_TOOLS_MAX) _tools.delete(_tools.keys().next().value);
  } catch {   }
}

export function _resetToolHealth() { _tools.clear(); }
export function _healthSize() { return _tools.size; }

export function toolHealth(name, now = Date.now()) {
  const arr = (_tools.get(String(name || '')) || []).filter((s) => now - s.at <= HEALTH_WINDOW_MS);
  if (!arr.length) return { state: 'unseen', calls: 0 };
  const calls = arr.length;
  const failures = arr.filter((s) => !s.ok).length;
  const failRate = failures / calls;
  const times = arr.map((s) => s.ms).filter((m) => m > 0).sort((a, b) => a - b);
  const medianMs = times.length ? times[Math.floor(times.length / 2)] : 0;
  const state = calls >= HEALTH_MIN_CALLS && failRate >= HEALTH_FAILING_RATE ? 'failing'
    : calls >= HEALTH_MIN_CALLS && failRate >= HEALTH_DEGRADED_RATE ? 'degraded'
      : 'healthy';
  return { state, calls, failures, failRate, medianMs };
}

export function healthLabel(h) {
  if (!h || h.state === 'unseen') return 'no recent calls';
  const t = h.medianMs ? `, ~${h.medianMs >= 1000 ? `${(h.medianMs / 1000).toFixed(1)}s` : `${h.medianMs}ms`} typical` : '';
  if (h.state === 'healthy') return `${h.calls}/${h.calls - h.failures} recent calls ok${t}`.replace(/^(\d+)\/(\d+)/, '$2 of $1');
  return `${h.state.toUpperCase()}: ${h.failures} of ${h.calls} recent calls failed${t}`;
}

export function healthPenalty(h, hold = null) {
  let p = 0;
  if (hold) p += 2;
  if (h?.state === 'failing') p += 2;
  else if (h?.state === 'degraded') p += 1;
  return p;
}
