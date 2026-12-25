// Everything that closes the views: both ends of the avenues, the far ends of the cross streets, the river, the skyline behind.
// Laid out like a printed poster: flat colour blocks, one crown per tower, each layer paler than the one in front.
import { PAL } from '../style.js';
import { CURB, FAR_Z, STREETS } from '../layout.js';
import { Builder, FONT, mix, rng } from '../kit.js';
import { inset, ledge, clad } from './landmarks.js';

const G = [PAL.glass, PAL.glassDark, PAL.glassBlue], CREAM = mix(PAL.cream, PAL.limestone, .35), OCHRE = mix(PAL.ochre, PAL.sand, .3), GREEN = mix(PAL.bottle, PAL.copper, .45);
// Seven ways a midtown building is dressed. Neighbours never share one.
const STYLE = {
  brick: { wall: PAL.brick, span: mix(PAL.brick, PAL.oxblood, .7), trim: PAL.cream, glass: G, bayW: 4.4, floorH: 4.3, pier: 1.8, spandrel: 1.6, recess: .42, rib: 0, gloss: .6, lit: .12 },
  oxblood: { wall: PAL.oxblood, span: mix(PAL.oxblood, PAL.ink, .4), trim: PAL.sand, glass: G, bayW: 4.4, floorH: 4.3, pier: 1.7, spandrel: 1.5, recess: .42, rib: .2, gloss: .6, lit: .14 },
  tan: { wall: OCHRE, span: mix(PAL.sand, PAL.umber, .6), trim: PAL.cream, glass: G, bayW: 4.3, floorH: 4.2, pier: 1.7, spandrel: 1.5, recess: .42, rib: .24, gloss: .6, lit: .12 },
  stone: { wall: CREAM, span: mix(PAL.rust, PAL.umber, .4), trim: PAL.white, glass: G, bayW: 4.3, floorH: 4.3, pier: 1.6, spandrel: 1.4, recess: .45, rib: .34, gloss: .65, lit: .13 },
  slate: { wall: mix(PAL.slate, PAL.denim, .45), span: mix(PAL.slate, PAL.ink, .5), trim: PAL.bone, glass: [PAL.glassBlue, PAL.glass], bayW: 4.4, floorH: 4.4, pier: 1.1, spandrel: 1.35, recess: .4, rib: .34, gloss: .7, lit: .1 },
  bottle: { wall: GREEN, span: PAL.bottle, trim: PAL.limestone, glass: G, bayW: 4.4, floorH: 4.4, pier: 1.3, spandrel: 1.4, recess: .4, rib: .3, gloss: .6, lit: .14 },
  glass: { wall: PAL.steel, span: PAL.glassTeal, trim: PAL.steel, glass: [PAL.glassTeal, PAL.glassBlue, PAL.glass], bayW: 4.8, floorH: 4.8, pier: .5, spandrel: 1.1, recess: .24, rib: .28, gloss: .85, lit: .08 },
};

const middle = (p) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const shrink = (p, f) => { const [x, z] = middle(p); return p.map((q) => [x + (q[0] - x) * f, z + (q[1] - z) * f]); };
const lift = (p, y) => p.map((q) => [q[0], y, q[1]]);
const rect = (x0, x1, z1, z0) => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]; // south-west, south-east, north-east, north-west
const about = (x, z, w, d) => rect(x - w / 2, x + w / 2, z + d / 2, z - d / 2);

/** The fat wooden tank on stilts. */
function waterTank(b, x, y, z, s = 1) {
  b.at({ x, y, z, s }, () => {
    b.paint(PAL.soot); for (const i of [-1, 1]) for (const j of [-1, 1]) b.box({ w: .34, h: 2.7, d: .34, x: i * 1.35, z: j * 1.35 });
    b.box({ w: 4.4, h: .4, d: 4.4, y: 2.5, ch: .08 });
    b.paint(mix(PAL.sand, PAL.umber, .4)); b.lathe([[2.4, 2.9], [2.25, 6.6]], 12, { flat: true });
    b.paint(PAL.soot); for (const h of [3.5, 5.4]) b.cyl({ r: 2.46, h: .26, y: h, seg: 12 });
    b.paint(PAL.umber); b.lathe([[2.75, 6.5], [2.65, 6.8], [.12, 8.9]], 12, { flat: true });
  });
}

/** Rooftop sign on an open steel frame, facing along ry. x,z = centre, y = roof. */
function roofSign(b, ctx, { x, y, z, ry, word, w = 20 }) {
  const h = w * 170 / 600, foot = 2.4;
  b.at({ x, y, z, ry }, () => {
    b.paint(PAL.soot);
    for (let i = 0; i <= 4; i++) {
      const u = -w / 2 + w * i / 4; b.box({ w: .32, h: foot + h + .3, d: .32, x: u, ch: .05 });
      b.tube([[u, .2, -3.6], [u, foot + h * .7, -.1]], .14, 4);
    }
    for (const v of [foot - .3, foot + h]) b.box({ w: w + .8, h: .34, d: .4, y: v, ch: .06 });
  });
  const a = ctx.wallDecals.art('roof-' + word, 600, 170, (g, pw, ph) => {
    g.fillStyle = '#' + PAL.red.toString(16).padStart(6, '0'); g.font = `800 ${Math.round(ph * 1.08)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(word, pw / 2, ph * .54, pw * .96);
  });
  ctx.wallDecals.place({ x: x + Math.sin(ry) * .32, y: y + foot + h / 2, z: z + Math.cos(ry) * .32, ry }, w, h, a, { glow: .7 });
}

// ---------------------------------------------------------------- crowns: one per tower, readable as a shape cut from paper

const CROWN = {
  /** Lift house, big and plain. */
  plain(b, s, P, r) {
    const [x, z] = middle(P); b.paint(s.span); b.box({ w: 9, h: 5.6, d: 8, x, y: r, z, ch: .2 }); b.paint(s.trim, { k: .92 }); b.box({ w: 10.2, h: .9, d: 9.2, x, y: r + 5.4, z, ch: .15 });
  },
  /** Three more steps and a spike. */
  ziggurat(b, s, P, r) {
    let y = r - .2;
    for (const [f, h] of [[.74, 8.5], [.52, 7.5], [.32, 6.5]]) {
      const Q = shrink(P, f); clad(b, Q, [0, 1, 2, 3], { y0: y, y1: y + h, floorH: h, bayW: 7, pier: 2.3, spandrel: 1.4, rib: 0, wall: s.wall, span: s.span, glass: PAL.glassDark, gloss: .4, lit: .25, seed: Math.round(f * 100), flatAbove: 0 });
      b.paint(s.trim); ledge(b, Q, y + h - .6, 1.7, .9, .2); y += h + .9;
    }
    const [x, z] = middle(P); b.paint(s.trim); b.at({ x, y, z }, () => b.lathe([[1.9, 0], [1.4, 3.4], [.6, 4], [.12, 18]], 8, { flat: true }));
  },
  /** Steep copper roof with a lantern on top. */
  pyramid(b, s, P, r) {
    b.paint(PAL.copper, { gloss: .1 }); b.loft([lift(shrink(P, .97), r), lift(shrink(P, .9), r + 3), lift(shrink(P, .34), r + 19)], { flat: true });
    const [x, z] = middle(P), T = shrink(P, .3); b.paint(s.trim); ledge(b, shrink(P, .34), r + 18.8, 1.2, .5, .15);
    b.paint(s.wall); b.prism(shrink(T, .8), r + 19.9, r + 25, { top: false }); b.paint(PAL.copper); b.loft([lift(T, r + 24.8), lift(T, r + 25.8), lift(shrink(T, .08), r + 33)], { flat: true });
    b.paint(PAL.steel); b.cyl({ r: .4, r2: .1, h: 9, x, y: r + 32.6, z, seg: 6 });
  },
  /** Flat top: a dark plant screen with a pale lid. */
  slab(b, s, P, r) {
    const Q = shrink(P, .8); b.paint(PAL.soot); b.prism(Q, r - .2, r + 8, { top: false });
    for (let i = 0; i < 4; i++) b.wall(Q[i], Q[(i + 1) % 4], (len) => { const n = Math.max(3, Math.round(len / 5)); b.paint(s.wall); for (let c = 0; c <= n; c++) b.box({ w: 1.2, h: 8.1, d: 1.1, x: len * c / n, y: r - .2, z: 0 }); });
    b.paint(s.trim); ledge(b, Q, r + 7.6, 1.6, .9, .2);
  },
};

/**
 * One building. lod 0 = across the street, 1 = next to it, 2 = distance. walls = the ones that can be seen (others stay plain).
 * steps = [[setback in metres, top as a share of h], ...] from the street upwards.
 */
function block(b, ctx, poly, h, name, { lod = 2, walls = [0, 1, 2, 3], steps = [[0, 1]], seed = 1, tank = false, crown = 'plain', cast = true } = {}) {
  const s = STYLE[name], blank = [0, 1, 2, 3].filter((i) => !walls.includes(i));
  const plain = (P, y0, y1) => { b.paint(s.wall, { k: .92 }); for (const i of blank) b.wall(P[i], P[(i + 1) % 4], (len) => b.rect(0, y0, len, y1)); };
  // The further off, the fewer and bigger the windows.
  const look = lod === 0 ? { ...s, bayW: s.bayW * 1.2, floorH: s.floorH * 1.15, pier: s.pier * 1.15, spandrel: s.spandrel * 1.15, frame: PAL.soot, mull: 1, flatAbove: 32, sill: name === 'glass' ? false : s.trim }
    : lod === 1 ? { ...s, bayW: s.bayW * 1.45, floorH: s.floorH * 1.45, pier: s.pier * 1.45, spandrel: s.spandrel * 1.45, flatAbove: 14 }
      : { ...s, bayW: 8.6, floorH: 9.4, pier: Math.max(1, s.pier * 1.55), spandrel: s.spandrel * 2.2, rib: 0, flatAbove: 0 };
  let y = CURB;
  if (lod < 2) { // shops under a stone belt
    const t = lod ? 6.2 : 7.2;
    clad(b, poly, walls, { y0: CURB, y1: t, floorH: t, bayW: s.bayW * 1.5, pier: 1.05, spandrel: .75, recess: .6, rib: .12, wall: s.trim, span: PAL.granite, glass: [PAL.glassDark, PAL.glass], frame: lod ? null : PAL.soot, mull: 2, bar: 1, lit: .38, gloss: .6, seed: seed + 50 });
    // Blocks of lod 1 stand 0.4 m from their neighbours: the belt stops short of the party walls, or two of them would share one plane.
    plain(poly, CURB, t); b.paint(s.trim); ledge(b, poly, t - .75, 1.05, lod ? [.45, -.1, .45, -.1] : .45, .09); y = t + .2;
  }
  let P = poly, low = CURB;
  steps.forEach(([d, f], i) => {
    P = d ? inset(poly, d) : poly; const y1 = CURB + h * f, big = lod === 2 ? 1.25 : 1, last = i === steps.length - 1;
    clad(b, P, walls, { ...look, y0: y, y1, seed: seed * 5 + i }); plain(P, y, y1);
    // A stone course under the top floors, then the cornice, which is also the roof.
    b.paint(s.trim); if (lod < 2 && y1 - y > 22) ledge(b, P, y1 - look.floorH * 2 - .4, .8, .45, .12);
    ledge(b, P, y1 - .5, (last ? 2.2 : 1.7) * big, (last ? 1.2 : .7) * big, .2);
    if (cast) ctx.casters.prism(inset(P, .25), low, y1, { bottom: true });
    low = y1 - .3; y = y1 + .6;
  });
  const [mx, mz] = middle(P), r = CURB + h + .9; CROWN[crown](b, s, P, r);
  if (tank) waterTank(b, mx + (seed % 2 ? 9 : -9), r + .6, mz + 4, 1.25);
}

// ---------------------------------------------------------------- the wedge tower on 42nd

/** Glass skin on a flat four-sided patch: dark frame behind, panes in front. */
function skin(b, a, c, d, e, cols, rows, frame, glass, k) {
  const u = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], v = [e[0] - c[0], e[1] - c[1], e[2] - c[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n); if (l < 1e-6) return; n = n.map((q) => q / l);
  const at = (s, t, o) => [0, 1, 2].map((i) => (a[i] * (1 - s) + c[i] * s) * (1 - t) + (e[i] * (1 - s) + d[i] * s) * t + n[i] * o);
  const quad = (s0, t0, s1, t1, o) => { const i = [[s0, t0], [s1, t0], [s1, t1], [s0, t1]].map(([s, t]) => b.vert(...at(s, t, o), ...n)); b.tri(i[0], i[1], i[2]); b.tri(i[0], i[2], i[3]); };
  b.paint(frame, { gloss: .3 }); quad(0, 0, 1, 1, 0);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    b.paint(glass, { gloss: .9, k: k * (.88 + .26 * (((r * 7 + q * 13) % 11) / 10)) });
    quad((q + .06) / cols, (r + .16) / rows, (q + .94) / cols, (r + .97) / rows, .16);
  }
}

function wedge(ctx) {
  const b = new Builder(), P = [[15, 311], [64.5, 311], [51, 255], [15, 255]], levels = [[17, .5, 11], [68, 11, .5], [119, .5, 11], [170, 11, .5], [221, .5, 11]];
  // Corners are cut back in turn, so the glass folds over long triangles as it climbs.
  const loop = (p, y, even, odd) => p.flatMap((q, i) => {
    const c = i % 2 ? odd : even, m = p[(i + 3) % 4], n = p[(i + 1) % 4], lm = Math.hypot(m[0] - q[0], m[1] - q[1]), ln = Math.hypot(n[0] - q[0], n[1] - q[1]);
    return [[q[0] + (m[0] - q[0]) / lm * c, y, q[1] + (m[1] - q[1]) / lm * c], [q[0] + (n[0] - q[0]) / ln * c, y, q[1] + (n[1] - q[1]) / ln * c]];
  });
  clad(b, P, [1, 2, 3], { y0: CURB, y1: 8.2, floorH: 8, bayW: 6, pier: .7, spandrel: .6, recess: .9, rib: .2, wall: PAL.steel, span: PAL.granite, glass: [PAL.glassTeal, PAL.glassDark], frame: PAL.steel, mull: 3, bar: 2, lit: .4, gloss: .8, seed: 71 });
  b.paint(PAL.steel, { gloss: .3 }); ledge(b, P, 7.9, .7, .5, .1);
  clad(b, P, [1, 2, 3], { y0: 8.5, y1: 16.4, floorH: 4, bayW: 4.5, pier: .5, spandrel: 1.1, recess: .3, rib: .2, wall: PAL.steel, span: PAL.slate, glass: [PAL.glassTeal, PAL.glass], lit: .2, gloss: .8, seed: 72 });
  b.paint(PAL.white, { gloss: .2 }); ledge(b, P, 15.9, 1.5, 1.1, .2);
  b.paint(PAL.slate); b.wall(P[0], P[1], (len) => b.rect(0, CURB, len, 16.4));

  const R = levels.map(([y, e, o]) => loop(P, y, e, o)), frame = mix(PAL.steel, PAL.white, .35), len = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
  for (let z = 0; z < 4; z++) for (let j = 0; j < 8; j++) {
    const m = (j + 1) % 8, a = R[z][j], c = R[z][m], d = R[z + 1][m], e = R[z + 1][j], corner = j % 2 === 0, w = Math.max(len(a, c), len(d, e));
    if (j === 1) { b.paint(PAL.slate); b.quad(a, c, d, e, [0, 0, 1]); continue; } // south wall, never seen
    skin(b, a, c, d, e, Math.max(1, Math.round(w / 5.6)), 7, frame, corner ? mix(PAL.glassBlue, PAL.steel, .55) : j === 5 ? PAL.glassTeal : PAL.glassBlue, corner ? 1.15 : 1);
  }
  b.paint(PAL.steel); b.face(R[4], [0, 1, 0]);
  const cap = inset(P, 9); b.paint(PAL.slate, { gloss: .3 }); b.prism(cap, 220.9, 229, { top: false }); b.paint(PAL.white); ledge(b, cap, 228.6, 1.4, .9, .2);
  b.paint(PAL.white); b.cyl({ r: 1.3, r2: .2, h: 38, x: 34, y: 229.8, z: 284, seg: 8 });
  ctx.add('wedge-tower', b);
  const I = inset(P, .4); ctx.casters.prism(I, CURB, 17, { bottom: true }); ctx.casters.loft(levels.map(([y, e, o]) => loop(I, y - .3, e, o)), { flat: true });
}

// ---------------------------------------------------------------- the red-brick hotel with the copper roof

function hotel(ctx) {
  const b = new Builder(), P = [[90, 311], [132, 311], [132, 255], [76.3, 255]], lime = PAL.cream, copper = PAL.copper, F = [2, 3], bay = 5.4, y0 = 9.4, y1 = 41, floors = 7, fh = (y1 - y0) / floors;
  const plain = (Q, a, c, hex) => { b.paint(hex, { k: .92 }); for (const i of [0, 1]) b.wall(Q[i], Q[i + 1], (len) => b.rect(0, a, len, c)); };
  clad(b, P, F, { y0: CURB, y1: 8.8, floorH: 8.7, bayW: 6.45, pier: 1.8, spandrel: .8, recess: .8, rib: .2, wall: lime, span: PAL.granite, glass: [PAL.glassDark, PAL.glass], frame: PAL.bottle, mull: 2, bar: 2, lit: .5, gloss: .6, seed: 81 });
  const front = (d) => [d, -.05, d, d]; // the east wall is a party wall: no moulding may run on into the next building
  plain(P, CURB, 9, lime); b.paint(lime); ledge(b, P, 8.4, 1.4, front(.8), .15);
  clad(b, P, F, { y0, y1, floorH: fh, bayW: bay, pier: 2.8, spandrel: 1.45, recess: .5, wall: PAL.brick, span: mix(PAL.brick, PAL.oxblood, .5), glass: [PAL.glass, PAL.glassDark], frame: PAL.bone, mull: 1, bar: 1, lit: .18, gloss: .6, seed: 82, flatAbove: 100 });
  plain(P, y0 - .2, y1, PAL.brick);
  for (const i of F) b.wall(P[i], P[(i + 1) % 4], (len) => {
    const n = Math.round(len / bay), bw = len / n; b.paint(lime);
    for (let f = 0; f < floors; f++) for (let c = 0; c < n; c++) {
      const x = (c + .5) * bw, a = y0 + f * fh, w = bw - 2.8; // sill, and a lintel with its keystone
      b.box({ w: w + .6, h: .3, d: .5, x, y: a + 1.14, z: .16 });
      if (f < floors - 1) { b.box({ w: w + .7, h: .5, d: .26, x, y: a + fh, z: .08 }); if (f % 3 === 0) b.box({ w: .7, h: .9, d: .5, x, y: a + fh - .1, z: .16, ch: .08 }); }
    }
    for (let q = 0; q < 23; q++) { const w = q % 2 ? 2 : 1.3; for (const x of [w / 2, len - w / 2]) b.box({ w, h: 1.18, d: .34, x, y: y0 + .2 + q * 1.35, z: .1 }); } // quoins
  });
  b.paint(lime); ledge(b, P, y0 + fh * 5 - .1, .8, front(.5), .12); ledge(b, P, 40.3, .9, front(.7), .14); ledge(b, P, 41.1, 1.3, front(1.9), .28);
  // Brackets under the cornice.
  for (const i of F) b.wall(P[i], P[(i + 1) % 4], (len) => { const n = Math.round(len / bay) * 2; for (let c = 0; c < n; c++) b.box({ w: .6, h: 1.1, d: 1.4, x: (c + .5) * len / n, y: 40.1, z: .8, ch: .12 }); });

  // Mansard and dormers.
  const at = (d, y) => lift(inset(P, d), y);
  b.paint(copper, { gloss: .12 }); b.loft([at(.3, 42.2), at(1.5, 46), at(3.1, 53.4), at(3.4, 53.6)], { flat: true });
  b.paint(mix(copper, PAL.bottle, .5)); ledge(b, inset(P, 3.1), 53.1, 1.3, .6, .16);
  for (const i of F) b.wall(P[i], P[(i + 1) % 4], (len) => {
    const n = Math.round(len / bay), bw = len / n;
    for (let c = 0; c < n; c++) b.at({ x: (c + .5) * bw, y: 42.3 }, () => {
      if (c % 2 === 0) { // tall stone dormers
        b.paint(lime); b.extrude([[-1.5, 0], [1.5, 0], [1.5, 4.1], [0, 5.6], [-1.5, 4.1]], 3, -1.75);
        b.paint(PAL.glass, { gloss: .7 }); b.rect(-.9, .8, .9, 3.8, -.22); b.paint(PAL.bone); b.rect(-.08, .8, .08, 3.8, -.18); b.rect(-.9, 2.2, .9, 2.36, -.18);
        b.paint(copper); for (const s of [-1, 1]) b.at({ x: s * .87, y: 4.76, z: -1.7, rz: -s * .785 }, () => b.box({ w: 2.5, h: .24, d: 3.4, ch: .05 }));
      } else { // small copper ones between
        b.paint(copper, { k: .85 }); b.extrude([[-.9, .3], [.9, .3], [.9, 2.2], [.5, 2.9], [-.5, 2.9], [-.9, 2.2]], 2, -1.45);
        b.paint(PAL.glassDark, { gloss: .7 }); b.rect(-.55, .75, .55, 2.2, -.4);
      }
    });
  });
  for (const [x, z] of [[84, 262], [104, 262], [94, 290]]) { b.paint(PAL.brick); b.box({ w: 3.2, h: 6.4, d: 2.2, x, y: 52, z, ch: .12 }); b.paint(lime); b.box({ w: 4, h: .9, d: 3, x, y: 58.2, z, ch: .15 }); }
  b.paint(copper); b.cyl({ r: .3, r2: .1, h: 14, x: 90, y: 53.8, z: 268, seg: 8 });
  ctx.add('mansard-hotel', b);
  ctx.casters.prism(inset(P, .25), CURB, 41.5, { bottom: true });
  ctx.casters.loft([at(.6, 41.2), at(3.4, 53.2)], { flat: true });
}

// ---------------------------------------------------------------- the two great silhouettes

/** Tall walls as a poster draws them: pale piers over dark, recessed strips, closed by a pale band. */
function pinstripe(b, P, walls, y0, y1, pitch, pier, dark) {
  for (const i of walls) b.wall(P[i], P[(i + 1) % 4], (len) => {
    const n = Math.max(2, Math.round(len / pitch)), bw = len / n, w = bw * .27;
    b.paint(dark); b.rect(0, y0, len, y1, -.9); b.paint(pier);
    for (let k = 0; k <= n; k++) b.rect(k ? k * bw - w : 0, y0, k < n ? k * bw + w : len, y1, 0);
    b.rect(0, y1 - 3.2, len, y1, .8);
  });
}

/** Down the avenue to the south: broad shoulders, a long shaft, a winged mast and a needle. */
function needleTower(ctx) {
  const b = new Builder(), X = 8, Z = 520, pier = mix(PAL.limestone, PAL.slate, .3), dark = mix(PAL.navy, PAL.slate, .3);
  for (const [w, d, y0, y1] of [[62, 44, 0, 34], [52, 38, 34, 76], [41, 31, 76, 222], [33, 25, 222, 243], [24, 18, 243, 256]]) {
    const P = about(X, Z, w, d); pinstripe(b, P, [1, 2, 3], y0, y1, 6.4, pier, dark); b.paint(mix(pier, PAL.white, .4)); ledge(b, P, y1 - .4, 1.8, 1, .3);
  }
  b.at({ x: X, y: 257, z: Z }, () => {
    b.paint(mix(PAL.steel, PAL.white, .3), { gloss: .2 }); b.lathe([[10, 0], [10, 3], [6.4, 4], [5.8, 24], [7.2, 25], [7.2, 27], [5.2, 31], [2.6, 34.5], [1.5, 35.5], [1.3, 40], [.7, 41], [.25, 68]], 12, { flat: true });
    for (let k = 0; k < 4; k++) {
      b.paint(PAL.steel); b.at({ ry: Math.PI / 4 + k * Math.PI / 2 }, () => b.extrude([[4.5, 0], [10.5, 0], [9.6, 9], [7.6, 19], [4.5, 23]], 2));
      b.paint(PAL.lamp, { glow: 1.1 }); b.at({ ry: k * Math.PI / 2 }, () => b.box({ w: 2, h: 17, d: 1.4, y: 5.5, z: 6 }));
    }
  });
  ctx.add('backdrop-needle', b);
}

/** Down 42nd Street to the east: a pale shaft and a bright metal crown of arches stacked inside arches. */
function sunburstTower(ctx) {
  const b = new Builder(), X = 396, Z = 228, pier = mix(PAL.white, PAL.steel, .25), dark = mix(PAL.slate, PAL.navy, .4);
  for (const [w, y0, y1] of [[44, 0, 38], [32, 38, 112], [27, 112, 128]]) {
    const P = about(X, Z, w, w); pinstripe(b, P, [0, 2, 3], y0, y1, 6.6, pier, dark); b.paint(dark); ledge(b, P, y1 - .5, 1.9, .9, .3);
  }
  const N = 14, bright = mix(PAL.steel, PAL.white, .55);
  b.at({ x: X, z: Z }, () => {
    [25, 21, 17, 13.2, 9.6, 6.2].forEach((w, i) => {
      const y = 127 + i * 8, h = w * .94, o = []; for (let k = 0; k <= N; k++) { const a = Math.PI * k / N; o.push([Math.cos(a) * w / 2, y + Math.sin(a) * h]); }
      b.paint(i % 2 ? PAL.steel : bright, { gloss: .3 });
      b.extrude(o, w * .97); b.at({ ry: Math.PI / 2 }, () => b.extrude(o, w * .97));
      // Lit triangles fanned round each arch, on the side that faces the square.
      if (i < 5) b.at({ ry: -Math.PI / 2 }, () => {
        b.paint(PAL.lamp, { glow: 1.2 }); const s = .7 + w / 40;
        for (const g of [38, 64, 90, 116, 142]) { const a = g * Math.PI / 180; b.at({ x: Math.cos(a) * (w / 2 - 2 * s), y: y + Math.sin(a) * (h - 2.6 * s), z: w * .485 + .3, rz: a - Math.PI / 2 }, () => b.extrude([[-1.15 * s, -1.3 * s], [1.15 * s, -1.3 * s], [0, 1.4 * s]], .8)); }
      });
    });
    b.paint(bright, { gloss: .3 }); b.at({ y: 169 }, () => b.lathe([[2.6, 0], [2, 5], [1, 12], [.2, 32]], 8, { flat: true }));
  });
  ctx.add('backdrop-sunburst', b);
}

// ---------------------------------------------------------------- ground, river and low rows that close the horizon

const LOW = [PAL.brick, CREAM, mix(PAL.slate, PAL.denim, .4), OCHRE, PAL.oxblood, mix(PAL.concrete, PAL.bone, .4), GREEN];

/** A row of plain blocks with pale lids, 40 m each. along = 'x' or 'z'. */
function lowRow(b, along, from, to, near, far, h0, h1, seed) {
  const r = rng(seed); let i = seed;
  for (let u = from; u < to; u += 40, i++) {
    const h = h0 + (h1 - h0) * r(), P = along === 'z' ? rect(near, far, u + 39, u + 1) : rect(u + 1, u + 39, far, near), c = LOW[i % LOW.length];
    b.paint(c); b.prism(P, -.1, h, { top: false }); b.paint(mix(c, PAL.white, .45)); ledge(b, P, h - .3, 1.6, .7, .2);
    b.paint(c, { k: .8 }); b.prism(shrink(P, .4), h + 1, h + 6, { top: true });
  }
}

function edges(ctx) {
  const land = new Builder(), flat = (x0, x1, z0, z1, y) => land.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0]), E = 150, Q = -320;
  land.paint(PAL.asphalt, { k: .85 });
  flat(Q, -E, -FAR_Z, FAR_Z, -.06); flat(E, 760, -FAR_Z, FAR_Z, -.06); flat(Q, 760, -760, -FAR_Z, -.06); flat(Q, 760, FAR_Z, 760, -.06);
  land.paint(mix(PAL.slate, PAL.glassTeal, .5), { gloss: .75 }); flat(-900, Q, -760, 760, -1.4);
  land.paint(PAL.granite); land.quad([Q, -1.4, -760], [Q, -1.4, 760], [Q, -.06, 760], [Q, -.06, -760], [-1, 0, 0]);
  // The far bank. Nothing on this side rises above 12 m: the sun has to get through.
  const r = rng(88); for (let i = 0; i < 15; i++) { land.paint(mix(PAL.bottle, PAL.slate, .3 + r() * .5)); land.prism(rect(-790, -750, -700 + i * 94 + 92, -700 + i * 94), -2, 6 + r() * 7); }
  // Warehouses between the streets, and a pier shed closing each street.
  for (let k = 0; k < 8; k++) {
    const z = -320 + k * 80, h = 7 + (k * 5 % 4), P = rect(-300, -216, z + 68, z + 12), c = LOW[k * 3 % LOW.length];
    land.paint(c); land.prism(P, -.1, h, { top: false }); land.paint(mix(c, PAL.white, .5)); ledge(land, P, h - .2, 1.1, .6, .15);
  }
  STREETS.forEach((s, i) => land.at({ x: -376, z: s.z, ry: Math.PI / 2 }, () => {
    land.paint([GREEN, PAL.brick, OCHRE][i % 3]); land.extrude([[-14, -1.6], [14, -1.6], [14, 5.4], [8, 8], [8, 9], [0, 11], [-8, 9], [-8, 8], [-14, 5.4]], 84);
    land.paint(PAL.cream); land.extrude([[-14.6, 5], [-8, 7.8], [-8, 8.9], [0, 11], [8, 8.9], [8, 7.8], [14.6, 5], [14.6, 6], [8.6, 8.8], [8.6, 9.9], [0, 11.9], [-8.6, 9.9], [-8.6, 8.8], [-14.6, 6]], 1.2, 42.6);
    land.paint(PAL.ink); for (const x of [-8.4, 0, 8.4]) land.rect(x - 2.6, -.1, x + 2.6, 4.4, 42.7);
  }));
  // East, south and north: taller, one behind the other.
  lowRow(land, 'z', -480, 480, 330, 352, 16, 38, 5);
  ctx.add('backdrop-edges', land);

  const b = new Builder();
  lowRow(b, 'x', -240, 240, 596, 618, 24, 62, 3);
  lowRow(b, 'x', -280, 200, -592, -570, 14, 34, 6);
  // Treetops where the avenue meets the park.
  const t = rng(41); for (let i = 0; i < 26; i++) { const row = i % 2, x = -78 + (i >> 1) * 12 + t() * 5, s = 6.5 + t() * 3; b.paint(mix(PAL.bottle, row ? PAL.copper : PAL.ochre, row ? .3 : .22)); b.ball({ r: s, x, y: s * .72 - .4 + row * 3, z: -520 - row * 12 - t() * 5, sy: .85, seg: 8, rows: 5 }); }
  ctx.add('backdrop-rows', b);
}

// ----------------------------------------------------------------

export function build(ctx) {
  const group = (name, list, extra) => { const b = new Builder(); list.forEach(([poly, h, style, o], i) => block(b, ctx, poly, h, style, { seed: name.length * 3 + i, ...o })); if (extra) extra(b); ctx.add('backdrop-' + name, b); };

  // South of 42nd Street.
  wedge(ctx);
  hotel(ctx);
  group('south-corner', [[rect(-62, -15, 311, 255), 175, 'slate', { lod: 0, walls: [1, 2, 3], steps: [[0, .2], [2.2, .8], [5.5, 1]], crown: 'slab' }]]);
  group('south-near', [
    [rect(-106, -62.4, 311, 255), 64, 'brick', { lod: 1, walls: [2, 3], steps: [[0, .75], [4, 1]], tank: true }],
    [rect(-150, -106.4, 311, 255), 112, 'stone', { lod: 1, walls: [1, 2, 3], steps: [[0, .55], [4, .82], [8, 1]], crown: 'ziggurat' }],
    [rect(132.4, 175, 311, 255), 118, 'tan', { lod: 1, walls: [2, 3], steps: [[0, .5], [4, .8], [8, 1]], crown: 'pyramid' }],
  ], (b) => roofSign(b, ctx, { x: -84, y: 65.2, z: 263, ry: Math.PI, word: 'HOTEL' }));
  group('south-far', [
    [rect(-60, -15, 391, 329), 138, 'stone', { walls: [1, 2], steps: [[0, .5], [4, .8], [9, 1]], crown: 'pyramid' }],
    [rect(-108, -60.5, 391, 329), 92, 'tan', { walls: [1, 2], tank: true }],
    [[[15, 391], [85, 391], [69.5, 329], [15, 329]], 152, 'brick', { walls: [1, 2, 3], steps: [[0, .45], [5, .75], [11, 1]], crown: 'ziggurat' }],
    [[[110.5, 391], [155, 391], [155, 329], [95, 329]], 108, 'slate', { walls: [2, 3], crown: 'slab' }],
    [rect(-60, -15, 471, 409), 98, 'oxblood', { walls: [1, 2], steps: [[0, .8], [5, 1]], tank: true }],
    [[[15, 471], [105, 471], [89.5, 409], [15, 409]], 122, 'stone', { walls: [1, 2, 3], steps: [[0, .55], [8, 1]], crown: 'slab' }],
    [[[130.5, 471], [178, 471], [178, 409], [115, 409]], 144, 'glass', { walls: [2, 3], crown: 'slab' }],
  ]);

  // North of 48th Street.
  group('north-west', [[[[-118, -249], [-74.6, -249], [-90.1, -311], [-118, -311]], 84, 'brick', { lod: 0, walls: [0, 1], steps: [[0, .7], [3.5, 1]], tank: true }]]);
  group('north-mid', [[[[-50, -249], [-15, -249], [-15, -311], [-65.5, -311]], 146, 'stone', { lod: 0, walls: [0, 1, 3], steps: [[0, .4], [3.5, .72], [7.5, .92], [10.5, 1]], crown: 'ziggurat' }]]);
  group('north-east', [[rect(15, 60, -249, -311), 106, 'bottle', { lod: 0, walls: [0, 3], steps: [[0, .85], [4, 1]], crown: 'pyramid' }]]);
  group('north-near', [
    [rect(-150, -118.4, -249, -311), 126, 'tan', { lod: 1, walls: [0, 1], steps: [[0, .6], [4, 1]], crown: 'ziggurat' }],
    [rect(60.4, 105, -249, -311), 62, 'oxblood', { lod: 1, walls: [0], steps: [[0, 1]], tank: true }],
    [rect(105.4, 150, -249, -311), 130, 'stone', { lod: 1, walls: [0, 3], steps: [[0, .55], [4, .8], [8, 1]], crown: 'pyramid' }],
  ], (b) => roofSign(b, ctx, { x: 83, y: 63.2, z: -254, ry: 0, word: 'HOTEL' }));
  group('north-far', [
    [[[-142, -329], [-94.8, -329], [-110.3, -391], [-142, -391]], 150, 'slate', { walls: [0, 1], steps: [[0, .7], [5, 1]], crown: 'slab' }],
    [[[-69.8, -329], [-15, -329], [-15, -391], [-85.3, -391]], 108, 'brick', { walls: [0, 1, 3], steps: [[0, .6], [5, .85], [10, 1]], tank: true }],
    [rect(15, 62, -329, -391), 168, 'stone', { walls: [0, 3], steps: [[0, .4], [5, .75], [10, 1]], crown: 'ziggurat' }],
    [rect(62.5, 112, -329, -391), 122, 'glass', { walls: [0, 3], crown: 'slab' }],
    [[[-165, -409], [-114.8, -409], [-130.3, -471], [-165, -471]], 104, 'tan', { walls: [0, 1], steps: [[0, .75], [6, 1]], crown: 'pyramid' }],
    [[[-89.8, -409], [-15, -409], [-15, -471], [-105.3, -471]], 142, 'glass', { walls: [0, 1, 3], crown: 'slab' }],
    [rect(15, 62, -409, -471), 100, 'oxblood', { walls: [0, 3], steps: [[0, .8], [5, 1]], tank: true }],
    [rect(-52, -18, -610, -650), 128, 'stone', { walls: [0, 1], cast: false, steps: [[0, .7], [4, 1]], crown: 'ziggurat' }],
    [rect(14, 48, -610, -650), 128, 'stone', { walls: [0, 3], cast: false, steps: [[0, .7], [4, 1]], crown: 'ziggurat' }],
  ]);

  // Far east ends of 42nd-43rd and 47th-48th. The matching west ends are modelled in west.js.
  group('east-42', [[rect(116.3, 150, 225, 169), 94, 'oxblood', { lod: 1, walls: [0, 2], steps: [[0, .7], [4, 1]], crown: 'ziggurat' }]]);
  group('east-47', [
    [rect(70.3, 110, -169, -231), 58, 'brick', { lod: 1, walls: [0, 2], tank: true }],
    [rect(110.3, 150, -169, -231), 124, 'stone', { lod: 1, walls: [0, 2, 3], steps: [[0, .55], [4, .85], [7, 1]], crown: 'pyramid' }],
  ]);

  // The skyline standing behind the front rows. Pulled 4 m back from every cross street so the sun still finds the slots.
  const behind = [[-147, -93], [-67, -13], [13, 67], [93, 147]];
  group('behind-west', behind.map(([a, c], i) => [rect(-200 - i % 2 * 6, -152 - i % 2 * 6, c, a), [172, 148, 206, 160][i], ['slate', 'brick', 'glass', 'stone'][i], { walls: [0, 1, 2], crown: ['slab', 'ziggurat', 'slab', 'pyramid'][i], steps: [[[0, .6], [5, .85], [10, 1]], [[0, .7], [6, 1]], [[0, 1]], [[0, .5], [5, .8], [11, 1]]][i] }]));
  group('behind-east', behind.map(([a, c], i) => [rect(152 + i % 2 * 6, 200 + i % 2 * 6, c, a), [156, 198, 142, 178][i], ['stone', 'glass', 'tan', 'slate'][i], { walls: [0, 2, 3], crown: ['ziggurat', 'slab', 'pyramid', 'ziggurat'][i], steps: [[[0, .5], [5, .8], [11, 1]], [[0, 1]], [[0, .55], [5, .82], [10, 1]], [[0, .75], [6, 1]]][i] }]));

  // One tower standing a little off the axis at the east end of every cross street, each with its own hat. 42nd gets the great one.
  group('east-ends', [[-232, 92, 'brick', 'ziggurat'], [-168, 108, 'slate', 'pyramid'], [-72, 86, 'stone', 'ziggurat'], [8, 116, 'tan', 'pyramid'], [72, 78, 'bottle', 'slab'], [168, 102, 'oxblood', 'ziggurat']]
    .map(([z, h, style, crown]) => [about(278, z, 40, 32), h, style, { walls: [0, 2, 3], cast: false, crown, steps: [[0, .6], [3, 1]] }]));
  sunburstTower(ctx);
  needleTower(ctx);
  edges(ctx);
}
