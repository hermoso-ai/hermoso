import { fail, writeGate } from '../internal.js';
import { merchantId } from './client.js';

export const MC_COUPON_VALUE_TYPES = ['MONEY_OFF', 'PERCENT_OFF', 'BUY_M_GET_N_MONEY_OFF', 'BUY_M_GET_N_PERCENT_OFF', 'BUY_M_GET_MONEY_OFF', 'BUY_M_GET_PERCENT_OFF', 'FREE_GIFT', 'FREE_GIFT_WITH_VALUE', 'FREE_GIFT_WITH_ITEM_ID', 'FREE_SHIPPING_STANDARD', 'FREE_SHIPPING_OVERNIGHT', 'FREE_SHIPPING_TWO_DAY', 'MONEY_OFF_RANGE'];
export const MC_OFFER_TYPES = ['NO_CODE', 'GENERIC_CODE'];
export const MC_REDEMPTION_CHANNELS = ['IN_STORE', 'ONLINE'];
export const MC_PROMOTION_DESTINATIONS = ['SHOPPING_ADS', 'DISPLAY_ADS', 'LOCAL_INVENTORY_ADS', 'FREE_LISTINGS', 'FREE_LOCAL_LISTINGS', 'YOUTUBE_SHOPPING', 'YOUTUBE_SHOPPING_CHECKOUT', 'YOUTUBE_AFFILIATE', 'FREE_VEHICLE_LISTINGS', 'VEHICLE_ADS', 'CLOUD_RETAIL', 'LOCAL_CLOUD_RETAIL'];
export const MC_PRODUCT_APPLICABILITY = ['ALL_PRODUCTS', 'SPECIFIC_PRODUCTS'];

const bad = (msg) => fail(msg);
const upper = (v) => String(v ?? '').trim().toUpperCase();

const oneOf = (field, v, allowed, extra = '') => {
  const s = upper(v);
  if (!allowed.includes(s)) bad(`${field} ${v == null || v === '' ? 'is required' : `"${v}" is not a value Google publishes`} — it is one of ${allowed.join(', ')}.${extra ? ` ${extra}` : ''}`);
  return s;
};

export function mcPromoTime(field, v, { endOfDay = false } = {}) {
  const s = String(v ?? '').trim();
  if (!s) bad(`${field} is required — the promotion's effective period. Pass an ISO date ("2026-12-01") or a full RFC 3339 timestamp ("2026-12-01T00:00:00Z").`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T${endOfDay ? '23:59:59' : '00:00:00'}Z`;
  const t = Date.parse(s);
  if (!Number.isFinite(t)) bad(`${field} "${v}" is not a date Google can read. Use an ISO date ("2026-12-01") or an RFC 3339 timestamp ("2026-12-01T00:00:00Z").`);
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function mcPromoInterval(startDate, endDate) {
  const startTime = mcPromoTime('startDate', startDate);
  const endTime = mcPromoTime('endDate', endDate, { endOfDay: true });
  if (Date.parse(endTime) <= Date.parse(startTime)) bad(`endDate (${endDate}) is not after startDate (${startDate}), so the promotion would never be live. Google's Interval end is EXCLUSIVE, so a one-day sale is startDate and endDate on the same day — which this widens to the end of that day for you.`);
  return { startTime, endTime };
}

export function mcPromotionBody(input = {}) {
  const b = input || {};
  const promotionId = String(b.promotionId || '').trim();
  if (!promotionId) bad('promotionId is required — YOUR OWN id for this promotion (e.g. "black-friday-2026"). It is what identifies the promotion for later updates, and Google forms the resource name from it.');
  const targetCountry = upper(b.targetCountry);
  if (!/^[A-Z]{2}$/.test(targetCountry)) bad(`targetCountry is required and must be a two-letter CLDR territory code such as US, GB or DE — got "${b.targetCountry ?? ''}". Promotions are only available in selected countries; it is part of the promotion's unique identity and cannot be changed later.`);
  const contentLanguage = String(b.contentLanguage || '').trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(contentLanguage)) bad(`contentLanguage is required and must be a two-letter ISO 639-1 code such as en or de — got "${b.contentLanguage ?? ''}". It must match the language of the products the promotion applies to.`);
  const channels = (Array.isArray(b.redemptionChannel) ? b.redemptionChannel : b.redemptionChannel ? [b.redemptionChannel] : []).map(c => oneOf('redemptionChannel', c, MC_REDEMPTION_CHANNELS, 'ONLINE for a webshop sale, IN_STORE for a local one.'));
  if (!channels.length) bad(`redemptionChannel is required and needs at least one channel — ${MC_REDEMPTION_CHANNELS.join(' or ')}. ONLINE is the one an ecommerce promotion wants.`);
  const longTitle = String(b.longTitle || '').trim();
  if (!longTitle) bad('longTitle is required — the promotion text shoppers actually see, e.g. "20% off all winter coats". Google validates it against its promotions data specification, so it must describe the offer rather than name the campaign.');
  const couponValueType = oneOf('couponValueType', b.couponValueType, MC_COUPON_VALUE_TYPES, 'PERCENT_OFF and MONEY_OFF are the two ordinary sales.');
  const offerType = oneOf('offerType', b.offerType, MC_OFFER_TYPES, 'NO_CODE when the discount applies automatically, GENERIC_CODE when the shopper types a code (which then goes in genericRedemptionCode).');
  if (offerType === 'GENERIC_CODE' && !String(b.genericRedemptionCode || '').trim()) {
    bad('offerType is GENERIC_CODE, so genericRedemptionCode is required — it is the code the shopper types at checkout. Use NO_CODE if the discount applies automatically.');
  }
  const destinations = (Array.isArray(b.promotionDestinations) ? b.promotionDestinations : b.promotionDestinations ? [b.promotionDestinations] : []).map(d => oneOf('promotionDestinations', d, MC_PROMOTION_DESTINATIONS, 'SHOPPING_ADS is where a paid Shopping promotion shows; FREE_LISTINGS is the unpaid surface.'));
  if (!destinations.length) bad(`promotionDestinations is required and needs at least one destination — ${MC_PROMOTION_DESTINATIONS.slice(0, 5).join(', ')}, … . SHOPPING_ADS is the usual answer for a paid Shopping promotion.`);
  const hasProduct = b.productApplicability != null && b.productApplicability !== '';
  const hasEvent = b.eventApplicability != null && b.eventApplicability !== '';
  if (hasProduct && hasEvent) bad('productApplicability and eventApplicability are mutually exclusive — Google requires exactly one. Use productApplicability for an ordinary product promotion; eventApplicability creates a SALES EVENT instead, which is a different thing.');
  if (!hasProduct && !hasEvent) bad(`productApplicability is required (Google: "Exactly one of product_applicability or event_applicability must be set") — ${MC_PRODUCT_APPLICABILITY.join(' or ')}. ALL_PRODUCTS puts the promotion on the whole catalogue; SPECIFIC_PRODUCTS needs itemIdInclusion, brandInclusion or a similar filter alongside it.`);
  const attributes = {
    longTitle, couponValueType, offerType, promotionDestinations: destinations,
    promotionEffectiveTimePeriod: mcPromoInterval(b.startDate, b.endDate),
    ...(hasProduct ? { productApplicability: oneOf('productApplicability', b.productApplicability, MC_PRODUCT_APPLICABILITY) } : {}),
    ...(hasEvent ? { eventApplicability: upper(b.eventApplicability) } : {}),
    ...(b.genericRedemptionCode ? { genericRedemptionCode: String(b.genericRedemptionCode).trim() } : {}),
    ...(b.percentOff != null && b.percentOff !== '' ? { percentOff: String(b.percentOff) } : {}),
    ...(b.moneyOffAmount ? { moneyOffAmount: b.moneyOffAmount } : {}),
    ...(b.promotionUrl ? { promotionUrl: String(b.promotionUrl).trim() } : {}),
    ...(b.attributes && typeof b.attributes === 'object' && !Array.isArray(b.attributes) ? b.attributes : {}),
  };
  if (couponValueType === 'PERCENT_OFF' && attributes.percentOff == null) bad('couponValueType is PERCENT_OFF, so percentOff is required — the discount percentage as a plain number, e.g. 20 for "20% off". Without it Google accepts the promotion and then disapproves it asynchronously, so nothing would look wrong until the sale failed to show.');
  if (couponValueType === 'MONEY_OFF' && !attributes.moneyOffAmount) bad('couponValueType is MONEY_OFF, so moneyOffAmount is required — {"amountMicros":"10000000","currencyCode":"USD"} for $10 off (1,000,000 micros = 1 unit of currency). Without it Google accepts the promotion and then disapproves it asynchronously.');
  return {
    promotionId, targetCountry, contentLanguage, redemptionChannel: channels, attributes,
    ...(Array.isArray(b.customAttributes) && b.customAttributes.length ? { customAttributes: b.customAttributes } : {}),
  };
}

export function mcPromotionRow(p) {
  const a = p?.attributes || {};
  const st = p?.promotionStatus || {};
  const dests = (st.destinationStatuses || []).map(d => ({ destination: d?.reportingContext || d?.destination || '', status: d?.status || '' }));
  return {
    promotionId: p?.promotionId || '',
    name: p?.name || '',
    longTitle: a.longTitle || '',
    couponValueType: a.couponValueType || '',
    offerType: a.offerType || '',
    percentOff: a.percentOff || '',
    moneyOffAmount: a.moneyOffAmount || null,
    startTime: a.promotionEffectiveTimePeriod?.startTime || '',
    endTime: a.promotionEffectiveTimePeriod?.endTime || '',
    targetCountry: p?.targetCountry || '',
    contentLanguage: p?.contentLanguage || '',
    redemptionChannel: p?.redemptionChannel || [],
    destinations: a.promotionDestinations || [],
    destinationStatuses: dests,
    issues: (st.itemLevelIssues || []).map(i => ({ code: i?.code || '', description: i?.description || '', severity: i?.severity || '', detail: i?.detail || '' })),
    raw: p,
  };
}

/** The promotion data source for a market: found, or created (it is its own DataSource kind). */
export async function merchantPromotionDataSource(m, acct, targetCountry, contentLanguage, { beforeWrite } = {}) {
  const d = await m.call(`/datasources/v1/accounts/${acct}/dataSources`, { params: { pageSize: 100 } });
  const hit = (d?.dataSources || []).find((s) => s?.promotionDataSource && String(s.promotionDataSource.targetCountry || '').toUpperCase() === targetCountry && String(s.promotionDataSource.contentLanguage || '').toLowerCase() === contentLanguage);
  if (hit) return { dataSource: hit.name, created: false };
  await writeGate(beforeWrite, 'merchant.datasource.create', { merchantCenterId: acct, kind: 'promotion' });
  const made = await m.call(`/datasources/v1/accounts/${acct}/dataSources`, { method: 'post', body: { displayName: `Promotions ${targetCountry}/${contentLanguage}`, promotionDataSource: { targetCountry, contentLanguage } } });
  return { dataSource: made?.name || '', created: true };
}

export async function listMerchantPromotions(m, input = {}) {
  const acct = merchantId(input.merchantCenterId);
  if (!acct) bad('Pass merchantCenterId (from listMerchantAccounts).');
  const d = await m.call(`/promotions/v1/accounts/${acct}/promotions`, { params: { pageSize: Math.min(250, Number(input.limit) || 50) } });
  const promotions = (d?.promotions || []).map(mcPromotionRow);
  return { merchantCenterId: acct, count: promotions.length, promotions, note: promotions.length ? `${promotions.length} promotion(s). Check each one's destinationStatuses before telling the merchant a sale is running: "created" is not "approved".` : 'Google reports no promotions on this Merchant Center.' };
}

/** Create a promotion (its market's promotion data source is found or created first). */
export async function createMerchantPromotion(m, input = {}, { beforeWrite } = {}) {
  const acct = merchantId(input.merchantCenterId);
  if (!acct) bad('Pass merchantCenterId (from listMerchantAccounts).');
  const promotion = mcPromotionBody(input);
  const ds = await merchantPromotionDataSource(m, acct, promotion.targetCountry, promotion.contentLanguage, { beforeWrite });
  if (!ds.dataSource) fail(`Could not resolve or create a promotion data source for ${promotion.targetCountry}/${promotion.contentLanguage}. Nothing was created.`, 502);
  await writeGate(beforeWrite, 'merchant.promotion.create', { merchantCenterId: acct, promotionId: promotion.promotionId });
  const d = await m.call(`/promotions/v1/accounts/${acct}/promotions:insert`, { method: 'post', body: { promotion, dataSource: ds.dataSource } });
  const row = mcPromotionRow(d);
  return { merchantCenterId: acct, dataSource: ds.dataSource, dataSourceCreated: ds.created, promotion: row,
    note: `Google accepted promotion "${row.promotionId}". It is NOT live yet: Google validates promotions asynchronously and can take days to approve one. ${row.destinationStatuses.length ? `Current status: ${row.destinationStatuses.map((x) => `${x.destination}=${x.status}`).join(', ')}.` : 'Google has not computed a destination status yet.'}${row.issues.length ? ` Google already reports ${row.issues.length} issue(s): ${row.issues.map((i) => i.description || i.code).join('; ')}.` : ''}` };
}
