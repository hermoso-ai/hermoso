
import { readFile } from 'node:fs/promises';
import { resolveContext } from '../context.mjs';
import { withHold, genVoice } from '../media.mjs';
import { composeProofPoints, appendEndCard } from './proof-points.mjs';
import { runPostEdit, POST_EDIT_OPS, layoutOpSpec, musicOpSpec, voiceoverOpSpec, postEditPlanRefusal } from './post-edit.mjs';
import { layoutRefs } from './shorts-layouts.mjs';
import { localFile, publish, tempDir, probeMedia, contentTypeOf } from './io.mjs';

export { POST_EDIT_OPS };

/** The Chrome binary the HTML steps use: ctx.chromePath, else CHROME_PATH / PUPPETEER_EXECUTABLE_PATH. */
export function chromePathOf(ctx) {
  return ctx?.chromePath || process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || '';
}

const sniffMime = (buf, fallback) => {
  const head = buf.slice(0, 300).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<?xml') || head.startsWith('<svg') || head.slice(0, 120).includes('<svg') ? 'image/svg+xml' : fallback;
};

/** A logo as a data: URI (inline, so Chrome never races a network fetch). '' when it cannot be read. */
export async function logoDataUri(ctx, logo, dir) {
  const s = String(logo || '');
  if (!s) return '';
  if (s.startsWith('data:')) return s;
  try {
    const p = await localFile(ctx, s, { dir, maxBytes: 8 * 1024 * 1024 });
    const buf = await readFile(p);
    return `data:${sniffMime(buf, contentTypeOf(p))};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * @param {object} input { video, pills?, header, sub, points[], accent, grain?, intensity ('default'|'strong'),
 *                         endcard?, brandName, domain, logo, endcardSeconds }
 */
export async function finishVideo(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const pillsOn = input.pills !== false && input.pillsOn !== false && (input.pills === true || input.pillsOn === true || !!input.header);
  const grain = !!input.grain;
  const endcard = !!input.endcard;
  if (!pillsOn && !grain && !endcard) throw Object.assign(new Error('Nothing to apply: turn on the proof pills, the film-grain finish, or the end card.'), { status: 400 });
  const header = clip(input.header, 40), sub = clip(input.sub, 44);
  const points = (Array.isArray(input.points) ? input.points : []).map((p) => clip(p, 44)).filter(Boolean).slice(0, 4);
  if (pillsOn && (!header || !points.length)) throw Object.assign(new Error('The proof-points overlay needs a header and 1-4 proof points.'), { status: 400 });
  const accent = /^#[0-9a-f]{6}$/i.test(String(input.accent || '')) ? input.accent : '';
  const chromePath = chromePathOf(ctx);
  if ((pillsOn || endcard) && !chromePath) throw Object.assign(new Error('Pills and end cards need headless Chrome (set CHROME_PATH).'), { status: 501 });

  return withHold(ctx, { op: 'finish_video', units: { passes: 1 } }, async () => {
    const dir = await tempDir(ctx, 'finish-');
    let cur = await localFile(ctx, input.video || input.videoUrl, { dir });
    let durationSeconds = 0;
    if (pillsOn || grain) {
      const out = await composeProofPoints({ videoPath: cur, header, sub, points, accent, grain, intensity: input.intensity === 'strong' ? 'strong' : 'default', pills: pillsOn, chromePath, genDir: dir });
      cur = out.videoPath; durationSeconds = out.durationSeconds || 0;
    }
    if (endcard) {
      const out = await appendEndCard({ videoPath: cur, brandName: clip(input.brandName, 40), domain: clip(input.domain, 60),
        logo: await logoDataUri(ctx, input.logo, dir), accent, seconds: +input.endcardSeconds || 3, chromePath, genDir: dir });
      cur = out.videoPath; durationSeconds = out.durationSeconds || durationSeconds;
    }
    if (!durationSeconds) durationSeconds = (await probeMedia(cur)).durationSeconds;
    return {
      video: await publish(ctx, cur, { kind: 'video' }), durationSeconds,
      applied: [pillsOn && 'proof pills', grain && 'film grain', endcard && 'end card'].filter(Boolean),
    };
  });
}

/**
 * Run a post-production plan.
 * @param {object} input { video, ops: [{op, ...}], brand: {name, domain, logo, accent} }
 *   Every media reference inside an op (a timeline segment's url, a join's clips, a music track link, a layout picture)
 *   is resolved to a local file first: pass `resolve(url) -> localPath` in ctx to customise it.
 * @param {object} ctxIn  + { generateShot?, foley? }: optional model steps (a new shot between two segments, a payoff
 *                         sound); without them those ops fall back to their model-free behaviour.
 */
export async function postEdit(input = {}, ctxIn = {}) {
  const ctx = await resolveContext(ctxIn);
  const ops = Array.isArray(input.ops) ? input.ops : [];
  postEditPlanRefusal(ops);
  return withHold(ctx, { op: 'post_edit', units: { ops: ops.length } }, async () => {
    const dir = await tempDir(ctx, 'postedit-');
    const videoPath = input.video ? await localFile(ctx, input.video, { dir }) : null;
    const resolved = [];
    for (const raw of ops) resolved.push(await resolveOpMedia(ctx, raw, dir, { ops }));
    const brand = { ...(input.brand || {}) };
    if (brand.logo) brand.logo = await logoDataUri(ctx, brand.logo, dir);
    const out = await runPostEdit({ videoPath, ops: resolved, brand, chromePath: chromePathOf(ctx), genDir: dir,
      foley: ctxIn.foley || null, generateShot: ctxIn.generateShot || null });
    const { videoPath: done, ...rest } = out;
    return { ...rest, video: await publish(ctx, done, { kind: 'video' }) };
  });
}

const isLink = (u) => typeof u === 'string' && (/^https?:\/\//i.test(u) || u.startsWith('file://') || u.startsWith('/'));

/**
 * Resolve the media inside one op to local paths, the shape runPostEdit reads: timeline segments -> _paths[index],
 * layout pictures -> _paths[ref], join clips -> [{ _path, start, end, match, reframe }], music track -> _trackPath,
 * voiceover -> _voicePath (spoken through the voice provider).
 */
async function resolveOpMedia(ctx, raw, dir, { ops = [] } = {}) {
  const o = { ...(raw || {}) };
  for (const k of Object.keys(o)) if (k.startsWith('_')) delete o[k];
  const loc = (u) => (typeof ctx.resolve === 'function' ? ctx.resolve(u) : localFile(ctx, u, { dir }));
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (o.op === 'timeline') {
    const t = o.timeline && typeof o.timeline === 'object' ? o.timeline : o;
    const seen = new Map(); o._paths = {};
    for (const [k, sg] of (Array.isArray(t.segments) ? t.segments : []).entries()) {
      if (!sg || typeof sg !== 'object') continue;
      const u = typeof sg.src === 'string' && sg.src.trim() !== 'this' ? sg.src.trim() : typeof sg.image === 'string' ? sg.image.trim() : '';
      if (!u) continue;
      if (!seen.has(u)) seen.set(u, await loc(u));
      o._paths[k] = seen.get(u);
    }
  } else if (o.op === 'layout') {
    const { spec } = layoutOpSpec(o);
    o._paths = {};
    for (const ref of layoutRefs(spec)) if (ref !== 'this' && !o._paths[ref] && isLink(ref)) o._paths[ref] = await loc(ref);
  } else if (o.op === 'join') {
    const clips = [];
    for (const c of (Array.isArray(o.clips) ? o.clips : []).filter(Boolean)) {
      const spec = typeof c === 'string' ? { url: c } : c;
      clips.push({ _path: await loc(spec.url || spec.videoUrl || spec.video), start: spec.start, end: spec.end,
        ...(spec.match != null ? { match: spec.match } : {}), ...(spec.reframe != null ? { reframe: spec.reframe } : {}) });
    }
    o.clips = clips;
  } else if (o.op === 'music') {
    const ms = musicOpSpec(o);
    if (ms.kind !== 'link') throw bad('music: pass the track as a link (an audio file, or a video whose sound you want). This build has no bundled music library or music model; hosted Hermoso has both.');
    o._trackPath = await loc(ms.track); o._trackLabel = 'your track';
  } else if (o.op === 'voiceover') {
    const vs = voiceoverOpSpec(o);
    const v = await genVoice(ctx, { text: vs.text, voice: o.voice });
    o._voicePath = await localFile(ctx, v.url, { dir });
    o._voiceLabel = typeof o.voice === 'string' ? o.voice : '';
  }
  return o;
}

