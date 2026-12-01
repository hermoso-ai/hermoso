
export const FACE_YES = 0.8;

let detector = null;

/** Install a face detector (or null to remove it). */
export function setFaceDetector(fn) { detector = typeof fn === 'function' ? fn : null; }

/** Faces in one frame of a file: { faces: [{x,y,w,h,score}], width, height } (pixels of that frame). */
export async function facesInFile(file, opts = {}) {
  if (!detector) return { faces: [], width: 0, height: 0 };
  try { return (await detector(file, opts)) || { faces: [], width: 0, height: 0 }; } catch { return { faces: [], width: 0, height: 0 }; }
}
