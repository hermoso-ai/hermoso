
export function silentModelVerdict({ onCameraSpeech = false, modelAudio = false, modelExplicit = false } = {}) {
  if (!onCameraSpeech) return null;
  if (modelAudio) return null;
  return modelExplicit
    ? { action: 'render_silent', reason: 'explicit_pick', why: 'the caller named a model that renders no audio, and a deliberate pick is never coerced — so it renders as chosen, with no voice, and the consequence is stated up front rather than papered over with a dub.' }
    : { action: 'swap', reason: 'auto_pick', why: 'nobody chose this model, and it cannot speak — so it is swapped for one that can, and the swap is announced. A talking head that renders mute is not a defensible default.' };
}

export const TTS_SANCTIONED = [
  { id: 'all_silent_fallback', where: 'a multi-act render whose acts all came back without audio', why: 'a silent talking ad must never ship. A dub is better than silence, and it only runs when there is no model voice to mismatch.' },
  { id: 'user_voice_clone', where: 'a voice the user supplied (their own cloned voice)', why: 'the user supplied their OWN voice. Nothing is being substituted for a model performance — this IS the performance they asked for.' },
  { id: 'offscreen_narration', where: 'faceless boards, audio_delivery:"voiceover"', why: 'no mouth is on screen in the cut being narrated, so there is nothing for the voice to desync from.' },
  { id: 'explicit_avatar_ask', where: 'a talking-portrait avatar the user asked for', why: 'a human explicitly asked for a lip-synced talking portrait from a photo and a line they typed. It is the product, not a routing decision — no ad-render path may reach it.' },
];
export const TTS_SANCTIONED_IDS = TTS_SANCTIONED.map(r => r.id);

export const NATIVE_DIALOGUE_LAW = 'a written script never becomes a separate text-to-speech track; it becomes SPOKEN LINES in the video prompt, with the model\'s own audio on';

export const TTS_IN_RENDER_WHY = "A separate text-to-speech engine is not used inside a video render: its takes carry an accent nobody chose, and the voice of a video is the video model itself, or, where no mouth is on screen, the one narration voice.";

export const TTS_CARVE_OUTS = [
  { id: "human_named_the_engine", where: "change_voice, a presenter re-voiced to a named voice, a talking-portrait avatar, or a raw voice generation", why: "a human asked for this voice by name, so it is the product rather than a routing decision." },
  { id: "language_narrator_cannot_speak", where: "a dub or a voice-over in a language or writing system the narration voice cannot speak", why: "the narration voice cannot say this at all; a different voice is better than none." },
  { id: "word_timed_typography", where: "word-timed template ads whose on-screen turns snap to real word onsets", why: "the format needs word-level timestamps and has no mouth anywhere in it." },
];
export const TTS_CARVE_OUT_IDS = TTS_CARVE_OUTS.map(r => r.id);

const NARRATOR_SCRIPTS = /[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const NAMED_SCRIPTS = ["Arabic", "Cyrillic", "Hebrew", "Greek", "Devanagari", "Bengali", "Thai", "Armenian", "Georgian", "Ethiopic", "Tamil", "Telugu", "Gujarati", "Gurmukhi", "Kannada", "Malayalam", "Sinhala", "Khmer", "Lao", "Myanmar", "Thaana", "Syriac", "Tibetan", "Mongolian"].map(n => [n, new RegExp(`\\p{Script=${n}}`, "u")]);
export function scriptOutsideNarrator(text) {
  let known = 0, other = 0, first = null;
  for (const ch of String(text == null ? "" : text)) {
    if (!/\p{L}/u.test(ch)) continue;
    if (NARRATOR_SCRIPTS.test(ch)) { known++; continue; }
    other++;
    if (!first) first = (NAMED_SCRIPTS.find(([, re]) => re.test(ch)) || ["another writing system"])[0];
  }
  return other > known ? first : null;
}

export function ttsVoiceVerdict({ videoRender = true, carveOut = null, narratorCoversLanguage = true } = {}) {
  if (!videoRender) return { allowed: true, reason: "not_a_video_render", why: "no video is being generated: the voice itself is the product, so the choice is the caller's." };
  const row = TTS_CARVE_OUTS.find(r => r.id === carveOut);
  if (!row) return { allowed: false, reason: "video_render", why: TTS_IN_RENDER_WHY };
  if (row.id === "language_narrator_cannot_speak" && narratorCoversLanguage) return { allowed: false, reason: "narrator_covers_this_language", why: "the language exception was claimed for a language the narration voice speaks. " + TTS_IN_RENDER_WHY };
  return { allowed: true, reason: row.id, why: row.why };
}

export function onCameraSpeaker(creative, { talkingHeadRecipe = false } = {}) {
  const sb = creative?.video_storyboard || {};
  const scenes = Array.isArray(sb.scenes) ? sb.scenes : [];
  const words = (t) => String(t == null ? '' : t).replace(/\[[^\]]*\]/g, '').trim().split(/\s+/).filter(Boolean).length;
  const spoken = scenes.filter(s => words(s?.voiceover) > 0);
  if (!spoken.length) return false;
  const faceless = creative?.render_plan?.on_camera_talent === false;
  if (faceless) return false;
  if (creative?.render_plan?.on_camera_talent === true) return true;
  if (talkingHeadRecipe) return true;
  return spoken.some(s => s?.audio_delivery !== 'voiceover');
}

export function lipSyncForbidden(creative, opts = {}) {
  return onCameraSpeaker(creative, opts);
}
