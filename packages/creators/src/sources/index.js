import { CreatorsError } from '../util.js';

/**
 * @typedef {object} CreatorSource
 * @property {string} name
 * @property {string[]} [platforms]
 * @property {boolean} [expandsQueries]
 * @property {boolean} [enrichesInSearch]
 * @property {(args: {query: string, platform: string, filters?: object, cursor?: string|null}) => Promise<{creators: object[], posts?: object[], cursor: string|null}>} search
 * @property {(args: {platform: string, handle: string}) => Promise<object|null>} [profile]
 */

/** Throws unless `src` looks like a CreatorSource. */
export function assertCreatorSource(src) {
  if (!src || typeof src.search !== 'function') throw new CreatorsError('A creator source with a search() method is required (hostedCreatorSource, officialCreatorSource, or your own).', { code: 'no_source', status: 500 });
  return src;
}

export { hostedCreatorSource, HOSTED_BASE_URL } from './hosted.js';
export { officialCreatorSource, GRAPH_BASE, YOUTUBE_BASE } from './official.js';
