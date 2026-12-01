
const HUB_HOSTS = ['linktr.ee', 'linktree.com', 'beacons.ai', 'beacons.page', 'stan.store', 'linkin.bio', 'hoo.be', 'lnk.bio',
  'campsite.bio', 'bio.link', 'tap.bio', 'solo.to', 'msha.ke', 'snipfeed.co', 'komi.io', 'allmylinks.com', 'linkbio.co',
  'withkoji.com', 'koji.to', 'milkshake.app', 'shor.by', 'contactinbio.com', 'lynx.bio', 'later.com'];
const SHORTENER_HOSTS = ['bit.ly', 'bitly.com', 't.co', 'lnkd.in', 'tinyurl.com', 'ow.ly', 'buff.ly', 'rebrand.ly', 'shorturl.at',
  'cutt.ly', 'is.gd', 'tiny.cc', 'rb.gy', 'bl.ink', 'short.io', 'geni.us', 'go.magik.ly', 'trib.al', 'dlvr.it', 'fb.me', 'spoti.fi',
  'apple.co', 'amzn.to', 'a.co', 'shrsl.com', 'howl.me', 'go.shopmy.us', 'rstyle.me', 'liketk.it', 'urlgeni.us', 'tidd.ly', 'sovrn.co'];
const PLATFORM_HOSTS = ['instagram.com', 'tiktok.com', 'facebook.com', 'fb.com', 'youtube.com', 'youtu.be', 'x.com', 'twitter.com',
  'threads.net', 'threads.com', 'pinterest.com', 'pin.it', 'snapchat.com', 'linkedin.com', 'reddit.com', 'twitch.tv', 'discord.gg',
  'discord.com', 'spotify.com', 'music.apple.com', 'podcasts.apple.com', 'apps.apple.com', 'play.google.com', 'amazon.com',
  'amazon.co.uk', 'amazon.ca', 'shopltk.com', 'liketoknow.it', 'shopmy.us', 'patreon.com', 'onlyfans.com', 'substack.com',
  'etsy.com', 'walmart.com', 'target.com', 'whatsapp.com', 'wa.me', 't.me', 'telegram.me', 'bsky.app', 'medium.com', 'cameo.com',
  'google.com', 'goo.gl', 'forms.gle', 'calendly.com', 'venmo.com', 'paypal.me', 'cash.app', 'ko-fi.com', 'buymeacoffee.com',
  'gofundme.com', 'eventbrite.com', 'urldefense.com', 'urldefense.proofpoint.com', 'safelinks.protection.outlook.com'];

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const onList = (host, list) => !!host && list.some(d => host === d || host.endsWith('.' + d));

function decodeProofpointV2(s) {
  return String(s).replace(/_/g, '/').replace(/-([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function unwrapOnce(u) {
  let url; try { url = new URL(u); } catch { return ''; }
  const host = url.hostname.toLowerCase();
  const q = (k) => url.searchParams.get(k) || '';
  if (host === 'urldefense.com' || host === 'urldefense.proofpoint.com') {
    const v3 = /\/v3\/__(.+?)__;/.exec(url.pathname + url.search + url.hash) || /\/v3\/__(.+)__/.exec(u);
    if (v3) return v3[1];
    if (/\/v2\/url/.test(url.pathname) && q('u')) return decodeProofpointV2(q('u'));
    if (/\/v1\/url/.test(url.pathname) && q('u')) return safeDecode(q('u'));
    return '';
  }
  if (host.endsWith('safelinks.protection.outlook.com')) return q('url');
  if (['l.instagram.com', 'l.facebook.com', 'lm.facebook.com', 'l.messenger.com', 'l.threads.net', 'l.threads.com'].includes(host)) return q('u');
  if ((host === 'www.google.com' || host === 'google.com') && url.pathname === '/url') return q('q') || q('url');
  if ((host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') && url.pathname === '/redirect') return q('q');
  return '';
}

function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) { if (/^[\w-]+(\.[\w-]+)+(\/|$|\?)/.test(s)) s = 'https://' + s; else return ''; }
  if (!/^https?:\/\//i.test(s)) return '';
  try { return new URL(s).href; } catch { return ''; }
}

export function classifyHost(host) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  if (!h) return 'none';
  if (onList(h, HUB_HOSTS)) return 'hub';
  if (onList(h, SHORTENER_HOSTS)) return 'shortener';
  if (onList(h, PLATFORM_HOSTS)) return 'platform';
  return 'site';
}

export function unwrapBioLink(raw) {
  let url = normalizeUrl(raw); let wrapped = 0;
  for (let i = 0; url && i < 5; i++) {
    const inner = normalizeUrl(unwrapOnce(url));
    if (!inner) break;
    url = inner; wrapped++;
  }
  if (!url) return { url: '', host: '', kind: 'none', wrapped };
  const host = hostOf(url);
  return { url, host, kind: classifyHost(host), wrapped };
}

export function looksSponsored(u) {
  let url; try { url = new URL(u); } catch { return false; }
  const keys = [...url.searchParams.keys()].map(k => k.toLowerCase());
  return keys.some(k => k === 'utm_campaign' || k === 'ref' || k === 'refid' || k === 'ref_id' || k === 'aff' || k === 'aff_id'
    || k === 'affiliate' || k === 'affid' || k === 'irclickid' || k === 'clickid' || k === 'tag' || k === 'discount' || k === 'code' || k === 'promo' || k === 'sscid');
}

export function creatorTokens({ handle = '', name = '' } = {}) {
  const t = new Set();
  const hl = String(handle).replace(/^@/, '').toLowerCase();
  const hLetters = hl.replace(/[^a-z0-9]/g, '');
  if (hLetters.length >= 4) t.add(hLetters);
  for (const part of hl.split(/[._-]+/)) if (part.replace(/[^a-z0-9]/g, '').length >= 5) t.add(part.replace(/[^a-z0-9]/g, ''));
  const words = String(name).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  for (const w of words) if (w.length >= 4) t.add(w);
  const joined = words.join(''); if (joined.length >= 6) t.add(joined);
  return [...t];
}

export function creatorOwnsHost(host, who = {}) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  if (!h || classifyHost(h) !== 'site') return false;
  const labels = h.split('.');
  const twoPart = /^(co|com|net|org|gov|edu|ac)$/.test(labels[labels.length - 2] || '') && labels.length >= 3;
  const main = (twoPart ? labels[labels.length - 3] : labels[labels.length - 2]) || '';
  const m = main.replace(/[^a-z0-9]/g, '');
  if (m.length < 4) return false;
  const toks = creatorTokens(who);
  const hLetters = String(who.handle || '').replace(/^@/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return toks.some(tk => m.includes(tk) || (tk.length >= 5 && tk.includes(m) && m.length >= 5)) || (hLetters.length >= 5 && hLetters.includes(m) && m.length >= 5);
}

export function firstOutboundLink(html, hubHost) {
  const hrefs = [...String(html || '').matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#\s]+)["']/gi)].map(m => m[1].replace(/&amp;/g, '&'));
  for (const href of hrefs) {
    if (!/^https?:\/\//i.test(href)) continue;
    const r = unwrapBioLink(href);
    if (!r.host || r.host === hubHost || r.host.endsWith('.' + hubHost)) continue;
    if (r.kind !== 'site') continue;
    if (/\.(png|jpe?g|gif|webp|svg|css|js|ico|woff2?)(\?|$)/i.test(r.url)) continue;
    return r.url;
  }
  return '';
}

export async function resolveBioLinkDomain(raw, who = {}, deps = {}) {
  const first = unwrapBioLink(raw);
  const base = { domain: '', url: first.url, kind: first.kind, via: 'none', reason: '' };
  if (first.kind === 'none') return { ...base, reason: 'no link' };
  if (first.kind === 'platform') return { ...base, reason: `${first.host} is a social or marketplace page, not a brand site` };
  const accept = (u, via, needOwner) => {
    const r = unwrapBioLink(u);
    if (r.kind !== 'site') return { ...base, url: r.url, kind: r.kind, via, reason: `${via} led to ${r.host || 'nothing'} (${r.kind}), not a site` };
    const owns = creatorOwnsHost(r.host, who);
    if (owns) return { domain: r.host, url: r.url, kind: 'site', via, reason: 'the domain carries the creator’s name' };
    if (needOwner) return { ...base, url: r.url, kind: 'site', via, reason: `${r.host} came through a ${via} and does not carry the creator’s name — likely a sponsor or affiliate link` };
    if (looksSponsored(r.url)) return { ...base, url: r.url, kind: 'site', via, reason: `${r.host} carries a campaign/affiliate marker — someone else’s product` };
    return { domain: r.host, url: r.url, kind: 'site', via, reason: 'a direct site link' };
  };
  if (first.kind === 'site') return accept(first.url, first.wrapped ? 'unwrapped' : 'direct', false);
  if (first.kind === 'shortener') {
    let loc = '';
    try { loc = deps.followRedirect ? String(await deps.followRedirect(first.url) || '') : ''; } catch { loc = ''; }
    if (!loc) return { ...base, via: 'shortener', reason: 'the short link did not resolve' };
    try { loc = new URL(loc, first.url).href; } catch { return { ...base, via: 'shortener', reason: 'the short link redirected somewhere unreadable' }; }
    return accept(loc, 'shortener', true);
  }
  let html = '';
  try { html = deps.fetchPage ? String(await deps.fetchPage(first.url) || '') : ''; } catch { html = ''; }
  if (!html) return { ...base, via: 'hub', reason: 'the link-in-bio page could not be read' };
  const out = firstOutboundLink(html, first.host);
  if (!out) return { ...base, via: 'hub', reason: 'the link-in-bio page has no outbound site link' };
  return accept(out, 'hub', true);
}

export function creatorDomainAllowed(domain, who = {}, bio = '') {
  const h = String(domain || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!h || classifyHost(h) !== 'site') return false;
  if (creatorOwnsHost(h, who)) return true;
  return String(bio || '').toLowerCase().includes(h);
}
