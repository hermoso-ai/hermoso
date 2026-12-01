
const toArr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Normalise one provider's `capabilities` into `{ default, models: ModelInfo[] }`. */
export function normalizeCapabilities(caps = {}) {
  const base = {
    durations: caps.durations, aspects: caps.aspects, resolutions: caps.resolutions,
    refsMax: caps.refsMax, audio: caps.audio, acceptsFaces: caps.acceptsFaces,
  };
  let rows = caps.models;
  if (rows && !Array.isArray(rows) && typeof rows === 'object') {
    rows = Object.entries(rows).map(([id, v]) => ({ id, ...(v || {}) }));
  }
  const models = toArr(rows).map((m) => {
    const row = typeof m === 'string' ? { id: m } : { ...m };
    for (const [k, v] of Object.entries(base)) if (row[k] === undefined && v !== undefined) row[k] = v;
    if (!row.label) row.label = row.id;
    return row;
  }).filter((m) => m.id);
  const dflt = caps.default || models.find((m) => m.default || m.best)?.id || models[0]?.id || null;
  return { default: dflt, models, anyModel: !!caps.anyModel };
}

/** Read a provider's capabilities (property or function) and normalise them. */
export async function capabilitiesOf(provider) {
  if (!provider) return { default: null, models: [] };
  let caps = provider.capabilities;
  if (typeof caps === 'function') caps = await caps.call(provider);
  if (!caps && typeof provider.models === 'function') caps = { models: await provider.models() };
  return normalizeCapabilities(caps || {});
}

/** Closest supported duration: the smallest one that is >= the ask, else the longest available. */
export function fitDuration(durations, asked) {
  if (durations && !Array.isArray(durations) && typeof durations === 'object' && durations.min != null) {
    return Math.max(durations.min, Math.min(durations.max ?? asked, asked));
  }
  const ds = toArr(durations).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
  if (!ds.length) return asked;
  return ds.find((d) => d >= asked) ?? ds[ds.length - 1];
}

/** Does model row `m` meet need `need`? Returns a reason string when it does not. */
export function unmetNeed(m, need = {}) {
  if (need.faces && m.acceptsFaces === false) return 'does not accept a real face';
  if (need.audio && m.audio === false) return 'cannot make sound';
  if (need.refs && m.refsMax != null && m.refsMax < need.refs) return `takes at most ${m.refsMax} references`;
  if (need.aspect && m.aspects && m.aspects.length && !m.aspects.includes(need.aspect) && !m.aspects.includes('auto')) {
    return `has no ${need.aspect} frame`;
  }
  if (need.edit && !m.videoEdit && !m.edit) return 'cannot edit an existing video';
  if (need.kind && m.kind && m.kind !== need.kind) return `is a ${m.kind} model`;
  return null;
}

/**
 * Pick a model for a step.
 * @param {object} provider    ctx.providers.video / image / voice / text
 * @param {object} need        { model?, faces?, audio?, refs?, aspect?, durationSeconds?, edit? }
 * @returns {Promise<{ id, row, durationSeconds, reason }>}
 *   `reason` explains a switch away from the user's pick (shown to the user; never silent).
 */
export async function pickModel(provider, need = {}) {
  const { default: dflt, models, anyModel } = await capabilitiesOf(provider);
  if (!models.length) {
    return { id: need.model || dflt || undefined, row: null, durationSeconds: need.durationSeconds, reason: null };
  }
  const byId = new Map(models.map((m) => [m.id, m]));
  if (anyModel && need.model && !byId.has(need.model)) {
    const row = { ...(models[0] || {}), id: need.model, label: need.model };
    return { id: need.model, row, durationSeconds: need.durationSeconds != null ? fitDuration(row.durations, need.durationSeconds) : undefined, reason: null };
  }
  const ordered = [];
  if (need.model && byId.has(need.model)) ordered.push(byId.get(need.model));
  if (dflt && byId.has(dflt)) ordered.push(byId.get(dflt));
  for (const m of models) if (!ordered.includes(m)) ordered.push(m);

  let reason = null;
  if (need.model && !byId.has(need.model)) reason = `${need.model} is not offered by this provider`;
  for (const m of ordered) {
    const why = unmetNeed(m, need);
    if (why) {
      if (m.id === need.model) reason = `${m.id} ${why}`;
      continue;
    }
    const durationSeconds = need.durationSeconds != null ? fitDuration(m.durations, need.durationSeconds) : undefined;
    return { id: m.id, row: m, durationSeconds, reason: m.id === need.model ? null : reason };
  }
  const m = (need.model && byId.get(need.model)) || byId.get(dflt) || models[0];
  return {
    id: m.id, row: m,
    durationSeconds: need.durationSeconds != null ? fitDuration(m.durations, need.durationSeconds) : undefined,
    reason: reason || `no model meets every need; using ${m.id}`,
  };
}

/** Longest single clip a model can make (used to split a long ad into acts). */
export function maxClipSeconds(row, fallback = 10) {
  if (!row) return fallback;
  const d = row.durations;
  if (d && !Array.isArray(d) && d.max) return d.max;
  const ds = toArr(d).map(Number).filter(Boolean);
  return ds.length ? Math.max(...ds) : fallback;
}
