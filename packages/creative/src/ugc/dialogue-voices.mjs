import { genderFromText } from './person-voice.mjs';

export const DIALOGUE_RECIPES = new Set(['street_interview', 'podcast_clip', 'overheard_conversation', 'skit']);
const OFF_RE = /\b(off[- ]?(?:camera|screen|frame)|unseen|behind the camera|out of frame|not on camera|never on camera|voice only)\b/i;
const HOST_RE = /\b(interviewer|host|reporter|presenter|questioner|asker)\b/i;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
export const speakerKey = (s) => clean(String(s || '').replace(/\([^)]*\)/g, ' ')).toLowerCase();
export const speakerName = (s) => clean(String(s || '').replace(/\([^)]*\)/g, ' '));

export function dialogueSpeakers(scenes = [], { mainGender = null } = {}) {
  const map = new Map();
  for (const s of scenes || []) {
    const raw = clean(s?.speaker); if (!raw || !clean(s?.voiceover)) continue;
    const key = speakerKey(raw); if (!key) continue;
    const onCam = s.audio_delivery !== 'voiceover' && !OFF_RE.test(`${raw} ${s.voice_dir || ''}`);
    const said = `${raw} ${s.voice_dir || ''}`;
    const cur = map.get(key) || { key, name: speakerName(raw), onCamera: false, gender: null, host: HOST_RE.test(raw), said: '' };
    cur.onCamera = cur.onCamera || onCam;
    cur.said += ` ${said}`;
    map.set(key, cur);
  }
  const list = [...map.values()];
  for (const p of list) p.gender = genderFromText(p.said) || (p.onCamera ? mainGender : null);
  const onCam = list.filter((p) => p.onCamera);
  if (onCam.length === 1 && !onCam[0].gender) onCam[0].gender = mainGender || null;
  return list.map(({ said, ...p }) => p);
}

/** A dialogue board: two or more named speakers with lines. */
export function isDialogue(scenes = [], opts = {}) { return dialogueSpeakers(scenes, opts).length >= 2; }

const voiceOf = (g) => (g === 'female' ? "a woman's voice" : g === 'male' ? "a man's voice" : 'their own voice');
export function dialogueVoicesLine(speakers = []) {
  if (!Array.isArray(speakers) || speakers.length < 2) return '';
  const parts = speakers.map((p) => `${p.name} (${voiceOf(p.gender)}, ${p.onCamera ? 'on camera' : 'off camera, never seen'})`);
  return ` VOICES: ${speakers.length === 2 ? 'TWO' : speakers.length} different people speak, and each line is said by the speaker named on it, in that speaker's own voice: ${parts.join('; ')}. The voices are clearly different people (different pitch and timbre), never one voice doing both parts, and an off-camera speaker's line is heard while the on-camera person listens with their mouth closed.`;
}

export const DIALOGUE_NO_ADLIB = ' ONLY THE SCRIPT IS SPOKEN: nobody says anything that is not one of the written lines, and each line is said ONCE, only by the speaker named on it. Nobody echoes, repeats or answers back with the other speaker\'s words (after a question the next written line follows; the question is never asked again), and nobody repeats or restarts a word or phrase of their own unless the written line itself says it twice. No interjections, filler words, half-words, answers of their own, cross-talk or extra reactions in words; between the lines, reactions are non-verbal only (a laugh, a nod, a breath, a raised eyebrow).';

/** An off-camera speaker's line in the shot list (replaces "the creator's SAME voice" for a second person). */
export function offCameraSpeakerLine(p, { cue = '', dir = '', vo = '', pointer = '' } = {}) {
  const voice = p.gender ? voiceOf(p.gender) : 'their own voice, a different voice from the on-camera person';
  const lead = p.name.charAt(0).toUpperCase() + p.name.slice(1);
  return ` ${lead} speaks off-camera in ${voice}${pointer ? '' : cue}${dir ? ` (${dir})` : ''}: ${pointer || `"${vo}"`} — ${p.name} is never seen; the on-camera person is listening in THIS shot, mouth closed, not lip-syncing these words.`;
}
