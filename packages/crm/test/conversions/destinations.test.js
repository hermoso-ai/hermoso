import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sendMetaConversions, sendTikTokEvents, sendLinkedInConversions, sendRedditConversions, sendOpenAIConversions, sendGoogleAdsConversions,
  sendGa4Events, sendHubSpotConversions, sendSalesforceConversions, meta } from '../../src/conversions/index.js';
import { mockFetch, header } from './helpers.js';

const h = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const NOW = Date.parse('2026-11-30T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);

test('meta: POSTs hashed user_data to /{version}/{pixel}/events with the token as a query param', async () => {
  const f = mockFetch(() => ({ status: 200, body: { events_received: 1, messages: [], fbtrace_id: 'TR1' } }));
  const r = await sendMetaConversions({ fetch: f, accessToken: 'EAAtoken123', pixelId: '1234567890', now: NOW, events: [{
    eventName: 'Purchase', actionSource: 'website', eventTime: NOW_S, eventId: 'order-1', eventSourceUrl: 'https://shop.example/thanks',
    email: ' Jane@Example.com ', phone: '+1 650 555 0112', clientUserAgent: 'Mozilla/5.0', clientIpAddress: '203.0.113.5', value: 42.5, currency: 'usd', orderId: 'order-1' }] });
  const c = f.calls[0];
  assert.equal(c.method, 'POST');
  assert.equal(c.origin + c.path, 'https://graph.facebook.com/v27.0/1234567890/events');
  assert.equal(c.query.access_token, 'EAAtoken123');
  assert.deepEqual(c.json, { data: [{ event_name: 'Purchase', event_time: NOW_S, action_source: 'website',
    user_data: { em: [h('jane@example.com')], ph: [h('16505550112')], client_ip_address: '203.0.113.5', client_user_agent: 'Mozilla/5.0' },
    event_id: 'order-1', event_source_url: 'https://shop.example/thanks', custom_data: { value: 42.5, currency: 'USD', order_id: 'order-1' } }] });
  assert.equal(r.eventsReceived, 1); assert.equal(r.allReceived, true); assert.equal(r.fbtraceId, 'TR1');
});
test('meta: error mapping — dead token is auth (reconnect), a rate limit is rate, a bad field is permanent; the token never leaks', async () => {
  const ev = [{ eventName: 'Lead', actionSource: 'other', eventId: 'l1', email: 'a@example.org', eventTime: NOW_S }];
  const run = (body, status) => sendMetaConversions({ fetch: mockFetch(() => ({ status, body })), accessToken: 'EAAsecret999', pixelId: '1234567890', events: ev, now: NOW });
  await assert.rejects(run({ error: { message: 'Error validating access token', code: 190 } }, 400), (e) => e.status === 401 && e.kind === 'auth' && e.connector === 'meta' && !e.message.includes('EAAsecret999'));
  await assert.rejects(run({ error: { message: 'Too many calls', code: 17 } }, 400), (e) => e.status === 429 && e.kind === 'rate');
  await assert.rejects(run({ error: { message: 'Invalid parameter', code: 100, error_user_msg: 'event_time is wrong' } }, 400), (e) => e.kind === 'permanent' && /event_time is wrong/.test(e.message) && /eventId/.test(e.message));
  await assert.rejects(run({}, 503), (e) => e.kind === 'transient');
  const f = mockFetch(() => ({ body: { events_received: 1 } }));
  const r = await sendMetaConversions({ fetch: f, accessToken: 't', pixelId: '1234567890', events: ev, testEventCode: 'TEST123', now: NOW });
  assert.equal(f.calls[0].json.test_event_code, 'TEST123');
  assert.match(r.note, /NOT thrown away/);
});
test('meta: planRun retries pending first, skips sent, reports expired', () => {
  const ev = (id, t = NOW_S) => ({ event_name: 'Purchase', event_id: id, event_time: t, action_source: 'other' });
  const p = meta.planRun({ candidates: [{ event: ev('a') }, { event: ev('b') }, { event: ev('old', NOW_S - 8 * 86400) }], sent: { 'Purchase:b': NOW }, pending: [{ event: ev('p'), attempts: 2 }], nowMs: NOW });
  assert.deepEqual(p.send.map((x) => x.event.event_id), ['p', 'a']);
  assert.deepEqual(p.expired.map((x) => x.key), ['Purchase:old']);
});

test('tiktok: /event/track/ with Access-Token header, hashed user, test code top-level; code≠0 is mapped', async () => {
  const f = mockFetch(() => ({ body: { code: 0, message: 'OK', request_id: 'req-1', data: {} } }));
  const r = await sendTikTokEvents({ fetch: f, accessToken: 'tt-token', eventSource: 'web', eventSourceId: 'PIXELCODE', testEventCode: 'TEST999', events: [{
    event: 'CompletePayment', eventTime: NOW_S, eventId: 'o1', user: { email: 'A@Example.org', phone: '+12135550153', ttclid: 'E.C.P.x' }, properties: { value: 5, currency: 'USD' }, page: { url: 'https://x.co/p' } }] });
  const c = f.calls[0];
  assert.equal(c.url, 'https://business-api.tiktok.com/open_api/v1.3/event/track/');
  assert.equal(header(c, 'Access-Token'), 'tt-token');
  assert.deepEqual(c.json, { event_source: 'web', event_source_id: 'PIXELCODE', test_event_code: 'TEST999', data: [{ event: 'CompletePayment', event_time: NOW_S, event_id: 'o1',
    user: { email: h('a@example.org'), phone: h('+12135550153'), ttclid: 'E.C.P.x' }, properties: { value: 5, currency: 'USD' }, page: { url: 'https://x.co/p' } }] });
  assert.equal(r.accepted, 1); assert.equal(r.requestId, 'req-1'); assert.match(r.note, /TEST MODE/);
  const bad = mockFetch(() => ({ body: { code: 40002, message: 'Invalid event_source_id' } }));
  await assert.rejects(sendTikTokEvents({ fetch: bad, accessToken: 't', eventSource: 'web', eventSourceId: 'X', events: [{ event: 'Lead', eventTime: NOW_S, page: { url: 'https://x' } }] }), (e) => e.kind === 'permanent' && /40002/.test(e.message));
  const rate = mockFetch(() => ({ body: { code: 40100, message: 'rate' } }));
  await assert.rejects(sendTikTokEvents({ fetch: rate, accessToken: 't', eventSource: 'web', eventSourceId: 'X', events: [{ event: 'Lead', eventTime: NOW_S, page: { url: 'https://x' } }] }), (e) => e.kind === 'rate');
});

test('linkedin: one event is a plain body, several are BATCH_CREATE; version + restli headers', async () => {
  const f = mockFetch(() => ({ status: 201, text: '' }));
  await sendLinkedInConversions({ fetch: f, accessToken: 'li-tok', conversionId: 555, now: NOW, events: [{ email: 'a@example.org', conversionHappenedAt: NOW, eventId: 'e1' }] });
  const c = f.calls[0];
  assert.equal(c.url, 'https://api.linkedin.com/rest/conversionEvents');
  assert.equal(header(c, 'Authorization'), 'Bearer li-tok');
  assert.equal(header(c, 'LinkedIn-Version'), '202611');
  assert.equal(header(c, 'X-Restli-Protocol-Version'), '2.0.0');
  assert.equal(header(c, 'X-RestLi-Method'), undefined);
  assert.deepEqual(c.json, { conversion: 'urn:lla:llaPartnerConversion:555', conversionHappenedAt: NOW, user: { userIds: [{ idType: 'SHA256_EMAIL', idValue: h('a@example.org') }] }, eventId: 'e1' });
  const f2 = mockFetch(() => ({ status: 201, text: '' }));
  const r = await sendLinkedInConversions({ fetch: f2, accessToken: 'li-tok', conversionId: 555, now: NOW, events: [{ email: 'a@example.org' }, { liFatId: 'abc' }] });
  assert.equal(header(f2.calls[0], 'X-RestLi-Method'), 'BATCH_CREATE');
  assert.equal(f2.calls[0].json.elements.length, 2);
  assert.equal(r.accepted, 2);
  await assert.rejects(sendLinkedInConversions({ fetch: mockFetch(() => ({ status: 403, body: { message: 'Not enough permissions' } })), accessToken: 'x', conversionId: 1, events: [{ email: 'a@example.org' }], now: NOW }), (e) => e.status === 403 && /rw_conversions/.test(e.message));
});

test('reddit: POST /pixels/{id}/conversion_events, canonicalised hashes, test_id', async () => {
  const f = mockFetch(() => ({ body: { data: { message: 'Successfully processed 1 conversion events.' } } }));
  const r = await sendRedditConversions({ fetch: f, accessToken: 'rd-tok', pixelId: 't2_pix', testId: 't-1', now: NOW, events: [{ trackingType: 'PURCHASE', eventAt: NOW_S, clickId: 'rdt-1',
    user: { email: 'Al.ice+Apple@Example.Com', phone: '+1 (415) 555-0144' }, metadata: { conversionId: 'o9', value: 10, currency: 'usd' } }] });
  const c = f.calls[0];
  assert.equal(c.url, 'https://ads-api.reddit.com/api/v3/pixels/t2_pix/conversion_events');
  assert.equal(header(c, 'Authorization'), 'Bearer rd-tok');
  assert.ok(header(c, 'User-Agent'));
  assert.deepEqual(c.json, { data: { test_id: 't-1', events: [{ event_at: NOW, action_source: 'WEBSITE', type: { tracking_type: 'PURCHASE' }, click_id: 'rdt-1',
    user: { email: h('alice@example.com'), phone_number: h('+14155550144') }, metadata: { conversion_id: 'o9', currency: 'USD', value: 10 } }] } });
  assert.equal(r.withMatchKeys, 1);
  await assert.rejects(sendRedditConversions({ fetch: mockFetch(() => ({ status: 403, body: {} })), accessToken: 'x', pixelId: 'p', events: [{ eventAt: NOW_S }], now: NOW }), /adsconversions/);
});

test('openai: POST {base}/events?pid=…, Bearer key, validate_only + integration_source; 401 is a key problem, not a reconnect', async () => {
  const f = mockFetch(() => ({ body: { ok: true } }));
  const r = await sendOpenAIConversions({ fetch: f, apiKey: 'capi-key-123456', pixelId: '123456', validateOnly: true, now: NOW, events: [{ id: 'o1', type: 'order_created', timestamp_ms: NOW,
    source_url: 'https://shop.co/thanks', user: { email: 'A@Example.org', obref: 'ref-1' }, data: { amount: 4250, currency: 'usd' } }] });
  const c = f.calls[0];
  assert.equal(c.url, 'https://bzr.openai.com/v1/events?pid=123456');
  assert.equal(header(c, 'Authorization'), 'Bearer capi-key-123456');
  assert.deepEqual(c.json, { validate_only: true, integration_source: 'hermoso', events: [{ id: 'o1', type: 'order_created', timestamp_ms: NOW, action_source: 'web', source_url: 'https://shop.co/thanks',
    user: { emails_sha256: [h('a@example.org')], obref: 'ref-1' }, data: { type: 'contents', amount: 4250, currency: 'USD' } }] });
  assert.equal(r.sent, 0); assert.equal(r.validated, 1); assert.match(r.note, /SAVED NOTHING/);
  await assert.rejects(sendOpenAIConversions({ fetch: mockFetch(() => ({ status: 401, body: { error: { message: 'Missing scopes: ads.third_party_events.write. Check roles' } } })), apiKey: 'capi-key-123456', pixelId: '1', now: NOW,
    events: [{ id: 'x', type: 'lead_created', source_url: 'https://s.co', timestamp_ms: NOW }] }), (e) => e.kind === 'scope' && e.status === 400 && !e.message.includes('capi-key-123456') && /NOT THE ADVERTISER API KEY/.test(e.message));
  await assert.rejects(sendOpenAIConversions({ fetch: f, apiKey: 'k', pixelId: 'clidsrc_9', events: [] }), /conversion SOURCE id/);
});

test('google ads: Data Manager events:ingest body with HEX identifiers and a destination, no access-path headers', async () => {
  const f = mockFetch(() => ({ body: { requestId: 'req-g1' } }));
  const r = await sendGoogleAdsConversions({ fetch: f, accessToken: 'ya29.tok', customerId: '123-456-7890', loginCustomerId: '999', conversionActionId: '777', validateOnly: true, consent: { adUserData: 'GRANTED' },
    events: [{ eventId: 'o1', eventTime: NOW_S, actionSource: 'web', value: 10, currency: 'USD', clickIds: { gclid: 'Cj0KCQ' }, user: { email: 'Dana@example.com' } }] });
  const c = f.calls[0];
  assert.equal(c.url, 'https://datamanager.googleapis.com/v1/events:ingest');
  assert.equal(header(c, 'Authorization'), 'Bearer ya29.tok');
  assert.equal(header(c, 'login-account'), undefined);
  assert.deepEqual(c.json, { destinations: [{ operatingAccount: { accountType: 'GOOGLE_ADS', accountId: '1234567890' }, loginAccount: { accountType: 'GOOGLE_ADS', accountId: '999' }, productDestinationId: '777' }],
    events: [{ eventTimestamp: new Date(NOW_S * 1000).toISOString(), eventSource: 'WEB', transactionId: 'o1', conversionValue: 10, currency: 'USD', adIdentifiers: { gclid: 'Cj0KCQ' },
      userData: { userIdentifiers: [{ emailAddress: '07e2f1394b0ea80e2adca010ea8318df697001a005ba7452720edda4b0ce57b3' }] } }],
    encoding: 'HEX', validateOnly: true, consent: { adUserData: 'CONSENT_GRANTED' } });
  assert.equal(r.requestId, 'req-g1');
  await assert.rejects(sendGoogleAdsConversions({ fetch: mockFetch(() => ({ status: 403, body: { error: { message: 'Request had insufficient authentication scopes.', status: 'PERMISSION_DENIED', details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } } })),
    accessToken: 't', customerId: '1', conversionActionId: '2', events: [{ eventTime: NOW_S, clickIds: { gclid: 'g' } }] }), (e) => e.kind === 'auth' && /datamanager/.test(e.message));
});

test('ga4: live posts to /mp/collect (accepted unknown), validateOnly reads validationMessages', async () => {
  const row = { clientId: '123.456', userId: 'u1', timestampMicros: NOW_S * 1e6, event: { name: 'purchase', params: { value: 5, currency: 'USD', transaction_id: 'o1' } } };
  const f = mockFetch(() => ({ status: 204, text: '' }));
  const r = await sendGa4Events({ fetch: f, measurementId: 'G-ABC123', apiSecret: 'secret-xyz', rows: [row] });
  assert.equal(f.calls[0].origin + f.calls[0].path, 'https://www.google-analytics.com/mp/collect');
  assert.deepEqual(f.calls[0].query, { measurement_id: 'G-ABC123', api_secret: 'secret-xyz' });
  assert.deepEqual(f.calls[0].json, { client_id: '123.456', user_id: 'u1', timestamp_micros: NOW_S * 1e6, events: [row.event] });
  assert.equal(r.accepted, null);
  const d = mockFetch(() => ({ body: { validationMessages: [{ fieldPath: 'events', description: 'bad name' }] } }));
  const v = await sendGa4Events({ fetch: d, measurementId: 'G-ABC123', apiSecret: 'secret-xyz', rows: [row], validateOnly: true });
  assert.equal(d.calls[0].path, '/debug/mp/collect');
  assert.equal(v.accepted, 0); assert.match(v.failures[0].message, /bad name/);
});

test('hubspot: create → 409 existing → PATCH, then a note associated to the contact', async () => {
  const f = mockFetch((c) => {
    if (c.method === 'POST' && c.path === '/crm/v3/objects/contacts') return { status: 409, body: { message: 'Contact already exists. Existing ID: 4242' } };
    if (c.method === 'PATCH') return { body: { id: '4242' } };
    if (c.path === '/crm/v3/objects/notes') return { status: 201, body: { id: 'n1' } };
  });
  const r = await sendHubSpotConversions({ fetch: f, accessToken: 'hs-tok', rows: [{ email: 'a@example.org', firstName: 'Ann', title: 'Conversion: Purchase (10.00 USD)', body: 'line1\nline<2>', occurredAt: '2026-11-30T12:00:00.000Z' }] });
  assert.deepEqual(f.calls.map((c) => `${c.method} ${c.path}`), ['POST /crm/v3/objects/contacts', 'PATCH /crm/v3/objects/contacts/4242', 'POST /crm/v3/objects/notes']);
  assert.deepEqual(f.calls[1].json, { properties: { firstname: 'Ann' } });
  assert.deepEqual(f.calls[2].json, { properties: { hs_timestamp: '2026-11-30T12:00:00.000Z', hs_note_body: '<b>Conversion: Purchase (10.00 USD)</b><br>line1<br>line&lt;2&gt;' },
    associations: [{ to: { id: '4242' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }] });
  assert.equal(r.accepted, 1);
  await assert.rejects(sendHubSpotConversions({ fetch: mockFetch(() => ({ status: 401, body: {} })), accessToken: 'x', rows: [{ email: 'a@example.org' }] }), (e) => e.connector === 'hubspot');
});

test('salesforce: finds no person, creates a Lead with the default company, logs a completed task', async () => {
  const f = mockFetch((c) => {
    if (c.path.endsWith('/query')) return { body: { records: [] } };
    if (c.path.endsWith('/sobjects/Lead/')) return { status: 201, body: { id: '00Q1' } };
    if (c.path.endsWith('/sobjects/Task/')) return { status: 201, body: { id: '00T1' } };
  });
  const r = await sendSalesforceConversions({ fetch: f, instanceUrl: 'https://acme.my.salesforce.com', accessToken: 'sf', rows: [{ email: "o'neil@example.org", title: 'Conversion: Lead', body: 'x', occurredAt: '2026-11-30T12:00:00.000Z', createAs: 'lead' }] });
  assert.equal(f.calls[0].query.q, "SELECT Id FROM Contact WHERE Email = 'o\\'neil@example.org' LIMIT 1");
  assert.match(f.calls[1].query.q, /FROM Lead .* IsConverted = false/);
  assert.equal(f.calls[2].url, 'https://acme.my.salesforce.com/services/data/v68.0/sobjects/Lead/');
  assert.deepEqual(f.calls[2].json, { Email: "o'neil@example.org", LastName: "o'neil", Company: '[not provided]' });
  assert.deepEqual(f.calls[3].json, { Subject: 'Conversion: Lead', Description: 'x', Status: 'Completed', Priority: 'Normal', ActivityDate: '2026-11-30', WhoId: '00Q1' });
  assert.equal(r.accepted, 1);
});
