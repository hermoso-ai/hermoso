
import { run as defaultRun } from './ffmpeg.mjs';

export const ACT_LEVEL_TARGET_LUFS = -16;
export const ACT_LEVEL_TP_CEIL = -1.5;
export const ACT_LEVEL_MIN_DIFF_DB = 1;
export const ACT_LEVEL_MAX_GAIN_DB = 15;
export const ACT_LEVEL_SILENT_LUFS = -50;

const r1 = (n) => Math.round(n * 10) / 10;
const fin = (v) => v != null && v !== '' && Number.isFinite(+v);

/** ffmpeg args that MEASURE one file (EBU R128, printed as JSON on stderr). The same call the film-wide pass makes. */
export function loudnessMeasureArgs(file) {
  return ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', `loudnorm=I=${ACT_LEVEL_TARGET_LUFS}:TP=${ACT_LEVEL_TP_CEIL}:LRA=11:print_format=json`, '-f', 'null', '-'];
}
/** { i, tp } from that call's stderr, or null when it holds no measurement (never a fabricated number). */
export function parseLoudness(stderr) {
  const out = String(stderr || '');
  const open = out.lastIndexOf('{'), close = out.lastIndexOf('}');
  if (open < 0 || close < open) return null;
  let m; try { m = JSON.parse(out.slice(open, close + 1)); } catch { return null; }
  const i = parseFloat(m.input_i), tp = parseFloat(m.input_tp);
  if (!Number.isFinite(i)) return null;
  return { i, tp: Number.isFinite(tp) ? tp : null };
}

/**
 * THE PLAN. `rows[k]` = { i, tp, spoken } for act k (i = integrated LUFS, tp = true peak dBTP; null = unmeasured).
 * Returns { level, spreadDb, gains: [dB per act, 0 = untouched], changed } — `changed` false when nothing is to be done
 * (fewer than two spoken acts measured, or they already agree).
 */
export function actLevelPlan(rows, { target = ACT_LEVEL_TARGET_LUFS, tpCeil = ACT_LEVEL_TP_CEIL, minDiffDb = ACT_LEVEL_MIN_DIFF_DB, maxGainDb = ACT_LEVEL_MAX_GAIN_DB } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const gains = list.map(() => 0);
  const ok = list.map((r) => !!r && r.spoken !== false && fin(r.i) && +r.i > ACT_LEVEL_SILENT_LUFS);
  const idx = ok.map((v, k) => (v ? k : -1)).filter((k) => k >= 0);
  if (idx.length < 2) return { level: null, spreadDb: 0, gains, changed: false };
  const I = idx.map((k) => +list[k].i);
  const spreadDb = r1(Math.max(...I) - Math.min(...I));
  if (spreadDb < minDiffDb) return { level: null, spreadDb, gains, changed: false };
  let level = target;
  for (const k of idx) { const r = list[k]; if (fin(r.tp)) level = Math.min(level, +r.i + (tpCeil - +r.tp)); }
  level = Math.min(level, Math.min(...I) + maxGainDb);
  for (const k of idx) gains[k] = r1(Math.max(-maxGainDb, Math.min(maxGainDb, level - +list[k].i)));
  return { level: r1(level), spreadDb, gains, changed: gains.some((g) => Math.abs(g) >= 0.1) };
}

/** ffmpeg args that apply one constant gain to a file's audio. The picture is copied, never re-encoded. */
export function actGainArgs(src, dst, gainDb) {
  return ['-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-af', `volume=${(+gainDb).toFixed(1)}dB`, '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', '-movflags', '+faststart', dst];
}

/**
 * MEASURE every act, plan, apply. `files` are the acts about to be joined; `spoken[k]` false leaves act k alone (no
 * line, or a synthesised silent track). `run(bin, args)` → { stderr } (reject or resolve: stderr is read either way).
 * Fail-open per act: a measurement or a gain that fails leaves that act exactly as it was.
 * Returns { files, rows, plan, applied: [{ act, from, gainDb }] }.
 */
export async function matchActLoudness(files, { spoken = [], run = defaultRun, outName = (f) => String(f).replace(/\.mp4$/i, '') + '-lvl.mp4', ...opts } = {}) {
  const list = Array.isArray(files) ? files.slice() : [];
  const rows = [];
  for (let k = 0; k < list.length; k++) {
    if (spoken[k] === false) { rows.push({ i: null, tp: null, spoken: false }); continue; }
    let m = null;
    try { const r = await run('ffmpeg', loudnessMeasureArgs(list[k])).catch((e) => ({ stderr: e?.stderr || '' })); m = parseLoudness(r?.stderr); } catch { m = null; }
    rows.push({ i: m ? m.i : null, tp: m ? m.tp : null, spoken: true });
  }
  const plan = actLevelPlan(rows, opts);
  const applied = [];
  if (plan.changed) {
    for (let k = 0; k < list.length; k++) {
      const g = plan.gains[k];
      if (!(Math.abs(g) >= 0.1)) continue;
      const dst = outName(list[k]);
      try { await run('ffmpeg', actGainArgs(list[k], dst, g)); applied.push({ act: k + 1, from: r1(rows[k].i), gainDb: g }); list[k] = dst; }
      catch {  }
    }
  }
  return { files: list, rows, plan, applied };
}
