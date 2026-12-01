import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  extractBrand, safeFetch, assertPublicUrl, isPrivateIp, siteColorsFrom, siteFontsFrom, siteNameFrom, rankSiteLogos,
  resolveScrapedUrl, rankCoreProducts, socialHandlesFrom, homepageUnusableReason, readHomepageLadder, wwwTwinUrl,
  imgTagSrc, scrapedRefJunk, logoKindFrom, rasterSize, draftFontsFromSite, parkedPageText, archiveUrl,
} from '../src/index.mjs';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

const HOME = `<!doctype html><html lang="en"><head>
<title>Small-batch loose-leaf tea | Kettle &amp; Crane</title>
<meta name="description" content="Hand-blended loose-leaf teas and handmade cups, shipped from Portland.">
<meta property="og:site_name" content="Kettle &amp; Crane">
<meta name="theme-color" content="#2f5d50">
<meta property="og:image" content="/img/og-tea.jpg">
<meta property="og:image:width" content="945">
<link rel="stylesheet" href="/css/site.css">
<link rel="icon" href="/favicon.png" sizes="32x32">
<style>.btn{background:#c8553d}.btn:hover{background:#c8553d}a{color:#2f5d50}</style>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Kettle & Crane","logo":"/img/kettle-crane-logo.png"}</script>
</head><body>
<header><a class="header__logo" href="/"><img src="/img/kettle-crane-logo.png" alt="Kettle &amp; Crane logo" width="160" height="40"></a>
<nav><a href="/about">About us</a><a href="/pricing">Pricing</a><a href="/blog">Blog</a></nav></header>
<main><h1>Slow mornings, better tea.</h1><p>${'We hand-blend small batches of loose-leaf tea and make every cup by hand. '.repeat(6)}</p>
<img data-src="/img/green-tea_200x.jpg" src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" alt="Green tea tin">
<section class="press logo-strip"><img src="/img/logo-3.png" alt="Logo 3"></section>
<a href="https://instagram.com/kettleandcrane">ig</a><a href="https://www.instagram.com/kettleandcrane/">ig</a><a href="https://instagram.com/p/abc">post</a>
<a href="https://facebook.com/sharer.php?u=x">share</a><a href="https://www.tiktok.com/@kettleandcrane">tt</a>
</main></body></html>`;

const CSS = `:root{--display:"Fraunces", serif;--body:"Inter", sans-serif}
:root{--display:"Recoleta", serif}
h1{font-family:var(--display)} body{font-family:var(--body)}
@font-face{font-family:"Old Face";src:url(/f/old.woff2)}
.accent{color:#c8553d;border-color:#e9c46a}`;

const PRODUCTS = { products: [
  { title: 'Kettle & Crane Gift Card', product_type: 'Gift Card', images: [{ src: 'https://cdn.example/gift.jpg' }] },
  { title: 'Northwind x Kettle & Crane Eye Mask', product_type: 'Accessory', images: [{ src: 'https://cdn.example/mask.jpg' }] },
  { title: 'Earl Grey Loose Leaf Tea', product_type: 'Tea', images: [{ src: 'https://cdn.example/earl.jpg' }] },
  { title: 'Sencha Green Loose Leaf Tea', product_type: 'Tea', images: [{ src: 'https://cdn.example/sencha.jpg' }] },
] };

let server, origin;
before(async () => {
  server = http.createServer((req, res) => {
    const u = req.url;
    if (u === '/' ) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HOME); }
    if (u === '/css/site.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(CSS); }
    if (u === '/favicon.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
    if (u.startsWith('/products.json')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(PRODUCTS)); }
    if (u === '/about') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html><body><h1>Our story</h1><p>Founded by two tea nerds who wanted slow mornings.</p></body></html>'); }
    if (u === '/pricing') { res.writeHead(301, { location: '/about' }); return res.end(); }
    if (u === '/blocked') { res.writeHead(403, { 'content-type': 'text/html' }); return res.end('<title>403 Forbidden</title>'); }
    res.writeHead(404, { 'content-type': 'text/html' }); res.end('<html>not found</html>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('extractBrand reads a whole kit from a local site', async () => {
  const kit = await extractBrand(origin + '/', { allowPrivate: true, archive: false });
  assert.equal(kit.siteRead, true);
  assert.equal(kit.via, 'site');
  assert.equal(kit.name, 'Kettle & Crane');
  assert.equal(kit.colors[0], '#2f5d50', 'theme-color first');
  assert.ok(kit.colors.includes('#c8553d'));
  assert.ok(!kit.colors.includes('#ffffff'));
  assert.equal(kit.fonts[0], 'Recoleta', 'the later custom-property definition wins');
  assert.ok(!kit.fonts.includes('Fraunces'), 'an overridden face scores nothing');
  assert.ok(!kit.fonts.includes('Old Face'), 'a declared-only face loses to used faces');
  assert.match(kit.logo, /kettle-crane-logo\.png$/);
  assert.equal(kit.logoIsSiteIcon, false);
  assert.match(kit.icon, /favicon\.png$/);
  assert.deepEqual(kit.products.slice(0, 2).map((p) => p.title), ['Earl Grey Loose Leaf Tea', 'Sencha Green Loose Leaf Tea']);
  assert.ok(kit.images.some((i) => /og-tea\.jpg$/.test(i)));
  assert.ok(kit.images.some((i) => /green-tea_200x\.jpg$/.test(i)), 'lazy data-src wins over the data: placeholder');
  assert.ok(!kit.images.some((i) => /\/945$/.test(i)), 'og:image:width is not an image');
  assert.deepEqual(kit.socials.find((s) => s.platform === 'instagram'), { platform: 'instagram', handle: 'kettleandcrane' });
  assert.ok(!kit.socials.some((s) => s.platform === 'facebook'), 'a share link is not an account');
  assert.match(kit.copy.pagesText, /Founded by two tea nerds/);
  assert.equal(kit.language, 'en');
});

test('SSRF guard: a private host is refused unless allowed', async () => {
  await assert.rejects(extractBrand(origin + '/'), /private host refused/);
  await assert.rejects(assertPublicUrl('http://localhost:1/'), /private host refused/);
  await assert.rejects(assertPublicUrl('file:///etc/passwd'), /only http/);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  assert.equal(isPrivateIp('93.184.216.34'), false);
});

test('SSRF guard: a redirect hop to a private address is refused', async () => {
  const fakeFetch = async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  await assert.rejects(safeFetch('http://93.184.216.34/', { fetch: fakeFetch }), /private host refused/);
});

test('a refusal page is not the site, and the ladder walks twin then archive', async () => {
  assert.equal(homepageUnusableReason(403, '<title>403</title>'), 'http_403');
  assert.equal(homepageUnusableReason(200, '<html>ok</html>'), '');
  const seen = [];
  const read = async (u, profile) => {
    seen.push(`${profile}:${u}`);
    if (profile === 'archive') return '<html>archived</html>';
    throw Object.assign(new Error('refused'), { reason: 'http_403' });
  };
  const got = await readHomepageLadder('https://shop.test/', { read, twin: wwwTwinUrl('https://shop.test/') });
  assert.equal(got.via, 'archive');
  assert.deepEqual(seen.map((s) => s.split(':')[0]), ['plain', 'browser', 'plain', 'browser', 'archive']);
  assert.equal(archiveUrl('https://shop.test/'), 'https://web.archive.org/web/2id_/https://shop.test/');
  await assert.rejects(readHomepageLadder('https://x.test/', { read, archive: false }), /refused/);
});

test('an unreadable site still answers, from the host', async () => {
  const kit = await extractBrand(origin + '/blocked', { allowPrivate: true, archive: false, verifyIcon: false, products: false });
  assert.equal(kit.siteRead, false);
  assert.equal(kit.readError, 'http_403');
  assert.equal(kit.name, '127');
});

test('pure extractors', () => {
  assert.deepEqual(siteColorsFrom('<a href="#top">x</a><div style="color:#abc">'), ['#aabbcc']);
  assert.equal(siteNameFrom('<title>Single-Origin Beans | Northwind Coffee</title>', 'northwindcoffee.com'), 'Northwind Coffee');
  assert.equal(siteNameFrom('', 'www.brightleaf.co'), 'Brightleaf');
  const abs = (u) => resolveScrapedUrl(u, 'https://acmeoutdoor.test/');
  const ranked = rankSiteLogos('<section class="press"><img src="/food-weekly-logo.png" alt="Food Weekly logo"></section><header><a class="site-logo"><img src="/acme-outdoor-logo.svg" alt="Acme Outdoor"></a></header>', abs, { host: 'acmeoutdoor.test' });
  assert.match(ranked[0].url, /acme-outdoor-logo\.svg$/);
  assert.equal(resolveScrapedUrl('https&#x3A;&#x2F;&#x2F;cdn.test&#x2F;a.jpg', 'https://site.test/'), 'https://cdn.test/a.jpg');
  assert.equal(scrapedRefJunk('${p.img}'), 'template_placeholder');
  assert.equal(scrapedRefJunk('data:;'), 'data_uri_not_image');
  assert.equal(imgTagSrc('<img src="https://cdn.shopify.com/s/files/x_100x.jpg">'), 'https://cdn.shopify.com/s/files/x.jpg');
  assert.deepEqual(socialHandlesFrom('<a href="https://x.com/intent/tweet">t</a><a href="https://twitter.com/acme">a</a>'), { x: 'acme' });
  assert.equal(rankCoreProducts([{ title: 'Hoodie' }, { title: 'Tuna' }, { title: 'Smoked Tuna' }])[0].title, 'Tuna');
  assert.deepEqual(draftFontsFromSite(['Inter', 'Lato'], ['Geist', 'Inter']), ['Inter']);
  assert.deepEqual(draftFontsFromSite(['Lato'], ['Geist', 'Inter']), ['Geist', 'Inter']);
  assert.equal(parkedPageText('example.com is parked free. Buy this domain.'), true);
  assert.equal(logoKindFrom({ read: 'ACME', brandName: 'Acme' }).kind, 'wordmark');
  assert.equal(logoKindFrom({ size: { w: 300, h: 60 } }).kind, 'wordmark');
  assert.deepEqual(rasterSize(PNG), { w: 1, h: 1 });
  const fonts = siteFontsFrom('<link rel="preload" as="font" href="/f/brand.woff2"><style>@font-face{font-family:Brand Sans;src:url(/f/brand.woff2)}body{font-family:Arial}</style>');
  assert.equal(fonts[0], 'Brand Sans');
});
