import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_API, PhoneApiError } from '../src/providers.js';
import { twilioOps, telnyxOps, transferTwiml, rateForOrigin, alphaSenderProblem, samplesProblem, rcsBasicsFrom, filterCalls } from '../src/ops.js';
import { httpFromFetch } from '../src/http.js';
import { fakeFetch, basic, TW_SID, TW_TOKEN } from './helpers/fake-fetch.js';

const twC = (fetch) => ({ http: httpFromFetch(fetch), provider: 'twilio', sid: TW_SID, user: TW_SID, pass: TW_TOKEN });
const tnC = (fetch, extra = {}) => ({ http: httpFromFetch(fetch), provider: 'telnyx', key: 'KEY_test', ...extra });

test('Twilio sendMessage: Basic auth, form body, repeated MediaUrl, Messaging Service schedule', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.method, 'POST');
    assert.equal(req.url.origin + req.url.pathname, `https://api.twilio.com/2010-04-01/Accounts/${TW_SID}/Messages.json`);
    assert.equal(req.headers.authorization, basic(TW_SID, TW_TOKEN));
    assert.equal(req.form.get('To'), '+14155550124');
    assert.deepEqual(req.form.getAll('MediaUrl'), ['https://m.example.com/a.jpg', 'https://m.example.com/b.jpg']);
    return { status: 201, json: { sid: 'SM123', from: '+14155550123', to: '+14155550124', body: 'hi', status: 'queued', direction: 'outbound-api', num_segments: '1', num_media: '2' } };
  });
  const m = await PHONE_API.twilio.sendMessage(twC(f), { from: '+14155550123', to: '+14155550124', text: 'hi', mediaUrls: ['https://m.example.com/a.jpg', 'https://m.example.com/b.jpg'], statusUrl: 'https://h.example.com/status' });
  assert.equal(m.id, 'SM123'); assert.equal(m.direction, 'out'); assert.equal(m.channel, 'mms'); assert.equal(m.segments, 1);
  assert.equal(f.calls[0].form.get('StatusCallback'), 'https://h.example.com/status');

  const g = fakeFetch((req) => {
    assert.equal(req.form.get('MessagingServiceSid'), `MG${'b'.repeat(32)}`);
    assert.equal(req.form.get('From'), null, 'From is replaced by the service');
    assert.equal(req.form.get('ScheduleType'), 'fixed');
    assert.equal(req.form.get('SendAt'), '2026-02-01T10:00:00.000Z');
    return { status: 201, json: { sid: 'SM2', status: 'scheduled', from: '', to: '+14155550124' } };
  });
  const s = await PHONE_API.twilio.sendMessage(twC(g), { to: '+14155550124', text: 'later', sendAt: '2026-02-01T10:00:00.000Z', messagingServiceSid: `MG${'b'.repeat(32)}` });
  assert.equal(s.channel, 'pending');
});

test('Twilio searchNumbers + errors carry code and status', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.url.pathname, `/2010-04-01/Accounts/${TW_SID}/AvailablePhoneNumbers/US/TollFree.json`);
    assert.equal(req.url.searchParams.get('SmsEnabled'), 'true');
    assert.equal(req.url.searchParams.get('PageSize'), '5');
    return { json: { available_phone_numbers: [{ phone_number: '+18005550100', friendly_name: '(800) 555-0100', capabilities: { SMS: true, MMS: false, voice: true }, iso_country: 'US' }] } };
  });
  const rows = await PHONE_API.twilio.searchNumbers(twC(f), { type: 'toll_free', sms: true, limit: 5 });
  assert.deepEqual(rows[0].capabilities, { sms: true, mms: false, voice: true });
  const e = fakeFetch(() => ({ status: 400, json: { code: 21610, message: 'Attempt to send to unsubscribed recipient' } }));
  await assert.rejects(PHONE_API.twilio.sendMessage(twC(e), { from: '+14155550123', to: '+14155550124', text: 'x' }), (err) => err instanceof PhoneApiError && err.code === 21610 && err.status === 400);
});

test('Twilio identify falls back to listing numbers for an API key', async () => {
  const f = fakeFetch((req) => (req.url.pathname.endsWith(`${TW_SID}.json`) ? { status: 403, json: { message: 'forbidden' } } : { json: { incoming_phone_numbers: [] } }));
  const c = { ...twC(f), user: `SK${'c'.repeat(32)}`, pass: 'secret' };
  const r = await PHONE_API.twilio.identify(c);
  assert.equal(r.id, TW_SID);
  assert.equal(f.calls.length, 2);
});

test('Telnyx sendMessage: Bearer auth, JSON body, MMS type, per-message webhook', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.url.href, 'https://api.telnyx.com/v2/messages');
    assert.equal(req.headers.authorization, 'Bearer KEY_test');
    assert.deepEqual(req.json, { from: '+14155550123', to: '+14155550124', text: 'pic', media_urls: ['https://m.example.com/a.jpg'], type: 'MMS', webhook_url: 'https://h.example.com/status', use_profile_webhooks: false });
    return { json: { data: { id: 'msg1', from: { phone_number: '+14155550123' }, to: [{ phone_number: '+14155550124', status: 'queued' }], text: 'pic', parts: 1, media: [{ url: 'https://m.example.com/a.jpg' }] } } };
  });
  const m = await PHONE_API.telnyx.sendMessage(tnC(f), { from: '+14155550123', to: '+14155550124', text: 'pic', mediaUrls: ['https://m.example.com/a.jpg'], statusUrl: 'https://h.example.com/status' });
  assert.equal(m.id, 'msg1'); assert.equal(m.status, 'queued'); assert.equal(m.media, 1);
  assert.equal(await PHONE_API.telnyx.listMessages(), null, 'Telnyx has no message history read');
});

test('Telnyx search uses filter[...] params; errors map from {errors:[...]}', async () => {
  const f = fakeFetch((req) => {
    assert.equal(req.url.searchParams.get('filter[country_code]'), 'US');
    assert.equal(req.url.searchParams.get('filter[national_destination_code]'), '415');
    assert.deepEqual(req.url.searchParams.getAll('filter[features][]'), ['sms', 'voice']);
    return { json: { data: [{ phone_number: '+14155550100', features: [{ name: 'sms' }, { name: 'voice' }], region_information: [{ region_type: 'state', region_name: 'CA' }], cost_information: { monthly_cost: '1.00', upfront_cost: '1.00', currency: 'USD' } }] } };
  });
  const rows = await PHONE_API.telnyx.searchNumbers(tnC(f), { areaCode: '415', sms: true, voice: true });
  assert.equal(rows[0].region, 'CA'); assert.deepEqual(rows[0].capabilities, { sms: true, mms: false, voice: true }); assert.equal(rows[0].monthlyCost.amount, 1);
  const e = fakeFetch(() => ({ status: 422, json: { errors: [{ code: '40300', title: 'Blocked', detail: 'opted out' }] } }));
  await assert.rejects(PHONE_API.telnyx.sendMessage(tnC(e), { from: '+14155550123', to: '+14155550124', text: 'x' }), (err) => err.code === 40300 && err.message === 'opted out');
});

test('Telnyx call history needs the TeXML account id, and says so without calling', async () => {
  const f = fakeFetch(() => { throw new Error('no request expected'); });
  await assert.rejects(PHONE_API.telnyx.listCalls(tnC(f)), (e) => e.own === true && e.status === 409);
  const g = fakeFetch((req) => { assert.equal(req.url.pathname, '/v2/texml/Accounts/acct-1/Calls'); assert.deepEqual(req.json.TimeLimit, 14400); return { json: { call_sid: 'v3:abc', status: 'queued' } }; });
  const r = await PHONE_API.telnyx.createCall(tnC(g, { texmlAccountSid: 'acct-1' }), { to: '+14155550124', from: '+14155550123', twiml: '<Response/>', applicationId: 'app1', timeLimit: 99999 });
  assert.equal(r.id, 'v3:abc');
});

test('ops: lookup line types, voice price by origin, call transfer, rules', async () => {
  const f = fakeFetch((req) => {
    if (req.url.host === 'lookups.twilio.com') { assert.equal(req.url.searchParams.get('Fields'), 'line_type_intelligence'); return { json: { valid: true, phone_number: '+14155550124', country_code: 'US', line_type_intelligence: { type: 'landline', carrier_name: 'Example Tel' } } }; }
    if (req.url.host === 'pricing.twilio.com') return { json: { country: 'United States', iso_country: 'US', price_unit: 'usd', outbound_call_prices: [{ current_price: '0.014', origination_prefixes: ['ALL'] }, { current_price: '0.01', origination_prefixes: ['1415'] }] } };
    assert.equal(req.form.get('Twiml'), transferTwiml({ to: 'sip:desk@example.com' }));
    return { json: { sid: 'CA1', status: 'in-progress' } };
  });
  const lk = await twilioOps.lookup(twC(f), '+14155550124');
  assert.equal(lk.lineType, 'landline'); assert.equal(lk.textable, false);
  const pr = await twilioOps.voicePrice(twC(f), { to: '+14155550124', from: '+14155550123' });
  assert.equal(pr.perMinute, 0.01); assert.equal(pr.currency, 'USD');
  await twilioOps.updateCall(twC(f), 'CA1', { twiml: transferTwiml({ to: 'sip:desk@example.com' }) });
  assert.equal(rateForOrigin([{ current_price: '0.02', origination_prefixes: ['44'] }, { current_price: '0.03', origination_prefixes: ['33'] }]), 0.03, 'no origin known: the highest rate');
  assert.equal(alphaSenderProblem('ACME'), '');
  assert.match(alphaSenderProblem('123'), /at least one letter/);
  assert.match(alphaSenderProblem('ACME SHOP LONG'), /at most 11/);
  assert.match(samplesProblem(['short']), /2 to 5/);
  assert.equal(samplesProblem(['a'.repeat(25), 'b'.repeat(25)]), '');
  assert.ok(rcsBasicsFrom({}).problems.length > 3);
  const rows = filterCalls([{ id: '1', direction: 'inbound', from: '+14155550124', startedAt: '2026-01-02T00:00:00Z' }, { id: '2', direction: 'outbound', to: '+14155550125', startedAt: '2026-01-03T00:00:00Z' }], { direction: 'in' });
  assert.deepEqual(rows.map((r) => r.id), ['1']);
});

test('ops on Telnyx: 10DLC OTP verify and RCS capability check', async () => {
  const f = fakeFetch((req) => {
    if (req.method === 'PUT') { assert.equal(req.url.pathname, '/v2/10dlc/brand/B1/smsOtp'); assert.deepEqual(req.json, { otpPin: '123456' }); return { json: {} }; }
    assert.deepEqual(req.json, { agent_id: 'ag1', phone_numbers: ['+14155550124'] });
    return { json: { data: [{ phone_number: '+14155550124', agent_id: 'ag1', features: ['RICHCARD'] }] } };
  });
  assert.deepEqual(await telnyxOps.verifyOtp(tnC(f), 'B1', 123456), { brandId: 'B1', verified: true });
  const caps = await telnyxOps.rcsCapabilities(tnC(f), 'ag1', ['+14155550124']);
  assert.equal(caps[0].rcs, true);
});
