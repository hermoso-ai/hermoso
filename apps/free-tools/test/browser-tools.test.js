import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../src/browser-tools.js';

test('UTM builder tags, normalises and adds a scheme', () => {
  const u = B.buildUtm({ url: 'example.com/shop?x=1', source: 'Facebook', medium: 'paid social', campaign: 'Spring Launch' });
  const p = new URL(u);
  assert.equal(p.origin, 'https://example.com');
  assert.equal(p.searchParams.get('x'), '1');
  assert.equal(p.searchParams.get('utm_source'), 'facebook');
  assert.equal(p.searchParams.get('utm_medium'), 'paid_social');
  assert.equal(p.searchParams.get('utm_campaign'), 'spring_launch');
  assert.equal(p.searchParams.has('utm_term'), false);
  assert.throws(() => B.buildUtm({ url: '' }), /link/);
});

test('UTM builder replaces old tags instead of duplicating them', () => {
  const u = B.buildUtm({ url: 'https://a.com/?utm_source=old&utm_term=k', source: 'new' });
  const p = new URL(u);
  assert.deepEqual(p.searchParams.getAll('utm_source'), ['new']);
  assert.equal(p.searchParams.has('utm_term'), false);
});

test('character counter counts emoji as one and flags limits', () => {
  assert.equal(B.charLength('héllo \u{1F600}'), 7);
  const r = B.countChars('x'.repeat(31));
  const g = r.rows.find((x) => x.platform === 'Google search ads' && x.field === 'Headline');
  assert.equal(g.status, 'Too long');
  const fb = r.rows.find((x) => x.field === 'Primary text');
  assert.equal(fb.status, 'Fits');
  assert.equal(B.countChars('').words, 0);
});

test('aspect info simplifies and crops', () => {
  const r = B.aspectInfo({ width: 1920, height: 1080, ratio: '9:16' });
  assert.equal(r.simplified, '16:9');
  assert.deepEqual([r.crop.width, r.crop.height], [608, 1080]);
  assert.ok(r.fits.find((p) => p.id === 'landscape').sameShape);
  assert.equal(B.aspectInfo({ width: 1000, height: 1000, ratio: '' }).crop, undefined);
  assert.throws(() => B.aspectInfo({ width: 0, height: 5 }));
  assert.throws(() => B.parseRatio('wide'));
});

test('hook and headline formulas fill every slot', () => {
  const hooks = B.hookFormulas({ product: 'the desk', audience: 'remote workers', benefit: 'work pain free', pain: 'sit hunched' });
  assert.equal(hooks.length, B.HOOK_TEMPLATES.length);
  for (const h of hooks) assert.ok(!/[{}]/.test(h) && /^[A-Z0-9]/.test(h), h);
  assert.ok(hooks.some((h) => h.includes('remote workers')));
  const heads = B.headlineFormulas({ product: 'the desk' });
  for (const h of heads) assert.ok(!/[{}]/.test(h), h);
});

test('hashtag cleaner removes duplicates and junk, respects a max', () => {
  const r = B.cleanHashtags('#Fitness #fitness gym, #HomeWorkout!! ## #123', { max: 2 });
  assert.deepEqual(r.tags, ['#Fitness', '#gym']);
  assert.deepEqual(r.dropped, ['#HomeWorkout']);
  assert.equal(r.text, '#Fitness #gym');
});

test('CTA picker falls back to sales', () => {
  assert.ok(B.ctaFor('leads').button.includes('Sign up'));
  assert.deepEqual(B.ctaFor('nope'), B.CTAS.sales);
});

test('A/B test finds a clear winner and refuses bad numbers', () => {
  const r = B.abTest({ aVisitors: 10000, aConversions: 200, bVisitors: 10000, bConversions: 300 });
  assert.equal(r.winner, 'B');
  assert.ok(r.confidence > 0.99);
  assert.ok(Math.abs(r.lift - 0.5) < 1e-9);
  const even = B.abTest({ aVisitors: 100, aConversions: 10, bVisitors: 100, bConversions: 11 });
  assert.equal(even.winner, null);
  assert.throws(() => B.abTest({ aVisitors: 10, aConversions: 20, bVisitors: 10, bConversions: 1 }));
});

test('script timer estimates seconds', () => {
  const r = B.scriptTimer(Array(75).fill('word').join(' '), 150);
  assert.equal(r.seconds, 30);
  assert.ok(r.fits.find((f) => f.seconds === 30).fits);
  assert.ok(!r.fits.find((f) => f.seconds === 15).fits);
});

test('colour grade is deterministic, keeps alpha and natural is identity', () => {
  const src = new Uint8ClampedArray([10, 120, 240, 255, 200, 50, 90, 128]);
  const same = B.gradePixels(src, 2, 1, B.gradeValues('natural'));
  assert.deepEqual([...same], [...src]);
  const a = B.gradePixels(src, 2, 1, B.gradeValues('mono'));
  const b = B.gradePixels(src, 2, 1, B.gradeValues('mono'));
  assert.deepEqual([...a], [...b]);
  assert.equal(a[7], 128);
  assert.equal(B.gradeValues('warm', { contrast: 40 }).contrast, 40);
});

test('safe zone rectangle sits inside the frame', () => {
  for (const k of Object.keys(B.SAFE_ZONES)) {
    const r = B.safeRect(k);
    assert.ok(r.x > 0 && r.y > 0 && r.x + r.w < 1080 && r.y + r.h < 1920, k);
  }
});
