import { notServedPath } from './runtime/constants.mjs';

const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };
const metaTags = (html) => [...String(html).matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
const metaContent = (html, key, val) => { const t = metaTags(html).find((x) => String(attr(x, key) || '').toLowerCase() === val); return t ? attr(t, 'content') : null; };
const textOf = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** One HTML page → findings [{ level: 'error'|'warn'|'info', check, path, why, fix }]. */
export function auditHtml(html, { path = '/index.html', files = {} } = {}) {
  const h = String(html || '');
  const out = [];
  const add = (level, check, why, fix) => out.push({ level, check, path, why, fix });
  const t = textOf((/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(h) || [])[1]);
  if (!t) add('error', 'title', 'The page has no <title>, which is the blue link in search results.', 'Add <title>Brand: what the page offers</title> in <head>, 30-60 characters.');
  else if (t.length < 15 || t.length > 65) add('warn', 'title', `The title is ${t.length} characters; search results show about 50-60.`, 'Rewrite the <title> to 30-60 characters, the main phrase first.');
  const desc = metaContent(h, 'name', 'description');
  if (!desc) add('error', 'description', 'No meta description, so search engines pick a snippet themselves.', 'Add <meta name="description" content="…"> in <head>, 70-160 characters saying what the visitor gets.');
  else if (desc.length < 50 || desc.length > 170) add('warn', 'description', `The description is ${desc.length} characters; about 70-160 shows in full.`, 'Rewrite the meta description to 70-160 characters.');
  const h1s = [...h.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => textOf(m[1])).filter(Boolean);
  if (!h1s.length) add('warn', 'h1', 'There is no <h1>, the heading search engines read as the page topic.', 'Wrap the main headline in one <h1>.');
  else if (h1s.length > 1) add('info', 'h1', `There are ${h1s.length} <h1> headings.`, 'Keep one <h1> for the page topic; make the others <h2>.');
  const imgs = [...h.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const noAlt = imgs.filter((x) => attr(x, 'alt') == null);
  if (noAlt.length) add('warn', 'alt', `${noAlt.length} of ${imgs.length} image${imgs.length === 1 ? '' : 's'} have no alt text.`, `Add alt="…" describing each image (alt="" for a decorative one): ${noAlt.slice(0, 3).map((x) => attr(x, 'src') || '?').join(', ')}.`);
  if (!/<html\b[^>]*\slang\s*=/i.test(h)) add('info', 'lang', 'The <html> tag names no language.', 'Use <html lang="en"> (or the page language).');
  if (!metaContent(h, 'name', 'viewport')) add('error', 'viewport', 'No viewport meta, so phones show the desktop layout zoomed out.', 'Add <meta name="viewport" content="width=device-width,initial-scale=1">.');
  const canon = [...h.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((x) => /\srel\s*=\s*["']?canonical/i.test(x));
  if (!canon) add('info', 'canonical', 'No canonical link; with a custom domain the page is reachable at two addresses.', 'Add <link rel="canonical" href="https://your-domain/…">.');
  if (/noindex/.test(String(metaContent(h, 'name', 'robots') || '').toLowerCase())) add('error', 'noindex', 'The page tells search engines not to index it.', 'Remove noindex from <meta name="robots"> if the page should be found.');
  if (!metaContent(h, 'property', 'og:title') || !metaContent(h, 'property', 'og:image')) add('warn', 'open_graph', 'Missing og:title or og:image, so a shared link shows no picture.', 'Add <meta property="og:title" content="…"> and <meta property="og:image" content="https://…/share.png"> (1200x630).');
  const ld = [...h.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (!ld.length) add('info', 'structured_data', 'No JSON-LD structured data (Organization, Product, FAQ…).', 'Add a <script type="application/ld+json"> with schema.org Organization and, if it fits, Product or FAQPage.');
  for (const b of ld) { try { JSON.parse(b); } catch { add('error', 'structured_data', 'A JSON-LD block is not valid JSON, so it is ignored.', 'Fix the JSON in the application/ld+json script.'); break; } }
  const has = (p) => Object.prototype.hasOwnProperty.call(files, p);
  const broken = [...new Set([...h.matchAll(/<a\b[^>]*\shref\s*=\s*["'](\/[^"'#?]*)["']/gi)].map((m) => m[1]))].filter((p) => !p.startsWith('/_hermoso/') && !(has(p) || has(p + '.html') || has(p.replace(/\/?$/, '/') + 'index.html') || p === '/privacy'));
  if (broken.length) add('warn', 'links', `${broken.length} link${broken.length === 1 ? '' : 's'} point at pages this site does not have: ${broken.slice(0, 5).join(', ')}.`, 'Add those pages, fix the links, or redirect them in _redirects.');
  return out;
}

/** The whole site: pages [{ path, html }] + the file map. → { score, findings, pages, counts } */
export function auditSite(pages, { files = {} } = {}) {
  const findings = [];
  const visible = pages.filter((p) => !notServedPath(p.path, { emails: true }) && !/(^|\/)404\.html?$/i.test(p.path));
  for (const { path, html } of visible) findings.push(...auditHtml(html, { path, files }));
  const has = (p) => Object.prototype.hasOwnProperty.call(files, p);
  if (!has('/favicon.ico') && !visible.some((p) => /<link\b[^>]*rel\s*=\s*["'][^"']*icon/i.test(p.html))) findings.push({ level: 'info', check: 'favicon', path: '/', why: 'No favicon, so tabs and search results show a blank icon.', fix: 'Add favicon.ico (or <link rel="icon" href="/icon.svg">).' });
  if (!has('/llms.txt')) findings.push({ level: 'info', check: 'llms_txt', path: '/llms.txt', why: 'No llms.txt, the short plain-text summary AI assistants read.', fix: 'Add llms.txt: the brand name, one paragraph on what it offers, and links to the key pages.' });
  const weight = { error: 10, warn: 4, info: 1 };
  const score = Math.max(0, 100 - findings.reduce((t, f) => t + weight[f.level], 0));
  return { score, findings, pages: visible.length, counts: { error: findings.filter((f) => f.level === 'error').length, warn: findings.filter((f) => f.level === 'warn').length, info: findings.filter((f) => f.level === 'info').length } };
}
