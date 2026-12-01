
const str = (v) => String(v ?? '').trim();
export const A2P_POLICIES = Object.freeze({ secondaryCustomerProfile: 'RNdfbf3fae0e1107f8aded0e7cead80bf5', trustProduct: 'RNb0d4771c2c98518d916a3d4cd70a8f8b' });
export const A2P_CONSOLE_PROFILES = 'https://console.twilio.com/us1/account/trust-hub/customer-profiles';
export const A2P_ENUMS = Object.freeze({
  businessType: ['Co-operative', 'Corporation', 'Limited Liability Corporation', 'Non-profit Corporation', 'Partnership'],
  industry: ['AGRICULTURE', 'AUTOMOTIVE', 'BANKING', 'CONSTRUCTION', 'CONSUMER', 'EDUCATION', 'ELECTRONICS', 'ENGINEERING', 'ENERGY', 'FAST_MOVING_CONSUMER_GOODS', 'FINANCIAL', 'FINTECH', 'FOOD_AND_BEVERAGE', 'GOVERNMENT', 'HEALTHCARE', 'HOSPITALITY', 'INSURANCE', 'JEWELRY', 'LEGAL', 'MANUFACTURING', 'MEDIA', 'NOT_FOR_PROFIT', 'OIL_AND_GAS', 'ONLINE', 'PROFESSIONAL_SERVICES', 'RAW_MATERIALS', 'REAL_ESTATE', 'RELIGION', 'RETAIL', 'TECHNOLOGY', 'TELECOMMUNICATIONS', 'TRANSPORTATION', 'TRAVEL'],
  registrationIdType: ['EIN', 'DUNS', 'CBN', 'CN', 'ACN', 'CIN', 'VAT', 'VATRN', 'RN', 'Other'],
  regions: ['AFRICA', 'ASIA', 'EUROPE', 'LATIN_AMERICA', 'USA_AND_CANADA'],
  companyType: ['private', 'public', 'non-profit', 'government'],
  stockExchange: ['AMEX', 'AMX', 'ASX', 'B3', 'BME', 'BSE', 'FRA', 'ICEX', 'JPX', 'JSE', 'KRX', 'LON', 'NASDAQ', 'NONE', 'NYSE', 'NSE', 'OMX', 'OTHER', 'SEHK', 'SGX', 'SSE', 'STO', 'SWX', 'SZSE', 'TSX', 'TWSE', 'VSE'],
  jobPosition: ['Director', 'GM', 'VP', 'CEO', 'CFO', 'General Counsel', 'Other'],
});
const pick = (list, v) => { const k = str(v).toLowerCase().replace(/[\s_-]+/g, ''); return list.find((x) => x.toLowerCase().replace(/[\s_-]+/g, '') === k) || ''; };
const E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|aol|icloud|proton(mail)?|gmx|mail|yandex)\./i;

/**
 * The business details → exactly what Twilio is sent, or every problem at once (one round trip for the user, not five).
 * Field names are ours (camelCase); `attributes` are Twilio's keys, verbatim from Twilio's ISV registration docs.
 */
export function a2pBundlePlan(b = {}) {
  const errors = [];
  const need = (v, what) => { if (!str(v)) errors.push(what); return str(v); };
  const reuse = str(b.customerProfileSid);
  const out = { reuseCustomerProfile: reuse || null };
  if (reuse && !/^BU[0-9a-fA-F]{32}$/.test(reuse)) errors.push(`customerProfileSid "${reuse}" is not a Trust Hub bundle id (BU followed by 32 characters)`);
  const email = need(b.notificationEmail || b.email, 'notificationEmail (where Twilio sends review updates)');
  if (email && !EMAIL.test(email)) errors.push(`notificationEmail "${email}" is not an email address`);
  out.email = email;
  if (!reuse) {
    const legalName = need(b.legalName, 'legalName (the exact legal name registered with the tax id)');
    const businessType = pick(A2P_ENUMS.businessType, b.businessType);
    if (!businessType) errors.push(`businessType: one of ${A2P_ENUMS.businessType.join(', ')}${str(b.businessType) ? ` ("${str(b.businessType)}" is not)` : ''} (a sole proprietor registers as SOLE_PROPRIETOR with createBrand instead)`);
    const industry = pick(A2P_ENUMS.industry, b.industry);
    if (!industry) errors.push(`industry: one of ${A2P_ENUMS.industry.join(', ')}${str(b.industry) ? ` ("${str(b.industry)}" is not)` : ''}`);
    const idType = pick(A2P_ENUMS.registrationIdType, b.registrationIdType || 'EIN');
    if (!idType) errors.push(`registrationIdType: one of ${A2P_ENUMS.registrationIdType.join(', ')}`);
    const idNum = need(b.registrationNumber, 'registrationNumber (the EIN, as 00-0000000, or the id registrationIdType names)');
    if (idType === 'EIN' && idNum && !/^\d{2}-?\d{7}$/.test(idNum)) errors.push(`registrationNumber "${idNum}" is not an EIN (00-0000000)`);
    const website = need(b.website, 'website (a live site about this business, no login, not parked)');
    if (website && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(website)) errors.push(`website "${website}" is not a full https:// address`);
    const regionsIn = (Array.isArray(b.regions) && b.regions.length ? b.regions : ['USA_AND_CANADA']).map((r) => ({ r, v: pick(A2P_ENUMS.regions, r) }));
    for (const x of regionsIn) if (!x.v) errors.push(`regions: "${x.r}" is not one of ${A2P_ENUMS.regions.join(', ')}`);
    const social = (Array.isArray(b.socialUrls) ? b.socialUrls : []).map(str).filter(Boolean);
    const a = b.address && typeof b.address === 'object' ? b.address : {};
    const address = { customerName: legalName, street: need(a.street, 'address.street'), streetSecondary: str(a.street2 || a.streetSecondary), city: need(a.city, 'address.city'), region: need(a.region || a.state, 'address.region (state or province)'), postalCode: need(a.postalCode, 'address.postalCode'), isoCountry: (str(a.country) || 'US').toUpperCase() };
    if (!/^[A-Z]{2}$/.test(address.isoCountry)) errors.push(`address.country "${address.isoCountry}" is not a 2-letter country code`);
    const r = b.representative && typeof b.representative === 'object' ? b.representative : {};
    const rep = { first_name: need(r.firstName, 'representative.firstName'), last_name: need(r.lastName, 'representative.lastName'), email: need(r.email, 'representative.email'), phone_number: need(r.phone, 'representative.phone (+E.164, e.g. +14155550123)'), business_title: need(r.title, 'representative.title (their exact job title)'), job_position: pick(A2P_ENUMS.jobPosition, r.jobPosition || 'Other') };
    if (rep.email && !EMAIL.test(rep.email)) errors.push(`representative.email "${rep.email}" is not an email address`);
    if (rep.phone_number && !E164.test(rep.phone_number.replace(/[\s().-]/g, ''))) errors.push(`representative.phone "${rep.phone_number}" is not a full international number (+14155550123)`);
    else rep.phone_number = rep.phone_number.replace(/[\s().-]/g, '');
    if (!rep.job_position) errors.push(`representative.jobPosition: one of ${A2P_ENUMS.jobPosition.join(', ')}`);
    out.customerProfile = {
      name: legalName, address,
      businessInformation: { business_name: legalName, business_type: businessType, business_industry: industry, business_registration_identifier: idType, business_registration_number: idNum, business_identity: 'direct_customer', business_regions_of_operation: regionsIn.map((x) => x.v).filter(Boolean).join(','), website_url: website, ...(social.length ? { social_media_profile_urls: social.join(',') } : {}) },
      representative: rep,
    };
  }
  const companyType = pick(A2P_ENUMS.companyType, b.companyType);
  if (!companyType) errors.push(`companyType: one of ${A2P_ENUMS.companyType.join(', ')}${str(b.companyType) ? ` ("${str(b.companyType)}" is not)` : ''}`);
  const profile = { company_type: companyType };
  if (companyType === 'public') {
    const ex = pick(A2P_ENUMS.stockExchange, b.stockExchange); if (!ex) errors.push(`stockExchange (a public company): one of ${A2P_ENUMS.stockExchange.join(', ')}`);
    const tk = need(b.stockTicker, 'stockTicker (a public company)');
    const bce = need(b.brandContactEmail, 'brandContactEmail (required for a public company: Twilio emails it a one-time check)');
    if (bce && (!EMAIL.test(bce) || FREE_MAIL.test(bce))) errors.push(`brandContactEmail "${bce}" must be a company address, not a free or personal one`);
    Object.assign(profile, { stock_exchange: ex, stock_ticker: tk, brand_contact_email: bce });
  } else if (str(b.brandContactEmail)) profile.brand_contact_email = str(b.brandContactEmail);
  out.trustProduct = { name: `${out.customerProfile?.name || 'A2P'} messaging profile`, profile };
  return { ok: !errors.length, errors, plan: out };
}

/** The account's own PRIMARY customer profile, by the name of the policy each profile was made under. */
export function primaryProfileOf(profiles = [], policyNames = {}) {
  const isPrimary = (p) => /primary/i.test(str(policyNames[p.policySid]));
  const rank = (s) => ({ 'twilio-approved': 0, 'in-review': 1, 'pending-review': 2 })[str(s)] ?? 9;
  const rows = profiles.filter(isPrimary).sort((a, b) => rank(a.status) - rank(b.status));
  return { usable: rows.find((p) => rank(p.status) < 9) || null, unusable: rows.filter((p) => rank(p.status) === 9) };
}
/** What Twilio's LIVE policy lists that this request does not send. Information, not a refusal: `fields` lists accepted keys. */
export function policyGaps(policy, sent = {}) {
  const gaps = [];
  for (const e of (policy?.requirements?.end_user || [])) {
    const ours = sent[e.type];
    if (!ours) { if (!/_2$/.test(str(e.type))) gaps.push(`${e.type} (${e.name || 'end user'})`); continue; }
    for (const f of e.fields || []) if (!(f in ours)) gaps.push(`${e.type}.${f}`);
  }
  return gaps;
}

/**
 * THE RUN. Reads (free) → refuses with every reason, or reports the plan (no confirm), or builds, evaluates and submits.
 * A bundle Twilio evaluates noncompliant is DELETED with whatever this run created, and Twilio's own results are returned,
 * so a failed attempt leaves nothing half-made on the customer's account.
 */
export async function runA2pBundles(api, c, input = {}, { confirm = false } = {}) {
  const v = a2pBundlePlan(input);
  if (!v.ok) return { ok: false, refused: true, errors: v.errors, note: `Twilio needs these before anything is made: ${v.errors.join('; ')}. Nothing was created.` };
  const plan = v.plan;
  const pol = {};
  for (const [k, sid] of Object.entries(A2P_POLICIES)) {
    try { pol[k] = await api.readPolicy(c, sid); }
    catch (e) { if (Number(e?.status) === 404) return { ok: false, refused: true, note: `Twilio no longer has the ${k === 'trustProduct' ? 'A2P messaging profile' : 'secondary customer profile'} policy (${sid}) this was built against, so its requirements may have changed. Nothing was created.` }; throw e; }
  }
  const profiles = await api.listCustomerProfiles(c);
  const names = {};
  for (const sid of [...new Set(profiles.map((p) => p.policySid).filter(Boolean))]) { try { names[sid] = (await api.readPolicy(c, sid)).name; } catch { names[sid] = ''; } }
  let customerProfileSid = plan.reuseCustomerProfile, primary = null;
  if (customerProfileSid) {
    const had = profiles.find((p) => p.id === customerProfileSid);
    if (!had) return { ok: false, refused: true, note: `There is no customer profile ${customerProfileSid} on the connected Twilio account. Nothing was created.` };
    if (/^draft$/i.test(had.status)) return { ok: false, refused: true, note: `Customer profile ${customerProfileSid} is still a draft on Twilio: it has to be submitted (Twilio Console ▸ Trust Hub ▸ Customer Profiles) before a brand can use it. Leave customerProfileSid out to build one from the business details. Nothing was created.` };
    if (/rejected/i.test(had.status)) return { ok: false, refused: true, note: `Customer profile ${customerProfileSid} was rejected by Twilio (${had.status}). Leave customerProfileSid out to build a new one from the business details. Nothing was created.` };
  } else {
    const p = primaryProfileOf(profiles, names); primary = p.usable;
    if (!primary) return { ok: false, refused: true, needsConsole: true, consoleUrl: A2P_CONSOLE_PROFILES, note: `Twilio requires the account's own Primary Customer Profile first, and only the Twilio Console can create one (Trust Hub ▸ Customer Profiles ▸ Create a Primary Customer Profile, ${A2P_CONSOLE_PROFILES}). ${p.unusable.length ? `This account has ${p.unusable.length} that cannot be used (${p.unusable.map((x) => `${x.id}: ${x.status}`).join(', ')}). ` : ''}Once it is submitted, run this again and everything after it is done here. Nothing was created.` };
  }
  if (customerProfileSid) {
    for (const t of (await api.listTrustProducts(c)).filter((t) => t.policySid === A2P_POLICIES.trustProduct && !/rejected/i.test(t.status)).slice(0, 20)) {
      const objs = await api.listBundleAssignments(c, 'trustProduct', t.id).catch(() => []);
      if (objs.includes(customerProfileSid)) return { ok: true, reused: true, customerProfileBundleSid: customerProfileSid, a2pProfileBundleSid: t.id, status: { customerProfile: profiles.find((p) => p.id === customerProfileSid)?.status || '', a2pProfile: t.status }, note: `These bundles already exist on the Twilio account: customer profile ${customerProfileSid} and A2P profile ${t.id} (${t.status}). Nothing new was created. createBrand() files the brand with them.` };
    }
  }
  const sent = { us_a2p_messaging_profile_information: plan.trustProduct.profile, ...(plan.customerProfile ? { customer_profile_business_information: plan.customerProfile.businessInformation, authorized_representative_1: plan.customerProfile.representative } : {}) };
  const publicOnly = /\.(stock_exchange|stock_ticker|brand_contact_email)$/;
  const gaps = [...(plan.customerProfile ? policyGaps(pol.secondaryCustomerProfile, sent) : []), ...policyGaps(pol.trustProduct, sent)].filter((g) => plan.trustProduct.profile.company_type === 'public' || !publicOnly.test(g));
  const steps = [
    ...(plan.customerProfile ? [`create the customer profile "${plan.customerProfile.name}" with its business details, its representative (${plan.customerProfile.representative.first_name} ${plan.customerProfile.representative.last_name}) and its address, attach the Primary Customer Profile ${primary.id}, check it against Twilio's policy and submit it for Twilio's review`] : [`use customer profile ${customerProfileSid}`]),
    `create the A2P messaging profile (company type ${plan.trustProduct.profile.company_type}), attach the customer profile, check it and submit it for review`,
  ];
  if (!confirm) return { ok: true, dryRun: true, primaryProfileSid: primary?.id || null, customerProfileSid: customerProfileSid || null, plan: { steps, sends: sent }, policyGaps: gaps, note: `Checked on Twilio (nothing was created). With confirm:true this will ${steps.join('; then ')}. Twilio charges nothing for these; the brand filed afterwards (createBrand) carries Twilio's registration fee.${gaps.length ? ` Twilio's live policy also lists ${gaps.join(', ')}, which this request does not send.` : ''}` };

  const made = [];
  const undo = async () => { for (const m of made.reverse()) { try { await api.deleteTrustHubObject(c, m.kind, m.id); } catch {  } } };
  try {
    if (plan.customerProfile) {
      const cp = plan.customerProfile;
      const bu = await api.createBundle(c, 'customerProfile', { name: cp.name, email: plan.email, policySid: A2P_POLICIES.secondaryCustomerProfile }); made.push({ kind: 'customerProfile', id: bu.id });
      const info = await api.createEndUser(c, { name: `${cp.name} business information`, type: 'customer_profile_business_information', attributes: cp.businessInformation }); made.push({ kind: 'endUser', id: info.id });
      await api.assignToBundle(c, 'customerProfile', bu.id, info.id);
      const rep = await api.createEndUser(c, { name: `${cp.representative.first_name} ${cp.representative.last_name}`, type: 'authorized_representative_1', attributes: cp.representative }); made.push({ kind: 'endUser', id: rep.id });
      await api.assignToBundle(c, 'customerProfile', bu.id, rep.id);
      const ad = await api.createAddress(c, { name: `${cp.name} address`, ...cp.address });
      const doc = await api.createSupportingDocument(c, { name: `${cp.name} address`, type: 'customer_profile_address', attributes: { address_sids: ad.id } }); made.push({ kind: 'supportingDocument', id: doc.id });
      await api.assignToBundle(c, 'customerProfile', bu.id, doc.id);
      await api.assignToBundle(c, 'customerProfile', bu.id, primary.id);
      const ev = await api.evaluateBundle(c, 'customerProfile', bu.id, A2P_POLICIES.secondaryCustomerProfile);
      if (ev.status !== 'compliant') { await undo(); return { ok: false, noncompliant: 'customerProfile', results: ev.results, note: `Twilio checked the customer profile and said it is not complete: ${evaluationText(ev.results)}. What this run made was removed; nothing was submitted.` }; }
      customerProfileSid = bu.id;
    }
    const tp = await api.createBundle(c, 'trustProduct', { name: plan.trustProduct.name, email: plan.email, policySid: A2P_POLICIES.trustProduct }); made.push({ kind: 'trustProduct', id: tp.id });
    const pu = await api.createEndUser(c, { name: plan.trustProduct.name, type: 'us_a2p_messaging_profile_information', attributes: plan.trustProduct.profile }); made.push({ kind: 'endUser', id: pu.id });
    await api.assignToBundle(c, 'trustProduct', tp.id, pu.id);
    await api.assignToBundle(c, 'trustProduct', tp.id, customerProfileSid);
    const ev2 = await api.evaluateBundle(c, 'trustProduct', tp.id, A2P_POLICIES.trustProduct);
    if (ev2.status !== 'compliant') { await undo(); return { ok: false, noncompliant: 'trustProduct', results: ev2.results, note: `Twilio checked the A2P messaging profile and said it is not complete: ${evaluationText(ev2.results)}. What this run made was removed; nothing was submitted.` }; }
    const s1 = plan.customerProfile ? await api.submitBundle(c, 'customerProfile', customerProfileSid) : null;
    const s2 = await api.submitBundle(c, 'trustProduct', tp.id);
    return { ok: true, customerProfileBundleSid: customerProfileSid, a2pProfileBundleSid: tp.id, status: { customerProfile: s1?.status || profiles.find((p) => p.id === customerProfileSid)?.status || '', a2pProfile: s2.status }, note: `Twilio has both bundles${plan.customerProfile ? ', each checked against its policy and submitted for review' : ''}: customer profile ${customerProfileSid}${s1 ? ` (${s1.status})` : ''} and A2P profile ${tp.id} (${s2.status}). Next, createBrand() with these two files the 10DLC brand; Twilio bills its registration fee then.` };
  } catch (e) { await undo(); throw e; }
}
/** Twilio's evaluation results in one line: the requirement names it marked failed, with their invalid fields. */
export function evaluationText(results = []) {
  const bad = [];
  for (const r of Array.isArray(results) ? results : []) {
    if (r && r.passed === false) {
      const fields = (Array.isArray(r.invalid) ? r.invalid : []).map((f) => [f?.friendly_name || f?.object_field, f?.failure_reason].filter(Boolean).join(': ')).filter(Boolean);
      bad.push(`${r.requirement_friendly_name || r.friendly_name || r.requirement_name || 'a requirement'}${fields.length ? ` (${fields.join(', ')})` : r.failure_reason ? ` (${r.failure_reason})` : ''}`);
    }
  }
  return bad.length ? bad.join('; ') : 'Twilio gave no detail';
}
