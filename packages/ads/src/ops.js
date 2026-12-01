
export const OPS = {
  listAccounts: { write: false, summary: 'List the ad accounts (or advertisers, customers, profiles, organisations) these credentials can reach.' },
  listCampaigns: { write: false, summary: 'List campaigns in an ad account.' },
  getCampaign: { write: false, summary: 'Read one campaign back from the platform.' },
  createCampaign: { write: true, summary: 'Create a campaign. Always created paused.' },
  updateCampaign: { write: true, summary: 'Rename or edit a campaign (not status or budget: use setStatus / setBudget).' },
  listAdGroups: { write: false, summary: 'List ad groups (ad sets, line items, ad squads) in an account or campaign.' },
  createAdGroup: { write: true, summary: 'Create an ad group / ad set with targeting and bidding. Always created paused.' },
  updateAdGroup: { write: true, summary: 'Edit an ad group (targeting, bids, name).' },
  listAds: { write: false, summary: 'List ads (or creatives / promoted posts).' },
  createAd: { write: true, summary: 'Create an ad from a creative or existing post. Always created paused.' },
  uploadAsset: { write: true, summary: 'Upload an image or video (from a public URL) to the account\'s asset library.' },
  createCreative: { write: true, summary: 'Create a reusable creative from uploaded assets and copy.' },
  listAudiences: { write: false, summary: 'List custom / saved audiences.' },
  createAudience: { write: true, summary: 'Create a custom or lookalike audience.' },
  setStatus: { write: true, summary: 'Pause, activate or archive a campaign, ad group or ad. Activation needs confirm: true.' },
  setBudget: { write: true, summary: 'Change a campaign or ad group budget (plain amount in account currency). Raising needs confirm: true.' },
  deleteObject: { write: true, summary: 'Delete (or archive, where the platform has no delete) a campaign, ad group or ad. Needs confirm: true.' },
  report: { write: false, summary: 'Performance report: spend, impressions, clicks, conversions by level and date range.' },
  searchTargeting: { write: false, summary: 'Search targeting options: locations, interests, keywords, job titles and more.' },
};

export const LEVELS = ['campaign', 'adGroup', 'ad'];

/** Common parameter docs used to describe ops to humans and agents. */
export const COMMON_PARAMS = {
  accountId: { type: 'string', desc: 'Ad account id on this platform (as listAccounts returns it).' },
  campaignId: { type: 'string', desc: 'Campaign id.' },
  adGroupId: { type: 'string', desc: 'Ad group / ad set / line item id.' },
  id: { type: 'string', desc: 'Object id.' },
  level: { type: 'string', enum: LEVELS, desc: 'Which kind of object: campaign, adGroup or ad.' },
  name: { type: 'string', desc: 'Name.' },
  status: { type: 'string', enum: ['ACTIVE', 'PAUSED', 'ARCHIVED'], desc: 'Target status.' },
  amount: { type: 'number', desc: 'Plain amount in the account currency (25.5 = 25.50). Never cents or micros.' },
  dailyBudget: { type: 'number', desc: 'Daily budget, plain amount in account currency.' },
  lifetimeBudget: { type: 'number', desc: 'Lifetime budget, plain amount in account currency.' },
  confirm: { type: 'boolean', desc: 'Required to activate, raise a budget or delete. Ask the account owner first.' },
  confirmName: { type: 'string', desc: 'Delete of a non-empty object: its exact name, echoed back.' },
  confirmChildren: { type: 'number', desc: 'Delete of a non-empty object: the number of child objects that go with it.' },
  since: { type: 'string', desc: 'Report start date, YYYY-MM-DD.' },
  until: { type: 'string', desc: 'Report end date, YYYY-MM-DD.' },
  query: { type: 'string', desc: 'Search text.' },
  type: { type: 'string', desc: 'Targeting type to search (platform-specific, see describe).' },
  fields: { type: 'object', desc: 'Raw vendor fields merged into the request body, for anything not modelled here.' },
  limit: { type: 'number', desc: 'Max rows.' },
  cursor: { type: 'string', desc: 'Pagination cursor from a previous call\'s `next`.' },
  raw: { type: 'boolean', desc: 'Include the vendor\'s raw objects in the result.' },
};
