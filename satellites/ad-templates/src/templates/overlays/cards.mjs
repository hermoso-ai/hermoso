
export const ACCENTS = Object.freeze({ red: '#ff3b30', lime: '#c6ff3d', yellow: '#ffd400', green: '#2ecc71', blue: '#2f6bff', orange: '#ff8a00', ink: '#111111', paper: '#ffffff' });

const bad = (m) => Object.assign(new Error(m), { status: 400, _userInput: true });
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = 120) => (typeof v === 'string' || typeof v === 'number') ? String(v).trim().slice(0, max) : '';
const num = (v, d) => (Number.isFinite(+v) ? +v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20})$/i;
const color = (v, d) => { const t = str(v, 40); return t && COLOR_RE.test(t) ? (ACCENTS[t] || t) : d; };
const fmt = (n) => `${Math.round(n * 1000) / 1000}s`;

export const ICONS = Object.freeze({
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/><rect x="4.5" y="9.5" width="10" height="5" rx="1" fill="currentColor" stroke="none"/>',
  battery_low: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/><rect x="4.5" y="9.5" width="3" height="5" rx="1" fill="currentColor" stroke="none"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  heart: '<path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5C19 15.6 12 20 12 20z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  thermometer: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  fire: '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8a7 7 0 0 0 7 7z"/>',
  leaf: '<path d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15z"/><path d="M5 19l8-8"/>',
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  gift: '<rect x="3" y="9" width="18" height="4"/><path d="M5 13v8h14v-8M12 9v12M12 9c-2-4-6-4-6-1.5S12 9 12 9zM12 9c2-4 6-4 6-1.5S12 9 12 9z"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  dollar: '<path d="M12 2v20M17 6.5C16 5 14.3 4.5 12 4.5c-3 0-5 1.4-5 3.6 0 5 10 2.6 10 7.6 0 2.3-2.2 3.8-5 3.8-2.6 0-4.4-.8-5.4-2.5"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
  sparkle: '<path d="M12 3l1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z"/>',
});
/** An icon value: a built-in name, an image (data: URI) or one or two characters of text (an emoji, a symbol). */
function iconHtml(icon, px, col = 'currentColor') {
  const v = String(icon ?? '').trim();
  if (ICONS[v]) return `<svg viewBox="0 0 24 24" width="${px}" height="${px}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:${col};display:block">${ICONS[v]}</svg>`;
  if (/^data:image\//.test(v)) return `<img src="${v}" style="width:${px}px;height:${px}px;object-fit:contain;display:block">`;
  return `<span style="font-size:${Math.round(px * 0.86)}px;line-height:1;display:block;font-family:'HM Sans',sans-serif;font-weight:800;color:${col}">${escHtml(v.slice(0, 4))}</span>`;
}
export function escHtml(t) { return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
const imgOrTile = (src, css) => (/^data:image\//.test(String(src || '')) ? `<img src="${src}" style="${css};object-fit:cover;display:block">` : `<div style="${css};background:linear-gradient(135deg,#e9e9ee,#cfd0d6)"></div>`);

export const CARD_KEYFRAMES = `
@keyframes ov-pop{0%{opacity:0;transform:scale(.55)}65%{opacity:1;transform:scale(1.07)}100%{opacity:1;transform:scale(1)}}
@keyframes ov-fade{from{opacity:0}to{opacity:1}}
@keyframes ov-out{from{opacity:1}to{opacity:0}}
@keyframes ov-up{from{opacity:0;transform:translateY(40%)}to{opacity:1;transform:none}}
@keyframes ov-down{from{opacity:0;transform:translateY(-60%)}to{opacity:1;transform:none}}
@keyframes ov-left{from{opacity:0;transform:translateX(-35%)}to{opacity:1;transform:none}}
@keyframes ov-right{from{opacity:0;transform:translateX(35%)}to{opacity:1;transform:none}}
@keyframes ov-drop{0%{opacity:0;transform:translateY(-120%) rotate(-6deg)}70%{opacity:1;transform:translateY(6%) rotate(1deg)}100%{opacity:1;transform:none}}
@keyframes ov-draw{to{stroke-dashoffset:0}}
@keyframes ov-dim{to{opacity:.45}}
@keyframes ov-hot{from{color:var(--hot)}to{color:var(--cool)}}
@keyframes ov-on{from{opacity:0}to{opacity:1}}
@keyframes ov-off{from{opacity:1}to{opacity:0}}
@keyframes ov-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
@keyframes ov-grow{from{transform:scaleX(var(--from))}to{transform:scaleX(var(--to))}}
@keyframes ov-type{from{max-width:0}to{max-width:100%}}
@keyframes ov-roll{from{transform:translateY(0)}to{transform:translateY(var(--roll))}}
@keyframes ov-sup{from{opacity:0;transform:translateY(5%)}to{opacity:1;transform:none}}
@keyframes ov-sdown{from{opacity:0;transform:translateY(-5%)}to{opacity:1;transform:none}}
@keyframes ov-spop{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:none}}`;
const EASE = 'cubic-bezier(.2,.9,.3,1.15)';
const SHELL_ANIM = { 'ov-up': 'ov-sup', 'ov-down': 'ov-sdown', 'ov-pop': 'ov-spop' };
const shell = (ctx, inner, anim = 'ov-fade') => `<div style="position:absolute;inset:0;animation:ov-out .3s linear ${fmt(ctx.t0 + Math.max(0.3, ctx.dur - 0.3))} both"><div style="position:absolute;inset:0;animation:${SHELL_ANIM[anim] || anim} .35s ${anim === 'ov-pop' ? EASE : 'ease-out'} ${fmt(ctx.t0)} both">${inner}</div></div>`;
const windowed = (ctx, a, b, html, anim = 'ov-pop', len = 0.42) => `<div style="animation:ov-off .001s linear ${fmt(ctx.t0 + b)} both"><div style="animation:${anim} ${len}s ${EASE} ${fmt(ctx.t0 + a)} both">${html}</div></div>`;
const enter = (ctx, a, anim = 'ov-pop', len = 0.42) => `animation:${anim} ${len}s ${EASE} ${fmt(ctx.t0 + a)} both;`;
/** Item times: each item's own `at`, else spread evenly across the card. */
function itemTimes(items, dur, lead = 0.25, tail = 0.6) {
  const n = items.length; const span = Math.max(0.1, dur - lead - tail);
  return items.map((it, i) => (Number.isFinite(+it?.at) ? clamp(+it.at, 0, Math.max(0, dur - 0.2)) : lead + (n > 1 ? (span * i) / n : 0)));
}
const geo = (ctx) => { const P = ctx.H >= ctx.W; const u = (Math.min(ctx.W, ctx.H) / 100) * (P ? 1.2 : 1); return { P, u, W: ctx.W, H: ctx.H }; };
const FONT = { sans: "'HM Sans',-apple-system,Arial,sans-serif", condensed: "'HM Condensed',Impact,sans-serif", hand: "'HM Hand','Comic Sans MS',cursive", serif: "'HM Display Serif',Georgia,serif", elegant: "'HM Elegant',Georgia,serif", mono: "'HM Mono',Menlo,monospace", rounded: "'HM Rounded',Arial,sans-serif" };
export const CARD_FONT_IDS = Object.freeze(Object.keys(FONT));
const shadowCard = 'box-shadow:0 18px 50px rgba(0,0,0,.28),0 2px 6px rgba(0,0,0,.18);';
const textShadow = 'text-shadow:0 2px 12px rgba(0,0,0,.55),0 1px 2px rgba(0,0,0,.6);';

function list(spec, key, { min = 1, max = 20, item }) {
  const v = spec[key];
  if (!Array.isArray(v) || v.length < min || v.length > max) throw bad(`${key} is a list of ${min} to ${max}.`);
  return v.map((x, i) => item(x, `${key}[${i}]`));
}
const textItem = (max = 80) => (x, w) => { const o = isObj(x) ? x : { text: x }; const text = str(o.text, max); if (!text) throw bad(`${w}.text is the words to show (up to ${max} characters).`); return { ...o, text, at: o.at == null ? undefined : num(o.at, undefined) }; };
const oneOf = (v, opts, d, k) => { if (v == null || v === '') return d; if (!opts.includes(v)) throw bad(`${k} is one of: ${opts.join(', ')}.`); return v; };

export const CARDS = {};
const card = (kind, about, normalize, html) => { CARDS[kind] = Object.freeze({ kind, about, normalize, html }); };

card('numbered_list', 'a numbered list that builds one item at a time (or one big "#N" item at a time with mode "one"); the item being said is lit in the accent',
  (s) => ({ title: str(s.title, 60), items: list(s, 'items', { max: 20, item: textItem(70) }), style: oneOf(s.style, ['sans', 'hand'], 'sans', 'style'), side: oneOf(s.side, ['left', 'right', 'center'], 'left', 'side'), mode: oneOf(s.mode, ['build', 'one'], 'build', 'mode'), accent: color(s.accent, ACCENTS.red), highlight: s.highlight !== false }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const ts = itemTimes(s.items, ctx.dur); const n = s.items.length; const esc = ctx.esc;
    if (s.mode === 'one') {
      const head = s.title ? `<div style="position:absolute;top:${H * 0.1}px;left:0;right:0;text-align:center;font:800 ${u * 6.2}px/1.05 ${FONT.sans};color:#fff;${textShadow}padding:0 ${u * 6}px">${esc(s.title)}</div>` : '';
      const rows = s.items.map((it, i) => windowed(ctx, ts[i], i + 1 < n ? ts[i + 1] : ctx.dur + 1, `<div style="position:absolute;left:${W * 0.07}px;right:${W * 0.07}px;top:${H * (P ? 0.25 : 0.32)}px;display:flex;align-items:center;gap:${u * 3}px"><div style="font:900 ${u * 13}px/1 ${FONT.condensed};color:${s.accent};${textShadow}">#${i + 1}</div><div style="font:800 ${u * 5}px/1.15 ${FONT.sans};color:#fff;text-transform:uppercase;${textShadow}">${esc(it.text)}</div></div>`, 'ov-left', 0.32)).join('');
      return shell(ctx, head + rows);
    }
    const hand = s.style === 'hand';
    const top = H * (s.title ? 0.2 : 0.12), avail = H * (P ? 0.62 : 0.74);
    const fs = clamp(avail / (n * 1.45), u * 2.6, u * (hand ? 8 : 6.4));
    const colW = s.side === 'center' ? W * 0.84 : W * (P ? 0.62 : 0.42);
    const left = s.side === 'left' ? W * 0.06 : s.side === 'right' ? W - colW - W * 0.06 : (W - colW) / 2;
    const title = s.title ? `<div style="position:absolute;left:${left}px;width:${colW}px;top:${H * 0.08}px;font:${hand ? 700 : 900} ${u * 6.4}px/1.05 ${hand ? FONT.hand : FONT.sans};color:#fff;${textShadow}text-align:${s.side === 'right' ? 'right' : 'left'};${enter(ctx, 0, 'ov-down')}">${esc(s.title)}</div>` : '';
    const rows = s.items.map((it, i) => {
      const nxt = i + 1 < n ? ts[i + 1] : null;
      const lit = s.highlight && nxt != null ? `--hot:${s.accent};--cool:#fff;color:${s.accent};animation:ov-hot .25s linear ${fmt(ctx.t0 + nxt)} both;` : s.highlight && nxt == null ? `color:${s.accent};` : 'color:#fff;';
      const dim = s.highlight && !hand && nxt != null ? `animation:ov-dim .3s linear ${fmt(ctx.t0 + nxt)} both;` : '';
      return `<div style="${dim}"><div style="display:flex;gap:${fs * 0.45}px;align-items:baseline;font:${hand ? 700 : 800} ${fs}px/1.25 ${hand ? FONT.hand : FONT.sans};${textShadow}${enter(ctx, ts[i], hand ? 'ov-fade' : 'ov-left', hand ? 0.5 : 0.35)}"><span style="${lit}min-width:${fs * 1.2}px">${i + 1}.</span><span style="${lit}">${esc(it.text)}</span></div></div>`;
    }).join('');
    return shell(ctx, title + `<div style="position:absolute;left:${left}px;width:${colW}px;top:${top}px;${hand ? 'transform:rotate(-2deg);' : ''}">${rows}</div>`);
  });

card('tier_board', 'a ranked board of rows (default: very / kinda / not important) that each item drops into as it is named',
  (s) => ({ rows: s.rows == null ? [{ label: 'Very important', color: ACCENTS.green }, { label: 'Kinda important', color: ACCENTS.yellow }, { label: 'Not important', color: ACCENTS.red }] : list(s, 'rows', { min: 2, max: 5, item: (x, w) => ({ label: str(isObj(x) ? x.label : x, 24) || (() => { throw bad(`${w}.label is the row name.`); })(), color: color(isObj(x) ? x.color : null, ['#2ecc71', '#ffd400', '#ff8a00', '#ff3b30', '#8e8e93'][+w.match(/\d+/)[0]]) }) }),
    items: list(s, 'items', { max: 15, item: (x, w) => { const o = textItem(24)(x, w); if (!Number.isInteger(+o.row) || +o.row < 0) throw bad(`${w}.row is the 0-based row it drops into.`); return { ...o, row: +o.row, icon: o.icon ? str(o.icon, 4000) : '' }; } }), title: str(s.title, 50) }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const ts = itemTimes(s.items, ctx.dur);
    const bw = P ? W * 0.92 : W * 0.52, bx = P ? W * 0.04 : W * 0.03, by = H * (P ? 0.07 : 0.08), rh = P ? H * 0.12 : H * 0.84 / s.rows.length - u;
    const labW = bw * 0.26, tile = rh * 0.78;
    const rows = s.rows.map((r, i) => {
      const its = s.items.map((it, k) => ({ it, k })).filter((x) => Math.min(x.it.row, s.rows.length - 1) === i);
      const tiles = its.map(({ it, k }) => `<div style="${enter(ctx, ts[k], 'ov-drop', 0.5)}width:${tile * 1.12}px;height:${tile}px;background:#fff;border-radius:${u * 1.4}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${u * 0.4}px;${shadowCard}">${it.icon ? iconHtml(it.icon, tile * 0.42, '#111') : ''}<div style="font:800 ${clamp(tile * 0.17, u * 1.4, u * 2.6)}px/1.05 ${FONT.sans};color:#111;text-align:center;padding:0 ${u * 0.4}px">${esc(it.text)}</div></div>`).join('');
      return `<div style="display:flex;height:${rh}px;margin-bottom:${u * 0.8}px;background:rgba(15,15,20,.62);border-radius:${u * 1.6}px;overflow:hidden"><div style="width:${labW}px;background:${r.color};display:flex;align-items:center;justify-content:center;font:900 ${u * 2.6}px/1.05 ${FONT.sans};color:#111;text-align:center;text-transform:uppercase;padding:0 ${u}px">${esc(r.label)}</div><div style="flex:1;display:flex;align-items:center;gap:${u * 1.2}px;padding:0 ${u * 1.2}px">${tiles}</div></div>`;
    }).join('');
    const title = s.title ? `<div style="font:900 ${u * 4.4}px/1.1 ${FONT.sans};color:#fff;${textShadow}margin-bottom:${u}px">${esc(s.title)}</div>` : '';
    return shell(ctx, `<div style="position:absolute;left:${bx}px;top:${by}px;width:${bw}px">${title}${rows}</div>`, 'ov-down');
  });

card('scoreboard', 'a persistent scoreboard of labelled columns (default HURTS / NO EFFECT / HELPS) that fills with an icon per verdict',
  (s) => ({ columns: s.columns == null ? [{ label: 'Hurts', color: ACCENTS.red }, { label: 'No effect', color: ACCENTS.yellow }, { label: 'Helps', color: ACCENTS.green }] : list(s, 'columns', { min: 2, max: 4, item: (x, w) => ({ label: str(isObj(x) ? x.label : x, 16) || (() => { throw bad(`${w}.label is the column name.`); })(), color: color(isObj(x) ? x.color : null, '#8e8e93') }) }),
    items: list(s, 'items', { max: 18, item: (x, w) => { if (!isObj(x) || !Number.isInteger(+x.column)) throw bad(`${w} is {icon, column, at}: column is the 0-based column.`); return { icon: str(x.icon, 4000) || 'check', column: +x.column, at: x.at == null ? undefined : num(x.at, undefined), label: str(x.label, 14) }; } }) }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const ts = itemTimes(s.items, ctx.dur);
    const bw = P ? W * 0.92 : W * 0.6, bx = (W - bw) / 2, by = H * 0.045, nc = s.columns.length, cw = bw / nc, ic = u * (P ? 6.2 : 5.4);
    const cols = s.columns.map((c, i) => {
      const its = s.items.map((it, k) => ({ it, k })).filter((x) => Math.min(x.it.column, nc - 1) === i);
      return `<div style="width:${cw - u}px;background:rgba(12,12,16,.66);border-radius:${u * 1.6}px;padding:${u}px;border-top:${u * 0.8}px solid ${c.color}"><div style="font:900 ${u * 2.9}px/1 ${FONT.sans};color:${c.color};text-transform:uppercase;text-align:center;letter-spacing:.04em">${esc(c.label)}</div><div style="display:flex;flex-wrap:wrap;gap:${u * 0.8}px;justify-content:center;margin-top:${u}px;min-height:${ic + u}px">${its.map(({ it, k }) => `<div style="${enter(ctx, ts[k])}width:${ic}px;height:${ic}px;border-radius:${u * 1.2}px;background:#fff;display:flex;align-items:center;justify-content:center">${iconHtml(it.icon, ic * 0.62, '#111')}</div>`).join('')}</div></div>`;
    }).join('');
    return shell(ctx, `<div style="position:absolute;left:${bx}px;top:${by}px;width:${bw}px;display:flex;justify-content:space-between">${cols}</div>`, 'ov-down');
  });

card('icon_tile', 'a large rounded app-icon tile centre frame (a built-in icon, a picture or a symbol) with an optional label',
  (s) => ({ icon: str(s.icon, 4000) || (() => { throw bad('icon is a built-in icon name, an image or a symbol.'); })(), label: str(s.label, 30), color: color(s.color, '#ffffff'), ink: color(s.ink, '#111111'), y: clamp(num(s.y, 0.42), 0.15, 0.85) }),
  (s, ctx) => { const { u, W, H } = geo(ctx); const sz = u * 26; return shell(ctx, `<div style="position:absolute;left:${(W - sz) / 2}px;top:${H * s.y - sz / 2}px;width:${sz}px;display:flex;flex-direction:column;align-items:center;${enter(ctx, 0)}"><div style="width:${sz}px;height:${sz}px;border-radius:${sz * 0.23}px;background:${s.color};display:flex;align-items:center;justify-content:center;${shadowCard}">${iconHtml(s.icon, sz * 0.58, s.ink)}</div>${s.label ? `<div style="margin-top:${u * 1.6}px;font:800 ${u * 4}px/1.1 ${FONT.sans};color:#fff;${textShadow}text-align:center;white-space:nowrap">${ctx.esc(s.label)}</div>` : ''}</div>`, 'ov-fade'); });

card('step_chips', 'a row of step chips with the current step lit in the accent as it advances',
  (s) => ({ steps: list(s, 'steps', { min: 2, max: 6, item: textItem(16) }), position: oneOf(s.position, ['top', 'bottom'], 'top', 'position'), accent: color(s.accent, ACCENTS.red) }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const ts = itemTimes(s.steps, ctx.dur, 0); const n = s.steps.length;
    const chips = s.steps.map((st, i) => {
      const on = ts[i], off = i + 1 < n ? ts[i + 1] : ctx.dur + 1;
      const base = `padding:${u * 1.2}px ${u * 2.2}px;border-radius:${u * 5}px;font:900 ${u * (P ? 3.2 : 2.8)}px/1 ${FONT.sans};letter-spacing:.06em;text-transform:uppercase;white-space:nowrap`;
      return `<div style="position:relative"><div style="${base};background:rgba(255,255,255,.92);color:#111">${ctx.esc(st.text)}</div><div style="position:absolute;inset:0;${base};background:${s.accent};color:#fff;animation:ov-off .2s linear ${fmt(ctx.t0 + off)} both"><div style="position:absolute;inset:0;${base};background:${s.accent};color:#fff;transform-origin:center;animation:ov-pop .35s ${EASE} ${fmt(ctx.t0 + on)} both">${ctx.esc(st.text)}</div></div></div>`;
    }).join('');
    const y = s.position === 'top' ? `top:${H * (P ? 0.08 : 0.07)}px` : `bottom:${H * (P ? 0.2 : 0.1)}px`;
    return shell(ctx, `<div style="position:absolute;left:0;right:0;${y};display:flex;justify-content:center;gap:${u * 1.4}px">${chips}</div>`, 'ov-down');
  });

card('progress_hud', 'a labelled progress meter that animates from one level to another, with an optional pulsing button',
  (s) => ({ label: str(s.label, 18) || 'PROGRESS', from: clamp(num(s.from, 1), 0, 1), to: clamp(num(s.to, 0.2), 0, 1), at: clamp(num(s.at, 0.4), 0, 60), over: clamp(num(s.over, 1.6), 0.2, 30), button: str(s.button, 14), accent: color(s.accent, ACCENTS.orange), position: oneOf(s.position, ['top', 'bottom'], 'bottom', 'position') }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const bw = W * (P ? 0.9 : 0.5); const bh = u * 3.4;
    const y = s.position === 'top' ? `top:${H * 0.08}px` : `bottom:${H * (P ? 0.22 : 0.1)}px`;
    const btn = s.button ? `<div style="margin-left:${u * 2}px;padding:${u * 1.3}px ${u * 2.6}px;border-radius:${u * 1.4}px;background:${s.accent};color:#fff;font:900 ${u * 3}px/1 ${FONT.sans};letter-spacing:.06em;animation:ov-pulse .9s ease-in-out ${fmt(ctx.t0 + s.at)} 6;${shadowCard}">${ctx.esc(s.button)}</div>` : '';
    return shell(ctx, `<div style="position:absolute;left:${(W - bw) / 2}px;width:${bw}px;${y};display:flex;align-items:center"><div style="flex:1;min-width:0;background:rgba(12,12,16,.78);border-radius:${u * 1.6}px;padding:${u * 1.4}px ${u * 1.8}px"><div style="display:flex;justify-content:space-between;font:800 ${u * 2.4}px/1 ${FONT.mono};color:#fff;letter-spacing:.12em;margin-bottom:${u}px"><span>${ctx.esc(s.label.toUpperCase())}</span><span style="color:${s.accent}">${s.to < s.from ? '▼' : '▲'}</span></div><div style="height:${bh}px;border-radius:${bh / 2}px;background:rgba(255,255,255,.18);overflow:hidden"><div style="height:100%;width:100%;background:linear-gradient(90deg,${s.accent},#ffd400);transform-origin:left;--from:${s.from};--to:${s.to};transform:scaleX(${s.from});animation:ov-grow ${s.over}s ease-in-out ${fmt(ctx.t0 + s.at)} both"></div></div></div>${btn}</div>`, 'ov-up');
  });

card('step_numeral', 'a giant step numeral that slides in from a side, with an optional small label under it',
  (s) => ({ n: str(s.n, 3) || (() => { throw bad('n is the numeral to show, e.g. "3".'); })(), label: str(s.label, 24), color: color(s.color, ACCENTS.red), side: oneOf(s.side, ['left', 'right'], 'left', 'side'), y: clamp(num(s.y, 0.3), 0.1, 0.8) }),
  (s, ctx) => { const { u, W, H } = geo(ctx); const fs = u * 38; return shell(ctx, `<div style="position:absolute;${s.side}:${W * 0.05}px;top:${H * s.y - fs * 0.5}px;text-align:${s.side};${enter(ctx, 0, s.side === 'left' ? 'ov-left' : 'ov-right', 0.45)}"><div style="font:400 ${fs}px/0.9 ${FONT.condensed};color:${s.color};text-shadow:0 8px 30px rgba(0,0,0,.35)">${ctx.esc(s.n)}</div>${s.label ? `<div style="font:900 ${u * 3.6}px/1.1 ${FONT.sans};color:#fff;text-transform:uppercase;${textShadow}">${ctx.esc(s.label)}</div>` : ''}</div>`, 'ov-fade'); });

card('title_card', 'a full-bleed colour card with one bold line and an optional small line, covering the frame',
  (s) => ({ text: str(s.text, 90) || (() => { throw bad('text is the line on the card.'); })(), sub: str(s.sub, 90), background: color(s.background, '#8b1a1a'), color: color(s.color, '#ffffff'), font: oneOf(s.font, ['sans', 'condensed', 'serif', 'elegant', 'hand'], 'sans', 'font'), align: oneOf(s.align, ['center', 'left'], 'center', 'align') }),
  (s, ctx) => {
    const { u, W, H } = geo(ctx); const len = [...s.text].length; const fs = clamp(u * 15 * Math.sqrt(10 / Math.max(10, len)), u * 6, u * (s.font === 'condensed' ? 17 : 13));
    const face = s.font === 'sans' ? `900 ${fs}px/1.02 ${FONT.sans}` : s.font === 'hand' ? `700 ${fs * 1.15}px/1 ${FONT.hand}` : s.font === 'elegant' ? `italic 400 ${fs * 1.2}px/1 ${FONT.elegant}` : s.font === 'serif' ? `700 ${fs}px/1.05 ${FONT.serif}` : `400 ${fs * 1.15}px/1 ${FONT.condensed}`;
    return shell(ctx, `<div style="position:absolute;inset:0;background:${s.background};display:flex;flex-direction:column;justify-content:center;align-items:${s.align === 'left' ? 'flex-start' : 'center'};padding:0 ${W * 0.08}px;text-align:${s.align}"><div style="font:${face};color:${s.color};text-wrap:balance;${s.font === 'sans' || s.font === 'condensed' ? 'text-transform:uppercase;' : ''}${enter(ctx, 0.05, 'ov-up', 0.45)}">${ctx.esc(s.text)}</div>${s.sub ? `<div style="margin-top:${u * 2.4}px;font:500 ${u * 3.6}px/1.3 ${FONT.sans};color:${s.color};opacity:.9;${enter(ctx, 0.25, 'ov-fade', 0.5)}">${ctx.esc(s.sub)}</div>` : ''}</div>`, 'ov-fade');
  });

card('keyword_chips', 'outlined (or filled) keyword chips that pop in one by one',
  (s) => ({ words: list(s, 'words', { max: 6, item: textItem(22) }), style: oneOf(s.style, ['outline', 'filled'], 'outline', 'style'), y: clamp(num(s.y, 0.3), 0.08, 0.9), color: color(s.color, '#ffffff') }),
  (s, ctx) => { const { u, W, H } = geo(ctx); const ts = itemTimes(s.words, ctx.dur); return shell(ctx, `<div style="position:absolute;left:${W * 0.06}px;right:${W * 0.06}px;top:${H * s.y}px;transform:translateY(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:${u * 1.6}px">${s.words.map((w, i) => `<div style="${enter(ctx, ts[i])}padding:${u * 1.1}px ${u * 2.6}px;border-radius:${u * 5}px;border:${u * 0.5}px solid ${s.color};${s.style === 'filled' ? `background:${s.color};color:#111;` : `color:${s.color};background:rgba(0,0,0,.18);${textShadow}`}font:800 ${u * 4}px/1 ${FONT.sans}">${ctx.esc(w.text)}</div>`).join('')}</div>`); });

const DOODLES = {
  halo: 'M15 52 C10 30 40 14 62 16 C86 18 96 34 88 50 C80 66 44 70 26 62 C14 56 18 40 34 34',
  circle: 'M50 10 C78 8 94 28 92 52 C90 78 64 92 42 88 C18 84 6 62 10 40 C14 20 34 10 56 12',
  underline: 'M6 60 C26 52 52 56 70 54 C80 53 88 50 94 48',
  arrow: 'M10 80 C30 60 50 44 84 22 M62 20 L86 20 L82 44',
  star: 'M50 8 L61 38 L93 38 L67 57 L77 88 L50 69 L23 88 L33 57 L7 38 L39 38 Z',
  sparkle: 'M50 6 C54 36 64 46 94 50 C64 54 54 64 50 94 C46 64 36 54 6 50 C36 46 46 36 50 6 Z',
  burst: 'M50 4 L50 22 M50 78 L50 96 M4 50 L22 50 M78 50 L96 50 M17 17 L30 30 M70 70 L83 83 M83 17 L70 30 M30 70 L17 83',
  heart: 'M50 88 C20 66 6 48 10 30 C14 12 40 10 50 30 C60 10 86 12 90 30 C94 48 80 66 50 88 Z',
  bubble: 'M14 18 C40 8 76 8 90 22 C100 38 92 58 72 62 L54 64 L40 84 L42 64 C20 64 6 52 8 36 C9 28 11 22 14 18 Z',
  stick_figure: 'M50 14 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0 M50 23 L50 58 M50 34 L32 48 M50 34 L68 46 M50 58 L36 84 M50 58 L64 84',
};
export const DOODLE_SHAPES = Object.freeze(Object.keys(DOODLES));
card('doodle', `a hand-drawn line that draws itself on: ${Object.keys(DOODLES).join(', ')}; a bubble can hold a few words`,
  (s) => ({ shape: oneOf(s.shape, Object.keys(DOODLES), null, 'shape') || (() => { throw bad(`shape is one of: ${Object.keys(DOODLES).join(', ')}.`); })(), x: clamp(num(s.x, 0.5), 0, 1), y: clamp(num(s.y, 0.4), 0, 1), size: clamp(num(s.size, 0.3), 0.05, 0.9), color: color(s.color, '#ffffff'), rotate: clamp(num(s.rotate, 0), -180, 180), text: str(s.text, 30), at: clamp(num(s.at, 0), 0, 60), draw: clamp(num(s.draw, 0.7), 0.15, 4) }),
  (s, ctx) => {
    const { u, W, H } = geo(ctx); const sz = Math.min(W, H) * s.size; const len = 900;
    const text = s.text ? `<div style="position:absolute;left:12%;right:12%;top:${s.shape === 'bubble' ? '18%' : '30%'};height:42%;display:flex;align-items:center;justify-content:center;text-align:center;font:700 ${clamp(sz * 0.16, u * 2.4, u * 7)}px/1 ${FONT.hand};color:${s.color};${textShadow}${enter(ctx, s.at + s.draw * 0.6, 'ov-fade', 0.3)}">${ctx.esc(s.text)}</div>` : '';
    return shell(ctx, `<div style="position:absolute;left:${W * s.x - sz / 2}px;top:${H * s.y - sz / 2}px;width:${sz}px;height:${sz}px;transform:rotate(${s.rotate}deg)"><svg viewBox="0 0 100 100" width="${sz}" height="${sz}" style="overflow:visible;filter:drop-shadow(0 2px 4px rgba(0,0,0,.45))"><path d="${DOODLES[s.shape]}" fill="none" stroke="${s.color}" stroke-width="${clamp(450 / sz, 2.2, 6)}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${len}" stroke-dashoffset="${len}" style="animation:ov-draw ${s.draw}s ease-out ${fmt(ctx.t0 + s.at)} forwards"/></svg>${text}</div>`, 'ov-on');
  });

card('product_inset', 'a square inset picture in a corner (white border, soft shadow) that swaps to each new image at its time, with an optional label',
  (s) => {
    const imgs = s.images != null ? list(s, 'images', { max: 20, item: (x, w) => { const o = isObj(x) ? x : { src: x }; if (!str(o.src, 8e6)) throw bad(`${w}.src is the picture.`); return { src: String(o.src), at: o.at == null ? undefined : num(o.at, undefined), label: str(o.label, 30) }; } }) : (s.image ? [{ src: String(s.image), label: str(s.label, 30) }] : null);
    if (!imgs) throw bad('images is the list of pictures to show ({src, at, label}), or image for one.');
    return { images: imgs, corner: oneOf(s.corner, ['top-right', 'top-left', 'bottom-right', 'bottom-left'], 'top-right', 'corner'), size: clamp(num(s.size, 0.34), 0.15, 0.6), sub: str(s.sub, 40) };
  },
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const sz = Math.min(W, H) * s.size * (P ? 1 : 0.85); const ts = itemTimes(s.images, ctx.dur, 0); const n = s.images.length;
    const [v, hz] = s.corner.split('-'); const pos = `${v}:${H * (v === 'top' ? (P ? 0.09 : 0.07) : (P ? 0.2 : 0.08))}px;${hz}:${W * 0.05}px`;
    const frames = s.images.map((im, i) => windowed(ctx, ts[i], i + 1 < n ? ts[i + 1] : ctx.dur + 1, `<div style="position:absolute;inset:0">${imgOrTile(im.src, `width:${sz}px;height:${sz}px;border-radius:${u}px`)}${im.label ? `<div style="position:absolute;left:${u}px;bottom:${u}px;padding:${u * 0.6}px ${u * 1.2}px;background:rgba(0,0,0,.66);color:#fff;border-radius:${u * 0.8}px;font:800 ${u * 2.4}px/1 ${FONT.sans}">${ctx.esc(im.label)}</div>` : ''}</div>`, 'ov-fade', 0.18)).join('');
    return shell(ctx, `<div style="position:absolute;${pos};width:${sz}px;height:${sz}px;padding:${u * 0.8}px;background:#fff;border-radius:${u * 1.6}px;${shadowCard}"><div style="position:relative;width:${sz}px;height:${sz}px">${frames}</div>${s.sub ? `<div style="position:absolute;left:0;right:0;top:100%;margin-top:${u}px;text-align:center;font:800 ${u * 2.8}px/1.1 ${FONT.sans};color:#fff;${textShadow}">${ctx.esc(s.sub)}</div>` : ''}</div>`, 'ov-pop');
  });

card('header', 'a persistent header across the top: a title, an optional second line, and an optional tag such as "DAY 17"',
  (s) => ({ title: str(s.title, 50) || (() => { throw bad('title is the header line.'); })(), sub: str(s.sub, 60), tag: str(s.tag, 16), accent: color(s.accent, ACCENTS.lime), style: oneOf(s.style, ['plain', 'bar'], 'plain', 'style') }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const bar = s.style === 'bar';
    const tag = s.tag ? `<div style="display:inline-block;margin-bottom:${u * 1.2}px;padding:${u * 0.8}px ${u * 1.8}px;border-radius:${u * 0.8}px;background:${s.accent};color:#111;font:900 ${u * 3}px/1 ${FONT.mono};letter-spacing:.08em">${ctx.esc(s.tag.toUpperCase())}</div>` : '';
    return shell(ctx, `<div style="position:absolute;left:0;right:0;top:${H * (P ? 0.06 : 0.05)}px;display:flex;justify-content:center"><div style="text-align:center;max-width:${W * 0.9}px;${bar ? `background:rgba(10,10,14,.72);padding:${u * 1.8}px ${u * 3}px;border-radius:${u * 1.8}px;` : ''}">${tag}<div style="font:900 ${u * (P ? 6 : 5)}px/1.05 ${FONT.sans};color:#fff;${bar ? '' : textShadow}">${ctx.esc(s.title)}</div>${s.sub ? `<div style="margin-top:${u * 0.8}px;font:600 ${u * 3.4}px/1.15 ${FONT.sans};color:${bar ? 'rgba(255,255,255,.86)' : '#fff'};${bar ? '' : textShadow}">${ctx.esc(s.sub)}</div>` : ''}</div></div>`, 'ov-down');
  });

card('sticker', 'a small persistent sticker in a corner, slightly tilted, such as an episode or series title',
  (s) => ({ text: str(s.text, 28) || (() => { throw bad('text is the sticker words.'); })(), background: color(s.background, ACCENTS.orange), color: color(s.color, '#ffffff'), corner: oneOf(s.corner, ['bottom-right', 'bottom-left', 'top-right', 'top-left'], 'bottom-right', 'corner'), rotate: clamp(num(s.rotate, -4), -20, 20) }),
  (s, ctx) => { const { P, u, W, H } = geo(ctx); const [v, hz] = s.corner.split('-'); return shell(ctx, `<div style="position:absolute;${v}:${H * (v === 'bottom' ? (P ? 0.2 : 0.08) : 0.07)}px;${hz}:${W * 0.05}px;transform:rotate(${s.rotate}deg)"><div style="${enter(ctx, 0)}padding:${u * 1.4}px ${u * 2.4}px;border-radius:${u * 1.4}px;background:${s.background};color:${s.color};font:900 ${u * 3.2}px/1 ${FONT.sans};letter-spacing:.05em;text-transform:uppercase;border:${u * 0.45}px solid #fff;${shadowCard}">${ctx.esc(s.text)}</div></div>`, 'ov-on'); });

const cardBox = (u, w, inner, dark = false) => `<div style="width:${w}px;border-radius:${u * 2.2}px;background:${dark ? '#16161c' : '#ffffff'};color:${dark ? '#f2f2f5' : '#111'};overflow:hidden;${shadowCard}">${inner}</div>`;
const chrome = (u, title, dark) => `<div style="display:flex;align-items:center;gap:${u * 0.8}px;padding:${u * 1.2}px ${u * 1.6}px;border-bottom:1px solid ${dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)'}">${['#ff5f57', '#febc2e', '#28c840'].map((c) => `<span style="width:${u * 1.1}px;height:${u * 1.1}px;border-radius:50%;background:${c}"></span>`).join('')}<span style="margin-left:${u}px;font:700 ${u * 2.2}px/1 ${FONT.sans};opacity:.75">${title}</span></div>`;
card('app_card', 'a floating app window: variant prompt (a prompt typed into a box), chat (bubbles), tool (a panel of rows and buttons), code (an editor), landing (a hero line and a button), notification (a banner), or image (a picture with a caption)',
  (s) => {
    const variant = oneOf(s.variant, ['prompt', 'chat', 'tool', 'code', 'landing', 'notification', 'image'], 'tool', 'variant');
    const o = { variant, title: str(s.title, 40), position: oneOf(s.position, ['top', 'center', 'bottom', 'left', 'right'], 'top', 'position'), accent: color(s.accent, ACCENTS.lime), dark: s.dark === true };
    if (variant === 'prompt') { o.prompt = str(s.prompt, 120) || (() => { throw bad('prompt is the text typed into the box.'); })(); o.button = str(s.button, 16) || 'Generate'; }
    if (variant === 'chat') o.messages = list(s, 'messages', { max: 6, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {from:'me'|'them', text}.`); return { from: x.from === 'me' ? 'me' : 'them', text: str(x.text, 120) || (() => { throw bad(`${w}.text is the message.`); })(), at: x.at == null ? undefined : num(x.at, undefined) }; } });
    if (variant === 'tool' || variant === 'code') o.lines = list(s, 'lines', { max: 10, item: textItem(variant === 'code' ? 60 : 50) });
    if (variant === 'tool') o.buttons = Array.isArray(s.buttons) ? s.buttons.slice(0, 3).map((b) => str(b, 16)).filter(Boolean) : [];
    if (variant === 'landing') { o.headline = str(s.headline, 50) || (() => { throw bad('headline is the hero line.'); })(); o.sub = str(s.sub, 80); o.button = str(s.button, 18) || 'Get started'; }
    if (variant === 'notification') { o.app = str(s.app, 24) || 'App'; o.text = str(s.text, 100) || (() => { throw bad('text is the notification line.'); })(); o.icon = str(s.icon, 4000) || 'bolt'; }
    if (variant === 'image') { o.image = String(s.image || ''); o.caption = str(s.caption, 60); }
    return o;
  },
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const dark = s.dark; const w = P ? W * 0.84 : W * 0.4;
    const place = s.position === 'left' ? `left:${W * 0.05}px;top:${H * 0.2}px` : s.position === 'right' ? `right:${W * 0.05}px;top:${H * 0.2}px` : `left:${(W - w) / 2}px;${s.position === 'bottom' ? `bottom:${H * (P ? 0.2 : 0.1)}px` : s.position === 'center' ? `top:${H * 0.32}px` : `top:${H * (P ? 0.08 : 0.1)}px`}`;
    const body = (() => {
      if (s.variant === 'prompt') return chrome(u, esc(s.title || 'New'), dark) + `<div style="padding:${u * 2}px"><div style="border:2px solid ${dark ? 'rgba(255,255,255,.14)' : '#e3e3e8'};border-radius:${u * 1.4}px;padding:${u * 1.6}px;font:500 ${u * 3}px/1.35 ${FONT.sans};min-height:${u * 9}px"><span style="display:inline-block;max-width:0;overflow:hidden;white-space:nowrap;vertical-align:bottom;animation:ov-type ${Math.min(2.4, 0.04 * s.prompt.length + 0.4)}s steps(${Math.max(4, s.prompt.length)}) ${fmt(ctx.t0 + 0.35)} forwards">${esc(s.prompt)}</span><span style="display:inline-block;width:2px;height:${u * 3.2}px;background:${s.accent};vertical-align:bottom;margin-left:2px"></span></div><div style="display:flex;justify-content:flex-end;margin-top:${u * 1.4}px"><div style="padding:${u * 1.1}px ${u * 2.4}px;border-radius:${u * 3}px;background:${s.accent};color:#111;font:800 ${u * 2.6}px/1 ${FONT.sans};${enter(ctx, Math.min(2.8, 0.04 * s.prompt.length + 0.8))}">${esc(s.button)}</div></div></div>`;
      if (s.variant === 'chat') { const ts = itemTimes(s.messages, ctx.dur); return chrome(u, esc(s.title || 'Chat'), dark) + `<div style="padding:${u * 1.6}px;display:flex;flex-direction:column;gap:${u}px">${s.messages.map((m, i) => `<div style="align-self:${m.from === 'me' ? 'flex-end' : 'flex-start'};max-width:78%;padding:${u * 1.2}px ${u * 1.8}px;border-radius:${u * 2}px;background:${m.from === 'me' ? '#0a84ff' : (dark ? '#2a2a32' : '#ececf0')};color:${m.from === 'me' ? '#fff' : 'inherit'};font:500 ${u * 2.7}px/1.3 ${FONT.sans};${enter(ctx, ts[i], 'ov-up', 0.3)}">${esc(m.text)}</div>`).join('')}</div>`; }
      if (s.variant === 'tool') { const ts = itemTimes(s.lines, ctx.dur * 0.7); return chrome(u, esc(s.title || 'Tool'), dark) + `<div style="padding:${u * 1.6}px">${s.lines.map((l, i) => `<div style="display:flex;align-items:center;gap:${u * 1.2}px;padding:${u}px 0;border-bottom:1px solid ${dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.06)'};font:600 ${u * 2.7}px/1.25 ${FONT.sans};${enter(ctx, ts[i], 'ov-left', 0.3)}"><span style="width:${u * 1.4}px;height:${u * 1.4}px;border-radius:${u * 0.4}px;background:${s.accent}"></span>${esc(l.text)}</div>`).join('')}${s.buttons.length ? `<div style="display:flex;gap:${u}px;margin-top:${u * 1.6}px">${s.buttons.map((b, i) => `<div style="padding:${u}px ${u * 2}px;border-radius:${u * 1.2}px;background:${i === 0 ? s.accent : (dark ? '#2a2a32' : '#ececf0')};color:${i === 0 ? '#111' : 'inherit'};font:800 ${u * 2.4}px/1 ${FONT.sans}">${esc(b)}</div>`).join('')}</div>` : ''}</div>`; }
      if (s.variant === 'code') { const ts = itemTimes(s.lines, ctx.dur * 0.75); return chrome(u, esc(s.title || 'main.js'), true) + `<div style="padding:${u * 1.6}px;font:500 ${u * 2.4}px/1.6 ${FONT.mono}">${s.lines.map((l, i) => `<div style="white-space:pre;overflow:hidden;${enter(ctx, ts[i], 'ov-fade', 0.2)}"><span style="color:#6b6b78;margin-right:${u * 1.6}px">${String(i + 1).padStart(2, ' ')}</span>${esc(l.text).replace(/\b(const|let|function|return|await|async|import|from|if|else)\b/g, `<span style="color:#ff7ab2">$1</span>`).replace(/(&quot;[^&]*&quot;|'[^']*')/g, '<span style="color:#ffd479">$1</span>')}</div>`).join('')}</div>`; }
      if (s.variant === 'landing') return chrome(u, esc(s.title || 'yourbrand.com'), dark) + `<div style="padding:${u * 4}px ${u * 3}px;text-align:center"><div style="font:900 ${u * 5.2}px/1.05 ${FONT.sans};${enter(ctx, 0.2, 'ov-up', 0.4)}">${esc(s.headline)}</div>${s.sub ? `<div style="margin-top:${u * 1.4}px;font:500 ${u * 2.8}px/1.3 ${FONT.sans};opacity:.7">${esc(s.sub)}</div>` : ''}<div style="display:inline-block;margin-top:${u * 2.6}px;padding:${u * 1.4}px ${u * 3.2}px;border-radius:${u * 3}px;background:${s.accent};color:#111;font:800 ${u * 2.8}px/1 ${FONT.sans};${enter(ctx, 0.5)}">${esc(s.button)}</div></div>`;
      if (s.variant === 'notification') return `<div style="display:flex;gap:${u * 1.6}px;align-items:center;padding:${u * 1.8}px"><div style="width:${u * 7}px;height:${u * 7}px;border-radius:${u * 1.6}px;background:${s.accent};display:flex;align-items:center;justify-content:center;flex:none">${iconHtml(s.icon, u * 4.2, '#111')}</div><div><div style="font:700 ${u * 2.2}px/1 ${FONT.sans};opacity:.6;text-transform:uppercase;letter-spacing:.06em">${esc(s.app)} · now</div><div style="margin-top:${u * 0.6}px;font:600 ${u * 2.9}px/1.25 ${FONT.sans}">${esc(s.text)}</div></div></div>`;
      return `${imgOrTile(s.image, `width:100%;height:${w * 0.62}px`)}${s.caption ? `<div style="padding:${u * 1.6}px;font:700 ${u * 2.8}px/1.25 ${FONT.sans}">${esc(s.caption)}</div>` : ''}`;
    })();
    return shell(ctx, `<div style="position:absolute;${place}">${cardBox(u, w, body, dark)}</div>`, s.variant === 'notification' ? 'ov-down' : 'ov-up');
  });

card('dashboard_card', 'a dashboard card: up to four stats and a line or bar chart that draws itself',
  (s) => ({ title: str(s.title, 40) || 'Dashboard', stats: s.stats == null ? [] : list(s, 'stats', { max: 4, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {label, value}.`); return { label: str(x.label, 20), value: str(x.value, 14) }; } }), chart: Array.isArray(s.chart) ? s.chart.slice(0, 24).map((v) => num(v, 0)) : [], chartType: oneOf(s.chartType, ['line', 'bar'], 'line', 'chartType'), accent: color(s.accent, ACCENTS.green), position: oneOf(s.position, ['top', 'center', 'bottom'], 'top', 'position') }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const w = P ? W * 0.86 : W * 0.44; const ch = u * 16;
    const stats = s.stats.length ? `<div style="display:grid;grid-template-columns:repeat(${Math.min(2, s.stats.length)},1fr);gap:${u * 1.2}px">${s.stats.map((st, i) => `<div style="background:#f4f4f7;border-radius:${u * 1.2}px;padding:${u * 1.4}px;${enter(ctx, 0.2 + i * 0.15, 'ov-up', 0.35)}"><div style="font:700 ${u * 2.1}px/1 ${FONT.sans};color:#777;text-transform:uppercase;letter-spacing:.05em">${esc(st.label)}</div><div style="margin-top:${u * 0.8}px;font:900 ${u * 4.6}px/1 ${FONT.sans};color:#111">${esc(st.value)}</div></div>`).join('')}</div>` : '';
    let chart = '';
    if (s.chart.length > 1) {
      const mx = Math.max(...s.chart), mn = Math.min(0, ...s.chart), n = s.chart.length; const cw = w - u * 4;
      if (s.chartType === 'bar') chart = `<div style="display:flex;align-items:flex-end;gap:${u * 0.6}px;height:${ch}px;margin-top:${u * 1.6}px">${s.chart.map((v, i) => `<div style="flex:1;height:${Math.max(2, ((v - mn) / Math.max(1e-9, mx - mn)) * ch)}px;background:${s.accent};border-radius:${u * 0.5}px ${u * 0.5}px 0 0;transform-origin:bottom;animation:ov-pop .4s ${EASE} ${fmt(ctx.t0 + 0.4 + i * 0.06)} both"></div>`).join('')}</div>`;
      else { const pts = s.chart.map((v, i) => `${((i / (n - 1)) * cw).toFixed(1)},${(ch - ((v - mn) / Math.max(1e-9, mx - mn)) * ch * 0.9).toFixed(1)}`).join(' '); chart = `<svg width="${cw}" height="${ch}" style="display:block;margin-top:${u * 1.6}px;overflow:visible"><polyline points="${pts}" fill="none" stroke="${s.accent}" stroke-width="${u * 0.7}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="4000" stroke-dashoffset="4000" style="animation:ov-draw 1.4s ease-out ${fmt(ctx.t0 + 0.45)} forwards"/></svg>`; }
    }
    const place = `left:${P ? (W - w) / 2 : W * 0.05}px;${s.position === 'bottom' ? `bottom:${H * (P ? 0.2 : 0.1)}px` : s.position === 'center' ? `top:${H * 0.3}px` : `top:${H * (P ? 0.07 : 0.1)}px`}`;
    return shell(ctx, `<div style="position:absolute;${place}">${cardBox(u, w, `${chrome(u, esc(s.title), false)}<div style="padding:${u * 2}px">${stats}${chart}</div>`)}</div>`, 'ov-up');
  });

card('price_table', 'a cost table whose rows tick in to a highlighted total, with an optional footer line (e.g. "sells for")',
  (s) => ({ title: str(s.title, 40), rows: list(s, 'rows', { max: 8, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {label, value}.`); return { label: str(x.label, 28), value: str(x.value, 14), at: x.at == null ? undefined : num(x.at, undefined) }; } }), total: isObj(s.total) ? { label: str(s.total.label, 20) || 'Total', value: str(s.total.value, 14) } : null, footer: isObj(s.footer) ? { label: str(s.footer.label, 24), value: str(s.footer.value, 14) } : null, accent: color(s.accent, ACCENTS.lime), position: oneOf(s.position, ['top', 'center', 'bottom'], 'top', 'position') }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const w = P ? W * 0.84 : W * 0.42; const ts = itemTimes(s.rows, ctx.dur * 0.75);
    const tail = (ts[ts.length - 1] ?? 0) + 0.4; const row = (l, v, st) => `<div style="display:flex;justify-content:space-between;padding:${u * 1.1}px 0;${st}"><span>${esc(l)}</span><span>${esc(v)}</span></div>`;
    const body = `${s.title ? `<div style="font:900 ${u * 3.6}px/1 ${FONT.sans};margin-bottom:${u * 1.4}px">${esc(s.title)}</div>` : ''}<div style="font:600 ${u * 2.9}px/1 ${FONT.mono}">${s.rows.map((r, i) => row(r.label, r.value, `border-bottom:1px dashed rgba(255,255,255,.18);${enter(ctx, ts[i], 'ov-left', 0.28)}`)).join('')}${s.total ? row(s.total.label.toUpperCase(), s.total.value, `font-weight:800;color:#111;background:${s.accent};margin-top:${u}px;padding:${u * 1.2}px ${u * 1.2}px;border-radius:${u * 0.8}px;${enter(ctx, tail)}`) : ''}${s.footer ? row(s.footer.label.toUpperCase(), s.footer.value, `font-weight:800;color:${s.accent};${enter(ctx, tail + 0.5)}`) : ''}</div>`;
    const place = `left:${(W - w) / 2}px;${s.position === 'bottom' ? `bottom:${H * (P ? 0.2 : 0.1)}px` : s.position === 'center' ? `top:${H * 0.3}px` : `top:${H * (P ? 0.07 : 0.1)}px`}`;
    return shell(ctx, `<div style="position:absolute;${place};width:${w}px;background:rgba(14,14,18,.86);color:#fff;border-radius:${u * 2}px;padding:${u * 2.4}px;${shadowCard}">${body}</div>`, 'ov-up');
  });

card('configurator', 'a product configurator: option groups whose choice is picked one after another, and an order button',
  (s) => ({ title: str(s.title, 44) || 'Build yours', groups: list(s, 'groups', { max: 5, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {label, options[], selected}.`); const options = Array.isArray(x.options) ? x.options.slice(0, 5).map((o) => str(o, 14)).filter(Boolean) : []; if (!options.length) throw bad(`${w}.options is 1 to 5 choices.`); return { label: str(x.label, 20), options, selected: clamp(Math.trunc(num(x.selected, 0)), 0, options.length - 1), at: x.at == null ? undefined : num(x.at, undefined) }; } }), button: str(s.button, 16) || 'Order', accent: color(s.accent, ACCENTS.lime), position: oneOf(s.position, ['top', 'center', 'bottom'], 'top', 'position') }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const w = P ? W * 0.86 : W * 0.44; const ts = itemTimes(s.groups, ctx.dur * 0.8);
    const groups = s.groups.map((g, i) => `<div style="margin-bottom:${u * 1.6}px"><div style="font:700 ${u * 2.2}px/1 ${FONT.sans};color:#777;text-transform:uppercase;letter-spacing:.06em;margin-bottom:${u * 0.8}px">${esc(g.label)}</div><div style="display:flex;flex-wrap:wrap;gap:${u * 0.8}px">${g.options.map((o, k) => `<div style="position:relative;padding:${u * 0.9}px ${u * 1.8}px;border-radius:${u * 3}px;border:2px solid #e2e2e8;font:700 ${u * 2.6}px/1 ${FONT.sans};color:#333">${esc(o)}${k === g.selected ? `<div style="position:absolute;inset:-2px;border-radius:${u * 3}px;background:#111;color:${s.accent};border:2px solid #111;padding:${u * 0.9}px ${u * 1.8}px;${enter(ctx, ts[i], 'ov-pop', 0.3)}">${esc(o)}</div>` : ''}</div>`).join('')}</div></div>`).join('');
    const place = `left:${(W - w) / 2}px;${s.position === 'bottom' ? `bottom:${H * (P ? 0.2 : 0.08)}px` : s.position === 'center' ? `top:${H * 0.28}px` : `top:${H * (P ? 0.07 : 0.08)}px`}`;
    return shell(ctx, `<div style="position:absolute;${place}">${cardBox(u, w, `<div style="padding:${u * 2.4}px"><div style="font:900 ${u * 4}px/1.05 ${FONT.sans};margin-bottom:${u * 2}px">${esc(s.title)}</div>${groups}<div style="text-align:center;padding:${u * 1.5}px;border-radius:${u * 1.4}px;background:${s.accent};color:#111;font:900 ${u * 3}px/1 ${FONT.sans};letter-spacing:.04em;text-transform:uppercase;${enter(ctx, (ts[ts.length - 1] ?? 0) + 0.5)}">${esc(s.button)}</div></div>`)}</div>`, 'ov-up');
  });

card('proof_stack', 'proof chips (a figure and a label) that stack in one after another',
  (s) => ({ items: list(s, 'items', { max: 6, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {value, label, at}.`); return { value: str(x.value, 14) || (() => { throw bad(`${w}.value is the figure.`); })(), label: str(x.label, 30), at: x.at == null ? undefined : num(x.at, undefined) }; } }), accent: color(s.accent, ACCENTS.green), side: oneOf(s.side, ['left', 'right', 'center'], 'right', 'side'), y: clamp(num(s.y, 0.12), 0.04, 0.7) }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const ts = itemTimes(s.items, ctx.dur); const w = P ? W * 0.6 : W * 0.3;
    const left = s.side === 'left' ? W * 0.05 : s.side === 'right' ? W - w - W * 0.05 : (W - w) / 2;
    return shell(ctx, `<div style="position:absolute;left:${left}px;top:${H * s.y}px;width:${w}px;display:flex;flex-direction:column;gap:${u}px">${s.items.map((it, i) => `<div style="${enter(ctx, ts[i], s.side === 'left' ? 'ov-left' : 'ov-right', 0.35)}display:flex;align-items:center;gap:${u * 1.4}px;background:#fff;border-radius:${u * 1.6}px;padding:${u * 1.2}px ${u * 1.6}px;${shadowCard}transform:rotate(${i % 2 ? 1.2 : -1.2}deg)"><div style="width:${u * 5}px;height:${u * 5}px;border-radius:50%;background:${s.accent};display:flex;align-items:center;justify-content:center;flex:none">${iconHtml('dollar', u * 3, '#fff')}</div><div><div style="font:900 ${u * 4.2}px/1 ${FONT.sans};color:#111">${ctx.esc(it.value)}</div>${it.label ? `<div style="margin-top:${u * 0.4}px;font:600 ${u * 2.2}px/1.1 ${FONT.sans};color:#666">${ctx.esc(it.label)}</div>` : ''}</div></div>`).join('')}</div>`);
  });

card('timer', 'a countdown timer card that ticks down from a starting time (mm:ss), with a label',
  (s) => { const m = /^(\d{1,2}):([0-5]\d)$/.exec(str(s.from, 5) || '59:59'); if (!m) throw bad('from is the starting time as mm:ss, e.g. "59:59".'); return { mm: +m[1], ss: +m[2], label: str(s.label, 30), accent: color(s.accent, ACCENTS.orange), running: s.running !== false, y: clamp(num(s.y, 0.3), 0.1, 0.8) }; },
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const fs = u * (P ? 15 : 12); const lh = fs * 1.05;
    const total = s.mm * 60 + s.ss; const n = s.running ? Math.max(0, Math.min(total, Math.floor(ctx.dur - 0.3))) : 0;
    const t = (k) => { const v = Math.max(0, total - k); return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
    const strip = Array.from({ length: n + 1 }, (_, k) => `<div style="height:${lh}px">${t(k)}</div>`).join('');
    const clock = n > 0 ? `<div style="height:${lh}px;overflow:hidden"><div style="--roll:${-lh * n}px;animation:ov-roll ${n}s steps(${n},end) ${fmt(ctx.t0 + 0.6)} both">${strip}</div></div>` : t(0);
    return shell(ctx, `<div style="position:absolute;left:0;right:0;top:${H * s.y}px;display:flex;justify-content:center"><div style="${enter(ctx, 0)}background:rgba(16,16,20,.82);border-radius:${u * 3}px;padding:${u * 2.4}px ${u * 4}px;text-align:center;${shadowCard}"><div style="font:300 ${fs}px/${lh}px ${FONT.sans};color:#fff;font-variant-numeric:tabular-nums;display:flex;align-items:center;justify-content:center">${clock}</div>${s.label ? `<div style="margin-top:${u}px;font:700 ${u * 2.8}px/1 ${FONT.sans};color:${s.accent};text-transform:uppercase;letter-spacing:.08em">${ctx.esc(s.label)}</div>` : ''}</div></div>`, 'ov-fade');
  });

card('diagram', 'an exploded, labelled diagram on a white panel: a picture in the middle and labels on leader lines that draw out to its parts',
  (s) => ({ image: String(s.image || ''), title: str(s.title, 40), labels: list(s, 'labels', { max: 8, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {text, x, y}: x and y are where on the picture (0-1) the line points.`); return { text: str(x.text, 28), x: clamp(num(x.x, 0.5), 0, 1), y: clamp(num(x.y, 0.5), 0, 1), at: x.at == null ? undefined : num(x.at, undefined) }; } }), accent: color(s.accent, ACCENTS.ink) }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const esc = ctx.esc; const ts = itemTimes(s.labels, ctx.dur);
    const pw = P ? W * 0.9 : W * 0.6, ph = P ? H * 0.56 : H * 0.84, px = (W - pw) / 2, py = P ? H * 0.08 : H * 0.08; const isz = Math.min(pw, ph) * (P ? 0.44 : 0.52); const ix = pw / 2 - isz / 2, iy = (s.title ? u * 6 : 0) + (ph - (s.title ? u * 6 : 0)) / 2 - isz / 2;
    const lw = Math.max(u * 10, (pw - isz) / 2 - u * 4), lfs = clamp(lw / 9, u * 1.8, u * 2.6);
    const place = s.labels.map((l, i) => ({ l, i, right: l.x >= 0.5, ay: iy + l.y * isz })).sort((a, b) => a.ay - b.ay);
    for (const side of [false, true]) { let last = -Infinity; for (const p of place.filter((q) => q.right === side)) { p.ly = clamp(Math.max(p.ay, last + lfs * 3.2), (s.title ? u * 8 : u * 3), ph - u * 3); last = p.ly; } }
    const parts = place.map(({ l, i, right, ly }) => {
      const ax = ix + l.x * isz, ay = iy + l.y * isz; const ex = right ? pw - u * 2 - lw : u * 2 + lw;
      const len = Math.hypot(ex - ax, ly - ay) + 40;
      return `<path d="M${ax.toFixed(1)} ${ay.toFixed(1)} L${ex.toFixed(1)} ${ly.toFixed(1)}" stroke="${s.accent}" stroke-width="${u * 0.3}" fill="none" stroke-dasharray="${len}" stroke-dashoffset="${len}" style="animation:ov-draw .45s ease-out ${fmt(ctx.t0 + ts[i])} forwards"/><circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="${u * 0.8}" fill="${s.accent}" style="${enter(ctx, ts[i], 'ov-fade', 0.2)}"/><foreignObject x="${right ? pw - u * 2 - lw + u : u * 2}" y="${ly - lfs * 1.6}" width="${lw - u}" height="${lfs * 3.2}"><div xmlns="http://www.w3.org/1999/xhtml" style="height:100%;display:flex;align-items:center;justify-content:${right ? 'flex-start' : 'flex-end'};font:800 ${lfs}px/1.05 ${FONT.sans};color:#111;text-align:${right ? 'left' : 'right'};text-transform:uppercase;overflow-wrap:anywhere;${enter(ctx, ts[i] + 0.3, 'ov-fade', 0.25)}">${esc(l.text)}</div></foreignObject>`;
    }).join('');
    return shell(ctx, `<div style="position:absolute;left:${px}px;top:${py}px;width:${pw}px;height:${ph}px;background:#fff;border-radius:${u * 2}px;${shadowCard}">${s.title ? `<div style="position:absolute;left:0;right:0;top:${u * 2}px;text-align:center;font:900 ${u * 3.6}px/1 ${FONT.sans};color:#111">${esc(s.title)}</div>` : ''}<div style="position:absolute;left:${ix}px;top:${iy}px">${imgOrTile(s.image, `width:${isz}px;height:${isz}px;border-radius:${u}px`)}</div><svg width="${pw}" height="${ph}" style="position:absolute;inset:0;overflow:visible">${parts}</svg></div>`, 'ov-pop');
  });

card('color_pop', 'plain coloured rectangles that pop in at their times as visual punctuation',
  (s) => ({ blocks: list(s, 'blocks', { max: 8, item: (x, w) => { if (!isObj(x)) throw bad(`${w} is {color, x, y, w, h, at}, positions as 0-1 fractions of the frame.`); return { color: color(x.color, ACCENTS.lime), x: clamp(num(x.x, 0.2), 0, 1), y: clamp(num(x.y, 0.1), 0, 1), w: clamp(num(x.w, 0.3), 0.02, 1), h: clamp(num(x.h, 0.08), 0.02, 1), at: x.at == null ? undefined : num(x.at, undefined), rotate: clamp(num(x.rotate, 0), -45, 45) }; } }) }),
  (s, ctx) => { const { u, W, H } = geo(ctx); const ts = itemTimes(s.blocks, ctx.dur); return shell(ctx, s.blocks.map((b, i) => `<div style="position:absolute;left:${W * b.x}px;top:${H * b.y}px;width:${W * b.w}px;height:${H * b.h}px;transform:rotate(${b.rotate}deg)"><div style="width:100%;height:100%;background:${b.color};border-radius:${u * 0.6}px;${enter(ctx, ts[i], 'ov-pop', 0.3)}"></div></div>`).join(''), 'ov-on'); });

card('phone_frame', 'a phone frame holding a picture (picture-in-picture), with an optional pill label under it',
  (s) => ({ image: String(s.image || ''), label: str(s.label, 24), pill: color(s.pill, ACCENTS.green), side: oneOf(s.side, ['center', 'left', 'right'], 'center', 'side'), y: clamp(num(s.y, 0.42), 0.2, 0.8) }),
  (s, ctx) => {
    const { P, u, W, H } = geo(ctx); const ph = H * (P ? 0.44 : 0.7), pw = ph * 0.5; const left = s.side === 'left' ? W * 0.07 : s.side === 'right' ? W - pw - W * 0.07 : (W - pw) / 2;
    return shell(ctx, `<div style="position:absolute;left:${left}px;top:${H * s.y - ph / 2}px;width:${pw}px;${enter(ctx, 0, 'ov-up', 0.45)}"><div style="width:${pw}px;height:${ph}px;border-radius:${pw * 0.14}px;background:#0d0d10;padding:${pw * 0.04}px;${shadowCard}box-sizing:border-box"><div style="position:relative;width:100%;height:100%;border-radius:${pw * 0.11}px;overflow:hidden">${imgOrTile(s.image, 'width:100%;height:100%')}<div style="position:absolute;top:${pw * 0.04}px;left:50%;transform:translateX(-50%);width:${pw * 0.3}px;height:${pw * 0.08}px;border-radius:${pw * 0.05}px;background:#0d0d10"></div></div></div>${s.label ? `<div style="display:flex;justify-content:center;margin-top:${u * 1.6}px"><div style="padding:${u}px ${u * 2.4}px;border-radius:${u * 4}px;background:${s.pill};color:#111;font:800 ${u * 3}px/1 ${FONT.sans};${enter(ctx, 0.35)}">${ctx.esc(s.label)}</div></div>` : ''}</div>`, 'ov-on');
  });

card('photo_card', 'a polaroid-style photo card with a handwritten caption, slightly tilted',
  (s) => ({ image: String(s.image || ''), caption: str(s.caption, 40), rotate: clamp(num(s.rotate, -4), -20, 20), x: clamp(num(s.x, 0.5), 0.1, 0.9), y: clamp(num(s.y, 0.35), 0.1, 0.8), size: clamp(num(s.size, 0.5), 0.2, 0.8) }),
  (s, ctx) => { const { u, W, H } = geo(ctx); const sz = Math.min(W, H) * s.size; return shell(ctx, `<div style="position:absolute;left:${W * s.x - sz / 2}px;top:${H * s.y - sz / 2}px;transform:rotate(${s.rotate}deg)"><div style="${enter(ctx, 0, 'ov-drop', 0.55)}background:#fbfbf8;padding:${sz * 0.05}px ${sz * 0.05}px ${sz * 0.2}px;${shadowCard}">${imgOrTile(s.image, `width:${sz}px;height:${sz}px`)}${s.caption ? `<div style="margin-top:${sz * 0.04}px;text-align:center;font:700 ${sz * 0.09}px/1 ${FONT.hand};color:#222">${ctx.esc(s.caption)}</div>` : ''}</div></div>`, 'ov-on'); });

card('quote', 'a large pull quote in a serif (or handwriting), one key line held on screen',
  (s) => ({ text: str(s.text, 110) || (() => { throw bad('text is the quote.'); })(), color: color(s.color, ACCENTS.red), font: oneOf(s.font, ['serif', 'elegant', 'hand'], 'elegant', 'font'), y: clamp(num(s.y, 0.3), 0.1, 0.85), attribution: str(s.attribution, 40) }),
  (s, ctx) => {
    const { u, W, H } = geo(ctx); const len = [...s.text].length; const fs = clamp(u * 9 * Math.sqrt(30 / Math.max(30, len)), u * 4.5, u * 9);
    const face = s.font === 'hand' ? `700 ${fs * 1.1}px/1.05 ${FONT.hand}` : s.font === 'serif' ? `italic 700 ${fs}px/1.1 ${FONT.serif}` : `italic 400 ${fs * 1.15}px/1.02 ${FONT.elegant}`;
    return shell(ctx, `<div style="position:absolute;left:${W * 0.08}px;right:${W * 0.08}px;top:${H * s.y}px;transform:translateY(-50%);text-align:center"><div style="font:${face};color:${s.color};text-wrap:balance;text-shadow:0 0 2px rgba(0,0,0,.6),0 2px 18px rgba(0,0,0,.7);${enter(ctx, 0.05, 'ov-up', 0.5)}">“${ctx.esc(s.text)}”</div>${s.attribution ? `<div style="margin-top:${u * 1.6}px;font:600 ${u * 2.8}px/1 ${FONT.sans};color:#fff;${textShadow}">${ctx.esc(s.attribution)}</div>` : ''}</div>`, 'ov-fade');
  });

export const CARD_KINDS = Object.freeze(Object.keys(CARDS));

/** Validate one card's spec (a 400 naming the field). Returns the normalised spec. */
export function normalizeCard(kind, spec = {}) {
  const c = CARDS[kind];
  if (!c) throw bad(`Unknown overlay card "${kind}". Cards: ${CARD_KINDS.join(', ')}.`);
  if (!isObj(spec)) throw bad(`${kind}.spec is an object.`);
  try { return c.normalize(spec); } catch (e) { if (e.status === 400) e.message = `${kind}: ${e.message}`; throw e; }
}
/** The HTML for one normalised card at t0 for dur seconds on a W×H frame. Pure. */
export function cardHtml(kind, spec, { W = 1080, H = 1920, t0 = 0, dur = 3 } = {}) {
  return CARDS[kind].html(spec, { W, H, t0, dur, esc: escHtml });
}
