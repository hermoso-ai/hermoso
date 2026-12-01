import { test } from 'node:test';
import assert from 'node:assert/strict';
import { a2pBundlePlan, runA2pBundles, primaryProfileOf, policyGaps, evaluationText, A2P_POLICIES } from '../src/a2p.js';
import { PHONE_API } from '../src/providers.js';
import { createPhoneClient } from '../src/client.js';
import { httpFromFetch } from '../src/http.js';
import { fakeFetch, TW_SID, TW_TOKEN } from './helpers/fake-fetch.js';

const BU = (ch) => `BU${ch.repeat(32)}`;
const business = {
  notificationEmail: 'compliance@example.com', legalName: 'Example Shop LLC', businessType: 'limited liability corporation', industry: 'retail',
  registrationNumber: '12-3456789', website: 'https://shop.example.com', companyType: 'private',
  address: { street: '1 Example St', city: 'Springfield', region: 'IL', postalCode: '62701' },
  representative: { firstName: 'Sam', lastName: 'Lee', email: 'sam@example.com', phone: '+1 (415) 555-0123', title: 'Owner', jobPosition: 'ceo' },
};

test('a2pBundlePlan: every problem at once, values answered in Twilio\'s spelling', () => {
  const bad = a2pBundlePlan({ businessType: 'sole prop', registrationNumber: '123', website: 'shop.example.com', companyType: 'public', brandContactEmail: ['me', 'gmail.com'].join('@') });
  assert.equal(bad.ok, false);
  for (const want of [/notificationEmail/, /legalName/, /businessType/, /industry/, /not an EIN/, /full https/, /address\.street/, /representative\.firstName/, /stockExchange/, /stockTicker/, /company address/]) assert.ok(bad.errors.some((e) => want.test(e)), String(want));
  const ok = a2pBundlePlan(business);
  assert.ok(ok.ok, ok.errors.join('; '));
  assert.equal(ok.plan.customerProfile.businessInformation.business_type, 'Limited Liability Corporation');
  assert.equal(ok.plan.customerProfile.businessInformation.business_industry, 'RETAIL');
  assert.equal(ok.plan.customerProfile.businessInformation.business_regions_of_operation, 'USA_AND_CANADA');
  assert.equal(ok.plan.customerProfile.representative.phone_number, '+14155550123');
  assert.equal(ok.plan.customerProfile.representative.job_position, 'CEO');
  assert.equal(a2pBundlePlan({ ...business, customerProfileSid: 'BUxyz' }).ok, false);
});

test('primary profile picking, policy gaps and evaluation text', () => {
  const p = primaryProfileOf([{ id: 'a', policySid: 'RN1', status: 'twilio-rejected' }, { id: 'b', policySid: 'RN1', status: 'twilio-approved' }, { id: 'c', policySid: 'RN2', status: 'twilio-approved' }], { RN1: 'Primary Customer Profile of type Business', RN2: 'Secondary' });
  assert.equal(p.usable.id, 'b'); assert.equal(p.unusable[0].id, 'a');
  assert.deepEqual(policyGaps({ requirements: { end_user: [{ type: 'x', name: 'X', fields: ['f1', 'f2'] }, { type: 'y_2', fields: [] }] } }, { x: { f1: 1 } }), ['x.f2']);
  assert.equal(evaluationText([{ passed: false, requirement_friendly_name: 'Business info', invalid: [{ friendly_name: 'EIN', failure_reason: 'mismatch' }] }]), 'Business info (EIN: mismatch)');
});

/** An in-memory Trust Hub reached over the real provider code. */
function trustHub({ evaluation = 'compliant' } = {}) {
  const objects = [];
  let n = 0;
  const f = fakeFetch((req) => {
    const p = req.url.pathname;
    if (req.method === 'GET' && p.startsWith('/v1/Policies/')) return { json: { sid: p.split('/').pop(), friendly_name: p.endsWith('RNprimary') ? 'Primary Customer Profile of type Business' : 'policy', requirements: { end_user: [] } } };
    if (req.method === 'GET' && p === '/v1/CustomerProfiles') return { json: { results: [{ sid: BU('9'), friendly_name: 'Primary', status: 'twilio-approved', policy_sid: 'RNprimary' }] } };
    if (req.method === 'GET' && p === '/v1/TrustProducts') return { json: { results: [] } };
    if (req.method === 'POST' && /Evaluations$/.test(p)) return { status: 201, json: { sid: 'EL1', status: evaluation, results: evaluation === 'compliant' ? [] : [{ passed: false, requirement_friendly_name: 'Business Information', failure_reason: 'missing EIN' }] } };
    if (req.method === 'POST' && /\/(CustomerProfiles|TrustProducts)\/BU\w+$/.test(p)) { assert.equal(req.form.get('Status'), 'pending-review'); return { json: { sid: p.split('/').pop(), status: 'pending-review' } }; }
    if (req.method === 'DELETE') { objects.push(`deleted ${p}`); return { status: 204 }; }
    if (req.method === 'POST') {
      n += 1; const sid = /Addresses/.test(p) ? `AD${n}` : /EndUsers/.test(p) ? `IT${n}` : /SupportingDocuments/.test(p) ? `RD${n}` : /EntityAssignments/.test(p) ? `BV${n}` : BU(String(n % 10));
      objects.push(`${p} ${[...(req.form || [])].map(([k]) => k).join(',')}`);
      if (/EndUsers/.test(p)) JSON.parse(req.form.get('Attributes'));
      return { status: 201, json: { sid, status: 'draft', object_sid: req.form?.get('ObjectSid') } };
    }
    return { status: 404, json: { message: p } };
  });
  f.objects = objects;
  return f;
}
const c = (fetch) => ({ http: httpFromFetch(fetch), provider: 'twilio', sid: TW_SID, user: TW_SID, pass: TW_TOKEN, base: { trusthub: 'https://trusthub.twilio.com' } });

test('runA2pBundles: dry run reads only; confirm builds, evaluates and submits both bundles', async () => {
  const f = trustHub();
  const dry = await runA2pBundles(PHONE_API.twilio, c(f), business);
  assert.equal(dry.dryRun, true); assert.equal(dry.primaryProfileSid, BU('9'));
  assert.ok(f.calls.every((r) => r.method === 'GET'), 'a dry run writes nothing');
  assert.ok(f.calls.some((r) => r.url.pathname === `/v1/Policies/${A2P_POLICIES.trustProduct}`));
  const g = trustHub();
  const done = await runA2pBundles(PHONE_API.twilio, c(g), business, { confirm: true });
  assert.equal(done.ok, true); assert.ok(done.customerProfileBundleSid && done.a2pProfileBundleSid);
  assert.equal(done.status.a2pProfile, 'pending-review');
  assert.ok(g.objects.some((o) => o.startsWith('/2010-04-01/Accounts/') && o.includes('Addresses.json')));
});

test('runA2pBundles: a noncompliant evaluation removes what the run made', async () => {
  const f = trustHub({ evaluation: 'noncompliant' });
  const r = await runA2pBundles(PHONE_API.twilio, c(f), business, { confirm: true });
  assert.equal(r.ok, false); assert.equal(r.noncompliant, 'customerProfile');
  assert.match(r.note, /Business Information \(missing EIN\)/);
  assert.ok(f.objects.filter((o) => o.startsWith('deleted')).length >= 3, 'its drafts were deleted');
});

test('registerBrand checks the bundle ids it was handed before filing anything', async () => {
  const f = fakeFetch((req) => (req.url.pathname.startsWith('/v1/CustomerProfiles/') ? { status: 404, json: { message: 'not found' } } : { json: { sid: BU('2'), account_sid: TW_SID, friendly_name: 'A2P', status: 'twilio-approved' } }));
  const phone = createPhoneClient({ provider: 'twilio', accountSid: TW_SID, authToken: TW_TOKEN, fetch: f });
  await assert.rejects(phone.registerBrand({ customerProfileBundleSid: BU('1'), a2pProfileBundleSid: BU('2'), confirm: true }), (e) => /no Customer Profile bundle with that id/.test(e.message) && e.refs.length === 2);
  await assert.rejects(phone.registerBrand({ customerProfileBundleSid: 'BUshort', a2pProfileBundleSid: BU('2') }), /not a Twilio Customer Profile bundle id/);
  assert.ok(f.calls.every((r) => r.method === 'GET'));
});
