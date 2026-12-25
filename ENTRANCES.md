# ENTRANCES. How a client comes into the bunker. Contract for four builders.

Director: "for all the beginning cutscenes a few possibilities of how the character comes in, unique for each character, and some more variation in animation, such as some come hasty inside with a lot of people, and it should vary. Really think of a few others, like storming in or being down or whatever. But prevent cringe text. The dialogue I want to do myself."
So: NO text, no speech, no mouthing, no captions, no names. Acting by body, timing, people round them, door, light, objects and camera. Serious film, never slapstick, never a wink. Each entrance must tell in two seconds who this person is and how their day is going. Movement stays smooth; the camera never shakes wildly; no strobing light.

## The 24 (id: what happens). Gait = loop clip that travels; clips = on the spot.
EXECUTIVE
- entourage: hurries in amid five people in a moving cluster, phone at his ear, one aide keeps pace showing a folder; he ends the call, hands the phone off without looking, a small wave and they all go. Gait `stridePhone`; clips `phoneAway` (once), `dismiss` (once).
- storm: door flung open, he comes straight at the table, both fists down, stays bent, breathes, straightens, puts his jacket right. Gait `storm`; clips `slam` (once, hit), `slamHold` (loop), `recover` (once).
- waiting: nobody comes in. He has been sitting in the dark all along; a lamp comes on over him; he looks up slowly, gets up. Clips `sitDark` (loop, seated, head low, hands folded), `lookUp` (once, seated).
- shaken: slips in backwards, presses the door shut, stands with his forehead near the steel, pulls the tie loose, collects himself, turns round as the man we know. Gait `backIn` (backwards, short); clips `doorPress` (loop), `loosenTie` (once), `collect` (once).
ELEGANT
- swept: two guards go in first and search the room without a word; only when one nods does she come in, unhurried, not looking at them. Gait her own `walk`; clip `survey` (once).
- turned: she already stands at the far wall with her back to us, quite still; long; turns. Clips existing `away`, `turnBack`; new `backStill` (loop).
- late: door stands open, empty corridor light for a long moment; she appears in the frame, stops on the threshold, waits until the room is hers, then comes. Clips `threshold` (loop), `stepIn` (once).
- cold: comes in fast and silent, a man trailing her trying to explain with his hands; without turning she raises one hand; he stops dead, backs out. Gait `glide` (quick, level); clip `silence` (once).
HEAVY
- crew: the door is shouldered open, four rough men crowd in with him, spread along the walls; he looks round at each, a jerk of the head, they stay by the door or go. Gait `swagger`; clip `headJerk` (once).
- hurt: comes in holding his side, one leg drags; a man wants to support him, he pushes the arm off; leans on the table, breath, forces himself upright. Gait `limp`; clips `pushOff` (once), `propTable` (loop), `forceUp` (once).
- load: carries a heavy steel case against his belly, drops it on the table so that the lamp swings and dust jumps, rolls his shoulders. Gait `carry`; clips `drop` (once, hit), `rollShoulders` (once).
- winded: down all the stairs; stops inside the door bent over, hands on thighs, lifts one finger: wait; wipes his face, comes on. Clips `winded` (loop), `oneMoment` (once), `wipeFace` (once).
TOUGH
- burst: kicks the door open, checks both corners with quick eyes, straight through the room. Gait `stalk`; clips `kickIn` (once, hit), `corners` (once).
- wounded: comes along the wall with a hand on it, slides down it, sits a moment with head back, pushes herself up. Gait `wallWalk`; clips `slideDown` (once), `downSit` (loop), `pushUp` (once).
- brawl: pushes a struggling man in front of her by the collar, sends him on out of the picture along the wall to the guard, wipes her hands. Gait `drive`; clip `sendOff` (once), `wipeHands` (once).
- shadow: slips through a narrow gap, listens at the closed door, one hand up for silence, then relaxes. Gait `prowl`; clips `listen` (loop), `hushRoom` (once), `easeOff` (once).
NERD
- late run: runs in with an armful of papers, brakes too late, they fan out over table and floor; gathers a few, gives up, faces us. Gait `runPapers`; clips `skid` (once, hit = papers go), `gather` (loop, crouched), `giveUp` (once).
- delivered: two big guards bring him in by the upper arms, his feet hardly keep up; they let go; he stumbles, straightens his jumper. Gait `marched`; clips `letGo` (once), `straighten` (once).
- under: already there, on his knees under the table behind a cable; hears us, comes up too soon, a dull knock against the edge (hurts, not funny), stands. Clips `underTable` (loop), `comeUp` (once, hit).
- triple check: enters backwards watching the corridor, shuts the door, tries it, goes, returns, tries it again. Gait `scurry`; clips `backPeek` (loop), `tryDoor` (once).
ELDER
- court: six men enter two by two and line both sides in silence; only then he, slowly, between them; the last one closes the door. Gait own `walk`; clip `acknowledge` (once).
- arm: comes in on somebody's arm; at the table he taps the hand on his sleeve twice, takes his weight back on the cane; the other withdraws. Gait `onArm`; clip `patHand` (once).
- asleep: already in the chair, chin on his chest, hands on the cane; the light comes; one eye, then the whole man. Clips `asleep` (loop, seated), `wake` (once, seated).
- grief: comes in alone, stops halfway, head down, hat-less, shoulders sink; stands; a hand over the eyes; then the back straightens, and what is left is hard. Gait `heavyWalk`; clips `sink` (once), `bowed` (loop), `harden` (once).

## Files and owners. Touch nothing else.
A `src/game/entry-clips-a.js`: `export const ENTRY_A = { executive(C, K) {...}, elegant(C, K) {...}, heavy(C, K) {...} }`
B `src/game/entry-clips-b.js`: `export const ENTRY_B = { tough, nerd, elder }` the same way.
   Each returns { clipName: clip(...) } made with the engine of clients.js. K = `{ clip, small, during, tug, ss, bell, add, footfalls, plant, V3, TAU, PI, HALF, THREE, clamp, lerp, SPACE, ... }`: the helpers both files need. Neither file imports clients.js (that would be a cycle). A owns the hook in clients.js: exports nothing new but builds K once and merges the results into the clips of each client in `cast()` as `{ ...common(C), ...OWN[id](C), ...(ENTRY_A[id] || ENTRY_B[id])(C, K) }`; if an entry function throws, log it and go on without. B tells A nothing; B reads clients.js and uses only names that exist there at top level; A puts every top-level helper and constant that is of use into K, by its own name.
   Clip fields besides those of the engine: `dur`, `once`, gaits `stride` (metres per loop, negative = backwards), `hit` (phase 0..1), `starts`/`ends` ('stand' unless named otherwise here), `seated: true`, `hand` = [side, height, forward] where a hand touches something, `floor` / `wall` (metres to the wall and its side) when leaning. Texture rows of a client stay under 4096 in total: check the present count and spend at most about 700 rows on entrances.
C `src/game/escorts.js`: everybody else. `export const ESCORTS = { guard, aide, thug, driver, helper, captive }`, person objects in the shape of PEOPLE made from the figures of people.js with own looks (several looks each: `looks` array; men and women), own clip set baked apart from the crowd: walk, walkFast, run, stand, standGuard, lineUp, look, search, holdDoor, closeDoor, nod, turnLeave, support (arm for somebody leaning), march (holding an arm), showFolder, takePhone, plead, stopDead, backOut, struggle, stumble, shovedAside. Each clip says dur, once, stride. Plain clothes, nothing comic, no police.
D `src/game/entrances.js` and the edits in `briefing.js`, `bunker.js`, `room.js`: `export function planEntrance({ id, r, who, B, ... })` picks one of the four with the briefing's own random stream (`r`), and stages it: way through the room, gaits, clips, escorts and their ways (nobody walks through anybody, the table or the door leaf), the door (flung, kicked, shouldered, eased, already open, already shut), lamps (dark, coming on, swinging after a blow), objects (phone, folder, case, papers, cable), 2 to 4 shots made for that entrance instead of the general `open`/`enter`/`away` shots, then a seamless join into the existing act. Length 6 to 15 s. The same seed gives the same film for everybody. Falls back to today's entrance when a clip or escort is missing.
