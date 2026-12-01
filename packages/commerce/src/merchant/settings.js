import { fail, writeGate, sleepMs } from '../internal.js';
import { merchantId as defaultMerchantId } from './client.js';
import { mcProgramRows as defaultProgramRows } from './account-status.js';
export const MC_SETTINGS_SECTIONS = ['shipping', 'returns', 'business_info', 'homepage', 'programs'];
export const MC_SETTINGS_ACTIONS = {
  shipping: ['get', 'upsert', 'remove', 'replace'],
  returns: ['list', 'create', 'delete'],
  business_info: ['get', 'update'],
  homepage: ['get', 'claim', 'unclaim', 'set_uri'],
  programs: ['list', 'enable', 'disable'],
};
export const MC_SETTINGS_ALL_ACTIONS = [...new Set(Object.values(MC_SETTINGS_ACTIONS).flat())];


const str = (v) => (v == null ? '' : String(v)).trim();
const isNum = (v) => typeof v === 'number' ? Number.isFinite(v) : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
const micros = (n) => String(Math.round(Number(n) * 1e6));
const CC_RE = /^[A-Z]{2}$/;
const CUR_RE = /^[A-Z]{3}$/;

export function mcSettingsRoute(input = {}) {
  const section = str(input.section).toLowerCase();
  if (!MC_SETTINGS_SECTIONS.includes(section)) fail(`Pass section: one of ${MC_SETTINGS_SECTIONS.join(', ')}.`);
  const valid = MC_SETTINGS_ACTIONS[section];
  const action = str(input.action).toLowerCase() || valid[0];
  if (!valid.includes(action)) fail(`For section "${section}", action must be one of ${valid.join(', ')}.`);
  return { section, action };
}

export function mcShippingService(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('Each entry in services must be an object.');
  const serviceName = str(raw.serviceName ?? raw.name);
  if (!serviceName) fail('Each shipping service needs a name (serviceName) — Google requires it unique per account.');
  const countries = (raw.deliveryCountries ?? raw.countries ?? []).map((c) => str(c).toUpperCase());
  if (!countries.length || !countries.every((c) => CC_RE.test(c))) fail(`Service "${serviceName}": countries must be 2-letter codes like ["US"].`);
  const currencyCode = str(raw.currencyCode ?? raw.currency).toUpperCase();
  if (!CUR_RE.test(currencyCode)) fail(`Service "${serviceName}": pass currency as a 3-letter code like "USD" — it must match the prices in its rates.`);
  const pair = (v, a, b, label) => {
    const lo = Array.isArray(v) ? v[0] : raw[a], hi = Array.isArray(v) ? v[1] : raw[b];
    if (!isNum(lo) || !isNum(hi) || Number(lo) < 0 || Number(hi) < Number(lo)) fail(`Service "${serviceName}": pass ${label} as [min, max] business days (min ≤ max, 0 = same day). Delivery times are never guessed.`);
    return [Math.round(Number(lo)), Math.round(Number(hi))];
  };
  let deliveryTime = raw.deliveryTime && typeof raw.deliveryTime === 'object' ? { ...raw.deliveryTime } : null;
  if (!deliveryTime) {
    const [minHandlingDays, maxHandlingDays] = pair(raw.handlingDays, 'minHandlingDays', 'maxHandlingDays', 'handlingDays');
    const [minTransitDays, maxTransitDays] = pair(raw.transitDays, 'minTransitDays', 'maxTransitDays', 'transitDays');
    deliveryTime = { minHandlingDays, maxHandlingDays, minTransitDays, maxTransitDays };
  }
  let rateGroups = Array.isArray(raw.rateGroups) ? raw.rateGroups : null;
  if (!rateGroups) {
    if (!isNum(raw.rate) || Number(raw.rate) < 0) fail(`Service "${serviceName}": pass rate — the shipping price in ${currencyCode} (0 for free) — or Google's own rateGroups.`);
    const price = (n) => ({ amountMicros: micros(n), currencyCode });
    if (raw.freeOver != null && raw.freeOver !== '') {
      if (!isNum(raw.freeOver) || Number(raw.freeOver) <= 0) fail(`Service "${serviceName}": freeOver must be an order total above 0.`);
      rateGroups = [{ applicableShippingLabels: [], mainTable: {
        rowHeaders: { prices: [price(Number(raw.freeOver) - 0.01), { amountMicros: '-1', currencyCode }] },
        rows: [{ cells: [{ flatRate: price(raw.rate) }] }, { cells: [{ flatRate: price(0) }] }],
      } }];
    } else {
      rateGroups = [{ applicableShippingLabels: [], singleValue: { flatRate: price(raw.rate) } }];
    }
  }
  const { name: _n, countries: _c, currency: _cu, rate: _r, freeOver: _f, handlingDays: _h, transitDays: _t, ...rest } = raw;
  return { ...rest, serviceName, active: raw.active !== false, deliveryCountries: countries, currencyCode, deliveryTime, rateGroups };
}

export function mcShippingPlan(current, input = {}) {
  const action = str(input.action).toLowerCase();
  const existing = Array.isArray(current?.services) ? current.services : [];
  const byName = new Map(existing.map((s) => [str(s.serviceName), s]));
  let services, added = [], updated = [], removed = [];
  if (action === 'remove') {
    const names = (Array.isArray(input.serviceNames) ? input.serviceNames : []).map(str).filter(Boolean);
    if (!names.length) fail('Pass serviceNames — the shipping services to remove (names from action "get").');
    const missing = names.filter((n) => !byName.has(n));
    if (missing.length) fail(`This account has no shipping service named ${missing.map((m) => `"${m}"`).join(', ')}. It has: ${[...byName.keys()].map((m) => `"${m}"`).join(', ') || 'none'}. Nothing was changed.`);
    removed = names;
    services = existing.filter((s) => !names.includes(str(s.serviceName)));
  } else if (action === 'upsert' || action === 'replace') {
    const given = (Array.isArray(input.services) ? input.services : []);
    if (!given.length && action === 'upsert') fail('Pass services — at least one shipping service to add or update.');
    const next = given.map(mcShippingService);
    const dup = next.map((s) => s.serviceName).filter((n, i, a) => a.indexOf(n) !== i);
    if (dup.length) fail(`Two services share the name "${dup[0]}" — Google requires names unique per account.`);
    for (const s of next) (byName.has(s.serviceName) ? updated : added).push(s.serviceName);
    if (action === 'upsert') {
      const nextBy = new Map(next.map((s) => [s.serviceName, s]));
      services = [...existing.map((s) => nextBy.get(str(s.serviceName)) || s), ...next.filter((s) => !byName.has(s.serviceName))];
    } else {
      removed = [...byName.keys()].filter((n) => !next.some((s) => s.serviceName === n));
      services = next;
    }
  } else fail('shipping action must be get, upsert, remove or replace.');
  const kept = existing.map((s) => str(s.serviceName)).filter((n) => !updated.includes(n) && !removed.includes(n));
  const warehouses = Array.isArray(input.warehouses) ? input.warehouses : (Array.isArray(current?.warehouses) ? current.warehouses : undefined);
  const body = { ...(current && typeof current === 'object' ? current : {}), etag: str(current?.etag), services, ...(warehouses ? { warehouses } : {}) };
  return { body, added, updated, removed, kept, needsConfirm: updated.length > 0 || removed.length > 0 };
}

export function mcShippingGateText(plan) {
  const bits = [];
  if (plan.updated.length) bits.push(`OVERWRITE ${plan.updated.map((n) => `"${n}"`).join(', ')} (its rates and delivery times are replaced by what you sent)`);
  if (plan.removed.length) bits.push(`DELETE ${plan.removed.map((n) => `"${n}"`).join(', ')}`);
  return `This would ${bits.join(' and ')} on the live account — every product shipping through ${plan.updated.length + plan.removed.length === 1 ? 'that service' : 'those services'} shows the new shipping on Google from the next update, and a country left with no active service stops serving Shopping ads there.${plan.kept.length ? ` Kept unchanged: ${plan.kept.map((n) => `"${n}"`).join(', ')}.` : ''}${plan.added.length ? ` Added: ${plan.added.map((n) => `"${n}"`).join(', ')}.` : ''} Show the user that, get an explicit yes, then call again with confirm:true. Nothing was changed.`;
}

export const mcIsStaleEtag = (e) => /etag[^.]*inconsistent|INCONSISTENT_ETAG/i.test(String(e?.message || ''));

export function mcShippingRows(settings) {
  return (Array.isArray(settings?.services) ? settings.services : []).map((s) => {
    const dt = s?.deliveryTime || {};
    const g = (Array.isArray(s?.rateGroups) ? s.rateGroups : [])[0] || {};
    const flat = g?.singleValue?.flatRate;
    return {
      serviceName: str(s?.serviceName), active: s?.active === true, countries: (s?.deliveryCountries || []).map(String), currency: str(s?.currencyCode),
      handlingDays: [dt.minHandlingDays ?? null, dt.maxHandlingDays ?? null], transitDays: [dt.minTransitDays ?? null, dt.maxTransitDays ?? null],
      rate: flat ? Number(flat.amountMicros || 0) / 1e6 : null,
      rateKind: flat ? 'flat' : g?.mainTable ? 'table' : g?.singleValue ? 'other' : 'none',
    };
  });
}

export const MC_RETURN_METHODS = ['BY_MAIL', 'IN_STORE', 'AT_A_KIOSK'];
export const MC_ITEM_CONDITIONS = ['NEW', 'USED'];
export const MC_RETURN_POLICY_TYPES = ['NUMBER_OF_DAYS_AFTER_DELIVERY', 'NO_RETURNS', 'LIFETIME_RETURNS'];
export const MC_RETURN_LABEL_SOURCES = ['DOWNLOAD_AND_PRINT', 'IN_THE_PACKAGE', 'CUSTOMER_RESPONSIBILITY'];

export function mcReturnPolicyBody(raw = {}) {
  if (!raw || typeof raw !== 'object') fail('Pass policy — the return policy to create.');
  const countries = (raw.countries || []).map((c) => str(c).toUpperCase());
  if (!countries.length || !countries.every((c) => CC_RE.test(c))) fail('policy.countries is required: 2-letter codes like ["US"]. It cannot be changed after creation.');
  const returnPolicyUri = str(raw.returnPolicyUri);
  if (!/^https?:\/\/\S+\.\S+/.test(returnPolicyUri)) fail('policy.returnPolicyUri is required — the page on your site that states the return policy. Google checks it against what you send.');
  let policy = raw.policy && typeof raw.policy === 'object' ? { ...raw.policy } : null;
  if (!policy) {
    const type = str(raw.policyType).toUpperCase() || (raw.days != null ? 'NUMBER_OF_DAYS_AFTER_DELIVERY' : '');
    if (!MC_RETURN_POLICY_TYPES.includes(type)) fail(`Pass policy.days (the return window after delivery) or policy.policyType: ${MC_RETURN_POLICY_TYPES.join(', ')}.`);
    policy = { type };
    if (type === 'NUMBER_OF_DAYS_AFTER_DELIVERY') {
      if (!isNum(raw.days) || Number(raw.days) < 1) fail('policy.days must be a whole number of days of at least 1.');
      policy.days = String(Math.round(Number(raw.days)));
    }
  }
  const noReturns = policy.type === 'NO_RETURNS';
  const list = (v, allowed, label) => {
    const a = (Array.isArray(v) ? v : []).map((x) => str(x).toUpperCase());
    const bad = a.filter((x) => !allowed.includes(x));
    if (bad.length) fail(`policy.${label} must be from ${allowed.join(', ')} — got ${bad.join(', ')}.`);
    return a;
  };
  const itemConditions = list(raw.itemConditions, MC_ITEM_CONDITIONS, 'itemConditions');
  const returnMethods = list(raw.returnMethods, MC_RETURN_METHODS, 'returnMethods');
  if (!noReturns && !itemConditions.length) fail(`policy.itemConditions is required unless the policy is NO_RETURNS: ${MC_ITEM_CONDITIONS.join(', ')}.`);
  if (!noReturns && !returnMethods.length) fail(`policy.returnMethods is required unless the policy is NO_RETURNS: ${MC_RETURN_METHODS.join(', ')}.`);
  if (!noReturns) {
    if (!isNum(raw.processRefundDays) || Number(raw.processRefundDays) < 0) fail('policy.processRefundDays is required by Google for a policy that accepts returns (documented optional, refused without it): how many days the merchant takes to refund.');
    const src = str(raw.returnLabelSource).toUpperCase();
    if (!MC_RETURN_LABEL_SOURCES.includes(src)) fail(`policy.returnLabelSource is required by Google for a policy that accepts returns: ${MC_RETURN_LABEL_SOURCES.join(', ')}.`);
    raw = { ...raw, processRefundDays: Math.round(Number(raw.processRefundDays)), returnLabelSource: src };
  }
  const label = str(raw.label);
  if (label.length > 50) fail('policy.label is at most 50 characters.');
  const { countries: _c, policyType: _p, days: _d, ...rest } = raw;
  return { ...rest, countries, returnPolicyUri, policy, ...(itemConditions.length ? { itemConditions } : {}), ...(returnMethods.length ? { returnMethods } : {}), ...(label ? { label } : {}) };
}

export function mcReturnRows(list) {
  return (Array.isArray(list) ? list : []).map((rp) => ({
    returnPolicyId: str(rp?.returnPolicyId) || str(rp?.name).split('/').pop(),
    label: str(rp?.label) || 'default', countries: (rp?.countries || []).map(String),
    type: str(rp?.policy?.type), days: rp?.policy?.days != null ? Number(rp.policy.days) : null,
    returnMethods: rp?.returnMethods || [], itemConditions: rp?.itemConditions || [], returnPolicyUri: str(rp?.returnPolicyUri),
  }));
}

export function mcReturnCollision(existing, body) {
  const label = str(body.label) || 'default';
  return mcReturnRows(existing).find((r) => r.label === label && r.countries.some((c) => body.countries.includes(c))) || null;
}

export const MC_ADDRESS_FIELDS = ['regionCode', 'addressLines', 'postalCode', 'administrativeArea', 'locality'];

const blank = (v) => v == null || (Array.isArray(v) ? v.every((x) => !str(x)) : typeof v === 'object' ? !str(v.e164Number) : !str(v));
const sameVal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function mcBusinessInfoPatch(current = {}, input = {}) {
  const body = {}, mask = [], overwrites = [];
  const cur = current || {};
  if (input.address && typeof input.address === 'object') {
    const a = { ...(cur.address || {}) };
    const given = { ...input.address };
    if (typeof given.addressLines === 'string') given.addressLines = [given.addressLines];
    if (given.street != null) { given.addressLines = [str(given.street)]; delete given.street; }
    for (const k of Object.keys(given)) {
      if (!MC_ADDRESS_FIELDS.includes(k)) fail(`address.${k} is not stored by Google. Use: ${MC_ADDRESS_FIELDS.join(', ')} (or street).`);
      const v = given[k] === null ? undefined : (k === 'regionCode' ? str(given[k]).toUpperCase() : given[k]);
      if (!blank(cur.address?.[k]) && !sameVal(cur.address?.[k], v)) overwrites.push(`address.${k}`);
      if (v === undefined) delete a[k]; else a[k] = v;
    }
    if (a.regionCode && !CC_RE.test(a.regionCode)) fail('address.regionCode must be a 2-letter country code like "US".');
    if (!a.regionCode) fail('address.regionCode is required by Google whenever an address is set.');
    for (const k of Object.keys(a)) if (k !== 'regionCode' && blank(a[k])) delete a[k];
    body.address = a; mask.push('address');
  }
  if (input.customerService && typeof input.customerService === 'object') {
    const c = { ...(cur.customerService || {}) };
    for (const [k, raw] of Object.entries(input.customerService)) {
      if (!['uri', 'email', 'phone'].includes(k)) fail(`customerService.${k} is not a field. Use uri, email or phone.`);
      let v = raw === null ? undefined : raw;
      if (k === 'phone' && v !== undefined) { v = typeof v === 'object' ? v : { e164Number: str(v) }; if (v.e164Number && !/^\+\d{6,15}$/.test(v.e164Number)) fail('customerService.phone must be E.164, like "+15555550100".'); }
      if (k === 'email' && v !== undefined && str(v) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(str(v))) fail('customerService.email is not an email address.');
      if (k === 'uri' && v !== undefined && str(v) && !/^https?:\/\/\S+\.\S+/.test(str(v))) fail('customerService.uri must be a full https:// URL.');
      if (!blank(cur.customerService?.[k]) && !sameVal(cur.customerService?.[k], v)) overwrites.push(`customerService.${k}`);
      if (v === undefined) delete c[k]; else c[k] = v;
    }
    for (const k of Object.keys(c)) if (blank(c[k])) delete c[k];
    if (!str(c.email)) fail('Google refuses any customer service update without a valid customerService.email (even a uri on its own, or clearing it, is rejected). Pass the support email too. A contact cannot be removed through the API once set, only changed.');
    body.customerService = c; mask.push('customer_service');
  }
  if (input.koreanBusinessRegistrationNumber !== undefined) {
    const v = input.koreanBusinessRegistrationNumber === null ? '' : str(input.koreanBusinessRegistrationNumber);
    if (v && !/^\d{3}-\d{2}-\d{5}$/.test(v)) fail('koreanBusinessRegistrationNumber must look like XXX-XX-XXXXX.');
    if (!blank(cur.koreanBusinessRegistrationNumber) && cur.koreanBusinessRegistrationNumber !== v) overwrites.push('koreanBusinessRegistrationNumber');
    body.koreanBusinessRegistrationNumber = v; mask.push('korean_business_registration_number');
  }
  if (!mask.length) fail('Pass at least one of address, customerService or koreanBusinessRegistrationNumber. The phone on business info is read-only in Google\'s API (verified in Merchant Center).');
  return { body, updateMask: mask.join(','), overwrites };
}

export function mcBusinessInfoApplied(read, body) {
  for (const k of Object.keys(body)) {
    if (k === 'koreanBusinessRegistrationNumber') { if (str(read?.[k]) !== str(body[k])) return false; continue; }
    for (const [f, v] of Object.entries(body[k] || {})) {
      const got = read?.[k]?.[f];
      if (blank(v) ? !blank(got) : !sameVal(f === 'phone' ? got?.e164Number : got, f === 'phone' ? v.e164Number : v)) return false;
    }
  }
  return true;
}

export function mcHomepageGate(action, current = {}, input = {}) {
  const claimed = current?.claimed === true, uri = str(current?.uri);
  if (action === 'unclaim') return claimed ? `Unclaiming ${uri || 'the homepage'} makes the account's website UNVERIFIED, and an unclaimed homepage stops the WHOLE account serving — free listings and Shopping ads in every country — until it is claimed again. Get an explicit yes, then call again with confirm:true. Nothing was changed.` : null;
  if (action === 'set_uri') return claimed && str(input.uri) !== uri ? `Changing the homepage from ${uri} to ${str(input.uri)} REMOVES the existing claim (Google: "Updating the homepage will remove the claim if present"), which stops the whole account serving until the new site is verified and claimed. Get an explicit yes, then call again with confirm:true. Nothing was changed.` : null;
  if (action === 'claim' && input.overwrite === true) return `overwrite:true TAKES the claim on ${uri || 'this website'} away from any OTHER Merchant Center account that holds it — that account stops serving. Only do this when the user owns both or knows the other claim is stale. Get an explicit yes, then call again with confirm:true. Nothing was changed.`;
  return null;
}

export function mcProgramGate(action, program = {}) {
  if (action !== 'disable' || str(program?.state) !== 'ENABLED') return null;
  const regions = Array.isArray(program?.activeRegionCodes) ? program.activeRegionCodes.length : 0;
  const id = str(program?.name).split('/').pop();
  return `Disabling ${id} stops it ${regions ? `serving in the ${regions} region(s) it is active in now` : 'for this account (it serves in no region today, but the participation itself is switched off)'}. Get an explicit yes, then call again with confirm:true. Nothing was changed.`;
}

export function mcProgramId(v) {
  const id = str(v).toLowerCase().replace(/^accounts\/\d+\/programs\//, '').replace(/_/g, '-');
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(id)) fail('Pass program — a program id from action "list", e.g. free-listings or shopping-ads.');
  return id;
}

/**
 * Build the settings worker. `merchantCall(req, path, opts)` is the Merchant call; pass
 * `{ client }` (a merchantClient) instead to use it directly. `beforeWrite` runs before every write.
 */
export function makeMerchantSettings({ client, merchantCall, merchantId = defaultMerchantId, mcProgramRows = defaultProgramRows, sleep = sleepMs, readBackTries = 8, beforeWrite } = {}) {
  if (!merchantCall && client) merchantCall = (_req, path, opts) => client.call(path, opts);
  for (const [k, v] of Object.entries({ merchantCall, merchantId, mcProgramRows })) if (typeof v !== 'function') throw new Error(`makeMerchantSettings: ${k} is required`);
  const gate = (op, meta) => writeGate(beforeWrite, op, meta);
  const getShipping = async (req, base) => {
    try { return await merchantCall(req, `${base}/shippingSettings`); }
    catch (e) { if (e?.status === 404) return null; throw e; }
  };
  async function shipping(req, acct, base, action, input) {
    if (action === 'get') {
      const cur = await getShipping(req, base);
      const rows = mcShippingRows(cur);
      return { section: 'shipping', action, configured: !!cur, services: rows, warehouses: cur?.warehouses || [], note: cur ? `${rows.length} shipping service(s)${rows.length ? '' : ' — an empty configuration, so nothing ships anywhere'}.` : 'This account has no shipping settings at all — Shopping ads cannot serve in any country until a service covers it.' };
    }
    let lastPlan = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await getShipping(req, base);
      const plan = mcShippingPlan(cur, { ...input, action });
      if (lastPlan && plan.needsConfirm && [...plan.updated, ...plan.removed].some((n) => ![...lastPlan.updated, ...lastPlan.removed].includes(n))) {
        fail(`The shipping settings changed while this was being saved. ${mcShippingGateText(plan)}`, 409);
      }
      lastPlan = plan;
      if (plan.needsConfirm && input.confirm !== true) return { section: 'shipping', action, needsConfirm: true, wouldAdd: plan.added, wouldOverwrite: plan.updated, wouldRemove: plan.removed, kept: plan.kept, note: mcShippingGateText(plan) };
      try {
        await gate('merchant.settings.shipping', { merchantCenterId: acct, action });
        let out = await merchantCall(req, `${base}/shippingSettings:insert`, { method: 'post', body: plan.body });
        let twoStep = false;
        if (!cur && !(out?.services || []).length && plan.body.services.length) {
          twoStep = true;
          out = await merchantCall(req, `${base}/shippingSettings:insert`, { method: 'post', body: { ...plan.body, etag: String(out?.etag || '') } });
        }
        let read = null;
        for (let i = 0; i < readBackTries; i++) {
          read = await getShipping(req, base);
          if (read && (!out?.etag || read.etag === out.etag)) break;
          await sleep(1500 * (i + 1));
        }
        const settled = !!read && (!out?.etag || read.etag === out.etag);
        const rows = mcShippingRows(settled ? read : out);
        const names = new Set(rows.map((r) => r.serviceName));
        const verified = settled && [...plan.added, ...plan.updated, ...plan.kept].every((n) => names.has(n)) && plan.removed.every((n) => !names.has(n));
        return {
          section: 'shipping', action, merchantCenterId: acct, added: plan.added, overwritten: plan.updated, removed: plan.removed, kept: plan.kept,
          services: rows, verified, readBackLagged: !settled, firstWriteTwoStep: twoStep,
          note: `${verified ? 'Saved and read back from Google' : settled ? 'Google stored a result that does NOT match the plan — check the services below' : 'Google accepted the write but its read had not caught up yet; the services below are from Google\'s write response, not a read-back'}: ${[plan.added.length && `added ${plan.added.join(', ')}`, plan.updated.length && `overwrote ${plan.updated.join(', ')}`, plan.removed.length && `removed ${plan.removed.join(', ')}`].filter(Boolean).join('; ') || 'no change'}. ${rows.length} service(s) now.${!rows.length ? ' Google has no delete for shipping settings, so the account now holds an EMPTY shipping configuration — no service means no shipping, the same serving effect as none at all.' : ''}`,
        };
      } catch (e) {
        if (!mcIsStaleEtag(e) || attempt === 2) throw e;
        await sleep(2000 * (attempt + 1));
      }
    }
    return null;
  }
  async function returns(req, acct, base, action, input) {
    const list = async () => (await merchantCall(req, `${base}/onlineReturnPolicies`, { params: { pageSize: 100 } }))?.onlineReturnPolicies || [];
    if (action === 'list') {
      const rows = mcReturnRows(await list());
      return { section: 'returns', action, policies: rows, note: rows.length ? `${rows.length} return polic${rows.length === 1 ? 'y' : 'ies'}.` : 'No return policies. Google shows return information on listings only when one exists for the country.' };
    }
    if (action === 'create') {
      const body = mcReturnPolicyBody(input.policy || {});
      const clash = mcReturnCollision(await list(), body);
      if (clash) fail(`A ${clash.label === 'default' ? 'default' : `"${clash.label}"`} return policy already exists for ${clash.countries.join(', ')} (${clash.returnPolicyId}). Google has no edit for a return policy: delete that one (action "delete", confirm:true) and create the new one, or give this one a label to make it an exception policy.`);
      await gate('merchant.settings.returns.create', { merchantCenterId: acct });
      const made = await merchantCall(req, `${base}/onlineReturnPolicies`, { method: 'post', body });
      const id = str(made?.returnPolicyId) || str(made?.name).split('/').pop();
      let read = null;
      for (let i = 0; i < readBackTries && !read; i++) { try { read = await merchantCall(req, `${base}/onlineReturnPolicies/${id}`); } catch (e) { if (e?.status !== 404) throw e; await sleep(1500 * (i + 1)); } }
      const row = mcReturnRows([read || made])[0];
      return { section: 'returns', action, merchantCenterId: acct, returnPolicyId: id, policy: row, verified: !!read, note: `${read ? 'Created and read back' : 'Created (Google\'s read had not caught up yet)'}: return policy ${id} for ${row.countries.join(', ')} — ${row.type === 'NUMBER_OF_DAYS_AFTER_DELIVERY' ? `${row.days}-day returns` : row.type}. Countries and label cannot be changed later; Google has no edit for a return policy.` };
    }
    const id = str(input.returnPolicyId).replace(/^.*\//, '');
    if (!/^[A-Za-z0-9_-]+$/.test(id)) fail('Pass returnPolicyId — from action "list".');
    let cur;
    try { cur = await merchantCall(req, `${base}/onlineReturnPolicies/${id}`); }
    catch (e) { if (e?.status === 404) fail(`There is no return policy ${id} on this account. Nothing was deleted.`, 404); throw e; }
    const row = mcReturnRows([cur])[0];
    if (input.confirm !== true) return { section: 'returns', action, needsConfirm: true, policy: row, note: `Deleting return policy ${id} (${row.label}, ${row.countries.join(', ')}) removes the return information from every listing in ${row.countries.length === 1 ? 'that country' : 'those countries'} that uses it, and Google has no undelete. Get an explicit yes, then call again with confirm:true. Nothing was deleted.` };
    await gate('merchant.settings.returns.delete', { merchantCenterId: acct, id });
    await merchantCall(req, `${base}/onlineReturnPolicies/${id}`, { method: 'delete' });
    let gone = false;
    for (let i = 0; i < readBackTries && !gone; i++) { try { await merchantCall(req, `${base}/onlineReturnPolicies/${id}`); await sleep(1500 * (i + 1)); } catch (e) { if (e?.status === 404) gone = true; else throw e; } }
    return { section: 'returns', action, merchantCenterId: acct, returnPolicyId: id, deleted: true, verified: gone, note: gone ? `Deleted return policy ${id} — Google now answers 404 for it.` : `Google accepted the delete of ${id}, but its read still returned the policy. Re-check with action "list" in a minute before treating it as gone.` };
  }
  async function businessInfo(req, acct, base, action, input) {
    const read = () => merchantCall(req, `${base}/businessInfo`);
    const view = (b) => ({ address: b?.address || null, customerService: b?.customerService || null, phone: b?.phone?.e164Number || '', phoneVerificationState: str(b?.phoneVerificationState), koreanBusinessRegistrationNumber: str(b?.koreanBusinessRegistrationNumber) });
    const cur = await read();
    if (action === 'get') return { section: 'business_info', action, businessInfo: view(cur), note: 'Business info as Google stores it. The phone is verified in Merchant Center and is read-only here.' };
    const p = mcBusinessInfoPatch(cur, input);
    if (p.overwrites.length && input.confirm !== true) return { section: 'business_info', action, needsConfirm: true, wouldOverwrite: p.overwrites, current: view(cur), proposed: p.body, note: `This replaces existing business info that Google shows to shoppers and uses for account checks: ${p.overwrites.join(', ')}. Show the user the current and proposed values, get an explicit yes, then call again with confirm:true. Nothing was changed.` };
    await gate('merchant.settings.business_info', { merchantCenterId: acct, mask: p.updateMask });
    await merchantCall(req, `${base}/businessInfo`, { method: 'patch', params: { updateMask: p.updateMask }, body: p.body });
    let got = null, applied = false;
    for (let i = 0; i < readBackTries; i++) { got = await read(); if ((applied = mcBusinessInfoApplied(got, p.body))) break; await sleep(1500 * (i + 1)); }
    return { section: 'business_info', action, merchantCenterId: acct, updated: p.updateMask.split(','), before: view(cur), businessInfo: view(got), verified: applied, note: applied ? `Updated ${p.updateMask.replace(/_/g, ' ')} and read it back from Google.` : `Google accepted the update, but its read does not show every value yet. Re-read with action "get" in a minute.` };
  }
  async function homepage(req, acct, base, action, input) {
    const read = () => merchantCall(req, `${base}/homepage`);
    const cur = await read();
    const view = (h) => ({ uri: str(h?.uri), claimed: h?.claimed === true });
    if (action === 'get') return { section: 'homepage', action, homepage: view(cur), note: `${view(cur).uri || '(no homepage set)'} — ${view(cur).claimed ? 'claimed' : 'NOT claimed: an unclaimed homepage stops the whole account serving'}.` };
    if (action === 'set_uri' && !/^https?:\/\/\S+\.\S+/.test(str(input.uri))) fail('Pass uri — the store homepage, a full https:// URL.');
    const warning = mcHomepageGate(action, cur, input);
    if (warning && input.confirm !== true) return { section: 'homepage', action, needsConfirm: true, homepage: view(cur), note: warning };
    await gate(`merchant.settings.homepage.${action}`, { merchantCenterId: acct });
    if (action === 'claim') await merchantCall(req, `${base}/homepage:claim`, { method: 'post', body: input.overwrite === true ? { overwrite: true } : {} });
    else if (action === 'unclaim') await merchantCall(req, `${base}/homepage:unclaim`, { method: 'post', body: {} });
    else await merchantCall(req, `${base}/homepage`, { method: 'patch', params: { updateMask: 'uri' }, body: { uri: str(input.uri) } });
    let got = null;
    const want = (h) => action === 'claim' ? h?.claimed === true : action === 'unclaim' ? true : str(h?.uri) === str(input.uri);
    for (let i = 0; i < readBackTries; i++) { got = await read(); if (want(got)) break; await sleep(1500 * (i + 1)); }
    const v = view(got);
    const note = action === 'claim' ? (v.claimed ? `${v.uri} is claimed${cur?.claimed ? ' (it already was — Google re-checked the verification and it still holds)' : ''}.` : `Google answered the claim but the homepage still reads unclaimed.`)
      : action === 'unclaim' ? (v.claimed ? `Google accepted the unclaim, but ${v.uri} still reads CLAIMED — Google keeps a claim inherited from an advanced (parent) account.` : `${v.uri} is now unclaimed. The account will not serve until it is claimed again.`)
      : `Homepage is now ${v.uri}${v.claimed ? ' and claimed' : ' — NOT claimed: verify the site in Merchant Center and run action "claim"'}.`;
    return { section: 'homepage', action, merchantCenterId: acct, before: view(cur), homepage: v, verified: want(got), note };
  }
  async function programs(req, acct, base, action, input) {
    if (action === 'list') {
      const rows = mcProgramRows((await merchantCall(req, `${base}/programs`, { params: { pageSize: 1000 } }))?.programs);
      return { section: 'programs', action, programs: rows, note: `${rows.length} program(s). ENABLED is not the same as serving: a program serves only in its active regions.` };
    }
    const id = mcProgramId(input.program);
    let cur;
    try { cur = await merchantCall(req, `${base}/programs/${id}`); }
    catch (e) { if (e?.status === 404) fail(`This account has no program "${id}". Run action "list" for the ids Google offers it.`, 404); throw e; }
    const warning = mcProgramGate(action, cur);
    if (warning && input.confirm !== true) return { section: 'programs', action, needsConfirm: true, program: mcProgramRows([cur])[0], note: warning };
    await gate(`merchant.settings.programs.${action}`, { merchantCenterId: acct, program: id });
    await merchantCall(req, `${base}/programs/${id}:${action}`, { method: 'post', body: {} });
    const want = action === 'enable' ? 'ENABLED' : null;
    let got = null;
    for (let i = 0; i < readBackTries; i++) { got = await merchantCall(req, `${base}/programs/${id}`); if (want ? got?.state === want : got?.state !== 'ENABLED') break; await sleep(1500 * (i + 1)); }
    const row = mcProgramRows([got])[0];
    const ok = want ? row.state === want : row.state !== 'ENABLED';
    return { section: 'programs', action, merchantCenterId: acct, before: str(cur?.state), program: row, verified: ok,
      note: ok ? `${id} ${str(cur?.state) === row.state ? 'was already' : 'is now'} ${row.state}${row.state === 'ENABLED' ? (row.serving ? `, serving in ${row.activeRegionCodes.length} region(s)` : ' but serving NOWHERE yet — its unmet requirements are below; ENABLED is not the same as serving') : ''}.` : `Google accepted ${action} for ${id}, but it still reads ${row.state}.`, unmetRequirements: row.unmetRequirements };
  }
  return async function merchantManageSettings(req, input = {}) {
    const acct = merchantId(input.merchantCenterId);
    if (!acct) fail('Pass merchantCenterId (from listMerchantAccounts).');
    const { section, action } = mcSettingsRoute(input);
    const base = `/accounts/v1/accounts/${acct}`;
    const r = section === 'shipping' ? await shipping(req, acct, base, action, input)
      : section === 'returns' ? await returns(req, acct, base, action, input)
      : section === 'business_info' ? await businessInfo(req, acct, base, action, input)
      : section === 'homepage' ? await homepage(req, acct, base, action, input)
      : await programs(req, acct, base, action, input);
    return { merchantCenterId: acct, ...r };
  };
}

/**
 * One call over a merchantClient: `{ merchantCenterId, section, action, …, confirm }`.
 * Sections: shipping (get|upsert|remove|replace), returns (list|create|delete),
 * business_info (get|update), homepage (get|claim|unclaim|set_uri), programs (list|enable|disable).
 */
export function manageMerchantSettings(m, input = {}, opts = {}) {
  return makeMerchantSettings({ client: m, sleep: m.sleep || sleepMs, ...opts })(null, input);
}
