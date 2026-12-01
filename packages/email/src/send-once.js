import crypto from 'node:crypto';
import { str } from './util.js';
import { createMemoryStore } from './store.js';

const addrKey = (a) => { const v = str(a); const m = /<([^>]+)>\s*$/.exec(v); return (m ? m[1] : v).trim().toLowerCase(); };

/** The key for the next send of job `jobId` to these recipients: `mail:<job>:<recipients hash>:<n>`. `seq` is a Map kept per job run. */
export function sendOnceKey({ jobId, seq }, recipients) {
  if (!jobId || !(seq instanceof Map)) return null;
  const list = (Array.isArray(recipients) ? recipients : [recipients]).map(addrKey).filter(Boolean).sort();
  if (!list.length) return null;
  const who = crypto.createHash('sha1').update(list.join(',')).digest('hex').slice(0, 16);
  const n = (seq.get(who) || 0) + 1;
  seq.set(who, n);
  return `mail:${jobId}:${who}:${n}`;
}

/** Did this failed send provably NOT reach anyone? (Then the claim is released and a retry may send.) */
export function emailNotSent(e) {
  if (!e) return false;
  if (e.notSent === true) return true;
  if (e.unknownOutcome === true) return false;
  if (Number(e?.response?.status || e?.status) > 0 && !e.unknownOutcome) return true;
  return /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH)$/.test(str(e?.code));
}

/** A claim store over the package store interface: claim(key) → true (ours) | false (taken); release(key). */
export function createClaimStore({ store = createMemoryStore(), prefix = 'email:claim:', ttlMs = 30 * 86_400_000, now: clock = () => Date.now() } = {}) {
  return {
    async claim(key) {
      let won = false;
      await store.update(prefix + key, (cur) => { if (cur && Number(cur.at) > clock() - ttlMs) return null; won = true; return { at: clock() }; });
      return won;
    },
    async release(key) { if (typeof store.delete === 'function') await store.delete(prefix + key); else await store.set(prefix + key, null); },
    async held(key) { const v = await store.get(prefix + key); return !!(v && Number(v.at) > clock() - ttlMs); },
  };
}

/**
 * Send once. `claim(key)` → true (ours) | false (an earlier run holds it: skip) | null/undefined (could not tell: send).
 * `release(key)` frees it after a send that provably did not happen. `deliver()` is the real send.
 * → deliver()'s result, or { skipped: 'already_sent' }.
 */
export async function sendOnce({ key, claim, release = async () => {}, deliver, notSent = emailNotSent, onSkip = () => {} }) {
  if (!key) return deliver();
  let won = null;
  try { won = await claim(key); } catch { won = null; }
  if (won === false) { try { onSkip(key); } catch {  } return { skipped: 'already_sent' }; }
  try { return await deliver(); }
  catch (e) {
    if (won === true && notSent(e)) { try { await release(key); } catch {  } }
    throw e;
  }
}
