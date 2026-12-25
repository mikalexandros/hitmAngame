// STREET CHARACTERS, part B: cartman (picks bins, pushes an overloaded cart), cupper (small, old, a paper cup), shadow (the charmer behind you).
// Everything they want is said with the body. Model space as in people.js: soles on y = 0, facing +z, +x is their left.
//
// STRAYS_B = { cartman: [look, look, look], cupper: [...], shadow: [...] }, look = { bones, build(lod), stride, clips, cap, height, body, radius }.
// SIGNATURE = { character: [{ clip, role, once, dur, reach }] }. CART = the shopping cart, a model of its own (see the end of the file).
//
// What a clip can carry besides frames, dur, once, stride and pose:
//   ends / starts   the clip whose first pose this one ends in or starts from, when that is not 'stand'
//   hand            [side, height, metres in front of their feet] of the hand that matters, at its closest
//   stride          metres per loop; NEGATIVE = they walk backwards while facing you
//   travel(phase)   once-clips that move: metres sideways to their own left (blockL > 0, blockR < 0); move them by it and the feet stay put
//   cart            1 = the cart belongs to this clip; cartAt(phase) => [x, z, yaw] of the cart's origin in their own space
//   wall            metres from the wall to their origin: behind them (seated clips, wallLean), beside them (wallHand, on `side`), in front (window)
//   as              this clip is another take of that one and may stand in for it
//   touch           true | 'l' | 'r': these arms mean to touch the own body or each other, see body.js
//   slide, turn     loops with planted feet: metres to their left / radians to their left per loop; carry the body exactly that far
// Clips named *R beside one without R, and flinch2, cower2, flee2, fall2, dead2 of cartman and shadow, are exact mirrors.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, ring, mix } from '../kit.js';
import { HAND, buildHand as sculptHand, features, face as someone, faceRows, browLine } from '../anatomy.js';

// ───────────────────────── small maths ─────────────────────────
const PI = Math.PI, TAU = PI * 2, HALF = PI / 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
/** Smoothstep; edges may be given high-to-low to get a falling ramp. */
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const smax = (a, b, k = .06) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;
const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mid3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Quaternions as [x, y, z, w]; angles in the order the crowd uses, YXZ.
const ID = [0, 0, 0, 1];
const qe = (x, y, z) => { const c1 = Math.cos(x / 2), s1 = Math.sin(x / 2), c2 = Math.cos(y / 2), s2 = Math.sin(y / 2), c3 = Math.cos(z / 2), s3 = Math.sin(z / 2); return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3]; };
const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qi = (q) => [-q[0], -q[1], -q[2], q[3]];
const qv = (q, v) => { const t = cross(q, v), x = 2 * t[0], y = 2 * t[1], z = 2 * t[2]; return [v[0] + q[3] * x + q[1] * z - q[2] * y, v[1] + q[3] * y + q[2] * x - q[0] * z, v[2] + q[3] * z + q[0] * y - q[1] * x]; };
const qax = (a, w) => { const s = Math.sin(w / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(w / 2)]; };
/** Shortest turn from unit vector a to unit vector b. */
const qto = (a, b) => {
  let w = 1 + dot(a, b), c = cross(a, b); if (w < 1e-5) { w = 0; c = cross(a, Math.abs(a[0]) < .8 ? [1, 0, 0] : [0, 0, 1]); }
  const l = Math.hypot(c[0], c[1], c[2], w); return [c[0] / l, c[1] / l, c[2] / l, w / l];
};
const qs = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], g = 1; if (d < 0) { d = -d; g = -1; }
  let p = 1 - t, q = t; if (d < .9995) { const w = Math.acos(d), s = Math.sin(w); p = Math.sin(p * w) / s; q = Math.sin(q * w) / s; } q *= g;
  const o = [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q, a[3] * p + b[3] * q], l = Math.hypot(o[0], o[1], o[2], o[3]); return [o[0] / l, o[1] / l, o[2] / l, o[3] / l];
};
const toE = ([x, y, z, w]) => {
  const m23 = 2 * (y * z - w * x), ax = Math.asin(clamp(-m23, -1, 1));
  return Math.abs(m23) < .9999999 ? [ax, Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z))] : [ax, Math.atan2(-2 * (x * z - w * y), 1 - 2 * (y * y + z * z)), 0];
};

/** Smooth curve through rows [t, v0, v1, ...] with no overshoot. Returns t => [v0, v1, ...]. */
function curve(K) {
  const n = K.length, m = K[0].length - 1, D = [], M = [];
  for (let i = 0; i < n - 1; i++) D.push(Array.from({ length: m }, (_, c) => (K[i + 1][c + 1] - K[i][c + 1]) / (K[i + 1][0] - K[i][0])));
  for (let i = 0; i < n; i++) M.push(Array.from({ length: m }, (_, c) => {
    if (i === 0) return D[0][c]; if (i === n - 1) return D[n - 2][c];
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
const thin = (a) => a.filter((_, i) => i % 2 === 0 || i === a.length - 1);
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

// ───────────────────────── sculpting tools (as in people.js) ─────────────────────────
// A "form" is (angle, height) => point; angle 0 is their left, 90 degrees the front, 270 the back.
// A "surf" is (u, v) => point, so that du x dv points outward. Things worn on the body lie on surfs.
const frontOf = (form) => (u, v) => { let lo = 0, hi = PI; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] > u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
const backOf = (form) => (u, v) => { let lo = PI, hi = TAU; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] < -u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
/** The whole form unrolled: u is metres along a circle of radius R, 0 at the middle of the front, + to their left. Goes right round to the back. */
const wrap = (form, R = .19) => (u, v) => form(HALF - u / R, v);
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

let distant = false; // while the far model is being built, edges are left without their bevel
/** A piece of cloth or a facial form laid on a surf: outline [[u,v],...], real edge thickness, small bevel, optional swell. */
function patch(b, surf, poly, { off = .004, th = .006, bevel = .002, inner = [], puff = 0, c = null, flat = false, roll = null } = {}) {
  if (distant) bevel = 0;
  let A = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; A += p[0] * q[1] - q[0] * p[1]; });
  if (A < 0) poly = poly.slice().reverse();
  const n = poly.length; c = c || [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  const at = (u, v, o, foot) => { if (roll && !foot) o += roll(u, v); if (!flat) return onSurf(surf, u, v, o); const p = surf(u, v); return [p[0], p[1], p[2] + o]; };
  const loop = (k, o, foot) => poly.map(([u, v]) => { const f = typeof k === 'function' ? k(u, v) : k; return at(c[0] + (u - c[0]) * f, c[1] + (v - c[1]) * f, o, foot); });
  const R = [loop(1, off - th, true), loop(1, off - bevel * .6)];
  if (bevel > 0) R.push(loop((u, v) => 1 - Math.min(.35, bevel / (Math.hypot(u - c[0], v - c[1]) || 1)), off));
  for (const k of inner) R.push(loop(k, off + puff * (1 - k * k)));
  const V = R.flat(), T = []; V.push(at(c[0], c[1], off + puff));
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) { const k = (j + 1) % n, a = i * n; T.push([a + j, a + k, a + n + k], [a + j, a + n + k, a + n + j]); }
  const a = (R.length - 1) * n; for (let j = 0; j < n; j++) T.push([a + j, a + (j + 1) % n, V.length - 1]);
  emit(b, V, T);
}
/** Long band down a surf: section(v) = [[u, lift], ...] closed. */
const strip = (b, surf, vs, section) => b.loft(vs.map((v) => section(v).map(([u, o]) => onSurf(surf, u, v, o))));
const taper = (a) => (t) => a[Math.round(t * (a.length - 1))];
/** Tube of elliptical rings on stations {p, d (direction), rx, rz, f}; f swells or pinches the front only: a fold. */
function sweep(b, st, n, opts) {
  return b.loft(st.map(({ p, d, rx, rz, f = 0 }) => {
    const u = unit(add([1, 0, 0], d, -d[0])), v = cross(d, u), o = [];
    for (let j = 0; j < n; j++) { const a = j / n * TAU, k = 1 + f * Math.max(0, Math.sin(a + .45)) ** 2; o.push(add(add(p, u, Math.cos(a) * rx * k), v, Math.sin(a) * rz * k)); }
    return o;
  }), opts);
}
/** One mass of hair: a tapering, ridged leaf that follows a path over the head. */
const LEAF = [[-1, -.1], [-.55, .75], [.15, 1], [.7, .6], [1, -.1], [0, -.9]];
function lock(b, pts, w, t, rows) {
  const C = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), R = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows, p = C.getPoint(u).toArray(), d = C.getTangent(u).toArray();
    let n = unit([p[0], (p[1] - .13) * .6, p[2] + .01]); n = unit(add(n, d, -dot(n, d)));
    const s = cross(d, n), f = Math.min(1, .45 + 2 * u) * (1 - .86 * ss(.55, 1, u));
    R.push(LEAF.map(([x, y]) => add(add(p, s, x * w * .5 * f), n, y * t * (.35 + .65 * f))));
  }
  b.loft(R);
}

// ───────────────────────── heads ─────────────────────────
// Head units are metres on a head with the chin at 0 and the skull top at .2355. The mouth opens along v = MOUTH, the eyes are real balls
// behind real lids, and brows, lids, jaw and the corners of the mouth each have a bone.
const ZC = -.012, MOUTH = .0450, EYE = [.0315, .1172], BALL = .0150;
function headPoint(a, yF, yB, w, zf, zb, pw) {
  const c = Math.cos(a), s = Math.sin(a), e = 2 / pw;
  return [spow(c, e) * w, yB + (yF - yB) * (1 + s) / 2, ZC + (s > 0 ? s ** e * (zf - ZC) : -((-s) ** e) * (ZC - zb))];
}
function headForm(K, F) {
  const k = curve(K);
  return (a, v) => { const [yB, w, zf, zb, pw] = k(v), p = headPoint(a, v, yB, w, zf, zb, pw), s = Math.sin(a); if (s > 0) p[2] += features(Math.abs(p[0]), v, F) * Math.min(1, s * 3); return p; };
}
/** Middle of the eyeball on a given head: the ball looks out of the socket by three millimetres, never more. */
const eyeOn = (form) => [EYE[0], EYE[1], frontOf(form)(EYE[0], EYE[1])[2] - BALL + .0034];
/** Skull rows [v, back height, half width, front z, back z, squareness], shaped per character: w = width, jaw = width below the cheeks, chin and mouth push the profile. */
const skull = ({ w = 1, jaw = 1, chin = 0, mouth = 0 }) => [
  [0, .060, .0515, .0825, -.060, 1.80], [.012, .066, .0590, .0912, -.070, 1.92], [.028, .076, .0640, .0868, -.078, 1.98], [.045, .086, .0670, .0880, -.084, 2.02], [.070, .100, .0695, .0870, -.091, 2.05], [.095, .114, .0712, .0862, -.096, 2.1],
  [.118, .128, .0715, .0876, -.099, 2.2], [.136, .141, .0725, .0920, -.100, 2.3], [.160, .162, .0755, .0930, -.1005, 2.3], [.185, .185, .0765, .0885, -.099, 2.2], [.205, .205, .0700, .0760, -.090, 2.1], [.222, .222, .0530, .0530, -.066, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
].map(([v, yB, W, zf, zb, pw]) => [v, yB, W * w * lerp(jaw, 1, ss(.03, .11, v)), zf + chin * ss(.035, .005, v) + mouth * bell(v - .045, .018), zb, pw]);

// Rows of the head mesh. The three rows at the mouth lie almost on top of each other; the middle one is pushed deep inside, and when the jaw drops they part.
const HEAD_ROWS = [
  [0, .006, .013, .021, .029, .0345, .0382, .0415, .0438, .04488, .0450, .04512, .0464, .0488, .0514, .0545, .058, .063, .0668, .0690, .0715, .0745, .079, .085, .092, .0965, .101, .1055, .110, .1145, .119, .1235, .1285, .134, .139, .146, .157, .172, .190, .210, .225, .2340],
  [0, .012, .0295, .0398, .0505, .066, .0745, .096, .118, .1365, .165, .200, .230],
];
const inMouth = (u, lw) => ss(lw * 1.06, lw * .62, u);
const flap = (n, g) => Array.from({ length: n }, (_, i) => g(i));

/** H = { form, F, tone { skin, lip, brow, iris, beard, warm }, brow, eye, asym, ears, earS }. One skin from chin to crown; colour, not extra pieces, makes lips, cheeks and shadow. */
function buildHead(b, D, W, H, lod) {
  const { form, F, tone } = H, vs = HEAD_ROWS[lod], n = lod ? 12 : 40, A = [], lw = F.lipW, asym = lod ? 0 : H.asym || 0;
  for (let j = 0; j < n; j++) { const t = j / n * TAU; A.push(t + (lod ? .5 : .6) * Math.cos(t)); } // points crowd toward the face
  const under = [[.026, .080, .034, .030, -.045], [.006, .062, .046, .068, -.056]].slice(lod), pit = mix(mix(PAL.oxblood, PAL.umber, .45), tone.skin, .10), mouth = mix(tone.skin, tone.lip, .66), low = mix(mouth, tone.skin, .22);
  const rings = under.map((u) => A.map((a) => headPoint(a, ...u, 1.8)));
  for (const v of vs) { const cut = lod ? 0 : v === MOUTH ? .013 : Math.abs(v - MOUTH) < .0003 ? .0012 : 0; rings.push(A.map((a) => { const p = form(a, v); if (cut && Math.sin(a) > 0) p[2] -= cut * inMouth(Math.abs(p[0]), lw); return p; })); }
  const shade = mix(tone.skin, PAL.umber, .18), warmth = tone.warm ?? .30;
  b.skin = W.face;
  b.paint(tone.skin).loft(rings, { colorAt: (i, j) => {
    if (i < under.length) return shade;
    const v = vs[i - under.length], p = rings[i][j], x = Math.abs(p[0]); if (Math.sin(A[j]) < 0) return null;
    if (!lod && Math.abs(v - MOUTH) < .0003) { const m = inMouth(x, lw); if (m > .02) return mix(tone.skin, pit, m * (v === MOUTH ? 1 : .62)); }
    const nostril = lod ? 0 : bell(x - .0070, .0038) * bell(v - .0684, .0022); if (nostril > .15) return mix(tone.skin, PAL.umber, .54 * nostril);
    const lip = ss(lw + .002, lw - .005, x) * ss(.0350, .0382, v) * ss(.0545, .0512, v), eye = bell(x - .031, .019) * bell(v - .1130, .0130), warm = Math.min(1, bell(x - .046, .018) * bell(v - .089, .016) + .9 * bell(x, .013) * bell(v - .076, .011));
    const fold = (F.fold || 0) * bell(x - .0168 - (.0730 - v) * .52, .0055) * ss(.034, .048, v) * ss(.081, .068, v), bag = (F.bag || 0) * bell(x - .031, .013) * bell(v - .0965, .0040), stub = tone.beard * .8 * ss(.068, .044, v) * ss(-.02, .02, p[2]);
    let c = tone.skin;
    if (warm > .05) c = mix(c, PAL.rust, .55 * warmth * warm);
    if (eye > .06) c = mix(c, mix(PAL.umber, PAL.rust, .4), .15 * eye);
    if (fold + bag > .05) c = mix(c, PAL.umber, Math.min(.16, .10 * (fold + bag)));
    if (stub > .01) c = mix(c, mix(PAL.umber, tone.brow, .4), stub);
    if (lip > .05) c = mix(c, v < MOUTH ? low : mouth, lip);
    return c;
  } });

  const face = frontOf(form), c = eyeOn(form), look = H.eye;
  for (const [q, s] of SIDES) b.at({ sx: s }, () => {
    b.skin = W.face; b.paint(tone.brow); b.at({ y: s * asym }, () => patch(b, face, lod ? thin(H.brow) : densify(H.brow, .012), { off: lod ? .0040 : .0024, th: .0075, bevel: .0014, inner: [.5], puff: .0007 }));
    b.skin = W.bone(q + 'Eye');
    if (lod) b.paint(mix(PAL.umber, PAL.ink, .6), { gloss: .2 }).ball({ r: BALL, x: c[0], y: c[1], z: c[2], seg: 6, rows: 4 });
    else b.at({ x: c[0], y: c[1], z: c[2] }, () => {
      const cap = (r, from, to, k) => b.loft([from, (from + to) / 2, to].map((t) => flap(k, (i) => { const a = i / k * TAU; return [Math.sin(t) * Math.cos(a) * r, Math.sin(t) * Math.sin(a) * r, Math.cos(t) * r]; })), { capStart: false });
      b.paint(mix(tone.skin, PAL.bone, .55), { gloss: .10 }).ball({ r: BALL, seg: 12, rows: 7 });
      b.paint(tone.iris, { gloss: .18 }); cap(BALL + .0003, look.iris / BALL, .02, 14); b.paint(mix(PAL.ink, tone.iris, .12), { gloss: .25 }); cap(BALL + .0006, .19, .02, 9);
      b.paint(PAL.white, { glow: .22 }).ball({ r: .0010, x: s * .0024, y: .0026, z: BALL - .0002, seg: 5, rows: 3 }); // the light comes from the same side in both eyes
      // Lids are thin shells round the ball, so they close and follow the gaze like real ones.
      const lid = (edge, far, tint, rim) => { const row = (al, r) => flap(9, (i) => { const k = lerp(-1.42, 1.42, i / 8), t = al(Math.max(.02, Math.cos(k)) ** .55); return [r * Math.sin(k), r * Math.cos(k) * Math.sin(t), r * Math.cos(k) * Math.cos(t)]; }); b.paint(tint).loft([row((k) => edge * k, BALL - .0004), row((k) => edge * k, BALL + .0012), ...[.12, .35, .65, 1].map((g) => row((k) => lerp(edge * k, far, g), BALL + .0014))], { closed: false, colorAt: (i) => (i < 2 ? rim : null) }); };
      b.skin = W.bone(q + 'Lid'); lid(Math.asin(look.up / BALL), 1.85, mix(tone.skin, PAL.umber, .10), mix(tone.skin, PAL.umber, .62));
      b.skin = W.bone('low'); lid(-Math.asin(look.down / BALL), -1.60, mix(tone.skin, mix(PAL.umber, PAL.rust, .5), .07), mix(tone.skin, PAL.rust, .16));
    });
    if (H.ears !== false) { b.skin = W.bone('head'); b.at({ x: form(0, .107)[0] - .003, y: .1055, z: -.0170, ry: HALF - .42, rx: -.08, s: H.earS || 1 }, () => {
      const k = lod ? 6 : 12, lay = lod ? [[.7, -.010], [1, .007], [.5, .008]] : [[.55, -.012], [.95, .001], [1, .007], [.84, .0095], [.62, .0040], [.25, .0015]];
      const rim = (t, g, z) => { const S = Math.sin(t); return [Math.cos(t) * .0170 * g * (1 + .22 * S), S * .0315 * g, z]; };
      b.paint(mix(tone.skin, PAL.rust, .12)).loft(lay.map(([g, z]) => flap(k, (i) => rim(i / k * TAU, g, z))), { capStart: false, colorAt: (i) => (i >= 4 ? shade : null) });
      if (!lod) { b.tube(flap(8, (i) => rim(lerp(3.45, -1.05, i / 7), .93, .0095)), taper([.0014, .0024, .0027, .0027, .0026, .0024, .0021, .0014]), 5); b.tube(flap(5, (i) => rim(lerp(1.75, -.75, i / 4), .60, .0066)), taper([.0010, .0021, .0024, .0021, .0012]), 5); }
    }); }
  });
  if (lod) return;
  // One uneven row of upper teeth just behind the lip: seen only when the mouth opens.
  b.skin = W.bone('head'); b.paint(mix(PAL.bone, PAL.ochre, .26), { k: .86 });
  b.loft(flap(9, (i) => { const u = lerp(-.80, .80, i / 8) * lw, z = face(u, .0480)[2] - .0085, y0 = .0430 + .0006 * Math.sin(i * 2.7); return [[u, y0, z], [u, .0510, z + .0010], [u, .0510, z - .004], [u, y0, z - .004]]; }));
}

/** Neck with the two cords that run from the collarbones up behind the ears. Follows the forward carriage of the head. */
function neck(b, D, W, skin, lod) {
  const y0 = D.neckY - .045, y1 = D.headY + .062 * D.headS, z0 = -.018, z1 = D.headZ - .016, r = D.neckR, n = lod ? 8 : 18, st = lod ? [0, .5, 1] : [0, .28, .5, .74, 1];
  b.skin = W.neck; b.paint(mix(skin, PAL.umber, .14)).loft(st.map((t) => flap(n, (j) => {
    const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a), k = r * (1.28 - .30 * ss(0, .55, t)) + .0034 * bell(Math.abs(Math.atan2(c, s)) - lerp(.30, 1.60, t), .34) + .0036 * bell(Math.atan2(c, s), .30) * bell(t - .62, .16);
    return [c * k, lerp(y0, y1, t), lerp(z0, z1, t) + s * k * .97];
  })), { capStart: false, capEnd: false });
}

/** Beard: a shell that starts inside the skin along a hairline under the mouth, thickens over the jaw and hangs below the chin as one broken mass. */
function beard(b, W, H, lod, { drop, wide = .052, thick = .012, col, low = 0 }) {
  const { form } = H, n = lod ? 8 : 22, m = lod ? 2 : 7, line = curve([[0, .0325], [.22, .0338], [.40, .0425], [.62, .0610 - low], [.90, .0840 - low], [1.25, .1060 - low], [1.75, .1200 - low]]), a0 = -.20, sw = PI + .40;
  const R = [];
  for (const q of lod ? [0, .4, 1] : [0, .10, .30, .60, .85, 1]) {
    const f = flap(n + 1, (j) => {
      const a = a0 + sw * j / n, d = Math.abs(a - HALF), y = lerp(line(d)[0], .002, q), p = form(a, y), o = unit([p[0], (p[1] - .07) * .35, p[2] + .012]);
      return add(p, o, q === 0 ? -.004 : thick * ss(-.10, .45, q) * (.45 + .55 * Math.cos(Math.min(HALF, d * .8))) * (1 + .20 * Math.cos(9 * a + q * 4)));
    });
    R.push([...f, ...flap(m, (j) => { const a = a0 + sw * (1 - (j + 1) / (m + 1)), p = form(a, lerp(line(Math.abs(a - HALF))[0], .002, q)); return [p[0] * .6, p[1] - .004, p[2] * .6]; })]);
  }
  const hang = curve([[0, wide * 1.02, .052, .034], [.25, wide, .050, .038], [.6, wide * .78, .040, .046], [.88, wide * .42, .026, .052], [1, wide * .12, .010, .054]]);
  for (const h of lod ? [.2, .65, 1] : [.12, .32, .54, .74, .90, 1]) {
    const [rx, rz, zc] = hang(h), wave = (a) => 1 + .10 * Math.cos(7 * a + h * 5);
    R.push([...flap(n + 1, (j) => { const a = PI * j / n; return [Math.cos(a) * rx * wave(a), -drop * h - .010 * Math.cos(5 * a) * h, zc + Math.sin(a) * rz * wave(a)]; }), ...flap(m, (j) => { const a = PI + PI * (j + 1) / (m + 1); return [Math.cos(a) * rx, -drop * h, zc + Math.sin(a) * rz * .55]; })]);
  }
  b.skin = W.face; b.paint(col, { gloss: .03 }).loft(R, { capStart: false, colorAt: (i, j) => (j % 5 === 2 && i > 1 ? mix(col, PAL.umber, .22) : null) });
}
/** Moustache: two heavy locks from under the nose, past the corners of the mouth. */
function moustache(b, W, H, lod, { col, w = .017, end = [.036, .038], t = .0058 }) {
  const face = frontOf(H.form), at = (u, v, o) => { const p = face(u, v); return [p[0], p[1], p[2] + o]; };
  b.skin = W.face; b.paint(col);
  for (const s of [1, -1]) b.at({ sx: s }, () => lock(b, [at(-.001, .0590, .0015), at(.012, .0578, .0045), at(.025, .0515, .0050), at(end[0], end[1], .0035)], w, t, lod ? 3 : 7));
}
/** Loose hair hanging from under a hat, from temple to temple round the back. */
function fringe(b, W, H, lod, { col, from = .150, to = .060, n = 11, w = .036, out = .006, gap = .40 }) {
  if (lod) n = Math.ceil(n / 2);
  b.skin = W.bone('head');
  for (let i = 0; i < n; i++) {
    const a = PI + gap + (PI - 2 * gap) * i / (n - 1), e = to + .016 * Math.sin(i * 2.4), g = (v, o) => { const p = H.form(a, Math.max(v, .02)), q = unit([p[0], 0, p[2] + .01]); return [p[0] + q[0] * o, Math.min(p[1], v), p[2] + q[2] * o]; };
    b.paint(mix(col, i % 3 === 1 ? PAL.umber : col, .22), { gloss: .04 }); lock(b, [g(from, .001), g(lerp(from, e, .35), out), g(lerp(from, e, .7), out + .003), g(e, out - .003 + .006 * (i % 2))], lod ? w * 1.9 : w, .0075, lod ? 2 : 5);
  }
}
/** Rings of a hat: rows [y, rx, rz, z]; tilt lifts the front, rib knits it. */
const hatRings = (b, rows, n, { tilt = 0, rib = 0, x = 0, roll = 0, cap = true } = {}) => b.loft(rows.map(([y, rx, rz, z = -.004, r = 0]) => flap(n, (j) => { const a = j / n * TAU, k = 1 + (j % 2 ? rib : -rib) * r, c = Math.cos(a), s = Math.sin(a); return [x + c * rx * k, y + s * rz * tilt + c * rx * roll, z + s * rz * k]; })), { capStart: false, capEnd: cap });
function beanie(b, W, lod, col, { tall = 0, slouch = 0, y = 0 } = {}) {
  const rows = [[.150, .074, .094, -.004], [.136, .083, .105, -.005, 1], [.143, .0900, .1120, -.005, 1], [.158, .0920, .1140, -.005, 1], [.172, .0905, .1120, -.006, 1], [.179, .0855, .1065, -.006, .5], [.184, .0850, .1050, -.007, .4], [.204, .0840, .1020, -.010, .4], [.226 + tall * .4, .0730, .0880, -.016 - slouch * .4, .3], [.246 + tall * .8, .0500, .0610, -.024 - slouch * .8, .2], [.256 + tall, .0240, .0300, -.030 - slouch], [.2585 + tall, .004, .005, -.031 - slouch]].map((r) => [r[0] + y, ...r.slice(1)]);
  b.skin = W.bone('head'); b.paint(col); hatRings(b, lod ? [0, 1, 3, 5, 7, 9, 11].map((i) => rows[i]) : rows, lod ? 10 : 32, { tilt: .17, rib: lod ? 0 : .010 });
}
/** Pram hood: arches turning about the neck, from over the brow to the nape, with a real inside. R(k) = height of the arch at turn k (radians, + forward). */
function hood(b, D, lod, { front = .36, back = -2.05, R, wide = .104, py = .024, pz = -.018, th = .010, col, lining, fold = .004 }) {
  const n = lod ? 7 : 17, N = lod ? 4 : 10, r = curve(R), arch = (k, q) => flap(n, (i) => {
    const t = PI * i / (n - 1), h = (r(k)[0] - q) * Math.sin(t) ** .82, w = spow(Math.cos(t), .80) * (wide - q) * (1 + .10 * Math.sin(t)); return [w, py + h * Math.cos(k) + (q ? 0 : fold * Math.cos(6 * t + 5 * k)), pz + h * Math.sin(k)];
  });
  const ks = span(back, front, N), I = ks.map((k) => arch(k, th)), O = ks.slice().reverse().map((k, i) => arch(k + (i ? 0 : .02), i ? 0 : th * .35));
  b.paint(col).loft([...I, ...O], { closed: false, colorAt: (i) => (i < I.length - 1 ? lining : null) });
}

// ───────────────────────── hands ─────────────────────────
// The city's shared hand: hanging from the wrist, fingers down, palm to -x, thumb to +z. Modelled straight in the joints that have a bone; the last joint, which has none, keeps a little of its curl.
const LETTER = { I: 'Index', M: 'Middle', R: 'Ring', P: 'Little' }, OF = Object.fromEntries(Object.entries(LETTER).map(([k, n]) => [n, k])), FINGER = Object.fromEntries(Object.entries(LETTER).map(([k, n]) => [k, HAND.digit[n]])), THUMB = HAND.thumb, PIP = .475;
const OPEN = { f: [[.02, .04, .13, 0], [.02, .04, .14, 0], [.02, .04, .15, 0], [.02, .04, .16, 0]], t: { fold: 0, c: [.10, .16] } };
const fingerDir = (f) => [0, -Math.cos(f.splay), Math.sin(f.splay)], rootOf = (D, f) => [f.at[0], f.at[1], f.at[2] * D.hand.width], thumbBend = (D) => .42 * THUMB.L * lerp(1, D.long, .7);
/** Rest position of a finger joint in model space, s = 1 left, -1 right. */
const jointAt = (D, s, l) => [(D.wrist[0] + l[0] * D.handScale) * s, D.wrist[1] + l[1] * D.handScale, D.wrist[2] + l[2] * D.handScale];
/** glove = colour of a fingerless glove; own = { fat, bone } of this one person, laid over D.hand. Bones and flesh use the same width and length, so they cannot part. */
function hand(b, D, W, s, lod, { skin, glove = null, own = null }) {
  const h = { ...D.hand, ...own, width: D.hand.width }, wrist = lod ? [[.110, .0230, .0290], [.024, .0188, .0243]] : [[.116, .0236, .0298], [.082, .0226, .0286], [.050, .0206, .0264], [.026, .0190, .0246]];
  b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], s: D.handScale }, () => {
    b.skin = W.palm(s); b.paint(skin).loft(wrist.map(([y, rx, rz]) => ring({ y, rx: rx * lerp(1, h.fat, .7), rz: rz * lerp(1, h.fat, .7), n: lod ? 6 : 12 })), { capEnd: false }); // the wrist runs up into the sleeve
    sculptHand(b, { skin: lod ? skin : mix(skin, PAL.rust, .06), pose: OPEN, detail: lod ? 0 : 1, fat: h.fat, bone: h.bone, width: h.width, long: D.long, nails: lod ? false : mix(mix(skin, mix(PAL.bone, PAL.rust, .22), .36), PAL.umber, .08), glove, cut: true, bind: { palm: W.palm(s), finger: (n) => W.finger(s, OF[n]), thumb: W.thumb(s) } });
  });
}

// ───────────────────────── clothes ─────────────────────────
/** Coat silhouette from rows [y, half width, front z, back z, squareness]. Below the hinge it falls in pipes; the hem swings lower on one side at the back. */
function coatForm(K, { hem, hinge, fold = .008, lean = 1.6, swing = .012, crumple = 0 }) {
  const k = curve(K), z0 = -.004;
  return (a, y) => {
    const [w, zf, zb, pw = 2.3] = k(y), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, q = a - HALF, down = ss(hinge, hem, y), calm = 1 - .82 * bell(q, .62);
    let drape = fold * calm * down * (.40 + .72 * Math.cos(5 * q + lean * (hinge - y)) + .28 * Math.cos(3 * q - 1));
    if (crumple) drape += crumple * (.35 + .65 * calm) * (1 - down) * Math.cos(38 * y + 2 * Math.sin(2 * q + 1)) * bell(Math.abs(Math.atan2(c, s)) - 1.2, .8);
    return [spow(c, e) * (w + drape), y - swing * down * Math.cos(q - 2.6), z0 + spow(s, e) * (s > 0 ? zf - z0 + drape : z0 - zb + drape)];
  };
}
const inset = (form, o) => (a, y) => { const p = form(a, y); return [p[0] + Math.cos(a) * o, p[1], p[2] + Math.sin(a) * o]; };
/** One garment in one piece: up the lining, round the hem, then outside to the neck. A dark disc inside stops you seeing through it from below. */
function shell(b, form, rows, lod, cloth, lining, { n = lod ? 14 : 34, depth = .26, colorAt = null } = {}) {
  const row = (y, q) => flap(n, (j) => { const a = j / n * TAU, p = form(a, y); return [p[0] - Math.cos(a) * q, p[1], p[2] - Math.sin(a) * q]; }), h = rows[0];
  const in_ = lod ? [[h + depth * .6, .016], [h, .008]] : [[h + depth, .018], [h + depth * .5, .017], [h + .03, .010], [h, .007], [h + .0005, .0015]];
  b.paint(cloth).loft([...in_.map(([y, q]) => row(y, q)), ...rows.map((y) => row(y, 0))], { capStart: false, colorAt: (i, j) => (i < in_.length - (lod ? 1 : 2) ? lining : colorAt && i >= in_.length ? colorAt(rows[i - in_.length], j) : null) });
  const V = row(...in_[0]), T = V.map((_, j) => [n, j, (j + 1) % n]); V.push([0, V[0][1], -.004]);
  b.paint(mix(lining, PAL.ink, .6)); emit(b, V, T);
}
/** Collar running from one side of the throat round the nape to the other. sec = [[outward, up], ...]. */
function collarWrap(b, { a0, rx, rz, cz, y, rise, sec }, m, opts) {
  const R = []; for (let k = 0; k <= m; k++) { const a = a0 - (PI + 2 * a0) * k / m, c = Math.cos(a), s = Math.sin(a); R.push(sec.map(([r, h]) => [c * (rx + r), y + h - s * rise, cz + s * (rz + r)])); }
  b.loft(R, opts);
}
/** Soft roll of cloth all the way round the neck: scarf, roll-neck, hood lying down. turns = [[y, radius out, thickness, droop at the front, phase], ...]. */
function coil(b, lod, { rx, rz, cz, rows, lump = .10 }) {
  const n = lod ? 9 : 22, m = lod ? 4 : 8;
  for (const [y, o, t, tip, ph = 0, col = null, h = t] of rows) {
    if (col != null) b.paint(col);
    const R = flap(n + 1, (k) => { const a = k / n * TAU, c = Math.cos(a), s = Math.sin(a), q = 1 + lump * Math.cos(3 * a + ph) + lump * .6 * Math.cos(7 * a + 2 * ph); return flap(m, (i) => { const e = i / m * TAU, r = o + Math.cos(e) * t * q; return [c * (rx + r), y + Math.sin(e) * h * q - s * tip, cz + s * (rz + r)]; }); });
    b.loft(R, { capStart: false, capEnd: false });
  }
}
/** A hanging end of cloth: stations [y, half width, z], thickness t, following a slight wave. */
const tail = (b, x, st, t, lean = 0) => b.loft(st.map(([y, w, z], i) => { const c = x + lean * (st[0][0] - y), q = Math.sin(i * 1.7) * .004; return [[c - w, y, z + q], [c, y, z + t + q], [c + w, y, z - q], [c + w * .9, y, z - t - q], [c, y, z - t * .5], [c - w * .9, y, z - t + q]]; }));

function armAt(D, t) {
  const d1 = unit(sub(D.elbow, D.shoulder)), d2 = unit(sub(D.wrist, D.elbow)), l = len(sub(D.elbow, D.shoulder)), k = ss(l - .05, l + .05, t);
  return { p: t < l ? add(D.shoulder, d1, t) : add(D.elbow, d2, t - l), d: unit(mid3(d1, d2, k)) };
}
// Sleeve rows [along the arm, side radius, front radius, fold inside the elbow], on an arm .567 long.
const ARM = [[-.046, .012, .014], [-.041, .036, .042], [-.027, .059, .066], [-.006, .0695, .0755], [.016, .0680, .0745], [.07, .0645, .0715], [.15, .0605, .067], [.225, .0585, .0635, .06], [.262, .0555, .0600, -.12], [.292, .0580, .0635, .16], [.325, .0535, .0580, -.12], [.362, .0545, .0590, .10], [.42, .0510, .0555, -.04], [.48, .0500, .0540, .06]];
/** end = where the cuff is, as a share of the arm; cuff adds width there; roll = colour of a turned-back cuff. */
function sleeve(b, D, lod, { w = 1, end = .97, cuff = 1, roll = null, inside = PAL.soot }) {
  const L = len(sub(D.elbow, D.shoulder)) + len(sub(D.wrist, D.elbow)), k = L / .567, e = L * end, rows = ARM.filter((r) => r[0] * k < e - .055).map(([t, x, z, f = 0]) => [t * k, x * w, z * w, f]), c = .0480 * w * cuff;
  const last = roll == null ? [[e - .040, c, c * 1.08, .05], [e - .006, c * .98, c * 1.06], [e, c * .94, c * 1.02], [e - .020, c * .80, c * .88], [e - .021, c * .40, c * .45]]
    : [[e - .062, c, c * 1.08], [e - .060, c * 1.13, c * 1.21], [e - .030, c * 1.16, c * 1.24], [e - .004, c * 1.11, c * 1.19], [e, c * 1.02, c * 1.10], [e - .020, c * .80, c * .88], [e - .021, c * .40, c * .45]];
  const all = lod ? [...rows.filter((_, i) => i % 3 === 0), last[last.length - 4], last[last.length - 2]] : [...rows, ...last], from = roll == null || lod ? 99 : rows.length + 1;
  sweep(b, all.map(([t, rx, rz, f = 0]) => ({ ...armAt(D, t), rx, rz, f })), lod ? 6 : 12, { capEnd: false, colorAt: (i) => (i >= all.length - (lod ? 1 : 2) ? inside : i >= from ? roll : null) });
}

const LEG = [[.86, .076, .080], [.70, .073, .078], [.57, .0670, .0735], [.52, .0650, .0715, .003, 0, 0, .006], [.495, .0640, .0705, .004, 0, .003, -.006], [.468, .0625, .0690, 0, 0, 0, .006], [.42, .0615, .0695, -.004], [.30, .0595, .0680, -.005, 0, .003], [.22, .0590, .0660, .001, 0, -.002, .004], [.165, .0610, .0720, .005, .03, .008], [.135, .0590, .0680, .003, .02, -.006], [.105, .0605, .0730, .005, .08, .009], [.066, .0610, .0790, .009, .18], [.063, .0570, .0750, .009, .18], [.085, .044, .060, .004], [.088, .030, .042]];
const legY = (D) => (y) => (y <= .085 ? y * D.ankleY / .085 : y <= .5 ? lerp(D.ankleY, D.kneeY, (y - .085) / .415) : lerp(D.kneeY, D.hipY, (y - .5) / .43));
const legForm = (D, w) => { const k = curve(LEG.slice(0, 13).map(([y, rx, rz, z = 0]) => [y, rx * w, rz * w, z]).reverse()), Y = legY(D), inv = (y) => (y <= D.ankleY ? y * .085 / D.ankleY : y <= D.kneeY ? lerp(.085, .5, (y - D.ankleY) / (D.kneeY - D.ankleY)) : lerp(.5, .93, (y - D.kneeY) / (D.hipY - D.kneeY))); return (a, y) => { const [rx, rz, z] = k(inv(y)); return [D.hipX + Math.cos(a) * rx, y, z + Math.sin(a) * rz]; }; };
function trouser(b, D, lod, w, inside) {
  const Y = legY(D), rows = lod ? [0, 2, 4, 7, 9, 12, 14].map((i) => LEG[i]) : LEG, n = lod ? 7 : 12;
  b.loft(rows.map(([y, rx, rz, z = 0, slant = 0, ff = 0, fb = 0]) => ring({ x: D.hipX, y: Y(y), z, rx: rx * w, rz: rz * w, n }).map((p) => { const dz = p[2] - z, s = Math.sign(dz); return [p[0], p[1] + dz * slant, p[2] + s * (s > 0 ? ff : fb) * (dz / (rz * w)) ** 2]; })), { capEnd: false, colorAt: (i) => (i >= rows.length - (lod ? 1 : 2) ? inside : null) });
}
/** A sewn-on patch over the knee, stitched by hand. */
function kneePatch(b, D, w, col, thread, turn = 0) {
  const S = wrap(legForm(D, w), .07), y = D.kneeY + .012, u = turn * .07; b.paint(col);
  patch(b, S, densify([[u - .040, y - .046], [u + .036, y - .050], [u + .042, y + .040], [u - .034, y + .046]], .03), { off: .0055, th: .008, bevel: .0018, inner: [.55] });
  b.paint(thread); for (const [x, v, r] of [[-.038, -.022, 0], [-.037, .012, 0], [.039, -.018, 0], [.041, .018, 0], [-.012, .044, 1], [.018, .043, 1], [-.010, -.048, 1], [.018, -.049, 1]]) b.tube([onSurf(S, u + x - (r ? 0 : .006), y + v - (r ? .006 : 0), .0064), onSurf(S, u + x + (r ? 0 : .006), y + v + (r ? .006 : 0), .0064)], .0011, 4);
}
/** The seat of the trousers, so nobody is hollow between coat and legs. */
function seat(b, D, W, col, lod) {
  const h = D.hipY, x = D.hipX; b.skin = W.bone('root');
  b.paint(col).loft([[h - .105, .030, .040, -.050], [h - .070, x + .050, .080, -.090], [h, x + .062, .094, -.112], [h + .06, x + .058, .096, -.108], [h + .12, x + .046, .090, -.098]].map(([y, w, zf, zb]) => ring({ y, z: (zf + zb) / 2, rx: w, rz: (zf - zb) / 2, n: lod ? 8 : 16, pow: 2.3 })));
}
// Shoe upper rows [z, half width, floor, top, shift] and sole rows [z, half width, bottom, top, shift].
const UPPER = [[-.070, .018, .028, .050], [-.064, .029, .028, .074], [-.045, .035, .028, .092], [-.010, .036, .027, .104], [.025, .036, .025, .100], [.060, .039, .020, .077, -.001], [.100, .0445, .016, .058, -.003], [.128, .0450, .0145, .0515, -.0045], [.150, .0440, .014, .0510, -.0055], [.172, .0365, .014, .0455, -.006], [.190, .026, .015, .037, -.007], [.199, .012, .016, .028, -.007]];
const SOLE = [[-.076, .024, 0, .029], [-.069, .033, 0, .029], [-.022, .038, 0, .028], [-.018, .037, .010, .028], [.030, .038, .008, .024], [.070, .044, 0, .019, -.001], [.100, .048, 0, .016, -.003], [.140, .048, 0, .014, -.005], [.172, .041, .002, .015, -.006], [.194, .029, .005, .017, -.007], [.205, .013, .008, .018, -.007]];
/** tape = colour of the tape wound round the front of the shoe, cap = colour of a worn toe, fat = width. */
function shoe(b, D, lod, { leather, sole = PAL.ink, tape = null, cap = null, fat = 1, gloss = .10 }) {
  const k = D.foot, n = lod ? 6 : 10, x0 = D.hipX, sc = (R) => R.map(([z, w, a, c, d = 0]) => [z * k, w * k * fat, a * k, c * k, d * k]), U = sc(lod ? thin(UPPER) : UPPER), S = sc(lod ? thin(SOLE) : SOLE);
  const sec = ([z, w, y0, y1, dx], o = 0) => flap(n, (j) => { const a = j / n * TAU, s = Math.sin(a); return [x0 + dx + spow(Math.cos(a), .8) * (w + o), s > 0 ? y0 + (y1 - y0 + o) * s ** .85 : y0 + s * .004 - o * .5, z]; });
  b.paint(leather, { gloss }).loft(U.map((r) => sec(r)), { colorAt: (i) => (cap != null && U[i][0] > .13 * k ? cap : null) });
  b.paint(sole).loft(S.map(([z, w, y0, y1, dx]) => [[x0 + dx + w, y0, z], [x0 + dx + w, y1, z], [x0 + dx - w, y1, z], [x0 + dx - w, y0, z]]), { flat: true });
  if (tape != null && !lod) for (const [z, h] of [[.086, .030], [.122, .026]]) {
    const at = (q) => { let i = 0; while (i < U.length - 2 && U[i + 1][0] < q) i++; const t = clamp((q - U[i][0]) / (U[i + 1][0] - U[i][0])); return U[i].map((v, c) => lerp(v, U[i + 1][c], t)); };
    b.paint(tape, { gloss: .22 }).loft([[z * k - h / 2, -.001], [z * k - h / 2 + .002, .0030], [z * k + h / 2 - .002, .0030], [z * k + h / 2, -.001]].map(([q, o]) => { const r = at(q); r[0] = q; return sec(r, o); }), { capStart: false, capEnd: false });
  }
}
/** Rope or cloth belt round a form, with a knot and two ends in front. */
function belt(b, form, y, lod, { col, r = .0075, flatH = 0, knot = .030, ends = .15 }) {
  const n = lod ? 10 : 30, pt = (a, o, h = 0) => { const p = form(a, y); return [p[0] + Math.cos(a) * o, y + h + .006 * Math.sin(3 * a), p[2] + Math.sin(a) * o]; }, S = wrap(form);
  b.paint(col).loft(flap(n + 1, (k) => { const a = k / n * TAU; return flatH ? [[-.003, -flatH], [.004, -flatH * .9], [.0055, 0], [.004, flatH * .9], [-.003, flatH]].map(([o, h]) => pt(a, o, h)) : flap(lod ? 3 : 5, (i) => { const e = i / (lod ? 3 : 5) * TAU + k * .9; return pt(a, r * .5 + Math.cos(e) * r, Math.sin(e) * r); }); }), { capStart: false, capEnd: false });
  if (lod) return;
  b.at((() => { const p = onSurf(S, knot, y, .010); return { x: p[0], y: p[1], z: p[2] }; })(), () => b.ball({ r: .016, sx: 1.25, sy: .9, sz: .8, seg: 10, rows: 6 }));
  const w = flatH ? .016 : .0065;
  for (const [dx, l] of [[-.10, ends], [.12, ends * .72]]) strip(b, S, span(y - .004, y - l, 5), (v) => { const c = knot + dx * (y - v), q = w * (flatH && v < y - l * .6 ? 1.15 : 1); return [[c - q, .002], [c - q, .0075], [c, .0100], [c + q, .0075], [c + q, .002]]; });
}
/** A stuffed carrier bag tied by its ears: hangs down from the origin. */
function carrier(b, lod, { w, h, d = w * .8, col, seed = 0 }) {
  const n = lod ? 7 : 14, rows = [[.030, .05, .05], [.022, .16, .14], [.004, .07, .07], [-.03, .14, .13], [-.08, .52, .50], [-.22, .86, .84], [-.45, 1, 1], [-.70, .97, 1], [-.90, .74, .78], [-1, .30, .34]];
  b.paint(col, { gloss: .14 }).loft((lod ? [0, 2, 4, 6, 8, 9].map((i) => rows[i]) : rows).map(([t, x, z], i) => flap(n, (j) => { const a = j / n * TAU, q = 1 + .10 * Math.cos(3 * a + seed + i * .8) + .06 * Math.cos(5 * a - seed * 2 + i); return [Math.cos(a) * w / 2 * x * q, t > 0 ? t : t * h, Math.sin(a) * d / 2 * z * q]; })));
  if (!lod) for (const s of [1, -1]) b.loft([[.012, .010, .004], [.030, .017, .004], [.052, .012, .003], [.060, .003, .001]].map(([y, x, z], i) => ring({ x: s * (.012 + i * .007), y, z: s * .004, rx: x, rz: z, n: 6 })));
}

// ───────────────────────── skeleton and skinning ─────────────────────────
const SKIRT = [['coatL', 0], ['coatFL', 1], ['coatFR', 2], ['coatR', 3], ['coatBR', 4], ['coatBL', 5]], SIDES = [['l', 1], ['r', -1]];
/** Finishes a figure's measurements: eye place, bones, look-up tables, skin weights. extra = hanging things [{ name, parent, pos }], props = things that change hands. */
function rig(D) {
  const H = (p) => [p[0] * D.headS, D.headY + p[1] * D.headS, D.headZ + p[2] * D.headS], base = headForm(D.skull, { lipW: D.lipW });
  D.skullAt = curve(D.skull); D.eye = eyeOn(base);
  const B = [
    { name: 'root', parent: null, pos: [0, D.rootY, 0] }, { name: 'spine', parent: 'root', pos: [0, D.spineY, -.012] }, { name: 'chest', parent: 'spine', pos: [0, D.chestY, -.016] },
    { name: 'neck', parent: 'chest', pos: [0, D.neckY, -.018] }, { name: 'head', parent: 'neck', pos: [0, D.headY + .030, D.headZ - .016] }, { name: 'jaw', parent: 'head', pos: H([0, .070, -.010]) }, { name: 'beard', parent: 'jaw', pos: H([0, .004, .045]) }, { name: 'low', parent: 'head', pos: H([0, D.eye[1], D.eye[2]]) },
  ];
  for (const [p, s] of SIDES) {
    const m = (v) => [v[0] * s, v[1], v[2]];
    B.push({ name: p + 'Eye', parent: 'head', pos: H(m(D.eye)) }, { name: p + 'Lid', parent: 'head', pos: H(m(D.eye)) }, { name: p + 'Brow', parent: 'head', pos: H(m([.032, .139, .070])) }, { name: p + 'Lip', parent: 'head', pos: H(m([D.lipW * 1.04, MOUTH, .070])) });
    B.push({ name: p + 'UpperArm', parent: 'chest', pos: m(D.shoulder) }, { name: p + 'ForeArm', parent: p + 'UpperArm', pos: m(D.elbow) }, { name: p + 'Hand', parent: p + 'ForeArm', pos: m(D.wrist) });
    B.push({ name: p + 'T1', parent: p + 'Hand', pos: jointAt(D, s, rootOf(D, THUMB)) }, { name: p + 'T2', parent: p + 'T1', pos: jointAt(D, s, add(rootOf(D, THUMB), THUMB.d, thumbBend(D))) });
    for (const [n, f] of Object.entries(FINGER)) B.push({ name: p + n + '1', parent: p + 'Hand', pos: jointAt(D, s, rootOf(D, f)) }, { name: p + n + '2', parent: p + n + '1', pos: jointAt(D, s, add(rootOf(D, f), fingerDir(f), f.L * PIP * D.long)) });
    B.push({ name: p + 'Thigh', parent: 'root', pos: [s * D.hipX, D.hipY, 0] }, { name: p + 'Shin', parent: p + 'Thigh', pos: [s * D.hipX, D.kneeY, 0] }, { name: p + 'Foot', parent: p + 'Shin', pos: [s * D.hipX, D.ankleY, 0] }, { name: p + 'Toe', parent: p + 'Foot', pos: [s * D.hipX, .014, D.ball] });
  }
  for (const [name, i] of SKIRT) B.push({ name, parent: 'root', pos: D.coat(i * PI / 3, D.hipY) });
  for (const e of D.extra) B.push({ name: e.name, parent: e.parent, pos: e.pos });
  for (const e of D.props) B.push({ name: e.name, parent: e.parent || null, pos: e.pos });
  D.bones = B; D.I = Object.fromEntries(B.map((b, i) => [b.name, i])); D.P = Object.fromEntries(B.map((b) => [b.name, b.pos])); D.W = skins(D);
  return D;
}
/** The two strongest of several weights. The third is subtracted from all, so the choice never jumps from one vertex to the next. */
function top2(I, ...x) {
  let n0 = null, w0 = 0, n1 = null, w1 = 0, w2 = 0;
  for (let i = 0; i < x.length; i += 2) { const w = x[i + 1]; if (w > w0) { w2 = w1; n1 = n0; w1 = w0; n0 = x[i]; w0 = w; } else if (w > w1) { w2 = w1; n1 = x[i]; w1 = w; } else if (w > w2) w2 = w; }
  const k = w0 - w2 > 1e-4 ? w2 : 0; return [I[n0], w0 - k, n1 ? I[n1] : 0, n1 ? w1 - k : 0];
}
/** Weights of the face. at = this very head's rows (the slit between the lips is a quarter of a millimetre: a neighbour's skull would tear it), lw = half the width of the mouth. */
function faceSkin(D, at, lw) {
  const I = D.I;
  return (X, Y, Z) => {
    const S = D.headS, u = Math.abs(X) / S, y = (Y - D.headY) / S, z = (Z - D.headZ) / S, p = X > 0 ? 'l' : 'r';
    // The rows of the head mesh curve up toward the ears. Find back which row this point lies on, or the mouth would not open along its own line.
    let v = y; if (z > ZC) { for (let i = 0; i < 5; i++) { const [yB, w, , , pw] = at(v), c = Math.min(1, (u / w) ** (pw / 2)), h = (1 + Math.sqrt(1 - c * c)) / 2; v = (y - (1 - h) * yB) / h; } v = lerp(y, v, ss(ZC, .030, z)); }
    const f = ss(-.035, .015, z), m = inMouth(u, lw) * ss(.02, .05, z), jaw = lerp(ss(.072, .026, v), ss(.04512, .04488, v), m) * f, lip = .92 * bell(u - lw * 1.04, .013) * bell(v - .0455, .015) * f, brow = .92 * bell(v - .1400, .0095) * ss(.003, .014, u) * ss(.066, .050, u) * f, hang = ss(.002, -.055, y);
    return top2(I, 'head', (1 - lip) * (1 - jaw) * (1 - brow) * (1 - hang), 'jaw', (1 - lip) * jaw * (1 - hang), p + 'Lip', lip * (1 - hang), p + 'Brow', brow, 'beard', hang);
  };
}
function skins(D) {
  const I = D.I, pair = (a, b, t) => [I[a], 1 - t, I[b], t], side = (s) => (s > 0 ? 'l' : 'r'), hs = D.handScale;
  const torso = (y) => (y < (D.spineY + D.chestY) / 2 ? pair('root', 'spine', ss(D.spineY - .06, D.spineY + .06, y)) : pair('spine', 'chest', ss(D.chestY - .07, D.chestY + .07, y)));
  const local = (s, X, Y, Z) => [(X * s - D.wrist[0]) / hs, (Y - D.wrist[1]) / hs, (Z - D.wrist[2]) / hs];
  return {
    bone: (n) => { const w = [I[n], 1, 0, 0]; return () => w; },
    face: faceSkin(D, D.skullAt, D.lipW),
    neck: (x, y) => (y < D.neckY + .025 ? pair('chest', 'neck', ss(D.neckY - .04, D.neckY + .02, y)) : pair('neck', 'head', ss(D.neckY + .03, D.neckY + .085, y))),
    coat: (x, y, z) => {
      if (y >= D.hipY) return torso(y);
      const t = (Math.atan2(z / .17, x / .20) / (PI / 3) + 6) % 6, i = Math.floor(t) % 6; return pair(SKIRT[i][0], SKIRT[(i + 1) % 6][0], ss(.12, .88, t - Math.floor(t)));
    },
    chest: (x, y) => torso(y),
    /** Something laid over the shoulders: rides on the chest and a little on the arms, and its lower edge hangs from three bones of its own. */
    cape: (x, y, z) => {
      const S = D.shoulder, low = ss(D.capeY + .10, D.capeY - .10, y), arm = .66 * ss(S[0] * .45, S[0] * 1.05, Math.abs(x)) * ss(S[1] + .07, S[1] - .03, y) * (1 - .55 * low), p = x > 0 ? 'l' : 'r', q = Math.atan2(Math.abs(x) / .18, -(z + .02) / .15), sideW = ss(.35, 1.1, q);
      return top2(I, 'chest', (1 - low) * (1 - arm), p + 'UpperArm', arm, p === 'l' ? 'capeL' : 'capeR', low * sideW * (1 - arm), 'capeB', low * (1 - sideW) * (1 - arm));
    },
    arm: (s) => (x, y) => {
      const p = side(s), S = D.shoulder[1], L = D.elbow[1];
      return y > (S + L) / 2 ? pair('chest', p + 'UpperArm', .4 + .6 * ss(S + .05, S - .06, y)) : pair(p + 'UpperArm', p + 'ForeArm', ss(L + .05, L - .05, y));
    },
    palm: (s) => (x, y) => pair(side(s) + 'ForeArm', side(s) + 'Hand', ss(D.wrist[1] + .024, D.wrist[1] - .018, y)),
    finger: (s, n) => (X, Y, Z) => {
      const f = FINGER[n], j = f.L * PIP * D.long, q = dot(sub(local(s, X, Y, Z), rootOf(D, f)), fingerDir(f)), p = side(s);
      return q < j / 2 ? pair(p + 'Hand', p + n + '1', ss(-.009, .009, q)) : pair(p + n + '1', p + n + '2', ss(j - .008, j + .008, q));
    },
    thumb: (s) => (X, Y, Z) => { const q = dot(sub(local(s, X, Y, Z), rootOf(D, THUMB)), THUMB.d), p = side(s), j = thumbBend(D); return q < j * .55 ? pair(p + 'Hand', p + 'T1', .25 + .75 * ss(-.008, .018, q)) : pair(p + 'T1', p + 'T2', ss(j - .009, j + .009, q)); },
    leg: (s) => (x, y) => pair(side(s) + 'Thigh', side(s) + 'Shin', ss(D.kneeY + .07, D.kneeY - .07, y)),
    shoe: (s) => (x, y, z) => pair(side(s) + 'Foot', side(s) + 'Toe', ss(D.ball - .020, D.ball + .018, z)),
  };
}

// ───────────────────────── acting: poses, timing, body ─────────────────────────
// A performance is a list of keys [seconds, { channel: value }]. A key says when a pose is REACHED; the move into it starts only as late as that part of
// the body needs (eyes fast, hips slow), so everything rests between moves by itself, eyes arrive before the head, the head before the body, fingers last.
//   x y z      hips, metres off their normal place    tx ty tz   tilt, turn, roll of the hips        bx by bz   bend, twist, side bend of the back
//   hx hy hz   where the head looks, in the character's own space whatever the back does: + down, + left, + tilt    ex ey   eyes in the head
//   lid low    upper lids shut 0..1 (< 0 wide open), lower lids raised    jaw    sm  smile    sn  sneer    bl br bi   brows up, inner ends up
//   l r H      left, right, both hands: 0 = hangs, or [out from the middle, height, forward]    lo ro HO  how it is held    lf rf HF  fingers
//   la lt le   hanging arm: swing forward, away from the body, elbow (ra rt re)    lsh rsh  shoulder up    ln rn  knee outward
//   L R        feet [out, forward, turned out, height, pitch]    sit   the coat lies under them    pk   how far the neck pokes forward
// How a hand is held: [fingers point to, palm faces, elbow points to], x counted outward.
const HOLD = {
  beg: [[-.10, .10, 1], [0, 1, -.10], [.45, -1, -.30]], begHigh: [[-.12, .42, .90], [0, .90, -.42], [.60, -1, -.10]], stop: [[-.04, 1, .16], [0, -.16, 1], [.70, -1, 0]], push: [[-.22, .85, .45], [0, -.42, 1], [.80, -.8, 0]],
  point: [[-.08, -.02, 1], [-1, 0, 0], [.60, -1, -.20]], jab: [[-.10, .12, 1], [0, -1, .1], [.80, -.8, -.10]], down: [[-.05, -.10, 1], [0, -1, -.10], [.90, -.6, -.1]], floor: [[.10, -.12, 1], [0, -1, -.10], [.70, .1, -.70]],
  heart: [[-1, .18, .10], [.10, .05, -1], [.70, -.8, .10]], clutch: [[-.80, .60, .10], [-.10, .10, -1], [.60, -1, 0]], blow: [[-.45, .88, .10], [-.50, .05, -.85], [.60, -1, .20]], face: [[-.25, .95, -.15], [-.40, .10, -.90], [.75, -.7, .30]],
  grip: [[0, -.20, 1], [0, -1, -.20], [.50, -1, -.50]], cup: [[-.28, .02, 1], [-1, 0, -.28], [.50, -1, -.25]], cupHigh: [[-.18, .22, 1], [-1, 0, -.18], [.60, -1, -.10]], shake: [[-.10, .02, 1], [-1, .10, -.10], [.45, -1, -.30]],
  lift: [[-.15, 1, .20], [-.85, .10, .50], [.75, -.8, .10]], ear: [[-.20, .96, -.12], [-1, -.2, .10], [.80, -.6, .20]], hip: [[-.70, -.60, -.35], [-.65, .72, 0], [1, 0, -.60]], back: [[-1, -.15, 0], [0, -.10, -1], [.60, -.1, -1]],
  shrug: [[.62, .10, .75], [0, 1, 0], [.20, -1, -.35]], open: [[.38, .55, .78], [0, .45, .90], [.45, -1, -.10]], head: [[-.45, .25, -.85], [-.45, -.90, 0], [1, -.1, .35]], knee: [[-.10, -.55, .85], [0, -.85, -.50], [.90, .1, -.40]], lie: [[.55, 0, .80], [0, 1, 0], [1, .15, 0]],
  pocket: [[-.45, -.85, .12], [-.85, .35, -.35], [.55, .10, -1]], brush: [[-.40, .30, .90], [.10, -.90, .45], [.80, -.6, 0]], hush: [[-.42, .90, .10], [-.90, -.38, -.15], [.55, -1, .20]], dig: [[-.05, -1, .20], [0, -.10, -1], [.85, .75, .30]], // elbows up and out: the arm goes over a rim, then down
};
// Fingers: thumb along, thumb across, thumb bent, then knuckle and middle joint of index, middle, ring, little finger, and spread.
const GRASP = {
  relax: [.25, .25, .25, .25, .35, .32, .42, .38, .48, .42, .50, 0], open: [-.10, -.10, 0, .02, .06, 0, .05, .03, .08, .06, .10, .15], wide: [-.30, -.25, -.05, -.14, .05, -.12, .02, -.12, .04, -.12, .06, .30], flat: [.35, 0, .05, .03, .04, .02, .03, .03, .04, .05, .05, 0],
  cup: [.10, .45, .20, .28, .32, .30, .35, .32, .38, .36, .40, 0], claw: [-.10, .35, .35, .15, .95, .12, 1, .15, 1, .20, 1, .20], point: [.30, .90, .70, 0, .05, 1.25, 1.50, 1.35, 1.50, 1.40, 1.50, 0], fist: [.35, 1, .80, 1.35, 1.55, 1.40, 1.55, 1.45, 1.55, 1.50, 1.55, 0],
  hold: [.05, .95, .35, .55, .75, .58, .80, .62, .80, .68, .80, .02], grip: [.30, 1, .60, 1, 1.30, 1.05, 1.30, 1.10, 1.30, 1.15, 1.30, 0], pinch: [.20, .85, .35, .75, .75, .55, .75, .38, .50, .30, .45, .05], shake: [-.15, .25, .15, .30, .35, .35, .35, .40, .40, .45, .45, 0],
  loose: [.05, .10, .10, .12, .25, .20, .32, .30, .38, .38, .44, .08], dainty: [.20, .70, .30, .60, .60, .40, .50, .18, .30, .02, .15, .10],
};
const ZERO = (() => {
  const v = {}; for (const n of 'x y z tx ty tz bx by bz hx hy hz ex ey lid low jaw sm sn bl br bi sit cx cy cz'.split(' ')) v[n] = 0; v.pk = 1;
  for (const [p] of SIDES) { for (const n of 'k x y z Fx Fy Fz Nx Ny Nz Px Py Pz a t e sh sf n'.split(' ')) v[p + n] = 0; for (let i = 0; i < 12; i++) v[p + i] = GRASP.relax[i]; v[p + 'Fz'] = 1; v[p + 'Nx'] = -1; v[p + 'Py'] = -1; }
  return v;
})();
/** Spells out one key into plain channels. */
function expand(D, o) {
  const e = {}, put = (p, kind, val) => {
    if (kind === '') { e[p + 'k'] = val ? 1 : 0; if (val) { e[p + 'x'] = val[0]; e[p + 'y'] = val[1]; e[p + 'z'] = val[2]; } }
    else if (kind === 'o') { const q = typeof val === 'string' ? HOLD[val] : val; ['F', 'N', 'P'].forEach((c, i) => ['x', 'y', 'z'].forEach((a, j) => { e[p + c + a] = q[i][j]; })); }
    else (typeof val === 'string' ? GRASP[val] : val).forEach((x, i) => { e[p + i] = x; });
  };
  for (const [n, val] of Object.entries(o)) {
    if (n === 'H' || n === 'HO' || n === 'HF') for (const [p] of SIDES) put(p, n === 'H' ? '' : n === 'HO' ? 'o' : 'f', val);
    else if (/^[lr][of]?$/.test(n)) put(n[0], n.slice(1), val);
    else if (D.props.some((p) => p.name === n)) {
      e[n + 'L'] = val === 'l' ? 1 : 0; e[n + 'R'] = val === 'r' ? 1 : 0; e[n + 'W'] = Array.isArray(val) ? 1 : 0; if (Array.isArray(val)) 'xyzabc'.split('').forEach((c, i) => { e[n + c] = val[i] || 0; });
    } else e[n] = val;
  }
  return e;
}

// How long a part of the body takes to get anywhere, how late it follows, and whether it swings a little past and settles.
const manner = (n) => (/^e[xy]$/.test(n) ? [.15, -.06, 0] : /^(lid|low)$/.test(n) ? [.13, -.03, 0] : /^(jaw|sm|sn|b[lri])$/.test(n) ? [.24, 0, 0] : /^h[xyz]$/.test(n) ? [.40, 0, 1] : /^b[xyz]$/.test(n) ? [.54, .05, 1] : /^([xyz]|t[xyz])$/.test(n) ? [.60, .03, 0]
  : /^[lr][xyz]$/.test(n) ? [.46, .04, 1] : /^[lr]\d+$/.test(n) ? [.26, .07, 0] : /^[lr]/.test(n) ? [.46, .04, 0] : /[LRW]$/.test(n) ? [.07, 0, 0] : [.45, 0, 0]);
/** Adds the rests, the slow drift inside them, and the settle after an arrival. */
function shape(K, m, over) {
  const o = [];
  K.forEach(([t, v], i) => {
    const q = K[i + 1], p = K[i - 1]; if (!q) { o.push([t, v]); return; }
    const mm = Math.min(q[2] || m, q[0] - t), rest = q[0] - t - mm;
    if (over && p && rest > .34) o.push([t, v + over * (v - p[1])], [t + .24, v]); else o.push([t, v]);
    if (rest > .02) o.push([q[0] - mm, v + .05 * (q[1] - v)]);
  });
  return o;
}
/** Smooth curve through [t, v] without overshoot, still at both ends. */
function track(K) {
  const n = K.length, d = [], m = [0]; for (let i = 0; i < n - 1; i++) d.push((K[i + 1][1] - K[i][1]) / Math.max(1e-6, K[i + 1][0] - K[i][0]));
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])); m.push(0);
  let i = 0;
  return (t) => {
    if (t <= K[0][0]) return K[0][1]; if (t >= K[n - 1][0]) return K[n - 1][1];
    if (t < K[i][0]) i = 0; while (t > K[i + 1][0]) i++;
    const h = Math.max(1e-6, K[i + 1][0] - K[i][0]), s = (t - K[i][0]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * K[i][1] + (s3 - 2 * s2 + s) * h * m[i] + (3 * s2 - 2 * s3) * K[i + 1][1] + (s3 - s2) * h * m[i + 1];
  };
}
/** Where the ankle is when the foot is tilted about the ball (+) or the heel (-): [height, forward]. */
const pivot = (D, p) => { const z = p < 0 ? D.heel : D.ball, c = Math.cos(p), s = Math.sin(p); return [D.ankleY * c + z * s, D.ankleY * s - z * c + z]; };
/** A foot stays exactly where it stands until its next key, then takes one step. */
function footTrack(D, K, s) {
  return (t) => {
    let i = 0; while (i < K.length - 2 && t >= K[i + 1][0]) i++;
    const a = K[i][1], n = K[i + 1], b = n ? n[1] : a, t1 = n ? n[0] : 1e9, t0 = n ? Math.max(K[i][0], t1 - (n[2] || .40)) : 0, u = n ? clamp((t - t0) / Math.max(1e-6, t1 - t0)) : 0, k = u * u * (3 - 2 * u), f = [0, 1, 2, 3, 4].map((c) => lerp(a[c] || 0, b[c] || 0, k));
    const way = Math.hypot(b[0] - a[0], b[1] - a[1]), air = way > .02 && !(a[3] || 0) && !(b[3] || 0) ? Math.sin(PI * u) ** 1.4 : 0, up = f[3] + air * Math.min(.10, .025 + .16 * way), p = f[4] + air * .26 * (1 - u), q = pivot(D, p);
    return { x: s * f[0], y: q[0] + up, z: f[1] + q[1], pitch: p, yaw: s * f[2], toe: Math.max(0, p) * (1 - ss(0, .04, up)) };
  };
}

/** Feet of somebody who shifts sideways or turns on the spot: they stand still in the world while the body moves over them, first one, then the other. drift = { slide, turn, lift }. */
function stepper(D, { slide = 0, turn = 0, lift = .035 }, base) {
  const first = (slide || turn) > 0 ? 0 : 1;
  return (ph) => SIDES.map(([, s], i) => {
    const b = base[i], [t0, t1] = i === first ? [.04, .44] : [.54, .94], mid = (t0 + 1 + t1) / 2;
    const place = (q) => { const a = -turn * q, c = Math.cos(a), n = Math.sin(a), x = s * b[0]; return [x * c + b[1] * n - slide * q, -x * n + b[1] * c, s * (b[2] || 0) + a]; };
    let w, u = 0; if (ph >= t0 && ph < t1) { const A = place(t0 + 1 - mid), B = place(t1 - mid); u = (ph - t0) / (t1 - t0); const k = u * u * (3 - 2 * u); w = A.map((v, j) => lerp(v, B[j], k)); } else w = place((ph < t0 ? ph + 1 : ph) - mid);
    const air = Math.sin(PI * u), p = .22 * air * (1 - u), q = pivot(D, p); return { x: w[0], y: q[0] + lift * air, z: w[1] + q[1], pitch: p, yaw: w[2], toe: 0 };
  });
}

/** Upper or lower limb: bends at the middle toward `pole`. hs = which way the hinge lies at rest (arm -1, leg 1). */
function limb(S, T, A, B, u0, f0, pole, hs, roll) {
  const d = sub(T, S), l0 = len(d) || 1e-4, dir = [d[0] / l0, d[1] / l0, d[2] / l0], M = A + B, k0 = .94 * M, k1 = .992 * M;
  const L = Math.max(.30 * M, l0 > k0 ? k0 + (k1 - k0) * (1 - Math.exp(-(l0 - k0) / (k1 - k0))) : l0), c = clamp((A * A + L * L - B * B) / (2 * A * L), -1, 1), sn = Math.sqrt(1 - c * c);
  let n = add(pole, dir, -dot(pole, dir)); if (len(n) < 1e-3) n = cross(dir, [1, 0, 0]); n = unit(n);
  const up = add([dir[0] * c, dir[1] * c, dir[2] * c], n, sn), fore = unit(add([dir[0] * L, dir[1] * L, dir[2] * L], up, -A));
  let qU = qto(u0, up); const h = cross(n, dir), h1 = qv(qU, [hs, 0, 0]); h1.splice(0, 3, ...add(h1, up, -dot(h1, up)));
  qU = qm(qax(up, Math.atan2(dot(cross(h1, h), up), dot(h1, h)) * roll), qU);
  return { qU, qF: qm(qto(qv(qU, f0), fore), qU), up, fore, end: add(add(S, up, A), fore, B) };
}
/** Hand turned so that the fingers point along F and the palm faces N. */
function aim(s, F, N) {
  F = unit(F); const q = qto([0, -1, 0], F), n = qv(q, [-s, 0, 0]); N = unit(add(N, F, -dot(N, F))); return qm(qax(F, Math.atan2(dot(cross(n, N), F), dot(n, N))), q);
}
/** Front and back of the hanging coat in line with each hip, measured once. */
function coatDepth(D) {
  if (D.depth) return D.depth;
  const F = frontOf(D.coat), K = backOf(D.coat), n = 40, y0 = D.hem - .06, y1 = D.hipY + .02;
  const table = (surf, u) => { const T = Array.from({ length: n + 1 }, (_, i) => surf(u, lerp(y0, y1, i / n))[2]); return (y) => { const q = clamp((y - y0) / (y1 - y0)) * n, i = Math.min(n - 1, Math.floor(q)); return lerp(T[i], T[i + 1], q - i); }; };
  D.depth = [table(F, D.hipX), table(F, -D.hipX), table(K, -D.hipX), table(K, D.hipX)]; return D.depth; // front left, front right, back left, back right
}

/** Turns channel values and feet into bone angles. out holds [rx, ry, rz, mx, my, mz] per bone. Returns the world frames other things hang from. */
function solve(D, v, feet, out) {
  const { P, I } = D, W = {};
  const put = (n, q) => { const e = toE(q), i = I[n] * 6; out[i] = e[0]; out[i + 1] = e[1]; out[i + 2] = e[2]; }, raw = (n, x, y, z) => { const i = I[n] * 6; out[i] = x; out[i + 1] = y; out[i + 2] = z; }, mv = (n, m) => { const i = I[n] * 6 + 3; out[i] = m[0]; out[i + 1] = m[1]; out[i + 2] = m[2]; };
  const fk = (n, up, q, m) => { const a = W[up]; let d = sub(P[n], P[up]); if (m) { d = add(d, m); mv(n, m); } put(n, q); return (W[n] = { p: add(a.p, qv(a.q, d)), q: qm(a.q, q) }); };

  // Hips: as high as asked, but never so high that a leg cannot reach its foot.
  const qr = qe(v.tx, v.ty, v.tz), Lm = (D.hipY - D.ankleY) * .9985, hips = SIDES.map(([, s]) => qv(qr, [s * D.hipX, D.hipY - D.rootY, 0])); let y = v.y;
  feet.forEach((f, i) => { const h = hips[i], dx = f.x - v.x - h[0], dz = f.z - v.z - h[2]; y = -smax(-y, -(f.y + Math.sqrt(Math.max(.004, Lm * Lm - dx * dx - dz * dz)) - D.rootY - h[1]), .006); });
  W.root = { p: [v.x, D.rootY + y, v.z], q: qr }; put('root', qr); mv('root', [v.x, y, v.z]);
  fk('spine', 'root', qe(v.bx * .42, v.by * .42, v.bz * .45)); const chest = fk('chest', 'spine', qe(v.bx * .58, v.by * .58, v.bz * .55));

  // Head: the gaze is held in space; neck and head share whatever the back leaves over.
  let rel = qm(qi(chest.q), qe(v.hx, v.hy, v.hz)); const turn = 2 * Math.acos(Math.min(1, Math.abs(rel[3]))); if (turn > 1.25) rel = qs(ID, rel, 1.25 / turn);
  const nq = qm(qs(ID, rel, .40), qe(D.poke * v.pk, 0, 0)); fk('neck', 'chest', nq); const head = fk('head', 'neck', qm(qi(nq), rel));
  fk('jaw', 'head', qe(v.jaw, 0, 0));
  const shut = clamp(v.lid, -.5, 1), ey = clamp(v.ey, -.55, .55), ex = clamp(v.ex, -.40, .40); raw('low', -(v.low * .20 + .13 * Math.max(0, shut)) + ex * .30, 0, 0);
  for (const [p, s] of SIDES) {
    raw(p + 'Eye', ex, ey, 0); raw(p + 'Lid', .62 * shut + .50 * ex * (1 - Math.max(0, shut)), 0, 0);
    mv(p + 'Brow', [-s * .0012 * Math.max(0, -v.bi) * 3, v['b' + p], 0]); raw(p + 'Brow', 0, 0, -s * v.bi);
    mv(p + 'Lip', [s * (.0045 * v.sm + .0015 * v.sn), .0070 * v.sm + .0060 * v.sn - .038 * v.jaw, -.0030 * v.sm - .008 * v.jaw]);
  }

  // Arms: each hand hangs from its shoulder, or goes to its place; anything between is a blend of the two places, solved as one arm.
  const cf = qv(chest.q, [0, 0, 1]), qh = qs(qe(0, Math.atan2(cf[0], cf[2]), 0), chest.q, .22), u0 = unit(sub(D.elbow, D.shoulder)), f0 = unit(sub(D.wrist, D.elbow)), A = len(sub(D.elbow, D.shoulder)), B = len(sub(D.wrist, D.elbow));
  for (const [p, s] of SIDES) {
    const k = clamp(v[p + 'k']), T = [s * v[p + 'x'] + v.cx, v[p + 'y'] + v.cy, v[p + 'z'] + v.cz], d0 = sub(P[p + 'UpperArm'], P.chest), S0 = add(chest.p, qv(chest.q, d0));
    const m = [0, v[p + 'sh'] + .036 * k * ss(.02, .42, T[1] - S0[1]), v[p + 'sf'] + .030 * k * ss(.32, .58, T[2] - S0[2])], S = add(chest.p, qv(chest.q, add(d0, m)));
    const a = v[p + 'a'], t = v[p + 't'], e = v[p + 'e'], up = qv(qh, [s * Math.sin(t), -Math.cos(t) * Math.cos(a), Math.cos(t) * Math.sin(a)]), fo = unit(qv(qh, [s * (.45 * Math.sin(t) - .12 * Math.min(1, e)), -Math.cos(a + e), Math.sin(a + e)]));
    const U = [s * u0[0], u0[1], u0[2]], Fo = [s * f0[0], f0[1], f0[2]], R = limb(S, mid3(add(add(S, up, A), fo, B), T, k), A, B, U, Fo, mid3(qv(qh, [s * .30, -.05, -1]), [s * v[p + 'Px'], v[p + 'Py'], v[p + 'Pz']], k), -1, .7);
    // The side of a blanket is lifted by the arm that reaches out from under it.
    if (D.capeY) { const u = qv(qi(chest.q), R.up); raw(p === 'l' ? 'capeL' : 'capeR', -.5 * clamp(Math.atan2(u[2], -u[1]) - .8, 0, 1), 0, 0); }
    let qH = k < 1 ? aim(s, add(fo, qv(qh, [-s * .10, 0, .06])), qv(qh, [-s, 0, -.28])) : ID;
    if (k > 0) { const g = aim(s, [s * v[p + 'Fx'], v[p + 'Fy'], v[p + 'Fz']], [s * v[p + 'Nx'], v[p + 'Ny'], v[p + 'Nz']]); qH = k < 1 ? qs(qH, g, k) : g; }
    // Turning the palm over happens along the whole forearm; bending the wrist has a limit.
    let r = qm(qi(R.qF), qH); if (r[3] < 0) r = r.map((x) => -x);
    const tw = 2 * Math.atan2(dot(r, Fo), r[3]); let sw = qm(r, qi(qax(Fo, tw))); const bend = 2 * Math.acos(Math.min(1, Math.abs(sw[3]))); if (bend > 1.30) sw = qs(ID, sw, 1.30 / bend);
    const twc = clamp(tw, -2.2, 2.2), qF = qm(R.qF, qax(Fo, twc * .5)), hq = qm(qm(R.qF, sw), qax(Fo, twc));
    put(p + 'UpperArm', qm(qi(chest.q), R.qU)); mv(p + 'UpperArm', m); put(p + 'ForeArm', qm(qi(R.qU), qF)); put(p + 'Hand', qm(qi(qF), hq)); W[p + 'Hand'] = { p: R.end, q: hq };
    const g = (i) => v[p + i], sp = g(11); raw(p + 'T1', g(0), -s * g(1), 0); raw(p + 'T2', .5 * g(2), -s * .7 * g(2), 0);
    raw(p + 'I1', -sp, 0, -s * g(3)); raw(p + 'I2', 0, 0, -s * g(4)); raw(p + 'M1', -.25 * sp, 0, -s * g(5)); raw(p + 'M2', 0, 0, -s * g(6)); raw(p + 'R1', .38 * sp, 0, -s * g(7)); raw(p + 'R2', 0, 0, -s * g(8)); raw(p + 'P1', sp, 0, -s * g(9)); raw(p + 'P2', 0, 0, -s * g(10));
  }

  // Legs, and the coat that rides on them.
  const La = D.hipY - D.kneeY, Lb = D.kneeY - D.ankleY, Z = coatDepth(D), fall = D.hipY - D.hem, iq = qi(qr);
  SIDES.forEach(([p, s], i) => {
    const f = feet[i], H = add(W.root.p, hips[i]), w = v.ty * .6 + f.yaw * .55 + s * v[p + 'n'], R = limb(H, [f.x, f.y, f.z], La, Lb, [0, -1, 0], [0, -1, 0], [Math.sin(w), .35, Math.cos(w)], 1, 1);
    put(p + 'Thigh', qm(iq, R.qU)); put(p + 'Shin', qm(qi(R.qU), R.qF)); put(p + 'Foot', qm(qi(R.qF), qe(f.pitch, f.yaw, 0))); raw(p + 'Toe', -f.toe, 0, 0);
    const u = qv(iq, R.up), b = qv(iq, R.fore), ky = -u[1] * La, kz = u[2] * La, dn = Math.max(.3, -b[1]), g = clamp((fall - ky) / (Lb * dn)); let fr = .012, bk = .018;
    for (const [h, z, r] of [[ky, kz, D.legR], [ky + g * Lb * dn, kz + g * Lb * b[2], D.calfR]]) { const q = Math.max(.12, h); fr = smax(fr, Math.asin(clamp((z + r - Z[i](D.hipY - q)) / q, -.8, .9))); bk = smax(bk, Math.asin(clamp((-z + r + Z[2 + i](D.hipY - q)) / q, -.8, .9))); }
    const ta = Math.atan2(u[2], -u[1]); fr = lerp(fr, ta + .02, ss(.75, 1.15, ta)); bk = lerp(bk, -1.25, v.sit);
    const level = -v.tz * .8, side = Math.max(0, Math.asin(clamp(u[0] * s, -1, 1)) - .05) * .7 * s, N = p === 'l' ? 'L' : 'R';
    raw('coatF' + N, -fr, 0, level + side * .6); raw('coatB' + N, bk, 0, level + side * .6); raw('coat' + N, (bk - fr) * .5, 0, level + side + s * .02);
  });

  // Things that change hands: at home on a bone, in either hand, or free in space.
  for (const e of D.props) {
    const n = e.name, wl = v[n + 'L'] || 0, wr = v[n + 'R'] || 0, ww = v[n + 'W'] || 0, wh = Math.max(0, 1 - wl - wr - ww), h = W[e.home]; let pos = [0, 0, 0], q = null, sum = 0;
    const mixIn = (p, r, w) => { if (w < 1e-4) return; pos = add(pos, p, w); sum += w; q = q ? qs(q, r, w / sum) : r; };
    mixIn(add(h.p, qv(h.q, sub(e.at, P[e.home]))), h.q, wh);
    for (const [p, s] of SIDES) { const g = [e.grip[0] * s * D.handScale, e.grip[1] * D.handScale, e.grip[2] * D.handScale], H = W[p + 'Hand']; mixIn(add(H.p, qv(H.q, g)), qm(H.q, e.turn(s)), p === 'l' ? wl : wr); }
    if (ww) mixIn([v[n + 'x'], v[n + 'y'], v[n + 'z']], qe(v[n + 'a'], v[n + 'b'], v[n + 'c']), ww);
    const at = [pos[0] / sum, pos[1] / sum, pos[2] / sum]; if (!e.parent) { put(n, q); mv(n, add(at, P[n], -1)); continue; }
    const H = W[e.parent], back = qi(H.q); put(n, qm(back, q)); mv(n, sub(qv(back, sub(at, H.p)), sub(P[n], P[e.parent]))); // hangs on that bone, so it goes along when somebody's arm is pushed aside live
  }
  return W;
}

// ───────────────────────── acting: walking ─────────────────────────
const osc = (w, k = .24) => Math.sin(w + k * Math.sin(2 * w));
const herm = (a, b, ta, tb, s) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };
/** One foot in the air from t0 to t1; A and B give [height, z, pitch] while it stands before and after. */
function swing(A, B, t0, t1, lift) {
  const e = 1e-4, w = t1 - t0, a = A(t0), a0 = A(t0 - e), b = B(t1), b0 = B(t1 + e), va = a.map((v, i) => (v - a0[i]) / e * w), vb = b.map((v, i) => (b0[i] - v) / e * w); va[2] = Math.min(va[2], 1.3); vb[2] *= .22;
  return (t) => {
    if (t <= t0) { const q = A(t); return [q[0], q[1], q[2], Math.max(0, q[2])]; }
    const s = (t - t0) / w; return [herm(a[0], b[0], va[0], vb[0], s) + lift * Math.sin(PI * s) ** 2, herm(a[1], b[1], va[1], vb[1], s), herm(a[2], b[2], va[2], vb[2], s), Math.max(0, a[2]) * (1 - ss(0, .75, s))];
  };
}
// stride and dur of one full cycle, reach = how far ahead the heel lands, off = share of the cycle a foot is down, half = when the right heel lands (.5 = even; other
// values limp), l / r = what one leg does differently, dip = sinking onto the right leg, sink + bob + peak = hip path of a run.
const GAIT = { off: .60, flat: .11, rise: .40, strike: .28, push: .80, lift: .050, track: .080, toeOut: .12, yaw: .08, chest: .07, roll: .045, shift: .030, nod: .014, arm: .28, swing: .14, knee: .988, float: -.05, dip: 0, half: .5, tilt: 0 };
function gaitOf(D, G) {
  G = { ...GAIT, ...G }; const L = D.hipY - D.ankleY, PK = G.peak || .28;
  const legs = [{ ...G, ...G.l }, { ...G, ...G.r }].map((g) => {
    const stance = (u) => { const p = u < g.flat ? -g.strike * (1 - u / g.flat) ** 2 : u > g.rise ? g.push * ((u - g.rise) / (g.off - g.rise)) ** 2 : 0, a = pivot(D, p); return [a[0], g.reach - G.stride * u + a[1], p]; };
    return { g, stance, at: swing(stance, (u) => stance(u - 1), g.off, 1, g.lift) };
  });
  const wave = (ph) => { const a = 2 * TAU * (ph - PK); return Math.cos(a + G.float * Math.sin(a)); };
  let base, amp; if (G.sink != null) { base = D.hipY - G.sink; amp = G.bob; } else { const c = legs[0].stance(0), m = legs[0].stance(PK), low = c[0] + Math.sqrt((L * .996) ** 2 - (c[1] - D.hipX * Math.sin(G.yaw)) ** 2), high = m[0] + Math.sqrt((L * G.knee) ** 2 - m[1] ** 2); amp = (high - low) / (1 - wave(0)); base = high - amp; }
  return {
    feet: (ph) => legs.map(({ g, at }, i) => { const u = ph - i * G.half, f = at(u - Math.floor(u)), s = i ? -1 : 1; return { x: s * g.track, y: f[0], z: f[1], pitch: f[2], toe: f[3], yaw: s * g.toeOut }; }),
    /** Every joint answers the one below it a little later: hips, back, head, and out along the arms. */
    apply(v, ph) {
      const w = TAU * ph, h = amp * wave(ph) - G.dip * (.5 + .5 * Math.cos(w - PI - .7)), roll = (l) => G.roll * osc(w - .15 - l, .16);
      v.y += base + h - D.hipY; v.x += G.shift * osc(w - .12); v.z += .007 * Math.sin(2 * w); v.tx += .010 * Math.sin(2 * w - .5); v.ty -= G.yaw * Math.cos(w); v.tz += roll(0) + G.tilt * .5;
      v.by += (G.yaw + G.chest) * Math.cos(w - .25); v.bz -= roll(.16) * 1.05 - G.tilt * .4; v.bx += G.nod * Math.cos(2 * w - .8); v.hx += G.nod * .5 * Math.cos(2 * w - 1.9); v.hy += .012 * Math.cos(w - 1.3); v.hz += roll(.5) * .28;
      v.cx += G.shift * .8 * osc(w - .3); v.cy += h * .85;
      for (const [p, u] of [['l', w], ['r', w + PI]]) { v[p + 'a'] -= G.arm * Math.cos(u - .14 + .15 * Math.sin(u - .14)); v[p + 'e'] -= G.swing * Math.cos(u - .66); v[p + 'sh'] -= .005 * Math.cos(2 * u - .9); }
    },
  };
}

// ───────────────────────── acting: from keys to frames ─────────────────────────
/** Pendulums and springs: everything loose follows the motion of whatever it hangs from, late, and settles after it. */
function settle(D, seen, dt, loop, out) {
  const N = seen.length, at = (f) => (loop ? (f % N + N) % N : clamp(f, 0, N - 1)), pre = loop ? Math.ceil(2.6 / dt) : 0;
  D.loose.forEach((e, k) => {
    const [x0, x1] = e.x, w = TAU * e.f, n = Math.max(1, Math.ceil(dt / .012)), h = dt / n; let a = 0, c = 0, va = 0, vc = 0;
    for (let f = -pre; f < N; f++) {
      const o = seen[at(f)][k], p = seen[at(f - 1)][k].p, q = seen[at(f + 1)][k].p, inv = qi(o.q), g = [0, -9.8 * e.g, 0], G = [0, -9.8 * (1 - e.g), 0];
      for (let i = 0; i < 3; i++) g[i] -= clamp((p[i] + q[i] - 2 * o.p[i]) / (dt * dt), -14, 14) * e.push;
      const d = add(qv(inv, g), G), ta = clamp(Math.atan2(-d[2], -d[1]), x0, x1), tc = clamp(Math.atan2(d[0], -d[1]), -e.s, e.s);
      if (f === -pre) { a = ta; c = tc; }
      for (let i = 0; i < n; i++) { va += (w * w * (ta - a) - 2 * e.z * w * va) * h; a += va * h; vc += (w * w * (tc - c) - 2 * e.z * w * vc) * h; c += vc * h; }
      if (f < 0) continue;
      const O = out[f]; for (const [n2, kx, kz] of e.bones) { const j = D.I[n2] * 6; O[j] += a * kx; O[j + 2] += c * kz; }
    }
  });
}
/** Plays one performance from start to end and returns its frames. */
function film(D, s) {
  const T = s.dur, loop = !s.once, N = s.frames, dt = T / (loop ? N : N - 1), base = { ...ZERO, ...expand(D, D.base) }, from = { ...base, ...expand(D, s.pose || {}), ...expand(D, s.from || {}) }, to = loop ? from : { ...base, ...expand(D, s.to || {}) }, K = {}, tracks = [], over = s.over ?? D.over;
  for (const [t, o, m] of s.keys || []) for (const [n, v] of Object.entries(expand(D, o))) (K[n] = K[n] || []).push([t, v, m]);
  // While a hand hangs or a thing is not loose in space, its place in space means nothing: it starts from, and stays at, the nearest place that was asked for.
  const idle = (n, st) => { const a = /^([lr])[FNP]?[xyz]$/.exec(n); if (a) return !st[a[1] + 'k']; const p = D.props.find((e) => n.length === e.name.length + 1 && n.startsWith(e.name) && /[xyzabc]$/.test(n)); return !!p && !st[p.name + 'W']; };
  if (!loop) for (const n in from) if (!K[n] && !idle(n, to) && !idle(n, from) && JSON.stringify(from[n]) !== JSON.stringify(to[n])) K[n] = [];
  for (const n in K) {
    let q = K[n].sort((a, b) => a[0] - b[0]); if (!q.length || q[0][0] > 0) q.unshift([0, idle(n, from) && q.length ? q[0][1] : from[n] ?? 0]);
    if (loop) q = [...q.map(([t, v, m]) => [t - T, v, m]), ...q, ...q.map(([t, v, m]) => [t + T, v, m])]; else if (q[q.length - 1][0] < T) q.push([T, idle(n, to) ? q[q.length - 1][1] : to[n] ?? 0]);
    if (n === 'L' || n === 'R') { K[n] = q; continue; }
    const [m, lag, o] = manner(n); tracks.push([n, track(shape(q, m * (s.slow || D.slow), o ? over : 0)), lag]);
  }
  const still = (f) => [[0, f], [T, f]], step = SIDES.map(([, sd], i) => { const n = i ? 'R' : 'L'; return footTrack(D, K[n] || still(from[n]), sd); }), G = s.gait && gaitOf(D, s.gait), S = s.drift && stepper(D, s.drift, [from.L, from.R]);
  const nb = Math.max(1, Math.round(T / D.breath)), ns = Math.max(1, Math.round(T / 7.5)), br = s.breath ?? 1, sway = s.sway ?? 1, tr = s.trem ?? D.trem, blinks = s.blinks || (T > 6 ? [.31 * T, .52 * T, .84 * T] : T > 1.6 ? [.44 * T] : []);
  const frames = [], seen = [];
  for (let f = 0; f < N; f++) {
    const t = f * dt, v = { ...from }, edge = loop ? 1 : ss(0, .35, t) * ss(T, T - .35, t); for (const [n, g, lag] of tracks) v[n] = g(t - lag * edge);
    const b = Math.sin(TAU * nb * t / T) * br, w = Math.sin(TAU * ns * t / T) * sway, w2 = Math.sin(TAU * (ns + 1) * t / T) * sway;
    v.bx -= .015 * b; v.lsh += .0045 * b; v.rsh += .0045 * b; v.hx += .006 * b; v.x += .006 * w; v.tz += .008 * w; v.bz -= .010 * w; v.hy += .016 * w2; v.hz += .010 * w; v.cx += .007 * w; v.cy += .004 * b;
    if (tr) { const a = TAU * Math.round(5.1 * T) * t / T, g = tr * (.62 + .38 * Math.sin(TAU * Math.max(1, Math.round(.7 * T)) * t / T)); v.cy += .0030 * g * Math.sin(a); v.cx += .0018 * g * Math.sin(a + 1.1); v.hz += .008 * g * Math.sin(a + 2); }
    for (const q of blinks) v.lid = Math.max(v.lid, lerp(v.lid, 1, ss(q - .07, q, t) * ss(q + .17, q + .05, t)));
    let feet; if (G) { let ph = t / T * (s.cycles || 1); if (s.back) ph = -ph; feet = G.feet(ph); G.apply(v, ph); } else feet = S ? S(t / T) : step.map((g) => g(t));
    if (s.slide) { const d = s.slide(t); feet.forEach((q) => { q.x -= d; }); }
    if (s.hook) s.hook(v, t, feet, D);
    const O = new Float32Array(D.bones.length * 6), W = solve(D, v, feet, O); frames.push(O);
    seen.push(D.loose.map((e) => { const a = W[e.parent]; return { q: a.q, p: add(a.p, qv(a.q, sub(e.at, D.P[e.parent]))) }; }));
  }
  settle(D, seen, dt, loop, frames); return frames;
}
/** Clip objects as the crowd wants them. Each is worked out once, when its first frame is asked for, and let go after its last. */
function makeClips(D, table) {
  const out = {};
  for (const [name, s] of Object.entries(table)) {
    s.frames = s.still ? 2 : Math.max(8, Math.round(s.dur * (s.fps || 20)));
    const c = { frames: s.frames, dur: s.dur }; let reel = null;
    for (const k of ['once', 'ends', 'starts', 'hand', 'wall', 'cart', 'as', 'touch', 'side']) if (s[k] != null) c[k] = s[k]; if (s.drift) { c.slide = s.drift.slide || 0; c.turn = s.drift.turn || 0; }
    if (s.gait) c.stride = s.gait.stride * (s.cycles || 1) * (s.back ? -1 : 1);
    if (s.slide) c.travel = (ph) => s.slide(clamp(ph) * s.dur);
    if (s.cart) c.cartAt = (ph) => (s.cartAt ? s.cartAt(ph * s.dur) : [0, CART_Z, 0]);
    c.pose = (ph, P) => {
      if (!reel) reel = film(D, s);
      const f = Math.min(s.frames - 1, Math.round(ph * (s.once ? s.frames - 1 : s.frames))), o = reel[f];
      for (let i = 0; i < D.bones.length; i++) { const j = i * 6, n = D.bones[i].name; if (o[j] || o[j + 1] || o[j + 2]) P.rot(n, o[j], o[j + 1], o[j + 2]); if (o[j + 3] || o[j + 4] || o[j + 5]) P.move(n, o[j + 3], o[j + 4], o[j + 5]); }
      if (f === s.frames - 1) reel = null;
    };
    out[name] = c;
  }
  return out;
}
const SWAP = { l: 'r', r: 'l', ba: 'bc', bc: 'ba' };
const other = (n) => SWAP[n] || (/^[lr][A-Z]/.test(n) ? SWAP[n[0]] + n.slice(1) : /^(coat|bag|cape|flap|hair)\w*[LR]$/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : n);
/** The same performance with left and right exchanged; `more` overrides what has to differ (an `ends`, for instance). */
const mirror = (c, more) => ({
  ...c, ...(SWAP[c.touch] ? { touch: SWAP[c.touch] } : {}), ...(c.side ? { side: SWAP[c.side] } : {}), ...(c.hand ? { hand: [SWAP[c.hand[0]], c.hand[1], c.hand[2]] } : {}), ...(c.slide ? { slide: -c.slide } : {}), ...(c.turn ? { turn: -c.turn } : {}),
  ...(c.travel ? { travel: (ph) => -c.travel(ph) } : {}), ...(c.cartAt ? { cartAt: (ph) => { const [x, z, y] = c.cartAt(ph); return [-x, z, -y]; } } : {}), ...more,
  pose: (ph, P) => c.pose(ph, { rot: (n, x = 0, y = 0, z = 0) => P.rot(other(n), x, -y, -z), move: (n, x = 0, y = 0, z = 0) => P.move(other(n), -x, y, z) }),
});
/** Adds mirrored takes: list = { newName: oldName | [oldName, more] }. */
const both = (clips, list) => { for (const [n, q] of Object.entries(list)) { const [from, more] = Array.isArray(q) ? q : [q]; clips[n] = mirror(clips[from], more); } return clips; };
const loop = (dur, pose, keys = [], more = {}) => ({ dur, pose, keys, ...more });
const once = (dur, keys, more = {}) => ({ dur, keys, once: true, ...more });
const go = (gait, cycles, pose, keys = [], more = {}) => ({ dur: gait.dur * cycles, gait, cycles, pose, keys, ...more });
/** Planted feet under a moving body: { slide: metres to the left per loop } or { turn: radians to the left per loop }. */
const shift = (dur, drift, pose, keys = [], more = {}) => ({ dur, drift, pose, keys, blinks: [], sway: 0, ...more });
/** n quick beats of period d from time t: arrive at a, then at b. */
const beats = (t, n, d, a, b) => Array.from({ length: n * 2 }, (_, i) => [t + i * d / 2, i % 2 ? b : a]);

// How loose things behave: g = how much gravity straightens them, push = how much they lag, f = beats per second, z = damping, x = [forward, back] limits, s = sideways limit.
const HANGS = {
  coat: { g: .30, push: .75, f: 1.3, z: .30, x: [-.15, .15], s: .15 }, beard: { g: .35, push: .70, f: 1.9, z: .34, x: [-.45, .06], s: .22 }, bag: { g: 1, push: 1, f: 1.05, z: .14, x: [-.90, .22], s: .42 },
  scarf: { g: .85, push: 1, f: 1.4, z: .20, x: [-1, .01], s: .30 }, flap: { g: .30, push: .9, f: 2.1, z: .24, x: [-.30, .30], s: .10 }, capeB: { g: .45, push: .8, f: 1.2, z: .32, x: [-.22, .60], s: .20 }, cape: { g: .45, push: .8, f: 1.25, z: .30, x: [-.40, .40], s: .25 },
};
/** Bones and physics for the hanging things of one figure: list = [[name, parent, place, kind], ...]. */
function loosen(D, list) {
  D.extra = list.map(([name, parent, pos]) => ({ name, parent, pos }));
  D.loose = [{ ...HANGS.coat, parent: 'root', at: [0, D.hipY, 0], bones: SKIRT.map(([n]) => [n, .5, .8]) }, { ...HANGS.beard, parent: 'jaw', at: [0, D.headY, D.headZ + .045], bones: [['beard', 1, 1]] }, ...list.map(([n, parent, at, kind]) => ({ ...HANGS[kind], parent, at, bones: [[n, 1, 1]] }))];
}
const THUMB_UP = () => qe(HALF, 0, 0); // a cup or can in the fist: its top on the side of the thumb

// ═════════════════════════ CARTMAN ═════════════════════════
// Broad, bent under his own shoulders, heavy on his feet, one bad leg. 1.74 m as he stands, eyes at 1.59, radius .34.
const CARTMAN = {
  rootY: .93, spineY: 1.04, chestY: 1.22, neckY: 1.47, neckR: .062, headY: 1.515, headZ: .035, headS: 1.06, poke: .20, hipX: .095, hipY: .91, kneeY: .49, ankleY: .090, heel: -.073, ball: .113, foot: 1.08,
  shoulder: [.205, 1.410, -.012], elbow: [.262, 1.115, -.018], wrist: [.290, .852, .018], handScale: 1.06, hand: { fat: 1.13, bone: .35, width: 1.07 }, long: 1, hem: .58, legR: .092, calfR: .088, trem: 0, breath: 3.9, slow: 1.08, over: .05,
  skull: skull({ w: 1.02, jaw: 1.07 }), lipW: .0245,
};
CARTMAN.coat = coatForm([
  [.58, .236, .196, -.192, 2.3], [.72, .230, .197, -.190, 2.3], [.86, .223, .201, -.183, 2.3], [.93, .217, .202, -.177, 2.35], [1.03, .209, .200, -.168, 2.4], [1.12, .205, .191, -.168, 2.5], [1.22, .209, .179, -.178, 2.5],
  [1.32, .215, .166, -.186, 2.6], [1.38, .215, .145, -.180, 2.5], [1.425, .199, .112, -.160, 2.4], [1.455, .164, .086, -.134, 2.3], [1.48, .118, .074, -.110, 2.2], [1.50, .082, .066, -.094, 2.1],
], { hem: CARTMAN.hem, hinge: CARTMAN.hipY, fold: .0095, lean: 1.4, swing: .016, crumple: .0035 });
loosen(CARTMAN, [['bagL', 'root', [.212, .915, .070], 'bag'], ['bagR', 'root', [-.205, .905, -.050], 'bag'], ['scarf', 'chest', [.045, 1.375, .152], 'scarf'], ['flapL', 'head', [.092, 1.660, .018], 'flap'], ['flapR', 'head', [-.092, 1.660, .018], 'flap']]);
CARTMAN.props = [{ name: 'find', pos: [0, 1.10, 0], home: 'chest', at: [-.090, 1.10, .080], grip: [-.050, -.080, .004], turn: THUMB_UP }];
CARTMAN.base = { y: -.025, z: -.030, tx: .06, tz: .015, bx: .30, bz: -.02, hx: .06, bl: -.0015, br: -.0025, bi: -.10, low: .30, lsh: .006, la: .12, lt: .20, le: .40, ra: .08, rt: .22, re: .46, L: [.13, .02, .30], R: [.12, -.05, .18] };
rig(CARTMAN);

// The cart: its handle is .52 m in front of him while he pushes, .47 m behind the cart's own middle.
const BAR_Z = .52, BAR_BACK = -.47, BAR_Y = 1.02, CART_Z = BAR_Z - BAR_BACK, HOME = [0, CART_Z, 0];
/** Puts hands on the handle of a cart at [x, z, yaw]; k = how firmly (0 lets go). */
function gripCart(v, [x, z, yaw], which = 'lr', k = 1) {
  const c = Math.cos(yaw), n = Math.sin(yaw);
  for (const [p, s] of SIDES) {
    if (!which.includes(p) || k <= 0) continue;
    const bx = x + s * .19 * c + (BAR_BACK - .070) * n, bz = z - s * .19 * n + (BAR_BACK - .070) * c, w = k / (k + (1 - k) * v[p + 'k'] || 1), to = { x: s * (bx - v.cx), y: BAR_Y + .048 - v.cy, z: bz - v.cz, Fx: s * n, Fy: -.20, Fz: c, Nx: -s * n * .2, Ny: -1, Nz: -.20 * c, Px: .50, Py: -1, Pz: -.50 };
    for (const q in to) v[p + q] = lerp(v[p + q], to[q], w); GRASP.grip.forEach((g, i) => { v[p + i] = lerp(v[p + i], g, k); }); v[p + 'k'] = lerp(v[p + 'k'], 1, k);
  }
}
const pushing = (v) => gripCart(v, HOME);

const CG = { dur: 1.24, stride: 1.10, reach: .295, off: .61, rise: .42, strike: .20, push: .60, lift: .044, track: .105, toeOut: .24, yaw: .06, chest: .045, roll: .042, shift: .040, nod: .016, arm: .20, swing: .10, knee: .972, float: .10, half: .47, dip: .014, tilt: .015, r: { lift: .032, push: .42 } };
const C_DEAD = { y: -.74, z: -.35, tx: -1.50, tz: 0, bx: .06, bz: 0, hx: -1.82, hy: 0, hz: .30, pk: -1, lid: .96, low: .1, jaw: .05, bi: 0, bl: 0, br: 0, l: [.42, .05, -.62], r: [.36, .05, -.46], HO: 'lie', HF: 'relax', L: [.16, .58, .5, 0, -1.25], R: [.13, .50, .4, 0, -1.15] };
const C_CART = { bx: .37, hx: .14, z: -.055 };

const CARTMAN_CLIPS = {
  // Weight from leg to leg, a look down the street from under his brows, something to chew on.
  stand: loop(6.6, {}, [[.95, { ey: .35 }], [1.35, { hy: .42, by: .10, bl: .002 }], [2.7, { hy: .46, ey: .05 }], [3.0, { ey: -.38, bl: -.0015 }], [3.55, { hy: -.24, by: -.07, x: -.026, tz: -.022, bz: .02 }], [4.0, { jaw: .05 }], [4.25, { jaw: .01 }], [4.5, { jaw: .045 }], [4.8, { jaw: 0 }], [5.3, { hy: -.28, ey: 0, by: -.05 }], [6.6, { x: 0, hy: 0 }]], { fps: 14 }),
  // Digs his fingers into beard and jaw, slowly, then wipes the nose with the back of the hand.
  idle2: loop(5.4, {}, [[.7, { r: [.055, 1.43, .30], ro: 'face', rf: 'claw', hz: .14, hx: -.04 }], ...beats(.9, 4, .34, { r: [.050, 1.462, .30], jaw: .03 }, { r: [.058, 1.425, .30], jaw: 0 }), [2.4, { r: [.050, 1.440, .30], ey: .3 }], [3.0, { r: [.010, 1.545, .33], ro: 'heart', rf: 'loose', hx: .12, hz: 0, ey: 0 }], [3.4, { r: [.140, 1.530, .32], hy: .16, lid: .5 }], [4.0, { r: 0, rf: 'relax', lid: 0, hy: 0 }], [4.6, { hx: .06 }]], { fps: 18, touch: 'r' }),
  // The back hurts: a fist in the small of it, a slow stretch, a face, and down again into the old shape.
  idle3: loop(6.2, {}, [[.9, { l: [.13, 1.04, -.24], lo: 'back', lf: 'fist' }], [2.0, { bx: -.02, hx: -.30, z: .015, lid: .7, sn: .5, jaw: .08, bi: .10 }], [2.6, { bz: .10 }], [3.3, { bz: -.10, jaw: .02 }], [4.3, { bx: .34, hx: .16, z: -.035, lid: 0, sn: 0, jaw: 0, bi: -.10, bz: -.02 }], [5.0, { l: 0, lf: 'relax' }], [5.7, { hx: .06, bx: .30, z: -.030 }]], { fps: 14, touch: 'l' }),
  walk: go(CG, 2, C_CART, [[.9, { hy: .36, ey: .25 }], [1.65, { hy: .30 }], [2.2, { hy: 0, ey: 0 }]], { cart: 1, hook: pushing }),
  hurry: go({ ...CG, dur: .90, stride: 1.32, reach: .335, off: .575, strike: .26, push: .82, shift: .030, nod: .024 }, 2, { ...C_CART, bx: .47, hx: .02, bi: -.2 }, [[.8, { hy: -.22 }], [1.4, { hy: 0 }]], { cart: 1, hook: pushing }),
  // Stops dead, slowly raises the chin, one eye narrower than the other.
  spot: once(2.0, [[.18, { ex: -.18, lid: -.20 }], [.42, { hx: -.04, bl: .004, br: .003, bi: 0 }], [.95, { hz: .14, bl: .002, br: -.004, bi: -.28, low: .8, lid: .16 }], [1.25, { bx: .37, z: -.005, lsh: .016, rsh: .014 }], [1.45, { jaw: .05 }]]),
  // No hello. Straight at you, hand already coming up.
  approach: go({ ...CG, dur: 1.14, stride: 1.18, reach: .31, push: .70 }, 2, { bx: .35, hx: -.05, bi: -.30, low: .55, r: [.16, 1.10, .37], ro: 'beg', rf: 'cup', lt: .25, le: .58, lf: 'loose' }, [[.8, { r: [.11, 1.18, .45], hz: .06 }], [1.7, { r: [.16, 1.10, .37], hz: 0 }]], { hand: ['r', 1.19, .54] }),
  // Hand out at belly height, a small upward nudge that says: well?
  beg: loop(3.8, { bx: .37, hx: -.05, z: -.015, r: [.06, 1.24, .55], ro: 'beg', rf: 'cup', low: .45, lt: .24 }, [[.55, { r: [.05, 1.285, .57], bl: .004, hz: .08 }], [.90, { r: [.06, 1.235, .55] }], [1.25, { r: [.05, 1.29, .57] }], [1.7, { r: [.06, 1.24, .55], rf: 'open', bl: -.0015 }], [2.2, { ex: .28 }], [2.6, { ex: 0 }], [3.0, { rf: 'cup', hz: -.03 }], [3.4, { bz: .02 }]], { hand: ['r', 1.30, .66] }),
  // Closer and bigger: a fist against his own chest, then the hand again, higher.
  beg2: loop(4.0, { bx: .33, hx: -.09, z: .025, y: -.035, r: [.04, 1.38, .57], ro: 'beg', rf: 'cup', bi: .06, low: .4, L: [.14, .10, .28] }, [[.45, { l: [.045, 1.21, .30], lo: 'heart', lf: 'flat', jaw: .05 }], [.75, { l: [.050, 1.21, .335] }], [.95, { l: [.045, 1.21, .30], jaw: 0 }], [1.35, { r: [.03, 1.435, .60], bl: .006, br: .006, bx: .39 }], [1.65, { r: [.04, 1.38, .57] }], [1.95, { r: [.03, 1.43, .60] }], [2.6, { l: 0, bl: -.001, br: -.002, hz: .12 }], [3.3, { r: [.04, 1.38, .57], bx: .33, hz: 0 }]], { hand: ['r', 1.44, .69], touch: 'l' }),
  // Under your eyes now. The hand does not move at all; he does the moving, slowly from side to side.
  beg3: loop(4.4, { bx: .36, hx: -.12, z: .055, y: -.030, r: [.02, 1.485, .59], ro: 'beg', rf: 'open', bi: -.42, bl: -.004, br: -.005, low: .85, lsh: .020, rsh: .022, l: [.30, 1.06, .20], lo: 'jab', lf: 'claw', L: [.16, .16, .24], R: [.14, -.06, .26] }, [[1.0, { x: .035, hy: .10, hz: -.10 }], [1.5, { jaw: .07, sn: .6 }], [1.8, { jaw: 0 }], [2.3, { rf: 'claw', x: .02 }], [2.6, { rf: 'open' }], [3.3, { x: -.035, hy: -.10, hz: .10, sn: .1 }], [4.4, { x: 0, hy: 0, hz: 0, sn: 0 }]], { hand: ['r', 1.49, .68], blinks: [3.1] }),
  // Wide, low and in the way: whichever side you try, that shoulder is already there.
  block: loop(3.6, { bx: .30, hx: -.06, y: -.065, bi: -.30, low: .6, H: [.44, 1.07, .24], HO: 'open', HF: 'open', L: [.21, .03, .36], R: [.20, -.01, .34] }, [[.75, { x: .085, tz: .05, by: .12, l: [.50, 1.16, .27], hy: .08 }], [1.6, { x: .08, l: [.46, 1.08, .25] }], [2.2, { x: -.085, tz: -.05, by: -.12, r: [.50, 1.16, .27], hy: -.08, hz: -.06 }], [3.0, { x: -.08, r: [.46, 1.08, .25] }], [3.6, { x: 0, tz: .015, by: 0, hy: 0, hz: 0 }]], { hand: ['l', 1.18, .32] }),
  // Pushes on beside you with one hand, the other one open toward you, on his left.
  follow: go({ ...CG, dur: 1.16, stride: 1.16, reach: .31 }, 3, { ...C_CART, bx: .32, hy: .85, hx: -.04, by: .16, ey: .12, l: [.44, 1.14, .30], lo: [[.50, .14, .86], [-.1, 1, -.1], [.6, -1, -.3]], lf: 'cup' }, [[.9, { l: [.48, 1.22, .33], bl: .005 }], [1.3, { l: [.44, 1.14, .30], bl: -.001 }], [1.95, { hy: .10, ey: 0 }], [2.5, { hy: .10 }], [2.9, { hy: .85, ey: .12 }], [3.2, { l: [.49, 1.24, .32] }]], { cart: 1, hook: (v) => gripCart(v, HOME, 'r'), hand: ['l', 1.24, .41] }),
  // Hears the no, chews on it, throws it over his shoulder with one swing of the arm.
  reject: once(2.6, [[.35, { hx: -.06, lid: .30, bi: -.30, jaw: .03 }], [.80, { r: [.10, 1.30, .36], ro: 'down', rf: 'loose', hz: .10 }], [1.12, { r: [.42, 1.42, .30], ro: 'push', rf: 'open', by: -.22, hy: -.34, sn: .7, jaw: .10 }], [1.5, { r: [.44, 1.30, .28], jaw: 0 }], [2.0, { r: 0, rf: 'relax', hy: -.40, hx: .12, sn: .2, by: -.12 }]]),
  // It bursts out of him: both arms down, a stamp, a mouth wide open, a fist that stays in the air, breathing.
  rage: once(3.2, [[.32, { bx: .44, y: -.07, hx: .20, lid: .4, bi: -.45, HF: 'fist', H: [.24, 1.18, .28], HO: 'blow' }], [.60, { bx: .16, y: -.015, hx: -.26, jaw: .30, lid: -.15, sn: 1, H: [.40, .96, .18], HO: 'jab', bl: -.004, br: -.004 }], [.72, { R: [.15, .12, .26] }, .22], [.80, { y: -.075, x: -.02 }], [1.15, { r: [.16, 1.50, .38], ro: 'blow', bx: .30, hx: -.08, jaw: .14, y: -.05 }], ...beats(1.38, 3, .30, { r: [.14, 1.43, .45] }, { r: [.16, 1.52, .38] }), [2.3, { jaw: .05, hy: .06 }], [2.65, { r: [.20, 1.30, .34], jaw: .02, sn: .4 }], [3.2, { r: 0 }]], { breath: 2.2 }),
  // Everything that was holding him up lets go.
  giveUp: once(3.0, [[.40, { lsh: .030, rsh: .030, H: [.32, 1.04, .30], HO: 'shrug', HF: 'cup', bl: .006, br: .006, bi: .10, hz: .10 }], [1.05, { lsh: -.010, rsh: -.012, H: 0, HF: 'relax', bx: .40, hx: .36, y: -.045, lid: .35, jaw: .06, bl: -.001, br: -.002 }], [1.5, { hy: .20, jaw: 0 }], [1.95, { hy: -.18 }], [2.4, { hy: .04, hx: .28 }]]),
  leave: go({ ...CG, dur: 1.34, stride: 1.02, reach: .275, push: .52 }, 3, { ...C_CART, bx: .43, hx: .30, bi: -.2 }, [[.85, { hy: .16 }], [1.25, { hy: -.14 }], [1.7, { hy: 0 }], [2.35, { hy: -.95, hx: .02, by: -.16, ey: -.2 }], [3.0, { hy: -.92 }], [3.5, { hy: 0, hx: .30, by: 0, ey: 0 }]], { cart: 1, hook: pushing }),
  // Weighs it in his hand, closes the fist round it, taps his chest, one slow nod.
  thanks: once(2.8, [[.40, { r: [.05, 1.18, .42], ro: 'beg', rf: 'cup', hx: .36 }], [.68, { r: [.05, 1.22, .42] }], [.86, { r: [.05, 1.17, .42] }], [1.10, { rf: 'fist' }], [1.40, { r: [.045, 1.23, .31], ro: 'heart', hx: -.04, bi: .08, sm: .5, low: .7 }], [1.62, { r: [.050, 1.23, .345] }], [1.82, { r: [.045, 1.23, .31], hx: .20 }], [2.15, { hx: 0 }], [2.45, { r: 0, rf: 'relax', sm: .2 }]], { touch: 'r' }),
  flinch: once(1.5, [[.11, { lsh: .045, rsh: .045, hx: .22, hy: -.25, lid: 1, bx: .42, y: -.07, l: [.10, 1.46, .34], lo: 'stop', lf: 'claw', bl: .004, br: .004 }], [.42, { lid: .2, l: [.12, 1.42, .36] }], [.62, { lid: -.1, hx: -.02, hy: 0 }], [.95, { l: [.24, 1.16, .30], lsh: .010, rsh: .006 }]], { blinks: [] }),
  cower: loop(2.6, { y: -.30, z: -.10, tx: .28, bx: .78, hx: .74, lid: .85, H: [.085, 1.215, .36], HO: 'head', HF: 'cup', lsh: .03, rsh: .03, bi: .25, bl: .002, br: .002, L: [.15, .06, .34], R: [.14, -.07, .30] }, [[.8, { y: -.32, hx: .80 }], [1.3, { lid: .35, hx: .62, ex: -.2 }], [1.7, { lid: .9, hx: .78, ex: 0 }]], { breath: 1.8, blinks: [], touch: true }),
  // He leaves the cart. Heavy, wide, nothing smooth about it.
  flee: go({ dur: .76, stride: 1.90, reach: .335, off: .435, flat: .08, rise: .20, strike: .10, push: 1.0, lift: .10, track: .110, toeOut: .24, yaw: .11, chest: .12, roll: .05, shift: .036, nod: .030, arm: .55, swing: .22, sink: .080, bob: .022, peak: .43, float: 0, tilt: .02 }, 2, { y: 0, bx: .42, hx: -.06, le: 1.15, re: 1.20, lt: .30, rt: .32, HF: 'loose', jaw: .10, lid: -.1, bi: .1 }, [[.65, { hy: -.75, by: -.10 }], [1.0, { hy: -.6 }], [1.3, { hy: 0, by: 0 }]]),
  fall: once(2.4, [[.13, { by: .30, bx: .06, hx: -.25, hy: .30, jaw: .16, lid: -.3, l: [.36, 1.28, .22], r: [.30, 1.18, .30], HO: 'open', HF: 'wide' }], [.45, { R: [.17, -.27, .3] }, .30], [.50, { y: -.10, z: -.13, bx: .02 }], [.98, { y: -.50, z: -.31, tx: -.50, bx: .30, by: .05, hx: -.40, hy: .1, l: [.42, .52, -.30], r: [.38, .36, -.52], HO: 'lie' }, .50], [1.30, { y: -.74, z: -.35, tx: -1.44, hx: -1.45, l: [.44, .16, -.66], r: [.38, .06, -.50] }, .34], [1.38, { L: C_DEAD.L, R: C_DEAD.R }, .42], [1.62, { ...C_DEAD, L: C_DEAD.L, R: C_DEAD.R }]], { to: C_DEAD, ends: 'dead', blinks: [], over: 0 }),
  dead: loop(1, C_DEAD, [], { still: true, breath: 0, sway: 0, blinks: [] }),

  // Bent over a street bin whose rim is .95 high and .33 to .42 in front of him: upper arms over the rim, forearms down in it. One arm, then the other, stops, listens, digs on.
  digBin: loop(5.2, { y: -.045, z: -.08, tx: .36, bx: .80, hx: 1.00, l: [.17, .87, .53], r: [.13, .79, .55], HO: 'dig', HF: 'claw', low: .5, L: [.15, -.02, .32], R: [.14, -.10, .24] }, [[.5, { r: [.10, .86, .53], by: .10 }], [.8, { r: [.17, .78, .57], bz: .04, bx: .86 }], [1.15, { r: [.12, .87, .53], l: [.15, .83, .55] }], [1.5, { l: [.09, .78, .56], by: -.12, hz: .12 }], [1.8, { l: [.18, .87, .53], r: [.10, .80, .55] }], [2.15, { l: [.12, .78, .57], hz: -.08 }], [2.6, { bx: .62, hx: .30, by: .08, l: [.16, .92, .52], r: [.13, .90, .53] }], [3.0, { hy: .55, ey: .3 }], [3.5, { hy: .50 }], [3.95, { hy: 0, ey: 0, hx: 1.02, bx: .84 }], [4.3, { r: [.09, .78, .57], l: [.18, .87, .54], by: .12 }], [4.7, { r: [.16, .87, .53], l: [.10, .78, .56], by: -.05 }]], { fps: 18, over: 0 }),
  // Finds something in his coat, holds it up against the light, turns it, one eye shut, and puts it away for himself.
  holdUp: once(4.6, [[.45, { r: [.17, 1.02, .30], ro: 'heart', rf: 'claw', hx: .45, hy: -.10 }], [.70, { find: 'r', rf: 'hold' }, .10], [1.30, { r: [.10, 1.68, .36], ro: 'lift', hx: -.36, hy: -.10, bx: .14, z: -.015, lid: .14, low: .8 }], [1.9, { ro: [[-.75, .70, .10], [-.60, -.60, .50], [.80, -.7, .10]], hz: .20, bl: .006 }], [2.5, { ro: [[.10, 1, .30], [-.95, .15, .15], [.75, -.8, .10]], hz: -.14, bl: 0, br: .006 }], [3.0, { sm: .5, r: [.10, 1.66, .36] }], [3.7, { r: [.17, 1.03, .30], ro: 'heart', hx: .30, hy: -.12, bx: .30, z: -.030, sm: .2 }], [3.86, { find: 'home', rf: 'loose' }, .10], [4.2, { r: 0, rf: 'relax' }]], { hand: ['r', 1.77, .38], touch: 'r' }),
  // For you. Looks at it once more, holds it out, pushes it a bit nearer when you wait, takes it back with a shrug.
  offer: once(4.8, [[.42, { r: [.17, 1.02, .30], ro: 'heart', rf: 'claw', hx: .40 }], [.66, { find: 'r', rf: 'hold' }, .10], [1.05, { r: [.08, 1.20, .38], ro: 'shake', hx: .34 }], [1.55, { r: [.04, 1.28, .57], hx: -.06, bi: .12, bl: .005, br: .005, bx: .36, z: -.005 }], [2.2, { hz: .14 }], [2.5, { r: [.03, 1.33, .60], bx: .40, z: .02 }], [2.8, { r: [.04, 1.29, .57] }], [3.05, { hx: .10 }], [3.25, { hx: -.06 }], [3.75, { r: [.17, 1.04, .30], ro: 'heart', bl: -.001, br: -.002, bi: -.1, hz: 0, bx: .30, z: -.030, lsh: .022, rsh: .022 }], [3.95, { find: 'home', rf: 'loose' }, .10], [4.3, { r: 0, rf: 'relax', lsh: .006, rsh: 0, hy: -.2 }]], { hand: ['r', 1.33, .69], touch: 'r' }),
  // Rattles his find beside the ear and listens, then rattles it at you.
  shakeCan: loop(3.8, { find: 'r', rf: 'hold', r: [.21, 1.50, .24], ro: 'ear', hz: -.16, hy: .10, hx: .02 }, [...beats(.30, 4, .20, { r: [.215, 1.54, .25] }, { r: [.205, 1.48, .235] }), [1.35, { ey: -.4, bl: .005, br: .005, r: [.205, 1.50, .24] }], [1.95, { r: [.09, 1.40, .52], ro: 'shake', hz: .08, hy: 0, ey: 0, bx: .35 }], ...beats(2.12, 4, .19, { r: [.09, 1.45, .53] }, { r: [.09, 1.37, .51] }), [3.1, { r: [.09, 1.40, .52], bl: -.001, br: -.002 }], [3.8, { r: [.21, 1.50, .24], ro: 'ear', hz: -.16, hy: .10, bx: .30 }]], { hand: ['r', 1.43, .64], over: 0, fps: 24, touch: 'r' }),
  // Knots the bag on his belt: twist, pull, check.
  tieBag: loop(3.8, { bx: .44, by: .34, bz: -.10, hx: .62, hy: .60, l: [.325, .965, .085], lo: [[-.75, -.45, .45], [-.4, .1, -.9], [.9, -.3, -.6]], r: [-.140, .985, .150], ro: [[-.90, -.35, .10], [.10, -.2, -1], [.4, -.8, .5]], HF: 'pinch' }, [[.4, { l: [.300, .985, .100], r: [-.170, 1.000, .140] }], [.8, { l: [.350, 1.015, .070], r: [-.105, 1.030, .170], sn: .4 }], [1.15, { l: [.315, .970, .090], r: [-.155, .985, .145], sn: 0 }], [1.5, { l: [.295, 1.000, .105], r: [-.175, .975, .140] }], [1.95, { l: [.355, 1.030, .065], r: [-.095, 1.045, .175], sn: .5 }], [2.6, { hx: -.02, hy: .05, by: .22, ey: 0 }], [3.1, { hx: -.02 }], [3.5, { hx: .62, hy: .60, by: .34 }]], { fps: 18, over: 0, touch: true }),
  // Backs up half a step, then shoves the whole cart across your path and lets it roll. cartAt(1) is where it stays.
  shoveCart: once(3.0, [[.50, { bx: .38, z: -.13, y: -.05, hx: -.02, bi: -.3 }], [.55, { L: [.13, -.10, .3] }], [.95, { z: -.17, y: -.08, bx: .44 }], [1.22, { z: .10, y: -.05, bx: .52, jaw: .10, sn: .7 }, .24], [1.24, { L: [.14, .24, .2] }, .30], [1.30, { H: [.20, 1.08, .52], HO: 'push', HF: 'open' }, .20], [1.75, { H: [.20, 1.10, .56], jaw: .02 }], [2.2, { hx: -.12, hz: .08, bx: .30, sn: .3 }], [2.4, { L: [.13, .02, .3] }], [2.5, { H: 0, HF: 'relax', z: -.03, y: -.025 }]], {
    cart: 1, hand: ['r', 1.07, .60], over: 0,
    cartAt: (t) => { const a = ss(.45, .95, t), p = ss(1.0, 1.9, t); return [-.34 * p, CART_Z - .13 * a * (1 - p) + .62 * p, .10 * a + 1.18 * ss(1.02, 1.95, t)]; },
    hook(v, t) { gripCart(v, this.cartAt(t), 'lr', ss(.10, .42, t) * ss(1.36, 1.20, t)); },
  }),
  // The bad wheel again. A look at it, two kicks, a tug at the handle to see if it helped.
  kickWheel: once(3.6, [[.35, { hx: .75, hy: .16, ey: .1 }], [.80, { bi: -.4, sn: .4, x: -.055, z: -.02 }], [.98, { L: [.13, -.16, .1, .10, .5] }, .26], [1.18, { L: [.225, .47, 0, .065, -.12], z: .07, bx: .22, jaw: .12 }, .16], [1.50, { L: [.13, -.14, .1, .10, .5], z: 0 }, .26], [1.70, { L: [.225, .48, 0, .060, -.12], z: .075, bx: .20 }, .16], [2.10, { L: [.13, .02, .30], x: 0, z: -.03, bx: .36, jaw: 0, sn: .2 }, .34], [2.9, { hx: .30, bl: .004 }]], {
    cart: 1, over: 0, cartAt: (t) => [0, CART_Z + .018 * bell(t - 1.24, .07) + .022 * bell(t - 1.76, .07) + .035 * Math.sin(TAU * 3 * (t - 2.35)) * ss(2.35, 2.45, t) * ss(3.05, 2.85, t), .02 * bell(t - 1.24, .10) + .03 * bell(t - 1.76, .10)],
    hook(v, t) { gripCart(v, this.cartAt(t), 'lr', ss(.10, .50, t) * ss(3.55, 3.15, t)); },
  }),
  // Back against the pile, arms round it as far as they go. Nobody touches this. The cart stands across behind him.
  guardPile: loop(4.6, { y: -.045, z: -.05, tx: -.02, bx: .26, hx: -.02, H: [.40, 1.03, -.20], HO: [[.35, -.30, -.85], [-.5, -.8, .1], [1, -.1, .3]], HF: 'open', bi: -.40, bl: -.004, br: -.004, low: .75, lid: .05, L: [.19, .05, .40], R: [.18, 0, .36] }, [[.8, { ey: .4 }], [1.2, { hy: .40, by: .10, x: .03 }], [2.1, { hy: .36, ey: 0 }], [2.4, { ey: -.4 }], [2.8, { hy: -.42, by: -.10, x: -.03, sn: .5 }], [3.8, { hy: -.38, ey: 0 }], [4.5, { hy: 0, by: 0, x: 0, sn: 0 }]], { cart: 1, cartAt: () => [.04, -.64, HALF], fps: 14 }),
  // A false start at you: one step, chest first, and he stops with his face where yours is.
  lunge: once(1.9, [[.28, { z: -.09, bx: .38, y: -.055, lid: .15 }], [.50, { L: [.15, .34, .18], z: .17, bx: .40, hx: -.10, lid: -.25, bi: -.45, jaw: .14, sn: 1, H: [.34, 1.04, .20], HO: 'jab', HF: 'claw', lsh: .025, rsh: .025, y: -.07 }, .20], [1.15, { jaw: .03, hz: .10 }], [1.55, { L: [.13, .02, .30] }], [1.60, { z: -.03, H: 0, sn: .3 }]], { hand: ['l', 1.05, .28], blinks: [] }),
};

/** Corrective steps: clear of a wall, a neighbour, a bin. The hands stay near the coat. */
const C_TIGHT = { bx: .24, by: -.10, lt: .05, rt: .05, le: .85, re: .80, lsh: .02, rsh: .02, L: [.10, .03, .18], R: [.10, -.03, .14] };
/** Supine a second way: one knee left up, an arm across the belly. */
const C_DEAD3 = { ...C_DEAD, hy: .45, hz: -.20, l: [.06, .425, -.70], lo: [[-1, -.10, -.10], [0, -1, 0], [.8, .1, .4]], lf: 'relax', r: [.46, .05, -.92], L: [.17, .60, .55, 0, -1.25], R: [.15, .16, .20, 0, 0] };
Object.assign(CARTMAN_CLIPS, {
  // The other leg this time: studies the pavement, finds nothing, squares his shoulders against the wind.
  stand2: loop(7.6, { x: -.026, tz: -.020, bz: .02, L: [.145, .05, .36], R: [.11, -.03, .14] }, [[1.0, { hx: .32, ey: .1 }], [1.9, { hy: .16 }], [2.5, { hy: -.12, ey: -.2 }], [3.1, { hx: .02, hy: -.46, by: -.10, ey: 0 }], [4.5, { hy: -.42, jaw: .035 }], [4.8, { jaw: 0 }], [5.4, { hy: .10, by: .02, lsh: .026, rsh: .022, bx: .27 }], [6.0, { lsh: .006, rsh: 0, bx: .32 }], [7.0, { hy: 0, hx: .06, bx: .30, by: 0 }]], { fps: 14, as: 'stand' }),
  // A cough that comes from far down, into the fist, twice; then a look round whether anybody heard.
  idle4: loop(5.4, {}, [[.6, { r: [.045, 1.470, .315], ro: 'clutch', rf: 'fist', hx: .22, lid: .35 }], ...beats(.95, 3, .36, { bx: .39, jaw: .10, lid: .85, y: -.045 }, { bx: .33, jaw: .03, lid: .5, y: -.030 }), [2.5, { jaw: 0, lid: .10, bx: .30, y: -.025 }], [3.0, { hx: .02, hy: .40, r: [.12, 1.32, .32], rf: 'loose' }], [3.7, { hy: -.30 }], [3.9, { r: 0, rf: 'relax' }], [4.9, { hy: 0, hx: .06, lid: 0 }]], { fps: 18, touch: 'r' }),
  // Hands like planks: breathes into them, rubs, tucks them back.
  idle5: loop(5.8, {}, [[.7, { H: [.034, 1.385, .345], HO: 'blow', HF: 'cup', hx: .16, bx: .33, lsh: .02, rsh: .02 }], [1.1, { jaw: .08, lid: .5 }], [1.6, { jaw: 0 }], ...beats(1.9, 5, .26, { l: [.028, 1.345, .350], r: [.048, 1.305, .345] }, { l: [.048, 1.305, .345], r: [.028, 1.345, .350] }), [3.5, { H: [.034, 1.385, .345], jaw: .07, lid: .5 }], [4.0, { jaw: 0, hx: .02, hy: .30, lid: 0 }], [4.7, { H: 0, HF: 'relax', lsh: .006, rsh: 0, bx: .30 }], [5.4, { hy: 0, hx: .06 }]], { fps: 18, touch: true }),
  // Somebody behind him? The whole back has to come along to see.
  glanceBack: once(3.2, [[.30, { ey: .42 }], [.85, { hy: 1.02, by: .36, ty: .10, bz: -.03, z: -.015, bl: .002, br: -.003 }], [1.30, { ey: .10 }], [1.75, { hy: 1.12, low: .7 }], [2.55, { hy: -.06, by: 0, ty: 0, bz: -.02, z: -.030, ey: 0 }]], { fps: 18 }),
  // The wall takes the weight for a while. Chin on the chest, nearly asleep, and awake again.
  wallLean: loop(9.0, { y: -.040, z: -.285, tx: -.16, bx: .20, hx: .10, L: [.16, .07, .28], R: [.13, -.02, .20], l: [.06, 1.10, -.030], lo: 'heart', lf: 'loose' }, [[1.0, { hy: .50, ey: .1 }], [2.2, { hy: .42, ey: 0 }], [3.0, { hy: .06, hx: .26, lid: .45 }], [4.4, { hx: .40, lid: .85 }], [5.3, { hx: .42 }], [5.55, { hx: .04, lid: -.10, bl: .004, br: .003 }, .24], [6.2, { hy: -.52, lid: 0, bl: -.0015, br: -.0025 }], [7.6, { hy: -.44 }], [8.6, { hy: 0, hx: .10 }]], { fps: 14, wall: .52, touch: true }),
  // One palm on the wall and the bad leg eased.
  wallHand: loop(7.0, { x: .040, tz: -.030, bz: -.07, bx: .28, l: [.470, 1.330, .070], lo: [[.05, .94, .30], [1, 0, .05], [.35, -1, -.5]], lf: 'flat', R: [.10, -.04, .20, 0, .12] }, [[1.1, { hx: .30, lid: .3 }], [2.2, { bx: .33, y: -.040 }], [3.2, { hx: 0, hy: -.40, lid: 0, bx: .26, y: -.025 }], [4.6, { hy: -.46, ey: -.1 }], [5.6, { hy: .10, ey: 0, hx: .12, jaw: .03 }], [6.4, { hy: 0, hx: .06, jaw: 0, bx: .28 }]], { fps: 14, wall: .52, side: 'l', touch: 'l' }),
  // Close to the glass with a hand against the glare. What do they want for that?
  window: loop(6.4, { bx: .33, hx: .10, z: -.045, r: [.150, 1.565, .270], ro: [[-.92, .28, .18], [-.10, -.75, -.55], [.8, -.6, .1]], rf: 'flat', low: .6 }, [[1.0, { hy: .22, hx: .20 }], [2.2, { hy: .10, hx: .30, jaw: .03 }], [3.0, { hy: -.22, hx: .12, jaw: 0, x: -.02 }], [4.4, { hy: -.16, bz: -.05 }], [5.6, { hy: 0, hx: .10, x: 0, bz: -.02 }]], { fps: 14, wall: .52, touch: 'r' }),
  // With the cart, a second and a third way: eyes on the wheel that squeaks; one hand off, rubbing the small of his back.
  walk2: go({ ...CG, dur: 1.32, stride: 1.08, roll: .050, shift: .046 }, 2, { ...C_CART, bx: .40, hx: .34 }, [[.7, { hy: .14 }], [1.5, { hx: .10, hy: -.26 }], [2.1, { hx: .34, hy: 0 }]], { cart: 1, hook: pushing, as: 'walk' }),
  walk3: go({ ...CG, dur: 1.20, chest: .06 }, 2, { ...C_CART, bx: .33, l: [.13, 1.05, -.22], lo: 'back', lf: 'fist', by: -.06 }, [[.8, { hx: -.02, hy: .24, sn: .3 }], [1.6, { hx: .14, hy: 0, sn: 0 }]], { cart: 1, hook: (v) => gripCart(v, HOME, 'r'), as: 'walk', touch: 'l' }),
  hurry2: go({ ...CG, dur: .84, stride: 1.30, reach: .33, off: .57, strike: .24, push: .86, shift: .026, nod: .028, roll: .034 }, 2, { ...C_CART, bx: .50, hx: -.06, jaw: .05, bi: -.1 }, [[.5, { hy: .34, ey: .2 }], [.95, { hy: 0, ey: 0 }]], { cart: 1, hook: pushing, as: 'hurry' }),
  // Without it he walks as if something were missing in front of him.
  stroll: go({ ...CG, dur: 1.20, stride: 1.10 }, 2, { bx: .33, hx: .10, lt: .24, rt: .26, le: .50, re: .55, HF: 'loose' }, [[.8, { hy: .30 }], [1.4, { hy: .22 }], [2.0, { hy: 0 }]]),
  stroll2: go({ ...CG, dur: 1.28, stride: 1.06, roll: .050 }, 2, { bx: .36, hx: .24, l: [.13, 1.05, -.22], lo: 'back', lf: 'fist', re: .60 }, [[.9, { hx: 0, hy: -.30 }], [1.7, { hx: .24, hy: 0 }]], { as: 'stroll', touch: 'l' }),
  // One shoulder back for whoever passes on his right, the pockets held shut.
  walkSqueezeL: go({ ...CG, dur: 1.24, stride: 1.02, reach: .275, arm: .05, chest: .02 }, 2, { bx: .27, by: -.40, hy: -.06, hx: .06, l: [.09, 1.12, .27], lo: 'heart', lf: 'loose', re: .70, rt: .10, ra: -.05, lsh: .012, rsh: .012 }, [[1.0, { hy: -.24, ey: -.1 }], [2.0, { hy: -.06, ey: 0 }]], { touch: true }),
  // Shoulders rolling, arms away from the body, chin first: this pavement is his.
  approach2: go({ ...CG, dur: 1.22, stride: 1.14, reach: .305, roll: .058, shift: .048, push: .66 }, 2, { bx: .28, hx: -.12, bi: -.24, low: .7, lt: .34, rt: .36, le: .62, re: .66, HF: 'claw' }, [[.7, { hz: .08 }], [1.5, { hz: -.05, sn: .4 }], [2.1, { hz: 0, sn: 0 }]], { as: 'approach' }),
  // Limping a little more than he has to, a hand on his back, the other one already asking.
  approach3: go({ ...CG, dur: 1.26, stride: 1.02, reach: .28, dip: .026, half: .455 }, 2, { bx: .42, hx: -.16, bi: .16, l: [.13, 1.03, -.23], lo: 'back', lf: 'fist', r: [.13, 1.14, .42], ro: 'beg', rf: 'cup' }, [[.8, { r: [.10, 1.20, .47], bl: .004, br: .004 }], [1.7, { r: [.13, 1.14, .42] }]], { hand: ['r', 1.20, .56], as: 'approach', touch: 'l' }),
  leave2: go({ ...CG, dur: 1.28, stride: 1.06, reach: .285, push: .55 }, 3, { ...C_CART, bx: .40, hx: .18, sn: .3, low: .5 }, [[.8, { hz: .10, jaw: .05 }], [1.1, { jaw: 0 }], [1.4, { jaw: .06 }], [1.7, { jaw: 0, hz: -.10 }], [2.5, { hx: .34, hz: 0 }], [3.4, { hx: .18 }]], { cart: 1, hook: pushing, as: 'leave' }),
  // Beside you with both hands on the bar, talking it over with you and with himself.
  follow2: go({ ...CG, dur: 1.16, stride: 1.16, reach: .31 }, 3, { ...C_CART, bx: .34, hy: .72, hx: -.02, by: .10 }, [[.5, { jaw: .06, bl: .004 }], [.75, { jaw: .01 }], [1.0, { jaw: .06 }], [1.25, { jaw: 0, bl: -.001 }], [1.7, { hy: 0, hx: .16 }], [2.2, { hy: .04 }], [2.7, { hy: .80, hx: -.06 }], [3.0, { jaw: .07, sn: .4 }], [3.3, { jaw: 0, sn: 0 }]], { cart: 1, hook: pushing, as: 'follow' }),
  // Bent low, the coat held shut in one fist, the other arm rowing.
  flee3: go({ dur: .72, stride: 1.86, reach: .325, off: .43, flat: .08, rise: .20, strike: .10, push: 1.0, lift: .11, track: .100, toeOut: .20, yaw: .12, chest: .10, roll: .055, shift: .040, nod: .032, arm: .60, swing: .24, sink: .085, bob: .024, peak: .43, float: 0 }, 2, { y: 0, bx: .52, hx: -.02, l: [.06, 1.16, .27], lo: 'heart', lf: 'fist', rt: .32, re: 1.15, jaw: .12, bi: .2, bl: .005, br: .005 }, [[.5, { hy: .55, by: .06 }], [.85, { hy: .1, by: 0 }], [1.2, { hy: 0 }]], { as: 'flee', touch: 'l' }),
  // Thumb over the fingertips: you know what I mean.
  beg4: loop(4.2, { bx: .36, hx: -.05, z: -.010, r: [.09, 1.25, .52], ro: 'begHigh', rf: 'pinch', low: .5, lt: .26, le: .55 }, [...beats(.30, 4, .34, { rf: [.45, .95, .45, .70, .70, .60, .75, .45, .55, .35, .50, .02] }, { rf: 'pinch' }), [1.95, { r: [.07, 1.28, .55], rf: 'cup', ro: 'beg', hz: .10, bl: .005 }], [2.7, { r: [.06, 1.25, .56], hx: -.02 }], [3.3, { bl: -.0015, hz: -.04 }], [3.8, { r: [.09, 1.25, .52], ro: 'begHigh', rf: 'pinch', hz: 0, hx: -.05 }]], { hand: ['r', 1.31, .65], as: 'beg' }),
  // Both hands side by side, two big empty bowls.
  beg5: loop(4.4, { bx: .40, hx: -.14, z: .005, H: [.070, 1.20, .52], HO: 'beg', HF: 'cup', bi: .20, bl: .003, br: .003 }, [[.8, { H: [.070, 1.24, .54], hz: .08 }], [1.6, { HF: 'open' }], [2.1, { hx: .22, ex: .1 }], [2.8, { hx: -.14, ex: 0, HF: 'cup', H: [.070, 1.20, .52] }], [3.4, { H: [.075, 1.235, .535], hz: -.08 }], [4.0, { hz: 0, H: [.070, 1.20, .52] }]], { hand: ['r', 1.27, .66], as: 'beg2' }),
  // Explains the world to you with both hands: this much, over there, and who pays? You?
  argue: loop(5.6, { bx: .33, hx: -.06, H: [.24, 1.16, .34], HO: 'open', HF: 'open', low: .5 }, [[.35, { jaw: .08, r: [.12, 1.26, .46], ro: 'jab' }], [.60, { jaw: .02 }], [.85, { jaw: .09, r: [.12, 1.18, .48] }], [1.10, { jaw: .02 }], [1.5, { l: [.44, 1.24, .26], lo: 'push', hy: .34, by: .12, jaw: .07 }], [1.8, { jaw: .02 }], [2.3, { l: [.22, 1.14, .34], lo: 'open', hy: 0, by: 0, H: [.30, 1.10, .36], HO: 'shrug', lsh: .03, rsh: .03, bl: .006, br: .006 }], [2.7, { jaw: .10 }], [3.0, { jaw: 0, lsh: .006, rsh: 0 }], [3.6, { r: [.10, 1.30, .50], ro: 'jab', rf: 'point', bi: -.35, bl: -.002, br: -.003, jaw: .07 }], [3.85, { r: [.10, 1.24, .52], jaw: .02 }], [4.1, { r: [.10, 1.30, .50], jaw: .08 }], [4.4, { jaw: 0 }], [5.1, { H: [.24, 1.16, .34], HO: 'open', HF: 'open', bi: -.10 }]], { hand: ['r', 1.27, .72], over: .03 }),
  // The hand goes up, the head goes down between the shoulders, and he has turned his face before you have finished.
  reject2: once(2.4, [[.30, { bi: -.35, sn: .5, lid: .25 }], [.65, { l: [.26, 1.34, .38], lo: 'stop', lf: 'open', hy: -.20 }], [1.05, { l: [.32, 1.38, .36], hy: -.62, hx: .16, by: -.20, lsh: .02 }], [1.55, { hy: -.66, jaw: .06 }], [1.75, { jaw: 0 }], [2.0, { l: 0, lf: 'relax', by: -.08 }]], { as: 'reject' }),
  // Turns away from you, turns back: no, one more thing. Both fists shake beside his ears.
  rage2: once(3.4, [[.40, { hy: -.70, by: -.26, hx: .14, sn: .6, bi: -.45 }], [.80, { jaw: .06 }], [1.15, { hy: 0, by: .04, hx: -.20, lid: -.15, H: [.28, 1.42, .30], HO: 'lift', HF: 'fist', jaw: .26, bx: .24 }, .30], ...beats(1.35, 4, .24, { H: [.29, 1.36, .32], bx: .30 }, { H: [.27, 1.44, .29], bx: .25 }), [2.35, { jaw: .05 }], [2.65, { H: [.36, 1.06, .20], HO: 'open', HF: 'open', hx: 0 }], [3.05, { H: 0, HF: 'relax', sn: .2 }]], { breath: 2, as: 'rage' }),
  // Looks at his empty hands, front, back, and lets them drop against the coat.
  giveUp2: once(3.2, [[.45, { H: [.14, 1.10, .36], HO: 'beg', HF: 'open', hx: .46 }], [1.05, { HO: 'down' }], [1.55, { hx: .20, lsh: .026, rsh: .026, bi: .12 }], [1.90, { H: 0, HF: 'relax', lsh: -.010, rsh: -.010, hx: .34, bx: .38, y: -.040 }, .28], [2.45, { hy: .22 }], [2.85, { hy: 0, hx: .22 }]], { as: 'giveUp' }),
  // Two fingers to the brow, a grin that lasts a second.
  thanks2: once(2.4, [[.50, { r: [.175, 1.575, .240], ro: [[-.75, .60, -.10], [-.35, -.55, .75], [.8, -.6, .1]], rf: 'flat', hx: .02 }], [.80, { sm: .7, low: .7, bl: .004, br: .004 }], [1.15, { r: [.26, 1.50, .38], hx: .16 }, .24], [1.55, { hx: 0 }], [1.85, { r: 0, rf: 'relax', sm: .1 }]], { as: 'thanks', touch: 'r' }),
  // Something overhead: both arms up, one knee gives.
  flinch3: once(1.7, [[.12, { H: [.10, 1.56, .22], HO: 'head', HF: 'cup', hx: .55, bx: .52, y: -.115, lid: 1, lsh: .04, rsh: .04 }, .12], [.55, { lid: .3 }], [.85, { hx: -.16, hy: .30, lid: -.12, H: [.18, 1.44, .28] }], [1.30, { H: 0, HF: 'relax', bx: .32, y: -.03, lsh: .006, rsh: .002, hy: 0 }]], { blinks: [], as: 'flinch', touch: true }),
  // Wheels, far too close: hips back first, two stumbling steps, then a curse after it.
  jumpBack: once(1.8, [[.10, { z: -.13, y: -.09, bx: .44, hx: -.12, lid: -.3, jaw: .14, H: [.30, 1.34, .28], HO: 'stop', HF: 'wide', bl: .008, br: .008 }, .10], [.24, { R: [.15, -.34, .30] }, .17], [.34, { L: [.17, -.22, .30], z: -.24, y: -.075 }, .20], [.62, { hy: .45, bx: .30, jaw: .04 }], [.90, { R: [.12, -.05, .18], z: -.12 }, .22], [1.10, { L: [.13, .02, .30], z: -.035, y: -.030, r: [.24, 1.46, .34], ro: 'jab', rf: 'fist', l: 0, lf: 'relax', bi: -.45, jaw: .12 }, .22], [1.45, { r: 0, rf: 'relax', jaw: 0, hy: .10 }]], { blinks: [], over: 0, fps: 24 }),
  // The palm at a bumper or a chest: that far, and no further.
  handStop: once(2.4, [[.28, { r: [.14, 1.36, .54], ro: 'stop', rf: 'open', bx: .26, hx: -.08, bi: -.35, L: [.14, .16, .28] }, .26], [.60, { r: [.14, 1.35, .57], jaw: .06 }], [.85, { jaw: 0 }], [1.30, { r: [.13, 1.34, .55], hz: .08 }], [1.75, { L: [.13, .02, .30], r: [.22, 1.20, .40], ro: 'jab', rf: 'loose' }], [2.05, { r: 0, rf: 'relax' }]], { hand: ['r', 1.45, .59], fps: 22 }),
  // Knees first, then the seat, then over: a slower fall, half turned.
  fall3: once(3.0, [[.16, { bx: .52, hx: .35, jaw: .12, lid: .4, l: [.07, 1.10, .24], lo: 'heart', lf: 'claw' }], [.60, { y: -.24, z: -.10, r: [.34, 1.00, .24], ro: 'open', rf: 'wide', hx: .20 }], [1.15, { y: -.58, z: -.30, tx: -.32, bx: .46, bz: .10, r: [.42, .30, -.34], ro: 'floor' }, .50], [1.55, { y: -.74, z: -.34, tx: -.90, hx: -.50, bx: .24, bz: 0 }, .40], [1.90, { ...C_DEAD3, L: CARTMAN.base.L, R: CARTMAN.base.R }, .34], [2.10, { L: C_DEAD3.L }, .45], [2.35, { R: C_DEAD3.R }, .45]], { to: C_DEAD3, ends: 'dead3', blinks: [], over: 0, as: 'fall', touch: true }),
  dead3: loop(1, C_DEAD3, [], { still: true, breath: 0, sway: 0, blinks: [], as: 'dead', touch: true }),
  sideL: shift(.95, { slide: .30 }, { bx: .32, hx: -.02, hy: .10, lt: .28, rt: .28, le: .60, re: .60 }, [[.25, { x: .020, tz: .02 }], [.70, { x: -.015, tz: -.01 }]]),
  squeezeL: shift(1.05, { slide: .24, lift: .028 }, { ...C_TIGHT, hy: .45 }, [[.30, { x: .014, hx: .18 }], [.80, { x: -.010, hx: .04 }]], { touch: true }),
  backStep: go({ ...CG, dur: 1.16, stride: .80, reach: .215, off: .63, strike: .05, push: .34, lift: .034, arm: .08, swing: .04 }, 2, { bx: .28, hx: .02, lt: .26, rt: .28, le: .60, re: .60, HF: 'open' }, [[.7, { hy: .70, by: .14 }], [1.2, { hy: .62 }], [1.6, { hy: 0, by: 0 }]], { back: true }),
  turnL: shift(1.05, { turn: .75 }, { hy: .26, by: .10, ey: .15, bx: .30 }, [[.30, { x: .018 }], [.78, { x: -.012 }]]),
});
const CARTMAN_BOTH = {
  spot2: ['spot', { as: 'spot' }], flinch4: ['flinch3', { as: 'flinch' }], giveUp3: ['giveUp', { as: 'giveUp' }],
  standR: ['stand', { as: 'stand' }], idle2R: ['idle2', { as: 'idle2' }], strollR: ['stroll', { as: 'stroll' }], approachR: ['approach', { as: 'approach' }], followR: 'follow', followR2: ['follow2', { as: 'followR' }], begR: ['beg', { as: 'beg' }], beg3R: ['beg3', { as: 'beg3' }], beg4R: ['beg4', { as: 'beg' }], blockR: ['block', { as: 'block' }],
  rejectR: ['reject', { as: 'reject' }], reject2R: ['reject2', { as: 'reject' }], rageR: ['rage', { as: 'rage' }], leaveR: ['leave', { as: 'leave' }], walkSqueezeR: 'walkSqueezeL', flinch2: ['flinch', { as: 'flinch' }], cower2: ['cower', { as: 'cower' }], flee2: ['flee', { as: 'flee' }], fall2: ['fall', { as: 'fall', ends: 'dead2' }], dead2: ['dead', { as: 'dead' }],
  sideR: 'sideL', squeezeR: 'squeezeL', turnR: 'turnL', glanceBackR: 'glanceBack', wallHandR: 'wallHand', jumpBackR: 'jumpBack', kickWheelR: ['kickWheel', { as: 'kickWheel' }], lungeR: ['lunge', { as: 'lunge' }],
};

// ═════════════════════════ CUPPER ═════════════════════════
// Small, old, folded over a paper cup under a blanket. 1.40 m as they stand, eyes at 1.29; sitting .85 m, eyes at .72; radius .27. Hands and head never quite still.
const CUPPER = {
  rootY: .77, spineY: .865, chestY: 1.015, neckY: 1.225, neckR: .049, headY: 1.262, headZ: .045, headS: .96, poke: .30, hipX: .078, hipY: .755, kneeY: .405, ankleY: .078, heel: -.0585, ball: .090, foot: .86,
  shoulder: [.155, 1.170, -.012], elbow: [.205, .930, -.016], wrist: [.226, .715, .016], handScale: .84, hand: { fat: .92, bone: .85, width: .97 }, long: 1, hem: .60, legR: .080, calfR: .074, trem: 1, breath: 3.1, slow: 1.28, over: .02, capeY: .95,
  skull: skull({ w: .98, jaw: .95, chin: .002, mouth: -.002 }), lipW: .0215,
};
CUPPER.coat = coatForm([
  [.60, .186, .150, -.156, 2.2], [.68, .180, .150, -.152, 2.2], [.755, .172, .146, -.148, 2.25], [.84, .160, .140, -.139, 2.3], [.92, .156, .134, -.137, 2.3], [1.01, .160, .128, -.147, 2.4], [1.09, .164, .115, -.151, 2.4], [1.15, .160, .096, -.143, 2.4], [1.19, .138, .076, -.124, 2.3], [1.215, .104, .064, -.106, 2.2], [1.24, .072, .056, -.088, 2.1],
], { hem: CUPPER.hem, hinge: CUPPER.hipY, fold: .008, lean: 2, swing: .010, crumple: .003 });
loosen(CUPPER, [['bagL', 'root', [.168, .760, .045], 'bag'], ['scarf', 'chest', [.030, 1.140, .118], 'scarf'], ['capeL', 'chest', [.190, 1.020, 0], 'cape'], ['capeR', 'chest', [-.190, 1.020, 0], 'cape'], ['capeB', 'chest', [0, 1.020, -.160], 'capeB']]);
CUPPER.props = [{ name: 'cup', parent: 'rHand', pos: [0, 1.00, .03], home: 'chest', at: [-.03, 1.00, .045], grip: [-.050, -.080, .006], turn: THUMB_UP }];
CUPPER.base = { y: -.035, z: -.040, tx: .10, bx: .52, hx: .12, bi: .22, bl: .001, br: .001, low: .35, lid: .12, lsh: .010, rsh: .010, la: .14, lt: .12, le: .55, ra: .14, rt: .12, re: .55, cup: 'r', r: [.060, .930, .360], ro: 'cup', rf: 'hold', l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', L: [.075, .010, .18], R: [.080, -.030, .12] };
rig(CUPPER);

const PG = { dur: 1.04, stride: .50, reach: .135, off: .66, flat: .14, rise: .46, strike: .06, push: .28, lift: .020, track: .075, toeOut: .16, yaw: .05, chest: .03, roll: .052, shift: .028, nod: .012, arm: .08, swing: .04, knee: .980, float: .06, half: .49 };
const P_DEAD = { y: -.60, z: -.26, tx: -1.46, bx: .10, hx: -1.72, hy: .10, hz: -.35, pk: -1, lid: .96, bi: .1, l: [.30, .045, -.36], r: [.34, .045, -.42], HO: 'lie', HF: 'relax', cup: [-.52, .037, -.12, HALF - .12, .5, 0], L: [.12, .42, .4, 0, -1.2], R: [.10, .34, .3, 0, -1.1] };
const SIT = { y: -.64, z: -.24, tx: -.18, bx: .44, sit: 1, hx: .10, r: [.10, .445, .075], ro: 'cup', l: [.030, .455, -.055], L: [.10, .10, .25], R: [.13, .40, .40, 0, -.75], ln: .16, rn: .14 };
const seated = { starts: 'sit', ends: 'sit', wall: .42 };
/** The cup jumps in the hand: n shakes from time t. */
const rattle = (t, n, [x, y, z], d = .17) => beats(t, n, d, { r: [x + .006, y + .022, z + .006] }, { r: [x - .006, y - .014, z - .004] });

const CUPPER_CLIPS = {
  // Watches shoes go by, looks up from far below at a face, and down again.
  stand: loop(7.2, {}, [[1.2, { ex: -.25 }], [1.7, { hx: -.24, ex: -.06, bl: .004, br: .004 }], [2.4, { hy: .26 }], [3.4, { hy: .30 }], [3.9, { hx: .14, hy: .10, ex: .1, bl: .001, br: .001 }], [5.0, { hy: -.20, x: -.012 }], [6.0, { hy: -.16, ey: .2 }], [7.0, { hy: 0, x: 0, ex: 0, ey: 0 }]], { fps: 14, touch: 'l' }),
  // Looks into the cup, tilts it, counts with the eyes, sighs.
  idle2: loop(5.6, {}, [[.9, { r: [.045, 1.020, .330], hx: .50 }], [1.4, { ro: [[-.45, .20, .90], [-.80, .15, -.45], [.55, -1, -.1]], hz: .10 }], [2.0, { r: [.050, 1.030, .325] }], [2.3, { ey: .2 }], [2.7, { ey: -.1 }], [3.3, { bx: .47, lsh: .022, rsh: .022, jaw: .03 }], [4.0, { bx: .56, lsh: .006, rsh: .006, jaw: 0 }], [4.7, { r: [.060, .930, .360], ro: 'cup', hx: .12, hz: 0, ey: 0, bx: .52, lsh: .010, rsh: .010 }]], { fps: 14, touch: 'l' }),
  // Cold comes up through the ground: pulls the blanket shut, shivers, treads from foot to foot.
  idle3: loop(5.0, {}, [[.6, { l: [.005, 1.050, .250], bx: .58, lsh: .035, rsh: .032, hx: .22, lid: .5 }], [1.1, { x: .020 }], [1.3, { R: [.080, -.028, .12, .030, .20] }, .30], [1.7, { R: [.080, -.030, .12], x: -.022 }, .28], [2.0, { L: [.075, .012, .18, .030, .20] }, .30], [2.4, { L: [.075, .010, .18], x: .018 }, .28], [3.0, { x: 0 }], [3.9, { l: [.030, 1.000, .255], bx: .52, lsh: .010, rsh: .010, lid: .12 }], [4.5, { hx: .12 }]], { fps: 16, trem: 2.2, touch: 'l' }),
  walk: go(PG, 4, { hx: .20 }, [[1.2, { hx: -.10, hy: .20 }], [2.0, { hy: .16 }], [2.6, { hx: .20, hy: 0 }]], { fps: 15, touch: 'l' }),
  hurry: go({ ...PG, dur: .70, stride: .60, reach: .165, off: .60, lift: .028, push: .40, nod: .018 }, 4, { bx: .60, hx: .02, tx: .14 }, [[1.0, { hy: .18 }], [1.7, { hy: 0 }]], { trem: .6, touch: 'l' }),
  // It takes a moment. Then the whole face lifts, and the cup with it.
  spot: once(2.6, [[.45, { ex: -.34, lid: -.10 }], [1.05, { hx: -.34, ex: -.06, bl: .007, br: .007, bi: .34 }], [1.55, { r: [.050, 1.000, .390], jaw: .03, bx: .46 }], [2.0, { hz: .10, sm: .25 }]], { touch: 'l' }),
  approach: go({ ...PG, dur: .86, stride: .56, reach: .150, off: .63, lift: .024, push: .34 }, 4, { hx: -.26, bx: .50, r: [.040, 1.060, .440], ro: 'cupHigh', bi: .32, bl: .005, br: .005 }, [[.9, { hz: .08 }], [2.0, { hz: -.06 }], [2.4, { r: [.040, 1.090, .455] }], [3.0, { r: [.040, 1.060, .440], hz: 0 }]], { hand: ['r', 1.10, .52], touch: 'l' }),
  // Cup in both your views, held as if it weighed something.
  beg: loop(4.6, { hx: -.28, r: [.040, 1.100, .460], ro: 'cupHigh', bi: .32, bl: .005, br: .005 }, [[1.0, { r: [.035, 1.130, .470], hz: .10 }], [1.6, { r: [.040, 1.100, .460] }], ...rattle(2.3, 2, [.040, 1.100, .460], .26), [3.0, { r: [.040, 1.100, .460] }], [3.4, { hx: .02, ex: .1, hz: 0 }], [4.3, { hx: -.28, ex: 0 }]], { hand: ['r', 1.13, .54], touch: 'l' }),
  beg2: loop(4.2, { hx: -.32, bx: .45, r: [.030, 1.190, .465], ro: 'cupHigh', bi: .40, bl: .007, br: .007, l: [.120, .960, .300], lo: 'heart', lf: 'loose' }, [...rattle(.35, 5, [.030, 1.190, .465]), [1.4, { r: [.030, 1.190, .465] }], [1.9, { jaw: .05, hz: .14, l: [.050, 1.020, .270] }], [2.3, { l: [.052, 1.020, .285] }], ...rattle(2.6, 4, [.030, 1.205, .470]), [3.5, { r: [.030, 1.190, .465], jaw: 0, hz: 0 }]], { hand: ['r', 1.22, .55], fps: 24, touch: 'l' }),
  // On the toes now, the cup trembling just under your chin, the free hand feeling for your sleeve.
  beg3: loop(4.4, { hx: -.42, bx: .36, y: .015, z: -.015, r: [.015, 1.330, .420], ro: 'cupHigh', l: [-.010, 1.060, .420], lo: 'jab', lf: 'claw', bi: .50, bl: .009, br: .009, low: .5, L: [.075, .030, .18, 0, .26], R: [.080, .005, .12, 0, .22] }, [[.6, { lf: 'pinch', l: [-.015, 1.045, .435] }], [1.1, { l: [-.010, 1.015, .400] }], [1.5, { l: [-.015, 1.045, .435] }], [1.9, { l: [-.010, 1.015, .400], jaw: .05 }], [2.4, { lf: 'claw', l: [-.010, 1.070, .430], jaw: 0 }], ...rattle(2.8, 4, [.015, 1.330, .420]), [3.7, { r: [.015, 1.330, .420] }], [4.0, { l: [-.010, 1.060, .420] }]], { hand: ['r', 1.37, .50], trem: 1.8, fps: 24 }),
  // Small steps, always just in front of your feet, the cup in between.
  block: loop(4.0, { hx: -.22, r: [.030, 1.050, .420], ro: 'cupHigh', bi: .3 }, [[.35, { L: [.150, .012, .18] }, .30], [.75, { R: [.010, -.028, .12], x: .070 }, .32], [1.0, { hy: .10 }], [1.55, { R: [.155, -.028, .12] }, .32], [1.95, { L: [.005, .012, .18], x: -.072 }, .32], [2.3, { hy: -.10 }], [2.9, { L: [.075, .010, .18] }, .30], [3.3, { R: [.080, -.030, .12], x: 0 }, .30], [3.7, { hy: 0 }]], { hand: ['r', 1.08, .50], touch: 'l' }),
  // Trots along on your left hand, looking up sideways, cup across.
  follow: go({ ...PG, dur: .72, stride: .62, reach: .170, off: .60, lift: .028, push: .42 }, 5, { hy: .78, hx: -.28, by: .20, ey: .10, bx: .46, r: [-.085, 1.040, .345], ro: [[-.75, .15, .75], [-.70, 0, -.70], [.4, -1, .1]], bi: .34, bl: .005, br: .005 }, [...rattle(.5, 3, [-.085, 1.040, .345]), [1.2, { r: [-.085, 1.040, .345] }], [1.6, { hy: .12, hx: .10 }], [2.0, { hy: .14 }], [2.5, { hy: .78, hx: -.28 }], ...rattle(2.8, 2, [-.085, 1.040, .345])], { hand: ['r', 1.07, .42], fps: 22, touch: 'l' }),
  // Takes the no as she took all the others: cup in, eyes down, one nod.
  reject: once(3.0, [[.50, { bi: .45, lid: .30, r: [.055, .960, .320] }], [1.0, { hx: .34, bl: -.001, br: -.001, bx: .58 }], [1.5, { hx: .44 }], [1.85, { hx: .34 }], [2.4, { l: [.010, 1.030, .250] }]], { touch: 'l' }),
  // Small and furious: a stamp that hardly makes a sound, a crooked finger counted out in the air under your nose.
  rage: once(3.4, [[.40, { bi: -.50, bl: -.004, br: -.004, bx: .40, hx: -.30, lid: -.10, low: .8 }], [.75, { l: [.030, 1.250, .380], lo: 'lift', lf: 'point', jaw: .07 }], ...beats(.95, 5, .30, { l: [.030, 1.205, .430], hx: -.26 }, { l: [.032, 1.265, .385], hx: -.32 }), [1.30, { R: [.080, .035, .12], jaw: .14 }, .22], [1.75, { jaw: .04 }], [2.05, { jaw: .12, sn: .6 }], [2.55, { l: [.050, 1.120, .330], jaw: 0, sn: 0 }], [3.0, { hy: -.3, hx: .05, l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip' }]], { trem: 2.4, hand: ['l', 1.36, .45], touch: 'l' }),
  giveUp: once(3.4, [[.55, { hx: -.10, bi: .5, lsh: .035, rsh: .035, bx: .44 }], [1.45, { bx: .64, hx: .46, lsh: -.004, rsh: -.004, lid: .55, jaw: .03, r: [.080, .840, .330] }], [1.9, { hy: .14 }], [2.3, { hy: -.14, jaw: 0 }], [2.7, { hy: 0 }]], { touch: 'l' }),
  leave: go({ ...PG, dur: 1.16, stride: .44, reach: .118, lift: .016 }, 3, { bx: .62, hx: .40, lid: .3 }, [[1.2, { hy: -.12 }], [1.9, { hy: .08 }], [2.7, { hy: 0 }]], { fps: 15, touch: 'l' }),
  // Presses the cup to the heart and bends as low as the back allows, and holds it there.
  thanks: once(3.8, [[.45, { bl: .010, br: .010, jaw: .05, hx: -.32 }], [.95, { r: [.030, 1.020, .285], sm: .8, jaw: 0, low: .9 }], [1.75, { bx: .86, tx: .26, z: -.085, hx: .85, lid: .6 }], [2.35, { bx: .88 }], [3.1, { bx: .48, tx: .10, z: -.040, hx: -.24, lid: .1, sm: .9, hz: .12 }]], { trem: .7, touch: true }),
  flinch: once(1.7, [[.12, { bx: .74, hx: .42, hy: -.20, lid: 1, lsh: .040, rsh: .040, r: [.020, .960, .270], l: [.020, 1.120, .290], lo: 'stop', lf: 'claw', y: -.075 }], [.60, { lid: .1 }], [.80, { hx: -.12, hy: .10, bl: .006, br: .006 }], [1.20, { lsh: .012, rsh: .012, bx: .56, y: -.045, l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip' }]], { trem: 2.6, blinks: [], touch: 'l' }),
  cower: loop(2.4, { y: -.27, z: -.120, tx: .30, bx: .92, hx: .95, lid: .9, r: [.030, .640, .240], l: [.030, .930, .320], lo: 'head', lf: 'cup', lsh: .030, rsh: .030, bi: .5, L: [.09, .040, .24], R: [.09, -.060, .20] }, [[.9, { y: -.28, hx: 1.0 }], [1.4, { lid: .3, hx: .72, ex: -.25 }], [1.8, { lid: .9, hx: .95, ex: 0 }]], { trem: 2.6, breath: 1.6, blinks: [], touch: true }),
  // As fast as it goes: little quick steps, the blanket flying behind.
  flee: go({ ...PG, dur: .50, stride: .84, reach: .225, off: .54, flat: .08, rise: .30, strike: .12, push: .74, lift: .050, yaw: .09, chest: .05, nod: .026, knee: .972 }, 4, { bx: .60, tx: .16, hx: -.04, lsh: .03, rsh: .03, bl: .008, br: .008, bi: .5, lid: -.15, jaw: .06, r: [.060, .960, .300] }, [[.9, { hy: .60 }], [1.3, { hy: .5 }], [1.6, { hy: 0 }]], { trem: .5, touch: 'l' }),
  fall: once(2.8, [[.14, { hx: -.30, by: -.25, jaw: .10, lid: -.25, lsh: .03, rsh: .03, l: [.200, 1.100, .270], lo: 'open', lf: 'wide' }], [.34, { r: [.240, 1.020, .280], ro: 'open', rf: 'wide' }], [.36, { cup: [-.30, .96, .33, .6, .2, 0] }, .08], [.66, { cup: [-.46, .040, .10, 1.9, .4, 0] }, .30], [.90, { cup: P_DEAD.cup }, .24], [.95, { y: -.34, z: -.180, tx: .10, bx: .60, hx: .30, l: [.280, .520, .060], r: [.280, .520, .060], HO: 'floor' }, .60], [1.55, { y: -.58, z: -.260, tx: -.55, bx: .40, hx: -.20, sit: 1, l: [.330, .120, -.340], r: [.330, .120, -.340] }, .55], [1.95, { L: P_DEAD.L, R: P_DEAD.R }, .50], [2.10, { ...P_DEAD, sit: .3 }, .45], [2.45, { y: P_DEAD.y }]], { to: P_DEAD, ends: 'dead', blinks: [], over: 0, trem: 0 }),
  dead: loop(1, P_DEAD, [], { still: true, breath: 0, sway: 0, trem: 0, blinks: [] }),

  // Down on the pavement, back against the wall, one knee up, the cup on the other leg. The head follows people for a while and gives up.
  sit: loop(8.0, SIT, [[1.4, { ex: -.3 }], [1.9, { hx: -.45, hy: .20, ex: -.08, bl: .005, br: .005 }], [3.2, { hy: -.30 }], [4.2, { hy: -.36, bl: .001, br: .001 }], [5.0, { hx: .34, hy: -.10, lid: .5, ex: 0 }], [6.6, { lid: .55, hz: -.06 }], [7.5, { hx: .10, hy: 0, lid: .12, hz: 0 }]], { fps: 13, wall: .42, touch: 'l' }),
  sitShake: loop(3.6, { ...SIT, hx: -.50, r: [.080, .520, .130], ro: 'cupHigh', bl: .005, br: .005, bi: .35 }, [...rattle(.30, 5, [.080, .520, .130]), [1.3, { r: [.080, .520, .130] }], [1.8, { hy: .28 }], ...rattle(2.0, 4, [.080, .535, .135]), [2.9, { r: [.080, .520, .130] }], [3.3, { hy: 0 }]], { wall: .42, hand: ['r', .55, .21], fps: 24, touch: 'l' }),
  // Reaches up after somebody, a hand that shakes harder the longer it hangs there.
  sitReach: loop(4.6, { ...SIT, hx: -.62, bx: .60, z: -.225, tx: -.08, l: [.030, .770, .190], lo: 'begHigh', lf: 'cup', bi: .55, bl: .008, br: .008 }, [[.9, { l: [.020, .820, .205], lf: 'open', jaw: .04 }], [1.7, { hz: .12 }], [2.4, { l: [.030, .760, .185], lf: 'cup', jaw: 0 }], [3.0, { l: [.020, .815, .205], hz: -.05 }], [3.6, { lf: 'open' }], [4.3, { hz: 0, lf: 'cup' }]], { wall: .42, trem: 2.8, hand: ['l', .85, .28], touch: 'r' }),
  sitBow: once(3.8, [[.60, { hx: -.50, bl: .008, br: .008, sm: .6 }], [1.05, { r: [.040, .530, -.010], l: [.020, .490, -.040] }], [1.80, { bx: .92, tx: -.02, hx: .80, lid: .8, r: [.050, .420, .130] }], [2.40, { bx: .94 }], [3.10, { bx: .44, tx: -.18, hx: -.20, lid: .1, r: [.040, .520, .010], sm: .8 }]], { from: SIT, to: SIT, ...seated, touch: true }),
  // Sets the cup down, breathes into the hands, rubs them, pulls the blanket shut over everything.
  sitCold: loop(6.0, { ...SIT, bx: .54, hx: .30 }, [[.80, { r: [.225, .056, .080], bx: .95, tx: -.04, bz: .10, hx: .50 }], [.96, { cup: [-.167, .049, .147, 0, 0, 0] }, .10], [1.60, { H: [.030, .625, .050], HO: 'blow', HF: 'cup', bx: .54, tx: -.18, bz: 0, hx: .22, lsh: .025, rsh: .025 }], [1.95, { jaw: .06, lid: .6 }], [2.4, { jaw: 0 }], ...beats(2.65, 5, .22, { l: [.022, .600, .060], r: [.038, .570, .050] }, { l: [.038, .570, .050], r: [.022, .600, .060] }), [4.0, { l: [.030, .455, -.055], lo: 'clutch', lf: 'grip', r: [.030, .500, -.045], ro: 'clutch', rf: 'grip', lid: .2 }], [4.4, { lsh: .035, rsh: .035, bx: .60 }, .40], [5.05, { r: [.225, .056, .080], ro: 'cup', rf: 'loose', bx: .95, tx: -.04, bz: .10, hx: .50, lsh: .010, rsh: .010 }, .60], [5.20, { rf: 'hold' }, .12], [5.30, { cup: 'r' }, .10], [6.0, { r: SIT.r, bx: .54, tx: -.18, bz: 0, hx: .30 }]], { wall: .42, trem: 1.8, fps: 18, over: 0, touch: true }),
  // Pours the coins into the palm, pushes them round with a thumb, puts them back one by one.
  sitCount: loop(5.6, { ...SIT, hx: .52, hz: .08, l: [.060, .500, .080], lo: 'beg', lf: 'cup', r: [.030, .570, .100], ro: [[-.20, .05, 1], [-.90, -.40, -.20], [.6, -1, -.1]] }, [[.70, { ro: [[-.10, 0, 1], [-.35, -.93, 0], [.7, -.9, -.1]], r: [.020, .600, .110] }], [1.4, { r: [.022, .608, .110] }], [2.0, { ro: [[-.20, .05, 1], [-.90, -.40, -.20], [.6, -1, -.1]], r: [.085, .560, .090] }], [2.4, { lf: [.30, .60, .55, .28, .32, .30, .35, .32, .38, .36, .40, 0], ey: .10 }], [2.75, { lf: 'cup' }], [3.1, { lf: [.35, .75, .60, .28, .32, .30, .35, .32, .38, .36, .40, 0], ey: .16 }], [3.45, { lf: 'cup' }], [4.0, { hx: -.20, bl: .006, br: .006, ey: 0 }], [4.6, { hx: -.18 }], [5.2, { hx: .52, bl: .001, br: .001, r: [.030, .570, .100] }]], { wall: .42, fps: 16, trem: .8, over: 0, touch: true }),
  // One hand to the ground, down by stages, the last bit with a bump, then the leg out and a long breath.
  sitDown: once(4.6, [[.55, { hy: .45, hx: .40, by: .15 }], [1.15, { bx: .80, tx: .24, y: -.200, z: -.110, hy: .15, l: [.110, .545, .090], lo: 'knee', lf: 'cup', r: [.100, .820, .300] }], [1.95, { y: -.400, z: -.175, tx: .22, bx: .84, sit: .3, l: [.300, .300, -.180], lo: 'floor', lf: 'flat', hy: 0, bz: -.10, r: [.110, .620, .220] }], [2.35, { y: -.655, z: -.235, tx: -.10, bx: .62, sit: 1, l: [.250, .042, -.180], jaw: .06, lid: .5, r: [.110, .500, .120] }, .34], [2.50, { y: -.640 }], [2.70, { L: SIT.L }], [3.15, { R: SIT.R }, .55], [3.45, { tx: -.18, z: -.240, bx: .40, hx: -.10, lid: .7, jaw: .04, bz: 0 }], [4.05, { l: SIT.l, lo: 'clutch', lf: 'grip', jaw: 0, bx: .44, r: SIT.r, ro: 'cup' }], [4.40, { hx: .10, lid: .12 }]], { to: { ...SIT }, ends: 'sit', wall: .42, over: 0, touch: true }),
  // The way up is longer: leg in, hand on the ground, rock, a first try that fails, a hand on the knee, up, and a wobble.
  getUp: once(6.0, [[.60, { hx: .40, l: [.250, .042, -.100], lo: 'floor', lf: 'flat', bz: -.18, bx: .66 }], [1.05, { R: [.095, .060, .22], rn: 0 }, .50], [1.35, { L: [.095, .075, .22], ln: 0 }, .30], [1.75, { bx: .84, tx: .08, z: -.215 }], [2.15, { y: -.550, z: -.190, tx: .20, bx: .95, jaw: .05, lid: .5 }], [2.60, { y: -.625, z: -.225, tx: 0, jaw: 0, hx: .30 }, .30], [3.05, { bx: .96, hx: .70 }], [3.60, { y: -.390, z: -.150, tx: .32, sit: .2, bz: 0, l: [.110, .475, .110], lo: 'knee', lf: 'cup', jaw: .06, r: [.100, .640, .260] }, .55], [4.40, { y: -.190, z: -.090, tx: .26, sit: 0, bx: .84, l: [.105, .570, .120] }], [4.95, { y: -.035, z: -.040, tx: .10, bx: .50, hx: .06, l: [.140, .900, .230], lo: 'jab', lf: 'open', x: .022, jaw: .02, r: [.060, .930, .360] }], [5.15, { L: [.075, .010, .18] }, .26], [5.35, { x: -.014 }], [5.50, { R: [.080, -.030, .12] }, .28], [5.75, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', x: 0, hx: .12, jaw: 0, lid: .12 }]], { from: SIT, starts: 'sit', wall: .42, trem: 1.5, over: 0, touch: true }),
  // Two fingers on your sleeve. Tug, wait, look up. Tug, tug.
  tugSleeve: once(3.2, [[.45, { l: [-.010, 1.050, .430], lo: 'jab', lf: 'claw', hx: -.10 }], [.70, { lf: 'pinch' }], [.95, { l: [.005, .985, .375], bx: .56 }, .20], [1.15, { l: [-.010, 1.035, .425], bx: .50 }], [1.45, { hx: -.40, bl: .008, br: .008, bi: .45, hz: .12 }], [1.95, { l: [.005, .980, .370] }, .18], [2.12, { l: [-.010, 1.030, .420] }], [2.28, { l: [.005, .980, .370] }, .15], [2.45, { l: [-.010, 1.035, .420] }], [2.75, { lf: 'loose', l: [.030, 1.010, .330] }]], { hand: ['l', 1.04, .49], over: 0, fps: 24, touch: 'l' }),
  // Holds on and shuffles along beside you, your sleeve in the left hand.
  cling: go({ ...PG, dur: .70, stride: .64, reach: .175, off: .60, lift: .028, push: .42 }, 4, { l: [.330, 1.030, .210], lo: [[.60, -.10, .80], [-.3, -.9, .1], [.8, -.7, -.3]], lf: 'pinch', hy: .70, hx: -.34, by: .18, bz: -.10, bi: .4, bl: .006, br: .006 }, [[.8, { l: [.300, .985, .185] }], [1.15, { l: [.330, 1.035, .215] }], [1.7, { hz: .12 }], [2.1, { l: [.300, .985, .185] }], [2.45, { hz: 0 }]], { hand: ['l', 1.02, .28] }),
  blowHands: loop(5.0, { bx: .56, hx: .20, H: [.028, 1.105, .300], HO: 'blow', HF: 'cup', cup: 'home', lsh: .028, rsh: .028, lid: .3 }, [[.6, { jaw: .06, lid: .65 }], [1.3, { jaw: 0 }], ...beats(1.55, 6, .21, { l: [.020, 1.085, .310], r: [.036, 1.050, .300] }, { l: [.036, 1.050, .300], r: [.020, 1.085, .310] }), [3.1, { H: [.028, 1.105, .300], jaw: .06, lid: .6 }], [3.9, { jaw: 0, hx: -.16, lid: .1 }], [4.5, { hx: .20, lid: .3 }]], { trem: 1.8, over: 0, touch: true }),
  // Coins into the palm, a look, a small nod to nobody, coins back into the cup.
  countCoins: once(4.6, [[.60, { l: [.055, 1.010, .310], lo: 'beg', lf: 'cup', hx: .48, r: [.020, 1.080, .340] }], [1.10, { ro: [[-.10, 0, 1], [-.35, -.93, 0], [.7, -.9, -.1]], r: [.012, 1.105, .345] }], [1.75, { ro: 'cup', r: [.110, 1.030, .330], hz: .12 }], [2.15, { lf: [.35, .75, .60, .28, .32, .30, .35, .32, .38, .36, .40, 0] }], [2.50, { lf: 'cup', hx: .52 }], [2.75, { hx: .44 }], [3.25, { l: [.020, 1.090, .340], lo: [[-.40, -.45, .80], [-.55, -.50, -.60], [.8, -.7, 0]], r: [.060, .990, .345] }], [3.60, { lf: 'open' }], [4.05, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', hz: 0 }]], { over: 0, touch: true }),
};

const P_TIGHT = { bx: .50, by: -.08, lsh: .022, rsh: .022, l: [.010, 1.030, .235], r: [.020, .950, .270], L: [.062, .010, .16], R: [.064, -.030, .12] };
/** Lying on the other side of the same fall: knees drawn up a little, the cup rolled to the left. */
const P_DEAD3 = { ...P_DEAD, hy: -.40, hz: .25, l: [.05, .335, -.40], lo: [[-1, -.10, -.10], [0, -1, 0], [.8, .1, .4]], lf: 'loose', r: [.36, .045, -.30], cup: [.44, .037, .02, HALF - .12, -.8, 0], L: [.13, .20, .30, 0, 0], R: [.10, .36, .3, 0, -1.1] };
/** Trots along at your side, looking up; d = 1: you are on their left, -1: on their right. The cup crosses over to where you are. */
const trot = (d, at, more) => go({ ...PG, dur: .72, stride: .62, reach: .170, off: .60, lift: .028, push: .42 }, 5, { hy: .78 * d, hx: -.28, by: .20 * d, ey: .10 * d, bx: .46, r: at, ro: d > 0 ? [[-.75, .15, .75], [-.70, 0, -.70], [.4, -1, .1]] : [[.35, .15, .92], [-.92, 0, .35], [.6, -1, 0]], bi: .34, bl: .005, br: .005 }, [...rattle(.4, 2, at), [1.0, { r: at }], [1.5, { hy: .10 * d, hx: .12 }], [2.0, { hy: .14 * d }], [2.4, { hy: .78 * d, hx: -.30 }], [2.6, { bl: .009, br: .009 }], ...rattle(2.75, 3, at), [3.4, { bl: .005, br: .005 }]], { fps: 22, touch: 'l', ...more });
/** Looks round, slowly, the whole little figure turning with it. */
const round = (d) => once(3.4, [[.35, { ey: .4 * d }], [1.0, { hy: .92 * d, by: .30 * d, ty: .12 * d, hx: -.04, x: .010 * d }], [1.5, { ey: .1 * d, bl: .004, br: .004 }], [2.0, { hy: 1.0 * d }], [2.85, { hy: 0, by: 0, ty: 0, hx: .12, ey: 0, x: 0, bl: .001, br: .001 }]], { fps: 16, touch: 'l' });
const edge = (d) => shift(.86, { slide: .20 * d, lift: .022 }, { hx: .06, hy: .22 * d }, [[.30, { x: .012 * d }], [.70, { x: -.010 * d }]], { fps: 18, touch: 'l' });
const past = (d) => shift(.94, { slide: .16 * d, lift: .018 }, { ...P_TIGHT, hy: .48 * d }, [[.30, { x: .010 * d, hx: .20 }], [.72, { x: -.008 * d, hx: .08 }]], { fps: 18, touch: 'l' });
const about = (d) => shift(1.0, { turn: .62 * d, lift: .022 }, { hy: .24 * d, by: .08 * d, ey: .14 * d }, [[.30, { x: .012 * d }], [.76, { x: -.010 * d }]], { fps: 18, touch: 'l' });
/** One shoulder and the cup drawn in; d = 1: the other passes on the right. */
const slim = (d) => go({ ...PG, dur: 1.04, stride: .46, reach: .125, chest: .01 }, 4, { hx: .14, by: -.34 * d, hy: -.10 * d, ...{ l: P_TIGHT.l, r: P_TIGHT.r }, lsh: .020, rsh: .020 }, [[1.2, { hy: -.34 * d, hx: -.12 }], [2.2, { hy: -.30 * d }], [3.0, { hy: -.10 * d, hx: .14 }]], { fps: 15, touch: 'l' });
Object.assign(CUPPER_CLIPS, {
  // Nothing in the cup, nothing in the street. Lips move a little, as if counting.
  stand2: loop(7.8, { x: -.012, hx: .20 }, [[1.0, { jaw: .02 }], [1.3, { jaw: 0 }], [1.6, { jaw: .025 }], [1.9, { jaw: 0 }], [2.8, { hy: -.30, hx: .02 }], [4.2, { hy: -.26, ex: -.1 }], [4.8, { x: .014 }], [5.4, { hy: .16, hx: .22, ex: 0 }], [6.4, { bx: .56, lid: .30 }], [7.2, { hy: 0, bx: .52, lid: .12, x: -.012, hx: .20 }]], { fps: 14, as: 'stand', touch: 'l' }),
  // Falls asleep on their feet, by inches. The cup wakes them.
  idle4: loop(8.4, {}, [[1.6, { lid: .55, hx: .24 }], [3.2, { lid: .85, hx: .40, bx: .58, r: [.064, .890, .350] }], [4.4, { hx: .46, r: [.070, .860, .345] }], [4.75, { hx: -.04, lid: -.10, bx: .48, r: [.056, .960, .365], bl: .006, br: .006 }, .22], [5.6, { hy: .28, bl: .002, br: .002 }], [6.6, { hy: -.16, lid: .1 }], [7.6, { hy: 0, hx: .12, bx: .52, lid: .12, r: [.060, .930, .360], bl: .001, br: .001 }]], { fps: 14, touch: 'l' }),
  // Coughs into the blanket: three dry ones, a hand flat on the chest, the breath has to be found again.
  idle5: loop(5.6, {}, [[.5, { l: [.015, 1.115, .245], hx: .30, lid: .4 }], ...beats(.75, 3, .34, { bx: .62, jaw: .07, lid: .8, lsh: .026, rsh: .026 }, { bx: .55, jaw: .02, lid: .5, lsh: .014, rsh: .014 }), [2.2, { jaw: .03, bx: .50, lid: .4, l: [.020, 1.040, .240], lo: 'heart', lf: 'flat' }], [3.1, { bx: .54, jaw: 0 }], [3.8, { bx: .49, hx: .02, lid: .15 }], [4.6, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', bx: .52, hx: .12, lid: .12, lsh: .010, rsh: .010 }]], { fps: 18, trem: 1.6, touch: 'l' }),
  // Fishes something shiny out of the gutter with the eyes only; the back would never allow more.
  idle6: loop(6.2, {}, [[.9, { hx: .50, hy: .34, by: .08 }], [1.7, { bx: .62, tx: .14, hx: .58 }], [2.6, { hy: .28 }], [3.3, { bx: .50, tx: .10, hx: .20, lsh: .024, rsh: .024 }], [3.8, { lsh: .010, rsh: .010, hy: .05 }], [5.2, { bx: .52, hx: .12, hy: 0, by: 0 }]], { fps: 14, touch: 'l' }),
  glanceBack: round(1), glanceBackR: round(-1),
  // The whole small weight against the wall, the cup resting on the arm that holds the blanket.
  wallLean: loop(8.6, { y: -.040, z: -.262, tx: -.10, bx: .34, hx: .16, r: [.050, .950, .080], l: [.030, .985, -.020], L: [.085, .050, .20], R: [.085, -.010, .14] }, [[1.3, { hx: -.12, hy: .30, bl: .003, br: .003 }], [2.8, { hy: .36 }], [3.6, { hy: 0, hx: .30, lid: .4, bl: .001, br: .001 }], [5.2, { hx: .38, lid: .7 }], [6.3, { hx: .02, hy: -.28, lid: .12 }], [7.8, { hy: 0, hx: .16 }]], { fps: 14, wall: .52, touch: 'l' }),
  // A hand on the wall, until the street stops turning.
  wallHand: loop(6.6, { x: .070, tz: -.020, bz: -.10, l: [.462, 1.120, .080], lo: [[.05, .92, .36], [1, 0, .05], [.35, -1, -.4]], lf: 'flat', hx: .30, lid: .35 }, [[1.2, { bx: .58, jaw: .03 }], [2.2, { bx: .52, jaw: 0 }], [3.1, { hx: -.06, hy: -.24, lid: .12 }], [4.6, { hy: -.20 }], [5.6, { hx: .30, hy: 0, lid: .35 }]], { fps: 14, wall: .52, side: 'l', touch: 'l', trem: 1.3 }),
  // Looks at the cakes. It costs nothing.
  window: loop(6.8, { bx: .46, hx: -.10, z: -.060, low: .5, l: [.120, 1.255, .270], lo: [[-.85, .45, .10], [-.10, -.70, -.60], [.7, -.8, .1]], lf: 'cup' }, [[1.2, { hy: .20 }], [2.4, { hy: .10, hx: .08, jaw: .03 }], [3.2, { jaw: 0, hy: -.20 }], [4.4, { hx: -.14, sm: .4 }], [5.6, { hy: 0, sm: 0, hx: -.10 }]], { fps: 14, wall: .52, touch: 'l' }),
  walk2: go({ ...PG, dur: 1.12, stride: .47, reach: .128, roll: .058 }, 4, { hx: .30 }, [[1.0, { hy: -.18, hx: .10 }], [2.0, { hy: -.14 }], [2.7, { hy: 0, hx: .30 }], [3.6, { bx: .55 }], [4.2, { bx: .52 }]], { fps: 15, as: 'walk', touch: 'l' }),
  // Walks and shakes the cup at nobody in particular.
  walk3: go({ ...PG, dur: 1.00, stride: .50 }, 4, { hx: -.04, r: [.050, 1.000, .400] }, [...rattle(.5, 3, [.050, 1.000, .400], .20), [1.4, { r: [.050, 1.000, .400], hy: .26 }], [2.2, { hy: .22 }], ...rattle(2.4, 2, [.050, 1.000, .400], .20), [3.2, { hy: -.10, r: [.050, 1.000, .400] }], [3.8, { hy: 0 }]], { fps: 18, as: 'walk', touch: 'l' }),
  hurry2: go({ ...PG, dur: .66, stride: .58, reach: .160, off: .60, lift: .030, push: .42, roll: .040 }, 4, { bx: .56, hx: -.08, tx: .12, jaw: .02, r: [.030, .980, .300], lsh: .020, rsh: .020 }, [[.8, { hy: -.24 }], [1.4, { hy: 0, jaw: .04 }], [2.2, { jaw: .02 }]], { trem: .6, as: 'hurry', touch: 'l' }),
  walkSqueezeL: slim(1), walkSqueezeR: slim(-1),
  // Starts, stops to look whether you mind, comes on.
  approach2: go({ ...PG, dur: .92, stride: .52, reach: .140, off: .64, lift: .022, push: .32 }, 4, { hx: .06, bx: .54, r: [.050, 1.000, .400], ro: 'cupHigh', bi: .30 }, [[.8, { hx: -.28, bl: .006, br: .006 }], [1.6, { hx: .10, bl: .001, br: .001 }], [2.4, { hx: -.30, hz: .12, r: [.040, 1.080, .450], bl: .006, br: .006 }], [3.3, { hx: .06, hz: 0, r: [.050, 1.000, .400] }]], { hand: ['r', 1.09, .52], as: 'approach', touch: 'l' }),
  leave2: go({ ...PG, dur: 1.08, stride: .46, reach: .124, lift: .018 }, 3, { bx: .56, hx: .26 }, [[.9, { hy: .80, by: .18, hx: -.06, bi: .3 }], [1.6, { hy: .84 }], [2.3, { hy: 0, by: 0, hx: .34, bi: .22 }], [2.9, { hx: .26 }]], { fps: 15, as: 'leave', touch: 'l' }),
  follow2: trot(1, [-.060, 1.090, .350], { as: 'follow', hand: ['r', 1.12, .42] }), followR: trot(-1, [.200, 1.060, .330], { hand: ['r', 1.10, .42] }), followR2: trot(-1, [.170, 1.110, .350], { as: 'followR', hand: ['r', 1.14, .43] }),
  // Runs bent double with the free arm out for balance.
  flee2: go({ ...PG, dur: .48, stride: .82, reach: .220, off: .54, flat: .08, rise: .30, strike: .12, push: .74, lift: .056, yaw: .10, chest: .06, nod: .030, roll: .040, knee: .970 }, 4, { bx: .66, tx: .18, hx: -.10, l: [.300, .960, .200], lo: 'jab', lf: 'wide', lsh: .03, rsh: .03, bl: .008, br: .008, bi: .5, lid: -.15, jaw: .08, r: [.030, .980, .280] }, [[.7, { hy: -.60 }], [1.1, { hy: -.5 }], [1.5, { hy: 0 }]], { trem: .5, as: 'flee' }),
  // Both hands round the cup, as one holds a candle.
  beg4: loop(5.0, { hx: -.24, r: [.030, 1.080, .440], ro: 'cupHigh', l: [.045, 1.055, .425], lo: [[-.55, .20, .80], [-.80, .10, -.55], [.6, -1, 0]], lf: 'cup', bi: .34, bl: .005, br: .005 }, [[1.1, { r: [.028, 1.120, .455], l: [.043, 1.095, .440], hz: .12 }], [2.2, { hx: -.32 }], [2.9, { hx: .16, hz: 0 }], [3.6, { hx: .18 }], [4.4, { hx: -.24, r: [.030, 1.080, .440], l: [.045, 1.055, .425] }]], { hand: ['r', 1.14, .53], as: 'beg', touch: true }),
  // Into the cup, to the mouth, into the cup: something warm, that is all.
  beg5: loop(4.8, { hx: -.30, bx: .46, r: [.040, 1.120, .450], ro: 'cupHigh', bi: .42, bl: .007, br: .007 }, [[.55, { l: [.030, 1.130, .400], lo: [[-.60, -.35, .70], [-.4, -.8, -.4], [.8, -.6, .1]], lf: 'pinch' }], [1.10, { l: [.025, 1.190, .235], lo: 'blow', lf: 'pinch', jaw: .06 }], [1.35, { jaw: 0 }], [1.65, { l: [.030, 1.130, .400], lo: [[-.60, -.35, .70], [-.4, -.8, -.4], [.8, -.6, .1]] }], [2.2, { l: [.025, 1.190, .235], lo: 'blow', jaw: .05 }], [2.6, { jaw: 0, hz: .12 }], [3.2, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', r: [.034, 1.150, .465] }], [4.3, { r: [.040, 1.120, .450], hz: 0 }]], { hand: ['r', 1.18, .54], as: 'beg2', touch: true }),
  // A long story, told to the cup and to your coat buttons.
  argue: loop(6.0, { hx: -.18, bx: .48, l: [.110, 1.060, .340], lo: 'open', lf: 'open', bi: .30 }, [[.4, { jaw: .05, l: [.090, 1.110, .370] }], [.7, { jaw: .01 }], [1.0, { jaw: .06, hz: .10 }], [1.3, { jaw: 0 }], [1.7, { l: [.040, 1.060, .270], lo: 'heart', lf: 'flat', jaw: .04, hx: -.30 }], [2.0, { jaw: 0 }], [2.7, { hy: -.40, l: [.240, 1.130, .300], lo: 'open', lf: 'open', jaw: .05 }], [3.0, { jaw: .01 }], [3.3, { jaw: .05 }], [3.6, { jaw: 0, hy: 0, hx: .20 }], [4.4, { hx: -.28, hz: -.10, l: [.110, 1.060, .340], jaw: .05 }], [4.7, { jaw: 0 }], [5.4, { hz: 0, hx: -.18 }]], { trem: 1.4 }),
  // Nods, and goes on nodding: yes, yes, of course.
  reject2: once(2.8, [[.40, { bi: .45, hx: -.10 }], [.70, { hx: .28 }], [.95, { hx: .10 }], [1.20, { hx: .28 }], [1.45, { hx: .14 }], [1.80, { hx: .34, bx: .58, r: [.050, .920, .310] }], [2.30, { hy: -.24 }]], { as: 'reject', touch: 'l' }),
  // Shakes the empty cup at you like a fist.
  rage2: once(3.2, [[.35, { bi: -.45, bl: -.003, br: -.003, hx: -.30, bx: .42, low: .7 }], [.65, { r: [.090, 1.200, .400], ro: 'cupHigh', jaw: .08 }], ...beats(.80, 5, .22, { r: [.090, 1.260, .390] }, { r: [.085, 1.180, .425] }), [2.0, { jaw: .12, sn: .5 }], [2.3, { jaw: .02 }], [2.6, { r: [.060, .980, .360], ro: 'cup', hy: -.40, sn: 0 }]], { trem: 2.2, as: 'rage', touch: 'l' }),
  // Turns the cup over. Nothing falls out.
  giveUp2: once(3.4, [[.50, { hx: .40, r: [.060, 1.000, .360] }], [1.00, { ro: [[-.30, -.20, .90], [-.30, -.95, -.10], [.7, -.8, -.1]], r: [.060, 1.030, .370] }], [1.35, { r: [.060, 1.010, .370] }], [1.55, { r: [.060, 1.035, .370] }], [2.10, { ro: 'cup', r: [.060, .930, .360], hx: -.20, bi: .5 }], [2.70, { hx: .30, bx: .58, lid: .4 }]], { as: 'giveUp', touch: 'l' }),
  // Kisses two fingers and lays them on your sleeve from a distance.
  thanks2: once(3.4, [[.45, { bl: .009, br: .009, hx: -.30, sm: .5 }], [.95, { l: [.025, 1.185, .240], lo: 'blow', lf: 'pinch', lid: .5, hx: -.10 }], [1.45, { l: [.060, 1.150, .420], lo: 'begHigh', lf: 'open', lid: .1, hx: -.30, sm: .9, low: .8 }], [2.10, { hz: .14 }], [2.60, { hx: .16, hz: 0 }], [2.95, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', sm: .3 }]], { as: 'thanks', touch: 'l' }),
  // Freezes altogether: only the cup rattles.
  flinch3: once(1.9, [[.12, { hx: -.24, hy: .16, lid: -.25, lsh: .034, rsh: .034, bx: .44, bl: .009, br: .009, jaw: .04 }], ...rattle(.20, 4, [.050, .950, .320], .13), [.90, { r: [.040, .950, .290], hy: -.20 }], [1.35, { lid: .1, lsh: .012, rsh: .012, jaw: 0, hy: 0, bx: .52 }]], { trem: 3, blinks: [], as: 'flinch', touch: 'l' }),
  // Turned half away, the blanket pulled over the face.
  cower2: loop(2.8, { y: -.24, z: -.100, tx: .28, ty: -.20, by: -.30, bx: .84, hx: .80, hy: -.55, lid: .9, r: [.020, .660, .220], l: [.020, 1.000, .270], lo: 'face', lf: 'grip', lsh: .034, rsh: .034, bi: .5, L: [.09, .040, .24], R: [.09, -.060, .20] }, [[1.0, { y: -.25 }], [1.6, { lid: .2, hy: -.30, hx: .66 }], [2.1, { lid: .9, hy: -.55, hx: .80 }]], { trem: 2.8, breath: 1.6, blinks: [], as: 'cower', touch: true }),
  // Wheels: two tiny steps back, nearly over, a hand out for something to hold on to.
  jumpBack: once(2.0, [[.12, { z: -.100, y: -.060, bx: .40, hx: -.20, lid: -.3, jaw: .06, l: [.260, 1.140, .220], lo: 'open', lf: 'wide', lsh: .03, rsh: .03, bl: .010, br: .010 }, .12], [.26, { R: [.085, -.200, .16] }, .18], [.38, { L: [.085, -.150, .20], z: -.170 }, .20], [.62, { x: .016, tz: .03 }], [.90, { x: -.012, tz: -.02, bx: .58, jaw: 0 }], [1.10, { R: [.080, -.030, .12], z: -.100 }, .26], [1.34, { L: [.075, .010, .18], z: -.040, y: -.035 }, .26], [1.60, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip', x: 0, tz: 0, lid: .12, hx: .12, hy: .4 }]], { trem: 2.4, blinks: [], over: 0, fps: 24, touch: 'l' }),
  // A small hand, held up against something large.
  handStop: once(2.6, [[.36, { l: [.070, 1.150, .390], lo: 'stop', lf: 'open', hx: -.24, bx: .46, lid: .25 }], [.90, { l: [.070, 1.170, .400], bl: .006, br: .006 }], [1.70, { l: [.070, 1.140, .385] }], [2.15, { l: [.030, 1.000, .255], lo: 'clutch', lf: 'grip' }]], { hand: ['l', 1.27, .42], trem: 2, touch: 'l' }),
  fall3: once(3.0, [[.16, { hx: .30, bx: .66, jaw: .08, lid: .5, l: [.020, 1.020, .230], lo: 'heart', lf: 'claw' }], [.50, { y: -.20, z: -.100, r: [.200, .960, .300] }], [.62, { cup: [.02, .52, .46, .9, 0, 0], ro: 'open', rf: 'wide' }, .10], [.86, { cup: [.24, .042, .34, 1.7, -.5, 0] }, .24], [1.25, { cup: P_DEAD3.cup }, .40], [1.10, { y: -.42, z: -.200, tx: .02, bx: .62, r: [.300, .300, -.080], ro: 'floor' }, .55], [1.60, { y: -.58, z: -.260, tx: -.60, bx: .36, hx: -.30, sit: .8 }, .50], [2.10, { ...P_DEAD3, sit: .2 }, .45], [2.00, { L: P_DEAD3.L, R: P_DEAD3.R }, .50], [2.60, { y: P_DEAD3.y }]], { to: P_DEAD3, ends: 'dead3', blinks: [], over: 0, trem: 0, as: 'fall', touch: true }),
  dead3: loop(1, P_DEAD3, [], { still: true, breath: 0, sway: 0, trem: 0, blinks: [], as: 'dead', touch: true }),
  // Has heard you long before; the eyes come up last.
  spot2: once(2.8, [[.50, { hy: .24, hx: .20 }], [1.10, { hy: 0, hx: -.20, ex: .10 }], [1.60, { ex: -.18, hx: -.30, bi: .36, bl: .006, br: .006 }], [2.10, { r: [.045, 1.030, .400], jaw: .03 }], [2.40, { jaw: 0, sm: .3 }]], { as: 'spot', touch: 'l' }),
  // Simply stands there, in the middle, and rocks a little with the cup.
  block2: loop(4.4, { hx: -.26, r: [.030, 1.080, .440], ro: 'cupHigh', bi: .36, bl: .004, br: .004, L: [.090, .020, .20], R: [.092, -.020, .16] }, [[1.0, { x: .040, bz: -.05, hy: .08 }], [2.1, { x: -.040, bz: .05, hy: -.08, r: [.030, 1.110, .450] }], [3.2, { x: .030, bz: -.03 }], [4.2, { x: 0, bz: 0, hy: 0, r: [.030, 1.080, .440] }]], { hand: ['r', 1.13, .52], as: 'block', touch: 'l' }),
  // Face to face, as far up as the back will go, and not a sound from the cup.
  beg6: loop(4.6, { hx: -.46, bx: .32, y: .010, z: -.010, r: [.020, 1.300, .430], ro: 'cupHigh', bi: .55, bl: .010, br: .010, L: [.075, .030, .18, 0, .22], R: [.080, .005, .12, 0, .18] }, [[1.2, { hz: .14, jaw: .02 }], [2.0, { hz: .12, jaw: 0 }], [2.8, { hz: -.08 }], [3.4, { lid: .5 }], [3.8, { lid: .12 }], [4.4, { hz: 0 }]], { hand: ['r', 1.34, .51], trem: 1.6, as: 'beg3', touch: 'l' }),
  sideL: edge(1), sideR: edge(-1), squeezeL: past(1), squeezeR: past(-1), turnL: about(1), turnR: about(-1),
  backStep: go({ ...PG, dur: 1.00, stride: .36, reach: .096, off: .67, lift: .016, push: .16, strike: .03 }, 3, { bx: .48, hx: -.04 }, [[.8, { hy: -.60, by: -.12 }], [1.5, { hy: -.56 }], [2.1, { hy: 0, by: 0 }]], { back: true, fps: 16, touch: 'l' }),
  // Sitting, other days: asleep with the chin on the blanket; drawing on the stones with a finger.
  sit2: loop(9.0, { ...SIT, hx: .42, lid: .85, hz: -.08 }, [[2.0, { hx: .48, bx: .47 }], [4.0, { hx: .42, bx: .43 }], [5.6, { hx: .50, bx: .48 }], [6.3, { hx: .10, lid: .10, hy: .18 }, .30], [7.2, { hy: -.10 }], [8.4, { hx: .42, lid: .85, hy: 0, bx: .44 }]], { fps: 13, wall: .42, as: 'sit', touch: 'l' }),
  sit3: loop(7.4, { ...SIT, l: [.245, .100, .070], lo: 'floor', lf: 'point', bz: -.14, bx: .88, hx: .60, hy: .30, tx: -.06 }, [[.7, { l: [.285, .098, .090] }], [1.2, { l: [.290, .100, .030] }], [1.8, { l: [.235, .098, .020] }], [2.4, { l: [.240, .100, .085] }], [3.2, { l: [.260, .112, .060], hx: .52 }], [4.0, { hx: -.20, hy: .10 }], [5.2, { hx: -.16, hy: -.08 }], [6.0, { hx: .60, hy: .30 }], [6.8, { l: [.245, .100, .070] }]], { fps: 14, wall: .42, as: 'sit', touch: 'l' }),
  sitShake2: loop(4.8, { ...SIT, hx: -.36, r: [.110, .500, .160], ro: 'cupHigh', bl: .004, br: .004, bi: .30, hy: -.20 }, [...rattle(.40, 2, [.110, .500, .160], .24), [1.2, { r: [.110, .500, .160], hx: .20 }], [2.2, { hx: -.40, hy: .20 }], ...rattle(2.6, 5, [.090, .530, .150], .15), [3.6, { r: [.110, .500, .160] }], [4.4, { hy: -.20, hx: -.36 }]], { wall: .42, hand: ['r', .54, .24], fps: 22, as: 'sitShake', touch: 'l' }),
});

// ═════════════════════════ SHADOW ═════════════════════════
// Long, narrow, loose in every joint, always half a smile. 1.80 m as he stands, eyes at 1.71, plus the hat; radius .27.
const SHADOW = {
  rootY: .99, spineY: 1.105, chestY: 1.29, neckY: 1.545, neckR: .056, headY: 1.612, headZ: .022, headS: 1.05, poke: .12, hipX: .082, hipY: .97, kneeY: .525, ankleY: .092, heel: -.071, ball: .110, foot: 1.05,
  shoulder: [.172, 1.492, -.010], elbow: [.226, 1.180, -.014], wrist: [.252, .898, .022], handScale: 1.05, hand: { fat: .95, bone: .45, width: .97 }, long: 1.04, hem: .58, legR: .084, calfR: .079, trem: 0, breath: 4.2, slow: .92, over: .08,
  skull: skull({ w: .95, jaw: .93, chin: .004 }), lipW: .0262,
};
const SHADOW_ROWS = [
  [.58, .206, .160, -.172, 2.2], [.72, .192, .148, -.160, 2.2], [.86, .177, .135, -.148, 2.2], [.97, .161, .122, -.138, 2.25], [1.07, .150, .114, -.124, 2.3], [1.16, .149, .113, -.119, 2.4], [1.26, .160, .119, -.128, 2.5], [1.36, .173, .122, -.137, 2.5],
  [1.43, .181, .113, -.135, 2.5], [1.48, .179, .097, -.123, 2.4], [1.515, .154, .078, -.105, 2.3], [1.54, .113, .062, -.090, 2.2], [1.56, .080, .055, -.081, 2.1],
];
SHADOW.coat = coatForm(SHADOW_ROWS, { hem: SHADOW.hem, hinge: SHADOW.hipY, fold: .010, lean: 1.8, swing: .020 });
loosen(SHADOW, [['scarf', 'chest', [.052, 1.450, .108], 'scarf'], ['scarf2', 'chest', [-.030, 1.445, .112], 'scarf'], ['tieB', 'root', [.045, .985, .124], 'scarf'], ['hairL', 'head', [.060, 1.690, -.050], 'flap'], ['hairR', 'head', [-.060, 1.690, -.050], 'flap']]);
const HAT_Y = 1.612 + .168 * 1.05, BALL_AT = (s) => ({ grip: [-.044, -.084, .006], turn: () => ID, home: 'chest', at: [s * .055, 1.220, -.010], pos: [s * .055, 1.220, -.010] });
SHADOW.props = [{ name: 'hat', pos: [0, HAT_Y, .016], home: 'head', at: [0, HAT_Y, .016], grip: [-.118, -.088, 0], turn: (s) => qe(0, 0, -s * HALF) }, { name: 'ba', ...BALL_AT(1) }, { name: 'bb', ...BALL_AT(0) }, { name: 'bc', ...BALL_AT(-1) }];
SHADOW.base = { x: .020, y: -.020, z: .020, tx: -.02, tz: .045, bx: .11, bz: -.055, hx: 0, hz: .09, sm: .45, low: .40, lid: .06, br: .0035, la: .06, lt: .10, le: .30, ra: .02, rt: .11, re: .38, HF: 'loose', L: [.085, .030, .20], R: [.115, -.070, .36] };
rig(SHADOW);

const SG = { dur: 1.12, stride: 1.40, reach: .370, off: .60, flat: .11, rise: .40, strike: .30, push: .92, lift: .056, track: .045, toeOut: .16, yaw: .11, chest: .10, roll: .056, shift: .026, nod: .014, arm: .34, swing: .18, knee: .990, float: -.14 };
const S_FREE = { x: 0, z: .010, tz: 0, bz: 0 }; // out of the lazy hip, for anything with both legs under him
const S_DEAD = { x: 0, y: -.83, z: -.30, tx: -1.50, tz: 0, bx: .04, bz: 0, hx: -1.78, hy: .25, hz: .20, pk: -1, sm: .1, lid: .96, low: .1, br: 0, l: [.36, .040, -.60], r: [.42, .040, -1.08], HO: 'lie', HF: 'relax', hat: [.40, .012, -1.34, 0, .6, 0], L: [.14, .66, .5, 0, -1.2], R: [.10, .52, .3, 0, -1.1] };
const HIDE = { l: [.045, 1.030, -.215], r: [.060, 1.000, -.225], HO: 'back', HF: 'relax' }; // hands behind the back
// Three balls, two hands: a hand carries a ball inward for .36 s, throws it to the other side and swings back out to catch the next.
const J_HAND = .62, J_HOLD = .36;
const jugglerHand = (i, t) => { const u = (((t - i * J_HAND / 2) / J_HAND) % 1 + 1) % 1 * J_HAND, q = u < J_HOLD, s = q ? u / J_HOLD : (u - J_HOLD) / (J_HAND - J_HOLD), k = s * s * (3 - 2 * s); return [q ? lerp(.205, .080, k) : lerp(.080, .205, k), 1.165 + (q ? -.075 : .028) * Math.sin(PI * s), .345]; };
function juggling(v, t) {
  for (const [i, p] of [[0, 'l'], [1, 'r']]) { const [x, y, z] = jugglerHand(i, t); v[p + 'x'] = x - (i ? -1 : 1) * v.cx; v[p + 'y'] = y - v.cy; v[p + 'z'] = z - v.cz; }
  ['ba', 'bb', 'bc'].forEach((n, k) => {
    const all = 1.5 * J_HAND, u = ((t - k * J_HAND / 2) % (2 * all) + 2 * all) % (2 * all), late = u >= all, q = late ? u - all : u, i = (k % 2) ^ (late ? 1 : 0), start = t - q, place = (h, at) => { const p = jugglerHand(h, at); return [(h ? -1 : 1) * p[0], p[1] + .046, p[2] + .088]; };
    let p; if (q < J_HOLD) p = place(i, t); else { const a = place(i, start + J_HOLD - 1e-4), b = place(1 - i, start + all), f = all - J_HOLD, w = q - J_HOLD; p = [lerp(a[0], b[0], w / f), a[1] + (b[1] - a[1]) * w / f + 4.9 * w * (f - w), lerp(a[2], b[2], w / f)]; }
    v[n + 'L'] = v[n + 'R'] = 0; v[n + 'W'] = 1; v[n + 'x'] = p[0]; v[n + 'y'] = p[1]; v[n + 'z'] = p[2]; v[n + 'a'] = TAU * t / J_HAND; v[n + 'b'] = 0; v[n + 'c'] = 0;
  });
}
/** Leans round your shoulder; d = 1 to his left, -1 to his right. */
const peek = (d) => {
  const near = d > 0 ? 'L' : 'R', far = d > 0 ? 'R' : 'L', n = SHADOW.base[near], f = SHADOW.base[far];
  return once(2.8, [[.30, { x: -.03 * d, bz: .04 * d, lid: .2 }], [.42, { [near]: [n[0] + .12, n[1] + .04, n[2]] }, .30], [.95, { x: .150 * d, tz: -.10 * d, bz: -.40 * d, bx: .18, hz: -.30 * d, hy: -.42 * d, hx: .02, ey: -.2 * d, lid: -.10, bl: .006, br: .006, [far]: [f[0] - .02, f[1], f[2], 0, .55] }], [1.20, { sm: 1 }], [1.70, { ey: .15 * d }], [1.95, { ey: -.2 * d, lid: .1 }], [2.30, { x: .02, bz: -.02, tz: 0, hz: 0, hy: 0, [far]: f, lid: .06, bl: 0 }, .34], [2.70, { [near]: n, sm: .45 }, .34]], {});
};
/** One long sideways step that lands exactly where you wanted to go; d = 1 to his left. */
const sidestep = (d) => {
  const far = .55, lead = d > 0 ? 'L' : 'R', tail = d > 0 ? 'R' : 'L', a = SHADOW.base[lead], b = SHADOW.base[tail], A = [a[0] + far, a[1], a[2]], B = [b[0] - far, b[1], b[2]];
  return once(1.4, [[.16, { y: -.060, ey: .4 * d, bx: .16 }], [.46, { [lead]: A, x: .050 * d, tz: -.05 * d, bz: .10 * d, hy: .16 * d, l: [.34, 1.16, .22], r: [.34, 1.16, .22], HO: 'open', HF: 'open' }, .34], [.86, { [tail]: B, x: -.01 * d, bz: -.04 * d }, .36], [.90, { ey: 0, hy: 0, hz: -.10 * d, sm: 1, bl: .005, y: -.045 }], [1.14, { hz: .09 }], [1.4, { [lead]: A, [tail]: B, H: 0, HF: 'loose' }]], { slide: (t) => far * d * ss(.10, .84, t), hand: [d > 0 ? 'l' : 'r', 1.24, .30], fps: 24 });
};

const SHADOW_CLIPS = {
  // Lazy hip, lazy smile. The eyes pick someone, the head follows when it feels like it.
  stand: loop(7.0, {}, [[.9, { ey: -.42 }], [1.5, { hy: -.30, by: -.08, hz: -.04 }], [2.6, { hy: -.34, ey: 0, sm: .7 }], [3.1, { ey: .45 }], [3.7, { hy: .36, by: .10, hz: .10, x: -.030, tz: -.050, bz: .055, sm: .45 }], [4.9, { hy: .40, ey: .1 }], [5.3, { br: .007 }], [5.7, { br: .0035 }], [6.4, { hy: 0, by: 0, ey: 0, hz: .09, x: .020, tz: .045, bz: -.055 }]], { fps: 14 }),
  // Lets one ball jump in his palm without looking at it.
  idle2: loop(4.4, { r: [.17, 1.19, .33], ro: 'beg', rf: 'cup', bb: 'r', hy: .20 }, [[1.2, { hy: .42, ey: .2 }], [2.4, { hy: -.10, ey: 0, sm: .8 }], [3.4, { hy: .20, sm: .45 }]], {
    fps: 24, over: 0,
    hook(v, t) {
      const T = 1.1, u = t % T, dip = .035 * bell(u - .10, .08) - .030 * bell(u - .24, .06) + .030 * bell(u - .86, .07); v.ry -= dip;
      if (u > .24 && u < .80) { const w = (u - .24) / .56, x = -(v.rx - .010) + v.cx, y = 1.19 + .030 + v.cy + .046; v.bbR = 0; v.bbW = 1; v.bbx = x; v.bby = y + 4.9 * .3136 * w * (1 - w); v.bbz = v.rz + .088; v.bba = w * 7; v.bbb = v.bbc = 0; }
    },
  }),
  // Flicks something invisible off his own sleeve, shoots the cuff, admires the result at arm's length.
  idle3: loop(5.4, {}, [[.6, { l: [.16, 1.17, .30], lo: [[-.6, .2, .8], [0, -1, .1], [.7, -.8, -.1]], lf: 'loose', hx: .34, hy: .24 }], [.95, { r: [-.110, 1.215, .285], ro: [[-.9, -.1, .3], [.1, -.95, -.2], [.6, -.5, .5]], rf: 'pinch' }], [1.18, { r: [-.160, 1.240, .330], rf: 'open' }, .16], [1.45, { r: [-.095, 1.205, .285], rf: 'pinch' }], [1.68, { r: [-.150, 1.235, .335], rf: 'open' }, .16], [2.3, { r: 0, rf: 'loose', l: [.24, 1.30, .46], lo: [[-.1, .55, .8], [0, .8, -.5], [.6, -1, 0]], lf: 'dainty', hx: .08, hz: .20, sm: .8 }], [3.2, { lo: [[-.1, .55, .8], [0, -.8, .5], [.8, -.8, 0]] }], [4.0, { l: 0, lf: 'loose', hx: 0, hy: 0, hz: .09, sm: .45 }]], { fps: 18, touch: true }),
  walk: go(SG, 2, { ...S_FREE, bx: .06, hz: .04 }, [[.7, { hy: .24 }], [1.3, { hy: .10 }], [1.9, { hy: 0 }]]),
  hurry: go({ ...SG, dur: .86, stride: 1.62, reach: .415, off: .565, push: 1.02, lift: .066, arm: .22, swing: .10, nod: .018, float: -.05 }, 2, { ...S_FREE, bx: .20, hx: -.04, le: .95, re: 1.00, y: -.030, lid: -.05 }, [[.7, { ey: -.3 }], [1.1, { ey: .1 }]]),
  // Nothing moves but the eyes. Then the smile, then the head, last of all the hips.
  spot: once(2.2, [[.20, { ey: .02, lid: -.18, sm: .2 }], [.80, { lid: .18, low: .8, sm: 1 }], [1.15, { hz: -.16, bl: .006, br: .007 }], [1.55, { bx: .17, by: .12, z: .035 }], [1.75, { bl: 0, br: .0035 }]]),
  // Comes in on a slight curve with his arms already half open, as if you knew each other.
  approach: go({ ...SG, dur: 1.02, stride: 1.34, reach: .355, roll: .064, shift: .036 }, 2, { ...S_FREE, bx: .14, hz: .12, sm: 1, low: .8, H: [.30, 1.12, .24], HO: 'open', HF: 'open', bl: .005 }, [[.6, { hz: -.10, by: .10 }], [1.1, { l: [.36, 1.22, .30] }], [1.5, { hz: .12, by: -.08 }], [1.9, { l: [.30, 1.12, .24] }]], { hand: ['l', 1.27, .37] }),
  // One elegant open palm, a tilt of the head, all the time in the world.
  beg: loop(4.2, { r: [.08, 1.20, .47], ro: 'beg', rf: 'cup', bx: .18, sm: .8, bl: .005, br: .006 }, [[.8, { rf: 'open', hz: .18 }], [1.4, { r: [.07, 1.225, .485] }], [2.0, { rf: [.10, .20, 0, .35, .30, .22, .22, .10, .12, 0, .05, .10] }], [2.4, { rf: 'open' }], [3.0, { hz: -.06, r: [.08, 1.20, .47] }], [3.6, { rf: 'cup', hz: .09 }]], { hand: ['r', 1.24, .57] }),
  // Palms together, pleading like an actor; the eyes check whether it works.
  beg2: loop(4.4, { ...S_FREE, H: [.014, 1.270, .330], HO: [[-.02, .85, .50], [-1, 0, 0], [.75, -.9, 0]], HF: 'flat', bx: .22, bi: .45, bl: .006, br: .006, sm: .2, low: .3 }, [[.6, { y: -.070, hz: .16 }], [1.2, { H: [.014, 1.310, .360] }], [1.6, { ey: .32 }], [1.85, { ey: 0 }], [2.3, { H: [.17, 1.20, .43], HO: 'beg', HF: 'open', sm: .9, bi: .1, y: -.020, hz: -.10 }], [3.1, { H: [.17, 1.215, .44] }], [3.8, { H: [.014, 1.270, .330], HO: [[-.02, .85, .50], [-1, 0, 0], [.75, -.9, 0]], HF: 'flat', bi: .45, sm: .2, hz: .09 }]], { hand: ['r', 1.25, .53], touch: true }),
  // The smile stays exactly where it was and nothing else does. Palm under your chin, no blinking.
  beg3: loop(4.6, { ...S_FREE, bx: .22, z: .045, hx: .03, hz: 0, r: [.02, 1.455, .52], ro: 'beg', rf: 'open', sm: .7, low: .9, lid: -.06, bl: -.003, br: -.003, bi: -.20, ...{ l: HIDE.l, lo: 'back', lf: 'relax' }, L: [.095, .120, .14], R: [.110, -.070, .30] }, [[1.6, { hz: .24 }], [2.4, { z: .060, r: [.02, 1.465, .54] }], [3.1, { rf: 'claw' }], [3.35, { rf: 'open' }], [4.2, { hz: 0, z: .045, r: [.02, 1.455, .52] }]], { hand: ['r', 1.46, .62], blinks: [], breath: .5, sway: .4 }),
  // Mirrors every idea you have before you have it.
  block: loop(3.2, { ...S_FREE, y: -.055, bx: .16, H: [.33, 1.13, .22], HO: 'open', HF: 'open', sm: .9, L: [.15, .02, .24], R: [.15, -.02, .28] }, [[.40, { x: .090, tz: .05, bz: -.12, hz: -.10, ey: .2 }, .30], [.95, { x: .080 }], [1.25, { x: -.090, tz: -.05, bz: .12, hz: .12, ey: -.2 }, .30], [1.70, { x: .030, ey: .2 }, .28], [2.0, { x: -.085, ey: -.2 }, .26], [2.6, { x: 0, tz: 0, bz: 0, hz: .09, ey: 0 }]], { hand: ['l', 1.21, .28], fps: 22 }),
  // Right behind you on soft shoes, hands on his back, looking now past one ear and now past the other.
  follow: go({ ...SG, dur: .90, stride: 1.40, reach: .365, strike: .14, push: .70, lift: .070, roll: .040, arm: 0, swing: 0, nod: .008, float: .10, knee: .965 }, 4, { ...S_FREE, ...HIDE, bx: .24, hx: .08, y: -.030, sm: .8, low: .7 }, [[.7, { x: .045, bz: -.16, hz: -.16, hy: -.12 }], [1.6, { x: .045, sm: 1 }], [2.3, { x: -.045, bz: .16, hz: .18, hy: .12 }], [3.1, { x: -.045, sm: .8 }], [3.5, { x: 0, bz: 0, hz: .09, hy: 0 }]]),
  // Shot through the heart. Staggers half a step, peeps to see how you take it.
  reject: once(2.8, [[.22, { bl: .009, br: .009, jaw: .10, sm: 0, lid: -.15 }], [.50, { r: [.020, 1.290, .235], ro: 'heart', rf: 'open', bx: .02, hx: -.16, l: [.42, 1.30, .10], lo: 'open', lf: 'open' }], [.78, { R: [.13, -.25, .36], z: -.080 }, .32], [1.35, { bi: .5, lid: .75, jaw: .03, hz: .24 }], [1.75, { lid: .05, ey: .15, sm: .5 }], [2.2, { l: 0, lf: 'loose', bx: .11, hx: 0 }], [2.5, { R: SHADOW.base.R, r: 0, rf: 'loose', z: .020 }]], { touch: 'r' }),
  // The charm goes out like a lamp. Very still, very slow, one finger.
  rage: once(4.0, [[.35, { sm: 0, hz: 0, bi: -.35, bl: -.004, br: -.005, low: .7, lid: .10 }], [.90, { ...S_FREE, bx: .20, hx: .10, hy: 0, lsh: -.006, rsh: -.006 }], [1.70, { r: [.03, 1.440, .44], ro: 'jab', rf: 'point', z: .050 }, 1.0], [2.20, { r: [.02, 1.450, .50], hx: .06, sn: .6 }], ...beats(2.40, 2, .28, { r: [.02, 1.425, .52] }, { r: [.02, 1.450, .50] }), [3.15, { sn: 0, jaw: .02 }], [3.45, { r: [.10, 1.30, .36], rf: 'fist' }], [3.75, { sm: .3 }]], { hand: ['r', 1.45, .69], blinks: [], breath: .6, sway: .3 }),
  giveUp: once(2.6, [[.35, { H: [.34, 1.20, .28], HO: 'shrug', HF: 'open', lsh: .035, rsh: .035, bl: .008, br: .008, hz: .22, sm: -.2, jaw: .03 }], [.75, { ex: -.35, ey: .3 }], [1.15, { ex: 0, ey: 0, sm: .4 }], [1.45, { H: [.30, .98, .22], lsh: 0, rsh: 0, HF: 'loose', jaw: 0 }], [1.85, { hy: -.40, hz: .05, by: -.16, H: 0 }]]),
  leave: go({ ...SG, dur: 1.24, stride: 1.30, reach: .345, roll: .070, shift: .034, strike: .24, push: .80 }, 3, { ...S_FREE, bx: .03, hx: -.04, r: [.185, .995, .075], ro: 'pocket', rf: 'relax' }, [[1.0, { hy: .90, by: .22, ey: .2, sm: 1 }], [1.7, { hy: .92, bl: .008, br: .008 }], [1.95, { bl: 0, br: .0035 }], [2.5, { hy: 0, by: 0, ey: 0, sm: .45 }]], { touch: 'r' }),
  // Two fingers to the brim, a dip of the head, the eyes stay on you.
  thanks: once(2.4, [[.45, { r: [.104, 1.704, .200], ro: [[-.35, .75, -.10], [-.60, -.30, -.70], [.80, -.5, .20]], rf: 'dainty' }], [.80, { hx: .30, ex: -.30, sm: 1, low: .9, bx: .20 }], [1.25, { r: [.160, 1.660, .340], ro: 'begHigh', rf: 'open', hx: .02, ex: 0 }], [1.55, { r: [.180, 1.600, .360] }], [1.95, { r: 0, rf: 'loose' }]], { touch: 'r' }),
  flinch: once(1.4, [[.10, { ...S_FREE, bx: -.06, hx: -.12, lid: -.35, H: [.17, 1.44, .28], HO: 'stop', HF: 'wide', z: -.055, y: -.060, sm: -.3, jaw: .10, bl: .010, br: .010, lsh: .030, rsh: .030 }], [.24, { R: [.130, -.230, .36] }, .18], [.55, { H: [.19, 1.38, .30], HF: 'open' }], [.85, { sm: .6, jaw: 0, hz: .16, lsh: 0, rsh: 0 }], [1.05, { R: SHADOW.base.R, z: .02, H: 0, HF: 'loose' }]], { blinks: [] }),
  cower: loop(2.6, { ...S_FREE, y: -.42, z: -.110, tx: .24, bx: .80, hx: .60, H: [.090, 1.170, .330], HO: 'head', HF: 'open', lid: .8, sm: -.4, bi: .4, br: 0, L: [.130, .070, .30], R: [.130, -.080, .30, 0, .45] }, [[.7, { y: -.435 }], [1.2, { lid: -.1, hx: .30, ex: -.1, ey: .3 }], [1.6, { ey: -.3 }], [1.95, { lid: .8, hx: .60, ex: 0, ey: 0 }]], { breath: 1.7, blinks: [], touch: true }),
  // Long legs, high knees, one hand on the hat.
  flee: go({ dur: .66, stride: 2.24, reach: .380, off: .405, flat: .07, rise: .18, strike: .12, push: 1.12, lift: .15, track: .055, toeOut: .10, yaw: .14, chest: .14, roll: .035, shift: .018, nod: .026, arm: .80, swing: .25, sink: .075, bob: .030, peak: .40, float: 0 }, 2, { ...S_FREE, y: 0, bx: .22, tx: .06, hx: -.04, le: 1.35, re: 1.35, r: [.095, 1.730, .112], ro: [[-.45, .65, -.30], [-.70, -.55, -.20], [1, -.2, .2]], rf: 'cup', sm: -.2, jaw: .06, lid: -.15, bl: .006 }, [[.55, { hy: .65 }], [.9, { hy: .6 }], [1.2, { hy: 0 }]], { fps: 26, touch: 'r' }),
  // Turns with the hit, one last bit of style, and folds up backwards. The hat goes its own way.
  fall: once(2.6, [[.12, { ...S_FREE, by: -.38, hy: -.45, bx: -.04, hx: -.20, sm: 0, jaw: .12, lid: -.3, l: [.30, 1.42, .24], r: [.36, 1.50, -.05], HO: 'open', HF: 'wide', bl: .009, br: .009 }], [.42, { R: [.14, -.28, .4] }, .28], [.60, { hat: [.05, 1.62, -.34, -.6, .2, .3] }, .20], [.72, { y: -.12, z: -.15, bx: -.10, hx: -.35, l: [.38, 1.50, .20] }], [1.05, { hat: [.34, .30, -1.12, -1.4, .5, .4] }, .45], [1.20, { hat: S_DEAD.hat }, .15], [1.25, { y: -.56, z: -.29, tx: -.62, bx: .22, by: -.10, hx: -.55, hy: 0, l: [.40, .52, -.30], r: [.40, .42, -.60], HO: 'lie' }, .50], [1.58, { ...S_DEAD, hat: S_DEAD.hat, L: SHADOW.base.L, R: [.14, -.28, .4] }, .33], [1.72, { L: S_DEAD.L, R: S_DEAD.R }, .50], [2.0, { hy: S_DEAD.hy }]], { to: S_DEAD, ends: 'dead', blinks: [], over: 0, fps: 24 }),
  dead: loop(1, S_DEAD, [], { still: true, breath: 0, sway: 0, blinks: [] }),

  juggle: loop(J_HAND * 6, { ...S_FREE, H: [.14, 1.16, .345], HO: 'beg', HF: 'cup', hx: -.12, ex: -.05, bx: .08, sm: .8, L: [.10, .02, .22], R: [.11, -.03, .28] }, [[.6, { x: .015 }], [1.5, { hx: .02, ex: .05, sm: 1, br: .008 }], [2.2, { hx: .02 }], [2.7, { hx: -.12, ex: -.05, sm: .8, br: .0035, x: 0 }]], { hook: juggling, fps: 28, over: 0, hand: ['r', 1.25, .43] }),
  // Takes the hat by the crown, sweeps it wide, bows over the front leg and looks up from down there.
  hatBow: once(4.2, [[.45, { r: [.015, 1.886, -.010], ro: 'down', rf: 'cup', hx: .06 }], [.55, { hat: 'r' }, .06], [.95, { r: [.140, 1.940, .150], hx: -.04, hz: 0 }], [1.10, { L: [.090, .200, .10] }, .36], [1.65, { r: [.440, 1.080, .250], ro: [[.55, -.35, .70], [-.60, -.75, .20], [.8, -.2, -.4]], bx: .78, tx: .30, z: -.090, y: -.070, x: 0, tz: 0, bz: 0, hx: .62, l: [.030, 1.080, .330], lo: 'heart', lf: 'open' }, .62], [2.15, { hx: .05, ex: -.28, sm: 1, br: .008 }], [2.75, { bx: .10, tx: -.02, z: .020, y: -.020, hx: 0, ex: 0, r: [.140, 1.930, .140], ro: 'down', l: 0, lf: 'loose' }, .55], [3.10, { r: [.015, 1.884, -.010] }], [3.20, { hat: 'home' }, .06], [3.45, { rf: 'loose', L: SHADOW.base.L }], [3.80, { r: 0 }]], { over: 0, hand: ['r', 1.05, .30], touch: true }),
  // A hand, hanging there between you, warm and patient. It gives a small beckon and stays.
  offerHand: loop(3.6, { ...S_FREE, bx: .20, z: .035, r: [.030, 1.120, .480], ro: 'shake', rf: 'shake', sm: .9, bl: .005, br: .006, L: [.090, .100, .14] }, [[.9, { hz: .18 }], [1.5, { r: [.030, 1.150, .495] }, .24], [1.75, { r: [.030, 1.115, .480] }, .24], [2.5, { ex: .30 }], [2.8, { ex: 0, hz: .04 }], [3.3, { hz: .09 }]], { hand: ['r', 1.13, .57] }),
  // Got you. A good hearty shake, and the left hand closes over yours.
  shakeHold: loop(2.4, { ...S_FREE, bx: .22, z: .035, r: [.020, 1.130, .465], ro: 'shake', rf: [-.05, .60, .35, .55, .60, .60, .65, .62, .68, .65, .70, 0], l: [-.030, 1.185, .455], lo: [[-.45, -.10, .90], [-.15, -1, 0], [.8, -.7, 0]], lf: 'cup', sm: 1, low: .8, L: [.090, .100, .14] }, [...beats(.20, 4, .60, { r: [.020, 1.090, .465], l: [-.030, 1.145, .455], bx: .24 }, { r: [.020, 1.160, .465], l: [-.030, 1.215, .455], bx: .21 }), [1.2, { hz: .16 }], [2.2, { hz: .09 }]], { over: 0, hand: ['r', 1.13, .55], fps: 24, touch: true }),
  // The shaking has stopped. He has not let go. He draws your hand toward him, comes closer than the arm is long, and smiles.
  keepGrip: loop(4.4, { ...S_FREE, bx: .27, z: .070, hx: .03, hz: .04, r: [.010, 1.130, .390], ro: 'shake', rf: [-.05, .75, .45, .70, .75, .75, .80, .78, .82, .80, .85, 0], l: [.050, 1.270, .500], lo: [[-.25, .05, 1], [-.65, -.75, 0], [.8, -.7, 0]], lf: 'cup', sm: .75, low: .9, lid: -.05, bl: -.001, br: -.001, L: [.090, .130, .14] }, [[1.2, { hz: .20, z: .085 }], [2.0, { r: [.010, 1.115, .370] }], [2.6, { l: [.050, 1.260, .500], lf: [.10, .55, .30, .42, .50, .45, .52, .48, .55, .50, .58, 0] }], [3.0, { l: [.050, 1.270, .500], lf: 'cup' }], [3.8, { hz: .04, z: .070, r: [.010, 1.130, .390] }]], { hand: ['r', 1.13, .48], blinks: [2.2], breath: .6, sway: .4, over: 0 }),
  letGo: once(2.0, [[.30, { rf: 'wide', lf: 'wide', bl: .008, br: .008 }], [.70, { H: [.26, 1.30, .28], HO: 'stop', HF: 'open', bx: .06, z: -.030, sm: 1, hz: -.12 }], [1.15, { L: SHADOW.base.L }], [1.55, { H: 0, HF: 'loose', hz: .09, bl: 0, br: .0035, z: .02 }]], { from: { ...S_FREE, bx: .27, z: .070, hx: .03, hz: .04, r: [.010, 1.130, .390], ro: 'shake', rf: 'shake', l: [.050, 1.270, .500], lo: [[-.25, .05, 1], [-.65, -.75, 0], [.8, -.7, 0]], lf: 'cup', sm: .75, low: .9, lid: -.05, bl: -.001, br: -.001, L: [.090, .130, .14] }, starts: 'keepGrip' }),
  // Something on your shoulder. He takes care of it with the backs of his fingers, twice, blows it away, checks the other one.
  brushDust: loop(4.2, { ...S_FREE, bx: .20, z: .030, l: HIDE.l, lo: 'back', lf: 'relax', r: [.060, 1.370, .450], ro: 'brush', rf: 'flat', hx: .16, hy: -.05, L: [.090, .100, .14] }, [[.35, { r: [.150, 1.350, .455], rf: 'loose' }, .18], [.70, { r: [.050, 1.375, .450], rf: 'flat' }], [.98, { r: [.155, 1.350, .455], rf: 'loose' }, .18], [1.4, { r: [.120, 1.300, .400], hx: .14, bx: .27 }], [1.7, { jaw: .04, sm: 0 }], [2.0, { jaw: 0, sm: .9, bx: .20 }], [2.5, { r: [-.110, 1.360, .450], hy: .16 }], [2.8, { r: [-.030, 1.345, .455], rf: 'loose' }, .18], [3.3, { hx: -.02, hy: 0, r: [.060, 1.330, .420] }], [3.9, { hx: .16, hy: -.05, r: [.060, 1.370, .450], rf: 'flat', sm: .45 }]], { over: 0, hand: ['r', 1.40, .54] }),
  // Both hands at your lapels, putting them straight, far too close, eyes on the work and then on you.
  fixCollar: loop(4.0, { ...S_FREE, bx: .20, z: .050, H: [.085, 1.330, .430], HO: [[-.25, .45, .85], [-.55, -.25, .75], [.75, -.9, 0]], HF: 'pinch', hx: .18, hz: .06, L: [.095, .120, .14] }, [[.5, { l: [.090, 1.355, .425] }], [.9, { l: [.085, 1.300, .425], r: [.090, 1.355, .425] }], [1.3, { l: [.085, 1.330, .430], r: [.085, 1.300, .425] }], [1.7, { r: [.085, 1.330, .430] }], [2.1, { HF: 'flat', HO: 'push', H: [.080, 1.330, .420] }], [2.35, { H: [.080, 1.330, .455] }, .14], [2.6, { H: [.080, 1.330, .425] }], [2.9, { hx: .02, sm: 1, hz: -.12 }], [3.6, { hx: .18, sm: .45, hz: .06, H: [.085, 1.330, .430], HO: [[-.25, .45, .85], [-.55, -.25, .75], [.75, -.9, 0]], HF: 'pinch' }]], { over: 0, hand: ['r', 1.38, .52] }),
  // Your shoe! Look! And when you look, the finger comes up past your nose.
  pointShoe: once(3.4, [[.28, { bl: .010, br: .010, lid: -.25, jaw: .08, sm: 0 }], [.60, { r: [.070, 1.120, .420], ro: [[-.10, -.72, .68], [-.75, -.45, -.40], [.7, -.7, -.3]], rf: 'point', hx: .62, bx: .24 }], [.90, { r: [.070, 1.090, .440] }], [1.08, { r: [.070, 1.125, .420] }], [1.40, { hx: .04, ex: .05 }], [1.62, { hx: .58 }], [1.95, { r: [.060, 1.240, .420] }], [2.12, { r: [.040, 1.560, .420], ro: [[-.10, .95, .30], [-.60, -.15, .75], [.7, -.9, 0]], hx: -.04, sm: 1, jaw: .06, bx: .10 }, .20], [2.70, { hz: .20, jaw: 0 }], [3.0, { r: 0, rf: 'loose', bl: 0, br: .0035 }]], { hand: ['r', 1.72, .47], fps: 24, blinks: [] }),
  hush: once(3.0, [[.40, { ey: -.4, lid: .1 }], [.62, { ey: .4 }], [.95, { ...S_FREE, r: [.078, 1.480, .215], ro: 'hush', rf: 'point', bx: .19, hx: .06, lsh: .015, rsh: .015, sm: .15, ey: 0, bl: .006, br: .006 }], [1.9, { hz: -.10, low: .8 }], [2.25, { sm: 1 }], [2.55, { r: [.16, 1.40, .30], ro: 'begHigh', rf: 'open' }]], { hand: ['r', 1.63, .23], touch: true }),
  // Up from nowhere, knees first, hands like a stage curtain. Then very pleased.
  popUp: once(1.9, [[.24, { ...S_FREE, y: -.260, bx: .50, hx: .30, H: [.20, .96, .28], HO: 'down', HF: 'claw', lid: .4 }], [.46, { y: 0, bx: -.02, hx: -.06, H: [.31, 1.62, .32], HO: 'stop', HF: 'wide', lid: -.35, jaw: .16, sm: 1, bl: .012, br: .012, L: [.085, .030, .20, 0, .30], R: [.115, -.070, .36, 0, .30] }, .20], [.66, { y: -.030, L: SHADOW.base.L, R: SHADOW.base.R }], [1.05, { jaw: .04, HF: 'open' }], [1.40, { H: 0, HF: 'loose', jaw: 0, hz: .16, lid: .06 }]], { hand: ['r', 1.70, .34], blinks: [], fps: 26 }),
  peekL: peek(1), peekR: peek(-1), blockL: sidestep(1), blockR: sidestep(-1),
  // Backwards, palms up beside the shoulders: nothing happened here.
  backOff: go({ ...SG, dur: 1.10, stride: .72, reach: .200, off: .62, strike: .04, push: .34, lift: .046, yaw: .05, chest: .04, roll: .050, arm: 0, swing: 0 }, 2, { ...S_FREE, H: [.27, 1.33, .27], HO: 'stop', HF: 'open', bx: .02, sm: .9, bl: .005 }, [[.8, { hz: -.10, l: [.29, 1.36, .28] }], [1.5, { hz: .12, l: [.27, 1.33, .27], r: [.29, 1.36, .28] }], [2.0, { r: [.27, 1.33, .27], hz: .09 }]], { back: true, hand: ['r', 1.42, .29] }),
  // You, seen from behind: your pace (1.9 m/s), your straight neck, your arms, all of it a little too exact.
  copyWalk: go({ ...SG, dur: .80, stride: 1.52, reach: .395, off: .575, strike: .34, push: .96, roll: .030, shift: .018, yaw: .10, chest: .14, arm: .52, swing: .10, nod: .006, float: -.02 }, 4, { ...S_FREE, bx: -.04, hx: -.05, hz: 0, le: .26, re: .26, sm: 0, low: .1, br: 0, HF: 'relax' }, [[1.1, { ey: .4, sm: .8 }], [1.5, { ey: 0, sm: 0 }], [2.0, { hy: .55, sm: 1, br: .008 }], [2.5, { hy: .5 }], [2.8, { hy: 0, sm: 0, br: 0 }]]),
};

const S_DEAD3 = { ...S_DEAD, hy: -.35, hz: -.25, l: [.52, .040, -.70], r: [.05, .330, -.78], ro: [[-1, -.10, -.10], [0, -1, 0], [.8, .1, .4]], hat: [-.46, .012, -1.20, 0, -.8, 0], L: [.14, .24, .5, 0, 0], R: [.12, .62, .35, 0, -1.2] };
Object.assign(SHADOW_CLIPS, {
  // On the other hip, humming: the head keeps the time, one heel too.
  stand2: loop(6.4, { x: -.024, tz: -.045, bz: .055, hz: -.07, L: [.115, .070, .34], R: [.085, -.020, .20] }, [...beats(.4, 5, .64, { hz: -.10, L: [.115, .070, .34, 0, .16] }, { hz: -.04, L: [.115, .070, .34, 0, 0] }), [1.2, { hy: .22 }], [2.6, { hy: .28, ey: .15 }], [3.6, { hy: -.18, ey: 0, sm: .75 }], [4.6, { hy: -.24, bl: .004 }], [5.4, { hy: 0, sm: .45, bl: 0, hz: -.07 }]], { fps: 16, as: 'stand' }),
  // The hat is not quite right. Now it is. Now it is better.
  idle4: loop(6.6, { ...S_FREE }, [[.7, { r: [.120, 1.720, .190], ro: [[-.40, .70, -.10], [-.60, -.30, -.70], [.80, -.5, .20]], rf: 'dainty', hz: -.06 }], [1.2, { hx: .10, hz: .10 }], [1.6, { hx: -.04 }], [2.2, { r: [.150, 1.600, .300], rf: 'loose' }], [2.7, { l: [.120, 1.715, .180], lo: [[-.40, .70, -.10], [-.60, -.30, -.70], [.80, -.5, .20]], lf: 'dainty', r: 0, hz: .04 }], [3.3, { hz: -.12, sm: .8 }], [4.0, { l: 0, lf: 'loose' }], [4.9, { hy: .30, sm: .45, hz: .09 }], [5.9, { hy: 0 }]], { fps: 18, touch: true }),
  // Two steps of a dance nobody else hears.
  idle5: loop(4.8, { ...S_FREE, H: [.26, 1.14, .26], HO: 'open', HF: 'dainty', sm: .8, L: [.10, .02, .24], R: [.10, -.03, .26] }, [[.40, { L: [.24, .02, .24], x: .060, bz: .08, hz: -.10 }, .30], [.80, { R: [-.04, -.05, .26], x: .110 }, .30], [1.20, { hy: .30, y: -.045 }], [1.60, { L: [.10, .02, .24], x: .050 }, .30], [2.00, { R: [.10, -.03, .26], x: 0, bz: 0, hz: 0, y: -.020, hy: 0 }, .30], [2.60, { R: [.24, -.03, .26], x: -.060, bz: -.08, hz: .12 }, .30], [3.00, { L: [-.04, .04, .24], x: -.110 }, .30], [3.40, { hy: -.30, y: -.045 }], [3.80, { R: [.10, -.03, .26], x: -.050 }, .30], [4.20, { L: [.10, .02, .24], x: 0, bz: 0, hz: .06, hy: 0, y: -.020 }, .30]], { fps: 20, over: 0 }),
  // Yawns like a cat, a polite hand a little too late.
  yawn: once(3.6, [[.50, { hx: -.10, lid: .3, sm: .1 }], [1.10, { hx: -.24, lid: .85, jaw: .30, bx: .02, lsh: .02, rsh: .02, bl: .007, br: .007 }], [1.45, { r: [.050, 1.500, .235], ro: 'blow', rf: 'loose' }], [2.05, { jaw: .04, hx: .02 }], [2.40, { lid: .1, bl: 0, bx: .12, lsh: 0, rsh: 0 }], [2.90, { r: 0, rf: 'loose', sm: .6, hy: -.16 }]], { blinks: [], fps: 18, touch: 'r' }),
  glanceBack: once(2.6, [[.25, { ey: .5 }], [.70, { hy: 1.10, by: .30, ty: .10, hz: -.06 }], [1.10, { ey: 0, sm: .8 }], [1.55, { hy: 1.16, br: .008 }], [2.10, { hy: -.04, by: 0, ty: 0, hz: .09, br: .0035 }]], { fps: 18 }),
  // One sole up against the wall behind him: he owns the building.
  wallLean: loop(8.8, { x: 0, y: -.045, z: -.345, tx: -.13, tz: .02, bx: .14, bz: -.02, hx: .04, L: [.100, .060, .16], R: [.090, -.610, .10, .220, 1.40], r: [.185, .960, -.200], ro: 'pocket', rf: 'relax', l: 0 }, [[1.2, { hy: .55, ey: .1 }], [2.4, { hy: .50, ey: 0 }], [3.0, { l: [.150, 1.300, .020], lo: 'open', lf: 'dainty', hx: .20, hy: .16 }], [4.2, { hx: .24 }], [4.8, { l: 0, lf: 'loose', hx: 0 }], [5.6, { hy: -.60, sm: .8 }], [7.4, { hy: -.52 }], [8.2, { hy: 0, hx: .04, sm: .45 }]], { fps: 14, wall: .52, touch: true }),
  // Leans on five fingers, ankles crossed, as if waiting for somebody to come out.
  wallHand: loop(7.2, { x: .060, tz: -.050, bz: -.08, hz: -.04, l: [.468, 1.420, .060], lo: [[.05, .95, .28], [1, 0, .05], [.35, -1, -.45]], lf: 'open', L: [.060, -.030, .20], R: [-.030, .070, -.10, 0, .30], r: [.170, .985, -.060], ro: 'hip', rf: 'relax' }, [[1.3, { hy: -.40, ey: -.1 }], [2.8, { hy: -.34, ey: 0, sm: .75 }], [3.8, { hy: .12, hx: .10 }], [5.0, { hx: 0, hy: .06, hz: -.10 }], [6.2, { hy: 0, sm: .45, hz: -.04 }]], { fps: 14, wall: .52, side: 'l', touch: true }),
  // Not looking in: looking at himself. The scarf, the chin, the good side.
  window: loop(6.6, { ...S_FREE, bx: .12, hx: .04, l: [.060, 1.390, .200], lo: 'heart', lf: 'pinch', r: [.085, 1.385, .205], ro: 'heart', rf: 'pinch' }, [[.6, { l: [.075, 1.375, .200], r: [.070, 1.400, .205] }], [1.4, { hy: .30, hz: .06 }], [2.4, { hy: -.32, hz: -.06 }], [3.2, { H: 0, HF: 'loose', hy: 0, sm: 1 }], [4.2, { hx: -.08, br: .008 }], [5.0, { hx: .04, br: .0035, sm: .45 }], [5.8, { l: [.060, 1.390, .200], lf: 'pinch', r: [.085, 1.385, .205], rf: 'pinch' }]], { fps: 16, wall: .52, touch: true }),
  walk2: go({ ...SG, dur: 1.20, stride: 1.34, reach: .355, roll: .064, shift: .032 }, 2, { ...S_FREE, bx: .02, hx: -.04, r: [.185, .995, .055], ro: 'pocket', rf: 'relax', l: 0, hz: -.03 }, [[.8, { hy: -.32 }], [1.5, { hy: -.26, sm: .7 }], [2.1, { hy: 0, sm: .45 }]], { as: 'walk', touch: 'r' }),
  // The hands behind him, the feet placed like a heron's.
  walk3: go({ ...SG, dur: 1.16, stride: 1.30, reach: .345, lift: .068, strike: .18, push: .80, arm: 0, swing: 0 }, 2, { ...S_FREE, ...HIDE, bx: .10, hx: .06 }, [[.7, { hy: .30, hz: .10 }], [1.5, { hy: .10 }], [2.0, { hy: 0, hz: .09 }]], { as: 'walk' }),
  hurry2: go({ ...SG, dur: .82, stride: 1.60, reach: .41, off: .56, push: 1.04, lift: .070, arm: .10, swing: .06, nod: .022, float: -.02 }, 2, { ...S_FREE, bx: .24, hx: -.06, y: -.036, r: [.060, 1.300, .200], ro: 'heart', rf: 'grip', le: 1.0, lid: -.05 }, [[.5, { hy: .30 }], [1.0, { hy: 0 }]], { as: 'hurry', touch: 'r' }),
  walkSqueezeL: go({ ...SG, stride: 1.28, reach: .34, chest: .03, arm: .06, swing: .04 }, 2, { ...S_FREE, bx: .06, by: -.48, hy: -.10, hx: .02, H: [.130, 1.230, .230], HO: 'stop', HF: 'loose', sm: .7 }, [[.8, { hy: -.38, sm: 1 }], [1.6, { hy: -.30 }], [2.1, { hy: -.10 }]], { touch: true }),
  // As if by accident: looks elsewhere, whistles, and is suddenly beside you.
  approach2: go({ ...SG, dur: 1.06, stride: 1.30, reach: .345, roll: .050 }, 2, { ...S_FREE, ...HIDE, bx: .08, hy: .55, hx: -.10, sm: .1, bl: .004, br: .004 }, [[.7, { ey: -.4 }], [1.0, { ey: 0 }], [1.4, { hy: .10, sm: .9, low: .7 }], [1.9, { hy: .55, sm: .1 }]], { as: 'approach' }),
  approach3: go({ ...SG, dur: .98, stride: 1.38, reach: .365, roll: .060 }, 2, { ...S_FREE, bx: .16, hx: -.02, sm: 1, low: .9, r: [.20, 1.42, .30], ro: 'open', rf: 'open', le: .40 }, [[.35, { r: [.26, 1.46, .28] }], [.70, { r: [.18, 1.44, .30] }], [1.05, { r: [.26, 1.46, .28] }], [1.4, { hz: -.06, r: [.18, 1.40, .32] }], [1.8, { r: [.20, 1.42, .30], hz: .09 }]], { hand: ['r', 1.56, .38], as: 'approach' }),
  leave2: go({ ...SG, dur: 1.16, stride: 1.34, reach: .355 }, 3, { ...S_FREE, bx: .02, hx: -.02, le: .5, re: .5 }, [[.8, { r: [.30, 1.58, .10], ro: [[.20, .95, -.20], [0, .15, -1], [.9, -.6, .1]], rf: 'open', sm: .9 }], [1.15, { r: [.36, 1.56, .08] }], [1.5, { r: [.28, 1.59, .10] }], [2.0, { r: 0, rf: 'loose' }], [2.8, { hy: -.30, sm: .45 }], [3.3, { hy: 0 }]], { as: 'leave' }),
  // Exactly half a step behind, on the toes, the nose nearly in your hair.
  follow2: go({ ...SG, dur: .84, stride: 1.34, reach: .345, strike: .06, push: .62, lift: .082, roll: .034, arm: 0, swing: 0, nod: .006, float: .12, knee: .960 }, 4, { ...S_FREE, H: [.20, 1.24, .22], HO: 'down', HF: 'dainty', bx: .30, hx: .06, y: -.034, sm: .9, low: .8 }, [[.6, { hz: .20, hy: .10 }], [1.4, { hz: .10, bl: .008, br: .008 }], [2.0, { bl: 0, br: .0035, hy: -.10, hz: -.18 }], [2.7, { hz: -.12 }], [3.2, { hz: .09, hy: 0 }]], { as: 'follow' }),
  // No style left: arms like windmills, looking back twice.
  flee3: go({ dur: .62, stride: 2.16, reach: .370, off: .41, flat: .07, rise: .18, strike: .12, push: 1.10, lift: .16, track: .060, toeOut: .12, yaw: .16, chest: .18, roll: .045, shift: .022, nod: .030, arm: .95, swing: .20, sink: .080, bob: .030, peak: .40, float: 0 }, 2, { ...S_FREE, y: 0, bx: .30, tx: .05, hx: -.10, le: 1.05, re: 1.05, lt: .30, rt: .32, HF: 'wide', sm: -.4, jaw: .12, lid: -.2, bl: .008, br: .008 }, [[.35, { hy: -.70 }], [.60, { hy: -.6 }], [.85, { hy: .1 }], [1.1, { hy: 0 }]], { fps: 26, as: 'flee' }),
  // Forefinger and thumb, a very small gap: only this much.
  beg4: loop(4.4, { r: [.110, 1.360, .400], ro: 'lift', rf: 'pinch', bx: .18, sm: .8, bl: .006, br: .006, hx: .04 }, [[.7, { ex: -.10, hz: .16 }], [1.2, { rf: [.05, .60, .20, .40, .62, .45, .70, .38, .55, .34, .50, .04] }], [1.7, { rf: 'pinch', hx: -.02 }], [2.3, { r: [.090, 1.240, .470], ro: 'beg', rf: 'open', hz: -.06, ex: 0 }], [3.2, { r: [.080, 1.255, .485] }], [3.9, { r: [.110, 1.360, .400], ro: 'lift', rf: 'pinch', hz: .09, hx: .04 }]], { hand: ['r', 1.26, .57], as: 'beg' }),
  // Turns out one empty pocket, then the other. A tragedy.
  beg5: loop(5.0, { ...S_FREE, bx: .16, l: [.190, .985, .100], lo: 'pocket', lf: 'pinch', r: [.190, .985, .100], ro: 'pocket', rf: 'pinch', bi: .4, bl: .006, br: .006, sm: .1 }, [[.7, { l: [.270, .960, .150], hx: .30, hy: .24 }], [1.4, { hx: 0, hy: 0, bl: .010, br: .010 }], [1.9, { l: [.190, .985, .100] }], [2.5, { r: [.270, .960, .150], hx: .30, hy: -.24 }], [3.1, { hx: -.02, hy: 0, hz: .18 }], [3.6, { H: [.200, 1.120, .400], HO: 'beg', HF: 'open', sm: .7 }], [4.4, { l: [.190, .985, .100], lo: 'pocket', lf: 'pinch', r: [.190, .985, .100], ro: 'pocket', rf: 'pinch', sm: .1, hz: .06 }]], { hand: ['r', 1.17, .50], as: 'beg2', touch: true }),
  // The hat comes off, upside down it is a plate; a shake, a look into it, and back on.
  hatOut: once(5.6, [[.45, { r: [.015, 1.886, -.010], ro: 'down', rf: 'cup', hx: .06 }], [.55, { hat: 'r' }, .06], [.95, { r: [.140, 1.930, .150], hx: 0, hz: 0 }], [1.60, { r: [.070, 1.150, .440], ro: 'beg', rf: 'cup', ...S_FREE, bx: .20, hx: .10, sm: .9 }], [2.00, { r: [.070, 1.190, .450] }], [2.18, { r: [.070, 1.140, .445] }], [2.36, { r: [.070, 1.190, .450] }], [2.54, { r: [.070, 1.150, .445] }], [2.95, { hx: .46 }], [3.45, { hx: -.02, bl: .008, br: .008, hz: .18 }], [4.15, { r: [.140, 1.920, .150], ro: 'down', bx: .10, hz: 0, bl: 0, br: .0035 }], [4.50, { r: [.015, 1.884, -.010] }], [4.62, { hat: 'home' }, .06], [4.90, { rf: 'loose' }], [5.25, { r: 0 }]], { hand: ['r', 1.17, .52], over: 0, touch: 'r' }),
  // The salesman: one hand draws it, the other one signs it.
  argue: loop(5.8, { ...S_FREE, bx: .16, H: [.24, 1.20, .30], HO: 'open', HF: 'open', sm: .5 }, [[.35, { jaw: .05, r: [.10, 1.32, .42], ro: 'begHigh', rf: 'dainty' }], [.65, { jaw: .01 }], [.95, { jaw: .06, r: [.30, 1.34, .40], ro: 'open' }], [1.25, { jaw: 0, hz: .16 }], [1.7, { l: [.34, 1.40, .26], hy: .26, jaw: .05, bl: .006, br: .006 }], [2.0, { jaw: .01 }], [2.4, { l: [.12, 1.24, .40], lo: 'beg', lf: 'flat', hy: 0, jaw: .05, bl: 0 }], [2.75, { r: [.040, 1.300, .420], ro: 'down', rf: 'point', jaw: 0, hx: .16 }], [3.05, { r: [-.050, 1.290, .440] }], [3.35, { r: [.030, 1.300, .425] }], [3.8, { hx: -.02, sm: 1, jaw: .04, H: [.28, 1.30, .32], HO: 'shrug', HF: 'open' }], [4.2, { jaw: 0, hz: -.08 }], [5.2, { H: [.24, 1.20, .30], HO: 'open', hz: .09, sm: .5 }]], { hand: ['r', 1.33, .56] }),
  // Checks an imaginary watch. Oh well. Some other time.
  reject2: once(2.8, [[.40, { bl: .007, br: .007, sm: .2 }], [.80, { l: [.030, 1.250, .300], lo: [[-1, 0, .10], [0, -.75, -.65], [.6, -.6, .3]], lf: 'loose', hx: .34, hy: .06 }], [1.40, { hx: .36 }], [1.75, { hx: -.06, sm: .8, l: [.26, 1.20, .30], lo: 'shrug', lf: 'open', hz: .18 }], [2.20, { hy: -.30, l: 0, lf: 'loose' }]], { as: 'reject' }),
  // A slow handclap, no smile at all.
  rage2: once(3.8, [[.40, { sm: 0, hz: 0, bi: -.32, bl: -.004, br: -.004, low: .8, lid: .16 }], [.95, { ...S_FREE, bx: .16, l: [.030, 1.250, .340], lo: [[-.25, .45, .85], [-.80, .30, -.20], [.7, -.9, 0]], lf: 'flat', r: [.120, 1.300, .330], ro: [[-.25, .50, .80], [-1, 0, -.2], [.7, -.9, 0]], rf: 'flat' }], ...[1.25, 1.75, 2.25].flatMap((t) => [[t, { r: [.026, 1.275, .345] }, .12], [t + .34, { r: [.125, 1.305, .330] }]]), [2.85, { H: [.16, 1.10, .28], sn: .5, hx: .08 }], [3.30, { H: 0, HF: 'loose', sn: 0, sm: .2 }]], { blinks: [], breath: .6, sway: .3, over: 0, fps: 24, as: 'rage', touch: true }),
  // Blows the whole idea off his palm.
  giveUp2: once(2.8, [[.50, { r: [.090, 1.390, .270], ro: 'beg', rf: 'flat', hx: .20, bx: .16 }], [.90, { jaw: .04, sm: 0, hx: .12 }], [1.10, { r: [.120, 1.400, .340], rf: 'open', jaw: .02 }, .20], [1.45, { r: [.30, 1.46, .32], ro: 'open', hx: -.18, hy: -.20, sm: .4, jaw: 0 }], [2.20, { r: 0, rf: 'loose', hx: 0 }]], { as: 'giveUp', touch: 'r' }),
  // Hand on the heart, three short nods, a wink.
  thanks2: once(2.6, [[.45, { l: [.030, 1.330, .215], lo: 'heart', lf: 'flat', sm: 1, low: .8 }], [.75, { hx: .16 }], [.95, { hx: .04 }], [1.15, { hx: .16 }], [1.45, { hx: 0, hz: .20, bl: .006 }], [1.70, { lid: .9 }, .10], [1.88, { lid: .06 }, .12], [2.20, { l: 0, lf: 'loose', hz: .09, bl: 0 }]], { blinks: [], as: 'thanks', touch: 'l' }),
  // Goes down like a man who has practised it, and comes up smiling.
  flinch3: once(1.7, [[.12, { ...S_FREE, y: -.20, bx: .42, hx: .30, lid: .9, H: [.120, 1.420, .260], HO: 'head', HF: 'open', lsh: .03, rsh: .03, sm: -.3 }, .12], [.50, { lid: -.2, hx: -.10 }], [.75, { ey: .4 }], [.95, { ey: -.3 }], [1.20, { H: 0, HF: 'loose', y: -.02, bx: .11, ey: 0, sm: .7, lsh: 0, rsh: 0, hx: 0 }]], { blinks: [], as: 'flinch', touch: true }),
  // Wheels: a leap like a dancer's, coat after him; bows to the car.
  jumpBack: once(1.8, [[.10, { ...S_FREE, z: -.14, y: -.09, bx: .22, hx: -.08, H: [.36, 1.40, .24], HO: 'stop', HF: 'wide', lid: -.35, bl: .010, br: .010, jaw: .10, sm: -.3 }, .10], [.24, { R: [.130, -.380, .36] }, .17], [.34, { L: [.110, -.200, .24], z: -.260, y: -.060 }, .20], [.66, { bx: .06, jaw: .02 }], [.92, { r: [.38, 1.24, .30], ro: 'shrug', rf: 'open', l: 0, lf: 'loose', bx: .32, hx: .24, sm: .8, bl: 0, br: .0035 }], [1.16, { R: SHADOW.base.R, z: -.080 }, .24], [1.38, { L: SHADOW.base.L, z: .010, y: -.020, bx: .11, hx: 0 }, .22], [1.55, { r: 0, rf: 'loose' }]], { blinks: [], over: 0, fps: 24 }),
  // Two fingers against the bonnet: easy, easy.
  handStop: once(2.4, [[.30, { ...S_FREE, r: [.130, 1.420, .520], ro: 'stop', rf: 'open', l: [.30, 1.18, .24], lo: 'down', lf: 'open', bx: .12, L: [.095, .150, .16] }, .28], [.75, { r: [.130, 1.390, .545], bl: .005, sm: .7 }], [1.20, { r: [.130, 1.420, .525], hz: .16 }], [1.65, { L: SHADOW.base.L, r: [.20, 1.30, .40], ro: 'open' }], [2.05, { H: 0, HF: 'loose', hz: .09, bl: 0 }]], { hand: ['r', 1.52, .57], fps: 22 }),
  // A spin that runs out of music.
  fall3: once(2.8, [[.14, { ...S_FREE, by: .42, ty: .14, hy: .40, hx: -.10, lid: -.3, sm: 0, jaw: .10, H: [.42, 1.40, .10], HO: 'open', HF: 'wide' }], [.40, { L: [.12, -.18, .5] }, .28], [.52, { hat: [-.10, 1.64, -.30, -.5, -.3, -.3] }, .18], [.70, { y: -.18, z: -.18, bx: -.02 }], [1.00, { hat: [-.40, .30, -1.00, -1.4, -.6, -.4] }, .46], [1.16, { hat: S_DEAD3.hat }, .16], [1.20, { y: -.58, z: -.29, tx: -.60, bx: .24, by: .08, ty: 0, hx: -.50, hy: 0, H: [.42, .46, -.44], HO: 'lie' }, .48], [1.56, { ...S_DEAD3, hat: S_DEAD3.hat, L: [.12, -.18, .5], R: SHADOW.base.R }, .34], [1.74, { R: S_DEAD3.R }, .48], [2.10, { L: S_DEAD3.L }, .50]], { to: S_DEAD3, ends: 'dead3', blinks: [], over: 0, fps: 24, as: 'fall', touch: true }),
  dead3: loop(1, S_DEAD3, [], { still: true, breath: 0, sway: 0, blinks: [], as: 'dead', touch: true }),
  sideL: shift(.84, { slide: .32, lift: .045 }, { ...S_FREE, bx: .13, hy: .12, le: .45, re: .50, lt: .16, rt: .16 }, [[.24, { x: .024, tz: .03 }], [.66, { x: -.018, tz: -.02 }]]),
  // Belly in, arms up, on his toes: excuse me, excuse me.
  squeezeL: shift(.94, { slide: .24, lift: .035 }, { ...S_FREE, bx: .02, by: -.10, hy: .50, H: [.130, 1.330, .180], HO: 'stop', HF: 'dainty', sm: .8, lsh: .02, rsh: .02, L: [.070, .030, .16], R: [.072, -.030, .16] }, [[.28, { x: .014, hx: .16 }], [.72, { x: -.010, hx: .02 }]], { touch: true }),
  backStep: go({ ...SG, dur: 1.06, stride: .86, reach: .235, off: .62, strike: .06, push: .40, lift: .050, yaw: .05, chest: .05, roll: .040, arm: .12, swing: .06 }, 2, { ...S_FREE, bx: .06, le: .40, re: .45 }, [[.7, { hy: -.80, by: -.14 }], [1.2, { hy: -.72 }], [1.6, { hy: 0, by: 0 }]], { back: true }),
  turnL: shift(.92, { turn: .85, lift: .040 }, { ...S_FREE, hy: .34, by: .12, ey: .15 }, [[.28, { x: .018 }], [.72, { x: -.012 }]]),
});
const SHADOW_BOTH = {
  spot2: ['spot', { as: 'spot' }], giveUp3: ['giveUp2', { as: 'giveUp' }], beg5R: ['beg5', { as: 'beg2' }],
  standR: ['stand', { as: 'stand' }], begR: ['beg', { as: 'beg' }], beg3R: ['beg3', { as: 'beg3' }], beg4R: ['beg4', { as: 'beg' }], approachR: ['approach', { as: 'approach' }], blockTurn: ['block', { as: 'block' }], rejectR: ['reject', { as: 'reject' }], leaveR: ['leave', { as: 'leave' }], walkR: ['walk2', { as: 'walk' }], argueR: ['argue', { as: 'argue' }],
  flinch2: ['flinch', { as: 'flinch' }], cower2: ['cower', { as: 'cower' }], flee2: ['flee', { as: 'flee' }], fall2: ['fall', { as: 'fall', ends: 'dead2' }], dead2: ['dead', { as: 'dead' }], brushDustR: ['brushDust', { as: 'brushDust' }], offerHandR: ['offerHand', { as: 'offerHand' }],
  walkSqueezeR: 'walkSqueezeL', sideR: 'sideL', squeezeR: 'squeezeL', turnR: 'turnL', glanceBackR: 'glanceBack', wallHandR: 'wallHand', jumpBackR: 'jumpBack',
};

// ═════════════════════════ DRESSING ═════════════════════════
/** Puts one person together. L.head runs in head units, L.body on the coat (skin already set), L.extra in model space. C carries what they all need. */
function figure(D, lod, L) {
  distant = lod > 0;
  const [seed, base, age, female = false] = L.who, who = someone(seed, { base, age, female }), F = { ...who.F, ...L.F }, rows = faceRows(D.skull, { w: who.w.map((x) => 1 + (x - 1) * .6), long: who.long * .8 }); // a face of their own, laid over the skull of this character
  who.brow.thick *= L.bushy ?? 1;
  const b = new Builder(), W = { ...D.W, face: faceSkin(D, curve(rows), F.lipW) }, skin = L.skin, form = L.form || D.coat, legW = D.legR / .0790;
  const H = { F, form: headForm(rows, F), brow: browLine(who, female), eye: who.eye, asym: who.asym, ears: L.ears, earS: L.earS || who.ears.s, tone: { skin, lip: mix(skin, PAL.oxblood, .30), brow: L.brow, iris: L.iris ?? PAL.umber, beard: L.stubble ?? .10, warm: L.warm ?? .30 } };
  const C = { b, D, W, H, lod, skin, form, S: wrap(form) };
  b.at({ y: D.headY, z: D.headZ, s: D.headS }, () => { buildHead(b, D, W, H, lod); L.head(C); });
  neck(b, D, W, skin, lod);
  b.skin = W.coat; shell(b, form, lod ? L.far : L.rows, lod, L.cloth, L.lining, { depth: L.depth ?? .22 }); b.skin = W.coat; L.body(C);
  if (L.seat) seat(b, D, W, L.trousers, lod);
  for (const [p, s] of SIDES) b.at({ sx: s }, () => {
    b.skin = W.arm(s); b.paint(L.sleeves ?? L.cloth); sleeve(b, D, lod, { inside: L.lining, ...L.arm });
    hand(b, D, W, s, lod, { skin, glove: L.gloves ? L.gloves[p] ?? null : null, own: L.hand });
    b.skin = W.leg(s); b.paint(L.trousers); trouser(b, D, lod, legW, mix(L.trousers, PAL.ink, .5)); const k = !lod && L.knees && L.knees[p]; if (k) { b.skin = W.leg(s); kneePatch(b, D, legW, ...k); }
    b.skin = W.shoe(s); shoe(b, D, lod, L.shoes[p]);
  });
  L.extra(C); return b;
}
/** The front edge of a coat: one half laid over the other. */
function placket({ b, S, lod }, y0, y1, { c = .014, w = .020, col, lift = .0055 }) { b.paint(col); strip(b, S, span(y1, y0, lod ? 4 : 12), () => [[c - w, -.003], [c - w, lift], [c + w, lift * .85], [c + w, -.003]]); }
const button = ({ b, S }, u, v, r, col) => { const p = onSurf(S, u, v, .0062); b.paint(col, { gloss: .22 }).ball({ r, x: p[0], y: p[1], z: p[2], sz: .55, seg: 9, rows: 4 }); };
const rect4 = (u, v, w, h, skew = 0) => [[u - w / 2, v - h], [u + w / 2, v - h + skew], [u + w / 2, v + skew], [u - w / 2, v]];
/** A pocket with too much in it, and its flap. */
function pocket({ b, S, lod }, u, v, w, h, col, { puff = .016, flapCol = col, flapH = .034 } = {}) {
  b.paint(col); patch(b, S, densify(rect4(u, v, w, h), lod ? .09 : .035), { off: .007, th: .013, bevel: .003, inner: lod ? [] : [.76, .40], puff }); if (lod) return;
  b.paint(flapCol); patch(b, S, densify(rect4(u, v + .012, w + .012, flapH, .003), .035), { off: .0165, th: .021, bevel: .003, inner: [.55], puff: .002 });
}
/** A mended place: a scrap of other cloth sewn on with long stitches. */
function mend({ b, S, lod }, u, v, w, h, col, thread) {
  if (lod) return; b.paint(col); patch(b, S, densify(rect4(u, v, w, h, .006), .03), { off: .0045, th: .007, bevel: .0016, inner: [.5] });
  b.paint(thread); for (let i = 0; i < 4; i++) { const x = u + (i / 3 - .5) * w * .78; for (const y of [v + .003, v - h + .003]) b.tube([onSurf(S, x - .002, y - .007, .0055), onSurf(S, x + .002, y + .007, .0055)], .0011, 4); }
}
/** Tape over a tear. */
const tapeOn = ({ b, S, lod }, u, v, l, turn) => { if (lod) return; const c = Math.cos(turn), n = Math.sin(turn), q = (x, y) => [u + x * c - y * n, v + x * n + y * c]; b.paint(PAL.steel, { gloss: .30, k: .88 }); patch(b, S, densify([q(-l / 2, -.017), q(l / 2, -.016), q(l / 2, .017), q(-l / 2, .016)], .03), { off: .0032, th: .006, bevel: .0008 }); };
/** Open neck of a coat: a V of shirt and two lapels over it. */
function lapels({ b, S, lod }, yb, yt, col, shirt, { w = 1, gap = .036 } = {}) {
  const st = lod ? .10 : .030; b.paint(shirt); patch(b, S, densify([[.004, yb], [gap + .012, yt], [-gap - .012, yt]], st), { off: .0030, th: .007, bevel: .001 });
  b.paint(col); const h = yt - yb; for (const s of [1, -1]) patch(b, S, densify([[s * .004, yb - .004], [s * gap, yt + .004], [s * (gap + .040 * w), yt - h * .06], [s * (gap + .036 * w), yt - h * .24], [s * (gap + .056 * w), yt - h * .30], [s * (gap + .012 * w), yb + h * .30]], st), { off: s > 0 ? .0095 : .0080, th: .013, bevel: .002, inner: lod ? [] : [.5], puff: .0015 });
}
const hang = ({ b, D, W }, bone, fn) => { const p = D.P[bone]; b.skin = W.bone(bone); b.at({ x: p[0], y: p[1], z: p[2] }, fn); };
/** Short hair as one cap over the skull: hairline high in front, low at the nape. */
function scalp({ b, W, H, lod }, { col, front = .172, back = .055, t = .0055, wave = .0012, freq = 11 }) {
  const n = lod ? 10 : 28, rows = lod ? [0, .4, .8, 1] : [0, .06, .22, .42, .62, .80, .92, 1];
  b.skin = W.bone('head'); b.paint(col, { gloss: .05 }).loft(rows.map((q, i) => flap(n, (j) => {
    const a = j / n * TAU, s = Math.sin(a), l = lerp(back, front, ss(-.55, .55, s)) - .022 * bell(s - .22, .16), p = H.form(a, lerp(l, .2355, q)), o = unit([p[0], (p[1] - .10) * .8, p[2] + .012]);
    return add(p, o, i === 0 ? -.003 : t * (i === 1 ? .7 : 1) + (i > 1 && i < rows.length - 1 ? wave * Math.cos(freq * a + 3 * q) : 0));
  })), { capStart: false, colorAt: lod ? null : (i, j) => (j % 4 === 1 ? mix(col, PAL.ink, .16) : null) });
}
/** A few strands on the forehead, from under a hood or scarf. */
function forelock({ b, W, H, lod }, { col, from = .200, to = .152, n = 6, w = .024, wide = .78 }) {
  if (lod) return; b.skin = W.bone('head');
  for (let i = 0; i < n; i++) { const q = i / (n - 1) * 2 - 1, a = HALF + q * wide, e = to + .008 * Math.sin(i * 2.7) - .006 * Math.abs(q), g = (v, o, da = 0) => { const p = H.form(a + da, v), u = unit([p[0], (p[1] - .12) * .5, p[2] + .012]); return add(p, u, o); }; b.paint(i % 3 === 1 ? mix(col, PAL.umber, .2) : col, { gloss: .04 }); lock(b, [g(from, .001), g(lerp(from, e, .4), .0055, .03), g(lerp(from, e, .75), .0060, .07), g(e, .0025, .10)], w, .0060, 5); }
}
/** Big soft curls that stand out below a hat. */
function curls({ b, W, H, lod }, { col, n = 26, r = .0165 }) {
  b.skin = W.bone('head'); if (lod) { n = 9; r *= 1.7; }
  for (let i = 0; i < n; i++) { const u = (i * .618034) % 1, a = PI + .28 + (PI - .56) * (i + .5) / n, v = lerp(.080, .160, u), p = H.form(a, v), o = unit([p[0], 0, p[2] + .012]), q = add(p, o, r * .42), k = r * (.82 + .34 * ((i * .381966) % 1)); b.paint(i % 3 ? col : mix(col, PAL.umber, .20), { gloss: .04 }).ball({ r: k, x: q[0], y: Math.min(q[1], v), z: q[2], sy: .92, seg: lod ? 5 : 8, rows: lod ? 3 : 5 }); }
}
/** The peak of a cap: a curved tongue with a top, an edge and an underside. */
function peak(b, lod, { rx, rz, z = 0, y = 0, len: l = .045, drop = .016, th = .005, from = .42 }) {
  const n = lod ? 5 : 12, row = (q, o) => flap(n + 1, (j) => { const a = from + (PI - 2 * from) * j / n, s = Math.sin(a), k = Math.max(0, (s - Math.sin(from)) / (1 - Math.sin(from))) ** .55; return [Math.cos(a) * (rx + .006 * q), y - drop * q * k - .10 * rz * s - o - .010 * Math.cos(a) ** 2 * q, z + s * rz + l * q * k]; });
  b.loft([row(-.12, 0), row(.35, 0), row(.75, 0), row(1, th * .3), row(1, th * .8), row(.7, th), row(-.12, th)], { closed: false });
}
/** Hair, two loose ends of it on their own bones, down to the shoulders. */
function longHair({ b, W, H, lod }, { col, to = -.055, n = 10 }) {
  if (lod) n = 4;
  for (let i = 0; i < n; i++) {
    const a = PI + .30 + (PI - .60) * (i + .5) / n, e = to + .022 * Math.sin(i * 2.3), g = (v, o) => { const p = H.form(a, Math.max(v, .045)), q = unit([p[0], 0, p[2] + .012]); return [p[0] + q[0] * o, Math.min(p[1], v), p[2] + q[2] * o]; };
    b.skin = W.bone(Math.cos(a) > 0 ? 'hairL' : 'hairR'); b.paint(i % 3 === 1 ? mix(col, PAL.ink, .2) : col, { gloss: .06 }); lock(b, [g(.165, .001), g(.115, .007), g(.050, .010), g(lerp(.03, e, .6), .010 + .004 * (i % 2)), g(e, .004)], lod ? .085 : .042, .0095, lod ? 3 : 7);
  }
}

// ───────────────────────── cartman: three men ─────────────────────────
const CM_ROWS = [.58, .65, .72, .79, .86, .93, .98, 1.03, 1.08, 1.12, 1.17, 1.22, 1.27, 1.32, 1.38, 1.425, 1.455, 1.48, 1.50], CM_FAR = [.58, .91, 1.10, 1.32, 1.425, 1.50];
/** What he fished out of the bin, standing upright round its own middle. */
const FINDS = [
  ({ b, lod }) => { // a tin with its lid still hanging on
    const n = lod ? 7 : 16; b.paint(PAL.steel, { gloss: .45 }).lathe([[.030, -.050], [.034, -.052], [.0345, -.047], [.033, -.044], [.033, .040], [.0345, .044], [.034, .048], [.031, .048], [.030, .030], [.0295, -.040]], n); b.paint(mix(PAL.oxblood, PAL.rust, .3)).lathe([[.0325, -.034], [.0338, -.033], [.0338, .024], [.0325, .025]], n);
    b.paint(PAL.steel, { gloss: .5 }); b.at({ x: .032, y: .050, rz: -.95 }, () => b.cyl({ r: .030, h: .0022, x: -.029, seg: n }));
  },
  ({ b, lod }) => { // an alarm clock without a glass; it stopped long ago
    const n = lod ? 8 : 20; b.paint(mix(PAL.bottle, PAL.copper, .35), { gloss: .35 }); b.at({ rx: HALF }, () => { b.lathe([[.030, -.020], [.038, -.018], [.041, -.010], [.041, .014], [.037, .019], [.034, .016], [.0005, .016]], n); b.paint(PAL.bone).cyl({ r: .0335, h: .0018, y: .0150, seg: n }); });
    if (lod) return;
    b.paint(PAL.ink); for (const [r, l] of [[.6, .020], [-1.9, .027]]) b.at({ z: .0178, rz: r }, () => b.box({ w: .0032, h: l, d: .0016, ch: .0005 })); b.at({ rx: HALF }, () => b.cyl({ r: .0035, h: .003, y: .0165, seg: 8 }));
    b.paint(PAL.ochre, { gloss: .45 }); for (const s of [1, -1]) { b.at({ x: s * .021, y: .042, rz: -s * .45 }, () => b.lathe([[.0005, .003], [.015, .001], [.0175, -.001], [.0155, .009], [.009, .015], [.0005, .017]], 12)); b.tube([[s * .020, -.030, 0], [s * .030, -.047, 0]], .0035, 6); } b.tube([[-.012, .044, 0], [-.012, .068, 0], [0, .074, 0], [.012, .068, 0], [.012, .044, 0]], .0026, 6);
  },
  ({ b, lod }) => { // a small radio with a bent aerial
    b.paint(mix(PAL.red, PAL.rust, .45), { gloss: .22 }).box({ w: .062, h: .104, d: .034, y: -.052, ch: lod ? 0 : .007 }); if (lod) return;
    b.paint(PAL.bone).box({ w: .050, h: .030, d: .004, y: .014, z: .0165, ch: .002 }); b.paint(PAL.ink); for (let i = 0; i < 5; i++) b.box({ w: .042, h: .0032, d: .003, y: -.042 + i * .0095, z: .0168, ch: .0008 }); b.paint(PAL.oxblood).box({ w: .0018, h: .024, d: .002, x: .008, y: .017, z: .0185 });
    b.paint(PAL.steel, { gloss: .5 }); b.at({ x: -.034, y: .026, rz: HALF }, () => b.cyl({ r: .009, h: .007, y: -.002, seg: 10, ch: .0015 })); b.tube([[.024, .048, -.010], [.028, .090, -.012], [.050, .132, -.016]], .0014, 5);
  },
];
const CARTMAN_SKINS = [mix(PAL.skinA, PAL.umber, .10), mix(PAL.skinA, PAL.umber, .42), mix(PAL.skinB, PAL.rust, .16)];
const HOODIE = coatForm([[.82, .206, .178, -.176, 2.3], [.86, .212, .186, -.180, 2.3], [.93, .211, .192, -.176, 2.35], [1.03, .206, .194, -.168, 2.4], [1.12, .203, .187, -.168, 2.5], [1.22, .207, .176, -.177, 2.5], [1.32, .213, .164, -.184, 2.6], [1.38, .213, .143, -.178, 2.5], [1.425, .197, .110, -.158, 2.4], [1.455, .162, .085, -.132, 2.3], [1.48, .117, .073, -.109, 2.2], [1.50, .081, .065, -.093, 2.1]], { hem: .82, hinge: CARTMAN.hipY, fold: .004, crumple: .0035, swing: .005 });
const LONGCOAT = coatForm([[.50, .246, .200, -.200, 2.3], [.58, .240, .198, -.196, 2.3], [.72, .232, .198, -.192, 2.3], [.86, .224, .202, -.184, 2.3], [.93, .218, .203, -.178, 2.35], [1.03, .210, .201, -.169, 2.4], [1.12, .206, .192, -.169, 2.5], [1.22, .210, .180, -.179, 2.5], [1.32, .217, .167, -.187, 2.6], [1.38, .217, .146, -.181, 2.5], [1.425, .200, .113, -.161, 2.4], [1.455, .165, .087, -.135, 2.3], [1.48, .119, .075, -.111, 2.2], [1.50, .083, .067, -.095, 2.1]], { hem: .50, hinge: CARTMAN.hipY, fold: .010, lean: 1.4, swing: .018, crumple: .0030 });

const CARTMAN_LOOKS = [
  (() => { // The parka that has been everywhere: rope round the belly, half his house in the pockets, a beard down to the zip.
    const cloth = mix(PAL.bottle, PAL.umber, .35), dark = mix(cloth, PAL.ink, .30), fur = mix(PAL.camel, PAL.bone, .30), hair = mix(PAL.steel, PAL.bone, .38), rope = mix(PAL.sand, PAL.bone, .25);
    return {
      who: [11, 'heavy', .75], skin: CARTMAN_SKINS[0], brow: mix(hair, PAL.umber, .28), bushy: 1.75, stubble: .20, warm: .42, iris: PAL.slate, earS: 1.1,
      rows: CM_ROWS, far: CM_FAR, cloth, lining: mix(PAL.rust, PAL.umber, .5), arm: { w: 1.24, end: .95, cuff: 1.04 }, trousers: mix(PAL.umber, PAL.soot, .5), knees: { l: [mix(PAL.denim, PAL.slate, .3), PAL.bone, -.2] }, gloves: { r: mix(PAL.oxblood, PAL.umber, .2) },
      shoes: { l: { leather: mix(PAL.umber, PAL.rust, .25), tape: PAL.steel, fat: 1.10 }, r: { leather: mix(PAL.soot, PAL.umber, .3), cap: PAL.umber, fat: 1.10 } },
      head(C) { const { b, W, H, lod } = C; beanie(b, W, lod, mix(PAL.rust, PAL.oxblood, .25), { tall: .010, slouch: .018 }); fringe(b, W, H, lod, { col: hair, from: .150, to: .042, n: 12, w: .038, out: .010 }); beard(b, W, H, lod, { drop: .145, wide: .060, thick: .018, col: hair, low: .004 }); moustache(b, W, H, lod, { col: mix(hair, PAL.bone, .25), w: .021, t: .0072 }); },
      body(C) {
        placket(C, .60, 1.40, { col: dark, w: .026 }); if (!C.lod) for (const y of [.80, .92, 1.14, 1.25, 1.36]) button(C, .014, y, .0085, PAL.umber);
        pocket(C, .125, .905, .120, .135, cloth, { puff: .026, flapCol: dark }); pocket(C, -.125, .900, .120, .135, cloth, { puff: .020, flapCol: dark }); pocket(C, .105, 1.285, .085, .080, cloth, { puff: .012, flapCol: dark });
        mend(C, -.115, 1.18, .075, .070, mix(PAL.ochre, PAL.umber, .35), PAL.bone); tapeOn(C, -.105, .69, .11, .35); belt(C.b, C.form, 1.035, C.lod, { col: rope, r: .0085, knot: .035, ends: .19 });
      },
      extra(C) {
        const { b, W, lod } = C; b.skin = W.chest; b.paint(fur); coil(b, lod, { rx: .078, rz: .074, cz: -.018, lump: .17, rows: [[1.452, .072, .030, .040, 1, cloth, .034], [1.486, .060, .032, .046, 0, fur, .030]] });
        hang(C, 'bagL', () => carrier(b, lod, { w: .175, h: .27, col: mix(PAL.bone, PAL.steel, .30), seed: 1 })); hang(C, 'bagR', () => carrier(b, lod, { w: .150, h: .22, col: mix(PAL.oxblood, PAL.red, .35), seed: 3 })); hang(C, 'find', () => FINDS[0](C));
      },
    };
  })(),
  (() => { // Once a fine overcoat. Fur cap with the flaps down, a moustache like a broom, a brick scarf.
    const cloth = mix(PAL.umber, PAL.camel, .30), dark = mix(cloth, PAL.ink, .32), fur = mix(PAL.bone, PAL.camel, .35), hair = mix(PAL.soot, PAL.steel, .30), scarf = mix(PAL.brick, PAL.rust, .2), hat = mix(PAL.slate, PAL.navy, .3);
    return {
      who: [23, 'aquiline', .60], hand: { fat: 1.06, bone: .5 }, skin: CARTMAN_SKINS[1], brow: hair, bushy: 1.6, stubble: .36, warm: .18, iris: PAL.hairA, ears: false,
      form: LONGCOAT, rows: [.50, .54, ...CM_ROWS], far: [.50, .91, 1.10, 1.32, 1.425, 1.50], depth: .26, cloth, lining: mix(PAL.oxblood, PAL.umber, .45), arm: { w: 1.20, end: .97, roll: mix(cloth, PAL.camel, .4) }, trousers: mix(PAL.slate, PAL.soot, .55), gloves: { l: mix(PAL.slate, PAL.steel, .3), r: null },
      shoes: { l: { leather: mix(PAL.oxblood, PAL.umber, .5), cap: PAL.umber, fat: 1.06 }, r: { leather: mix(PAL.oxblood, PAL.umber, .5), tape: PAL.steel, fat: 1.06 } },
      head(C) {
        const { b, W, H, lod } = C, n = lod ? 10 : 30; moustache(b, W, H, lod, { col: hair, w: .028, t: .0100, end: [.044, .030] }); fringe(b, W, H, lod, { col: hair, from: .140, to: .055, n: 9, w: .036, out: .006 });
        b.skin = W.bone('head'); b.paint(hat); hatRings(b, [[.150, .074, .096], [.140, .086, .110], [.166, .092, .116], [.214, .088, .110], [.242, .070, .088], [.255, .034, .042], [.258, .004, .005]], n, { tilt: .17 });
        b.paint(fur); hatRings(b, [[.140, .084, .108], [.134, .100, .126, -.004, 1], [.146, .110, .138, -.004, 1], [.172, .109, .136, -.004, 1], [.188, .099, .124, -.004, 1], [.186, .084, .106]], n, { tilt: .17, rib: lod ? 0 : .022, cap: false });
        for (const [bone, s] of [['flapL', 1], ['flapR', -1]]) { b.skin = W.bone(bone); b.at({ sx: s }, () => { const m = lod ? 6 : 12, R = [[.158, .034, .0880], [.130, .041, .0925], [.095, .043, .0955], [.060, .037, .0945], [.034, .022, .0905], [.026, .008, .0880]]; b.paint(hat).loft(R.map(([y, z, x]) => ring({ x: x + .004, y, z: -.014, rx: .0065, rz: z, n: m }))); b.paint(fur).loft(R.map(([y, z, x], i) => ring({ x: x - .004, y: y - .002, z: -.014, rx: .0085, rz: z + .006 + (lod ? 0 : .0015 * (i % 2)), n: m }))); }); }
      },
      body(C) {
        placket(C, .53, 1.36, { col: dark, w: .024 }); lapels(C, 1.20, 1.43, dark, mix(PAL.steel, PAL.bone, .3), { w: 1.15 }); if (!C.lod) for (const [y, u] of [[1.13, .062], [1.13, -.045], [1.00, .062], [1.00, -.045], [.87, .062]]) button(C, u, y, .0100, PAL.hairA);
        pocket(C, .128, .905, .115, .120, cloth, { puff: .018, flapCol: dark }); pocket(C, -.128, .905, .115, .120, cloth, { puff: .030, flapCol: dark }); mend(C, .120, .74, .080, .075, mix(PAL.slate, PAL.steel, .2), PAL.sand); tapeOn(C, -.200, 1.06, .09, -.5);
      },
      extra(C) {
        const { b, W, lod } = C; b.skin = W.chest; coil(b, lod, { rx: .076, rz: .070, cz: -.012, rows: [[1.462, .040, .027, .036, 0, scarf, .030], [1.498, .030, .024, .030, 2, mix(scarf, PAL.umber, .22), .026]] });
        b.skin = W.bone('scarf'); b.paint(scarf); tail(b, .045, [[1.425, .028, .146], [1.375, .036, .166], [1.30, .040, .186], [1.21, .042, .200], [1.12, .044, .212], [1.07, .046, .217]].slice(lod ? 1 : 0), .010, .05);
        hang(C, 'bagL', () => carrier(b, lod, { w: .165, h: .25, col: mix(PAL.ink, PAL.navy, .4), seed: 2 })); hang(C, 'find', () => FINDS[1](C));
      },
    };
  })(),
  (() => { // Hood up, a quilted vest that lost its colour, a red beard, denim with other denim on the knees.
    const cloth = mix(PAL.steel, PAL.slate, .45), vest = mix(PAL.ochre, PAL.rust, .42), dark = mix(vest, PAL.umber, .42), hair = mix(PAL.rust, PAL.hairB, .45);
    const quilt = (a, y) => { const q = Math.abs(Math.sin((y - .90) * PI / .078)), p = HOODIE(a, y), o = .013 + .013 * q ** .6 * ss(1.50, 1.40, y); return [p[0] + Math.cos(a) * o, p[1], p[2] + Math.sin(a) * o]; };
    return {
      who: [37, 'strong', .40], skin: CARTMAN_SKINS[2], brow: mix(hair, PAL.umber, .2), bushy: 1.35, stubble: .16, warm: .55, iris: PAL.copper, ears: false,
      form: HOODIE, rows: [.82, .835, .86, ...CM_ROWS.slice(5)], far: [.82, .93, 1.10, 1.32, 1.425, 1.50], depth: .12, cloth, lining: mix(cloth, PAL.ink, .45), arm: { w: 1.13, end: .98, cuff: .94 }, trousers: mix(PAL.denim, PAL.slate, .25), seat: true, knees: { l: [mix(PAL.denim, PAL.navy, .5), PAL.bone, .1], r: [mix(PAL.denim, PAL.steel, .4), PAL.ochre, -.15] },
      gloves: { l: mix(PAL.ochre, PAL.umber, .2), r: mix(PAL.bottle, PAL.umber, .15) }, shoes: { l: { leather: PAL.bone, sole: PAL.granite, tape: PAL.steel, fat: 1.08 }, r: { leather: mix(PAL.bone, PAL.slate, .35), sole: PAL.granite, tape: mix(PAL.steel, PAL.ink, .2), cap: PAL.slate, fat: 1.08 } },
      head(C) {
        const { b, D, W, H, lod } = C; forelock(C, { col: hair, from: .212, to: .156, n: 7, w: .026 }); b.skin = W.bone('head'); hood(b, D, lod, { front: .34, back: -2.0, R: [[-2.0, .112], [-1.3, .148], [-.6, .216], [0, .252], [.34, .243]], wide: .104, th: .011, col: cloth, lining: mix(cloth, PAL.ink, .5) });
        beard(b, W, H, lod, { drop: .080, wide: .056, thick: .015, col: hair, low: .002 }); moustache(b, W, H, lod, { col: mix(hair, PAL.ochre, .15), w: .018 });
      },
      body(C) {
        const { b, lod } = C, V = { b, lod, S: wrap(quilt) }; shell(b, quilt, lod ? [.90, 1.05, 1.25, 1.40, 1.475] : [.90, ...span(.9195, 1.446, 27), 1.465, 1.48], lod, vest, mix(PAL.slate, PAL.ink, .4), { depth: .10, n: lod ? 14 : 30 });
        placket(V, .905, 1.45, { col: dark, w: .013, c: 0, lift: .0070 }); pocket(V, .120, 1.055, .095, .110, vest, { puff: .020, flapCol: dark }); pocket(V, -.120, 1.055, .095, .110, vest, { puff: .012, flapCol: dark }); tapeOn(V, .115, 1.30, .095, .25);
        if (!lod) { b.paint(PAL.bone); for (const s of [1, -1]) b.tube([1.455, 1.42, 1.385, 1.34, 1.29 + s * .015].map((y, i) => onSurf(V.S, s * (.030 + .003 * (i % 2)), y, .0050)), .0035, 6); }
      },
      extra(C) {
        const { b, W, lod } = C; b.skin = W.chest; coil(b, lod, { rx: .076, rz: .070, cz: -.018, lump: .08, rows: [[1.478, .040, .030, .030, 0, cloth, .036]] });
        hang(C, 'bagR', () => carrier(b, lod, { w: .160, h: .25, col: mix(PAL.glassBlue, PAL.steel, .4), seed: 5 })); hang(C, 'find', () => FINDS[2](C));
      },
    };
  })(),
];

// ───────────────────────── cupper: three old people ─────────────────────────
const CP_ROWS = [.60, .64, .68, .72, .755, .80, .84, .88, .92, .965, 1.01, 1.05, 1.09, 1.12, 1.15, 1.19, 1.215, 1.24], CP_FAR = [.60, .76, .92, 1.09, 1.17, 1.24];
const CAPE = curve([[.76, .306, .186, .236], [.86, .298, .180, .224], [.95, .286, .172, .212], [1.05, .268, .158, .200], [1.12, .252, .142, .188], [1.17, .234, .122, .172], [1.195, .204, .104, .152], [1.215, .152, .084, .128], [1.232, .098, .068, .106]]);
/** The blanket: a horseshoe of thick wool from the neck down over arms and back, open in front, with stripes near its lower edge. */
function blanket({ b, W, lod }, { col, stripe, thin: fine = stripe, lining }) {
  const m = lod ? 9 : 26, rows = lod ? [.76, .762, .92, 1.06, 1.17, 1.230, 1.232] : [.76, .7615, .792, .7935, .820, .8215, .834, .8355, .862, .8635, .90, .95, 1.0, 1.05, 1.09, 1.12, 1.15, 1.17, 1.19, 1.205, 1.220, 1.2305, 1.232], last = rows.length - 1;
  const at = (t, y, o) => { const gap = lerp(.82, .36, ss(.76, 1.20, y)), a = HALF + gap + (TAU - 2 * gap) * t, [w, zf, zb] = CAPE(y), low = ss(1.17, .78, y), f = low * (.011 * Math.cos(9 * a + .7) + .007 * Math.cos(5 * a + y * 6)) - o, c = Math.cos(a), s = Math.sin(a); return [c * (w + f), y - .014 * low * Math.cos(2 * a + 1), -.004 + s * ((s > 0 ? zf : zb) + f)]; };
  b.skin = W.cape; b.paint(col).loft(rows.map((y, i) => { const o = i === 0 || i === last ? .006 : 0, q = i === 0 || i === last ? .0062 : .012; return [...flap(m + 1, (j) => at(j / m, y, o)), ...flap(m + 1, (j) => at(1 - j / m, y, q))]; }), { capStart: false, capEnd: false, colorAt: (i, j) => (j > m ? lining : lod ? null : i > 2 && i < 5 || i > 6 && i < 9 ? stripe : i === 5 || i === 6 ? fine : null) });
}
/** The paper cup: dented, soft at the rim, a little money at the bottom. */
function cup({ b, lod }, col, band) {
  const n = lod ? 5 : 18, dent = (R) => R.map(([r, y]) => flap(n, (j) => { const a = j / n * TAU, k = 1 - .10 * bell(Math.cos(a - 2.2) - 1, .30) * ss(-.04, .04, y) + .02 * Math.cos(3 * a) * ss(0, .05, y); return [Math.cos(a) * r * k, y, Math.sin(a) * r * k]; }));
  b.paint(col).loft(dent([[.0005, -.045], [.0275, -.047], [.0295, -.047], [.0305, -.044], [.0400, .046], [.0420, .0485], [.0405, .0510], [.0375, .0490], [.0355, .036], [.0315, -.014], [.0005, -.015]])); b.paint(band).loft(dent([[.0322, -.024], [.0336, -.0235], [.0378, .018], [.0366, .0185]]), { capStart: false, capEnd: false });
  if (!lod) for (const [x, z, y, t, c] of [[.010, .004, -.0125, .10, PAL.copper], [-.012, .006, -.0118, -.16, PAL.steel], [0, -.013, -.0100, .22, PAL.ochre], [.004, .012, -.0080, -.30, PAL.steel]]) { b.paint(c, { gloss: .5 }); b.at({ x, y, z, rz: t, rx: t * .7 }, () => b.cyl({ r: .0088, h: .0018, seg: 10 })); }
}
const CUPPER_SKINS = [mix(PAL.skinB, PAL.rust, .12), mix(PAL.skinA, PAL.umber, .38), mix(PAL.skinA, PAL.bone, .10)];

const CUPPER_LOOKS = [
  (() => { // An old woman in a knotted headscarf, a striped blanket, men's shoes.
    const scarf = mix(PAL.oxblood, PAL.brick, .4), wool = mix(PAL.sand, PAL.bone, .45), hair = mix(PAL.bone, PAL.steel, .35), coat = mix(PAL.slate, PAL.navy, .25);
    return {
      who: [41, 'soft', .90, true], skin: CUPPER_SKINS[0], brow: hair, bushy: .7, stubble: 0, warm: .50, iris: PAL.slate, ears: false,
      rows: CP_ROWS, far: CP_FAR, cloth: coat, lining: mix(PAL.umber, PAL.soot, .4), arm: { w: .88, end: .92, cuff: 1.08 }, trousers: mix(PAL.umber, PAL.soot, .3), gloves: { l: mix(PAL.steel, PAL.slate, .4), r: mix(PAL.oxblood, PAL.umber, .35) }, shoes: { l: { leather: mix(PAL.umber, PAL.ink, .3), tape: PAL.steel, fat: 1.12 }, r: { leather: mix(PAL.umber, PAL.ink, .3), cap: PAL.umber, fat: 1.12 } },
      head(C) {
        const { b, D, W, H, lod } = C; forelock(C, { col: hair, from: .208, to: .158 });
        b.skin = W.bone('head'); hood(b, D, lod, { front: .30, back: -2.05, R: [[-2.05, .098], [-1.3, .134], [-.6, .196], [0, .232], [.30, .230]], wide: .0885, py: .020, th: .006, fold: .0025, col: scarf, lining: mix(scarf, PAL.ink, .45) });
        b.skin = W.face; b.paint(scarf); for (const s of [1, -1]) b.loft([[.087, .045, -.012, .026], [.082, .018, .004, .024], [.055, -.006, .030, .018], [.022, -.016, .054, .012], [.004, -.017, .061, .009]].map(([x, y, z, w]) => flap(lod ? 4 : 8, (j) => { const a = j / (lod ? 4 : 8) * TAU; return [s * (x + Math.cos(a) * .006), y + Math.sin(a) * w * .55, z + Math.sin(a) * w * .85]; })));
        b.ball({ r: .0135, y: -.018, z: .064, sx: 1.15, sy: .9, seg: lod ? 6 : 11, rows: lod ? 3 : 7 }); if (!lod) for (const [x, l, k] of [[.020, .058, 1], [-.016, .048, -1]]) b.loft([[0, .006], [.35, .015], [.8, .019], [1, .010]].map(([t, w]) => ring({ x: x * t * 1.3, y: -.022 - l * t, z: .068 + .010 * t, rx: w, rz: .0045 + .001 * k * t, n: 7 })));
        if (!lod) { b.skin = W.bone('head'); b.paint(mix(scarf, PAL.bone, .55)); for (let i = 0; i < 15; i++) { const k = -1.5 + (i % 5) * .38, t = .55 + Math.floor(i / 5) * 1.0 + (i % 2) * .22, r = curve([[-2.05, .098], [-1.3, .134], [-.6, .196], [0, .232], [.30, .230]])(k)[0], h = r * Math.sin(t) ** .82 + .0012, w = spow(Math.cos(t), .80) * .0885 * (1 + .10 * Math.sin(t)); b.ball({ r: .0042, x: w * 1.012, y: .020 + h * Math.cos(k), z: -.018 + h * Math.sin(k), seg: 6, rows: 4 }); } }
      },
      body(C) { placket(C, .63, 1.17, { col: mix(coat, PAL.ink, .3), w: .018 }); if (!C.lod) for (const y of [.80, .90, 1.00, 1.10]) button(C, .014, y, .0085, PAL.bone); pocket(C, .088, .845, .080, .085, coat, { puff: .016 }); belt(C.b, C.form, .925, C.lod, { col: mix(PAL.ochre, PAL.umber, .4), flatH: .013, knot: -.030, ends: .13 }); },
      extra(C) { const { b, W, lod } = C; blanket(C, { col: wool, stripe: mix(PAL.brick, PAL.oxblood, .3), thin: PAL.umber, lining: mix(wool, PAL.umber, .42) }); b.skin = W.chest; coil(b, lod, { rx: .066, rz: .058, cz: -.016, lump: .14, rows: [[1.212, .030, .023, .034, 1, mix(wool, PAL.umber, .10), .025]] }); hang(C, 'bagL', () => carrier(b, lod, { w: .130, h: .20, col: mix(PAL.copper, PAL.bone, .35), seed: 4 })); hang(C, 'cup', () => cup(C, PAL.paint, mix(PAL.bottle, PAL.copper, .3))); },
    };
  })(),
  (() => { // An old man: white beard, navy cap pulled over the ears, a scarf, a dark plaid.
    const hair = mix(PAL.white, PAL.steel, .14), wool = mix(PAL.bottle, PAL.slate, .35), coat = mix(PAL.umber, PAL.rust, .22), scarf = mix(PAL.ochre, PAL.umber, .22);
    return {
      who: [53, 'long', .95], hand: { fat: .98, bone: .9 }, skin: CUPPER_SKINS[1], brow: hair, bushy: 1.5, stubble: .10, warm: .16, iris: PAL.hairA, earS: 1.15,
      rows: CP_ROWS, far: CP_FAR, cloth: coat, lining: mix(PAL.slate, PAL.ink, .4), arm: { w: .92, end: .93, cuff: 1.04 }, trousers: mix(PAL.slate, PAL.steel, .15), knees: { r: [mix(PAL.umber, PAL.sand, .3), PAL.bone, .1] }, gloves: { l: mix(PAL.umber, PAL.camel, .35), r: null }, shoes: { l: { leather: mix(PAL.slate, PAL.ink, .4), fat: 1.14, cap: PAL.slate }, r: { leather: mix(PAL.umber, PAL.rust, .2), tape: PAL.steel, fat: 1.14 } },
      head(C) { const { b, W, H, lod } = C; beanie(b, W, lod, mix(PAL.navy, PAL.slate, .15), { tall: -.008, y: -.004 }); fringe(b, W, H, lod, { col: hair, from: .140, to: .058, n: 10, w: .034, out: .008 }); beard(b, W, H, lod, { drop: .110, wide: .050, thick: .014, col: hair, low: .002 }); moustache(b, W, H, lod, { col: mix(hair, PAL.ochre, .10), w: .018, end: [.034, .034] }); },
      body(C) { placket(C, .63, 1.17, { col: mix(coat, PAL.ink, .3), w: .018 }); if (!C.lod) for (const [y, c] of [[.80, PAL.umber], [.92, PAL.bone], [1.04, PAL.umber]]) button(C, .014, y, .0090, c); pocket(C, -.088, .850, .080, .085, coat, { puff: .020 }); mend(C, .090, .755, .065, .060, mix(PAL.denim, PAL.steel, .3), PAL.bone); belt(C.b, C.form, .930, C.lod, { col: mix(PAL.sand, PAL.bone, .2), r: .0070, knot: .030, ends: .15 }); },
      extra(C) {
        const { b, W, lod } = C; blanket(C, { col: wool, stripe: mix(PAL.camel, PAL.bone, .2), thin: PAL.oxblood, lining: mix(wool, PAL.ink, .40) }); b.skin = W.chest; coil(b, lod, { rx: .062, rz: .056, cz: -.012, rows: [[1.205, .030, .022, .030, 0, scarf, .024], [1.232, .020, .019, .026, 2, mix(scarf, PAL.umber, .2), .020]] });
        b.skin = W.bone('scarf'); b.paint(scarf); tail(b, .030, [[1.175, .022, .112], [1.140, .028, .128], [1.07, .032, .140], [1.01, .034, .148], [.965, .035, .152]].slice(lod ? 1 : 0), .008, .06); hang(C, 'cup', () => cup(C, mix(PAL.bone, PAL.sand, .15), PAL.oxblood));
      },
    };
  })(),
  (() => { // Only a nose and a pair of mended glasses under a blanket worn as a hood over a wool hat.
    const wool = mix(PAL.steel, PAL.navy, .42), coat = mix(PAL.brick, PAL.umber, .30), hat = mix(PAL.ochre, PAL.camel, .3), hair = mix(PAL.umber, PAL.steel, .55);
    return {
      who: [67, 'round', .80], skin: CUPPER_SKINS[2], brow: hair, bushy: 1.05, stubble: .30, warm: .40, iris: PAL.umber, ears: false,
      rows: CP_ROWS, far: CP_FAR, cloth: coat, lining: mix(PAL.umber, PAL.ink, .3), arm: { w: .90, end: .92, cuff: 1.02, roll: mix(coat, PAL.bone, .25) }, trousers: mix(PAL.bottle, PAL.umber, .45), knees: { l: [mix(PAL.slate, PAL.steel, .3), PAL.sand, 0] }, gloves: { l: mix(PAL.rust, PAL.umber, .2), r: mix(PAL.navy, PAL.slate, .3) }, shoes: { l: { leather: mix(PAL.steel, PAL.slate, .4), sole: PAL.granite, tape: PAL.bone, fat: 1.15 }, r: { leather: mix(PAL.steel, PAL.slate, .4), sole: PAL.granite, tape: PAL.steel, fat: 1.15 } },
      head(C) {
        const { b, D, W, H, lod } = C; beanie(b, W, lod, hat, { tall: -.010, y: -.002 }); b.skin = W.bone('head'); hood(b, D, lod, { front: .16, back: -2.05, R: [[-2.05, .126], [-1.3, .172], [-.6, .232], [0, .262], [.16, .262]], wide: .1200, py: .010, th: .010, fold: .005, col: wool, lining: mix(wool, PAL.ink, .40) });
        const face = frontOf(H.form), z = face(EYE[0], EYE[1])[2] + .0125, frame = mix(PAL.umber, PAL.ink, .5), n = lod ? 6 : 16; b.skin = W.bone('head'); b.paint(frame, { gloss: .25 });
        for (const s of [1, -1]) { b.tube(flap(n + 1, (i) => { const a = i / n * TAU; return [s * (EYE[0] + .0015 + Math.cos(a) * .0205), EYE[1] - .001 + Math.sin(a) * .0165, z - .004 * Math.max(0, Math.cos(a))]; }), .0021, lod ? 3 : 6, { capStart: false, capEnd: false }); b.tube([[s * .053, EYE[1] + .003, z - .004], [s * .078, EYE[1] + .004, z - .040], [s * .082, EYE[1] + .002, -.010]], .0019, lod ? 3 : 5); }
        b.paint(PAL.bone).box({ w: .0165, h: .0085, d: .0066, y: EYE[1] - .003, z: z + .0005, ch: .0018 }); if (!lod) { b.at({ x: .0560, y: EYE[1] - .0005, z: z - .009, ry: 1.0 }, () => b.box({ w: .011, h: .0068, d: .0062, ch: .0014 })); }
      },
      body(C) { placket(C, .63, 1.17, { col: mix(coat, PAL.ink, .28), w: .018 }); if (!C.lod) for (const y of [.79, .90, 1.01, 1.12]) button(C, .014, y, .0085, PAL.ochre); pocket(C, .088, .845, .080, .085, coat, { puff: .014 }); pocket(C, -.088, .845, .080, .085, coat, { puff: .022 }); tapeOn(C, .070, .70, .08, .3); },
      extra(C) { const { b, W, lod } = C; blanket(C, { col: wool, stripe: PAL.cream, thin: mix(PAL.brick, PAL.rust, .3), lining: mix(wool, PAL.ink, .34) }); b.skin = W.chest; coil(b, lod, { rx: .070, rz: .062, cz: -.018, lump: .16, rows: [[1.214, .034, .027, .040, .5, mix(wool, PAL.ink, .08), .030]] }); hang(C, 'bagL', () => carrier(b, lod, { w: .125, h: .19, col: mix(PAL.ochre, PAL.bone, .35), seed: 6 })); hang(C, 'cup', () => cup(C, mix(PAL.bone, PAL.camel, .25), PAL.navy)); },
    };
  })(),
];

// ───────────────────────── shadow: three charmers ─────────────────────────
const SH_ROWS = [.58, .65, .72, .79, .86, .92, .97, 1.02, 1.07, 1.115, 1.16, 1.21, 1.26, 1.31, 1.36, 1.43, 1.48, 1.515, 1.54, 1.56], SH_FAR = [.58, .97, 1.13, 1.36, 1.47, 1.56];
const JACKET = coatForm([[.985, .158, .119, -.131, 2.3], [.993, .161, .122, -.134, 2.3], [1.03, .160, .121, -.133, 2.3], [1.08, .153, .117, -.127, 2.35], ...SHADOW_ROWS.slice(5)], { hem: .985, hinge: 1.03, fold: .001, swing: .003, crumple: .0025 });
const BLAZER = coatForm([[.76, .208, .152, -.168, 2.3], [.86, .200, .146, -.158, 2.3], [.97, .186, .138, -.148, 2.3], [1.07, .172, .130, -.136, 2.35], [1.16, .168, .126, -.132, 2.4], [1.26, .173, .128, -.138, 2.5], [1.36, .185, .128, -.144, 2.5], [1.43, .193, .117, -.141, 2.5], [1.48, .188, .098, -.127, 2.4], [1.515, .158, .078, -.107, 2.3], [1.54, .115, .063, -.091, 2.2], [1.56, .081, .056, -.081, 2.1]], { hem: .76, hinge: SHADOW.hipY, fold: .006, swing: .010, crumple: .0035 });
/** A hat stands on its own brim round its own origin, so that it can come off, be bowed with, and roll away. */
const HATS = {
  porkpie({ b, lod }, col, band) {
    const n = lod ? 9 : 30, R = [[.046, .0005, .0007, 0], [.042, .070, .095, 0], [.002, .0765, .1015, 0], [-.002, .084, .109, 0], [-.004, .116, .142, 0], [.000, .1195, .1455, 0], [.004, .116, .142, 0], [.006, .086, .112, 0], [.012, .0815, .1070, 0], [.050, .0800, .1050, 0], [.086, .0790, .1035, 0], [.095, .0740, .0980, 0], [.096, .0660, .0890, 0], [.088, .0570, .0790, 0], [.086, .0050, .0060, 0]]; b.paint(col, { gloss: .05 }); hatRings(b, lod ? thin(R) : R, n, { tilt: -.05 }); if (lod) return;
    b.paint(band); hatRings(b, [[.008, .0800, .1055, 0], [.009, .0840, .1095, 0], [.030, .0830, .1085, 0], [.031, .0790, .1045, 0]], n, { tilt: -.05, cap: false }); b.paint(PAL.ochre); b.at({ x: .083, y: .014, z: .012, rz: -.28, rx: -.35 }, () => b.loft([[0, .0015, .003], [.016, .0024, .008], [.042, .0022, .010], [.064, .0010, .003]].map(([y, rx, rz]) => ring({ y, rx, rz, n: 7 })))); // a feather
  },
  flat({ b, lod }, col, seam) {
    const n = lod ? 9 : 28, R = [[.046, .0005, .0007, 0], [.040, .070, .095, 0], [-.002, .0765, .1015, 0], [-.005, .0810, .1060, 0], [.004, .0850, .1110, .001], [.022, .0950, .1220, .004], [.044, .0985, .1290, .008], [.064, .0920, .1220, .009], [.080, .0720, .0980, .006], [.087, .0360, .0500, .002], [.088, .0040, .0050, 0]]; b.paint(col); hatRings(b, lod ? thin(R) : R, n, { tilt: -.10 }); b.paint(mix(col, PAL.ink, .22)); peak(b, lod, { rx: .080, rz: .1055, y: .004, len: .050, drop: .010 }); if (lod) return;
    b.paint(seam); b.ball({ r: .0085, y: .0895, sy: .55, seg: 10, rows: 5 });
  },
  bowler({ b, lod }, col, band) {
    const n = lod ? 9 : 30, curl = (y, rx, rz, up) => flap(n, (j) => { const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a); return [c * rx, y + up * c * c - .05 * s * rz, s * rz]; });
    const R = [curl(.046, .010, .014, 0), curl(.042, .070, .095, 0), curl(.002, .0765, .1015, 0), curl(-.002, .084, .109, 0), curl(.000, .108, .134, .010), curl(.008, .1160, .1420, .016), curl(.014, .1150, .1410, .017), curl(.012, .1090, .1350, .013), curl(.006, .086, .112, .002), curl(.012, .0820, .1075, 0), curl(.050, .0815, .1060, 0), curl(.078, .0750, .0985, 0), curl(.098, .0560, .0750, 0), curl(.107, .0300, .0400, 0), curl(.109, .0030, .0040, 0)]; b.paint(col, { gloss: .10 }).loft(lod ? thin(R) : R); if (lod) return;
    b.paint(band); hatRings(b, [[.008, .0805, .1060, 0], [.009, .0850, .1105, 0], [.027, .0845, .1095, 0], [.028, .0800, .1050, 0]], n, { tilt: -.05, cap: false });
  },
};
/** Three things to keep in the air. */
const BALLS = [
  ({ b, lod }, i) => { b.paint(i ? mix(PAL.oxblood, PAL.red, .45) : mix(PAL.bottle, PAL.ochre, .45), { gloss: .28 }).loft([[.004, -.027], [.018, -.031], [.030, -.018], [.035, .002], [.031, .020], [.018, .029], [.006, .025], [.0005, .022]].slice(0, 8).map(([r, y]) => ring({ y, rx: r, n: lod ? 7 : 14 }))); if (!lod) b.paint(PAL.umber).tube([[0, .020, 0], [.002, .032, 0], [.006, .040, .001]], .0016, 5); }, // apples
  ({ b, lod }, i) => { b.paint(mix(PAL.ochre, PAL.rust, .35 + i * .12), { gloss: .16 }).ball({ r: .034, sy: .95, seg: lod ? 7 : 15, rows: lod ? 4 : 9 }); if (!lod) b.paint(PAL.bottle).ball({ r: .005, y: .032, sy: .4, seg: 7, rows: 3 }); }, // oranges
  ({ b, lod }, i) => { const c = [mix(PAL.steel, PAL.bone, .4), PAL.brick, mix(PAL.denim, PAL.steel, .2)][i]; b.paint(c).ball({ r: .034, sx: 1.06, seg: lod ? 7 : 14, rows: lod ? 4 : 8 }); if (!lod) b.paint(mix(c, PAL.ink, .28)).at({ rz: .5, rx: .3 * i }, () => b.lathe([[.0330, -.007], [.0370, -.005], [.0375, .004], [.0330, .007]], 14)); }, // rolled socks
];
const SHADOW_SKINS = [mix(PAL.skinA, PAL.umber, .15), mix(PAL.skinB, PAL.rust, .06), mix(PAL.skinA, PAL.umber, .50)];
const shadowThings = (C, kind, hat, ...cols) => { hang(C, 'hat', () => C.b.at({ s: 1.06 }, () => HATS[hat](C, ...cols))); ['ba', 'bb', 'bc'].forEach((n, i) => hang(C, n, () => (C.lod ? C.b.paint([mix(PAL.oxblood, PAL.red, .4), mix(PAL.ochre, PAL.rust, .45), mix(PAL.steel, PAL.bone, .3)][kind]).ball({ r: .034, seg: 5, rows: 3 }) : BALLS[kind](C, i)))); };

const SHADOW_LOOKS = [
  (() => { // The long plum coat, the little hat, the ochre scarf thrown over: he dressed for this.
    const cloth = mix(mix(PAL.oxblood, PAL.umber, .30), PAL.navy, .16), dark = mix(cloth, PAL.ink, .34), hair = mix(PAL.hairA, PAL.ink, .2), scarf = mix(PAL.ochre, PAL.rust, .14);
    return {
      who: [71, 'narrow', .30], skin: SHADOW_SKINS[0], brow: hair, bushy: .90, stubble: .30, warm: .26, iris: PAL.copper,
      rows: SH_ROWS, far: SH_FAR, depth: .26, cloth, lining: mix(PAL.ochre, PAL.umber, .45), arm: { w: 1.03, end: .955, roll: mix(cloth, PAL.oxblood, .5) }, trousers: mix(PAL.soot, PAL.slate, .2), gloves: { l: mix(PAL.soot, PAL.umber, .3), r: null }, shoes: { l: { leather: mix(PAL.umber, PAL.oxblood, .35), gloss: .26, fat: .94 }, r: { leather: mix(PAL.umber, PAL.oxblood, .35), gloss: .26, tape: PAL.steel, fat: .94 } },
      head(C) { const { b, W, H, lod } = C; scalp(C, { col: hair, front: .176, back: .062 }); beard(b, W, H, lod, { drop: .030, wide: .022, thick: .0045, col: hair, low: .018 }); moustache(b, W, H, lod, { col: hair, w: .0095, t: .0036, end: [.034, .043] }); if (!lod) { b.skin = W.bone('head'); b.paint(PAL.ochre, { gloss: .5 }); const p = H.form(0, .082); b.tube(flap(9, (i) => { const a = i / 8 * TAU; return [p[0] + .009, .078 + Math.cos(a) * .0062, -.004 + Math.sin(a) * .0062]; }), .0012, 5, { capStart: false, capEnd: false }); } },
      body(C) { placket(C, .61, 1.30, { col: dark, w: .020 }); lapels(C, 1.24, 1.50, dark, mix(PAL.bone, PAL.steel, .25), { w: .95, gap: .030 }); if (!C.lod) for (const [y, u] of [[1.19, .050], [1.19, -.034], [1.08, .048], [1.08, -.032], [.97, .046]]) button(C, u, y, .0088, PAL.ochre); pocket(C, .098, .955, .090, .100, cloth, { puff: .008, flapCol: dark }); pocket(C, -.098, .955, .090, .100, cloth, { puff: .014, flapCol: dark }); mend(C, .105, .78, .070, .080, mix(PAL.bottle, PAL.slate, .3), PAL.ochre); },
      extra(C) {
        const { b, W, lod } = C; b.skin = W.chest; coil(b, lod, { rx: .066, rz: .060, cz: -.010, rows: [[1.522, .030, .021, .032, 0, scarf, .024], [1.550, .021, .018, .028, 2, mix(scarf, PAL.umber, .2), .020]] });
        b.skin = W.bone('scarf'); b.paint(scarf); tail(b, .052, [[1.490, .022, .100], [1.450, .028, .127], [1.37, .032, .141], [1.27, .034, .139], [1.17, .036, .134], [1.12, .038, .134]].slice(lod ? 1 : 0), .008, .03); b.skin = W.bone('scarf2'); b.paint(mix(scarf, PAL.umber, .14)); tail(b, -.030, [[1.485, .022, .102], [1.445, .026, .128], [1.38, .030, .141], [1.30, .032, .140]].slice(lod ? 1 : 0), .008, -.05); shadowThings(C, 0, 'porkpie', mix(PAL.soot, PAL.navy, .2), PAL.oxblood);
      },
    };
  })(),
  (() => { // Denim jacket too short in the sleeve, waistcoat, long hair, a red tie doing the work of a belt.
    const cloth = mix(PAL.denim, PAL.steel, .22), dark = mix(PAL.denim, PAL.navy, .45), hair = mix(PAL.hairB, PAL.umber, .25), vest = mix(PAL.umber, PAL.ochre, .22), tie = mix(PAL.red, PAL.oxblood, .30);
    return {
      who: [83, 'oval', .20], hand: { fat: 1, bone: .25 }, skin: SHADOW_SKINS[1], brow: hair, bushy: .75, stubble: .20, warm: .42, iris: PAL.glassBlue, ears: false,
      form: JACKET, rows: [.985, .993, 1.03, ...SH_ROWS.slice(8)], far: [.985, 1.13, 1.36, 1.47, 1.56], depth: .08, cloth, lining: mix(PAL.bone, PAL.camel, .4), arm: { w: .98, end: .90, roll: dark }, trousers: mix(PAL.umber, PAL.camel, .18), seat: true, knees: { r: [mix(PAL.bottle, PAL.steel, .3), PAL.bone, .15] }, gloves: { l: null, r: mix(PAL.slate, PAL.ink, .3) },
      shoes: { l: { leather: mix(PAL.red, PAL.oxblood, .5), sole: PAL.bone, cap: PAL.bone }, r: { leather: mix(PAL.navy, PAL.slate, .3), sole: PAL.bone, cap: PAL.bone, tape: PAL.steel } },
      head(C) { const { b, W, H, lod } = C; scalp(C, { col: hair, front: .172, back: .070 }); longHair(C, { col: hair }); moustache(b, W, H, lod, { col: hair, w: .012, t: .0044, end: [.037, .037] }); },
      body(C) {
        const { b, S, lod } = C, st = lod ? .10 : .035; b.paint(vest); patch(b, S, densify([[-.052, .990], [.052, .990], [.062, 1.20], [.058, 1.50], [-.058, 1.50], [-.062, 1.20]], st), { off: .0042, th: .008, bevel: .0015 }); b.paint(PAL.bone); patch(b, S, densify([[.002, 1.26], [.044, 1.515], [-.044, 1.515]], st), { off: .0072, th: .008, bevel: .001 });
        b.paint(dark); for (const s of [1, -1]) { strip(b, S, span(1.44, .992, lod ? 3 : 9), (v) => { const c = s * lerp(.056, .070, ss(1.0, 1.4, v)); return [[c - .013, .001], [c - .013, .0100], [c + .013, .0095], [c + .013, .001]]; }); patch(b, S, densify([[s * .050, 1.43], [s * .044, 1.53], [s * .080, 1.505], [s * .108, 1.43], [s * .090, 1.41]], st), { off: .0130, th: .015, bevel: .002 }); }
        if (!lod) { for (const y of [1.02, 1.08, 1.14, 1.20]) button({ b, S }, .002, y, .0085, PAL.ochre); for (const y of [1.01, 1.11, 1.21, 1.30, 1.38]) { const p = onSurf(S, .064, y, .0105); b.paint(PAL.copper, { gloss: .5 }).ball({ r: .0065, x: p[0], y: p[1], z: p[2], sz: .5, seg: 8, rows: 4 }); } } pocket(C, .118, 1.33, .070, .075, cloth, { puff: .010, flapCol: dark }); pocket(C, -.118, 1.33, .070, .075, cloth, { puff: .004, flapCol: dark });
      },
      extra(C) {
        const { b, D, W, lod } = C, waist = (a, y) => { const c = Math.cos(a), s = Math.sin(a); return [spow(c, .87) * .1465, y, -.008 + spow(s, .87) * (s > 0 ? .104 : .106)]; }; b.skin = W.bone('root'); belt(b, waist, .945, lod, { col: tie, flatH: .017, knot: .045, ends: .012 }); // the trousers' own waist, below the short jacket
        const p = D.P.tieB; b.skin = W.bone('tieB'); b.paint(tie); b.loft([[p[1] - .036, .009], [p[1] - .08, .019], [p[1] - .21, .029], [p[1] - .30, .035], [p[1] - .345, .002]].map(([y, w], i) => ring({ x: p[0], y, z: .110 + .004 * i, rx: w, rz: .0042, n: lod ? 5 : 9 }))); b.skin = W.chest; coil(b, lod, { rx: .064, rz: .056, cz: -.012, lump: .05, rows: [[1.545, .022, .013, .034, 0, dark, .022]] }); shadowThings(C, 1, 'flat', mix(PAL.umber, PAL.camel, .45), PAL.umber);
      },
    };
  })(),
  (() => { // A camel blazer made for a bigger man, sleeves pushed up, a bowler, grey curls, a pencil moustache.
    const cloth = mix(PAL.camel, PAL.umber, .10), dark = mix(cloth, PAL.umber, .38), hair = mix(PAL.steel, PAL.bone, .22), shirt = mix(PAL.bottle, PAL.copper, .22);
    return {
      who: [97, 'gentle', .70], skin: SHADOW_SKINS[2], brow: mix(hair, PAL.soot, .45), bushy: 1.05, stubble: .08, warm: .14, iris: PAL.hairA, earS: 1.05,
      form: BLAZER, rows: [.76, .775, .81, ...SH_ROWS.slice(4)], far: [.76, .97, 1.13, 1.36, 1.47, 1.56], depth: .14, cloth, lining: mix(PAL.oxblood, PAL.rust, .3), arm: { w: 1.10, end: .74, roll: mix(PAL.oxblood, PAL.rust, .3) }, trousers: mix(PAL.slate, PAL.navy, .35), seat: true, gloves: null, shoes: { l: { leather: mix(PAL.bone, PAL.camel, .35), sole: PAL.umber, cap: PAL.umber, gloss: .2 }, r: { leather: mix(PAL.bone, PAL.camel, .35), sole: PAL.umber, cap: PAL.umber, gloss: .2, tape: PAL.steel } },
      head(C) { const { b, W, H, lod } = C; scalp(C, { col: hair, front: .186, back: .072, t: .0050, wave: .0020 }); curls(C, { col: hair }); moustache(b, W, H, lod, { col: mix(hair, PAL.soot, .5), w: .0065, t: .0030, end: [.034, .0455] }); },
      body(C) { placket(C, .79, 1.22, { col: dark, w: .017 }); lapels(C, 1.14, 1.49, dark, shirt, { w: 1.10, gap: .034 }); if (!C.lod) for (const y of [.98, 1.08]) button(C, .014, y, .0095, PAL.umber); pocket(C, .118, .950, .105, .100, cloth, { puff: .010, flapCol: dark }); pocket(C, -.118, .950, .105, .100, cloth, { puff: .022, flapCol: dark }); if (!C.lod) { C.b.paint(PAL.oxblood); patch(C.b, C.S, [[.092, 1.315], [.130, 1.318], [.137, 1.352], [.121, 1.340], [.110, 1.362], [.098, 1.338]], { off: .008, th: .010, bevel: .0014, puff: .003 }); } mend(C, -.120, 1.14, .070, .075, mix(PAL.slate, PAL.steel, .3), PAL.bone); },
      extra(C) {
        const { b, D, W, lod } = C; for (const [p, s] of SIDES) b.at({ sx: s }, () => { const L = len(sub(D.elbow, D.shoulder)) + len(sub(D.wrist, D.elbow)); b.skin = W.arm(s); b.paint(shirt); sweep(b, [[.66, .034, .037], [.74, .035, .038], [.82, .034, .037], [.90, .0335, .036], [.925, .034, .0365], [.965, .033, .0355], [.966, .024, .029]].map(([t, rx, rz]) => ({ ...armAt(D, L * t), rx, rz })), lod ? 6 : 12, { capStart: false, capEnd: false }); });
        b.skin = W.chest; b.paint(shirt); coil(b, lod, { rx: .056, rz: .050, cz: -.010, lump: .04, rows: [[1.553, .018, .011, .030, 0, shirt, .020]] }); shadowThings(C, 2, 'bowler', mix(PAL.bottle, PAL.ink, .55), PAL.ochre);
      },
    };
  })(),
];

// ═════════════════════════ THE CART ═════════════════════════
// Origin on the ground under its middle, +z the way it rolls, handle bar at z -.47 and 1.02 high. The wheel at the back on the left is the bad one.
function buildCart(lod = 0) {
  distant = lod > 0;
  const b = new Builder(), chrome = mix(PAL.steel, PAL.slate, .22), k3 = lod ? 3 : 7, fine = { capStart: false, capEnd: false };
  /** A point of the basket wall: f = height 0..1, u = -1 right .. 1 left, v = -1 back .. 1 front. It narrows and rises toward the front. */
  const P = (f, u, v) => { const q = (v + 1) / 2; return [u * lerp(.215, .272, f) * lerp(1, .82, q), lerp(lerp(.48, .56, q), lerp(.98, .94, q), f), lerp(lerp(-.26, -.30, f), lerp(.35, .43, f), q)]; };
  const wire = (pts, r = .0028) => b.tube(pts, r, 3, fine);
  // Frame: one bent tube per side from the handle down, along the ground and up to the nose; two struts; the rack underneath.
  b.paint(chrome, { gloss: .45 });
  for (const s of [1, -1]) {
    b.tube([[s * .250, 1.02, -.470], [s * .262, 1.005, -.425], [s * .272, .965, -.330], [s * .262, .70, -.300], [s * .250, .30, -.285], [s * .246, .165, -.250], [s * .230, .150, -.15], [s * .180, .158, .33], [s * .172, .200, .385], [s * .178, .545, .350]], .0115, k3);
    if (!lod) b.tube([[s * .252, .33, -.285], [s * .215, .475, -.10]], .008, 6);
  }
  const nx = lod ? 3 : 9; for (let i = 0; i < nx; i++) { const q = i / (nx - 1), z = lerp(-.24, .34, q), w = lerp(.244, .180, q); b.tube([[-w, .152, z], [w, .152, z]], lod ? .006 : .0038, lod ? 3 : 5, fine); }
  // Wheels: forks, tyres, hubs. The bad one stands crooked and has lost half its tyre.
  for (const [x, z, bad] of [[.240, -.235, 1], [-.240, -.235, 0], [.176, .335, 0], [-.176, .335, 0]]) b.at({ x, y: .150, z, ry: bad ? .62 : 0, rz: bad ? .20 : 0 }, () => {
    b.paint(PAL.steel, { gloss: .4, k: .75 }); if (!lod) b.cyl({ r: .013, h: .030, y: -.026, seg: 9 }); for (const s of [1, -1]) b.loft([[-.018, .016, .000], [-.050, .013, -.012], [-.098, .010, -.022]].map(([y, d, dz]) => ring({ x: s * .0185, y, z: dz, rx: .0025, rz: d, n: lod ? 4 : 8 }))); if (!lod) b.box({ w: .042, h: .006, d: .032, y: -.024, ch: .0015 });
    b.at({ y: -.090, z: -.022, rz: HALF }, () => { const n = lod ? 9 : 20, r = bad ? .055 : .060; b.paint(PAL.ink, { gloss: .10 }).loft([[.040, -.012], [r - .004, -.013], [r, -.008], [r, .008], [r - .004, .013], [.040, .012]].map(([q, y]) => flap(n, (j) => { const a = j / n * TAU, k = q * (bad && q > .05 ? 1 - .10 * bell(a - 2, .8) : 1); return [Math.cos(a) * k, y, Math.sin(a) * k]; }))); b.paint(PAL.granite, { gloss: .2 }).lathe([[.0005, -.0145], [.034, -.0145], [.038, -.0125], [.038, .0125], [.034, .0145], [.0005, .0145]], n); });
  });
  // Basket.
  b.paint(chrome, { gloss: .5 });
  for (const f of lod ? [0, .5, 1] : [0, .14, .28, .42, .56, .70, .85, 1]) { const edge = f === 0 || f === 1; b.tube([P(f, -1, -1), P(f, -1, 1), P(f, 1, 1), P(f, 1, -1), ...(f >= .5 || lod ? [P(f, -1, -1)] : [])], edge ? .0060 : lod ? .0045 : .0028, edge && !lod ? 6 : 3, fine); }
  for (const s of [1, -1]) for (let i = 0, n = lod ? 5 : 22; i <= n; i++) { const v = -1 + 2 * i / n; wire([P(0, s, v), P(1, s, v)], lod ? .0040 : .0028); }
  for (let i = 1, n = lod ? 4 : 14; i < n; i++) { const u = -1 + 2 * i / n; wire([P(.50, u, -1), P(1, u, -1)], lod ? .0040 : .0028); wire([P(0, u, -1), P(0, u, 1), P(1, u, 1)], lod ? .0040 : .0028); }
  if (!lod) for (let i = 0; i < 12; i++) { const v = -1 + 2 * i / 12; wire([P(0, -1, v), P(0, 1, v)]); }
  // Handle: worn red plastic, wrapped in cloth where his left hand goes.
  b.at({ y: 1.02, z: -.47, rz: HALF }, () => { b.paint(mix(PAL.oxblood, PAL.red, .35), { gloss: .22 }).cyl({ r: .0165, h: .520, y: -.260, seg: lod ? 6 : 14, ch: .004 }); if (!lod) { b.paint(mix(PAL.sand, PAL.umber, .2)); b.loft(span(-.245, -.120, 14).map((y, i) => ring({ y, rx: i % 2 ? .0215 : .0192, n: 12 }))); } });

  // The load, from heavy to light, everything leaning on something else.
  const sack = (o, r, col, gloss, seed, tall = 1) => b.at(o, () => {
    const n = lod ? 8 : 18, R = [[.45, 0], [.84, .05], [1, .28], [1.03, .52], [.93, .80], [.66, 1.02], [.30, 1.14], [.15, 1.20], [.27, 1.32], [.20, 1.40]], T = lod ? [0, 2, 4, 6, 7, 9].map((i) => R[i]) : R;
    b.paint(col, { gloss }).loft(T.map(([w, y], i) => flap(n, (j) => { const a = j / n * TAU, k = w < .5 && y > 1 ? 1 + .22 * Math.cos(a * (n > 9 ? 6 : 4)) : 1 + .055 * Math.cos(3 * a + seed + i) + .035 * Math.cos(7 * a - seed * 2 + i * 1.7); return [Math.cos(a) * r * w * k, y * r * tall, Math.sin(a) * r * w * k * .94]; })));
  });
  const black = PAL.ink, navy = mix(PAL.ink, PAL.navy, .55), pale = mix(PAL.bone, PAL.steel, .38), box = mix(PAL.camel, PAL.sand, .4);
  sack({ x: -.030, y: .550, z: .175, ry: .4 }, .162, black, .34, 1, 1.05); sack({ x: .045, y: .505, z: -.105, ry: 1.7 }, .178, navy, .30, 2.4); sack({ x: .055, y: .830, z: .205, ry: 2.6, rz: -.14 }, .158, pale, .20, 4.1, 1.05); sack({ x: -.070, y: .800, z: -.040, ry: .9, rz: .10 }, .170, black, .36, 5.3, 1.02);
  // A rolled blanket across the top, tied twice.
  b.at({ x: .015, y: 1.090, z: -.165, ry: .10, rz: HALF }, () => {
    const n = lod ? 8 : 18, L = .27, wool = mix(PAL.denim, PAL.slate, .35); b.paint(wool).loft([[.070, -L], [.092, -L + .006], [.098, -L + .05], [.088, -.13], [.099, 0], [.087, .13], [.098, L - .05], [.092, L - .006], [.070, L]].map(([r, y]) => ring({ y, rx: r, rz: r * .92, n })), { colorAt: (i) => (i === 2 || i === 6 ? PAL.cream : null) });
    if (lod) return; b.paint(mix(PAL.sand, PAL.bone, .2)); for (const y of [-.13, .13]) b.lathe([[.084, y - .008], [.0925, y - .006], [.0925, y + .006], [.084, y + .008]], 18);
    b.paint(mix(wool, PAL.ink, .3)); for (const s of [1, -1]) b.tube(flap(18, (i) => { const a = i * .85, r = .010 + .0035 * i; return [Math.cos(a) * r, s * (L + .0015), Math.sin(a) * r * .92]; }), .0028, 4);
  });
  // Flattened boxes, blank, tied to the right side.
  b.at({ x: -.284, y: .545, z: .030, ry: HALF, rx: -.055 }, () => { for (let i = 0; i < (lod ? 2 : 4); i++) { b.paint(i % 2 ? box : PAL.camel, { k: 1 - i * .06 }).box({ w: .56 - (i * 5 % 3) * .045, h: .52 - (i * 7 % 3) * .040, d: .010, x: (i % 3 - 1) * .014, z: -i * .0135, ch: lod ? 0 : .002 }); } if (!lod) { b.paint(mix(PAL.sand, PAL.bone, .4)); for (const x of [-.14, .15]) b.box({ w: .010, h: .535, d: .060, x, y: -.006, z: -.020, ch: .002 }); } });
  // A furled umbrella stuck down the front corner.
  b.at({ x: .165, y: .60, z: .300, rz: -.10, rx: -.06 }, () => { const n = lod ? 5 : 10, cloth = mix(PAL.bottle, PAL.slate, .2); b.paint(PAL.umber, { gloss: .2 }).tube([[0, 0, 0], [0, .70, 0]], .0055, lod ? 4 : 7); b.paint(cloth).loft([[.010, .10], [.024, .16], [.032, .30], [.030, .42], [.020, .50], [.010, .54]].map(([r, y], i) => flap(n, (j) => { const a = j / n * TAU + i * .35, k = j % 2 ? 1 : .72; return [Math.cos(a) * r * k, y, Math.sin(a) * r * k]; }))); b.paint(PAL.umber, { gloss: .25 }).tube([[0, .69, 0], [.002, .725, 0], [.020, .748, 0], [.040, .738, 0], [.044, .712, 0]], .0085, lod ? 4 : 8); });
  // A standard lamp that was too good to leave: turned foot, crooked shade.
  b.at({ x: .060, y: 1.015, z: .085, rz: -.13, rx: .10 }, () => { const n = lod ? 7 : 18; b.paint(mix(PAL.copper, PAL.bottle, .3), { gloss: .35 }).lathe([[.044, 0], [.046, .010], [.030, .022], [.016, .040], [.034, .080], [.038, .110], [.022, .150], [.009, .170], [.009, .240], [.0005, .242]], n); b.at({ y: .215, rz: -.12 }, () => b.paint(mix(PAL.bone, PAL.ochre, .22)).loft([[.110, 0], [.113, .003], [.066, .146], [.063, .147], [.062, .143], [.107, .002]].map(([r, y]) => ring({ y, rx: r, n })), fine)); if (!lod) b.paint(PAL.bone, { gloss: .3 }).ball({ r: .022, y: .270, seg: 10, rows: 7 }); });
  // A small sack in the front corner with tins jammed round its neck, a bottle standing at the back; a folded coat over the rim.
  sack({ x: -.122, y: .690, z: .262, ry: 1.2 }, .088, mix(PAL.umber, PAL.camel, .4), .08, 2.9);
  if (!lod) {
    for (const [x, y, z, rz, rx, c] of [[-.182, .792, .290, .5, .3, PAL.steel], [-.090, .806, .335, 1.2, -.2, mix(PAL.rust, PAL.steel, .4)], [-.178, .790, .188, -.2, .9, mix(PAL.copper, PAL.steel, .5)]]) b.at({ x, y, z, rz, rx }, () => { b.paint(c, { gloss: .42 }).lathe([[.027, -.044], [.0310, -.046], [.0315, -.042], [.0300, -.040], [.0300, .040], [.0315, .042], [.0310, .046], [.027, .044]], 14); });
    b.at({ x: .178, y: .487, z: -.222, rz: -.06 }, () => { b.paint(mix(PAL.bottle, PAL.copper, .25), { gloss: .5 }).lathe([[.026, 0], [.030, .004], [.030, .130], [.024, .160], [.0110, .190], [.0105, .235], [.0130, .238], [.0130, .250], [.0005, .251]], 14); });
  }
  b.paint(mix(PAL.brick, PAL.rust, .3)); b.loft([[.205, .990, 0], [.262, 1.002, .004], [.288, .978, 0], [.296, .90, -.006], [.298, .80, .004], [.302, .70, -.002], [.300, .665, .003]].map(([x, y, w], i) => [...flap(lod ? 4 : 9, (j) => { const u = j / (lod ? 3 : 8); return [x + .006 * Math.sin(u * 14 + i * .5) + w, y - .018 * u * (i > 3 ? 1 : 0), lerp(-.205, .045 + .012 * i, u)]; }), ...flap(lod ? 4 : 9, (j) => { const u = 1 - j / (lod ? 3 : 8); return [x + .011 + .006 * Math.sin(u * 14 + i * .5) + w, y + (i < 3 ? .010 : 0) - .018 * u * (i > 3 ? 1 : 0), lerp(-.205, .045 + .012 * i, u)]; })]));
  // Bags hung wherever there was still a wire: on the front left, on the handle, and a holdall on the rack.
  b.at({ x: .292, y: .865, z: .235, ry: .3 }, () => carrier(b, lod, { w: .150, h: .26, col: mix(PAL.ochre, PAL.bone, .30), seed: 1.5 })); b.at({ x: -.262, y: .930, z: -.335, ry: 1.1 }, () => carrier(b, lod, { w: .150, h: .29, col: mix(PAL.copper, PAL.steel, .4), seed: 3.2 }));
  b.at({ y: .156, z: .045 }, () => { const n = lod ? 9 : 20, bag = mix(PAL.oxblood, PAL.umber, .4); b.paint(bag).loft([[.135, .200, 0], [.158, .225, .015], [.165, .232, .080], [.150, .215, .150], [.105, .180, .195], [.040, .150, .205]].map(([rx, rz, y]) => ring({ y, rx, rz, n, pow: 3 }))); if (!lod) { b.paint(PAL.sand); for (const z of [-.085, .085]) b.tube([[-.166, .060, z], [-.152, .150, z], [-.095, .204, z], [0, .213, z], [.095, .204, z], [.152, .150, z], [.166, .060, z]], .0065, 6); } });
  return b;
}
export const CART = { build: buildCart, length: .95, width: .72, height: 1.40, gripHeight: BAR_Y, gripZ: BAR_BACK, gripHalf: .19, ahead: CART_Z };

// ═════════════════════════ WHAT OTHERS IMPORT ═════════════════════════
/** Three looks on one skeleton and one set of performances, so the crowd bakes them once. body = how wide they stand; radius = how far any part reaches from the chest, which the crowd uses for culling (lying down is the longest). */
const cast = (D, table, looks, height, body, mirrored) => { const clips = both(makeClips(D, table), mirrored); return looks.map((L) => ({ bones: D.bones, build: (lod) => figure(D, lod, L), stride: clips.walk.stride, clips, cap: 4, height, body, radius: height + .35 })); };
export const STRAYS_B = { cartman: cast(CARTMAN, CARTMAN_CLIPS, CARTMAN_LOOKS, 1.74, .34, CARTMAN_BOTH), cupper: cast(CUPPER, CUPPER_CLIPS, CUPPER_LOOKS, 1.40, .27, {}), shadow: cast(SHADOW, SHADOW_CLIPS, SHADOW_LOOKS, 1.86, .27, SHADOW_BOTH) };

/** reach = metres from the middle of his feet to the palm (or as far as his body gets) at its closest to you. */
const sign = ([{ clips }], list) => list.map(([clip, role, reach]) => ({ clip, role, once: !!clips[clip].once, dur: clips[clip].dur, reach }));
export const SIGNATURE = {
  cartman: sign(STRAYS_B.cartman, [['idle4', 'idle', .20], ['idle5', 'idle', .20], ['glanceBack', 'idle', .20], ['glanceBackR', 'idle', .20], ['argue', 'pester', .72], ['digBin', 'idle', .55], ['tieBag', 'idle', .20], ['holdUp', 'idle', .38], ['offer', 'pester', .69], ['shakeCan', 'pester', .64], ['shoveCart', 'pester', .60], ['kickWheel', 'pester', .50], ['guardPile', 'pester', .20], ['lunge', 'startle', .28]]),
  cupper: sign(STRAYS_B.cupper, [['idle4', 'idle', .20], ['idle5', 'idle', .20], ['idle6', 'idle', .20], ['glanceBack', 'idle', .20], ['glanceBackR', 'idle', .20], ['argue', 'pester', .40], ['sit', 'idle', .10], ['sitShake', 'idle', .21], ['sitReach', 'pester', .28], ['sitBow', 'pester', .13], ['sitCold', 'idle', .10], ['sitCount', 'idle', .12], ['sitDown', 'idle', .30], ['getUp', 'idle', .36], ['tugSleeve', 'pester', .49], ['cling', 'pester', .28], ['blowHands', 'idle', .30], ['countCoins', 'exit', .34]]),
  shadow: sign(STRAYS_B.shadow, [['idle4', 'idle', .20], ['idle5', 'idle', .28], ['yawn', 'idle', .20], ['glanceBack', 'idle', .20], ['glanceBackR', 'idle', .20], ['hatOut', 'pester', .52], ['argue', 'pester', .56], ['juggle', 'idle', .43], ['hatBow', 'exit', .30], ['offerHand', 'pester', .57], ['shakeHold', 'pester', .55], ['keepGrip', 'pester', .48], ['letGo', 'exit', .32], ['brushDust', 'pester', .54], ['fixCollar', 'pester', .52], ['pointShoe', 'pester', .47], ['hush', 'pester', .30], ['popUp', 'startle', .34], ['peekL', 'startle', .20], ['peekR', 'startle', .20], ['blockL', 'pester', .30], ['blockR', 'pester', .30], ['backOff', 'exit', .29], ['copyWalk', 'pester', .10]]),
};
