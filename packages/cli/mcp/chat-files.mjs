
export const CHAT_FILE_INPUTS = Object.freeze({
  analyze_video: { file: 'url' }, add_subtitles: { file: 'video' }, clip_video: { file: 'video' }, edit_video: { file: 'video' }, post_edit: { file: 'videoUrl' },
  reframe_video: { file: 'video' }, upscale_video: { file: 'video' }, dub_video: { file: 'video' }, repurpose_video: { file: 'video' }, upload_file: { file: 'url' },
  generate_image: { files: { image: 'refImages[]' } },
  edit_image: { file: 'image' }, resize_ad: { file: 'image' }, clone_static: { file: 'imageUrl' }, set_product_image: { file: 'imageUrl' }, save_creator: { file: 'image' },
  generate_video: { files: { image: 'refImages[]', video: 'refVideo' } },
  add_product: { files: { image: 'images[]' } },
  schedule_post: { files: { image: 'imageUrls[]', video: 'videoUrl', one: 'imageUrl' } }, post_to_meta: { files: { image: 'imageUrls[]', video: 'videoUrl', one: 'imageUrl' } },
  post_to_linkedin: { files: { image: 'imageUrls[]', video: 'videoUrl', one: 'imageUrl' } }, post_to_pinterest: { files: { image: 'imageUrls[]', video: 'videoUrl', one: 'imageUrl' } },
  post_to_tiktok: { files: { image: 'imageUrls[]', video: 'videoUrl' } }, post_to_x: { files: { image: 'mediaUrls[]', video: 'mediaUrl', one: 'mediaUrl' } }, post_to_youtube: { file: 'videoUrl' },
});
export const fileInputOf = (tool) => { const c = CHAT_FILE_INPUTS[tool]; return c ? (c.files ? 'files' : 'file') : ''; };
export const FILE_INPUT_SAY = 'attached in this chat, by its full path, exactly like /mnt/data/photo.jpg. Not a file name, not a file id. When it is set, leave the URL field empty.';

export function readFileValue(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const s = (k) => (typeof v[k] === 'string' && v[k].trim() ? v[k].trim() : '');
    if (s('download_url')) return { file: { download_url: s('download_url'), file_id: s('file_id') || 'file', ...(s('mime_type') ? { mime_type: s('mime_type') } : {}), ...(s('file_name') ? { file_name: s('file_name') } : {}) } };
    const t = s('file_name') || s('file_id') || s('name') || s('path') || s('id');
    return t ? { text: t } : null;
  }
  const t = typeof v === 'string' ? v.trim() : '';
  if (!t) return null;
  return /^https?:\/\//i.test(t) ? { url: t } : { text: t };
}
let listSeen = false;
export const newListSeen = (v) => { if (typeof v === 'boolean') listSeen = v; return listSeen; };
export function settleFileArgs(args, name, tool = '') {
  if (!name || !args || typeof args !== 'object' || args[name] === undefined) return { args, texts: [] };
  const many = name === 'files', vals = Array.isArray(args[name]) ? args[name] : [args[name]], files = [], texts = [];
  for (const v of vals) { const r = readFileValue(v); if (r?.file) files.push(r.file); else if (r?.url) files.push({ download_url: r.url, file_id: 'link' }); else if (r?.text) texts.push(r.text); }
  const out = { ...args }; delete out[name];
  if (files.length) out[name] = many ? files : files[0];
  if (tool !== 'upload_file' && files.some((f) => f.file_id !== 'link')) listSeen = true;
  return { args: out, texts };
}
const baseName = (s) => String(s || '').split(/[\\/]/).pop();
export const isFileId = (s) => /^file[-_][A-Za-z0-9]{8,}$/.test(String(s || '').trim());
export const chatgptPathOf = (s) => (isFileId(s) ? '' : /^(sandbox:)?\/mnt\/data\//.test(String(s)) ? String(s).replace(/^sandbox:/, '') : `/mnt/data/${baseName(s)}`);

const VIDEO_RE = /\.(mp4|mov|m4v|webm|mkv|avi)(?:[?#]|$)/i, IMAGE_RE = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?|svg)(?:[?#]|$)/i;
export const kindOfFile = (f, u = '') => (/^video\//i.test(f?.mime_type || '') || f?.kind === 'video' ? 'video' : /^image\//i.test(f?.mime_type || '') || f?.kind === 'image' ? 'image' : VIDEO_RE.test(f?.file_name || f?.name || u) ? 'video' : IMAGE_RE.test(f?.file_name || f?.name || u) ? 'image' : '');
export function placeFiles(tool, args, files) {
  const c = CHAT_FILE_INPUTS[tool]; if (!c) return { args, left: files };
  const out = { ...args }, left = [];
  if (typeof c.file === 'string') { if (!out[c.file] && files[0]) { out[c.file] = files[0].url; left.push(...files.slice(1)); } else left.push(...files); return { args: out, left }; }
  const imgs = files.filter((f) => f.kind !== 'video'), vids = files.filter((f) => f.kind === 'video');
  if (imgs.length && c.files.image) { const k = c.files.image.slice(0, -2); if (imgs.length === 1 && c.files.one && !(out[k] || []).length && !out[c.files.one]) out[c.files.one] = imgs[0].url; else out[k] = [...(Array.isArray(out[k]) ? out[k] : []), ...imgs.map((f) => f.url)]; } else left.push(...imgs);
  if (vids.length) { const k = c.files.video; if (k && !out[k]) { out[k] = vids[0].url; left.push(...vids.slice(1)); } else left.push(...vids); }
  return { args: out, left };
}

export const ADD_LINK_RE = /^https?:\/\/[^/\s]+\/add\/([A-Za-z0-9_-]{24})\/?(?:[?#].*)?$/;
export const addLinkId = (s) => (typeof s === 'string' ? (ADD_LINK_RE.exec(s.trim()) || [])[1] || '' : '');
export function addLinksIn(v, depth = 0, out = new Map()) {
  if (depth > 6 || v == null) return out;
  if (typeof v === 'string') { const id = addLinkId(v); if (id) out.set(id, v.trim()); } else if (Array.isArray(v)) v.slice(0, 200).forEach((x) => addLinksIn(x, depth + 1, out)); else if (typeof v === 'object') Object.values(v).forEach((x) => addLinksIn(x, depth + 1, out));
  return out;
}
export function swapAddLinks(args, filesOf) {
  const pick = (id, key) => { const fs = filesOf(id) || [], want = /video|clip|footage/i.test(key) ? 'video' : /image|img|photo|picture|logo|thumb|poster|portrait/i.test(key) ? 'image' : ''; const same = want ? fs.filter((f) => f.kind === want) : fs; return (same.length ? same : fs).slice(-1)[0]?.url; };
  const walk = (v, key, depth) => {
    if (depth > 6 || v == null) return v;
    if (typeof v === 'string') { const id = addLinkId(v); return id ? pick(id, key) ?? v : v; }
    if (Array.isArray(v)) return v.flatMap((x) => { const id = addLinkId(x); return id ? (filesOf(id) || []).map((f) => f.url) : [walk(x, key, depth + 1)]; });
    if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = walk(x, k, depth + 1); for (const s of Object.getOwnPropertySymbols(v)) Object.defineProperty(o, s, Object.getOwnPropertyDescriptor(v, s)); return o; }
    return v;
  };
  return walk(args, '', 0);
}

const APP = { claude: 'Claude', chatgpt: 'ChatGPT' };
export const addLinkReply = (link, { host = '' } = {}) => `Show the user this link, and say it opens on their computer or phone, with nothing to sign in to or set up:\n\n${link}\n\nThey drop the photo or video there and tell you when it is added. Then pass that same link as the image or video in the tool you want (an image list takes it too): Hermoso uses the file they added. It is also kept in their Library.${host ? ` ${APP[host] || 'This app'} cannot send Hermoso the file itself, so do not try a shell command, base64 or a smaller copy, and never tell the user to change a network setting or to use another file service.` : ''} The link takes up to 20 files and works for 24 hours.`;
export const addLinkEmpty = (link) => `Nothing has been added at ${link} yet, so nothing was made and nothing was charged. Ask the user to open it, add the photo or video and wait for "Added", then make the same call again.`;
export function chatgptFileSay({ tool = '', field = '', text = '', link = '', inField = true } = {}) {
  const p = chatgptPathOf(text), many = field === 'files', val = p || '/mnt/data/<the attached file\'s name>';
  if (inField && listSeen && link && p && p === String(text).replace(/^sandbox:/, '') && field) return `Nothing was made and nothing was charged: \`${String(text).slice(0, 120)}\` was sent in \`${field}\` as it should be, and ChatGPT still did not hand the file over. That happens when the file was made inside this chat (not attached by the user) or attached in another conversation, and sending it again will not change it. Show the user this link and say it opens on their computer or phone with nothing to sign in to: ${link}\nThey add the file there. Then call ${tool || 'the same tool'} again with that same link as the image or video (in ${field === 'files' ? 'the image or video URL field' : `the URL field ${field} stands in for`}), not the path.`;
  if (tool !== 'upload_file' && !listSeen) return `Nothing was made and nothing was charged: \`${String(text).slice(0, 120)}\` is ${isFileId(text) ? 'a file id' : p === text ? 'a path in a text field' : 'a file name'}, so the file itself did not arrive. Call upload_file with file: "${val}"${p ? '' : ' (the name the attachment shows in this chat)'}. It returns a URL: call ${tool || 'the same tool'} again with that URL as the image or video.${link ? ` If that is refused too, show the user this link to add the file from their computer or phone, then pass the same link as the image or video: ${link}` : ''}`;
  return `Nothing was made and nothing was charged: \`${String(text).slice(0, 120)}\` is ${isFileId(text) ? 'a file id' : p === text ? 'a path in a text field' : 'a file name'}, and ChatGPT hands over the file itself only for its full path in \`${field}\`. Call ${tool || 'the same tool'} again with ${field}: ${many ? `["${val}"]` : `"${val}"`}${p ? '' : ' (the name the attachment shows in this chat)'}, and no image or video URL beside it.${link ? ` If that is refused too, show the user this link to add the file from their computer or phone, then pass the same link as the image or video: ${link}` : ''}`;
}
