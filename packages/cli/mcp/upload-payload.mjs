
const B64_BODY = /^[A-Za-z0-9+/_-]+={0,2}$/;
const DATA_URI = /^data:([^;,]*)((?:;[^;,]*)*?);base64,(.*)$/is;
const strip = (s) => String(s || '').replace(/\s+/g, '');

export function strictBase64(text) {
  const t = strip(text);
  if (!t || t.length % 4 === 1 || !B64_BODY.test(t)) return null;
  const buf = Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return buf.length ? buf : null;
}

const quote = (s) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > 80 ? `${t.slice(0, 77)}...` : t; };
const looksLikeRef = (s) => /^(?:[a-z][a-z0-9+.-]+:\/\/|sandbox:|file:|\/|~\/|[A-Za-z]:\\|\.\.?\/)|\.(?:jpe?g|png|webp|gif|heic|mp4|mov|pdf)$/i.test(String(s || '').trim());

export function dataUriPayload(dataUri, { name = '' } = {}) {
  const raw = String(dataUri || '').trim();
  const m = DATA_URI.exec(raw);
  const what = name ? `the \`dataUri\` for ${name}` : 'the `dataUri`';
  const ways = 'Nothing was uploaded. Put the file\'s own bytes, base64-encoded, after `base64,`; or pass a public https link to the file as `url`; or, if you can run an HTTP request, call upload_file with `getUploadUrl` and PUT the raw bytes to the link it returns.';
  if (!m) return { ok: false, message: `${what[0].toUpperCase()}${what.slice(1)} is not a data: URI (data:<type>;base64,<the file's bytes>). ${ways}` };
  const payload = m[3];
  const buf = strictBase64(payload);
  if (!buf) {
    const shown = quote(payload);
    const ref = looksLikeRef(payload);
    return { ok: false, message: `${what[0].toUpperCase()}${what.slice(1)} does not carry the file: what follows \`base64,\` is not base64${shown ? ` (it reads \`${shown}\`${ref ? ', which is a file path or reference, not the file' : ''})` : ' (it is empty)'}. ${ways}` };
  }
  return { ok: true, mime: m[1] || 'application/octet-stream', buf };
}

export function base64TextBytes(buf) {
  if (!buf || buf.length < 16) return null;
  const head = buf.subarray(0, 64).toString('latin1');
  if (!/^\s*(?:data:|[A-Za-z0-9+/_-]{16})/.test(head)) return null;
  const text = buf.toString('latin1').trim();
  const m = DATA_URI.exec(text);
  return strictBase64(m ? m[3] : text);
}

const EXT_KIND = { jpg: 'JPEG image', jpeg: 'JPEG image', jfif: 'JPEG image', png: 'PNG image', webp: 'WebP image', gif: 'GIF image', heic: 'HEIC photo', heif: 'HEIC photo', avif: 'AVIF image', mp4: 'MP4 video', mov: 'MOV video', m4v: 'video', webm: 'WebM video', mp3: 'MP3 audio', wav: 'WAV audio', m4a: 'audio file', pdf: 'PDF' };

export function namedMediaKind({ fname = '', mime = '' } = {}) {
  const ext = (String(fname).split('.').pop() || '').toLowerCase();
  if (String(fname).includes('.') && EXT_KIND[ext]) return EXT_KIND[ext];
  const t = String(mime || '').toLowerCase().split(';')[0].trim();
  if (t === 'image/jpeg' || t === 'image/jpg') return 'JPEG image';
  if (t === 'application/pdf') return 'PDF';
  const top = t.split('/')[0];
  return top === 'image' ? 'image' : top === 'video' ? 'video' : top === 'audio' ? 'audio file' : null;
}

export function notTheFileMessage({ fname = '', kind = 'image', bytes = 0 } = {}) {
  const who = String(fname || '').trim() || 'That file';
  const an = /^(?:image|audio|AVIF|MP|MOV)/.test(kind) ? 'an' : 'a';
  const size = Number(bytes) > 0 ? `the ${Number(bytes).toLocaleString('en-US')} bytes that arrived` : 'what arrived';
  return `${who} is named as ${an} ${kind}, but ${size} are not one, so the file itself never reached me. That happens when a file path, a file id or a description is sent where the file's contents belong. Nothing was saved. Send the file's raw bytes, or a public https link to it.`;
}
