
import { getPostMetrics } from './publish.js';

export { getPostMetrics };

/**
 * @param {object} p { accountId, posts: [{ channel, postId, accountRef? }] }
 * @returns {Promise<Array<{ channel, postId, ok: boolean, metrics?: object, error?: string }>>}
 */
export async function collectMetrics(ctx, { accountId, posts = [] } = {}) {
  const out = [];
  for (const p of posts) {
    try {
      out.push({ channel: p.channel, postId: String(p.postId), ok: true, metrics: await getPostMetrics(ctx, { accountId, ...p }) });
    } catch (e) {
      out.push({ channel: p.channel, postId: String(p.postId), ok: false, error: String(e.message || e) });
    }
  }
  return out;
}
