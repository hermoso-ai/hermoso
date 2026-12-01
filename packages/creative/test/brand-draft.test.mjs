import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mockProviders, recordingHooks } from './helpers/mock-providers.mjs';
import {
  draftBrand, draftDoor, fallbackBrandProfile, repairPatch, serializeVoiceGuide, cleanCreatorName, brandNameIsPlaceholder,
  unwrapBioLink, resolveBioLinkDomain, creatorDomainAllowed, BRAND_SCHEMA,
} from '../src/brand/index.mjs';

const COPY = 'We hand-blend small batches of loose-leaf tea and make every cup by hand. Slow mornings, better tea. ';
const HOME = `<!doctype html><html lang="en"><head><title>Kettle &amp; Crane | Loose-leaf tea</title>
<meta property="og:site_name" content="Kettle &amp; Crane"><meta name="theme-color" content="#2f5d50">
<style>body{font-family:"Recoleta",serif}.b{background:#c8553d}</style></head>
<body><header><a class="site-logo"><img src="/logo-kettle.png" alt="Kettle & Crane"></a></header>
<p>${COPY.repeat(20)}</p><a href="https://instagram.com/kettleandcrane">ig</a></body></html>`;

const DRAFT = {
  name: 'Kettle & Crane', summary: 'Small-batch loose-leaf tea and handmade cups.', category: 'Specialty tea', audience: 'Tea lovers',
  sells: 'Loose-leaf tea', positioning: 'Hand-blended', voice: 'Warm, calm', style: 'Deep green and terracotta', goal: 'Grow online sales',
  physical_product: true, productNames: ['Earl Grey'], palette: ['#2f5d50', '#c8553d'], customerVoice: [], fonts: ['Playfair Display'],
  photographyStyle: 'Soft morning light', values: [], aesthetics: ['warm'], colorRoles: '', pronounce: 'KET-ul and KRAYN',
};
const VOICE = {
  tone_dims: { formality: 'casual', energy: 'calm', warmth: 'warm', humor: 'gentle', directness: 'soft', technicality: 'plain' },
  words_they_love: ['small batches', 'slow mornings'], words_to_avoid: ['elevate'],
  sample_lines: ['Slow mornings, better tea.', 'A line that was never on the site.'],
};

let server, origin;
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HOME); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const route = (req) => (req.system.includes('brand-voice analyst') ? VOICE : DRAFT);

test('website door: grounded in the site read, measured fonts win, units-only hold', async () => {
  const { providers, calls } = mockProviders({ textReplies: [route, route] });
  const { hooks, events } = recordingHooks();
  const out = await draftBrand({ domain: origin + '/', extractOptions: { allowPrivate: true, archive: false, products: false, verifyIcon: false } }, { providers, hooks });
  assert.equal(out.provisional, false);
  assert.equal(out.door, 'website');
  assert.equal(out.siteRead, true);
  assert.equal(out.profile.name, 'Kettle & Crane');
  assert.match(out.profile.domain, /^127\.0\.0\.1(:\d+)?$/);
  assert.deepEqual(out.profile.fonts, ['Recoleta'], 'the site\'s measured font overrides the model\'s guess');
  assert.deepEqual(out.profile.voiceGuide.sample_lines, ['Slow mornings, better tea.'], 'a fabricated line is dropped');
  assert.equal(out.profile.profileType, 'website');
  assert.match(out.assets.logo, /logo-kettle\.png$/);
  const draftCall = calls.text.find((c) => !c.system.includes('brand-voice analyst'));
  assert.equal(draftCall.schema, BRAND_SCHEMA);
  const brief = draftCall.messages[0].content;
  assert.match(brief, /Company website: 127\.0\.0\.1/);
  assert.match(brief, /#2f5d50/);
  assert.match(brief, /Recoleta/);
  const reserve = events.find((e) => e[0] === 'reserve')[1];
  assert.equal(reserve.op, 'brand.draft');
  assert.deepEqual(reserve.units, { drafts: 1 });
  assert.deepEqual(Object.keys(reserve).sort(), ['meta', 'op', 'units'], 'a hold carries an op, units and meta: nothing else');
  assert.ok(events.some((e) => e[0] === 'settle'));
});

test('describe door: never invents a domain; a placeholder name is refused', async () => {
  const { providers } = mockProviders({ textReplies: [{ ...DRAFT, domain: 'invented.com' }] });
  const out = await draftBrand({ description: 'Kettle & Crane is a tiny tea shop in Portland selling loose-leaf tea.', voiceGuide: false }, { providers });
  assert.equal(out.door, 'describe');
  assert.equal(out.profile.domain, '');
  const p2 = mockProviders({ textReplies: [{ ...DRAFT, name: 'Untitled Brand' }] });
  await assert.rejects(draftBrand({ description: 'a funny video of a cat skateboarding', voiceGuide: false }, { providers: p2.providers }), (e) => e.code === 'NOT_A_BRAND');
});

test('social door: a creator profile object, the display name cleaned, a sponsor link is not the domain', async () => {
  const { providers, calls } = mockProviders({ textReplies: [{ ...DRAFT, name: 'Jane, MS, RD (@janebakes)', domain: 'zestfruit.example' }] });
  const out = await draftBrand({
    social: { handle: '@janebakes', platform: 'tiktok', displayName: 'Jane, MS, RD (@janebakes)', bio: 'Plant-based baking', followers: 12000,
      link: 'https://l.instagram.com/?u=https%3A%2F%2Fzestfruit.example%2F%3Futm_campaign%3Djane', posts: ['Vegan banana bread in 10 minutes'] },
    voiceGuide: false,
  }, { providers });
  assert.equal(out.profile.name, 'Jane, MS, RD');
  assert.equal(out.profile.domain, '', 'a campaign-tagged link and a model-proposed sponsor host are both refused');
  assert.deepEqual(out.profile.socials, [{ platform: 'tiktok', handle: 'janebakes' }]);
  assert.deepEqual(out.profile.recentPosts, ['Vegan banana bread in 10 minutes']);
  assert.match(calls.text[0].messages[0].content, /PERSONAL brand on tiktok/);
});

test('a model failure returns a provisional profile from the person\'s own words', async () => {
  const { providers } = mockProviders({ textReplies: ['Here is a lovely profile in prose.', 'Still prose.'] });
  const out = await draftBrand({ description: 'Moonbeam Candles makes hand-poured soy candles for cozy homes.', voiceGuide: false }, { providers });
  assert.equal(out.provisional, true);
  assert.equal(out.reason, 'unparseable');
  assert.equal(out.profile.name, 'Moonbeam Candles');
  assert.equal(out.profile.physical_product, true);
  assert.ok(out.profile.aesthetics.includes('cozy'));
  await assert.rejects(draftBrand({ description: 'Moonbeam Candles makes candles.', voiceGuide: false, fallback: false },
    { providers: mockProviders({ textReplies: ['prose', 'prose'] }).providers }), (e) => e.code === 'PLAN_UNPARSEABLE');
});

test('no text provider: still a profile, marked unconfigured', async () => {
  const providers = { image: {}, video: {}, voice: {}, text: {} };
  const out = await draftBrand({ description: '"Bolt Bikes" — fast e-bikes for city commuters.' }, { providers });
  assert.equal(out.provisional, true);
  assert.equal(out.reason, 'unconfigured');
  assert.equal(out.profile.name, 'Bolt Bikes');
});

test('pure helpers', () => {
  assert.equal(draftDoor({ domain: 'we sell candles to busy people' }), 'describe');
  assert.equal(draftDoor({ domain: 'acme.com' }), 'website');
  assert.equal(draftDoor({ social: { handle: 'x', platform: 'tiktok' } }), 'social');
  assert.equal(draftDoor({}), '');
  assert.equal(cleanCreatorName('Jane 🌱 | @janebakes', 'janebakes'), 'Jane');
  assert.equal(brandNameIsPlaceholder('Your Brand'), true);
  assert.equal(brandNameIsPlaceholder('Untitled Owl Coffee'), false);
  assert.equal(unwrapBioLink('https://l.instagram.com/?u=https%3A%2F%2Fbit.ly%2Fabc').kind, 'shortener');
  assert.equal(creatorDomainAllowed('janebakes.example', { handle: 'janebakes' }), true);
  assert.equal(creatorDomainAllowed('linktr.ee', { handle: 'janebakes' }), false);
  const fb = fallbackBrandProfile('website', { domain: 'shop.northwind-coffee.co.uk' });
  assert.equal(fb.name, 'Northwind Coffee');
  for (const k of BRAND_SCHEMA.required) assert.ok(k in fb, `fallback carries ${k}`);
  const { patch, kept } = repairPatch({ name: 'My Edit', summary: 'prov' }, { name: 'Prov', summary: 'prov' }, { name: 'Drafted', summary: 'Drafted summary' });
  assert.deepEqual(patch, { summary: 'Drafted summary' });
  assert.deepEqual(kept, ['name']);
  const s = serializeVoiceGuide({ ...VOICE, words_they_love: Array.from({ length: 12 }, (_, i) => 'word' + i) });
  assert.match(s, /^VOICE GUIDE — /);
  assert.ok(s.length <= 760);
});

test('bio link through a shortener: one hop, accepted only when the host is the creator\'s', async () => {
  const who = { handle: 'janebakes', name: 'Jane' };
  const own = await resolveBioLinkDomain('https://bit.ly/x', who, { followRedirect: async () => 'https://www.janebakes.example/shop' });
  assert.equal(own.domain, 'janebakes.example');
  const sponsor = await resolveBioLinkDomain('https://bit.ly/x', who, { followRedirect: async () => 'https://brand.example/' });
  assert.equal(sponsor.domain, '');
});
