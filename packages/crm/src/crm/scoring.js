import { createHash } from 'node:crypto';
import { str, clip, refuse } from './util.js';
import { companyHost, siteRoot, normName, stripTags } from './signals.js';

export const QUALITY_LIMITS = Object.freeze({
  enrichMax: 40,
  concurrency: 8,
  deadlineMs: 30000,
  guessMax: 4,
  peopleMax: 15,
  savedMax: 20, seenMax: 2000, savedNameMax: 60,
});

const BIZ_RE = /\b(agenc(?:y|ies)|compan(?:y|ies)|brands?|business(?:es)?|startups?|firms?|clinics?|practices|stores?|shops?|retailers?|saas|apps?|studios?|restaurants?|cafes?|salons?|spas?|gyms?|manufacturers?|distributors?|wholesalers?|b2b|enterprises?|smbs?|smes?|organi[sz]ations?|nonprofits?|schools?|universities|hotels?|venues?|dealerships?|contractors?|dentists?|vendors?|merchants?|sellers|platforms?|marketplaces?|publishers?|labs|consultanc(?:y|ies)|consultants|developers|operators|founders|teams)\b/gi;
const CONSUMER_RE = /\b(consumers?|people who|individuals?|shoppers?|moms?|dads?|parents|students|gamers|homeowners|renters|patients|travell?ers|fans|b2c|men|women|teens?|buyers who|anyone who)\b/gi;
/** 'business' | 'consumer' | 'any'. An explicit value wins; otherwise the description decides; no description is 'any'. */
export function detectAudience(description, explicit) {
  const e = str(explicit).trim().toLowerCase();
  if (['business', 'b2b', 'companies'].includes(e)) return 'business';
  if (['consumer', 'consumers', 'people', 'b2c'].includes(e)) return 'consumer';
  const d = str(description);
  if (!d.trim()) return 'any';
  const b = (d.match(BIZ_RE) || []).length, c = (d.match(CONSUMER_RE) || []).length;
  return b > c ? 'business' : c > b ? 'consumer' : 'any';
}

export const INDUSTRIES = Object.freeze({
  agency: { label: 'marketing or advertising agency', from: /\bagenc(?:y|ies)\b|\bmedia buy|\bconsultanc/i,
    not: /\b(?:book a demo|request a demo|get a demo|schedule a demo|start (?:your )?free trial|sign up free|try it free|pricing plans?|per month|\/mo\b|add to cart|shop now)\b/i,
    match: /\bagenc(?:y|ies)\b|marketing (?:services|partner|firm|studio|consultanc)|creative (?:studio|shop)|media buy(?:ing|ers?)\b|performance marketing (?:team|partner|for)|digital marketing (?:services|firm|team|for)|growth (?:partner|studio|marketing for)|(?:paid|social) media (?:management|marketing) (?:for|services)|we help (?:brands|businesses|companies|founders)|our clients|for (?:our )?clients|client results|book a (?:strategy|discovery) call/i },
  app: { label: 'app company (mobile or web app)', from: /\bapps?\b|mobile game|\bgames?\b|\bgaming\b|app install|user acquisition/i,
    not: /\bagenc(?:y|ies)\b|\bconsultanc|\bour clients\b|fractional|programmatic|ad exchange|ad network|advertising platform|monetization|mediation|\bsdk\b|attribution|for (?:mobile |subscription )?apps\b|app (?:growth|marketers|developers|publishers)\b/i,
    own: ['app_store', 'google_play'],
    match: /\b(?:ios|android|app store|google play|mobile app|download (?:the|our) app|get the app|apps\.apple\.com|play\.google\.com\/store|mobile games?|games? studio|game developer|social games|mobile gaming|games|our apps?|apps|in-app|the app)\b/i },
  ecommerce: { label: 'online store or e-commerce brand', from: /e-?commerce|\bdtc\b|direct[- ]to[- ]consumer|online (?:store|shop|brand)|product brands?|consumer brands?|shopify|physical products?/i,
    not: /\b(?:book a demo|request a demo|get a demo|schedule a demo|talk to sales|start (?:your )?free trial|agenc(?:y|ies)|our clients|for (?:ecommerce|e-commerce|dtc|shopify|online) (?:brands|stores|merchants|businesses)|platform for|software for|software solutions|saas|fulfil?ment (?:services|partner)|3pl)\b/i,
    match: /\b(?:shop now|shop all|shop the|add to (?:cart|bag)|free shipping|free returns|best ?sellers?|new arrivals|in stock|sold out|cdn\.shopify\.com|woocommerce|bigcommerce)\b|(?:[$£€]\s?\d{1,4}(?:[.,]\d{2})\b)/i },
  saas: { label: 'software (SaaS)', from: /\bsaas\b|\bsoftware\b|b2b software|tech compan/i,
    match: /\b(?:saas|software|platform|dashboard|integrations?|free trial|start (?:your )?free trial|book a demo|request a demo|get a demo|sign up free|api)\b/i },
  restaurant: { label: 'restaurant or food service', from: /restaurants?|\bcafes?\b|coffee shops?|\bbars?\b|bakery|bakeries|food truck/i, match: /\b(?:menu|reservations?|order online|dine|restaurant|caf[eé]|bakery|brunch)\b/i },
  health: { label: 'health or wellness clinic', from: /clinics?|dental|dentists?|med ?spa|chiropract|physio|healthcare|medical practice|therap(?:y|ists)/i, match: /\b(?:clinic|dental|dentist|patients?|appointments?|treatment|med ?spa|chiropract|physiotherap|therapy|medical)\b/i },
  real_estate: { label: 'real estate', from: /real estate|realtors?|property (?:managers?|management)|brokerages?/i, match: /\b(?:real estate|realtor|listings|homes for sale|property|brokerage|mortgage)\b/i },
  fitness: { label: 'gym or fitness studio', from: /\bgyms?\b|fitness|yoga|pilates|crossfit|personal trainers?/i, match: /\b(?:gym|fitness|classes|membership|yoga|pilates|personal training|workout)\b/i },
  education: { label: 'education or courses', from: /\bschools?\b|online courses?|edtech|tutor|academ(?:y|ies)|bootcamps?|coaching programs?/i, match: /\b(?:courses?|students?|learn|enrol|enroll|tuition|tutor|academy|curriculum|bootcamp)\b/i },
  legal: { label: 'law firm', from: /law firms?|lawyers?|attorneys?|legal services/i, match: /\b(?:law firm|attorneys?|lawyers?|legal|practice areas|free consultation)\b/i },
  finance: { label: 'finance, insurance or accounting', from: /fintech|\bbanks?\b|insurance|accounting|accountants?|bookkeep|financial advis/i, match: /\b(?:finance|financial|insurance|accounting|bookkeeping|tax|banking|payments?|loans?|invest)\b/i },
  home_services: { label: 'home services', from: /plumb|roofing|roofers?|hvac|contractors?|cleaning (?:services|compan)|landscap|electricians?|remodel/i, match: /\b(?:plumbing|roofing|hvac|contractor|cleaning|landscaping|electrician|remodel(?:ing)?|free estimate|service area)\b/i },
  travel: { label: 'travel or hospitality', from: /hotels?|travel|tour operators?|resorts?|hospitality|vacation rentals?/i, match: /\b(?:hotel|rooms|book (?:your )?stay|resort|travel|tours?|vacation|hospitality)\b/i },
});
const STOP = new Set('a an the and or of for to in on at by with from that who which what their they them our your you we us is are be been was were this those these it its as into about any all some most more than such who run runs running sell sells selling buy buys need needs want wants use uses using like etc small large big new online based local top best good great just also very really other per'.split(' '));
const stem = (w) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 4 && w.endsWith('es') && /(ch|sh|ss|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
/** The words of a description worth matching (stemmed, no stop words, no audience nouns every company carries). */
export function descriptionTerms(text) {
  const out = [];
  for (const raw of str(text).toLowerCase().replace(/[^a-z0-9+ ]+/g, ' ').split(/\s+/)) {
    if (raw.length < 3 || STOP.has(raw) || /^\d+$/.test(raw)) continue;
    const w = stem(raw); if (['company', 'business', 'brand', 'firm', 'startup', 'staff', 'employee', 'people', 'team', 'client', 'customer'].includes(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out.slice(0, 24);
}
/** An industry, stated or read off the description: { key, label, match } or null. A free-text industry is matched on its own words. */
export function readIndustry(industry, description) {
  const said = str(industry).trim();
  for (const [key, v] of Object.entries(INDUSTRIES)) if (said && v.from.test(said)) return { key, label: v.label, match: v.match, not: v.not, own: v.own, stated: true };
  if (said) {
    const terms = descriptionTerms(said); if (!terms.length) return null;
    const re = new RegExp(`\\b(?:${terms.map((t) => t.replace(/[^a-z0-9+]/g, '')).filter(Boolean).join('|')})`, 'i');
    return { key: 'custom', label: clip(said, 60), match: re, stated: true };
  }
  for (const [key, v] of Object.entries(INDUSTRIES)) if (v.from.test(str(description))) return { key, label: v.label, match: v.match, not: v.not, own: v.own, stated: false };
  return null;
}
const hits = (re, text) => (re ? new Set((str(text).match(new RegExp(re.source, 'gi')) || []).map((x) => x.toLowerCase())).size : 0);
/** Does a company's own text read as this industry? Its words must be there, and outweigh the words of a vendor TO it. */
export function industryVerdict(ind, text, tech = []) {
  const m = hits(ind.match, text); if (!m) return false;
  if (ind.own && ind.own.some((t) => tech.includes(t))) return true;
  const n = hits(ind.not, text);
  if (ind.own) return n === 0;
  return n === 0 || m >= n + 2;
}
/** Which industries a company's own words match (a label needs two of the industry's own words). */
export const industriesOf = (text) => Object.entries(INDUSTRIES).filter(([, v]) => industryVerdict(v, text) && hits(v.match, text) >= 2).map(([k]) => k);
const COMMON = new Set('their about which would there other these where after first great years world company business products product services service online today manager senior junior remote apply application position opportunity experience marketing growth team teams people working work customers customer brands brand clients client global based director lead head specialist coordinator associate full time part help helps build building make making best more most every new news learn read join with your from that this they them what when have will into over than just also like only very'.split(' '));
const distinctive = (text) => new Set((str(text).toLowerCase().match(/[a-z][a-z0-9]{4,}/g) || []).filter((w) => !STOP.has(w) && !COMMON.has(w)));
/**
 * Does a homepage found by NAME belong to the company the signal was about? true when the signal's own words show up
 * on it, false when there were words to compare and they do not, null when there was nothing to compare.
 */
export function corroborates(facts, context, name = '') {
  const own = new Set(normName(name).split(' '));
  const a = [...distinctive(context)].filter((w) => !own.has(w)); if (a.length < 3) return null;
  const b = `${facts.title} ${facts.description} ${facts.text}`.toLowerCase();
  return a.filter((w) => b.includes(w)).length >= 2;
}
const SQUASH = (s) => normName(s).replace(/\s+/g, '');
/** A guessed domain is taken only when its homepage names the company AND (the signal's words agree, or the name is long enough to be its own). */
export function acceptNameGuess(facts, name, context) {
  if (!pageNamesCompany(facts, name)) return false;
  const c = corroborates(facts, context, name);
  return c === true || (c === null && SQUASH(name).length >= 7);
}

export const SIZE_BANDS = Object.freeze([[1, 10, '1-10'], [11, 50, '11-50'], [51, 200, '51-200'], [201, 1000, '201-1000'], [1001, Infinity, '1000+']]);
const bandOf = (n) => (SIZE_BANDS.find(([lo, hi]) => n >= lo && n <= hi) || SIZE_BANDS[0])[2];
/** A stated size ("11-50", "small", "smb", "mid-size", "enterprise", "1000+") or one read off the description → { min, max, label } or null. */
export function readSize(size, description) {
  const pick = (s) => {
    const t = str(s).toLowerCase();
    let m = t.match(/(\d{1,6})\s*(?:-|–|to)\s*(\d{1,6})\s*(?:staff|employees|people|person|team|headcount)?/);
    if (m && (s === size || /staff|employees|people|person|team|headcount/.test(t.slice(m.index, m.index + m[0].length + 2)))) { const a = Number(m[1]), b = Number(m[2]); if (a <= b) return { min: a, max: b, label: `${a}-${b} staff` }; }
    m = t.match(/(\d{1,6})\s*\+\s*(?:staff|employees|people)?/); if (m && (s === size || /staff|employees|people/.test(t))) return { min: Number(m[1]), max: Infinity, label: `${m[1]}+ staff` };
    m = t.match(/(?:under|fewer than|less than|up to)\s*(\d{1,6})\s*(?:staff|employees|people)/); if (m) return { min: 1, max: Number(m[1]), label: `up to ${m[1]} staff` };
    if (/\b(?:solo|one[- ]person|freelance)\b/.test(t)) return { min: 1, max: 10, label: '1-10 staff' };
    if (/\b(?:small|smb|sme|boutique)\b/.test(t)) return { min: 1, max: 50, label: 'small (up to 50 staff)' };
    if (/\bmid[- ]?(?:size|sized|market)\b/.test(t)) return { min: 51, max: 1000, label: 'mid-size (51-1000 staff)' };
    if (/\b(?:enterprise|large|big)\b/.test(t)) return { min: 1001, max: Infinity, label: 'large (1000+ staff)' };
    return null;
  };
  if (str(size).trim()) return pick(size) || null;
  return pick(description);
}
const WORDNUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, hundred: 100 };
/**
 * What a company's own pages say about its size → { min, max, band, basis } or null. A claimed headcount ("a team of
 * 12", "over 300 employees"), a public-company marker, or the number of open roles on its job board (a floor only).
 */
export function sizeEstimate({ text = '', openJobs = null } = {}) {
  const t = str(text).replace(/\s+/g, ' ');
  let best = null;
  const re = /\b(?:team of|staff of|over|more than|nearly|almost|about|around|with)?\s*(\d{1,3}(?:,\d{3})+|\d{1,6}|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty|hundred)\s*\+?\s*(?:full[- ]time\s+)?(employees|people|team members|staff|experts|specialists|professionals|strategists|marketers|creatives|engineers)\b/gi;
  for (const m of t.matchAll(re)) {
    const raw = m[1].toLowerCase(); const n = WORDNUM[raw] || Number(raw.replace(/,/g, ''));
    if (!(n >= 1 && n <= 1_000_000)) continue;
    if (/\b(?:clients?|customers?|users?|brands?|businesses|followers)\b/i.test(t.slice(Math.max(0, m.index - 30), m.index))) continue;
    if (!best || n > best.n) best = { n, phrase: clip(m[0], 60) };
  }
  if (best) { const band = bandOf(best.n); const [lo, hi] = SIZE_BANDS.find((b) => b[2] === band); return { min: lo, max: hi, band, basis: `its own site says "${best.phrase}"` }; }
  if (/\b(?:NYSE|NASDAQ|Fortune 500|publicly traded|LSE:|TSX:)\b/.test(t)) return { min: 1001, max: Infinity, band: '1000+', basis: 'its site names a stock listing or the Fortune 500' };
  const offices = t.match(/offices (?:in|across) (\d{1,3}) countries/i);
  if (offices && Number(offices[1]) >= 5) return { min: 201, max: Infinity, band: '201+', basis: `offices in ${offices[1]} countries` };
  const j = Number(openJobs);
  if (openJobs != null && Number.isFinite(j) && j >= 10) { const min = j >= 60 ? 1001 : j >= 25 ? 201 : 51; return { min, max: Infinity, band: `${min}+`, basis: `${j} open roles on its job board` }; }
  return null;
}
/** true / false / null (unknown) for an estimate against a wanted range. */
export const sizeFits = (est, want) => (!want || !est ? null : !(est.min > want.max || est.max < want.min));

const CC_TLD = { uk: 'GB', gb: 'GB', de: 'DE', fr: 'FR', es: 'ES', it: 'IT', nl: 'NL', be: 'BE', ch: 'CH', at: 'AT', se: 'SE', no: 'NO', dk: 'DK', fi: 'FI', ie: 'IE', pt: 'PT', pl: 'PL', cz: 'CZ', au: 'AU', nz: 'NZ', ca: 'CA', in: 'IN', ph: 'PH', sg: 'SG', my: 'MY', jp: 'JP', kr: 'KR', cn: 'CN', hk: 'HK', tw: 'TW', br: 'BR', mx: 'MX', ar: 'AR', cl: 'CL', za: 'ZA', ng: 'NG', ke: 'KE', ae: 'AE', sa: 'SA', il: 'IL', tr: 'TR', ru: 'RU', ua: 'UA', ro: 'RO', gr: 'GR', hu: 'HU', vn: 'VN', th: 'TH', pk: 'PK', bd: 'BD', eg: 'EG', us: 'US' };
const PHONE_CC = [['+971', 'AE'], ['+353', 'IE'], ['+44', 'GB'], ['+61', 'AU'], ['+91', 'IN'], ['+49', 'DE'], ['+33', 'FR'], ['+34', 'ES'], ['+39', 'IT'], ['+31', 'NL'], ['+63', 'PH'], ['+65', 'SG'], ['+27', 'ZA'], ['+64', 'NZ'], ['+55', 'BR'], ['+52', 'MX'], ['+81', 'JP'], ['+46', 'SE'], ['+45', 'DK'], ['+47', 'NO'], ['+41', 'CH'], ['+32', 'BE'], ['+48', 'PL'], ['+90', 'TR'], ['+92', 'PK'], ['+234', 'NG'], ['+1', 'US|CA']];
const US_STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const US_ADDR = new RegExp(`\\b(?:${US_STATES})\\s+\\d{5}(?:-\\d{4})?\\b`);
const UK_ADDR = /\b(?:[A-Z]{1,2}\d[A-Z\d]?)\s+\d[A-Z]{2}\b[^.]{0,40}\b(?:UK|United Kingdom|England|London|Scotland|Wales)\b|\b(?:London|Manchester|Birmingham|Leeds|Bristol|Edinburgh|Glasgow)\s*,?\s*(?:[A-Z]{1,2}\d[A-Z\d]?)\s+\d[A-Z]{2}\b/;
const CA_ADDR = /\b(?:ON|QC|BC|AB|MB|NS|NB|SK|NL|PE)\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/;
const AU_ADDR = /\b(?:NSW|VIC|QLD|WA|SA|TAS|ACT|NT)\s+\d{4}\b/;
/**
 * Where a company is, from its own site → { countries:[…], basis, strong } or null. STRONG evidence is a country-code
 * domain, a postal address or a single-country phone prefix; a language tag alone is weak and never drops a row.
 */
export function countryEvidence({ host = '', html = '', text = '' } = {}) {
  const found = new Map();
  const tld = siteRoot(host).split('.').pop();
  if (CC_TLD[tld]) found.set(CC_TLD[tld], `its domain ends in .${tld}`);
  const h = str(html), t = str(text);
  if (US_ADDR.test(t)) found.set('US', 'a US postal address on its site');
  if (UK_ADDR.test(t)) found.set('GB', 'a UK postal address on its site');
  if (CA_ADDR.test(t)) found.set('CA', 'a Canadian postal address on its site');
  if (AU_ADDR.test(t)) found.set('AU', 'an Australian postal address on its site');
  for (const m of h.matchAll(/href\s*=\s*["']tel:\s*(\+[\d\s().-]{6,20})/gi)) {
    const n = m[1].replace(/[^\d+]/g, ''); const hit = PHONE_CC.find(([p]) => n.startsWith(p));
    if (hit && !hit[1].split('|').some((c) => found.has(c))) for (const c of hit[1].split('|')) found.set(c, `a ${hit[0]} phone number on its site`);
  }
  if (found.size) return { countries: [...found.keys()], basis: [...new Set(found.values())].join('; '), strong: true };
  const lang = h.match(/<html[^>]*\blang\s*=\s*["']?[a-z]{2}[-_]([a-z]{2})\b/i);
  if (lang) return { countries: [lang[1].toUpperCase()], basis: `its page language is tagged ${lang[0].match(/lang\s*=\s*["']?([^"'\s>]+)/i)?.[1] || ''}`, strong: false };
  return null;
}
/** true / false / null for evidence against a wanted country. Only strong evidence says false. */
export function countryFits(ev, want) {
  if (!want || !ev) return null;
  if (ev.countries.includes(want)) return true;
  return ev.strong ? false : null;
}

export const TECH_SIGNATURES = Object.freeze({
  meta_pixel: { label: 'Meta Pixel', ads: true, re: /connect\.facebook\.net\/[^"']*fbevents\.js|fbq\(\s*['"]init/i },
  google_ads: { label: 'Google Ads tag', ads: true, re: /googleadservices\.com\/pagead\/conversion|['"]AW-\d{6,}['"]|gtag\/js\?id=AW-/i },
  tiktok_pixel: { label: 'TikTok Pixel', ads: true, re: /analytics\.tiktok\.com|ttq\.load\(/i },
  linkedin_insight: { label: 'LinkedIn Insight Tag', ads: true, re: /snap\.licdn\.com|_linkedin_partner_id/i },
  pinterest_tag: { label: 'Pinterest Tag', ads: true, re: /s\.pinimg\.com\/ct\/core\.js|pintrk\(\s*['"]load/i },
  snap_pixel: { label: 'Snap Pixel', ads: true, re: /sc-static\.net\/scevent\.min\.js|snaptr\(\s*['"]init/i },
  reddit_pixel: { label: 'Reddit Pixel', ads: true, re: /redditstatic\.com\/ads\/pixel\.js|rdt\(\s*['"]init/i },
  x_pixel: { label: 'X Pixel', ads: true, re: /static\.ads-twitter\.com|twq\(\s*['"](?:init|config)/i },
  microsoft_uet: { label: 'Microsoft Ads UET tag', ads: true, re: /bat\.bing\.com\/bat\.js|uetq/i },
  google_analytics: { label: 'Google Analytics', re: /gtag\/js\?id=G-|googletagmanager\.com\/gtag\/js\?id=G-|google-analytics\.com\/analytics\.js/i },
  google_tag_manager: { label: 'Google Tag Manager', re: /googletagmanager\.com\/gtm\.js|['"]GTM-[A-Z0-9]{4,}['"]/i },
  shopify: { label: 'Shopify', re: /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i },
  woocommerce: { label: 'WooCommerce', re: /woocommerce/i },
  bigcommerce: { label: 'BigCommerce', re: /cdn\d*\.bigcommerce\.com/i },
  wordpress: { label: 'WordPress', re: /\/wp-content\/|\/wp-includes\//i },
  webflow: { label: 'Webflow', re: /webflow\.(?:js|com)|data-wf-site/i },
  wix: { label: 'Wix', re: /static\.wixstatic\.com|wix-bolt|_wixCssImports/i },
  squarespace: { label: 'Squarespace', re: /static1\.squarespace\.com|squarespace\.com\/universal/i },
  hubspot: { label: 'HubSpot', re: /js\.hs-scripts\.com|js\.hsforms\.net|hs-analytics/i },
  klaviyo: { label: 'Klaviyo', re: /static\.klaviyo\.com|klaviyo\.js/i },
  intercom: { label: 'Intercom', re: /widget\.intercom\.io|intercomSettings/i },
  stripe: { label: 'Stripe', re: /js\.stripe\.com/i },
  mailchimp: { label: 'Mailchimp', re: /chimpstatic\.com|list-manage\.com/i },
  app_store: { label: 'an App Store app', re: /apps\.apple\.com\/[a-z/-]*app\/[^"'\s]*id\d{6,}/i },
  google_play: { label: 'a Google Play app', re: /play\.google\.com\/store\/apps\/details\?id=/i },
});
export const TECH_NAMES = Object.freeze(Object.keys(TECH_SIGNATURES));
const TECH_ALIAS = { facebook_pixel: 'meta_pixel', fb_pixel: 'meta_pixel', meta: 'meta_pixel', pixel: 'meta_pixel', tiktok: 'tiktok_pixel', google: 'google_ads', adwords: 'google_ads', linkedin: 'linkedin_insight', pinterest: 'pinterest_tag', snapchat: 'snap_pixel', snap: 'snap_pixel', reddit: 'reddit_pixel', twitter: 'x_pixel', x: 'x_pixel', bing: 'microsoft_uet', microsoft: 'microsoft_uet', ga4: 'google_analytics', gtm: 'google_tag_manager', ios: 'app_store', android: 'google_play', woo: 'woocommerce' };
/** `uses` as written → known tag ids, or a refusal naming the list. */
export function readUses(v) {
  const raw = (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(/[,;]+/) : []).map((x) => str(x).trim().toLowerCase().replace(/[\s-]+/g, '_')).filter(Boolean);
  const out = [];
  for (const r of raw) { const id = TECH_SIGNATURES[r] ? r : TECH_ALIAS[r]; if (!id) return refuse(`"${clip(r, 40)}" is not a tag read off a homepage. These are: ${TECH_NAMES.join(', ')}.`, { code: 'unknown_tech' }); if (!out.includes(id)) out.push(id); }
  return { ok: true, uses: out.slice(0, 6) };
}
const metaContent = (html, name) => { const m = str(html).match(new RegExp(`<meta[^>]+(?:name|property)\\s*=\\s*["']${name}["'][^>]*>`, 'i')); const c = m && m[0].match(/content\s*=\s*["']([^"']*)["']/i); return c ? stripTags(c[1]) : ''; };
/** One homepage → the facts a row is judged on. */
export function homepageFacts(html, url) {
  const h = str(html).slice(0, 1_500_000);
  let host = ''; try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch {  }
  const title = stripTags((h.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i) || [])[1] || '');
  const description = metaContent(h, 'description') || metaContent(h, 'og:description');
  const siteName = metaContent(h, 'og:site_name');
  const text = stripTags(h).slice(0, 8000);
  const tech = TECH_NAMES.filter((k) => TECH_SIGNATURES[k].re.test(h));
  return { host, title: clip(title, 140), description: clip(description, 300), siteName: clip(siteName, 80), text, tech, country: countryEvidence({ host, html: h, text }) };
}
const GENERIC_NAME_WORDS = new Set(['the', 'group', 'labs', 'lab', 'app', 'apps', 'mobile', 'media', 'digital', 'agency', 'studio', 'studios', 'global', 'international', 'hq', 'and', 'co', 'inc', 'llc', 'ltd', 'online', 'shop', 'store', 'official', 'brand', 'brands']);
const nameCore = (name) => normName(name).split(' ').filter((t) => t.length >= 2 && !GENERIC_NAME_WORDS.has(t));
/** Does a page (its title, site name, description or opening text) name this company? */
export function pageNamesCompany(facts, name) {
  const sq = SQUASH(name); if (sq.length < 3) return false;
  const hay = SQUASH(`${facts.siteName} ${facts.title} ${facts.description} ${str(facts.text).slice(0, 1500)}`);
  if (hay.includes(sq)) return true;
  const core = nameCore(name); return core.length > 0 && core.join('').length >= 4 && hay.includes(core.join(''));
}
/** Does a host look like this company's own (fernhilllabs.com for "Fernhill Labs")? */
export function hostMatchesName(host, name) {
  const label = siteRoot(host).split('.')[0].replace(/-/g, ''); const sq = SQUASH(name); const core = nameCore(name).join('');
  if (!label || label.length < 3 || sq.length < 3) return false;
  if (label === sq || label.includes(sq) || (sq.includes(label) && label.length >= 5)) return true;
  return core.length >= 4 && (label.includes(core) || (core.includes(label) && label.length >= 5));
}
/** The links a page carries, as hosts that could be a company's own site. */
export function outboundHosts(html) {
  const out = [];
  for (const m of str(html).matchAll(/href\s*=\s*["'](https?:\/\/[^"'#\s]+)["']/gi)) { const h = companyHost(m[1]); if (h && !out.includes(h)) out.push(h); }
  return out;
}
/** Among a page's links, the one that is this company's own site, or ''. */
export function nameMatchedLink(html, name, skip = []) {
  const skipRoots = new Set(skip.map((s) => siteRoot(s)));
  const hit = outboundHosts(html).find((h) => !skipRoots.has(siteRoot(h)) && hostMatchesName(h, name));
  return hit ? siteRoot(hit) : '';
}
/** Domains to try for a company name, most likely first, each to be confirmed by its homepage. */
export function nameGuesses(name, country = '') {
  const toks = normName(name).split(' ').filter(Boolean); const sq = toks.join('');
  if (sq.length < 3 || sq.length > 32 || /^\d+$/.test(sq)) return [];
  const core = toks.filter((t) => !GENERIC_NAME_WORDS.has(t)).join('');
  const cc = { GB: ['co.uk'], AU: ['com.au'], CA: ['ca'], DE: ['de'], FR: ['fr'], NL: ['nl'], IN: ['in'], NZ: ['co.nz'], IE: ['ie'] }[country] || [];
  const list = [`${sq}.com`, ...cc.map((t) => `${sq}.${t}`), ...(toks.length > 1 ? [`${toks.join('-')}.com`] : []), `${sq}.co`, `${sq}.io`, `get${sq}.com`, `${sq}.ai`, ...(core && core !== sq && core.length >= 4 ? [`${core}.com`] : [])];
  return [...new Set(list)].slice(0, QUALITY_LIMITS.guessMax);
}

const JOB_AGGREGATORS = new Set(['jobgether', 'remotive', 'jobot', 'hireright', 'talent', 'careers', 'jobs']);
/** A job posting link → { board, slug, jobId } or null (an aggregator's repost is not the company's own board). */
export function jobBoardOf(url) {
  let u; try { u = new URL(str(url)); } catch { return null; }
  const host = u.hostname.toLowerCase(); const seg = u.pathname.split('/').filter(Boolean);
  const pick = (board, slug, jobId, eu = false) => (slug && !JOB_AGGREGATORS.has(slug.toLowerCase()) && /^[A-Za-z0-9._-]{2,80}$/.test(slug) ? { board, slug, jobId: str(jobId), eu } : null);
  if (/(^|\.)greenhouse\.io$/.test(host)) return seg[0] === 'embed' ? null : pick('greenhouse', seg[0], seg[2], /\.eu\./.test(host));
  if (/(^|\.)lever\.co$/.test(host)) return pick('lever', seg[0], seg[1], /\.eu\./.test(host));
  if (host === 'jobs.ashbyhq.com') return pick('ashby', seg[0], seg[1]);
  if (host === 'apply.workable.com') return pick('workable', seg[0], seg[1] === 'j' ? seg[2] : '');
  return null;
}
/** The public reads that name a board's company: [{ url, as }]. */
export function boardReads(b) {
  if (!b) return [];
  const s = encodeURIComponent(b.slug);
  if (b.board === 'greenhouse') return [{ url: `https://boards-api${b.eu ? '.eu' : ''}.greenhouse.io/v1/boards/${s}`, as: 'gh_board' }, { url: `https://boards-api${b.eu ? '.eu' : ''}.greenhouse.io/v1/boards/${s}/jobs`, as: 'gh_jobs' }];
  if (b.board === 'lever') return [{ url: `https://api${b.eu ? '.eu' : ''}.lever.co/v0/postings/${s}?mode=json&limit=200`, as: 'lever_jobs' }];
  if (b.board === 'ashby') return [{ url: `https://jobs.ashbyhq.com/${s}`, as: 'ashby_page' }, { url: `https://api.ashbyhq.com/posting-api/job-board/${s}`, as: 'ashby_jobs' }];
  if (b.board === 'workable') return [{ url: `https://apply.workable.com/api/v1/widget/accounts/${s}`, as: 'workable_account' }];
  return [];
}
const parseJson = (t) => { try { return JSON.parse(str(t)); } catch { return null; } };
/** One board read → { name, website, about, openJobs } (any of them may be missing). */
export function readBoard(as, body, name = '') {
  const out = {};
  if (as === 'gh_board') { const j = parseJson(body); if (j && j.name) { out.name = str(j.name); const html = str(j.content); out.about = clip(stripTags(html), 600); out.website = nameMatchedLink(html, j.name || name); } }
  else if (as === 'gh_jobs') { const j = parseJson(body); if (j && Array.isArray(j.jobs)) out.openJobs = j.jobs.length; }
  else if (as === 'lever_jobs') { const j = parseJson(body); if (Array.isArray(j)) { out.openJobs = j.length; const d = j.find((x) => x && (x.additionalPlain || x.descriptionPlain)); if (d) out.about = clip(d.additionalPlain || '', 400); } }
  else if (as === 'ashby_page') {
    const w = str(body).match(/"publicWebsite"\s*:\s*"([^"]+)"/); if (w) { const h = companyHost(w[1].replace(/\\\//g, '/')); out.website = h ? siteRoot(h) : ''; }
    const n = str(body).match(/"organization"\s*:\s*\{[^{}]*?"name"\s*:\s*"([^"]{1,80})"/); if (n) out.name = n[1];
  }
  else if (as === 'ashby_jobs') { const j = parseJson(body); if (j && Array.isArray(j.jobs)) out.openJobs = j.jobs.length; }
  else if (as === 'workable_account') { const j = parseJson(body); if (j && j.name) { out.name = str(j.name); out.about = clip(stripTags(j.description), 600); if (Array.isArray(j.jobs)) out.openJobs = j.jobs.length; } }
  return out;
}
/** A YouTube channel page → the website the channel links in its header, or ''. */
export function youtubeChannelSite(html) {
  for (const m of str(html).matchAll(/redirect\?event=channel_(?:header|description)[^"]*?q=([^"&\\]+)/g)) { let u = m[1]; try { u = decodeURIComponent(u); } catch {  } const h = companyHost(u); if (h) return siteRoot(h); }
  for (const m of str(html).matchAll(/"link"\s*:\s*\{\s*"content"\s*:\s*"([^"]+)"/g)) { const h = companyHost(m[1]); if (h) return siteRoot(h); }
  return '';
}
/** An App Store or Google Play listing → the developer's own site (the host its privacy and support links point at most), or ''. */
export const isStoreListing = (url) => /^https?:\/\/(?:apps\.apple\.com\/|itunes\.apple\.com\/|play\.google\.com\/store\/apps\/details)/i.test(str(url));
export function storeListingSite(html) {
  const n = new Map();
  for (const m of str(html).matchAll(/href\s*=\s*["'](https?:\/\/[^"'#\s]+)["']/gi)) { const h = ownSite(m[1]); if (h) n.set(h, (n.get(h) || 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
const LINK_SERVICE = /(^|\.)(adform\.net|doubleclick\.net|googleadservices\.com|app\.link|onelink\.me|adj\.st|adjust\.com|bnc\.lt|sng\.link|page\.link|go2cloud\.org|clickfunnels\.com|hubspotlinks\.com|hs-sites\.com|list-manage\.com|sendgrid\.net|mailchi\.mp|lnk\.to|smarturl\.it|beacons\.ai|stan\.store|hoo\.be|campsite\.bio|koji\.to|taplink\.cc|carrd\.co|gumroad\.com|kajabi\.com|teachable\.com|skool\.com|wixsite\.com|godaddysites\.com|weebly\.com|square\.site|business\.site|wordpress\.com|blogspot\.com)$/i;
const NOT_OWN_SITE = /(^|\.)(clutch\.co|upwork\.com|fiverr\.com|designrush\.com|goodfirms\.co|sortlist\.com|themanifest\.com|agencyspotter\.com|yelp\.com|bbb\.org|yellowpages\.com|wellfound\.com|angel\.co|builtin\.com|zoominfo\.com|apollo\.io|rocketreach\.co|producthunt\.com|forbes\.com|techcrunch\.com|businessinsider\.com|bloomberg\.com|reuters\.com|cnbc\.com|nytimes\.com|wsj\.com|prnewswire\.com|businesswire\.com|globenewswire\.com|einpresswire\.com|dealroom\.co|tracxn\.com|pitchbook\.com|cbinsights\.com|axios\.com|venturebeat\.com|inc\.com|entrepreneur\.com|fastcompany\.com|adweek\.com|digiday\.com|marketingdive\.com|emarketer\.com|hubspot\.com|semrush\.com|similarweb\.com|wikipedia\.org|quora\.com|answers\.com|amazon\.[a-z.]+|walmart\.com|target\.com|appsflyer\.com|sensortower\.com|data\.ai|statista\.com|indeed\.[a-z.]+|ziprecruiter\.com|monster\.com|simplyhired\.com|jobgether\.com|remotive\.com|weworkremotely\.com|news\.ycombinator\.com|ycombinator\.com|startupbase\.io|f6s\.com|eu-startups\.com|tech\.eu|sifted\.eu|siliconangle\.com|geekwire\.com|restaurantbusinessonline\.com|newsroom\.[a-z.]+)$/i;
/** A host that is a company's own site (not a link service, publisher, directory or marketplace) → its site root, or ''. */
export function ownSite(host) {
  const h = companyHost(host);
  if (!h || LINK_SERVICE.test(h) || NOT_OWN_SITE.test(h) || /^(?:web\.app|firebaseapp\.com|vercel\.app|netlify\.app|github\.io|pages\.dev|herokuapp\.com|appspot\.com)$/.test(h)) return '';
  return siteRoot(h);
}

const TYPE_WEIGHT_BUSINESS = { hiring: 15, new_ads_meta: 15, new_ads_linkedin: 15, funding: 10, web: 5 };
/**
 * A company row against the user's ask → { fit 0-100, why:[…], drop: reason|null, verified:{…} }.
 * A filter drops a row only on EVIDENCE against it; no evidence is "not verified", said on the row.
 */
export function scoreFit(row, ctx) {
  const why = [], text = `${row.company} ${row.siteName || ''} ${row.title || ''} ${row.about || ''} ${row.pageText || ''} ${row.signalText || ''}`.toLowerCase();
  const pageRead = !!row.pageRead;
  let fit = 0; const verified = {};
  if (row.website) { fit += 15; why.push('own website found'); }
  if (ctx.industry) {
    const hit = industryVerdict(ctx.industry, text, row.tech || []);
    if (hit) { fit += 35; verified.industry = true; why.push(`reads as ${ctx.industry.label}`); }
    else if (pageRead || row.about) return { fit: 0, why, drop: 'industry', verified };
    else { verified.industry = null; why.push(`${ctx.industry.label} not verified (site not read)`); }
  }
  const terms = (ctx.terms || []).filter((t) => text.includes(t));
  if (terms.length) { fit += Math.min(25, 7 * terms.length); why.push(`mentions ${terms.slice(0, 4).join(', ')}`); }
  if (ctx.audience === 'business') { const w = TYPE_WEIGHT_BUSINESS[row.signalType] || 0; if (w) { fit += w; why.push(row.signalType === 'hiring' ? 'hiring now' : /^new_ads/.test(row.signalType) ? 'running new ads' : row.signalType === 'funding' ? 'just raised money' : 'found on the web'); } }
  if (ctx.country) {
    const c = countryFits(row.countryEvidence, ctx.country);
    if (c === false) return { fit: 0, why, drop: 'country', verified };
    verified.country = c; if (c) { fit += 10; why.push(`in ${ctx.country}`); }
  }
  if (ctx.size) {
    const s = sizeFits(row.size, ctx.size);
    if (s === false) return { fit: 0, why, drop: 'size', verified };
    verified.size = s; if (s) { fit += 10; why.push(`size ${row.size.band}`); }
  }
  if (ctx.uses && ctx.uses.length) {
    const have = ctx.uses.filter((u) => (row.tech || []).includes(u));
    if (have.length < ctx.uses.length) return { fit: 0, why, drop: pageRead ? 'tech' : 'tech_unread', verified };
    fit += 10; why.push(`site carries ${have.map((u) => TECH_SIGNATURES[u].label).join(', ')}`);
  }
  return { fit: Math.max(0, Math.min(100, fit)), why, drop: null, verified };
}
/** Fit first, then the most recent signal. */
export const byFitThenRecent = (a, b) => (b.fit || 0) - (a.fit || 0) || (Date.parse(b.signal?.date || 0) || 0) - (Date.parse(a.signal?.date || 0) || 0);
export const DROP_LABEL = Object.freeze({ no_website: 'no company website could be found', industry: 'its own site does not read as the industry asked for', country: 'its site places it in another country', size: 'its size is outside the range asked for', tech: 'its homepage does not carry the tags asked for', tech_unread: 'its homepage could not be read to check the tags asked for', known: 'already in this workspace\'s leads or do-not-email list', seen: 'returned by an earlier run of this saved search' });

/**
 * The scoring context from one ask: { description, audience?, industry?, size?, country?, uses? }.
 * → { ok, ctx } or { ok:false, error } (an unknown tag in `uses` is refused by name).
 */
export function buildFitContext(input = {}, extra = {}) {
  const u = readUses(input.uses); if (!u.ok) return u;
  return { ok: true, ctx: {
    audience: detectAudience(input.description, input.audience), companiesOnly: input.companiesOnly === true,
    industry: readIndustry(input.industry, input.description), size: readSize(input.size, input.description),
    country: /^[A-Za-z]{2}$/.test(str(input.country).trim()) ? str(input.country).trim().toUpperCase() : '',
    uses: u.uses, terms: descriptionTerms(input.description), limit: Number(input.limit) || 15, ...extra,
  } };
}

/** leads (a lead map) + do-not-email maps → { leads:Set<root>, suppressed:Set<root> }. A suppression key "@domain" blocks the domain. */
export function knownCompanies(leads = {}, ...suppressMaps) {
  const lead = new Set(), sup = new Set();
  const domOf = (e) => { const s = str(e).toLowerCase(); const at = s.lastIndexOf('@'); return at >= 0 ? s.slice(at + 1) : ''; };
  for (const l of Object.values(leads || {})) {
    const d = domOf(l?.email); if (d) lead.add(siteRoot(d));
    const w = companyHost(l?.fields?.website || l?.fields?.domain || ''); if (w) lead.add(siteRoot(w));
  }
  for (const m of suppressMaps) for (const k of Object.keys(m || {})) { const d = k.startsWith('@') ? k.slice(1) : domOf(k); if (d && k.startsWith('@')) sup.add(siteRoot(d)); }
  return { leads: lead, suppressed: sup };
}

export const SAVED_KEY = 'crm.leads.saved.v1';
export const SAVED_KINDS = Object.freeze(['leads', 'companies']);
/** One company → the fingerprint a saved search remembers (a hash: the company itself is not kept). */
export const seenKey = (row) => {
  const k = row.website || row.domain ? `d:${siteRoot(row.website || row.domain)}` : `c:${normName(row.company)}`;
  return createHash('sha256').update(k).digest('hex').slice(0, 20);
};
/** The fingerprint of any returned row: a company by its site or name, a person's post by its author or link. */
export const seenKeyOf = (row) => (row.kind === 'person' ? createHash('sha256').update(`p:${str(row.author || row.signal?.url).toLowerCase()}`).digest('hex').slice(0, 20) : seenKey(row));
const SAVED_ARG_KEYS = ['description', 'keywords', 'competitors', 'signals', 'types', 'country', 'language', 'days', 'limit', 'maxLookups', 'budget', 'audience', 'industry', 'size', 'uses', 'requireSignals'];
/** What a saved search stores of its arguments: only the search's own keys, nothing else the call carried. */
export function savedArgs(input = {}) {
  const out = {};
  for (const k of SAVED_ARG_KEYS) if (input[k] != null && input[k] !== '') out[k] = input[k];
  return JSON.parse(JSON.stringify(out));
}
export function cleanSavedName(v) { return clip(str(v).replace(/[\u0000-\u001f]/g, ' '), QUALITY_LIMITS.savedNameMax); }
/** The stored row → what a caller sees (no fingerprints). */
export const savedView = (s) => ({ id: s.id, name: s.name, kind: s.kind, args: s.args, createdAt: new Date(s.createdAt).toISOString(), lastRunAt: s.lastRunAt ? new Date(s.lastRunAt).toISOString() : null, runs: s.runs || 0, companiesSeen: (s.seen || []).length });
/** Find one by id or (case-insensitive) name. */
export function findSaved(list, ref) {
  const r = str(ref).trim(); if (!r) return null;
  return (list || []).find((s) => s.id === r) || (list || []).find((s) => s.name.toLowerCase() === r.toLowerCase()) || null;
}
/** Add fingerprints, newest last, capped. */
export function withSeen(saved, keys) {
  const set = new Set(saved.seen || []); const seen = [...(saved.seen || [])];
  for (const k of keys) if (!set.has(k)) { set.add(k); seen.push(k); }
  return { ...saved, seen: seen.slice(-QUALITY_LIMITS.seenMax) };
}

const POST_TYPES = /^posts_/;
/** Which rows to spend page reads on first: company signals, then the ones whose own words match, then recency. */
export function enrichOrder(rows, terms = []) {
  const pre = (l) => (POST_TYPES.test(l.signal?.type) ? 0 : 50) + (l.domain ? 10 : 0) + terms.filter((t) => `${l.company} ${l.signal?.text}`.toLowerCase().includes(t)).length * 5;
  return [...rows].sort((a, b) => pre(b) - pre(a) || (Date.parse(b.signal?.date || 0) || 0) - (Date.parse(a.signal?.date || 0) || 0));
}
/**
 * ctx: { audience, companiesOnly, industry, size, country, uses, terms, known:{leads,suppressed}, exclude:Set<seenKey>, limit }
 * rows: merged leads after enrichment (website, websiteBasis, pageRead, title, siteName, about, tech, countryEvidence, size).
 */
export function judgeRows(rows, ctx) {
  const companies = [], people = [], dropped = {};
  const drop = (reason, l) => { const d = dropped[reason] || (dropped[reason] = { count: 0, examples: [] }); d.count++; if (d.examples.length < 4) d.examples.push(clip(l.company || l.author || l.signal?.url, 60)); };
  const split = ctx.audience === 'business' || ctx.companiesOnly;
  const byRoot = new Map();
  for (const l of rows) {
    const isPost = POST_TYPES.test(l.signal?.type);
    if (!l.website && isPost) {
      if (ctx.companiesOnly) { drop('no_website', l); continue; }
      const p = { ...l, kind: 'person' };
      if (ctx.exclude && ctx.exclude.has(seenKeyOf(p))) { drop('seen', l); continue; }
      (split ? people : companies).push(p); continue;
    }
    if (!l.website && split) { drop('no_website', l); continue; }
    const row = { ...l, kind: 'company', domain: l.website || '', signalType: l.signal?.type, signalText: POST_TYPES.test(l.signal?.type) ? '' : l.signal?.text };
    if (!row.company && !row.domain) row.company = clip(str(l.signal?.text).split(/\s[-|–—]\s|:\s/)[0], 60) || str(l.signal?.url);
    const f = scoreFit(row, ctx);
    if (f.drop) { drop(f.drop, l); continue; }
    const root = row.domain ? siteRoot(row.domain) : '';
    if (root && ctx.known) { row.inLeads = ctx.known.leads.has(root) || undefined; row.suppressed = ctx.known.suppressed.has(root) || undefined; }
    if (ctx.exclude && (row.inLeads || row.suppressed)) { drop('known', l); continue; }
    if (ctx.exclude && ctx.exclude.has(seenKey(row))) { drop('seen', l); continue; }
    Object.assign(row, { fit: f.fit, fitWhy: f.why, verified: f.verified, industries: industriesOf(`${row.title || ''} ${row.about || ''} ${row.pageText || ''}`) }); delete row.pageText;
    if (root && byRoot.has(root)) { const prev = byRoot.get(root); if ((prev.also || []).length < 4) (prev.also = prev.also || []).push({ type: row.signal.type, source: row.signal.source, url: row.signal.url, date: row.signal.date, why: row.signal.why }); prev.fit = Math.max(prev.fit, row.fit); continue; }
    if (root) byRoot.set(root, row);
    companies.push(row);
  }
  companies.sort(byFitThenRecent);
  people.sort((a, b) => (Date.parse(b.signal?.date || 0) || 0) - (Date.parse(a.signal?.date || 0) || 0));
  const limit = ctx.limit || 15;
  const shown = companies.slice(0, limit).map((l, i) => ({ ...l, id: `L${i + 1}` }));
  const shownPeople = people.slice(0, Math.min(QUALITY_LIMITS.peopleMax, limit)).map((l, i) => ({ ...l, id: `P${i + 1}` }));
  return { companies: shown, people: shownPeople, found: companies.length, peopleFound: people.length, dropped };
}
/** The compact company row an agent reads. */
export const compactCompany = (l) => ({ id: l.id, company: l.company || l.siteName || l.domain, ...(l.domain ? { domain: l.domain } : {}), ...(l.websiteBasis ? { websiteFrom: l.websiteBasis } : {}),
  ...(l.countryEvidence ? { country: l.countryEvidence.countries.join('/'), countryFrom: l.countryEvidence.basis } : {}),
  ...(l.size ? { size: l.size.band, sizeFrom: l.size.basis } : {}), ...(l.industries && l.industries.length ? { industry: l.industries.map((k) => INDUSTRIES[k].label) } : {}),
  ...(l.about || l.description ? { about: clip(l.about || l.description, 160) } : {}),
  ...(l.tech && l.tech.length ? { tags: l.tech.map((k) => TECH_SIGNATURES[k].label) } : {}),
  fit: l.fit, fitWhy: (l.fitWhy || []).join('; '),
  signal: { type: l.signal.type, source: l.signal.source, url: l.signal.url, date: l.signal.date ? str(l.signal.date).slice(0, 10) : null, text: clip(l.signal.text, 120), why: l.signal.why },
  ...(l.also && l.also.length ? { moreSignals: l.also.map((a) => `${a.type}${a.date ? ` ${str(a.date).slice(0, 10)}` : ''}`) } : {}),
  ...(l.inLeads ? { inLeads: true } : {}), ...(l.suppressed ? { doNotEmail: true } : {}) });
export const compactPerson = (l) => ({ id: l.id, ...(l.author ? { author: l.author } : {}), ...(l.company ? { name: l.company } : {}),
  signal: { type: l.signal.type, source: l.signal.source, url: l.signal.url, date: l.signal.date ? str(l.signal.date).slice(0, 10) : null, text: clip(l.signal.text, 140), why: l.signal.why } });
export const companyLine = (l) => `[${l.id}] ${l.company || l.siteName || l.domain}${l.domain ? ` (${l.domain})` : ' (no website)'} · fit ${l.fit}${l.countryEvidence ? ` · ${l.countryEvidence.countries.join('/')}` : ''}${l.size ? ` · ${l.size.band} staff` : ''}${l.tech && l.tech.some((k) => TECH_SIGNATURES[k].ads) ? ` · ads tags: ${l.tech.filter((k) => TECH_SIGNATURES[k].ads).map((k) => TECH_SIGNATURES[k].label).join(', ')}` : ''}${l.inLeads ? ' · ALREADY IN YOUR LEADS' : ''}${l.suppressed ? ' · ON YOUR DO-NOT-EMAIL LIST' : ''} · ${l.signal.source}${l.signal.date ? ` ${str(l.signal.date).slice(0, 10)}` : ''}: ${l.signal.why}. ${l.signal.url}${l.also && l.also.length ? ` (+${l.also.length} more)` : ''}`;
export const personLine = (l) => `[${l.id}] ${l.author || l.company || '(unnamed)'} · ${l.signal.source}${l.signal.date ? ` ${str(l.signal.date).slice(0, 10)}` : ''}: "${clip(l.signal.text, 110)}" ${l.signal.url}`;
export const droppedLine = (dropped) => Object.entries(dropped || {}).map(([k, d]) => `${d.count} ${DROP_LABEL[k] || k}${d.examples.length ? ` (${d.examples.join(', ')})` : ''}`).join('; ');
