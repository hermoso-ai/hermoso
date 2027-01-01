import { connectLinksText } from './connect-links.mjs';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { GEIST_LATIN_WOFF2_B64 } from './geist-font.mjs';

export const CHATGPT_EXT_ENV = 'HERMOSO_CHATGPT_EXT';
export const LIBRARY_APP_MIME = 'text/html;profile=mcp-app';
export const EXT_HOME_TOOL = 'open_hermoso_home';
export const EXT_ENTRY_TOOL = 'open_library';
export const EXT_DATA_TOOL = 'library_app_data';
export const EXT_CONCEPTS_TOOL = 'show_ad_concepts';
export const EXT_RESULTS_TOOL = 'show_ad_results';
export const EXT_BRIEF_TOOL = 'open_ad_brief';
export const EXT_SETUP_TOOL = 'set_up_hermoso';
export const EXT_SETTINGS_READ_TOOL = 'read_hermoso_settings';
export const EXT_SETTINGS_UPDATE_TOOL = 'update_hermoso_settings';
export const EXT_MENTIONS_TOOL = 'search_hermoso_items';
export const EXT_RESCHEDULE_TOOL = 'reschedule_post_from_calendar';
export const EXT_CANCEL_TOOL = 'cancel_post_from_calendar';
export const EXT_DRAFT_TOOL = 'draft_brand_from_setup';
export const EXT_RENDER_TOOL = 'render_concept_from_app';
export const EXT_SCHEDULE_TOOL = 'schedule_post_from_app';
export const EXT_ADS_STATUS_TOOL = 'set_campaign_status_from_app';
export const EXT_CALENDAR_TOOL = 'show_calendar';
export const EXT_ADS_TOOL = 'show_ads_dashboard';
export const EXT_RETRY_TOOL = 'retry_post_from_calendar';
export const EXT_DASH_TOOLS = Object.freeze([EXT_CALENDAR_TOOL, EXT_ADS_TOOL]);
export const EXT_TOOL_NAMES = Object.freeze([EXT_HOME_TOOL, EXT_ENTRY_TOOL, EXT_DATA_TOOL, EXT_CONCEPTS_TOOL, EXT_RESULTS_TOOL, EXT_BRIEF_TOOL, EXT_SETUP_TOOL, EXT_SETTINGS_READ_TOOL, EXT_SETTINGS_UPDATE_TOOL, EXT_MENTIONS_TOOL, EXT_RESCHEDULE_TOOL, EXT_CANCEL_TOOL, EXT_DRAFT_TOOL, EXT_RENDER_TOOL, EXT_SCHEDULE_TOOL, EXT_ADS_STATUS_TOOL, EXT_CALENDAR_TOOL, EXT_ADS_TOOL, EXT_RETRY_TOOL]);
export const EXT_APP_ONLY_TOOLS = Object.freeze([EXT_DATA_TOOL, EXT_MENTIONS_TOOL, EXT_RESCHEDULE_TOOL, EXT_CANCEL_TOOL, EXT_DRAFT_TOOL, EXT_RENDER_TOOL, EXT_SCHEDULE_TOOL, EXT_ADS_STATUS_TOOL, EXT_RETRY_TOOL]);
export const EXT_APP_TOOLS = Object.freeze([EXT_HOME_TOOL, EXT_ENTRY_TOOL, EXT_CONCEPTS_TOOL, EXT_RESULTS_TOOL, EXT_BRIEF_TOOL, EXT_SETUP_TOOL, EXT_CALENDAR_TOOL, EXT_ADS_TOOL]);
export const EXT_SECTIONS = Object.freeze(['library', 'jobs', 'brands', 'calendar', 'brand', 'connectors', 'creators', 'products', 'prefs', 'ads', 'adsReport', 'adsTop']);
export const EXT_VIEWS = Object.freeze(['home', 'library', 'jobs', 'calendar', 'ads', 'create', 'setup', 'concepts', 'results']);

const firstOf = (...v) => v.find((x) => x != null && x !== '');
export const ADS_PLATFORMS = Object.freeze({
  meta: { provider: 'meta', label: 'Meta',
    accounts: { tool: 'list_meta_pages', args: {}, pick: (d) => (d.adAccounts || []).map((a) => ({ id: `act_${String(a.accountId || a.id || '').replace(/^act_/, '')}`, name: a.name || '' })) },
    list: { tool: 'list_meta_ads', args: (acc) => ({ adAccountId: acc.id, level: 'campaign', limit: 50 }), rows: (d) => d.items },
    status: { tool: 'set_meta_campaign_status', args: (acc, id, on) => ({ campaignId: id, status: on ? 'ACTIVE' : 'PAUSED', confirm: true }) } },
  google_ads: { provider: 'google_ads', label: 'Google Ads',
    accounts: { tool: 'list_google_ads_campaigns', args: {}, pick: (d) => (d.accounts || []).map((a) => ({ id: String(a.customerId || a.id || ''), name: a.name || '' })) },
    list: { tool: 'list_google_ads_campaigns', args: (acc) => ({ customerId: acc.id, limit: 50 }), rows: (d) => d.campaigns, window: 'last 30 days' },
    status: { tool: 'set_google_ads_status', args: (acc, id, on) => ({ customerId: acc.id, level: 'campaign', campaignId: id, status: on ? 'ENABLED' : 'PAUSED', confirm: true }) } },
  microsoft_ads: { provider: 'microsoft_ads', label: 'Microsoft Advertising',
    accounts: { tool: 'list_microsoft_ads_campaigns', args: {}, pick: (d) => (d.accounts || []).map((a) => ({ id: String(a.accountId || a.id || ''), name: a.name || '' })) },
    list: { tool: 'list_microsoft_ads_campaigns', args: (acc) => ({ accountId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_microsoft_ads_status', args: (acc, id, on) => ({ accountId: acc.id, level: 'campaign', campaignId: id, status: on ? 'Active' : 'Paused', confirm: true }) } },
  linkedin: { provider: 'linkedin', label: 'LinkedIn Ads',
    accounts: { tool: 'list_linkedin_ads_campaigns', args: {}, pick: (d) => (d.accounts || []).map((a) => ({ id: String(a.id || ''), name: a.name || '' })) },
    list: { tool: 'list_linkedin_ads_campaigns', args: (acc) => ({ adAccountId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_linkedin_ads_status', args: (acc, id, on) => ({ adAccountId: acc.id, level: 'campaign', campaignId: id, status: on ? 'ACTIVE' : 'PAUSED', confirm: true }) } },
  tiktok_ads: { provider: 'tiktok_ads', label: 'TikTok Ads',
    accounts: { tool: 'list_tiktok_ads_accounts', args: {}, pick: (d) => (d.advertisers || []).map((a) => ({ id: String(a.advertiserId || a.id || ''), name: a.name || '' })) },
    list: { tool: 'list_tiktok_ads_campaigns', args: (acc) => ({ advertiserId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_tiktok_ads_status', args: (acc, id, on) => ({ advertiserId: acc.id, level: 'campaign', ids: [id], status: on ? 'ENABLE' : 'DISABLE', confirm: true }) } },
  snapchat_ads: { provider: 'snapchat_ads', label: 'Snapchat Ads',
    accounts: { tool: 'list_snapchat_ads_accounts', args: {}, pick: (d) => (d.adAccounts || []).map((a) => ({ id: String(a.adAccountId || a.id || ''), name: a.name || '' })) },
    list: { tool: 'list_snapchat_ads_campaigns', args: (acc) => ({ adAccountId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_snapchat_ads_status', args: (acc, id, on) => ({ adAccountId: acc.id, level: 'campaign', ids: [id], status: on ? 'ACTIVE' : 'PAUSED', confirm: true }) } },
  pinterest_ads: { provider: 'pinterest_ads', label: 'Pinterest Ads',
    accounts: { tool: 'list_pinterest_ads_campaigns', args: {}, pick: (d) => (d.accounts || []).map((a) => ({ id: String(a.adAccountId || a.id || ''), name: a.name || '' })) },
    list: { tool: 'list_pinterest_ads_campaigns', args: (acc) => ({ adAccountId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_pinterest_ads_status', args: (acc, id, on) => ({ adAccountId: acc.id, level: 'campaign', campaignId: id, status: on ? 'ACTIVE' : 'PAUSED', confirm: true }) } },
  reddit_ads: { provider: 'reddit_ads', label: 'Reddit Ads',
    accounts: { tool: 'list_reddit_ads_campaigns', args: {}, pick: (d) => (d.accounts || []).map((a) => ({ id: String(a.id || a.adAccountId || ''), name: a.name || '' })) },
    list: { tool: 'list_reddit_ads_campaigns', args: (acc) => ({ adAccountId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_reddit_ads_status', args: (acc, id, on) => ({ adAccountId: acc.id, kind: 'campaign', id, status: on ? 'ACTIVE' : 'PAUSED', confirm: true }) } },
  x_ads: { provider: 'x_ads', label: 'X Ads',
    accounts: { tool: 'list_x_ads_accounts', args: {}, pick: (d) => (d.accounts || []).map((a) => ({ id: String(a.id || a.accountId || ''), name: a.name || '' })) },
    list: { tool: 'list_x_ads_campaigns', args: (acc) => ({ accountId: acc.id }), rows: (d) => d.campaigns },
    status: { tool: 'set_x_ads_status', args: (acc, id, on) => ({ accountId: acc.id, campaignId: id, status: on ? 'ACTIVE' : 'PAUSED', confirm: true }) } },
  openai_ads: { provider: 'openai_ads', label: 'ChatGPT Ads', accounts: null,
    list: { tool: 'list_openai_ads_campaigns', args: () => ({}), rows: (d) => d.campaigns, account: (d) => (d.account ? { id: String(d.account.id || ''), name: d.account.brandName || d.account.name || '' } : null) },
    status: { tool: 'set_openai_ads_status', args: (acc, id, on) => ({ level: 'campaign', campaignId: id, status: on ? 'active' : 'paused', confirm: true }) } },
  applovin_ads: { provider: 'applovin_ads', label: 'AppLovin Ads', accounts: null,
    list: { tool: 'list_applovin_ads_campaigns', args: () => ({}), rows: (d) => d.campaigns },
    status: { tool: 'set_applovin_ads_status', args: (acc, id, on) => ({ level: 'campaign', campaignId: id, status: on ? 'LIVE' : 'PAUSED', confirm: true }) } },
  apple_ads: { provider: 'apple_ads', label: 'Apple Ads', accounts: null,
    list: { tool: 'list_apple_ads_campaigns', args: () => ({}), rows: (d) => d.campaigns },
    status: { tool: 'set_apple_ads_status', args: (acc, id, on) => ({ level: 'campaign', id, status: on ? 'ENABLED' : 'PAUSED', confirm: true }) } },
});
export const ADS_STATUS_TOOLS = Object.freeze(Object.values(ADS_PLATFORMS).map((p) => p.status.tool));
export const EXT_DELEGATES = Object.freeze({
  [EXT_RESCHEDULE_TOOL]: 'reschedule_post', [EXT_CANCEL_TOOL]: 'cancel_scheduled', [EXT_DRAFT_TOOL]: 'draft_brand',
  [EXT_SCHEDULE_TOOL]: 'schedule_post',
  [EXT_RENDER_TOOL]: Object.freeze(['plan_ad', 'render_ad', 'generate_image']),
  [EXT_ADS_STATUS_TOOL]: ADS_STATUS_TOOLS,
  [EXT_RETRY_TOOL]: 'retry_scheduled',
});
const ACTIVE_RE = /^(active|enabled?|running|delivering|serving|live)$/i;
const PAUSED_RE = /^(paused|disabled?|campaign_paused|on_hold)$/i;
const money = (n, cur, usd) => (Number.isFinite(+n) ? (usd ? `$${+n}` : `${+n}${cur ? ' ' + cur : ''}`) : '');
export function adRow(c, currency = '', window = '') {
  if (!c || typeof c !== 'object') return null;
  const id = String(firstOf(c.id, c.campaign_id, c.campaignId) ?? '');
  if (!id) return null;
  const setTo = String(firstOf(c.configured_status, c.operation_status, c.status, c.effective_status, c.displayStatus) ?? '');
  const shown = String(firstOf(c.effective_status, c.summaryStatus, c.displayStatus, c.status, c.configured_status, c.operation_status) ?? '');
  const state = ACTIVE_RE.test(setTo) ? 'active' : PAUSED_RE.test(setTo) ? 'paused' : 'other';
  const cur = c.currency || currency || '';
  const daily = c.dailyBudgetUsd != null ? money(c.dailyBudgetUsd, '', true) : c.dailyBudget != null ? money(c.dailyBudget, cur) : c.dailyBudgetAmount?.amount != null ? money(c.dailyBudgetAmount.amount, c.dailyBudgetAmount.currency || cur) : '';
  const total = !daily && c.lifetimeBudget != null ? money(c.lifetimeBudget, cur) : '';
  const m = c.metrics && typeof c.metrics === 'object' ? c.metrics : null;
  const results = m ? [m.costUsd != null && Number.isFinite(+m.costUsd) ? `$${(+m.costUsd).toFixed(2)} spent` : '', m.clicks != null ? `${m.clicks} clicks` : '', m.conversions != null ? `${m.conversions} conversions` : ''].filter(Boolean).join(' · ') : '';
  return { id, name: clip(firstOf(c.name, c.campaign_name, c.title) || id, 90), status: humanize(String(shown).toLowerCase()), state, budget: daily ? `${daily} a day` : total ? `${total} total` : '', results: results && window ? `${results} (${window})` : results };
}
const PANEL_VIEWS = ['library', 'jobs', 'calendar'];
export const EXT_PREFS_KEY = 'hermoso.chatgpt.prefs.v1';
export const EXT_SETTINGS_CAPABILITY = Object.freeze({ readTool: EXT_SETTINGS_READ_TOOL, updateTool: EXT_SETTINGS_UPDATE_TOOL });

export const chatgptExtAsked = (v) => /^(1|true|on|yes)$/i.test(String(Array.isArray(v) ? v[0] : (v ?? '')).trim());
export const chatgptExtOn = ({ env = process.env, asked, widgetHost } = {}) =>
  !!widgetHost && String(env?.[CHATGPT_EXT_ENV] ?? '').trim() === '1' && chatgptExtAsked(asked);
export const CHATGPT_EXT_PUBLISHED_ENV = 'HERMOSO_CHATGPT_EXT_PUBLISHED';
export const CHATGPT_NO_HOME_ENV = 'HERMOSO_CHATGPT_NO_HOME';
export const chatgptNoHome = ({ env = process.env, host = 'chatgpt' } = {}) => { const v = String(env?.[CHATGPT_NO_HOME_ENV] ?? '').trim().toLowerCase(); return host !== 'chatgpt' ? '' : v === '1' || v === 'all' ? v : ''; };
export const chatgptExtRequested = ({ env = process.env, asked, app } = {}) =>
  chatgptExtAsked(asked) || (!app && String(env?.[CHATGPT_EXT_PUBLISHED_ENV] ?? '').trim() === '1');
export const CLAUDE_APP_ENV = 'HERMOSO_CLAUDE_APP';
export const CLAUDE_APP_HOST_RE = /claude-?ai\b/i;
export const CLAUDE_APP_UA_RE = /^Claude-User\b/i;
export const claudeAppHost = ({ client, ua } = {}) =>
  CLAUDE_APP_HOST_RE.test(String(client ?? '')) || CLAUDE_APP_HOST_RE.test(String(ua ?? '')) || CLAUDE_APP_UA_RE.test(String(ua ?? ''));
export const claudeAppScopeBlocks = ({ app, directory } = {}) => !!(directory || (app && app !== 'create'));
export const CREATE_APP_TOOLS = Object.freeze(['show_ad_results', 'library_app_data', 'schedule_post_from_app']);
export const claudeAppOn = ({ env = process.env, client, ua, widgetHost, scoped } = {}) =>
  !widgetHost && !scoped && String(env?.[CLAUDE_APP_ENV] ?? '').trim() === '1' && claudeAppHost({ client, ua });

const ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20" fill="none">'
  + '<g stroke="currentColor" stroke-width="1.33">'
  + [0, 45, 90, 135].map((r) => `<ellipse cx="10" cy="6" rx="2.6" ry="5.2" transform="rotate(${r} 10 10)"/>`).join('')
  + '</g><circle cx="10" cy="10" r="1.3" fill="currentColor"/></svg>';
export const APP_MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512"><rect x="0" y="0" width="100" height="100" rx="24" fill="#FC734D"></rect><g transform="translate(20,20) scale(0.6)"><g fill="#FFFFFF" fill-opacity="0.94"><ellipse cx="50" cy="30" rx="13" ry="27" transform="rotate(0 50 50)"></ellipse><ellipse cx="50" cy="30" rx="13" ry="27" transform="rotate(45 50 50)"></ellipse><ellipse cx="50" cy="30" rx="13" ry="27" transform="rotate(90 50 50)"></ellipse><ellipse cx="50" cy="30" rx="13" ry="27" transform="rotate(135 50 50)"></ellipse></g><circle cx="50" cy="50" r="9" fill="#FC734D"></circle></g></svg>';
export const ENTRY_ICON = Object.freeze({ src: 'data:image/svg+xml;base64,' + Buffer.from(ICON_SVG).toString('base64'), mimeType: 'image/svg+xml', sizes: ['any'] });

const APP_STYLE = String.raw`<style>
@font-face{font-family:'Geist';font-style:normal;font-weight:400 700;font-display:swap;src:url(data:font/woff2;base64,%%GEIST%%) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
:root{color-scheme:light dark;
 --bg:var(--color-background-primary,light-dark(#fff,#181818));
 --fg:var(--color-text-primary,light-dark(#1a1c1f,#fff));
 --muted:var(--color-text-secondary,light-dark(rgba(26,28,31,.68),rgba(255,255,255,.62)));
 --line:var(--color-border-secondary,light-dark(rgba(26,28,31,.1),rgba(255,255,255,.12)));
 --card:color-mix(in oklab,var(--fg) 5%,var(--bg));
 --card2:color-mix(in oklab,var(--fg) 9%,var(--bg));
 --accent:light-dark(#BE4420,#FC734D);
 --accent-ink:light-dark(#BE4420,#FF8A68);
 --accent-bg:light-dark(#FFECE6,#2A1712);
 --btn-bg:light-dark(#02070A,#F5F7F8);
 --btn-fg:light-dark(#ffffff,#02070A);
 --ring:light-dark(rgba(10,10,10,.22),rgba(250,250,250,.28));
 --ok:var(--color-text-success,light-dark(#118a3e,#62d38d));
 --warn:var(--color-text-warning,light-dark(#b8450a,#ff8549));
 --danger:light-dark(#b42318,#ff7b72);
 --radius:var(--border-radius-lg,12px);
 --cta:#FC734D;--cta-ink:#02070A;
 --media:#0b0d10;
 --shadow:0 1px 2px light-dark(rgba(10,12,16,.08),rgba(0,0,0,.4));
 --lift:0 1px 2px light-dark(rgba(10,12,16,.04),rgba(0,0,0,.25));
 --cur:var(--cursor-interaction,pointer)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 'Geist',var(--font-sans,-apple-system,system-ui,"Segoe UI",Roboto,sans-serif);-webkit-font-smoothing:antialiased}
button,select,input,textarea{font:inherit;color:inherit}
button,select{cursor:var(--cur)}
button:focus-visible,select:focus-visible,input:focus-visible,textarea:focus-visible,.tile:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.top{display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid var(--line);flex-wrap:wrap;position:sticky;top:0;z-index:4;background:var(--bg)}
.brand{min-width:0;flex:none;max-width:34%;font-weight:600}
.bsw{position:relative;display:inline-flex;align-items:center;gap:8px;max-width:100%;height:34px;padding:0 10px 0 5px;border-radius:10px;font-weight:600}
.bsw.multi:hover{background:var(--card)}
.bsw .bm{flex:none;width:24px;height:24px;border-radius:7px;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;background:var(--card2);color:var(--accent)}
.bsw .bm img{width:100%;height:100%;object-fit:contain;background:#fff}.bsw .bm svg{width:24px;height:24px}
.bsw .bn{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bsw .chev{flex:none;color:var(--muted);display:inline-flex}.bsw .chev svg{width:14px;height:14px}
.bsw select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:var(--cur);font-size:16px}
.bsw:focus-within{outline:2px solid var(--accent);outline-offset:1px}
.tabs{display:flex;gap:2px;flex:1;min-width:0;justify-content:center;flex-wrap:wrap}
.tright{display:flex;align-items:center;gap:2px;flex:none;margin-left:auto}
.bal{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 10px;border-radius:999px;font-size:12.5px;font-weight:600;color:var(--fg);background:var(--card);border:1px solid var(--line);margin-right:4px;font-variant-numeric:tabular-nums;white-space:nowrap}
.bal i{width:7px;height:7px;border-radius:2px;background:var(--cta);transform:rotate(45deg)}
@media (max-width:660px){.brand{max-width:none;flex:1}.tabs{order:3;justify-content:flex-start;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -12px;padding:0 12px;width:calc(100% + 24px);flex:none;-webkit-mask-image:linear-gradient(90deg,#000 85%,transparent);mask-image:linear-gradient(90deg,#000 85%,transparent)}.tabs::-webkit-scrollbar{display:none}.tab{flex:none}.bal{margin-right:0}}
.tab{border:0;background:transparent;color:var(--muted);border-radius:8px;height:32px;padding:0 11px;font-weight:500}
@media (min-width:661px) and (max-width:719px){.tabs{flex-wrap:nowrap;gap:0}.tab{padding:0 clamp(5px,calc((100vw - 500px)/22),9px);white-space:nowrap}.brand{max-width:clamp(84px,calc(100vw - 510px),170px)}.bal{margin-right:0;padding:0 8px}}
.tab:hover{color:var(--fg);background:var(--card)}
.tab[aria-selected=true]{color:var(--fg);background:var(--card2)}
.btn,.seg button,.chip{border:1px solid var(--ring);background:transparent;color:var(--fg);border-radius:999px;padding:4px 11px}
.seg button[aria-pressed=true]{background:var(--fg);color:var(--bg);border-color:var(--fg)}
.btn.primary{background:var(--btn-bg);border-color:var(--btn-bg);color:var(--btn-fg);font-weight:600}
.btn.danger{color:var(--danger);border-color:color-mix(in oklab,var(--danger) 45%,transparent)}
.btn:disabled{opacity:.5;cursor:default}
.icon{border:0;background:transparent;width:32px;height:32px;padding:0;border-radius:8px;color:var(--muted);display:inline-flex;align-items:center;justify-content:center}
.icon svg{width:18px;height:18px}.icon:hover{color:var(--fg)}
.icon:hover{background:var(--card)}
.cardhead{display:flex;align-items:baseline;gap:8px;padding:10px 12px 0}
.cardhead b{font-size:15px}.cardhead span{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
main{padding:12px}
.note{color:var(--muted);padding:16px 4px;text-align:center}
.note.err{color:var(--warn)}
.note.left{text-align:left;padding:6px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:10px;grid-auto-flow:row dense}
.grid>.detail{grid-column:1/-1;margin-top:0}
.tile{position:relative;border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;background:var(--card);aspect-ratio:1/1;padding:0;cursor:var(--cur)}
.tile img{width:100%;height:100%;object-fit:cover;display:block}
.tile .ph{display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:12px;padding:6px;text-align:center}
.tile .badge{position:absolute;left:6px;bottom:6px;background:rgba(0,0,0,.62);color:#fff;border-radius:6px;font-size:11px;padding:1px 6px}
.tile.sel{outline:2px solid var(--accent);outline-offset:-2px}
.tile .chk{position:absolute;right:6px;top:6px;background:var(--btn-bg);color:var(--btn-fg);border-radius:999px;font-size:11px;padding:1px 7px}
.tile .bar{position:absolute;left:8px;right:8px;bottom:8px;margin:0}
.detail{margin-top:12px;border:1px solid var(--line);border-radius:var(--radius);padding:10px;background:var(--card)}
.detail .media{display:flex;justify-content:center;background:rgba(0,0,0,.04);border-radius:8px;overflow:hidden}
.detail img,.detail video{max-width:100%;max-height:52vh;display:block}
.meta{color:var(--muted);font-size:12px;margin:8px 0}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.list{display:flex;flex-direction:column;gap:8px}
.item{display:flex;gap:10px;align-items:center;border:1px solid var(--line);border-radius:var(--radius);padding:8px;background:var(--card)}
.item img{width:48px;height:48px;object-fit:cover;border-radius:8px;flex:none}
.item .t{font-weight:600}.s{color:var(--muted);font-size:12px}
.grow{flex:1;min-width:0}
.bar{height:4px;background:var(--line);border-radius:4px;overflow:hidden;margin-top:6px}.bar i{display:block;height:100%;background:var(--accent)}
.bar i.busy{width:35%;animation:busy 1.4s ease-in-out infinite}
@keyframes busy{0%{margin-left:-35%}100%{margin-left:100%}}
@media (prefers-reduced-motion:reduce){.bar i.busy{animation:none;width:100%;opacity:.5}}
h2{font-size:17px;margin:4px 0 10px}
h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin:16px 0 6px}
.hero{max-width:680px;margin:18px auto 6px;text-align:center}
.hero .logo{color:var(--accent);display:inline-flex}.hero .logo svg{width:34px;height:34px}
.hero h1{font-size:21px;margin:8px 0 14px;font-weight:650}
.composer{position:relative;text-align:left;border:1px solid var(--line);border-radius:18px;background:var(--card);padding:10px 10px 8px}
.composer textarea{width:100%;border:0;background:transparent;resize:none;outline:none;min-height:44px;max-height:180px;padding:2px 4px}
.crow{display:flex;align-items:center;gap:8px}
.send{margin-left:auto;width:32px;height:32px;border-radius:999px;border:0;background:var(--fg);color:var(--bg);font-weight:700}
.send:disabled{opacity:.35;cursor:default}
.mchips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.mchip{display:inline-flex;align-items:center;gap:6px;background:var(--accent-bg);color:var(--accent-ink);border-radius:999px;padding:2px 4px 2px 8px;font-size:12px;max-width:100%}
.mchip img{width:18px;height:18px;border-radius:5px;object-fit:cover}
.mchip button{border:0;background:transparent;color:inherit;padding:0 4px}
.menu{position:absolute;left:8px;right:8px;top:100%;margin-top:4px;z-index:5;background:var(--bg);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.18);max-height:260px;overflow:auto;padding:4px}
.menu button{display:flex;gap:8px;align-items:center;width:100%;text-align:left;border:0;background:transparent;padding:6px 8px;border-radius:8px}
.menu button[aria-selected=true],.menu button:hover{background:var(--card2)}
.menu img,.menu .sq{width:26px;height:26px;border-radius:6px;object-fit:cover;flex:none;background:var(--card2)}
.menu .k{color:var(--muted);font-size:11px;margin-left:auto}
.quick{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:12px 0 4px}
.chip{font-size:13px;background:var(--card)}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}@media (min-width:640px){.cards{grid-template-columns:repeat(4,minmax(0,1fr))}}@media (max-width:639px){.cards>:last-child:nth-child(odd){grid-column:1/-1}}
.ccard{display:flex;flex-direction:column;gap:6px;margin:14px 0 4px;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);padding:12px}
.ccard .row{margin-top:4px}
.field{margin:12px 0}
.field>label,.flabel{display:block;font-weight:600;margin-bottom:6px}
.field textarea,.field input[type=text],.field input[type=datetime-local],select.in{width:100%;border:1px solid var(--line);border-radius:10px;background:var(--bg);padding:8px 10px}
.seg{display:inline-flex;gap:4px;flex-wrap:wrap}
.pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:8px}
.pick .tile{aspect-ratio:1/1}
.pick .tile .ph{font-size:11px}
.pick .tile[aria-pressed=true]{outline:2px solid var(--accent);outline-offset:-2px}
.pick .cap{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(transparent,rgba(0,0,0,.65));color:#fff;font-size:10px;padding:10px 5px 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
dl.sum{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:8px 0}
dl.sum dt{color:var(--muted)}dl.sum dd{margin:0;min-width:0;overflow-wrap:anywhere}
dl.sum img{width:40px;height:40px;object-fit:cover;border-radius:8px;vertical-align:middle;margin-right:6px}
.steps{display:flex;gap:6px;margin:0 0 12px;flex-wrap:wrap}
.steps span{font-size:12px;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:2px 10px}
.steps span.on{color:var(--bg);background:var(--fg);border-color:var(--fg)}
.bcard{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--line);border-radius:var(--radius);padding:12px;background:var(--card)}
.bcard img{width:56px;height:56px;object-fit:contain;border-radius:10px;background:#fff;flex:none}
.pill{display:inline-block;font-size:11px;border-radius:999px;padding:1px 8px;border:1px solid var(--line);color:var(--muted)}
.pill.on{color:var(--ok);border-color:color-mix(in oklab,var(--ok) 45%,transparent)}
.pill.warn{color:var(--warn);border-color:color-mix(in oklab,var(--warn) 45%,transparent)}
.concept{border:1px solid var(--line);border-radius:var(--radius);background:var(--card);padding:12px;margin-bottom:10px}
.concept .n{display:inline-flex;width:22px;height:22px;border-radius:999px;background:var(--fg);color:var(--bg);font-size:12px;font-weight:700;align-items:center;justify-content:center;margin-right:6px}
.concept .ttl{font-weight:650}
.concept .hl{margin:6px 0 2px;font-weight:600}
.concept .vis{color:var(--muted);font-size:12px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-top:4px}
.confirm{margin-top:10px;border-top:1px solid var(--line);padding-top:10px}
.confirm select{border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:3px 6px}
.week{display:flex;flex-direction:column;gap:8px}
@media (min-width:760px){.week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}.day{min-height:180px}}
.day{border:1px solid var(--line);border-radius:10px;padding:6px;background:var(--card);min-width:0}
.day.past{opacity:.6}
.day.drop{outline:2px dashed var(--accent);outline-offset:-2px}
.day .dh{font-size:12px;color:var(--muted);margin-bottom:6px;display:flex;justify-content:space-between}
.day .dh b{color:var(--fg)}
.post{display:block;width:100%;text-align:left;border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:6px;margin-bottom:6px;cursor:grab}
.post.ro{cursor:var(--cur)}
.post .pt{font-weight:600;font-size:12px}.post .pc{font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.post img{width:100%;height:56px;object-fit:cover;border-radius:6px;margin-top:4px;display:block}
.post.open{outline:2px solid var(--accent);outline-offset:-2px}
.wkbar{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.wkbar b{margin-right:auto}
.modal{position:fixed;inset:0;background:rgba(0,0,0,.42);display:flex;align-items:center;justify-content:center;padding:16px;z-index:20}
.modal[hidden]{display:none}
.mbox{background:var(--bg);color:var(--fg);border-radius:16px;max-width:420px;width:100%;padding:16px;box-shadow:0 18px 50px rgba(0,0,0,.3)}
.mbox h4{margin:0 0 6px;font-size:16px}
.mbox p{margin:0 0 14px;color:var(--muted)}
.mbox textarea{width:100%;margin:0 0 14px;max-height:180px;border:1px solid var(--line);border-radius:10px;background:var(--bg);padding:8px 10px;resize:none}
.mbox .row{justify-content:flex-end}
.toast{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);background:var(--fg);color:var(--bg);border-radius:999px;padding:6px 14px;font-size:13px;z-index:30;max-width:90%}
.toast[hidden]{display:none}
.notices{display:flex;flex-direction:column;gap:4px;margin-top:10px}
.notice{display:flex;gap:7px;align-items:flex-start;font-size:12px;color:var(--muted);text-align:left}
.notice .ni{flex:none;width:15px;height:15px;border-radius:999px;border:1px solid currentColor;font-size:9px;line-height:13px;text-align:center;font-weight:700;font-style:normal;margin-top:1px}
body.modal-open main{min-height:300px}
body.full{padding:var(--sa-t,0px) var(--sa-r,0px) var(--sa-b,0px) var(--sa-l,0px)}
body.full .modal{padding:calc(16px + var(--sa-t,0px)) calc(16px + var(--sa-r,0px)) calc(16px + var(--sa-b,0px)) calc(16px + var(--sa-l,0px))}
body.full .toast{bottom:calc(14px + var(--sa-b,0px))}
.modal.at{align-items:flex-start;padding-top:0;padding-bottom:0}
.schedt{position:relative;display:flex;align-items:center;gap:10px}.aim{position:absolute;left:0;top:-72px;width:1px;height:130px;pointer-events:none}.schedt img,.schedt .ph{flex:none;width:52px;height:52px;border-radius:8px;object-fit:cover;background:var(--card2)}
main.home{max-width:1180px;margin:0 auto;padding:0 16px 28px}
.hx{position:relative;max-width:760px;margin:0 auto;padding:34px 0 4px;text-align:center}
.hx:before{content:"";position:absolute;left:50%;top:-30px;width:min(760px,100%);height:300px;transform:translateX(-50%);background:radial-gradient(closest-side at 40% 50%,color-mix(in oklab,var(--cta) 15%,transparent),transparent 72%),radial-gradient(closest-side at 68% 58%,color-mix(in oklab,#0297DE 9%,transparent),transparent 72%);pointer-events:none;z-index:0}
.hx>*{position:relative;z-index:1}
.hx .hm{display:inline-flex;color:var(--accent);margin-bottom:10px}.hx .hm svg{width:30px;height:30px}
.hx h1{font-size:32px;line-height:1.12;letter-spacing:-.025em;font-weight:700;margin:0 0 8px;text-wrap:balance}
.hx p.lead{margin:0 0 20px;color:var(--muted);font-size:14.5px}
.cmp{position:relative;text-align:left;border:1px solid var(--line);border-radius:20px;background:light-dark(#fff,color-mix(in oklab,var(--fg) 6%,var(--bg)));box-shadow:0 14px 34px -14px light-dark(rgba(10,12,16,.16),rgba(0,0,0,.7));padding:12px 12px 10px;transition:border-color .15s,box-shadow .15s}
.cmp:focus-within{border-color:color-mix(in oklab,var(--cta) 55%,var(--line));box-shadow:0 0 0 3px color-mix(in oklab,var(--cta) 16%,transparent),0 14px 34px -14px light-dark(rgba(10,12,16,.16),rgba(0,0,0,.7))}
.cmp textarea{display:block;width:100%;border:0;background:transparent;resize:none;outline:none;min-height:56px;max-height:200px;padding:4px 6px;font-size:15px;line-height:1.5}
.cmp textarea:focus-visible{outline:none}
.cmp textarea::placeholder{color:var(--muted)}
.cmp .mchips{padding:0 4px}
.cmp .crow{display:flex;align-items:center;gap:10px;margin-top:6px}
.plus{flex:none;width:36px;height:36px;border-radius:999px;border:1px solid var(--ring);background:transparent;color:var(--fg);display:inline-flex;align-items:center;justify-content:center;padding:0}
.plus:hover{background:var(--card)}.plus svg{width:18px;height:18px}
.hint{color:var(--muted);font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.go{margin-left:auto;flex:none;height:36px;border:0;border-radius:999px;background:var(--cta);color:var(--cta-ink);font-weight:650;padding:0 14px 0 16px;display:inline-flex;align-items:center;gap:6px;box-shadow:0 1px 0 rgba(255,255,255,.35) inset,0 4px 12px -4px color-mix(in oklab,var(--cta) 80%,transparent)}
.go svg{width:16px;height:16px}.go:hover{filter:brightness(1.05)}.go:active{transform:translateY(1px)}
.sec{margin:34px 0 0}
.sh{display:flex;align-items:baseline;gap:10px;margin:0 0 12px}
.sh h2{font-size:16px;font-weight:650;letter-spacing:-.01em;margin:0}
.sh .sub{color:var(--muted);font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sh .more{margin-left:auto;flex:none;border:0;background:transparent;color:var(--muted);font-size:13px;font-weight:500;padding:0;display:inline-flex;align-items:center;gap:3px}
.sh .more:hover{color:var(--fg)}.sh .more svg{width:14px;height:14px}
.starts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media (min-width:640px){.starts{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}}
.scard{position:relative;display:block;aspect-ratio:4/5;border:0;border-radius:16px;overflow:hidden;padding:0;background:var(--media);color:#fff;text-align:left;box-shadow:var(--shadow);isolation:isolate}
.scard img,.scard video,.xt img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s cubic-bezier(.2,.7,.2,1)}
.scard video{opacity:0;transition:opacity .25s,transform .5s cubic-bezier(.2,.7,.2,1)}.scard.playing video{opacity:1}
.scard:hover img,.scard:hover video{transform:scale(1.035)}
.scard:after,.xt:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.2) 0,rgba(0,0,0,0) 26%,rgba(0,0,0,0) 46%,rgba(0,0,0,.86));z-index:1;pointer-events:none}
.scard .cap{position:absolute;left:14px;right:14px;bottom:13px;z-index:2;display:flex;flex-direction:column;gap:3px}
.scard .cap b{font-size:16px;font-weight:650;letter-spacing:-.01em;line-height:1.2}
.scard .cap span{font-size:12.5px;color:rgba(255,255,255,.84);line-height:1.3}
.scard .tag{position:absolute;left:12px;top:12px;z-index:2;display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:999px;background:rgba(0,0,0,.42);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font-size:11.5px;font-weight:600}
.scard .tag svg{width:12px;height:12px}
.scard .art{position:absolute;inset:0;background:radial-gradient(120% 80% at 20% 10%,color-mix(in oklab,var(--cta) 70%,#000),transparent 60%),radial-gradient(90% 70% at 90% 90%,#0297DE,transparent 60%),#11151b}
@media (max-width:420px){.scard{aspect-ratio:3/4}.scard .cap{left:11px;right:11px;bottom:10px}.scard .cap b{font-size:14.5px}.scard .cap span{display:none}}
.recent,.xgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
@media (min-width:640px){.recent,.xgrid{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}}
@media (min-width:900px){.recent,.xgrid{grid-template-columns:repeat(6,minmax(0,1fr))}}
.rt{position:relative;aspect-ratio:1/1;border:0;border-radius:12px;overflow:hidden;padding:0;background:var(--card2);color:var(--fg);box-shadow:var(--shadow)}
.rt img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .4s cubic-bezier(.2,.7,.2,1)}
.rt:hover img{transform:scale(1.04)}
.rt .ph{display:flex;align-items:center;justify-content:center;height:100%;color:var(--muted);font-size:12px}
.rt .vb{position:absolute;right:6px;bottom:6px;display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 7px 0 6px;border-radius:999px;background:rgba(0,0,0,.6);color:#fff;font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}
.rt .vb svg{width:9px;height:9px}
.rt.live{background:var(--media);color:#fff;text-align:left}
.rt.live .glow{position:absolute;inset:-40%;background:conic-gradient(from 0deg,transparent,color-mix(in oklab,var(--cta) 60%,transparent),transparent 40%,color-mix(in oklab,#0297DE 50%,transparent),transparent 75%);animation:spin 4s linear infinite;opacity:.6;filter:blur(18px)}
.rt.live .in{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:10px;background:linear-gradient(180deg,rgba(11,13,16,.15),rgba(11,13,16,.78))}
.rt.live .st{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600}
.rt.live .st i{width:7px;height:7px;border-radius:99px;background:var(--cta);animation:pulse 1.6s ease-out infinite}
.rt.live b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12.5px;line-height:1.3;font-weight:600}
.rt.live .pc{display:block;font-size:11px;color:rgba(255,255,255,.8);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rt.live .bar{background:rgba(255,255,255,.18);margin-top:7px}.rt.live .bar i{background:var(--cta)}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pulse{0%{box-shadow:0 0 0 0 color-mix(in oklab,var(--cta) 60%,transparent)}70%,100%{box-shadow:0 0 0 7px transparent}}
@media (prefers-reduced-motion:reduce){.rt.live .glow,.rt.live .st i{animation:none}.scard img,.rt img,.xt img{transition:none}}
.xt{position:relative;display:block;aspect-ratio:9/14;border:0;border-radius:12px;overflow:hidden;padding:0;background:var(--media);color:#fff;text-align:left;box-shadow:var(--shadow);isolation:isolate}
.xt:hover img{transform:scale(1.04)}
.xt .cap{position:absolute;left:9px;right:9px;bottom:8px;z-index:2;font-size:12px;font-weight:600;line-height:1.25}
.mgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@media (min-width:640px){.mgrid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}}
@media (min-width:900px){.mgrid{grid-template-columns:repeat(6,minmax(0,1fr))}}
.gcard{display:flex;align-items:center;gap:10px;min-width:0;text-align:left;border:1px solid var(--line);border-radius:14px;background:var(--bg);padding:11px 12px;cursor:var(--cur);color:var(--fg);box-shadow:var(--lift);transition:border-color .15s,background .15s}
.gcard:hover{border-color:var(--ring);background:var(--card)}
.gcard .mi{flex:none;width:34px;height:34px;border-radius:10px;background:var(--card2);color:var(--fg);display:inline-flex;align-items:center;justify-content:center;overflow:hidden}
.gcard .mi svg{width:18px;height:18px}.gcard .mi img{width:100%;height:100%;object-fit:contain;background:#fff}
.gcard .mt{min-width:0;display:flex;flex-direction:column}
.gcard b{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gcard .mt span{color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ccard{flex-direction:row;align-items:center;flex-wrap:wrap;gap:10px 14px;margin:18px 0 0;border-radius:16px;padding:14px 16px;background:color-mix(in oklab,var(--cta) 7%,var(--bg));border-color:color-mix(in oklab,var(--cta) 26%,var(--line))}
.ccard .ct{flex:1;min-width:200px;display:flex;flex-direction:column;gap:2px}
.ccard .row{margin-top:0}
.skel{border-radius:14px;background:linear-gradient(90deg,var(--card) 0,var(--card2) 50%,var(--card) 100%);background-size:200% 100%;animation:sk 1.2s ease-in-out infinite}
@keyframes sk{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.skel{animation:none}}
@media (max-width:560px){main.home{padding:0 12px 24px}.hx{padding-top:20px}.hx .hm{display:none}.hx h1{font-size:25px}.hx p.lead{font-size:13.5px;margin-bottom:14px}.hint{display:none}.sec{margin-top:26px}}
body.dashing main{padding:8px 12px 14px}
.cardhead{align-items:center}
.chc{margin-left:auto;display:inline-flex;gap:2px;flex:none}
.dash{display:flex;flex-direction:column;gap:10px;font-variant-numeric:tabular-nums}
.dash.busy .wk,.dash.busy .mg,.dash.busy .alist{opacity:.55;transition:opacity .2s}
.ctl{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ctl .rng{font-size:14px;font-weight:600;letter-spacing:-.01em;margin-left:4px;white-space:nowrap}
.seg2{display:inline-flex;padding:2px;border-radius:9px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line)}
.seg2 button{border:0;background:transparent;color:var(--muted);height:28px;padding:0 11px;border-radius:7px;font-size:13px;font-weight:500}
.seg2 button:hover{color:var(--fg)}
.seg2 button[aria-pressed=true]{background:var(--bg);color:var(--fg);box-shadow:0 0 0 1px var(--line),0 1px 2px light-dark(rgba(10,12,16,.06),rgba(0,0,0,.4))}
.navg{display:inline-flex;align-items:center;gap:2px}
.btn.sm{height:30px;padding:0 11px;font-size:13px;border-radius:8px;display:inline-flex;align-items:center;gap:4px}
.btn.sm svg{width:15px;height:15px}
.btn.back{padding-left:6px}
.spin{width:14px;height:14px;border-radius:99px;border:2px solid var(--line);border-top-color:var(--accent);animation:spin .8s linear infinite;flex:none}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chips .chip{height:28px;display:inline-flex;align-items:center;gap:4px;padding:0 11px;border-radius:8px;font-size:12.5px;background:transparent;border:0;box-shadow:inset 0 0 0 1px var(--line);color:var(--muted)}
.chips .chip:hover{color:var(--fg);box-shadow:inset 0 0 0 1px var(--ring)}
.chips .chip[aria-pressed=true]{color:var(--fg);background:var(--card2);box-shadow:inset 0 0 0 1px var(--ring)}
.chips .chip svg{width:14px;height:14px}
.sd{display:inline-block;width:7px;height:7px;border-radius:99px;flex:none;background:var(--muted)}
.s-scheduled .sd,.sd.s-scheduled,.s-held .sd,.sd.s-held,.s-moved .sd,.sd.s-moved{background:transparent;box-shadow:inset 0 0 0 1.5px var(--muted)}
.s-published .sd,.sd.s-published{background:var(--ok)}
.s-failed .sd,.sd.s-failed{background:var(--danger)}
.s-partial .sd,.sd.s-partial,.s-waiting .sd,.sd.s-waiting{background:var(--warn)}
.s-posting .sd,.sd.s-posting{background:var(--accent)}
.s-cancelled .sd,.sd.s-cancelled{background:var(--line)}
.wk{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.wd{min-width:0;min-height:168px;border-radius:10px;padding:6px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);display:flex;flex-direction:column;gap:6px}
.wd.past .wdh{opacity:.62}
.wd.today{box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--accent) 45%,var(--line))}
.wd.drop{box-shadow:inset 0 0 0 2px var(--accent)}
.wdh{display:flex;align-items:baseline;justify-content:space-between;padding:2px 2px 0;font-size:12px;color:var(--muted)}
.wdh b{font-size:13px;font-weight:600;color:var(--fg);min-width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border-radius:99px}
.wd.today .wdh b{background:var(--accent);color:#fff}
.cp{display:flex;flex-direction:column;gap:4px;width:100%;min-width:0;text-align:left;border:0;border-radius:8px;background:var(--bg);box-shadow:0 0 0 1px var(--line),0 1px 2px light-dark(rgba(10,12,16,.05),rgba(0,0,0,.35));padding:6px;cursor:grab;color:var(--fg)}
.cp.ro{cursor:var(--cur)}
.cp:hover{box-shadow:0 0 0 1px var(--ring)}
.cp.open{box-shadow:0 0 0 2px var(--accent)}
.cpt{display:flex;align-items:center;gap:5px;font-size:12px;font-weight:600;white-space:nowrap}
.cpi{display:block;position:relative;border-radius:6px;overflow:hidden;background:var(--card2);aspect-ratio:1/1;max-height:150px}
.cpi img{width:100%;height:100%;object-fit:contain;display:block}
.cpi .vt{position:absolute;right:4px;bottom:4px;width:18px;height:18px;border-radius:99px;background:rgba(0,0,0,.6);color:#fff;display:inline-flex;align-items:center;justify-content:center}.cpi .vt svg{width:10px;height:10px}
.cpn{font-size:11.5px;color:var(--fg);line-height:1.35;overflow-wrap:break-word}
.cpc{font-size:11.5px;color:var(--muted);line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cpa{font-size:11px;color:var(--muted);line-height:1.35;overflow-wrap:anywhere}
.s-failed.cp,.s-partial.cp{box-shadow:0 0 0 1px color-mix(in oklab,var(--danger) 40%,var(--line))}
.ad-day{display:flex;flex-direction:column;gap:6px}
.adh{font-size:12.5px;font-weight:600;color:var(--muted);display:flex;align-items:center;gap:6px;padding:4px 2px 0}
.ad-day.today .adh{color:var(--fg)}
.alist{display:flex;flex-direction:column;gap:6px}
.ar{display:flex;align-items:center;gap:10px;width:100%;min-width:0;text-align:left;border:0;border-radius:10px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);padding:8px 10px 8px 8px;color:var(--fg)}
.ar:hover{box-shadow:inset 0 0 0 1px var(--ring)}
.ari{flex:none;width:48px;height:48px;border-radius:8px;overflow:hidden;background:var(--card2);display:inline-flex;align-items:center;justify-content:center;color:var(--muted)}
.ari img{width:100%;height:100%;object-fit:contain;display:block}.ari svg{width:18px;height:18px}
.art{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.arh{display:flex;align-items:baseline;gap:6px;font-size:13px;min-width:0}
.arh b{font-weight:600;flex:none}.arh span{color:var(--muted);min-width:0;overflow-wrap:break-word}
.arc{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ara{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ar .chev{color:var(--muted);display:inline-flex;flex:none}.ar .chev svg{width:16px;height:16px}
.pad{padding:6px 2px}
.mg{display:flex;flex-direction:column;gap:4px}
.mgh{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));font-size:11.5px;color:var(--muted);padding:0 2px}
.mgh span{padding:0 6px}
.mgb{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.mc{min-width:0;min-height:92px;border-radius:8px;padding:5px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);display:flex;flex-direction:column;gap:3px;cursor:var(--cur);outline:none}
.mc:hover{box-shadow:inset 0 0 0 1px var(--ring)}
.mc:focus-visible{box-shadow:inset 0 0 0 2px var(--accent)}
.mc.out{background:transparent;opacity:.55}
.mc.past .dn{opacity:.62}
.mc.sel{box-shadow:inset 0 0 0 2px var(--fg)}
.mc.drop{box-shadow:inset 0 0 0 2px var(--accent)}
.mc .dn{font-size:12px;font-weight:600;min-width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border-radius:99px;align-self:flex-start}
.mc.today .dn{background:var(--accent);color:#fff}
.mc.today{box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--accent) 45%,var(--line))}
.mc.wait{background:var(--card2);animation:calwait 1.2s ease-in-out infinite alternate}@keyframes calwait{to{opacity:.55}}@media (prefers-reduced-motion:reduce){.mc.wait{animation:none}}
.mc.unread{background:transparent;box-shadow:none;outline:1px dashed var(--line);outline-offset:-1px}
.mi{display:flex;align-items:baseline;gap:5px;width:100%;min-width:0;border:0;background:transparent;border-radius:5px;padding:1px 3px;font-size:11px;text-align:left;color:var(--fg);cursor:var(--cur)}
.mi:hover{background:var(--card2)}
.mi span{min-width:0;line-height:1.35;overflow-wrap:break-word}.mi b{font-weight:600;white-space:nowrap}
.mc .more{font-size:11px;color:var(--muted);padding:0 3px}
.mg.small .mc{min-height:48px;align-items:center;padding:4px 2px}
.mg.small .mc .dn{align-self:center}
.mg.small .mgh{text-align:center}.mg.small .mgh span{padding:0}
.dots{display:flex;gap:3px;justify-content:center;min-height:7px}
.empty{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-radius:10px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);padding:12px 14px;color:var(--muted)}
.empty.tall{flex-direction:column;align-items:flex-start;gap:4px;padding:18px 16px}
.empty.tall b{color:var(--fg);font-size:15px}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:var(--muted)}
.legend span{display:inline-flex;align-items:center;gap:6px}
.legend .hint2{margin-left:auto}
.pph{display:flex;align-items:center;justify-content:space-between;gap:8px}
.pill.st{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;font-size:12px;color:var(--fg)}
.ppg{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:16px;align-items:start}
.ppm{border-radius:10px;overflow:hidden;background:var(--card2);box-shadow:inset 0 0 0 1px var(--line);display:flex;align-items:center;justify-content:center;min-height:160px}
.ppm img,.ppm video{width:100%;max-height:420px;object-fit:contain;display:block}
.ppm video{background:var(--media)}
.ppm .ph{display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--muted);font-size:12px;padding:24px}.ppm .ph svg{width:26px;height:26px}
.ppi{min-width:0;display:flex;flex-direction:column;gap:8px}
.ppw{font-size:16px;font-weight:600;letter-spacing:-.01em}
.chl{list-style:none;margin:2px 0;padding:0;border-radius:10px;box-shadow:inset 0 0 0 1px var(--line)}
.chl li{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 12px;border-top:1px solid var(--line)}
.chl li:first-child{border-top:0}
.chl .cl{display:flex;flex-direction:column;min-width:0;flex:1}
.chl .cl b{font-size:13px;font-weight:600}
.chl .co{display:inline-flex;align-items:center;gap:10px;font-size:12.5px}
.chl .ok{color:var(--ok);font-weight:600}.chl .bad{color:var(--danger);font-weight:600}
.chl .wh{flex-basis:100%;font-size:12px;color:var(--muted)}
.chl .err{flex-basis:100%;font-size:12px;color:var(--muted);overflow-wrap:anywhere}
.lnk{border:0;background:transparent;color:var(--accent-ink);padding:0;font-weight:500;font-size:12.5px;text-decoration:underline;text-underline-offset:2px}
.lnk.more{align-self:flex-start;margin-top:6px}
.pnote{font-size:12.5px;color:var(--warn)}
.ppc{margin:0;white-space:pre-wrap;font-size:13.5px;line-height:1.5;overflow-wrap:anywhere}
.ppi .field{margin:4px 0 0}
.kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.kpi{border-radius:10px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);padding:12px 14px;display:flex;flex-direction:column;gap:2px;min-width:0}
.kpi.wide{grid-column:1/-1}
.kpi span{font-size:12px;color:var(--muted)}
.kpi b{font-size:24px;font-weight:600;letter-spacing:-.02em;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kpi em{font-style:normal;font-size:11.5px;color:var(--muted)}
.na{font-style:normal;color:var(--muted);font-weight:500}
.kpi b .na{font-size:16px}
.foot{font-size:11.5px;color:var(--muted)}
.plist{display:flex;flex-direction:column;border-radius:10px;box-shadow:inset 0 0 0 1px var(--line)}
.prow{display:grid;grid-template-columns:minmax(120px,1.4fr) repeat(3,minmax(0,1fr));gap:4px 12px;align-items:center;padding:10px 14px;border-top:1px solid var(--line);font-size:13px}
.prow:first-child{border-top:0}
.prow b{font-weight:600}
.prow .pv{text-align:right;white-space:nowrap}
.prow>.s,.prow>.pw{grid-column:2/-1;text-align:right}
.prow .pw{color:var(--warn);font-size:12.5px}
.prow .pw.sub{grid-column:1/-1;text-align:left}
.tb{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tbc{border-radius:10px;box-shadow:inset 0 0 0 1px var(--line);padding:10px 12px;display:flex;flex-direction:column;gap:2px;min-width:0}
.tbc h4{margin:0 0 4px;font-size:13px;font-weight:600;display:flex;align-items:baseline;gap:8px}
.tbc h4 span{font-weight:400;font-size:11.5px;color:var(--muted)}
.adr{display:flex;align-items:center;gap:10px;padding:6px 0;border-top:1px solid var(--line);min-width:0}
.tbc h4+.adr{border-top:0}
.adi{flex:none;width:44px;height:44px;border-radius:8px;overflow:hidden;background:var(--card2);display:inline-flex;align-items:center;justify-content:center;color:var(--muted)}
.adi img{width:100%;height:100%;object-fit:cover;display:block}.adi svg{width:18px;height:18px}
.adt{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.adt b{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.adt .s{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.adv{flex:none;display:flex;flex-direction:column;align-items:flex-end}
.adv b{font-size:14px;font-weight:600}.adv b.na{font-size:12.5px}
.ct{display:flex;flex-direction:column;border-radius:10px;box-shadow:inset 0 0 0 1px var(--line)}
.cr{display:grid;grid-template-columns:minmax(0,2.4fr) 92px repeat(3,minmax(0,1fr)) 92px;gap:10px;align-items:center;padding:9px 12px;border-top:1px solid var(--line);font-size:13px}
.cr:first-child{border-top:0}
.cr.ch{font-size:11.5px;color:var(--muted);padding-top:8px;padding-bottom:8px}
.cr.ch span:nth-child(n+3){text-align:right}
.cn{display:flex;flex-direction:column;min-width:0}
.cn b{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cn .s{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cv{text-align:right;white-space:nowrap}
.ca{display:flex;justify-content:flex-end}
.skin{display:inline-block;width:48px;height:12px;border-radius:4px;vertical-align:middle}
.conn{display:flex;flex-direction:column;gap:6px;margin-top:4px}
.skday{min-height:168px;border-radius:10px}
.skkpi{height:74px;border-radius:10px}
.skrow{height:44px;border-radius:8px;margin:4px 0}
.dash h3{margin:8px 0 -2px}
.h3row{display:flex;align-items:flex-end;justify-content:space-between;gap:8px}
.h3row h3{margin-bottom:0}
@media (max-width:760px){
  .wk{grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}.wd{padding:4px;min-height:140px}.cpc,.cpa{display:none}
  .cr{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px}
  .cr.ch{display:none}
  .cr .cn{flex:1 1 calc(100% - 110px);order:1}
  .cr .ca{order:2;margin-left:auto}
  .cr>span[role=cell]:nth-child(2){order:3}
  .cr .cv{order:4;font-size:12px;text-align:left}
  .cr .cv:before{content:attr(data-l) " ";color:var(--muted)}
}
@media (max-width:640px){
  .tb{grid-template-columns:minmax(0,1fr)}
  .ppg{grid-template-columns:minmax(0,1fr)}
  .ppm{min-height:120px}.ppm img,.ppm video{max-height:300px}
  .kpi{padding:10px 12px}.kpi b{font-size:19px}
  .prow{display:flex;flex-wrap:wrap;gap:2px 8px}
  .prow b{flex-basis:100%}
  .prow .pv{text-align:left;font-size:12.5px}
  .prow .pv+.pv:before{content:"\00b7";color:var(--muted);margin-right:8px}
  .prow>.s,.prow>.pw{text-align:left}
  .chips{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;margin:0 -12px;padding:0 12px;-webkit-mask-image:linear-gradient(90deg,#000 88%,transparent);mask-image:linear-gradient(90deg,#000 88%,transparent)}
  .chips::-webkit-scrollbar{display:none}
  .chips .chip{flex:none}
  .conn .chips{flex-wrap:wrap;overflow:visible;margin:0;padding:0;-webkit-mask-image:none;mask-image:none}
  .ctl .rng{flex-basis:100%;margin-left:2px;order:3}
  .legend .hint2{display:none}
}
</style>`;

const APP_BODY = String.raw`<div class="top" id="top">
  <div class="brand" id="brand"></div>
  <div class="tabs" role="tablist" id="tabs" aria-label="Hermoso">
    <button class="tab" role="tab" data-act="tab" data-view="home">Home</button>
    <button class="tab" role="tab" data-act="tab" data-view="library">Library</button>
    <button class="tab" role="tab" data-act="tab" data-view="jobs">Renders</button>
    <button class="tab" role="tab" data-act="tab" data-view="calendar">Calendar</button>
    <button class="tab" role="tab" data-act="tab" data-view="ads">Ads</button>
    <button class="tab" role="tab" data-act="tab" data-view="create">Create</button>
  </div>
  <div class="tright">
    <span class="bal" id="bal" hidden></span>
    <button class="icon" data-act="tab" data-view="setup" title="Set up Hermoso" aria-label="Set up Hermoso"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/></svg></button>
    <button class="icon" id="refresh" data-act="refresh" title="Refresh" aria-label="Refresh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg></button>
    <button class="icon" id="expand" data-act="expand" title="Expand" aria-label="Expand" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button>
  </div>
</div>
<div class="cardhead" id="cardhead" hidden><b id="cardtitle"></b><span id="cardsub"></span><span class="chc" id="cardctl" hidden><button class="icon" data-act="refresh" title="Refresh" aria-label="Refresh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg></button><button class="icon" id="expand2" data-act="expand" title="Expand" aria-label="Expand" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button></span></div>
<main id="main"><div class="note">Loading Hermoso...</div></main>
<div class="modal" id="modal" hidden></div>
<div class="toast" id="toast" role="status" hidden></div>`;

const APP_SCRIPT = String.raw`<script>
(function(){
  'use strict';
  var PROTOCOL = '2026-01-26';
  var TOOL = { data: 'library_app_data', reschedule: 'reschedule_post_from_calendar', cancel: 'cancel_post_from_calendar', retry: 'retry_post_from_calendar', draft: 'draft_brand_from_setup', render: 'render_concept_from_app', schedule: 'schedule_post_from_app', adsStatus: 'set_campaign_status_from_app', useBrand: 'use_brand' };
  var TOOL_VIEW = { open_hermoso_home: 'home', open_library: 'library', open_ad_brief: 'create', set_up_hermoso: 'setup', show_ad_concepts: 'concepts', show_ad_results: 'results', show_calendar: 'calendar', show_ads_dashboard: 'ads' };
  var DASH_TOOLS = { show_calendar: 1, show_ads_dashboard: 1 };
  var CARD_VIEWS = ['concepts', 'results'];
  var PANEL_VIEWS = ['home', 'library', 'jobs', 'calendar', 'ads', 'create', 'setup'];
  var SECTIONS_FOR = { home: ['brand', 'brands', 'library', 'jobs', 'prefs', 'connectors'], library: ['library', 'jobs', 'brands', 'calendar'], jobs: ['jobs', 'brands'], calendar: ['brands', 'connectors'], ads: ['brands', 'connectors'], create: ['brand', 'brands', 'library', 'creators', 'products', 'prefs'], setup: ['brand', 'brands', 'connectors'] };
  var EDITABLE = ['queued', 'scheduled'];
  var state = {
    view: 'home', surface: 'panel', data: null, host: {}, caps: {}, selected: [], ctxBusy: 0, ctxAt: 0, focus: null, busy: false, pollTimer: null, pollStarted: 0, routed: false, ready: false,
    composer: { mentions: [], menu: [], hi: 0, loadingPool: false },
    brief: { step: 'form', format: 'image', aspect: '1:1', length: 15, count: 4, product: null, productPhoto: null, creator: null, asset: null },
    setup: { step: 'brand', mode: 'website', editing: false, drafting: false, draft: null, watch: null, watchUntil: 0, watchTimer: null },
    concepts: { open: null, sent: {}, opts: {}, starting: null, err: null },
    sched: null, started: [], noticesSaid: "[]", badImg: [],
    cal: { mode: 'week', anchor: null, ch: '', day: null, open: null, full: {}, drag: null, draftAt: '', loading: false, tried: '', rich: null, grid: null, err: null, again: false, touched: false, late: {} },
    ads: { days: 7, all: false, list: [], loading: {}, tried: {}, err: {} }, dashNote: ''
  };
  var pending = {}; var nextId = 1;
  var $ = function(id){ return document.getElementById(id); };
  var esc = function(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  var D = function(){ return state.data || {}; };
  var ICON = {
    plus: '<path d="M12 5v14M5 12h14"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', chevd: '<path d="M6 9l6 6 6-6"/>', chevr: '<path d="M9 6l6 6-6 6"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    spark: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    chart: '<path d="M5 19v-8M11 19V5M17 19v-6M3 19h18"/>',
    link: '<path d="M9 15l6-6"/><path d="M11 6l1.5-1.5a4 4 0 0 1 5.7 5.7L16.5 12M13 18l-1.5 1.5a4 4 0 0 1-5.7-5.7L7.5 12"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    send: '<path d="M4 12l16-8-6 16-2-7z"/>', chevl: '<path d="M15 6l-6 6 6 6"/>'
  };
  var svg = function(n){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[n] || '') + '</svg>'; };

  function send(msg){ try { window.parent.postMessage(msg, '*'); } catch (e) {} }
  function rpc(method, params, ms){
    var id = nextId++;
    send({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    return new Promise(function(resolve, reject){
      pending[id] = { resolve: resolve, reject: reject };
      setTimeout(function(){ if (pending[id]) { delete pending[id]; reject(new Error('The host did not answer ' + method)); } }, ms || 60000);
    });
  }
  function notify(method, params){ send({ jsonrpc: '2.0', method: method, params: params || {} }); }
  window.addEventListener('message', function(ev){
    if (ev.source !== window.parent) return;
    var m = ev.data; if (!m || m.jsonrpc !== '2.0') return;
    if (m.id != null && !m.method) {
      var p = pending[m.id]; if (!p) return; delete pending[m.id];
      if (m.error) p.reject(new Error((m.error && m.error.message) || 'Request failed')); else p.resolve(m.result);
      return;
    }
    if (m.method === 'ui/notifications/tool-input') { var v = m.params && m.params.arguments && m.params.arguments.view; if (v && !state.data) setView(v, true); return; }
    if (m.method === 'ui/notifications/tool-result') { var sc = m.params && m.params.structuredContent; openFrom(m.params); if (sc) takeResult(sc); return; }
    if (m.method === 'ui/notifications/host-context-changed') { applyHost(m.params || {}); return; }
    if (m.method === 'ui/resource-teardown' && m.id != null) { stopPoll(); stopWatch(); send({ jsonrpc: '2.0', id: m.id, result: {} }); return; }
    if (m.method === 'ping' && m.id != null) { send({ jsonrpc: '2.0', id: m.id, result: {} }); return; }
  });
  function callTool(name, args, ms){
    return rpc('tools/call', { name: name, arguments: args || {} }, ms).then(function(r){
      if (r && r.isError) throw new Error(textOf(r) || 'That did not work.');
      openFrom(r);
      return r || {};
    });
  }
  function textOf(r){ var c = (r && r.content) || []; for (var i = 0; i < c.length; i++) if (c[i].type === 'text') return c[i].text; return ''; }

  function applyHost(ctx){
    for (var k in ctx) state.host[k] = ctx[k];
    var root = document.documentElement;
    if (ctx.theme) root.setAttribute('data-theme', ctx.theme);
    var vars = ctx.styles && ctx.styles.variables;
    if (vars) for (var name in vars) { if (vars[name] != null) root.style.setProperty(name, vars[name]); }
    if (ctx['openai/interactionCursor']) root.style.setProperty('--cursor-interaction', ctx['openai/interactionCursor'] === 'default' ? 'default' : 'pointer');
    var full = !!state.host.displayMode && state.host.displayMode !== 'inline'; var sa = state.host.safeAreaInsets || {};
    document.body.classList.toggle('full', full);
    [['t', 'top'], ['r', 'right'], ['b', 'bottom'], ['l', 'left']].forEach(function(x){ var px = full ? Math.max(0, Math.min(600, +sa[x[1]] || 0)) : 0; root.style.setProperty('--sa-' + x[0], px + 'px'); });
    root.style.scrollPaddingBottom = 'var(--sa-b)'; root.style.scrollPaddingTop = 'var(--sa-t)';
    var modes = state.host.availableDisplayModes || [];
    $('expand').hidden = !(state.host.displayMode === 'inline' && modes.indexOf('fullscreen') >= 0);
    var ex2 = $('expand2'); if (ex2) ex2.hidden = $('expand').hidden;
    if (!state.data && ctx.toolInfo && ctx.toolInfo.tool && TOOL_VIEW[ctx.toolInfo.tool.name]) { var tn = ctx.toolInfo.tool.name; state.view = TOOL_VIEW[tn]; state.surface = DASH_TOOLS[tn] ? 'dash' : CARD_VIEWS.indexOf(state.view) >= 0 ? 'card' : 'panel'; }
    if (ctx['openai/deepLink'] && ctx['openai/deepLink'].url) route(ctx['openai/deepLink'].url);
    if ('openai/modelContext' in ctx && !(state.ctxBusy || Date.now() - state.ctxAt < 3000)) {
      var mc = ctx['openai/modelContext'];
      var urls = mc && mc.structuredContent && mc.structuredContent.selected;
      state.selected = Array.isArray(urls) ? urls.filter(function(u){ return typeof u === 'string'; }) : [];
    }
    render();
  }
  function route(url){
    var seg = String(url || '/').split('?')[0].split('/').filter(Boolean)[0] || 'home';
    if (PANEL_VIEWS.indexOf(seg) >= 0) { state.routed = true; state.surface = 'panel'; setView(seg, true); }
  }
  var lastSize = 0;
  function reportSize(){
    if (!state.ready || (state.host.displayMode && state.host.displayMode !== 'inline')) return;
    var send = function(){ var h = Math.ceil(document.body.getBoundingClientRect().height); if (h !== lastSize) { lastSize = h; notify('ui/notifications/size-changed', { height: h }); } };
    send();
    if (window.requestAnimationFrame) requestAnimationFrame(function(){ requestAnimationFrame(send); });
  }
  function takeResult(sc){
    state.data = sc;
    if (sc.cal) { state.cal[sc.cal.grid ? 'grid' : 'rich'] = calAdd(calStore(), sc.cal); delete sc.cal; }
    if (sc.view && !state.routed) state.view = sc.view;
    state.surface = sc.surface || (CARD_VIEWS.indexOf(state.view) >= 0 ? 'card' : 'panel');
    if (sc.view === 'create' && sc.brief) { if (sc.brief.format) state.brief.format = sc.brief.format; if (sc.brief.product) state.brief.product = sc.brief.product; if (state.brief.format === 'video' && state.brief.aspect === '1:1') state.brief.aspect = '9:16'; }
    if (sc.view === 'setup' && sc.step) state.setup.step = sc.step;
    if (sc.calInit) { state.cal.mode = sc.calInit.mode === 'month' ? 'month' : 'week'; var ad0 = fromYmd(sc.calInit.date); if (ad0) state.cal.anchor = ad0.getTime(); state.cal.ch = sc.calInit.channel || ''; }
    if (sc.adsInit && ADS_DAYS.indexOf(+sc.adsInit.days) >= 0) state.ads.days = +sc.adsInit.days;
    render(); schedulePoll();
    if (state.view === 'calendar' && calHas()) syncCalContext();
  }

  var APP_TAB = { library: 'library', results: 'library', jobs: 'library', calendar: 'schedule', create: 'create', concepts: 'create', setup: 'brand' }, openTab = null;
  function openFrom(r){ var q = r && r._meta && r._meta['hermoso/open']; if (typeof q === 'string' && q.indexOf('brand=') === 0) state.openIn = q; }
  function openInApp(){
    var o = window.openai; if (!o || typeof o.setOpenInAppUrl !== 'function') return;
    if (!state.openIn) openFrom({ _meta: o.toolResponseMetadata });
    var t = APP_TAB[state.view] || '', f = focused(), q = state.openIn || '', u = '';
    var file = t === 'library' && f && f.url && f.url.indexOf('https://assets.hermoso.ai/') === 0 ? f.url.slice(26).split(/[?#]/)[0] : '';
    if (t) u = 'tab=' + t + (q ? '&' + q : '') + (file ? '&file=' + encodeURIComponent(file) : '') + (t === 'schedule' && state.cal.open ? '&post=' + encodeURIComponent(state.cal.open) : '');
    else u = q ? 'tab=create&' + q : '';
    u = 'https://app.hermoso.ai/' + (u ? '?' + u : ''); if (u === openTab) return;
    try { o.setOpenInAppUrl({ href: u }); openTab = u; } catch (e) {}
  }

  function load(sections, extra){
    if (state.busy) return Promise.resolve();
    state.busy = true; $('refresh').disabled = true;
    var args = { view: state.view, sections: sections || [] };
    for (var x in (extra || {})) args[x] = extra[x];
    return rpc('tools/call', { name: TOOL.data, arguments: args }).then(function(r){
      var sc = r && r.structuredContent;
      if (r && r.isError) throw new Error(textOf(r) || 'Could not load this right now.');
      if (sc) mergeData(sc, sections);
    }).catch(function(e){ state.loadError = String(e && e.message || e); }).then(function(){
      state.busy = false; $('refresh').disabled = false; render(); schedulePoll();
      if (startedNoticesKey() !== state.noticesSaid) syncContext();
    });
  }
  function fetchSections(sections, extra, ms, accept){
    var args = { view: state.view, sections: sections || [] };
    for (var x in (extra || {})) args[x] = extra[x];
    return rpc('tools/call', { name: TOOL.data, arguments: args }, ms).then(function(r){
      if (r && r.isError) throw new Error(textOf(r) || 'Could not load this right now.');
      var sc = r && r.structuredContent;
      if (sc && (!accept || accept(sc))) mergeData(sc, sections);
    });
  }
  function mergeData(sc, sections){
      if (sc) {
        var prev = state.data || {}; var notes = {}; var k;
        for (k in (prev.notes || {})) if ((sections || []).indexOf(k) < 0) notes[k] = prev.notes[k];
        for (k in (sc.notes || {})) notes[k] = sc.notes[k];
        for (k in sc) if (k !== 'notes' && k !== 'view' && k !== 'surface' && k !== 'results' && k !== 'post') prev[k] = sc[k];
        if (sc.results) {
          var have = prev.results || [];
          sc.results.forEach(function(n){ var i = -1; for (var j = 0; j < have.length; j++) if (have[j].id && have[j].id === n.id) i = j; if (i >= 0) { if (!n.label) n.label = have[i].label; if (n.caption == null) n.caption = have[i].caption; n.notices = joinNotices(have[i].notices, n.notices); have[i] = n; } else have.push(n); });
          prev.results = have;
        }
        if (sc.post && sc.post.id) state.cal.full[sc.post.id] = sc.post;
        prev.notes = notes; state.data = prev;
      }
  }
  function joinNotices(a, b){ var out = []; (a || []).concat(b || []).forEach(function(t){ if (t && out.indexOf(t) < 0) out.push(t); }); return out; }
  function noticesFor(jobId){ var rs = D().results || []; for (var i = 0; i < rs.length; i++) if (jobId && rs[i].id === jobId) return rs[i].notices || []; return []; }
  function startedNoticesKey(){ return JSON.stringify(state.started.map(function(s){ return joinNotices(s.notices, noticesFor(s.jobId)); })); }
  function noticeHtml(list, lead){ return (list || []).map(function(t){ return '<div class="notice" role="note"><i class="ni" aria-hidden="true">i</i><span>' + (lead ? esc(lead) + ': ' : '') + esc(t) + '</span></div>'; }).join(''); }
  function activeJobs(){ var j = (D().jobs) || []; return j.filter(function(x){ return x.status === 'queued' || x.status === 'running'; }); }
  function pendingResults(){ var r = D().results || []; return r.filter(function(x){ return x.id && (x.status === 'queued' || x.status === 'running'); }); }
  function schedulePoll(){
    stopPoll();
    var jobs = activeJobs().length, res = state.view === 'results' ? pendingResults() : [];
    if (!jobs && !res.length) { state.pollStarted = 0; return; }
    if (!state.pollStarted) state.pollStarted = Date.now();
    if (Date.now() - state.pollStarted > 20 * 60 * 1000) return;
    state.pollTimer = setTimeout(function(){
      if (res.length) { load([], { jobIds: res.map(function(x){ return x.id; }) }); return; }
      var before = activeJobs().length;
      load(['jobs']).then(function(){ if (activeJobs().length < before) load(['library', 'jobs']); });
    }, 8000);
  }
  function stopPoll(){ if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; } }

  function assetBlock(a){
    var title = (a.kind === 'video' ? 'Video' : 'Image') + (a.label ? ': ' + a.label : ' from your Hermoso Library');
    var block = { type: 'text', text: 'Hermoso Library ' + (a.kind || 'asset') + (a.label ? ' "' + a.label + '"' : '') + '. Asset URL: ' + a.url + (a.model ? ' (made with ' + a.model + ')' : '') + '. Use this exact URL when the user asks to post, schedule, edit or reuse it.', _meta: { 'openai/title': title.slice(0, 80) } };
    if (a.thumb) block._meta['openai/thumbnail'] = { src: a.thumb };
    return block;
  }
  function canContext(){ var c = state.caps || {}; return !!(c.updateModelContext || (c.experimental && c.experimental['openai/modelContext'])); }
  function syncContext(){
    var pool = (D().items || []).concat(D().results || []);
    var seen = {}; var items = pool.filter(function(a){ if (!a.url || seen[a.url] || state.selected.indexOf(a.url) < 0) return false; seen[a.url] = 1; return true; });
    if (!canContext()) return Promise.resolve();
    state.noticesSaid = startedNoticesKey();
    var content = items.map(assetBlock).concat(state.dashNote ? [{ type: 'text', text: state.dashNote, _meta: { 'openai/title': state.dashTitle || 'Hermoso' } }] : [], state.started.map(function(s){ var nt = joinNotices(s.notices, noticesFor(s.jobId)); return { type: 'text', text: 'From the Hermoso app the user confirmed and started a render of ' + s.label + ' (job ' + s.jobId + '). It shows in the app; do not start it again.' + (nt.length ? ' The app shows the user this note about it: ' + nt.join(' ') : '') }; }));
    return rpc('ui/update-model-context', { content: content, structuredContent: { selected: items.map(function(a){ return a.url; }), renders: state.started.map(function(s){ return s.jobId; }) } }).then(function(){ return true; }, function(){ return false; });
  }
  function toggleSelect(url){
    var i = state.selected.indexOf(url);
    if (i >= 0) state.selected.splice(i, 1); else state.selected.push(url);
    render(); toast(i >= 0 ? 'Removed from this chat' : 'Added to this chat');
    state.ctxBusy++;
    Promise.resolve(syncContext()).then(function(ok){
      state.ctxBusy--; state.ctxAt = Date.now();
      if (ok !== false) return;
      var j = state.selected.indexOf(url); if (i < 0 && j >= 0) state.selected.splice(j, 1); else if (i >= 0 && j < 0) state.selected.push(url);
      render(); toast(i < 0 ? 'Could not add it to this chat' : 'Could not remove it from this chat');
    });
  }
  function sendMessage(content, okText){
    state.ctxAt = 0;
    if (!(state.caps && state.caps.message)) { offerText(content); return Promise.resolve(false); }
    var offer = null; toast('Sending');
    var slow = setTimeout(function(){ offer = offerText(content); }, 6000);
    var taken = function(r){ if (r && r.isError) throw new Error('refused'); return r; };
    return rpc('ui/message', { role: 'user', content: content }).then(taken).then(function(){
      clearTimeout(slow); if (offer && offerOpen === offer) closeModal(false); toast(okText || 'Sent to the chat'); return true;
    }).catch(function(){ clearTimeout(slow); if (!offer) offerText(content); return false; });
  }
  var offerOpen = null;
  function offerText(content){
    var by = function(asset){ return content.filter(function(b){ return !!(b._meta && b._meta['openai/title']) === asset; }).map(function(b){ return b.text || ''; }); };
    var text = by(false).concat(by(true)).join('\n').trim(); if (!/^hermoso\b/i.test(text)) text = 'Hermoso, ' + text.charAt(0).toLowerCase() + text.slice(1);
    var url = D().newChat ? D().newChat + encodeURIComponent(text) : ''; if (url.length > 6000) url = '';
    var me = offerOpen = {}; $('toast').hidden = true;
    showModal({ title: 'Send this in a new chat', body: url ? 'It could not be sent from this page.' : 'It could not be sent from this page. Copy it and paste it into a chat.', text: text, cancel: 'Close', ok: url ? 'Open a new chat' : 'Copy' }).then(function(yes){
      if (offerOpen === me) offerOpen = null;
      if (!yes) return;
      copyText(text).then(function(copied){
        if (!url) return toast(copied ? 'Copied' : 'Select the text and copy it');
        rpc('ui/open-link', { url: url }, 5000).catch(function(){ toast(copied ? 'Copied. Start a new chat and paste it' : 'Start a new chat and type it there'); });
      });
    });
    return me;
  }
  function copyText(text){
    var old = function(){ var t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.appendChild(t); t.select(); var ok = false; try { ok = document.execCommand('copy'); } catch (e) {} t.remove(); return ok; };
    try { return navigator.clipboard.writeText(text).then(function(){ return true; }, old); } catch (e) { return Promise.resolve(old()); }
  }
  function askToPost(a){
    var pr = D().prefs || {};
    var tail = pr.channels && pr.channels.length ? ' My default channels are ' + pr.channels.join(', ') + '.' : '';
    sendMessage([assetBlock(a), { type: 'text', text: 'Help me post or schedule this to my channels.' + tail }]);
  }
  function openLink(url){ if (state.caps && state.caps.openLinks) return rpc('ui/open-link', { url: url }).catch(function(){}); toast('Open ' + url); return Promise.resolve(); }
  var toastTimer = null;
  function toast(t){
    var el = $('toast'); el.textContent = t; el.hidden = false;
    var inl = press && (!state.host.displayMode || state.host.displayMode === 'inline');
    el.style.bottom = inl ? 'auto' : ''; el.style.top = inl ? Math.max(8, Math.min(window.innerHeight - 44, press.top - 4)) + 'px' : '';
    clearTimeout(toastTimer); toastTimer = setTimeout(function(){ el.hidden = true; }, 3200);
  }
  var modalResolve = null;
  function showModal(o){
    var el = $('modal');
    el.innerHTML = '<div class="mbox" role="dialog" aria-modal="true"><h4>' + esc(o.title) + '</h4><p>' + esc(o.body).replace(/\n/g, '<br>') + '</p>' + (o.text ? '<textarea readonly rows="4" aria-label="Your message">' + esc(o.text) + '</textarea>' : '') + '<div class="row">'
      + (o.cancel ? '<button class="btn" data-act="m-cancel">' + esc(o.cancel) + '</button>' : '')
      + '<button class="btn ' + (o.danger ? 'danger' : 'primary') + '" data-act="m-ok">' + esc(o.ok || 'OK') + '</button></div></div>';
    el.hidden = false; document.body.classList.add('modal-open'); reportSize(); placeModal();
    var b = el.querySelector('[data-act=m-ok]'); if (b) b.focus({ preventScroll: true });
    return new Promise(function(res){ modalResolve = res; });
  }
  var press = null, seen = null, seeing = null, pulled = false;
  function placeModal(){
    var el = $('modal'), box = el.firstChild; if (el.hidden || !box) return;
    var inl = !state.host.displayMode || state.host.displayMode === 'inline'; el.classList.toggle('at', inl); box.style.marginTop = '';
    if (!inl) return;
    if (!seeing && window.IntersectionObserver) { seeing = new IntersectionObserver(function(es){ var q = es[es.length - 1].intersectionRect; if (q.height > 0) { seen = { top: q.top, bottom: q.bottom }; placeModal(); } }); seeing.observe(el); }
    var h = box.offsetHeight, H = window.innerHeight, v = seen || { top: 0, bottom: H };
    var top = v.top + (v.top > 0 ? 60 : 12), end = v.bottom - 12;
    var y = press ? press.top - 12 - h : (v.top + v.bottom - h) / 2;
    box.style.marginTop = Math.round(Math.max(0, Math.min(H - h, Math.max(top, Math.min(y, end - h))))) + 'px';
    if (seen && !pulled && end - top < h) { pulled = true; box.scrollIntoView({ block: 'center' }); seeing.disconnect(); seeing = null; setTimeout(placeModal, 60); }
  }
  function closeModal(v){ var el = $('modal'); if (seeing) { seeing.disconnect(); seeing = null; } seen = null; pulled = false; el.hidden = true; el.innerHTML = ''; document.body.classList.remove('modal-open'); if (modalResolve) { var r = modalResolve; modalResolve = null; r(v); } reportSize(); }

  function setView(v, quiet){
    if (PANEL_VIEWS.indexOf(v) < 0 && CARD_VIEWS.indexOf(v) < 0) return;
    state.view = v; state.focus = null;
    if (PANEL_VIEWS.indexOf(v) >= 0 && state.surface === 'card' && !quiet) state.surface = 'panel';
    if (!quiet) {
      var have = { library: 'items', jobs: 'jobs', brands: 'brands', calendar: 'scheduled', brand: 'profile', connectors: 'connections', creators: 'creators', products: 'products', prefs: 'prefs', ads: 'ads' };
      var need = (SECTIONS_FOR[v] || []).filter(function(s){ return !(have[s] in D()); });
      if (need.length) load(need);
    }
    render();
  }
  function header(){
    var d = D(); var b = d.brand; var brands = d.brands || [];
    var dash = state.surface === 'dash';
    var card = state.surface === 'card' || dash;
    $('top').hidden = card; $('cardhead').hidden = !card; $('cardctl').hidden = !dash;
    document.body.classList.toggle('dashing', dash);
    if (card) {
      var t = dash ? (state.view === 'ads' ? 'Ads' : 'Calendar') : state.view === 'concepts' ? 'Ad concepts' : state.view === 'results' ? (d.title || 'Your ads') : state.view === 'setup' ? 'Set up Hermoso' : state.view === 'create' ? 'New ad' : 'Hermoso';
      $('cardtitle').textContent = t;
      $('cardsub').textContent = state.view === 'concepts' && d.product ? 'for ' + d.product : (d.brand && d.brand.name ? d.brand.name : (d.brandName || ''));
      return;
    }
    var el = $('brand'); var pr = d.profile; var multi = brands.length > 1;
    var nm = (b && b.name) || (pr && pr.name) || 'Hermoso';
    var bh = '<span class="bsw' + (multi ? ' multi' : '') + '"><span class="bm" aria-hidden="true">' + (pr && pr.logo && state.badImg.indexOf(pr.logo) < 0 ? '<img alt="" src="' + esc(pr.logo) + '">' : BLOOM) + '</span><span class="bn">' + esc(nm) + '</span>'
      + (multi ? '<span class="chev" aria-hidden="true">' + svg('chevd') + '</span><select id="brandSel" aria-label="Switch profile">' + brands.map(function(x){ return '<option value="' + esc(x.id) + '"' + (x.active ? ' selected' : '') + '>' + esc(x.name || x.id) + '</option>'; }).join('') + '</select>' : '') + '</span>';
    if (el.getAttribute('data-h') !== bh) { el.innerHTML = bh; el.setAttribute('data-h', bh); }
    var bal = $('bal'); var ac = d.account;
    if (ac && isFinite(ac.balance) && ac.unit) { var bt = fmtNum(ac.balance) + ' ' + ac.unit; bal.innerHTML = '<i aria-hidden="true"></i>' + esc(bt); bal.setAttribute('aria-label', bt); bal.hidden = false; } else bal.hidden = true;
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].getAttribute('data-view') === state.view));
  }
  function sectionNote(key){ var n = D().notes && D().notes[key]; return n ? '<div class="note err">' + esc(n) + '</div>' : ''; }
  function tileHtml(a, i, act, sel){
    return '<button class="tile' + (sel ? ' sel' : '') + '" data-act="' + act + '" data-i="' + i + '" aria-label="' + esc((a.kind || 'asset') + ' ' + (a.label || '')) + '">'
      + (a.thumb ? '<img loading="lazy" alt="" src="' + esc(a.thumb) + '">' : '<span class="ph">' + esc(a.kind || 'asset') + '</span>')
      + (a.kind === 'video' ? '<span class="badge">&#9654; video</span>' : '')
      + (sel ? '<span class="chk">in chat</span>' : '') + '</button>';
  }
  function detailHtml(f){
    var sel = state.selected.indexOf(f.url) >= 0;
    if (state.sched && state.sched.url === f.url) return '<div class="detail">' + schedHtml(f) + '</div>';
    return '<div class="detail"><div class="media">'
      + (f.kind === 'video' && f.playable ? '<video controls playsinline preload="metadata" src="' + esc(f.url) + '"' + (f.thumb ? ' poster="' + esc(f.thumb) + '"' : '') + '></video>' : (f.thumb ? '<img alt="" src="' + esc(f.thumb) + '">' : ''))
      + '</div><div class="meta">' + esc([f.label, f.model, f.age].filter(Boolean).join(' · ')) + '</div><div class="row">'
      + (canContext() ? '<button class="btn' + (sel ? '' : ' primary') + '" data-act="sel" aria-pressed="' + sel + '">' + (sel ? '&#10003; In this chat. Remove' : 'Add to chat') + '</button>' : '')
      + '<button class="btn" data-act="sched-open">Schedule</button>'
      + (state.caps && state.caps.message ? '<button class="btn" data-act="post-focus">Ask Hermoso to post it</button>' : '')
      + (state.caps && state.caps.openLinks ? '<button class="btn" data-act="open-focus">Open file</button>' : '')
      + '</div></div>';
  }

  function schedDefaultAt(){ var t = new Date(); t.setDate(t.getDate() + 1); t.setHours(9, 0, 0, 0); return localInput(t); }
  function openSched(f){
    var pr = D().prefs || {};
    state.sched = { url: f.url, kind: f.kind, caption: f.caption || '', at: schedDefaultAt(), picked: (pr.channels || []).slice(), who: {}, err: '', done: null, busy: false };
    if (!('channels' in D())) load(['connectors']);
    render(); showTop('.schedt');
  }
  function showTop(q){
    var el = document.querySelector(q); if (!el) return; var go = function(){ (el.querySelector('.aim') || el).scrollIntoView({ block: 'start' }); };
    if (!window.IntersectionObserver) return go();
    var io = new IntersectionObserver(function(es){ io.disconnect(); var q = es[0].intersectionRect, b = el.getBoundingClientRect(); if (b.top < q.top + (q.top > 0 ? 60 : 0) || b.bottom + 60 > q.bottom) go(); }); io.observe(document.documentElement);
  }
  function whoOf(c){ var w = c.who || []; return w.length === 1 && w[0].v !== null ? w[0] : w.filter(function(x){ return x.v !== null && x.v === state.sched.who[c.id]; })[0] || null; }
  function canPick(c){ return (c.who || []).filter(function(x){ return x.v !== null; }); }
  function chanName(c){ var w = whoOf(c); return c.label + (w ? ' (' + w.name + ')' : ''); }
  function schedChannels(f){ return (D().channels || []).filter(function(c){ return f.kind === 'video' || c.id !== 'youtube'; }); }
  function schedHtml(f){
    var s = state.sched;
    if (s.done) return '<div class="confirm"><b>Scheduled</b><div class="s">' + esc(when(s.done.at) + ' to ' + s.done.labels.join(', ')) + '. You can move or cancel it in the Calendar.</div><div class="row" style="margin-top:8px"><button class="btn" data-act="tab" data-view="calendar">Open the Calendar</button><button class="btn" data-act="sched-close">Done</button></div></div>';
    var d = D();
    var html = '<div class="confirm"><div class="schedt"><span class="aim"></span>' + (f.thumb ? '<img alt="" src="' + esc(f.thumb) + '">' : '') + '<b>Schedule this ' + (f.kind === 'video' ? 'video' : 'image') + '</b></div>';
    if (d.notes && d.notes.connectors) html += sectionNote('connectors');
    else if (!d.channels) html += '<div class="s">Loading your channels...</div>';
    else {
      var chans = schedChannels(f);
      html += '<div class="field"><span class="flabel">Post to</span>' + (chans.length ? '<div class="seg" role="group">' + chans.map(function(c){ return '<button data-act="sched-ch" data-v="' + esc(c.id) + '" aria-pressed="' + (s.picked.indexOf(c.id) >= 0) + '">' + esc((c.who || []).length > 1 ? c.label : chanName(c)) + '</button>'; }).join('') + '</div>' : '<div class="s">No posting channel is connected yet.</div> <button class="btn" data-act="setup" data-step="connections">Connect a channel</button>') + '</div>';
      chans.forEach(function(c){
        if ((c.who || []).length < 2 || s.picked.indexOf(c.id) < 0 || !canPick(c).length) return;
        html += '<div class="field"><span class="flabel">' + esc(c.label) + ' posts as</span><div class="seg" role="group">' + canPick(c).map(function(w){ return '<button data-act="sched-who" data-c="' + esc(c.id) + '" data-v="' + esc(w.v) + '" aria-pressed="' + (s.who[c.id] === w.v) + '">' + esc(w.name) + '</button>'; }).join('') + '</div>' + (canPick(c).length < c.who.length ? '<div class="s">Not every account is listed here. For another one, ask in the chat.</div>' : '') + '</div>';
      });
      html += '<div class="field"><label for="schedAt">When</label><input type="datetime-local" id="schedAt" value="' + esc(s.at) + '"><div class="s">' + esc(tz() || 'Your time zone') + '</div></div>';
      html += '<div class="field"><label for="schedCaption">Caption</label><textarea id="schedCaption" rows="3" placeholder="What the post says">' + esc(s.caption) + '</textarea></div>';
    }
    if (s.err) html += '<div class="note err left">' + esc(s.err) + '</div>';
    html += '<div class="row"><button class="btn" data-act="sched-close">Cancel</button><button class="btn primary" data-act="sched-go"' + (s.busy || !d.channels ? ' disabled' : '') + '>' + (s.busy ? 'Scheduling...' : 'Schedule post') + '</button></div></div>';
    return html;
  }
  function schedule(){
    var f = focused(); var s = state.sched; if (!f || !s || s.busy) return;
    var chans = schedChannels(f).filter(function(c){ return s.picked.indexOf(c.id) >= 0; });
    if (!chans.length) { s.err = 'Pick at least one channel.'; return render(); }
    var noWho = chans.filter(function(c){ return (c.who || []).length && !whoOf(c); })[0]; if (noWho) { s.err = canPick(noWho).length ? 'Pick who posts on ' + noWho.label + '.' : (noWho.who.some(function(x){ return x.name; }) ? 'Two accounts on ' + noWho.label + ' look the same here.' : 'The accounts on ' + noWho.label + ' cannot be listed here.') + ' Ask in the chat to schedule it, and say which one.'; return render(); }
    var t = new Date(s.at);
    if (isNaN(t) || t.getTime() < Date.now() + 120000) { s.err = 'Pick a time in the future.'; return render(); }
    s.err = '';
    var labels = chans.map(chanName);
    showModal({ title: 'Schedule this post?', body: (String(s.caption).trim() ? '' : 'The caption is empty: only the ' + (f.kind === 'video' ? 'video' : 'picture') + ' is posted.\n') + 'It goes live publicly on ' + labels.join(', ') + '\non ' + when(t) + (tz() ? ' (' + tz() + ')' : '') + '.\nYou can move or cancel it in the Calendar until then.', ok: 'Schedule post', cancel: 'Not yet' }).then(function(yes){
      if (!yes) return render();
      s.busy = true; render();
      var args = { channels: chans.map(function(c){ return c.id; }), at: t.toISOString(), message: s.caption };
      chans.forEach(function(c){ var w = whoOf(c); if (w && w.v) (args.as = args.as || {})[c.id] = w.v; });
      if (args.as && args.as.facebook && !args.as.instagram && chans.some(function(c){ return c.id === 'instagram'; }) && chans.filter(function(c){ return c.id === 'facebook'; })[0].who.length === 1) delete args.as.facebook;
      if (f.kind === 'video') args.videoUrl = f.url; else args.imageUrl = f.url;
      callTool(TOOL.schedule, args, 120000).then(function(){ s.busy = false; s.done = { at: t, labels: labels }; toast('Scheduled for ' + when(t)); return load(['calendar']); })
        .catch(function(e){ s.busy = false; s.err = String(e && e.message || e); render(); });
    });
  }
  function focused(){ var list = state.view === 'results' ? (D().results || []) : (D().items || []); return state.focus != null ? list[state.focus] : null; }

  var BLOOM = '%%BLOOM%%';
  var STARTERS = [
    { act: 'create', format: 'video', tag: 'Create', icon: 'video', title: 'Video ad', sub: 'UGC, demos and product films', img: 'x-ugc', loop: true },
    { act: 'create', format: 'image', tag: 'Create', icon: 'image', title: 'Image ad', sub: 'Statics for feed and stories', img: 'x-thumb-product' },
    { act: 'msg', text: 'Show me the ads my top competitors are running right now, and what is working for them.', tag: 'Ad Spy', icon: 'search', title: 'Research competitors’ ads', sub: 'See what is working in your market', img: 'x-fooh', loop: true },
    { act: 'msg', text: 'Help me schedule a post from my Hermoso Library.', tag: 'Publish', icon: 'calendar', title: 'Schedule a post', sub: 'Every channel, from this chat', img: 'x-dayinlife', loop: true }
  ];
  var EXAMPLES = [['x-asmr', 'Product ASMR', 'a product ASMR video ad'], ['x-founder', 'Founder story', 'a founder story video ad'], ['x-unboxing', 'Unboxing', 'an unboxing video ad'], ['x-transformation', 'Before and after', 'a before and after video ad'], ['x-claymation', 'Claymation', 'a claymation video ad'], ['x-cinematic-story', 'Cinematic story', 'a cinematic story video ad']];
  function reducedMotion(){ try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function fmtNum(n){ try { return new Intl.NumberFormat(state.host.locale || undefined, n >= 100000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }).format(n); } catch (e) { return String(Math.round(n)); } }
  function mmss(sec){ sec = Math.max(0, Math.round(+sec || 0)); var m = Math.floor(sec / 60), r = sec % 60; return m + ':' + (r < 10 ? '0' : '') + r; }
  function homeCols(){ var w = window.innerWidth || 1100; return w >= 900 ? 6 : w >= 640 ? 4 : 3; }
  function fitRows(n, rows){ var c = homeCols(); var m = Math.min(n, c * (rows || 2)); return m > c ? m - (m % c) : m; }
  function renderJobs(){ return activeJobs().filter(function(j){ return j.render !== false; }); }
  function brandName(){ var d = D(); return (d.profile && d.profile.name) || (d.brand && d.brand.name) || ''; }
  function homeView(){
    var d = D(); var p = d.profile; var nm = brandName(); var c = state.composer;
    var html = '<section class="hx"><span class="hm" aria-hidden="true">' + BLOOM + '</span>'
      + '<h1>' + (nm ? 'What should we make for ' + esc(nm) + '?' : 'What would you like to make?') + '</h1>'
      + '<p class="lead">Describe an ad or a post in your own words. Hermoso makes it right here in the chat.</p>'
      + '<div class="cmp"><div class="mchips" id="mchips">' + c.mentions.map(function(m, i){ return '<span class="mchip">' + (m.thumb ? '<img alt="" src="' + esc(m.thumb) + '">' : '') + esc(m.name) + '<button data-act="mention-remove" data-i="' + i + '" aria-label="Remove ' + esc(m.name) + '">&#215;</button></span>'; }).join('') + '</div>'
      + '<textarea id="composer" rows="2" placeholder="Describe your ad, post or question" aria-label="Message to Hermoso"></textarea>'
      + '<div class="menu" id="mmenu" role="listbox" hidden></div>'
      + '<div class="crow"><button class="plus" data-act="attach" aria-label="Add a product, creator or Library item" title="Add a product, creator or Library item">' + svg('plus') + '</button>'
      + '<span class="hint">Sends to this chat. Type @ to add a product, creator or file.</span>'
      + '<button class="go" data-act="send" id="sendBtn" aria-label="Send to the chat">Send' + svg('up') + '</button></div></div></section>';
    html += connectCardHtml(d);
    html += '<section class="sec"><div class="sh"><h2>Start something</h2></div><div class="starts">' + STARTERS.map(startCard).join('') + '</div></section>';
    html += recentHtml(d);
    var live = renderJobs().length;
    var conn = d.connections ? d.connections.filter(function(x){ return x.connected; }).length : null;
    html += '<section class="sec"><div class="sh"><h2>Your workspace</h2></div><div class="mgrid">'
      + mcard('tab', 'library', 'grid', 'Library', 'Your creations')
      + mcard('tab', 'jobs', 'spark', 'Renders', live ? live + ' in progress' : 'All renders')
      + mcard('tab', 'calendar', 'calendar', 'Calendar', 'Scheduled posts')
      + mcard('tab', 'ads', 'chart', 'Ads', 'Your campaigns')
      + mcard('setup', 'connections', 'link', 'Connections', conn == null ? 'Your accounts' : conn ? conn + ' connected' : 'None yet')
      + mcard('setup', 'brand', 'user', p ? 'Profile' : 'Set up profile', p ? (p.name || 'Your profile') : 'From your website', p && p.logo && state.badImg.indexOf(p.logo) < 0 ? p.logo : '')
      + '</div></section>';
    if (d.notes && d.notes.brand) html += sectionNote('brand');
    return html;
  }
  function startCard(s){
    var base = D().examples || '';
    return '<button class="scard" data-act="' + s.act + '"' + (s.format ? ' data-format="' + s.format + '"' : '') + (s.text ? ' data-text="' + esc(s.text) + '"' : '') + '>'
      + (base ? '<img alt="" src="' + esc(base + s.img + '.jpg') + '">' + (s.loop ? '<video muted loop playsinline preload="none" aria-hidden="true" data-src="' + esc(base + s.img + '.mp4') + '"></video>' : '') : '<span class="art"></span>')
      + '<span class="tag">' + svg(s.icon) + esc(s.tag) + '</span><span class="cap"><b>' + esc(s.title) + '</b><span>' + esc(s.sub) + '</span></span></button>';
  }
  function recentHtml(d){
    if (d.notes && d.notes.library) return '<section class="sec"><div class="sh"><h2>Recent</h2></div>' + sectionNote('library') + '</section>';
    var live = renderJobs(); var items = d.items || [];
    var tiles = live.map(liveTile).concat(items.map(function(a, i){ return itemTile(a, i); }));
    if (tiles.length) {
      return '<section class="sec"><div class="sh"><h2>Recent</h2>' + (live.length ? '<span class="sub">' + live.length + ' rendering now</span>' : '')
        + '<button class="more" data-act="tab" data-view="library">See all' + svg('chevr') + '</button></div>'
        + '<div class="recent">' + tiles.slice(0, fitRows(tiles.length, 2)).join('') + '</div></section>';
    }
    if (!('items' in d) || !d.examples) return '';
    var nm = brandName();
    return '<section class="sec"><div class="sh"><h2>Start from an example</h2><span class="sub">What you make shows up here</span></div><div class="xgrid">'
      + EXAMPLES.slice(0, fitRows(EXAMPLES.length, 1)).map(function(x){ return '<button class="xt" data-act="prefill" data-text="' + esc('Make ' + x[2] + ' for ' + (nm || 'my brand') + '.') + '" aria-label="' + esc('Start from ' + x[1]) + '"><img alt="" loading="lazy" src="' + esc(d.examples + x[0] + '.jpg') + '"><span class="cap">' + esc(x[1]) + '</span></button>'; }).join('')
      + '</div></section>';
  }
  function liveTile(j){
    var p = +j.progress || 0; if (p > 0 && p <= 1) p *= 100; p = Math.max(0, Math.min(100, Math.round(p)));
    var st = j.status === 'queued' ? 'Queued' : 'Rendering';
    return '<button class="rt live" data-act="tab" data-view="jobs" aria-label="' + esc((j.label || 'Render') + ', ' + st + (p ? ' ' + p + '%' : '')) + '"><span class="glow"></span><span class="in">'
      + '<span class="st"><i aria-hidden="true"></i>' + st + '</span>'
      + '<span><b>' + esc(j.label || 'Your render') + '</b><span class="pc">' + esc([j.stage, p ? p + '%' : ''].filter(Boolean).join(' · ') || (j.model || 'Working on it')) + '</span>'
      + '<span class="bar">' + (p ? '<i style="width:' + p + '%"></i>' : '<i class="busy"></i>') + '</span></span></span></button>';
  }
  function itemTile(a, i){
    var video = a.kind === 'video';
    return '<button class="rt' + (state.selected.indexOf(a.url) >= 0 ? ' sel' : '') + '" data-act="open-item" data-i="' + i + '" aria-label="' + esc((video ? 'Video' : 'Image') + (a.model ? ', ' + a.model : '') + (a.age ? ', ' + a.age : '')) + '">'
      + (a.thumb ? '<img loading="lazy" alt="" src="' + esc(a.thumb) + '">' : '<span class="ph">' + esc(a.kind || 'asset') + '</span>')
      + (video ? '<span class="vb">' + svg('play') + (a.dur ? esc(mmss(a.dur)) : 'Video') + '</span>' : '') + '</button>';
  }
  function mcard(act, target, icon, title, sub, img){
    return '<button class="gcard" data-act="' + act + '" ' + (act === 'setup' ? 'data-step' : 'data-view') + '="' + target + '"><span class="mi" aria-hidden="true">' + (img ? '<img alt="" src="' + esc(img) + '">' : svg(icon)) + '</span><span class="mt"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></span></button>';
  }
  function homeSkeleton(){
    var four = '<div class="skel" style="aspect-ratio:4/5"></div>';
    return '<section class="hx" aria-busy="true"><div class="skel" style="height:34px;width:62%;margin:12px auto 14px"></div><div class="skel" style="height:118px;border-radius:20px"></div></section>'
      + '<section class="sec"><div class="starts">' + four + four + four + four + '</div></section>';
  }
  function connectCardHtml(d){
    var c = d.connectCard; if (!c || !c.channels || !c.channels.length) return '';
    return '<div class="ccard" data-connect-card="1"><div class="ct"><b>Post what you make from this chat</b><span class="s">No posting channel is connected yet. Sign in once on the platform, then ask here to post or schedule.</span></div><div class="row">'
      + c.channels.map(function(x){ return '<button class="btn primary" data-act="open-link" data-url="' + esc(x.url) + '">' + esc(x.name) + '</button>'; }).join('')
      + '<button class="btn" data-act="setup" data-step="connections">All channels</button></div></div>';
  }
  function attachMention(){
    var ta = $('composer'); if (!ta) return;
    var pos = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
    var pre = ta.value.slice(0, pos); var ins = pre && !/\s$/.test(pre) ? ' @' : '@';
    ta.value = pre + ins + ta.value.slice(pos); ta.focus(); var np = pos + ins.length; try { ta.setSelectionRange(np, np); } catch (e) {}
    updateMenu();
  }
  function prefill(text){
    var ta = $('composer'); if (!ta || !text) return;
    ta.value = text; ta.focus(); try { ta.setSelectionRange(text.length, text.length); } catch (e) {}
    ta.style.height = 'auto'; ta.style.height = Math.min(200, ta.scrollHeight) + 'px';
    try { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) {}
    reportSize();
  }

  function mentionPool(){
    var d = D(); var out = [];
    (d.brands || []).forEach(function(b){ out.push({ kind: 'brand', id: b.id, name: b.name || b.id, sub: b.active ? 'Profile, active' : 'Profile' }); });
    (d.creators || []).forEach(function(c){ out.push({ kind: 'creator', id: c.id, name: c.name || 'Creator', thumb: c.thumb, sub: c.preset ? 'Preset creator' : 'Saved creator' }); });
    (d.products || []).forEach(function(p, i){ out.push({ kind: 'product', id: p.url, url: p.url, name: p.label || ('Product photo ' + (i + 1)), thumb: p.thumb, sub: 'Product photo' }); });
    (d.items || []).forEach(function(a, i){ out.push({ kind: 'asset', id: a.url, url: a.url, name: (a.kind === 'video' ? 'Video' : 'Image') + (a.age ? ' · ' + a.age : '') + (a.model ? ' · ' + a.model : ''), thumb: a.thumb, sub: 'Library', asset: a }); });
    return out;
  }
  function mentionQuery(ta){
    var upto = ta.value.slice(0, ta.selectionStart || 0);
    var m = /(^|\s)@([^\s@]{0,40})$/.exec(upto);
    return m ? m[2].toLowerCase() : null;
  }
  function updateMenu(){
    var ta = $('composer'); var menu = $('mmenu'); if (!ta || !menu) return;
    var q = mentionQuery(ta);
    if (q == null) { menu.hidden = true; state.composer.menu = []; return; }
    if (!state.composer.loadingPool && !('creators' in D()) && !('products' in D())) { state.composer.loadingPool = true; load(['creators', 'products']).then(function(){ var t = $('composer'); if (t) { t.focus(); updateMenu(); } }); }
    var list = mentionPool().filter(function(x){ return !q || String(x.name).toLowerCase().indexOf(q) >= 0 || String(x.sub).toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
    state.composer.menu = list; if (state.composer.hi >= list.length) state.composer.hi = 0;
    menu.innerHTML = list.length ? list.map(function(x, i){ return '<button role="option" data-act="mention-pick" data-i="' + i + '" aria-selected="' + (i === state.composer.hi) + '">' + (x.thumb ? '<img alt="" src="' + esc(x.thumb) + '">' : '<span class="sq"></span>') + '<span>' + esc(x.name) + '</span><span class="k">' + esc(x.sub) + '</span></button>'; }).join('') : '<div class="note">Nothing matches.</div>';
    menu.hidden = false; reportSize();
  }
  function pickMention(i){
    var x = state.composer.menu[i]; var ta = $('composer'); if (!x || !ta) return;
    var pos = ta.selectionStart || 0; var before = ta.value.slice(0, pos).replace(/@[^\s@]{0,40}$/, ''); var after = ta.value.slice(pos);
    ta.value = before + after; state.composer.text = ta.value;
    if (!state.composer.mentions.some(function(m){ return m.kind === x.kind && m.id === x.id; })) state.composer.mentions.push(x);
    $('mmenu').hidden = true; state.composer.menu = [];
    $('mchips').innerHTML = state.composer.mentions.map(function(m, j){ return '<span class="mchip">' + (m.thumb ? '<img alt="" src="' + esc(m.thumb) + '">' : '') + esc(m.name) + '<button data-act="mention-remove" data-i="' + j + '" aria-label="Remove ' + esc(m.name) + '">&#215;</button></span>'; }).join('');
    ta.focus(); ta.setSelectionRange(before.length, before.length); reportSize();
  }
  function mentionBlock(m){
    if (m.kind === 'asset' && m.asset) return assetBlock(m.asset);
    if (m.kind === 'brand') return { type: 'text', text: 'Hermoso profile "' + m.name + '" (profile id ' + m.id + '). If it is not the active profile, switch to it with use_brand first.', _meta: { 'openai/title': ('Profile: ' + m.name).slice(0, 80) } };
    if (m.kind === 'creator') return { type: 'text', text: 'Hermoso creator "' + m.name + '" (creator id ' + m.id + '). Cast them with the creator option when making a video.', _meta: { 'openai/title': ('Creator: ' + m.name).slice(0, 80) } };
    return { type: 'text', text: 'Product photo "' + m.name + '": ' + m.url + '. Use this exact image as the product.', _meta: { 'openai/title': ('Product: ' + m.name).slice(0, 80) } };
  }
  function sendComposer(){
    var ta = $('composer'); var text = ta ? ta.value.trim() : '';
    if (!text && !state.composer.mentions.length) { if (ta) ta.focus(); return; }
    var content = [{ type: 'text', text: text || 'Use these.' }].concat(state.composer.mentions.map(mentionBlock));
    sendMessage(content).then(function(ok){ if (ok) { state.composer.mentions = []; if ($('composer')) $('composer').value = ''; render(); } });
  }

  function libraryView(){
    var d = D(); var items = d.items || [];
    if (d.notes && d.notes.library) return sectionNote('library');
    if (!items.length) return '<div class="note">Nothing here yet. Ask Hermoso for an image or video ad and it will appear here.</div>';
    var f = focused();
    return '<div class="grid">' + items.map(function(a, i){ return tileHtml(a, i, 'focus', state.selected.indexOf(a.url) >= 0) + (f && i === state.focus ? detailHtml(f) : ''); }).join('') + '</div>';
  }
  function jobsView(){
    var d = D(); var jobs = d.jobs || [];
    if (d.notes && d.notes.jobs) return sectionNote('jobs');
    var live = renderJobs();
    var other = activeJobs().filter(function(j){ return j.render === false; });
    var done = jobs.filter(function(j){ return j.render !== false && live.indexOf(j) < 0 && other.indexOf(j) < 0; }).slice(0, 8);
    var row = function(j){
      var pct = Math.max(0, Math.min(100, Math.round(+j.progress || 0)));
      return '<div class="item">' + (j.thumb ? '<img alt="" src="' + esc(j.thumb) + '">' : '')
        + '<div class="grow"><div class="t">' + esc(j.label || j.type || 'Render') + '</div>'
        + '<div class="s">' + esc([j.statusText, j.model, j.stage].filter(Boolean).join(' · ')) + '</div>'
        + ((j.status === 'queued' || j.status === 'running') && j.render !== false ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '')
        + '</div></div>';
    };
    var html = '<h3>In progress</h3>' + (live.length ? '<div class="list">' + live.map(row).join('') + '</div>' : '<div class="note">No renders in progress.</div>');
    if (done.length) html += '<h3>Recent</h3><div class="list">' + done.map(row).join('') + '</div>';
    if (other.length) html += '<h3>Also queued</h3><div class="note">Posts and emails waiting to go out. They are not renders.</div><div class="list">' + other.map(row).join('') + '</div>';
    return html;
  }

  var POST_STATUS = { queued: 'Scheduled', scheduled: 'Scheduled', running: 'Posting', done: 'Posted', posted: 'Posted', partial: 'Partly posted', error: 'Failed', failed: 'Failed', cancelled: 'Cancelled' };
  function tz(){ try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }
  function when(at, opts){ if (!at) return ''; var t = new Date(at); if (isNaN(t)) return ''; try { return t.toLocaleString(state.host.locale || undefined, opts || { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return t.toISOString(); } }
  function localInput(t){ var p = function(n){ return (n < 10 ? '0' : '') + n; }; return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()) + 'T' + p(t.getHours()) + ':' + p(t.getMinutes()); }
  function loc(){ return state.host.locale || undefined; }
  function narrow(){ return (window.innerWidth || 1100) < 640; }
  function calList(){ return (window.innerWidth || 1100) < 680; }
  function fmtMoney(v, cur){
    if (v == null || !isFinite(v)) return '';
    try { if (cur) return new Intl.NumberFormat(loc(), { style: 'currency', currency: cur, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v); } catch (e) {}
    try { return new Intl.NumberFormat(loc(), { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(v) + (cur ? ' ' + cur : ''); } catch (e) { return String(v); }
  }
  function fmtCount(v){ if (v == null || !isFinite(v)) return ''; try { return new Intl.NumberFormat(loc(), { maximumFractionDigits: v % 1 ? 1 : 0 }).format(v); } catch (e) { return String(v); } }
  function plainTimes(s){ return String(s || '').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z/g, function(m){ return when(m) || m; }); }
  function errText(e){ return String(e && e.message || e || '').replace(/^(Error:\s*)+/, '').trim() || 'That did not work.'; }
  function skel(n, cls){ var h = ''; for (var i = 0; i < n; i++) h += '<div class="skel ' + (cls || '') + '"></div>'; return h; }

  var CAL_TEXT = { scheduled: 'Scheduled', waiting: 'Needs attention', held: 'Waiting', moved: 'In its own post', posting: 'Posting now', published: 'Published', partial: 'Partly published', failed: 'Failed', cancelled: 'Cancelled' };
  function weekStart(){
    var l = loc() || navigator.language || 'en-US';
    try { var L = new Intl.Locale(l); var wi = (typeof L.getWeekInfo === 'function' && L.getWeekInfo()) || L.weekInfo; if (wi && wi.firstDay) return wi.firstDay % 7; } catch (e) {}
    return /^en-(US|CA)|^(ja|ko|zh|he|pt-BR)/.test(l) ? 0 : 1;
  }
  function sod(t){ var x = new Date(t); x.setHours(0, 0, 0, 0); return x; }
  function addDays(t, n){ var x = new Date(t); x.setDate(x.getDate() + n); return x; }
  function ymd(t){ var p = function(n){ return (n < 10 ? '0' : '') + n; }; return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()); }
  function fromYmd(s){ var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  function calAnchor(){ return state.cal.anchor ? new Date(state.cal.anchor) : sod(new Date()); }
  function calDays(){
    var a = calAnchor(); var ws = weekStart(); var out = []; var s, n;
    if (state.cal.mode === 'month') {
      var first = new Date(a.getFullYear(), a.getMonth(), 1); var last = new Date(a.getFullYear(), a.getMonth() + 1, 0);
      s = addDays(first, -((first.getDay() - ws + 7) % 7));
      n = Math.ceil((Math.round((last - s) / 864e5) + 1) / 7) * 7;
    } else { s = addDays(sod(a), -((a.getDay() - ws + 7) % 7)); n = 7; }
    for (var i = 0; i < n; i++) out.push(addDays(s, i));
    return out;
  }
  function calSpan(ds){ return { from: ds[0].getTime(), to: addDays(ds[ds.length - 1], 1).getTime() - 1 }; }
  function calStore(){ return { posts: [], spans: [], notes: [], labels: {}, born: Date.now() }; }
  function calAdd(st, c){
    var at = {}; var k; st.posts.forEach(function(p, i){ at[p.id] = i; });
    (c.posts || []).forEach(function(p){ if (at[p.id] == null) { at[p.id] = st.posts.length; st.posts.push(p); } else st.posts[at[p.id]] = p; });
    for (k in (c.labels || {})) st.labels[k] = c.labels[k];
    var f = Date.parse(c.from), t = Date.parse(c.to); if (f <= t) st.spans.push([f, t]);
    if (c.note) st.notes.push([f, t, c.note]);
    return st;
  }
  function calGap(stores, f, t){
    var sp = []; stores.forEach(function(x){ if (x) sp = sp.concat(x.spans); });
    sp.sort(function(a, b){ return a[0] - b[0]; });
    for (var i = 0; i < sp.length && f <= t; i++) { if (sp[i][1] < f) continue; if (sp[i][0] > f) return [f, Math.min(t, sp[i][0] - 1)]; f = sp[i][1] + 1; }
    return f <= t ? [f, t] : null;
  }
  function calHas(){ return !!(state.cal.rich || state.cal.grid); }
  function calUses(){ return state.cal.mode === 'month' ? [state.cal.grid, state.cal.rich] : [state.cal.rich]; }
  function calCovered(){ var sp = calSpan(calDays()); return !calGap(calUses(), sp.from, sp.to); }
  function calNote(){ var n = '', sp = calSpan(calDays()); calUses().forEach(function(x){ if (x) x.notes.forEach(function(q){ if (q[0] <= sp.to && q[1] >= sp.from) n = q[2]; }); }); return n; }
  function dayRead(day){ return !calGap([state.cal.rich, state.cal.grid], day.getTime(), addDays(day, 1).getTime() - 1); }
  function calKey(){ var q = calSpan(calDays()); return state.cal.mode + '|' + q.from + '|' + q.to; }
  function calAsk(into, f, t, grid){
    var got = null;
    return fetchSections(['calendar'], { from: new Date(f).toISOString(), to: new Date(t).toISOString(), grid: !!grid }, 45000, function(sc){
      if (sc.notes && sc.notes.calendar) throw new Error(sc.notes.calendar);
      got = sc.cal; delete sc.cal; return true;
    }).then(function(){
      var a = got && Date.parse(got.from), b = got && Date.parse(got.to);
      if (!got || !(a <= b) || b < f || a > t) throw new Error('Some posts did not arrive.');
      calAdd(into, got);
    });
  }
  function calWeeks(ds){
    var w = []; for (var i = 0; i < ds.length; i += 7) w.push([ds[i].getTime(), addDays(ds[Math.min(i + 6, ds.length - 1)], 1).getTime() - 1]);
    var n = Date.now(), k = 0; w.forEach(function(x, j){ if (x[0] <= n && x[1] >= n) k = j; });
    return w.slice(k).concat(w.slice(0, k).reverse());
  }
  function ensureCal(force){
    if (state.cal.loading) { if (force) { state.cal.again = true; render(); } return; }
    var want = calKey(); var whole = false; var grid = state.cal.mode === 'month'; var weeks = calWeeks(calDays()); var name = grid ? 'grid' : 'rich';
    var keep = force && calCovered(); var st = force || !state.cal[name] ? calStore() : state.cal[name];
    var show = function(){ if (state.cal[name] === st) return; state.cal[name] = st; if (force) { state.cal[grid ? 'rich' : 'grid'] = null; state.cal.dayTried = ''; } };
    state.cal.loading = true; state.cal.tried = want; state.cal.err = null;
    var next = function(n){
      if (calKey() !== want) return;
      var gap = null; for (var i = 0; i < weeks.length && !gap; i++) gap = calGap(force || !grid ? [st] : [st, state.cal.rich], weeks[i][0], weeks[i][1]);
      if (!gap) { show(); whole = true; return; }
      if (n > 80) throw new Error('Some posts did not arrive.');
      return calAsk(st, gap[0], gap[1], grid).then(function(){ if (!keep) { show(); render(); } return next(n + 1); });
    };
    Promise.resolve(1).then(next)
      .catch(function(e){ state.cal.err = { key: want, text: errText(e) }; })
      .then(function(){
        var redo = state.cal.again || (force && !whole && want !== calKey()); state.cal.loading = false; state.cal.again = false;
        if (redo) return ensureCal(true);
        render(); syncCalContext(); if (want !== calKey() && !calCovered()) ensureCal();
      });
    render();
  }
  function ensureDay(k){
    var day = fromYmd(k); var c = state.cal; if (!day || c.dayBusy) return;
    var f = day.getTime(), t = addDays(day, 1).getTime() - 1; var st = c.rich || (c.rich = calStore());
    c.dayBusy = k; c.dayTried = k; c.dayErr = '';
    var next = function(n){ var gap = calGap([st], f, t); if (!gap) return; if (n > 20) throw new Error('Some posts did not arrive.'); return calAsk(st, gap[0], gap[1], false).then(function(){ return next(n + 1); }); };
    Promise.resolve(1).then(next).catch(function(){ c.dayErr = k; }).then(function(){ c.dayBusy = ''; render(); });
  }
  function calMoved(){ if (!calCovered()) return; var old = calUses().some(function(x){ return x && Date.now() - x.born > 120000; }); if (old) ensureCal(true); else syncCalContext(); }
  function calLabel(id){ var r = state.cal.rich, g = state.cal.grid; return (r && r.labels[id]) || (g && g.labels[id]) || id; }
  function ensurePost(id){
    var c = state.cal; if (!id || c.full[id] || c.postBusy === id) return;
    c.postBusy = id; c.postErr = '';
    fetchSections([], { postId: id }, 45000).catch(function(){}).then(function(){ if (c.postBusy === id) c.postBusy = ''; if (!c.full[id] && c.open === id) c.postErr = id; render(); });
  }
  function chansOf(p){ return p.chans && p.chans.length ? p.chans : (p.channels || []).map(function(id){ return { id: id, label: calLabel(id) }; }); }
  function calAll(){
    var seen = {}; var out = [];
    [state.cal.rich, state.cal.grid].forEach(function(x){ if (x) x.posts.forEach(function(p){ if (!seen[p.id]) { seen[p.id] = 1; out.push(p); } }); });
    return out;
  }
  function calPosts(){ var ch = state.cal.ch; return calAll().filter(function(p){ return p.at && (!ch || (p.channels || []).indexOf(ch) >= 0); }); }
  function postsOn(posts, day){ var k = ymd(day); return posts.filter(function(p){ return ymd(new Date(p.at)) === k; }).sort(function(a, b){ return new Date(a.at) - new Date(b.at); }); }
  function findPost(id){
    var all = calAll().concat(D().scheduled || [], D().history || []);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function chanText(p){ return chansOf(p).map(function(h){ return h.label; }).join(', '); }
  function chanShort(p){ var a = chansOf(p).map(function(h){ return h.label; }); return a.length > 1 ? a[0] + ' +' + (a.length - 1) : (a[0] || ''); }
  function acctText(p){ var a = []; (p.chans || []).forEach(function(h){ if (h.account && a.indexOf(h.account) < 0) a.push(h.account); }); return a.join(', '); }
  function calTitle(ds){
    if (state.cal.mode === 'month') return when(calAnchor(), { month: 'long', year: 'numeric' });
    var a = ds[0], b = ds[6]; var same = a.getMonth() === b.getMonth();
    return when(a, { month: 'short', day: 'numeric' }) + ' – ' + when(b, same ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  }
  function calControls(ds){
    var m = state.cal.mode;
    return '<div class="ctl">'
      + '<div class="seg2" role="group" aria-label="Calendar view"><button data-act="cal-mode" data-v="week" aria-pressed="' + (m === 'week') + '">Week</button><button data-act="cal-mode" data-v="month" aria-pressed="' + (m === 'month') + '">Month</button></div>'
      + '<div class="navg"><button class="icon" data-act="cal-nav" data-d="-1" aria-label="Previous ' + m + '">' + svg('chevl') + '</button><button class="btn sm" data-act="cal-nav" data-d="0">Today</button><button class="icon" data-act="cal-nav" data-d="1" aria-label="Next ' + m + '">' + svg('chevr') + '</button></div>'
      + '<b class="rng">' + esc(calTitle(ds)) + '</b>'
      + (state.cal.loading ? '<span class="spin" role="status" aria-label="Loading"></span>' : '')
      + '</div>';
  }
  function calChips(){
    var seen = {}; var list = [];
    calAll().forEach(function(p){ chansOf(p).forEach(function(h){ if (!seen[h.id]) { seen[h.id] = 1; list.push(h); } }); });
    list.sort(function(a, b){ return a.label < b.label ? -1 : 1; });
    if (list.length < 2 && !state.cal.ch) return '';
    return '<div class="chips" role="group" aria-label="Channel"><button class="chip" data-act="cal-ch" data-v="" aria-pressed="' + (!state.cal.ch) + '">All channels</button>'
      + list.map(function(h){ return '<button class="chip" data-act="cal-ch" data-v="' + esc(h.id) + '" aria-pressed="' + (state.cal.ch === h.id) + '">' + esc(h.label) + '</button>'; }).join('') + '</div>';
  }
  function stDot(p){ return '<i class="sd" aria-hidden="true"></i>'; }
  function postCard(p){
    return '<button class="cp s-' + esc(p.state) + (p.editable ? '' : ' ro') + (state.cal.open === p.id ? ' open' : '') + '" data-act="cal-open" data-id="' + esc(p.id) + '"' + (p.editable ? ' draggable="true"' : '')
      + ' aria-label="' + esc(when(p.at) + ', ' + chanText(p) + ', ' + (CAL_TEXT[p.state] || '')) + '">'
      + '<span class="cpt">' + stDot(p) + '<span>' + esc(when(p.at, { hour: 'numeric', minute: '2-digit' })) + '</span></span>'
      + (p.thumb ? '<span class="cpi"><img alt="" loading="lazy" src="' + esc(p.thumb) + '">' + (p.media === 'video' ? '<span class="vt" aria-hidden="true">' + svg('play') + '</span>' : '') + '</span>' : '')
      + '<span class="cpn">' + esc(chanText(p)) + '</span>'
      + (p.message ? '<span class="cpc">' + esc(p.message) + '</span>' : '')
      + (acctText(p) ? '<span class="cpa">' + esc(acctText(p)) + '</span>' : '')
      + '</button>';
  }
  function agendaRow(p){
    return '<button class="ar s-' + esc(p.state) + '" data-act="cal-open" data-id="' + esc(p.id) + '">'
      + '<span class="ari">' + (p.thumb ? '<img alt="" loading="lazy" src="' + esc(p.thumb) + '">' : svg(p.media === 'video' ? 'video' : 'image')) + '</span>'
      + '<span class="art"><span class="arh">' + stDot(p) + '<b>' + esc(when(p.at, { hour: 'numeric', minute: '2-digit' })) + '</b><span>' + esc(chanText(p)) + '</span></span>'
      + (p.message ? '<span class="arc">' + esc(p.message) + '</span>' : '')
      + '<span class="ara">' + esc([CAL_TEXT[p.state] || '', acctText(p)].filter(Boolean).join(' · ')) + '</span></span>'
      + '<span class="chev" aria-hidden="true">' + svg('chevr') + '</span></button>';
  }
  function weekGrid(ds, posts){
    var today = ymd(new Date()); var t0 = sod(new Date()).getTime();
    return '<div class="wk">' + ds.map(function(day){
      var k = ymd(day); var list = postsOn(posts, day); var past = day.getTime() < t0;
      return '<section class="wd' + (k === today ? ' today' : '') + (past ? ' past' : '') + '" data-date="' + k + '"' + (past ? '' : ' data-drop="1"') + ' aria-label="' + esc(when(day, { weekday: 'long', month: 'long', day: 'numeric' })) + '">'
        + '<div class="wdh"><span>' + esc(when(day, { weekday: 'short' })) + '</span><b>' + day.getDate() + '</b></div>'
        + list.map(postCard).join('') + '</section>';
    }).join('') + '</div>';
  }
  function agenda(ds, posts, sure){
    var today = ymd(new Date()); var html = '';
    ds.forEach(function(day){
      var list = postsOn(posts, day); var k = ymd(day);
      if (!list.length && (k !== today || !sure)) return;
      html += '<div class="ad-day' + (k === today ? ' today' : '') + '"><div class="adh">' + esc(when(day, { weekday: 'long', month: 'short', day: 'numeric' })) + (k === today ? ' <span class="pill">Today</span>' : '') + '</div>'
        + (list.length ? '<div class="alist">' + list.map(agendaRow).join('') + '</div>' : sure ? '<div class="s pad">Nothing scheduled today.</div>' : '') + '</div>';
    });
    return html;
  }
  function monthGrid(ds, posts, small){
    var today = ymd(new Date()); var t0 = sod(new Date()).getTime(); var month = calAnchor().getMonth(); var sel = state.cal.day;
    var head = ds.slice(0, 7).map(function(d){ return '<span>' + esc(when(d, { weekday: small ? 'narrow' : 'short' })) + '</span>'; }).join('');
    return '<div class="mg' + (small ? ' small' : '') + '"><div class="mgh" aria-hidden="true">' + head + '</div><div class="mgb">' + ds.map(function(day){
      var k = ymd(day); var list = postsOn(posts, day); var past = day.getTime() < t0;
      var there = dayRead(day); if (!there) list = [];
      var cls = 'mc' + (there ? '' : state.cal.loading ? ' wait' : ' unread') + (day.getMonth() !== month ? ' out' : '') + (k === today ? ' today' : '') + (k === sel ? ' sel' : '') + (past ? ' past' : '');
      var inner = small
        ? '<span class="dots">' + list.slice(0, 4).map(function(p){ return '<i class="sd s-' + esc(p.state) + '"></i>'; }).join('') + '</span>'
        : list.slice(0, 3).map(function(p){ return '<button class="mi s-' + esc(p.state) + '" data-act="cal-open" data-id="' + esc(p.id) + '"' + (p.editable ? ' draggable="true"' : '') + ' aria-label="' + esc(when(p.at) + ', ' + chanText(p) + ', ' + (CAL_TEXT[p.state] || '')) + '">' + stDot(p) + '<span><b>' + esc(when(p.at, { hour: 'numeric', minute: '2-digit' })) + '</b> ' + esc(chanShort(p)) + '</span></button>'; }).join('')
          + (list.length > 3 ? '<span class="more">+' + (list.length - 3) + ' more</span>' : '');
      return '<div class="' + cls + '" data-act="cal-day" data-v="' + k + '" data-date="' + k + '"' + (past ? '' : ' data-drop="1"') + ' role="button" tabindex="0" aria-label="' + esc(when(day, { weekday: 'long', month: 'long', day: 'numeric' }) + (!there ? (state.cal.loading ? ', loading' : ', not loaded') : list.length ? ', ' + list.length + ' post' + (list.length === 1 ? '' : 's') : '')) + '">'
        + '<span class="dn">' + day.getDate() + '</span>' + inner + '</div>';
    }).join('') + '</div></div>';
  }
  function dayList(posts, sure){
    var k = state.cal.day; var day = fromYmd(k); if (!day) return '';
    var list = postsOn(posts, day); var c = state.cal;
    var full = !calGap([c.rich], day.getTime(), addDays(day, 1).getTime() - 1);
    if (!full && list.length && c.dayTried !== k && !c.dayBusy) setTimeout(function(){ ensureDay(k); }, 0);
    if (!full && c.dayErr === k && list.length) return '<div class="note err left">The captions and pictures could not be loaded. <button class="btn sm" data-act="cal-dayload" data-v="' + k + '">Try again</button></div>' + dayBody(day, list, sure);
    return dayBody(day, list, sure);
  }
  function dayBody(day, list, sure){
    return '<div class="ad-day"><div class="adh">' + esc(when(day, { weekday: 'long', month: 'long', day: 'numeric' })) + '</div>'
      + (list.length ? '<div class="alist">' + list.map(agendaRow).join('') + '</div>' : sure ? '<div class="s pad">Nothing on this day.</div>' : '') + '</div>';
  }
  function calendarView(){
    var d = D();
    if (state.cal.open) { var op = findPost(state.cal.open); if (op) return postPage(op); state.cal.open = null; }
    var ds = calDays(); var sp = calSpan(ds);
    if (!calCovered() && !state.cal.loading && state.cal.tried !== calKey()) setTimeout(function(){ ensureCal(); }, 0);
    var html = calControls(ds) + calChips();
    var again = ' <button class="btn sm" data-act="cal-reload">Try again</button></div>';
    var bad = state.cal.loading ? '' : state.cal.err && state.cal.err.key === calKey() ? state.cal.err.text : (d.notes && d.notes.calendar) || '';
    var covered = calCovered(); var note = calNote();
    var sure = covered && !bad && !note && !state.cal.loading;
    var posts = calPosts();
    var inView = posts.filter(function(p){ var t = Date.parse(p.at); return t >= sp.from && t <= sp.to; });
    if (bad) html += '<div class="note err left">' + (inView.length ? 'Some of these posts could not be loaded. ' : 'These posts could not be loaded. ') + esc(errText(bad)) + again;
    else if (note) html += '<div class="note left">' + esc(note) + again;
    if (!covered && !inView.length) { if (!bad) html += '<div class="wk sk">' + skel(calList() ? 3 : 7, 'skday') + '</div>'; }
    else if (state.cal.mode === 'month') {
      if (!state.cal.day && narrow()) { var td = sod(new Date()); if (td.getMonth() === calAnchor().getMonth() && td.getFullYear() === calAnchor().getFullYear()) state.cal.day = ymd(td); }
      var sd = fromYmd(state.cal.day); if (state.cal.day && !(sd && sd.getTime() >= sp.from && sd.getTime() <= sp.to)) state.cal.day = null;
      html += monthGrid(ds, posts, narrow()) + (state.cal.day ? dayList(posts, sure) : '');
    } else html += calList() ? agenda(ds, posts, sure) : weekGrid(ds, posts);
    if (sure && !inView.length) {
      var past = sp.to < Date.now(); var now = !past && sp.from <= Date.now();
      html += '<div class="empty"><span>' + (past ? 'Nothing was posted ' : 'Nothing scheduled ') + (state.cal.mode === 'month' ? 'in ' + esc(when(calAnchor(), { month: 'long' })) : now ? 'this week' : esc(calTitle(ds))) + (state.cal.ch ? ' on ' + esc(chanLabel(state.cal.ch)) : '') + '.</span>' + (past ? '' : '<button class="btn primary" data-act="cal-sched">Schedule a post</button>') + '</div>';
    } else if (inView.length && !(state.cal.mode === 'month' ? narrow() : calList())) {
      html += '<div class="legend" aria-hidden="true"><span class="s-scheduled">' + stDot() + 'Scheduled</span><span class="s-published">' + stDot() + 'Published</span><span class="s-failed">' + stDot() + 'Failed</span>' + (state.cal.mode === 'week' ? '<span class="hint2">Drag a scheduled post to another day to move it.</span>' : '') + '</div>';
    }
    return '<div class="dash cal' + (state.cal.loading && covered ? ' busy' : '') + '">' + html + '</div>';
  }
  function chanLabel(id){ return calLabel(id); }
  function mergePost(p, f){
    var o = {}, k; for (k in p) o[k] = p[k]; for (k in f) if (f[k] != null && f[k] !== '' && !(Array.isArray(f[k]) && !f[k].length)) o[k] = f[k];
    o.chans = (f.chans && f.chans.length ? f.chans : (p.chans || [])).map(function(h){ var r = (p.chans || []).filter(function(x){ return x.id === h.id; })[0]; var c = {}; for (var j in h) c[j] = h[j]; if (r && !c.account) c.account = r.account; return c; });
    return o;
  }
  function postPage(p){
    var full = state.cal.full[p.id]; var f = full ? mergePost(p, full) : p; var lite = !full && p.short, lost = state.cal.postErr === p.id;
    if (!full && !lost && state.cal.postBusy !== p.id) setTimeout(function(){ ensurePost(p.id); }, 0);
    var media = f.media === 'video' && f.playable && f.mediaUrl ? '<video controls playsinline preload="metadata" src="' + esc(f.mediaUrl) + '"' + (f.thumb ? ' poster="' + esc(f.thumb) + '"' : '') + '></video>'
      : f.thumb ? '<img alt="" src="' + esc(f.thumb) + '">' : lite && !lost ? '<span class="ph"><span class="spin" role="status" aria-label="Loading"></span></span>' : '<span class="ph">' + svg(f.media === 'video' ? 'video' : 'image') + '<span>' + (f.media === 'none' ? 'Text only' : '') + '</span></span>';
    var rows = chansOf(f).map(function(h){
      var out = h.ok === true ? '<span class="ok">Published</span>' + (h.url && state.caps && state.caps.openLinks ? '<button class="lnk" data-act="cal-link" data-url="' + esc(h.url) + '">View post</button>' : '')
        : h.ok === false ? '<span class="bad">Failed</span>'
        : h.held ? '<span class="s">' + esc({ waiting: 'Waiting', posting: 'Posting now', cancelled: 'Cancelled', unsure: 'Not confirmed' }[h.held] || 'In its own post') + '</span>'
        : '<span class="s">' + esc(f.short ? (CAL_TEXT[f.state] || '') : f.state === 'waiting' ? 'Waiting' : f.state === 'posting' ? 'Posting now' : f.state === 'cancelled' ? 'Cancelled' : 'Scheduled') + '</span>';
      return '<li><span class="cl"><b>' + esc(h.label) + '</b>' + (h.account ? '<span class="s">' + esc(h.account) + '</span>' : '') + '</span><span class="co">' + out + '</span>'
        + (h.held === 'waiting' && h.until ? '<span class="wh">' + esc('Goes out ' + when(h.until)) + '</span>' : h.held === 'unsure' ? '<span class="wh">It may already be live. Check the account first.</span>' : '')
        + (h.ok === false && h.error ? '<span class="err">' + esc(plainTimes(h.error)) + '</span>' : '') + '</li>';
    }).join('');
    var acts = '';
    if (f.editable) {
      var at = state.cal.draftAt || (f.at ? localInput(new Date(f.at)) : '');
      acts = '<div class="field"><label for="newAt">Move to</label><input type="datetime-local" id="newAt" value="' + esc(at) + '"></div>'
        + '<div class="row"><button class="btn primary" data-act="cal-move" data-id="' + esc(f.id) + '">Move post</button><button class="btn danger" data-act="cal-cancel" data-id="' + esc(f.id) + '">Cancel post</button></div>';
    } else if (f.retry) acts = '<div class="row"><button class="btn primary" data-act="cal-retry" data-id="' + esc(f.id) + '">Retry</button></div>';
    return '<div class="dash pp"><div class="pph"><button class="btn sm back" data-act="cal-close">' + svg('chevl') + '<span>Calendar</span></button><span class="pill st s-' + esc(f.state) + '">' + stDot() + esc(CAL_TEXT[f.state] || f.status) + '</span></div>'
      + '<div class="ppg"><div class="ppm">' + media + '</div><div class="ppi">'
      + '<div class="ppw">' + esc(when(f.at, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) || 'No time set') + '</div>'
      + (tz() ? '<div class="s">' + esc(tz().replace(/_/g, ' ')) + ' time</div>' : '')
      + (rows ? '<ul class="chl">' + rows + '</ul>' : '')
      + (f.note ? '<div class="pnote">' + esc(plainTimes(f.note)) + '</div>' : '')
      + (f.message ? '<p class="ppc">' + esc(f.message) + '</p>' : '')
      + (lite && lost ? '<div class="note err left">This post could not be loaded. <button class="btn sm" data-act="cal-postload" data-id="' + esc(p.id) + '">Try again</button></div>' : '')
      + acts + '</div></div></div>';
  }
  function moveTo(p, t){
    if (!p || isNaN(t)) return;
    if (Math.floor(t.getTime() / 60000) === Math.floor(Date.parse(p.at) / 60000)) { toast('Pick a new time first.'); return; }
    if (t.getTime() < Date.now() + 60000) { toast('Pick a time in the future.'); return; }
    var chans = chanText(p);
    showModal({ title: 'Move this post?', body: 'From ' + when(p.at) + '\nto ' + when(t) + '.\nIt posts to ' + (chans || 'its channels') + ' at the new time.', ok: 'Move post', cancel: 'Keep it' }).then(function(yes){
      if (!yes) return;
      callTool(TOOL.reschedule, { id: p.id, at: t.toISOString() }).then(function(){ toast('Moved to ' + when(t)); state.cal.draftAt = ''; delete state.cal.full[p.id]; ensureCal(true); })
        .catch(function(e){ showModal({ title: 'Could not move it', body: errText(e), ok: 'OK' }); });
    });
  }
  function cancelPost(p){
    if (!p) return;
    showModal({ title: 'Cancel this post?', body: 'It will not be published' + (chanText(p) ? ' to ' + chanText(p) : '') + '. This cannot be undone.', ok: 'Cancel post', cancel: 'Keep it', danger: true }).then(function(yes){
      if (!yes) return;
      callTool(TOOL.cancel, { id: p.id }).then(function(){ toast('Post cancelled'); state.cal.open = null; ensureCal(true); })
        .catch(function(e){ showModal({ title: 'Could not cancel it', body: errText(e), ok: 'OK' }); });
    });
  }
  function retryPost(p){
    if (!p) return;
    var fails = (p.chans || []).filter(function(h){ return h.ok === false; }).map(function(h){ return h.label; });
    showModal({ title: 'Retry this post now?', body: 'It posts right away' + (fails.length ? ' to ' + fails.join(', ') : '') + '.\nChannels where it already published are left alone.', ok: 'Retry', cancel: 'Not now' }).then(function(yes){
      if (!yes) return;
      callTool(TOOL.retry, { id: p.id }, 120000).then(function(){ toast('Posting again now'); state.cal.open = null; ensureCal(true); })
        .catch(function(e){ showModal({ title: 'Could not post it again', body: errText(e), ok: 'OK' }); });
    });
  }
  function askToSchedule(){
    var ch = state.cal.ch ? ' on ' + chanLabel(state.cal.ch) : '';
    var span = state.cal.mode === 'month' ? 'in ' + when(calAnchor(), { month: 'long', year: 'numeric' }) : 'the week of ' + when(calDays()[0], { month: 'long', day: 'numeric' });
    sendMessage([{ type: 'text', text: 'Help me schedule a post' + ch + ' for ' + span + '.' }]);
  }
  function dayName(t){ return new Date(t).toLocaleDateString(state.host.locale || undefined, { month: 'short', day: 'numeric' }); }
  function syncCalContext(){
    if (state.view !== 'calendar' || !calHas() || state.cal.loading) return;
    if (!state.cal.touched && state.caps && state.caps.experimental && state.caps.experimental['openai/modelContext']) return;
    var sp = calSpan(calDays()); var unread = !calCovered() || !!calNote(); var ps = calPosts().filter(function(p){ var t = Date.parse(p.at); return t >= sp.from && t <= sp.to; });
    var n = {}; ps.forEach(function(p){ n[p.state] = (n[p.state] || 0) + 1; });
    var bad = ps.filter(function(p){ return p.state === 'failed' || p.state === 'partial'; }).slice(0, 5).map(function(p){ var f = (p.chans || []).filter(function(h){ return h.ok === false; }).map(function(h){ return h.label; }).join(', '); return p.id + ' (' + p.at + (f ? ', ' + f : '') + ')'; });
    state.dashNote = 'The calendar in the app shows ' + new Date(sp.from).toISOString() + ' to ' + new Date(sp.to).toISOString() + (state.cal.ch ? ', ' + state.cal.ch + ' only' : '') + ': '
      + (ps.length ? Object.keys(n).map(function(k){ return n[k] + ' ' + k; }).join(', ') : unread ? 'no posts could be read' : 'no posts') + '.' + (unread ? ' Some posts in these dates could not be read, so do not say that nothing is there.' : '') + (bad.length ? ' Not fully published: ' + bad.join('; ') + '.' : '');
    state.dashTitle = 'Calendar, ' + dayName(sp.from) + ' to ' + dayName(sp.to);
    syncContext();
  }

  var ADS_DAYS = [7, 14, 30, 90];
  function adsRep(){ var r = D().adsReport; return r && r.days === state.ads.days ? r : null; }
  function adsTopD(){ var r = D().adsTop; return r && r.days === state.ads.days ? r : null; }
  function ensureAds(force){
    var d = D(); var k = state.ads.days;
    if (force || (!adsRep() && !state.ads.loading.report && state.ads.tried.report !== k)) { state.ads.tried.report = k; adsFetch('report', ['adsReport'], k); }
    if (force || (!adsTopD() && !state.ads.loading.top && state.ads.tried.top !== k)) { state.ads.tried.top = k; adsFetch('top', ['adsTop'], k); }
    if (force || (!('ads' in d) && !state.ads.loading.list && !state.ads.tried.list)) { state.ads.tried.list = 1; adsFetch('list', ['ads'], k); }
  }
  function adsFetch(which, sections, days){
    state.ads.loading[which] = true;
    fetchSections(sections, { days: days }, 170000, function(){ return which === 'list' || days === state.ads.days; })
      .catch(function(e){ state.ads.err[which] = String(e && e.message || e); })
      .then(function(){ state.ads.loading[which] = false; render(); syncAdsContext(); });
  }
  function adsCampaigns(){
    var d = D(); var rep = adsRep(); var out = []; var seen = {};
    var byKey = {}; ((rep && rep.campaigns) || []).forEach(function(r){ byKey[r.platform + '|' + r.id] = r; });
    (d.ads || []).forEach(function(g){ (g.campaigns || []).forEach(function(c){
      var m = byKey[g.platform + '|' + c.id]; seen[g.platform + '|' + c.id] = 1;
      out.push({ platform: g.platform, label: g.label, account: g.accountName, accountId: g.accountId, id: c.id, name: c.name, state: c.state, status: c.status, budget: c.budget, spend: m ? m.spend : null, results: m ? m.results : null, cpr: m ? m.cpr : null, currency: m ? m.currency : '', measured: !!m });
    }); });
    ((rep && rep.campaigns) || []).forEach(function(r){ if (seen[r.platform + '|' + r.id]) return; out.push({ platform: r.platform, label: r.label, account: r.accountName, accountId: r.accountId, id: r.id, name: r.name, state: r.state, status: r.status, budget: '', spend: r.spend, results: r.results, cpr: r.cpr, currency: r.currency, measured: true }); });
    return out.sort(function(a, b){ return ((b.spend || 0) - (a.spend || 0)) || ((a.state === 'active' ? 0 : 1) - (b.state === 'active' ? 0 : 1)); });
  }
  function adsRange(){ var r = adsRep() || adsTopD(); var w = r && r.window; if (!w || !w.since) return 'Last ' + state.ads.days + ' days'; var a = fromYmd(w.since), b = fromYmd(w.until); return when(a, { month: 'short', day: 'numeric' }) + ' – ' + when(b, { month: 'short', day: 'numeric' }); }
  function kpiTiles(rep){
    if (!rep) return '<div class="kpis">' + skel(3, 'skkpi') + '</div>';
    var t = rep.totals || []; var main = t[0];
    if (!main) return '<div class="kpis"><div class="kpi wide"><span>Spend</span><b>None yet</b><em>No spend on any connected ad platform in this period.</em></div></div>';
    var extra = t.slice(1).filter(function(x){ return x.spend; }).map(function(x){ return fmtMoney(x.spend, x.currency) + (x.of ? ' on ' + x.of : ''); }).join(' + ');
    return '<div class="kpis">'
      + '<div class="kpi"><span>Spend</span><b>' + esc(fmtMoney(main.spend, main.currency)) + '</b>' + (main.of || extra ? '<em>' + esc((main.of ? 'on ' + main.of + ' ' : '') + (extra ? '+ ' + extra : '')) + '</em>' : '') + '</div>'
      + '<div class="kpi"><span>Results</span><b>' + (main.results == null ? '<i class="na">Not reported</i>' : esc(fmtCount(main.results))) + '</b></div>'
      + '<div class="kpi"><span>Cost per result</span><b>' + (main.cpr == null ? '<i class="na">–</i>' : esc(fmtMoney(main.cpr, main.currency))) + '</b></div>'
      + '</div>';
  }
  function platformRows(rep){
    if (!rep) return '<div class="plist">' + skel(2, 'skrow') + '</div>';
    if (!(rep.platforms || []).length) return '';
    return '<div class="plist">' + rep.platforms.map(function(p){
      var t = (p.totals || [])[0];
      var spent = (p.totals || []).filter(function(x){ return x.spend; }).map(function(x){ return fmtMoney(x.spend, x.currency); }).join(' + ');
      var vals = p.state === 'unreadable' ? '<span class="pw">Couldn’t be read: ' + esc(p.reason) + '</span>'
        : p.state === 'empty' ? '<span class="s">No campaigns yet</span>'
        : !t || !t.spend ? '<span class="s">No spend in this period</span>'
        : '<span class="pv">' + esc(spent) + '</span><span class="pv">' + (p.unmeasured || t.results == null ? '<i class="na">Results not reported</i>' : esc(fmtCount(t.results)) + ' result' + (t.results === 1 ? '' : 's')) + '</span>' + (t.cpr == null ? '' : '<span class="pv">' + esc(fmtMoney(t.cpr, t.currency)) + ' per result</span>');
      var miss = (p.notRead || []).length ? '<span class="pw sub">Not read: ' + esc(p.notRead.map(function(x){ return x.account; }).join(', ')) + '</span>' : '';
      return '<div class="prow' + (p.state === 'unreadable' ? ' warn' : '') + '"><b>' + esc(p.label) + '</b>' + vals + miss + '</div>';
    }).join('') + '</div>';
  }
  function adRow(a){
    return '<div class="adr"><span class="adi">' + (a.thumb ? '<img alt="" loading="lazy" src="' + esc(a.thumb) + '">' : svg('image')) + '</span>'
      + '<span class="adt"><b>' + esc(a.name) + '</b><span class="s">' + esc([a.label, a.results != null ? fmtCount(a.results) + ' result' + (a.results === 1 ? '' : 's') : '', fmtMoney(a.spend, a.currency) + ' spent'].filter(Boolean).join(' · ')) + '</span></span>'
      + '<span class="adv">' + (a.cpr == null ? '<b class="na">No results</b>' : '<b>' + esc(fmtMoney(a.cpr, a.currency)) + '</b><span class="s">per result</span>') + '</span></div>';
  }
  function topBottom(){
    var t = adsTopD(); var d = D();
    if (d.notes && d.notes.adsTop && !t) return '';
    if (!t) return '<div class="tb">' + '<section class="tbc"><h4>Top ads</h4>' + skel(3, 'skrow') + '</section><section class="tbc"><h4>Bottom ads</h4>' + skel(3, 'skrow') + '</section></div>';
    if (!(t.top || []).length && !(t.bottom || []).length) {
      if (!(adsRep() && (adsRep().totals || []).length)) return '';
      return '<div class="note left">Not enough data yet to rank ads in this period. Ads need some spend, clicks and results first.</div>';
    }
    var foot = [];
    if ((t.campaignOnly || []).length) foot.push(t.campaignOnly.join(', ') + ' ' + (t.campaignOnly.length === 1 ? 'reports' : 'report') + ' campaigns only, so ' + (t.campaignOnly.length === 1 ? 'its' : 'their') + ' ads are not ranked here.');
    if ((t.unmeasured || []).length) foot.push(t.unmeasured.join(', ') + ' ' + (t.unmeasured.length === 1 ? 'does' : 'do') + ' not report results, so ' + (t.unmeasured.length === 1 ? 'its' : 'their') + ' ads are not ranked.');
    return '<div class="tb"><section class="tbc"><h4>Top ads<span>lowest cost per result</span></h4>' + ((t.top || []).map(adRow).join('') || '<div class="s pad">No ad has results yet.</div>') + '</section>'
      + '<section class="tbc"><h4>Bottom ads<span>highest cost per result</span></h4>' + ((t.bottom || []).map(adRow).join('') || '<div class="s pad">Nothing to flag.</div>') + '</section></div>'
      + (foot.length ? '<div class="foot">' + esc(foot.join(' ')) + '</div>' : '');
  }
  function campaignRows(){
    var d = D(); var list = adsCampaigns(); state.ads.list = list;
    if (!('ads' in d) && !adsRep()) return skel(3, 'skrow');
    if (!list.length) return '<div class="s pad">No campaigns on the connected ad accounts yet.</div>';
    var show = state.ads.all ? list : list.slice(0, 6);
    var html = '<div class="ct" role="table" aria-label="Campaigns"><div class="cr ch" role="row"><span role="columnheader">Campaign</span><span role="columnheader">Status</span><span role="columnheader">Spend</span><span role="columnheader">Results</span><span role="columnheader">Cost per result</span><span></span></div>'
      + show.map(function(c, i){
        var pill = '<span class="pill' + (c.state === 'active' ? ' on' : '') + '">' + esc(c.state === 'active' ? 'Active' : c.state === 'paused' ? 'Paused' : (c.status || 'Unknown')) + '</span>';
        var btn = c.state === 'active' ? '<button class="btn sm" data-act="ads-camp" data-i="' + i + '">Pause</button>' : c.state === 'paused' ? '<button class="btn sm" data-act="ads-camp" data-i="' + i + '">Turn on</button>' : '<span></span>';
        var loading = !adsRep() && state.ads.loading.report;
        var cell = function(v, label){ return '<span class="cv" role="cell" data-l="' + label + '">' + (loading ? '<i class="skel skin"></i>' : v) + '</span>'; };
        return '<div class="cr" role="row"><span class="cn" role="cell"><b>' + esc(c.name) + '</b><span class="s">' + esc([c.label, c.account, c.budget].filter(Boolean).join(' · ')) + '</span></span>'
          + '<span role="cell">' + pill + '</span>'
          + cell(c.measured ? esc(fmtMoney(c.spend || 0, c.currency)) : '–', 'Spend')
          + cell(c.measured ? (c.results == null ? '<i class="na">n/a</i>' : esc(fmtCount(c.results))) : '–', 'Results')
          + cell(c.cpr == null ? '–' : esc(fmtMoney(c.cpr, c.currency)), 'Cost per result')
          + '<span class="ca" role="cell">' + btn + '</span></div>';
      }).join('') + '</div>';
    if (list.length > 6) html += '<button class="lnk more" data-act="ads-all">' + (state.ads.all ? 'Show fewer' : 'Show all ' + list.length + ' campaigns') + '</button>';
    var bad = (d.ads || []).filter(function(g){ return g.note; });
    if (bad.length) html += '<div class="foot">' + esc(bad.map(function(g){ return g.label + ': ' + g.note; }).join(' ')) + '</div>';
    return html;
  }
  function connectChips(conns, lead){
    var off = conns.filter(function(c){ return !c.connected && c.connectUrl; });
    if (!off.length) return '';
    return '<div class="conn">' + (lead ? '<span class="s">' + esc(lead) + '</span>' : '') + '<div class="chips">' + off.slice(0, 8).map(function(c){ return '<button class="chip" data-act="ads-connect" data-p="' + esc(c.platform) + '">' + svg('plus') + 'Connect ' + esc(c.label) + '</button>'; }).join('') + '</div></div>';
  }
  function adsView(){
    var d = D();
    var conns = d.adPlatforms || [];
    var anyOn = conns.some(function(c){ return c.connected; });
    var html = '<div class="ctl"><div class="seg2" role="group" aria-label="Period">' + ADS_DAYS.map(function(n){ return '<button data-act="ads-days" data-v="' + n + '" aria-pressed="' + (state.ads.days === n) + '">' + n + ' days</button>'; }).join('') + '</div>'
      + '<b class="rng">' + esc(adsRange()) + '</b>' + (state.ads.loading.report || state.ads.loading.top ? '<span class="spin" role="status" aria-label="Loading"></span>' : '') + '</div>';
    if (d.notes && d.notes.connectors && !conns.length) return '<div class="dash ads">' + html + '<div class="note err left">' + esc(d.notes.connectors) + '</div></div>';
    if ('adPlatforms' in d && !anyOn) {
      return '<div class="dash ads">' + '<div class="empty tall"><b>Connect an ad account to see your ads here.</b><span class="s">Spend, results and your best and worst ads, across every platform you run.</span></div>' + (connectChips(conns, '') || (d.connectionsUrl ? '<div class="row"><button class="btn primary" data-act="open-link" data-url="' + esc(d.connectionsUrl) + '">Open connections</button></div>' : '')) + '</div>';
    }
    if (!('adPlatforms' in d)) { if (!state.ads.tried.conn) { state.ads.tried.conn = 1; setTimeout(function(){ fetchSections(['connectors'], {}, 30000).then(render, render); }, 0); } }
    setTimeout(function(){ ensureAds(); }, 0);
    if (d.notes && d.notes.adsReport) html += '<div class="note err left">' + esc(d.notes.adsReport) + ' <button class="btn sm" data-act="ads-reload">Try again</button></div>';
    var rep = adsRep();
    html += kpiTiles(d.notes && d.notes.adsReport ? null : rep);
    if (rep && (rep.totals || []).length) html += '<div class="foot">Results are what each platform counts as a conversion.' + (rep.totals[0].partial ? ' Cost per result counts only the platforms that report results.' : '') + '</div>';
    html += '<h3>By platform</h3>' + platformRows(d.notes && d.notes.adsReport ? null : rep);
    html += topBottom();
    html += '<div class="h3row"><h3>Campaigns</h3>' + (state.caps && state.caps.message ? '<button class="btn sm" data-act="ads-build">' + svg('plus') + 'New campaign</button>' : '') + '</div>' + campaignRows();
    html += connectChips(conns, 'Add another platform');
    return '<div class="dash ads">' + html + '</div>';
  }
  function campaignToggle(c){
    if (!c) return;
    toggleCampaign({ platform: c.platform, label: c.label, accountId: c.accountId, accountName: c.account }, { id: c.id, name: c.name, state: c.state, budget: c.budget });
  }
  function toggleCampaign(g, c){
    if (!g || !c) return;
    var on = c.state !== 'active';
    var body = on ? 'This campaign will start spending on ' + g.label + '.\n"' + c.name + '"' + (c.budget ? '\nBudget: ' + c.budget : '') + (g.accountName ? '\nAd account: ' + g.accountName : '') + '\nAds inside it run only when they are on too.'
      : '"' + c.name + '" on ' + g.label + ' stops spending. You can turn it back on here.';
    showModal({ title: on ? 'Turn this campaign on?' : 'Pause this campaign?', body: body, ok: on ? 'Turn on and start spending' : 'Pause campaign', cancel: on ? 'Keep it paused' : 'Keep it running', danger: on }).then(function(yes){
      if (!yes) return;
      callTool(TOOL.adsStatus, { platform: g.platform, accountId: g.accountId || undefined, campaignId: c.id, status: on ? 'active' : 'paused' }, 120000)
        .then(function(){ toast(on ? 'Campaign turned on' : 'Campaign paused'); state.ads.tried.list = 0; return fetchSections(['ads'], {}, 120000).then(render, render); })
        .catch(function(e){ showModal({ title: on ? 'Could not turn it on' : 'Could not pause it', body: errText(e), ok: 'OK' }); });
    });
  }
  function askToBuildCampaign(){
    var names = (D().ads || []).map(function(g){ return g.label; }).filter(function(x, i, a){ return a.indexOf(x) === i; });
    sendMessage([{ type: 'text', text: 'Help me build a new ad campaign' + (names.length ? ' on ' + names.join(' or ') : '') + '. Ask me what it should promote, the budget and the audience, and show me everything before anything goes live.' }]);
  }
  function syncAdsContext(){
    if (state.view !== 'ads') return;
    var rep = adsRep(); var t = adsTopD(); if (!rep && !t) return;
    var parts = [];
    if (rep) {
      var w = rep.window || {};
      parts.push('The Ads dashboard in the app shows ' + (w.since || '') + ' to ' + (w.until || '') + ' (' + state.ads.days + ' complete days).');
      (rep.platforms || []).forEach(function(p){
        var x = (p.totals || [])[0];
        parts.push(p.label + ': ' + (p.state === 'unreadable' ? 'could not be read (' + p.reason + '), numbers missing, not zero' : !x || !x.spend ? 'no spend' : (p.totals || []).map(function(y){ return y.spend + ' ' + y.currency; }).join(' + ') + ' spent, ' + (x.results == null ? 'results not reported' : x.results + ' results') + (x.cpr == null ? '' : ', ' + x.cpr + ' ' + x.currency + ' per result')) + '.');
      });
    }
    if (t && (t.top || []).length) parts.push('Top ads by cost per result: ' + t.top.map(function(a){ return a.name + ' (' + a.label + ', ' + a.cpr + ' ' + a.currency + ')'; }).join('; ') + '.');
    if (t && (t.bottom || []).length) parts.push('Bottom ads: ' + t.bottom.map(function(a){ return a.name + ' (' + a.label + ', ' + (a.cpr == null ? 'no results on ' + a.spend + ' ' + a.currency : a.cpr + ' ' + a.currency) + ')'; }).join('; ') + '.');
    state.dashNote = parts.join(' '); state.dashTitle = 'Ads, last ' + state.ads.days + ' days';
    syncContext();
  }

  var ASPECTS = ['9:16', '1:1', '4:5', '16:9']; var LENGTHS = [8, 15, 30, 60]; var COUNTS = [3, 4, 6];
  function seg(act, list, cur, fmt){ return '<div class="seg" role="group">' + list.map(function(v){ return '<button data-act="' + act + '" data-v="' + esc(v) + '" aria-pressed="' + (String(v) === String(cur)) + '">' + esc(fmt ? fmt(v) : v) + '</button>'; }).join('') + '</div>'; }
  function pickGrid(act, list, cur, none){
    var html = '<div class="pick"><button class="tile" data-act="' + act + '" data-i="-1" aria-pressed="' + (cur == null) + '"><span class="ph">' + esc(none) + '</span></button>';
    html += list.map(function(x, i){ return '<button class="tile" data-act="' + act + '" data-i="' + i + '" aria-pressed="' + (cur === i) + '" aria-label="' + esc(x.name || x.label || 'option') + '">' + (x.thumb ? '<img loading="lazy" alt="" src="' + esc(x.thumb) + '">' : '<span class="ph">' + esc(x.name || x.label || '') + '</span>') + ((x.name || x.label) ? '<span class="cap">' + esc(x.name || x.label) + '</span>' : '') + '</button>'; }).join('');
    return html + '</div>';
  }
  function briefProductText(){ var b = state.brief; if (b.product != null) return b.product; var p = D().profile; return (p && (p.sells || p.name)) || ''; }
  function createView(){
    var b = state.brief; var d = D();
    if (b.step === 'sent') return '<h2>Sent to the chat</h2><p class="s">Your concepts will show up in the chat. Pick one there to render it.</p><div class="row"><button class="btn" data-act="b-again">Start another</button></div>';
    var prefs = d.prefs || {};
    var prod = b.productPhoto != null ? (d.products || [])[b.productPhoto] : null;
    var cr = b.creator != null ? (d.creators || [])[b.creator] : null;
    var as = b.asset != null ? (d.items || [])[b.asset] : null;
    if (b.step === 'review') {
      var row = function(k, v){ return '<dt>' + esc(k) + '</dt><dd>' + v + '</dd>'; };
      return '<h2>Review your ad</h2><dl class="sum">'
        + row('For', esc(briefProductText() || 'My brand'))
        + row('Format', esc(b.format === 'video' ? 'Video' : 'Image') + ', ' + esc(b.aspect) + (b.format === 'video' ? ', ' + b.length + ' seconds' : ''))
        + row('Product photo', prod ? '<img alt="" src="' + esc(prod.thumb) + '">' + esc(prod.label || 'Selected') : 'Hermoso picks')
        + row('Creator', cr ? (cr.thumb ? '<img alt="" src="' + esc(cr.thumb) + '">' : '') + esc(cr.name) : 'Hermoso picks')
        + row('Reference', as ? '<img alt="" src="' + esc(as.thumb) + '">From your Library' : 'None')
        + row('Concepts', String(b.count))
        + (b.format === 'video' ? row('Captions', prefs.captions ? 'On' : 'Off') + row('End card', prefs.endCard ? 'On' : 'Off') : '')
        + '</dl><p class="s">Hermoso comes up with ' + b.count + ' concepts first, in the chat. Nothing is rendered until you pick one. Coming up with concepts uses your Hermoso account.</p>'
        + '<div class="row"><button class="btn" data-act="b-back">Back</button><button class="btn primary" data-act="b-go">Get concepts</button></div>';
    }
    var html = state.surface === 'card' ? '' : '<h2>New ad</h2>';
    html += '<div class="field"><label for="briefProduct">What is it for?</label><textarea id="briefProduct" rows="2" placeholder="A product, an offer or a launch, in your words">' + esc(briefProductText()) + '</textarea></div>';
    html += '<div class="field"><span class="flabel">Format</span>' + seg('b-format', ['image', 'video'], b.format, function(v){ return v === 'video' ? 'Video' : 'Image'; }) + '</div>';
    html += '<div class="field"><span class="flabel">Size</span>' + seg('b-aspect', ASPECTS, b.aspect) + '</div>';
    if (b.format === 'video') html += '<div class="field"><span class="flabel">Length</span>' + seg('b-length', LENGTHS, b.length, function(v){ return v + 's'; }) + '</div>';
    html += '<div class="field"><span class="flabel">Product photo</span>' + (d.notes && d.notes.products ? sectionNote('products') : (d.products ? (d.products.length ? pickGrid('b-product', d.products, b.productPhoto, 'Hermoso picks') : '<div class="s">No product photos saved yet. Hermoso uses your profile.</div>') : '<div class="s">Loading...</div>')) + '</div>';
    html += '<div class="field"><span class="flabel">Creator</span>' + (d.notes && d.notes.creators ? sectionNote('creators') : (d.creators ? (d.creators.length ? pickGrid('b-creator', d.creators, b.creator, 'Hermoso picks') : '<div class="s">No saved creators yet.</div>') : '<div class="s">Loading...</div>')) + '</div>';
    html += '<div class="field"><span class="flabel">Reference from your Library</span>' + (d.items && d.items.length ? pickGrid('b-asset', d.items.slice(0, 11), b.asset, 'None') : '<div class="s">Nothing in your Library yet.</div>') + '</div>';
    html += '<div class="field"><span class="flabel">How many concepts</span>' + seg('b-count', COUNTS, b.count) + '</div>';
    html += '<div class="row"><button class="btn primary" data-act="b-review">Review</button></div>';
    return html;
  }
  function briefMessage(){
    var b = state.brief; var d = D(); var prefs = d.prefs || {};
    var prod = b.productPhoto != null ? (d.products || [])[b.productPhoto] : null;
    var cr = b.creator != null ? (d.creators || [])[b.creator] : null;
    var as = b.asset != null ? (d.items || [])[b.asset] : null;
    var lines = ['Come up with ' + b.count + ' ad concepts for this brief and show them to me with show_ad_concepts. Wait for me to pick one; do not render anything yet.',
      'For: ' + (briefProductText() || 'my brand'),
      'Format: ' + (b.format === 'video' ? 'video, ' + b.aspect + ', ' + b.length + ' seconds' : 'image, ' + b.aspect)];
    if (b.format === 'video') lines.push('Captions: ' + (prefs.captions ? 'on' : 'off') + '. End card: ' + (prefs.endCard ? 'on' : 'off') + '.');
    var content = [{ type: 'text', text: lines.join('\n') }];
    if (prod) content.push({ type: 'text', text: 'Product photo to use: ' + prod.url, _meta: { 'openai/title': ('Product: ' + (prod.label || 'photo')).slice(0, 80) } });
    if (cr) content.push({ type: 'text', text: 'Creator to cast: "' + cr.name + '" (creator id ' + cr.id + ').', _meta: { 'openai/title': ('Creator: ' + cr.name).slice(0, 80) } });
    if (as) content.push(assetBlock(as));
    return content;
  }

  var GROUPS = [['channels', 'Social channels'], ['ads', 'Ad platforms'], ['data', 'Data and tools']];
  function setupView(){
    var s = state.setup; var d = D(); var p = d.profile;
    var steps = [['brand', '1. Profile'], ['connections', '2. Connections'], ['first', '3. First ad']];
    var html = '<div class="steps">' + steps.map(function(x){ return '<span class="' + (x[0] === s.step ? 'on' : '') + '">' + x[1] + '</span>'; }).join('') + '</div>';
    if (s.step === 'brand') {
      if (d.notes && d.notes.brand) return html + sectionNote('brand');
      if (s.drafting) return html + '<div class="note">Reading ' + esc(s.input || 'your brand') + '. This can take up to a minute.</div>';
      var shown = s.draft || p;
      if (shown && !s.editing) {
        html += '<div class="bcard">' + (shown.logo ? '<img alt="" src="' + esc(shown.logo) + '">' : '') + '<div class="grow"><b>' + esc(shown.name || 'Your profile') + '</b>'
          + '<div class="s">' + esc([shown.domain, shown.category].filter(Boolean).join(' · ')) + '</div>'
          + (shown.summary ? '<p class="s" style="margin:6px 0 0">' + esc(shown.summary) + '</p>' : '') + '</div></div>';
        if (s.draft) html += '<p class="s">' + (s.draft.saved ? 'Saved to your profile.' : 'Not saved.') + ' Is this the right company? If not, try its exact website or describe it.</p>';
        html += '<div class="row" style="margin-top:10px"><button class="btn primary" data-act="s-step" data-step="connections">Looks right, continue</button><button class="btn" data-act="s-edit">Use a different website or description</button></div>';
        return html;
      }
      html += '<p class="s">Hermoso reads your website (or your description) to learn your products, logo, colours and voice.</p>'
        + '<div class="field">' + seg('s-mode', ['website', 'description'], s.mode, function(v){ return v === 'website' ? 'Website' : 'Describe it'; }) + '</div>'
        + '<div class="field">' + (s.mode === 'website' ? '<input type="text" inputmode="url" id="setupInput" placeholder="yourbrand.com" value="' + esc(s.input || '') + '" aria-label="Website">' : '<textarea id="setupInput" rows="3" placeholder="What you sell, who it is for, how you sound" aria-label="Profile description">' + esc(s.input || '') + '</textarea>') + '</div>'
        + '<div class="row"><button class="btn primary" data-act="s-draft">Set up my profile</button>' + (p ? '<button class="btn" data-act="s-keep">Keep ' + esc(p.name || 'the current profile') + '</button>' : '') + '</div>';
      return html;
    }
    if (s.step === 'connections') {
      if (d.notes && d.notes.connectors) return html + sectionNote('connectors') + '<div class="row"><button class="btn" data-act="s-check">Try again</button></div>';
      var conns = d.connections;
      if (!conns) return html + '<div class="note">Loading your accounts...</div>';
      html += '<p class="s">Connecting opens Hermoso in your browser to sign in to that account. Come back here when you are done; this list updates by itself.</p>';
      GROUPS.forEach(function(g){
        var rows = conns.filter(function(c){ return c.group === g[0]; }); if (!rows.length) return;
        html += '<h3>' + esc(g[1]) + '</h3><div class="list">' + rows.map(function(c){
          var pill = c.connected ? (c.needsReconnect ? '<span class="pill warn">Needs reconnect</span>' : '<span class="pill on">Connected</span>') : '<span class="pill">Not connected</span>';
          var btn = !c.connected ? '<button class="btn" data-act="s-connect" data-p="' + esc(c.provider) + '">Connect</button>' : (c.needsReconnect ? '<button class="btn" data-act="s-connect" data-p="' + esc(c.provider) + '">Reconnect</button>' : '');
          return '<div class="item"><div class="grow"><div class="t">' + esc(c.name) + '</div><div class="s">' + esc(c.label || '') + '</div></div>' + pill + btn + '</div>';
        }).join('') + '</div>';
      });
      if (state.setup.watch) html += '<div class="note left">Waiting for ' + esc(state.setup.watch) + ' to connect...</div>';
      html += '<div class="row" style="margin-top:12px"><button class="btn" data-act="s-check">Check again</button><button class="btn primary" data-act="s-step" data-step="first">Continue</button></div>';
      return html;
    }
    html += '<h2>You are set up</h2><p class="s">Make a first ad: pick the options, see a few concepts, and render only the one you like.</p>'
      + '<div class="row"><button class="btn primary" data-act="tab" data-view="create">Make my first ad</button>'
      + '<button class="btn" data-act="msg" data-text="Come up with 4 ad concepts for my brand and show them to me with show_ad_concepts. Wait for me to pick one before rendering anything.">Show me ad ideas</button></div>';
    return html;
  }
  function startWatch(provider){
    stopWatch(); state.setup.watch = provider; state.setup.watchUntil = Date.now() + 3 * 60 * 1000;
    var tick = function(){
      if (!state.setup.watch || Date.now() > state.setup.watchUntil) { stopWatch(); render(); return; }
      load(['connectors']).then(function(){
        var c = (D().connections || []).filter(function(x){ return x.provider === provider; })[0];
        if (c && c.connected && !c.needsReconnect) { toast(c.name + ' connected'); stopWatch(); render(); return; }
        state.setup.watchTimer = setTimeout(tick, 6000);
      });
    };
    state.setup.watchTimer = setTimeout(tick, 6000);
  }
  function stopWatch(){ if (state.setup.watchTimer) clearTimeout(state.setup.watchTimer); state.setup.watchTimer = null; state.setup.watch = null; }
  function draftBrand(){
    var s = state.setup; var el = $('setupInput'); s.input = el ? el.value.trim() : (s.input || '');
    if (!s.input) { toast(s.mode === 'website' ? 'Type your website first.' : 'Describe yourself first.'); return; }
    var p = D().profile;
    var go = function(replace){
      s.drafting = true; render();
      var args = s.mode === 'website' ? { domain: s.input } : { description: s.input };
      if (replace) args.replace = true;
      callTool(TOOL.draft, args, 180000).then(function(r){
        var sc = r.structuredContent || {}; s.draft = sc.brand ? { name: sc.brand.name, domain: sc.brand.domain, category: sc.brand.category, summary: sc.brand.summary, logo: sc.brand.logo, saved: !!sc.saved } : null; s.editing = false;
        return load(['brand', 'brands']);
      }).catch(function(e){ showModal({ title: 'Could not set up your profile', body: String(e && e.message || e), ok: 'OK' }); })
        .then(function(){ s.drafting = false; render(); });
    };
    if (!p) { go(false); return; }
    showModal({ title: 'Replace your profile?', body: 'Hermoso reads ' + s.input.slice(0, 120) + ' and replaces the saved profile for ' + (p.name || 'this profile') + ' with what it finds. The current profile is overwritten.', ok: 'Replace it', cancel: 'Cancel', danger: true }).then(function(yes){ if (yes) go(true); });
  }

  function conceptOpts(i){
    var d = D(); var o = state.concepts.opts[i];
    if (!o) { var f = d.format === 'video' ? 'video' : 'image'; o = state.concepts.opts[i] = { format: f, aspect: d.aspectRatio || (f === 'video' ? '9:16' : '1:1'), length: d.durationSeconds || 15 }; }
    return o;
  }
  function sel(field, i, list, cur, fmt){ return '<select data-field="' + field + '" data-i="' + i + '" aria-label="' + field + '">' + list.map(function(v){ return '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(fmt ? fmt(v) : v) + '</option>'; }).join('') + '</select>'; }
  function conceptsView(){
    var d = D(); var cs = d.concepts || [];
    var html = d.note ? '<div class="note err">' + esc(d.note) + '</div>' : '';
    if (!cs.length) return html || '<div class="note">No concepts yet.</div>';
    html += cs.map(function(c, i){
      var open = state.concepts.open === i; var sent = state.concepts.sent[i]; var starting = state.concepts.starting === i;
      var h = '<div class="concept"><div><span class="n">' + (i + 1) + '</span><span class="ttl">' + esc(c.title || 'Concept ' + (i + 1)) + '</span>' + (c.hook ? ' <span class="pill">' + esc(c.hook) + '</span>' : '') + '</div>'
        + (c.headline ? '<div class="hl">&#8220;' + esc(c.headline) + '&#8221;</div>' : '')
        + (c.line ? '<div class="s">' + esc(c.line) + '</div>' : '')
        + (c.visual ? '<div class="vis">' + esc(c.visual) + '</div>' : '');
      if (starting) h += '<div class="confirm"><b>Starting concept ' + (i + 1) + '</b><div class="s">Hermoso is writing the full ad and starting the render. This can take a minute.</div><div class="bar"><i class="busy"></i></div></div>';
      else if (sent) h += '<div class="confirm"><div class="row"><span class="s grow">Rendering on your Hermoso account.</span><button class="btn" data-act="c-see">See it</button></div>' + (noticesFor(sent).length ? '<div class="notices">' + noticeHtml(noticesFor(sent)) + '</div>' : '') + '</div>';
      else if (open) {
        var o = conceptOpts(i);
        h += '<div class="confirm"><b>Render concept ' + (i + 1) + '?</b><div class="row" style="margin:8px 0">'
          + sel('format', i, ['image', 'video'], o.format, function(v){ return v === 'video' ? 'Video' : 'Image'; })
          + sel('aspect', i, ASPECTS, o.aspect)
          + (o.format === 'video' ? sel('length', i, LENGTHS.indexOf(+o.length) < 0 ? LENGTHS.concat([+o.length]) : LENGTHS, o.length, function(v){ return v + ' seconds'; }) : '')
          + '</div><div class="s">Render it makes this concept on your Hermoso account and shows it here. Only this concept is rendered.</div>'
          + (state.concepts.err && state.concepts.err.i === i ? '<div class="note err left">' + esc(state.concepts.err.text) + '</div>' : '')
          + '<div class="row" style="margin-top:8px"><button class="btn" data-act="c-back">Back</button><button class="btn primary" data-act="c-go" data-i="' + i + '"' + (state.concepts.starting != null ? ' disabled' : '') + '>Render it</button></div></div>';
      } else h += '<div class="row" style="margin-top:10px"><button class="btn primary" data-act="c-pick" data-i="' + i + '">Render this one</button></div>';
      return h + '</div>';
    }).join('');
    html += '<div class="row"><button class="btn" data-act="c-more">More ideas</button></div>';
    return html;
  }
  function captionFor(c){ return [c.headline, c.line].filter(Boolean).join('\n\n'); }
  function renderConcept(i){
    var d = D(); var c = (d.concepts || [])[i]; if (!c || state.concepts.starting != null) return;
    var o = conceptOpts(i); var prefs = d.prefs || {};
    var args = { product: d.product || '', concept: { title: c.title, hook: c.hook, hookId: c.hookId, headline: c.headline, line: c.line, visual: c.visual }, format: o.format, aspectRatio: o.aspect };
    if (o.format === 'video') { args.durationSeconds = +o.length; args.captions = prefs.captions === true; args.endCard = prefs.endCard === true; }
    if (d.productImage) args.productImage = d.productImage;
    if (d.creator) args.creator = d.creator;
    if (d.reference) args.reference = d.reference;
    state.concepts.starting = i; state.concepts.err = null; render();
    callTool(TOOL.render, args, 300000).then(function(r){
      var sc = (r && r.structuredContent) || {};
      if (!sc.jobId && !sc.url) throw new Error(textOf(r) || 'The render did not start.');
      var label = 'Concept ' + (i + 1) + (c.title ? ': ' + c.title : '');
      state.concepts.starting = null; state.concepts.open = null; state.concepts.sent[i] = sc.jobId || sc.url;
      var nts = Array.isArray(sc.notices) ? sc.notices.filter(function(t){ return typeof t === 'string' && t; }) : [];
      var dd = D(); dd.results = (dd.results || []).concat([{ id: sc.jobId || '', status: sc.url ? 'done' : 'queued', progress: 0, url: sc.url || '', kind: o.format, thumb: '', label: label, caption: captionFor(c), notices: nts }]);
      if (sc.jobId) { state.started.push({ jobId: sc.jobId, label: label, notices: nts }); syncContext(); }
      dd.title = 'Your renders'; state.focus = null; state.view = 'results'; render(); schedulePoll();
    }).catch(function(e){ state.concepts.starting = null; state.concepts.err = { i: i, text: String(e && e.message || e) }; render(); });
  }
  function moreConcepts(){
    var d = D(); var titles = (d.concepts || []).map(function(c){ return c.title; }).filter(Boolean);
    showModal({ title: 'More ideas?', body: 'Hermoso comes up with more concepts in the chat. This uses your Hermoso account. Nothing is rendered.', ok: 'Get more ideas', cancel: 'Cancel' }).then(function(yes){
      if (!yes) return;
      sendMessage([{ type: 'text', text: 'Come up with ' + ((d.concepts || []).length || 4) + ' more ad concepts' + (d.product ? ' for ' + d.product : '') + ', different from these: ' + titles.join('; ') + '. Show them with show_ad_concepts and wait for me to pick one.' }]);
    });
  }

  function resultsView(){
    var d = D(); var rs = d.results || [];
    var html = d.note ? '<div class="note err">' + esc(d.note) + '</div>' : '';
    if (!rs.length) return html || '<div class="note">Nothing to show yet.</div>';
    html += '<div class="grid">' + rs.map(function(a, i){
      if (a.status === 'done' && a.url) return tileHtml(a, i, 'r-focus', state.selected.indexOf(a.url) >= 0);
      var pct = Math.max(0, Math.min(100, Math.round(+a.progress || 0)));
      var label = a.status === 'error' ? 'Failed' : a.status === 'not_found' ? 'Not found' : a.status === 'queued' ? 'Queued' : 'Rendering';
      return '<div class="tile" role="img" aria-label="' + esc(label) + '"><span class="ph">' + esc(label) + (a.error ? ': ' + esc(a.error) : '') + (a.label ? '<br>' + esc(a.label) : '') + '</span>' + ((a.status === 'running' || a.status === 'queued') ? '<div class="bar">' + (pct >= 5 ? '<i style="width:' + pct + '%"></i>' : '<i class="busy"></i>') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    var said = rs.filter(function(a){ return a.notices && a.notices.length; });
    if (said.length) html += '<div class="notices">' + said.map(function(a){ return noticeHtml(a.notices, rs.length > 1 ? a.label : ''); }).join('') + '</div>';
    var live = pendingResults().length;
    if (live) html += '<div class="s" style="margin-top:8px">' + live + ' render' + (live === 1 ? '' : 's') + ' in progress. ' + (live === 1 ? 'It shows' : 'They show') + ' here when done, usually within a few minutes. You can keep chatting meanwhile.</div>';
    var f = focused(); if (f) html += detailHtml(f);
    if ((d.concepts || []).length) html += '<div class="row" style="margin-top:10px"><button class="btn" data-act="r-concepts">Back to the concepts</button></div>';
    return html;
  }

  function render(){
    header(); openInApp();
    var main = $('main');
    var keepComposer = state.view === 'home' && $('composer') ? $('composer').value : null;
    var act = document.activeElement; var keepId = act && act.id && act !== document.body ? act.id : null; var caret = null;
    try { if (keepId && typeof act.selectionStart === 'number') caret = [act.selectionStart, act.selectionEnd]; } catch (e) {}
    main.className = state.view === 'home' ? 'home' : '';
    if (!state.data) { main.innerHTML = state.loadError ? '<div class="note err">' + esc(state.loadError) + '</div>' : state.view === 'home' ? homeSkeleton() : '<div class="note">Loading Hermoso...</div>'; reportSize(); return; }
    var html = state.loadError ? '<div class="note err">' + esc(state.loadError) + '</div>' : '';
    var v = state.view;
    html += v === 'home' ? homeView() : v === 'jobs' ? jobsView() : v === 'calendar' ? calendarView() : v === 'ads' ? adsView() : v === 'create' ? createView() : v === 'setup' ? setupView() : v === 'concepts' ? conceptsView() : v === 'results' ? resultsView() : libraryView();
    main.innerHTML = html;
    if (keepComposer != null && $('composer')) $('composer').value = keepComposer;
    if (keepId && $(keepId)) { try { $(keepId).focus(); if (caret) $(keepId).setSelectionRange(caret[0], caret[1]); } catch (e) {} }
    state.loadError = null;
    reportSize();
  }

  document.addEventListener('click', function(e){
    var el = e.target.closest ? e.target.closest('[data-act]') : null; if (!el || el.disabled) return;
    var a = el.getAttribute('data-act'); var i = +el.getAttribute('data-i');
    var d = D(); if (a !== 'm-ok' && a !== 'm-cancel') press = { top: el.getBoundingClientRect().top }; if (/^cal-/.test(a)) state.cal.touched = true;
    if (a === 'm-ok') return closeModal(true);
    if (a === 'm-cancel') return closeModal(false);
    if (a === 'tab') { if (el.getAttribute('data-view') === 'setup') state.setup.step = state.setup.step || 'brand'; return setView(el.getAttribute('data-view')); }
    if (a === 'refresh') {
      if (state.view === 'calendar') { state.cal.full = {}; state.cal.postErr = ''; ensureCal(true); return load(['brands', 'connectors']); }
      if (state.view === 'ads') { state.ads.tried = {}; ensureAds(true); return load(['brands', 'connectors']); }
      return load(SECTIONS_FOR[state.view] || ['library', 'jobs', 'brands', 'calendar']);
    }
    if (a === 'expand') return rpc('ui/request-display-mode', { mode: 'fullscreen' }).then(function(r){ if (r && r.mode) applyHost({ displayMode: r.mode }); }).catch(function(){});
    if (a === 'focus' || a === 'r-focus') { state.focus = state.focus === i ? null : i; state.sched = null; render(); var dt = state.focus != null && document.querySelector('.detail'); if (dt && dt.scrollIntoView) dt.scrollIntoView({ block: 'nearest' }); return; }
    if (a === 'sel') { var f = focused(); if (f) toggleSelect(f.url); return; }
    if (a === 'post-focus') { var f2 = focused(); if (f2) askToPost(f2); return; }
    if (a === 'open-focus') { var f3 = focused(); if (f3) openLink(f3.url); return; }
    if (a === 'sched-open') { var f4 = focused(); if (f4) openSched(f4); return; }
    if (a === 'sched-close') { state.sched = null; return render(); }
    if (a === 'sched-ch') { var sp = state.sched && state.sched.picked; if (sp) { var cv = el.getAttribute('data-v'); var ix = sp.indexOf(cv); if (ix >= 0) sp.splice(ix, 1); else sp.push(cv); state.sched.err = ''; } return render(); }
    if (a === 'sched-who') { if (state.sched) { state.sched.who[el.getAttribute('data-c')] = el.getAttribute('data-v'); state.sched.err = ''; } return render(); }
    if (a === 'sched-go') return schedule();
    if (a === 'ads-camp') return campaignToggle(state.ads.list[i]);
    if (a === 'ads-build') return askToBuildCampaign();
    if (a === 'ads-days') { state.ads.days = +el.getAttribute('data-v') || 7; render(); return syncAdsContext(); }
    if (a === 'ads-all') { state.ads.all = !state.ads.all; return render(); }
    if (a === 'ads-reload') { state.ads.tried = {}; return ensureAds(true); }
    if (a === 'ads-connect') { var ap = el.getAttribute('data-p'); var acn = (d.adPlatforms || []).filter(function(x){ return x.platform === ap; })[0]; if (acn && acn.connectUrl) openLink(acn.connectUrl); return; }
    if (a === 'msg') return sendMessage([{ type: 'text', text: el.getAttribute('data-text') }]);
    if (a === 'create') { state.brief.format = el.getAttribute('data-format') === 'video' ? 'video' : 'image'; state.brief.aspect = state.brief.format === 'video' ? '9:16' : '1:1'; state.brief.step = 'form'; return setView('create'); }
    if (a === 'setup') { state.setup.step = el.getAttribute('data-step') || 'brand'; setView('setup'); if (state.setup.step === 'connections' && !d.connections) load(['connectors']); return; }
    if (a === 'send') return sendComposer();
    if (a === 'attach') return attachMention();
    if (a === 'prefill') return prefill(el.getAttribute('data-text'));
    if (a === 'open-item') { setView('library'); state.focus = i; return render(); }
    if (a === 'mention-pick') return pickMention(i);
    if (a === 'mention-remove') { state.composer.mentions.splice(i, 1); return render(); }
    if (a === 'b-format') { state.brief.format = el.getAttribute('data-v'); if (state.brief.format === 'video' && state.brief.aspect === '1:1') state.brief.aspect = '9:16'; return render(); }
    if (a === 'b-aspect') { state.brief.aspect = el.getAttribute('data-v'); return render(); }
    if (a === 'b-length') { state.brief.length = +el.getAttribute('data-v'); return render(); }
    if (a === 'b-count') { state.brief.count = +el.getAttribute('data-v'); return render(); }
    if (a === 'b-product') { state.brief.productPhoto = i < 0 ? null : i; return render(); }
    if (a === 'b-creator') { state.brief.creator = i < 0 ? null : i; return render(); }
    if (a === 'b-asset') { state.brief.asset = i < 0 ? null : i; return render(); }
    if (a === 'b-review') { var bp = $('briefProduct'); if (bp) state.brief.product = bp.value.trim(); state.brief.step = 'review'; return render(); }
    if (a === 'b-back') { state.brief.step = 'form'; return render(); }
    if (a === 'b-go') return sendMessage(briefMessage(), 'Brief sent. Concepts are on the way').then(function(ok){ if (ok) { state.brief.step = 'sent'; render(); } });
    if (a === 'b-again') { state.brief = { step: 'form', format: 'image', aspect: '1:1', length: 15, count: 4, product: null, productPhoto: null, creator: null, asset: null }; return render(); }
    if (a === 's-mode') { var si = $('setupInput'); if (si) state.setup.input = si.value; state.setup.mode = el.getAttribute('data-v'); return render(); }
    if (a === 's-edit') { state.setup.editing = true; state.setup.draft = null; return render(); }
    if (a === 's-keep') { state.setup.editing = false; return render(); }
    if (a === 's-draft') return draftBrand();
    if (a === 's-step') { state.setup.step = el.getAttribute('data-step'); if (state.setup.step === 'connections') load(['connectors']); return render(); }
    if (a === 's-check') return load(['connectors']);
    if (a === 'open-link') { var ou = el.getAttribute('data-url'); if (ou) openLink(ou); return; }
    if (a === 's-connect') { var pv = el.getAttribute('data-p'); var c = (d.connections || []).filter(function(x){ return x.provider === pv; })[0]; if (c && c.connectUrl) { openLink(c.connectUrl).then(function(){ startWatch(pv); render(); }); } return; }
    if (a === 'c-pick') { state.concepts.open = i; return render(); }
    if (a === 'c-back') { state.concepts.open = null; return render(); }
    if (a === 'c-go') return renderConcept(i);
    if (a === 'c-see') { state.focus = null; state.view = 'results'; render(); return schedulePoll(); }
    if (a === 'r-concepts') { state.focus = null; state.sched = null; state.view = 'concepts'; return render(); }
    if (a === 'c-more') return moreConcepts();
    if (a === 'cal-mode') { state.cal.mode = el.getAttribute('data-v') === 'month' ? 'month' : 'week'; state.cal.day = null; render(); return calMoved(); }
    if (a === 'cal-nav') {
      var dd = +el.getAttribute('data-d'); var an = calAnchor();
      if (dd === 0) { state.cal.anchor = null; state.cal.day = state.cal.mode === 'month' ? ymd(new Date()) : null; }
      else state.cal.anchor = (state.cal.mode === 'month' ? new Date(an.getFullYear(), an.getMonth() + dd, 1) : addDays(an, 7 * dd)).getTime();
      if (dd !== 0) state.cal.day = null;
      render(); return calMoved();
    }
    if (a === 'cal-ch') { state.cal.ch = el.getAttribute('data-v') || ''; render(); return syncCalContext(); }
    if (a === 'cal-day') { var dk = el.getAttribute('data-v'); state.cal.day = state.cal.day === dk ? null : dk; return render(); }
    if (a === 'cal-reload') { state.cal.tried = ''; return ensureCal(true); }
    if (a === 'cal-dayload') return ensureDay(el.getAttribute('data-v'));
    if (a === 'cal-sched') return askToSchedule();
    if (a === 'cal-link') { var cu = el.getAttribute('data-url'); if (cu) openLink(cu); return; }
    if (a === 'cal-retry') return retryPost(findPost(el.getAttribute('data-id')));
    if (a === 'cal-open') { var id = el.getAttribute('data-id'); state.cal.draftAt = ''; state.cal.open = state.cal.open === id ? null : id; state.cal.postErr = ''; render(); try { window.scrollTo(0, 0); } catch (x) {} return; }
    if (a === 'cal-postload') { ensurePost(el.getAttribute('data-id')); return render(); }
    if (a === 'cal-close') { state.cal.open = null; return render(); }
    if (a === 'cal-move') { var p = findPost(el.getAttribute('data-id')); var v = $('newAt') ? $('newAt').value : ''; if (!v) { toast('Pick a new time first.'); return; } return moveTo(p, new Date(v)); }
    if (a === 'cal-cancel') return cancelPost(findPost(el.getAttribute('data-id')));
  });
  document.addEventListener('change', function(e){
    var t = e.target;
    if (t && t.id === 'brandSel') {
      var id = t.value; t.disabled = true;
      callTool(TOOL.useBrand, { brand: id }).catch(function(err){ state.loadError = String(err && err.message || err); })
        .then(function(){ state.selected = []; syncContext(); return load(['library', 'jobs', 'brands', 'calendar', 'brand', 'prefs']); });
      return;
    }
    if (t && t.getAttribute && t.getAttribute('data-field')) { var o = conceptOpts(+t.getAttribute('data-i')); var f = t.getAttribute('data-field'); o[f] = f === 'length' ? +t.value : t.value; render(); return; }
    if (t && t.id === 'newAt') state.cal.draftAt = t.value;
    if (t && t.id === 'schedAt' && state.sched) state.sched.at = t.value;
  });
  document.addEventListener('input', function(e){
    var t = e.target;
    if (t && t.id === 'composer') { t.style.height = 'auto'; t.style.height = Math.min(180, t.scrollHeight) + 'px'; updateMenu(); return; }
    if (t && t.id === 'briefProduct') { state.brief.product = t.value; return; }
    if (t && t.id === 'setupInput') { state.setup.input = t.value; return; }
    if (t && t.id === 'schedCaption' && state.sched) { state.sched.caption = t.value; return; }
    if (t && t.id === 'schedAt' && state.sched) { state.sched.at = t.value; return; }
  });
  document.addEventListener('keydown', function(e){
    var t = e.target;
    if (e.key === 'Escape' && !$('modal').hidden) { closeModal(false); return; }
    if ((e.key === 'Enter' || e.key === ' ') && t && t.getAttribute && t.getAttribute('role') === 'button' && t.getAttribute('data-act')) { e.preventDefault(); t.click(); return; }
    if (!t || t.id !== 'composer') return;
    var menuOpen = $('mmenu') && !$('mmenu').hidden && state.composer.menu.length;
    if (menuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); var n = state.composer.menu.length; state.composer.hi = (state.composer.hi + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; updateMenu(); return; }
    if (menuOpen && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); pickMention(state.composer.hi); return; }
    if (e.key === 'Escape' && menuOpen) { $('mmenu').hidden = true; return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendComposer(); }
  });
  document.addEventListener('dragstart', function(e){ var el = e.target.closest && e.target.closest('[draggable=true][data-id]'); if (!el) return; state.cal.drag = el.getAttribute('data-id'); try { e.dataTransfer.setData('text/plain', state.cal.drag); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
  document.addEventListener('dragover', function(e){ var z = e.target.closest && e.target.closest('[data-drop]'); if (!z || !state.cal.drag) return; e.preventDefault(); z.classList.add('drop'); });
  document.addEventListener('dragleave', function(e){ var z = e.target.closest && e.target.closest('[data-drop]'); if (z) z.classList.remove('drop'); });
  document.addEventListener('dragend', function(){ state.cal.drag = null; var zs = document.querySelectorAll('.drop'); for (var i = 0; i < zs.length; i++) zs[i].classList.remove('drop'); });
  document.addEventListener('drop', function(e){
    var z = e.target.closest && e.target.closest('[data-drop]'); if (!z || !state.cal.drag) return; e.preventDefault(); z.classList.remove('drop');
    var p = findPost(state.cal.drag); state.cal.drag = null; if (!p || !p.at) return;
    var day = fromYmd(z.getAttribute('data-date')); var old = new Date(p.at); if (!day) return;
    var t = new Date(day); t.setHours(old.getHours(), old.getMinutes(), 0, 0);
    if (ymd(t) === ymd(old)) return;
    press = { top: e.clientY }; moveTo(p, t);
  });
  window.addEventListener('focus', function(){ if (state.setup.watch) load(['connectors']); });
  document.addEventListener('error', function(e){
    var t = e.target; if (!t || t.tagName !== 'IMG' || !t.closest || !t.closest('.bm,.mi')) return;
    var src = t.getAttribute('src'); if (src && state.badImg.indexOf(src) < 0) state.badImg.push(src);
    var box = t.parentNode; if (box) box.innerHTML = box.classList.contains('bm') ? BLOOM : svg('user');
  }, true);
  document.addEventListener('pointerover', function(e){
    var c = e.target.closest && e.target.closest('.scard'); if (!c || (e.relatedTarget && c.contains(e.relatedTarget)) || e.pointerType === 'touch') return;
    var v = c.querySelector('video'); if (!v || reducedMotion()) return;
    if (!v.getAttribute('src') && v.getAttribute('data-src')) v.setAttribute('src', v.getAttribute('data-src'));
    try { var pl = v.play(); if (pl && pl.then) pl.then(function(){ c.classList.add('playing'); }).catch(function(){}); } catch (x) {}
  });
  document.addEventListener('pointerout', function(e){
    var c = e.target.closest && e.target.closest('.scard'); if (!c || (e.relatedTarget && c.contains(e.relatedTarget))) return;
    var v = c.querySelector('video'); if (v) { try { v.pause(); } catch (x) {} } c.classList.remove('playing');
  });
  setInterval(function(){
    if (state.view !== 'calendar' || !calHas() || state.cal.loading || state.cal.drag || document.hidden || document.body.classList.contains('modal-open')) return;
    var now = Date.now(), sp = calSpan(calDays()), n = state.cal.late;
    var due = calAll().filter(function(p){ var t = Date.parse(p.at); return (p.state === 'scheduled' || p.state === 'posting') && t < now - 90000 && t >= sp.from && t <= sp.to && (n[p.id] || 0) < 5; });
    if (!due.length || now - (state.cal.lateAt || 0) < 120000) return;
    state.cal.lateAt = now; due.forEach(function(p){ n[p.id] = (n[p.id] || 0) + 1; delete state.cal.full[p.id]; }); ensureCal(true);
  }, 30000);
  var lastCols = homeCols();
  var lastNarrow = narrow() + '|' + calList();
  window.addEventListener('resize', function(){
    placeModal();
    var n = homeCols(); if (n !== lastCols) { lastCols = n; if (state.view === 'home' && state.data) render(); }
    var nw = narrow() + '|' + calList(); if (nw !== lastNarrow) { lastNarrow = nw; if ((state.view === 'calendar' || state.view === 'ads') && state.data) render(); }
  });
  if (window.ResizeObserver) new ResizeObserver(reportSize).observe(document.body);
  document.addEventListener('load', function(e){ var t = e.target; if (t && (t.tagName === 'IMG' || t.tagName === 'VIDEO')) reportSize(); }, true);
  document.addEventListener('loadedmetadata', function(){ reportSize(); }, true);

  rpc('ui/initialize', { appInfo: { name: 'hermoso', version: '1.1.0' }, appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }, protocolVersion: PROTOCOL }, 15000)
    .then(function(r){
      state.caps = (r && r.hostCapabilities) || {};
      applyHost((r && r.hostContext) || {});
      notify('ui/notifications/initialized', {});
      state.ready = true; reportSize();
      setTimeout(function(){
        if (state.data) return;
        if (CARD_VIEWS.indexOf(state.view) >= 0) { state.loadError = 'Ask Hermoso again to show this.'; render(); return; }
        load(SECTIONS_FOR[state.view] || SECTIONS_FOR.home);
      }, 2500);
    })
    .catch(function(e){ state.loadError = 'Open Hermoso from your chat to load this. ' + String(e && e.message || e); state.data = state.data || null; render(); });
})();
</script>`;

export const LIBRARY_APP_HTML = ('<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
  + APP_STYLE + '</head><body>\n' + APP_BODY + '\n' + APP_SCRIPT + '</body></html>').replace('%%BLOOM%%', APP_MARK_SVG.replace('width="512" height="512"', 'width="34" height="34"')).replace('%%GEIST%%', GEIST_LATIN_WOFF2_B64);

export const LIBRARY_APP_URI = `ui://hermoso/library-${createHash('sha1').update(LIBRARY_APP_HTML).digest('hex').slice(0, 10)}.html`;
const LIBRARY_ANY_HASH = 'ui://hermoso/library-{hash}.html';
export const MENTION_URI_TEMPLATE = 'hermoso://{kind}/{id}';
export const LIBRARY_DISPLAY_MODES = Object.freeze({ availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'inline' });

export const libraryResourceMeta = (resourceMeta, origins, host = 'chatgpt') => {
  const meta = {
    ...resourceMeta(`Hermoso${host === 'claude' ? '' : ' in ChatGPT'}: a home screen, this profile’s Library, renders in progress, the posting calendar, ad campaigns, a new-ad brief, ad concepts to pick from before rendering, and profile setup.`, origins),
    'openai/ui': { ...LIBRARY_DISPLAY_MODES },
  };
  if (host === 'claude') {
    if (meta.ui && typeof meta.ui === 'object') { const { domain, ...ui } = meta.ui; meta.ui = ui; }
    delete meta['openai/widgetDomain'];
  }
  return meta;
};

export const NEUTRAL_CREDIT_NOTE = 'This needs more credits than this Hermoso account has right now.';
const clipWord = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t;
  const at = t.lastIndexOf(' ', n - 1); return t.slice(0, at > n / 2 ? at : n - 1).replace(/[\s,;:.-]+$/, '') + '…';
};
export const neutralNote = (t, max = 240) => {
  const s = String(t ?? '').replace(/^Error:\s*/, '').trim();
  if (/insufficient|not enough credits|out of credits|buy_credits|top[- ]?up|upgrade_plan|checkout|\b402\b|credit balance/i.test(s)) return NEUTRAL_CREDIT_NOTE;
  return clipWord(s, max);
};

export const PANEL_HIDDEN_JOB_TYPES = Object.freeze(['ytextras', 'seorecheck', 'wahealth', 'dbretention', 'heavyusage', 'storagemeter', 'warecretention', 'zrpurge', 'landretry', 'filmsettle', 'ledgerrepair', 'convwatch', 'posttrack', 'blogsyndicate', 'postfailmail', 'branddraftrepair', 'cctrack', 'ccpayout', 'ccnotify', 'shopifykeepalive', 'shopredact', 'latelanding', 'storysweep', 'ttpublicurl', 'whatsappcoexsync', 'purge', 'agentidle', 'welcomewait', 'agentsetupmail', 'uploadretention', 'postedmediaretention', 'storagesweep', 'miniappretention', 'connectordrift', 'modelwatch', 'specwatch', 'faceassetsweep', 'searchvis', 'mcpcanary', 'welcomeads', 'lifecycleedu', 'connhealth', 'chargednothing', 'badoutcome', 'reviewask', 'emailfeedback', 'weeklyposts', 'chatgptweekly', 'winback', 'commentpoll', 'agentwatch', 'mcpidle', 'phonemeter', 'journeywatch', 'journeysynth', 'freetrialmail', 'nntmail']);
export const RENDER_JOB_TYPES = Object.freeze(['image', 'video', 'avatar', 'twin', 'stitch', 'slideshow', 'videoedit', 'reframe', 'upscale', 'fpsboost', 'videosfx', 'music', 'videobg', 'angles', 'dub', 'lineswap', 'voiceswap', 'motion', 'multiply', 'motionmoving', 'clipper', 'subtitles', 'explainer', 'thumbnail', 'clonestatic', 'singingad', 'templatead', 'videofinish', 'fixbeat', 'hypermotion', 'postedit', 'repurpose', 'repurposeimage', 'draftfinish', 'insertscene', 'reangle', 'reanglefinal', 'reanglestill', 'layerize', 'productmove', 'roomtour', 'faceswapvideo', 'track', 'hidefaces', 'hidephoto', 'model3d', 'latelanding', 'watch', 'aisearch', 'postrefill', 'weekplan']);
export const isRenderJob = (j) => !!j && (typeof j.render === 'boolean' ? j.render : RENDER_JOB_TYPES.includes(j.type));
export const liveRenderCount = (jobs) => (Array.isArray(jobs) ? jobs.filter((j) => isRenderJob(j) && (j.status === 'queued' || j.status === 'running')).length : 0);
const ageText = (h) => (h == null || !Number.isFinite(+h) ? '' : +h < 1 ? 'just now' : +h < 48 ? `${Math.round(+h)}h ago` : `${Math.round(+h / 24)}d ago`);
const VIDEO_RE = /\.(mp4|webm|mov|m4v)([?#]|$)/i;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const EDITABLE_POST = ['queued', 'scheduled'];

const PROVIDER_INFO = {
  meta: ['Meta (Facebook and Instagram)', 'channels'], instagram: ['Instagram', 'channels'], threads: ['Threads', 'channels'],
  tiktok: ['TikTok', 'channels'], youtube: ['YouTube', 'channels'], linkedin: ['LinkedIn', 'channels'], x: ['X', 'channels'],
  pinterest: ['Pinterest', 'channels'], bluesky: ['Bluesky', 'channels'], telegram: ['Telegram', 'channels'],
  google_business: ['Google Business Profile', 'channels'], whatsapp: ['WhatsApp', 'channels'],
  wordpress: ['WordPress', 'channels'], discord: ['Discord', 'channels'], slack: ['Slack', 'channels'], whop: ['Whop', 'channels'], webflow: ['Webflow', 'channels'], wix: ['Wix', 'channels'],
  google_ads: ['Google Ads', 'ads'], tiktok_ads: ['TikTok Ads', 'ads'], linkedin_ads: ['LinkedIn Ads', 'ads'], microsoft_ads: ['Microsoft Advertising', 'ads'],
  reddit_ads: ['Reddit Ads', 'ads'], pinterest_ads: ['Pinterest Ads', 'ads'], snapchat_ads: ['Snapchat Ads', 'ads'], x_ads: ['X Ads', 'ads'],
  openai_ads: ['ChatGPT Ads', 'ads'], apple_ads: ['Apple Ads', 'ads'], applovin_ads: ['AppLovin Ads', 'ads'],
  google_drive: ['Google Drive, Sheets and Docs', 'data'], onedrive: ['OneDrive', 'data'], google_analytics: ['Google Analytics', 'data'],
  search_console: ['Google Search Console', 'data'], merchant_center: ['Google Merchant Center', 'data'],
  shopify: ['Shopify', 'data'], stripe: ['Stripe', 'data'], hubspot: ['HubSpot', 'data'], notion: ['Notion', 'data'], canva: ['Canva', 'data'],
};
export const providerInfo = (p) => {
  const hit = PROVIDER_INFO[p];
  if (hit) return { name: hit[0], group: hit[1] };
  const name = String(p || '').split('_').filter(Boolean).map((w) => (w === 'ads' ? 'Ads' : w.charAt(0).toUpperCase() + w.slice(1))).join(' ') || String(p);
  return { name, group: /_ads$/.test(String(p)) ? 'ads' : 'data' };
};
const CHANNELS_OF = { meta: ['facebook', 'instagram'], instagram: ['instagram'], threads: ['threads'], tiktok: ['tiktok'], youtube: ['youtube'], linkedin: ['linkedin'], x: ['x'], pinterest: ['pinterest'], google_business: ['google_business'], bluesky: ['bluesky'], telegram: ['telegram'], wordpress: ['wordpress'], discord: ['discord'], slack: ['slack'], whop: ['whop'], webflow: ['webflow'], wix: ['wix'] };
const CHANNEL_LABEL = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X', pinterest: 'Pinterest', google_business: 'Google Business Profile', bluesky: 'Bluesky', telegram: 'Telegram', wordpress: 'WordPress', discord: 'Discord', slack: 'Slack', whop: 'Whop', webflow: 'Webflow', wix: 'Wix' };
export const ALL_CHANNELS = Object.freeze(Object.keys(CHANNEL_LABEL));
const PAST_CHANNEL = { devto: 'dev.to', linkedin_page: 'LinkedIn Page', x_article: 'X Articles', shopify_blog: 'Shopify blog', highlevel: 'HighLevel' };
const chanName = (c) => CHANNEL_LABEL[c] || PAST_CHANNEL[c] || providerInfo(c).name;

export const HOME_CONNECT_VIA = 'chatgpt-home';
export function homeConnectCard(connections = [], order = []) {
  const rows = (Array.isArray(connections) ? connections : []).filter((c) => c && CHANNELS_OF[c.provider] && c.provider !== 'google_business');
  if (!rows.length || rows.some((c) => c.connected)) return null;
  const rank = (p) => { const i = (Array.isArray(order) ? order : []).indexOf(p); return i < 0 ? 999 : i; };
  return { channels: [...rows].sort((a, b) => rank(a.provider) - rank(b.provider)).slice(0, 3).map((c) => ({ provider: c.provider, name: c.name, url: `${c.connectUrl}&via=${HOME_CONNECT_VIA}` })) };
}

const CHANNEL_PROVIDERS = (() => { const m = {}; for (const [p, chs] of Object.entries(CHANNELS_OF)) for (const c of chs) (m[c] = m[c] || []).push(p); return m; })();
export const CAL_STATES = Object.freeze(['scheduled', 'waiting', 'held', 'moved', 'posting', 'published', 'partial', 'failed', 'cancelled']);
const calLeg = (x) => (x.ok === true ? 'posted' : x.heldState || (x.held === true ? 'apart' : x.ok === false ? 'failed' : ''));
export function calPostState(p) {
  const st = String(p?.status || '').toLowerCase();
  const res = Array.isArray(p?.results) ? p.results.filter((x) => x && x.channel) : [];
  const n = (...s) => res.filter((x) => s.includes(calLeg(x))).length;
  const ok = n('posted'), bad = n('failed'), later = n('waiting', 'posting');
  if (st === 'queued' || st === 'scheduled' || st === 'pending_approval') return (Array.isArray(p.waitingForReconnect) && p.waitingForReconnect.length) || p.postingHeld ? 'waiting' : p.youtubeWait ? 'held' : 'scheduled';
  if (st === 'running') return 'posting';
  if (st === 'cancelled' || st === 'canceled') return 'cancelled';
  if (bad) return ok || later ? 'partial' : 'failed';
  if (ok && n('unsure')) return 'partial';
  if (later) return 'held';
  if (!ok && n('cancelled')) return 'cancelled';
  if (!ok && n('apart', 'unsure')) return 'moved';
  if (ok && ok === res.length) return 'published';
  if (st === 'error' || st === 'failed') return ok ? 'partial' : 'failed';
  if (st === 'partial') return 'partial';
  return 'published';
}
const WHO_KIND = { facebook: 'Facebook Page', instagram: 'Instagram account', linkedin: 'company Page|personal profile' };
const WHO_ALL = 'Facebook Page|Instagram account|company Page|personal profile|ad account|WhatsApp Business Account';
export function whoIn(label, ch) {
  const l = String(label || '').trim(), many = /^(\d+) accounts linked: (.+?)(?: — name one with |$)/.exec(l), hidden = { v: null, name: '' };
  const list = /shared with this (?:profile|brand): (.+?)(?: and (\d+) more)?\.(?: These are the ONLY|$)/.exec(l);
  let who = [];
  if (many) {
    const names = many[2].split(', ').map((n) => n.trim()).filter(Boolean);
    who = names.length === +many[1] ? names.map((n) => ({ v: n, name: clip(n, 60) })) : [hidden, hidden];
  } else if (list) {
    if (!WHO_KIND[ch]) return [];
    for (const part of list[1].split(new RegExp(`, (?=(?:${WHO_ALL}): )`))) {
      const m = /^([^:]+): (.+) \(([^(),]+)(?:, via the Page .+)?\)$/.exec(part);
      if (!m) { if (new RegExp(`^(?:${WHO_KIND[ch]}): `).test(part)) who.push(hidden); continue; }
      if (WHO_KIND[ch].split('|').includes(m[1])) who.push(m[1] === 'personal profile' ? { v: 'personal', name: `${clip(m[2], 60)}, personal profile` } : { v: m[3], name: clip(m[2], 60) });
    }
    if (list[2]) who.push(hidden);
  } else {
    const head = l.split(' — ')[0];
    if (!head || /shared with this|could not be read|SUSPENDED|^but NO /.test(l)) return [];
    const ig = ch === 'instagram' ? (/\((@[^()\s]+)\)$/.exec(head) || [])[1] || head : '';
    return [{ v: ig, name: clip(ig || head, 60) }];
  }
  return tellApart(who);
}
const whoKey = (x) => String(x).trim().replace(/^@/, '').toLowerCase();
function tellApart(who) {
  const twice = (f, x) => who.filter((y) => whoKey(f(y)) === whoKey(f(x))).length > 1;
  return who.map((x) => (x.v === null ? x : twice((y) => y.v ?? '', x) ? { ...x, v: null } : twice((y) => y.name, x) ? { ...x, name: `${x.name} · ${x.v}` } : x));
}
function whoJoin(a, b) {
  if (!a.length || !b.length) return a.length ? a : b;
  return tellApart([...a, ...b.filter((x) => x.v === null || !a.some((y) => whoKey(y.name) === whoKey(x.name)))]);
}
export function channelAccountLabels(connections = [], full = false) {
  const byProvider = {};
  for (const c of Array.isArray(connections) ? connections : []) if (c && c.connected && c.label) byProvider[c.provider] = c.label;
  const out = {};
  for (const [ch, provs] of Object.entries(CHANNEL_PROVIDERS)) { let who = []; for (const pv of provs) if (byProvider[pv]) who = whoJoin(who, whoIn(byProvider[pv], ch)); if (who.length) out[ch] = full ? who : who.length === 1 ? who[0].name : ''; if (!out[ch]) delete out[ch]; }
  return out;
}
export function calRow(p, { media = () => null, accounts = {}, whole = false } = {}) {
  const said = (n) => (whole ? 4000 : n);
  const m = p?.mediaUrl ? media(p.mediaUrl) : null;
  const res = new Map((Array.isArray(p?.results) ? p.results : []).filter((x) => x && x.channel).map((x) => [String(x.channel), x]));
  const chs = [...new Set([...(Array.isArray(p?.channels) ? p.channels : []), ...res.keys()].map(String).filter(Boolean))];
  const state = calPostState(p || {});
  const chans = chs.map((c) => {
    const r = res.get(c); const a = p.accounts && typeof p.accounts === 'object' ? p.accounts[c] : null;
    const account = a === 'all' ? 'All accounts' : Array.isArray(a) && a.length ? clip(a.join(', '), 60) : clip(accounts[c] || '', 60);
    return { id: c, label: chanName(c), account,
      ...(!r && state === 'held' && c === 'youtube' ? { held: 'waiting' } : {}),
      ...(r && !['posted', 'failed', ''].includes(calLeg(r)) ? { ok: null, held: calLeg(r), ...(r.heldUntil && calLeg(r) === 'waiting' ? { until: r.heldUntil } : {}) }
        : r && calLeg(r) !== '' && r.ok !== true && r.heldState ? { ok: calLeg(r) === 'posted', ...(calLeg(r) === 'failed' ? { error: 'It went into its own post, and that one did not go out.' } : {}) }
        : r ? { ok: r.ok === true ? true : r.ok === false ? false : null, url: /^https:\/\//.test(String(r.url || '')) ? String(r.url).slice(0, 500) : '', ...(r.error ? { error: neutralNote(r.error, said(240)) } : {}) } : {}) };
  });
  const waits = Array.isArray(p.waitingForReconnect) ? [...new Set(p.waitingForReconnect.map((w) => w && w.label).filter(Boolean))] : [];
  const note = waits.length ? `Waiting until ${waits.join(' and ')} ${waits.length === 1 ? 'is' : 'are'} reconnected.`
    : state === 'held' && p.youtubeWait ? (p.youtubeWait.late ? 'YouTube’s daily limit is full. Pick a new time.' : 'YouTube’s daily limit is full. It goes out by itself.')
    : state === 'scheduled' && p.youtubeDay ? clipWord(String(p.youtubeDay.line || 'YouTube’s daily limit is probably full by then.'), said(200))
    : p.postingHeld?.note ? clipWord(p.postingHeld.note, said(200)) : p.holdNote ? clipWord(p.holdNote, said(200))
    : (state === 'failed' && p.error && !chans.some((h) => h.error) ? neutralNote(p.error, said(240)) : '');
  return {
    id: String(p.id || ''), at: p.at || null, status: String(p.status || ''), state, channels: chs, chans,
    message: clip(p.message, 220), media: m ? (m.video ? 'video' : 'image') : 'none', thumb: m ? m.thumb : '',
    editable: EDITABLE_POST.includes(p.status) && !!p.at, retry: (state === 'failed' || state === 'partial') && !chans.some((h) => h.held === 'waiting' || h.held === 'posting') && !(Array.isArray(p.retryable) && !p.retryable.length), ...(note ? { note } : {}),
  };
}
export function calPayload(data = {}, range = {}, opts = {}) {
  const seen = new Set(); const ms = (r) => Date.parse(r?.at) || 0; const iso = (t) => new Date(t).toISOString();
  const left = (k) => Number(data.listed?.[k]?.left) > 0;
  let { from = null, to = null } = range;
  const firedAt = left('fired') ? (data.history || []).map(ms).filter(Boolean) : [], queuedAt = left('queued') ? (data.scheduled || []).map(ms).filter(Boolean) : [];
  if (firedAt.length) from = iso(firedAt.reduce((a, b) => Math.min(a, b)) + 1);
  if (queuedAt.length) to = iso(queuedAt.reduce((a, b) => Math.max(a, b)) - 1);
  const cut = firedAt.length || queuedAt.length, inside = (r) => !cut || (ms(r) >= Date.parse(from) && ms(r) <= Date.parse(to));
  const all = [...(data.scheduled || []), ...(data.history || [])].filter((p) => p && p.id && !seen.has(p.id) && seen.add(p.id) && inside(p));
  const posts = all.map((p) => calRow(p, opts)).sort((a, b) => ms(a) - ms(b));
  return { from, to, posts, ...(data.perDayTimezone ? { tz: String(data.perDayTimezone) } : {}),
    ...(cut && data.perDay ? { sums: { from: range.from, to: range.to, scheduled: Number(data.queuedTotal) || 0, sent: Number(data.firedTotal) || 0, perDay: data.perDay } } : {}),
    ...(data.queueUnreadable ? { note: `Some ${data.historyUnreadable || data.receiptsUnreadable ? 'posts' : 'queued posts'} could not be read just now, so this calendar may be missing some. Try again in a minute.` }
      : data.historyUnreadable ? { note: 'Posts that already went out could not be read just now, so only queued posts are shown.' }
      : data.receiptsUnreadable ? { note: 'Some posts that already went out could not be read just now, so this calendar may be missing some.' } : {}) };
}

const n2 = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : Math.round(+v * 100) / 100);
const stateOf = (s) => (ACTIVE_RE.test(String(s || '')) ? 'active' : PAUSED_RE.test(String(s || '')) ? 'paused' : 'other');
const ADS_ORDER = Object.keys(ADS_PLATFORMS);
const adsLabel = (p, fallback) => ADS_PLATFORMS[p]?.label || fallback || providerInfo(p).name;
function sumByCurrency(rows) {
  const by = new Map();
  for (const r of rows) {
    const c = String(r.currency || ''), k = c || `?${r.platform}:${r.accountId || ''}`; const t = by.get(k) || { currency: c, ...(c ? {} : { of: adsLabel(r.platform, r.platformLabel) }), spend: 0, results: null, convSpend: 0, clicks: 0, impressions: 0 };
    t.spend += +r.spend || 0; t.clicks += +r.clicks || 0; t.impressions += +r.impressions || 0;
    if (r.conversions != null) { t.results = (t.results || 0) + (+r.conversions || 0); t.convSpend += +r.spend || 0; }
    by.set(k, t);
  }
  return [...by.values()].sort((a, b) => b.spend - a.spend).map((t) => ({
    currency: t.currency, ...(t.of ? { of: t.of } : {}), spend: n2(t.spend), results: t.results == null ? null : n2(t.results),
    cpr: t.results ? n2(t.convSpend / t.results) : null, clicks: t.clicks, impressions: t.impressions,
    partial: t.results != null && t.convSpend < t.spend - 0.005,
  }));
}
export function adsReportPayload(d = {}) {
  const rows = (Array.isArray(d.rows) ? d.rows : []).filter((r) => r && r.id && r.platform);
  const cov = new Map((Array.isArray(d.coverage) ? d.coverage : []).map((c) => [c.platform, c.state]));
  const unread = Array.isArray(d.unreadable) ? d.unreadable : [];
  const ids = [...new Set([...(d.platforms || []).map((x) => x.platform), ...unread.map((u) => u.platform)])].filter(Boolean)
    .sort((a, b) => ((ADS_ORDER.indexOf(a) + 1) || 99) - ((ADS_ORDER.indexOf(b) + 1) || 99));
  const platforms = ids.map((p) => {
    const read = (d.platforms || []).find((x) => x.platform === p);
    const mine = rows.filter((r) => r.platform === p);
    const misses = unread.filter((u) => u.platform === p);
    const label = adsLabel(p, read?.label || misses[0]?.label);
    if (!read) return { platform: p, label, state: 'unreadable', reason: neutralNote(misses.map((u) => u.reason).join('; ') || 'It could not be read just now.') };
    const sums = sumByCurrency(mine);
    const st = cov.get(p) || (sums.some((t) => t.spend > 0) ? 'delivered' : 'no_delivery');
    return { platform: p, label, state: st === 'delivered' ? 'delivered' : st === 'no_campaigns' ? 'empty' : st === 'unreadable' ? 'unreadable' : 'quiet', totals: sums,
      unmeasured: mine.length > 0 && mine.every((r) => r.conversions == null),
      ...(misses.length ? { notRead: misses.map((u) => ({ account: clip(u.label || u.accountId || '', 80), reason: neutralNote(u.reason) })) } : {}) };
  });
  const campaigns = rows.slice().sort((a, b) => (+b.spend || 0) - (+a.spend || 0)).slice(0, 80).map((r) => ({
    platform: r.platform, label: adsLabel(r.platform, r.platformLabel), id: String(r.id), accountId: String(r.accountId || ''), accountName: clip(r.accountName || '', 60),
    name: clip(r.name || r.id, 90), status: r.status ? humanize(String(r.status).toLowerCase()) : '', state: stateOf(r.status),
    spend: n2(r.spend), results: r.conversions == null ? null : n2(r.conversions), cpr: n2(r.cpa), currency: String(r.currency || ''),
    clicks: r.clicks == null ? null : +r.clicks, impressions: r.impressions == null ? null : +r.impressions,
  }));
  const w = d.window || {};
  return { window: { days: +w.days || null, since: w.since || '', until: w.until || '' }, totals: sumByCurrency(rows), platforms, campaigns };
}
export const ADS_TOP_COUNT = 3;
export function adsTopPayload(d = {}, { picture = (u) => u } = {}) {
  const all = (Array.isArray(d.rows) ? d.rows : []).filter((r) => r && r.id && r.level === 'ad');
  const measured = all.filter((r) => r.conversions != null && (+r.spend || 0) > 0);
  const cur = sumByCurrency(measured)[0]?.currency ?? '';
  const pool = measured.filter((r) => String(r.currency || '') === cur);
  const eligible = pool.filter((r) => !r.power || r.power.eligible);
  const cpaOf = (r) => (+r.conversions > 0 ? (+r.spend || 0) / +r.conversions : Infinity);
  const top = eligible.filter((r) => +r.conversions > 0).sort((a, b) => cpaOf(a) - cpaOf(b) || +b.conversions - +a.conversions).slice(0, ADS_TOP_COUNT);
  const bottom = eligible.filter((r) => !top.includes(r)).sort((a, b) => cpaOf(b) - cpaOf(a) || (+b.spend || 0) - (+a.spend || 0)).slice(0, ADS_TOP_COUNT);
  const row = (r) => ({ platform: r.platform, label: adsLabel(r.platform, r.platformLabel), id: String(r.id), name: clip(r.name || r.id, 90), thumb: r.thumb ? picture(String(r.thumb)) : '',
    spend: n2(r.spend), results: n2(r.conversions), cpr: +r.conversions > 0 ? n2(cpaOf(r)) : null, currency: String(r.currency || '') });
  const campaignOnly = [...new Set((Array.isArray(d.rows) ? d.rows : []).filter((r) => r && r.level && r.level !== 'ad' && (+r.spend || 0) > 0).map((r) => adsLabel(r.platform, r.platformLabel)))];
  const unmeasured = [...new Set(all.filter((r) => r.conversions == null && (+r.spend || 0) > 0).map((r) => adsLabel(r.platform, r.platformLabel)))];
  return { top: top.map(row), bottom: bottom.map(row), ranked: eligible.length, thin: pool.length - eligible.length, currency: cur, campaignOnly, unmeasured };
}

export function libraryPayload(reads = {}, { view = 'library', origins = [], proxyBase = '', abs = (u) => u, newChat = '' } = {}) {
  const appOrigin = (() => { try { return new URL(proxyBase).origin; } catch { return ''; } })();
  const own = (u) => { try { return origins.includes(new URL(u).origin); } catch { return false; } };
  const picture = (u) => (!u ? '' : own(u) ? u : (proxyBase ? proxyBase + encodeURIComponent(u) : ''));
  const poster = (u) => (appOrigin && u ? `${appOrigin}/api/video/poster?url=${encodeURIComponent(u)}` : '');
  const out = { view: EXT_VIEWS.includes(view) ? view : 'library', notes: {}, ...(newChat ? { newChat } : {}) };
  const errText = (r) => neutralNote(r?.error || 'Could not load this right now.');
  const media = (u) => { const url = abs(u); const video = VIDEO_RE.test(url); return { url, video, thumb: video ? poster(url) : picture(url) }; };

  if (reads.library) {
    if (reads.library.error) out.notes.library = errText(reads.library);
    else out.items = (reads.library.data?.assets || []).filter((a) => a && a.url).slice(0, 24).map((a) => {
      const url = abs(a.url); const video = a.kind === 'video' || VIDEO_RE.test(url);
      const dur = Number(a.durationSeconds);
      return { url, kind: video ? 'video' : (a.kind || 'image'), model: a.model || '', age: ageText(a.ageHours), thumb: video ? poster(url) : picture(url), playable: video && own(url), ...(video && Number.isFinite(dur) && dur > 0 ? { dur: Math.round(dur) } : {}) };
    });
  }
  if (reads.jobs) {
    if (reads.jobs.error) out.notes.jobs = errText(reads.jobs);
    else {
      const STATUS = { queued: 'Queued', running: 'Rendering', done: 'Done', error: 'Failed', cancelled: 'Cancelled' };
      const OTHER_STATUS = { ...STATUS, running: 'Running' };
      const now = Date.now();
      const isWork = (j) => j && !PANEL_HIDDEN_JOB_TYPES.includes(j.type) && !(j.status === 'queued' && Number(j.runAt) > now + 60e3);
      const work = (reads.jobs.data?.jobs || []).filter(isWork);
      const kept = new Set([...work.filter((j) => isRenderJob(j)).slice(0, 12), ...work.filter((j) => !isRenderJob(j)).slice(0, 6)]);
      out.jobs = work.filter((j) => kept.has(j)).map((j) => {
        const r = j?.result || {};
        const img = r.image || (Array.isArray(r.images) && r.images[0]) || (Array.isArray(r.thumbnails) && r.thumbnails[0]?.image) || '';
        const vid = r.video || (Array.isArray(r.clips) && r.clips[0]?.video) || '';
        const thumb = img ? picture(abs(img)) : vid ? poster(abs(vid)) : '';
        const render = isRenderJob(j);
        return { id: j.id, type: j.type || '', label: j.label || '', status: j.status || '', statusText: (render ? STATUS : OTHER_STATUS)[j.status] || j.status || '', progress: Number(j.progress) || 0, stage: j.status === 'running' ? (j.stage || '') : '', model: j.model || '', thumb, render };
      });
      out.running = liveRenderCount(out.jobs);
    }
  }
  if (reads.brands) {
    if (reads.brands.error) out.notes.brands = errText(reads.brands);
    else {
      const bs = (reads.brands.data?.brands || []).filter((b) => b && b.id != null).map((b) => ({ id: String(b.id), name: b.name || String(b.id), active: !!b.active }));
      out.brands = bs;
      const a = bs.find((b) => b.active);
      out.brand = a ? { id: a.id, name: a.name } : null;
    }
  }
  const chConns = reads.connectors && !reads.connectors.error ? (reads.connectors.data?.connectors || []).filter((c) => c && c.status !== 'revoked').map((c) => ({ provider: c.provider, connected: true, label: c.agentLabel || '' })) : [];
  const chAccounts = channelAccountLabels(chConns), chWho = channelAccountLabels(chConns, true);
  if (reads.calendar && reads.calendar.range) {
    if (reads.calendar.error) out.notes.calendar = errText(reads.calendar);
    else out.cal = calPayload(reads.calendar.data || {}, reads.calendar.range, { media, accounts: chAccounts });
  } else if (reads.calendar) {
    if (reads.calendar.error) out.notes.calendar = errText(reads.calendar);
    else {
      const row = (p) => {
        const m = p.mediaUrl ? media(p.mediaUrl) : null;
        return { id: p.id || '', at: p.at || null, channels: Array.isArray(p.channels) ? p.channels : [], status: p.status || '', message: clip(p.message, 140), media: p.media || (m ? (m.video ? 'video' : 'image') : 'none'), thumb: m ? m.thumb : '', editable: EDITABLE_POST.includes(p.status) };
      };
      out.scheduled = (reads.calendar.data?.scheduled || []).slice(0, 40).map(row);
      out.history = (reads.calendar.data?.history || []).slice(-6).reverse().map(row);
    }
  }
  if (reads.post) {
    if (reads.post.error) out.notes.post = errText(reads.post);
    else {
      const p = (reads.post.data?.scheduled || [])[0] || (reads.post.data?.history || [])[0] || null;
      if (p) {
        const raw = p.videoUrl || p.imageUrl || (Array.isArray(p.imageUrls) && p.imageUrls[0]) || '';
        const m = raw ? media(raw) : null;
        const cr = calRow({ ...p, mediaUrl: raw }, { media, accounts: chAccounts, whole: true });
        out.post = { ...cr, id: p.id || '', at: p.at || null, channels: Array.isArray(p.channels) ? p.channels : [], status: p.status || '', message: String(p.message || '').slice(0, 2000), mediaUrl: m ? m.url : '', media: m ? (m.video ? 'video' : 'image') : 'none', thumb: m ? m.thumb : '', playable: !!(m && m.video && own(m.url)) };
      }
    }
  }
  if (reads.brand) {
    if (reads.brand.error) out.notes.brand = errText(reads.brand);
    else {
      const d = reads.brand.data || {}; const b = d.hasBrand ? d.brand : null;
      const sells = Array.isArray(b?.sells) ? b.sells.join(', ') : b?.sells;
      out.profile = b ? { name: b.name || b.domain || '', domain: b.domain || '', category: b.category || '', summary: clip(b.summary || b.positioning, 240), sells: clip(sells || b.product || '', 140), logo: b.logo ? picture(abs(b.logo)) : '' } : null;
    }
  }
  if (reads.connectors) {
    if (reads.connectors.error) out.notes.connectors = errText(reads.connectors);
    else {
      const d = reads.connectors.data || {};
      const tpl = typeof d.connectLink === 'string' && /^https:\/\//.test(d.connectLink) && d.connectLink.includes('{provider}') ? d.connectLink : 'https://app.hermoso.ai/?connect={provider}';
      const on = new Map();
      for (const c of d.connectors || []) if (c && c.provider && c.status !== 'revoked') on.set(c.provider, c);
      const ids = [...new Set([...(Array.isArray(d.providers) ? d.providers : []), ...on.keys()])].filter((p) => typeof p === 'string' && p);
      const ORDER = { channels: 0, ads: 1, data: 2 };
      out.connections = ids.map((p) => {
        const c = on.get(p); const info = providerInfo(p);
        return { provider: p, name: info.name, group: info.group, connected: !!c, label: c?.agentLabel ? clip(c.agentLabel, 80) : '', needsReconnect: !!(c && (c.needsReconnect === true || (Array.isArray(c.deadAccounts) && c.deadAccounts.length) || c.scopeDrift?.status === 'missing' || /error|expired|invalid/i.test(String(c.status || '')))), ...(c && Array.isArray(c.deadAccounts) && c.deadAccounts.length === 1 && c.deadAccounts[0].name ? { label: clip(`Reconnect ${c.deadAccounts[0].name}`, 80) } : {}), connectUrl: tpl.replace('{provider}', encodeURIComponent(p)) + (c && Array.isArray(c.deadAccounts) && c.deadAccounts.length === 1 ? `&reconnect=${encodeURIComponent(c.deadAccounts[0].id)}` : '') };
      }).map((c) => {
        if (c.connected && !c.needsReconnect) delete c.connectUrl; if (!c.label) delete c.label; if (!c.needsReconnect) delete c.needsReconnect; return c;
      }).sort((a, b) => (ORDER[a.group] - ORDER[b.group]) || (Number(b.connected) - Number(a.connected)) || a.name.localeCompare(b.name));
      out.channels = [...new Set(out.connections.filter((c) => c.connected).flatMap((c) => CHANNELS_OF[c.provider] || []))].filter((id) => id !== 'google_business').map((id) => ({ id, label: CHANNEL_LABEL[id], ...(chWho[id] ? { who: chWho[id] } : {}) }));
      try { out.connectionsUrl = `${new URL(tpl.replace('{provider}', 'x')).origin}/#connectors`; } catch {}
      out.adPlatforms = Object.entries(ADS_PLATFORMS).filter(([, P]) => ids.includes(P.provider)).map(([k, P]) => ({ platform: k, label: P.label, provider: P.provider, connected: on.has(P.provider), ...(on.has(P.provider) ? {} : { connectUrl: tpl.replace('{provider}', encodeURIComponent(P.provider)) }) }));
      if (view === 'home') out.connectCard = homeConnectCard(out.connections, d.channelOrder);
    }
  }
  if (reads.ads) {
    if (reads.ads.error) out.notes.ads = errText(reads.ads);
    else out.ads = (reads.ads.data?.platforms || []).filter((g) => g && ADS_PLATFORMS[g.platform]).map((g) => {
      const P = ADS_PLATFORMS[g.platform];
      const base = { platform: g.platform, label: P.label, accountId: g.account?.id || '', accountName: clip(g.account?.name || '', 60) };
      if (g.error) return { ...base, campaigns: [], note: errText(g) };
      const d = g.data || {};
      const acc = !g.account && typeof P.list.account === 'function' ? P.list.account(d) : null;
      const rows = (Array.isArray(P.list.rows(d)) ? P.list.rows(d) : []).map((c) => adRow(c, d.currency, P.list.window || '')).filter(Boolean).slice(0, 25);
      return { ...base, ...(acc ? { accountId: acc.id, accountName: clip(acc.name, 60) } : {}), campaigns: rows };
    });
  }
  if (reads.adsReport) {
    if (reads.adsReport.error) out.notes.adsReport = errText(reads.adsReport);
    else out.adsReport = { ...adsReportPayload(reads.adsReport.data || {}), days: reads.adsReport.days || null };
  }
  if (reads.adsTop) {
    if (reads.adsTop.error) out.notes.adsTop = errText(reads.adsTop);
    else out.adsTop = { ...adsTopPayload(reads.adsTop.data || {}, { picture }), days: reads.adsTop.days || null };
  }
  if (reads.creators) {
    if (reads.creators.error) out.notes.creators = errText(reads.creators);
    else {
      const d = reads.creators.data || {};
      const mine = (d.creators || []).filter((c) => c && c.id != null).map((c) => ({ id: String(c.id), name: c.name || 'Creator', thumb: c.image ? picture(abs(c.image)) : '', preset: false }));
      const presets = (d.presets || []).filter((c) => c && c.id != null).slice(0, 8).map((c) => ({ id: String(c.id), name: c.name || 'Preset creator', thumb: c.image ? picture(abs(c.image)) : '', preset: true }));
      out.creators = [...mine, ...presets].slice(0, 24);
    }
  }
  if (reads.products) {
    if (reads.products.error) out.notes.products = errText(reads.products);
    else out.products = (reads.products.data?.photos || []).filter((p) => p && p.url).slice(0, 24).map((p) => ({ url: abs(p.url), label: clip(p.label || p.title || '', 60), thumb: picture(abs(p.url)) }));
  }
  if (reads.prefs) {
    if (reads.prefs.error) out.notes.prefs = errText(reads.prefs);
    else {
      const p = reads.prefs.data || {};
      out.prefs = { language: p.language || 'English', captions: p.captions === true, endCard: p.endCard === true, channels: (Array.isArray(p.channels) ? p.channels : []).filter((c) => ALL_CHANNELS.includes(c)) };
    }
  }
  if (reads.results) {
    out.results = (reads.results.items || []).map((x) => resultItem(x, { abs, picture, poster, own }));
  }
  if (reads.account && !reads.account.error) {
    const n = Number(reads.account.data?.accountBalance);
    if (Number.isFinite(n)) out.account = { balance: Math.max(0, Math.floor(n)), unit: 'credits' };
  }
  if (out.view === 'home' && appOrigin) out.examples = `${appOrigin}/format-loops/`;
  if (!Object.keys(out.notes).length) delete out.notes;
  return out;
}
const NOTICE_SKIP = /\b(credits?|charged|price|pricing|buy|purchase|checkout|top[- ]?up|upgrade|billing)\b|\b[a-z]+_[a-z_]+\b/i;
const noticeLine = (t) => {
  let s = String(t ?? '').replace(/^[\s\u26a0\ufe0f!]+/u, '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+/g, ' ').trim();
  if (!s || NOTICE_SKIP.test(s)) return '';
  if (!/[.!?]$/.test(s)) s += '.';
  return clip(s, 240);
};
const payloadOf = (j) => { const r = j && typeof j === 'object' ? j.result : null; return r && typeof r === 'object' && Object.prototype.hasOwnProperty.call(r, 'data') ? r.data : r; };
export function renderNotices(x) {
  const d = x && typeof x === 'object' ? x : {};
  const out = [];
  const count = (v) => (Array.isArray(v) ? v.length : 0);
  const bp = d.brandPhoto && typeof d.brandPhoto === 'object' ? d.brandPhoto : null;
  if (bp) {
    const left = count(bp.leftOut), unread = count(bp.unread);
    if (left === 1) out.push('Your saved product photo shows a person, so it was left out as the product. Add a photo of the product itself in Hermoso, and save the person as a creator to put them in your ads.');
    else if (left > 1) out.push(`${left} of your saved product photos show a person, so they were left out as the product. Add photos of the product itself in Hermoso, and save the person as a creator to put them in your ads.`);
    if (unread === 1) out.push('Your saved product photo could not be checked for a person, so it was used as is.');
    else if (unread > 1) out.push(`${unread} of your saved product photos could not be checked for a person, so they were used as is.`);
  }
  const lp = d.labelPass && typeof d.labelPass === 'object' ? d.labelPass : null;
  if (lp && (lp.status === 'fixed' || lp.status === 'left')) { const t = noticeLine(lp.note); if (t) out.push(t); }
  const pc = d.productCheck && typeof d.productCheck === 'object' ? d.productCheck : null;
  if (pc && pc.verdict === 'absent') out.push('Your product does not appear in this image.');
  else if (pc && pc.verdict === 'mismatch') { const why = noticeLine(Array.isArray(pc.issues) ? pc.issues[0] : '').replace(/\.$/, ''); out.push(`The product in this image does not match your product photo${why ? `: ${why.charAt(0).toLowerCase()}${why.slice(1)}` : ''}.`); }
  if (d.qa && typeof d.qa === 'object' && d.qa.productMismatch) out.push('The product in this video does not match your product photo.');
  return [...new Set(out)].slice(0, 4);
}
export const noticesText = (lines, lead = 'The app shows the user this note about the render') => (Array.isArray(lines) && lines.length ? `${lead}: ${lines.join(' ')}` : '');

function resultItem(x, { abs, picture, poster, own }) {
  if (x.url && !x.id) {
    const url = abs(x.url); const video = VIDEO_RE.test(url);
    return { id: '', status: 'done', progress: 100, url, kind: video ? 'video' : 'image', thumb: video ? poster(url) : picture(url), playable: video && own(url), label: '' };
  }
  if (x.error) return { id: x.id, status: 'error', progress: 0, url: '', kind: '', thumb: '', label: '', error: neutralNote(x.error) };
  const j = x.data || {};
  const notices = renderNotices({ ...(payloadOf(j) || {}), ...(j.brandPhoto ? { brandPhoto: j.brandPhoto } : {}) });
  const raw = j.url || j.result?.video || j.result?.image || (Array.isArray(j.result?.images) && j.result.images[0]) || '';
  const url = raw ? abs(raw) : '';
  const video = /video|stitch|avatar|clip|reframe|upscale|dub/i.test(String(j.type || '')) || VIDEO_RE.test(url);
  const status = String(j.status || 'queued');
  const pr = Number(j.progress) || 0;
  return {
    id: String(j.id || x.id), status, progress: status === 'done' ? 100 : Math.round(pr <= 1 ? pr * 100 : pr), url: status === 'done' ? url : '',
    kind: video ? 'video' : 'image', thumb: status === 'done' && url ? (video ? poster(url) : picture(url)) : '', playable: video && own(url), label: '',
    ...(status === 'error' || status === 'not_found' ? { error: neutralNote(j.error || (status === 'not_found' ? 'No render with this id on this account.' : 'The render failed.')) } : {}),
    ...(notices.length ? { notices } : {}),
  };
}
export const libraryText = (p, more = {}) => {
  const bits = [];
  if (p.brand?.name) bits.push(`Profile: ${p.brand.name}.`);
  if (Array.isArray(p.items)) bits.push(p.items.length ? `${p.items.length} Library asset${p.items.length === 1 ? '' : 's'}, newest first.` : 'The Library is empty.');
  if (Array.isArray(p.jobs)) {
    const live = liveRenderCount(p.jobs); bits.push(`${live} render${live === 1 ? '' : 's'} in progress.`);
    const other = p.jobs.filter((j) => !isRenderJob(j) && (j.status === 'queued' || j.status === 'running')).length;
    if (other) bits.push(`${other} other job${other === 1 ? '' : 's'} (scheduled posts or emails) queued; ${other === 1 ? 'it is' : 'they are'} not a render.`);
  }
  if (Array.isArray(p.scheduled)) bits.push(`${p.scheduled.length} post${p.scheduled.length === 1 ? '' : 's'} scheduled.`);
  if (Array.isArray(p.connections)) bits.push(`${p.connections.filter((c) => c.connected).length} of ${p.connections.length} accounts connected.`);
  if (Array.isArray(p.ads)) bits.push(p.ads.length ? `${p.ads.reduce((n, g) => n + g.campaigns.length, 0)} ad campaigns across ${[...new Set(p.ads.map((g) => g.label))].join(', ')}.` : 'No ad platform is connected.');
  if ('profile' in p) bits.push(p.profile ? `Saved profile: ${p.profile.name}.` : 'No profile saved yet.');
  if (p.view === 'setup' && more.links) bits.push(more.links);
  const notes = Object.entries(p.notes || {}); const reasons = [...new Set(notes.map(([, v]) => v))];
  if (notes.length && reasons.length === 1) bits.push(`${notes.map(([k]) => k).join(', ')} could not be read: ${reasons[0]}`);
  else for (const [k, v] of notes) bits.push(`${k} could not be read: ${v}`);
  const lead = { home: 'Hermoso home is open.', ads: 'Hermoso Ads is open: the campaigns on every connected ad platform, which the user can pause or turn on after confirming on screen.', create: 'The new-ad form is open; the user picks options and reviews them, then the form sends the brief to this chat.', setup: 'Hermoso setup is open (brand, then connections, then a first ad).' }[p.view] || 'The Hermoso Library is open.';
  return `${lead} ${bits.join(' ')} The user can pick an asset to add it to the chat; it then arrives as context carrying its exact URL.`;
};

export const CAL_REPLY_MAX = 40_000;
export const CAL_OPEN_MAX = 20_000;
const calShort = (r) => ({ id: r.id, at: r.at, state: r.state, channels: r.channels, short: true, ...(r.editable ? { editable: true } : {}) });
const calWire = (cal, rows, short) => { const { posts, sums, ...head } = cal; const used = new Set(rows.flatMap((r) => r.channels)); return { ...head, ...(short ? { grid: true } : {}), labels: Object.fromEntries([...used].map((c) => [c, chanName(c)])), posts: short ? rows.map(calShort) : rows }; };
const chars = (v) => JSON.stringify(v).length, atMs = (r) => Date.parse(r.at) || 0;
export function calCap(cal, { grid = false, max = CAL_REPLY_MAX } = {}) {
  let size = chars(calWire(cal, [], grid)) + 900, i = cal.posts.length;
  while (i > 0 && size + chars(grid ? calShort(cal.posts[i - 1]) : cal.posts[i - 1]) + 1 <= max) { size += chars(grid ? calShort(cal.posts[i - 1]) : cal.posts[i - 1]) + 1; i--; }
  if (!i) return calWire(cal, cal.posts, grid);
  const from = atMs(cal.posts[i - 1]) + 1;
  return calWire({ ...cal, from: new Date(from).toISOString() }, cal.posts.filter((r) => atMs(r) >= from), grid);
}
export function calFirst(cal, date, max = CAL_OPEN_MAX) {
  const day = 864e5, noon = Date.parse(`${date}T12:00:00Z`), w = new Date(noon).getUTCDay(), m = (w + 6) % 7, pad = 1.1 * day;
  const lo = Date.parse(cal.from), hi = Date.parse(cal.to), clampT = (t) => Math.min(hi, Math.max(lo, t));
  const part = (a, b) => ({ ...cal, from: new Date(a).toISOString(), to: new Date(b).toISOString(), posts: cal.posts.filter((r) => atMs(r) >= a && atMs(r) <= b) });
  if (chars(calWire(cal, cal.posts, false)) <= max) return calWire(cal, cal.posts, false);
  const week = part(clampT(noon - Math.max(w, m) * day - pad), clampT(noon + (6 - Math.min(w, m)) * day + pad));
  for (const short of [false, true]) { const out = calWire(week, week.posts, short); if (chars(out) <= max) return out; }
  let best = part(clampT(noon - day / 2), clampT(noon - day / 2));
  for (let h = 1; h <= 7 * 24; h++) { const next = part(clampT(noon - h * 36e5), clampT(noon + h * 36e5)); if (chars(calWire(next, next.posts, true)) > max) break; best = next; }
  return calWire(best, best.posts, true);
}
const calDayOf = (tz) => { const o = { year: 'numeric', month: '2-digit', day: '2-digit' }; let f; try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', ...o }); } catch { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', ...o }); } return { key: (t) => f.format(new Date(t)), tz: f.resolvedOptions().timeZone }; };
export const cardWeek = (ymdDay, locale) => {
  const noon = Date.parse(`${String(ymdDay || '').slice(0, 10)}T12:00:00Z`); let first = 0;
  try { const L = new Intl.Locale(String(locale || '')), w = (typeof L.getWeekInfo === 'function' && L.getWeekInfo()) || L.weekInfo; first = w?.firstDay || 0; } catch {   }
  if (!first || !Number.isFinite(noon)) return null;
  const back = (new Date(noon).getUTCDay() - (first % 7) + 7) % 7, iso = (n) => new Date(noon + n * 864e5).toISOString().slice(0, 10);
  return { from: iso(-back), to: iso(6 - back) };
};
export const calendarText = (p) => {
  const c = p.cal; const bits = [];
  if (p.brand?.name) bits.push(`Profile: ${p.brand.name}.`);
  if (p.notes?.calendar) return `The calendar could not be read, which does not mean that nothing is scheduled: ${p.notes.calendar}`;
  if (c) {
    const ch = p.calInit?.channel || '', rows = ch ? c.posts.filter((x) => (x.channels || []).includes(ch)) : c.posts;
    const by = (st, of = rows) => of.filter((x) => x.state === st);
    const count = (of) => [['scheduled', 'scheduled'], ['waiting', 'waiting on a reconnect'], ['held', 'waiting to go out'], ['moved', 'moved into its own post'], ['posting', 'posting now'], ['published', 'published'], ['partial', 'partly published'], ['failed', 'failed'], ['cancelled', 'cancelled']].map(([k, w]) => [by(k, of).length, w]).filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(', ');
    const S = ch ? null : c.sums;
    const when = `${ch ? `On ${ch}, between` : 'Between'} ${S ? S.from : c.from} and ${S ? S.to : c.to}`;
    if (S) bits.push(`${when}: ${S.scheduled} scheduled, ${S.sent} no longer queued (published, failed or cancelled).`);
    else bits.push(rows.length ? `${when}: ${count(rows)}.` : c.note ? `${when}: no posts could be read.` : `Nothing scheduled or posted ${when[0].toLowerCase()}${when.slice(1)}.`);
    if (rows.length || S) {
      const d = calDayOf(c.tz), days = new Map(); for (const r of rows) if (Date.parse(r.at)) { const k = d.key(r.at); days.set(k, [...(days.get(k) || []), r]); }
      const line = new Map([...days].map(([k, of]) => [k, count(of)]));
      if (S) for (const [k, n] of Object.entries(S.perDay)) if ((days.get(k) || []).length < (n.queued || 0) + (n.fired || 0)) line.set(k, [n.fired ? `${n.fired} no longer queued` : '', n.queued ? `${n.queued} scheduled` : ''].filter(Boolean).join(', '));
      bits.push(`Per day (${d.tz}): ${[...line].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, t]) => `${k}: ${t}`).join('; ')}.`);
    }
    if (p.calInit) {
      const on = p.calInit.date || calDayOf(c.tz).key(Date.now()), noon = Date.parse(`${on}T12:00:00Z`), dow = new Date(noon).getUTCDay(), iso = (n) => new Date(noon + n * 864e5).toISOString().slice(0, 10), wk = cardWeek(on, p.locale);
      bits.push(`On screen: the ${p.calInit.mode} of ${p.calInit.date || 'today'}${p.calInit.mode === 'week' && Number.isFinite(noon) ? wk ? `, ${wk.from} to ${wk.to}` : `, ${iso(-dow)} to ${iso(6 - dow)} (Sunday to Saturday; Monday to Sunday where the user's region starts its weeks on Monday)` : ''}. When you give a number, say which dates it is for.`);
    }
    const notOut = [...by('failed'), ...by('partial')], bad = notOut.slice(0, 5), more = notOut.length - bad.length;
    if (S) bits.push(`Only the posts from ${c.from} to ${c.to} were read one by one. Outside those dates a failed post is counted but not named: list_scheduled with those dates names it.`);
    if (bad.length) bits.push(`Not fully published${S ? ` from ${c.from} to ${c.to}` : ''}: ${bad.map((x) => `${x.id} at ${x.at} (${x.chans.filter((h) => h.ok === false || h.held === 'unsure').map((h) => `${h.label}${h.held === 'unsure' ? ': not confirmed, it may already be live, check the account first' : h.error ? `: ${clipWord(h.error, 160)}` : ''}`).join('; ') || clipWord(x.note, 160) || 'failed'})`).join(' · ')}${more ? ` · and ${more} more` : ''}.`);
    const later = rows.filter((x) => !x.editable).flatMap((x) => (x.chans || []).filter((h) => h.held === 'waiting').map((h) => `${h.label} of ${x.id}${h.until ? ` at ${h.until}` : ''}`));
    if (later.length) bits.push(`Goes out later as its own post, which stands in the calendar at its own time and is moved or cancelled there: ${later.slice(0, 5).join(' · ')}${later.length > 5 ? ` · and ${later.length - 5} more` : ''}.`);
    if (c.note) bits.push(c.note);
  }
  return `The Hermoso calendar is open in the chat, in the user's own time zone. ${bits.join(' ')} The user can open a post, move or cancel one that is still scheduled, or post a failed one again, each after confirming on screen; those changes are made by the calendar itself, so do not repeat them. To schedule something new, use schedule_post.`;
};
export const adsText = (p) => {
  const days = p.adsInit?.days || 7;
  const conns = Array.isArray(p.connections) ? p.connections.filter((c) => c.group === 'ads') : null;
  const on = conns ? conns.filter((c) => c.connected).map((c) => c.name) : [];
  const lead = `The Hermoso Ads dashboard is open in the chat for the last ${days} complete days: spend, results and cost per result per ad platform, the top and bottom ads, and each campaign's status. It reads the numbers itself and tells you what it shows once they arrive. The user can pause a campaign or turn one on after confirming on screen; the dashboard makes that change itself, so do not repeat it.`;
  if (p.notes?.connectors) return `${lead} Which ad platforms are connected could not be read: ${p.notes.connectors}`;
  return `${lead} ${on.length ? `Connected: ${on.join(', ')}.` : 'No ad platform is connected yet; the dashboard offers Connect buttons.'} For a written verdict on what to scale or pause, call analyze_campaigns.`;
};

const humanize = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
export function normalizeConcepts(list) {
  return (Array.isArray(list) ? list : []).filter((c) => c && typeof c === 'object').slice(0, 8).map((c) => ({
    title: clip(c.title || c.angle || c.name || c.concept || '', 80),
    hook: clip(c.hook || c.hook_label || (c.hook_mechanic ? humanize(c.hook_mechanic) : '') || '', 60),
    hookId: /^[a-z][a-z0-9_]{1,40}$/.test(String(c.hook_mechanic || c.hookId || '')) ? String(c.hook_mechanic || c.hookId) : '',
    headline: clip(c.headline || c.copy?.[0]?.headline || '', 140),
    line: clip(c.line || c.supporting || c.primary || c.copy?.[0]?.primary || '', 200),
    cta: clip(c.cta || c.copy?.[0]?.cta || '', 40),
    visual: clip(c.description || c.visual || c.brief || c.prompt || c.image_concept?.prompt || '', 320),
  })).filter((c) => c.title || c.headline || c.visual);
}
export const conceptsText = (p) => (p.concepts?.length
  ? `Showing ${p.concepts.length} ad concept${p.concepts.length === 1 ? '' : 's'} as cards. Nothing has been rendered. Wait for the user to pick one: when they confirm a pick on its card, the card itself renders that one concept on their Hermoso account and shows it in place, so do not render it again from the chat. Concepts: ${p.concepts.map((c, i) => `${i + 1}. ${c.title || c.headline}`).join('; ')}.`
  : `No concepts to show. ${p.note || ''}`.trim());

export const SETTINGS_LANGUAGES = Object.freeze(['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Brazilian Portuguese', 'Dutch', 'Polish', 'Swedish', 'Danish', 'Norwegian', 'Finnish', 'Turkish', 'Russian', 'Ukrainian', 'Arabic', 'Hebrew', 'Hindi', 'Indonesian', 'Japanese', 'Korean', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Thai', 'Vietnamese']);
export function settingsModel({ brands = [], language = 'English', prefs = {}, connectors = [] } = {}) {
  const seen = new Map(); const brandLabels = [];
  for (const b of brands) { const base = String(b.name || b.id); const n = (seen.get(base) || 0) + 1; seen.set(base, n); brandLabels.push({ id: String(b.id), label: n > 1 ? `${base} (${n})` : base, active: !!b.active }); }
  const active = brandLabels.find((b) => b.active) || brandLabels[0];
  const langs = SETTINGS_LANGUAGES.includes(language) || !language ? [...SETTINGS_LANGUAGES] : [language, ...SETTINGS_LANGUAGES];
  const channels = [...new Set(connectors.filter((c) => c && c.connected !== false).flatMap((c) => CHANNELS_OF[c.provider] || []))];
  const want = new Set(Array.isArray(prefs.channels) ? prefs.channels : []);
  const properties = {};
  const values = {};
  if (brandLabels.length) { properties.brand = { type: 'string', title: 'Profile', description: 'The profile Hermoso works on in ChatGPT. Everything below is saved per profile.', enum: brandLabels.map((b) => b.label) }; values.brand = active.label; }
  properties.language = { type: 'string', title: 'Language for new ads', description: 'The language ads, scripts and copy are written in. Applies everywhere you use Hermoso.', enum: langs }; values.language = language || 'English';
  properties.captions = { type: 'boolean', title: 'Captions on new videos', description: 'Burn subtitles of the spoken words into new video ads unless you say otherwise.' }; values.captions = prefs.captions === true;
  properties.endCard = { type: 'boolean', title: 'Brand end card on new videos', description: 'Add your brand end card to new video ads unless you say otherwise.' }; values.endCard = prefs.endCard === true;
  for (const ch of channels) { properties[`channel_${ch}`] = { type: 'boolean', title: `Post to ${CHANNEL_LABEL[ch]} by default`, description: `Suggest ${CHANNEL_LABEL[ch]} when you ask Hermoso to post or schedule.` }; values[`channel_${ch}`] = want.has(ch); }
  const layout = [
    { kind: 'group', title: 'Profile', items: [...(properties.brand ? [{ kind: 'property', property: 'brand' }] : []), { kind: 'tool', tool: EXT_SETUP_TOOL, title: 'Set up profile and accounts…', description: 'Read your website, then connect your channels and ad accounts.' }] },
    { kind: 'group', title: 'New ads', items: [{ kind: 'property', property: 'language' }, { kind: 'property', property: 'captions' }, { kind: 'property', property: 'endCard' }] },
  ];
  if (channels.length) layout.push({ kind: 'group', title: 'Posting', items: channels.map((ch) => ({ kind: 'property', property: `channel_${ch}` })) });
  return { schema: { type: 'object', properties }, values, layout, brandIdOf: (label) => (brandLabels.find((b) => b.label === label) || brandLabels.find((b) => b.id === label) || null)?.id || null };
}

const assetId = (url) => createHash('sha1').update(String(url)).digest('hex').slice(0, 12);
export function mentionCandidates(pool = {}, { abs = (u) => u } = {}) {
  const out = [];
  for (const b of pool.brands || []) if (b && b.id != null) out.push({ kind: 'brand', id: String(b.id), name: b.name || String(b.id), text: `Hermoso profile "${b.name || b.id}" (profile id ${b.id})${b.active ? ', the active profile' : ''}. To work on it, switch with use_brand("${b.id}").` });
  for (const c of pool.creators || []) if (c && c.id != null) out.push({ kind: 'creator', id: String(c.id), name: c.name || 'Creator', thumb: c.image ? abs(c.image) : '', text: `Saved Hermoso creator "${c.name || c.id}" (creator id ${c.id}). Cast them in an ad with render_ad creator "${c.id}".` });
  for (const a of pool.assets || []) if (a && a.url) { const url = abs(a.url); out.push({ kind: 'asset', id: assetId(url), name: `${a.kind === 'video' ? 'Video' : 'Image'}${a.model ? ' · ' + a.model : ''}${a.ageHours != null ? ' · ' + ageText(a.ageHours) : ''}`, thumb: VIDEO_RE.test(url) ? '' : url, text: `Hermoso Library ${a.kind || 'asset'}: ${url}${a.model ? ` (made with ${a.model})` : ''}. Use this exact URL to post, schedule, edit or reuse it.` }); }
  for (const ad of pool.ads || []) if (ad && ad.key) out.push({ kind: 'ad', id: String(ad.key), name: clip(`${ad.advertiser || 'Saved ad'}${ad.title ? ': ' + ad.title : ''}`, 80), thumb: ad.image ? abs(ad.image) : '', text: clip(`Saved swipefile ad from ${ad.advertiser || 'an advertiser'}${ad.platform ? ` on ${ad.platform}` : ''}: "${ad.title || ''}" ${ad.body || ''} Media: ${ad.video || ad.image || 'none'}.${ad.link ? ` Link: ${ad.link}.` : ''}`, 600) });
  for (const p of pool.posts || []) if (p && p.id) out.push({ kind: 'post', id: String(p.id), name: clip(`Scheduled ${p.at ? new Date(p.at).toUTCString().slice(0, 22) : ''} · ${(p.channels || []).join(', ')}`, 80), text: clip(`Scheduled post ${p.id}: ${p.status || 'queued'} at ${p.at || 'no time'} to ${(p.channels || []).join(', ') || 'no channel'}. Caption: ${p.message || ''}${p.mediaUrl ? ` Media: ${p.mediaUrl}.` : ''} Change it with reschedule_post or cancel_scheduled (id ${p.id}).`, 600) });
  return out;
}
export function mentionItems(cands, query = '', max = 20) {
  const q = String(query || '').trim().toLowerCase();
  const hit = q ? cands.filter((c) => c.name.toLowerCase().includes(q) || c.kind.includes(q)) : (() => { const per = {}; return cands.filter((c) => (per[c.kind] = (per[c.kind] || 0) + 1) <= 4); })();
  const LABEL = { brand: 'Profile', creator: 'Creator', asset: 'Library', ad: 'Swipefile ad', post: 'Scheduled post' };
  return hit.slice(0, max).map((c) => ({ type: 'resource_link', uri: `hermoso://${c.kind}/${encodeURIComponent(c.id)}`, name: c.name, title: `${LABEL[c.kind]}: ${c.name}`.slice(0, 100), description: c.text.slice(0, 300), mimeType: 'text/plain', ...(c.thumb && /^https:\/\//.test(c.thumb) ? { icons: [{ src: c.thumb }] } : {}) }));
}

const SECTION_SOURCE = {
  library: ['list_library', { kind: 'all', limit: 24 }],
  jobs: ['list_jobs', {}],
  brands: ['list_brands', {}],
  calendar: ['list_scheduled', { upcoming: 40, fired: 6 }],
  brand: ['get_brand', {}],
  connectors: ['list_connectors', {}],
  creators: ['list_creators', { limit: 24 }],
  products: ['list_product_photos', {}],
};
const textOfResult = (r) => (r?.content || []).find((c) => c?.type === 'text')?.text || '';
async function callRead(call, tool, args, extra) {
  try {
    const r = await call(tool, args, extra);
    if (!r) return { error: 'This is not available on this connection.' };
    if (r.isError) return { error: textOfResult(r) || 'Could not load this right now.' };
    return { data: r.structuredContent || {} };
  } catch (e) { return { error: String(e?.message || e).slice(0, 240) }; }
}
async function readPrefs(prefs) {
  if (!prefs || typeof prefs.read !== 'function') return {};
  const v = await prefs.read();
  return v && typeof v === 'object' ? v : {};
}
async function readSections(sections, call, extra, deps = {}) {
  const reads = {};
  await Promise.all(sections.map(async (s) => {
    if (s === 'prefs') {
      const [st, pr] = await Promise.all([callRead(call, 'get_settings', {}, extra), readPrefs(deps.prefs).then((v) => ({ v }), (e) => ({ e }))]);
      if (st.error) reads.prefs = { error: st.error };
      else if (pr.e) reads.prefs = { error: String(pr.e?.message || pr.e) };
      else reads.prefs = { data: { language: st.data.language, ...pr.v } };
      return;
    }
    if (s === 'ads') { reads.ads = await readAds(call, extra); return; }
    if (s === 'calendar' && deps.range) { reads.calendar = { ...(await callRead(call, 'list_scheduled', { from: deps.range.from, to: deps.range.to, upcoming: 200, fired: 200 }, extra)), range: deps.range }; return; }
    if (s === 'adsReport' || s === 'adsTop') { const days = adsDays(deps.days); reads[s] = { ...(await callRead(call, 'analyze_campaigns', { days, level: s === 'adsTop' ? 'ad' : 'campaign', tableOnly: true }, extra)), days }; return; }
    if (s === 'account') { if (deps.host === 'claude') reads.account = await callRead(call, 'hermoso_credits', {}, extra); return; }
    const src = SECTION_SOURCE[s]; if (!src) return;
    reads[s] = await callRead(call, src[0], src[1], extra);
  }));
  return reads;
}
export const ADS_DAYS = Object.freeze([7, 14, 30, 90]);
export const adsDays = (v) => { const n = Math.round(+v); return ADS_DAYS.includes(n) ? n : 7; };
export function calendarReadRange({ date, range } = {}, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  const d0 = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = 864e5;
  const mode = range === 'month' ? 'month' : 'week';
  const from = mode === 'month' ? new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1) - 7 * day) : new Date(d0.getTime() - 7 * day);
  const to = mode === 'month' ? new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1) + 7 * day) : new Date(d0.getTime() + 15 * day);
  return { mode, date: d0.toISOString().slice(0, 10), from: from.toISOString(), to: to.toISOString() };
}
const ADS_ACCOUNTS_MAX = 3;
async function readAds(call, extra) {
  const conn = await callRead(call, 'list_connectors', {}, extra);
  if (conn.error) return { error: conn.error };
  const on = new Set((conn.data?.connectors || []).filter((c) => c && c.provider && c.status !== 'revoked').map((c) => c.provider));
  const keys = Object.keys(ADS_PLATFORMS).filter((k) => on.has(ADS_PLATFORMS[k].provider));
  const groups = await Promise.all(keys.map(async (platform) => {
    const P = ADS_PLATFORMS[platform];
    let accounts = [null];
    if (P.accounts) {
      const a = await callRead(call, P.accounts.tool, P.accounts.args, extra);
      if (a.error) return [{ platform, account: null, error: a.error }];
      accounts = P.accounts.pick(a.data || {}).filter((x) => x.id).slice(0, ADS_ACCOUNTS_MAX);
      if (!accounts.length) return [{ platform, account: null, error: 'No ad account is shared with this profile yet. Pick one in Hermoso under Connections.' }];
    }
    return Promise.all(accounts.map(async (account) => {
      const r = await callRead(call, P.list.tool, P.list.args(account || {}), extra);
      return r.error ? { platform, account, error: r.error } : { platform, account, data: r.data };
    }));
  }));
  return { data: { platforms: groups.flat() } };
}
async function readResults(jobIds, urls, call, extra) {
  const items = await Promise.all(jobIds.map(async (id) => { const r = await callRead(call, 'get_job', { id }, extra); return r.error ? { id, error: r.error } : { id, data: r.data }; }));
  return { items: [...items, ...urls.map((url) => ({ url }))] };
}

export const CLAUDE_RESULTS_DESC = "Show the user an image or video in this chat, one or several: the picture is drawn and the video plays right here. A render tool you called yourself already draws its own card, so call this only when a reply asks for it or no card was drawn: it shows the progress and then the finished result in the same place. Pass the job ids the renders returned and/or finished media URLs. A link alone neither shows nor plays in this app. Also use it when the user asks to see or play something already made. Read-only: it starts no render and posts nothing.";
const READ_ONLY_HINTS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
const appMeta = () => ({ ui: { resourceUri: LIBRARY_APP_URI } });
const APP_ONLY = Object.freeze({ ui: { visibility: ['app'] } });

let _libraryToolDefs = null;
export function libraryToolDefs() { return _libraryToolDefs || (_libraryToolDefs = buildLibraryToolDefs()); }
function buildLibraryToolDefs() {
  const view = z.enum(['library', 'jobs', 'calendar']).optional().describe("which tab to open: 'library' (default), 'jobs' (renders in progress) or 'calendar' (scheduled posts)");
  const ext = z.string().max(80);
  return {
    [EXT_HOME_TOOL]: {
      title: 'Home',
      description: "Open Hermoso's home screen: a composer that sends the user's request to this chat (they can type @ to add a profile, saved creator, product photo or Library item), quick starts, and shortcuts to the Library, a new ad, Ad Spy, the posting calendar, connections and profile setup. Use it when the user wants to start something in Hermoso or look around. Read-only: it reads the active profile, its Library and renders in progress, and changes nothing.",
      inputSchema: {},
      annotations: { title: 'Home', ...READ_ONLY_HINTS },
      _meta: { ...appMeta(), 'openai/ui': { entrypoints: [{ type: 'global' }] } },
    },
    [EXT_ENTRY_TOOL]: {
      title: 'Library',
      description: "Open the Hermoso Library as an interactive panel: this profile's finished images and videos, renders in progress and scheduled posts. The user can pick an asset to add it to the chat, and move or cancel a scheduled post from the calendar after confirming. Use it when the user wants to SEE or choose from their creative or calendar; for a plain list of URLs use list_library. Opening it changes nothing.",
      inputSchema: { view },
      annotations: { title: 'Library', ...READ_ONLY_HINTS },
      _meta: { ...appMeta(), 'openai/ui': { entrypoints: [{ type: 'thread' }] } },
    },
    [EXT_DATA_TOOL]: {
      title: 'Hermoso panel data',
      description: "Refreshes the Hermoso panel's data (Library assets, renders, profiles, scheduled posts, the saved profile, connected accounts, saved creators, product photos, defaults, render status for a gallery, one scheduled post in full). Called by the panel itself, never by the model. Read-only.",
      inputSchema: {
        view: z.enum([...EXT_VIEWS]).optional().describe('which screen is asking'),
        sections: z.array(z.enum([...EXT_SECTIONS])).optional().describe('which parts to read (default: none beyond jobIds / postId)'),
        jobIds: z.array(ext).max(12).optional().describe('render job ids to read the status of'),
        postId: ext.optional().describe('one scheduled post to read in full'),
        from: z.string().max(40).optional().describe('calendar: the start of the range to read (ISO)'),
        to: z.string().max(40).optional().describe('calendar: the end of the range to read (ISO)'),
        grid: z.boolean().optional().describe('calendar: true = short rows for a month grid (time, channels, state)'),
        days: z.number().int().min(1).max(90).optional().describe('ads: how many complete days, ending yesterday (7, 14, 30 or 90)'),
      },
      annotations: { title: 'Hermoso panel data', ...READ_ONLY_HINTS },
      _meta: { ...APP_ONLY },
    },
    [EXT_CONCEPTS_TOOL]: {
      title: 'Ad concepts',
      description: "Show ad concepts as cards so the user picks which ONE to render before anything is rendered. Pass the concepts you already have (from plan_ad, or ones you wrote: a title, hook, headline and what it shows), or leave out `concepts` and this comes up with `count` distinct concepts for `product` itself, which bills its model cost like any planning call. Showing the cards renders nothing: each card has a Render button that asks the user to confirm the format, size and length, and only then renders that one concept on their account and shows it in place (do not render it again from the chat), plus a More ideas button. Use it when the user asks for an ad and has not settled on one idea, wants options, or wants to choose before rendering.",
      inputSchema: {
        product: z.string().max(600).describe("what the ad is for: the product, offer or brief in the user's words"),
        concepts: z.array(z.object({
          title: z.string().max(120).optional().describe('the angle in a few words'),
          hook: z.string().max(80).optional().describe('the opening hook'),
          headline: z.string().max(200).optional().describe('the headline'),
          description: z.string().max(600).optional().describe('what the ad shows'),
        })).max(8).optional().describe('concepts you already planned; omit to have Hermoso come up with them'),
        count: z.number().int().min(2).max(8).optional().describe('how many concepts to come up with when `concepts` is omitted (default 4)'),
        format: z.enum(['image', 'video']).optional().describe('the format the user asked for, if they said; they can change it on the card'),
        aspectRatio: z.enum(['9:16', '1:1', '4:5', '16:9']).optional().describe('the size the user asked for, if they said'),
        durationSeconds: z.number().int().min(4).max(180).optional().describe('video length the user asked for, if they said'),
        productImage: z.string().max(600).optional().describe('a product photo URL the user picked, carried into the render request'),
        creator: z.string().max(120).optional().describe('a saved creator id or name the user picked, carried into the render request'),
        reference: z.string().max(600).optional().describe('a reference image or ad URL the user picked, carried into the render request'),
        language: z.string().max(40).optional().describe('language for the concepts (default: the account language)'),
      },
      annotations: { title: 'Ad concepts', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      _meta: appMeta(),
    },
    [EXT_RESULTS_TOOL]: {
      title: 'Ad results',
      description: "Show a batch of ads the user already asked for as a gallery: pass the job ids the renders returned (render_ad, generate_image, generate_video, multiply_ad and the like) and/or finished media URLs. Renders still in progress update in place. The user can add any item to the chat, hand it back with a request to post it, or schedule it to their connected channels from the gallery after confirming on screen. Opening it is read-only: it starts no render and posts nothing.",
      inputSchema: {
        jobIds: z.array(ext).max(12).optional().describe('render job ids'),
        urls: z.array(z.string().max(1000)).max(12).optional().describe('finished image or video URLs'),
        title: z.string().max(80).optional().describe('a short title for the gallery'),
      },
      annotations: { title: 'Ad results', ...READ_ONLY_HINTS },
      _meta: appMeta(),
    },
    [EXT_BRIEF_TOOL]: {
      title: 'New ad',
      description: "Open a form where the user sets up an ad by picking options: what it is for, image or video, size, length, a saved product photo, a saved creator and a Library item as reference, and how many concepts. After the user reviews it, the form sends the brief to this chat and asks for concepts first. Opening it renders nothing and spends nothing. Use it when the user wants to make an ad by choosing options rather than describing everything.",
      inputSchema: {
        format: z.enum(['image', 'video']).optional().describe('preselect image or video'),
        product: z.string().max(600).optional().describe('prefill what the ad is for'),
      },
      annotations: { title: 'New ad', ...READ_ONLY_HINTS },
      _meta: appMeta(),
    },
    [EXT_SETUP_TOOL]: {
      title: 'Set up Hermoso',
      description: "Open the setup flow: check or draft the profile from a website or a description, see every social channel and ad platform with whether it is connected and open its sign-in page in the browser, then start a first ad. Opening it changes nothing; drafting the profile and connecting accounts happen only when the user clicks them. Use it when the user wants to set up Hermoso, onboard a brand or creator, or connect accounts.",
      inputSchema: { step: z.enum(['brand', 'connections']).optional().describe("start at 'brand' (default) or 'connections'") },
      annotations: { title: 'Set up Hermoso', ...READ_ONLY_HINTS },
      _meta: appMeta(),
    },
    [EXT_SETTINGS_READ_TOOL]: {
      title: 'Hermoso settings',
      description: "Read Hermoso's settings: which profile Hermoso works on, the language ads are written in, whether new videos get captions and a brand end card by default, and which connected channels new posts go to by default. Read-only.",
      inputSchema: {},
      outputSchema: {
        schema: z.object({ type: z.literal('object'), properties: z.record(z.string(), z.any()), required: z.array(z.string()).optional() }).describe('the settings and their types'),
        values: z.record(z.string(), z.any()).describe('the current value of every setting'),
        layout: z.array(z.any()).optional().describe('how the settings are grouped'),
      },
      annotations: { title: 'Hermoso settings', ...READ_ONLY_HINTS },
    },
    [EXT_SETTINGS_UPDATE_TOOL]: {
      title: 'Change Hermoso settings',
      description: "Change Hermoso's settings. `set` holds only what changes, keyed as read_hermoso_settings names them: brand (a profile name from its list; switches the profile every Hermoso tool works on), language (applies to every ad from now on), captions and endCard (true or false, the defaults for new videos on this profile), and channel_<channel> (true or false) for each connected channel. Overwrites the values it is given.",
      inputSchema: { set: z.record(z.string().max(60), z.union([z.string().max(80), z.number(), z.boolean()])).describe('the settings to change, and their new values') },
      outputSchema: { values: z.record(z.string(), z.any()).describe('every setting after the change') },
      annotations: { title: 'Change Hermoso settings', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    [EXT_MENTIONS_TOOL]: {
      title: 'Find Hermoso items',
      description: 'Typeahead for @-mentions in the ChatGPT composer: finds profiles, saved creators, Library images and videos, saved swipefile ads and scheduled posts by name. Called by ChatGPT, never by the model. Read-only.',
      inputSchema: { query: z.string().max(80).describe('what the user typed after @, may be empty') },
      annotations: { title: 'Find Hermoso items', ...READ_ONLY_HINTS },
      _meta: { 'openai/extensions': { 'mentions/search': {} }, ...APP_ONLY },
    },
    [EXT_RESCHEDULE_TOOL]: {
      title: 'Move a scheduled post',
      description: 'Moves one queued post to a new time, from the Calendar after the user confirmed the new time on screen. App-only. Same rules as reschedule_post: only a post that is still queued can move, and the new time must be in the future.',
      inputSchema: { id: ext.describe('the scheduled post id'), at: z.string().max(40).describe('the new time, ISO 8601') },
      annotations: { title: 'Move a scheduled post', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
    [EXT_CANCEL_TOOL]: {
      title: 'Cancel a scheduled post',
      description: 'Cancels one queued post so it is never published, from the Calendar after the user confirmed on screen. App-only. It cannot be undone, and a post that already went out cannot be unsent.',
      inputSchema: { id: ext.describe('the scheduled post id') },
      annotations: { title: 'Cancel a scheduled post', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
    [EXT_DRAFT_TOOL]: {
      title: 'Draft the profile in setup',
      description: 'Drafts the profile from a website or a description during setup, after the user asked for it on screen. App-only. It saves the draft onto the active profile when none is saved, and replaces a saved profile only when the user confirmed a replace. Free.',
      inputSchema: {
        domain: z.string().max(200).optional().describe('the brand website'),
        description: z.string().max(2000).optional().describe('a description of the brand, when there is no website'),
        replace: z.boolean().optional().describe('replace the saved profile (the user confirmed)'),
      },
      annotations: { title: 'Draft the profile in setup', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
    [EXT_RENDER_TOOL]: {
      title: 'Render the picked concept',
      description: "Renders the ONE ad concept the user picked on a concept card, after they confirmed the format, size and length on screen. App-only. It writes the full ad for that concept with plan_ad, then starts the render (render_ad for a video, generate_image for an image) and returns the render's job id at once; the card shows its progress. Spends credits on the user's Hermoso account like any render.",
      inputSchema: {
        product: z.string().max(600).optional().describe('what the ad is for, as the concept card holds it'),
        concept: z.object({
          title: z.string().max(120).optional(), hook: z.string().max(80).optional(), hookId: z.string().max(60).optional(),
          headline: z.string().max(200).optional(), line: z.string().max(300).optional(), visual: z.string().max(600).optional(),
        }).describe('the concept the user picked'),
        format: z.enum(['image', 'video']).describe('the format the user confirmed'),
        aspectRatio: z.enum(['9:16', '1:1', '4:5', '16:9']).describe('the size the user confirmed'),
        durationSeconds: z.number().int().min(4).max(180).optional().describe('video length the user confirmed'),
        productImage: z.string().max(600).optional().describe('the product photo URL the user picked'),
        creator: z.string().max(120).optional().describe('the saved creator id or name the user picked (video)'),
        reference: z.string().max(600).optional().describe('the reference URL the user picked'),
        captions: z.boolean().optional().describe('burn captions into a video (default off)'),
        endCard: z.boolean().optional().describe('add the brand end card to a video (default off)'),
      },
      annotations: { title: 'Render the picked concept', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
    [EXT_SCHEDULE_TOOL]: {
      title: 'Schedule a post from the app',
      description: 'Schedules one finished image or video to the connected channels the user picked, at the time they picked, after they confirmed on screen. App-only. Same rules as schedule_post (per-channel limits, media kinds, a future time); its refusal comes back word for word. The post appears in the Calendar, where it can be moved or cancelled.',
      inputSchema: {
        channels: z.array(z.enum([...ALL_CHANNELS])).min(1).max(11).describe('the channels to post to'),
        as: z.record(z.string()).optional().describe('who posts, by channel: a Page id, "personal" for a LinkedIn profile, or an account id or name'),
        at: z.string().max(40).describe('when to post, ISO 8601, in the future'),
        message: z.string().max(5000).optional().describe('the caption'),
        imageUrl: z.string().max(1000).optional().describe('the finished image (a Hermoso URL)'),
        videoUrl: z.string().max(1000).optional().describe('the finished video (a Hermoso URL)'),
      },
      annotations: { title: 'Schedule a post from the app', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
    [EXT_ADS_STATUS_TOOL]: {
      title: 'Pause or turn on a campaign',
      description: 'Pauses an ad campaign, or turns one on, from the Ads view after the user confirmed that exact change on screen (turning one on starts spending on that platform). App-only. Runs the platform\'s own status tool (set_meta_campaign_status, set_google_ads_status and so on) and answers with what the platform stored.',
      inputSchema: {
        platform: z.enum(Object.keys(ADS_PLATFORMS)).describe('the ad platform'),
        accountId: z.string().max(80).optional().describe('the ad account the campaign is on'),
        campaignId: z.string().max(80).describe('the campaign id'),
        status: z.enum(['active', 'paused']).describe("'paused' stops it; 'active' turns it on and starts spending"),
      },
      annotations: { title: 'Pause or turn on a campaign', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
    [EXT_CALENDAR_TOOL]: {
      title: 'Calendar',
      description: "Show the posting calendar in the chat: a week or month of this profile's scheduled, published and failed posts on every channel, each with its picture, the start of its caption and the account, in the user's own time. The user can open a post, move it, cancel it, or post a failed one again, each after confirming on screen; do not repeat those changes from the chat. Use it when the user wants to see or manage their schedule; for a plain list use list_scheduled. Opening it changes nothing.",
      inputSchema: {
        range: z.enum(['week', 'month']).optional().describe('week (default) or month'),
        date: z.string().max(10).optional().describe('a day in the week or month to open, YYYY-MM-DD (default today)'),
        channel: z.string().max(30).optional().describe('show only this channel, e.g. instagram'),
      },
      annotations: { title: 'Calendar', ...READ_ONLY_HINTS },
      _meta: { ...appMeta() },
    },
    [EXT_ADS_TOOL]: {
      title: 'Ads dashboard',
      description: "Show the user's paid ads in the chat: spend, results and cost per result across every connected ad platform for the last 7, 14, 30 or 90 days, the top and bottom ads with their pictures, and each campaign's status. The user can pause a campaign, or turn one on (which starts spending), after confirming that exact change on screen; do not repeat it from the chat. Platforms that are not connected show a Connect button. Use it when the user wants to see how their ads are doing; for advice on what to scale or pause use analyze_campaigns. Opening it changes nothing and costs nothing.",
      inputSchema: { days: z.number().int().min(1).max(90).optional().describe('7 (default), 14, 30 or 90 complete days, ending yesterday') },
      annotations: { title: 'Ads dashboard', ...READ_ONLY_HINTS },
      _meta: { ...appMeta() },
    },
    [EXT_RETRY_TOOL]: {
      title: 'Post a failed post again',
      description: 'Sends a failed post again right away, from the Calendar after the user confirmed on screen. App-only. Runs retry_scheduled: only the channels that did not publish are sent again, and a channel that already published is never posted twice.',
      inputSchema: { id: ext.describe('the post id from the calendar') },
      annotations: { title: 'Post a failed post again', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      _meta: { ...APP_ONLY },
    },
  };
}

export const NEW_CHAT = Object.freeze({ chatgpt: 'https://chatgpt.com/?prompt=', claude: 'https://claude.ai/new?q=' });
export function registerLibraryApp(server, deps) {
  const { resourceMeta, origins = [], proxyBase = '', abs = (u) => u, call = async () => null, prefs = null, markHomeConnectCard = null, recordUse = null, connectIds = [] } = deps || {};
  const host = deps?.host === 'claude' ? 'claude' : 'chatgpt';
  const meta = libraryResourceMeta(resourceMeta, origins, host);
  const description = meta['openai/widgetDescription'];
  server.registerResource('hermoso-library-app', LIBRARY_APP_URI, { description, mimeType: LIBRARY_APP_MIME, _meta: meta },
    async () => ({ contents: [{ uri: LIBRARY_APP_URI, mimeType: LIBRARY_APP_MIME, text: LIBRARY_APP_HTML, _meta: meta }] }));
  server.registerResource('hermoso-library-app-any-hash', new ResourceTemplate(LIBRARY_ANY_HASH, { list: undefined }),
    { description, mimeType: LIBRARY_APP_MIME, _meta: meta },
    async (uri) => ({ contents: [{ uri: String(uri), mimeType: LIBRARY_APP_MIME, text: LIBRARY_APP_HTML, _meta: meta }] }));

  if (deps?.renderCard) {
    const { uri, mime, html } = deps.renderCard, rmeta = libraryResourceMeta((d, o) => resourceMeta('The ad, image or video being made in this chat: its progress, then the finished result, which plays here.', o), origins, host);
    delete rmeta['openai/ui'];
    rmeta.ui = { ...rmeta.ui, prefersBorder: false }; rmeta['openai/widgetPrefersBorder'] = false; if (rmeta.ui?.csp) rmeta.ui = { ...rmeta.ui, csp: { ...rmeta.ui.csp, connectDomains: ['https://assets.hermoso.ai'] } };
    const read = async (u) => { try { deps.renderCard.loaded?.(); } catch {} return { contents: [{ uri: String(u || uri), mimeType: mime, text: html, _meta: rmeta }] }; };
    server.registerResource('hermoso-render-card', uri, { description: rmeta['openai/widgetDescription'], mimeType: mime, _meta: rmeta }, read);
    server.registerResource('hermoso-render-card-any-hash', new ResourceTemplate('ui://hermoso/render-{hash}.html', { list: undefined }), { mimeType: mime, _meta: rmeta }, read);
  }

  try {
    const low = server.server;
    if (low && typeof low.registerCapabilities === 'function') low.registerCapabilities({ experimental: { 'openai/settings': { ...EXT_SETTINGS_CAPABILITY } }, extensions: { 'openai/settings': { ...EXT_SETTINGS_CAPABILITY } } });
  } catch {}

  const payloadOpts = { origins, proxyBase, abs, newChat: NEW_CHAT[host] };
  const picture = (u) => { try { return origins.includes(new URL(u).origin) ? u : (proxyBase ? proxyBase + encodeURIComponent(u) : ''); } catch { return ''; } };
  const defs = libraryToolDefs();
  const withProfile = (sections) => (sections.includes('brands') && !sections.includes('brand') ? [...sections, 'brand'] : sections);
  const withAccount = (sections) => (host === 'claude' && sections.includes('brands') ? [...withProfile(sections), 'account'] : withProfile(sections));
  const answer = async (args, extra, sections, view, more = {}) => {
    const reads = await readSections(withAccount(sections), call, extra, { prefs, host });
    const payload = { ...libraryPayload(reads, { view, ...payloadOpts }), surface: more.surface || 'panel', ...(more.payload || {}) };
    const cd = reads.connectors && !reads.connectors.error ? reads.connectors.data || {} : null;
    const links = cd ? connectLinksText({ tpl: typeof cd.connectLink === 'string' && cd.connectLink.includes('{provider}') ? cd.connectLink : 'https://app.hermoso.ai/?connect={provider}', offered: [...(Array.isArray(cd.providers) ? cd.providers : []), ...connectIds], connected: (cd.connectors || []).filter((c) => c && c.status !== 'revoked').map((c) => c.provider), info: providerInfo }) : '';
    return { content: [{ type: 'text', text: libraryText(payload, { links }) }], structuredContent: payload };
  };
  const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });
  const handles = {};
  const counted = (name, fn) => (typeof recordUse !== 'function' || name === EXT_DATA_TOOL || name === EXT_MENTIONS_TOOL ? fn : async (args, extra) => {
    try { const r = await fn(args, extra); recordUse(name, !r?.isError); return r; } catch (err) { recordUse(name, false); throw err; }
  });
  const noHome = chatgptNoHome({ host });
  const defOf = (name) => ((noHome && name === EXT_HOME_TOOL) || (noHome === 'all' && defs[name]?._meta?.['openai/ui']) ? { ...defs[name], _meta: appMeta() } : host === 'claude' && name === EXT_RESULTS_TOOL ? { ...defs[name], title: 'Show the result', description: CLAUDE_RESULTS_DESC } : defs[name]);
  const only = Array.isArray(deps.only) && deps.only.length ? deps.only : null;
  const reg = (name, fn) => { if (!only || only.includes(name)) handles[name] = server.registerTool(name, defOf(name), counted(name, fn)); };

  reg(EXT_HOME_TOOL, async (args, extra) => {
    const out = await answer(args, extra, ['brand', 'brands', 'library', 'jobs', 'prefs', 'connectors'], 'home');
    if (out?.structuredContent?.connectCard && typeof markHomeConnectCard === 'function') { try { Promise.resolve(markHomeConnectCard()).catch(() => {}); } catch {} }
    return out;
  });
  reg(EXT_ENTRY_TOOL, async (args, extra) => answer(args, extra, ['library', 'jobs', 'brands', 'calendar'], PANEL_VIEWS.includes(args?.view) ? args.view : 'library'));
  reg(EXT_BRIEF_TOOL, async (args, extra) => answer(args, extra, ['brand', 'brands', 'library', 'creators', 'products', 'prefs'], 'create', { surface: 'card', payload: { brief: { format: args?.format === 'video' ? 'video' : args?.format === 'image' ? 'image' : '', product: clip(args?.product, 600) } } }));
  reg(EXT_SETUP_TOOL, async (args, extra) => answer(args, extra, ['brand', 'brands', 'connectors'], 'setup', { surface: 'card', payload: { step: args?.step === 'connections' ? 'connections' : 'brand' } }));

  reg(EXT_DATA_TOOL, async (args, extra) => {
    const asked = Array.isArray(args?.sections) ? [...new Set(args.sections)].filter((s) => EXT_SECTIONS.includes(s)) : [];
    const jobIds = (Array.isArray(args?.jobIds) ? args.jobIds : []).map(String).slice(0, 12);
    const f = Date.parse(String(args?.from || '')), t = Date.parse(String(args?.to || ''));
    const range = Number.isFinite(f) && Number.isFinite(t) && t >= f && t - f <= 50 * 864e5 ? { from: new Date(f).toISOString(), to: new Date(t).toISOString() } : null;
    const reads = await readSections(withAccount(asked), call, extra, { prefs, host, range, days: args?.days });
    if (jobIds.length) reads.results = await readResults(jobIds, [], call, extra);
    if (args?.postId) reads.post = await callRead(call, 'list_scheduled', { id: String(args.postId) }, extra);
    const v = EXT_VIEWS.includes(args?.view) ? args.view : 'library';
    const payload = libraryPayload(reads, { view: v, ...payloadOpts });
    const text = libraryText(payload);
    if (payload.cal) { const { cal, ...rest } = payload; payload.cal = calCap(cal, { grid: args?.grid === true, max: Math.max(10_000, CAL_REPLY_MAX - text.length - chars({ ...rest, cal: 0 })) }); }
    return { content: [{ type: 'text', text }], structuredContent: payload };
  });

  reg(EXT_CONCEPTS_TOOL, async (args, extra) => {
    const product = clip(args?.product, 600);
    let concepts = normalizeConcepts(args?.concepts);
    let note = '';
    if (!concepts.length && !product) return fail('Pass `product` (what the ad is for), or the `concepts` you already have.');
    const readsP = readSections(['prefs', 'brands'], call, extra, { prefs });
    readsP.catch(() => {});
    if (!concepts.length) {
      const n = Math.max(2, Math.min(8, Math.round(+args?.count || 4)));
      const r = await callRead(call, 'plan_variations', { product, count: n, ...(args?.language ? { language: String(args.language) } : {}) }, extra);
      if (r.error) note = neutralNote(r.error);
      else { concepts = normalizeConcepts(r.data?.variants || r.data?.angles || []); if (!concepts.length) note = 'No concepts came back. Try again with a little more about the product.'; }
    }
    const reads = await readsP;
    const base = libraryPayload(reads, { view: 'concepts', ...payloadOpts });
    const safeUrl = (u) => (/^https:\/\//.test(String(u || '')) ? String(u).slice(0, 600) : '');
    const payload = {
      ...base, surface: 'card', product, concepts,
      format: args?.format === 'video' ? 'video' : args?.format === 'image' ? 'image' : '',
      aspectRatio: args?.aspectRatio || '', durationSeconds: Number.isFinite(+args?.durationSeconds) ? Math.round(+args.durationSeconds) : 0,
      productImage: safeUrl(args?.productImage), creator: clip(args?.creator, 120), reference: safeUrl(args?.reference),
      ...(note ? { note } : {}),
    };
    return { content: [{ type: 'text', text: conceptsText(payload) }], structuredContent: payload };
  });

  reg(EXT_RESULTS_TOOL, async (args, extra) => {
    const jobIds = [...new Set((Array.isArray(args?.jobIds) ? args.jobIds : []).map(String).filter(Boolean))].slice(0, 12);
    const urls = [...new Set((Array.isArray(args?.urls) ? args.urls : []).map(String).filter((u) => /^https?:\/\/|^\/generated\//.test(u)))].slice(0, 12);
    if (!jobIds.length && !urls.length) return fail('Pass `jobIds` (from the renders) or `urls` (finished media) to show.');
    const reads = await readSections(['prefs'], call, extra, { prefs });
    reads.results = await readResults(jobIds, urls, call, extra);
    const payload = { ...libraryPayload(reads, { view: 'results', ...payloadOpts }), surface: 'card', title: clip(args?.title, 80) };
    const done = payload.results.filter((r) => r.status === 'done').length;
    const live = payload.results.filter((r) => r.status === 'queued' || r.status === 'running').length;
    const said = payload.results.filter((r) => r.notices?.length).map((r) => noticesText(r.notices, `The app shows the user this note about ${r.id ? `job ${r.id}` : 'one of them'}`));
    return { content: [{ type: 'text', text: `Showing ${payload.results.length} ad${payload.results.length === 1 ? '' : 's'} as a gallery: ${done} ready, ${live} still rendering (they update in place). The user can add one to the chat or ask to post or schedule it. Nothing new was rendered.${said.length ? ` ${said.join(' ')}` : ''}` }], structuredContent: payload };
  });

  const settingsState = async (extra) => {
    const [brandsR, settingsR, connR] = await Promise.all([callRead(call, 'list_brands', {}, extra), callRead(call, 'get_settings', {}, extra), callRead(call, 'list_connectors', {}, extra)]);
    if (settingsR.error) throw new Error(neutralNote(settingsR.error));
    const pr = await readPrefs(prefs).catch(() => ({}));
    const brands = brandsR.error ? [] : (brandsR.data?.brands || []).filter((b) => b && b.id != null);
    const conns = connR.error ? [] : libraryPayload({ connectors: connR }, payloadOpts).connections || [];
    return { model: settingsModel({ brands, language: settingsR.data?.language || 'English', prefs: pr, connectors: conns }), prefs: pr };
  };
  reg(EXT_SETTINGS_READ_TOOL, async (args, extra) => {
    try {
      const { model } = await settingsState(extra);
      const { brandIdOf, ...sc } = model;
      return { content: [{ type: 'text', text: `Hermoso settings: ${Object.entries(sc.values).map(([k, v]) => `${k} ${v}`).join(', ')}.` }], structuredContent: sc };
    } catch (e) { return fail(`Could not read the settings: ${String(e?.message || e)}`); }
  });
  reg(EXT_SETTINGS_UPDATE_TOOL, async (args, extra) => {
    const set = args?.set && typeof args.set === 'object' ? args.set : {};
    if (!Object.keys(set).length) return fail('Pass at least one setting in `set`.');
    const errs = [];
    try {
      let st = await settingsState(extra);
      if ('brand' in set) {
        const id = st.model.brandIdOf(String(set.brand));
        if (!id) errs.push(`No profile called "${set.brand}".`);
        else { const r = await callRead(call, 'use_brand', { brand: id }, extra); if (r.error) errs.push(neutralNote(r.error)); else st = await settingsState(extra); }
      }
      if ('language' in set) {
        const lang = String(set.language || '').trim();
        if (!lang) errs.push('language cannot be empty.');
        else { const r = await callRead(call, 'update_settings', { language: lang }, extra); if (r.error) errs.push(neutralNote(r.error)); }
      }
      const next = { ...st.prefs }; let touched = false;
      for (const [k, v] of Object.entries(set)) {
        if (k === 'brand' || k === 'language') continue;
        if (k === 'captions' || k === 'endCard') { next[k] = v === true || v === 'true'; touched = true; continue; }
        const m = /^channel_([a-z_]+)$/.exec(k);
        if (m && ALL_CHANNELS.includes(m[1])) { const cur = new Set(Array.isArray(next.channels) ? next.channels : []); if (v === true || v === 'true') cur.add(m[1]); else cur.delete(m[1]); next.channels = [...cur].filter((c) => ALL_CHANNELS.includes(c)); touched = true; continue; }
        errs.push(`Unknown setting "${k}".`);
      }
      if (touched) {
        if (!prefs || typeof prefs.write !== 'function') errs.push('These defaults cannot be saved on this connection.');
        else { try { await prefs.write({ ...next, updatedAt: Date.now() }); } catch (e) { errs.push(`Could not save: ${neutralNote(e?.message || e)}`); } }
      }
      const after = await settingsState(extra);
      if (errs.length) return fail(`Some settings were not changed: ${errs.join(' ')}`);
      return { content: [{ type: 'text', text: `Settings saved: ${Object.keys(set).join(', ')}.` }], structuredContent: { values: after.model.values } };
    } catch (e) { return fail(`Could not change the settings: ${String(e?.message || e)}`); }
  });

  let poolCache = null;
  const mentionPoolRead = async (extra) => {
    if (poolCache && poolCache.exp > Date.now()) return poolCache.v;
    const [brands, creators, library, swipe, cal] = await Promise.all([
      callRead(call, 'list_brands', {}, extra), callRead(call, 'list_creators', { limit: 24 }, extra), callRead(call, 'list_library', { kind: 'all', limit: 40 }, extra),
      callRead(call, 'list_swipefile', { limit: 60 }, extra), callRead(call, 'list_scheduled', { upcoming: 25, fired: 0 }, extra),
    ]);
    const firstErr = [brands, creators, library, swipe, cal].find((r) => r.error);
    if ([brands, creators, library, swipe, cal].every((r) => r.error)) throw new Error(neutralNote(firstErr.error));
    const v = mentionCandidates({ brands: brands.data?.brands, creators: creators.data?.creators, assets: library.data?.assets, ads: swipe.data?.ads, posts: cal.data?.scheduled }, { abs });
    poolCache = { v, exp: Date.now() + 30_000 };
    return v;
  };
  reg(EXT_MENTIONS_TOOL, async (args, extra) => {
    try {
      const items = mentionItems(await mentionPoolRead(extra), args?.query).map((it) => (it.icons ? { ...it, icons: it.icons.map((i) => ({ src: picture(i.src) })).filter((i) => i.src) } : it));
      return { content: [{ type: 'text', text: `${items.length} match${items.length === 1 ? '' : 'es'}.` }], structuredContent: { items } };
    } catch (e) { return fail(`Could not search: ${String(e?.message || e)}`); }
  });
  server.registerResource('hermoso-mentions', new ResourceTemplate(MENTION_URI_TEMPLATE, { list: undefined }),
    { description: 'A Hermoso item the user @-mentioned: a profile, saved creator, Library asset, swipefile ad or scheduled post.', mimeType: 'text/plain' },
    async (uri, vars, extra) => {
      const kind = String(vars?.kind || ''); const id = decodeURIComponent(String(vars?.id || ''));
      poolCache = null;
      let text = `No Hermoso ${kind} with id ${id} on this account.`;
      try { const hit = (await mentionPoolRead(extra)).find((c) => c.kind === kind && c.id === id); if (hit) text = hit.text; } catch (e) { text = `Could not read it: ${String(e?.message || e)}`; }
      return { contents: [{ uri: String(uri), mimeType: 'text/plain', text }] };
    });

  reg(EXT_CALENDAR_TOOL, async (args, extra) => {
    const r = calendarReadRange(args);
    const reads = await readSections(['calendar', 'brands', 'connectors'], call, extra, { prefs, host, range: { from: r.from, to: r.to } });
    const ch = /^[a-z_]{1,30}$/.test(String(args?.channel || '')) ? String(args.channel) : '';
    const payload = { ...libraryPayload(reads, { view: 'calendar', ...payloadOpts }), surface: 'dash', calInit: { mode: r.mode, date: args?.date ? r.date : '', channel: ch } };
    const text = calendarText({ ...payload, locale: extra?._meta?.['openai/locale'] }), { cal, brands, connections, connectionsUrl, channels, adPlatforms, ...rest } = payload;
    return { content: [{ type: 'text', text }], structuredContent: { ...rest, ...(cal ? { cal: calFirst(cal, args?.date ? r.date : calDayOf(cal.tz).key(Date.now()), Math.max(6000, CAL_OPEN_MAX - text.length - chars({ ...rest, cal: 0 }))) } : {}) } };
  });
  reg(EXT_ADS_TOOL, async (args, extra) => {
    const reads = await readSections(['brands', 'connectors'], call, extra, { prefs, host });
    const payload = { ...libraryPayload(reads, { view: 'ads', ...payloadOpts }), surface: 'dash', adsInit: { days: adsDays(args?.days) } };
    return { content: [{ type: 'text', text: adsText(payload) }], structuredContent: payload };
  });
  reg(EXT_RETRY_TOOL, async (args, extra) => {
    const r = await call(EXT_DELEGATES[EXT_RETRY_TOOL], { id: String(args?.id || '') }, extra);
    return r || fail('Posting again is not available on this connection.');
  });

  reg(EXT_RESCHEDULE_TOOL, async (args, extra) => {
    const t = Date.parse(String(args?.at || ''));
    if (!Number.isFinite(t)) return fail('`at` must be an ISO time, like 2026-10-09T09:00:00Z.');
    if (t < Date.now() + 30_000) return fail('Pick a time in the future.');
    const r = await call(EXT_DELEGATES[EXT_RESCHEDULE_TOOL], { id: String(args.id), at: new Date(t).toISOString() }, extra);
    return r || fail('Moving posts is not available on this connection.');
  });
  reg(EXT_CANCEL_TOOL, async (args, extra) => {
    const r = await call(EXT_DELEGATES[EXT_CANCEL_TOOL], { id: String(args?.id || '') }, extra);
    return r || fail('Cancelling posts is not available on this connection.');
  });
  reg(EXT_DRAFT_TOOL, async (args, extra) => {
    const domain = String(args?.domain || '').trim(); const description = String(args?.description || '').trim();
    if (!domain && !description) return fail('Pass a website (`domain`) or a `description`.');
    const cur = args?.replace === true ? (await call('get_brand', {}, extra).catch(() => null))?.structuredContent : null;
    const was = cur?.brand?.name || cur?.name || '';
    const r = await call(EXT_DELEGATES[EXT_DRAFT_TOOL], { ...(domain ? { domain } : { description }), ...(args?.replace === true ? { save: true, ...(was ? { replace: was } : {}) } : {}) }, extra);
    if (!r) return fail('Drafting a profile is not available on this connection.');
    if (r.isError) return { ...r, content: [{ type: 'text', text: neutralNote(textOfResult(r)) }] };
    const p = r.structuredContent || {};
    const saved = /Saved as the workspace brand/i.test(textOfResult(r));
    return { content: [{ type: 'text', text: textOfResult(r) }], structuredContent: { saved, brand: { name: p.name || '', domain: p.domain || '', category: p.category || '', summary: clip(p.summary, 240), logo: p.logo ? picture(abs(p.logo)) : '' } } };
  });

  reg(EXT_RENDER_TOOL, async (args, extra) => {
    const c = args?.concept && typeof args.concept === 'object' ? args.concept : {};
    const format = args?.format === 'video' ? 'video' : 'image';
    const product = clip(args?.product, 600);
    if (!c.title && !c.headline && !c.visual) return fail('Pass the `concept` the user picked.');
    const reference = /^https:\/\//.test(String(args?.reference || '')) ? String(args.reference) : '';
    const watchable = /\.(mp4|webm|mov|m4v)([?#]|$)|facebook\.com\/ads\/library|linkedin\.com\/ad-library|adstransparency\.google|tiktok\.com\/|instagram\.com\/(reel|p)\/|youtube\.com\/|youtu\.be\/|(^|\/\/)(www\.)?(x|twitter)\.com\//i.test(reference);
    const brief = [product || 'my brand', 'Make exactly this concept, which the user picked:',
      c.title && `Angle: ${clip(c.title, 120)}`, c.hook && `Hook: ${clip(c.hook, 80)}`, c.headline && `Headline: ${clip(c.headline, 200)}`,
      c.line && `Supporting line: ${clip(c.line, 300)}`, c.visual && `What it shows: ${clip(c.visual, 600)}`,
      reference && !watchable && `Reference the user picked: ${reference}`].filter(Boolean).join('\n');
    const len = Number.isFinite(+args?.durationSeconds) && +args.durationSeconds > 0 ? Math.round(+args.durationSeconds) : 0;
    const [planTool, renderTool, imageTool] = EXT_DELEGATES[EXT_RENDER_TOOL];
    const plan = await call(planTool, { product: brief, format, ...(format === 'video' && len ? { durationSeconds: len } : {}), ...(c.hookId ? { hook: String(c.hookId) } : {}), ...(watchable ? { reference } : {}) }, extra);
    if (!plan) return fail('Rendering is not available on this connection.');
    if (plan.isError) return fail(friendly(textOfResult(plan)));
    const creative = plan.structuredContent || {};
    const productImage = /^https:\/\//.test(String(args?.productImage || '')) ? String(args.productImage) : '';
    let r;
    if (format === 'video') {
      if (!creative.video_storyboard) return fail('The concept came back without a video script, so nothing was rendered. Try again, or ask in the chat.');
      const cr = productImage && creative.brand && typeof creative.brand === 'object' && creative.brand.name ? { ...creative, brand: { ...creative.brand, product: productImage, productImages: [productImage] } } : creative;
      r = await call(renderTool, { creative: cr, aspectRatio: args.aspectRatio, ...(len ? { durationSeconds: len } : {}), ...(args?.creator ? { creator: String(args.creator) } : {}), captions: args?.captions === true, endCard: args?.endCard === true }, extra, { noWait: true });
    } else {
      const prompt = creative.image_concept?.prompt;
      if (!prompt) return fail('The concept came back without an image to make, so nothing was rendered. Try again, or ask in the chat.');
      r = await call(imageTool, { prompt: String(prompt), aspectRatio: args.aspectRatio, ...(productImage ? { refImages: [productImage] } : {}) }, extra, { noWait: true });
    }
    if (!r) return fail('Rendering is not available on this connection.');
    if (r.isError) return fail(friendly(textOfResult(r)));
    const sc = r.structuredContent || {};
    if (sc.needsProductPhoto) return fail('Nothing was rendered: Hermoso has no photo of this product yet, so the packaging would be made up. Add a product photo in Hermoso, or ask in the chat to go ahead without one.');
    const jobId = String(sc.jobId || '');
    const url = sc.url || sc.image || '';
    if (!jobId && !url) return fail(friendly(textOfResult(r)) || 'The render did not start. Try again, or ask in the chat.');
    const notices = renderNotices(sc);
    return { content: [{ type: 'text', text: `Rendering the picked concept (${format}, ${args.aspectRatio}${format === 'video' && len ? `, ${len}s` : ''})${jobId ? ` as job ${jobId}` : ''}. It shows in the app when it is done.${notices.length ? ` ${noticesText(notices)}` : ''}` }], structuredContent: { jobId, format, status: url ? 'done' : 'queued', ...(url ? { url: abs(String(url)) } : {}), ...(notices.length ? { notices } : {}) } };
  });

  const schedAs = (as, channels) => {
    const out = {}, accounts = {};
    for (const [ch, v] of Object.entries(as && typeof as === 'object' ? as : {})) if (channels.includes(ch) && v) { if (ch === 'linkedin') out.linkedinOrganizationId = String(v); else if (ch === 'facebook') out.pageId = String(v); else accounts[ch] = [String(v)]; }
    return { ...out, ...(Object.keys(accounts).length ? { accounts } : {}) };
  };
  reg(EXT_SCHEDULE_TOOL, async (args, extra) => {
    const channels = [...new Set((Array.isArray(args?.channels) ? args.channels : []).filter((c) => ALL_CHANNELS.includes(c)))];
    if (!channels.length) return fail('Pick at least one channel.');
    const t = Date.parse(String(args?.at || ''));
    if (!Number.isFinite(t)) return fail('`at` must be an ISO time, like 2026-10-09T09:00:00Z.');
    if (t < Date.now() + 60_000) return fail('Pick a time in the future.');
    const media = (u) => (/^https:\/\/|^\/generated\//.test(String(u || '')) ? String(u) : '');
    const imageUrl = media(args?.imageUrl), videoUrl = media(args?.videoUrl);
    if (!imageUrl && !videoUrl) return fail('Pass the finished image or video to post.');
    const r = await call(EXT_DELEGATES[EXT_SCHEDULE_TOOL], { channels, at: new Date(t).toISOString(), ...(args?.message ? { message: String(args.message) } : {}), ...schedAs(args?.as, channels), ...(videoUrl ? { videoUrl } : { imageUrl }) }, extra);
    if (!r) return fail('Scheduling is not available on this connection.');
    if (r.isError) return fail(friendly(textOfResult(r)));
    return r;
  });

  reg(EXT_ADS_STATUS_TOOL, async (args, extra) => {
    const P = ADS_PLATFORMS[args?.platform];
    if (!P) return fail('Unknown ad platform.');
    const id = String(args?.campaignId || '').trim();
    if (!id) return fail('Pass the `campaignId`.');
    if (args?.status !== 'active' && args?.status !== 'paused') return fail("`status` is 'active' or 'paused'.");
    if (P.accounts && !args?.accountId) return fail('Pass the `accountId` the campaign is on.');
    const r = await call(P.status.tool, P.status.args({ id: String(args?.accountId || '') }, id, args.status === 'active'), extra);
    if (!r) return fail('Changing campaigns is not available on this connection.');
    if (r.isError) return fail(friendly(textOfResult(r)));
    return r;
  });
  return handles;
}
const friendly = (t) => { const n = neutralNote(t); return n === NEUTRAL_CREDIT_NOTE ? n : String(t ?? '').replace(/^Error:\s*/, '').trim().slice(0, 800); };

export function installEntrypointIcons(mcp, names = [EXT_HOME_TOOL, EXT_ENTRY_TOOL], icon = ENTRY_ICON) {
  try {
    const map = mcp && mcp.server && mcp.server._requestHandlers;
    if (!map || typeof map.get !== 'function') return false;
    const orig = map.get('tools/list');
    if (typeof orig !== 'function' || orig._hermosoIcons) return false;
    const want = new Set(names);
    const wrapped = async (request, extra) => {
      const r = await orig(request, extra);
      for (const t of (r && Array.isArray(r.tools) ? r.tools : [])) if (t && want.has(t.name) && !t.icons) t.icons = [{ ...icon }];
      return r;
    };
    wrapped._hermosoIcons = true;
    map.set('tools/list', wrapped);
    return true;
  } catch { return false; }
}
