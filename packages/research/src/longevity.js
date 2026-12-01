export const LONGEVITY_TIERS = Object.freeze([
  Object.freeze({ min: 30, tier: 'evergreen' }),
  Object.freeze({ min: 14, tier: 'proven' }),
  Object.freeze({ min: 7, tier: 'likely profitable' }),
  Object.freeze({ min: 3, tier: 'testing' }),
]);

export function longevityTier(days) {
  const d = Number(days);
  if (!Number.isFinite(d) || d < 3) return '';
  return LONGEVITY_TIERS.find((t) => d >= t.min).tier;
}

/** "45d live · evergreen", or "2d live" when it is too new to say. */
export function liveLabel(days) {
  const d = Math.max(0, Math.round(Number(days) || 0));
  const t = longevityTier(d);
  return `${d}d live${t ? ` · ${t}` : ''}`;
}

const impressionsRank = (v) => {
  if (typeof v === 'number') return v;
  const m = String(v || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([kKmM]?)/);
  if (!m) return -1;
  return Number(m[1]) * (m[2].toLowerCase() === 'm' ? 1e6 : m[2].toLowerCase() === 'k' ? 1e3 : 1);
};

export const SORTS = Object.freeze(['longest_running', 'newest', 'impressions']);

/** Sort normalized ads. Returns a new array; ties keep their original order. */
export function sortAds(ads, sort = 'longest_running') {
  const list = (Array.isArray(ads) ? ads : []).map((a, i) => [a, i]);
  const by = {
    longest_running: (a) => a.runDays ?? -1,
    newest: (a) => (a.startDate ? Date.parse(a.startDate) : -Infinity),
    impressions: (a) => impressionsRank(a.impressions),
  }[sort];
  if (!by) throw new Error(`Unknown sort "${sort}". Use ${SORTS.join(', ')}.`);
  return list.sort(([a, i], [b, j]) => (by(b) - by(a)) || (i - j)).map(([a]) => a);
}
