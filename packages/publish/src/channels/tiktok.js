import { request, pollUntil, mediaList, metricsShape, inboxItem, decodeRef, requireField, userError, PublishError, HttpError } from './_shared.js';
import { assertText } from '../limits.js';

const BASE = 'https://open.tiktokapis.com/v2';
const BIZ = 'https://business-api.tiktok.com/open_api/v1.3';

async function api(ctx, creds, path, json, { query } = {}) {
  const r = await request(ctx, { method: 'POST', url: `${BASE}/${path}`, query, json: json || {}, headers: { authorization: `Bearer ${requireField(creds, 'accessToken', 'tiktok')}` }, platform: 'TikTok', timeoutMs: 60000 });
  const err = r.data?.error;
  if (err && err.code && err.code !== 'ok') throw new HttpError(`TikTok refused the request: ${err.message || err.code}`, { status: 400, body: r.data, platform: 'TikTok', code: err.code });
  return r.data?.data || {};
}

async function biz(ctx, creds, method, path, { query, json } = {}) {
  const tk = creds.businessAccessToken;
  if (!tk || !creds.businessId) throw userError('TikTok comments need a TikTok Business account connection (businessId and businessAccessToken). See https://github.com/hermoso-ai/hermoso/blob/main/packages/publish/docs/bring-your-own-app.md.', { status: 401, connector: 'tiktok' });
  const r = await request(ctx, { method, url: `${BIZ}/${path}`, query, json, headers: { 'access-token': tk }, platform: 'TikTok' });
  if (r.data && r.data.code !== 0 && r.data.code !== undefined) throw new HttpError(`TikTok refused the request: ${r.data.message || r.data.code}`, { status: 400, body: r.data, platform: 'TikTok' });
  return r.data?.data || {};
}

export const TT_PRIVACY = { public: 'PUBLIC_TO_EVERYONE', followers: 'FOLLOWER_OF_CREATOR', friends: 'MUTUAL_FOLLOW_FRIENDS', private: 'SELF_ONLY' };

export default {
  id: 'tiktok',
  label: 'TikTok',
  provider: 'tiktok',
  visibility: { public: 1, private: 1, draft: 1 },
  visibilityWhy: 'TikTok can post publicly, post privately (only you) or send to your drafts, but it has no unlisted post.',
  textCap: 'tiktok.caption',
  requiresMedia: true,

  validate(input) {
    const media = mediaList(input);
    if (!media.length) throw userError('A TikTok post needs a video or photos. Nothing was published.');
    const photo = media.every((m) => m.type === 'image');
    if (!photo && media.length > 1) throw userError('A TikTok post is one video, or 1 to 35 photos. Nothing was published.');
    if (photo) {
      if (media.length > 35) throw userError('A TikTok photo post holds at most 35 photos. Nothing was published.');
      if (input.title) assertText('tiktok.photoTitle', input.title);
      assertText('tiktok.photoDescription', input.text || '');
    } else assertText('tiktok.caption', input.text || '');
  },

  /** What this creator may post right now (privacy options, max duration, interaction settings). */
  async creatorInfo(ctx, creds) {
    return api(ctx, creds, 'post/publish/creator_info/query/');
  },

  async publish(ctx, creds, input, stage) {
    const media = mediaList(input);
    const o = input.options || {};
    const draft = input.visibility === 'draft';
    const photo = media.every((m) => m.type === 'image');
    let privacy = null;
    if (!draft) {
      privacy = o.privacyLevel || TT_PRIVACY[input.visibility || 'public'];
      const info = await api(ctx, creds, 'post/publish/creator_info/query/');
      const allowed = info.privacy_level_options || [];
      if (allowed.length && !allowed.includes(privacy)) {
        throw userError(`TikTok does not allow ${privacy} for this account right now (allowed: ${allowed.join(', ')}). Nothing was published.`);
      }
    }
    const interaction = { disable_comment: !!o.disableComment, disable_duet: !!o.disableDuet, disable_stitch: !!o.disableStitch, brand_content_toggle: !!o.brandedContent, brand_organic_toggle: !!o.yourBrand, is_aigc: !!o.aiGenerated };
    await stage.markSent();
    let init;
    if (photo) {
      init = await api(ctx, creds, 'post/publish/content/init/', {
        post_info: { title: input.title || undefined, description: input.text || '', ...(draft ? {} : { privacy_level: privacy, ...interaction, disable_duet: undefined, disable_stitch: undefined }), auto_add_music: o.autoAddMusic !== false },
        source_info: { source: 'PULL_FROM_URL', photo_images: media.map((m) => m.url), photo_cover_index: Number(o.coverIndex || 0) },
        post_mode: draft ? 'MEDIA_UPLOAD' : 'DIRECT_POST',
        media_type: 'PHOTO',
      });
    } else if (draft) {
      init = await api(ctx, creds, 'post/publish/inbox/video/init/', { source_info: { source: 'PULL_FROM_URL', video_url: media[0].url } });
    } else {
      init = await api(ctx, creds, 'post/publish/video/init/', {
        post_info: { title: input.text || '', privacy_level: privacy, ...interaction, video_cover_timestamp_ms: o.coverTimestampMs },
        source_info: { source: 'PULL_FROM_URL', video_url: media[0].url },
      });
    }
    const publishId = init.publish_id;
    const r = await pollUntil(ctx, {
      read: () => api(ctx, creds, 'post/publish/status/fetch/', { publish_id: publishId }),
      done: (s) => s.status === 'PUBLISH_COMPLETE' || s.status === 'SEND_TO_USER_INBOX',
      fail: (s) => (s.status === 'FAILED' ? new PublishError(`TikTok could not publish it: ${s.fail_reason || 'processing failed'}. Nothing was posted.`, { status: 400, publishedNothing: true, platform: 'TikTok' }) : null),
      waits: [2000, 3000, 5000, 10000],
      budgetMs: 5 * 60 * 1000,
    });
    if (!r.ok) {
      return { id: null, publishId, status: 'processing', url: null, note: 'TikTok accepted the post and is still processing it. Check it in the TikTok app, or read it with the TikTok channel\'s status(ctx, credentials, publishId); do not post it again.' };
    }
    const postId = r.last.publicaly_available_post_id?.[0] || r.last.publicly_available_post_id?.[0] || null;
    return {
      id: postId ? String(postId) : null,
      publishId,
      status: r.last.status === 'SEND_TO_USER_INBOX' ? 'draft' : 'published',
      url: postId && creds.username ? `https://www.tiktok.com/@${creds.username}/${photo ? 'photo' : 'video'}/${postId}` : null,
    };
  },

  async status(ctx, creds, publishId) {
    return api(ctx, creds, 'post/publish/status/fetch/', { publish_id: publishId });
  },

  async deletePost() {
    throw userError('TikTok\'s Content Posting API cannot delete a post. Delete it in the TikTok app.', { code: 'UNSUPPORTED' });
  },

  async metrics(ctx, creds, postId) {
    const d = await api(ctx, creds, 'video/query/', { filters: { video_ids: [String(postId)] } }, { query: { fields: 'id,view_count,like_count,comment_count,share_count' } });
    const v = d.videos?.[0];
    if (!v) throw new HttpError(`TikTok returned no video ${postId} for this account.`, { status: 404, platform: 'TikTok' });
    return metricsShape('tiktok', postId, { views: v.view_count, likes: v.like_count, comments: v.comment_count, shares: v.share_count });
  },

  inbox: {
    kinds: ['comment'],
    async list(ctx, creds, { limit = 25 } = {}) {
      const vids = await biz(ctx, creds, 'GET', 'business/video/list/', { query: { business_id: creds.businessId, fields: JSON.stringify(['item_id']), max_count: 10 } });
      const items = [];
      for (const v of vids.videos || []) {
        const d = await biz(ctx, creds, 'GET', 'business/comment/list/', { query: { business_id: creds.businessId, video_id: v.item_id, max_count: Math.min(30, limit) } });
        for (const c of d.comments || []) {
          if (c.owner) continue;
          items.push(inboxItem('tiktok', {
            kind: 'comment', id: c.comment_id, postId: v.item_id, text: c.text, at: c.create_time ? Number(c.create_time) * 1000 : null,
            hidden: c.status === 'HIDDEN', from: { id: c.user_id, handle: c.username, name: c.display_name },
            parts: { id: c.comment_id, video: v.item_id }, can: { reply: true, hide: true, delete: true },
          }));
        }
      }
      return items;
    },
    async reply(ctx, creds, ref, text) {
      const { parts } = decodeRef(ref);
      const d = await biz(ctx, creds, 'POST', 'business/comment/reply/create/', { json: { business_id: creds.businessId, video_id: parts.video, comment_id: parts.id, text } });
      return { id: d.comment_id || null };
    },
    async hide(ctx, creds, ref, hidden = true) {
      const { parts } = decodeRef(ref);
      await biz(ctx, creds, 'POST', 'business/comment/hide/', { json: { business_id: creds.businessId, video_id: parts.video, comment_id: parts.id, action: hidden ? 'HIDE' : 'UNHIDE' } });
      return { hidden: !!hidden };
    },
    async delete(ctx, creds, ref) {
      const { parts } = decodeRef(ref);
      await biz(ctx, creds, 'POST', 'business/comment/delete/', { json: { business_id: creds.businessId, comment_id: parts.id } });
      return { deleted: true };
    },
  },
};
