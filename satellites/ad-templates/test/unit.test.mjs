import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  listTemplates, getTemplate, loadErrors, renderTemplate, localizeImages, fetchPublic,
  completePhrase, endsDangling, popNeverEndTail, distributeImages, dedupeUrls, preflightCopy, validateSlots,
  endCardPalette, endCardWanted, photoTooSmall, photoPlacement, judgeEgressHost, isPrivateAddr,
  templateChrome, applyTemplateChrome, validateMotionSpec, normalizeCard, CARD_KINDS, resolveFontStack, setAppIcon,
} from '../src/index.mjs';
import { unresolvedHandles } from '../src/templates/custom-html.mjs';

const EXPECTED = ['airdrop-carousel', 'app-ui-tour', 'apple-notes', 'carousel', 'chatgpt-chat', 'custom', 'imessage-cascade',
  'imessage-chat', 'kinetic-type', 'motion', 'myth-vs-fact', 'photo-grid', 'slideshow', 'static-mockup', 'value-prop', 'vignette'];
const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

test('registry loads every template, with no load errors', () => {
  assert.deepEqual(loadErrors(), []);
  const ids = listTemplates().map((t) => t.id).sort();
  for (const id of EXPECTED) assert.ok(ids.includes(id), `missing template ${id}`);
  for (const t of listTemplates()) {
    assert.ok(['video', 'image', 'carousel'].includes(t.kind), `${t.id} kind ${t.kind}`);
    assert.equal(typeof getTemplate(t.id).render, 'function');
    if (t.slots) assert.ok(validateSlots(t.slots), `${t.id} declares malformed slots`);
  }
  assert.equal(getTemplate('nope'), null);
});

test('the AI chat template answers to its alias, names no product in its labels, and its header name is configurable', async () => {
  assert.equal(getTemplate('ai-chat'), getTemplate('chatgpt-chat'));
  assert.deepEqual(listTemplates().find((t) => t.id === 'chatgpt-chat').aliases, ['ai-chat']);
  assert.ok(!listTemplates().some((t) => t.id === 'ai-chat'), 'an alias is not listed as a template of its own');
  for (const t of listTemplates()) assert.doesNotMatch(t.label, /chatgpt|imessage|airdrop|apple/i, `${t.id} label`);
  const { assistantNameOf, DEFAULT_ASSISTANT_NAME } = await import('../src/templates/chatgpt-chat.mjs');
  assert.equal(DEFAULT_ASSISTANT_NAME, 'Assistant');
  assert.equal(assistantNameOf({}), 'Assistant');
  assert.equal(assistantNameOf({ assistantName: '  Nova   AI ' }), 'Nova AI');
});

test('completePhrase never leaves a dangling clause', () => {
  const r = completePhrase('Looks good on any surface you own', { maxChars: 18 });
  assert.ok(r.clamped);
  assert.ok(r.text.length <= 18);
  assert.equal(endsDangling(r.text), false, `"${r.text}" ends dangling`);
  assert.equal(popNeverEndTail('Looks good on any'), 'Looks good');
  assert.equal(completePhrase('Short line', { maxChars: 40 }).text, 'Short line');
});

test('preflightCopy clamps path-addressed slots and reports what it rewrote', () => {
  const cfg = { claims: ['A very long benefit claim that runs on and on past its box', 'Short'] };
  const notes = preflightCopy(cfg, [{ key: 'claim', label: 'claim', maxChars: 20, path: 'claims[]' }]);
  assert.ok(cfg.claims[0].length <= 20);
  assert.equal(endsDangling(cfg.claims[0]), false);
  assert.equal(cfg.claims[1], 'Short');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].slot, 'claim');
});

test('images are spread distinct before any is reused', () => {
  assert.deepEqual(dedupeUrls(['a', 'a', 'b']), ['a', 'b']);
  const d = distributeImages(['a', 'b', 'a', 'c'], 4);
  assert.deepEqual(d.images.slice(0, 3).sort(), ['a', 'b', 'c']);
  assert.equal(d.distinct, 3);
  assert.equal(d.reused, true);
});

test('end card: dark slate lockup, the brand colour is the button, opt-in only', () => {
  const coral = endCardPalette({ color: '#ff6f61' });
  assert.equal(coral.bg, '#141414');
  assert.equal(coral.accent, '#ff6f61');
  const navy = endCardPalette({ color: '#0b1f44' });
  assert.equal(navy.bg, '#0b1f44');
  assert.equal(endCardWanted({}), false);
  assert.equal(endCardWanted({ endCard: { headline: 'x' } }), true);
  assert.equal(endCardWanted({ endCard: { off: true } }), false);
});

test('photo fit: tiny photos are refused, square photos are framed rather than over-cropped', () => {
  assert.equal(photoTooSmall({ w: 200, h: 200 }), true);
  assert.equal(photoTooSmall({ w: 1200, h: 1600 }), false);
  const box = { w: 1080, h: 1920 }, stage = { w: 900, h: 1200 };
  assert.equal(photoPlacement({ w: 2000, h: 2000 }, { box, stage }).mode, 'framed');
  assert.equal(photoPlacement({ w: 1440, h: 2560 }, { box, stage }).mode, 'full');
});

test('egress guard refuses non-public hosts on every spelling', async () => {
  for (const h of ['127.0.0.1', 'localhost', '169.254.169.254', '10.0.0.5', '2130706433', '0x7f000001', '[::1]', 'metadata.internal']) {
    const j = await judgeEgressHost(h);
    assert.equal(j.ok, false, `${h} should be refused`);
  }
  assert.equal(isPrivateAddr('100.64.1.1'), true);
  assert.equal((await judgeEgressHost('example.com', { lookup: publicLookup })).ok, true);
  assert.equal((await judgeEgressHost('evil.test', { lookup: async () => [{ address: '10.1.1.1', family: 4 }] })).ok, false);
});

test('fetchPublic re-checks every redirect hop', async () => {
  const fetchImpl = async (u) => {
    if (u.hostname === 'cdn.example.com') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret.png' } });
    return new Response(Buffer.from('x'), { headers: { 'content-type': 'image/png' } });
  };
  await assert.rejects(fetchPublic('https://cdn.example.com/a.png', { fetchImpl, lookup: publicLookup }), /refusing to fetch 127\.0\.0\.1/);
});

test('localizeImages copies local files, fetches remote pictures and drops broken inline ones', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'adt-loc-'));
  try {
    const src = path.join(dir, 'photo.png');
    await writeFile(src, Buffer.from('89504e470d0a1a0a', 'hex'));
    const out = path.join(dir, 'out');
    const { mkdir } = await import('node:fs/promises'); await mkdir(out);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const fetchImpl = async () => new Response(png, { headers: { 'content-type': 'image/png' } });
    const cfg = {
      heroImage: src,
      endCard: { logo: 'data:image/svg+xml,<svg xmlns=' },
      products: [{ image: 'https://cdn.example.com/p.png', title: 'P' }],
      productImages: ['https://cdn.example.com/p.png'],
      headline: 'https://not-an-image-field.example.com/',
    };
    const { notes } = await localizeImages(cfg, out, { fetchImpl, lookup: publicLookup });
    assert.match(cfg.heroImage, /^\/generated\/asset-[0-9a-f]+\.png$/);
    assert.match(cfg.products[0].image, /^\/generated\/asset-/);
    assert.equal(cfg.productImages[0], cfg.products[0].image, 'the same bytes land in one file');
    assert.equal(cfg.endCard.logo, '');
    assert.equal(cfg.headline, 'https://not-an-image-field.example.com/', 'copy fields are never fetched');
    assert.equal(notes.length, 1);
    assert.equal((await readdir(out)).length, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('renderTemplate refuses unknown templates and incomplete configs before launching Chrome', async () => {
  await assert.rejects(renderTemplate('nope', {}, { chromePath: '/nonexistent' }), /not an ad template/);
  await assert.rejects(renderTemplate('', {}, { chromePath: '/nonexistent' }), /Name a template/);
  await assert.rejects(renderTemplate('apple-notes', {}, { chromePath: '/nonexistent' }), /incomplete/);
});

test('the words a template draws follow the ad language', () => {
  assert.equal(templateChrome('Spanish').delivered, 'Entregado');
  assert.equal(templateChrome('Klingon').language, 'English');
  const cfg = {};
  applyTemplateChrome('imessage-chat', cfg, 'Spanish');
  assert.ok(cfg.chrome, 'a non-English ad carries chrome words');
});

test('motion spec and overlay cards refuse a bad field by name', () => {
  assert.throws(() => validateMotionSpec({ scenes: 'nope' }), /scenes/);
  assert.ok(CARD_KINDS.length > 5);
  assert.throws(() => normalizeCard("numbered_list", { items: [] }), /numbered_list: items/);
});

test('custom designs: unresolved chat handles are named before render', () => {
  const left = unresolvedHandles('<img src="attachment://1"><img src="L5">');
  assert.ok(left.includes('attachment://1'));
  assert.ok(left.includes('L5'));
  assert.deepEqual(unresolvedHandles('<img src="https://x.test/a.png">'), []);
});

test('font map resolves a brand stack with a system fallback', () => {
  const fs = resolveFontStack(['Inter', 'Lato']);
  assert.equal(fs.display, 'Inter');
  assert.equal(fs.body, 'Lato');
  assert.equal(resolveFontStack([]), null);
});

test('app icons are opt-in data URIs', async () => {
  const { APP_ICON } = await import('../src/lib/app-icons.mjs');
  assert.equal(APP_ICON.apple_messages, undefined, 'no third-party icon ships by default');
  setAppIcon('apple_messages', 'https://not-a-data-uri.test/x.png');
  assert.equal(APP_ICON.apple_messages, undefined);
  setAppIcon('apple_messages', 'data:image/png;base64,AAAA');
  assert.equal(APP_ICON.apple_messages, 'data:image/png;base64,AAAA');
  setAppIcon('apple_messages', null);
  assert.equal(APP_ICON.apple_messages, undefined);
});

test('no third-party artwork or sound ships in the package', () => {
  const root = path.resolve(import.meta.dirname, '../src/assets');
  assert.equal(existsSync(path.join(root, 'sfx')), false);
});
