
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
export const READ_WORDS = Object.freeze(['list', 'get', 'read', 'show', 'view']);
const WRITE_VERB = /^(delete|remove|create|add|insert|update|edit|modify|set|send|post|publish|schedule|cancel|pause|resume|enable|disable|approve|reject|accept|hide|unhide|archive|move|and|then)$/;

export const OWN_READ = Object.freeze({
  manage_whatsapp_calling: 'get_settings', manage_whatsapp_account: 'notices', manage_meta_catalog_contents: 'list_feeds', manage_meta_business: 'list_businesses',
  manage_google_ads_audience: 'search', manage_google_ads_manager_links: 'hierarchy', list_meta_ad_instagram_accounts: 'accounts', manage_rcs: 'list_agents',
  search_address_book: 'groups', campaign_drafts: '', campaign_samples: '', tiktok_ads_rule_results: '',
});
export const OWN_READS = Object.freeze({
  highlevel_crm: ['search_contacts', 'get_contact', 'list_opportunities', 'get_opportunity', 'list_pipelines', 'list_users'],
  moderate_x_broadcast: ['list_moderators', 'list_mutes'], meta_thread_control: ['owner', 'status'], sms_registration_followup: ['otp_status', 'brand_feedback'],
});
export const READ_ELSEWHERE = Object.freeze({
  manage_shopify_blog: ['list_shopify_blogs'], moderate_meta_comment: ['list_meta_comments'], manage_meta_post: ['list_meta_posts'], manage_linkedin_post: ['list_published_posts', { channel: 'linkedin' }],
  manage_pinterest_catalog_feed: ['list_pinterest_catalogs', { what: 'feeds' }], manage_pinterest_product_group: ['list_pinterest_catalogs', { what: 'product_groups' }], manage_pinterest_board_section: ['list_pinterest_board_sections'],
  manage_youtube_playlist: ['list_youtube_playlists'], manage_youtube_playlist_items: ['list_youtube_playlists'], manage_youtube_caption: ['list_youtube_captions'], moderate_youtube_comment: ['list_youtube_comments'],
  manage_x_broadcast: ['list_x_broadcasts'], manage_x_chat: ['list_x_chats'], manage_bluesky_convo: ['list_bluesky_convos'], manage_inbox_conversation: ['list_inbox'],
  upload_google_ads_customer_list: ['google_ads_customer_lists', { action: 'list' }], manage_google_ads_recommendations: ['google_ads_recommendations'], manage_meta_audience: ['list_meta_audiences'],
  update_site_user: ['list_site_users'], set_sms_opt_out: ['list_sms_consents', { optedOut: true }], manage_live_call: ['list_calls'], sms_registration_followup: ['sms_registration_status'],
  cancel_mailchimp_campaign: ['list_mailchimp_campaigns'], cancel_klaviyo_campaign: ['list_klaviyo_campaigns'], save_wati_contact: ['list_wati_contacts'], set_shopify_cart_recovery: ['get_shopify_cart_recovery'],
  review_reply_draft: ['list_reply_drafts'], manage_email_folder: ['list_email_folders'], review_campaign_creator: ['read_creator_campaigns'], review_campaign_post: ['list_campaign_posts'], share_campaign_report: ['creator_campaign_report'],
  manage_intercom_conversation: ['list_intercom_conversations'], manage_microsoft_ads_negative_keyword_list: ['list_microsoft_ads_negative_keywords'], set_microsoft_ads_audience_targeting: ['list_microsoft_ads_audience_targeting'],
  apply_microsoft_ads_customer_list: ['list_microsoft_ads_audiences'], set_openai_ads_feed_sftp: ['get_openai_ads_feed_sftp'], manage_pinterest_ads_keywords: ['list_pinterest_ads_keywords'],
  update_reddit_ads_audience_users: ['list_reddit_ads_audiences'], moderate_tiktok_comment: ['list_tiktok_comments'], manage_tiktok_brand_hashtags: ['list_tiktok_brand_hashtags'], manage_tiktok_ads_offline_event_set: ['list_tiktok_ads_offline_event_sets'],
  link_tiktok_tto_video: ['list_tiktok_tto_link_requests'], request_tiktok_tto_spark_authorization: ['get_tiktok_tto_spark_authorization'], update_snapchat_ads_audience_users: ['list_snapchat_ads_audiences'],
  manage_linkedin_boost_audience: ['list_linkedin_boost_audiences'], manage_sheet_tabs: ['list_sheet_tabs'],
});
export const LIST_ELSEWHERE = Object.freeze({ manage_shopify_discounts: ['list_shopify_discount_codes'], manage_meta_pixel: ['list_meta_pixels'], manage_whatsapp_number: ['list_whatsapp_accounts'] });
export const NO_READ = Object.freeze(['set_youtube_watermark', 'write_and_publish_seo_post', 'manage_pinterest_ads_targeting_template', 'manage_pinterest_ads_promotion']);

const SAME = [['delete', 'remove'], ['create', 'add', 'insert'], ['update', 'edit', 'modify']];
const MILDER = /^(hide|unhide|archive|unarchive|unpublish|hold|reject|detach|unlink|disable|mute|leave|cancel|revoke|pause|unsubscribe|unset|clear|discard|deny|suspend|deactivate)$/;
const NO_SAME = new Set(['set_sms_opt_out', 'manage_email_suppressions']);
const CONTAINER = /(playlist|collections|categories|customer_lists?|audience|audiences|audience_users|audience_targeting|segments|price_lists|negative_list|keyword_list|groups?|folder|product_group|broadcasts?|permissions|catalog_contents|feed)$/;
export function sameWrite(tool, values, word) {
  const w = norm(word), group = SAME.find((g) => g.includes(w)); if (!group || NO_SAME.has(tool)) return '';
  const hits = values.filter((v) => group.includes(norm(v)));
  if (hits.length !== 1) return '';
  if (group[0] === 'update') return hits[0];
  if (CONTAINER.test(tool) || values.some((v) => words(v).length > 1 && group.includes(words(v)[0]))) return '';
  return group[0] === 'delete' && values.some((v) => MILDER.test(norm(v))) ? '' : hits[0];
}
const SCOPE_ARG = /^(action|brand|brandId|brand_id|account|adAccountId|accountId|customerId|loginCustomerId|advertiserId|businessId|merchantCenterId|property|locationId|provider|pageId|catalogId|limit|cursor|after|page|pageSize|status|search|query|q|context)$/;
export function ownRead(tool, values, word, args = {}) {
  const has = (n) => values.find((v) => norm(v) === n), w = words(word), list = has('list'), one = has('get') || has('read');
  if (OWN_READS[tool]) return { several: OWN_READS[tool].filter((v) => values.includes(v)) };
  const reads = values.filter((v) => READ_WORDS.includes(words(v)[0]));
  if (w.length > 1 && reads.some((v) => words(v).length > 1)) return { several: reads };
  if (Object.hasOwn(OWN_READ, tool)) return { action: OWN_READ[tool] || null };
  if (w[0] === 'list' && !list && LIST_ELSEWHERE[tool]) return null;
  const a = w[0] === 'list' ? list || one : w[0] === 'get' ? one || list : list && one ? (Object.keys(args).some((k) => !SCOPE_ARG.test(k)) ? one : list) : one || list;
  const v = a || has('status') || has('state');
  return v ? { action: v } : null;
}
export const isReadWord = (word) => { const w = words(word); return w.length > 0 && w.length < 5 && READ_WORDS.includes(w[0]) && !w.slice(1).some((x) => WRITE_VERB.test(x)); };
export function actionValues(schema) {
  if (!schema || typeof schema !== 'object') return null;
  let a = typeof schema.safeParse === 'function' ? schema.shape?.action : (schema.properties || schema).action;
  for (let i = 0; a && i < 6; i++) {
    const v = a.options || a.enum;
    if (Array.isArray(v)) return v.length && v.every((x) => typeof x === 'string') ? v : null;
    const d = a._zod?.def || a._def || {}; a = d.innerType || d.in || d.schema;
  }
  return null;
}
export function takesArgs(schema, args) {
  if (!schema || typeof schema !== 'object') return !Object.keys(args).length;
  const zod = typeof schema.safeParse === 'function', props = zod ? schema.shape : schema.properties; if (!props) return false;
  const own = Object.fromEntries(Object.entries(args).filter(([k]) => Object.hasOwn(props, k) || !/^(brand|context)$/.test(k)));
  if (Object.keys(own).some((k) => !Object.hasOwn(props, k))) return false;
  if (zod) return schema.safeParse(own).success;
  return (schema.required || []).every((k) => own[k] !== undefined) && Object.entries(own).every(([k, v]) => { const p = props[k] || {}, t = p.type; return (!Array.isArray(p.enum) || p.enum.includes(v)) && (typeof t !== 'string' || (t === 'array' ? Array.isArray(v) : t === 'integer' ? Number.isInteger(v) : t === typeof v)); });
}
const q = (s) => `"${String(s).slice(0, 40).replace(/[^\w .-]/g, '')}"`;
const callText = (tool, args) => `${tool}${Object.keys(args).length ? ` with ${JSON.stringify(args).slice(0, 300)}` : ''}`;
export function settleActionWord({ tool, schema, args, free = () => false, find = () => null }) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || typeof args.action !== 'string' || !args.action.trim() || args.action.length > 60) return null;
  const values = actionValues(schema), word = args.action; if (!values || values.includes(word)) return null;
  const { action: _, ...rest } = args, put = (v) => ({ ...args, action: v });
  const same = values.filter((v) => norm(v) === norm(word));
  if (same.length === 1) return { args: put(same[0]), note: '' };
  if (!isReadWord(word)) { const v = sameWrite(tool, values, word); return v ? { args: put(v), note: `Read action ${q(word)} as "${v}", its name on ${tool}.` } : null; }
  const markable = words(word)[0] === 'read' && values.some((v) => /^mark.?(as.?)?read$/i.test(v));
  const own = ownRead(tool, values, word, args), choices = `${tool} takes: ${values.slice(0, 40).join(', ')}.`;
  if (own && own.action !== undefined) {
    const said = own.action ? `action "${own.action}"` : 'the call without an action';
    if (free(tool) && !markable) return { args: own.action ? put(own.action) : rest, note: `Read action ${q(word)} as ${said}, the read of ${tool}.` };
    return { answer: `Nothing was run. ${tool} has no action ${q(word)}; its read is ${said}. ${choices}` };
  }
  const to = own ? null : (words(word)[0] === 'list' && LIST_ELSEWHERE[tool]) || READ_ELSEWHERE[tool];
  if (to) {
    const next = { ...(to[1] || {}), ...rest }, there = find(to[0]);
    if (!there) return { answer: `Nothing was run. ${tool} has no action ${q(word)}. ${choices}` };
    if (!markable && free(to[0]) && there.readOnly && takesArgs(there.schema, next)) return { tool: to[0], args: next, note: `${tool} has no action ${q(word)}. This is ${to[0]}, which reads it.` };
    return { answer: `Nothing was run. ${tool} has no action ${q(word)}. To read this, call ${callText(to[0], to[1] || {})}. ${choices}` };
  }
  if (own?.several?.length) return { answer: `Nothing was run. ${tool} has no action ${q(word)}. Its reads are: ${own.several.join(', ')}. ${choices}` };
  return { answer: `Nothing was run. ${tool} has no action ${q(word)}, and no action that reads. ${choices}` };
}
