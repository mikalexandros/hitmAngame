// PLANTERS. Ten plantings in five kinds of pot, grown leaf by leaf. props.js decides where they stand.
// Origin at pot centre on the ground; nothing solid beyond .56 m, leaves may hang a little further.
import * as THREE from 'three';
import { Builder, mix, ring, rng } from '../kit.js';
import { groundY } from '../layout.js';
import { PAL } from '../style.js';
import { plantMat, startWind } from './wind.js';

const TAU = Math.PI * 2, GA = 2.399963; // golden angle spreads things evenly without a visible pattern
const wild = mix(PAL.bottle, PAL.ochre, .22);
// Each ramp runs from deep inside the plant to the lit tips.
const RAMP = {
  box: [mix(wild, PAL.ink, .45), mix(wild, PAL.copper, .22), mix(wild, PAL.ochre, .22)],
  lush: [mix(wild, PAL.ink, .35), mix(wild, PAL.copper, .34), mix(PAL.copper, PAL.ochre, .34)],
  blue: [mix(PAL.bottle, PAL.ink, .35), mix(PAL.copper, PAL.slate, .35), mix(PAL.copper, PAL.bone, .28)],
  straw: [mix(wild, PAL.umber, .4), mix(PAL.sand, wild, .35), mix(PAL.sand, PAL.cream, .35)],
  fern: [mix(wild, PAL.ink, .30), mix(wild, PAL.ochre, .16), mix(wild, PAL.ochre, .42)],
  wine: [mix(PAL.oxblood, PAL.ink, .45), mix(PAL.oxblood, PAL.umber, .15), mix(PAL.oxblood, PAL.red, .35)],
};

/** Six evenly spaced shades of a ramp as linear colours. */
function shades(b, ramp) { return Array.from({ length: 6 }, (_, i) => { const t = i / 5; b.paint(t < .5 ? mix(ramp[0], ramp[1], t * 2) : mix(ramp[1], ramp[2], t * 2 - 1)); return b.c; }); }

const FORM = { // width along a leaf, 0 = stem, 1 = tip
  grass: (t) => (1 - t) ** .75 * (.55 + .45 * Math.min(1, t * 5)),
  oval: (t) => Math.sin(Math.PI * Math.min(1, .06 + t * .94) ** .82) ** .8,
  heart: (t) => Math.sin(Math.PI * Math.min(1, .16 + t * .84) ** .62) ** .7,
  sword: (t) => (t < .35 ? .62 + t * 1.08 : 1 - ((t - .35) / .65) ** 2.2),
};
/**
 * One leaf: a strip that bends under its own weight, folded along the midrib. Both faces are drawn with the same
 * soft normal, so a plant shades as one mass and never as splinters. a = compass, up = lift at the stem, bend = how far it bows.
 */
function leaf(b, C, { x = 0, y = 0, z = 0, a, up, len, w, bend = .6, fold = .3, form = 'oval', n = 3, tone = 0, rise = .55, thin = false }) {
  const sa = Math.sin(a), ca = Math.cos(a), sx = ca, sz = -sa; let th = up, prev = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = Math.cos(th), s = Math.sin(th), h = w * .5 * Math.max(.02, FORM[form](t));
    const nx = -s * sa * .75 + sa * .35, ny = c * .75 + .35, nz = -s * ca * .75 + ca * .35, k = C[Math.max(0, Math.min(5, Math.round((tone + rise * t) * 5)))], f = fold * .8;
    const L = b.vert(x - sx * h, y, z - sz * h, nx + sx * f, ny, nz + sz * f, k), R = b.vert(x + sx * h, y, z + sz * h, nx - sx * f, ny, nz - sz * f, k);
    const M = thin ? 0 : b.vert(x + s * sa * fold * h, y - c * fold * h, z + s * ca * fold * h, nx, ny, nz, C[Math.max(0, Math.min(5, Math.round((tone + rise * t) * 5) - 1))]);
    if (prev) {
      const both = (p, q, r) => { b.tri(p, q, r); b.tri(p, r, q); };
      if (thin) { both(prev[0], prev[1], R); both(prev[0], R, L); } else { both(prev[0], prev[2], M); both(prev[0], M, L); both(prev[2], prev[1], R); both(prev[2], R, M); }
    }
    prev = [L, R, M]; const d = len / n; x += c * sa * d; y += s * d; z += c * ca * d; th -= bend / n * (1 + t);
  }
}

// ---------------------------------------------------------------- pots. Each returns [soil height, soil radius].
const seg = (q) => (q < 1 ? 14 : 30);
function soil(b, y, r, q) { b.paint(mix(PAL.umber, PAL.ink, .45)); b.lathe([[r, y - .02], [r * .6, y + .012], [.001, y + .02]], q < 1 ? 8 : 18); }
const POT = {
  bowl(b, q) { // cast stone bowl on a small foot
    b.paint(mix(PAL.limestone, PAL.granite, .30)); b.lathe([[.30, 0], [.315, .012], [.315, .05], [.27, .065], [.30, .10], [.40, .18], [.485, .30], [.52, .42], [.525, .455], [.548, .465], [.556, .48], [.556, .525], [.545, .54], [.50, .54], [.488, .53], [.48, .44]], seg(q));
    soil(b, .485, .487, q); return [.49, .42];
  },
  drum(b, q) { // tall straight drum, sandblasted, with one shadow line
    b.paint(mix(PAL.concrete, PAL.slate, .35)); b.lathe([[.41, 0], [.42, .012], [.42, .10], [.40, .106], [.40, .122], [.42, .128], [.435, .60], [.428, .614], [.395, .614], [.386, .60], [.382, .52]], seg(q));
    soil(b, .56, .388, q); return [.565, .33];
  },
  steel(b, q) { // weathering-steel tub with a folded rim
    b.paint(mix(PAL.rust, PAL.umber, .42), { gloss: .05 }); b.lathe([[.46, 0], [.465, .01], [.485, .42], [.515, .43], [.52, .44], [.52, .462], [.514, .47], [.478, .47], [.472, .46], [.468, .38]], seg(q));
    b.paint(mix(PAL.rust, PAL.umber, .62)); b.lathe([[.4665, .05], [.474, .055], [.4755, .085], [.469, .09]], seg(q)); soil(b, .425, .472, q); return [.43, .41];
  },
  square(b, q) { // dark square planter, thick rim, recessed plinth
    const c = mix(PAL.soot, PAL.slate, .30), W = .86; b.paint(PAL.ink); b.box({ w: W - .10, h: .05, d: W - .10 }); b.paint(c, { gloss: .10 }); b.box({ w: W, h: .52, d: W, y: .045, ch: .018 });
    b.paint(c, { gloss: .10, k: 1.12 }); for (const s of [-1, 1]) { b.box({ w: W + .05, h: .075, d: .075, y: .555, z: s * (W / 2 - .0125), ch: .012 }); b.box({ w: .075, h: .075, d: W - .10, y: .555, x: s * (W / 2 - .0125), ch: .012 }); }
    b.paint(mix(PAL.umber, PAL.ink, .45)); b.quad([-.385, .59, -.385], [.385, .59, -.385], [.385, .59, .385], [-.385, .59, .385], [0, 1, 0]); return [.592, .36];
  },
  slats(b, q) { // cedar slats round a square box
    const W = .84; b.paint(PAL.ink); b.box({ w: W - .05, h: .50, d: W - .05, y: .04 });
    for (let i = 0; i < 5; i++) { b.paint(mix(PAL.sand, PAL.umber, .30 + (i * 7 % 5) * .05)); const y = .06 + i * .102; for (const s of [-1, 1]) { b.box({ w: W, h: .088, d: .026, y, z: s * (W / 2 - .013), ch: .006 }); b.box({ w: .026, h: .088, d: W - .056, y, x: s * (W / 2 - .013), ch: .006 }); } }
    b.paint(mix(PAL.sand, PAL.umber, .22)); for (const s of [-1, 1]) { b.box({ w: W + .05, h: .028, d: .10, y: .572, z: s * (W / 2 - .025), ch: .007 }); b.box({ w: .10, h: .028, d: W - .152, y: .572, x: s * (W / 2 - .025), ch: .007 }); }
    b.paint(mix(PAL.umber, PAL.ink, .45)); b.quad([-.345, .565, -.345], [.345, .565, -.345], [.345, .565, .345], [-.345, .565, .345], [0, 1, 0]); return [.566, .32];
  },
};

// ---------------------------------------------------------------- plants. q = 1 near, about .3 far: fewer, wider leaves.
const many = (n, q) => Math.max(5, Math.round(n * q)), wide = (q) => (q < 1 ? 1.75 : 1);
/** Small leaves over a smooth dark body: clipped balls, cones, tree crowns. shape(v) = [radius, height] for v 0..1 from bottom to top. */
function clipped(b, r, q, C, shape, cx, cy, cz, count, size, core) {
  b.paint(core); const R = []; for (let i = 0; i <= 8; i++) { const [rr, h] = shape(i / 8); R.push(ring({ x: cx, y: cy + h, z: cz, rx: Math.max(.004, rr * .93), n: q < 1 ? 9 : 16 })); } b.loft(R);
  for (let i = 0, n = many(count, q); i < n; i++) {
    const v = (i + .5) / n, [rr, h] = shape(v), [r2, h2] = shape(Math.min(1, v + .02)), [r1, h1] = shape(Math.max(0, v - .02)), a = i * GA + r() * .5;
    leaf(b, C, { x: cx + Math.sin(a) * rr * .93, y: cy + h, z: cz + Math.cos(a) * rr * .93, a: a + (r() - .5) * 1.3, up: Math.atan2(r1 - r2, h2 - h1) * .9 + .25 + (r() - .5) * .8, len: size * (.8 + r() * .5), w: size * .62 * wide(q), bend: .5, fold: .25, n: 2, tone: .12 + v * .34 + r() * .16, rise: .3, thin: true });
  }
}
/** Flower heads: a small dome with a ring of petals. */
function bloom(b, r, q, x, y, z, a, tilt, s, hex, eye) {
  b.push({ x, y, z, ry: a, rx: tilt }); const n = q < 1 ? 6 : 9, C = [b.paint(hex, { k: .74 }).c, b.paint(hex, { k: .88 }).c, b.paint(hex).c, b.paint(mix(hex, PAL.white, .14)).c]; const P = [C[0], C[1], C[2], C[2], C[3], C[3]];
  for (let i = 0; i < n; i++) leaf(b, P, { a: i / n * TAU, y: .002, up: .34, len: s, w: s * .72, bend: .45, fold: .12, n: 2, tone: .1, rise: .8, thin: true });
  if (q >= 1) for (let i = 0; i < 6; i++) leaf(b, P, { a: i / 6 * TAU + .3, y: .006, up: .95, len: s * .6, w: s * .5, bend: .3, fold: .1, n: 2, tone: .3, rise: .7, thin: true });
  b.paint(eye); b.ball({ r: s * .2, y: s * .16, sy: .7, seg: 6, rows: 4 }); b.pop();
}
const tuft = (b, r, q, C, y, R, n, o) => { for (let i = 0, m = many(n, q); i < m; i++) { const v = Math.sqrt((i + .5) / m), a = i * GA; leaf(b, C, { x: Math.sin(a) * R * v * .55, y, z: Math.cos(a) * R * v * .55, a: a + (r() - .5) * .6, up: o.up - v * o.fan + (r() - .5) * .16, len: o.len * (.78 + r() * .36), w: o.w * wide(q), bend: o.bend * (.7 + v * .6), form: o.form, n: q < 1 ? 3 : o.n || 5, fold: o.fold ?? .2, tone: o.tone ?? .08, rise: o.rise ?? .75, thin: o.thin }); } };
/** Trailing stems that spill over the rim and hang. */
function trail(b, r, q, C, y, R, n) {
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + r() * .5, l = .20 + r() * .24, out = R + .10, P = [[Math.sin(a) * R * .7, y, Math.cos(a) * R * .7], [Math.sin(a) * out, y + .09, Math.cos(a) * out], [Math.sin(a + .06) * (out + .07), y - .02, Math.cos(a + .06) * (out + .07)], [Math.sin(a + .14) * (out + .075), y - l, Math.cos(a + .14) * (out + .075)]];
    b.paint(RAMP.lush[0]); if (q >= 1) b.tube(P, .005, 3, { capStart: false });
    for (let k = 0, m = q < 1 ? 4 : 11; k < m; k++) { const t = .15 + k / m * .85, f = t * 3, j = Math.min(2, Math.floor(f)), u = f - j, p = P[j].map((v, d) => v + (P[j + 1][d] - v) * u); leaf(b, C, { x: p[0], y: p[1], z: p[2], a: a + (k % 2 ? 1 : -1) * .8, up: .15, len: .065 + r() * .025, w: .055 * wide(q), bend: .9, form: 'heart', n: 2, tone: .2 + r() * .3, rise: .4, thin: true }); }
  }
}
const sphere = (R, sy = 1) => (v) => { const a = -Math.PI / 2 + Math.PI * v; return [Math.cos(a) * R * (1 + .025 * Math.sin(v * 9)), Math.sin(a) * R * sy]; };

const KINDS = [
  // Clipped box ball.
  (b, r, q) => { const [y] = POT.bowl(b, q); clipped(b, r, q, shades(b, RAMP.box), sphere(.44, .93), 0, y + .36, 0, 620, .062, RAMP.box[0]); },
  // Fountain grass, bowing over on all sides, with soft plumes.
  (b, r, q) => {
    const [y, R] = POT.drum(b, q), C = shades(b, RAMP.straw); tuft(b, r, q, shades(b, RAMP.fern), y, R, 120, { up: 1.42, fan: .62, len: .78, w: .013, bend: 1.0, form: 'grass', n: 6, thin: true, tone: .15 });
    for (let i = 0, n = q < 1 ? 7 : 15; i < n; i++) { const a = i * GA, l = .70 + r() * .18, o = .10 + r() * .16, P = [[Math.sin(a) * .06, y, Math.cos(a) * .06], [Math.sin(a) * o * .8, y + l * .6, Math.cos(a) * o * .8], [Math.sin(a) * (o + .14), y + l, Math.cos(a) * (o + .14)], [Math.sin(a) * (o + .27), y + l + .06, Math.cos(a) * (o + .27)]]; b.paint(RAMP.straw[1]); b.tube(P.slice(0, 3), .0035, 3); for (let k = 0, m = q < 1 ? 7 : 20; k < m; k++) { const t = k / m, p = P[2].map((v, d) => v + (P[3][d] - v) * t); leaf(b, C, { x: p[0], y: p[1], z: p[2], a: a + (r() - .5) * 2.4, up: .4 + (r() - .5) * 1.6, len: .05 * (1.1 - t * .6), w: .010 * wide(q), bend: .2, form: 'grass', n: 1, tone: .5, rise: .5, thin: true }); } }
  },
  // Red blooms over a full green mound.
  (b, r, q) => { const [y, R] = POT.steel(b, q); mound(b, r, q, y, R, RAMP.lush, 210, [[PAL.red, 13], [mix(PAL.red, PAL.oxblood, .4), 6]], PAL.ochre); },
  // Slender clipped cone with ivy spilling out underneath.
  (b, r, q) => { const [y, R] = POT.square(b, q); clipped(b, r, q, shades(b, RAMP.box), (v) => [(v < .06 ? .22 + v * 1.7 : .322 * (1 - (v - .06) / .94) ** .86) + .004, v * 1.22], 0, y + .03, 0, 640, .060, RAMP.box[0]); trail(b, r, q, shades(b, RAMP.lush), y + .03, R, 9); },
  // Hostas: broad ribbed leaves, blue-green.
  (b, r, q) => { const [y, R] = POT.bowl(b, q); tuft(b, r, q < 1 ? .6 : 1, shades(b, RAMP.blue), y, R, 46, { up: 1.22, fan: .95, len: .50, w: .215, bend: .68, form: 'heart', n: 5, fold: .34, tone: .12, rise: .6 }); },
  // Young olive with a round open crown.
  (b, r, q) => {
    const [y, R] = POT.slats(b, q); b.paint(mix(PAL.umber, PAL.granite, .40)); b.tube([[0, y - .02, 0], [.025, y + .30, .01], [-.012, y + .62, -.012], [.008, y + .95, 0]], (t) => .032 - .010 * t, q < 1 ? 5 : 9);
    const C = shades(b, RAMP.blue); clipped(b, r, q, C, sphere(.31, .92), .008, y + 1.16, 0, 300, .085, mix(RAMP.blue[0], PAL.umber, .2));
    for (let i = 0, n = many(70, q); i < n; i++) { const a = i * GA, v = i / n; leaf(b, C, { x: Math.sin(a) * .29 * Math.sin(v * Math.PI), y: y + 1.16 - Math.cos(v * Math.PI) * .27, z: Math.cos(a) * .29 * Math.sin(v * Math.PI), a, up: .7 - v * -.3, len: .15 + r() * .05, w: .032 * wide(q), bend: .8, n: 3, tone: .3 + r() * .2, rise: .45, thin: true }); }
    tuft(b, r, q, shades(b, RAMP.fern), y, R, 60, { up: 1.2, fan: .9, len: .20, w: .011, bend: .9, form: 'grass', n: 4, thin: true });
  },
  // Sword-leaved flax in deep wine red.
  (b, r, q) => { const [y, R] = POT.drum(b, q); tuft(b, r, q < 1 ? .6 : 1, shades(b, RAMP.wine), y, R, 34, { up: 1.50, fan: .72, len: .92, w: .066, bend: .55, form: 'sword', n: 5, fold: .5, tone: .1, rise: .8 }); trail(b, r, q, shades(b, RAMP.lush), y + .02, R, 8); },
  // Ferns.
  (b, r, q) => {
    const [y, R] = POT.steel(b, q), C = shades(b, RAMP.fern);
    for (let i = 0, n = q < 1 ? 10 : 17; i < n; i++) { const a = i * GA, v = Math.sqrt((i + .5) / n), up = 1.35 - v * .75, l = .50 + r() * .14, m = q < 1 ? 6 : 15; let x = Math.sin(a) * R * v * .4, z = Math.cos(a) * R * v * .4, yy = y, th = up;
      for (let k = 0; k < m; k++) { const t = k / m, d = l / m, w = .125 * Math.sin(Math.PI * Math.min(1, .14 + t * .86) ** .7); x += Math.cos(th) * Math.sin(a) * d; z += Math.cos(th) * Math.cos(a) * d; yy += Math.sin(th) * d; th -= 1.65 / m * (.5 + t); if (t > .1) for (const s of [-1, 1]) leaf(b, C, { x, y: yy, z, a: a + s * 1.18, up: th * .25 + .10, len: w, w: .034 * wide(q), bend: .55, n: 2, tone: .16 + t * .3, rise: .35, thin: true }); } }
  },
  // Cream and ochre flowers, dense and low.
  (b, r, q) => { const [y, R] = POT.slats(b, q); mound(b, r, q, y, R, RAMP.fern, 190, [[PAL.cream, 11], [mix(PAL.cab, PAL.ochre, .35), 8]], PAL.umber); },
  // Three box balls of different size, close together.
  (b, r, q) => { const [y] = POT.square(b, q), C = shades(b, RAMP.box); for (const [x, z, R, n] of [[-.13, -.08, .27, 280], [.20, .10, .185, 170], [-.10, .235, .135, 110]]) clipped(b, r, q, C, sphere(R, .95), x, y + R * .86, z, n, .055, RAMP.box[0]); },
];
function mound(b, r, q, y, R, ramp, n, flowers, eye) {
  const C = shades(b, ramp), W = R + .06, top = (v) => [Math.sin(v * Math.PI / 2) * W, Math.cos(v * Math.PI / 2) * .27];
  b.paint(ramp[0]); b.loft(Array.from({ length: 6 }, (_, i) => { const [x, h] = top(1 - i / 5); return ring({ y: y + h * .82, rx: Math.max(.004, x * .92), n: q < 1 ? 9 : 16 }); }));
  for (let i = 0, m = many(n, q); i < m; i++) { const v = Math.sqrt((i + .5) / m), a = i * GA, [x, h] = top(v); leaf(b, C, { x: Math.sin(a) * x * .92, y: y + h * .80, z: Math.cos(a) * x * .92, a: a + (r() - .5) * .9, up: 1.0 - v * .8 + (r() - .5) * .4, len: .12 + r() * .05, w: .078 * wide(q), bend: .9, form: 'heart', n: 3, fold: .25, tone: .14 + r() * .22, rise: .5 }); }
  let i = 0; for (const [hex, count] of flowers) for (let k = 0; k < count; k++, i++) { const v = Math.sqrt((i * .618034 + .08) % 1) * .94, a = i * GA + .7, [x, h] = top(v); bloom(b, r, q, Math.sin(a) * x * 1.03, y + h + .085 + r() * .035, Math.cos(a) * x * 1.03, a, v * .75, .052 + r() * .016, hex, eye); }
}

/** spots: [[x, z], ...]. Neighbours never get the same planting; every plant is turned its own way. */
export function plantBeds(ctx, spots) {
  if (!spots.length) return; startWind(ctx); // leaves and stems lean with the gusts, pots do not
  const order = [0, 2, 6, 3, 8, 1, 5, 9, 4, 7], r = rng(77), sets = KINDS.map(() => []);
  spots.forEach(([x, z], i) => { const a = r() * TAU, s = .95 + r() * .09, k = order[i % order.length], square = k === 3 || k === 5 || k === 8 || k === 9, turn = square ? Math.floor(r() * 4) * Math.PI / 2 : a; sets[k].push({ x, y: groundY(x, z), z, c: Math.cos(turn) * s, s: Math.sin(turn) * s, k: s }); });
  const lots = sets.map((list, k) => list.length ? { list, lods: [1, .3].map((q) => { const b = new Builder(); KINDS[k](b, rng(300 + k), q); const m = new THREE.InstancedMesh(b.geometry(), plantMat(), list.length); m.name = 'planter' + k; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(m); return m; }) } : null).filter(Boolean);
  const put = (m, o) => { const e = m.instanceMatrix.array, j = m.count++ * 16; e[j] = o.c; e[j + 1] = 0; e[j + 2] = -o.s; e[j + 3] = 0; e[j + 4] = 0; e[j + 5] = o.k; e[j + 6] = 0; e[j + 7] = 0; e[j + 8] = o.s; e[j + 9] = 0; e[j + 10] = o.c; e[j + 11] = 0; e[j + 12] = o.x; e[j + 13] = o.y; e[j + 14] = o.z; e[j + 15] = 1; };
  const NEAR = ctx.low ? 14 : 24; let first = 3, px = 1e9, pz = 1e9;
  const sort = (x, z, all) => { for (const { list, lods } of lots) { for (const m of lods) m.count = 0; for (const o of list) { const d = Math.hypot(o.x - x, o.z - z); put(lods[!all && d > NEAR ? 1 : 0], o); } for (const m of lods) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; } } };
  sort(0, 0, true); // the city's shadow map is drawn once at the start, so everything must be there in full
  ctx.tick((t, dt, camera) => { if (first > 0) { first--; return; } const c = camera.position; if (Math.hypot(c.x - px, c.z - pz) < 1.5) return; px = c.x; pz = c.z; sort(px, pz, false); });
}
