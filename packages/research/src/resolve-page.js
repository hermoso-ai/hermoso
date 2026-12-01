
export const CONFIDENT = 80;

const flat = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const domainToken = (d) => {
  const host = String(d || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0];
  const parts = host.split('.');
  return flat(parts.length > 1 ? parts[parts.length - 2] : parts[0]);
};

export function scorePage(page, { name = '', domain = '', instagram = '' } = {}) {
  if (!page) return 0;
  const ig = flat(String(instagram).replace(/^@/, ''));
  const pageIg = flat(page.instagram || '');
  if (ig && pageIg && ig === pageIg) return 100;
  if (page.confirmed === true && !(ig && pageIg)) return 95;
  const pn = flat(page.name);
  const want = flat(name);
  const tok = domainToken(domain);
  let s = 0;
  if (want && pn === want) s = 85;
  else if (tok && pn === tok) s = 82;
  else if (want && (pn.includes(want) || want.includes(pn)) && pn.length > 2) s = 55;
  else if (tok && pn.includes(tok) && tok.length > 2) s = 50;
  if (ig && pageIg && ig !== pageIg) s -= 30;
  const likes = Number(page.likes ?? page.followers ?? 0);
  if (s > 0 && likes > 0) s += Math.min(5, Math.log10(likes));
  return Math.max(0, Math.round(s * 10) / 10);
}

/** Pick the best candidate. Returns { page, score, confident, candidates } — page is null when nothing is confident. */
export function resolvePage(candidates, brand) {
  const scored = (Array.isArray(candidates) ? candidates : [])
    .map((p) => ({ page: p, score: scorePage(p, brand) }))
    .sort((a, b) => b.score - a.score);
  const top = scored[0];
  const confident = !!top && top.score >= CONFIDENT;
  return { page: confident ? top.page : null, score: top ? top.score : 0, confident, candidates: scored.slice(0, 5) };
}

/** Find the Instagram handle a brand's website links to (from its HTML). */
export function instagramFromHtml(html) {
  const m = String(html || '').match(/instagram\.com\/([A-Za-z0-9_.]{2,30})(?=["'/?#\s])/i);
  if (!m) return '';
  const h = m[1].replace(/\.$/, '');
  return /^(p|reel|reels|explore|accounts|stories|tv)$/i.test(h) ? '' : h;
}
