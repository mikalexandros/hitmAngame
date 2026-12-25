// THE BUNKER'S DOORS. Six steel doors in blind concrete bays, one in each side street from 43rd to 48th. All six always stand there; behind one of them
// lies the cell of captive.js, the same one for a whole game and dealt again for the next. The fronts leave the bay open for it (west.js, east.js).
import * as THREE from 'three';
import { CURB } from '../layout.js';
import { Builder, mix, rng } from '../kit.js';
import { LEAN, PAL } from '../style.js';
import { FURNITURE } from './props.js';

/** Middle of each doorway on the building line. Every one looks north (-z), like the cell's own door, so the room can stand right behind it. */
export const HIDEOUTS = [];
export const WIDE = .92, TALL = 2.0; // the opening, the same as in the cell
/** The door of this game: the same all game long and for everybody in the party, dealt again with the next. -1 if there are none. */
export function hideoutOf(seed, round = 0) { if (!HIDEOUTS.length) return -1; const r = rng((Math.floor(seed) % 1000003) * 31 + round * 7919 + 17); r(); return Math.floor(r() * HIDEOUTS.length) % HIDEOUTS.length; }
const STEEL = mix(PAL.slate, PAL.soot, .45), LEAF = mix(PAL.slate, PAL.bottle, .5), CONC = mix(PAL.concrete, PAL.granite, .3);

/** A blind bay of poured concrete from l to r, up to `top`, with the doorway in it. Local space of Builder.wall: x along the front, z out of it. */
export function bunkerBay(b, l, r, top) {
  const m = (l + r) / 2 - .34, a = m - WIDE / 2 - .11, c = m + WIDE / 2 + .11, up = CURB + TALL + .11, rnd = rng(Math.round(l * 100) + 7), P = new THREE.Vector3(m, 0, 0).applyMatrix4(b.M), first = b.P.n; // the cell reaches further to one side of its door than to the other
  const panel = (x0, x1, y0, y1) => { b.paint(CONC, { k: .9 + rnd() * .12 }).box({ w: x1 - x0 - .014, h: y1 - y0 - .014, d: .08, x: (x0 + x1) / 2, y: y0 + .007, z: -.04, ch: .010 }); b.paint(PAL.ink, { k: 1.5 }); if (x1 - x0 > .8) for (const u of [.2, .8]) for (const v of [.22, .78]) b.at({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * v, z: .001, rx: Math.PI / 2 }, () => b.lathe([[.022, 0], [.001, .0005]], 8)); };
  const rows = [0, CURB + .95, up]; for (let y = up + 1.05; y < top - .5; y += 1.05) rows.push(y); rows.push(top);
  b.paint(PAL.ink, { k: 1.5 }); b.rect(l, 0, a, up, -.03); b.rect(c, 0, r, up, -.03); b.rect(l, up, r, top, -.03);
  for (let i = 0; i < rows.length - 1; i++) for (const [p, q] of i < 2 ? [[l, a], [c, r]] : [[l, r]]) { const n = Math.max(1, Math.round((q - p) / 1.5)); for (let k = 0; k < n; k++) panel(p + (q - p) * k / n, p + (q - p) * (k + 1) / n, rows[i], rows[i + 1]); }
  // Frame, sill, a slab against the rain and the lamp under it
  b.paint(STEEL, { gloss: .25 }); for (const x of [a + .055, c - .055]) b.box({ w: .11, h: TALL + .11, d: .20, x, y: CURB, z: -.06, ch: .014 }); b.box({ w: WIDE + .22, h: .11, d: .20, x: m, y: CURB + TALL, z: -.06, ch: .014 }); b.box({ w: WIDE, h: .012, d: .18, x: m, y: CURB, z: -.07, ch: .004 });
  b.paint(STEEL, { gloss: .4, k: 1.2 }); for (const y of [.18, .72, 1.26, 1.82]) for (const x of [a + .055, c - .055]) b.at({ x, y: CURB + y, z: .040, rx: Math.PI / 2 }, () => b.lathe([[.012, 0], [.009, .005], [.001, .007]], 8));
  b.paint(CONC, { k: .84 }).box({ w: 1.9, h: .13, d: .62, x: m, y: up + .30, z: .27, ch: .02 });
  b.paint(PAL.soot, { gloss: .3 }).box({ w: .26, h: .05, d: .13, x: m, y: up + .25, z: .20, ch: .012 }); b.paint(mix(PAL.lamp, PAL.cream, .4), { glow: .9 }).box({ w: .20, h: .045, d: .085, x: m, y: up + .207, z: .20, ch: .014 });
  // The houses lean in over the avenue (style.js). A door that has to shut stands upright: the bay takes the lean back round the doorway and keeps it at the piers.
  const wide = [m - l, r - m], V = b.P.a; for (let i = first; i < b.P.n; i += 3) { const d = P.x - V[i], far = wide[d < 0 ? 0 : 1], w = 1 - Math.min(1, Math.max(0, (Math.abs(d) - 1.1) / (far - 1.1))); V[i] /= 1 - LEAN * Math.max(0, V[i + 1]) * w; }
  HIDEOUTS.push({ x: P.x, z: P.z });
}

/** The leaf from the street side. Its own space: hinge at the origin, the leaf along +x, the street towards -z. */
function leaf() {
  const b = new Builder(), paint = (k = 1) => b.paint(LEAF, { gloss: .25, k });
  b.at({ x: WIDE / 2, ry: Math.PI }, () => { // from here on seen from outside, +z towards the street
    const W = WIDE / 2 - .006; b.paint(PAL.ink, { k: .6 }).rect(-W - .02, 0, W + .02, TALL + .02, -.02); paint().box({ w: W * 2, h: TALL - .035, d: .05, y: .028, z: 0, ch: .008 }); paint(1.12);
    for (const [y, h] of [[.05, .10], [.95, .09], [1.85, .10]]) b.box({ w: W * 2 - .02, h, d: .014, y, z: .030, ch: .004 }); for (const x of [-W + .06, W - .06]) b.box({ w: .09, h: TALL - .10, d: .013, x, y: .05, z: .029, ch: .004 });
    b.paint(LEAF, { gloss: .45, k: 1.25 }); for (const x of [-W + .06, W - .06]) for (let i = 0; i < 9; i++) b.at({ x, y: .16 + i * .21, z: .036, rx: Math.PI / 2 }, () => b.lathe([[.012, 0], [.009, .005], [.001, .007]], 6));
    b.paint(STEEL, { gloss: .3 }).box({ w: .34, h: .11, d: .02, x: 0, y: 1.54, z: .030, ch: .006 }); b.paint(PAL.ink).rect(-.13, 1.565, .13, 1.625, .042); b.paint(STEEL, { gloss: .35, k: 1.1 }); for (const x of [-.075, 0, .075]) b.box({ w: .014, h: .07, d: .012, x, y: 1.56, z: .046, ch: .003 });
    b.paint(PAL.steel, { gloss: .5, k: .9 }).tube([[-.30, 1.24, .03], [-.30, 1.24, .085], [-.30, 1.21, .10], [-.30, .95, .10], [-.30, .92, .085], [-.30, .92, .03]], .012, 8); b.paint(STEEL, { gloss: .4 }).box({ w: .10, h: .20, d: .02, x: -.34, y: 1.32, z: .028, ch: .006 });
  }); return b.geometry();
}

export function build(ctx) {
  const all = []; const g = leaf(); 
  for (const h of HIDEOUTS) {
    const hinge = new THREE.Group(), m = new THREE.Mesh(g, ctx.paintMat); m.receiveShadow = true; hinge.add(m); hinge.name = 'bunker-door'; hinge.position.set(h.x - WIDE / 2, CURB, h.z + .06); ctx.scene.add(hinge); all.push(hinge);
    FURNITURE.push({ x: h.x, z: h.z - .9, r: 1.15 }); // the pavement before the door stays free
  }
  // Behind a door that falls shut there is only the dark. Shown for that moment and no longer.
  const k = new Builder(), W = WIDE / 2 + .02, D = 1.05; k.paint(PAL.ink, { k: .5 }); k.quad([-W, 0, D], [W, 0, D], [W, TALL, D], [-W, TALL, D], [0, 0, -1]); for (const s of [-1, 1]) k.quad([s * W, 0, .1], [s * W, 0, D], [s * W, TALL, D], [s * W, TALL, .1], [-s, 0, 0]); k.quad([-W, TALL, .1], [W, TALL, .1], [W, TALL, D], [-W, TALL, D], [0, -1, 0]); k.quad([-W, .003, .1], [W, .003, .1], [W, .003, D], [-W, .003, D], [0, 1, 0]);
  const dark = new THREE.Mesh(k.geometry(), ctx.paintMat); dark.visible = false; ctx.scene.add(dark); let on = -1, u = 1;
  ctx.hideout = {
    /** You are on your way out: the street's own leaf makes room for the one in the cell. */
    open(i) { if (all[i]) all[i].visible = false; },
    /** slam: it falls shut behind you. */
    shut(i, slam = false) { const h = all[i]; if (!h) return; h.visible = true; h.rotation.y = 0; if (!slam) { if (on === i) { dark.visible = false; on = -1; } return; } on = i; u = 0; h.rotation.y = -1.55; dark.position.set(HIDEOUTS[i].x, CURB, HIDEOUTS[i].z); dark.visible = true; },
  };
  ctx.tick((t, dt) => { if (on < 0) return; u += dt; const p = Math.min(1, Math.max(0, u - .35) / .75), h = all[on]; h.rotation.y = -1.55 * (1 - p * p) - (u > 1.1 ? Math.exp(-(u - 1.1) * 9) * Math.abs(Math.sin((u - 1.1) * 16)) * .05 : 0); if (u > 1.7) { h.rotation.y = 0; dark.visible = false; on = -1; } });
}
