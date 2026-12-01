
export const PLATFORMS = Object.freeze(['meta', 'google', 'linkedin']);
const METHODS = ['searchAds', 'companyAds', 'findAdvertisers'];

/** Validate an adapter and fill in its defaults. Throws with a sentence naming what is missing. */
export function defineProvider(impl) {
  if (!impl || typeof impl !== 'object') throw new TypeError('A research data provider must be an object.');
  const missing = METHODS.filter((m) => typeof impl[m] !== 'function');
  if (missing.length) throw new TypeError(`Research data provider "${impl.id || 'unnamed'}" is missing: ${missing.join(', ')}.`);
  const platforms = Array.isArray(impl.platforms) && impl.platforms.length ? impl.platforms : [...PLATFORMS];
  return { ...impl, id: impl.id || 'custom', platforms };
}

export function assertPlatform(provider, platform) {
  if (!PLATFORMS.includes(platform)) throw new Error(`Unknown ad platform "${platform}". Use ${PLATFORMS.join(', ')}.`);
  if (!provider.platforms.includes(platform)) throw new Error(`The "${provider.id}" data provider does not read the ${platform} ad library.`);
}
