import { settingById } from './hook-library.mjs';

const OUTDOOR_PLACE_RE = /\b(?:streets?|sidewalks?|pavements?|roads?|alleys?|alleyways?|crosswalks?|plazas?|squares?|parks?|playgrounds?|trails?|paths?|forests?|woods|beach(?:es)?|shores?|lakes?|rivers?|mountains?|hills?|fields?|meadows?|gardens?|backyards?|yards?|patios?|terraces?|rooftops?|balcon(?:y|ies)|porch(?:es)?|doorsteps?|driveways?|parking lots?|car parks?|piers?|boardwalks?|campsites?|campgrounds?|outdoors?|outside|open air)\b/i;
const INDOOR_PLACE_RE = /\b(?:kitchens?|bedrooms?|bathrooms?|living rooms?|rooms?|lofts?|apartments?|flats?|studios?|offices?|desks?|caf[eé]s?|restaurants?|bars?|shops?|stores?|boutiques?|gyms?|garages?|hallways?|indoors?|inside|interiors?|vanit(?:y|ies)|couch(?:es)?|sofas?|beds?|counters?|cars?|windows?)\b/i;
const NIGHT_RE = /\b(?:at night|night[- ]?time|nightfall|after dark|midnight|evening|dusk|twilight|neon|street ?lights?|streetlamps?|moonlit|moonlight)\b/i;

/** Where the plan is set: { outdoor, id, night }. `outdoor` is false when it is indoors or cannot be told. */
export function planPlace(creative) {
  const stg = settingById(String(creative?.setting_place || ''));
  const set = String(creative?.video_storyboard?.static_description || '').trim();
  const opening = set.split(/[.:;!?\n]/)[0].slice(0, 220);
  const outdoor = stg ? stg.outdoor === true : (OUTDOOR_PLACE_RE.test(opening) && !INDOOR_PLACE_RE.test(opening));
  return { outdoor, id: stg ? stg.id : '', night: outdoor && NIGHT_RE.test(set.slice(0, 500)) };
}

/**
 * A look (a recipe's art direction + the realism layer) with its indoor light and place said for an outdoor plan.
 * Pure. Returns the input unchanged unless `place.outdoor` is true; applying it twice changes nothing more.
 */
export function lookForPlace(style, place) {
  const s = String(style ?? '');
  if (!place || place.outdoor !== true || !s) return s;
  const light = place.night ? 'outdoor light of the hour the set names' : 'outdoor daylight';
  const at = place.id === 'street' ? 'on a real city street' : 'in a real outdoor place';
  const where = place.id === 'street' ? 'a real city street' : 'a real outdoor place';
  return s
    .replace(/\bbright natural (?:daytime )?window light in a real lived-in room\b/gi, `natural ${light} ${at}`)
    .replace(/\bbright natural (?:daytime )?window light on a real counter\/surface\b/gi, `natural ${light} on a real surface`)
    .replace(/\bwarm natural home light, lived-in room\b/gi, `natural ${light}, ${where}`)
    .replace(/\ba real room behind them \([^)]*\)/gi, 'the real outdoor place behind them')
    .replace(/\ba lived-in real space\b/gi, 'a real, ordinary outdoor place')
    .replace(/\b(?:(?:bright|soft|natural|daytime)\s+)*window[- ]light\b/gi, `natural ${light}`)
    .replace(/\bindoor daylight\b/gi, light)
    .replace(/\blived-in room\b/gi, 'real outdoor place')
    .replace(/\bindoors?\b/gi, 'outdoor');
}

/** The one sentence that says the world holds still across the clips of a film, in the plan's own kind of place. */
export const sameWorldLine = (outdoor = false) => `The ${outdoor ? 'place' : 'room'}, the light and the clothes are the same in every clip of this film.`;
