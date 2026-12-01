import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  capChunks, buildSrt, srtTime, captionLook, captionForceStyle, styleBoundError, subtitlesFilter, assColour, buildAss,
  highlightCues, burnFace, resolveTextStyle, cssColor, groupWordsIntoCues, normalizeWordTimes, resolveWordAnchor,
  normalizeSubtitleCues, readableCues, cuesKeepEveryWord, alignScriptToWords, actLevelPlan, parseLoudness,
  cropFilters, slackFractions, coverScale, subjectFraction, parseSubject, bedGainDb, needsFaststart, ffGraph,
  placeCues, captionBand, parseClearance, CLEARANCE_SCHEMA, speechCaptionCues, clipCaptionCues, parseTimedTranscript, aspectRatioValue, chooseShot,
  shotFilter, silentTailWords, CAP_MAX_CHARS, CAP_MAX_WORDS, SRT_TOP_TAG, ASS_PLAY_RES_Y,
} from '../src/index.mjs';

test('capChunks honours both caps and never drops a word', () => {
  const t = 'this is a much longer caption line than any single cue should ever hold supercalifragilisticexpialidociouswordthatisverylong';
  const parts = capChunks(t);
  for (const p of parts) {
    assert.ok(p.split(' ').length <= CAP_MAX_WORDS);
    assert.ok(p.length <= CAP_MAX_CHARS || !p.includes(' '), `over cap: ${p}`);
  }
  assert.equal(parts.join(' '), t);
});

test('srtTime formats and clamps', () => {
  assert.equal(srtTime(3725.5), '01:02:05,500');
  assert.equal(srtTime(-2), '00:00:00,000');
  assert.equal(srtTime(NaN), '00:00:00,000');
});

test('buildSrt numbers, times, upper-cases Unicode, keeps the top tag un-cased, skips empty/backwards cues', () => {
  const s = buildSrt([
    { text: 'straße  ist', start: 0, end: 1.2 },
    { text: '', start: 1, end: 2 },
    { text: 'backwards', start: 3, end: 2 },
    { text: 'moved up', start: 2, end: 3, place: 'top' },
  ]);
  assert.match(s, /^1\n00:00:00,000 --> 00:00:01,200\nSTRASSE IST\n/);
  assert.ok(s.includes(`2\n00:00:02,000 --> 00:00:03,000\n${SRT_TOP_TAG}MOVED UP`));
  assert.ok(!s.includes('BACKWARDS'));
  assert.match(buildSrt([{ text: 'Keep case', start: 0, end: 1 }], { uppercase: false }), /Keep case/);
});

test('captionLook: one size for the track, shrinks for long lines, never under the floor', () => {
  const short = captionLook('standalone', { w: 1080, h: 1920, texts: ['hi'] });
  const long = captionLook('faceless', { w: 1080, h: 1920, texts: ['a much much much longer single caption line here'] });
  assert.equal(short.emPx, Math.trunc(1920 * 0.026));
  assert.ok(long.emPx < short.emPx);
  assert.ok(long.emPx >= Math.max(14, Math.round(1920 * 0.02)));
  assert.equal(short.marginv, Math.round(0.17 * ASS_PLAY_RES_Y));
  assert.equal(captionLook('ugc', { texts: ['Привет'] }).face, 'montserrat');
  assert.equal(captionLook('ugc', { texts: ['Hello'] }).face, 'metropolis');
  assert.match(captionForceStyle('ugc'), /FontName=HM Burn Metropolis 800/);
});

test('styling bounds are refused with the alternative named', () => {
  assert.match(styleBoundError({ marginv: 95 }), /mid-frame/);
  assert.match(styleBoundError({ fontsize: 60 }), /cover the picture/);
  assert.equal(styleBoundError({ marginv: 40, fontsize: 13 }), '');
  assert.throws(() => subtitlesFilter('/tmp/x.srt', { marginv: 95 }), /mid-frame/);
});

test('subtitlesFilter escapes the path and always hands libass the fonts dir', () => {
  const f = subtitlesFilter("/tmp/we:ird,path's.srt", {});
  assert.match(f, /^subtitles=filename=\/tmp\/we\\:ird\\,path\\'s\.srt:fontsdir=/);
  assert.match(f, /force_style='/);
  const a = subtitlesFilter('/tmp/x.ass');
  assert.ok(!a.includes('force_style'));
});

test('assColour is BGR with inverted alpha', () => {
  assert.equal(assColour('#112233'), '&H00332211&');
  assert.equal(assColour('#fff'), '&H00FFFFFF&');
  assert.equal(assColour('#11223380'), '&H7F332211&');
});

test('text styles: presets, overrides, refusals by name', () => {
  const s = resolveTextStyle({ preset: 'bold', color: 'tomato', size: '60px', position: 0.3 });
  assert.equal(s.color, '#ff6347');
  assert.equal(s.size, 0.0313);
  assert.equal(s.position, 0.3);
  assert.throws(() => resolveTextStyle({ preset: 'nope' }), /Unknown text style/);
  assert.throws(() => resolveTextStyle({ preset: 'pill', color: 'notacolor', weight: 1200 }), /weight, color/);
  assert.equal(resolveTextStyle(null), null);
  assert.equal(cssColor('rgb(255, 0, 0)'), '#ff0000');
  assert.equal(cssColor('hsl(120, 100%, 50%)'), '#00ff00');
  assert.equal(burnFace('sans', 760).family, 'HM Burn Sans 800');
});

test('buildAss: one style per look, emphasis and tiles become override tags', () => {
  const keyword = resolveTextStyle('keyword');
  const tiles = resolveTextStyle('tiles');
  const ass = buildAss([
    { text: 'the [best] part', start: 0, end: 1, look: keyword },
    { text: 'two words', start: 1, end: 2, look: tiles },
  ], { w: 1080, h: 1920 });
  assert.match(ass, /PlayResX: 1080/);
  assert.equal((ass.match(/^Style: /gm) || []).length, 2);
  assert.match(ass, /\\c&H3DFFC6/);
  assert.equal((ass.match(/^Dialogue: /gm) || []).length, 1 + 2);
});

test('word timings: normalised, grouped into short clause-bound phrases, anchors resolve', () => {
  const { words } = normalizeWordTimes({ words: [
    { word: 'I', start: 0.1, end: 0.2 }, { word: ' ', start: 0.2, end: 0.25 }, { word: '(laughs)', start: 0.2, end: 0.25 },
    { text: 'lost', start: 0.25, end: 0.5 }, { text: 'three', start: 0.55, end: 0.7 }, { text: 'hundred', start: 0.7, end: 0.95 },
    { text: 'ads.', start: 1.0, end: 1.3 }, { text: 'Then', start: 2.0, end: 2.2 }, { text: 'nothing', start: 2.25, end: 2.7 },
  ] });
  assert.equal(words.length, 7);
  const cues = groupWordsIntoCues(words);
  assert.equal(cues[0].text, 'I lost 300 ads');
  assert.equal(cues[1].text, 'Then nothing');
  assert.ok(cues[0].end <= cues[1].start);
  assert.equal(resolveWordAnchor(words, { afterWord: '300 ads' }).time, 1.3);
  assert.throws(() => resolveWordAnchor(words, { atWord: 'banana' }), /not said/);
});

test('highlightCues lights one word per sub-line and keeps the words', () => {
  const [c] = groupWordsIntoCues([{ word: 'go', start: 0, end: 0.3 }, { word: 'now', start: 0.35, end: 0.7 }], { withUnits: true });
  const lit = highlightCues([c], { color: '#ff0000' });
  assert.equal(lit.length, 2);
  assert.equal(lit[0].text, '<font color="#ff0000">go</font> now');
  assert.equal(lit[1].text, 'go <font color="#ff0000">now</font>');
});

test('silentTailWords trims only words said over silence at the end', () => {
  const words = [{ word: 'hello', start: 0, end: 0.4 }, { word: 'you', start: 0.9, end: 1.0 }];
  const env = Array.from({ length: 110 }, (_, i) => (i < 45 ? -12 : -80));
  const r = silentTailWords(words, env);
  assert.deepEqual(r.words.map((w) => w.word), ['hello']);
  assert.deepEqual(r.dropped.map((w) => w.word), ['you']);
});

test('caller cues: refused by name, never altered', () => {
  assert.deepEqual(normalizeSubtitleCues([{ text: ' NoOoOo!! ', start: 1, end: 2 }, { text: 'a', start: 0, end: 0.5 }]),
    [{ text: 'a', start: 0, end: 0.5 }, { text: 'NoOoOo!!', start: 1, end: 2 }]);
  assert.throws(() => normalizeSubtitleCues([{ text: 'hi 🎉', start: 0, end: 1 }]), /emoji/);
  assert.throws(() => normalizeSubtitleCues([{ text: 'a', start: 0, end: 1 }, { text: 'b', start: 0.5, end: 2 }]), /before cue 1 ends/);
  assert.throws(() => normalizeSubtitleCues([{ text: '{x}', start: 0, end: 1 }]), /styling code/);
});

test('readable cues are lossless and within bounds', () => {
  const line = 'Most people never check this one setting, and it costs them hours every single week.';
  const al = alignScriptToWords([], ['x'].slice(1), {});
  assert.deepEqual(al.words, []);
  const toks = line.split(' ');
  const words = toks.map((w, i) => ({ word: w, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const { cues } = readableCues(words);
  assert.ok(cuesKeepEveryWord(cues, [line]));
  for (const c of cues) assert.ok(c.text.split(' ').length <= 4 && c.text.length <= 42);
});

test('script spelling over audio timing: a mis-heard word is replaced by what was written', () => {
  const heard = [{ word: 'bit', start: 0, end: 0.2 }, { word: 'pruney', start: 0.25, end: 0.6 }, { word: 'though', start: 0.65, end: 0.9 }];
  const cues = speechCaptionCues(heard, 'Bit pricey though');
  assert.equal(cues.map((c) => c.text).join(' '), 'Bit pricey though');
  assert.deepEqual(speechCaptionCues([], 'anything'), []);
});

test('sentence-timed transcript → clip-relative cues, none for an empty window', () => {
  const lines = parseTimedTranscript('00:03 So here is the thing. [MUSIC] 00:09 Nobody tells you this part.\n00:20 Later.');
  assert.deepEqual(lines.map((l) => l.at), [3, 9, 20]);
  const cues = clipCaptionCues(lines, 2, 12);
  assert.ok(cues.length > 0 && cues[0].start >= 0);
  assert.ok(cues.every((c) => !/MUSIC|00:09/.test(c.text)));
  assert.deepEqual(clipCaptionCues(lines, 30, 40), []);
});

test('act loudness plan: one constant gain per act, peak-limited, quiet acts never over-lifted', () => {
  const p = actLevelPlan([{ i: -17, tp: -3 }, { i: -23.1, tp: -9 }]);
  assert.equal(p.changed, true);
  assert.equal(p.level, -16);
  assert.deepEqual(p.gains, [1, 7.1]);
  const peaky = actLevelPlan([{ i: -20, tp: -0.5 }, { i: -26, tp: -6 }]);
  assert.equal(peaky.level, -21.5);
  assert.equal(actLevelPlan([{ i: -16, tp: -3 }, { i: -16.5, tp: -3 }]).changed, false);
  assert.equal(actLevelPlan([{ i: -16, tp: -3 }, { i: null, tp: null }]).changed, false);
  assert.deepEqual(parseLoudness('junk {"input_i":"-23.4","input_tp":"-5.1"}'), { i: -23.4, tp: -5.1 });
  assert.equal(parseLoudness('{"input_i":"-inf"}'), null);
});

test('reframe maths: crop window from a subject, clamped, centre is the plain chain', () => {
  const geo = coverScale(1920, 1080, 1080, 1920);
  assert.equal(Math.round(geo.slackW), 2333);
  const f = slackFractions({ x: 0.2, y: 0.5 }, geo, 1080, 1920);
  assert.ok(f.fx > 0 && f.fx < 0.5);
  assert.equal(f.fy, 0.5);
  assert.deepEqual(cropFilters(1080, 1920, null), ['scale=1080:1920:force_original_aspect_ratio=increase', 'crop=1080:1920', 'setsar=1']);
  assert.match(cropFilters(1080, 1920, { fx: 2, fy: -1 })[1], /\*1\.0000:\(in_h-out_h\)\*0\.0000$/);
  assert.equal(parseSubject({ found: true, x: 50, y: 50 }), null);
});

test('reframe degrades to centre on every failure', async () => {
  const base = { srcW: 1920, srcH: 1080, outW: 1080, outH: 1920, start: 0, end: 5 };
  assert.equal((await subjectFraction({ ...base })).why, 'no-vision');
  assert.equal((await subjectFraction({ ...base, sample: async () => { throw new Error('x'); }, ask: async () => ({}) })).why, 'sample-failed');
  assert.equal((await subjectFraction({ ...base, sample: async () => [{}], ask: async () => ({ found: false }) })).why, 'no-subject');
  const ok = await subjectFraction({ ...base, sample: async () => [{}], ask: async () => ({ found: true, x: 0.15, y: 0.4, what: 'man' }) });
  assert.equal(ok.why, 'subject');
  assert.equal((await subjectFraction({ ...base, srcW: 1080, srcH: 1920 })).why, 'no-slack');
});

test('music bed gain: ~14 dB under the speech, only ever turned down', () => {
  assert.equal(bedGainDb(-20, -20), -14);
  assert.equal(bedGainDb(-31, -8), -37);
  assert.equal(bedGainDb(-10, -60), 0);
  assert.ok(Math.abs(bedGainDb(-20, -20, 0.2) - (-14 + 6.0206)) < 0.01);
  assert.equal(bedGainDb(-20, -20, 5), bedGainDb(-20, -20, 0.2));
});

test('small helpers', () => {
  assert.equal(needsFaststart([{ type: 'ftyp' }, { type: 'mdat' }, { type: 'moov' }]), true);
  assert.equal(needsFaststart([{ type: 'ftyp' }, { type: 'moov' }, { type: 'mdat' }]), false);
  assert.equal(ffGraph(';[0:v]null[v];  '), '[0:v]null[v]');
  assert.ok(Math.abs(aspectRatioValue('9:16') - 0.5625) < 1e-9);
  assert.throws(() => aspectRatioValue('wide'));
  assert.equal(chooseShot({}).move, 'in');
  assert.equal(chooseShot({ lastMove: 'in' }).move, 'offset');
  assert.equal(shotFilter({ scale: 1.2, anchor: { x: 0.5, y: 0.33 } }, 1080, 1920), 'crop=900:1600:90:106,scale=1080:1920,setsar=1');
});

test('caption clearance moves a line off a face, keeps it low when clear', () => {
  const geom = { w: 1080, h: 1920, marginv: 59, fontsize: 13 };
  const band = captionBand('hello there', { ...geom });
  const face = { start: 0, end: 2, box: { x0: 0.3, y0: band.y0 - 0.01, x1: 0.7, y1: band.y1 + 0.01 } };
  const r = placeCues([{ text: 'hello there', start: 0, end: 1 }, { text: 'later', start: 3, end: 4 }], [face], geom);
  assert.equal(r.cues[0].place, 'top');
  assert.equal(r.cues[1].place, undefined);
  assert.equal(r.moved, 1);
});

test('caption clearance reads a standard JSON Schema answer: box is [left, top, right, bottom] on 0-1000', () => {
  assert.equal(CLEARANCE_SCHEMA.type, 'object');
  const boxes = parseClearance({ frames: [{ frame: 1, regions: [{ kind: 'face', box: [300, 600, 700, 900] }, { kind: 'hand', box: [0, 0, 10, 10] }] }] }, 1);
  assert.deepEqual(boxes, [[{ kind: 'face', x0: 0.3, y0: 0.6, x1: 0.7, y1: 0.9 }]]);
});

test('[emphasis] markers are dropped wherever they are not drawn as emphasis', () => {
  const cues = [{ text: 'Coffee still [hot] at lunch', start: 0, end: 1 }];
  assert.match(buildSrt(cues, { uppercase: false }), /\nCoffee still hot at lunch\n/);
  const plain = buildAss(cues, { look: resolveTextStyle('punch'), w: 1080, h: 1920 });
  assert.ok(!/\[hot\]/.test(plain) && /hot/.test(plain), 'a look without emphasis draws the word, not the brackets');
  const lit = buildAss(cues, { look: resolveTextStyle('keyword'), w: 1080, h: 1920 });
  assert.ok(!/\[hot\]/.test(lit) && /hot/.test(lit), 'a look with emphasis styles the word and drops the brackets');
});
