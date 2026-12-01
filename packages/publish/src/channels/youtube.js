import { request, mediaList, metricsShape, inboxItem, decodeRef, userError, fetchBytes, PublishError } from './_shared.js';
import { googleToken } from './google.js';
import { assertText } from '../limits.js';

const API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos';

async function yt(ctx, creds, { method = 'GET', path, query, json }) {
  const tk = await googleToken(ctx, creds, 'youtube');
  return (await request(ctx, { method, url: `${API}/${path}`, query, json, headers: { authorization: `Bearer ${tk}` }, platform: 'YouTube' })).data;
}

/**
 * Whether subscribers are notified. An explicit true/false always wins. Otherwise a public publish notifies (that is
 * what subscribers are for) and an unlisted or private upload stays quiet, because it is not on the channel.
 * The value is always sent explicitly, so a change to the platform's own default can never change ours.
 */
export function notifyDecision(asked, privacyStatus) {
  if (asked === true || asked === false) return { notify: asked, derived: false };
  return { notify: privacyStatus === 'public', derived: true };
}

export function notifyNote({ notify, derived }, privacyStatus) {
  if (!derived) return notify ? 'Subscribers were notified (notifySubscribers: true was passed).' : 'Subscribers were not notified (notifySubscribers: false was passed).';
  return notify
    ? 'Subscribers were notified because this is a public publish. Pass notifySubscribers: false to publish without announcing it.'
    : `Subscribers were not notified because this video is ${privacyStatus}. Pass notifySubscribers: true to announce it anyway.`;
}

const titleOf = (input) => input.title ?? input.text ?? '';
const descriptionOf = (input) => input.description ?? (input.title != null ? input.text || '' : '');

export default {
  id: 'youtube',
  label: 'YouTube',
  provider: 'youtube',
  visibility: { public: 1, unlisted: 1, private: 1 },
  visibilityWhy: 'YouTube\'s API uploads as public, unlisted or private, but it cannot create a Studio draft.',
  textCap: 'youtube.title',
  requiresMedia: true,

  validate(input) {
    const media = mediaList(input);
    if (media.length !== 1 || media[0].type !== 'video') throw userError('A YouTube upload is exactly one video. Nothing was published.');
    const title = titleOf(input);
    if (!String(title).trim()) throw userError('A YouTube video needs a title. Nothing was published.');
    assertText('youtube.title', title);
    assertText('youtube.description', descriptionOf(input));
    if (input.options?.publishAt && input.visibility && input.visibility !== 'private') {
      throw userError('YouTube schedules a release only on a video uploaded as private; it turns public at publishAt. Nothing was published.');
    }
  },

  async publish(ctx, creds, input, stage) {
    const o = input.options || {};
    const privacyStatus = o.publishAt ? 'private' : (input.visibility || 'public');
    const decision = notifyDecision(o.notifySubscribers, privacyStatus);
    const { bytes, contentType } = await fetchBytes(ctx, mediaList(input)[0].url, 'YouTube');
    const tk = await googleToken(ctx, creds, 'youtube');
    const meta = {
      snippet: { title: titleOf(input), description: descriptionOf(input), ...(o.tags ? { tags: o.tags } : {}), ...(o.categoryId ? { categoryId: String(o.categoryId) } : {}), ...(o.language ? { defaultLanguage: o.language } : {}) },
      status: { privacyStatus, ...(o.publishAt ? { publishAt: new Date(o.publishAt).toISOString() } : {}), selfDeclaredMadeForKids: !!o.madeForKids, ...(o.containsSyntheticMedia != null ? { containsSyntheticMedia: !!o.containsSyntheticMedia } : {}) },
    };
    const session = await request(ctx, {
      method: 'POST', url: UPLOAD, platform: 'YouTube',
      query: { uploadType: 'resumable', part: 'snippet,status', notifySubscribers: decision.notify ? 'true' : 'false' },
      json: meta,
      headers: { authorization: `Bearer ${tk}`, 'x-upload-content-length': String(bytes.length), 'x-upload-content-type': contentType.startsWith('video/') ? contentType : 'video/mp4' },
    });
    const location = session.headers.get('location');
    if (!location) throw new PublishError('YouTube did not open an upload session, so nothing was uploaded.', { status: 502, publishedNothing: true, retryable: true, platform: 'YouTube' });
    await stage.markSent();
    const up = await request(ctx, { method: 'PUT', url: location, body: bytes, headers: { authorization: `Bearer ${tk}`, 'content-type': contentType }, platform: 'YouTube', timeoutMs: 15 * 60 * 1000 });
    const id = up.data.id;
    const out = { id, url: `https://www.youtube.com/watch?v=${id}`, status: privacyStatus, notified: decision.notify, notifyNote: notifyNote(decision, privacyStatus) };
    if (o.thumbnailUrl) {
      try {
        const t = await fetchBytes(ctx, o.thumbnailUrl, 'YouTube');
        await request(ctx, { method: 'POST', url: 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set', query: { videoId: id }, body: t.bytes, headers: { authorization: `Bearer ${tk}`, 'content-type': t.contentType }, platform: 'YouTube' });
        out.thumbnail = { ok: true };
      } catch (e) { out.thumbnail = { ok: false, error: `The video is uploaded, but its thumbnail was not set: ${e.message}` }; }
    }
    return out;
  },

  async deletePost(ctx, creds, postId) {
    await yt(ctx, creds, { method: 'DELETE', path: 'videos', query: { id: postId } });
    return { deleted: true, id: String(postId) };
  },

  async metrics(ctx, creds, postId) {
    const d = await yt(ctx, creds, { path: 'videos', query: { part: 'statistics', id: postId } });
    const s = d.items?.[0]?.statistics;
    if (!s) throw new PublishError(`YouTube returned no video ${postId}.`, { status: 404, platform: 'YouTube' });
    return metricsShape('youtube', postId, { views: s.viewCount, likes: s.likeCount, comments: s.commentCount, saves: s.favoriteCount });
  },

  inbox: {
    kinds: ['comment'],
    async list(ctx, creds, { limit = 25 } = {}) {
      let channelId = creds.channelId;
      if (!channelId) channelId = (await yt(ctx, creds, { path: 'channels', query: { part: 'id', mine: 'true' } })).items?.[0]?.id;
      const d = await yt(ctx, creds, { path: 'commentThreads', query: { part: 'snippet', allThreadsRelatedToChannelId: channelId, maxResults: Math.min(100, limit), order: 'time' } });
      return (d.items || []).map((t) => {
        const c = t.snippet.topLevelComment;
        const s = c.snippet;
        return inboxItem('youtube', {
          kind: 'comment', id: c.id, threadId: t.id, postId: t.snippet.videoId, text: s.textOriginal || s.textDisplay, at: s.publishedAt,
          from: { id: s.authorChannelId?.value, name: s.authorDisplayName }, parts: { id: c.id },
          can: { reply: t.snippet.canReply !== false, hide: true, delete: true },
        });
      });
    },
    async reply(ctx, creds, ref, text) {
      assertText('youtube.comment', text, { nothing: 'sent' });
      const { parts } = decodeRef(ref);
      const r = await yt(ctx, creds, { method: 'POST', path: 'comments', query: { part: 'snippet' }, json: { snippet: { parentId: parts.id, textOriginal: text } } });
      return { id: r.id };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      await yt(ctx, creds, { method: 'POST', path: 'comments/setModerationStatus', query: { id: parts.id, moderationStatus: hidden ? 'heldForReview' : 'published' } });
      return { hidden: !!hidden };
    },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      await yt(ctx, creds, { method: 'POST', path: 'comments/setModerationStatus', query: { id: parts.id, moderationStatus: 'rejected' } });
      return { deleted: true };
    },
  },
};
