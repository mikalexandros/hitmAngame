// THE BRIEFING ROOM. One vaulted concrete room under the street, always the same, with six ways to show the target.
//
//   buildBunker(ctx) -> { group, origin, show(on), update(t,dt), marks, displays, door, material, solids, inside(p) }
//     marks.client[0..5], marks.door, marks.table, marks.players = { x, y, z, yaw }, counted from the room's origin
//     displays.<name>: place(slot 0..3), arm(kind, vague) loads the target with the device still dark, show(kind, vague), hide()
//       .focus = { pos, n, w, h, aim }: middle of the picture, the way it faces, its size, and aim = the spot where the target himself is to be seen: what somebody points at (room space)
//     bodies(chair) every solid thing in reach of an arm, for Actor.solids, with the display that stands there now; chair = the one somebody sits on, left out
//     free(x, z, r) is there room to stand   resolve(p, r) moves a walker { x, z } out of the furniture
//     door.set(open 0..1, wheel turns), door.day(0..1) daylight behind it
// Room space: x -4.3..4.3, z -5.2 (wall behind the table) .. 5.2 (steel door), floor y 0, vault crown y 4.0.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, ring, mix, rng } from '../kit.js';
import { PEOPLE } from '../people.js';
import { LOOKS } from './looks.js';
import { interior, mirrorFloor, renderInto, beam, dust, Actor, NOISE, SKIN, SHADE, CONCRETE, WOOD, RUSTY } from './room.js';

const PI = Math.PI, TAU = PI * 2, ORIGIN = [0, -400, 0];
const VW = 4.3, SP = 2.35, RISE = 1.65, Z0 = -5.2, Z1 = 5.2, DADO = 1.15;
const DOOR = { x: -1.55, w: 1.22, h: 2.12 }, TABLE = { x: 0, z: -.6, w: 3.8, d: 1.16, y: .76 };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const ceiling = (x) => SP + RISE * Math.sqrt(Math.max(0, 1 - (x / VW) ** 2));

/** Cross-section of the room: [x, y, inward nx, ny] for s 0..1, right wall up, over the vault, down the left wall. */
const HALF = (() => { const P = [[VW, 0]]; for (let i = 0; i <= 48; i++) { const a = PI * i / 48; P.push([VW * Math.cos(a), SP + RISE * Math.sin(a)]); } P.push([-VW, 0]); const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return { P, L, len: L[L.length - 1] }; })();
function section(s) {
  const d = clamp(s) * HALF.len; let i = 1; while (i < HALF.L.length - 1 && HALF.L[i] < d) i++;
  const a = HALF.P[i - 1], b = HALF.P[i], l = HALF.L[i] - HALF.L[i - 1], k = (d - HALF.L[i - 1]) / l;
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), -(b[1] - a[1]) / l, (b[0] - a[0]) / l];
}
/** Rounded rectangle, anticlockwise, bottom edge at y0. */
function rounded(w, h, r, n = 5, x = 0, y0 = -h / 2) {
  const o = []; for (const [cx, cy, a0] of [[w / 2 - r, h - r, 0], [-w / 2 + r, h - r, PI / 2], [-w / 2 + r, r, PI], [w / 2 - r, r, PI * 1.5]]) for (let i = 0; i <= n; i++) { const a = a0 + PI / 2 * i / n; o.push([x + cx + Math.cos(a) * r, y0 + cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
  return o;
}
/** Moulding that runs right round a closed outline: sec = [[outward, forward z], ...]. */
function moulding(b, path, sec) { const R = path.map(([x, y, nx, ny]) => sec.map(([o, z]) => [x + nx * o, y + ny * o, z])); R.push(R[0]); return b.loft(R, { capStart: false, capEnd: false, flat: true }); }
/** Rounded slab standing in the xy plane with eased edges, front at z1. */
function panel(b, path, z0, z1, ch = .012) {
  const mid = path.reduce((s, p) => [s[0] + p[0] / path.length, s[1] + p[1] / path.length], [0, 0]);
  const at = (z, q) => path.map(([x, y, nx, ny]) => [x - nx * q, y - ny * q, z]);
  b.loft([at(z0, 0), at(z1 - ch, 0)], { capStart: true, capEnd: false }); b.loft([at(z1 - ch, 0), at(z1, ch)], { capStart: false, capEnd: false, flat: true });
  const e = at(z1, ch); for (let i = 0; i < e.length; i++) { const j = (i + 1) % e.length; b.face([[mid[0], mid[1], z1], e[i], e[j]], [0, 0, 1]); }
  return b;
}

// ───────────────────────── the shell ─────────────────────────
function shell(b) {
  const r = rng(4107), green = mix(PAL.bottle, PAL.slate, .35), raw = PAL.concrete, warm = mix(PAL.concrete, PAL.sand, .16);
  // Along the room: one real board at a time, each cast a hair proud of the next and never quite the same tone.
  const n = 66, cut = DADO / HALF.len;
  for (let i = 0; i < n; i++) {
    const s0 = i / n, s1 = (i + 1) / n, A = section(s0), B = section(s1), mid = (s0 + s1) / 2, low = mid < cut || mid > 1 - cut, nx = (A[2] + B[2]) / 2, ny = (A[3] + B[3]) / 2;
    b.paint(PAL.ink, { k: .5 }).quad([A[0] - nx * .03, A[1] - ny * .03, Z0], [B[0] - nx * .03, B[1] - ny * .03, Z0], [B[0] - nx * .03, B[1] - ny * .03, Z1], [A[0] - nx * .03, A[1] - ny * .03, Z1], [nx, ny, 0]);
    let z = Z0 - r() * 2.1;
    while (z < Z1) {
      const z1 = z + 2.2 + r() * 1.3, a = Math.max(z, Z0), c = Math.min(z1, Z1), o = r() * .008; z = z1; if (c - a < .01) continue;
      if (low) b.paint(green, { glow: CONCRETE, gloss: .10, k: .60 + r() * .06 }); else b.paint(r() < .3 ? warm : raw, { glow: CONCRETE, k: .56 + r() * .20 });
      b.quad([A[0] + nx * o, A[1] + ny * o, a + .003], [B[0] + nx * o, B[1] + ny * o, a + .003], [B[0] + nx * o, B[1] + ny * o, c - .003], [A[0] + nx * o, A[1] + ny * o, c - .003], [nx, ny, 0]);
    }
  }
  // End walls, boards upright; the far one is left clean for whatever is shown on it.
  for (const [z, d] of [[Z0, 1], [Z1, -1]]) for (let i = 0; i < 48; i++) {
    const x0 = -VW + i * VW / 24, x1 = x0 + VW / 24, xm = (x0 + x1) / 2, top = Math.max(ceiling(x0), ceiling(x1)), hole = d < 0 && Math.abs(xm - DOOR.x) < DOOR.w / 2 + .06;
    const o = z + d * r() * .008, seg = (y0, y1, paint) => { if (y1 - y0 < .02) return; paint(); b.quad([x0 + .002, y0, o], [x1 - .002, y0, o], [x1 - .002, y1, o], [x0 + .002, y1, o], [0, 0, d]); };
    const c = r() < .3 ? warm : raw, k = .56 + r() * .20, join = 2.5 + r() * .5;
    if (!hole) seg(0, DADO, () => b.paint(green, { glow: CONCRETE, gloss: .10, k: .60 + k * .08 }));
    seg(hole ? DOOR.h + .02 : DADO, join, () => b.paint(c, { glow: CONCRETE, k })); seg(join + .004, top, () => b.paint(c, { glow: CONCRETE, k: k * (.92 + r() * .16) }));
  }
  // Paint line and skirting.
  const line = (f) => { for (const s of [1, -1]) b.at({ x: s * (VW - .005), ry: s > 0 ? -PI / 2 : PI / 2 }, () => f(Z1 - Z0, 0)); b.at({ z: Z0 + .005 }, () => f(VW * 2, 0)); b.at({ z: Z1 - .005, ry: PI }, () => { const a = -DOOR.x - DOOR.w / 2 - .1 + VW, c = VW + DOOR.x - DOOR.w / 2 - .1; f(a, -VW + a / 2); f(c, VW - c / 2); }); };
  b.paint(PAL.ochre, { k: .62, gloss: .08 }); line((l, x) => b.box({ w: l, h: .045, d: .012, x, y: DADO - .022, z: .006, ch: .003 }));
  b.paint(PAL.granite, { k: .42, glow: CONCRETE }); line((l, x) => b.box({ w: l, h: .13, d: .06, x, y: 0, z: .02, ch: .018 }));
  // Concrete ribs carry the vault and give the room its rhythm.
  for (const [z, w] of [[Z0 + .10, .26], [-2.62, .34], [1.46, .34], [Z1 - .10, .26]]) {
    const R = []; for (let i = 0; i <= 34; i++) { const [x, y, nx, ny] = section(i / 34), D = .17, p = (o, q) => [x + nx * o, y + ny * o, z + q]; R.push([p(-.02, -w / 2), p(D - .03, -w / 2), p(D, -w / 2 + .03), p(D, w / 2 - .03), p(D - .03, w / 2), p(-.02, w / 2)]); }
    b.paint(warm, { glow: CONCRETE, k: .62 }).loft(R, { flat: true, capStart: false, capEnd: false });
  }
  // Holes left by the shuttering ties.
  b.paint(PAL.ink, { k: .7 });
  for (const s of [.205, .33, .455, .545, .67, .795]) for (const z of [-3.9, -1.55, .35, 2.5, 3.75]) { const [x, y, nx, ny] = section(s), q = []; for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, u = Math.cos(a) * .02, v = Math.sin(a) * .02; q.push([x + nx * .011 - ny * u, y + ny * .011 + nx * u, z + v]); } b.face(q, [nx, ny, 0]); }
}

function services(b) {
  const zinc = mix(PAL.steel, PAL.slate, .35);
  // Air duct along the right haunch: folded tube in lengths, a flange at every joint, straps to the vault, two grilles.
  const L = Z1 - Z0, tube = (rad, z, l, seg = 20) => b.at({ x: 3.12, y: 3.02, z, rx: PI / 2 }, () => b.cyl({ r: rad, h: l, seg, ch: Math.min(.006, l * .3) }));
  for (let i = 0; i < 5; i++) { const z = Z0 + L * i / 5; b.paint(zinc, { gloss: .22, k: .62 + (i % 2) * .07 }); tube(.195, z, L / 5); b.paint(zinc, { gloss: .3, k: .85 }); tube(.225, z - .018, .036); }
  for (const z of [-3.6, -.6, 2.4, 4.2]) { b.paint(PAL.soot); b.at({ x: 3.12, y: 3.02, z }, () => { b.box({ w: .02, h: .52, d: .035, x: .19, y: 0, ch: .004 }); b.box({ w: .02, h: .75, d: .035, x: -.21, y: 0, ch: .004 }); b.box({ w: .42, h: .014, d: .035, x: -.01, y: -.215, ch: .004 }); }); }
  for (const z of [-1.9, 1.5]) b.at({ x: 2.965, y: 2.875, z, rz: .78 }, () => { // grille looks down at the table
    b.paint(PAL.ink).box({ w: .012, h: .16, d: .44, x: -.005, y: -.08, ch: .002 }); b.paint(zinc, { gloss: .2, k: .9 });
    for (const y of [-.095, .083]) b.box({ w: .02, h: .014, d: .47, x: -.012, y, ch: .003 }); for (let i = 0; i < 6; i++) b.at({ x: -.012, y: -.062 + i * .026, rz: .6 }, () => b.box({ w: .026, h: .004, d: .44, ch: .001 }));
  });
  // Ladder tray with cables along the left haunch; one bundle drops to the switchgear.
  const tx = -3.30, ty = 2.92;
  b.paint(zinc, { gloss: .15, k: .7 }); for (const x of [-.17, .17]) b.box({ w: .022, h: .07, d: L, x: tx + x, y: ty, z: 0, ch: .004 });
  for (let z = Z0 + .2; z < Z1; z += .42) b.box({ w: .34, h: .018, d: .03, x: tx, y: ty + .012, z, ch: .004 });
  for (const z of [-4.1, -1.2, 1.9, 4.4]) { b.paint(PAL.soot); b.box({ w: .02, h: .58, d: .03, x: tx + .185, y: ty, z, ch: .004 }); b.box({ w: .02, h: .28, d: .03, x: tx - .185, y: ty, z, ch: .004 }); }
  const rnd = rng(88);
  [[-.12, .024, PAL.ink], [-.065, .017, PAL.soot], [-.02, .013, PAL.oxblood], [.02, .017, PAL.soot], [.075, .026, PAL.ink], [.125, .013, PAL.umber]].forEach(([x, rad, c]) => { const P = []; for (let i = 0; i <= 26; i++) P.push([tx + x + (rnd() - .5) * .014, ty + .03 + rad + rnd() * .006, Z0 + L * i / 26]); b.paint(c, { gloss: .12 }).tube(P, rad, 6, { capStart: false, capEnd: false }); });
  for (let i = 0; i < 4; i++) b.paint(i % 2 ? PAL.soot : PAL.ink, { gloss: .12 }).tube([[tx - .1, ty + .05, 2.66 + i * .05], [tx - .32, ty + .02, 2.72 + i * .05], [-4.10, ty - .24, 2.76 + i * .05], [-4.225, 2.3, 2.76 + i * .05], [-4.225, 1.80, 2.76 + i * .05]], .013, 6);
  // Switchgear on the left wall: three grey doors of different size, levers, conduits to the floor.
  b.at({ x: -VW, z: 2.85, ry: PI / 2 }, () => {
    const box = (x, y, w, h, d, k) => { b.paint(mix(PAL.slate, PAL.steel, .35), { glow: RUSTY, gloss: .16, k }); b.box({ w, h, d, x, y, z: d / 2 + .01, ch: .014 }); b.paint(PAL.soot, { gloss: .3 }).box({ w: .014, h: .07, d: .03, x: x + w / 2 - .05, y: y + h / 2 - .03, z: d + .02, ch: .004 }); b.paint(mix(PAL.slate, PAL.ink, .5)); b.box({ w: w - .06, h: .006, d: .004, x, y: y + h - .05, z: d + .011 }); };
    box(-.02, 1.05, .62, .78, .17, .78); box(-.52, 1.22, .30, .44, .13, .66); box(.46, 1.28, .24, .34, .12, .9);
    b.paint(PAL.red, { gloss: .25, k: .6 }).at({ x: -.52, y: 1.46, z: .16, rz: -.5 }, () => b.box({ w: .035, h: .15, d: .035, ch: .01 }));
    b.paint(PAL.lamp, { glow: .9 }).at({ x: .46, y: 1.55, z: .134, rx: PI / 2 }, () => b.cyl({ r: .012, h: .008, seg: 10, ch: .002 }));
    b.paint(zinc, { gloss: .2, k: .75 }); for (const [x, y] of [[-.2, 1.05], [-.12, 1.05], [.14, 1.05], [-.52, 1.22]]) b.tube([[x, y + .02, .06], [x, .6, .06], [x, .1, .06]], .014, 7);
  });
  // Caged lamp above the door.
  b.at({ x: DOOR.x, y: 2.62, z: Z1, ry: PI }, () => { b.paint(PAL.soot, { gloss: .2 }).box({ w: .34, h: .15, d: .05, y: -.075, z: .025, ch: .02 }); b.paint(PAL.lamp, { glow: 1.0, k: .8 }).at({ z: .05, rx: PI / 2 }, () => b.loft([[0, 1], [.03, .98], [.06, .72], [.072, .3]].map(([y, k]) => ring({ y, rx: .13 * k, rz: .05 * k, n: 14, pow: 2.6 })), { capStart: false })); b.paint(PAL.soot); for (const x of [-.08, 0, .08]) b.tube([[x, -.062, .05], [x, -.055, .115], [x, .055, .115], [x, .062, .05]], .004, 5); });
  // Cold work light over the cabinets, right wall.
  b.at({ x: VW - .01, y: 2.18, z: -4.15, ry: -PI / 2 }, () => { b.paint(PAL.soot).box({ w: .95, h: .09, d: .06, y: -.045, z: .03, ch: .012 }); b.paint(mix(PAL.copper, PAL.white, .62), { glow: 1.3 }).at({ x: -.43, y: 0, z: .075, rz: -PI / 2 }, () => b.cyl({ r: .017, h: .86, seg: 10, ch: .004 })); });
  // Floor drain.
  b.at({ x: 2.2, z: 1.75 }, () => { b.paint(PAL.soot, { gloss: .3 }).cyl({ r: .15, h: .006, seg: 24, ch: .003 }); b.paint(PAL.ink, { k: .4 }); for (let i = -3; i <= 3; i++) b.box({ w: .018, h: .002, d: 2 * Math.sqrt(.0145 - (i * .034) ** 2 * 1.0), x: i * .034, y: .0062 }); });
}

// ───────────────────────── furniture ─────────────────────────
function table(b) {
  const { z, w, d, y } = TABLE;
  b.at({ z }, () => {
    const rows = [.235, .22, .24, .215, .225], sum = rows.reduce((a, c) => a + c, 0), oak = mix(PAL.umber, PAL.sand, .34); let at = -d / 2;
    rows.forEach((q, i) => { const k = q / sum * d; b.paint(i % 2 ? oak : mix(oak, PAL.rust, .16), { glow: WOOD, gloss: .30, k: .74 + (i * 37 % 11) * .022 }).box({ w: w - (i * 53 % 7) * .004, h: .052, d: k - .005, y: y - .052, z: at + k / 2, ch: .007 }); at += k; });
    const iron = mix(PAL.soot, PAL.slate, .3);
    b.paint(iron, { glow: RUSTY, gloss: .22 });
    for (const s of [1, -1]) {
      b.box({ w: .07, h: .05, d: d - .16, x: s * 1.42, y: y - .104, ch: .008 }); // bearer
      for (const q of [1, -1]) b.tube([[s * 1.42, y - .10, q * .30], [s * 1.46, .36, q * .39], [s * 1.50, .02, q * .47]], .024, 8);
      b.tube([[s * 1.46, .36, -.39], [s * 1.46, .36, .39]], .016, 7); for (const q of [1, -1]) b.box({ w: .09, h: .016, d: .09, x: s * 1.50, z: q * .47, ch: .005 });
      b.box({ w: .02, h: .062, d: d + .006, x: s * (w / 2 + .004), y: y - .056, ch: .004 }); // steel lipping, end grain hidden
    }
    b.tube([[-1.46, .36, 0], [1.46, .36, 0]], .016, 7); b.box({ w: 2.8, h: .045, d: .035, y: y - .099, z: -.20, ch: .006 }); b.box({ w: 2.8, h: .045, d: .035, y: y - .099, z: .36, ch: .006 });
  });
}
function chair(b, x, z, ry) {
  const tubeC = mix(PAL.steel, PAL.soot, .35), wood = mix(PAL.umber, PAL.rust, .34);
  b.at({ x, z, ry }, () => {
    b.paint(tubeC, { gloss: .45, k: .8 });
    for (const s of [1, -1]) { // one bent tube each side: front foot, seat rail, back post; the rear leg leans off it
      b.tube([[s * .205, .01, .215], [s * .200, .22, .205], [s * .195, .41, .19], [s * .193, .437, .155], [s * .19, .440, 0], [s * .188, .444, -.13], [s * .186, .475, -.185], [s * .180, .62, -.215], [s * .172, .80, -.250], [s * .150, .835, -.257]], .0115, 7);
      b.tube([[s * .190, .438, -.06], [s * .200, .22, -.165], [s * .208, .01, -.245]], .0115, 7);
    }
    b.tube([[-.151, .835, -.257], [0, .843, -.262], [.151, .835, -.257]], .0115, 7); b.tube([[-.200, .22, -.165], [.200, .22, -.165]], .008, 6);
    b.paint(wood, { gloss: .26, k: .85 });
    const seat = (y, k) => ring({ y, z: .0, rx: .205 * k, rz: .20 * k, n: 20, pow: 3.6, dy: (px, pz) => -.012 * Math.exp(-(px * px + pz * pz) * 60) + .004 * (pz / .2) });
    b.loft([seat(.452, .97), seat(.456, 1), seat(.464, 1), seat(.468, .97), seat(.4675, .55)]);
    const rest = (q, k) => Array.from({ length: 16 }, (_, i) => { const a = i / 16 * TAU, c = Math.cos(a), s = Math.sin(a), u = Math.sign(c) * Math.abs(c) ** .55 * .185 * k, v = Math.sign(s) * Math.abs(s) ** .55 * .075 * k; return [u, .73 + v, -.226 - v * .2 - .034 * (1 - (u / .185) ** 2) + q]; });
    b.loft([rest(0, .97), rest(.003, 1), rest(.011, 1), rest(.014, .97)]);
  });
}
/** Lamp shade hung or held at its rim, opening down: outside, rolled edge, bright inside, bulb. */
function shade(b, r, out) {
  b.paint(out, { gloss: .38, k: .8 }).loft([[r * .985, -.006], [r, .002], [r * .97, .012], [r * .62, r * .30], [r * .26, r * .50], [r * .20, r * .62], [r * .11, r * .73], [r * .06, r * .74]].map(([q, y]) => ring({ y, rx: q, n: 28 })), { capStart: false });
  // The lining: a second skin with its faces turned in, and the lip between the two.
  b.paint(PAL.cream, { glow: .55, k: .9 }); const P = [[r * .97, 0], [r * .60, r * .262], [r * .24, r * .43], [.012, r * .45]], n = 28;
  for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < n; j++) { const a = j / n * TAU, c = (j + 1) / n * TAU, q = (k, t) => [Math.cos(t) * P[k][0], P[k][1], Math.sin(t) * P[k][0]], m = (a + c) / 2; b.face([q(i, a), q(i, c), q(i + 1, c), q(i + 1, a)], [-Math.cos(m), -.6, -Math.sin(m)]); }
  b.paint(PAL.lamp, { glow: 2.6 }).ball({ r: r * .20, y: r * .17, sy: 1.15, seg: 14, rows: 8 }); b.paint(PAL.soot).cyl({ r: r * .10, h: r * .16, y: r * .32, seg: 10 });
}
function clutter(b) {
  const y = TABLE.y, paper = mix(PAL.cream, PAL.bone, .5), card = mix(PAL.sand, PAL.bone, .35);
  const sheet = (x, z, ry, w = .21, d = .297, h = .0016, c = paper, k = .8, y0 = y) => { b.paint(c, { k }).at({ x, z, ry, y: y0 }, () => b.box({ w, h, d, ch: .0004 })); };
  // Left of the table: the desk lamp's corner. Files, a loose sheet, a pencil.
  let at = y; [[-1.30, -.60, .10, .024, card, .78], [-1.292, -.592, -.05, .018, mix(PAL.oxblood, PAL.umber, .4), .95], [-1.305, -.605, .16, .028, card, .70], [-1.298, -.60, .02, .012, mix(PAL.bottle, PAL.slate, .3), .9]].forEach(([x, z, ry, h, c, k]) => { sheet(x, z, ry, .235, .315, h, c, k, at); sheet(x + .004, z, ry, .222, .302, .002, paper, .85, at + h * .5); at += h + .001; });
  sheet(-1.02, -.31, -.35); sheet(-1.05, -.27, -.18, .21, .297, .003); sheet(.22, -.20, .22, .15, .21, .009, mix(PAL.navy, PAL.ink, .3), 1);
  b.paint(PAL.ochre, { gloss: .2, k: .8 }).at({ x: .36, y: y + .004, z: -.19, ry: .5, rz: PI / 2 }, () => b.cyl({ r: .0036, h: .165, seg: 6 }));
  // Enamel mugs, used.
  for (const [x, z, a, c] of [[1.66, -.28, .6, PAL.cream], [-.66, -.13, 2.4, mix(PAL.navy, PAL.slate, .3)]]) b.at({ x, y, z, ry: a }, () => { b.paint(c, { gloss: .45, k: .8 }).lathe([[.036, 0], [.040, .004], [.042, .078], [.0435, .082], [.041, .082], [.0385, .076], [.037, .050]], 20); b.paint(mix(PAL.umber, PAL.ink, .55), { gloss: .6 }).cyl({ r: .0372, h: .002, y: .055, seg: 18 }); b.paint(c, { gloss: .4, k: .75 }).tube([[.040, .066, 0], [.062, .068, 0], [.072, .050, 0], [.066, .028, 0], [.041, .018, 0]], .0045, 6); });
  // Portable radio and its short aerial, lying by the lamp.
  b.at({ x: -1.72, y, z: -.36, ry: .4 }, () => { b.paint(PAL.soot, { gloss: .18 }).box({ w: .068, h: .036, d: .155, ch: .009 }); b.paint(PAL.ink).box({ w: .044, h: .002, d: .046, y: .0355, z: .028, ch: .0008 }); b.tube([[.022, .018, -.076], [.022, .018, -.16], [.022, .014, -.205]], (t) => .0055 - t * .002, 7); });
  // Case on the floor beside the table, handle up.
  b.at({ x: 2.42, z: -.42, ry: 1.42 }, () => { b.paint(mix(PAL.umber, PAL.ink, .45), { gloss: .24, k: 1.1 }).box({ w: .47, h: .34, d: .115, y: .008, ch: .016 }); b.paint(PAL.steel, { gloss: .5, k: .7 }); b.box({ w: .474, h: .336, d: .006, y: .010, ch: .002 }); for (const s of [1, -1]) b.box({ w: .035, h: .03, d: .012, x: s * .13, y: .295, z: .06, ch: .004 }); b.paint(PAL.ink, { gloss: .2 }).tube([[-.07, .346, 0], [-.062, .375, 0], [0, .384, 0], [.062, .375, 0], [.07, .346, 0]], .010, 8); });
  // Shelves in the back left corner.
  b.at({ x: -3.98, z: -4.12 }, () => {
    const steel = mix(PAL.slate, PAL.bottle, .25); b.paint(steel, { glow: RUSTY, gloss: .15, k: .72 });
    for (const sx of [-.235, .235]) for (const sz of [-.77, 0, .77]) b.box({ w: .04, h: 2.02, d: .04, x: sx, z: sz, ch: .005 });
    const Y = [.14, .66, 1.18, 1.70]; for (const h of Y) b.box({ w: .49, h: .03, d: 1.62, y: h, ch: .005 });
    b.box({ w: .012, h: .035, d: 1.75, x: -.24, y: .9, ch: .003 });
    const can = (z, c, k) => b.at({ x: 0, y: Y[0] + .03, z }, () => { b.paint(c, { gloss: .22, k }).box({ w: .33, h: .40, d: .155, ch: .032 }); b.paint(c, { gloss: .22, k: k * .8 }); b.box({ w: .25, h: .03, d: .16, y: .19, ch: .012 }); for (const q of [-.045, 0, .045]) b.tube([[-.075, .395, q], [-.05, .435, q], [.05, .435, q], [.075, .395, q]], .009, 6); b.cyl({ r: .028, h: .035, x: .115, y: .392, seg: 12, ch: .005 }); });
    can(-.60, PAL.bottle, .95); can(-.41, PAL.bottle, .85); can(-.20, mix(PAL.oxblood, PAL.umber, .3), 1);
    const crate = (z, yy, w, h, d) => { b.paint(mix(PAL.sand, PAL.umber, .45), { gloss: .04, k: .72 }).box({ w, h, d, y: yy, z, ch: .008 }); b.paint(mix(PAL.sand, PAL.umber, .6), { k: .7 }); for (const q of [-1, 1]) b.box({ w: w + .02, h: .05, d: d + .02, y: yy + (q > 0 ? h - .07 : .02), z, ch: .005 }); b.paint(PAL.ink).box({ w: .012, h: .018, d: .09, x: w / 2 + .012, y: yy + h * .5, z, ch: .004 }); };
    crate(.36, Y[0] + .03, .38, .34, .62);
    // Archive boxes: a run of four, a gap where one has been taken out, and the fifth on its side.
    [[-.67, .84], [-.54, .76], [-.41, .88], [-.28, .80]].forEach(([z, k], i) => { b.paint(i % 2 ? card : mix(PAL.slate, PAL.bone, .35), { k: k * .8 }).box({ w: .33, h: .335, d: .115, y: Y[1] + .03, z, ch: .005 }); b.paint(paper, { k: .85 }).box({ w: .003, h: .09, d: .07, x: .166, y: Y[1] + .20, z, ch: .001 }); });
    b.paint(card, { k: .62 }).box({ w: .33, h: .115, d: .335, y: Y[1] + .03, z: .34, ch: .005 }); b.paint(mix(PAL.slate, PAL.bone, .3), { k: .7 }).box({ w: .31, h: .10, d: .30, y: Y[1] + .147, z: .35, ch: .005 });
    // Coil of cable, a lantern, a row of tins.
    for (let i = 0; i < 4; i++) { const g = []; for (let j = 0; j <= 18; j++) { const a = j / 18 * TAU; g.push([Math.cos(a) * (.145 + (i % 2) * .008), Y[2] + .052 + i * .024, -.52 + Math.sin(a) * (.150 - (i % 2) * .006)]); } b.paint(PAL.ink, { gloss: .15, k: 1.2 }).tube(g, .0125, 6, { capStart: false, capEnd: false }); }
    b.at({ x: .02, y: Y[2] + .03, z: -.12 }, () => { b.paint(PAL.ochre, { gloss: .25, k: .6 }).lathe([[.07, 0], [.075, .01], [.075, .05], [.045, .065]], 16); b.paint(PAL.glassDark, { gloss: .7 }).lathe([[.045, .065], [.052, .10], [.050, .155], [.043, .18]], 16); b.paint(PAL.ochre, { gloss: .25, k: .55 }).lathe([[.05, .18], [.055, .19], [.03, .225], [.012, .235]], 16); b.paint(PAL.soot).tube([[-.055, .19, 0], [-.05, .26, 0], [0, .285, 0], [.05, .26, 0], [.055, .19, 0]], .003, 5); });
    [[.18, .11], [.29, .11], [.40, .14], [.53, .09]].forEach(([z, h], i) => { b.paint(i === 2 ? mix(PAL.oxblood, PAL.rust, .3) : mix(PAL.steel, PAL.bone, .2), { gloss: .35, k: .68 }).cyl({ r: .046, h, x: .06, y: Y[2] + .03, z, seg: 16, ch: .003 }); });
    crate(-.38, Y[3] + .03, .36, .20, .5); b.paint(mix(PAL.bottle, PAL.umber, .35), { k: .8 }); b.loft([[0, 1], [.05, 1.06], [.13, 1], [.18, .8]].map(([q, k]) => ring({ y: Y[3] + .03 + q, z: .36, rx: .18 * k, rz: .30 * k, n: 18, pow: 2.8 }))); // rolled blanket bag
  });
  // Two filing cabinets, back right; one drawer not quite shut.
  for (const [x, k, open] of [[3.30, .74, 2], [3.79, .66, -1]]) b.at({ x, z: -4.84 }, () => { const c = mix(PAL.bottle, PAL.slate, .55); b.paint(c, { glow: RUSTY, gloss: .22, k }).box({ w: .47, h: 1.32, d: .60, ch: .008 }); for (let i = 0; i < 4; i++) { const o = i === open ? .05 : .006, yy = .06 + i * .312; b.paint(c, { glow: RUSTY, gloss: .24, k: k * 1.14 }).box({ w: .43, h: .295, d: .02 + o, y: yy, z: .30 + o / 2, ch: .006 }); b.paint(PAL.steel, { gloss: .5, k: .75 }).box({ w: .13, h: .018, d: .022, y: yy + .115, z: .322 + o, ch: .005 }); b.paint(paper, { k: .8 }).box({ w: .075, h: .034, d: .004, y: yy + .185, z: .312 + o, ch: .001 }); } });
  // Lockers by the door end, right wall.
  b.at({ x: VW - .26, z: 3.95, ry: -PI / 2 }, () => { const c = mix(PAL.slate, PAL.navy, .3); for (let i = 0; i < 3; i++) { const x = -.62 + i * .41; b.paint(c, { glow: RUSTY, gloss: .2, k: .8 - i * .05 }).box({ w: .40, h: 1.92, d: .48, x, y: .08, ch: .008 }); b.paint(c, { glow: RUSTY, gloss: .22, k: .98 - i * .05 }).box({ w: .365, h: 1.84, d: .02, x, y: .12, z: .245, ch: .006 }); b.paint(PAL.ink); for (let j = 0; j < 5; j++) b.box({ w: .16, h: .008, d: .004, x, y: 1.70 + j * .03, z: .2555 }); b.paint(PAL.steel, { gloss: .5, k: .7 }).box({ w: .018, h: .10, d: .02, x: x + .135, y: 1.02, z: .265, ch: .005 }); } b.paint(PAL.soot).box({ w: 1.2, h: .08, d: .42, x: -.21, ch: .004 }); });
  // The vault sweats: a zinc bucket stands where it drips.
  b.at({ x: 1.72, z: 3.25 }, () => { b.paint(PAL.steel, { gloss: .4, k: .62 }).lathe([[.105, 0], [.11, .006], [.140, .245], [.148, .25], [.148, .262], [.138, .258], [.120, .10]], 24); b.paint(PAL.glassDark, { gloss: .9 }).cyl({ r: .127, h: .004, y: .155, seg: 22 }); b.paint(PAL.soot).tube([[-.145, .24, 0], [-.155, .13, .05], [-.09, .035, .125], [0, .015, .155], [.09, .035, .125], [.155, .13, .05], [.145, .24, 0]], .004, 5); });
  // Extinguisher beside the door.
  b.at({ x: -.55, z: Z1 - .13, y: .42 }, () => { b.paint(PAL.red, { gloss: .4, k: .55 }).lathe([[.02, 0], [.068, .012], [.072, .04], [.072, .40], [.055, .45], [.022, .475]], 20); b.paint(PAL.ink, { gloss: .3 }).cyl({ r: .018, h: .05, y: .475, seg: 10 }); b.box({ w: .02, h: .018, d: .12, y: .52, z: -.045, ch: .005 }); b.tube([[0, .50, -.03], [.07, .47, -.05], [.095, .30, -.045], [.085, .14, -.04]], .009, 7); b.box({ w: .17, h: .03, d: .02, y: .30, z: .072, ch: .004 }); });
}

// ───────────────────────── the steel door ─────────────────────────
function doorFrame(b) {
  const steel = mix(PAL.slate, PAL.steel, .3), P = rounded(DOOR.w, DOOR.h, .20, 6, DOOR.x, .02);
  b.paint(steel, { glow: RUSTY, gloss: .26, k: .74 }); moulding(b, P, [[-.02, Z1 + .16], [-.02, Z1 - .02], [.0, Z1 - .045], [.10, Z1 - .045], [.13, Z1 - .015], [.13, Z1 + .16]]);
  b.paint(PAL.steel, { gloss: .4, k: .7 }); for (let i = 0; i < P.length; i += 2) { const [x, y, nx, ny] = P[i]; if (y > .1) b.at({ x: x + nx * .062, y: y + ny * .062, z: Z1 - .045, rx: -PI / 2 }, () => b.lathe([[.014, 0], [.013, .006], [.007, .011]], 8)); }
  b.box({ w: DOOR.w - .3, h: .014, d: .2, x: DOOR.x, y: .012, z: Z1 + .04, ch: .004 }); // threshold plate
  // Passage beyond.
  const a = DOOR.x - .85, c = DOOR.x + .85, z0 = Z1 + .1, z1 = Z1 + 3.4;
  b.paint(PAL.concrete, { glow: CONCRETE, k: .55 }); b.quad([a, 0, z0], [a, 0, z1], [a, 2.5, z1], [a, 2.5, z0], [1, 0, 0]); b.quad([c, 0, z0], [c, 0, z1], [c, 2.5, z1], [c, 2.5, z0], [-1, 0, 0]); b.quad([a, 2.5, z0], [c, 2.5, z0], [c, 2.5, z1], [a, 2.5, z1], [0, -1, 0]);
  b.paint(PAL.granite, { glow: CONCRETE, gloss: .12, k: .5 }).quad([a, 0, z0], [c, 0, z0], [c, 0, z1], [a, 0, z1], [0, 1, 0]);
}
/** Leaf modelled with its hinge at x 0, reaching to +x, room side toward -z. */
function doorLeaf(b) {
  const steel = mix(PAL.slate, PAL.bottle, .22), w = DOOR.w - .05, h = DOOR.h - .05;
  b.at({ x: w / 2, ry: PI }, () => {
    b.paint(steel, { glow: RUSTY, gloss: .24, k: .74 }); panel(b, rounded(w, h, .18, 6, 0, .045), -.07, .07, .016);
    b.paint(steel, { glow: RUSTY, gloss: .24, k: .60 }); panel(b, rounded(w - .26, h - .26, .10, 4, 0, .175), .06, .078, .006); // sunk field, framed by a pressed rib
    b.paint(steel, { glow: RUSTY, gloss: .28, k: .92 }); moulding(b, rounded(w - .26, h - .26, .10, 4, 0, .175), [[-.02, .070], [-.014, .092], [.014, .092], [.020, .070]]);
    for (const y of [.56, 1.68]) b.box({ w: w - .30, h: .05, d: .026, y: y - .025, z: .086, ch: .009 }); // stiffeners
    b.paint(PAL.steel, { gloss: .45, k: .66 });
    for (const y of [.40, 1.10, 1.80]) for (const s of [-1, 1]) { b.box({ w: .15, h: .058, d: .035, x: s * (w / 2 - .07), y, z: .095, ch: .010 }); b.at({ x: s * (w / 2 - .115), y: y + .029, z: .11, rx: PI / 2 }, () => b.lathe([[.018, 0], [.017, .012], [.008, .017]], 10)); } // dogs
    for (const y of [.40, 1.10, 1.80]) b.tube([[-(w / 2 - .14), y + .029, .098], [-.10, lerp(y + .029, 1.13, .72), .098], [0, 1.13, .098]], .010, 6), b.tube([[w / 2 - .14, y + .029, .098], [.10, lerp(y + .029, 1.13, .72), .098], [0, 1.13, .098]], .010, 6);
    b.at({ y: 1.13, z: .07, rx: PI / 2 }, () => b.lathe([[.115, 0], [.115, .03], [.10, .042], [.055, .05], [.050, .10]], 26));
    for (const y of [.34, 1.72]) b.at({ x: w / 2 + .012, y, z: .055 }, () => { b.cyl({ r: .032, h: .20, seg: 14, ch: .006 }); b.box({ w: .20, h: .11, d: .022, x: -.10, y: .045, z: .026, ch: .008 }); }); // hinges
  });
}
function wheel(b) {
  const g = []; for (let i = 0; i <= 32; i++) { const a = i / 32 * TAU; g.push([Math.cos(a) * .185, Math.sin(a) * .185, .02]); }
  b.paint(mix(PAL.oxblood, PAL.red, .35), { gloss: .34, k: .85 }).tube(g, .0165, 9, { capStart: false, capEnd: false });
  for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + .3; b.tube([[Math.cos(a) * .03, Math.sin(a) * .03, .002], [Math.cos(a) * .10, Math.sin(a) * .10, .006], [Math.cos(a) * .180, Math.sin(a) * .180, .02]], (t) => .0125 - t * .003, 7); }
  b.paint(PAL.steel, { gloss: .5, k: .7 }).at({ rx: PI / 2, z: -.012 }, () => b.lathe([[.045, 0], [.045, .022], [.034, .036], [.012, .040]], 18));
}

// ───────────────────────── the target on film: a tiny stage that is only ever seen through a lens ─────────────────────────
const HOLD = 2.3; // seconds each view stays on a screen
const personOf = (kind) => PEOPLE[kind] || PEOPLE[String(kind).split('#')[0]] || PEOPLE.man;
// Lens positions round a target who stands at 0 and faces +z: [position, looks at, angle, clip]
const VIEW = {
  front: [[.95, 1.50, 4.6], [.10, 1.08, 0], 27, 'walk'], face: [[.62, 1.64, 2.5], [.02, 1.56, 0], 15, 'look'], side: [[4.7, 1.30, .9], [0, .98, .12], 27, 'walk'], high: [[-3.1, 4.9, 5.2], [0, .92, 0], 21, 'walk'],
  back: [[-1.15, 1.62, -3.9], [.05, 1.10, 0], 27, 'walk'], legs: [[1.5, .42, 2.9], [0, .46, 0], 24, 'walk'], wait: [[-1.5, 1.45, 4.0], [.12, 1.12, 0], 25, 'look'], far: [[2.6, 1.9, 9.5], [-.35, 1.10, 0], 14, 'walk'], over: [[.35, 2.6, -3.2], [-.05, 1.30, 0], 24, 'look'],
  head: [[.30, 1.60, 2.6], [0, 1.58, 0], 9, 'walk'], body: [[-1.2, 1.25, 2.6], [0, 1.18, 0], 17, 'walk'], feet: [[1.1, .32, 2.2], [0, .20, 0], 16, 'walk'],
  // The careful ones: each shows something you could pick out in a crowd, and none of them the face. From behind, past the ear, cut off at the collar, down the coat.
  nape: [[1.05, 1.74, -1.75], [0, 1.53, 0], 19, 'walk'], temple: [[2.25, 1.66, -1.15], [0, 1.56, 0], 13, 'walk'], rear: [[-1.55, 1.52, -2.35], [0, 1.24, 0], 24, 'walk'], torso: [[.80, 1.28, 2.7], [0, 1.06, 0], 17, 'walk'], hip: [[.95, 1.0, 2.9], [0, .84, 0], 19, 'walk'],
};
// What people would call out about somebody (the tags in looks.js), and the picture that shows it best, strongest signs first.
const CLUES = [
  [/headscarf|headband|turban|beanie|beret|peaked|\bcap\b|\bhat\b/, 'nape'], [/backpack|guitar|\bhood|ponytail|braid|long .*hair/, 'rear'], [/umbrella|walking stick|\bbag\b|handbag|camera|tool belt|skirt|dress/, 'hip'], [/scarf|\btie\b|roll-neck|apron|stethoscope|vest|waistcoat|jumper|scrubs|cardigan|college/, 'torso'], [/headphones|\bbun\b|topknot|quiff|cornrows|locs|flat-top|side parting|curly|shaved|\bbald\b/, 'nape'],
  [/trainers|boots/, 'feet'], [/glasses|beard|moustache/, 'temple'], [/\bbob\b|\bhair\b/, 'nape'], [/jeans|tights/, 'feet'], [/belted|suit/, 'torso'],
];
/** Three different pictures in which this person can be told from others, best first; filled up with what everybody has. */
function cluesOf(kind) {
  const tags = ((LOOKS[kind] && LOOKS[kind].tags) || []).join(', '), o = []; for (const [re, view] of CLUES) if (re.test(tags) && !o.includes(view)) o.push(view);
  for (const v of ['nape', 'torso', 'feet']) if (!o.includes(v)) o.push(v); return o.slice(0, 3);
}
export class Studio {
  constructor(low) {
    this.g = new THREE.Group(); this.low = low; this.actor = null; this.person = null; this.scroll = 0; this.time = 0; this.fresh = false; this.vague = 0; this.list = ['front']; this.details = ['feet', 'body', 'head']; this.clues = []; this.turn = 0;
    this.mat = interior({ ambient: mix(PAL.navy, PAL.slate, .5), ambientPower: .75, haze: .004, lamps: [
      { pos: [2.6, 4.2, 3.6], color: mix(PAL.tkts, PAL.white, .52), power: 9, range: 16 }, { pos: [-3.6, 3.2, 2.6], color: mix(PAL.glassBlue, PAL.white, .30), power: 8, range: 16 },
      { pos: [-1.6, 3.6, -4.0], color: PAL.lamp, power: 14, range: 16 }, { pos: [1.4, 2.2, 5.2], color: PAL.white, power: 3.6, range: 14 }] });
    const f = new Builder(); f.paint(PAL.asphalt, { k: .32, gloss: .55 }); const P = []; for (let i = 0; i < 28; i++) P.push([Math.cos(i / 28 * TAU) * 26, 0, Math.sin(i / 28 * TAU) * 26]); f.face(P, [0, 1, 0]); this.g.add(new THREE.Mesh(f.geometry(), this.mat));
    // Evening beyond the depth of field: soft discs of sign light in a street that slides past as the target walks.
    const q = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.dots = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScroll: { value: 0 }, uCol: { value: [mix(PAL.tkts, PAL.white, .25), mix(PAL.glassBlue, PAL.white, .22), PAL.lamp, PAL.cab, mix(PAL.copper, PAL.white, .2), PAL.cream].map((c) => new THREE.Color(c)) } },
      vertexShader: `uniform float uScroll; uniform vec3 uCol[6]; varying vec2 vQ; varying vec3 vC; float h(float n){ return fract(sin(n*91.17)*4375.85); }
void main(){ float i=float(gl_InstanceID)+1., a=h(i), b=h(i+37.), c=h(i+71.), d=h(i+113.), e=h(i+151.);
  vec3 p=vec3((a<.5?-1.:1.)*(4.6+9.*b), .35+pow(c,1.7)*10., mod(d*52.-uScroll,52.)-26.);
  vec4 v=viewMatrix*vec4(p,1.); float s=(.16+.55*e*e)*clamp(-v.z*.13,.5,2.2); v.xy+=position.xy*s*2.; gl_Position=projectionMatrix*v; vQ=position.xy*2.;
  int k=int(h(i+7.)*5.99); vC=uCol[k]*(.22+.7*h(i+19.))*(1.-smoothstep(20.,26.,abs(p.z)))*smoothstep(2.,6.,-v.z)*smoothstep(3.2,5.5,length(p.xz)); }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC; void main(){ float r=length(vQ); gl_FragColor=vec4(vC*(1.-smoothstep(.72,1.,r))*(.55+.45*smoothstep(.2,.9,r)),1.); }`,
    }), low ? 70 : 120); q.frustumCulled = false; this.g.add(q);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { a: { value: new THREE.Color(mix(PAL.navy, PAL.ink, .35)) }, b: { value: new THREE.Color(mix(PAL.oxblood, PAL.navy, .55)) } }, vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: `uniform vec3 a,b; varying vec3 vP; void main(){ gl_FragColor=vec4(mix(b,a,smoothstep(-.05,.35,vP.y))*.8,1.); }` })); sky.renderOrder = -1; this.g.add(sky);
    this.cam = new THREE.PerspectiveCamera(27, 1.6, .3, 90); this.look = new THREE.Vector3();
    const rt = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    this.feed = low ? rt(640, 384) : rt(1152, 672); this.crops = low ? rt(192, 432) : rt(384, 864); this.aspect = 1.6; this.wantCrops = false; this.crop = 0;
    this.shots = Array.from({ length: 5 }, () => rt(low ? 256 : 448, low ? 256 : 448));
  }
  target(kind, vague) {
    const p = personOf(kind); this.vague = vague;
    if (p !== this.person) { if (this.actor) this.actor.remove(); this.person = p; this.actor = new Actor(this.g, p, { like: this.mat }); }
    // Vague is a matter of where the lens stood, not of fog: the coat, the hair, the bag can be read, the face cannot.
    const c = this.clues = cluesOf(kind); this.list = vague > .66 ? ['back', c[0], c[1], 'over'] : vague > .33 ? ['far', c[0], 'back', c[1]] : ['front', 'face', 'side', 'high'];
    this.details = vague > .33 ? ['feet', c.find((v) => v !== 'nape' && v !== 'feet') || 'torso', c.includes('temple') ? 'temple' : 'nape'] : ['feet', 'body', 'head'];
    this.time = 0; this.cut = -1; this.crop = 0; this.all = true;
  }
  /** From the top, for whoever is about to watch: a moment of the last picture while the device warms up, then the best ones. */
  rewind() { this.time = -HOLD; this.cut = -1; }
  aim(name, aspect, drift = 0) {
    const [p, l, f] = VIEW[name], H = this.actor.height / 1.78, c = this.cam, t = this.time; c.fov = f; c.aspect = aspect; c.updateProjectionMatrix();
    c.position.set(p[0] + Math.sin(t * .43) * .10 * drift, p[1] * H + Math.sin(t * .61 + 1) * .04 * drift, p[2] + Math.sin(t * .31 + 2) * .16 * drift); this.look.set(l[0] + Math.sin(t * .52 + 3) * .03 * drift, l[1] * H + Math.sin(t * .37) * .02 * drift, l[2]); c.lookAt(this.look); c.updateMatrixWorld();
  }
  update(dt) {
    if (!this.actor) return; this.time += dt; const n = this.list.length, cut = ((Math.floor(this.time / HOLD) % n) + n) % n;
    if (cut !== this.cut) { this.cut = cut; const want = VIEW[this.list[cut]][3]; this.actor.play(this.actor.has(want) ? want : 'stand', { fade: 0, at: .3 }); }
    this.actor.update(dt); const w = this.person; if (this.actor.clip === 'walk') this.scroll += dt * (w.stride || 1.4) / w.clips.walk.dur; this.dots.uniforms.uScroll.value = this.scroll % 52; this.fresh = true;
  }
  /** Called while the room is being drawn, the first time a screen comes up in a frame. */
  film(renderer) {
    if (!this.fresh || !this.actor) return; this.fresh = false;
    this.aim(this.list[this.cut], this.aspect, 1); renderInto(renderer, this.feed, this.g, this.cam);
    if (this.wantCrops) for (let n = this.all ? 3 : 1; n > 0; n--) { // one of the three details per frame
      const i = this.crop = (this.crop + 1) % 3, r = this.crops, h = r.height / 3; r.viewport.set(0, h * i, r.width, h); r.scissor.set(0, h * i, r.width, h); r.scissorTest = true;
      this.aim(this.details[i], r.width / h, .4); renderInto(renderer, r, this.g, this.cam);
    }
    this.all = false;
  }
  still(renderer, i, view, clip, at, aspect) {
    const a = this.actor; a.play(a.has(clip) ? clip : 'stand', { fade: 0, at }); a.update(0); this.dots.uniforms.uScroll.value = i * 9.7 + 3; this.time = i * 3.1; this.aim(view, aspect, 1); renderInto(renderer, this.shots[i], this.g, this.cam);
  }
}

// ───────────────────────── screens ─────────────────────────
/** kind: WALL (large, with three details beside the picture), FLAT, TUBE, FILM (light thrown on concrete). */
function screen(kind, studio, room, extra = {}) {
  const film = kind === 'FILM', ru = room.uniforms;
  return new THREE.ShaderMaterial({
    transparent: film, depthWrite: !film, blending: film ? THREE.AdditiveBlending : THREE.NormalBlending, defines: { [kind]: '', SLABS: film ? ru.slabs.value.length : 0, FIGS: film ? ru.figures.value.length : 0 },
    uniforms: { feed: { value: studio.feed.texture }, crops: { value: studio.crops.texture }, on: { value: 0 }, vague: { value: 0 }, uTime: ru.uTime, uOrigin: ru.uOrigin, slabs: ru.slabs, slabY: ru.slabY, figures: ru.figures, lens: { value: new THREE.Vector3() }, tint: { value: new THREE.Color(mix(PAL.copper, PAL.cream, .55)) }, ...extra },
    vertexShader: `varying vec2 vQ; varying vec3 vP; varying vec3 vN; void main(){ vQ=uv; vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `uniform sampler2D feed,crops; uniform float on,vague,uTime; uniform vec3 uOrigin,lens,tint; varying vec2 vQ; varying vec3 vP; varying vec3 vN; ${NOISE} ${SHADE}
vec3 pic(vec2 q,float b){ return texture2D(feed,q,b).rgb; }
vec3 soft(vec2 q,float r){ if(r<.0005) return pic(q,0.); float b=r*95.; vec3 c=pic(q,b)*2.; for(int i=0;i<8;i++){ float a=float(i)*.785+.3; c+=pic(q+vec2(cos(a),sin(a)*1.6)*r*(i%2==0?1.:.55),b); } return c*.1; }
float edge(vec2 q,vec2 h,float r,float w){ vec2 d=abs(q)-h+r; return 1.-smoothstep(-w,w,length(max(d,0.))+min(max(d.x,d.y),0.)-r); }
void main(){
  vec2 q=vQ; vec3 c=vec3(0.); vec3 V=normalize(cameraPosition-vP); float t=mod(uTime,3600.), blur=vague*.0085;
#ifdef WALL
  // The picture, and beside it three details held still by thin dark gutters.
  vec2 m=q*vec2(2.3,1.3), w=fwidth(m); float a=edge(m-vec2(.86,.65),vec2(.83,.615),.012,w.x);
  c=soft((m-vec2(.03,.035))/vec2(1.66,1.23),blur)*a;
  for(int i=0;i<3;i++){ vec2 o=vec2(1.995,.2345+float(i)*.4155), h=vec2(.275,.1995); float k=edge(m-o,h,.012,w.x), s=smoothstep(.25+.2*float(2-i),.45+.2*float(2-i),on); vec2 u=clamp((m-o)/h*.5+.5,.004,.996); c+=texture2D(crops,vec2(u.x,(u.y+float(i))/3.),vague*1.9).rgb*k*s; }
  c=c*1.15+tint*.006; c*=smoothstep(0.,.35,on);
#endif
#ifdef FLAT
  c=soft(q,blur)*1.1; c=mix(c,vec3(dot(c,vec3(.3,.6,.1))),.25)*mix(vec3(1.),tint*1.5,.18);
  c*=.93+.07*sin(q.y*900.)*(1.-smoothstep(.3,1.2,fwidth(q.y*143.))); c*=smoothstep(0.,1.,on)*edge(q-.5,vec2(.5),.0,.004);
#endif
#ifdef TUBE
  // Valve set: the glass bends the picture, the signal rolls slowly and pulls sideways where the bar passes.
  vec2 k=q*2.-1.; k*=1.+dot(k,k)*.045; float open=smoothstep(0.,.55,on), line=smoothstep(.35,1.,on); vec2 u=k; u.y/=mix(.012,1.,line*line); u.x/=mix(.25,1.,open);
  float inside=edge(k*vec2(.5,.5),vec2(.485,.48),.085,.006)*step(abs(u.y),1.)*step(abs(u.x),1.);
  float bar=fract(q.y*.8-t*.045), pull=exp(-pow((bar-.5)*9.,2.)); u.x+=pull*.035*(.6+.4*sin(t*.7))+(rNoise(vec2(u.y*30.,t*2.2))-.5)*.006; u.y+=smoothstep(.0,1.,sin(t*.21)*.5+.5)*.02;
  vec2 f=u*.5+.5; vec3 g=soft(f,.0028+blur*.8); float l=dot(g,vec3(.32,.56,.12)), gh=dot(soft(f-vec2(.022,0.),.004),vec3(.32,.56,.12));
  l=pow(max(l+gh*.22,0.),.8); float ln=f.y*236.; l*=1.-.24*(.5+.5*cos(ln*6.283))*(1.-smoothstep(.25,.7,fwidth(ln))); l*=.86+pull*.34; l+=(rNoise(f*vec2(420.,236.)+floor(t*14.)*vec2(17.,31.))-.5)*.05;
  c=mix(vec3(l),tint*l*2.1,.72)*inside*(1.-.45*dot(k,k)*.5); c=mix(tint*3.2*inside,c,line)*smoothstep(0.,.12,on);
#endif
#ifdef FILM
  // Light on rough concrete, a little out of true, with the shadow of whoever walks through it.
  vec2 k=q+vec2(rNoise(vec2(t*1.3,3.))-.5,rNoise(vec2(t*1.1,9.))-.5)*.0028; float e=edge((q-.5),vec2(.492,.488),.02,.010); vec3 p=vP-uOrigin;
  c=soft(k,.0012+blur); float l=dot(c,vec3(.3,.6,.1)); c=mix(c,l*vec3(1.),.22)*vec3(1.10,1.,.86); c=c*1.25+.045; c*=1.-.55*dot(q-.5,q-.5)*1.6;
  c*=.96+.08*(rNoise(q*vec2(310.,205.)+floor(t*12.)*vec2(13.,7.))-.5)*2.; c*=.90+.10*smoothstep(.2,.8,rNoise(vec2(p.x*21.,p.y*1.4)))+.10*(rNoise(p.xy*2.)-.5);
  c*=.965+.035*sin(t*2.1)*sin(t*1.3); c*=e*shade(p+vec3(0.,0.,.02),lens-p,.035)*on;
#endif
#ifndef FILM
  float fr=pow(1.-max(dot(normalize(vN),V),0.),3.); vec3 R=reflect(-V,normalize(vN)); c+=vec3(.010,.012,.015)+tint*(.03+.35*fr)*smoothstep(.55,.95,rNoise(R.xy*2.4+4.))*.18; // glass
#endif
  gl_FragColor=vec4(c,1.);
}`,
  });
}

class Display {
  constructor(R, slots) { this.R = R; this.slots = slots; this.g = null; this.on = 0; this.want = 0; this.lamp = null; this.slot = 0; this.focus = { pos: new THREE.Vector3(), n: new THREE.Vector3(0, 0, 1), w: 1, h: 1, aim: new THREE.Vector3() }; this.foot = []; this.vague = 0; }
  place(slot = 0) {
    this.slot = ((slot % 4) + 4) % 4; if (!this.g) { this.g = new THREE.Group(); this.R.group.add(this.g); this.stand = new THREE.Mesh(new THREE.BufferGeometry(), this.R.mat); this.g.add(this.stand); this.unit = new THREE.Group(); this.unit.rotation.order = 'YXZ'; this.g.add(this.unit); this.make(); }
    this.foot.length = 0; const b = new Builder(); this.set(this.slots[this.slot], b); this.stand.visible = b.count > 0; if (b.count) { this.stand.geometry.dispose(); this.stand.geometry = b.geometry(); }
    this.g.visible = true; this.on = this.want = 0; this.power(0); return this;
  }
  arm(kind, vague = 0) { if (!this.g) this.place(this.slot); for (const d of Object.values(this.R.displays)) if (d !== this) d.hide(); this.g.visible = true; this.vague = clamp(vague); this.load(kind, this.vague); this.R.active = this; return this; }
  show(kind, vague = 0) { if (this.R.active !== this || this.kind !== kind || this.vague !== clamp(vague)) this.arm(kind, vague); if (!this.want && this.s && this.s.isMesh) this.R.studio.rewind(); this.want = 1; return this; }
  hide() { this.want = this.on = 0; if (this.g) { this.power(0); this.g.visible = false; } if (this.R.active === this) { this.R.active = null; this.R.lamps[4].power = 0; } }
  load(kind, vague) { this.kind = kind; this.R.studio.target(kind, vague); }
  power() {}
  tick(t, dt) { const rate = this.speed || .9; this.on = clamp(this.on + (this.want ? dt : -dt) * rate); this.power(this.on); if (this.s && this.s.isMesh) this.R.studio.update(dt); const l = this.R.lamps[4]; if (this.lamp) { l.pos.copy(this.lamp.pos); l.dir.copy(this.lamp.dir); l.color.copy(this.lamp.color); l.cone = this.lamp.cone; l.range = this.lamp.range; l.size = this.lamp.size; l.power = this.lamp.power * this.on * this.on * (3 - 2 * this.on); } }
  light(pos, dir, color, power, range = 6, cone = 0, size = .5) { this.lamp = { pos: new THREE.Vector3(...pos), dir: new THREE.Vector3(...dir).normalize(), color: new THREE.Color(color), power, range, cone, size }; }
  /** What it stands on, in the way of legs and elbows: a turned box w x d round (x, z), from y0 to y1. */
  stands(x, z, ry, w, d, y0, y1) { this.foot.push({ x, z, ry, w, d, y0, y1 }); }
  aim(x, y, z, yaw, w, h, tilt = 0) { this.focus.pos.set(x, y, z); this.focus.aim.set(x, y, z); this.focus.n.set(Math.sin(yaw) * Math.cos(tilt), -Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)); this.focus.w = w; this.focus.h = h; }
  solid(fill) { const b = new Builder(); fill(b); const m = new THREE.Mesh(b.geometry(), this.R.mat); this.unit.add(m); return m; }
  glass(kind, geometry) { const s = this.R.studio, m = new THREE.Mesh(geometry, screen(kind, s, this.R.mat)); m.onBeforeRender = (r) => s.film(r); return m; }
}

class Wall4K extends Display {
  make() {
    this.solid((b) => { b.paint(PAL.ink, { gloss: .35, k: 1.1 }); panel(b, rounded(2.36, 1.36, .02, 2), -.03, .030, .005); b.paint(PAL.soot).box({ w: 1.5, h: .8, d: .05, y: -.4, z: -.045, ch: .01 }); b.paint(PAL.steel, { gloss: .5, k: .6 }).box({ w: 2.34, h: .006, d: .03, y: -.683, z: .012, ch: .002 }); });
    this.s = this.glass('WALL', new THREE.PlaneGeometry(2.3, 1.3)); this.s.position.z = .0335; this.unit.add(this.s); this.speed = .55;
  }
  set({ x, y, z, yaw }, b) {
    this.unit.position.set(x, y, z); this.unit.rotation.set(0, yaw, 0); this.aim(x, y, z, yaw, 2.3, 1.3); const n = this.focus.n; this.focus.aim.set(x - .29 * Math.cos(yaw), y, z + .29 * Math.sin(yaw)); // the picture itself, not the details beside it
    this.stands(x, z, yaw, 2.36, .10, y - .68, y + .68);
    b.at({ x: x - n.x * .05, y: 0, z: z - n.z * .05, ry: yaw }, () => { b.paint(PAL.ink, { gloss: .15, k: 1.1 }); for (const q of [0, .025]) b.tube([[.62 + q, y - .66, .01], [.62 + q, y - .82, .015], [.66 + q * .6, .62, .02], [.63 + q, .20, .02]], .008, 6); b.paint(mix(PAL.steel, PAL.bone, .3), { gloss: .1, k: .6 }).box({ w: .24, h: .17, d: .05, x: .64, y: .10, z: .02, ch: .01 }); });
    this.light([x + n.x * .7, y - .05, z + n.z * .7], [n.x, -.15, n.z], mix(PAL.glassBlue, PAL.white, .55), 1.5, 7, 0, .8);
  }
  load(k, v) { super.load(k, v); const s = this.R.studio; s.wantCrops = true; s.aspect = 1.66 / 1.23; this.s.material.uniforms.vague.value = v; }
  power(k) { this.s.material.uniforms.on.value = k; }
}

class SmallTV extends Display {
  make() {
    this.solid((b) => { b.paint(PAL.soot, { gloss: .3, k: .95 }); panel(b, rounded(.68, .425, .022, 3, 0, -.225), -.018, .026, .006); b.paint(PAL.soot, { k: .8 }); b.at({ z: -.018, rx: -PI / 2 }, () => b.loft([[0, 1], [.03, .94], [.048, .70]].map(([y, k]) => ring({ y, rx: .30 * k, rz: .17 * k, n: 20, pow: 4 })))); b.paint(PAL.steel, { gloss: .4, k: .6 }).box({ w: .10, h: .004, d: .004, y: -.212, z: .0262 }); b.paint(PAL.lamp, { glow: .9 }).box({ w: .006, h: .003, d: .003, x: .29, y: -.212, z: .0262 }); });
    this.s = this.glass('FLAT', new THREE.PlaneGeometry(.635, .357)); this.s.position.set(0, .004, .0268); this.unit.add(this.s); this.speed = 1.1;
  }
  set({ x, y, z, yaw, wall }, b) {
    const tilt = .16; this.unit.position.set(x, y, z); this.unit.rotation.set(tilt, yaw, 0); this.aim(x, y, z, yaw, .635, .357, tilt); const n = this.focus.n;
    // Two-part arm from a plate on the wall to the back of the set, with its cable tied along it.
    const back = [x - n.x * .07, y + .01, z - n.z * .07], [wx, wz, wn] = wall, W = [wx, y + .07, wz], elbow = [(W[0] + back[0]) / 2 + (wn[0] ? 0 : .12 * Math.sign(back[0] || 1)), y + .05, (W[2] + back[2]) / 2 + (wn[0] ? .14 * Math.sign(back[2] || 1) : 0)];
    b.paint(PAL.soot, { gloss: .25, k: 1.1 }); b.tube([W, [W[0] + wn[0] * .05, W[1], W[2] + wn[1] * .05], elbow], .017, 8); b.tube([elbow, [back[0], y + .03, back[2]], back], .015, 8); b.cyl({ r: .026, h: .075, x: elbow[0], y: elbow[1] - .037, z: elbow[2], seg: 12, ch: .005 });
    b.at({ x: W[0], y: W[1], z: W[2], ry: Math.atan2(wn[0], wn[1]) }, () => { b.box({ w: .11, h: .20, d: .016, y: -.10, z: .004, ch: .005 }); b.paint(PAL.ink).tube([[.03, -.08, .01], [.035, -.30, .012], [.03, -.62, .012], [.03, -.9, .010]], .006, 5); });
    this.light([x + n.x * .35, y - .1, z + n.z * .35], [n.x, -.3, n.z], mix(PAL.glassTeal, PAL.white, .5), .42, 4.5, 0, .3);
  }
  load(k, v) { super.load(k, v); const s = this.R.studio; s.wantCrops = false; s.aspect = 16 / 9; this.s.material.uniforms.vague.value = v; }
  power(k) { this.s.material.uniforms.on.value = k; }
}

class TubeTV extends Display {
  make() {
    const shellC = mix(PAL.umber, PAL.rust, .32), face = mix(PAL.bone, PAL.sand, .35);
    this.solid((b) => { // origin: middle of the underside
      b.at({ y: .205, rx: PI / 2 }, () => { // rings run back to front
        const S = [[-.235, .115, .095, 3], [-.225, .125, .105, 3], [-.15, .150, .125, 3.4], [-.10, .215, .165, 4.5], [-.06, .238, .186, 6], [.150, .246, .192, 7], [.158, .244, .190, 7]]; b.paint(shellC, { gloss: .22, k: .8 }).loft(S.map(([y, rx, rz, pow]) => ring({ y, rx, rz, n: 44, pow })));
      });
      b.paint(face, { gloss: .16, k: .62 }); moulding(b, rounded(.452, .345, .035, 4, 0, .0325), [[-.004, .150], [-.004, .172], [-.012, .178], [-.030, .170], [-.034, .150]]);
      b.paint(PAL.soot, { gloss: .2 }); moulding(b, rounded(.318, .268, .045, 5, -.052, .071), [[.012, .150], [.012, .172], [.004, .176], [-.010, .160], [-.012, .150]]);
      b.paint(face, { gloss: .10, k: .52 }).box({ w: .082, h: .272, d: .02, x: .168, y: .069, z: .155, ch: .006 }); // control column
      for (const [y, r] of [[.292, .024], [.226, .024]]) b.at({ x: .168, y, z: .165, rx: PI / 2 }, () => { b.paint(PAL.soot, { gloss: .35 }).lathe([[r, 0], [r, .007], [r * .82, .018], [r * .74, .020]], 20); b.paint(PAL.bone, { k: .8 }).box({ w: .003, h: .002, d: r * .7, y: .0198, z: -r * .35 }); });
      b.paint(PAL.ink); for (let i = 0; i < 7; i++) b.box({ w: .056, h: .004, d: .003, x: .168, y: .092 + i * .013, z: .1655 }); b.paint(PAL.lamp, { glow: .8 }).at({ x: .168, y: .188, z: .1645, rx: PI / 2 }, () => b.cyl({ r: .004, h: .003, seg: 8 }));
      b.paint(PAL.steel, { gloss: .5, k: .8 }); b.tube([[-.012, .388, -.03], [-.11, .56, -.06], [-.19, .70, -.085]], (t) => .0032 - t * .0014, 6); b.tube([[.012, .388, -.03], [.08, .54, -.02], [.155, .725, .0]], (t) => .0032 - t * .0014, 6); b.paint(PAL.soot, { gloss: .3 }).lathe([[.045, .385], [.043, .395], [.018, .408]], 16, { z: -.03 });
      b.paint(PAL.ink); for (const s of [1, -1]) for (const z of [-.02, .12]) b.cyl({ r: .012, h: .018, x: s * .19, z, y: -.004, seg: 10 });
    });
    const W = .318, H = .268, g = new THREE.PlaneGeometry(W, H, 22, 18), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / W * 2, v = p.getY(i) / H * 2; p.setZ(i, .020 * (1 - u * u * .5 - v * v * .5) - .002); } g.computeVertexNormals();
    this.s = this.glass('TUBE', g); this.s.position.set(-.052, .205, .161); this.unit.add(this.s); this.speed = .7;
  }
  set({ x, y, z, yaw, on }, b) {
    this.unit.position.set(x, y + .004, z); this.unit.rotation.set(0, yaw, 0); const c = Math.cos(yaw), s = Math.sin(yaw); this.aim(x - .052 * c + .175 * s, y + .209, z + .052 * s + .175 * c, yaw, .318, .268); const n = this.focus.n, P = this.focus.pos;
    this.stands(x, z, yaw, .52, .42, y, y + .40); if (on) this.stands(x, z, yaw, .64, .56, 0, y);
    if (on === 'crate') b.at({ x, z, ry: yaw + .14 }, () => { const wood = mix(PAL.sand, PAL.umber, .42); for (let i = 0; i < 4; i++) { const yy = .012 + i * (y - .03) / 4; b.paint(wood, { k: .66 + (i % 2) * .08 }).box({ w: .60, h: (y - .03) / 4 - .012, d: .016, y: yy, z: .245, ch: .003 }); b.box({ w: .60, h: (y - .03) / 4 - .012, d: .016, y: yy, z: -.245, ch: .003 }); for (const q of [1, -1]) b.box({ w: .016, h: (y - .03) / 4 - .012, d: .474, x: q * .292, y: yy, ch: .003 }); } b.paint(mix(wood, PAL.umber, .4), { k: .7 }); for (const u of [1, -1]) for (const v of [1, -1]) b.box({ w: .05, h: y - .022, d: .05, x: u * .27, z: v * .262, y: .004, ch: .005 }); b.paint(wood, { k: .78 }).box({ w: .63, h: .02, d: .55, y: y - .02, ch: .004 }); });
    if (on === 'cart') b.at({ x, z, ry: yaw }, () => { b.paint(mix(PAL.slate, PAL.soot, .4), { glow: RUSTY, gloss: .25 }); for (const h of [.20, y - .03]) { b.box({ w: .62, h: .022, d: .48, y: h, ch: .006 }); b.box({ w: .62, h: .035, d: .012, y: h + .012, z: -.236, ch: .003 }); } for (const u of [1, -1]) for (const v of [1, -1]) { b.tube([[u * .295, .10, v * .22], [u * .295, y - .02, v * .22]], .013, 8); b.at({ x: u * .295, y: .05, z: v * .22 + .012, rz: PI / 2 }, () => b.cyl({ r: .048, h: .026, y: -.013, seg: 16, ch: .005 })); } });
    // Lead trails off behind the set.
    const q = on || this.slot === 0 ? 1 : 1.34; // on the table it has to clear the edge first
    b.paint(PAL.ink, { gloss: .12 }).tube([[x - s * .24, y + .06, z - c * .24], [x - s * .29 * q, y + .02, z - c * .29 * q], [x - s * .31 * q + c * .05, Math.max(.02, y - .30), z - c * .31 * q - s * .05], [x - s * .33 + c * .1, .012, z - c * .33 - s * .1], [x - s * .5 + c * .4, .010, z - c * .5 - s * .4]], .005, 5);
    this.light([P.x + n.x * .22, P.y, P.z + n.z * .22], [n.x, 0, n.z], mix(PAL.copper, PAL.cream, .4), .36, 3.8, 0, .25);
  }
  load(k, v) { super.load(k, v); const s = this.R.studio; s.wantCrops = false; s.aspect = 4 / 3; this.s.material.uniforms.vague.value = v; }
  power(k) { this.s.material.uniforms.on.value = k; }
}

class FilmProjector extends Display {
  make() {
    this.solid((b) => { // origin: middle of the feet, lens toward +z
      const c = mix(PAL.slate, PAL.bottle, .3);
      b.paint(c, { glow: RUSTY, gloss: .24, k: .8 }).loft([[.02, .078, .125], [.03, .085, .134], [.25, .085, .134], [.262, .078, .126]].map(([y, rx, rz]) => ring({ y, rx, rz, n: 28, pow: 6 }))); b.paint(PAL.soot, { gloss: .2 }).box({ w: .15, h: .022, d: .25, ch: .005 });
      b.paint(c, { glow: RUSTY, gloss: .24, k: .66 }).loft([[0, 1], [.02, 1], [.09, .94], [.10, .8]].map(([y, k]) => ring({ y: .262 + y, z: -.055, rx: .058 * k, rz: .062 * k, n: 20, pow: 3 }))); b.paint(PAL.ink); for (let i = 0; i < 5; i++) b.box({ w: .125, h: .005, d: .07, y: .285 + i * .013, z: -.055, ch: .001 }); // lamp house
      b.at({ y: .185, z: .13, rx: PI / 2 }, () => { b.paint(PAL.soot, { gloss: .3 }).lathe([[.048, 0], [.048, .015], [.036, .02], [.036, .075], [.042, .08], [.042, .115], [.035, .118]], 24); b.paint(PAL.steel, { gloss: .5, k: .8 }).lathe([[.0425, .086], [.0435, .09], [.0425, .094]], 24); });
      b.paint(PAL.steel, { gloss: .4, k: .62 }); b.tube([[.092, .24, .06], [.098, .36, .11], [.098, .46, .155]], .011, 8); b.tube([[.092, .20, -.09], [.098, .30, -.16], [.098, .38, -.215]], .011, 8);
      for (const [y, z] of [[.225, .10], [.09, .085], [.14, .02]]) b.at({ x: .085, y, z, rz: -PI / 2 }, () => b.lathe([[.016, 0], [.016, .012], [.012, .013], [.012, .022], [.016, .023], [.016, .028]], 14)); // sprockets
      b.paint(PAL.ink, { gloss: .5 }).tube([[.112, .36, .105], [.108, .245, .118], [.108, .16, .115], [.108, .10, .10], [.108, .15, .012], [.108, .19, -.06], [.112, .27, -.155]], .0035, 5); // film path
      b.paint(PAL.bone, { gloss: .2, k: .7 }); for (const y of [.09, .13]) b.at({ x: .085, y, z: -.075, rz: -PI / 2 }, () => b.cyl({ r: .011, h: .012, seg: 12, ch: .003 }));
    });
    const reel = new Builder(); for (const x of [-.012, .012]) { reel.paint(PAL.steel, { gloss: .45, k: .72 }).at({ x, rz: PI / 2 }, () => { reel.loft([[.118, -.0012], [.122, 0], [.118, .0012], [.106, .0012], [.104, 0], [.106, -.0012], [.118, -.0012]].map(([r, y]) => ring({ y, rx: r, n: 30 })), { capStart: false, capEnd: false }); }); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; reel.at({ x, rx: a }, () => reel.box({ w: .0025, h: .09, d: .024, y: .02, ch: .0008 })); } }
    reel.paint(PAL.steel, { gloss: .4, k: .6 }).at({ x: -.017, rz: -PI / 2 }, () => reel.cyl({ r: .024, h: .034, seg: 16, ch: .003 })); reel.paint(mix(PAL.ink, PAL.umber, .3), { gloss: .45 }).at({ x: -.0095, rz: -PI / 2 }, () => reel.cyl({ r: .078, h: .019, seg: 30 }));
    const g = reel.geometry(); this.reels = [[.46, .155, 1], [.38, -.215, .92]].map(([y, z, k]) => { const m = new THREE.Mesh(g, this.R.mat); m.position.set(.116, y, z); m.scale.setScalar(k); this.unit.add(m); return m; });
    this.lensGlow = new THREE.Mesh(new THREE.CircleGeometry(.030, 20), new THREE.ShaderMaterial({ uniforms: { on: { value: 0 }, c: { value: new THREE.Color(PAL.cream) } }, vertexShader: `varying vec2 q; void main(){ q=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: `uniform float on; uniform vec3 c; varying vec2 q; void main(){ gl_FragColor=vec4(c*(.02+on*(5.*exp(-dot(q,q)*2.5))),1.); }` })); this.lensGlow.position.set(0, .185, .2495); this.unit.add(this.lensGlow);
    this.s = this.glass('FILM', new THREE.PlaneGeometry(1, 1)); this.s.renderOrder = 1; this.g.add(this.s);
    this.ray = beam({ a: [0, 0, 0], b: [0, 0, 1], r0: [.03, .02], r1: [1, .7], color: mix(PAL.cream, PAL.white, .5), power: 0, square: true, feed: this.R.studio.feed.texture }); this.g.add(this.ray); this.speed = .6;
  }
  set({ at, img, w, h, on, yaw = 0 }, b) {
    const [ax, ay, az] = at, [ix, iy, iz] = img, dx = ix - ax, dz = iz - az, flat = Math.hypot(dx, dz), a = Math.atan2(dx, dz), up = Math.atan2(iy - ay - .185, flat);
    this.unit.position.set(ax, ay + .012, az); this.unit.rotation.set(-up * .55, a, 0); this.unit.updateMatrixWorld(true);
    const lens = this.lens = new THREE.Vector3(0, .185, .25).applyEuler(this.unit.rotation).add(this.unit.position);
    this.s.position.set(ix, iy, iz); this.s.rotation.set(0, yaw, 0); this.s.scale.set(w, h, 1); this.s.material.uniforms.lens.value.copy(lens); this.aim(ix, iy, iz, yaw, w, h); const n = this.focus.n; this.stands(ax, az, a, .24, .38, ay, ay + .58); if (on === 'cart') this.stands(ax, az, a, .48, .54, 0, ay);
    this.ray.userData.aim(lens, [ix + n.x * .02, iy, iz + n.z * .02], [.024, .018], [w / 2, h / 2]);
    b.at({ x: ax, y: ay, z: az, ry: a }, () => { b.paint(mix(PAL.oxblood, PAL.umber, .4), { k: .85 }).box({ w: .20, h: .018, d: .05, z: .10, ch: .004 }); }); // a book under its nose
    if (on === 'cart') b.at({ x: ax, z: az, ry: a }, () => { b.paint(mix(PAL.slate, PAL.soot, .4), { glow: RUSTY, gloss: .25 }); for (const q of [.22, ay - .024]) b.box({ w: .46, h: .024, d: .52, y: q, ch: .006 }); for (const u of [1, -1]) for (const v of [1, -1]) { b.tube([[u * .21, .09, v * .235], [u * .21, ay - .02, v * .235]], .012, 8); b.at({ x: u * .21, y: .045, z: v * .235 + .01, rz: PI / 2 }, () => b.cyl({ r: .044, h: .024, y: -.012, seg: 16, ch: .005 })); } b.paint(PAL.steel, { gloss: .4, k: .6 }).at({ y: .245, z: .02 }, () => { for (let i = 0; i < 3; i++) b.cyl({ r: .125 - i * .004, h: .024, y: i * .026, seg: 26, ch: .004 }); }); }); // spare reels in their tins
    b.paint(PAL.ink, { gloss: .12 }).tube([[ax - Math.sin(a) * .13, ay + .05, az - Math.cos(a) * .13], [ax - Math.sin(a) * .20, ay + .012, az - Math.cos(a) * .20], [ax - Math.sin(a) * .22 + .04, ay + .007, az - Math.cos(a) * .26]], .0045, 5);
    this.light([ix + n.x * .9, iy - .1, iz + n.z * .9], [n.x, -.2, n.z], mix(PAL.cream, PAL.lamp, .25), 1.35, 7, 0, .9); this.R.throwing = { lens, dir: new THREE.Vector3(ix, iy, iz).sub(lens).normalize(), cone: Math.atan2(Math.hypot(w, h) * .42, lens.distanceTo(this.focus.pos)) };
  }
  load(k, v) { super.load(k, v); const s = this.R.studio; s.wantCrops = false; s.aspect = this.slots[this.slot].w / this.slots[this.slot].h; this.s.material.uniforms.vague.value = v; }
  power(k) { this.s.material.uniforms.on.value = k; this.lensGlow.material.uniforms.on.value = k; this.ray.material.uniforms.power.value = k * .34; this.ray.visible = this.s.visible = k > .002; }
  tick(t, dt) { super.tick(t, dt); this.reels[0].rotation.x += dt * 1.9 * this.on; this.reels[1].rotation.x += dt * 2.3 * this.on; }
}

// Prints: [x, y, w, h, lean, view, clip, moment, black-and-white]
const PRINTS = {
  clear: [[-.30, .06, .50, .66, .020, 'front', 'walk', .12, 0], [.22, .21, .40, .30, -.045, 'face', 'look', .42, 1], [.20, -.17, .30, .40, .050, 'side', 'walk', .62, 0], [.60, .10, .26, .34, -.020, 'wait', 'look', .55, 1], [.57, -.24, .34, .26, .035, 'high', 'walk', .30, 0]],
};
/** Two harder sets, laid out for the person who is on them: [blur, grey, lift] at the end of each print. a, b, c = the three pictures that give him away. */
const VAGUE = {
  half: ([a, b, c]) => [[-.28, .08, .56, .42, -.018, 'far', 'walk', .10, 0, 1.5, .12, .05], [-.40, -.27, .32, .26, .045, c, 'walk', .60, 0, .7, .30, .05], [.24, .02, .36, .50, .025, 'back', 'walk', .35, 0, .6, .10, .04], [.62, .19, .28, .28, -.050, a, 'walk', .80, 0, .8, .15, .05], [.61, -.18, .28, .36, .015, b, 'walk', .52, 0, .9, .25, .06]],
  vague: ([a, b, c]) => [[-.22, .03, .46, .60, .030, 'back', 'walk', .12, 0, 1.3, .22, .06], [.26, .20, .40, .30, -.030, a, 'walk', .66, 0, 1.0, .15, .05], [.22, -.19, .30, .32, .060, b, 'walk', .40, 0, 1.1, .20, .07], [.60, -.02, .26, .36, -.035, c, 'walk', .15, 0, .8, .85, .05], [-.62, -.05, .22, .28, -.060, 'over', 'look', .50, 0, .9, .92, .08]],
};
class Prints extends Display {
  make() {
    // Gooseneck picture light over the group.
    this.solid((b) => { b.paint(PAL.soot, { gloss: .3 }); b.at({ y: .62, z: .0, rx: PI / 2 }, () => b.lathe([[.04, 0], [.04, .012], [.02, .022]], 16)); b.tube([[0, .62, .015], [0, .70, .10], [0, .745, .22], [0, .735, .33], [0, .70, .375]], .009, 8); });
    const head = this.solid((b) => shade(b, .075, mix(PAL.bottle, PAL.ink, .3))); head.material = interior({ like: this.R.mat }); head.material.uniforms.glow = { value: 0 }; head.position.set(0, .645, .385); head.rotation.x = .62; this.head = head;
    this.cards = []; this.paper = this.solid((b) => b.paint(PAL.cream).box({ w: .01, h: .01, d: .001 })); this.stale = 0; this.speed = 1.2;
  }
  set({ x, y, z, yaw, board }, b) {
    this.unit.position.set(x, y, z); this.unit.rotation.set(0, yaw, 0); this.aim(x, y, z, yaw, 1.45, .95); const n = this.focus.n; this.board = board; this.yaw = yaw; this.stands(x, z, yaw, 1.7, .05, y - .52, y + .52);
    if (board) b.at({ x, y, z, ry: yaw }, () => { b.paint(mix(PAL.sand, PAL.umber, .22), { k: .62 }).box({ w: 1.70, h: 1.04, d: .016, y: -.52, z: -.012, ch: .003 }); b.paint(mix(PAL.umber, PAL.ink, .25), { gloss: .12 }); moulding(b, rounded(1.70, 1.04, .008, 1), [[-.012, -.02], [-.012, .008], [-.006, .014], [.022, .014], [.028, .008], [.028, -.02]]); });
    this.light([x + n.x * .40, y + .64, z + n.z * .40], [-n.x * .50, -.86, -n.z * .50], PAL.lamp, .95, 4, 1.05, .05);
  }
  load(kind, vague) {
    this.kind = kind; const st = this.R.studio; st.target(kind, vague); st.wantCrops = false; const set = vague > .33 ? VAGUE[vague > .66 ? 'vague' : 'half'](st.clues) : PRINTS.clear, r = rng(900 + this.slot);
    { const [cx, cy] = set[0], s = Math.sin(this.yaw), c = Math.cos(this.yaw), p = this.focus.pos; this.focus.aim.set(p.x + cx * c, p.y + cy, p.z - cx * s); } // the largest print: that is the one to point at
    for (const m of this.cards) { m.removeFromParent(); m.geometry.dispose(); } this.cards.length = 0;
    const back = new Builder(), white = mix(PAL.white, PAL.bone, .4);
    set.forEach(([x, y, w, h, rz, view, clip, at, grey, soft = 0, wash = grey ? .92 : .10, lift3 = .035], i) => {
      const curl = .010 + r() * .012, N = 6, side = r() < .5 ? 1 : -1, z0 = .008 + i * .0035, lift = (u, v) => z0 + curl * Math.max(0, -v) ** 2.2 + .006 * Math.max(0, u * side) ** 3;
      const grid = (b, W, H, o, uv) => { const id = []; for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) { const u = k / N * 2 - 1, v = j / N * 2 - 1; id.push(b.vert(u * W / 2, v * H / 2, lift(u, v) + o, 0, .06 * Math.max(0, -v) * 2, 1, b.c, uv ? [k / N, j / N] : null)); } for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) { const a = j * (N + 1) + k; b.tri(id[a], id[a + 1], id[a + N + 2]); b.tri(id[a], id[a + N + 2], id[a + N + 1]); } };
      back.at({ x, y, rz }, () => {
        back.paint(white, { k: .82, gloss: .05 }); grid(back, w, h, 0);
        if (this.board) back.paint([PAL.red, PAL.cab, PAL.steel][i % 3], { gloss: .4, k: .75 }).at({ y: h / 2 - .022, z: z0, rx: PI / 2 }, () => back.lathe([[.003, 0], [.003, .007], [.008, .009], [.008, .013], [.004, .016]], 12));
        else { back.paint(mix(PAL.bone, PAL.sand, .35), { k: .8, gloss: .04 }); const tape = (tx, ty, a) => back.at({ x: tx, y: ty, z: z0 + .0035, rz: a }, () => back.box({ w: .075, h: .024, d: .0008, y: -.012, ch: .0002 })); if (i % 2) { tape(-w / 2 + .01, h / 2 - .006, .75); tape(w / 2 - .01, h / 2 - .008, -.70); } else tape((r() - .5) * .04, h / 2 + .002, (r() - .5) * .16); }
      });
      const p = new Builder(); p.paint(PAL.white, { gloss: .14 }); p.at({ x, y, rz }, () => grid(p, w - .022, h - .022, .0009, true));
      const m = new THREE.Mesh(p.geometry(), interior({ like: this.R.mat, map: st.shots[i].texture })); m.material.uniforms.pic.value.set(soft, wash, lift3, 0);
      let taken = false; m.onBeforeRender = (renderer) => { if (taken) return; taken = true; st.still(renderer, i, view, clip, at, (w - .022) / (h - .022)); }; this.unit.add(m); this.cards.push(m);
    });
    this.paper.geometry.dispose(); this.paper.geometry = back.geometry();
  }
  power(k) { if (this.head) this.head.material.uniforms.glow.value = k; }
}

class Hologram extends Display {
  make() {
    const pale = mix(PAL.copper, PAL.white, .42);
    this.solid((b) => {
      b.paint(mix(PAL.soot, PAL.slate, .25), { gloss: .35 }).lathe([[.36, 0], [.39, .012], [.40, .04], [.385, .058], [.335, .070], [.325, .066], [.30, .060], [.18, .060], [.17, .072], [.13, .078]], 40);
      b.paint(PAL.steel, { gloss: .5, k: .7 }); { const g = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU; g.push([Math.cos(a) * .392, .045, Math.sin(a) * .392]); } b.tube(g, .006, 6, { capStart: false, capEnd: false }); }
      for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + .5; b.at({ x: Math.cos(a) * .285, z: Math.sin(a) * .285, y: .055, ry: -a + PI / 2, rx: -.30 }, () => { b.paint(PAL.soot, { gloss: .4 }).lathe([[.058, 0], [.058, .040], [.050, .052], [.038, .052], [.034, .044]], 20); b.paint(pale, { glow: .75, k: .9 }).lathe([[.034, .043], [.024, .050], [.008, .053]], 18); }); }
      for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; b.paint(PAL.ink).at({ ry: a, x: 0 }, () => b.box({ w: .010, h: .004, d: .07, z: .235, y: .0605, ch: .001 })); }
      b.paint(pale, { glow: .85, k: .8 }).loft([[.166, .0725], [.158, .0765], [.150, .0745]].map(([r, y]) => ring({ y, rx: r, n: 40 })), { capStart: false, capEnd: false });
    });
    this.cone = beam({ a: [0, .07, 0], b: [0, 2.15, 0], r0: [.30, .30], r1: [.66, .66], color: pale, power: 0 }); this.unit.add(this.cone); this.pale = pale; this.speed = .5; this.spin = 0;
  }
  set({ x, y, z, s, yaw }, b) {
    this.unit.position.set(x, y, z); this.unit.scale.setScalar(s); this.yaw = yaw; this.s = s; this.aim(x, y + 1.12 * s, z, yaw, 1.3 * s, 1.75 * s); this.focus.aim.set(x, y + 1.42 * s, z); this.stands(x, z, 0, .72 * s, .72 * s, y, y + .085 * s); if (y < .1) this.stands(x, z, 0, .62 * s, .62 * s, y, y + 1.9 * s); this.spin = 0;
    b.paint(PAL.ink, { gloss: .15 }); if (y > .1) b.tube([[x - .37 * s, y + .015, z - .1 * s], [x - .55 * s, y + .008, z - .28 * s], [x - .60 * s, y + .008, -1.12], [x - .62 * s, y - .06, -1.215], [x - .60 * s, .30, -1.225], [x - .52 * s, .012, -1.32]], .007, 6);
    else for (const q of [0, .03]) b.tube([[x + .36 * Math.sign(-x), .02, z - .1 + q], [x + .1 * Math.sign(x), .012, z - .62 + q], [x + .35 * Math.sign(x), .012, z - 1.1 + q], [x + .30 * Math.sign(x), .012, Z0 + .1]], .009, 6);
    this.light([x, y + 1.0 * s, z], [0, 1, 0], this.pale, s > .7 ? 1.0 : .5, 5.5, 0, .5);
  }
  load(kind, vague) {
    this.kind = kind; if (this.actor) { this.actor.remove(); this.actor = null; } const u = { on: { value: 0 }, vague: { value: vague }, uTime: this.R.mat.uniforms.uTime, c: { value: new THREE.Color(this.pale) }, top: { value: 1.9 } }; this.u = u;
    const vs = `attribute vec2 fx; uniform float vague; varying vec3 vH; varying vec3 vN; varying vec3 vP; varying vec3 vC; ${SKIN}
void main(){ mat4 m=rSkin(); vec3 p=(m*vec4(position,1.)).xyz, n=mat3(m)*normal; float g=.004+.034*vague; p=mix(p,(floor(p/g)+.5)*g,step(.15,vague)*.92); vH=p; vC=color.rgb*(1.+max(fx.x,0.)*.2);
  vec4 w=modelMatrix*instanceMatrix*vec4(p,1.); vP=w.xyz; vN=mat3(modelMatrix)*mat3(instanceMatrix)*n; gl_Position=projectionMatrix*viewMatrix*w; }`;
    const fs = `uniform float on,vague,uTime,top; uniform vec3 c; varying vec3 vH; varying vec3 vN; varying vec3 vP; varying vec3 vC; ${NOISE}
void main(){ float t=mod(uTime,3600.), rise=on*(top+.35)-.10, e=vH.y+(rNoise(vec2(atan(vH.z,vH.x)*5.,3.))-.5)*.16; if(e>rise) discard;
  float lost=rNoise(vec2(vH.x*7.+vH.z*5.,vH.y*9.-t*.12)); if(vague>.2&&lost<vague*.30) discard;
#ifdef PRE
  gl_FragColor=vec4(0.);
#else
  vec3 n=normalize(vN), V=normalize(cameraPosition-vP); float nv=max(dot(n,V),0.), rim=pow(1.-nv,1.7), l=dot(vC,vec3(.3,.6,.1));
  float ln=vH.y*92.-t*.55, fw=fwidth(ln), scan=1.-.30*(.5+.5*cos(ln*6.283))*(1.-smoothstep(.22,.65,fw)), sweep=exp(-pow((vH.y-(fract(t*.085)*2.7-.4))*6.5,2.));
  float body=(.10+sqrt(l)*.62*(.45+.55*nv)*(1.-.45*vague)+rim*.75)*scan*(1.+.32*sweep)*(.94+.06*sin(t*.9)); body*=mix(.35,1.,smoothstep(0.,.45,vH.y)); body+=(1.-smoothstep(0.,.07,rise-e))*1.4*step(on,.995);
  gl_FragColor=vec4(mix(c,vec3(1.),rim*.25)*body*.95,1.);
#endif
}`;
    const mk = (tex, pre) => new THREE.ShaderMaterial({ uniforms: { ...u, uBones: { value: tex } }, defines: pre ? { PRE: '' } : {}, vertexShader: vs, fragmentShader: fs, vertexColors: true, transparent: true, blending: pre ? THREE.NoBlending : THREE.AdditiveBlending, colorWrite: !pre, depthWrite: !!pre, polygonOffset: !!pre, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const a = this.actor = new Actor(this.unit, personOf(kind), { make: (tex) => mk(tex, true) }); a.mesh.renderOrder = 5; a.twin(mk(a.tex, false), 6); a.pos.y = .10; u.top.value = a.height;
    this.clips = [a.has('look') ? 'look' : 'stand', 'walk']; this.n = 0; this.left = 7; a.play(this.clips[0], { fade: 0 }); a.yaw = this.yaw;
  }
  power(k) { if (this.u) this.u.on.value = k; this.cone.material.uniforms.power.value = .20 * k; this.cone.visible = k > .002; if (this.actor) this.actor.mesh.visible = k > .002; }
  tick(t, dt) {
    super.tick(t, dt); const a = this.actor; if (!a) return;
    if (this.on > .9) { this.spin += dt; this.left -= dt; } if (this.left < 0) { this.left = 6.5; a.play(this.clips[++this.n % 2], { fade: .7, speed: .85 }); }
    a.yaw = this.yaw + Math.sin(this.spin * .26) * 1.15; a.update(dt);
  }
}

// ───────────────────────── the room put together ─────────────────────────
export function buildBunker(ctx) {
  const group = new THREE.Group(); group.name = 'bunker'; group.position.set(...ORIGIN); group.visible = false; ctx.scene.add(group);
  const HANG = [[-1.02, -.62], [1.08, -.54]], DROP = 2.44, DESK = [-1.62, -.98];
  const mat = interior({
    origin: ORIGIN, ambient: mix(PAL.navy, PAL.slate, .55), ambientPower: .23, figures: ctx.low ? 3 : 7, haze: .016,
    lamps: [
      { pos: [HANG[0][0], DROP, HANG[0][1]], color: PAL.lamp, power: 5.8, range: 9, cone: 1.30, size: .10 }, { pos: [HANG[1][0], DROP, HANG[1][1]], color: PAL.lamp, power: 5.8, range: 9, cone: 1.30, size: .10 },
      { pos: [DESK[0] + .20, 1.16, DESK[1] + .22], color: mix(PAL.lamp, PAL.ochre, .35), power: .62, range: 3.2, dir: [.18, -1, .25], cone: 1.0, size: .05 },
      { pos: [3.95, 2.16, -4.15], color: mix(PAL.copper, PAL.glassBlue, .35), power: 2.5, range: 7.5, size: .45 }, { power: 0 },
      { pos: [DOOR.x, 2.55, Z1 - .35], color: PAL.lamp, power: .8, range: 5, size: .12 },
    ],
    slabs: [{ x: 0, z: TABLE.z, w: TABLE.w, d: TABLE.d, y: TABLE.y - .03 }, { x: -3.98, z: -4.12, w: .49, d: 1.62, y: 1.71 }, { x: 3.545, z: -4.84, w: .96, d: .60, y: 1.30 }, { x: VW - .26, z: 3.75, w: .48, d: 1.22, y: 1.97 }, { x: 2.42, z: -.42, w: .13, d: .47, y: .33 }],
  });
  const lamps = mat.uniforms.lamps.value, mesh = (fill, parent = group, own = mat) => { const b = new Builder(); fill(b); const m = new THREE.Mesh(b.geometry(), own); parent.add(m); return m; };
  const alone = () => { const m = interior({ like: mat }); m.uniforms.glow = { value: 1 }; return m; }; // the same light on it, but a bulb of its own
  mesh((b) => { shell(b); services(b); doorFrame(b); });
  mesh((b) => { table(b); clutter(b); chair(b, -.92, .58, PI + .22); chair(b, .74, .72, PI - .34); chair(b, -3.55, 1.18, 1.35); chair(b, 1.95, -2.25, -.5); });

  const f = new Builder(); f.paint(mix(PAL.granite, PAL.slate, .3), { k: .50 }).quad([-VW, 0, Z1 + .1], [VW, 0, Z1 + .1], [VW, 0, Z0], [-VW, 0, Z0], [0, 1, 0]);
  const floor = new THREE.Mesh(f.geometry(), interior({ like: mat, floor: true })); group.add(floor); mirrorFloor(floor, group, { low: ctx.low });

  // Hanging lamps swing from the vault by a hair; the light swings with them.
  const hung = HANG.map(([x, z], i) => {
    const top = ceiling(x) - .02, L = top - DROP, g = new THREE.Group(), own = alone(); g.position.set(x, top, z); group.add(g);
    mesh((b) => { b.paint(PAL.ink).tube([[0, 0, 0], [0, -L / 2, 0], [0, -L + .20, 0]], .006, 6); b.paint(PAL.soot, { gloss: .3 }).lathe([[.055, -.035], [.05, -.01], [.02, 0]], 16); b.at({ y: -L }, () => shade(b, .27, mix(PAL.bottle, PAL.ink, .15))); }, g, own);
    const c = beam({ a: [0, -L + .03, 0], b: [0, -top + .10, 0], r0: [.22, .22], r1: [1.65, 1.65], color: PAL.lamp, power: .15 }); g.add(c);
    return { g, L, x, z, top, i, own, c };
  });
  const desk = alone();
  // Desk lamp: weighted foot, two sprung arms, small shade.
  mesh((b) => b.at({ x: DESK[0], y: TABLE.y, z: DESK[1] }, () => {
    const c = mix(PAL.oxblood, PAL.umber, .25); b.paint(c, { gloss: .35, k: .9 }).lathe([[.092, 0], [.095, .008], [.088, .020], [.03, .030], [.018, .045]], 26); b.paint(PAL.steel, { gloss: .5, k: .7 });
    for (const q of [-.011, .011]) { b.tube([[q, .04, 0], [-.05 + q, .20, -.03], [-.10 + q, .36, -.06]], .0048, 6); b.tube([[-.10 + q, .36, -.06], [.04 + q, .45, .07], [.17 + q, .50, .19]], .0048, 6); }
    b.paint(PAL.soot).at({ x: -.10, y: .36, z: -.06, rz: PI / 2 }, () => b.cyl({ r: .015, h: .042, y: -.021, seg: 12, ch: .003 })); b.at({ x: .20, y: .405, z: .22, rx: -.22, rz: -.16 }, () => shade(b, .092, c)); b.paint(PAL.ink).tube([[-.02, .008, -.09], [-.10, .006, -.14], [-.13, .004, -.19], [-.14, -.10, -.205], [-.10, -.5, -.215], [-.02, -.752, -.26]], .0035, 5);
  }), group, desk);
  group.add(dust(mat, [-2.6, .5, -2.6, 2.6, 2.7, 1.4], ctx.low ? 70 : 170));

  // Door, wheel and the daylight behind it.
  const hinge = new THREE.Group(); hinge.position.set(DOOR.x - DOOR.w / 2 + .025, 0, Z1 + .02); group.add(hinge); mesh(doorLeaf, hinge);
  const wh = mesh(wheel, hinge); wh.position.set((DOOR.w - .05) / 2, 1.13, -.185); wh.rotation.order = 'YXZ'; wh.rotation.y = PI;
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.5), new THREE.ShaderMaterial({ uniforms: { k: { value: 0 }, a: { value: new THREE.Color(mix(PAL.lamp, PAL.white, .55)) }, b: { value: new THREE.Color(mix(PAL.glassBlue, PAL.white, .72)) } }, vertexShader: `varying vec2 q; void main(){ q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: `uniform float k; uniform vec3 a,b; varying vec2 q; void main(){ gl_FragColor=vec4(mix(a,b,smoothstep(.1,.9,q.y))*(.012+k*3.4),1.); }` })); sky.position.set(DOOR.x, 1.25, Z1 + 3.38); sky.rotation.y = PI; group.add(sky);
  const shaft = beam({ a: [DOOR.x, 1.15, Z1 + 1.6], b: [DOOR.x + .35, .75, -1.2], r0: [.55, 1.0], r1: [1.5, 1.35], color: mix(PAL.white, PAL.lamp, .25), power: 0, square: true }); shaft.visible = false; group.add(shaft);
  const D = { open: 0, k: 0 };
  const door = {
    set(open, turns = 0) { D.open = clamp(open); hinge.rotation.y = D.open * 1.72; wh.rotation.z = turns * TAU; wh.position.z = -.185; },
    day(k) { D.k = clamp(k); sky.material.uniforms.k.value = D.k; shaft.material.uniforms.power.value = D.k * .42 * D.open; shaft.visible = D.k * D.open > .003; },
    get open() { return D.open; },
  };

  const room = { group, mat, lamps, studio: null, active: null, displays: {}, throwing: null };
  let studio = null; Object.defineProperty(room, 'studio', { get() { return studio || (studio = new Studio(ctx.low)); } });
  const L = PI / 2, faceTo = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);
  Object.assign(room.displays, {
    hologram: new Hologram(room, [{ x: -.18, y: TABLE.y, z: -.62, s: .52, yaw: 0 }, { x: -2.85, y: 0, z: -3.0, s: .98, yaw: .55 }, { x: 1.02, y: TABLE.y, z: -.72, s: .46, yaw: -.25 }, { x: 2.75, y: 0, z: -3.35, s: .98, yaw: -.55 }]),
    projector: new FilmProjector(room, [
      { at: [.72, TABLE.y, -.36], img: [0, 2.12, Z0 + .03], w: 2.85, h: 1.90 }, { at: [1.86, 1.02, 1.75], img: [1.70, 2.0, Z0 + .03], w: 2.35, h: 1.58, on: 'cart' },
      { at: [-.72, TABLE.y, -.36], img: [-1.62, 2.02, Z0 + .03], w: 2.5, h: 1.68 }, { at: [2.95, 1.02, -.30], img: [-VW + .035, 1.60, -1.12], w: 2.1, h: 1.36, yaw: L, on: 'cart' }]),
    tv4k: new Wall4K(room, [{ x: -1.45, y: 1.98, z: Z0 + .08, yaw: 0 }, { x: 1.52, y: 1.95, z: Z0 + .08, yaw: 0 }, { x: -VW + .08, y: 1.52, z: -1.15, yaw: L }, { x: VW - .08, y: 1.52, z: .05, yaw: -L }]),
    tvSmall: new SmallTV(room, [{ x: -2.72, y: 2.24, z: -4.72, yaw: .42, wall: [-2.72, Z0 + .01, [0, 1]] }, { x: 3.86, y: 1.98, z: 2.15, yaw: faceTo(3.86, 2.15, 0, -.4), wall: [VW - .01, 2.15, [-1, 0]] }, { x: -3.86, y: 1.98, z: .72, yaw: faceTo(-3.86, .72, 0, -.7), wall: [-VW + .01, .72, [1, 0]] }, { x: 2.35, y: 2.28, z: -4.72, yaw: -.36, wall: [2.35, Z0 + .01, [0, 1]] }]),
    tvOld: new TubeTV(room, [{ x: 3.30, y: 1.325, z: -4.86, yaw: -.42 }, { x: 1.36, y: TABLE.y, z: -.82, yaw: -.28 }, { x: -3.05, y: .62, z: -2.95, yaw: .62, on: 'crate' }, { x: 3.40, y: .92, z: -2.05, yaw: -.95, on: 'cart' }]),
    photos: new Prints(room, [{ x: -.10, y: 1.86, z: Z0 + .012, yaw: 0 }, { x: -VW + .012, y: 1.55, z: -1.15, yaw: L }, { x: VW - .012, y: 1.55, z: .10, yaw: -L, board: true }, { x: 1.72, y: 1.84, z: Z0 + .03, yaw: 0, board: true }]),
  });

  const m = (x, z, yaw) => ({ x, y: 0, z, yaw });
  const marks = {
    // behind the table; its left end; its right end; behind it to the right; back by the wall; near corner, player side
    client: [m(-.05, -1.72, 0), m(-2.42, -.75, 1.00), m(2.62, -1.14, -.90), m(.95, -1.72, -.24), m(-1.30, -2.85, .28), m(-2.20, .62, 1.45)], // each looks past the furniture at the players
    door: m(DOOR.x, 4.35, PI), outside: m(DOOR.x, 6.6, PI), table: m(0, TABLE.z, 0), players: { x: .05, y: 1.60, z: 1.35, yaw: PI },
  };
  // What a camera may not enter: [x0, x1, y0, y1, z0, z1].
  const solids = [[-1.98, 1.98, 0, .80, -1.24, .04], [-4.3, -3.66, 0, 2.15, -5.2, -3.2], [3.0, 4.3, 0, 1.45, -5.2, -4.45], [3.72, 4.3, 0, 2.05, 3.0, 5.2], [-4.3, -4.08, .9, 2.0, 2.1, 3.6]];
  // The same furniture for people: what stands on the floor, as turned boxes [x, z, ry, w, d, y0, y1] or posts [x, z, r, y0, y1].
  const CHAIRS = [[-.92, .58, PI + .22], [.74, .72, PI - .34], [-3.55, 1.18, 1.35], [1.95, -2.25, -.5]];
  const BLOCKS = [[TABLE.x, TABLE.z, 0, TABLE.w + .03, TABLE.d + .02, 0, TABLE.y], [-3.98, -4.12, 0, .51, 1.76, 0, 2.02], [3.545, -4.84, 0, .98, .66, 0, 1.32], [VW - .26, 3.75, 0, .52, 1.26, 0, 2.0], [2.42, -.42, 1.42, .48, .13, 0, .39], [-4.2, 2.85, 0, .2, 1.4, 0, 1.9]];
  const POSTS = [[1.72, 3.25, .16, 0, .27], [-.55, 5.07, .09, 0, .95]];
  /** How far a circle reaches into a turned box, and which way out: fills out = [depth, nx, nz]; depth <= 0 when it stands free. */
  const into = (x, z, r, bx, bz, ry, w, d, out) => {
    const c = Math.cos(ry), s = Math.sin(ry), dx = x - bx, dz = z - bz, u = dx * c - dz * s, v = dx * s + dz * c, qx = Math.abs(u) - w / 2, qz = Math.abs(v) - d / 2; let a, nu = 0, nv = 0;
    if (qx > 0 && qz > 0) { const l = Math.hypot(qx, qz); a = r - l; nu = qx / l * Math.sign(u); nv = qz / l * Math.sign(v); } else if (qx > qz) { a = r - qx; nu = Math.sign(u) || 1; } else { a = r - qz; nv = Math.sign(v) || 1; }
    out[0] = a; out[1] = nu * c + nv * s; out[2] = -nu * s + nv * c; return out;
  };
  const hit = [0, 0, 0], ends = (p, r) => { const x = VW - .06 - r, a = Z0 + .06 + r; if (p.x > x) p.x = x; else if (p.x < -x) p.x = -x; if (p.z < a) p.z = a; };
  const shove = (p, deep) => { if (hit[0] <= 0) return deep; p.x += hit[1] * hit[0]; p.z += hit[2] * hit[0]; return Math.max(deep, hit[0]); };
  /** Moves { x, z } out of whatever stands there, in a few small shoves. The cart or crate of the display in use counts as well. */
  const resolve = (p, r = .22) => {
    for (let n = 0; n < 3; n++) {
      let deep = 0;
      for (const b of BLOCKS) { into(p.x, p.z, r, b[0], b[1], b[2], b[3], b[4], hit); deep = shove(p, deep); }
      for (const c of CHAIRS) { into(p.x, p.z, r, c[0], c[1], c[2], .40, .46, hit); deep = shove(p, deep); }
      for (const c of POSTS) { const dx = p.x - c[0], dz = p.z - c[1], l = Math.hypot(dx, dz) || .001; hit[0] = r + c[2] - l; hit[1] = dx / l; hit[2] = dz / l; deep = shove(p, deep); }
      if (room.active) for (const f of room.active.foot) if (f.y0 < .1) { into(p.x, p.z, r, f.x, f.z, f.ry, f.w, f.d, hit); deep = shove(p, deep); }
      if (deep < .002) break;
    }
    if (p.z < 4.8) ends(p, r); return p;
  };
  const try_ = { x: 0, z: 0 };
  const free = (x, z, r = .26) => { try_.x = x; try_.z = z; resolve(try_, r); return Math.abs(try_.x - x) + Math.abs(try_.z - z) < .004; };
  /** Fresh list for one film. A turned box becomes the upright box round it. */
  const bodies = (chair = null) => {
    const L = [], box = (x, z, ry, w, d, y0, y1) => { const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry)), hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2; L.push({ box: [x - hx, y0, z - hz, x + hx, y1, z + hz] }); };
    box(TABLE.x, TABLE.z, 0, TABLE.w + .02, TABLE.d + .01, TABLE.y - .10, TABLE.y); for (const q of [-1.46, 1.46]) box(q, TABLE.z, 0, .10, .98, 0, TABLE.y - .10); for (const b of BLOCKS.slice(1)) box(...b);
    CHAIRS.forEach(([x, z, ry], i) => { const s = Math.sin(ry), c = Math.cos(ry); if (chair !== i) box(x, z, 0, .37, .37, .41, .468); L.push({ cap: [x - .15 * c - .245 * s, .74, z + .15 * s - .245 * c, x + .15 * c - .245 * s, .74, z - .15 * s - .245 * c, .085] }); });
    for (const [x, z, r, y0, y1] of POSTS) L.push({ cap: [x, y0 + r, z, x, Math.max(y0 + r, y1 - r), z, r] });
    L.push({ cap: [DESK[0], TABLE.y + .02, DESK[1], DESK[0], TABLE.y + .05, DESK[1], .09] }, { cap: [DESK[0] - .10, 1.12, DESK[1] - .06, DESK[0] + .20, 1.22, DESK[1] + .20, .05] }, { cap: [DESK[0], .84, DESK[1], DESK[0] - .10, 1.12, DESK[1] - .06, .02] }); // the desk lamp: foot, arms, shade
    box(-1.30, -.60, .1, .25, .33, TABLE.y, .845); if (room.active) for (const f of room.active.foot) box(f.x, f.z, f.ry, f.w, f.d, f.y0, f.y1); return L;
  };
  /** Keeps a camera position in open air: inside the vault, outside the furniture. Smooth, so an easing move stays an easing move. */
  const inside = (p, pad = .30) => {
    p.z = clamp(p.z, Z0 + pad + .1, Z1 - pad - .1); const wx = VW - .17 - pad; p.x = clamp(p.x, -wx, wx); p.y = clamp(p.y, .16, SP + (RISE - .22 - pad) * Math.sqrt(Math.max(0, 1 - (p.x / VW) ** 2)));
    for (const [x0, x1, y0, y1, z0, z1] of solids) {
      const q = .16, a = p.x - (x0 - q), c = x1 + q - p.x, d = p.z - (z0 - q), e = z1 + q - p.z, h = y1 + q * .6 - p.y; if (a <= 0 || c <= 0 || d <= 0 || e <= 0 || h <= 0 || p.y < y0 - q) continue;
      const k = Math.min(a > 0 && x0 > -VW ? a : 9, c > 0 && x1 < VW ? c : 9, z0 > Z0 ? d : 9, z1 < Z1 ? e : 9, h); if (k === h) p.y += h; else if (k === a) p.x -= a; else if (k === c) p.x += c; else if (k === d) p.z -= d; else p.z += e;
    }
    // Clear of the hanging lamps.
    for (const [x, z] of HANG) { const dx = p.x - x, dz = p.z - z, r = Math.hypot(dx, dz) || .001; if (p.y > 2.2 && r < .5) { p.x += dx / r * (.5 - r); p.z += dz / r * (.5 - r); } }
    return p;
  };

  // The room's own lamps, each 0 (out) .. 1: 0 and 1 hang over the table (left, right), 2 stands on it, 3 is the cold tube over the cabinets, 4 the one over the door. air = what fills the shadows.
  const FULL = lamps.map((l) => l.power), light = {
    k: [1, 1, 1, 1, 1],
    set(i, k) { k = clamp(k, 0, 1.4); light.k[i] = k; if (i < 4) lamps[i].power = FULL[i] * k; if (i < 2) { hung[i].own.uniforms.glow.value = k; hung[i].c.material.uniforms.power.value = .15 * k; } else if (i === 2) desk.uniforms.glow.value = k; else if (i === 3) mat.uniforms.glow.value = .12 + .88 * k; },
    air(k) { mat.uniforms.ambientPower.value = .23 * clamp(k, 0, 1.4); },
    reset() { for (let i = 0; i < 5; i++) light.set(i, 1); light.air(1); },
  };

  const down = new THREE.Vector3(); let nudge = 0, push = 0; const five = { pos: new THREE.Vector3(DOOR.x, 2.55, Z1 - .35), color: new THREE.Color(PAL.lamp), day: new THREE.Color(mix(PAL.white, PAL.lamp, .30)), cream: new THREE.Color(PAL.cream) };
  return {
    group, origin: ORIGIN, material: mat, marks, displays: room.displays, door, light, solids, inside, bodies, free, resolve, low: !!ctx.low,
    show(on) { group.visible = on; if (!on) { light.reset(); nudge = push = 0; for (const d of Object.values(room.displays)) d.hide(); } },
    /** A draught through the room, or a blow on the table: the lamps answer. 1 = the door, 4 = something heavy. They take a moment to gather swing. */
    stir(k = 1) { push = Math.max(push, k); },
    update(t, dt) {
      push *= Math.exp(-dt * .16); nudge += (push - nudge) * (1 - Math.exp(-dt * 6)); const A = .008 + .030 * nudge;
      for (const h of hung) { const p = t * 1.72 + h.i * 1.9, a = Math.sin(p) * A, c = Math.sin(p * .93 + 1.1) * A * .55; h.g.rotation.set(c, 0, a); down.set(0, -1, 0).applyEuler(h.g.rotation); const l = lamps[h.i]; l.dir.copy(down); l.pos.set(h.x, h.top, h.z).addScaledVector(down, h.L - .04); }
      const a = room.active, l = lamps[5]; if (a) a.tick(t, dt);
      // The sixth lamp is the lamp over the door, then the daylight behind it, or the projector's own beam falling on someone.
      if (D.k * D.open > .01) { l.pos.set(DOOR.x, 1.7, Z1 + 1.9); l.dir.set(.10, -.12, -1).normalize(); l.color.copy(five.day); l.cone = .44; l.range = 14; l.size = .35; l.power = .8 + 34 * D.k * D.open; }
      else if (a === room.displays.projector && a.on > .02 && room.throwing) { l.pos.copy(room.throwing.lens); l.dir.copy(room.throwing.dir); l.color.copy(five.cream); l.cone = room.throwing.cone; l.range = 7; l.size = .02; l.power = 2.4 * a.on; }
      else { l.pos.copy(five.pos); l.dir.set(0, -1, 0); l.color.copy(five.color); l.cone = 0; l.range = 5; l.size = .12; l.power = .8 * light.k[4]; }
    },
  };
}
