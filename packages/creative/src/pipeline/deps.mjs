
let planner = null;
let av = null;
let templates = null;

const PLAN_FALLBACK = {
  planAd: null,
  storyboard: null,
  getRecipe: () => null,
  recipeNeeds: () => ({}),
};

/** { planAd, storyboard?, getRecipe, recipeNeeds } */
export async function loadPlanner() {
  if (planner) return planner;
  const [p, r] = await Promise.all([
    import('../plan/index.mjs').catch(() => ({})),
    import('../recipes/index.mjs').catch(() => ({})),
  ]);
  planner = {
    planAd: p.planAd || PLAN_FALLBACK.planAd,
    storyboard: p.storyboard || null,
    getRecipe: r.getRecipe || p.getRecipe || PLAN_FALLBACK.getRecipe,
    recipeNeeds: r.recipeNeeds || p.recipeNeeds || PLAN_FALLBACK.recipeNeeds,
  };
  return planner;
}

/** The ffmpeg toolkit: probe, stitchClips, normalizeLoudness, matchActLoudness, burnCaptions, mixAudio, ... */
export async function loadAv() {
  if (av) return av;
  av = await import('@hermoso/video-captions');
  return av;
}

/** The HTML template renderer. */
export async function loadTemplates() {
  if (templates) return templates;
  templates = await import('@hermoso/ad-templates');
  return templates;
}

/** Test seam: replace any collaborator. */
export function setDeps({ planner: p, av: a, templates: t } = {}) {
  if (p) planner = { ...PLAN_FALLBACK, ...(planner || {}), ...p };
  if (a) av = a;
  if (t) templates = t;
}
export function resetDeps() { planner = null; av = null; templates = null; }
