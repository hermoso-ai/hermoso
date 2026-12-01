import { fail } from '../internal.js';
import { merchantId } from './client.js';

export const MC_PROGRAM_STATES = ['NOT_ELIGIBLE', 'ELIGIBLE', 'ENABLED'];

export function mcProgramRows(programs) {
  return (Array.isArray(programs) ? programs : []).map(p => {
    const regions = Array.isArray(p?.activeRegionCodes) ? p.activeRegionCodes.map(String) : [];
    const unmet = (Array.isArray(p?.unmetRequirements) ? p.unmetRequirements : []).map(r => ({
      title: String(r?.title || ''),
      affectedRegionCodes: Array.isArray(r?.affectedRegionCodes) ? r.affectedRegionCodes.map(String) : [],
      documentationUri: String(r?.documentationUri || ''),
    }));
    return {
      program: String(p?.name || '').split('/').pop() || '',
      state: String(p?.state || ''),
      serving: regions.length > 0,
      activeRegionCodes: regions,
      unmetRequirements: unmet,
      documentationUri: String(p?.documentationUri || ''),
    };
  });
}

export function mcServingVerdict(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return 'Google returned no programs for this account at all, which is not the same as none being enabled — treat it as unknown and re-read.';
  const serving = list.filter(r => r.serving);
  const enabledNotServing = list.filter(r => r.state === 'ENABLED' && !r.serving);
  if (serving.length) {
    const bits = serving.map(r => `${r.program} in ${r.activeRegionCodes.length} region(s)`);
    return `SERVING: ${bits.join(', ')}.${enabledNotServing.length ? ` Also switched on but serving NOWHERE: ${enabledNotServing.map(r => r.program).join(', ')} — see the unmet requirements below.` : ''}`;
  }
  if (enabledNotServing.length) {
    return `NOT SERVING ANYWHERE. ${enabledNotServing.map(r => r.program).join(', ')} ${enabledNotServing.length === 1 ? 'is' : 'are'} switched on, but Google lists no active region for ${enabledNotServing.length === 1 ? 'it' : 'them'} — a program is active only in regions where every one of its requirements is met, so "enabled" here means configured, not running. The unmet requirements below are what is stopping it.`;
  }
  return 'NOT SERVING ANYWHERE, and no program is switched on. Nothing on this account is eligible to show in Shopping ads or free listings until one is enabled and its requirements are met.';
}

export const MC_REQUIREMENT_HINTS = [
  ['BUSINESS_INFORMATION', 'businessInfo — check the address, phone and customer service contact below; an empty address line or an unverified phone is the usual cause.'],
  ['HAS_SUPPORT_CONTACT', 'businessInfo.customerService — Google wants a support URL, email or phone on the account.'],
  ['HAS_KOREAN_BUSINESS_REGISTRATION_NUMBER', 'businessInfo.koreanBusinessRegistrationNumber — required only to serve in Korea, so it is safe to ignore if you do not sell there.'],
  ['SHIPPING', 'shippingSettings — the account needs at least one active shipping service covering the countries you sell to.'],
  ['RETURN', 'onlineReturnPolicies — the account needs a return policy for the region.'],
  ['WEBSITE_CLAIM', 'homepage — the store URL must be claimed by this Merchant Center account.'],
  ['TERMS_OF_SERVICE', 'termsOfService — the Merchant Center terms have not been accepted for this region.'],
];

export function mcRequirementHint(title) {
  const t = String(title || '').toUpperCase();
  const hit = MC_REQUIREMENT_HINTS.find(([k]) => t.startsWith(k));
  return hit ? hit[1] : '';
}

export function mcBusinessInfoGaps(info) {
  const b = info || {}, addr = b.address || {}, cs = b.customerService || {};
  const lines = (Array.isArray(addr.addressLines) ? addr.addressLines : []).map(s => String(s || '').trim()).filter(Boolean);
  const gaps = [];
  if (!String(addr.regionCode || '').trim()) gaps.push('address.regionCode');
  if (!lines.length) gaps.push('address.addressLines (present but empty)');
  if (!String(addr.postalCode || '').trim()) gaps.push('address.postalCode');
  if (!String(addr.locality || '').trim()) gaps.push('address.locality');
  if (!String(b.phone?.regionCode || b.phone?.nationalNumber || '').trim()) gaps.push('phone');
  else if (b.phoneVerificationState === 'PHONE_VERIFICATION_STATE_UNVERIFIED') gaps.push('phone is set but UNVERIFIED');
  if (!String(cs.uri || '').trim() && !String(cs.email || '').trim() && !String(cs.phone?.nationalNumber || '').trim()) gaps.push('customerService (no URL, email or phone)');
  return {
    regionCode: String(addr.regionCode || ''),
    addressLines: lines,
    locality: String(addr.locality || ''),
    postalCode: String(addr.postalCode || ''),
    administrativeArea: String(addr.administrativeArea || ''),
    phoneVerificationState: String(b.phoneVerificationState || ''),
    customerService: { uri: String(cs.uri || ''), email: String(cs.email || '') },
    gaps,
  };
}

export function mcShippingSummary(settings) {
  const services = Array.isArray(settings?.services) ? settings.services : [];
  const rows = services.map(s => ({
    serviceName: String(s?.serviceName || ''),
    active: s?.active === true,
    deliveryCountries: (Array.isArray(s?.deliveryCountries) ? s.deliveryCountries : []).map(String),
    currencyCode: String(s?.currencyCode || ''),
    shipmentType: String(s?.shipmentType || ''),
    rateGroups: Array.isArray(s?.rateGroups) ? s.rateGroups.length : 0,
  }));
  const active = rows.filter(r => r.active);
  const countries = [...new Set(active.flatMap(r => r.deliveryCountries))];
  return {
    services: rows, activeCount: active.length,
    countriesCovered: countries,
    warehouses: Array.isArray(settings?.warehouses) ? settings.warehouses.length : 0,
    note: rows.length
      ? `${active.length} active shipping service(s) of ${rows.length}, covering ${countries.length ? countries.join(', ') : 'no countries'}.`
      : 'This account has shipping settings but no services in them, so nothing is shippable anywhere.',
  };
}

export function mcAbsentOrFailed(status, anySiblingSucceeded) {
  return (Number(status) === 404 && !!anySiblingSucceeded) ? 'absent' : 'failed';
}

/** The whole serving diagnosis for one account. */
export async function merchantAccountStatus(m, input = {}) {
  const acct = merchantId(input.merchantCenterId);
  if (!acct) fail('Pass merchantCenterId (from listMerchantAccounts).');
  const base = `/accounts/v1/accounts/${acct}`;
  const READS = [
    ['programs', `${base}/programs`, { pageSize: 1000 }],
    ['homepage', `${base}/homepage`, null],
    ['businessInfo', `${base}/businessInfo`, null],
    ['shippingSettings', `${base}/shippingSettings`, null],
    ['returnPolicies', `${base}/onlineReturnPolicies`, { pageSize: 100 }],
    ['termsOfService', `${base}/termsOfServiceAgreementStates:retrieveForApplication`, null],
    ['automaticImprovements', `${base}/automaticImprovements`, null],
    ['autofeedSettings', `${base}/autofeedSettings`, null],
  ];
  const settled = await Promise.allSettled(READS.map(([, path, params]) => m.call(path, params ? { params } : {})));
  const got = Object.fromEntries(READS.map(([key], i) => [key, settled[i]]));
  const anyOk = settled.some((r) => r.status === 'fulfilled');
  const absent = [], failed = [];
  for (const [key] of READS) { const r = got[key]; if (r.status === 'fulfilled') continue; (mcAbsentOrFailed(r.reason?.status, anyOk) === 'absent' ? absent : failed).push(key); }
  const v = (key) => (got[key].status === 'fulfilled' ? got[key].value : null);
  const programs = mcProgramRows(v('programs')?.programs);
  const home = v('homepage');
  const biz = v('businessInfo') ? mcBusinessInfoGaps(v('businessInfo')) : null;
  const ship = v('shippingSettings') ? mcShippingSummary(v('shippingSettings')) : null;
  const tos = v('termsOfService');
  const policies = (v('returnPolicies')?.onlineReturnPolicies || []).map((rp) => ({ returnPolicyId: String(rp?.name || '').split('/').pop() || '', label: String(rp?.label || ''), countries: (Array.isArray(rp?.countries) ? rp.countries : []).map(String) }));
  const unmet = programs.flatMap((pr) => pr.unmetRequirements.map((r) => ({ program: pr.program, ...r, fixWhere: mcRequirementHint(r.title) })));
  const programsOk = got.programs.status === 'fulfilled';
  return {
    merchantCenterId: acct, serving: programs.some((pr) => pr.serving),
    verdict: programsOk ? mcServingVerdict(programs) : 'The programs read failed, so whether this account is serving is UNKNOWN, not "no".',
    programs: programsOk ? programs : null, unmetRequirements: programsOk ? unmet : null,
    homepage: home ? { uri: String(home.uri || ''), claimed: home.claimed === true } : null,
    businessInfo: biz,
    shipping: absent.includes('shippingSettings') ? { configured: false, note: 'This account has NO shipping settings at all: a Shopping campaign cannot serve in a country with no shipping service covering it.' } : ship ? { configured: true, ...ship } : null,
    returnPolicies: got.returnPolicies.status === 'fulfilled' ? policies : null,
    termsOfService: tos ? { regionCode: String(tos.regionCode || ''), kind: String(tos.termsOfServiceKind || ''), accepted: !!tos.accepted, requiredFileUri: String(tos.required?.tosFileUri || '') } : null,
    automaticImprovements: v('automaticImprovements'),
    autofeed: v('autofeedSettings') ? { enableProducts: v('autofeedSettings').enableProducts === true, eligible: v('autofeedSettings').eligible === true } : null,
    partial: failed.length > 0,
    warning: failed.length ? `Could not read ${failed.join(', ')}, so ${failed.length === 1 ? 'that is' : 'those are'} UNKNOWN rather than not configured.` : '',
    note: [
      programsOk ? mcServingVerdict(programs) : 'The programs read failed, so whether this account is serving is UNKNOWN.',
      home ? (home.claimed ? `Homepage ${home.uri || '(none set)'} is claimed.` : `Homepage ${home.uri || '(none set)'} is NOT CLAIMED, which on its own stops the whole account serving.`) : '',
      biz?.gaps.length ? `businessInfo is missing: ${biz.gaps.join(', ')}.` : '',
      absent.includes('shippingSettings') ? 'No shipping settings are configured at all.' : ship ? ship.note : '',
      tos && !tos.accepted ? 'The Merchant Center terms of service have NOT been accepted for this region.' : '',
    ].filter(Boolean).join(' '),
  };
}
