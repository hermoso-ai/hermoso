import { AsyncLocalStorage } from 'node:async_hooks';

export const replyDataCtx = new AsyncLocalStorage();
export function keepReplyData(body) { const s = replyDataCtx.getStore(); if (s && body && typeof body === 'object') s.bodies.push(body); }

const OURS_KEY = /^(?:note|error|hint)$|Note$/;
const SPAN = 24;

function leavesWith(v, test, out, { ours = false } = {}, depth = 0) {
  if (v == null) return out;
  if (depth > 12 || out.length >= 2000) { out.tooMany = true; return out; }
  if (typeof v === 'string') { if (test(v)) out.push(v); return out; }
  if (Array.isArray(v)) { for (const x of v) leavesWith(x, test, out, {}, depth + 1); return out; }
  if (typeof v === 'object') for (const [k, x] of Object.entries(v)) {
    if (ours && typeof x === 'string' && OURS_KEY.test(k)) continue;
    leavesWith(x, test, out, { ours: ours && k === 'data' }, depth + 1);
  }
  return out;
}
const same = (a, b) => a === b || (/\s/.test(a) && /\s/.test(b));
const cutAt = (s, i) => i < 0 || i >= s.length || /[…\n"”»]/.test(s[i]) || s.startsWith('...', i) || s.slice(Math.max(0, i - 2), i + 1) === '...';
function fromLeaf(text, i, name, leaf) {
  for (let j = leaf.indexOf(name); j >= 0; j = leaf.indexOf(name, j + 1)) {
    let l = 0, r = 0; const e = i + name.length, f = j + name.length;
    while (l < SPAN && j - l - 1 >= 0 && i - l - 1 >= 0 && same(leaf[j - l - 1], text[i - l - 1])) l++;
    while (r < SPAN && f + r < leaf.length && e + r < text.length && same(leaf[f + r], text[e + r])) r++;
    const left = l === Math.min(SPAN, j) || cutAt(text, i - l - 1), right = r === Math.min(SPAN, leaf.length - f) || cutAt(text, e + r);
    if (left && right) return true;
  }
  return false;
}
const isJson = (s) => { const t = s.trim(); if (!/^[[{]/.test(t)) return false; try { JSON.parse(t); return true; } catch { return false; } };

export function replyNamer(renames, splits) {
  const names = [...Object.keys(renames), ...Object.keys(splits)].sort((a, b) => b.length - a.length);
  const src = `(?<![\\w./:@#=&?%$"'~-])(${names.join('|')})(?![\\w/=@&%$"'~-]|\\.\\w)`;
  const any = new RegExp(`(?:${names.join('|')})`);
  const test = (s) => any.test(s);
  const PAREN = /^\s*\(\s*action\s*[:=]?\s*["']?([A-Za-z_]+)["']?\s*(\)|,\s*)/, WORD = /^\s+(?:action\s*[:=]?\s*)?["']?([A-Za-z_]+)["']?/;
  const opOf = (ops, w) => { const k = String(w || '').toLowerCase(); return k ? ops.find((o) => String(o.set?.action ?? '').toLowerCase() === k) : null; };

  const ACTION = /^\s*\(?\s*action\s*[:=]?\s*["']?[A-Za-z_]/, ARGS = /^\(([^()]*)\)/;
  const opByArgs = (ops, rest) => { const a = ARGS.exec(rest); if (!a) return null; const keys = [...a[1].replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/([A-Za-z_]\w*)\s*:/g)].map((k) => k[1]); if (!keys.length) return null;
    const hit = ops.filter((o) => keys.every((k) => (o.params || []).some((q) => q.replace(/!$/, '') === k))); return hit.length === 1 ? hit[0] : null; };

  function text(s, leaves) {
    if (typeof s !== 'string' || !test(s) || isJson(s) || leaves().tooMany) return s;
    const re = new RegExp(src, 'g'); let out = '', at = 0, m;
    while ((m = re.exec(s))) {
      const name = m[1], i = m.index, end = i + name.length;
      const word = s.slice(s.slice(0, i).search(/\S+$/) >= 0 ? s.slice(0, i).search(/\S+$/) : i, end);
      if (/:\/\/|^www\./i.test(word) || leaves().some((lf) => fromLeaf(s, i, name, lf))) continue;
      let to = renames[name], stop = end;
      if (!to) {
        const ops = splits[name], rest = s.slice(end), p = PAREN.exec(rest), w = p ? null : WORD.exec(rest);
        const op = opOf(ops, (p || w)?.[1]);
        if (op) { to = op.name; stop = end + (p || w)[0].length; if (p && p[2] !== ')') to += '('; }
        else if (ACTION.test(rest)) continue;
        else to = opByArgs(ops, rest)?.name || ops.map((o) => o.name).join(' / ');
      }
      out += s.slice(at, i) + to; at = stop; re.lastIndex = stop;
    }
    return at ? out + s.slice(at) : s;
  }

  function result(r, { args = null, bodies = [] } = {}) {
    if (!r || typeof r !== 'object') return r;
    let found = null;
    const leaves = () => { if (!found) { found = []; leavesWith(args, test, found); for (const b of bodies) leavesWith(b, test, found, { ours: true }); } return found; };
    let out = r; const set = (k, v) => { if (out === r) out = { ...r }; out[k] = v; };
    if (Array.isArray(r.content)) {
      const c = r.content.map((b) => { if (!b || b.type !== 'text') return b; const t = text(b.text, leaves); return t === b.text ? b : { ...b, text: t }; });
      if (c.some((b, i) => b !== r.content[i])) set('content', c);
    }
    const sc = r.structuredContent;
    if (sc && typeof sc === 'object' && !Array.isArray(sc)) {
      const ch = {}; for (const [k, v] of Object.entries(sc)) if (typeof v === 'string' && OURS_KEY.test(k)) { const t = text(v, leaves); if (t !== v) ch[k] = t; }
      if (Object.keys(ch).length) set('structuredContent', { ...sc, ...ch });
    }
    const H = 'hermoso.ai/hints', hints = r._meta && r._meta[H];
    if (Array.isArray(hints)) {
      const h = hints.map((x) => { if (!x || typeof x !== 'object') return x; const d = text(x.do, leaves), w = text(x.why, leaves); return d === x.do && w === x.why ? x : { ...x, ...(d !== x.do ? { do: d } : {}), ...(w !== x.why ? { why: w } : {}) }; });
      if (h.some((x, i) => x !== hints[i])) set('_meta', { ...r._meta, [H]: h });
    }
    return out;
  }
  return { names, text: (s, lf = []) => text(s, () => lf), result };
}
