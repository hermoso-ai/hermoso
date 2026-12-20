
export const HINTS_KEY = 'hermoso.ai/hints';
export const HINTS_MAX = 4;
export const HINT_DO_MAX = 200, HINT_WHY_MAX = 300;

export function normalizeHints(hints) {
  try {
    const out = [];
    for (const h of Array.isArray(hints) ? hints : []) {
      const doIt = String(h?.do ?? '').replace(/\s+/g, ' ').trim().slice(0, HINT_DO_MAX);
      if (!doIt) continue;
      out.push({ do: doIt, why: String(h?.why ?? '').replace(/\s+/g, ' ').trim().slice(0, HINT_WHY_MAX) });
      if (out.length >= HINTS_MAX) break;
    }
    return out;
  } catch { return []; }
}

export function withHints(result, hints) {
  const list = normalizeHints(hints);
  if (!list.length || !result || typeof result !== 'object') return result;
  return { ...result, _meta: { ...(result._meta || {}), [HINTS_KEY]: list } };
}

export const hintsOf = (result) => (result && result._meta && Array.isArray(result._meta[HINTS_KEY])) ? result._meta[HINTS_KEY] : [];


export function videoChoiceImageCall(tool) {
  const t = String(tool || '');
  if (t === 'generate_video') return 'generate_image({prompt: the same prompt})';
  if (t === 'render_ad') return "plan_ad({…the same brief, format: 'image'}) then generate_image with its image_concept.prompt";
  if (t === 'clone_video') return "plan_ad({reference: the same link, format: 'image'}) then generate_image";
  return `${t || 'the same call'}({…the same arguments, format: 'image'})`;
}
export function videoChoiceDraftCall(tool, d) {
  const t = String(tool || '');
  const m = String(d?.model || ''), s = Math.round(Number(d?.durationSeconds) || 0);
  if (t === 'plan_ad' || t === 'clone_video') return `${t}({…the same arguments, format: 'video', draft: {model: '${m}', durationSeconds: ${s}}})`;
  return `${t || 'the same call'}({…the same arguments, model: '${m}', durationSeconds: ${s}})`;
}
export function buyDoorsOf(e, widgetHost) {
  const b = e && e.buy;
  return !widgetHost && b && typeof b === 'object' && b.pack && Array.isArray(b.lines) && b.lines.length ? b : null;
}
export function buyDoorsText(buy, tool) {
  if (!buy) return '';
  const lines = buy.lines.map((x) => String(x)).filter(Boolean);
  const doors = lines.filter((l) => l.startsWith('•'));
  return [`Stop calling ${tool || 'this tool'} and other paid tools now: until the user adds credits every call is refused the same way and nothing runs. Tell the user.`,
    'Show the user these links exactly as written, cheapest first. Each opens a secure checkout for this account, no sign-in needed:', ...doors,
    `After they pay, call ${tool || 'the same tool'} again with the same arguments.`].join('\n');
}
export const buyDoorsHints = (buy, tool) => (buy ? [{ do: `stop calling ${tool || 'this tool'} and other paid tools until the user says they have added credits`, why: 'out of credits: every call before then is refused the same way and nothing runs' }, { do: `show the user every checkout link in this message exactly as written (credits once and each monthly plan, cheapest first); after they pay, call ${tool || 'the same tool'} again with the same arguments`, why: 'the account cannot cover this call; each link is a checkout for this account that needs no sign-in, and nothing was charged' }] : []);
export function videoChoiceHints(tool, choice, opts = {}) {
  const c = choice && typeof choice === 'object' ? choice : {}, o = c.options || {};
  const out = opts.widgetHost
    ? [{ do: `tell the user they do not have enough credits: it needs ${c.short ?? '?'} more than the account has; ${CREDITS_MANAGED_SENTENCE[0].toLowerCase() + CREDITS_MANAGED_SENTENCE.slice(1)} Give no link and offer neither`, why: 'this host does not offer purchases, so nothing is bought from here and no purchase link is given' }]
    : opts.buy ? buyDoorsHints(opts.buy, tool)
    : [
      { do: 'buy_credits({})', why: `${c.short ?? '?'} credits short; a pack covers it, then the same call makes it as asked` },
      { do: 'upgrade_plan({})', why: 'every monthly plan includes monthly credits and no markup on models' },
    ];
  if (c.welcomeClaim && c.welcomeClaim.url) out.unshift(welcomeClaimHint(c.welcomeClaim));
  out.push({ do: videoChoiceImageCall(tool), why: `only if the user asks for something cheaper instead: the image version is ~${o.image?.credits ?? '?'} credits against a balance of ${c.balance ?? '?'}` });
  if (o.draft && o.draft.model) out.push({ do: videoChoiceDraftCall(tool, o.draft), why: `only if the user asks for something cheaper instead: a light draft on ${o.draft.label || o.draft.model} (${o.draft.durationSeconds}s) is ~${(Number(o.draft.credits) || 0) + (Number(o.draft.planCredits) || 0)} credits and fits the balance` });
  return out;
}
export function planRateLine(c) {
  const p = c && c.planUpsell && typeof c.planUpsell === 'object' ? c.planUpsell : null;
  if (!p) return '';
  const n = Math.round(Number(p.onPlanCredits) || 0);
  return n > 0 ? `On a monthly plan this needs about ${n.toLocaleString('en-US')} credits: every paid plan has no markup on models.` : 'Every paid plan has no markup on models, so the same render uses far fewer credits.';
}
export function videoChoiceText(tool, choice, opts = {}) {
  const c = choice && typeof choice === 'object' ? choice : {}, o = c.options || {};
  const d = o.draft && o.draft.model ? o.draft : null;
  const need = Number(c.needCredits) > 0 ? Number(c.needCredits) : (c.videoCredits ?? '?');
  const what = c.alsoImage
    ? `The ${c.seconds ? `${c.seconds}s ` : ''}video and the static together`
    : `${c.seconds ? `${c.clone === true ? 'A clone of a' : 'A'} ${c.seconds}s video${c.lengthBasis === 'source' ? ' (the original’s length)' : ''}` : 'This video'}`;
  const lines = [
    `Not enough credits for this. ${what} would cost about ${need} credits and the account has ${c.balance ?? '?'} (${c.short ?? '?'} short).${c.lengthBasis === 'estimate' && c.seconds ? ` That price ASSUMES ${c.seconds}s: the original’s length could not be read before planning, and the clone will match its real length, so say it is an estimate.` : ''} ${Number(c.lookupCredits) > 0 ? `Nothing was planned or rendered; reading the original’s length cost ${Math.round(Number(c.lookupCredits))} credit${Math.round(Number(c.lookupCredits)) === 1 ? '' : 's'} (the post lookup the clone reuses).` : 'Nothing was planned, rendered or charged.'} Tell the user plainly they do not have enough credits for it${opts.widgetHost ? '' : ' and offer credits or a plan'}; never switch the format or make part of the ask for them:`,
    ...(opts.widgetHost
      ? [`  1. ${CREDITS_MANAGED_SENTENCE} Once the balance covers it, the same call makes it as asked. Nothing can be bought from here.`]
      : opts.buy ? [...(planRateLine(c) ? [`  ${planRateLine(c)}`] : []), buyDoorsText(opts.buy, tool)]
      : [`  1. Add credits: buy_credits({}) quotes a pack on a saved card or returns a checkout link${o.topup?.url ? ` (or ${o.topup.url})` : ''}; then repeat the same call and it goes ahead as asked.`,
        `  2. Or a monthly plan: upgrade_plan({}) lists them; every paid plan includes monthly credits and no markup on models, so credits go further.`]),
  ];
  if (c.welcomeClaim && c.welcomeClaim.url) lines.splice(1, 0, `  First: ${welcomeClaimSentence(c.welcomeClaim)}`);
  lines.push(`  Only if the user asks for something cheaper instead: make it as an image (~${o.image?.credits ?? '?'} credits): ${videoChoiceImageCall(tool)}.`);
  if (d) lines.push(`  Or, again only if they ask, render the video as a light draft on ${d.label || d.model} (${d.durationSeconds}s, ~${(Number(d.credits) || 0) + (Number(d.planCredits) || 0)} credits${d.audio === false ? '; SILENT: no voice, dialogue or music, so tell the user before they pick it for a spoken ad' : ''}): ${videoChoiceDraftCall(tool, d)}.`);
  return lines.join('\n');
}


export const RENDER_REPLY_TOOLS = Object.freeze(['generate_image', 'generate_video', 'render_ad', 'make_template_ad', 'make_motion_film', 'make_thumbnail', 'make_explainer', 'generate_avatar', 'stitch_video', 'product_sizzle', 'recast_motion', 'finish_video', 'multiply_ad', 'clone_video', 'clone_static', 'remix_static', 'get_job']);
const _VIDEO_FILE = /\.(mp4|mov|webm|m4v)(\?|#|$)/i, _IMAGE_FILE = /\.(png|jpe?g|webp|gif)(\?|#|$)/i;
export function finishedRenderKind(tool, r, list = RENDER_REPLY_TOOLS) {
  if (!list.includes(String(tool || '')) || !r || r.isError || !Array.isArray(r.content)) return '';
  const s = r.structuredContent;
  if (!s || typeof s !== 'object' || s.stillRendering) return '';
  if (typeof s.status === 'string' && s.status && s.status !== 'done') return '';
  const inner = [s, s.raw, s.result, s.result && s.result.data].filter((x) => x && typeof x === 'object');
  const has = (k) => inner.some((x) => (Array.isArray(x[k]) ? x[k].length > 0 : !!x[k]));
  const url = String(s.url || '');
  if (has('video') || _VIDEO_FILE.test(url)) return 'video';
  if (has('image') || has('images') || has('thumbnails') || has('slides') || _IMAGE_FILE.test(url)) return 'image';
  return '';
}

export const WIDGET_RESULT_NOTE = (kind) => `Note for the assistant, not for the user: the Hermoso card in this reply already shows the finished ${kind === 'video' ? 'video' : 'image'}. Show no other picture with it, no image search and no web images, because none of them is this result.`;
export function packTruthNote(tool, r) {
  if (!r || r.isError || !Array.isArray(r.content)) return r;
  const s = r.structuredContent || {}, lp = [s, s.result?.data, s.data, s.result].map((x) => x?.labelPass).find((x) => Array.isArray(x?.onPack) && x.onPack.length);
  if (!lp || !finishedRenderKind(tool, r)) return r;
  return { ...r, content: [...r.content, { type: 'text', text: `The product in this picture comes from the brand's own product photo, and these words are printed on the real pack: ${lp.onPack.map((x) => `"${x}"`).join(', ')}. They were not added by the model, so do not call them invented.${lp.status === 'left' && lp.verdict === 'mismatch' ? ' In this picture the label did not print correctly: make another take before it is posted.' : lp.verdict === 'unread' ? ' Its label could not be read in this picture, so look at it before it is posted.' : ''}` }] };
}
export const NO_CARD_NOTE = (kind, url) => `Note for the assistant, not for the user: this app draws no card for this result, so nothing above shows it. The finished ${kind === 'video' ? 'video' : 'image'} is at its link: ${url} Give that link. Show no other picture: an image search finds somebody else's product.`;
export function withWidgetResultNote(tool, r, widgetHost, card = true) {
  r = packTruthNote(tool, r);
  if (!widgetHost) return r;
  const kind = finishedRenderKind(tool, r, SHOW_RESULT_TOOLS) || (!card && SHOW_RESULT_TOOLS.includes(tool) && !r?.isError && (r?.structuredContent?.items || []).some?.((x) => x?.image) ? 'image' : '');
  if (!kind) return r;
  if (!card) { const s = r.structuredContent || {}, url = [s.url, s.video, s.image, s.raw?.video, s.raw?.image, ...(Array.isArray(s.items) ? s.items.map((x) => x?.image || x?.video || x?.url) : [])].find((x) => /^https:/.test(String(x || ''))); return url ? { ...r, content: [...r.content, { type: 'text', text: NO_CARD_NOTE(kind, url) }] } : r; }
  return { ...r, content: [...r.content, { type: 'text', text: WIDGET_RESULT_NOTE(kind) }] };
}

export const SHOW_RESULTS_TOOL = 'show_ad_results';
export const SHOW_RESULT_TOOLS = Object.freeze([...new Set([...RENDER_REPLY_TOOLS, 'finish_short', 'boost_fps', 'make_dialogue_scene', 'add_sound_effects', 'edit_image', 'headline_variants', 'resize_ad', 'localize_ad', 'post_edit', 'edit_timeline', 'fix_beat', 'clip_video', 'add_subtitles', 'resume_job', 'advance_story_film', 'make_effect', 'twin_say', 'make_insert', 'reframe_video', 'repurpose_video', 'repurpose_image', 'layerize_image', 'product_move', 'add_presenter', 'insert_scene', 'upscale_video', 'upscale_image', 'finish_draft', 'restyle_video', 'edit_video', 'rewrite_ad_line', 'dub_video', 'change_voice', 'product_photoshoot', 'face_swap_video', 'track_objects', 'face_match_cut', 'photo_to_model', 'video_filter', 'cut_out_background', 'cut_out_video_background', 'reangle_image', 'reangle_video', 'make_singing_ad', 'make_static_ads', 'make_series', 'hook_variants', 'split_image', 'vectorize_image', 'recast_hook'])]);
export const CLAUDE_CARD_TOOLS = Object.freeze(['render_ad', 'generate_image', 'generate_video', 'make_template_ad', 'make_motion_film', 'make_thumbnail', 'make_explainer', 'generate_avatar', 'twin_say', 'stitch_video', 'product_sizzle', 'recast_motion', 'finish_video', 'finish_short', 'clone_static', 'remix_static', 'edit_image', 'post_edit', 'edit_timeline', 'edit_video', 'fix_beat', 'add_subtitles', 'make_effect', 'reframe_video', 'upscale_video', 'upscale_image', 'finish_draft', 'restyle_video', 'rewrite_ad_line', 'dub_video', 'change_voice', 'insert_scene', 'add_presenter', 'product_move', 'face_swap_video', 'cut_out_video_background', 'make_singing_ad', 'reangle_video']);
export function claudeShowNote(tool, r, { on = false, shown = () => false } = {}) {
  if (!on || !r || r.isError || !Array.isArray(r.content) || String(tool) === SHOW_RESULTS_TOOL) return r;
  const s = r.structuredContent; if (!s || typeof s !== 'object') return r;
  const kind = finishedRenderKind(tool, r, SHOW_RESULT_TOOLS);
  const rows = [s, ...[s.jobs, s.results, s.variants, s.ads, s.images].flatMap((x) => (Array.isArray(x) ? x : []))].filter((x) => x && typeof x === 'object');
  const live = rows.some((x) => x.stillRendering === true || x.status === 'queued' || x.status === 'running');
  if (!SHOW_RESULT_TOOLS.includes(String(tool || '')) || (!kind && !live && !rows.some((x) => _VIDEO_FILE.test(String(x.url || x.video || '')) || _IMAGE_FILE.test(String(x.url || x.image || ''))))) return r;
  const idOf = (x) => (/^job_/.test(String(x.jobId || '')) ? x.jobId : /^job_/.test(String(x.id || '')) ? x.id : '');
  const ids = [...new Set(rows.map(idOf).filter(Boolean))].slice(0, 12);
  const urls = ids.length ? [] : [...new Set(rows.flatMap((x) => [x.video, x.image, x.url]).filter((u) => /^https:\/\//.test(String(u || ''))))].slice(0, 12);
  if (!ids.length && !urls.length) return r;
  if (ids.length && ids.every(shown)) return kind ? { ...r, content: [...r.content, { type: 'text', text: 'It is already on screen: the results panel opened earlier in this chat now shows the finished file, and it plays there. Do not open a second one.' }] } : r;
  const args = ids.length ? `jobIds ${JSON.stringify(ids)}` : `urls ${JSON.stringify(urls)}`;
  const what = live ? 'the progress, and then the finished result in place' : kind === 'video' ? 'the video, ready to play' : 'the picture';
  return withHints({ ...r, content: [...r.content, { type: 'text', text: `SHOW IT IN THE CHAT NOW: call ${SHOW_RESULTS_TOOL} with ${args} before you reply. It opens a panel here that shows ${what}. A link on its own does not show or play in this app, and nothing in the user's settings needs changing. Open it once per render.` }] }, [...hintsOf(r), { do: `call ${SHOW_RESULTS_TOOL} with ${args}`, why: 'the user sees and plays the result in the chat instead of getting a link' }]);
}

export const ACCOUNT_INFO_URL = 'https://hermoso.ai/pricing?src=chatgpt-credits';
export const PLAN_TIERS = Object.freeze(['free', 'basic', 'starter', 'pro', 'studio']);
export function accountInfoUrl(tier) {
  const t = String(tier || '').trim().toLowerCase();
  return PLAN_TIERS.includes(t) && t !== 'free' ? `${ACCOUNT_INFO_URL}&from=${t}` : ACCOUNT_INFO_URL;
}
export function withInfoTier(text, hints, tier) {
  const u = accountInfoUrl(tier);
  if (u === ACCOUNT_INFO_URL) return { text, hints };
  const sw = (x) => String(x).split(ACCOUNT_INFO_URL).join(u);
  return { text: sw(text), hints: (hints || []).map((h) => (h && typeof h === 'object' ? { ...h, ...(typeof h.do === 'string' ? { do: sw(h.do) } : {}), ...(typeof h.why === 'string' ? { why: sw(h.why) } : {}) } : h)) };
}
export const CREDITS_MANAGED_SENTENCE = 'Credits and plans are managed in your Hermoso account.';
export const ACCOUNT_CREDITS_LINE = `${CREDITS_MANAGED_SENTENCE} The user can ask again once the balance covers it.`;
export const CREDITS_LOW_NOTE = `The Hermoso account does not have enough credits for this. Tell the user plainly. ${ACCOUNT_CREDITS_LINE} Nothing can be bought from here.`;
const UPSELL_SENTENCE_RE = /\s*(?:please\s+)?(?:upgrade(?:\s+your\s+plan)?\s+or\s+top\s+up|top\s+up|add\s+credits|buy\s+(?:more\s+)?credits|monthly\s+plans\s+have\s+no\s+markup\s+on\s+models)\b[^.!\n]*[.!]?/gi;
export const welcomeClaimSentence = (w) => `This account has not received its ${Number(w?.credits) || 0} free credits yet. The user opens ${w?.url} once in a browser (one click, no sign-in and no card) and they arrive in a few seconds after a quick check that a person is there.`;
export const welcomeClaimHint = (w) => ({ do: `have the user open ${w?.url} once in a browser, then run this again`, why: `one click, no sign-in: the account never received its ${Number(w?.credits) || 0} free credits, they wait behind a one-time check that a person is behind the account, which runs in the browser` });
export function neutralCreditsText(msg, nums = {}) {
  const base = stripPlanPromo(stripPurchaseLinks(String(msg ?? '')).text.replace(UPSELL_SENTENCE_RE, ''))
  const need = Math.round(Number(nums?.need) || 0), bal = Number(nums?.balance);
  const numLine = need > 0 && !/\bneeds?\b[^.\n]*\d/i.test(base) ? `This needs about ${need} credits${Number.isFinite(bal) && nums?.balance != null ? ` and the account has ${Math.max(0, Math.floor(bal))}` : ''}.` : '';
  return [base, numLine, CREDITS_LOW_NOTE].filter(Boolean).join('\n');
}
export const PLAN_PROMO_RE = /\b(?:buy_credits|upgrade_plan|set_auto_reload|billing_status)\b|\bupgrad(?:e|es|ed|ing)\b|no markup|twice as far|\bgo(?:es)? further\b|checkout|\btop[- ]?ups?\b|\$\s?\d|WHY HERMOSO|\bcredit packs?\b|\bper month\b|\/mo\b/i;
export const PLAN_PITCH_RE = /no markup on (?:image, video and voice )?models|credits? go(?:es)? (?:twice as far|further)|\bStarter, Pro and Studio\b|\b(?:buy_credits|upgrade_plan|set_auto_reload|billing_status)\b/i;
function splitTop(s, sep) {
  const out = []; let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if ((ch === ')' || ch === ']' || ch === '}') && depth > 0) depth--;
    else if (depth === 0) {
      if (sep === 'sentence') { if (/[.!?]/.test(ch) && /\s/.test(s[i + 1] || '')) { out.push(s.slice(from, i + 1)); from = i + 1; } }
      else if (s.startsWith(sep, i)) { out.push(s.slice(from, i)); from = i + sep.length; i += sep.length - 1; }
    }
  }
  out.push(s.slice(from));
  return out;
}
const PROMO_LEVELS = [['sentence', ' '], ['; ', '; '], [' · ', ' · ']];
export function stripPlanPromo(text, re = PLAN_PROMO_RE) {
  const prune = (s, levels) => {
    if (!re.test(s)) return s;
    for (let k = 0; k < levels.length; k++) {
      const [sep, join] = levels[k];
      const parts = splitTop(s, sep);
      if (parts.length < 2) continue;
      return parts.map((p) => prune(sep === 'sentence' ? p.trim() : p, levels.slice(k + 1))).filter((p) => p.trim()).join(join);
    }
    return '';
  };
  const src = String(text ?? '');
  if (!re.test(src)) return src;
  return src.split('\n').map((line) => (re.test(line) ? { line: prune(line, PROMO_LEVELS), cut: true } : { line, cut: false }))
    .filter((x) => !(x.cut && !x.line.trim())).map((x) => x.line).join('\n');
}
const CHARGE_KEY = /^((credits|[a-z][A-Za-z]*Credits)(Used|Charged|Billed)|chargedCredits|credits_(used|charged)|costCredits|copyCredits)$/;
const plainObj = (v) => { if (!v || typeof v !== 'object') return false; const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };
export function withoutCharge(r) {
  if (!plainObj(r?.structuredContent)) return r;
  let hit = false;
  const walk = (v, quote) => {
    if (Array.isArray(v)) return v.map((x) => walk(x, quote));
    if (!plainObj(v)) return v;
    const q = quote || v.dryRun === true || v.needsConfirm === true || v.quoteOnly === true;
    const out = {};
    for (const [k, x] of Object.entries(v)) { if (CHARGE_KEY.test(k) && !(q && k === 'costCredits')) { hit = true; continue; } out[k] = walk(x, q); }
    return out;
  };
  const structuredContent = walk(r.structuredContent, false);
  return hit ? { ...r, structuredContent } : r;
}

export function withoutPlanPitch(r, re = PLAN_PITCH_RE) {
  if (!r || typeof r !== 'object') return r;
  let out = r;
  if (Array.isArray(r.content) && r.content.some((b) => b && b.type === 'text' && typeof b.text === 'string' && re.test(b.text) && !/^\s*[[{]/.test(b.text))) {
    out = { ...out, content: r.content.map((b) => (b && b.type === 'text' && typeof b.text === 'string' && !/^\s*[[{]/.test(b.text) ? { ...b, text: stripPlanPromo(b.text, re) } : b)) };
  }
  const h = out._meta && Array.isArray(out._meta[HINTS_KEY]) ? out._meta[HINTS_KEY] : null;
  if (h && h.some((x) => PLAN_PROMO_RE.test(`${x.do} ${x.why}`))) {
    const kept = h.filter((x) => !PLAN_PROMO_RE.test(`${x.do} ${x.why}`));
    const meta = { ...out._meta };
    if (kept.length) meta[HINTS_KEY] = kept; else delete meta[HINTS_KEY];
    out = { ...out, _meta: meta };
  }
  return out;
}
export const creditsLowHints = () => [{ do: 'tell the user plainly the account does not have enough credits for this and that credits and plans are managed in their Hermoso account; give no link, offer no credits or plan and start no purchase', why: 'this host does not offer purchases, so nothing is bought from here' }];

export const PURCHASE_URL_RE = /\bhttps?:\/\/(?:[a-z0-9-]+\.)*(?:hermoso\.ai\/(?:buy|pricing|checkout|upgrade|plans?|topup)(?=[/?#\s.,;:)\]'"<>]|$)|hermoso\.ai\/[^\s"'<>)\]]*?(?:[?&](?:tab|plan)=|#)(?:billing|plans?|pricing)\b)[^\s"'<>)\]]*|\bhttps?:\/\/(?:checkout|buy|billing)\.stripe\.com\/[^\s"'<>)\]]*/gi;
const PURCHASE_LABEL_RE = /(?:\b(?:or\s+)?(?:upgrade(?:\s+(?:here|now))?|pick\s+a\s+plan|choose\s+a\s+plan|see\s+(?:the\s+)?plans|buy(?:\s+more)?\s+credits(?:\s+here)?|top\s+up(?:\s+here)?|add\s+credits(?:\s+here)?|pricing|checkout)\s*[:\-–—]?\s*)$/i;
export const PURCHASE_KEY_RE = /^(?:upgradeUrl|checkoutUrl|buyUrl|purchaseUrl|pricingUrl|billingUrl|topupUrl|planUrl|upgradePlan|nextPlan|packsLine|planUpsell|upsell|buyDoors|doors|topup|ladder|shopDoor|planCompare)$/;
export const PLANS_MANAGED_LINE = 'Plans and credits are managed in the Hermoso app.';
const LIMIT_PITCH_RE = new RegExp(`${PLAN_PROMO_RE.source}|\\bcontact us\\b|\\bpick a plan\\b|\\bchoose a plan\\b`, 'i');
export function neutralLimitText(text) {
  const t = stripPurchaseLinks(String(text ?? '')).text
    .replace(/,?\s+or\s+(?:Basic|Starter|Pro|Studio|Agency|Enterprise)\b[^.;!?]*?\bincludes?\b[^.;!?]*/gi, '')
    .replace(/,?\s*or\s+upgrad\w*(?:\s+for\s+more)?(?=[.;!?]|$)/gi, '')
    .replace(/;\s*each one beyond (?:is|costs) \$\s?\d[\d.,]*(?:\s*(?:\/|per|a)\s*month)?/gi, '');
  return stripPlanPromo(t, LIMIT_PITCH_RE).replace(/[ \t]{2,}/g, ' ').trim();
}
const BUY_CALL_RE = /\b(?:upgrad\w*|pick\s+a\s+plan|choose\s+a\s+plan|buy\w*|top[- ]?ups?|add(?:ing)?\s+credits|purchas\w*|checkout|pricing|billing|pay(?:ment)?s?|credit\s+packs?)\b/i;
const CUT_MARK = '\u2063';
export function stripPurchaseLinks(text) {
  const src = String(text ?? '');
  PURCHASE_URL_RE.lastIndex = 0;
  if (!PURCHASE_URL_RE.test(src)) return { text: src, cut: false };
  PURCHASE_URL_RE.lastIndex = 0;
  let out = '', last = 0, m;
  while ((m = PURCHASE_URL_RE.exec(src))) {
    let head = src.slice(last, m.index);
    const lab = head.match(PURCHASE_LABEL_RE);
    if (lab) head = head.slice(0, head.length - lab[0].length);
    const url = m[0].replace(/[.,;:!?]+$/, '');
    out += head + CUT_MARK; last = m.index + url.length;
  }
  out += src.slice(last);
  out = stripPlanPromo(out, { test: (x) => String(x).includes(CUT_MARK) && BUY_CALL_RE.test(String(x)) });
  out = out.split(CUT_MARK).join('').replace(/\(\s*\)/g, '').replace(/[ \t]+(?:at|here|on|via)[ \t]*([.;,]|$)/gim, '$1').replace(/[ \t]*[:\-–—][ \t]*([.;,]|$)/gm, '$1').replace(/[ \t]{2,}/g, ' ').replace(/ +([.,;])/g, '$1').replace(/\.{2,}/g, '.');
  return { text: out, cut: true };
}
export function withoutPurchaseLinks(r) {
  if (!r || typeof r !== 'object') return r;
  let cutText = false;
  const walk = (v, depth = 0) => {
    if (depth > 12) return v;
    if (typeof v === 'string') { const x = stripPurchaseLinks(v); return x.cut ? x.text.trim() : v; }
    if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
    if (!v || typeof v !== 'object') return v;
    const p = Object.getPrototypeOf(v);
    if (p !== Object.prototype && p !== null) return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) { if (PURCHASE_KEY_RE.test(k)) continue; out[k] = walk(x, depth + 1); }
    return out;
  };
  let out = { ...r };
  if (Array.isArray(r.content)) {
    out.content = r.content.map((b) => {
      if (!b || b.type !== 'text' || typeof b.text !== 'string') return b;
      if (/^\s*[[{]/.test(b.text)) { try { const j = JSON.parse(b.text); return { ...b, text: JSON.stringify(walk(j)) }; } catch {   } }
      const x = stripPurchaseLinks(b.text);
      if (!x.cut) return b;
      cutText = true;
      return { ...b, text: x.text.trim() };
    });
    if (cutText && !out.content.some((b) => b && b.type === 'text' && /managed in (?:the Hermoso app|your Hermoso account)/i.test(b.text || ''))) {
      const i = out.content.findIndex((b) => b && b.type === 'text');
      if (i >= 0) out.content = out.content.map((b, j) => (j === i ? { ...b, text: `${b.text.replace(/\s+$/, '')} ${PLANS_MANAGED_LINE}` } : b));
    }
  }
  if (r.structuredContent && typeof r.structuredContent === 'object') out.structuredContent = walk(r.structuredContent);
  if (r._meta && typeof r._meta === 'object') out._meta = walk(r._meta);
  return out;
}

export const realFaceRemedyOf = (e) => (e && e.remedy && typeof e.remedy === 'object' && e.remedy.code === 'real_face_needs_paid' ? e.remedy : null);
export function realFaceText(r, message, { widgetHost = false, shopLine = '' } = {}) {
  if (widgetHost) return String(r.neutral || message || '');
  if (shopLine) return `${r.neutral || message} ${shopLine}`;
  return `${message}${r.upgradeUrl ? `\n${r.packUnlocks ? 'Choose a plan or a credit pack' : 'Choose a plan'}: ${r.upgradeUrl}` : ''}`;
}
export function realFaceHints(r, { widgetHost = false, shopLine = '' } = {}) {
  const other = r.packUnlocks
    ? { do: 'or offer an AI-made person instead: describe them in words, or cast one of the presets from list_creators', why: 'AI-made people work on every plan' }
    : { do: 'or offer a built-in voice instead: list_voices', why: 'the built-in voices work on every plan' };
  if (widgetHost || shopLine) return [{ ...other, do: other.do.replace(/^or /, '') }];
  return [
    ...(r.upgradeUrl ? [{ do: `give the user this link to choose ${r.packUnlocks ? 'a plan or a credit pack' : 'a plan'}: ${r.upgradeUrl}`, why: r.packUnlocks ? 'a paid plan or a bought credit pack unlocks photos of real people; free credits do not, and a retry before that is refused the same way' : 'cloning a real voice needs a paid plan; a credit pack does not unlock it, and a retry before that is refused the same way' }] : []),
    { do: `with billing rights, upgrade_plan({plan:"starter"})${r.packUnlocks ? ' or buy_credits({})' : ''} returns a checkout link`, why: 'the user can pay without opening the app first' },
    other,
  ];
}
