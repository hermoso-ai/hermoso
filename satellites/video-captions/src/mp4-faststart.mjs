import { open as fsOpen, rename as fsRename, unlink as fsUnlink } from 'node:fs/promises';
import { run as defaultRun } from './ffmpeg.mjs';

/** The file's top-level boxes [{type, start, size}], read by offset. Stops at a box it cannot read. */
export async function mp4TopBoxes(file, { open = fsOpen, max = 64 } = {}) {
  const fh = await open(file, 'r');
  try {
    const { size: total } = await fh.stat();
    const boxes = [];
    let at = 0;
    const hdr = Buffer.alloc(16);
    while (at + 8 <= total && boxes.length < max) {
      const { bytesRead } = await fh.read(hdr, 0, 16, at);
      if (bytesRead < 8) break;
      let size = hdr.readUInt32BE(0);
      const type = hdr.toString('latin1', 4, 8);
      if (size === 1) { if (bytesRead < 16) break; size = Number(hdr.readBigUInt64BE(8)); }
      else if (size === 0) size = total - at;
      if (!/^[\x20-\x7e]{4}$/.test(type) || size < 8 || at + size > total) break;
      boxes.push({ type, start: at, size });
      at += size;
    }
    return boxes;
  } finally { await fh.close(); }
}

/** true when the index (`moov`) comes after the media (`mdat`): the file is not "fast start". */
export function needsFaststart(boxes) {
  const types = (boxes || []).map((b) => b.type);
  const m = types.indexOf('moov'), d = types.indexOf('mdat');
  return m > -1 && d > -1 && m > d;
}

/**
 * Put the MP4's index in front, in place. `run(cmd, args)` is an execFile-style promise (defaults to the package's
 * configured ffmpeg). Returns
 * { changed, before, after, error? }. Never throws; any failure leaves the original file exactly as it was.
 */
export async function ensureFaststart(file, run = defaultRun, { open = fsOpen, rename = fsRename, unlink = fsUnlink } = {}) {
  let before;
  try { before = await mp4TopBoxes(file, { open }); } catch (e) { return { changed: false, error: 'read: ' + (e?.message || e) }; }
  if (!needsFaststart(before)) return { changed: false, before: before.map((b) => b.type) };
  const ext = (/\.([a-z0-9]{2,4})$/i.exec(file) || [, 'mp4'])[1];
  const tmp = `${file}.fs-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
  try {
    await run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-map', '0', '-c', 'copy', '-map_metadata', '0', '-movflags', '+faststart', tmp]);
    const after = await mp4TopBoxes(tmp, { open });
    if (needsFaststart(after) || !after.some((b) => b.type === 'moov') || !after.some((b) => b.type === 'mdat')) throw new Error('remux did not move the index: ' + after.map((b) => b.type).join(','));
    await rename(tmp, file);
    return { changed: true, before: before.map((b) => b.type), after: after.map((b) => b.type) };
  } catch (e) {
    try { await unlink(tmp); } catch {  }
    return { changed: false, before: before.map((b) => b.type), error: String(e?.message || e).slice(0, 300) };
  }
}
