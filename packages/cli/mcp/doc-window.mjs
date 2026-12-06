
export function docWindow(text, { size = 8000, offset, fromEnd } = {}) {
  const all = String(text ?? '');
  const total = all.length;
  const win = Math.max(1, Math.floor(Number(size)) || 8000);
  let start = 0;
  if (fromEnd === true || fromEnd === 'true') start = Math.max(0, total - win);
  else {
    const o = Math.floor(Number(offset));
    if (Number.isFinite(o) && o > 0) start = o;
  }
  if (start > total) {
    return { text: '', start: total, end: total, total, whole: false,
      note: `offset ${start} is past the end of the doc, which has ${total} characters. Call read_doc with a smaller offset, or fromEnd:true for the newest part.` };
  }
  const end = Math.min(total, start + win);
  const whole = start === 0 && end === total;
  if (whole) return { text: all, start, end, total, whole: true, note: '' };
  const parts = [`Showing characters ${start}–${end} of ${total}.`];
  if (end < total) parts.push(`More: call read_doc again with offset:${end}, or fromEnd:true for the newest part.`);
  if (start > 0) parts.push(`Earlier text: call read_doc with offset:${Math.max(0, start - win)}.`);
  return { text: all.slice(start, end), start, end, total, whole: false, note: parts.join(' ') };
}

export const DOC_WINDOW_OFFSET_DESC = 'character position to start reading from (default 0); a long doc is returned in windows and the reply names the next offset';
export const DOC_WINDOW_FROM_END_DESC = 'true returns the LAST window of the doc, for logs where the newest text is appended at the end';
