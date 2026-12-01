import { memoryStore, CreatorsError, fmt, pct } from './util.js';
import { createOptOutList, OPTOUT_PLATFORMS } from './optout.js';
import { searchCreators, creatorProfile, creatorLine, CREATOR_PLATFORMS } from './search.js';
import { createSavedCreators } from './saved.js';
import { hostedCreatorSource, officialCreatorSource } from './sources/index.js';
import { createCampaignManager } from './campaigns/manager.js';
import { manualMetricsReader, officialMetricsReader } from './campaigns/metrics.js';
import { manualPayouts } from './campaigns/payouts.js';
import { money, economicsLine } from './campaigns/economics.js';
import { POST_PLATFORMS } from './campaigns/platforms.js';

const GROUP = 'creators';
const READ = { readOnlyHint: true, openWorldHint: false };
const READ_NET = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

const SEARCH_PLATFORM = { type: 'string', enum: [...CREATOR_PLATFORMS] };
const POST_PLATFORM = { type: 'string', description: `One of ${POST_PLATFORMS.join(', ')}, or a custom platform id (c:twitch) from the campaign.` };
const ID = (what) => ({ type: 'string', description: what });
const ACCOUNTS = { type: 'array', description: 'The accounts the creator posts from.', items: { type: 'object', properties: { platform: { type: 'string' }, handle: { type: 'string' } }, required: ['platform', 'handle'] } };
const CREATOR_REF = {
  type: 'object',
  description: 'A creator: a row from find_creators or list_saved_creators, or { platform, handle }.',
  properties: { platform: { type: 'string' }, handle: { type: 'string' }, name: { type: 'string' } },
  required: ['platform', 'handle'],
};

const CAMPAIGN_PROPS = {
  name: { type: 'string', description: 'What the campaign is called (creators see it).' },
  brief: { type: 'string', description: 'What to make and say.' },
  brandName: { type: 'string' },
  platforms: { type: 'array', items: { type: 'string', enum: [...POST_PLATFORMS] }, description: 'Platforms whose post numbers are read back.' },
  customPlatforms: { type: 'array', items: { type: 'string' }, description: 'Any other platform by name (e.g. "Twitch"); creators enter views there and you approve them.' },
  economics: {
    type: 'object',
    description: 'Pay terms, any mix: perPostUsd, ratePer1kUsd (per 1,000 verified views), milestones [{ views, bonusUsd }], retainer { monthlyUsd, months, minPostsPerMonth }, commission { percent, perSaleUsd, windowDays, attribution }, adSpendShare { percent }, maxPayoutPerPostUsd, maxPayoutPerCreatorUsd; or { type: "pool", poolUsd } split by views at close. Cents variants (perPostCents …) work too.',
  },
  budgetUsd: { type: 'number', description: 'The most every creator together can earn. Required for pay per view, retainers, commission or ad-spend share.' },
  budgetCents: { type: 'integer' },
  currency: { type: 'string', description: 'Three-letter code (default usd). Fixed once the campaign is live.' },
  landingUrl: { type: 'string', description: 'https link creators send people to (used for tracking links).' },
  trackingDays: { type: 'integer', description: 'How long after submission a post\'s views keep counting.' },
  holdDays: { type: 'integer', description: 'How long approved earnings wait (your review window) before they are payable.' },
  maxPostAgeHours: { type: 'integer' },
  joinApproval: { type: 'string', enum: ['open', 'manual'] },
  visibility: { type: 'string', enum: ['private', 'unlisted', 'public'] },
  startsAt: { type: 'string', description: 'A date, e.g. 2027-01-01.' },
  endsAt: { type: 'string' },
  niches: { type: 'array', items: { type: 'string' } },
  countries: { type: 'array', items: { type: 'string' }, description: 'Two-letter country codes.' },
  contentTypes: { type: 'array', items: { type: 'string' } },
  caps: { type: 'object', description: '{ maxParticipants, maxAccountsPerParticipant, maxSubmissionsPerParticipant }' },
  requirements: { type: 'object', description: '{ disclosure, hashtags[], mentions[], dos[], donts[], linkInBio, minSeconds, minLiveDays }' },
  requireDraftApproval: { type: 'boolean' },
  requireConnected: { type: 'boolean', description: 'Creators prove each account by signing in on the platform.' },
  autoAccept: { type: 'object', description: '{ minFollowers, platforms } for manual-approval campaigns; null turns it off.' },
};

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const touchesMoney = (a = {}) => ['economics', 'budgetUsd', 'budgetCents'].some((k) => a[k] != null);

function savedLine(r) {
  return `• ${r.id} @${r.handle} (${r.platform})${r.name && r.name !== r.handle ? ` ${r.name}` : ''}${r.followers != null ? `, ${fmt(r.followers)} followers` : ''}${r.engagementRate != null ? `, ${pct(r.engagementRate)} engagement` : ''}${r.status ? ` [${r.status}]` : ''}${r.tags?.length ? ` #${r.tags.join(' #')}` : ''}${r.notes ? ` — ${String(r.notes).slice(0, 80)}` : ''}`;
}

/**
 * Build the creator tools. Nothing is constructed and nothing touches the network until a tool runs.
 * @param {object} [opts] see the header of this file
 */
export function createCreatorTools(opts = {}) {
  const env = globalThis.process?.env || {};
  let store, optOut, saved, campaigns, source;
  const getStore = () => (store ||= opts.store || memoryStore());
  const getOptOut = () => (optOut ||= opts.optOut || createOptOutList({ store: getStore() }));
  const getSaved = () => (saved ||= opts.saved || createSavedCreators({ store: getStore(), workspace: opts.workspace || 'default', optOut: getOptOut() }));
  const getCampaigns = () => (campaigns ||= opts.campaigns || createCampaignManager({
    store: getStore(),
    workspace: opts.workspace || 'default',
    optOut: getOptOut(),
    metrics: opts.metrics || (opts.official ? officialMetricsReader({ ...opts.official, ...(opts.fetch ? { fetch: opts.fetch } : {}) }) : manualMetricsReader),
    payouts: opts.payouts || manualPayouts,
    mailer: opts.mailer || null,
    linkFor: opts.linkFor || null,
    ...(opts.termsVersion ? { termsVersion: opts.termsVersion } : {}),
  }));
  const getSource = () => {
    if (source) return source;
    if (opts.source) return (source = opts.source);
    if (opts.official) return (source = officialCreatorSource({ ...opts.official, ...(opts.fetch ? { fetch: opts.fetch } : {}) }));
    const apiKey = opts.apiKey || env.HERMOSO_API_KEY;
    if (!apiKey) throw new CreatorsError('Creator search needs a creator source: set HERMOSO_API_KEY (or pass apiKey), pass official: { instagram: { accessToken, igUserId }, youtube: { apiKey } } for the official platform APIs, or pass your own source.', { code: 'no_source', status: 401 });
    return (source = hostedCreatorSource({ apiKey, ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}), ...(opts.fetch ? { fetch: opts.fetch } : {}) }));
  };
  const accountOf = (ctx) => ctx?.account ?? null;

  return [
    {
      name: 'find_creators',
      group: GROUP,
      core: true,
      description: 'Find creators (influencers) already winning in a niche, from the posts people make about it. Ranks on reach, engagement and consistency; filter by followers, engagement, views and country. Use it to build a shortlist before saving or inviting creators.',
      inputSchema: {
        type: 'object',
        properties: {
          niche: { type: 'string', description: 'A product category, topic or hashtag, e.g. "matcha".' },
          platforms: { type: 'array', items: SEARCH_PLATFORM, description: 'Default: all three.' },
          limit: { type: 'integer', description: 'How many creators to return.' },
          minFollowers: { type: 'integer' },
          maxFollowers: { type: 'integer' },
          minEngagement: { type: 'number', description: 'A rate, e.g. 0.03 for 3%.' },
          minAvgViews: { type: 'integer' },
          countries: { type: 'array', items: { type: 'string' }, description: 'Two-letter country codes.' },
          enrich: { type: 'boolean', description: 'Read profiles for the top rows (followers, published contact). Default true.' },
          cursor: { type: 'object', description: 'The cursor a previous search returned, for the next page.' },
        },
        required: ['niche'],
        additionalProperties: false,
      },
      annotations: READ_NET,
      run: async (a, ctx) => searchCreators({
        source: getSource(),
        optOut: getOptOut(),
        niche: a.niche,
        ...(a.platforms?.length ? { platforms: a.platforms } : {}),
        ...(a.limit ? { limit: a.limit } : {}),
        filters: pick(a, ['minFollowers', 'maxFollowers', 'minEngagement', 'minAvgViews', 'countries']),
        ...(a.enrich != null ? { enrich: a.enrich } : {}),
        ...(a.cursor ? { cursor: a.cursor } : {}),
        account: accountOf(ctx),
      }),
      summarize: (out) => [out.summary, ...out.creators.map(creatorLine), ...(out.errors?.length ? [`Not searched: ${out.errors.join('; ')}`] : [])].join('\n'),
    },
    {
      name: 'creator_profile',
      group: GROUP,
      description: 'Read one creator\'s public profile: followers, bio, category and any contact they publish. Returns null when the handle does not resolve.',
      inputSchema: { type: 'object', properties: { platform: SEARCH_PLATFORM, handle: { type: 'string', description: 'Handle or profile link.' } }, required: ['platform', 'handle'], additionalProperties: false },
      annotations: READ_NET,
      run: async (a, ctx) => creatorProfile({ source: getSource(), optOut: getOptOut(), platform: a.platform, handle: a.handle, account: accountOf(ctx) }),
    },

    {
      name: 'save_creator',
      group: GROUP,
      core: true,
      description: 'Save a creator to the brand\'s shortlist (or refresh a saved one: new numbers win, your notes and tags stay). Pass a row from find_creators, or just { platform, handle }.',
      inputSchema: { type: 'object', properties: { creator: CREATOR_REF, notes: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, niche: { type: 'string' } }, required: ['creator'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getSaved().save(a.creator, pick(a, ['notes', 'tags', 'niche'])),
    },
    {
      name: 'list_saved_creators',
      group: GROUP,
      core: true,
      description: 'List the saved creators, newest first. Filter by tag, platform, status, or a text match on handle, name, notes and niche. Set includeTags for every tag in use with counts.',
      inputSchema: { type: 'object', properties: { tag: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, platform: { type: 'string' }, status: { type: 'string' }, q: { type: 'string' }, limit: { type: 'integer' }, includeTags: { type: 'boolean' } }, additionalProperties: false },
      annotations: READ,
      run: async (a) => {
        const creators = await getSaved().list(pick(a, ['tag', 'tags', 'platform', 'status', 'q', 'limit']));
        return { creators, ...(a.includeTags ? { tags: await getSaved().tags() } : {}) };
      },
      summarize: (out) => (out.creators.length ? `${out.creators.length} saved:\n${out.creators.map(savedLine).join('\n')}` : 'No saved creators.') + (out.tags ? `\nTags: ${out.tags.map((t) => `${t.tag} (${t.count})`).join(', ') || 'none'}` : ''),
    },
    {
      name: 'update_saved_creator',
      group: GROUP,
      description: 'Change a saved creator\'s notes, tags or status (any label you use, e.g. "contacted"). ref is the saved id, "platform:handle", or { platform, handle }.',
      inputSchema: { type: 'object', properties: { ref: { type: ['string', 'object'], description: 'Saved id, "platform:handle", or { platform, handle }.' }, notes: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, addTags: { type: 'array', items: { type: 'string' } }, removeTags: { type: 'array', items: { type: 'string' } }, status: { type: ['string', 'null'] } }, required: ['ref'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getSaved().update(a.ref, pick(a, ['notes', 'tags', 'addTags', 'removeTags', 'status'])),
    },
    {
      name: 'remove_saved_creator',
      group: GROUP,
      description: 'Remove a creator from the saved list (their notes and tags go with them).',
      inputSchema: { type: 'object', properties: { ref: { type: ['string', 'object'], description: 'Saved id, "platform:handle", or { platform, handle }.' } }, required: ['ref'], additionalProperties: false },
      annotations: { ...WRITE, destructiveHint: true },
      run: (a) => getSaved().delete(a.ref),
    },

    {
      name: 'create_creator_campaign',
      group: GROUP,
      core: true,
      description: 'Create a creator campaign that pays creators for posts: the brief, platforms and pay terms (per post, per 1,000 views, milestones, a pool, a retainer, commission, ad-spend share) capped by a budget. It starts as a draft; nobody can join or earn until set_creator_campaign_status makes it active.',
      inputSchema: { type: 'object', properties: CAMPAIGN_PROPS, required: ['name', 'economics'], additionalProperties: false },
      annotations: { ...WRITE, spends: false },
      run: (a) => getCampaigns().createCampaign(a),
      summarize: (c) => `Created draft campaign ${c.id} "${c.name}": ${economicsLine(c.economics, c.currency)}${c.budgetCents ? `, budget ${money(c.budgetCents, c.currency)}` : ''}.`,
    },
    {
      name: 'update_creator_campaign',
      group: GROUP,
      description: 'Change a creator campaign: brief, requirements, dates, caps, or its pay terms and budget (a live budget cannot drop below what creators already earned).',
      inputSchema: { type: 'object', properties: { campaignId: ID('The campaign id.'), ...CAMPAIGN_PROPS }, required: ['campaignId'], additionalProperties: false },
      annotations: WRITE,
      gate: (a) => (touchesMoney(a) ? { kind: 'spend', summary: `This changes what creators can earn in campaign ${a.campaignId}.` } : null),
      run: ({ campaignId, ...input }) => getCampaigns().updateCampaign(campaignId, input),
    },
    {
      name: 'list_creator_campaigns',
      group: GROUP,
      description: 'List the creator campaigns, optionally by status (draft, active, paused, closed).',
      inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['draft', 'active', 'paused', 'closed'] } }, additionalProperties: false },
      annotations: READ,
      run: (a) => getCampaigns().listCampaigns(pick(a, ['status'])),
      summarize: (list) => (list.length ? list.map((c) => `• ${c.id} "${c.name}" [${c.status}] ${economicsLine(c.economics, c.currency)}`).join('\n') : 'No creator campaigns.'),
    },
    {
      name: 'get_creator_campaign',
      group: GROUP,
      description: 'One creator campaign with its pay line, what has been earned so far, and counts of creators and posts by status.',
      inputSchema: { type: 'object', properties: { campaignId: ID('The campaign id.') }, required: ['campaignId'], additionalProperties: false },
      annotations: READ,
      run: async ({ campaignId }) => {
        const m = getCampaigns();
        const campaign = await m.getCampaign(campaignId);
        const count = (rows, key) => rows.reduce((t, r) => ({ ...t, [r[key]]: (t[r[key]] || 0) + 1 }), {});
        return { campaign, creators: count(await m.listCreators({ campaignId }), 'statusWord'), posts: count(await m.listPosts({ campaignId }), 'status') };
      },
    },
    {
      name: 'set_creator_campaign_status',
      group: GROUP,
      description: 'Move a creator campaign: active (creators can join, post and earn), paused, closed (final earnings are worked out; a pool is split), or reopen.',
      inputSchema: { type: 'object', properties: { campaignId: ID('The campaign id.'), status: { type: 'string', enum: ['active', 'paused', 'closed', 'reopen'] } }, required: ['campaignId', 'status'], additionalProperties: false },
      annotations: WRITE,
      gate: (a) => (['active', 'reopen'].includes(String(a?.status || '').toLowerCase()) ? { kind: 'spend', summary: `Creators can start earning against the budget of campaign ${a.campaignId}.` } : null),
      run: (a) => getCampaigns().setStatus(a.campaignId, a.status),
    },
    {
      name: 'delete_creator_campaign',
      group: GROUP,
      description: 'Delete a draft or closed creator campaign with its creators and posts. Refused for a live campaign (close it first) and for one where creators earned anything (it stays as the record).',
      inputSchema: { type: 'object', properties: { campaignId: ID('The campaign id.') }, required: ['campaignId'], additionalProperties: false },
      annotations: { ...WRITE, destructiveHint: true },
      run: (a) => getCampaigns().deleteCampaign(a.campaignId),
    },

    {
      name: 'invite_creators',
      group: GROUP,
      core: true,
      description: 'Invite 1 to 100 creators to a campaign (rows from find_creators or the saved list work). Each invite comes back with the message and personal link to send; opted-out, banned or duplicate creators are skipped by name. Use send_creator_message to email one.',
      inputSchema: {
        type: 'object',
        properties: {
          campaignId: ID('The campaign id.'),
          creators: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', properties: { displayName: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, platform: { type: 'string' }, handle: { type: 'string' }, accounts: ACCOUNTS } } },
        },
        required: ['campaignId', 'creators'],
        additionalProperties: false,
      },
      annotations: { ...WRITE, outward: true },
      run: (a) => getCampaigns().invite(a.campaignId, Array.isArray(a.creators) ? a.creators : [a.creators]),
      summarize: (out) => [`Invited ${out.invited.length}${out.skipped.length ? `, skipped ${out.skipped.length}` : ''}.`, ...out.invited.map((x) => `• ${x.creator.id} ${x.creator.displayName}${x.url ? ` ${x.url}` : ''}`), ...out.skipped.map((x) => `• skipped ${x.displayName}: ${x.why}`)].join('\n'),
    },
    {
      name: 'send_creator_message',
      group: GROUP,
      description: 'Email a campaign creator (their invite by default, or your own subject and text). Checks the opt-out list and a daily limit first. Without a configured mailer, nothing is sent and the message comes back for you to send.',
      inputSchema: { type: 'object', properties: { participantId: ID('The creator\'s id in the campaign.'), subject: { type: 'string' }, text: { type: 'string' } }, required: ['participantId'], additionalProperties: false },
      annotations: { ...WRITE, outward: true, openWorldHint: true },
      run: (a, ctx) => getCampaigns().contactCreator(a.participantId, { ...pick(a, ['subject', 'text']), account: accountOf(ctx) }),
    },
    {
      name: 'list_campaign_creators',
      group: GROUP,
      description: 'List the creators in a campaign (or every campaign) with their status (invited, pending, active, suspended …) and money: waiting, payable, requested, paid (in cents).',
      inputSchema: { type: 'object', properties: { campaignId: { type: 'string' }, status: { type: 'string' } }, additionalProperties: false },
      annotations: READ,
      run: (a) => getCampaigns().listCreators(pick(a, ['campaignId', 'status'])),
      summarize: (rows) => (rows.length ? rows.map((p) => `• ${p.id} ${p.displayName} [${p.statusWord}] ${(p.accounts || []).map((x) => `${x.platform} @${x.handle}`).join(', ')}`).join('\n') : 'No creators.'),
    },
    {
      name: 'review_campaign_creator',
      group: GROUP,
      description: 'Decide on a campaign creator: approve or deny someone who joined by the open link, suspend, reinstate, or remove.',
      inputSchema: { type: 'object', properties: { participantId: ID('The creator\'s id in the campaign.'), action: { type: 'string', enum: ['approve', 'deny', 'suspend', 'reinstate', 'remove'] }, reason: { type: 'string' } }, required: ['participantId', 'action'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getCampaigns().reviewCreator(a.participantId, a.action, pick(a, ['reason'])),
    },

    {
      name: 'submit_campaign_post',
      group: GROUP,
      description: 'Submit a creator\'s post link to their campaign on their behalf. Its numbers are read from the platform; for a custom platform no reader covers, pass platform and views (they count once approved). The post then waits for review_campaign_post.',
      inputSchema: { type: 'object', properties: { participantId: ID('The creator\'s id in the campaign.'), url: { type: 'string', description: 'The post link (https).' }, platform: POST_PLATFORM, views: { type: 'integer', description: 'Only for a custom platform.' } }, required: ['participantId', 'url'], additionalProperties: false },
      annotations: { ...WRITE, openWorldHint: true },
      run: (a) => (a.views != null
        ? getCampaigns().submitManual(a.participantId, { url: a.url, platform: a.platform, views: a.views }, { by: 'brand' })
        : getCampaigns().submitPost(a.participantId, a.url, { by: 'brand' })),
    },
    {
      name: 'review_campaign_post',
      group: GROUP,
      description: 'Review a submitted post: approve (it starts earning), reject (unpaid earnings are cancelled), request_changes, or comment. Reject, request_changes and comment need a reason.',
      inputSchema: { type: 'object', properties: { submissionId: ID('The post submission id.'), action: { type: 'string', enum: ['approve', 'reject', 'request_changes', 'comment'] }, reason: { type: 'string' }, atSecond: { type: 'number', description: 'Where in the video a comment points.' } }, required: ['submissionId', 'action'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getCampaigns().reviewPost(a.submissionId, a.action, pick(a, ['reason', 'atSecond'])),
    },
    {
      name: 'list_campaign_posts',
      group: GROUP,
      description: 'List submitted posts (deliverables) with their read-back numbers, authenticity flags, review status and earnings. Filter by campaign, creator or status (pending_review, changes_requested, approved, rejected).',
      inputSchema: { type: 'object', properties: { campaignId: { type: 'string' }, participantId: { type: 'string' }, status: { type: 'string', enum: ['pending_review', 'changes_requested', 'approved', 'rejected'] } }, additionalProperties: false },
      annotations: READ,
      run: (a) => getCampaigns().listPosts(pick(a, ['campaignId', 'participantId', 'status'])),
      summarize: (rows) => (rows.length ? rows.map((s) => `• ${s.id} [${s.status}] ${s.platform} ${s.url}${s.metrics?.views != null ? ` ${fmt(s.metrics.views)} views` : ''}${s.flags?.length ? ` flags: ${s.flags.join(', ')}` : ''}, earned ${money(s.earnedCents)}`).join('\n') : 'No posts.'),
    },
    {
      name: 'refresh_campaign_metrics',
      group: GROUP,
      description: 'Re-read the numbers of every post that is due, flag suspected takedowns and add the earnings they unlock. Run it periodically while campaigns are live.',
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', description: 'Most posts to read this run (default 200).' } }, additionalProperties: false },
      annotations: { ...WRITE, openWorldHint: true },
      run: (a) => getCampaigns().refreshMetrics(pick(a, ['limit'])),
    },

    {
      name: 'creator_campaign_earnings',
      group: GROUP,
      description: 'What each creator in a campaign has earned: waiting (inside the review window), payable, requested and paid, in cents.',
      inputSchema: { type: 'object', properties: { campaignId: ID('The campaign id.') }, required: ['campaignId'], additionalProperties: false },
      annotations: READ,
      run: async ({ campaignId }) => {
        const m = getCampaigns();
        const campaign = await m.getCampaign(campaignId);
        const creators = (await m.listCreators({ campaignId })).map((p) => ({ participantId: p.id, displayName: p.displayName, ...p.money }));
        const totals = creators.reduce((t, r) => ({ waiting: t.waiting + r.waiting, payable: t.payable + r.payable, requested: t.requested + r.requested, paid: t.paid + r.paid }), { waiting: 0, payable: 0, requested: 0, paid: 0 });
        return { campaignId, currency: campaign.currency, budgetCents: campaign.budgetCents ?? null, earnedCents: campaign.earnedCents, totals, creators };
      },
      summarize: (out) => {
        const m = (c) => money(c, out.currency);
        return [`Earned ${m(out.earnedCents)}: payable ${m(out.totals.payable)}, waiting ${m(out.totals.waiting)}, requested ${m(out.totals.requested)}, paid ${m(out.totals.paid)}.`,
          ...out.creators.map((r) => `• ${r.participantId} ${r.displayName}: payable ${m(r.payable)}, waiting ${m(r.waiting)}, paid ${m(r.paid)}`)].join('\n');
      },
    },
    {
      name: 'set_creator_referral',
      group: GROUP,
      description: 'Give a campaign creator a discount code and/or tracking id, so record_creator_sales can credit their sales for commission.',
      inputSchema: { type: 'object', properties: { participantId: ID('The creator\'s id in the campaign.'), code: { type: 'string', description: 'Letters, digits, - and _, 3 to 32.' }, content: { type: 'string', description: 'Tracking id carried as utm_content on their link.' } }, required: ['participantId'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getCampaigns().setReferral(a.participantId, pick(a, ['code', 'content'])),
    },
    {
      name: 'record_creator_sales',
      group: GROUP,
      description: 'Attribute the brand\'s orders to campaign creators (by their code, their link\'s tracking id, or a checkout reference) and add commission. Pass each payment as { source, id, at, amount, currency, codes[], visits[{ utm: { content }, at }], reference }. Re-sending an order updates it (a refund lowers the commission).',
      inputSchema: { type: 'object', properties: { payments: { type: 'array', items: { type: 'object', required: ['source', 'id'] } }, testMoneyCounts: { type: 'boolean', description: 'Count test payments too (default false).' } }, required: ['payments'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getCampaigns().recordSales(a.payments, pick(a, ['testMoneyCounts'])),
    },
    {
      name: 'request_creator_payout',
      group: GROUP,
      description: 'Pay a campaign creator everything payable through the configured payouts adapter. With the default adapter nothing moves: it records that you pay them yourself (then use mark_creator_paid).',
      inputSchema: { type: 'object', properties: { participantId: ID('The creator\'s id in the campaign.') }, required: ['participantId'], additionalProperties: false },
      annotations: { ...WRITE, spends: true, openWorldHint: true },
      run: (a) => getCampaigns().requestPayout(a.participantId),
      summarize: (out) => `Payout ${out.payout.id}: ${out.payout.status}, ${money(out.payout.cents, out.payout.currency)}.${out.payout.instructions ? ` ${out.payout.instructions}` : ''}`,
    },
    {
      name: 'mark_creator_paid',
      group: GROUP,
      description: 'Record a payment you made to a campaign creator yourself (or settle a processing payout by payoutId), so their page shows it as paid.',
      inputSchema: { type: 'object', properties: { participantId: ID('The creator\'s id in the campaign.'), payoutId: { type: 'string' }, reference: { type: 'string', description: 'Your payment reference.' } }, required: ['participantId'], additionalProperties: false },
      annotations: WRITE,
      run: (a) => getCampaigns().markPaid(a.participantId, pick(a, ['payoutId', 'reference'])),
    },

    {
      name: 'add_creator_opt_out',
      group: GROUP,
      description: 'A creator asked to be removed: add their handle (or profile link) and/or email to the opt-out list. They are never returned by search, saved, invited or contacted again. A handle covers every platform unless one is given.',
      inputSchema: { type: 'object', properties: { handle: { type: 'string' }, email: { type: 'string' }, platform: { type: 'string', enum: [...OPTOUT_PLATFORMS] }, note: { type: 'string' } }, additionalProperties: false },
      annotations: WRITE,
      run: (a) => getOptOut().add(pick(a, ['handle', 'email', 'platform', 'note'])).then((r) => ({ added: r.added })),
    },
    {
      name: 'list_creator_opt_outs',
      group: GROUP,
      description: 'List the creator opt-out list, newest first.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ,
      run: () => getOptOut().rows(),
    },
    {
      name: 'remove_creator_opt_out',
      group: GROUP,
      description: 'Take an entry off the opt-out list (only for one entered by mistake): the person can then be found and contacted again.',
      inputSchema: { type: 'object', properties: { handle: { type: 'string' }, email: { type: 'string' } }, additionalProperties: false },
      annotations: { ...WRITE, destructiveHint: true },
      run: (a) => getOptOut().remove(pick(a, ['handle', 'email'])).then((r) => ({ removed: r.removed })),
    },
  ];
}
