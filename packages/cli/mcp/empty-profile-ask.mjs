const ASKS = new Set(['plan_ad', 'plan_week', 'plan_variations', 'render_ad', 'generate_image', 'generate_video', 'click_to_ad', 'clone_static', 'remix_static', 'clone_video',
  'make_template_ad', 'make_static_ads', 'make_series', 'make_short', 'make_explainer', 'make_thumbnail', 'make_motion_film', 'product_sizzle', 'write_hooks_and_headlines', 'write_video_ad_script']);
export const isPublishingTool = (tool) => /^(post_to_[a-z_]+|schedule_posts?)$/.test(String(tool || ''));
export const asksOnEmptyProfile = (tool) => ASKS.has(String(tool || '')) && !isPublishingTool(tool);
export function skipsEmptyProfileAsk(args) {
  const a = args && typeof args === 'object' ? args : {};
  return !!(a.brand || a.raw === true || a.useBrand === false || a.get_cost === true || a.dryRun === true || a.quoteOnly === true || a.decline === true);
}
const TTL = 12 * 3600e3, MAX = 5000, seen = new Map();
export function chatOf({ extra = null, store = null, remote = false } = {}) {
  if (store?.surface === 'v1') return '';
  const id = extra?._meta?.['openai/session'] || extra?.sessionId || '';
  return `${store?.token || (remote ? 'anon' : 'local')}|${String(id).slice(0, 200)}`;
}
export function settledIn(chat, now = Date.now()) { const at = seen.get(chat); return at != null && now - at < TTL; }
export function settle(chat, now = Date.now()) { if (!chat) return; seen.delete(chat); seen.set(chat, now); if (seen.size > MAX) seen.delete(seen.keys().next().value); }
export function emptyProfileQuestion({ here = '', names = [] } = {}) {
  const list = names.slice(0, 5).map((n) => `"${n}"`), best = list[0], more = list.slice(1);
  return `Nothing was made and nothing was charged. Ask the user first: "You're on ${here}, which has no details yet. Use ${names[0]} instead, or set this one up?"${more.length ? ` (Their other profiles with details: ${more.join(', ')}.)` : ''} `
    + `If ${names[0]}: use_brand ${best}, then this call again. If they want to set up ${here}: draft_brand with its website, a description or a social handle. `
    + `If they want to carry on without brand details: send this same call again and it runs. This is asked once in this chat.`;
}
