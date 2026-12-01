import { request, multipart, mediaList, metricsShape, inboxItem, decodeRef, requireField, userError, fetchBytes, HttpError } from './_shared.js';
import { assertText } from '../limits.js';

const BASE = 'https://oauth.reddit.com';
const headers = (c) => ({ authorization: `Bearer ${requireField(c, 'accessToken', 'reddit')}`, 'user-agent': requireField(c, 'userAgent', 'reddit') });
const api = (ctx, creds, { method = 'GET', path, query, form }) =>
  request(ctx, { method, url: `${BASE}/${path}`, query, form, headers: headers(creds), platform: 'Reddit' }).then((r) => r.data);

/** Reddit answers some refusals with HTTP 200 and a json.errors list. */
function redditErrors(d) {
  const errs = d?.json?.errors;
  if (Array.isArray(errs) && errs.length) {
    throw new HttpError(`Reddit refused the request: ${errs.map((e) => (Array.isArray(e) ? e.slice(0, 2).join(' ') : String(e))).join('; ')}`, { status: 400, body: d, platform: 'Reddit' });
  }
  return d;
}

async function uploadImage(ctx, creds, m) {
  const { bytes, contentType } = await fetchBytes(ctx, m.url, 'Reddit');
  const lease = await api(ctx, creds, { method: 'POST', path: 'api/media/asset.json', form: { filepath: `image.${contentType.split('/')[1] || 'jpg'}`, mimetype: contentType } });
  const action = lease.args.action.startsWith('//') ? `https:${lease.args.action}` : lease.args.action;
  const mp = multipart([...(lease.args.fields || []).map((f) => [f.name, f.value]), ['file', { data: bytes, filename: 'image', contentType }]]);
  await request(ctx, { method: 'POST', url: action, body: mp.body, headers: { 'content-type': mp.contentType }, platform: 'Reddit', timeoutMs: 120000 });
  const key = (lease.args.fields || []).find((f) => f.name === 'key')?.value;
  return `${action.replace(/\/$/, '')}/${key}`;
}

export default {
  id: 'reddit',
  label: 'Reddit',
  provider: 'reddit',
  visibility: { public: 1 },
  visibilityWhy: 'A Reddit post goes to its subreddit; who sees it is decided by the subreddit.',
  textCap: 'reddit.body',
  requiresMedia: false,

  validate(input) {
    if (!input.options?.subreddit) throw userError('A Reddit post needs options.subreddit. Nothing was published.');
    if (!String(input.title || '').trim()) throw userError('A Reddit post needs a title. Nothing was published.');
    assertText('reddit.title', input.title);
    assertText('reddit.body', input.text || '');
    const media = mediaList(input);
    if (media.length > 1) throw userError('This publisher posts one image to Reddit; for a gallery, post the images as separate posts. Nothing was published.');
    if (media[0]?.type === 'video') throw userError('Reddit video posts are not supported by this publisher; post a link to the video instead. Nothing was published.');
  },

  async publish(ctx, creds, input, stage) {
    const o = input.options || {};
    const media = mediaList(input);
    const form = { api_type: 'json', sr: String(o.subreddit).replace(/^r\//i, ''), title: input.title, resubmit: true, nsfw: !!o.nsfw, spoiler: !!o.spoiler, flair_id: o.flairId, sendreplies: o.sendReplies !== false };
    if (media.length) { form.kind = 'image'; form.url = await uploadImage(ctx, creds, media[0]); if (input.text) form.text = input.text; }
    else if (input.link) { form.kind = 'link'; form.url = input.link; }
    else { form.kind = 'self'; form.text = input.text || ''; }
    await stage.markSent();
    const d = redditErrors(await api(ctx, creds, { method: 'POST', path: 'api/submit', form }));
    const data = d.json?.data || {};
    return { id: data.name || (data.id ? `t3_${data.id}` : null), url: data.url || null, ...(data.websocket_url && !data.id ? { status: 'processing' } : {}) };
  },

  async deletePost(ctx, creds, postId) {
    const id = String(postId).startsWith('t3_') ? postId : `t3_${postId}`;
    await api(ctx, creds, { method: 'POST', path: 'api/del', form: { id } });
    return { deleted: true, id };
  },

  async metrics(ctx, creds, postId) {
    const id = String(postId).startsWith('t3_') ? postId : `t3_${postId}`;
    const d = await api(ctx, creds, { path: 'api/info', query: { id } });
    const p = d.data?.children?.[0]?.data;
    if (!p) throw new HttpError(`Reddit returned no post ${id}.`, { status: 404, platform: 'Reddit' });
    return metricsShape('reddit', id, { likes: p.ups, comments: p.num_comments, views: p.view_count }, { score: p.score ?? null, upvoteRatio: p.upvote_ratio ?? null });
  },

  inbox: {
    kinds: ['comment', 'dm'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const d = await api(ctx, creds, { path: 'message/inbox', query: { limit: Math.min(100, limit) } });
      return (d.data?.children || []).map(({ kind, data: m }) => inboxItem('reddit', {
        kind: kind === 't4' ? 'dm' : 'comment', id: m.name, threadId: m.first_message_name || m.parent_id || null, postId: m.link_id || null,
        text: m.body, at: m.created_utc ? m.created_utc * 1000 : null, from: { handle: m.author },
        parts: { name: m.name }, can: { reply: true, hide: false, delete: false },
      }));
    },
    async reply(ctx, creds, ref, text) {
      assertText('reddit.comment', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const d = redditErrors(await api(ctx, creds, { method: 'POST', path: 'api/comment', form: { api_type: 'json', thing_id: parts.name, text } }));
      return { id: d.json?.data?.things?.[0]?.data?.name || null };
    },
    async hide() { throw userError('Reddit lets only subreddit moderators remove other people\'s comments; use the moderator tools on Reddit.', { code: 'UNSUPPORTED' }); },
    async delete() { throw userError('Reddit lets an account delete only its own comments and posts.', { code: 'UNSUPPORTED' }); },
  },
};
