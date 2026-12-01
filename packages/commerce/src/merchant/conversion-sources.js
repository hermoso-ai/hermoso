import { fail, writeGate } from '../internal.js';
import { merchantId } from './client.js';

export const MCS_LOOKBACK_DAYS = [7, 30, 40];

export const MCS_ATTRIBUTION_MODELS = [
  'CROSS_CHANNEL_LAST_CLICK',
  'ADS_PREFERRED_LAST_CLICK',
  'CROSS_CHANNEL_DATA_DRIVEN',
  'CROSS_CHANNEL_FIRST_CLICK',
  'CROSS_CHANNEL_LINEAR',
  'CROSS_CHANNEL_POSITION_BASED',
  'CROSS_CHANNEL_TIME_DECAY',
];

export const MCS_MAX_PER_ACCOUNT = 200;

const bad = (msg) => fail(msg);

export function mcsLookback(v) {
  const n = Number(v);
  if (!MCS_LOOKBACK_DAYS.includes(n)) {
    bad(`attributionLookbackWindowDays must be ${MCS_LOOKBACK_DAYS.join(', ')} — Google publishes no other value and refuses anything else (Google answers anything else with "Supported values are [7, 30, 40]"). Got ${JSON.stringify(v ?? null)}.`);
  }
  return n;
}

export function mcsAttributionModel(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) bad(`attributionModel is required — one of ${MCS_ATTRIBUTION_MODELS.join(', ')}. CROSS_CHANNEL_LAST_CLICK is the one that matches what most merchants already see in Merchant Center.`);
  if (!MCS_ATTRIBUTION_MODELS.includes(s)) bad(`attributionModel "${v}" is not one Google publishes. It is one of: ${MCS_ATTRIBUTION_MODELS.join(', ')}.`);
  return s;
}

export function mcsCurrency(v) {
  const s = String(v ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) bad(`currencyCode must be a three-letter ISO 4217 code such as USD, EUR or CAD. Got ${JSON.stringify(v ?? null)}. It sets the currency every conversion reported through this destination is counted in, so it is not guessed.`);
  return s;
}

export function mcsRow(s) {
  const name = String(s?.name || '');
  const ga = s?.googleAnalyticsLink || null;
  const mc = s?.merchantCenterDestination || null;
  return {
    name,
    conversionSourceId: name.split('/').pop() || '',
    kind: ga ? 'google_analytics_link' : mc ? 'merchant_center_destination' : 'unknown',
    state: s?.state || '',
    controller: s?.controller || '',
    expireTime: s?.expireTime || '',
    displayName: mc?.displayName || '',
    currencyCode: mc?.currencyCode || '',
    destination: mc?.destination || '',
    propertyId: ga?.propertyId || '',
    property: ga?.property || '',
    attribution: (mc?.attributionSettings || ga?.attributionSettings)
      ? {
        attributionLookbackWindowDays: (mc?.attributionSettings || ga?.attributionSettings)?.attributionLookbackWindowDays ?? null,
        attributionModel: (mc?.attributionSettings || ga?.attributionSettings)?.attributionModel || '',
      }
      : null,
  };
}

export function mcsDescribe(r) {
  const attr = r.attribution ? ` · ${r.attribution.attributionModel} over ${r.attribution.attributionLookbackWindowDays} day(s)` : '';
  const expiry = r.state === 'ARCHIVED'
    ? (r.expireTime ? ` · undelete until ${r.expireTime}` : ' · archived, and Google returned no expiry so how long undelete stays available is unknown')
    : '';
  if (r.kind === 'google_analytics_link') return `${r.conversionSourceId} — Google Analytics property ${r.propertyId} · ${r.state}${attr}${expiry}`;
  if (r.kind === 'merchant_center_destination') return `${r.conversionSourceId} — “${r.displayName}” tag destination ${r.destination || '(no destination id returned)'} · ${r.currencyCode} · ${r.state}${attr}${expiry}`;
  return `${r.conversionSourceId} — ${r.state || 'unknown state'}`;
}

const acctOf = (input) => { const a = merchantId(input?.merchantCenterId); if (!a) bad('Pass merchantCenterId (from listMerchantAccounts).'); return a; };

export async function listMerchantConversionSources(m, input = {}) {
  const acct = acctOf(input);
  const d = await m.call(`/conversions/v1/accounts/${acct}/conversionSources`, { params: { pageSize: 200, showDeleted: input.showDeleted === true ? 'true' : undefined } });
  const rows = (d?.conversionSources || []).map(mcsRow);
  return { merchantCenterId: acct, count: rows.length, conversionSources: rows, lines: rows.map(mcsDescribe) };
}

/** Create a Merchant Center tag destination ({ displayName, currencyCode, attributionModel, lookbackDays }) or a GA4 link ({ propertyId, … }). */
export async function createMerchantConversionSource(m, input = {}, { beforeWrite } = {}) {
  const acct = acctOf(input);
  const attributionSettings = { attributionLookbackWindowDays: mcsLookback(input.lookbackDays ?? input.attributionLookbackWindowDays ?? 30), attributionModel: mcsAttributionModel(input.attributionModel) };
  let body;
  if (input.propertyId != null && input.propertyId !== '') {
    const pid = String(input.propertyId).replace(/\D/g, '');
    if (!pid) bad('propertyId is the numeric Google Analytics property id.');
    body = { googleAnalyticsLink: { propertyId: pid, attributionSettings } };
  } else {
    const displayName = String(input.displayName || '').trim();
    if (!displayName) bad('A Merchant Center destination needs displayName.');
    body = { merchantCenterDestination: { displayName, currencyCode: mcsCurrency(input.currencyCode), attributionSettings } };
  }
  await writeGate(beforeWrite, 'merchant.conversion_source.create', { merchantCenterId: acct });
  const d = await m.call(`/conversions/v1/accounts/${acct}/conversionSources`, { method: 'post', body });
  const row = mcsRow(d);
  return { merchantCenterId: acct, conversionSource: row, note: mcsDescribe(row) };
}

/** Delete (archive) a conversion source. confirm:true required; undeleteMerchantConversionSource restores it while Google allows. */
export async function deleteMerchantConversionSource(m, input = {}, { beforeWrite } = {}) {
  const acct = acctOf(input);
  const id = String(input.conversionSourceId || '').replace(/^.*\//, '').trim();
  if (!id) bad('Pass conversionSourceId.');
  if (input.confirm !== true) return { merchantCenterId: acct, needsConfirm: true, deleted: false, note: `This archives conversion source ${id}: conversions stop being attributed through it until it is undeleted. Call again with confirm:true. Nothing was changed.` };
  await writeGate(beforeWrite, 'merchant.conversion_source.delete', { merchantCenterId: acct, id });
  await m.call(`/conversions/v1/accounts/${acct}/conversionSources/${id}`, { method: 'delete' });
  let row = null; try { row = mcsRow(await m.call(`/conversions/v1/accounts/${acct}/conversionSources/${id}`)); } catch { row = null; }
  return { merchantCenterId: acct, deleted: true, conversionSource: row, note: row ? mcsDescribe(row) : `Google accepted archiving ${id}; reading it back failed.` };
}

export async function undeleteMerchantConversionSource(m, input = {}, { beforeWrite } = {}) {
  const acct = acctOf(input);
  const id = String(input.conversionSourceId || '').replace(/^.*\//, '').trim();
  if (!id) bad('Pass conversionSourceId.');
  await writeGate(beforeWrite, 'merchant.conversion_source.undelete', { merchantCenterId: acct, id });
  const d = await m.call(`/conversions/v1/accounts/${acct}/conversionSources/${id}:undelete`, { method: 'post', body: {} });
  const row = mcsRow(d?.name ? d : await m.call(`/conversions/v1/accounts/${acct}/conversionSources/${id}`));
  return { merchantCenterId: acct, conversionSource: row, note: mcsDescribe(row) };
}
