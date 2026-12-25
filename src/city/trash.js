// TRASH. Dumpsters, wheeled bins, wire baskets, small cans, a can on its side, sacks and tied cartons, and where raccoons may use them.
// Every model is drawn in its own frame: y = 0 is the ground, +z faces the people walking past.
import { AVE, BOUNDS, BUILDINGS, LANES, RECRUIT, STREETS, TKTS, crossZ, groundY, isRoad } from '../layout.js';
import { Builder, mix, ring, rng } from '../kit.js';
import { PAL } from '../style.js';
import { CROSS_HALF, SUBWAYS, footCrossings } from './ground.js';
import { FURNITURE } from './props.js';

const PI = Math.PI, H = PI / 2, TAU = PI * 2;

/**
 * Filled by build(): { x, z, yaw, kind, big, climb, rim, r, spots }.
 * kind: dumpster | bin | basket | can | tipped | heap | bags. big: true for the large ones. rim: height of the rim above the ground, 0 where there is none.
 * climb: true when a raccoon fits inside (rim .95 and opaque, as CRITTERS.md asks).
 * spots, each a list of { x, y, z, yaw } ready for a walker (y already holds ground and rim allowance), possibly empty:
 *   peek (also popUp and climbOut: origin at the hiding place, facing out), climbIn (its start), climbOutEnd (where climbOut leaves him),
 *   rummage, digBag, stand, eat, sit, sleep,
 *   routes: [{ side: 'left' | 'right' | 'behind', pts: [[x, z], ...] }], from out of the way to beside the bin. Read backwards to leave.
 */
export const TRASH = [];

const LIMIT = 32, MAX_TRIS = 57000;

// Groups who stand about (paths.js), as in streetlife.js: [x, z, clear radius].
const STANDERS = [
  [-26.6, -124.2, 1.5], [-22.4, -123.7, 1], [-18.6, -124.3, 1.5], [-17.4, -57, 1.5], [-17.7, -64.2, 1.2], [-15.7, -49.5, 1.1], [-18.4, -67.2, 1.5], [16.2, 62.5, 1.8], [15.2, 54.5, 1.1], [17.8, 67.4, 1.1],
  [14.6, 47.5, 1.1], [27.6, 102, 1.5], [30.2, 112, 1], [33.3, 124, 1.8], [37.5, 140, 1], [17.6, 149.8, 1.5], [23.4, 149.6, 1.8], [27.3, 149.8, 1], [39, 190, 1.1], [42.2, 206, 1.1], [50, 190, 1.5], [15, 186, 1],
  [15, 204, .7], [-34.2, -118, 1], [-53, -200, 1], [14.15, -24, 1.1], [14.15, -52, 1.6], [14.15, -97, 1.1], [-14.35, 31, 1.1], [14.15, -139, .7],
];
// Flat things without a collider: cellar hatches [building, wall, u] and subway gratings [x, z], from streetlife.js.
const HATCHES = [['astor', 1, 21], ['paramount', 1, 47], ['marriott', 1, 21], ['w46b', 1, 3.2]], GRATES = [[6.75, -97.4], [-7.6, 34.1]];
// Side-street tarmac used by deliveries.js: x0, z0, x1, z1.
const RIDES = [[-43, -6, -7, 4], [-31, -166, -7, -156], [7, -82, 27, -74], [-53, 153, -7, 163], [-53, 230, -7, 246]];

// Shop doors, from the patterns in west.js [u0, length, bay, kinds] and east.js [pier, pattern].
const WEST = {
  ts3: [[2.6, 53.4, 5.6, 'wwdww']], paramount: [[0, 23, 5.7, 'wdww'], [23, 16, 16, 'd'], [39, 23, 5.7, 'wwdw']], astor: [[0, 62, 6.2, 'wdwwdwwdww']],
  marriott: [[0, 63.73, 6.4, 'wwdwwddwwd']], ms1585: [[0, 63.91, 6.2, 'wwdwwddwwd']],
};
const EAST = {
  ts4: [1.1, '|gvd|vgv|l|vgv|dvv|'], b1500: [1.3, '|vvd|vgv|l|gvg|dVv|'], bowtie: [1.7, '|vvv|vglgv|vvv|'], b1540: [1.4, '|dvv|vgv|l|vVv|gd|'],
  miller: [1.1, '|vdv|vv|'], palace: [1.2, '|vvv|lll|dvv|'], e47: [1.25, '|vdv|vvv|l|vv|gdv|'],
};
function doors(id, w, len) {
  const out = [];
  if (w === 1) for (const [u0, l, bay, kinds] of WEST[id] || []) {
    const n = Math.max(1, Math.round(l / bay)), bw = l / n, half = n === 1 ? l / 2 : 1.5;
    for (let i = 0; i < n; i++) if (kinds[i % kinds.length] === 'd') out.push([u0 + (i + .5) * bw - half, u0 + (i + .5) * bw + half]);
  }
  if (w === 3 && EAST[id]) {
    const [pw, pat] = EAST[id], FIX = { '|': pw, d: 2.5, l: 4.8, s: 3.2 }, FLEX = { v: 1, V: 1.6, g: 1, w: .7 }; let fix = 0, flex = 0, prev = '|', x = 0;
    const each = (fn) => { prev = '|'; for (const k of pat) { fn(k, k !== '|' && prev !== '|' ? .22 : 0); prev = k; } };
    each((k, post) => { fix += post + (FIX[k] || 0); flex += FLEX[k] || 0; }); const unit = (len - fix) / flex;
    each((k, post) => { x += post; const wide = FIX[k] || FLEX[k] * unit; if (k === 'd' || k === 'l') out.push([x, x + wide]); x += wide; });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ sacks
const FILM = mix(PAL.white, PAL.glassBlue, .42), DUSTY = mix(PAL.ink, PAL.granite, .22), EARS = mix(PAL.ink, PAL.slate, .3);
const SHOW = [PAL.camel, PAL.red, PAL.bottle, PAL.paint, PAL.denim, PAL.cab, PAL.paint, PAL.copper].map((h) => mix(FILM, h, .58)); // what shows through clear plastic
// Radius, height and depth of pleat: slumped belly, gathered shoulders, neck, knot, neck, two loose ears.
const SACK = [[.62, 0, 0], [.95, .07, 0], [1.06, .26, 0], [1.02, .50, .02], [.84, .76, .05], [.55, .97, .10], [.27, 1.10, .14], [.10, 1.17, 0], [.16, 1.22, 0], [.09, 1.27, 0], [.34, 1.44, .08], [.26, 1.49, .08]];
function bag(b, r, seed, clear = false, n = 12) {
  const q = rng(seed), ph = q() * 6, lx = (q() - .5) * .3 * r, lz = (q() - .5) * .2 * r, N = SACK.length, inside = SACK.map(() => Array.from({ length: n }, () => q()));
  b.paint(clear ? FILM : PAL.ink, { gloss: clear ? .5 : .36, k: clear ? .95 : 1.15 });
  b.loft(SACK.map(([w, y, pleat], i) => {
    const ears = i > N - 3, cx = lx * y, cz = lz * y;
    return ring({ x: cx, y: y * r, z: cz, rx: w * r, rz: w * r * (ears ? .4 : .94), n, dy: ears ? (px) => Math.abs(px) * .5 : null }).map(([x, h, z], j) => {
      const a = j / n * TAU, k = 1 + (j % 2 ? pleat : -pleat) + (i < 5 ? .05 * Math.sin(2 * a + ph) + .035 * Math.sin(3 * a - ph) : 0); return [cx + (x - cx) * k, h, cz + (z - cz) * k];
    });
  }), { capStart: false, colorAt: (i, j) => (clear ? (i < 7 && inside[i][j] > .5 ? SHOW[Math.floor(inside[i][j] * 97) % SHOW.length] : null) : i < 2 ? DUSTY : i > N - 3 ? EARS : null) });
}
/** Flattened cartons stood on edge, tied both ways with string. */
function cartons(b, w, h, n, seed) {
  const q = rng(seed), D = n * .05 + .014;
  for (let i = 0; i < n; i++) { b.paint(i % 2 ? PAL.camel : PAL.sand, { k: 1.08 - q() * .24 }); b.box({ w: w - q() * .08, h: h - q() * .07, d: .044, x: (q() - .5) * .03, z: (i - (n - 1) / 2) * .05, ch: .007 }); }
  b.paint(PAL.cream); b.box({ w: .024, h: h + .006, d: D, x: -w * .18 }); b.box({ w: w + .012, h: .024, d: D, y: h * .56 }); b.ball({ r: .027, x: -w * .18, y: h * .56 + .012, z: D / 2 + .006, seg: 7, rows: 4 });
}

// ------------------------------------------------------------------------------------------------ loose bits
const cup = (b) => { b.paint(PAL.white); b.lathe([[.034, 0], [.049, .125]], 10); b.paint(PAL.rust); b.lathe([[.042, .035], [.0475, .085]], 10); b.paint(PAL.bone, { gloss: .2 }); b.lathe([[.053, .122], [.053, .137], [.043, .148]], 10); };
const bottle = (b, hex = PAL.bottle) => { b.paint(hex, { gloss: .7, k: 1.1 }); b.lathe([[.036, 0], [.038, .015], [.038, .14], [.015, .195], [.014, .24], [.018, .245], [.018, .262]], 9); };
const paperBag = (b, seed) => {
  const q = rng(seed); b.paint(mix(PAL.camel, PAL.sand, .3), { k: 1.12 });
  b.loft([[.095, .058, 0], [.10, .064, .025], [.094, .058, .13], [.102, .04, .21], [.088, .012, .27]].map(([x, z, y]) => ring({ y, rx: x, rz: z, n: 12, pow: 5 }).map((p) => [p[0] + (q() - .5) * .016, p[1] + (y > .2 ? (q() - .5) * .03 : 0), p[2] + (q() - .5) * .014])));
};
const flat = (b, x, z, ry, fn, y = .05) => b.at({ x, y, z, ry, rz: H }, fn); // lying on its side

// ------------------------------------------------------------------------------------------------ containers
/** Rubbish filling a container to height y, heaped h higher in the middle. */
function mound(b, rx, front, back, y, h, seed, pow = 2) {
  const q = rng(seed), C = [null, null, PAL.slate, null, PAL.bone, null, PAL.camel, null, PAL.denim];
  b.paint(PAL.ink, { gloss: .25 });
  b.loft([[1, 0], [.72, .6], [.38, .92], [.08, 1]].map(([s, t]) => ring({ y: y + t * h, rx: rx * s, rz: s, front, back, n: 12, pow }).map((p) => [p[0], p[1] + (s < 1 && s > .1 ? (q() - .5) * h * .4 : 0), p[2]])), { capStart: false, colorAt: (i, j) => (i === 0 ? null : C[(i * 7 + j * 5 + seed) % 9]) });
}

// Front-loading steel dumpster, 2.1 wide, 1.35 deep. Its top slopes from the hinge down to a front rim at .95.
const LIP = .66, topY = (z) => .95 + (.62 - z) * .22, SLANT = Math.atan(.22);
function dumpster(b, hex, seed) {
  const F = .62, side = [[-F, .19], [.50, .19], [F, .33], [F, .91], [-F, topY(-F) - .04]], sill = mix(hex, PAL.rust, .4), edge = mix(hex, PAL.steel, .16);
  const caster = (x, z) => { b.paint(PAL.slate, { gloss: .2 }); b.box({ w: .13, h: .05, d: .15, x, y: .14, z }); b.box({ w: .10, h: .09, d: .045, x, y: .06, z }); b.paint(PAL.soot); b.at({ x, y: .075, z, rz: H }, () => b.cyl({ r: .075, h: .055, y: -.0275, seg: 10, ch: .012 })); };
  for (const x of [-.70, .70]) for (const z of [-.46, .40]) caster(x, z);
  b.paint(hex, { gloss: .22 }); b.box({ w: 1.80, h: .60, d: .04, y: .33, z: .60 });
  b.paint(hex, { gloss: .22, k: .82 }); b.box({ w: 1.80, h: topY(-F) - .23, d: .04, y: .19, z: -.60 });
  for (const s of [-1, 1]) { b.paint(hex, { gloss: .22, k: .92 }); b.at({ x: s * .88, ry: -H }, () => b.extrude(side, .04)); }
  b.paint(sill, { k: .72 }); b.quad([-.90, .33, F], [.90, .33, F], [.90, .19, .50], [-.90, .19, .50], [0, -1, 1]); b.quad([-.90, .19, -F], [.90, .19, -F], [.90, .19, .50], [-.90, .19, .50], [0, -1, 0]);
  b.paint(sill, { k: .85 }); for (const s of [-1, 1]) b.box({ w: .09, h: .06, d: 1.06, x: s * .70, y: .155, z: -.03, ch: .012 }); // skids over the wheels
  // Heavy rim: level at the front, falling along the sides.
  b.paint(edge, { gloss: .28 }); b.box({ w: 1.90, h: .09, d: .08, y: .86, z: F, ch: .016 }); b.box({ w: 1.90, h: .09, d: .07, y: topY(-F) - .085, z: -F, ch: .016 });
  for (const s of [-1, 1]) b.at({ x: s * .905, ry: -H }, () => b.extrude([[-F, topY(-F) - .085], [.60, topY(.60) - .085], [.60, topY(.60)], [-F, topY(-F)]], .085));
  // Pressed ribs, one plate renewed, a bright block at each lower corner.
  b.paint(hex, { gloss: .22, k: 1.08 }); for (const x of [-.74, -.37, 0, .37, .74]) b.box({ w: .075, h: .53, d: .04, x, y: .34, z: .63, ch: .012 });
  for (const s of [-1, 1]) for (const z of [-.40, .34]) b.box({ w: .045, h: .72, d: .075, x: s * .92, y: .23, z, ch: .012 });
  b.paint(mix(hex, PAL.steel, .22), { gloss: .15 }); b.box({ w: .27, h: .40, d: .024, x: -.185, y: .38, z: .628, ch: .006 });
  b.paint(PAL.cab, { k: .9 }); for (const s of [-1, 1]) b.box({ w: .08, h: .13, d: .022, x: s * .835, y: .36, z: .63, ch: .006 });
  // Fork pockets.
  for (const s of [-1, 1]) { b.paint(edge, { gloss: .22, k: .95 }); b.box({ w: .14, h: .19, d: 1.0, x: s * .975, y: .50, ch: .016 }); b.paint(PAL.ink, { k: .6 }); b.at({ x: s * .975 }, () => b.rect(-.045, .535, .045, .655, .512)); }
  // Plastic lids on one rod. The left one is shut, the right one stands open on a length of batten.
  const hinge = topY(-.66), lid = () => {
    b.paint(PAL.soot, { gloss: .2, k: 1.15 }); b.box({ w: .90, h: .034, d: 1.40, z: .70, ch: .012 }); b.box({ w: .90, h: .075, d: .03, y: -.055, z: 1.39, ch: .008 });
    b.paint(PAL.soot, { gloss: .2, k: 1.45 }); for (const x of [-.21, .21]) b.box({ w: .32, h: .026, d: 1.12, x, y: .03, z: .69, ch: .012 });
  };
  b.paint(PAL.slate, { gloss: .3 }); b.tube([[-.92, hinge + .015, -.68], [.92, hinge + .015, -.68]], .022, 7);
  b.at({ x: -.458, y: hinge + .008, z: -.66, rx: SLANT }, lid); b.at({ x: .458, y: hinge + .008, z: -.66, rx: -.62 }, lid);
  b.paint(PAL.sand, { k: .95 }); b.tube([[.875, topY(.25) - .02, .25], [.862, hinge + 1.14 * Math.sin(.62), .28]], .021, 6);
  // Full of sacks at the back; level and dark by the front rim, where someone may be hiding.
  b.paint(PAL.ink, { k: .7 }); b.quad([-.87, .80, .585], [.87, .80, .585], [.87, .80, -.585], [-.87, .80, -.585], [0, 1, 0]);
  b.at({ x: .56, y: .66, z: -.27 }, () => bag(b, .31, seed, false, 12)); b.at({ x: .10, y: .68, z: -.24, ry: 2 }, () => bag(b, .27, seed + 1, true, 10));
  b.at({ x: .74, y: .74, z: -.02, ry: .5, rx: -.35 }, () => paperBag(b, seed + 2)); b.at({ x: .06, y: .72, z: .10, ry: -.3, rx: -.5 }, () => { b.paint(PAL.camel, { k: .95 }); b.box({ w: .26, h: .30, d: .03, ch: .006 }); });
}

/** Two-wheeled plastic bin, .6 wide, rim .95. Drawn round the place where a raccoon hides: front lip .24, back .34. */
function wheelie(b, hex, open, seed) {
  const R = (rx, front, back, y) => ring({ y, rx, rz: 1, front, back, n: 20, pow: 5 });
  b.paint(hex, { gloss: .24 }); b.loft([R(.215, .165, .235, .055), R(.240, .186, .262, .085), R(.262, .205, .292, .56), R(.275, .216, .308, .87)], { capEnd: false, colorAt: (i) => (i < 2 ? mix(hex, PAL.granite, .28) : null) });
  b.paint(hex, { gloss: .24, k: 1.14 }); b.loft([R(.268, .210, .300, .862), R(.300, .240, .340, .866), R(.300, .240, .340, .938), R(.294, .234, .334, .95), R(.264, .206, .302, .95), R(.256, .198, .294, .77)], { capStart: false, capEnd: false });
  b.at({ y: .30, z: .197, rx: .035 }, () => b.box({ w: .30, h: .36, d: .022, ch: .009 }));
  b.paint(PAL.slate, { gloss: .3 }); b.tube([[-.30, .13, -.25], [.30, .13, -.25]], .014, 6);
  for (const s of [-1, 1]) b.at({ x: s * .292, y: .13, z: -.25, rz: H }, () => { b.paint(PAL.soot); b.cyl({ r: .13, h: .055, y: -.0275, seg: 14, ch: .014 }); b.paint(PAL.steel, { k: .8 }); b.cyl({ r: .06, h: .066, y: -.033, seg: 10 }); });
  b.paint(hex, { gloss: .2, k: .8 }); b.tube([[-.20, .90, -.32], [-.20, .925, -.405], [.20, .925, -.405], [.20, .90, -.32]], .017, 7);
  mound(b, .257, .199, .295, open ? .76 : .84, .06, seed, 5);
  b.paint(hex, { gloss: .26, k: .92 }); const lid = () => { b.box({ w: .63, h: .045, d: .66, z: .325, ch: .016 }); b.box({ w: .50, h: .035, d: .50, y: .038, z: .33, ch: .016 }); b.box({ w: .26, h: .04, d: .05, y: -.01, z: .66, ch: .014 }); };
  b.at(open ? { y: .945, z: -.485, rx: H + .05 } // swung right over, hanging behind the handle
 : { y: .957, z: -.36, rx: -.035 }, lid);
}

/** Corner basket: crossed wires, three bands, a dark liner turned down over the rim. full = nobody has emptied it. */
function basket(b, hex, full, seed) {
  const rx = .265, fz = .222, bz = .265, G = (s, y, e = 0) => ring({ y, rx: rx * s + e, rz: 1, front: fz * s + e, back: bz * s + e, n: 16 }), at = (y) => .74 + .26 * (y / .93);
  b.paint(PAL.ink, { gloss: .22, k: .9 }); b.loft([G(at(.05) * .93, .05), G(at(.48) * .94, .48), G(at(.86) * .945, .86)], { capEnd: false });
  b.paint(hex, { gloss: .35 });
  for (const dir of [-1, 1]) for (let i = 0; i < 11; i++) {
    b.tube([0, 1, 2, 3, 4].map((k) => { const t = k / 4, y = .06 + t * .82, a = (i + (dir > 0 ? .5 : 0)) / 11 * TAU + dir * t * .95, s = at(y), c = Math.sin(a); return [Math.cos(a) * rx * s, y, c * (c > 0 ? fz : bz) * s]; }), .0075, 3, { capStart: false, capEnd: false });
  }
  const band = (y0, y1, e) => { const s = at((y0 + y1) / 2); b.loft([[0, y0], [e, y0], [e, y1], [0, y1], [0, y0]].map(([o, y]) => G(s, y, o)), { capStart: false, capEnd: false }); };
  band(.02, .085, .016); band(.44, .475, .013); b.paint(hex, { gloss: .3, k: .8 }); band(.80, .835, .013);
  // Liner folded over the rim, a little ragged along its hem.
  b.paint(PAL.ink, { gloss: .36, k: 1.25 }); const hem = (s, y, w) => G(s, y).map((p, j) => { const a = j / 16 * TAU; return [p[0] * (1 + w * Math.cos(5 * a + seed)), p[1] + w * .7 * Math.sin(3 * a + seed), p[2] * (1 + w * Math.cos(5 * a + seed))]; });
  b.loft([hem(.89, .76, 0), hem(.92, .925, 0), hem(.985, .95, 0), hem(1.07, .94, 0), hem(1.09, .88, .012), hem(1.10, .82, .03), hem(1.03, .825, .02)], { capStart: false, capEnd: false });
  if (full) {
    mound(b, rx * .93, fz * .93, bz * .93, .90, .13, seed);
    b.at({ x: -.10, y: .95, z: -.06, ry: .6, rx: -.3 }, () => paperBag(b, seed)); b.at({ x: .11, y: .97, z: -.02, rz: -.5, rx: .2 }, () => cup(b)); b.at({ x: .02, y: .95, z: -.15, rz: .45 }, () => bottle(b));
  } else mound(b, rx * .9, fz * .9, bz * .9, .76, .06, seed);
}

/** Domed lid with a handle, for the small cans. */
const canLid = (b, r) => { b.lathe([[r - .008, 0], [r, .008], [r, .036], [r - .035, .052], [r * .42, .080], [.03, .086]], 16); b.tube([[-.055, .072, 0], [-.05, .118, 0], [.05, .118, 0], [.055, .072, 0]], .011, 5); };
/** Small smooth can, its lid not quite straight. */
function smallCan(b, hex) {
  b.paint(hex, { gloss: .3 }); b.loft([[.162, 0], [.170, .02], [.188, .52], [.191, .59], [.203, .60], [.203, .645], [.185, .65]].map(([r, y]) => ring({ y, rx: r, n: 18 })), { capStart: false, colorAt: (i) => (i < 2 ? mix(hex, PAL.umber, .35) : null) });
  b.paint(hex, { gloss: .3, k: .85 }); for (const y of [.17, .37]) { const r = .166 + y * .042; b.loft([[r - .004, y], [r + .009, y + .008], [r + .009, y + .042], [r - .004, y + .05]].map(([q, v]) => ring({ y: v, rx: q, n: 18 })), { capStart: false, capEnd: false }); }
  b.paint(PAL.steel, { gloss: .4 }); for (const s of [-1, 1]) b.tube([[s * .188, .50, -.05], [s * .232, .46, -.045], [s * .232, .46, .045], [s * .188, .50, .05]], .010, 5);
  b.paint(hex, { gloss: .32, k: 1.12 }); b.at({ x: .012, y: .645, rz: -.07, ry: .4 }, () => canLid(b, .215));
}
/** Fluted steel can with a dent at angle at. Open; rim .66. */
const FLUTED = [[.188, 0, 0], [.196, .02, 0], [.198, .07, 0], [.203, .10, 1], [.208, .24, 1], [.213, .38, 1], [.217, .51, 1], [.222, .54, 0], [.222, .61, 0], [.234, .625, 0], [.234, .65, 0], [.223, .66, 0], [.209, .652, 0], [.202, .46, 0]];
function steelCan(b, dent, seed) {
  const dull = mix(PAL.steel, PAL.umber, .42), dark = mix(PAL.steel, PAL.ink, .6);
  b.paint(PAL.steel, { gloss: .4, k: .95 });
  b.loft(FLUTED.map(([r, y, f]) => ring({ y, rx: r, n: 20 }).map(([x, h, z], j) => { const a = j / 20 * TAU - dent, d = Math.atan2(Math.sin(a), Math.cos(a)), k = 1 + f * (j % 2 ? .026 : -.026) - .24 * Math.exp(-(((y - .34) / .13) ** 2) - (d / .55) ** 2); return [x * k, h, z * k]; })), { capEnd: false, colorAt: (i) => (i < 3 ? dull : i > 11 ? dark : null) });
  mound(b, .203, .203, .203, .47, .05, seed);
  b.paint(PAL.steel, { gloss: .4, k: .75 }); for (const s of [-1, 1]) b.tube([[s * .215, .56, -.055], [s * .262, .52, -.05], [s * .262, .52, .05], [s * .215, .56, .055]], .010, 5);
}

// ------------------------------------------------------------------------------------------------ what stands on a site
const PLASTIC = [mix(PAL.slate, PAL.soot, .45), mix(PAL.navy, PAL.slate, .3), mix(PAL.bottle, PAL.soot, .25), mix(PAL.umber, PAL.soot, .3)];
const STEELS = [mix(PAL.bottle, PAL.slate, .25), mix(PAL.denim, PAL.navy, .35), mix(PAL.oxblood, PAL.rust, .35), mix(PAL.slate, PAL.steel, .2)];
const TINS = [mix(PAL.oxblood, PAL.rust, .3), mix(PAL.denim, PAL.slate, .3), mix(PAL.bottle, PAL.copper, .35)];
const HEAP = [[-1.02, -.08, 0, .35, 0], [-.35, -.16, 0, .40, 0], [.36, -.12, 0, .38, 1], [1.0, -.06, 0, .33, 0], [-.68, .27, 0, .28, 1], [.02, .27, 0, .31, 0], [.68, .28, 0, .27, 0], [-.30, -.02, .40, .31, 0], [.44, -.02, .39, .28, 1]];
/**
 * off: distance of the origin from a wall behind. foot: circles [x, z, r] that must be clear. solid: colliders, [x, z, r] or [x, z, w, d].
 * wl, wr, f, back: how far it reaches left, right, forward, back. climb: [x, z of the lip]. rummage: [x, z of the rim line]. dig: [x, z of the bag's skin].
 */
const KINDS = {
  dumpster: (o) => { const m = o.flip ? -1 : 1; return {
    big: true, rim: .95, off: 1.0, foot: [[-.55, 0, .71], [.55, 0, .71]], /* not .7: strays.js takes that radius for a planter to linger at */ solid: [[0, 0, 2.12, 1.38]], wl: 1.06, wr: 1.06, f: .66, back: .72, climb: [m * .45, LIP], rummage: [[m * .25, .62], [m * .66, .62]], dig: [],
    draw: (b, n) => b.at({ sx: m, sy: 1, sz: 1 }, () => dumpster(b, STEELS[n % 4], 300 + n * 11)) }; },
  bin: (o) => ({
    big: true, rim: .95, off: .80, foot: [[0, -.08, .36], o.pair ? [.74, -.08, .36] : [.66, -.02, .29]], solid: [[0, -.09, .64, .70], o.pair ? [.74, -.09, .64, .70] : [.66, -.02, .27]], wl: .33, wr: o.pair ? 1.06 : .94, f: .26, back: .46,
    climb: [0, .24], rummage: [[0, .22]], dig: o.pair ? [] : [[.66, .24]],
    draw(b, n) { wheelie(b, PLASTIC[n % 4], true, n); if (o.pair) b.at({ x: .74, ry: -.06 }, () => wheelie(b, PLASTIC[(n + 1) % 4], false, n + 1)); else { b.at({ x: .66, z: -.02, ry: n }, () => bag(b, .28, 500 + n, n % 3 === 1, 12)); flat(b, .36, .16, .5, () => cup(b)); } } }),
  basket: (o) => ({
    big: false, rim: .95, off: .6, foot: [[0, 0, .3]], solid: [[0, 0, .29]], wl: .29, wr: .29, f: .25, back: .29, climb: o.full ? null : [0, .24], rummage: [[0, .22]], dig: [],
    draw(b, n) { basket(b, n % 2 ? mix(PAL.bottle, PAL.steel, .3) : mix(PAL.steel, PAL.slate, .4), o.full, n); if (o.full) { flat(b, .37, .10, 1.1, () => cup(b)); flat(b, -.38, .02, -.4, () => bottle(b, PAL.copper), .04); } } }),
  can: () => ({
    big: false, rim: .66, off: .5, foot: [[-.28, 0, .24], [.28, 0, .25], [.58, 0, .16]], solid: [[-.28, 0, .22], [.28, 0, .24], [.60, 0, .1]], wl: .51, wr: .70, f: .24, back: .26, climb: null, rummage: [[.28, .222]], dig: [],
    draw(b, n) { b.at({ x: -.28 }, () => smallCan(b, TINS[n % 3])); b.at({ x: .28, ry: .2 }, () => steelCan(b, .9 + (n % 3) * .5, n)); b.paint(PAL.steel, { gloss: .4, k: 1.02 }); b.at({ x: .565, y: .232, z: .03, ry: -.05, rz: .25 - H }, () => canLid(b, .237)); } }),
  tipped: () => ({
    big: false, rim: 0, off: .52, foot: [[-.45, 0, .27], [0, 0, .27], [.36, .02, .29], [.68, 0, .2], [-.24, .38, .25]], solid: [[-.30, 0, .70, .48], [.32, .03, .25]], wl: .68, wr: .86, f: .5, back: .28, climb: null, rummage: [], dig: [[.32, .27]],
    draw(b, n) {
      b.at({ x: -.62, y: .196, rz: .068 - H }, () => steelCan(b, .5, n)); b.at({ x: .32, z: .03, ry: 1.2, rx: .08 }, () => bag(b, .255, 700 + n));
      b.paint(PAL.steel, { gloss: .4, k: 1.02 }); b.at({ x: -.24, y: .004, z: .39 }, () => canLid(b, .237));
      flat(b, .66, .24, .5, () => cup(b)); flat(b, .56, -.17, -.7, () => bottle(b), .04); flat(b, .80, .04, 1.3, () => bottle(b, PAL.rust), .04);
      b.at({ x: .84, y: .062, z: -.14, ry: .6, rx: H }, () => paperBag(b, 30 + n)); b.paint(PAL.sand, { k: 1.05 }); b.at({ x: .10, y: .024, z: .34, ry: .35 }, () => b.box({ w: .20, h: .022, d: .26, ch: .005 }));
    } }),
  heap: () => ({
    big: true, rim: 0, off: .8, foot: [[-.92, 0, .55], [0, 0, .58], [.92, 0, .55], [1.45, .05, .3]], solid: [[.09, 0, 3.0, 1.14]], wl: 1.42, wr: 1.62, f: .58, back: .58, climb: null, rummage: [], dig: [[.02, .555], [.68, .53]],
    draw(b, n) {
      HEAP.forEach(([x, z, y, r, c], i) => b.at({ x, y, z, ry: i * 1.3 + n, rz: ((i * 5) % 7 - 3) * .03, rx: ((i * 3) % 5 - 2) * .03 }, () => bag(b, r, 900 + n * 13 + i, !!c, r > .3 ? 12 : 10)));
      b.at({ x: 1.47, z: .04, ry: H, rx: -.17 }, () => cartons(b, .74, .56, 5, n)); flat(b, 1.18, .42, .4, () => cup(b));
    } }),
  bags: () => ({
    big: false, rim: 0, off: .7, foot: [[-.42, 0, .42], [.30, 0, .44], [.84, .03, .28]], solid: [[.12, 0, 1.76, .92]], wl: .78, wr: 1.02, f: .5, back: .48, climb: null, rummage: [], dig: [[-.06, .49]],
    draw(b, n) {
      [[-.43, -.06, .32, 1], [.29, -.10, .33, 0], [-.06, .27, .215, 0]].forEach(([x, z, r, c], i) => b.at({ x, z, ry: i * 1.7 + n, rz: (i - 1) * .05 }, () => bag(b, r, 1100 + n * 7 + i, !!c, 12)));
      b.at({ x: .82, z: .02, ry: H - .12, rx: -.2 }, () => cartons(b, .60, .48, 4, n)); b.at({ x: .36, z: .36, ry: .5 }, () => paperBag(b, n));
    } }),
};

// Candidates in order of preference. kerb: side of 7th Avenue and z. road: street, side (-1 north, 1 south), x: in the empty parking lane, tight to the kerb.
// wall: building, wall, metres along it. spot: x, z, yaw, and the direction it may be nudged in.
const SITES = [
  { k: 'dumpster', road: [46, -1, -50] }, { k: 'dumpster', road: [44, 1, -55], flip: 1 }, { k: 'dumpster', road: [43, -1, 57] }, { k: 'dumpster', road: [47, -1, 44], flip: 1 }, { k: 'dumpster', wall: ['ts2', 3, 30] },
  { k: 'bin', wall: ['ts3', 1, 19], pair: 1 }, { k: 'bin', wall: ['astor', 1, 31.3] }, { k: 'bin', wall: ['marriott', 1, 26.5] }, { k: 'bin', wall: ['b1540', 3, 56.2] }, { k: 'bin', wall: ['bowtie', 3, 18.1] }, { k: 'bin', wall: ['b1500', 3, 20], pair: 1 }, { k: 'bin', wall: ['e47', 3, 10.9] },
  { k: 'basket', kerb: [-1, -68.9] }, { k: 'basket', kerb: [-1, 91.6], full: 1 }, { k: 'basket', kerb: [1, -148.4] }, { k: 'basket', kerb: [1, 11.6] }, { k: 'basket', kerb: [1, 171.4], full: 1 }, { k: 'basket', spot: [-22, 230.3, PI, 1, 0] }, { k: 'basket', spot: [-16.2, -93.2, -H, 0, 1] },
  { k: 'can', wall: ['palace', 3, 36] }, { k: 'can', wall: ['astor', 1, 50] }, { k: 'can', wall: ['e47', 3, 50] }, { k: 'can', wall: ['paramount', 1, 57.8] },
  { k: 'tipped', wall: ['onets', 3, 40] }, { k: 'tipped', wall: ['miller', 3, 15] }, { k: 'tipped', wall: ['ts2', 3, 13] },
  { k: 'heap', kerb: [1, -209.6] }, { k: 'heap', kerb: [-1, 137] }, { k: 'heap', wall: ['ts2', 3, 46] }, { k: 'heap', wall: ['onets', 3, 21] },
  { k: 'bags', kerb: [1, -190.2] }, { k: 'bags', kerb: [-1, -100.5] },
  // In reserve, for when others fail.
  { k: 'dumpster', road: [45, -1, -51] }, { k: 'bin', wall: ['ms1585', 1, 27], pair: 1 }, { k: 'basket', spot: [20.5, 146.8, PI, 1, 0] }, { k: 'can', wall: ['marriott', 1, 52] }, { k: 'bin', wall: ['ts4', 3, 31] }, { k: 'dumpster', road: [44, -1, 46] }, { k: 'heap', kerb: [-1, -47] }, { k: 'bin', wall: ['paramount', 1, 13] }, { k: 'bags', kerb: [1, 61.6] },
];
const NUDGE = [0, .5, -.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1, -3.1];

export function build(ctx) {
  TRASH.length = 0;
  // ---------------------------------------------------------------- where things may stand
  const wallOf = (id, w) => { const P = BUILDINGS[id].poly, a = P[w], c = P[(w + 1) % P.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), dx = (c[0] - a[0]) / l, dz = (c[1] - a[1]) / l; return { a, l, dx, dz, ry: Math.atan2(-dz, dx) }; };
  const atWall = (W, u, off) => [W.a[0] + W.dx * u - W.dz * off, W.a[1] + W.dz * u + W.dx * off, W.ry];
  const taken = [...FURNITURE, ...STANDERS.map(([x, z, r]) => ({ x, z, r })), ...HATCHES.map(([id, w, u]) => { const [x, z] = atWall(wallOf(id, w), u, .8); return { x, z, r: .95 }; }), ...GRATES.flatMap(([x, z]) => [-1, 0, 1].map((k) => ({ x, z: z + k, r: .85 })))];
  const keep = [[TKTS.x0 - 1.5, TKTS.zBack - 1.5, TKTS.x1 + 1.5, TKTS.zFront + 1.5], [RECRUIT.x0 - .8, RECRUIT.z0 - .8, RECRUIT.x1 + .8, RECRUIT.z1 + .8], ...SUBWAYS.map((s) => [s.x - 1.1, s.z0 - 1.5, s.x + 1.1, s.z1 + 1.5])];
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const p = { x: 0, z: 0 };
  /** Nothing solid within r (at most 1) of the point. */
  const clear = (x, z, r) => { p.x = x; p.z = z; ctx.collide.resolve(p, r); return Math.abs(p.x - x) + Math.abs(p.z - z) < 1e-4; };
  const apart = (x, z, r) => !taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r) && clear(x, z, r);
  /** On the flagstones: same rules as props.js, and not hanging over a kerb. */
  function onPavement(x, z, r) {
    if (isRoad(x, z) || isRoad(x + r, z) || isRoad(x - r, z) || isRoad(x, z + r) || isRoad(x, z - r)) return false;
    for (const [, line, half] of LANES) for (let i = 0; i < line.length - 1; i++) if (segDist(x, z, line[i], line[i + 1]) < half + r - .06) return false;
    for (const s of STREETS) {
      for (const cz of crossZ(s)) if (Math.abs(z - cz) < 1.5 + r - .06) return false;
      if (Math.abs(z - s.z) < s.half && footCrossings(s).some((c) => Math.abs(x - c) < CROSS_HALF + r + .15)) return false;
    }
    for (const k of keep) if (x + r > k[0] && x - r < k[2] && z + r > k[1] && z - r < k[3]) return false;
    return apart(x, z, r); // buildings are colliders too
  }
  /** In the parking lane of a side street, off the crossings and the couriers' way. */
  function onRoad(x, z, r) {
    const s = STREETS.find((q) => Math.abs(z - q.z) < q.road); if (!s || Math.abs(x) < 16) return false;
    if (footCrossings(s).some((c) => Math.abs(x - c) < CROSS_HALF + r + .5)) return false;
    for (const k of RIDES) if (x + r > k[0] && x - r < k[2] && z + r > k[1] && z - r < k[3]) return false;
    return apart(x, z, r);
  }
  const world = (S, lx, lz) => { const c = Math.cos(S.yaw), s = Math.sin(S.yaw); return [S.x + lx * c + lz * s, S.z - lx * s + lz * c]; };

  function place(c, K) {
    const W = c.wall && wallOf(c.wall[0], c.wall[1]), D = W && doors(c.wall[0], c.wall[1], W.l);
    for (const d of NUDGE) {
      let x, z, yaw;
      if (W) {
        const u = c.wall[2] + d; if (u - K.wl < .5 || u + K.wr > W.l - .5 || D.some(([a, b]) => u + K.wr + .2 > a && u - K.wl - .2 < b)) continue;
        [x, z, yaw] = atWall(W, u, K.off);
      } else if (c.kerb) { x = c.kerb[0] < 0 ? -7.6 : 6.6; z = c.kerb[1] + d; yaw = c.kerb[0] * H; }
      else if (c.road) { const s = STREETS.find((q) => q.n === c.road[0]); x = c.road[2] + d; z = s.z + c.road[1] * (s.road - .75); yaw = c.road[1] < 0 ? 0 : PI; }
      else { x = c.spot[0] + d * c.spot[3]; z = c.spot[1] + d * c.spot[4]; yaw = c.spot[2]; }
      const S = { x, z, yaw }, test = c.road ? onRoad : onPavement;
      if (K.foot.every(([lx, lz, r]) => test(...world(S, lx, lz), r))) return S;
    }
    return null;
  }

  // ---------------------------------------------------------------- one Builder per ~80 m, like the rest of the street
  const groups = new Map(), found = []; let tris = 0;
  const area = (x, z) => { const k = `${Math.max(0, Math.min(6, Math.floor((z + 280) / 80)))}${x < -34 ? 'w' : x > 34 ? 'e' : 'c'}`; let b = groups.get(k); if (!b) groups.set(k, b = new Builder()); return b; };
  SITES.forEach((c, n) => {
    if (found.length >= LIMIT || tris > MAX_TRIS) return;
    const K = KINDS[c.k](c), S = place(c, K); if (!S) return;
    const b = area(S.x, S.z), before = b.tris; b.push({ x: S.x, y: groundY(S.x, S.z), z: S.z, ry: S.yaw }); K.draw(b, n); b.pop(); tris += b.tris - before;
    for (const q of K.solid) { const [x, z] = world(S, q[0], q[1]); if (q.length === 3) ctx.collide.circle(x, z, q[2]); else ctx.collide.box(x, z, q[2], q[3], S.yaw); }
    for (const [lx, lz, r] of K.foot) { const [x, z] = world(S, lx, lz), o = { x, z, r }; taken.push(o); FURNITURE.push(o); }
    found.push([c, K, S]);
  });
  for (const [k, b] of groups) ctx.add('trash-' + k, b, { cast: true });

  // ---------------------------------------------------------------- places for the raccoons, tested once everything stands
  const open = (x, z) => x > BOUNDS.xMin + 1 && x < BOUNDS.xMax - 1 && z > BOUNDS.zMin + 1 && z < BOUNDS.zMax - 1 && !(x > AVE.x0 && x < AVE.x1) && clear(x, z, .2);
  for (const [c, K, S] of found) {
    const base = groundY(S.x, S.z);
    const spot = (lx, lz, turn, y = null) => { const [x, z] = world(S, lx, lz); return { x, y: y ?? groundY(x, z), z, yaw: S.yaw + turn }; };
    const ground = (list) => list.map(([x, z, t]) => spot(x, z, t)).filter((s) => open(s.x, s.z));
    const { wl, wr, f, back } = K, L = -(wl + .40), R = wr + .40;
    const spots = { peek: [], climbIn: [], climbOutEnd: [], rummage: [], digBag: [], stand: [], eat: [], sit: [], sleep: [], routes: [] };
    if (K.climb) { // origin .24 behind the lip; climbOut lands, and climbIn starts, .75 further out
      const [x, lip] = K.climb, end = ground([[x, lip + .51, 0]]);
      if (end.length) { spots.peek.push(spot(x, lip - .24, 0, base)); spots.climbOutEnd.push(end[0]); spots.climbIn.push({ ...end[0], yaw: S.yaw + PI }); }
    }
    for (const [x, line] of K.rummage) if (ground([[x, line + .45, 0]]).length) spots.rummage.push(spot(x, line + .10, PI, base + K.rim - .85));
    spots.digBag = K.dig.map(([x, skin]) => spot(x, skin + .27, PI)).filter((s) => open(s.x + Math.sin(S.yaw) * .1, s.z + Math.cos(S.yaw) * .1));
    spots.stand = ground([[L, f * .4, .35], [R, f * .4, -.35], [.25, f + .85, PI - .2], [-.5, f + .95, .3]]);
    spots.eat = ground([[L - .08, .05, .5], [R + .08, .05, -.5], [-.2, f + .6, 0]]);
    spots.sit = ground([[L - .03, 0, .15], [R + .03, 0, -.15], [.15, f + .48, .1]]);
    spots.sleep = ground([[L - .2, .02, .6], [R + .2, .02, -.6]]);
    // Along the wall or kerb from either side, whichever line stays clear longest, and round from behind.
    const way = (pts, least) => {
      const out = [world(S, ...pts[0])]; let long = 0; if (!open(...out[0])) return null;
      for (let i = 1; i < pts.length; i++) {
        const a = world(S, ...pts[i - 1]), e = world(S, ...pts[i]), l = Math.hypot(e[0] - a[0], e[1] - a[1]), n = Math.max(1, Math.ceil(l / .3)); let k = 1;
        while (k <= n && open(a[0] + (e[0] - a[0]) * k / n, a[1] + (e[1] - a[1]) * k / n)) k++;
        const t = (k - 1) / n; if (t > 0) { out.push([a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t]); long += l * t; } if (k <= n) break;
      }
      return long >= least ? { long, pts: out.reverse() } : null;
    };
    for (const [side, s, x] of [['left', -1, L], ['right', 1, R]]) {
      let best = null; for (const v of [0, .6, 1.1, 1.7]) { const w = way([[x, f * .4], [x + s * .55, v], [x + s * 8, v]], 1.5); if (w && (!best || w.long > best.long + .5)) best = w; }
      if (best) spots.routes.push({ side, pts: best.pts });
      const w = way([[x, f * .4], [x, -(back + .32)], [x - s * (wl + wr) * .4, -(back + .32)]], .9 + back); if (w) spots.routes.push({ side: 'behind', pts: w.pts });
    }
    TRASH.push({ x: S.x, z: S.z, yaw: S.yaw, kind: c.k, big: K.big, climb: spots.peek.length > 0, rim: K.rim, r: Math.max(wl, wr, f, back), spots });
  }
}
