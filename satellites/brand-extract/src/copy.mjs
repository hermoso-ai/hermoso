
import { htmlToText, metaContent } from './html.mjs';
import { fetchText } from './fetch.mjs';

const KEY_PAGE = /about|product|how[-\s]?it[-\s]?works|pricing|plans|coverage|what[-\s]?we|features|solutions|services|our[-\s]?story/i;

/** { title, description, ogTitle, ogDescription, keywords, text } from one page. */
export function pageCopy(html) {
  const h = String(html || '');
  return {
    title: htmlToText((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').slice(0, 200),
    description: metaContent(h, 'description').slice(0, 500),
    ogTitle: metaContent(h, 'og:title').slice(0, 200),
    ogDescription: metaContent(h, 'og:description').slice(0, 500),
    keywords: metaContent(h, 'keywords').slice(0, 300),
    text: htmlToText(h).slice(0, 6000),
  };
}

/** Up to `max` same-origin links that look like about / product / pricing pages. */
export function keyPageLinks(html, pageUrl, max = 2) {
  const base = new URL(pageUrl);
  const picks = [], seen = new Set([base.href]);
  for (const m of String(html || '').matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!KEY_PAGE.test(m[1] + ' ' + htmlToText(m[2]))) continue;
    let abs; try { abs = new URL(m[1], base).href; } catch { continue; }
    if (abs.startsWith(base.origin) && !seen.has(abs)) { seen.add(abs); picks.push(abs); }
    if (picks.length >= max) break;
  }
  return picks;
}

/**
 * The text a drafting model reads: title, metas and homepage text, then the key linked pages. At most `maxChars`.
 * → { combined, pages: [{ url, text }] }
 */
export async function brandPagesText(html, pageUrl, { maxChars = 9000, maxPages = 2, ...fetchOpts } = {}) {
  const c = pageCopy(html);
  let combined = [c.title, c.description, c.ogTitle, c.ogDescription].filter(Boolean).join('\n');
  combined += (combined ? '\n' : '') + c.text.slice(0, 4000);
  const links = keyPageLinks(html, pageUrl, maxPages);
  const pages = await Promise.all(links.map(async (u) => {
    const t = htmlToText(await fetchText(u, { ...fetchOpts, timeoutMs: fetchOpts.timeoutMs ?? 6000 })).slice(0, 2500);
    return { url: u, text: t };
  }));
  for (const p of pages) if (p.text) combined += `\n\n[${p.url}]\n${p.text}`;
  return { combined: combined.slice(0, maxChars), pages: pages.filter((p) => p.text) };
}
