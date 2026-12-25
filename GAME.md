# GAME BLUEPRINT (read with CONTRACT.md; its VERSION 3 LOOK applies)

## What the director asked for (never contradict it, never add rules or story of your own)
- Solo or up to 4 hitmen. A round: cinematic briefing in a bunker -> walk Times Square -> find ONE person together -> shoot them.
- **Briefing**: a choreographed cutscene. Always the same bunker room, a different client each time (corporate, evil, criminal, tough, intimidating, or a nerd who just wants someone dead). The target is shown in a varying way at a varying place in the room: hologram, projector on the wall behind the table, small TV, big 4K wall screen, small analogue TV, or pictures (sometimes vague) on the wall.
- **Dialogue belongs to the director.** Never write any. `src/game/story.js` holds empty slots; empty = the client acts silently. No invented names, slogans or lore on screen.
- **Danger can be anyone or anything**, very dynamic, a combination of everything.
- **Abduction** has several outcomes: (a) a cell like the bunker but slightly smaller, behind one of six real doors in the side streets (city/hideout.js): one door per game, dealt again for the next; when the lock breaks you walk straight out onto that pavement; (b) a coffin underground: shoot the wood; with luck there is enough ammo to break it, dirt pours in, then crawl out or suffocate; (c) locked in a van watching camera feeds of where it is parked, out only if another hitman finds and shoots the van, or a random event in the crowd does it.
- **A full-on city**: many different things can happen at any time; new things every time. But easy on the eyes: calm between moments, never a wall of noise.
- Only the UI words needed to play (short, plain). No gore: a hit is a stagger and a fall. No sexual content.

## Principles
- `t` = shared clock `(Date.now()/1000)%172800`. Happenings and crowd are pure functions of (t, seed). Things players cause travel as events.
- `rng(seed)` from kit.js for anything shared; Math.random only for private cosmetics.
- Artists do not run, test or syntax-check anything; re-read instead. The lead may run and look at the game privately (V4.md, Rules).
- Per frame: no allocation in hot loops, no new materials or lights. All meshes use `paint()` from style.js, or a ShaderMaterial that follows its rules. No THREE lights.

## Interiors
Each lives far below the street and is built once, on first use, hidden when unused; while inside, city, crowd and sky are hidden. Street sun, neon and fog are wrong there, so they use `interior({ lamps:[{pos,color,power,range,dir,cone}], ambient, skin })` from `src/game/room.js`: a ShaderMaterial for normal Builder geometry (position, normal, color, fx), up to 6 lamps with soft falloff and optional cones, lamp reflections on gloss, `uniforms.lamps` adjustable at run time, with the same skinning attributes as crowd.js when `skin` is given. Origins: bunker [0,-400,0], cell [60,-400,0], coffin [120,-400,0], van [180,-400,0]. Shape: `buildX(ctx) -> { group, origin, show(on), update(t,dt), ... }`.

## Modules, owners, exact exports
- **game/room.js** (bunker artist): `interior(opts)`; `class Actor { constructor(parent, person, material opts); play(clip,{fade=.3,speed=1,at=0}); pos (Vector3, relative to the interior); yaw; update(dt); done }`. It uses `bakePerson(person)` -> `{ tex, clips }` from crowd.js (integration adds that export; it is the existing `bake`).
- **game/bunker.js** (bunker artist): `buildBunker(ctx)` adding `marks {client:[...], door, table}`, `displays { hologram, projector, tv4k, tvSmall, tvOld, photos }`, each `{ place(slot 0..3), show(targetKind, vague 0..1), hide() }`. The display shows the real target model, so what you see is who you look for.
- **game/briefing.js** (bunker artist): `playBriefing({ ctx, seed, targetKind, onDone }) -> { update(t,dt,camera), skip() }`. Client, act, display, place and camera work all come from seed. 25-45 s, skippable.
- **game/clients.js** (client artist): `CLIENTS = { id: { bones, build(lod), clips, stride, acts:[ [ {clip, dur, mark, look:'table'|'display'|'players'|'away'} ] ] } }`, 6 clients, 3+ acts each.
- **game/story.js** (bunker artist): `STORY = { clientId: [ [ { at: seconds, text: '' } ] ] }`, every text empty, with a comment showing the director where to type.
- **game/looks.js** (wardrobe artist): `registerLooks(PEOPLE)` adds kinds `man#1..`, `woman#1..` that share `bones` and `clips` (same objects) with the originals; `LOOKS = { kind: { tags:[plain visible features] } }`; also adds the extra clips below to both people.
- **game/captive.js** (captivity artist): `startCaptivity({ ctx, seed, kind:'cell'|'coffin'|'van', ammo, vanSpot:[x,z,yaw] }) -> { update(t,dt,camera,input), shoot(), free(), state:'held'|'out'|'dead', feeds(renderer,scene) }`.
- **game/happenings.js** (city events artist): `class Happenings { constructor({ ctx, seed, walkers }); update(t,dt,camera); actors(t,push); danger(t) -> incidents that can hurt or free someone; trigger(type,x,z,t,seed); onShot(x,z,t) }`.
- **game/brain.js** (systems designer): `class Brain { constructor({ seed, round, walkers, happenings, solo }); target; tick(t,dt,me,party) -> intents; hear(event); actors(t,push) }`. Pure logic, no three.js. Intents: `{type:'hurt'|'shot'|'grab'|'taken'|'warn'|'distract'|'freed', ...}` documented at the top of the file.
- **game/play.js** (integration): state machine lobby -> briefing -> hunt -> captive -> down -> result -> next round; pistol view model, firing as a ray against the crowd, HUD, events over the net. Also edits main.js, crowd.js, player.js, net.js, server.mjs, index.html.
- **net.js**: `join(code,onPlayers,onLost)` stays; each player also carries `g = { r: round seed, s: state, e: last 8 events [n, type, ...numbers or short strings] }`. Host = earliest to join.
- **city/deliveries.js** (delivery artist): `build(ctx)`, plus `DELIVERIES.at(t)` -> riders and van now in the streets, for later use as danger or distraction.

## Walkers
A walker is `{ person, at(t,out) }` (crowd.js: out.hide, out.s, once clips). To take one over, set `w.over = (t,out) => boolean`; crowd.draw calls it after `at` (integration adds this).
Extra clips on both people, same solver, once-clips marked: run, aim, fire (once), hurt (once), fall (once), dead, cower, phone, point, handsUp, grab, argue, dance, sit, film.

## Delivery brands (from the director)
Two food delivery brands that show up now and then, not too often: **Manu Meals** and **Beau-na-petite**. Real couriers in real outfits, with a big, well-designed delivery bag on the back of a bicycle, moped or motorbike. Simple logos, told apart by lettering: Manu Meals heavy, Beau-na-petite somewhat lighter; the bags differ slightly too. Manu Meals alone also has a small van with its logo that drives. The logos must not look AI-made or stock: no burger, bread, cutlery, chef hat, pin, leaf, smile or swoosh.

## Golden name tiles (from the director)
`city/fame.js`: nine names, each exactly once, dealt over the pavements. `ctx.fame.place(seed)` must be called by play.js at the start of EVERY round with the round seed, so places and damage differ per game and match within a party. `ctx.fame.spots` lists them. Do not change the names.

## Integration to-do
- brain.js tests `clip === 'walk'` in two places; walks now have moods, starts and stops. Use `/^(walk|startWalk|stopWalk)/`, keep `out.clip`, take the stride from that clip.
- `w.over` that changes `clip` must also set or clear `clip2` and `mix`.

## Street characters (from the director): people who ask, pester or distract, by movement only, never by text or speech
Five characters, several looks each, some very intimidating, some not. "Super dynamic", "super many variations in animation". Weathered New York street people with presence and dignity: bold stereotype in silhouette and clothes is welcome; no ethnic caricature, no mocking, no drug use, no text signs (cardboard stays blank).
Files: `game/strays-a.js` (`STRAYS_A = { looming:[...], twitch:[...] }`), `game/strays-b.js` (`STRAYS_B = { cartman:[...], cupper:[...], shadow:[...] }`), `game/strays.js` (behaviour).
- **looming**: huge man, storms up, palm right in your face, blocks the way. Very intimidating.
- **twitch**: thin, fast, unpredictable, circles you, sudden stops, too close. Unsettling.
- **cartman**: dumpster picker with an overloaded shopping cart, digs through bins, offers you things from the pile, shoves the cart across your path. Gruff, half harmless.
- **cupper**: small, old, bundled up, sits against a wall with a paper cup or shuffles beside you, tugs your sleeve. Not intimidating, hard to ignore.
- **shadow**: slippery charmer; walks right behind you, copies you, pops up on the other side, offers a handshake and does not let go. Playful, then uncomfortable.
Each look = `{ bones, build(lod), stride, clips, cap }`; looks of one character share the same `bones` and `clips` objects.
Clip names all five must have: stand, idle2, idle3, walk, hurry, spot (once: notices you), approach (walking towards you with intent), beg, beg2, beg3 (loops, rising insistence), block (loop), follow (walk beside or behind, looking at you), reject (once), rage (once, no hit), giveUp (once), leave (walk off), thanks (once), flinch (once), cower (loop), flee (run), fall (once), dead (loop, still). Plus at least 8 signature clips per character, listed in `SIGNATURE = { character: [{ clip, role:'idle'|'pester'|'startle'|'exit', once, dur, reach }] }` exported from the same file. Travelling clips carry `stride`; every clip `dur`; once-clips begin and end in 'stand' unless `ends` says otherwise.
`game/strays.js`: `class Strays { constructor({ scene:ctx, seed, solo }); list -> walker-like actors for crowd.draw; update(t, dt, me, others, player); state() / hear(id, state); onShot(x,z,t); near(x,z,r) }`, `registerStrays(PEOPLE)` adds the kinds `stray:<character>:<n>`.

## Trash, raccoons, Reaper (from the director)
Trash cans and trash, big and small. Some big and some small ones have a chance of raccoons round them: always a different number, or none. Now and then a raccoon just walks through the city. A man in a Grim Reaper costume can appear. "Super dynamic", many animations, never the same thing twice; easy on the eyes.
Files: `city/trash.js` (`build(ctx)`, `TRASH` = sites [{ x, z, yaw, kind, rim, spots }]) and `game/visitors.js` (`class Visitors { constructor({ ctx, seed }); list -> walker-like actors for crowd.draw; update(t, dt, me, others); near(x,z,r); onShot(x,z,t) }`, `registerVisitors(PEOPLE)` adding kinds `raccoon:A..D`, `reaper:A..D`). Facts: CRITTERS.md.
- brain.js `clearOutfit()` and any other outfit pick must skip `PEOPLE[k].rare` (police uniform man#11).
- happenings.js and strays.js must keep clear of couriers: read `DELIVERIES.at(t)` from city/deliveries.js.
- Bike couriers ride x = 1.5 / -2.5 on the avenue; Manu Meals van uses the west lane and the kerbs at 43rd W and 42nd W.
- Pause menu: src/game/pause.js. Solo freezes both clocks through `lost`; use clock() in play.js, never performance.now() directly, for anything that must stop in a pause.
