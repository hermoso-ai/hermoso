export function sceneTextList(raw) {
  const list = (Array.isArray(raw) ? raw : String(raw || '').split(/\s*[|,]\s*/))
    .map((s) => String((s && typeof s === 'object' ? s.text : s) || '').normalize('NFC').trim().replace(/^["'“”«»]+|["'“”«»]+$/g, '').trim())
    .filter((s) => s && s.length <= 40);
  return [...new Set(list)].slice(0, 6);
}
export function sceneTextCarrierName(raw) {
  let s = String(raw || '').normalize('NFC').replace(/["“”«»]/g, '').replace(/\s+/g, ' ').trim().replace(/[.,;:!?]+$/, '').trim();
  if (!s || s.length > 60) return '';
  s = s.replace(/^(?:a|an|one)\s+/i, 'the ');
  if (!/^(?:the|her|his|their|its|my|our|your|this|that)\s/i.test(s)) s = `the ${s}`;
  return s[0].toLowerCase() + s.slice(1);
}
export function sceneTextItems(raw, carriers = null) {
  const said = new Map();
  for (const c of [...(Array.isArray(carriers) ? carriers : []), ...(Array.isArray(raw) ? raw : [])]) {
    if (!c || typeof c !== 'object') continue;
    const t = sceneTextList([c.text])[0], on = sceneTextCarrierName(c.on);
    if (t && on && !said.has(t)) said.set(t, { on, product: c.product === true || /\b(?:product|packaging|packshot)\b/i.test(on) || /^(?:the|its|their|our|this)\s+(?:(?:own|front|back|side|main|real)\s+)*label$/i.test(on) });
  }
  return sceneTextList(raw).map((text) => ({ text, on: said.has(text) ? said.get(text).on : '', product: said.has(text) ? said.get(text).product : false }));
}
function sceneTextNamed(l) {
  if (!l.some((i) => i.on)) return `${l.map((i) => `"${i.text}"`).join(', ')}, printed on the object the scene puts it on`;
  return l.map((i) => (i.product ? `"${i.text}" printed on ${/^the product$/i.test(i.on) ? 'the product itself' : `${i.on} (the product itself)`}, as the plan asks` : i.on ? `"${i.text}" printed on ${i.on} and on nothing else` : `"${i.text}" printed on the object the scene puts it on`)).join('; ');
}
function sceneTextGuard(l) {
  const off = l.filter((i) => !i.product), on = l.filter((i) => i.product);
  if (!off.length) return ' Apart from that lettering, the product\'s label and packaging are exactly the product photo.';
  const means = off.some((i) => i.on) ? ' Where the scene or the costume describes that object\'s print without spelling it (bold letters, a slogan, a print), these are the words.' : '';
  const rest = 'the product\'s label and packaging are exactly the product photo, and nothing is added to them: no banner, no sticker, no extra word or line of text.';
  if (on.length) return `${means} Only ${on.map((i) => `"${i.text}"`).join(', ')} goes on the product; apart from that ${rest}`;
  if (off.some((i) => !i.on)) return `${means} Whatever carries it, ${rest}`;
  return `${means} ${off.length > 1 ? 'None of it is' : 'It is NOT'} on the product: ${rest}`;
}
export function sceneTextFrameLine(list) {
  const l = sceneTextItems(list);
  if (!l.length) return '';
  return ` PRINTED TEXT ON THE OBJECT — the one exception to every "no text" rule in this prompt: ${sceneTextNamed(l)}, as real lettering (a print, a label or a sign, as described), spelled EXACTLY as written, character for character, every accent and diacritic kept, the case as written, never translated or transliterated.${sceneTextGuard(l)} Wherever it is in view it faces the lens, sharp and in focus, large enough to read letter by letter (about a fifth of the frame width or more), and nothing covers, folds, crops or turns it away. Apart from this lettering and the product's own real label, no words, letters or logos anywhere.`;
}
export function sceneTextCarryLine(list) {
  const l = sceneTextItems(list);
  if (!l.length) return '';
  const q = l.map((i) => `"${i.text}"${i.on ? ` (on ${i.on})` : ''}`).join(', ');
  return ` PRINTED TEXT ON THE OBJECT: the same ${q} print the opening shot shows, on the same object, spelled EXACTLY the same wherever any of it is visible (accents kept, never respelled or rearranged). This is NOT the opening shot again: a new camera angle and distance, so the lettering may turn, foreshorten or leave the frame.${sceneTextGuard(l)} Apart from this lettering and the product's own real label, no words, letters or logos anywhere.`;
}
export function sceneTextBoardLine(list) {
  const l = sceneTextItems(list);
  if (!l.length) return '';
  return ` PRINTED TEXT ON THE OBJECT — the one exception to every "no text" rule in this prompt: ${sceneTextNamed(l)}, as real lettering, spelled EXACTLY as written, character for character, every accent and diacritic kept, the case as written, never translated or transliterated.${sceneTextGuard(l)} In the FIRST slot it faces the lens, sharp and in focus, large enough to read letter by letter (about a fifth of the frame width or more), uncovered and uncropped. Every LATER slot shows the same print spelled the same wherever any of it is visible, from a NEW camera angle and distance: never the first slot's composition, angle or scale again; the lettering may turn, foreshorten or leave the frame, and it is never respelled. Apart from this lettering and the product's own real label, no words, letters or logos anywhere.`;
}
export function sceneTextVideoLine(list, { framed = false } = {}) {
  const l = sceneTextItems(list);
  if (!l.length) return '';
  const where = !l.some((i) => i.on)
    ? ` on the object reads exactly ${l.map((i) => `"${i.text}"`).join(', ')}`
    : `: ${l.map((i) => `the lettering on ${i.product ? (/^the product$/i.test(i.on) ? 'the product itself' : `${i.on} (the product itself)`) : (i.on || 'the object the scene puts it on')} reads exactly "${i.text}"`).join('; ')}`;
  return ` THE ONE TEXT EXCEPTION — the printed lettering the user asked for${where}${framed ? ', as the reference image shows it' : ''}. It is part of that object and is never respelled: wherever it is visible it reads the same, accents included, and it never changes, melts or rearranges.${sceneTextGuard(l)} In the first shot that shows it, it faces the lens within about 20 degrees while it is read, with no orbit, roll, whip-pan or rack focus and no hand, hair, fold or prop crossing it; every later shot changes angle and distance as planned and is never a repeat of that shot.`;
}
export function sceneTextKeepLine(list) {
  const l = sceneTextItems(list);
  if (!l.length) return '';
  return ` KEEP the printed lettering ${l.map((i) => `"${i.text}"${i.on ? ` on ${i.on}` : ''}`).join(', ')} exactly as it is, letter for letter, accents included; do not redraw, respell, blur, move or remove it, and add no lettering to anything else.`;
}

export function sceneTextOf(creative) {
  return sceneTextList(creative?.baked_in_scene_text ?? creative?.video_storyboard?.baked_in_scene_text ?? null);
}

const ST_DET = 'a|an|the|her|his|their|its|my|our|your|one|this|that';
const ST_W = "[\\p{L}\\p{N}][\\p{L}\\p{N}'’-]*";
const ST_NP_END = new RegExp(`^(?:.*[\\s(,;:])?(${ST_DET})\\s+((?:${ST_W}\\s+){0,5}${ST_W})$`, 'iu');
const ST_VERB_END = /(?:,\s*|\s+)(?:(?:that|which)\s+)?(?:reads?|reading|says?|saying|spells?(?:\s+out)?|spelling(?:\s+out)?|(?:(?:is|are)\s+)?(?:screen-?|block-?|hand-?)?(?:printed|lettered|emblazoned|embroidered|stamped|stitched|painted|marked|labell?ed|engraved|inscribed)(?:\s+with)?|bearing|showing|displaying|with)(?:\s+(?:the\s+)?(?:words?|slogan|phrase|line|text|lettering|message|print))?\s*[:,]?\s*$/i;
const ST_AFTER = new RegExp(`^\\s*,?\\s*(?:(?:is|are|sits|runs)\\s+)?(?:(?:screen-?|block-?|hand-?)?(?:printed|written|lettered|painted|embroidered|stamped|stitched|emblazoned|set|spelled\\s+out)\\s+)?(?:in\\s+[^,.;]{0,40}?\\s+)?(?:on|across|onto|over|along)\\s+(?:the\\s+(?:front|chest|back|side|face|lid|top|sleeve|glass|centre|center|middle)\\s+of\\s+)?(${ST_DET})\\s+((?:${ST_W}\\s+){0,5}?${ST_W})(?=\\s*(?:[,.;:!?)\\]]|$)|\\s+(?:as|while|and|that|which|who|in|at|with|she|he|they|is|are|fills?|facing|stays?|held|behind|above|below|beside|until|when|where|so|to)\\b)`, 'iu');
const ST_DESCRIBED = new RegExp(`(?:^|[\\s(,;:])(${ST_DET})\\s+((?:${ST_W}\\s+){0,5}?${ST_W})\\s+(?:(?:(?:screen-?|block-?|hand-?)?(?:printed|lettered|emblazoned|embroidered)\\s+(?:in|with)\\s+[^,.;]{0,60}?\\b(?:letters?|lettering|text|words?|slogan|type|writing|print|phrase)\\b)|(?:with\\s+(?:(?:a|an|the)\\s+)?(?:${ST_W}\\s+){0,3}?(?:slogan|lettering|letters|printed\\s+text|text|words|phrase|writing)\\b))`, 'iu');
const ST_PRINT_WORD = /^(?:print|lettering|slogan|text|words?|letters|writing|graphic|front|chest|logo)$/i;
const stNorm = (s) => String(s || '').normalize('NFC').replace(/[“”«»„‟]/g, '"').replace(/[‘’‚‛]/g, "'").replace(/\s+/g, ' ').trim();
const stEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function stTailObject(head, depth = 0) {
  const h = String(head || '').replace(/[\s,;:(]+$/, '');
  const m = ST_NP_END.exec(h);
  if (!m) return '';
  const np = m[2].replace(/['’]s\s+(?:print|lettering|slogan|text|front|chest|graphic)$/i, '').trim();
  if (ST_PRINT_WORD.test(np)) return depth < 2 ? stTailObject(h.slice(0, h.length - `${m[1]} ${m[2]}`.length).replace(/[\s,;:(]+$/, '').replace(/\s+(?:with|and|on|of|across)$/i, ''), depth + 1) : '';
  return sceneTextCarrierName(`${m[1]} ${np}`);
}
function stQuotedCarrier(text, fields) {
  const t = stNorm(text).toLowerCase();
  for (const f of fields) {
    const low = f.toLowerCase();
    for (let at = low.indexOf(t); at >= 0; at = low.indexOf(t, at + 1)) {
      let pre = f.slice(0, at).replace(/[\s"'([]+$/, '');
      const cut = Math.max(pre.lastIndexOf('. '), pre.lastIndexOf('! '), pre.lastIndexOf('? '));
      if (cut >= 0) pre = pre.slice(cut + 2);
      const v = ST_VERB_END.exec(pre);
      if (v) { const on = stTailObject(pre.slice(0, v.index)); if (on) return on; }
      const post = f.slice(at + t.length).replace(/^["')\]]+/, '').split(/[.!?](?:\s|$)/)[0];
      const a = ST_AFTER.exec(post);
      if (a) { const on = sceneTextCarrierName(`${a[1]} ${a[2]}`); if (on) return on; }
    }
  }
  return '';
}
function stProductNouns(names, all) {
  const SKIP = /^(?:is|are|was|were|in|on|at|and|or|with|the|a|an|to|for|from|that|has|have|had|of|by|as|it|its|into|logo|brand|branding|wordmark|name|team|founder|store|shop|website|site|app|ad|video|spot|tote|bag|shirt|tee|sign|window|van|truck|apron|cap|hat|hoodie|mug|sticker|poster|banner|says|reads|makes|does|will|can)$/i;
  const n = new Map();
  for (const name of names) {
    const re = new RegExp(`\\b${stEsc(name)}\\s+([A-Za-z][A-Za-z-]{2,})`, 'gi');
    for (const m of all.matchAll(re)) { const w = m[1].toLowerCase().replace(/s$/, ''); if (!SKIP.test(w) && !SKIP.test(m[1])) n.set(w, (n.get(w) || 0) + 1); }
  }
  const top = Math.max(0, ...n.values());
  return [...n].filter(([, c]) => c === top && top > 0).map(([w]) => w);
}
function stCarrierIsProduct(on, names, nouns) {
  if (/\b(?:product|packaging|packshot)\b/i.test(on) || /^(?:the|its|their|our|this)\s+(?:(?:own|front|back|side|main|real)\s+)*label$/i.test(on)) return true;
  const alt = nouns.map(stEsc).join('|');
  if (alt && (new RegExp(`^(?:${ST_DET})\\s+(?:${alt})s?$`, 'i').test(on) || new RegExp(`\\b(?:${alt})s?(?:['’]s)?\\s+(?:(?:front|back|own|side)\\s+)?(?:label|lid|packaging|wrapper)\\b|\\blabel\\s+(?:of|on)\\s+(?:${ST_DET})\\s+(?:${alt})\\b`, 'i').test(on))) return true;
  return names.some((nm) => new RegExp(`\\b${stEsc(nm)}\\b`, 'i').test(on) && (new RegExp(`^(?:${ST_DET})\\s+${stEsc(nm)}$`, 'i').test(on) || (alt && new RegExp(`\\b(?:${alt})s?\\b`, 'i').test(on))));
}
export function sceneTextCarriers(creative, { names = [] } = {}) {
  const texts = sceneTextOf(creative);
  if (!texts.length) return [];
  const sb = creative?.video_storyboard || {};
  const scenes = Array.isArray(sb.scenes) ? sb.scenes : [];
  const fields = [creative?.concept, sb.hook, sb.static_description, ...scenes.map((s) => s?.visual), ...scenes.map((s) => s?.action)].map(stNorm).filter(Boolean);
  const nm = [...new Set((Array.isArray(names) ? names : []).map((x) => stNorm(x)).filter((x) => x.length >= 3))];
  const nouns = stProductNouns(nm, fields.join(' '));
  const arr = (x) => (Array.isArray(x) ? x : []);
  const out = sceneTextItems(texts, [...arr(creative?.baked_in_scene_text_on), ...arr(sb.baked_in_scene_text_on)]).map((it) => {
    if (it.on) return { ...it, product: it.product || stCarrierIsProduct(it.on, nm, nouns), source: 'plan' };
    const on = stQuotedCarrier(it.text, fields);
    return on ? { text: it.text, on, product: stCarrierIsProduct(on, nm, nouns), source: 'sentence' } : { ...it, source: '' };
  });
  const open = out.filter((i) => !i.on);
  if (open.length === 1) {
    for (const f of fields) {
      const m = ST_DESCRIBED.exec(f);
      const on = m ? sceneTextCarrierName(`${m[1]} ${m[2]}`) : '';
      if (on && !out.some((i) => i.on === on)) { Object.assign(open[0], { on, product: stCarrierIsProduct(on, nm, nouns), source: 'described' }); break; }
    }
  }
  return out;
}
export function sceneTextStored(items) {
  return sceneTextItems(items).filter((i) => i.on).map((i) => ({ text: i.text, on: i.on, ...(i.product ? { product: true } : {}) }));
}

const ST_GARMENT_KIN = [['t-shirt', 'tee', 'tshirt', 'tee shirt', 't shirt', 'shirt'], ['hoodie', 'hooded sweatshirt'], ['sweatshirt', 'crewneck', 'sweater', 'jumper'], ['cap', 'hat', 'beanie'], ['tote', 'tote bag', 'bag'], ['jacket', 'coat'], ['apron'], ['jersey'], ['scarf'], ['tank', 'tank top']];
function stSegmentOf(costume, on) {
  const segs = String(costume || '').split(/,\s*/);
  const words = String(on || '').toLowerCase().replace(/['’]s\b.*$/, '').trim().split(/\s+/).filter((w) => w && !new RegExp(`^(?:${ST_DET})$`).test(w));
  const last = words[words.length - 1] || '', head = words.slice(-2).join(' ');
  if (!last) return { segs, at: -1, end: -1 };
  const kin = ST_GARMENT_KIN.find((k) => k.includes(head) || k.includes(last)) || [last];
  const re = new RegExp(`(?:^|[^\\p{L}])(?:${kin.map(stEsc).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}])`, 'giu');
  const mods = words.slice(0, -1);
  let best = null;
  segs.forEach((s, at) => {
    for (const m of s.matchAll(re)) {
      const before = s.slice(Math.max(0, m.index - 50), m.index + 1).toLowerCase();
      const score = mods.filter((w) => before.includes(w)).length;
      if (!best || score > best.score) best = { at, end: m.index + m[0].length, score };
    }
  });
  return best ? { segs, at: best.at, end: best.end } : { segs, at: -1, end: -1 };
}
export function sceneTextWorn(costume, list) {
  return sceneTextItems(list).filter((i) => i.on && !i.product && stSegmentOf(costume, i.on).at >= 0);
}
export function sceneTextCostume(costume, list) {
  let c = String(costume || '').replace(/\s+/g, ' ').trim();
  if (!c) return c;
  for (const i of sceneTextWorn(c, list)) {
    if (c.toLowerCase().includes(i.text.toLowerCase())) continue;
    const { segs, at, end } = stSegmentOf(c, i.on);
    const seg = segs[at], tail = seg.slice(end);
    segs[at] = /^\s+(?:(?:screen-?|block-?)?(?:printed|lettered|emblazoned|embroidered)\b|with\b[^,]*\b(?:lettering|letters|slogan|print|text|words)\b)/i.test(tail)
      ? `${seg.replace(/[.\s]+$/, '')} reading exactly "${i.text}"`
      : `${seg.slice(0, end)} printed with the words "${i.text}"${tail}`;
    c = segs.join(', ');
  }
  return c;
}
export function sceneTextPortraitNote(costume, list) {
  const worn = sceneTextWorn(costume, list);
  if (!worn.length) return '';
  return `this portrait has no lettering in it: the print on ${[...new Set(worn.map((i) => i.on))].join(' and ')} is below the frame (it is painted later, on the storyboard)`;
}

export function sceneTextRenderNote(list, { painted = false } = {}) {
  const l = sceneTextItems(list);
  if (!l.length) return '';
  const q = l.map((i) => `"${i.text}"`).join(', ');
  const place = (i) => (i.product ? (/^the product$/i.test(i.on) ? 'the product itself, as the plan asks' : `${i.on} (the product itself, as the plan asks)`) : i.on);
  const lost = l.filter((i) => !i.on);
  const unnamed = lost.length ? ` The plan does not say WHICH object carries ${lost.map((i) => `"${i.text}"`).join(', ')} (no sentence of it quotes the words on a shirt, a sign or another object), so the painter is told only that it is not the product's label; name the object in baked_in_scene_text_on ([{ text, on }]) to pin it.` : '';
  const product = l.some((i) => !i.product) ? ' Nothing is added to the product\'s own label or packaging.' : '';
  return painted
    ? ` PRINTED TEXT: ${l.map((i) => `"${i.text}" is painted${i.on ? ` onto ${place(i)}` : ''}`).join(', and ')} in the storyboard first and quoted word for word in the video prompt, so the painted frame carries the spelling.${product}${unnamed}`
    : ` PRINTED TEXT: ${q} is quoted word for word in the video prompt${l.some((i) => i.on) ? ` (on ${[...new Set(l.filter((i) => i.on).map(place))].join(', ')})` : ''}, but nothing painted carries it on this render (no storyboard here), so its spelling rests on the video model alone. Render it without naming a model and the lettering is painted in first.${unnamed}`;
}

export function sceneTextModelPick({ sceneText = null, personOnCamera = false, explicit = false, laneConfigured = false, current = null, frameRow = () => false, draftOf = () => null, fallback = null } = {}) {
  if (!sceneTextList(sceneText).length || !personOnCamera || explicit || !laneConfigured) return null;
  if (current && frameRow(current)) return null;
  const full = current ? draftOf(current) : null;
  if (full && frameRow(full)) return { from: current, to: full };
  if (fallback && fallback !== current && frameRow(fallback)) return { from: current, to: fallback };
  return null;
}
