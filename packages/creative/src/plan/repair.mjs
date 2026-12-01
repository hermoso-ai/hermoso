
import * as SR from '../craft/spoken-register.mjs';
import { CREATOR_MODES, resolvePresence } from '../craft/format-presence.mjs';
import { dropStatedLength, dropUnaskedEndCard } from '../craft/template-plan-length.mjs';
import { voWordBand, voWordBandForClips, voActWordCap, voSpeechWps, VO_SPEECH_WPS, VO_ACT_TAIL, VO_SEAM_TAIL, retimeSpokenBeats } from '../craft/vo-density.mjs';
import { voFactLaw, inventedSpecifics } from '../craft/vo-invention.mjs';
import { boardLocks, verbatimLaw, verbatimRewriteVerdict, lockedOverBudget } from '../craft/verbatim-lock.mjs';
import { SPOKEN_REG, QUIET_FILM_RECIPE } from '../recipes/index.mjs';
import { completeJson } from '../llm.mjs';

let _signal = () => {};
const recordSignal = (name, data) => { try { _signal(name, data); } catch {} };

/** Does the template's `requires` exceed the brand's inventory ({ products, screens, hasAttachedProduct })? */
export function templateGap(templates, templateId, inventory) {
  const t = (templates || []).find((x) => x && x.id === templateId);
  const req = (t && t.requires) || {};
  const inv = inventory || {};
  if (req.productPhotos) {
    const have = +inv.products || 0;
    const eff = req.productPhotos <= 1 ? Math.max(have, inv.hasAttachedProduct ? 1 : 0) : have;
    if (eff < req.productPhotos) return { kind: 'productPhotos', need: req.productPhotos, have };
  }
  if (req.appScreens) {
    const have = +inv.screens || 0;
    if (have < req.appScreens) return { kind: 'appScreens', need: req.appScreens, have };
  }
  return null;
}

export const CAROUSEL_RECIPE_IDS = new Set(['slideshow', 'listicle', 'carousel_ad']);
export const stripStageTags = (t) => String(t || '').replace(/\[[^\]]+\]/g, '').replace(/\s*[—–-]\s*([.,!?])/g, '$1').replace(/\s+([.,!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
export function isChromeEndcardScene(sc) {
  if (!sc) return false;
  if (String(sc.voiceover || '').replace(/\[[^\]]*\]/g, ' ').trim()) return false;
  const t = `${sc.visual || ''} ${sc.on_screen || ''}`.toLowerCase();
  if (!t.trim()) return false;
  const noHuman = !/\b(she|he|her|his|they|hand|hands|holds?|holding|face|smil|laugh|walk|sip|pour|reach|turn|creator|person|man|woman|guy|girl|model|talent|customer|wear|bite|bites|eat|eats|eating|chew|taste|tastes)\b/.test(t);
  if (/\bend[\s-]?cards?\b|\btitle\s*cards?\b/.test(t)) return true;
  if (/\bend[\s-]?frames?\b|\blogo\s*lock[\s-]?ups?\b|\bwordmarks?\b/.test(t)) return noHuman;
  const flatGround = /#[0-9a-f]{3,6}\b/.test(t) || /\b(solid|flat|clean|plain|blank)\s+[a-z#0-9]*\s*(background|backdrop|ground|screen|frame|card)\b/.test(t);
  const brandMarkCentered = /\b(logo|wordmark|brand\s*mark|brand\s*name|monogram|app\s*icon)\b/.test(t) && /\b(center|centre|centered|centred|middle|lock[\s-]?up)\b/.test(t);
  return flatGround && brandMarkCentered && noHuman;
}
const _SCRUB_STOP = new Set(['home','shop','store','brand','goods','company','studio','group','club','labs','daily','fresh','clean','natural','beauty','wellness','fitness','health','style','living','collective','skincare','organic']);
export function foreignMarkNames(brand, inspiration, reference) {
  const own = String(brand?.name || '').toLowerCase().trim();
  const ownTokens = new Set(own.split(/\s+/).filter(w => w.length >= 3));
  const raw = []
    .concat(Array.isArray(brand?.competitors) ? brand.competitors : [])
    .concat(Array.isArray(inspiration) ? inspiration.map(a => a && a.advertiser) : [])
    .concat(reference && reference.advertiser ? [reference.advertiser] : []);
  const out = new Map();
  for (const n0 of raw) {
    const n = String(n0 || '').trim();
    const low = n.toLowerCase();
    if (low.length < 4) continue;
    if (own && (low === own || own.includes(low) || low.includes(own))) continue;
    if (_SCRUB_STOP.has(low) || ownTokens.has(low)) continue;
    out.set(low, n);
  }
  return [...out.keys()];
}
export function scrubForeignMarks(creative, brand, inspiration, reference) {
  try {
    const ic = creative && creative.image_concept;
    if (!ic || typeof ic.prompt !== 'string' || !ic.prompt) return;
    const names = foreignMarkNames(brand, inspiration, reference);
    if (!names.length) return;
    const ownName = String((brand && brand.name) || 'the brand');
    let hit = null, out = ic.prompt;
    for (const low of names) {
      const re = new RegExp('\\b' + low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi');
      if (re.test(out)) { hit = low; out = out.replace(re, ownName); }
    }
    if (hit) { creative.image_concept.prompt = out; recordSignal('image_foreign_mark_scrubbed', { name: hit.slice(0, 40), brand: ownName.slice(0, 40) }); }
  } catch {}
}
export function stripPaintedCardsFromVisual(visual) {
  const v = String(visual || '');
  if (!v.trim()) return v;
  const CARD = /\b(?:end|title|closing|final|outro)[\s-]?(?:cards?|frames?|slates?)\b|\bcartes?\s+(?:finale|de\s+fin|titre)\b|\b[eé]cran\s+(?:final|titre|de\s+fin)\b|\bend(?:karte|bild)\b|\b(?:schluss|titel)karte\b|\btarjeta\s+(?:final|de\s+cierre|de\s+t[ií]tulo)\b|\bcartela\s+final\b|\b(?:scheda|schermata)\s+finale\b|\bcart[aã]o\s+final\b|\beindkaart\b/i;
  const TEXT = /\b(?:on[\s-]?screen\s+(?:text|words|copy|title)|text\s+overlay|texte\s+(?:[àa]\s+l['’]\s*[eé]cran|superpos[eé])|texte\s+affich[eé]|texto\s+(?:en\s+pantalla|superpuesto)|bildschirmtext|testo\s+(?:a\s+schermo|sovrapposto)|texto\s+na\s+tela|lower[\s-]?third)\b/i;
  const LOGO = /\b(?:logos?|wordmarks?|logotipos?|logotype|brand\s*mark)\b/i;
  const PLACED = /\b(?:center(?:ed)?|centre(?:d)?|centr[eé]e?s?|centrad[oa]s?|zentriert|centrato|lock[\s-]?up|overlay|superpos[eé]e?|above|below|au[\s-]dessus|en\s+dessous|sous\s+le|debajo|encima|unterhalb|oberhalb|sotto|sopra|displayed?|affich[eé]e?s?|appears?|appara[iî]t|muestra|zeigt)\b/i;
  const bad = (s) => CARD.test(s) || TEXT.test(s) || (LOGO.test(s) && PLACED.test(s));
  const TC = /^\s*(\d+(?:[.,]\d+)?\s*[-–]\s*\d+(?:[.,]\d+)?\s*s\b\s*:?)/i;
  const parts = v.split(/(?<=[.!?])\s+(?=[^\s])/);
  let hit = false, lastTc = '';
  const out = [];
  for (const p of parts) {
    const tc = p.match(TC);
    if (tc) lastTc = tc[1];
    if (bad(p)) {
      hit = true;
      if (tc) out.push(`${tc[1].replace(/\s*:?\s*$/, '')} : hold the previous shot to the end; no card, no logo, no text.`);
      continue;
    }
    out.push(p);
  }
  return hit ? out.join(' ').replace(/\s{2,}/g, ' ').trim() : v;
}
export function repairRenderPlan(creative, { askedSeconds = null, askedAudio = null, askedTalent = null, inventory = null, askText = '', maxSeconds = 180, templates = [], maxClipSeconds = 15, onSignal = null } = {}) {
  _signal = typeof onSignal === 'function' ? onSignal : () => {};
  const oneClipMaxSeconds = () => Math.max(4, +maxClipSeconds || 15);
  const _templateIds = new Set((templates || []).map((t) => t && t.id).filter(Boolean));
  const _maxDur = Math.max(4, Math.min(240, +maxSeconds || 180));
  const _rp0 = (creative.render_plan && typeof creative.render_plan === 'object') ? creative.render_plan : {};
  if (String(_rp0.next_action || '') === 'use_template') {
    const _tid = String(_rp0.template_id || '');
    const _gap = _templateIds.has(_tid) ? templateGap(templates, _tid, inventory) : null;
    if (_templateIds.has(_tid) && !_gap) { creative.render_plan = { next_action: 'use_template', template_id: _tid }; if (typeof creative.concept === 'string') creative.concept = dropUnaskedEndCard(dropStatedLength(creative.concept), askText); return; }
    if (_gap) recordSignal('template_requires_unmet', { id: _tid.slice(0, 40), kind: _gap.kind, need: _gap.need, have: _gap.have });
    else recordSignal('template_id_stripped', { id: _tid.slice(0, 40) });
    delete _rp0.next_action; delete _rp0.template_id;
  }
  const sb = creative?.video_storyboard; if (!sb || !Array.isArray(sb.scenes) || !sb.scenes.length) return;
  for (const sc of sb.scenes) {
    if (!sc || typeof sc.visual !== 'string' || isChromeEndcardScene(sc)) continue;
    const clean = stripPaintedCardsFromVisual(sc.visual);
    if (clean !== sc.visual) { recordSignal('painted_card_stripped', { chars: sc.visual.length - clean.length }); sc.visual = clean; }
  }
  const wordsOf =(t) => stripStageTags(t).split(/\s+/).filter(Boolean).length;
  const voWords = sb.scenes.reduce((a, s) => a + wordsOf(s.voiceover), 0);
  const rp = (creative.render_plan && typeof creative.render_plan === 'object') ? creative.render_plan : {};
  const _creatorMode = CREATOR_MODES.includes(rp.creator_mode) ? rp.creator_mode : null;
  const _pres = resolvePresence({ recipe: creative.recipe, declared: rp.on_camera_talent, asked: askedTalent, creatorMode: _creatorMode });
  let ocTalent = _pres.talent;
  if (_pres.flipped) recordSignal(_pres.source === 'asked' ? 'brief_fidelity_repair' : 'format_presence_repair', { field: 'talent', from: rp.on_camera_talent, to: ocTalent, asked: askedTalent || undefined, source: _pres.source, recipe: String(creative.recipe || '').slice(0, 40) });
  const sumSecs = sb.scenes.reduce((a, s) => a + (+s.seconds || 0), 0);
  let dur = Math.round(+rp.duration_seconds || 0) || Math.round(sumSecs) || Math.max(5, Math.min(60, Math.round(voWords / 2.2))) || 15;
  dur = Math.max(4, Math.min(_maxDur, dur));
  let holdExtend = 0;
  if (+askedSeconds > 0) {
    let a = Math.max(4, Math.min(_maxDur, Math.round(+askedSeconds)));
    dur = a;
  }
  const speakers = new Set(sb.scenes.map(s => String(s.speaker || '').trim().toLowerCase()).filter(Boolean));
  if (speakers.size >= 2 && dur > oneClipMaxSeconds()) dur = oneClipMaxSeconds();
  const _isCharDemo = (sb.is_demonstration === true || creative.is_demonstration === true) && dur > 15;
  { const _oneTake = oneClipMaxSeconds(); if (voWords > 0 && ocTalent === true && dur > _oneTake && !(+askedSeconds > _oneTake) && !_isCharDemo) dur = _oneTake; }
  const _oneClipMax = oneClipMaxSeconds();
  let structure = CAROUSEL_RECIPE_IDS.has(String(creative.recipe || '')) ? 'carousel'
    : (dur > _oneClipMax ? 'stitched_acts' : 'single_clip');
  let audio = ['native_speech', 'voiceover_dub', 'sound_design_only'].includes(rp.audio_mode) ? rp.audio_mode : null;
  if (askedAudio == null && ocTalent !== true && /^(product_film|food_film)$/.test(String(creative.recipe || '')) && audio !== 'sound_design_only' && voWords > 0) { recordSignal('format_audio_repair', { recipe: String(creative.recipe), from: audio, to: 'sound_design_only' }); audio = 'sound_design_only'; }
  if (askedAudio === 'voice' && audio === 'sound_design_only' && voWords > 0) { const to = ocTalent === false ? 'voiceover_dub' : 'native_speech'; recordSignal('brief_fidelity_repair', { field: 'audio', from: 'sound_design_only', to, asked: 'voice' }); audio = to; }
  else if (askedAudio === 'silent' && audio && audio !== 'sound_design_only' && voWords > 0 && !boardLocks(sb).length) { recordSignal('brief_fidelity_repair', { field: 'audio', from: audio, to: 'sound_design_only', asked: 'silent' }); audio = 'sound_design_only'; }
  if (audio === 'sound_design_only' && voWords > 0) {
    for (const sc of sb.scenes) { if (sc.voiceover) { const _bare = stripStageTags(sc.voiceover); if (!sc.on_screen && _bare && _bare.split(/\s+/).filter(Boolean).length <= 8) sc.on_screen = _bare; sc.voiceover = ''; } }
    if (sb.cta && !sb.scenes.some(sc => sc.on_screen === sb.cta)) {  }
  }
  if (voWords === 0) audio = 'sound_design_only';
  if (!audio) audio = voWords > 0 ? (ocTalent === false ? 'voiceover_dub' : 'native_speech') : 'sound_design_only';
  if (ocTalent === false && (askedTalent === 'none' || _pres.source === 'format') && audio === 'native_speech') { recordSignal('brief_fidelity_repair', { field: 'audio', from: 'native_speech', to: 'voiceover_dub', asked: askedTalent === 'none' ? 'talent_none' : 'format_none' }); audio = 'voiceover_dub'; }
  if (structure !== 'carousel' && sb.scenes.length > 1 && isChromeEndcardScene(sb.scenes[sb.scenes.length - 1])) {
    const dropped = sb.scenes.pop();
    const carry = Math.max(0, +dropped.seconds || 0);
    const last = sb.scenes[sb.scenes.length - 1];
    last.seconds = Math.max(0.5, (+last.seconds || 0) + carry);
    last.arc_role = 'close';
    recordSignal('endcard_beat_redistributed', { recipe: creative.recipe, scenes: sb.scenes.length, carried_seconds: carry });
  }
  if (structure !== 'carousel') {
    const n = sb.scenes.length;
    const explicit = sb.scenes.filter(s => +s.seconds > 0).length;
    if (!explicit) sb.scenes.forEach(s => { s.seconds = Math.round((dur / n) * 10) / 10; });
    else {
      const cur = sb.scenes.reduce((a, s) => a + Math.max(0.5, +s.seconds || dur / n), 0);
      if (Math.abs(cur - dur) > Math.max(1.5, dur * 0.1)) { const k = dur / cur; sb.scenes.forEach(s => { s.seconds = Math.round(Math.max(0.5, +s.seconds || dur / n) * k * 10) / 10; }); }
    }
  }
  const _declNA = String(rp.next_action || '');
  if (_declNA === 'generate_image') recordSignal('render_plan_format_flip', { declared: 'generate_image', structure, recipe: String(creative.recipe || '').slice(0, 40) });
  const _castTalk = ocTalent === true && audio === 'native_speech';
  const next_action = structure === 'carousel' ? 'paint_key_frames'
    : structure === 'stitched_acts' ? (_declNA === 'generate_video' && _castTalk ? 'generate_video' : 'paint_key_frames')
    : (_declNA === 'generate_video' ? 'generate_video' : 'paint_opening_frame');
  creative.render_plan = { duration_seconds: dur, structure, audio_mode: audio, on_camera_talent: typeof ocTalent === 'boolean' ? ocTalent : audio === 'native_speech', next_action, ...(holdExtend > 0 ? { hold_extend_seconds: holdExtend } : {}), ...(_creatorMode ? { creator_mode: _creatorMode } : {}) };
  creative.presence = { talent: creative.render_plan.on_camera_talent, source: _pres.source === 'none' ? 'plan' : _pres.source, format: _pres.format };
}
export async function enforceVoBudget(creative, facts = '', ctx = null, { maxClipSeconds = 15, onSignal = null, speechRates = null } = {}) {
  _signal = typeof onSignal === 'function' ? onSignal : () => {};
  const _log = ctx?.log || { info() {}, warn() {}, error() {} };
  const oneClipMaxSeconds = () => Math.max(4, +maxClipSeconds || 15);
  const sb = creative?.video_storyboard; if (!sb || !Array.isArray(sb.scenes) || !ctx?.providers?.text) return;
  const _locks = boardLocks(sb);
  const _lockedNorm = new Set(_locks.map(l => String(l || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean));
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const seen = new Set();
  for (const s of sb.scenes) {
    if (!s.voiceover) continue;
    const kept = (String(s.voiceover).match(/[^.!?]+[.!?]*/g) || [s.voiceover]).filter(x => { const n = norm(x); if (!n) return false; if (_lockedNorm.has(n)) return true; if (n.split(' ').length < 3) return true; if (seen.has(n)) return false; seen.add(n); return true; });
    s.voiceover = kept.join('').replace(/\s+/g, ' ').trim();
  }
  const rp = creative?.render_plan || {};
  const _quietRegister = /asmr/i.test(String(creative?.hook_mechanic || '')) || QUIET_FILM_RECIPE(String(creative?.recipe || ''));
  const _register = SR.REGISTERS.includes(creative?.spoken_register) ? creative.spoken_register : SPOKEN_REG(String(creative?.recipe || ''));
  const _talkReg = _register !== 'commercial';
  const _svNames = [...(Array.isArray(creative?._voNames) ? creative._voNames : []), creative?.brand?.name, creative?.featured_product, ...(Array.isArray(creative?.brand?.products) ? creative.brand.products.map(p => (p && typeof p === 'object') ? (p.name || p.title || '') : String(p || '')) : [])].filter(Boolean);
  const _svMono = _register === 'authentic' && !(creative?.video_storyboard?.scenes || []).some(s => String(s?.speaker || '').trim());
  const _fd = SR.fitDirections(_register);
  const dur = Math.round(+rp.duration_seconds || 0) || sb.scenes.reduce((s, x) => s + (+x.seconds || 0), 0) || 15;
  const wordsOf = (t) => stripStageTags(t).split(/\s+/).filter(Boolean).length;
  const words = sb.scenes.reduce((a, s) => a + wordsOf(s.voiceover), 0);
  const _clipCap = oneClipMaxSeconds();
  const _shortsFloor = !!(creative?.shorts && creative.shorts.preset);
  const _wps = voSpeechWps(creative?.vmodel, speechRates);
  const _boardClipCap = (Number.isInteger(creative?.board_slots) && creative.board_slots > 0) ? ((sec, cap) => Math.max(voWordBand(sec).min, Math.min(cap, voWordBand(sec).max))) : ((sec, cap) => cap);
  const isActs = rp.structure === 'stitched_acts';
  const _talkScript = _talkReg || rp.on_camera_talent === true || _shortsFloor;
  const actCaps = isActs ? sb.scenes.map((s, i) => _boardClipCap(+s.seconds || 15, voActWordCap(+s.seconds || 15, i < sb.scenes.length - 1 ? VO_SEAM_TAIL : VO_ACT_TAIL, _wps, _talkScript))) : null;
  const budget = isActs ? actCaps.reduce((a, b) => a + b, 0) : voActWordCap(Math.min(dur, _clipCap), VO_ACT_TAIL, _wps, _talkScript);
  const actOver = isActs && sb.scenes.some((s, i) => wordsOf(s.voiceover) > Math.round(actCaps[i] * 1.1));
  const _insertsOf = (s) => SR.silentInsertSeconds(s, +s.seconds || 0);
  const _rt = isActs ? { changed: false, deficitSeconds: 0, scenes: sb.scenes } : retimeSpokenBeats(sb.scenes, { wps: _wps, tail: VO_ACT_TAIL, wordsOf, insertsOf: _insertsOf });
  if (_rt.changed) sb.scenes.forEach((sc, i) => { sc.seconds = _rt.scenes[i].seconds; });
  const beatOver = _rt.deficitSeconds > 0.3;
  const _lastSpokenIdx = sb.scenes.map((s, i) => (wordsOf(s.voiceover) ? i : -1)).filter(i => i >= 0).pop();
  const _beatCaps = (!isActs && beatOver && sb.scenes.some(s => _insertsOf(s) > 0)) ? sb.scenes.map((s, i) => wordsOf(s.voiceover) ? Math.max(3, Math.floor(Math.max(0, (+s.seconds || 0) - _insertsOf(s) - (i === _lastSpokenIdx ? VO_ACT_TAIL : 0)) * _wps)) : 0) : null;
  const _compressCap = _beatCaps ? Math.min(budget, _beatCaps.reduce((a, b) => a + b, 0)) : budget;
  const fits = (!words || words <= Math.round(budget * 1.1)) && !actOver && !beatOver;
  const _floorClips = isActs ? sb.scenes.map(s => Math.max(2, +s.seconds || 15)) : [Math.min(dur, _clipCap)];
  const _floorMin = _shortsFloor ? Math.max(voWordBandForClips(_floorClips).min, Math.round(budget * 0.9))
    : voWordBandForClips(_floorClips).min;
  const _spokenBoard = words > 0 && rp.on_camera_talent === true && rp.audio_mode !== 'sound_design_only';
  const actFloors = isActs ? _floorClips.map(sec => voWordBand(sec).min) : null;
  const actUnder = isActs && _spokenBoard && sb.scenes.some((s, i) => { const w = wordsOf(s.voiceover); return w > 0 && w < Math.round(actFloors[i] * 0.85); });
  const under = fits && _spokenBoard && (words < Math.round(_floorMin * (_shortsFloor ? 1 : 0.85)) || actUnder);
  const _listy = _talkReg && !_quietRegister ? SR.scriptedLines(sb.scenes.map(s => stripStageTags(String(s.voiceover || ''))), { names: _svNames, monologue: _svMono, closeAsked: creative?.cta_asked === true }) : [];
  const _listyScenes = new Set(_listy.map(l => l.scene));
  const _naturalizeOnly = fits && !under && _listy.length > 0;
  const _listyNote = _listy.length && !_naturalizeOnly ? ` ALSO: ${_listy.slice(0, 6).map(l => `${JSON.stringify(l.line)}${l.why ? ` (${l.why})` : ''}`).join(', ')} read like a spec sheet, slip on grammar or use a shape real creators never use; rewrite each as one natural, grammatical spoken sentence with its own verb, adding no fact.` : '';
  if (fits && !under && !_naturalizeOnly) return;
  const _lockOver = !under && lockedOverBudget({ locks: _locks, budgetWords: budget });
  if (_lockOver) { sb._verbatimNote = ` ⚠ ${_lockOver.lockedWords} words of this script are lines you asked to be said exactly, against about ${_lockOver.budgetWords} words that fit a ${dur}s ad — the script was left as written rather than shortening a locked line. Either lengthen the ad or shorten the required wording.`; _log.warn('[vo-budget] locked lines exceed the clip budget — script left unchanged', _lockOver); return; }
  const _vLaw = verbatimLaw(_locks);
  try {
    if (under && _quietRegister) { _log.info(`[vo-budget] ${words} words left as written: a macro/ASMR board is quiet by design, the density floor does not apply`); return; }
    if (under && creative?.draft) { _log.info(`[vo-budget] ${words} words left as written: a draft is the opening of the ask, trimmed from the user's own words, never deepened`); return; }
    const _fLaw = voFactLaw(facts);
    const schema = { type: 'object', additionalProperties: false, properties: { voiceovers: { type: 'array', items: { type: 'string' }, description: 'one rewritten voiceover per scene, SAME order and count; empty string for a silent scene' } }, required: ['voiceovers'] };
    const out = await completeJson(ctx, { maxTokens: 800, schema,
      system: under
        ? `You LENGTHEN a video ad's voiceover so it actually FILLS the spot the user asked for. The script below runs about ${Math.round(words / _wps)} seconds of speech against a ${dur}-second ad, so ${isActs ? 'part of the ad' : 'most of the ad'} would play in silence. Rewrite it to total ${_floorMin}–${Math.round(_floorMin * 1.15)} words${isActs ? `. EVERY SCENE IS A SEPARATELY RENDERED CLIP and only its OWN words can fill it — each scene below carries its own word RANGE, and every scene must land INSIDE its own range (never below the low end: a scene under it plays as dead air; never above the high end: its clip cuts the speech off mid-word). Do NOT solve a short scene by adding words to a different one. Every sentence must COMPLETE inside its own scene, never continuing into the next` : ''}. KEEP every existing line's meaning, order and voice — you are ADDING substance, never replacing the script. ${_fd.lengthen} NEVER pad — no filler, no restating a line you already wrote, no "and honestly", no repeated praise, no synonyms for the same claim; every added sentence must carry NEW information. Keep every line's FIRST spoken word on content — never open with OK/Okay/Alright/So/Yeah so/Um/Well/Like/Wait/Hold on.${_listyNote}${_vLaw}${_fLaw}`
        : _naturalizeOnly
        ? `You fix the spoken lines of a video ad so they sound like a real person talking. ${_fd.naturalize} The lines to fix: ${_listy.slice(0, 6).map(l => `${JSON.stringify(l.line)}${l.why ? ` (${l.why})` : ''}`).join(', ')}. Return every scene's voiceover in order (a scene you do not touch comes back exactly as written; empty string for a silent scene).${_listyNote}${_vLaw}${_fLaw}`
        : isActs
        ? `You compress a stitched multi-act video ad's voiceover so every scene's lines truly FIT their own clip with a clean tail. Each scene below is a SEPARATELY RENDERED clip whose audio is CUT DEAD at its boundary: scene N's lines must land INSIDE its own word range (given per scene, sized from the delivered read rate of ~${VO_SPEECH_WPS} words/sec so the speech FINISHES about a second before that clip ends — never running to the boundary where the cut clips it mid-word, and never so short that the clip plays out in silence), and every sentence must COMPLETE inside its own scene — NEVER continue a sentence from one scene into the next. Preserve the hook's punch and the LOGICAL CHAIN — every sentence must follow from the one before it (no orphaned references like "you literally can" with its setup cut). ${_fd.compress} Keep every rewritten line's FIRST spoken word on content — never open a line with OK/Okay/Alright/So/Yeah so/Um/Well/Like/Wait/Hold on (warmup tokens; fine mid-sentence, banned as the literal first word only).${_listyNote}${_vLaw}${_fLaw}`
        : `You compress a video ad's voiceover so it truly FITS the clip with a clean tail: the total across all lines must be AT MOST ${_compressCap} words${_beatCaps ? ', and each scene AT MOST the words given on its own line (a scene\'s silent inserts, where nobody speaks, are already taken out of its time)' : ''} (sized so the speech FINISHES about a second before the ${dur}s clip ends, at the delivered read rate of ~${VO_SPEECH_WPS} words/sec — never running speech to the very end where it gets cut off). Preserve the hook's punch and the LOGICAL CHAIN — every sentence must follow from the one before it (no orphaned references like "you literally can" with its setup cut). ${_fd.compress} Keep every rewritten line's FIRST spoken word on content — never open a line with OK/Okay/Alright/So/Yeah so/Um/Well/Like/Wait/Hold on (warmup tokens; fine mid-sentence, banned as the literal first word only).${_listyNote}${_vLaw}${_fLaw}`,
      messages: [{ role: 'user', content: sb.scenes.map((s, i) => `Scene ${i + 1} (${s.seconds || '?'}s${isActs ? `, ${actFloors[i]}–${actCaps[i]} words` : ''}${_beatCaps && _beatCaps[i] && !under && !_naturalizeOnly ? `, at most ${_beatCaps[i]} words${_insertsOf(s) > 0 ? `, ${(+_insertsOf(s)).toFixed(1)}s of it silent inserts` : ''}` : ''}): ${s.voiceover || '(silent)'}`).join('\n') }] });
    if (Array.isArray(out.voiceovers) && out.voiceovers.length === sb.scenes.length) {
      const _dropped = _locks.length ? verbatimRewriteVerdict({ after: out.voiceovers.join(' \n '), locks: _locks }) : null;
      if (_dropped) {
        sb._verbatimNote = ` ⚠ The script was left exactly as written: fitting it to a ${dur}s ad would have re-worded ${_dropped.dropped.length} of the ${_dropped.locks} line(s) you asked to be said exactly (${_dropped.dropped.map(l => JSON.stringify(l)).join(', ')}). Shorten the rest of the script, or give the ad more room.`;
        _log.warn('[vo-budget] rewrite REJECTED — it dropped a locked line', { dropped: _dropped.dropped });
        return;
      }
      const _before = sb.scenes.map(s => s.voiceover || '').join(' \n ');
      const _inv = inventedSpecifics({ before: _before, after: out.voiceovers.join(' \n '), facts });
      if (_inv) {
        _log.warn('[vo-budget] rewrite REJECTED — it invented specifics no input supplied', { invented: _inv.invented });
        try { recordSignal('vo_rewrite_invented', { invented: _inv.invented.slice(0, 8), direction: under ? 'expand' : 'compress' }); } catch {}
        return;
      }
      const _afterWords = out.voiceovers.reduce((a, v) => a + wordsOf(v), 0);
      const _expandMax = Math.max(Math.round(budget * 1.1), Math.round(_floorMin * 1.15));
      if (under && _afterWords > _expandMax) {
        _log.warn(`[vo-budget] expansion REJECTED — ${words} → ${_afterWords} words overshoots the ${_expandMax}-word ceiling for a ${dur}s clip`);
        try { recordSignal('vo_expand_overshoot', { from: words, to: _afterWords, cap: budget, seconds: dur }); } catch {}
        return;
      }
      sb.scenes.forEach((s, i) => { if (!wordsOf(s.voiceover)) return; if (_naturalizeOnly && (!String(out.voiceovers[i] || '').trim() || !_listyScenes.has(i))) return; s.voiceover = out.voiceovers[i] || ''; });
      _log.info(`[vo-budget] script ${under ? 'expanded' : _naturalizeOnly ? 'naturalized' : 'compressed'} ${words} → ${sb.scenes.reduce((a, s) => a + wordsOf(s.voiceover), 0)} words for a ${dur}s clip${_locks.length ? ` (${_locks.length} locked line(s) intact)` : ''}`);
    }
  } catch (e) { _log.error('[vo-budget]', e.message); }
}


export const REFUSAL_TELLS = [
  /this\s+isn.?t\s+an?\s+(ad|creative)\s*(brief|request)?/i,
  /not\s+an?\s+ad\s*(brief|request)/i,
  /the\s+user\s+(?:asked|is\s+asking|wants)\s+(?:(?:for|about|to\s+(?:see|list|check|read|get|know))\s+)?(?:about\s+|a\s+list\s+of\s+)?(?:their|his|her|your|my)\s+(?:\w+\s+){0,2}?(?:accounts?|campaigns?|connections?|connectors?|integrations?|billing|invoices?|subscription|settings|analytics|credit(?:s)?)\b(?!\s+(?:name|handle|tag))/i,
  /the\s+user\s+(?:asked|is\s+asking)\s+(?:an?|the)\s+(?:[\w/-]+\s+){0,3}question\b/i,
  /account[- ]management\s+question/i,
  /operational\s+request/i,
  /needs?\s+the\s+connected[- ]accounts?\s+tool/i,
];
export function creativeIsRefusal(creative, trace = null) {
  if (!creative || typeof creative !== 'object') return null;
  const INTERNAL = new Set(['rationale', 'reasoning', 'why', 'notes', 'note', 'thinking', 'plan_rationale', '_debug']);
  const SERVER_OWNED = new Set(['video_preset', 'market_accent', 'presence_note', 'cast', 'draft', 'reference_watched', 'format_note', 'hook_note', 'budget_pick']);
  const hits = [];
  const walk = (node, key) => {
    if (hits.length) return;
    if (SERVER_OWNED.has(key)) return;
    if (typeof node === 'string') {
      if (INTERNAL.has(key)) return;
      const own = node.replace(/\s*ACCENT:[^\n]*/g, '');
      for (const re of REFUSAL_TELLS) if (re.test(own)) { if (trace) { trace.rule = REFUSAL_TELLS.indexOf(re); trace.field = String(key || '').slice(0, 40); } hits.push(own.slice(0, 200)); return; }
      return;
    }
    if (Array.isArray(node)) { for (const v of node) walk(v, key); return; }
    if (node && typeof node === 'object') { for (const [k, v] of Object.entries(node)) walk(v, k); }
  };
  walk(creative, '');
  return hits[0] || null;
}

