
const R = (t, d) => Object.freeze({ t, d, ro: true, de: false });
const W = (t, d) => Object.freeze({ t, d, ro: false, de: true });
const A = (t, d) => Object.freeze({ t, d, ro: false, de: false, add: true });
const S = (t, s) => Object.freeze({ t, d: Object.values(s)[0], s: Object.freeze({ ...s }), ro: true, de: false });
const WS = (t, s) => Object.freeze({ t, d: Object.values(s)[0], s: Object.freeze({ ...s }), ro: false, de: true });
const RP = (t, d, p) => Object.freeze({ t, d, p: Object.freeze({ ...p }), ro: true, de: false });
const AS = (t, s) => Object.freeze({ t, d: Object.values(s)[0], s: Object.freeze({ ...s }), ro: false, de: false, add: true });
const WP = (t, d, p) => Object.freeze({ t, d, p: Object.freeze({ ...p }), ro: false, de: true });

const AP = (t, d, p) => Object.freeze({ t, d, p: Object.freeze({ ...p }), ro: false, de: false, add: true });

export const DIRECTORY_CURATED_DEFS = Object.freeze({
  find_competitors: R('Find competitor brands', 'Lists competitor, similar and adjacent brands for a company, from its website domain. Each result has the brand name, domain, kind (competitor, similar or adjacent) and a one-line reason. mode: competitors (default; leaves the searched company out), inspiration (relevant brands known for strong advertising, with the searched company included) or company. Uses a language model grounded in the company\'s homepage and a web search. Read-only; uses Hermoso credits.'),
  competitor_teardown: R('Competitor ad teardown', 'Summarizes how one competitor advertises: the mix of opening hooks, the themes of its longest-running ads, the gaps nobody in its set covers, and the positions it owns. Takes competitor {name, domain}. With ads (ad objects from an earlier ad-library search) it analyzes exactly those; otherwise it first reads the competitor\'s longest-running Meta ads. Uses the saved brand profile, if any, for context. Read-only; usually uses 5 to 10 Hermoso credits.'),
  pull_competitor_ads: R('Pull a brand\'s Meta ads', 'Returns the ads a named brand runs in the Meta Ad Library (Facebook, Instagram, Messenger and Threads): copy, call to action, link, media and run dates, deduplicated and sorted. Takes the brand name (companyName) and, optionally, its domain, which helps pick the right Facebook Page; country narrows the region and sort picks the order. Covers the Meta Ad Library only. Read-only; uses Hermoso credits.'),
  research_ads: R('Research ads across platforms', 'Answers an open-ended advertising question across several brands or platforms, such as which angles are working in a category or how two brands compare. Runs several ad-library and social searches, then returns a written summary with the ads it is based on. Usually takes 30 seconds to 2 minutes; a question about one named brand or one keyword is answered faster by a single search. The question goes in query. Read-only; usually uses 10 to 30 Hermoso credits, more for a broad question.'),
  search_meta_ads: R('Search the Meta Ad Library', 'Searches the Meta Ad Library (Facebook, Instagram, Messenger, Threads) by keyword (query) or by one advertiser (companyName, domain or pageId). Filters: country, status (ACTIVE, INACTIVE or ALL), mediaType and limit. Returns compact JSON per ad: page name, body, call to action, link, dates and media. An advertiser search returns only that advertiser\'s ads, or none plus similarly named Pages to retry by pageId. Read-only; uses Hermoso credits per library read.'),
  search_google_ads: R('Search Google ads', 'Lists one advertiser\'s ads from the Google Ads Transparency Center, by domain or advertiserId, optionally for one region. Returns compact JSON per ad: advertiser, format, ad URL, image, first shown and last shown. Uses the basic listing, which has no per-ad headlines. Read-only; uses about one Hermoso credit.'),
  search_linkedin_ads: R('Search LinkedIn ads', 'Searches the LinkedIn Ad Library by company name, keyword or companyId, optionally limited to countries. Returns compact JSON per ad: advertiser, headline, description, call to action, link, media, dates and LinkedIn\'s impression counts. Read-only; uses about one Hermoso credit.'),
  search_tiktok_ads: R('Search TikTok ads', 'Searches TikTok\'s ad library for one brand\'s paid ads (company, plus its domain when known) or for ad text across every advertiser (keyword). The library lists ads shown in Europe (EU and EEA countries, the UK and Switzerland) and Turkey only, so a brand that advertises only in the US returns none. TikTok files each advertiser under the registered company that pays; the search works that company out and says which advertiser it matched. Filters: region, status, sort, adType, days or a date range. Returns compact JSON per ad: advertiser, title, kind, cover, video, link, dates and reach. Read-only; uses about one Hermoso credit, up to six when it has to work out the company name.'),
  search_tiktok: R('Search TikTok videos', 'Searches organic TikTok videos by keyword and returns the top-performing ones, ranked by plays: caption, handle, followers, plays, likes, comments, shares, length, post date, link and cover image. Filters: datePosted, sortBy, minViews, video length, maxPerCreator, and region (where TikTok is read from, not where posts come from). Organic posts only; this is not an ad library. Read-only; uses about one Hermoso credit.'),
  search_instagram: R('Search Instagram Reels', 'Searches organic Instagram Reels by keyword in their captions and returns them ranked by plays: caption, handle, plays, likes, comments, length, post date, link and cover image. It matches captions worldwide and cannot be limited to one country or language, so for a local market search in the words people there use. Read-only; uses about one Hermoso credit.'),
  search_youtube: R('Search YouTube videos', 'Searches YouTube videos by keyword and returns them ranked by views: title, channel, handle, views, length, upload date, link and thumbnail. Filters: uploadDate, sortBy, duration and region. Read-only; uses about one Hermoso credit.'),
  search_reddit: R('Search Reddit posts', 'Searches Reddit posts by keyword (top-ranked) and returns the title and text, subreddit, upvotes, comment count and link of each post. Useful for the words customers use about a problem or a product category. Read-only; uses about one Hermoso credit.'),
  search_threads: R('Search Threads posts', 'Searches public Threads posts by keyword and returns the text, author, handle, likes, link and image of each post. Read-only; uses about one Hermoso credit.'),
  check_ad_policy: R('Check ad copy against Meta policy', 'Checks ad copy against Meta\'s Advertising Standards, read live from Meta\'s policy pages. Returns a verdict (pass, fix or block); each flagged issue quotes the relevant policy text and suggests compliant wording. Takes the copy, and optionally the claims, the category and a description of the image. It only reports: nothing is changed or submitted. Read-only; uses one Hermoso credit.'),
  analyze_video: R('Analyze a video ad', 'Reads a video from a public URL and returns its structure: a verbatim transcript (voiceover and on-screen text), a beat list with timestamps, the duration and the sampled frame times. Read-only; uses Hermoso credits for one transcription.'),
  get_brand: R('Get the saved brand profile', 'Returns the brand profile saved in the user\'s Hermoso workspace (name, website, products, positioning, palette and saved notes), or hasBrand:false when none is saved. brand reads a specific brand in the workspace. Read-only; no credits.'),
  list_swipefile: R('List saved ads and creators', 'Lists the ads and creators saved in this workspace\'s swipefile, by collection: advertiser, headline, body copy, media URL, platform, date saved and any tags. A saved creator also carries its handle, platform, public contact details, follower count and outreach status; creators are listed alphabetically. collection reads one collection and limit caps the rows. Read-only; no credits.'),
  find_creators: R('Find creators in a niche', 'Searches organic TikTok, Instagram Reels and YouTube for a niche, product category or hashtag and groups the posts by creator. Returns for every creator: handle, platform, how many posts were found for the niche, and a sample post (the most viewed of theirs that were found) with its own public views; the first 3 listed on TikTok and on Instagram also get the follower count and the public profile details the creator lists (bio link, business email or category). Creators are listed alphabetically by handle, and limit and offset page through all of them. platforms narrows it to TikTok, Instagram or YouTube. Read-only; uses Hermoso credits per search.'),
  list_brands: R('List brands', 'Lists the brands (profiles) on this Hermoso account, with id and name, which one this connection acts on, and any brand another account shared with the user. Read-only; no credits.'),
  use_brand: A('Switch brand', 'Switches the brand this connection acts on, by the id or exact name list_brands shows; a brand another account shared with the user works too, after its membership is checked. The choice is saved, and the other Hermoso connections the same person signed in from the same app move to that brand as well. Changes no brand data. No credits.'),
  hermoso_credits: R('Credit balance', 'Returns the workspace\'s Hermoso credit balance and the recent calls that used credits, with the credits each used. Read-only; no credits.'),

  list_connectors: R('List connected accounts', 'Lists the third-party accounts connected to this Hermoso workspace (provider, status and account label) and the providers available to connect. It also flags a connection whose permissions are out of date; the user fixes that by reconnecting it in the Hermoso app. Read-only; no credits.'),
  list_connector_accounts: S('List a connection\'s accounts', {
    'directory-scheduler': 'Lists every identity each connected provider can act as (Facebook Pages, Instagram accounts, LinkedIn company Pages and personal profile, TikTok, X, YouTube, Threads, Bluesky, Telegram and Pinterest accounts, Google Business listings, and the ad, analytics and webmaster accounts on the same connections) and which of them this brand is allowed to use. provider limits it to one, for example meta, instagram, linkedin, pinterest, tiktok, x, youtube or google_business. Only allowed identities can be posted to. Read-only; no credits.',
    'directory-scheduler-plugin': 'Lists every identity each connected provider can act as (Facebook Pages, Instagram accounts, LinkedIn company Pages and personal profile, TikTok, X, YouTube, Threads, Bluesky, Telegram and Pinterest accounts, Google Business listings, and the ad, analytics and webmaster accounts on the same connections) and which of them this brand is allowed to use. provider limits it to one, for example meta, instagram, linkedin, pinterest, tiktok, x, youtube or google_business. Only allowed identities can be posted to. Read-only; no credits.',
    'directory-reports': 'Lists every account each connected provider can reach (Meta Pages and ad accounts, Google Ads, LinkedIn, TikTok, Microsoft, Reddit, Pinterest and X ad accounts, Google Analytics properties, Search Console sites and so on) and which of them this brand is allowed to use. provider limits it to one, for example meta, google_ads, linkedin_ads, tiktok_ads, microsoft_ads, reddit_ads, pinterest_ads, x_ads, google_analytics or google_search_console. Only allowed identities can be reported on. Read-only; no credits.',
  }),
  list_meta_pages: S('List Facebook Pages and ad accounts', {
    'directory-scheduler': 'Lists the Facebook Pages (with any linked Instagram business account) and the Meta ad accounts on the connected Meta account, with their ids. The Page ids choose which Page a post goes to. Read-only; no credits.',
    'directory-scheduler-plugin': 'Lists the Facebook Pages (with any linked Instagram business account) and the Meta ad accounts on the connected Meta account, with their ids. The Page ids choose which Page a post goes to. Read-only; no credits.',
    'directory-reports': 'Lists the Facebook Pages (with any linked Instagram business account) and the Meta ad accounts on the connected Meta account, with their ids, used to choose which Page or ad account is read. Read-only; no credits.',
    'directory-ads-manager': 'Lists the Facebook Pages (with any linked Instagram business account) and the Meta ad accounts on the connected Meta account, with their ids. The ad account id chooses where a campaign is built; the Page id is the identity an ad runs under. Read-only; no credits.',
  }),

  list_linkedin_pages: R('List LinkedIn company Pages', 'Lists the LinkedIn company Pages the connected account administers: id, name and role. A post goes to a company Page only when its id is passed; without one it goes to the person\'s own profile. An empty list means the account holds no Page admin role or LinkedIn has not granted the organization permission. Read-only; no credits.'),
  list_pinterest_boards: R('List Pinterest boards', 'Lists the boards on the connected Pinterest account: id, name, privacy and pin count. Pinterest requires a board for every Pin, and Hermoso never picks one for the user. Read-only; no credits.'),
  tiktok_creator_info: R('Read TikTok posting options', 'Returns the connected TikTok account\'s current posting options: the privacy levels it may use, whether comments, duets and stitches are available, its maximum video length and its nickname. TikTok requires these options to be shown to the user, and the privacy level to be the user\'s own choice, before a video or photo post is published. Read-only; no credits.'),
  list_scheduled: R('List scheduled and past posts', 'Lists posts queued to publish and posts that already went out, with per-channel outcomes (for example Instagram published and TikTok failed on the same item). Compact by default: the next 25 queued and the last 15 sent, captions shortened. id returns one post in full, channel filters by channel, and upcoming / fired return more rows. Read-only; no credits.'),
  list_published_posts: R('List published posts', 'Lists every post Hermoso recorded publishing for this brand, newest first, across channels: channel, permalink, caption, format and measured engagement. channel filters by channel, and cursor (the nextCursor of the previous reply) returns older posts. A dash for engagement means the platform reported no number, not zero. Read-only; no credits.'),
  post_performance: R('Post performance by hook or channel', 'Groups this brand\'s published posts by hook (default), subject, format, channel, media format or posting hour, and reports the engagement rate within each channel with the highest- and lowest-engagement posts per channel. Metrics are never summed across channels, and no verdict is given below 5 measured posts. axis, channel and days narrow it. Read-only; no credits.'),
  list_inbox: R('List comments and messages', 'Lists what people said to this brand on its connected channels: comments, replies, mentions, reviews and messages from every connected source: Facebook, Instagram, Threads, YouTube, TikTok, LinkedIn, Google Business reviews, Bluesky, X, Telegram, WhatsApp, iMessage, SMS, LINE, Intercom, Slack and Discord messages, email, and voice-agent call records. Each item has an id to reply to. A channel that is not connected is skipped and named; one that fails to read is named in notes. TikTok and LinkedIn comments are read per post (tiktokVideoId, linkedinPostUrn). Read-only; free except X, which uses credits per item.'),
  upload_file: AS('Upload a file to get a hosted URL', {
    'directory-scheduler': 'Stores a file the user already has (image, video, audio, PDF or document, up to 150MB) in their Hermoso Library and returns a durable public URL that the posting and scheduling tools accept. It takes exactly one source: url (any public http or https link, fetched server-side) or dataUri (a base64 data: URI under about 15MB). Returns {url, kind, bytes}. Nothing is published. No credits.',
    'directory-scheduler-plugin': 'Stores a file the user already has (image, video, audio, PDF or document, up to 150MB) in their Hermoso Library and returns a durable public URL that the posting and scheduling tools accept. It takes exactly one source: url (any public http or https link, fetched server-side) or dataUri (a base64 data: URI under about 15MB). Returns {url, kind, bytes}. Nothing is published. No credits.',
    'directory-launch': 'Stores a file the user already has (an image, video, font, PDF or other site file, up to 150MB) in their Hermoso Library and returns a durable public URL, which a site file can point at as {path, url} when a site is published. It takes exactly one source: url (any public http or https link, fetched server-side) or dataUri (a base64 data: URI under about 15MB). Returns {url, kind, bytes}. It changes no site, and anyone with the URL can open the file. No credits.',
    'directory-ads-manager': 'Stores a file the user already has (an image or video for an ad, up to 150MB) in their Hermoso Library and returns a durable public URL, which the ad-building tools accept as the ad\'s image or video. It takes exactly one source: url (any public http or https link, fetched server-side) or data (base64 file content with filename). No credits.',
  }),
  schedule_post: W('Schedule a post', 'Schedules a post on one or more connected channels (channels: the social networks, plus Google Business, WordPress, Webflow, Wix, a Shopify blog, Slack, Discord or Whop) for at (with timezone) or the brand\'s next free posting slot (useQueue:true), with the caption (message, or captions per channel) and media URLs (imageUrl, videoUrl, or imageUrls in order for a carousel). Pinterest needs boardId, a LinkedIn company Page linkedinOrganizationId, and several Facebook Pages pageId. The post goes live publicly at that time, with no further approval; draft:true only saves it. accounts posts it to several accounts of a channel, and brands to several brands (a preview first, then confirm:true). Optional parts run when it publishes: collaborators invites Instagram co-authors, userTags tags people, firstComment posts a first comment, crossreshareToIg shares a Threads post to Instagram as a Story, notifySubscribers, discordMentions and whopMention notify members, whopPaywallCents charges readers of a Whop post, and brandPartner gives a sponsoring brand\'s YouTube channel access to run the video as a partnership ad. No credits except X.'),
  reschedule_post: W('Change a scheduled post', 'Changes a post that is still queued: its time, caption, media, channels or destination (board, Page, company Page or account). Takes the post id and only the fields that change; an omitted field stays as it was and an empty string clears it. The edited post is re-checked against the same rules as a new one and goes live publicly at its time, with no further approval. The same optional parts as a new post can be set: co-author invites, tags, a first comment, a Threads to Instagram Story share, notifications to subscribers or members, a Whop paywall that charges readers, and a sponsoring brand\'s access to run a YouTube video as a partnership ad. A post that already published cannot be changed here. No credits.'),
  cancel_scheduled: W('Cancel a scheduled post', 'Removes a queued post before it publishes, by its post id. A post that already published cannot be unsent. No credits.'),
  retry_scheduled: W('Retry a failed scheduled post', 'Publishes a failed scheduled post again, publicly and right away, or at a later time given in at. By default only the channels that failed are re-sent; a channel that already published is refused rather than posted twice. The fields that caused the failure (boardId, pageId, linkedinOrganizationId, locationId, message, captions) can be corrected in the same call and are re-validated. Takes the post id. No credits except X.'),
  post_to_meta: W('Publish to Facebook, Instagram or Threads', 'Publishes now to a connected Facebook Page (target:facebook, the default), its linked Instagram business account (target:instagram, needs an image or video) or the brand\'s Threads account (target:threads). Text, link, image, video or a carousel (imageUrls in order, published as one post). Media URLs must be public https links or Hermoso-hosted URLs. collaborators invites up to 3 Instagram accounts to co-author. userTags tags people, who are notified; firstComment posts a first comment; story publishes a 24-hour Story; crossreshareToIg also shares a Threads post to the linked Instagram account as a Story. Publishes immediately and publicly, unless scheduleAt has Facebook publish a Page post at a later time. No credits.'),
  post_to_x: W('Publish to X', 'Publishes now to the connected X account: a single post, a post with an image or video, a reply (replyToId), or a thread (thread as an array, each part replying to the one before). Text is never truncated. quotePostId quotes another post, clip shares a clip of one, communityId posts into an X community and taggedUserIds tags people. Publishes immediately and publicly. Uses Hermoso credits at X\'s per-post API price, higher for a post that contains a link; dryRun:true posts nothing and returns the exact cost.'),
  post_to_linkedin: W('Publish to a LinkedIn profile', 'Publishes now to the connected person\'s own LinkedIn profile: text with an image, 2 to 20 images (imageUrls), a video (videoUrl, with optional captionsSrt and cover), a link with a preview card (linkUrl, linkTitle, linkDescription, linkThumbnailUrl) or a document (documentUrl, PDF or PPTX). Media must be a Hermoso-hosted URL. poll adds a poll, mentions tags companies, and reshareOf reposts another post. Publishes immediately and publicly. No credits.'),
  post_to_pinterest: W('Create a Pin', 'Creates a Pin now on one of the connected Pinterest account\'s boards (boardId is required) from an image, a video, or a 2 to 5 image carousel (imageUrls in order). Title, description and destination link are optional; the link is what sends Pinterest traffic to a site. Media must be a Hermoso-hosted URL. Video Pins take a minute or two to process. Publishes to the public profile. No credits.'),
  post_to_bluesky: W('Publish to Bluesky', 'Publishes now to the connected Bluesky account: text up to 300 characters and 3,000 bytes, images (imageUrls, with altText), a video, a link card, or a thread. A video needs a confirmed email on the Bluesky account. Returns the post\'s public bsky.app URL. Publishes immediately and publicly. No credits.'),
  post_to_telegram: W('Publish to Telegram', 'Publishes now to a Telegram channel, group or chat as the brand\'s own bot. chatId is required: the channel\'s @username or its numeric id. The bot must be in the chat (an administrator with Post Messages for a channel). Text, an image, several images, a video or a document, with optional buttons. Publishes immediately to everyone in the chat, who are notified unless silent is true. No credits.'),
  post_to_youtube: W('Upload a video to YouTube', 'Uploads a video to the connected YouTube channel with title, description, tags, thumbnail and playlist. privacy is public by default, or unlisted or private; publishAt schedules the release. Subscribers are notified only for a public upload unless notifySubscribers says otherwise. firstComment posts a first comment as the channel. brandPartner gives a sponsoring brand\'s channel access to run the video as a partnership ad. Publishes immediately. No credits.'),
  post_to_tiktok: WS('Publish to TikTok', {
    'directory-scheduler': 'Publishes now to the connected TikTok account: a video (videoUrl) or a photo post of 1 to 35 images (imageUrls in order), never both. TikTok requires the privacy level to be the user\'s own choice among the options their account allows (tiktok_creator_info lists them); privacy carries that choice. destination:draft sends it to the user\'s TikTok inbox instead, to finish and publish in the TikTok app. adsOnly publishes the video for use in ads only, off the profile. No credits.',
    'directory-scheduler-plugin': 'Publishes now to the connected TikTok account: a video (videoUrl) or a photo post of 1 to 35 images (imageUrls in order), never both. TikTok requires the privacy level to be the user\'s own choice among the options their account allows (tiktok_creator_info lists them); privacy carries that choice. destination:draft sends it to the TikTok app as a draft instead, to finish and publish there. adsOnly publishes the video for use in ads only, off the profile. No credits.',
  }),
  reply_to_inbox_item: W('Reply to a comment or message', 'Posts a reply to one comment, review, mention or direct message, by the id from the inbox list. The reply is sent as the brand: public on comments, replies, mentions and reviews; private on direct messages, WhatsApp, iMessage, SMS, LINE, Intercom and email. A WhatsApp reply is accepted only while its 24-hour window is open. An X mention is answered with a new post rather than here; an X direct message is answered here and uses credits. Otherwise no credits.'),

  list_meta_ads: R('List Meta campaigns, ad sets and ads', 'Reads the existing campaigns, ad sets or ads on a connected Meta ad account: id, name, status, budget, objective, and for ads Meta\'s review feedback. Takes adAccountId and level (campaign, adset or ad); campaignId or adsetId narrow it and status filters it. Read-only; no credits.'),
  meta_insights: R('Meta ad performance', 'Reads performance for a Meta ad account, or one campaign, ad set or ad (objectId, level): spend, impressions, reach, clicks, CTR, CPC, CPM, frequency, conversions such as purchases, ROAS and cost per purchase, and video plays. Dates: datePreset (Meta\'s values, e.g. last_7d, last_30d, maximum) or since and until. breakdowns splits by age, gender, placement, country or device; timeIncrement gives daily, weekly or monthly rows. A null metric was not reported by Meta, never zero. Read-only; no credits.'),
  meta_page_insights: R('Facebook Page insights', 'Reads organic performance for a connected Facebook Page: views and reach, post engagements, video views, follows and follower count, with the linked Instagram account\'s headline numbers alongside. A metric Meta returns no value for is named as missing, never reported as zero. Read-only; no credits.'),
  instagram_insights: RP('Instagram account insights', 'Reads account-level performance for a connected Instagram business account: views, reach, accounts engaged, interactions, likes, comments, shares, saves and follows, plus follower and engaged-audience demographics by age, city, country or gender. Instagram returns no demographics for an account under 100 followers. Read-only; no credits.', {
    'directory-reports': { metrics: 'account metrics (default: views, reach, accounts_engaged, total_interactions, likes, comments, shares, saves, profile_links_taps). Add follower_demographics or engaged_audience_demographics for the audience, which also needs a breakdown. Add online_followers for how many followers are online in each hour of the day (accounts with 100+ followers, last 30 days).' },
  }),
  list_google_ads_campaigns: R('List Google Ads accounts and campaigns', 'Without customerId, lists the Google Ads accounts the connection can reach (id, name, currency). With customerId, lists that account\'s campaigns (id, name, status, daily budget, channel) with impressions, clicks, CTR, average CPC, cost and conversions for a datePreset (e.g. LAST_30_DAYS) or since and until. Read-only; no credits.'),
  google_ads_report: R('Google Ads query report', 'Runs a read-only Google Ads Query Language (GAQL) report for a customerId: performance by ad group, ad, keyword, search term, age, gender, location or another documented report resource. Without a query: spend, clicks and conversions per campaign, last 30 days. Or a SELECT query, e.g. SELECT campaign.name, metrics.clicks FROM campaign WHERE segments.date DURING LAST_30_DAYS. cost_micros is in millionths of the account currency. Read-only; no credits.'),
  google_ads_keyword_ideas: R('Google keyword ideas and volumes', 'Returns keyword ideas from Google\'s Keyword Planner with average monthly search volume, competition and top-of-page bid estimates, sorted by volume. Seeds are keywords, a page url or a whole site; locations (place names) and language narrow it. It only reads: nothing is created and nothing is spent. No credits.'),
  list_linkedin_ads_campaigns: R('List LinkedIn ad accounts and campaigns', 'Lists the LinkedIn ad accounts this connection can reach and, with adAccountId, that account\'s campaign groups and campaigns: name, status, objective, budgets and LinkedIn\'s serving statuses, which explain why something is not delivering. Read-only; no credits.'),
  linkedin_ads_report: R('LinkedIn ads performance', 'Reads LinkedIn ad performance (impressions, clicks, cost, conversions, leads, social actions) between since and until, pivoted by one dimension: campaign (default), campaign group, creative, account, placement, device, or a member demographic such as job title, seniority, industry or company size. Demographic pivots show the top 100 values, drop values under 3 events and lag 12 to 24 hours. Zero rows means no delivery. Read-only; no credits.'),
  list_tiktok_ads_campaigns: R('List TikTok campaigns, ad groups and ads', 'Reads a TikTok advertiser account\'s campaigns, ad groups and ads, with their statuses, in one call. advertiserId is optional when the brand has one account; with several, the reply lists them. A level that fails to read is reported as failed, never as empty. Read-only; no credits.'),
  tiktok_ads_report: R('TikTok ads performance', 'Reads TikTok ads performance at advertiser, campaign, ad group or ad level: spend, impressions, clicks, CTR, CPC, CPM and conversions by default, or the metrics and dimensions requested. reportType BASIC (default) or AUDIENCE, which breaks results down by age, gender, country or interest. Zero rows means nothing delivered in that window. Read-only; no credits.'),
  list_microsoft_ads_campaigns: R('List Microsoft Advertising campaigns', 'Without adAccountId, lists the Microsoft Advertising accounts shared with this brand. With adAccountId, lists that account\'s campaigns: id, name, status, daily budget, campaign type and whether the budget is shared. Statuses are reported as Microsoft returns them. Read-only; no credits.'),
  microsoft_ads_report: R('Microsoft Advertising performance', 'Reads a Microsoft Advertising report: impressions, clicks, CTR, average CPC, spend and conversions. reportType picks the report (campaign, ad group, ad, keyword, search query, geographic, age and gender, conversion and others); aggregation sets the row grain; timePeriod (default Last30Days) or since and until set the window. Microsoft builds reports asynchronously: a pending reply with reportRequestId means call again with that id. Read-only; no credits.'),
  list_reddit_ads_campaigns: R('List Reddit ad accounts and campaigns', 'Without adAccountId, lists the Reddit ad accounts shared with this brand. With adAccountId, reads that account\'s campaigns, ad groups and ads with both the configured status and Reddit\'s effective status (for example PENDING_APPROVAL or REJECTED). Read-only; no credits.'),
  reddit_ads_report: R('Reddit ads performance', 'Reads Reddit ads performance (impressions, clicks, spend, CTR, CPC, eCPM, reach and other Reddit metric fields), optionally broken down by campaign, ad group, ad, date, hour, community, country, interest, keyword or placement. Money is in whole units of the ad account\'s currency. Dates (since, until) are snapped to Reddit\'s hourly boundaries. Zero rows means nothing delivered. Read-only; no credits.'),
  list_pinterest_ads_campaigns: R('List Pinterest ad accounts and campaigns', 'Without adAccountId, lists the Pinterest ad accounts shared with this brand. With adAccountId, lists that account\'s campaigns (id, name, status, objective, budget); with campaignId, that campaign\'s ad groups and ads. Draft and archived objects are included. Money is in the ad account\'s currency. Read-only; no credits.'),
  pinterest_ads_report: R('Pinterest ads performance', 'Reads Pinterest ads performance (spend, impressions, clicks, CTR, CPC, conversions) at account, campaign, ad group or ad level. Campaign, ad group and ad levels need their ids (campaignIds, adGroupIds, adIds); account level needs none. since and until set the window (Pinterest keeps 90 days) and granularity sets the row grain. Zero rows means nothing delivered. Read-only; no credits.'),
  list_x_ads_campaigns: R('List X ads campaigns', 'Lists the campaigns on a connected X ad account: status, budgets and whether X considers each one servable. adAccountId is optional when only one account is reachable. Read-only; no credits.'),
  x_ads_report: R('X ads performance', 'Reads performance for X campaigns, line items or promoted posts (entity, and up to 20 entityIds) between startTime and endTime. An id that does not exist on the account returns all-null metrics, which is flagged rather than reported as zero. Read-only; no credits.'),
  list_openai_ads_campaigns: R('List ChatGPT Ads campaigns', 'Reads the connected ChatGPT Ads account: with no ids, the account (names, currency, status, review state) and its campaigns; with campaignId, that campaign\'s ad groups; with adGroupId, that ad group\'s ads with their review status. Each row lists OpenAI\'s serving issues, such as payment method, review or budget. Read-only; no credits.'),
  openai_ads_report: R('ChatGPT Ads performance', 'Reads ChatGPT Ads performance: impressions, clicks, spend, CTR, CPC, CPM and conversions with CPA and conversion rate, for the whole account or a campaignId, adGroupId or adId. granularity is hourly, daily (default), monthly or none; the default window is the last 30 days; segment splits by country or device. clickWindowDays and viewWindowDays choose the attribution windows. No rows means no delivery. Read-only; no credits.'),
  list_analytics_properties: R('List Google Analytics properties', 'Lists the Google Analytics 4 properties shared with this brand, with the numeric property id each report needs (not the G- measurement id), the display name and the Analytics account. An empty list means no property has been selected for this brand in the Hermoso app. Read-only; no credits.'),
  analytics_report: R('Google Analytics report', 'Runs a Google Analytics 4 report for a property (the numeric property id). Takes metrics (e.g. activeUsers, sessions, conversions, totalRevenue) and dimensions (e.g. sessionSource, sessionCampaignName, landingPage, country, date). Dates default to the last 28 days; compare:previous_period adds the earlier period and the change. Sampled or thresholded data is noted in completenessNotes. Read-only; no credits.'),
  list_search_console_sites: R('List Search Console sites', 'Lists the Google Search Console properties shared with this brand, each with the exact siteUrl the performance report needs (sc-domain:example.com or https://example.com/) and the permission level held on it. An empty list means no property has been selected for this brand in the Hermoso app. Read-only; no credits.'),
  search_console_performance: R('Google Search Console performance', 'Reads Google Search Console performance for a siteUrl between startDate and endDate (YYYY-MM-DD, Pacific time): clicks, impressions, CTR and average position, by query (the words people searched), page, country, device, search appearance or date. Rows are the top ones only, anonymised queries are withheld, and final data lags 2 to 3 days. Read-only; no credits.'),

  save_to_swipefile: A('Save creators or ads to a collection', 'Saves one or more rows to a named collection in this workspace\'s swipefile, creating the collection if it does not exist. Takes collection and items. A creator row from the creator search (platform "creator", with its creator object: handle, platform, contact details and public numbers) is saved as a creator, ready for an outreach status; an ad row (advertiser, title, body, image, video, link, platform) is saved as an ad. Saving a row that is already saved moves it to this collection rather than duplicating it. Nothing is sent to anyone. No credits.'),
  update_saved_creator: W('Set a saved creator\'s outreach status', 'Sets the outreach status (new, contacted, replied or booked) and/or a note (deal terms, rate, what was sent) on a creator saved in the swipefile, by the key the saved list shows (for example tiktok:handle). A note replaces the previous one; an empty note clears it. Reads back the updated row. It changes only the workspace\'s own record; nothing is sent to the creator. No credits.'),
  create_creator_campaign: AS('Create a creator campaign (draft)', { 'directory-creators': 'Creates a creator campaign, where the brand pays creators for posts about it, as a DRAFT. Takes name, brief, platforms and the payout model in economics: cpm (per 1,000 verified views, with budgetUsd), flat (per approved post) or pool (a fixed sum split by views). Optional: requirements, hold days, dates, caps, usage rights, sign-up page. Creators join by link (no Hermoso account) and submit posts for approval. kind affiliate makes an AFFILIATE PROGRAM: anyone applies on its public page (autoApprove, or false to review), each approved affiliate gets a code and a tracked link to landingUrl and earns only economics.commission on sales (recurringMonths keeps paying; perkDiscount becomes each code in a connected Shopify or Stripe). Once active: visibility public lists it in the creator marketplace, joinApproval open lets anyone with the link join without review, and Hermoso emails creators and affiliates (notifyCreators, affiliateEmails). A draft commits no money until active. No credits.', 'directory-suite': 'Creates a creator campaign as a DRAFT: name, brief, platforms (TikTok, Instagram, YouTube, Facebook, X, Threads) and the payout model in economics: cpm (per 1,000 verified views, with budgetUsd), flat (per approved post) or pool (a fixed amount split by views at close), plus optional requirements, hold days, dates, caps, usage rights and the sign-up page. kind affiliate makes an affiliate program (commission on sales only, recurringMonths, autoApprove, perkDiscount as store codes). Once active: visibility public lists it in the creator marketplace, joinApproval open lets anyone with the link join without review, Hermoso emails creators and affiliates (notifyCreators, affiliateEmails), and perkDiscount makes each affiliate\'s code a real discount in the connected Shopify or Stripe. A draft is not live and commits no money until its status is set to active. No credits.' }),
  read_creator_campaigns: R('List creator campaigns', 'Lists the brand\'s creator campaigns with their payout model, budget used, creators, posts waiting for review, approved views, and money held, payable and paid. With campaignId, also that campaign\'s creators (with the participant ids the creator review takes), latest posts and payout batches, which is where payout status is read. It also says whether payouts through Hermoso are switched on and the fee. status filters the list. Read-only; no credits.'),
  update_creator_campaign: W('Change a creator campaign or its status', 'Changes a campaign\'s name, brief, budget (budgetUsd; once live only up), dates, caps, requirements, usage rights, visibility, hold days, sign-up page, and an affiliate program\'s commission (recurringMonths, repeatOrders), autoApprove, perk and perkDiscount (it creates, changes or switches off the affiliates\' real discount codes in the connected Shopify or Stripe). status: active (creators join and submit), paused (no new posts; tracking continues), closed (join link stops; approved earnings stay payable) or reopen; closing and reopening need confirm:true. A change to pay, hold or usage rights is a new terms version; applyToExisting offers it to creators who already joined or moves them all to it. visibility public lists the campaign in the creator marketplace; joinApproval open lets anyone with the link join without review; notifyCreators and affiliateEmails set whether Hermoso emails them. Closing a pool campaign splits its pool among the approved posts by views. No credits.'),
  preview_creator_campaign: R('Preview a campaign as creators see it', 'Returns short-lived (30-minute), brand-only preview links for each screen a creator sees: the join page, an invited creator\'s page, the creator\'s campaign view and the marketplace card (view). Unsaved settings can be passed in overrides to see a change before making it. Nothing in a preview can be joined, submitted or agreed to, and no creator record or email is created. Read-only; no credits.'),
  creator_campaign_link: W('Get a join link or invite a creator', 'Without displayName, returns a new open join link for the campaign (anyone with it can join; the previous open link stops working). With displayName (and optional email and accounts), invites one creator and returns their personal link, where they add accounts, submit posts and see earnings; a personal invite skips join approval. With creators (up to 25 rows, for example from the creator search), returns a personal link and a ready-to-send message for each; a creator already in the campaign is skipped. embed:true returns a widget, an iframe and a form address that put the sign-up on the user\'s own site. signup starts one creator\'s sign-up from their name, email and accounts, and returns the link where they agree and join. Hermoso sends nothing: the user shares the links. No credits.'),
  bulk_invite_creators: W('Invite many creators to a campaign', 'Invites up to 100 creators to a campaign at once (name, and optionally email, handle or profile link). Each gets a personal link and a ready-to-send message, returned in the reply; a personal invite skips join approval. Names already in the campaign are skipped. Hermoso emails none of them: the user sends the links. No credits.'),
  email_campaign_creator: W('Email a creator their invite or link', 'Emails one campaign creator, by participantId, from Hermoso\'s address, at the user\'s request: kind invite (the invite with their personal link) or link (a fresh personal link; the old one stops working). Needs the creator\'s email (email adds one). At most 3 emails a day to one creator, and it refuses a creator who unsubscribed. No credits.'),
  review_campaign_creator: W('Approve, suspend, move or remove a creator', 'Decides on one creator in a campaign, by participantId: approve or deny a creator waiting to join, suspend (their posts stop counting and payouts skip them) or reinstate one, or remove one (earnings already approved stay theirs). grant_retainer, with period (YYYY-MM), grants a retainer month that had fewer approved posts than the minimum, which adds that month\'s retainer to what the brand owes the creator. move (targetCampaignId) moves the creator to another campaign of the brand, only while no money touched them in this one: posts the new campaign accepts move too, undecided ones it does not accept are rejected with the reason, and the creator agrees to the new terms on their link (a preview first, then confirm:true). In an affiliate program, approving gives the creator a code and a tracked link, and Hermoso emails them a welcome unless affiliateEmails is off or they unsubscribed; where the program\'s discount is made in the connected Shopify or Stripe, approving or reinstating switches that code on, and suspending, denying or removing switches it off. No credits.'),
  list_campaign_posts: R('List submitted campaign posts', 'Lists posts creators submitted to the brand\'s campaigns: the views, likes, comments and shares each platform reports, how the views changed between readings, status and what each has earned, newest first. campaignId and status filter it (pending_review for the posts waiting for the user\'s decision); limit and offset page through. Read-only; no credits.'),
  review_campaign_post: W('Approve or reject a campaign post', 'Decides on one submitted post, by submissionId: approve (it earns under the campaign\'s payout model; earnings are held, then payable; where the user switched on automatic payouts for the campaign in the Hermoso app, they are paid from the money already put into the campaign after the hold), reject with a reason (its unpaid earnings are cancelled), request_changes (with what to change; atSecond points at a moment in the video), or comment. The creator sees it in the post\'s feedback thread and is emailed, unless they unsubscribed or the campaign has those emails off. taken_down records that a post came down early (a preview first, then confirm:true), cancels its unpaid earnings, and takes what was already paid for it back from the creator\'s next payouts in the campaign; restore undoes it. On a platform whose views Hermoso cannot read, accept_views approves the count the creator reported, keep_views keeps the last approved one and set_views sets it (views), and that count decides what the post earns. No credits.'),
  creator_campaign_report: R('Creator campaign report', 'One campaign\'s report, by campaignId: spend against budget, posts, approved views, cost per 1,000 views, each creator\'s own posts, views, earnings and payout status, alphabetical by name, and the newest posts. view ledger lists every money movement, newest first; view ad_results shows what the posts did as ads, per post. format csv returns it as CSV (rows creators or posts, money in US dollars) with a download link. No creator is rated or ordered by results. Read-only; no credits.'),

  list_pages: R('List hosted sites', 'Lists the brand\'s sites hosted on Hermoso: each site\'s name, status (live, preview, unpublished or taken down), live address, live version, file count and the sign-ups its forms collected. Read-only; no credits.'),
  get_page: R('Read one hosted site', 'Returns one hosted site: its live and preview addresses, every version, its files, and the sign-ups from its forms by version and A/B variant. With file (for example index.html, optionally with version) it returns that file\'s source as it was published, ready to edit and publish again. With platform (meta, google, tiktok, linkedin, microsoft, reddit, pinterest, snapchat, x or chatgpt) it returns the site address tagged with UTM parameters for an ad on that platform. Read-only; no credits.'),
  publish_page: W('Publish a site', 'Puts a page or small static site live at https://<name>.hermoso.page from files the user supplies. Hermoso writes none of the content; it adds the brand\'s Hermoso analytics tag (visits, sources, sign-ups and purchases) and a forms helper to each HTML page, and on the Free plan a small "Made with Hermoso" link to hermoso.ai (none on paid plans). name: 3 to 40 lower-case letters, digits and dashes. html becomes index.html, or files [{path, content}] holds up to 100 web files (base64 for binary, or {path, url} for a hosted file). A form marked data-hermoso-lead sends sign-ups to the lead list. Every file is public. live:false publishes a preview only. No credits for publishing.'),
  update_page: W('Change a published site', 'Changes a site published on Hermoso hosting. files [{path, content | url}] adds or replaces only those files and keeps the rest; remove [paths] deletes files; html replaces index.html; replace:true publishes exactly the files sent. On the Free plan each HTML page keeps a small "Made with Hermoso" link. The change goes live at once, unless live:false keeps the live site as it is. Each change is a new version with its own preview link. setLive <version> makes that version live. abTest {version, split} shows that version to split% of visitors and the live one to the rest; abTest:false ends the test. badge:false takes the Made with Hermoso link off on a paid plan, and cookieBanner switches a cookie banner and privacy page on or off. No credits.'),
  rollback_page: W('Roll a site back', 'Puts a hosted site back on an earlier version: with no version, the version that was live before the current one (a second call undoes the rollback); version names one. The site\'s files and server code go back; its database rows, uploads and settings do not. No credits.'),
  unpublish_page: W('Take a site offline', 'Takes a hosted site offline: its live address and every preview link answer that it is not published, including for ads that point at it. Its versions are kept, so it can be made live again. confirm:true is required. No credits.'),
  audit_page: R('Check a site\'s search basics', 'Checks a hosted site for search and sharing basics: title, description, headings, image alt text, viewport, canonical link, Open Graph tags, structured data, broken links, favicon and llms.txt. Each finding says what to change. Read-only; the files it reads count toward the site\'s hosting usage.'),
  find_domain: R('Check domain availability', 'Checks whether domain names can be registered through Hermoso and what each costs in dollars for the first year and each renewal. names takes full names (yourbrand.com) or one brand word, which is tried across .com, .co, .io and .app and with get and try prefixes. It reserves and buys nothing; a domain is bought in the Hermoso app. Read-only; no credits.'),
  list_domains: R('List the account\'s domains', 'Lists the domains this account registered through Hermoso: status, expiry date, renewal price, whether auto-renew is on, and the card on file for renewals. Read-only; no credits.'),
  connect_domain: W('Connect a domain the user owns', 'Serves a hosted site on a domain the user already owns, on a subdomain such as www.brand.com or go.brand.com (a bare root domain cannot take the record; it is redirected to www at the DNS host). Returns the one DNS record (a CNAME) to add at the user\'s DNS host; the HTTPS certificate is issued once the record resolves, and the site then goes live there. Needs a paid Hermoso plan or a funded balance. No credits.'),
  domain_status: R('Check a connected domain', 'Reports whether a connected domain serves its site yet: waiting for the DNS record (with the record to add), certificate being issued, live, or what went wrong. Read-only; no credits.'),
  disconnect_domain: W('Disconnect a domain', 'Stops a connected domain serving its site; the site\'s hermoso.page address keeps working. confirm:true is required. No credits.'),
  list_dns_records: R('List DNS records', 'Lists the DNS records on a domain registered through Hermoso: type, name, value and id, and which records Hermoso keeps for the site or the email forwarding. Read-only; no credits.'),
  set_dns_record: W('Add or change a DNS record', 'Adds a DNS record to a domain registered through Hermoso, or changes one by id: a TXT record to verify a service, MX for a mail provider, a CNAME or A record for another tool, or CAA. name is @ for the domain itself or a subdomain. Records that serve the site or the email forwarding are refused. No credits.'),
  delete_dns_record: W('Delete a DNS record', 'Deletes one DNS record, by id, on a domain registered through Hermoso. confirm:true is required. No credits.'),
  set_email_forwarding: W('Forward email on a domain', 'Forwards mail sent to an address on a domain registered through Hermoso to an existing email address: alias (for example hello, or * for every address) and to (that address). Its owner confirms once by email before forwarding starts. remove:true with confirm:true stops it. No credits.'),
  start_payments_onboarding: W('Start payments setup', 'Starts Hermoso Payments for this brand, so its hosted sites can take card payments without a Stripe account of their own. An AI model run by Hermoso AI first checks the business against Stripe\'s prohibited and restricted business list (a small credit charge), then a Stripe seller account is created for the brand and the reply carries Stripe\'s own onboarding link, where the user enters identity and bank details with Stripe. country is where the business is registered. Sellers pay Stripe\'s fees plus 3%, and money reaches the bank 31 days after each sale. Paid plans only. No money moves in this step.'),
  payments_status: R('Payments status', 'Reports whether Hermoso Payments is ready for this brand, what Stripe still needs, which sites use it, any block or suspension, and the fee and payout terms. Read-only; no credits.'),
  list_site_payments: R('List payments taken on the sites', 'Lists payments customers made on the brand\'s hosted sites through Hermoso Payments: amount, product, buyer, status and fees. name limits it to one site and status filters it. Read-only; no credits.'),
  set_site_payments_mode: W('Choose how a site takes payments', 'Sets how one hosted site takes payments: mode hermoso uses Hermoso Payments (an AI model run by Hermoso AI first checks the products the site lists, a small credit charge); mode own uses the owner\'s own Stripe account, whose key is saved in the Hermoso app. The site\'s checkout code works the same in both modes. No money moves.'),
  site_logs: R('Read a site\'s server logs', 'Returns a hosted site\'s server-code logs: console output, uncaught errors with their stack, and one line per request with status and time, newest last. hours (default 24, up to 72), level (error, warn, request or all), contains (text to match) and limit (up to 500) narrow it. Read-only; no credits.'),
  list_site_users: R('List a site\'s signed-up users', 'Lists the people who created an account on a hosted site through its built-in sign-in: email, id, sign-up time, whether disabled, and whether they use a password or Google sign-in. search matches part of an email; limit (up to 200) and offset page through. Read-only; no credits.'),
  list_site_usage: W('Hosting usage this month', 'Reports this month\'s hosting usage for each hosted site: requests and bytes served, bytes stored, publishes and form sign-ups, the credits they come to, and the monthly cap. For the current month it also runs the regular hosting check, which can charge credits for the next hosting block that is due, pause sites when the cap or the balance is reached, and resume them when it no longer is. The report itself uses no credits.'),
  set_site_spend_cap: W('Set a monthly hosting cap', 'Sets a monthly credit cap on the account\'s hosting usage: the owner is emailed at 80%, and at 100% every hosted site answers that it is paused until the cap is raised or removed, or the month turns. monthlyCredits null removes the cap. No credits.'),
  hermoso_tag_report: R('Site visits, sign-ups and revenue by source', 'Reports what the Hermoso tag recorded on the brand\'s website: visits, then leads, purchases and revenue, grouped by channel (default), source, medium, campaign, post, ad or landing page. Money stays in each currency, days are UTC, bots are excluded and counted, and test events are reported apart from the totals. from and to (YYYY-MM-DD) or days (up to 92) set the window. Read-only; no credits.'),

  ai_search_visibility: A('AI search visibility check', "Measures a brand's AI search visibility (AEO). It puts 1 to 10 buyer questions, or 8 drafted from the brand profile, to AI engines with live web search (ChatGPT, Perplexity and Gemini among them) and records for each answer whether the brand is named or recommended, its position, the competitors named and the URLs cited, including the brand's own site. engines picks a subset. Answers come from each engine's API and approximate the consumer apps. An engine that fails is reported as failed and left out of the rates. For the brand's own site in Search Console, Google AI Overviews and AI Mode clicks and impressions are added. The result is saved to the brand's AI search history. Uses Hermoso credits, each answer at its real cost; dryRun:true returns the estimate and runs nothing."),
  ai_search_visibility_history: R('AI search visibility history', "Returns the brand's saved AI search visibility results: the mention, recommendation and citation rate per engine for each past check, oldest first, the weekly check's settings, and the last check in full. Read-only; no credits; it never runs a check."),
  set_ai_search_watch: W('Set the weekly AI search check', "Turns the brand's weekly AI search visibility check on or off and sets its questions and engines; each weekly result is added to the history. Only what is passed changes, and turning it off keeps the history. Saving uses no credits; each weekly check uses Hermoso credits at its real cost, and dryRun:true returns that estimate and saves nothing. runNow:true runs the first check now."),
  audit_url: R('SEO and AI search audit of any page', 'Runs an SEO and AI search audit of any public web page, wherever it is hosted: title, description, canonical, hreflang, headings, indexability (meta robots, X-Robots-Tag, the robots.txt rule for that path and which search and AI crawlers may read it), sitemap, llms.txt, JSON-LD validity and the schema types to add, Open Graph, image alt text, internal links, page weight and how quotable the page is. Returns a score and a fix list ordered by priority. Read-only; no credits.'),
  generate_llms_txt_and_schema: A('Write llms.txt and structured data', "Writes an llms.txt and JSON-LD structured data for a site from its own pages (the home page and a few key pages robots.txt allows) and, for the brand's own site, its profile: Organization or LocalBusiness and WebSite, FAQPage only from questions answered on a page, Product only where a page states a price. Types the site already has are not repeated. Returns the files, the install steps for the site's platform, and a filesId; putting them on the site is a separate step. Reading the site uses no credits; the writing step uses Hermoso credits."),
  apply_llms_txt_and_schema: W('Put llms.txt and structured data on a site', "Applies the files behind a filesId where an API allows it: a site hosted on Hermoso gets llms.txt and the structured data as a new version (the previous version stays one rollback away), and IndexNow and the Search Console sitemap are then notified; a linked WordPress site gets the site-wide structured data in a footer block, read back and undone if WordPress strips it. Shopify, Webflow, Wix and other platforms offer no API for these files, so it returns the files and that platform's install steps. confirm:true is required. No credits."),
  seo_keyword_research: R('SEO keyword research', "Finds SEO keywords with real search demand for a seed topic (seed, or up to 10 seeds) from the brand's connected accounts and its own site, grouped into topic clusters: Google Keyword Planner volumes when a Google Ads account is connected, Bing search counts when Bing Webmaster Tools is connected, the queries the site already appears for in Search Console, and topics from the site's sitemap. Every number says which of those it is, and each source is reported as used, empty, not connected, failed or skipped, never as zero. Intent per keyword is inferred from its words. country and language set the market. Read-only; no credits."),
  seo_content_brief: A('Write an SEO content brief', "Writes and saves an SEO content brief for one keyword, with an AI model run by Hermoso AI: search intent, title options, meta description, slug, an H2/H3 outline, questions to answer (each marked with where it came from), self-contained answer passages, the schema.org types to add, internal links from the brand's own sitemap, gaps in the pages compared and a word-count range. It first reads the brand's Search Console queries for the keyword, its related pages, and the competitorUrls passed or matching pages from the competitors in the brand profile, which are not Google's top results, as the brief says. Returns a briefId. Uses Hermoso credits."),
  write_and_publish_seo_post: W('Write an SEO blog post and publish it once approved', "Writes a blog post in the brand's voice. draft (default): an AI model run by Hermoso AI writes it from briefId, or keyword after a brief, and publishes nothing (Hermoso credits). revise saves the user's own edits as written; publish (draftId and approvalCode, after the user's yes) puts it live on its destination (the connected WordPress, Shopify, Webflow or Wix blog, or a Hermoso-hosted site; export returns the files instead) with nothing added but, on a Free-plan Hermoso-hosted site, a small \"Made with Hermoso\" link; track follows a post the user published (url); discard drops a draft. Then the URL goes to IndexNow, Search Console and Bing where verified, rechecked on day 7, 28, 90."),
  seo_post_performance: A('How the SEO posts are doing in search', "Lists the brand's SEO posts with each one's status, address and its day 7, 28 and 90 readings: Search Console impressions, clicks, average position, top queries, the numbers inside Google's AI features (AI Overviews, AI Mode) and Google's index status. id picks one post, and refresh:true with id takes a reading now from the site's own Search Console quota and saves it with the others. A reading that could not be taken says why; it is never shown as zero. No credits."),
  connect_page_to_search_console: W('Put a hosted site on Search Console', 'Adds a site hosted on Hermoso to the connected Google Search Console, serves its verification file (verificationFile: the google...html name Search Console shows under ownership verification), and once verified submits the sitemap and reads coverage and the top searches. siteUrl defaults to the custom domain, else the hermoso.page address. No credits.'),
  post_to_wordpress: W('Publish a WordPress blog post', 'Creates a post on the connected WordPress site: title (required) and text (plain text or light markdown becomes WordPress blocks; HTML is sent as written), with status publish (default), draft, pending, private or future with a date, which WordPress schedules itself. The first image becomes the featured image and other images are placed in the body; categories and tags take names or ids, and a name the site lacks is created and named in the reply. excerpt and slug are optional. An over-long title is refused, never cut. Returns the post and its address. No credits.'),
  post_to_webflow: W('Publish a Webflow blog post', "Creates an item in the connected Webflow site's blog collection: title (required) and text (plain text or light markdown becomes rich text; HTML is sent as written), mapped onto the collection's own fields (slug, body, summary, cover image, search title and description where they exist). A part the collection has no field for is refused by name, never dropped. status publishes it or keeps it as a draft. Returns the item and its address. No credits."),
  post_to_wix: W('Publish a Wix blog post', "Creates a post on the connected Wix site's blog: title (required, up to 200 characters) and text (plain text or light markdown becomes Wix rich content), with status publish (default), draft, or scheduled with a future date, which Wix schedules itself. The first image becomes the cover; tags and categories take names, and one the blog lacks is created. Over-long fields are refused, never cut. Returns Wix's own copy of the post with its address once live. No credits."),
  search_console_url_inspection: R('Check whether Google has indexed a page', "Reads Google's live index status for one URL inside a Search Console property (siteUrl and inspectionUrl): the index verdict, coverage state, whether robots.txt allows it, the canonical Google chose against the one the page declares, the last crawl time and crawler, and rich-result and mobile verdicts. Google allows 2,000 inspections a day per property, from the site's own quota. Read-only; no credits."),
  submit_search_console_sitemap: W('Submit a sitemap to Google', "Submits a sitemap to a Search Console property: siteUrl and feedpath, the sitemap's full URL. Resubmitting one already registered notifies Google again. The reply is read back from Google: whether the sitemap is registered, whether it has been processed, and its errors and warnings. No credits."),
  submit_indexnow: W('Tell IndexNow search engines that pages changed', 'Notifies the IndexNow search engines (Bing, Yandex, Naver, Seznam.cz and Yep, in one submission) that pages on host were added, updated or deleted. Google does not take part in IndexNow. The key belongs to the site: key is the IndexNow key already published as a text file on the site, and Hermoso checks that file before submitting; keyLocation names it when it is not at the site root. urls are full URLs on host. No credits.'),
  bing_webmaster_traffic: R('Bing clicks and impressions', "Reads Bing clicks and impressions over time for a Bing Webmaster Tools site (siteUrl): the whole site (mode site, the default), one page or every page under a directory (mode page or directory, with url). Bing's index is also what Copilot and ChatGPT web search read. Read-only; no credits."),
  submit_bing_webmaster_urls: W('Submit URLs to Bing for indexing', "Submits new or changed URLs on a Bing Webmaster Tools site (siteUrl, urls) for Bing to crawl. The site's daily quota is read first and a batch that would exceed it is refused with the real number, never half-submitted; Bing takes at most 500 per batch. The reply reports Bing's quota counter before and after. No credits."),
  find_leads: AP('Find companies showing a reason to buy now', 'Searches public sources for companies showing a buying signal: new ads on Meta or LinkedIn, hiring for a role, funding news, web pages, or posts on Reddit, Threads, TikTok and YouTube asking for something or complaining about a competitor. It takes a description of who the user sells to, or keywords and competitors, or signals. Each row is a company with its own website and the post, ad or page that is the signal, with its link and date; individual posters come back apart. A company already on the lead list or the do-not-email list is marked. It contacts nobody and adds nobody to a list. saveAs saves the search and the companies it found in the workspace, under that name. Uses Hermoso credits, about 1 per lookup and never more than maxCredits (default 10); dryRun:true returns the estimate and runs nothing.', { 'directory-email': { saveAs: 'a name for this search: the search and the companies it found are kept in the workspace under it' } }),
  search_companies: AP('Find companies for a prospect list', 'Finds real companies that match a description, industry, country, size or keywords: each with its own website, country, a size hint, what its site says it does, the ad pixels and platforms its homepage carries and its signals (hiring, new ads, funding). Only companies whose website was found come back, sorted by fit, marked when already on the lead list or the do-not-email list. It contacts nobody and adds nobody to a list. saveAs saves the search and the companies it found in the workspace, under that name. Uses Hermoso credits, about 1 per lookup under maxCredits (default 10); dryRun:true returns the estimate and runs nothing.', { 'directory-email': { saveAs: 'a name for this search: the search and the companies it found are kept in the workspace under it' } }),
  find_company_contacts: R('Find the address a company publishes', "Reads a company's own website (home, contact and about pages) for the email addresses it publishes for contact, such as hello@ or sales@, each with its role, the page it was found on and the date. It never guesses an address from a name, never tests a mail server and never looks people up elsewhere. A page that says no solicitation is flagged and that company is left out. Takes companies (up to 5 a call), one domain, or a search and its rows. A site that could not be read is reported as not read, never as no address. It adds nobody to a list. Read-only; no credits."),
  verify_emails: A('Check addresses before sending', 'Checks email addresses without sending anything: each comes back valid, invalid, risky or unknown with the reason (badly formed, a domain that takes no email, a throwaway mailbox, a role address such as info@, a mistyped domain with the fix). Takes a list of addresses, leads or contacts, or every one on the list; up to 500 answer at once and larger lists run in the background. The result is saved on each lead or contact. No credits.'),
  add_email_leads: A('Add people to the lead list', 'Adds people to the brand\'s email lead list (up to 500 a call): email, name, company and any other column, which becomes a merge field, or a Google Sheet\'s rows. An address already on the list is updated, and one marked unsubscribed, bounced or do not contact stays that way. A basis column records why each person may be emailed: a customer, opted in, or a business address the company publishes openly. More than one address needs listConfirmed: true, which states that the addresses were not bought or rented and each person asked to hear from the sender or has a published business address with a relevant message; bought or rented lists are not allowed. Each new lead\'s company website is read once for a fact about the company, unless facts is false, and verify:true checks the addresses. It sends nothing and starts no sequence; people on the list are emailed only once they are put into one. No credits.'),
  list_email_leads: R('List the leads', "Lists the brand's email leads: each address, name, company, extra fields, status (active, replied, unsubscribed, bounced, do not contact), the label of their last reply, their sourced company fact and where they are in each sequence. Filters by status or search, with counts per status. Read-only; no credits."),
  update_email_lead: W('Change a lead', 'Changes one lead, by email or id: name, company, note, extra fields, basis (why this person may be emailed), time zone, or status. Setting the status to replied, unsubscribed, bounced or do not contact stops every sequence for that address at once, and the last three make every later email to it refused. Setting it back to active allows emails to that address again, unless it is on the do-not-email list, and restarts no sequence. It sends nothing. No credits.'),
  stop_email_lead: W('Stop the emails to one lead', "Stops the emails to one lead, and any texts or chat messages its sequences hold, by email or id, with a reason: replied (they answered some other way), unsubscribed (every later email to them is refused), bounced (the address does not work), or stopped (taken out of one sequence, or of every sequence). The first three are written on the lead and end every sequence they are in. No credits."),
  save_email_sequence: W('Write or change an email sequence', 'Creates or edits a sequence of one-to-one messages sent from the brand\'s own accounts: a first message, then follow-ups days later, with merge fields such as {{first_name}} (an email is never sent with one empty). Steps send email from the brand\'s mailbox, with any attached files, or send texts, WhatsApp, Instagram, Messenger, iMessage, RCS, Telegram, LINE, X, Bluesky or Slack messages from its connected accounts. Saving a new sequence sends nothing and starts nobody. Editing one with people in it changes what they are sent next, and its status pauses or resumes sending. A reply by email, text, RCS, WhatsApp, Instagram, Messenger, iMessage or LINE stops the sequence; one on Telegram, Bluesky or Slack is looked for before the next step there; for X use stop_email_lead. onReply moves a person who replies into another sequence, which then sends to them. stopCompanyOnReply stops their colleagues\' messages too. With review, every message, text and chat included, waits as a draft until it is approved; without it, they are sent with no further approval. hubspot writes the replies, their labels and the leads to the brand\'s HubSpot. It also sets the sending window, time zone, daily limit and slow start. No credits.'),
  list_email_sequences: R('List the email sequences', "Lists the brand's email sequences and their state: how many people are active, held, replied, bounced, unsubscribed, stopped and finished, how many wait at each step, what goes out next and when, and today's pace. With an id: its steps and each person's row (step, next send time, what was sent, why it is held, their reply). Read-only; no credits."),
  enroll_email_leads: W('Start a sequence for chosen leads', 'Puts leads into a sequence so it starts sending to them: the sequence id and the leads, or every active lead not yet in it. This sends real email to real people, and any texts or chat messages the sequence\'s steps hold. The first one goes out inside the sending window at the sequence\'s pace and the follow-ups are sent on their days with no further approval, unless the sequence holds them for review. dailyCap and ramp change the pace of the whole sequence. A lead that is unsubscribed, bounced, do not contact, already in it or missing a merge field is skipped, with the reason. listConfirmed: true is required: the addresses were not bought or rented, and each person asked to hear from the sender or has a published business address. verify:true checks the addresses first and leaves out the invalid ones. No credits.'),
  set_email_sequence_status: W('Pause or resume a sequence', 'Pauses a sequence (nothing is sent and every person keeps their place) or resumes it (people continue from where they were, inside the sending window, so resuming sends real email and any other messages its steps hold). No credits.'),
  email_pipeline: R('How the email sequences are doing', 'Reports, for each sequence, how many people were enrolled, emailed and replied, and how the replies break down: interested, not interested, out of office, wrong person, unsubscribe requests, bounces, automatic, other, or not labelled yet. Read-only; no credits.'),
  list_email_drafts: R('Emails waiting for review', "Lists the emails, texts and chat messages a sequence set to review is holding for approval: each draft's id, the person, the sequence and step, the mailbox it will go from, the subject and the exact body. The words come from the brand's own sequence and the person's own fields. Read-only; no credits."),
  review_email_drafts: W('Approve or skip emails waiting for review', 'Acts on emails, texts and chat messages a sequence is holding for review, chosen by id or all of them (optionally in one sequence): approve (it goes out at the next run inside its sending window; with one draft, edited subject or body words are sent instead), skip (this email is not sent and the person carries on with the sequence) or stop (the person leaves the sequence). Approving sends real messages to real people. No credits.'),
  draft_email_reply: A('Draft an answer to a reply', "An AI model run by Hermoso AI writes a draft answer to one reply in the brand's voice, from the thread, the brand profile and the sequence's offer; anything it cannot know, such as a price or a time, is left in square brackets. guidance is a note on what to say. The draft is never sent on its own: it waits as a draft to be sent, edited or discarded. Uses Hermoso credits, about 5 a draft."),
  list_reply_drafts: R('Drafted answers to replies', "Lists the drafted answers to replies: each draft's id, who it answers, what they wrote, the label of their reply and the draft's words. status picks pending (the default), sent, discarded or all. Read-only; no credits."),
  review_reply_draft: W('Send, edit or discard a drafted answer', 'Acts on one drafted answer: send (it is emailed in the same thread from the mailbox the reply reached, to the person who wrote or the to, cc and bcc addresses given, with edited words if given), edit (the new words are saved and it keeps waiting) or discard. Sending reaches a real person. No credits.'),
  label_email_reply: W('Label what a reply means', 'Sets what one or more replies mean: interested, not interested, out of office, wrong person, unsubscribe, automatic or other; auto has the rules and, where they cannot tell, an AI model run by Hermoso AI label them (0.1 credit a reply). The label changes what is sent next: out of office pauses the person and their emails resume after the return date or resumeAt; interested, not interested, wrong person and other stop their sequences; unsubscribe also adds them to the do-not-email list. Where a sequence stops a whole company on a reply, their colleagues\' emails stop too. Where the sequence or the brand writes replies to HubSpot, the reply and its label are written there. It sends no email itself.'),
  set_email_sender: W('Set the sender name and postal address', "Sets the sender identity every sequence email carries at its end: sender name, company and a full postal address, plus an optional booking page link offered in drafted answers. No sequence starts without them. Called with nothing, it returns what is set and how the footer reads. The footer also carries an unsubscribe link Hermoso adds, which cannot be removed. It sends nothing. No credits."),
  list_hubspot_contacts: R('HubSpot contacts', "Lists contacts from the brand's own HubSpot, newest first (email, name, lifecycle stage, lead status, created date, original source), or finds them by email, first name or last name. Needs HubSpot connected in the Hermoso app. Read-only; no credits."),
  sync_email_replies_to_hubspot: W('Put labelled replies into HubSpot', "Writes labelled email replies to the brand's own HubSpot: each person becomes a contact (created, or updated by email), the reply is logged as an incoming email on the contact, and the label sets the contact's lead status. Running it again never makes a second copy, and automatic replies and bounces are never sent. Takes one reply, several, or one sequence. Needs HubSpot connected in the Hermoso app. No credits."),
  find_meta_audiences: R('Look up Meta targeting ids', 'Looks up the ids a Meta ad set targets: interests and behaviours (with audience size), places (countries, regions, cities, postal codes), languages, employers, job titles and schools. type selects what is searched and q the words. Read-only; no credits.'),
  preview_meta_ad: R('Preview a Meta ad by placement', 'Returns Meta\'s own preview links for an existing ad (adAccountId and adId) or creative, per placement (Facebook and Instagram feed, Stories, Reels and others), so the ad can be seen as people will see it before it runs. The links last 24 hours. Read-only; no credits.'),
  create_meta_campaign: W('Create a Meta campaign (paused)', 'Creates a campaign on a connected Meta ad account (adAccountId) with a name and objective, and optionally a daily budget in the ad account\'s own currency and a bid strategy. It is always created PAUSED and spends nothing until it is switched on. Special ad categories (credit, employment, housing, politics) are declared with specialAdCategories.'),
  create_meta_adset: W('Create a Meta ad set (paused)', 'Creates an ad set on an existing Meta campaign: audience (targeting, or a saved audience), budget in the ad account\'s currency, schedule, placements, bidding and the conversion event it optimizes for. Created PAUSED and read back from Meta; it holds no ads until one is added to it.'),
  create_meta_ad: W('Build a Meta ad (paused)', 'Builds a Meta ad from creative the user supplies (imageUrl, imageUrls, videoUrl, a carousel of cards, or an existing post to boost), with its text, headline, link and button. It creates the campaign, ad set and ad together, or adds to an existing campaign or ad set. Everything is created PAUSED and read back from Meta; nothing spends until the campaign is switched on.'),
  update_meta_object: WP('Edit a Meta campaign, ad set or ad', 'Changes an existing Meta campaign, ad set or ad (objectId): its name, daily or lifetime budget, bid strategy and bid, end time, targeting, the conversion event and attribution an ad set optimizes for, or an ad\'s creative, text, headline, link, button and UTM tags. Meta\'s refusal of a change on a delivering object is passed on in its own words. On an object that is switched on, a change to the budget, bid, schedule, targeting or creative applies to live ads and real ad spend at once. On/off is a separate tool here.', {
    'directory-ads-manager': { confirm: 'true when the change is to the budget, bid, schedule, targeting, conversion event, attribution or creative of an object that is switched on.' },
  }),
  set_meta_campaign_status: W('Switch a Meta campaign on or off', 'Switches a Meta campaign on (ACTIVE) or off (PAUSED). Switching on starts real ad spend on the ad account at the campaign\'s budget; pausing stops it.'),
  delete_meta_object: W('Delete a Meta campaign, ad set or ad', 'Permanently deletes a Meta campaign, ad set or ad (objectId, adAccountId). Deleting a campaign also deletes every ad set and ad under it, and deleting an ad set deletes its ads; each is read back and the reply lists exactly what went. confirm:true is required, and confirmChildren when ads or ad sets sit under it.'),
  find_google_ads_locations: R('Look up Google Ads locations', 'Turns a place name (a country, region, city or postal code) into the location target ids Google Ads uses, with each one\'s type and reach, so a campaign targets exactly the place meant. Read-only; no credits.'),
  create_google_ads_campaign: W('Create a Google Ads campaign (paused)', 'Creates a Search or Display campaign on a connected Google Ads account (customerId) with a daily budget in the account\'s currency, bidding, locations, languages and dates, and optionally its first ad group, ad and keywords in the same call. It is always created PAUSED and spends nothing until it is switched on. dryRun:true validates with Google and creates nothing.'),
  create_google_ads_ad_group: WP('Add a Google Ads ad group', 'Adds an ad group to an existing Google Ads campaign (campaignId), with an optional maximum cost per click, ad and keywords. It is always created PAUSED and read back from Google; switching it on is a separate step.', { 'directory-ads-manager': { confirm: 'not needed here: nothing is created switched on' }, 'directory-suite': { confirm: 'not needed here: on this connection it is always created paused' } }),
  create_google_ads_ad: WP('Create a Google Ads ad', 'Creates an ad in a Google Ads ad group (adGroupId): a responsive search ad (3 to 15 headlines, 2 to 4 descriptions, final URLs) or, on a Display campaign, a responsive display ad with the images, logo and business name the user supplies. It is always created PAUSED and read back from Google.', { 'directory-ads-manager': { confirm: 'not needed here: nothing is created switched on' }, 'directory-suite': { confirm: 'not needed here: on this connection it is always created paused' } }),
  add_google_ads_keywords: W('Add Google Ads keywords', 'Adds keywords, or negative keywords that block a search term, to a Google Ads ad group (adGroupId). Each has text and a match type (exact, phrase or broad), and each is read back from Google. Under a live campaign and ad group, new keywords can start spending, and the call says so first.'),
  set_google_ads_budget: W('Set a Google Ads daily budget', 'Creates a daily budget, or changes an existing budget\'s daily amount (budgetResourceName), in the account\'s own currency. Raising the budget of a live campaign raises real spend at once.'),
  set_google_ads_status: WP('Switch a Google Ads campaign, ad group, ad or keyword on or off', 'Switches a Google Ads campaign, ad group, ad or keyword on (ENABLED) or off (PAUSED). level and the matching ids say which object (an ad needs adGroupId and adId; a keyword needs adGroupId and keywordId). Switching on starts real ad spend; pausing stops it. Removal is a separate tool here.', {
    'directory-ads-manager': { status: 'ENABLED (switch on: starts real ad spend) or PAUSED (switch off).', confirm: 'true to switch on (starts real ad spend).' },
  }),
  delete_google_ads_object: WP('Remove a Google Ads campaign, ad group, ad or keyword', 'Permanently removes a Google Ads campaign, ad group, ad or keyword. Google has no undo: a removed object cannot be switched on again. When the object has children, is live or has spent, the call first reports its exact name and child count, and the removal runs only when both are sent back.', {
    'directory-ads-manager': { level: 'what to remove: campaign (default), adGroup, ad or keyword.' },
  }),
  list_tiktok_ads_accounts: R('List TikTok advertiser accounts', 'Lists the TikTok advertiser accounts this connection can act on: id, name, currency, time zone and status. Every other TikTok tool here takes one of these advertiser ids. Read-only; no credits.'),
  list_tiktok_ads_identities: R('List TikTok ad identities', 'Lists the identities on a TikTok advertiser account: the TikTok accounts an ad may appear as. A TikTok ad has no default identity, so every new ad names one of these. Read-only; no credits.'),
  upload_tiktok_ads_creative: A('Upload a creative to a TikTok ad account', 'Puts a video or image the user supplies, given as a public https URL, onto a TikTok advertiser account and returns the video or image id an ad needs. It creates no ad and spends nothing.'),
  create_tiktok_ads_campaign: W('Create a TikTok campaign (paused)', 'Creates a campaign on a TikTok advertiser account with a name, an objective and a budget in the account\'s currency. TikTok creates campaigns switched on by default; Hermoso always creates it switched OFF, so it spends nothing until it is switched on.'),
  create_tiktok_ads_ad_group: W('Create a TikTok ad group (switched off)', 'Creates an ad group under an existing TikTok campaign: locations, placements, audience (ages, genders, languages, interests), optimization goal, bidding, budget and schedule, and an optional pixel and conversion event. It is always created switched OFF; TikTok\'s refusal names any field it needs.'),
  create_tiktok_ads_ad: W('Create a TikTok ad (switched off)', 'Creates an ad under an existing TikTok ad group from a video or images already on the ad account, with its identity, text, button and landing page. It is always created switched OFF, and TikTok reviews every ad before it can show.'),
  set_tiktok_ads_status: WP('Switch TikTok campaigns, ad groups or ads on or off', 'Switches TikTok campaigns, ad groups or ads (level, ids) on (ENABLE) or off (DISABLE). Switching on starts real ad spend at the next auction; switching off stops it. Removal is a separate tool here.', {
    'directory-ads-manager': { status: 'ENABLE (switch on: starts real ad spend) or DISABLE (switch off).', confirm: 'true to make the switch.' },
  }),
  set_tiktok_ads_budget: W('Set a TikTok budget', 'Changes the budget of a TikTok campaign or ad group (level, id) in the advertiser\'s own currency. On a campaign that is switched on, a higher budget raises real spend. confirm:true is required.'),
  delete_tiktok_ads_object: W('Delete TikTok campaigns, ad groups or ads', 'Permanently removes TikTok campaigns, ad groups or ads (level, ids). TikTok has no undelete. confirm:true is required.'),

  list_shopify_stores: R('List the connected Shopify store', 'Lists the Shopify store this brand works with (connected in Hermoso or installed from the Shopify App Store): its address, whether the Hermoso app is still installed, any permissions the store has not approved yet, and the admin link where the owner approves them. Read-only; no credits.'),
  list_shopify_products: R('List Shopify products', 'Lists the products on the connected Shopify store, newest-updated first: id (gid://shopify/Product/…), title, description, price, images and storefront address. limit and cursor page through them. Read-only; no credits.'),
  list_shopify_orders: R('List Shopify orders', 'Lists orders on the connected Shopify store, newest first: number, date, total, payment and fulfilment status, discount codes used, the visit source and UTM tags before the order, and the buyer\'s name and email. Default window is the last 30 days; days or from/to change it (Shopify allows the last 60). Filters: status, financialStatus, discountCode, includeTest. id returns one order in full with its line items and landing page. Read-only; no credits.'),
  shopify_sales_report: R('Shopify sales report', 'Reports sales on the connected Shopify store over a period (days or from/to; default 30 days, up to 60): order count and sales after returns, with cancelled and test orders counted apart, broken down by discount code, by UTM source, medium and campaign, and by Shopify\'s traffic source. It also separates the orders that used codes or campaigns Hermoso recorded; codes and campaigns add more to credit. Amounts are in the store\'s own currency. Read-only; no credits.'),
  list_shopify_discount_codes: R('List Shopify discount codes', 'Lists the discount codes on the connected Shopify store, newest first: the code, what it takes off, minimum purchase, start and end, use limit, times used (can lag a few minutes) and status (ACTIVE, SCHEDULED or EXPIRED). status filters by state and search matches the title; cursor pages. Read-only; no credits.'),
  list_shopify_locations: R('List Shopify stock locations', 'Lists the stock locations (warehouses, shops) of the connected Shopify store: id, name, whether it is active and whether it fulfils online orders. includeInactive adds deactivated ones. Read-only; no credits.'),
  get_shopify_inventory: R('Read Shopify stock levels', 'Reads stock on the connected Shopify store per variant and location: available, on hand, committed to orders and incoming. It takes productId (every variant of a product), variantId or sku. Read-only; no credits.'),
  list_shopify_blogs: R('List Shopify blogs', 'Lists the blogs on the connected Shopify store, each with its id and handle; the id is the blog an article is written into when the store has several. Read-only; no credits.'),
  list_shopify_articles: R('List Shopify blog articles', 'Lists the blog articles on the connected Shopify store, most recently changed first: published, scheduled and drafts, each with its id, status, title and public address. blog and search narrow the list; limit and cursor page. Shopify keeps no view counts on articles. Read-only; no credits.'),
  get_shopify_article: R('Read a Shopify blog article', 'Reads one blog article (articleId) back from the connected Shopify store: title, status, public address, excerpt, body, tags and search title and description, as Shopify stores them. Read-only; no credits.'),
  get_shopify_cart_recovery: R('Read abandoned-checkout recovery status', 'Reads this brand\'s abandoned-checkout recovery on the connected Shopify store: its saved settings, whether Shopify is sending checkout and order events right now, and the last 30 days of checkouts, abandoned carts, recoveries sent, carts recovered, recovery rate and recovered revenue. Read-only; no credits.'),
  shopify_cart_recovery_report: R('Abandoned-checkout recovery report', 'Reports abandoned-checkout recovery on the connected Shopify store over days (default 30, up to 90): checkouts, abandoned, recoveries sent, recovered, recovery rate and recovered revenue, then one row per checkout with its status (waiting, sent, recovered, completed, no_contact, skipped, failed), cart, contact and resulting order. status filters the rows; limit up to 100. Read-only; no credits.'),
  list_shopify_marketing_activities: R('List Shopify marketing activities', 'Lists the marketing activities recorded in the connected store\'s Shopify > Marketing (by Hermoso and other apps), newest first: title, tactic, channel, status, UTM tags, budget, ad spend, dates and remoteId. remoteId or a Shopify search query filters; cursor pages. Read-only; no credits.'),
  post_to_shopify_blog: W('Write a Shopify blog article', 'Creates a blog article on the connected Shopify store: title (required) and text (plain text or light markdown becomes HTML), with status publish (default), draft, or scheduled with a future date. Optional: blog (when the store has several), newBlogTitle (creates a new blog on the store and puts the article in it), excerpt, slug, tags, author, seoTitle, seoDescription, imageUrl/imageUrls (the first becomes the featured image), altText and videoUrl. Returns Shopify\'s own copy of the article with its public address once published. No credits.'),
  update_shopify_article: W('Edit a Shopify blog article', 'Changes an existing blog article (articleId) on the connected Shopify store: title, text, excerpt, tags, author, slug (redirect:true keeps the old address working), featuredImageUrl and altText, seoTitle and seoDescription, the blog it sits in, or its status (publish, draft, or scheduled with a future date). Only the fields given change. Returns Shopify\'s own copy of the article. No credits.'),
  delete_shopify_article: W('Delete a Shopify blog article', 'Permanently deletes one blog article (articleId) from the connected Shopify store; Shopify keeps no trash for articles. Returns the result read back from Shopify. No credits.'),
  create_shopify_discount_code: W('Create a Shopify discount code', 'Creates a store-wide discount code that customers type at the connected Shopify store\'s checkout: code, title, percentOff (20 = 20% off) or amountOff (in the store\'s own currency), appliesOnEachItem, an optional minimum (minSubtotal or minQuantity), startsAt, endsAt, usageLimit and oncePerCustomer. Each use takes money off the store\'s sales. Impossible values are refused with the reason. Returns Shopify\'s own copy of the code. No credits.'),
  disable_shopify_discount_code: W('Switch off a Shopify discount code', 'Stops one discount code working at checkout on the connected Shopify store, by id or by the code itself. Shopify keeps the code (it can be switched back on), but every customer holding it loses it at once. Returns the status read back from Shopify (EXPIRED means it no longer works). No credits.'),
  publish_to_shopify_product: W('Add an image or video to a Shopify product', 'Attaches an image or video to one product listing (productId, the gid://shopify/Product/… form) on the connected Shopify store as product media, from a public https mediaUrl; kind says image or video when the link does not, and alt sets the alt text. Videos must be MP4, MOV or WEBM within Shopify\'s 1 GB and 10-minute limits. Returns the media status read back from Shopify: READY is live, PROCESSING appears shortly. No credits.'),
  set_shopify_inventory: W('Change Shopify stock levels', 'Changes stock counts on the connected Shopify store. mode set makes quantity the new count; mode adjust adds it (negative subtracts). changes lists up to 100 entries of variantId or sku, locationId (or the location\'s name), quantity and expected (the current count, so a sale in between is refused instead of overwritten). name picks which quantity (available by default) and reason records why. Returns each count before and after, read back. No credits.'),
  update_shopify_order: W('Edit a Shopify order\'s details', 'Changes the details of one order (id: the order number or its gid) on the connected Shopify store: note, tags (replaces the list) or addTags/removeTags, poNumber, customAttributes, the buyer\'s email, or the shippingAddress (the whole address is replaced; parcels already shipped keep the old one and Shopify may recalculate taxes). It does not change items, totals or payments. Returns the order read back from Shopify. No credits.'),
  fulfill_shopify_order: W('Mark a Shopify order as shipped', 'Marks items on one order (id) of the connected Shopify store as shipped from the store\'s own locations: every remaining unit, or only lineItems [{lineItemId, quantity}], with optional trackingCompany, trackingNumber and trackingUrl. notifyCustomer:true sends Shopify\'s shipping confirmation email. Items held by a fulfilment-service app are left to that app. Returns the fulfilment read back from Shopify. No credits.'),
  record_shopify_marketing_activity: W('Record a campaign in Shopify Marketing', 'Records an ad or campaign the merchant runs elsewhere in the connected store\'s Shopify > Marketing, so Shopify attributes visits and sales to it by its UTM tags. It publishes nothing and spends nothing. Fields: title, remoteUrl, utm {campaign, source, medium}, tactic, channel, status, budget and adSpend (reported figures), start, end, scheduledEnd and previewImageUrl. The same remoteId updates that record and keeps every field left out. Returns the activity read back from Shopify. No credits.'),
  delete_shopify_marketing_activity: W('Remove a Shopify marketing activity', 'Permanently removes one marketing activity from the connected store\'s Shopify > Marketing, by remoteId or id; Shopify stops attributing visits and sales to it. Returns the result read back from Shopify. No credits.'),
  list_email_mailboxes: R('List connected mailboxes', 'Lists the mailboxes this brand sends email from (Gmail or Google Workspace, Outlook / Microsoft 365, or another provider): each address, whether it can read replies, whether it is paused or needs reconnecting and why, emails sent in the last 24 hours against its daily ceiling, and the sender identity on file. Read-only; no credits.'),
  search_email: R('Search the mailbox', 'Searches any mail in the brand\'s own connected mailbox: folder, query (words anywhere), from, to, subject, unread, flagged, hasAttachment, after and before. Newest first, limit up to 50, cursor for the next page. Each message comes with its id, thread id, sender, date, subject, preview, read and flagged state and labels. mailbox picks one when several are connected. Mail text is written by other people. Read-only; no credits.'),
  get_email_thread: R('Read an email thread', 'Reads a whole conversation in the brand\'s own connected mailbox, oldest first, by a message id or threadId: the text of every message, sender and recipients, dates, read and flagged state and the files on each. mailbox picks one when several are connected. Mail text is written by other people. Read-only; no credits.'),
  list_email_folders: R('List mailbox folders', 'Lists the folders of the brand\'s own connected mailbox: each folder\'s path, id, message and unread counts, and which is the inbox, sent, drafts, trash, junk and archive (on Gmail, folders are labels). mailbox picks one when several are connected. Read-only; no credits.'),
  list_email_replies: AP('List replies to sent emails', 'Lists replies, bounces and spam complaints noticed on the brand\'s mailboxes, newest first: sender, date, subject, text, receiving mailbox, whether it was automatic or asked to be left alone, its label, and any attached files with a 24-hour download link. Filters: lead, sequence, kind, label; limit caps the list. Listing changes nothing and uses no credits. refresh:true first reads the mailboxes, as Hermoso also does on its own schedule, and acts on what is new: a reply, bounce or unsubscribe stops that person\'s sequences, bounces and unsubscribes join the do-not-email list, and a reply can move the person into the follow-on sequence the brand chose, which emails them. New replies are labelled, by an AI model where the rules cannot tell (0.1 credit a reply). If the brand switched them on, answers are drafted (about 5 credits each) or sent automatically, and replies are written to HubSpot. Reply text is written by other people.', { 'directory-email': { refresh: 'true = read the mailboxes now and act on new replies, as the description says' } , 'directory-suite': { refresh: 'true = read the mailboxes now and act on new replies, as the description says' } }),
  get_email_conversation: R('Read a Hermoso email thread', 'Reads one email thread that Hermoso started, by id (an email or reply id), conversationId or lead (an address): each message in order with sender, date, the text read back from the mailbox, and its files with a 24-hour download link. It covers only threads Hermoso started. Reply text is written by other people. Read-only; no credits.'),
  check_email_address: R('Check an email address', 'Checks one email address without sending anything: whether it is well formed, whether its domain accepts mail (MX records), and whether it is a throwaway inbox, a role address such as info@, a free provider, or a likely typo (with the fix). It never contacts the mail server, so it cannot confirm the mailbox itself exists. Read-only; no credits.'),
  check_domain_email_health: R('Check a domain\'s email setup', 'Checks a domain\'s email setup from public DNS and says what to fix: MX, SPF (counted against the 10-lookup limit), DKIM (selector when known, otherwise common selectors are tried), DMARC policy, and public blocklists. checks runs only some of them. Read-only; no credits.'),
  send_email: WP('Send one email', 'Sends one email from the brand\'s own connected mailbox to a person: to, optional cc and bcc, subject and body (plain text or simple markdown, or html for rich text), with no tracking pixel or rewritten links. attachments takes up to 10 file links (25 MB in total). replyTo continues a thread Hermoso started. sendAt schedules it, and it is then sent at that time with no further approval. mailbox, fromName, signature and sendAs pick the sender. Addresses marked unsubscribed, bounced or do not contact are refused. Returns the ids the mailbox stored. No credits.', { 'directory-email': { sendAt: 'send it later: a date and time with its zone, e.g. 2026-11-26T09:00:00-05:00; it is checked now and sent at that time' }, 'directory-suite': { sendAt: 'send it later: a date and time with its zone, e.g. 2026-11-26T09:00:00-05:00; it is checked now and sent at that time' } }),
  save_email_draft: W('Save an email draft', 'Saves a draft in the Drafts folder of the brand\'s own connected mailbox, where it can be edited in the mail app; nothing is sent. A new email (to, cc, bcc, subject, body or html), a reply (replyTo, replyAll), or a forward (forwardOf with to). draftId edits an existing draft. mailbox picks one when several are connected. Returns the draft id. No credits.'),
  send_email_draft: W('Send an email draft', 'Sends one draft (draftId) from the Drafts folder of the brand\'s own connected mailbox, including edits made in the mail app, to the draft\'s own To, Cc and Bcc, under the same do-not-email lists and daily ceiling as any send. mailbox picks one when several are connected. Returns the sent message id. No credits.'),
  search_inbox: R('Search direct messages', 'Searches the brand\'s direct-message inbox by words inside messages and by the person (name, handle or number) across WhatsApp, Messenger, Instagram, Telegram, SMS, iMessage, LINE, Slack, Discord, email, the domain inbox and call transcripts. direction picks incoming, outgoing or any; channels, limit and maxThreads narrow it. Each hit has its channel, conversationId and up to 3 matching messages. X is searched only with includeX, which bills credits per X message read. Read-only; no credits otherwise.'),
  inbox_stats: R('Inbox volume and response times', 'Reports on the brand\'s messaging inbox across connected channels: messages received and sent per day and channel, a day-by-hour heatmap, response times (median, p90, fastest, slowest) per channel and account, reply rate, and conversations waiting now. view picks summary, volume, heatmap, response_time, channels, top_accounts, conversations or waiting; days or from/to set the period. It keeps message times and directions, never message text. X is counted only with includeX, which bills credits per X message read. Read-only; no credits otherwise.'),
  list_shopify_customers: R('List Shopify customers', 'Lists customers of the connected Shopify store, searched by search, email, phone, tag or a Shopify query, with cursor paging: name, email and SMS marketing consent, phone, order count, amount spent, tags, default address and last order. Read-only; no credits.'),
  get_shopify_customer: R('Get one Shopify customer', 'Returns one customer of the connected Shopify store by id: name, email and SMS marketing consent, phone, orders, amount spent, tags, default address and last order. Read-only; no credits.'),
  get_shopify_product: R('Read a Shopify product', 'Reads one product (id) on the connected Shopify store in full: title, description, status, vendor, type, tags, its variants with prices and SKUs, options and images. Read-only; no credits.'),
  create_shopify_product: W('Create a Shopify product', 'Creates a product on the connected Shopify store: title, description (HTML), vendor, productType, tags, handle, seoTitle, seoDescription, options and variants (price, compareAtPrice, sku) or price and sku for a single variant, images [{url, alt}] and addToCollections. status draft (default) keeps it off sale; active puts it on sale. Prices are in the store\'s own currency. Returns the product read back from Shopify. No credits.'),
  update_shopify_product: W('Edit a Shopify product', 'Changes the details of one product (id) on the connected Shopify store: title, description, handle, vendor, productType, tags (the whole list), seoTitle, seoDescription, templateSuffix, and collections joined or left (addToCollections, removeFromCollections). Status, variants, prices and images are not changed here. Returns the product read back from Shopify. No credits.'),
  delete_shopify_product: W('Delete a Shopify product', 'Permanently deletes one product (id) or several (ids, up to 50) from the connected Shopify store, with their variants and media. Returns the result read back from Shopify. No credits.'),
  list_shopify_collections: R('List Shopify collections', 'Lists the collections on the connected Shopify store with their id, title, type (manual or automatic) and product count. type, title and a Shopify query filter; limit up to 50. Read-only; no credits.'),
  get_shopify_collection: R('Read a Shopify collection', 'Reads one collection (id) on the connected Shopify store: title, description, handle, sort order, conditions for an automatic collection, publication state and its first products. Read-only; no credits.'),
  create_shopify_collection: W('Create a Shopify collection', 'Creates a collection on the connected Shopify store: title, description (HTML), handle, sortOrder, seoTitle, seoDescription, imageUrl and imageAlt, with productIds for hand-picked products and/or conditions (tag, title, type, vendor or price rules, matchType all or any) for an automatic one. It stays unpublished unless publish:true shows it on the Online Store. Returns the collection read back from Shopify. No credits.'),
  update_shopify_collection: W('Edit a Shopify collection', 'Changes one collection (id) on the connected Shopify store: title, description, handle, sortOrder, seoTitle, seoDescription, image, templateSuffix, and for an automatic collection its rules (addConditions, removeSourceIds, matchType). Returns the collection read back from Shopify. No credits.'),
  delete_shopify_collection: W('Delete a Shopify collection', 'Permanently deletes one collection (id) from the connected Shopify store; the products in it are kept. Returns the result read back from Shopify. No credits.'),
  add_products_to_shopify_collection: W('Add products to a Shopify collection', 'Adds products (productIds) to one hand-picked collection (id) on the connected Shopify store. Returns the collection read back from Shopify. No credits.'),
  remove_products_from_shopify_collection: W('Remove products from a Shopify collection', 'Takes products (productIds) out of one hand-picked collection (id) on the connected Shopify store; the products themselves are kept. Returns the collection read back from Shopify. No credits.'),
  list_shopify_pages: R('List Shopify store pages', 'Lists the Online Store pages (About, FAQ, landing pages) on the connected Shopify store with their id, title, handle and whether each is published. title, published and a Shopify query filter; limit caps the list. Read-only; no credits.'),
  get_shopify_page: R('Read a Shopify store page', 'Reads one Online Store page (id) on the connected Shopify store: title, handle, publication state and its HTML body. Read-only; no credits.'),
  create_shopify_page: W('Create a Shopify store page', 'Creates an Online Store page on the connected Shopify store: title, body (HTML), handle and templateSuffix. It stays hidden unless published:true or a publishDate shows it. Returns the page read back from Shopify. No credits.'),
  update_shopify_page: W('Edit a Shopify store page', 'Changes one Online Store page (id) on the connected Shopify store: title, body (HTML), handle (a new handle redirects the old address), templateSuffix, or whether and when it is shown (published, publishDate). Returns the page read back from Shopify. No credits.'),
  delete_shopify_page: W('Delete a Shopify store page', 'Permanently deletes one Online Store page (id) from the connected Shopify store. Returns the result read back from Shopify. No credits.'),
  list_shopify_redirects: R('List Shopify URL redirects', 'Lists the URL redirects on the connected Shopify store, each with its id, old path and target. path, target and a Shopify query filter; limit caps the list. Read-only; no credits.'),
  create_shopify_redirect: W('Create Shopify URL redirects', 'Creates URL redirects on the connected Shopify store that send an old address to a new one: path (the old address on the store) and target (a path or a full URL), or redirects [{path, target}] for up to 50 at once. Returns the redirects read back from Shopify. No credits.'),
  update_shopify_redirect: W('Edit a Shopify URL redirect', 'Changes one URL redirect (id) on the connected Shopify store: its old path and/or its target. Returns the redirect read back from Shopify. No credits.'),
  delete_shopify_redirect: W('Delete Shopify URL redirects', 'Permanently deletes one URL redirect (id) or several (ids) from the connected Shopify store; the old addresses stop forwarding. Returns the result read back from Shopify. No credits.'),
  get_shopify_discount: R('Read a Shopify discount', 'Reads one discount on the connected Shopify store, by id or by its code: title, codes, what it takes off, minimum purchase, start and end, use limit, times used and status. Read-only; no credits.'),
  activate_shopify_discount: W('Switch on a Shopify discount', 'Switches an expired or paused discount on the connected Shopify store back on, by id or by its code, so customers can use it at checkout again; each use takes money off the store\'s sales. Returns the status read back from Shopify. No credits.'),
  deactivate_shopify_discount: W('Switch off a Shopify discount', 'Switches off one discount on the connected Shopify store, by id or by its code; Shopify keeps it, but customers can no longer use it at checkout. Returns the status read back from Shopify. No credits.'),
  delete_shopify_discount: W('Delete a Shopify discount', 'Permanently deletes one discount and its codes from the connected Shopify store, by id or by its code. Returns the result read back from Shopify. No credits.'),
  list_shopify_draft_orders: R('List Shopify draft orders', 'Lists draft orders (quotes, phone, wholesale and custom orders) on the connected Shopify store with id, number, status, buyer and total in the store\'s own currency. status (open, invoice_sent, completed) and a Shopify query filter; limit up to 50. Read-only; no credits.'),
  get_shopify_draft_order: R('Read a Shopify draft order', 'Reads one draft order (id) on the connected Shopify store in full: line items, buyer, addresses, shipping, discounts, tax and total in the store\'s own currency, and status. Read-only; no credits.'),
  list_scheduled_emails: R('List scheduled emails', 'Lists emails waiting to be sent later from the brand\'s mailboxes, in send order, with counts by state. status filters (scheduled, sending, sent, failed, cancelled); limit 1-200; cursor pages. A failed one says why; one whose send was interrupted says it is not known whether it went. Read-only; no credits.'),
  get_scheduled_email: R('Read a scheduled email', 'Reads one scheduled email (id) as it will be sent: sender, recipients, subject, body, attachments, send time and state. Read-only; no credits.'),
  cancel_scheduled_email: W('Cancel a scheduled email', 'Cancels one scheduled email (id) while it is still waiting, so it is never sent. Returns its new state. No credits.'),
  create_email_folder: W('Create a mailbox folder', 'Creates a folder (name) in the brand\'s own connected mailbox, optionally inside parent. mailbox picks one when several are connected. Sends nothing. No credits.'),
  rename_email_folder: W('Rename a mailbox folder', 'Renames one folder (folder: a name, path or id) in the brand\'s own connected mailbox to name. The mailbox\'s own folders (inbox, sent, drafts, trash, junk, archive) are never renamed. Sends nothing. No credits.'),
  delete_email_folder: W('Delete a mailbox folder', 'Deletes one folder (folder: a name, path or id) in the brand\'s own connected mailbox together with the messages and subfolders in it. The mailbox\'s own folders (inbox, sent, drafts, trash, junk, archive) are never deleted. Sends nothing. No credits.'),
  list_email_signatures: R('List email signatures', 'Lists the email signatures saved for the brand\'s mailboxes, each with its id, name, a preview and the sending addresses it is the default for. Read-only; no credits.'),
  get_email_signature: R('Read an email signature', 'Reads one email signature (id or name): its HTML and plain-text versions and the sending addresses it is the default for. Read-only; no credits.'),
  create_email_signature: W('Create an email signature', 'Creates an email signature: name (up to 100 characters), html (cut to paragraphs, bold, italic, links and lists), optional text, and defaultFor, the sending addresses it is added to automatically. Returns the saved signature. No credits.'),
  update_email_signature: W('Edit an email signature', 'Changes one email signature (id): its name, html, text, or the sending addresses it is the default for (defaultFor). Returns the saved signature. No credits.'),
  delete_email_signature: W('Delete an email signature', 'Permanently deletes one email signature (id); emails from its addresses then go out without it unless another is the default. No credits.'),
  archive_inbox_conversation: W('Archive an inbox conversation', 'Archives one direct-message conversation (channel and conversationId, or a list_inbox composite id) in Hermoso\'s own inbox record; nothing changes on the platform and the person sees nothing. A new message from the person brings it back. No credits.'),
  unarchive_inbox_conversation: W('Unarchive an inbox conversation', 'Brings an archived direct-message conversation (channel and conversationId, or a list_inbox composite id) back into Hermoso\'s own inbox; nothing changes on the platform. No credits.'),
  mark_inbox_conversation_read: W('Mark a conversation as read', 'Marks one direct-message conversation (channel and conversationId, or a list_inbox composite id) as read on Messenger, Instagram or WhatsApp; the person sees it as seen (blue ticks on WhatsApp). No credits.'),
  delete_inbox_conversation: W('Remove an inbox conversation', 'Removes one direct-message conversation (channel and conversationId, or a list_inbox composite id) from Hermoso\'s own inbox record; nothing is deleted on the platform and the person sees nothing. A new message from the person brings it back. No credits.'),
  search_linkedin_ads_targeting: R('Search LinkedIn targeting values', 'Looks up LinkedIn targeting entities by name (query) and returns their URNs, which LinkedIn campaigns require for targeting. facet picks the kind: locations (default), titles, industries, seniorities, staffCountRanges, skills, jobFunctions, interests, employers, degrees, fieldsOfStudy or memberBehaviors; language and country set the lookup locale (default en / US). Returns each match with its URN, or an empty list when nothing matches. Read-only; no credits.'),
  linkedin_audience_count: R('Estimate a LinkedIn audience size', 'Estimates how many LinkedIn members a targeting spec reaches, with no ad account needed. Takes locations (geo URNs or ids) plus optional include facets such as titles, industries, seniorities or staffCountRanges, or a raw targetingCriteria object. The total is a rounded estimate; LinkedIn reports any audience under 300 members as 0, which also means it is below the minimum a campaign can run against. Read-only; no credits.'),
  create_linkedin_ads_campaign_group: WP('Create a LinkedIn campaign group (draft)', 'Creates a LinkedIn campaign group, the container every LinkedIn campaign lives inside, on adAccountId with a name. It is created DRAFT (or PAUSED), so nothing beneath it can serve. Optional totalBudget is in the ad account\'s own currency (currencyCode must match the account) and then requires endDate; startDate defaults to today (dates as YYYY-MM-DD). Returns the group read back from LinkedIn with its id.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  create_linkedin_ads_campaign: WP('Create a LinkedIn campaign (draft)', 'Creates a LinkedIn campaign inside campaignGroupId, created DRAFT (or PAUSED) so it spends nothing. Takes name, type, objectiveType, costType, unitCost (the bid), dailyBudget and/or totalBudget in the ad account\'s own currency, start/end dates, organizationId (the company Page) and targeting: locations plus include/exclude facets as URNs from search_linkedin_ads_targeting, or a raw targetingCriteria. LinkedIn may spend up to 150% of a daily budget on a single day. Returns the campaign read back from LinkedIn; it shows nothing until it has a creative.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  update_linkedin_ads_campaign: W('Edit a LinkedIn campaign', 'Changes an existing LinkedIn campaign (campaignId): its name, its targeting (locations, include, exclude, excludeLocations or a raw targetingCriteria, sent whole as the new audience) and/or its politicalIntent declaration, which EU locations need from the advertiser. On an active campaign the new audience applies to the live ads. Status is not changed here; that is set_linkedin_ads_status. Returns the campaign read back from LinkedIn.'),
  set_linkedin_ads_budget: W('Change a LinkedIn campaign budget', 'Changes a LinkedIn campaign\'s dailyBudget and/or totalBudget (campaignId), in the ad account\'s own currency; currencyCode must match the account. On an ACTIVE campaign the new amount applies to real spend immediately, and LinkedIn may spend up to 150% of a daily budget on a single day. Returns the budget read back from LinkedIn.'),
  set_linkedin_ads_status: W('Switch LinkedIn ads on or off', 'Switches a LinkedIn campaign group, campaign or creative (level plus campaignGroupId, campaignId or creativeId) on (ACTIVE) or off (PAUSED). Switching on starts real ad spend; all three tiers must be ACTIVE before an ad serves. Removal is delete_linkedin_ads_object, a separate tool. Returns the status read back from LinkedIn with its servingStatuses, since problems LinkedIn deferred on drafts surface at activation.'),
  create_linkedin_ads_creative: WP('Create a LinkedIn ad (draft)', 'Creates the ad itself (a creative) inside a LinkedIn campaign (campaignId), created DRAFT (or PAUSED). Either sponsors an existing post (postUrn) or authors a new sponsored post for the company Page (organizationId) from text plus imageUrl, videoUrl or documentUrl (Hermoso-hosted files; upload_file hosts the user\'s own), with optional title, altText, landingPage and callToAction. leadFormId and leadButton apply under a lead-gen campaign. Returns the campaign tree and creative read back from LinkedIn.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  update_linkedin_ads_creative: W('Edit a LinkedIn ad', 'Edits a LinkedIn ad (creativeId) in place: its copy (text), landingPage, callToAction button and name, and, while the ad is still DRAFT, its leadFormId and leadButton. On an ACTIVE ad people see the change on the next impression and LinkedIn may review it again. Status is not changed here; that is set_linkedin_ads_status. Returns the ad read back from LinkedIn. No credits.'),
  delete_linkedin_ads_object: W('Delete a LinkedIn campaign, group or ad', 'Deletes a LinkedIn campaign group, campaign or creative (level plus campaignGroupId, campaignId or creativeId). LinkedIn hard-deletes only DRAFT objects; anything that has ever run moves to PENDING_DELETION instead, stops serving and keeps its reporting history. Irreversible either way. Returns a note saying which of the two happened.'),
  microsoft_ads_geo_search: R('Find Microsoft Advertising location ids', 'Resolves country, region and city names, ISO country codes or numeric ids to Microsoft Advertising location ids for campaign targeting. query is one place as a string or several as an array of strings; a comma is part of a place name, not a separator. Returns every candidate with its id, so an ambiguous name such as "Springfield" lists each match. Postal codes and neighbourhoods are not searchable by name. Read-only; no credits.'),
  search_microsoft_ads_profiles: R('Find Microsoft Advertising profile targeting ids', 'Finds the professional-profile ids Microsoft Advertising can target: a company (profileType CompanyName, 3+ characters), an Industry or a JobFunction, matched on query. languageLocale sets the language of the names (default en) and limit caps the results (1-100, default 25). Job title and seniority ids are not searchable here. Returns each match with its profile id. Read-only; no credits.'),
  list_microsoft_ads_profile_targeting: R('List profile targeting on a Microsoft campaign', 'Lists the professional-profile targeting on a Microsoft Advertising campaign (campaignId): every company, industry, job function, seniority and job title criterion with its bid adjustment and criterion id, read from Microsoft. A profile type Microsoft would not return is named as unread rather than reported as empty. Read-only; no credits.'),
  list_microsoft_ads_negative_keywords: R('List Microsoft Advertising negative keywords', 'Lists the negative keywords (excluded searches) on a Microsoft Advertising campaign (campaignId) or ad group (adGroupId) with their ids and match types. With no id it lists the account\'s shared negative keyword lists; with listId, the keywords in one shared list. Read-only; no credits.'),
  create_microsoft_ads_campaign: W('Create a Microsoft Advertising campaign (paused)', 'Creates a campaign on a Microsoft Advertising account, always Paused. Takes name and dailyBudget in the ad account\'s own currency, plus optional campaignType, biddingScheme, locations / excludeLocations, languages and an adGroup {name, ad {headlines, descriptions, finalUrls}, keywords} that builds the serving tree in the same call (3-15 headlines up to 30 characters, 2-4 descriptions up to 90). With no locations the campaign targets worldwide, and the reply says so. If any level is rejected the campaign is removed again. Returns the tree read back from Microsoft.'),
  create_microsoft_ads_ad_group: WP('Create a Microsoft Advertising ad group (paused)', 'Adds a Paused ad group to an existing Microsoft Advertising campaign (campaignId) with a name, optional cpcBid (in the ad account\'s own currency) and language, and optionally its responsive search ad (ad) and keywords in the same call. Returns the ad group read back from Microsoft.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  create_microsoft_ads_ad: WP('Create a Microsoft Advertising search ad (paused)', 'Creates a Paused responsive search ad in a Microsoft Advertising ad group (adGroupId): 3-15 headlines (up to 30 characters each), 2-4 descriptions (up to 90 characters), at least one finalUrl, and optional display paths path1 / path2. Returns the ad read back from Microsoft with its editorial status.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  create_microsoft_ads_image_ad: WP('Create a Microsoft Advertising image ad (paused)', 'Creates a Paused image ad in a Microsoft Advertising ad group (adGroupId): a responsive ad on the Microsoft Audience Network or a multimedia ad on Search. Takes businessName (up to 25 characters), headlines, longHeadlines, descriptions and finalUrls, plus imageUrl (cropped to the 1.91:1 and 1:1 shapes Microsoft requires) or images {landscape, square, logo}, optional logoUrl, callToAction and videoIds from upload_microsoft_ads_video. Images can be any https URL or a file hosted with upload_file. Returns the ad read back with its pictures.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  upload_microsoft_ads_video: W('Upload videos to Microsoft Advertising', 'Uploads videos to a Microsoft Advertising account from direct-download https URLs (urls), such as a file hosted with upload_file, with an optional description. Microsoft refuses clips under 6 seconds and enables video per account. Returns each video\'s id and state (Draft while processing, Active, or Failed with Microsoft\'s reason); the ids attach to create_microsoft_ads_image_ad.'),
  add_microsoft_ads_keywords: W('Add keywords to a Microsoft Advertising ad group', 'Adds keywords to a Microsoft Advertising ad group (adGroupId). Each keyword has text, matchType (Exact, Phrase or Broad; default Phrase), an optional bid in the ad account\'s own currency and a status (default Paused). An Active keyword on a live ad group starts bidding on that search immediately. Returns only the keywords Microsoft confirms on the read-back.'),
  add_microsoft_ads_negative_keywords: W('Add negative keywords on Microsoft Advertising', 'Excludes searches from a Microsoft Advertising campaign (campaignId) or ad group (adGroupId) with negative keywords, each with text and matchType Exact or Phrase (default Phrase, which blocks every search containing the phrase). It can only narrow spend. Returns the negatives read back from Microsoft. No credits.'),
  remove_microsoft_ads_negative_keywords: W('Remove negative keywords on Microsoft Advertising', 'Removes negative keywords (negativeKeywordIds) from a Microsoft Advertising campaign (campaignId) or ad group (adGroupId). On a live campaign those searches can trigger paid ads again. Returns the result read back from Microsoft. No credits.'),
  set_microsoft_ads_profile_targeting: W('Change profile targeting on a Microsoft campaign', 'Adds professional-profile targeting to a Microsoft Advertising Search, Shopping or Dynamic Search Ads campaign (campaignId): add takes [{profileType, profileId, bidAdjustment}] for companies, industries, job functions, seniorities or job titles, and update takes [{criterionId, bidAdjustment}] for existing criteria. Bid adjustments are whole percents from -90 to 900. On an Active campaign bids change on the next auction. Returns what Microsoft reads back; removing a criterion is not offered.'),
  set_microsoft_ads_budget: W('Change a Microsoft Advertising campaign budget', 'Changes a Microsoft Advertising campaign\'s daily budget (campaignId, dailyBudget) in the ad account\'s own currency. On an Active campaign the new amount applies to real spend immediately. A campaign on a shared budget is refused with an explanation. Returns the budget read back from Microsoft.'),
  set_microsoft_ads_bidding: W('Change a Microsoft Advertising bid strategy', 'Changes a Microsoft Advertising campaign\'s bid strategy (campaignId, biddingScheme): EnhancedCpc, MaxClicks, MaxConversions (optional targetCpa), MaxConversionValue (optional targetRoas, a ratio), TargetImpressionShare (targetImpressionShare 1-100 plus targetAdPosition), or TargetCpa / TargetRoas, sent as MaxConversions / MaxConversionValue with the target. maxCpc changes an existing Max CPC cap. Amounts are in the ad account\'s own currency. Conversion strategies need conversion tracking on the account. On an active campaign the new strategy applies to live bids and real ad spend. Returns the strategy read back. No credits.'),
  set_microsoft_ads_status: W('Switch Microsoft Advertising ads on or off', 'Switches a Microsoft Advertising campaign, ad group or ad (level plus campaignId, adGroupId, or adGroupId and adId) on (Active) or off (Paused). Switching on starts real ad spend. Removal is delete_microsoft_ads_object, a separate tool. Returns the status read back from Microsoft, which may instead report BudgetPaused, BudgetAndManualPaused or Suspended.'),
  delete_microsoft_ads_object: W('Delete a Microsoft Advertising campaign, ad group, ad or keyword', 'Permanently deletes a Microsoft Advertising campaign, ad group, ad or keyword (level plus campaignId, adGroupId, adId with adGroupId, or keywordId with adGroupId). Microsoft offers no undelete. An object with children, or that is Active or has spent, also needs confirmName (its exact name) and confirmChildren (its child count). Returns "deleted" only when the object no longer resolves, "not confirmed" if it still does, or "could not tell".'),
  search_pinterest_ads_targeting: R('Search Pinterest targeting values', 'Lists the values a Pinterest ad group\'s targetingSpec accepts for one targetingType: INTEREST, GEO, LOCATION, LOCALE, AGE_BUCKET, GENDER, APPTYPE, KEYWORD, AUDIENCE_INCLUDE or AUDIENCE_EXCLUDE. query narrows the list by text (filtered by Hermoso, not by Pinterest); interestId returns the child interests of one interest. limit caps the results (1-500, default 100). Read-only; no credits.'),
  list_pinterest_ads_keywords: R('List Pinterest ad keywords', 'Lists the keywords on a Pinterest ad group (adGroupId) or campaign (campaignId), the searches a search placement serves on, each with its id and match type. matchTypes filters by BROAD, PHRASE, EXACT or the _NEGATIVE types; bookmark fetches the next page. Read-only; no credits.'),
  create_pinterest_ads_campaign: W('Create a Pinterest campaign (paused)', 'Creates a campaign on a Pinterest ad account, always PAUSED. Takes name, objective, dailyBudget or lifetimeBudget (lifetime needs endTime) in the ad account\'s own currency, optional start/end times in Unix seconds and campaign options, plus an optional adGroup {name, targetingSpec, ad {pinId}} that builds the serving tree in the same call; an ad promotes an existing Pin and every ad group must target at least one place. If a lower level is rejected the campaign is archived again. Returns the tree read back from Pinterest.'),
  create_pinterest_ads_ad_group: WP('Create a Pinterest ad group (paused)', 'Adds an ad group to an existing Pinterest campaign (campaignId), created PAUSED (or DRAFT). Takes name, bid (required, per billable event in the ad account\'s own currency), optional budget, billableEvent, placementGroup, pacing and targetingSpec, which must carry at least one GEO or LOCATION; ids come from search_pinterest_ads_targeting. An ad can be created in the same call. Returns the ad group read back from Pinterest.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  create_pinterest_ads_ad: WP('Create a Pinterest ad (paused)', 'Creates an ad in a Pinterest ad group (adGroupId) that promotes an existing Pin (pinId), created PAUSED (or DRAFT). Optional creativeType (default REGULAR), cta button, name, destinationUrl and utm tags merged into the destination. Returns the ad read back from Pinterest with its review status and any rejection reason.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  update_pinterest_ads_ad_group: W('Edit a Pinterest ad group', 'Edits an existing Pinterest ad group (adGroupId) in place: name, bid and budget (in the ad account\'s own currency), budgetType, billableEvent, placementGroup, pacing, autoTargeting, targetingSpec (replaces the whole targeting), trackingUrls, targetingTemplateIds, optimizationGoalMetadata, start/end times, lifetimeFrequencyCap or campaignId to move it to another campaign. Fields not named are left as they are. On an active ad group a bid, budget or targeting change applies to live ads and real ad spend at once. Status is set_pinterest_ads_status. Returns what Pinterest stored. No credits.'),
  update_pinterest_ads_ad: W('Edit a Pinterest ad', 'Edits an existing Pinterest ad (adId) in place: name, destinationUrl, utm tags, creativeType, cta, adGroupId (moves it), tracking URLs, lead form, iOS / Android deep links, carousel destination URLs, and pinId on DRAFT ads only. Fields not named are left as they are. An edit sends the ad back through Pinterest review, during which it does not serve. Status is set_pinterest_ads_status. Returns the ad read back with its review status. No credits.'),
  set_pinterest_ads_budget: W('Change a Pinterest campaign budget', 'Changes a Pinterest campaign\'s budget (campaignId): either dailyBudget or lifetimeBudget, in the ad account\'s own currency; Pinterest allows only one of the two per campaign. On an ACTIVE campaign the new amount applies to real spend immediately. Returns the budget read back from Pinterest.'),
  set_pinterest_ads_status: W('Switch Pinterest ads on or off', 'Switches a Pinterest campaign, ad group or ad (level plus campaignId, adGroupId or adId) on (ACTIVE) or off (PAUSED). Switching on starts real ad spend. Retiring an object is delete_pinterest_ads_object, a separate tool. Returns the status read back from Pinterest.'),
  delete_pinterest_ads_object: W('Archive a Pinterest campaign, ad group or ad', 'Retires a Pinterest campaign, ad group or ad (level plus campaignId, adGroupId or adId) by archiving it; Pinterest has no delete, treats ARCHIVED as its terminal state and offers no self-service un-archive. The object keeps its reporting history. A target with children or live delivery also needs confirmName (its exact name) and confirmChildren (its child count). Children are not archived automatically. Returns the status read back from Pinterest.'),
  list_reddit_ads_profiles: R('List Reddit ad profiles', 'Lists the Reddit profiles attached to an ad account. Every Reddit ad promotes a post published as one of these profiles, so the profile id is what post and asset creation need. An empty list means the account has no profile to advertise from yet. Read-only; no credits.'),
  search_reddit_ads_targeting: R('Search Reddit targeting values', 'Looks up the exact values Reddit ad-group targeting expects. kind: communities (subreddit names with subscriber counts), community_suggestions (from topics in query or a websiteUrl), keywords (suggestions with monthly views), keyword_check (brand-safety check of keywords), geolocations (country or postalCode), interests, devices, carriers, languages or third_party_audiences (partner segments with size and data cost). limit caps the results. Read-only; no credits.'),
  check_reddit_ads_target_cost_eligibility: R('Check Reddit Target Cost eligibility', 'Reports whether a Reddit ad account qualifies for Target Cost bidding (bidStrategy TARGET_CPX), optionally for a planned objective, optimizationGoal, viewThroughConversionType and conversionPixelId. Where it does not qualify, BIDLESS is the alternative. Read-only; no credits.'),
  list_reddit_ads_posts: R('List Reddit ad posts', 'Lists the posts on a Reddit profile (redditProfileId), which are the creatives Reddit ads promote, so an existing post can be reused. type filters by TEXT, IMAGE, VIDEO or CAROUSEL and limit sets the page size (1-100, default 25). Read-only; no credits.'),
  list_reddit_ads_funding_instruments: R('List Reddit funding instruments', 'Lists the funding instruments on a Reddit ad account and whether each can pay for delivery (Reddit\'s is_servable flag with its reasons when not, such as outside its dates or a used-up credit line). This is the source of the fundingInstrumentId a Reddit campaign create accepts, and explains an ACTIVE campaign that is not spending. mode filters ALL (default), ACTIVE, INACTIVE, UPCOMING or SELECTABLE. Read-only; no credits.'),
  list_reddit_ads_saved_audiences: R('List Reddit saved audiences', 'Lists the saved audiences on a Reddit ad account: named, reusable targeting definitions (communities, interests, geos, devices) an ad group can point at through savedAudienceId, each with how many live ad groups use it. limit caps the results (default 50, max 100). Read-only; no credits.'),
  list_reddit_ads_assets: R('List Reddit creative assets', 'Lists the IMAGE and VIDEO assets stored in a Reddit profile\'s asset library (redditProfileId) with status, dimensions and media URLs; types and name filter, limit and pageToken paginate. With postId it instead lists every asset one post uses, of every type, with its role and crop. Headline and CTA assets are not listed and are read by id. Read-only; no credits.'),
  get_reddit_ads_asset: R('Get a Reddit creative asset', 'Returns one stored Reddit creative asset by assetId: type, name, status, media dimensions and URLs, or the headline / CTA text, plus any processing errors Reddit holds for it. Read-only; no credits.'),
  get_reddit_ads_asset_uploads: R('Check Reddit asset uploads', 'Returns the processing state of Reddit creative-asset uploads (uploadIds from upload_reddit_ads_assets, 1-50) for a profile (redditProfileId): PROCESSING, ACTIVE with the stored asset, or INVALID_MEDIA with Reddit\'s reasons. Ids Reddit no longer knows are listed as missing. Read-only; no credits.'),
  get_reddit_ads_max_template: R('Get a Reddit Max template ad', 'Returns a Reddit Max template ad (adId): its status, assets, destination and whether Reddit has finished building ads from it (materialization SUCCESS, PARTIAL or FAILED with Reddit\'s reasons, or still building). Read-only; no credits.'),
  create_reddit_ads_post: W('Create a Reddit ad post', 'Creates the post a Reddit ad promotes, published as a profile (redditProfileId). type is TEXT (headline + body), IMAGE, VIDEO or CAROUSEL (up to 6 images) with media[] entries carrying a public mediaUrl and the click destinationUrl; a video also needs thumbnailUrl. Optional callToAction (Reddit\'s labels such as "Shop Now"), textFormat and allowComments. The post is published on the profile immediately and cannot be removed through the API. When Reddit is still building it, the reply carries a jobId, and a call with that jobId picks the post up without creating another.'),
  update_reddit_ads_post: W('Turn comments on or off on a Reddit ad post', 'Turns comments on or off (allowComments) on an existing Reddit ad post (postId). This is the only edit Reddit allows on a published post; copy cannot be changed. The change is publicly visible on the post. Returns the post read back from Reddit.'),
  create_reddit_ads_campaign: W('Create a Reddit campaign (paused)', 'Creates a Reddit campaign, always PAUSED, with a name and an objective (default CLICKS, Reddit\'s website-traffic objective) that cannot be changed later. Optional spendCapCents (lifetime ceiling in minor units of the ad account\'s own currency), useCatalog, special ad categories, appId and fundingInstrumentId. With isCampaignBudgetOptimization the budget, goalType, startTime and bidding (bidStrategy, bidType, bidAmount, optimizationGoal) live on the campaign. Returns the campaign read back from Reddit.'),
  create_reddit_ads_ad_group: W('Create a Reddit ad group (paused)', 'Creates an ad group under a Reddit campaign (campaignId), always PAUSED: the tier holding budget, bid and targeting. Takes name, budget with goalType (in the ad account\'s own currency), bidType (must fit the objective), bidStrategy, bidAmount, startTime / endTime (ISO 8601), optional optimizationGoal, conversionPixelId, savedAudienceId, schedule and a targeting block (communities, geolocations, interests, keywords, devices) with values from search_reddit_ads_targeting. Returns the ad group read back from Reddit.'),
  create_reddit_ads_ad: W('Create a Reddit ad (paused)', 'Creates a Reddit ad, always PAUSED, binding a post (postId) to an ad group (adGroupId) with a name. Optional clickUrl (not allowed on TEXT-post ads), clickUrlQueryParameters (up to 14 UTM parameters), previewDays for a preview link, eventTrackers, and for catalog ads shoppingCreative, redditProfileId and productIds. Reddit reviews new ads, so a fresh ad reads PENDING_APPROVAL. Returns the ad read back from Reddit.'),
  create_reddit_ads_max_campaign: W('Create a Reddit Max campaign (paused)', 'Creates a Reddit Max campaign with its one automated ad group and one template ad, all PAUSED; Reddit builds the ads from creative-library assets. Takes name, objective, budget with goalType (in the ad account\'s own currency), startTime, targeting seeds, redditProfileId, assetIds (5 to 45 ACTIVE assets: at least 3 HEADLINE and 2 IMAGE or VIDEO, from upload_reddit_ads_assets) and destinationUrl, plus optional bidding, spendCap and display options. If a step fails, what was created is archived. Returns the tree and whether Reddit has built the ads.'),
  update_reddit_ads_max_template: W('Edit a Reddit Max template ad', 'Changes a Reddit Max template ad (adId): its assets (assetIds replaces them; 5 to 45 ACTIVE, at least 3 HEADLINE and 2 IMAGE or VIDEO), thumbnailAssetIds, destinationUrl, displayUrl, supplementaryText, UGC enrolment (userGeneratedContent) or name. On an active campaign people see the changed ads. Status is set_reddit_ads_status. Returns the template read back, including whether Reddit rebuilt the ads.'),
  update_reddit_ads_campaign: W('Edit a Reddit campaign', 'Changes an existing Reddit campaign (campaignId): name, spendCap, budget and goalType (amounts in the ad account\'s own currency) or flight dates (startTime / endTime, ISO 8601). The objective and catalog setting cannot be changed. On an active campaign a higher budget or cap raises real ad spend at once. Status is set_reddit_ads_status. Returns the campaign read back from Reddit.'),
  update_reddit_ads_ad_group: W('Edit a Reddit ad group', 'Changes an existing Reddit ad group (adGroupId): name, budget and goalType, bidAmount, bidType, bidStrategy (amounts in the ad account\'s own currency), start/end times, savedAudienceId, productSetId, shoppingType, schedule or targeting. Targeting merges key by key: a key sent replaces that list, a key left out is kept, and an empty list clears it. On an active ad group a budget, bid or targeting change applies to live ads and real ad spend at once. Status is set_reddit_ads_status. Returns the ad group read back from Reddit.'),
  update_reddit_ads_ad: W('Edit a Reddit ad', 'Edits a Reddit ad (adId), including a live one: name, postId (promotes a different post; the click URL does not move with it), clickUrl, clickUrlQueryParameters (null clears them), preview link (previewDays 1-30 or previewOff), eventTrackers, redditProfileId, and for catalog ads shoppingCreative and productIds. Status is set_reddit_ads_status. Returns the ad read back from Reddit with any rejection reason.'),
  set_reddit_ads_status: W('Switch Reddit ads on or off', 'Switches a Reddit campaign, ad group or ad (kind plus id) on (ACTIVE) or off (PAUSED). Switching on starts real ad spend once Reddit approves the ad; all three tiers must be ACTIVE before an impression serves. Removal is delete_reddit_ads_object, a separate tool. Returns the status read back from Reddit.'),
  delete_reddit_ads_object: W('Remove a Reddit campaign, ad group or ad', 'Removes a Reddit campaign, ad group or ad (kind plus id) by setting its status to DELETED (permanent, the default; Reddit refuses it within 3 hours of any change) or ARCHIVED (out of service, can return to PAUSED). A target with children or live delivery also needs confirmName (its exact name) and confirmChildren (its child count). Children are not removed automatically. Returns the status read back from Reddit.'),
  upload_reddit_ads_assets: W('Upload Reddit creative assets', 'Stores 1-20 creatives in a Reddit profile\'s asset library (redditProfileId): images and videos from a public https URL (upload_file hosts the user\'s own files; a video may carry a posterUrl), HEADLINE text and CTA labels from Reddit\'s list. Returns the assets read back after processing: which are ACTIVE, which Reddit rejected and why, and which are still processing. ACTIVE asset ids feed create_reddit_ads_max_campaign. No credits.'),
  rename_reddit_ads_asset: W('Rename a Reddit creative asset', 'Changes the name of a stored Reddit creative asset (assetId, name), the only field Reddit allows to be edited on an asset. Returns the asset read back from the library. No credits.'),
  create_reddit_ads_saved_audience: W('Create a Reddit saved audience', 'Saves a Reddit targeting definition under a name so ad groups can reuse it through savedAudienceId. targeting takes the same block as an ad group (communities, interests, geolocations, devices and so on, with values from search_reddit_ads_targeting); an empty block is refused. It holds targeting only, with no budget and no spend. Returns the saved audience with its id. No credits.'),
  update_reddit_ads_saved_audience: W('Edit a Reddit saved audience', 'Renames a Reddit saved audience (savedAudienceId) or changes its targeting. Targeting merges key by key: a key sent replaces that list, a key left out is kept, and an empty list clears it. Every live ad group using the audience is re-targeted immediately. Returns the saved audience read back from Reddit.'),
  create_microsoft_ads_negative_keyword_list: W('Create a shared Microsoft negative keyword list', 'Creates a shared negative keyword list on a Microsoft Advertising account: one set of excluded searches reusable across up to 20 campaigns. Takes name (up to 255 characters) and keywords [{text, matchType Exact or Phrase}], and campaignIds attaches it to those campaigns straight away. Returns the list read back with its id. No credits.'),
  add_microsoft_ads_negative_keyword_list_keywords: W('Add keywords to a shared Microsoft negative list', 'Adds negative keywords [{text, matchType Exact or Phrase}] to a shared Microsoft Advertising negative keyword list (listId), excluding those searches on every campaign the list is attached to. Returns the list read back. No credits.'),
  remove_microsoft_ads_negative_keyword_list_keywords: WP('Remove keywords from a shared Microsoft negative list', 'Removes keywords (negativeKeywordIds) from a shared Microsoft Advertising negative keyword list (listId). On live campaigns using the list, those searches can trigger paid ads again. Returns the list read back. No credits.', { 'directory-suite': { confirm: 'true to remove keywords while the list is on a LIVE campaign' } }),
  attach_microsoft_ads_negative_keyword_list: W('Attach a shared Microsoft negative list to campaigns', 'Attaches a shared Microsoft Advertising negative keyword list (listId) to campaigns (campaignIds), so its searches are excluded on each of them; a list serves up to 20 campaigns. Returns the attachments read back. No credits.'),
  detach_microsoft_ads_negative_keyword_list: WP('Detach a shared Microsoft negative list from campaigns', 'Detaches a shared Microsoft Advertising negative keyword list (listId) from campaigns (campaignIds). On live campaigns the list\'s searches can trigger paid ads again. Returns the attachments read back. No credits.', { 'directory-suite': { confirm: 'true to detach the list from a LIVE campaign' } }),
  delete_microsoft_ads_negative_keyword_list: WP('Delete a shared Microsoft negative keyword list', 'Permanently deletes a shared Microsoft Advertising negative keyword list (listId). Campaigns it was attached to stop excluding its searches, so on live campaigns those searches can trigger paid ads again. Returns the result read back. No credits.', { 'directory-suite': { confirm: 'true to delete the list' } }),
  add_pinterest_ads_keywords: W('Add Pinterest ad keywords', 'Adds keywords to a Pinterest ad group (parentId), each with a value (up to 120 characters) and matchType BROAD (default), PHRASE, EXACT or a _NEGATIVE type; a campaign as parentId takes only the _NEGATIVE types. Returns the keywords read back, with Pinterest\'s per-keyword refusals. No credits.'),
  archive_pinterest_ads_keywords: W('Archive Pinterest ad keywords', 'Archives Pinterest keywords by id (keywordIds from list_pinterest_ads_keywords), which is how Pinterest deletes a keyword; the ad group stops serving on those searches. Returns the result read back from Pinterest. No credits.'),
  list_x_ads_accounts: R('List X ad accounts', 'Lists the X ad accounts this brand can act on and the permission level held on each. X grants access per ad account. Returns each account id and name. Read-only; no credits.'),
  list_x_ads_line_items: R('List X line items', 'Lists the line items (X\'s ad groups) on an X ad account, optionally scoped to one campaignId: objective, placements, bid, status and X\'s own servable verdict. limit caps the count. Read-only; no credits.'),
  list_x_ads_promoted_tweets: R('List X promoted posts', 'Lists the promoted posts (the ad creatives) on an X line item (lineItemId) or across the whole ad account, with each one\'s approval status and promoted-tweet id. A promoted post cannot be paused on X; pausing its line item stops it. Read-only; no credits.'),
  list_x_ads_targeting: R('List an X line item\'s targeting', 'Lists every targeting criterion on an X line item (lineItemId) with the id of each. An empty list means the line item is unrestricted and reaches the broadest audience once active, not that it cannot serve. Read-only; no credits.'),
  list_x_ads_funding_instruments: R('List X funding instruments', 'Lists the funding instruments (payment methods) already on an X ad account: id, type, currency, credit limit, credit remaining and whether each can currently fund a campaign. The id is what a new X campaign references. Payment methods are added on X itself; this read changes nothing. Read-only; no credits.'),
  list_x_ads_promotable_users: R('List X promotable accounts', 'Lists the X accounts an ad account may promote, with user ids: FULL (promotable for followers and for posts) or RETWEETS_ONLY (posts only). Read-only; no credits.'),
  list_x_ads_media: R('List X ad media', 'Lists the media library on an X ad account, optionally filtered by mediaType (IMAGE, VIDEO or GIF): the media keys usable in cards and promoted-only posts. limit caps the count. Read-only; no credits.'),
  list_x_ads_cards: R('List X cards', 'Lists the cards on an X ad account with each card_uri and its destination; query filters by name and limit caps the count. Read-only; no credits.'),
  list_x_ads_posts: R('List X posts for ads', 'Lists the posts an X ad account can promote: promoted-only posts by default (timeline NULLCAST), or ORGANIC or ALL. tweetType (DRAFT, PUBLISHED, SCHEDULED), tweetIds and asUserId narrow the list. Read-only; no credits.'),
  preview_x_ads_post: R('Preview X posts as ads', 'Returns a preview page per X post (tweetIds) showing exactly how each appears as an ad, promoted-only posts included. Read-only; no credits.'),
  x_ads_targeting_search: R('Search X targeting options', 'Resolves X targeting ids by name for every vocabulary other than location: kind INTEREST, CONVERSATION, PLATFORM, DEVICE, LANGUAGE, APP_STORE_CATEGORY, NETWORK_OPERATOR, TV_MARKET, TV_SHOW or EVENT, with query (plus osType, countryCode, locale, eventTypes where relevant). Results go into add_x_ads_targeting as criteria [{targetingType, targetingValue}]. TV_SHOW needs a locale from kind TV_MARKET. Read-only; no credits.'),
  x_ads_geo_search: R('Search X targeting locations', 'Looks up X targeting location ids by name (query; locationType COUNTRIES, REGIONS, METROS, CITIES or POSTAL_CODES). X location ids are opaque, so this is how they are obtained; they go into add_x_ads_targeting as locationIds. Read-only; no credits.'),
  create_x_ads_campaign: W('Create an X campaign (paused)', 'Creates a campaign on an X ad account, always paused: name, fundingInstrumentId (an existing payment method on the account; when left out, the usable ones are listed and nothing is created), dailyBudget and totalBudget in the ad account\'s own currency, startTime and endTime. A campaign alone cannot serve on X: it needs a line item and a promoted post underneath. Returns the campaign read back from X.'),
  create_x_ads_line_item: W('Create an X line item (paused)', 'Creates a line item (X\'s ad group) under a campaign, always paused: campaignId, objective, productType, placements, goal, bidStrategy (MAX and TARGET need bidAmount; AUTO lets X bid), bidAmount and totalBudget in the ad account\'s own currency, standardDelivery, startTime and endTime. Targeting and creatives attach to the line item. Returns the line item read back from X.'),
  create_x_ads_promoted_tweet: W('Attach X posts to a line item', 'Attaches existing X posts (tweetIds: the number at the end of each post URL, not the URL) to a line item (lineItemId) as its creatives; X creates one promoted-tweet row per post. On a paused line item and campaign this starts no spend; under an already active line item and campaign it does. Returns the attachment verified by re-reading the line item\'s promoted posts.'),
  create_x_ads_promoted_account: W('Attach a promoted account to an X line item', 'Attaches an X account (userId; defaults to the ad account\'s own promotable account) to a FOLLOWERS line item (lineItemId, productType PROMOTED_ACCOUNT) as its creative. A line item of any other product type is refused. On a paused tree nothing spends; under an already active line item and campaign it starts spend. Returns the attachment read back from the line item.'),
  upload_x_ads_media: W('Upload media to an X ad account', 'Uploads an image or video from a public url (upload_file turns a local file into one) to an X ad account\'s media library, with an optional name, and returns its media_key for create_x_ads_card or create_x_ads_post. Card images need 1:1 (600x600 or more), 1.91:1, 16:9, 9:16, 2:3 or 4:5 at a width of at least 600 pixels.'),
  create_x_ads_card: W('Create an X card', 'Creates an X card, the image or video with a headline or button that an X ad clicks through on. One destination: websiteUrl with a headline title, or an app (iosAppId / googlePlayAppId + countryCode, buttonLabel, optional deep links). Media: mediaKey, or 2 to 6 mediaKeys for a swipeable card. utm {source, medium, campaign, content, term} is appended to websiteUrl without overwriting its own. Returns the card and its card_uri, read back from X.'),
  create_x_ads_post: W('Write a promoted-only X post for ads', 'Writes an X post for ads that is promoted-only: it never appears on the brand\'s timeline or in followers\' feeds and serves only as an ad. text, plus a card (cardUri) or up to 4 media (mediaKeys); asUserId picks the posting account (default: the ad account\'s promotable user); conversationSettings, videoTitle, videoDescription, videoCta, videoCtaUrl and utm are optional. lineItemId attaches it straight to a line item without changing that line item\'s status; if the line item and its campaign are both live, or their status cannot be read, the post is written but not attached. Returns the post read back from X.'),
  add_x_ads_targeting: W('Add targeting to an X line item', 'Adds targeting criteria to an X line item (lineItemId): locationIds from x_ads_geo_search and/or criteria [{targetingType, targetingValue}] from x_ads_targeting_search. X takes one criterion per call, so each is reported individually and partial failures are named; the line item\'s full targeting is read back afterwards. The line item\'s status and budget are not changed; if it is live, or its status cannot be read, and the change would reach more people, nothing is added without confirm:true.'),
  update_x_ads_campaign: W('Edit an X campaign', 'Changes an X campaign\'s name, dailyBudget or totalBudget (in the ad account\'s own currency) or standardDelivery pacing. Lowering dailyBudget slows spend on a running campaign; raising it lets a live campaign spend more. The schedule lives on the line item. Returns a diff against the before-state, with any field X did not move reported as refused.'),
  update_x_ads_line_item: W('Edit an X line item', 'Changes an X line item\'s name, bidAmount, bidStrategy, goal (which also needs bidAmount), startTime, endTime, dailyBudget, totalBudget (in the ad account\'s own currency) or standardDelivery. objective and productType cannot change after creation and are refused by name. On an active line item a higher bid or budget raises real ad spend at once. Returns a diff against an independent re-read, with any field X did not move reported as refused.'),
  set_x_ads_status: W('Switch X campaigns or line items on or off', 'Switches an X campaign (campaignId) or one line item (lineItemId) on (ACTIVE) or off (PAUSED). Switching on starts real ad spend on the next auction; switching off stops it. Delivery needs both the campaign and the line item active, so the result reads the parent back and states whether anything can actually spend. Removal is a separate tool on this connection.'),
  delete_x_ads_object: W('Delete an X campaign, line item or creative', 'Permanently deletes an X campaign, line item, promoted post, promoted account or targeting criterion (type and id; lineItemId where X needs it). Deleting a campaign also deletes its line items and their promoted posts, and X has no undo. Removing a targeting criterion widens the audience. An object with children, live delivery or spend also needs confirmName (its exact name) and confirmChildren (the real child count). The result is confirmed by re-reading the object.'),
  openai_ads_geo_search: R('Search ChatGPT Ads locations', 'Looks up ChatGPT Ads location ids by name (query: countries, regions and markets; limit caps the count). The ids go into create_openai_ads_campaign or update_openai_ads_object as locationIds or excludedLocationIds. Geo and custom audiences are the only list-based targeting on this platform; a campaign with no location targeting runs everywhere available. Read-only; no credits.'),
  preview_openai_ads_ad: R('Preview a ChatGPT Ads ad', 'Returns a preview of an existing ChatGPT Ads ad (adId) and returns a hosted preview URL that expires 24 hours after it is created. Changes nothing about the ad. Read-only; no credits.'),
  create_openai_ads_campaign: W('Create a ChatGPT Ads campaign (paused)', 'Creates a ChatGPT Ads campaign, paused at every level: name, dailyBudget or lifetimeBudget in the ad account\'s own currency, objective, biddingType, countries or locationIds (and exclusions), platforms, startTime and endTime, plus an optional adGroup {name, contextHints, bid settings, ad {creative}} that builds the whole campaign, ad group and ad. The creative is a text and image card: title 3-50 characters, body up to 100, one landing page, one still image; there is no video. Returns the tree read back.'),
  create_openai_ads_ad_group: WP('Create a ChatGPT Ads ad group (paused)', 'Adds a paused ad group to a ChatGPT Ads campaign (campaignId, name). contextHints (up to 2,000 natural-language descriptions of the conversations where the ad belongs) are the targeting. Bidding: left out it is maximize_clicks or maximize_conversions; bidStrategy target_cpa + targetCpa or target_cpc + targetCpc sets a cost target, in the ad account\'s own currency. Returns the ad group read back, noting any bid stored differently.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  create_openai_ads_ad: WP('Create a ChatGPT Ads ad (paused)', 'Creates a paused ad inside a ChatGPT Ads ad group (adGroupId, name, creative). The creative is a text and image card: title 3-50 characters, body up to 100, targetUrl, one still image (imageUrl or fileId); video is refused. OpenAI reviews every ad, and the ad is read back with its review status; the landing page is checked for robots.txt blocks on OpenAI\'s ad crawler. OpenAI may serve the copy rewritten or translated.', { 'directory-suite': { confirm: 'not needed here: nothing is created switched on' } }),
  update_openai_ads_object: W('Edit a ChatGPT Ads campaign, ad group or ad', 'Edits a ChatGPT Ads campaign, ad group or ad in place (level + campaignId, adGroupId or adId): name, budgets in the ad account\'s own currency, geo, platforms, audiences, end time, context hints, bid strategy and amounts, or an ad\'s creative and landing page. Context hints, bidding, targeting and the creative are replaced whole, not merged. A patch that would drop geo, audience or platform targeting, delete a bid or cost target, or demote a bid strategy is refused by name. On an active object a budget, bid or targeting change applies to live ads and real ad spend at once. Status is not changed here. Returns the object read back.'),
  set_openai_ads_budget: W('Set a ChatGPT Ads campaign budget', 'Changes a ChatGPT Ads campaign\'s dailyBudget and/or lifetimeBudget (campaignId), in the ad account\'s own currency. The minimum daily budget is 25.00; a lifetime budget is paced across the campaign\'s dates and has no floor. Raising it on an active campaign increases real spend immediately. Returns the campaign read back.'),
  set_openai_ads_status: W('Switch ChatGPT Ads campaigns, ad groups or ads on or off', 'Switches a ChatGPT Ads campaign, ad group or ad (level + campaignId, adGroupId or adId; level defaults to campaign) on (active) or off (paused). Switching on starts real ad spend; switching off stops it. An ad serves only when it, its ad group and its campaign are all active and the ad has passed OpenAI\'s review. Returns the status read back. Archiving is a separate tool on this connection.'),
  delete_openai_ads_object: W('Archive a ChatGPT Ads campaign, ad group or ad', 'Archives a ChatGPT Ads campaign, ad group or ad (level + campaignId, adGroupId or adId). Archiving is this platform\'s only removal and cannot be undone; archiving a campaign is not documented to cascade to its children. An object with children or live delivery also needs confirmName (its exact name) and confirmChildren (the child count). Reports archived only when OpenAI reads it back as archived.'),
  list_snapchat_ads_accounts: R('List Snapchat ad accounts', 'Lists the Snapchat ad accounts shared with this brand: id, name, currency, timezone, status, and whether each is a test account (which cannot serve real ads). Every other Snapchat Ads tool takes an adAccountId from here. Read-only; no credits.'),
  list_snapchat_ads_campaigns: R('List Snapchat campaigns, ad squads and ads', 'Reads the whole Snapchat ad tree for an ad account (adAccountId): campaigns, ad squads and ads with their statuses. A tier that failed to read is reported in partial rather than as an empty list. Read-only; no credits.'),
  search_snapchat_ads_targeting: R('Search Snapchat targeting options', 'Resolves Snapchat targeting options to the ids an ad squad needs: kind country (at least one is required on every ad squad), region, metro, age_group, gender, language, os_type or interest, with query and limit. Region and metro need a countryCode; interests need a taxonomy (scls, vac or shp). Read-only; no credits.'),
  list_snapchat_ads_profiles: R('List Snapchat public profiles', 'Finds the Snapchat public profile ids an ad account (adAccountId) can post ads as, which every Snapchat creative requires, by reading the ad account\'s sharing policies; resourceType overrides the token tried. A failed read is reported as could-not-tell, never as no profiles. Read-only; no credits.'),
  preview_snapchat_ads_creative: R('Preview a Snapchat creative', 'Returns a Snap-hosted preview page for a Snapchat creative (creativeId, or adId for the creative an ad uses), live for 90 days and viewable without login, with its type and review status. snapcode:true adds a scannable Snapcode image. Read-only; no credits.'),
  upload_snapchat_ads_creative: W('Upload a Snapchat ad creative', 'Uploads an image or video from a public https url (kind video or image; up to 32MB) to a Snapchat ad account and builds the creative an ad points at, returning its creativeId. Required: headline (max 34 characters) and snapProfileId (a public profile). Optional: brandName (max 32), callToAction, landingPageUrl (a web view creative), utm or addUtm, name, aiGenerated. mediaId reuses already-uploaded media; creative:false uploads the media only.'),
  create_snapchat_ads_campaign: W('Create a Snapchat campaign (paused)', 'Creates a Snapchat campaign, always paused: adAccountId, name, objective (AWARENESS_AND_ENGAGEMENT, SALES, TRAFFIC, APP_PROMOTION or LEADS; legacy names are refused), buyModel, startTime and endTime. A campaign alone cannot serve: it needs an ad squad and an ad. Returns the campaign read back from Snapchat.'),
  create_snapchat_ads_ad_squad: W('Create a Snapchat ad squad (paused)', 'Creates a paused ad squad under a Snapchat campaign (campaignId, name): the tier with the budget, bid, targeting, placements and schedule. countries is required. dailyBudget or lifetimeBudget is a plain amount in the ad account\'s own currency (converted to micro-currency; the minimum daily budget is 5); bid is required unless bidStrategy is AUTO_BID. Targeting: age, gender, languages, osType, interests, regions, metros, postalCodes, audiences. Returns the ad squad read back.'),
  create_snapchat_ads_ad: W('Create a Snapchat ad (paused)', 'Creates a paused Snapchat ad inside an ad squad (adSquadId, name, creativeId from upload_snapchat_ads_creative); the ad type is derived from the creative unless type overrides it. Snapchat reviews every ad, and the returned reviewStatus says whether it has been approved or rejected. Returns the ad read back from Snapchat.'),
  set_snapchat_ads_budget: W('Set a Snapchat ad squad budget', 'Changes the budget on a Snapchat ad squad (id): dailyBudget or lifetimeBudget as a plain amount in the ad account\'s own currency, or the Micro variants if already converted (never both). Budgets live on the ad squad, not the campaign. On an active ad squad the new amount applies to real ad spend at once. Returns the budget Snapchat stored, in micro-currency and real money.'),
  set_snapchat_ads_status: W('Switch Snapchat campaigns, ad squads or ads on or off', 'Switches Snapchat campaigns, ad squads or ads (level and ids) on (ACTIVE) or off (PAUSED). Switching on starts real ad spend on the next auction; switching off stops it. Every tier must be active for an ad to serve. Returns the status Snapchat stored for each id. Removal is a separate tool on this connection.'),
  update_snapchat_ads_object: W('Edit a Snapchat campaign, ad squad, ad or creative', 'Edits a Snapchat object in place (level and id). Campaign or ad: name, startTime, endTime. Ad squad: also bid, bidStrategy, pixelId, audiences, excludeAudiences (a targeting change sends its ads back to review). Creative: name, headline (max 34), brandName (max 32), callToAction, landingPageUrl, utm, addUtm (re-submits every ad using it for review). On an active ad squad a bid, schedule or audience change applies to live ads and real ad spend. Fields Snapchat does not allow changing are refused by name. Returns each field read back, before and after.'),
  delete_snapchat_ads_object: W('Delete Snapchat campaigns, ad squads or ads', 'Permanently deletes Snapchat campaigns, ad squads or ads (level and ids); there is no undelete, and deleting a campaign also deletes its ad squads and ads. An object with children or that is active also needs confirmName (its exact name) and confirmChildren (the child count) and is deleted on its own call. Reports an id that still resolves afterwards as not confirmed.'),
  delete_snapchat_ads_creatives: W('Delete Snapchat creatives', 'Permanently deletes Snapchat creatives on an ad account: mode explicit deletes the creative ids named in ids (up to 1,000), mode orphans deletes every creative that no ad and no composite creative uses. A creative an ad still uses cannot be deleted, so no ad is touched. More than 5 creatives, and every orphans delete, also need confirmCount (the count read from the ad account). Reports each id as gone, still present or unknown from a re-read of the ad account; jobId reads a job that was still running, and cancel stops an orphans job.'),
  list_apple_ads_orgs: R('List Apple Ads accounts', 'Lists the Apple Ads ad accounts (also called organizations) these credentials can act as, with the roles held on each, plus currency, time zone and payment model. The connection stays pinned to the one account chosen when it was made. A null payment model means campaigns cannot run. Read-only; no credits.'),
  get_apple_ads_ad_account: R('Get an Apple Ads account', 'Returns the full record for an Apple Ads ad account (id; defaults to the pinned account): name, currency, timezone, payment model, productFeatures and delegated advertiser resources. productFeatures decides whether it runs App Store ads (APPSTORE_APP_MANUAL) or Apple Maps ads (BUSINESS_BRAND_MANUAL). Read-only; no credits.'),
  list_apple_ads_campaigns: R('List Apple Ads campaigns', 'Lists the Apple Ads campaigns on the connected account: status, computed displayStatus, daily budget, bid strategy, countries and placements, and systemStatusReasons when a campaign cannot run. limit and offset page through. Read-only; no credits.'),
  list_apple_ads_ad_groups: R('List Apple Ads ad groups', 'Lists Apple Ads ad groups, for one campaignId or across the whole account: status, displayStatus, charge model, bid and whether Search Match is on. limit and offset page through. Read-only; no credits.'),
  list_apple_ads_keywords: R('List Apple Ads keywords', 'Lists targeting keywords (default) or negative keywords (negative:true) with match type, status and bid, for a campaignId or adGroupId. For negatives, scope campaign (default) returns campaign-level ones and scope adgroup returns every ad-group-level one in the campaign; the reply states which level it counted. limit and offset page through. Read-only; no credits.'),
  list_apple_ads_ads: R('List Apple Ads ads', 'Lists the ads on the Apple Ads account, filtered by adGroupId, campaignId, creativeId or status, or one by id: advertiser status, displayStatus, systemStatus and systemStatusReasons (such as AD_APPROVAL_PENDING while Apple reviews it). includeDeleted shows deleted ones. Read-only; no credits.'),
  list_apple_ads_creatives: R('List Apple Ads creatives', 'Lists the Apple Ads creatives: type, the app and product page each points at, systemStatus (VALID, INVALID, PENDING) and per-placement eligibility. Filters: id, creativeType, systemStatus, name prefix, eligibility, includeDeleted. An empty list is normal for search-results-only accounts, which need no creative. Read-only; no credits.'),
  list_apple_ads_product_pages: R('List App Store product pages', 'Lists the App Store product pages the account can advertise for an app (adamId): the default page and any custom product pages with their productPageId, which a custom-page creative needs. localeDetails:true returns per-language content (name, subtitle, promotional text, screenshots and previews) instead. Read-only; no credits.'),
  list_apple_ads_assets: R('List Apple Ads image assets', 'Lists images in the Apple Ads asset library with format, orientation, dimensions and eligibility, filtered by id, mapsBrandId, promotedObjectType or assetType; shows whether an upload has finished processing before a creative uses it. Read-only; no credits.'),
  list_apple_ads_brands: R('List Apple Maps brands', 'Lists the Apple Maps brands on the Apple Ads account, with eligibility; a brand id is the mapsBrandId that Maps assets, creatives and location groups need. Brands cannot be created here. An empty list is normal for an App Store advertiser. Read-only; no credits.'),
  list_apple_ads_locations: R('List Apple Maps business locations', 'Lists the physical business locations behind an Apple Maps brand (mapsBrandId), filtered by status, eligibility or address fields. Only an OPEN and ELIGIBLE location is targetable, through a location group. Read-only; no credits.'),
  list_apple_ads_location_groups: R('List Apple Maps location groups', 'Lists the location groups (named sets of a brand\'s locations an Apple Maps ad group targets): type STATIC or DYNAMIC, systemStatus and groupTotal, the number of locations in it. A group with groupTotal 0 targets nothing. includeDeleted shows soft-deleted groups. Read-only; no credits.'),
  search_apple_ads_apps: R('Search App Store apps for Apple Ads', 'Finds the App Store app to advertise and its adamId. With no arguments it lists the apps this Apple Ads organization owns (only those can be promoted); query searches the App Store by name or developer; adamId returns one app with availableStorefronts, the countries it can be advertised in. Read-only; no credits.'),
  check_apple_ads_app_eligibility: R('Check an app\'s Apple Ads eligibility', 'Returns whether an app (adamId) may be advertised per placement, country or region and device class: ELIGIBLE or INELIGIBLE, with the minimum age rating for each market. No rows usually means the app is not owned by this organization, not that it is ineligible. Read-only; no credits.'),
  search_apple_ads_geo: R('Search Apple Ads targeting locations', 'Resolves a place name (query, at least 2 characters, or "*") into the geo ids an Apple Ads ad group targets (countryIds, adminAreaIds, localityIds, postalCodeIds). supplySource APPSTORE or MAPS is required; APPSTORE has no postal codes and MAPS covers only the US and Canada. geos looks up ids already held. Read-only; no credits.'),
  list_apple_ads_supported_languages: R('List Apple Ads markets and languages', 'Lists every country and region Apple Ads serves with the languages supported in each, for validating a locale on a creative or ad group before it is set. Read-only; no credits.'),
  create_apple_ads_campaign: W('Create an Apple Ads campaign (paused)', 'Creates an Apple Ads campaign promoting an iOS app, always paused: name (unique across the organization), appAdamId, dailyBudget (a decimal string in the ad account\'s own currency, e.g. "25.00"), countries (ISO codes), placements (default App Store search results, which needs no creative), bidStrategyType (MANUAL_CPT default or MAX_CONVERSIONS, where bid is the target cost per acquisition), startTime and endTime. Returns the campaign read back.'),
  create_apple_ads_ad_group: W('Create an Apple Ads ad group (paused)', 'Creates a paused ad group inside an Apple Ads campaign (campaignId, name): defaultBid (the most paid per tap, a decimal string in the ad account\'s own currency), startTime, endTime, searchMatch (automated keyword matching), the charge model, and targeting (geo ids from search_apple_ads_geo, device, age, gender, app downloaders, dayparts, or Apple Maps locationGroupIds and radius). Keywords are added separately. Returns the ad group read back.'),
  add_apple_ads_keywords: W('Add keywords to an Apple Ads ad group', 'Adds targeting keywords to an Apple Ads ad group (adGroupId): keywords [{text, matchType, bid}], matchType EXACT (default), BROAD, PHRASE or CATEGORY, bid in the ad account\'s own currency. Up to 1000 per call and 5000 per ad group; each is sent separately and refusals are named. Keywords are created enabled but serve only once the ad group and campaign are enabled. Returns the ad group\'s keywords read back.'),
  add_apple_ads_negative_keywords: W('Add negative keywords on Apple Ads', 'Adds negative keywords (search terms the ads must not show for) to an Apple Ads campaign (campaignId) or one ad group (adGroupId), never both: keywords [{text, matchType}] with matchType BROAD (default) or EXACT. Negatives only restrict where ads show and cannot increase spend. Text and match type cannot change later.'),
  create_apple_ads_creative: W('Create an Apple Ads creative', 'Creates an Apple Ads creative (name, creativeType): DEFAULT_PRODUCT_PAGE needs adamId; CUSTOM_PRODUCT_PAGE needs adamId and productPageId; LOCAL_ADS_SEARCH_CREATIVE (Apple Maps) needs mapsBrandId and assetIds from upload_apple_ads_asset, with localizedText and defaultLocale. App Store ads are built from the product page, so they take no uploaded imagery. A creative spends nothing and has no status. Type and destination are fixed after creation.'),
  create_apple_ads_ad: W('Create an Apple Ads ad (paused)', 'Creates a paused Apple Ads ad showing one creative in one ad group (adGroupId, creativeId, name). Ads attach only to campaigns placed on the App Store search tab; a search-results campaign needs no ad. The creative must be VALID. Only one ad per ad group can be enabled at a time. Creative and ad group are fixed after creation. Returns the ad read back.'),
  upload_apple_ads_asset: W('Upload an Apple Maps image asset', 'Uploads a PNG, JPG or HEIC image (imageUrl; upload_file turns a local file into one) into the Apple Ads asset library for an Apple Maps brand (mapsBrandId), for a LOCAL_ADS_SEARCH_CREATIVE. Uploads for App Store apps are refused by Apple. Processing is asynchronous; list_apple_ads_assets shows when it is ready. Spends nothing.'),
  create_apple_ads_location_group: W('Create an Apple Maps location group', 'Creates a location group, the set of an Apple Maps brand\'s locations (mapsBrandId) an ad group promotes: name, description, groupType STATIC with locationIds from list_apple_ads_locations, or DYNAMIC with rules (adminArea as the full English name, locality as country|adminArea|locality). A dynamic group starts PENDING. A group spends nothing; an ad group targets it through targeting.locationGroupIds.'),
  update_apple_ads_object: W('Edit an Apple Ads object', 'Edits an Apple Ads object (level and id) with only the fields sent. Campaign: name, dailyBudget (in the ad account\'s own currency), startTime, endTime, countries, bidStrategyType. Ad group: name, defaultBid, startTime, endTime, searchMatch, targeting. Keyword: bid. Creative or ad: name. Location group: name, description, locationIds or rules. Every array replaces rather than merges. On an enabled object a higher budget or bid raises real ad spend at once. Status is never changed here. Returns the object read back.'),
  set_apple_ads_status: W('Switch Apple Ads objects on or off', 'Switches an Apple Ads campaign, ad group, keyword, negative keyword or ad (level and id) on (ENABLED) or off (PAUSED). Enabling starts real ad spend once the object and every parent above it are enabled; pausing stops it immediately. Returns the status Apple stored. Removal is a separate tool on this connection.'),
  delete_apple_ads_object: W('Delete an Apple Ads campaign, ad group, keyword or ad', 'Permanently deletes an Apple Ads campaign, ad group, keyword, negative keyword or ad (level and id). Apple has no undelete, and deleting a campaign also deletes every ad group, keyword and ad under it. A campaign or ad group with children or that is running also needs confirmName (its exact name) and confirmChildren (the child count). The result is confirmed by re-reading the object.'),
  list_amazon_ads_profiles: R('List Amazon Ads profiles', 'Lists the Amazon Ads advertiser profiles shared with this brand, one per advertiser per marketplace: profileId, marketplace, currency, seller or vendor, account name. Every other Amazon Ads tool takes amazonProfileId from here. Read-only; no credits.'),
  list_amazon_ads_campaigns: R('List Amazon Ads campaigns and objects', 'Lists objects on one Amazon Ads profile (amazonProfileId) by level: Sponsored Products campaigns (default), ad groups, keywords, negative keywords, campaign negative keywords, product ads, product targets and negative targets; portfolios; Sponsored Brands campaigns, ad groups and ads. Filters: campaignId, adGroupId, ids, states (ENABLED, PAUSED, ARCHIVED); limit and nextToken page through. Read-only; no credits.'),
  check_amazon_ads_product_eligibility: R('Check Amazon product ad eligibility', 'Returns whether products can be advertised on Amazon (asins and/or skus, up to 50; adType sp, sb or sd): ELIGIBLE, ELIGIBLE_WITH_WARNING or INELIGIBLE per product, with Amazon\'s reason (such as out of stock or not in the Buy Box) and help link. Read-only; no credits.'),
  create_amazon_ads_campaign: W('Create an Amazon Sponsored Products campaign (paused)', 'Creates an Amazon Sponsored Products campaign, always paused: amazonProfileId, name, targetingType AUTO (Amazon chooses searches) or MANUAL (keywords and targets added separately), dailyBudget as a plain amount in the ad account\'s own currency (not micros), biddingStrategy, placementAdjustments, startDate and endDate. Returns the campaign read back.'),
  create_amazon_ads_ad_group: W('Create an Amazon ad group (paused)', 'Creates a paused ad group inside an Amazon Sponsored Products campaign (campaignId, name, defaultBid). defaultBid is the cost-per-click bid in the ad account\'s own currency for any keyword without its own bid. Returns the ad group read back.'),
  add_amazon_ads_keywords: W('Add keywords to an Amazon ad group', 'Adds keywords to an Amazon Sponsored Products ad group (campaignId, adGroupId) on a MANUAL campaign, created paused: keywords [{text, matchType BROAD, PHRASE or EXACT, bid}], bids in the ad account\'s own currency. negative:true adds negative keywords instead (NEGATIVE_EXACT, NEGATIVE_PHRASE, or NEGATIVE_BROAD on an ad group), which apply at once and only exclude searches; with no adGroupId a negative covers the campaign. Up to 1000 per call, refusals reported per keyword.'),
  create_amazon_ads_product_ads: W('Add products to an Amazon ad group (paused)', 'Puts products into an Amazon Sponsored Products ad group (campaignId, adGroupId) as paused product ads: skus on a seller profile, asins on a vendor profile (the wrong kind is refused). Amazon builds the ad from the product listing, so there is no image or video to upload.'),
  add_amazon_ads_targets: W('Add product targets to an Amazon ad group', 'Adds product targeting to an Amazon Sponsored Products ad group (campaignId, adGroupId), created paused: targets [{asin} | {category} | {brand} | {expression: [{type, value}]}, optional bid each in the ad account\'s own currency], with refinements such as price, rating or Prime in expression. negative:true excludes an ASIN or brand instead, applied at once; with no adGroupId it covers the whole campaign.'),
  set_amazon_ads_status: W('Switch Amazon ads on or off', 'Switches Amazon Sponsored Products campaigns, ad groups, keywords, product ads or product targets, or Sponsored Brands campaigns, ad groups or ads (level and ids) on (ENABLED) or off (PAUSED). Switching on starts real ad spend; switching off stops it. Returns the status read back. Removal is a separate tool on this connection.'),
  set_amazon_ads_budget: W('Set an Amazon campaign budget', 'Changes an Amazon campaign budget (campaignId): a Sponsored Products daily budget (level campaign, default) or a Sponsored Brands campaign budget (level sb_campaign, daily or lifetime as built), dailyBudget as a plain amount in the ad account\'s own currency. Raising the budget of an enabled campaign lets it spend more. Returns the budget read back.'),
  update_amazon_ads_object: W('Edit an Amazon Ads object', 'Edits an Amazon object in place (level and id): a Sponsored Products campaign\'s name, startDate, endDate ("" clears it), biddingStrategy or placementAdjustments (merged; 0 clears one); an ad group\'s name or defaultBid; a keyword or product target bid; a Sponsored Brands campaign name or dates; a Sponsored Brands ad group or ad name. Bids are in the ad account\'s own currency. On an enabled object a higher bid raises real ad spend at once. Budget and status are separate tools. Returns the object read back.'),
  delete_amazon_ads_object: W('Archive Amazon campaigns, ad groups, keywords or ads', 'Archives Amazon objects (level and ids): Sponsored Products campaigns, ad groups, keywords, negative keywords, product ads, product targets and negative targets; Sponsored Brands campaigns, ad groups and ads. Amazon\'s delete archives, and an archived object can never be enabled again, so it is permanent. A campaign also needs confirmName (its exact name), one campaign per call.'),
});

const DIRECTORY_FOCUSED = Object.freeze({
  'directory-research': Object.freeze([
    'find_competitors', 'competitor_teardown', 'pull_competitor_ads', 'research_ads', 'search_meta_ads', 'search_google_ads',
    'search_linkedin_ads', 'search_tiktok_ads', 'search_tiktok', 'search_instagram', 'search_youtube', 'search_reddit', 'search_threads',
    'check_ad_policy', 'analyze_video', 'find_creators', 'get_brand', 'list_swipefile', 'hermoso_credits',
  ]),
  'directory-scheduler': Object.freeze([
    'list_connectors', 'list_connector_accounts', 'list_meta_pages', 'list_linkedin_pages', 'list_pinterest_boards',
    'tiktok_creator_info', 'list_scheduled', 'list_published_posts', 'post_performance', 'list_inbox', 'get_brand',
    'upload_file', 'schedule_post', 'reschedule_post', 'cancel_scheduled', 'retry_scheduled', 'post_to_meta', 'post_to_x',
    'post_to_linkedin', 'post_to_pinterest', 'post_to_bluesky', 'post_to_telegram', 'post_to_youtube', 'post_to_tiktok',
    'reply_to_inbox_item',
  ]),
  'directory-scheduler-plugin': Object.freeze([
    'list_connectors', 'list_connector_accounts', 'list_meta_pages', 'list_linkedin_pages', 'list_pinterest_boards',
    'tiktok_creator_info', 'list_scheduled', 'list_published_posts', 'post_performance', 'get_brand',
    'upload_file', 'schedule_post', 'reschedule_post', 'cancel_scheduled', 'retry_scheduled', 'post_to_meta', 'post_to_x',
    'post_to_linkedin', 'post_to_pinterest', 'post_to_bluesky', 'post_to_telegram', 'post_to_youtube', 'post_to_tiktok',
  ]),
  'directory-reports': Object.freeze([
    'list_connectors', 'list_connector_accounts', 'get_brand', 'list_meta_pages', 'list_meta_ads', 'meta_insights',
    'meta_page_insights', 'instagram_insights', 'list_google_ads_campaigns', 'google_ads_report', 'google_ads_keyword_ideas',
    'list_linkedin_ads_campaigns', 'linkedin_ads_report', 'list_tiktok_ads_campaigns', 'tiktok_ads_report',
    'list_microsoft_ads_campaigns', 'microsoft_ads_report', 'list_reddit_ads_campaigns', 'reddit_ads_report',
    'list_pinterest_ads_campaigns', 'pinterest_ads_report', 'list_x_ads_campaigns', 'x_ads_report',
    'list_openai_ads_campaigns', 'openai_ads_report', 'list_analytics_properties', 'analytics_report',
    'list_search_console_sites', 'search_console_performance',
  ]),
  'directory-creators': Object.freeze([
    'find_creators', 'save_to_swipefile', 'list_swipefile', 'update_saved_creator', 'create_creator_campaign',
    'read_creator_campaigns', 'update_creator_campaign', 'preview_creator_campaign', 'creator_campaign_link',
    'bulk_invite_creators', 'email_campaign_creator', 'review_campaign_creator', 'list_campaign_posts',
    'review_campaign_post', 'creator_campaign_report', 'get_brand', 'hermoso_credits',
  ]),
  'directory-launch': Object.freeze([
    'get_brand', 'list_pages', 'get_page', 'upload_file', 'publish_page', 'update_page', 'rollback_page', 'unpublish_page',
    'audit_page', 'find_domain', 'list_domains', 'connect_domain', 'domain_status', 'disconnect_domain', 'list_dns_records',
    'set_dns_record', 'delete_dns_record', 'set_email_forwarding', 'start_payments_onboarding', 'payments_status',
    'list_site_payments', 'set_site_payments_mode', 'site_logs', 'list_site_users', 'list_site_usage', 'set_site_spend_cap',
    'hermoso_tag_report', 'hermoso_credits',
  ]),
  'directory-ads-manager': Object.freeze([
    'list_meta_pages', 'list_meta_ads', 'find_meta_audiences', 'preview_meta_ad', 'create_meta_campaign', 'create_meta_adset',
    'create_meta_ad', 'update_meta_object', 'set_meta_campaign_status', 'delete_meta_object',
    'list_google_ads_campaigns', 'find_google_ads_locations', 'create_google_ads_campaign', 'create_google_ads_ad_group',
    'create_google_ads_ad', 'add_google_ads_keywords', 'set_google_ads_budget', 'set_google_ads_status', 'delete_google_ads_object',
    'list_tiktok_ads_accounts', 'list_tiktok_ads_campaigns', 'list_tiktok_ads_identities', 'upload_tiktok_ads_creative',
    'create_tiktok_ads_campaign', 'create_tiktok_ads_ad_group', 'create_tiktok_ads_ad', 'set_tiktok_ads_status',
    'set_tiktok_ads_budget', 'delete_tiktok_ads_object', 'upload_file',
  ]),
  'directory-seo': Object.freeze([
    'get_brand', 'hermoso_credits', 'list_connectors',
    'ai_search_visibility', 'ai_search_visibility_history', 'set_ai_search_watch',
    'audit_url', 'audit_page', 'generate_llms_txt_and_schema', 'apply_llms_txt_and_schema',
    'seo_keyword_research', 'seo_content_brief', 'write_and_publish_seo_post', 'seo_post_performance',
    'list_pages', 'get_page', 'publish_page', 'update_page',
    'post_to_wordpress', 'post_to_shopify_blog', 'post_to_webflow', 'post_to_wix',
    'list_search_console_sites', 'search_console_performance', 'search_console_url_inspection', 'connect_page_to_search_console',
    'submit_search_console_sitemap', 'submit_indexnow', 'bing_webmaster_traffic', 'submit_bing_webmaster_urls',
  ]),
  'directory-email': Object.freeze([
    'get_brand', 'hermoso_credits', 'list_connectors', 'list_email_mailboxes', 'set_email_sender',
    'find_leads', 'search_companies', 'find_company_contacts', 'verify_emails', 'check_email_address', 'check_domain_email_health',
    'add_email_leads', 'list_email_leads', 'update_email_lead', 'stop_email_lead',
    'save_email_sequence', 'list_email_sequences', 'enroll_email_leads', 'set_email_sequence_status', 'email_pipeline',
    'list_email_drafts', 'review_email_drafts', 'send_email',
    'list_email_replies', 'get_email_conversation', 'label_email_reply', 'draft_email_reply', 'list_reply_drafts', 'review_reply_draft',
    'sync_email_replies_to_hubspot',
  ]),
});

export const SUITE_SET_ID = 'directory-suite';
export const SUITE_FROM = Object.freeze(['directory-scheduler', 'directory-research', 'directory-reports', 'directory-ads-manager', 'directory-creators', 'directory-launch']);
export const SUITE_EXTRA = Object.freeze([
  'list_shopify_stores',
  'list_shopify_products',
  'list_shopify_orders',
  'shopify_sales_report',
  'list_shopify_discount_codes',
  'list_shopify_locations',
  'get_shopify_inventory',
  'list_shopify_blogs',
  'list_shopify_articles',
  'get_shopify_article',
  'get_shopify_cart_recovery',
  'shopify_cart_recovery_report',
  'list_shopify_marketing_activities',
  'post_to_shopify_blog',
  'update_shopify_article',
  'delete_shopify_article',
  'create_shopify_discount_code',
  'disable_shopify_discount_code',
  'publish_to_shopify_product',
  'set_shopify_inventory',
  'update_shopify_order',
  'fulfill_shopify_order',
  'record_shopify_marketing_activity',
  'delete_shopify_marketing_activity',
  'list_email_mailboxes',
  'search_email',
  'get_email_thread',
  'list_email_folders',
  'list_email_replies',
  'get_email_conversation',
  'check_email_address',
  'check_domain_email_health',
  'send_email',
  'save_email_draft',
  'send_email_draft',
  'search_inbox',
  'inbox_stats',
  'list_shopify_customers',
  'get_shopify_customer',
  'get_shopify_product',
  'create_shopify_product',
  'update_shopify_product',
  'delete_shopify_product',
  'list_shopify_collections',
  'get_shopify_collection',
  'create_shopify_collection',
  'update_shopify_collection',
  'delete_shopify_collection',
  'add_products_to_shopify_collection',
  'remove_products_from_shopify_collection',
  'list_shopify_pages',
  'get_shopify_page',
  'create_shopify_page',
  'update_shopify_page',
  'delete_shopify_page',
  'list_shopify_redirects',
  'create_shopify_redirect',
  'update_shopify_redirect',
  'delete_shopify_redirect',
  'get_shopify_discount',
  'activate_shopify_discount',
  'deactivate_shopify_discount',
  'delete_shopify_discount',
  'list_shopify_draft_orders',
  'get_shopify_draft_order',
  'list_scheduled_emails',
  'get_scheduled_email',
  'cancel_scheduled_email',
  'create_email_folder',
  'rename_email_folder',
  'delete_email_folder',
  'list_email_signatures',
  'get_email_signature',
  'create_email_signature',
  'update_email_signature',
  'delete_email_signature',
  'archive_inbox_conversation',
  'unarchive_inbox_conversation',
  'mark_inbox_conversation_read',
  'delete_inbox_conversation',
  'search_linkedin_ads_targeting',
  'linkedin_audience_count',
  'create_linkedin_ads_campaign_group',
  'create_linkedin_ads_campaign',
  'update_linkedin_ads_campaign',
  'set_linkedin_ads_budget',
  'set_linkedin_ads_status',
  'create_linkedin_ads_creative',
  'update_linkedin_ads_creative',
  'delete_linkedin_ads_object',
  'microsoft_ads_geo_search',
  'search_microsoft_ads_profiles',
  'list_microsoft_ads_profile_targeting',
  'list_microsoft_ads_negative_keywords',
  'create_microsoft_ads_campaign',
  'create_microsoft_ads_ad_group',
  'create_microsoft_ads_ad',
  'create_microsoft_ads_image_ad',
  'upload_microsoft_ads_video',
  'add_microsoft_ads_keywords',
  'add_microsoft_ads_negative_keywords',
  'remove_microsoft_ads_negative_keywords',
  'set_microsoft_ads_profile_targeting',
  'set_microsoft_ads_budget',
  'set_microsoft_ads_bidding',
  'set_microsoft_ads_status',
  'delete_microsoft_ads_object',
  'search_pinterest_ads_targeting',
  'list_pinterest_ads_keywords',
  'create_pinterest_ads_campaign',
  'create_pinterest_ads_ad_group',
  'create_pinterest_ads_ad',
  'update_pinterest_ads_ad_group',
  'update_pinterest_ads_ad',
  'set_pinterest_ads_budget',
  'set_pinterest_ads_status',
  'delete_pinterest_ads_object',
  'list_reddit_ads_profiles',
  'search_reddit_ads_targeting',
  'check_reddit_ads_target_cost_eligibility',
  'list_reddit_ads_posts',
  'list_reddit_ads_funding_instruments',
  'list_reddit_ads_saved_audiences',
  'list_reddit_ads_assets',
  'get_reddit_ads_asset',
  'get_reddit_ads_asset_uploads',
  'get_reddit_ads_max_template',
  'create_reddit_ads_post',
  'update_reddit_ads_post',
  'create_reddit_ads_campaign',
  'create_reddit_ads_ad_group',
  'create_reddit_ads_ad',
  'create_reddit_ads_max_campaign',
  'update_reddit_ads_max_template',
  'update_reddit_ads_campaign',
  'update_reddit_ads_ad_group',
  'update_reddit_ads_ad',
  'set_reddit_ads_status',
  'delete_reddit_ads_object',
  'upload_reddit_ads_assets',
  'rename_reddit_ads_asset',
  'create_reddit_ads_saved_audience',
  'update_reddit_ads_saved_audience',
  'create_microsoft_ads_negative_keyword_list',
  'add_microsoft_ads_negative_keyword_list_keywords',
  'remove_microsoft_ads_negative_keyword_list_keywords',
  'attach_microsoft_ads_negative_keyword_list',
  'detach_microsoft_ads_negative_keyword_list',
  'delete_microsoft_ads_negative_keyword_list',
  'add_pinterest_ads_keywords',
  'archive_pinterest_ads_keywords',
  'list_x_ads_accounts',
  'list_x_ads_line_items',
  'list_x_ads_promoted_tweets',
  'list_x_ads_targeting',
  'list_x_ads_funding_instruments',
  'list_x_ads_promotable_users',
  'list_x_ads_media',
  'list_x_ads_cards',
  'list_x_ads_posts',
  'preview_x_ads_post',
  'x_ads_targeting_search',
  'x_ads_geo_search',
  'create_x_ads_campaign',
  'create_x_ads_line_item',
  'create_x_ads_promoted_tweet',
  'create_x_ads_promoted_account',
  'upload_x_ads_media',
  'create_x_ads_card',
  'create_x_ads_post',
  'add_x_ads_targeting',
  'update_x_ads_campaign',
  'update_x_ads_line_item',
  'set_x_ads_status',
  'delete_x_ads_object',
  'openai_ads_geo_search',
  'preview_openai_ads_ad',
  'create_openai_ads_campaign',
  'create_openai_ads_ad_group',
  'create_openai_ads_ad',
  'update_openai_ads_object',
  'set_openai_ads_budget',
  'set_openai_ads_status',
  'delete_openai_ads_object',
  'list_snapchat_ads_accounts',
  'list_snapchat_ads_campaigns',
  'search_snapchat_ads_targeting',
  'list_snapchat_ads_profiles',
  'preview_snapchat_ads_creative',
  'upload_snapchat_ads_creative',
  'create_snapchat_ads_campaign',
  'create_snapchat_ads_ad_squad',
  'create_snapchat_ads_ad',
  'set_snapchat_ads_budget',
  'set_snapchat_ads_status',
  'update_snapchat_ads_object',
  'delete_snapchat_ads_object',
  'delete_snapchat_ads_creatives',
  'list_apple_ads_orgs',
  'get_apple_ads_ad_account',
  'list_apple_ads_campaigns',
  'list_apple_ads_ad_groups',
  'list_apple_ads_keywords',
  'list_apple_ads_ads',
  'list_apple_ads_creatives',
  'list_apple_ads_product_pages',
  'list_apple_ads_assets',
  'list_apple_ads_brands',
  'list_apple_ads_locations',
  'list_apple_ads_location_groups',
  'search_apple_ads_apps',
  'check_apple_ads_app_eligibility',
  'search_apple_ads_geo',
  'list_apple_ads_supported_languages',
  'create_apple_ads_campaign',
  'create_apple_ads_ad_group',
  'add_apple_ads_keywords',
  'add_apple_ads_negative_keywords',
  'create_apple_ads_creative',
  'create_apple_ads_ad',
  'upload_apple_ads_asset',
  'create_apple_ads_location_group',
  'update_apple_ads_object',
  'set_apple_ads_status',
  'delete_apple_ads_object',
  'list_amazon_ads_profiles',
  'list_amazon_ads_campaigns',
  'check_amazon_ads_product_eligibility',
  'create_amazon_ads_campaign',
  'create_amazon_ads_ad_group',
  'add_amazon_ads_keywords',
  'create_amazon_ads_product_ads',
  'add_amazon_ads_targets',
  'set_amazon_ads_status',
  'set_amazon_ads_budget',
  'update_amazon_ads_object',
  'delete_amazon_ads_object',
]);
export const SUITE_TOOLS = Object.freeze([
  'get_brand', 'list_brands', 'use_brand', 'hermoso_credits', 'list_connectors', 'list_connector_accounts', 'upload_file',
  'schedule_post', 'list_scheduled', 'reschedule_post', 'cancel_scheduled', 'retry_scheduled', 'list_published_posts', 'list_meta_pages', 'list_pinterest_boards', 'list_linkedin_pages',
  'list_inbox', 'reply_to_inbox_item',
  'instagram_insights', 'post_performance', 'meta_page_insights', 'tiktok_creator_info', 'list_analytics_properties', 'analytics_report', 'list_search_console_sites', 'search_console_performance',
  'research_ads', 'search_meta_ads', 'search_google_ads', 'search_tiktok', 'search_instagram', 'search_youtube', 'search_reddit', 'pull_competitor_ads', 'find_competitors', 'analyze_video', 'check_ad_policy',
  'list_meta_ads', 'meta_insights', 'preview_meta_ad', 'set_meta_campaign_status', 'update_meta_object',
  'list_google_ads_campaigns', 'google_ads_report', 'set_google_ads_status', 'set_google_ads_budget', 'google_ads_keyword_ideas',
  'list_tiktok_ads_accounts', 'list_tiktok_ads_campaigns', 'tiktok_ads_report', 'set_tiktok_ads_status', 'set_tiktok_ads_budget',
  'find_creators', 'list_swipefile', 'read_creator_campaigns',
  'list_shopify_stores', 'shopify_sales_report',
  'list_pages', 'publish_page',
]);
export const DIRECTORY_CURATED = Object.freeze({
  ...DIRECTORY_FOCUSED,
  [SUITE_SET_ID]: SUITE_TOOLS,
});
export function curatedSourceTok(tok, name, has) {
  if (tok !== SUITE_SET_ID || has(tok)) return tok;
  for (const t of SUITE_FROM) if (DIRECTORY_FOCUSED[t].includes(name) && has(t)) return t;
  return tok;
}
export const CURATED_SPLITS = Object.freeze({
  list_shopify_customers: Object.freeze({ from: 'manage_shopify_customers', set: Object.freeze({"action":"list"}), params: Object.freeze(['search', 'email', 'phone', 'tag', 'query', 'cursor', 'limit']) }),
  get_shopify_customer: Object.freeze({ from: 'manage_shopify_customers', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  get_shopify_product: Object.freeze({ from: 'manage_shopify_products', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  create_shopify_product: Object.freeze({ from: 'manage_shopify_products', set: Object.freeze({"action":"create"}), params: Object.freeze(['title!', 'description', 'vendor', 'productType', 'tags', 'handle', 'seoTitle', 'seoDescription', 'templateSuffix', 'status', 'price', 'compareAtPrice', 'sku', 'options', 'variants', 'images', 'addToCollections', 'confirm']) }),
  update_shopify_product: Object.freeze({ from: 'manage_shopify_products', set: Object.freeze({"action":"update"}), params: Object.freeze(['id!', 'title', 'description', 'handle', 'vendor', 'productType', 'tags', 'seoTitle', 'seoDescription', 'templateSuffix', 'addToCollections', 'removeFromCollections', 'confirm']) }),
  delete_shopify_product: Object.freeze({ from: 'manage_shopify_products', set: Object.freeze({"action":"delete"}), params: Object.freeze(['id', 'ids', 'confirm']) }),
  list_shopify_collections: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"list"}), params: Object.freeze(['type', 'title', 'query', 'limit']) }),
  get_shopify_collection: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  create_shopify_collection: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"create"}), params: Object.freeze(['title!', 'description', 'handle', 'sortOrder', 'seoTitle', 'seoDescription', 'imageUrl', 'imageAlt', 'templateSuffix', 'productIds', 'conditions', 'matchType', 'publish']) }),
  update_shopify_collection: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"update"}), params: Object.freeze(['id!', 'title', 'description', 'handle', 'sortOrder', 'seoTitle', 'seoDescription', 'imageUrl', 'imageAlt', 'templateSuffix', 'matchType', 'addConditions', 'removeSourceIds']) }),
  delete_shopify_collection: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"delete"}), params: Object.freeze(['id!', 'confirm']) }),
  add_products_to_shopify_collection: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"add_products"}), params: Object.freeze(['id!', 'productIds!']) }),
  remove_products_from_shopify_collection: Object.freeze({ from: 'manage_shopify_collections', set: Object.freeze({"action":"remove_products"}), params: Object.freeze(['id!', 'productIds!']) }),
  list_shopify_pages: Object.freeze({ from: 'manage_shopify_pages', set: Object.freeze({"action":"list"}), params: Object.freeze(['title', 'published', 'query', 'limit']) }),
  get_shopify_page: Object.freeze({ from: 'manage_shopify_pages', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  create_shopify_page: Object.freeze({ from: 'manage_shopify_pages', set: Object.freeze({"action":"create"}), params: Object.freeze(['title!', 'body', 'handle', 'published', 'publishDate', 'templateSuffix']) }),
  update_shopify_page: Object.freeze({ from: 'manage_shopify_pages', set: Object.freeze({"action":"update"}), params: Object.freeze(['id!', 'title', 'body', 'handle', 'published', 'publishDate', 'templateSuffix']) }),
  delete_shopify_page: Object.freeze({ from: 'manage_shopify_pages', set: Object.freeze({"action":"delete"}), params: Object.freeze(['id!', 'confirm']) }),
  list_shopify_redirects: Object.freeze({ from: 'manage_shopify_redirects', set: Object.freeze({"action":"list"}), params: Object.freeze(['path', 'target', 'query', 'limit']) }),
  create_shopify_redirect: Object.freeze({ from: 'manage_shopify_redirects', set: Object.freeze({"action":"create"}), params: Object.freeze(['path', 'target', 'redirects']) }),
  update_shopify_redirect: Object.freeze({ from: 'manage_shopify_redirects', set: Object.freeze({"action":"update"}), params: Object.freeze(['id!', 'path', 'target']) }),
  delete_shopify_redirect: Object.freeze({ from: 'manage_shopify_redirects', set: Object.freeze({"action":"delete"}), params: Object.freeze(['id', 'ids', 'confirm']) }),
  get_shopify_discount: Object.freeze({ from: 'manage_shopify_discounts', set: Object.freeze({"action":"get"}), params: Object.freeze(['id', 'code']) }),
  activate_shopify_discount: Object.freeze({ from: 'manage_shopify_discounts', set: Object.freeze({"action":"activate"}), params: Object.freeze(['id', 'code', 'confirm']) }),
  deactivate_shopify_discount: Object.freeze({ from: 'manage_shopify_discounts', set: Object.freeze({"action":"deactivate"}), params: Object.freeze(['id', 'code', 'confirm']) }),
  delete_shopify_discount: Object.freeze({ from: 'manage_shopify_discounts', set: Object.freeze({"action":"delete"}), params: Object.freeze(['id', 'code', 'confirm']) }),
  list_shopify_draft_orders: Object.freeze({ from: 'manage_shopify_draft_orders', set: Object.freeze({"action":"list"}), params: Object.freeze(['status', 'query', 'limit']) }),
  get_shopify_draft_order: Object.freeze({ from: 'manage_shopify_draft_orders', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  list_scheduled_emails: Object.freeze({ from: 'manage_scheduled_emails', set: Object.freeze({"action":"list"}), params: Object.freeze(['status', 'limit', 'cursor']) }),
  get_scheduled_email: Object.freeze({ from: 'manage_scheduled_emails', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  cancel_scheduled_email: Object.freeze({ from: 'manage_scheduled_emails', set: Object.freeze({"action":"cancel"}), params: Object.freeze(['id!']) }),
  create_email_folder: Object.freeze({ from: 'manage_email_folder', set: Object.freeze({"action":"create"}), params: Object.freeze(['mailbox', 'name!', 'parent']) }),
  rename_email_folder: Object.freeze({ from: 'manage_email_folder', set: Object.freeze({"action":"rename"}), params: Object.freeze(['mailbox', 'folder!', 'name!']) }),
  delete_email_folder: Object.freeze({ from: 'manage_email_folder', set: Object.freeze({"action":"delete"}), params: Object.freeze(['mailbox', 'folder!', 'confirm']) }),
  list_email_signatures: Object.freeze({ from: 'manage_email_signatures', set: Object.freeze({"action":"list"}), params: Object.freeze([]) }),
  get_email_signature: Object.freeze({ from: 'manage_email_signatures', set: Object.freeze({"action":"get"}), params: Object.freeze(['id!']) }),
  create_email_signature: Object.freeze({ from: 'manage_email_signatures', set: Object.freeze({"action":"create"}), params: Object.freeze(['name!', 'html!', 'text', 'defaultFor']) }),
  update_email_signature: Object.freeze({ from: 'manage_email_signatures', set: Object.freeze({"action":"update"}), params: Object.freeze(['id!', 'name', 'html', 'text', 'defaultFor']) }),
  delete_email_signature: Object.freeze({ from: 'manage_email_signatures', set: Object.freeze({"action":"delete"}), params: Object.freeze(['id!']) }),
  archive_inbox_conversation: Object.freeze({ from: 'manage_inbox_conversation', set: Object.freeze({"action":"archive"}), params: Object.freeze(['channel', 'conversationId', 'id']) }),
  unarchive_inbox_conversation: Object.freeze({ from: 'manage_inbox_conversation', set: Object.freeze({"action":"unarchive"}), params: Object.freeze(['channel', 'conversationId', 'id']) }),
  mark_inbox_conversation_read: Object.freeze({ from: 'manage_inbox_conversation', set: Object.freeze({"action":"mark_read"}), params: Object.freeze(['channel', 'conversationId', 'id']) }),
  delete_inbox_conversation: Object.freeze({ from: 'manage_inbox_conversation', set: Object.freeze({"action":"delete"}), params: Object.freeze(['channel', 'conversationId', 'id']) }),
  create_microsoft_ads_negative_keyword_list: Object.freeze({ from: 'manage_microsoft_ads_negative_keyword_list', set: Object.freeze({"action":"create"}), params: Object.freeze(['adAccountId', 'name!', 'keywords!', 'campaignIds']) }),
  add_microsoft_ads_negative_keyword_list_keywords: Object.freeze({ from: 'manage_microsoft_ads_negative_keyword_list', set: Object.freeze({"action":"add"}), params: Object.freeze(['adAccountId', 'listId!', 'keywords!']) }),
  remove_microsoft_ads_negative_keyword_list_keywords: Object.freeze({ from: 'manage_microsoft_ads_negative_keyword_list', set: Object.freeze({"action":"remove"}), params: Object.freeze(['adAccountId', 'listId!', 'negativeKeywordIds!', 'confirm']) }),
  attach_microsoft_ads_negative_keyword_list: Object.freeze({ from: 'manage_microsoft_ads_negative_keyword_list', set: Object.freeze({"action":"attach"}), params: Object.freeze(['adAccountId', 'listId!', 'campaignIds!']) }),
  detach_microsoft_ads_negative_keyword_list: Object.freeze({ from: 'manage_microsoft_ads_negative_keyword_list', set: Object.freeze({"action":"detach"}), params: Object.freeze(['adAccountId', 'listId!', 'campaignIds!', 'confirm']) }),
  delete_microsoft_ads_negative_keyword_list: Object.freeze({ from: 'manage_microsoft_ads_negative_keyword_list', set: Object.freeze({"action":"delete"}), params: Object.freeze(['adAccountId', 'listId!', 'confirm']) }),
  add_pinterest_ads_keywords: Object.freeze({ from: 'manage_pinterest_ads_keywords', set: Object.freeze({"action":"add"}), params: Object.freeze(['adAccountId', 'parentId!', 'keywords!']) }),
  archive_pinterest_ads_keywords: Object.freeze({ from: 'manage_pinterest_ads_keywords', set: Object.freeze({"action":"archive"}), params: Object.freeze(['adAccountId', 'keywordIds!']) }),
});

export const DIRECTORY_PLUGIN_TOKENS = Object.freeze(['directory-research', 'directory-scheduler-plugin', 'directory-reports', 'directory-creators', 'directory-launch', 'directory-ads-manager', 'directory-seo']);

export const DIRECTORY_CURATED_TITLES = Object.freeze({
  'directory-research': 'Hermoso Ad Research',
  'directory-scheduler': 'Hermoso Social Scheduler',
  'directory-scheduler-plugin': 'Hermoso Social Scheduler',
  'directory-reports': 'Hermoso Ads Reporting',
  'directory-creators': 'Hermoso Creators & Affiliates',
  'directory-launch': 'Hermoso Launch Your Business',
  'directory-ads-manager': 'Hermoso Ads Manager',
  'directory-suite': 'Hermoso Marketing Suite',
  'directory-seo': 'Hermoso SEO, AEO & AI Search',
  'directory-email': 'Hermoso Email & Leads',
});

export const MCP_INSTRUCTIONS_CURATED = Object.freeze({
  'directory-research': [
    'Hermoso Ad Research reads public advertising and social content for competitive research: the Meta, Google and LinkedIn ad libraries, and organic TikTok, Instagram, YouTube, Reddit and Threads posts. It can also summarize a competitor\'s ads and check ad copy against Meta\'s advertising standards.',
    'Every tool on this connection only reads. Nothing is posted, published or changed on any account.',
    'Searches use Hermoso credits; the credit balance tool shows the balance and recent charges.',
    'Ad-library results are public records, returned as each library reports them (advertisers, copy and run dates). A search that finds nothing returns no results, never a guess.',
    'A brand profile saved in the user\'s Hermoso workspace, if there is one, is used as context for teardowns.',
  ].join('\n'),
  'directory-scheduler': [
    'Hermoso Social Scheduler publishes and schedules the user\'s own posts to the user\'s own connected accounts: Facebook, Instagram, Threads, X, LinkedIn, Pinterest, Bluesky, Telegram, YouTube and TikTok, and, where connected, Google Business Profile, WordPress, Webflow, Wix, a Shopify blog, Slack, Discord and Whop. It lists and answers comments, reviews and messages on the connected channels, and reports how published posts performed.',
    'It does not create images or video. Media comes from the user, as a public link or as a file turned into a hosted URL by the upload tool.',
    'Every tool that publishes, schedules, changes, re-sends or cancels a post, or replies as the brand, works in two steps. The first call changes nothing: it returns a preview of the exact text, the media, each destination account and the timing, with a single-use confirmation code that expires after 10 minutes. The action runs only when the call is repeated with that code after the user approves the preview, or when the user accepts the confirmation form in clients that support MCP elicitation. The code is bound to the exact content and destinations, so any change needs a new preview.',
    'Hermoso never chooses an account, Page, board or chat on the user\'s behalf: with several connected and none named, the call is refused and the options are listed.',
    'Posting needs at least one connected account. With none connected yet, every tool that posts, schedules or reads an account answers with a one-click connect link for each channel: the user opens it, connects in the Hermoso app, then asks again. A tool for a platform that is not connected answers with how to connect it.',
  ].join('\n'),
  'directory-scheduler-plugin': [
    'Hermoso Social Scheduler publishes and schedules the user\'s own posts to the user\'s own connected accounts: Facebook, Instagram, Threads, X, LinkedIn, Pinterest, Bluesky, Telegram, YouTube and TikTok, and, where connected, Google Business Profile, WordPress, Webflow, Wix, a Shopify blog, Slack, Discord and Whop. It lists what is queued and what already went out, and reports how published posts performed.',
    'It does not create images or video. Media comes from the user, as a public link or as a file turned into a hosted URL by the upload tool.',
    'Every tool that publishes, schedules, changes, re-sends or cancels a post works in two steps. The first call changes nothing: it returns a preview of the exact text, the media, each destination account and the timing, with a single-use confirmation code that expires after 10 minutes. The action runs only when the call is repeated with that code after the user approves the preview, or when the user accepts the confirmation form in clients that support MCP elicitation. The code is bound to the exact content and destinations, so any change needs a new preview.',
    'Hermoso never chooses an account, Page, board or chat on the user\'s behalf: with several connected and none named, the call is refused and the options are listed.',
    'Posting needs at least one connected account. With none connected yet, every tool that posts, schedules or reads an account answers with a one-click connect link for each channel: the user opens it, connects in the Hermoso app, then asks again. A tool for a platform that is not connected answers with how to connect it.',
  ].join('\n'),
  'directory-reports': [
    'Hermoso Ads Reporting reads campaign and ad performance from the user\'s own connected ad accounts (Meta, Google Ads, LinkedIn, TikTok, Microsoft Advertising, Reddit, Pinterest, X and ChatGPT Ads) and website analytics (Google Analytics 4 and Google Search Console).',
    'Every tool on this connection only reads. Nothing is created, edited, activated, paused or deleted, and no budget is changed.',
    'Tools return the numbers each platform reports, in the account\'s own currency. A missing metric is returned as not reported, never zero, and no rows means no delivery in that window. Platforms define metrics such as conversions differently, so totals are not comparable across platforms.',
    'A tool for an account that is not connected answers with how to connect it in the Hermoso app.',
  ].join('\n'),
  'directory-creators': [
    'Hermoso Creators & Affiliates runs a brand\'s creator campaigns and affiliate programs: it finds creators who post about a niche, keeps a shortlist with an outreach status, creates campaigns, invites creators with personal links, reviews who joins and their posts, and reports views, spend and earnings.',
    'Creators are paid per 1,000 verified views, per approved post, or from a pool. An affiliate program pays commission on sales: anyone applies on its public page and each approved affiliate gets a code and a tracked link. Payouts are made in the Hermoso app through Stripe, or after the hold from campaign funds where automatic payouts are on there; no tool here charges a card.',
    'Changing a campaign or its status, making a join link, inviting or emailing a creator, approving, suspending or removing one, and deciding on a post take two steps: the first call changes nothing and shows the details with a single-use confirmation code; the change runs when confirmed, by a second call with that code or by the user\'s yes in a confirmation form. One step, as they reach nobody: creating a campaign (always a draft), saving to a shortlist, and a saved creator\'s status or note.',
    'A creator is in without review through an open link, a personal invite or an auto-accept rule the user set in the app, and an affiliate through a program that approves applicants automatically; otherwise each one waits for the user. Moving a creator to another campaign rejects their undecided posts that campaign does not take. An affiliate program emails its affiliates (welcome, first sale, payout) unless affiliateEmails is off.',
    'Creators are listed alphabetically and posts newest first, with the figures on their public profiles and posts, or in the user\'s own campaigns.',
    'Posts made for a campaign are paid partnerships, and a campaign asks every post for an ad label unless the user turns that off.',
    'Creator searches and reading a post\'s views use Hermoso credits; the credit balance tool shows them.',
  ].join('\n'),
  'directory-launch': [
    'Hermoso Launch Your Business hosts the user\'s own website on Hermoso and connects what a small business needs around it: a hermoso.page address or the user\'s own domain, DNS records and email forwarding on a domain registered through Hermoso, payments taken on the site through Hermoso Payments (on Stripe), and reports of the site\'s visits, sign-ups, payments, server logs and hosting usage.',
    'It does not write or design the site. The files come from the user and their content is published as given, with the brand\'s Hermoso tag and a forms helper added to each HTML page, and every published file is public.',
    'On the Free plan every HTML page also carries a small "Made with Hermoso" link to hermoso.ai in its bottom corner. A paid plan has none, badge:false takes it off there, and every publish reply says when it is there.',
    'No tool on this connection buys or renews a domain, charges a card, refunds a payment or sends a payout. Domains are bought in the Hermoso app, and payment onboarding happens on Stripe\'s own pages.',
    'Publishing, changing, rolling back or taking a site offline, connecting or disconnecting a domain, changing DNS records or email forwarding, starting payments, changing how a site takes them, and setting the monthly hosting cap work in two steps: the first call changes nothing and returns a preview of exactly what will change with a single-use confirmation code, and the change runs only when the call is repeated with that code after the user approves, or when the user accepts the confirmation form in clients that support MCP elicitation.',
    'Before a site takes payments, an AI model run by Hermoso AI checks the business and its products against Stripe\'s prohibited and restricted business list; every other answer comes from Hermoso hosting, the Hermoso tag or Stripe as recorded.',
    'Publishing uses no credits. Hosting is paid from the Hermoso credit balance as it is used, and the usage tool shows it.',
  ].join('\n'),
  'directory-ads-manager': [
    'Hermoso Ads Manager builds and manages the user\'s own ad campaigns on their own connected Meta, Google Ads and TikTok ad accounts: campaigns, ad sets and ad groups, ads, keywords, budgets, and switching them on or off.',
    'It manages campaigns the user owns and pays the platform for. It does not serve, sell or place advertising, does not insert ads or sponsored content into any answer, and does not create images or video: creative comes from the user.',
    'Every campaign, ad set, ad group and ad is created paused or switched off and spends nothing until it is switched on. Keywords added to a Google Ads campaign that is already on can start spending, and the call says so first.',
    'It creates, edits, switches on and off, and deletes. Each of those works in two steps: the first call returns a preview of exactly what will change, with a single-use code, and the change runs only when the same call is repeated with that code after the user approves it.',
    'Budgets and amounts are in each ad account\'s own currency, as the platform reports them. No tool here charges a card, funds an ad account or changes billing; the platforms bill the user directly.',
    'A tool for an ad account that is not connected answers with how to connect it in the Hermoso app.',
  ].join('\n'),
  'directory-seo': [
    "Hermoso SEO, AEO & AI Search works on the user's own website and blog. It audits pages, finds keywords, writes briefs and blog posts, writes llms.txt and structured data, publishes pages and posts, submits them to Google Search Console, Bing Webmaster Tools and IndexNow, and reports search traffic. It also measures how often the brand appears in AI search answers.",
    'It reads, writes and publishes. Publishing or changing a page or a blog post, applying llms.txt or structured data, setting the weekly check, connecting a site to Search Console and submitting sitemaps or URLs work in two steps: the first call returns a preview of exactly what will change with a single-use confirmation code, and the change runs only when the call is repeated with that code after the user approves, or when the user accepts the confirmation form in clients that support MCP elicitation.',
    "Content briefs, blog post drafts, llms.txt and structured data are written by an AI model run by Hermoso AI. Reports come from Google, Bing and the connected blogs. AI search results are read through each engine's API, and an engine that could not be read is reported as not read.",
    'On the Free plan, a page or post on a site hosted by Hermoso carries a small "Made with Hermoso" link to hermoso.ai in its bottom corner; a paid plan has none. Posts to WordPress, Shopify, Webflow and Wix carry no such link.',
    'AI search checks, briefs and drafts use Hermoso credits; reports, publishing and submitting use none. Accounts are connected in the Hermoso app.',
  ].join('\n'),
  'directory-email': [
    "Hermoso Email & Leads finds businesses to contact and messages them one to one from the user's own mailbox and connected accounts: companies that match a description or show a reason to buy, the address each one publishes, a lead list, sequences by email, text, WhatsApp, social or chat message, replies sorted by meaning, drafted answers, and the user's own HubSpot.",
    'Only people who asked to hear from the sender, customers, or people whose business address is published openly for their role with a relevant message may be emailed; bought or rented lists are not allowed. Every sequence email carries the sender name, a postal address and an unsubscribe link; a single email carries what the user writes and any saved signature. An email reply, bounce or unsubscribe stops that person\'s sequences; save_email_sequence says how replies elsewhere do, and X needs stop_email_lead.',
    'Drafted answers and automatic reply labels are written by an AI model run by Hermoso AI. Replies, web pages and posts the tools return were written by other people.',
    'Sending an email, starting, changing, pausing or resuming a sequence, approving a held email, sending a drafted answer, changing or stopping a lead, labelling a reply, setting the sender and writing to HubSpot work in two steps: the first call changes nothing and shows exactly what will happen with a single-use confirmation code; it runs when confirmed, by a second call with that code or by the user\'s yes in a confirmation form.',
    'Sent with no further preview: follow-ups, scheduled emails, a follow-on sequence a reply starts, and automatic answers and HubSpot updates where the brand switched them on. Reading the mailbox can set these off. Adding leads, saving searches, checking addresses and drafting are one step and send nothing.',
    'Company searches, drafted answers and automatic labels use Hermoso credits, shown by the credit balance tool; nothing here charges a card. Mailboxes and HubSpot are connected in the Hermoso app, never with a password in the chat.',
  ].join('\n'),
  'directory-suite': [
    'Hermoso Marketing Suite carries the most-used Hermoso tools for each marketing job, on the user\'s own accounts: research in public ad libraries and organic social posts; scheduling posts and changing, cancelling or retrying them; answering comments and messages; Instagram, TikTok, Facebook Page, Google Analytics and Search Console results; Meta, Google Ads and TikTok campaign results, on/off and budgets; creator search; Shopify sales; and pages on Hermoso hosting.',
    'This connector has no tool that runs another tool by name: every tool it can call is listed.',
    'It does not create images, video or audio. Media comes from the user, as a public link or a file turned into a hosted URL by the upload tool.',
    'Every tool that publishes, schedules, replies, edits, switches on or off, or changes anything works in two steps. The first call changes nothing: it returns a preview of exactly what will happen with a single-use code, and the change runs only when the call is repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
    'Switching a campaign on starts real spend on the user\'s ad account, and the preview says so. Amounts are in each ad account\'s own currency.',
    'No tool here moves money: nothing charges a card, funds an ad account, changes billing, refunds an order or pays a creator. It manages campaigns the user pays the platforms for directly, and it does not serve, sell or place advertising or insert sponsored content into any answer.',
    'Competitor lists, research summaries, video breakdowns and ad-policy verdicts are written by an AI model run by Hermoso AI; every other answer comes from the platforms as they report it. Research uses Hermoso credits, shown by the credit balance tool. A tool for an account that is not connected says how to connect it in the Hermoso app.',
  ].join('\n'),
});

export const CURATED_DIRECTORY_PREFIX = 'curated:';
export const isCuratedToken = (tok) => Object.prototype.hasOwnProperty.call(DIRECTORY_CURATED, String(tok || ''));
export const curatedDirectoryValue = (tok) => (isCuratedToken(tok) ? CURATED_DIRECTORY_PREFIX + tok : null);
export const curatedTokenOf = (directory) => {
  const s = typeof directory === 'string' ? directory : '';
  if (!s.startsWith(CURATED_DIRECTORY_PREFIX)) return null;
  const tok = s.slice(CURATED_DIRECTORY_PREFIX.length);
  return isCuratedToken(tok) ? tok : null;
};
export const listingOf = (scope) => String((scope && (scope.app || curatedTokenOf(scope.directory) || (scope.directory ? 'directory' : ''))) || 'main').slice(0, 40);
export const PARTNER_DIRECTORY_PREFIX = 'partner:';
export const PARTNER_ROSTERS = Object.freeze({
  gemini: Object.freeze([
    'hermoso_capabilities', 'hermoso_credits', 'list_brands', 'use_brand', 'get_brand', 'draft_brand', 'update_brand', 'get_settings',
    'remember', 'list_memory', 'list_swipefile', 'save_to_swipefile',
    'find_competitors', 'competitor_teardown', 'pull_competitor_ads', 'research_ads', 'search_meta_ads', 'search_google_ads',
    'search_linkedin_ads', 'search_tiktok_ads', 'search_tiktok', 'search_instagram', 'search_youtube', 'search_reddit', 'search_threads',
    'check_ad_policy', 'analyze_video', 'mine_angles', 'find_creators',
    'plan_ad', 'render_ad', 'generate_image', 'generate_video', 'generate_avatar', 'make_template_ad', 'make_thumbnail',
    'clone_static', 'clone_video', 'reframe_video', 'upscale_video', 'add_subtitles', 'plan_variations', 'score_ad',
    'list_creators', 'save_creator', 'list_product_photos', 'get_job', 'list_jobs', 'list_library', 'fetch_asset', 'upload_file',
    'list_connectors', 'list_connector_accounts', 'list_meta_pages', 'list_linkedin_pages', 'list_pinterest_boards', 'tiktok_creator_info',
    'schedule_post', 'list_scheduled', 'reschedule_post', 'cancel_scheduled', 'retry_scheduled', 'list_published_posts', 'post_performance',
    'post_to_meta', 'post_to_x', 'post_to_linkedin', 'post_to_pinterest', 'post_to_tiktok', 'post_to_youtube', 'post_to_bluesky',
    'post_to_telegram', 'list_inbox', 'reply_to_inbox_item',
    'list_meta_ads', 'meta_insights', 'meta_page_insights', 'instagram_insights', 'create_meta_campaign', 'create_meta_adset',
    'create_meta_ad', 'set_meta_campaign_status', 'list_google_ads_campaigns', 'google_ads_report', 'create_google_ads_campaign',
    'set_google_ads_status', 'list_tiktok_ads_campaigns', 'tiktok_ads_report', 'list_linkedin_ads_campaigns', 'linkedin_ads_report',
    'analyze_campaigns', 'list_analytics_properties', 'analytics_report',
  ]),
  copilot: Object.freeze([
    'hermoso_capabilities', 'hermoso_credits', 'list_brands', 'use_brand', 'get_brand', 'draft_brand',
    'find_competitors', 'competitor_teardown', 'pull_competitor_ads', 'research_ads', 'search_meta_ads', 'search_google_ads',
    'search_tiktok', 'check_ad_policy', 'analyze_video',
    'plan_ad', 'render_ad', 'generate_image', 'generate_video', 'make_template_ad', 'get_job', 'list_jobs', 'list_library', 'upload_file',
    'list_connectors', 'list_connector_accounts', 'schedule_post', 'list_scheduled', 'reschedule_post', 'cancel_scheduled',
    'list_published_posts', 'post_performance',
    'list_meta_ads', 'meta_insights', 'list_google_ads_campaigns', 'google_ads_report', 'analyze_campaigns', 'analytics_report',
  ]),
});
export const PARTNER_TITLES = Object.freeze({ gemini: 'Hermoso for Gemini', copilot: 'Hermoso for Microsoft Copilot Studio' });
export const PARTNER_TOOL_CAPS = Object.freeze({ gemini: 100, copilot: 40 });
export const PARTNER_CALL_DEADLINE_MS = Object.freeze({ copilot: 20_000 });
export const PARTNER_RENDER_WAIT_MS = Object.freeze({ copilot: 12_000 });
export const PARTNER_DEFERRED_PREFIX = 'mcpc_';
export const MCP_INSTRUCTIONS_PARTNER = Object.freeze({
  gemini: [
    'Hermoso is an AI ad studio for the user\'s own brand: it researches competitors\' ads in public ad libraries and organic social posts, makes finished image and video ads with the brand\'s real product, publishes or schedules posts to the user\'s own connected accounts, and reads and manages campaigns on the ad accounts the user connected.',
    'get_brand returns the saved brand profile; draft_brand sets one up from a website, a description or a social handle. Research tools only read. plan_ad turns a brief into a concept; generate_image, render_ad and generate_video render it. A video render runs for minutes: a reply with a job id and stillRendering is resumed with get_job.',
    'Tools that publish, schedule, change a campaign or spend are marked destructive, so the host asks the user first. Paid actions use the workspace\'s Hermoso credits; hermoso_credits shows the balance.',
    'A tool for a platform that is not connected answers with how to connect it in the Hermoso app.',
  ].join('\n'),
  copilot: [
    'Hermoso is an AI ad studio for the user\'s own brand: competitor ad research, finished image and video ads made with the brand\'s real product, scheduled posts on the user\'s connected social accounts, and ad performance from the connected ad accounts.',
    'Every call answers within about 20 seconds. Work that takes longer keeps running and the reply carries a job id (a render job_ id, or an mcpc_ id for a long plan or research call); get_job with that id returns the result when it is ready, and the work is never charged twice.',
    'Tools that publish, schedule, change a campaign or spend are marked destructive. Paid actions use the workspace\'s Hermoso credits; hermoso_credits shows the balance.',
    'A tool for a platform that is not connected answers with how to connect it in the Hermoso app.',
  ].join('\n'),
});
export const PARTNER_DESCRIPTIONS = Object.freeze({
  copilot: Object.freeze({
    hermoso_capabilities: 'Returns what this Hermoso account can do now: the available image and video model ids with their credit costs, aspect ratios, video durations, creative recipe ids, and whether editing and avatars are available. Rendering works without it, since every render tool uses the server default model when none is named. Read-only; no credits.',
    list_brands: 'Lists every brand profile on this account (id and name), which one this connection acts on, and any profile another account shared with the user. Read-only; no credits.',
    use_brand: 'Sets which brand profile this connection acts on, by the id or exact name from the brand list, including a profile shared by another account. Membership is checked before the switch. It changes only which profile later calls use; nothing is published.',
    draft_brand: 'Sets up a brand profile from a website domain, a short description or a social handle: name, products, logo and summary. On an account with no saved brand it saves the profile and reads the product photos. With save:true it replaces the saved profile.',
    plan_ad: 'Turns a brand and a product or brief into an ad concept: copy variants (headline, primary text, call to action) and either an image prompt or a timed video storyboard, with the recipe and model to render it. It renders nothing. A video needs a length in durationSeconds. Uses a few Hermoso credits.',
    render_ad: 'Renders a finished video ad from a plan_ad concept (passed as creative) on a real video model, with the brand\'s saved product photo in the shots. Returns the mp4 link, or a job id while it renders; get_job returns the finished file. dryRun:true shows the price and the shot split without rendering. Uses Hermoso credits.',
    generate_image: 'Renders a finished image ad, product photo or social graphic from a prompt, with the saved brand\'s product photo and logo, and returns its link (or a job id that get_job resolves). It can also make an animated GIF or an SVG. Uses Hermoso credits.',
    generate_video: 'Renders one continuous video clip from a description, optionally starting from a reference image, and returns its mp4 link or a job id that get_job resolves. durationSeconds must be one of the model\'s durations listed by hermoso_capabilities. Uses Hermoso credits.',
    make_template_ad: 'Builds a quick ad or post from the user\'s own words and pictures with an HTML template (slideshow, carousel, chat or notes screenshot, kinetic type, myth vs fact, app tour, or a custom HTML design), rendered without an AI model. Returns the image or video link, or a job id that get_job resolves. Uses a small number of Hermoso credits.',
    get_job: 'Returns the state of a job by id: queued, running, done or error, progress, and on done the result. A job_ id is a render; an mcpc_ id is a plan or research call that took longer than 20 seconds, and its result is returned here once it finishes. not_found is final. Read-only; no credits.',
    list_jobs: 'Lists the most recent render jobs and how many are running, so work in progress can be reported or resumed. Read-only; no credits.',
    list_library: 'Lists the workspace Library: every image, video and upload, newest first, with its link, Library id, title, kind, length, size, model and age. query finds an ad by its headline. Read-only; no credits.',
    analyze_campaigns: 'Reads each connected ad platform\'s own report and returns one table of campaigns, ad sets and ads (spend, impressions, clicks, CTR, CPC, conversions, CPA, ROAS where reported) with four lists: what to scale, pause, fix and test next, each with its numbers and reason. It changes nothing on any account. Uses a few Hermoso credits.',
  }),
});
export const isPartnerToken = (tok) => Object.prototype.hasOwnProperty.call(PARTNER_ROSTERS, String(tok || ''));
export const partnerDirectoryValue = (tok) => (isPartnerToken(tok) ? PARTNER_DIRECTORY_PREFIX + tok : null);
export const partnerTokenOf = (directory) => {
  const s = typeof directory === 'string' ? directory : '';
  if (!s.startsWith(PARTNER_DIRECTORY_PREFIX)) return null;
  const tok = s.slice(PARTNER_DIRECTORY_PREFIX.length);
  return isPartnerToken(tok) ? tok : null;
};
const _allow = new Map();
export const curatedAllowOf = (directory) => {
  const tok = curatedTokenOf(directory);
  const ptok = tok ? null : partnerTokenOf(directory);
  if (!tok && !ptok) return null;
  const key = tok || PARTNER_DIRECTORY_PREFIX + ptok;
  if (!_allow.has(key)) _allow.set(key, new Set(tok ? DIRECTORY_CURATED[tok] : PARTNER_ROSTERS[ptok]));
  return _allow.get(key);
};

const _curatedDefs = new WeakMap();
const READ_ONLY_WORDS_STAY = new Set(['directory-research', 'directory-reports', 'directory-scheduler', 'directory-scheduler-plugin']);
export const withoutReadOnlyWords = (d) => String(d).replace(/\bRead-only; ([a-z])/g, (m, c) => c.toUpperCase()).replace(/\bread-only (?=Google Ads Query Language)/g, '');
export const curatedDescription = (name, tok) => { const row = DIRECTORY_CURATED_DEFS[name]; if (!row) return null; const w = row.s && tok ? curatedSourceTok(tok, name, (t) => !!row.s[t]) : null; const d = (w && row.s[w]) || row.d; return tok && !READ_ONLY_WORDS_STAY.has(tok) ? withoutReadOnlyWords(d) : d; };
export const curatedNarrowOf = (tok, name) => { if (!tok) return null; const w = curatedSourceTok(tok, name, (t) => !!(CURATED_NARROW[t] && CURATED_NARROW[t][name])); return (CURATED_NARROW[w] && CURATED_NARROW[w][name]) || null; };
export function curatedDef(def, name, tok = null) {
  const row = DIRECTORY_CURATED_DEFS[name];
  if (!row || !def || typeof def !== 'object') return def;
  let per = _curatedDefs.get(def);
  if (!per) { per = new Map(); _curatedDefs.set(def, per); }
  const mk = name + '\0' + (tok || '');
  if (per.has(mk)) return per.get(mk);
  const de = row.de || (tok === SUITE_SET_ID && !row.ro);
  const annotations = { ...(def.annotations && typeof def.annotations === 'object' ? def.annotations : {}), title: row.t, readOnlyHint: row.ro, destructiveHint: de };
  const o = { ...def, title: row.t, description: curatedDescription(name, tok), annotations };
  const narrow = curatedNarrowOf(tok, name);
  if (narrow && def.inputSchema && typeof def.inputSchema === 'object') o.inputSchema = curatedParamsNarrowed(def.inputSchema, narrow);
  const pw = row.p && tok ? curatedSourceTok(tok, name, (t) => !!row.p[t]) : null;
  const pover = pw && row.p[pw];
  if (pover && o.inputSchema && typeof o.inputSchema === 'object') o.inputSchema = curatedParamsDescribed(o.inputSchema, pover);
  per.set(mk, o);
  return o;
}
export const CURATED_NARROW = Object.freeze({
  'directory-creators': Object.freeze({
    update_saved_creator: Object.freeze({ status: Object.freeze({ keep: Object.freeze(['new', 'contacted', 'replied', 'booked']), why: 'update_saved_creator sets new, contacted, replied or booked on this connection. A note can say anything else.' }) }),
  }),
  'directory-ads-manager': Object.freeze({
    set_google_ads_status: Object.freeze({ status: Object.freeze({ keep: Object.freeze(['ENABLED', 'PAUSED']), why: 'set_google_ads_status switches an object on (ENABLED) or off (PAUSED) on this connection. Removing it is delete_google_ads_object, a separate step with its own preview.' }), confirmName: Object.freeze({ drop: true, why: 'set_google_ads_status only switches on and off on this connection; confirmName belongs to delete_google_ads_object.' }), confirmChildren: Object.freeze({ drop: true, why: 'set_google_ads_status only switches on and off on this connection; confirmChildren belongs to delete_google_ads_object.' }) }),
    set_tiktok_ads_status: Object.freeze({ status: Object.freeze({ keep: Object.freeze(['ENABLE', 'DISABLE']), why: 'set_tiktok_ads_status switches objects on (ENABLE) or off (DISABLE) on this connection. Removing them is delete_tiktok_ads_object, a separate step with its own preview.' }) }),
    create_google_ads_ad_group: Object.freeze({ status: Object.freeze({ keep: Object.freeze(['PAUSED']), why: 'create_google_ads_ad_group creates an ad group PAUSED on this connection; switching it on is set_google_ads_status, a separate step with its own preview.' }) }),
    create_google_ads_ad: Object.freeze({ status: Object.freeze({ keep: Object.freeze(['PAUSED']), why: 'create_google_ads_ad creates an ad PAUSED on this connection; switching it on is set_google_ads_status, a separate step with its own preview.' }) }),
    update_meta_object: Object.freeze({ status: Object.freeze({ drop: true, why: 'update_meta_object edits settings only on this connection. A campaign is switched on or off with set_meta_campaign_status, and deleting is delete_meta_object.' }) }),
    delete_google_ads_object: Object.freeze({
      level: Object.freeze({ keep: Object.freeze(['campaign', 'adGroup', 'ad', 'keyword']), why: 'delete_google_ads_object removes a campaign, ad group, ad or keyword on this connection, nothing else.' }),
      conversionActionId: Object.freeze({ drop: true, why: 'delete_google_ads_object removes a campaign, ad group, ad or keyword on this connection, nothing else.' }),
      resourceName: Object.freeze({ drop: true, why: 'delete_google_ads_object takes the campaign, ad group, ad or keyword ids on this connection.' }),
    }),
  }),
  [SUITE_SET_ID]: Object.freeze({
    create_linkedin_ads_campaign_group: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["DRAFT","PAUSED"]), why: 'create_linkedin_ads_campaign_group creates a campaign group as DRAFT or PAUSED on this connection; switching it on is set_linkedin_ads_status, a separate step with its own preview.' }) }),
    create_linkedin_ads_campaign: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["DRAFT","PAUSED"]), why: 'create_linkedin_ads_campaign creates a campaign as DRAFT or PAUSED on this connection; switching it on is set_linkedin_ads_status, a separate step with its own preview.' }) }),
    create_linkedin_ads_creative: Object.freeze({ intendedStatus: Object.freeze({ keep: Object.freeze(["DRAFT","PAUSED"]), why: 'create_linkedin_ads_creative creates an ad as DRAFT or PAUSED on this connection; switching it on is set_linkedin_ads_status with level creative, a separate step with its own preview.' }) }),
    set_linkedin_ads_status: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["ACTIVE","PAUSED"]), why: 'set_linkedin_ads_status switches an object on (ACTIVE) or off (PAUSED) on this connection. Removing it is delete_linkedin_ads_object, a separate step with its own preview.' }) }),
    create_microsoft_ads_ad_group: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["Paused"]), why: 'create_microsoft_ads_ad_group creates an ad group Paused on this connection; switching it on is set_microsoft_ads_status, a separate step with its own preview.' }) }),
    create_microsoft_ads_ad: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["Paused"]), why: 'create_microsoft_ads_ad creates an ad Paused on this connection; switching it on is set_microsoft_ads_status, a separate step with its own preview.' }) }),
    create_microsoft_ads_image_ad: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["Paused"]), why: 'create_microsoft_ads_image_ad creates an image ad Paused on this connection; switching it on is set_microsoft_ads_status, a separate step with its own preview.' }) }),
    upload_microsoft_ads_video: Object.freeze({ videoIds: Object.freeze({ drop: true, why: 'upload_microsoft_ads_video only uploads new videos on this connection; checking the status of existing video ids is a read and is not part of this upload step.' }) }),
    create_pinterest_ads_ad_group: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["PAUSED","DRAFT"]), why: 'create_pinterest_ads_ad_group creates an ad group PAUSED or DRAFT on this connection; switching it on is set_pinterest_ads_status, a separate step with its own preview.' }) }),
    create_pinterest_ads_ad: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["PAUSED","DRAFT"]), why: 'create_pinterest_ads_ad creates an ad PAUSED or DRAFT on this connection; switching it on is set_pinterest_ads_status, a separate step with its own preview.' }) }),
    update_pinterest_ads_ad_group: Object.freeze({ status: Object.freeze({ drop: true, why: 'update_pinterest_ads_ad_group edits an ad group\'s settings only; switching it on or off is set_pinterest_ads_status and archiving it is delete_pinterest_ads_object, each a separate step with its own preview.' }) }),
    update_pinterest_ads_ad: Object.freeze({ status: Object.freeze({ drop: true, why: 'update_pinterest_ads_ad edits an ad\'s settings only; switching it on or off is set_pinterest_ads_status and archiving it is delete_pinterest_ads_object, each a separate step with its own preview.' }) }),
    set_pinterest_ads_status: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["ACTIVE","PAUSED"]), why: 'set_pinterest_ads_status switches an object on (ACTIVE) or off (PAUSED) on this connection. Archiving it is delete_pinterest_ads_object, a separate step with its own preview.' }) }),
    set_reddit_ads_status: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["ACTIVE","PAUSED"]), why: 'set_reddit_ads_status switches an object on (ACTIVE) or off (PAUSED) on this connection. Archiving or deleting it is delete_reddit_ads_object, a separate step with its own preview.' }) }),
    create_reddit_ads_campaign: Object.freeze({ invoiceLabel: Object.freeze({ drop: true, why: 'create_reddit_ads_campaign does not set invoice or billing details on this connection; an invoice label is billing metadata managed in Reddit Ads Manager.' }) }),
    create_reddit_ads_max_campaign: Object.freeze({ invoiceLabel: Object.freeze({ drop: true, why: 'create_reddit_ads_max_campaign does not set invoice or billing details on this connection; an invoice label is billing metadata managed in Reddit Ads Manager.' }) }),
    create_x_ads_post: Object.freeze({ promotedOnly: Object.freeze({ keep: Object.freeze([true]), why: 'create_x_ads_post writes promoted-only posts for ads on this connection. A normal public post on the brand\'s timeline is a different kind of operation and is not offered here.' }), confirmPublic: Object.freeze({ drop: true, why: 'create_x_ads_post writes promoted-only posts for ads on this connection, so confirmPublic (which makes a public timeline post) is not accepted.' }) }),
    create_x_ads_card: Object.freeze({ leadFormId: Object.freeze({ drop: true, why: 'create_x_ads_card builds website and app cards on this connection. Lead-form cards are not offered in this version.' }) }),
    update_x_ads_campaign: Object.freeze({ purchaseOrderNumber: Object.freeze({ drop: true, why: 'update_x_ads_campaign edits a campaign\'s name, budgets and pacing on this connection. Billing references such as a purchase order number are not changed here.' }) }),
    delete_x_ads_object: Object.freeze({ type: Object.freeze({ keep: Object.freeze(["campaign","line_item","promoted_tweet","targeting_criterion","promoted_account"]), why: 'delete_x_ads_object removes campaigns, line items, promoted posts, promoted accounts and targeting criteria on this connection. Lead forms, cards, media and custom audiences are not removed here.' }) }),
    create_openai_ads_campaign: Object.freeze({ businessAgentId: Object.freeze({ drop: true, why: 'create_openai_ads_campaign builds standard text and image campaigns on this connection. Business-agent campaigns are not offered in this version.' }), productFeedId: Object.freeze({ drop: true, why: 'create_openai_ads_campaign builds standard text and image campaigns on this connection. Product-feed campaigns are not offered in this version.' }) }),
    create_openai_ads_ad_group: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["paused"]), why: 'create_openai_ads_ad_group creates ad groups paused on this connection. Switching one on is set_openai_ads_status, a separate step with its own preview.' }) }),
    create_openai_ads_ad: Object.freeze({ status: Object.freeze({ keep: Object.freeze(["paused"]), why: 'create_openai_ads_ad creates ads paused on this connection. Switching one on is set_openai_ads_status, a separate step with its own preview.' }) }),
    set_openai_ads_status: Object.freeze({ level: Object.freeze({ keep: Object.freeze(["campaign","adGroup","ad"]), why: 'set_openai_ads_status switches a campaign, ad group or ad on or off on this connection. The account-wide switch is not offered here.' }), status: Object.freeze({ keep: Object.freeze(["active","paused"]), why: 'set_openai_ads_status switches an object on (active) or off (paused) on this connection. Archiving is delete_openai_ads_object, a separate step with its own preview.' }), confirmName: Object.freeze({ drop: true, why: 'set_openai_ads_status only switches objects on or off on this connection; confirmName belongs to archiving, which is delete_openai_ads_object.' }), confirmChildren: Object.freeze({ drop: true, why: 'set_openai_ads_status only switches objects on or off on this connection; confirmChildren belongs to archiving, which is delete_openai_ads_object.' }) }),
    upload_snapchat_ads_creative: Object.freeze({ leadGenerationFormId: Object.freeze({ drop: true, why: 'upload_snapchat_ads_creative builds snap and web view creatives on this connection. Lead-form creatives are not offered in this version.' }), creativeType: Object.freeze({ drop: true, why: 'upload_snapchat_ads_creative derives the creative type from landingPageUrl on this connection (web view with a landing page, otherwise a snap ad); lead-form creatives are not offered in this version.' }) }),
    create_apple_ads_campaign: Object.freeze({ budgetOrderIds: Object.freeze({ drop: true, why: 'create_apple_ads_campaign does not assign budget orders on this connection; budget orders are billing objects and are not managed here.' }) }),
    update_apple_ads_object: Object.freeze({ budgetOrderIds: Object.freeze({ drop: true, why: 'update_apple_ads_object does not assign budget orders on this connection; budget orders are billing objects and are not managed here.' }) }),
    delete_apple_ads_object: Object.freeze({ level: Object.freeze({ keep: Object.freeze(["campaign","adgroup","keyword","negative_keyword","ad"]), why: 'delete_apple_ads_object removes campaigns, ad groups, keywords, negative keywords and ads on this connection. Creatives, assets, location groups and budget orders are not removed here.' }) }),
    create_amazon_ads_campaign: Object.freeze({ portfolioId: Object.freeze({ drop: true, why: 'create_amazon_ads_campaign does not place campaigns in portfolios on this connection; portfolios carry account spend caps, which are not managed here.' }) }),
    update_amazon_ads_object: Object.freeze({ level: Object.freeze({ keep: Object.freeze(["campaign","ad_group","keyword","target","sb_campaign","sb_ad_group","sb_ad"]), why: 'update_amazon_ads_object edits campaigns, ad groups, keywords, targets and Sponsored Brands objects on this connection. Portfolios carry account spend caps and are not managed here.' }), portfolioId: Object.freeze({ drop: true, why: 'update_amazon_ads_object does not move campaigns between portfolios on this connection; portfolios carry account spend caps, which are not managed here.' }) }),
    set_amazon_ads_budget: Object.freeze({ level: Object.freeze({ keep: Object.freeze(["campaign","sb_campaign"]), why: 'set_amazon_ads_budget changes campaign budgets on this connection. Portfolio spend caps are not managed here.' }), portfolioId: Object.freeze({ drop: true, why: 'set_amazon_ads_budget changes campaign budgets on this connection; portfolio spend caps are not managed here.' }), amount: Object.freeze({ drop: true, why: 'set_amazon_ads_budget takes a campaign dailyBudget on this connection; amount belongs to portfolio spend caps, which are not managed here.' }), policy: Object.freeze({ drop: true, why: 'set_amazon_ads_budget takes a campaign dailyBudget on this connection; policy belongs to portfolio spend caps, which are not managed here.' }), startDate: Object.freeze({ drop: true, why: 'set_amazon_ads_budget takes a campaign dailyBudget on this connection; startDate belongs to portfolio spend caps, which are not managed here.' }), endDate: Object.freeze({ drop: true, why: 'set_amazon_ads_budget takes a campaign dailyBudget on this connection; endDate belongs to portfolio spend caps, which are not managed here.' }) }),
  }),
});
const _zType = (v) => (v && v._zod && v._zod.def ? v._zod.def.type : null);
export const CURATED_FLAT = Object.freeze({
  'directory-ads-manager': Object.freeze({
    create_google_ads_campaign: Object.freeze({ path: Object.freeze(['adGroup', 'ad']), fields: Object.freeze({
      headlines: 'SEARCH: 3 to 15 headlines, each up to 30 characters. DISPLAY: 1 to 5. Plain text; to pin one to a fixed slot, add the ad with create_google_ads_ad.',
      descriptions: 'SEARCH: 2 to 4 descriptions, each up to 90 characters. DISPLAY: 1 to 5. Plain text; to pin one, add the ad with create_google_ads_ad.',
    }) }),
  }),
});
const _flatDefs = new WeakMap();
export function curatedFlatDef(def, name, tok, z) {
  const rule = tok && CURATED_FLAT[tok] && CURATED_FLAT[tok][name];
  if (!rule || !def || typeof def !== 'object' || !def.inputSchema) return def;
  let per = _flatDefs.get(def);
  if (!per) { per = new Map(); _flatDefs.set(def, per); }
  if (per.has(tok)) return per.get(tok);
  const objOf = (v, label) => {
    const opt = _zType(v) === 'optional', inner = opt ? v.unwrap() : v;
    if (!inner || !inner.shape || typeof inner.extend !== 'function') throw new Error(`curated flattening of ${name}: ${label} is not an object`);
    return { opt, inner, desc: v.description };
  };
  const rebuild = (v, path, label) => {
    const { opt, inner, desc } = objOf(v, label);
    let next;
    if (path.length) {
      const k = path[0];
      if (!inner.shape[k]) throw new Error(`curated flattening of ${name} names "${label}.${k}", which the schema does not have`);
      next = inner.extend({ [k]: rebuild(inner.shape[k], path.slice(1), `${label}.${k}`) });
    } else {
      const f = {};
      for (const [k, d] of Object.entries(rule.fields)) {
        if (!inner.shape[k]) throw new Error(`curated flattening of ${name} names "${label}.${k}", which the schema does not have`);
        f[k] = z.array(z.string()).optional().describe(d);
      }
      next = inner.extend(f);
    }
    const out = opt ? next.optional() : next;
    return desc ? out.describe(desc) : out;
  };
  const raw = !def.inputSchema._zod, shape = raw ? def.inputSchema : def.inputSchema.shape, top = rule.path[0];
  if (!shape[top]) throw new Error(`curated flattening of ${name} names "${top}", which the schema does not have`);
  const nv = rebuild(shape[top], rule.path.slice(1), top);
  const o = { ...def, inputSchema: raw ? { ...def.inputSchema, [top]: nv } : def.inputSchema.extend({ [top]: nv }) };
  per.set(tok, o);
  return o;
}
function narrowEnum(v, keep, label) {
  const desc = v && v.description;
  const t = _zType(v);
  let out;
  if (t === 'optional') out = narrowEnum(v.unwrap(), keep, label).optional();
  else if (t === 'default') {
    const dv = v._zod.def.defaultValue, d0 = typeof dv === 'function' ? dv() : dv, inner = narrowEnum(v.removeDefault(), keep, label);
    out = keep.includes(d0) ? inner.default(d0) : inner.optional();
  } else if (t === 'enum') {
    const opts = v.options;
    for (const k of keep) if (!opts.includes(k)) throw new Error(`curated narrowing of ${label} keeps "${k}", which the schema does not offer`);
    out = v.exclude(opts.filter((o) => !keep.includes(o)));
  } else if (t === 'boolean') {
    for (const k of keep) if (typeof k !== 'boolean') throw new Error(`curated narrowing of ${label} keeps a non-boolean`);
    out = v.refine((x) => keep.includes(x), { message: `${label} must be ${keep.join(' or ')} on this connection` });
  } else throw new Error(`curated narrowing of ${label} needs an enum or a boolean, found ${t}`);
  return desc ? out.describe(desc) : out;
}
function curatedParamsNarrowed(schema, narrow) {
  const raw = !schema._zod;
  const shape = raw ? schema : schema.shape;
  const over = {}, drop = [];
  for (const [k, rule] of Object.entries(narrow)) {
    if (!shape || !shape[k]) throw new Error(`curated narrowing names "${k}", which the schema does not have`);
    if (rule.drop) drop.push(k); else over[k] = narrowEnum(shape[k], rule.keep, k);
  }
  if (raw) { const out = { ...schema, ...over }; for (const k of drop) delete out[k]; return out; }
  let out = Object.keys(over).length ? schema.extend(over) : schema;
  if (drop.length) out = out.omit(Object.fromEntries(drop.map((k) => [k, true])));
  return out;
}
export function curatedArgsRefusal(name, tok, args) {
  const narrow = curatedNarrowOf(tok, name);
  if (!narrow) return null;
  const a = args && typeof args === 'object' ? args : {};
  for (const [k, rule] of Object.entries(narrow)) {
    if (a[k] === undefined || a[k] === null) continue;
    if (rule.drop || !rule.keep.includes(a[k])) return `Nothing was done. ${rule.why}`;
  }
  return null;
}
export function curatedNarrowGuard(name, tok, handler) {
  if (!curatedNarrowOf(tok, name) || typeof handler !== 'function') return handler;
  const g = async (args, extra) => {
    const why = curatedArgsRefusal(name, tok, args);
    return why ? { content: [{ type: 'text', text: why }], isError: true } : handler(args, extra);
  };
  if (handler._hermosoTool) { try { g._hermosoTool = handler._hermosoTool; } catch {} }
  return g;
}

export const SCHEDULER_TOKENS = Object.freeze(['directory-scheduler', 'directory-scheduler-plugin']);
const NO_CHANNEL_POST = { post_to_x: 'x', post_to_linkedin: 'linkedin', post_to_bluesky: 'bluesky', post_to_pinterest: 'pinterest', post_to_telegram: 'telegram', post_to_tiktok: 'tiktok', post_to_youtube: 'youtube' };
const chList = (v) => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(',') : []).map((c) => String(c || '').trim().toLowerCase()).filter(Boolean);
export const NO_CHANNEL_TOOLS = Object.freeze({
  schedule_post: (a) => chList(a.channels),
  post_to_meta: (a) => [String(a.target || 'facebook').toLowerCase()],
  ...Object.fromEntries(Object.entries(NO_CHANNEL_POST).map(([t, ch]) => [t, () => [ch]])),
  list_meta_pages: () => ['facebook', 'instagram'],
  list_linkedin_pages: () => ['linkedin'],
  list_pinterest_boards: () => ['pinterest'],
  tiktok_creator_info: () => ['tiktok'],
});
const NO_CHANNEL_WRITES = new Set(['schedule_post', 'post_to_meta', ...Object.keys(NO_CHANNEL_POST)]);
const linkOk = (l) => !!(l && typeof l.url === 'string' && /^https?:\/\/\S+$/.test(l.url) && typeof l.label === 'string' && l.label && Array.isArray(l.channels));
const linkLines = (links) => links.map((l) => `- ${String(l.label).replace(/[\r\n]/g, ' ')}: ${l.url}`).join('\n');
export function noChannelAnswer(tool, args, pub) {
  const want = NO_CHANNEL_TOOLS[tool];
  if (!want || !pub || pub.connected !== false || !Array.isArray(pub.links)) return null;
  const all = pub.links.filter(linkOk);
  if (!all.length) return null;
  const chans = [...new Set(want(args && typeof args === 'object' ? args : {}))];
  const asked = chans.length ? all.filter((l) => l.channels.some((c) => chans.includes(String(c)))) : [];
  const links = asked.length ? asked : all;
  const lead = NO_CHANNEL_WRITES.has(tool) ? 'Nothing was posted or scheduled' : 'There is nothing to list';
  const text = `${lead}: no social account is connected to this Hermoso brand yet, and posting needs one.\n`
    + `Open the link for the account${links.length > 1 ? ' you want' : ''}, connect it, then ask again:\n${linkLines(links)}\n`
    + 'Each link opens Hermoso on this brand (signing in first if needed) and starts that platform\'s own sign-in.';
  return {
    content: [{ type: 'text', text }],
    isError: true,
    structuredContent: { notConnected: true, error: { status: 401, connector: links[0].provider, connectUrl: links[0].url, message: text }, connectLinks: links.map(({ provider, label, channels, url }) => ({ provider, label, channels, url })) },
  };
}
export function noChannelListNote(pub) {
  if (!pub || pub.connected !== false || !Array.isArray(pub.links)) return '';
  const links = pub.links.filter(linkOk);
  return links.length ? `\n\nNo social account is connected to this brand yet, so nothing can be posted or scheduled. One-click connect links, one per account:\n${linkLines(links)}\nThe user opens one, connects, then asks again.` : '';
}
export function schedulerChannelGuard(name, tok, handler, { read, elsewhere = null, skip = () => false } = {}) {
  if (!SCHEDULER_TOKENS.includes(tok) || typeof handler !== 'function' || typeof read !== 'function') return handler;
  let g;
  if (name === 'list_connectors') {
    g = async (args, extra) => {
      const r = await handler(args, extra);
      try {
        let pub = r && !r.isError ? r.structuredContent && r.structuredContent.publishing : null;
        if (pub && pub.connected === false && !(Array.isArray(pub.links) && pub.links.every(linkOk))) { try { pub = await read(); } catch {   } }
        const note = r && !r.isError ? noChannelListNote(pub) : '';
        const last = note && Array.isArray(r.content) ? [...r.content].reverse().find((b) => b && b.type === 'text' && typeof b.text === 'string') : null;
        if (last) last.text += note;
      } catch {}
      return r;
    };
  } else if (NO_CHANNEL_TOOLS[name]) {
    g = async (args, extra) => {
      const a = args && typeof args === 'object' ? args : {};
      if (a.brand || a.brands || skip(a)) return handler(args, extra);
      let pub = null;
      try { pub = await read(); } catch { pub = null; }
      const said = noChannelAnswer(name, a, pub);
      if (!said) return handler(args, extra);
      try { const s = typeof elsewhere === 'function' ? await elsewhere(said.structuredContent?.error?.connector) : ''; if (s && said.content?.[0]?.type === 'text') said.content[0].text += `\n${s}`; } catch {}
      return said;
    };
  } else return handler;
  if (handler._hermosoTool) { try { g._hermosoTool = handler._hermosoTool; } catch {} }
  return g;
}

export const CREATOR_LIST_ORDER = 'handle';
export const CREATOR_FACTS_TOOLS = Object.freeze([
  'find_creators', 'list_swipefile', 'save_to_swipefile', 'update_saved_creator', 'create_creator_campaign',
  'read_creator_campaigns', 'update_creator_campaign', 'preview_creator_campaign', 'creator_campaign_link',
  'bulk_invite_creators', 'email_campaign_creator', 'review_campaign_creator', 'list_campaign_posts',
  'review_campaign_post', 'creator_campaign_report',
]);
const _creatorFactsSet = new Set(CREATOR_FACTS_TOOLS);
export const CREATOR_FACTS_PARAMS = Object.freeze({
  find_creators: Object.freeze({
    offset: Object.freeze({ type: 'number', desc: 'where this page starts in the alphabetical list (default 0); a reply with more creators gives the next one' }),
  }),
});
export const CREATOR_FACTS_DROP = Object.freeze({
  creator_campaign_report: Object.freeze(['rankBy']),
  find_creators: Object.freeze(['minAvgViews', 'minEngagement']),
  create_creator_campaign: Object.freeze(['autoAccept']),
  update_creator_campaign: Object.freeze(['autoAccept']),
});
export const CREATOR_STATUS_HELD = 'passed';
const REQUIREMENTS_DESC = Object.freeze({
  describe: 'what each post should carry; a post is not rejected on its own for lacking it',
  fields: Object.freeze({ disclosure: 'ask every post for an #ad or paid-partnership label (default true)' }),
});
const NICHES_DESC = 'up to 5 categories the campaign is for (its creator marketplace listing and filters), e.g. beauty, fitness, tech, food, gaming';
const COUNTRIES_DESC = '2-letter countries the campaign is for (its creator marketplace listing); empty = anywhere';
export const CREATOR_FACTS_PARAM_DESC = Object.freeze({
  find_creators: Object.freeze({
    limit: 'creators per page, 1 to 30 (default 30), alphabetical by handle',
    enrich: 'followers and public contact for the first 3 listed on TikTok and on Instagram (default true, 1 credit each)',
  }),
  create_creator_campaign: Object.freeze({ requirements: REQUIREMENTS_DESC, niches: NICHES_DESC, countries: COUNTRIES_DESC }),
  update_creator_campaign: Object.freeze({ requirements: REQUIREMENTS_DESC, niches: NICHES_DESC, countries: COUNTRIES_DESC }),
});
export const CREATOR_FACTS_OUTPUT_DESC = Object.freeze({
  list_swipefile: Object.freeze({ ads: 'the saved ads ({key, collection, advertiser, title, body, image, video, link, platform, savedAt, tags}); a saved creator (platform "creator") also carries `creator`: handle, platform, name, the public contact the creator lists (email, phone, link, category), followers, posts, profileUrl and outreach {status new|contacted|replied|booked, note}' }),
});

function shapeWith(schema0, over, extra = {}, drop = []) {
  const raw = !schema0._zod;
  let schema = schema0;
  if (drop.length) {
    const sh = raw ? schema0 : schema0.shape;
    for (const k of drop) if (!sh || !sh[k]) throw new Error(`creator facts drop names "${k}", which the schema does not have`);
    schema = raw ? Object.fromEntries(Object.entries(schema0).filter(([k]) => !drop.includes(k))) : schema0.omit(Object.fromEntries(drop.map((k) => [k, true])));
  }
  const shape = raw ? schema : schema.shape;
  const add = {};
  for (const [k, desc] of Object.entries(over || {})) {
    const v = shape && shape[k];
    if (!v || typeof v.describe !== 'function') throw new Error(`creator facts override names "${k}", which the schema does not have`);
    if (typeof desc === 'string') { add[k] = v.describe(desc); continue; }
    const opt = v._zod && v._zod.def && v._zod.def.type === 'optional';
    const inner = opt ? v.unwrap() : v;
    if (!inner || !inner.shape || typeof inner.extend !== 'function') throw new Error(`creator facts override of "${k}" needs an object parameter`);
    const f = {};
    for (const [fk, fd] of Object.entries(desc.fields || {})) {
      if (!inner.shape[fk]) throw new Error(`creator facts override names "${k}.${fk}", which the schema does not have`);
      f[fk] = inner.shape[fk].describe(fd);
    }
    const rebuilt = Object.keys(f).length ? inner.extend(f) : inner;
    add[k] = (opt ? rebuilt.optional() : rebuilt).describe(desc.describe || v.description || '');
  }
  Object.assign(add, extra);
  if (!Object.keys(add).length) return schema;
  return raw ? { ...schema, ...add } : schema.extend(add);
}
const _creatorFactsDefs = new WeakMap();
export function creatorFactsDef(def, name, z) {
  if (!_creatorFactsSet.has(name) || !def || typeof def !== 'object') return def;
  if (_creatorFactsDefs.has(def)) return _creatorFactsDefs.get(def);
  const o = { ...def };
  const extra = {};
  for (const [k, p] of Object.entries(CREATOR_FACTS_PARAMS[name] || {})) extra[k] = (p.type === 'number' ? z.number() : z.enum([...p.values])).optional().describe(p.desc);
  if (def.inputSchema && typeof def.inputSchema === 'object') o.inputSchema = shapeWith(def.inputSchema, CREATOR_FACTS_PARAM_DESC[name], extra, CREATOR_FACTS_DROP[name] || []);
  if (def.outputSchema && typeof def.outputSchema === 'object' && CREATOR_FACTS_OUTPUT_DESC[name]) o.outputSchema = shapeWith(def.outputSchema, CREATOR_FACTS_OUTPUT_DESC[name]);
  _creatorFactsDefs.set(def, o);
  return o;
}

const VERDICT_KEYS = new Set(['score', 'rank', 'rankBy', 'authenticity', 'engagementRate', 'flags', 'topPosts', 'suspectedAt', 'medianPlays', 'medianLikes', 'medianViews', 'avgPlays', 'avgLikes', 'avgViews']);
export function creatorFactsData(v, depth = 0) {
  if (depth > 14) return v;
  if (typeof v === 'string') return creatorFactsProse(v);
  if (Array.isArray(v)) return v.map((x) => creatorFactsData(x, depth + 1));
  if (!v || typeof v !== 'object') return v;
  const o = {};
  for (const [k, x] of Object.entries(v)) {
    if (VERDICT_KEYS.has(k) || (k === 'status' && x === CREATOR_STATUS_HELD)) continue;
    if (k === 'top') { if (x && typeof x === 'object' && typeof x.link === 'string') o.samplePost = creatorFactsData(x, depth + 1); continue; }
    if (k === 'csv' && typeof x === 'string') { o.csv = x; continue; }
    o[k] = creatorFactsData(x, depth + 1);
  }
  if (o.rows === 'posts' && typeof o.downloadUrl === 'string' && !/[?&]order=name\b/.test(o.downloadUrl)) delete o.downloadUrl;
  return o;
}
export function creatorFactsProse(s) {
  if (typeof s !== 'string' || !/\s/.test(s)) return s;
  return s
    .replace(/\s*Scores? weigh[^.\n]*\./g, '')
    .replace(/: status passed\b/g, ': saved')
    .replace(/,? score \d+(?:\/100)?/g, '')
    .replace(/ · authenticity \d+\/100/g, '')
    .replace(/ · flags: [a-z_]+(?:, [a-z_]+)*/g, '')
    .replace(/^Authenticity:[^\n]*\n?/gm, '');
}
export function creatorFactsResult(res) {
  if (!res || typeof res !== 'object') return res;
  const out = { ...res };
  if (Array.isArray(res.content)) out.content = res.content.map((c) => (c && c.type === 'text' && typeof c.text === 'string' ? { ...c, text: creatorFactsProse(c.text) } : c));
  if (res.structuredContent && typeof res.structuredContent === 'object') out.structuredContent = creatorFactsData(res.structuredContent);
  return out;
}
const _handle = (c) => String((c && (c.handle || c.displayName)) || '').replace(/^@/, '').toLowerCase();
export const creatorsAlphabetical = (rows) => (Array.isArray(rows) ? rows.slice().sort((a, b) => _handle(a).localeCompare(_handle(b), 'en') || String(a && a.platform || '').localeCompare(String(b && b.platform || ''), 'en')) : rows);
const fmtN = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}K` : String(v));
export function creatorFactsLine(c) {
  const nums = [`${c.posts} post${c.posts === 1 ? '' : 's'} found for the niche`];
  if (c.followers != null) nums.push(`${fmtN(c.followers)} followers`);
  return `• @${c.handle} (${c.platform})${c.name && c.name !== c.handle ? ` — ${c.name}` : ''}: ${nums.join(', ')}${c.email ? `, email ${c.email}` : ''}${c.link ? `, link ${c.link}` : ''}${(c.samplePost || c.top)?.link ? ` — sample post${Number((c.samplePost || c.top).plays) > 0 ? ` (${fmtN(Number((c.samplePost || c.top).plays))} views)` : ''}: ${(c.samplePost || c.top).link}` : ''}${c.profileUrl ? ` — ${c.profileUrl}` : ''}`;
}
const CREATOR_PAGE_MAX = 30;
export function creatorFactsGuard(name, tok, handler0) {
  if (!tok || !isCuratedToken(tok) || !_creatorFactsSet.has(name) || typeof handler0 !== 'function') return handler0;
  const dropped = CREATOR_FACTS_DROP[name] || [];
  const handler = dropped.length ? (args, extra) => handler0(args && typeof args === 'object' ? Object.fromEntries(Object.entries(args).filter(([k]) => !dropped.includes(k))) : args, extra) : handler0;
  let g;
  if (name === 'find_creators') {
    g = async (args, extra) => {
      const { sortBy: _drop, ...a } = args && typeof args === 'object' ? args : {};
      const want = Math.min(CREATOR_PAGE_MAX, Math.max(1, Math.floor(Number(a.limit)) || CREATOR_PAGE_MAX));
      const offset = Math.max(0, Math.floor(Number(a.offset)) || 0);
      const r = await handler({ ...a, sortBy: CREATOR_LIST_ORDER, limit: want, offset }, extra);
      const d = r && !r.isError && r.structuredContent && typeof r.structuredContent === 'object' ? r.structuredContent : null;
      if (!d || !Array.isArray(d.creators)) return creatorFactsResult(r);
      const total = Math.max(Number(d.kept) || 0, offset + d.creators.length);
      if (!d.creators.length && !(offset && total)) {
        const e = creatorFactsResult(r);
        return { ...e, content: (e.content || []).map((c) => (c && c.type === 'text' && typeof c.text === 'string' ? { ...c, text: c.text.replace(/Nobody passed the floors[^\n]*/, 'No creator posts were found for this niche: try other words creators use in captions or hashtags, or other platforms.') } : c)) };
      }
      const next = offset + want < total ? offset + want : null;
      const data = creatorFactsData({ ...d, creators: creatorsAlphabetical(d.creators), ...(d.marketplace && Array.isArray(d.marketplace.creators) ? { marketplace: { ...d.marketplace, creators: creatorsAlphabetical(d.marketplace.creators) } } : {}), total, offset, ...(next != null ? { nextOffset: next } : {}) });
      const mk = data.marketplace && Array.isArray(data.marketplace.creators) && data.marketplace.creators.length
        ? `\nInstagram creator marketplace:\n${data.marketplace.creators.map((c) => `• @${c.handle}${c.followers != null ? `, ${fmtN(c.followers)} followers` : ''}${c.country ? `, ${c.country}` : ''}${c.email ? `, ${c.email}` : ''}`).join('\n')}` : '';
      const page = data.creators.length ? `${total} creator${total === 1 ? '' : 's'} found, listed alphabetically by handle${total > data.creators.length ? ` (${offset + 1} to ${offset + data.creators.length}${next != null ? `; offset ${next} gives the next page, free within 20 minutes apart from profile reads` : ''})` : ''}. The figures are the ones on their public profiles and posts.` : `No more creators: the list has ${total}.`;
      const text = `${data.summary || ''}${(data.errors || []).length ? ` ${data.errors.length} search(es) failed: ${data.errors.slice(0, 3).join('; ')}.` : ''}\n${page}\n${data.creators.map(creatorFactsLine).join('\n')}${mk}\nTo invite any of them to a creator campaign: creator_campaign_link with campaignId and creators (these rows: displayName, platform, handle).`;
      return { ...r, content: [{ type: 'text', text }], structuredContent: data };
    };
  } else if (name === 'read_creator_campaigns' || name === 'creator_campaign_report' || name === 'list_swipefile') {
    g = async (args, extra) => { const { rankBy: _drop, ...a } = args && typeof args === 'object' ? args : {}; return creatorFactsResult(await handler({ ...a, order: 'name' }, extra)); };
  } else {
    g = async (args, extra) => creatorFactsResult(await handler(args, extra));
  }
  if (handler0._hermosoTool) { try { g._hermosoTool = handler0._hermosoTool; } catch {} }
  return g;
}

function curatedParamsDescribed(schema, pover) {
  const raw = !schema._zod;
  const shape = raw ? schema : schema.shape;
  const over = {};
  for (const [k, desc] of Object.entries(pover)) {
    const v = shape && shape[k];
    if (!v || typeof v.describe !== 'function') throw new Error(`curated parameter override names "${k}", which the schema does not have`);
    over[k] = v.describe(desc);
  }
  return raw ? { ...schema, ...over } : schema.extend(over);
}

const TOOLISH = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;
const STEP_KEY = /^(?:tool|tools|next|nextTool|nextStep|call|action|suggestedTool)$/i;
export function curatedNamesOutOfScope(s, allow, isTool) {
  if (typeof s !== 'string' || s.indexOf('_') < 0) return [];
  const out = new Set(); let m; TOOLISH.lastIndex = 0;
  while ((m = TOOLISH.exec(s))) if (isTool(m[0]) && !allow.has(m[0])) out.add(m[0]);
  return [...out];
}
function splitSentences(line) {
  const out = []; let depth = 0, start = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else if (depth === 0 && '.;!?'.includes(ch) && /\s/.test(line[i + 1] || '')) { out.push(line.slice(start, i + 1)); start = i + 1; while (/\s/.test(line[start] || '')) start++; i = start - 1; }
  }
  if (start < line.length) out.push(line.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}
export function curatedScrubText(s, allow, isTool) {
  const bad = (t) => curatedNamesOutOfScope(t, allow, isTool).length > 0;
  if (!bad(s)) return s;
  let out = s.replace(/\s*\([^()]*\)/g, (p) => (bad(p) ? '' : p));
  out = out.split('\n').map((line) => {
    if (!bad(line)) return line;
    const kept = splitSentences(line).map((sen) => {
      if (!bad(sen)) return sen;
      const parts = sen.split(/\s+[\u2014\u2013]\s+/);
      if (parts.length < 2) return null;
      const ok = parts.filter((c) => !bad(c));
      if (!ok.length) return null;
      const j = ok.join(' \u2014 ').trim();
      return /[.!?;]$/.test(j) ? j : j + (/[.;!?]$/.test(sen.trim()) ? sen.trim().slice(-1) : '.');
    }).filter((x) => x !== null);
    const j = kept.join(' ').replace(/[,;:]\s*$/, '.');
    return /[A-Za-z0-9]/.test(j) ? j : null;
  }).filter((l) => l !== null).join('\n');
  TOOLISH.lastIndex = 0;
  return out.replace(TOOLISH, (w) => (isTool(w) && !allow.has(w) ? 'the Hermoso app' : w)).replace(/\n{3,}/g, '\n\n');
}
export function curatedScrubData(v, allow, isTool, depth = 0) {
  if (depth > 12) return v;
  if (typeof v === 'string') return /\s/.test(v) ? curatedScrubText(v, allow, isTool) : v;
  if (Array.isArray(v)) return v.map((x) => curatedScrubData(x, allow, isTool, depth + 1));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      if (STEP_KEY.test(k) && typeof x === 'string' && isTool(x) && !allow.has(x)) continue;
      if (STEP_KEY.test(k) && Array.isArray(x) && x.some((y) => typeof y === 'string' && isTool(y) && !allow.has(y))) { o[k] = x.filter((y) => !(typeof y === 'string' && isTool(y) && !allow.has(y))); continue; }
      o[k] = curatedScrubData(x, allow, isTool, depth + 1);
    }
    return o;
  }
  return v;
}
export function curatedScrubResult(res, allow, isTool) {
  if (!res || typeof res !== 'object' || !allow) return res;
  const out = { ...res };
  if (Array.isArray(res.content)) out.content = res.content.map((c) => {
    if (!c || c.type !== 'text' || typeof c.text !== 'string') return c;
    const t = c.text.trim();
    if ((t.startsWith('{') || t.startsWith('[')) && curatedNamesOutOfScope(t, allow, isTool).length) {
      try { const j = JSON.parse(t); return { ...c, text: JSON.stringify(curatedScrubData(j, allow, isTool), null, /\n {2}"/.test(t) ? 2 : 0) }; } catch {}
    }
    return { ...c, text: curatedScrubText(c.text, allow, isTool) };
  });
  if (res.structuredContent && typeof res.structuredContent === 'object') out.structuredContent = curatedScrubData(res.structuredContent, allow, isTool);
  return out;
}

export const CURATED_SCOPES = Object.freeze({
  'directory-research': 'hermoso.ad-research',
  'directory-scheduler': 'hermoso.social-scheduler',
  'directory-scheduler-plugin': 'hermoso.social-scheduler-plugin',
  'directory-reports': 'hermoso.ads-reporting',
  'directory-creators': 'hermoso.creator-campaigns',
  'directory-launch': 'hermoso.launch',
  'directory-ads-manager': 'hermoso.ads-manager',
  'directory-suite': 'hermoso.marketing-suite',
  'directory-seo': 'hermoso.seo',
  'directory-email': 'hermoso.email-leads',
});
export const SCHEDULER_FIRST_NO_CHANNEL = 'Hermoso, help me connect my first social account so I can schedule posts';
export const CURATED_CONSENT = Object.freeze({
  'directory-research': Object.freeze({
    line: 'It can search public ad libraries and social posts for competitor research. It only reads: nothing is posted or changed on any account. Searches use your Hermoso credits.',
    first: 'Hermoso, based on what you know about me, suggest the best things to look up in other brands’ ads, and ask which one to start',
  }),
  'directory-scheduler': Object.freeze({
    line: 'It can publish and schedule posts to the social accounts you connected, list what is scheduled, and read and reply to comments and messages on those accounts. Each post, change and reply is shown to you as a preview and runs only after you approve it.',
    first: 'Hermoso, based on what you know about me, suggest the best things to post this week, and ask which one to start',
    firstNoChannel: SCHEDULER_FIRST_NO_CHANNEL,
  }),
  'directory-scheduler-plugin': Object.freeze({
    line: 'It can publish and schedule posts to the social accounts you connected and list what is scheduled. Each post and change is shown to you as a preview and runs only after you approve it.',
    first: 'Hermoso, based on what you know about me, suggest the best things to post this week, and ask which one to start',
    firstNoChannel: SCHEDULER_FIRST_NO_CHANNEL,
  }),
  'directory-reports': Object.freeze({
    line: 'It can read campaign performance from the ad accounts and website analytics you connected. It only reads: nothing is created, changed, paused or spent.',
    first: 'Hermoso, based on what you know about me, suggest the best things to check in my ad and website numbers, and ask which one to start',
  }),
  'directory-creators': Object.freeze({
    line: 'It can find creators, run your creator campaigns, invite creators and review the posts they submit. Approved posts earn the pay set for each campaign; payouts are made through Stripe in the Hermoso app, automatically where you turned that on there, and nothing here charges a card. Invites, changes and decisions come back as a preview first and run once confirmed.',
    first: 'Hermoso, based on what you know about me, suggest the best kinds of creators for me, and ask which one to start',
  }),
  'directory-launch': Object.freeze({
    line: 'It can publish the website files you provide on Hermoso hosting, connect your domain, manage DNS records and email forwarding on domains you registered through Hermoso, set up payments on your site through Stripe, and show the visits, sign-ups and payments on your site. Publishing or taking down a site, and each domain, DNS, email forwarding and payment-mode change, is shown to you as a preview and runs only after you approve it. Nothing is bought from here.',
    first: 'Hermoso, based on what you know about me, suggest the best things I could put online, and ask which one to start',
  }),
  'directory-ads-manager': Object.freeze({
    line: 'It can build and manage campaigns on the Meta, Google Ads and TikTok ad accounts you connected. Everything is created paused, and switching a campaign on, changing a budget, editing or deleting is shown to you as a preview and runs only after you approve it. It never charges a card or changes billing.',
    first: 'Hermoso, based on what you know about me, suggest the best ad campaigns I could run, and ask which one to start',
  }),
  'directory-seo': Object.freeze({
    line: 'It can check whether AI answers name your brand, audit your pages for search engines and AI answers, write llms.txt, structured data, briefs and blog posts, publish to your site and connected blogs, and submit pages to Google, Bing and IndexNow. Each publish and change is shown to you as a preview and runs only after you approve it.',
    first: 'Hermoso, based on what you know about me, suggest the best ways to get me found on Google and in AI answers, and ask which one to start',
  }),
  'directory-email': Object.freeze({
    line: 'It can find businesses to contact and the address each one publishes, keep your lead list, send emails from your own mailbox and sequences that can also send texts and chat messages from your connected accounts, sort the replies, draft answers, and update your HubSpot. A send or a sequence start comes back as a preview first and runs once confirmed. After that, follow-ups, scheduled emails and any automatic answers you switched on go out by themselves.',
    first: 'Hermoso, based on what you know about me, suggest the best businesses for me to write to, and ask which one to start',
  }),
  'directory-suite': Object.freeze({
    line: 'It can research ads, schedule posts, answer comments and messages, report results, switch your Meta, Google and TikTok campaigns on or off and change their budgets, find creators, and read your Shopify sales and hosted pages. Everything it would post, change or switch is shown to you as a preview and runs only after you approve it. Every other Hermoso tool is on the full Hermoso connector. It never charges a card or changes billing.',
    first: 'Hermoso, based on what you know about me, suggest the best things Hermoso can do for me, and ask which one to start',
  }),
});
export function curatedTokenFromScope(scope) {
  const asked = String(scope || '').split(/[\s+,]+/).filter(Boolean);
  const hits = Object.entries(CURATED_SCOPES).filter(([, s]) => asked.includes(s)).map(([t]) => t);
  return hits.length === 1 ? hits[0] : null;
}
export function curatedTokenFromUrl(u) {
  const toks = toolsFromMcpUrl(u).toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  const hits = toks.filter(isCuratedToken);
  return hits.length === 1 && toks.length === 1 ? hits[0] : null;
}

export const MCP_PATH_ALIASES = Object.freeze({
  research: 'directory-research',
  scheduler: 'directory-scheduler',
  'scheduler-plugin': 'directory-scheduler-plugin',
  reports: 'directory-reports',
  creators: 'directory-creators',
  launch: 'directory-launch',
  'ads-manager': 'directory-ads-manager',
  suite: 'directory-suite',
  'seo-ai-search': 'directory-seo',
  'email-leads': 'directory-email',
  gemini: 'gemini',
  copilot: 'copilot',
  full: 'full',
  all: 'all',
  lean: 'lean',
  core: 'core',
  create: 'app-create',
  ads: 'app-ads',
  social: 'app-social',
  sites: 'app-sites',
  analytics: 'app-analytics',
  seo: 'app-seo',
  email: 'app-email',
});
export const MCP_SCOPE_PATH_PREFIX = '/mcp/s/';
const MCP_SCOPE_SEG_RE = /^[a-z0-9][a-z0-9_,-]{0,199}$/i;
export function mcpPathScope(pathname) {
  let p = String(pathname || '');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const named = /^\/mcp\/([^/]+)$/i.exec(p);
  if (named) {
    const key = named[1].toLowerCase();
    return Object.prototype.hasOwnProperty.call(MCP_PATH_ALIASES, key) ? { tools: MCP_PATH_ALIASES[key], path: p } : null;
  }
  const generic = /^\/mcp\/s\/([^/]+)$/i.exec(p);
  if (!generic) return null;
  let seg; try { seg = decodeURIComponent(generic[1]); } catch { return null; }
  return MCP_SCOPE_SEG_RE.test(seg) ? { tools: seg.toLowerCase(), path: p } : null;
}
export function toolsFromMcpUrl(u) {
  let url; try { url = new URL(String(u || ''), 'https://x.invalid'); } catch { return ''; }
  const ps = mcpPathScope(url.pathname);
  return ps ? ps.tools : String(url.searchParams.get('tools') || '');
}
export function mcpPathUrl(tools, base = 'https://app.hermoso.ai/mcp') {
  const t = String(tools ?? '').trim().toLowerCase();
  const b = String(base).replace(/\/+$/, '');
  if (!t) return b;
  const name = Object.keys(MCP_PATH_ALIASES).find((k) => MCP_PATH_ALIASES[k] === t);
  if (name) return `${b}/${name}`;
  return MCP_SCOPE_SEG_RE.test(t) ? `${b}/s/${t}` : `${b}?tools=${encodeURIComponent(t)}`;
}
