export { createResearch } from './research.js';
export { createResearchTools } from './tools.js';
export { defineProvider, PLATFORMS } from './provider.js';
export { hostedProvider, HOSTED_TOOLS } from './providers/hosted.js';
export { memoryProvider } from './providers/memory.js';
export { normalizeAd, normalizeAds, normalizeAdvertiser, advertiserLabel, advertiserIsBrand, fillTemplate, toIsoDate, runDays, AD_FIELDS, ADVERTISER_FIELDS } from './normalize.js';
export { dedupeAds, adSignature } from './dedupe.js';
export { sortAds, longevityTier, liveLabel, LONGEVITY_TIERS, SORTS } from './longevity.js';
export { resolvePage, scorePage, instagramFromHtml, CONFIDENT } from './resolve-page.js';
export { findCompetitors, cleanCandidates, cleanDomain, pageSummary, AGG_RE, MARKETPLACE_RE } from './discovery.js';
export { competitorTeardown, mineAngles, adLine, HOOK_TYPES } from './teardown.js';

import { createResearchTools } from './tools.js';
/** The research tools, on the default (hosted) data provider. Built on first use. */
export function getTools(opts) { return createResearchTools(opts); }
