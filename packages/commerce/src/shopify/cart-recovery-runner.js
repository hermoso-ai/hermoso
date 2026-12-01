import crypto from 'node:crypto';
import { fail, memoryStore, abuseCheck, auditWrite } from '../internal.js';
import { shopifyScopeRefusal } from './gql.js';
import * as CR from './cart-recovery.js';

/**
 * Verify a Shopify webhook delivery: base64 HMAC-SHA256 of the RAW body with the app's client
 * secret, compared in constant time with the X-Shopify-Hmac-Sha256 header.
 * @param {string|Buffer} rawBody
 * @param {string} hmacHeader
 * @param {string} secret
 */
export function verifyShopifyWebhook(rawBody, hmacHeader, secret) {
  if (!secret || !hmacHeader || rawBody == null) return false;
  const digest = crypto.createHmac('sha256', secret).update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody).digest();
  let given; try { given = Buffer.from(String(hmacHeader), 'base64'); } catch { return false; }
  return given.length === digest.length && crypto.timingSafeEqual(given, digest);
}

/**
 * @param {object} o
 * @param {object} o.client     a Shopify context `{ shop, request, granted? }` (shopifyAdminClient)
 * @param {object} [o.store]    `{ get, set, update }` (default: in memory)
 * @param {Function} [o.send]   `({ shop, checkout, contact, fields, settings }) → { ok, skipped?, why?, ref? }`
 * @param {Function} [o.alert]  `({ event, shop, payload }) → { ok }`
 * @param {Function} [o.stop]   `({ token, ref, order }) → void`: stop a follow-up once the buyer ordered
 * @param {Function} [o.now]
 * @param {number}   [o.minuteMs]  length of one "minute" of delay (tests shorten it)
 * @param {string}   [o.account]   passed to the abuse hook
 */
export function createCartRecovery({ client, store = memoryStore(), send, alert, stop, now = () => Date.now(), minuteMs = 60_000, account = null } = {}) {
  if (!client?.shop || typeof client.request !== 'function') throw new Error('createCartRecovery: pass client = { shop, request } (shopifyAdminClient).');
  const shop = client.shop;
  const K = { settings: `cart-recovery:${shop}:settings`, records: `cart-recovery:${shop}:records` };
  const readSettings = async () => ({ ...CR.defaultCartSettings(), ...((await store.get(K.settings))?.settings || {}) });
  const readRecords = async () => CR.recordsShape(await store.get(K.records));
  const mutateRecords = (fn) => store.update(K.records, async (cur) => { const st = CR.recordsShape(cur); const next = await fn(st); return next && next !== st ? { checkouts: next.checkouts } : undefined; });
  async function configure(input = {}) {
    const cur = await store.get(K.settings);
    const v = CR.normCartSettings(input, cur?.settings || null);
    if (!v.ok) fail(v.error);
    const s = v.settings;
    if (s.enabled && shopifyScopeRefusal(client.granted, 'orders')) fail(`Shopify sends checkout and order events only to an app holding read_orders, and this store's token does not. ${shopifyScopeRefusal(client.granted, 'orders')} Nothing was changed.`, 409);
    if (s.enabled && CR.wantsSequence(s) && typeof send !== 'function') fail('action sequence/both needs a send function: pass createCartRecovery({ send }). Nothing was changed.');
    if (s.enabled && CR.wantsAlert(s) && typeof alert !== 'function') fail('action alert/both needs an alert function: pass createCartRecovery({ alert }). Nothing was changed.');
    await store.set(K.settings, { v: 1, settings: s, shop, savedAt: now() });
    await auditWrite('shopify.cart_recovery.configure', { shop, enabled: s.enabled, changed: v.changed });
    return { settings: s, changed: v.changed };
  }
  /** Subscribe the store to the three topics at `callbackUrl` (or remove ours), then READ the subscriptions back. */
  async function subscribe({ callbackUrl, enabled = true } = {}) {
    const uri = String(callbackUrl || '').trim();
    if (!/^https:\/\/\S+$/.test(uri)) fail('callbackUrl must be the https:// address Shopify should deliver checkout and order events to.');
    const topics = Object.values(CR.CART_TOPIC_ENUM);
    const read = async () => ((await client.request('query CartSubs($t: [WebhookSubscriptionTopic!]) { webhookSubscriptions(first: 50, topics: $t) { nodes { id topic uri } } }', { t: topics }))?.webhookSubscriptions?.nodes || []).filter((n) => String(n.uri || n.endpoint?.callbackUrl || '') === uri);
    const have = await read();
    const errors = [];
    if (enabled) {
      for (const t of topics) {
        if (have.some((n) => n.topic === t)) continue;
        const d = await client.request('mutation CartSub($t: WebhookSubscriptionTopic!, $s: WebhookSubscriptionInput!) { webhookSubscriptionCreate(topic: $t, webhookSubscription: $s) { webhookSubscription { id topic uri } userErrors { field message } } }', { t, s: { uri } });
        const ue = d?.webhookSubscriptionCreate?.userErrors || []; if (ue.length) errors.push(`${t}: ${ue.map((u) => u.message).join('; ')}`);
      }
    } else {
      for (const n of have) { const d = await client.request('mutation CartUnsub($id: ID!) { webhookSubscriptionDelete(id: $id) { deletedWebhookSubscriptionId userErrors { field message } } }', { id: n.id }); const ue = d?.webhookSubscriptionDelete?.userErrors || []; if (ue.length) errors.push(ue.map((u) => u.message).join('; ')); }
    }
    const after = await read();
    const live = topics.filter((t) => after.some((n) => n.topic === t)).map((t) => Object.keys(CR.CART_TOPIC_ENUM).find((k) => CR.CART_TOPIC_ENUM[k] === t));
    const missing = enabled ? CR.CART_TOPICS.filter((t) => !live.includes(t)) : [];
    await auditWrite('shopify.cart_recovery.subscribe', { shop, enabled, live });
    if (enabled && missing.length) fail(`Shopify did not subscribe this store to ${missing.join(', ')}${errors.length ? ` (${errors.join('; ').slice(0, 300)})` : ''}.`, 502, { live, errors });
    return { live, missing, errors };
  }
  /** Ingest one webhook delivery (call verifyShopifyWebhook first). */
  async function handleWebhook({ topic, payload } = {}) {
    if (!CR.CART_TOPICS.includes(topic)) return { ignored: true };
    const settings = await readSettings();
    if (!settings.enabled) return { ignored: 'recovery is off' };
    if (topic === 'orders/create') return ingestOrder(CR.orderFromPayload(payload), settings);
    const co = CR.checkoutFromPayload(payload);
    if (!co) return { ignored: 'no checkout token' };
    return ingestCheckout(co, settings);
  }
  async function ingestCheckout(co, settings) {
    let rec = null, before = '';
    await mutateRecords((st) => { const r = CR.ingestCheckout(st, co, settings, now(), { minuteMs }); rec = r.rec; before = r.prev?.status || ''; return r.changed ? CR.prune(r.state, now()) : null; });
    if (rec?.status === 'recovered' && (before === 'sent' || before === 'firing')) await afterOrder({ token: rec.token, after: 'recovered', matchedBy: 'checkout', ref: rec.outcome?.ref || '' }, { id: rec.order?.id || '', name: rec.order?.name || '', total: rec.total, currency: rec.currency });
    return { checkout: rec ? CR.reportRow(rec) : null };
  }
  async function ingestOrder(order, settings) {
    if (!order) return { ignored: 'no order id' };
    let hits = [];
    await mutateRecords((st) => { const r = CR.ingestOrder(st, order, settings, now()); hits = r.hits; return r.changed ? r.state : null; });
    for (const h of hits) await afterOrder({ ...h, ref: (await readRecords()).checkouts[h.token]?.outcome?.ref || '' }, order);
    return { settled: hits };
  }
  async function afterOrder(h, order) {
    if (h.ref && typeof stop === 'function') { try { await stop({ token: h.token, ref: h.ref, order }); } catch {  } }
    if (h.after === 'recovered' && typeof alert === 'function') {
      try { await alert({ event: 'checkout_recovered', shop, payload: { checkout_id: h.token, order_id: order.id || null, order_name: order.name || null, total: order.total, currency: order.currency || null, matched_by: h.matchedBy } }); } catch {  }
    }
  }
  /** Read open abandoned checkouts updated since `since` (default: the last day) and ingest them. */
  async function pollAbandoned({ since = null, first = 100 } = {}) {
    const settings = await readSettings();
    if (!settings.enabled) return { ingested: 0, ignored: 'recovery is off' };
    const from = new Date(since ? Date.parse(since) : now() - 86400_000).toISOString();
    const d = await client.request(`query PollCarts($n: Int!, $q: String) { abandonedCheckouts(first: $n, query: $q, sortKey: CREATED_AT, reverse: true) { nodes { ${CR.ABANDONED_CHECKOUT_FIELDS} } } }`, { n: Math.min(250, Math.max(1, first)), q: `updated_at:>='${from}' status:open` });
    let n = 0;
    for (const node of d?.abandonedCheckouts?.nodes || []) { const co = CR.checkoutFromGraphql(node); if (co) { await ingestCheckout(co, settings); n++; } }
    return { ingested: n };
  }
  /** Fire every checkout whose idle delay has passed. Returns counts by verdict. */
  async function runDue({ limit = 50 } = {}) {
    const settings = await readSettings();
    const out = { fired: 0, sent: 0, noContact: 0, skipped: 0, failed: 0, completed: 0, later: 0 };
    await mutateRecords((st) => { const r = CR.settleStaleClaims(st, now()); out.failed += r.settled; return r.settled ? r.state : null; });
    const due = CR.dueTokens(await readRecords(), now()).slice(0, limit);
    for (const token of due) {
      let rec = null;
      await mutateRecords((st) => { const r = CR.claim(st, token, now()); if (!r) return null; rec = r.rec; return r.state; });
      if (!rec) continue;
      out.fired++;
      const verdict = await fireOne(settings, rec);
      out[verdict] = (out[verdict] || 0) + 1;
    }
    return { ...out, nextDueAt: CR.nextDueAt(await readRecords()) };
  }
  async function fireOne(settings, rec) {
    const settleAs = async (status, outcome) => { await mutateRecords((st) => CR.settle(st, rec.token, status, outcome, now())); return status === 'sent' ? 'sent' : status === 'no_contact' ? 'noContact' : status; };
    if (!settings.enabled) return settleAs('skipped', { why: 'recovery was turned off before this checkout’s delay ended' });
    let note = '';
    if (rec.id) {
      try {
        const d = await client.request('query CartOne($q: String) { abandonedCheckouts(first: 1, query: $q) { nodes { id completedAt abandonedCheckoutUrl } } }', { q: `id:${rec.id}` });
        const node = d?.abandonedCheckouts?.nodes?.[0] || null;
        if (node?.completedAt) return settleAs('completed', { why: 'Shopify reports this checkout completed' });
        if (!rec.url && /^https:\/\//.test(String(node?.abandonedCheckoutUrl || ''))) rec = { ...rec, url: String(node.abandonedCheckoutUrl).slice(0, 480) };
      } catch (e) {
        const tries = (rec.readTries || 0) + 1;
        if (tries < CR.CART_LIMITS.readRetries) { await mutateRecords((st) => CR.release(st, rec.token, now() + 10 * 60_000, { tries })); return 'later'; }
        note = `Shopify could not be asked whether the checkout was completed (${String(e?.message || '').slice(0, 80)}); no order had arrived, so the recovery went out.`;
      }
    }
    if (settings.minTotal && Number(rec.total) < settings.minTotal) return settleAs('skipped', { why: `the cart total ${CR.formatMoney(rec.total, rec.currency)} is below the ${settings.minTotal} minimum` });
    const who = CR.recoveryContact(rec, settings);
    if (!who.ok) return settleAs('no_contact', { why: who.why });
    const verdict = await abuseCheck('commerce.cart_recovery.send', { shop, checkout: rec.token, channels: [...(who.email ? ['email'] : []), ...(who.phone ? ['sms'] : [])] }, { account });
    if (!verdict.allow) return settleAs('skipped', { why: `refused by the abuse check: ${verdict.reason}` });
    const fields = CR.cartMergeFields(rec, settings, shop);
    const outcome = { ...(note ? { note } : {}) };
    let sent = false, why = '', skippedBySender = false;
    if (CR.wantsSequence(settings)) {
      outcome.sequence = settings.sequence;
      try {
        const r = await send({ shop, checkout: rec, contact: { email: who.email, phone: who.phone, firstName: rec.firstName, lastName: rec.lastName, emailConsent: !!rec.emailConsent, smsConsent: !!rec.smsConsent }, fields, settings });
        sent = r?.ok === true; outcome.enrolled = sent;
        if (r?.ref) outcome.ref = String(r.ref);
        if (!sent) { why = `not sent: ${r?.why || 'the sender declined'}`; skippedBySender = r?.skipped === true; }
      } catch (e) { why = `not sent: ${String(e?.message || 'the sender failed').slice(0, 240)}`; outcome.enrolled = false; }
    }
    let alerted = false;
    if (CR.wantsAlert(settings)) {
      try {
        const r = await alert({ event: 'checkout_abandoned', shop, payload: { shop, checkout_id: rec.token, cart_url: fields.cart_url || null, discount_url: fields.discount_url || null, items: (rec.items || []).map((l) => ({ title: l.title, variant: l.variant || null, quantity: l.quantity, price: l.price })), total: rec.total, currency: rec.currency || null, reachable_by: [...(who.email ? ['email'] : []), ...(who.phone ? ['sms'] : [])], abandoned_at: new Date(rec.updatedAt || now()).toISOString(), followed_up: sent ? settings.sequence : null } });
        alerted = r?.ok !== false;
      } catch { alerted = false; }
      outcome.alert = alerted;
      if (!alerted) why = `${why ? `${why}; ` : ''}the alert handler did not take the event`;
    }
    if (why) outcome.why = why;
    await auditWrite('shopify.cart_recovery.fire', { shop, checkout: rec.token, sent, alerted });
    return settleAs(sent || alerted ? 'sent' : (CR.wantsSequence(settings) && skippedBySender ? 'skipped' : 'failed'), outcome);
  }
  async function report(opts = {}) { const rep = CR.cartReport(await readRecords(), { ...opts, now: opts.now ?? now() }); return { ...rep, note: CR.reportNote(rep) }; }
  async function redact(who = {}) { let removed = 0; await mutateRecords((st) => { const r = CR.redactBuyer(st, who); removed = r.removed; return r.removed ? r.state : null; }); return { removed }; }
  async function nextDueAt() { return CR.nextDueAt(await readRecords()); }
  return { shop, configure, settings: readSettings, subscribe, handleWebhook, pollAbandoned, runDue, report, redact, nextDueAt, records: readRecords };
}
