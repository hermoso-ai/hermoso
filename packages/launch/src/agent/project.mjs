import { normPath, isTextPath, contentTypeFor } from '../site.mjs';
import { RESERVED_PREFIX } from '../runtime/constants.mjs';

const enc = new TextEncoder();
const dec = new TextDecoder();
export const MAX_FILE_CHARS = 400_000;

const bad = (msg) => Object.assign(new Error(msg), { status: 400, agentVisible: true });
function checkPath(raw) {
  const p = normPath(raw);
  if (!p) throw bad(`"${String(raw ?? '').slice(0, 120)}" is not a valid file path: use a relative path like index.html, css/site.css or functions/_worker.js (no ../, no hidden files).`);
  if (p.startsWith(RESERVED_PREFIX)) throw bad(`${p} is reserved for the runtime (its routes live under /_hermoso/). Put the file somewhere else.`);
  if (!contentTypeFor(p)) throw bad(`${p}: only web files are allowed (html, css, js, mjs, json, txt, xml, svg, images, fonts, audio, video, pdf).`);
  return p;
}

/** Count added and removed lines between two texts (a multiset line diff: cheap, and enough for a change summary). */
export function diffStat(before = '', after = '') {
  const count = (s) => { const m = new Map(); for (const l of String(s).split('\n')) m.set(l, (m.get(l) || 0) + 1); return m; };
  const a = count(before), b = count(after);
  let added = 0, removed = 0;
  for (const [l, n] of b) added += Math.max(0, n - (a.get(l) || 0));
  for (const [l, n] of a) removed += Math.max(0, n - (b.get(l) || 0));
  return { added, removed };
}

export function createProject(initial = []) {
  const files = new Map();
  let changes = [];
  const textOf = (p) => dec.decode(files.get(p));
  const record = (path, kind, before, after) => {
    const prev = changes.find((c) => c.path === path);
    const stat = kind === 'delete' ? { added: 0, removed: before == null ? 0 : String(before).split('\n').length } : diffStat(before ?? '', after ?? '');
    if (prev) { prev.kind = prev.kind === 'create' && kind !== 'delete' ? 'create' : kind; prev.added += stat.added; prev.removed += stat.removed; }
    else changes.push({ path, kind, ...stat });
  };
  const project = {
    has: (raw) => { const p = normPath(raw); return !!p && files.has(p); },
    paths: () => [...files.keys()].sort(),
    size: () => files.size,
    list: () => project.paths().map((p) => ({ path: p.slice(1), bytes: files.get(p).length })),
    read(raw) {
      const p = normPath(raw);
      if (!p || !files.has(p)) throw bad(`There is no file ${String(raw).slice(0, 120)}. list_files shows what exists.`);
      if (!isTextPath(p)) return { path: p.slice(1), binary: true, bytes: files.get(p).length };
      return { path: p.slice(1), content: textOf(p) };
    },
    write(raw, content) {
      const p = checkPath(raw);
      if (typeof content !== 'string') throw bad(`write_file needs content as a string for ${p.slice(1)}.`);
      if (!isTextPath(p)) throw bad(`${p.slice(1)} is a binary type; make images with generate_image.`);
      if (content.length > MAX_FILE_CHARS) throw bad(`${p.slice(1)} is ${content.length} characters; split it into smaller files.`);
      const before = files.has(p) ? textOf(p) : null;
      files.set(p, enc.encode(content));
      record(p, before == null ? 'create' : 'edit', before, content);
      return { path: p.slice(1), created: before == null, chars: content.length };
    },
    writeBytes(raw, bytes) {
      const p = checkPath(raw);
      const existed = files.has(p);
      files.set(p, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
      record(p, existed ? 'edit' : 'create', '', '');
      return { path: p.slice(1), bytes: files.get(p).length };
    },
    /** Exact search/replace edits, applied in order, all or none. Each `old` must occur exactly once (or pass all:true). */
    edit(raw, edits) {
      const p = normPath(raw);
      if (!p || !files.has(p)) throw bad(`There is no file ${String(raw).slice(0, 120)} to edit. Create it with write_file.`);
      if (!isTextPath(p)) throw bad(`${p.slice(1)} is binary and cannot be edited as text.`);
      if (!Array.isArray(edits) || !edits.length) throw bad('edit_file needs edits: [{ old, new }].');
      const before = textOf(p);
      let s = before;
      edits.forEach((e, i) => {
        const old = String(e?.old ?? e?.old_str ?? ''), neu = String(e?.new ?? e?.new_str ?? '');
        if (!old) throw bad(`Edit ${i + 1} on ${p.slice(1)} has an empty "old"; quote the exact text to replace.`);
        const n = s.split(old).length - 1;
        if (n === 0) throw bad(`Edit ${i + 1} on ${p.slice(1)}: the "old" text was not found. Read the file again and quote it exactly (whitespace included). Nothing was changed.`);
        if (n > 1 && !e.all) throw bad(`Edit ${i + 1} on ${p.slice(1)}: the "old" text occurs ${n} times. Quote more surrounding text so it is unique, or set all: true. Nothing was changed.`);
        s = e.all ? s.split(old).join(neu) : s.replace(old, () => neu);
      });
      files.set(p, enc.encode(s));
      record(p, 'edit', before, s);
      return { path: p.slice(1), ...diffStat(before, s) };
    },
    remove(raw) {
      const p = normPath(raw);
      if (!p || !files.has(p)) throw bad(`There is no file ${String(raw).slice(0, 120)}.`);
      const before = isTextPath(p) ? textOf(p) : null;
      files.delete(p);
      record(p, 'delete', before, null);
      return { path: p.slice(1), deleted: true };
    },
    /** The files in the shape normalizeFiles / store.publish take. */
    toFiles: () => project.paths().map((p) => ({ path: p.slice(1), bytes: files.get(p) })),
    snapshot: () => new Map([...files].map(([k, v]) => [k, v])),
    restore(snap) { files.clear(); for (const [k, v] of snap) files.set(k, v); },
    /** The change log since the last call (one entry per path), then cleared. */
    takeChanges() { const c = changes; changes = []; return c; },
    peekChanges: () => changes.slice(),
  };
  for (const f of initial) {
    const p = normPath(f.path);
    if (!p) continue;
    files.set(p, f.bytes instanceof Uint8Array ? f.bytes : f.bytes ? new Uint8Array(f.bytes) : enc.encode(String(f.content ?? '')));
  }
  return project;
}
