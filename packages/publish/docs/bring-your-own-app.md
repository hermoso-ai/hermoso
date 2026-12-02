# Bring your own app: credentials per channel

Every channel in `@hermoso/publish` runs against **your own developer app** on that platform. Credentials are read
through core's `credentialStore` (`get(accountId, provider)`), so store them once per account:

```js
await credentialStore.set('my-account', 'instagram', { igUserId: '1784…', accessToken: 'IGAA…' });
```

From a shell (the CLI, or `docker compose exec hermoso node packages/mcp/bin/hermoso.js …` for the server), the same
store is filled with `hermoso-mcp connect <provider> '<json>'`. A call that names no account uses `HERMOSO_ACCOUNT`, else
the account `default`, which is also where `hermoso-mcp connect` stores credentials unless you pass `--account`.

```sh
hermoso-mcp connect instagram '{"igUserId":"1784…","accessToken":"IGAA…"}'
hermoso-mcp connect             # list what is stored
```

> **Skip the approvals.** Hosted Hermoso (https://hermoso.ai) already has approved apps on these platforms. If you
> would rather not create apps and wait for reviews, connect your accounts there in one click and drive the same
> features through the Hermoso API, MCP server or CLI.

## Several accounts on one channel

Any credential can hold several accounts. Shared fields sit at the top level and each account overrides them:

```js
{ appSecret: '…', accounts: [ { id: '1011', label: 'Shop', pageId: '1011', pageAccessToken: '…' },
                              { id: '2022', label: 'Blog', pageId: '2022', pageAccessToken: '…' } ] }
```

Pass `accountRef` (the `id` or `label`) when publishing or scheduling. With more than one account and no
`accountRef`, the call is refused rather than posting to whichever account came first.

## Tokens

This package uses the token it is given. It refreshes Google tokens itself when the credential carries
`refreshToken`, `clientId` and `clientSecret`; for other platforms, refresh long-lived tokens in your host (or a
core credential adapter) before they expire.

---

## Facebook Page (`facebook`) and Messenger (`messenger`)

1. Create a Meta app (type **Business**) at developers.facebook.com and add **Facebook Login for Business**.
2. Permissions: `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_read_user_content`,
   `pages_manage_engagement`, `read_insights`; for Messenger add `pages_messaging`.
3. Exchange the user token for a long-lived **Page access token**.
4. Using the app with Pages you do not manage yourself needs **Advanced Access** through Meta App Review.

```js
{ pageId: '1011…', pageAccessToken: 'EAAG…', graphVersion: 'v27.0' /* optional */ }
```

Webhooks (comment-to-DM automations): subscribe the app to the Page's `feed` and `messages` fields; verify deliveries
with `verifyMetaSignature(rawBody, header, appSecret)` and parse them with `parseMetaWebhook()`.

## Instagram (`instagram`)

Either login works:

- **Instagram API with Instagram Login**: permissions `instagram_business_basic`,
  `instagram_business_content_publish`, `instagram_business_manage_comments`, `instagram_business_manage_messages`,
  `instagram_business_manage_insights`. Set `graphHost: 'graph.instagram.com'`.
- **Facebook Login** (account linked to a Page): `instagram_basic`, `instagram_content_publish`,
  `instagram_manage_comments`, `instagram_manage_messages`, `instagram_manage_insights`, plus the Page permissions
  above. Add `pageId` so DMs go through the Page.

```js
{ igUserId: '1784…', accessToken: '…', graphHost: 'graph.instagram.com', pageId: '1011…' /* Facebook Login only */ }
```

Media URLs must be publicly reachable: Instagram downloads them itself.

## Threads (`threads`)

Create a Meta app with the **Threads API** use case. Permissions: `threads_basic`, `threads_content_publish`,
`threads_manage_replies`, `threads_read_replies`, `threads_manage_insights`.

```js
{ userId: '…', accessToken: 'THAA…' }
```

## X (`x`)

Create a project and app at developer.x.com with **OAuth 2.0** (user context). Scopes: `tweet.read`, `tweet.write`,
`users.read`, `media.write`, `dm.read`, `dm.write`, `offline.access`. X API access is billed by X per request on your
developer account.

```js
{ accessToken: '…', userId: '1234…' /* needed for mentions and DMs */ }
```

Posts over 280 characters need X Premium on the posting account; X answers for that itself.

## LinkedIn (`linkedin`)

Create an app at linkedin.com/developers.

- Personal profile: product **Share on LinkedIn** (`w_member_social`). `author` is `urn:li:person:…`.
- Company Page: product **Community Management API** (`w_organization_social`, `r_organization_social`,
  `rw_organization_admin` for statistics). `author` is `urn:li:organization:…`. This product needs LinkedIn's review.

```js
{ accessToken: '…', author: 'urn:li:organization:123', version: '202607' /* optional LinkedIn-Version */ }
```

## TikTok (`tiktok`)

1. Create an app at developers.tiktok.com and add **Content Posting API** with Direct Post; scopes `user.info.basic`,
   `video.publish`, `video.upload`, `video.list`.
2. Media is pulled from a URL, so verify the domain (or URL prefix) your media is served from in the app settings.
3. Until TikTok audits the app, direct posts are limited to private (`SELF_ONLY`) visibility; drafts always work.
4. Comments (inbox) use the **TikTok API for Business** with a Business account: add `businessId` and
   `businessAccessToken`.

```js
{ accessToken: 'act.…', username: 'yourhandle', businessId: '…', businessAccessToken: '…' }
```

## YouTube (`youtube`)

Create a Google Cloud project, enable **YouTube Data API v3**, and create an OAuth client. Scopes:
`https://www.googleapis.com/auth/youtube.upload` and `https://www.googleapis.com/auth/youtube.force-ssl`.
Videos uploaded through an unverified project are locked to private until the project passes Google's audit.

```js
{ refreshToken: '1//…', clientId: '….apps.googleusercontent.com', clientSecret: '…', channelId: 'UC…' }
```

Subscriber notifications follow privacy: a public upload notifies, unlisted and private do not, and an explicit
`options.notifySubscribers` always wins.

## Pinterest (`pinterest`)

Create an app at developers.pinterest.com. Scopes: `boards:read`, `pins:read`, `pins:write`, `user_accounts:read`.
With **Trial** access, Pins are created in a sandbox and are visible only to you; request **Standard** access for
public Pins.

```js
{ accessToken: 'pina_…', boardId: '…' /* default board */, sandbox: false }
```

## Bluesky (`bluesky`)

No app needed. Create an **app password** in Bluesky settings.

```js
{ identifier: 'you.bsky.social', appPassword: 'xxxx-xxxx-xxxx-xxxx', pds: 'https://bsky.social' /* optional */ }
```

## Reddit (`reddit`)

Create an app at reddit.com/prefs/apps (type **web app** or **script**). Scopes: `identity`, `submit`, `read`,
`privatemessages`, `edit`. Reddit requires a descriptive User-Agent and its Data API terms apply.

```js
{ accessToken: '…', userAgent: 'web:my-scheduler:1.0 (by /u/yourname)' }
```

## Google Business Profile (`google_business`)

Request **Business Profile API** access for your Google Cloud project (Google reviews each request and lists its
prerequisites), then enable the APIs and use the `https://www.googleapis.com/auth/business.manage` scope.

```js
{ refreshToken: '…', clientId: '…', clientSecret: '…', accountId: 'accounts/123', locationId: 'locations/456' }
```

## Telegram (`telegram`)

Create a bot with **@BotFather** and add it as an admin of the channel or group it posts to.

```js
{ botToken: '123456:ABC…', chatId: '@yourchannel', webhook: false /* true when you deliver updates by webhook */ }
```

## Discord (`discord`) and Slack (`slack`)

Create an incoming webhook for the channel (Discord: channel settings, Integrations; Slack: an app with Incoming
Webhooks).

```js
{ webhookUrl: 'https://discord.com/api/webhooks/…' }
```

## WordPress (`wordpress`)

Create an **application password** for a user who can publish (Users, Profile, Application Passwords).

```js
{ siteUrl: 'https://blog.example.com', username: 'editor', appPassword: 'abcd efgh …' }
```

## WhatsApp (`whatsapp`)

1. Add the **WhatsApp** product to a Meta app, connect a WhatsApp Business Account and a phone number.
2. Create a system user token with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. Subscribe the app to the account's `messages` webhook and pass deliveries to
   `ingestWebhook({ channel: 'whatsapp', body })`; WhatsApp has no API to read past messages.
4. Broadcasts must use **approved message templates**, and replies outside a 24-hour conversation must be templates.

```js
{ phoneNumberId: '…', accessToken: 'EAAG…', wabaId: '…' }
```

## LINE (`line`)

Create a **Messaging API** channel in the LINE Developers console. Issue a long-lived channel access token, note the
channel secret, and set your webhook URL. Verify deliveries with `verifyLineSignature(rawBody, header, secret)` and
pass them to `ingestWebhook({ channel: 'line', body })`.

```js
{ channelAccessToken: '…', channelSecret: '…' }
```
