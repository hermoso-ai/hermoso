export const LOCAL_FILE_MESSAGE = "That file is on your side (e.g. ChatGPT's sandbox). Upload it first with upload_file (or attach it), then pass the URL it returns.";
export const LOCAL_FILE_HOW = 'upload_file takes the file itself as `dataUri` (base64) or a public `url`.';
export const MEDIA_PARAM_NOTE = 'a URL, not a local file path; use upload_file for local files';
export const TRAVERSAL_MESSAGE = 'That path is not a file Hermoso serves. Pass a public https URL, or the URL upload_file returns.';

export const MEDIA_KEY_RE = /(?:^|[a-z0-9_])(?:url|urls|uri|src|video|videos|image|images|img|audio|media|clip|clips|photo|photos|picture|pictures|logo|logos|thumb|thumbnail|thumbnails|cover|poster|asset|assets|music|still|stills|frame|frames|file|files|ref|refs|slide|slides|track|voiceover|source|sources|attachment|attachments|avatar|portrait|background|reference|references|mask|masks|markup|hero|moodboard|frontal|presenter|product|products|screen|screens|sheet|imagelink|hook|location)$/i;
export const isMediaKey = (k) => typeof k === 'string' && MEDIA_KEY_RE.test(k);

const LOCAL_SCHEME_RE = /^(sandbox|file|blob|content|ph|assets-library):/i;
const WINDOWS_RE = /^[a-z]:[\\/]/i;
const UNC_RE = /^\\\\[^\\]/;
const HOME_RE = /^~(?:[\\/]|$)/;
const LOCAL_ROOTS = new Set(['mnt', 'tmp', 'home', 'users', 'var', 'private', 'root', 'sdcard', 'storage', 'volumes', 'etc', 'proc', 'dev', 'sys', 'opt', 'srv', 'library', 'applications', 'workspace', 'workspaces']);
const FILE_EXT_RE = /\.[a-z0-9]{2,5}$/i;

const decodeOnce = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const hasDotDot = (s) => s.split(/[\\/]+/).some((seg) => seg === '..');

export function mediaRefKind(raw, { served = ['generated'] } = {}) {
  if (typeof raw !== 'string') return 'other';
  const s = raw.trim();
  if (!s) return 'other';
  if (/^https?:\/\//i.test(s)) return 'url';
  if (/^data:/i.test(s)) return 'data';
  if (LOCAL_SCHEME_RE.test(s) || WINDOWS_RE.test(s) || UNC_RE.test(s) || HOME_RE.test(s)) return 'local';
  const pathPart = s.split(/[?#]/)[0];
  const dec = decodeOnce(pathPart);
  if (dec.includes('\0') || hasDotDot(pathPart) || hasDotDot(dec)) return 'traversal';
  if (/^\.{1,2}[\\/]/.test(s)) return 'local';
  if (s.startsWith('/') && !s.startsWith('//')) {
    const first = (dec.replace(/^\/+/, '').split(/[\\/]/)[0] || '').toLowerCase();
    if (served == null) return LOCAL_ROOTS.has(first) ? 'local' : 'other';
    const ours = new Set(served.map((x) => String(x).toLowerCase()));
    if (first && ours.has(first)) return 'served';
    if (LOCAL_ROOTS.has(first) || FILE_EXT_RE.test(dec)) return 'local';
  }
  return 'other';
}

export function mediaRefRefusal(raw, opts = {}) {
  const kind = mediaRefKind(raw, opts);
  if (kind !== 'local' && kind !== 'traversal') return null;
  const shown = String(raw).trim().slice(0, 160);
  const message = kind === 'local'
    ? `\`${shown}\` is a file path on your machine or sandbox, which Hermoso cannot open. ${LOCAL_FILE_MESSAGE} ${LOCAL_FILE_HOW} Nothing was queued and nothing was charged.`
    : `\`${shown}\` is not a file Hermoso serves. ${TRAVERSAL_MESSAGE} Nothing was queued and nothing was charged.`;
  return { kind, value: shown, message, code: kind === 'local' ? 'local_file_path' : 'bad_media_path' };
}

const PLAIN_PATH_RE = /^(?:\/(?!\/)|~(?:[\\/]|$)|\.{1,2}[\\/]|[a-z]:[\\/]|\\\\[^\\])/i;
const fileUriPath = (s) => { try { const p = decodeURIComponent(s.replace(/^file:\/\//i, '')); return /^\/[a-z]:[\\/]/i.test(p) ? p.slice(1) : p; } catch { return ''; } };

export function localMediaSentence(hit) {
  const p = String(hit?.path || hit?.key || 'that argument');
  const v = String(hit?.value ?? '').slice(0, 160);
  const none = 'Nothing was queued and nothing was charged.';
  if (hit?.kind === 'traversal') return `\`${p}\` is \`${v}\`, which is not a file Hermoso serves. Pass a public https URL, or the URL upload_file returns, as \`${p}\`. ${none}`;
  if (hit?.kind === 'missing') return `\`${p}\` is \`${v}\`, and there is no such file on this machine. If the file is in your own sandbox or chat (ChatGPT's /mnt/data, an attachment), call upload_file with its bytes as \`dataUri\` first, then pass the URL it returns as \`${p}\`. If the file is on this machine, fix the path. ${none}`;
  if (hit?.kind === 'fileuri') return `\`${p}\` is a file: URI (\`${v}\`). Pass the plain path \`${hit.localPath}\` as \`${p}\` instead, or call upload_file with it and pass the URL it returns. ${none}`;
  return `\`${p}\` is \`${v}\`, a file path on your machine or sandbox, and Hermoso cannot open it. Call upload_file with this file first (its bytes as \`dataUri\`, or a public \`url\`), then pass the URL it returns as \`${p}\`. ${none}`;
}

export function findClientLocalMedia(value, opts = {}) {
  let budget = 4000;
  const walk = (v, key, trail, depth, media) => {
    if (budget-- <= 0 || depth > 8 || v == null) return null;
    if (typeof v === 'string') {
      if (!media) return null;
      const r = mediaRefRefusal(v, opts);
      if (!r) return null;
      if (r.kind === 'local' && typeof opts.exists === 'function') {
        const t = v.trim();
        if (/^file:\/\//i.test(t)) { const lp = fileUriPath(t); if (lp && opts.exists(lp)) return { key, path: trail, ...r, kind: 'fileuri', localPath: lp }; return { key, path: trail, ...r, kind: 'missing' }; }
        if (PLAIN_PATH_RE.test(t)) return opts.exists(t) ? null : { key, path: trail, ...r, kind: 'missing' };
      }
      return { key, path: trail, ...r };
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length && i < 500; i++) { const h = walk(v[i], key, `${trail}[${i}]`, depth + 1, media); if (h) return h; }
      return null;
    }
    if (typeof v === 'object') {
      if (typeof Buffer !== 'undefined' && Buffer.isBuffer?.(v)) return null;
      for (const k of Object.keys(v)) { const h = walk(v[k], k, trail ? `${trail}.${k}` : k, depth + 1, media || isMediaKey(k)); if (h) return h; }
    }
    return null;
  };
  return walk(value, '', '', 0, false);
}

export const isOpenAIFileRef = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.download_url === 'string' && typeof v.file_id === 'string';
export function flattenOpenAIFiles(value) {
  let n = 0, budget = 4000;
  const walk = (v, depth) => {
    if (budget-- <= 0 || depth > 8 || !v || typeof v !== 'object') return;
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer?.(v)) return;
    if (Array.isArray(v)) { for (let i = 0; i < v.length && i < 500; i++) { if (isOpenAIFileRef(v[i])) { v[i] = v[i].download_url; n++; } else walk(v[i], depth + 1); } return; }
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (isMediaKey(k) && isOpenAIFileRef(x)) { v[k] = x.download_url; n++; }
      else if (isMediaKey(k) && Array.isArray(x)) { for (let i = 0; i < x.length && i < 500; i++) { if (isOpenAIFileRef(x[i])) { x[i] = x[i].download_url; n++; } else walk(x[i], depth + 2); } }
      else walk(x, depth + 1);
    }
  };
  walk(value, 0);
  return n;
}

export function clientLocalMediaError(hit) {
  return Object.assign(new Error(localMediaSentence(hit)), { status: 400, _userInput: true, code: hit.code, param: hit.path || hit.key });
}
