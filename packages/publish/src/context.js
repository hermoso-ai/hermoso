
import { memoryKv, blobKv } from './kv.js';

const NOOP_HOOKS = Object.freeze({
  billing: {
    reserve: async () => ({ ok: true, holdId: null }),
    settle: async () => {},
    release: async () => {},
  },
  abuse: { check: async () => ({ allow: true }) },
  audit: { record: async () => {} },
});

let corePromise = null;
async function loadCore() {
  if (!corePromise) corePromise = import('@hermoso/core').catch(() => ({}));
  return corePromise;
}

const instance = (v, probe) => (typeof v === 'function' && !(probe in v) ? v() : v);

/**
 * @param {object} [o]
 * @param {object} [o.credentials]  credentialStore: get(accountId, provider) / set / delete
 * @param {object} [o.queue]        job queue: enqueue / claim / complete / fail
 * @param {object} [o.kv]           key-value state: get(key) / set(key, value) / delete(key)
 * @param {Function} [o.fetch]      fetch-compatible function (defaults to core fetchSafe, which is SSRF-guarded)
 * @param {object} [o.hooks]        billing / abuse / audit hooks
 * @param {object} [o.providers]    core providers (providers.text.complete is used for AI replies)
 * @param {() => number} [o.now]
 * @param {(ms:number) => Promise<void>} [o.sleep]
 */
export async function createContext(o = {}) {
  const core = await loadCore();
  const fetchImpl = o.fetch || core.fetchSafe || core.http?.fetchSafe;
  const blob = o.blobStore || instance(core.blobStore, 'put');
  return {
    credentials: o.credentials || instance(core.credentialStore || core.connectors?.credentialStore, 'get'),
    queue: o.queue || instance(core.queue || core.jobs?.queue, 'enqueue'),
    kv: o.kv || (blob ? blobKv(blob) : memoryKv()),
    fetch: fetchImpl || (() => { throw new Error('No fetch available: install @hermoso/core (fetchSafe) or pass fetch to createContext().'); }),
    get hooks() { return o.hooks || core.hooks || NOOP_HOOKS; },
    providers: o.providers || core.providers || null,
    now: o.now || (() => Date.now()),
    sleep: o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))),
    log: o.log || { warn: (...a) => console.warn('[publish]', ...a), info: () => {} },
  };
}

export { NOOP_HOOKS };

/**
 * Read the credentials for a channel and pick one account.
 *
 * A credential may hold one account or many (`accounts: [{ id, label, ...fields }]`). When there are several, the
 * caller must say which one; a post never silently goes to "the first" account.
 */
/** The workspace a call uses when it names none ("omit for the default"): HERMOSO_ACCOUNT, else "default". */
export const defaultAccountId = () => (process.env.HERMOSO_ACCOUNT && String(process.env.HERMOSO_ACCOUNT).trim()) || 'default';

export async function channelCredentials(ctx, accountId, provider, accountRef) {
  if (!ctx.credentials?.get) throw Object.assign(new Error('No credential store configured.'), { status: 500 });
  const raw = await ctx.credentials.get(accountId || defaultAccountId(), provider);
  if (!raw) {
    throw Object.assign(new Error(`${provider} is not connected for this account. Add your app credentials (see https://github.com/hermoso-ai/hermoso/blob/main/packages/publish/docs/bring-your-own-app.md). Nothing was published.`),
      { status: 401, connector: provider, publishedNothing: true, userInput: true });
  }
  return pickAccount(raw, accountRef, provider);
}

export function pickAccount(raw, accountRef, provider = 'this channel') {
  const list = Array.isArray(raw.accounts) ? raw.accounts : null;
  if (!list) return raw;
  const { accounts, ...shared } = raw;
  const ref = accountRef == null ? '' : String(accountRef).trim().replace(/^@/, '').toLowerCase();
  if (!ref) {
    if (list.length === 1) return { ...shared, ...list[0] };
    const names = list.map((a) => a.label || a.id).join(', ');
    throw Object.assign(new Error(`${provider} has ${list.length} connected accounts (${names}). Say which one with accountRef. Nothing was published.`),
      { status: 400, userInput: true, publishedNothing: true, code: 'ACCOUNT_AMBIGUOUS' });
  }
  const hit = list.find((a) => String(a.id).toLowerCase() === ref || String(a.label || '').replace(/^@/, '').toLowerCase() === ref);
  if (!hit) {
    throw Object.assign(new Error(`No connected ${provider} account matches "${accountRef}". Nothing was published.`),
      { status: 400, userInput: true, publishedNothing: true, code: 'ACCOUNT_NOT_FOUND' });
  }
  return { ...shared, ...hit };
}
