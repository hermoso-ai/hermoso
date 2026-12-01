import { imageRef } from '../ref-token.mjs';

export const PERSON_BEAT_RE = /\b(she|he|her|him|his|hers|they|them|their|woman|women|man|men|girl|guy|gal|lady|ladies|person|people|creator|presenter|host|model|actor|actress|mom|mum|mother|dad|father|parent|kid|child|friend|customer|shopper|user|someone|somebody|face|smil(?:e|es|ing)|grin|laugh|hand|hands|hold|holds|holding|bite|bites|biting|taste|tastes|tasting|sip|sips|sipping|drink|drinks|drinking|eat|eats|eating|wear|wears|wearing|walk|walks|walking|talk|talks|talking|speak|speaks|speaking|looks? (?:up|to|into|at)|to[- ]camera|on[- ]camera|selfie|testimonial|reaction|unbox\w*|pov)\b/i;

export function beatHasPerson(scene) {
  const t = [scene?.visual, scene?.on_screen, scene?.action, scene?.voiceover].filter(Boolean).join(' ');
  return !!t && PERSON_BEAT_RE.test(t);
}

export function bindCreatorAnchor(refs, creatorRef, { keyframeImage = null } = {}) {
  if (!creatorRef) return { refs, note: '' };
  let out = (Array.isArray(refs) ? refs : []).filter(Boolean).filter(r => r !== creatorRef);
  const head = (keyframeImage && out[0] === keyframeImage) ? 1 : 0;
  out.splice(head, 0, creatorRef);
  const idx = head + 1;
  const note = ` The on-camera person in this shot IS the cast creator shown in ${imageRef(idx)}: render the SAME individual, with identical face, hair, skin tone, age and wardrobe as ${imageRef(idx)}, never a different, lighter- or darker-skinned, or differently-dressed person. It is the same one person across every shot of this ad.`;
  return { refs: out, note };
}
