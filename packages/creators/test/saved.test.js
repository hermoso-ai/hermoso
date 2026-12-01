import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSavedCreators, normTags } from '../src/saved.js';
import { createOptOutList } from '../src/optout.js';
import { memoryStore } from '../src/util.js';
import { recordHooks } from './helpers.js';

const row = (handle, extra = {}) => ({ platform: 'tiktok', handle, name: handle, followers: 1000, medianPlays: 5000, posts: 2, ...extra });

test('save, re-save (refresh keeps notes and tags), update, get, delete — with audit events', async () => {
  const { events, restore } = recordHooks();
  try {
    let t = 1000;
    const saved = createSavedCreators({ optOut: createOptOutList(), now: () => t });
    const a = await saved.save(row('fern.fit'), { notes: 'great hooks', tags: ['Fitness', '#ugc', 'fitness'], niche: 'protein' });
    assert.equal(a.created, true);
    assert.deepEqual(a.creator.tags, ['fitness', 'ugc']);
    assert.equal(a.creator.niche, 'protein');
    t = 2000;
    const b = await saved.save(row('Fern.Fit', { followers: 2500 }));
    assert.equal(b.created, false);
    assert.equal(b.creator.followers, 2500, 'new numbers win');
    assert.equal(b.creator.notes, 'great hooks', 'the brand\'s notes are kept');
    assert.deepEqual(b.creator.tags, ['fitness', 'ugc']);
    const u = await saved.update('tiktok:fern.fit', { addTags: 'shortlist', removeTags: ['ugc'], status: 'Contacted' });
    assert.deepEqual(u.creator.tags, ['fitness', 'shortlist']);
    assert.equal(u.creator.status, 'contacted');
    assert.equal((await saved.get({ platform: 'tiktok', handle: 'fern.fit' })).status, 'contacted');
    assert.equal((await saved.get(a.creator.id)).key, 'tiktok:fern.fit');
    assert.deepEqual(await saved.delete('tiktok:fern.fit'), { deleted: true });
    assert.deepEqual(await saved.delete('tiktok:fern.fit'), { deleted: false });
    await assert.rejects(() => saved.update('tiktok:fern.fit', { notes: 'x' }), (e) => e.code === 'not_found');
    const types = events.filter((e) => e[0] === 'audit').map((e) => e[1].type);
    assert.deepEqual(types, ['creators.saved.add', 'creators.saved.refresh', 'creators.saved.update', 'creators.saved.delete']);
  } finally { restore(); }
});

test('list filters by tag, platform, status and text, newest first; tags() counts', async () => {
  let t = 0;
  const saved = createSavedCreators({ optOut: createOptOutList(), now: () => ++t });
  await saved.save(row('one'), { tags: ['beauty'], notes: 'warm intro' });
  await saved.save({ ...row('two'), platform: 'youtube' }, { tags: ['beauty', 'video'] });
  await saved.save(row('three'), { tags: ['food'] });
  assert.deepEqual((await saved.list()).map((r) => r.handle), ['three', 'two', 'one']);
  assert.deepEqual((await saved.list({ tag: 'beauty' })).map((r) => r.handle), ['two', 'one']);
  assert.deepEqual((await saved.list({ tags: ['beauty', 'video'] })).map((r) => r.handle), ['two']);
  assert.deepEqual((await saved.list({ platform: 'youtube' })).map((r) => r.handle), ['two']);
  assert.deepEqual((await saved.list({ q: 'warm' })).map((r) => r.handle), ['one']);
  assert.deepEqual(await saved.tags(), [{ tag: 'beauty', count: 2 }, { tag: 'food', count: 1 }, { tag: 'video', count: 1 }]);
});

test('an opted-out creator cannot be saved, and one who opts out later disappears from the list', async () => {
  const optOut = createOptOutList();
  const saved = createSavedCreators({ optOut, store: memoryStore() });
  await optOut.add({ email: 'no@example.com' });
  await assert.rejects(() => saved.save(row('quiet', { email: 'no@example.com' })), (e) => e.code === 'opted_out');
  await saved.save(row('later.leaver'));
  assert.equal((await saved.list()).length, 1);
  await optOut.add({ handle: 'later.leaver' });
  assert.equal((await saved.list()).length, 0);
  assert.equal(await saved.get('tiktok:later.leaver'), null);
});

test('the saved list requires the opt-out list, and tags are bounded', () => {
  assert.throws(() => createSavedCreators({}), (e) => e.code === 'optout_missing');
  assert.throws(() => normTags(Array.from({ length: 21 }, (_, i) => `t${i}`)), (e) => e.code === 'too_many_tags');
});
