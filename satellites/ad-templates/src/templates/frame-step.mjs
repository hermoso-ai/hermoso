import path from 'node:path';
import { link, copyFile } from 'node:fs/promises';

export const FRAME_JPEG_QUALITY = 92;
const framePng = () => String(process.env.TEMPLATE_FRAME_FORMAT || '').toLowerCase() === 'png';
/** The frame file's extension for this render ('jpg', or 'png' under TEMPLATE_FRAME_FORMAT=png). */
export const frameExt = () => (framePng() ? 'png' : 'jpg');
/** f-00000.jpg … in `work`. */
export const frameFile = (work, i, ext = frameExt()) => path.join(work, `f-${String(i).padStart(5, '0')}.${ext}`);
/** The ffmpeg image2 input pattern that reads them back. */
export const framePattern = (work, ext = frameExt()) => path.join(work, `f-%05d.${ext}`);
/** The screenshot options of a frame that is re-encoded to H.264 (no clip: callers add their own). */
export const frameShotOptions = (ext = frameExt()) => (ext === 'png' ? { type: 'png', optimizeForSpeed: true } : { type: 'jpeg', quality: FRAME_JPEG_QUALITY, optimizeForSpeed: true });
/** Photograph one frame to `file` (its extension picks the format). */
export const shootFrame = (page, file, extra = {}) => page.screenshot({ path: file, ...frameShotOptions(path.extname(file) === '.png' ? 'png' : 'jpg'), ...extra });

/**
 * Step `frames` frames at `fps` through window.renderAt, writing f-00000.jpg… (frameFile) into `work`. Returns
 * { photographs, reused }. `reuse: false` photographs every frame (a control for tests).
 */
export async function stepFrames(page, frames, fps, work, { reuse = true } = {}) {
  let photographs = 0, reused = 0;
  const ext = frameExt();
  for (let i = 0; i < frames; i++) {
    const changed = await page.evaluate((t) => window.renderAt(t), i / fps);
    const file = frameFile(work, i, ext);
    if (reuse && i > 0 && changed === false) {
      await link(frameFile(work, i - 1, ext), file).catch(() => copyFile(frameFile(work, i - 1, ext), file));
      reused++;
      continue;
    }
    await shootFrame(page, file);
    photographs++;
  }
  return { photographs, reused };
}
