
import { safeFetch, fetchText, assertPublicUrl, isPrivateIp, BROWSER_UA, BROWSER_HEADERS } from './fetch.mjs';
import {
  cleanHost, toUrl, wwwTwinUrl, homepageUnusableReason, isRefusal, parkedPageText, htmlDeclaredLanguage, htmlToText,
  decodeHtmlAttr, metaContent, jsonLdNodes, scrapedRefJunk, resolveScrapedUrl, fullSizeImageUrl, imgTagSrc, imageBytesType,
} from './html.mjs';
import { readHomepage, readHomepageLadder, makeHomepageReader, archiveUrl, archiveAssetUrl, archivedOriginal } from './site-read.mjs';
import { siteColorsFrom, siteColorsFromHtml, isNeutral } from './colors.mjs';
import { styleSources, sheetsToFetch, siteFontsFrom, siteFontsFromHtml, draftFontsFromSite, googleFamilyName, FAMILY_RE } from './fonts.mjs';
import {
  rankSiteLogos, siteLogoFrom, imgTagIsLogoish, scoreLogoImgTag, isSiteIconPick, iconLinkSize, unsizedIconUrl, siteIconCandidates,
  firstServedImage, rasterSize, logoKindFrom, LOGO_READ_SCHEMA, LOGO_READ_SYSTEM, WORDMARK_MIN_RATIO,
} from './logo.mjs';
import { siteNameFrom, nameLike, hostLabel, matchesHost, logoAltName } from './name.mjs';
import { rankCoreProducts, shopifyProductRows, shopifyProducts, jsonLdProductImages, scrapeImagePool, NON_CORE_TYPE_RE, NON_CORE_TITLE_RE, COLLAB_RE } from './products.mjs';
import { socialHandlesFrom, socialAccountsFrom } from './socials.mjs';
import { pageCopy, keyPageLinks, brandPagesText } from './copy.mjs';

export {
  safeFetch, fetchText, assertPublicUrl, isPrivateIp, BROWSER_UA, BROWSER_HEADERS,
  cleanHost, toUrl, wwwTwinUrl, homepageUnusableReason, isRefusal, parkedPageText, htmlDeclaredLanguage, htmlToText,
  decodeHtmlAttr, metaContent, jsonLdNodes, scrapedRefJunk, resolveScrapedUrl, fullSizeImageUrl, imgTagSrc, imageBytesType,
  readHomepage, readHomepageLadder, makeHomepageReader, archiveUrl, archiveAssetUrl, archivedOriginal,
  siteColorsFrom, siteColorsFromHtml, isNeutral,
  styleSources, sheetsToFetch, siteFontsFrom, siteFontsFromHtml, draftFontsFromSite, googleFamilyName, FAMILY_RE,
  rankSiteLogos, siteLogoFrom, imgTagIsLogoish, scoreLogoImgTag, isSiteIconPick, iconLinkSize, unsizedIconUrl, siteIconCandidates,
  firstServedImage, rasterSize, logoKindFrom, LOGO_READ_SCHEMA, LOGO_READ_SYSTEM, WORDMARK_MIN_RATIO,
  siteNameFrom, nameLike, hostLabel, matchesHost, logoAltName,
  rankCoreProducts, shopifyProductRows, shopifyProducts, jsonLdProductImages, scrapeImagePool, NON_CORE_TYPE_RE, NON_CORE_TITLE_RE, COLLAB_RE,
  socialHandlesFrom, socialAccountsFrom,
  pageCopy, keyPageLinks, brandPagesText,
};

/**
 * Read a website and return its brand kit.
 * @param {string} input  a domain ("example.com") or URL
 * @param {object} [opts]
 * @param {Function} [opts.fetch]        fetch implementation (default global fetch); the SSRF guard runs before each call
 * @param {boolean} [opts.allowPrivate]  allow private/loopback hosts (tests, intranets). Default false.
 * @param {boolean} [opts.archive]       fall back to the Internet Archive's copy when the site refuses us. Default true.
 * @param {string}  [opts.brandName]     a known name (sharpens logo and core-product ranking)
 * @param {string}  [opts.sells]         what the brand sells (sharpens core-product ranking)
 * @param {boolean} [opts.products]      read the store catalogue (Shopify /products.json). Default true.
 * @param {boolean} [opts.pages]         read up to two key linked pages for copy. Default true.
 * @param {boolean} [opts.verifyIcon]    fetch icon candidates to prove one is a real image. Default true.
 * @param {number}  [opts.maxSheets]     linked stylesheets to read for fonts and colours. Default 6.
 */
export async function extractBrand(input, opts = {}) {
  const {
    fetch: fetchImpl, allowPrivate = false, archive = true, brandName = '', sells = '',
    products: readProducts = true, pages: readPages = true, verifyIcon = true, maxSheets = 6, timeoutMs, log = () => {},
  } = opts;
  const fo = { fetch: fetchImpl, allowPrivate, ...(timeoutMs ? { timeoutMs } : {}) };
  const url = toUrl(input);
  const domain = cleanHost(input);
  if (!domain) throw Object.assign(new Error(`not a website: ${String(input).slice(0, 80)}`), { code: 'BAD_URL' });
  if (!allowPrivate) await assertPublicUrl(url, { allowPrivate });

  let html = '', pageUrl = url, via = 'none', readError = null;
  try {
    const got = await readHomepage(url, { ...fo, archive, log });
    html = got.html; pageUrl = got.url; via = got.via;
  } catch (e) { readError = e?.reason || e?.message || 'unreadable'; }

  let parked = false;
  if (html) {
    const txt = htmlToText(html);
    if (!txt || parkedPageText(txt)) { parked = true; html = ''; }
  }
  const archived = via === 'archive';
  const base = new URL(pageUrl);
  let abs = (u) => resolveScrapedUrl(u, base);
  const assetAbs = archived ? (u) => { const a = abs(u); return a && /^https?:/i.test(a) ? archiveAssetUrl(a) : a; } : abs;

  const sheetUrls = html ? sheetsToFetch(html, base.href, maxSheets) : [];
  const [sheetPairs, catalogue, pagesText] = await Promise.all([
    Promise.all(sheetUrls.map(async (u) => [u, await fetchText(archived ? archiveUrl(u) : u, { ...fo, maxBytes: 3 * 1024 * 1024, timeoutMs: 6000 })])),
    readProducts && !parked ? shopifyProducts(base.href, { brandName, sells, ...fo }).catch(() => []) : Promise.resolve([]),
    readPages && html ? brandPagesText(html, base.href, fo).catch(() => null) : Promise.resolve(null),
  ]);
  const sheets = new Map(sheetPairs.filter(([, t]) => t));

  const name = siteNameFrom(html, base.hostname);
  const colors = siteColorsFrom(html, [...sheets.values()]);
  const rankedFonts = html ? siteFontsFrom(html, sheets, base.href) : [];
  const fonts = [...rankedFonts, ...siteFontsFromHtml(html).filter((f) => !rankedFonts.includes(f))].slice(0, 5);

  const logoCandidates = html ? rankSiteLogos(html, assetAbs, { host: base.hostname, brandName: brandName || name }) : [];
  let logo = logoCandidates.find((c) => c.score > 0)?.url || '';
  let icon = '';
  if (verifyIcon && !parked) {
    const cands = siteIconCandidates(html, assetAbs).slice(0, 6);
    const hit = await firstServedImage(archived ? cands.map((x) => (/web\.archive\.org/.test(x) ? x : archiveAssetUrl(x))) : cands, fo);
    icon = hit?.url || '';
  }
  const logoIsIcon = !logo || isSiteIconPick(logoCandidates.find((c) => c.url === logo) || { url: logo, ctx: 'icon' });
  if (!logo && icon) logo = icon;

  let products = catalogue.length ? catalogue : rankCoreProducts(jsonLdProductImages(html, assetAbs), { brandName: brandName || name, sells });
  products = products.slice(0, 12);
  const images = html ? scrapeImagePool(html, assetAbs, { keepSize: archived }) : [];

  const copy = html ? pageCopy(html) : { title: '', description: '', ogTitle: '', ogDescription: '', keywords: '', text: '' };
  return {
    domain,
    url: pageUrl,
    siteRead: !!html && copy.text.length >= 200,
    via,
    ...(readError ? { readError } : {}),
    ...(parked ? { parked: true } : {}),
    name,
    logo,
    logoIsSiteIcon: !!logo && logoIsIcon,
    logoCandidates: logoCandidates.slice(0, 8),
    icon,
    colors,
    fonts,
    socials: socialAccountsFrom(html),
    products,
    images,
    copy: { ...copy, pagesText: pagesText?.combined || '', pages: pagesText?.pages || [] },
    language: htmlDeclaredLanguage(html),
  };
}
