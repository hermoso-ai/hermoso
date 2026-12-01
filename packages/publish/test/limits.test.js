import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textRefusal, textLength, assertText, TEXT_CAPS } from '../src/limits.js';

test('a field at the cap passes and one over is refused with how much to cut', () => {
  assert.equal(textRefusal('linkedin.commentary', 'a'.repeat(3000)), null);
  const r = textRefusal('linkedin.commentary', 'a'.repeat(3200));
  assert.match(r, /is 3200 characters/);
  assert.match(r, /Shorten it by 200 characters/);
  assert.match(r, /Nothing was published\.$/);
});

test('our own ceiling is never attributed to the platform', () => {
  assert.equal(TEXT_CAPS['linkedin.commentary'].whose, 'ours');
  assert.doesNotMatch(textRefusal('linkedin.commentary', 'a'.repeat(3001)), /LinkedIn allows/);
  assert.match(textRefusal('instagram.caption', 'a'.repeat(2201)), /Instagram allows 2200/);
});

test('characters are code points, so an emoji counts once', () => {
  assert.equal(textLength('👍👍'), 2);
  assert.equal(textRefusal('threads.post', '👍'.repeat(500)), null);
});

test('Bluesky counts graphemes: a family emoji is one character', () => {
  assert.equal(textLength('👨‍👩‍👧', 'graphemes'), 1);
  assert.equal(textRefusal('bluesky.post', '👨‍👩‍👧'.repeat(300)), null);
});

test('a byte cap explains the gap between characters and bytes', () => {
  const r = textRefusal('google_business.reviewReply', 'あ'.repeat(1400));
  assert.match(r, /4200 bytes/);
  assert.match(r, /1400 characters/);
});

test('singular unit word when one over', () => {
  assert.match(textRefusal('pinterest.title', 'a'.repeat(101)), /Shorten it by 1 character\./);
});

test('assertText throws a user-input error marked as nothing published', () => {
  assert.throws(() => assertText('x.post', 'a'.repeat(25001)), (e) => e.userInput && e.publishedNothing && e.code === 'TEXT_TOO_LONG');
});

test('an unknown cap key is a programming error, not a pass', () => {
  assert.throws(() => textRefusal('nope.field', 'x'), /no cap registered/);
});

test('the source text is never modified by a check', () => {
  const s = 'a'.repeat(3200);
  textRefusal('linkedin.commentary', s);
  assert.equal(s.length, 3200);
});
