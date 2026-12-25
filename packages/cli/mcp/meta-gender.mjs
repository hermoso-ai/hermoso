
export const META_GENDER_WORDS = Object.freeze(['all', 'men', 'women']);
const READ = Object.freeze({ __proto__: null, 0: 'all', all: 'all', everyone: 'all', men: 'men', man: 'men', male: 'men', 1: 'men', women: 'women', woman: 'women', female: 'women', 2: 'women' });

export function metaGender(v) {
  let x = v;
  if (typeof x === 'string' && /^\s*\[.*\]\s*$/.test(x)) { try { x = JSON.parse(x); } catch { return null; } }
  const words = (Array.isArray(x) ? x : [x]).map((g) => (typeof g === 'string' || typeof g === 'number' ? READ[String(g).toLowerCase().trim()] : undefined));
  if (words.some((w) => !w)) return null;
  const set = new Set(words);
  return set.size === 1 ? words[0] : 'all';
}

export const metaGenderArg = (v) => (v == null ? v : metaGender(v) ?? v);

export function metaSpecGenders(targeting) {
  let t = targeting;
  if (typeof t === 'string') { try { t = JSON.parse(t); } catch { return { targeting }; } }
  if (!t || typeof t !== 'object' || Array.isArray(t) || t.genders == null) return { targeting };
  const g = metaGender(t.genders);
  if (!g) return { error: `targeting.genders is ${JSON.stringify(t.genders).slice(0, 60)}. Allowed: [1] or men, [2] or women, [1,2] or all. Nothing was changed.` };
  const { genders, ...rest } = t;
  const out = g === 'all' ? rest : { ...rest, genders: [g === 'men' ? 1 : 2] };
  return { targeting: typeof targeting === 'string' ? JSON.stringify(out) : out };
}
