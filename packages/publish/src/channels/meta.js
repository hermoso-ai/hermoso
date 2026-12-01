
import { request, pollUntil, PublishError, containerStepFailure } from './_shared.js';

export const DEFAULT_GRAPH_VERSION = 'v27.0';

export function graphBase(creds = {}) {
  const host = creds.graphHost || 'graph.facebook.com';
  return `https://${host}/${creds.graphVersion || DEFAULT_GRAPH_VERSION}`;
}

export const graph = (ctx, creds, token, { method = 'GET', path, query = {}, form, json, platform = 'Meta', timeoutMs } = {}) =>
  request(ctx, {
    method,
    url: `${graphBase(creds)}/${String(path).replace(/^\//, '')}`,
    query: { ...query, access_token: token },
    form,
    json,
    platform,
    timeoutMs,
  }).then((r) => r.data);

export const IG_POLL_WAITS = [0, 400, 800, 1500, 3000, 5000, 10000];
export const CONTAINER_BUDGET_MS = 5 * 60 * 1000;

/**
 * Wait for a Graph container (Instagram media or Threads post) to finish processing. Always the same container id;
 * on timeout or a processing error nothing has been published, and the error says so.
 */
export async function awaitContainer(ctx, { read, statusField = 'status_code', platform, label = 'media', budgetMs = CONTAINER_BUDGET_MS, video = false }) {
  const r = await pollUntil(ctx, {
    read,
    waits: IG_POLL_WAITS,
    budgetMs,
    done: (st) => st?.[statusField] === 'FINISHED' || st?.[statusField] === 'PUBLISHED',
    fail: (st) => (st?.[statusField] === 'ERROR' || st?.[statusField] === 'EXPIRED'
      ? new PublishError(`${platform} could not process that ${label}${st.error_message ? `: ${st.error_message}` : ''}. Nothing was posted.`, { status: 400, publishedNothing: true, platform })
      : null),
  });
  if (!r.ok) {
    throw new PublishError(`${platform} was still processing that ${label} after ${Math.round(budgetMs / 60000)} minutes, so nothing was posted. Try again in a few minutes${video ? '; a shorter or smaller video processes faster' : ''}.`,
      { status: 504, publishedNothing: true, retryable: true, platform });
  }
  return r.last;
}

/** Run a container-creation call; any unclean answer there provably published nothing. */
export async function containerStep(platform, fn) {
  try { return await fn(); } catch (e) { throw containerStepFailure(e, platform); }
}
