# Times Square — build contract

Read `src/style.js`, `src/layout.js`, `src/kit.js` (and `src/main.js` for how modules are called) completely before writing. They are fixed; do not edit them.

**Hard rule from the creative director: nobody runs or tests anything.** No node, no `--check`, no browser, no servers, no scripts. Get correctness by reading your own code back line by line. The director runs it. *(Changed later: the lead may run and look at the game privately, see V4.md.)*
**Second hard rule: do not invent.** No story, characters, brands, slogans, jokes, easter eggs or extra features. Model what really stands in Times Square and what this contract asks for. No real company names or logos anywhere.

## Look
Kodachrome late afternoon. Low sun from the west down the cross streets; the square itself in cool open shade. Tailored, confident shapes: big clear silhouettes, crisp chamfers, a few well-chosen details at the scale the eye meets them, quiet areas between. Think mid-century travel illustration built as an architectural model. The paint shader supplies brushwork, light bands and air, so geometry supplies form and COLOUR BLOCKING.
- Colours only from `PAL` (or `mix()` of two PAL colours, or `k` shading .7–1.15). Neighbouring big shapes must differ in value, not just hue.
- What reads as machine-made and is banned: raw unchamfered boxes at eye level, uniform repetition with no rhythm, random colour confetti, evenly scattered props, neon purple/cyan, floating or intersecting parts, details of all one size, primitives stuck together (sphere head on cylinder neck).
- What reads as designed: a base, a middle and a top on every building; grouped rhythms (A-B-A bays); thick/thin contrast; asymmetry with a reason; ground contact (plinths, kerbs, skirts); parts that overlap and wrap.
- Units are metres, real-world sizes. Eye level is 1.66. Everything stands on y = CURB (0.15) except road surface (0).

## API reminders
- `export function build(ctx)` in `src/city/<name>.js`, synchronous. `ctx.add(name, builder, {cast})`, `ctx.casters` (shared Builder: add simple closed prisms/boxes for building shadow volumes, slightly (0.25 m) INSIDE the visible walls, so they never shadow their own facade), `ctx.collide.poly/circle/box`, `ctx.decals.art(key,pw,ph,draw)` + `.place(frame,w,h,art,{glow})`, `ctx.tick((t,dt,camera)=>…)`, `ctx.movers.push((t,p,r)=>…)`, `ctx.low`, `ctx.scene`, `ctx.paintMat`.
- Main already registers collision for every `BUILDINGS` footprint.
- One Builder per building or per ~80 m block of props so culling works; not one per object, not one for the whole city. Triangle budgets are per module below and are real limits.
- `b.wall(a, b, (len)=>{…})` gives a frame on a wall: x along, y up, z out. Walls of a footprint are wall i = poly[i]→poly[i+1]. `facade()` works only inside such a frame and starts by drawing piers at z=rib and glass at z=-recess: so do NOT also draw a solid prism wall in the same plane (the glass would be hidden). Behind facades nothing is needed; add roofs with `prism(poly,y0,y1,{walls:false})` or set-back prisms.
- Avoid coplanar overlapping faces (z-fighting): separate by at least 0.02 m near, 0.06 m on far towers.
- In local xy, `extrude(points, depth, z)` is centred on z. `box` y is its BOTTOM. `lathe/cyl/ball/loft/tube` have no built-in placement beyond their own x/y/z; use push/at.
- `loft` rings must all have the same point count and run in order along the form.
- Euler order is YXZ. Angles in radians. three.js r188: `THREE.Clock`, `PCFSoftShadowMap`, `.geometry.merge` etc. are gone.
- Instanced things: `new THREE.InstancedMesh(builder.geometry(), ctx.paintMat, n)`; material handles it. Set `instanceMatrix.needsUpdate`, and `frustumCulled=false` or compute bounds.
- Do not use Math.random or Date; use `rng(seed)` and the `t` you are given, so all players see the same city.

## VERSION 2 - what changed (read this last; it overrides the above where they differ)
The director played v1. Verdict: "I like it but it has to be more stylized, also the buildings, and the ads much better, and the New York feeling 10x. Improve character models, they're ok but slightly higher quality."
- The core look is already rebuilt in style.js/kit.js/layout.js/main.js: drawn ink contours at every fold and silhouette, three hard light steps, hatching in shade, hinted brickwork on warm masonry above y 5.5, stronger colour, paper tooth. `facade()` now draws blinds, slanting reflections, warmer lit windows and has a `sill` option (true or hex). Do not edit those four files.
- Direction: a moving mid-century travel poster of New York, drawn by one confident illustrator. Caricature the character of each thing: push proportion (heavier cornices, fatter water tanks, bolder arches, chunkier window frames, simplified bay counts), use bigger flat colour blocks with clear value separation, and give every building one unmistakable idea you can read in half a second. Fewer, larger, more characterful details; not more small noise. Ink lines appear on geometry folds by themselves, so clean big planes with deliberate folds look best; dense tiny geometry turns to scribble. Avoid details under 6 cm above eye level.
- Colour: neighbours along a street front must alternate clearly (e.g. oxblood brick, cream terracotta, bottle-green iron, ochre, slate-blue glass). No long runs of beige or grey.
- LEAN: after building, main.js shears all static building geometry x' = x*(1-0.0013*y), so towers loom in over the avenue. Model everything straight and ignore it. It applies to ground, landmarks, west, east, backdrop, signs, storefronts, ctx.casters and ctx.wallDecals; NOT to props, traffic, streetlife or ctx.decals. So: printed things fixed to buildings use `ctx.wallDecals` (same API as ctx.decals), things in the street use `ctx.decals`.
- layout.js has 20-odd new signs appended to BUILDINGS[*].signs (existing indexes unchanged). signSkip already covers them.
- New modules: src/city/storefronts.js (everything fixed to buildings at street level) and src/city/streetlife.js (steam, birds, rubbish, etc.).
- Words: real New York place/transit/traffic wording and plain generic trade words (PIZZA, HOTEL, DINER, COFFEE, DELI, PARKING, SHOES, OPEN 24 HOURS, ON BROADWAY) are now allowed. Still no real brands, no invented brand names, no real people.
- Artists still do not run, test or syntax-check anything (the lead may, see V4.md). The game currently works for the director, so do not break it: keep exports and signatures, be conservative with plumbing, bold with form.

## VERSION 3 LOOK (overrides anything above that disagrees)
The director found v2 too comic-book. The game is now modern cinematic New York at dusk: stylised shapes and colours, but soft smooth shading, deep blue shade, a last warm glow down the cross streets, and neon billboards as the real light source (their colour falls on walls, people and damp asphalt).
- No ink outlines, hatching, hard shade steps, halftone dots, drawn reflection strokes, or anything fixed to the screen.
- Lighting lives in style.js only. Models: clean smooth forms, real proportions and materials, no exaggerated cartoon shapes. Same PAL.
- Lamps, shop windows and headlights are on.
- Easy on the eyes: slow, calm movement; no flicker or strobing.
