
const STARTERS = new Set(['we', 'i', 'our', 'my', 'this', 'that', 'the', 'a', 'an', 'it', 'its', 'hi', 'hello', 'hey', 'im', 'me', 'us', 'they', 'just', 'so', 'basically']);
const LINK_WORDS = new Set(['&', 'and', 'of', 'the', 'de', 'la', 'le', 'du', 'y', 'et', 'und', 'n', "'n'"]);

const TONE_WORDS = ['playful', 'premium', 'luxury', 'luxurious', 'minimal', 'minimalist', 'bold', 'warm', 'friendly', 'fun', 'quirky', 'calm',
  'cozy', 'cosy', 'rustic', 'modern', 'classic', 'vintage', 'retro', 'elegant', 'edgy', 'clean', 'natural', 'organic', 'earthy', 'bright',
  'colorful', 'colourful', 'cheeky', 'witty', 'irreverent', 'serious', 'professional', 'approachable', 'honest', 'down-to-earth', 'sophisticated',
  'handmade', 'artisanal', 'sustainable', 'eco-friendly', 'bougie', 'chic', 'sleek', 'techy', 'nerdy', 'wholesome', 'gentle', 'energetic', 'loud',
  'understated', 'refined', 'casual', 'laid-back', 'luxe', 'whimsical', 'cute', 'moody', 'dark', 'soft', 'feminine', 'masculine', 'scientific', 'clinical'];

const PHYSICAL_RE = /\b(hand ?made|handcrafted|candles?|soaps?|coffee|tea|chocolate|bakery|bakes?|cookies?|cakes?|bread|sauces?|snacks?|drinks?|beverages?|beer|wine|spirits|kombucha|jewell?ery|rings?|necklaces?|earrings?|clothing|apparel|t-?shirts?|hoodies?|shoes|sneakers|boots|bags?|backpacks?|wallets?|skin ?care|cosmetics|makeup|serums?|creams?|lotions?|shampoo|fragrances?|perfumes?|furniture|ceramics?|pottery|mugs?|plates?|bowls?|prints?|posters?|stickers?|toys?|games|plush|supplements?|vitamins?|protein|pet food|treats|plants?|flowers?|seeds?|tools?|gadgets?|devices?|bikes?|bottles?|cups?|blankets?|pillows?|bedding|rugs?|lamps?|glasses|sunglasses|watches|socks|hats?|caps?|swimwear|lingerie|yoga mats?|gear|equipment|kits?|boxes|subscription box|merch|products? (?:we|i) (?:make|sell|ship))\b/i;
const NON_PHYSICAL_RE = /\b(app|apps|software|saas|platform|api|plugin|extension|agency|consult(?:ing|ancy|ant)|coach(?:ing)?|course|courses|tutoring|therapy|therapist|clinic|law firm|lawyer|attorney|accounting|accountant|insurance|bank|banking|fintech|crypto|marketplace|newsletter|podcast|community|freelance|photographer|videographer|design studio|studio services|services|salon|spa|gym|fitness classes|personal training|real estate|realtor|recruit(?:ing|ment)|events?|wedding planner|travel agency|tours?|restaurant|cafe|café|bar)\b/i;

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const tidyName = (s) => String(s || '').replace(/^["“'‘«]+|["”'’»]+$/g, '').replace(/[\s,.;:!?–—-]+$/g, '').replace(/\s+/g, ' ').trim();

function plausibleName(s) {
  let n = tidyName(s);
  for (let i = 0; i < 3; i++) n = n.replace(/\s+(?:&|and|of|the|de|la|le|n')$/i, '').trim();
  if (!n || n.length < 2 || n.length > 48) return '';
  const words = n.split(' ');
  if (words.length > 6) return '';
  if (STARTERS.has(words[0].toLowerCase().replace(/[^a-z]/g, ''))) return '';
  if (!/[\p{L}\p{N}]/u.test(n)) return '';
  return n;
}

export function guessBrandName(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const q = t.match(/["“«]([^"”»]{2,48})["”»]/);
  if (q && /^[\p{Lu}\p{N}]/u.test(q[1].trim())) { const n = plausibleName(q[1]); if (n) return n; }
  const said = t.match(/\b(?:called|named|brand(?: name)? is|company(?: name)? is|business(?: name)? is|shop(?: name)? is|store(?: name)? is|label is|i run|we run|i own|we own|i founded|we founded|founder of|owner of)\s+([\p{Lu}\p{N}][\p{L}\p{N}&'’.+-]*(?:\s+(?:&|and|of|the|de|[\p{Lu}\p{N}][\p{L}\p{N}&'’.+-]*)){0,4})/u);
  if (said) { const n = plausibleName(said[1]); if (n) return n; }
  const lead = t.match(/^([\p{Lu}\p{N}][\p{L}\p{N}&'’.+-]*(?:\s+(?:&|and|of|the|de|n'|[\p{Lu}\p{N}][\p{L}\p{N}&'’.+-]*)){0,4})\s*(?:\bis\b|\bare\b|\bmakes?\b|\bsells?\b|\boffers?\b|\bhelps?\b|\bbuilds?\b|\bcreates?\b|\bbrews?\b|\bbakes?\b|\bdesigns?\b|[,:–—(-])/u);
  if (lead) { const n = plausibleName(lead[1]); if (n && !LINK_WORDS.has(n.toLowerCase())) return n; }
  const weAre = t.match(/\b(?:we(?:'re|’re| are)|i(?:'m|’m| am)|this is)\s+([\p{Lu}][\p{L}\p{N}&'’.+-]*(?:\s+(?:&|and|of|the|[\p{Lu}\p{N}][\p{L}\p{N}&'’.+-]*)){0,4})/u);
  if (weAre) { const n = plausibleName(weAre[1]); if (n) return n; }
  return '';
}

export function nameFromDomain(domain, siteTitle = '') {
  const title = String(siteTitle || '').split(/\s[|–—·:-]\s|\s\|\s/)[0].trim();
  if (title && title.length <= 48 && !/^(home|homepage|welcome|index|shop|store)$/i.test(title)) return title;
  const host = String(domain || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  if (!host) return '';
  const parts = host.split('.').filter(Boolean);
  const sld = parts.length >= 3 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : (parts.length >= 2 ? parts[parts.length - 2] : parts[0]);
  const label = (parts.length >= 3 && ['shop', 'store', 'app', 'get', 'try', 'go'].includes(parts[0]) && parts[1] !== sld) ? parts[1] : sld;
  return String(label || '').split(/[-_]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function firstSentences(text, max = 320) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const parts = t.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [t];
  let out = '';
  for (const p of parts) { if ((out + p).length > max && out) break; out += p; if (out.length >= max * 0.6) break; }
  return clip(out, max);
}

function phraseAfter(text, re, max = 140) {
  const m = String(text || '').match(re);
  return m ? clip(String(m[1]).replace(/[.;!?].*$/, ''), max) : '';
}

function toneWordsIn(text) {
  const low = ' ' + String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ') + ' ';
  const seen = [];
  for (const w of TONE_WORDS) if (low.includes(' ' + w + ' ') && !seen.includes(w)) seen.push(w);
  return seen.slice(0, 6);
}

export function physicalGuess(text) {
  const t = String(text || '');
  const phys = PHYSICAL_RE.test(t), non = NON_PHYSICAL_RE.test(t);
  return phys && !(non && !/\b(sell|ship|make|bake|brew|craft)\w*\b/i.test(t));
}

/**
 * The profile we build when the model cannot run. `kind` is the door: 'describe' | 'website' | 'social'.
 * input: { description, domain, siteText, siteTitle, siteColors, siteFonts, handle, platform, displayName, bio, socials }
 * Returns a profile with every BRAND_SCHEMA key present.
 */
export function fallbackBrandProfile(kind, input = {}) {
  const k = kind === 'social' || kind === 'website' ? kind : 'describe';
  const description = String(input.description || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
  const bio = String(input.bio || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  const siteText = String(input.siteText || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
  const words = k === 'describe' ? description : k === 'social' ? bio : siteText;
  let name = '';
  if (k === 'describe') name = guessBrandName(description);
  else if (k === 'social') name = tidyName(input.displayName) || (input.handle ? String(input.handle).replace(/^@/, '') : '');
  else name = nameFromDomain(input.domain, input.siteTitle);
  if (!name && k !== 'describe' && words) name = guessBrandName(words);
  const summary = k === 'describe' ? firstSentences(description, 320) : firstSentences(words, 320);
  const tones = toneWordsIn(words);
  const sells = phraseAfter(words, /\b(?:we|i)\s+(?:sell|make|offer|bake|brew|craft|design|build|create|ship)\s+([^.!?]{3,140})/i)
    || phraseAfter(words, /\b(?:sells?|makes?|offers?|bakes?|brews?|crafts?|designs?|builds?|creates?)\s+([^.!?]{3,140})/i);
  const audience = phraseAfter(words, /\b(?:for|helping|helps|serving|serves)\s+((?:busy |young |new |small |local |modern |everyday )?[^.!?,]{3,100})/i, 100);
  const physical = physicalGuess(`${words} ${sells}`);
  const palette = (Array.isArray(input.siteColors) ? input.siteColors : []).filter((c) => /^#[0-9a-f]{6}$/i.test(String(c))).slice(0, 5);
  const fonts = (Array.isArray(input.siteFonts) ? input.siteFonts : []).map((f) => String(f).trim()).filter(Boolean).slice(0, 3);
  return {
    name: name || 'My brand',
    summary,
    category: '',
    audience,
    sells,
    positioning: '',
    voice: tones.length ? tones.join(', ') : '',
    style: '',
    goal: '',
    physical_product: physical,
    productNames: [],
    palette,
    customerVoice: [],
    fonts,
    photographyStyle: '',
    pronounce: '',
    values: [],
    aesthetics: tones,
    colorRoles: '',
    domain: String(input.domain || ''),
    ...(Array.isArray(input.socials) && input.socials.length ? { socials: input.socials } : {}),
  };
}

export function fallbackReason(e, { noModel = '' } = {}) {
  if (noModel) return noModel;
  const s = Number(e?.status) || 0, m = String(e?.message || '') + ' ' + String(e?.name || '');
  if (s === 402) return 'payment_required';
  if (e?.code === 'PLAN_UNPARSEABLE') return 'unparseable';
  if (/no text provider/i.test(m)) return 'unconfigured';
  if (/timed? ?out|timeout|ETIMEDOUT|APIConnectionTimeout/i.test(m) || s === 504) return 'timeout';
  if (/refus|could not draft/i.test(m)) return 'refusal';
  if (/max_tokens|longer draft|truncat/i.test(m)) return 'truncated';
  if (e instanceof SyntaxError || /JSON|Unexpected token|parse/i.test(m)) return 'unparseable';
  if (s === 429 || /rate.?limit|overloaded|529/i.test(m)) return 'rate_limited';
  if (s >= 500) return 'upstream_' + s;
  return 'error';
}

const REPAIR_FIELDS = ['name', 'summary', 'category', 'audience', 'sells', 'positioning', 'voice', 'style', 'goal', 'physical_product', 'productNames',
  'palette', 'customerVoice', 'fonts', 'photographyStyle', 'pronounce', 'values', 'aesthetics', 'colorRoles', 'voiceGuide'];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const blank = (v) => v == null || v === '' || (Array.isArray(v) && !v.length) || v === false;
export function repairPatch(stored = {}, provisional = {}, drafted = {}) {
  const patch = {}, kept = [];
  for (const f of REPAIR_FIELDS) {
    if (!(f in drafted) || (blank(drafted[f]) && typeof drafted[f] !== 'boolean')) continue;
    const cur = stored ? stored[f] : undefined;
    if (blank(cur) || same(cur, provisional[f])) { if (!same(cur, drafted[f])) patch[f] = drafted[f]; }
    else kept.push(f);
  }
  return { patch, kept };
}
