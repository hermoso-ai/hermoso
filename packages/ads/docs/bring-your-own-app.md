# Bring your own developer app

`@hermoso/ads` talks to each ad platform with **your** credentials. Each section below says which developer app
to create, which scopes to request, what review the platform requires, and which credential fields (and
environment variables, for the MCP server) to set.

> **Or use hosted Hermoso.** Getting a developer app approved takes weeks to months on several of these platforms.
> [Hosted Hermoso](https://hermoso.ai) connects with one click where supported, and you use the same tools over the
> hosted MCP at `https://app.hermoso.ai/mcp`, plus AI ad creative and research.
> ChatGPT Ads, Apple Ads, AppLovin, Outbrain, Taboola and The Trade Desk issue credentials per advertiser,
> so you connect those with your own credentials on hosted Hermoso too. Each section below says which applies.

Credentials are read through `@hermoso/core`'s `credentialStore` (`get(account, provider)`), keyed by the
**provider** shown below. Store them once:

```js
import { connectors } from '@hermoso/core';
await connectors.credentialStore.set('default', 'google_ads', { clientId, clientSecret, refreshToken, developerToken });
```

or pass any store (`memoryCredentialStore`, `envCredentialStore`) to `createAds({ credentials })`. Access tokens
that expire are refreshed automatically when a refresh token (and the app's client id/secret) is stored, and the
refreshed token is written back to the store.

## Platforms

- [Meta Ads](#meta) (`meta`)
- [Google Ads](#google-ads) (`google_ads`)
- [Microsoft Advertising](#microsoft-ads) (`microsoft_ads`)
- [LinkedIn Ads](#linkedin-ads) (`linkedin_ads`)
- [TikTok Ads](#tiktok-ads) (`tiktok_ads`)
- [Reddit Ads](#reddit-ads) (`reddit_ads`)
- [Pinterest Ads](#pinterest-ads) (`pinterest_ads`)
- [Snapchat Ads](#snapchat-ads) (`snapchat_ads`)
- [X Ads](#x-ads) (`x_ads`)
- [ChatGPT Ads](#openai-ads) (`openai_ads`)
- [Apple Ads](#apple-ads) (`apple_ads`)
- [Amazon Ads](#amazon-ads) (`amazon_ads`)
- [AppLovin](#applovin-ads) (`applovin_ads`)
- [Outbrain](#outbrain-ads) (`outbrain_ads`)
- [Taboola](#taboola-ads) (`taboola_ads`)
- [The Trade Desk](#trade-desk) (`trade_desk`)

<a id="meta"></a>
## Meta Ads

- **Platform id:** `meta` · **credential provider:** `meta` · **money on the wire:** minor units (cents) (you always pass plain amounts)
- **Developer app:** A Meta app (type Business) at developers.facebook.com with the Marketing API product added.
- **Scopes:** `ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_manage_ads`, `pages_read_engagement`
- **Review / access:** Standard access works for ad accounts you (or your app's roles) own. Managing other people's accounts needs Advanced Access for ads_management and ads_read through App Review, plus Business Verification.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://developers.facebook.com/docs/marketing-apis

| Field | Env var | Required | Notes |
|---|---|---|---|
| `accessToken` | `META_ACCESS_TOKEN` | yes | User or system-user access token with ads_management + ads_read. |
| `appId` | `META_APP_ID` |  | Optional: your app id, to renew long-lived tokens. |
| `appSecret` | `META_APP_SECRET` |  | Optional: your app secret, to renew long-lived tokens. |
| `graphVersion` | `META_GRAPH_VERSION` |  | Optional Graph API version (default v27.0). |

- Budgets are plain amounts; they are converted to the account currency's minor unit (zero-decimal currencies like JPY are sent as-is).
- special_ad_categories is always sent (empty when none). A special category also needs specialAdCountries.
- Advantage+ creative enhancements are opted out by default; pass creativeFeatures to opt in.
- Deletes do not cascade on Meta, so deleteObject removes ads, then ad sets, then the campaign.

<a id="google-ads"></a>
## Google Ads

- **Platform id:** `google_ads` · **credential provider:** `google_ads` · **money on the wire:** micros (1,000,000 = 1) (you always pass plain amounts)
- **Developer app:** A Google Cloud project with the Google Ads API enabled, an OAuth client (web or desktop), and a developer token from a Google Ads manager account (API Center).
- **Scopes:** `https://www.googleapis.com/auth/adwords`
- **Review / access:** The adwords scope is sensitive: an external OAuth app needs Google verification. The developer token starts at Test access (test accounts only); apply for Basic, then Standard access for production accounts and higher quotas.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://developers.google.com/google-ads/api/docs/start

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `GOOGLE_ADS_CLIENT_ID` | yes | OAuth client id of your Google Cloud project. |
| `clientSecret` | `GOOGLE_ADS_CLIENT_SECRET` | yes |  |
| `refreshToken` | `GOOGLE_ADS_REFRESH_TOKEN` | yes | From an OAuth consent with the adwords scope and access_type=offline. |
| `developerToken` | `GOOGLE_ADS_DEVELOPER_TOKEN` |  | Developer token from your manager account (sent when set). |
| `loginCustomerId` | `GOOGLE_ADS_LOGIN_CUSTOMER_ID` |  | Manager account id, only when acting on a client through a manager. |
| `apiVersion` | `GOOGLE_ADS_API_VERSION` |  | Default v26. |

- Account ids are digits only (dashes are stripped).
- Campaign creation is one atomic mutate: budget, campaign and targeting succeed or fail together.
- Pass validateOnly: true to any create to have Google check it without creating anything.
- Removing a campaign also removes its budget when nothing else uses it.

<a id="microsoft-ads"></a>
## Microsoft Advertising

- **Platform id:** `microsoft_ads` · **credential provider:** `microsoft_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** An app registration in Microsoft Entra ID (Azure portal) with a redirect URI, plus a developer token requested in Microsoft Advertising (Settings > Developer settings).
- **Scopes:** `https://ads.microsoft.com/msads.manage`, `offline_access`, `openid`
- **Review / access:** A multi-tenant app needs publisher verification for other organisations to consent. The developer token is issued per user; a universal sandbox token exists for testing.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://learn.microsoft.com/advertising/guides/get-started

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `MICROSOFT_ADS_CLIENT_ID` | yes | Entra (Azure AD) app registration client id. |
| `clientSecret` | `MICROSOFT_ADS_CLIENT_SECRET` |  | Client secret (web apps); omit for public clients. |
| `refreshToken` | `MICROSOFT_ADS_REFRESH_TOKEN` | yes |  |
| `developerToken` | `MICROSOFT_ADS_DEVELOPER_TOKEN` | yes | From Microsoft Advertising > Settings > Developer settings. |
| `customerId` | `MICROSOFT_ADS_CUSTOMER_ID` | yes | Manager/customer id that owns the accounts. |
| `sandbox` | `MICROSOFT_ADS_SANDBOX` |  | "true" to use the sandbox hosts. |

- With no locations a campaign serves worldwide; createCampaign says so loudly.
- Campaign types are a flags enum sent as a comma-separated string.
- A shared budget makes a campaign's DailyBudget read-only; setBudget refuses it.
- Reports are submitted, polled and downloaded as a zipped CSV; a pending report returns reportRequestId to resume.

<a id="linkedin-ads"></a>
## LinkedIn Ads

- **Platform id:** `linkedin_ads` · **credential provider:** `linkedin` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** A LinkedIn developer app (linkedin.com/developers) associated with a company Page, with the Advertising API product added.
- **Scopes:** `r_ads`, `rw_ads`, `r_ads_reporting`
- **Review / access:** The Advertising API product starts at the Development tier (read for any account you can access, edit for up to 5 registered ad accounts); apply for the Standard tier to manage more. Request only the scopes your app was granted: one ungranted scope fails the whole consent screen.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://learn.microsoft.com/linkedin/marketing/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `accessToken` | `LINKEDIN_ADS_ACCESS_TOKEN` | unless refreshToken is set | Token with r_ads, rw_ads, r_ads_reporting. |
| `refreshToken` | `LINKEDIN_ADS_REFRESH_TOKEN` |  |  |
| `clientId` | `LINKEDIN_ADS_CLIENT_ID` |  |  |
| `clientSecret` | `LINKEDIN_ADS_CLIENT_SECRET` |  |  |
| `linkedinVersion` | `LINKEDIN_VERSION` |  | API version YYYYMM (default 202611). LinkedIn retires each version after about a year. |

- Vocabulary: campaign = LinkedIn campaign group, adGroup = LinkedIn campaign (targeting, budget, bid), ad = creative.
- Everything is created as DRAFT. Nothing serves unless the group, the campaign and a creative are all ACTIVE.
- Only DRAFT objects can be hard-deleted; anything else is moved to PENDING_DELETION (history is kept).
- A daily budget can be overspent by up to 50% on high-opportunity days.
- audience counts under 300 are reported as 0 by LinkedIn (privacy floor), not empty.

<a id="tiktok-ads"></a>
## TikTok Ads

- **Platform id:** `tiktok_ads` · **credential provider:** `tiktok_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** A developer app on TikTok for Business (business-api.tiktok.com/portal) with the Marketing API, and the permission groups you need ticked (Ads Management, Ad Account Management, Audience Management, Reporting, Creative Management, Pixel Management).
- **Scopes:** (TikTok has no OAuth scopes: permission groups are chosen on the app and granted at authorization)
- **Review / access:** The app is reviewed by TikTok before it can be authorized by other advertisers. Permission groups bind at authorization time, so adding a group later means re-authorizing. Rate limits start low and are raised on request.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://business-api.tiktok.com/portal/docs

| Field | Env var | Required | Notes |
|---|---|---|---|
| `accessToken` | `TIKTOK_ADS_ACCESS_TOKEN` | yes | Long-term advertiser access token (does not expire until revoked). |
| `appId` | `TIKTOK_ADS_APP_ID` |  | Your Marketing API app id (needed to list advertisers). |
| `secret` | `TIKTOK_ADS_APP_SECRET` |  | Your app secret (needed to list advertisers). |
| `sandbox` | `TIKTOK_ADS_SANDBOX` |  | "true" for the sandbox host. |

- TikTok creates objects ENABLED by default; every create here forces DISABLE and reads it back.
- An ad needs an identity (identity_id + identity_type); list them with your app or pass a Spark post via tiktokItemId.
- Smart+ (automated) campaigns: pass smartPlus: true to createCampaign / createAdGroup / createAd / setStatus.
- Reach & Frequency ad groups cannot be created paused, so they are not offered here.

<a id="reddit-ads"></a>
## Reddit Ads

- **Platform id:** `reddit_ads` · **credential provider:** `reddit_ads` · **money on the wire:** micros (1,000,000 = 1) (you always pass plain amounts)
- **Developer app:** A Reddit app (reddit.com/prefs/apps, type "web app") with your redirect URI, used by a login that has a role in a Reddit Ads business.
- **Scopes:** `adsread`, `adsedit`, `adsconversions`, `history`, `read`, `identity`
- **Review / access:** No separate review: any registered app can call the Ads API for businesses the authorizing user can manage. Authorize with duration=permanent.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://ads-api.reddit.com/docs/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `REDDIT_ADS_CLIENT_ID` | yes |  |
| `clientSecret` | `REDDIT_ADS_CLIENT_SECRET` | yes |  |
| `refreshToken` | `REDDIT_ADS_REFRESH_TOKEN` | yes | From an authorization with duration=permanent. |
| `userAgent` | `REDDIT_ADS_USER_AGENT` |  | Descriptive User-Agent, e.g. "web:my-ads-tool:v1.0 (+https://example.com)". |

- Authorize with duration=permanent, or Reddit issues no refresh token and access ends after about an hour.
- Delete means configured_status DELETED (or ARCHIVED, reversible); Reddit refuses deletes within 3 hours of an edit.
- Archive and delete do not cascade: children keep their own status.
- Cost Cap (MAXIMIZE_VOLUME) on conversion objectives is retired from 2027-02-10; use TARGET_CPX.

<a id="pinterest-ads"></a>
## Pinterest Ads

- **Platform id:** `pinterest_ads` · **credential provider:** `pinterest_ads` · **money on the wire:** micros (1,000,000 = 1) (you always pass plain amounts)
- **Developer app:** A Pinterest app at developers.pinterest.com, created from a business account, with your redirect URI.
- **Scopes:** `ads:read`, `ads:write`
- **Review / access:** New apps start on Trial access (sandboxed Pins, low write quota). Apply for Standard access with a demo of your integration.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://developers.pinterest.com/docs/api/v5/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `accessToken` | `PINTEREST_ADS_ACCESS_TOKEN` | unless refreshToken is set | Token with ads:read and ads:write. |
| `refreshToken` | `PINTEREST_ADS_REFRESH_TOKEN` |  |  |
| `clientId` | `PINTEREST_ADS_CLIENT_ID` |  |  |
| `clientSecret` | `PINTEREST_ADS_CLIENT_SECRET` |  |  |

- An ad promotes an existing Pin (pinId): publish the Pin first.
- There is no delete: deleteObject archives (effectively permanent) and does not cascade.
- Every ad group needs a bid and GEO (or LOCATION) targeting.
- Under Trial access, objects are sandboxed and invisible to the public; apply for Standard access before running real ads.

<a id="snapchat-ads"></a>
## Snapchat Ads

- **Platform id:** `snapchat_ads` · **credential provider:** `snapchat_ads` · **money on the wire:** micros (1,000,000 = 1) (you always pass plain amounts)
- **Developer app:** An OAuth app created in Snapchat Business Manager (Business Details > OAuth Apps) with your redirect URI.
- **Scopes:** `snapchat-marketing-api`
- **Review / access:** No allowlist: the OAuth app works for any ad account the authorizing member can manage.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://developers.snap.com/api/marketing-api/Ads-API/introduction

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `SNAPCHAT_ADS_CLIENT_ID` | yes |  |
| `clientSecret` | `SNAPCHAT_ADS_CLIENT_SECRET` | yes |  |
| `refreshToken` | `SNAPCHAT_ADS_REFRESH_TOKEN` | yes |  |

- Budgets and bids are micro-currency on the wire; pass plain amounts here. Minimum daily budget is 5.
- Creative headline limit is 34 characters and brand name 32: longer copy is refused, never cut.
- Every creative needs a public profile id (profileId).
- Updates are JSON Patch (application/json-patch+json).

<a id="x-ads"></a>
## X Ads

- **Platform id:** `x_ads` · **credential provider:** `x_ads` · **money on the wire:** micros (1,000,000 = 1) (you always pass plain amounts)
- **Developer app:** An app in the X developer portal with Ads API access approved for it, and OAuth 1.0a user authentication enabled with your callback URL.
- **Scopes:** (OAuth 1.0a has no scopes: access comes from the app's Ads API approval and the user's role on the ad account)
- **Review / access:** Ads API access is applied for per developer app and reviewed by X. Each advertiser then authorizes your app (three-legged OAuth 1.0a) and needs a role on the ad account.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://docs.x.com/x-ads-api

| Field | Env var | Required | Notes |
|---|---|---|---|
| `consumerKey` | `X_ADS_CONSUMER_KEY` | yes | API key of your developer app (with Ads API access). |
| `consumerSecret` | `X_ADS_CONSUMER_SECRET` | yes |  |
| `accessToken` | `X_ADS_ACCESS_TOKEN` | yes | OAuth 1.0a user access token. |
| `accessTokenSecret` | `X_ADS_ACCESS_TOKEN_SECRET` | yes |  |
| `sandbox` | `X_ADS_SANDBOX` |  | "true" for the sandbox host. |

- A campaign needs a funding instrument; createCampaign lists the usable ones when none is given.
- Delivery needs BOTH the campaign and the line item active. Promoted posts cannot be paused: pause the line item.
- X silently ignores changes to immutable fields (objective, product type); updates read back and report what did not change.
- Report windows must fall on whole UTC hours; empty stats mean "no data or wrong id", never zero.

<a id="openai-ads"></a>
## ChatGPT Ads

- **Platform id:** `openai_ads` · **credential provider:** `openai_ads` · **money on the wire:** micros (1,000,000 = 1) (you always pass plain amounts)
- **Developer app:** No developer app: create an Advertiser API key in ChatGPT Ads Manager > Settings > API keys.
- **Scopes:** (API keys carry the ad account's permissions; no scopes)
- **Review / access:** The ad account itself must be approved to advertise. Some features (target CPA/CPC bidding, daily spend limits) are switched on per account.
- **Hosted:** connect with your own credentials. ChatGPT Ads issues API keys per ad account.
- **Docs:** https://developers.openai.com/ads/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `apiKey` | `OPENAI_ADS_API_KEY` | yes | Advertiser API key from ChatGPT Ads Manager > Settings > API keys (one key = one ad account). |

- One key is one ad account; accountId is not needed.
- Creative: a text + image card. Title 3-50 characters, body 1-100. There is no video.
- `targeting` and `bidding_config` are REPLACED wholesale on update: send the complete object.
- There is no delete: deleteObject archives, which is irreversible.

<a id="apple-ads"></a>
## Apple Ads

- **Platform id:** `apple_ads` · **credential provider:** `apple_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** No developer app: in Apple Ads, invite a user with an API role (API Account Manager), sign in as that user, and under Account Settings > API upload the public key of an EC P-256 key pair to get clientId, teamId and keyId.
- **Scopes:** `searchadsorg`
- **Review / access:** None beyond the API role. Only a user holding an API role sees the API settings (an Account Admin does not).
- **Hosted:** connect with your own credentials. Apple Ads issues API credentials per organization.
- **Docs:** https://developer.apple.com/documentation/apple_ads

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `APPLE_ADS_CLIENT_ID` | yes |  |
| `teamId` | `APPLE_ADS_TEAM_ID` | yes |  |
| `keyId` | `APPLE_ADS_KEY_ID` | yes |  |
| `privateKey` | `APPLE_ADS_PRIVATE_KEY` | yes | EC P-256 private key PEM (its public half is uploaded in Apple Ads). |
| `accountId` | `APPLE_ADS_ORG_ID` |  | Default ad account (org) id. |

- Everything is created PAUSED; enabling needs confirm.
- Manual CPT bids go on the ad group, not the campaign.
- Ad group startTime is sent always (Apple requires it in practice).
- Lists are POST <entity>/query with filters + pagination; arrays in updates replace the whole list (send every country).

<a id="amazon-ads"></a>
## Amazon Ads

- **Platform id:** `amazon_ads` · **credential provider:** `amazon_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** A Login with Amazon security profile (developer.amazon.com), then an Amazon Ads API access request linking that client id (advertising.amazon.com > API).
- **Scopes:** `advertising::campaign_management`
- **Review / access:** Amazon reviews the Ads API application (usually about a business day) and grants API access to one client id per company.
- **Hosted:** Hosted Hermoso connects with one click where supported, with no developer app of your own.
- **Docs:** https://advertising.amazon.com/API/docs/en-us/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `AMAZON_ADS_CLIENT_ID` | yes | Login with Amazon security profile client id (approved for the Ads API). |
| `clientSecret` | `AMAZON_ADS_CLIENT_SECRET` | yes |  |
| `refreshToken` | `AMAZON_ADS_REFRESH_TOKEN` | yes | From a consent with scope advertising::campaign_management. |
| `region` | `AMAZON_ADS_REGION` |  | NA (default), EU or FE. |

- accountId is the advertising PROFILE id (one per advertiser per marketplace), from listAccounts.
- Profiles appear only after the account has created at least one campaign in the Amazon Ads console.
- A seller advertises by SKU, a vendor by ASIN.
- Archiving is permanent on Amazon: an archived object cannot be re-enabled.
- Negative keywords are created enabled on purpose: they only exclude traffic.

<a id="applovin-ads"></a>
## AppLovin

- **Platform id:** `applovin_ads` · **credential provider:** `applovin_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** No developer app: copy keys from the AppLovin dashboard (Account > Keys). Ask AppLovin to enable the Campaign Management API on the account for write access.
- **Scopes:** (keys, no scopes)
- **Review / access:** Campaign management is an allowlist beta enabled per account on request; reporting keys are self-serve.
- **Hosted:** connect with your own credentials. AppLovin issues keys per account, and campaign management is enabled per account on request.
- **Docs:** https://support.axon.ai/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `campaignKey` | `APPLOVIN_CAMPAIGN_KEY` |  | Campaign Management API key (enabled per account by AppLovin). |
| `reportKey` | `APPLOVIN_REPORT_KEY` |  | Reporting key (dashboard > Account > Keys). |
| `accountId` | `APPLOVIN_ACCOUNT_ID` | yes |  |
| `accountType` | `APPLOVIN_ACCOUNT_TYPE` |  | WEB (default) or APP. |

- The API has no delete or archive: pause a campaign to stop it.
- AppLovin ignores the status on create; createCampaign reads it back and pauses it if needed.
- Targeting is replaced wholesale on update.
- Never loop retries: 100 errors in 5 minutes lock the account's API for 24 hours.

<a id="outbrain-ads"></a>
## Outbrain

- **Platform id:** `outbrain_ads` · **credential provider:** `outbrain_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** No developer app: request Amplify API access from Outbrain, then generate a token on the Amplify API Token page (or GET /login with basic auth, limited to 2 per hour).
- **Scopes:** (token, no scopes)
- **Review / access:** Outbrain enables API access on request.
- **Hosted:** connect with your own credentials. Outbrain issues API tokens per account.
- **Docs:** https://amplifyv01.docs.apiary.io/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `token` | `OUTBRAIN_TOKEN` | yes | Amplify API token (valid 30 days; a password or email change revokes it). |

- accountId is the marketer id (listAccounts).
- Campaigns are created disabled and are archived, not deleted. Every budget change needs confirm.
- Campaign targeting language is mandatory and lives inside targeting.
- Reporting data lags 10-30 minutes.

<a id="taboola-ads"></a>
## Taboola

- **Platform id:** `taboola_ads` · **credential provider:** `taboola_ads` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** No developer app: create API credentials (client id + secret) in Taboola Ads under API keys.
- **Scopes:** (client credentials, no scopes)
- **Review / access:** Self-serve; credentials are valid for a year.
- **Hosted:** connect with your own credentials. Taboola issues API credentials per account.
- **Docs:** https://developers.taboola.com/backstage-api/

| Field | Env var | Required | Notes |
|---|---|---|---|
| `clientId` | `TABOOLA_CLIENT_ID` | yes |  |
| `clientSecret` | `TABOOLA_CLIENT_SECRET` | yes |  |
| `accountId` | `TABOOLA_ACCOUNT_ID` |  | Default account id (the slug used in paths). |

- Read-only: campaign lists and the campaign summary report.
- Conversions can still change for up to 30 days.

<a id="trade-desk"></a>
## The Trade Desk

- **Platform id:** `trade_desk` · **credential provider:** `trade_desk` · **money on the wire:** plain amounts (you always pass plain amounts)
- **Developer app:** No developer app: generate a Platform API token in The Trade Desk (Access Management > Generate Token, application "Platform API").
- **Scopes:** (token, no scopes)
- **Review / access:** API access comes with your partner seat; tokens last one week to one year.
- **Hosted:** connect with your own credentials. The Trade Desk issues API tokens per partner seat.
- **Docs:** https://partner.thetradedesk.com/v3/portal/api/doc/ApiOverview

| Field | Env var | Required | Notes |
|---|---|---|---|
| `token` | `TTD_API_TOKEN` | yes | Platform API token (Access Management > Generate Token). |
| `partnerId` | `TTD_PARTNER_ID` | yes |  |

- accountId is the advertiser id (listAccounts).
- Campaigns have no status: they deliver through enabled ad groups. Pausing a campaign pauses all its ad groups.
- Archiving is permanent.
- Every ad group budget change needs confirm.
