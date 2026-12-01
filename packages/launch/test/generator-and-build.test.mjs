import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSite, writeSpec, parseJsonReply, draftSpec } from '../src/generator/generate.mjs';
import { renderSite, safePalette, contrast } from '../src/generator/templates.mjs';
import { SITE_SPEC_SCHEMA, SYSTEM_PROMPT } from '../src/generator/prompts.mjs';
import { buildSite, parsePrices } from '../src/build.mjs';
import { normalizeFiles, injectHtml, stripInjected, slugCheck, suggestSlug, credentialFields, leadFields } from '../src/site.mjs';
import { parseRedirects, matchRedirect } from '../src/runtime/redirects.mjs';
import { createContext } from '../src/context.mjs';

test('the text model gets the system prompt and schema; json, fenced text and refusals are handled', async () => {
  const ctx = await createContext({ providers: { text: { complete: async () => ({ json: { name: 'Acme', hero: { headline: 'Hi' } } }) } }, hooks: {}, hosted: {}, fetch: async () => null });
  assert.equal((await writeSpec(ctx, { prompt: 'x' })).name, 'Acme');
  ctx.providers.text.complete = async () => 'Sure! Here it is:\n```json\n{"name":"Beta","hero":{"headline":"Yo"}}\n```';
  assert.equal((await writeSpec(ctx, { prompt: 'x' })).name, 'Beta');
  ctx.providers.text.complete = async () => ({ text: 'I cannot help with that.' });
  await assert.rejects(writeSpec(ctx, { prompt: 'x' }), (e) => e.code === 'SPEC_UNPARSEABLE');
  assert.ok(/Never invent customer reviews/.test(SYSTEM_PROMPT));
  assert.equal(SITE_SPEC_SCHEMA.type, 'object');
  assert.deepEqual(parseJsonReply('noise {"a":{"b":"}"}} tail'), { a: { b: '}' } });
});

test('hooks can decline a generation, and a failed call releases its hold', async () => {
  const released = [];
  const hooks = { abuse: { check: async () => ({ allow: false, message: 'Not today.' }) } };
  await assert.rejects(generateSite({ prompt: 'x', providers: { text: { complete: async () => ({}) } }, hooks, hosted: {}, fetch: async () => null }), /Not today/);
  const hooks2 = { billing: { reserve: async () => ({ ok: true, holdId: 'h1' }), settle: async () => {}, release: async (id) => released.push(id) } };
  await assert.rejects(generateSite({ prompt: 'x', providers: { text: { complete: async () => { throw new Error('model down'); } } }, hooks: hooks2, hosted: {}, fetch: async () => null }), /model down/);
  assert.deepEqual(released, ['h1']);
});

test('templates escape every spec string and keep colours readable', () => {
  const evil = '<script>alert(1)</script>"\'';
  const files = renderSite({ name: evil, tagline: evil, description: evil, hero: { headline: evil, subheadline: evil, cta: evil }, sections: [{ type: 'faq', title: evil, items: [{ title: evil, body: evil }] }], signup: { title: evil, button: evil, success: evil }, seo: { title: evil, description: evil }, palette: { accent: 'red; } body { display:none', background: '#ffffff', text: '#fefefe' } });
  const html = files.find((f) => f.path === 'index.html').content;
  assert.ok(!html.includes('<script>alert(1)'), 'no raw markup from the spec');
  assert.ok(html.includes('\\u003cscript'), 'JSON-LD escapes < as well');
  const css = files.find((f) => f.path === 'styles.css').content;
  assert.ok(!css.includes('display:none'));
  const p = safePalette({ background: '#ffffff', text: '#fefefe', accent: '#ffffff' });
  assert.ok(contrast(p.text, p.background) >= 4.5);
  assert.ok(contrast(p.onAccent, p.accent) >= 3);
});

test('offline drafts, kinds and slugs', async () => {
  const d = draftSpec({ prompt: 'A bakery in Lisbon called Pão Bom, open every morning' });
  assert.equal(d.name, 'Pão Bom');
  const g = await generateSite({ prompt: 'A waitlist for a calm budgeting app', kind: 'waitlist', offline: true });
  assert.ok(g.files.some((f) => f.path === 'index.html') && !g.files.some((f) => f.path === 'functions/_worker.js'));
  await assert.rejects(generateSite({ prompt: 'x', kind: 'shop', offline: true }), /kind is/);
  assert.equal(suggestSlug('Pão Bom!'), 'pao-bom');
  assert.ok(slugCheck('a--b').error && slugCheck('www').error && slugCheck('ok-name').slug);
});

test('the build: files, injection, redirects, prices and refusals', async () => {
  assert.throws(() => normalizeFiles({ files: [{ path: '../etc/passwd', content: 'x' }] }), /not a file path/);
  assert.throws(() => normalizeFiles({ files: [{ path: '_hermoso/x.js', content: 'x' }] }), /reserved/);
  assert.throws(() => normalizeFiles({ files: [{ path: 'a.exe', content: 'x' }] }), /web files only/);
  assert.throws(() => normalizeFiles({ files: [{ path: 'a.html', content: 'x' }] }), /index\.html/);
  const once = injectHtml('<html><head><meta charset="utf-8"></head><body><form data-hermoso-lead><input name="email"></form><form action="https://elsewhere/x"></form></body></html>', { consent: true, headSnippet: '<script>/*analytics*/</script>' });
  assert.equal(once.forms, 1, 'only the opted-in form is wired');
  const twice = injectHtml(once.html, { consent: true, headSnippet: '<script>/*analytics*/</script>' });
  assert.equal(twice.html, once.html, 'injection is idempotent');
  assert.equal(stripInjected(once.html), '<html><head><meta charset="utf-8"></head><body><form data-hermoso-lead><input name="email"></form><form action="https://elsewhere/x"></form></body></html>');
  await assert.rejects(buildSite({ html: '<p>x</p>', files: [{ path: '_redirects', content: '/a\n' }] }), /_redirects line 1/);
  await assert.rejects(buildSite({ html: '<p>x</p>', files: [{ path: 'hermoso.json', content: '{bad' }] }), /not valid JSON/);
  assert.deepEqual(parsePrices({ payments: { prices: { pro: { name: 'Pro', amount: 1900, currency: 'usd' } } } }).prices, { pro: { name: 'Pro', amount: 1900, currency: 'usd' } });
  assert.ok(parsePrices({ payments: { prices: { pro: { name: 'Pro', amount: 19.99, currency: 'usd' } } } }).errors.length);
  const b = await buildSite({ html: '<p>x</p>', files: [{ path: 'hermoso.json', content: '{"redirects":[{"from":"/x","to":"/","status":302}]}' }] });
  assert.equal(b.settings.backend, false, 'redirects alone do not make a backend');
  assert.equal(b.manifest.redirects.length, 1);
});

test('redirect matching, credential fields and lead cleaning', () => {
  const { rules } = parseRedirects('/blog/:slug /posts/:slug 301\n/old/* /new/:splat 302\n/same /same 301\n');
  assert.deepEqual(matchRedirect('/blog/hi', '?a=1', rules), { status: 301, location: '/posts/hi?a=1' });
  assert.deepEqual(matchRedirect('/old/a/b', '', rules), { status: 302, location: '/new/a/b' });
  assert.equal(matchRedirect('/same', '', rules), null, 'never a redirect to itself');
  assert.equal(credentialFields('<input type="password" name="pw"><input name="card_number"><input name="email">').length, 2);
  const l = leadFields({ 'E-mail': 'X@Example.com', 'Full Name': 'Ana', cvv: '123', _page: '/' });
  assert.deepEqual(l.fields, { email: 'x@example.com', name: 'Ana' });
  assert.ok(leadFields({ name: 'no email' }).error);
});
