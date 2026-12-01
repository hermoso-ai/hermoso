import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  clickRefsFromCookies, clickIdsFromUrl, mergeFirstTouch, withStoredRefs, isWholeFernet, opprefFromLanding, pickOppref, rememberClickRefs, recallClickRefs,
  createMemoryStore, ga4, normalizeHubEvent, normalizeHubBatch, hubStoredEvent, hubMergeStored, touchOf, hubPaths, hubLtv, hubCustomers, hubAttribute, customerKeyFrom,
  trackingUtm, trackToken, parseTrackContent, tagUrl, tagText, paymentsFromStripe, paymentFromShopifyOrder, matchPayment, aggregateAttribution, attributionNote,
} from '../../src/conversions/index.js';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const h = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

const fernet = () => { const b = Buffer.alloc(89, 7); b[0] = 0x80; b.writeBigUInt64BE(BigInt(1764000000), 1); return b.toString('base64url'); };

test('click ids: cookies, landing URL (fbclid → fbc), first touch per key', () => {
  const tok = fernet();
  assert.equal(isWholeFernet(tok), true);
  assert.equal(isWholeFernet(tok.slice(0, 60)), false);
  const refs = clickRefsFromCookies(`_ga=GA1.1.111.222; _fbc=fb.1.1764000000000.abc; _fbp=fb.1.1764000000000.999; ttclid=TT1; _ttp=P1; __oppref=${tok}; _gcl_aw=GCL.1764000000.GCLID9; junk=1`);
  assert.deepEqual(refs, { oppref: tok, gaCid: '111.222', ttclid: 'TT1', ttp: 'P1', fbc: 'fb.1.1764000000000.abc', fbp: 'fb.1.1764000000000.999', gclid: 'GCLID9' });
  assert.deepEqual(clickIdsFromUrl('https://s.co/?gclid=G1&fbclid=F1&rdt_cid=R1&li_fat_id=L1&utm_source=x', { clickedAtMs: 1764000000000 }), { fbc: 'fb.1.1764000000000.F1', gclid: 'G1', li_fat_id: 'L1', rdt_cid: 'R1' });
  const a = mergeFirstTouch({}, { gclid: 'first' }, '2026-11-01T00:00:00.000Z');
  const b = mergeFirstTouch(a.refs, { gclid: 'second', ttclid: 'new' }, '2026-11-02T00:00:00.000Z');
  assert.equal(b.refs.gclid, 'first'); assert.equal(b.refs.ttclid, 'new'); assert.equal(b.refs.firstSeenAt, '2026-11-01T00:00:00.000Z'); assert.equal(b.changed, true);
  assert.equal(mergeFirstTouch(b.refs, { gclid: 'third' }).changed, false);
});
test('click ids: the stored ChatGPT click id must be provably whole; live wins; checkout evidence filled only where empty', async () => {
  const tok = fernet();
  assert.equal(opprefFromLanding(`/?oppref=${tok}&x=1`), tok);
  assert.equal(opprefFromLanding(`/?oppref=${tok}`), tok);
  assert.equal(opprefFromLanding(`/${'p'.repeat(200 - tok.length - 9)}?oppref=${tok}`), '');
  assert.deepEqual(pickOppref({ live: 'L', landing: `/?oppref=${tok}&a` }), { oppref: 'L', from: 'request' });
  assert.deepEqual(pickOppref({ landing: `/?oppref=${tok}&a` }), { oppref: tok, from: 'stored' });
  const w = withStoredRefs({ fbc: 'live-fbc' }, { fbc: 'stored-fbc', ttclid: 'T' }, `/?oppref=${tok}&a`);
  assert.deepEqual(w.evidence, { fbc: 'live-fbc', purchase_ttclid: 'T', purchase_oppref: tok });
  const store = createMemoryStore();
  await rememberClickRefs(store, 'visitor-1', { gclid: 'G' }, { now: NOW });
  await rememberClickRefs(store, 'visitor-1', { gclid: 'G2' }, { now: NOW });
  assert.equal((await recallClickRefs(store, 'visitor-1')).gclid, 'G');
});
test('ga4 cookies: client id, both session cookie formats, body backdating limits', () => {
  assert.equal(ga4.gaClientIdOf('GA1.1.123456.789'), '123456.789');
  assert.deepEqual(ga4.gaSessionOf('GS1.1.1731300000.3.1.1731300100.0.0.0'), { sessionId: '1731300000', sessionNumber: '3' });
  assert.deepEqual(ga4.gaSessionOf('GS2.1.s1731300000$o3$g1$t1731300100$j60$l0$h0'), { sessionId: '1731300000', sessionNumber: '3' });
  assert.deepEqual(ga4.gaIdsFromCookieHeader('_ga=GA1.1.5.6; _ga_ABC123=GS2.1.s1731300000$o7', 'G-ABC123'), { clientId: '5.6', sessionId: '1731300000', sessionNumber: '7' });
  const b = ga4.mpCollectBody({ clientId: '5.6', name: 'purchase', sessionId: '1731300000', userId: 'u', atMs: NOW - 3600e3, now: NOW });
  assert.equal(b.timestamp_micros, (NOW - 3600e3) * 1000); assert.equal(b.events[0].params.session_id, '1731300000'); assert.equal(b.events[0].params.engagement_time_msec, 1);
  assert.equal(ga4.mpCollectBody({ clientId: '5.6', name: 'x', atMs: NOW - 73 * 3600e3, now: NOW }).timestamp_micros, undefined);
});

test('canonical event: validation, click ids from the URL, units', () => {
  const r = normalizeHubEvent({ eventName: 'Purchase', eventId: 'o1', eventTime: NOW, value: '19.5', currency: 'eur', sourceUrl: 'https://s.co/p?gclid=G&fbclid=F&utm_campaign=bf', user: { email: 'a@example.com', country: 'PT' } }, { now: NOW });
  assert.equal(r.event.eventTime, NOW_S);
  assert.equal(r.event.currency, 'EUR'); assert.equal(r.event.value, 19.5); assert.equal(r.event.actionSource, 'web');
  assert.deepEqual(r.event.clickIds, { fbc: `fb.1.${NOW_S * 1000}.F`, gclid: 'G' });
  assert.equal(r.event.campaign.utm, 'bf'); assert.equal(r.event.user.country, 'pt');
  assert.match(normalizeHubEvent({ eventName: 'X' }).error, /eventId is required/);
  assert.match(normalizeHubEvent({ eventName: 'X', eventId: '1', value: 5 }).error, /no currency/);
  assert.match(normalizeHubEvent({ eventName: 'X', eventId: '1', eventTime: NOW_S + 3600 }, { now: NOW }).error, /future/);
  assert.match(normalizeHubBatch([]).error, /1 to 1,000/);
});
test('stored form: identifiers hashed, URL cut to attribution params, merge replaces and keeps conversions over touches', () => {
  const ev = normalizeHubEvent({ eventName: 'Lead', eventId: 'l1', eventTime: NOW_S, sourceUrl: 'https://s.co/f?token=SECRET&utm_source=x', user: { email: 'A@Example.com', phone: '+1 415 555 0123', externalId: 'c-1' } }, { now: NOW }).event;
  const s = hubStoredEvent(ev, { receivedAt: NOW });
  assert.equal(s.sourceUrl, 'https://s.co/f?utm_source=x');
  assert.deepEqual(s.id, { e: h('a@example.com'), p: h('+14155550123'), x: h('c-1'), v: null });
  assert.equal(JSON.stringify(s).includes('A@Example.com'), false);
  const touches = Array.from({ length: 4 }, (_, i) => ({ eventName: 'PageView', eventId: `p${i}`, eventTime: NOW - (10 - i) * 1000 }));
  const m = hubMergeStored([{ eventName: 'Purchase', eventId: 'o', eventTime: NOW - 20000 }, ...touches], [], 3);
  assert.ok(m.events.some((e) => e.eventName === 'Purchase'));
  assert.equal(m.dropped, 2);
});
test('touches, paths, ltv, customers, multi-touch models', () => {
  const day = 864e5; const id = { e: 'E1' };
  const evs = [
    { eventName: 'PageView', eventId: '1', eventTime: NOW - 10 * day, id, clickIds: { fbc: 'x' } },
    { eventName: 'PageView', eventId: '2', eventTime: NOW - 5 * day, id, referrer: 'google.com', campaign: { id: 'c-search' } },
    { eventName: 'PageView', eventId: '3', eventTime: NOW - 2 * day, id, utm: { source: 'newsletter', medium: 'email', campaign: 'nov' } },
    { eventName: 'Purchase', eventId: '4', eventTime: NOW, id, value: 100, currency: 'USD', campaign: { id: 'c-meta', platform: 'meta' } },
  ];
  evs[0].campaign = { id: 'c-meta' };
  assert.deepEqual(touchOf(evs[0]), { kind: 'ad_click', platform: 'meta', campaign: 'c-meta' });
  assert.equal(touchOf(evs[1]).kind, 'organic_search');
  assert.equal(touchOf(evs[2]).kind, 'email');
  const p = hubPaths(evs);
  assert.deepEqual(p[0].steps, ['ad_click:meta', 'organic_search:google', 'email:newsletter', 'ad_click:meta']);
  const l = hubLtv(evs, { now: NOW });
  assert.equal(l[0].revenue.m0, 100); assert.equal(l[0].revenue.m1, null);
  assert.equal(hubCustomers(evs)[0].lifetimeValue.USD, 100);
  assert.equal(customerKeyFrom({ email: 'A@example.com' }), `e:${h('a@example.com')}`);
  const lin = hubAttribute(evs, { model: 'linear' });
  assert.equal(lin.rows.reduce((s, r) => s + r.sales, 0), 1);
  const pb = hubAttribute(evs, { model: 'position_based' });
  assert.ok(pb.rows.every((r) => r.sales > 0));
  assert.match(hubAttribute(evs, { model: 'nope' }).error, /model must be/);
});

test('revenue attribution: tagging only the brand site, matching strongest-first, money per currency', () => {
  const token = trackToken({ post: 1 });
  assert.equal(trackToken({ post: 1 }), token);
  const utm = trackingUtm({ channel: 'linkedin', kind: 'post', token });
  assert.deepEqual(Object.keys(utm), ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']);
  assert.equal(parseTrackContent(utm.utm_content).kind, 'post');
  assert.equal(tagUrl('https://shop.example/p', utm, { hosts: ['shop.example'] }).tagged, true);
  assert.equal(tagUrl('https://other.example/p', utm, { hosts: ['shop.example'] }).reason, 'not_brand_site');
  assert.equal(tagUrl('https://shop.example/p?utm_source=mine', utm, { hosts: ['shop.example'] }).reason, 'has_utm');
  assert.equal(tagUrl('https://bit.ly/x', utm, { hosts: ['bit.ly'] }).reason, 'short_link');
  assert.match(tagUrl('https://checkout.stripe.com/c/pay', utm, { hosts: [] }).url, /client_reference_id=hm-p/);
  const t = tagText('Buy now: https://shop.example/x. Also https://bit.ly/y', utm, { hosts: ['shop.example'] });
  assert.equal(t.tagged.length, 1); assert.ok(t.text.includes('utm_content=') && t.text.includes('. Also'));
  const payments = paymentsFromStripe(
    [{ id: 'ch_1', status: 'succeeded', amount: 5000, amount_refunded: 1000, currency: 'usd', payment_intent: 'pi_1', created: NOW_S, billing_details: { email: 'x@example.org' } },
      { id: 'ch_2', status: 'succeeded', amount: 300, currency: 'jpy', created: NOW_S }],
    [{ id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1', client_reference_id: utm.utm_content }]);
  assert.equal(payments[0].amount, 40); assert.equal(payments[0].reference, utm.utm_content); assert.equal(payments[1].amount, 300);
  const links = { [utm.utm_content]: { channel: 'linkedin', kind: 'post', campaign: 'hermoso', label: 'Launch post' } };
  const m0 = matchPayment(payments[0], { links });
  assert.equal(m0.method, 'reference'); assert.equal(m0.ledTo, true); assert.equal(m0.channel, 'linkedin');
  const shop = paymentFromShopifyOrder({ id: 'gid://shopify/Order/1', name: '#1001', processedAt: '2026-11-30T10:00:00Z', currentTotal: { amount: '25.00', currency: 'EUR' }, buyer: { email: 'e@example.net' },
    attribution: { lastVisit: { landingPage: 'https://shop.example/?utm_source=meta&utm_medium=paid_social&utm_campaign=bf', at: '2026-11-29T10:00:00Z' } }, discountCodes: [] });
  const m1 = matchPayment(shop, { links });
  assert.equal(m1.method, 'ad_utm'); assert.equal(m1.channel, 'Meta ads');
  const m2 = matchPayment({ email: 'emailed@example.net', at: NOW, visits: [] }, { touches: new Map([['emailed@example.net', [{ at: NOW - 3 * 864e5, kind: 'emailed' }]]]) });
  assert.equal(m2.method, 'email'); assert.equal(m2.ledTo, false);
  const agg = aggregateAttribution([payments[0], shop, payments[1]], [m0, m1, matchPayment(payments[1], {})], { groupBy: 'channel', links });
  assert.deepEqual({ USD: 40, EUR: 25, JPY: 300 }, agg.totals.revenue);
  assert.equal(agg.unattributed.payments, 1);
  assert.match(attributionNote(agg, { sourcesRead: ['Stripe', 'Shopify'] }), /Unattributed: 1 payment/);
});
