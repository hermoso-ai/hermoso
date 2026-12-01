import { str, DAY_MS } from './util.js';
import { normEmail } from './address.js';
import { assertStore, createMemoryStore } from './store.js';

export const SUPPRESS_SOURCES = Object.freeze(['manual', 'unsubscribe', 'complaint', 'bounce', 'provider']);
/** A suppression entry from a caller: an address, or a domain written "@example.com". '' when it is neither. */
export function normSuppressEntry(v) {
  const s = str(v).trim().toLowerCase();
  if (/^@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) return s;
  return normEmail(s) || '';
}
/** The entry that suppresses this address (the address itself, then its domain), or null. Pure. */
export function suppressedBy(map, email) {
  const m = map && typeof map === 'object' ? map : {};
  const e = str(email).trim().toLowerCase(); if (!e) return null;
  if (m[e]) return { entry: e, ...m[e] };
  const d = '@' + e.split('@')[1];
  return m[d] ? { entry: d, ...m[d] } : null;
}
const SOURCE_BY_KIND = Object.freeze({ hard_bounce: 'bounce', complaint: 'complaint', unsubscribed: 'unsubscribe', suppressed: 'provider' });
/** The soft-bounce memory: how long one is remembered, and the default window a bulk send skips a soft-bounced address. */
export const SOFT_KEEP_MS = 30 * DAY_MS, SOFT_SKIP_MS = 14 * DAY_MS, SOFT_MAX = 5000;

/**
 * createSuppressionList({ store, key, softToHard })
 *   softToHard: null (default: a soft bounce NEVER suppresses) or { count, spanDays } — suppress an address after
 *   `count` soft bounces spread over at least `spanDays` days (a mailbox that has stayed full for weeks).
 */
export function createSuppressionList({ store = createMemoryStore(), key = 'email:suppression', softToHard = null, now: clock = () => Date.now() } = {}) {
  assertStore(store, 'The suppression list');
  const read = async () => { const v = await store.get(key); return { entries: v?.entries || {}, soft: v?.soft || {} }; };
  const write = (fn) => store.update(key, (cur) => fn({ entries: { ...(cur?.entries || {}) }, soft: { ...(cur?.soft || {}) } }));
  const pruneSoft = (soft, now) => {
    const out = {};
    const rows = Object.entries(soft).map(([k, list]) => [k, (list || []).filter((t) => t > now - SOFT_KEEP_MS)]).filter(([, l]) => l.length)
      .sort((a, b) => Math.max(...b[1]) - Math.max(...a[1])).slice(0, SOFT_MAX);
    for (const [k, l] of rows) out[k] = l;
    return out;
  };
  return {
    /** Add entries. → { added: [entry], skipped: [{ value, why }] }. An existing entry keeps its first source. */
    async add(values, { source = 'manual', reason = '' } = {}) {
      const src = SUPPRESS_SOURCES.includes(source) ? source : 'manual';
      const list = Array.isArray(values) ? values : [values];
      const added = [], skipped = [];
      await write((s) => {
        for (const v of list) {
          const e = normSuppressEntry(v);
          if (!e) { skipped.push({ value: str(v).slice(0, 80), why: 'not an address or an @domain' }); continue; }
          if (s.entries[e]) { skipped.push({ value: e, why: 'already suppressed' }); continue; }
          s.entries[e] = { source: src, ...(reason ? { reason: str(reason).slice(0, 200) } : {}), at: clock() };
          added.push(e);
        }
        return s;
      });
      return { added, skipped };
    },
    async remove(value) { const e = normSuppressEntry(value); let removed = false; await write((s) => { if (s.entries[e]) { delete s.entries[e]; removed = true; } return s; }); return { removed }; },
    /** The entry that suppresses this address, or null. */
    async check(email) { return suppressedBy((await read()).entries, email); },
    /** Every address of `emails` that is suppressed: [{ email, entry, source }]. */
    async filter(emails = []) { const { entries } = await read(); return (emails || []).map((e) => { const s = suppressedBy(entries, e); return s ? { email: str(e).toLowerCase(), ...s } : null; }).filter(Boolean); },
    async list() { return Object.entries((await read()).entries).map(([entry, v]) => ({ entry, ...v })); },
    /** Did this address soft-bounce within `withinMs`? (A bulk send skips it; a one-to-one send does not have to.) */
    async softBouncedRecently(email, { withinMs = SOFT_SKIP_MS, now = clock() } = {}) {
      const l = (await read()).soft[str(email).trim().toLowerCase()] || [];
      return l.some((t) => t > now - withinMs);
    },
    /**
     * Fold one normalized provider event (events.js) or inbound verdict into the list.
     * → { suppressed: boolean, entry?, soft?: boolean, escalated?: boolean }
     */
    async applyEvent(ev) {
      const kind = str(ev?.kind), to = (ev?.to || []).map((x) => str(x).toLowerCase()).filter(Boolean);
      if (!to.length) return { suppressed: false };
      if (SOURCE_BY_KIND[kind]) {
        const r = await this.add(to, { source: SOURCE_BY_KIND[kind], reason: ev.reason || kind });
        return { suppressed: true, entry: r.added[0] || to[0] };
      }
      if (kind !== 'soft_bounce') return { suppressed: false };
      const at = Number(ev.at) || clock();
      let escalate = false;
      await write((s) => {
        for (const e of to) {
          const l = [...(s.soft[e] || []), at].slice(-20);
          s.soft[e] = l;
          if (softToHard && l.length >= softToHard.count && Math.max(...l) - Math.min(...l) >= (softToHard.spanDays || 0) * DAY_MS) escalate = true;
        }
        s.soft = pruneSoft(s.soft, clock());
        return s;
      });
      if (escalate) { await this.add(to, { source: 'bounce', reason: `soft-bounced ${softToHard.count} times over ${softToHard.spanDays} days` }); return { suppressed: true, soft: true, escalated: true, entry: to[0] }; }
      return { suppressed: false, soft: true };
    },
  };
}
