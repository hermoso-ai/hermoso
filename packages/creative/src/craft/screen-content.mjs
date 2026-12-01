const SCREEN_NOT_A_DEVICE_RE = /\b(?:on|off|full|split|green|blue)[\s-]screen\b|\bscreen[\s-]?print(?:ed|ing|s)?\b|\bscreen(?:shot|play|writer|ing)s?\b|\btv (?:spot|commercial|ad)s?\b|\b(?:vitamin|effervescent|dishwasher|chewable|cleaning|water|pill|supplement)\s+tablets?\b|\b(?:filmed|shot|recorded|selfie|vlog(?:ged)?)\b[^.]{0,30}?\b(?:on|with) (?:her|his|their|a|the) (?:phone|iphone|smartphone)\b/gi;
const SCREEN_DEVICE_RE = /\b(?:laptops?|macbooks?|notebook computers?|computers?|imacs?|monitors?|screens?|touchscreens?|phones?|smartphones?|iphones?|cell ?phones?|tablets?|ipads?|tvs?|televisions?|smart ?watch(?:es)?|kiosks?|billboards?|jumbotrons?|digital (?:signs?|signage|displays?))\b/i;
const SCREEN_FREE_SHOT = 'every screen in this shot reads as content-free at a glance: turned away from the lens, edge-on, or soft and out of focus, at most a soft glow of plain colour, with no words, letters, numbers, interface, menus or messages on it; the work shows through the hands, the face and the reaction';
function textShowsScreen(t) { return SCREEN_DEVICE_RE.test(String(t || '').replace(SCREEN_NOT_A_DEVICE_RE, ' ')); }
function sceneShowsScreen(s) { return !!s && typeof s === 'object' && textShowsScreen([s.visual, s.action].filter(Boolean).join(' ')); }
function guardScreenContent(scenes, { skipFirst = false, off = false } = {}) {
  if (off || !Array.isArray(scenes)) return { scenes, changed: 0 };
  let changed = 0;
  const out = scenes.map((s, i) => {
    if ((skipFirst && i === 0) || !sceneShowsScreen(s)) return s;
    const v = String(s.visual || '').trim();
    if (v.includes(SCREEN_FREE_SHOT)) return s;
    changed++;
    return { ...s, visual: `${v}${v && !/[.!?)]$/.test(v) ? '.' : ''} (${SCREEN_FREE_SHOT}.)`.trim() };
  });
  return { scenes: out, changed };
}
export { SCREEN_NOT_A_DEVICE_RE, SCREEN_DEVICE_RE, SCREEN_FREE_SHOT, textShowsScreen, sceneShowsScreen, guardScreenContent };

export const SCREEN_PLANNER_RULE = 'SCREENS SHOW NO WORDS: video and image models cannot draw readable text, so a laptop, phone, tablet, monitor, TV or billboard whose contents a scene describes comes out as gibberish. NEVER write what is on a screen into a visual or action: no UI labels, button names, menu items, messages, chat bubbles, notifications, dashboard figures, URLs, prices or app layout. Write the posture, hands, gaze and reaction instead ("she types fast, then grins at the screen"), and keep any screen in frame turned away from the lens, edge-on or soft. When the viewer must SEE the brand app or site, write that shot as the device showing the app ("her laptop showing the app") and say nothing about what is on it: the real app screens are laid over that moment as a full-frame cutaway in the edit. Words the viewer must read ride on_screen, never the screen in the scene.';

export function applyScreenContentGuard(creative, { siteAsked = false } = {}) {
  const sb = creative && creative.video_storyboard;
  if (!sb || !Array.isArray(sb.scenes)) return { changed: 0 };
  const baked = creative.baked_in_scene_text ?? sb.baked_in_scene_text;
  const off = Array.isArray(baked) ? baked.some((x) => String(x || '').trim()) : !!String(baked || '').trim();
  const g = guardScreenContent(sb.scenes, { off, skipFirst: creative.screen_composite === true && !!siteAsked });
  if (g.changed) sb.scenes = g.scenes;
  return { changed: g.changed };
}
