const flatQ = (t) => String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function pageIsQuery(pageName, query) {
  const q = flatQ(query), n = flatQ(pageName);
  if (!q || !n) return false;
  return ` ${n} `.includes(` ${q} `) || n.replace(/ /g, '').includes(q.replace(/ /g, ''));
}

const LEAD = 300;
export function adSaysQuery(ad, query) {
  const q = flatQ(query); if (!q) return 0;
  const s = (ad && ad.snapshot) || {}, body = (b) => (typeof b === 'string' ? b : b && b.text) || '';
  const lead = ' ' + flatQ([ad?.page_name, s.title, s.caption, s.link_description, s.link_url, body(s.body).slice(0, LEAD), ...(Array.isArray(s.cards) ? s.cards.slice(0, 3).flatMap((c) => [c?.title, body(c?.body).slice(0, LEAD)]) : [])].filter(Boolean).join(' ')) + ' ';
  const hay = ' ' + flatQ([body(s.body), s.title, s.caption, s.link_description, s.link_url, ad?.page_name, ...(Array.isArray(s.cards) ? s.cards.slice(0, 10).flatMap((c) => [body(c?.body), c?.title, c?.link_url]) : [])].filter(Boolean).join(' ')) + ' ';
  const words = [...new Set(q.split(' '))], stem = (w) => (w.length > 4 ? w.replace(/(es|s)$/, '') : w), together = (t) => t.includes(` ${q} `) || t.includes(` ${q}s `);
  if (together(lead)) return 5;
  if (words.every((w) => lead.includes(` ${stem(w)}`))) return 4;
  if (together(hay)) return 3;
  const has = words.filter((w) => hay.includes(` ${stem(w)}`)).length;
  return has === words.length ? 2 : has / words.length;
}
export function orderKeywordAds(raw, query) {
  const rows = Array.isArray(raw) ? raw : [];
  if (!flatQ(query)) return { ordered: rows, otherCount: 0 };
  const mine = [], other = [];
  for (const x of rows) (pageIsQuery(x && x.page_name, query) ? mine : other).push(x);
  const says = new Map(other.map((x) => [x, adSaysQuery(x, query) + (typeof x?.languageFit === 'number' ? (x.languageFit + 1) * 1.25 : 0)])); other.sort((a, b) => says.get(b) - says.get(a));
  return { ordered: [...mine, ...other.map((x) => ({ ...x, __other: true }))], otherCount: other.length };
}

export function foldSameAds(rows) {
  const seen = new Map(), out = [];
  for (const x of Array.isArray(rows) ? rows : []) {
    const s = (x && x.snapshot) || {}, text = flatQ(typeof s.body === 'string' ? s.body : s.body && s.body.text), key = text.length >= 60 ? 't|' + text.slice(0, 160) : `p|${flatQ(x?.page_name)}|${flatQ(s.title)}|${text}`;
    if (!text && !s.title) { out.push(x); continue; }
    const at = seen.get(key); if (at === undefined) { seen.set(key, out.length); out.push(x); } else out[at] = { ...out[at], __versions: (out[at].__versions || 1) + 1 };
  }
  return out;
}

export function pictureRows(items, max = 3) {
  const out = [];
  (Array.isArray(items) ? items : []).forEach((x, i) => {
    const u = x && (x.thumb || x.image || x.cover || x.media);
    if (typeof u === 'string' && /^https?:\/\//.test(u) && !/\.(mp4|webm|mov)([?#]|$)/i.test(u) && out.length < max) out.push({ i, url: u, caption: `Picture below = ad ${i + 1} in the list${(x.page_name || x.advertiser || x.author) ? ` (advertiser: ${x.page_name || x.advertiser || x.author})` : ''}` });
  });
  return out;
}
