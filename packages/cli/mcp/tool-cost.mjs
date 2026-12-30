
export const CREATE_FREE_READS = Object.freeze([
  'get_job', 'list_library', 'fetch_asset', 'list_skills', 'get_skill',
  'list_product_photos', 'fetch_app_screens', 'list_hooks', 'list_templates', 'face_check',
  'list_meta_posts', 'list_published_posts', 'post_performance', 'diagnose_posts', 'backfill_posts',
  'list_products', 'add_product', 'refresh_products', 'update_product', 'remove_product',
  'list_story_cards', 'get_story_card', 'start_story_film',
  'view_images',
  'list_voices', 'delete_voice',
  'list_video_presets', 'list_gallery_submissions', 'list_winning_ads',
]);
export const RESEARCH_FREE_READS = Object.freeze(['list_watch_findings', 'set_competitor_watch', 'find_company_contacts', 'set_ai_search_watch', 'ai_search_visibility_history', 'audit_url', 'apply_llms_txt_and_schema']);

export const MODEL_TOOLS_ELSEWHERE = Object.freeze([
  'draft_brand',
  'draft_voice_agent', 'test_ai_reply', 'draft_email_reply', 'transcribe_call',
  'tidy_memory',
  'analyze_campaigns',
  'seo_content_brief', 'write_and_publish_seo_post',
]);
export const RESEARCH_TOOLS_ELSEWHERE = Object.freeze(['add_campaign_post', 'refresh_campaign_views']);

export const COST_CLASSES = Object.freeze(['free', 'model', 'research', 'percall']);

export function toolCostClass(name, group, provider = null) {
  const n = String(name || '');
  if (provider === 'x') return 'percall';
  if (MODEL_TOOLS_ELSEWHERE.includes(n)) return 'model';
  if (RESEARCH_TOOLS_ELSEWHERE.includes(n)) return 'research';
  if (group === 'create') return CREATE_FREE_READS.includes(n) ? 'free' : 'model';
  if (group === 'research') return RESEARCH_FREE_READS.includes(n) ? 'free' : 'research';
  return 'free';
}

const _pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
function _span(models) {
  const nums = [];
  const eat = (v) => {
    if (_pos(v) != null) nums.push(v);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) eat(x);
  };
  for (const m of models || []) {
    if (!m || typeof m !== 'object' || m.deprecated) continue;
    for (const k of ['credits', 'standardCredits', 'memberCredits', 'creditsBySize', 'creditsByRes']) eat(m[k]);
  }
  return nums.length ? [Math.min(...nums), Math.max(...nums)] : null;
}
const _min = (vals) => { const ok = vals.map(_pos).filter((v) => v != null); return ok.length ? Math.min(...ok) : null; };

export const PRICE_KEYS = Object.freeze(['editCredits', 'reframeCredits', 'upscaleCredits', 'dubCredits', 'voiceSwapCredits',
  'clipCredits', 'subtitleCredits', 'explainCredits', 'editVideoCredits', 'postEditCredits', 'avatarCreditsPerSecond',
  'imageUpscaleCredits', 'bgRemoveCredits', 'stemMinCredits', 'anglesCredits', 'vectorizeCredits']);

const _usualMap = (m) => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([, u]) => _pos(u?.from) != null && _pos(u?.to) != null && u.to >= u.from)
  .map(([k, u]) => [k, { from: u.from, to: u.to, more: typeof u.more === 'string' ? u.more : '' }]));

export function priceDigestFrom(status) {
  if (!status || typeof status !== 'object') return null;
  const o = status.options || {};
  const flat = {};
  for (const k of PRICE_KEYS) { const v = _pos(status[k]); if (v != null) flat[k] = v; }
  const tp = status.toolPrices && typeof status.toolPrices === 'object' ? status.toolPrices : {};
  return {
    image: _span(o.image?.models),
    video: _span(o.video?.models),
    flat,
    voicePer1k: _pos(o.voice?.creditsPer1k),
    sfxFrom: _min((o.sfx?.engines || []).flatMap((e) => Object.values(e?.creditsBySeconds || {}))),
    musicFrom: _min((o.music?.models || []).flatMap((m) => [m?.credits15s, m?.credits])),
    meteredFrom: _pos(tp.meteredFloor),
    researchFrom: _pos(tp.researchLookup),
    model3dFrom: _min(Object.values(status.model3dCredits || {})),
    usual: _usualMap(status.toolUsualCredits),
    singingFrom: _span([{ credits: status.singingAd?.credits }])?.[0] ?? null,
  };
}

const _n = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));
const _cr = (v) => `${_n(v)} credit${v === 1 ? '' : 's'}`;
const _range = (r, by) => (r ? (r[0] === r[1] ? _cr(r[0]) : `${_n(r[0])}-${_n(r[1])} credits by ${by}`) : '');

export const TOOL_PRICE_SPECS = Object.freeze({
  generate_image: { range: 'image', by: 'model and size' },
  generate_video: { range: 'video', by: 'model, length and resolution' },
  edit_image: { flat: 'editCredits' },
  reframe_video: { flat: 'reframeCredits', from: true },
  upscale_video: { flat: 'upscaleCredits', from: true },
  dub_video: { flat: 'dubCredits', from: true },
  change_voice: { flat: 'voiceSwapCredits', from: true },
  clip_video: { flat: 'clipCredits', from: true },
  add_subtitles: { flat: 'subtitleCredits', from: true },
  make_explainer: { flat: 'explainCredits', from: true },
  edit_video: { flat: 'editVideoCredits', from: true },
  post_edit: { flat: 'postEditCredits', from: true },
  generate_avatar: { flat: 'avatarCreditsPerSecond', per: 'second' },
  generate_voice: { digest: 'voicePer1k', per: '1,000 characters' },
  generate_sfx: { digest: 'sfxFrom', from: true },
  generate_music: { digest: 'musicFrom', from: true },
  upscale_image: { flat: 'imageUpscaleCredits', from: true },
  cut_out_background: { flat: 'bgRemoveCredits' },
  vectorize_image: { flat: 'vectorizeCredits' },
  split_vocals: { flat: 'stemMinCredits', from: true },
  reangle_image: { flat: 'anglesCredits', from: true },
  photo_to_model: { digest: 'model3dFrom', from: true },
  make_singing_ad: { digest: 'singingFrom', from: true },
});
export const PRICE_UNKNOWN = 'credits vary: get_cost prices it';

export function toolPriceText(name, cls, digest) {
  if (cls === 'free') return 'free';
  if (cls === 'percall') return 'per call at X’s rate (hermoso_credits xCost)';
  const d = digest || null;
  const u = d?.usual?.[String(name || '')];
  if (u) return `usually ${_n(u.from)} to ${_cr(u.to)}`;
  if (cls === 'research') return d?.researchFrom ? `from ${_cr(d.researchFrom)}` : PRICE_UNKNOWN;
  const spec = TOOL_PRICE_SPECS[String(name || '')];
  if (spec && d) {
    if (spec.range) { const t = _range(d[spec.range], spec.by); if (t) return t; }
    const v = spec.flat ? d.flat?.[spec.flat] : spec.digest ? d[spec.digest] : null;
    if (_pos(v) != null) return `${spec.from ? 'from ' : ''}${_cr(v)}${spec.per ? ` per ${spec.per}` : ''}`;
  }
  return d?.meteredFrom ? `from ${_cr(d.meteredFrom)}` : PRICE_UNKNOWN;
}
