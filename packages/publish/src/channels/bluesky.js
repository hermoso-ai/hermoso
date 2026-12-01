import { request, pollUntil, mediaList, metricsShape, inboxItem, decodeRef, requireField, userError, fetchBytes, PublishError } from './_shared.js';
import { assertText } from '../limits.js';

const DEFAULT_PDS = 'https://bsky.social';
const sessions = new Map();

async function session(ctx, creds) {
  const pds = (creds.pds || DEFAULT_PDS).replace(/\/$/, '');
  const id = requireField(creds, 'identifier', 'bluesky');
  const key = `${pds}|${id}`;
  const hit = sessions.get(key);
  if (hit && hit.exp > ctx.now() + 60000) return hit;
  const r = await request(ctx, { method: 'POST', url: `${pds}/xrpc/com.atproto.server.createSession`, json: { identifier: id, password: requireField(creds, 'appPassword', 'bluesky') }, platform: 'Bluesky' });
  const s = { pds, did: r.data.did, handle: r.data.handle, jwt: r.data.accessJwt, exp: jwtExp(r.data.accessJwt) || ctx.now() + 60 * 60 * 1000 };
  sessions.set(key, s);
  return s;
}

function jwtExp(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString()).exp * 1000; } catch { return 0; }
}

const xrpc = async (ctx, s, method, nsid, { query, json, body, headers = {} } = {}) =>
  (await request(ctx, { method, url: `${s.pds}/xrpc/${nsid}`, query, json, body, headers: { authorization: `Bearer ${s.jwt}`, ...headers }, platform: 'Bluesky', timeoutMs: 120000 })).data;

/** Link facets so URLs in the text are clickable. Offsets are UTF-8 byte offsets, as the protocol requires. */
export function linkFacets(text) {
  const enc = new TextEncoder();
  const out = [];
  const re = /https?:\/\/[^\s<>"')\]]+/g;
  let m;
  while ((m = re.exec(text))) {
    const url = m[0].replace(/[.,;:!?]+$/, '');
    const start = enc.encode(text.slice(0, m.index)).length;
    out.push({ index: { byteStart: start, byteEnd: start + enc.encode(url).length }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: url }] });
  }
  return out;
}

export function parseAtUri(uri) {
  const m = /^at:\/\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(String(uri || ''));
  if (!m) throw userError(`"${uri}" is not an at:// post URI.`);
  return { repo: m[1], collection: m[2], rkey: m[3] };
}

async function uploadVideo(ctx, s, m) {
  const { bytes } = await fetchBytes(ctx, m.url, 'Bluesky');
  const aud = `did:web:${new URL(s.pds).host}`;
  const svc = await xrpc(ctx, s, 'GET', 'com.atproto.server.getServiceAuth', { query: { aud, lxm: 'com.atproto.repo.uploadBlob', exp: Math.floor(ctx.now() / 1000) + 1800 } });
  const job = await request(ctx, {
    method: 'POST', url: 'https://video.bsky.app/xrpc/app.bsky.video.uploadVideo', query: { did: s.did, name: `${ctx.now()}.mp4` },
    body: bytes, headers: { authorization: `Bearer ${svc.token}`, 'content-type': 'video/mp4' }, platform: 'Bluesky', timeoutMs: 300000,
  }).then((r) => r.data);
  const jobId = job.jobId || job.jobStatus?.jobId;
  const r = await pollUntil(ctx, {
    read: async () => {
      const d = (await request(ctx, { url: 'https://video.bsky.app/xrpc/app.bsky.video.getJobStatus', query: { jobId }, platform: 'Bluesky' })).data;
      return d.jobStatus || d;
    },
    done: (j) => j.state === 'JOB_STATE_COMPLETED' && j.blob,
    fail: (j) => (j.state === 'JOB_STATE_FAILED' ? new PublishError(`Bluesky could not process that video: ${j.error || j.message || 'failed'}. Nothing was posted.`, { status: 400, publishedNothing: true, platform: 'Bluesky' }) : null),
    waits: [1000, 2000, 3000, 5000],
    budgetMs: 5 * 60 * 1000,
  });
  if (!r.ok) throw new PublishError('Bluesky was still processing that video after 5 minutes, so nothing was posted.', { status: 504, publishedNothing: true, retryable: true, platform: 'Bluesky' });
  return r.last.blob;
}

export default {
  id: 'bluesky',
  label: 'Bluesky',
  provider: 'bluesky',
  visibility: { public: 1 },
  visibilityWhy: 'A Bluesky post is a public record; there is no unlisted, private or draft post.',
  textCap: 'bluesky.post',
  requiresMedia: false,

  validate(input) {
    assertText('bluesky.post', input.text || '');
    const media = mediaList(input);
    if (media.some((m) => m.type === 'video') && media.length > 1) throw userError('A Bluesky post carries one video or up to 4 images, not both. Nothing was published.');
    if (media.length > 4) throw userError('A Bluesky post carries at most 4 images. Nothing was published.');
    if (!input.text && !media.length) throw userError('A Bluesky post needs text or media. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const s = await session(ctx, creds);
    const text = input.text || '';
    const media = mediaList(input);
    const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date(ctx.now()).toISOString() };
    const facets = linkFacets(text);
    if (facets.length) record.facets = facets;
    if (input.options?.langs) record.langs = input.options.langs;
    if (media.length && media[0].type === 'video') {
      const blob = await uploadVideo(ctx, s, media[0]);
      record.embed = { $type: 'app.bsky.embed.video', video: blob, ...(media[0].alt ? { alt: media[0].alt } : {}) };
    } else if (media.length) {
      const images = [];
      for (const m of media) {
        const { bytes, contentType } = await fetchBytes(ctx, m.url, 'Bluesky');
        const up = await xrpc(ctx, s, 'POST', 'com.atproto.repo.uploadBlob', { body: bytes, headers: { 'content-type': contentType } });
        images.push({ image: up.blob, alt: m.alt || '' });
      }
      record.embed = { $type: 'app.bsky.embed.images', images };
    }
    if (input.options?.reply) record.reply = input.options.reply;
    await stage.markSent();
    const r = await xrpc(ctx, s, 'POST', 'com.atproto.repo.createRecord', { json: { repo: s.did, collection: 'app.bsky.feed.post', record } });
    const { rkey } = parseAtUri(r.uri);
    return { id: r.uri, cid: r.cid, url: `https://bsky.app/profile/${s.handle}/post/${rkey}` };
  },

  async deletePost(ctx, creds, postId) {
    const s = await session(ctx, creds);
    const { repo, collection, rkey } = parseAtUri(postId);
    if (repo !== s.did && repo !== s.handle) throw userError('Bluesky lets an account delete only its own posts.', { code: 'UNSUPPORTED' });
    await xrpc(ctx, s, 'POST', 'com.atproto.repo.deleteRecord', { json: { repo: s.did, collection, rkey } });
    return { deleted: true, id: postId };
  },

  async metrics(ctx, creds, postId) {
    const s = await session(ctx, creds);
    const d = await xrpc(ctx, s, 'GET', 'app.bsky.feed.getPosts', { query: { uris: postId } });
    const p = d.posts?.[0];
    if (!p) throw new PublishError(`Bluesky returned no post ${postId}.`, { status: 404, platform: 'Bluesky' });
    return metricsShape('bluesky', postId, { likes: p.likeCount, comments: p.replyCount, shares: (p.repostCount ?? 0) + (p.quoteCount ?? 0) }, { reposts: p.repostCount ?? null, quotes: p.quoteCount ?? null });
  },

  inbox: {
    kinds: ['comment', 'mention'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const s = await session(ctx, creds);
      const d = await xrpc(ctx, s, 'GET', 'app.bsky.notification.listNotifications', { query: { limit: Math.min(100, limit) } });
      return (d.notifications || []).filter((n) => n.reason === 'reply' || n.reason === 'mention').map((n) => inboxItem('bluesky', {
        kind: n.reason === 'reply' ? 'comment' : 'mention', id: n.uri, postId: n.reasonSubject || null, text: n.record?.text, at: n.indexedAt,
        from: { id: n.author?.did, name: n.author?.displayName, handle: n.author?.handle },
        parts: { uri: n.uri, cid: n.cid, root: n.record?.reply?.root || { uri: n.uri, cid: n.cid } },
        can: { reply: true, hide: false, delete: false },
      }));
    },
    async reply(ctx, creds, ref, text) {
      assertText('bluesky.post', text, { where: 'a Bluesky reply', nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const s = await session(ctx, creds);
      const record = { $type: 'app.bsky.feed.post', text, createdAt: new Date(ctx.now()).toISOString(), reply: { root: parts.root, parent: { uri: parts.uri, cid: parts.cid } } };
      const facets = linkFacets(text);
      if (facets.length) record.facets = facets;
      const r = await xrpc(ctx, s, 'POST', 'com.atproto.repo.createRecord', { json: { repo: s.did, collection: 'app.bsky.feed.post', record } });
      return { id: r.uri };
    },
    async hide() { throw userError('Bluesky has no per-reply hide for an account through the API. Use a thread gate or block the account.', { code: 'UNSUPPORTED' }); },
    async delete() { throw userError('Bluesky lets an account delete only its own posts, not other people\'s replies.', { code: 'UNSUPPORTED' }); },
  },
};

export function _resetSessions() { sessions.clear(); }
