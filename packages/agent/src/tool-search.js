
const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'and', 'or', 'for', 'in', 'on', 'my', 'me', 'i', 'is', 'it', 'with', 'this', 'that', 'from', 'by', 'be', 'can', 'do', 'what', 'how', 'use', 'any', 'all', 'your', 'you']);

export function tokenize(s) {
  return String(s || '').toLowerCase().replace(/[_\-/]/g, ' ').split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

export function createToolIndex(tools, { k1 = 1.2, b = 0.75, nameWeight = 3 } = {}) {
  const docs = tools.map((t) => {
    const terms = [...Array(nameWeight).fill(tokenize(t.name)).flat(), ...tokenize(t.description), ...tokenize(t.group)];
    const tf = new Map();
    for (const w of terms) tf.set(w, (tf.get(w) || 0) + 1);
    return { name: t.name, len: terms.length, tf };
  });
  const N = docs.length || 1;
  const avg = docs.reduce((s, d) => s + d.len, 0) / N || 1;
  const df = new Map();
  for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) || 0) + 1);

  return {
    search(query, { limit = 5, exclude = new Set() } = {}) {
      const q = [...new Set(tokenize(query))];
      const exact = tools.find((t) => t.name === String(query).trim());
      const scored = [];
      for (const d of docs) {
        if (exclude.has(d.name)) continue;
        let s = 0;
        for (const w of q) {
          const f = d.tf.get(w);
          if (!f) continue;
          const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
          s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avg)));
        }
        if (s > 0) scored.push([d.name, s]);
      }
      scored.sort((a, b2) => b2[1] - a[1]);
      const names = scored.map(([n]) => n);
      if (exact && !exclude.has(exact.name)) names.unshift(exact.name);
      return [...new Set(names)].slice(0, limit);
    },
  };
}
