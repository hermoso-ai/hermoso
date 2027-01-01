const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
const pick = (o, keys) => { const r = {}; for (const k of keys) if (isObj(o) && !blank(o[k])) r[k] = o[k]; return r; };
const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !keys.includes(k) && !blank(v)));
const cut = (s, n) => { const t = String(s ?? ''); if (t.length <= n) return t; const c = t.slice(0, n), i = c.lastIndexOf(' '); return (i > n * 0.6 ? c.slice(0, i) : c).trimEnd() + '…'; };
const rows = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const cr = (m) => (m && m.credits != null ? m.credits : '?');

function capabilities(text, d) {
  const o = d.options; if (!isObj(o) || !rows(o.image?.models).length || !rows(o.video?.models).length) return null;
  const im = rows(o.image.models), vm = rows(o.video.models), en = rows(o.voice?.engines), lm = rows(o.llm?.models), mu = rows(o.music?.models), sfx = rows(o.sfx?.engines);
  const secs = (m) => { const ds = (m.durations || []).map(Number).filter((x) => m.credits?.[x] != null); if (!ds.length) return isObj(m.credits) ? '' : ` ${cr(m)}`; const pts = [...new Set([ds[0], ds.includes(10) ? 10 : ds[Math.floor(ds.length / 2)], ds[ds.length - 1]])]; return ' ' + pts.map((x) => `${x}s=${m.credits[x]}`).join(' '); };
  const lines = [
    'MODELS AND PRICES, in credits (estimates; a render is charged its actual cost). For the exact price of one job, call its own tool with get_cost:true.',
    `Image, per picture: ${im.map((m) => `${m.id} ${cr(m)}`).join(', ')}. Default: ${im[0].id}.`,
    `Video, shortest, middle and longest clip: ${vm.map((m) => `${m.id}${secs(m)}${m.audio ? '' : ' (silent)'}`).join('; ')}. Default: ${vm[0].id}.`,
    en.length ? `Voice, per 1,000 characters: ${en.map((e) => `${e.id} ${e.creditsPer1k ?? '?'}`).join(', ')}.` : '',
    mu.length ? `Music: ${mu.map((m) => `${m.id} ${m.credits15s != null ? `${m.credits15s} for 15s` : cr(m)}`).join(', ')}.` : '', sfx.length ? `Sound effects: ${sfx.map((e) => e.id).join(', ')}.` : '',
    lm.length ? `Writing: ${lm.map((m) => m.id + (m.paidOnly ? ' (paid plans)' : '')).join(', ')}.` : '',
    d.editCredits != null ? `One image edit: ${d.editCredits}.` : '',
    'Left out here: each model\'s sizes, shapes, other lengths and reference limits. Calling a tool with get_cost:true checks one setting and its price for free.',
  ].filter(Boolean);
  const conn = /\nConnected channels \(usable NOW\):[^\n]*/.exec(text); if (conn) lines.push(conn[0].trim());
  return { text: lines.join('\n'), data: { ...pick(d, ['image', 'video', 'canEdit', 'canAvatar', 'editCredits']), options: {
    image: { models: im.map((m) => ({ ...pick(m, ['id', 'label', 'credits']), ...(m.best ? { best: true } : {}), ...(m.hiRes ? { hiRes: true } : {}), ...(m.refs?.max ? { refs: { max: m.refs.max } } : {}) })) },
    video: { models: vm.map((m) => ({ ...pick(m, ['id', 'label', 'durations', 'credits']), ...(m.best ? { best: true } : {}), ...(m.audio ? { audio: true } : {}), ...(m.refs?.required ? { refs: { required: true } } : {}) })) },
    ...(en.length ? { voice: { engines: en.map((e) => ({ ...pick(e, ['id', 'label', 'creditsPer1k']), voices: (e.voices || []).slice(0, 4) })) } } : {}),
    ...(mu.length ? { music: { models: mu.map((m) => pick(m, ['id', 'label', 'credits', 'credits15s'])) } } : {}), ...(sfx.length ? { sfx: { engines: sfx.map((e) => pick(e, ['id', 'label', 'credits'])) } } : {}),
    ...(lm.length ? { llm: { models: lm.map((m) => ({ ...pick(m, ['id', 'label', 'credits']), ...(m.paidOnly ? { paidOnly: true } : {}) })) } } : {}) } } };
}
function postPerformance(text, d) {
  if (!Array.isArray(d.groups)) return null;
  const good = rows(d.groups).filter((g) => !g.suppressed), thin = d.groups.length - good.length, small = (p) => (isObj(p) ? { ...pick(p, ['id', 'url', 'subject', 'recipe', 'media', 'score', 'reach', 'engagement', 'rate']), ...(p.caption ? { caption: cut(p.caption, 90) } : {}) } : undefined);
  let gone = 0; const t = String(text).split('\n').filter((l) => { const thinLine = /^• .*(only \d+ measured post|need \d+ before this is a finding)/.test(l); if (thinLine) gone++; return !thinLine; }).join('\n').replace(/\n{3,}/g, '\n\n');
  const note = gone || thin ? `Left out here: ${Math.max(gone, thin)} groups with too few measured posts to compare, and the weekly numbers behind OVER TIME. Ask about one channel with channel, or another grouping with axis (subject, recipe, media, hour).` : '';
  return { text: [t, note].filter(Boolean).join('\n\n'), data: { ...without(d, ['groups', 'trend', 'leaderboard', 'health', 'daily', 'archive', 'policyNote', 'excludedPolicy', 'followers', 'stories']), groups: good.slice(0, 12).map((g) => without(g, ['rows', 'absentWhy', 'suppressed'])), groupsTooSmallToCompare: thin,
    leaderboard: rows(d.leaderboard).map((l) => ({ ...pick(l, ['channel', 'rankedBy', 'measured']), best: rows(l.best).slice(0, 1).map(small), worst: rows(l.worst).slice(0, 1).map(small) })) } };
}
const ONLY_THESE = /\. These are the ONLY ones usable here; any other [^.]{1,60} on this connection is not shared and must never be named or offered\./g;
const permissionsOutOfDate = (c) => c.permissionsOutOfDate === true || (isObj(c.scopeDrift) && c.scopeDrift.status === 'missing');
function connectors(text, d) {
  if (!Array.isArray(d.connectors)) return null;
  text = text.replace(/^(\s*• \S+ — )(?:[a-z ]+ shared with this profile: )?(.*?)\s*\(active\)/gm, '$1$2');
  const many = (text.match(ONLY_THESE) || []).length, words = many ? `${text.replace(ONLY_THESE, '')}\nWhere accounts are named above, only those are shared with this brand: never name or offer another one on that connection.` : text;
  return { text: `${words}\nLeft out here: the settings behind each connection. list_connector_accounts with a provider returns one connection's accounts.`, data: { ...pick(d, ['brand', 'connectLink', 'summary', 'workspace']), connectors: rows(d.connectors).map((c) => {
    const label = String(c.agentLabel || c.label || ''), shown = label.replace(ONLY_THESE, ''), names = rows(c.sharedAccounts).slice(0, 10).map((a) => a.name || a.label || a.id).filter(Boolean);
    return { ...pick(c, ['provider', 'status', 'error', 'reason', 'note', 'connectUrl']), ...(c.connected === false ? { connected: false } : {}), ...(c.needsReconnect ? { needsReconnect: true } : {}), ...(permissionsOutOfDate(c) ? { permissionsOutOfDate: true, ...(Array.isArray(c.scopeDrift?.missing) && c.scopeDrift.missing.length ? { missingPermissions: c.scopeDrift.missing.slice(0, 20) } : {}) } : {}), ...(shown ? { agentLabel: cut(shown, 200) } : {}), ...(names.length ? { accounts: names } : {}) };
  }) } };
}
export function pageEnd(list, from, n) {
  const last = new Map(); list.forEach((r, i) => { if (r?.id) last.set(r.id, i); });
  let end = Math.min(list.length, from + Math.max(0, n));
  for (let i = from; i < end; i++) end = Math.max(end, (last.get(list[i]?.id) ?? i) + 1);
  return end;
}
export function firedPage(history, { fired = 15, after = '', channel = '', sort = '' } = {}) {
  const ch = String(channel || '').trim().toLowerCase(), on = (c) => String(c || '').toLowerCase() === ch;
  const of = (history || []).filter((r) => (!ch || (r?.channels || []).some(on) || (r?.results || []).some((x) => on(x?.channel))) && !r?.needsNewTime);
  const list = /-desc$/.test(String(sort || '')) ? of : of.reverse(), aft = String(after || '').trim();
  if (/^[qd]:/.test(aft)) return { list, rows: [] };
  const id = aft.replace(/^f:/, ''), start = id ? list.findLastIndex((r) => r?.id === id) + 1 : 0, n = Math.min(200, Math.max(0, Math.floor(Number(fired)) || 0));
  return { list, rows: list.slice(start, pageEnd(list, start, n)) };
}
export function pageSentence(tool, parts) {
  const on = parts.filter((p) => p.total > 0); if (!on.some((p) => p.shown < p.total)) return '';
  const next = on.filter((p) => p.left > 0 && p.after);
  return ` Listed here: ${on.map((p) => `${p.shown} of ${p.total} ${p.word}${p.left > 0 ? ` (${p.left} ${p.leftWord})` : ''}`).join(', ')}.${next.length ? ` Next page: ${tool} with the same arguments plus ${next.map((p) => `after:"${p.after}" for ${p.leftWord} ${p.word}`).join(', or ')}.` : ''}`;
}
export const PAGE_MAX = 17_000;
export const PAGE_MAX_WHOLE = 45_000;
export const SCHED_STEPS = Object.freeze([{ words: 90, message: 160, links: true, extras: true }, { words: 60, message: 60, extras: true }, { words: 40, message: 40 }, { words: 24, message: 24 }]);
const DAY_FMT = new Map();
export function localWhen(at, tz = 'UTC') {
  const t = at == null || at === '' ? NaN : new Date(at).getTime(); if (!Number.isFinite(t)) return null;
  let f = DAY_FMT.get(tz); if (!f) { const o = { weekday: 'short', year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }; try { f = new Intl.DateTimeFormat('en-US', { ...o, timeZone: tz }); } catch { f = new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }); } DAY_FMT.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value])), m = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(p.month) / 3 + 1;
  return { day: `${p.year}-${String(m).padStart(2, '0')}-${p.day}`, name: `${p.weekday} ${p.month} ${Number(p.day)}`, time: `${p.hour}:${p.minute}` };
}
export function perDay(lists, tz) {
  const out = {}; for (const [k, list] of Object.entries(lists)) for (const r of list || []) { const w = localWhen(r?.at, tz); if (w) { const d = (out[w.day] = out[w.day] || {}); d[k] = (d[k] || 0) + 1; } }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}
export function perDaySentence(days, tz) {
  let e = Object.entries(days), by = 'Per day'; if (!e.length) return '';
  if (e.length > 31) { const m = {}; for (const [d, c] of e) { const o = (m[d.slice(0, 7)] = m[d.slice(0, 7)] || {}); for (const [k, n] of Object.entries(c)) o[k] = (o[k] || 0) + n; } e = Object.entries(m); by = 'Per month'; }
  const name = (d) => (d.length > 7 ? localWhen(`${d}T12:00:00Z`, 'UTC').name : d);
  return ` ${by} (${tz}): ${e.slice(0, 40).map(([d, c]) => `${name(d)}: ${Object.entries(c).map(([k, n]) => `${n} ${k}`).join(' + ')}`).join('; ')}${e.length > 40 ? `; and ${e.length - 40} more` : ''}.`;
}
const shorten = (v, n) => (typeof v === 'string' ? (/^https?:/.test(v) ? v : cut(v, n)) : Array.isArray(v) ? v.map((x) => shorten(x, n)) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'id' || k === 'draftId' ? x : shorten(x, n)])) : v);
export function schedDataRow(r, step) {
  if (step.links) return r;
  const { mediaUrl, messageChars, labels, externalId, media, message, ...core } = r;
  return { ...shorten(core, 80), message: cut(message, step.message), ...(step.extras ? { ...(labels ? { labels } : {}), ...(externalId ? { externalId } : {}), ...(media ? { media } : {}) } : {}) };
}
export function wholePost(list) {
  const set = (v) => v != null && v !== '' && v !== false && !(Array.isArray(v) && !v.length) && !(isObj(v) && !Object.keys(v).length);
  return list.map((r) => `\n${Object.entries(r).filter(([, v]) => set(v)).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n')}`).join('\n');
}
const STATE = { pending_approval: 'waiting for approval', running: 'posting now', cancelled: 'cancelled' };
export function schedLine(g, step, tz) {
  const r = g[0], w = localWhen(r.at, tz), res = g.flatMap((x) => (Array.isArray(x.results) ? x.results.filter(isObj) : [])), chs = [...new Set(g.flatMap((x) => [...(Array.isArray(x.channels) ? x.channels : []), ...res.map((y) => y.channel)]).filter(Boolean))];
  const where = chs.map((c) => { const a = isObj(r.accounts) ? r.accounts[c] : null, who = Array.isArray(a) ? a.map((x) => cut(x, 30)).join(' + ') : a === 'all' ? 'all accounts' : typeof a === 'string' ? cut(a, 30) : '', o = res.find((x) => x.channel === c);
    return `${c}${who ? ` ${who}` : ''}${o ? (o.ok ? `: posted${step.links && o.url ? ` ${o.url}` : ''}` : o.held === true ? ': held, queued as its own post' : ': failed') : ''}`; }).join(', ') || 'no channel';
  const held = r.planHold || r.postingHeld || (Array.isArray(r.waitingForReconnect) && r.waitingForReconnect.length), state = held ? 'on hold' : STATE[r.status] || (r.status === 'error' && !res.length ? 'failed' : r.youtubeDay ? 'YouTube may go out late' : '');
  const title = r.xArticle?.title, msg = String(r.message || '').replace(/\s+/g, ' ').trim(), words = title ? `X Article "${cut(title, step.words)}"` : msg ? `"${cut(msg, step.words)}"` : '';
  return `• ${[w ? w.time : 'no time', state, where, words].filter(Boolean).join(' · ')} (${r.id})`;
}
export function schedBlock(title, list, step, tz) {
  if (!list.length) return ''; const by = new Map(); for (const r of list) { const k = r.id || r; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  let day = '', out = `\n${title}:`; for (const g of by.values()) { const w = localWhen(g[0].at, tz); if (w && w.day !== day) { day = w.day; out += `\n${w.name}`; } out += `\n${schedLine(g, step, tz)}`; }
  return out;
}
export function fitPage(make, want, have, { limit, steps = SCHED_STEPS } = {}) {
  let out, step; for (step of steps) { out = make(want, step); if (replySize(out).all <= limit) return out; }
  const n = { ...want };
  for (let over = replySize(out).all - limit; over > 0; over = replySize(out).all - limit) {
    const h = have(out), [k, floor] = [['d', 3], ['f', 5], ['q', 5], ['f', 1], ['d', 0], ['q', 1]].find(([x, min]) => Math.min(n[x], h[x]) > min) || []; if (!k) break;
    n[k] = Math.max(floor, Math.min(n[k], h[k]) - Math.max(1, Math.floor(over / 450))); out = make(n, step);
  }
  return out;
}
function scheduled(text, d) {
  if (!Array.isArray(d.scheduled) || d.listed || d.scheduled.length + rows(d.history).length < 4) return null;
  const s = SCHED_STEPS[1], row = (r) => schedDataRow({ ...r, ...(Array.isArray(r.results) ? { results: rows(r.results).map((x) => (x.ok ? pick(x, ['channel', 'ok', 'url']) : { channel: x.channel, ok: false, ...without(x, ['ok', 'id', 'channel']) })) } : {}) }, s);
  return { text: `${text}\nLeft out here: what each channel accepts (schedule_post checks a post against its channels before it is queued). A long post is cut in this list; list_scheduled with its id returns it whole.`, data: { ...without(d, ['metaFields', 'why', 'carousel', 'unsupported', 'limits', 'textMax', 'photoFormats', 'capabilities', 'idFields', 'optionalFields', 'multiAccount', 'mediaRequired', 'visibilities', 'scheduled', 'history', 'drafts', 'channelOrder', 'labels']),
    scheduled: rows(d.scheduled).map(row), ...(rows(d.drafts).length ? { drafts: rows(d.drafts).map(row) } : {}), history: rows(d.history).map(row) } };
}
function published(text, d) {
  if (!Array.isArray(d.posts)) return null; const ps = rows(d.posts);
  return { text: `${text}\nLeft out here: each post's media files, and the end of a caption that stops in "…". Ask for one channel, or a smaller limit (10 or fewer), to get them whole.`, data: { ...without(d, ['posts', 'windows']), posts: ps.map((p) => ({ ...pick(p, ['id', 'channel', 'url', 'publishedAt']), ...(p.caption ? { caption: cut(p.caption, 80) } : {}), ...(p.engagement?.present ? { engagement: without(p.engagement, ['present']) } : {}) })) } };
}
function inbox(text, d) {
  if (!Array.isArray(d.items)) return null;
  return { text: `${text}\nLeft out here: the earlier messages of each conversation, and the end of a message that stops in "…". list_inbox with conversationId, or a smaller limit (5 or fewer), returns them whole.`, data: { ...without(d, ['items']), items: rows(d.items).map((i) => ({ ...pick(i, ['id', 'source', 'author', 'at', 'conversation', 'answered', 'postId', 'rating']), ...(i.canReply === false ? { canReply: false } : {}), ...(i.text ? { text: cut(i.text, 200) } : {}), ...(isObj(i.account) ? { account: i.account.label || i.account.id } : i.account ? { account: i.account } : {}) })) } };
}
function campaigns(text, d) {
  if (!Array.isArray(d.rows) || !isObj(d.analysis)) return null;
  const live = rows(d.rows).filter((r) => Number(r.spend) > 0 || Number(r.impressions) > 0 || Number(r.clicks) > 0), still = d.rows.length - live.length, keep = live.sort((a, b) => (Number(b.spend) || 0) - (Number(a.spend) || 0)).slice(0, 25);
  const note = `Left out here: ${[still ? `${still} campaign${still === 1 ? '' : 's'} with no delivery in these days` : '', live.length > keep.length ? `${live.length - keep.length} with the smallest spend` : '', 'how each platform counts'].filter(Boolean).join(', ')}. Ask about one platform to get every row of it.`;
  return { text: `${text}\n${note}`, data: { ...pick(d, ['window', 'level', 'unreadable']), ...(() => { const n = (Array.isArray(d.notes) ? d.notes : []).filter((x) => typeof x === 'string').map((x) => cut(x, 200)); return n.length ? { notes: n } : {}; })(), ...(d.analysis.summary ? { summary: cut(d.analysis.summary, 900) } : {}), rows: keep.map((r) => pick(r, ['ref', 'platform', 'id', 'name', 'accountId', 'accountName', 'status', 'currency', 'spend', 'impressions', 'clicks', 'conversions', 'conversionValue', 'ctr', 'cpc', 'cpa', 'roas', 'frequency'])), rowsWithoutDelivery: still } };
}
function brand(text, d) {
  if (!isObj(d.brand)) return null; const heavy = ['playbook', 'suggestions', 'studioRecs', 'discoveryCache', 'videoStructures'].filter((k) => !blank(d.brand[k]));
  if (!heavy.length) return '_fieldAt' in d.brand || '_fieldBy' in d.brand ? { text, data: { ...d, brand: without(d.brand, ['_fieldAt', '_fieldBy']) } } : null;
  return { text: `${text}\nLeft out here: the research behind the profile (${heavy.join(', ')}). The ad tools already use it. It cannot be read in this chat; the brand's page in the Hermoso app shows it.`, data: { ...d, brand: without(d.brand, [...heavy, '_fieldAt', '_fieldBy']) } };
}
function jobs(text, d) {
  if (!Array.isArray(d.jobs)) return null;
  return { text: `${text}\nLeft out here: each job's full result. get_job with its id returns one.`, data: { ...without(d, ['jobs']), jobs: rows(d.jobs).slice(0, 40).map((j) => { const r = isObj(j.result?.data) ? j.result.data : (isObj(j.result) ? j.result : {}); const url = [r.video, r.image, r.audio, r.url].find((u) => typeof u === 'string' && /^(https?:|\/generated\/)/.test(u)); return { ...pick(j, ['id', 'type', 'status', 'label', 'progress', 'createdAt', 'error']), ...(url ? { url } : {}) }; }) } };
}
const bodyOf = (b) => (typeof b === 'string' ? b : b?.text || '');
function slimAd(ad) {
  const s = ad.snapshot, card = rows(s.cards).find((c) => c.resized_image_url || c.original_image_url || c.video_sd_url || c.video_hd_url) || rows(s.cards)[0], im = rows(s.images)[0], vi = rows(s.videos)[0];
  const pic = (x) => ({ ...(x.resized_image_url || x.original_image_url ? { resized_image_url: x.resized_image_url || x.original_image_url } : {}) }), mov = (x) => ({ ...(x.video_sd_url || x.video_hd_url ? { video_sd_url: x.video_sd_url || x.video_hd_url } : {}), ...(x.video_preview_image_url ? { video_preview_image_url: x.video_preview_image_url } : {}) });
  return { ...pick(ad, ['ad_archive_id', 'page_name', 'is_active', 'start_date_string', 'end_date_string', 'publisher_platform', 'url', 'total_active_time']), ...(rows(s.cards).length > 1 ? { versions: rows(s.cards).length } : {}),
    snapshot: { ...pick(s, ['cta_text', 'display_format']), ...(s.link_url ? { link_url: String(s.link_url).split('?')[0] } : {}), ...(s.title ? { title: cut(s.title, 120) } : {}), ...(bodyOf(s.body) ? { body: { text: cut(bodyOf(s.body), 300) } } : {}), ...(s.link_description ? { link_description: cut(s.link_description, 120) } : {}),
      ...(vi ? { videos: [mov(vi)] } : im ? { images: [pic(im)] } : card ? { cards: [{ ...pic(card), ...mov(card), ...(card.title ? { title: cut(card.title, 100) } : {}) }] } : {}) } };
}
const isRawAd = (v) => isObj(v) && isObj(v.snapshot) && (v.ad_archive_id || v.adArchiveID || v.page_name);
const slimAds = (v, d = 0) => (d > 6 ? v : isRawAd(v) ? slimAd(v) : Array.isArray(v) ? v.map((x) => slimAds(x, d + 1)) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'hermosoCards' ? x : slimAds(x, d + 1)])) : v);
const hasRawAd = (v, d = 0) => d < 6 && (isRawAd(v) || (Array.isArray(v) ? v.slice(0, 40).some((x) => hasRawAd(x, d + 1)) : isObj(v) && Object.entries(v).some(([k, x]) => k !== 'hermosoCards' && hasRawAd(x, d + 1))));
function ads(text, d) {
  if (!hasRawAd(d)) return null;
  const note = 'Left out here: the other pictures of an ad with several versions (versions says how many), and text past 300 characters (it ends in "…"). Each ad\'s url opens the whole ad in the ad library.';
  let t = text; try { const j = JSON.parse(text); t = isObj(j) ? JSON.stringify({ ...j, left_out_here: note }) : `${text}\n${note}`; } catch { t = `${text}\n${note}`; }
  return { text: t, data: slimAds(d) };
}
export const WHOLE_UNDER = 7_000;
function foundTools(text, d, { asked = '' } = {}) {
  const all = rows(d.tools), long = new Set(all.filter((t) => t.name !== String(asked).trim() && t.inRoster && isObj(t.params) && JSON.stringify(t.params).length > 1500).map((t) => t.name)); if (!long.size) return null;
  const brief = (t) => (long.has(t.name) ? { ...t, params: Object.fromEntries(Object.entries(t.params).map(([k, v]) => [k, String(v).split(' — ')[0]])) } : t), tools = all.map(brief), by = new Map(tools.map((t) => [t.name, t]));
  let at = ''; const out = text.split('\n').map((l) => { const m = /^• (\S+) \[/.exec(l); if (m) at = m[1]; return long.has(at) && l.startsWith('    params: ') ? `    params: ${Object.entries(by.get(at).params).map(([k, v]) => `${k}: ${v}`).join(' | ')}` : l; }).join('\n');
  return { text: `${out}\nLeft out here: what each setting of ${[...long].join(', ')} means. It is in your own tool list, and a new search for a tool's exact name gives it here.`, data: { ...d, tools } };
}
const FIT = { find_tools: foundTools, hermoso_capabilities: capabilities, post_performance: postPerformance, list_connectors: connectors, list_scheduled: scheduled, list_published_posts: published, list_inbox: inbox, get_brand: brand, list_jobs: jobs, analyze_campaigns: campaigns, pull_competitor_ads: ads, research_ads: ads, search_meta_ads: ads, competitor_teardown: ads, find_proven_formats: ads, list_swipefile: ads };
export const FITTED_TOOLS = Object.freeze(Object.keys(FIT));
export function chatReplyHost(store, remote) {
  if (!remote || !store || store.surface === 'v1' || store.connectPromptQuiet === true) return false;
  if (/^Claude-User\b/i.test(String(store.ua || ''))) return true;
  if ([store.client, store.ua].some((v) => /^(shopify[ _-]*(shell|sidekick)|sidekick)\b/i.test(String(v || '')))) return true;
  const c = String(store.client || ''); if (/codex|code|cli|cursor|agent/i.test(c.replace(/openai|anthropic/gi, ''))) return false;
  return /^(openai-mcp|chatgpt)/i.test(c) || /^(anthropic\/claudeai|claude-ai|claude\.ai)/i.test(c);
}
const WHOLE_IN_CODE = '\nIn Claude Code, Hermoso added directly returns every reply whole: claude mcp add --transport http hermoso https://app.hermoso.ai/mcp';
export function sayWhereWhole(result, store) {
  if (!store || !/claude-?code/i.test(String(store.client || '')) || !/^Claude-User\b/i.test(String(store.ua || '')) || !Array.isArray(result?.content)) return result;
  const i = result.content.findIndex((b) => b?.type === 'text' && /left out here|left_out_here/i.test(String(b.text || ''))); if (i < 0) return result;
  return { ...result, content: [...result.content, { type: 'text', text: WHOLE_IN_CODE }] };
}
export function someoneToAsk(store, remote) {
  if (!store || store.surface === 'v1' || store.connectPromptQuiet === true) return false;
  return chatReplyHost(store, remote) || /claude-code|claude code|codex|cursor|vscode|visual studio code|windsurf|cline|zed|gemini-cli|goose/i.test(String(store.client || ''));
}
const PART_PRICED = new Set(['resize_ad', 'headline_variants', 'localize_ad', 'edit_image']);
function withoutPartPrices(result) {
  const d = result?.structuredContent; if (!isObj(d) || !Array.isArray(d.items)) return result;
  return { ...result, structuredContent: { ...d, items: d.items.map((x) => { if (!isObj(x)) return x; const { credits, ...rest } = x; return rest; }) } };
}
export const CHAT_MAX = 16_000, ONCE_OVER = 2_500;
const ACT = /(?:^|_)(?:id|ids|url|uri|href|link|cursor|status|state|provider|channel|platform|type|kind|code|ref|handle|slug|confirm|credits|price|total|count)$|(?:Id|Ids|ID|Url|URL|Cursor|Link|Status|Code|Credits|Price|Total|Count)$/;
const WARNS = /warn|error|notice|note|reason|missing|refus|fail|unread|need|confirm|expire|limit|truncat|left_?out|hint|next|revoke|reconnect|outOfDate/i;
const WARN_LINE = /⚠|\bwarning\b|could ?n[o'’]t|cannot|can['’]t|failed|\berror\b|not (?:read|delivered|published|connected|approved|available)|refus|expire|reconnect|\bcredits?\b|\bprice\b|left out/i;
const flat = (s) => String(s).replace(/\s+/g, ' ');
function shortTexts(v, words, max, key = '', inList = false, d = 0) {
  if (d > 12) return v;
  if (Array.isArray(v)) return v.map((x) => shortTexts(x, words, max, key, true, d + 1));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'hermosoCards' ? x : shortTexts(x, words, max, k, inList, d + 1)]));
  if (typeof v !== 'string' || v.length <= Math.min(240, max || 240) || ACT.test(key) || WARNS.test(key) || /^(?:https?:|data:)\S+$/.test(v)) return v;
  const s = flat(v).trim(); if (words && s.length > 240 && words.includes(s.slice(0, 120)) && words.includes(s.slice(-40))) return cut(v, 160);
  return max && inList ? cut(v, max) : v;
}
const size = (text, d) => text.length + JSON.stringify(d).length;
const MEDIA_KEY = /^(?:media|thumb|thumbnail|image|images|cover|video|videos|poster|avatar|preview|icon)(?:_?url)?$|(?:_|[a-z])(?:thumbnail|image|video|cover|avatar|picture|profile_pic)_?(?:url|uri)$/i, HIDDEN = /secret|password|passphrase|api_?key|private_?key|access_?(?:key|token)|credential|authorization|cookie/i;
const WHO = ['advertiser', 'page_name', 'advertiserName', 'author', 'handle', 'channel', 'username', 'subreddit', 'name'], SAID = ['title', 'headline', 'body', 'copy', 'desc', 'description', 'caption', 'text'], WHERE = ['url', 'permalink', 'link', 'adUrl'];
const web = (v) => typeof v === 'string' && /^https?:\/\/\S+$/.test(v);
export function leadingJson(text) {
  const t = String(text || '').trim(); if (!/^(?:\{\s*["}]|\[\s*[[{"\d\]-])/.test(t)) return null;
  let deep = 0, str = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (str) { if (c === '\\') i++; else if (c === '"') str = false; } else if (c === '"') str = true; else if (c === '{' || c === '[') deep++; else if ((c === '}' || c === ']') && !--deep) { try { return { value: JSON.parse(t.slice(0, i + 1)), rest: t.slice(i + 1).trim() }; } catch { return null; } } }
  return { value: undefined, rest: '' };
}
const scalar = (v) => typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.trim() && !/^data:/i.test(v));
function rowLine(r, i) {
  const has = (ks) => ks.find((k) => scalar(r[k])), who = has(WHO), where = WHERE.find((k) => web(r[k])), told = SAID.filter((k) => scalar(r[k]) && k !== who), used = new Set([who, where, 'dates', ...told]);
  const more = Object.entries(r).filter(([k, v]) => !used.has(k) && !k.startsWith('_') && !HIDDEN.test(k) && scalar(v) && !(MEDIA_KEY.test(k) && where) && v !== r[who] && !(k.includes('_') && Object.keys(r).some((q) => q !== k && r[q] === v && !q.includes('_')))).slice(0, 12).map(([k, v]) => `${k}: ${web(v) ? v : /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? v.slice(0, 10) : cut(flat(v), 120)}`);
  const quote = [...new Set(told.map((k) => cut(flat(r[k]).trim(), 200)))].map((x) => `"${x}"`);
  return `${i + 1}. ${[who && cut(flat(r[who]), 80), scalar(r.dates) && r.dates, ...more, ...quote, where && r[where]].filter(Boolean).join(' · ')}`;
}
export function jsonWords(v, max = 9000) {
  const thin = (x, n, d = 0) => { if (Array.isArray(x)) return d > 8 ? [] : x.slice(0, n).map((y) => thin(y, n, d + 1)).filter((y) => !blank(y)); if (isObj(x)) return d > 8 ? {} : Object.fromEntries(Object.entries(x).filter(([k, y]) => !k.startsWith('_') && !HIDDEN.test(k) && !(MEDIA_KEY.test(k) && !isObj(y))).map(([k, y]) => [k, thin(y, n, d + 1)]).filter(([, y]) => !blank(y))); return typeof x === 'string' ? (/^data:/i.test(x) ? '' : web(x) ? (x.length > 400 ? '' : x) : cut(flat(x), 240)) : x; };
  if (isObj(v)) {
    const list = Object.entries(v).find(([, x]) => Array.isArray(x) && x.length && x.every(isObj) && x.every((r) => WHO.concat(SAID, WHERE).some((k) => scalar(r[k]))));
    if (list && !Object.entries(v).some(([k, x]) => k !== list[0] && Array.isArray(x) && x.some(isObj))) {
      const [name, all] = list, head = thin(Object.fromEntries(Object.entries(v).filter(([k]) => k !== name)), 5), top = Object.entries(head).map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(' · '), out = []; let left = max - top.length;
      for (const [i, r] of all.entries()) { const l = rowLine(r, i); if (out.length >= 3 && l.length > left) break; out.push(l); left -= l.length + 1; }
      return `${top ? top + '\n' : ''}${name}:\n${out.join('\n')}${out.length < all.length ? `\nShown here: the first ${out.length} of ${all.length} ${name}.` : ''}`;
    }
  }
  for (const n of [1000, 50, 25, 12, 6, 3, 1]) { const s = JSON.stringify(thin(v, n)) || ''; if (s.length <= max) return s && n < 1000 ? `${s}\nShown here: the first ${n} of every longer list. Ask for less at a time for the rest.` : s; }
  return `${JSON.stringify(thin(v, 1)).slice(0, max)}\n(cut here: ask for less at a time for the rest)`;
}
function biggestList(d) {
  let best = null; const walk = (o, depth) => { if (depth > 4 || !isObj(o)) return; for (const [k, v] of Object.entries(o)) { if (k === 'hermosoCards') continue; if (Array.isArray(v) && v.length > 3) { const n = JSON.stringify(v).length; if (!best || n > best.n) best = { n, o, k, items: v }; } else walk(v, depth + 1); } };
  walk(d, 0); return best;
}
function wordList(text) {
  const lines = text.split('\n'), item = /^\s*(?:[•\-*]|\d+[.)]|L\d+\.)\s/; let best = null, run = null;
  const close = (end) => { if (run) { run.end = end; if (run.items.length > 5 && (!best || run.chars > best.chars)) best = run; } run = null; };
  lines.forEach((l, i) => { const ind = l.match(/^\s*/)[0].length; if (item.test(l) && (!run || ind <= run.ind)) { if (!run) run = { start: i, ind, items: [], chars: 0 }; run.items.push([i]); run.chars += l.length; } else if (run && l.trim() && ind > run.ind) { run.items[run.items.length - 1].push(i); run.chars += l.length; } else if (run && l.trim()) close(i); });
  close(lines.length); return best && { lines, ...best };
}
const TOLD = /^((?:\w+\.)?(\w+)) \((?:first )?(?:(\d+) of )?(\d+)\):$/;
const toldLists = (words) => words.split('\n').map((l, i) => { const m = l.match(TOLD); return m && { i, name: m[1], key: m[2], shown: Number(m[3] || m[4]), all: Number(m[4]) }; }).filter(Boolean);
const WHOLE_WORDS = new Set(['list_connectors']);
const SELF_PAGED = new Set(['list_scheduled']);
function fitAny(tool, text, d, meta) {
  if (SELF_PAGED.has(tool)) return null;
  const start = size(text, d); if (start < ONCE_OVER) return null;
  let words = text; const lead = leadingJson(text), dump = !!lead && !(lead.value !== undefined && !lead.rest);
  if (dump) {
    const v = lead.value ?? (isObj(d) && typeof d.text === 'string' && d.text.length > 1000 ? undefined : d);
    const linked = isObj(v) && Object.values(v).some((x) => Array.isArray(x) && x.length && x.every((r) => isObj(r) && WHERE.some((k) => web(r[k]))));
    const rest = linked ? lead.rest.replace(/(?:^|\n)(?:Top creative|Creative) URLs [^\n]*:\n(?:ad \d+[^\n]*(?:\n|$))+/, '\n').trim() : lead.rest;
    words = [v === undefined ? `${text.slice(0, 9000)}\n(cut here: ask for less at a time for the rest)` : jsonWords(v), rest].filter(Boolean).join('\n\n');
  }
  const cards = isObj(d) && d.hermosoCards; let data = meta.card && !cards ? d : words ? shortTexts(d, flat(words), 0) : d;
  if (meta.readOnly === true && size(words, data) > CHAT_MAX) {
    const left = [], cuts = new Map();
    const room = () => CHAT_MAX - 400 - size(words, data);
    if (!(meta.card && !cards)) for (const max of [400, 200, 100]) { if (room() >= 0) break; const t = shortTexts(data, '', max); if (size('', t) < size('', data)) { data = t; if (!left.length) left.push('the end of long texts (they stop in "…")'); } }
    const cutData = (last) => { if (!(meta.card && !cards)) for (let pass = 0; pass < 6 && room() < 0; pass++) {
      const b = biggestList(data), w = wordList(words), lists = toldLists(words), told = !!b && (dump || lists.some((t) => t.key === b.k));
      if (!b || (!last && !lists.length && w && w.chars > b.n)) break;
      const all = b.items.length, per = b.n / all, want = Math.max(3, Math.floor((b.n + room()) / per)); if (want >= all) break;
      data = structuredClone(data); const c = biggestList(data); c.o[c.k] = c.items.slice(0, want); cuts.set(c.k, { shown: want, total: cuts.get(c.k)?.total || all, told });
    } };
    cutData(false);
    for (let pass = 0; pass < 4 && room() < 0 && !WHOLE_WORDS.has(tool) && !(dump && words.length < CHAT_MAX * 0.7); pass++) {
      const w = wordList(words); if (!w) break; let over = -room(), gone = 0; const drop = new Set();
      for (let i = w.items.length - 1; i >= 3 && over > 0; i--) { const s = w.items[i].map((n) => w.lines[n]).join('\n'); if (WARN_LINE.test(s)) continue; for (const n of w.items[i]) drop.add(n); over -= s.length + 1; gone++; }
      if (!gone) break; const t = toldLists(words).find((x) => x.i === w.start - 1 || x.i === w.start - 2);
      if (t) w.lines[t.i] = `${t.name} (${t.shown - gone} of ${t.all}):`; else left.push(`${gone} of the ${w.items.length} listed above`);
      words = w.lines.filter((_, n) => !drop.has(n)).join('\n');
    }
    cutData(true);
    left.splice(left[0]?.startsWith('the end of') ? 1 : 0, 0, ...[...cuts].filter(([, c]) => !c.told).map(([k, c]) => `${c.total - c.shown} of ${c.total} ${k}`));
    for (const t of toldLists(words)) if (t.shown < t.all) left.push(`${t.all - t.shown} of ${t.all} ${t.name}`);
    if (left.length) {
      const p = meta.props || [], narrow = ['channel', 'platform', 'platforms', 'provider', 'source', 'kind', 'status', 'query', 'days', 'since', 'id', 'brand'].filter((k) => p.includes(k)).slice(0, 4), n = toldLists(words)[0]?.shown || (biggestList(data)?.items || []).length || 10;
      if (isObj(data)) { data = { ...data }; for (const k of ['nextCursor', 'nextOffset', 'cursor', ...(p.includes('limit') ? ['nextPageToken'] : [])]) delete data[k]; }
      words = words.replace(/ There are more: pass pageToken [^\n]{1,60}? for the next ones\./g, '').replace(/(^|\n| · )(?:nextCursor|nextOffset|cursor): \S+/g, (m, a) => (a === '\n' ? a : '')).replace(/\n · /g, '\n').replace(/(?<!\n)\n{2,}(?=\w+(?:\.\w+)? \()/g, '\n');
      const pages = p.includes('limit') && ['cursor', 'offset', 'page', 'after', 'pageToken'].some((k) => p.includes(k)), size1 = Math.max(1, Math.min(n, 25));
      const how = [pages ? `${tool} with limit: ${size1} gives them page by page` : '', narrow.length ? `${tool} with ${narrow.join(' or ')} gives one part` : ''].filter(Boolean).join('; or ');
      const get = how ? `To get them: ${how}.` : 'Ask about one of them by name to get it.';
      if (isObj(data) && (cuts.size || left[0]?.startsWith('the end of'))) data = { ...data, leftOutHere: `${[...(left[0]?.startsWith('the end of') ? [left[0]] : []), ...[...cuts].map(([k, c]) => `${c.total - c.shown} of ${c.total} ${k}`)].join('; ')}. ${get}` };
      words = `${words}${words ? '\n' : ''}Left out here, to fit in this chat: ${left.join('; ')}. ${get}`;
    }
  }
  return dump || size(words, data) < start ? { text: words, data } : null;
}
export function fitForChat(tool, result, meta = null, opts = {}) {
  try {
    if (PART_PRICED.has(tool)) result = withoutPartPrices(result);
    const d0 = result?.structuredContent; if (!result || result.isError || !isObj(d0)) return result;
    const blocks = Array.isArray(result.content) ? result.content : [], i = blocks.findIndex((b) => b?.type === 'text' && String(b.text || '').length > 20); let text = i >= 0 ? String(blocks[i].text) : '', data = d0, done = false;
    const others = blocks.reduce((s, b, n) => s + (n !== i && b?.type === 'text' ? String(b.text || '').length : 0), 0);
    const f = FIT[tool]; if (f && size(text, data) >= WHOLE_UNDER) { const out = f(text, data, opts); if (out && size(out.text, out.data) < size(text, data)) { text = out.text; const said = /^Left out here[^:]*: (.+)$/m.exec(text)?.[1]; data = said && isObj(out.data) ? { ...out.data, leftOutHere: said } : out.data; done = true; } }
    if (meta && i >= 0) { const out = fitAny(tool, text, data, meta); if (out && others < CHAT_MAX && (typeof meta.valid !== 'function' || meta.valid(out.data))) { text = out.text; data = out.data; done = true; } }
    return done ? { ...result, content: i >= 0 ? blocks.map((b, n) => (n === i ? { ...b, text } : b)) : blocks, structuredContent: data } : result;
  } catch { return result; }
}
export function replySize(r) { try { const text = (Array.isArray(r?.content) ? r.content : []).reduce((s, b) => s + (b?.type === 'text' ? String(b.text || '').length : 0), 0), data = r?.structuredContent ? JSON.stringify(r.structuredContent).length : 0; return { text, data, all: text + data }; } catch { return { text: 0, data: 0, all: 0 }; } }

export function answerSeen(before, after, host) {
  try {
    if (!after || after.isError || before?.isError) return null;
    const textOf = (r) => (Array.isArray(r?.content) ? r.content : []).filter((b) => b?.type === 'text').map((b) => String(b.text || '')).join('\n');
    const src = before?.structuredContent || leadingJson(textOf(before))?.value, lists = [];
    const look = (v, deep) => { if (Array.isArray(v)) { if (v.length > 2 && v.slice(0, 5).every(isObj)) lists.push(v); return; } if (isObj(v) && deep) for (const [k, x] of Object.entries(v)) if (!(k === 'hermosoCards' || k === 'recentCalls' || (k === 'sections' && isObj(x)))) look(x, deep - 1); };
    look(src, 3); if (!lists.length) return null;
    const flat = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
    const facts = (v, out, deep) => { for (const x of Object.values(v)) { if (typeof x === 'string' && flat(x).length > 3) { const w = flat(x); if (/^\d{4}-\d\d-\d\dt\d\d:/.test(w)) continue; out.add(w.slice(0, 24)); if (w.length > 24) out.add(w.slice(-24)); } else if (typeof x === 'number' && Math.abs(x) >= 100) out.add(String(x)); else if (isObj(x) && deep) facts(x, out, deep - 1); } return out; };
    const said = flat(textOf(after) + (host === 'claude' || !after.structuredContent ? '' : JSON.stringify(after.structuredContent))), bare = said.replace(/(\d),(?=\d{3})/g, '$1');
    let judged = false;
    for (const list of lists) {
      const rows = list.slice(0, 5).map((r) => facts(r, new Set(), 2)), own = rows.map((s, i) => [...s].filter((f) => !rows.some((o, j) => j !== i && o.has(f)))).filter((x) => x.length);
      if (own.length < 3) continue;
      judged = true; if (own.some((x) => x.some((f) => said.includes(f) || bare.includes(f)))) return true;
    }
    return judged ? false : null;
  } catch { return null; }
}

export function cardDataOn(accountId, env = (typeof process !== 'undefined' ? process.env?.HERMOSO_CARD_META : '')) { const v = String(env || '').split(',').map((x) => x.trim()).filter(Boolean); return v.includes('all') || (!!accountId && v.includes(String(accountId))); }
export function cardDataAside(r) {
  const d = r?.structuredContent; if (!isObj(d) || !isObj(d.hermosoCards) || r.isError) return r;
  const { hermosoCards, ...rest } = d; return { ...r, structuredContent: rest, _meta: { ...(r._meta || {}), hermosoCards } };
}
