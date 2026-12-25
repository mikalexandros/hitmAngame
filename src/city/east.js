// EAST SIDE OF THE SQUARE. Seven fronts from 42nd to 48th, and the side-street buildings behind them.
// Each front is one idea in one colour, and no two neighbours share a value. North to south:
// oxblood wedding cake, ochre palace, white marble jewel box, green folded blade, cream arcade, black-and-white stripes, blue patchwork.
import { PAL } from '../style.js';
import { BUILDINGS, DRUM, CURB } from '../layout.js';
import { Builder, rng, mix, signSkip } from '../kit.js';
import { bunkerBay } from './hideout.js';

// ---------------------------------------------------------------- outline helpers

/** Move every wall of a footprint inward by d (one number, or one per wall). Negative grows it. */
function inset(poly, d) {
  const n = poly.length, D = (i) => (Array.isArray(d) ? d[i] : d);
  const nrm = poly.map((a, i) => { const c = poly[(i + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]); return [-(c[1] - a[1]) / l, (c[0] - a[0]) / l]; });
  return poly.map((p, i) => {
    const j = (i + n - 1) % n, u = nrm[j], v = nrm[i], a = D(j), c = D(i), det = u[0] * v[1] - u[1] * v[0];
    return [p[0] + (-a * v[1] + c * u[1]) / det, p[1] + (-c * u[0] + a * v[0]) / det];
  });
}

/** Run a moulding profile [[projection, y], ...] (bottom to top) round the listed walls, mitred at the corners. */
function sweep(b, poly, prof, walls = null) {
  const n = poly.length, on = poly.map((_, i) => !walls || walls.includes(i));
  const L = prof.map(([d]) => inset(poly, on.map((o) => (o ? -d : 0))));
  for (let i = 0; i < n; i++) {
    if (!on[i]) continue;
    const k = (i + 1) % n;
    for (let j = 0; j < prof.length - 1; j++) {
      const y = prof[j][1], Y = prof[j + 1][1], p = L[j], q = L[j + 1];
      b.face([[p[i][0], y, p[i][1]], [p[k][0], y, p[k][1]], [q[k][0], Y, q[k][1]], [q[i][0], Y, q[i][1]]]);
    }
    const dx = poly[k][0] - poly[i][0], dz = poly[k][1] - poly[i][1];
    const cap = (c, s) => {
      for (let j = 0; j < prof.length - 1; j++) {
        const y = prof[j][1], Y = prof[j + 1][1]; if (Math.abs(Y - y) < 1e-4) continue;
        const pts = [[poly[c][0], y, poly[c][1]]];
        if (Math.abs(prof[j][0]) > 1e-4) pts.push([L[j][c][0], y, L[j][c][1]]);
        if (Math.abs(prof[j + 1][0]) > 1e-4) pts.push([L[j + 1][c][0], Y, L[j + 1][c][1]]);
        pts.push([poly[c][0], Y, poly[c][1]]);
        if (pts.length > 2) b.face(pts, [dx * s, 0, dz * s]);
      }
    };
    if (!on[(i + n - 1) % n]) cap(i, -1);
    if (!on[k]) cap(k, 1);
  }
}

const roof = (b, poly, y, hex = PAL.granite) => { b.paint(hex); b.prism(poly, y - .1, y, { walls: false }); };
const caster = (ctx, poly, y0, y1, d = .4) => ctx.casters.prism(inset(poly, d), y0, y1, { bottom: true });
const onWalls = (b, poly, idx, fn) => { for (const i of idx) b.wall(poly[i], poly[(i + 1) % poly.length], (len) => fn(len, i)); };
const blank = (b, poly, idx, y0, y1, hex, k = 1) => onWalls(b, poly, idx, (len) => { b.paint(hex, { k }); b.rect(0, y0, len, y1, 0); });

/** Parapet with an overhanging coping stone, an inner face and a roof behind it. */
function coping(b, poly, y, h, hex, { proj = .16, cap = .32, walls = null } = {}) {
  b.paint(hex);
  sweep(b, poly, [[0, y], [0, y + h - cap], [proj, y + h - cap], [proj, y + h - .06], [proj - .06, y + h]], walls);
  const top = inset(poly, poly.map((_, i) => (walls && !walls.includes(i) ? 0 : .06 - proj))), inn = inset(poly, .45);
  poly.forEach((_, i) => {
    if (walls && !walls.includes(i)) return; const k = (i + 1) % poly.length;
    b.face([[top[i][0], y + h, top[i][1]], [top[k][0], y + h, top[k][1]], [inn[k][0], y + h, inn[k][1]], [inn[i][0], y + h, inn[i][1]]], [0, 1, 0]);
  });
  roof(b, poly, y + .05);
}

/** Classical cornice: bed mould, cove, corona, small top fillet. */
function cornice(b, poly, y, h, d, hex, walls = null) {
  b.paint(hex);
  sweep(b, poly, [[0, y], [d * .22, y], [d * .22, y + h * .24], [d * .5, y + h * .5], [d * .86, y + h * .54], [d * .86, y + h * .74], [d, y + h * .84], [d, y + h * .95], [d * .92, y + h], [0, y + h + .05]], walls);
}
/** The same, oversized, carried on a row of fat brackets that start h * .45 below it. */
function grandCornice(b, poly, walls, y, h, d, hex, hexB, step) {
  cornice(b, poly, y, h, d, hex, walls);
  onWalls(b, poly, walls, (len) => {
    const n = Math.max(1, Math.round(len / step)), w = Math.min(.9, step * .26); b.paint(hexB);
    for (let i = 0; i <= n; i++) { const x = w * .7 + (len - w * 1.4) * i / n; slab(b, x - w / 2, y - h * .12, x + w / 2, y + h * .53, 0, d * .66, .08); slab(b, x - w * .38, y - h * .45, x + w * .38, y - h * .12, 0, d * .34, .08); }
  });
}
const beltAt = (b, poly, y, h, d, hex, walls = null) => { b.paint(hex); const c = Math.min(.08, h * .3); sweep(b, poly, [[0, y], [d - c, y], [d, y + c], [d, y + h - c], [d - c, y + h], [0, y + h + .02]], walls); };

/** Louvred plant floor. */
function plant(b, poly, y0, y1, hex, step = 1.6) {
  b.paint(hex, { k: .72 }); b.prism(poly, y0, y1);
  b.paint(hex); for (let y = y0 + .3; y < y1 - .5; y += step) sweep(b, poly, [[0, y], [.35, y], [.35, y + step * .28], [0, y + step * .5]]);
}

// ---------------------------------------------------------------- relief helpers, all inside a wall() frame

/** Raised block on a wall: front, chamfers and four sides, no back. */
function slab(b, x0, y0, x1, y1, z0, z1, ch = .05) {
  const c = Math.max(0, Math.min(ch, (x1 - x0) * .45, (y1 - y0) * .45, (z1 - z0) * .9)), k = z1 - c;
  b.rect(x0 + c, y0 + c, x1 - c, y1 - c, z1);
  if (c > 0) {
    b.face([[x0, y0, k], [x1, y0, k], [x1 - c, y0 + c, z1], [x0 + c, y0 + c, z1]], [0, -1, 1]);
    b.face([[x0, y1, k], [x1, y1, k], [x1 - c, y1 - c, z1], [x0 + c, y1 - c, z1]], [0, 1, 1]);
    b.face([[x0, y0, k], [x0, y1, k], [x0 + c, y1 - c, z1], [x0 + c, y0 + c, z1]], [-1, 0, 1]);
    b.face([[x1, y0, k], [x1, y1, k], [x1 - c, y1 - c, z1], [x1 - c, y0 + c, z1]], [1, 0, 1]);
  }
  b.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, k], [x0, y0, k]], [0, -1, 0]);
  b.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, k], [x0, y1, k]], [0, 1, 0]);
  b.face([[x0, y0, z0], [x0, y1, z0], [x0, y1, k], [x0, y0, k]], [-1, 0, 0]);
  b.face([[x1, y0, z0], [x1, y1, z0], [x1, y1, k], [x1, y0, k]], [1, 0, 0]);
}

const strut = (b, p, q, r) => b.tube([p, q], r, 4, { capStart: false, capEnd: false, flat: true });

// Free stretches of a strip once the signs on wall w are taken out. Slivers between two signs are dropped.
function segsY(B, w, du, x0, x1, y0, y1) {
  let out = [[y0, y1]]; if (!B) return out;
  for (const s of B.signs) if (s[0] === w && x1 + du > s[1] - .3 && x0 + du < s[2] + .3) out = out.flatMap(([a, c]) => (s[3] - .4 >= c || s[4] + .4 <= a ? [[a, c]] : [[a, s[3] - .4], [s[4] + .4, c]].filter(([p, q]) => q - p > 2.5)));
  return out;
}
function segsX(B, w, du, x0, x1, y0, y1) {
  let out = [[x0, x1]]; if (!B) return out;
  for (const s of B.signs) if (s[0] === w && y1 > s[3] - .3 && y0 < s[4] + .3) { const p = s[1] - du - .3, q = s[2] - du + .3; out = out.flatMap(([a, c]) => (p >= c || q <= a ? [[a, c]] : [[a, p], [q, c]].filter(([m, n]) => n - m > .5))); }
  return out;
}

/** facade() with a bay count that is a multiple of `every`, so piers can be grouped. Returns the bay count. */
function bays(b, len, o) {
  const m = o.every || 1, n = Math.max(m, Math.round(len / (o.bayW * m)) * m);
  b.facade(len, { ...o, bayW: len / n }); return n;
}
/** Main piers over every nth bay line, broken where a sign hangs. */
function ribs(b, len, n, every, y0, y1, { w, d, hex, k = 1, gloss = 0, ch = .1, B = null, wi = 0, du = 0, z0 = 0 }) {
  b.paint(hex, { k, gloss });
  for (let i = 0; i <= n; i += every) { const x = len * i / n, x0 = Math.max(0, x - w / 2), x1 = Math.min(len, x + w / 2); for (const [a, c] of segsY(B, wi, du, x0, x1, y0, y1)) slab(b, x0, a, x1, c, z0, d, ch); }
}

/** Ribbon-window wall: projecting solid bands, continuous dark glass set back between them. */
function ribbon(b, len, { y0, y1, fh, bh, d = .2, hex, glass, frame, seed = 1, B = null, wi = 0, pane = 6.5, lit = .1 }) {
  const r = rng(seed), nF = Math.round((y1 - y0) / fh), H = (y1 - y0) / nF, back = .3;
  for (let f = 0; f < nF; f++) {
    const a = y0 + f * H, c = a + H, free = segsX(B, wi, 0, 0, len, a, c);
    let x = 0; b.paint(hex);
    for (const [p, q] of [...free, [len, len]]) { if (p - x > .05) slab(b, x, a, p, c, -back, 0, 0); x = q; }
    for (const [p, q] of free) {
      b.paint(hex); slab(b, p === 0 ? -d : p, a, q === len ? len + d : q, a + bh, -back, d, .1);
      const g0 = Math.max(p, .22), g1 = Math.min(q, len - .22), n = Math.max(1, Math.round((g1 - g0) / pane)), w = (g1 - g0) / n;
      for (let i = 0; i < n; i++) {
        const u = g0 + i * w, on = r() < lit;
        if (on) b.paint(PAL.lamp, { glow: .6, gloss: .3, k: .7 }); else b.paint(glass[Math.floor(r() * glass.length)], { gloss: .7, k: .85 + r() * .3 });
        b.rect(u, a + bh, u + w, c, -back);
        b.paint(frame, { gloss: .2 }); b.rect(u - .12, a + bh, u + .12, c, -back + .06);
      }
    }
  }
}

/** Flat wall with one round-arched opening cut through it. */
function archWall(b, x0, x1, y0, y1, cx, r, sill, spring, z, depth, seg = 12) {
  b.rect(x0, y0, cx - r, y1, z); b.rect(cx + r, y0, x1, y1, z); if (sill > y0) b.rect(cx - r, y0, cx + r, sill, z);
  const p = []; for (let i = 0; i <= seg; i++) { const a = Math.PI * (1 - i / seg); p.push([cx + Math.cos(a) * r, spring + Math.sin(a) * r]); }
  for (let i = 0; i < seg; i++) { const u = p[i], v = p[i + 1]; b.face([[u[0], u[1], z], [v[0], v[1], z], [v[0], y1, z], [u[0], y1, z]], [0, 0, 1]); }
  if (depth <= 0) return;
  const k = z - depth;
  b.face([[cx - r, sill, z], [cx - r, sill, k], [cx - r, spring, k], [cx - r, spring, z]], [1, 0, 0]);
  b.face([[cx + r, sill, z], [cx + r, sill, k], [cx + r, spring, k], [cx + r, spring, z]], [-1, 0, 0]);
  b.face([[cx - r, sill, z], [cx + r, sill, z], [cx + r, sill, k], [cx - r, sill, k]], [0, 1, 0]);
  for (let i = 0; i < seg; i++) { const u = p[i], v = p[i + 1]; b.face([[u[0], u[1], z], [v[0], v[1], z], [v[0], v[1], k], [u[0], u[1], k]], [cx - (u[0] + v[0]) / 2, spring - (u[1] + v[1]) / 2, 0]); }
}
/** Raised moulding round an arch, running down the jambs to y = foot, with a keystone. */
function archTrim(b, cx, r, w, foot, spring, z, d, seg = 12, key = true) {
  const pt = (R, i) => { const a = Math.PI * (1 - i / seg); return [cx + Math.cos(a) * R, spring + Math.sin(a) * R]; }, f = z + d, R = r + w;
  for (let i = 0; i < seg; i++) {
    const a = pt(r, i), c = pt(r, i + 1), e = pt(R, i + 1), g = pt(R, i), mx = (a[0] + e[0]) / 2 - cx, my = (a[1] + e[1]) / 2 - spring;
    b.face([[...a, f], [...c, f], [...e, f], [...g, f]], [0, 0, 1]);
    b.face([[...g, z], [...e, z], [...e, f], [...g, f]], [mx, my, 0]);
    b.face([[...a, z], [...c, z], [...c, f], [...a, f]], [-mx, -my, 0]);
  }
  slab(b, cx - R, foot, cx - r, spring, z, f, 0); slab(b, cx + r, foot, cx + R, spring, z, f, 0);
  const kw = Math.max(.18, w * .5);
  if (key) b.at({ z: z + d * .5 }, () => b.extrude([[cx - kw, spring + r - .1], [cx + kw, spring + r - .1], [cx + kw * 1.6, spring + R + .22], [cx - kw * 1.6, spring + R + .22]], d * 2));
}
/** Glass and glazing bars behind an arched opening. */
function archGlass(b, cx, r, sill, spring, z, glass, frame, n = 2) {
  b.paint(glass, { gloss: .8 }); b.rect(cx - r, sill, cx + r, spring + r, z);
  b.paint(frame, { gloss: .2 });
  for (let i = 1; i <= n; i++) { const x = cx - r + 2 * r * i / (n + 1), top = spring + Math.sqrt(Math.max(0, r * r - (x - cx) ** 2)); slab(b, x - .09, sill, x + .09, top, z, z + .14, 0); }
  slab(b, cx - r, spring - .14, cx + r, spring + .14, z, z + .2, 0);
}
/** Everything inside and round a tall arch several storeys high: panes, coloured storey bands, mullions, moulding. The opening itself is archWall(). */
function bigArch(b, cx, r, sill, spring, depth, { glass, iron, trim, tw = .6, td = .3, floor = 4.4, band = 1.2, lit = .2, seed = 1, seg = 12, mull = 2 }) {
  const q = rng(seed), n = Math.max(1, Math.round((spring - sill) / floor)), H = (spring - sill) / n, z = -depth, m = mull + 1, w = 2 * r / m;
  for (let f = 0; f <= n; f++) for (let j = 0; j < m; j++) {
    if (q() < lit) b.paint(PAL.lamp, { glow: .6, gloss: .2, k: .72 }); else b.paint(glass[Math.floor(q() * glass.length)], { gloss: .7, k: .8 + q() * .4 });
    b.rect(cx - r + j * w, sill + f * H, cx - r + (j + 1) * w, f === n ? spring + r : sill + (f + 1) * H, z);
  }
  b.paint(iron);
  for (let f = 0; f <= n; f++) { const y = sill + f * H; slab(b, cx - r, f ? y - band / 2 : y, cx + r, y + band / 2, z, z + .22, 0); }
  for (let j = 1; j < m; j++) { const x = cx - r + j * w; slab(b, x - .13, sill, x + .13, spring + Math.sqrt(Math.max(0, r * r - (x - cx) ** 2)), z, z + .32, 0); }
  b.paint(trim); archTrim(b, cx, r, tw, sill, spring, 0, td, seg); slab(b, cx - r - tw - .2, sill - .5, cx + r + tw + .2, sill, 0, td + .25, .08);
}

// ---------------------------------------------------------------- street level

/**
 * A run of shopfronts. pat: | main pier, v lit display window, V wide one, g plain glazing, d recessed shop door,
 * l lobby doors, s roller shutter, w wall panel. Neighbours without | between them share a slim post.
 * cell: the number of the group between two piers that is the bunker's (hideout.js) and none of the letters say.
 */
function shop(b, len, { h = 5.6, y0 = CURB, pat, wall, base, trim, fascia, pw = 1, head = 1.3, seed = 1, glass = PAL.glassDark, cell = -1 }) {
  const r = rng(seed), FIX = { d: 2.5, l: 4.8, s: 3.2 }, FLEX = { v: 1, V: 1.6, g: 1, w: .7 }, it = [];
  let fix = 0, flex = 0, prev = '|';
  for (const k of pat) {
    if (k !== '|' && prev !== '|') { it.push(['.', .22]); fix += .22; }
    if (k === '|') { it.push([k, pw]); fix += pw; } else if (FIX[k]) { it.push([k, FIX[k]]); fix += FIX[k]; } else { it.push([k, -FLEX[k]]); flex += FLEX[k]; }
    prev = k;
  }
  const unit = (len - fix) / Math.max(flex, .01), yT = h - head, ys = y0 + .5, yt = Math.min(yT - .3, y0 + 3.05), out = [];
  b.paint(wall); b.rect(0, yT, len, h, 0);
  b.paint(trim, { k: .75 }); b.face([[0, yT, 0], [len, yT, 0], [len, yT, -.35], [0, yT, -.35]], [0, -1, 0]);
  const metal = (k = 1) => b.paint(trim, { gloss: .22, k });
  const upper = (x, X) => { // transom lights over the eye-level glass
    if (r() < .35) b.paint(PAL.lamp, { glow: .4, gloss: .3, k: .6 }); else b.paint(glass, { gloss: .8 });
    b.rect(x, yt, X, yT, -.22); metal(); slab(b, x, yt - .07, X, yt + .09, -.34, -.04, .03);
    const n = Math.max(1, Math.round((X - x) / 1.5)); for (let i = 1; i < n; i++) { const m = x + (X - x) * i / n; b.rect(m - .04, yt, m + .04, yT, -.16); }
    if (yT - yt > 2) b.rect(x, (yT + yt) / 2 - .05, X, (yT + yt) / 2 + .05, -.15);
  };
  let x = 0, spanA = null; const spans = [];
  for (const [k, w0] of it) {
    const w = w0 < 0 ? -w0 * unit : w0, X = x + w;
    if (k === '|') {
      if (spanA != null) { if (spans.length === cell) bunkerBay(b, spanA, x, yT); spans.push([spanA, x]); } spanA = X;
      b.paint(wall); slab(b, x, y0, X, h, -.35, .14, .05);
      b.paint(base); slab(b, Math.max(0, x - .05), y0, Math.min(len, X + .05), y0 + .82, 0, .25, .06);
      b.paint(wall, { k: 1.1 }); slab(b, Math.max(0, x - .05), yT - .3, Math.min(len, X + .05), yT - .02, 0, .23, .05);
    } else if (spanA != null && spans.length === cell) { /* the bunker's */ } else if (k === '.') { metal(); slab(b, x, y0, X, yT, -.35, .02, .04); }
    else {
      out.push({ k, x0: x, x1: X });
      if (k === 'v' || k === 'V' || k === 'g') {
        b.paint(base); slab(b, x, y0, X, ys, -.35, -.05, .03); metal(); slab(b, x, ys, X, ys + .09, -.35, .01, .025);
        const n = Math.max(1, Math.round(w / 2.3)), Y = ys + .09;
        if (k === 'g') { b.paint(glass, { gloss: .85, k: .9 + r() * .25 }); b.rect(x, Y, X, yt, -.22); }
        else {
          const D = 1.15, tone = [PAL.cream, PAL.camel, PAL.limestone, mix(PAL.cream, PAL.ochre, .4)][Math.floor(r() * 4)];
          b.paint(tone, { glow: .34 }); b.rect(x, Y, X, yt, -D);
          b.paint(tone, { glow: .16, k: .8 });
          b.face([[x, Y, -.3], [x, Y, -D], [x, yt, -D], [x, yt, -.3]], [1, 0, 0]); b.face([[X, Y, -.3], [X, Y, -D], [X, yt, -D], [X, yt, -.3]], [-1, 0, 0]);
          b.face([[x, Y, -.3], [X, Y, -.3], [X, Y, -D], [x, Y, -D]], [0, 1, 0]);
          b.paint(PAL.lamp, { glow: 1 }); b.face([[x, yt - .08, -.3], [X, yt - .08, -.3], [X, yt - .08, -D], [x, yt - .08, -D]], [0, -1, 0]);
          // Display: a backing panel to one side, plinths stepping down away from it.
          const m = r() < .5 ? 0 : 1, px = (a) => (m ? X - a * w : x + a * w), S = (a, c, t, z0, z1, hex, g) => { b.paint(hex, { glow: g }); slab(b, Math.min(px(a), px(c)), Y, Math.max(px(a), px(c)), Y + t, z0, z1, .025); };
          S(.08, .42, 1.75 + r() * .3, -D, -D + .14, mix(tone, PAL.umber, .55), .1);
          S(.14, .36, .8, -.92, -.5, PAL.white, .18); S(.40, .60, .48, -.88, -.44, mix(tone, PAL.white, .5), .18); S(.68, .92, .24, -.95, -.42, PAL.umber, .1);
        }
        metal(); for (let i = 1; i < n; i++) { const c = x + w * i / n; slab(b, c - .035, Y, c + .035, yt, -.3, -.12, 0); }
        upper(x, X);
      } else if (k === 'd' || k === 'l') {
        const R = k === 'l' ? .85 : 1.15, n = k === 'l' ? 4 : 2, yD = yt, L = w / n, z = -R;
        metal(.8); b.face([[x, y0, -.05], [x, y0, z], [x, yD, z], [x, yD, -.05]], [1, 0, 0]); b.face([[X, y0, -.05], [X, y0, z], [X, yD, z], [X, yD, -.05]], [-1, 0, 0]);
        b.paint(PAL.paverDark); b.face([[x, y0 + .015, .02], [X, y0 + .015, .02], [X, y0 + .015, z], [x, y0 + .015, z]], [0, 1, 0]);
        b.paint(PAL.cream, { glow: .5 }); b.face([[x, yD, -.3], [X, yD, -.3], [X, yD, z], [x, yD, z]], [0, -1, 0]);
        for (let i = 0; i < n; i++) {
          const a = x + i * L, c = a + L, top = y0 + 2.45;
          b.paint(PAL.lamp, { glow: .38, gloss: .4, k: .55 }); b.rect(a, y0, c, top, z);
          metal(); slab(b, a, y0, a + .09, top, z, z + .09, .02); slab(b, c - .09, y0, c, top, z, z + .09, .02); b.rect(a + .09, y0 + .04, c - .09, y0 + .3, z + .06); b.rect(a + .09, top - .12, c - .09, top, z + .06);
          b.paint(PAL.steel, { gloss: .5 }); const hx = i % 2 ? a + .15 : c - .21; slab(b, hx, y0 + .85, hx + .06, y0 + 1.45, z + .07, z + .15, 0);
        }
        b.paint(glass, { gloss: .7 }); b.rect(x, y0 + 2.45, X, yD, z); metal(); slab(b, x, y0 + 2.4, X, y0 + 2.52, z, z + .12, .02);
        upper(x, X);
      } else if (k === 's') {
        b.paint(PAL.steel, { k: .8 }); b.rect(x, y0, X, yT, -.3);
        b.paint(PAL.steel, { gloss: .12 }); const n = 8; for (let i = 0; i < n; i++) { const y = y0 + (yt - y0) * i / n, t = (yt - y0) / n; b.face([[x, y, -.27], [X, y, -.27], [X, y + t, -.17], [x, y + t, -.17]], [0, -.3, 1]); }
        metal(); slab(b, x, yt, X, yt + .5, -.3, .04, .04); slab(b, x, yt + .5, X, yT, -.3, -.12, 0);
      } else { b.paint(wall, { k: .92 }); b.rect(x, y0, X, yT, -.1); b.paint(base); slab(b, x, y0, X, y0 + .7, -.1, .05, .04); b.paint(wall); slab(b, x + .2, y0 + 1, X - .2, yT - .25, -.1, .0, .05); }
    }
    x = X;
  }
  b.paint(fascia); for (const [p, q] of spans) if (q - p > .5) slab(b, p + .06, yT + .1, q - .06, h - .22, 0, .1, .04);
  return { yT, bays: out };
}

/** Fabric awning on slim arms: broad stripes of cloth, hanging valance. Lowest edge stays above 3 m. */
function awning(b, x0, x1, y, hex, hex2, { out = 1.45, drop = .72, val = .28 } = {}) {
  const n = Math.max(3, Math.round((x1 - x0) / .7) | 1), w = (x1 - x0) / n, z0 = .12, lo = Math.max(y - drop, 3.08 + val), bot = lo - val;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, c = a + w; b.paint(i % 2 ? hex2 : hex);
    b.face([[a, y, z0], [c, y, z0], [c, lo, out], [a, lo, out]], [0, 1, .3]); b.rect(a, bot, c, lo, out);
  }
  b.paint(hex, { k: .7 }); b.face([[x0, y - .03, z0], [x1, y - .03, z0], [x1, lo - .03, out], [x0, lo - .03, out]], [0, -1, -.3]); b.face([[x0, bot, out - .02], [x1, bot, out - .02], [x1, lo, out - .02], [x0, lo, out - .02]], [0, 0, -1]);
  b.paint(hex); for (const [x, s] of [[x0, -1], [x1, 1]]) { b.face([[x, y, z0], [x, lo, out], [x, lo, z0]], [s, 0, 0]); b.face([[x - s * .02, y, z0], [x - s * .02, lo, out], [x - s * .02, lo, z0]], [-s, 0, 0]); }
}

/** Awning over bay q, slung from a rail across the window at height y. For fronts where storefronts.js hangs a fascia box over the shop head. */
function slung(b, q, y, hex, hex2, o, x0 = q.x0 + .08, x1 = q.x1 - .08) {
  b.paint(hex, { k: .7 }); slab(b, q.x0, y - .1, q.x1, y + .05, -.2, .15, .03); awning(b, x0, x1, y, hex, hex2, o);
}

/** Flat metal canopy with downlights, hung from tie rods. */
function canopy(b, x0, x1, y, hex, { out = 2, h = .38, rods = true } = {}) {
  b.paint(hex, { gloss: .15 }); b.box({ w: x1 - x0, h, d: out, x: (x0 + x1) / 2, y, z: out / 2, ch: .06 });
  b.paint(PAL.steel, { gloss: .4 }); slab(b, x0 + .02, y + h * .62, x1 - .02, y + h * .62 + .07, out - .1, out + .04, .02);
  const n = Math.max(2, Math.round((x1 - x0) / 1.5)), w = (x1 - x0) / n;
  b.paint(PAL.lamp, { glow: 1.4 }); for (let i = 0; i < n; i++) { const c = x0 + (i + .5) * w; b.face([[c - .13, y - .025, out * .55], [c + .13, y - .025, out * .55], [c + .13, y - .025, out * .55 + .26], [c - .13, y - .025, out * .55 + .26]], [0, -1, 0]); }
  if (rods) { b.paint(PAL.soot); for (const x of [x0 + .5, x1 - .5]) strut(b, [x, y + h, out * .82], [x, y + h + 1.35, .06], .045); }
}

/** Theatre marquee: deep box, blank pale letter panels, bulbs round the edge and across the soffit. */
function marquee(b, x0, x1, y, { out = 2.7, h = 1.3, hex = PAL.oxblood } = {}) {
  b.paint(hex); b.box({ w: x1 - x0, h, d: out, x: (x0 + x1) / 2, y, z: out / 2, ch: .1 });
  b.paint(PAL.ochre, { gloss: .3 }); b.box({ w: x1 - x0 + .16, h: .16, d: out, x: (x0 + x1) / 2, y: y + h, z: out / 2 + .08, ch: .05 });
  b.paint(PAL.white, { glow: .4 }); slab(b, x0 + .4, y + .3, x1 - .4, y + h - .28, out - .02, out + .05, .02);
  const side = (x, s) => b.face([[x + s * .02, y + .3, .3], [x + s * .02, y + .3, out - .35], [x + s * .02, y + h - .28, out - .35], [x + s * .02, y + h - .28, .3]], [s, 0, 0]); side(x0, -1); side(x1, 1);
  b.paint(PAL.lamp, { glow: 1.7 });
  const n = Math.round((x1 - x0) / .5), w = (x1 - x0 - .3) / n;
  for (let i = 0; i <= n; i++) { const c = x0 + .15 + i * w; for (const e of [y + .17, y + h - .15]) b.rect(c - .055, e - .055, c + .055, e + .055, out + .04); }
  const m = Math.round((x1 - x0) / .9), v = (x1 - x0) / m; for (let i = 0; i < m; i++) for (let j = 0; j < 3; j++) { const c = x0 + (i + .5) * v, z = out * (.24 + j * .27); b.face([[c - .07, y - .012, z - .07], [c + .07, y - .012, z - .07], [c + .07, y - .012, z + .07], [c - .07, y - .012, z + .07]], [0, -1, 0]); }
  b.paint(PAL.soot); for (const x of [x0 + .9, x1 - .9]) strut(b, [x, y + h + .1, out * .8], [x, y + h + 1.9, .05], .055);
}

/** Bracketed wall lantern. */
function lantern(b, x, y) {
  b.paint(PAL.soot, { gloss: .2 }); slab(b, x - .09, y - .3, x + .09, y + .25, .14, .2, .02); strut(b, [x, y + .18, .18], [x, y + .3, .42], .03);
  b.cyl({ r: .17, r2: .05, h: .15, x, y: y + .2, z: .42, seg: 8 }); b.paint(PAL.lamp, { glow: 1.5 }); b.cyl({ r: .09, r2: .15, h: .36, x, y: y - .16, z: .42, seg: 8 });
}

/** Iron fire escape: a railed platform at every floor, ladders zigzagging between. Heavy members, few of them. */
function fireEscape(b, x0, w, ys, hex = PAL.soot) {
  const d = 1.15, x1 = x0 + w; b.paint(hex, { k: 1.1 });
  ys.forEach((y, f) => {
    b.box({ w, h: .16, d, x: x0 + w / 2, y, z: d / 2 });
    slab(b, x0, y + .95, x1, y + 1.05, d - .1, d, 0); for (const x of [x0, x1 - .1]) slab(b, x, y + .95, x + .1, y + 1.05, 0, d - .1, 0);
    const n = Math.max(3, Math.round(w / .8)); for (let i = 0; i <= n; i++) { const x = x0 + .04 + (w - .08) * i / n; b.rect(x - .035, y, x + .035, y + 1, d - .03); }
    strut(b, [x0 + .15, y, d * .8], [x0 + .15, y - .8, .02], .05); strut(b, [x1 - .15, y, d * .8], [x1 - .15, y - .8, .02], .05);
    if (f < ys.length - 1) {
      const H = ys[f + 1] - y, s = f % 2, a = s ? x1 - .45 : x0 + .45, c = s ? x0 + .7 : x1 - .7;
      strut(b, [a, y + .1, .3], [c, y + H, .3], .055); strut(b, [a, y + .1, .85], [c, y + H, .85], .055);
      for (let i = 1; i < 7; i++) { const X = a + (c - a) * i / 7, Y = y + H * i / 7; b.face([[X - .12, Y, .3], [X + .12, Y, .3], [X + .12, Y, .85], [X - .12, Y, .85]], [0, -1, 0]); }
    }
  });
}

// ---------------------------------------------------------------- rooftop

/** Water tank, fat and short-legged under a wide conical hat. */
function tank(b, x, y, z, r = 2.2, h = r * 1.5, hat = PAL.slate) {
  const leg = Math.max(2, r * .85), t = y + leg + .3; b.paint(PAL.umber, { k: .8 });
  for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) strut(b, [x + a * r * .74, y, z + c * r * .74], [x + a * r * .62, y + leg, z + c * r * .62], r * .09);
  strut(b, [x - r * .7, y + .3, z + r * .7], [x + r * .65, y + leg, z + r * .65], r * .05); strut(b, [x - r * .7, y + .3, z - r * .7], [x - r * .65, y + leg, z + r * .65], r * .05);
  b.cyl({ r: r * 1.08, h: .3, x, y: y + leg, z, seg: 12 });
  b.paint(mix(PAL.sand, PAL.umber, .3)); b.cyl({ r, r2: r * .94, h, x, y: t, z, seg: 12 });
  b.paint(PAL.soot); for (const k of [.16, .56]) b.cyl({ r: r * (1.05 - k * .05), h: r * .09, x, y: t + h * k, z, seg: 12 });
  b.paint(hat); b.cyl({ r: r * 1.2, h: r * .1, x, y: t + h, z, seg: 12 }); b.cyl({ r: r * 1.14, r2: r * .06, h: r * .82, x, y: t + h + r * .1, z, seg: 12 });
}
const hut = (b, x, y, z, w, h, d, hex) => { b.paint(hex); b.box({ w, h, d, x, y, z, ch: .12 }); b.paint(PAL.slate); b.box({ w: w + .7, h: .4, d: d + .7, x, y: y + h, z, ch: .1 }); };

/** Four-legged lattice mast. t = leg thickness. */
function mast(b, x, z, y0, y1, w0, w1, n, t = .45) {
  const P = (k, i) => { const w = (w0 + (w1 - w0) * k) / 2; return [x + (i === 0 || i === 3 ? -w : w), y0 + (y1 - y0) * k, z + (i < 2 ? w : -w)]; };
  for (let i = 0; i < 4; i++) strut(b, P(0, i), P(1, i), t);
  for (let k = 0; k < n; k++) for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, a = k / n, c = (k + 1) / n;
    strut(b, P(c, i), P(c, j), t * .55); if ((k + i) % 2) strut(b, P(a, i), P(c, j), t * .55); else strut(b, P(a, j), P(c, i), t * .55);
  }
}

// ================================================================ 4 TIMES SQUARE: blue patchwork blade on a tawny slab, four picture frames and a needle

function ts4(ctx) {
  const B = BUILDINGS.ts4, P = B.poly, b = new Builder(), K = DRUM.r + .6;
  const stone = mix(PAL.sand, PAL.ochre, .4), stoneD = mix(PAL.rust, PAL.umber, .35), pale = mix(PAL.cream, PAL.white, .3), metal = mix(PAL.steel, PAL.white, .4);
  const TONE = [
    { span: mix(PAL.navy, PAL.denim, .3), glass: [PAL.glassDark, PAL.navy] },
    { span: mix(PAL.denim, PAL.steel, .35), glass: [PAL.glassBlue, PAL.glassBlue, PAL.glass] },
    { span: mix(PAL.steel, PAL.white, .3), glass: [PAL.glassTeal, PAL.glassBlue] },
  ];
  // The corner behind the round screen steps back to a square notch.
  const nx = DRUM.x + K, nz = DRUM.z + K, NW = P[3], SW = P[0], t = (nz - NW[1]) / (SW[1] - NW[1]);
  const cut = [NW[0] + (SW[0] - NW[0]) * t, nz], N = [P[0], P[1], P[2], [nx, NW[1]], [nx, nz], cut], du = Math.hypot(cut[0] - NW[0], cut[1] - NW[1]);
  const lo = DRUM.y0 - .05, hi = DRUM.y1 + .3, S2 = 32, S0 = 11.75, setY = 56;

  const glassF = (len, y0, y1, seed, tone, wi = -1, off = 0) => {
    const c = TONE[tone], n = bays(b, len, { every: 2, y0, y1, floorH: 6.5, bayW: 5.2, pier: .5, spandrel: 2.3, recess: .34, rib: .1, wall: metal, span: c.span, glass: c.glass, frame: metal, mull: 1, lit: .07, gloss: .75, seed, skip: wi < 0 ? null : signSkip(B, wi, off), flatAbove: 50 });
    ribs(b, len, n, 2, y0, y1, { w: .9, d: .5, hex: metal, gloss: .15, B: wi < 0 ? null : B, wi, du: off });
  };
  const stoneF = (len, y0, y1, seed) => {
    const n = bays(b, len, { every: 2, y0, y1, floorH: 6.5, bayW: 5.2, pier: 2.1, spandrel: 2.4, recess: .5, wall: stone, span: stoneD, glass: [PAL.glass, PAL.glassDark], frame: PAL.umber, mull: 1, lit: .12, seed, sill: pale, flatAbove: 62 });
    ribs(b, len, n, 2, y0, y1, { w: 2.2, d: .5, hex: stone, k: 1.06 });
  };

  // Street
  const glassShop = { h: 7, head: 1.6, wall: metal, base: PAL.granite, trim: PAL.slate, fascia: mix(PAL.navy, PAL.slate, .4), pw: 1.1 };
  const stoneShop = { h: 7, head: 1.6, wall: stone, base: PAL.granite, trim: PAL.umber, fascia: stoneD, pw: 1.5 };
  onWalls(b, P, [3], (len) => {
    const s = shop(b, len, { ...glassShop, pat: '|gvd|vgv|l|vgv|dvv|', seed: 401 });
    for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - .9, q.x1 + .9, 3.9, PAL.slate, { out: 2.4 });
  });
  onWalls(b, P, [2], (len) => {
    shop(b, S2, { ...stoneShop, pat: '|vvv|dvv|s|', seed: 402 });
    b.at({ x: S2 }, () => shop(b, len - S2, { ...glassShop, pat: '|vvd|vgv|', seed: 403 }));
  });
  onWalls(b, P, [0], (len) => {
    shop(b, S0, { ...glassShop, pat: '|vv|', seed: 404 });
    b.at({ x: S0 }, () => { const s = shop(b, len - S0, { ...stoneShop, pat: '|vd|l|vvv|', seed: 405 }); for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - .8, q.x1 + .8, 3.9, PAL.umber, { out: 2.6 }); });
  });
  blank(b, P, [1], 0, setY, stone, .85);
  b.paint(metal, { gloss: .15 }); sweep(b, P, [[0, 7], [0, 8.5], [.3, 8.5], [.3, 8.88], [0, lo]]); // plain wall for lettering, one lip over it
  const corner = [NW, cut, [nx, nz], [nx, NW[1]]];
  b.paint(PAL.slate); b.face(corner.map((p) => [p[0], lo, p[1]]), [0, 1, 0]); b.paint(PAL.slate, { k: .8 }); b.face(corner.map((p) => [p[0], hi, p[1]]), [0, -1, 0]);

  // Podium, notched beside the round screen, whole again above it. No belt on the Broadway wall: signs hang across it.
  b.wall(cut, SW, (len) => glassF(len, lo, hi, 411, 0, 3, du));
  b.wall(P[2], N[3], (len) => { stoneF(S2, lo, hi, 412); b.at({ x: S2 }, () => glassF(len - S2, lo, hi, 413, 0)); });
  b.wall(N[3], N[4], (len) => { b.paint(PAL.slate, { k: .75 }); b.rect(0, lo, len, hi, 0); }); b.wall(N[4], cut, (len) => { b.paint(PAL.slate, { k: .75 }); b.rect(0, lo, len, hi, 0); });
  onWalls(b, P, [0], (len) => { glassF(S0, lo, hi, 414, 0); glassF(S0, hi, setY, 419, 1); b.at({ x: S0 }, () => { stoneF(len - S0, lo, setY, 415); b.paint(pale); slab(b, 0, hi, len - S0, hi + 1.1, 0, .75, .12); }); });
  onWalls(b, P, [3], (len) => glassF(len, hi, setY, 416, 1, 3, 0));
  onWalls(b, P, [2], (len) => { stoneF(S2, hi, setY, 417); b.paint(pale); slab(b, 0, hi, S2, hi + 1.1, 0, .75, .12); b.at({ x: S2 }, () => glassF(len - S2, hi, setY, 418, 1)); });
  coping(b, P, setY, 2.4, pale, { proj: .8, cap: 1, walls: [0, 2, 3] }); // the next building stands 0.3 m off the east wall

  // Tower: glass blade to the square in three big blues that break at different heights, tawny slab behind it
  const I = inset(P, [3, 2, 2.5, 3.5]), xS = 88, G = [I[0], [xS, I[0][1]], [xS, I[3][1]], I[3]], M = [[xS, 221], [114, 221], [114, 173], [xS, 173]], gT = 190, mT = 174;
  const north = [[setY, 104, 0], [104, 150, 2], [150, gT, 1]], south = [[setY, 80, 2], [80, 134, 1], [134, gT, 0]];
  const blocks = (len, list, seed) => list.forEach(([y0, y1, tone], i) => { glassF(len, y0, y1, seed + i, tone); if (i) { b.paint(metal, { gloss: .15 }); slab(b, 0, y0 - .5, len, y0 + .6, 0, .75, .12); } });
  onWalls(b, G, [3], (len) => { const m = len * .44; blocks(m, north, 421); b.at({ x: m }, () => blocks(len - m, south, 431)); });
  onWalls(b, G, [2], (len) => blocks(len, north, 441)); onWalls(b, G, [0], (len) => blocks(len, south, 451));
  blank(b, G, [1], setY, gT, PAL.slate); // full height: the slab behind is 1 to 1.5 m narrower at each end
  onWalls(b, M, [0, 2], (len, i) => stoneF(len, setY, mT, 424 + i)); blank(b, M, [1], setY, mT, stone, .85);
  for (const y of [95, 134]) beltAt(b, M, y, 1.4, .8, pale, [0, 2]);
  grandCornice(b, M, [0, 1, 2], mT, 3.4, 1.9, pale, pale, 5.2); coping(b, M, mT + 3.4, 1.4, stone);
  beltAt(b, G, gT - 5, 5, .85, metal); coping(b, G, gT, 1.8, metal, { proj: .95, cap: .8 });

  // Crown: plant block, four open square frames, mast
  const cx = 88, cz = 197, sq = (r) => [[cx - r, cz + r], [cx + r, cz + r], [cx + r, cz - r], [cx - r, cz - r]];
  plant(b, sq(11), mT, 191.5, PAL.slate, 2.6); plant(b, sq(6), 191.5, 204, stone, 2.4);
  onWalls(b, sq(13.5), [0, 1, 2, 3], (len) => {
    const y = 190.8, H = 27, w = 2.7, bar = (x0, y0, x1, y1, d) => b.box({ w: x1 - x0, h: y1 - y0, d, x: (x0 + x1) / 2, y: y0, z: -.9, ch: .2 });
    b.paint(pale, { gloss: .1 }); bar(0, y, w, y + H, 2); bar(len - w, y, len, y + H, 2); bar(0, y, len, y + w, 2); bar(0, y + H - w, len, y + H, 2);
    const e = 7, v = 1.5, a = e, c = len - e, p = y + e, q = y + H - e; b.paint(mix(PAL.denim, PAL.steel, .35));
    bar(a, p, a + v, q, 1.2); bar(c - v, p, c, q, 1.2); bar(a, p, c, p + v, 1.2); bar(a, q - v, c, q, 1.2);
    for (const [m, n, r, s] of [[w, y + w, a + .4, p + .4], [len - w, y + w, c - .4, p + .4], [w, y + H - w, a + .4, q - .4], [len - w, y + H - w, c - .4, q - .4]]) strut(b, [m, n, -.9], [r, s, -.9], .5);
  });
  b.paint(PAL.steel, { k: 1.1 }); mast(b, cx, cz, 204, 278, 6.4, 2, 9, .5);
  for (const [y, hex] of [[230, PAL.red], [247, PAL.white], [264, PAL.red]]) { b.paint(hex); b.cyl({ r: 2.3, h: 5.6, x: cx, y, z: cz, seg: 10, ch: .4 }); }
  b.paint(PAL.white); b.cyl({ r: .7, r2: .16, h: 26, x: cx, y: 277, z: cz, seg: 8 });

  caster(ctx, P, 0, lo); caster(ctx, N, lo, hi); caster(ctx, P, hi, setY); caster(ctx, G, setY, gT); caster(ctx, M, setY, mT); caster(ctx, sq(11), mT, 191);
  ctx.add('east-ts4', b);
}

// ================================================================ 1500 BROADWAY: fat black and white stripes pinned by a red brick core

function b1500(ctx) {
  const B = BUILDINGS.b1500, P = B.poly, b = new Builder(), white = PAL.white, bone = mix(PAL.bone, PAL.concrete, .25), red = mix(PAL.rust, PAL.oxblood, .3);
  const glass = [PAL.glassDark, PAL.ink, PAL.navy], st = { h: 6.4, head: 1.5, wall: bone, base: PAL.soot, trim: PAL.soot, fascia: PAL.slate, pw: 1.3 };
  onWalls(b, P, [3], (len) => { const s = shop(b, len, { ...st, pat: '|vvd|vgv|l|gvg|dVv|', seed: 501 }); for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - 1.2, q.x1 + 1.2, 3.7, white, { out: 2.7, h: .5 }); });
  onWalls(b, P, [2], (len) => { const s = shop(b, len, { ...st, pat: '|s|vv|dvv|vgd|Vv|', seed: 502, cell: 3 }); for (const q of s.bays) if (q.k === 'V') awning(b, q.x0 + .3, q.x1 - .3, s.yT + .1, PAL.bottle, PAL.bottle); }); // the luggage shop's fascia ends 9 cm past the post
  onWalls(b, P, [0], (len) => shop(b, len, { ...st, pat: '|vvd|gvg|dv|s|', seed: 503 }));
  beltAt(b, P, 6.4, .7, .2, white, [0, 2, 3]);

  // Podium runs above the highest poster (50 m) before anything steps back.
  const pod = 52, T = inset(P, [3, 2, 3, 4]), y0 = 56, y1 = 117;
  onWalls(b, P, [0, 2, 3], (len, i) => ribbon(b, len, { y0: 7.1, y1: pod, fh: 5.6, bh: 2.9, d: .5, hex: white, glass, frame: PAL.slate, seed: 510 + i, B, wi: i }));
  blank(b, P, [1], 0, pod, bone, .85); coping(b, P, pod, 2, white, { proj: .65, cap: 1.4 });
  // Dark recessed storey, so the tower floats off the podium
  const R = inset(T, 1.6); b.paint(PAL.glassDark, { gloss: .7 }); b.prism(R, pod, y0 + .1, { top: false }); b.paint(bone, { k: .8 }); b.prism(T, y0 - .1, y0, { walls: false, top: false, bottom: true });
  onWalls(b, T, [0, 2, 3], (len, i) => ribbon(b, len, { y0, y1, fh: 5.6, bh: 2.8, d: .5, hex: white, glass, frame: PAL.slate, seed: 520 + i, lit: .07 }));
  blank(b, T, [1], y0, y1, bone, .85);
  // Crown of tall slots under a deep white band
  onWalls(b, T, [0, 2, 3], (len) => b.facade(len, { y0: y1, y1: y1 + 7, floorH: 7, bayW: 4.6, pier: 1.9, spandrel: 1, wall: white, glass: PAL.soot, gloss: .2, lit: 0, rib: .4, flatAbove: 200, recess: .6 }));
  blank(b, T, [1], y1, y1 + 7, bone); beltAt(b, T, y1 + 7, 3, .8, white); roof(b, T, y1 + 10);
  plant(b, inset(T, 10), y1 + 10, y1 + 15, PAL.slate, 2);
  // Brick core at the north-west corner breaks the stripes and carries on past the roof
  const nw = inset(T, [0, 0, -1, -1])[3], dx = T[0][0] - T[3][0], dz = T[0][1] - T[3][1], L = Math.hypot(dx, dz), sw = [nw[0] + dx / L * 12, nw[1] + dz / L * 12], cT = 135;
  const core = [sw, [sw[0] + 10, sw[1]], [nw[0] + 12.9, nw[1]], nw];
  b.paint(red); b.prism(core, pod, cT, { top: false, bottom: true }); coping(b, core, cT, 2.2, white, { proj: .7, cap: 1.2 });
  onWalls(b, core, [2, 3], (len) => {
    const c = len / 2; for (let y = y0 + 4; y < cT - 12; y += 14.6) { b.paint(white); slab(b, c - 2.1, y, c + 2.1, y + 10.2, 0, .35, .12); b.paint(PAL.glassDark, { gloss: .6 }); b.rect(c - 1.4, y + .8, c + 1.4, y + 9.4, .4); b.paint(white); slab(b, c - .18, y + .8, c + .18, y + 9.4, .4, .5, 0); }
  });
  caster(ctx, P, 0, pod); caster(ctx, T, pod, y1 + 9); caster(ctx, core, pod, cT + 1, .6);
  ctx.add('east-1500', b);
}

// ================================================================ 1530 BROADWAY: the cream department store, giant arches under a giant cornice

function bowtie(ctx) {
  const B = BUILDINGS.bowtie, P = B.poly, b = new Builder(), cream = mix(PAL.cream, PAL.ochre, .1), white = mix(PAL.white, PAL.cream, .4), rust = mix(PAL.rust, PAL.oxblood, .2), h = 8, top = 35.5;
  const st = { h, head: 1.35, wall: cream, base: PAL.granite, trim: PAL.soot, fascia: mix(PAL.rust, PAL.umber, .4), pw: 1.7, glass: PAL.glass };
  onWalls(b, P, [3], (len) => { const s = shop(b, len, { ...st, pat: '|vvv|vglgv|vvv|', seed: 601 }); for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - 1.4, q.x1 + 1.4, 4.1, PAL.soot, { out: 2.8, h: .55 }); });
  onWalls(b, P, [2], (len) => { const s = shop(b, len, { ...st, pat: '|s|vdv|vgv|dvv|vvv|', seed: 602 }); for (const q of s.bays) if (q.k === 'd') canopy(b, q.x0 - .5, q.x1 + .5, 3.7, PAL.soot, { out: 1.8, h: .3 }); });
  onWalls(b, P, [0], (len) => { const s = shop(b, len, { ...st, pat: '|vvv|vdv|gv|s|', seed: 603 }); for (const q of s.bays) if (q.k === 'd') canopy(b, q.x0 - .5, q.x1 + .5, 3.7, PAL.soot, { out: 1.8, h: .3 }); });
  // Cross-street fronts: one arch per bay, three storeys tall
  onWalls(b, P, [0, 2], (len, wi) => {
    const n = Math.round(len / 11.4), bw = len / n, r = bw * .345, sill = 9.8, spring = 25.5;
    for (let i = 0; i < n; i++) {
      const cx = (i + .5) * bw; b.paint(cream); archWall(b, i * bw, (i + 1) * bw, h, top, cx, r, sill, spring, 0, 1.1, 14);
      bigArch(b, cx, r, sill, spring, 1.1, { glass: [PAL.glass, PAL.glassBlue, PAL.glassDark], iron: rust, trim: white, tw: .75, td: .4, floor: 5.3, band: 1.8, lit: .22, seed: 610 + wi * 10 + i, seg: 14 });
      b.paint(rust); slab(b, cx - bw / 2 + 1.3, 32.2, cx + bw / 2 - 1.3, 34.7, 0, .16, .08);
    }
    b.paint(white); for (let i = 0; i <= n; i++) { const x = i * bw, a = Math.max(0, x - .6), c = Math.min(len, x + .6); slab(b, a, h + .6, c, 30.6, 0, .55, .1); slab(b, Math.max(0, a - .2), 30.6, Math.min(len, c + .2), 31.5, 0, .75, .12); }
  });
  beltAt(b, P, h - .05, .65, .5, white, [0, 2]);
  // Broadway front: wall for the signs, one great pier between them, a window row over the lower one
  onWalls(b, P, [3], (len) => {
    b.paint(cream); b.rect(0, h, 33, top, 0); b.rect(61, h, len, top, 0); b.rect(33, h, 61, 31.6, 0); b.rect(33, 35, 61, top, 0);
    b.at({ x: 33 }, () => bays(b, 28, { y0: 31.6, y1: 35, floorH: 3.4, bayW: 4.7, pier: 1.3, spandrel: .5, recess: .5, wall: cream, glass: [PAL.glass, PAL.glassBlue], frame: PAL.soot, mull: 2, lit: .3, seed: 630 }));
    b.paint(white); for (const [a, c] of [[.1, 1.5], [30.6, 32.4], [61.5, len - .1]]) slab(b, a, h + .6, c, top, 0, .6, .12);
  });
  // Attic and cornice
  onWalls(b, P, [0, 2, 3], (len) => {
    b.paint(cream); b.rect(0, top, len, top + 3.4, 0); const n = Math.round(len / 11.4), bw = len / n;
    for (let i = 0; i < n; i++) { b.paint(rust); slab(b, i * bw + 1.5, top + 1.2, (i + 1) * bw - 1.5, top + 1.95, 0, .14, .05); }
  });
  blank(b, P, [1], 0, top + 6, cream, .85); beltAt(b, P, top, .9, .8, white, [0, 2, 3]);
  const R = top + 6; grandCornice(b, P, [0, 2, 3], top + 3.4, 2.6, 2.1, white, white, 3.8); coping(b, P, R, 1.3, cream, { proj: .25, cap: .45 });
  const Q = [[48, 58], [70, 58], [70, 30], [48, 30]]; plant(b, Q, R, R + 5.4, PAL.slate, 1.8); hut(b, 41, R, 22, 7, 3.6, 9, rust); tank(b, 29, R, 27, 3.3, 5, PAL.slate);
  caster(ctx, P, 0, R + .8); caster(ctx, Q, R, R + 5);
  ctx.add('east-1530', b);
}

// ================================================================ 1540 BROADWAY: folded green glass with a knife edge, light on one side and dark on the other

function b1540(ctx) {
  const B = BUILDINGS.b1540, P = B.poly, b = new Builder(), pale = mix(PAL.bone, PAL.copper, .15), granite = mix(PAL.bottle, PAL.granite, .35);
  const DEEP = { span: mix(PAL.bottle, PAL.soot, .15), glass: [PAL.glassDark, PAL.glassTeal] }, MID = { span: mix(PAL.bottle, PAL.copper, .5), glass: [PAL.glassTeal, PAL.glassTeal, PAL.glass] }, LIGHT = { span: mix(PAL.copper, PAL.bone, .4), glass: [PAL.glassTeal, mix(PAL.glassTeal, PAL.copper, .5)] };
  const st = { h: 6.6, head: 1.5, wall: granite, base: PAL.soot, trim: mix(PAL.bottle, PAL.soot, .5), fascia: PAL.bottle, pw: 1.4, glass: PAL.glassTeal };
  onWalls(b, P, [3], (len) => { const s = shop(b, len, { ...st, pat: '|dvv|vgv|l|vVv|gd|', seed: 701 }); for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - 1, q.x1 + 1, 3.8, pale, { out: 2.7, h: .45 }); });
  onWalls(b, P, [0], (len) => { const s = shop(b, len, { ...st, pat: '|vvv|dgv|l|vv|s|', seed: 702 }); for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - .8, q.x1 + .8, 3.8, pale, { out: 2.4 }); });
  onWalls(b, P, [2], (len) => shop(b, len, { ...st, pat: '|s|vgv|dv|vvv|', seed: 703, cell: 2 }));
  beltAt(b, P, 6.6, .7, .2, pale, [0, 2, 3]);

  const pod = 61, top = 150, wTop = 163, mid = 106; // podium clears the 58 m poster
  const skin = (len, y0, y1, seed, c, wi = -1) => {
    const n = bays(b, len, { every: 2, y0, y1, floorH: 6.5, bayW: 5.1, pier: .5, spandrel: 2.3, recess: .3, rib: .08, wall: c.span, span: c.span, glass: c.glass, frame: pale, mull: 1, lit: .08, gloss: .75, seed, skip: wi < 0 ? null : signSkip(B, wi), flatAbove: 62 });
    ribs(b, len, n, 2, y0, y1, { w: .8, d: .55, hex: pale, gloss: .1, B: wi < 0 ? null : B, wi });
  };
  onWalls(b, P, [0, 2, 3], (len, i) => skin(len, 7.3, pod, 710 + i, DEEP, i)); blank(b, P, [1], 0, pod, granite, .85);
  coping(b, P, pod, 2.4, pale, { proj: .85, cap: 1.2 });

  // Tower with a glass prow driving out over the square
  const T = [[27, -12], [70, -12], [70, -68], [27, -68]], tip = [15.6, -42], W = [tip, [36, -28], [36, -56]], hz = 14 * (27 - 15.6) / 20.4, wS = [27, -42 + hz], wN = [27, -42 - hz];
  const two = (len, seed) => { skin(len, pod, mid, seed, MID); skin(len, mid, top, seed + 1, DEEP); };
  onWalls(b, T, [0, 2], (len, i) => two(len, 720 + i * 2));
  onWalls(b, T, [1], (len) => bays(b, len, { y0: pod, y1: top, floorH: 7.4, bayW: 8, pier: 1.4, spandrel: 2.6, wall: MID.span, glass: MID.glass, lit: .06, seed: 721, flatAbove: 0 }));
  b.wall(T[3], wN, (len) => two(len, 730)); b.wall(wS, T[0], (len) => two(len, 733));
  b.wall(wN, tip, (len) => skin(len, pod, top, 736, DEEP)); b.wall(tip, wS, (len) => skin(len, pod, top, 737, LIGHT));
  onWalls(b, W, [0], (len) => skin(len, top, wTop, 738, LIGHT)); onWalls(b, W, [2], (len) => skin(len, top, wTop, 739, DEEP)); blank(b, W, [1], top, wTop, MID.span);
  beltAt(b, T, mid - 1, 2, .95, pale);
  b.paint(pale); sweep(b, T, [[0, top - 1.4], [1, top - .8], [1, top + 2], [-.5, top + 2], [-.5, top]]); roof(b, T, top);
  b.paint(pale); sweep(b, W, [[0, wTop - 1], [.8, wTop - .4], [.8, wTop + 1.6], [-.5, wTop + 1.6]]); roof(b, W, wTop + .9);
  plant(b, [[40, -20], [64, -20], [64, -60], [40, -60]], top, top + 9, MID.span, 2.4);
  // Spire fin riding the prow
  b.at({ z: -42 }, () => {
    b.paint(mix(pale, PAL.white, .5)); b.extrude([[13.9, 100], [17.6, 94], [17.6, 160], [32, wTop + .9], [21.6, 180], [17.4, 210], [16.4, 210], [13.9, 170]], 1.3);
    b.paint(PAL.steel); strut(b, [16.9, 208, 0], [16.9, 224, 0], .25);
  });
  caster(ctx, P, 0, pod + 1); caster(ctx, T, pod, top); caster(ctx, W, pod, wTop);
  ctx.add('east-1540', b);
}

// ================================================================ I. MILLER BUILDING: a white marble jewel box, four figures on gold

/** Draped standing figure, about 2 m, facing +z. pose 0..3 changes the arms and the fall of the cloth. */
function statue(b, pose) {
  const n = 16, R = (y, rx, rz, cx = 0, cz = 0, f = 0) => { const o = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, k = 1 + f * Math.cos(a * 4 + pose + y * 1.4); o.push([cx + Math.cos(a) * rx * k, y, cz + Math.sin(a) * rz * k]); } return o; };
  const m = pose % 2 ? -1 : 1, w = pose === 2 ? .85 : 1; // pose 2 stands in a narrower tunic
  b.loft([R(0, .38 * w, .31 * w, 0, 0, .13), R(.1, .36 * w, .29 * w, 0, 0, .13), R(.5, .295 * w, .245 * w, .02 * m, 0, .1), R(.82, .255, .205, .035 * m, .01, .06), R(1.0, .235, .18, .04 * m, 0, .02), R(1.19, .162, .13, .02 * m, 0), R(1.34, .195, .152, 0, .02), R(1.46, .212, .125), R(1.54, .15, .09), R(1.59, .07, .07, 0, .003), R(1.655, .061, .066, 0, .008), R(1.70, .073, .09, 0, .025), R(1.77, .087, .106, 0, .017), R(1.85, .091, .112, 0, .004), R(1.93, .07, .086), R(1.968, .02, .025)]);
  b.loft([R(1.64, .055, .04, 0, -.07), R(1.74, .098, .088, 0, -.045), R(1.86, .104, .106, 0, -.028), R(1.955, .076, .08, 0, -.016), R(1.995, .015, .015, 0, -.02)]); // hair
  const arm = (s, el, ha) => { b.tube([[s * .185, 1.485, 0], [s * .235, 1.40, 0], [s * el[0], el[1], el[2]], [s * (el[0] + ha[0]) / 2, (el[1] + ha[1]) / 2, (el[2] + ha[2]) / 2 + .01], [s * ha[0], ha[1], ha[2]]], (t) => .07 - t * .026, 8); b.ball({ r: .052, x: s * ha[0], y: ha[1], z: ha[2] + .01, sy: 1.25, seg: 8, rows: 5 }); };
  arm(m, [.30, 1.17, -.02], [.25, .93, .14]);
  arm(-m, [.29, 1.18, .05], [[.02, 1.33, .19], [.22, 1.24, .27], [.24, .98, .19], [.10, 1.42, .18]][pose]);
  // Shawl or sash, shoulder to opposite hip, then falling free
  b.tube([[-.17 * m, 1.52, .03], [-.09 * m, 1.41, .16], [.05 * m, 1.22, .165], [.19 * m, 1.04, .14], [.255 * m, .8, .13], [.27 * m, .45, .13]], (t) => .034 + .034 * Math.sin(t * Math.PI), 7);
}

/** Half-round niche with a domed head cut behind plane z. */
function niche(b, cx, r, sill, spring, z) {
  const S = 10, V = 4, pt = (i, j) => { const a = Math.PI * i / S, p = Math.PI / 2 * j / V; return [cx + Math.cos(a) * Math.cos(p) * r, spring + Math.sin(p) * r, z - Math.sin(a) * Math.cos(p) * r]; };
  const inward = (p, q) => [cx - (p[0] + q[0]) / 2, spring - (p[1] + q[1]) / 2, z - (p[2] + q[2]) / 2];
  for (let i = 0; i < S; i++) {
    const a = pt(i, 0), c = pt(i + 1, 0); b.face([[a[0], sill, a[2]], [c[0], sill, c[2]], c, a], [cx - (a[0] + c[0]) / 2, 0, z - (a[2] + c[2]) / 2]);
    for (let j = 0; j < V; j++) { const p = pt(i, j), q = pt(i + 1, j), s = pt(i + 1, j + 1), t = pt(i, j + 1); b.face(j === V - 1 ? [p, q, s] : [p, q, s, t], inward(p, s)); }
  }
  const fl = []; for (let i = 0; i <= S; i++) { const p = pt(i, 0); fl.push([p[0], sill, p[2]]); } b.face(fl, [0, 1, 0]);
}

function miller(ctx) {
  const P = BUILDINGS.miller.poly, b = new Builder(), stone = mix(PAL.cream, PAL.white, .4), light = PAL.white, shade = mix(PAL.limestone, PAL.sand, .3), bronze = mix(PAL.umber, PAL.ochre, .3), F = [3, 0];
  const st = { h: 5.4, head: 1.15, wall: stone, base: PAL.oxblood, trim: bronze, fascia: mix(PAL.oxblood, PAL.umber, .2), pw: 1.1 };
  onWalls(b, P, [3], (len) => { shop(b, len, { ...st, pat: '|vdv|vv|', seed: 801 }); });
  onWalls(b, P, [0], (len) => { shop(b, len, { ...st, pat: '|vv|vdv|vv|dv|', seed: 802 }); });
  beltAt(b, P, 5.4, .5, .32, light, F); blank(b, P, [1], 0, 19.7, stone, .85);

  const y0 = 5.9, y1 = 13.5, m = 1.5, r = 2.6, sill = 6.6, spring = 9.95, D = .7;
  const pilaster = (x, w = 1.35) => {
    b.paint(light); slab(b, x - w / 2, y0 + .6, x + w / 2, y1 - .85, 0, .42, .09);
    slab(b, x - w / 2 - .08, y0, x + w / 2 + .08, y0 + .6, 0, .56, .08); slab(b, x - w / 2 - .08, y1 - .85, x + w / 2 + .08, y1, 0, .62, .14);
  };
  onWalls(b, P, F, (len, wi) => {
    const n = wi === 0 ? 4 : 2, bw = (len - 2 * m) / n;
    b.paint(stone); b.rect(0, y0, m, y1, 0); b.rect(len - m, y0, len, y1, 0);
    for (let i = 0; i < n; i++) {
      const a = m + i * bw, cx = a + bw / 2;
      b.paint(stone); archWall(b, a, a + bw, y0, y1, cx, r, sill, spring, 0, D, 16);
      b.paint(light); archTrim(b, cx, r, .45, sill, spring, 0, .24, 16); slab(b, cx - r - .5, sill - .32, cx + r + .5, sill, 0, .42, .07);
      if (wi === 0) {
        // Gold-ground niche with its figure, slim lights either side
        const z = -D, nr = .92, ns = 7.25, np = 9.6;
        b.paint(shade); archWall(b, cx - r, cx + r, sill, spring + r + .1, cx, nr, ns, np, z, 0, 10);
        b.paint(PAL.ochre, { k: 1.12 }); niche(b, cx, nr, ns, np, z);
        b.paint(light); archTrim(b, cx, nr, .22, ns, np, z, .16, 10, false); slab(b, cx - nr - .3, ns - .25, cx + nr + .3, ns, z, z + .42, .06); slab(b, cx - .45, sill, cx + .45, ns - .25, z, z + .24, .06);
        b.paint(stone); b.cyl({ r: .54, h: .2, x: cx, y: ns, z: z - .2, seg: 12, ch: .04 });
        b.paint(PAL.white); b.at({ x: cx, y: ns + .2, z: z - .2, s: 1.3 }, () => statue(b, i));
        for (const s of [-1, 1]) {
          const c = cx + s * 1.8, h = .42; b.paint(PAL.glass, { gloss: .8 }); b.rect(c - h, ns, c + h, 10, z + .02);
          b.paint(bronze, { gloss: .2 }); slab(b, c - h, 8.85, c + h, 9, z, z + .12, 0);
          b.paint(light); slab(b, c - h - .1, ns - .2, c + h + .1, ns, z, z + .26, .04); slab(b, c - h - .1, 10, c + h + .1, 10.28, z, z + .22, .04);
        }
      } else archGlass(b, cx, r, sill, spring, -D, PAL.glass, bronze, 3);
    }
    for (let i = 0; i <= n; i++) pilaster(i === 0 ? .8 : i === n ? len - .8 : m + i * bw);
    // Attic storey
    b.facade(len, { y0: 14.75, y1: 17.05, floorH: 2.3, bayW: (len - 1.8) / (n * 2), margin: .9, pier: 1.9, spandrel: .6, recess: .4, wall: stone, span: shade, glass: [PAL.glass, PAL.glassDark], frame: bronze, mull: 1, lit: .2, seed: 810 + wi });
    b.paint(stone); b.rect(0, 17.05, len, 18, 0);
    // Balustrade: solid dies over the piers, fat balusters between
    const bal = 19.65; b.paint(light); slab(b, 0, bal, len, bal + .25, -.36, .06, .05); slab(b, 0, 20.75, len, 21.1, -.4, .12, .07);
    const die = []; for (let i = 0; i <= n; i++) die.push(i === 0 ? .7 : i === n ? len - .7 : m + i * bw);
    for (const x of die) slab(b, x - .7, bal, x + .7, 21.35, -.44, .2, .08);
    for (let i = 0; i < n; i++) { const a = die[i] + .7, c = die[i + 1] - .7, q = Math.round((c - a) / .75); for (let j = 0; j < q; j++) b.cyl({ r: .22, r2: .12, h: .95, x: a + (c - a) * (j + .5) / q, y: bal + .22, z: -.14, seg: 8 }); }
  });
  beltAt(b, P, y1, .45, .72, light, F); b.paint(PAL.oxblood); sweep(b, P, [[.1, y1 + .45], [.1, 14.42]], F); beltAt(b, P, 14.4, .38, .5, light, F);
  grandCornice(b, P, F, 17.95, 1.7, 1.5, light, light, 2.7); roof(b, P, 19.65);
  caster(ctx, P, 0, 20.4);
  ctx.add('east-miller', b);
}

// ================================================================ THE PALACE: ochre theatre under a monstrous cornice, blue hotel shaft with a cream spine

function palace(ctx) {
  const B = BUILDINGS.palace, P = B.poly, b = new Builder(), terra = mix(PAL.ochre, PAL.cream, .28), rose = mix(PAL.rust, PAL.oxblood, .25), pale = mix(PAL.cream, PAL.white, .35);
  const st = { h: 6, head: 1.35, wall: terra, base: PAL.oxblood, trim: PAL.umber, fascia: PAL.oxblood, pw: 1.2 };
  onWalls(b, P, [3], (len) => {
    const s = shop(b, len, { ...st, pat: '|vvv|lll|dvv|', seed: 901 }), l = s.bays.filter((q) => q.k === 'l');
    marquee(b, l[0].x0 - .9, l[l.length - 1].x1 + .9, 3.6, { out: 2.85, h: 1.6 });
    for (const x of [.6, len - .6]) lantern(b, x, 3.35);
  });
  onWalls(b, P, [2], (len) => { const s = shop(b, len, { ...st, pat: '|s|wd|vvv|vdv|', seed: 902 }); for (const q of s.bays) if (q.k === 'v') slung(b, q, s.yT - .25, PAL.oxblood, PAL.cream, {}, q.x0 + .1, Math.abs(q.x1 - 40.6) < 1 ? 39.5 : q.x1 - .1); }); // florist: box bottom at 4.5, clock hung at u 40
  beltAt(b, P, 6, .7, .3, pale, [2, 3]);

  // The podium stands above the 60 m poster. Its Broadway wall is all signs, so only the corner piers are dressed.
  const pod = 62.5, coT = pod + 3.6, o = { floorH: 6.3, bayW: 5.1, pier: 2.2, spandrel: 2.4, recess: .5, wall: terra, span: rose, glass: [PAL.glass, PAL.glassDark], frame: pale, mull: 1, lit: .16, sill: pale };
  onWalls(b, P, [3], (len) => {
    b.paint(terra); b.rect(0, 6.7, len, pod, 0); b.paint(pale);
    for (const [a, c] of [[.15, 2.5], [len - 2.5, len - .15]]) { slab(b, a, 8.6, c, pod - .4, 0, .7, .14); slab(b, a - .1, 6.7, c + .1, 8.6, 0, .3, .1); }
  });
  onWalls(b, P, [2], (len) => {
    const n = 4, bw = len / n, y = 30;
    for (let i = 0; i < n; i++) { const cx = (i + .5) * bw; b.paint(terra); archWall(b, i * bw, (i + 1) * bw, 6.7, y, cx, 4.1, 9.6, 21.2, 0, 1, 14); bigArch(b, cx, 4.1, 9.6, 21.2, 1, { glass: [PAL.glass, PAL.glassDark], iron: rose, trim: pale, tw: .9, td: .45, floor: 5.8, band: 1.7, lit: .3, seed: 910 + i, seg: 14 }); }
    const k = bays(b, len, { ...o, every: 2, y0: y, y1: pod, seed: 915 }); ribs(b, len, k, 2, y + 1.4, pod, { w: 1.7, d: .55, hex: pale });
    b.paint(pale); slab(b, 0, y, len, y + 1.4, 0, .9, .14);
  });
  onWalls(b, P, [0], (len) => { const k = bays(b, len, { ...o, every: 2, y0: 19, y1: pod, seed: 917 }); ribs(b, len, k, 2, 19, pod, { w: 1.7, d: .55, hex: pale }); });
  blank(b, P, [1], 0, coT, terra, .85);
  grandCornice(b, P, [0, 2, 3], pod, 3.6, 2.6, pale, pale, 4.2); coping(b, P, coT, 2, terra, { proj: .35, cap: .7 });

  // Hotel shaft: a proud cream centre bay between two dark blue flanks
  const S = inset(P, [3, 3, 3, 5]), y0 = coT, top = 124, z0 = S[3][1], z1 = S[0][1], x = S[0][0], a = z0 + (z1 - z0) * .3, c = z0 + (z1 - z0) * .7, xx = x - 1.7, cT = 135, blue = mix(PAL.navy, PAL.denim, .55), steel = mix(PAL.steel, PAL.white, .3);
  const skin = (len, Y, seed) => {
    const n = bays(b, len, { every: 2, y0, y1: Y, floorH: 6.2, bayW: 5.4, pier: .5, spandrel: 2.2, recess: .3, rib: .08, wall: steel, span: blue, glass: [PAL.glassBlue, PAL.glassBlue, PAL.glassDark], frame: null, lit: .14, gloss: .75, seed, flatAbove: 70 });
    ribs(b, len, n, 2, y0, Y, { w: .8, d: .45, hex: steel, gloss: .1 });
  };
  b.wall([x, z0], [x, a], (len) => skin(len, top, 921)); b.wall([x, c], [x, z1], (len) => skin(len, top, 922));
  b.wall([xx, a], [xx, c], (len) => {
    const n = bays(b, len, { y0, y1: top, floorH: 6.2, bayW: 4.9, pier: 1.7, spandrel: 2, recess: .5, wall: pale, span: terra, glass: [PAL.glassBlue, PAL.glass], frame: PAL.umber, mull: 1, lit: .16, seed: 923, flatAbove: 90 });
    ribs(b, len, n, n, y0, top, { w: 2.4, d: .5, hex: pale });
    b.paint(pale); b.rect(0, top, len, cT, 0); b.paint(terra); slab(b, 1.6, top + 1.4, len - 1.6, cT - 1.4, 0, .4, .15);
  });
  b.wall([x, a], [xx, a], (len) => { b.paint(pale); b.rect(0, y0, len, cT, 0); }); b.wall([xx, c], [x, c], (len) => { b.paint(pale); b.rect(0, y0, len, cT, 0); });
  onWalls(b, S, [0, 2], (len, i) => skin(len, top, 924 + i));
  onWalls(b, S, [1], (len) => bays(b, len, { y0, y1: top, floorH: 7.2, bayW: 7.4, pier: 2, spandrel: 2.8, wall: blue, glass: [PAL.glassBlue, PAL.glass], lit: .1, seed: 925, flatAbove: 0 }));
  coping(b, S, top, 4, steel, { proj: 1, cap: 2 });
  const C = [[xx, c], [x + 7, c], [x + 7, a], [xx, a]]; blank(b, C, [0, 1, 2], top, cT, pale); coping(b, C, cT, 2.6, pale, { proj: .95, cap: 1.3 });
  const Q = inset(S, [6, 6, 6, 11]); plant(b, Q, top, 132, PAL.slate, 2.2); hut(b, 46, 132, -129.5, 8, 3, 10, steel);
  caster(ctx, P, 0, coT + 1); caster(ctx, S, coT, top + 3); caster(ctx, Q, top, 132);
  ctx.add('east-palace', b);
}

// ================================================================ 47TH STREET CORNER: oxblood brick wedding cake with cream icing and the biggest water tank in midtown

function e47(ctx) {
  const B = BUILDINGS.e47, P = B.poly, b = new Builder(), brick = mix(PAL.oxblood, PAL.brick, .45), deep = mix(PAL.oxblood, PAL.umber, .4), lime = mix(PAL.cream, PAL.limestone, .25);
  const st = { h: 6.2, head: 1.35, wall: lime, base: PAL.granite, trim: PAL.bottle, fascia: PAL.bottle, pw: 1.25 };
  onWalls(b, P, [3], (len) => { const s = shop(b, len, { ...st, pat: '|vdv|vvv|l|vv|gdv|', seed: 1001 }); for (const q of s.bays) { if (q.k === 'l') canopy(b, q.x0 - .8, q.x1 + .8, 3.7, PAL.bottle, { out: 2.6 }); else if (q.k === 'v') slung(b, q, s.yT - .2, PAL.bottle, PAL.bone, { out: 1.3 }, Math.abs(q.x0 - 15) < 1 ? 15.6 : q.x0 + .08); } }); // fascia boxes start at 4.75, the cobbler's shoe hangs at u 15.2
  onWalls(b, P, [0], (len) => { const s = shop(b, len, { ...st, pat: '|vvv|dv|vgv|s|', seed: 1002 }); for (const q of s.bays) if (q.k === 'v' && !(q.x0 < 11.6 && q.x1 > 11.6)) slung(b, q, s.yT - .2, PAL.rust, PAL.rust, { out: 1.2 }, q.x0 + .08, Math.min(q.x1 - .08, 48.7)); }); // barber's pole at u 11.6; the sidewalk shed ends at u 49.2
  onWalls(b, P, [2], (len) => shop(b, len, { ...st, pat: '|s|gg|dg|gg|', seed: 1003, cell: 2 }));
  beltAt(b, P, 6.2, .8, .3, lime, [0, 2, 3]);
  const tier = (poly, y0, y1, seed, sign, ex) => {
    onWalls(b, poly, [0, 2, 3], (len, i) => {
      const n = bays(b, len, { every: 3, y0, y1, floorH: 5.2, bayW: 5.2, pier: 2.4, spandrel: 2, recess: .5, wall: brick, span: deep, glass: [PAL.glass, PAL.glassDark], frame: i === 2 ? null : lime, mull: 0, bar: 1, lit: .16, seed: seed + i, skip: sign ? signSkip(B, i) : null, sill: lime, flatAbove: i === 2 ? 26 : 90 });
      ribs(b, len, n, 3, y0, y1 + ex, { w: 1.9, d: .8, hex: lime, ch: .2, B: sign ? B : null, wi: i, z0: -.45 });
      // Stepped cream heads close each group of bays
      b.paint(lime); for (let k = 0; k < n; k += 3) { const a = len * k / n, c = len * (k + 3) / n; slab(b, a + .9, y1 - 1.1, c - .9, y1, 0, .5, .1); slab(b, a + 3, y1, c - 3, y1 + ex * .8, -.45, .5, .12); }
    });
    onWalls(b, poly, [1], (len) => bays(b, len, { y0: Math.max(y0, 30), y1, floorH: 7, bayW: 9, pier: 5.6, spandrel: 3.4, wall: brick, glass: PAL.glassDark, lit: .15, seed: seed + 1, flatAbove: 0 }));
    coping(b, poly, y1, 1.6, lime, { proj: .4, cap: .7 });
  };
  const A = inset(P, [4, 4, 4, 4.5]), C = inset(A, [4.5, 6, 4.5, 5]), D = inset(C, [6, 8, 6, 6]);
  blank(b, P, [1], 0, 30, brick, .85); tier(P, 7, 64, 1010, true, 4); tier(A, 64, 85, 1020, false, 3.6); tier(C, 85, 101, 1030, false, 3.4);
  b.paint(brick); b.prism(D, 101, 108.5, { top: false }); grandCornice(b, D, [0, 1, 2, 3], 107.4, 2, 1.5, lime, lime, 3.4); roof(b, D, 109.4);
  onWalls(b, D, [0, 2, 3], (len) => { const n = 4, w = len / n; for (let i = 0; i < n; i++) { const cx = (i + .5) * w; b.paint(lime); slab(b, cx - 1.5, 102.3, cx + 1.5, 106.2, 0, .3, .1); b.paint(PAL.soot); b.rect(cx - 1, 102.8, cx + 1, 105.7, .36); } });
  const tx = (D[0][0] + D[1][0]) / 2, tz = (D[0][1] + D[2][1]) / 2; tank(b, tx, 109.4, tz, 5.2, 6.8, PAL.copper); tank(b, 22.2, 85.1, -214, 1.6, 2.6);
  caster(ctx, P, 0, 65); caster(ctx, A, 64, 86); caster(ctx, C, 85, 102); caster(ctx, D, 101, 109); caster(ctx, [[tx - 4.2, tz + 4.2], [tx + 4.2, tz + 4.2], [tx + 4.2, tz - 4.2], [tx - 4.2, tz - 4.2]], 113, 122);
  ctx.add('east-47th', b);
}

// ================================================================ SIDE STREETS

const CREAM = mix(PAL.cream, PAL.white, .25);
// Colour schemes per building type; ROWS picks them so that neighbours always alternate.
const TONES = {
  A: [{ wall: mix(PAL.oxblood, PAL.brick, .3), trim: CREAM, iron: PAL.soot }, { wall: PAL.brick, trim: PAL.copper, iron: PAL.bottle }, { wall: mix(PAL.rust, PAL.sand, .2), trim: mix(PAL.bone, PAL.sand, .2), iron: PAL.soot }],
  B: [{ wall: mix(PAL.cream, PAL.limestone, .3), body: mix(PAL.cream, PAL.sand, .15), trim: PAL.oxblood }, { wall: CREAM, body: mix(PAL.ochre, PAL.sand, .25), trim: PAL.umber }],
  C: [{ wall: mix(PAL.bottle, PAL.copper, .4), iron: PAL.bottle, trim: mix(PAL.copper, PAL.bone, .55) }, { wall: mix(PAL.camel, PAL.ochre, .3), iron: PAL.bottle, trim: CREAM }, { wall: mix(PAL.denim, PAL.steel, .3), iron: PAL.navy, trim: PAL.bone }],
  D: [{ wall: mix(PAL.cream, PAL.ochre, .12), trim: PAL.white, hut: PAL.rust }, { wall: mix(PAL.ochre, PAL.rust, .2), trim: CREAM, hut: PAL.umber }],
  E: [{ wall: PAL.white, glass: [PAL.glassTeal, PAL.glass] }, { wall: mix(PAL.steel, PAL.white, .2), glass: [PAL.navy, PAL.glassBlue] }],
  S: [{ wall: mix(PAL.rust, PAL.umber, .5), trim: mix(PAL.sand, PAL.umber, .2), door: PAL.bottle }, { wall: mix(PAL.umber, PAL.oxblood, .35), trim: mix(PAL.sand, PAL.rust, .3), door: PAL.red }],
};
const CLOTH = [[PAL.bottle, PAL.bone], [PAL.oxblood, PAL.cream], [PAL.navy, PAL.bone], [PAL.rust, PAL.cream]];

/** Cornice for one front only: flush at the party walls. */
function frontCornice(b, len, y, h, d, hex, brackets = 0) {
  b.paint(hex); slab(b, 0, y, len, y + h * .25, 0, d * .3, .05); b.rect(0, y + h * .25, len, y + h * .55, .07); slab(b, 0, y + h * .55, len, y + h * .82, 0, d * .85, .08); slab(b, 0, y + h * .82, len, y + h, 0, d, .06);
  if (brackets) for (let i = 0; i <= brackets; i++) { const x = .4 + (len - .8) * i / brackets; slab(b, x - .24, y - h * .15, x + .24, y + h * .55, 0, d * .7, .08); }
}

/** One side-street building. dir +1: front faces south (building north of the street), -1: front faces north. */
function lot(ctx, b, x0, x1, zF, dir, dep, style, tone, seed) {
  // Brownstones stand 2.3 m behind the building line, so stoop and area railing stay inside the lot.
  const c = TONES[style][tone], back = style === 'S' ? 2.3 : 0, zW = zF - dir * back;
  const r = rng(seed), zB = zF - dir * dep, zs = Math.max(zW, zB), zn = Math.min(zW, zB), P = [[x0, zs], [x1, zs], [x1, zn], [x0, zn]], fi = dir > 0 ? 0 : 2, w = x1 - x0;
  let wall = c.wall, top;
  const windows = (len, o) => bays(b, len, { recess: .36, lit: .16, seed: seed + 3, flatAbove: 45, glass: [PAL.glass, PAL.glassDark], ...o });
  if (style === 'A') { // brick tenement with iron fire escape
    const nf = 5 + Math.floor(r() * 3), fh = 3.6, h = 5; top = h + nf * fh;
    onWalls(b, P, [fi], (len) => {
      const s = shop(b, len, { h, head: 1.05, pat: w > 15 ? '|vdv|dv|' : '|vdv|', wall: mix(wall, PAL.umber, .3), base: PAL.granite, trim: PAL.soot, fascia: [PAL.bottle, PAL.ochre, PAL.navy][seed % 3], pw: .75, seed }), k = CLOTH[seed % 4];
      s.bays.filter((q) => q.k === 'v').slice(0, 2).forEach((q) => awning(b, q.x0 + .05, q.x1 - .05, s.yT + .1, k[0], k[1], { out: 1.25, drop: .6 }));
      const n = windows(len, { y0: h, y1: top, floorH: fh, bayW: 3.4, pier: 1.8, spandrel: 1.25, wall, span: wall, frame: PAL.bone, mull: 0, bar: 1, sill: c.trim }), bw = len / n;
      b.paint(c.trim); slab(b, 0, h - .05, len, h + .35, 0, .3, .06);
      for (let f = 1; f <= nf; f++) for (let i = 0; i < n; i++) { const m = (i + .5) * bw, hw = bw / 2 - .68; slab(b, m - hw, h + f * fh - .04, m + hw, h + f * fh + .42, 0, .18, .04); }
      const fx = Math.floor(n * .3) * bw + .45; fireEscape(b, fx, Math.min(bw * 2 - .9, len - fx - .3), Array.from({ length: nf - 1 }, (_, f) => h + (f + 1) * fh + .55), c.iron);
      b.paint(wall); b.rect(0, top, len, top + 1.9, 0); frontCornice(b, len, top + .35, 1.7, 1.25, c.trim, n + 1);
      b.paint(c.trim); slab(b, len * .32, top + 2.05, len * .68, top + 3.1, -.5, .35, .12);
    });
    top += 2.05; if (r() < .75) tank(b, x0 + w * .62, top - .45, zF - dir * 6, 2.1, 3, PAL.slate);
  } else if (style === 'B') { // narrow hotel: pale base, long coloured shaft, arcaded crown
    const nf = 7 + Math.floor(r() * 3), fh = 4.2, h = 6, y2 = h + 4.2, y3 = y2 + nf * fh, body = c.body; top = y3 + 6.8;
    onWalls(b, P, [fi], (len) => {
      const s = shop(b, len, { h, head: 1.3, pat: '|v|l|v|', wall, base: PAL.granite, trim: PAL.umber, fascia: mix(wall, PAL.umber, .5), pw: .8, seed });
      for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0 - .4, q.x1 + .4, 3.5, [PAL.bottle, PAL.oxblood, PAL.umber][seed % 3], { out: 2.5, h: .5 });
      const n = Math.max(2, Math.round(len / 4)), bw = len / n;
      windows(len, { y0: h, y1: y2, floorH: 4.2, bayW: bw, pier: 1.5, spandrel: 1.2, wall, span: wall, frame: PAL.umber, mull: 1 });
      windows(len, { y0: y2, y1: y3, floorH: fh, bayW: bw, pier: 2, spandrel: 1.6, wall: body, span: body, frame: PAL.bone, mull: 0, bar: 1, sill: wall });
      ribs(b, len, n, n, y2, y3, { w: 1.7, d: .3, hex: wall });
      for (let i = 0; i < n; i++) { const m = (i + .5) * bw, R = bw * .29; b.paint(wall); archWall(b, i * bw, (i + 1) * bw, y3, top, m, R, y3 + 1.3, y3 + 4.5, 0, .6, 10); archGlass(b, m, R, y3 + 1.3, y3 + 4.5, -.6, PAL.glassDark, PAL.umber, 1); b.paint(c.trim); archTrim(b, m, R, .32, y3 + 1.3, y3 + 4.5, 0, .22, 10); }
      b.paint(wall, { k: 1.06 }); slab(b, 0, h - .1, len, h + .4, 0, .4, .08); slab(b, 0, y2 - .25, len, y2 + .4, 0, .5, .1); slab(b, 0, y3 - .2, len, y3 + .6, 0, .7, .12);
      b.paint(wall); b.rect(0, top, len, top + 2, 0); frontCornice(b, len, top, 2.1, 1.6, c.trim, n * 2);
    });
    wall = body; top += 2.1; tank(b, x0 + w * .36, top - .5, zF - dir * 7, 2.6, 3.8, c.trim); hut(b, x0 + w * .74, top - .5, zF - dir * 12, 4.2, 3.4, 5, body);
  } else if (style === 'C') { // loft: arched windows running the whole height of the front
    const nf = 5 + Math.floor(r() * 2), fh = 4.4, h = 5.6, y1 = h + nf * fh; top = y1 + 3.9;
    onWalls(b, P, [fi], (len) => {
      shop(b, len, { h, head: 1.2, pat: w > 16 ? '|vv|dv|s|' : '|vd|s|', wall, base: PAL.slate, trim: PAL.bottle, fascia: c.iron, pw: .95, seed });
      const n = Math.max(2, Math.round(len / 5.2)), bw = len / n, R = bw / 2 - .85, spring = y1 - R - 1.35, sill = h + 1.3;
      for (let i = 0; i < n; i++) { const m = (i + .5) * bw; b.paint(wall); archWall(b, i * bw, (i + 1) * bw, h, y1, m, R, sill, spring, 0, .7, 12); bigArch(b, m, R, sill, spring, .7, { glass: [PAL.glass, PAL.glassBlue, PAL.glassDark], iron: c.iron, trim: c.trim, tw: .45, td: .28, floor: fh, band: 1.3, lit: .24, seed: seed + 20 + i, mull: 1 }); }
      windows(len, { y0: y1, y1: top, floorH: 3.9, bayW: bw / 2, pier: 1.1, spandrel: 1.4, wall, span: wall, frame: null });
      b.paint(c.trim); slab(b, 0, h - .1, len, h + .5, 0, .42, .08); slab(b, 0, y1 - .25, len, y1 + .5, 0, .6, .1);
      b.paint(wall); b.rect(0, top, len, top + 1.8, 0); frontCornice(b, len, top, 1.9, 1.3, c.trim, n * 2);
    });
    top += 1.9; hut(b, x0 + w * .3, top - .5, zF - dir * 9, 5, 3.6, 5, wall); if (r() < .7) tank(b, x0 + w * .72, top - .5, zF - dir * 7, 2.4, 3.5, PAL.rust);
  } else if (style === 'D') { // playhouse: marquee, three deep arches, attic, stepped gable
    const trim = c.trim, h = 5.8, y1 = 15.2, y2 = 20.2; top = y2;
    onWalls(b, P, [fi], (len) => {
      const s = shop(b, len, { h, head: 1.3, pat: '|w|ll|w|', wall, base: PAL.umber, trim: PAL.umber, fascia: wall, pw: .9, seed }), l = s.bays.filter((q) => q.k === 'l');
      marquee(b, l[0].x0 - .5, l[l.length - 1].x1 + .5, 3.5, { out: 2.6, h: 1.15, hex: [PAL.oxblood, PAL.bottle, PAL.navy][seed % 3] }); lantern(b, .45, 3.35); lantern(b, len - .45, 3.35);
      const n = 3, bw = len / n, R = Math.min(1.85, bw * .31);
      for (let i = 0; i < n; i++) {
        const a = i * bw, cx = a + bw / 2; b.paint(wall); archWall(b, a, a + bw, h, y1, cx, R, 7.3, 11.9, 0, .8, 12); archGlass(b, cx, R, 7.3, 11.9, -.8, PAL.glassDark, PAL.oxblood, 2);
        b.paint(trim); archTrim(b, cx, R, .42, 7.3, 11.9, 0, .28, 12); slab(b, cx - R - .5, 6.9, cx + R + .5, 7.3, 0, .45, .07);
      }
      b.paint(trim); for (let i = 0; i <= n; i++) { const x = Math.min(len - .45, Math.max(.45, i * bw)); slab(b, x - .38, h + .3, x + .38, y1 - .3, 0, .42, .08); slab(b, x - .45, y1 - 1, x + .45, y1 - .3, 0, .56, .12); }
      slab(b, 0, h - .1, len, h + .35, 0, .4, .06); slab(b, 0, y1 - .3, len, y1 + .5, 0, .8, .1);
      windows(len, { y0: y1, y1: y2, floorH: 5, bayW: len / 5, pier: 1.8, spandrel: 2, wall, span: wall, frame: trim, mull: 0, bar: 1, sill: trim });
      b.paint(wall); b.rect(0, y2, len, y2 + 1.8, 0); frontCornice(b, len, y2, 1.9, 1.4, trim, 7);
      b.paint(wall); slab(b, len * .2, y2 + 1.9, len * .8, y2 + 3.2, -.7, .1, .1); slab(b, len * .34, y2 + 3.2, len * .66, y2 + 4.4, -.7, .1, .1); b.paint(trim); slab(b, len * .33, y2 + 4.4, len * .67, y2 + 4.9, -.8, .35, .08);
    });
    top += 1.9; hut(b, x0 + w * .55, top - .5, zF - dir * 17, w * .6, 9, 11, c.hut); // fly tower
  } else if (style === 'S') { // brownstone: high stoop, tall parlour floor, heavy cornice
    const F0 = 2.1, y1 = 6.2, fh = 3.5; top = y1 + 3 * fh;
    onWalls(b, P, [fi], (len) => {
      const bw = len / 3, dx = Math.max(1.35, len / 6), o = { every: 3, bayW: bw, pier: Math.min(1.1, bw * .5), wall, span: wall, frame: CREAM, mull: 0, bar: 1, sill: c.trim };
      b.paint(wall, { k: .85 }); b.rect(0, 0, len, F0, 0);
      windows(len, { ...o, y0: F0, y1, floorH: 4.1, spandrel: .95, lit: .4, skip: (a) => a < bw }); windows(len, { ...o, y0: y1, y1: top, floorH: fh, spandrel: 1.25 });
      b.paint(c.trim); for (let f = 0; f <= 3; f++) for (let i = f ? 0 : 1; i < 3; i++) { const m = (i + .5) * bw, hw = bw / 2 - .35, y = y1 + f * fh; slab(b, m - hw, y - .04, m + hw, y + .4, 0, f ? .22 : .4, .06); }
      // Door case at the head of the stoop
      slab(b, dx - 1.02, F0, dx - .7, F0 + 3, 0, .32, .06); slab(b, dx + .7, F0, dx + 1.02, F0 + 3, 0, .32, .06); slab(b, dx - 1.25, F0 + 3, dx + 1.25, F0 + 3.6, 0, .75, .12);
      b.paint(PAL.lamp, { glow: .7, k: .8 }); b.rect(dx - .7, F0 + 2.35, dx + .7, F0 + 3, .04); b.paint(c.door, { gloss: .12 }); b.rect(dx - .7, F0, dx + .7, F0 + 2.35, .04);
      for (const s of [-1, 1]) slab(b, dx + s * .35 - .24, F0 + .25, dx + s * .35 + .24, F0 + 2.1, .04, .1, .03);
      // Stoop: seven steps between solid cheeks that end in newels at the building line
      const rise = (F0 - CURB) / 7; b.paint(c.trim); for (let i = 0; i < 7; i++) slab(b, dx - .92, CURB + i * rise, dx + .92, CURB + (i + 1) * rise, 0, 2.2 - i * .26, .03);
      b.paint(wall); for (const s of [-1, 1]) { const x = dx + s * 1.05; b.at({ x, ry: -Math.PI / 2 }, () => b.extrude([[0, CURB], [2.05, CURB], [2.05, 1.05], [.6, 3], [0, 3]], .26)); b.box({ w: .42, h: 1.25, d: .42, x, y: CURB, z: 2.05, ch: .06 }); }
      // Sunken area: paving, basement windows, railing
      b.paint(PAL.paverDark); b.face([[0, CURB + .02, 0], [len, CURB + .02, 0], [len, CURB + .02, back], [0, CURB + .02, back]], [0, 1, 0]);
      const ra = dx + 1.3, m = (ra + len) / 2; b.paint(c.trim); slab(b, m - 1, .55, m + 1, 1.9, 0, .12, .04); b.paint(PAL.lamp, { glow: .4, k: .6 }); b.rect(m - .8, .72, m + .8, 1.75, .14);
      const rn = Math.max(3, Math.round((len - ra) / .45)); b.paint(PAL.soot); slab(b, ra, 1.12, len, 1.21, 2.08, 2.17, 0); slab(b, ra, .32, len, .4, 2.08, 2.16, 0);
      for (let i = 0; i <= rn; i++) { const x = ra + .04 + (len - ra - .08) * i / rn; slab(b, x - .03, CURB, x + .03, 1.36, 2.09, 2.15, 0); }
      b.paint(wall); b.rect(0, top, len, top + 1.6, 0); frontCornice(b, len, top, 1.7, 1.15, c.trim, 4);
    });
    top += 1.7; hut(b, x0 + w * .65, top - .5, zW - dir * 6, 2.4, 2.4, 3, wall);
  } else { // postwar offices: fat stripes between end piers
    const h = 5.6, nf = 6 + Math.floor(r() * 3); top = h + nf * 5.4;
    onWalls(b, P, [fi], (len) => {
      const s = shop(b, len, { h, head: 1.2, pat: '|gg|l|v|', wall: PAL.slate, base: PAL.soot, trim: PAL.soot, fascia: PAL.soot, pw: 1, seed }); for (const q of s.bays) if (q.k === 'l') canopy(b, q.x0, q.x1, 3.6, PAL.steel, { out: 1.9, h: .3 });
      b.at({ x: .6 }, () => ribbon(b, len - 1.2, { y0: h, y1: top, fh: 5.4, bh: 2.6, d: .35, hex: wall, glass: c.glass, frame: PAL.steel, seed, pane: 5, lit: .14 }));
      b.paint(wall); slab(b, 0, h, .9, top, -.3, .55, .1); slab(b, len - .9, h, len, top, -.3, .55, .1); slab(b, 0, top, len, top + 1.9, -.3, .7, .14);
    });
    top += 1.9; plant(b, [[x0 + 3, zn + 12], [x1 - 3, zn + 12], [x1 - 3, zn + 5], [x0 + 3, zn + 5]], top - .5, top + 4, PAL.slate);
  }
  // Party walls: bare below, a scatter of flat windows where they rise over the neighbour
  blank(b, P, [1], 0, top, wall, .88);
  if (top > 24) {
    blank(b, P, [3], 0, 15, wall, .9);
    onWalls(b, P, [3], (len) => b.facade(len, { y0: 15, y1: top, floorH: 6.4, bayW: 9, pier: 7, spandrel: 3.6, wall, glass: PAL.glassDark, lit: .12, seed: seed + 9, flatAbove: 0 }));
  } else blank(b, P, [3], 0, top, wall, .9);
  roof(b, P, top - .45);
  caster(ctx, P, 0, top - .2, .35);
}

// [x0, x1, front z, facing, depth, lots]. A lot is its type and colour scheme. The through-blocks 42nd-43rd and 47th-48th are modelled in backdrop.js.
const ROWS = [
  [100, 150, 151, 1, 31, 'C0 B1 E0'],
  [100, 150, 89, -1, 31, 'A0 B0 C2'],
  [84, 150, 71, 1, 31, 'D1 S1 B0 A0 C0'],
  [84, 150, 9, -1, 31, 'C0 D0 A1 B1'],
  [72, 150, -9, 1, 31, 'B1 A0 D0 S0 C2 A2'],
  [72, 150, -71, -1, 31, 'A1 C2 S0 D0 B1 E1'],
  [50, 66, -89, 1, 19, 'S0 A2'],
  [66, 150, -89, 1, 31, 'C0 B0 S1 A2 D0 B1'],
  [66, 150, -151, -1, 31, 'A0 D0 S0 B1 A1 C0'],
];
const WIDE = { A: .95, B: .8, C: 1.1, D: 1.2, E: 1.1, S: .5 };

function sideStreets(ctx) {
  for (const [a, c, z] of [[116, 150, 225], [70, 150, -169]]) ctx.collide.poly([[a, z], [c, z], [c, z === 225 ? 169 : -231], [a, z === 225 ? 169 : -231]]);
  ROWS.forEach(([x0, x1, zF, dir, dep, list], i) => {
    const lots = list.split(' '), b = new Builder(), r = rng(1100 + i), w = lots.map((s) => WIDE[s[0]] * (.95 + r() * .1)), sum = w.reduce((a, c) => a + c, 0);
    let x = x0; w.forEach((k, j) => { const X = j === w.length - 1 ? x1 : x + k / sum * (x1 - x0); lot(ctx, b, x, X, zF, dir, dep, lots[j][0], +lots[j][1], 1200 + i * 37 + j * 11); x = X; });
    const zB = zF - dir * dep, zs = Math.max(zF, zB), zn = Math.min(zF, zB); ctx.collide.poly([[x0, zs], [x1, zs], [x1, zn], [x0, zn]]);
    ctx.add(`east-side-${i}`, b);
  });
}

export function build(ctx) {
  ts4(ctx); b1500(ctx); bowtie(ctx); b1540(ctx); miller(ctx); palace(ctx); e47(ctx); sideStreets(ctx);
}
