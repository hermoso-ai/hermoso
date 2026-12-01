import test from 'node:test';
import assert from 'node:assert/strict';
import { setHooks, resetHooks } from '@hermoso/core';
import {
  readOptions, planLookups, planFromModel, fitBudget, mergeLeads, companyHost, siteRoot, pageContacts, noSolicitationNote,
  contactPageLinks, contactTargets, leadRows, findLeads, readCompanyContacts, makeLead, makeSignal, SIGNAL_TYPES, resultDate,
} from '../../src/crm/signals.js';

const NOW = Date.UTC(2026, 10, 25);

test('options refuse what cannot be honoured; plans spread keywords and always give competitors a lookup', () => {
  assert.match(readOptions({ country: 'USA' }).error, /2-letter/);
  assert.equal(readOptions({ types: ['nope'] }).code, 'unknown_signal_type');
  const o = readOptions({ keywords: ['crm', 'crm', 'email tool'], competitors: ['Mailchimp'], maxLookups: 5 }).options;
  assert.deepEqual(o.keywords, ['crm', 'email tool']);
  const p = planLookups({}, o);
  assert.equal(p.ok, true);
  assert.equal(p.lookups.length, 5);
  assert.deepEqual(p.lookups.slice(0, 3).map((l) => l.type), ['new_ads_meta', 'new_ads_meta', 'posts_reddit']);
  assert.equal(p.lookups[2].query, 'Mailchimp alternative');
  assert.equal(planLookups({}, readOptions({ description: 'agencies' }).options).needsPlan, true);
  assert.equal(planLookups({}, readOptions({}).options).ok, false);
  assert.match(planLookups({ signals: [{ type: 'hiring' }] }, o).error, /needs a query/);
});

test('a model-written plan is filtered, never repaired; a business plan runs company lookups first', () => {
  const o = readOptions({ description: 'agencies', maxLookups: 4, audience: 'business' }).options;
  const out = { lookups: [{ type: 'posts_reddit', query: 'need an agency' }, { type: 'bogus', query: 'x' }, { type: 'hiring', query: 'media buyer agency' }, { type: 'hiring', query: 'Media Buyer Agency' }, { type: 'web', query: '' }] };
  assert.deepEqual(planFromModel(out, o).map((l) => l.type), ['hiring', 'posts_reddit']);
});

test('a hard budget runs a prefix of the lookups and reports the rest', () => {
  const f = fitBudget([1, 2, 3, 4].map((i) => ({ i })), 5, 2, 1);
  assert.equal(f.run.length, 2);
  assert.equal(f.skipped.length, 2);
  assert.equal(f.committed, 5);
});

test('company hosts and roots ignore social networks and shared hosting', () => {
  assert.equal(companyHost('https://www.Acme.com/about'), 'acme.com');
  assert.equal(companyHost('https://linktr.ee/acme'), '');
  assert.equal(siteRoot('shop.acme.co.uk'), 'acme.co.uk');
  assert.equal(siteRoot('acme.vercel.app'), 'acme.vercel.app');
  assert.equal(resultDate('3 days ago — news', NOW), NOW - 3 * 86400000);
});

test('merging keeps one row per company and represents every lookup', () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push({ ...makeLead({ author: `u/p${i}`, signal: makeSignal('posts_reddit', { url: `https://reddit.com/${i}`, date: NOW - i * 1000, text: 't', why: 'w' }) }), _lk: 0 });
  rows.push({ ...makeLead({ company: 'Acme', domain: 'acme.com', signal: makeSignal('hiring', { url: 'https://a/1', date: NOW - 99999999, text: 't', why: 'w' }) }), _lk: 1 });
  rows.push({ ...makeLead({ company: 'Acme Inc', domain: 'www.acme.com', signal: makeSignal('funding', { url: 'https://a/2', date: NOW - 999999999, text: 't', why: 'w' }) }), _lk: 2 });
  const m = mergeLeads(rows, { limit: 3 });
  assert.equal(m.found, 7);
  assert.equal(m.leads.length, 3);
  const acme = m.leads.find((l) => l.domain === 'acme.com');
  assert.ok(acme, 'the company lookup is represented even though six posts are newer');
  assert.equal(acme.also.length, 1);
  assert.deepEqual(m.leads.map((l) => l.id), ['L1', 'L2', 'L3']);
});

test('the hiring reader names the company from the posting', () => {
  const rows = SIGNAL_TYPES.hiring.read({ results: [
    { url: 'https://boards.greenhouse.io/northwindcoffee/jobs/1', title: 'Growth Lead at Northwind Coffee', description: '2 days ago' },
    { url: 'https://jobs.lever.co/jobgether/2', title: 'Jobgether - UA Manager | Brightleaf Skincare - Lever' },
    { url: 'https://jobs.lever.co/jobs/3', title: 'x' },
  ] }, { now: NOW, days: 30, query: 'growth' });
  assert.deepEqual(rows.map((r) => r.company), ['Northwind Coffee', 'Brightleaf Skincare']);
});

test('findLeads runs through the caller\'s source and the billing hook, and says which lookups failed', async () => {
  const billing = [];
  setHooks({ billing: { reserve: async (x) => { billing.push(['reserve', x.units]); return { ok: true, holdId: 'h1' }; }, async settle(id, a) { billing.push(['settle', id, a.units]); }, async release() { billing.push(['release']); } } });
  const source = async (l) => {
    if (l.type === 'hiring') return { results: [{ url: 'https://jobs.ashbyhq.com/acme/1', title: 'Head of Growth @ Acme - Jobs', description: '1 day ago' }] };
    if (l.type === 'new_ads_meta') return [makeLead({ company: 'Beta', domain: 'beta.com', signal: makeSignal('new_ads_meta', { url: 'https://ads/1', date: NOW, text: 'ad', why: 'running ads' }) })];
    if (l.type === 'posts_reddit') throw new Error('rate limited');
    return null;
  };
  const r = await findLeads({ signals: [{ type: 'hiring', query: 'head of growth' }, { type: 'new_ads_meta', query: 'crm' }, { type: 'posts_reddit', query: 'crm' }, { type: 'posts_threads', query: 'crm' }], budget: 3 }, { source, now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.lookups.ran.length, 2);
  assert.equal(r.lookups.skipped.length, 1);
  assert.deepEqual(r.lookups.failed.map((f) => f.type), ['posts_reddit']);
  assert.deepEqual(r.leads.map((l) => l.company).sort(), ['Acme', 'Beta']);
  assert.deepEqual(billing, [['reserve', { lookups: 3 }], ['settle', 'h1', { lookups: 2 }]]);
  const refused = await findLeads({ description: 'agencies' }, { source });
  assert.equal(refused.ok, false);
  resetHooks();
});

test('the contact step keeps only published business addresses and honours a no-solicitation note', async () => {
  const at = (user, domain = 'acme.com') => [user, domain].join('@');
  const html = `<a href="mailto:${at('Hello')}">mail</a> <p>${at('sales')}, ${at('jane.doe')}, ${at('x', 'other.com')}, ${at('me', 'gmail.com')}, ${at('logo', '2x.png')}</p><a href="/contact-us">Contact</a><a href="https://other.com/contact">x</a>`;
  const pc = pageContacts(html, 'https://acme.com/', 'acme.com', NOW);
  assert.deepEqual(pc.contacts.map((c) => `${c.email}:${c.role}:${c.kind}`).sort(), [`${at('hello')}:hello:mailto`, `${at('sales')}:sales:text`]);
  assert.deepEqual(contactPageLinks(html, 'https://acme.com/'), ['https://acme.com/contact-us', 'https://acme.com/contact', 'https://acme.com/about']);
  assert.ok(noSolicitationNote('<p>We do not accept unsolicited sales emails.</p>', 'https://b.com/'));
  assert.equal(noSolicitationNote('<p>Say hello!</p>', 'u'), null);
  const t = contactTargets({ companies: [{ domain: 'https://www.acme.com' }, 'acme.com', { company: 'Nada' }] });
  assert.equal(t.targets.length, 1);
  assert.equal(t.noSite.length, 1);
  const pages = { 'https://acme.com/': html, 'https://acme.com/contact-us': `<p>${at('press')}</p>` };
  const c = await readCompanyContacts(t.targets[0], { fetchPage: async (u) => (pages[u] ? { ok: true, html: pages[u] } : { ok: false }), now: NOW });
  assert.equal(c.status, 'found');
  assert.equal(c.contacts.length, 3);
  assert.equal(leadRows([c]).length, 3);
  assert.equal(leadRows([{ ...c, noSolicitation: { sourceUrl: 'x', text: 'no' } }]).length, 0);
  const down = await readCompanyContacts({ domain: 'down.com' }, { fetchPage: async () => ({ ok: false }) });
  assert.equal(down.status, 'unreadable');
});
