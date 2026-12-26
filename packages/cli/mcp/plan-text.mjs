
const line = (v, n) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t; };
const sec = (n) => String(Math.round(n * 10) / 10);

export function planScript(c, { max = 9000 } = {}) {
  if (!c || typeof c !== 'object') return '';
  const out = [], sb = c.video_storyboard || {}, scenes = Array.isArray(sb.scenes) ? sb.scenes : [];
  if (c.format !== 'image' && scenes.length) {
    out.push(`SCRIPT (${scenes.length} scene${scenes.length === 1 ? '' : 's'}):`);
    let at = 0;
    const room = Math.max(90, Math.min(360, Math.floor((max * 0.6) / scenes.length)));
    scenes.forEach((s, i) => {
      const len = Number(s?.seconds) || 0, from = at; at += len;
      out.push(`${i + 1}. ${sec(from)}-${sec(at)}s · ${line([s?.visual, s?.action].filter(Boolean).join(' '), room)}`);
      if (String(s?.voiceover || '').trim()) out.push(`   ${line(s.speaker || s.who || 'Says', 40)}: "${line(s.voiceover, 1200)}"`);
      if (String(s?.on_screen || '').trim()) out.push(`   On screen: "${line(s.on_screen, 200)}"`);
    });
    if (sb.cta) out.push(`Call to action: ${line(sb.cta, 200)}`);
  } else if (String(c.image_concept?.prompt || '').trim()) { const p = String(c.image_concept.prompt).trim(); out.push(p.length > 7000 ? `IMAGE PROMPT (the first 7,000 of ${p.length} characters; the saved plan has it whole):\n${p.slice(0, 7000)}` : `IMAGE PROMPT:\n${p}`); }
  const copy = (Array.isArray(c.copy) ? c.copy : []).filter((x) => x && (x.headline || x.primary));
  if (copy.length && !c.for_fun) { out.push('COPY:'); copy.slice(0, 4).forEach((x, i) => out.push(`${i + 1}. ${[x.headline && `"${line(x.headline, 160)}"`, line(x.primary, 500), x.cta && `[${line(x.cta, 60)}]`].filter(Boolean).join(' · ')}`)); }
  return out.join('\n').slice(0, max + 3000);
}
export const planHandle = (c) => (c?.planId ? `creative: {"planId": "${c.planId}"}` : 'THIS ENTIRE creative object as creative');
export const planEditLine = (c) => (c?.planId && (c.video_storyboard?.scenes || []).length ? ` To change a line first, add it to that object: {"planId": "${c.planId}", "scenes": [{"n": 2, "voiceover": "the new line"}]} (also visual, on_screen).` : '');

const ID_KEYS = ['id', 'url', 'link', 'permalink', 'handle', 'name', 'title', 'label', 'email', 'domain', 'keyword', 'query', 'question', 'text', 'headline', 'message', 'date'];
const PAGING = /^(?:(?:next|prev|previous|page|pagination|continuation|sync)_?(?:page_?)?token|(?:(?:next|prev|previous|page|pagination|continuation|sync)_?)?(?:page_?)?cursor)$/i, SECRET_RE = /secret|token|password|passcode|passphrase|api_?key|private_?key|access_?key|credential|authorization|cookie/i;
const SECRET = { test: (k) => SECRET_RE.test(k) && !PAGING.test(k) };
const isRow = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const flat = (r) => {
  const o = {}; let n = 0;
  for (const [k, v] of Object.entries(r)) {
    if (n >= 14 || v == null || v === '' || k.startsWith('_') || SECRET.test(k)) continue;
    if (typeof v === 'string') { if (/^data:/i.test(v)) continue; o[k] = line(v, /url|link|href|image|video/i.test(k) ? 400 : 160); n++; } else if (typeof v !== 'object') { o[k] = v; n++; } else if (isRow(v)) { const e = Object.entries(v).filter(([a, x]) => x != null && x !== '' && typeof x !== 'object' && !SECRET.test(a)).slice(0, 12); if (e.length) { o[k] = Object.fromEntries(e.map(([a, x]) => [a, typeof x === 'string' ? line(x, 120) : x])); n++; } } else if (v.length && v.every((x) => typeof x !== 'object')) { o[k] = v.slice(0, 12).map((x) => line(x, 80)).concat(v.length > 12 ? [`+${v.length - 12} more`] : []); n++; }
  }
  return o;
};
const table = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => Array.isArray(x));
const words = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string');
const lists = (d) => { const out = [], add = (k, v) => { if (Array.isArray(v) && v.some(isRow)) out.push([k, v.filter(isRow)]); else if (table(v) || words(v)) out.push([k, v]); }; for (const [k, v] of Object.entries(d)) { if (k.startsWith('_') || SECRET.test(k)) continue; if (isRow(v)) for (const [k2, v2] of Object.entries(v)) add(`${k}.${k2}`, v2); else add(k, v); } return out; };
const rowNames = (r) => ID_KEYS.map((k) => r[k]).filter((v) => (typeof v === 'string' && v.trim()) || typeof v === 'number').map((v) => line(v, 40).replace(/…$/, ''));
const sharedNames = (rows) => { const n = new Map(); for (const r of rows) if (isRow(r)) for (const v of new Set(rowNames(r))) n.set(v, (n.get(v) || 0) + 1); return new Set([...n].filter(([, c]) => c > 1).map(([v]) => v)); };
const saysRow = (text, r, shared) => { if (typeof r === 'string') return !r.trim() || text.includes(line(r, 40).replace(/…$/, '')); if (Array.isArray(r)) { const c = r.map((x) => String(x ?? '').trim()).filter((x) => x.length > 1); return !c.length || c.some((x) => text.includes(x.slice(0, 40))); } const all = rowNames(r), own = shared ? all.filter((v) => !shared.has(v)) : all, ids = own.length ? own : all; return !ids.length || ids.some((v) => v.length > 1 && text.includes(v)); };
const cell = (v) => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.join(', ') : Object.entries(v).map(([k, x]) => `${k} ${x}`).join(', ')) : String(v)).replace(/\s+\|\s+/g, ' / ');
function asLines(rows) {
  if (!rows.every(isRow)) return { head: '', lines: rows.map((r) => (typeof r === 'string' ? line(r, 300) : Array.isArray(r) ? r.map((x) => line(x, 120)).join(' | ') : JSON.stringify(flat(r)))) };
  const f = rows.map(flat), n = new Map(); for (const o of f) for (const k of Object.keys(o)) n.set(k, (n.get(k) || 0) + 1);
  const cols = [...n.keys()], filled = [...n.values()].reduce((a, b) => a + b, 0);
  if (rows.length < 3 || cols.length < 2 || cols.length > 14 || filled < cols.length * rows.length * 0.6) return { head: '', lines: f.map((o) => (Object.keys(o).length ? `• ${JSON.stringify(o)}` : '')) };
  return { head: cols.join(' | '), lines: f.map((o) => `• ${cols.map((k) => cell(o[k])).join(' | ')}`) };
}
export function rowsWhole(v, max = 4000) {
  const s = JSON.stringify(v ?? null); if (s.length <= max) return s;
  if (!Array.isArray(v)) return `${s.slice(0, max)}\n(cut here: ${s.length - max} more characters are only in this tool's data)`;
  const leaf = (o, pre = '') => Object.entries(o).flatMap(([k, x]) => (SECRET.test(k) || x == null || x === '' ? [] : isRow(x) ? leaf(x, `${pre}${k}.`) : [[pre + k, Array.isArray(x) ? (x.some((y) => y && typeof y === 'object') ? JSON.stringify(x) : x.join(', ')) : String(x)]]));
  const rows = v.map((r) => (isRow(r) ? new Map(leaf(r)) : null)), cols = [...new Set(rows.flatMap((m) => (m ? [...m.keys()] : [])))], one = rows.length > 2 && rows.every(Boolean) && cols.length > 1 && rows.reduce((n, m) => n + m.size, 0) >= cols.length * rows.length * 0.6;
  const head = one ? cols.join(' | ') : '', lines = one ? rows.map((m) => `• ${cols.map((k) => (m.get(k) || '').replace(/\s+\|\s+/g, ' / ').replace(/\s*\n\s*/g, ' ')).join(' | ')}`) : v.map((r) => `• ${JSON.stringify(r)}`), take = []; let left = Math.max(max, 7000) - head.length;
  for (const l of lines) { if (l.length + 1 > left) break; take.push(l); left -= l.length + 1; }
  if (!take.length) return `${s.slice(0, max)}\n(cut here, in the first of ${v.length}: the rest is only in this tool's data)`;
  return `${head ? head + '\n' : ''}${take.join('\n')}${take.length < v.length ? `\nShown here: the first ${take.length} of ${v.length}. For the others, ask for less at a time (a filter, a shorter period or a smaller limit).` : ''}`;
}
const LINK_KEYS = ['permalink', 'url', 'link', 'watchUrl', 'shareUrl', 'postUrl', 'permalinkUrl', 'webViewLink'], LIST_LINE = /^\s*(?:[•*-]|\d+[.)])\s/;
const KEYED_LINK = /[?&#][^=&]*(?:token|key|sig|signature|secret|password|auth|code)=|^https?:\/\/hooks\.|\/webhooks?\//i;
const linkId = (list, r) => { const own = `${list.split('.').pop().replace(/ies$/, 'y').replace(/s$/, '')}id`.toLowerCase(), v = r.id ?? Object.entries(r).find(([k]) => k.toLowerCase() === own)?.[1]; return /^(?:string|number)$/.test(typeof v) && String(v).length > 5 ? String(v) : ''; };
const hasWord = (l, v) => { for (let p = l.indexOf(v); p >= 0; p = l.indexOf(v, p + 1)) if (!/\w/.test(l[p - 1] || '') && !/\w/.test(l[p + v.length] || '')) return true; return false; };
export function linkRows(text, data, { max = 6000 } = {}) {
  if (!isRow(data) || typeof text !== 'string') return text;
  const ls = text.split('\n'), put = new Map();
  for (const [list, all] of lists(data)) {
    const rows = all.filter(isRow), n = new Map(); for (const r of rows) { const v = linkId(list, r); n.set(v, (n.get(v) || 0) + 1); }
    for (const r of rows) {
      const v = linkId(list, r); if (!v || n.get(v) > 1) continue;
      const u = LINK_KEYS.map((k) => r[k]).find((x) => typeof x === 'string' && /^https?:\/\/\S+$/.test(x) && x.length <= 200 && !KEYED_LINK.test(x)) || '';
      const at = ls.flatMap((l, i) => (LIST_LINE.test(l) && hasWord(l, v) ? [i] : [])); if (at.length === 1) put.set(at[0], (put.get(at[0]) || new Set()).add(u));
    }
  }
  let left = max;
  for (const [i, us] of [...put].sort((a, b) => a[0] - b[0])) { const [u] = us; if (us.size !== 1 || !u || /https?:\/\//.test(ls[i]) || text.includes(u)) continue; left -= u.length + 3; if (left < 0) break; ls[i] += ` · ${u}`; }
  return ls.join('\n');
}
export function dataInText(text, data, { max = 7000 } = {}) {
  if (!isRow(data)) return '';
  const t = String(text || ''), out = []; let left = max;
  const facts = Object.entries(data).filter(([k, v]) => !k.startsWith('_') && (/^(id|url|link|.*(?:Id|Url|URL|Link))$/.test(k) || PAGING.test(k)) && !SECRET.test(k) && ((typeof v === 'string' && v && v.length < 600 && !/^data:/i.test(v)) || typeof v === 'number') && !t.includes(String(v))).slice(0, 8);
  if (facts.length) { const s = facts.map(([k, v]) => `${k}: ${v}`).join(' · '); out.push(s); left -= s.length; }
  for (const k of ['text', 'content', 'answer', 'markdown', 'transcript', 'script', 'report', 'summary', 'prompt']) {
    const v = data[k]; if (typeof v !== 'string' || v.trim().length < 40 || t.includes(v.trim().slice(0, 40)) || left < 200) continue;
    const cut = v.trim().slice(0, left - 100); out.push(`${k}${cut.length < v.trim().length ? ` (first ${cut.length} of ${v.trim().length} characters)` : ''}:\n${cut}`); left -= cut.length;
  }
  for (const [k, rows] of lists(data)) {
    const shared = sharedNames(rows), unsaid = rows.filter((r) => !saysRow(t, r, shared)); if (unsaid.length * 2 <= rows.length) continue;
    const { head, lines } = asLines(rows), take = []; left -= head.length + 1; for (const s of lines) { if (!s) continue; if (s.length + 1 > left) break; take.push(s); left -= s.length + 1; }
    if (!take.length) { if (rows.length) out.push(`${k}: ${rows.length} rows, too long to list here`); continue; }
    out.push(`${k} (${take.length < rows.length ? `first ${take.length} of ${rows.length}` : rows.length}):\n${head ? head + '\n' : ''}${take.join('\n')}`);
  }
  return out.join('\n');
}
