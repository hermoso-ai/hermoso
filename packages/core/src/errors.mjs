export class HermosoError extends Error {
  /**
   * @param {string} message  a sentence a person can act on
   * @param {object} [o]
   * @param {string} [o.code]     stable machine code, e.g. 'not_configured', 'unsupported', 'blocked_host'
   * @param {number} [o.status]   HTTP status when the error came from (or maps to) one
   * @param {string} [o.type]     the Hermoso API error family when it came from the hosted API
   * @param {string} [o.param]    the offending field
   * @param {string} [o.provider] which provider adapter raised it
   * @param {boolean} [o.retryable]
   */
  constructor(message, { code = 'error', status, type, param, provider, retryable, requestId, cause, details } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'HermosoError';
    this.code = code;
    if (status !== undefined) this.status = status;
    if (type) this.type = type;
    if (param) this.param = param;
    if (provider) this.provider = provider;
    if (retryable !== undefined) this.retryable = retryable;
    if (requestId) this.requestId = requestId;
    if (details) this.details = details;
  }
}
export const isHermosoError = (e) => e instanceof HermosoError;
