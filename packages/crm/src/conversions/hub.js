import { hooks } from '@hermoso/core';
import { normalizeHubBatch, hubCarryClickIds, hubStoredEvent, hubMergeStored, hubEventView, hubJourney, hubCustomers, hubPaths, hubLtv,
  hubAccuracy, hubAttribute, customerKeyFrom, HUB_MAX_STORED } from './event.js';
import { HUB_PLATFORMS, HUB_NOT_SUPPORTED, hubDestinationCheck, hubDestinationView, hubMapEvent, hubSenderInput, hubDryRunMode, hubReadResult } from './platforms.js';
import { withRetry, isTransientHttpError, parkEntry, claimDue, applyResends, purgeExpired, nextWakeAt, RETRY_DELAY_MS } from './retry.js';
import { conversionError, scrubSecrets } from './util.js';
import { ingestWebhook } from './sources.js';
import { sendMetaConversions } from './destinations/meta.js';
import { sendTikTokEvents } from './destinations/tiktok.js';
import { sendLinkedInConversions } from './destinations/linkedin.js';
import { sendRedditConversions } from './destinations/reddit.js';
import { sendOpenAIConversions } from './destinations/openai.js';
import { sendGoogleAdsConversions } from './destinations/google-ads.js';
import { sendGa4Events } from './destinations/ga4.js';
import { sendHubSpotConversions, sendSalesforceConversions } from './destinations/crm.js';

export const HUB_MAX_DESTINATIONS = 40;

/** platform → async (input) => reply. `input` = hubSenderInput(...) + credentials + { fetch }. */
export const DEFAULT_SENDERS = Object.freeze({
  meta: sendMetaConversions,
  tiktok_ads: sendTikTokEvents,
  linkedin: sendLinkedInConversions,
  reddit_ads: sendRedditConversions,
  openai_ads: sendOpenAIConversions,
  google_ads: sendGoogleAdsConversions,
  google_analytics: sendGa4Events,
  hubspot: sendHubSpotConversions,
  salesforce: sendSalesforceConversions,
});

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/** The default store: a Map, values deep-copied in and out, with a per-key lock. */
export function createMemoryStore() {
  const m = new Map(); const locks = new Map();
  return {
    async get(k) { return clone(m.get(k)); },
    async set(k, v) { m.set(k, clone(v)); },
    async delete(k) { m.delete(k); },
    async withLock(k, fn) {
      const prev = locks.get(k) || Promise.resolve();
      let release; const mine = new Promise((r) => { release = r; });
      locks.set(k, prev.then(() => mine));
      await prev;
      try { return await fn(); } finally { release(); if (locks.get(k) === mine) locks.delete(k); }
    },
  };
}

const deliveryKey = (ev) => `${ev.eventName}|${ev.eventId}`;

/**
 * @param {{store?:object, fetch?:Function, senders?:object, credentials?:Function, now?:()=>number, namespace?:string,
 *          account?:string|null, retry?:{retries?:number, delayMs?:number}, sleep?:(ms:number)=>Promise<void>}} opts
 */
export function createConversionsHub(opts = {}) {
  const store = opts.store || createMemoryStore();
  const fetchImpl = opts.fetch || globalThis.fetch;
  const senders = { ...DEFAULT_SENDERS, ...(opts.senders || {}) };
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const ns = String(opts.namespace || 'default');
  const account = opts.account ?? null;
  const retryOpts = { retries: 1, delayMs: RETRY_DELAY_MS, ...(opts.retry || {}) };
  const sleep = opts.sleep;
  const credentialsOf = typeof opts.credentials === 'function' ? opts.credentials : async ({ destination }) => destination.credentials || {};
  const K = { dest: `conversions.${ns}.destinations`, events: `conversions.${ns}.events`, pending: `conversions.${ns}.pending` };
  const locked = (key, fn) => (typeof store.withLock === 'function' ? store.withLock(key, fn) : fn());
  const readList = async (key, field) => ((await store.get(key)) || {})[field] || [];

  async function addDestination(input = {}) {
    const c = hubDestinationCheck(input, { now: now() });
    if (c.error) throw conversionError(c.error);
    const d = c.destination;
    if (input.credentials && typeof input.credentials === 'object') d.credentials = { ...input.credentials };
    await locked(K.dest, async () => {
      const cur = await readList(K.dest, 'destinations');
      if (cur.length >= HUB_MAX_DESTINATIONS) throw conversionError(`At most ${HUB_MAX_DESTINATIONS} destinations; remove one first.`, 409);
      await store.set(K.dest, { destinations: [...cur, d] });
    });
    return hubDestinationView(d);
  }
  async function listDestinations() { return (await readList(K.dest, 'destinations')).map(hubDestinationView); }
  async function removeDestination(id) {
    let removed = null;
    await locked(K.dest, async () => {
      const cur = await readList(K.dest, 'destinations');
      removed = cur.find((d) => d.id === id) || null;
      if (removed) await store.set(K.dest, { destinations: cur.filter((d) => d.id !== id) });
    });
    if (!removed) throw conversionError(`No destination ${id}.`, 404);
    return hubDestinationView(removed);
  }

  async function deliver(d, rows, { mode, testCode }) {
    const P = HUB_PLATFORMS[d.platform];
    const send = senders[d.platform];
    if (typeof send !== 'function') throw conversionError(`No sender is configured for ${P.label}.`, 501);
    const creds = (await credentialsOf({ destination: d, platform: d.platform, account })) || {};
    const input = { ...hubSenderInput(d.platform, d, rows, { testCode: mode === 'test' ? testCode : null, validateOnly: mode === 'validate' }), ...creds, fetch: fetchImpl, now: now() };
    const retries = P.retrySafe ? retryOpts.retries : 0;
    return withRetry(() => send(input), { retries, delayMs: retryOpts.delayMs, isTransient: isTransientHttpError, ...(sleep ? { sleep } : {}) });
  }

  /**
   * Send events to every saved destination (or the `destinations` given: saved ids or inline destination objects).
   * @param {{events:object[], destinations?:(string|object)[], testCode?:string, validateOnly?:boolean, forward?:boolean,
   *          carryClickIds?:boolean, resend?:boolean, source?:string}} input
   */
  async function send(input = {}) {
    const t = now();
    const b = normalizeHubBatch(input.events, { now: t });
    if (b.error) throw conversionError(b.error);
    const testCode = String(input.testCode ?? '').trim() || null;
    const validateOnly = input.validateOnly === true;
    const dry = !!(testCode || validateOnly);
    const forward = input.forward !== false;
    if (!forward && dry) throw conversionError('forward:false stores the events without sending them, and a dry run stores nothing, so together they would do nothing. Drop one.');
    const saved = await readList(K.dest, 'destinations');
    let dests = saved;
    if (Array.isArray(input.destinations) && input.destinations.length) {
      dests = [];
      for (const want of input.destinations.slice(0, 20)) {
        const hit = typeof want === 'string' ? saved.find((d) => d.id === want) : null;
        if (hit) { dests.push(hit); continue; }
        const c = hubDestinationCheck(typeof want === 'object' ? want : { platform: want }, { now: t });
        if (c.error) throw conversionError(`destinations: ${c.error} Nothing was sent.`);
        if (typeof want === 'object' && want.credentials) c.destination.credentials = { ...want.credentials };
        dests.push(c.destination);
      }
    }
    if (!forward) dests = [];
    else if (!dests.length) throw conversionError('No destinations are configured, so there is nowhere to send. Add one with addDestination, pass destinations on this call, or forward:false to only record the events.', 409, { code: 'no_destinations' });

    if (dests.length) {
      const verdict = await hooks.abuse.check({ event: 'conversions.send', account, meta: { events: b.events.length, destinations: dests.map((d) => d.platform), dry } });
      if (verdict && verdict.allow === false) throw conversionError(verdict.reason || 'This send was refused.', 403, { code: 'abuse_refused' });
    }

    let stored = []; let storeRead = true;
    try { stored = await readList(K.events, 'events'); } catch { storeRead = false; }
    const prevDeliveries = new Map(stored.map((e) => [deliveryKey(e), e.deliveries || []]));
    const events = b.events.map((ev) => ({ original: ev, ...(input.carryClickIds === false ? { event: ev, carried: [] } : hubCarryClickIds(ev, stored)) }));
    const deliveries = new Map(events.map((x) => [deliveryKey(x.event), []]));
    const results = []; const parked = [];

    await Promise.all(dests.map(async (d) => {
      const P = HUB_PLATFORMS[d.platform];
      if (!P) { results.push({ destinationId: d.id, platform: d.platform, platformLabel: d.platform, mode: 'skip', eventsSent: 0, eventsAccepted: 0, eventsSkipped: 0, failures: [], skipped: [], error: HUB_NOT_SUPPORTED[d.platform] || `${d.platform} is not a conversions destination.` }); return; }
      const mode = hubDryRunMode(d.platform, { testCode, validateOnly });
      const res = { destinationId: d.id, platform: d.platform, platformLabel: P.label, label: d.label || null, mode, eventsSent: 0, eventsAccepted: null, eventsSkipped: 0, failures: [], skipped: [] };
      if (mode === 'skip') { res.note = ['tiktok_ads', 'reddit_ads'].includes(d.platform) ? `${P.label}'s dry run needs testCode (a test code from ${P.label} Events Manager); nothing was sent to it.` : `${P.label} has no test mode${P.test.startsWith('none:') ? ` (${P.test.slice(6)})` : ''}, so a dry run does not send to it.`; results.push(res); return; }
      const mapped = events.map(({ event }) => {
        if (mode === 'live' && !input.resend && (prevDeliveries.get(deliveryKey(event)) || []).some((x) => x.destinationId === d.id && x.status === 'sent')) return { event, m: { skip: 'already sent to this destination', duplicate: true } };
        return { event, m: hubMapEvent(d.platform, event, d, { now: t }) };
      });
      const rows = mapped.filter((x) => x.m.row);
      for (const x of mapped.filter((y) => y.m.skip)) {
        if (!x.m.filtered) { res.eventsSkipped++; res.skipped.push({ eventId: x.event.eventId, reason: x.m.skip }); }
        if (!x.m.duplicate) deliveries.get(deliveryKey(x.event)).push({ destinationId: d.id, platform: d.platform, status: 'skipped', reason: x.m.filtered ? 'not one of the destination’s eventNames' : x.m.skip, at: t });
      }
      if (!rows.length) { res.note = res.skipped.length ? `Nothing went to ${P.label}: ${res.skipped[0].reason}.` : `No event in this call is one ${P.label} takes (${(d.eventNames || []).join(', ')}).`; results.push(res); return; }
      try {
        const out = await deliver(d, rows.map((x) => x.m.row), { mode, testCode });
        const rb = hubReadResult(d.platform, out || {}, rows.length);
        Object.assign(res, { eventsSent: rows.length, eventsAccepted: rb.accepted, traceId: rb.traceId, platformMessages: rb.messages, note: rb.note });
        if (Array.isArray(out?.failures)) res.failures = out.failures.map((f) => ({ eventId: rows[f.index]?.event?.eventId ?? null, message: f.message || f.code })).slice(0, 50);
        const failedIds = new Set(res.failures.map((f) => f.eventId).filter(Boolean));
        if (mode === 'live') for (const x of rows) deliveries.get(deliveryKey(x.event)).push({ destinationId: d.id, platform: d.platform, status: rb.accepted === 0 || failedIds.has(x.event.eventId) ? 'failed' : 'sent', at: t, ...(rb.traceId ? { traceId: rb.traceId } : {}) });
        await hooks.audit.record({ type: 'conversions.send', account, destinationId: d.id, platform: d.platform, mode, sent: rows.length, accepted: rb.accepted, at: t });
      } catch (e) {
        const kind = e?.kind || (isTransientHttpError(e) ? 'transient' : 'permanent');
        res.error = scrubSecrets(e?.message || 'the send failed').slice(0, 400); res.eventsSent = 0; res.eventsAccepted = 0; res.kind = kind;
        if (e?.connector || e?.status === 401) res.connector = e.connector || P.provider;
        let willRetry = false;
        if (mode === 'live' && P.retrySafe && (kind === 'transient' || kind === 'rate' || kind === 'scope')) {
          parked.push({ destinationId: d.id, platform: d.platform, eventIds: rows.map((x) => x.event.eventId), oldestEventMs: Math.min(...rows.map((x) => x.event.eventTime)) * 1000,
            body: { rows: rows.map((x) => x.m.row), destination: { id: d.id, platform: d.platform, config: d.config, eventNames: d.eventNames, eventMap: d.eventMap } }, kind, status: Number(e?.status) || 0 });
          willRetry = true; res.willRetry = true;
        }
        if (mode === 'live') for (const x of rows) deliveries.get(deliveryKey(x.event)).push({ destinationId: d.id, platform: d.platform, status: willRetry ? 'pending' : 'failed', reason: res.error.slice(0, 200), at: t });
        await hooks.audit.record({ type: 'conversions.send_failed', account, destinationId: d.id, platform: d.platform, mode, kind, error: res.error, at: t });
      }
      results.push(res);
    }));
    results.sort((a, c) => a.platformLabel.localeCompare(c.platformLabel));

    if (parked.length) {
      await locked(K.pending, async () => {
        let list = await readList(K.pending, 'entries');
        for (const p of parked) list = parkEntry(list, { ...p, accountId: account, now: t }).list;
        await store.set(K.pending, { entries: list });
      });
    }
    let storedOk = false, dropped = 0;
    if (!dry && storeRead) {
      await locked(K.events, async () => {
        const cur = await readList(K.events, 'events');
        const incoming = events.map(({ event, original }) => hubStoredEvent(original, { source: String(input.source || 'api').slice(0, 30), receivedAt: t, deliveries: deliveries.get(deliveryKey(event)) }));
        const m = hubMergeStored(cur, incoming); dropped = m.dropped;
        await store.set(K.events, { events: m.events });
      });
      storedOk = true;
    }
    const carried = events.reduce((n, x) => n + (x.carried.length ? 1 : 0), 0);
    return { ok: true, eventsReceived: events.length, stored: storedOk, dropped, testCode, validateOnly, destinations: results, carriedClickIds: carried, pending: parked.length,
      note: `${dry ? 'DRY RUN: nothing was recorded as a real conversion. ' : ''}${!forward ? `${events.length} event(s) recorded and sent nowhere (forward:false).` : `${events.length} event(s) to ${dests.length} destination(s).`}${carried ? ` ${carried} event(s) carried the person's earlier ad click id from a stored page view.` : ''}${parked.length ? ` ${parked.length} send(s) will be retried later.` : ''}${!dry && dropped ? ` The oldest ${dropped} stored event(s) were dropped: the newest ${HUB_MAX_STORED} are kept.` : ''}` };
  }

  /** Resend parked sends that are due. Returns { sent, retry, dropped, expired, nextWakeAt }. */
  async function drainPending({ by = 'drain' } = {}) {
    const t = now();
    let claimed = [];
    await locked(K.pending, async () => {
      const p = purgeExpired(await readList(K.pending, 'entries'), t);
      const c = claimDue(p.list, { now: t, by });
      claimed = c.claimed;
      await store.set(K.pending, { entries: c.list });
    });
    const outcomes = new Map(); const reached = [];
    for (const e of claimed) {
      const savedNow = await readList(K.dest, 'destinations');
      const d = savedNow.find((x) => x.id === e.body?.destination?.id) || e.body?.destination;
      if (!d || !HUB_PLATFORMS[d.platform]) { outcomes.set(e.key, { remove: 'unknown destination' }); continue; }
      try {
        const out = await deliver(d, e.body.rows, { mode: 'live' });
        outcomes.set(e.key, { ok: true });
        reached.push({ entry: e, accepted: hubReadResult(d.platform, out || {}, e.body.rows.length).accepted });
        await hooks.audit.record({ type: 'conversions.resend', account, destinationId: d.id, platform: d.platform, sent: e.body.rows.length, at: t });
      } catch (err) {
        outcomes.set(e.key, { ok: false, kind: err?.kind || (isTransientHttpError(err) ? 'transient' : 'permanent'), status: Number(err?.status) || 0 });
      }
    }
    let out;
    await locked(K.pending, async () => {
      out = applyResends(await readList(K.pending, 'entries'), outcomes, t);
      await store.set(K.pending, { entries: out.list });
    });
    if (reached.length) {
      await locked(K.events, async () => {
        const cur = await readList(K.events, 'events');
        for (const { entry } of reached) for (const ev of cur) if (entry.eventIds.includes(ev.eventId)) {
          ev.deliveries = (ev.deliveries || []).map((x) => (x.destinationId === entry.destinationId && x.status === 'pending' ? { ...x, status: 'sent', at: t, reason: undefined } : x));
        }
        await store.set(K.events, { events: cur });
      });
    }
    return { sent: out.sent.length, retry: out.retry.length, dropped: out.dropped.length, expired: out.expired.length, removed: out.removed.length, nextWakeAt: nextWakeAt(out.list, t) };
  }
  async function pending() { return readList(K.pending, 'entries'); }

  /** Verify a payment platform's webhook, map it, and send it. A skipped delivery (a renewal, a refund) sends nothing. */
  async function ingest(source, args = {}) {
    const r = ingestWebhook(source, { now: now(), ...args });
    if (!r.ok) throw conversionError(`The ${source} webhook was refused: ${r.reason}.`, r.reason === 'bad_json' ? 400 : 401, { code: r.reason });
    if (r.skip) return { ok: true, skipped: r.skip };
    return send({ events: [r.raw], source, ...(args.destinations ? { destinations: args.destinations } : {}) });
  }

  const all = () => readList(K.events, 'events');
  return {
    store, keys: K,
    addDestination, listDestinations, removeDestination,
    send, drainPending, pending, ingest,
    async events({ limit = 50 } = {}) { return (await all()).slice(0, limit).map(hubEventView); },
    async journey(who = {}) { const key = customerKeyFrom(who); return key ? hubJourney(await all(), key) : null; },
    async customers(o = {}) { return hubCustomers(await all(), o); },
    async paths(o = {}) { return hubPaths(await all(), o); },
    async ltv(o = {}) { return hubLtv(await all(), { now: now(), ...o }); },
    async accuracy(o = {}) { return hubAccuracy(await all(), await readList(K.dest, 'destinations'), o); },
    async attribute(o = {}) { return hubAttribute(await all(), o); },
  };
}
