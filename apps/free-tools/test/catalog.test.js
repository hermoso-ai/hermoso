import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, KINDS, SECTIONS, publicCatalog, toolBySlug } from '../src/catalog.js';

const TYPES = ['text', 'textarea', 'url', 'image', 'select', 'number'];

test('about fifty tools with unique slugs', () => {
  assert.ok(TOOLS.length >= 45 && TOOLS.length <= 60, `got ${TOOLS.length}`);
  const slugs = TOOLS.map((t) => t.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('every row is complete and its run matches its kind', () => {
  for (const t of TOOLS) {
    const at = `(${t.slug})`;
    assert.ok(t.title && t.short, `title and short ${at}`);
    assert.ok(SECTIONS.includes(t.section), `section ${at}`);
    assert.ok(KINDS.includes(t.kind), `kind ${at}`);
    assert.ok(Array.isArray(t.inputs) && t.inputs.length > 0, `inputs ${at}`);
    assert.ok(t.inputs.some((i) => i.required), `at least one required input ${at}`);
    const names = t.inputs.map((i) => i.name);
    assert.equal(new Set(names).size, names.length, `unique input names ${at}`);
    for (const i of t.inputs) {
      assert.ok(i.name && i.label && TYPES.includes(i.type), `input ${i.name} ${at}`);
      if (i.type === 'select') assert.ok(Array.isArray(i.options) && i.options.length && i.options.every((o) => typeof o.value === 'string' && o.label), `options ${i.name} ${at}`);
    }
    const r = t.run;
    if (t.kind === 'browser') assert.equal(typeof r, 'function', at);
    if (t.kind === 'text') { assert.equal(typeof r.system, 'string', at); assert.equal(typeof r.user, 'function', at); }
    if (t.kind === 'image') { assert.equal(typeof r.prompt, 'function', at); assert.equal(typeof r.refs, 'function', at); assert.ok(r.aspect, at); }
    if (t.kind === 'video') { assert.equal(typeof r.prompt, 'function', at); assert.ok(r.refImage, at); assert.ok(r.durationSeconds > 0, at); assert.ok(r.aspect, at); }
  }
});

test('every kind is represented, with 10 to 15 browser tools', () => {
  const by = Object.fromEntries(KINDS.map((k) => [k, TOOLS.filter((t) => t.kind === k).length]));
  for (const k of KINDS) assert.ok(by[k] > 0, k);
  assert.ok(by.browser >= 10 && by.browser <= 15, `browser ${by.browser}`);
});

test('AI prompts build from sample inputs', () => {
  for (const t of TOOLS.filter((x) => x.kind !== 'browser')) {
    const sample = {};
    for (const i of t.inputs) sample[i.name] = i.type === 'image' ? 'https://example.com/a.png' : i.type === 'select' ? i.options[0].value : 'sample';
    const p = t.kind === 'text' ? t.run.user(sample) : t.run.prompt(sample);
    assert.ok(typeof p === 'string' && p.length > 20 && !p.includes('undefined'), t.slug);
  }
});

test('the public catalog has no functions and round-trips through JSON', () => {
  const pub = publicCatalog();
  assert.equal(pub.length, TOOLS.length);
  assert.deepEqual(JSON.parse(JSON.stringify(pub)), pub);
  assert.ok(!JSON.stringify(pub).includes('=>'));
  assert.equal(toolBySlug('nope'), null);
});
