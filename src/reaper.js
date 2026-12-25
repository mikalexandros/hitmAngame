// THE REAPER. A man in a Halloween costume, four outfits on one skeleton and one set of movements.
// Same conventions as people.js: soles on y = 0, facing +z, +x is his left. The scythe never leaves his right hand.
import * as THREE from 'three';
import { PAL } from './style.js';
import { Builder, ring, mix } from './kit.js';

// ───────────────────────── small maths ─────────────────────────
const PI = Math.PI, TAU = PI * 2, HALF = PI / 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const smax = (a, b, k = .05) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;
const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const herm = (a, b, ta, tb, s) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };

/** Smooth curve through rows [t, v0, v1, ...] with no overshoot. rest = true eases in and out at both ends. */
function curve(K, rest = false) {
  const n = K.length, m = K[0].length - 1, D = [], M = [];
  for (let i = 0; i < n - 1; i++) D.push(Array.from({ length: m }, (_, c) => (K[i + 1][c + 1] - K[i][c + 1]) / (K[i + 1][0] - K[i][0])));
  for (let i = 0; i < n; i++) M.push(Array.from({ length: m }, (_, c) => {
    if (i === 0) return rest ? 0 : D[0][c]; if (i === n - 1) return rest ? 0 : D[n - 2][c];
    const a = D[i - 1][c], b = D[i][c]; return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }));
  return (t) => {
    if (t <= K[0][0]) return K[0].slice(1); if (t >= K[n - 1][0]) return K[n - 1].slice(1);
    let i = 0; while (t > K[i + 1][0]) i++;
    const h = K[i + 1][0] - K[i][0], s = (t - K[i][0]) / h, o = [];
    for (let c = 0; c < m; c++) o.push(herm(K[i][c + 1], K[i + 1][c + 1], h * M[i][c], h * M[i + 1][c], s));
    return o;
  };
}
const every = (a, k) => a.filter((_, i) => i % k === 0 || i === a.length - 1);
const taper = (a) => (t) => a[Math.round(t * (a.length - 1))];

// ───────────────────────── measurements ─────────────────────────
const D = {
  hipX: .092, hipY: .985, kneeY: .530, ankleY: .088, heel: -.068, ball: .105, belt: 1.100,
  shoulder: [.198, 1.505, -.008], elbow: [.268, 1.200, -.012], wrist: [.315, .935, .020], sleeveY: 1.135,
  chinY: 1.625, headZ: .012, headS: 1.03,
};
const THIGH = D.hipY - D.kneeY, SHIN = D.kneeY - D.ankleY;
const GRIP = [.020, -.082, 0]; // where the snath runs through the right fist, from the wrist
const SNATH = 1.16; // from the right hand down to the foot of the snath
const bowAt = (y) => .04 * Math.sin(2.6 * y); // the snath's gentle S

const ROBE = curve([ // y, half width, front, back, squareness
  [.060, .292, .264, -.288, 2.2], [.300, .268, .238, -.262, 2.2], [.600, .238, .205, -.228, 2.2], [.850, .212, .178, -.196, 2.2], [.985, .200, .164, -.180, 2.2], [1.100, .182, .148, -.157, 2.2], [1.170, .196, .160, -.162, 2.3],
  [1.300, .211, .160, -.164, 2.4], [1.400, .217, .150, -.162, 2.5], [1.450, .220, .139, -.158, 2.5], [1.485, .216, .124, -.150, 2.4], [1.520, .205, .107, -.136, 2.3], [1.550, .172, .093, -.118, 2.2], [1.572, .122, .083, -.104, 2.1], [1.590, .078, .073, -.092, 2],
]);
const Z0 = -.004;
/** Robe surface: angle 0 is his left, 90 degrees the front. Heavy pipes of cloth fall from the belt and only ever add to the body. */
function robe(a, y) {
  const [w, zf, zb, pw] = ROBE(y), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, q = a - HALF;
  const fall = ss(1.095, 1.03, y) * lerp(.30, 1, ss(1.03, .30, y));
  const f = fall * (.028 * (.5 + .5 * Math.cos(9 * q + .7 * Math.sin(3 * q) + .8)) ** 1.3 + .013 * (.5 + .5 * Math.cos(5 * q + 2.1))) + .008 * (.5 + .5 * Math.cos(9 * q + .8)) * bell(y - 1.165, .045);
  return [spow(c, e) * (w + f), y, Z0 + spow(s, e) * ((s > 0 ? zf - Z0 : Z0 - zb) + f)];
}

// ───────────────────────── skeleton ─────────────────────────
const PANELS = Array.from({ length: 8 }, (_, i) => 'robe' + i); // eight cloth bones round the hips, 45 degrees apart, from his left over the front
const BONES = [
  { name: 'root', parent: null, pos: [0, 1.000, 0] }, { name: 'spine', parent: 'root', pos: [0, 1.110, -.012] }, { name: 'chest', parent: 'spine', pos: [0, 1.300, -.016] },
  { name: 'neck', parent: 'chest', pos: [0, 1.555, -.018] }, { name: 'head', parent: 'neck', pos: [0, 1.640, -.006] }, { name: 'mask', parent: 'head', pos: [0, 1.720, .010] },
  { name: 'jaw', parent: 'mask', pos: [0, 1.700, -.010] }, { name: 'hood', parent: 'head', pos: [0, 1.900, -.080] },
];
for (const [p, s] of [['l', 1], ['r', -1]]) {
  const m = (v) => [v[0] * s, v[1], v[2]], k = (D.elbow[1] - D.sleeveY) / (D.elbow[1] - D.wrist[1]);
  BONES.push({ name: p + 'UpperArm', parent: 'chest', pos: m(D.shoulder) }, { name: p + 'ForeArm', parent: p + 'UpperArm', pos: m(D.elbow) },
    { name: p + 'Sleeve', parent: p + 'ForeArm', pos: m(add(D.elbow, sub(D.wrist, D.elbow), k)) }, { name: p + 'Hand', parent: p + 'ForeArm', pos: m(D.wrist) },
    { name: p + 'Thigh', parent: 'root', pos: [s * D.hipX, D.hipY, 0] }, { name: p + 'Shin', parent: p + 'Thigh', pos: [s * D.hipX, D.kneeY, 0] }, { name: p + 'Foot', parent: p + 'Shin', pos: [s * D.hipX, D.ankleY, 0] }, { name: p + 'Toe', parent: p + 'Foot', pos: [s * D.hipX, .014, D.ball] });
}
const KNUCKLE = -.078, MIDJOINT = -.121; // finger hinges below the wrist
const W0 = D.wrist, RW = [-W0[0], W0[1], W0[2]], GP = add(RW, GRIP);
BONES.push(
  { name: 'lIndex', parent: 'lHand', pos: add(W0, [0, KNUCKLE, .030]) }, { name: 'lIndexTip', parent: 'lIndex', pos: add(W0, [-.003, MIDJOINT, .030]) },
  { name: 'lFingers', parent: 'lHand', pos: add(W0, [0, KNUCKLE, -.008]) }, { name: 'lFingersTip', parent: 'lFingers', pos: add(W0, [-.003, MIDJOINT, -.008]) },
  { name: 'lThumb', parent: 'lHand', pos: add(W0, [-.006, -.018, .026]) }, { name: 'scythe', parent: 'rHand', pos: GP },
);
PANELS.forEach((name, i) => { const a = i * PI / 4, [w, zf, zb] = ROBE(D.hipY); BONES.push({ name, parent: 'root', pos: [Math.cos(a) * w, D.hipY, Z0 + Math.sin(a) * (Math.sin(a) > 0 ? zf - Z0 : Z0 - zb)] }); });
const IX = Object.fromEntries(BONES.map((b, i) => [b.name, i]));

// ───────────────────────── skinning ─────────────────────────
const only = (n) => () => [IX[n], 1, 0, 0], pair = (a, b, t) => [IX[a], 1 - t, IX[b], t];
const SKIN = {
  robe: (x, y, z) => {
    if (y >= D.hipY) return y < 1.205 ? pair('root', 'spine', ss(1.05, 1.17, y)) : pair('spine', 'chest', ss(1.23, 1.37, y));
    const t = (Math.atan2((z - Z0) / .20, x / .235) / (PI / 4) + 8) % 8, i = Math.floor(t) % 8; return pair(PANELS[i], PANELS[(i + 1) % 8], ss(.05, .95, t - Math.floor(t)));
  },
  neck: (x, y) => (y < 1.600 ? pair('chest', 'neck', ss(1.52, 1.575, y)) : pair('neck', 'head', ss(1.600, 1.640, y))),
  hood: (x, y, z) => {
    const tail = Math.max(ss(1.925, 1.985, y) * .7, ss(-.105, -.195, z)); if (tail > .01) return pair('head', 'hood', tail);
    return y < 1.60 ? pair('chest', 'neck', ss(1.545, 1.60, y)) : pair('neck', 'head', ss(1.60, 1.665, y));
  },
  mask: (x, y, z) => pair('mask', 'jaw', ss(D.chinY + .049, D.chinY + .041, y) * ss(-.03, .02, z)),
  sleeve: (s) => (x, y) => {
    const p = s > 0 ? 'l' : 'r';
    if (y > 1.36) return pair('chest', p + 'UpperArm', .35 + .65 * ss(1.56, 1.43, y));
    if (y > 1.155) return pair(p + 'UpperArm', p + 'ForeArm', ss(1.26, 1.155, y));
    return pair(p + 'ForeArm', p + 'Sleeve', ss(1.155, 1.03, y));
  },
  wrist: (s) => (x, y) => pair(s > 0 ? 'lForeArm' : 'rForeArm', s > 0 ? 'lHand' : 'rHand', ss(W0[1] + .040, W0[1] + .005, y)),
  leg: (s) => (x, y) => pair(s > 0 ? 'lThigh' : 'rThigh', s > 0 ? 'lShin' : 'rShin', ss(D.kneeY + .07, D.kneeY - .07, y)),
  shoe: (s) => (x, y, z) => pair(s > 0 ? 'lFoot' : 'rFoot', s > 0 ? 'lToe' : 'rToe', ss(D.ball - .020, D.ball + .018, z)),
  finger: (a, b) => (x, y) => pair(a, b, ss(W0[1] + MIDJOINT + .008, W0[1] + MIDJOINT - .008, y)),
};

// ───────────────────────── rubber skull ─────────────────────────
// Skull units: chin at 0, crown at .2355. Rows: height at the front, height at the back, half width, front, back, squareness.
const SKULL = curve([
  [-.004, .058, .038, .080, -.058, 1.9], [.015, .070, .049, .089, -.072, 2.1], [.030, .078, .0535, .088, -.080, 2.1], [.050, .090, .0565, .086, -.086, 2.1], [.070, .100, .0620, .085, -.091, 2.1], [.090, .112, .0730, .086, -.096, 2.1], [.105, .121, .0740, .087, -.098, 2.2],
  [.125, .133, .0690, .088, -.100, 2.3], [.145, .150, .0735, .0915, -.101, 2.2], [.170, .171, .0795, .092, -.101, 2.2], [.195, .195, .0770, .085, -.098, 2.1], [.215, .215, .0630, .067, -.082, 2], [.230, .230, .0360, .034, -.048, 2], [.2355, .2355, .0080, .005, -.018, 2],
]);
const socketD = (x, v) => Math.hypot((x - .0325) / .0230, (v - .1165 + (x - .0325) * .22) / .0195);
const nasalD = (x, v) => Math.hypot(x / Math.max(.004, .0135 - (v - .080) * .26), (v - .0835) / .0170);
function bones(x, v) {
  let z = -.027 * ss(1.10, .45, socketD(x, v)) - .017 * ss(1.06, .45, nasalD(x, v));
  z += .0065 * bell(v - .1430, .0095) * ss(.068, .034, x) * (1 - .45 * bell(x, .010));
  z += .0085 * bell(x - .052, .014) * bell(v - .0910, .0090) - .0150 * bell(x - .048, .012) * bell(v - .0590, .0160);
  z += .0070 * bell(x, .009) * bell(v - .1120, .0110) + .0070 * bell(x, .030) * bell(v - .0450, .0220) + .0050 * bell(x, .017) * bell(v - .0100, .0090);
  return z;
}
function skull(a, v) {
  const [yB, w, zf, zb, pw] = SKULL(v), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, x = spow(c, e) * w, zc = -.012;
  return [x, yB + (v - yB) * (1 + s) / 2, zc + (s > 0 ? s ** e * (zf - zc) : -((-s) ** e) * (zc - zb)) + (s > 0 ? bones(Math.abs(x), v) * Math.min(1, s * 3) : 0)];
}
const face = (u, v) => { let lo = 0, hi = PI; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (skull(m, v)[0] > u) lo = m; else hi = m; } return skull((lo + hi) / 2, v); };
/** A painted line or raised band on the mask along [[u, v, half width], ...]. */
function stroke(b, pts, lift = .0045) {
  b.loft(pts.map(([u, v, w], i) => {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l;
    return [[-1, -.004], [-.8, lift], [.8, lift], [1, -.004]].map(([k, o]) => { const f = face(u + nx * w * k, v + ny * w * k); return [f[0], f[1], f[2] + o]; });
  }));
}
/** One row of teeth in a single form: every tooth swells forward and the gaps sink back to the dark gum. */
function teeth(b, v, h, count, w, bend) {
  const n = count * 4, R = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n, u = lerp(-w, w, s), k = Math.abs(Math.sin(PI * count * s)) ** .5, vv = v + bend * (u / w) ** 2, hh = h * (.72 + .28 * k), at = (dv, o) => { const p = face(u, vv + dv); return [p[0], p[1], p[2] + o]; };
    R.push([at(hh, -.004), at(hh * .7, .0010 + .0042 * k), at(-hh * .7, .0010 + .0042 * k), at(-hh, -.004)]);
  }
  b.loft(R);
}
const SKULL_ROWS = [
  [-.004, .003, .014, .026, .034, .041, .044, .052, .060, .067, .074, .081, .088, .094, .100, .106, .112, .118, .124, .130, .136, .143, .152, .166, .186, .208, .225, .2355],
  [-.004, .022, .045, .070, .090, .104, .118, .134, .158, .200, .232],
];
function skullMask(b, S, lod) {
  const n = lod ? 14 : 36, A = Array.from({ length: n }, (_, j) => { const t = j / n * TAU; return t + (lod ? .45 : .58) * Math.cos(t); });
  const inset = (a, v, q) => { const p = skull(a, v), d = unit([p[0], 0, p[2] + .012]); return add(p, d, -q); };
  const rings = lod ? [] : [A.map((a) => inset(a, .024, .0065)), A.map((a) => inset(a, -.002, .0060)), A.map((a) => inset(a, -.0055, .0030))], edge = rings.length;
  for (const v of SKULL_ROWS[lod]) rings.push(A.map((a) => skull(a, v)));
  const pit = mix(PAL.ink, PAL.umber, .25), worn = mix(S.bone, PAL.umber, S.age);
  b.paint(S.bone).loft(rings, { capStart: false, colorAt: (i, j) => {
    if (i < edge) return i < edge - 1 ? pit : worn;
    const v = SKULL_ROWS[lod][i - edge], p = rings[i][j], x = Math.abs(p[0]); if (Math.sin(A[j]) < .05) return null;
    const hole = Math.max(ss(1.02, .74, socketD(x, v)), ss(1.02, .70, nasalD(x, v))); if (hole > .02) return mix(S.bone, pit, hole);
    const gum = ss(.037, .032, x) * ss(.0255, .0285, v) * ss(.0635, .0600, v); if (gum > .05) return mix(S.bone, pit, gum * (lod ? .5 : .9));
    const shade = Math.max(bell(x - .048, .014) * bell(v - .060, .018), .8 * bell(x - .066, .012) * bell(v - .130, .018)); return shade > .08 ? mix(S.bone, worn, shade) : null;
  } });
  if (lod) return;
  b.paint(mix(S.bone, PAL.white, .25));
  b.skin = only('mask'); teeth(b, .0525, .0080, 8, .0335, .0030);
  b.skin = only('jaw'); teeth(b, .0350, .0068, 7, .0290, .0040);
  // Look long enough and there are a man's eyes in there.
  b.skin = only('mask');
  for (const s of [1, -1]) {
    const c = face(.0320 * s, .1160); b.paint(mix(PAL.bone, PAL.skinA, .25)).ball({ x: c[0], y: c[1], z: c[2] - .0030, r: .0095, seg: 8, rows: 5 });
    b.paint(PAL.ink, { gloss: .2 }).ball({ x: c[0] - .001 * s, y: c[1] - .0005, z: c[2] + .0035, r: .0045, seg: 6, rows: 4 });
  }
  if (S.cracks) {
    b.paint(pit);
    stroke(b, [[.020, .204, .0006], [.026, .192, .0018], [.019, .182, .0020], [.030, .170, .0022], [.026, .160, .0018], [.033, .147, .0008]], .0042);
    stroke(b, [[.030, .170, .0012], [.040, .176, .0014], [.047, .171, .0005]], .0046); stroke(b, [[-.050, .100, .0006], [-.053, .088, .0018], [-.046, .078, .0016], [-.050, .066, .0005]], .0042);
  }
  if (S.marks) {
    b.paint(PAL.red, { k: .9 });
    for (const s of [1, -1]) { stroke(b, [[.034 * s, .0935, .0065], [.035 * s, .082, .0052], [.036 * s, .066, .0036], [.036 * s, .046, .0008]]); stroke(b, [[.031 * s, .1465, .0045], [.027 * s, .164, .0040], [.019 * s, .184, .0008]]); }
    stroke(b, [[0, .150, .0050], [0, .172, .0060], [0, .198, .0012]]);
  }
}
/** The wearer: neck, and a chin that shows under the mask when it is pushed up. */
function wearer(b, lod) {
  const n = lod ? 6 : 14, skin = PAL.skinA;
  b.skin = SKIN.neck; b.paint(mix(skin, PAL.umber, .12)).loft([[1.500, .062, -.020], [1.560, .056, -.018], [1.610, .053, -.012], [1.665, .052, -.008]].map(([y, r, z]) => ring({ y, z, rx: r, n })));
  b.skin = only('head'); b.paint(skin).loft([[1.614, .014, .018, .050], [1.618, .024, .034, .038], [1.628, .031, .045, .028], [1.645, .037, .051, .022], [1.670, .041, .052, .018]].map(([y, rx, rz, z]) => ring({ y, z, rx, rz, n, pow: 2.2 })));
}

// ───────────────────────── cloth ─────────────────────────
/** The cowl: from the dark inside, out over a thick lip, and back to a soft point behind the head. */
function cowl(b, S, lod) {
  const R = [ // z, half width, top, bottom, how far the top leans forward, colour
    [-.082, .070, 1.850, 1.640, 0, 2], [-.030, .100, 1.888, 1.606, 0, 2], [.045, .110, 1.902, 1.590, .008, 2], [.108, .108, 1.910, 1.580, .030, 1], [.126, .111, 1.917, 1.573, .040, 3], [.127, .119, 1.930, 1.562, .040, 3], [.110, .128, 1.943, 1.555, .034, 3],
    [.080, .133, 1.955, 1.552, .020, 0], [.030, .141, 1.970, 1.550, 0, 0], [-.030, .143, 1.982, 1.550, -.014, 0], [-.085, .131, 1.985, 1.555, -.034, 0], [-.130, .102, 1.966, 1.582, -.048, 0], [-.165, .064, 1.930, 1.650, -.052, 0], [-.200, .030, 1.892, 1.750, -.046, 0], [-.232, .008, 1.850, 1.815, -.034, 0],
  ], rows = lod ? [1, 3, 5, 8, 10, 12, 14].map((i) => R[i]) : R, n = lod ? 12 : 26, tone = [null, S.lining, mix(PAL.ink, S.lining, .15), S.trim];
  b.skin = SKIN.hood; b.paint(S.cloth).loft(rows.map(([z, w, y1, y0, lean]) => Array.from({ length: n }, (_, j) => {
    const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a), yc = lerp(y0, y1, .5);
    return [c * w * (1 - .13 * Math.max(0, s) ** 2 - .12 * Math.max(0, -s) ** 2), yc + s * (s > 0 ? y1 - yc : yc - y0), z + lean * Math.max(0, s) ** 2 + .012 * Math.max(0, -s) ** 2 * (z > 0 ? 1 : 0)];
  })), { colorAt: (i) => tone[rows[i][5]] });
  if (S.tail) b.tube(lod ? [[0, 1.885, -.150], [0, 1.800, -.236], [0, 1.560, -.268], [0, 1.330, -.262]] : [[0, 1.900, -.120], [0, 1.892, -.170], [.002, 1.858, -.218], [.004, 1.800, -.244], [.004, 1.710, -.256], [.001, 1.610, -.266], [-.003, 1.500, -.268], [-.004, 1.400, -.262], [-.003, 1.330, -.258]], (t) => lerp(.056, .010, t ** .8), lod ? 6 : 12);
}
/** Yoke of cloth the cowl grows out of, dipping to a blunt point front and back. */
function yoke(b, S, lod) {
  const n = lod ? 14 : 28, low = (a) => 1.546 - (.066 * Math.max(0, Math.sin(a)) ** 2 + .050 * Math.max(0, -Math.sin(a)) ** 2), row = (t, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = robe(a, lerp(low(a), 1.588, t)); return [p[0] + Math.cos(a) * q, p[1], p[2] + Math.sin(a) * q]; });
  b.skin = SKIN.robe; b.paint(S.cape).loft((lod ? [[0, -.004], [0, .016], [1, .022]] : [[.04, -.004], [0, .006], [0, .015], [.05, .019], [.25, .017], [.55, .018], [1, .022]]).map(([t, q]) => row(t, q)), { capStart: false, capEnd: false, colorAt: (i) => (S.trim && !lod && i < 4 ? S.trim : null) });
}
const TEARS = [.60, 1, .35, .85, .50, .95, .40, .75, 1, .45, .80, .55];
/** Hanging points with bites taken out between them. */
const torn = (a) => { const u = ((a / TAU * 12) % 12 + 12) % 12, i = Math.floor(u); return Math.abs(Math.sin(PI * (u - i))) ** .7 * TEARS[i]; };
function robeBody(b, S, lod) {
  const n = lod ? 20 : 48, h = S.hem, row = (y, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = robe(a, y); return [p[0] - Math.cos(a) * q, y + S.rag * torn(a) * ss(h + .42, h, y), p[2] - Math.sin(a) * q]; });
  const inside = lod ? [[h + .30, .024], [h, .012]] : [[h + .34, .030], [h + .16, .022], [h + .03, .016], [h - .001, .012], [h - .003, .004]];
  const all = [h, h + .016, h + .055, .22, .38, .56, .74, .90, 1.00, 1.06, 1.10, 1.165, 1.28, 1.40, 1.47, 1.52, 1.555, 1.59], far = [h, .54, .80, 1.00, 1.10, 1.18, 1.40, 1.50, 1.59];
  const ys = (lod ? far : all).filter((y, i) => i < (lod ? 1 : 3) || y > h + .08);
  b.skin = SKIN.robe; b.paint(S.cloth).loft([...inside.map(([y, q]) => row(y, q)), ...ys.map((y) => row(y, 0))], { capStart: false, colorAt: (i) => (i < inside.length - 1 ? S.lining : S.trim && i < inside.length + (lod ? 1 : 3) ? S.trim : null) });
  // A dark ceiling inside, so nobody looks up through an empty robe.
  const V = row(...inside[0]), m = [0, V[0][1], Z0]; b.paint(mix(S.lining, PAL.ink, .7)); V.forEach((p, j) => b.face([m, p, V[(j + 1) % n]], [0, -1, 0]));
}
/** Torn layer over the back, following the folds beneath it. */
function capeLayer(b, S, lod, y1, off, a0, tone) {
  const m = lod ? 4 : 8, ys = lod ? [1.53, 1.20, y1] : [1.535, 1.49, 1.42, 1.32, 1.20, 1.10, ...(y1 < .9 ? [1.00, .88, .76] : []), y1 + .035, y1], a1 = 3 * PI - a0;
  b.skin = SKIN.robe; b.paint(tone).loft([0, ...ys.map((_, i) => i), ys.length - 1].map((i, r, all) => {
    const y = ys[i], shut = r === 0 || r === all.length - 1; // first and last rows fold the two faces together
    const side = (o) => Array.from({ length: m + 1 }, (_, j) => { const a = lerp(a0, a1, j / m), p = robe(a, y), k = o - off * .66 * ss(1.40, 1.52, y) - (j % m ? 0 : .006); // tucked in under the yoke, edges turned down
      return [p[0] + Math.cos(a) * k, y + .10 * Math.abs(Math.sin(PI * 3.5 * j / m + .5)) ** .8 * TEARS[(j + 3) % 12] * ss(y1 + .20, y1, y), p[2] + Math.sin(a) * k]; });
    return [...side(shut ? off - .004 : off), ...side(shut ? off - .007 : off - .011).reverse()];
  }), { capStart: false, capEnd: false });
}
/** Twisted rope round the waist, a knot, and two hanging ends that ride on the cloth. */
function rope(b, S, lod) {
  const m = lod ? 12 : 36, n = lod ? 4 : 5, tone = S.rope;
  b.skin = SKIN.robe; b.paint(tone).loft(Array.from({ length: m + 1 }, (_, i) => {
    const a = (i % m) / m * TAU, p = robe(a, D.belt), tw = (i % m) * (lod ? 0 : TAU * 9 / m);
    return Array.from({ length: n }, (_, j) => { const t = j / n * TAU, u = Math.cos(t) * .017, v = Math.sin(t) * .011, r = u * Math.cos(tw) - v * Math.sin(tw), y = u * Math.sin(tw) + v * Math.cos(tw); return [p[0] + Math.cos(a) * (r + .012), D.belt + y - .012 * Math.max(0, Math.sin(a)), p[2] + Math.sin(a) * (r + .012)]; });
  }), { capStart: false, capEnd: false });
  const k = robe(1.32, 1.085);
  b.at({ x: k[0], y: k[1], z: k[2] + .020, rz: .5 }, () => b.ball({ r: .030, sx: 1.15, sy: .85, sz: .75, seg: lod ? 6 : 10, rows: lod ? 3 : 5 }));
  if (!lod) for (const [a0, y1, da] of [[1.27, .600, -.05], [1.39, .720, .07]]) {
    const pts = Array.from({ length: lod ? 3 : 9 }, (_, i) => { const t = i / (lod ? 2 : 8), a = a0 + da * t, p = robe(a, lerp(1.075, y1, t)); return add(p, [Math.cos(a), 0, Math.sin(a)], .016); }), e = pts[pts.length - 1];
    b.tube(pts, .0105, lod ? 4 : 7); // the ends are whipped, then frayed into a tassel
    if (!lod) b.lathe([[.006, -.075], [.019, -.070], [.017, -.040], [.011, -.022], [.0155, -.016], [.0155, .004], [.010, .010]].map(([r, y]) => [r, e[1] + y]), 8, { x: e[0], z: e[2] + .004 });
  }
}
function armAt(t) {
  const d1 = unit(sub(D.elbow, D.shoulder)), d2 = unit(sub(D.wrist, D.elbow)), l = len(sub(D.elbow, D.shoulder)), k = ss(l - .05, l + .05, t);
  return { p: t < l ? add(D.shoulder, d1, t) : add(D.elbow, d2, t - l), d: unit([lerp(d1[0], d2[0], k), lerp(d1[1], d2[1], k), lerp(d1[2], d2[2], k)]) };
}
/** Rings round the arm: rows [t, side radius, front radius, back radius, slant]; the back of a hanging sleeve is what drops when the arm comes up. */
const armRings = (rows, n, wave = 0) => rows.map(([t, rx, rf, rb, slant = 0]) => {
  const { p, d } = armAt(t), u = unit(add([1, 0, 0], d, -d[0])), v = cross(d, u);
  return Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a), k = 1 + wave * Math.cos(6 * a + 1) * ss(.33, .52, t); return add(add(add(p, u, c * rx * k), v, s * (s > 0 ? rf : rb) * k), d, slant * Math.max(0, -s) ** 1.4); });
});
const SLEEVE = [
  [-.046, .012, .014, .014], [-.041, .036, .040, .040], [-.026, .058, .063, .063], [-.004, .069, .073, .073], [.030, .069, .073, .075], [.100, .066, .070, .074], [.180, .065, .068, .076], [.250, .066, .068, .083], [.310, .071, .068, .100, .008], [.370, .079, .069, .124, .022],
  [.430, .089, .072, .152, .042], [.490, .098, .075, .178, .062], [.535, .104, .078, .197, .078], [.548, .106, .079, .202, .082], [.554, .102, .075, .197, .083], [.546, .096, .069, .189, .080], [.460, .082, .060, .148, .050], [.380, .063, .053, .100, .020], [.345, .030, .030, .040, .005],
];
const SLEEVE_FAR = [0, 2, 5, 8, 11, 13, 15, 17];
function sleeve(b, S, s, lod) {
  const pick = lod ? SLEEVE_FAR : SLEEVE.map((_, i) => i), dark = mix(PAL.ink, S.lining, .3);
  b.skin = SKIN.sleeve(s); b.paint(S.cloth).loft(armRings(pick.map((i) => SLEEVE[i]), lod ? 8 : 16, lod ? 0 : .055), { colorAt: (i) => { const k = pick[i]; return k >= 17 ? dark : k >= 15 ? S.lining : k >= 12 && S.trim ? S.trim : null; } });
}

// ───────────────────────── legs, hands ─────────────────────────
const LEG = [[.940, .076, .082], [.760, .072, .078], [.600, .0645, .072], [.545, .0620, .070, .003], [.515, .0615, .069, .005], [.480, .0600, .067, .001], [.420, .0580, .066, -.002], [.300, .0555, .065, -.002], [.200, .0545, .065], [.152, .0565, .070, .005], [.128, .0550, .067, .002], [.100, .0560, .070, .005], [.066, .0590, .080, .010], [.064, .0550, .076, .010], [.086, .046, .062, .005], [.089, .030, .042, .002]];
const UPPER = [[-.070, .018, .028, .050], [-.064, .029, .028, .074], [-.045, .035, .028, .092], [-.010, .036, .027, .104], [.025, .036, .025, .100], [.060, .039, .020, .077, -.001], [.100, .0445, .016, .058, -.003], [.128, .0450, .0145, .0515, -.0045], [.1295, .0462, .0145, .0530, -.0046], [.150, .0440, .014, .0510, -.0055], [.172, .0365, .014, .0455, -.006], [.190, .026, .015, .037, -.007], [.199, .012, .016, .028, -.007]];
const SOLE = [[-.076, .024, 0, .029], [-.069, .033, 0, .029], [-.022, .038, 0, .028], [-.018, .037, .013, .028], [.030, .038, .009, .024], [.070, .044, 0, .019, -.001], [.100, .048, 0, .016, -.003], [.140, .048, 0, .014, -.005], [.172, .041, .002, .015, -.006], [.194, .029, .005, .017, -.007], [.205, .013, .008, .018, -.007]];
const FOAM = [[-.080, .022, .004, .036], [-.072, .034, 0, .037], [-.030, .040, 0, .033], [.030, .041, 0, .029], [.070, .046, 0, .026, -.001], [.100, .0495, 0, .024, -.003], [.140, .0495, 0, .023, -.005], [.172, .043, .002, .024, -.006], [.196, .030, .006, .026, -.007], [.207, .014, .011, .026, -.007]];
function leg(b, S, lod) {
  const n = lod ? 6 : 10, rows = lod ? [0, 2, 4, 7, 12, 15].map((i) => LEG[i]) : LEG, m = lod ? 6 : 8, x0 = D.hipX, sport = S.trainers, U = lod ? every(UPPER, 3) : UPPER, L = lod ? every(sport ? FOAM : SOLE, 3) : sport ? FOAM : SOLE;
  b.paint(S.trousers).loft(rows.map(([y, rx, rz, z = 0]) => ring({ x: x0, y, z, rx, rz, n })), { capEnd: false, colorAt: (i) => (sport && !lod && (i === 12 || i === 13) ? mix(S.trousers, PAL.cream, .30) : null) });
  return (shoeSkin) => {
    b.skin = shoeSkin; const toe = sport ? PAL.white : mix(S.shoe, PAL.umber, .35);
    b.paint(S.shoe, { gloss: sport ? 0 : .22 }).loft(U.map(([z, w, y0, y1, dx = 0]) => Array.from({ length: m }, (_, j) => { const a = j / m * TAU, s = Math.sin(a); return [x0 + dx + spow(Math.cos(a), .8) * w, s > 0 ? y0 + (y1 - y0) * s ** .85 : y0 + s * .004, z]; })), { colorAt: (i) => (U[i][0] > (sport ? .150 : .129) ? toe : null) });
    b.paint(sport ? PAL.white : PAL.ink).loft(L.map(([z, w, y0, y1, dx = 0]) => [[x0 + dx + w, y0, z], [x0 + dx + w, y1, z], [x0 + dx - w, y1, z], [x0 + dx - w, y0, z]]), { flat: true });
    if (sport && !lod) { b.paint(PAL.white); for (const [z, y, w] of [[.028, .099, .022], [.046, .088, .023], [.064, .078, .024]]) b.tube([[x0 - w, y - .008, z + .004], [x0 - w * .4, y + .003, z], [x0 + w * .4, y + .003, z], [x0 + w, y - .008, z + .004]], .0042, 5); }
  };
}
const BONE_R = [.0088, .0100, .0072, .0068, .0082, .0096, .0072, .0064, .0074, .0060, .0022];
/** Free left hand: a dark glove with the bones of the hand laid over it, five moving parts. */
function freeHand(b, S, lod) {
  const bone = mix(PAL.bone, S.bone, .4), glove = S.glove, joint = mix(glove, bone, .28);
  b.at({ x: W0[0], y: W0[1], z: W0[2] }, () => {
    b.skin = SKIN.wrist(1); b.paint(glove);
    const palm = [[.034, .029, .033], [.031, .034, .038], [.012, .0235, .030], [-.004, .0200, .0275], [-.030, .0170, .036, .002], [-.058, .0150, .0405, .002], [-.078, .0120, .0400, 0], [-.088, .0075, .0350, 0]];
    b.loft((lod ? [0, 3, 5, 7].map((i) => palm[i]) : palm).map(([y, rx, rz, z = 0]) => ring({ y, z, rx, rz, n: lod ? 6 : 14, pow: 2.5 })));
    if (lod) {
      b.paint(bone);
      b.skin = SKIN.finger('lIndex', 'lIndexTip'); b.tube([[0, -.074, .030], [-.002, -.121, .030], [-.010, -.166, .030]], (t) => .0105 - .004 * t, 4);
      b.skin = SKIN.finger('lFingers', 'lFingersTip'); b.loft([[-.074, .010, .029], [-.121, .0095, .027, -.002], [-.168, .006, .020, -.011]].map(([y, rx, rz, x = 0]) => ring({ x, y, z: -.010, rx, rz, n: 6 })));
      b.skin = only('lThumb'); b.tube([[-.004, -.012, .020], [-.012, -.050, .049], [-.017, -.090, .058]], (t) => .012 - .005 * t, 4); return;
    }
    b.skin = only('lHand'); b.paint(bone);
    for (const [z0, z1] of [[.012, .030], [.005, .011], [-.004, -.009], [-.012, -.028]]) b.tube([[.0175, -.012, z0], [.0165, -.030, lerp(z0, z1, .35)], [.0145, -.054, lerp(z0, z1, .75)], [.0125, -.072, z1]], taper([.0040, .0044, .0044, .0062]), 4);
    const digit = (z, l, r, spread) => b.loft(BONE_R.map((q, i) => { const t = i / (BONE_R.length - 1); return ring({ x: -.013 * t * t, y: KNUCKLE + .006 - l * t, z: z + spread * t, rx: q * r, n: 6 }); }), { colorAt: (i) => (i === 0 || i === 3 || i === 8 ? joint : null) });
    b.skin = SKIN.finger('lIndex', 'lIndexTip'); digit(.030, .092, 1, .003);
    b.skin = SKIN.finger('lFingers', 'lFingersTip'); digit(.0100, .100, 1.02, .0005); digit(-.0095, .094, .98, -.0015); digit(-.0280, .076, .88, -.004);
    b.skin = only('lThumb'); b.tube([[-.003, -.008, .018], [-.007, -.024, .032], [-.011, -.040, .044], [-.014, -.053, .0520], [-.0155, -.066, .0565], [-.0170, -.080, .0590], [-.0180, -.093, .0600], [-.0185, -.099, .0600]], taper([.0110, .0125, .0092, .0082, .0100, .0078, .0074, .0026]), 7, { colorAt: (i) => (i < 2 ? glove : i === 4 ? joint : null) });
  });
}
/** Right hand, closed for good round the snath, which runs front to back through it. */
function fist(b, S, lod) {
  const bone = mix(PAL.bone, S.bone, .4), glove = S.glove, joint = mix(glove, bone, .28), [gx, gy] = GRIP;
  b.at({ x: RW[0], y: RW[1], z: RW[2] }, () => {
    b.skin = SKIN.wrist(-1); b.paint(glove);
    const palm = [[.034, .029, .033, 0], [.031, .034, .038, 0], [.012, .0235, .030, 0], [-.004, .0195, .0275, -.001], [-.030, .0160, .035, -.007], [-.055, .0135, .040, -.0125], [-.076, .0110, .040, -.0140], [-.088, .0070, .035, -.0135]];
    b.loft((lod ? [0, 3, 5, 7].map((i) => palm[i]) : palm).map(([y, rx, rz, x]) => ring({ x, y, rx, rz, n: lod ? 6 : 14, pow: 2.5 })));
    b.skin = only('rHand'); b.paint(bone);
    if (lod) { b.loft([-.040, -.034, .034, .040].map((z, i) => Array.from({ length: 6 }, (_, j) => { const a = j / 6 * TAU, r = i % 3 ? .036 : .026; return [gx + Math.cos(a) * r, gy + Math.sin(a) * r, z]; }))); return; }
    for (const [z0, z1] of [[.012, .030], [.005, .0105], [-.004, -.009], [-.012, -.028]]) b.tube([[-.0185, -.010, z0], [-.0235, -.030, lerp(z0, z1, .35)], [-.0265, -.054, lerp(z0, z1, .75)], [-.0255, -.070, z1]], taper([.0040, .0044, .0044, .0062]), 4);
    for (const [z, r] of [[.0300, 1], [.0105, 1.03], [-.0090, 1], [-.0275, .90]]) b.tube([168, 192, 218, 244, 268, 292, 316, 340, 368, 392].map((d, i) => { const a = d * PI / 180, R = i < 1 ? .036 : .0285; return [gx + Math.cos(a) * R, gy + Math.sin(a) * R, z]; }), (t) => r * taper([.0088, .0104, .0082, .0080, .0098, .0082, .0078, .0088, .0074, .0030])(t), 6, { colorAt: (i) => (i === 0 || i === 3 || i === 7 ? joint : null) });
    b.tube([[-.006, -.012, .022], [.004, -.026, .040], [.020, -.042, .049], [.038, -.052, .051], [.051, -.068, .050], [.054, -.084, .049], [.049, -.096, .048]], taper([.0110, .0122, .0095, .0092, .0098, .0080, .0030]), 7, { colorAt: (i) => (i < 2 ? glove : i === 4 ? joint : null) });
  });
}
function watch(b) {
  const x = .307, y = .978, z = .015; b.skin = only('lHand');
  b.paint(mix(PAL.umber, PAL.rust, .3)).loft([[-.0105, .0290], [-.0100, .0355], [.0100, .0355], [.0105, .0290]].map(([o, r]) => ring({ x, y: y + o, z, rx: r, rz: r * 1.08, n: 16 })), { capStart: false, capEnd: false });
  b.at({ x: x + .0325, y, z, rz: -HALF }, () => {
    b.paint(PAL.cab, { gloss: .35, k: .9 }).cyl({ r: .0185, h: .0095, seg: 14, ch: .002 }); b.paint(PAL.cream).cyl({ r: .0140, y: .0070, h: .0068, seg: 14 });
    b.paint(PAL.ink).box({ w: .0022, h: .0040, d: .0100, y: .0136, z: .0040 }).box({ w: .0070, h: .0040, d: .0022, y: .0138, x: .0030 });
  });
}

// ───────────────────────── scythe ─────────────────────────
// Built upright round the point the right hand holds: y runs up the snath, the blade reaches out along +z. It lies along the hand in the rest pose.
function scythe(b, S, lod) {
  const at = (y) => [0, y, bowAt(y)], span = (y0, y1, n) => Array.from({ length: n + 1 }, (_, i) => at(lerp(y0, y1, i / n)));
  b.skin = only('scythe');
  b.at({ x: GP[0], y: GP[1], z: GP[2], rx: HALF }, () => {
    b.paint(S.wood, { gloss: S.plastic ? .14 : .04 }).tube(span(-SNATH, .90, lod ? 5 : 13), (t) => .0150 + .0030 * bell(t - .5, .3), lod ? 5 : 8);
    const iron = S.plastic ? mix(S.wood, PAL.ink, .35) : mix(PAL.soot, PAL.slate, .35), zt = bowAt(.86);
    // Blade: a heavy back, a broad flat, and a separate ground edge along the inside of the curve.
    const n = lod ? 6 : 14, sec = (s) => { const P = (q) => [.862 + .10 * Math.sin(PI * .8 * q) - .38 * q * q, zt - .070 + .800 * q], p = P(s), q = P(s + .01), l = Math.hypot(q[0] - p[0], q[1] - p[1]), w = .004 + .140 * ss(-.10, .10, s) * (1 - s ** 2.4); return { p, w, ny: -(q[1] - p[1]) / l, nz: (q[0] - p[0]) / l }; };
    const blade = (pts) => b.loft(Array.from({ length: n + 1 }, (_, i) => { const { p, w, ny, nz } = sec(i / n); return pts.map(([d, x]) => [x * (.45 + .55 * Math.min(1, w / .05)), p[0] + ny * d * w, p[1] + nz * d * w]); }), { flat: true });
    b.paint(S.steel, { gloss: S.plastic ? .05 : .38 }); blade([[0, .0085], [.16, .0090], [.70, .0050], [.70, -.0050], [.16, -.0090], [0, -.0085]]);
    b.paint(mix(S.steel, PAL.white, .45), { gloss: S.plastic ? .05 : .30 }); blade([[.66, .0100], [1.03, .0008], [1.03, -.0008], [.66, -.0100]]);
    if (lod) return;
    b.paint(iron, { gloss: .15 }).box({ w: .050, h: .030, d: .056, y: .905, z: bowAt(.92), ch: .008 }).box({ w: .046, h: .026, d: .052, y: .712, z: bowAt(.725), ch: .007 });
    b.lathe([[.012, -1.166], [.0200, -1.158], [.0205, -1.075], [.0165, -1.068]], 9, { z: bowAt(-1.12) });
    for (const y of [.150]) { // one handle; the hand slides along everything below it
      const z = bowAt(y); b.paint(iron, { gloss: .1 }).box({ w: .044, h: .034, d: .046, y: y - .017, z, ch: .007 });
      b.paint(S.wood, { k: 1.12 }).tube([[0, y, z - .015], [0, y + .008, z - .060], [0, y + .020, z - .100], [0, y + .028, z - .125], [0, y + .030, z - .132]], taper([.0100, .0110, .0145, .0135, .0050]), 8);
    }
    if (S.wrap) { // strips of cloth wound round the neck of it, two loose ends
      b.paint(S.wrap).tube(span(.215, .690, 26), (t) => (Math.round(t * 26) % 2 ? .0265 : .0210), 6);
      for (const [y, l, x] of [[.250, .22, .020], [.300, .15, -.022]]) { const z = bowAt(y); b.loft([0, .25, .5, .75, 1].map((t) => { const w = .017 * (1 - .35 * t), px = x + Math.sign(x) * (.012 * Math.sin(PI * t) + .004), py = y - l * t, pz = z - .012 * Math.sin(3 * t); return [[px - .0025, py, pz - w], [px + .0025, py, pz - w], [px + .0025, py, pz + w], [px - .0025, py, pz + w]]; }), { flat: true }); }
    }
  });
}

// ───────────────────────── the four costumes ─────────────────────────
const night = mix(PAL.soot, PAL.navy, .30), dust = mix(PAL.slate, PAL.soot, .30), shop = mix(PAL.soot, PAL.granite, .16);
const LOOKS = {
  // A: the classic, ink black over an oxblood lining.
  reaperA: { cloth: night, cape: mix(night, PAL.slate, .14), lining: PAL.oxblood, trim: null, rope: PAL.sand, bone: PAL.bone, age: .34, hem: .085, rag: .060, trousers: PAL.soot, shoe: PAL.ink, glove: PAL.ink, wood: mix(PAL.umber, PAL.rust, .30), steel: PAL.steel },
  // B: weathered slate, torn layers down the back, cracked old skull, cloth-bound snath.
  reaperB: { cloth: dust, cape: mix(dust, PAL.concrete, .16), lining: mix(PAL.umber, PAL.ink, .35), trim: null, rope: mix(PAL.umber, PAL.sand, .35), bone: mix(PAL.bone, PAL.ochre, .38), age: .48, cracks: true, layers: true, hem: .105, rag: .105, trousers: PAL.soot, shoe: mix(PAL.umber, PAL.ink, .4), glove: PAL.soot, wood: mix(PAL.umber, PAL.granite, .25), steel: mix(PAL.steel, PAL.rust, .22), wrap: PAL.limestone },
  // C: oxblood with cream bands, painted skull, long tail to the cowl.
  reaperC: { cloth: PAL.oxblood, cape: mix(PAL.oxblood, PAL.red, .16), lining: mix(PAL.ochre, PAL.umber, .35), trim: PAL.cream, rope: PAL.cream, bone: PAL.white, age: .26, marks: true, tail: true, hem: .085, rag: .028, trousers: PAL.ink, shoe: PAL.ink, glove: PAL.ink, wood: mix(PAL.ink, PAL.umber, .45), steel: PAL.steel },
  // D: out of a packet. Too short, jeans and red trainers, mask on crooked, plastic scythe.
  reaperD: { cloth: shop, cape: mix(shop, PAL.granite, .16), lining: mix(shop, PAL.ink, .4), trim: null, rope: PAL.white, bone: mix(PAL.white, PAL.concrete, .10), age: .22, hem: .440, rag: .045, trousers: PAL.denim, shoe: PAL.red, trainers: true, glove: PAL.ink, wood: mix(PAL.cab, PAL.red, .38), steel: mix(PAL.steel, PAL.concrete, .5), plastic: true, askew: true },
};
function buildReaper(S) {
  return (lod) => {
    const b = new Builder();
    wearer(b, lod);
    b.skin = SKIN.mask; b.at({ y: D.chinY + (S.askew ? .024 : 0), z: D.headZ + (S.askew ? .006 : 0), rz: S.askew ? .085 : 0, rx: S.askew ? -.09 : 0, s: D.headS }, () => skullMask(b, S, lod));
    cowl(b, S, lod); yoke(b, S, lod); robeBody(b, S, lod);
    if (S.layers) { capeLayer(b, S, lod, .620, .021, 3.80, mix(S.cloth, PAL.ink, .22)); capeLayer(b, S, lod, 1.060, .038, 3.72, S.cape); }
    rope(b, S, lod);
    for (const s of [1, -1]) {
      sleeveSide(b, S, s, lod);
      b.at({ sx: s }, () => {
        b.skin = SKIN.wrist(s); b.paint(PAL.skinA).loft(armRings([[.385, .036, .038, .038], [.470, .034, .037, .037], [.540, .029, .033, .033], [.572, .027, .031, .031]], lod ? 5 : 10));
        b.skin = SKIN.leg(s); leg(b, S, lod)(SKIN.shoe(s));
      });
    }
    freeHand(b, S, lod); fist(b, S, lod); if (!lod) watch(b);
    scythe(b, S, lod); return b;
  };
}
const sleeveSide = (b, S, s, lod) => b.at({ sx: s }, () => sleeve(b, S, s, lod));

// ───────────────────────── rig ─────────────────────────
// Signs: a hanging limb goes forward with -x rotation; knees bend with +x; the face turns to his left with +y and up with -x.
class Rig {
  constructor(P) { this.P = P; this.r = BONES.map(() => [0, 0, 0]); this.m = BONES.map(() => [0, 0, 0]); }
  rot(n, x = 0, y = 0, z = 0) { const r = this.r[IX[n]]; r[0] += x; r[1] += y; r[2] += z; this.P.rot(n, x, y, z); }
  move(n, x = 0, y = 0, z = 0) { const m = this.m[IX[n]]; m[0] += x; m[1] += y; m[2] += z; this.P.move(n, x, y, z); }
  /** Where a joint is and how it is turned, in model space. */
  world(n) {
    const i = IX[n], b = BONES[i], q = euler(...this.r[i]), o = b.parent ? BONES[IX[b.parent]].pos : [0, 0, 0], p = new THREE.Vector3(b.pos[0] - o[0] + this.m[i][0], b.pos[1] - o[1] + this.m[i][1], b.pos[2] - o[2] + this.m[i][2]);
    if (!b.parent) return { p, q }; const w = this.world(b.parent); return { p: p.applyQuaternion(w.q).add(w.p), q: w.q.multiply(q) };
  }
  /** Turn a joint, not yet touched, to a given model-space orientation. */
  aim(n, q) { const e = new THREE.Euler().setFromQuaternion(this.world(BONES[IX[n]].parent).q.invert().multiply(q), 'YXZ'); this.rot(n, e.x, e.y, e.z); }
}
const basis = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
const across = (v, axis) => v.clone().addScaledVector(axis, -v.dot(axis));
const DOWN = new THREE.Vector3(0, -1, 0), BACK = new THREE.Vector3(0, 0, -1);

/** How shoulder and elbow have to turn to bring the wrist to W, elbow toward `pole`: upper arm, forearm, and the way the forearm points. */
function armTo(r, p, W, pole) {
  const s = p === 'l' ? 1 : -1, m = (a) => V3([a[0] * s, a[1], a[2]]), S = r.world(p + 'UpperArm').p, qc = r.world('chest').q;
  const u0 = m(sub(D.elbow, D.shoulder)), f0 = m(sub(D.wrist, D.elbow)), A = u0.length(), B = f0.length(); u0.normalize(); f0.normalize();
  const n = W.clone().sub(S), d = clamp(n.length(), A - B + .04, (A + B) * .998); n.normalize();
  const k = (A * A - B * B + d * d) / (2 * d), side = across(V3(pole), n).normalize(), u = n.clone().multiplyScalar(k).addScaledVector(side, Math.sqrt(Math.max(0, A * A - k * k))), f = n.clone().multiplyScalar(d).sub(u).normalize(); u.normalize();
  const qU = qc.clone().multiply(new THREE.Quaternion().setFromUnitVectors(u0, u.clone().applyQuaternion(qc.clone().invert())));
  const qF = qU.clone().multiply(new THREE.Quaternion().setFromUnitVectors(f0, f.clone().applyQuaternion(qU.clone().invert())));
  return { qU, qF, f };
}
/** Puts that on the skeleton. The sleeve always hangs to the ground, and trails the movement v. hand: fixed orientation, or a function of the forearm's. */
function reachArm(r, p, W, pole, hand, v, push = 0) {
  const { qU, qF, f } = armTo(r, p, W, pole);
  const under = across(BACK.clone().applyQuaternion(qF), f).normalize(), g = across(DOWN, f), flat = g.length();
  const twist = flat < .01 ? 0 : Math.atan2(under.clone().cross(g).dot(f), under.dot(g)) * ss(.22, .70, flat);
  const about = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);
  r.aim(p + 'UpperArm', qU); r.aim(p + 'ForeArm', about(f, twist * .5).multiply(qF));
  let qS = about(f, twist).multiply(qF);
  if (flat > .05) qS = about(f.clone().cross(g).normalize(), .13 * flat).multiply(qS);
  const drag = across(v, f), speed = drag.length(); if (speed > .02) qS = about(f.clone().cross(drag).normalize(), -Math.min(.30, speed * .16)).multiply(qS);
  r.aim(p + 'Sleeve', qS); r.move(p + 'Sleeve', 0, push + .09 * Math.max(0, f.y), 0); // a raised arm lets the cloth slide down to the elbow
  r.aim(p + 'Hand', typeof hand === 'function' ? hand(qF, f) : hand);
}

/** Pelvis first, then both legs, so the feet land exactly where asked. feet = [left, right], each {x, y, z, pitch, yaw, toe} for the ankle; y = height of the hip joints. */
function plant(r, x, y, z, rot, feet) {
  const up = y - D.hipY, q = euler(...rot), qi = q.clone().invert(), legs = [];
  r.move('root', x, up, z); r.rot('root', ...rot);
  feet.forEach((f, i) => {
    const s = i ? -1 : 1, p = i ? 'r' : 'l', hip = new THREE.Vector3(s * D.hipX, D.hipY - 1.000, 0).applyQuaternion(q).add(new THREE.Vector3(x, 1.000 + up, z));
    const d = new THREE.Vector3(f.x, f.y, f.z).sub(hip).applyQuaternion(qi), L = clamp(d.length(), .3, (THIGH + SHIN) * .9995);
    const k = PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - L * L) / (2 * THIGH * SHIN), -1, 1)), vy = -THIGH - SHIN * Math.cos(k), vz = -SHIN * Math.sin(k);
    d.setLength(L);
    const a = Math.asin(clamp(d.x / -vy, -.5, .5)); let t = Math.atan2(d.z, d.y) - Math.atan2(vz, vy * Math.cos(a)); t = Math.atan2(Math.sin(t), Math.cos(t));
    r.rot(p + 'Thigh', t, 0, a); r.rot(p + 'Shin', k, 0, 0);
    const leg = q.clone().multiply(euler(t, 0, a)).multiply(euler(k, 0, 0)), e = new THREE.Euler().setFromQuaternion(leg.invert().multiply(euler(f.pitch, f.yaw, 0)), 'YXZ');
    r.rot(p + 'Foot', e.x, e.y, e.z); r.rot(p + 'Toe', -f.toe, 0, 0); legs.push({ s, t, k, a });
  });
  return legs;
}
/** The robe hangs straight down until a knee or a shin reaches it, then rides on that leg. sway = extra swing of the hem. */
function hang(r, rot, legs, sway) {
  const pts = [];
  for (const { s, t, k, a } of legs) {
    const at = (y, z) => { const x = -y * Math.sin(a), yy = y * Math.cos(a); return [s * D.hipX + x, yy * Math.cos(t) - z * Math.sin(t), yy * Math.sin(t) + z * Math.cos(t)]; };
    for (const [f, rad] of [[0, .080], [.5, .076], [1, .074]]) pts.push([...at(-THIGH - SHIN * f * Math.cos(k), -SHIN * f * Math.sin(k)), rad]);
  }
  PANELS.forEach((name, i) => {
    const a = i * PI / 4, c = Math.cos(a), s = Math.sin(a);
    // Hanging straight, seen from the tilted pelvis, plus the sway; then never less than what the legs need.
    let tilt = (rot[0] * .8 - sway[0]) * s + (-rot[2] * .8 + sway[1]) * c; const slide = (rot[0] * .8 - sway[0]) * c - (-rot[2] * .8 + sway[1]) * s;
    for (const [x, y, z, rad] of pts) {
      const drop = -y; if (drop < .2) continue; const [w, zf, zb] = ROBE(D.hipY - drop), depth = (s > 0 ? zf - Z0 : Z0 - zb);
      tilt = smax(tilt, Math.asin(clamp((x * c + (z - Z0) * s + rad - Math.hypot(w * c, depth * s)) / drop, -.8, .8)), .035);
    }
    r.rot(name, -tilt * s - slide * .6 * c, 0, tilt * c - slide * .6 * s);
  });
}

// ───────────────────────── poses ─────────────────────────
// A pose is a list of plain numbers, so any two can be blended. Left wrist L is given on the resting body and moves with the chest;
// the right hand's grip G is given in the street, so a planted scythe stays planted.
const FEET = [[.104, -.012, .16], [-.128, .040, -.30]]; // x, z, turned out
/** Snath standing on the ground at (bx, bz), or lifted off it, held at (gx, gz). */
const staff = (bx, bz, gx, gz, lift = 0) => { const h = Math.sqrt(SNATH * SNATH - (gx - bx) ** 2 - (gz - bz) ** 2); return { G: [gx, h + lift, gz], U: [(gx - bx) / SNATH, h / SNATH, (gz - bz) / SNATH] }; };
const N = {
  hip: [.012, .014, 0], root: [.015, -.03, .022], spine: [.05, .01, -.014], chest: [.06, .02, -.010], neck: [.05, 0, 0], head: [.07, 0, .010], cm: [0],
  L: [.322, .962, .058], Lp: [.6, -.3, -.7], Lh: [-.05, 0, 0], palm: [-1, 0, 0, 0], cu: [.22, .30, .34, .42, .15],
  ...staff(-.452, .300, -.405, .272), V: [-.72, 0, -.69], Rp: [-.7, -.5, -.5], sl: [0, 0], jn: [0, -.28],
  mk: [0, 0, 0], jaw: [0], sv: [0], heel: [0, 0], sway: [0, 0],
  tm: [0], rap: [0, 0], // 0..1: the left fingertips rest on the mask, wherever it is. 0..1: the right fist is over the watch, and how high above the glass
};
const KEYS = Object.keys(N), flat = (p) => KEYS.flatMap((k) => p[k]);
const unflat = (a) => { const p = {}; let i = 0; for (const k of KEYS) { p[k] = a.slice(i, i + N[k].length); i += N[k].length; } return p; };
const copy = (o = {}) => { const p = {}; for (const k of KEYS) p[k] = (o[k] || N[k]).slice(); return p; };
const LEGS = (THIGH + SHIN) * .985;
const CHEEK = (() => { const c = skull(.75, .055); return [c[0] * D.headS, D.chinY + c[1] * D.headS, D.headZ + c[2] * D.headS]; })(), CHEEKN = V3(unit([.62, -.08, .78])); // where the fingers take hold of the mask
const GLASS = new THREE.Vector3(.0383, .043, -.005); // the watch, from the left wrist

/** Puts pose p on the skeleton; q is the pose a moment (.12 s) earlier, which is what the loose cloth is still doing. */
function perform(P, p, q, feet) {
  const r = new Rig(P), v = (k) => V3(p[k]).sub(V3(q[k])).multiplyScalar(1 / .12), cap = (x, m) => m * Math.tanh(x / m);
  const stance = feet || FEET.map(([x, z, yaw], i) => { const h = p.heel[i], c = Math.cos(h), s = Math.sin(h), dz = D.ankleY * s - D.ball * c + D.ball; return { x: x + Math.sin(yaw) * dz, y: D.ankleY * c + D.ball * s, z: z + Math.cos(yaw) * dz, pitch: h, yaw, toe: h }; });
  const legs = plant(r, p.hip[0], D.ankleY + LEGS - p.hip[1], p.hip[2], p.root, stance), hv = v('hip'), turn = (p.root[1] - q.root[1]) / .12;
  hang(r, p.root, legs, [p.sway[0] + cap(hv.z * .30, .14), p.sway[1] - cap(hv.x * .30 + turn * .02, .12)]);
  r.rot('spine', ...p.spine); r.rot('chest', ...p.chest); r.move('chest', 0, p.cm[0], p.cm[0] * .5);
  r.rot('neck', ...p.neck); r.rot('head', ...p.head);
  const hd = [0, 1, 2].map((i) => (p.head[i] + p.neck[i] + p.chest[i] - q.head[i] - q.neck[i] - q.chest[i]) / .12);
  r.rot('hood', -cap(hd[0] * .10, .22), -cap(hd[1] * .12, .30), -cap(hd[2] * .10, .20));
  r.move('mask', 0, p.mk[0], 0); r.rot('mask', p.mk[1], 0, p.mk[2]); r.rot('jaw', p.jaw[0], 0, 0);

  // The left hand by itself: where the wrist goes, and how the hand turns with the forearm.
  const C = r.world('chest'), T = V3(p.L).sub(V3(BONES[IX.chest].pos)).applyQuaternion(C.q).add(C.p);
  const free = (qF, f) => {
    let h = qF.clone(); const w = clamp(p.palm[3]);
    if (w > .001) { const x = across(V3(p.palm), f); if (x.length() > .02) { x.normalize().negate(); const y = f.clone().negate(); h.slerp(basis(x, y, x.clone().cross(y)), w); } }
    return h.multiply(euler(...p.Lh));
  };
  const G = V3(p.G), touch = clamp(p.tm[0]), rap = clamp(p.rap[0]);
  if (touch > .001) { // move the wrist until the fingertips are on the cheek of the mask
    const m = r.world('mask'), goal = V3(CHEEK).sub(V3(BONES[IX.mask].pos)).applyQuaternion(m.q).add(m.p).add(CHEEKN.clone().multiplyScalar(.008).applyQuaternion(m.q));
    const a = (p.cu[0] + p.cu[2]) / 2, b = a + (p.cu[1] + p.cu[3]) / 2, tip = new THREE.Vector3(-.008 - .043 * (Math.sin(a) + Math.sin(b)), KNUCKLE - .043 * (Math.cos(a) + Math.cos(b)), .012), X = T.clone();
    for (let i = 0; i < 6; i++) { const { qF, f } = armTo(r, 'l', X, p.Lp); X.add(goal.clone().sub(tip.clone().applyQuaternion(free(qF, f)).add(X))); }
    T.lerp(X, touch);
  }
  if (rap > .001) { // the heel of the right fist above the watch, the snath passing in front of the wrist
    const { qF, f } = armTo(r, 'l', T, p.Lp), g = GLASS.clone().applyQuaternion(free(qF, f)).add(T); g.y += .042 + p.rap[1]; g.z += .072; G.lerp(g, rap);
  }

  // Scythe and right hand.
  const U = V3(p.U).normalize(), V = across(V3(p.V), U).normalize(), Vr = V.clone().applyAxisAngle(U, p.sl[1]), qs = basis(U.clone().cross(Vr), U, Vr);
  const Sr = r.world('rUpperArm').p, away = across(G.clone().sub(Sr).add(new THREE.Vector3(.08, .28, .04)), U); if (away.length() < .02) away.copy(across(new THREE.Vector3(0, -.3, 1), U)); away.normalize();
  const hy = away.clone().negate(), qh = basis(hy.clone().cross(U), hy, U), W = G.clone().sub(V3(GRIP).applyQuaternion(qh)), gv = v('G');
  reachArm(r, 'r', W, p.Rp, qh, gv);
  r.aim('scythe', qs.clone().multiply(euler(-HALF, 0, 0)));
  const slip = U.clone().multiplyScalar(-p.sl[0]).addScaledVector(Vr, -bowAt(p.sl[0])).applyQuaternion(qh.clone().invert()); r.move('scythe', slip.x, slip.y, slip.z);

  // Left arm: free, or joining the right on the snath.
  const join = clamp(p.jn[0]);
  let grab = null;
  if (join > .001) {
    const Pj = G.clone().addScaledVector(U, p.jn[1] - p.sl[0]).addScaledVector(Vr, bowAt(p.jn[1]) - bowAt(p.sl[0])), Sl = r.world('lUpperArm').p;
    const y = across(Pj.clone().sub(Sl).add(new THREE.Vector3(-.08, .25, .02)), U).normalize().negate(); grab = basis(y.clone().cross(U), y, U);
    T.lerp(Pj.sub(new THREE.Vector3(-.030, -.084, 0).applyQuaternion(grab)), join);
  }
  reachArm(r, 'l', T, p.Lp, (qF, f) => {
    const h = free(qF, f); if (grab) h.slerp(grab, join); return h;
  }, v('L').applyQuaternion(C.q), p.sv[0]);
  const cu = p.cu.map((c, i) => (i < 4 ? lerp(c, [1.25, 1.35, 1.25, 1.35][i], join) : lerp(c, .9, join)));
  r.rot('lIndex', 0, 0, -cu[0]); r.rot('lIndexTip', 0, 0, -cu[1]); r.rot('lFingers', 0, 0, -cu[2]); r.rot('lFingersTip', 0, 0, -cu[3]); r.rot('lThumb', Math.min(cu[4], 0), 0, -.8 * Math.max(cu[4], 0));
}

/** A clip from a pose function f(ph), which must return a fresh pose each call. */
function clip(dur, frames, f, { once = false, feet = null, travel = 0 } = {}) {
  const back = .12 / dur, c = { frames, dur, pose: (ph, P) => perform(P, f(ph), f(once ? Math.max(0, ph - back) : (ph - back + 1) % 1), feet ? feet(ph) : null) };
  if (once) c.once = true; if (travel) c.travel = travel; return c;
}
/** Key poses [[time 0..1, changes from `base`], ...], plus a layer of small life on top. */
function keyed(keys, life = null, base = N) {
  const c = curve(keys.map(([t, o]) => [t, ...flat({ ...base, ...o })]), true);
  return (ph) => { const p = unflat(c(ph)); if (life) life(p, ph); return p; };
}
/** Slow heavy breath: shoulders and rib cage lift, the head answers late. */
const breathe = (p, x, k = 1) => { const b = Math.sin(x) * k; p.spine[0] -= .006 * b; p.chest[0] -= .020 * b; p.cm[0] += .0065 * b; p.neck[0] += .008 * b; p.head[0] += .010 * Math.sin(x - .6) * k + .010 * Math.sin(.6) * k; p.hip[1] -= .0015 * b; };
const breath = (n, k) => (p, ph) => breathe(p, ph * n * TAU, k);

// ───────────────────────── walking ─────────────────────────
/** Ankle path for one foot, u = 0..1 from heel strike. On the ground it rolls over heel, sole and ball while the ground moves back at walking speed. */
function footPath(g) {
  const pivot = (p, z) => { const c = Math.cos(p), s = Math.sin(p); return [D.ankleY * c + z * s, D.ankleY * s - z * c + z]; };
  const down = (u) => { const p = u < g.flat ? -g.strike * (1 - u / g.flat) ** 2 : u > g.rise ? g.push * ((u - g.rise) / (g.off - g.rise)) ** 2 : 0, a = pivot(p, p < 0 ? D.heel : D.ball); return [a[0], g.reach - g.travel * u + a[1], p]; };
  const e = 1e-4, w = 1 - g.off, a = down(g.off), a0 = down(g.off - e), b = down(0), b0 = down(e), va = a.map((v, i) => (v - a0[i]) / e * w), vb = b.map((v, i) => (b0[i] - v) / e * w); vb[2] *= .22;
  return (ph) => {
    const u = ph - Math.floor(ph); if (u <= g.off) { const q = down(u); return { y: q[0], z: q[1], pitch: q[2], toe: Math.max(0, q[2]) }; }
    const s = (u - g.off) / w;
    return { y: herm(a[0], b[0], va[0], vb[0], s) + g.lift * Math.sin(PI * s) ** 2, z: herm(a[1], b[1], va[1], vb[1], s), pitch: herm(a[2], b[2], va[2], vb[2], s), toe: g.push * (1 - ss(0, .55, s)) };
  };
}
function gait(g) {
  const foot = footPath(g), L = THIGH + SHIN, c = foot(0), m = foot(.28), low = c.y + Math.sqrt((L * .997) ** 2 - (c.z - D.hipX * Math.sin(g.yaw)) ** 2), high = m.y + Math.sqrt((L * g.tall) ** 2 - m.z ** 2), amp = (high - low) / 1.93, base = low + .93 * amp;
  return {
    feet: (ph) => [ph, ph + .5].map((u, i) => { const f = foot(u), s = i ? -1 : 1; return { x: s * g.track, y: f.y, z: f.z, pitch: f.pitch, toe: f.toe, yaw: s * g.toeOut }; }),
    /** Hips, spine and robe for this moment; the arms are the caller's. */
    body(p, ph) {
      const w = TAU * ph, C = Math.cos(w), roll = g.roll * Math.sin(w - .15), bob = -amp * Math.cos(2 * (w - TAU * .03));
      p.hip = [g.shift * Math.sin(w - .12), D.ankleY + LEGS - base - bob, 0]; p.root = [g.lean * .4, -g.yaw * C, roll];
      p.spine = [.03 + g.lean * .6, (g.yaw + g.chest) * C * .45, -roll * .75]; p.chest = [g.stoop + g.nod * Math.cos(2 * w - .9), (g.yaw + g.chest) * C * .55, -roll * .4 - g.sling * Math.sin(w - .45)];
      p.neck = [.03 - g.lean * .4, -g.chest * C * .4, roll * .1]; p.head = [g.chin - g.nod * Math.cos(2 * w - 1.3), -g.chest * C * .6, roll * .2 + g.sling * .6 * Math.sin(w - .8)];
      p.sway = [.05 + .035 * Math.cos(2 * w - 1.9), g.sway * Math.sin(w - 1.3)]; return bob;
    },
  };
}
const SLOW = { travel: 1.04, reach: .280, off: .62, flat: .10, rise: .36, strike: .17, push: .60, lift: .030, track: .080, toeOut: .12, yaw: .07, chest: .05, roll: .030, shift: .030, lean: .075, stoop: .10, nod: .012, sling: .022, chin: .05, sway: .045, tall: .982 };
const BRISK = { travel: 1.34, reach: .355, off: .60, flat: .10, rise: .32, strike: .30, push: .82, lift: .052, track: .072, toeOut: .10, yaw: .10, chest: .08, roll: .044, shift: .026, lean: .045, stoop: .03, nod: .018, sling: .030, chin: -.02, sway: .040, tall: .988 };
const glide = gait(SLOW), stride = gait(BRISK);

/** The staff goes down with the left foot, stays nailed to the pavement while he passes it, then swings through. */
function walkPose(ph) {
  const p = copy(), w = TAU * ph, on = .55, z0 = .44, z1 = z0 - SLOW.travel * on; glide.body(p, ph);
  let bz, lift = 0; if (ph <= on) bz = z0 - SLOW.travel * ph; else { const s = (ph - on) / (1 - on), k = -SLOW.travel * (1 - on); bz = herm(z1, z0, k, k, s); lift = .085 * Math.sin(PI * s) ** 2; }
  Object.assign(p, staff(-.455, bz, -.410, .300 + .055 * Math.cos(w - .2), lift));
  p.L = [.325, .968, .035 - .085 * Math.cos(w - .25)]; p.Lh = [.08 * Math.cos(w - 1.2) - .05, 0, 0]; return p;
}
// Scythe over the right shoulder, hand low on the snath, blade hanging behind.
const CARRY = { G: [-.222, 1.400, .305], U: [-.02, .55, -.84], V: [-.12, -1, -.45], sl: [-.62, 0], Rp: [-.75, -.65, .05], spine: [.02, .01, -.010], chest: [-.02, .03, .022], neck: [.02, 0, 0], head: [.01, 0, -.02] };
function marchPose(ph) {
  const p = copy(CARRY), w = TAU * ph, bob = stride.body(p, ph), a = Math.cos(w - .12);
  p.G[1] += bob * .9 + .004 * Math.sin(2 * w - 1.2); p.G[0] += p.hip[0] * .8;
  p.L = [.335, .975 + .035 * a * a, .055 - .200 * a]; p.Lh = [-.08 + .10 * Math.cos(w - 1.1), 0, 0]; p.cu = [.45, .5, .5, .55, .25]; return p;
}

// ───────────────────────── things he does ─────────────────────────
const AT_MASK = { L: [.165, 1.600, .215], Lp: [.7, -.7, .15], palm: [-.5, .1, -1, 1], cu: [.45, .55, .55, .60, .35], Lh: [0, 0, 0] };
const BELLY = { L: [.050, 1.170, .285], Lp: [.9, -.35, .1], palm: [0, 0, -1, 1], cu: [.25, .25, .30, .30, .1], Lh: [0, 0, 0] };
const WATCH = { L: [.085, 1.385, .335], Lp: [.8, -.6, .15], palm: [0, -1, .35, 1], cu: [.7, .7, .8, .8, .5], Lh: [0, 0, 0], sv: [.085] };
const LOOKDOWN = { neck: [.18, .05, 0], head: [.30, .10, .03] };
const tremble = (ph, n) => Math.sin(ph * n * TAU);
const during = (ph, a, b, e = .05) => ss(a, a + e, ph) * ss(b, b - e, ph);

const stand = keyed([[0, {}], [1, {}]], (p, ph) => {
  const w = TAU * ph, s = Math.sin(w); breathe(p, w * 2); p.hip[0] += .010 * s; p.root[2] += .010 * s; p.spine[2] -= .010 * s; p.head[1] += .05 * s; p.head[2] += .020 * Math.sin(2 * w); p.sway[1] += .016 * Math.sin(w); p.sway[0] += .010 * Math.sin(2 * w); p.L[2] += .008 * s;
});
const carry = keyed([[0, CARRY], [1, CARRY]], (p, ph) => { const w = TAU * ph, s = Math.sin(w); breathe(p, w * 2, .8); p.G[1] += .005 * Math.sin(w * 2); p.hip[0] += .012 * s; p.root[2] += .012 * s; p.spine[2] -= .012 * s; p.head[1] += .16 * s; p.sway[1] += .014 * s; });

const UP1 = { G: [-.400, 1.240, .340], U: [-.10, .98, .10], sl: [-.10, 0], hip: [.012, .034, 0], chest: [.10, .05, -.02] };
const UP2 = { G: [-.360, 1.480, .400], U: [-.22, .90, -.30], V: [-.75, -.50, -.45], sl: [-.40, 0], Rp: [-.75, -.6, -.1], chest: [-.03, .10, .03], hip: [.012, .010, 0] };
const UP3 = { ...CARRY, G: [-.226, 1.440, .315], U: [-.03, .66, -.75], hip: [.012, .012, 0] };
const shoulderUp = keyed([[0, {}], [.18, UP1], [.50, UP2], [.72, UP3], [.84, { ...CARRY, G: [-.222, 1.385, .305], hip: [.012, .030, 0], chest: [.03, .02, .03], head: [.05, 0, -.02] }], [1, CARRY]]);
const shoulderDown = keyed([[0, CARRY], [.16, UP3], [.42, UP2], [.70, { ...UP1, G: [-.405, 1.235, .30] }], [.84, { hip: [.012, .034, 0], chest: [.11, .02, -.02], head: [.12, 0, .01] }], [1, {}]]);

// Head first, body long after. It stops dead, tilts, and takes its time coming back.
const GAZE = { neck: [.02, -.30, 0], head: [.02, -.62, .02], chest: [.05, -.10, -.01], spine: [.05, -.05, -.014] };
const turnHead = keyed([[0, {}], [.10, {}], [.34, GAZE], [.50, { ...GAZE, head: [.02, -.63, .02] }], [.60, { ...GAZE, head: [.05, -.63, .24] }], [.76, { ...GAZE, head: [.05, -.64, .25] }], [1, {}]], breath(3, .8));

const POINT = { L: [.205, 1.485, .535], Lp: [.7, -.7, -.1], palm: [0, -1, 0, .9], cu: [-.04, .02, 1.35, 1.45, .7], Lh: [0, 0, 0], neck: [.02, .04, 0], head: [.10, .05, 0], chest: [.04, -.10, .02], spine: [.05, -.05, 0], hip: [.020, .014, .010] };
const point = keyed([[0, {}], [.09, { L: [.330, .975, -.010], chest: [.06, .07, -.01], cu: [.3, .4, .5, .6, .2] }], [.27, { ...POINT, L: [.215, 1.525, .515] }], [.36, POINT], [.70, { ...POINT, L: [.203, 1.480, .537], head: [.13, .05, .06] }], [.88, { L: [.320, 1.080, .200], cu: [.2, .3, .7, .8, .3] }], [1, {}]], breath(2, .7));

const CALL = { L: [.215, 1.300, .400], Lp: [.7, -.8, -.2], palm: [-.25, 1, .1, 1], cu: [.10, .15, 1.45, 1.45, .6], Lh: [0, 0, 0], neck: [.08, 0, 0], head: [.10, .06, .10], spine: [.08, 0, 0], chest: [.07, -.04, 0] };
const beckon = keyed([[0, CALL], [.5, { ...CALL, head: [.13, .06, .14] }], [1, CALL]], (p, ph) => { // two slow curls, then a wait
  const c = during(ph, .06, .34, .13) + during(ph, .38, .66, .13); p.cu[0] += 1.15 * c; p.cu[1] += 1.30 * c; p.L[1] += .012 * c; p.L[2] -= .022 * c; breathe(p, ph * TAU, .7);
});

// A mower's swing: wind up to the right, one low arc across the pavement in front, and through to the left.
const both = { jn: [1, -1.04], Rp: [-.8, -.4, -.4], Lp: [.8, -.3, -.3] };
const sweep = keyed([[0, {}],
  [.13, { ...both, jn: [.5, -.70], G: [-.380, 1.270, .380], U: [-.62, .70, -.10], V: [-.10, -.75, .60], sl: [-.38, 0], hip: [-.010, .030, 0], chest: [.05, -.16, 0], spine: [.05, -.08, 0] }],
  [.30, { ...both, G: [-.330, 1.110, .390], U: [-.86, -.42, .30], V: [.30, 0, .95], sl: [-.76, 0], hip: [-.045, .070, -.01], root: [.04, -.16, 0], spine: [.10, -.24, 0], chest: [.10, -.30, 0], neck: [.02, .10, 0], head: [.06, .18, 0] }],
  [.38, { ...both, G: [-.345, 1.115, .375], U: [-.90, -.40, .20], V: [.20, 0, .97], sl: [-.76, 0], hip: [-.055, .080, -.015], root: [.04, -.19, 0], spine: [.10, -.27, 0], chest: [.10, -.33, 0], neck: [.02, .14, 0], head: [.06, .24, 0] }],
  [.50, { ...both, G: [-.070, 1.130, .620], U: [0, -.55, .83], V: [1, 0, 0], sl: [-.76, 0], hip: [.010, .095, .02], root: [.07, .02, 0], spine: [.13, .02, 0], chest: [.12, .04, 0], neck: [0, 0, 0], head: [.04, -.02, 0], sway: [0, -.08] }],
  [.62, { ...both, G: [.095, 1.140, .510], U: [.82, -.38, .43], V: [.46, 0, -.88], sl: [-.76, 0], hip: [.055, .070, .01], root: [.05, .18, 0], spine: [.10, .24, 0], chest: [.10, .32, 0], neck: [0, -.06, 0], head: [.05, -.10, 0], sway: [0, -.05] }],
  [.70, { ...both, G: [.085, 1.150, .465], U: [.88, -.32, .34], V: [.36, 0, -.93], sl: [-.76, 0], hip: [.060, .062, .01], root: [.05, .20, 0], spine: [.10, .25, 0], chest: [.09, .34, 0], neck: [0, -.10, 0], head: [.05, -.16, 0] }],
  [.83, { ...both, jn: [.5, -.70], G: [-.280, 1.220, .470], U: [.20, .60, .77], V: [-.35, -.85, .25], sl: [-.40, 0], hip: [.020, .035, .01], chest: [.07, .06, 0] }],
  [.93, { G: [-.390, 1.200, .310], U: [-.02, .99, .08], V: [-.68, -.15, -.60], hip: [.012, .010, 0] }], [1, {}]]);

// Lifted clear of his own hood, two whirls round its axis, and down with a thump.
const TWO = 2 * TAU, HIGH = { G: [-.460, 1.560, .270], U: [-.16, .98, .06], Rp: [-.8, -.6, -.1], hip: [.020, -.002, 0], chest: [-.05, -.06, .05], head: [-.10, -.22, .05], L: [.400, 1.010, .030] };
const spin = keyed([[0, {}], [.10, { hip: [.012, .055, 0], chest: [.12, .02, 0], sl: [0, .30] }], [.28, { ...HIGH, sl: [0, -.9] }], [.66, { ...HIGH, G: [-.455, 1.550, .275], sl: [0, -TWO + .5] }], [.74, { ...HIGH, sl: [0, -TWO - .15] }], [.84, { hip: [.012, .050, 0], chest: [.14, .02, -.02], head: [.16, 0, 0], sl: [0, -TWO + .04] }], [.91, { hip: [.012, .010, 0], chest: [.04, .02, -.01], sl: [0, -TWO] }], [1, { sl: [0, -TWO] }]]);

const IMPATIENT = { hip: [.022, .014, 0], chest: [.03, .06, -.02], head: [.04, .22, .06], neck: [.03, .08, 0], root: [.015, .02, .040], spine: [.04, .02, -.030] };
const tapStaff = keyed([[0, IMPATIENT], [.70, { ...IMPATIENT, head: [.02, -.10, -.05] }], [1, IMPATIENT]], (p, ph) => {
  for (const [t, h] of [[.04, .075], [.21, .065], [.38, .080]]) { const u = (ph - t) / .15; if (u > 0 && u < 1) p.G[1] += h * (u < .62 ? Math.sin(HALF * u / .62) : 1 - ((u - .62) / .38) ** 2); const hit = ph - t - .15; if (hit > 0) { const k = Math.exp(-hit * 26) * Math.sin(hit * 70) * ss(1, .8, ph); p.chest[0] += .022 * k; p.head[0] += .040 * k; } }
  p.cu[0] += .5 * Math.max(0, Math.sin(ph * 6 * TAU)); breathe(p, ph * TAU, .8);
});

const LOOM = { hip: [.010, .050, -.075], root: [.20, -.03, .01], spine: [.24, 0, -.01], chest: [.24, .02, 0], neck: [-.05, 0, 0], head: [-.16, 0, .05], L: [.400, 1.050, .080], Lp: [.9, -.2, -.5], cu: [.55, .70, .60, .75, .30] };
const loom = keyed([[0, LOOM], [.30, { ...LOOM, head: [-.10, .10, .20], spine: [.26, .02, -.01] }], [.45, { ...LOOM, head: [-.10, .10, .21], spine: [.26, .02, -.01] }], [.75, { ...LOOM, head: [-.14, -.10, -.14] }], [1, LOOM]], (p, ph) => { breathe(p, ph * 2 * TAU, 1.3); p.cu[0] += .18 * Math.sin(ph * 3 * TAU); p.cu[2] += .16 * Math.sin(ph * 3 * TAU - .8) + .16 * Math.sin(.8); });

const BOW = { ...BELLY, hip: [.010, .030, -.120], root: [.42, 0, 0], spine: [.36, 0, 0], chest: [.26, 0, 0], neck: [.10, 0, 0], head: [.22, 0, 0] };
const bow = keyed([[0, {}], [.12, { L: [.440, 1.180, .230], palm: [0, 1, .4, .8], chest: [-.02, .02, 0], head: [-.05, 0, 0], Lp: [.7, -.6, -.4] }], [.40, BOW], [.62, { ...BOW, head: [.26, 0, .02] }], [.86, { chest: [.02, .02, 0], head: [-.02, 0, 0], L: [.330, 1.000, .120], hip: [.012, .010, 0] }], [1, {}]], breath(1, .5));

const OVER = { ...WATCH, ...LOOKDOWN, G: [.128, 1.500, .410], U: [0, 1, .03], V: [-1, 0, -.15], Rp: [-.9, -.3, .1] };
const checkWatch = keyed([[0, {}], [.07, { L: [.345, .930, .040], chest: [.07, .04, 0] }], [.17, { ...WATCH, L: [.100, 1.440, .345], sv: [.02], ...LOOKDOWN }], [.22, { ...WATCH, L: [.085, 1.365, .340], sv: [.10], ...LOOKDOWN }], [.27, { ...WATCH, ...LOOKDOWN }], [.52, { ...WATCH, ...LOOKDOWN }],
  // The right fist comes over, staff and all, and raps the glass.
  [.585, { ...OVER, G: [-.160, 1.500, .470] }], [.63, { ...OVER, rap: [1, .050] }], [.665, { ...OVER, rap: [1, 0] }], [.70, { ...OVER, rap: [1, .050] }], [.735, { ...OVER, rap: [1, 0] }], [.775, { ...OVER, G: [-.100, 1.500, .470], rap: [0, .050] }],
  [.82, { ...WATCH, ...LOOKDOWN, G: [-.300, 1.330, .400], U: [.02, 1, .03], V: [-.95, 0, -.3] }], [.89, { L: [.290, 1.120, .200], sv: [.03], chest: [.09, 0, 0], head: [.14, 0, 0] }], [1, {}]], (p, ph) => { const k = during(ph, .29, .51, .06); p.head[1] += .22 * k * Math.sin((ph - .30) * 13 * TAU); breathe(p, ph * 2 * TAU, .6); });

const FIX = { ...AT_MASK, tm: [1], neck: [.08, .05, 0], head: [.10, .05, .06], chest: [.05, .04, 0] };
const adjustMask = keyed([[0, {}], [.10, { mk: [-.004, .03, .05], head: [.12, .10, .05], L: [.330, 1.000, .110] }], [.26, { ...FIX, mk: [-.004, .03, .05] }], [.36, { ...FIX, mk: [.004, 0, .10], L: [.172, 1.612, .218] }], [.46, { ...FIX, mk: [-.006, .02, -.09], L: [.156, 1.588, .218], head: [.10, .05, -.06] }], [.56, { ...FIX, mk: [.007, -.02, .05], L: [.168, 1.614, .216] }], [.64, { ...FIX, mk: [0, 0, 0] }], [.72, { ...FIX, tm: [0], L: [.200, 1.590, .275], cu: [.15, .2, .2, .3, .1] }], [.86, { L: [.330, 1.080, .190], head: [0, .10, -.04] }], [1, {}]], breath(2, .7));

// Up outside the shoulder, the foot of the snath swung in behind him, and up and down between the shoulder blades.
const ITCH = { G: [-.360, 1.720, -.100], U: [-.33, .39, .06], V: [-1, 0, .1], sl: [.10, 0], Rp: [-.9, .1, .1], hip: [-.010, .040, .02], spine: [.10, -.05, .05], chest: [.10, -.08, .05], neck: [.04, -.06, 0], head: [-.12, -.16, .14], L: [.370, 1.000, .090], cu: [.5, .6, .6, .7, .2] };
const scratch = keyed([[0, {}], [.10, { sway: [0, .03], chest: [.02, .10, .06], spine: [.05, .04, .04], head: [.05, -.10, .10] }], [.18, { G: [-.500, 1.620, .240], U: [-.05, 1, .05], V: [-1, 0, -.2] }], [.26, { ...ITCH, G: [-.500, 1.720, .020], U: [.25, .90, .35] }], [.36, ITCH], [.74, ITCH], [.82, { ...ITCH, G: [-.500, 1.720, .020], U: [.25, .90, .35] }], [.90, { G: [-.460, 1.500, .260], U: [-.02, 1, 0], V: [-1, 0, -.3], chest: [-.02, 0, 0], head: [-.06, 0, 0] }], [1, {}]], (p, ph) => {
  const k = during(ph, .36, .76, .05), s = Math.sin((ph - .36) * 12.5 * TAU); p.sl[0] += .065 * s * k; p.G[1] += .020 * s * k; p.chest[2] += .035 * s * k; p.head[2] += .030 * Math.sin((ph - .36) * 12.5 * TAU - .9) * k; p.hip[0] += .010 * s * k;
});

const WAVE = { L: [.375, 1.590, .205], Lp: [.6, -1, 0], palm: [.1, .1, 1, 1], cu: [.05, .08, .06, .10, -.25], Lh: [0, 0, 0], chest: [.00, .05, -.05], spine: [.03, .02, -.03], neck: [.02, .03, .03], head: [.00, .04, .13], hip: [.022, .014, 0] };
const wave = keyed([[0, WAVE], [1, WAVE]], (p, ph) => { const w = ph * 3 * TAU, s = Math.sin(w); p.Lh[0] += .34 * s; p.L[0] += .040 * Math.sin(w + .5); p.head[2] += .035 * Math.sin(ph * TAU); p.cu[2] += .10 * Math.max(0, Math.sin(w - .6)); breathe(p, ph * TAU, .8); });

const THUMB = { L: [.290, 1.345, .360], Lp: [.8, -.6, -.3], palm: [-1, 0, -.15, 1], cu: [1.45, 1.40, 1.45, 1.40, -.75], Lh: [0, 0, 0], hip: [.026, .010, 0], root: [.0, .10, .035], spine: [.01, .05, -.020], chest: [-.05, .06, -.03], neck: [0, -.04, 0], head: [.01, -.10, .13] };
const pose = keyed([[0, THUMB], [.38, THUMB], [.46, { ...THUMB, L: [.290, 1.320, .345], hip: [.010, .032, 0], head: [.06, -.06, 0] }], [.54, { ...THUMB, L: [.310, 1.420, .390], chest: [-.07, .02, .02], head: [-.02, -.04, -.17], hip: [-.004, .006, 0] }], [.60, { ...THUMB, L: [.300, 1.395, .380], chest: [-.05, .02, .02], head: [.01, -.04, -.14], hip: [-.004, .010, 0] }], [.88, { ...THUMB, L: [.300, 1.395, .380], chest: [-.05, .02, .02], head: [.01, -.04, -.14], hip: [-.004, .010, 0] }], [1, THUMB]], breath(2, .5));

/** Two bars of a groove that is a little late and entirely in the shoulders. */
function dancePose(ph) {
  const p = copy(), w = TAU * ph * 2, s = Math.sin(w), beat = Math.abs(Math.sin(w)) ** 1.5, late = Math.sin(w - .55), bar = Math.sin(TAU * ph);
  p.hip = [.045 * s, .020 + .040 * (1 - beat), .010 * bar]; p.root = [.03, .10 * bar, .055 * s]; p.spine = [.05, -.05 * bar, -.060 * s - .030 * late]; p.chest = [.03 + .05 * beat, -.14 * s, .110 * late];
  p.neck = [.05 - .05 * beat, .05 * s, -.05 * late]; p.head = [.04 + .11 * Math.sin(2 * w - .9), .10 * bar, -.08 * late];
  p.L = [.360 + .02 * s, 1.205 + .055 * Math.sin(w + .4), .250 + .040 * s]; p.Lp = [.9, -.3, -.6]; p.palm = [-1, -.2, 0, .8]; p.cu = [.95, 1.0, 1.0, 1.05, .5];
  const lift = .070 * Math.max(0, Math.sin(w + .3)) ** 1.4; Object.assign(p, staff(-.452, .300, -.405 + .015 * s, .285, lift)); p.heel = [.30 * Math.max(0, -s) ** 1.6, .36 * Math.max(0, s) ** 1.6]; p.sway = [0, -.05 * late]; return p;
}

const MIRTH = { ...BELLY, spine: [.10, 0, 0], chest: [-.04, .02, 0], neck: [-.06, 0, 0], head: [-.20, .04, .04], jaw: [.14], hip: [.012, .026, 0] };
const chuckle = (p, x, k) => { const s = Math.sin(x), up = .5 + .5 * s; p.cm[0] += .012 * up * k; p.chest[0] += .030 * s * k; p.head[0] += .045 * Math.sin(x - .7) * k; p.jaw[0] += .10 * up * k; p.hip[1] += .007 * up * k; };
const laugh = keyed([[0, MIRTH], [.42, { ...MIRTH, spine: [.24, .02, 0], chest: [.12, 0, .02], neck: [.04, 0, 0], head: [.06, -.04, -.06], hip: [.012, .044, -.02] }], [.60, { ...MIRTH, spine: [.24, .02, 0], chest: [.12, 0, .02], neck: [.04, 0, 0], head: [.06, -.04, -.06], hip: [.012, .044, -.02] }], [1, MIRTH]], (p, ph) => chuckle(p, ph * 7 * TAU, 1));

// Staff hugged in close, left hand rubbing the other arm for warmth.
const COLD = { ...staff(-.360, .300, -.300, .330), L: [-.085, 1.335, .270], Lp: [.7, -.7, .3], palm: [-.45, 0, -1, 1], cu: [.35, .35, .40, .40, .2], Lh: [0, 0, 0], hip: [.006, .040, 0], spine: [.12, 0, 0], chest: [.14, -.06, 0], neck: [.10, 0, 0], head: [.08, -.02, 0], cm: [.012] };
const shiver = keyed([[0, COLD], [1, COLD]], (p, ph) => { const r = Math.sin(ph * 4 * TAU), t = tremble(ph, 13), u = Math.sin(ph * TAU); p.L[1] += .055 * r; p.L[0] -= .012 * r; p.chest[1] += .010 * t; p.chest[2] += .007 * tremble(ph, 11); p.head[1] += .022 * t; p.jaw[0] += .035 * (1 + tremble(ph, 15)); p.hip[1] += .010 * u; p.hip[0] += .008 * u; p.sway[1] += .010 * t; });

const AHH = { chest: [-.12, .02, 0], neck: [-.12, 0, 0], head: [-.24, 0, .03], spine: [-.03, 0, 0], jaw: [.12], cm: [.014], hip: [.012, .004, -.015] };
const CHOO = { hip: [.010, .070, -.050], root: [.12, 0, 0], spine: [.30, 0, 0], chest: [.28, 0, 0], neck: [.16, 0, 0], head: [.26, 0, 0], jaw: [.20], mk: [-.022, .10, .20], L: [.390, 1.040, -.030], cm: [-.008] };
const RESET = { ...AT_MASK, tm: [1], neck: [.10, .02, 0], head: [.14, .04, 0], chest: [.07, .02, 0] };
const sneeze = keyed([[0, {}], [.10, { ...AHH, head: [-.12, 0, .03], chest: [-.05, .02, 0], neck: [-.05, 0, 0] }], [.16, { ...AHH, head: [-.06, 0, .03], chest: [-.02, .02, 0], neck: [-.02, 0, 0] }], [.27, AHH], [.32, AHH], [.365, CHOO], [.41, { ...CHOO, spine: [.24, 0, 0], head: [.16, 0, 0], jaw: [.05] }], [.50, { mk: [-.022, .10, .20], head: [.05, 0, 0], chest: [.05, .02, 0] }], [.57, { mk: [-.022, .10, .20], head: [.05, .10, .08], chest: [.05, .02, 0], L: [.325, 1.000, .110] }], [.68, { ...RESET, mk: [-.022, .10, .20] }], [.76, { ...RESET, mk: [.006, -.02, -.05], L: [.172, 1.625, .216] }], [.81, { ...RESET, mk: [0, 0, 0] }], [.91, { L: [.330, 1.060, .180], head: [.04, 0, 0] }], [1, {}]]);

const freeze = keyed([[0, {}], [1, {}]], breath(2, .22));

const BOO = { L: [.440, 1.690, .235], Lp: [.7, -.8, -.1], palm: [0, -.1, 1, 1], cu: [.50, .75, .45, .75, .30], Lh: [-.25, 0, 0], G: [-.460, 1.650, .310], U: [-.06, .98, .16], Rp: [-.8, -.6, -.1], hip: [.010, .020, .055], root: [.10, 0, 0], spine: [.10, 0, 0], chest: [.02, 0, 0], neck: [-.02, 0, 0], head: [-.04, 0, 0], jaw: [.24], heel: [0, .22], cm: [.016] };
const startle = keyed([[0, {}], [.11, { hip: [.012, .095, -.040], spine: [.20, 0, 0], chest: [.18, 0, 0], head: [.18, 0, 0], L: [.300, 1.020, .130], cu: [.7, .8, .8, .9, .4] }], [.19, { ...BOO, L: [.455, 1.720, .225], hip: [.010, .006, .065] }], [.25, BOO], [.46, { ...BOO, head: [-.02, .06, .08] }], [.58, { ...MIRTH, head: [-.08, .02, .04], jaw: [.08] }], [.84, { ...MIRTH, head: [.02, -.06, -.04], jaw: [.08] }], [1, {}]], (p, ph) => {
  const h = during(ph, .22, .48, .04); p.L[1] += .010 * tremble(ph, 14) * h; p.G[1] += .008 * tremble(ph, 13) * h; chuckle(p, (ph - .56) * 13 * TAU, during(ph, .56, .90, .07));
});

// The same slow look, to the other side.
const GAZEL = { neck: [.02, .30, 0], head: [.02, .62, -.02], chest: [.05, .10, -.01], spine: [.05, .05, -.014] };
const turnHeadL = keyed([[0, {}], [.08, {}], [.30, GAZEL], [.52, { ...GAZEL, head: [.02, .63, -.02] }], [.63, { ...GAZEL, head: [.06, .62, -.22] }], [.80, { ...GAZEL, head: [.06, .61, -.23] }], [1, {}]], breath(3, .8));
const nod = keyed([[0, {}], [.16, { head: [.02, 0, .010], neck: [.03, 0, 0] }], [.36, { head: [.21, 0, .012], neck: [.10, 0, 0], chest: [.07, .02, -.010] }], [.54, { head: [.08, 0, .010], neck: [.05, 0, 0] }], [.70, { head: [.16, 0, .010], neck: [.08, 0, 0] }], [1, {}]], breath(1, .6));
// Both fists stacked on the staff before him, and most of his weight on them.
const LEAN = { ...staff(-.340, .400, -.250, .420), V: [-.9, 0, -.10], jn: [1, .085], Rp: [-.9, -.5, -.2], Lp: [.8, -.5, -.2], hip: [-.012, .024, .012], root: [.04, .02, .012], spine: [.09, 0, -.010], chest: [.10, -.05, 0], neck: [.05, 0, 0], head: [.05, .02, .03], L: [.120, 1.200, .280] };
const leanStaff = keyed([[0, LEAN], [.22, { ...LEAN, head: [.04, .30, .02], neck: [.05, .10, 0] }], [.40, { ...LEAN, head: [.04, .32, .03], neck: [.05, .10, 0], hip: [.006, .026, .012] }], [.62, { ...LEAN, head: [.05, -.26, .06], neck: [.05, -.10, 0], hip: [.008, .026, .012] }], [.80, { ...LEAN, head: [.05, -.28, .07], neck: [.05, -.10, 0] }], [1, LEAN]], breath(2, .9));
// On his feet and fast asleep: the head sinks by small steps, he sags, wakes with a start and pretends nothing happened.
const NODOFF = { ...LEAN, hip: [-.012, .052, .010], spine: [.13, 0, -.010], chest: [.14, -.04, 0], neck: [.20, 0, 0], head: [.36, .02, .05] };
const doze = keyed([[0, LEAN], [.18, { ...LEAN, neck: [.10, 0, 0], head: [.16, .02, .04] }], [.26, { ...LEAN, neck: [.10, 0, 0], head: [.14, .02, .04] }], [.44, { ...NODOFF, head: [.28, .02, .05] }], [.60, NODOFF], [.645, { ...LEAN, hip: [-.012, .010, .012], neck: [-.02, 0, 0], head: [-.08, .02, 0], cm: [.012] }], [.72, { ...LEAN, head: [.02, .26, 0] }], [.82, { ...LEAN, head: [.02, -.24, .02] }], [1, LEAN]], breath(3, .8));

const CLIPS = {
  stand: clip(6.4, 48, stand),
  walk: clip(1.60, 40, walkPose, { feet: glide.feet, travel: SLOW.travel }),
  march: clip(1.06, 32, marchPose, { feet: stride.feet, travel: BRISK.travel }),
  shoulderUp: clip(1.7, 32, shoulderUp, { once: true }),
  shoulderDown: clip(1.6, 32, shoulderDown, { once: true }),
  carry: clip(5.6, 40, carry),
  turnHead: clip(8.0, 56, turnHead),
  point: clip(4.6, 48, point, { once: true }),
  beckon: clip(3.4, 40, beckon),
  sweep: clip(4.4, 64, sweep, { once: true }),
  spin: clip(3.4, 64, spin, { once: true }),
  tapStaff: clip(2.8, 56, tapStaff),
  loom: clip(6.0, 40, loom),
  bow: clip(4.2, 44, bow, { once: true }),
  checkWatch: clip(6.2, 64, checkWatch, { once: true }),
  adjustMask: clip(4.0, 48, adjustMask, { once: true }),
  scratch: clip(4.6, 64, scratch, { once: true }),
  wave: clip(2.4, 40, wave),
  pose: clip(6.0, 48, pose),
  dance: clip(2.3, 48, dancePose),
  laugh: clip(2.8, 56, laugh),
  shiver: clip(2.2, 64, shiver),
  sneeze: clip(4.4, 64, sneeze, { once: true }),
  freeze: clip(7.0, 24, freeze),
  startle: clip(4.4, 64, startle, { once: true }),
  // Added later; everything above keeps its place.
  turnHeadL: clip(8.0, 56, turnHeadL),
  nod: clip(2.6, 32, nod, { once: true }),
  leanStaff: clip(8.0, 48, leanStaff),
  doze: clip(7.5, 64, doze),
};

export const REAPERS = Object.fromEntries(Object.entries(LOOKS).map(([name, S]) => [name, { bones: BONES, build: buildReaper(S), stride: SLOW.travel, clips: CLIPS, cap: 4 }]));
