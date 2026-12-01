import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { meta, linkedin, reddit, tiktok, openai, googleAds, e164, toMinor, fromMinor } from '../../src/conversions/index.js';

const h = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const NOW = Date.parse('2026-11-30T12:00:00Z');

test('meta: per-field normalization follows the customer-information-parameters rules', () => {
  assert.equal(meta.normEmail('  Mary@Example.COM ').value, 'mary@example.com');
  assert.equal(meta.normEmail('not-an-email').error, 'is not an email address');
  assert.equal(meta.normPhone('(650)555-0112', { country: 'us' }).value, '16505550112');
  assert.equal(meta.normPhone('+44 20 7946 0958').value, '442079460958');
  assert.match(meta.normPhone('555-1212').note, /country code/);
  assert.equal(meta.normName('Valéry').value, 'valéry');
  assert.equal(meta.normName("O'Neil-Smith").value, 'oneilsmith');
  assert.equal(meta.normCity('New York').value, 'newyork');
  assert.equal(meta.normState('California').value, 'ca');
  assert.equal(meta.normZip('94025-1234').value, '94025');
  assert.equal(meta.normZip('M1 1AE').value, 'm11ae');
  assert.equal(meta.normCountry('United States').value, 'us');
  assert.equal(meta.normCountry('US').value, 'us');
  assert.equal(meta.normGender('Female').value, 'f');
  assert.equal(meta.normDob('2/16/1997', { now: NOW }).value, '19970216');
  assert.match(meta.normDob('03/04/1997', { now: NOW }).error, /ambiguous/);
});

test('meta: buildUserData hashes the hashed fields, passes the do-not-hash ones, never double-hashes', () => {
  const pre = h('already@example.org');
  const r = meta.buildUserData({ email: 'Mary@Example.com', phone: '+1 (650) 555-0112', firstName: 'Mary', country: 'US', zip: '94025-1234', externalId: 'cust-1',
    clientIpAddress: '203.0.113.9', clientUserAgent: 'Mozilla/5.0', fbclid: 'IwAR123', fbclidAtMs: 1764500000000, fbp: 'fb.1.1764500000000.12345' }, { nowMs: NOW });
  assert.equal(r.error, '');
  assert.deepEqual(r.user_data.em, [h('mary@example.com')]);
  assert.deepEqual(r.user_data.ph, [h('16505550112')]);
  assert.deepEqual(r.user_data.fn, [h('mary')]);
  assert.deepEqual(r.user_data.country, [h('us')]);
  assert.deepEqual(r.user_data.zp, [h('94025')]);
  assert.deepEqual(r.user_data.external_id, [h('cust-1')]);
  assert.equal(r.user_data.client_ip_address, '203.0.113.9');
  assert.equal(r.user_data.fbc, 'fb.1.1764500000000.IwAR123');
  assert.equal(r.user_data.fbp, 'fb.1.1764500000000.12345');
  assert.deepEqual(meta.buildUserData({ email: pre.toUpperCase() }).user_data.em, [pre]);
  assert.match(meta.buildUserData({ clientIpAddress: 'nope' }).error, /IPv4 or IPv6/);
  assert.match(meta.buildUserData({}).error, /at least one way to match/);
});

test('meta: a website event needs url + user agent; Purchase needs value + currency; batches refuse duplicates', () => {
  const ok = meta.buildServerEvent({ eventName: 'purchase', actionSource: 'website', eventTime: Math.floor(NOW / 1000), eventId: 'o1', eventSourceUrl: 'https://shop.example/thanks',
    email: 'a@example.net', clientUserAgent: 'UA', value: 10, currency: 'usd' }, { nowMs: NOW });
  assert.equal(ok.error, '');
  assert.equal(ok.event.event_name, 'Purchase');
  assert.deepEqual(ok.event.custom_data, { value: 10, currency: 'USD' });
  assert.match(meta.buildServerEvent({ eventName: 'Lead', actionSource: 'website', email: 'a@example.net' }, { nowMs: NOW }).error, /eventSourceUrl/);
  assert.match(meta.buildServerEvent({ eventName: 'Purchase', actionSource: 'other', email: 'a@example.net', value: 1 }, { nowMs: NOW }).error, /currency/);
  assert.match(meta.buildServerEvent({ eventName: 'Lead', actionSource: 'other', email: 'a@example.net', eventTime: Math.floor(NOW / 1000) - 8 * 86400 }, { nowMs: NOW }).error, /7 days/);
  const dup = meta.buildBatch([{ eventName: 'Lead', actionSource: 'other', eventId: 'x', email: 'a@example.net' }, { eventName: 'Lead', actionSource: 'other', eventId: 'x', email: 'c@example.test' }], { nowMs: NOW });
  assert.match(dup.error, /repeats/);
  assert.deepEqual(meta.dataProcessingFor('ca').fields, { data_processing_options: ['LDU'], data_processing_options_country: 1, data_processing_options_state: 1000 });
});

test('linkedin: lowercase + no whitespace, NO reddit-style dot/+tag stripping; IPv4 hashed by default', () => {
  assert.equal(linkedin.hashEmail(' Al.ice+Apple@Example.Com '), h('al.ice+apple@example.com'));
  assert.notEqual(linkedin.hashEmail('Al.ice+Apple@Example.Com'), h('alice@example.com'));
  const u = linkedin.buildConversionUser({ email: 'x@y.z', ipAddress: '198.51.100.7' });
  assert.deepEqual(u.user.userIds, [{ idType: 'SHA256_EMAIL', idValue: h('x@y.z') }, { idType: 'SHA256_IP_ADDRESS', idValue: h('198.51.100.7') }]);
  assert.match(linkedin.buildConversionUser({ firstName: 'A' }).error, /BOTH firstName and lastName/);
  assert.match(linkedin.buildConversionUser({ email: 'a@example.net', emailSha256: h('other@example.net') }).error, /disagree/);
  assert.match(linkedin.buildConversionUser({ externalIds: ['a', 'b'] }).error, /at most 1/);
  const e = linkedin.buildConversionEvent({ conversionId: 123456, conversionHappenedAt: Math.floor(NOW / 1000), email: 'a@example.net', amount: 50, currencyCode: 'usd' }, NOW);
  assert.equal(e.event.conversion, 'urn:lla:llaPartnerConversion:123456');
  assert.equal(e.event.conversionHappenedAt, NOW);
  assert.deepEqual(e.event.conversionValue, { currencyCode: 'USD', amount: '50' });
  assert.match(e.notes.join(' '), /SECONDS/);
});

test('reddit: canonicalise then hash (published worked examples)', () => {
  assert.equal(reddit.redditHashEmail('Al.ice+Apple@Example.Com'), h('alice@example.com'));
  assert.equal(reddit.redditHashPhone('+1 (415) 555-0144 ext. 789'), h('+14155550144'));
  assert.equal(reddit.redditHashPhone('+14155550144'), h('+14155550144'));
  assert.throws(() => reddit.redditHashPhone('444-1234'), /country and area code/);
  assert.equal(reddit.redditEventAt(1764500000), 1764500000000);
});

test('tiktok: email lowercase+hash, phone must be E.164, hashes pass through', () => {
  const sha = (s) => h(s);
  assert.equal(tiktok.tiktokHashUserField('email', ' A@Example.net ', sha).value, h('a@example.net'));
  assert.equal(tiktok.tiktokHashUserField('phone', '+1 213-555-0153', sha).value, h('+12135550153'));
  assert.equal(tiktok.tiktokHashUserField('phone', '5555550123', sha).ok, false);
  const pre = h('x');
  assert.equal(tiktok.tiktokHashUserField('email', pre.toUpperCase(), sha).value, pre);
  const ms = tiktok.tiktokEventPayloadCheck({ eventSource: 'web', eventSourceId: 'C1', events: [{ event: 'Purchase', eventTime: NOW, page: { url: 'https://x' } }] }, sha);
  assert.match(ms.why, /MILLISECONDS/);
});

test('openai: phone 8-15 digits, names stripped, money must be integer minor units, pid trap', () => {
  const u = openai.normalizeUser({ email: ' A@Example.net ', phone: '+1 (415) 555-0123', firstName: "O'Brien", country: 'us' }, 'events[0]');
  assert.deepEqual(u.emails_sha256, [h('a@example.net')]);
  assert.deepEqual(u.phone_numbers_sha256, [h('14155550123')]);
  assert.deepEqual(u.first_names_sha256, [h('obrien')]);
  assert.deepEqual(u.countries, ['US']);
  assert.throws(() => openai.normalizeConversionEvent({ id: '1', type: 'order_created', source_url: 'https://s.co', data: { amount: 129.99, currency: 'USD' } }, 0, NOW), /INTEGER/);
  assert.throws(() => openai.assertConversionsPid('clidsrc_123'), /conversion SOURCE id/);
  assert.equal(openai.assertConversionsPid('123456'), '123456');
  assert.deepEqual(openai.capiMissingScopes({ error: { message: 'Missing scopes: ads.third_party_events.write. Check that you have the correct role' } }), ['ads.third_party_events.write']);
  assert.equal(openai.capiRefusalKind({ status: 401, data: { error: { message: 'Missing scopes: a.b' } } }), 'scope');
  assert.equal(openai.capiRefusalKind({ status: 422 }), 'permanent');
  assert.equal(openai.capiRefusalKind({ status: 503 }), 'transient');
});

test('google data manager: every Google-published digest reproduces', () => {
  for (const v of googleAds.DM_VECTORS) {
    const got = v.kind === 'email' ? googleAds.dmHashEmail(v.raw) : googleAds.dmHashPhone(v.raw);
    assert.equal(got, v.hex, `${v.kind} ${v.raw}`);
  }
  assert.equal(googleAds.dmNormalizeEmail(['J.Doe+promo', 'GoogleMail.com'].join('@')), ['jdoe', 'googlemail.com'].join('@'));
  assert.equal(googleAds.dmNormalizeEmail('j.doe+promo@example.com'), 'j.doe+promo@example.com');
  assert.equal(googleAds.dmNormalizeName('Dr. Jane', 'given'), 'jane');
  const id = googleAds.dmUserIdentifiers({ firstName: 'Jane', lastName: 'Doe', countryCode: 'us', postalCode: '94043' });
  assert.deepEqual(id.identifiers, [{ address: { givenName: h('jane'), familyName: h('doe'), regionCode: 'US', postalCode: '94043' } }]);
});

test('units: E.164 never guesses, minor units follow the currency', () => {
  assert.equal(e164('+1 415 555 0123'), '+14155550123');
  assert.equal(e164('0044 20 7946 0958'), '+442079460958');
  assert.equal(e164('415 555 0123'), null);
  assert.equal(toMinor(24.99, 'USD'), 2499);
  assert.equal(toMinor(500, 'JPY'), 500);
  assert.equal(toMinor(1.234, 'KWD'), 1234);
  assert.equal(fromMinor('65215', 'USD'), 652.15);
});
