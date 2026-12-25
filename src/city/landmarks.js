// The things that make the square the square: the two end towers, the red steps, the two bronzes, the recruiting station.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { BUILDINGS, CURB, TKTS, STATUES, RECRUIT } from '../layout.js';
import { Builder, mix, ring, rng } from '../kit.js';

// ---------------------------------------------------------------- shared helpers (backdrop.js uses these too)

/** Footprint moved inward by d metres (negative = outward). d may be a list, one value per wall. */
export function inset(poly, d) {
  const n = poly.length;
  const L = poly.map((a, i) => {
    const c = poly[(i + 1) % n], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l;
    return [nx, nz, a[0] * nx + a[1] * nz - (Array.isArray(d) ? d[i] : d)];
  });
  return poly.map((_, i) => {
    const p = L[(i + n - 1) % n], q = L[i], det = p[0] * q[1] - p[1] * q[0];
    return [(p[2] * q[1] - p[1] * q[2]) / det, (p[0] * q[2] - p[2] * q[0]) / det];
  });
}

/** Mitred, chamfered ledge right round a convex footprint, projecting d (or one d per wall). Its top is a roof. */
export function ledge(b, poly, y, h, d, ch = .08) {
  const at = (e, yy) => inset(poly, Array.isArray(d) ? d.map((v) => (v ? e - v : 0)) : e - d).map((p) => [p[0], yy, p[1]]);
  return b.loft([at(ch, y), at(0, y + ch), at(0, y + h - ch), at(ch, y + h)], { flat: true });
}

/** facade() on the listed walls of a footprint. */
export function clad(b, poly, walls, o) {
  for (const i of walls) b.wall(poly[i], poly[(i + 1) % poly.length], (len) => b.facade(len, { ...o, seed: (o.seed || 1) * 7 + i }));
}

/** Raised panel with sloped edges, in a wall frame. */
function tile(b, x0, y0, x1, y1, z, d, e) {
  const X0 = x0 + e, X1 = x1 - e, Y0 = y0 + e, Y1 = y1 - e, f = z + d;
  b.rect(X0, Y0, X1, Y1, f);
  b.face([[x0, y0, z], [x1, y0, z], [X1, Y0, f], [X0, Y0, f]], [0, -1, .3]);
  b.face([[x0, y1, z], [x1, y1, z], [X1, Y1, f], [X0, Y1, f]], [0, 1, .3]);
  b.face([[x0, y0, z], [x0, y1, z], [X0, Y1, f], [X0, Y0, f]], [-1, 0, .3]);
  b.face([[x1, y0, z], [x1, y1, z], [X1, Y1, f], [X1, Y0, f]], [1, 0, .3]);
}

/** Ribbon of width w along a 2D line, as an outline for extrude(). */
function stroke(pts, w) {
  const L = [], R = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(i - 1, 0)], c = pts[Math.min(i + 1, pts.length - 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const nx = -(c[1] - a[1]) / l * w / 2, ny = (c[0] - a[0]) / l * w / 2;
    L.push([p[0] + nx, p[1] + ny]); R.push([p[0] - nx, p[1] - ny]);
  });
  return L.concat(R.reverse());
}

const S_LINE = (() => {
  const o = [], D = Math.PI / 180;
  for (let a = 24; a <= 270; a += 20.5) o.push([.33 + .235 * Math.cos(a * D), .715 + .19 * Math.sin(a * D)]);
  for (let a = 70; a >= -156; a -= 20.5) o.push([.33 + .235 * Math.cos(a * D), .31 + .215 * Math.sin(a * D)]);
  return o;
})();
const LETTER = {
  T: [[.27, 0], [.47, 0], [.47, .81], [.74, .81], [.74, 1], [0, 1], [0, .81], [.27, .81]],
  K: [[0, 0], [.2, 0], [.2, .3], [.31, .43], [.52, 0], [.76, 0], [.45, .59], [.74, 1], [.5, 1], [.2, .58], [.2, 1], [0, 1]],
  S: stroke(S_LINE, .205),
};
const TKTS_W = 3.3; // width of the four letters when they are 1 high
function tktsLetters(b, x, y, h, z, d) {
  for (const c of 'TKTS') { b.extrude(LETTER[c].map((p) => [x + p[0] * h, y + p[1] * h]), d, z); x += .88 * h; }
}

const sq = (w, d, y, x = 0, z = 0) => [[x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]];

/** Upright (fin) or crosspiece in a wall frame: from x0 to x1 and y0 to y1, standing d proud and biting a little into the wall. */
const slab = (b, x0, x1, y0, y1, d, ch = .1) => b.box({ w: x1 - x0, h: y1 - y0, d: d + .15, x: (x0 + x1) / 2, y: y0, z: d / 2 - .075, ch });

/** One bay of an arcade, W wide and H high, piers p wide, arch springing at hs: outline for extrude(). */
function archBay(W, H, p, hs) {
  const r = W / 2 - p, o = [[0, 0], [p, 0]]; for (let i = 0; i <= 8; i++) { const a = Math.PI * (1 - i / 8); o.push([W / 2 + Math.cos(a) * r, hs + Math.sin(a) * r]); }
  return [...o, [W - p, 0], [W, 0], [W, H], [0, H]];
}

// ---------------------------------------------------------------- One Times Square

function oneTimesSquare(ctx) {
  const B = BUILDINGS.onets, P = B.poly, b = new Builder(), DECK = 100.4;
  const cream = PAL.cream, bright = mix(PAL.cream, PAL.white, .6), core = mix(PAL.navy, PAL.slate, .3), green = mix(PAL.bottle, PAL.copper, .25), trim = mix(PAL.steel, PAL.soot, .45);

  // Glazed base.
  clad(b, P, [0, 1, 2, 3], { y0: CURB, y1: 5.1, floorH: 5, bayW: 4.1, pier: .6, spandrel: .5, recess: .4, rib: .1, wall: trim, span: PAL.granite, glass: [PAL.glassDark, PAL.glass, PAL.glassTeal], frame: PAL.steel, mull: 1, bar: 1, lit: .5, gloss: .7, seed: 4 });
  // Belt that carries the news ribbon.
  b.paint(PAL.soot); b.prism(P, 5.05, 7.6, { top: false });
  b.paint(bright, { gloss: .1 }); ledge(b, P, 4.78, .64, .7, .12);
  ledge(b, P, 7.48, .64, 1.15, .14);

  // Shaft: dark body, cream piers from belt to crown, green panels between them. Framed sign bays interrupt the piers.
  // held = [u0, u1, y0, y1] kept free on each wall for a sign and its frame.
  const TOP = 86.9, held = [[], [[4.8, 28.4, 8, 30.6], [28.4, 49.47, 8, 68.7]], [[0, 12, 8, TOP]], [[0, 21.7, 8, 68.7], [21.7, 45.3, 8, 30.6]]], tone = rng(17);
  b.paint(core, { gloss: .25 }); b.prism(P, 7.9, 99.6, { top: false });
  for (const w of [0, 1, 3]) b.wall(P[w], P[(w + 1) % 4], (len) => {
    const n = Math.round(len / 4.8), bw = len / n, half = .8, from = (a, c) => held[w].reduce((y, q) => (c > q[0] && a < q[1] ? Math.max(y, q[3]) : y), 8.04);
    for (let i = 0; i <= n; i++) {
      const x = Math.min(len - half, Math.max(half, i * bw)); b.paint(cream); slab(b, x - half, x + half, from(x - half, x + half), TOP, .6, .14);
      if (i === n) continue;
      const x0 = i ? i * bw + half : half * 2, x1 = i < n - 1 ? (i + 1) * bw - half : len - half * 2, y0 = from(x0, x1);
      for (let r = 0; r < 12; r++) {
        const y = 10.4 + r * 6.5; if (y < y0 + .2) continue;
        b.paint(green); slab(b, x0 - .02, x1 + .02, y, y + 2.2, .3, .1);
        if (tone() < .3 && y + 6.4 < TOP) { b.paint(PAL.lamp, { glow: .55, k: .8 }); b.rect(x0 + .3, y + 2.5, x1 - .3, y + 5.6, .07); }
      }
    }
  });

  // Thick frames round the sign bays on the two long walls. Boards sit deep inside them.
  b.paint(bright);
  b.wall(P[1], P[2], (len) => {
    slab(b, 4.8, 5.8, 8.04, 30.6, 1.5, .14); slab(b, 28.3, 29.7, 8.04, 68.7, 1.9, .18); slab(b, 48.2, len, 8.04, 68.7, 1.9, .18);
    slab(b, 4.5, 28.4, 29, 30.7, 1.8, .18); slab(b, 29.6, 48.3, 40.35, 41.7, 1.4, .14); slab(b, 27.9, len, 67, 69.2, 2.2, .22);
  });
  b.wall(P[3], P[0], () => {
    slab(b, 0, 1.3, 8.04, 68.7, 1.9, .18); slab(b, 20.3, 21.7, 8.04, 68.7, 1.9, .18); slab(b, 44.2, 45.2, 8.04, 30.6, 1.5, .14);
    slab(b, 21.6, 45.5, 29, 30.7, 1.8, .18); slab(b, 1.2, 20.4, 40.35, 41.7, 1.4, .14); slab(b, 0, 22.1, 67, 69.2, 2.2, .22);
  });
  // The north nose: two heavy uprights wrapping the corners, a shelf between every pair of signs.
  b.wall(P[2], P[3], (len) => {
    for (const [x0, x1] of [[-1, .36], [len - .36, len + 1]]) slab(b, x0, x1, 8.04, TOP, 1.5, .18);
    for (const y of [21.18, 37.18, 52.18, 68.18]) slab(b, .3, len - .3, y, y + .66, 1.25, .12);
  });

  // Crown: belt, tall lit arcade, great cornice on brackets.
  b.paint(bright); ledge(b, P, 86.7, 1.9, 1.7, .26);
  for (let w = 0; w < 4; w++) b.wall(P[w], P[(w + 1) % 4], (len) => {
    const n = Math.max(2, Math.round(len / 4.1)), bw = len / n;
    for (let i = 0; i < n; i++) {
      b.paint(PAL.lamp, { glow: .5, k: .8 }); b.rect(i * bw + .6, 88.6, (i + 1) * bw - .6, 96.4, .06);
      b.paint(PAL.umber); b.rect((i + .5) * bw - .12, 88.6, (i + .5) * bw + .12, 96.4, .14); b.rect(i * bw + .6, 92.6, (i + 1) * bw - .6, 92.85, .14);
      b.paint(cream); b.at({ x: i * bw, y: 88.5 }, () => b.extrude(archBay(bw, 9.2, .72, 5.4), .75, .375));
    }
    b.paint(green); b.box({ w: len, h: 1.1, d: 1, x: len / 2, y: 96.5, z: .42, ch: .1 });
    b.paint(bright); for (let i = 0; i <= n * 2; i++) b.box({ w: .7, h: 1.5, d: 2, x: Math.min(len - .4, Math.max(.4, i * bw / 2)), y: 97.2, z: 1, ch: .16 });
  });
  b.paint(bright); for (const c of inset(P, -.1)) b.box({ w: 1.9, h: 9.4, d: 1.9, x: c[0], y: 88.4, z: c[1], ch: .2 });
  ledge(b, P, 97.4, .8, 1.3, .14); ledge(b, P, 98.4, 2, 2.6, .34);

  // Solid parapet with raised blocks.
  const rim = inset(P, -1.7);
  for (let i = 0; i < 4; i++) b.wall(rim[i], rim[(i + 1) % 4], (len) => {
    const n = Math.max(2, Math.round(len / 5)); b.paint(cream); b.box({ w: len, h: 1.2, d: .5, x: len / 2, y: DECK - .1, z: -.25, ch: .1 });
    b.paint(bright); for (let k = 0; k <= n; k++) b.box({ w: 1.3, h: 1.9, d: .8, x: Math.min(len - .5, Math.max(.5, len * k / n)), y: DECK - .1, z: -.25, ch: .14 });
  });

  // Set-back blocks at the wide south end, stepping up to a mast.
  const pent = inset(P, [3, 3.4, 22, 3.4]), hut = inset(P, [7, 7, 27, 6]);
  clad(b, pent, [0, 1, 2, 3], { y0: DECK - .05, y1: 108.2, floorH: 8.2, bayW: 3.6, pier: 1.5, spandrel: 1.4, recess: .5, rib: .3, wall: cream, span: green, glass: core, lit: .5, gloss: .3, seed: 6, flatAbove: 200 });
  b.paint(bright); ledge(b, pent, 107.8, 1.4, .9, .2);
  b.paint(green); b.prism(hut, 109, 113.2, { top: false }); b.paint(bright); ledge(b, hut, 112.8, 1, .6, .16);
  b.at({ x: 28, y: 113.7, z: 206 }, () => { b.paint(PAL.red); b.lathe([[1.3, 0], [1, 1], [.7, 9], [.9, 9.2], [.9, 9.8], [.45, 10], [.35, 17], [.12, 24]], 8, { flat: true }); });

  // The ball: a big cut jewel on a stout mast.
  b.at({ x: 24.6, y: DECK, z: 183 }, () => {
    b.paint(green); b.cyl({ r: 3, h: 1, seg: 12, ch: .16 }); b.paint(bright); b.lathe([[2.1, 1], [1.7, 2.6], [1.1, 3.4], [1.1, 3.8]], 12);
    b.cyl({ r: .85, r2: .6, h: 36, y: 3.6, seg: 12 });
    b.paint(PAL.ochre, { gloss: .3 }); for (const y of [9.5, 15.5]) b.cyl({ r: 1.15, h: .7, y, seg: 12, ch: .12 });
    b.lathe([[.8, 20.2], [1.9, 21.6], [2.1, 22.4], [1.6, 22.8]], 12); b.lathe([[1.5, 29.6], [1.9, 30], [1.5, 30.8], [.7, 31.6]], 12);
    b.lathe([[.6, 39.4], [1, 39.8], [.8, 40.6], [.05, 42.4]], 10);
    b.at({ y: 26.2 }, () => ball(b, 4));
  });
  ctx.add('one-times-square', b);

  const C = ctx.casters;
  C.prism(inset(P, .25), CURB, 100, { bottom: true }); C.prism(inset(pent, .25), 99.5, 108.4, { bottom: true });
}

/** Cut jewel: every triangle of the sphere is a raised pane with bevelled sides, in gold, white and blue. */
function ball(b, R) {
  const g = new THREE.IcosahedronGeometry(1, 2).attributes.position, tone = rng(29);
  b.paint(PAL.soot, { gloss: .4 }); b.ball({ r: R * .95, seg: 20, rows: 12 });
  for (let i = 0; i < g.count; i += 3) {
    const v = [0, 1, 2].map((k) => [g.getX(i + k), g.getY(i + k), g.getZ(i + k)]);
    const c = [0, 1, 2].map((k) => (v[0][k] + v[1][k] + v[2][k]) / 3);
    const at = (s, r) => v.map((p) => p.map((q, k) => (c[k] + (q - c[k]) * s) * r));
    const lo = at(.95, R), hi = at(.6, R * 1.07), q = tone(), hex = q < .42 ? PAL.white : q < .68 ? PAL.lamp : q < .9 ? mix(PAL.denim, PAL.steel, .3) : PAL.red;
    b.paint(hex, { gloss: .5, glow: q < .68 ? .5 : .25 }); b.face(hi, c);
    for (let k = 0; k < 3; k++) { const m = (k + 1) % 3; b.paint(hex, { gloss: .6, glow: .1, k: .78 + k * .14 }); b.face([lo[k], lo[m], hi[m], hi[k]], c); }
  }
}

// ---------------------------------------------------------------- Two Times Square

function twoTimesSquare(ctx) {
  const B = BUILDINGS.ts2, P = B.poly, b = new Builder(), stone = mix(PAL.ochre, PAL.camel, .45), pale = mix(PAL.cream, PAL.white, .3), dark = mix(PAL.oxblood, PAL.soot, .35);
  const glass = [PAL.glass, PAL.glassBlue, PAL.glassDark];

  // Two public storeys, then a belt.
  clad(b, P, [0, 1, 2, 3], { y0: CURB, y1: 6, floorH: 5.85, bayW: 5.2, pier: .95, spandrel: .6, recess: .65, rib: .15, wall: pale, span: PAL.granite, glass: [PAL.glassDark, PAL.glass], frame: PAL.soot, mull: 2, bar: 1, lit: .5, gloss: .6, seed: 11 });
  b.paint(dark); ledge(b, P, 5.6, .7, .5, .1);
  clad(b, P, [0, 1, 2, 3], { y0: 6.2, y1: 12.5, floorH: 6.3, bayW: 5.2, pier: 1.2, spandrel: .9, recess: .55, rib: .2, wall: pale, span: dark, glass, frame: PAL.steel, mull: 1, bar: 1, lit: .35, seed: 12 });
  b.paint(pale); ledge(b, P, 11.9, 1.5, 1, .18);

  // Shaft: broad ochre piers, deep red panels, dark glass.
  const shaft = { y1: 104.2, floorH: 5.6, pier: 1.8, spandrel: 1.7, recess: .5, rib: .4, wall: stone, span: dark, glass, frame: PAL.steel, mull: 1, lit: .16 };
  clad(b, P, [1, 2, 3], { ...shaft, y0: 13.3, bayW: 5.7, seed: 13 });
  clad(b, P, [0], { ...shaft, y0: 76, bayW: 5, seed: 14, flatAbove: 200 });

  // The narrow south wall: a heavy pale frame that wraps the corners, crossed between the signs.
  b.wall(P[0], P[1], (len) => {
    b.paint(PAL.soot); b.rect(0, 13.3, len, 76.1, 0);
    b.paint(pale);
    for (const [x0, x1] of [[-1, .56], [len - .56, len + 1]]) slab(b, x0, x1, 13.3, 74, 1.7, .2);
    for (const [y0, y1] of [[30.25, 31.35], [46.25, 47.35], [60.55, 61.85]]) slab(b, .5, len - .5, y0, y1, 1.35, .14);
    slab(b, -1.5, len + 1.5, 73.5, 76, 2.5, .3); slab(b, -.7, len + .7, 75.9, 77.4, 1.5, .24);
  });

  // Stepped crown: each step a deep pale shelf.
  const T = [P, inset(P, 2.1), inset(P, 4.2), inset(P, 5.6)], Y = [104, 112.6, 119, 122.6];
  const step = { floorH: 9, pier: 1.7, spandrel: 1.6, recess: .5, rib: .45, wall: stone, span: dark, glass, flatAbove: 200 };
  b.paint(pale); ledge(b, P, 103.3, 2.5, 1.5, .3);
  clad(b, T[1], [0, 1, 2, 3], { ...step, y0: 105.6, y1: 113, bayW: 4.2, lit: .35, seed: 15 });
  b.paint(pale); ledge(b, T[1], 112.3, 2, 1.2, .26);
  clad(b, T[2], [0, 1, 2, 3], { ...step, y0: 114.1, y1: 120, bayW: 3.4, pier: 1.4, spandrel: 1, wall: pale, lit: .8, seed: 16 });
  b.paint(pale); ledge(b, T[2], 119.4, 1.8, 1, .24);
  b.paint(PAL.copper); b.loft([[T[3], 121], [inset(T[3], .15), 124], [inset(T[3], .8), 129]].map(([p, y]) => p.map((q) => [q[0], y, q[1]])), { flat: true });
  const m = T[3].reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4], [0, 0]);
  b.paint(PAL.red); b.at({ x: m[0], y: 128.9, z: m[1] }, () => b.lathe([[1.1, 0], [.9, 1.4], [.5, 2], [.4, 11], [.08, 17]], 8, { flat: true }));
  // Blocks with pointed caps where the crown steps back.
  for (const [p, y, h] of [[inset(P, .75), 105.5, 6.4], [inset(T[1], .75), 114, 5]]) for (const c of p) {
    b.paint(stone); b.box({ w: 1.7, h: h * .6, d: 1.7, x: c[0], z: c[1], y, ch: .16 }); b.paint(pale); b.box({ w: 2.1, h: .5, d: 2.1, x: c[0], z: c[1], y: y + h * .6 - .05, ch: .12 });
    b.paint(PAL.copper); b.loft([sq(1.6, 1.6, y + h * .6 + .42, c[0], c[1]), sq(.12, .12, y + h + .4, c[0], c[1])], { flat: true });
  }
  ctx.add('two-times-square', b);
  T.slice(0, 3).forEach((p, i) => ctx.casters.prism(inset(p, .25), i ? Y[i - 1] : CURB, Y[i], { bottom: true }));
}

// ---------------------------------------------------------------- The red steps

function redSteps(ctx) {
  const b = new Builder(), T = TKTS, run = (T.zFront - T.zTop) / T.steps, top = CURB + T.steps * T.rise;
  const X0 = T.x0 + .3, X1 = T.x1 - .3, W = X1 - X0, cx = (X0 + X1) / 2, COLS = 5, cw = W / COLS, L = T.zFront - T.zBack, FLAT = T.zTop - T.zBack;
  const tone = rng(23), nosing = mix(PAL.tkts, PAL.lamp, .45), white = PAL.white;
  // v = metres south of the back edge. This line passes through the inner corner of every step.
  const line = (v) => (v <= FLAT ? top : CURB + (L - v) / run * T.rise);

  for (let k = 1; k <= T.steps; k++) {
    const y = CURB + k * T.rise, zf = T.zFront - (k - 1) * run, zb = zf - run;
    b.paint(PAL.tkts, { glow: .5, gloss: .3, k: .8 });
    b.quad([X0, y - T.rise, zf - .02], [X1, y - T.rise, zf - .02], [X1, y - .03, zf - .02], [X0, y - .03, zf - .02], [0, 0, 1]);
    b.quad([X0, y - .035, zf], [X1, y - .035, zf], [X1, y - .035, zb], [X0, y - .035, zb], [0, 1, 0]);
    b.paint(PAL.tkts, { glow: .42, gloss: .4 });
    b.face([[X0, y - T.rise, zf - .02], [X0, y, zf - .02], [X0, y, zb - .02]], [-1, 0, 0]);
    b.face([[X1, y - T.rise, zf - .02], [X1, y, zf - .02], [X1, y, zb - .02]], [1, 0, 0]);
    for (let c = 0; c < COLS; c++) {
      b.paint(PAL.tkts, { glow: .72, gloss: .4, k: .92 + tone() * .16 });
      b.box({ w: cw - .02, h: .05, d: run - .015, x: X0 + (c + .5) * cw, y: y - .05, z: (zf - .045 + zb - .03) / 2, ch: .008 });
    }
    b.paint(nosing, { glow: .5, gloss: .2 }); b.box({ w: W + .02, h: .05, d: .05, x: cx, y: y - .047, z: zf - .018, ch: .01 });
  }
  // Landing.
  b.paint(PAL.tkts, { glow: .3, k: .7 }); b.quad([X0, top - .035, T.zTop], [X1, top - .035, T.zTop], [X1, top - .035, T.zBack], [X0, top - .035, T.zBack], [0, 1, 0]);
  const z0 = T.zTop - .05, dz = (z0 - T.zBack) / 2;
  for (let c = 0; c < COLS; c++) for (let r = 0; r < 2; r++) { b.paint(PAL.tkts, { glow: .72, gloss: .4, k: .92 + tone() * .16 }); b.box({ w: cw - .02, h: .05, d: dz - .02, x: X0 + (c + .5) * cw, y: top - .05, z: z0 - (r + .5) * dz, ch: .008 }); }

  // Side walls: glass held between white fins, a white stringer under the treads, the name in raised letters.
  const side = (a, c, east) => b.wall(a, c, (len) => {
    const u = (v) => (east ? len - v : v), brk = [0, 2, 4, 6, 8, 10, 12, 14, 16, 17.15], H = (v) => line(v) - .42;
    for (let i = 0; i < brk.length - 1; i++) {
      const p = brk[i], q = brk[i + 1]; b.paint(i % 3 === 1 ? PAL.glass : PAL.glassTeal, { gloss: .8, glow: .05 });
      b.face([[u(p), .44, 0], [u(q), .44, 0], [u(q), H(q), 0], [u(p), H(p), 0]], [0, 0, 1]);
    }
    b.paint(white);
    for (const v of brk.slice(0, 9)) { const x = u(Math.max(v, .13)); b.box({ w: .24, h: line(v) - .1 - CURB, d: .26, x, y: CURB, z: .05, ch: .03 }); }
    b.box({ w: 18, h: .46, d: .34, x: u(9), y: CURB, z: .08, ch: .05 });
    const V = [0, FLAT, L]; b.extrude([...V.map((v) => [u(v), line(v) - .02]), ...V.slice().reverse().map((v) => [u(v), line(v) - .46])], .3, .06);
    const h = 2.05, w = TKTS_W * h, x = east ? len - .6 - w : .6;
    b.paint(white, { glow: .5 }); tktsLetters(b, x, 1.05, h, .4, .22);
  });
  side([X0, T.zBack], [X0, T.zFront], false); side([X1, T.zFront], [X1, T.zBack], true);

  // Railings along both sides and across the back.
  const rail = (p, q, r, s) => b.tube([p, q], r, s);
  for (const x of [X0 + .1, X1 - .1]) {
    const pt = (v, h) => [x, line(v) + h, T.zBack + v];
    b.paint(white);
    rail(pt(18.6, 1.06), pt(FLAT, 1.06), .05, 8); rail(pt(FLAT, 1.06), pt(.1, 1.06), .05, 8); b.ball({ r: .055, x, y: top + 1.06, z: T.zBack + FLAT, seg: 8, rows: 5 }); b.ball({ r: .055, x, y: top + 1.06, z: T.zBack + .1, seg: 8, rows: 5 });
    b.tube([pt(18.6, 1.06), pt(18.85, 1.02), pt(18.9, .88)], .05, 8);
    for (const h of [.4, .73]) { rail(pt(18.6, h), pt(FLAT, h), .022, 5); rail(pt(FLAT, h), pt(.1, h), .022, 5); }
    for (const v of [18.6, 16.8, 15, 13.2, 11.4, 9.6, 7.8, 6, 4.2, 2.1, .1]) b.box({ w: .08, h: 1.06, d: .1, x, y: line(v) - .02, z: T.zBack + v, ch: .015 });
  }
  b.paint(white);
  for (const [h, r, s] of [[1.06, .05, 8], [.4, .022, 5], [.73, .022, 5]]) rail([X0 + .1, top + h, T.zBack + .1], [X1 - .1, top + h, T.zBack + .1], r, s);
  for (let i = 1; i < 8; i++) b.box({ w: .1, h: 1.06, d: .08, x: X0 + W * i / 8, y: top - .02, z: T.zBack + .1, ch: .015 });

  // North side: ticket windows, canopy, fascia.
  b.wall([X1, T.zBack], [X0, T.zBack], (len) => {
    b.paint(white, { k: .85 }); b.rect(0, CURB, len, top - .04, -.16);
    b.paint(PAL.granite); b.box({ w: len, h: .36, d: .34, x: len / 2, y: CURB, z: .02, ch: .03 });
    const n = 6, bw = len / n;
    b.paint(white); for (let i = 0; i <= n; i++) b.box({ w: .36, h: 2.75, d: .5, x: Math.min(len - .18, Math.max(.18, i * bw)), y: .4, z: 0, ch: .03 });
    for (let i = 0; i < n; i++) {
      const a = i * bw + (i ? .18 : .36), c = (i + 1) * bw - (i < n - 1 ? .18 : .36), m = (a + c) / 2, w = c - a;
      b.paint(PAL.tkts, { gloss: .25, glow: .1, k: .85 }); tile(b, a, .5, c, 1.03, 0, .06, .025);
      b.paint(PAL.steel, { gloss: .5 }); b.box({ w: w - .02, h: .055, d: .5, x: m, y: 1.04, z: .13, ch: .012 });
      b.paint(PAL.lamp, { glow: .42, gloss: .25, k: .75 }); b.rect(a, 1.09, c, 2.5, -.12);
      b.paint(PAL.umber); b.rect(a + .12, 1.09, c - .12, 1.4, -.1); b.rect(a + w * .56, 1.4, c - .3, 1.95, -.1); // counter and cabinet inside
      b.paint(PAL.soot, { gloss: .3 }); b.box({ w: .06, h: 1.42, d: .08, x: m, y: 1.09, z: -.07, ch: .01 }); b.box({ w, h: .07, d: .1, x: m, y: 2.46, z: -.05, ch: .01 });
      b.box({ w: .42, h: .05, d: .06, x: m - w * .25, y: 1.1, z: -.07, ch: .01 });
      b.paint(PAL.steel, { gloss: .5 }); b.at({ x: m - w * .25, y: 1.62, z: -.115, rx: Math.PI / 2 }, () => b.cyl({ r: .12, h: .03, seg: 14, ch: .008 }));
      b.paint(PAL.soot); tile(b, a, 2.55, c, 3.02, -.1, .08, .03);
    }
    // Canopy on four posts.
    b.paint(white); b.box({ w: len + .4, h: .22, d: 1.95, x: len / 2, y: 3.03, z: .82, ch: .05 });
    b.paint(PAL.tkts, { glow: .4, gloss: .3 }); b.box({ w: len + .1, h: .07, d: .05, x: len / 2, y: 3.1, z: 1.81, ch: .012 });
    b.paint(PAL.lamp, { glow: .8 }); for (let i = 0; i < n; i++) b.box({ w: bw - .7, h: .06, d: .16, x: (i + .5) * bw, y: 2.99, z: .85, ch: .01 });
    b.paint(white); for (const x of [.5, len * .34, len * .66, len - .5]) { b.cyl({ r: .09, h: 2.9, x, y: CURB, z: 1.55, seg: 12 }); b.cyl({ r: .17, h: .12, x, y: CURB, z: 1.55, seg: 12, ch: .015 }); }
    // Fascia.
    b.paint(PAL.tkts, { glow: .55, gloss: .2 }); tile(b, .015, 3.26, len - .015, 4.76, -.02, .14, .05);
    b.paint(white); b.box({ w: len + .06, h: .24, d: .34, x: len / 2, y: 4.76, z: .02, ch: .03 });
    b.paint(white, { glow: .55 }); tktsLetters(b, (len - TKTS_W * 1.22) / 2, 3.4, 1.22, .26, .2);
  });
  ctx.add('red-steps', b, { cast: true });

  // Walls you cannot step through: along both railings and across the ticket windows.
  const zr = T.zBack + 18.8, zm = (zr + T.zBack) / 2;
  ctx.collide.box(T.x0 + .22, zm, .44, zr - T.zBack); ctx.collide.box(T.x1 - .22, zm, .44, zr - T.zBack);
  ctx.collide.box(cx, T.zBack - .08, W + .5, .64);
  for (const x of [.5, W * .34, W * .66, W - .5]) ctx.collide.circle(X1 - x, T.zBack - 1.55, .12);
}

// ---------------------------------------------------------------- Bronzes

const table = (t, y) => { if (y <= t[0][0]) return t[0]; for (let i = 1; i < t.length; i++) if (y <= t[i][0]) { const a = t[i - 1], b = t[i], k = (y - a[0]) / (b[0] - a[0]); return a.map((v, j) => v + (b[j] - v) * k); } return t[t.length - 1]; };
const bump = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

// Skull: height above the chin, half width, depth forward, depth back.
const SKULL = [[-.014, .018, .046, .0], [0, .038, .072, .026], [.015, .051, .083, .044], [.035, .060, .086, .058], [.05, .065, .088, .066], [.068, .070, .088, .078], [.09, .075, .088, .09], [.115, .077, .087, .098], [.135, .078, .094, .101], [.16, .078, .092, .1], [.185, .073, .082, .093], [.205, .06, .064, .076], [.22, .038, .04, .048], [.229, .006, .006, .008]];
const NOSE = [[.055, 0], [.066, .010], [.077, .027], [.09, .021], [.108, .011], [.122, .005], [.135, 0]];

/** Head with brow, sockets, nose, mouth and jaw; chin at y = 0, facing +z. */
function head(b, { hair = .008, bald = .152 } = {}) {
  const n = 32, ys = [-.014, 0, .012, .024, .035, .042, .048, .054, .061, .068, .077, .087, .098, .107, .113, .119, .127, .134, .144, .158, .175, .192, .207, .219, .226, .229];
  b.loft(ys.map((y) => {
    const [, rx, f, k] = table(SKULL, y), nose = table(NOSE, y)[1], o = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      let x = Math.sign(c) * Math.abs(c) ** .86 * rx, z = Math.sign(s) * Math.abs(s) ** .86 * (s > 0 ? f : k); const ax = Math.abs(x);
      if (s > .2) {
        z += nose * bump(x, 0, .0125) + (y > .06 && y < .084 ? .008 * bump(ax, .015, .009) : 0);
        z += .007 * bump(y, .13, .009) * bump(ax, .026, .026) - .015 * bump(y, .111, .011) * bump(ax, .031, .015);
        z += .006 * bump(y, .088, .014) * bump(ax, .046, .014) + .005 * (bump(y, .042, .004) + bump(y, .053, .004)) * bump(x, 0, .022) - .004 * bump(y, .048, .003) * bump(x, 0, .026);
        z += .006 * bump(y, .012, .012) * bump(x, 0, .02) - .004 * bump(y, .03, .006) * bump(x, 0, .02);
      }
      if (y < .225 && (y > bald || (s < .25 && y > .055 + .05 * Math.max(0, s + .4)))) { const g = 1 + hair / .08 * (1.2 + .22 * Math.cos(a * 6 + y * 30)); x *= g; z *= g; }
      o.push([x, y, z]);
    }
    return o;
  }));
  for (const s of [-1, 1]) b.at({ x: s * .079, y: .098, z: -.006, ry: s * .35, rx: -.12 }, () => { b.ball({ r: .03, sx: .36, sy: 1.08, sz: .68, seg: 10, rows: 7 }); });
}

/** Ring with cloth folds: radius swells and dips round the body, deeper towards a hem. */
function cloth(y, rx, rz, { x = 0, z = 0, pow = 2, front = 1, back = 1, fold = 0, ph = 0, n = 28 } = {}) {
  return ring({ x, y, z, rx, rz, n, pow, front, back }).map((p, i) => {
    const a = i / n * Math.PI * 2, k = 1 + fold * 1.35 * Math.cos(a * 5 + ph); return [x + (p[0] - x) * k, p[1], z + (p[2] - z) * k];
  });
}

function boot(b, x, z, ry, top) {
  b.at({ x, z, ry }, () => {
    b.loft([ring({ y: 0, rx: .047, rz: .138, z: .045, pow: 2.6, n: 16 }), ring({ y: .022, rx: .049, rz: .14, z: .045, pow: 2.6, n: 16 })]);
    b.loft([ring({ y: .02, rx: .044, rz: .132, z: .044, pow: 2.5, n: 16 }), ring({ y: .05, rx: .045, rz: .126, z: .04, pow: 2.4, n: 16 }), ring({ y: .078, rx: .043, rz: .1, z: .024, n: 16 }), ring({ y: .11, rx: .042, rz: .066, z: .004, n: 16 }), ring({ y: .17, rx: .045, rz: .056, n: 16 }), ring({ y: (top + .17) / 2, rx: .056, rz: .064, z: -.006, n: 16 }), ring({ y: top, rx: .058, rz: .064, n: 16 })]);
  });
}

/** Work in a frame at p whose y axis runs along dir and whose z leans towards hint. */
function aim(b, p, dir, hint, fn) {
  const y = new THREE.Vector3(...dir).normalize(), z = new THREE.Vector3(...hint); z.addScaledVector(y, -z.dot(y)).normalize();
  b.pushM(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z).setPosition(...p)); fn(); b.pop();
}

/** Closed hand from the wrist along +y, fingers curling to +z. thumb = side (-1 or 1). */
function hand(b, thumb) {
  b.push({ s: 1.22 });
  b.loft([ring({ y: -.02, rx: .026, rz: .02, n: 10 }), ring({ y: .02, rx: .034, rz: .018, pow: 2.6, n: 10 }), ring({ y: .06, rx: .042, rz: .017, pow: 2.8, n: 10 }), ring({ y: .092, rx: .04, rz: .014, pow: 2.8, n: 10 })]);
  [-.031, -.0105, .0105, .031].forEach((x, i) => { const l = [.92, 1.05, 1, .84][i]; b.tube([[x, .082, 0], [x, .082 + .036 * l, .006], [x, .082 + .05 * l, .03], [x * .95, .082 + .034 * l, .052]], (t) => .0112 - t * .0025, 6); });
  b.tube([[thumb * .028, .018, .006], [thumb * .052, .045, .02], [thumb * .046, .078, .042]], (t) => .0145 - t * .004, 6);
  b.pop();
}

/** Sleeve through shoulder, elbow and wrist with cuff. */
function sleeve(b, pts, r0, r1) {
  b.tube(pts, (t) => (r0 + (r1 - r0) * t) * (1 + .05 * Math.sin(t * 23)), 14);
  const e = pts[pts.length - 1], d = pts[pts.length - 2], v = [e[0] - d[0], e[1] - d[1], e[2] - d[2]], l = Math.hypot(...v), k = (m) => e.map((q, i) => q + v[i] / l * m);
  b.tube([k(-.085), k(-.075), k(.004), k(.012)], (t) => (t < .1 || t > .9 ? r1 + .004 : r1 + .011), 14);
}

function duffy(ctx) {
  const b = new Builder(), S = STATUES.duffy, stone = mix(PAL.granite, PAL.concrete, .35), pale = mix(PAL.concrete, PAL.limestone, .35), bronze = mix(PAL.bottle, PAL.copper, .55);
  b.at({ x: S.x, y: CURB, z: S.z }, () => {
    b.paint(PAL.granite, { k: .9 }); b.box({ w: 3.4, h: .26, d: 3, ch: .04 });
    b.paint(stone); b.box({ w: 2.7, h: .26, d: 2.35, y: .26, ch: .04 });
    b.loft([sq(2.02, 1.66, .52), sq(2.02, 1.66, .74), sq(1.86, 1.5, .8), sq(1.72, 1.38, 1.62), sq(1.86, 1.5, 1.68), sq(1.86, 1.5, 1.8), sq(1.8, 1.44, 1.84)], { flat: true });
    b.paint(bronze, { gloss: .25, k: .9 }); b.at({ z: .765, y: 1.24, rx: -.073 }, () => tile(b, -.5, -.24, .5, .24, .0, .025, .015));
    // Celtic cross.
    b.at({ y: 1.84, z: -.36 }, () => {
      const C = 2.95, sym = (r) => [...r, ...r.slice().reverse().map(([x, y]) => [-x, y])];
      b.paint(stone); b.box({ w: 1.05, h: .22, d: .56, ch: .04 });
      b.extrude(sym([[.5, .2], [.32, C - .24], [.98, C - .4], [.98, C + .4], [.3, C + .24], [.44, C + 1.02]]), .34);
      b.paint(pale); b.extrude(sym([[.36, .42], [.2, C - .13], [.86, C - .27], [.86, C + .27], [.18, C + .13], [.31, C + .9]]), .42);
      b.paint(stone);
      for (let q = 0; q < 4; q++) {
        const o = [], a0 = q * Math.PI / 2 + .24, a1 = (q + 1) * Math.PI / 2 - .24, N = 7;
        for (let i = 0; i <= N; i++) { const a = a0 + (a1 - a0) * i / N; o.push([Math.cos(a) * .8, C + Math.sin(a) * .8]); }
        for (let i = N; i >= 0; i--) { const a = a0 + (a1 - a0) * i / N; o.push([Math.cos(a) * .58, C + Math.sin(a) * .58]); }
        b.extrude(o, .26);
      }
      b.at({ y: C, rx: Math.PI / 2 }, () => { b.cyl({ r: .24, h: .54, y: -.27, seg: 14, ch: .05 }); b.paint(pale); b.cyl({ r: .11, h: .64, y: -.32, seg: 10, ch: .03 }); });
    });
    // The chaplain in his long army coat.
    b.at({ y: 1.84, z: .28, s: 1.3 }, () => {
      b.paint(bronze, { gloss: .22 }); b.box({ w: .74, h: .05, d: .56, ch: .015 });
      b.at({ y: .05 }, () => {
        boot(b, -.105, 0, -.16, .52); boot(b, .11, .05, .22, .52);
        b.loft([cloth(.35, .35, .272, { fold: .06 }), cloth(.375, .36, .28, { fold: .065 }), cloth(.55, .315, .24, { fold: .055 }), cloth(.75, .268, .202, { fold: .04 }), cloth(.92, .226, .171, { fold: .018 }), cloth(1.02, .196, .15), cloth(1.1, .208, .158, { front: 1.02 }), cloth(1.22, .226, .17, { front: 1.06 }), cloth(1.32, .25, .168, { pow: 2.3, front: 1.05 }), cloth(1.4, .254, .15, { pow: 2.5 }), cloth(1.455, .212, .122, { pow: 2.3, z: -.006 }), cloth(1.49, .15, .096, { z: -.01 }), cloth(1.515, .078, .074, { z: -.008 })]);
        // Coat edge, belt, buttons, pocket flaps, collar.
        b.tube([[.035, .37, .28], [.035, .55, .24], [.034, .75, .202], [.032, .92, .171], [.03, 1.02, .151], [.028, 1.1, .162], [.026, 1.22, .18], [.022, 1.33, .175]], .014, 6);
        b.loft([cloth(.975, .208, .16), cloth(.983, .222, .175), cloth(1.047, .22, .173), cloth(1.055, .206, .158)]); b.box({ w: .1, h: .09, d: .03, y: .97, z: .176, ch: .01 });
        for (const s of [-1, 1]) {
          for (const [y, z] of [[1.12, .163], [1.21, .177], [1.3, .175]]) b.ball({ r: .02, x: s * .068, y, z: z - .008, sz: .6, seg: 8, rows: 5 });
          b.at({ x: s * .155, y: .82, z: .152, ry: s * .62, rx: -.16 }, () => b.box({ w: .15, h: .08, d: .045, ch: .012 }));
          b.at({ x: s * .04, y: 1.39, z: .142, ry: s * .3, rx: -.42, sx: s }, () => b.extrude([[-.028, -.05], [.05, .015], [.075, .075], [.02, .105], [-.03, .075]], .018));
        }
        b.loft([cloth(1.468, .118, .104, { z: -.006 }), cloth(1.5, .108, .098, { z: -.006 }), cloth(1.552, .083, .08, { z: -.012 }), cloth(1.548, .072, .068, { z: -.012 })]);
        b.loft([ring({ y: 1.49, rx: .074, rz: .072, z: -.012, n: 16 }), ring({ y: 1.61, rx: .069, rz: .072, z: -.01, n: 16 })]);
        b.at({ y: 1.565, z: .012, ry: .08, rx: .05, s: 1.16 }, () => head(b));
        // Arms brought together, both hands on the book.
        sleeve(b, [[-.17, 1.405, -.005], [-.232, 1.36, -.004], [-.275, 1.22, .004], [-.29, 1.1, .032], [-.225, 1.055, .132], [-.13, 1.075, .218]], .09, .058);
        sleeve(b, [[.17, 1.405, -.005], [.232, 1.36, -.004], [.278, 1.22, .004], [.294, 1.085, .034], [.225, 1.03, .135], [.13, 1.035, .222]], .09, .058);
        aim(b, [-.128, 1.076, .22], [1, .1, .55], [.45, .1, -1], () => hand(b, 1));
        aim(b, [.128, 1.036, .224], [-1, .1, .5], [-.45, .1, -1], () => hand(b, -1));
        b.at({ x: 0, y: 1.02, z: .245, rx: -.3 }, () => { b.box({ w: .2, h: .25, d: .06, ch: .012 }); });
      });
    });
  });
  ctx.add('duffy', b, { cast: true });
  ctx.collide.box(S.x, S.z, 3.4, 3);
}

/** Open coat: a C-shaped wall of cloth. levels: [y, rx, rz, half gap in radians, fold]. */
function openCoat(b, levels) {
  const m = 25, T = .024;
  const arcs = levels.map(([y, rx, rz, gap, fold], r) => {
    const out = [], inn = [];
    for (let i = 0; i < m; i++) {
      const a = Math.PI / 2 + gap + (Math.PI * 2 - gap * 2) * i / (m - 1), k = 1 + fold * 1.35 * Math.cos(a * 5 + r * .12);
      out.push([Math.cos(a) * rx * k, y, Math.sin(a) * rz * k]); inn.push([Math.cos(a) * (rx * k - T), y, Math.sin(a) * (rz * k - T)]);
    }
    return { out, inn };
  });
  b.loft(arcs.map((q) => [...q.out, ...q.inn.slice().reverse()]), { capStart: false, capEnd: false });
  const { out, inn } = arcs[0]; for (let i = 0; i < m - 1; i++) b.face([out[i], out[i + 1], inn[i + 1], inn[i]], [0, -1, 0]);
}

function cohan(ctx) {
  const b = new Builder(), S = STATUES.cohan, stone = mix(PAL.granite, PAL.sand, .18), bronze = mix(PAL.umber, PAL.ochre, .16);
  b.at({ x: S.x, y: CURB, z: S.z }, () => {
    b.paint(PAL.granite, { k: .9 }); b.box({ w: 2.7, h: .24, d: 2.7, ch: .04 });
    b.paint(stone, { k: .94 }); b.box({ w: 2.05, h: .26, d: 2.05, y: .24, ch: .04 });
    b.paint(stone); b.loft([sq(1.62, 1.62, .5), sq(1.62, 1.62, .72), sq(1.44, 1.44, .82), sq(1.32, 1.32, 2.5), sq(1.5, 1.5, 2.6), sq(1.5, 1.5, 2.78), sq(1.42, 1.42, 2.84)], { flat: true });
    b.paint(bronze, { gloss: .3 }); b.at({ y: 1.62, z: .694, rx: -.036 }, () => tile(b, -.4, -.3, .4, .3, 0, .025, .015));
    b.at({ y: 2.84, s: 1.36 }, () => {
      b.paint(bronze, { gloss: .25 }); b.box({ w: .92, h: .05, d: .84, ch: .015 });
      b.at({ y: .05 }, () => {
        // Trousers and shoes, weight on the left leg.
        boot(b, .1, -.03, .2, .2); boot(b, -.115, .1, -.22, .2);
        b.loft([ring({ x: .1, z: -.03, y: .06, rx: .062, rz: .078 }), ring({ x: .1, z: -.035, y: .09, rx: .059, rz: .072 }), ring({ x: .1, z: -.025, y: .3, rx: .062, rz: .068 }), ring({ x: .098, z: -.01, y: .5, rx: .07, rz: .077 }), ring({ x: .092, z: -.004, y: .75, rx: .086, rz: .094 }), ring({ x: .082, y: .96, rx: .095, rz: .108 })]);
        b.loft([ring({ x: -.115, z: .1, y: .06, rx: .062, rz: .078 }), ring({ x: -.114, z: .09, y: .09, rx: .059, rz: .072 }), ring({ x: -.11, z: .078, y: .3, rx: .062, rz: .068 }), ring({ x: -.104, z: .07, y: .5, rx: .071, rz: .078 }), ring({ x: -.094, z: .032, y: .75, rx: .086, rz: .094 }), ring({ x: -.082, y: .96, rx: .095, rz: .108 })]);
        // Waistcoat and jacket under the coat.
        b.loft([cloth(.86, .178, .128), cloth(.9, .184, .134), cloth(1.02, .168, .124), cloth(1.18, .184, .14, { front: 1.04 }), cloth(1.32, .196, .14, { front: 1.04 }), cloth(1.42, .18, .115), cloth(1.49, .1, .078), cloth(1.52, .066, .064)]);
        for (const y of [.97, 1.05, 1.13, 1.21]) b.ball({ r: .0105, y, z: table([[.9, .134], [1.02, .124], [1.18, .1456], [1.32, .1456]], y)[1] - .001, sz: .6, seg: 8, rows: 5 });
        // Shirt front and bow tie.
        b.at({ y: 1.445, z: .098, rx: -.45 }, () => { for (const s of [-1, 1]) b.at({ sx: s }, () => b.extrude([[.006, -.012], [.05, -.026], [.054, .026], [.006, .012]], .02)); b.box({ w: .02, h: .026, d: .028, y: -.013, ch: .005 }); });
        openCoat(b, [[.42, .365, .3, .7, .06], [.445, .372, .306, .68, .06], [.6, .325, .264, .56, .055], [.8, .272, .217, .46, .035], [1, .234, .176, .4, .015], [1.12, .234, .174, .4, .008], [1.26, .243, .178, .4, 0], [1.37, .246, .164, .42, 0], [1.44, .222, .138, .5, 0], [1.485, .16, .112, .62, 0], [1.51, .1, .09, .8, 0]]);
        for (const s of [-1, 1]) {
          b.at({ x: s * .088, y: 1.2, z: .166, ry: s * .42, rx: -.1, sx: s }, () => b.extrude([[-.012, -.03], [.03, .07], [.068, .16], [.04, .172], [.05, .235], [-.004, .25], [-.02, .12]], .018));
          b.at({ x: s * .205, y: .84, z: .13, ry: s * .85, rx: -.14 }, () => b.box({ w: .15, h: .08, d: .045, ch: .012 }));
        }
        b.loft([cloth(1.462, .13, .11, { z: -.012 }), cloth(1.5, .118, .102, { z: -.014 }), cloth(1.55, .088, .082, { z: -.02 }), cloth(1.545, .076, .07, { z: -.02 })]);
        b.loft([ring({ y: 1.49, rx: .07, rz: .07, z: -.008, n: 16 }), ring({ y: 1.61, rx: .067, rz: .07, z: -.008, n: 16 })]);
        b.at({ y: 1.568, z: .014, ry: -.2, rx: -.1, s: 1.16 }, () => head(b, { hair: .006, bald: .165 }));
        // Right hand on the cane.
        sleeve(b, [[-.17, 1.4, -.005], [-.236, 1.355, -.004], [-.292, 1.22, -.006], [-.325, 1.1, .02], [-.336, 1.03, .12], [-.342, .985, .215]], .09, .06);
        aim(b, [-.342, .985, .218], [-.02, -.35, 1], [.05, -1, -.3], () => hand(b, 1));
        b.tube([[-.352, .938, .318], [-.358, .5, .335], [-.364, 0, .352]], (t) => .02 - t * .005, 8); b.ball({ r: .038, x: -.352, y: .945, z: .318, sy: .8, seg: 12, rows: 7 });
        // Hat held low by its brim.
        sleeve(b, [[.17, 1.4, -.005], [.236, 1.355, -.004], [.29, 1.22, -.016], [.318, 1.09, -.022], [.33, .97, .03], [.334, .86, .085]], .09, .06);
        aim(b, [.334, .858, .087], [.02, -1, .35], [-1, 0, 0], () => hand(b, -1));
        b.at({ x: .385, y: .64, z: .15, rz: -1.42, ry: .12, s: 1.2 }, () => b.loft([[.1, .118, 0], [.146, .172, .014], [.15, .176, .02], [.146, .172, .026], [.1, .118, .02], [.097, .115, .05], [.091, .11, .1], [.078, .096, .126], [.05, .066, .128], [.02, .046, .108]].map(([rx, rz, y]) => ring({ y, rx, rz, n: 22 }))));
      });
    });
  });
  ctx.add('cohan', b, { cast: true });
  ctx.collide.box(S.x, S.z, 2.7, 2.7);
}

// ---------------------------------------------------------------- Recruiting station

function recruiting(ctx) {
  const b = new Builder(), R = RECRUIT, cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2, e = .16;
  const P = [[R.x0 + e, R.z1 - e], [R.x1 - e, R.z1 - e], [R.x1 - e, R.z0 + e], [R.x0 + e, R.z0 + e]], y0 = CURB + .2, y1 = 3.5;
  b.paint(PAL.concrete, { k: .9 }); b.box({ w: R.x1 - R.x0, h: .22, d: R.z1 - R.z0, x: cx, y: CURB, z: cz, ch: .03 });

  // Long sides: the flag in flat light panels.
  const star = []; for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .034 : .085; star.push([Math.cos(a) * r, Math.sin(a) * r]); }
  for (const w of [1, 3]) b.wall(P[w], P[(w + 1) % 4], (len) => {
    b.paint(PAL.soot, { gloss: .3 }); b.rect(0, y0, len, y1, 0);
    // One slab of light per stripe, one for the blue field: big flat shapes, deep gaps.
    const xa = .5, W = len - 1, ya = .74, H = 2.44, sh = H / 13, cw = W * .4, gap = .016;
    for (let s = 0; s < 13; s++) {
      const y = ya + H - (s + 1) * sh; b.paint(s % 2 ? PAL.white : PAL.red, { glow: s % 2 ? .45 : .62, gloss: .1 });
      tile(b, xa + (s < 7 ? cw + gap : 0), y + gap, xa + W, y + sh - gap, 0, .1, .02);
    }
    const cy = ya + H - 7 * sh, ch = 7 * sh;
    b.paint(PAL.navy, { glow: .7, gloss: .1 }); tile(b, xa, cy + gap, xa + cw - gap, cy + ch - gap, 0, .13, .025);
    b.paint(PAL.white, { glow: .55 });
    for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) { const x = xa + cw * (c + (r % 2 ? 1 : .5)) / 6, y = cy + ch * (r + 1) / 10; b.extrude(star.map((p) => [x + p[0] * 1.12, y + p[1] * 1.12]), .04, .14); }
    b.paint(PAL.white, { gloss: .15 }); // heavy frame round the field
    b.box({ w: len - .1, h: .2, d: .3, x: len / 2, y: ya - .24, z: .1, ch: .04 }); b.box({ w: len - .1, h: .2, d: .3, x: len / 2, y: ya + H + .03, z: .1, ch: .04 });
    for (const x of [.33, len - .33]) b.box({ w: .24, h: H + .2, d: .3, x, y: ya - .1, z: .1, ch: .04 });
  });
  // South end glazed.
  clad(b, P, [0], { y0, y1, floorH: 3.2, bayW: 1.7, pier: .14, spandrel: .3, recess: .1, wall: PAL.steel, span: PAL.slate, glass: [PAL.glass, PAL.glassTeal], frame: PAL.steel, mull: 0, bar: 2, lit: 0, gloss: .8, seed: 31 });
  // North end: steel wall, plain door, one window.
  b.wall(P[2], P[3], (len) => {
    b.paint(mix(PAL.steel, PAL.slate, .3), { gloss: .3 }); b.rect(0, y0, len, y1, 0);
    for (const [xa, xb] of [[.2, 1.15], [2.62, 3.3], [3.36, len - .2]]) { b.paint(PAL.steel, { gloss: .3 }); tile(b, xa, y0 + .08, xb, xb > 3 && xa > 2 ? 1.2 : 3.3, 0, .035, .015); }
    b.paint(PAL.glassTeal, { gloss: .85 }); tile(b, 2.68, 1.32, len - .28, 2.5, 0, .03, .012);
    b.paint(PAL.soot, { gloss: .25 }); for (const x of [1.24, 2.5]) b.box({ w: .1, h: 2.3, d: .14, x, y: y0, z: .04, ch: .015 }); b.box({ w: 1.36, h: .1, d: .14, x: 1.87, y: y0 + 2.24, z: .04, ch: .015 });
    b.paint(PAL.slate, { gloss: .3 }); b.box({ w: 1.14, h: 2.22, d: .07, x: 1.87, y: y0 + .01, z: .03, ch: .012 });
    b.paint(PAL.glass, { gloss: .8 }); tile(b, 1.55, 1.35, 2.19, 2.35, .066, .012, .008);
    b.paint(PAL.steel, { gloss: .7 }); b.tube([[2.33, 1.1, .07], [2.33, 1.1, .13], [2.33, 1.45, .13], [2.33, 1.45, .07]], .014, 8); b.box({ w: 1.04, h: .24, d: .012, x: 1.87, y: y0 + .08, z: .072, ch: .004 });
    b.paint(PAL.concrete); b.box({ w: 1.5, h: .2, d: .15, x: 1.87, y: CURB, z: .08, ch: .02 });
  });
  // Corner posts, flat roof, plant.
  b.paint(PAL.steel, { gloss: .45 }); for (const p of P) b.box({ w: .38, h: y1 - y0, d: .38, x: p[0], y: y0, z: p[1], ch: .03 });
  b.paint(PAL.steel, { gloss: .4 }); ledge(b, P, y1 - .02, .46, .5, .09); b.paint(PAL.slate); ledge(b, P, y1 + .43, .1, -.1, .03);
  b.paint(mix(PAL.steel, PAL.concrete, .5)); b.box({ w: 1.5, h: .75, d: 2.3, x: cx + .4, y: y1 + .5, z: cz + 2, ch: .05 }); b.box({ w: 1, h: .5, d: 1, x: cx - .7, y: y1 + .5, z: cz - 3, ch: .05 });
  b.paint(PAL.soot); b.cyl({ r: .5, h: .08, x: cx + .4, y: y1 + 1.24, z: cz + 2.4, seg: 16, ch: .02 });
  ctx.add('recruiting-station', b, { cast: true });
  ctx.collide.box(cx, cz, R.x1 - R.x0, R.z1 - R.z0);
}

export function build(ctx) {
  oneTimesSquare(ctx);
  twoTimesSquare(ctx);
  redSteps(ctx);
  duffy(ctx);
  cohan(ctx);
  recruiting(ctx);
}
