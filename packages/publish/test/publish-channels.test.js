import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publish, deletePost, validatePost } from '../src/publish.js';
import { linkFacets } from '../src/channels/bluesky.js';
import { notifyDecision } from '../src/channels/youtube.js';
import { testCtx, bytesRoute, recordingHooks } from './helpers/mock.js';

const IG = { instagram: { igUserId: 'ig1', accessToken: 'T' } };
const G = 'https://graph.facebook.com/v27.0';

test('Instagram carousel: one container per item, waits on the SAME container ids, publishes once', async () => {
  let created = 0;
  const reads = {};
  const { ctx, fetch } = await testCtx({
    creds: IG,
    routes: [
      { method: 'POST', match: `${G}/ig1/media_publish`, reply: { json: { id: 'm900' } } },
      { method: 'POST', match: `${G}/ig1/media`, reply: () => ({ json: { id: `c${++created}` } }) },
      { method: 'GET', match: /\/c\d+\?/, reply: (c) => { const id = c.url.match(/\/(c\d+)\?/)[1]; reads[id] = (reads[id] || 0) + 1; return { json: { status_code: reads[id] < 3 ? 'IN_PROGRESS' : 'FINISHED' } }; } },
      { method: 'GET', match: `${G}/m900?`, reply: { json: { permalink: 'https://instagram.com/p/x' } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'instagram', text: 'hi', media: ['https://cdn.example/1.jpg', 'https://cdn.example/2.mp4'] });
  assert.equal(r.id, 'm900');
  assert.equal(r.url, 'https://instagram.com/p/x');
  assert.equal(created, 3);
  assert.deepEqual(Object.keys(reads).sort(), ['c1', 'c2', 'c3']);
  assert.equal(fetch.count('media_publish'), 1);
  const parent = fetch.calls.find((c) => c.method === 'POST' && c.body.media_type === 'CAROUSEL');
  assert.equal(parent.body.children, 'c1,c2');
  const child2 = fetch.calls.find((c) => c.body?.video_url);
  assert.equal(child2.body.media_type, 'VIDEO');
  assert.equal(child2.body.is_carousel_item, 'true');
});

test('Instagram: a container that never finishes posts nothing and never calls media_publish', async () => {
  const { ctx, fetch } = await testCtx({
    creds: IG,
    routes: [
      { method: 'POST', match: `${G}/ig1/media`, reply: { json: { id: 'c1' } } },
      { method: 'GET', match: '/c1?', reply: { json: { status_code: 'IN_PROGRESS' } } },
    ],
  });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'instagram', media: ['https://cdn.example/v.mp4'] }),
    (e) => e.outcome === 'failed' && e.status === 504 && /nothing was posted/i.test(e.message));
  assert.equal(fetch.count('media_publish'), 0);
  assert.equal(fetch.count((c) => c.method === 'POST'), 1, 'never created a second container');
});

test('Instagram: a processing ERROR is a clean failure', async () => {
  const { ctx } = await testCtx({
    creds: IG,
    routes: [
      { method: 'POST', match: `${G}/ig1/media`, reply: { json: { id: 'c1' } } },
      { method: 'GET', match: '/c1?', reply: { json: { status_code: 'ERROR' } } },
    ],
  });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'instagram', media: ['https://cdn.example/1.jpg'] }), (e) => e.outcome === 'failed' && /Nothing was posted/.test(e.message));
});

test('Instagram: a 500 on the container step is reported as nothing posted', async () => {
  const { ctx } = await testCtx({ creds: IG, routes: [{ method: 'POST', match: `${G}/ig1/media`, reply: { status: 500, json: { error: { message: 'oops' } } } }] });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'instagram', media: ['https://cdn.example/1.jpg'] }), (e) => e.outcome === 'failed' && /before the step that publishes it/.test(e.message));
});

test('Instagram: a timeout on media_publish is unknown, and a retry does not publish again', async () => {
  const { ctx, fetch } = await testCtx({
    creds: IG,
    routes: [
      { method: 'POST', match: `${G}/ig1/media_publish`, reply: { timeout: true } },
      { method: 'POST', match: `${G}/ig1/media`, reply: { json: { id: 'c1' } } },
      { method: 'GET', match: '/c1?', reply: { json: { status_code: 'FINISHED' } } },
    ],
  });
  const input = { accountId: 'a', channel: 'instagram', media: ['https://cdn.example/1.jpg'], text: 'x' };
  await assert.rejects(publish(ctx, input), (e) => e.outcome === 'unknown' && /may well be live/.test(e.message));
  await assert.rejects(publish(ctx, input), (e) => e.code === 'UNRESOLVED');
  assert.equal(fetch.count('media_publish'), 1);
});

test('Instagram refuses a caption over 2200 characters before any request, and never truncates', async () => {
  const { ctx, fetch } = await testCtx({ creds: IG });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'instagram', text: 'a'.repeat(2300), media: ['https://cdn.example/1.jpg'] }), /Shorten it by 100 characters/);
  assert.equal(fetch.calls.length, 0);
});

test('visibility a platform cannot do is refused with the reason', () => {
  assert.throws(() => validatePost('instagram', { visibility: 'private', media: ['https://cdn.example/1.jpg'] }), /no unlisted, private or draft/);
  assert.throws(() => validatePost('youtube', { visibility: 'draft', title: 't', media: ['https://cdn.example/v.mp4'] }), /cannot create a Studio draft/);
});

test('Facebook multi-photo: unpublished uploads then one feed post; a failed first comment does not fail the post', async () => {
  let n = 0;
  const { ctx, fetch } = await testCtx({
    creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' } },
    routes: [
      { method: 'POST', match: `${G}/p1/photos`, reply: () => ({ json: { id: `ph${++n}` } }) },
      { method: 'POST', match: `${G}/p1/feed`, reply: { json: { id: 'p1_77' } } },
      { method: 'POST', match: `${G}/p1_77/comments`, reply: { status: 400, json: { error: { message: 'nope' } } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'facebook', text: 'hi', media: ['https://c/1.jpg', 'https://c/2.jpg'], firstComment: 'link in bio' });
  assert.equal(r.id, 'p1_77');
  assert.equal(r.firstComment.ok, false);
  const feed = fetch.calls.find((c) => c.url.includes('/feed'));
  assert.equal(feed.body['attached_media[1]'], JSON.stringify({ media_fbid: 'ph2' }));
  assert.ok(fetch.calls.filter((c) => c.url.includes('/photos')).every((c) => c.body.published === 'false'));
});

test('Facebook draft is an unpublished Page post', async () => {
  const { ctx, fetch } = await testCtx({ creds: { facebook: { pageId: 'p1', pageAccessToken: 'PT' } }, routes: [{ method: 'POST', match: '/p1/feed', reply: { json: { id: 'p1_1' } } }] });
  const r = await publish(ctx, { accountId: 'a', channel: 'facebook', text: 'later', visibility: 'draft' });
  assert.equal(r.status, 'draft');
  assert.equal(fetch.calls[0].body.published, 'false');
});

test('multi-account channel: ambiguous account is refused; a named one is used', async () => {
  const creds = { facebook: { accounts: [{ id: 'p1', label: 'Shop', pageAccessToken: 'A' }, { id: 'p2', label: 'Blog', pageAccessToken: 'B', pageId: 'p2' }] } };
  creds.facebook.accounts[0].pageId = 'p1';
  const { ctx, fetch } = await testCtx({ creds, routes: [{ method: 'POST', match: '/p2/feed', reply: { json: { id: 'p2_1' } } }] });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'facebook', text: 'x' }), (e) => e.code === 'ACCOUNT_AMBIGUOUS' && /Shop, Blog/.test(e.message));
  const r = await publish(ctx, { accountId: 'a', channel: 'facebook', text: 'x', accountRef: 'Blog' });
  assert.equal(r.id, 'p2_1');
  assert.match(fetch.calls[0].url, /access_token=B/);
});

test('not connected: a plain refusal naming the channel', async () => {
  const { ctx } = await testCtx();
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'threads', text: 'x' }), (e) => e.status === 401 && /threads is not connected/.test(e.message));
});

test('X: a video uploads in chunks and waits on the same media id before the post', async () => {
  let status = 0;
  const { ctx, fetch } = await testCtx({
    creds: { x: { accessToken: 'XT', userId: 'u1' } },
    routes: [
      bytesRoute('cdn.example/clip.mp4', 'video/mp4'),
      { method: 'POST', match: 'media/upload/initialize', reply: { json: { data: { id: 'M1' } } } },
      { method: 'POST', match: 'media/upload/M1/append', reply: { status: 204 } },
      { method: 'POST', match: 'media/upload/M1/finalize', reply: { json: { data: { id: 'M1', processing_info: { state: 'pending' } } } } },
      { method: 'GET', match: 'command=STATUS', reply: () => ({ json: { data: { processing_info: { state: ++status < 2 ? 'in_progress' : 'succeeded' } } } }) },
      { method: 'POST', match: 'api.x.com/2/tweets', reply: { json: { data: { id: '555' } } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'x', text: 'watch', media: ['https://cdn.example/clip.mp4'] });
  assert.equal(r.url, 'https://x.com/i/web/status/555');
  assert.ok(fetch.calls.filter((c) => c.url.includes('command=STATUS')).every((c) => c.url.includes('media_id=M1')));
  assert.deepEqual(fetch.calls.at(-1).body.media.media_ids, ['M1']);
  assert.equal(fetch.calls.at(-1).headers.authorization, 'Bearer XT');
});

test('X: a 25,001-character post is refused with no request', async () => {
  const { ctx, fetch } = await testCtx({ creds: { x: { accessToken: 'XT' } } });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'x', text: 'a'.repeat(25001) }), /X allows 25000/);
  assert.equal(fetch.calls.length, 0);
});

test('LinkedIn: id from x-restli-id; 3,001 characters refused, never cut', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { linkedin: { accessToken: 'LT', author: 'urn:li:organization:9' } },
    routes: [{ method: 'POST', match: 'api.linkedin.com/rest/posts', reply: { status: 201, text: '', headers: { 'x-restli-id': 'urn:li:share:1' } } }],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'linkedin', text: 'Hello' });
  assert.equal(r.id, 'urn:li:share:1');
  assert.equal(fetch.calls[0].headers['linkedin-version'], '202607');
  assert.equal(fetch.calls[0].body.commentary, 'Hello');
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'linkedin', text: 'b'.repeat(3001) }), /3001 characters/);
  assert.equal(fetch.calls.length, 1);
});

test('YouTube notify: public announces, unlisted stays quiet, an explicit choice always wins', () => {
  assert.deepEqual(notifyDecision(undefined, 'public'), { notify: true, derived: true });
  assert.deepEqual(notifyDecision(undefined, 'unlisted'), { notify: false, derived: true });
  assert.deepEqual(notifyDecision(false, 'public'), { notify: false, derived: false });
  assert.deepEqual(notifyDecision(true, 'private'), { notify: true, derived: false });
});

test('YouTube upload sends notifySubscribers explicitly and marks the stage before the bytes', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { youtube: { accessToken: 'YT' } },
    routes: [
      bytesRoute('cdn.example/v.mp4', 'video/mp4'),
      { method: 'POST', match: 'upload/youtube/v3/videos', reply: { status: 200, text: '', headers: { location: 'https://upload.example/session1' } } },
      { method: 'PUT', match: 'upload.example/session1', reply: { json: { id: 'vid1' } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'youtube', title: 'My video', text: 'desc', visibility: 'unlisted', media: ['https://cdn.example/v.mp4'] });
  assert.equal(r.url, 'https://www.youtube.com/watch?v=vid1');
  assert.equal(r.notified, false);
  assert.match(fetch.calls[1].url, /notifySubscribers=false/);
  assert.equal(fetch.calls[1].body.snippet.description, 'desc');
  assert.equal(fetch.calls[1].body.status.privacyStatus, 'unlisted');
});

test('YouTube: publishAt requires a private upload', () => {
  assert.throws(() => validatePost('youtube', { title: 't', visibility: 'public', options: { publishAt: '2027-01-01T00:00:00Z' }, media: ['https://c/v.mp4'] }), /uploaded as private/);
});

test('TikTok: a privacy level the creator cannot use is refused before anything is posted', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { tiktok: { accessToken: 'TT' } },
    routes: [{ method: 'POST', match: 'creator_info/query', reply: { json: { data: { privacy_level_options: ['SELF_ONLY'] }, error: { code: 'ok' } } } }],
  });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'tiktok', text: 'x', media: ['https://c/v.mp4'] }), (e) => e.outcome === 'failed' && /SELF_ONLY/.test(e.message));
  assert.equal(fetch.count('video/init'), 0);
});

test('TikTok: polls the same publish id; FAILED means nothing was posted', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { tiktok: { accessToken: 'TT' } },
    routes: [
      { method: 'POST', match: 'creator_info/query', reply: { json: { data: { privacy_level_options: ['PUBLIC_TO_EVERYONE'] }, error: { code: 'ok' } } } },
      { method: 'POST', match: 'video/init', reply: { json: { data: { publish_id: 'pub1' }, error: { code: 'ok' } } } },
      { method: 'POST', match: 'status/fetch', reply: (c, n) => ({ json: { data: { status: n < 2 ? 'PROCESSING_DOWNLOAD' : 'FAILED', fail_reason: 'file_format_check_failed' }, error: { code: 'ok' } } }) },
    ],
  });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'tiktok', text: 'x', media: ['https://c/v.mp4'] }), (e) => e.outcome === 'failed' && /file_format_check_failed/.test(e.message));
  assert.ok(fetch.calls.filter((c) => c.url.includes('status/fetch')).every((c) => c.body.publish_id === 'pub1'));
  assert.equal(fetch.count('video/init'), 1);
});

test('TikTok: still processing after the wait is reported as accepted, not failed', async () => {
  const { ctx } = await testCtx({
    creds: { tiktok: { accessToken: 'TT' } },
    routes: [
      { method: 'POST', match: 'creator_info/query', reply: { json: { data: { privacy_level_options: ['PUBLIC_TO_EVERYONE'] }, error: { code: 'ok' } } } },
      { method: 'POST', match: 'video/init', reply: { json: { data: { publish_id: 'pub1' }, error: { code: 'ok' } } } },
      { method: 'POST', match: 'status/fetch', reply: { json: { data: { status: 'PROCESSING_UPLOAD' }, error: { code: 'ok' } } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'tiktok', text: 'x', media: ['https://c/v.mp4'] });
  assert.equal(r.status, 'processing');
  assert.equal(r.publishId, 'pub1');
});

test('Threads: text post through a container and threads_publish', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { threads: { userId: 'th1', accessToken: 'TH' } },
    routes: [
      { method: 'POST', match: 'th1/threads_publish', reply: { json: { id: 'post1' } } },
      { method: 'POST', match: 'th1/threads', reply: { json: { id: 'tc1' } } },
      { method: 'GET', match: 'tc1?', reply: { json: { status: 'FINISHED' } } },
      { method: 'GET', match: 'post1?', reply: { json: { permalink: 'https://threads.net/p/1' } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'threads', text: 'short' });
  assert.equal(r.url, 'https://threads.net/p/1');
  assert.equal(fetch.calls[0].body.media_type, 'TEXT');
});

test('Threads: over 500 characters is refused with the long-text way out', () => {
  assert.throws(() => validatePost('threads', { text: 'a'.repeat(600) }), /longText/);
});

test('Bluesky: link facets use UTF-8 byte offsets', () => {
  const [f] = linkFacets('café https://ex.com/a.');
  assert.equal(f.index.byteStart, 6);
  assert.equal(f.features[0].uri, 'https://ex.com/a');
});

test('Bluesky: session, record, URL', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { bluesky: { identifier: 'me.bsky.social', appPassword: 'pw', pds: 'https://pds.test' } },
    routes: [
      { method: 'POST', match: 'createSession', reply: { json: { did: 'did:plc:me', handle: 'me.bsky.social', accessJwt: 'J' } } },
      { method: 'POST', match: 'createRecord', reply: { json: { uri: 'at://did:plc:me/app.bsky.feed.post/3abc', cid: 'c' } } },
    ],
  });
  const r = await publish(ctx, { accountId: 'bsky-acct', channel: 'bluesky', text: 'hi https://ex.com' });
  assert.equal(r.url, 'https://bsky.app/profile/me.bsky.social/post/3abc');
  assert.equal(fetch.calls[1].body.record.facets.length, 1);
});

test('Telegram: the bot token never appears in an error', async () => {
  const { ctx } = await testCtx({
    creds: { telegram: { botToken: '123456:SECRETSECRETSECRETSECRETSECRET12', chatId: '@chan' } },
    routes: [{ method: 'POST', match: 'api.telegram.org', reply: { status: 403, json: { ok: false, error_code: 403, description: 'Forbidden: bot is not a member' } } }],
  });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'telegram', text: 'hi' }), (e) => !e.message.includes('SECRET') && /not a member/.test(e.message));
});

test('Telegram album and caption limit', async () => {
  assert.throws(() => validatePost('telegram', { text: 'a'.repeat(1100), media: ['https://c/1.jpg'] }), /1024/);
  const { ctx, fetch } = await testCtx({
    creds: { telegram: { botToken: '1:x', chatId: '-1001234' } },
    routes: [{ method: 'POST', match: 'sendMediaGroup', reply: { json: { ok: true, result: [{ message_id: 5, chat: { id: -1001234 } }, { message_id: 6, chat: { id: -1001234 } }] } } }],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'telegram', text: 'two', media: ['https://c/1.jpg', 'https://c/2.jpg'] });
  assert.equal(r.url, 'https://t.me/c/1234/5');
  assert.equal(fetch.calls[0].body.media[0].caption, 'two');
  assert.equal(fetch.calls[0].body.media[1].caption, undefined);
});

test('Pinterest needs a board, and posts an image Pin', async () => {
  const { ctx, fetch } = await testCtx({ creds: { pinterest: { accessToken: 'PT' } }, routes: [{ method: 'POST', match: 'v5/pins', reply: { json: { id: '99' } } }] });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'pinterest', media: ['https://c/1.jpg'] }), /needs a board/);
  const r = await publish(ctx, { accountId: 'a', channel: 'pinterest', title: 'T', text: 'D', media: ['https://c/1.jpg'], link: 'https://shop.example', options: { boardId: 'b1' } });
  assert.equal(r.url, 'https://www.pinterest.com/pin/99/');
  assert.equal(fetch.calls[0].body.media_source.source_type, 'image_url');
});

test('Reddit: an HTTP 200 with json.errors is a refusal, not a success', async () => {
  const { ctx } = await testCtx({
    creds: { reddit: { accessToken: 'R', userAgent: 'test-agent/1.0' } },
    routes: [{ method: 'POST', match: 'api/submit', reply: { json: { json: { errors: [['SUBREDDIT_NOEXIST', 'that subreddit does not exist', 'sr']] } } } }],
  });
  await assert.rejects(publish(ctx, { accountId: 'a', channel: 'reddit', title: 'T', text: 'body', options: { subreddit: 'nope' } }), (e) => e.outcome === 'failed' && /SUBREDDIT_NOEXIST/.test(e.message));
});

test('Google Business Profile post and call to action', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { google_business: { accessToken: 'G', accountId: '1', locationId: '2' } },
    routes: [{ method: 'POST', match: 'accounts/1/locations/2/localPosts', reply: { json: { name: 'accounts/1/locations/2/localPosts/9', searchUrl: 'https://g.page/x' } } }],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'gbp', text: 'Open late Friday', link: 'https://shop.example' });
  assert.equal(r.id, 'accounts/1/locations/2/localPosts/9');
  assert.deepEqual(fetch.calls[0].body.callToAction, { actionType: 'LEARN_MORE', url: 'https://shop.example' });
});

test('WordPress draft with basic auth', async () => {
  const { ctx, fetch } = await testCtx({
    creds: { wordpress: { siteUrl: 'https://blog.example', username: 'u', appPassword: 'p p' } },
    routes: [{ method: 'POST', match: 'blog.example/wp-json/wp/v2/posts', reply: { json: { id: 7, link: 'https://blog.example/?p=7', status: 'draft' } } }],
  });
  const r = await publish(ctx, { accountId: 'a', channel: 'wordpress', title: 'T', text: '<p>x</p>', visibility: 'draft' });
  assert.equal(r.status, 'draft');
  assert.match(fetch.calls[0].headers.authorization, /^Basic /);
});

test('Discord webhook waits for the message id', async () => {
  const { ctx, fetch } = await testCtx({ creds: { discord: { webhookUrl: 'https://discord.com/api/webhooks/1/abc' } }, routes: [{ method: 'POST', match: 'discord.com/api/webhooks', reply: { json: { id: '111' } } }] });
  const r = await publish(ctx, { accountId: 'a', channel: 'discord', text: 'hello' });
  assert.equal(r.id, '111');
  assert.match(fetch.calls[0].url, /wait=true/);
});

test('hooks: an abuse refusal stops the publish; a billing hold is released on a clean failure and settled on success', async () => {
  const blocked = recordingHooks({ abuse: () => ({ allow: false, reason: 'Paused for review.' }) });
  const t1 = await testCtx({ hooks: blocked, creds: { x: { accessToken: 'X' } } });
  await assert.rejects(publish(t1.ctx, { accountId: 'a', channel: 'x', text: 'hi' }), /Paused for review/);
  assert.equal(t1.fetch.calls.length, 0);

  const t2 = await testCtx({ creds: { x: { accessToken: 'X' } }, routes: [{ method: 'POST', match: '/2/tweets', reply: { status: 403, json: { detail: 'duplicate content' } } }] });
  await assert.rejects(publish(t2.ctx, { accountId: 'a', channel: 'x', text: 'hi' }));
  assert.ok(t2.hooks.events.some((e) => e[0] === 'release'));

  const t3 = await testCtx({ creds: { x: { accessToken: 'X' } }, routes: [{ method: 'POST', match: '/2/tweets', reply: { json: { data: { id: '1' } } } }] });
  await publish(t3.ctx, { accountId: 'a', channel: 'x', text: 'hi' });
  assert.ok(t3.hooks.events.some((e) => e[0] === 'settle'));
  assert.ok(t3.hooks.events.some((e) => e[0] === 'audit' && e[1].type === 'publish'));
});

test('deleting a post needs confirm: true', async () => {
  const { ctx, fetch } = await testCtx({ creds: { x: { accessToken: 'X' } }, routes: [{ method: 'DELETE', match: '/2/tweets/9', reply: { json: { data: { deleted: true } } } }] });
  await assert.rejects(deletePost(ctx, { accountId: 'a', channel: 'x', postId: '9' }), (e) => e.code === 'CONFIRM_REQUIRED');
  assert.equal(fetch.calls.length, 0);
  const r = await deletePost(ctx, { accountId: 'a', channel: 'x', postId: '9', confirm: true });
  assert.equal(r.deleted, true);
});
