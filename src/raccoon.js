// THE ALLEY RACCOONS. One skeleton and one set of moves, four animals built on it.
// Model space: soles on y = 0, facing +z, +x is his left. About .93 m to the top of the ears.
import * as THREE from 'three';
import { PAL } from './style.js';
import { Builder, ring, mix } from './kit.js';

// ───────────────────────── small maths ─────────────────────────
const PI = Math.PI, TAU = PI * 2, HALF = PI / 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
/** Smoothstep; edges may be given high-to-low to get a falling ramp. */
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Smooth curve through rows [t, v0, v1, ...] with no overshoot. Returns t => [v0, v1, ...]. rest = start and end without speed. */
function curve(K, rest = false) {
  const n = K.length, m = K[0].length - 1, D = [], M = [];
  for (let i = 0; i < n - 1; i++) D.push(Array.from({ length: m }, (_, c) => (K[i + 1][c + 1] - K[i][c + 1]) / (K[i + 1][0] - K[i][0])));
  for (let i = 0; i < n; i++) M.push(Array.from({ length: m }, (_, c) => {
    if (rest && (i === 0 || i === n - 1)) return 0; if (i === 0) return D[0][c]; if (i === n - 1) return D[n - 2][c];
    const a = D[i - 1][c], b = D[i][c]; return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }));
  return (t) => {
    if (t <= K[0][0]) return K[0].slice(1); if (t >= K[n - 1][0]) return K[n - 1].slice(1);
    let i = 0; while (t > K[i + 1][0]) i++;
    const h = K[i + 1][0] - K[i][0], s = (t - K[i][0]) / h, s2 = s * s, s3 = s2 * s, o = [];
    for (let c = 0; c < m; c++) o.push((2 * s3 - 3 * s2 + 1) * K[i][c + 1] + (s3 - 2 * s2 + s) * h * M[i][c] + (3 * s2 - 2 * s3) * K[i + 1][c + 1] + (s3 - s2) * h * M[i + 1][c]);
    return o;
  };
}

// ───────────────────────── sculpting tools ─────────────────────────
// A "form" is (angle, height) => point, 90 degrees is the front. A "surf" is (u, v) => point with du x dv pointing outward.
const frontOf = (form) => (u, v) => { let lo = 0, hi = PI; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] > u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
const puffed = (form, o) => (a, y) => { const p = form(a, y); return [p[0] + Math.cos(a) * o, p[1], p[2] + Math.sin(a) * o]; };
const E = .003;
const normalAt = (surf, u, v) => { const a = surf(u - E, v), b = surf(u + E, v), c = surf(u, v - E), d = surf(u, v + E); return unit(cross(sub(b, a), sub(d, c))); };
const onSurf = (surf, u, v, o) => add(surf(u, v), normalAt(surf, u, v), o);

function emit(b, V, T) {
  const N = V.map(() => [0, 0, 0]);
  for (const t of T) { const m = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]])); for (const i of t) { N[i][0] += m[0]; N[i][1] += m[1]; N[i][2] += m[2]; } }
  const id = V.map((p, i) => { const n = unit(N[i]); return b.vert(p[0], p[1], p[2], n[0], n[1], n[2]); });
  for (const t of T) b.tri(id[t[0]], id[t[1]], id[t[2]]);
}
const densify = (poly, step) => { const o = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], k = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let j = 0; j < k; j++) o.push([lerp(p[0], q[0], j / k), lerp(p[1], q[1], j / k)]); }); return o; };

/** A shape laid on a surf with a real edge: outline [[u,v],...], star-shaped about c. inner = extra rings so it follows the curve beneath. */
function patch(b, surf, poly, { off = .005, th = .009, bevel = .002, inner = [], puff = 0, c = null } = {}) {
  let A = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; A += p[0] * q[1] - q[0] * p[1]; });
  if (A < 0) poly = poly.slice().reverse();
  const n = poly.length; c = c || [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  const loop = (k, o) => poly.map(([u, v]) => { const f = typeof k === 'function' ? k(u, v) : k; return onSurf(surf, c[0] + (u - c[0]) * f, c[1] + (v - c[1]) * f, o); });
  const R = [loop(1, off - th), loop(1, off - bevel * .6)];
  if (bevel > 0) R.push(loop((u, v) => 1 - Math.min(.35, bevel / (Math.hypot(u - c[0], v - c[1]) || 1)), off));
  for (const k of inner) R.push(loop(k, off + puff * (1 - k * k)));
  const V = R.flat(), T = []; V.push(onSurf(surf, c[0], c[1], off + puff));
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const k = (j + 1) % n, a = i * n; T.push([a + j, a + k, a + n + k], [a + j, a + n + k, a + n + j]); }
  const a = (R.length - 1) * n; for (let j = 0; j < n; j++) T.push([a + j, a + (j + 1) % n, V.length - 1]);
  emit(b, V, T);
}
/** Long band down a surf: section(v) = [[u, lift], ...] closed. */
const strip = (b, surf, vs, section) => b.loft(vs.map((v) => section(v).map(([u, o]) => onSurf(surf, u, v, o))));
const taper = (a) => (t) => a[Math.round(t * (a.length - 1))];

/** One pointed mass of fur: a ridged leaf along a path, its ridge toward `out`. */
const LEAF = [[-1, -.1], [-.55, .75], [.15, 1], [.7, .6], [1, -.1], [0, -.9]];
function tuft(b, pts, w, t, out, rows) {
  const C = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), R = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows, p = C.getPoint(u).toArray(), d = C.getTangent(u).toArray(), n = unit(add(out, d, -dot(out, d)));
    const s = cross(d, n), f = Math.min(1, .7 + u) * (1 - .93 * ss(.30, 1, u) ** .8);
    R.push(LEAF.map(([x, y]) => add(add(p, s, x * w * .5 * f), n, y * t * (.2 + .8 * f))));
  }
  b.loft(R);
}

// ───────────────────────── skeleton ─────────────────────────
const HIP = [.062, .285, -.008], KNEE = [.062, .170, .004], ANKLE = [.062, .055, -.004], BALL = .062, HEEL = -.044;
const SHO = [.098, .535, -.005], ELB = [.150, .425, -.015], WRI = [.178, .312, .005];
const EYE = [.050, .774, .074], TAIL0 = -.075, TSEG = .085, TAILY = .292;
const BONES = [
  { name: 'root', parent: null, pos: [0, .30, -.01] }, { name: 'spine', parent: 'root', pos: [0, .37, -.015] }, { name: 'chest', parent: 'spine', pos: [0, .46, -.012] },
  { name: 'neck', parent: 'chest', pos: [0, .585, -.004] }, { name: 'head', parent: 'neck', pos: [0, .628, 0] }, { name: 'jaw', parent: 'head', pos: [0, .688, .040] },
];
for (const [p, s] of [['l', 1], ['r', -1]]) {
  const m = (v) => [v[0] * s, v[1], v[2]], put = (name, parent, pos) => BONES.push({ name: p + name, parent, pos: m(pos) });
  put('Ear', 'head', [.092, .846, -.014]); put('Lid', 'head', EYE); put('Brow', 'head', [.050, .812, .080]);
  put('UpperArm', 'chest', SHO); put('ForeArm', p + 'UpperArm', ELB); put('Hand', p + 'ForeArm', WRI);
  put('Fingers', p + 'Hand', add(WRI, [0, -.045, -.006])); put('Index', p + 'Hand', add(WRI, [0, -.045, .0175])); put('Thumb', p + 'Hand', add(WRI, [-.002, -.010, .016]));
  put('Thigh', 'root', HIP); put('Shin', p + 'Thigh', KNEE); put('Foot', p + 'Shin', ANKLE); put('Toe', p + 'Foot', [HIP[0], .014, BALL]);
}
for (let i = 0; i < 6; i++) BONES.push({ name: 'tail' + (i + 1), parent: i ? 'tail' + i : 'root', pos: [0, TAILY, TAIL0 - i * TSEG] });
// What he steals and what he nibbles live inside his belly until a clip brings them out.
BONES.push({ name: 'loot', parent: 'spine', pos: [0, .350, -.004] }, { name: 'snack', parent: 'chest', pos: [0, .500, -.006] });
const ID = Object.fromEntries(BONES.map((b, i) => [b.name, i]));

const pair = (a, b, t) => [ID[a], 1 - t, ID[b], t];
const only = (n) => () => [ID[n], 1, 0, 0];
const SKIN = {
  torso: (x, y) => (y < .415 ? pair('root', 'spine', ss(.31, .42, y)) : y < .55 ? pair('spine', 'chest', ss(.405, .515, y)) : y < .612 ? pair('chest', 'neck', ss(.555, .610, y)) : pair('neck', 'head', ss(.612, .645, y))),
  arm: (p) => (x, y) => (y > .48 ? pair('chest', p + 'UpperArm', .35 + .65 * ss(.572, .505, y)) : y > .37 ? pair(p + 'UpperArm', p + 'ForeArm', ss(.452, .398, y)) : pair(p + 'ForeArm', p + 'Hand', ss(.326, .300, y))),
  digits: (p, n) => (x, y) => pair(p + 'Hand', p + n, ss(WRI[1] - .038, WRI[1] - .054, y)),
  thumb: (p) => (x, y, z) => pair(p + 'Hand', p + 'Thumb', ss(.018, .030, z)),
  leg: (p) => (x, y) => (y > .225 ? pair('root', p + 'Thigh', ss(.325, .262, y)) : y > .105 ? pair(p + 'Thigh', p + 'Shin', ss(.200, .140, y)) : pair(p + 'Shin', p + 'Foot', ss(.080, .046, y))),
  foot: (p) => (x, y, z) => pair(p + 'Foot', p + 'Toe', ss(BALL - .014, BALL + .014, z)),
  tail: (x, y, z) => {
    const u = (TAIL0 - z) / TSEG; if (u < .35) return pair('root', 'tail1', ss(-.35, .35, u));
    const i = clamp(Math.round(u), 1, 5); return pair('tail' + i, 'tail' + (i + 1), ss(i - .5, i + .5, u));
  },
};

// ───────────────────────── the forms ─────────────────────────
const TORSO = curve([
  [.212, .030, .020, -.045, 2], [.222, .066, .052, -.070, 2], [.248, .096, .076, -.088, 2.1], [.290, .106, .087, -.094, 2.2], [.340, .102, .086, -.086, 2.2], [.400, .094, .078, -.078, 2.2],
  [.460, .093, .072, -.075, 2.3], [.510, .091, .063, -.069, 2.3], [.548, .076, .052, -.058, 2.1], [.590, .060, .044, -.050, 2], [.650, .056, .044, -.046, 2],
]);
const torsoForm = (g) => (a, y) => {
  const [w, zf, zb, pw] = TORSO(y), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, k = g * bell(y - .325, .115);
  return [spow(c, e) * w * (1 + k), y, spow(s, e) * (s > 0 ? zf * (1 + 1.9 * k) : -zb * (1 + .4 * k))];
};
// Skull and upper muzzle, cut across from back to nose: [z, half width, top, bottom, height of the widest point, squareness].
const HEAD = curve([
  [-.118, .020, .792, .748, .770, 2], [-.110, .060, .826, .706, .768, 2], [-.085, .096, .862, .672, .762, 2], [-.045, .121, .885, .650, .755, 2.1], [0, .131, .892, .640, .748, 2.2], [.035, .127, .880, .642, .744, 2.2],
  [.062, .112, .856, .660, .738, 2.1], [.082, .090, .826, .675, .728, 2.1], [.097, .068, .792, .681, .718, 2], [.112, .055, .768, .682, .712, 2], [.135, .046, .750, .682, .710, 2], [.160, .038, .738, .682, .708, 2], [.180, .028, .729, .686, .707, 2], [.192, .012, .717, .698, .707, 2],
]);
const headPoint = (a, z) => { const [w, yt, yb, yc, pw] = HEAD(z), c = Math.cos(a), s = Math.sin(a), e = 2 / pw; return [spow(c, e) * w, yc + spow(s, e) * (s > 0 ? yt - yc : yc - yb), z]; };
/** Front of the head as a surf over (x, y). */
const face = (x, y) => {
  let lo = 0, hi = .192;
  for (let i = 0; i < 20; i++) { const z = (lo + hi) / 2, [w, yt, yb, yc, pw] = HEAD(z), h = y > yc ? yt - yc : yc - yb; if (Math.abs(x / w) ** pw + Math.abs((y - yc) / h) ** pw < 1) lo = z; else hi = z; }
  return [x, y, (lo + hi) / 2];
};

function buildHead(b, K, lod) {
  const hi = !lod, n = lod ? 12 : 26, { fur, dark, light } = K;
  const zs = lod ? [-.114, -.080, -.020, .040, .075, .097, .100, .188] : [-.117, -.111, -.099, -.078, -.048, -.012, .020, .042, .060, .073, .085, .0975, .0995, .112, .132, .156, .173, .184, .1905];
  b.skin = only('head');
  const rings = zs.map((z) => Array.from({ length: n }, (_, j) => headPoint((j + .5) / n * TAU, z)));
  const mouth = mix(PAL.oxblood, PAL.ink, .45), stripe = mix(fur, dark, .72);
  b.paint(fur).loft(rings, { colorAt: (i, j) => {
    const [x, y] = rings[i][j], z = zs[i], s = Math.sin((j + .5) / n * TAU);
    if (z > .07 && s < -.93) return mouth;
    if (z > .098) return Math.abs(x) < .013 && s > 0 ? stripe : light;
    if (Math.abs(x) < .017 && y > .78 && z > -.05) return stripe;
    if (y < .700 && z > -.03) return light;
    return null;
  } });
  // Nose: a broad glossy wedge, heavier on top.
  b.paint(PAL.ink, { gloss: .5 }).loft((lod ? [[.703, .007, .006], [.722, .0200, .015], [.736, .009, .008]] : [[.7015, .004, .004], [.705, .0100, .009], [.713, .0170, .013], [.722, .0208, .0155], [.730, .0195, .0145], [.7355, .0130, .010], [.738, .005, .004]]).map(([y, rx, rz]) => ring({ y, z: .186, rx, rz, n: lod ? 6 : 10 })));
  // Lower jaw, with the dark of the mouth on its upper side.
  b.skin = only('jaw');
  const jaw = lod ? [[.020, .050, .674, .642], [.080, .056, .6785, .638], [.150, .030, .6785, .656]] : [[.016, .044, .672, .644], [.030, .058, .676, .637], [.055, .062, .678, .634], [.080, .057, .6785, .636], [.105, .046, .6785, .642], [.130, .037, .6785, .649], [.150, .029, .6785, .656], [.162, .019, .678, .663], [.167, .008, .676, .669]];
  const jn = lod ? 6 : 14, jr = jaw.map(([z, w, yt, yb]) => Array.from({ length: jn }, (_, j) => { const a = (j + .5) / jn * TAU, s = Math.sin(a); return [Math.cos(a) * w, s > 0 ? yt - .010 + spow(s, .35) * .010 : yt - .010 + s * (yt - .010 - yb), z]; }));
  b.paint(light).loft(jr, { colorAt: (i, j) => (Math.sin((j + .5) / jn * TAU) > .5 ? mouth : null) });
  if (hi) {
    b.paint(mix(PAL.red, PAL.skinB, .5)).loft([[.055, .020, .6795], [.085, .023, .684], [.115, .021, .685], [.138, .014, .684], [.146, .005, .681]].map(([z, w, y]) => Array.from({ length: 8 }, (_, j) => { const a = j / 8 * TAU; return [Math.cos(a) * w, y - .005 + Math.sin(a) * .005, z]; })));
    b.paint(PAL.white); for (const s of [1, -1]) b.lathe([[.0040, .674], [.0036, .684], [.0010, .692]], 6, { x: s * .017, z: .148 });
  }
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    b.at({ sx: s }, () => {
      b.skin = only('head');
      if (hi) { // upper teeth: a long fang and two small ones, buried in the jaw while the mouth is shut
        b.paint(PAL.white); for (const [x, z, h, r] of [[.0225, .152, .017, .0044], [.0345, .122, .010, .0036], [.0400, .106, .010, .0036]]) b.lathe([[.0008, .684 - h], [r * .8, .684 - h * .45], [r, .690]], 6, { x, z });
      }
      // The mask flows from the bridge round the eye and down into the cheek.
      const mask = [[.0185, .752], [.022, .784], [.042, .803], [.068, .803], [.091, .785], [.106, .754], [.109, .722], [.091, .729], [.070, .738], [.046, .743], [.029, .739]];
      b.paint(dark); patch(b, face, hi ? densify(mask, .019) : mask.filter((_, i) => i !== 1 && i !== 8), { off: hi ? .005 : .009, th: .012, bevel: hi ? .002 : 0, inner: hi ? [.66, .33] : [], c: [.058, .768] });
      // Eye: pupil, iris and white in one turned ball, looking forward and a touch outward.
      const amber = mix(PAL.lamp, PAL.cab, .45);
      const en = lod ? 6 : 14, cuts = lod ? [[.05, 0], [.40, 0], [.46, 1], [1.2, 1]] : [[.03, 0], [.20, 0], [.37, 0], [.40, 1], [.62, 1], [.80, 1], [.835, 2], [1.25, 2]], tone = [PAL.ink, amber, PAL.bone];
      b.at({ x: EYE[0], y: EYE[1], z: EYE[2], rx: -.06, ry: .10 }, () => {
        b.paint(amber, { gloss: .16, glow: .10 }).loft(cuts.map(([t]) => Array.from({ length: en }, (_, j) => { const a = j / en * TAU; return [Math.cos(a) * Math.sin(t) * .031, Math.sin(a) * Math.sin(t) * .031, Math.cos(t) * .031]; })), { capEnd: false, colorAt: (i) => tone[cuts[i][1]] });
        if (hi) b.paint(PAL.white, { glow: .5 }).ball({ r: .0042, x: -s * .0075, y: .0105, z: .0282, seg: 6, rows: 4 });
      });
      // Lids turn on the eye like visors. The upper one rests low: he is never impressed.
      const visor = (f0, f1, rows, r) => {
        const m = lod ? 4 : 9, row = (f, q) => Array.from({ length: m }, (_, j) => { const t = lerp(-1.42, 1.42, j / (m - 1)); return [Math.sin(t) * q, Math.cos(t) * Math.sin(f) * q, Math.cos(t) * Math.cos(f) * q]; });
        const dir = Math.sign(f1 - f0); b.loft([row(f0 - dir * .03, r - .0052), row(f0 - dir * .02, r - .001), ...Array.from({ length: rows }, (_, i) => row(lerp(f0 + dir * .04, f1, i / (rows - 1)), r))], { closed: false });
      };
      b.at({ x: EYE[0], y: EYE[1], z: EYE[2], rz: .16 }, () => {
        b.skin = only(p + 'Lid'); b.paint(mix(dark, fur, .38)); visor(.44, 2.5, lod ? 2 : 6, .0362);
        if (hi) { b.skin = only('head'); b.paint(mix(dark, fur, .22)); visor(-.60, -1.9, 4, .0350); }
      });
      // Brow: a pale wedge of fur that carries the expression.
      b.skin = only(p + 'Brow'); b.paint(light);
      const at = (x, y, o) => onSurf(face, x, y, o);
      if (hi) tuft(b, [at(.020, .806, .001), at(.044, .822, .005), at(.072, .820, .005), at(.098, .796, .010)], .026, .0095, [.15, .35, .92], 6);
      // Cheek ruffs: three swept points a side, the middle one longest.
      b.skin = only('head');
      const R = lod ? 2 : 5;
      b.paint(fur); tuft(b, [[.092, .775, .010], [.138, .783, -.004], [.176, .770, -.030]], .062, .024, [.45, .25, .86], R);
      b.paint(light); tuft(b, [[.078, .722, .034], [.132, .716, .016], [.186, .684, -.018]], .072, .026, [.45, .05, .89], R);
      if (hi) b.paint(mix(light, fur, .35)); if (hi) tuft(b, [[.052, .678, .040], [.094, .658, .026], [.134, .616, .004]], .058, .024, [.40, -.10, .91], R);
      if (hi) { b.paint(mix(fur, dark, .35)); tuft(b, [[.080, .740, -.062], [.120, .728, -.072], [.152, .692, -.086]], .060, .022, [.55, .05, -.83], R); }
      // Ear: rolled rim, dark cup, pale tuft inside; a nick in the outer edge.
      b.skin = only(p + 'Ear');
      const torn = K.torn && s < 0, m = lod ? 7 : 16;
      b.at({ x: .092, y: .846, z: -.014, rz: -.46, ry: .30, rx: -.06 }, () => {
        const rim = (j, q, z) => { const t = j / m * TAU, S = Math.sin(t), cut = hi ? (torn ? .50 * bell(t - PI * .33, .24) + .16 * bell(t - PI * .62, .13) : .15 * bell(t - PI * .25, .15)) : (torn ? .35 * bell(t - PI * .33, .3) : 0), k = q * (1 - cut * ss(.3, .9, q)); return [Math.cos(t) * .043 * k * (1 - .10 * S), .030 + S * .050 * k, z - .010 * k * k * Math.max(0, -S)]; };
        const lay = lod ? [[.25, -.018], [.85, -.010], [1, .003], [.72, .001], [.2, -.008]] : [[.12, -.020], [.45, -.0185], [.78, -.0125], [.96, -.004], [1, .003], [.94, .0075], [.82, .0060], [.66, -.001], [.36, -.007], [.10, -.009]];
        const inner = mix(dark, PAL.oxblood, .25), edge = lod ? 3 : 6;
        b.paint(fur).loft(lay.map(([q, z]) => Array.from({ length: m }, (_, j) => rim(j, q, z))), { colorAt: (i) => (i >= edge ? inner : i === edge - 1 ? light : null) });
        if (hi) { b.paint(light); tuft(b, [[-.016, -.004, -.002], [-.012, .020, .006], [.004, .046, .003]], .022, .007, [0, 0, 1], 5); }
      });
    });
  }
}

/** Cloth round the torso between lo(a) and hi(a), with thickness. gap(v) leaves the front open by that half angle. */
function garment(b, form, { lo, hi, off, n, rows, th = .008, gap = null, flare = 0 }) {
  const pt = (a, v, o) => { const y = lerp(lo(a), hi(a), v), q = o + flare * (1 - v) ** 2; const p = form(a, y); return [p[0] + Math.cos(a) * q, y, p[2] + Math.sin(a) * q]; };
  if (!gap) {
    const row = (v, o) => Array.from({ length: n }, (_, j) => pt((j + .5) / n * TAU, v, o));
    b.loft([row(0, off - th), row(0, off - .001), ...Array.from({ length: rows }, (_, i) => row(lerp(.02, .985, i / (rows - 1)), off)), row(1, off - .002), row(1, off - th)], { capStart: false, capEnd: false });
    return;
  }
  const row = (v, o, i_) => { const g = gap(v), A = Array.from({ length: n }, (_, j) => HALF + g + (TAU - 2 * g) * j / (n - 1)); return [...A.map((a) => pt(a, v, o)), ...A.slice().reverse().map((a) => pt(a, v, i_))]; };
  b.loft([row(0, off - th * .45, off - th * .55), ...Array.from({ length: rows }, (_, i) => row(lerp(.015, .985, i / (rows - 1)), off, off - th)), row(1, off - th * .45, off - th * .55)], { capStart: false, capEnd: false });
}
const frontness = (a) => Math.abs(Math.atan2(Math.sin(a - HALF), Math.cos(a - HALF))); // 0 at the front, PI at the back
const armAt = (t) => { const a = sub(ELB, SHO), l = len(a); return t < l ? add(SHO, unit(a), t) : add(ELB, unit(sub(WRI, ELB)), t - l); };
const armRings = (b, rows, n, opts) => b.loft(rows.map(([t, rx, rz]) => { const p = armAt(t), d = unit(sub(armAt(t + .02), armAt(t - .02))), u = unit(add([1, 0, 0], d, -d[0])), v = cross(d, u); return Array.from({ length: n }, (_, j) => { const a = j / n * TAU; return add(add(p, u, Math.cos(a) * rx), v, Math.sin(a) * rz); }); }), opts);

function buildLimbs(b, K, lod) {
  const hi = !lod, { fur, dark, light } = K, glove = mix(dark, fur, .12), th = K.thick;
  for (const [p, s] of [['l', 1], ['r', -1]]) b.at({ sx: s }, () => {
    // Arm: fur to below the elbow, then the dark glove.
    b.skin = SKIN.arm(p);
    const arm = lod ? [[-.026, .016, .018], [.03, .033, .036], [.125, .027, .030], [.170, .025, .028], [.172, .0235, .026], [.238, .018, .020]] : [[-.032, .008, .009], [-.024, .024, .027], [-.005, .034, .037], [.03, .0345, .038], [.08, .031, .034], [.110, .0285, .032], [.135, .0275, .031], [.162, .0285, .0315], [.176, .0280, .031], [.178, .0245, .027], [.205, .0215, .0235], [.238, .0180, .0205]];
    const cut = lod ? 4 : 9;
    b.paint(fur); armRings(b, arm.map(([t, rx, rz]) => [t, rx * th, rz * th]), lod ? 5 : 9, { capEnd: false, colorAt: (i) => (i >= cut ? glove : null) });
    if (!K.sleeves && hi) tuft(b, [add(ELB, [0, .018, -.016]), add(ELB, [.010, -.004, -.036]), add(ELB, [.016, -.030, -.056])], .034, .015, [.5, .3, -.8], 5);
    // Hand: clever, dark and long-fingered. Fingers down, palm inward, thumb forward.
    b.paint(glove).at({ x: WRI[0], y: WRI[1], z: WRI[2] }, () => {
      b.loft((lod ? [[.012, .016, .019], [-.028, .0145, .026], [-.056, .010, .023]] : [[.016, .0165, .0195], [-.004, .0165, .021], [-.022, .0155, .0255], [-.040, .0130, .0262], [-.052, .0105, .0240], [-.057, .0060, .0190]]).map(([y, rx, rz]) => ring({ y, rx, rz, n: lod ? 5 : 10, pow: 2.4 })), { capStart: false });
      b.skin = SKIN.digits(p, 'Fingers');
      const M = lod ? [[1, 0], [.4, 1], [-.4, 1], [-1, 0], [0, -1]] : [[1, 0], [.72, .85], [.34, .55], [0, 1], [-.34, .55], [-.74, .80], [-1, 0], [-.72, -.75], [-.34, -.55], [0, -.85], [.34, -.55], [.72, -.80]], groove = mix(glove, PAL.ink, .5);
      const F = lod ? [[-.040, 0, .024, .0105], [-.072, -.002, .021, .009], [-.092, -.007, .011, .005]] : [[-.036, 0, .0165, .0100], [-.054, -.0005, .0168, .0100], [-.070, -.002, .0155, .0092], [-.083, -.0045, .0125, .0078], [-.090, -.007, .0080, .0052], [-.093, -.0085, .0035, .0024]];
      b.loft(F.map(([y, x, hz, hx]) => M.map(([q, k]) => [x + k * hx, y - (hi ? q * hz * .16 : 0), (hi ? -.0085 : 0) + q * hz])), { capStart: false, colorAt: (i, j) => (hi && i > 0 && i < 5 && j % 6 !== 0 && j % 2 === 0 ? groove : null) });
      if (hi) { b.paint(glove); b.skin = SKIN.digits(p, 'Index'); b.tube([[0, -.036, .0178], [-.0005, -.054, .0186], [-.002, -.071, .0196], [-.005, -.085, .0190], [-.0075, -.093, .0180]], taper([.0080, .0080, .0074, .0062, .0026]), 6, { capStart: false }); }
      b.skin = SKIN.thumb(p); b.paint(glove);
      b.tube(lod ? [[-.002, -.008, .012], [-.006, -.030, .034], [-.009, -.050, .042]] : [[-.002, -.004, .010], [-.004, -.018, .027], [-.007, -.034, .0375], [-.009, -.047, .042], [-.010, -.054, .0425]], lod ? (t) => .011 - .006 * t : taper([.0115, .0112, .0092, .0074, .0030]), lod ? 3 : 6, { capStart: false });
    });
    // Leg: full haunch, narrow hock, dark sock running into a big flat foot.
    b.skin = SKIN.leg(p);
    const leg = lod ? [[.315, .036, .046, -.010], [.255, .054, .066, -.006], [.170, .040, .046, .004], [.110, .032, .036, -.004], [.107, .029, .033, -.004], [.040, .027, .032, -.004]] : [[.322, .024, .030, -.012], [.308, .042, .052, -.010], [.275, .053, .066, -.008], [.240, .054, .066, -.004], [.205, .048, .057, .002], [.170, .041, .047, .004], [.140, .0365, .0415, 0], [.114, .0350, .0390, -.004], [.1115, .0300, .0340, -.004], [.085, .0275, .0315, -.006], [.058, .0275, .0330, -.006], [.036, .0270, .0330, -.004]];
    b.paint(fur).loft(leg.map(([y, rx, rz, z]) => ring({ x: HIP[0], y, z, rx: rx * lerp(1, th, .7), rz: rz * lerp(1, th, .7), n: lod ? 6 : 11 })), { capEnd: false, colorAt: (i) => (i >= (lod ? 4 : 8) ? glove : null) });
    if (hi) tuft(b, [[.092, .262, -.030], [.112, .228, -.040], [.116, .190, -.054]], .048, .016, [.75, .2, -.6], 5);
    b.skin = SKIN.foot(p); b.paint(glove);
    const foot = [[-.050, .012, .012, .030], [-.044, .023, .004, .050], [-.022, .030, .001, .066], [.008, .032, .001, .064], [.036, .037, .001, .048], [.060, .042, .001, .038], [.080, .038, .003, .031], [.090, .024, .007, .023]], fn = lod ? 6 : 10;
    b.loft((lod ? foot.filter((_, i) => i % 2 === 1) : foot).map(([z, w, y0, y1]) => Array.from({ length: fn }, (_, j) => { const a = j / fn * TAU, S = Math.sin(a); return [HIP[0] + spow(Math.cos(a), .8) * w, S > 0 ? lerp(y0 + .010, y1, S ** .85) : y0 + .010 + S * .010, z]; })));
    if (hi) for (const [x, z] of [[-.0315, .100], [-.0110, .112], [.0105, .112], [.0310, .102]]) b.tube([[HIP[0] + x * .82, .0150, .064], [HIP[0] + x, .0165, z - .014], [HIP[0] + x * 1.04, .0130, z], [HIP[0] + x * 1.05, .0085, z + .012]], taper([.0135, .0125, .0095, .0030]), 6, { capStart: false });
  });
  // Tail: twelve bands, each flaring toward the tip like a stack of brushes; dark, pale, dark, pale.
  b.skin = SKIN.tail;
  const full = curve([[0, .034], [.08, .044], [.22, .060], [.45, .068], [.68, .066], [.84, .054], [.94, .034], [1, .010]]), n = lod ? 5 : 12, L = 6 * TSEG + .045, R = [], C = [], pale = mix(fur, light, .45);
  const N = 13; for (let k = 0; k < N; k++) for (const [u, f] of lod ? [[.02, .95], [1, 1.03]] : [[.02, .90], [.45, 1], [1, 1.09]]) { const t = (k + u) / N, r = full(t)[0] * f * K.tail; R.push(Array.from({ length: n }, (_, j) => { const a = j / n * TAU, w = 1 + (lod ? 0 : .045 * Math.cos(4 * a + k * 1.7) * u); return [Math.cos(a) * r * w, TAILY + Math.sin(a) * r * w, TAIL0 + .035 - (L + .035) * t]; })); C.push(k % 2 === 0 && k > 0 ? dark : k === 0 ? fur : pale); }
  b.paint(fur).loft(R, { colorAt: (i) => C[i] });
}

// ───────────────────────── clothes ─────────────────────────
const button = (b, surf, x, y, r) => patch(b, surf, Array.from({ length: 8 }, (_, i) => [x + Math.cos(i / 8 * TAU) * r, y + Math.sin(i / 8 * TAU) * r]), { off: .008, th: .011, bevel: .002, puff: .0008 });
/** Rolled collar or hood: a tapering tube on a horseshoe round the neck, open at the front. */
function horseshoe(b, { rx, rz, cz, y, rise, r, a0, m, seg }) {
  const pts = [], rr = []; for (let k = 0; k <= m; k++) { const a = a0 - (PI + 2 * a0) * k / m, back = ss(.5, -1, Math.sin(a)); pts.push([Math.cos(a) * rx, y + rise * back, cz + Math.sin(a) * rz]); rr.push(r(back)); }
  b.tube(pts, taper(rr), seg);
}

const OUTFIT = {
  waistcoat(b, K, form, lod) {
    const hi = !lod, cloth = PAL.oxblood, w = puffed(form, .011), f = frontOf(w);
    b.skin = SKIN.torso; b.paint(cloth, { k: 1.12 });
    garment(b, form, { off: .011, th: .009, n: lod ? 10 : 30, rows: lod ? 3 : 8, flare: .004, lo: (a) => .262 - .020 * Math.max(0, 1 - Math.abs(frontness(a) - .30) / .28), hi: (a) => .553 - .150 * Math.max(0, 1 - frontness(a) / .80) });
    if (hi) {
      b.paint(mix(cloth, PAL.ink, .30)); strip(b, f, [.392, .375, .345, .315, .290, .268], () => [[-.014, -.005], [-.014, .0042], [.010, .0042], [.010, -.005]]);
      b.paint(PAL.ochre, { gloss: .2 }); for (const y of [.374, .338, .302]) button(b, f, -.002, y, .0078);
      b.paint(mix(cloth, PAL.ink, .30)); for (const s of [1, -1]) patch(b, f, [[s * .040, .334], [s * .078, .340], [s * .078, .326], [s * .040, .320]], { off: .005, th: .008 });
    }
    // Flat cap, pulled forward between the ears.
    b.skin = only('head'); const cap = mix(PAL.umber, PAL.camel, .42), n = lod ? 7 : 20;
    b.at({ y: .866, z: .012, rx: .13, rz: -.10 }, () => {
      b.paint(cap).loft((lod ? [[-.006, .070, .084, 0], [.014, .079, .096, .006], [.040, .062, .078, .004], [.050, .022, .028, 0]] : [[-.010, .066, .078, 0], [-.004, .071, .084, 0], [.004, .072, .086, .001], [.007, .079, .094, .004], [.018, .082, .100, .008], [.031, .076, .094, .008], [.042, .060, .074, .005], [.049, .036, .044, .002], [.052, .010, .012, 0]]).map(([y, rx, rz, z]) => ring({ y, z, rx, rz, n, pow: 2.3, dy: (px, pz) => -pz * .10 })));
      b.paint(cap, { k: .82 }); const pn = lod ? 4 : 11, fan = Array.from({ length: pn }, (_, j) => lerp(.42, PI - .42, j / (pn - 1)));
      const rows = [[.074, .078, -.002], [.082, .108, -.007], [.078, .128, -.014]];
      const side = (dy) => rows.map(([rx, rz, y]) => fan.map((a) => [Math.cos(a) * rx, y + dy, Math.sin(a) * rz]));
      const top = side(.004), bot = side(-.004); b.loft(top.map((r, i) => [...r, ...bot[i].slice().reverse()]));
      if (hi) b.paint(cap, { k: .82 }).ball({ r: .009, y: .052, sy: .6, seg: 8, rows: 5 });
    });
  },
  hoodie(b, K, form, lod) {
    const hi = !lod, cloth = mix(PAL.bottle, PAL.copper, .12), rib = mix(PAL.bottle, PAL.ink, .30), body = puffed(form, .016), f = frontOf(body);
    b.skin = SKIN.torso; b.paint(cloth);
    garment(b, form, { off: .016, th: .012, n: lod ? 8 : 24, rows: lod ? 3 : 7, flare: 0, lo: () => .276, hi: (a) => .566 - .022 * Math.max(0, 1 - frontness(a) / .9) });
    b.paint(rib); garment(b, form, { off: .0135, th: .010, n: lod ? 7 : 24, rows: 2, lo: () => .250, hi: () => .284 });
    b.paint(cloth); horseshoe(b, { a0: 1.02, rx: .078, rz: .066, cz: -.012, y: .556, rise: .010, r: (k) => lerp(.017, .033, k), m: lod ? 7 : 18, seg: lod ? 5 : 10 });
    if (hi) {
      b.paint(rib); patch(b, f, densify([[-.062, .306], [-.044, .362], [.044, .362], [.062, .306]], .02), { off: .008, th: .012, bevel: .003, inner: [.6] });
      b.paint(PAL.cream); for (const [s, y] of [[1, .455], [-1, .438]]) { const at = (u, v) => onSurf(f, u, v, .006); b.tube([at(s * .030, .530), at(s * .028, .500), at(s * .026, .472), at(s * .027, y)], .0034, 6); }
    }
    for (const [p, s] of [['l', 1], ['r', -1]]) b.at({ sx: s }, () => {
      b.skin = SKIN.arm(p); b.paint(cloth);
      armRings(b, lod ? [[-.030, .026, .030], [.02, .044, .048], [.095, .040, .044], [.128, .041, .045], [.126, .028, .031]] : [[-.040, .014, .016], [-.032, .032, .036], [-.010, .0445, .048], [.02, .0450, .049], [.06, .0420, .0455], [.090, .0395, .043]], lod ? 6 : 14, { capEnd: false });
      if (hi) { b.paint(rib); armRings(b, [[.080, .036, .039], [.082, .0440, .0475], [.090, .0465, .050], [.102, .0460, .0495], [.104, .0425, .046], [.108, .0445, .048], [.120, .0435, .047], [.126, .0400, .0435], [.124, .029, .032]], 14, { capStart: false, capEnd: false }); }
    });
  },
  shirt(b, K, form, lod) {
    const hi = !lod, cloth = PAL.cream, gap = (v) => lerp(.66, .40, v), f = frontOf(form);
    b.skin = SKIN.torso; b.paint(cloth);
    garment(b, form, { off: .013, th: .009, n: lod ? 7 : 22, rows: lod ? 2 : 7, flare: .008, gap, lo: (a) => .246 - .018 * ss(1.4, 2.6, frontness(a)), hi: () => .556 });
    horseshoe(b, { a0: .95, rx: .073, rz: .062, cz: -.008, y: .553, rise: .016, r: (k) => lerp(.013, .017, k), m: lod ? 6 : 16, seg: lod ? 4 : 8 });
    if (hi) for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, frontOf(puffed(form, .013)), [[.030, .552], [.060, .556], [.075, .520], [.052, .492], [.034, .520]], { off: .012, th: .015, bevel: .002 }));
    // Tie: dragged loose, hanging off centre over the open front.
    b.paint(PAL.red);
    const hang = (y) => .010 + .10 * (.51 - y) * ss(.52, .38, y), w = curve([[.312, .003], [.336, .021], [.42, .0165], [.495, .0095]]);
    strip(b, f, lod ? [.497, .41, .338, .312] : [.497, .470, .440, .405, .370, .345, .336, .324, .313], (y) => { const c = hang(y), k = w(y)[0]; return [[c - k, .004], [c - k, .0130], [c, .0155], [c + k, .0130], [c + k, .004]]; });
    patch(b, f, [[-.007, .522], [.027, .524], [.022, .486], [.002, .484]], { off: .020, th: .022, bevel: hi ? .003 : 0, puff: .003 });
    for (const [p, s] of [['l', 1], ['r', -1]]) b.at({ sx: s }, () => {
      b.skin = SKIN.arm(p); b.paint(cloth);
      armRings(b, lod ? [[-.030, .026, .030], [.02, .043, .047], [.112, .039, .043], [.110, .028, .031]] : [[-.040, .014, .016], [-.032, .032, .036], [-.010, .0440, .0475], [.02, .0440, .048], [.06, .0405, .044], [.088, .0385, .042], [.090, .0425, .046], [.100, .0440, .0475], [.114, .0430, .0465], [.118, .0395, .043], [.116, .029, .032]], lod ? 6 : 14, { capEnd: false });
    });
  },
  bandana(b, K, form, lod) {
    const hi = !lod; b.skin = SKIN.torso; b.paint(PAL.cab);
    // A folded kerchief: roll round the neck, point on the chest, knot behind with two short ends.
    const m = lod ? 9 : 22; b.loft((lod ? [[.535, .002], [.545, .014], [.575, .011], [.582, 0]] : [[.532, .001], [.536, .012], [.548, .0165], [.560, .0125], [.572, .0145], [.581, .0095], [.584, 0]]).map(([y, o]) => Array.from({ length: m }, (_, j) => { const a = j / m * TAU, p = form(a, y); return [p[0] + Math.cos(a) * (o + .002), y - .012 * Math.sin(a), p[2] + Math.sin(a) * (o + .002)]; })), { capStart: false, capEnd: false });
    patch(b, frontOf(form), densify([[-.058, .545], [.058, .545], [.034, .478], [.004, .418], [-.028, .474]], hi ? .02 : 9), { off: .011, th: .014, bevel: hi ? .003 : 0, inner: hi ? [.66, .33] : [], puff: .002, c: [0, .510] });
    if (hi) { b.paint(PAL.cab, { k: .86 }); b.ball({ r: .014, y: .566, z: -.076, sx: 1.2, seg: 8, rows: 6 }); tuft(b, [[.006, .562, -.080], [.030, .540, -.092], [.042, .504, -.090]], .026, .006, [0, .2, -1], 5); tuft(b, [[-.006, .562, -.080], [-.024, .534, -.094], [-.022, .496, -.094]], .026, .006, [0, .2, -1], 5); }
  },
};

const KIND = {
  raccoonA: { fur: mix(PAL.granite, PAL.slate, .45), dark: PAL.soot, light: PAL.bone, girth: 0, thick: 1, tail: 1, outfit: 'waistcoat' },
  raccoonB: { fur: mix(PAL.umber, PAL.sand, .48), dark: mix(PAL.umber, PAL.ink, .68), light: PAL.cream, girth: .04, thick: 1.02, tail: 1.04, outfit: 'hoodie', sleeves: true },
  raccoonC: { fur: mix(PAL.steel, PAL.bone, .48), dark: mix(PAL.slate, PAL.soot, .60), light: PAL.white, girth: .26, thick: 1.10, tail: 1.06, outfit: 'shirt', sleeves: true },
  raccoonD: { fur: mix(PAL.soot, PAL.slate, .50), dark: PAL.ink, light: mix(PAL.bone, PAL.steel, .30), girth: -.09, thick: .86, tail: .90, outfit: 'bandana', torn: true },
};
function build(K, lod) {
  const b = new Builder(), form = torsoForm(K.girth), hi = !lod, n = lod ? 8 : 20;
  b.skin = SKIN.torso;
  const ys = lod ? [.214, .245, .330, .430, .520, .640] : [.213, .222, .236, .260, .295, .335, .375, .415, .455, .495, .530, .555, .590, .645];
  b.paint(K.fur).loft(ys.map((y) => Array.from({ length: n }, (_, j) => form((j + .5) / n * TAU, y))), { colorAt: (i, j) => (Math.sin((j + .5) / n * TAU) > .72 && ys[i] < .56 && ys[i] > .23 ? K.light : null) });
  if (K.outfit !== 'hoodie') { // chest fur spilling out of whatever he wears
    b.paint(K.light); const z = (x, y) => onSurf(frontOf(form), x, y, .002), R = lod ? 2 : 5;
    if (hi && K.outfit !== 'shirt') for (const s of [1, -1]) tuft(b, [z(s * .018, .575), z(s * .030, .540), add(z(s * .028, .500), [0, 0, .008])], .034, .012, [s * .2, 0, 1], R);
    if (K.outfit === 'waistcoat') tuft(b, [z(0, .572), z(0, .525), add(z(0, .462), [0, 0, .010])], .040, .014, [0, 0, 1], R);
  }
  buildHead(b, K, lod); buildLimbs(b, K, lod); OUTFIT[K.outfit](b, K, form, lod);
  // Loot: a twisted paper bag. Snack: a heel of crust. Both small enough to hide inside him.
  b.skin = only('loot'); b.paint(mix(PAL.camel, PAL.sand, .5));
  b.loft((lod ? [[-.040, .030, .024], [-.010, .046, .036], [.024, .012, .011], [.044, .024, .014]] : [[-.042, .022, .018], [-.036, .036, .028], [-.014, .046, .037], [.006, .040, .032], [.020, .018, .015], [.026, .011, .010], [.034, .017, .012], [.046, .026, .015]]).map(([y, rx, rz], i) => ring({ y: .350 + y, z: -.004, rx, rz, n: lod ? 5 : 11 }).map((p, j) => { const k = 1 + (hi ? .07 * Math.cos(j * 2.7 + i * .8) : 0); return [p[0] * k, p[1], -.004 + (p[2] + .004) * k]; })));
  b.skin = only('snack'); b.paint(PAL.ochre); const m = 8;
  if (hi) b.loft([[-.024, .007], [-.014, .0125], [.004, .0135], [.018, .011], [.025, .005]].map(([x, r]) => Array.from({ length: m }, (_, j) => { const a = j / m * TAU; return [x, .500 + Math.cos(a) * r + x * x * 8, -.006 + Math.sin(a) * r * .8]; })));
  return b;
}

// ───────────────────────── movement: the rig ─────────────────────────
// Clips describe poses in plain terms (where the pelvis, paws and nose are); the rig solves the joints, so paws stay where they are put.
const eul = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const herm = (a, b, ta, tb, s) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };
/** Orientation whose first axis is a and second axis is b, squared up against it. */
function basis(a, b) {
  const x = a.clone().normalize(), y = b.clone().addScaledVector(x, -b.dot(x));
  if (y.lengthSq() < 1e-6) { y.set(0, 0, 1).addScaledVector(x, -x.z); if (y.lengthSq() < 1e-6) y.set(1, 0, 0); }
  y.normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
}
class Rig {
  constructor() { this.q = BONES.map(() => new THREE.Quaternion()); this.m = BONES.map(() => new THREE.Vector3()); this.c = []; }
  /** Joint position in model space, before the bone's own rotation. */
  at(n) { const i = ID[n], b = BONES[i]; if (b.parent == null) return v3(b.pos).add(this.m[i]); const w = this.world(b.parent); return v3(sub(b.pos, BONES[ID[b.parent]].pos)).add(this.m[i]).applyQuaternion(w.q).add(w.p); }
  world(n) { const i = ID[n]; if (!this.c[i]) { const b = BONES[i]; this.c[i] = { p: this.at(n), q: b.parent == null ? this.q[i].clone() : this.world(b.parent).q.clone().multiply(this.q[i]) }; } return this.c[i]; }
  set(n, q) { this.q[ID[n]].copy(q); }
  setWorld(n, q) { this.q[ID[n]].copy(this.world(BONES[ID[n]].parent).q).invert().multiply(q); }
  /** Two-bone reach: a -> b -> c, c lands on target, the middle joint points toward pole. h0 = hinge axis in the rest pose. share = how much of a's twist the middle joint takes over. */
  reach(a, b, c, target, pole, h0, share = 0) {
    const A0 = v3(sub(BONES[ID[b]].pos, BONES[ID[a]].pos)), B0 = v3(sub(BONES[ID[c]].pos, BONES[ID[b]].pos)), A = A0.length(), B = B0.length(), pa = this.at(a), d = target.clone().sub(pa);
    const L = clamp(d.length(), .06, (A + B) * .998); if (d.lengthSq() < 1e-8) d.set(0, -1, 0); d.normalize();
    const u = pole.clone().addScaledVector(d, -pole.dot(d)); if (u.lengthSq() < 1e-6) u.set(1, 0, 0).addScaledVector(d, -d.x); u.normalize();
    const cs = clamp((A * A + L * L - B * B) / (2 * A * L), -1, 1), d1 = d.clone().multiplyScalar(cs).addScaledVector(u, Math.sqrt(1 - cs * cs)), d2 = d.clone().multiplyScalar(L).addScaledVector(d1, -A), n = new THREE.Vector3().crossVectors(d, u);
    const qa = basis(d1, n).multiply(basis(A0, h0).invert());
    if (share) { // the plain swing without any twist; near a half turn, where there is no shorter way round, it fades out
      const w = this.world(BONES[ID[a]].parent).q, free = w.clone().multiply(new THREE.Quaternion().setFromUnitVectors(A0.clone().normalize(), d1.clone().applyQuaternion(w.clone().invert()).normalize()));
      qa.slerp(free, share * ss(.15, .55, Math.abs(qa.dot(free))));
    }
    this.setWorld(a, qa); this.setWorld(b, basis(d2, n).multiply(basis(B0, h0).invert()));
  }
  /** Put a loose thing at a point in model space. */
  place(n, p, q) { const i = ID[n], b = BONES[i], w = this.world(b.parent), iq = w.q.clone().invert(); this.m[i].copy(p).sub(w.p).applyQuaternion(iq).sub(v3(sub(b.pos, BONES[ID[b.parent]].pos))); this.q[i].copy(iq).multiply(q); }
  flush(P, spin = 0) {
    if (spin) { const S = eul(0, spin, 0), r = v3(BONES[0].pos), p = r.clone().add(this.m[0]).applyQuaternion(S); this.m[0].copy(p.sub(r)); this.q[0].premultiply(S); }
    const e = new THREE.Euler(); BONES.forEach((b, i) => { e.setFromQuaternion(this.q[i], 'YXZ'); P.rot(b.name, e.x, e.y, e.z); const m = this.m[i]; if (m.x || m.y || m.z) P.move(b.name, m.x, m.y, m.z); });
  }
}

// A pose: root [x,y,z,rx,ry,rz], spine, chest (radians), head (where the face points, in the world), face [jaw, ears back L, R, lids L, R, brow up, brow anger],
// lh/rh paws (see H, the right one is written mirrored), lf/rf feet (see F, mirrored too), tx/ty the tail's bends up and sideways.
const SHAPE = [['root', 6], ['spine', 3], ['chest', 3], ['head', 3], ['face', 7], ['lh', 15], ['rh', 15], ['lf', 7], ['rf', 7], ['tx', 6], ['ty', 6]], AT = {}; { let o = 0; for (const [k, n] of SHAPE) { AT[k] = o; o += n; } }
const flat = (p) => SHAPE.flatMap(([k]) => p[k]);
const unflat = (v) => Object.fromEntries(SHAPE.map(([k, n]) => [k, v.slice(AT[k], AT[k] + n)]));
const copy = (p) => unflat(flat(p));
/** Paw: wrist p, finger direction f, palm direction n; g = grip, pt = index finger kept out, pole = where the elbow goes, hs = 1 rides on the chest, 0 stays in the world. */
const H = (p, f, n, { g = .4, pt = 0, pole = [.5, 0, -1], hs = 1 } = {}) => [...p, ...f, ...n, g, pt, ...pole, hs];
/** Paw flat on the ground, or lifting off it with a = droop of the fingers. */
const GH = (x, z, a = .1, y = 0) => H([x, .028 + .070 * Math.sin(a) + y, z], [.10, -Math.sin(a), Math.cos(a)], [0, -Math.cos(a), -Math.sin(a)], { g: .10 + a * .3, pole: [.45, .25, -1], hs: 0 });
/** Foot: sole height y, pitch + = heel up (it pivots on the ball), - = toes up. */
const F = (x, z, { y = 0, pitch = 0, yaw = .22, toe = Math.max(0, pitch), splay = .30 } = {}) => [x, y, z, pitch, yaw, toe, splay];
const on = (base, o) => ({ ...base, ...o });
const flip3 = ([x, y, z]) => [x, -y, -z];
/** The same pose seen in a mirror. */
const mirror = (p) => ({ root: [-p.root[0], p.root[1], p.root[2], p.root[3], -p.root[4], -p.root[5]], spine: flip3(p.spine), chest: flip3(p.chest), head: flip3(p.head), face: [p.face[0], p.face[2], p.face[1], p.face[4], p.face[3], p.face[5], p.face[6]], lh: p.rh, rh: p.lh, lf: p.rf, rf: p.lf, tx: p.tx, ty: p.ty.map((v) => -v) });
/** Moves everything that is fixed to the world. */
const shift = (p, y, z) => { const o = copy(p); for (const k of ['root', 'lf', 'rf', 'lh', 'rh']) { if (k[1] === 'h' && o[k][14] > .5) continue; o[k][1] += y; o[k][2] += z; } return o; };

const ANK = ANKLE[1];
/** Keeps a wrist out of the body, however it is bent: measured against the fattest of the four, dressed, plus the thickness of the paw. k = 0..1. */
function outside(rig, t, k) {
  if (k <= 0) return;
  for (const [n, lo, hi] of [['root', .20, .42], ['spine', .34, .50], ['chest', .42, .60]]) {
    const w = rig.world(n), o = BONES[ID[n]].pos, q = t.clone().sub(w.p).applyQuaternion(w.q.clone().invert()), y = q.y + o[1], z = q.z + o[2]; if (y <= lo || y >= hi) continue;
    const [wd, zf, zb, pw] = TORSO(y), g = .26 * bell(y - .325, .115), A = wd * (1 + g) + .030, B = (z > 0 ? zf * (1 + 1.9 * g) : -zb * (1 + .4 * g)) + .030;
    const d = ((Math.abs(q.x) / A) ** pw + (Math.abs(z) / B) ** pw) ** (1 / pw); if (d >= 1) continue;
    const m = 1 + (1 / Math.max(d, .4) - 1) * k * ss(lo, lo + .05, y) * ss(hi, hi - .05, y);
    q.x *= m; q.z = z * m - o[2]; t.copy(q.applyQuaternion(w.q).add(w.p));
  }
}
function solve(rig, p) {
  const [x, y, z, rx, ry, rz] = p.root; rig.m[0].set(x, y, z).sub(v3(BONES[0].pos));
  rig.set('root', eul(rx, ry, rz)); rig.set('spine', eul(...p.spine)); rig.set('chest', eul(...p.chest));
  const want = eul(...p.head), need = rig.world('chest').q.clone().invert().multiply(want);
  rig.set('neck', new THREE.Quaternion().slerp(need, .42)); rig.setWorld('head', want);
  const [jaw, el, er, ll, lr, up, ang] = p.face; rig.set('jaw', eul(clamp(jaw, 0, 1.1) * .60));
  const chest = rig.world('chest'), c0 = v3(BONES[ID.chest].pos), turn = eul(0, ry, 0);
  for (const [k, s] of [['l', 1], ['r', -1]]) {
    const ear = s > 0 ? el : er, lid = s > 0 ? ll : lr;
    rig.set(k + 'Ear', eul(-ear * .9, 0, -s * ear * .45)); rig.set(k + 'Lid', eul(clamp(lid, -.45, 1) * 1.12)); rig.set(k + 'Brow', eul(0, 0, s * ang)); rig.m[ID[k + 'Brow']].y = up * .010;
    const h = p[k + 'h'], hs = clamp(h[14]), vec = (i) => new THREE.Vector3(h[i] * s, h[i + 1], h[i + 2]), mixed = (v) => v.clone().lerp(v.clone().applyQuaternion(chest.q), hs);
    const m = vec(0), t = m.clone().lerp(m.clone().sub(c0).applyQuaternion(chest.q).add(chest.p), hs);
    outside(rig, t, hs); rig.reach(k + 'UpperArm', k + 'ForeArm', k + 'Hand', t, mixed(vec(11)), new THREE.Vector3(1, 0, 0), .45);
    rig.setWorld(k + 'Hand', basis(mixed(vec(3)), mixed(vec(6))).multiply(basis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-s, 0, 0)).invert()));
    const g = h[9], pt = h[10]; rig.set(k + 'Fingers', eul(0, 0, -s * g * 1.75)); rig.set(k + 'Index', eul(0, 0, -s * g * (1 - pt) * 1.75)); rig.set(k + 'Thumb', eul(0, -s * g * .75, -s * g * .20));
    const [fx, fy, fz, pitch, yaw, toe, splay] = p[k + 'f'], piv = (pitch < 0 ? HEEL : BALL) - ANKLE[2], cp = Math.cos(pitch), sp = Math.sin(pitch), dz = ANK * sp - piv * cp + piv;
    const a = new THREE.Vector3(s * (fx + Math.sin(yaw) * dz), fy + ANK * cp + piv * sp, fz + Math.cos(yaw) * dz);
    rig.reach(k + 'Thigh', k + 'Shin', k + 'Foot', a, new THREE.Vector3(s * splay, .35, 1).applyQuaternion(turn), new THREE.Vector3(-1, 0, 0));
    rig.setWorld(k + 'Foot', eul(pitch, s * yaw, 0)); rig.set(k + 'Toe', eul(-toe));
  }
  rig.setWorld('tail1', turn.clone().multiply(eul(p.tx[0], p.ty[0], 0))); for (let i = 1; i < 6; i++) rig.set('tail' + (i + 1), eul(p.tx[i], p.ty[i], 0));
}

/** Key poses to motion. Feet lift by themselves whenever they travel; ears and tail arrive late, each joint later than the last. */
function track(keys, dur, loop, lag = .03) {
  let rows = keys.map(([t, p]) => [t, ...flat(p)]);
  if (loop) rows = [...rows.slice(-2).map((r) => [r[0] - 1, ...r.slice(1)]), ...rows, ...rows.slice(0, 2).map((r) => [r[0] + 1, ...r.slice(1)])];
  const f = curve(rows, !loop), at = (t) => f(loop ? t - Math.floor(t) : t), late = (t, k) => (loop ? t - lag * k : t - lag * k * Math.sin(PI * t));
  return (t) => {
    const v = at(t), e = .002, a = at(t - e), b = at(t + e);
    for (const k of ['lf', 'rf']) { const o = AT[k], sp = Math.hypot(b[o] - a[o], b[o + 2] - a[o + 2]) / (2 * e) / dur; v[o + 1] += .038 * (1 - Math.exp(-((sp / .28) ** 2))) * ss(.10, .02, v[o + 1]); }
    const ear = at(late(t, 1.5)); v[AT.face + 1] = ear[AT.face + 1]; v[AT.face + 2] = ear[AT.face + 2];
    for (let i = 0; i < 6; i++) { const q = at(late(t, i + 1)); v[AT.tx + i] = q[AT.tx + i]; v[AT.ty + i] = q[AT.ty + i]; }
    return unflat(v);
  };
}
/** src: key poses [[t, pose], ...] or t => pose. layer(p, t) adds life on top; post(rig, p, t) places loot; spin(t) turns the whole animal. */
function clip(frames, dur, src, { once = false, travel = 0, lag, layer = null, post = null, spin = null } = {}) {
  let get = null; // built on first use
  return { frames, dur, once, travel, pose(t, P) {
    if (!get) get = typeof src === 'function' ? (u) => copy(src(u)) : track(src, dur, !once, lag);
    const p = get(t), rig = new Rig(); if (layer) layer(p, t); solve(rig, p); if (post) post(rig, p, t); rig.flush(P, spin ? spin(t) : 0);
  } };
}

// ───────────────────────── key poses ─────────────────────────
const HANG = H([.180, .330, .030], [-.05, -1, .16], [-1, 0, -.15], { g: .45 });
const ONHIP = H([.170, .372, .010], [-.30, -.80, .50], [-.85, .10, -.50], { g: .75, pole: [1, 0, -.6] });
const TAIL = [-.42, -.05, .34, .48, .42, .30];
const STAND = {
  root: [.010, .280, -.010, .05, .06, .04], spine: [.03, -.03, -.03], chest: [-.07, -.03, -.03], head: [-.03, .04, -.03], face: [0, 0, .05, 0, .06, 0, .06],
  lh: ONHIP, rh: HANG, lf: F(.074, -.008), rf: F(.088, .030, { yaw: .42 }), tx: TAIL, ty: [.10, .12, .14, .10, .02, -.06],
};
const FOUR = {
  root: [0, .207, -.110, 1.30, 0, 0], spine: [.08, 0, 0], chest: [.08, 0, 0], head: [.08, 0, 0], face: [0, .05, .05, .02, .02, 0, 0],
  lh: GH(.080, .145), rh: GH(.084, .160), lf: F(.080, -.110), rf: F(.082, -.128), tx: [-.30, .02, .26, .36, .32, .24], ty: [.05, .08, .10, .10, .06, 0],
};
const SIT = {
  root: [0, .092, -.140, -.10, 0, 0], spine: [.16, 0, 0], chest: [.10, 0, 0], head: [.02, .05, -.04], face: [0, .05, .05, .12, .12, 0, 0],
  lh: H([.100, .375, .115], [-.75, -.55, .35], [-.40, -.10, -.9], { g: .35, pole: [1, -.2, -.3] }), rh: H([.120, .350, .115], [-.55, -.75, .35], [-.55, -.10, -.8], { g: .4, pole: [1, -.2, -.3] }),
  lf: F(.095, .085, { pitch: -.62, yaw: .32, splay: .5 }), rf: F(.100, .070, { pitch: -.55, yaw: .40, splay: .55 }), tx: [-.02, 0, .02, .04, .08, .14], ty: [-.35, -.42, -.42, -.36, -.28, -.20],
};
const HUGL = H([.075, .425, .186], [-1, .12, 0], [0, .1, -1], { g: .22, pole: [1, -.5, -.3] }), HUGR = H([.075, .385, .186], [-1, .12, 0], [0, .1, -1], { g: .22, pole: [1, -.5, -.3] });
const HUG = on(STAND, { root: [0, .278, -.010, -.02, 0, 0], spine: [.02, 0, 0], chest: [-.04, 0, 0], head: [.02, .10, .04], face: [.10, .1, .1, .22, .16, 0, .16], lh: HUGL, rh: HUGR, lf: F(.080, -.004), rf: F(.082, .016, { yaw: .34 }) });

// The bin he hides in: rim at y .95, its front lip at z .24, he stands on the rubbish inside.
const RIMH = (x = .125) => H([x, .967, .185], [-.06, -.22, 1], [0, -1, -.22], { g: .10, pole: [1, -.35, -.5], hs: 0 });
const DOWN = H([.105, .480, .125], [-.05, .95, .25], [0, -.25, 1], { g: .3 });
const PEEK = {
  root: [0, .612, -.030, .12, 0, 0], spine: [.05, 0, 0], chest: [.03, 0, 0], head: [.05, 0, 0], face: [0, 0, 0, -.12, -.12, .3, 0],
  lh: RIMH(), rh: RIMH(), lf: F(.075, .010, { y: .345 }), rf: F(.078, -.010, { y: .345 }), tx: [-.75, -.2, .1, .4, .6, .6], ty: [.3, .3, .3, .3, .3, .3],
};
const HIDDEN = on(PEEK, { root: [0, .155, -.050, .42, 0, 0], spine: [.30, 0, 0], chest: [.20, 0, 0], head: [.22, 0, 0], face: [0, .7, .7, .5, .5, 0, 0], lh: DOWN, rh: DOWN, lf: F(.080, .010), rf: F(.082, -.010), tx: [-.05, 0, .1, .2, .3, .3], ty: [.5, .5, .5, .5, .4, .3] });

// ───────────────────────── life on top ─────────────────────────
/** Breath, tail drift, ear twitches and blinks. Everything here is zero at t = 0 and 1. */
function alive(p, t, { k = 1, breaths = 2, blink = [.22, .81], ears = [[.31, 0], [.345, 0], [.70, 1]] } = {}) {
  const b = Math.sin(TAU * t * breaths), w = Math.sin(TAU * t);
  p.chest[0] -= .022 * b; p.spine[0] += .010 * b; p.root[1] += .0014 * b;
  for (let i = 0; i < 6; i++) { p.ty[i] += k * (.10 * (Math.sin(TAU * t - i * .55) + Math.sin(i * .55)) + .30 * (i / 5) * bell(t - .56 - i * .012, .035) - .22 * (i / 5) * bell(t - .64 - i * .012, .04)); p.tx[i] += k * .035 * (Math.sin(TAU * t * 2 - i * .5) + Math.sin(i * .5)); }
  for (const u of blink) { const q = bell(t - u, .016); p.face[3] += q; p.face[4] += q; }
  for (const [u, s] of ears) p.face[1 + s] += .42 * bell(t - u, .013);
  p.head[1] += .06 * w * k; p.head[2] += .03 * w * k;
}
const wag = (p, t, n, a, lag = .55) => { for (let i = 0; i < 6; i++) p.ty[i] += a * Math.sin(TAU * n * t - i * lag); };
/** Point in a paw's grip. */
const inPaw = (rig, k, along = .055, off = .030) => { const w = rig.world(k + 'Hand'), s = k === 'l' ? 1 : -1; return new THREE.Vector3(-s * off, -along, .004).applyQuaternion(w.q).add(w.p); };
const between = (rig, along, off) => inPaw(rig, 'l', along, off).add(inPaw(rig, 'r', along, off)).multiplyScalar(.5);
const holdLoot = (rig, dy = 0) => { const c = rig.world('chest'); rig.place('loot', v3([0, .428 + dy, .134]).sub(v3(BONES[ID.chest].pos)).applyQuaternion(c.q).add(c.p), c.q.clone().multiply(eul(0, 0, .10))); };

// ───────────────────────── gaits ─────────────────────────
/** One paw, u = 0..1 from touch-down. On the ground it moves back at exactly travelling speed. */
function step(u, { stride, off, lift, strike = 0, push = 0, base = 0 }) {
  u -= Math.floor(u); const w = 1 - off, h = stride * off / 2;
  if (u < off) { const r = off * .56, pitch = u < off * .2 ? base - strike * (1 - u / (off * .2)) ** 2 : u > r ? base + push * ((u - r) / (off - r)) ** 2 : base; return { z: h - stride * u, y: 0, pitch, air: 0 }; }
  const s = (u - off) / w; return { z: herm(-h, h, -stride * w, -stride * w, s), y: lift * Math.sin(PI * s) ** 2, pitch: lerp(base + push, base - strike, ss(0, .92, s)), air: Math.sin(PI * s) ** 2 };
}
const foot = (x, z0, g, o = {}) => F(x, z0 + g.z, { y: g.y, pitch: g.pitch, toe: Math.max(0, g.pitch) * (1 - .8 * g.air), ...o });
const paw = (x, z0, g) => GH(x, z0 + g.z, .10 + 1.0 * g.air, g.y);

function upright(t, G, lh, rh) {
  const w = TAU * t, C = Math.cos(w), S = Math.sin(w - .25), up = -Math.cos(2 * w - .70);
  return {
    root: [G.sway * S, G.y + G.bob * up, -.010, G.lean, -.13 * C, G.roll * S], spine: [.02, .13 * C, -G.roll * .8 * S], chest: [-.04 + .02 * Math.cos(2 * w), .17 * C, -G.shoulders * S],
    head: [-.02 + .025 * Math.cos(2 * w - 1), -.03 * C, .045 * S], face: [0, .06 + .07 * up, .06 + .07 * up, .06, .06, 0, .10], lh: lh(C, S), rh: rh(-C, -S),
    lf: foot(G.track, .004, step(t, G)), rf: foot(G.track, .004, step(t + .5, G)),
    tx: TAIL.map((v, i) => v + .055 * Math.cos(2 * w - 1.2 - i * .6)), ty: TAIL.map((_, i) => -G.tail * Math.sin(w - .7 - i * .5)),
  };
}
const WALK = { stride: .36, off: .60, lift: .034, strike: .32, push: .72, y: .271, bob: .006, sway: .014, roll: .085, shoulders: .10, lean: .06, track: .064, tail: .15 };
const swing = (c, s) => H([.186 + .006 * s, .345 + .012 * Math.abs(c), .035 - .090 * c], [-.08, -1, .18 - .35 * c], [-1, .05, -.25], { g: .55, pole: [1, 0, -.9] });
const CARRYG = { ...WALK, stride: .30, lift: .030, y: .268, roll: .10, lean: -.03, track: .070 };

function sneak(t) {
  const G = { stride: .28, off: .60, lift: .070, base: .42, push: .34, strike: .10 }, w = TAU * t, C = Math.cos(w), S = Math.sin(w - .25), glance = Math.sin(w - .6), y = .62 * Math.tanh(2.4 * glance) / Math.tanh(2.4);
  const arm = (c) => H([.092, .470 + .016 * c, .135 + .022 * c], [-.18, -.62, .75], [-.10, -.75, -.62], { g: .35, pole: [1, -.6, -.4] });
  return {
    root: [.016 * S, .252 + .008 * -Math.cos(2 * w - .7), -.030, .42, -.08 * C, .05 * S], spine: [.14, .06 * C, -.03 * S], chest: [.06, .08 * C, -.03 * S], head: [.10, y, .06 * S], face: [0, .12 + .2 * Math.max(0, -y), .12 + .2 * Math.max(0, y), -.10, -.10, .4, -.05],
    lh: arm(C), rh: arm(-C), lf: foot(.062, -.004, step(t, G), { yaw: .12 }), rf: foot(.062, -.004, step(t + .5, G), { yaw: .12 }), tx: [-.05, -.10, .10, .30, .42, .45].map((v, i) => v + .04 * Math.cos(2 * w - i * .5)), ty: TAIL.map((_, i) => -.10 * Math.sin(w - .7 - i * .5)),
  };
}
function gallop(t) {
  const G = { stride: .78, off: .28, lift: .055, push: .8, strike: .1 }, w = TAU * t, flex = Math.cos(w - .55), bob = Math.sin(2 * w + .3);
  return {
    root: [0, .200 + .012 * bob, -.115, 1.30 + .17 * Math.sin(w + .5), 0, .03 * Math.sin(w)], spine: [.08 + .24 * flex, 0, .02 * Math.sin(w)], chest: [.06 + .16 * flex - .10 * Math.sin(w + .5), 0, 0],
    head: [.05 + .07 * Math.sin(w + 1.2), 0, 0], face: [.12, .55 + .10 * bob, .55 - .10 * bob, 0, 0, .1, .12],
    lf: foot(.070, -.105, step(t - .08, G), { yaw: .10 }), rf: foot(.070, -.105, step(t, G), { yaw: .10 }), lh: paw(.066, .116, step(t - .55, G)), rh: paw(.066, .116, step(t - .45, G)),
    tx: [-.02, .02, .05, .08, .10, .10].map((v, i) => v + .17 * Math.sin(w - .6 - i * .75)), ty: TAIL.map((_, i) => .05 * Math.sin(w - i * .6)),
  };
}
function prowl(t) {
  const G = { stride: .31, off: .66, lift: .034, push: .55, strike: .15 }, w = TAU * t, S = Math.sin(w), C = Math.cos(w);
  return {
    root: [.012 * S, .206 + .004 * Math.cos(2 * w), -.110, 1.30, .05 * C, .08 * S], spine: [.08, 0, .10 * C], chest: [.08 + .02 * Math.cos(2 * w - 1), -.06 * S, .06 * C], head: [.16 + .05 * Math.sin(2 * w), .10 * Math.sin(w - .8), .03 * S], face: [0, .10 + .06 * S, .10 - .06 * S, .10, .10, 0, .10],
    lf: foot(.072, -.115, step(t - .5, G), { yaw: .14 }), rf: foot(.072, -.115, step(t, G), { yaw: .14 }), lh: paw(.072, .130, step(t - .75, G)), rh: paw(.072, .130, step(t - .25, G)),
    tx: [-.34, -.04, .20, .34, .34, .28].map((v, i) => v + .035 * Math.sin(2 * w - i * .6)), ty: TAIL.map((_, i) => -.15 * Math.sin(w - .5 - i * .55)),
  };
}

/** Nose to tail, round and round. The whole animal turns once per loop while his paws hold the ground step by step. */
function chase(t) {
  const N = 4, G = { stride: TAU / N, off: .56, lift: .040, push: .4 }, w = TAU * N * t;
  const arc = (x, z, g) => { const c = Math.cos(g.z), s = Math.sin(g.z); return [x * c + z * s, -x * s + z * c]; };
  const f = (s, x, z, u) => { const g = step(u, G), [X, Z] = arc(x, z, g); return F(s * X, Z, { y: g.y, pitch: g.pitch, toe: g.pitch * (1 - g.air), yaw: .15 + s * g.z }); };
  const h = (s, x, z, u) => { const g = step(u, G), [X, Z] = arc(x, z, g); return GH(s * X, Z, .1 + g.air, g.y); };
  const snap = Math.max(0, Math.sin(TAU * 2 * t)) ** 3;
  return {
    root: [-.050, .212 + .010 * Math.sin(w), -.095, 1.24, .15, 0], spine: [.10, 0, -.42], chest: [.08, 0, -.42], head: [.12 + .06 * Math.sin(w), 1.30 + .22 * snap, -.18], face: [.15 + .75 * snap, .3, .3, -.15, -.15, .4, .05],
    lf: f(1, .030, -.100, t * N), rf: f(-1, -.125, -.100, t * N + .5), lh: h(1, .125, .100, t * N + .25), rh: h(-1, -.025, .135, t * N + .75),
    tx: [.02, .02, .04, .05, .06, .10].map((v, i) => v + .05 * Math.sin(w - i * .7)), ty: [-.62, -.56, -.50, -.44, -.36, -.26].map((v, i) => v + .07 * Math.sin(w - i * .8)),
  };
}

// ───────────────────────── business ─────────────────────────
const LOOKL = on(STAND, { root: [.016, .280, -.010, .04, .16, .05], spine: [.02, .10, -.03], chest: [-.09, .16, -.04], head: [-.10, .95, -.10], face: [0, -.05, .25, -.12, 0, .5, 0] });
const LOOKR = on(STAND, { root: [-.012, .279, -.010, .05, -.10, -.04], spine: [.03, -.10, .03], chest: [-.05, -.18, .05], head: [.04, -.92, .10], face: [0, .25, -.05, .15, .05, 0, .12], ty: [-.08, -.10, -.12, -.08, 0, .06] });
const LOOKUP = on(STAND, { head: [-.42, .25, .10], chest: [-.16, 0, -.02], face: [.10, .1, .1, -.25, -.25, .8, -.1] });

// Hauled up over a rim (its line at y .85, z .10): belly on the edge, feet scrabbling at the side, arms deep in the bin.
function rummage(t) { // the belly lies on the edge, it does not sink into it
  const w = TAU * t, D = 5, d = TAU * D * t, dip = .5 - .5 * Math.cos(w), peep = bell(t - .72, .07), yaw = .25 * Math.sin(w) + .75 * peep;
  const arm = (q) => H([.075 + .030 * Math.sin(q * .5 + 1) ** 2, .715 + .050 * Math.sin(q) - .030 * dip, .235 + .045 * Math.cos(q)], [-.10, -.95, .15 + .45 * Math.cos(q)], [-.25, -.15 - .3 * Math.cos(q), -.9], { g: .45 + .35 * Math.sin(q), pole: [1, .35, -.4], hs: 0 });
  const kick = (q) => { const k = Math.max(0, Math.sin(q)) ** 2; return F(.070, -.060 - .050 * k, { y: .593 + .050 * k, pitch: -.95 + .8 * k, toe: 0, yaw: .15, splay: .5 }); };
  return {
    root: [.010 * Math.sin(d / 2), .895 + .010 * Math.sin(d), -.050 + .010 * dip, 1.22 + .16 * dip - .22 * peep, .06 * Math.sin(w), .07 * Math.sin(2 * w)], spine: [.18 + .10 * dip, 0, .06 * Math.sin(2 * w)], chest: [.16 + .12 * dip - .22 * peep, .10 * Math.sin(d), 0],
    head: [.75 + .30 * dip + .06 * Math.sin(d) - 1.0 * peep, yaw, .08 * Math.sin(2 * w)], face: [.12, .25, .25, .05 - .3 * peep, .05 - .3 * peep, .3 * peep, .12], lh: arm(d), rh: arm(d + PI), lf: kick(3 * w), rf: kick(3 * w + PI),
    tx: [.70, .20, -.05, -.20, -.30, -.10].map((v, i) => v + .10 * Math.sin(2 * w - i * .6)), ty: TAIL.map((_, i) => .20 * Math.sin(2 * w - i * .55)),
  };
}
/** The same bin, but something good lies right at the bottom: head down, both feet in the air, then up for breath on the other side. */
function dive(t) {
  const p = rummage(t), w = TAU * t, deep = ss(.10, .28, t) * ss(.60, .48, t), q = TAU * 6 * t;
  p.root[1] += .012 * deep; p.root[3] += .14 * deep; p.head[1] *= -1; p.head[0] += .12 * deep; p.root[4] *= -1;
  for (const [k, o] of [['lf', 0], ['rf', PI]]) { const kick = Math.sin(q + o); p[k][1] += deep * (.070 + .030 * kick); p[k][2] -= deep * (.070 + .030 * kick); p[k][3] = lerp(p[k][3], .5 + .3 * kick, deep); p[k][5] = Math.max(0, p[k][3]) * .5; }
  for (let i = 0; i < 6; i++) { p.ty[i] += .16 * deep * Math.sin(q / 2 - i * .5); p.tx[i] += .05 * Math.sin(w * 3 - i * .4); }
  return p;
}
// Crouched at a bag: grip, lean back, tug, tug, and nose in again. The bag's skin is at z .27, y .16 to .30.
const BAG = on(FOUR, { root: [0, .165, -.040, .62, 0, 0], spine: [.20, 0, 0], chest: [.10, 0, 0], head: [.42, .10, .05], face: [.05, .2, .2, .08, .08, 0, .20], lf: F(.095, -.010, { yaw: .45, splay: .7 }), rf: F(.100, -.030, { yaw: .5, splay: .7 }), lh: H([.055, .235, .245], [-.35, -.10, 1], [-.85, -.35, -.25], { g: .8, hs: 0, pole: [1, .2, -.4] }), rh: H([.060, .210, .245], [-.35, -.10, 1], [-.85, -.35, -.25], { g: .8, hs: 0, pole: [1, .2, -.4] }), tx: [.05, .1, .2, .3, .3, .2] });
const TUG = on(BAG, { root: [0, .160, -.110, .22, .10, .04], spine: [.08, .06, 0], chest: [-.06, .10, 0], head: [.10, -.12, -.10], face: [.25, .55, .55, .45, .45, 0, .30], lh: H([.050, .255, .165], [-.25, .10, 1], [-.85, -.35, -.25], { g: 1, hs: 0, pole: [1, .2, -.4] }), rh: H([.060, .235, .150], [-.25, .10, 1], [-.85, -.35, -.25], { g: 1, hs: 0, pole: [1, .2, -.4] }), tx: [-.05, 0, .1, .15, .2, .2] });
const NOSEIN = on(BAG, { root: [0, .168, -.030, .85, 0, 0], head: [.80, .22, .10], face: [.2, .3, .3, 0, 0, .2, .1], lh: H([.110, .215, .235], [.1, -.1, 1], [-.95, 0, .1], { g: .6, hs: 0, pole: [1, .2, -.4] }), rh: H([.115, .195, .235], [.1, -.1, 1], [-.95, 0, .1], { g: .6, hs: 0, pole: [1, .2, -.4] }) });

const TOMOUTH = H([.052, .604, .186], [-.42, .72, .20], [-.80, -.20, -.45], { g: .55, pole: [.9, -.6, 0] });
const EAT = on(STAND, { root: [0, .276, -.010, .06, 0, 0], spine: [.06, 0, 0], chest: [.02, 0, 0], head: [.06, 0, 0], face: [.10, .05, .05, .12, .12, .1, 0], lh: TOMOUTH, rh: TOMOUTH });
const chew = (p, t) => { // nibble in bursts, stop dead to check behind him, carry on
  const glance = Math.max(ss(.40, .46, t) * ss(.62, .56, t), ss(.74, .79, t) * ss(.95, .90, t)), left = t < .68, n = 1 - glance;
  p.face[0] += n * (.16 + .16 * Math.sin(TAU * 13 * t)) + glance * .10 * Math.sin(TAU * 7 * t) ** 2; p.head[0] += n * .025 * Math.sin(TAU * 13 * t); p.head[1] += glance * (left ? .85 : -.75); p.head[2] += glance * (left ? -.06 : .08);
  for (const k of ['lh', 'rh']) { p[k][1] -= .050 * glance; p[k][2] -= .010 * glance; } p.face[3] -= .35 * glance; p.face[4] -= .35 * glance; p.face[5] += .5 * glance; alive(p, t, { blink: [.12, .70], ears: [[.43, 0], [.77, 1]] });
};
const WASH = on(STAND, { root: [0, .235, -.020, .34, 0, 0], spine: [.12, 0, 0], chest: [.06, 0, 0], head: [.34, .06, .05], face: [0, .08, .08, .28, .28, 0, 0], lf: F(.088, 0, { yaw: .35, splay: .6 }), rf: F(.090, .010, { yaw: .40, splay: .6 }) });
const rub = (p, t) => {
  const d = TAU * 6 * t, slow = TAU * t, look = bell(t - .62, .07);
  const h = (s, o) => H([.040, .430 + .010 * Math.sin(slow * 2) + s * .012 * Math.sin(d), .175 + s * .020 * Math.cos(d) + o], [-.62, .10, .78], [-.70, s * .45, -.45 + .2 * Math.sin(slow)], { g: .32 + .22 * Math.sin(d + s), pole: [1, -.6, -.2] });
  p.lh = h(1, .006); p.rh = h(-1, -.006); p.head[0] -= .30 * look; p.head[1] += .55 * look; p.face[3] -= .3 * look; p.face[4] -= .3 * look; p.head[2] += .025 * Math.sin(d); alive(p, t, { k: .8, blink: [.18, .86], ears: [[.60, 1], [.33, 0]] });
};
const SCRATCH = on(STAND, { root: [-.012, .272, -.010, .05, .06, -.05], spine: [.04, 0, .08], chest: [-.02, .04, .10], head: [.05, -.12, -.34], face: [.10, .35, 0, .80, .45, -.1, -.1], lh: H([.186, .735, .010], [-.42, .90, .02], [-.90, -.42, 0], { g: .5, pole: [1, -.5, .2] }), rh: HANG });
const scratch = (p, t) => { const k = ss(0, .06, t) * ss(1, .94, t) * (1 - .85 * bell(t - .58, .05)), d = Math.sin(TAU * 10 * t); p.lh[1] += .017 * d * k; p.lh[2] += .008 * d * k; p.lh[9] += .25 * d * k; p.head[2] -= .035 * d * k; p.face[1] += .22 * d * k; p.lf[3] += .16 * (.5 - .5 * Math.cos(TAU * 10 * t)) * k; p.lf[5] = Math.max(0, p.lf[3]); alive(p, t, { k: .7, blink: [], ears: [] }); };

const ALERT = on(STAND, { root: [0, .287, -.008, -.02, 0, 0], spine: [-.05, 0, 0], chest: [-.08, 0, 0], head: [-.10, 0, 0], face: [.05, -.18, -.18, -.40, -.40, 1, -.15], lh: H([.095, .450, .110], [-.15, -.75, .60], [-.10, -.65, -.75], { g: .3, pole: [1, -.5, -.4] }), rh: H([.095, .435, .115], [-.15, -.75, .60], [-.10, -.65, -.75], { g: .3, pole: [1, -.5, -.4] }), tx: [-.10, .25, .45, .40, .15, .05], ty: [0, 0, 0, 0, 0, 0], lf: F(.070, -.004), rf: F(.072, .004) });
const HISS = on(FOUR, { root: [0, .232, -.085, 1.02, 0, 0], spine: [.48, 0, 0], chest: [.34, 0, 0], head: [-.06, 0, .05], face: [.95, 1, 1, .12, .12, -.2, .55], lh: GH(.092, .135, .06), rh: GH(.094, .120, .06), lf: F(.090, -.075, { pitch: .42 }), rf: F(.092, -.095, { pitch: .42 }), tx: [.85, .42, .16, -.05, -.20, -.25], ty: [0, 0, 0, 0, 0, 0] });

const PALMUP = H([.190, .470, .100], [.72, .15, .65], [-.10, 1, .05], { g: .15, pole: [.35, -1, -.5] });
const SHRUG = on(STAND, { root: [0, .272, -.012, .02, 0, 0], spine: [-.03, 0, 0], chest: [-.02, 0, 0], head: [.06, .10, .24], face: [.12, .25, .25, .30, .30, 1, -.35], lh: PALMUP, rh: PALMUP });
const WAVE = on(STAND, { root: [.014, .281, -.010, .02, .04, .05], chest: [-.10, -.06, .06], head: [-.10, -.08, .14], face: [.22, 0, 0, .02, .10, .7, -.05], rh: H([.200, .705, .040], [.12, 1, .05], [0, -.05, 1], { g: .08, pole: [1, -.8, -.3] }) });
const LAUGH = on(STAND, { root: [0, .276, -.018, -.08, .06, 0], spine: [-.05, 0, 0], chest: [-.06, .08, 0], head: [-.20, -.10, .10], face: [.75, .35, .35, .62, .70, .5, -.25], lh: H([.052, .385, .140], [-1, -.05, .05], [0, .05, -1], { g: .2, pole: [1, -.2, -.2] }), rh: H([.115, .540, .215], [-.06, .04, 1], [-.35, -.9, 0], { g: .95, pt: 1, pole: [.8, -.8, -.2] }) });
const STEPT = on(STAND, { root: [-.044, .270, -.010, .05, -.12, -.09], spine: [.02, .10, .10], chest: [-.04, .20, .10], head: [-.04, .16, .12], face: [.12, .1, .1, .35, .35, .4, 0], lf: F(.040, .012, { pitch: .55, yaw: .10 }), rf: F(.112, -.004, { yaw: .25 }), lh: H([.150, .560, .120], [-.35, .75, .45], [-.85, -.2, -.3], { g: .9, pole: [1, -.7, -.2] }), rh: H([.170, .375, .060], [-.15, -.55, .8], [-.95, -.1, -.2], { g: .9, pole: [1, 0, -.8] }), ty: [.26, .24, .18, .10, 0, -.08] });
const MIDSTEP = on(STAND, { root: [0, .262, -.010, .10, 0, 0], spine: [.06, 0, 0], chest: [.02, 0, 0], head: [.08, 0, 0], face: [0, .1, .1, .45, .45, .1, 0], lf: F(.112, -.004, { yaw: .25 }), rf: F(.112, -.004, { yaw: .25 }), lh: H([.150, .455, .125], [-.35, .10, .9], [-.9, -.1, -.2], { g: .9, pole: [1, -.5, -.6] }), rh: H([.150, .455, .125], [-.35, .10, .9], [-.9, -.1, -.2], { g: .9, pole: [1, -.5, -.6] }), ty: [0, 0, 0, 0, 0, 0] });

const CURL = {
  root: [-.050, .108, -.110, 1.42, .10, 0], spine: [.10, 0, -.34], chest: [.22, 0, -.40], head: [.34, .95, -.22], face: [0, .35, .35, 1, 1, 0, 0],
  lh: H([.115, .030, .110], [-.75, -.05, .65], [0, -1, 0], { g: .3, hs: 0, pole: [1, .3, -.6] }), rh: H([-.010, .030, .150], [-.85, -.05, .5], [0, -1, 0], { g: .3, hs: 0, pole: [1, .3, -.6] }),
  lf: F(.050, -.010, { yaw: .5, splay: 1 }), rf: F(.130, -.020, { yaw: .3, splay: 1 }), tx: [-.36, .20, .12, .02, .02, .02], ty: [-.70, -.68, -.56, -.46, -.38, -.30],
};

// ───────────────────────── small habits ─────────────────────────
const BRACE = on(STAND, { root: [0, .258, -.014, .20, 0, 0], spine: [.08, 0, 0], chest: [.04, 0, 0], head: [.12, 0, 0], face: [0, .5, .5, .9, .9, 0, .1], lh: H([.196, .372, .070], [.25, -.85, .45], [-.9, -.3, 0], { g: .15 }), rh: H([.196, .372, .070], [.25, -.85, .45], [-.9, -.3, 0], { g: .15 }), lf: F(.074, -.008, { splay: .5 }), rf: F(.088, .030, { yaw: .42, splay: .5 }), ty: [0, 0, 0, 0, 0, 0] });
const GAPE = on(STAND, { root: [.008, .282, -.016, -.06, .04, .03], spine: [-.05, 0, .04], chest: [-.12, .04, .05], head: [-.36, .10, .14], face: [1, .55, .55, 1, 1, .5, -.1], lh: H([.085, .600, .200], [-.55, .60, -.10], [-.35, -.10, -.93], { g: .25, pole: [1, -.7, 0] }), rh: H([.235, .670, -.005], [.45, .88, -.10], [-.5, .2, .84], { g: .75, pole: [1, -.6, -.4] }), tx: [-.30, .10, .45, .50, .35, .20] });
const ITCHY = on(STAND, { root: [-.006, .276, -.004, -.04, -.04, -.03], spine: [-.04, 0, 0], chest: [-.03, 0, .02], head: [-.02, -.18, -.14], face: [.08, .2, .1, .62, .50, .1, -.15], lh: H([.082, .372, .140], [-.92, -.28, .10], [.05, .08, -1], { g: .45, pole: [1, -.1, -.4] }) });
const BOWDOWN = on(FOUR, { root: [0, .226, -.120, 1.50, 0, 0], spine: [-.02, 0, 0], chest: [.02, 0, 0], head: [-.25, .06, 0], face: [.55, .45, .45, .95, .95, .2, 0], lh: GH(.092, .205), rh: GH(.096, .212), tx: [.55, .35, .10, -.05, -.10, -.10] });
const LEGBACK = on(FOUR, { root: [.012, .212, -.082, 1.22, .04, -.04], head: [-.10, -.10, .05], face: [.10, .1, .1, .55, .55, 0, 0], lf: F(.082, -.305, { y: .012, pitch: 1.0, toe: .7, yaw: .10 }) });

// ───────────────────────── one-shots that travel or carry ─────────────────────────
const OUT = .75; // climbOut ends, and climbIn begins, this far in front of the bin's middle
const PRESS = (x, z = .220) => H([x, .985, z], [.10, -.10, 1], [0, -1, -.1], { g: .25, pole: [.7, .1, -1], hs: 0 });
const LAND = on(STAND, { root: [0, .172, OUT - .030, .55, 0, 0], spine: [.20, 0, 0], chest: [.05, 0, 0], head: [.10, 0, 0], face: [.10, .5, .5, .3, .3, 0, .1], lf: F(.084, OUT - .008, { splay: .7 }), rf: F(.092, OUT + .022, { yaw: .42, splay: .7 }), lh: H([.215, .430, .040], [.35, -.55, .6], [-.5, -.8, 0], { g: .15 }), rh: H([.215, .440, .030], [.35, -.55, .6], [-.5, -.8, 0], { g: .15 }), tx: [.55, .25, .05, -.1, -.1, 0], ty: [0, 0, 0, 0, 0, 0] });
const OUTKEYS = [
  [0, PEEK],
  [.10, on(PEEK, { root: [0, .555, -.050, .10, 0, 0], head: [-.10, 0, 0], face: [0, 0, 0, .1, .1, .2, .25] })],
  [.24, on(PEEK, { root: [0, .930, .010, .50, 0, 0], spine: [.10, 0, 0], head: [.05, 0, 0], face: [.10, .3, .3, .3, .3, 0, .35], lh: PRESS(.145), rh: PRESS(.145), lf: F(.072, -.030, { y: .640, pitch: .5 }), rf: F(.075, -.060, { y: .600, pitch: .6 }), tx: [-.6, -.1, .1, .2, .3, .3], ty: [.2, .2, .1, 0, -.1, -.1] })],
  [.36, on(PEEK, { root: [-.015, 1.110, .070, .95, 0, -.10], spine: [.20, 0, 0], head: [.12, .10, 0], face: [.10, .3, .3, .2, .2, 0, .3], lh: PRESS(.160), rh: PRESS(.155), lf: F(.075, .110, { y: 1.030, pitch: .25, splay: 1 }), rf: F(.070, -.060, { y: .860, pitch: .7, splay: .8 }), tx: [.2, .2, .2, .1, 0, 0], ty: [-.2, -.2, -.1, 0, .1, .1] })],
  [.47, on(PEEK, { root: [0, 1.125, .185, .80, 0, 0], spine: [.20, 0, 0], head: [.10, 0, 0], face: [0, .1, .1, 0, 0, .3, 0], lh: PRESS(.165), rh: PRESS(.165), lf: F(.072, .225, { y: .955, pitch: .15, splay: .9 }), rf: F(.072, .225, { y: .955, pitch: .15, splay: .9 }), tx: [.45, .1, -.1, -.1, 0, .1], ty: [0, 0, 0, 0, 0, 0] })],
  [.56, on(PEEK, { root: [0, 1.105, .200, .72, 0, 0], spine: [.22, 0, 0], head: [.25, 0, 0], face: [0, .1, .1, 0, 0, .1, .2], lh: PRESS(.165), rh: PRESS(.165), lf: F(.072, .225, { y: .955, pitch: .10, splay: .9 }), rf: F(.072, .225, { y: .955, pitch: .10, splay: .9 }), tx: [.65, .15, -.1, -.2, 0, .1], ty: [0, 0, 0, 0, 0, 0] })],
  [.67, on(LAND, { root: [0, 1.180, .490, .25, 0, 0], spine: [-.05, 0, 0], chest: [-.10, 0, 0], head: [.20, 0, 0], face: [.35, .6, .6, -.3, -.3, .8, 0], lf: F(.080, .500, { y: .920, pitch: .55, splay: .6 }), rf: F(.085, .470, { y: .900, pitch: .65, splay: .6 }), lh: H([.240, .640, .020], [.75, .45, .1], [.2, -.95, 0], { g: .05 }), rh: H([.240, .640, .020], [.75, .45, .1], [.2, -.95, 0], { g: .05 }), tx: [.1, .1, .2, .3, .3, .2] })],
  [.76, on(LAND, { root: [0, .620, .660, .16, 0, 0], spine: [0, 0, 0], chest: [-.05, 0, 0], head: [.28, 0, 0], face: [.35, .3, .3, -.3, -.3, .8, 0], lf: F(.080, .700, { y: .330, pitch: .30, toe: 0 }), rf: F(.088, .710, { y: .325, pitch: .30, toe: 0 }), lh: H([.230, .690, .030], [.65, .70, .1], [.3, -.8, .3], { g: .05 }), rh: H([.230, .690, .030], [.65, .70, .1], [.3, -.8, .3], { g: .05 }), tx: [.65, .3, .1, 0, 0, 0] })],
  [.82, on(LAND, { root: [0, .236, OUT - .020, .30, 0, 0] })],
  [.87, LAND],
  [.94, on(STAND, { root: [.004, .286, OUT - .010, 0, .06, .02], chest: [-.12, 0, 0], head: [-.12, .05, -.05], lf: F(.074, OUT - .008), rf: F(.088, OUT + .030, { yaw: .42 }) })],
  [1, shift(STAND, 0, OUT)],
];
// climbIn: he starts at the origin facing the bin; the near lip is at z .51, the middle at .75, the rim at y .95.
const LIP = OUT - .24, HOLD = (x, y = .968) => H([x, y, LIP - .035], [-.05, -.15, 1], [0, -1, -.15], { g: .35, pole: [1, -.4, -.4], hs: 0 });
const INKEYS = [
  [0, STAND],
  [.09, on(STAND, { head: [-.45, .05, 0], face: [.1, -.1, -.1, -.3, -.3, .8, 0] })],
  [.18, on(STAND, { root: [0, .180, -.020, .50, 0, 0], head: [-.45, 0, 0], face: [0, .4, .4, 0, 0, 0, .3], lh: H([.190, .400, -.110], [0, -.7, -.7], [-1, 0, 0], { g: .3 }), rh: H([.190, .400, -.110], [0, -.7, -.7], [-1, 0, 0], { g: .3 }), tx: [.3, .2, .1, .1, .2, .2] })],
  [.28, on(STAND, { root: [0, .560, .250, .10, 0, 0], spine: [0, 0, 0], chest: [-.10, 0, 0], head: [-.35, 0, 0], face: [.2, .3, .3, -.2, -.2, .6, .1], lh: HOLD(.110), rh: HOLD(.110), lf: F(.070, .160, { y: .250, pitch: .9 }), rf: F(.075, .130, { y: .220, pitch: 1 }), tx: [-.8, -.3, 0, .1, .2, .2] })],
  [.37, on(STAND, { root: [0, .575, .345, -.06, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [-.40, 0, 0], face: [.1, .5, .5, .3, .3, 0, .4], lh: HOLD(.115), rh: HOLD(.115), lf: F(.075, .330, { y: .345, pitch: -.5, toe: 0 }), rf: F(.080, .320, { y: .300, pitch: -.4, toe: 0 }), tx: [-1.0, -.1, .3, .4, .4, .3] })],
  [.49, on(STAND, { root: [.010, .900, .395, .45, 0, .08], spine: [.10, 0, 0], chest: [.10, 0, 0], head: [.05, 0, 0], face: [.15, .4, .4, .45, .45, 0, .45], lh: HOLD(.140, .985), rh: HOLD(.140, .985), lf: F(.080, .330, { y: .700, pitch: -.4, toe: 0, splay: .7 }), rf: F(.075, .280, { y: .600, pitch: .4, toe: 0 }), tx: [-.7, 0, .3, .4, .3, .2] })],
  [.59, on(STAND, { root: [0, 1.075, .500, 1.10, 0, 0], spine: [.15, 0, 0], chest: [.10, 0, 0], head: [.45, 0, 0], face: [0, .2, .2, -.1, -.1, .3, 0], lh: HOLD(.150, .985), rh: HOLD(.150, .985), lf: F(.095, .360, { y: .960, pitch: .6, splay: 1 }), rf: F(.090, .340, { y: .940, pitch: .7, splay: 1 }), tx: [.5, .2, 0, 0, .1, .2] })],
  [.71, on(STAND, { root: [0, 1.020, .640, 1.75, 0, 0], spine: [.20, 0, 0], chest: [.15, 0, 0], head: [1.05, 0, 0], face: [.2, .5, .5, 0, 0, .4, 0], lh: H([.110, .800, .110], [0, .95, .2], [0, -.2, 1], { g: .1 }), rh: H([.110, .800, .110], [0, .95, .2], [0, -.2, 1], { g: .1 }), lf: F(.085, .560, { y: 1.130, pitch: 1.3, toe: 0 }), rf: F(.085, .520, { y: 1.080, pitch: 1.3, toe: 0 }), tx: [1.2, .3, .1, -.1, -.2, -.2] })],
  [.86, on(shift(HIDDEN, 0, OUT), { root: [0, .400, .700, 1.05, 0, 0], head: [.70, 0, 0], lf: F(.085, .700, { y: .360, pitch: .6 }), rf: F(.085, .690, { y: .340, pitch: .6 }), tx: [1.15, .15, 0, 0, .1, .1] })],
  [.94, on(shift(HIDDEN, 0, OUT), { root: [0, .135, OUT - .050, .55, 0, 0] })],
  [1, shift(HIDDEN, 0, OUT)],
];
const REACHBACK = on(STAND, { root: [-.015, .205, -.010, .22, -.40, -.05], spine: [.10, -.30, 0], chest: [.05, -.35, .10], head: [.25, -1.05, .05], face: [0, .1, 0, 0, 0, 0, .1], rh: H([.200, .150, -.130], [.10, -1, -.25], [-1, 0, 0], { g: .15, hs: 0 }), lh: H([.180, .400, .120], [.1, -.5, .8], [-.8, -.5, 0], { g: .3 }), lf: F(.074, -.008), rf: F(.088, .030, { yaw: .42 }) });
const GRABBED = on(REACHBACK, { rh: H([.200, .150, -.130], [.10, -1, -.25], [-1, 0, 0], { g: .85, hs: 0 }) });
const WOUND = on(STAND, { root: [-.020, .285, -.030, -.16, -.18, -.08], spine: [-.10, -.14, 0], chest: [-.14, -.26, .10], head: [-.05, .10, .05], face: [.15, .3, .3, 0, 0, .2, .4], rh: H([.185, .700, -.085], [.05, .85, -.55], [0, .5, .85], { g: .8, pole: [1, -.3, -.6] }), lh: H([.150, .520, .190], [0, .1, 1], [-.5, -.85, 0], { g: .3 }), lf: F(.074, -.008), rf: F(.088, .030, { yaw: .42, pitch: .25 }) });
const FLUNG = on(STAND, { root: [.022, .268, .010, .24, .22, .05], spine: [.14, .14, 0], chest: [.14, .28, -.08], head: [-.05, 0, -.05], face: [.35, .5, .5, .1, .1, 0, .45], rh: H([.080, .610, .225], [-.15, .10, 1], [0, -1, .1], { g: .05, pole: [1, -.2, -.6] }), lh: H([.190, .400, -.050], [.2, -.8, -.4], [-1, 0, 0], { g: .4 }), lf: F(.074, -.008), rf: F(.088, .030, { yaw: .42, pitch: .45 }) });
const FOLLOW = on(FLUNG, { root: [.024, .262, .010, .34, .26, .05], rh: H([.020, .400, .200], [-.45, -.75, .4], [-.4, -.2, -.9], { g: .2, pole: [1, -.1, -.4] }), face: [.20, .2, .2, .1, .1, .5, .1] });

const SNATCH = on(STAND, { root: [0, .205, .030, .72, 0, 0], spine: [.18, 0, 0], chest: [.05, 0, 0], head: [.20, 0, 0], face: [.10, .4, .4, -.1, -.1, .2, .3], lf: F(.090, -.004, { pitch: .15, splay: .5 }), rf: F(.092, .050, { yaw: .34, splay: .5 }), lh: H([.066, .300, .330], [-.35, -.15, .9], [-.95, 0, -.25], { g: .15, hs: 0 }), rh: H([.066, .290, .330], [-.35, -.15, .9], [-.95, 0, -.25], { g: .15, hs: 0 }), tx: [.35, .2, .1, .1, .2, .2] });
const GOTIT = on(SNATCH, { lh: H([.058, .300, .325], [-.45, -.15, .85], [-.95, 0, -.35], { g: .4, hs: 0 }), rh: H([.058, .290, .325], [-.45, -.15, .85], [-.95, 0, -.35], { g: .4, hs: 0 }) });

// ───────────────────────── the clips ─────────────────────────
const LIFE = (o) => (p, t) => alive(p, t, o);
const CLIPS = {
  stand: clip(64, 5.2, () => STAND, { layer: LIFE() }),
  look: clip(64, 5.6, [[0, STAND], [.10, LOOKL], [.27, LOOKL], [.38, LOOKR], [.56, LOOKR], [.66, LOOKUP], [.80, LOOKUP], [.92, STAND]], { layer: LIFE({ k: .6, blink: [.09, .37, .90] }) }),
  walk: clip(32, .66, (t) => upright(t, WALK, swing, swing), { travel: WALK.stride }),
  sneak: clip(48, 1.5, sneak, { travel: .28 }),
  scurry: clip(24, .40, gallop, { travel: .78 }),
  prowl: clip(36, .90, prowl, { travel: .31 }),
  stand4: clip(56, 4.4, () => FOUR, { layer(p, t) { // nose to the ground, up into the wind, back
    const low = ss(.06, .16, t) * ss(.46, .36, t), high = ss(.50, .62, t) * ss(.92, .82, t), sniff = (low + high) * Math.sin(TAU * 16 * t);
    p.head[0] += .55 * low - .42 * high + .035 * sniff; p.head[1] += .35 * low * Math.sin(TAU * 3 * t) + .45 * high * Math.sin(TAU * (t - .5)); p.chest[0] += .10 * low - .12 * high; p.root[3] -= .06 * high; p.face[0] += .05 * Math.abs(sniff); p.face[3] += .2 * high; p.face[4] += .2 * high; alive(p, t, { blink: [.26, .71] });
  } }),
  toFours: clip(28, .70, [[0, STAND], [.18, on(STAND, { root: [0, .270, -.020, -.02, 0, 0], head: [.15, 0, 0] })], [.55, on(FOUR, { root: [0, .205, -.075, .95, 0, 0], spine: [.16, 0, 0], lh: GH(.080, .145, .5, .06), rh: GH(.084, .160, .5, .07), lf: F(.077, -.050), rf: F(.085, -.050, { yaw: .32 }) })], [.74, on(FOUR, { root: [0, .190, -.105, 1.36, 0, 0], head: [.20, 0, 0], face: [0, .3, .3, .3, .3, 0, 0] })], [1, FOUR]], { once: true }),
  toUpright: clip(28, .75, [[0, FOUR], [.18, on(FOUR, { root: [0, .180, -.120, 1.26, 0, 0], head: [-.10, 0, 0] })], [.48, on(STAND, { root: [0, .235, -.050, .50, 0, 0], head: [-.05, 0, 0], lh: H([.150, .400, .110], [0, -.7, .6], [-.8, -.4, 0], { g: .3 }), lf: F(.077, -.055), rf: F(.085, -.050) })], [.74, on(STAND, { root: [.004, .287, -.008, -.06, .03, .02], chest: [-.14, 0, 0], head: [-.12, .04, -.03], face: [0, -.1, -.1, 0, 0, .3, 0] })], [1, STAND]], { once: true }),
  rummage: clip(64, 2.8, rummage),
  digBag: clip(56, 2.4, [[0, BAG], [.14, TUG], [.24, BAG], [.38, TUG], [.45, mirror(TUG)], [.54, BAG], [.64, NOSEIN], [.86, NOSEIN]], { layer(p, t) {
    const dig = ss(.60, .68, t) * ss(.92, .84, t), d = TAU * 10 * t; p.lh[2] += .024 * dig * Math.sin(d); p.rh[2] -= .024 * dig * Math.sin(d); p.lh[1] += .016 * dig * Math.cos(d); p.rh[1] -= .016 * dig * Math.cos(d); p.head[2] += .06 * dig * Math.sin(d / 2); p.head[0] += .05 * dig * Math.sin(d); wag(p, t, 3, .13);
  } }),
  eat: clip(64, 3.6, () => EAT, { layer: chew, post(rig) { const c = between(rig, .060, .012); rig.place('snack', c, rig.world('chest').q); } }),
  washHands: clip(60, 2.6, () => WASH, { layer: rub }),
  scratchEar: clip(64, 2.4, () => SCRATCH, { layer: scratch }),
  alert: clip(56, 3.4, [[0, ALERT], [.20, ALERT], [.26, on(ALERT, { head: [-.12, .85, -.08], chest: [-.09, .16, 0], face: [.05, -.2, .1, -.40, -.40, 1, -.1] })], [.46, on(ALERT, { head: [-.12, .85, -.08], chest: [-.09, .16, 0], face: [.05, -.2, .1, -.40, -.40, 1, -.1] })], [.53, on(ALERT, { head: [-.08, -.90, .08], chest: [-.09, -.18, 0], face: [.05, .1, -.2, -.40, -.40, 1, -.1] })], [.76, on(ALERT, { head: [-.16, -.90, .14], chest: [-.09, -.18, 0], face: [.05, .1, -.2, -.40, -.40, 1, -.1] })], [.86, ALERT]], { layer(p, t) { p.tx[4] += .10 * Math.sin(TAU * 9 * t); p.tx[5] += .16 * Math.sin(TAU * 9 * t - .6); p.chest[0] -= .012 * Math.sin(TAU * 5 * t); } }),
  hiss: clip(40, 1.6, () => HISS, { layer(p, t) {
    const lunge = bell(t - .45, .13), q = Math.sin(TAU * 12 * t); p.root[2] += .035 * lunge; p.root[3] += .10 * lunge; p.head[0] += .10 * lunge + .015 * q; p.face[0] += .15 * lunge - .25 * bell(t - .06, .07) - .25 * bell(t - 1.06, .07); p.root[0] += .0025 * q; p.head[2] += .05 * Math.sin(TAU * t); for (let i = 1; i < 6; i++) p.ty[i] += .055 * Math.sin(TAU * 8 * t - i * .8);
  } }),
  shrug: clip(40, 1.7, [[0, STAND], [.14, on(STAND, { root: [0, .264, -.010, .08, 0, 0], head: [.12, 0, 0], face: [0, .1, .1, .5, .5, 0, 0] })], [.34, SHRUG], [.42, on(SHRUG, { root: [0, .276, -.012, .0, 0, 0] })], [.68, on(SHRUG, { root: [0, .274, -.012, .02, 0, 0], head: [.04, .06, .28] })], [.86, on(STAND, { root: [.008, .276, -.010, .06, .05, .03], face: [0, .1, .1, .3, .3, 0, .1] })], [1, STAND]], { once: true, layer(p, t) { const k = ss(.18, .36, t) * ss(.82, .66, t); p.lh[1] += .018 * k; p.rh[1] += .018 * k; } }),
  wave: clip(48, 2.1, [[0, STAND], [.10, on(STAND, { root: [.012, .274, -.010, .07, .06, .04] })], [.26, WAVE], [.76, WAVE], [.90, on(STAND, { root: [.010, .277, -.010, .06, .06, .04] })], [1, STAND]], { once: true, layer(p, t) { const k = ss(.20, .30, t) * ss(.82, .72, t), d = Math.sin(TAU * 6 * t); p.rh[0] += .024 * d * k; p.rh[3] += .42 * d * k; p.chest[2] -= .03 * d * k; for (let i = 0; i < 6; i++) p.ty[i] += .09 * k * Math.sin(TAU * 3 * t - i * .5); } }),
  laugh: clip(56, 2.2, () => LAUGH, { layer(p, t) {
    const d = TAU * 9 * t, h = Math.sin(d), fold = .5 - .5 * Math.cos(TAU * t); p.root[1] += .005 * h; p.chest[0] += .05 * h + .20 * fold; p.spine[0] += .14 * fold; p.root[1] -= .012 * fold; p.head[0] += .30 * fold - .05 * Math.sin(d - .8); p.head[2] += .08 * Math.sin(TAU * 2 * t); p.face[0] += .18 * h - .15 * fold; p.face[3] += .20 * fold; p.face[4] += .20 * fold; p.rh[1] += .012 * Math.sin(d - .5); p.rh[3] += .10 * Math.sin(TAU * 2 * t); wag(p, t, 2, .14);
  } }),
  dance: clip(56, 1.92, [[0, STEPT], [.25, MIDSTEP], [.50, mirror(STEPT)], [.75, MIDSTEP]], { layer(p, t) { const b = Math.cos(TAU * 4 * t); p.root[1] += .006 * b; p.head[0] -= .10 * Math.cos(TAU * 4 * t - .7); p.lh[1] += .014 * b; p.rh[1] += .014 * b; for (let i = 0; i < 6; i++) p.tx[i] += .08 * Math.cos(TAU * 4 * t - .8 - i * .6); } }),
  chaseTail: clip(64, 1.5, chase, { spin: (t) => TAU * t }),
  sit: clip(56, 5.0, () => SIT, { layer(p, t) { alive(p, t, { k: .7, blink: [.30, .36, .78] }); const u = ss(.42, .54, t) * ss(.92, .78, t); p.head[1] -= .55 * u; p.head[0] -= .12 * u; p.lf[3] += .12 * Math.sin(TAU * 4 * t); } }),
  sitDown: clip(32, 1.0, [[0, STAND], [.15, on(STAND, { head: [.20, .50, 0], chest: [-.05, .12, 0] })], [.50, on(STAND, { root: [0, .185, -.090, .50, 0, 0], spine: [.16, 0, 0], head: [.10, .20, 0], lh: H([.205, .420, .060], [.2, -.7, .6], [-.7, -.6, 0], { g: .15 }), rh: H([.205, .420, .060], [.2, -.7, .6], [-.7, -.6, 0], { g: .15 }), lf: F(.078, .010, { splay: .5 }), rf: F(.092, .035, { yaw: .42, splay: .5 }), tx: [.25, .1, .05, .1, .1, .1], ty: [-.1, -.15, -.2, -.2, -.1, -.1] })], [.74, on(SIT, { root: [0, .084, -.140, -.20, 0, 0], head: [.16, .05, 0], face: [.15, .4, .4, .6, .6, 0, 0], lf: F(.095, .085, { pitch: -.85, yaw: .32, splay: .5 }), rf: F(.100, .070, { pitch: -.80, yaw: .40, splay: .55 }) })], [1, SIT]], { once: true, lag: .02 }),
  standUp: clip(32, 1.0, [[0, SIT], [.16, on(SIT, { root: [0, .090, -.145, -.24, 0, 0], head: [-.05, 0, 0], lh: H([.170, .420, .160], [0, -.2, 1], [-.6, -.7, 0], { g: .3 }), rh: H([.170, .420, .160], [0, -.2, 1], [-.6, -.7, 0], { g: .3 }) })], [.44, on(STAND, { root: [0, .150, -.070, .72, 0, 0], spine: [.18, 0, 0], head: [.05, 0, 0], face: [.05, .3, .3, .4, .4, 0, .2], lh: H([.170, .420, .170], [0, -.3, 1], [-.6, -.7, 0], { g: .3 }), rh: H([.170, .420, .170], [0, -.3, 1], [-.6, -.7, 0], { g: .3 }), lf: F(.080, .020, { splay: .6 }), rf: F(.092, .034, { yaw: .42, splay: .6 }), tx: [.3, .1, .1, .1, .1, .1], ty: [-.1, -.1, -.1, -.1, 0, 0] })], [.76, on(STAND, { root: [.006, .287, -.006, -.05, .04, .02], chest: [-.14, 0, 0], head: [-.12, .04, 0] })], [1, STAND]], { once: true, lag: .02 }),
  sleep: clip(48, 4.8, () => CURL, { layer(p, t) { const b = .5 - .5 * Math.cos(TAU * t); p.spine[0] += .045 * b; p.root[1] += .005 * b; p.chest[0] -= .030 * b; p.head[0] -= .025 * b; p.face[0] += .06 * b; p.face[1] += .35 * bell(t - .62, .014) + .3 * bell(t - .67, .014); p.ty[5] -= .22 * bell(t - .35, .05); p.ty[4] -= .10 * bell(t - .34, .05); } }),
  peek: clip(64, 5.0, [
    [0, PEEK], [.08, on(PEEK, { head: [.02, .85, -.10], face: [0, -.1, .2, -.2, 0, .5, .1] })], [.22, on(PEEK, { head: [.02, .85, -.10], face: [0, -.1, .2, -.2, 0, .5, .1] })], [.30, on(PEEK, { head: [.02, -.85, .12], face: [0, .2, -.1, 0, -.2, .4, .1] })], [.43, on(PEEK, { head: [.02, -.85, .12], face: [0, .2, -.1, 0, -.2, .4, .1] })],
    [.50, on(PEEK, { root: [0, .492, -.040, .10, 0, 0], head: [.02, 0, 0], face: [0, .75, .75, -.2, -.2, .2, .1] })], [.60, on(PEEK, { root: [0, .492, -.040, .10, 0, 0], head: [.02, .30, 0], face: [0, .75, .75, -.2, -.2, .2, .1] })], [.67, on(HIDDEN, { root: [0, .240, -.050, .30, 0, 0] })], [.80, on(HIDDEN, { root: [0, .230, -.050, .32, 0, 0] })], [.90, on(PEEK, { root: [0, .640, -.030, .06, 0, 0], head: [-.08, 0, 0], face: [.1, -.2, -.2, -.4, -.4, 1, 0] })],
  ], { lag: .015 }),
  popUp: clip(28, .70, [[0, HIDDEN], [.22, on(HIDDEN, { root: [0, .135, -.050, .48, 0, 0] })], [.58, on(PEEK, { root: [0, .650, -.030, .04, 0, 0], head: [-.12, 0, 0], face: [.25, -.2, -.2, -.45, -.45, 1, 0] })], [.78, on(PEEK, { root: [0, .598, -.030, .14, 0, 0], head: [.10, 0, 0] })], [1, PEEK]], { once: true, lag: .02 }),
  climbOut: clip(60, 2.1, OUTKEYS, { once: true, travel: OUT, lag: .012 }),
  climbIn: clip(60, 2.2, INKEYS, { once: true, travel: OUT, lag: .012 }),
  throw: clip(48, 1.7, [[0, STAND], [.18, REACHBACK], [.28, GRABBED], [.44, WOUND], [.50, on(WOUND, { root: [-.026, .286, -.036, -.20, -.22, -.08] })], [.60, FLUNG], [.70, FOLLOW], [.80, FOLLOW], [1, STAND]], { once: true, lag: .02, post(rig, p, t) {
    if (t < .27) return; if (t < .575) { rig.place('loot', inPaw(rig, 'r', .070, .046), rig.world('rHand').q.clone().multiply(eul(0, 0, PI))); return; }
    const s = (t - .575) * 1.7, y = .68 + 1.5 * s - 4.9 * s * s; if (y > -.12) rig.place('loot', v3([-.07 + .10 * s, y, .24 + 3.2 * s]), eul(9 * s, 0, 2 * s)); // it reaches the ground about 2 m ahead, sinks and is gone
  } }),
  steal: clip(44, 1.4, [[0, STAND], [.14, on(STAND, { head: [0, .80, -.05], root: [.004, .272, -.020, .02, .06, .02], face: [0, 0, .2, .3, .3, 0, .25] })], [.34, SNATCH], [.42, GOTIT], [.60, on(HUG, { root: [0, .284, -.035, -.16, 0, 0], head: [-.05, 0, 0], face: [.25, .4, .4, -.2, -.2, .7, .1] })], [.74, on(HUG, { head: [.05, -.80, .06], face: [.10, .3, 0, -.1, -.1, .3, .2] })], [.86, on(HUG, { head: [.05, -.80, .06], face: [.10, .3, 0, -.1, -.1, .3, .2] })], [1, HUG]], { once: true, lag: .02, post(rig, p, t) {
    if (t < .38) return; const c = rig.world('chest'), a = between(rig, .050, .010), h = v3([0, .428, .134]).sub(v3(BONES[ID.chest].pos)).applyQuaternion(c.q).add(c.p); rig.place('loot', a.lerp(h, ss(.42, .58, t)), c.q.clone().multiply(eul(0, 0, .10)));
  } }),
  carry: clip(32, .62, (t) => { const p = upright(t, CARRYG, () => HUGL, () => HUGR); p.head = [.02, .28 * Math.sin(TAU * t), .05 * Math.sin(TAU * t - .4)]; p.face = [.08, .15, .15, .10, .10, .1, .15]; return p; }, { travel: CARRYG.stride, post: (rig) => holdLoot(rig) }),
  // Added later; everything above keeps its place.
  rummageB: clip(72, 3.2, dive),
  shake: clip(56, 1.3, [[0, STAND], [.16, BRACE], [.80, BRACE], [1, STAND]], { once: true, lag: .01, layer(p, t) { // wet dog, from the ears down to the tail
    const at = (d) => ss(.12 + d, .26 + d, t) * ss(.86, .66 + d, t), w = TAU * 11 * t; p.head[2] += .42 * at(0) * Math.sin(w); p.head[1] += .10 * at(0) * Math.sin(w + 1); p.chest[1] += .16 * at(.04) * Math.sin(w - .7); p.spine[1] += .10 * at(.06) * Math.sin(w - 1.2); p.root[4] += .07 * at(.08) * Math.sin(w - 1.7);
    p.face[1] += .35 * at(0) * Math.sin(w - .8); p.face[2] -= .35 * at(0) * Math.sin(w - .8); p.lh[2] += .012 * at(.05) * Math.sin(w - 1); p.rh[2] -= .012 * at(.05) * Math.sin(w - 1); for (let i = 0; i < 6; i++) p.ty[i] += .16 * at(.08) * Math.sin(w - 2 - i * .7);
  } }),
  yawn: clip(56, 3.0, [[0, STAND], [.14, on(STAND, { head: [.10, 0, -.04], face: [.10, .1, .1, .45, .45, 0, 0] })], [.38, GAPE], [.60, on(GAPE, { head: [-.42, .06, .18], root: [.010, .287, -.020, -.09, .04, .04] })], [.76, on(STAND, { head: [.12, 0, .04], face: [.10, .2, .2, .7, .7, 0, 0] })], [.86, on(STAND, { head: [.02, 0, 0], face: [.18, .1, .1, .25, .25, 0, 0] })], [1, STAND]], { once: true, layer(p, t) { const k = ss(.36, .46, t) * ss(.64, .54, t), q = Math.sin(TAU * 14 * t); p.rh[0] += .003 * k * q; p.head[2] += .010 * k * q; p.face[0] -= .10 * bell(t - .84, .02) - .10 * bell(t - .89, .02); } }),
  scratchBelly: clip(64, 2.6, () => ITCHY, { layer(p, t) { const k = 1 - .9 * bell(t - .52, .07), d = Math.sin(TAU * 8 * t); p.lh[1] += .016 * d * k; p.lh[0] += .010 * Math.sin(TAU * 2 * t); p.lh[9] += .22 * d * k; p.head[2] += .05 * Math.sin(TAU * t); p.head[0] -= .10 * bell(t - .52, .07); p.face[3] -= .3 * bell(t - .52, .07); p.face[4] -= .3 * bell(t - .52, .07); alive(p, t, { k: .7, blink: [.80], ears: [[.51, 0]] }); } }),
  stretch: clip(56, 2.6, [[0, FOUR], [.12, on(FOUR, { root: [0, .200, -.112, 1.32, 0, 0], head: [.12, 0, 0], lh: GH(.086, .175, .4, .02) })], [.32, BOWDOWN], [.48, on(BOWDOWN, { head: [-.32, -.05, 0] })], [.62, on(FOUR, { root: [.004, .208, -.098, 1.28, 0, 0], head: [.05, 0, 0] })], [.74, LEGBACK], [.84, LEGBACK], [1, FOUR]], { once: true, lag: .02 }),
};

export const RACCOONS = Object.fromEntries(Object.entries(KIND).map(([name, K]) => [name, { bones: BONES, build: (lod) => build(K, lod), stride: WALK.stride, clips: CLIPS, cap: 24 }]));
