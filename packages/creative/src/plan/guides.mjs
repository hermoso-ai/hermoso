
import crypto from 'node:crypto';
import * as SR from '../craft/spoken-register.mjs';
import * as TG from '../ugc/testimonial-guard.mjs';

export const SHOT_GRAMMAR = `SHOT GRAMMAR (pacing that stops a spot reading as a slideshow):
- NO SHOT HOLDS LONGER THAN ~2.5 SECONDS. A frame that hangs 3-5s reads as a still with a soundtrack, whatever the model does with it. Split a long beat into two shots rather than letting one sit.
- VARY SHOT SIZE **AND** ANGLE ON EVERY CUT (wide / medium / close-up / macro, low / high / overhead / lateral). Never reopen a new beat on the same establishing wide you just used.
- MOVE AFTER ~20 SECONDS in one location or one camera distance — a new location, a new coverage angle, or a variety insert. Never park the subject back at the opening wide.
- OVER-THE-SHOULDER IS ONLY LEGAL WHEN A NAMED ON-SCREEN CHARACTER'S SHOULDER OR HEAD IS DELIBERATELY IN THE FOREGROUND. For an object-only, product-only, diagram or empty-location shot it is FORBIDDEN — it makes the video model invent a person who is in no other beat. Use overhead, low/high angle, macro or lateral instead. OTS is never a synonym for "angled view".
- NO LEADING FREEZE: every beat has motion from its FIRST frame. A shot that starts static and "begins playing" a second later is a defect, not a style.`;

export const STAGING_PHYSICS = `STAGING PHYSICS (weight, grip and what the camera can therefore do — the cheapest realism tell in a product ad):
- HEAVY items (an appliance, a >=1L bottle, anything toolbox-class) are held with TWO hands AND visible facial/postural strain.
- BULKY-BUT-LIGHT items take two hands with NO strain. LIGHT items take one relaxed hand. TINY items are pinched between thumb and index, close to the lens.
- NEVER balance a heavy item, or a paired set, on one open palm.
- A TWO-HANDED ACTION FORCES A STATIC CAMERA — nobody is holding the phone. A selfie/first-person POV leaves exactly ONE hand free, so whatever that beat does must be doable one-handed.
- Product scale must match the hand holding it: if the described grip and the product's real size disagree, the shot is wrong, not the product.
- REAL-LIFE STAGING: every action is staged the way a real person really does it, in real-time order and with real physics: natural, safe, nothing awkward or impossible. Food comes out only after the appliance has finished (the toaster pops, then a hand lifts it out), hands never stay in or on anything hot or running, a product is used the way it actually works (a capped stick is uncapped first), and every object sits where it really would (one waffle per toaster slot). To skip a wait, cut to the moment just before it finishes.
- THE PROBLEM IS NEVER SHOWN ON THE PRODUCT: the video model draws what it reads, the spoken line included. When a line names the problem the product solves (a residue, a streak, a stain, a mess, a breakage), that line and any picture of the problem go on a beat before the brand's product appears, or on an unbranded generic; a scene with the brand's product in it, held or in use, never describes or invites the problem's look and states the product's clean result in positive words instead.
- A SPOKEN LINE IS SAID BY A MOUTH WE CAN SEE, OR BY NONE: the video model only moves lips it is shown talking. A scene whose line is spoken on camera (audio_delivery on_camera) frames the face with the mouth in view, talking to camera; it never crops the mouth (a close-up of a cheek, jaw, skin, a hand or the product) and never gives the face another job under the line (a held smile, a laugh, the product held over the mouth). Such a shot becomes a voice-over cut (audio_delivery voiceover), or the plan moves the line to a talking shot.
- SELF-CHECK before you answer: read every scene's visual as a sequence of real actions and rewrite any beat a real person would not do, or would do in a different order; and wherever the script or brand facts claim something VISIBLE (a clear finish, no residue, a colour, a texture, a size, a speed), the visual of the scene that shows it states that result in words ("rubs in clear, the skin looks just as it did") and shows it FINISHED while that line is said (worked in, the product off the skin or surface), never mid-application, because the video model sees only the visual.`;

export const HOOK_COPY_RULES = `HOOK COPY (the line itself — the visual mechanic above is "what stops the thumb", this is "what it says"). The hook is ALWAYS a bold, specific claim, delivered short and confident. ${SR.AUTHENTIC_HOOK_NOTE} Hard limits, all checkable before you write anything else:
• 8 WORDS MAXIMUM, ONE CLAUSE, under ~2 seconds. No setup, no throat-clearing, no second sentence before the payload.
• A HOOK TOKEN in the first breath — REQUIRED on commercial formats (optional on authentic/organic ones): a number, a price, a %, a unit of time, a contrast, or a named result. Without a token it is NOT a hook — "these are amazing" fails. The first word must be hook content, never filler.
• BANNED OPENERS. Fillers: "OK", "So", "Wait", "Um", "Well", "Like". And POINTING INTROS, the most common weak pattern because they only narrate the picture: "These are", "This is", "Here's", "Here is", "Meet", "I found", "I want to show", "Let me show", "Say hello to". If the hook would start any of these ways, rewrite it around a token.
• THE HOOK IS NOT WHERE YOU NAME THE BRAND — two DIFFERENT beats, never merged. The hook grabs attention and may reference the brand only INSIDE a claim; naming the brand as the thing you use belongs to the FIRST BODY beat. e.g. hook "Sold out? Not on adidas." then body "so I went straight to the adidas site…".
• Do NOT just restate what the picture already shows.
• Pick ONE angle and write your own line in it — price contrast ("$65 sunglasses that look like $300"), secret/reveal ("Everyone thinks these are designer"), social-proof number ("3 million people bought these"), "stop X" conflict ("Stop overpaying for sunglasses"), transformation/result ("This site saved me 20 hours a week"), or speed ("Found my perfect pair in 60 seconds"). These show the PRINCIPLE — never paste them. Bold but plausible; never scammy.`;

export const SIGNATURE_BEATS = [
  { id: 'bullet_time_orbit', label: 'Bullet-time orbit',     desc: 'the camera arcs a smooth 120-180° orbit around the hero over ~1.5s while the product holds dead still — programmed easing, frame-perfect terminate with the label square to the lens' },
  { id: 'match_cut',         label: 'Match cut',             desc: 'a graphic MATCH CUT on a shape or motion — the product (or a hand-off) exits one shot and a matching form enters the next in the same frame position, so the cut reads seamless' },
  { id: 'mandala_spin',      label: 'Top-down mandala spin', desc: 'a locked overhead god-view of the product and its ingredients arranged in radial symmetry, the whole arrangement slowly rotating like a mandala over ~2s' },
  { id: 'dutch_tilt',        label: 'Dutch tilt 30°',        desc: 'a deliberate 30° canted-horizon hero framing held steady — the off-axis tension makes a static packshot feel kinetic with no risky motion' },
  { id: 'rock_wipe',         label: 'Rock wipe',             desc: 'a foreground element (a hand, a leaf, a passing object) sweeps close across the lens and wipes the cut to the next beat — a clean in-camera transition' },
  { id: 'macro_pour',        label: 'Macro pour',            desc: 'an extreme macro of the product\'s hero substance pouring or streaming (oil, cream, liquid, powder) in slow, glossy detail — fluid motion renders cleanly and reads premium' },
];
export const SIGNATURE_GUIDE = SIGNATURE_BEATS.map(s => `${s.id} — ${s.desc}`).join('; ');

export const REFERENCE_TIERS = [
  { id: 'luxury-chiaroscuro', label: 'Luxury chiaroscuro',   desc: 'premium / luxury / jewellery / "quietly luxurious": slow motion-control moves with programmed easing (NO whip-pans, NO speed-ramps), a pitch-black void OR a single atmospheric gradient behind the hero, editorial slow pacing 1.8-2.5s per shot, deep crushed shadows with sharp specular edge-sculpting, a MONOCHROME palette (black + cool grey + white) plus at most ONE product-colour accent' },
  { id: 'bright-kitchen', label: 'Bright-kitchen CPG',         desc: 'food / drink / everyday CPG / "fresh, appetising, fun": clean bright daylight or a big soft key, a light airy surface (marble, butcher block, pastel seamless), snappy 1.2-1.8s pacing carried by lively fluid/particle motion (pours, splashes, steam, crumbs), a high-key saturated palette pulled straight from the packaging' },
  { id: 'warm-editorial', label: 'Warm-editorial wellness',    desc: 'beauty / wellness / aperitivo / "warm, unhurried, golden": warm golden-hour key light, soft atmospheric bokeh or a sun-washed neutral set, unhurried 1.6-2.2s pacing, a warm earthy palette (amber, terracotta, cream, sage) with the product colour as the hero accent, luxurious negative space and condensation/texture caught in macro' },
  { id: 'tech-minimal',   label: 'Tech-minimal',               desc: 'gadgets / apps / hardware / "sleek, precise, modern": crisp even studio light or a cool gradient seamless, locked-off or micro-move camera, tight 1.3-1.8s pacing, a restrained near-monochrome palette (off-white / graphite / one electric accent), glass-and-metal speculars, friendly to floating-hero and exploded-view staging' },
];
export const TIER_GUIDE = REFERENCE_TIERS.map(t => `${t.id} — ${t.desc}`).join('; ');

export const VARIETY_AXES = {
  age: ['early 20s', 'mid 20s', 'late 20s', 'early 30s'],
  hairColor: ['warm honey blonde', 'cool ash blonde', 'chestnut', 'espresso', 'soft brown', 'jet black', 'deep auburn', 'copper', 'platinum', 'honey balayage', 'money-piece highlights'],
  hairStyle: ['shoulder-length wavy', 'long sleek straight', 'long with soft waves', 'medium with curtain bangs', 'sleek bob (chin-length)', 'pixie cut', 'claw-clip slicked back', 'messy low bun', 'half-up half-down', 'boxer braids', 'high ponytail', 'dreadlocks (locs)'],
  build: ['athletic toned', 'soft natural', 'average proportional', 'petite', 'tall everyday'],
  feature: ['no distinctive feature', 'natural freckles across cheekbones', 'dimples', 'gap teeth', 'subtle beauty mole on cheek'],
  makeup: ['bare-skin no-makeup', 'casual natural', 'glowy with mascara only', 'soft brown smoky eye', 'soft neutral everyday', 'glossy lip with neutral face'],
  faceRead: ['fair European', 'warm Mediterranean', 'East Asian', 'South Asian', 'Latina', 'mixed', 'Middle Eastern', 'Slavic'],
  outfitRegister: ['streetwear-oversized', 'preppy / equestrian', 'Y2K-coded', 'quiet-luxury', 'coastal-minimal', 'sporty-jersey', 'editorial-blazer-cool', 'boho-soft', 'leather-grit', 'clean-minimalist'],
};
export const BOLD_AXES = {
  hairColor: ['vivid green', 'vivid pink', 'pastel lavender', 'platinum with a colour-melt'],
  hairStyle: ['wolf cut', 'shaved buzz cut', 'space buns'],
  feature: ['small lip ring', 'eyebrow piercing', 'septum ring', 'a delicate dainty nose stud'],
  makeup: ['bold colored eyeliner accent', 'inner-corner glitter highlight', 'graphic blush draped across cheekbones'],
};
export const brandLikesBold = (brand) => {
  const s = [...(Array.isArray(brand?.aesthetics) ? brand.aesthetics : []), brand?.style, brand?.sells, brand?.summary, brand?.photographyStyle, ...(Array.isArray(brand?.values) ? brand.values : [])].filter(Boolean).join(' ').toLowerCase();
  return /\b(edgy|alt|grunge|punk|street\s?wear|rave|y2k|maximal(ist)?|neon|rebel|gritty|underground|skate|goth|emo|hardcore|nightlife|club\s?kid|avant|festival|glam-?rock|counterculture)\b/.test(s);
};
export const rollCasting = (allowBold = false) => Object.fromEntries(Object.entries(VARIETY_AXES).map(([k, pool]) => {
  const full = (allowBold && BOLD_AXES[k]) ? pool.concat(BOLD_AXES[k]) : pool;
  return [k, full[crypto.randomInt(full.length)]];
}));

export const DIRECTOR_CUE_RE = /\b(?:shot|scene|beat|cut|frame|clip|act)\s*(?:#|no\.?|number)?\s*\d|\bshot list\b|\bhard cut\b|\bcuts? to\b|\bcut to\b|\bopens? on\b|\bopening (?:shot|frame|beat)\b|\bthen (?:we|she|he|it|they|cut|show)\b|\bfollowed by\b|\bstarts? (?:with|on)\b(?=[\s\S]*\bends? (?:with|on)\b)|\bends? (?:with|on)\b|\bfirst\b[\s\S]{0,120}\bthen\b|^\s*\d+[.)]\s+/im;
export function briefTier(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return 'auto';
  const words = t.split(/\s+/).filter(Boolean).length;
  const sentences = Math.max(
    String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean).length,
    t.split(/[.!?;]+(?=\s|$)/).map(s => s.trim()).filter(Boolean).length,
  );
  const directed = DIRECTOR_CUE_RE.test(String(text || ''));
  if (sentences >= 4 && directed) return 'director';
  if (words <= 5 && !directed) return 'auto';
  if (directed && words >= 25) return 'director';
  return 'guided';
}
export const BRIEF_TIER_LINE = {
  auto: 'BRIEF TIER = AUTO (the user gave a few words and no scenario). Full autopilot: build the strongest default arc for this recipe and brand. Nothing in the brief constrains the structure, so do not pretend it does.',
  guided: "BRIEF TIER = GUIDED (the user gave an idea, a tone or a rough flow, not a shot list). PRESERVE their tone, emphasis and mood exactly — every noun, feeling and emphasis they wrote survives into the board — but YOU build the scene structure, the beat order and the shot grammar. Do not invent constraints they did not state, and do not discard the ones they did.",
  director: "BRIEF TIER = DIRECTOR (the user wrote a scenario, a shot list or a location sequence). MAP THEIR BEATS ONTO THE SCENES 1:1, IN THEIR ORDER — their beat 1 is scene 1, their beat 2 is scene 2, and so on; do not re-order, merge, drop or 'improve' the sequence, and do not insert a house hook in front of theirs. Adapt ONLY what is physically unsafe or unrenderable (a two-handed action in a selfie beat, a released/mid-air object, unspellable in-scene text) and adapt it in place, keeping that beat's position and intent. If their beat count differs from the scene count this length requires, SUBDIVIDE or EXTEND their beats — never substitute your own.",
};

export const CRAFT_BAR = `CRAFT BAR — REGISTER + STRUCTURE exemplars only; MATCH their specificity (timecoded beats, quantified camera + easing, per-shot light, scale alternation), never their words or product — author fresh for THIS brand.
[UGC MONOLOGUE · 15s selfie, ~32 words, 3 hard cuts] C1 0-4.5s SELFIE MCU hook: "Okay, I didn't expect a bedtime drink to do anything. [small laugh] Three nights in—". C2 4.5-9.5s TRIPOD locked, hands stir powder into water, mouth off-camera: "—and I'm out before my head hits the pillow." C3 9.5-15s SELFIE tighter: "No grogginess, and I wake up before my alarm." Register = a real person, not ad copy.
[FILM · SLOW LUXURY · 15s faceless, pitch-black void, palette locked #000/#1A1A1A/#FFF, scale alternates] 01 WIDE 0-1.7s hero floats, warm rim carves silhouette — dolly-in 8%/1.7s ease. 02 MACRO 1.7-3.4s shell fills 95%, a hard strip grazes texture, shadows crushed — slider 2cm. 04 SPECIAL 5-6.4s exploded view, parts suspended apart — locked 5% push. 09 ENDCARD 13-15s 3/4 hero, negative space above — locked 3% push.
[FILM · KINETIC FOOD SIZZLE · 15s faceless, warm kitchen, snappy 1.2-1.8s cuts, packaging palette] 01 MEDIUM 0-2s bottle by a screaming-hot pan — push-in 12%/1.5s. 02 CLOSE 2-5s stream squeezes from the nozzle TIP into pan, sizzle-burst + steam — track 3cm on pour. 03 MACRO slow-mo 5-9s oil beads dance, accurate fire/liquid — slider 6cm. 04 WIDE 9-15s pull back to plated dish — dolly-out 8%. SFX sizzle + whoosh, ~18-word VO.
[DEMO · PROCESS-led · 30s, split at the PROCESS/PERSON boundary so the seam has no face risk] ACT1 0-15s HANDS-ONLY, mouth off-camera — 4 cuts ~3.5s: tear pouch, scoop, pour, water blooms into fizz; foley (rustle, clink, pour, crackle) + her small diegetic vocals — she hums a few quiet notes while working, a soft satisfied "okay" under her breath — no full dialogue. ACT2 15-30s person appears for a sip + reaction + CTA — character in ONE act only.
[DEMO · CREATOR-led (talking) · 30s, creator speaks in EVERY act, seam = throw-forward→payoff handoff landing on a FACELESS insert] ACT1 selfie MCU hook → tripod pour insert (voice continues, mouth off-frame) → pre-taste setup, one continuous monologue whose last line throws forward on a complete sentence: "okay — first taste." ACT2 opens MACRO of the glass — no face, her voice carries the payoff over the cut: "[gasp] that's the exact crunch I remember." → selfie sip + genuine reaction → selfie CTA; complete sentences per act, never a clause split across the seam.`;

export const VIDEO_DEFAULT_SECONDS = 15;
export const DIALOGUE_DEFAULT_SECONDS = 30;
export const IMAGE_PLAN_ASPECTS = ['1:1', '4:5', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2'];

export const CLAIMS_GUARDRAIL = `\n\nCLAIMS SAFETY (strict — applies to ALL generated text: ad copy, on-image typography, on_screen overlays and spoken voiceover): Ground every factual claim in what the brand ACTUALLY provides (its profile, memory, and the user's brief). NEVER FABRICATE a specific proof point that isn't supplied in the inputs — no made-up statistics or performance percentages ("92% saw results", "3× faster"), no invented review counts, star ratings or rankings ("4.9★ from 12,000 reviews", "#1 in its category"), no fake testimonials, named endorsements, awards, certifications, "clinically proven" / "doctor- or dermatologist-recommended" lines, or press/outlet mentions. Do NOT state or imply regulated claims the inputs don't support: medical/disease claims (cures, treats, prevents, "FDA-approved"), guaranteed financial returns or income, or absolute superiority ("guaranteed", "the best", "100% effective"). When a specific proof point ISN'T provided, leave the proof out and say what is directly observable instead — the materials, how it opens, pours, applies or works, how it looks, feels, sounds or tastes — never a vaguer stand-in for proof nobody supplied (no "loved by thousands", "customers swear by it", "everyone's talking about it" or "as seen in the press"). With no supplied figure, no NUMBER (a count, percentage, duration, rating or measurement) and no COMPARISON ("better than", "twice as", "smoother than other brands") is stated as a product claim. If the user or brand profile EXPLICITLY supplies a real figure, rating, credential or quote, you MAY use it as given — the rule forbids MANUFACTURING proof, not repeating the brand's own true claims. Always prefer a specific, believable MECHANISM (how the product actually works) over an invented number. The same rule covers OFFERS: never invent a sale, discount, promo code, bundle, free-shipping threshold or urgency window ("SUMMER SALE", "20% off this week") the user or brand profile did not explicitly state — an ad promising a discount that doesn't exist is a refund complaint waiting to happen. No offer given = sell the product on its real merits. ${TG.NO_FAKE_TESTIMONIALS.trim()}`;

export const PLAN_CLOSE_SHOT_RULE = "A PRODUCT'S REAL LETTERING IS ONLY WHAT ITS PHOTO SHOWS: the photo shows one face of the product, usually the front, and whatever is printed on any other side has to be made up by the video model, which comes out as gibberish. So a shot close enough to read the pack looks at that face. Close work on the rest of the product stays on what has nothing to read (material, a rim, a cap, condensation, a texture), with no printed panel in frame, and a side the photo does not show is never the subject of a shot.";

export const UTILITY_EDIT_RE = /\b(remove|erase|delete|get\s+rid\s+of|take\s+out|cut\s+out|strip(?:\s+out)?|clean(?:\s*up)?|cleanup|wipe|rub\s+out|restyle|re-?style|recolou?r|retouch|isolate|extract|blur|desaturate|un-?blur|straighten|upscale|sharpen|brighten|darken)\b/i;
