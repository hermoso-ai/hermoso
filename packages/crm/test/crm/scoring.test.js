import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAudience, readIndustry, industryVerdict, readSize, sizeEstimate, sizeFits, countryEvidence, countryFits, readUses,
  homepageFacts, scoreFit, judgeRows, buildFitContext, seenKey, knownCompanies, nameGuesses, hostMatchesName, jobBoardOf,
  readBoard, ownSite, withSeen, savedArgs, acceptNameGuess,
} from '../../src/crm/scoring.js';

const sig = (type, date = '2026-11-20T00:00:00.000Z', extra = {}) => ({ type, source: type, url: `https://example.org/${type}`, date, text: 'x', why: 'w', ...extra });

test('the audience is read off the description unless stated', () => {
  assert.equal(detectAudience('marketing agencies and SaaS companies'), 'business');
  assert.equal(detectAudience('moms and dads with toddlers'), 'consumer');
  assert.equal(detectAudience(''), 'any');
  assert.equal(detectAudience('moms', 'b2b'), 'business');
});

test('an industry is matched on the company\'s own words, not a vendor\'s words about it', () => {
  const agency = readIndustry('', 'paid social agencies for ecommerce');
  assert.equal(agency.key, 'agency');
  assert.equal(industryVerdict(agency, 'We are a performance marketing agency. Our clients grow.'), true);
  assert.equal(industryVerdict(agency, 'The agency platform: book a demo, start your free trial, pricing plans per month'), false);
  const app = readIndustry('mobile games', '');
  assert.equal(industryVerdict(app, 'an SDK for mobile apps, attribution and mediation'), false);
  assert.equal(industryVerdict(app, 'our apps are on the app store; sdk inside', ['app_store']), true);
  const custom = readIndustry('artisanal cheese', '');
  assert.equal(custom.key, 'custom');
  assert.ok(custom.match.test('Award-winning cheese from the valley'));
});

test('size and country are read from evidence; only strong evidence excludes', () => {
  assert.deepEqual(readSize('11-50', ''), { min: 11, max: 50, label: '11-50 staff' });
  assert.equal(readSize('', 'small agencies').max, 50);
  assert.equal(sizeEstimate({ text: 'Founded in 2010, we are a team of 40 experts.' }).band, '11-50');
  assert.equal(sizeEstimate({ text: 'Trusted by 300 customers and 2,000 users.' }), null);
  assert.equal(sizeEstimate({ text: 'nothing here', openJobs: 30 }).min, 201);
  assert.equal(sizeEstimate({ text: 'nothing', openJobs: null }), null);
  assert.equal(sizeFits({ min: 11, max: 50 }, { min: 1, max: 10 }), false);
  assert.equal(sizeFits(null, { min: 1, max: 10 }), null);
  const uk = countryEvidence({ host: 'shop.acme.co.uk', html: '', text: '' });
  assert.deepEqual(uk.countries, ['GB']);
  assert.equal(countryFits(uk, 'US'), false);
  const weak = countryEvidence({ host: 'acme.com', html: '<html lang="en-AU">', text: '' });
  assert.equal(weak.strong, false);
  assert.equal(countryFits(weak, 'US'), null);
  const tel = countryEvidence({ host: 'acme.com', html: '<a href="tel:+1 415 555 0123">call</a>', text: '' });
  assert.deepEqual(tel.countries, ['US', 'CA']);
});

test('homepage facts carry the tags it loads; unknown tags are refused by name', () => {
  const f = homepageFacts('<html><head><title>Acme Studio</title><meta name="description" content="We build brands"><script src="https://connect.facebook.net/en_US/fbevents.js"></script></head><body>cdn.shopify.com</body></html>', 'https://www.acme.com/');
  assert.equal(f.host, 'acme.com');
  assert.equal(f.title, 'Acme Studio');
  assert.ok(f.tech.includes('meta_pixel'));
  assert.ok(f.tech.includes('shopify'));
  assert.deepEqual(readUses('fb_pixel, tiktok').uses, ['meta_pixel', 'tiktok_pixel']);
  assert.equal(readUses('carrier pigeon').code, 'unknown_tech');
});

test('fit scoring drops only on evidence and explains every point', () => {
  const { ctx } = buildFitContext({ description: 'paid social agencies in the US', country: 'us', uses: ['meta_pixel'] });
  assert.equal(ctx.audience, 'business');
  const good = scoreFit({ company: 'Acme', website: 'acme.com', pageRead: true, about: 'a paid social agency, our clients', tech: ['meta_pixel'], countryEvidence: { countries: ['US'], strong: true }, signalType: 'hiring' }, ctx);
  assert.equal(good.drop, null);
  assert.ok(good.fit >= 70, `fit was ${good.fit}`);
  assert.ok(good.why.includes('hiring now'));
  assert.equal(scoreFit({ company: 'B', website: 'b.de', pageRead: true, about: 'our clients agency', tech: ['meta_pixel'], countryEvidence: { countries: ['DE'], strong: true } }, ctx).drop, 'country');
  assert.equal(scoreFit({ company: 'C', website: 'c.com', pageRead: true, about: 'agency for our clients', tech: [] }, ctx).drop, 'tech');
  assert.equal(scoreFit({ company: 'D', website: 'd.com', pageRead: false, tech: [] }, ctx).drop, 'tech_unread');
});

test('judging rows: people split out for a business buyer, known companies and earlier results excluded, one row per site', () => {
  const { ctx } = buildFitContext({ description: 'marketing agencies' });
  const known = knownCompanies({ l1: { email: 'jo@example.com' } }, { '@blocked.com': true });
  const rows = [
    { company: 'Acme', website: 'acme.com', pageRead: true, about: 'agency, our clients', signal: sig('hiring', '2026-11-20T00:00:00.000Z') },
    { company: 'Acme', website: 'www.acme.com', pageRead: true, about: 'agency, our clients', signal: sig('new_ads_meta', '2026-11-21T00:00:00.000Z', { url: 'https://example.org/2' }) },
    { company: 'Known', website: 'example.com', pageRead: true, about: 'agency our clients', signal: sig('hiring') },
    { company: 'Blocked', website: 'blocked.com', pageRead: true, about: 'agency our clients', signal: sig('hiring') },
    { author: 'u/someone', signal: sig('posts_reddit') },
    { company: 'NoSite', signal: sig('hiring') },
  ];
  const seen = new Set([seenKey({ domain: 'gone.com' })]);
  const j = judgeRows(rows, { ...ctx, known, exclude: seen });
  assert.deepEqual(j.companies.map((c) => c.company), ['Acme']);
  assert.equal(j.companies[0].also.length, 1);
  assert.equal(j.people.length, 1);
  assert.equal(j.dropped.known.count, 2);
  assert.equal(j.dropped.no_website.count, 1);
  const noExclude = judgeRows(rows, { ...ctx, known });
  assert.equal(noExclude.companies.find((c) => c.company === 'Known').inLeads, true);
  assert.equal(noExclude.companies.find((c) => c.company === 'Blocked').suppressed, true);
});

test('name resolution helpers and saved-search fingerprints', () => {
  assert.deepEqual(nameGuesses('Fernhill Labs', 'GB'), ['fernhilllabs.com', 'fernhilllabs.co.uk', 'fernhill-labs.com', 'fernhilllabs.co']);
  assert.equal(hostMatchesName('fernhilllabs.com', 'Fernhill Labs'), true);
  assert.equal(hostMatchesName('example.com', 'Fernhill Labs'), false);
  assert.equal(acceptNameGuess({ siteName: '', title: 'Fernhill Labs | Apps', description: '', text: '' }, 'Fernhill Labs', ''), true);
  assert.deepEqual(jobBoardOf('https://boards.greenhouse.io/acme/jobs/123'), { board: 'greenhouse', slug: 'acme', jobId: '123', eu: false });
  assert.equal(jobBoardOf('https://jobs.lever.co/jobgether/1'), null);
  assert.equal(readBoard('gh_jobs', JSON.stringify({ jobs: [1, 2, 3] })).openJobs, 3);
  assert.equal(ownSite('https://techcrunch.com/x'), '');
  assert.equal(ownSite('https://shop.acme.co.uk/x'), 'acme.co.uk');
  assert.equal(seenKey({ domain: 'www.acme.com' }), seenKey({ website: 'acme.com' }));
  assert.equal(withSeen({ seen: ['a'] }, ['a', 'b']).seen.length, 2);
  assert.deepEqual(savedArgs({ description: 'x', apiKey: 'secret', days: 7 }), { description: 'x', days: 7 });
});
