import { toolBySlug } from './catalog.js';

const API = (document.querySelector('meta[name="hermoso-api"]')?.content || '').replace(/\/+$/, '');
const NO_API = 'This tool needs an API: run `npm start` in apps/free-tools, or set FREE_TOOLS_API when building.';
const tool = toolBySlug(document.body.dataset.slug);
const root = document.getElementById('tool');

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
};

function readFileAsDataUrl(file, maxSide) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('That file could not be read.'));
    r.onload = () => {
      if (!maxSide) return resolve(r.result);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        if (s === 1 && file.size < 4e6) return resolve(r.result);
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = () => reject(new Error('That file is not a picture we can open.'));
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

function field(f, state, onChange) {
  const id = 'f-' + f.name;
  const label = h('label', { for: id }, f.label, f.required ? null : h('span', { class: 'opt' }, ' optional'));
  let control;
  if (f.type === 'textarea') control = h('textarea', { id, rows: 4, placeholder: f.placeholder, oninput: (e) => onChange(f.name, e.target.value) });
  else if (f.type === 'select') {
    control = h('select', { id, onchange: (e) => onChange(f.name, e.target.value) }, f.options.map((o) => h('option', { value: o.value }, o.label)));
    state[f.name] = f.default;
  } else if (f.type === 'number' && f.min != null && f.max != null) {
    const out = h('output', {}, String(f.default ?? 0));
    control = h('div', { class: 'range' }, h('input', { id, type: 'range', min: f.min, max: f.max, value: f.default ?? 0, oninput: (e) => { out.textContent = e.target.value; onChange(f.name, e.target.value); } }), out);
    state[f.name] = String(f.default ?? 0);
  } else if (f.type === 'image') {
    const preview = h('img', { class: 'thumb', alt: '', hidden: true });
    const setImg = (src) => { preview.src = src || ''; preview.hidden = !src; onChange(f.name, src || ''); };
    control = h('div', { class: 'image-in' },
      h('input', { id, type: 'file', accept: 'image/*', onchange: async (e) => {
        const file = e.target.files[0]; if (!file) return setImg('');
        try { setImg(await readFileAsDataUrl(file, tool.kind === 'browser' ? 0 : 1600)); } catch (err) { showError(err.message); }
      } }),
      h('input', { type: 'url', placeholder: 'or paste an image link', 'aria-label': f.label + ' link', onchange: (e) => setImg(e.target.value.trim()) }),
      preview);
  } else {
    control = h('input', { id, type: f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text', placeholder: f.placeholder, min: f.min, max: f.max,
      inputmode: f.type === 'url' ? 'url' : null, oninput: (e) => onChange(f.name, e.target.value) });
  }
  return h('div', { class: 'field' }, label, control, f.hint ? h('small', {}, f.hint) : null);
}

const out = h('div', { class: 'output', 'aria-live': 'polite' });
function copyBtn(text) {
  return h('button', { type: 'button', class: 'ghost', onclick: async (e) => {
    try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy'; }, 1400); } catch { e.target.textContent = 'Select and copy instead'; }
  } }, 'Copy');
}
const human = (k) => k.replace(/([a-z])([A-Z])/g, (_, a, b) => a + ' ' + b.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
function renderValue(v) {
  if (Array.isArray(v)) return h('ol', {}, v.map((x) => h('li', {}, renderValue(x))));
  if (v && typeof v === 'object') return h('dl', {}, Object.entries(v).flatMap(([k, x]) => [h('dt', {}, human(k)), h('dd', {}, renderValue(x))]));
  return String(v ?? '');
}
function renderBlocks(blocks) {
  out.replaceChildren();
  for (const b of blocks) {
    if (b.type === 'text') out.append(h('div', { class: 'block' }, h('p', { class: 'result' }, b.text), b.copy ? copyBtn(b.text) : null));
    else if (b.type === 'note') out.append(h('p', { class: 'note' }, b.text));
    else if (b.type === 'list') out.append(h('div', { class: 'block' }, h('ol', {}, b.items.map((x) => h('li', {}, x))), b.copy ? copyBtn(b.items.join('\n')) : null));
    else if (b.type === 'table') out.append(h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, b.head.map((x) => h('th', {}, x)))), h('tbody', {}, b.rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x))))))));
    else if (b.type === 'json') out.append(h('div', { class: 'block json' }, renderValue(b.json), copyBtn(JSON.stringify(b.json, null, 2))));
    else if (b.type === 'canvas') {
      b.canvas.classList.add('preview');
      const a = h('a', { class: 'button', download: b.filename || 'image.png', href: '#' }, 'Download PNG');
      a.addEventListener('click', () => { a.href = b.canvas.toDataURL('image/png'); });
      out.append(h('div', { class: 'block' }, b.canvas, a));
    } else if (b.type === 'image') out.append(h('div', { class: 'block' }, h('img', { class: 'preview', src: b.url, alt: tool.title + ' result' }), h('a', { class: 'button', href: b.url, target: '_blank', rel: 'noopener' }, 'Open full size')));
    else if (b.type === 'video') out.append(h('div', { class: 'block' }, h('video', { class: 'preview', src: b.url, controls: true, loop: true, playsinline: true }), h('a', { class: 'button', href: b.url, target: '_blank', rel: 'noopener' }, 'Open video')));
  }
}
function showError(msg) { out.replaceChildren(h('p', { class: 'error' }, msg)); }

function mount() {
  if (!tool) { root.replaceChildren(h('p', { class: 'error' }, 'This tool was not found.')); return; }
  const state = {};
  let timer = null;
  const onChange = (k, v) => { state[k] = v; if (tool.live) { clearTimeout(timer); timer = setTimeout(() => ready() && go(), 250); } };
  const ready = () => tool.inputs.every((f) => !f.required || String(state[f.name] ?? '').trim());
  const button = h('button', { type: 'submit', class: 'primary' }, tool.kind === 'browser' ? 'Run' : 'Generate');
  const apiNote = h('p', { class: 'note warn', hidden: true }, NO_API);
  const form = h('form', { class: 'form', novalidate: true, onsubmit: (e) => { e.preventDefault(); go(); } }, tool.inputs.map((f) => field(f, state, onChange)), h('div', { class: 'actions' }, button), apiNote);

  async function go() {
    const missing = tool.inputs.find((f) => f.required && !String(state[f.name] ?? '').trim());
    if (missing) return showError(`${missing.label} is required.`);
    button.disabled = true;
    if (tool.kind !== 'browser') out.replaceChildren(h('p', { class: 'note' }, tool.kind === 'video' ? 'Making your clip. This can take a few minutes.' : 'Working on it...'));
    try {
      if (tool.kind === 'browser') renderBlocks(await tool.run({ ...state }));
      else {
        let res;
        try { res = await fetch(`${API}/api/tools/${tool.slug}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ inputs: state }) }); }
        catch { apiNote.hidden = false; throw new Error(NO_API); }
        const body = await res.json().catch(() => null);
        if (!body) { apiNote.hidden = false; throw new Error(NO_API); }
        if (!res.ok) throw new Error(body.error || 'Something went wrong.');
        renderBlocks(body.json ? [{ type: 'json', json: body.json }] : body.text ? [{ type: 'text', text: body.text, copy: true }]
          : body.image ? [{ type: 'image', url: body.image }] : [{ type: 'video', url: body.video }]);
      }
    } catch (err) { showError(err.message || String(err)); }
    finally { button.disabled = false; }
  }

  root.replaceChildren(form, out);
  if (tool.kind !== 'browser') {
    fetch(`${API}/api/tools/health`).then((r) => r.json()).then((j) => { if (!j || !j.ok) throw 0; })
      .catch(() => { apiNote.hidden = false; });
  }
}
mount();
