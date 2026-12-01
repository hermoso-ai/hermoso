import { studioClipDurations } from './acts-packing.mjs';

export const STORY_MAX_SECONDS = 240;
export const STORY_MIN_SECONDS = 20;
export const STORY_ACT_MAX = 15;
export const STORY_ACT_MIN = 4;
export const STORY_ASPECT = '9:16';
export const STORY_BOARD_SLOTS = 4;
export const STORY_STAGES = Object.freeze(['outline', 'screenplay', 'boards', 'clips', 'stitch']);
export const STORY_STAGE_LABELS = Object.freeze({ outline: 'Outline', screenplay: 'Screenplay', boards: 'Cast, location and boards', clips: 'Clips', stitch: 'Final cut' });
export const STORY_ROLES = Object.freeze(['hook', 'setup', 'sabotage', 'low', 'turn', 'payoff', 'button', 'wake', 'problem', 'attempt', 'boast', 'memory', 'loss', 'search', 'chase', 'growth', 'reveal', 'inside', 'battle', 'escalate']);

export const STORY_STYLES = Object.freeze([
  { id: 'micro_drama', label: 'Micro drama', blurb: 'A live-action short film: a rival, a public low, and the product turns it', recipe: 'cinematic', talent: 'creator', cast: 'creator', narration: 'none', dialogue: true, lengthRange: [120, 240],
    look: 'live-action short film, cinematic and phone-real at once: natural light, real locations, real people acting, handheld coverage with steady close-ups on faces and hands' },
  { id: 'talking_object', label: 'Talking object', blurb: 'The product comes alive, with a face, a voice and opinions', recipe: 'cartoon', talent: 'product_only', cast: 'product', narration: 'none', dialogue: true, lengthRange: [140, 185],
    look: 'the product animated as a character: polished 3D animation of the real product with expressive eyes and a mouth, living in a real-looking home set, soft studio light' },
  { id: 'cinematic_story', label: 'Cinematic story', blurb: 'The hero narrates a story over cinematic scenes', recipe: 'cinematic', talent: 'creator', cast: 'creator', narration: 'hero', dialogue: false, lengthRange: [115, 120],
    look: 'cinematic live action, anamorphic feel, shallow depth of field, golden and blue-hour light, slow deliberate camera; the hero narrates in voice-over' },
  { id: 'cartoon', label: 'Cartoon story', blurb: 'A 3D cartoon where the hero tells the story', recipe: 'cartoon', talent: 'auto', cast: 'character', narration: 'hero', dialogue: true, lengthRange: [50, 100],
    look: 'bright feature-animation 3D cartoon: rounded characters, squash and stretch, saturated colour, comic timing; no photoreal people' },
  { id: 'claymation', label: 'Claymation story', blurb: 'Stop-motion clay, where the problem is a creature', recipe: 'stop_motion', talent: 'auto', cast: 'character', narration: 'narrator', dialogue: false, lengthRange: [40, 45],
    look: 'handmade stop-motion claymation: thumbprints in the clay, slightly stepped motion, miniature sets, warm practical light; no photoreal people' },
  { id: 'inside_body', label: 'Inside the body', blurb: 'Cells and organs dramatise what happens inside', recipe: 'cartoon', talent: 'product_only', cast: 'none', narration: 'narrator', dialogue: false, lengthRange: [65, 75],
    look: 'macro 3D animation inside the human body: glowing cells, organs as landscapes, translucent tissue, a sense of scale; characters are cells, never photoreal people' },
  { id: 'doll', label: 'Doll story', blurb: 'Fashion dolls act out a little drama in a miniature world', recipe: 'stop_motion', talent: 'auto', cast: 'character', narration: 'narrator', dialogue: true, lengthRange: [45, 65],
    look: 'fashion dolls in a miniature dollhouse world, shot like a real film: tiny props, tilt-shift depth, glossy plastic skin, gentle stop-motion; no photoreal people' },
  { id: 'crochet', label: 'Crochet story', blurb: 'Knitted and crocheted characters in a soft yarn world', recipe: 'stop_motion', talent: 'auto', cast: 'character', narration: 'narrator', dialogue: false, lengthRange: [65, 75],
    look: 'crocheted and knitted characters and sets: visible stitches and yarn fuzz, felt props, soft daylight, gentle stop-motion; no photoreal people' },
]);
export const STORY_STYLE_IDS = Object.freeze(STORY_STYLES.map((s) => s.id));
export const styleOf = (id) => STORY_STYLES.find((s) => s.id === id) || null;

const B = (role, share, must) => ({ role, share, must });
const drama = (m) => [
  B('hook', 0.08, m.hook), B('setup', 0.17, m.setup), B('sabotage', 0.20, m.sabotage), B('low', 0.15, m.low),
  B('turn', 0.20, m.turn), B('payoff', 0.15, m.payoff), B('button', 0.05, m.button || 'one quiet beat of the hero with the product; a shot, never an end card'),
];
const talking = (m) => [
  B('wake', 0.10, m.wake), B('problem', 0.18, m.problem), B('boast', 0.17, m.boast), B('attempt', 0.15, m.attempt),
  B('turn', 0.20, m.turn), B('payoff', 0.15, m.payoff), B('button', 0.05, m.button || 'the product gets the last word, one short line, then a still beat; no end card'),
];
const narrated = (m) => [
  B('hook', 0.10, m.hook), B('memory', 0.20, m.memory), B('loss', 0.20, m.loss), B('search', 0.15, m.search),
  B('turn', 0.20, m.turn), B('payoff', 0.10, m.payoff), B('button', 0.05, m.button || 'the hero\'s last narrated line over a still image with the product in it'),
];
const short = (m) => [
  B('hook', 0.12, m.hook), B('problem', 0.22, m.problem), B('escalate', 0.22, m.escalate), B('turn', 0.24, m.turn),
  B('payoff', 0.15, m.payoff), B('button', 0.05, m.button || 'a final gag or glance with the product in frame'),
];
const body = (m) => [
  B('hook', 0.10, m.hook), B('inside', 0.20, m.inside), B('escalate', 0.20, m.escalate), B('battle', 0.15, m.battle),
  B('turn', 0.20, m.turn), B('payoff', 0.10, m.payoff), B('button', 0.05, m.button || 'pull back out of the body to the person, the product beside them'),
];
const L = (min, max, def) => ({ min, max, default: def });

const md = (id, title, logline, len, m, extra = {}) => ({ id, style: 'micro_drama', title, logline, lengthSeconds: len, slots: { product: 'required', presenter: 'hero', rival: 'optional', location: 'derived' }, beats: drama(m), locationRule: extra.locationRule || 'where the buyer uses the product, or where its absence fails in public', dialogue: true, narration: 'none', ...extra.more });
const to = (id, title, logline, len, m, extra = {}) => ({ id, style: 'talking_object', title, logline, lengthSeconds: len, slots: { product: 'required', presenter: 'product', rival: 'optional', location: 'derived' }, beats: talking(m), locationRule: extra.locationRule || 'the room the product lives in at the buyer\'s home', dialogue: true, narration: 'none' });
const cs = (id, title, logline, len, m, extra = {}) => ({ id, style: 'cinematic_story', title, logline, lengthSeconds: len, slots: { product: 'required', presenter: 'hero', rival: 'none', location: 'derived' }, beats: narrated(m), locationRule: extra.locationRule || 'a place that carries the hero\'s memory, where the product belongs', dialogue: false, narration: 'hero' });
const st = (style, id, title, logline, len, m, extra = {}) => ({ id, style, title, logline, lengthSeconds: len, slots: { product: 'required', presenter: 'character', rival: extra.rival || 'none', location: 'derived' }, beats: short(m), locationRule: extra.locationRule || 'a miniature version of where the buyer uses the product', dialogue: styleOf(style).dialogue, narration: styleOf(style).narration });
const ib = (id, title, logline, len, m) => ({ id, style: 'inside_body', title, logline, lengthSeconds: len, slots: { product: 'required', presenter: 'none', rival: 'none', location: 'derived' }, beats: body(m), locationRule: 'inside the body of someone with the problem the product addresses, then their everyday room', dialogue: false, narration: 'narrator' });

export const STORY_CARDS = Object.freeze([
  md('public-slip', 'The public slip', 'The hero fails in front of everyone, and the person who laughed loudest set it up.', L(150, 210, 180), {
    hook: 'open mid-failure in public: the moment it goes wrong, faces turning, no setup', setup: 'rewind to that morning: who the hero is and why today mattered', sabotage: 'the rival quietly causes the exact problem the product solves; the flaw is visible on screen', low: 'the hero is laughed at; the flaw is undeniable and the rival enjoys it', turn: 'a friend hands over the product; the hero uses it the way it is really used and the flaw is gone on camera', payoff: 'the hero walks back into the same room and the rival is the one who looks foolish' }),
  md('family-setup', 'The family setup', 'At a family gathering, a relative makes sure the hero looks like the one who always gets it wrong.', L(180, 240, 240), {
    hook: 'a family table goes silent as the hero\'s moment goes wrong', setup: 'the family, the occasion, and the relative who always competes with the hero', sabotage: 'the relative swaps, hides or ruins something so the problem the product solves shows', low: 'the family sides with the relative; the hero leaves the table', turn: 'alone, the hero finds the product and fixes the flaw properly, on camera', payoff: 'the hero returns; the family sees the truth and the relative is caught out in front of everyone' }),
  md('wrong-suspect', 'The wrong suspect', 'Something goes missing and the hero gets the blame, until the evidence says otherwise.', L(150, 210, 180), {
    hook: 'an accusation in front of coworkers or friends: "it was you"', setup: 'the place, the missing thing, and why the hero looks guilty', sabotage: 'the real culprit plants a sign that points at the hero, built on the problem the product solves', low: 'nobody believes the hero; the hero is sent away', turn: 'the product, used as it really is, reveals the detail that clears the hero', payoff: 'the real culprit is exposed in front of the same people' }),
  md('setup-turns', 'The setup that turns', 'A rival lays a trap for the hero, and the product makes it spring the other way.', L(110, 150, 120), {
    hook: 'the rival setting the trap, a sly look to camera', setup: 'the hero walking toward it, unaware, with something at stake', sabotage: 'the trap is built on the exact flaw the product solves', low: 'it looks like the hero is caught', turn: 'the hero is ready because of the product, used as it really is', payoff: 'the trap catches the rival instead, in front of witnesses' }),
  md('the-impostor', 'The impostor', 'Someone passes off a cheap imitation, and the real thing gives them away.', L(130, 170, 150), {
    hook: 'two near-identical things side by side and a crowd that cannot tell them apart', setup: 'the hero, who knows the real thing, and the impostor who is winning everyone over', sabotage: 'the impostor discredits the hero, using the very problem the product solves', low: 'the hero looks like the fraud', turn: 'the hero shows the product working as it really works; the difference is visible', payoff: 'the impostor is unmasked and the crowd turns' }),
  md('benched', 'Benched', 'Cut from the team for a flaw everyone can see, the hero earns the spot back.', L(110, 150, 120), {
    hook: 'the hero\'s name crossed off a list, or a locker emptied', setup: 'the team, the coach or lead, and the rival who took the spot', sabotage: 'the rival makes sure the hero\'s flaw, the problem the product solves, shows at the worst moment', low: 'the hero watches from the side', turn: 'the hero trains with the product and the flaw goes, shown plainly', payoff: 'a second chance in front of the same team, and the hero wins it' }),
  md('blamed-for-it', 'Blamed for it', 'The hero is accused of something they did not do, in public, and keeps calm.', L(150, 210, 180), {
    hook: 'a loud public accusation, phones out, the hero frozen', setup: 'how the hero got here and who stands to gain', sabotage: 'the accuser points at a flaw the product solves as proof', low: 'the hero is shamed and walks off', turn: 'the hero uses the product, as it really is used, and the "proof" falls apart on camera', payoff: 'the accuser is exposed to the same crowd' }),
  md('fair-payback', 'The fair payback', 'Someone humiliated the hero once. The hero answers without lifting a finger against them.', L(130, 170, 150), {
    hook: 'the old humiliation replayed, frozen on the rival\'s grin', setup: 'the hero now, and the event where they will meet again', sabotage: 'the rival tries the same trick on the same flaw, the problem the product solves', low: 'for a moment it works again', turn: 'this time the hero has the product and it handles the flaw, shown plainly', payoff: 'the rival\'s trick fails in front of everyone; the hero simply smiles' }),
  md('the-comeback', 'The comeback', 'After one bad day ruined everything, the hero gets one more try.', L(150, 210, 180), {
    hook: 'the bad day: the single moment the hero lost it all', setup: 'months later; the hero, smaller, and a door that opens again', sabotage: 'a rival makes sure the same flaw, the problem the product solves, is waiting', low: 'the hero nearly walks away a second time', turn: 'the product, used for real, takes the flaw off the table', payoff: 'the hero gets it right this time, in front of the people who saw the fall' }),
  md('big-night', 'The big night', 'A celebration, a moment in the spotlight, and someone who wants it to go wrong.', L(130, 170, 150), {
    hook: 'a glass raised or a room hushed, the hero about to speak, and something is wrong', setup: 'the occasion, built around who buys this product and where it is used', sabotage: 'a jealous guest causes the very problem the product solves, right before the moment', low: 'the hero is embarrassed in front of the whole room', turn: 'the product saves the moment, used the way buyers really use it', payoff: 'the hero owns the room; the guest is seen for what they did' },
    { locationRule: 'derive the occasion from the product: who buys it, where it is used, and what fails without it' }),
  md('long-haul', 'The long haul', 'The hero has to last longer than anyone thinks they can.', L(150, 210, 180), {
    hook: 'the hero flagging near the end of something long and hard', setup: 'the challenge, the stakes, and the rival betting they will quit', sabotage: 'the rival makes sure the problem the product solves hits at the worst time', low: 'the hero stops; the rival celebrates', turn: 'the product, used as it really is, gets the hero going again', payoff: 'the hero finishes, the rival does not' }),
  md('will-reading', 'The will reading', 'A family inheritance, a cousin who cheated, and a detail only the hero noticed.', L(170, 230, 200), {
    hook: 'a lawyer\'s office, an envelope opening, a face falling', setup: 'the family, what was left, and the cousin who gets everything', sabotage: 'the cousin hid the truth behind the problem the product solves', low: 'the hero is cut out and leaves with nothing', turn: 'the product, used for real, lets the hero see what was hidden', payoff: 'the truth comes out in front of the family' }),
  md('kind-stranger', 'The kind stranger', 'A stranger helps the hero at their lowest, and it comes back around.', L(130, 170, 150), {
    hook: 'the hero alone at a low moment, in public', setup: 'what went wrong and who made it worse', sabotage: 'someone mocks the hero over the flaw the product solves', low: 'nobody helps, except one stranger', turn: 'the stranger gives the hero the product and shows how it is really used', payoff: 'the hero wins the day and later pays the kindness forward' }),
  md('stolen-pitch', 'The stolen pitch', 'A coworker presents the hero\'s idea as their own. The hero has one shot to prove it.', L(150, 180, 165), {
    hook: 'a meeting room applauding the wrong person', setup: 'the hero\'s work, the deadline, and the coworker who copied it', sabotage: 'the coworker leaves the hero facing the problem the product solves before their turn', low: 'the hero stumbles in front of the boss', turn: 'the product, used as it really is, fixes the flaw; the hero steadies', payoff: 'the hero shows the detail only the real author would know; the coworker is caught' }),
  md('turning-room', 'Turning the room', 'Nobody in the room is on the hero\'s side. By the end, everyone is.', L(120, 160, 140), {
    hook: 'a cold room of crossed arms as the hero walks in', setup: 'what the hero needs from these people and who is against them', sabotage: 'the loudest critic points out the flaw the product solves', low: 'the room laughs', turn: 'the hero uses the product on the spot, the way it is really used, and the flaw is gone', payoff: 'the room turns, the critic is left alone' }),
  md('quiet-ally', 'The quiet ally', 'The hero thinks they are alone; someone has been on their side the whole time.', L(130, 160, 145), {
    hook: 'the hero isolated in a crowd, an unknown watcher noticing', setup: 'the hero\'s goal and the rival in the way', sabotage: 'the rival exploits the flaw the product solves', low: 'the hero gives up', turn: 'the quiet ally steps in with the product and shows how it is really used', payoff: 'the hero wins and the ally is revealed' }),
  md('shaking-hands', 'Shaking hands', 'Nerves are about to ruin the hero\'s big moment, and a rival is counting on it.', L(150, 190, 170), {
    hook: 'trembling hands backstage or at a door, a heartbeat on the soundtrack', setup: 'what the moment is and why it matters so much', sabotage: 'a rival makes it worse, leaning on the problem the product solves', low: 'the hero freezes in front of everyone', turn: 'the product, used as it really is, takes the flaw away and the hero breathes', payoff: 'the hero nails it; the rival is left speechless' }),
  md('long-shot', 'The long shot', 'Everyone bets against the hero. The product is the edge nobody saw coming.', L(180, 240, 240), {
    hook: 'odds on a board, everyone laughing at the hero\'s name', setup: 'the underdog, the favourite, and the contest', sabotage: 'the favourite\'s camp makes sure the problem the product solves hits the hero', low: 'the hero falls behind, publicly', turn: 'the product, used for real, closes the gap on camera', payoff: 'the long shot wins in front of the crowd that laughed' }),

  to('jar-talks-back', 'The jar that talks back', 'The product wakes up, sees its owner struggling, and cannot keep quiet.', L(130, 160, 140), {
    wake: 'the product blinks awake on its shelf and looks around', problem: 'its owner fights the problem the product solves, the wrong way', boast: 'the product loudly explains it could fix this; nobody hears it', attempt: 'it tries to get noticed and makes things worse', turn: 'the owner finally picks it up and uses it as it is really used; the problem is gone', payoff: 'the product gloats, the owner smiles, life is better' }),
  to('bottle-opinions', 'The bottle with opinions', 'A product with big opinions faces off with the thing that keeps failing its owner.', L(140, 180, 160), {
    wake: 'the product introduces itself to camera with attitude', problem: 'the owner reaches for the thing that keeps failing them', boast: 'the product and the failing thing argue on the counter', attempt: 'the failing thing gets used and fails, as expected', turn: 'the owner tries the product, used as it really is, and it works', payoff: 'the failing thing is retired with dignity; the product takes its place' }),
  to('shelf-rivalry', 'The shelf rivalry', 'Every product on the shelf wants to be chosen. Only one gets it right.', L(160, 185, 185), {
    wake: 'a shelf of products comes alive at night, the hero product among them', problem: 'tomorrow the owner needs to solve the problem the product solves', boast: 'each product brags about what it does', attempt: 'one rival is picked first and lets the owner down', turn: 'the hero product is picked and used the way it is really used', payoff: 'the shelf applauds; the owner is relieved' }),

  cs('last-letter', 'The last letter', 'A letter from someone gone sends the hero back to a place, and the product is part of it.', L(110, 120, 120), {
    hook: 'a handwritten letter in the hero\'s hands, the narration begins', memory: 'the memory the letter brings back, warm and specific', loss: 'what was lost, and the problem that came with it', search: 'the hero returns to the place in the letter', turn: 'the product, used as it really is, makes the moment possible again', payoff: 'the hero keeps the promise from the letter' }),
  cs('what-was-found', 'What was found', 'Something precious goes missing, and finding it means facing why it mattered.', L(110, 120, 120), {
    hook: 'an empty space where something should be, narration over it', memory: 'how the thing came into the hero\'s life', loss: 'the moment it went missing and what it cost', search: 'the hero retracing their steps', turn: 'the product, used for real, is what brings it back', payoff: 'the thing returned, and what the hero learned' }),
  cs('final-round', 'The final round', 'One last chance at the thing the hero trained for, told from the inside.', L(115, 120, 120), {
    hook: 'the arena or stage in silence before the final round', memory: 'every early morning that led here', loss: 'the setback that nearly ended it, built on the problem the product solves', search: 'the hero rebuilding, piece by piece', turn: 'the product, used as it really is, in the routine that got them back', payoff: 'the final round, won or not, on the hero\'s terms' }),

  st('cartoon', 'picnic-raid', 'The picnic raid', 'A forest animal plans the perfect picnic raid, and the product ruins the plan in the best way.', L(50, 60, 55), {
    hook: 'a cartoon animal peeking from a bush at a picnic', problem: 'the picnic is a mess of the problem the product solves', escalate: 'the raid goes wrong in bigger and bigger gags', turn: 'the product, used as it really is, fixes the mess', payoff: 'the animal joins the picnic instead' }),
  st('cartoon', 'lift-off', 'Lift-off', 'A small character dreams of rising above it all, and the product gives the lift.', L(60, 80, 70), {
    hook: 'a tiny character staring up at something out of reach', problem: 'every attempt is held back by the problem the product solves', escalate: 'the attempts grow sillier and more desperate', turn: 'the product, used for real, is the lift', payoff: 'the character finally reaches the top and waves down' }),
  st('cartoon', 'last-one-left', 'The last one left', 'One left in the pack, two characters who both want it.', L(65, 85, 75), {
    hook: 'one last product in the pack and two sets of eyes on it', problem: 'both characters need it for the problem it solves', escalate: 'a chase through the house, each trick bigger than the last', turn: 'they finally share it and use it as it is really used', payoff: 'both happy, already eyeing the next pack' }),
  st('cartoon', 'courtroom', 'The courtroom', 'A cartoon court puts the problem on trial, and the product is the star witness.', L(90, 100, 100), {
    hook: 'a gavel bangs in a courtroom full of cartoon characters', problem: 'the problem the product solves stands accused of ruining everyone\'s day', escalate: 'witnesses testify in funnier and funnier flashbacks', turn: 'the product takes the stand and shows, really used, what it does', payoff: 'the verdict is in and the courtroom cheers' }, { rival: 'optional' }),
  st('cartoon', 'prank-flipped', 'The prank that flipped', 'A prankster picks the wrong target, and the product flips the joke.', L(45, 55, 50), {
    hook: 'a prankster cartoon character snickering behind a door', problem: 'the prank is built on the problem the product solves', escalate: 'the prank gets more elaborate', turn: 'the target is ready with the product, used as it really is', payoff: 'the prank lands on the prankster' }, { rival: 'optional' }),
  st('cartoon', 'cats-revenge', 'The cat\'s revenge', 'The cat has a grudge against the owner\'s new routine, and the product wins the cat over.', L(45, 55, 50), {
    hook: 'a cartoon cat glaring at the owner from the counter', problem: 'the owner\'s routine is ruined by the problem the product solves, and the cat makes it worse', escalate: 'cat versus owner, one escalating stunt after another', turn: 'the product, used for real, fixes the routine', payoff: 'the cat sulks, then curls up beside the product' }),
  st('cartoon', 'seat-mix-up', 'The seat mix-up', 'A seat mix-up at a show turns into a small war, and the product makes peace.', L(50, 60, 55), {
    hook: 'two cartoon characters with the same ticket, one seat', problem: 'the argument is made worse by the problem the product solves', escalate: 'the whole row gets dragged in', turn: 'the product, used as it really is, calms everything down', payoff: 'the row watches the show together' }, { rival: 'optional' }),

  st('claymation', 'too-helpful', 'The helper who helped too much', 'A clay helper tries to fix the problem and makes it worse, until the product steps in.', L(40, 45, 40), {
    hook: 'a clay helper rolling up their sleeves', problem: 'the problem the product solves, sculpted as a mess', escalate: 'every fix makes the mess bigger', turn: 'the product, used as it really is, sorts it', payoff: 'the helper takes credit anyway' }),
  st('claymation', 'every-remedy', 'Every remedy but one', 'A clay character tries every remedy in the cupboard before the right one.', L(40, 45, 45), {
    hook: 'a cupboard of clay bottles and jars opening', problem: 'the clay character struggling with the problem the product solves', escalate: 'one useless remedy after another, each a little gag', turn: 'the product, used as it really is, works', payoff: 'the cupboard is cleared out, the product in pride of place' }),
  st('claymation', 'small-tragedy', 'A very small tragedy', 'A tiny everyday problem played as a grand clay tragedy.', L(40, 45, 40), {
    hook: 'dramatic music over a clay character on their knees', problem: 'the "tragedy" is the problem the product solves, tiny and absurd', escalate: 'the drama grows operatic', turn: 'the product, used for real, ends the tragedy in one beat', payoff: 'the character bows to an empty theatre' }),
  st('claymation', 'growing-blob', 'The growing blob', 'The problem is a clay creature that keeps growing until the product shrinks it.', L(42, 45, 45), {
    hook: 'a small clay blob appearing in a tidy room', problem: 'the blob is the problem the product solves, and it grows', escalate: 'the blob fills the room, knocking things over', turn: 'the product, used as it really is, shrinks the blob', payoff: 'a tiny blob left, swept away' }),

  ib('notes-inside', 'Notes from the inside', 'A cell narrates what it is like in there when the problem shows up.', L(60, 70, 65), {
    hook: 'zoom from a person into their body, a cell turns to camera', inside: 'the cell\'s everyday world, organs as a landscape', escalate: 'the problem the product addresses shows up and things get hard', battle: 'the cells try to cope on their own', turn: 'the person uses the product as it is really used, and inside the cells see it arrive', payoff: 'the cell signs off, things back to normal' }),
  ib('uninvited-guest', 'The uninvited guest', 'Something unwelcome moves in, and the body\'s cells want it gone.', L(70, 75, 75), {
    hook: 'a shadowy shape slipping into a glowing tunnel of cells', inside: 'the body\'s busy world before the guest', escalate: 'the guest is the problem the product addresses, spreading discomfort', battle: 'the cells mount a clumsy defence', turn: 'the product, used for real by the person, arrives inside and helps', payoff: 'the guest leaves; the cells celebrate' }),
  ib('bad-night-replay', 'Replay of the bad night', 'Inside the body, the cells replay the night everything went wrong.', L(65, 75, 70), {
    hook: 'a cell pressing rewind on a glowing screen inside the body', inside: 'the night replayed from the inside', escalate: 'the problem the product addresses, scene by scene', battle: 'the cells argue about what went wrong', turn: 'next time, the person uses the product as it is really used', payoff: 'the replay ends on a good morning' }),

  st('doll', 'window-watcher', 'The window watcher', 'A doll watches the doll across the street, and a small problem stands between them.', L(55, 65, 60), {
    hook: 'a doll at a dollhouse window, watching another across the street', problem: 'the problem the product solves keeps them apart', escalate: 'each attempt to meet goes wrong', turn: 'the product, used as it really is, fixes it', payoff: 'they finally meet on the street' }, { rival: 'optional' }),
  st('doll', 'fancy-secret', 'The fancy neighbour\'s secret', 'The perfect neighbour doll has a secret, and it is the product.', L(60, 65, 65), {
    hook: 'a perfect doll stepping out of a perfect dollhouse', problem: 'the other dolls struggle with the problem the product solves', escalate: 'they spy to learn the secret', turn: 'the secret is the product, used as it really is', payoff: 'now every doll on the street has it' }, { rival: 'optional' }),
  st('doll', 'midnight-raid', 'The midnight dinner raid', 'Two dolls sneak into the kitchen at midnight, and the product saves the plan.', L(45, 50, 45), {
    hook: 'two dolls tiptoeing across a miniature kitchen at night', problem: 'the midnight plan runs into the problem the product solves', escalate: 'a near-disaster as the lights flicker', turn: 'the product, used for real, saves the plan', payoff: 'a tiny feast, then back to bed' }),

  st('crochet', 'snowbound-paws', 'Snowbound paws', 'A crocheted pet is stuck in the cold, and the product brings the warmth back.', L(60, 70, 65), {
    hook: 'a crocheted pet shivering in a yarn snowfall', problem: 'the cold is the problem the product solves', escalate: 'the snow piles up, stitch by stitch', turn: 'the product, used as it really is, sorts it', payoff: 'the pet curled up warm by a felt fire' }),
  st('crochet', 'long-freeze', 'The long freeze', 'A yarn town freezes over, and one small character keeps going.', L(60, 70, 65), {
    hook: 'a crocheted town frosting over', problem: 'the freeze is the problem the product solves', escalate: 'everyone gives up but one small character', turn: 'the product, used for real, thaws the way', payoff: 'the town wakes up warm' }),
  st('crochet', 'woolly-mess', 'The woolly mess', 'A crocheted sheep has the worst day, and the product turns it around.', L(70, 75, 75), {
    hook: 'a crocheted sheep waking up to a tangled mess', problem: 'the mess is the problem the product solves', escalate: 'the day gets more tangled', turn: 'the product, used as it really is, untangles everything', payoff: 'the sheep, fluffy again, back in the field' }),
]);
export const STORY_CARD_IDS = Object.freeze(STORY_CARDS.map((c) => c.id));
export const cardOf = (id) => STORY_CARDS.find((c) => c.id === String(id || '').trim()) || null;

const SLOT_VALUES = { product: ['required'], presenter: ['hero', 'product', 'character', 'none'], rival: ['optional', 'none'], location: ['derived', 'optional'] };
export function validateCard(card) {
  const errs = [];
  const c = card && typeof card === 'object' ? card : null;
  if (!c) return { ok: false, errors: ['a card is an object'] };
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(String(c.id || ''))) errs.push('id: lower-case letters, digits and dashes');
  if (!styleOf(c.style)) errs.push(`style: one of ${STORY_STYLE_IDS.join(', ')}`);
  if (!String(c.title || '').trim() || String(c.title).length > 80) errs.push('title: 1-80 characters');
  if (!String(c.logline || '').trim() || String(c.logline).length > 300) errs.push('logline: 1-300 characters');
  const L0 = c.lengthSeconds || {};
  if (!(L0.min >= STORY_MIN_SECONDS && L0.min <= L0.default && L0.default <= L0.max && L0.max <= STORY_MAX_SECONDS)) errs.push(`lengthSeconds: ${STORY_MIN_SECONDS} <= min <= default <= max <= ${STORY_MAX_SECONDS}`);
  const beats = Array.isArray(c.beats) ? c.beats : [];
  if (beats.length < 3 || beats.length > 12) errs.push('beats: 3-12 beats');
  beats.forEach((b, i) => {
    if (!/^[a-z_]{2,20}$/.test(String(b?.role || ''))) errs.push(`beats[${i}].role: a short lower-case word`);
    if (!(+b?.share > 0 && +b.share < 1)) errs.push(`beats[${i}].share: a fraction of the film between 0 and 1`);
    if (!String(b?.must || '').trim() || String(b.must).length > 300) errs.push(`beats[${i}].must: 1-300 characters`);
  });
  const sum = beats.reduce((a, b) => a + (+b?.share || 0), 0);
  if (beats.length && Math.abs(sum - 1) > 0.02) errs.push(`beats: the shares add up to ${sum.toFixed(2)}, they must add up to 1`);
  const slots = c.slots || {};
  for (const [k, vals] of Object.entries(SLOT_VALUES)) if (slots[k] != null && !vals.includes(slots[k])) errs.push(`slots.${k}: one of ${vals.join(', ')}`);
  if (!['none', 'hero', 'narrator'].includes(c.narration || 'none')) errs.push('narration: none, hero or narrator');
  return { ok: errs.length === 0, errors: errs };
}
export function normaliseCard(card) {
  const s = styleOf(card?.style);
  const c = { ...card, slots: { product: 'required', presenter: s?.cast === 'creator' ? 'hero' : s?.cast === 'product' ? 'product' : s?.cast === 'character' ? 'character' : 'none', rival: 'none', location: 'derived', ...(card?.slots || {}) },
    narration: card?.narration || s?.narration || 'none', dialogue: card?.dialogue != null ? !!card.dialogue : !!s?.dialogue, locationRule: String(card?.locationRule || 'where the buyer uses the product').slice(0, 300) };
  if (c.lengthSeconds == null && s) c.lengthSeconds = { min: s.lengthRange[0], max: s.lengthRange[1], default: s.lengthRange[0] };
  const v = validateCard(c);
  return v.ok ? { card: c } : { errors: v.errors };
}

export function resolveLength(card, asked) {
  const def = +card?.lengthSeconds?.default || STORY_MIN_SECONDS;
  const a = Math.round(+asked || 0);
  if (!(a > 0)) return { seconds: def, asked: null, clamped: false, source: 'card' };
  const s = Math.max(STORY_MIN_SECONDS, Math.min(STORY_MAX_SECONDS, a));
  return { seconds: s, asked: a, clamped: s !== a, source: 'asked', outsideCard: s < +card.lengthSeconds.min || s > +card.lengthSeconds.max };
}
const r1 = (x) => Math.round(x * 10) / 10;
export function outline(card, { lengthSeconds = null, actMax = STORY_ACT_MAX, actMin = STORY_ACT_MIN } = {}) {
  const len = resolveLength(card, lengthSeconds);
  const total = len.seconds;
  const sum = card.beats.reduce((a, b) => a + (+b.share || 0), 0) || 1;
  let t = 0;
  const beats = card.beats.map((b, i) => {
    const start = r1(t); t += total * (+b.share / sum);
    const end = i === card.beats.length - 1 ? total : r1(t);
    return { role: b.role, must: b.must, start, end, seconds: r1(end - start) };
  });
  const spans = studioClipDurations(total, actMax, actMin);
  let a0 = 0;
  const acts = spans.map((sec, k) => {
    const start = r1(a0), end = k === spans.length - 1 ? total : r1(a0 + sec); a0 += sec;
    const inAct = beats.filter((b) => b.start < end - 0.05 && b.end > start + 0.05).map((b) => b.role);
    return { k: k + 1, start, end, seconds: r1(end - start), beats: inAct };
  });
  return { seconds: total, length: len, beats, acts, actCount: acts.length, aspectRatio: STORY_ASPECT };
}

export function storyPlannerNote(card, ol, slots = {}) {
  const s = styleOf(card.style);
  const cast = s.cast === 'creator'
    ? `CAST: the hero is ${slots.presenterName ? `${slots.presenterName} (a saved creator; the render casts their real face)` : 'one person, described once in the SET paragraph and kept identical in every scene'}.${card.slots?.rival === 'optional' ? ` The rival is ${slots.rival ? String(slots.rival).slice(0, 160) : 'a second person, described once (age, look, clothes) and kept identical in every scene they are in'}.` : ''}`
    : s.cast === 'product' ? 'CAST: the product itself is the main character: the real product (same shape, colours and label as its photos) with an animated face and a voice; people, if any, are its owners.'
    : s.cast === 'character' ? `CAST: designed characters in this look, described once in the SET paragraph and kept identical in every scene; no photoreal people.${slots.rival ? ` The rival character is ${String(slots.rival).slice(0, 160)}.` : ''}`
    : 'CAST: no human face on camera; the characters are the body\'s own cells and organs, with the person seen only briefly from outside.';
  const voice = card.narration === 'hero' ? 'VOICE: the hero narrates in voice-over across the film (first person); short, specific lines.'
    : card.narration === 'narrator' ? 'VOICE: one unseen narrator tells the story in voice-over; short lines with room between them.'
    : 'VOICE: characters speak on camera in short natural lines; two people talk to each other in at least one scene.';
  const loc = slots.location ? `LOCATION: ${String(slots.location).slice(0, 200)}.` : `LOCATION: ${card.locationRule}.`;
  const beatLines = ol.beats.map((b) => `  - ${b.role.toUpperCase()} (${b.start}-${b.end}s): ${b.must}`).join('\n');
  const actLines = ol.acts.map((a) => `${a.k}: ${a.start}-${a.end}s (${a.beats.join(' + ')})`).join('; ');
  return `\n\nSTORY FILM (a story card, not a short ad). Card: "${card.title}" — ${card.logline}\n`
    + `STYLE: ${s.label}. LOOK: ${s.look}. Put this look in render_style and keep it identical in every scene.\n`
    + `LENGTH: ${ol.seconds}s exactly, ${ol.aspectRatio}, filmed as ${ol.actCount} acts (${actLines}). The scenes add up to ${ol.seconds}s and every scene is 15s or less. render_plan.structure is stitched_acts.\n`
    + `BEATS, in this order (the story is the card; the product is what turns it):\n${beatLines}\n`
    + `${cast}\n${voice}\n${loc}\n`
    + 'STORY RULES: the problem the product solves is the visible flaw of the story; in the TURN beat the product is used exactly the way the brand\'s own photos and site show it, with no invented feature and no invented screen. Every claim about the product comes from the brand profile; the story may dramatise the problem, never the product. No money, percent or multiplier digits in any spoken line (say them in words or leave them out). No on-screen text, captions, logo card or end card: the last beat is a shot. Each scene\'s visual says who is in it, where, and what changes, so the next scene can pick up from it, and no two scenes open on the same composition.';
}

export function newRun({ id, card, lengthSeconds = null, slots = {}, autoRun = false, resolution = null, now = Date.now() }) {
  const ol = outline(card, { lengthSeconds });
  const clean = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));
  return {
    id, cardId: card.id, custom: !cardOf(card.id) || undefined, card, style: card.style, lengthSeconds: ol.seconds, aspectRatio: STORY_ASPECT,
    resolution: ['480p', '720p', '1080p'].includes(resolution) ? resolution : null,
    slots: { product: clean(slots.product, 300), presenter: clean(slots.presenter, 120), rival: clean(slots.rival, 200), location: clean(slots.location, 200) },
    autoRun: !!autoRun, stage: 'screenplay',
    stages: { outline: { status: 'done', outline: ol }, screenplay: { status: 'pending' }, boards: { status: 'pending' }, clips: { status: 'pending' }, stitch: { status: 'pending' } },
    createdAt: now, updatedAt: now,
  };
}
const productName = (run, brand) => run.slots.product || brand?.sells || brand?.name || 'the brand\'s product';
export function screenplayBody(run, brand = null) {
  const s = styleOf(run.style);
  const brief = `A ${s.label.toLowerCase()} story film for ${productName(run, brand)}: "${run.card.title}". ${run.card.logline}`;
  return {
    product: brief, userAsk: brief, format: 'video', durationSeconds: run.lengthSeconds, recipe: s.recipe, talent: s.talent,
    storyCard: { id: run.cardId, ...(run.custom ? { card: run.card } : {}), lengthSeconds: run.lengthSeconds, slots: { rival: run.slots.rival, location: run.slots.location, presenterName: run.slots.presenterName || '' } },
  };
}
export function assembleBody(run, stage) {
  const sp = run.stages.screenplay;
  const base = { creative: sp.creative, durationSeconds: run.lengthSeconds, aspectRatio: run.aspectRatio, board: true, captions: false, endCard: false, music: false, ...(run.resolution ? { resolution: run.resolution } : {}), ...(run.slots.presenter ? { creator: run.slots.presenter } : {}) };
  if (stage === 'boards') return { ...base, boards: 'choose' };
  const b = run.stages.boards || {};
  const F = b.foundations && typeof b.foundations === 'object' ? b.foundations : {};
  const foundationImages = Object.fromEntries(['identitySheet', 'moodboard', 'hero', 'location'].filter((k) => typeof F[k] === 'string' && F[k]).map((k) => [k, F[k]]));
  const boardImages = Array.isArray(b.boards) ? b.boards.map((x) => (typeof x === 'string' ? x : x?.image)).filter(Boolean) : [];
  return { ...base, ...(Object.keys(foundationImages).length ? { foundationImages } : {}), ...(b.status === 'done' && boardImages.length ? { boardImages } : {}) };
}
export function nextStep(run) {
  const st = run.stage;
  if (st === 'done') return { stage: 'done', kind: 'done' };
  if (st === 'screenplay') return { stage: st, kind: 'create' };
  if (st === 'boards') return { stage: st, kind: 'render', jobType: 'stitch', body: assembleBody(run, 'boards') };
  if (st === 'clips') return { stage: st, kind: 'render', jobType: 'stitch', body: assembleBody(run, 'clips') };
  if (st === 'stitch') return { stage: st, kind: 'approve' };
  return { stage: st, kind: 'unknown' };
}
export function recordStage(run, stage, out = {}, now = Date.now()) {
  if (stage !== run.stage) throw Object.assign(new Error(`This run is at the ${STORY_STAGE_LABELS[run.stage] || run.stage} stage, not ${STORY_STAGE_LABELS[stage] || stage}.`), { status: 409 });
  const r = { ...run, stages: { ...run.stages }, updatedAt: now };
  const order = STORY_STAGES;
  const next = (s) => order[order.indexOf(s) + 1] || 'done';
  if (stage === 'screenplay') {
    if (!out.creative || !out.creative.video_storyboard) throw Object.assign(new Error('A screenplay is the planner\'s creative with a video_storyboard.'), { status: 400 });
    r.stages.screenplay = { status: 'done', creative: out.creative, at: now };
    r.stages.boards = { status: 'pending' }; r.stages.clips = { status: 'pending' }; r.stages.stitch = { status: 'pending' };
  } else if (stage === 'boards') {
    if (out.skipped) r.stages.boards = { status: 'skipped', reason: String(out.reason || '').slice(0, 400), at: now };
    else if (out.jobId && !out.result) r.stages.boards = { status: 'running', jobId: out.jobId, at: now };
    else r.stages.boards = { status: 'done', jobId: out.jobId || null, foundations: out.result?.foundations || {}, boards: (out.result?.boards || []).map((b) => (typeof b === 'string' ? { image: b } : { image: b.image, arcRole: b.arcRole || '', slots: b.slots || 0 })), at: now };
  } else if (stage === 'clips') {
    if (out.jobId && !out.result) r.stages.clips = { status: 'running', jobId: out.jobId, at: now };
    else r.stages.clips = { status: 'done', jobId: out.jobId || null, video: out.result?.video || null, segments: out.result?.segments || 0, actSeams: out.result?.actSeams || [], durationSeconds: out.result?.durationSeconds || 0, at: now };
  } else if (stage === 'stitch') {
    r.stages.stitch = { status: 'done', video: r.stages.clips?.video || null, at: now };
  }
  const done = r.stages[stage].status === 'done' || r.stages[stage].status === 'skipped';
  r.stage = done ? next(stage) : stage;
  return r;
}
export function editRun(run, { creative = null, lengthSeconds = null, slots = null, autoRun = null } = {}, now = Date.now()) {
  let r = { ...run, stages: { ...run.stages }, updatedAt: now };
  if (autoRun != null) r.autoRun = !!autoRun;
  if (slots && typeof slots === 'object') r.slots = { ...r.slots, ...Object.fromEntries(Object.entries(slots).filter(([k]) => ['product', 'presenter', 'rival', 'location'].includes(k)).map(([k, v]) => [k, String(v ?? '').trim().slice(0, 300)])) };
  if (lengthSeconds != null) {
    const ol = outline(r.card, { lengthSeconds });
    r.lengthSeconds = ol.seconds; r.stages.outline = { status: 'done', outline: ol };
    r.stages.screenplay = { status: 'pending' }; r.stages.boards = { status: 'pending' }; r.stages.clips = { status: 'pending' }; r.stages.stitch = { status: 'pending' }; r.stage = 'screenplay';
  }
  if (creative && creative.video_storyboard) {
    r.stages.screenplay = { status: 'done', creative, edited: true, at: now };
    r.stages.boards = { status: 'pending' }; r.stages.clips = { status: 'pending' }; r.stages.stitch = { status: 'pending' }; r.stage = 'boards';
  }
  return r;
}

export const publicStyle = (s) => ({ id: s.id, label: s.label, blurb: s.blurb, look: s.look, cast: s.cast, narration: s.narration, dialogue: s.dialogue, lengthRange: s.lengthRange, cards: STORY_CARDS.filter((c) => c.style === s.id).length, aspectRatio: STORY_ASPECT, preview: 'placeholder' });
export const publicCardSummary = (c) => ({ id: c.id, style: c.style, title: c.title, logline: c.logline, lengthSeconds: c.lengthSeconds, slots: c.slots, narration: c.narration, dialogue: c.dialogue });
export function cardRecipe(c, { lengthSeconds = null } = {}) {
  const ol = outline(c, { lengthSeconds });
  return { ...publicCardSummary(c), styleLabel: styleOf(c.style)?.label || c.style, look: styleOf(c.style)?.look || '', locationRule: c.locationRule, beats: c.beats, outline: ol, aspectRatio: STORY_ASPECT, stages: STORY_STAGES.map((s) => ({ id: s, label: STORY_STAGE_LABELS[s] })) };
}
export function listCards({ style = '', maxSeconds = 0, minSeconds = 0 } = {}) {
  return STORY_CARDS.filter((c) => (!style || c.style === style) && (!(+maxSeconds > 0) || c.lengthSeconds.min <= +maxSeconds) && (!(+minSeconds > 0) || c.lengthSeconds.max >= +minSeconds)).map(publicCardSummary);
}
export function publicRun(run) {
  return { id: run.id, cardId: run.cardId, title: run.card?.title || '', style: run.style, lengthSeconds: run.lengthSeconds, aspectRatio: run.aspectRatio, autoRun: !!run.autoRun, stage: run.stage, slots: run.slots,
    stages: STORY_STAGES.map((s) => ({ id: s, label: STORY_STAGE_LABELS[s], ...(run.stages[s] || { status: 'pending' }) })), next: nextStep(run), createdAt: run.createdAt, updatedAt: run.updatedAt };
}
