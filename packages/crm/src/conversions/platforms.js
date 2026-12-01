import { isHex64, normEmail, e164, toMinor, stripUrl } from './util.js';
import { randomBytes } from 'node:crypto';

const id = (n) => n;
export const HUB_PLATFORMS = Object.freeze({
  meta: { provider: 'meta', label: 'Meta', config: ['pixelId!'], test: 'none: Meta keeps and uses events sent with a test code', names: id, dedup: 'event_name + event_id', retrySafe: true },
  tiktok_ads: { provider: 'tiktok_ads', label: 'TikTok', config: ['eventSourceId!', 'eventSource'], test: 'testCode (TikTok Test Events code)', names: id, dedup: 'event + event_id', retrySafe: true },
  linkedin: { provider: 'linkedin', label: 'LinkedIn', config: ['conversionId!'], test: 'none', names: null, dedup: 'eventId (browser against server only)', retrySafe: false },
  reddit_ads: { provider: 'reddit_ads', label: 'Reddit', config: ['pixelId!'], test: 'testCode (Reddit Events Manager test id)', dedup: 'conversion_id', retrySafe: true,
    names: { Purchase: 'PURCHASE', Lead: 'LEAD', CompleteRegistration: 'SIGN_UP', AddToCart: 'ADD_TO_CART', AddToWishlist: 'ADD_TO_WISHLIST', ViewContent: 'VIEW_CONTENT', Search: 'SEARCH', PageView: 'PAGE_VISIT' }, custom: 'CUSTOM' },
  openai_ads: { provider: 'openai_ads', label: 'ChatGPT Ads', config: ['pixelSnippetId!', 'apiKey!'], test: 'validateOnly (ChatGPT Ads validates, saves nothing)', dedup: 'id', retrySafe: true,
    names: { Purchase: 'order_created', Lead: 'lead_created', CompleteRegistration: 'registration_completed', AddToCart: 'items_added', InitiateCheckout: 'checkout_started', ViewContent: 'contents_viewed', PageView: 'page_viewed', Subscribe: 'subscription_created', StartTrial: 'trial_started', Schedule: 'appointment_scheduled' }, custom: 'custom' },
  google_ads: { provider: 'google_ads', label: 'Google Ads', config: ['conversionActionId!', 'customerId!', 'loginCustomerId'], test: 'validateOnly (Google validates, records nothing)', names: null, dedup: 'transactionId (a repeat is an adjustment)', retrySafe: true },
  google_analytics: { provider: 'google_analytics', label: 'Google Analytics', config: ['measurementId!', 'apiSecret!'], test: 'validateOnly (GA4’s validation server checks the events, records nothing)', dedup: 'transaction_id (Purchase)', retrySafe: false,
    names: { Purchase: 'purchase', Lead: 'generate_lead', QualifiedLead: 'qualify_lead', CompleteRegistration: 'sign_up', AddToCart: 'add_to_cart', InitiateCheckout: 'begin_checkout', AddPaymentInfo: 'add_payment_info', ViewContent: 'view_item', Search: 'search', PageView: 'page_view', AddToWishlist: 'add_to_wishlist' }, custom: 'custom' },
  hubspot: { provider: 'hubspot', label: 'HubSpot', config: [], test: 'none', names: id, dedup: 'none (each send logs one note on the contact)', retrySafe: false },
  salesforce: { provider: 'salesforce', label: 'Salesforce', config: ['createAs'], test: 'none', names: id, dedup: 'none (each send logs one completed task)', retrySafe: false },
});
/** Destination config fields that hold a SECRET: never returned by destinationView. */
export const HUB_SECRET_FIELDS = Object.freeze(['apiKey', 'apiSecret']);
export const HUB_PLATFORM_IDS = Object.freeze(Object.keys(HUB_PLATFORMS));
export const HUB_NOT_SUPPORTED = Object.freeze({
  apple_ads: 'Apple Ads has no conversions API: Apple attributes installs on the device through its AdServices framework, so there is nothing to send server-side.',
});
const PLATFORM_ALIASES = { google: 'google_ads', googleads: 'google_ads', adwords: 'google_ads', facebook: 'meta', instagram: 'meta', metaads: 'meta', tiktok: 'tiktok_ads', tiktokads: 'tiktok_ads',
  linkedin_ads: 'linkedin', linkedinads: 'linkedin', reddit: 'reddit_ads', redditads: 'reddit_ads', openai: 'openai_ads', chatgpt: 'openai_ads', openaiads: 'openai_ads', chatgpt_ads: 'openai_ads',
  ga4: 'google_analytics', googleanalytics: 'google_analytics', sfdc: 'salesforce' };
export function hubPlatformId(p) { const v = String(p || '').trim().toLowerCase().replace(/[\s-]+/g, '_'); return HUB_PLATFORMS[v] ? v : (PLATFORM_ALIASES[v] || PLATFORM_ALIASES[v.replace(/_/g, '')] || null); }

const fail = (msg) => ({ error: msg });
const str = (v, max = 500) => (v == null ? '' : String(v).trim().slice(0, max));

/** Validate one destination before it is saved. Returns {destination} or {error}. Free, before any vendor call. */
export function hubDestinationCheck(input = {}, { now = Date.now(), newId = () => randomBytes(6).toString('hex') } = {}) {
  const platform = hubPlatformId(input.platform);
  if (!platform) {
    const p = String(input.platform || '').toLowerCase().replace(/[\s-]+/g, '_').replace(/^appleads$/, 'apple_ads');
    if (HUB_NOT_SUPPORTED[p] || HUB_NOT_SUPPORTED[`${p}_ads`]) return fail(HUB_NOT_SUPPORTED[p] || HUB_NOT_SUPPORTED[`${p}_ads`]);
    return fail(`platform must be one of ${HUB_PLATFORM_IDS.join(', ')}.`);
  }
  const P = HUB_PLATFORMS[platform];
  const config = {};
  for (const f of P.config) {
    const k = f.replace('!', ''); const v = input[k] ?? input.config?.[k];
    if (v != null && String(v).trim()) config[k] = String(v).trim().slice(0, HUB_SECRET_FIELDS.includes(k) ? 400 : 200);
    else if (f.endsWith('!')) return fail(`A ${P.label} destination needs ${k}. ${hubDestinationHelp(platform)}`);
  }
  if (platform === 'meta' && !/^\d{5,25}$/.test(config.pixelId)) return fail('pixelId is the numeric Meta pixel (dataset) id.');
  if (platform === 'tiktok_ads' && config.eventSource && !['web', 'app', 'offline', 'crm'].includes(config.eventSource)) return fail('eventSource for TikTok must be web, app, offline or crm.');
  if (platform === 'google_ads') { config.customerId = config.customerId.replace(/\D/g, ''); if (config.loginCustomerId) config.loginCustomerId = config.loginCustomerId.replace(/\D/g, ''); if (!config.customerId) return fail('customerId is the Google Ads account id (digits).'); }
  if (platform === 'salesforce' && config.createAs && !['lead', 'contact'].includes(config.createAs.toLowerCase())) return fail('createAs for Salesforce is lead (the default) or contact: what a person with no matching Contact or open Lead becomes.');
  if (platform === 'salesforce' && config.createAs) config.createAs = config.createAs.toLowerCase();
  if (platform === 'google_analytics' && (!/^G-[A-Z0-9]{4,16}$/i.test(config.measurementId) || String(config.apiSecret).length < 8)) return fail('Google Analytics needs measurementId (the web stream’s G-… id) and apiSecret (a Measurement Protocol secret: GA ▸ Admin ▸ Data streams ▸ Measurement Protocol API secrets).');
  let eventNames = null;
  if (input.eventNames != null) {
    const arr = (Array.isArray(input.eventNames) ? input.eventNames : String(input.eventNames).split(',')).map((s) => str(s, 80)).filter(Boolean);
    if (arr.length > 50) return fail('eventNames takes at most 50 names.');
    eventNames = arr.length ? [...new Set(arr)] : null;
  }
  if (!P.names && !eventNames) return fail(`${P.label} ignores the event name: the ${platform === 'linkedin' ? 'conversion rule' : 'conversion action'} decides what the conversion is. Pass eventNames, the events this destination takes (for example ["Purchase"]).`);
  let eventMap = null;
  if (input.eventMap && typeof input.eventMap === 'object') {
    eventMap = Object.fromEntries(Object.entries(input.eventMap).slice(0, 50).map(([k, v]) => [str(k, 80), str(v, 80)]).filter(([k, v]) => k && v));
    if (!Object.keys(eventMap).length) eventMap = null;
  }
  return { destination: { id: `dst_${newId()}`, platform, label: str(input.label, 80) || null, config, eventNames, eventMap, createdAt: now } };
}
export function hubDestinationHelp(platform) {
  return ({
    meta: 'pixelId is the Meta pixel (dataset) id from Events Manager; the access token is supplied as a credential.',
    tiktok_ads: 'eventSourceId is the pixel CODE (web), a TikTok App ID (app), an offline event set id (offline) or a CRM event set id (crm).',
    linkedin: 'conversionId is a LinkedIn conversion rule id whose conversion method is CONVERSIONS_API.',
    google_ads: 'conversionActionId is an UPLOAD_CLICKS conversion action ("Website (Import from clicks)"); customerId the Google Ads account; loginCustomerId the manager account when access goes through one.',
    reddit_ads: 'pixelId is the Reddit pixel from Events Manager.',
    openai_ads: 'pixelSnippetId is the pixel’s pixel_id (not its clidsrc_… id) and apiKey a Conversions API key (not the Advertiser key); ChatGPT Ads refuses a send without it.',
    google_analytics: 'measurementId is the web stream’s G-… id; apiSecret a Measurement Protocol secret. Each event needs clickIds.ga (the _ga cookie) or user.visitorId as the GA client id.',
    hubspot: 'Sends on the user’s HubSpot connection: each event upserts the contact by email and logs a note on it with the event, value and id. Each event needs an email.',
    salesforce: 'Sends on the user’s Salesforce connection: each event finds the Contact or open Lead with that email (else creates a Lead, or a Contact with createAs contact) and logs a completed task on it. Each event needs an email.',
  })[platform] || '';
}
/** What a destination looks like to a caller: never a stored secret or credential. */
export function hubDestinationView(d) {
  const config = { ...(d.config || {}) };
  for (const f of HUB_SECRET_FIELDS) if (config[f]) config[f] = `••••${String(config[f]).slice(-4)}`;
  return { id: d.id, platform: d.platform, platformLabel: HUB_PLATFORMS[d.platform]?.label || d.platform, label: d.label || null, config, eventNames: d.eventNames || null, eventMap: d.eventMap || null,
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null, hasCredentials: !!(d.credentials && Object.keys(d.credentials).length) };
}

/** The platform's name for this event at this destination, or null with a reason. */
export function hubEventNameFor(platform, dest, name) {
  const P = HUB_PLATFORMS[platform];
  if (dest?.eventMap && dest.eventMap[name]) return { name: dest.eventMap[name] };
  if (!P.names) return { name };
  if (typeof P.names === 'function') return { name: P.names(name) };
  if (P.names[name]) return { name: P.names[name] };
  if (P.custom) return { name: P.custom, custom: name };
  return { name: null, reason: `${P.label} has no event for ${name}. Map it on the destination with eventMap, for example {"${name}": "${Object.values(P.names)[0]}"}.` };
}
const daysAgo = (ev, now) => (now / 1000 - ev.eventTime) / 86400;

/**
 * Map ONE canonical event onto the input row the platform's sender takes. Returns {row} or {skip:reason}.
 * Every refusal that would otherwise fail a WHOLE batch at the vendor (ChatGPT Ads: "If one event in the batch fails,
 * the full batch fails"; Meta behaves the same for shape errors) is caught here, per event, so one weak event never
 * costs the others their send.
 */
export function hubMapEvent(platform, ev, dest = {}, { now = Date.now() } = {}) {
  if (!HUB_PLATFORMS[platform]) return { skip: `unknown platform ${platform}` };
  const n = hubEventNameFor(platform, dest, ev.eventName);
  if (dest.eventNames && !dest.eventNames.includes(ev.eventName)) return { skip: 'not one of this destination’s eventNames', filtered: true };
  if (!n.name) return { skip: n.reason };
  const u = ev.user, c = ev.clickIds, cfg = dest.config || {};
  const web = ev.actionSource === 'web';
  const purchase = ev.eventName === 'Purchase';
  switch (platform) {
    case 'meta': {
      const as = { web: 'website', app: 'app', offline: 'physical_store', crm: 'system_generated', phone_call: 'phone_call', system_generated: 'system_generated', business_messaging: 'business_messaging', email: 'email', chat: 'chat', other: 'other' }[ev.actionSource];
      if (as === 'website' && (!ev.sourceUrl || !u.userAgent)) return { skip: 'Meta needs sourceUrl and user.userAgent on a website event' };
      if (purchase && (ev.value == null || !ev.currency)) return { skip: 'Meta needs value and currency on a Purchase' };
      if (daysAgo(ev, now) > 7 && as === 'website') return { skip: 'Meta takes website events up to 7 days old' };
      return { row: { eventName: n.name, actionSource: as, eventTime: ev.eventTime, eventId: ev.eventId, eventSourceUrl: ev.sourceUrl || undefined,
        email: u.email || undefined, phone: u.phone || undefined, firstName: u.firstName || undefined, lastName: u.lastName || undefined, city: u.city || undefined, state: u.state || undefined, zip: u.zip || undefined,
        country: u.country || undefined, dateOfBirth: u.dob || undefined, gender: u.gender || undefined, externalId: u.externalId || undefined, clientIpAddress: u.ipAddress || undefined, clientUserAgent: u.userAgent || undefined,
        fbc: c.fbc || undefined, fbp: c.fbp || undefined, leadId: u.leadId || undefined, value: ev.value ?? undefined, currency: ev.currency || undefined, orderId: purchase ? ev.eventId : undefined,
        contents: ev.items.length ? ev.items.map((i) => ({ id: i.id, quantity: i.quantity, ...(i.price != null ? { itemPrice: i.price } : {}) })) : undefined,
        ...(ev.limitedDataUse ? { limitedDataUse: true } : {}), ...(ev.platformData?.meta || {}) } };
    }
    case 'tiktok_ads': {
      const src = cfg.eventSource || 'web';
      if (src === 'web' && !ev.sourceUrl) return { skip: 'TikTok needs sourceUrl on a web event' };
      if (src === 'crm' && !u.leadId) return { skip: 'a TikTok CRM event needs user.leadId (the TikTok lead id)' };
      return { row: { event: n.name, eventTime: ev.eventTime, eventId: ev.eventId,
        user: { ...(u.email ? { email: u.email } : {}), ...(u.phone ? { phone: e164(u.phone) || u.phone } : {}), ...(u.externalId ? { external_id: u.externalId } : {}), ...(c.ttclid ? { ttclid: c.ttclid } : {}), ...(c.ttp ? { ttp: c.ttp } : {}), ...(u.ipAddress ? { ip: u.ipAddress } : {}), ...(u.userAgent ? { user_agent: u.userAgent } : {}) },
        properties: { ...(ev.value != null ? { value: ev.value } : {}), ...(ev.currency ? { currency: ev.currency } : {}), ...(purchase ? { order_id: ev.eventId } : {}), ...(ev.items.length ? { contents: ev.items.map((i) => ({ content_id: i.id, ...(i.name ? { content_name: i.name } : {}), ...(i.price != null ? { price: i.price } : {}), quantity: i.quantity })) } : {}) },
        ...(src === 'web' ? { page: { url: ev.sourceUrl, ...(ev.referrer ? { referrer: ev.referrer } : {}) } } : {}),
        ...(src === 'crm' ? { lead: { lead_id: u.leadId } } : {}), ...(ev.limitedDataUse ? { limitedDataUse: true } : {}) } };
    }
    case 'linkedin': {
      if (!u.email && !c.li_fat_id && !(u.firstName && u.lastName) && !u.externalId) return { skip: 'LinkedIn needs an email, li_fat_id click id, first + last name, or externalId' };
      if (daysAgo(ev, now) > 90) return { skip: 'LinkedIn takes conversions up to 90 days old' };
      return { row: { conversionId: cfg.conversionId, conversionHappenedAt: ev.eventTime * 1000, eventId: ev.eventId,
        ...(u.email ? (isHex64(u.email) ? { emailSha256: u.email.toLowerCase() } : { email: u.email }) : {}), ...(c.li_fat_id ? { liFatId: c.li_fat_id } : {}),
        ...(u.firstName && u.lastName ? { firstName: u.firstName, lastName: u.lastName } : {}), ...(u.country && u.firstName && u.lastName ? { countryCode: u.country.toUpperCase() } : {}),
        ...(u.externalId ? { externalIds: [u.externalId] } : {}), ...(ev.value != null && ev.currency ? { amount: ev.value, currencyCode: ev.currency } : {}) } };
    }
    case 'reddit_ads': {
      if (daysAgo(ev, now) > 7) return { skip: 'Reddit refuses events older than 7 days' };
      if (!u.email && !u.phone && !c.rdt_cid && !u.externalId && !(u.ipAddress && u.userAgent)) return { skip: 'Reddit needs an email, phone, rdt_cid click id, externalId, or ipAddress + userAgent' };
      return { row: { trackingType: n.name, ...(n.custom ? { customEventName: n.custom.slice(0, 64) } : {}), eventAt: ev.eventTime,
        actionSource: web ? 'WEBSITE' : ev.actionSource === 'app' ? 'APP' : ev.actionSource === 'offline' ? 'PHYSICAL_STORE' : 'OTHER', ...(c.rdt_cid ? { clickId: c.rdt_cid } : {}), ...(ev.sourceUrl ? { eventSourceUrl: ev.sourceUrl } : {}),
        user: { ...(u.email ? { email: u.email } : {}), ...(u.phone && e164(u.phone) ? { phone: e164(u.phone) } : {}), ...(u.externalId ? { externalId: u.externalId } : {}), ...(u.ipAddress ? { ipAddress: u.ipAddress } : {}), ...(u.userAgent ? { userAgent: u.userAgent } : {}) },
        metadata: { conversionId: ev.eventId, ...(ev.currency ? { currency: ev.currency } : {}), ...(ev.value != null ? { value: ev.value } : {}), ...(ev.items.length ? { itemCount: ev.items.reduce((s, i) => s + i.quantity, 0), products: ev.items.map((i) => ({ id: i.id, ...(i.name ? { name: i.name } : {}), ...(i.category ? { category: i.category } : {}), quantity: i.quantity, ...(i.price != null ? { itemPrice: i.price } : {}) })) } : {}) } } };
    }
    case 'openai_ads': {
      if (daysAgo(ev, now) > 7) return { skip: 'ChatGPT Ads takes events up to 7 days old' };
      if (web && !ev.sourceUrl) return { skip: 'ChatGPT Ads needs sourceUrl on a web event' };
      const as = { web: 'web', app: 'mobile_app', offline: 'offline', phone_call: 'phone_call', email: 'email' }[ev.actionSource] || 'other';
      const contents = ['order_created', 'checkout_started', 'items_added', 'page_viewed', 'contents_viewed'].includes(n.name);
      const data = contents && ev.value != null && ev.currency ? { amount: toMinor(ev.value, ev.currency), currency: ev.currency, ...(ev.items.length ? { contents: ev.items.map((i) => ({ id: i.id, quantity: i.quantity, ...(i.price != null ? { amount: toMinor(i.price, ev.currency) } : {}) })) } : {}) } : undefined;
      const custom = n.custom ? String(n.custom).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 64) : null;
      if (n.custom && !custom) return { skip: `ChatGPT Ads custom event names are letters, digits, _ and -; "${n.custom}" has none` };
      return { row: { id: ev.eventId, type: n.name, ...(custom ? { customEventName: custom } : {}), timestamp_ms: ev.eventTime * 1000, ...(ev.sourceUrl ? { source_url: ev.sourceUrl } : {}), action_source: as,
        user: { ...(u.email ? { email: u.email } : {}), ...(u.phone ? { phone: u.phone } : {}), ...(u.externalId ? { externalId: u.externalId } : {}), ...(u.firstName ? { firstName: u.firstName } : {}), ...(u.lastName ? { lastName: u.lastName } : {}), ...(u.country ? { country: u.country } : {}), ...(u.city ? { city: u.city } : {}), ...(u.zip ? { zip_code: u.zip } : {}), ...(u.ipAddress ? { ip_address: u.ipAddress } : {}), ...(u.userAgent ? { user_agent: u.userAgent } : {}), ...(c.oppref ? { obref: c.oppref } : {}) },
        ...(data ? { data } : {}) } };
    }
    case 'google_ads': {
      const ph = u.phone ? e164(u.phone) : null;
      const fullAddr = u.firstName && u.lastName && u.country && u.zip;
      if (!c.gclid && !c.gbraid && !c.wbraid && !u.email && !ph && !fullAddr) return { skip: 'Google Ads needs a gclid / gbraid / wbraid, an email, an E.164 phone, or first name + last name + country + postal code' };
      return { row: { eventId: ev.eventId, eventTime: ev.eventTime, actionSource: ev.actionSource, ...(ev.value != null ? { value: ev.value } : {}), ...(ev.currency ? { currency: ev.currency } : {}),
        clickIds: Object.fromEntries(['gclid', 'gbraid', 'wbraid'].filter((k) => c[k]).map((k) => [k, c[k]])),
        user: { ...(u.email ? { email: u.email } : {}), ...(ph ? { phone: ph } : {}), ...(fullAddr ? { firstName: u.firstName, lastName: u.lastName, country: u.country, zip: u.zip } : {}), ...(u.ipAddress ? { ipAddress: u.ipAddress } : {}), ...(u.userAgent ? { userAgent: u.userAgent } : {}) },
        ...(ev.items.length ? { items: ev.items.map((i) => ({ id: i.id, quantity: i.quantity, price: i.price })) } : {}), ...(ev.consent ? { consent: ev.consent } : {}) } };
    }
    case 'google_analytics': {
      const ga = c.ga ? String(c.ga).split('.').slice(-2).join('.') : null;
      const clientId = (ga && /^\d+\.\d+$/.test(ga) ? ga : null) || u.visitorId || null;
      if (!clientId) return { skip: 'Google Analytics needs clickIds.ga (the _ga cookie) or user.visitorId as the client id' };
      if (daysAgo(ev, now) > 3) return { skip: 'Google Analytics takes Measurement Protocol events up to 72 hours old' };
      const custom = n.custom ? String(n.custom).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 40) : null;
      if (n.custom && !custom) return { skip: `GA4 event names start with a letter; "${n.custom}" has none` };
      return { row: { clientId: String(clientId).slice(0, 100), ...(u.externalId ? { userId: String(u.externalId).slice(0, 256) } : {}), timestampMicros: ev.eventTime * 1e6,
        event: { name: custom || n.name, params: { ...(ev.value != null ? { value: ev.value } : {}), ...(ev.currency ? { currency: ev.currency } : {}), ...(purchase ? { transaction_id: ev.eventId } : { event_id: ev.eventId }), ...(ev.sourceUrl ? { page_location: ev.sourceUrl } : {}),
          ...(ev.items.length ? { items: ev.items.map((i) => ({ item_id: i.id, ...(i.name ? { item_name: i.name } : {}), quantity: i.quantity, ...(i.price != null ? { price: i.price } : {}), ...(i.category ? { item_category: i.category } : {}) })) } : {}) } },
        ...(ev.consent?.adUserData || ev.consent?.adPersonalization ? { consent: { ...(ev.consent.adUserData ? { ad_user_data: ev.consent.adUserData } : {}), ...(ev.consent.adPersonalization ? { ad_personalization: ev.consent.adPersonalization } : {}) } } : {}) } };
    }
    case 'hubspot': case 'salesforce': {
      const P = HUB_PLATFORMS[platform];
      const email = u.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email) && !isHex64(u.email) ? normEmail(u.email) : null;
      if (!email) return { skip: `${P.label} files a conversion on a person by plain email, and this event has none (a hashed email cannot be matched)` };
      return { row: crmConversionRow(platform, ev, n.name, email, cfg) };
    }
    default: return { skip: `unknown platform ${platform}` };
  }
}

/** One CRM write's worth: who, the one-line title and the body every CRM shows. Pure. */
export function crmConversionRow(platform, ev, name, email, cfg = {}) {
  const u = ev.user || {};
  const amount = ev.value != null ? `${Number(ev.value).toFixed(2)}${ev.currency ? ` ${ev.currency}` : ''}` : null;
  const title = `Conversion: ${name}${amount ? ` (${amount})` : ''}`;
  const lines = [`${name} conversion`, amount ? `Value: ${amount}` : null, `Event id: ${ev.eventId}`, `When: ${new Date(ev.eventTime * 1000).toISOString()}`,
    ev.campaign?.name || ev.campaign?.id ? `Campaign: ${ev.campaign.name || ev.campaign.id}` : null, ev.sourceUrl ? `Page: ${stripUrl(ev.sourceUrl) || ''}` : null,
    ev.items?.length ? `Items: ${ev.items.map((i) => `${i.quantity}× ${i.name || i.id}`).join(', ').slice(0, 300)}` : null].filter(Boolean);
  const base = { email, firstName: u.firstName || null, lastName: u.lastName || null, phone: u.phone || null, eventName: name, eventId: ev.eventId, occurredAt: new Date(ev.eventTime * 1000).toISOString(), title, body: lines.join('\n') };
  if (platform === 'salesforce') return { ...base, createAs: cfg.createAs === 'contact' ? 'contact' : 'lead' };
  return base;
}

/** The input each sender takes for one destination and its mapped rows. Credentials are merged in by the hub. */
export function hubSenderInput(platform, dest, rows, { testCode = null, validateOnly = false } = {}) {
  const cfg = dest.config || {};
  switch (platform) {
    case 'meta': return { pixelId: cfg.pixelId, events: rows };
    case 'tiktok_ads': return { eventSource: cfg.eventSource || 'web', eventSourceId: cfg.eventSourceId, events: rows, ...(testCode ? { testEventCode: testCode } : {}) };
    case 'linkedin': return { conversionId: cfg.conversionId, events: rows };
    case 'reddit_ads': return { pixelId: cfg.pixelId, events: rows, ...(testCode ? { testId: testCode } : {}) };
    case 'openai_ads': return { pixelId: cfg.pixelSnippetId, apiKey: cfg.apiKey, events: rows, validateOnly };
    case 'google_ads': return { conversionActionId: cfg.conversionActionId, customerId: cfg.customerId, ...(cfg.loginCustomerId ? { loginCustomerId: cfg.loginCustomerId } : {}), events: rows, ...(validateOnly ? { validateOnly: true } : {}) };
    case 'google_analytics': return { measurementId: cfg.measurementId, apiSecret: cfg.apiSecret, rows, ...(validateOnly ? { validateOnly: true } : {}) };
    case 'hubspot': case 'salesforce': return { rows };
    default: return { events: rows };
  }
}
/** A dry run (testCode or validateOnly) reaches only the platforms that HAVE one; the rest are skipped, never sent live. */
export function hubDryRunMode(platform, { testCode, validateOnly }) {
  if (!testCode && !validateOnly) return 'live';
  if (['openai_ads', 'google_ads', 'google_analytics'].includes(platform)) return 'validate';
  if (['tiktok_ads', 'reddit_ads'].includes(platform)) return testCode ? 'test' : 'skip';
  return 'skip';
}

/** Read the sender's own reply into one shape. Counts come from what the PLATFORM said, never from what was sent. */
export function hubReadResult(platform, d = {}, sent = 0) {
  const n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  let accepted = null, traceId = null; const messages = [];
  switch (platform) {
    case 'meta': accepted = n(d.eventsReceived); traceId = d.fbtraceId || null; if (Array.isArray(d.messages)) messages.push(...d.messages); break;
    case 'tiktok_ads': accepted = n(d.accepted) ?? n(d.sent); traceId = d.requestId || null; break;
    case 'linkedin': accepted = n(d.accepted); break;
    case 'reddit_ads': accepted = d.ok === false ? 0 : n(d.sent); break;
    case 'openai_ads': accepted = n(d.validated ?? d.sent); break;
    case 'google_ads': accepted = n(d.accepted); traceId = d.requestId || null; if (Array.isArray(d.warnings)) messages.push(...d.warnings); break;
    default: accepted = n(d.accepted); traceId = d.requestId || null; if (Array.isArray(d.messages)) messages.push(...d.messages); break;
  }
  if (accepted != null && accepted > sent) accepted = sent;
  return { accepted, failed: accepted == null ? null : Math.max(0, sent - accepted), traceId, messages: messages.slice(0, 10), note: String(d.note || '').slice(0, 600) };
}
