// WEST SIDE OF THE SQUARE: 3 Times Square, Paramount, One Astor Plaza, Marriott Marquis, the low 46th-47th
// block, 1585 Broadway, and the side-street rows behind them out to x = -150.
// One idea each: blue sail, ochre ziggurat with a clock, dark tower with four horns, stacked drawers under a
// saucer, oxblood / cream / ochre trio, folded screen of teal glass.
import { PAL } from '../style.js';
import { BUILDINGS } from '../layout.js';
import { Builder, rng, mix, signSkip, ring } from '../kit.js';
import { bunkerBay } from './hideout.js';

const PI = Math.PI;

// ---------------------------------------------------------------- plan helpers ([x,z] points, BUILDINGS order)

const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const wallLen = (p, i) => { const a = p[i], b = p[(i + 1) % p.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
const W = (b, p, i, fn) => b.wall(p[i], p[(i + 1) % p.length], fn);
/** Part of wall i, from u0 to u1 metres along it. */
const seg = (b, p, i, u0, u1, fn) => { const a = p[i], c = p[(i + 1) % p.length], L = wallLen(p, i); b.wall(lerp2(a, c, u0 / L), lerp2(a, c, u1 / L), fn); };
/** Move every edge of a convex footprint inward; d is a number or one distance per wall. */
function inset(p, d) {
  const n = p.length, e = p.map((a, i) => {
    const b = p[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    return [nx, nz, nx * a[0] + nz * a[1] - (Array.isArray(d) ? d[i] : d)];
  });
  return p.map((_, i) => { const [a1, b1, c1] = e[(i + n - 1) % n], [a2, b2, c2] = e[i], D = a1 * b2 - b1 * a2; return [(c1 * b2 - b1 * c2) / D, (a1 * c2 - c1 * a2) / D]; });
}
const rectPoly = (cx, cz, hw, hd) => [[cx - hw, cz + hd], [cx + hw, cz + hd], [cx + hw, cz - hd], [cx - hw, cz - hd]];
const arcPlan = (cx, cz, rx, rz, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]; });
const arcUp = (r, a0, a1, n, cy) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [Math.cos(a) * r, cy + Math.sin(a) * r]; });
/** Wall i of p folded like a paper screen: n facets (even), every other fold pushed in by amp. */
function folds(p, i, n, amp) {
  const a = p[i], c = p[(i + 1) % p.length], l = wallLen(p, i), nx = -(c[1] - a[1]) / l, nz = (c[0] - a[0]) / l;
  return Array.from({ length: n + 1 }, (_, k) => { const q = lerp2(a, c, k / n), d = k % 2 ? amp : 0; return [q[0] - nx * d, q[1] - nz * d]; });
}
const shade = (ctx, p, y0, y1) => ctx.casters.prism(p, y0, y1, { bottom: true });

// ---------------------------------------------------------------- small parts, all in a wall() frame

/** Block standing off a wall: front face, four sides, bevelled front edge. No back. */
function trim(b, x0, x1, y0, y1, z0, z1, c = 0) {
  const at = (k, z) => [[x0 + k, y0 + k, z], [x1 - k, y0 + k, z], [x1 - k, y1 - k, z], [x0 + k, y1 - k, z]];
  const K = at(0, z0), B = at(0, z1 - c), F = at(c, z1);
  b.rect(x0 + c, y0 + c, x1 - c, y1 - c, z1);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; b.face([K[i], K[j], B[j], B[i]]); if (c) b.face([B[i], B[j], F[j], F[i]]); }
}
/** Upright divider: front and two cheeks only. */
function post(b, x0, x1, y0, y1, z0, z1) {
  b.rect(x0, y0, x1, y1, z1);
  b.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
  b.face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0]);
}
const course = (b, len, y, h, d, hex, { c = .06, ol = d, or = d, k = 1 } = {}) => { b.paint(hex, { k }); trim(b, -ol, len + or, y, y + h, -.1, d, c); };

const DAY = [PAL.glassDark, { gloss: .8 }];
const lampAt = (g, k = .8) => [PAL.lamp, { glow: g, gloss: .22, k }];
/** Pane that fades from lo at the bottom to hi at the top: a lit ceiling seen through street reflections. */
function shine(b, x0, y0, x1, y1, z, hi, lo = DAY) {
  const v = (x, y, p) => { b.paint(p[0], p[1]); return b.vert(x, y, z, 0, 0, 1); };
  const a = v(x0, y0, lo), c = v(x1, y0, lo), d = v(x1, y1, hi), e = v(x0, y1, hi); b.tri(a, c, d); b.tri(a, d, e);
}

function doors(b, xm, z, w, h, frame) {
  const l = xm - w / 2, r = xm + w / 2;
  shine(b, l, .17, r, h, z, lampAt(.3, .7));
  b.paint(frame, { gloss: .2 });
  trim(b, l, l + .1, .17, h, z, z + .07); trim(b, xm - .07, xm + .07, .17, h, z, z + .07); trim(b, r - .1, r, .17, h, z, z + .07);
  trim(b, l, r, h - .13, h, z, z + .075);
  b.paint(PAL.ochre, { gloss: .3, k: .8 });
  trim(b, l, r, .17, .44, z, z + .085);
  trim(b, xm - .22, xm - .17, .9, 1.6, z, z + .15); trim(b, xm + .17, xm + .22, .9, 1.6, z, z + .15);
}

function awning(b, x0, x1, yTop, yLow, z0, z1, hex, stripe = null) {
  const n = stripe == null ? 1 : Math.max(3, Math.round((x1 - x0) / .6) | 1), v = .26;
  for (let i = 0; i < n; i++) {
    const a = x0 + (x1 - x0) * i / n, c = x0 + (x1 - x0) * (i + 1) / n; b.paint(i % 2 ? stripe : hex);
    const top = [[a, yTop, z0], [a, yLow, z1], [c, yLow, z1], [c, yTop, z0]], val = [[a, yLow - v, z1], [c, yLow - v, z1], [c, yLow, z1], [a, yLow, z1]];
    b.face(top, [0, 1, 1]); b.face(val, [0, 0, 1]);
  }
  b.paint(hex, { k: .72 });
  b.face([[x0, yTop, z0], [x0, yLow, z1], [x1, yLow, z1], [x1, yTop, z0]], [0, -1, -1]);
  b.face([[x0, yLow - v, z1], [x1, yLow - v, z1], [x1, yLow, z1], [x0, yLow, z1]], [0, 0, -1]);
  for (const x of [x0, x1]) for (const o of [-1, 1]) b.face([[x, yTop, z0], [x, yLow, z1], [x, yLow, z0]], [o, 0, 0]);
}

/** Flat hung canopy with a lit underside. */
function canopy(b, x0, x1, y, z0, z1, hex, { h = .5, rod = 1.7 } = {}) {
  b.paint(hex, { gloss: .15 }); trim(b, x0, x1, y, y + h, z0, z1, .06);
  b.paint(hex, { k: .8 }); trim(b, x0 - .06, x1 + .06, y + h, y + h + .09, z0, z1 + .06, .03);
  b.paint(PAL.lamp, { glow: .85, k: .85 }); b.face([[x0 + .3, y - .02, z0 + .2], [x1 - .3, y - .02, z0 + .2], [x1 - .3, y - .02, z1 - .3], [x0 + .3, y - .02, z1 - .3]], [0, -1, 0]);
  if (rod) { b.paint(PAL.soot); for (const x of [x0 + .5, x1 - .5]) b.tube([[x, y + h, z1 - .4], [x, y + h + rod, .05]], .05, 5); }
}

/** Bow-fronted theatre marquee: plan curve, lips top and bottom, bulbs under the top lip, blank face. */
function marquee(b, xm, rx, z0, d, y, h, hex, trimHex) {
  const plan = (g, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const a = PI - PI * i / n; return [xm + Math.cos(a) * (rx + g), z0 + Math.max(0, Math.sin(a)) ** .6 * (d + g)]; });
  b.paint(hex); b.prism(plan(0), y + .1, y + h);
  b.paint(trimHex, { gloss: .15 }); b.prism(plan(.12), y, y + .2, { bottom: true }); b.prism(plan(.1), y + h - .22, y + h + .06, { bottom: true });
  b.paint(PAL.lamp, { glow: .9, k: .85 }); b.prism(plan(-.45), y - .03, y + .05, { top: false, bottom: true });
  b.paint(PAL.lamp, { glow: 1.25 }); const p = plan(.04, 18); for (let i = 1; i < 18; i++) b.ball({ r: .07, x: p[i][0], y: y + h - .36, z: p[i][1], seg: 5, rows: 3 });
}

/**
 * Street level of a building, y 0 to h. Piers with plinths, recessed bays, blank fascia boards, a cornice.
 * kinds, one letter per bay, repeating: w window, d splayed doorway, s roller shutter. cell: the number of the bay that is the bunker's (hideout.js).
 */
function shop(b, len, { h = 6, bay = 5, pier = .8, stone, plinth = PAL.granite, frame = PAL.soot, board, kinds = 'wdw', awn = null, stripe = null, awnOn = 'w', lit = .8, seed = 1, el = .12, er = .12, cell = -1 }) {
  const n = Math.max(1, Math.round(len / bay)), bw = len / n, gh = h - 1.75, bar = gh - 1.05, back = -1.35, rnd = rng(seed);
  for (let i = 0; i <= n; i++) {
    const x0 = i === 0 ? -el : i * bw - pier / 2, x1 = i === n ? len + er : i * bw + pier / 2, g = .08;
    b.paint(plinth); trim(b, x0 - (i ? g : el && g), x1 + (i < n ? g : er && g), 0, .9, back, .2, .05);
    b.paint(stone); trim(b, x0, x1, .9, gh, back, .12, .05);
  }
  for (let i = 0; i < n; i++) {
    const l = i * bw + pier / 2, r = (i + 1) * bw - pier / 2, w = r - l, m = (l + r) / 2, kind = kinds[i % kinds.length];
    const hi = rnd() < lit ? lampAt(.42 + rnd() * .3) : [PAL.glass, { gloss: .7 }];
    const pane = (a, c) => {
      b.paint(plinth, { k: .85 }); trim(b, a, c, 0, .6, -.75, -.28, .04);
      shine(b, a, .6, c, gh, -.5, hi);
      b.paint(frame, { gloss: .2 }); trim(b, a, c, bar, bar + .12, -.52, -.36);
      const k = Math.round((c - a) / 1.55); for (let j = 1; j < k; j++) { const x = a + (c - a) * j / k; post(b, x - .035, x + .035, .6, gh, -.5, -.39); }
    };
    if (i === cell) bunkerBay(b, l, r, gh);
    else if (kind === 'w') pane(l, r);
    else if (kind === 's') {
      b.paint(PAL.steel, { k: .85 }); b.rect(l, .1, r, gh, -.55);
      b.paint(PAL.steel, { k: .7 }); for (let j = 0; j < 9; j++) { const y = .15 + (gh - .3) * j / 9; trim(b, l, r, y, y + .09, -.56, -.49); }
    } else {
      const dw = w > 3.6 ? 2.1 : 1.7, dl = m - dw / 2, dr = m + dw / 2, sp = .45;
      b.paint(PAL.paverDark); b.face([[l, .17, back], [r, .17, back], [r, .17, 0], [l, .17, 0]], [0, 1, 0]);
      if (w > 3.6) {
        pane(l, dl - sp); pane(dr + sp, r);
        for (const [p, q] of [[[dl - sp, -.5], [dl, -1.3]], [[dr, -1.3], [dr + sp, -.5]]]) b.wall(p, q, (s) => { b.paint(plinth, { k: .85 }); trim(b, 0, s, 0, .6, -.05, .04); shine(b, 0, .6, s, gh, 0, hi); });
      } else { b.paint(stone, { k: .85 }); trim(b, l, dl, 0, gh, back, -.25, .04); trim(b, dr, r, 0, gh, back, -.25, .04); }
      doors(b, m, -1.3, dw, 2.55, frame);
      b.paint(frame, { gloss: .2 }); trim(b, dl, dr, 2.55, 2.72, -1.33, -1.18);
      shine(b, dl, 2.72, dr, gh, -1.3, hi, lampAt(.35));
    }
  }
  b.paint(stone); trim(b, -el, len + er, gh, h - .4, back, .22, .05);
  for (let i = 0; i < n; i++) { b.paint(board); trim(b, i * bw + pier / 2 - .1, (i + 1) * bw - pier / 2 + .1, gh + .2, h - .6, .1, .32, .04); }
  b.paint(stone, { k: 1.06 }); trim(b, el ? -.45 : 0, er ? len + .45 : len, h - .4, h, -.1, .45, .1);
  if (awn != null) for (let i = 0; i < n; i++) if (i !== cell && awnOn.includes(kinds[i % kinds.length])) awning(b, i * bw + pier / 2 - .15, (i + 1) * bw - pier / 2 + .15, gh + .15, 3.36, .22, 1.5, awn, stripe);
}

/** Heavy lintels on the same grid facade() uses (not on the top floor, the cornice sits there). */
function hoods(b, len, { y0, y1, floorH, bayW, pier, margin = 0, skip = null }, hex) {
  const nF = Math.max(1, Math.round((y1 - y0) / floorH)), fh = (y1 - y0) / nF, nB = Math.max(1, Math.round((len - 2 * margin) / bayW)), bw = (len - 2 * margin) / nB;
  b.paint(hex);
  for (let f = 0; f < nF - 1; f++) for (let i = 0; i < nB; i++) {
    const x0 = margin + i * bw + pier / 2, x1 = margin + (i + 1) * bw - pier / 2, a = y0 + f * fh, c = a + fh;
    if (skip && (skip(x0, x1, a, c) || skip(x0, x1, c, c + .5))) continue;
    trim(b, x0 - .24, x1 + .24, c - .03, c + .42, 0, .2);
  }
}

/** One storey of true arched windows: deep reveals, a raised arch ring with keystone, a thick sill. glass null leaves an open niche. */
function arches(b, len, { y0, y1, n, pier = 1.4, spandrel = 1.2, head = .8, recess = .55, margin = 0, wall, tr, ringW = .42, glass = PAL.glass, frame = null, lit = .25, seed = 1, skip = null, segs = 8 }) {
  const rnd = rng(seed), bw = (len - 2 * margin) / n;
  b.paint(wall); for (let i = 0; i <= n; i++) b.rect(i === 0 ? 0 : margin + i * bw - pier / 2, y0, i === n ? len : margin + i * bw + pier / 2, y1);
  for (let i = 0; i < n; i++) {
    const x0 = margin + i * bw + pier / 2, x1 = margin + (i + 1) * bw - pier / 2, xm = (x0 + x1) / 2, R = (x1 - x0) / 2, a = y0 + spandrel, top = y1 - head, ry = Math.min(R, (top - a) * .55), sp = top - ry, on = rnd() < lit;
    b.paint(wall);
    if (skip && skip(x0, x1, y0, y1)) { b.rect(x0, y0, x1, y1); continue; }
    const pt = (k, g) => { const t = PI * k / segs; return [xm - Math.cos(t) * (R + g), sp + Math.sin(t) * (ry + g)]; };
    if (spandrel) b.rect(x0, y0, x1, a);
    for (let k = 0; k < segs; k++) { const p = pt(k, 0), q = pt(k + 1, 0); b.face([[p[0], p[1], 0], [q[0], q[1], 0], [q[0], y1, 0], [p[0], y1, 0]], [0, 0, 1]); }
    b.paint(wall, { k: .7 });
    for (let k = 0; k < segs; k++) { const p = pt(k, 0), q = pt(k + 1, 0); b.face([[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], -recess], [p[0], p[1], -recess]], [xm - (p[0] + q[0]) / 2, sp - (p[1] + q[1]) / 2, 0]); }
    b.face([[x0, a, 0], [x0, a, -recess], [x0, sp, -recess], [x0, sp, 0]], [1, 0, 0]); b.face([[x1, a, 0], [x1, a, -recess], [x1, sp, -recess], [x1, sp, 0]], [-1, 0, 0]);
    if (glass != null) shine(b, x0, a, x1, top, -recess, on ? lampAt(.55) : [glass, { gloss: .75 }], on ? lampAt(.35, .6) : DAY);
    if (frame != null) {
      b.paint(frame, { gloss: .15 }); const z = -recess + .07;
      for (const x of R > 1.7 ? [xm - R / 3, xm + R / 3] : [xm]) b.rect(x - .09, a, x + .09, top, z);
      b.rect(x0, sp - .1, x1, sp + .1, z);
    }
    b.paint(tr);
    for (let k = 0; k < segs; k++) {
      const p = pt(k, 0), q = pt(k + 1, 0), P = pt(k, ringW), Q = pt(k + 1, ringW), o = [(p[0] + q[0]) / 2 - xm, (p[1] + q[1]) / 2 - sp, 0], z = .2;
      b.face([[p[0], p[1], z], [q[0], q[1], z], [Q[0], Q[1], z], [P[0], P[1], z]], [0, 0, 1]);
      b.face([[P[0], P[1], 0], [Q[0], Q[1], 0], [Q[0], Q[1], z], [P[0], P[1], z]], o);
      b.face([[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], z], [p[0], p[1], z]], [-o[0], -o[1], 0]);
    }
    trim(b, xm - .32, xm + .32, top - .12, top + ringW + .22, 0, .36);
    if (spandrel) trim(b, x0 - .22, x1 + .22, a - .3, a, -recess, .3);
  }
}

/** Stone blocks up a corner. dir 1: from x to the right (start of a wall), -1: to the left (end of a wall). */
function quoins(b, x, dir, y0, y1, hex, ph = 0) {
  b.paint(hex);
  for (let j = 0; y0 + j * 1.75 + 1.05 < y1; j++) { const w = (j + ph) % 2 ? 1 : 1.6, y = y0 + j * 1.75; trim(b, dir > 0 ? x - .18 : x - w, dir > 0 ? x + w : x + .18, y, y + 1.05, -.05, .18, .05); }
}

/** Oversized cornice: frieze, wedge-shaped brackets, a thick slab and a second lip over it. */
function cornice(b, len, y, { h = 2, d = 1.1, hex, step = 2.4, ol = 0, or = 0 }) {
  b.paint(hex, { k: .92 }); trim(b, -(ol && .16), len + (or && .16), y, y + h * .6, -.1, .16, .04);
  const n = Math.max(2, Math.round(len / step)), w = Math.min(.3, step * .12), a = y + h * .06, m = y + h * .36, t = y + h * .61, z = d * .8; b.paint(hex);
  for (let i = 0; i <= n; i++) {
    const x = w + .08 + (len - 2 * w - .16) * i / n, l = x - w, r = x + w;
    b.face([[l, a, .14], [r, a, .14], [r, m, z], [l, m, z]], [0, -1, 1]); b.rect(l, m, r, t, z);
    b.face([[l, a, .14], [l, m, z], [l, t, z], [l, t, .14]], [-1, 0, 0]); b.face([[r, a, .14], [r, m, z], [r, t, z], [r, t, .14]], [1, 0, 0]);
  }
  trim(b, -ol * d, len + or * d, y + h * .6, y + h * .85, -.1, d, .08);
  b.paint(hex, { k: 1.08 }); const e = d + .22; trim(b, -ol * e, len + or * e, y + h * .85, y + h, -.1, e, .06);
}

/** Iron fire escape, drawn heavy: a landing per entry of ys, stairs folding back and forth, a drop ladder down to foot. */
function escape(b, x, w, ys, foot, hex = PAL.soot) {
  const d = 1.3, r = x + w; b.paint(hex, { k: 1.1 });
  ys.forEach((y, i) => {
    trim(b, x, r, y - .15, y, .02, d); trim(b, x, r, y + .92, y + 1.03, d - .1, d);
    for (const p of [x, r - .09]) post(b, p, p + .09, y + .92, y + 1.03, .02, d - .1);
    for (let k = 0; k <= 5; k++) { const p = x + (w - .08) * k / 5; post(b, p, p + .08, y, y + .92, d - .09, d - .01); }
    for (const p of [x + .45, r - .45]) for (const o of [-1, 1]) b.face([[p + o * .06, y - .15, .02], [p + o * .06, y - .15, d - .1], [p + o * .06, y - 1, .02]], [o, 0, 0]);
    if (i === ys.length - 1) return;
    const up = ys[i + 1] - y, xa = i % 2 ? r - .7 : x + .7, xb = i % 2 ? x + 1.2 : r - 1.2, dx = xb - xa, L = Math.hypot(dx, up), a = Math.atan2(up, dx);
    for (const z of [.36, .96]) b.at({ x: xa, y, z, rz: a }, () => trim(b, 0, L, -.11, .11, 0, .08));
    for (let k = 1; k < 7; k++) { const tx = xa + dx * k / 7, ty = y + up * k / 7; trim(b, tx - .17, tx + .17, ty - .04, ty + .04, .42, .98); }
  });
  const y = ys[0], lx = r - 1.3; for (const p of [lx, lx + .55]) post(b, p, p + .08, foot, y + .9, d + .01, d + .08);
  for (let q = foot + .35; q < y - .1; q += .45) trim(b, lx, lx + .63, q, q + .07, d + .01, d + .07);
}

/** Wooden rooftop water tank: short fat barrel, wide conical hat, thick legs. */
function tank(b, x, y, z, s = 1) {
  b.at({ x, y, z, s }, () => {
    b.paint(PAL.soot); for (const i of [-1, 1]) for (const j of [-1, 1]) b.box({ w: .32, h: 2.7, d: .32, x: i * 1.35, z: j * 1.35 });
    for (const j of [-1, 1]) { b.box({ w: 2.8, h: .22, d: .2, y: 1.2, z: j * 1.35 }); b.box({ w: .2, h: .22, d: 2.8, x: j * 1.35, y: 1.2 }); }
    b.box({ w: 4.3, h: .34, d: 4.3, y: 2.6, ch: .06 });
    b.paint(mix(PAL.rust, PAL.umber, .35)); b.cyl({ r: 2.15, r2: 2.0, h: 3.5, y: 2.94, seg: 14 });
    b.paint(PAL.soot); for (const [q, r] of [[3.5, 2.17], [5.1, 2.1]]) b.loft([ring({ y: q, rx: r, n: 14 }), ring({ y: q + .16, rx: r, n: 14 })], { capStart: false, capEnd: false });
    b.paint(mix(PAL.slate, PAL.umber, .35)); b.lathe([[2.5, 6.4], [2.5, 6.56], [.14, 8.7]], 14, { flat: true });
  });
}

/** Turned form with crisp edges: one separate skin per profile step. Heights must keep rising. */
function turn(b, prof, sg) { for (let i = 0; i < prof.length - 1; i++) { const r = (k) => ring({ y: prof[k][1], rx: prof[k][0], n: sg }); b.loft([r(i), r(i + 1)], { capStart: false, capEnd: i === prof.length - 2 }); } }
/** As turn(), but open at the end (a ring, not a disc). */
function turn2(b, prof, sg) { for (let i = 0; i < prof.length - 1; i++) b.loft([ring({ y: prof[i][1], rx: prof[i][0], n: sg }), ring({ y: prof[i + 1][1], rx: prof[i + 1][0], n: sg })], { capStart: false, capEnd: false }); }

/** Back walls: broad plain masonry with the odd small window. */
const blind = (b, len, y0, y1, hex, seed) => b.facade(len, { y0, y1, floorH: 8.4, bayW: 8.6, pier: 6.2, spandrel: 6, wall: hex, glass: PAL.glassDark, lit: .08, seed, flatAbove: 0 });
const quadWall = (b, p, i, y0, y1, hex, k = 1) => { b.paint(hex, { k }); W(b, p, i, (l) => b.rect(0, y0, l, y1)); };
const roof = (b, p, y, hex = PAL.paverDark) => { b.paint(hex); b.prism(p, y - .5, y, { walls: false }); };
/** One facade bay per edge of a curved plan. */
const curtain = (b, pts, o) => { for (let i = 0; i < pts.length - 1; i++) b.wall(pts[i], pts[i + 1], (l) => b.facade(l, { ...o, bayW: l, seed: o.seed + i })); };
const along = (b, pts, fn) => { for (let i = 0; i < pts.length - 1; i++) b.wall(pts[i], pts[i + 1], (l) => fn(l, i)); };

// ---------------------------------------------------------------- 3 Times Square: the blue sail

function ts3(ctx) {
  const b = new Builder(), B = BUILDINGS.ts3, P = B.poly, cream = mix(PAL.bone, PAL.cream, .5), deep = mix(PAL.slate, PAL.navy, .55), stone = mix(PAL.granite, PAL.slate, .4);
  const R = 2.6, corner = arcPlan(-15 - R, 225 - R, R, R, PI / 2, 0, 5), top = 52; // the high poster on wall 1 ends at y 50
  const pod = [P[0], ...corner, P[2], P[3]];
  const street = { h: 7, bay: 5.6, pier: .7, stone, plinth: PAL.slate, frame: PAL.steel, board: PAL.soot, lit: .9 };
  const body = { y0: 7, y1: top, floorH: 5.6, bayW: 6.6, pier: 1.1, spandrel: 1.7, recess: .5, wall: deep, span: mix(PAL.steel, PAL.slate, .35), glass: [PAL.glassBlue, PAL.glass], frame: PAL.steel, mull: 1, lit: .14 };
  const cap = (l, o) => course(b, l, top, 1.8, .6, cream, { c: .12, ...o });

  seg(b, P, 0, 0, 47 - R, (l) => { shop(b, l, { ...street, kinds: 'wdww', seed: 11, el: 0, er: 0 }); b.facade(l, { ...body, seed: 12 }); cap(l, { ol: 0, or: 0 }); });
  seg(b, P, 1, R, 56, (l) => { shop(b, l, { ...street, kinds: 'wwdww', seed: 13, el: 0 }); b.facade(l, { ...body, seed: 14, skip: signSkip(B, 1, R) }); cap(l, { ol: 0 }); canopy(b, l * .5 - 3.2, l * .5 + 3.2, 5.45, .2, 2.7, PAL.steel, { rod: 0 }); });
  W(b, P, 2, (l) => { shop(b, l, { ...street, kinds: 'wdwws', seed: 15, er: 0, cell: 1 }); b.facade(l, { ...body, seed: 16 }); cap(l, { or: 0 }); });
  W(b, P, 3, (l) => blind(b, l, 18, top + 1.8, deep, 17));
  // Rounded corner on 42nd Street
  along(b, corner, (l) => {
    b.paint(PAL.slate); trim(b, -.05, l + .05, 0, .9, -.3, .2, .04);
    shine(b, 0, .9, l, 5.25, 0, lampAt(.6));
    b.paint(PAL.steel, { gloss: .2 }); post(b, -.04, .04, .9, 5.25, -.05, .1); trim(b, 0, l, 4.1, 4.22, -.05, .09);
    b.paint(stone); trim(b, -.05, l + .05, 5.25, 6.6, -.3, .22, .04); b.paint(stone, { k: 1.06 }); trim(b, -.08, l + .08, 6.6, 7, -.1, .45, .08);
  });
  curtain(b, corner, { ...body, pier: .1, frame: null, recess: .1, seed: 18 });
  along(b, corner, (l) => cap(l, { ol: .1, or: .1 }));
  roof(b, pod, top + .4);

  // Pale stone slab standing behind the sail: thick upright ribs, few bays
  const S = [[-60, 221], [-20, 221], [-20, 172], [-60, 172]], y1 = 114;
  const grid = { y0: top, y1, floorH: 5.2, bayW: 6.2, pier: 2.3, spandrel: 1.7, rib: .5, wall: cream, span: mix(PAL.sand, PAL.umber, .35), glass: [PAL.glassDark, PAL.glass], frame: null, lit: .12, flatAbove: 74 };
  const lid = (l, o) => course(b, l, y1 - .4, 3, .9, cream, { c: .15, k: 1.05, ...o });
  seg(b, S, 0, 0, 16, (l) => { b.facade(l, { ...grid, seed: 21 }); lid(l, { or: 0 }); });
  seg(b, S, 1, 31, 49, (l) => { b.facade(l, { ...grid, seed: 22 }); lid(l, { ol: 0 }); });
  W(b, S, 2, (l) => { b.facade(l, { ...grid, seed: 23 }); lid(l); });
  W(b, S, 3, (l) => { b.facade(l, { ...grid, bayW: 9.8, pier: 5, seed: 24, flatAbove: 0 }); lid(l); });
  roof(b, S, y1 + .8);
  const pent = [[-57, 218], [-46, 218], [-28, 189], [-28, 176], [-57, 176]];
  b.paint(PAL.slate); b.prism(pent, y1, 123); for (let i = 0; i < 4; i++) W(b, pent, i, (l) => course(b, l, 121.4, 1.8, .4, PAL.steel, { ol: 0, or: 0 }));

  // The sail: eight big facets round the 42nd Street corner, four broad bands of colour with cream belts between
  const curve = arcPlan(-34, 197, 19, 28, PI / 2, 0, 8), wedge = [[-44, 225], ...curve, [-15, 191], [-44, 191]], loop = [...wedge, wedge[0]], wt = 128, bh = (wt - top) / 4;
  const tones = [
    { wall: PAL.steel, span: PAL.glassBlue, glass: [PAL.glassTeal, mix(PAL.glassTeal, PAL.navy, .4)] },
    { wall: PAL.bone, span: PAL.steel, glass: [mix(PAL.glassBlue, PAL.steel, .4), mix(PAL.glassBlue, PAL.steel, .6)] },
  ];
  along(b, loop, (l, i) => {
    for (let k = 0; k < 4; k++) {
      b.facade(l, { y0: top + k * bh, y1: top + (k + 1) * bh, floorH: 4.75, bayW: l > 8 ? 5.4 : l, pier: .4, spandrel: 1.05, gloss: .9, lit: .08, flatAbove: 0, seed: 30 + i * 4 + k, ...tones[k % 2] });
      if (k) course(b, l, top + k * bh - .7, 1.4, .45, cream, { c: 0, ol: .1, or: .1 });
    }
    course(b, l, wt - .4, 2, .65, cream, { c: .1, ol: .12, or: .12, k: 1.05 });
    // Open crown: three heavy hoops on posts
    b.paint(cream); for (const y of [132, 135.4, 138.8]) b.box({ w: l + .5, h: 1.05, d: .8, x: l / 2, y, z: -.1 });
    b.paint(PAL.steel); b.box({ w: .6, h: 139 - wt, d: .6, x: .3, y: wt + .6, z: -.15 });
  });
  roof(b, wedge, wt + .8);
  // Mast fin where sail and slab meet
  b.paint(cream); b.extrude([[-29, top], [-13, top], [-13, 153], [-15.6, 153], [-29, 126]], 1.7, 190.1);
  b.paint(deep); for (const z of [189.22, 190.98]) b.extrude([[-14.8, top + 5], [-13.9, top + 5], [-13.9, 149], [-14.8, 149]], .08, z);

  shade(ctx, inset(P, .4), 0, top); shade(ctx, inset(S, .4), top, y1); shade(ctx, inset(wedge, .4), top, wt);
  ctx.add('west-ts3', b);
}

// ---------------------------------------------------------------- Paramount Building: the ochre ziggurat with the clock

function paramount(ctx) {
  const b = new Builder(), B = BUILDINGS.paramount, P = B.poly, lime = PAL.cream, buff = mix(PAL.ochre, PAL.rust, .42), dark = mix(PAL.rust, PAL.oxblood, .5), cx = -38.5, cz = 120, y1 = 46, yL = 19.6; // belt above the posters (y 9 to 17)
  const glass = [PAL.glassDark, PAL.glass];
  const base = { y0: 6.5, y1: yL, floorH: 6.5, bayW: 5.8, pier: 2, spandrel: 2.1, recess: .5, wall: lime, span: lime, glass, frame: PAL.bottle, mull: 1, bar: 1, lit: .2, sill: PAL.limestone };
  const body = { y0: yL, y1, floorH: 5.28, bayW: 5.8, pier: 2.4, spandrel: 1.7, recess: .5, wall: buff, span: dark, glass, frame: PAL.bottle, mull: 1, lit: .14, sill: lime };
  const street = { h: 6.5, bay: 5.7, pier: .95, stone: lime, plinth: PAL.granite, frame: PAL.umber, board: PAL.bottle, lit: .85 };
  const upper = (l, o, s) => { b.facade(l, { ...base, ...o, seed: s }); b.facade(l, { ...body, ...o, seed: s + 1 }); };
  const belts = (l, e) => { course(b, l, yL - .5, 1.2, .5, lime, { c: .1, ...e }); course(b, l, y1 - .8, 2.6, .7, lime, { c: .15, ...e }); };

  W(b, P, 0, (l) => { shop(b, l, { ...street, kinds: 'wdwwwwdw', seed: 101, el: 0 }); upper(l, {}, 102); belts(l, { ol: 0 }); }); // flush at the party wall, or it runs onto the neighbour's front
  seg(b, P, 1, 0, 23, (l) => { shop(b, l, { ...street, kinds: 'wdww', awn: PAL.bottle, seed: 104, er: 0 }); upper(l, { skip: signSkip(B, 1) }, 105); belts(l, { or: 0 }); });
  seg(b, P, 1, 39, 62, (l) => { shop(b, l, { ...street, kinds: 'wwdw', awn: PAL.bottle, seed: 107, el: 0 }); upper(l, { skip: signSkip(B, 1, 39) }, 108); belts(l, { ol: 0 }); });
  W(b, P, 2, (l) => { shop(b, l, { ...street, kinds: 'wdwwwwdw', seed: 110, er: 0 }); upper(l, {}, 111); belts(l, { or: 0 }); });
  W(b, P, 3, (l) => blind(b, l, 18, y1 + 1.8, buff, 113));

  // Theatre entrance: one huge deep arch, bronze window, curved marquee
  seg(b, P, 1, 23, 39, (l) => {
    b.facade(l, { ...body, bayW: 5.33, seed: 114 }); course(b, l, y1 - .8, 2.6, .7, lime, { c: .15, ol: 0, or: 0 });
    b.paint(lime); for (const x of [0, l]) trim(b, x - 1, x + 1, yL, y1 + 4.4, -.1, .95, .18);
    b.at({ x: l / 2 }, () => {
      const r = 6.2, sp = 9.4, bronze = mix(PAL.ochre, PAL.umber, .55), yA = yL;
      b.paint(buff); b.extrude([[-8, 0], [-r, 0], ...arcUp(r, PI, 0, 16, sp), [r, 0], [8, 0], [8, yA], [-8, yA]], 2, -.7);
      b.paint(lime); b.extrude([[-7.2, 0], ...arcUp(7.2, PI, 0, 16, sp), [7.2, 0], [6.1, 0], ...arcUp(6.1, 0, PI, 16, sp), [-6.1, 0]], .6, .45);
      b.extrude([[-.65, 15.2], [.65, 15.2], [1.15, 18.1], [-1.15, 18.1]], 1, .6);
      b.paint(PAL.granite); for (const s of [-1, 1]) trim(b, s < 0 ? -8.05 : 7.25, s < 0 ? -7.25 : 8.05, 0, 1.1, -.1, .42, .06);
      b.paint(lime, { k: 1.06 }); trim(b, -8, 8, yA - 1.2, yA + .7, 0, 1, .18);
      shine(b, -r, 5.6, r, sp + r, -1.6, [PAL.glassBlue, { gloss: .75 }], lampAt(.6));
      shine(b, -r, 0, r, 5.6, -1.62, lampAt(.7), [PAL.umber, {}]);
      b.paint(bronze, { gloss: .2 });
      for (const x of [-2.1, 2.1]) trim(b, x - .14, x + .14, 3.1, sp + Math.sqrt(r * r - x * x) + .05, -1.62, -1.3);
      for (const y of [7.8, 11.6]) { const x = y > sp ? Math.sqrt(r * r - (y - sp) ** 2) : r; trim(b, -x, x, y - .14, y + .14, -1.62, -1.33); }
      trim(b, -r, r, 2.75, 3.15, -1.62, -1.25, .04); for (const x of [-r, r - .4]) trim(b, x, x + .4, 0, 2.75, -1.62, -1.25);
      for (const x of [-4.35, -1.45, 1.45, 4.35]) doors(b, x, -1.55, 2.9, 2.75, bronze);
      b.paint(PAL.paverDark); b.face([[-r, .17, -1.62], [r, .17, -1.62], [r, .17, .15], [-r, .17, .15]], [0, 1, 0]);
      marquee(b, 0, 6.2, .1, 2.65, 4.2, 1.5, PAL.oxblood, bronze);
    });
  });
  roof(b, P, y1 + .3);

  // Setbacks: five steps, each with a thick cream collar, blocky corner urns and a stepped crest
  const tiers = [[21, 27.5, 46, 56], [18.4, 23.6, 56, 65], [15.7, 19.6, 65, 74], [13, 15.6, 74, 82], [10.4, 11.6, 82, 90]];
  tiers.forEach(([hw, hd, a, c], k) => {
    const T = rectPoly(cx, cz, hw, hd);
    for (let i = 0; i < 4; i++) W(b, T, i, (l) => {
      b.facade(l, { ...body, y0: a, y1: c, floorH: 4.6, bayW: 4.8, pier: 2.2, spandrel: 1.5, margin: 1.6, frame: i === 3 ? null : PAL.bottle, sill: false, flatAbove: i === 3 ? 0 : 75, seed: 120 + k * 4 + i });
      course(b, l, c - .8, 2.2, .5, lime, { c: .12 });
      b.paint(lime);
      if (k < 4) { trim(b, l / 2 - 3, l / 2 + 3, c + 1.4, c + 2.8, -.7, .45, .1); trim(b, l / 2 - 1.6, l / 2 + 1.6, c + 2.8, c + 4.2, -.7, .35, .1); }
      for (const x of [l / 2 - 3.4, l / 2 + 3.4]) trim(b, x - .5, x + .5, a, c + 2.2, -.1, .75, .1);
    });
    b.paint(lime); for (const [x, z] of T) { b.box({ w: 2.3, h: 3, d: 2.3, x, z, y: c - .9, ch: .25 }); b.box({ w: 1.3, h: 1.3, d: 1.3, x, z, y: c + 2.1, ch: .3 }); }
    roof(b, T, c + .2); shade(ctx, inset(T, .3), a - 1, c);
  });

  // Clock tower, lantern and an outsize globe
  const C = rectPoly(cx, cz, 7.6, 7.6), yc = 102.7;
  b.paint(buff); b.prism(C, 95, 111);
  for (let i = 0; i < 4; i++) W(b, C, i, (l) => {
    b.facade(l, { ...body, y0: 90, y1: 95, floorH: 5, bayW: 4, pier: 1.6, margin: 1.4, frame: null, sill: false, seed: 150 + i });
    b.paint(lime); for (const x of [-.4, l - 1.1]) trim(b, x, x + 1.5, 90, 113, -.1, .42, .1);
    course(b, l, 95, 1, .4, lime); course(b, l, 109.6, 2, .7, lime, { c: .14 });
    b.at({ x: l / 2, y: yc, s: 1.2 }, () => {
      b.paint(lime); b.at({ rx: PI / 2 }, () => turn2(b, [[5.1, 0], [5.1, .45], [4.35, .62]], 32));
      const disc = (r, z) => b.face(Array.from({ length: 32 }, (_, j) => [Math.cos(j / 16 * PI) * r, Math.sin(j / 16 * PI) * r, z]));
      b.paint(PAL.cream, { glow: .5 }); disc(4.4, .48); b.paint(PAL.ochre, { k: .95 }); disc(2.1, .5);
      b.paint(PAL.umber); for (let h = 0; h < 12; h++) b.at({ rz: -h * PI / 6 }, () => trim(b, h % 3 ? -.14 : -.26, h % 3 ? .14 : .26, h % 3 ? 3.4 : 2.8, 4.1, .46, .56));
      b.paint(PAL.ink); b.at({ rz: -170 * PI / 180 }, () => b.extrude([[-.28, -.7], [.28, -.7], [.42, 1.5], [0, 2.7], [-.42, 1.5]], .08, .62));
      b.at({ rz: -240 * PI / 180 }, () => b.extrude([[-.2, -.9], [.2, -.9], [.3, 2.4], [0, 3.9], [-.3, 2.4]], .08, .74));
      b.at({ rx: PI / 2 }, () => b.cyl({ r: .45, h: .4, y: .45, seg: 12 }));
    });
  });
  roof(b, C, 111.2);
  const D = rectPoly(cx, cz, 5.4, 5.4); b.paint(lime); b.prism(D, 111, 114.4); for (let i = 0; i < 4; i++) W(b, D, i, (l) => course(b, l, 113.2, 1.2, .4, lime, { k: 1.06 }));
  b.at({ x: cx, z: cz }, () => {
    b.paint(PAL.copper); b.lathe([[4.6, 114.3], [4.6, 115.8], [2.9, 117.3], [2.5, 118]], 8, { flat: true });
    b.paint(PAL.lamp, { glow: .75, gloss: .4 }); b.ball({ r: 4, y: 121.4, seg: 20, rows: 12 });
    b.paint(PAL.copper, { k: .85 }); for (const ry of [0, PI / 3, PI * 2 / 3]) b.at({ y: 121.4, ry }, () => b.tube(Array.from({ length: 21 }, (_, i) => [Math.cos(i / 10 * PI) * 4.03, Math.sin(i / 10 * PI) * 4.03, 0]), .15, 4, { capStart: false, capEnd: false }));
    b.loft([ring({ y: 121.1, rx: 4.12, n: 20 }), ring({ y: 121.7, rx: 4.12, n: 20 })], { capStart: false, capEnd: false });
  });
  shade(ctx, inset(P, .4), 0, y1); shade(ctx, inset(C, .3), 89, 111); shade(ctx, inset(D, .8), 111, 124);
  ctx.add('west-paramount', b);
}

// ---------------------------------------------------------------- One Astor Plaza: the dark tower with four horns

function astor(ctx) {
  const b = new Builder(), B = BUILDINGS.astor, P = B.poly, dark = mix(PAL.umber, PAL.oxblood, .3), pit = mix(PAL.umber, PAL.soot, .55), stone = mix(PAL.concrete, PAL.umber, .38), light = PAL.cream, pt = 49, y1 = 176; // signs on wall 1 reach y 46
  const street = { h: 7, bay: 6.2, pier: 1.1, stone, plinth: PAL.umber, frame: PAL.soot, board: PAL.umber, lit: .85 };
  const body = { y0: 7, y1: pt, floorH: 6, bayW: 7.4, pier: 2, spandrel: 1.9, recess: .55, wall: dark, span: pit, glass: [PAL.glassDark, PAL.glass], frame: PAL.soot, mull: 1, lit: .16 };
  const cap = (l) => course(b, l, pt - .8, 3, .7, light, { c: .16 });
  W(b, P, 0, (l) => { shop(b, l, { ...street, kinds: 'wdww', seed: 201, el: 0 }); b.facade(l, { ...body, seed: 202 }); cap(l); });
  W(b, P, 1, (l) => {
    shop(b, l, { ...street, kinds: 'wdwwdwwdww', seed: 203 }); b.facade(l, { ...body, seed: 204, skip: signSkip(B, 1) }); cap(l);
    canopy(b, l * .45 - 4.5, l * .45 + 4.5, 5.5, .2, 2.8, PAL.umber, { h: .7, rod: 1.6 });
  });
  W(b, P, 2, (l) => { shop(b, l, { ...street, kinds: 'wwdws', seed: 205, er: 0, cell: 1 }); b.facade(l, { ...body, seed: 206 }); cap(l); });
  W(b, P, 3, (l) => blind(b, l, 18, pt + 2, dark, 207));
  roof(b, P, pt + .6);

  const T = [[-61, 66], [-21, 66], [-21, 14], [-61, 14]];
  for (let i = 0; i < 4; i++) W(b, T, i, (l) => {
    b.facade(l, { y0: pt, y1: y1 - 5, floorH: 5.3, bayW: 5.4, pier: 1.7, spandrel: 1.8, rib: .9, margin: 4, wall: dark, span: pit, glass: [PAL.glassDark, mix(PAL.glassDark, PAL.umber, .35)], gloss: .6, lit: .12, seed: 210 + i, flatAbove: 0 });
    b.paint(dark, { k: 1.12 }); trim(b, 0, l, y1 - 5, y1 + 2.4, -.1, 1, .1);
    // Broad cream corners that sweep up into the horns
    b.paint(light); trim(b, -1.4, 3.9, pt, y1 - 18, -.1, 1.4, .25); trim(b, l - 3.9, l + 1.4, pt, y1 - 18, -.1, 1.4, .25);
    const horn = [[-1.5, y1 - 20], [4.4, y1 - 20], [16.5, y1 + 4], [6, y1 + 12], [.6, 214], [-1.5, 214]];
    b.extrude(horn, 2, .5); b.extrude(horn.map(([x, y]) => [l - x, y]), 2, .5);
  });
  roof(b, T, y1 + 1);
  const M = inset(T, 7); b.paint(PAL.umber, { k: .85 }); b.prism(M, y1, 188); for (let i = 0; i < 4; i++) W(b, M, i, (l) => { course(b, l, 181, 1.2, .3, PAL.granite, { c: 0 }); course(b, l, 186.4, 1.8, .4, PAL.granite, { c: 0 }); });
  shade(ctx, inset(P, .4), 0, pt); shade(ctx, inset(T, .4), pt, y1); shade(ctx, inset(M, .3), y1, 188);
  ctx.add('west-astor', b);
}

// ---------------------------------------------------------------- Marriott Marquis: stacked drawers under a saucer

/** Hotel floors as open drawers: long solid parapets with deep shadowed rooms between them. */
function decks(b, len, { y0, y1, fh, room, hex, seed }) {
  const m = 2.4, nF = Math.round((y1 - y0) / fh), f = (y1 - y0) / nF, nR = Math.max(1, Math.round((len - 2 * m) / room)), rw = (len - 2 * m) / nR, par = f * .5, deep = 1.6, rnd = rng(seed);
  b.paint(hex, { k: 1.05 }); trim(b, 0, m, y0, y1, -deep, .3, .15); trim(b, len - m, len, y0, y1, -deep, .3, .15); trim(b, m, len - m, y1 - .2, y1 + .2, -deep, .02);
  for (let i = 0; i < nF; i++) {
    const a = y0 + i * f; b.paint(hex); trim(b, m, len - m, a, a + par, -deep, 0);
    for (let r = 0; r < nR; r++) {
      const x = m + r * rw; if (rnd() < .2) b.paint(PAL.lamp, { glow: .6, gloss: .2, k: .72 }); else b.paint(r % 2 ? PAL.glassDark : PAL.navy, { gloss: .6, k: .85 + rnd() * .3 });
      b.rect(x, a + par, x + rw, a + f, -deep);
      if (r) { b.paint(hex, { k: .82 }); post(b, x - .28, x + .28, a + par, a + f, -deep, -.3); }
    }
  }
}

function marriott(ctx) {
  const b = new Builder(), B = BUILDINGS.marriott, P = B.poly, conc = mix(PAL.bone, PAL.concrete, .18), podC = mix(PAL.concrete, PAL.umber, .4), shadeC = mix(PAL.concrete, PAL.granite, .3), pt = 54.5, y1 = 148; // posters on wall 1 reach y 52
  const street = { h: 7, bay: 6.4, pier: 1.2, stone: conc, plinth: PAL.granite, frame: PAL.soot, board: PAL.slate, lit: .9 };
  const body = { y0: 7, y1: pt, floorH: 5.9, bayW: 8.4, pier: 1.2, spandrel: 2.9, recess: .8, wall: podC, span: podC, glass: [PAL.glassDark, PAL.glass], frame: PAL.slate, mull: 2, lit: .2 };
  const cap = (l) => course(b, l, pt - .5, 3.4, 1, conc, { c: .2 });
  W(b, P, 0, (l) => { shop(b, l, { ...street, kinds: 'wdwws', seed: 301, el: 0 }); b.facade(l, { ...body, seed: 302 }); cap(l); canopy(b, l * .72 - 5, l * .72 + 5, 5.5, .2, 2.7, PAL.slate, { h: .8 }); });
  W(b, P, 1, (l) => {
    shop(b, l, { ...street, kinds: 'wwdwwddwwd', seed: 303 }); b.facade(l, { ...body, seed: 304, skip: signSkip(B, 1) }); cap(l);
    canopy(b, l / 2 - 6.4, l / 2 + 6.4, 5.5, .2, 2.85, PAL.slate, { h: .8, rod: 1.6 });
  });
  W(b, P, 2, (l) => { shop(b, l, { ...street, kinds: 'wdwsw', seed: 305, er: 0 }); b.facade(l, { ...body, seed: 306 }); cap(l); });
  W(b, P, 3, (l) => blind(b, l, 18, pt + 2.9, podC, 307));
  roof(b, P, pt + .6);

  // Two room slabs with the deep slot between them
  const T = inset(P, [2, 3, 2, 1]), L = wallLen(T, 1), d = [(T[2][0] - T[1][0]) / L, (T[2][1] - T[1][1]) / L], n = [-d[1], d[0]];
  const pt2 = (u, back) => [T[1][0] + d[0] * u - n[0] * back, T[1][1] + d[1] * u - n[1] * back];
  const A = pt2(L / 2 - 6, 0), A2 = pt2(L / 2 - 6, 15), E2 = pt2(L / 2 + 6, 15), E = pt2(L / 2 + 6, 0), outline = [T[0], T[1], A, A2, E2, E, T[2], T[3]];
  const rooms = { y0: pt, y1, fh: 5.2, room: 6.4, hex: conc };
  W(b, outline, 0, (l) => decks(b, l, { ...rooms, seed: 311 }));
  W(b, outline, 1, (l) => decks(b, l, { ...rooms, seed: 312 }));
  W(b, outline, 2, (l) => blind(b, l, pt, y1, shadeC, 313));
  W(b, outline, 3, (l) => b.facade(l, { y0: pt, y1, floorH: 5.2, bayW: 4, pier: .9, spandrel: 1.1, wall: PAL.navy, span: PAL.slate, glass: [PAL.glassDark, PAL.glass], lit: .36, seed: 314, flatAbove: 0 }));
  W(b, outline, 4, (l) => blind(b, l, pt, y1, shadeC, 315));
  W(b, outline, 5, (l) => decks(b, l, { ...rooms, seed: 316 }));
  W(b, outline, 6, (l) => decks(b, l, { ...rooms, seed: 317 }));
  W(b, outline, 7, (l) => blind(b, l, pt, y1, conc, 318));
  outline.forEach((_, i) => W(b, outline, i, (l) => course(b, l, y1, 3.8, .45, conc, { c: .18, ol: i === 3 ? 0 : .45, or: i === 3 ? 0 : .45, k: 1.05 })));
  roof(b, outline, y1 + .4);

  // The saucer, bridging the slot (it stops 0.5 m short of the front plane)
  const c = pt2(L / 2, 17.5);
  b.at({ x: c[0], z: c[1] }, () => {
    b.paint(PAL.slate); turn2(b, [[9.5, 137], [15.6, 148.5]], 36); b.loft([ring({ y: 136.9, rx: .01, n: 36 }), ring({ y: 137, rx: 9.5, n: 36 })], { capStart: false, capEnd: false });
    b.paint(conc); turn2(b, [[15.6, 148.5], [16, 149.2], [16, 153.4]], 36);
    b.paint(PAL.glassDark, { gloss: .8 }); turn2(b, [[15, 153.4], [15, 158.6]], 36);
    b.paint(PAL.lamp, { glow: .8, k: .8 }); turn2(b, [[15.08, 157], [15.08, 158.2]], 36);
    b.paint(conc, { k: 1.05 }); turn2(b, [[14.95, 153.35], [16, 153.5]], 36); b.loft([ring({ y: 158.4, rx: 14.9, n: 36 }), ring({ y: 158.5, rx: 17, n: 36 })], { capStart: false, capEnd: false }); turn2(b, [[17, 158.5], [17, 161.4], [16, 162.2], [10.8, 163.2]], 36);
    b.paint(PAL.slate); turn(b, [[10.8, 163.1], [10.8, 167], [11.6, 167.2], [11.6, 169.4], [10.8, 170]], 28);
    b.paint(conc); for (let i = 0; i < 16; i++) b.at({ ry: i / 16 * PI * 2 }, () => post(b, -.32, .32, 153.4, 158.6, 14.7, 15.6));
  });
  shade(ctx, inset(P, .4), 0, pt); shade(ctx, inset([T[0], T[1], A, lerp2(T[0], T[3], .4)], .4), pt, y1); shade(ctx, inset([lerp2(T[0], T[3], .6), E, T[2], T[3]], .4), pt, y1);
  shade(ctx, [T[0], A2, E2, T[3]], pt, y1 - 1); shade(ctx, arcPlan(c[0], c[1], 14.4, 14.4, PI * .75, -PI * 1.25, 16).slice(0, -1), 146, 168);
  ctx.add('west-marriott', b);
}

// ---------------------------------------------------------------- The low block, 46th to 47th

function w46(ctx) {
  { // corner of 46th: oxblood brick laced with cream stone, arches under the cornice
    const b = new Builder(), B = BUILDINGS.w46a, P = B.poly, wall = mix(PAL.oxblood, PAL.brick, .4), tr = PAL.cream, y0 = 6, y1 = 27.6, yt = 22.2; // window grid is shared with the coolers in storefronts.js: keep floorH, bayW, spandrel
    const f = { y0, y1: yt, floorH: 5.4, bayW: 5.2, pier: 2.4, spandrel: 2.1, recess: .45, wall, span: wall, glass: [PAL.glassDark, PAL.glass], frame: PAL.cream, mull: 1, bar: 1, lit: .2, sill: tr };
    const top = { y0: yt, y1, pier: 2.3, spandrel: .9, head: .85, wall, tr, frame: PAL.cream };
    const street = { h: y0, bay: 5.1, pier: .85, stone: PAL.limestone, plinth: PAL.granite, frame: PAL.umber, board: PAL.bottle, awn: PAL.bottle, stripe: PAL.cream };
    W(b, P, 0, (l) => {
      shop(b, l, { ...street, kinds: 'swdwwdww', seed: 401, el: 0 }); b.facade(l, { ...f, seed: 402 }); hoods(b, l, f, tr);
      arches(b, l, { ...top, n: 8, seed: 406 }); course(b, l, yt - .3, .6, .35, tr, { ol: 0 });
      quoins(b, l, -1, 8.7, y1, tr, 1); cornice(b, l, y1, { h: 3.2, d: 1.6, hex: tr, or: 1, step: 2.6 });
      escape(b, 10.5, 5.1, [1, 2].map((i) => y0 + i * 5.4 + 1.8), 9);
    });
    W(b, P, 1, (l) => { // the poster (u 2 to 18.5, y 9 to 26) has this wall to itself
      const skip = signSkip(B, 1); shop(b, l, { ...street, kinds: 'wdww', seed: 403, er: 0 }); b.facade(l, { ...f, seed: 404, skip });
      arches(b, l, { ...top, n: 4, seed: 407, skip });
      quoins(b, 0, 1, 8.7, y1, tr); quoins(b, l, -1, 8.7, y1, tr); cornice(b, l, y1, { h: 3.2, d: 1.6, hex: tr, ol: 1, step: 2.6 });
    });
    quadWall(b, P, 3, 0, 30.8, wall, .85); quadWall(b, P, 2, 25, 30.8, wall, .85); roof(b, P, 30.6);
    b.paint(PAL.ochre, { k: .85 }); b.box({ w: 6, h: 4, d: 5, x: -67, y: 30.5, z: -98, ch: .12 }); tank(b, -42.2, 30.5, -99, 1.1);
    shade(ctx, inset(P, [.4, .4, 0, .2]), 0, 30.5); ctx.add('west-46a', b);
  }
  { // middle: tall cream terracotta slab with a loggia on top and green ironwork
    const b = new Builder(), B = BUILDINGS.w46b, P = B.poly, wall = PAL.cream, tr = PAL.white, green = PAL.bottle; // plain sides carry painted adverts from storefronts.js, matched to this wall colour
    W(b, P, 1, (l) => {
      shop(b, l, { h: 6.4, bay: 5.4, pier: .9, stone: mix(PAL.granite, PAL.umber, .3), plinth: PAL.soot, frame: PAL.ochre, board: PAL.navy, kinds: 'wdww', seed: 411, el: 0, er: 0 });
      b.facade(l, { y0: 6.4, y1: 36.5, floorH: 5, bayW: 5.4, pier: 1.6, spandrel: 2.1, recess: .5, wall, span: wall, glass: [PAL.glassDark, PAL.glass], frame: green, mull: 2, seed: 412, sill: green, skip: signSkip(B, 1) });
      b.paint(tr); for (const x of [0, l - 1.1]) trim(b, x, x + 1.1, 8.7, 36.5, -.1, .35, .08);
      course(b, l, 36.5, .8, .55, green, { ol: 0, or: 0 });
      arches(b, l, { y0: 37.2, y1: 42.6, n: 4, pier: 1.5, spandrel: 1, head: .9, recess: .9, wall, tr: green, frame: green, lit: .5, seed: 413 });
      cornice(b, l, 42.6, { h: 3, d: 1.7, hex: green, step: 2.7 });
    });
    quadWall(b, P, 0, 26, 45.6, wall); quadWall(b, P, 2, 22, 45.6, wall); quadWall(b, P, 3, 0, 45.6, wall, .9); // no windows: the adverts would cut across them
    roof(b, P, 45.2); b.paint(PAL.brick, { k: .9 }); b.box({ w: 5, h: 4.4, d: 6, x: -56, y: 45.1, z: -115, ch: .12 }); tank(b, -47.5, 45.1, -122, 1.3);
    shade(ctx, inset(P, [0, .4, 0, .2]), 0, 45); ctx.add('west-46b', b);
  }
  { // corner of 47th: ochre brick under a copper mansard hat
    const b = new Builder(), B = BUILDINGS.w46c, P = B.poly, wall = mix(PAL.ochre, PAL.sand, .3), tr = PAL.bone, y0 = 5.8, y1 = 23.3, yr = 29; // window grid is shared with the coolers in storefronts.js: keep floorH, bayW, spandrel
    const f = { y0, y1, floorH: 5.83, bayW: 5.25, pier: 2.4, spandrel: 2.2, recess: .45, wall, span: wall, glass: [PAL.glassDark, PAL.glass], frame: PAL.bottle, mull: 1, bar: 1, lit: .2, sill: PAL.oxblood };
    const street = { h: y0, bay: 5.2, pier: .8, stone: PAL.umber, plinth: PAL.granite, frame: PAL.ochre, board: PAL.oxblood, awn: PAL.oxblood };
    W(b, P, 1, (l) => { shop(b, l, { ...street, kinds: 'wwdw', seed: 421, el: 0 }); b.facade(l, { ...f, seed: 422, skip: signSkip(B, 1) }); quoins(b, l, -1, 8.7, y1, tr); cornice(b, l, y1, { h: 2.3, d: 1.3, hex: PAL.oxblood, or: 1, step: 2.6 }); });
    W(b, P, 2, (l) => {
      shop(b, l, { ...street, kinds: 'wdwsw', seed: 423, er: 0, cell: 2 }); b.facade(l, { ...f, seed: 424 }); hoods(b, l, f, tr); quoins(b, 0, 1, 8.7, y1, tr, 1); cornice(b, l, y1, { h: 2.3, d: 1.3, hex: PAL.oxblood, ol: 1, step: 2.6 });
      escape(b, 10.6, 5.1, [1, 2].map((i) => y0 + i * 5.83 + 1.9), 9, PAL.bottle);
    });
    quadWall(b, P, 3, 0, 25, wall, .9);
    const Q0 = inset(P, [0, .3, .3, 0]), Q1 = inset(P, [0, 3.4, 3.4, 0]), at = (q, y) => [q[0], y, q[1]];
    b.paint(PAL.copper); for (const i of [1, 2, 3]) { const j = (i + 1) % 4; b.face([at(Q0[i], 25), at(Q0[j], 25), at(Q1[j], yr), at(Q1[i], yr)]); }
    for (const i of [1, 2]) { W(b, Q1, i, (l) => course(b, l, yr - .3, .8, .3, PAL.copper, { k: 1.12, ol: i === 1 ? 0 : .3, or: i === 1 ? .3 : 0 })); W(b, P, i, (l) => {
      for (let k = 0; k < 3; k++) b.at({ x: l * (k + .5) / 3, y: 25.2 }, () => {
        b.paint(tr); b.extrude([[-1.4, 0], [1.4, 0], [1.4, 1.9], [0, 3.1], [-1.4, 1.9]], 2.8, -1.9);
        b.paint(PAL.lamp, { glow: k === 1 ? .55 : .12, gloss: .3, k: k === 1 ? .8 : .3 }); b.rect(-.8, .4, .8, 1.95, -.44);
      });
    }); }
    roof(b, Q1, yr); tank(b, -57, yr - .1, -142, 1);
    shade(ctx, inset(P, [0, .4, .4, .2]), 0, 25); shade(ctx, inset(P, [0, 2.6, 2.6, .2]), 25, 28.4); ctx.add('west-46c', b);
  }
}

// ---------------------------------------------------------------- 1585 Broadway: the folded screen of glass

function ms1585(ctx) {
  const b = new Builder(), B = BUILDINGS.ms1585, P = B.poly, pale = mix(PAL.bone, PAL.steel, .22), slab = mix(PAL.glassTeal, PAL.slate, .45), glass = [PAL.glassTeal, PAL.glass], pt = 52.5; // the tall screen on wall 1 reaches y 50
  const street = { h: 7, bay: 6.2, pier: 1, stone: mix(PAL.steel, PAL.granite, .5), plinth: PAL.slate, frame: PAL.steel, board: PAL.slate, lit: .85 };
  const body = { y0: 7, y1: pt, floorH: 5.7, bayW: 7, pier: 1.3, spandrel: 1.8, recess: .5, wall: slab, span: mix(PAL.steel, PAL.slate, .3), glass, frame: PAL.steel, mull: 1, lit: .16 };
  const cap = (l, o) => course(b, l, pt - .6, 2.8, .8, pale, { c: .16, ...o });
  W(b, P, 0, (l) => { shop(b, l, { ...street, kinds: 'wdwws', seed: 501, el: 0 }); b.facade(l, { ...body, seed: 502 }); cap(l, { ol: 0 }); });
  W(b, P, 1, (l) => { shop(b, l, { ...street, kinds: 'wwdwwddwwd', seed: 503 }); b.facade(l, { ...body, seed: 504, skip: signSkip(B, 1) }); cap(l); canopy(b, l / 2 - 6, l / 2 + 6, 5.5, .2, 2.7, PAL.steel, { h: .6, rod: 0 }); });
  W(b, P, 2, (l) => { shop(b, l, { ...street, kinds: 'wdwws', seed: 505, er: 0 }); b.facade(l, { ...body, seed: 506 }); cap(l, { or: 0 }); });
  quadWall(b, P, 3, 14, pt + 2.2, slab, .85); roof(b, P, pt + .4); shade(ctx, inset(P, .4), 0, pt);

  // Tower and its stepped top: pleats of dark teal and light blue, tied by three pale belts
  const pleat = [
    { span: mix(PAL.glassTeal, PAL.bottle, .35), glass: [PAL.glassTeal, mix(PAL.glassTeal, PAL.glassDark, .45)] },
    { span: mix(PAL.steel, PAL.copper, .35), glass: [mix(PAL.glassBlue, PAL.steel, .35), mix(PAL.glassTeal, PAL.steel, .5)] },
  ];
  [[2.2, pt, 130, 1.8], [6.2, 130, 150, 1.4], [9.8, 150, 164, 1]].forEach(([d, a, c, amp], k) => {
    const T = inset(P, d);
    for (let i = 0; i < 3; i++) along(b, folds(T, i, 2 * Math.max(1, Math.round(wallLen(T, i) / 10.5)), amp), (l, j) => {
      b.facade(l, { y0: a, y1: c, floorH: 5.2, bayW: l, pier: .7, spandrel: 1.3, wall: pale, gloss: .85, lit: .1, seed: 510 + k * 60 + i * 20 + j, flatAbove: 0, ...pleat[j % 2] });
      if (!k) for (const y of [77.4, 103]) course(b, l, y, 1.7, .3, pale, { c: 0, ol: .1, or: .1 });
      course(b, l, c - .8, 2.8, .55, pale, { c: .1, ol: .15, or: .15, k: 1.05 });
    });
    W(b, T, 3, (l) => { b.facade(l, { y0: a, y1: c, floorH: 5.2, bayW: 8, pier: 1.4, spandrel: 1.6, wall: pale, span: PAL.slate, glass, lit: .08, seed: 700 + k, flatAbove: 0 }); course(b, l, c - .8, 2.8, .5, pale); });
    roof(b, T, c + 1); shade(ctx, inset(T, amp + .4), a, c);
  });
  const M = inset(P, 12.2); b.paint(PAL.slate); b.prism(M, 164, 176);
  for (let i = 0; i < 4; i++) W(b, M, i, (l) => { const n = Math.max(1, Math.round(l / 6)); b.paint(pale); for (let k = 0; k <= n; k++) trim(b, l * k / n - .5, l * k / n + .5, 164, 176.4, -.1, .6, .1); course(b, l, 175.4, 2.4, .9, pale, { c: .14 }); });
  shade(ctx, inset(M, .3), 164, 176);
  ctx.add('west-1585', b);
}

// ---------------------------------------------------------------- Side-street rows

const BACK = -150;
const BLOCKS = [ // [name, east end, north line, south line] - the lines of the avenue block in front
  ['42', 'ts3'], ['43', 'paramount'], ['44', 'astor'], ['45', 'marriott'], ['46', 'w46a'], ['47', 'ms1585'],
].map(([name, id]) => { const p = BUILDINGS[id].poly; return [name, p[0][0], id === 'w46a' ? BUILDINGS.w46c.poly[2][1] : p[2][1], p[0][1]]; });

// Light and dark lots alternate along every row.
const LIGHT = [PAL.cream, mix(PAL.ochre, PAL.sand, .3), PAL.limestone, mix(PAL.ochre, PAL.cream, .5)];
const DARK = [mix(PAL.oxblood, PAL.brick, .3), PAL.rust, PAL.brick, mix(PAL.umber, PAL.oxblood, .5)];
const CLOTH = [PAL.bottle, PAL.oxblood, PAL.navy, PAL.ochre];
const ORDER = ['loft', 'ten', 'theatre', 'hotel', 'brown', 'loft', 'ten', 'hotel'];

/** Brownstone steps climbing into a deep arched porch (wall frame, porch centre x, half width hw). */
function stoop(b, x, hw, doorHex, stone) {
  const l = x - hw, r = x + hw, back = -2.4;
  for (let k = 0; k < 7; k++) {
    const y = .15 + k * .2, z = .3 - k * .27, e = k === 6 ? back : z - .27;
    b.paint(stone, { k: .85 }); b.rect(l, y, r, y + .2, z); b.paint(stone, { k: 1.08 }); b.face([[l, y + .2, z], [r, y + .2, z], [r, y + .2, e], [l, y + .2, e]], [0, 1, 0]);
  }
  b.paint(stone); for (const p of [l - .4, r]) { trim(b, p, p + .4, 0, 1.05, 0, .42, .06); trim(b, p - .05, p + .45, 1.05, 1.22, 0, .47, .05); }
  b.paint(PAL.umber, { k: .8 }); b.rect(l, 1.55, r, 4.9, back);
  b.paint(doorHex, { gloss: .15 }); trim(b, x - .62, x + .62, 1.55, 3.75, back, back + .14, .03);
  b.paint(...lampAt(.6)); b.rect(x - .62, 3.85, x + .62, 4.4, back + .05);
  b.paint(PAL.ochre, { gloss: .3 }); trim(b, x + .4, x + .48, 2.4, 2.75, back + .14, back + .2);
  b.paint(PAL.soot); for (const p of [l + .14, r - .14]) b.tube([[p, 1.2, .25], [p, 2.55, -1.6]], .045, 5);
}

function house(b, ctx, x0, x1, zf, zm, south, type, wall, light, i, rnd) {
  const plot = (a, c) => (south ? [[a, zf], [c, zf], [c, zm], [a, zm]] : [[a, zm], [c, zm], [c, zf], [a, zf]]), P = plot(x0, x1), front = south ? 0 : 2, back = 2 - front;
  const far = x1 < -108, near = x1 > -100, seed = Math.floor(rnd() * 9000) + 600, r = rnd(), flatAbove = far ? 0 : 75, cloth = CLOTH[i % 4];
  const tr = light ? [PAL.bottle, PAL.oxblood, PAL.umber][i % 3] : [PAL.cream, PAL.limestone, PAL.copper][i % 3], ledge = light ? mix(wall, PAL.umber, .5) : PAL.bone;
  const glass = [PAL.glassDark, PAL.glass], iron = far ? null : light ? PAL.umber : PAL.bone, street = { bay: 4.8, stone: mix(wall, PAL.umber, .4), frame: i % 2 ? PAL.umber : PAL.soot, board: cloth, seed, el: 0, er: 0 };
  const X = (u) => (south ? x0 + u : x1 - u), zr = zf + (south ? -6.5 : 6.5);
  const later = []; // work in plan coordinates, done once the wall() frame below is closed
  /** Sides, back, roof and shadow volume of the part from u0 to u1 along the front. */
  const mass = (u0, u1, H, hex) => later.push(() => {
    const Q = plot(Math.min(X(u0), X(u1)), Math.max(X(u0), X(u1)));
    for (const k of [1, 3, back]) quadWall(b, Q, k, 0, H - .3, hex, .86);
    roof(b, Q, H - .3); shade(ctx, inset(Q, south ? [.4, 0, 0, 0] : [0, 0, .4, 0]), 0, H - .5);
  });
  const barrel = (u, y, s) => later.push(() => tank(b, X(u), y, zr, s));
  const hut = (u, y, w, h, d, hex, k = 1) => later.push(() => { b.paint(hex, { k }); b.box({ w, h, d, x: X(u), y, z: zr, ch: .12 }); });
  /** Bare wall above the shops, kept for the sign writer. */
  const plain = (l, y0, y1, hex) => { b.paint(hex); b.rect(0, y0, l, y1); };

  W(b, P, front, (l) => {
    if (type === 'ten') { // tenement: punched windows, thick lintels, fire escape down the middle
      const n = r > .5 ? 5 : 4, y0 = 7, fh = 3.9, y1 = y0 + n * fh, nB = Math.max(3, Math.round(l / 4.3)), bw = l / nB, H = y1 + 2.4;
      const f = { y0, y1, floorH: fh, bayW: bw, pier: bw - 2.1, spandrel: 1.35, recess: .4, wall, span: wall, glass, frame: iron, mull: 0, bar: 1, lit: .22, flatAbove, sill: ledge };
      shop(b, l, { ...street, h: 5.6, kinds: r > .3 ? 'wdw' : 'dws', awn: far ? null : cloth, stripe: r > .7 ? PAL.cream : null });
      plain(l, 5.6, y0, wall); b.facade(l, { ...f, seed }); if (near) hoods(b, l, f, ledge);
      cornice(b, l, y1, { h: 2.4, d: 1.3, hex: tr, step: far ? 5 : 2.6 });
      if (!far) escape(b, bw + .15, Math.min(2, nB - 2) * bw - .3, Array.from({ length: n - 1 }, (_, k) => y0 + (k + 1) * fh + 1.1), 8.9, light ? tr : PAL.soot);
      mass(0, l, H, wall); if (r < .6) barrel(l / 2 + (r - .3) * 8, H - .4, 1);
    } else if (type === 'loft') { // loft: three huge bays, arches across the top
      const n = 4 + Math.floor(r * 3), y0 = 7.7, ya = y0 + n * 4.6, y1 = ya + 5.8, H = y1 + 2.8;
      shop(b, l, { ...street, h: 6.2, kinds: 'wdws' }); plain(l, 6.2, y0, wall);
      b.facade(l, { y0, y1: ya, floorH: 4.6, bayW: l / 3, pier: 1.6, spandrel: 1.25, recess: .5, wall, span: mix(wall, PAL.umber, .4), glass, frame: iron, mull: 2, bar: far ? 0 : 1, lit: .2, seed, flatAbove, sill: ledge });
      course(b, l, ya - .3, .8, .45, tr, { ol: 0, or: 0 });
      arches(b, l, { y0: ya, y1, n: 3, pier: 1.6, spandrel: 1.1, head: .95, wall, tr, frame: iron, seed: seed + 1, segs: far ? 5 : 8 });
      cornice(b, l, y1, { h: 2.8, d: 1.5, hex: tr, step: far ? 5.6 : 2.9 });
      mass(0, l, H, wall); barrel(l / 2 + (r - .5) * 5, H - .4, 1.25);
    } else if (type === 'hotel') { // narrow hotel shooting up beside its own little two-storey shop
      const w = l * .66, n = 6 + Math.floor(r * 2.9), y0 = 7.5, ya = y0 + n * 3.9, y1 = ya + 5, H = y1 + 2.2, hexB = light ? PAL.brick : mix(PAL.ochre, PAL.cream, .4), yb = 12;
      shop(b, l, { ...street, h: 6, stone: tr, kinds: 'wdw' }); plain(w, 6, y0, wall);
      b.facade(w, { y0, y1: ya, floorH: 3.9, bayW: (w - 2.2) / 3, pier: 1.5, spandrel: 1.5, recess: .4, margin: 1.1, wall, span: mix(wall, PAL.soot, .3), glass, frame: iron, mull: 0, bar: 1, lit: .3, seed, flatAbove });
      b.paint(ledge); for (const x of [0, w - 1.1]) trim(b, x, x + 1.1, 8.6, ya, -.1, .3, .08);
      course(b, w, ya - .4, .9, .5, tr, { ol: 0 }); arches(b, w, { y0: ya, y1, n: 3, margin: .6, pier: 1.2, spandrel: 1.1, head: .85, wall: ledge, tr, frame: iron, lit: .5, seed: seed + 1, segs: far ? 5 : 8 });
      cornice(b, w, y1, { h: 2.2, d: 1.2, hex: tr, or: 1, step: far ? 4 : 2.2 });
      b.at({ x: w }, () => {
        plain(l - w, 6, y0, hexB); b.facade(l - w, { y0, y1: yb, floorH: 4.5, bayW: (l - w) / 2, pier: 1, spandrel: 1.2, recess: .4, wall: hexB, glass, frame: iron, mull: 0, bar: 1, lit: .4, seed: seed + 2, flatAbove, sill: light ? PAL.bone : PAL.umber });
        cornice(b, l - w, yb, { h: 1.6, d: .9, hex: light ? PAL.cream : PAL.bottle, step: 2 });
      });
      canopy(b, l / 2 - 2.2, l / 2 + 2.2, 4.4, .2, 2.4, cloth, { h: .45, rod: 1.2 });
      mass(0, w, H, wall); mass(w, l, yb + 1.6, hexB);
      if (r > .4) barrel(w * .5, H - .4, .95); else hut(w * .5, H - .4, 5, 4, 6, PAL.umber);
    } else if (type === 'brown') { // a pair of brownstones, each with its stoop
      for (const h of [0, 1]) {
        const w = l / 2, bw = w / 3, hex = h ? mix(PAL.umber, PAL.rust, .55) : mix(PAL.ochre, PAL.sand, .5), stone = h ? mix(PAL.rust, PAL.sand, .45) : PAL.bone, fh = h ? 4.1 : 3.7, y1 = 5.5 + 3 * fh, H = y1 + 2;
        const f = { y0: 5.5, y1, floorH: fh, bayW: bw, pier: 1.4, spandrel: 1.3, recess: .4, wall: hex, span: hex, glass, frame: iron, mull: 0, bar: 1, lit: .3, seed: seed + h, flatAbove, sill: stone };
        b.at({ x: h * w }, () => {
          arches(b, bw, { y0: 0, y1: 5.5, n: 1, pier: .95, spandrel: 0, head: .75, recess: 2.4, wall: hex, tr: stone, glass: null, seed: 1 });
          stoop(b, bw / 2, (bw - .95) / 2, h ? PAL.bottle : PAL.oxblood, stone);
          b.at({ x: bw }, () => {
            plain(2 * bw, 0, 1.6, mix(hex, PAL.umber, .35)); b.paint(PAL.lamp, { glow: .35, k: .6 }); for (const k of [.5, 1.5]) b.rect(bw * k - .6, .55, bw * k + .6, 1.2, .02);
            b.facade(2 * bw, { ...f, y0: 1.6, y1: 5.5, floorH: 3.9, spandrel: .85, lit: .5, seed: seed + 5 + h }); b.paint(stone); trim(b, .3, 2 * bw, 1.42, 1.66, 0, .18);
          });
          b.facade(w, f); hoods(b, w, f, stone);
          cornice(b, w, y1, { h: 2, d: 1.15, hex: h ? PAL.cream : PAL.umber, step: far ? 3 : 1.9 });
        });
        mass(h * w, (h + 1) * w, H, hex);
        hut(h * w + 1.3, H - .4, 1.6, 2.6, 1.1, PAL.brick, .9);
      }
    } else { // playhouse: doors all along, marquee, three giant arches, blank attic
      const y0 = 6.6, y1 = 16.4, H = 22;
      shop(b, l, { ...street, h: y0, stone: tr, kinds: 'd', bay: 4.2, lit: 1 });
      arches(b, l, { y0, y1, n: 3, margin: .8, pier: 2, spandrel: 2.1, head: 1.1, recess: .8, wall, tr, ringW: .6, frame: iron, lit: .8, seed, segs: far ? 6 : 10 });
      course(b, l, y1, 1, .55, tr, { ol: 0, or: 0 });
      plain(l, y1 + .5, H - 2.4, wall); b.paint(tr); for (let k = 0; k < 3; k++) trim(b, l * (k + .5) / 3 - l * .1, l * (k + .5) / 3 + l * .1, y1 + 1.6, H - 2.8, -.1, .16, .06);
      cornice(b, l, H - 2.4, { h: 2.4, d: 1.4, hex: tr, step: far ? 5 : 2.6 });
      if (r > .5) marquee(b, l / 2, l * .32, .3, 2.2, 4.3, 1.35, cloth, PAL.ochre); else canopy(b, l * .17, l * .83, 4.3, .2, 2.5, cloth, { h: 1.1, rod: 1.6 });
      mass(0, l, H, wall);
    }
  });
  for (const fn of later) fn();
}

function sideStreets(ctx) {
  BLOCKS.forEach(([name, xe, zn, zs], bi) => {
    const b = new Builder(), mid = (zn + zs) / 2;
    ctx.collide.poly([[BACK, zs], [xe, zs], [xe, zn], [BACK, zn]]);
    for (const south of [true, false]) {
      const row = bi * 2 + (south ? 1 : 0), rnd = rng(700 + row), n = Math.round((xe - BACK) / 17.5), w = Array.from({ length: n }, () => .82 + rnd() * .36), sum = w.reduce((a, c) => a + c, 0);
      let x = xe;
      for (let i = 0; i < n; i++) {
        const x0 = i === n - 1 ? BACK : x - (xe - BACK) * w[i] / sum, k = i + row * 3, light = (i + row) % 2 === 0;
        rnd(); // keeps the later draws (marquee or canopy, storeys) where they have always been
        house(b, ctx, x0, x, south ? zs : zn, mid, south, ORDER[k % ORDER.length], (light ? LIGHT : DARK)[(Math.floor(i / 2) + row) % 4], light, i + row, rnd);
        x = x0;
      }
    }
    ctx.add('west-side-' + name, b);
  });
}

export function build(ctx) {
  ts3(ctx); paramount(ctx); astor(ctx); marriott(ctx); w46(ctx); ms1585(ctx); sideStreets(ctx);
}
