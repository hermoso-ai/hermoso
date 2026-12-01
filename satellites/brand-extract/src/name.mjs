
const decode = (t) => String(t || '')
  .replace(/&amp;/g, '&').replace(/&#0?39;|&apos;|&#x27;|&rsquo;|&#8217;/gi, "'").replace(/&quot;/g, '"').replace(/&nbsp;|&#160;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(+n); } catch { return ''; } })
  .replace(/\s+/g, ' ').trim();
const letters = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const SEP = /\s+[|–—\-·:•»]\s+|\s*[|•»]\s*/;
const GENERIC = /^(home|homepage|home page|welcome|official site|official website|shop|shop now|shop all|shop online|buy now|store|online store|index|main|sale|new arrivals|products|all products|collections)$/i;
const wordCount = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
/** Reads as a name, not a sentence or a tagline. */
export function nameLike(s) {
  const t = String(s || '').trim();
  return !!t && t.length <= 60 && !/,/.test(t) && wordCount(t) <= 5 && !GENERIC.test(t);
}
/** The host's first label: "www.northwindcoffee.com" → "northwindcoffee". */
export function hostLabel(host) { return String(host || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\d?\./, '').split(/[/:?#]/)[0].split('.')[0] || ''; }
/** Does this candidate name the site at this host? Letters only, either way round ("Northwind Coffee" ↔ northwindcoffee, "Brightleaf" ↔ brightleaf). */
export function matchesHost(name, host) {
  const a = letters(name), h = letters(hostLabel(host));
  if (!a || !h || a.length < 3 || h.length < 3) return false;
  return a === h || (h.includes(a) && a.length >= 4) || (a.includes(h) && h.length >= 4);
}
const meta = (html, prop) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const m = String(html || '').match(re); const c = m && (m[0].match(/content=["']([^"']*)["']/i) || [])[1];
  return c ? decode(c) : '';
};
function jsonLdNames(html) {
  const out = [];
  for (const block of (String(html || '').match(/<script[^>]+application\/ld\+json[^>]*>[\s\S]*?<\/script>/gi) || []).slice(0, 6)) {
    const body = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    let j; try { j = JSON.parse(body); } catch { continue; }
    const walk = (o, d = 0) => {
      if (!o || d > 4) return;
      if (Array.isArray(o)) { o.forEach((x) => walk(x, d + 1)); return; }
      if (typeof o !== 'object') return;
      const ty = [].concat(o['@type'] || []).map(String);
      if (ty.some((x) => /^(Organization|Corporation|OnlineStore|Store|Brand|WebSite|LocalBusiness)$/i.test(x)) && typeof o.name === 'string') out.push(decode(o.name));
      if (o['@graph']) walk(o['@graph'], d + 1);
    };
    walk(j);
  }
  return out;
}
/** The alt text of the logo in the page's header ("Northwind Coffee logo" → "Northwind Coffee"). */
export function logoAltName(html) {
  for (const tag of (String(html || '').match(/<img[^>]+>/gi) || []).slice(0, 80)) {
    if (!/logo/i.test(tag)) continue;
    const alt = decode((tag.match(/\balt=["']([^"']*)["']/i) || [])[1] || '');
    const name = alt.replace(/\b(the\s+)?(official\s+)?(logo|logotype|wordmark|home ?page|home|link to|go to|return to|back to|icon)\b/gi, ' ').replace(/[\s\-|:]+$/g, '').replace(/^[\s\-|:]+/g, '').replace(/\s+/g, ' ').trim().replace(/^(the|a)\s+/i, '');
    if (nameLike(name)) return name;
  }
  return '';
}
/**
 * The brand's name from its homepage html and host. `html` may be '' (the site could not be read): the host's label then.
 */
export function siteNameFrom(html, host) {
  const h = String(html || '');
  const fromHost = () => { const l = hostLabel(host); return l ? l[0].toUpperCase() + l.slice(1) : ''; };
  if (!h) return fromHost().slice(0, 80);
  for (const c of [meta(h, 'og:site_name'), meta(h, 'application-name'), meta(h, 'apple-mobile-web-app-title'), ...jsonLdNames(h)]) {
    const t = c.split(SEP)[0].trim();
    if (nameLike(t)) return t.slice(0, 80);
  }
  const title = decode((h.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '');
  const segs = title.split(SEP).map((x) => x.trim()).filter(Boolean);
  const hit = segs.find((x) => nameLike(x) && matchesHost(x, host));
  if (hit) return hit.slice(0, 80);
  const alt = logoAltName(h);
  if (alt) return alt.slice(0, 80);
  if (segs.length === 1 && nameLike(segs[0])) return segs[0].slice(0, 80);
  if (segs.length > 1) { const named = segs.filter(nameLike).sort((a, b) => wordCount(a) - wordCount(b) || a.length - b.length); if (named.length) return named[0].slice(0, 80); }
  return fromHost().slice(0, 80);
}
