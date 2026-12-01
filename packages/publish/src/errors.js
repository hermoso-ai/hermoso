
export class PublishError extends Error {
  constructor(message, { status = 400, code = '', publishedNothing = false, unresolved = false, userInput = false, cause, retryable = false, platform = '' } = {}) {
    super(message);
    this.name = 'PublishError';
    this.status = status;
    if (code) this.code = code;
    if (publishedNothing) this.publishedNothing = true;
    if (unresolved) this.unresolved = true;
    if (userInput) this.userInput = true;
    if (retryable) this.retryable = true;
    if (platform) this.platform = platform;
    if (cause) this.cause = cause;
  }
}

export const userError = (message, extra = {}) => new PublishError(message, { status: 400, userInput: true, publishedNothing: true, ...extra });

/** Network failures that happen before a request leaves this process: nothing could have been posted. */
export const CLEAN_NETWORK_RE = /\b(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ERR_INVALID_URL|blocked_host|bad_body|bad_url)\b/i;

const META_THROTTLE = new Set([4, 17, 32, 613]);
const META_TRANSIENT = new Set([1, 2, 341]);

/** True when a Graph API error says the failure is temporary, i.e. it may sit on top of a write that landed. */
export function metaTransient(body) {
  const e = body?.error;
  if (!e) return false;
  if (e.is_transient === true) return true;
  const c = Number(e.code);
  return META_THROTTLE.has(c) || META_TRANSIENT.has(c) || (c >= 80000 && c <= 80014);
}

/**
 * Classify a throw from a publish attempt.
 * @param {Error} err
 * @param {{sent?: boolean}} [stage] the publish stage; when the publishing call was never reached the answer is 'failed'
 * @returns {'failed'|'unknown'}
 */
export function failureKind(err = {}, stage = null) {
  if (err.publishedNothing === true) return 'failed';
  if (err.unresolved === true) return 'unknown';
  if (err.userInput === true) return 'failed';
  if (stage && stage.tracked && stage.sent !== true) return 'failed';
  if (metaTransient(err.body)) return 'unknown';
  const status = Number(err.status || 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return 'failed';
  const code = String(err.code || err.cause?.code || '');
  if (CLEAN_NETWORK_RE.test(code) || CLEAN_NETWORK_RE.test(String(err.message || ''))) return 'failed';
  return 'unknown';
}

/** Whether a 'failed' attempt is worth an automatic retry (nothing posted AND the cause is temporary). */
export function retryableFailure(err = {}) {
  if (err.userInput) return false;
  if (err.retryable === true) return true;
  const status = Number(err.status || 0);
  if (status === 429 || status === 408 || status >= 500) return true;
  const code = String(err.code || err.cause?.code || '');
  return CLEAN_NETWORK_RE.test(code);
}

/**
 * Two-step platforms (Instagram, Threads) create a container first and publish it second. An unclean answer on the
 * container step cannot have produced a post, so it is reported as a clean failure in plain words.
 */
export function containerStepFailure(err, platform) {
  if (failureKind(err) !== 'unknown') return err;
  return new PublishError(`${platform} answered with an error while preparing this post, before the step that publishes it, so nothing was posted. It is safe to try again.`,
    { status: 502, publishedNothing: true, retryable: true, cause: err, platform });
}

/** The sentence for an attempt whose outcome is unresolved. Never "it failed", never "it worked". */
export function unknownAdvice({ channel = '', key = '', stale = false, startedAt = 0, now = Date.now() } = {}) {
  const where = channel ? ` on ${channel}` : '';
  const how = stale
    ? `was started ${Math.round((now - startedAt) / 60000)} min ago and the worker running it stopped before it reported back`
    : 'was sent and did not come back with an answer';
  return `A publish${where} ${how}, so it may well be live. Nothing has been posted a second time. Check the account first: if the post is there, you are done${key ? ` (idempotency key ${key})` : ''}. If it is not there, publish again with allowDuplicate: true. Retrying blindly is what puts the same post out twice.`;
}
