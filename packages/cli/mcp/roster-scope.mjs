export const PHONE_TOOL_RE = /(^|_)sms(_|$)|^(list|search)_phone_numbers$|^(buy|configure|release)_phone_number$|10dlc|tollfree|^list_calls$|^list_call_recordings$|^transcribe_call$|^place_call$|^call_tracking_report$|^assign_number_to_campaign$|^list_provider_opt_outs$|^(send|check)_verification_code$|^check_number_portability$|^(create|get|cancel)_port_order$|^list_port_orders$|^set_softphone$|_sip_trunks?$|_branded_calling(_status)?$|^branded_calling_status$|^lookup_phone_number$|^manage_live_call$|^estimate_call_cost$|^manage_rcs$/;
export const PHONE_TOOL_ALSO = Object.freeze(['telnyx']);
export const UNIFIED_CALLS_ALSO = Object.freeze(['whatsapp']);
export const VOICE_TOOL_RE = /voice_agents?(_|$)/;
export const IMSG_TOOL_RE = /imessage/;
export const IMSG_TOOL_ALSO = Object.freeze(['loopmessage']);
export const VOICE_TOOL_ALSO = Object.freeze(['retell', 'elevenlabs', 'telnyx']);
export const CALENDAR_TOOL_RE = /calendar_event|^list_calendars$|^calendar_free_busy$|^find_meeting_slots$/;
export const CALENDAR_TOOL_ALSO = Object.freeze(['google_calendar']);
export const CONVERSION_HUB_TOOL_RE = /^(send_conversion_event|conversion_events|conversion_destinations|conversion_insights)$/;
export const CONVERSION_HUB_ALSO = Object.freeze(['tiktok_ads', 'linkedin', 'snapchat_ads', 'reddit_ads', 'pinterest_ads', 'x_ads', 'microsoft_ads', 'openai_ads', 'applovin_ads', 'google_ads', 'amazon_ads', 'taboola_ads', 'outbrain_ads', 'trade_desk', 'attentive', 'impact', 'awin', 'klaviyo', 'google_analytics', 'hubspot', 'salesforce', 'mailchimp', 'criteo', 'spotify_ads', 'highlevel']);
export const CAMPAIGN_PROFIT_TOOL_RE = /^(campaign_profit|set_profit_settings|upload_campaign_results)$/;
export const CAMPAIGN_PROFIT_ALSO = Object.freeze(['google_ads', 'openai_ads', 'tiktok_ads', 'linkedin', 'microsoft_ads', 'pinterest_ads', 'reddit_ads', 'snapchat_ads', 'x_ads', 'apple_ads', 'amazon_ads', 'applovin_ads', 'taboola_ads', 'outbrain_ads', 'trade_desk']);
export const AD_CHANGE_TOOL_RE = /^(stage_ad_change|list_ad_changes|get_ad_change|confirm_ad_change|discard_ad_change|restage_ad_change)$/;
export const AD_CHANGE_ALSO = Object.freeze(['google_ads', 'tiktok_ads', 'linkedin', 'microsoft_ads', 'pinterest_ads', 'reddit_ads', 'snapchat_ads', 'x_ads', 'apple_ads', 'openai_ads', 'amazon_ads', 'applovin_ads']);
export const AUTOMATION_TOOL_RE = /^(list_automations|get_automation|set_automation_status|update_automation|delete_automation|automation_runs|test_automation|backtest_automation|automation_controls|manage_automation_templates|create_boost_automation)$/;
export const ADS_OPS_TOOL_RE = /^(check_ad_account_health|list_ads_alerts|set_ad_campaigns_status|manage_ad_leads|campaign_result_metrics|get_ad_account_conventions|set_ad_account_conventions)$/;
export const NEVER_GATE = new Set([
  'search_meta_ads', 'search_google_ads', 'search_linkedin_ads', 'search_tiktok',
  'search_instagram', 'search_youtube', 'search_reddit', 'search_threads', 'fetch_social_data',
  'tiktok_ideas',
  'search_tiktok_ads',
  'search_meta_places',
  'reddit_subreddit_feed', 'reddit_post_comments',
]);

export const TOOL_PROVIDER_RULES = [
  [CONVERSION_HUB_TOOL_RE, 'meta'],
  [CAMPAIGN_PROFIT_TOOL_RE, 'meta'],
  [AD_CHANGE_TOOL_RE, 'meta'],
  [AUTOMATION_TOOL_RE, 'meta'],
  [/^search_google_listings$/, 'google_business'],
  [ADS_OPS_TOOL_RE, 'meta'],
  [/_tiktok_ads_|^tiktok_ads_|_tiktok_smart_|^tiktok_smart_|^tiktok_bid_protection$/, 'tiktok_ads'],
  [/_x_ads_|^x_ads_/, 'x_ads'],
  [/_pinterest_ads_|^pinterest_ads_/, 'pinterest_ads'],
  [/_reddit_ads_|^reddit_ads_/, 'reddit_ads'],
  [/_snapchat_ads_|^snapchat_ads_/, 'snapchat_ads'],
  [/_microsoft_ads_|^microsoft_ads_|_microsoft_merchant_/, 'microsoft_ads'],
  [/_apple_ads_|^apple_ads_/, 'apple_ads'],
  [/_openai_ads_|^openai_ads_/, 'openai_ads'],
  [/_amazon_ads_|^amazon_ads_/, 'amazon_ads'],
  [/applovin/, 'applovin_ads'],
  [/trade_desk/, 'trade_desk'],
  [/taboola/, 'taboola_ads'],
  [/outbrain/, 'outbrain_ads'],
  [/_google_ads_|^google_ads_|_merchant_|^merchant_|^list_merchant_|link_google_ads_to_analytics/, 'google_ads'],
  [/linkedin/, 'linkedin'],
  [/_discord_thread$/, 'discord'],
  [/^threads_|(?<!_email)_thread$|_threads_|^(list|search|reply_to|repost|delete|hide)_thread/, 'threads'],
  [/^(rcs_setup|whatsapp_sandbox)$/, 'twilio'],
  [/_meta_|^meta_|_meta$|instagram|whatsapp|messenger/, 'meta'],
  [PHONE_TOOL_RE, 'twilio'],
  [VOICE_TOOL_RE, 'vapi'],
  [IMSG_TOOL_RE, 'sendblue'],
  [CALENDAR_TOOL_RE, 'outlook_calendar'],
  [/_analytics_|^analytics_(realtime|report|data_retention)$|analytics_compatibility|analytics_stream/, 'google_analytics'],
  [/mixpanel/, 'mixpanel'],
  [/tag_manager/, 'google_tag_manager'],
  [/search_console/, 'google_search_console'],
  [/bing_webmaster/, 'bing_webmaster'],
  [/posthog/, 'posthog'],
  [/amplitude/, 'amplitude'],
  [/stripe/, 'stripe'],
  [/hubspot/, 'hubspot'],
  [/highlevel/, 'highlevel'],
  [/salesforce/, 'salesforce'],
  [/intercom/, 'intercom'],
  [/vercel/, 'vercel'],
  [/notion/, 'notion'],
  [/asana/, 'asana'],
  [/canva/, 'canva'],
  [/klaviyo/, 'klaviyo'],
  [/mailchimp/, 'mailchimp'],
  [/woocommerce/, 'woocommerce'],
  [/paddle/, 'paddle'],
  [/chargebee/, 'chargebee'],
  [/revenuecat/, 'revenuecat'],
  [/^kit_report$|_kit_(subscribers?|audience|broadcasts?|tag)$/, 'kit'],
  [/heygen/, 'heygen'],
  [/(^|_)wati(_|$)/, 'wati'],
  [/youtube/, 'youtube'],
  [/google_business|business_location|^list_business_(categories|attributes)$|^business_google_updated$|^manage_business_(photos|action_links|verification|food_menus)$|^update_business_attributes$|^search_google_listings$/, 'google_business'],
  [/_drive_|^list_drive|^get_drive|^create_drive|^save_to_drive$|^export_swipefile_deck$|_doc$|^read_doc|^create_doc|^update_doc|^append_to_doc|sheet/, 'google_drive'],
  [/onedrive/, 'microsoft_onedrive'],
  [/bluesky/, 'bluesky'],
  [/telegram/, 'telegram'],
  [/^line_|_line_(message|inbox|broadcast)\b/, 'line'],
  [/wechat/, 'wechat'],
  [/wordpress/, 'wordpress'],
  [/webflow/, 'webflow'],
  [/wix/, 'wix'],
  [/devto|blog_syndication/, 'devto'],
  [/hashnode/, 'hashnode'],
  [/^(post_to_shopify_blog|update_shopify_article|delete_shopify_article|list_shopify_articles|get_shopify_article|list_shopify_blogs|manage_shopify_blog)$/, 'shopify_blog'],
  [/discord/, 'discord'],
  [/slack/, 'slack'],
  [/whop/, 'whop'],
  [/^(post_to_tiktok|tiktok_post_status|tiktok_creator_info|tiktok_account|list_tiktok_videos)$/, 'tiktok'],
  [/tiktok/, 'tiktok_ads'],
  [/^post_to_x$|^delete_x_post$|^edit_x_post$|^post_x_article$|^send_x_dm$|^list_x_dms$|^search_x$|^list_x_blocks$|^hide_x_reply$|^repost_on_x$|^bookmark_x_post$|^follow_x_account$|^repost_on_x$|^bookmark_x_post$|^follow_x_account$|_x_broadcast|_x_stream_source|_x_chat|^x_chat_settings$|^x_(mentions|post|account|trends|user|search_counts|follows)/, 'x'],
  [/pinterest/, 'pinterest'],
  [/reddit/, 'reddit'],
  [/snapchat/, 'snapchat'],
];

export const UNOFFERED_PROVIDERS = new Set(['reddit', 'snapchat']);
export const ACCOUNT_PROVIDERS = Object.freeze(['shopify_blog']);
export function toolUnoffered(name) { const p = toolProvider(name); return !!p && UNOFFERED_PROVIDERS.has(p); }

export const MULTI_ACCOUNT_CHANNELS = Object.freeze(new Set(['tiktok', 'x', 'youtube', 'threads', 'bluesky', 'telegram', 'pinterest', 'instagram', 'gmail', 'outlook', 'smtp', 'google_calendar', 'outlook_calendar', 'whatsapp']));
const SINGLE_GRANT_TOOLS = new Set(['pinterest_targeting_analytics', 'pinterest_audience_insights']);
export function accountScopedTool(name) {
  const p = String(toolProvider(name) || '');
  if (!MULTI_ACCOUNT_CHANNELS.has(p) || p === 'whatsapp') return false;
  return !SINGLE_GRANT_TOOLS.has(String(name));
}
export const accountChannelOf = (name) => (accountScopedTool(name) ? String(toolProvider(name)) : null);
export const ACCOUNT_ARG_TEXT = '@handle or id from list_connector_accounts; needed when several are connected';
const _providerOf = new Map();
const PROVIDER_MEMO_NAME_MAX = 128;
export const toolProviderStats = { scans: 0 };
export function toolProvider(name) {
  const n = String(name || '');
  if (!n) return null;
  const hit = _providerOf.get(n);
  if (hit !== undefined) return hit;
  let out = null;
  if (!NEVER_GATE.has(n)) {
    toolProviderStats.scans++;
    for (const [re, provider] of TOOL_PROVIDER_RULES) if (re.test(n)) { out = provider; break; }
  }
  if (n.length > PROVIDER_MEMO_NAME_MAX) return out;
  if (_providerOf.size >= 20_000) _providerOf.clear();
  _providerOf.set(n, out);
  return out;
}
export const INSTAGRAM_LOGIN_TOOLS = new Set([
  'post_to_meta', 'list_meta_posts', 'list_instagram_media', 'list_meta_stories', 'get_meta_story', 'instagram_story_insights', 'instagram_insights', 'meta_post_insights',
  'list_meta_comments', 'reply_to_meta_comment', 'moderate_meta_comment', 'like_instagram', 'set_instagram_comments',
  'list_meta_conversations', 'read_meta_conversation', 'reply_to_meta_message',
  'meta_messenger_profile', 'instagram_mentions',
  'list_instagram_collab_invites', 'list_instagram_collab_media', 'respond_instagram_collab_invite', 'search_instagram_audio',
  'instagram_follow_status', 'instagram_publishing_limit', 'instagram_posting_hold',
  'list_instagram_dm_automations', 'save_instagram_dm_automation', 'test_instagram_dm_automation', 'delete_instagram_dm_automation',
]);
export const isWhatsAppTool = (name) => /whatsapp/.test(String(name || ''));
export const TIKTOK_ACCOUNT_GRANT_TOOLS = new Set([
  'comment_on_tiktok_video', 'list_tiktok_comments', 'list_tiktok_comment_replies', 'reply_to_tiktok_comment', 'moderate_tiktok_comment', 'upload_tiktok_comment_image',
  'list_tiktok_mentions', 'get_tiktok_mention', 'list_tiktok_mention_comments', 'tiktok_mention_top_terms',
  'list_tiktok_brand_hashtags', 'list_tiktok_brand_hashtag_posts', 'manage_tiktok_brand_hashtags', 'tiktok_hashtag_suggestions',
  'get_tiktok_post_ad_authorization', 'set_tiktok_post_ad_authorization', 'extend_tiktok_post_ad_authorization', 'delete_tiktok_post_ad_authorization',
  'tiktok_account_insights', 'tiktok_account_status', 'tiktok_video_insights', 'tiktok_category_benchmark', 'tiktok_spark_recommendations', 'tiktok_trends',
  'search_tiktok_locations',
]);
export const metaAlternativeNote = (name) => INSTAGRAM_LOGIN_TOOLS.has(String(name || ''))
  ? ' For an Instagram account with no Facebook Page, the "instagram" connection alone is enough for this tool; "meta" covers an Instagram account linked to a Page (and ads). One account never needs both.'
  : isWhatsAppTool(name)
    ? ' A WhatsApp Business Account the business already manages is ticked on the "meta" connection\'s assets step; the "whatsapp" connection sets up a number the business does not have yet. Either one is enough for this tool.'
    : TIKTOK_ACCOUNT_GRANT_TOOLS.has(String(name || ''))
      ? ' A creator with no TikTok ad account can use the "tiktok" connection instead; either one, plus authorizing the TikTok account on its card, is enough for this tool.'
      : CONVERSION_HUB_TOOL_RE.test(String(name || ''))
        ? ` It is not Meta-only: any ONE ad platform that takes conversions is enough ("meta" or ${CONVERSION_HUB_ALSO.map((x) => `"${x}"`).join(', ')}).`
        : CAMPAIGN_PROFIT_TOOL_RE.test(String(name || ''))
          ? ` It is not Meta-only: any ONE ad platform whose spend it reads is enough ("meta" or ${CAMPAIGN_PROFIT_ALSO.map((x) => `"${x}"`).join(', ')}).`
          : '';
export const SHOPIFY_STORE_TOOL_RE = /shopify/;
export const SHOPIFY_CONNECT_TOOLS = Object.freeze(['connect_shopify_store', 'list_shopify_stores']);
export const toolNeedsShopifyStore = (name) => SHOPIFY_STORE_TOOL_RE.test(String(name || '')) && !SHOPIFY_CONNECT_TOOLS.includes(String(name || ''));
export function toolHeldForNoShopifyStore(name, conn) { return !!(conn && conn.shopifyStore === false && toolNeedsShopifyStore(name)); }
export const SHOPIFY_STORE_NOTE = 'works with a Shopify store, and no store is connected to this brand. connect_shopify_store hands over the one Shopify link that connects one (or Connectors \u25b8 Shopify in the app); a store that installed Hermoso from the Shopify App Store opens Hermoso from its Shopify admin (Apps \u2192 Hermoso).';
export const WHOP_DARK_TOOLS = Object.freeze(['post_to_whop', 'list_whop_destinations', 'list_whop_products', 'edit_whop_post', 'delete_whop_post', 'get_whop_post']);
export const CANVA_DARK_TOOLS = Object.freeze(['save_to_canva', 'list_canva_designs', 'export_canva_design', 'list_canva_brand_templates', 'autofill_canva_template', 'list_canva_folder', 'create_canva_folder']);
export const AMAZON_ADS_DARK_TOOLS = Object.freeze(['list_amazon_ads_profiles', 'list_amazon_ads_campaigns', 'create_amazon_ads_campaign', 'create_amazon_ads_ad_group', 'add_amazon_ads_keywords', 'create_amazon_ads_product_ads', 'set_amazon_ads_status', 'set_amazon_ads_budget', 'update_amazon_ads_object', 'delete_amazon_ads_object', 'amazon_ads_report', 'add_amazon_ads_targets', 'create_amazon_ads_portfolio', 'amazon_ads_recommendations', 'check_amazon_ads_product_eligibility']);
export const EMAIL_DARK_TOOLS = Object.freeze(['list_email_mailboxes', 'send_email', 'add_email_leads', 'list_email_leads', 'update_email_lead', 'remove_email_leads', 'save_email_sequence', 'list_email_sequences', 'enroll_email_leads', 'set_email_sequence_status', 'stop_email_lead', 'delete_email_sequence', 'list_email_replies', 'get_email_conversation', 'run_email_sequences', 'set_email_mailbox', 'detect_mailbox_settings', 'set_email_sender', 'manage_email_suppressions', 'list_email_drafts', 'review_email_drafts', 'save_email_attachment', 'label_email_reply', 'email_pipeline', 'draft_email_reply', 'list_reply_drafts', 'review_reply_draft', 'find_lead_facts', 'verify_emails', 'verify_email', 'test_inbox_placement', 'sync_email_replies_to_hubspot', 'set_email_reply_settings', 'list_email_folders', 'manage_email_folder', 'search_email', 'get_email_thread', 'update_email', 'save_email_draft', 'send_email_draft', 'reply_to_email', 'forward_email', 'manage_scheduled_emails', 'manage_email_signatures', 'manage_email_send_as', 'search_address_book']);
export const WECHAT_DARK_TOOLS = Object.freeze(['read_wechat_inbox', 'send_wechat_message', 'wechat_account']);
export const ASANA_DARK_TOOLS = Object.freeze(['list_asana_projects', 'list_asana_tasks', 'create_asana_tasks', 'update_asana_task', 'comment_on_asana_task']);
export const PADDLE_DARK_TOOLS = Object.freeze(['paddle_report', 'list_paddle_transactions', 'list_paddle_subscriptions']);
export const CHARGEBEE_DARK_TOOLS = Object.freeze(['chargebee_report', 'list_chargebee_transactions', 'list_chargebee_subscriptions']);
export const REVENUECAT_DARK_TOOLS = Object.freeze(['revenuecat_report', 'revenuecat_chart', 'list_revenuecat_customers', 'list_revenuecat_catalog']);
export const KIT_DARK_TOOLS = Object.freeze(['kit_report', 'list_kit_subscribers', 'list_kit_audience', 'list_kit_broadcasts', 'upsert_kit_subscriber', 'tag_kit_subscriber', 'create_kit_tag', 'unsubscribe_kit_subscriber', 'save_kit_broadcast', 'delete_kit_broadcast']);
export const HEYGEN_DARK_TOOLS = Object.freeze(['list_heygen', 'heygen_video']);
export const WATI_DARK_TOOLS = Object.freeze(['wati_account', 'list_wati_contacts', 'save_wati_contact', 'list_wati_templates', 'send_wati_template', 'send_wati_message', 'list_wati_conversations', 'read_wati_conversation', 'manage_wati_conversation']);
export const PHONE_PLATFORM_DARK_TOOLS = Object.freeze(['phone_service_status', 'activate_phone_service', 'deactivate_phone_service']);
export const DM_FLOWS_DARK_TOOLS = Object.freeze(['list_dm_flows', 'save_dm_flow', 'test_dm_flow', 'delete_dm_flow', 'manage_contact_segments']);
export const FOOTAGE_TWIN_DARK_TOOLS = Object.freeze(['make_twin', 'twin_say']);
export const GEN_HELD_DARK_TOOLS = Object.freeze({ fps_boost: Object.freeze(['boost_fps']), dialogue_scene: Object.freeze(['make_dialogue_scene']) });
export const CALENDAR_DARK_TOOLS = Object.freeze(['list_calendars', 'list_calendar_events', 'get_calendar_event', 'create_calendar_event', 'update_calendar_event', 'delete_calendar_event', 'respond_to_calendar_event', 'calendar_free_busy', 'find_meeting_slots']);
export const FLAGGED_OFF_TOOLS = new Set(['reangle_video', 'hide_faces', ...WHOP_DARK_TOOLS, ...CANVA_DARK_TOOLS, ...AMAZON_ADS_DARK_TOOLS, ...EMAIL_DARK_TOOLS, ...WECHAT_DARK_TOOLS, ...ASANA_DARK_TOOLS, ...PADDLE_DARK_TOOLS, ...CHARGEBEE_DARK_TOOLS, ...REVENUECAT_DARK_TOOLS, ...KIT_DARK_TOOLS, ...HEYGEN_DARK_TOOLS, ...WATI_DARK_TOOLS, ...CALENDAR_DARK_TOOLS, ...PHONE_PLATFORM_DARK_TOOLS, ...DM_FLOWS_DARK_TOOLS, ...FOOTAGE_TWIN_DARK_TOOLS, ...GEN_HELD_DARK_TOOLS.fps_boost, ...GEN_HELD_DARK_TOOLS.dialogue_scene]);
export const DARK_TOOL_GATE = Object.freeze(Object.fromEntries([...WHOP_DARK_TOOLS.map((n) => [n, 'whop']), ...CANVA_DARK_TOOLS.map((n) => [n, 'canva']), ...AMAZON_ADS_DARK_TOOLS.map((n) => [n, 'amazon_ads']),
  ...EMAIL_DARK_TOOLS.map((n) => [n, 'mail']), ...WECHAT_DARK_TOOLS.map((n) => [n, 'wechat']), ...ASANA_DARK_TOOLS.map((n) => [n, 'asana']), ...PADDLE_DARK_TOOLS.map((n) => [n, 'paddle']), ...CHARGEBEE_DARK_TOOLS.map((n) => [n, 'chargebee']), ...REVENUECAT_DARK_TOOLS.map((n) => [n, 'revenuecat']), ...KIT_DARK_TOOLS.map((n) => [n, 'kit']), ...HEYGEN_DARK_TOOLS.map((n) => [n, 'heygen']), ...WATI_DARK_TOOLS.map((n) => [n, 'wati']), ...CALENDAR_DARK_TOOLS.map((n) => [n, 'calendar']), ...PHONE_PLATFORM_DARK_TOOLS.map((n) => [n, 'phone_platform']), ...DM_FLOWS_DARK_TOOLS.map((n) => [n, 'dm_flows']), ['hide_faces', 'hide_faces'],
  ...FOOTAGE_TWIN_DARK_TOOLS.map((n) => [n, 'footage_twin']), ...GEN_HELD_DARK_TOOLS.fps_boost.map((n) => [n, 'fps_boost']), ...GEN_HELD_DARK_TOOLS.dialogue_scene.map((n) => [n, 'dialogue_scene']), ['reangle_video', 'reangle']]));
export function darkToolsUnder(flags) {
  const f = flags && typeof flags === 'object' ? flags : {};
  return new Set([...FLAGGED_OFF_TOOLS].filter((n) => !(DARK_TOOL_GATE[n] && (f[DARK_TOOL_GATE[n]] === true || f[n] === true))));
}
export function connForSurface(conn, s) {
  if (!conn || !s || !(s.widgetHost || s.app || s.directory || s.curated || s.partner)) return conn;
  return { ...conn, flagsOn: conn.flagsOnAll instanceof Set ? conn.flagsOnAll : new Set() };
}
export function toolFlaggedOff(name, conn) { const n = String(name || ''); return FLAGGED_OFF_TOOLS.has(n) && !(conn && conn.flagsOn instanceof Set && conn.flagsOn.has(n)); }
export function toolWithheldByServer(name, conn) { return toolFlaggedOff(name, conn) || !!(conn && ((conn.withheld instanceof Set && conn.withheld.has(String(name || ''))) || toolHeldForNoShopifyStore(name, conn))); }
export function toolHeldBackByConnectors(name, conn) {
  if (toolWithheldByServer(name, conn)) return true;
  if (!conn || !conn.readOk) return false;
  const p = toolProvider(name);
  if (p === null) return false;
  const on = conn.connected instanceof Set ? conn.connected : new Set(conn.connected || []);
  if (p === 'meta' && on.has('instagram') && INSTAGRAM_LOGIN_TOOLS.has(name)) return false;
  if (p === 'meta' && on.has('whatsapp') && isWhatsAppTool(name)) return false;
  if (p === 'tiktok_ads' && on.has('tiktok') && TIKTOK_ACCOUNT_GRANT_TOOLS.has(name)) return false;
  if (p === 'devto' && /blog_syndication/.test(name) && (on.has('hashnode') || on.has('linkedin'))) return false;
  if (p === 'twilio' && PHONE_TOOL_ALSO.some((x) => on.has(x))) return false;
  if (p === 'twilio' && name === 'list_calls' && UNIFIED_CALLS_ALSO.some((x) => on.has(x))) return false;
  if (p === 'vapi' && VOICE_TOOL_ALSO.some((x) => on.has(x))) return false;
  if (p === 'sendblue' && IMSG_TOOL_ALSO.some((x) => on.has(x))) return false;
  if (p === 'outlook_calendar' && CALENDAR_TOOL_ALSO.some((x) => on.has(x))) return false;
  if (p === 'meta' && CONVERSION_HUB_TOOL_RE.test(name) && CONVERSION_HUB_ALSO.some((x) => on.has(x))) return false;
  if (p === 'meta' && CAMPAIGN_PROFIT_TOOL_RE.test(name) && CAMPAIGN_PROFIT_ALSO.some((x) => on.has(x))) return false;
  if (p === 'meta' && AD_CHANGE_TOOL_RE.test(name) && AD_CHANGE_ALSO.some((x) => on.has(x))) return false;
  if (p === 'meta' && AUTOMATION_TOOL_RE.test(name) && AD_CHANGE_ALSO.some((x) => on.has(x))) return false;
  if (p === 'meta' && ADS_OPS_TOOL_RE.test(name) && AD_CHANGE_ALSO.some((x) => on.has(x))) return false;
  return !on.has(p);
}
