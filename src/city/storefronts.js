// EVERYTHING NEW YORK HANGS ON ITS WALLS: blade signs, theatre marquees, painted fascias, awnings, trade signs,
// flags, neon, window air conditioners, wall adverts, pasted posters. Fixed to buildings, so it leans with them.
import { PAL } from '../style.js';
import { BUILDINGS, CURB } from '../layout.js';
import { Builder, rng, mix, ring, FONT } from '../kit.js';
import { take } from './ads.js';
import { Soft } from './wind.js';

const PI = Math.PI, HALF = PI / 2, TAU = PI * 2;
const css = (hex) => '#' + hex.toString(16).padStart(6, '0');

// ---------------------------------------------------------------- where things hang

/** Point on wall w of a building, u metres from its first corner: a frame with x along the wall and z out of it. */
const spot = (name, w, u) => {
  const p = BUILDINGS[name].poly, a = p[w], c = p[(w + 1) % p.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), ux = (c[0] - a[0]) / l, uz = (c[1] - a[1]) / l;
  return { x: a[0] + ux * u, z: a[1] + uz * u, ry: Math.atan2(-uz, ux) };
};
/** The same for side-street walls (they run due east-west), by world x. */
const side = (name, w, x) => spot(name, w, Math.abs(x - BUILDINGS[name].poly[w][0]));

// ---------------------------------------------------------------- drawing with strokes

/** Mitred offset of a path in the plane; positive d = to the left of travel. */
function shift(pts, d, closed = true) {
  const n = pts.length, dir = (i) => { const a = pts[i], c = pts[(i + 1) % n], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[0] - a[0]) / l, (c[1] - a[1]) / l]; };
  return pts.map((p, i) => {
    const o = closed || i < n - 1 ? dir(i) : dir(i - 1), q = closed || i > 0 ? dir((i + n - 1) % n) : o, k = d / Math.max(.2, 1 + q[0] * o[0] + q[1] * o[1]);
    return [p[0] - (q[1] + o[1]) * k, p[1] + (q[0] + o[0]) * k];
  });
}

/** Raised flat ribbon along a path in local xy, standing from z0 to z1. No back. */
function stroke(b, pts, t, z0, z1, closed = false) {
  const n = pts.length, L = shift(pts, t / 2, closed), R = shift(pts, -t / 2, closed), v = (p, z) => [p[0], p[1], z];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, nx = -(pts[j][1] - pts[i][1]), ny = pts[j][0] - pts[i][0];
    b.face([v(R[i], z1), v(R[j], z1), v(L[j], z1), v(L[i], z1)], [0, 0, 1]);
    b.face([v(L[i], z0), v(L[j], z0), v(L[j], z1), v(L[i], z1)], [nx, ny, 0]);
    b.face([v(R[i], z0), v(R[j], z0), v(R[j], z1), v(R[i], z1)], [-nx, -ny, 0]);
  }
  if (!closed) for (const [i, j] of [[0, 1], [n - 1, n - 2]]) b.face([v(L[i], z0), v(R[i], z0), v(R[i], z1), v(L[i], z1)], [pts[i][0] - pts[j][0], pts[i][1] - pts[j][1], 0]);
}

// Block letters for steel signs, on a unit cell. p = open path, o = closed path, d = diagonal cut level at both ends.
const pairs = (a) => a.reduce((o, v, i) => { if (i % 2) o[o.length - 1].push(v); else o.push([v]); return o; }, []);
const p = (...a) => ({ p: pairs(a) }), o = (...a) => ({ p: pairs(a), closed: true }), d = (...a) => ({ d: a });
const BOWL = p(0, 0, 0, 1, .7, 1, 1, .86, 1, .6, .7, .46, 0, .46), STEMS = [p(0, 0, 0, 1), p(1, 0, 1, 1)], ROUND = o(.3, 0, .7, 0, 1, .2, 1, .8, .7, 1, .3, 1, 0, .8, 0, .2);
const GLYPH = {
  A: [p(0, 0, 0, .75, .3, 1, .7, 1, 1, .75, 1, 0), p(0, .42, 1, .42)],
  B: [p(0, 0, 0, 1, .7, 1, .95, .88, .95, .62, .7, .5, 0, .5), p(.7, .5, 1, .36, 1, .14, .7, 0, 0, 0)],
  C: [p(1, .7, 1, .8, .7, 1, .3, 1, 0, .8, 0, .2, .3, 0, .7, 0, 1, .2, 1, .3)],
  D: [o(0, 0, .7, 0, 1, .2, 1, .8, .7, 1, 0, 1)],
  E: [p(1, 1, 0, 1, 0, 0, 1, 0), p(0, .5, .75, .5)],
  F: [p(1, 1, 0, 1, 0, 0), p(0, .5, .75, .5)],
  G: [p(1, .72, 1, .8, .7, 1, .3, 1, 0, .8, 0, .2, .3, 0, .7, 0, 1, .2, 1, .46, .6, .46)],
  H: [...STEMS, p(0, .5, 1, .5)],
  I: [p(.5, 0, .5, 1)],
  J: [p(1, 1, 1, .2, .7, 0, .3, 0, 0, .2, 0, .32)],
  K: [p(0, 0, 0, 1), d(.1, .36, .95, 1), d(.4, .56, .95, 0)],
  L: [p(0, 1, 0, 0, 1, 0)],
  N: [...STEMS, d(.05, 1, .95, 0)],
  O: [ROUND],
  P: [BOWL],
  Q: [ROUND, d(.62, .34, .98, 0)],
  R: [BOWL, d(.5, .46, .95, 0)],
  S: [p(1, .72, 1, .8, .7, 1, .3, 1, 0, .8, 0, .66, .3, .5, .7, .5, 1, .34, 1, .2, .7, 0, .3, 0, 0, .2, 0, .28)],
  T: [p(0, 1, 1, 1), p(.5, 0, .5, 1)],
  U: [p(0, 1, 0, .2, .3, 0, .7, 0, 1, .2, 1, 1)],
  W: [p(0, 1, 0, 0, 1, 0, 1, 1), p(.5, 0, .5, .62)],
  Y: [p(0, 1, 0, .62, .3, .46, .7, .46, 1, .62, 1, 1), p(.5, 0, .5, .46)],
  Z: [p(0, 1, 1, 1), p(0, 0, 1, 0), d(.06, 0, .94, 1)],
};

/** One letter filling the box x0, y0, w, h with strokes t wide. */
function glyph(b, ch, x0, y0, w, h, t, z0, z1) {
  const X = (u) => x0 + t / 2 + u * (w - t), Y = (v) => y0 + t / 2 + v * (h - t), edge = (v) => (v === 0 ? y0 : v === 1 ? y0 + h : Y(v));
  for (const s of GLYPH[ch] || []) {
    if (s.d) {
      const [u0, v0, u1, v1] = s.d, a = X(u0), c = X(u1), e = edge(v0), f = edge(v1), k = t / 2 * Math.hypot(c - a, f - e) / Math.abs(f - e);
      b.face([[a - k, e, z1], [a + k, e, z1], [c + k, f, z1], [c - k, f, z1]], [0, 0, 1]);
      b.face([[a - k, e, z0], [a - k, e, z1], [c - k, f, z1], [c - k, f, z0]], [-1, 0, 0]); b.face([[a + k, e, z0], [a + k, e, z1], [c + k, f, z1], [c + k, f, z0]], [1, 0, 0]);
      continue;
    }
    const q = s.p.map(([u, v]) => [X(u), Y(v)]), n = q.length;
    if (!s.closed) for (const [i, j] of [[0, 1], [n - 1, n - 2]]) { const dx = q[i][0] - q[j][0], dy = q[i][1] - q[j][1], l = Math.hypot(dx, dy); q[i] = [q[i][0] + dx / l * t / 2, q[i][1] + dy / l * t / 2]; }
    stroke(b, q, t, z0, z1, !!s.closed);
  }
}
const cell = (c) => (c === ' ' ? .34 : c === 'I' ? .26 : .68);
const wordWidth = (text, h) => [...text].reduce((s, c) => s + (cell(c) + .2) * h, -.2 * h);
/** A line of block letters, centred on x = 0, standing on y = 0. */
function word(b, text, h, t, z0, z1) { let x = -wordWidth(text, h) / 2; for (const c of text) { const w = cell(c) * h; if (c !== ' ') glyph(b, c, x, 0, w, h, Math.min(t, w), z0, z1); x += w + .2 * h; } }

// ---------------------------------------------------------------- small parts

/** Lamp bulb: a blunt six-sided gem facing +z. */
function gem(b, r, h) {
  const at = (i, k, z) => [Math.cos(i / 6 * TAU) * r * k, Math.sin(i / 6 * TAU) * r * k, z];
  b.face(Array.from({ length: 6 }, (_, i) => at(i, .55, h)), [0, 0, 1]);
  for (let i = 0; i < 6; i++) { const m = (i + .5) / 6 * TAU; b.face([at(i, 1, 0), at(i + 1, 1, 0), at(i + 1, .55, h), at(i, .55, h)], [Math.cos(m), Math.sin(m), .5]); }
}
const round = (r, n, z = 0) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * TAU) * r, Math.sin(i / n * TAU) * r, z]);
/** Disc standing in local xy, thickness d, centred on z = 0. */
const disc = (b, x, y, r, d, seg = 16, ch = 0) => b.at({ x, y, z: -d / 2, rx: HALF }, () => b.cyl({ r, h: d, seg, ch }));
const bar = (b, x0, y0, x1, y1, d, z = 0) => b.box({ w: x1 - x0, h: y1 - y0, d, x: (x0 + x1) / 2, y: y0, z });

/** Half sunburst standing on y = 0: alternating rays, a neon arc. */
function fan(b, r, hexA, hexB, neon) {
  const n = 9, at = (a, k) => [Math.cos(a) * k, Math.sin(a) * k];
  for (let i = 0; i < n; i++) { b.paint(i % 2 ? hexB : hexA); b.extrude([[0, 0], at(PI * i / n, r * (i % 2 ? .88 : 1)), at(PI * (i + 1) / n, r * (i % 2 ? .88 : 1))], i % 2 ? .18 : .3); }
  b.paint(neon, { glow: 1.45 }); for (const s of [0, PI]) b.at({ ry: s }, () => stroke(b, Array.from({ length: 9 }, (_, i) => at(PI * i / 8, r * .5)), .09, .14, .23));
}

/** Gooseneck lamp over a sign board whose front is at z, top at y. */
function gooseneck(b, x, y, z) {
  b.paint(PAL.soot, { gloss: .1 }).tube([[x, y - .1, z - .2], [x, y + .4, z], [x, y + .5, z + .5], [x, y + .28, z + .78]], .045, 5);
  b.at({ x, y: y + .2, z: z + .8, rx: .5 }, () => {
    b.paint(PAL.bottle, { gloss: .2 }).lathe([[.07, .14], [.14, .06], [.3, -.14]], 8);
    b.paint(PAL.lamp, { glow: 1.2 }); b.face(Array.from({ length: 8 }, (_, i) => [Math.cos(i / 8 * TAU) * .24, -.16, Math.sin(i / 8 * TAU) * .24]), [0, -1, 0]);
  });
}

// soft(b, draw, weight), handed in by build(), draws the parts that answer the wind; what they hang from stays in b.

/** Quarter-round cloth awning in broad stripes with a scalloped edge. The scallops stir, from nothing at the seam. */
function barrel(b, soft, x0, x1, yT, yB, hexA, hexB, out = 1.4) {
  const n = Math.max(5, Math.round((x1 - x0) / .72) | 1), w = (x1 - x0) / n, S = 4, z0 = .15;
  const q = Array.from({ length: S + 1 }, (_, i) => { const a = HALF * i / S; return [z0 + Math.sin(a) * out, yB + Math.cos(a) * (yT - yB)]; });
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w, c = a + w; b.paint(i % 2 ? hexB : hexA);
    for (let j = 0; j < S; j++) b.face([[a, q[j][1], q[j][0]], [c, q[j][1], q[j][0]], [c, q[j + 1][1], q[j + 1][0]], [a, q[j + 1][1], q[j + 1][0]]], [0, S - j, j + 1]);
  }
  soft(b, (q) => {
    for (let i = 0; i < n; i++) {
      const a = x0 + i * w, c = a + w, z = z0 + out, flap = [[a, yB, z], [c, yB, z], [c, yB - .2, z], [(a + c) / 2 + w * .22, yB - .34, z], [(a + c) / 2 - w * .22, yB - .34, z], [a, yB - .2, z]];
      q.paint(i % 2 ? hexB : hexA); q.face(flap, [0, 0, 1]); q.face(flap, [0, 0, -1]);
    }
  }, (x, y) => { const k = Math.max(0, yB - y) / .34; return [.05 * k, .035 * k, x * 3]; });
  b.paint(hexA, { k: .72 }); for (let j = 0; j < S; j++) b.face([[x0, q[j][1], q[j][0]], [x1, q[j][1], q[j][0]], [x1, q[j + 1][1], q[j + 1][0]], [x0, q[j + 1][1], q[j + 1][0]]], [0, j - S, -j - 1]);
  b.paint(hexA, { k: .92 }); for (const [x, s] of [[x0, -1], [x1, 1]]) b.face([[x, yB, z0], ...q.map(([z, y]) => [x, y, z])], [s, 0, 0]);
}

/** Flag on a raked pole. The cloth streams along the wall (dir 1 or -1), sags, and waves more toward its loose end. */
function flag(b, soft, x, y, dir) {
  const T = .85, L = 2.75, D = 1.8, S = 9, R = 13, cT = Math.cos(T), sT = Math.sin(T);
  b.at({ x, y, rx: T }, () => {
    b.paint(PAL.ochre, { gloss: .3 }).cyl({ r: .075, r2: .055, h: 3.5, seg: 8 }); b.ball({ r: .14, y: 3.58, seg: 8, rows: 5 });
    const P = (s, v) => { const sag = .6 * s * s + .1 * s; return [dir * (.06 + s * L), 3.3 - v * D - sag * cT, .2 * Math.sin(s * 8.2 + v * 1.1) * Math.min(1, s * 2.4) + sag * sT]; };
    soft(b, (b) => {
      for (let r = 0; r < R; r++) for (let i = 0; i < S; i++) {
        if (i < 4 && r < 7) b.paint(PAL.navy); else b.paint(r % 2 ? PAL.white : PAL.red);
        const f = [P(i / S, r / R), P((i + 1) / S, r / R), P((i + 1) / S, (r + 1) / R), P(i / S, (r + 1) / R)]; b.face(f, [0, 0, 1]); b.face(f, [0, 0, -1]);
      }
      b.paint(PAL.white); for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) {
        const [px, py, pz] = P((i + .5) / S, (1.2 + r * 2.3) / R); for (const s of [1, -1]) { const z = pz + s * .045, k = .085; b.face([[px - k, py, z], [px, py - k, z], [px + k, py, z], [px, py + k, z]], [0, 0, s]); }
      }
    }, (u) => { const k = Math.max(0, Math.abs(u) - .06) / L; return [.15 * k * k, .06 * k, -5 * k]; });
  });
  b.paint(PAL.soot); b.box({ w: .36, h: .6, d: .9, x, y: y - .28, z: -.18, ch: .06 });
}

/** Window air conditioner on its two little brackets. */
function cooler(b, x, y, tone) {
  b.paint(tone); b.box({ w: 1.02, h: .66, d: 1.12, x, y, z: .05, ch: .05 }); // reaches back to the recessed glass
  b.paint(PAL.soot, { k: 1.1 }); b.rect(x - .4, y + .1, x + .4, y + .56, .63); b.paint(tone, { k: .85 }); for (const k of [.2, .33, .46]) b.rect(x - .4, y + k, x + .4, y + k + .05, .65);
  b.paint(PAL.soot); for (const s of [-1, 1]) b.at({ x: x + s * .36, y, ry: -HALF }, () => b.extrude([[0, 0], [.56, 0], [0, -.5]], .07));
}

// ---------------------------------------------------------------- hanging trade signs. Frame: x points away from the wall, both sides seen.

const TRADE = {
  pizza(b) {
    b.paint(mix(PAL.cab, PAL.cream, .25)); b.extrude([[-.95, -.6], [.95, -.6], [.52, -1.42], [.5, -1.68], [.36, -1.66], [.34, -1.75], [0, -2.45], [-.4, -1.66], [-.44, -1.86], [-.56, -1.84], [-.58, -1.3]], .28);
    b.paint(PAL.red); for (const [x, y, r] of [[-.42, -.98, .21], [.38, -1.02, .23], [-.06, -1.52, .2]]) disc(b, x, y, r, .4, 10);
    b.paint(PAL.bottle); for (const [x, y] of [[.02, -.86], [.18, -1.36], [-.3, -1.38]]) bar(b, x - .08, y - .05, x + .08, y + .05, .36);
    b.paint(mix(PAL.sand, PAL.rust, .3)); b.tube([[-1.12, -.56, 0], [-.6, -.4, 0], [0, -.34, 0], [.6, -.4, 0], [1.12, -.56, 0]], (t) => .17 + .06 * Math.sin(t * PI), 8);
  },
  shoe(b) {
    b.paint(PAL.oxblood); b.extrude([[-1, -1.42], [1.1, -1.42], [1.16, -1.16], [.9, -.96], [.45, -.84], [.05, -.46], [-.06, -.3], [-.88, -.3], [-1.02, -.75]], .46);
    b.paint(PAL.rust); b.extrude([[.55, -1.42], [1.1, -1.42], [1.16, -1.16], [.9, -.96], [.55, -.87]], .52); b.extrude([[-1, -1.42], [-.62, -1.42], [-.62, -.9], [-1.0, -.8]], .52);
    b.paint(PAL.cream); for (let i = 0; i < 3; i++) { const x = .0 + i * .15, y = -.6 - i * .11; b.extrude([[x - .2, y - .2], [x - .1, y - .25], [x + .05, y - .02], [x - .05, y + .03]], .54); }
    b.paint(PAL.soot); b.extrude([[-1.06, -1.56], [1.24, -1.56], [1.2, -1.42], [-1.06, -1.42]], .58); b.extrude([[-1.06, -1.8], [-.5, -1.8], [-.45, -1.56], [-1.06, -1.56]], .58);
  },
  cup(b) {
    b.paint(PAL.soot); b.box({ w: .08, h: 1.6, d: .08, y: -1.6 });
    b.paint(PAL.white); b.lathe([[.34, -1.94], [.95, -1.76], [.97, -1.69], [.4, -1.74]], 16); b.lathe([[.32, -1.74], [.5, -1.6], [.66, -1.1], [.7, -.82]], 16);
    b.paint(PAL.red); b.lathe([[.665, -1.18], [.715, -1.0]], 16); b.paint(PAL.white); b.tube([[.6, -1.02, 0], [.98, -.96, 0], [1.05, -1.28, 0], [.56, -1.42, 0]], .08, 6);
    b.paint(PAL.cream, { glow: .7 }); for (const r of [0, PI]) b.at({ ry: r }, () => { for (const x of [-.32, .3]) stroke(b, [[x, -.74], [x + .13, -.6], [x - .09, -.4], [x + .1, -.18]], .1, .05, .13); });
  },
  clock(b) {
    b.paint(PAL.bottle, { gloss: .2 }); disc(b, 0, -1.2, 1.05, .5, 20, .08); b.extrude([[-.4, -.28], [.4, -.28], [.24, .0], [-.24, .0]], .36); b.extrude([[-.3, -2.2], [.3, -2.2], [0, -2.6]], .3);
    for (const s of [0, PI]) b.at({ y: -1.2, z: 0, ry: s }, () => {
      b.paint(PAL.ochre, { gloss: .3 }); b.face(round(.93, 20, .28), [0, 0, 1]); b.paint(PAL.cream, { glow: .55 }); b.face(round(.82, 20, .31), [0, 0, 1]);
      b.paint(PAL.ink); for (let i = 0; i < 12; i++) b.at({ rz: -i * PI / 6 }, () => b.rect(i % 3 ? -.03 : -.055, .6, i % 3 ? .03 : .055, .76, .335));
      b.at({ rz: -170 * PI / 180 }, () => stroke(b, [[0, -.12], [0, .42]], .12, .33, .37)); b.at({ rz: -240 * PI / 180 }, () => stroke(b, [[0, -.16], [0, .66]], .08, .37, .41));
    });
  },
  balls(b) {
    b.paint(PAL.soot); b.tube([[-.75, -.55, 0], [-.6, -.12, 0], [0, .02, 0], [.6, -.12, 0], [.75, -.55, 0]], .055, 6); b.box({ w: .09, h: .9, d: .09, y: -.9 });
    b.paint(PAL.cab, { gloss: .45 }); for (const [x, y] of [[-.75, -.92], [.75, -.92], [0, -1.3]]) b.ball({ r: .44, x, y, seg: 14, rows: 8 });
  },
};
/** Bracket with a trade sign on it, hung `out` metres from the wall. In a gust the sign swings a few centimetres on its hangers. */
function trade(b, soft, x, y, kind, out = 1.6) {
  b.paint(PAL.soot, { gloss: .1 }); b.box({ w: .12, h: .12, d: out + .75, x, y, z: (out + .75) / 2, ch: .02 }); b.box({ w: .4, h: 1.3, d: .12, x, y: y - .1, z: .06, ch: .03 });
  b.tube([[x, y + 1.05, .1], [x, y + .75, out * .5], [x, y + .1, out + .55]], .045, 5); b.ball({ r: .12, x, y: y + .06, z: out + .8, seg: 8, rows: 5 });
  b.at({ x, y: y - .02, z: out, ry: -HALF }, () => soft(b, (q) => {
    q.paint(PAL.soot); if (kind !== 'balls' && kind !== 'cup') for (const s of [-.3, .3]) q.box({ w: .07, h: .66, d: .07, x: s, y: -.6 }); TRADE[kind](q);
  }, (u, v) => [Math.max(0, -v) * .022, 0]));
}

function barberPole(b, x, y) {
  const z = .62, C = [PAL.red, PAL.red, PAL.red, PAL.white, PAL.white, PAL.white, PAL.navy, PAL.navy, PAL.navy, PAL.white, PAL.white, PAL.white];
  b.paint(PAL.white, { glow: .25 }); b.loft(Array.from({ length: 15 }, (_, i) => ring({ x, y: y + i * .11, z, rx: .22, n: 12 })), { flat: true, colorAt: (i, j) => C[(i + j) % 12] });
  b.paint(PAL.steel, { gloss: .5 }); b.lathe([[.1, y - .3], [.27, y - .16], [.3, y], [.24, y + .02]], 12, { x, z }); b.lathe([[.24, y + 1.52], [.3, y + 1.54], [.27, y + 1.7], [.1, y + 1.84]], 12, { x, z }); b.ball({ r: .15, x, y: y + 1.94, z, seg: 10, rows: 6 });
  for (const h of [-.12, 1.58]) b.box({ w: .12, h: .12, d: z, x, y: y + h, z: z / 2 });
}

// ---------------------------------------------------------------- printed art

/** Sign painter's capitals: cap height H, squeezed to fit maxW, with a solid block shade falling to the lower right. */
function letters(g, s, cx, cy, maxW, H, fill, shade = null, { depth = .13, skew = 0 } = {}) {
  g.font = `800 100px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const sy = H / 71, sx = Math.min(sy * 1.2, maxW / g.measureText(s).width);
  const put = (k, c) => { g.save(); g.translate(cx + k, cy + H / 2 + k); g.transform(1, 0, -skew, 1, 0, 0); g.scale(sx, sy); g.fillStyle = css(c); g.fillText(s, 0, 0); g.restore(); };
  if (shade != null) for (let i = 5; i > 0; i--) put(depth * H * i / 5, shade);
  put(0, fill);
}
const star = (g, x, y, r, hex, n = 5, inner = .42) => { g.fillStyle = css(hex); g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -HALF + i * PI / n, k = i % 2 ? r * inner : r; g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); } g.fill(); };
/** Dry-brush streaks: weather on paint. */
function streak(g, w, h, seed, a = .1) { const r = rng(seed); g.save(); for (let i = 0; i < 26; i++) { g.globalAlpha = a * r(); g.fillStyle = css(r() < .5 ? PAL.white : PAL.umber); g.fillRect(r() * w - w * .1, r() * h, w * (.1 + r() * .4), h * (.01 + r() * .03)); } g.restore(); }

// key: words, width in metres, ground, letters, shade
const SHOPS = {
  pizza: ['PIZZA BY THE SLICE', 12, PAL.red, PAL.white, PAL.oxblood],
  deli: ['DELI', 7, PAL.bottle, PAL.cream, PAL.ink],
  coffee: ['COFFEE SHOP', 9, PAL.cream, PAL.oxblood, PAL.ochre],
  souvenirs: ['SOUVENIRS', 9, PAL.cab, PAL.red, PAL.oxblood],
  repair: ['SHOE REPAIR', 10, PAL.navy, PAL.cream, PAL.red],
  news: ['NEWSSTAND', 9, PAL.oxblood, PAL.cab, PAL.ink],
  camera: ['CAMERAS & LUGGAGE', 11, PAL.bottle, PAL.cab, PAL.ink],
  bagels: ['BAGELS', 7, PAL.cream, PAL.navy, PAL.ochre],
  flowers: ['FLOWERS', 8, PAL.copper, PAL.white, PAL.bottle],
  barber: ['BARBER', 7, PAL.white, PAL.red, PAL.navy],
  diner: ['24 HOUR DINER', 11, PAL.red, PAL.cream, PAL.navy],
  tickets: ['TICKETS', 8, PAL.oxblood, PAL.cream, PAL.red],
  pawn: ['PAWN', 6, PAL.navy, PAL.cab, PAL.ink],
};
function fasciaArt(g, w, h, [text, , ground, ink, shade], seed) {
  g.fillStyle = css(ground); g.fillRect(0, 0, w, h);
  g.strokeStyle = css(ink); g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
  const e = h * .55; for (const x of [e, w - e]) { if (seed % 3 === 0) star(g, x, h / 2, h * .2, ink); else if (seed % 3 === 1) star(g, x, h / 2, h * .2, ink, 4, .5); else { g.fillStyle = css(ink); g.beginPath(); g.arc(x, h / 2, h * .13, 0, TAU); g.fill(); g.fillStyle = css(shade); g.beginPath(); g.arc(x, h / 2, h * .06, 0, TAU); g.fill(); } }
  letters(g, text, w / 2 - 3, h / 2 - 3, w - h * 2, h * .54, ink, shade, { skew: seed % 4 === 1 ? .16 : 0 });
  streak(g, w, h, seed + 40);
}

function boardArt(g, w, h, lines) {
  g.fillStyle = css(PAL.white); g.fillRect(0, 0, w, h); const n = lines.length;
  lines.forEach((s, i) => {
    const y = h * (i + .5) / n; g.fillStyle = css(PAL.sand); g.globalAlpha = .55; g.fillRect(0, y + h / n * .36, w, 2); g.fillRect(0, y - h / n * .38, w, 2); g.globalAlpha = 1;
    letters(g, s, w / 2, y, w * .92, h / n * .62, i % 2 && n > 1 ? PAL.red : PAL.ink);
  });
}

/** Painted wall advert after sixty summers: colours sunk into the brick, paint gone in patches. */
function ghostArt(g, w, h, lines, ground, ink, wall, seed) {
  g.fillStyle = css(mix(ground, wall, .35)); g.fillRect(0, 0, w, h);
  g.strokeStyle = css(mix(ink, wall, .3)); g.lineWidth = w * .018; g.strokeRect(w * .035, w * .035, w * .93, h - w * .07);
  const sum = lines.reduce((s, [, k]) => s + k, 0); let y = h * .09;
  for (const [text, k] of lines) { const H = h * .82 * k / sum; letters(g, text, w / 2, y + H / 2, w * .84, H * .74, mix(ink, wall, .25), k > 1 ? mix(PAL.umber, wall, .4) : null, { depth: .07 }); y += H; }
  g.save(); g.globalAlpha = .22; g.fillStyle = css(wall); g.fillRect(0, 0, w, h); g.restore();
  const r = rng(seed); g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  for (let c = 0; c < 26; c++) { // flaked patches in brick-shaped bites, thickest along the edges
    const edge = r() < .6, cx = edge ? (r() < .5 ? r() * .1 : 1 - r() * .1) * w : r() * w, cy = r() * h, n = edge ? 30 : 14;
    for (let i = 0; i < n; i++) { const x = cx + (r() + r() - 1) * w * .11, q = cy + (r() + r() - 1) * h * .1, H = h * .013; g.fillRect(Math.round(x / 14) * 14, Math.round(q / H) * H, 14 + r() * 16, H * .9); }
  }
  g.restore();
}

/** Street bills that are drawn here; the painted ones come from ads.js. */
const POSTERS = [
  (g, w, h) => { // record
    g.fillStyle = css(PAL.navy); g.fillRect(0, 0, w, h); for (const [r, c] of [[.44, PAL.ink], [.36, PAL.slate], [.34, PAL.ink], [.27, PAL.slate], [.25, PAL.ink], [.16, PAL.red], [.03, PAL.cream]]) { g.fillStyle = css(c); g.beginPath(); g.arc(w * .62, h * .64, w * r * 1.25, 0, TAU); g.fill(); }
    letters(g, 'JAZZ', w / 2, h * .15, w * .84, h * .17, PAL.cab, PAL.red); letters(g, 'EVERY NIGHT', w / 2, h * .94, w * .8, h * .055, PAL.cream);
  },
  (g, w, h) => { // stage curtain
    g.fillStyle = css(PAL.oxblood); g.fillRect(0, 0, w, h); g.fillStyle = css(PAL.cream); g.beginPath(); g.moveTo(w * .5, 0); g.quadraticCurveTo(w * .46, h * .5, w * .12, h * .72); g.lineTo(w * .88, h * .72); g.quadraticCurveTo(w * .54, h * .5, w * .5, 0); g.fill();
    g.strokeStyle = css(PAL.red); g.lineWidth = w * .05; for (const s of [-1, 1]) for (const k of [.22, .36]) { g.beginPath(); g.moveTo(w * (.5 + s * k), 0); g.quadraticCurveTo(w * (.5 + s * k), h * .4, w * (.5 + s * .5), h * .62); g.stroke(); }
    letters(g, 'MATINEE', w / 2, h * .81, w * .86, h * .1, PAL.cab, PAL.ink); letters(g, 'WED & SAT', w / 2, h * .925, w * .7, h * .06, PAL.cream);
  },
  (g, w, h) => { // skyline
    g.fillStyle = css(PAL.cream); g.fillRect(0, 0, w, h); g.fillStyle = css(PAL.red); g.beginPath(); g.arc(w * .66, h * .36, w * .25, 0, TAU); g.fill();
    g.fillStyle = css(PAL.bottle); for (const [x, t, k] of [[0, .5, .2], [.18, .34, .16], [.32, .56, .16], [.46, .22, .14], [.58, .48, .2], [.76, .4, .24]]) g.fillRect(w * x, h * t, w * k, h * (.76 - t)); g.fillRect(w * .52, h * .12, w * .02, h * .12);
    letters(g, 'NEW YORK', w / 2, h * .87, w * .88, h * .12, PAL.ink, PAL.cab);
  },
];

// ================================================================ BUILD

export function build(ctx) {
  const groups = new Map(), lit = [new Builder(), new Builder(), new Builder()], D = ctx.wallDecals;
  /** Work in the frame of a spot. One mesh per block and side of the avenue. */
  const on = (s, fn) => { const k = (s.x < 0 ? 'w' : 'e') + Math.round(s.z / 80); if (!groups.has(k)) groups.set(k, new Builder()); const b = groups.get(k); b.at(s, () => fn(b)); };
  const softs = new Soft(ctx, 'soft-shops'), soft = (b, draw, weight) => softs.draw(b.M, draw, weight);
  /** Printed art in frame t inside whatever frame b is in now. */
  const print = (b, t, w, h, art, opt) => { b.push(t); D.place(b.M.clone(), w, h, art, opt); b.pop(); };
  /** Chasing bulb facing +z of t: a dead lamp in the wall, and a burning one in one of three meshes that take turns. */
  const bulb = (b, t, k, r = .11) => {
    b.push(t); b.paint(PAL.lamp, { k: .45 }); b.face(round(r * .8, 6, .025), [0, 0, 1]);
    const g = lit[k % 3]; g.pushM(b.M); g.paint(PAL.lamp, { glow: 1.45 }); gem(g, r, r * .9); g.pop(); b.pop();
  };

  // -------------------------------------------------------------- blade signs

  function blade(s, text, y, h, { face, trim, ink = PAL.white, neon = PAL.lamp, top = 'step', w = 1.6, from = .6 }) {
    if (top === 'arrow') from = Math.max(from, .85);
    on(s, (b) => b.at({ ry: -HALF }, () => { // x runs away from the wall, the two faces look along the street
      const u0 = from, u1 = from + w, c = (u0 + u1) / 2, X = w / 2, Y = y + h, rect = (e, hi) => [[-X + e, y + e], [X - e, y + e], [X - e, hi], [-X + e, hi]];
      let out, tube, lo = y + .34, hi = Y - .34; // outlines run counter-clockwise, centred on x = 0
      if (top === 'step') { out = [[-X, y], [X, y], [X, Y - .95], [X * .6, Y - .95], [X * .6, Y - .45], [X * .3, Y - .45], [X * .3, Y], [-X * .3, Y], [-X * .3, Y - .45], [-X * .6, Y - .45], [-X * .6, Y - .95], [-X, Y - .95]]; tube = rect(.22, Y - 1.15); hi = Y - 1.3; }
      else if (top === 'arc') { out = [[-X, y], [X, y], ...Array.from({ length: 9 }, (_, i) => [Math.cos(PI * i / 8) * X, Y - X + Math.sin(PI * i / 8) * X])]; tube = shift(out, .22); hi = Y - X * .8; }
      else if (top === 'arrow') { out = [[0, y], [X + .5, y + 1.15], [X, y + 1.15], [X, Y], [-X, Y], [-X, y + 1.15], [-X - .5, y + 1.15]]; tube = shift(out, .22); lo = y + 1.2; }
      else { out = rect(0, Y); tube = rect(.22, Y - .22); }
      b.at({ x: c }, () => {
        b.paint(trim, { gloss: .12 }); b.extrude(out, .42); b.paint(face); b.extrude(shift(out, .1), .54);
        if (top === 'fan') b.at({ y: Y - .02 }, () => fan(b, X * 1.15, trim, face, neon));
        const n = text.length, step = (hi - lo) / n, H = Math.min(step * .82, 1.5), W = Math.min(w - .64, H * .95);
        for (const a of [0, PI]) b.at({ ry: a }, () => {
          b.paint(ink, { glow: .7 }); [...text].forEach((ch, i) => glyph(b, ch, -W / 2, hi - (i + .5) * step - H / 2, W, H, .2, .25, .39));
          b.paint(neon, { glow: 1.45 }); stroke(b, tube, .08, .25, .35, true);
        });
      });
      const m = Math.floor((hi - lo) / .54); for (let i = 0; i <= m; i++) bulb(b, { x: u1, y: hi - i * (hi - lo) / m, ry: HALF }, i);
      b.paint(PAL.soot, { gloss: .1 }); for (const k of [.24, .82]) { const q = y + h * k; b.box({ w: u0 + .74, h: .2, d: .2, x: (u0 - .46) / 2, y: q, ch: .03 }); // beams run .6 into the wall, past any window recess
        b.box({ w: .16, h: .7, d: .7, x: .08, y: q - .25, ch: .04 }); }
      b.tube([[.05, y + h * .82 + 1.5, 0], [u0 + .1, y + h * .82 + .3, 0]], .05, 5);
    }));
  }

  const R = PAL.red, C = PAL.cream, B = PAL.bottle, Y = PAL.cab, N = PAL.navy, O = PAL.oxblood, W = PAL.white, G = PAL.copper;
  // Along the avenue fronts, in the free strips beside the big screens.
  blade(spot('astor', 1, 1.8), 'HOTEL', 8, 11.5, { face: R, trim: C, top: 'step' });
  blade(spot('marriott', 1, 1.4), 'THEATER', 8.2, 13.2, { face: N, trim: Y, ink: C, neon: R, top: 'arc' });
  blade(spot('paramount', 1, 21.6), 'JAZZ', 7.4, 7.2, { face: O, trim: Y, ink: Y, neon: C, top: 'arc' });
  blade(spot('ts3', 1, 24), 'SHOES', 8, 9.5, { face: B, trim: C, ink: C, neon: Y, top: 'fan' });
  blade(spot('w46a', 1, .9), 'LIQUOR', 6.8, 10.5, { face: Y, trim: O, ink: O, neon: R, top: 'step' });
  blade(spot('b1500', 3, 33), 'PARKING', 7.6, 12.4, { face: Y, trim: N, ink: N, neon: W, top: 'arrow' });
  blade(spot('bowtie', 3, 31.5), 'DINER', 8.8, 9.6, { face: R, trim: N, ink: W, neon: Y, top: 'arc', from: .85 }); // stands on the pier between the signs
  blade(spot('b1540', 3, 29.5), 'PIZZA', 7.8, 9.4, { face: C, trim: R, ink: R, neon: R, top: 'arrow' });
  blade(spot('e47', 3, 31), 'SHOES', 8, 9.6, { face: N, trim: C, ink: Y, neon: R, top: 'step', from: 1.05 });
  // Down the cross streets.
  blade(side('paramount', 2, -18.6), 'PIZZA', 7.4, 8.6, { face: Y, trim: R, ink: R, neon: W, top: 'arrow' });
  blade(side('astor', 0, -36), 'PARKING', 8, 12, { face: B, trim: Y, ink: C, neon: Y, top: 'arrow' });
  blade(side('bowtie', 0, 51.45), 'HOTEL', 9.2, 11, { face: O, trim: C, ink: C, neon: R, top: 'step', from: .85 });
  blade(side('astor', 2, -19.2), 'LIQUOR', 7.8, 10, { face: B, trim: C, ink: Y, neon: R, top: 'fan' });
  blade(side('marriott', 0, -41), 'HOTEL', 8.4, 12.6, { face: C, trim: O, ink: O, neon: R, top: 'step' });
  blade(side('bowtie', 2, 26.5), 'JAZZ', 9.2, 8, { face: N, trim: G, ink: Y, neon: R, top: 'fan', from: .85 });
  blade(side('b1540', 0, 36), 'DINER', 8, 9.6, { face: R, trim: W, ink: W, neon: Y, top: 'step' });
  blade(side('marriott', 2, -48), 'PARKING', 8, 12, { face: R, trim: Y, ink: W, neon: Y, top: 'arrow' });
  blade(side('b1540', 2, 34), 'SHOES', 8, 9, { face: Y, trim: B, ink: B, neon: W, top: 'arc' });
  blade(side('w46c', 2, -55.5), 'PAWN', 7.2, 6.6, { face: N, trim: Y, ink: Y, neon: R, top: 'arc' });
  blade(side('palace', 2, 40.5), 'THEATER', 7.9, 12.6, { face: O, trim: Y, ink: C, neon: Y, top: 'step', w: 1.8 });
  blade(side('ms1585', 0, -75), 'HOTEL', 8, 10.5, { face: B, trim: C, ink: C, neon: R, top: 'arc' });
  blade(side('e47', 0, 33.3), 'DINER', 8.4, 9, { face: C, trim: R, ink: N, neon: R, top: 'step' });
  blade(side('paramount', 0, -36), 'SHOES', 7.4, 8.8, { face: O, trim: C, ink: C, neon: Y, top: 'arc' });
  blade(side('b1500', 0, 70), 'PIZZA', 7.8, 8.8, { face: R, trim: C, ink: Y, neon: W, top: 'fan' });

  // -------------------------------------------------------------- theatre marquees

  const inside = (q, x, z) => q.every((a, i) => { const c = q[(i + 1) % q.length]; return (c[0] - a[0]) * (z - a[1]) - (c[1] - a[1]) * (x - a[0]) <= 0; }); // plans run clockwise in x,z
  function marquee(s, { w, y, d = 2.85, h = 2, wedge = false, hex, trim, neon = PAL.red, front, ends, title = null, crest = false }) {
    on(s, (b) => {
      const X = w / 2, P = wedge ? [[-X, 0], [-X, .9], [0, d], [X, .9], [X, 0]] : [[-X, 0], [-X + d * .42, d], [X - d * .42, d], [X, 0]], grow = (g) => shift(P, g).map(([x, z]) => [x, Math.max(0, z)]), top = y + h;
      b.paint(hex); b.prism(P, y + .1, top);
      b.paint(trim, { gloss: .15 }); b.prism(grow(.14), y, y + .32, { bottom: true }); b.prism(grow(.14), top - .32, top, { bottom: true });
      b.paint(hex, { k: .85 }); b.prism(grow(.3), top, top + .18, { bottom: true });
      // Underside: a bright ceiling set with lamps
      b.paint(PAL.cream, { glow: .5 }); b.prism(grow(-.22), y - .04, y, { walls: false, top: false, bottom: true });
      b.paint(PAL.lamp, { glow: 1.35 }); const room = grow(-.42), nx = Math.floor((w - 1) / .68);
      for (let i = 0; i <= nx; i++) for (let j = 0; j < 5; j++) { const x = (i - nx / 2) * .68, z = .5 + j * .56; if (inside(room, x, z)) b.at({ x, y: y - .04, z, rx: HALF }, () => gem(b, .11, .1)); }
      // Letter boards, then the running lamps on both lips
      const bh = h - .84;
      for (let i = 0; i < P.length - 1; i++) b.wall(P[i], P[i + 1], (L) => {
        if (L < 1.4) return; const lines = !wedge && i !== 1 ? ends : front, bw = L - .56;
        b.paint(PAL.ink); b.box({ w: bw + .16, h: bh + .12, d: .1, x: L / 2, y: y + .36, z: .03 }); b.paint(PAL.white, { glow: .35 }); b.box({ w: bw, h: bh, d: .1, x: L / 2, y: y + .42, z: .07 });
        print(b, { x: L / 2, y: y + .42 + bh / 2, z: .15 }, bw - .04, bh - .04, D.art('board:' + lines.join('/') + Math.round(bw * 4), Math.round(bw * 148), Math.round(bh * 148), (g, pw, ph) => boardArt(g, pw, ph, lines)), { glow: .42 });
      });
      const lip = grow(.14); let k = 0;
      for (let i = 0; i < lip.length - 1; i++) b.wall(lip[i], lip[i + 1], (L) => { const n = Math.max(1, Math.round(L / .47)); for (let j = 0; j < n; j++, k++) { const x = L * (j + .5) / n; bulb(b, { x, y: y + .16 }, k, .1); bulb(b, { x, y: top - .16 }, k, .1); } });
      b.paint(PAL.soot); for (const e of [-1, 1]) b.tube([[e * X * .62, top + .1, d * .5], [e * X * .62, top + 2.1, .05]], .055, 5);
      if (title) {
        const H = 1.05, tw = wordWidth(title, H) + .5; b.paint(PAL.soot); b.box({ w: tw, h: .14, d: .3, y: top + .18, z: d - .42, ch: .03 });
        b.at({ y: top + .32, z: d - .42 }, () => { b.paint(trim); word(b, title, H, .24, -.12, .04); b.paint(neon, { glow: 1.4 }); word(b, title, H, .1, .03, .11); });
        b.paint(PAL.soot); for (const e of [-1, 1]) b.tube([[e * tw * .4, top + .9, d - .56], [e * tw * .4, top + .1, d * .3]], .04, 4);
      }
      if (crest) b.at({ y: top + .16, z: d - .75 }, () => fan(b, 1.7, trim, hex, neon));
    });
  }
  marquee(side('paramount', 2, -31.5), { w: 13, y: 3.75, hex: O, trim: Y, front: ['NOW PLAYING', 'BAKKER ZWART'], ends: ['TONIGHT', '8 PM'], title: 'THEATER', neon: R });
  marquee(side('astor', 2, -31), { w: 13, y: 3.75, d: 2.1, hex: N, /* shallow: street trees stand at z 5.44 */ trim: C, front: ['TONIGHT 8 PM', 'MATINEE WED & SAT'], ends: ['TONIGHT', '8 PM'], title: 'ON BROADWAY', neon: Y });
  marquee(side('w46a', 0, -50), { w: 12, y: 4.55, h: 1.9, wedge: true, hex: B, trim: C, front: ['A NEW MUSICAL', 'NOW PLAYING'], crest: true, neon: R });
  marquee(side('palace', 2, 40.5), { w: 12, y: 4.9, h: 1.9, wedge: true, hex: R, trim: Y, front: ['TONIGHT 8 PM', 'MATINEE WED & SAT'] });
  // The Palace's own marquee on the square is built in east.js with a blank board (front at z 2.9): this letters it.
  on(spot('palace', 3, 22.25), (b) => print(b, { y: 4.41, z: 2.95 }, 15.6, .94, D.art('board:palace', 1950, 118, (g, w, h) => boardArt(g, w, h, ['NOW PLAYING  \u2022  ALLOWED DAT DAT MAG  \u2022  TONIGHT 8 PM'])), { glow: .42 }));

  // -------------------------------------------------------------- shop signs, awnings, neon

  /** Painted fascia box y to y+1.2, with optional awning below, lamps above, neon at the window, and a trade sign at offset dx. */
  function shop(s, key, y, { awn = null, lamps = 0, neon = null, sign = null, crest = false } = {}) {
    const S = SHOPS[key], w = S[1], seed = Object.keys(SHOPS).indexOf(key);
    on(s, (b) => {
      b.paint(mix(S[2], PAL.soot, .45)); b.box({ w: w + .34, h: 1.4, d: .62, y: y - .1, z: .49, ch: .09 });
      print(b, { y: y + .6, z: .83 }, w, 1.2, D.art('shop:' + key, Math.round(w * 130), 156, (g, pw, ph) => fasciaArt(g, pw, ph, S, seed)), { glow: .14 });
      if (crest) b.at({ y: y + 1.28, z: .5 }, () => fan(b, .95, S[3], S[2], PAL.lamp));
      for (let i = 0; i < lamps; i++) gooseneck(b, w * ((i + .5) / lamps - .5), y + 1.3, .75);
      if (awn) barrel(b, soft, -w / 2 + .1, w / 2 - .1, y - .12, Math.max(3.42, y - 1.45), awn[0], awn[1]);
      if (neon) neonSign(b, neon[1], 2.2, neon[0], neon[2] || R, y - .05);
      if (sign) trade(b, soft, sign[1], y + 1.2, sign[0]);
    });
  }
  /** Bent-tube lettering on a dark panel in front of the glass, hung on two rods from the fascia box at height `top`. Lines are stacked from the top. */
  function neonSign(b, x, y, lines, hex, top) {
    const H = .4, gap = .16, w = Math.max(...lines.map((l) => wordWidth(l, H))) + .44, h = lines.length * (H + gap) + .26;
    b.at({ x, y, z: .3 }, () => {
      b.paint(PAL.ink); b.box({ w, h, d: .08, z: -.04, ch: .02 }); for (const s of [-1, 1]) b.box({ w: .035, h: top - y - h + .02, d: .035, x: s * (w / 2 - .2), y: h - .02, z: -.04 });
      lines.forEach((l, i) => b.at({ y: h - .21 - H - i * (H + gap) }, () => { b.paint(i % 2 ? PAL.lamp : hex, { glow: 1.6 }); word(b, l, H, .075, 0, .06); }));
      b.paint(i2(hex), { glow: 1.35 }); stroke(b, [[-w / 2 + .09, .09], [w / 2 - .09, .09], [w / 2 - .09, h - .09], [-w / 2 + .09, h - .09]], .05, 0, .05, true);
    });
  }
  const i2 = (hex) => (hex === R ? PAL.copper : R);
  /** Big neon arrow sweeping round and down to a door. */
  function arrow(s, y, flip = 1) {
    on(s, (b) => b.at({ y, z: .55, sx: flip }, () => {
      const path = [[-1.5, 1.6], [-.9, 2.15], [.1, 2.2], [.75, 1.75], [.9, 1], [.9, .7]], head = [[.2, .75], [1.6, .75], [.9, -.25]];
      b.paint(PAL.navy); stroke(b, path, .62, -.12, .06); b.extrude(shift(head.slice().reverse(), -.18), .18, -.03);
      b.paint(Y, { glow: 1.5 }); stroke(b, path, .12, .05, .14); b.paint(R, { glow: 1.6 }); stroke(b, shift(head.slice().reverse(), .08), .11, .06, .15, true);
      b.paint(PAL.soot); for (const [x, q] of [[-.9, 2.1], [.8, 1.4]]) b.box({ w: .14, h: .14, d: .5, x, y: q, z: -.32 });
    }));
  }

  // West fronts. Shop heads differ per building, so y does too.
  shop(spot('ts3', 1, 12), 'camera', 5.45, { awn: [B, C], lamps: 3 });
  shop(spot('ts3', 1, 43), 'souvenirs', 5.45, { awn: [R, W], lamps: 3 });
  shop(spot('paramount', 1, 11.5), 'tickets', 5, { lamps: 2, sign: ['clock', 5.75] });
  shop(spot('paramount', 1, 50.5), 'coffee', 5, { neon: [['HOT', 'COFFEE'], -2.2, R], sign: ['cup', -5.8] });
  shop(spot('astor', 1, 12.5), 'souvenirs', 5.45, { awn: [N, C], lamps: 3 });
  shop(spot('astor', 1, 46), 'diner', 5.45, { awn: [O, C], neon: [['OPEN'], -4.2, Y] }); // every neon hangs before a window pane, clear of doors and piers
  shop(spot('marriott', 1, 15), 'news', 5.4, { awn: [Y, W] });
  shop(spot('marriott', 1, 50), 'tickets', 5.4, { awn: [B, C] });
  shop(spot('w46a', 1, 10.4), 'pizza', 4.5, { neon: [['OPEN'], 2.5, R] });
  shop(spot('w46b', 1, 10.6), 'bagels', 4.95, { lamps: 2, awn: [N, W], sign: ['cup', -5.4] });
  shop(spot('w46c', 1, 10.6), 'deli', 4.3, { lamps: 2, crest: true, neon: [['OPEN'], -2.5, R] });
  shop(spot('ms1585', 1, 13), 'flowers', 5.4, { awn: [G, C], lamps: 2 });
  // East fronts.
  shop(spot('b1500', 3, 12.5), 'camera', 4.95, { lamps: 3 });
  shop(spot('b1500', 3, 53), 'coffee', 4.95, { awn: [O, C], sign: ['cup', -5.7] });
  shop(spot('bowtie', 3, 12), 'souvenirs', 5.5, { awn: [B, W] });
  shop(spot('bowtie', 3, 48), 'diner', 5.5, { awn: [N, C], neon: [['OPEN'], 1.1, R], lamps: 3 });
  shop(spot('b1540', 3, 12), 'pizza', 5.05, { lamps: 3, awn: [B, W], sign: ['pizza', 7.4] });
  shop(spot('b1540', 3, 48), 'tickets', 5.05, { awn: [Y, O] });
  shop(spot('palace', 3, 7), 'bagels', 4.6, { awn: [N, C] });
  shop(spot('e47', 3, 9), 'repair', 5, { lamps: 3, sign: ['shoe', 5.55] }); // above the building's own awnings (top y 4.97); the shoe hangs between two of them
  shop(spot('e47', 3, 52), 'news', 5, { lamps: 2 });
  on(spot('miller', 3, 9.5), (b) => trade(b, soft, 0, 4.7, 'shoe', 1.5));
  // Cross streets.
  shop(side('paramount', 2, -51.5), 'bagels', 5, { awn: [R, W], lamps: 2 });
  shop(side('astor', 0, -24), 'flowers', 5.45, { awn: [B, W], lamps: 2 });
  shop(side('astor', 0, -51), 'barber', 5.45, { awn: [N, C], lamps: 2 }); on(side('astor', 0, -46.875), (b) => barberPole(b, 0, 3)); // pole on a pier
  shop(side('bowtie', 0, 39), 'repair', 5.2, { awn: [O, C], lamps: 3, sign: ['shoe', 6.4] });
  shop(side('b1500', 2, 56.25), 'camera', 4.95, { lamps: 3 }); shop(side('b1500', 2, 85), 'news', 4.95, { awn: [B, W] });
  shop(side('astor', 2, -56), 'diner', 5.45, { awn: [R, W], neon: [['HOT', 'COFFEE'], .4, R], sign: ['cup', 6.6] });
  shop(side('marriott', 0, -21), 'tickets', 5.4, { awn: [O, Y], lamps: 2 }); shop(side('marriott', 0, -53), 'souvenirs', 5.4, { awn: [B, C], lamps: 3 });
  shop(side('bowtie', 2, 35), 'coffee', 5.2, { lamps: 3, neon: [['OPEN'], -.9, Y], sign: ['cup', 5.8] }); shop(side('bowtie', 2, 58), 'deli', 5.2, { crest: true });
  shop(side('b1540', 0, 24.5), 'coffee', 5.05, { awn: [R, C], lamps: 3 }); arrow(side('b1540', 0, 34.45), 3.6); // its tip hangs over the recessed door
  shop(side('marriott', 2, -39), 'pizza', 5.4, { awn: [B, W], lamps: 3, sign: ['pizza', -7.2] });
  shop(side('b1540', 2, 23), 'souvenirs', 5.05, { awn: [N, Y], lamps: 3 });
  shop(side('w46a', 0, -39.05), 'coffee', 4.5, {}); shop(side('w46c', 2, -55.5), 'pawn', 4.3, { sign: ['balls', -3.9], neon: [['OPEN'], -2.2, Y] });
  shop(side('palace', 2, 21), 'flowers', 4.8, { sign: ['clock', 5.3] }); // the clock on the corner pier, past the last awning
  shop(side('ms1585', 0, -62.5), 'deli', 5.4, { awn: [O, C], lamps: 2, neon: [['OPEN'], 0, R] });
  shop(side('e47', 0, 22), 'barber', 5, { lamps: 2 }); on(side('e47', 0, 15.62), (b) => barberPole(b, 0, 2.95)); // pole on the corner pier, clear of the awnings
  shop(side('paramount', 0, -24), 'repair', 5, { awn: [B, C], lamps: 3 }); shop(side('ts3', 2, -24), 'coffee', 5.45, { awn: [R, W], lamps: 3 });
  shop(side('b1500', 0, 60), 'pizza', 4.95, { awn: [B, W], lamps: 3, sign: ['pizza', -7.2] });

  // -------------------------------------------------------------- flags

  for (const [s, y, dir] of [
    [side('marriott', 0, -37), 9, 1], [side('marriott', 0, -25), 9, -1], [side('palace', 2, 53.25), 9, -1], [side('palace', 2, 27.75), 9, 1],
    [side('paramount', 2, -41), 8.6, 1], [side('b1500', 2, 66), 8.8, 1], [side('b1500', 2, 75), 8.8, 1], [side('ms1585', 0, -84), 9, 1],
    [spot('b1540', 3, 58.6), 8.9, 1], [spot('e47', 3, 59), 8.8, 1],
  ]) on(s, (b) => flag(b, soft, 0, y, dir));

  // -------------------------------------------------------------- window air conditioners
  // Each wall's window grid as its facade() draws it: sill height, floor height, bay width, shift into one sash, then [bay, floor].

  for (const [name, w, y0, fh, bw, off, cells] of [
    ['w46a', 0, 8.1, 5.4, 5.219, .7, [[0, 1], [1, 2], [3, 0], [4, 1], [5, 2], [6, 1], [7, 2]]],
    ['w46c', 2, 8, 5.833, 5.25, .7, [[0, 2], [1, 1], [3, 1], [4, 0], [4, 2]]],
    ['paramount', 0, 8.6, 6.55, 5.875, .9, [[1, 0], [3, 0], [6, 0], [7, 0]]],
    ['e47', 0, 9, 5.182, 4.583, .5, [[1, 1], [4, 1], [5, 0], [7, 2], [8, 0], [10, 1]]],
  ]) for (const [i, f] of cells) on(spot(name, w, (i + .5) * bw + off), (b) => cooler(b, 0, y0 + f * fh, (i + f) % 3 ? PAL.bone : PAL.copper));

  // -------------------------------------------------------------- painted walls and pasted posters

  // The tall mid-block building shows both bare flanks over its low neighbours: pale walls, so the old paint is dark.
  const pale = PAL.cream;
  on(side('w46b', 0, -51), (b) => print(b, { y: 38.2, z: .14 }, 14, 10.5, D.art('ghost:storage', 640, 480, (g, w, h) => ghostArt(g, w, h, [['FIREPROOF', 1], ['STORAGE', 1.7], ['DAY AND NIGHT', .7]], PAL.oxblood, PAL.white, pale, 901))));
  on(side('w46b', 2, -53), (b) => print(b, { y: 38.4, z: .14 }, 12, 11.2, D.art('ghost:shoes', 520, 485, (g, w, h) => ghostArt(g, w, h, [['SHOES', 1.8], ['REPAIRED', 1], ['WHILE YOU WAIT', .8]], PAL.navy, PAL.white, pale, 902))));

  // Painted bills and drawn ones by turns. The painted ones keep their own 720 x 1024 pixels: you can stand right in front of them.
  const drawn = POSTERS.map((draw, i) => D.art('bill:' + i, 336, 480, (g, w, h) => { draw(g, w, h); streak(g, w, h, 951 + i, .16); }));
  const painted = ['bakker-bill', 'allowed-bill', 'stroop-bill', 'steko-bill', 'laxi-bill'].map((name, i) => { const img = take(name); return img && D.art('bill:' + name, 720, 1024, (g, w, h) => { g.drawImage(img, 0, 0, w, h); streak(g, w, h, 961 + i, .09); }); });
  // In this order every hoarding below gets the Laxi bill once.
  const sheets = [painted[0], drawn[0], painted[1], painted[4], painted[3], drawn[1], painted[2]].filter(Boolean); if (sheets.length < 4) sheets.push(drawn[2]);
  function hoarding(s, w, first, hex) {
    on(s, (b) => {
      b.paint(hex); const n = Math.round(w / 1.24), pw = w / n; for (let i = 0; i < n; i++) b.box({ w: pw - .03, h: 2.5, d: .14, x: -w / 2 + (i + .5) * pw, y: CURB, z: .31, ch: .025 });
      b.paint(hex, { k: .8 }); b.box({ w: w + .2, h: .16, d: .34, y: CURB + 2.5, z: .3, ch: .04 }); b.box({ w: w + .06, h: .3, d: .2, y: CURB, z: .32, ch: .03 });
      const r = rng(first + 77); for (let i = 0; i < n; i++) print(b, { x: -w / 2 + (i + .5) * pw, y: 1.55 + (r() - .5) * .1, z: .4 + (i % 2) * .008, rz: (r() - .5) * .05 }, 1.12, 1.6, sheets[(i + first) % sheets.length], { glow: .1 });
    });
    ctx.collide.box(s.x + Math.sin(s.ry) * .2, s.z + Math.cos(s.ry) * .2, w, .44, s.ry);
  }
  hoarding(side('astor', 2, -43.8), 6.2, 0, PAL.denim); hoarding(side('bowtie', 2, 80), 6.2, 3, PAL.bottle); hoarding(side('palace', 2, 62.6), 5, 1, PAL.rust);

  // --------------------------------------------------------------

  for (const [k, b] of groups) ctx.add('storefronts-' + k, b, { cast: !ctx.low });
  softs.done({ cast: !ctx.low });
  const lamps = lit.map((b, i) => ctx.add('running-lamps-' + i, b));
  ctx.tick((t) => { const off = Math.floor(t * 2.5) % 3; lamps.forEach((m, i) => { if (m) m.visible = i !== off; }); }); // two in three burn; the dark one walks along
}
