import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DIRECTORY_CURATED, DIRECTORY_CURATED_DEFS, SUITE_SET_ID } from './directory-curated.mjs';

export const CONFIRM_ARG = 'confirmationCode';
export const CONFIRM_TTL_MS = 10 * 60 * 1000;
export const CONFIRM_ELICIT_MS = Math.max(5000, Number(process.env.DIRECTORY_ELICIT_MS) || 4 * 60 * 1000);

export const CONFIRM_GATED = Object.freeze({
  'directory-scheduler': Object.freeze(['post_to_meta', 'post_to_x', 'post_to_linkedin', 'post_to_bluesky', 'post_to_pinterest', 'post_to_telegram', 'post_to_tiktok', 'post_to_youtube', 'schedule_post', 'reschedule_post', 'retry_scheduled', 'cancel_scheduled', 'reply_to_inbox_item']),
  'directory-scheduler-plugin': Object.freeze(['post_to_meta', 'post_to_x', 'post_to_linkedin', 'post_to_bluesky', 'post_to_pinterest', 'post_to_telegram', 'post_to_tiktok', 'post_to_youtube', 'schedule_post', 'reschedule_post', 'retry_scheduled', 'cancel_scheduled']),
  'directory-creators': Object.freeze(['update_creator_campaign', 'creator_campaign_link', 'bulk_invite_creators', 'email_campaign_creator', 'review_campaign_creator', 'review_campaign_post']),
  'directory-launch': Object.freeze(['publish_page', 'update_page', 'rollback_page', 'unpublish_page', 'connect_domain', 'disconnect_domain', 'set_dns_record', 'delete_dns_record', 'set_email_forwarding', 'set_site_payments_mode', 'start_payments_onboarding', 'set_site_spend_cap']),
  'directory-ads-manager': Object.freeze(['create_meta_campaign', 'create_meta_adset', 'create_meta_ad', 'update_meta_object', 'set_meta_campaign_status', 'delete_meta_object', 'create_google_ads_campaign', 'create_google_ads_ad_group', 'create_google_ads_ad', 'add_google_ads_keywords', 'set_google_ads_budget', 'set_google_ads_status', 'delete_google_ads_object', 'create_tiktok_ads_campaign', 'create_tiktok_ads_ad_group', 'create_tiktok_ads_ad', 'set_tiktok_ads_status', 'set_tiktok_ads_budget', 'delete_tiktok_ads_object']),
  'directory-seo': Object.freeze(DIRECTORY_CURATED['directory-seo'].filter((n) => { const r = DIRECTORY_CURATED_DEFS[n]; return !!r && !r.ro && !r.add; })),
  'directory-email': Object.freeze(DIRECTORY_CURATED['directory-email'].filter((n) => { const r = DIRECTORY_CURATED_DEFS[n]; return !!r && !r.ro && !r.add; })),
  [SUITE_SET_ID]: Object.freeze(DIRECTORY_CURATED[SUITE_SET_ID].filter((n) => { const r = DIRECTORY_CURATED_DEFS[n]; return !!r && !r.ro; })),
});
export const isConfirmGated = (tok, name) => !!(tok && Object.prototype.hasOwnProperty.call(CONFIRM_GATED, tok) && CONFIRM_GATED[tok].includes(name));

export const CONFIRM_DESC = Object.freeze({
  'directory-scheduler': 'Two steps: the first call only returns a preview of the exact post, media, destination accounts and timing, with a single-use confirmationCode; it runs when repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
  'directory-scheduler-plugin': 'Two steps: the first call only returns a preview of the exact post, media, destination accounts and timing, with a single-use confirmationCode; it runs when repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
  'directory-creators': 'Two steps: the first call changes nothing and returns a preview of exactly what will change, with a single-use confirmationCode; it runs when confirmed, by a second call with that code or by the user\'s yes in a confirmation form.',
  'directory-launch': 'Two steps: the first call only returns a preview of exactly what will change, with a single-use confirmationCode; it runs when repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
  'directory-ads-manager': 'Two steps: the first call only returns a preview of exactly what will change, with a single-use confirmationCode; it runs when repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
  'directory-seo': 'Two steps: the first call only returns a preview of exactly what will change, with a single-use confirmationCode; it runs when repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
  'directory-email': 'Two steps: the first call changes nothing and returns a preview of exactly what will happen, with a single-use confirmationCode; it runs when confirmed, by a second call with that code or by the user\'s yes in a confirmation form.',
  [SUITE_SET_ID]: 'Two steps: the first call only returns a preview of exactly what will happen, with a single-use confirmationCode; it runs when repeated with that code after the user approves, or on the user\'s yes in a confirmation form.',
});
export const CONFIRM_PARAM_DESC = 'The single-use code from this tool\'s preview of the same arguments, given after the user approves that preview. Absent, the call only returns the preview. Expires after 10 minutes; any change to the arguments needs a new preview.';

export const confirmPassThrough = (name, args) => !!args && ((args.dryRun === true && (name === 'schedule_post' || name === 'post_to_x' || name === 'set_ai_search_watch' || /^create_google_ads_(campaign|ad_group|ad)$|^add_google_ads_keywords$/.test(name))) || (args.draft === true && name === 'schedule_post')
  || (name === 'write_and_publish_seo_post' && (args.action === undefined || args.action === 'draft' || args.action === 'revise'))
  || (name === 'list_email_replies' && args.refresh !== true));

const KEY = randomBytes(32);
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PENDING = new Map();
const SPENT = new Map();
const PENDING_MAX = 20000;

export function canonicalJson(v) {
  const c = (x) => {
    if (x === undefined || typeof x === 'function' || typeof x === 'symbol') return undefined;
    if (x === null || typeof x !== 'object') return typeof x === 'number' && !Number.isFinite(x) ? null : x;
    if (Array.isArray(x)) return x.map((y) => { const z = c(y); return z === undefined ? null : z; });
    const o = {};
    for (const k of Object.keys(x).sort()) { const z = c(x[k]); if (z !== undefined) o[k] = z; }
    return o;
  };
  return JSON.stringify(c(v) ?? null);
}
export function payloadMac(tool, owner, args, bind = '') {
  const a = {}; if (args && typeof args === 'object') for (const k of Object.keys(args)) if (k !== CONFIRM_ARG) a[k] = args[k];
  return createHmac('sha256', KEY).update(String(tool)).update('\0').update(String(owner)).update('\0').update(String(bind)).update('\0').update(canonicalJson(a)).digest();
}
export const normalizeCode = (c) => String(c == null ? '' : c).toUpperCase().replace(/[^A-Z0-9]/g, '');
function sweep(now) {
  for (const [k, e] of PENDING) if (e.exp <= now) PENDING.delete(k);
  for (const [k, exp] of SPENT) if (exp <= now) SPENT.delete(k);
  while (PENDING.size > PENDING_MAX) PENDING.delete(PENDING.keys().next().value);
}
export function issueCode({ tool, owner, mac, destKey = '', now = Date.now() }) {
  sweep(now);
  let code = '';
  do { code = ''; for (let i = 0; i < 6; i++) code += ALPHABET[randomInt(ALPHABET.length)]; } while (PENDING.has(code) || SPENT.has(code));
  const exp = now + CONFIRM_TTL_MS;
  PENDING.set(code, { mac, tool, owner, destKey, exp });
  return { code, expiresAt: new Date(exp).toISOString() };
}
export function redeemCode({ code, tool, owner, mac, destKey = '', now = Date.now() }) {
  const k = normalizeCode(code);
  const e = PENDING.get(k);
  if (!e) return { ok: false, reason: SPENT.has(k) && SPENT.get(k) > now ? 'used' : 'unknown' };
  if (e.owner !== owner) return { ok: false, reason: 'unknown' };
  PENDING.delete(k); SPENT.set(k, e.exp);
  if (e.exp <= now) return { ok: false, reason: 'expired' };
  if (e.tool !== tool) return { ok: false, reason: 'tool' };
  if (!(Buffer.isBuffer(mac) && mac.length === e.mac.length && timingSafeEqual(mac, e.mac))) return { ok: false, reason: 'payload' };
  if (String(destKey) !== String(e.destKey)) return { ok: false, reason: 'destination' };
  return { ok: true };
}
export function spendCode(code, now = Date.now()) {
  const k = normalizeCode(code);
  const e = PENDING.get(k);
  if (!e) return false;
  PENDING.delete(k); SPENT.set(k, Math.max(e.exp, now));
  return true;
}
export const _confirmStateForTests = Object.freeze({ clear() { PENDING.clear(); SPENT.clear(); }, size: () => PENDING.size });
const REFUSED = {
  unknown: 'is not a code this connection issued (or it was issued to another account)',
  used: 'was already used',
  expired: 'has expired',
  tool: 'was issued for a different action',
  payload: 'was issued for different content: the arguments changed after the preview',
  destination: 'was issued for different destination accounts: what the connection posts to changed after the preview',
};

const CH_LABEL = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X', pinterest: 'Pinterest', google_business: 'Google Business Profile', bluesky: 'Bluesky', telegram: 'Telegram', wordpress: 'WordPress', discord: 'Discord', slack: 'Slack', whop: 'Whop', shopify_blog: 'Shopify blog', webflow: 'Webflow', wix: 'Wix' };
const POST_TOOL_CHANNEL = { post_to_x: 'x', post_to_linkedin: 'linkedin', post_to_bluesky: 'bluesky', post_to_pinterest: 'pinterest', post_to_telegram: 'telegram', post_to_tiktok: 'tiktok', post_to_youtube: 'youtube' };
const MULTI = new Set(['tiktok', 'x', 'youtube', 'threads', 'bluesky', 'telegram', 'pinterest', 'instagram']);
const TEXT_KEYS = ['title', 'photoTitle', 'message', 'text', 'description', 'captions', 'thread', 'threadsChain', 'threadsLongText', 'firstComment', 'linkTitle', 'linkDescription', 'linkName', 'videoTitle', 'videoDescription', 'documentTitle', 'excerpt', 'seoTitle', 'seoDescription', 'name', 'brief', 'reason', 'comment', 'displayName'];
const MEDIA_KEYS = ['imageUrl', 'imageUrls', 'videoUrl', 'mediaUrl', 'mediaUrls', 'documentUrl', 'thumbnailUrl', 'videoThumbnailUrl', 'coverUrl', 'coverImageUrl', 'captionsSrt', 'linkThumbnailUrl', 'linkPicture', 'media', 'attachments', 'link', 'linkUrl', 'linkAttachment', 'callToActionLink'];
const DEST_KEYS = ['target', 'account', 'accounts', 'accountGroup', 'pageId', 'boardId', 'boardSectionId', 'chatId', 'linkedinOrganizationId', 'locationId', 'channels', 'brand', 'brands', 'id', 'campaignId', 'participantId', 'submissionId', 'targetCampaignId'];
const WHEN_KEYS = ['at', 'atByChannel', 'timezone', 'useQueue', 'scheduleAt', 'publishAt'];
const ACTION_KEYS = ['action', 'status', 'kind', 'privacy', 'destination', 'visibility'];
const EMAIL_WORD_TOOLS = new Set(['send_email', 'review_reply_draft', 'review_email_drafts']);
const EMAIL_WORD_KEYS = ['subject', 'body', 'html'];
const quote = (s) => `"""\n${String(s)}\n"""`;
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
const sizeOf = (v) => (typeof v === 'string' ? `${v.length} characters` : 'empty');
const showArg = (k, v) => {
  if (k === 'html' && typeof v === 'string') return `index.html, ${sizeOf(v)}`;
  if ((k === 'files') && Array.isArray(v)) return `${v.length} file${v.length === 1 ? '' : 's'}:\n${v.map((f) => `    ${f && f.path}${f && f.url ? ' <- ' + f.url : ', ' + sizeOf(f && f.content)}${f && f.encoding ? ' (' + f.encoding + ')' : ''}`).join('\n')}`;
  return show(v);
};

async function safe(fn, ms = 8000) {
  try { return await Promise.race([Promise.resolve().then(fn), new Promise((_, rej) => { const t = setTimeout(() => rej(new Error('timed out')), ms); if (t && typeof t.unref === 'function') t.unref(); })]); }
  catch (e) { return { __err: String((e && e.message) || e).slice(0, 160) }; }
}
function readers(apiGet) {
  const memo = new Map();
  const get = (p, q) => { const k = p + JSON.stringify(q || {}); if (!memo.has(k)) memo.set(k, safe(() => apiGet(p, q))); return memo.get(k); };
  return {
    accounts: (p) => get(`/api/connectors/${p}/accounts`),
    pages: () => get('/api/meta/pages'),
    linkedin: () => get('/api/linkedin/identities'),
    boards: () => get('/api/pinterest/boards'),
    locations: () => get('/api/google-business/locations'),
    schedule: (brand) => get('/api/schedule', brand ? { brandId: brand } : undefined),
  };
}
const handleOf = (s) => String(s || '').trim().replace(/^@/, '').toLowerCase();
function pickAccount(d, want, label) {
  if (d && d.__err) return { name: `${label} account (could not be read just now: ${d.__err})`, id: '?' };
  const rows = Array.isArray(d && d.accounts) ? d.accounts : [];
  const nm = (a) => (a.handle ? '@' + a.handle : a.label || String(a.id));
  if (want) {
    const w = handleOf(want);
    const hit = rows.find((a) => String(a.id) === String(want) || handleOf(a.handle) === w);
    return hit ? { name: `${label} ${nm(hit)}`, id: String(hit.id) } : { name: `${label} account "${want}" (not among this brand's connected ${label} accounts, so the call will be refused)`, id: 'missing:' + want };
  }
  if (rows.length === 1) return { name: `${label} ${nm(rows[0])}`, id: String(rows[0].id) };
  if (!rows.length) return { name: `${label}: no account connected to this brand (the call will be refused)`, id: 'none' };
  return { name: `${label}: ${rows.length} accounts connected (${rows.map(nm).join(', ')}) and none named, so the call will be refused until one is chosen`, id: 'ambiguous' };
}
async function resolveChannel(R, ch, a, accountsMap) {
  const label = CH_LABEL[ch] || ch;
  const want = (accountsMap && accountsMap[ch] !== undefined) ? accountsMap[ch] : (a.account || '');
  if (ch === 'facebook' || (ch === 'instagram' && !want)) {
    const d = await R.pages();
    if (d && d.__err) return { channel: ch, name: `${label} (the Page could not be read just now: ${d.__err})`, id: '?' };
    const pages = Array.isArray(d && d.pages) ? d.pages : [];
    let pg = a.pageId ? pages.find((p) => String(p.id) === String(a.pageId)) : pages.length === 1 ? pages[0] : null;
    if (ch === 'facebook') {
      if (pg) return { channel: ch, name: `Facebook Page "${pg.name}" (id ${pg.id})`, id: String(pg.id) };
      if (a.pageId) return { channel: ch, name: `Facebook Page ${a.pageId} (not shared with this brand, so the call will be refused)`, id: 'missing:' + a.pageId };
      return { channel: ch, name: pages.length ? `Facebook: ${pages.length} Pages shared (${pages.map((p) => p.name).join(', ')}) and none named, so the call will be refused until one is chosen` : 'Facebook: no Page shared with this brand (the call will be refused)', id: pages.length ? 'ambiguous' : 'none' };
    }
    if (pg && pg.instagram) return { channel: ch, name: `Instagram @${pg.instagram.username} (linked to the Page "${pg.name}")`, id: String(pg.instagram.id || pg.instagram.username) };
  }
  if (ch === 'linkedin') {
    const d = await R.linkedin();
    if (d && d.__err) return { channel: ch, name: `LinkedIn (could not be read just now: ${d.__err})`, id: '?' };
    if (a.linkedinOrganizationId) {
      const pg = (Array.isArray(d && d.pages) ? d.pages : []).find((p) => String(p.id) === String(a.linkedinOrganizationId));
      return pg ? { channel: ch, name: `LinkedIn company Page "${pg.name}" (id ${pg.id})`, id: 'org:' + pg.id } : { channel: ch, name: `LinkedIn company Page ${a.linkedinOrganizationId} (not shared with this brand, so the call will be refused)`, id: 'missing:' + a.linkedinOrganizationId };
    }
    const m = d && d.member;
    return m ? { channel: ch, name: `the personal LinkedIn profile of ${m.name || 'the connected member'}`, id: 'member:' + m.id } : { channel: ch, name: 'LinkedIn: no personal profile connected (the call will be refused)', id: 'none' };
  }
  if (ch === 'google_business') {
    const d = await R.locations();
    const locs = Array.isArray(d && d.locations) ? d.locations.filter((l) => l.selected !== false) : [];
    const l = a.locationId ? locs.find((x) => String(x.id) === String(a.locationId)) : locs.length === 1 ? locs[0] : null;
    if (d && d.__err) return { channel: ch, name: `Google Business Profile (could not be read just now: ${d.__err})`, id: '?' };
    return l ? { channel: ch, name: `Google Business Profile listing "${l.title || l.id}"${l.address ? ` (${l.address})` : ''}`, id: String(l.id) } : { channel: ch, name: a.locationId ? `Google Business Profile listing ${a.locationId} (not shared with this brand, so the call will be refused)` : `Google Business Profile: ${locs.length} listings shared and none named`, id: a.locationId ? 'missing:' + a.locationId : 'ambiguous' };
  }
  if (MULTI.has(ch)) {
    const acc = pickAccount(await R.accounts(ch), Array.isArray(want) ? want.join(',') : want === 'all' ? '' : want, label);
    const out = { channel: ch, name: want === 'all' ? `${label}: every connected account` : acc.name, id: want === 'all' ? 'all' : acc.id };
    if (Array.isArray(want) && want.length > 1) { out.name = `${label} accounts ${want.join(', ')}`; out.id = want.map(String).sort().join(','); }
    if (ch === 'pinterest') {
      if (!a.boardId) { out.name += ', and no board named (Pinterest needs one, so the call will be refused)'; out.id += '|board:none'; }
      else { const b = await R.boards(); const row = (Array.isArray(b && b.boards) ? b.boards : Array.isArray(b && b.items) ? b.items : []).find((x) => String(x.id) === String(a.boardId)); out.name += `, board ${row ? `"${row.name}" (id ${a.boardId})` : a.boardId}`; out.id += '|board:' + a.boardId; }
    }
    if (ch === 'telegram') { out.name += a.chatId ? `, into the chat ${a.chatId}` : ', and no chat named (the call will be refused)'; out.id += '|chat:' + (a.chatId || 'none'); }
    return out;
  }
  return { channel: ch, name: `the ${label} ${/wordpress|webflow|wix|shopify_blog/.test(ch) ? 'site' : 'workspace'} connected to this brand${a.slackChannel ? `, channel ${a.slackChannel}` : a.discordChannel ? `, channel ${a.discordChannel}` : ''}`, id: ch + (a.slackChannel || a.discordChannel ? ':' + (a.slackChannel || a.discordChannel) : '') };
}
function findRow(d, id) {
  if (!d || d.__err) return null;
  for (const k of ['scheduled', 'history', 'drafts']) { const hit = (Array.isArray(d[k]) ? d[k] : []).find((r) => r && r.id === id); if (hit) return hit; }
  return null;
}
const ACTION_OF = {
  post_to_meta: (a) => (a.scheduleAt && (a.target || 'facebook') === 'facebook' ? `Schedule a Facebook Page post for ${a.scheduleAt} (Facebook publishes it then, publicly)` : `Publish ${a.story ? 'a 24-hour Story' : 'a post'} to ${CH_LABEL[a.target || 'facebook']} now, publicly`),
  post_to_x: (a) => `Publish ${Array.isArray(a.thread) && a.thread.length ? `a ${a.thread.length}-part thread` : a.replyToId ? `a reply to post ${a.replyToId}` : 'a post'} to X now, publicly`,
  post_to_linkedin: () => 'Publish a post to a LinkedIn profile now, publicly',
  post_to_bluesky: () => 'Publish a post to Bluesky now, publicly',
  post_to_pinterest: () => 'Create a Pin now, on the public profile',
  post_to_telegram: () => 'Send a message to a Telegram chat now, as the brand\'s bot',
  post_to_tiktok: (a) => (a.destination === 'draft' ? 'Send a video or photo post to the TikTok inbox as a draft (it is not published until the user finishes it in TikTok)' : `Publish to TikTok now with privacy ${a.privacy || '(not chosen: the call will be refused)'}`),
  post_to_youtube: (a) => (a.publishAt ? `Upload a video to YouTube, private until ${a.publishAt}, then public` : `Upload a video to YouTube now, ${a.privacy || 'public'}`),
  schedule_post: (a) => (a.useQueue ? 'Schedule a post into the brand\'s next free posting slot; it goes live publicly then' : `Schedule a post for ${a.at || '(each channel\'s own time)'}${a.timezone ? ` (${a.timezone})` : ''}; it goes live publicly then`),
  reschedule_post: (a) => `Change the queued post ${a.id}`,
  cancel_scheduled: (a) => `Remove the queued post ${a.id}; it will not publish`,
  retry_scheduled: (a) => `Send the failed post ${a.id} again${a.at ? ` at ${a.at}` : ' now'}`,
  reply_to_inbox_item: (a) => `Reply as the brand to the inbox item ${a.id}`,
  publish_page: (a) => `Publish the site ${a.name} at https://${a.name}.hermoso.page${a.live === false ? ' as a preview only (the live site is unchanged)' : ', live and public'}`,
  update_page: (a) => (a.setLive ? `Make version ${a.setLive} of the site ${a.name} live` : `Change the site ${a.name}${a.live === false ? ' as a new preview version (the live site is unchanged)' : ' and make the new version live'}${a.abTest === false ? ', ending its A/B test' : a.abTest ? ', starting an A/B test' : ''}`),
  rollback_page: (a) => `Put the site ${a.name} back on ${a.version ? 'version ' + a.version : 'the version live before the current one'}`,
  unpublish_page: (a) => `Take the site ${a.name} offline${a.confirm === true ? '' : ' (without confirm:true the site only reports what it would take down)'}`,
  connect_domain: (a) => `Serve the site ${a.name} on ${a.hostname}`,
  disconnect_domain: (a) => `Stop ${a.hostname} serving the site ${a.name}; its hermoso.page address keeps working`,
  set_dns_record: (a) => `${a.id ? 'Change the DNS record ' + a.id : 'Add a ' + (a.type || '') + ' DNS record'} on ${a.domain}`,
  delete_dns_record: (a) => `Delete the DNS record ${a.id} on ${a.domain}`,
  set_email_forwarding: (a) => (a.remove ? `Stop forwarding mail for ${a.alias}@${a.domain}` : `Forward mail sent to ${a.alias}@${a.domain} to ${a.to}`),
  set_site_payments_mode: (a) => `Make the site ${a.name} take payments through ${a.mode === 'own' ? 'the owner\'s own Stripe account' : 'Hermoso Payments'}`,
  start_payments_onboarding: (a) => `Check this business against Stripe's restricted list (a small credit charge), create a Stripe seller account for it${a.country ? ` in ${String(a.country).toUpperCase()}` : ''} and return Stripe's setup link`,
  set_site_spend_cap: (a) => (a.monthlyCredits == null ? 'Remove the monthly hosting cap, so hosting is no longer stopped by one' : `Cap hosting at ${Number(a.monthlyCredits).toLocaleString('en-US')} credits a month for the whole account; when it is reached, every hosted site is paused until the cap is raised or removed, or the month turns`),
  set_ai_search_watch: (a) => (a.on === false ? "Stop the brand's weekly AI search check (its history is kept)" : `${a.on === true ? 'Turn on' : 'Change'} the brand's weekly AI search check${Array.isArray(a.questions) ? ` with ${a.questions.length} question${a.questions.length === 1 ? '' : 's'}` : ''}${Array.isArray(a.engines) ? ` on ${a.engines.join(', ')}` : ''}; each weekly check uses Hermoso credits at its real cost${a.runNow ? ', and run the first one now' : ''}`),
  apply_llms_txt_and_schema: (a) => `Put llms.txt and structured data on ${a.page ? `the hosted site ${a.page}` : a.url || 'the site behind ' + (a.filesId || 'the filesId')}${a.confirm === true ? '' : ' (without confirm:true it only reports what would change)'}`,
  write_and_publish_seo_post: (a) => (a.action === 'publish' ? `Publish the approved SEO post draft ${a.draftId || ''} and submit its URL for indexing` : a.action === 'track' ? `Follow the post at ${a.url || '(no url)'}: submit it for indexing and schedule its day 7, 28 and 90 readings` : a.action === 'discard' ? `Discard the SEO post draft ${a.draftId || ''}` : `SEO post: ${a.action || 'draft'}`),
  connect_page_to_search_console: (a) => `Add the hosted site ${a.name} to Google Search Console${a.siteUrl ? ' as ' + a.siteUrl : ''}${a.verificationFile ? ', serving the verification file ' + a.verificationFile : ''}, then submit its sitemap`,
  post_to_wordpress: (a) => `${a.status === 'draft' ? 'Save as a draft' : a.status === 'future' ? `Schedule for ${a.date || 'a future date'}` : a.status === 'private' ? 'Publish privately' : a.status === 'pending' ? 'Submit for review' : 'Publish publicly'} the WordPress post "${a.title || ''}" on the connected site`,
  post_to_webflow: (a) => `${a.status === 'draft' ? 'Save as a draft' : 'Publish publicly'} the Webflow blog item "${a.title || ''}" on the connected site`,
  post_to_wix: (a) => `${a.status === 'draft' ? 'Save as a draft' : a.status === 'scheduled' ? `Schedule for ${a.date || 'a future date'}` : 'Publish publicly'} the Wix blog post "${a.title || ''}" on the connected site`,
  submit_search_console_sitemap: (a) => `Submit the sitemap ${a.feedpath || ''} to Google Search Console for ${a.siteUrl || 'the property'}`,
  submit_indexnow: (a) => `Tell the IndexNow search engines that ${Array.isArray(a.urls) ? a.urls.length : 0} URL${Array.isArray(a.urls) && a.urls.length === 1 ? '' : 's'} on ${a.host || 'the site'} changed`,
  submit_bing_webmaster_urls: (a) => `Submit ${Array.isArray(a.urls) ? a.urls.length : 0} URL${Array.isArray(a.urls) && a.urls.length === 1 ? '' : 's'} on ${a.siteUrl || 'the site'} to Bing for indexing`,
  save_email_sequence: (a) => `${a.id ? `Change the email sequence ${a.id}` : `Save a new email sequence${a.name ? ` "${a.name}"` : ''}`}${Array.isArray(a.steps) ? ` with ${a.steps.length} step${a.steps.length === 1 ? '' : 's'}` : ''}${a.status === 'active' ? '; people already in it are emailed by the changed steps' : '; it emails nobody until people are put into it'}`,
  enroll_email_leads: (a) => `Start the email sequence ${a.id || '(no id)'} for ${a.all === true ? 'every active lead not yet in it' : `${Array.isArray(a.leads) ? a.leads.length : 0} lead${Array.isArray(a.leads) && a.leads.length === 1 ? '' : 's'}${Array.isArray(a.leads) && a.leads.length ? ` (${a.leads.slice(0, 10).join(', ')}${a.leads.length > 10 ? ', …' : ''})` : ''}`}: real emails go to these people from the brand's own mailbox`,
  set_email_sequence_status: (a) => (a.status === 'paused' ? `Pause the email sequence ${a.id || ''}: nothing more is sent until it is resumed` : `Resume the email sequence ${a.id || ''}: its people are emailed again, inside its sending window`),
  review_email_drafts: (a) => `${a.decision === 'approve' ? 'Approve, so they are sent,' : a.decision === 'skip' ? 'Skip' : a.decision === 'stop' ? 'Stop the people of' : 'Act on'} ${a.all === true ? `every email waiting for review${a.sequence ? ' in sequence ' + a.sequence : ''}` : `${Array.isArray(a.drafts) ? a.drafts.length : 0} email${Array.isArray(a.drafts) && a.drafts.length === 1 ? '' : 's'} waiting for review`}`,
  review_reply_draft: (a) => (a.action === 'send' ? `Send the drafted answer ${a.draft || ''} to the person who replied${a.to ? ' (to ' + show(a.to) + ')' : ''}` : a.action === 'discard' ? `Discard the drafted answer ${a.draft || ''}` : `Save new words in the drafted answer ${a.draft || ''} (nothing is sent)`),
  update_email_lead: (a) => `Change the lead ${a.lead || ''}${a.status ? `: status ${a.status}${/^(replied|unsubscribed|bounced|do_not_contact)$/.test(a.status) ? ', which stops every sequence for that address' : ''}` : ''}`,
  stop_email_lead: (a) => `Stop the emails to ${a.lead || 'the lead'} (${a.reason || 'no reason given'})${a.id ? ' in sequence ' + a.id : ''}`,
  label_email_reply: (a) => `Label ${a.replies ? `${Array.isArray(a.replies) ? a.replies.length : 0} replies` : `the reply ${a.reply || ''}`} as ${a.label || '(no label)'}${a.label === 'unsubscribe' ? ', which also adds them to the do-not-email list' : /^(not_interested|wrong_person|interested)$/.test(String(a.label)) ? ', which ends their sequences' : ''}`,
  set_email_sender: (a) => `Set the sender identity every sequence email ends with${a.senderName ? ` (${a.senderName}${a.company ? ', ' + a.company : ''})` : ''}`,
  sync_email_replies_to_hubspot: (a) => `Write ${a.reply ? 'the reply ' + a.reply : a.replies ? `${Array.isArray(a.replies) ? a.replies.length : 0} replies` : a.sequence ? 'the labelled replies of sequence ' + a.sequence : 'the labelled replies not yet sent'} to the brand's HubSpot as contacts and logged emails`,
  create_meta_campaign: (a) => `Create the Meta campaign "${a.name || '(unnamed)'}" on ad account ${a.adAccountId}${a.objective ? ', objective ' + a.objective : ''}${a.dailyBudgetUsd != null ? `, daily budget ${a.dailyBudgetUsd} in the ad account's currency` : ''}, PAUSED: it spends nothing until it is switched on`,
  create_meta_adset: (a) => `Create the ad set "${a.name || '(unnamed)'}" on Meta campaign ${a.campaignId}${a.dailyBudgetUsd != null ? `, daily budget ${a.dailyBudgetUsd}` : a.lifetimeBudgetUsd != null ? `, lifetime budget ${a.lifetimeBudgetUsd}` : ''} in the ad account's currency, PAUSED`,
  create_meta_ad: (a) => `Build a Meta ad${a.name ? ` "${a.name}"` : ''} on ad account ${a.adAccountId}${a.adSetId ? ' in ad set ' + a.adSetId : a.campaignId ? ' in campaign ' + a.campaignId : ' with a new campaign and ad set'}${a.dailyBudgetUsd != null ? `, daily budget ${a.dailyBudgetUsd} in the ad account's currency` : ''}, everything PAUSED: nothing spends until the campaign is switched on`,
  update_meta_object: (a) => `Change the Meta object ${a.objectId}: ${Object.keys(a).filter((k) => !['objectId', 'adAccountId', 'confirm', 'confirmationCode'].includes(k)).join(', ') || 'nothing named'}${a.confirm === true ? '' : ' (if it is live, a budget, bid, targeting or creative change is refused without confirm:true)'}`,
  set_meta_campaign_status: (a) => (a.status === 'ACTIVE' ? `Switch ON the Meta campaign ${a.campaignId}: it starts spending real money on the ad account at its budget` : `Pause the Meta campaign ${a.campaignId}: it stops spending`),
  delete_meta_object: (a) => `Permanently delete the Meta object ${a.objectId} on ad account ${a.adAccountId}, with every ad set and ad under it${a.confirm === true ? '' : ' (without confirm:true it only reports what would be deleted)'}`,
  create_google_ads_campaign: (a) => `Create the Google Ads ${a.channelType || 'SEARCH'} campaign "${a.name || '(unnamed)'}" on account ${a.customerId}${a.dailyBudgetUsd != null ? `, daily budget ${a.dailyBudgetUsd} in the account's currency` : ''}${a.adGroup ? ', with its first ad group' : ''}, PAUSED: it spends nothing until it is switched on`,
  create_google_ads_ad_group: (a) => `Add the ad group "${a.name || '(unnamed)'}" to Google Ads campaign ${a.campaignId} on account ${a.customerId}, ${a.status === 'ENABLED' ? 'ENABLED: if the campaign is live it starts spending' : 'PAUSED'}`,
  create_google_ads_ad: (a) => `Create an ad in Google Ads ad group ${a.adGroupId} on account ${a.customerId}${Array.isArray(a.finalUrls) && a.finalUrls.length ? ' pointing at ' + a.finalUrls.join(', ') : ''}, ${a.status === 'ENABLED' ? 'ENABLED: if its campaign and ad group are live it starts spending' : 'PAUSED'}`,
  add_google_ads_keywords: (a) => { const k = Array.isArray(a.keywords) ? a.keywords : []; const neg = k.filter((x) => x && x.negative).length; return `Add ${k.length - neg} keyword${k.length - neg === 1 ? '' : 's'}${neg ? ` and ${neg} negative keyword${neg === 1 ? '' : 's'}` : ''} to Google Ads ad group ${a.adGroupId} on account ${a.customerId}`; },
  set_google_ads_budget: (a) => (a.budgetResourceName ? `Set the Google Ads daily budget ${a.budgetResourceName} to ${a.dailyBudgetUsd} in the account's currency: on a live campaign a higher budget raises real spend at once` : `Create a Google Ads daily budget of ${a.dailyBudgetUsd} in the account's currency on account ${a.customerId}`),
  set_google_ads_status: (a) => { const lv = a.level || 'campaign'; const id = { campaign: a.campaignId, adGroup: a.adGroupId, ad: a.adId, keyword: a.keywordId }[lv] || a.campaignResourceName; return a.status === 'ENABLED' ? `Switch ON the Google Ads ${lv} ${id}: it starts spending real money` : `Pause the Google Ads ${lv} ${id}: it stops spending`; },
  delete_google_ads_object: (a) => { const lv = a.level || 'campaign'; const id = { campaign: a.campaignId, adGroup: a.adGroupId, ad: a.adId, keyword: a.keywordId }[lv]; return `Permanently remove the Google Ads ${lv} ${id} on account ${a.customerId}; a removed object cannot be switched on again${a.confirm === true ? '' : ' (without confirm:true it only reports what would be removed)'}`; },
  create_tiktok_ads_campaign: (a) => `Create the TikTok campaign "${a.name || '(unnamed)'}" on advertiser ${a.advertiserId || '(the brand\'s one account)'}${a.objective ? ', objective ' + a.objective : ''}${a.budget != null ? `, budget ${a.budget} in the account's currency` : ''}, switched OFF: it spends nothing until it is switched on`,
  create_tiktok_ads_ad_group: (a) => `Create the ad group "${a.name || '(unnamed)'}" under TikTok campaign ${a.campaignId}${a.budget != null ? `, budget ${a.budget} in the account's currency` : ''}, switched OFF`,
  create_tiktok_ads_ad: (a) => `Create the TikTok ad "${a.name || '(unnamed)'}" under ad group ${a.adgroupId}, appearing as identity ${a.identityId}${a.landingPageUrl ? ', linking to ' + a.landingPageUrl : ''}, switched OFF`,
  set_tiktok_ads_status: (a) => { const ids = Array.isArray(a.ids) ? a.ids.join(', ') : a.ids; return a.status === 'ENABLE' ? `Switch ON the TikTok ${a.level} ${ids}: it starts spending real money at the next auction` : `Switch OFF the TikTok ${a.level} ${ids}: it stops spending`; },
  set_tiktok_ads_budget: (a) => `Set the budget of TikTok ${a.level || 'campaign'} ${a.id} to ${a.budget} in the advertiser's currency${a.confirm === true ? '' : ' (without confirm:true it only reports the change)'}`,
  delete_tiktok_ads_object: (a) => { const ids = Array.isArray(a.ids) ? a.ids.join(', ') : a.ids; return `Permanently remove the TikTok ${a.level} ${ids}${a.confirm === true ? '' : ' (without confirm:true it only reports what would be removed)'}`; },
  save_to_swipefile: (a) => { const n = Array.isArray(a.items) ? a.items.length : 0; return `Save ${n} item${n === 1 ? '' : 's'} to the swipefile collection "${a.collection || 'Saved'}" in this workspace`; },
  update_saved_creator: (a) => `Mark the saved creator ${a.key || ''} as ${a.status || 'unchanged'}${a.note ? ', with the note "' + a.note + '"' : ''}`,
  upload_file: (a) => (a.getUploadUrl ? 'Issue a one-time upload link for a file from this computer' : `Copy ${a.url || a.path || 'the file'} to a hosted Hermoso URL${a.name ? ' named ' + a.name : ''} in this workspace`),
  ...(() => {
    const ord = (a) => (a.id ? ` ${a.id}` : '');
    const prod = (a) => a.id || (Array.isArray(a.ids) && a.ids.length ? a.ids.join(', ') : '') || '';
    const mbx = (a) => (a.mailbox ? ` in the mailbox ${a.mailbox}` : '');
    const toList = (v) => (Array.isArray(v) ? v.join(', ') : v || '');
    const convo = (a) => `${a.channel ? `${a.channel} ` : ''}conversation ${a.conversationId || a.id || ''}`.trim();
    return {
      post_to_shopify_blog: (a) => `${a.status === 'draft' ? 'Save as a draft' : a.status === 'scheduled' ? `Schedule for ${a.date || 'a future date'}` : 'Publish publicly'} the Shopify blog article "${a.title || ''}"${a.blog ? ` on the blog ${a.blog}` : ''}${a.newBlogTitle ? ` in a new blog "${a.newBlogTitle}"` : ''}`,
      update_shopify_article: (a) => `Change the Shopify blog article ${a.articleId || ''}${a.status ? ` and set its status to ${a.status}` : ''}`,
      delete_shopify_article: (a) => `Permanently delete the Shopify blog article ${a.articleId || ''}`,
      create_shopify_discount_code: (a) => `Create the live Shopify discount code ${a.code || ''} for ${a.percentOff != null ? `${a.percentOff}% off` : a.amountOff != null ? `${a.amountOff} off in the store's own currency` : 'a discount'} at checkout`,
      disable_shopify_discount_code: (a) => `Switch off the Shopify discount code ${a.code || a.id || ''}: customers can no longer use it at checkout`,
      publish_to_shopify_product: (a) => `Add the ${a.kind || 'media'} ${a.mediaUrl || a.imageUrl || ''} to the live Shopify product ${a.productId || ''}`,
      set_shopify_inventory: (a) => `${a.mode === 'adjust' ? 'Adjust' : 'Set'} Shopify stock for ${Array.isArray(a.changes) ? a.changes.length : 0} variant/location entr${Array.isArray(a.changes) && a.changes.length === 1 ? 'y' : 'ies'}${Array.isArray(a.changes) && a.changes[0] ? ` (first: ${a.changes[0].variantId || a.changes[0].sku || ''} at ${a.changes[0].locationId || ''} to ${a.changes[0].quantity})` : ''}`,
      update_shopify_order: (a) => `Change the Shopify order${ord(a)}${a.email ? `: buyer email becomes ${a.email}` : ''}${a.shippingAddress ? ', with a new shipping address' : ''}`,
      fulfill_shopify_order: (a) => `Mark the Shopify order${ord(a)} as shipped${a.trackingNumber ? ` with tracking ${a.trackingNumber}` : ''}${a.notifyCustomer ? ' and email the buyer a shipping confirmation' : ''}`,
      record_shopify_marketing_activity: (a) => `Record the marketing activity "${a.title || a.remoteId || ''}" in Shopify > Marketing (reporting only; nothing is published or spent)`,
      delete_shopify_marketing_activity: (a) => `Permanently remove the Shopify marketing activity ${a.remoteId || a.id || ''}`,
      send_email: (a) => `${a.sendAt ? `Schedule an email for ${a.sendAt}` : 'Send an email'} to ${toList(a.to) || 'the thread'}${a.subject ? ` with the subject "${a.subject}"` : ''}${a.mailbox ? ` from ${a.mailbox}` : ''}`,
      save_email_draft: (a) => `${a.draftId ? `Change the draft ${a.draftId}` : 'Save a new draft'}${a.to ? ` to ${toList(a.to)}` : ''}${mbx(a)} (nothing is sent)`,
      send_email_draft: (a) => `Send the email draft ${a.draftId || ''}${mbx(a)} to its recipients`,
      create_shopify_product: (a) => `Create the Shopify product "${a.title || ''}" as ${a.status === 'active' ? 'active (on sale)' : 'a draft'}`,
      update_shopify_product: (a) => `Change the Shopify product ${a.id || ''}`,
      delete_shopify_product: (a) => `Permanently delete the Shopify product ${prod(a)}`,
      create_shopify_collection: (a) => `Create the Shopify collection "${a.title || ''}"${a.publish ? ' and show it on the Online Store' : ' (unpublished)'}`,
      update_shopify_collection: (a) => `Change the Shopify collection ${a.id || ''}`,
      delete_shopify_collection: (a) => `Permanently delete the Shopify collection ${a.id || ''} (its products are kept)`,
      add_products_to_shopify_collection: (a) => `Add ${Array.isArray(a.productIds) ? a.productIds.length : 0} product(s) to the Shopify collection ${a.id || ''}`,
      remove_products_from_shopify_collection: (a) => `Remove ${Array.isArray(a.productIds) ? a.productIds.length : 0} product(s) from the Shopify collection ${a.id || ''}`,
      create_shopify_page: (a) => `Create the Shopify page "${a.title || ''}"${a.published ? ' and show it on the store' : ' (hidden)'}`,
      update_shopify_page: (a) => `Change the Shopify page ${a.id || ''}${a.published === true ? ' and show it on the store' : a.published === false ? ' and hide it' : ''}`,
      delete_shopify_page: (a) => `Permanently delete the Shopify page ${a.id || ''}`,
      create_shopify_redirect: (a) => (Array.isArray(a.redirects) && a.redirects.length ? `Create ${a.redirects.length} Shopify URL redirect(s)` : `Create a Shopify URL redirect from ${a.path || ''} to ${a.target || ''}`),
      update_shopify_redirect: (a) => `Change the Shopify URL redirect ${a.id || ''}${a.path ? ` from ${a.path}` : ''}${a.target ? ` to ${a.target}` : ''}`,
      delete_shopify_redirect: (a) => `Permanently delete the Shopify URL redirect ${a.id || (Array.isArray(a.ids) ? a.ids.join(', ') : '')}`,
      activate_shopify_discount: (a) => `Switch on the Shopify discount ${a.code || a.id || ''}: customers can use it at checkout again`,
      deactivate_shopify_discount: (a) => `Switch off the Shopify discount ${a.code || a.id || ''}: customers can no longer use it at checkout`,
      delete_shopify_discount: (a) => `Permanently delete the Shopify discount ${a.code || a.id || ''}`,
      cancel_scheduled_email: (a) => `Cancel the scheduled email ${a.id || ''} so it is not sent`,
      create_email_folder: (a) => `Create the folder "${a.name || ''}"${a.parent ? ` under ${a.parent}` : ''}${mbx(a)}`,
      rename_email_folder: (a) => `Rename the folder ${a.folder || ''} to "${a.name || ''}"${mbx(a)}`,
      delete_email_folder: (a) => `Permanently delete the folder ${a.folder || ''} and the mail in it${mbx(a)}`,
      create_email_signature: (a) => `Create the email signature "${a.name || ''}"${Array.isArray(a.defaultFor) && a.defaultFor.length ? ` as the default for ${a.defaultFor.join(', ')}` : ''}`,
      update_email_signature: (a) => `Change the email signature ${a.id || ''}`,
      delete_email_signature: (a) => `Permanently delete the email signature ${a.id || ''}`,
      archive_inbox_conversation: (a) => `Archive the ${convo(a)} in Hermoso's inbox (nothing changes on the platform)`,
      unarchive_inbox_conversation: (a) => `Bring back the archived ${convo(a)} in Hermoso's inbox`,
      mark_inbox_conversation_read: (a) => `Mark the ${convo(a)} as read: the person sees it as seen`,
      delete_inbox_conversation: (a) => `Permanently remove the ${convo(a)} from Hermoso's inbox (nothing changes on the platform)`,
    };
  })(),
  ...(() => {
    const ACC = "in the ad account's own currency";
    const amt = (v) => (v === undefined || v === null ? '' : String(v));
    const li = (a) => a.campaignId || a.campaignGroupId || a.creativeId || '';
    const ms = (a) => a.adId || a.adGroupId || a.campaignId || a.keywordId || '';
    const pin = (a) => a.adId || a.adGroupId || a.campaignId || '';
    return {
      create_linkedin_ads_campaign_group: (a) => `Create the LinkedIn campaign group "${a.name || ''}" as ${a.status || 'DRAFT'} on ad account ${a.adAccountId || '(the shared account)'}${a.totalBudget !== undefined ? ` with a total budget of ${amt(a.totalBudget)} ${ACC}` : ''}; nothing under it can spend`,
      create_linkedin_ads_campaign: (a) => `Create the LinkedIn campaign "${a.name || ''}" as ${a.status || 'DRAFT'} in campaign group ${a.campaignGroupId || ''}${a.dailyBudget !== undefined ? ` with a daily budget of ${amt(a.dailyBudget)} ${ACC}` : ''}${a.totalBudget !== undefined ? ` and a total budget of ${amt(a.totalBudget)} ${ACC}` : ''}; it spends nothing until switched on`,
      update_linkedin_ads_campaign: (a) => `Change LinkedIn campaign ${a.campaignId || ''}${a.name ? `: rename it to "${a.name}"` : ''}${(a.locations || a.include || a.exclude || a.excludeLocations || a.targetingCriteria) ? ', replacing its whole targeting' : ''}${a.politicalIntent ? `, declaring it ${a.politicalIntent}` : ''}`,
      set_linkedin_ads_budget: (a) => `Set LinkedIn campaign ${a.campaignId || ''}${a.dailyBudget !== undefined ? ` to a daily budget of ${amt(a.dailyBudget)}` : ''}${a.totalBudget !== undefined ? `${a.dailyBudget !== undefined ? ' and' : ' to'} a total budget of ${amt(a.totalBudget)}` : ''} ${ACC}`,
      set_linkedin_ads_status: (a) => (a.status === 'ACTIVE' ? `Switch ON the LinkedIn ${a.level || 'campaign'} ${li(a)}: it starts spending real money` : `Switch OFF the LinkedIn ${a.level || 'campaign'} ${li(a)}: it stops spending`),
      create_linkedin_ads_creative: (a) => `Create a ${a.intendedStatus || 'DRAFT'} LinkedIn ad${a.name ? ` "${a.name}"` : ''} in campaign ${a.campaignId || ''}${a.postUrn ? `, sponsoring post ${a.postUrn}` : ', as a new sponsored post'}; it spends nothing until switched on`,
      update_linkedin_ads_creative: (a) => `Edit LinkedIn ad ${a.creativeId || ''}${a.text ? ', replacing its copy' : ''}${a.landingPage ? `, sending clicks to ${a.landingPage}` : ''}${a.callToAction ? `, with the ${a.callToAction} button` : ''}${a.name ? `, renaming it "${a.name}"` : ''}`,
      delete_linkedin_ads_object: (a) => `Permanently delete the LinkedIn ${a.level || 'campaign'} ${li(a)} (if it ever ran, LinkedIn moves it to pending deletion and keeps its reporting)`,
      create_microsoft_ads_campaign: (a) => `Create the Paused Microsoft Advertising campaign "${a.name || ''}" with a daily budget of ${amt(a.dailyBudget)} ${ACC}${a.locations && a.locations.length ? `, targeting ${a.locations.join(', ')}` : ', targeting worldwide'}${a.adGroup ? ', with its ad group, ad and keywords' : ''}; it spends nothing until switched on`,
      create_microsoft_ads_ad_group: (a) => `Create the Paused Microsoft Advertising ad group "${a.name || ''}" in campaign ${a.campaignId || ''}${a.cpcBid !== undefined ? ` with a max CPC of ${amt(a.cpcBid)} ${ACC}` : ''}`,
      create_microsoft_ads_ad: (a) => `Create a Paused responsive search ad in Microsoft Advertising ad group ${a.adGroupId || ''}${a.finalUrls && a.finalUrls.length ? ` sending clicks to ${a.finalUrls[0]}` : ''}`,
      create_microsoft_ads_image_ad: (a) => `Create a Paused Microsoft Advertising image ad for "${a.businessName || ''}" in ad group ${a.adGroupId || ''}${a.finalUrls && a.finalUrls.length ? ` sending clicks to ${a.finalUrls[0]}` : ''}`,
      upload_microsoft_ads_video: (a) => `Upload ${(a.urls || []).length} video(s) to the Microsoft Advertising account ${a.adAccountId || a.accountId || '(the shared account)'}`,
      add_microsoft_ads_keywords: (a) => `Add ${(a.keywords || []).length} keyword(s) to Microsoft Advertising ad group ${a.adGroupId || ''}${(a.keywords || []).some((k) => k && k.status === 'Active') ? '; Active keywords on a live ad group start bidding and spending real money' : ''}`,
      add_microsoft_ads_negative_keywords: (a) => `Add ${(a.keywords || []).length} negative keyword(s) to Microsoft Advertising ${a.adGroupId ? `ad group ${a.adGroupId}` : `campaign ${a.campaignId || ''}`}, excluding those searches`,
      remove_microsoft_ads_negative_keywords: (a) => `Remove ${(a.negativeKeywordIds || []).length} negative keyword(s) from Microsoft Advertising ${a.adGroupId ? `ad group ${a.adGroupId}` : `campaign ${a.campaignId || ''}`}, letting those searches trigger paid ads again`,
      set_microsoft_ads_profile_targeting: (a) => `Change profile targeting on Microsoft Advertising campaign ${a.campaignId || ''}: add ${(a.add || []).length} criterion(s) and change ${(a.update || []).length} bid adjustment(s)`,
      set_microsoft_ads_budget: (a) => `Set Microsoft Advertising campaign ${a.campaignId || ''} to a daily budget of ${amt(a.dailyBudget)} ${ACC}`,
      set_microsoft_ads_bidding: (a) => `Change the bid strategy of Microsoft Advertising campaign ${a.campaignId || ''} to ${a.biddingScheme || ''}${a.targetCpa !== undefined ? ` with a target CPA of ${amt(a.targetCpa)} ${ACC}` : ''}${a.maxCpc !== undefined ? ` and a max CPC of ${amt(a.maxCpc)} ${ACC}` : ''}`,
      set_microsoft_ads_status: (a) => (a.status === 'Active' ? `Switch ON the Microsoft Advertising ${a.level || 'campaign'} ${ms(a)}: it starts spending real money` : `Switch OFF the Microsoft Advertising ${a.level || 'campaign'} ${ms(a)}: it stops spending`),
      delete_microsoft_ads_object: (a) => `Permanently delete the Microsoft Advertising ${a.level || 'campaign'} ${a.level === 'keyword' ? (a.keywordId || '') : ms(a)}${a.confirmName ? ` "${a.confirmName}"` : ''}${a.confirmChildren ? ` and its ${a.confirmChildren} child object(s)` : ''}`,
      create_pinterest_ads_campaign: (a) => `Create the PAUSED Pinterest campaign "${a.name || ''}" (${a.objective || ''})${a.dailyBudget !== undefined ? ` with a daily budget of ${amt(a.dailyBudget)} ${ACC}` : ''}${a.lifetimeBudget !== undefined ? ` with a lifetime budget of ${amt(a.lifetimeBudget)} ${ACC}` : ''}${a.adGroup ? ', with its ad group and ad' : ''}; it spends nothing until switched on`,
      create_pinterest_ads_ad_group: (a) => `Create the ${a.status || 'PAUSED'} Pinterest ad group "${a.name || ''}" in campaign ${a.campaignId || ''}${a.bid !== undefined ? ` bidding ${amt(a.bid)} ${ACC}` : ''}${a.budget !== undefined ? ` with a budget of ${amt(a.budget)} ${ACC}` : ''}`,
      create_pinterest_ads_ad: (a) => `Create a ${a.status || 'PAUSED'} Pinterest ad promoting Pin ${a.pinId || ''} in ad group ${a.adGroupId || ''}`,
      update_pinterest_ads_ad_group: (a) => `Edit Pinterest ad group ${a.adGroupId || ''}${a.bid !== undefined ? `: bid ${amt(a.bid)} ${ACC}` : ''}${a.budget !== undefined ? `, budget ${amt(a.budget)} ${ACC}` : ''}${a.targetingSpec ? ', replacing its whole targeting' : ''}${a.campaignId ? `, moving it to campaign ${a.campaignId}` : ''}${a.name ? `, renaming it "${a.name}"` : ''}`,
      update_pinterest_ads_ad: (a) => `Edit Pinterest ad ${a.adId || ''}${a.destinationUrl ? `, sending clicks to ${a.destinationUrl}` : ''}${a.name ? `, renaming it "${a.name}"` : ''}; it goes back through Pinterest review`,
      set_pinterest_ads_budget: (a) => `Set Pinterest campaign ${a.campaignId || ''} to a ${a.lifetimeBudget !== undefined ? `lifetime budget of ${amt(a.lifetimeBudget)}` : `daily budget of ${amt(a.dailyBudget)}`} ${ACC}`,
      set_pinterest_ads_status: (a) => (a.status === 'ACTIVE' ? `Switch ON the Pinterest ${a.level || 'campaign'} ${pin(a)}: it starts spending real money` : `Switch OFF the Pinterest ${a.level || 'campaign'} ${pin(a)}: it stops spending`),
      delete_pinterest_ads_object: (a) => `Permanently archive the Pinterest ${a.level || 'campaign'} ${pin(a)}${a.confirmName ? ` "${a.confirmName}"` : ''}; Pinterest offers no self-service un-archive`,
      create_reddit_ads_post: (a) => (a.jobId ? `Pick up the Reddit ad post still being built (job ${a.jobId}) on profile ${a.redditProfileId || ''}` : `Publish a ${a.type || 'TEXT'} Reddit ad post "${a.headline || ''}" on profile ${a.redditProfileId || ''}; it cannot be removed through the API`),
      update_reddit_ads_post: (a) => `Turn comments ${a.allowComments ? 'ON' : 'OFF'} on Reddit ad post ${a.postId || ''}`,
      create_reddit_ads_campaign: (a) => `Create the PAUSED Reddit campaign "${a.name || ''}" (${a.objective || 'CLICKS'})${a.budget !== undefined ? ` with a budget of ${amt(a.budget)} ${ACC}` : ''}${a.spendCapCents !== undefined ? ` and a lifetime cap of ${amt(a.spendCapCents)} cents ${ACC}` : ''}; it spends nothing until switched on`,
      create_reddit_ads_ad_group: (a) => `Create the PAUSED Reddit ad group "${a.name || ''}" in campaign ${a.campaignId || ''}${a.budget !== undefined ? ` with a budget of ${amt(a.budget)} ${ACC}` : ''}${a.bidAmount !== undefined ? `, bidding ${amt(a.bidAmount)} ${ACC}` : ''}`,
      create_reddit_ads_ad: (a) => `Create the PAUSED Reddit ad "${a.name || ''}" in ad group ${a.adGroupId || ''}${a.postId ? ` promoting post ${a.postId}` : ''}`,
      create_reddit_ads_max_campaign: (a) => `Create the PAUSED Reddit Max campaign "${a.name || ''}" with a budget of ${amt(a.budget)} ${ACC}, its automated ad group and its template ad built from ${(a.assetIds || []).length} asset(s)`,
      update_reddit_ads_max_template: (a) => `Change Reddit Max template ad ${a.adId || ''}${a.assetIds ? `, replacing its assets with ${a.assetIds.length}` : ''}${a.destinationUrl ? `, sending clicks to ${a.destinationUrl}` : ''}${a.name ? `, renaming it "${a.name}"` : ''}`,
      update_reddit_ads_campaign: (a) => `Change Reddit campaign ${a.campaignId || ''}${a.budget !== undefined ? `: budget ${amt(a.budget)} ${ACC}` : ''}${a.spendCap !== undefined ? `, spend cap ${amt(a.spendCap)} ${ACC}` : ''}${a.name ? `, renaming it "${a.name}"` : ''}`,
      update_reddit_ads_ad_group: (a) => `Change Reddit ad group ${a.adGroupId || ''}${a.budget !== undefined ? `: budget ${amt(a.budget)} ${ACC}` : ''}${a.bidAmount !== undefined ? `, bid ${amt(a.bidAmount)} ${ACC}` : ''}${a.targeting ? ', changing its targeting' : ''}${a.name ? `, renaming it "${a.name}"` : ''}`,
      update_reddit_ads_ad: (a) => `Edit Reddit ad ${a.adId || ''}${a.postId ? `, pointing it at post ${a.postId}` : ''}${a.clickUrl ? `, sending clicks to ${a.clickUrl}` : ''}${a.name ? `, renaming it "${a.name}"` : ''}`,
      set_reddit_ads_status: (a) => (a.status === 'ACTIVE' ? `Switch ON the Reddit ${a.kind || 'campaign'} ${a.id || ''}: it starts spending real money once Reddit approves it` : `Switch OFF the Reddit ${a.kind || 'campaign'} ${a.id || ''}: it stops spending`),
      delete_reddit_ads_object: (a) => (a.status === 'ARCHIVED' ? `Archive the Reddit ${a.kind || 'campaign'} ${a.id || ''}${a.confirmName ? ` "${a.confirmName}"` : ''}, taking it out of service` : `Permanently delete the Reddit ${a.kind || 'campaign'} ${a.id || ''}${a.confirmName ? ` "${a.confirmName}"` : ''}`),
      upload_reddit_ads_assets: (a) => `Upload ${(a.assets || []).length} creative asset(s) to the Reddit asset library of profile ${a.redditProfileId || ''}`,
      rename_reddit_ads_asset: (a) => `Rename Reddit creative asset ${a.assetId || ''} to "${a.name || ''}"`,
      create_reddit_ads_saved_audience: (a) => `Create the Reddit saved audience "${a.name || ''}" (targeting only, no spend)`,
      update_reddit_ads_saved_audience: (a) => `Change Reddit saved audience ${a.savedAudienceId || ''}${a.name ? `, renaming it "${a.name}"` : ''}${a.targeting ? ', re-targeting every live ad group that uses it' : ''}`,
      create_microsoft_ads_negative_keyword_list: (a) => `Create the shared Microsoft Advertising negative keyword list "${a.name || ''}" with ${(a.keywords || []).length} keyword(s)${a.campaignIds && a.campaignIds.length ? ` and attach it to ${a.campaignIds.length} campaign(s)` : ''}`,
      add_microsoft_ads_negative_keyword_list_keywords: (a) => `Add ${(a.keywords || []).length} keyword(s) to shared Microsoft Advertising negative keyword list ${a.listId || ''}`,
      remove_microsoft_ads_negative_keyword_list_keywords: (a) => `Remove ${(a.negativeKeywordIds || []).length} keyword(s) from shared Microsoft Advertising negative keyword list ${a.listId || ''}, letting those searches trigger paid ads again on its campaigns`,
      attach_microsoft_ads_negative_keyword_list: (a) => `Attach shared Microsoft Advertising negative keyword list ${a.listId || ''} to ${(a.campaignIds || []).length} campaign(s), excluding its searches there`,
      detach_microsoft_ads_negative_keyword_list: (a) => `Detach shared Microsoft Advertising negative keyword list ${a.listId || ''} from ${(a.campaignIds || []).length} campaign(s), letting its searches trigger paid ads there again`,
      delete_microsoft_ads_negative_keyword_list: (a) => `Permanently delete shared Microsoft Advertising negative keyword list ${a.listId || ''}`,
      add_pinterest_ads_keywords: (a) => `Add ${(a.keywords || []).length} keyword(s) to Pinterest ${a.parentId ? `ad group or campaign ${a.parentId}` : 'ad group'}`,
      archive_pinterest_ads_keywords: (a) => `Permanently archive ${(a.keywordIds || []).length} Pinterest keyword(s)`,
    };
  })(),
  ...(() => {
    const s = (v) => (v === undefined || v === null || v === '' ? '' : String(v));
    const list = (v) => (Array.isArray(v) && v.length ? v.join(', ') : '');
    const cur = 'in the ad account\'s own currency';
    const onOff = (platform, kind, ids, on) => (on ? `Switch ON the ${platform} ${kind} ${ids}: it starts spending real money` : `Switch OFF the ${platform} ${kind} ${ids}: it stops spending`).replace(/\s+:/, ':');
    return {
      create_x_ads_campaign: (a) => `Create the X campaign "${s(a.name)}" (paused)${a.dailyBudget != null ? ` with a daily budget of ${a.dailyBudget} ${cur}` : ''}${a.totalBudget != null ? `${a.dailyBudget != null ? ' and' : ' with'} a total budget of ${a.totalBudget} ${cur}` : ''}${a.fundingInstrumentId ? ` on funding instrument ${a.fundingInstrumentId}` : ''}`,
      create_x_ads_line_item: (a) => `Create the X line item "${s(a.name)}" (paused) with objective ${s(a.objective)} under campaign ${s(a.campaignId)}${a.bidAmount != null ? `, bid ${a.bidAmount} ${cur}` : ''}`,
      create_x_ads_promoted_tweet: (a) => `Attach X post(s) ${list(a.tweetIds)} to line item ${s(a.lineItemId)}; if that line item and its campaign are already on, it starts spending real money`,
      create_x_ads_promoted_account: (a) => `Attach ${a.userId ? `X account ${a.userId}` : 'the ad account\'s promotable X account'} to followers line item ${s(a.lineItemId)}; if that line item and its campaign are already on, it starts spending real money`,
      upload_x_ads_media: (a) => `Upload the media at ${s(a.url)} to the X ad account${a.adAccountId ? ` ${a.adAccountId}` : ''}'s media library`,
      create_x_ads_card: (a) => `Create the X card "${s(a.name)}"${a.websiteUrl ? ` linking to ${a.websiteUrl}` : ''}${a.iosAppId || a.googlePlayAppId ? ` for app ${a.iosAppId || a.googlePlayAppId}` : ''}`,
      create_x_ads_post: (a) => `Write a promoted-only X post for ads${a.text ? `: "${String(a.text).slice(0, 80)}"` : ''}${a.lineItemId ? `, attached to paused line item ${a.lineItemId}` : ''}`,
      add_x_ads_targeting: (a) => `Add ${(a.locationIds?.length || 0) + (a.criteria?.length || 0)} targeting criteria to X line item ${s(a.lineItemId)}`,
      update_x_ads_campaign: (a) => `Edit X campaign ${s(a.campaignId)}${a.name ? `: rename to "${a.name}"` : ''}${a.dailyBudget != null ? `; daily budget to ${a.dailyBudget} ${cur}` : ''}${a.totalBudget != null ? `; total budget to ${a.totalBudget} ${cur}` : ''}${a.standardDelivery != null ? `; standard delivery ${a.standardDelivery ? 'on' : 'off'}` : ''}`,
      update_x_ads_line_item: (a) => `Edit X line item ${s(a.lineItemId)}${a.name ? `: rename to "${a.name}"` : ''}${a.bidAmount != null ? `; bid to ${a.bidAmount} ${cur}` : ''}${a.bidStrategy ? `; bid strategy ${a.bidStrategy}` : ''}${a.goal ? `; goal ${a.goal}` : ''}${a.dailyBudget != null ? `; daily budget to ${a.dailyBudget} ${cur}` : ''}${a.totalBudget != null ? `; total budget to ${a.totalBudget} ${cur}` : ''}`,
      set_x_ads_status: (a) => onOff('X', a.lineItemId ? 'line item' : 'campaign', s(a.lineItemId || a.campaignId), a.status === 'ACTIVE'),
      delete_x_ads_object: (a) => `Permanently delete the X ${s(a.type || 'object').replace(/_/g, ' ')} ${s(a.id)}${a.type === 'campaign' ? ' and every line item and promoted post under it' : ''}`,
      create_openai_ads_campaign: (a) => `Create the ChatGPT Ads campaign "${s(a.name)}" (paused)${a.dailyBudget != null ? ` with a daily budget of ${a.dailyBudget} ${cur}` : ''}${a.lifetimeBudget != null ? ` with a lifetime budget of ${a.lifetimeBudget} ${cur}` : ''}${a.adGroup ? `, with ad group "${s(a.adGroup.name)}"${a.adGroup.ad ? ' and its ad' : ''}` : ''}`,
      create_openai_ads_ad_group: (a) => `Create the ChatGPT Ads ad group "${s(a.name)}" (paused) in campaign ${s(a.campaignId)}`,
      create_openai_ads_ad: (a) => `Create the ChatGPT Ads ad${a.name ? ` "${a.name}"` : ''} (paused) in ad group ${s(a.adGroupId)}${a.creative?.title ? ` with the title "${a.creative.title}"` : ''}`,
      update_openai_ads_object: (a) => `Edit the ChatGPT Ads ${s(a.level || 'campaign')} ${s(a.adId || a.adGroupId || a.campaignId)}${a.name ? `: rename to "${a.name}"` : ''}${a.dailyBudget != null ? `; daily budget to ${a.dailyBudget} ${cur}` : ''}${a.lifetimeBudget != null ? `; lifetime budget to ${a.lifetimeBudget} ${cur}` : ''}${a.creative ? '; replace the creative' : ''}`,
      set_openai_ads_budget: (a) => `Set ChatGPT Ads campaign ${s(a.campaignId)}${a.dailyBudget != null ? ` daily budget to ${a.dailyBudget} ${cur}` : ''}${a.dailyBudget != null && a.lifetimeBudget != null ? ' and' : ''}${a.lifetimeBudget != null ? ` lifetime budget to ${a.lifetimeBudget} ${cur}` : ''}`,
      set_openai_ads_status: (a) => onOff('ChatGPT Ads', a.level || (a.adId ? 'ad' : a.adGroupId ? 'adGroup' : 'campaign'), s(a.adId || a.adGroupId || a.campaignId), a.status === 'active'),
      delete_openai_ads_object: (a) => `Permanently archive the ChatGPT Ads ${s(a.level || 'campaign')} ${s(a.adId || a.adGroupId || a.campaignId)} (archiving cannot be undone)`,
      upload_snapchat_ads_creative: (a) => `Upload ${a.url ? `the ${a.kind || 'video'} at ${a.url}` : `media ${s(a.mediaId)}`} to the Snapchat ad account${a.adAccountId ? ` ${a.adAccountId}` : ''} and build a creative with the headline "${s(a.headline)}"`,
      create_snapchat_ads_campaign: (a) => `Create the Snapchat campaign "${s(a.name)}" (paused)${a.objective ? ` with objective ${a.objective}` : ''}`,
      create_snapchat_ads_ad_squad: (a) => `Create the Snapchat ad squad "${s(a.name)}" (paused) in campaign ${s(a.campaignId)}, targeting ${list(a.countries)}${a.dailyBudget != null ? `, daily budget ${a.dailyBudget} ${cur}` : ''}${a.lifetimeBudget != null ? `, lifetime budget ${a.lifetimeBudget} ${cur}` : ''}`,
      create_snapchat_ads_ad: (a) => `Create the Snapchat ad "${s(a.name)}" (paused) in ad squad ${s(a.adSquadId)} using creative ${s(a.creativeId)}`,
      set_snapchat_ads_budget: (a) => `Set Snapchat ad squad ${s(a.id)}${a.dailyBudget != null ? ` daily budget to ${a.dailyBudget} ${cur}` : ''}${a.lifetimeBudget != null ? ` lifetime budget to ${a.lifetimeBudget} ${cur}` : ''}${a.dailyBudgetMicro != null ? ` daily budget to ${a.dailyBudgetMicro} micro-units ${cur}` : ''}${a.lifetimeBudgetMicro != null ? ` lifetime budget to ${a.lifetimeBudgetMicro} micro-units ${cur}` : ''}`,
      set_snapchat_ads_status: (a) => onOff('Snapchat', s(a.level || 'object').replace('adsquad', 'ad squad'), list(a.ids), a.status === 'ACTIVE'),
      update_snapchat_ads_object: (a) => `Edit the Snapchat ${s(a.level || 'object')} ${s(a.id)}${a.name ? `: rename to "${a.name}"` : ''}${a.bid != null ? `; bid to ${a.bid} ${cur}` : ''}${a.headline ? `; headline to "${a.headline}"` : ''}`,
      delete_snapchat_ads_object: (a) => `Permanently delete the Snapchat ${s(a.level || 'object')} ${list(a.ids)}${a.level === 'campaign' ? ' and its ad squads and ads' : a.level === 'adsquad' ? ' and its ads' : ''}`,
      delete_snapchat_ads_creatives: (a) => (a.jobId ? `${a.cancel ? 'Cancel' : 'Read'} the Snapchat creative delete job ${s(a.jobId)}` : String(a.mode || '').toLowerCase() === 'orphans' ? `Permanently delete every Snapchat creative on the ad account${a.adAccountId ? ` ${a.adAccountId}` : ''} that no ad uses${a.confirmCount != null ? ` (${a.confirmCount} creatives)` : ''}` : `Permanently delete the Snapchat creative(s) ${list(a.ids)}`),
      create_apple_ads_campaign: (a) => `Create the Apple Ads campaign "${s(a.name)}" (paused) for app ${s(a.appAdamId)} in ${list(a.countries)}${a.dailyBudget != null ? ` with a daily budget of ${a.dailyBudget} ${cur}` : ''}`,
      create_apple_ads_ad_group: (a) => `Create the Apple Ads ad group "${s(a.name)}" (paused) in campaign ${s(a.campaignId)}${a.defaultBid != null ? ` with a default bid of ${a.defaultBid} ${cur}` : ''}`,
      add_apple_ads_keywords: (a) => `Add ${a.keywords?.length || 0} keyword(s) to Apple Ads ad group ${s(a.adGroupId)}; if that ad group and its campaign are already on, they start spending real money`,
      add_apple_ads_negative_keywords: (a) => `Add ${a.keywords?.length || 0} negative keyword(s) to Apple Ads ${a.adGroupId ? `ad group ${a.adGroupId}` : `campaign ${s(a.campaignId)}`}`,
      create_apple_ads_creative: (a) => `Create the Apple Ads creative "${s(a.name)}" (${s(a.creativeType || 'DEFAULT_PRODUCT_PAGE')})${a.adamId ? ` for app ${a.adamId}` : ''}`,
      create_apple_ads_ad: (a) => `Create the Apple Ads ad "${s(a.name)}" (paused) in ad group ${s(a.adGroupId)} using creative ${s(a.creativeId)}`,
      upload_apple_ads_asset: (a) => `Upload the image at ${s(a.imageUrl)} to the Apple Ads asset library for Apple Maps brand ${s(a.mapsBrandId || a.brandId)}`,
      create_apple_ads_location_group: (a) => `Create the Apple Maps location group "${s(a.name)}" (${s(a.groupType || 'STATIC')})${a.locationIds?.length ? ` with ${a.locationIds.length} location(s)` : ''}`,
      update_apple_ads_object: (a) => `Edit the Apple Ads ${s(a.level || 'object')} ${s(a.id)}${a.name ? `: rename to "${a.name}"` : ''}${a.dailyBudget != null ? `; daily budget to ${a.dailyBudget} ${cur}` : ''}${a.defaultBid != null ? `; default bid to ${a.defaultBid} ${cur}` : ''}${a.bid != null ? `; bid to ${a.bid} ${cur}` : ''}${a.countries ? `; countries to ${list(a.countries)}` : ''}`,
      set_apple_ads_status: (a) => onOff('Apple Ads', s(a.level || 'object').replace(/_/g, ' '), s(a.id), a.status === 'ENABLED'),
      delete_apple_ads_object: (a) => `Permanently delete the Apple Ads ${s(a.level || 'object').replace(/_/g, ' ')} ${s(a.id)}${a.level === 'campaign' ? ' and every ad group, keyword and ad under it' : a.level === 'adgroup' ? ' and its keywords and ads' : ''}`,
      create_amazon_ads_campaign: (a) => `Create the Amazon Sponsored Products campaign "${s(a.name)}" (paused, ${s(a.targetingType || 'AUTO')} targeting)${a.dailyBudget != null ? ` with a daily budget of ${a.dailyBudget} ${cur}` : ''}`,
      create_amazon_ads_ad_group: (a) => `Create the Amazon ad group "${s(a.name)}" (paused) in campaign ${s(a.campaignId)}${a.defaultBid != null ? ` with a default bid of ${a.defaultBid} ${cur}` : ''}`,
      add_amazon_ads_keywords: (a) => `Add ${a.keywords?.length || 0} ${a.negative ? 'negative ' : ''}keyword(s) to Amazon ${a.adGroupId ? `ad group ${a.adGroupId}` : `campaign ${s(a.campaignId)}`}${a.negative ? ' (negatives apply at once)' : ' (paused)'}`,
      create_amazon_ads_product_ads: (a) => `Add ${(a.skus?.length || 0) + (a.asins?.length || 0)} product(s) as paused product ads to Amazon ad group ${s(a.adGroupId)}`,
      add_amazon_ads_targets: (a) => `Add ${a.targets?.length || 0} ${a.negative ? 'negative ' : ''}product target(s) to Amazon ${a.adGroupId ? `ad group ${a.adGroupId}` : `campaign ${s(a.campaignId)}`}${a.negative ? ' (negatives apply at once)' : ' (paused)'}`,
      set_amazon_ads_status: (a) => onOff('Amazon', s(a.level || 'campaign').replace(/_/g, ' '), list(a.ids), a.status === 'ENABLED'),
      set_amazon_ads_budget: (a) => `Set the Amazon ${a.level === 'sb_campaign' ? 'Sponsored Brands' : 'Sponsored Products'} campaign ${s(a.campaignId)} budget to ${s(a.dailyBudget)} ${cur}`,
      update_amazon_ads_object: (a) => `Edit the Amazon ${s(a.level || 'campaign').replace(/_/g, ' ')} ${s(a.id)}${a.name ? `: rename to "${a.name}"` : ''}${a.defaultBid != null ? `; default bid to ${a.defaultBid} ${cur}` : ''}${a.bid != null ? `; bid to ${a.bid} ${cur}` : ''}${a.biddingStrategy ? `; bidding strategy ${a.biddingStrategy}` : ''}`,
      delete_amazon_ads_object: (a) => `Permanently archive the Amazon ${s(a.level || 'campaign').replace(/_/g, ' ')} ${list(a.ids)} (an archived object can never be enabled again)`,
    };
  })(),
};
export async function describeAction(tool, args, { apiGet, title = '', inbox = null, dryRun = null } = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const R = readers(apiGet || (async () => { throw new Error('no reader'); }));
  const lines = [];
  const dests = [];
  let row = null;
  const action = (ACTION_OF[tool] || (() => title || tool))(a);
  if (['reschedule_post', 'cancel_scheduled', 'retry_scheduled'].includes(tool)) {
    const d = await R.schedule(a.brand);
    row = findRow(d, String(a.id || ''));
    if (d && d.__err) lines.push(`The queued post could not be read just now (${d.__err}).`);
    else if (!row) lines.push(`No queued or sent post with id ${a.id} was found on this brand, so the call will be refused.`);
  }
  if (tool === 'post_to_meta') dests.push(await resolveChannel(R, a.target || 'facebook', a, null));
  else if (POST_TOOL_CHANNEL[tool]) dests.push(await resolveChannel(R, POST_TOOL_CHANNEL[tool], a, null));
  else if (['schedule_post', 'reschedule_post', 'retry_scheduled', 'cancel_scheduled'].includes(tool)) {
    const merged = { ...(row || {}), ...a };
    const chans = Array.isArray(a.channels) && a.channels.length ? a.channels : Array.isArray(row && row.channels) ? row.channels : [];
    const acct = (a.accounts && typeof a.accounts === 'object') ? a.accounts : (row && row.accounts && typeof row.accounts === 'object' ? row.accounts : null);
    for (const ch of chans) dests.push(await resolveChannel(R, String(ch), merged, acct));
    if (a.brands) dests.push({ channel: 'brands', name: `each of these brands' own connected channels: ${show(a.brands)}`, id: 'brands:' + canonicalJson(a.brands) });
  } else if (tool === 'reply_to_inbox_item') {
    const src = String(a.id || '').split(':')[0];
    const meta = inbox && inbox[src];
    dests.push({ channel: src, name: meta ? `${meta.label} ${String(a.id).slice(src.length + 1)}: ${meta.private ? 'a PRIVATE reply to that person' : 'a PUBLIC reply, visible to everyone who can see the original'}` : `inbox item ${a.id}`, id: String(a.id || '') });
  } else {
    for (const k of ['campaignId', 'participantId', 'submissionId', 'targetCampaignId']) if (a[k]) dests.push({ channel: k, name: `${k} ${a[k]}`, id: `${k}:${a[k]}` });
  }
  lines.unshift(`Action: ${action}.`);
  if (dests.length) lines.push(`Destination${dests.length > 1 ? 's' : ''}:\n${dests.map((d) => `  - ${d.name}`).join('\n')}`);
  const when = WHEN_KEYS.filter((k) => a[k] !== undefined && a[k] !== '' && a[k] !== false).map((k) => `${k}: ${show(a[k])}`);
  if (row && row.at && !a.at && tool !== 'post_to_meta') when.unshift(`currently queued for ${row.at}`);
  if (when.length) lines.push(`When: ${when.join('; ')}`);
  if (row && tool !== 'reschedule_post') {
    const cur = [];
    if (row.message) cur.push(`Text:\n${quote(row.message)}`);
    if (row.captions && typeof row.captions === 'object') for (const [ch, t] of Object.entries(row.captions)) cur.push(`Text on ${CH_LABEL[ch] || ch}:\n${quote(t)}`);
    for (const k of MEDIA_KEYS) if (row[k]) cur.push(`${k}: ${show(row[k])}`);
    if (cur.length) lines.push(`The post:\n${cur.join('\n')}`);
  }
  if (row && tool === 'reschedule_post' && row.message && a.message === undefined) lines.push(`Text (unchanged):\n${quote(row.message)}`);
  const words = [];
  for (const k of TEXT_KEYS) {
    const v = a[k];
    if (v === undefined || v === null || v === '') continue;
    if (k === 'captions' && typeof v === 'object' && !Array.isArray(v)) { for (const [ch, t] of Object.entries(v)) words.push(`Text on ${CH_LABEL[ch] || ch}${tool === 'reschedule_post' ? ' (new)' : ''}:\n${quote(t)}`); continue; }
    if (Array.isArray(v)) { words.push(`${k} (${v.length} parts):\n${v.map((t, i) => `  ${i + 1}. ${quote(typeof t === 'string' ? t : JSON.stringify(t))}`).join('\n')}`); continue; }
    words.push(`${k}${tool === 'reschedule_post' ? ' (new)' : ''}:\n${quote(typeof v === 'string' ? v : JSON.stringify(v))}`);
  }
  if (EMAIL_WORD_TOOLS.has(tool)) for (const k of EMAIL_WORD_KEYS) if (typeof a[k] === 'string' && a[k]) words.push(`${k === 'html' ? 'Email (html)' : k === 'subject' ? 'Subject' : 'Email text'}:\n${quote(a[k])}`);
  if (words.length) lines.push(words.join('\n'));
  const media = MEDIA_KEYS.filter((k) => a[k] !== undefined && a[k] !== null && a[k] !== '' && !(Array.isArray(a[k]) && !a[k].length)).map((k) => (Array.isArray(a[k]) ? `${k} (in order):\n${a[k].map((u, i) => `  ${i + 1}. ${show(u)}`).join('\n')}` : `${k}: ${show(a[k])}`));
  if (media.length) lines.push(`Media and links:\n${media.join('\n')}`);
  const acts = ACTION_KEYS.filter((k) => a[k] !== undefined && a[k] !== '').map((k) => `${k}: ${show(a[k])}`);
  if (acts.length) lines.push(acts.join('\n'));
  const shown = new Set([...TEXT_KEYS, ...MEDIA_KEYS, ...WHEN_KEYS, ...ACTION_KEYS, ...DEST_KEYS, CONFIRM_ARG, ...(EMAIL_WORD_TOOLS.has(tool) ? EMAIL_WORD_KEYS : [])]);
  const rest = Object.keys(a).filter((k) => !shown.has(k) && a[k] !== undefined && a[k] !== '' && !(Array.isArray(a[k]) && !a[k].length)).sort();
  if (rest.length) lines.push(`Other settings sent:\n${rest.map((k) => `  ${k}: ${showArg(k, a[k])}`).join('\n')}`);
  const named = DEST_KEYS.filter((k) => a[k] !== undefined && a[k] !== '' && !['channels', 'id'].includes(k) && !dests.some((d) => d.channel === k)).map((k) => `${k}: ${show(a[k])}`);
  if (named.length) lines.push(`Named in the call: ${named.join('; ')}`);
  if (typeof dryRun === 'function') {
    const r = await safe(dryRun, 15000);
    const t = r && !r.__err ? (Array.isArray(r.content) ? r.content.map((c) => c && c.text).filter(Boolean).join(' ') : '') : '';
    if (t) lines.push(`${tool === 'post_to_x' ? 'Cost check (nothing posted)' : 'Pre-check (nothing stored)'}: ${t.slice(0, 900)}`);
  }
  const destKey = canonicalJson(dests.map((d) => [d.channel, d.id]).sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1)));
  return { action, text: lines.join('\n\n'), destinations: dests.map((d) => ({ channel: d.channel, account: d.name })), destKey };
}

export function makeConfirmGate({ tool, title = '', handler, server = null, apiGet = null, owner = () => 'local', bind = () => '', inbox = null, dryRun = null, now = () => Date.now() }) {
  const gated = async (args, extra) => {
    const a = args && typeof args === 'object' ? args : {};
    const presented = Object.prototype.hasOwnProperty.call(a, CONFIRM_ARG) ? a[CONFIRM_ARG] : undefined;
    if (presented !== undefined) { try { delete a[CONFIRM_ARG]; } catch {} }
    if (confirmPassThrough(tool, a)) return handler(a, extra);
    const who = String(owner() || 'local');
    const mac = payloadMac(tool, who, a, bind(a));
    const pv = await describeAction(tool, a, { apiGet, title, inbox, dryRun: typeof dryRun === 'function' && !['reschedule_post', 'cancel_scheduled', 'retry_scheduled'].includes(tool) ? () => dryRun(a, extra) : null });
    let refused = '';
    if (presented !== undefined && presented !== null && String(presented).trim() !== '') {
      const r = redeemCode({ code: presented, tool, owner: who, mac, destKey: pv.destKey, now: now() });
      if (r.ok) return handler(a, extra);
      refused = `The confirmation code ${normalizeCode(presented) || '(empty)'} ${REFUSED[r.reason] || 'was not accepted'}. Nothing was done.`;
    }
    const caps = !refused && server && server.server && typeof server.server.getClientCapabilities === 'function' ? server.server.getClientCapabilities() : null;
    let formNote = '';
    if (caps && caps.elicitation && typeof server.server.elicitInput === 'function') {
      try {
        const res = await server.server.elicitInput({
          message: `Please confirm.\n\n${pv.text}`.slice(0, 12000),
          requestedSchema: { type: 'object', properties: { confirm: { type: 'boolean', title: 'Yes, do exactly this', description: 'Nothing happens unless this is ticked and accepted.', default: false } }, required: ['confirm'] },
        }, { relatedRequestId: extra && extra.requestId, timeout: CONFIRM_ELICIT_MS, ...(extra && extra.signal ? { signal: extra.signal } : {}) });
        if (res && res.action === 'accept' && res.content && res.content.confirm === true) return handler(a, extra);
        const how = res && res.action === 'accept' ? 'accepted the form without ticking the confirmation' : res && res.action === 'decline' ? 'declined' : 'cancelled';
        return {
          content: [{ type: 'text', text: `Not done: the user ${how} on the confirmation form. Nothing was published, sent or changed.\n\n${pv.text}` }],
          structuredContent: { confirmation: { status: 'declined', via: 'elicitation', action: pv.action, destinations: pv.destinations } },
        };
      } catch (e) { formNote = `The confirmation form could not be shown (${String((e && e.message) || e).slice(0, 120)}), so this preview carries a code instead.`; }
    }
    const { code, expiresAt } = issueCode({ tool, owner: who, mac, destKey: pv.destKey, now: now() });
    const head = refused ? `${refused} A new preview follows.` : 'PREVIEW ONLY. Nothing has been published, sent or changed.';
    const tail = `Confirmation code: ${code} (single use, valid 10 minutes, for exactly this content and these destinations). The action runs only when this tool is called again with the same arguments plus confirmationCode "${code}", which is for after the user has seen this preview and approved it. Any change to the content or destination needs a new preview.`;
    return {
      content: [{ type: 'text', text: [head, formNote, pv.text, tail].filter(Boolean).join('\n\n') }],
      structuredContent: { confirmation: { status: refused ? 'refused_new_preview' : 'preview', code, expiresAt, action: pv.action, destinations: pv.destinations } },
    };
  };
  try { gated._hermosoTool = handler && handler._hermosoTool; gated._hermosoConfirmGate = tool; } catch {}
  return gated;
}
