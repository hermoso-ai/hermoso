
export class AdsError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'AdsError';
    this.kind = kind;
    Object.assign(this, extra);
  }

  toJSON() {
    const out = { error: this.message, kind: this.kind };
    for (const k of ['platform', 'op', 'status', 'code', 'field', 'max', 'length', 'retryAfter', 'vendor', 'hint']) {
      if (this[k] !== undefined) out[k] = this[k];
    }
    return out;
  }
}

export const isAdsError = (e) => e instanceof AdsError || e?.name === 'AdsError';

/** Map an HTTP status to a default kind; platforms refine this with their own body parsing. */
export function kindForStatus(status) {
  if (status === 401) return 'auth';
  if (status === 403) return 'permission';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limit';
  if (status === 400 || status === 409 || status === 422) return 'validation';
  return 'vendor';
}
