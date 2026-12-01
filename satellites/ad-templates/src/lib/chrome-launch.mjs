
export const LAUNCH_FLAKE_RE = /Timed out after \d+ ?ms while waiting for the WS endpoint|Failed to launch the browser process|Browser (?:process )?(?:closed|exited) (?:unexpectedly|before)|ECONNRESET|socket hang up|Target closed/i;

export const LAUNCH_ATTEMPTS = 2;
export const LAUNCH_RETRY_TIMEOUT_MS = 45000;
export const LAUNCH_RETRY_DELAY_MS = 1500;
export const LAUNCH_CONCURRENCY = 2;

export const LAUNCH_FAILED_TEXT = 'The video renderer (headless Chrome) could not start just now, so nothing was made. The problem is with the renderer, not with your design. Please run it again in a moment.';

export function isLaunchFlake(err) {
  return LAUNCH_FLAKE_RE.test(String(err?.message || err || ''));
}

/** A counting semaphore. `run(fn)` waits for a slot, runs fn, and always frees the slot. */
export function createLaunchGate(max = LAUNCH_CONCURRENCY) {
  let active = 0;
  const waiting = [];
  const release = () => { active--; const next = waiting.shift(); if (next) next(); };
  return {
    get active() { return active; },
    get waiting() { return waiting.length; },
    async run(fn) {
      if (active >= max) await new Promise((r) => waiting.push(r));
      active++;
      try { return await fn(); } finally { release(); }
    },
  };
}

export const sharedLaunchGate = createLaunchGate(LAUNCH_CONCURRENCY);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Launch through `launch(opts)` with the shared gate and one bounded retry of a start-up flake.
 * Returns whatever `launch` returns (the browser). Throws the original error for anything that is not a start-up
 * flake, and a plain 503 (`_launchFailed: true`, original on `cause`) when both starts flaked.
 */
export async function launchWithRetry(launch, opts = {}, { gate = sharedLaunchGate, attempts = LAUNCH_ATTEMPTS, retryTimeoutMs = LAUNCH_RETRY_TIMEOUT_MS, delayMs = LAUNCH_RETRY_DELAY_MS, wait = sleep, log = console.warn } = {}) {
  let last = null;
  for (let i = 0; i < attempts; i++) {
    const o = i === 0 ? opts : { ...opts, timeout: Math.max(Number(opts.timeout) || 0, retryTimeoutMs) };
    try {
      return await gate.run(() => launch(o));
    } catch (e) {
      if (!isLaunchFlake(e)) throw e;
      last = e;
      try { log(`[chrome-launch] start ${i + 1}/${attempts} failed: ${String(e?.message || e).slice(0, 160)}`); } catch {}
      if (i + 1 < attempts) await wait(delayMs);
    }
  }
  throw Object.assign(new Error(LAUNCH_FAILED_TEXT), { status: 503, _launchFailed: true, cause: last });
}
