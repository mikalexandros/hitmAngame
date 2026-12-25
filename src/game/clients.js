// THE CLIENTS. Six people who come down to the bunker, modelled and acted in code. Nobody speaks: everything is said with
// weight, hands and eyes. Model space: soles on y = 0, facing +z, +x is their left.
//
// Staging. Every clip happens round one spot, the actor's own position:
//   - table: its near edge runs along x at z = SPACE.edge, its top is at y = SPACE.table;
//   - chair: seat top at y = SPACE.seat, middle of the seat at z = SPACE.chair (behind the actor), facing +z like the actor.
//   - enter, leave and pace carry their own steps: `travel` on the clip says where the body starts and ends round that spot.
//   - turnAway ends facing `travel.yaw`; follow it with `away`, then `turnBack`. Do not turn the actor meanwhile.
//   - point aims POINT.left (radians) to their left, pointRight the same to their right, pointAhead (almost) straight in front.
// Clips marked once end where they should be held; everything else loops.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, ring, mix, rng } from '../kit.js';

// How each of them comes in (ENTRANCES.md). Loaded so that a fault in one of these files costs its clips and nothing else.
const orNothing = (file) => file.catch((e) => { console.error('entrance clips', e); return {}; });
const [{ ENTRY_A = {} }, { ENTRY_B = {} }] = await Promise.all([orNothing(import('./entry-clips-a.js')), orNothing(import('./entry-clips-b.js'))]);

export const SPACE = { table: .76, edge: .24, seat: .467, chair: -.40 };
export const POINT = { left: 1.0, right: -1.0, ahead: -.10 };
/** The card pushed across the table, face down. Centre in actor space (x is toward the hand that slides it), size in metres. */
export const PHOTO = { x: .10, z: .505, w: .105, h: .150 };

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

/** Smooth curve through rows [t, v0, v1, ...] with no overshoot. rest = true starts and ends at zero speed. Returns t => [v0, v1, ...]. */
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
    const h = K[i + 1][0] - K[i][0], s = (t - K[i][0]) / h, s2 = s * s, s3 = s2 * s, o = [];
    for (let c = 0; c < m; c++) o.push((2 * s3 - 3 * s2 + 1) * K[i][c + 1] + (s3 - 2 * s2 + s) * h * M[i][c] + (3 * s2 - 2 * s3) * K[i + 1][c + 1] + (s3 - s2) * h * M[i + 1][c]);
    return o;
  };
}
const thin = (a) => a.filter((_, i) => i % 2 === 0 || i === a.length - 1);

// ───────────────────────── sculpting tools ─────────────────────────
// A "form" is (angle, height) => point; angle 0 is their left, 90 degrees the front, 270 the back.
// A "surf" is (u, v) => point on a form, so that du x dv points outward. Things worn on the body lie on surfs.
const frontOf = (form) => (u, v) => { let lo = 0, hi = PI; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] > u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
const backOf = (form) => (u, v) => { let lo = PI, hi = TAU; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (form(m, v)[0] < -u) lo = m; else hi = m; } return form((lo + hi) / 2, v); };
const E = .003;
const normalAt = (surf, u, v) => { const a = surf(u - E, v), b = surf(u + E, v), c = surf(u, v - E), d = surf(u, v + E); return unit(cross(sub(b, a), sub(d, c))); };
const onSurf = (surf, u, v, o) => add(surf(u, v), normalAt(surf, u, v), o);

/** Smooth-shaded mesh from points and index triples. */
function emit(b, V, T) {
  const N = V.map(() => [0, 0, 0]);
  for (const t of T) { const m = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]])); for (const i of t) { N[i][0] += m[0]; N[i][1] += m[1]; N[i][2] += m[2]; } }
  const id = V.map((p, i) => { const n = unit(N[i]); return b.vert(p[0], p[1], p[2], n[0], n[1], n[2]); });
  for (const t of T) b.tri(id[t[0]], id[t[1]], id[t[2]]);
}
const densify = (poly, step) => { const o = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], k = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let j = 0; j < k; j++) o.push([lerp(p[0], q[0], j / k), lerp(p[1], q[1], j / k)]); }); return o; };

let distant = false; // while the far model is being built, edges are left without their bevel
/** A piece of cloth or a facial form laid on a surf: outline [[u,v],...], real edge thickness, small bevel, optional swell. roll(u,v) lifts the top away from the body. */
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
/** Long band down a surf (placket, vent, zip): section(v) = [[u, lift], ...] closed. Rows follow the cloth beneath so both bend together. */
const strip = (b, surf, vs, section) => b.loft(vs.map((v) => section(v).map(([u, o]) => onSurf(surf, u, v, o))));
/** Flat webbing through points [x, y, z, nx, ny, nz]: w wide, t thick, the normal says which side faces away from the body. */
function webbing(b, pts, w, t) {
  b.loft(pts.map((p, i) => {
    const q = [p[0], p[1], p[2]], a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], d = unit(sub(c, a)); let n = [p[3], p[4], p[5]]; n = unit(add(n, d, -dot(n, d)));
    const s = cross(d, n), P = (x, y) => add(add(q, s, x * w / 2), n, y); return [P(-1, 0), P(-1, t * .7), P(-.8, t), P(.8, t), P(1, t * .7), P(1, 0)];
  }));
}
/** Radius for tube() read off a list, one entry per point. */
const taper = (a) => (t) => a[Math.round(t * (a.length - 1))];

/** Tube of elliptical rings placed on stations {p, d (direction), rx, rz, f}; x-radius stays sideways, z-radius front to back, f swells (or pinches) the front only: a fold. */
function sweep(b, st, n, opts) {
  return b.loft(st.map(({ p, d, rx, rz, f = 0 }) => {
    const u = unit(add([1, 0, 0], d, -d[0])), v = cross(d, u), o = [];
    for (let j = 0; j < n; j++) { const a = j / n * TAU, k = 1 + f * Math.max(0, Math.sin(a + .45)) ** 2; o.push(add(add(p, u, Math.cos(a) * rx * k), v, Math.sin(a) * rz * k)); }
    return o;
  }), opts);
}

/** One sculpted mass of hair: a tapering, ridged leaf that follows a path over the head. */
const LEAF = [[-1, -.1], [-.55, .75], [.15, 1], [.7, .6], [1, -.1], [0, -.9]];
function lock(b, pts, w, t, rows) {
  const C = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), R = [];
  for (let i = 0; i <= rows; i++) {
    const u = i / rows, p = C.getPoint(u).toArray(), d = C.getTangent(u).toArray();
    let n = unit([p[0], p[1] - .13, p[2] + .01]); n = unit(add(n, d, -dot(n, d)));
    const s = cross(d, n), f = Math.min(1, .45 + 2 * u) * (1 - .86 * ss(.55, 1, u));
    R.push(LEAF.map(([x, y]) => add(add(p, s, x * w * .5 * f), n, y * t * (.35 + .65 * f))));
  }
  b.loft(R);
}

// ───────────────────────── head ─────────────────────────
// Head units are metres on a head with the chin at 0 and the skull top at .2355.
const ZC = -.012;
const NOSE = curve([[.062, 0], [.066, .002], [.0675, .006], [.0705, .017], [.0745, .0235], [.080, .0228], [.088, .0188], [.097, .0146], [.106, .0102], [.113, .0066], [.119, .0042], [.128, .002], [.140, 0]]);
const NOSE_W = curve([[.066, .0088], [.075, .0094], [.085, .0080], [.100, .0068], [.120, .0064], [.140, .0080]]);
const EYE = [.0315, .1172];

/** Everything the thumb would do to the clay: how far the face comes forward at x (>= 0) and height v. */
function features(x, v, F) {
  let z = -.0090 * F.socket * bell(x - .0315, .0165) * bell(v - .1180, .0100);
  z += .0046 * F.brow * bell(v - .1365, .0078) * ss(.056, .034, x) * (1 - .4 * bell(x, .008));
  z += .0050 * F.cheek * bell(x - .046, .015) * bell(v - .096, .0135);
  z -= .0046 * F.hollow * bell(x - .045, .015) * bell(v - .062, .018);
  z += .0042 * bell(x, .024) * bell(v - .047, .017);
  const lx = ss(F.lipW + .002, F.lipW * .5, x);
  z += F.lip * lx * (.0030 * bell(v - .0495, .0040) + .0036 * bell(v - .0402, .0046) - .0022 * bell(v - .0450, .0020));
  z -= .0034 * bell(x, .018) * bell(v - .0295, .0060);
  z -= .0012 * bell(x, .0036) * bell(v - .0580, .0050);
  z += .0038 * F.chin * bell(x, .015) * bell(v - .012, .010);
  // Age: the crease from the wing of the nose past the mouth, the cheek hanging a little over it, and lines across the forehead.
  if (F.fold) { const c = .0165 + (.0730 - v) * .55, on = ss(.034, .044, v) * ss(.080, .070, v); z += F.fold * on * (.0016 * bell(x - c - .0085, .0060) - .0019 * bell(x - c, .0038)); }
  if (F.furrow) z += F.furrow * .0009 * Math.cos((v - .1465) / .0125 * TAU) * ss(.1430, .1500, v) * ss(.190, .172, v) * ss(.055, .030, x);
  // A slim bridge and tip, with separate wings; where the two meet there is a natural groove.
  const h = (NOSE(v)[0] + (F.hump || 0) * bell(v - .102, .010)) * F.nose, w = NOSE_W(v)[0] * F.noseW;
  z += Math.max(h * (1 - ss(.35, 1.5, x / w)), .0122 * F.nose * bell(x - .0106 * F.noseW, .0054) * bell(v - .0735, .0060));
  return z;
}
function headPoint(a, yF, yB, w, zf, zb, pw) {
  const c = Math.cos(a), s = Math.sin(a), e = 2 / pw;
  return [spow(c, e) * w, yB + (yF - yB) * (1 + s) / 2, ZC + (s > 0 ? s ** e * (zf - ZC) : -((-s) ** e) * (ZC - zb))];
}
function headForm(K, F) {
  const k = curve(K);
  return (a, v) => {
    const [yB, w, zf, zb, pw] = k(v), p = headPoint(a, v, yB, w, zf, zb, pw), s = Math.sin(a);
    if (s > 0) { p[2] += features(Math.abs(p[0]), v, F) * Math.min(1, s * 3); if (F.crook) p[0] += F.crook * bell(v - .094, .013) * bell(p[0], .016); }
    return p;
  };
}
const HEAD_ROWS = [
  [0, .006, .013, .021, .029, .0345, .0372, .0400, .0428, .0450, .0474, .0500, .0535, .058, .063, .0668, .0690, .0715, .0745, .079, .085, .092, .099, .106, .112, .1175, .123, .1285, .134, .139, .146, .157, .172, .190, .210, .225, .2340],
  [0, .012, .0295, .0398, .0505, .066, .0745, .096, .118, .1365, .165, .200, .230],
];

/** W holds the skin functions, so that jaw, eyes, lids and brows can each move on their own. */
function buildHead(b, H, lod, W) {
  const { form, F, tone } = H, vs = HEAD_ROWS[lod], n = lod ? 12 : 40, A = [];
  for (let j = 0; j < n; j++) { const t = j / n * TAU; A.push(t + (lod ? .5 : .6) * Math.cos(t)); } // points crowd toward the face
  const nk = H.neckR || 1, under = [[.026, .080, .030 * nk, .030, -.045], [.006, .062, .042 * nk, .066, -.056]].slice(lod);
  const rings = under.map((u) => A.map((a) => headPoint(a, ...u, 1.8)));
  for (const v of vs) rings.push(A.map((a) => form(a, v)));
  const shade = mix(tone.skin, PAL.umber, .20), inside = mix(PAL.oxblood, PAL.ink, .7);
  b.skin = W.face;
  b.paint(tone.skin).loft(rings, { colorAt: (i, j) => {
    if (i < under.length) return shade;
    const v = vs[i - under.length], p = rings[i][j], x = Math.abs(p[0]); if (Math.sin(A[j]) < 0) return null;
    if (lod) { const lip = ss(F.lipW + .003, F.lipW - .005, x) * ss(.0350, .0385, v) * ss(.0545, .0500, v); if (lip > .05) return mix(tone.skin, tone.lip, lip); }
    else if (x < F.lipW * .82 && v > .0425 && v < .0460) return inside; // hidden by the lips until the jaw drops
    const nostril = lod ? 0 : bell(x - .0068, .0036) * bell(v - .0686, .0022); if (nostril > .15) return mix(tone.skin, PAL.umber, .72 * nostril);
    const eye = bell(x - .031, .018) * bell(v - .1175, .012), warm = Math.min(1, bell(x - .044, .017) * bell(v - .085, .015) + .8 * bell(x, .012) * bell(v - .076, .010));
    const beard = tone.beard * ss(.066, .044, v) * ss(-.02, .02, p[2]), gaunt = (tone.gaunt || 0) * bell(x - .046, .016) * bell(v - .062, .018);
    let c = tone.skin;
    if (warm > .06) c = mix(c, PAL.rust, (tone.flush ?? .27) * warm);
    if (eye > .08) c = mix(c, PAL.umber, tone.socket * eye);
    if (beard > .01) c = mix(c, PAL.umber, beard);
    if (gaunt > .02) c = mix(c, PAL.umber, gaunt);
    return c;
  } });

  const face = frontOf(form), Y = H.eye, [ex, ey] = EYE;
  // Lid lines: k = +up for the upper one, -down for the lower.
  const lidY = (u, k) => { const c = clamp((u - ex) / Y.w, -1, 1); return ey + c * Y.tilt + k * Math.sqrt(1 - c * c) ** 1.25; };
  const ball = (u, v) => { const p = face(u, v), du = (u - ex) / Y.w, dv = (v - ey) / (v > ey ? Y.up : Y.down); return [p[0], p[1], p[2] + .0016 + .0032 * Math.max(0, 1 - du * du - dv * dv)]; };
  const line = (surf, n, span, vAt, lift) => Array.from({ length: n }, (_, i) => { const u = ex + Y.w * lerp(span[0], span[1], i / (n - 1)), p = surf(u, vAt(u)); return [p[0], p[1], p[2] + lift]; });
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const m = lod ? 6 : 14, eye = Array.from({ length: m }, (_, i) => { const t = i / m * TAU, u = ex + Math.cos(t) * Y.w; return [u, lidY(u, Math.sin(t) >= 0 ? Y.up : -Y.down)]; });
    b.skin = W.brow(s);
    b.paint(tone.brow); patch(b, face, lod ? [H.brow[0], H.brow[2], H.brow[3], H.brow[5], H.brow[7]] : H.brow, { off: H.browT || .0034, th: .009, bevel: lod ? 0 : .001, flat: true });
    b.skin = W.face;
    if (lod) { b.paint(PAL.ink, { gloss: .32 }); patch(b, face, eye, { off: .004, th: .006, bevel: 0, puff: .0034, flat: true }); }
    else {
      const disc = (r, k, y = 0, x = 0) => Array.from({ length: k }, (_, i) => { const t = (i + .5) / k * TAU, u = ex + x + Math.cos(t) * r; return [u, clamp(ey + y + Math.sin(t) * r, lidY(u, -Y.down) + .0002, lidY(u, Y.up))]; });
      b.paint(mix(PAL.bone, tone.skin, .28), { k: .95 }); patch(b, ball, eye, { off: 0, th: .006, bevel: 0, inner: [.62], flat: true });
      b.skin = W.eyes;
      b.paint(tone.iris, { gloss: .10 }); patch(b, ball, disc(Y.iris, 12, .0006), { off: .0008, th: .0022, bevel: 0, inner: [.6], flat: true, c: [ex, ey + .0006] });
      b.paint(PAL.ink, { gloss: .15 }); patch(b, ball, disc(Y.iris * .50, 8, .0006), { off: .0014, th: .0010, bevel: 0, flat: true, c: [ex, ey + .0006] });
      b.paint(PAL.white, { glow: .25 }); patch(b, ball, disc(.00125, 6, .0026, s * .0020), { off: .0021, th: .0008, bevel: 0, flat: true });
      // The closed lid. It waits inside the brow and only comes down for a blink.
      b.skin = W.lids; b.paint(mix(tone.skin, PAL.umber, .14));
      patch(b, ball, eye.map(([u, v]) => [ex + (u - ex) * 1.05, ey + (v - ey) * 1.12]), { off: .0032, th: .004, bevel: 0, inner: [.6], flat: true, c: [ex, ey] });
      b.paint(PAL.ink).tube(line(ball, 7, [-.95, 1], (u) => lidY(u, -Y.down) - .0002, .0036), taper([.0004, .0008, .0010, .0011, .0011, .0010, .0004].map((r) => r * Y.lash)), 4);
      b.skin = W.face;
      // Upper lashes thicken outward; above them the fold of the lid, drawn finer.
      b.paint(PAL.ink).tube(line(ball, 9, [-1.02, Y.wing], (u) => lidY(u, Y.up) + Math.max(0, (u - ex) / Y.w - 1) * .010, .0010), taper([.0005, .0008, .0011, .0013, .0015, .0016, .0016, .0013, .0004].map((r) => r * Y.lash)), 5);
      b.paint(tone.lid).tube(line(face, 7, [-.82, .98], (u) => lidY(u, Y.up) + .0036, .0006), taper([.0004, .0008, .0010, .0011, .0011, .0009, .0004]), 4);
      if (Y.bag) { b.paint(mix(tone.skin, PAL.umber, .30)); for (let q = 0; q < Y.bag; q++) b.tube(line(face, 6, [-.70 + q * .1, .70 + q * .2], (u) => lidY(u, -Y.down) - .0042 - q * .0036, .0002), taper([.0004, .0008, .0010, .0010, .0008, .0004]), 4); }
    }
    b.skin = W.head;
    if (H.ears) b.at({ x: H.earX || .0690, y: .1070, z: -.0170, ry: HALF - .36 - (H.earOut || 0), rx: -.08, s: H.earS || 1 }, () => { // here +x runs to the back of the head
      const k = lod ? 6 : 12, lay = lod ? [[.7, -.010], [1, .007], [.5, .008]] : [[.55, -.012], [.95, .001], [1, .007], [.84, .0095], [.62, .0040], [.25, .0015]];
      const rim = (t, q, z) => { const S = Math.sin(t); return [Math.cos(t) * .0165 * q * (1 + .22 * S), S * .0300 * q, z]; };
      b.paint(tone.skin).loft(lay.map(([q, z]) => Array.from({ length: k }, (_, i) => rim(i / k * TAU, q, z))), { capStart: false, colorAt: (i) => (i >= 4 ? shade : null) });
      if (!lod) {
        b.tube(Array.from({ length: 8 }, (_, i) => rim(lerp(3.45, -1.05, i / 7), .93, .0095)), taper([.0014, .0024, .0027, .0027, .0026, .0024, .0021, .0014]), 5); // outer rim
        b.tube(Array.from({ length: 5 }, (_, i) => rim(lerp(1.75, -.75, i / 4), .60, .0066)), taper([.0010, .0021, .0024, .0021, .0012]), 5); // inner fold
      }
    });
  });
  if (lod) return;
  // Mouth: two modelled lips and the line between them. The lower one belongs to the jaw.
  const L = F.lipW, bow = (pts) => pts.map(([u, v]) => [u * L, v + tone.smile * u * u]);
  b.paint(tone.lip);
  patch(b, face, bow([[1, .0453], [.55, .0494], [.20, .0521], [0, .0509], [-.20, .0521], [-.55, .0494], [-1, .0453], [-.38, .0452], [0, .0448], [.38, .0452]]), { off: .0012, th: .004, bevel: .0008, inner: [.5], puff: .0009 * F.lip, flat: true, c: [0, .0482] });
  b.skin = W.jaw; b.paint(mix(tone.lip, tone.skin, .16));
  patch(b, face, bow([[.90, .0447], [.52, .0400], [.20, .0375], [-.20, .0375], [-.52, .0400], [-.90, .0447], [-.38, .0444], [0, .0441], [.38, .0444]]), { off: .0014, th: .004, bevel: .0008, inner: [.5], puff: .0014 * F.lip, flat: true, c: [0, .0413] });
  b.skin = W.head;
  b.paint(mix(PAL.oxblood, PAL.ink, .45)).tube(bow([[-1.04, .0450], [-.75, .0450], [-.38, .0448], [0, .0445], [.38, .0448], [.75, .0450], [1.04, .0450]]).map(([u, v]) => { const p = face(u, v); return [p[0], p[1], p[2] + .0016]; }), taper([.0004, .0008, .0010, .0011, .0010, .0008, .0004]), 5);
}

/** Neck through rows [y, radius, z], bottom to top, with the two cords that run from the collarbones up behind the ears. */
function neck(b, rows, n, cord) {
  b.loft(rows.map(([y, r, z], i) => {
    const f0 = lerp(.30, 1.60, i / (rows.length - 1));
    return Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a), k = r + cord * bell(Math.abs(Math.atan2(c, s)) - f0, .34); return [c * k, y, z + s * k * .95]; });
  }));
}

/** Close-lying hair: starts inside the scalp at the hairline, turns over an edge and rises to the crown, or to `upper` for a fringe round a bald head. */
function hairShell(b, form, line, T, n, us, upper = null) {
  const L = curve(line), top = upper && curve(upper), row = (u, t) => Array.from({ length: n }, (_, j) => {
    const a = j / n * TAU, d = Math.abs(Math.atan2(Math.sin(a - HALF), Math.cos(a - HALF))), p = form(a, lerp(L(d)[0], top ? top(d)[0] : .2355, u));
    return add(p, unit([p[0], p[1] - .125, p[2] + .01]), t == null ? T(u, d) : t);
  });
  b.loft([row(0, -.005), ...us.map((u) => row(u))], { capStart: false, capEnd: !upper });
}
/** Lifts a point given as [x, z, lift] onto the top of the skull. */
const crown = ([x, z, l = 0]) => [x, .140 + .109 * Math.sqrt(Math.max(.02, 1 - (x / .084) ** 2 - ((z + .006) / .104) ** 2)) + l, z];
const locks = (b, L, tones, lod, t, far, gloss = .05) => L.forEach(([p, w], i) => { if (!lod || far.includes(i)) { b.paint(tones[lod ? 0 : i % tones.length], { gloss }); lock(b, p, lod ? w * 1.25 : w, t, lod ? 3 : 6); } });

// ───────────────────────── clothes ─────────────────────────
/** Coat silhouette from rows [y, halfWidth, front z, back z, squareness]. Below the hinge it falls in long pipes; quilt swells it in padded rows of that height. */
function coatForm(K, { hem, hinge, fold = 0, lean = 0, swing = 0, quilt = 0, puff = 0 }) {
  const k = curve(K), z0 = -.004;
  return (a, y) => {
    const [w, zf, zb, pw] = k(y), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, q = a - HALF, down = ss(hinge, hem, y);
    const calm = 1 - .82 * bell(q, .62); // the fronts lie flat, so everything buttoned over them does too
    let drape = fold * calm * down * (.40 + .72 * Math.cos(5 * q + lean * (hinge - y)) + .28 * Math.cos(3 * q - 1));
    if (quilt) drape += puff * Math.abs(Math.sin(PI * (y - hem) / quilt)) ** .55 * ss(1.47, 1.40, y);
    return [spow(c, e) * (w + drape), y - swing * down * Math.cos(q - 2.6), z0 + spow(s, e) * (s > 0 ? zf - z0 + drape : z0 - zb + drape)];
  };
}
/** Coat body in one piece: up the lining, round the hem edge, then outside to the neck. A dark disc high inside stops you seeing through it from below. */
function coatBody(b, D, lod, cloth, lining, glossy = 0) {
  const n = lod ? 16 : 36, row = (y, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = D.coat(a, y); return [p[0] - Math.cos(a) * q, p[1], p[2] - Math.sin(a) * q]; });
  const h = D.hem, up = Math.min(.30, 1.12 - h > .1 ? 1.12 - h : .1), in_ = lod ? [[h + up * .5, .016], [h, .008]] : [[h + up, .018], [h + up * .5, .017], [h + .03, .010], [h, .007], [h + .0005, .0015]];
  b.paint(cloth, { gloss: glossy }).loft([...in_.map(([y, q]) => row(y, q)), ...D.coatRows[lod].map((y) => row(y, 0))], { capStart: false, colorAt: (i) => (i < in_.length - (lod ? 1 : 2) ? lining : null) });
  const V = row(...in_[0]), T = V.map((_, j) => [n, j, (j + 1) % n]); V.push([0, V[0][1], -.004]);
  b.paint(mix(lining, PAL.ink, .6)); emit(b, V, T);
}
/** Vent down the centre back: the overlapping edge of cloth, and beside it a wedge of lining that opens toward the hem. */
function vent(b, D, back, top, cloth, lining) {
  const y1 = D.hem + .003, ys = [top, top - .012, ...[.25, .5, .75, 1].map((t) => lerp(top - .012, y1, t))], open = (y) => .0008 + .024 * ss(top, D.hem, y);
  b.paint(lining); strip(b, back, ys, (y) => { const g = open(y); return [[-.019 - g, -.005], [-.019 - g * .92, .0040], [-.017, .0044], [-.016, -.005]]; });
  b.paint(cloth); strip(b, back, ys, (y) => { const k = .04 + .96 * ss(top + .005, top - .055, y); return [[-.020 * k, -.005], [-.020 * k, .0068], [-.0175 * k, .0088], [.024 * k, .0060], [.044 * k, -.005]]; });
}
/** Turned-down collar running from one side of the throat round the nape to the other. sec = [[outward, up], ...]; sag drops it behind (a hood lying on the back). */
function collarWrap(b, { a0, rx, rz, cz, y, rise, sec, sag = 0, fat = 0 }, m) {
  const R = []; for (let k = 0; k <= m; k++) { const a = a0 - (PI + 2 * a0) * k / m, c = Math.cos(a), s = Math.sin(a), g = 1 + fat * ss(.1, -1, s); R.push(sec.map(([r, h]) => [c * (rx + r * g), y + h * g - s * rise - sag * ss(-.2, -1, s), cz + s * (rz + r * g)])); }
  b.loft(R);
}
/** Rings round the neck: rows [y, radius]; tip lowers the front. */
const neckRings = (b, rows, cz, tip, n, opts) => b.loft(rows.map(([y, r]) => ring({ y, z: cz, rx: r, rz: r * .97, n, dy: (px, pz) => -pz * tip })), opts);
/** A band of cloth round the body between heights, sitting q off the form: rows [y, q]. */
const girdle = (b, D, rows, n) => b.loft(rows.map(([y, q]) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = D.coat(a, y); return [p[0] + Math.cos(a) * q, p[1], p[2] + Math.sin(a) * q]; })), { capStart: false, capEnd: false });
const disc = (u, v, r, n = 8) => Array.from({ length: n }, (_, i) => [u + Math.cos(i / n * TAU) * r, v + Math.sin(i / n * TAU) * r]);

function armAt(D, t) {
  const d1 = unit(sub(D.elbow, D.shoulder)), d2 = unit(sub(D.wrist, D.elbow)), l = len(sub(D.elbow, D.shoulder)), k = ss(l - .05, l + .05, t);
  return { p: t < l ? add(D.shoulder, d1, t) : add(D.elbow, d2, t - l), d: unit([lerp(d1[0], d2[0], k), lerp(d1[1], d2[1], k), lerp(d1[2], d2[2], k)]) };
}
const armLen = (D) => len(sub(D.elbow, D.shoulder)) + len(sub(D.wrist, D.elbow));
const sleeve = (b, D, rows, n, opts) => sweep(b, rows.map(([t, rx, rz, f = 0]) => ({ ...armAt(D, t), rx, rz, f })), n, opts);
// Tailored sleeve on an arm .564 long: [distance from the shoulder, half width, half depth, fold inside the elbow]. The last row closes the opening.
const SLEEVE = [[-.046, .012, .014], [-.041, .036, .042], [-.027, .059, .066], [-.006, .0695, .0755], [.016, .0680, .0745], [.07, .0645, .0715], [.15, .0605, .067], [.225, .0585, .0635, .04], [.262, .0555, .0600, -.10], [.292, .0570, .0620, .13], [.325, .0535, .0580, -.10], [.362, .0535, .0580, .08], [.42, .0505, .0550], [.48, .0490, .0530], [.520, .0480, .0520, .05], [.545, .0475, .0515], [.5505, .0450, .0490], [.530, .038, .042], [.531, .016, .020]];
const cutSleeve = (D, w, w2 = w) => { const k = armLen(D) / .5637; return SLEEVE.map(([t, a, c, f = 0]) => { const q = lerp(w, w2, ss(0, .45, t)); return [t * k, a * q, c * q, f]; }); };

/** Trouser leg from rows [y, rx, rz, z, slant, front fold, back fold]; pressed crease front and back. */
function trouser(b, D, rows, n, press, opts) {
  b.loft(rows.map(([y, rx, rz, z = 0, slant = 0, ff = 0, fb = 0]) => ring({ x: D.hipX, y, z, rx, rz, n }).map((p, j) => {
    const fold = 4 * j % (2 * n) === n ? press : 0, dz = p[2] - z, s = Math.sign(dz); return [p[0], y + dz * slant, p[2] + s * (fold + (s > 0 ? ff : fb) * (dz / rz) ** 2)];
  })), opts);
}
const LEG = [[.955, .060, .066], [.92, .070, .076], [.86, .073, .077], [.70, .068, .073], [.57, .0615, .069], [.52, .0600, .067, .003, 0, 0, .004], [.495, .0590, .066, .004, 0, .002, -.005], [.468, .0580, .065, 0, 0, 0, .005], [.42, .0560, .064, -.002], [.30, .0535, .063, -.002], [.20, .0525, .063], [.152, .0535, .067, .004, 0, .004], [.128, .0530, .066, .003, 0, -.004], [.100, .0530, .067, .004, .06, .006], [.062, .0560, .077, .009, .20], [.060, .0525, .073, .009, .20], [.085, .044, .060, .004], [.088, .030, .042]];
/** Same leg, wider or slimmer (w at the thigh, w2 at the hem), for a hip at D.hipY; `cut` shortens it to end that much higher. */
const cutLeg = (D, w, w2, cut = 0) => { const k = D.hipY / .93; return LEG.map(([y, a, c, z = 0, sl = 0, f = 0, g = 0]) => { const q = lerp(w2, w, ss(.20, .80, y)); return [y > .2 ? y * k : lerp(.06 + cut, .2 * k, (y - .06) / .14), a * q, c * q, z, sl, f, g]; }); };
/** Seat of the trousers, from the waist to the crotch: what the coat hides until somebody sits down. */
const seatOf = (b, D, col, lod, w = 1) => { const y = D.hipY, x = D.hipX + .070 * w; b.skin = D.W.pelvis; b.paint(col).loft([[.10, .90, .098, .098], [.05, .97, .105, .108], [0, 1, .104, .116], [-.05, .97, .096, .114], [-.09, .80, .076, .092], [-.108, .45, .048, .060]].map(([h, q, f, k]) => ring({ y: y + h, z: -.004, rx: x * q, rz: 1, front: f * w, back: k * w, n: lod ? 10 : 20, pow: 2.3 }))); };

/** Shoe upper rows [z, halfWidth, floor, top, shift] and sole rows [z, halfWidth, bottom, top, shift]. Optional welt colour, and [z, colour] for a toe cap. */
function shoe(b, D, lod, upper, sole, leather, under, { welt = null, cap = null, gloss = .16, s = 1 } = {}) {
  const n = lod ? 6 : 10, x0 = D.hipX, fit = (r) => r.map(([z, w, y0, y1, dx = 0]) => [z * s, w * s, y0, y1, dx]), U = fit(lod ? thin(upper) : upper), S = fit(lod ? thin(sole) : sole);
  b.paint(leather, { gloss }).loft(U.map(([z, w, y0, y1, dx]) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, q = Math.sin(a); return [x0 + dx + spow(Math.cos(a), .8) * w, q > 0 ? y0 + (y1 - y0) * q ** .85 : y0 + q * .004, z]; })), { colorAt: (i) => (cap && U[i][0] > cap[0] * s ? cap[1] : null) });
  if (welt != null && !lod) b.paint(welt).loft(S.map(([z, w, , y1, dx], i) => { const x = x0 + dx, e = z + (i === 0 ? -.0015 : i === S.length - 1 ? .0015 : 0); return [[x + w + .002, y1 - .005, e], [x + w + .002, y1 + .0015, e], [x - w - .002, y1 + .0015, e], [x - w - .002, y1 - .005, e]]; }), { flat: true });
  b.paint(under).loft(S.map(([z, w, y0, y1, dx]) => [[x0 + dx + w, y0, z], [x0 + dx + w, y1, z], [x0 + dx - w, y1, z], [x0 + dx - w, y0, z]]), { flat: true });
}
const OXFORD = [[[-.070, .018, .028, .050], [-.064, .029, .028, .074], [-.045, .035, .028, .092], [-.010, .036, .027, .104], [.025, .036, .025, .100], [.060, .039, .020, .077, -.001], [.100, .0445, .016, .058, -.003], [.128, .0450, .0145, .0515, -.0045], [.1295, .0462, .0145, .0530, -.0046], [.150, .0440, .014, .0510, -.0055], [.172, .0365, .014, .0455, -.006], [.190, .026, .015, .037, -.007], [.199, .012, .016, .028, -.007]],
  [[-.076, .024, 0, .029], [-.069, .033, 0, .029], [-.022, .038, 0, .028], [-.018, .037, .013, .028], [.030, .038, .009, .024], [.070, .044, 0, .019, -.001], [.100, .048, 0, .016, -.003], [.140, .048, 0, .014, -.005], [.172, .041, .002, .015, -.006], [.194, .029, .005, .017, -.007], [.205, .013, .008, .018, -.007]]];
// Thick rubber sole, blunt toe: work boots and trainers.
const CHUNKY = [[[-.070, .022, .030, .060], [-.062, .034, .030, .088], [-.042, .039, .030, .104], [-.005, .040, .030, .112], [.030, .041, .029, .106], [.065, .0440, .028, .086, -.001], [.100, .0485, .027, .070, -.003], [.135, .0490, .026, .064, -.004], [.165, .0440, .026, .060, -.005], [.187, .033, .026, .051, -.006], [.199, .017, .027, .040, -.006]],
  [[-.080, .028, .004, .032], [-.070, .040, 0, .034], [-.020, .043, 0, .033], [.030, .044, 0, .032], [.080, .049, 0, .031, -.002], [.120, .053, 0, .030, -.004], [.160, .050, .001, .030, -.005], [.190, .038, .006, .031, -.006], [.208, .019, .012, .032, -.006]]];
const HEELED = [[[-.060, .016, .046, .064], [-.055, .026, .046, .092], [-.038, .031, .045, .112], [-.010, .033, .042, .122], [.020, .033, .035, .112], [.050, .034, .024, .080, -.001], [.085, .038, .013, .056, -.002], [.120, .037, .010, .046, -.004], [.150, .029, .010, .038, -.006], [.172, .016, .011, .029, -.007], [.184, .006, .013, .022, -.007]],
  [[-.060, .020, 0, .047], [-.054, .025, 0, .047], [-.030, .026, 0, .045], [-.026, .027, .035, .044], [.030, .031, .022, .031], [.065, .037, .003, .017, -.001], [.085, .041, 0, .013, -.002], [.120, .040, 0, .010, -.004], [.152, .031, .002, .011, -.006], [.176, .017, .006, .013, -.007], [.189, .006, .008, .014, -.007]]];

// ───────────────────────── hands ─────────────────────────
// Left hand hanging from the wrist, palm to the thigh, thumb forward; the right one is its mirror image. Every finger is modelled.
const HAND_TILT = [-.10, .05]; // rx, rz
const JOINT = { Index1: [0, -.086, .0275], Index2: [-.002, -.125, .0300], Mid1: [0, -.088, -.008], Mid2: [-.002, -.130, -.010], Thumb: [-.004, -.022, .028] };
const handFrame = (D) => new THREE.Matrix4().compose(new THREE.Vector3(...D.wrist), euler(HAND_TILT[0], 0, HAND_TILT[1]), new THREE.Vector3(D.handScale, D.handScale, D.handScale));
function euler(x, y, z) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')); }

/** s: 1 left, -1 right. fat: finger thickness. bone: knuckles that show. */
function hand(b, D, s, lod, col, { gloss = 0, fat = 1, bone = 0, nails = null } = {}) {
  const W = D.W;
  b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], rx: HAND_TILT[0], rz: HAND_TILT[1], s: D.handScale }, () => {
    const R = ([y, rx, rz, z = 0, x = 0]) => ring({ x, y, z, rx: rx * lerp(1, fat, .5), rz: rz * lerp(1, fat, .5), n: lod ? 6 : 12, pow: 2.5 });
    b.paint(col, { gloss }); b.skin = W.arm(s, true);
    if (lod) {
      b.loft([[.03, .019, .025], [-.05, .016, .040, .003], [-.090, .014, .040, 0, -.002], [-.135, .010, .034, 0, -.012], [-.162, .006, .020, 0, -.024]].map(R), { capStart: false });
      b.tube([[-.004, -.018, .026], [-.009, -.052, .049], [-.015, -.092, .054]], (t) => .012 - .004 * t, 4, { capStart: false }); return;
    }
    // Palm: heel, hollow, and the ridge of the knuckles.
    b.loft([[.035, .019, .025], [0, .019, .026], [-.028, .0178, .036, .003], [-.058, .0165, .041, .002], [-.080, .0142, .0405], [-.092, .0112, .0385, 0, .0005], [-.099, .0060, .0330, 0, 0]].map(R), { capStart: false });
    // Back of the hand is +x. Fingers: [z at the root, z at the tip, length below y -.078, thickness].
    const F = [['Index', .0282, .0325, .084, 1], ['Mid', .0098, .0108, .093, 1.03], ['Mid', -.0088, -.0108, .087, .98], ['Mid', -.0262, -.0320, .066, .84]];
    for (const [kind, z0, z1, l, r] of F) {
      b.skin = W.finger(s, kind);
      const g = [[-.02, .0085], [.10, .0104], [.26, .0093], [.44, .0089 + .0012 * bone], [.52, .0098 + .0016 * bone], [.60, .0085], [.78, .0082 + .0006 * bone], [.94, .0066], [1, .0030]];
      b.tube(g.map(([t]) => [.0012 - .0055 * t * t, -.078 - l * t, lerp(z0, z1, t)]), taper(g.map((q) => q[1] * r * fat)), 7, { capStart: false });
      if (nails != null) b.at({ x: .0012 - .0055 * .81 + .0066 * r * fat, y: -.078 - l * .92, z: lerp(z0, z1, .92), rz: -.10 }, () => { b.paint(nails, { gloss: .12 }); b.loft([[-.0070, .0022], [-.0055, .0040], [.0040, .0046], [.0055, .0036]].map(([y, w]) => [[-.0012, y, -w], [.0008, y, -w * .6], [.0008, y, w * .6], [-.0012, y, w]])); b.paint(col, { gloss }); });
    }
    b.skin = W.thumb(s);
    b.tube([[-.003, -.008, .018], [-.007, -.034, .040], [-.011, -.056, .052], [-.015, -.076, .056], [-.019, -.094, .055], [-.021, -.101, .054]], taper([.0125, .0160, .0120, .0110, .0090, .0040].map((r) => r * lerp(1, fat, .8))), 8, { capStart: false }); // thumb, full at its base
  });
}

// ───────────────────────── skeleton and skinning ─────────────────────────
// Six skirt bones hinge on the cloth at hip height, sixty degrees apart; the coat is blended between neighbours.
const SKIRT = [['coatL', 0], ['coatFL', 1], ['coatFR', 2], ['coatR', 3], ['coatBR', 4], ['coatBL', 5]];
const GLASSES = [0, .113, .098]; // on the head, in head units
function skeleton(D) {
  const S = D.headS, Hy = (v) => D.headY + v * S * D.faceY, Hz = (z) => D.headZ + z * S, F = handFrame(D);
  const B = [
    { name: 'root', parent: null, pos: [0, D.rootY, 0] }, { name: 'spine', parent: 'root', pos: [0, D.spineY, -.012] }, { name: 'chest', parent: 'spine', pos: [0, D.chestY, -.016] },
    { name: 'neck', parent: 'chest', pos: [0, D.neckY, -.018] }, { name: 'head', parent: 'neck', pos: [0, D.headY + .030, -.006] },
    { name: 'jaw', parent: 'head', pos: [0, Hy(.086), Hz(-.006)] }, { name: 'eyes', parent: 'head', pos: [0, Hy(.117), Hz(.07)] }, { name: 'lids', parent: 'head', pos: [0, Hy(.117), Hz(.07)] },
    { name: 'lBrow', parent: 'head', pos: [.032 * S, Hy(.138), Hz(.085)] }, { name: 'rBrow', parent: 'head', pos: [-.032 * S, Hy(.138), Hz(.085)] },
  ];
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    const m = (v) => [v[0] * s, v[1], v[2]], h = (n) => m(new THREE.Vector3(...JOINT[n]).applyMatrix4(F).toArray());
    B.push({ name: p + 'Clav', parent: 'chest', pos: m([.030, D.shoulder[1] + .012, -.006]) });
    B.push({ name: p + 'UpperArm', parent: p + 'Clav', pos: m(D.shoulder) }, { name: p + 'ForeArm', parent: p + 'UpperArm', pos: m(D.elbow) }, { name: p + 'Hand', parent: p + 'ForeArm', pos: m(D.wrist) });
    B.push({ name: p + 'Index1', parent: p + 'Hand', pos: h('Index1') }, { name: p + 'Index2', parent: p + 'Index1', pos: h('Index2') }, { name: p + 'Mid1', parent: p + 'Hand', pos: h('Mid1') }, { name: p + 'Mid2', parent: p + 'Mid1', pos: h('Mid2') }, { name: p + 'Thumb', parent: p + 'Hand', pos: h('Thumb') });
    B.push({ name: p + 'Thigh', parent: 'root', pos: [s * D.hipX, D.hipY, 0] }, { name: p + 'Shin', parent: p + 'Thigh', pos: [s * D.hipX, D.kneeY, 0] }, { name: p + 'Foot', parent: p + 'Shin', pos: [s * D.hipX, D.ankleY, 0] }, { name: p + 'Toe', parent: p + 'Foot', pos: [s * D.hipX, .014, D.ball] });
  }
  for (const [name, i] of SKIRT) B.push({ name, parent: 'root', pos: D.coat(i * PI / 3, D.hipY) });
  B.push({ name: 'photo', parent: null, pos: [0, 1.2, 0] });
  if (D.glasses) B.push({ name: 'glasses', parent: 'head', pos: [0, Hy(GLASSES[1]), Hz(GLASSES[2])] });
  if (D.cane) B.push({ name: 'cane', parent: null, pos: [0, D.cane, 0] });
  return B;
}
function skins(D) {
  const I = Object.fromEntries(D.bones.map((b, i) => [b.name, i])), pair = (a, b, t) => [I[a], 1 - t, I[b], t], all = (n) => () => [I[n], 1, 0, 0];
  const torso = (y) => (y < (D.spineY + D.chestY) / 2 ? pair('root', 'spine', ss(D.spineY - .06, D.spineY + .06, y)) : pair('spine', 'chest', ss(D.chestY - .07, D.chestY + .07, y)));
  const side = (s) => (s > 0 ? 'l' : 'r'), inv = handFrame(D).invert(), v = new THREE.Vector3(), handY = (x, y, z, s) => v.set(x * s, y, z).applyMatrix4(inv).y;
  const S = D.shoulder[1], cloth = (x, y) => (y > S - .13 && Math.abs(x) > .06 ? pair('chest', x > 0 ? 'lClav' : 'rClav', .85 * ss(.06, .16, Math.abs(x)) * ss(S - .13, S - .03, y)) : torso(y));
  return {
    head: all('head'), jaw: all('jaw'), eyes: all('eyes'), lids: all('lids'), brow: (s) => all(side(s) + 'Brow'), chest: all('chest'), pelvis: all('root'), glasses: all('glasses'), cane: all('cane'), photo: all('photo'),
    face: (x, y, z) => { // the jaw carries chin, lower lip and beard; the cheeks stretch between
      const h = (y - D.headY) / (D.headS * D.faceY), q = ss(.022, .046, Math.abs(x)); return pair('head', 'jaw', lerp(ss(.0456, .0432, h), .7 * ss(.066, .022, h), q) * ss(-.034, -.004, h) * ss(.0, .045, z));
    },
    neck: (x, y) => (y < D.neckY + .035 ? pair('chest', 'neck', ss(D.neckY - .04, D.neckY + .02, y)) : pair('neck', 'head', ss(D.neckY + .04, D.neckY + .10, y))),
    coat: (x, y, z) => {
      if (y >= D.hipY) return cloth(x, y);
      const t = (Math.atan2(z / .17, x / .20) / (PI / 3) + 6) % 6, i = Math.floor(t) % 6;
      return pair(SKIRT[i][0], SKIRT[(i + 1) % 6][0], ss(.12, .88, t - Math.floor(t)));
    },
    arm: (s, withHand) => (x, y) => {
      const p = side(s), L = D.elbow[1], W = D.wrist[1];
      if (y > (S + L) / 2) return pair(p + 'Clav', p + 'UpperArm', .35 + .65 * ss(S + .05, S - .06, y));
      if (y > (L + W) / 2 || !withHand) return pair(p + 'UpperArm', p + 'ForeArm', ss(L + .05, L - .05, y));
      return pair(p + 'ForeArm', p + 'Hand', ss(W + .022, W - .022, y));
    },
    finger: (s, k) => (x, y, z) => { const h = handY(x, y, z, s), p = side(s); return h > -.106 ? pair(p + 'Hand', p + k + 1, ss(-.076, -.098, h)) : pair(p + k + 1, p + k + 2, ss(-.116, -.137, h)); },
    thumb: (s) => (x, y, z) => pair(side(s) + 'Hand', side(s) + 'Thumb', ss(-.012, -.046, handY(x, y, z, s))),
    leg: (s) => (x, y) => (y > D.hipY - .14 ? pair('root', side(s) + 'Thigh', ss(D.hipY + .035, D.hipY - .075, y)) : pair(side(s) + 'Thigh', side(s) + 'Shin', ss(D.kneeY + .07, D.kneeY - .07, y))),
    shaft: (s) => (x, y) => pair(side(s) + 'Shin', side(s) + 'Foot', ss(D.ankleY + .07, D.ankleY - .005, y)),
    shoe: (s) => (x, y, z) => pair(side(s) + 'Foot', side(s) + 'Toe', ss(D.ball - .020, D.ball + .018, z)),
  };
}

// ───────────────────────── proportion ─────────────────────────
// Everyone is modelled at a middle size. Then the leg between shoe and hip is drawn out by legK and the whole figure scaled by size.
// Skin weights are taken before that; bones and movement use the finished figure, D.fit.
const LEG0 = .12;
function finish(D, rows) {
  D.coat = coatForm(D.shape, D);
  const top = D.shape[D.shape.length - 1][0], ys = rows || [D.hem + .003, ...D.shape.slice(1).flatMap((r, i) => [lerp(Math.max(D.shape[i][0], D.hem), r[0], .5), r[0]])];
  D.coatRows = [ys, ys.filter((_, i) => i % 3 === 0 && i < ys.length - 2).concat(top)];
  D.bones = skeleton(D); D.W = skins(D);
  const hip = LEG0 + (D.hipY - LEG0) * D.legK, k = D.size;
  const up = (y) => (y <= LEG0 ? y : y < D.hipY ? LEG0 + (y - LEG0) * D.legK : y + hip - D.hipY) * k, down = (Y) => { const y = Y / k; return y <= LEG0 ? y : y < hip ? LEG0 + (y - LEG0) / D.legK : y - hip + D.hipY; };
  const at = (p) => new THREE.Vector3(p[0] * k, up(p[1]), p[2] * k), bones = D.bones.map((b) => ({ ...b, pos: at(b.pos).toArray() }));
  D.stretch = (b) => { const P = b.P; for (let i = 0; i < P.n; i += 3) { P.a[i] *= k; P.a[i + 1] = up(P.a[i + 1]); P.a[i + 2] *= k; } return b; };
  D.fit = {
    k, bones, at: Object.fromEntries(bones.map((b) => [b.name, new THREE.Vector3(...b.pos)])), hipX: D.hipX * k, rootY: up(D.rootY), hipY: up(D.hipY), kneeY: up(D.kneeY), ankleY: up(D.ankleY), hem: up(D.hem), heel: D.heel * k, ball: D.ball * k, legR: D.legR * k, calfR: D.calfR * k,
    coat: (a, y) => { const p = D.coat(a, down(y)); return [p[0] * k, up(p[1]), p[2] * k]; }, handLen: .165 * D.handScale * k, cane: (D.cane || 0) * k,
  };
  D.fit.frontZ = frontOf(D.fit.coat); D.fit.backZ = backOf(D.fit.coat);
  return D;
}
/** The card, lying flat with its back up. */
function photoCard(b, D, lod) {
  if (lod) return; b.skin = D.W.photo; cardShape(b, 1.2, 1 / D.size);
}
function cardShape(b, y, k) {
  b.paint(mix(PAL.bone, PAL.concrete, .18), { gloss: .04 }).box({ w: PHOTO.w * k, h: .0016, d: PHOTO.h * k, y: y - .0008, ch: .0005 });
  b.paint(mix(PAL.bone, PAL.concrete, .45)); for (const [z, l] of [[.052, .038], [.044, .026]]) b.box({ w: l, h: .0004, d: .0016, x: -.018, y: y + .0007, z: z * k }); // a stamp on the back, too small to read
}
/** The same card on its own (Builder, top at y = 0), to leave on the table once slidePhoto is over: place it at PHOTO in front of the actor, a hair above SPACE.table. */
export function buildPhoto() { const b = new Builder(); cardShape(b, 0, 1); return b; }

// ───────────────────────── proportions of the six ─────────────────────────
const MALE_HEAD = [
  [0, .060, .0515, .0825, -.060, 1.80], [.012, .066, .0590, .0912, -.070, 1.92], [.028, .076, .0640, .0868, -.078, 1.98], [.045, .086, .0670, .0880, -.084, 2.02], [.070, .100, .0695, .0870, -.091, 2.05], [.095, .114, .0712, .0862, -.096, 2.1],
  [.118, .128, .0715, .0876, -.099, 2.2], [.136, .141, .0725, .0920, -.100, 2.3], [.160, .162, .0755, .0930, -.1005, 2.3], [.185, .185, .0765, .0885, -.099, 2.2], [.205, .205, .0700, .0760, -.090, 2.1], [.222, .222, .0530, .0530, -.066, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];
const FEMALE_HEAD = [
  [0, .058, .0410, .0800, -.060, 1.6], [.012, .064, .0480, .0882, -.068, 1.7], [.028, .074, .0542, .0848, -.076, 1.8], [.045, .086, .0592, .0868, -.083, 1.9], [.070, .100, .0656, .0865, -.090, 2], [.095, .114, .0702, .0862, -.095, 2.1],
  [.118, .128, .0710, .0880, -.098, 2.2], [.136, .141, .0720, .0912, -.099, 2.25], [.160, .162, .0745, .0922, -.0995, 2.25], [.185, .185, .0755, .0875, -.098, 2.2], [.205, .205, .0690, .0750, -.089, 2.1], [.222, .222, .0525, .0525, -.065, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];
/** f(height) => [width factor, front shift, back shift]. */
const reshape = (K, f) => K.map((r) => { const [w, zf = 0, zb = 0] = f(r[0]); return [r[0], r[1], r[2] * w, r[3] + zf, r[4] + zb, r[5]]; });
const HEAVY_BROW = [[.0120, .1338], [.0240, .1402], [.0385, .1420], [.0512, .1350], [.0492, .1336], [.0375, .1364], [.0240, .1342], [.0120, .1286]];
const FINE_BROW = [[.0140, .1376], [.0265, .1430], [.0395, .1442], [.0520, .1382], [.0505, .1374], [.0390, .1412], [.0265, .1398], [.0140, .1346]];
const move = (poly, dy, thick = 1, inner = 0) => { const m = (i) => (poly[i][1] + poly[7 - i][1]) / 2; return poly.map(([u, v], i) => { const c = m(i); return [u + inner, c + (v - c) * thick + dy]; }); };

const MAN = { rootY: .95, spineY: 1.06, chestY: 1.24, neckY: 1.495, headY: 1.553, headZ: .010, headS: 1.03, faceY: 1, faceX: 1, legK: 1.045, size: 1, hipX: .088, hipY: .93, kneeY: .50, ankleY: .085, heel: -.068, ball: .105, handScale: .93, legR: .088, calfR: .082 };
const WOMAN = { rootY: .905, spineY: 1.00, chestY: 1.165, neckY: 1.415, headY: 1.484, headZ: .010, headS: .95, faceY: 1, faceX: 1, legK: 1.05, size: 1, hipX: .078, hipY: .885, kneeY: .475, ankleY: .090, heel: -.056, ball: .085, handScale: .82, legR: .076, calfR: .076 };

/** Opening of a head: everything inside is in head units. */
const onHead = (b, D, fn) => b.at({ y: D.headY, z: D.headZ, sx: D.headS * D.faceX, sy: D.headS * D.faceY, sz: D.headS }, fn);
/** Shirt, collar and tie seen in the opening of a coat that closes at y0. */
function shirtFront(b, D, front, lod, y0, shirt, tie, knot = 1) {
  const o = lod ? 1.6 : 1, step = lod ? 9 : .038, hi = !lod;
  b.paint(shirt);
  patch(b, front, densify([[0, y0 + .006], [.026, lerp(y0, 1.40, .42)], [.055, 1.40], [.060, 1.490], [.030, 1.512], [-.030, 1.512], [-.060, 1.490], [-.055, 1.40], [-.026, lerp(y0, 1.40, .42)]], step * 1.4), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.38] });
  neckRings(b, lod ? [[1.50, .059], [1.541, .0605], [1.497, .070]] : [[1.485, .0590], [1.534, .0580], [1.5415, .0602], [1.538, .0635], [1.500, .0700], [1.496, .0660]], -.018, .25, lod ? 8 : 18, { capStart: false, capEnd: false });
  if (tie != null) {
    b.paint(tie, { k: 1.1, gloss: .05 });
    patch(b, front, densify([[-.0115, 1.476], [.0115, 1.476], [.021, 1.36], [.023, y0 + .02], [-.023, y0 + .02], [-.021, 1.36]], step), { off: .0065 * o, th: .008, inner: hi ? [.5] : [], puff: .0025 });
    patch(b, front, [[-.0175 * knot, 1.510], [.0175 * knot, 1.510], [.0115, 1.471], [-.0115, 1.471]], { off: .0145 * o, th: .016, bevel: .003, puff: .004 });
  }
  if (hi) for (const s of [1, -1]) b.at({ sx: s }, () => { b.paint(shirt); patch(b, front, [[.006, 1.516], [.030, 1.510], [.046, 1.494], [.041, 1.452], [.013, 1.487]], { off: .0105, th: .010, bevel: .0015 }); });
}
/** Notched lapels with the fold line rolling down to y0, and the collar behind the neck. w widens them. */
function lapels(b, D, front, lod, y0, col, w = 1, gloss = 0) {
  const o = lod ? 1.6 : 1, step = lod ? 9 : .038, hi = !lod, Y = (y) => lerp(y0, 1.399, (y - 1.198) / .201);
  b.paint(col, { gloss });
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const lift = (s > 0 ? .0125 : .0105) * o; // the left lapel lies over the right where they cross
    patch(b, front, densify([[-.006, y0], [.036, Y(1.250)], [.075 * w, Y(1.320)], [.110 * w, 1.399], [.066, 1.412], [.052, 1.470], [.036, 1.400], [.014, Y(1.300)]], step), { off: lift, th: .012, bevel: .003, inner: hi ? [.55] : [], c: [.048, Y(1.360)], puff: .002, roll: (u, v) => .0065 * ss(.045, .105, u) * ss(Y(1.235), Y(1.320), v) });
    patch(b, front, densify([[.050, 1.418], [.066, 1.414], [.094 * lerp(1, w, .5), 1.438], [.099 * lerp(1, w, .5), 1.468], [.087, 1.499], [.066, 1.512], [.052, 1.474]], step), { off: .0170 * o, th: .017, bevel: .003, inner: hi ? [.5] : [] });
  });
  collarWrap(b, { a0: .88, rx: .0745, rz: .0705, cz: -.018, y: 1.515, rise: .012, sec: [[-.002, -.024], [0, .021], [.006, .027], [.013, .020], [.029, -.030], [.023, -.034]] }, lod ? 6 : 14);
}
const manNeck = (b, D, lod, tone, w = 1, cord = .0032) => { b.skin = D.W.neck; b.paint(mix(tone, PAL.umber, .10)); neck(b, (lod ? [[1.45, .060, -.018], [1.55, .0530, -.013], [1.615, .0505, -.007]] : [[1.45, .060, -.018], [1.50, .0550, -.018], [1.535, .0530, -.015], [1.57, .0515, -.011], [1.615, .0505, -.007]]).map(([y, r, z]) => [y, r * w, z]), lod ? 8 : 20, cord); };
const womanNeck = (b, D, lod, tone, w = 1, cord = .0026) => { b.skin = D.W.neck; b.paint(mix(tone, PAL.umber, .10)); neck(b, (lod ? [[1.37, .048, -.012], [1.47, .0415, -.008], [1.540, .0405, -.002]] : [[1.37, .048, -.012], [1.42, .0440, -.011], [1.46, .0415, -.009], [1.50, .0405, -.005], [1.540, .0405, -.002]]).map(([y, r, z]) => [y, r * w, z]), lod ? 8 : 20, cord); };

// ───────────────────────── 1. the executive ─────────────────────────
// Broad, upright, well fed and well tailored. Grey at the temples, hair brushed straight back.
const SKIN_1 = mix(PAL.skinA, PAL.umber, .38);
const EXEC = finish({
  ...MAN, legK: 1.075, size: 1, hem: .795, hinge: .93, fold: .0035, lean: 1.4, swing: .006, shoulder: [.196, 1.440, -.008], elbow: [.260, 1.147, -.012], wrist: [.288, .885, .023], handScale: .95,
  shape: [[.795, .197, .152, -.160, 2.5], [.86, .193, .152, -.157, 2.5], [.93, .186, .150, -.152, 2.4], [1.02, .178, .150, -.140, 2.4], [1.10, .176, .148, -.134, 2.5], [1.20, .186, .146, -.140, 2.5], [1.30, .200, .147, -.146, 2.6], [1.37, .208, .138, -.148, 2.6], [1.42, .209, .121, -.141, 2.5], [1.455, .203, .099, -.126, 2.4], [1.483, .168, .074, -.104, 2.3], [1.503, .118, .058, -.088, 2.2], [1.52, .076, .050, -.078, 2.1]],
});
EXEC.head = {
  F: { socket: .95, brow: 1.05, cheek: .8, hollow: .4, lip: 1.15, lipW: .0250, chin: 1.3, nose: 1, noseW: 1.28, fold: 1, furrow: .5 }, ears: true, eye: { w: .0150, up: .0051, down: .0041, tilt: .0002, iris: .0062, lash: .9, wing: 1.02, bag: 1 },
  brow: move(HEAVY_BROW, .0004, 1.05), tone: { skin: SKIN_1, lip: mix(SKIN_1, PAL.oxblood, .34), lid: mix(SKIN_1, PAL.ink, .40), brow: mix(PAL.hairA, PAL.granite, .35), beard: .05, socket: .26, flush: .16, smile: -.0004, iris: mix(PAL.umber, PAL.ink, .35) },
};
EXEC.head.form = headForm(reshape(MALE_HEAD, (v) => [1 + .075 * ss(.10, .03, v), .001 * ss(.03, 0, v)]), EXEC.head.F);

function execHair(b, H, lod) {
  const grey = mix(PAL.granite, PAL.steel, .4), dark = mix(PAL.hairA, PAL.slate, .28);
  b.paint(dark);
  hairShell(b, H.form, [[0, .196], [.40, .201], [.62, .203], [.85, .180], [1.05, .152], [1.20, .116], [1.40, .113], [1.50, .134], [1.75, .136], [1.95, .104], [2.30, .034], [2.70, .006], [PI, .004]], (u, d) => .0034 + .0072 * ss(.05, .7, u) + .0020 * ss(.6, .2, d) * ss(.3, 0, u), lod ? 12 : 32, lod ? [0, .4, .8, 1] : [0, .14, .32, .52, .72, .9, 1]);
  const back = (x, w) => [[[x, .066, .004], [x * 1.15, .046, .009], [x * 1.25, .010, .007], [x * 1.15, -.036, .003], [x * .9, -.072]].map(crown), w];
  locks(b, [back(0, .036), back(.024, .036), back(-.024, .036), back(.045, .032), back(-.045, .032)], [dark, mix(dark, grey, .28), mix(dark, PAL.ink, .15), mix(dark, grey, .45), mix(dark, grey, .45)], lod, .0085, [0, 3, 4]);
  if (lod) return;
  // Temples swept back over the ears, nearly silver.
  for (const s of [1, -1]) locks(b, [[[[.064 * s, .182, .034], [.0785 * s, .176, .004], [.0790 * s, .168, -.036], [.060 * s, .158, -.080]], .026], [[[.0725 * s, .160, .022], [.0800 * s, .154, -.006], [.0780 * s, .144, -.042], [.056 * s, .132, -.088]], .024]], [grey, mix(grey, PAL.steel, .4)], 0, .0058, []);
  locks(b, [[[[0, .244, -.050], [.002, .206, -.1000], [.002, .150, -.1115], [0, .098, -.1050]], .046], [[[.034, .234, -.046], [.044, .196, -.0885], [.044, .144, -.0990], [.038, .098, -.0950]], .042], [[[-.034, .234, -.046], [-.044, .196, -.0885], [-.044, .144, -.0990], [-.038, .098, -.0950]], .042]], [dark, mix(dark, grey, .3), mix(dark, grey, .3)], 0, .0065, []);
}
function buildExec(lod) {
  distant = lod > 0;
  const b = new Builder(), D = EXEC, W = D.W, H = D.head, hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .038, cloth = mix(PAL.slate, PAL.navy, .62), light = mix(PAL.slate, PAL.navy, .44), lining = mix(PAL.oxblood, PAL.umber, .2), front = frontOf(D.coat), back = backOf(D.coat);
  onHead(b, D, () => { buildHead(b, H, lod, W); b.skin = W.head; execHair(b, H, lod); });
  manNeck(b, D, lod, SKIN_1, 1.08);
  seatOf(b, D, cloth, lod, 1.05);
  b.skin = W.coat; coatBody(b, D, lod, cloth, lining);
  shirtFront(b, D, front, lod, 1.105, PAL.white, PAL.oxblood, 1.12);
  lapels(b, D, front, lod, 1.098, light, 1.12);
  b.paint(cloth);
  // One button; below it the fronts part and curve away.
  const edge = (y) => .010 - .052 * ss(1.02, .80, y) ** 1.4;
  strip(b, front, lod ? [1.105, .95, .80] : [1.105, 1.07, 1.03, .99, .95, .91, .87, .835, .800], (y) => { const u = -edge(y); return [[u - .020, -.005], [u - .020, .0045 * o], [u - .0175, .0066 * o], [u + .012, .0060 * o], [u + .046, -.004]]; });
  if (hi) {
    vent(b, D, back, .93, cloth, lining);
    b.paint(PAL.ink, { gloss: .22 }); patch(b, front, disc(-.004, 1.072, .0115), { off: .0112, th: .008, bevel: .0025, puff: -.0008 });
    b.paint(light); patch(b, front, [[.086, 1.312], [.140, 1.322], [.140, 1.301], [.086, 1.291]], { off: .0055, th: .009 });
    b.paint(PAL.cream); patch(b, front, [[.092, 1.312], [.134, 1.320], [.130, 1.334], [.118, 1.329], [.104, 1.336]], { off: .0050, th: .009, bevel: .0015 });
  }
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.skin = W.coat; b.paint(light); patch(b, front, densify([[.072, .967], [.150, .978], [.151, .930], [.072, .919]], hi ? .03 : 9), { off: .0062 * o, th: .009, bevel: .0025 });
    const arm = cutSleeve(D, 1, .94), k = armLen(D) / .5637;
    b.skin = W.arm(s, false); b.paint(cloth); sleeve(b, D, lod ? thin(arm) : arm, lod ? 6 : 12, { capEnd: false });
    if (hi) {
      b.paint(PAL.white); sleeve(b, D, [[.525 * k, .034, .038], [.5655 * k, .0350, .0385], [.5675 * k, .0325, .036], [.550 * k, .029, .033], [.551 * k, .015, .019]], 10, { capStart: false, capEnd: false, colorAt: (i) => (i > 2 ? PAL.umber : null) });
      b.paint(PAL.steel, { gloss: .5 }); if (s > 0) sleeve(b, D, [[.571 * k, .0195, .0265], [.572 * k, .0220, .0290], [.583 * k, .0220, .0290], [.584 * k, .0195, .0265]], 12, { capStart: false, capEnd: false }); // watch strap
    }
    hand(b, D, s, lod, SKIN_1, { fat: 1.06, nails: mix(SKIN_1, PAL.skinB, .45) });
    const leg = cutLeg(D, 1.02, 1); b.skin = W.leg(s); b.paint(cloth); trouser(b, D, lod ? [0, 3, 5, 8, 10, 13, 15].map((i) => leg[i]) : leg, lod ? 8 : 12, .0075, { capEnd: false });
    b.skin = W.shoe(s); shoe(b, D, lod, ...OXFORD, PAL.ink, mix(PAL.umber, PAL.ink, .6), { welt: mix(PAL.umber, PAL.ink, .3), cap: [.129, mix(PAL.ink, PAL.soot, .5)], gloss: .34 });
  });
  photoCard(b, D, lod);
  return D.stretch(b);
}

// ───────────────────────── 2. the cold, elegant one ─────────────────────────
// A tall white column. Squared shoulders, long neck, black gloves, hair drawn tight into a low knot.
const SKIN_2 = mix(PAL.skinB, PAL.bone, .42);
const COLD = finish({
  ...WOMAN, legK: 1.10, size: 1, headY: 1.500, faceY: 1.045, faceX: .95, headS: .94, hem: .330, hinge: .885, fold: .0075, lean: 1.1, swing: .012, shoulder: [.166, 1.356, -.008], elbow: [.224, 1.083, -.012], wrist: [.246, .840, .020], handScale: .84,
  shape: [[.330, .198, .162, -.180, 2.2], [.50, .184, .152, -.168, 2.2], [.70, .168, .140, -.153, 2.2], [.84, .157, .128, -.141, 2.2], [.92, .149, .120, -.130, 2.2], [1.00, .134, .107, -.112, 2.2], [1.05, .127, .101, -.104, 2.2], [1.10, .133, .108, -.107, 2.2], [1.16, .147, .122, -.114, 2.3], [1.22, .158, .122, -.118, 2.5], [1.28, .170, .110, -.120, 2.6], [1.335, .179, .092, -.113, 2.7], [1.368, .170, .076, -.102, 2.5], [1.388, .128, .060, -.088, 2.3], [1.406, .088, .050, -.074, 2.1], [1.422, .062, .045, -.066, 2]],
});
COLD.head = {
  F: { socket: 1.1, brow: .6, cheek: 1.5, hollow: 1.5, lip: 1.0, lipW: .0215, chin: 1.0, nose: .95, noseW: .78, hump: .0012, fold: .35 }, ears: true, earX: .0675, earS: .92, eye: { w: .0168, up: .0054, down: .0040, tilt: .0022, iris: .0064, lash: 1.45, wing: 1.20, bag: 0 },
  brow: move(FINE_BROW, .0012, .85), tone: { skin: SKIN_2, lip: mix(SKIN_2, PAL.oxblood, .86), lid: mix(SKIN_2, PAL.umber, .62), brow: PAL.hairA, beard: 0, socket: .30, gaunt: .16, flush: .10, smile: -.0002, iris: mix(PAL.slate, PAL.steel, .55) },
};
COLD.head.form = headForm(reshape(FEMALE_HEAD, (v) => [1 - .03 * ss(.09, .05, v) + .03 * bell(v - .098, .014), .0015 * ss(.03, 0, v)]), COLD.head.F);

function coldHair(b, H, lod) {
  const base = mix(PAL.hairA, PAL.ink, .45), light = mix(PAL.bone, PAL.steel, .35);
  b.paint(base, { gloss: .10 });
  hairShell(b, H.form, [[0, .186], [.45, .188], [.75, .174], [1.0, .150], [1.22, .128], [1.45, .134], [1.75, .134], [2.0, .094], [2.4, .052], [PI, .040]], (u) => .0030 + .0050 * ss(0, .5, u), lod ? 12 : 32, lod ? [0, .4, .8, 1] : [0, .12, .30, .52, .74, .92, 1]);
  // Combed from the brow straight back and down to the knot; one lock has gone white.
  const L = [
    [[[-.012, .208, .075], [-.020, .243, .020], [-.018, .222, -.072], [-.008, .150, -.112], [0, .088, -.118]], .038],
    [[[.016, .208, .075], [.024, .242, .020], [.022, .221, -.072], [.010, .150, -.112], [0, .088, -.118]], .034],
    [[[.043, .200, .062], [.062, .214, .012], [.056, .186, -.066], [.030, .126, -.106], [.006, .084, -.116]], .036],
    [[[-.043, .200, .062], [-.062, .214, .012], [-.056, .186, -.066], [-.030, .126, -.106], [-.006, .084, -.116]], .036],
    [[[.066, .172, .040], [.079, .166, -.006], [.068, .134, -.068], [.034, .098, -.104]], .034], [[[-.066, .172, .040], [-.079, .166, -.006], [-.068, .134, -.068], [-.034, .098, -.104]], .034],
  ];
  locks(b, L, [base, light, mix(base, PAL.hairA, .5), mix(base, PAL.hairA, .3), base, base], lod, .0052, [1, 2, 3], .12);
  // The knot: a coil wound on itself.
  const coil = (n, r0, r1, z0, z1, t0, t1) => Array.from({ length: n }, (_, i) => { const u = i / (n - 1), a = lerp(t0, t1, u), r = lerp(r0, r1, u); return [Math.cos(a) * r, .068 + Math.sin(a) * r * .86, lerp(z0, z1, u)]; });
  b.paint(base, { gloss: .10 }).ball({ r: .030, x: 0, y: .068, z: -.122, sz: .8, seg: lod ? 7 : 12, rows: lod ? 4 : 7 });
  if (!lod) { b.paint(mix(base, PAL.hairA, .5), { gloss: .12 }).tube(coil(18, .0270, .0090, -.124, -.146, .4, .4 + TAU * 1.55), (t) => .0118 - .0035 * t, 7); b.paint(light, { gloss: .10 }).tube(coil(9, .0300, .0240, -.127, -.133, 1.0, 4.4), (t) => .0024 + .0014 * Math.sin(PI * t), 5); }
}
function buildCold(lod) {
  distant = lod > 0;
  const b = new Builder(), D = COLD, W = D.W, H = D.head, hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .040, cloth = mix(PAL.bone, PAL.white, .35), shade = mix(PAL.bone, PAL.concrete, .28), lining = mix(PAL.oxblood, PAL.ink, .15), black = mix(PAL.ink, PAL.soot, .3), front = frontOf(D.coat), back = backOf(D.coat);
  onHead(b, D, () => { buildHead(b, H, lod, W); b.skin = W.head; coldHair(b, H, lod); });
  womanNeck(b, D, lod, SKIN_2, .96, .0030);
  seatOf(b, D, black, lod, .92);
  b.skin = W.coat; coatBody(b, D, lod, cloth, lining);
  // Black roll-neck, high under the jaw.
  b.paint(black);
  neckRings(b, lod ? [[1.395, .053], [1.455, .0535], [1.476, .050], [1.455, .044]] : [[1.385, .0530], [1.415, .0520], [1.4180, .0540], [1.4340, .0545], [1.4365, .0530], [1.4560, .0530], [1.4720, .0520], [1.4770, .0490], [1.4700, .0450], [1.4450, .0435]], -.011, .16, lod ? 8 : 18, { capStart: false, capEnd: false });
  patch(b, front, densify([[-.010, 1.150], [.022, 1.235], [.050, 1.335], [.058, 1.390], [.030, 1.411], [-.030, 1.411], [-.058, 1.390], [-.056, 1.335], [-.040, 1.235]], step * 1.3), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.32] });
  // Closed far over to one side by a single long edge.
  b.paint(cloth);
  const edge = curve([[.33, .088], [.80, .080], [1.05, .066], [1.13, .040], [1.165, .010]]);
  strip(b, front, lod ? [1.16, 1.0, .885, .62, .333] : [1.162, 1.13, 1.09, 1.05, 1.0, .95, .90, .85, .78, .70, .61, .52, .43, .333], (y) => { const u = edge(y)[0]; return [[u, -.005], [u, .0050 * o], [u - .0025, .0074 * o], [u - .045, .0060 * o], [u - .090, -.004]]; });
  if (hi) {
    vent(b, D, back, .66, cloth, lining);
    b.paint(black, { gloss: .30 }); for (const y of [1.075, 1.010]) patch(b, front, disc(edge(y)[0] - .022, y, .0098), { off: .0118, th: .008, bevel: .002, puff: .001 });
    b.paint(shade); for (const u of [-.062]) strip(b, front, [1.155, 1.10, 1.05, 1.0, .94, .88], () => [[u - .0030, -.004], [u - .0012, .0024], [u + .0012, .0024], [u + .0030, -.004]]); // a raised seam from bust to hip
  }
  // Long shawl collar: one unbroken line from the nape to the waist, wide at the shoulder.
  b.paint(shade);
  for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, front, densify([[-.004, 1.142], [.046, 1.190], [.092, 1.262], [.121, 1.330], [.113, 1.368], [.082, 1.402], [.058, 1.404], [.047, 1.345], [.028, 1.262], [.010, 1.196]], step), { off: (s < 0 ? .0145 : .0118) * o, th: .014, bevel: .003, inner: hi ? [.6, .3] : [], c: [.062, 1.310], puff: .002, roll: (u, v) => .0075 * ss(.050, .115, u) * ss(1.17, 1.28, v) }));
  collarWrap(b, { a0: .80, rx: .064, rz: .060, cz: -.012, y: 1.412, rise: .010, sec: [[-.002, -.024], [.004, .036], [.010, .043], [.018, .034], [.042, -.026], [.034, -.032]] }, lod ? 6 : 16);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const arm = cutSleeve(D, .86, .84), k = armLen(D) / .5637;
    // A firm shoulder: the sleeve head stands a little proud of the coat.
    b.skin = W.arm(s, false); b.paint(cloth); sleeve(b, D, lod ? thin(arm) : arm.map((r, i) => (i > 1 && i < 5 ? [r[0], r[1] * 1.07, r[2] * 1.03, r[3]] : r)), lod ? 6 : 12, { capEnd: false });
    if (hi) { b.paint(shade); sleeve(b, D, [[.500 * k, .0405, .0445], [.503 * k, .0440, .0480], [.549 * k, .0435, .0475], [.5530 * k, .0410, .0450], [.552 * k, .034, .038]], 12, { capStart: false, capEnd: false }); b.paint(black, { gloss: .16 }); sleeve(b, D, [[.520 * k, .0270, .0320], [.560 * k, .0255, .0310], [.5625 * k, .0240, .0295], [.575 * k, .0200, .0265]], 10, { capStart: false, capEnd: false }); }
    hand(b, D, s, lod, black, { gloss: .16, fat: .98 });
    const leg = cutLeg(D, .86, .80); b.skin = W.leg(s); b.paint(black); trouser(b, D, lod ? [0, 3, 5, 8, 10, 13, 15].map((i) => leg[i]) : leg, lod ? 8 : 12, .006, { capEnd: false });
    b.skin = W.shoe(s); shoe(b, D, lod, ...HEELED, black, PAL.ink, { gloss: .34 });
  });
  photoCard(b, D, lod);
  return D.stretch(b);
}

// ───────────────────────── 3. the heavy ─────────────────────────
// A wall of a man: no neck to speak of, belly first, shaved head, full beard, padded jacket over a hood.
const SKIN_3 = mix(PAL.skinB, PAL.rust, .16);
const HEAVY = finish({
  ...MAN, legK: .99, size: 1.03, headY: 1.548, headZ: .022, headS: 1.06, hipX: .104, hem: .815, hinge: .90, legR: .105, calfR: .095, shoulder: [.232, 1.430, -.008], elbow: [.318, 1.142, -.012], wrist: [.348, .888, .030], handScale: 1.06, quilt: .0865, puff: .017,
  shape: [[.815, .222, .200, -.172, 2.2], [.87, .234, .218, -.178, 2.2], [.95, .240, .232, -.176, 2.2], [1.04, .240, .234, -.168, 2.2], [1.12, .238, .222, -.164, 2.3], [1.22, .238, .200, -.168, 2.4], [1.31, .243, .180, -.174, 2.5], [1.38, .243, .160, -.170, 2.5], [1.43, .234, .134, -.157, 2.4], [1.465, .212, .108, -.138, 2.3], [1.492, .168, .084, -.114, 2.2], [1.510, .124, .072, -.098, 2.1], [1.528, .094, .064, -.088, 2]],
}, [.818, ...Array.from({ length: 27 }, (_, i) => .815 + .0216 * (i + 1)), 1.425, 1.447, 1.465, 1.480, 1.492, 1.502, 1.512, 1.528]);
HEAVY.head = {
  F: { socket: .8, brow: 1.45, cheek: .95, hollow: 0, lip: .85, lipW: .0245, chin: .9, nose: 1.02, noseW: 1.42, fold: .7, furrow: .7, crook: .0036 }, neckR: 1.45, ears: true, earX: .0715, earS: .95, earOut: .14, eye: { w: .0142, up: .0045, down: .0038, tilt: -.0004, iris: .0058, lash: .85, wing: 1.02, bag: 1 },
  brow: move(HEAVY_BROW, -.0022, 1.25), tone: { skin: SKIN_3, lip: mix(SKIN_3, PAL.oxblood, .34), lid: mix(SKIN_3, PAL.umber, .55), brow: mix(PAL.hairB, PAL.umber, .45), beard: 0, socket: .30, flush: .42, smile: -.0012, iris: mix(PAL.slate, PAL.copper, .4) },
};
HEAVY.head.form = headForm(reshape(MALE_HEAD, (v) => [1 + .20 * ss(.115, .03, v) + .025 * ss(.10, .14, v), .002 * ss(.04, 0, v), -.004 * bell(v - .07, .04)]), HEAVY.head.F);

/** A full beard: grown from one cheek round the jaw to the other, thickest under the chin. top(d) is its upper edge at angle d from the front. */
function beard(b, H, lod, col, T, top) {
  const L = curve(top), n = lod ? 10 : 30, form = H.form;
  const row = (u, q) => Array.from({ length: n }, (_, j) => {
    const a = lerp(-.42, PI + .42, j / (n - 1)), d = Math.abs(a - HALF), side = ss(1.98, 1.45, d), v = Math.max(.002, lerp(L(d)[0], -.002, u)), p = form(a, v), o = q < 0 ? q : q * T * (.30 + .70 * side) * (1 + .10 * Math.cos(9 * a + 5 * u));
    return add(p, unit([p[0], (v - .075) * .9, p[2] + .02]), o);
  });
  const rows = (lod ? [[0, -.003], [.12, .5], [.6, .9], [1, 1]] : [[0, -.003], [.03, .20], [.12, .48], [.28, .70], [.48, .86], [.70, .98], [.88, 1.05], [1, 1.02]]).map(([u, q]) => row(u, q)), last = rows[rows.length - 1];
  for (const [k, dy] of lod ? [[.62, -.008]] : [[.90, -.0085], [.70, -.0105], [.50, -.004]]) rows.push(last.map((p) => [p[0] * k, p[1] + dy, ZC + (p[2] - ZC) * k]));
  b.paint(col).loft(rows, { closed: false });
}
function buildHeavy(lod) {
  distant = lod > 0;
  const b = new Builder(), D = HEAVY, W = D.W, H = D.head, hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .038, cloth = mix(PAL.bottle, PAL.ink, .30), rib = mix(PAL.bottle, PAL.ink, .66), fleece = mix(PAL.granite, PAL.slate, .35), jean = mix(PAL.denim, PAL.ink, .48), hair = mix(PAL.hairB, PAL.umber, .35), front = frontOf(D.coat), back = backOf(D.coat);
  onHead(b, D, () => {
    buildHead(b, H, lod, W); b.skin = W.head;
    // Clipped to the skin, with a hairline that is losing ground.
    b.paint(mix(SKIN_3, PAL.umber, .42));
    hairShell(b, H.form, [[0, .206], [.35, .208], [.60, .186], [.85, .176], [1.05, .150], [1.20, .114], [1.40, .113], [1.50, .134], [1.75, .136], [1.95, .104], [2.30, .034], [2.70, .006], [PI, .004]], (u) => .0010 + .0010 * u, lod ? 12 : 30, lod ? [0, .5, 1] : [0, .2, .5, .8, 1]);
    b.skin = W.face; beard(b, H, lod, hair, .0135, [[0, .0325], [.24, .0335], [.36, .0400], [.47, .0590], [.62, .0660], [.90, .0800], [1.25, .1010], [1.60, .1160], [2.0, .1160]]);
    if (hi) {
      const face = frontOf(H.form); b.skin = W.head; b.paint(mix(hair, PAL.umber, .2)); // moustache, combed down over the lip
      for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, face, densify([[.0004, .0560], [.0080, .0622], [.0175, .0605], [.0270, .0520], [.0325, .0400], [.0270, .0385], [.0215, .0470], [.0110, .0512], [.0006, .0508]], .008), { off: .0062, th: .010, bevel: .0012, inner: [.55], puff: .0016, flat: true, c: [.0170, .0545] }));
    }
  });
  manNeck(b, D, lod, SKIN_3, 1.36, .0016);
  seatOf(b, D, jean, lod, 1.36);
  b.skin = W.coat; coatBody(b, D, lod, cloth, PAL.soot, .07);
  // Ribbed waistband, open zip, hooded sweatshirt inside.
  b.paint(rib); girdle(b, D, lod ? [[.819, -.002], [.822, .013], [.868, .013], [.872, -.002]] : [[.818, -.004], [.820, .010], [.832, .0135], [.852, .0135], [.866, .011], [.870, -.004]], lod ? 16 : 36);
  b.paint(fleece);
  patch(b, front, densify([[-.012, 1.185], [.012, 1.185], [.036, 1.30], [.066, 1.42], [.076, 1.495], [.040, 1.520], [-.040, 1.520], [-.076, 1.495], [-.066, 1.42], [-.036, 1.30]], step * 1.3), { off: .0035 * o, th: .012, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.40] });
  collarWrap(b, { a0: 1.18, rx: .084, rz: .080, cz: -.012, y: 1.512, rise: .016, sag: .022, fat: .85, sec: [[-.006, -.020], [-.004, .016], [.008, .034], [.026, .030], [.038, .006], [.030, -.026], [.010, -.034]] }, lod ? 7 : 20);
  if (hi) {
    patch(b, back, densify([[-.102, 1.476], [-.060, 1.500], [.060, 1.500], [.102, 1.476], [.080, 1.380], [.030, 1.318], [0, 1.306], [-.030, 1.318], [-.080, 1.380]], .036), { off: .016, th: .030, bevel: .006, inner: [.72, .42], puff: .026, c: [0, 1.42] });
    b.paint(mix(PAL.cream, PAL.concrete, .4)); for (const s of [1, -1]) b.at({ sx: s }, () => b.tube([1.470, 1.440, 1.405, 1.372, 1.345 - s * .012].map((y, i) => { const p = onSurf(front, .030 + [.004, .001, 0, .002, .006][i], y, .0095); return p; }), taper([.0026, .0030, .0030, .0030, .0042]), 6));
  }
  b.paint(rib);
  for (const s of [1, -1]) { // zip edges running up into a soft stand collar
    const u = (y) => s * lerp(.0055, .074, ss(1.17, 1.50, y));
    strip(b, front, lod ? [1.49, 1.18, .87] : [1.500, 1.45, 1.40, 1.34, 1.28, 1.22, 1.16, 1.08, 1.00, .93, .872], (y) => { const c = u(y); return [[c - .0085, -.006], [c - .0085, .0085 * o], [c, .0115 * o], [c + .0085, .0085 * o], [c + .0085, -.006]]; });
    if (hi) { b.paint(rib); patch(b, front, [[s * .118, 1.055], [s * .128, 1.060], [s * .176, .925], [s * .166, .920]], { off: .0045, th: .010, bevel: .002 }); }
  }
  if (hi) { b.paint(PAL.steel, { gloss: .4 }); strip(b, front, [1.176, 1.08, .98, .872], () => [[-.0022, .004], [-.0022, .0128], [.0022, .0128], [.0022, .004]]); patch(b, front, [[-.0045, 1.176], [.0045, 1.176], [.0050, 1.142], [-.0050, 1.142]], { off: .0165, th: .004, bevel: .001 }); }
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const k = armLen(D) / .5637, q = [[-.046, .014, .016], [-.041, .044, .050], [-.024, .076, .083], [.004, .0900, .0960], [.034, .0890, .0950], [.060, .0770, .0830], [.066, .0770, .0830], [.092, .0870, .0920], [.122, .0855, .0905], [.146, .0735, .0790], [.152, .0735, .0790], [.178, .0825, .0870], [.208, .0805, .0850], [.232, .0690, .0740], [.262, .0750, .0790, -.06], [.300, .0760, .0800, .05], [.322, .0655, .0700], [.328, .0655, .0700], [.356, .0735, .0770], [.388, .0715, .0750], [.412, .0610, .0650], [.440, .0670, .0700], [.476, .0650, .0680], [.498, .0510, .0540], [.502, .0440, .0490], [.548, .0410, .0460], [.5530, .0385, .0435], [.530, .033, .037], [.531, .015, .019]];
    b.skin = W.arm(s, false); b.paint(cloth, { gloss: .07 }); sleeve(b, D, (lod ? thin(thin(q)) : q).map(([t, x, z, f]) => [t * k, x, z, f]), lod ? 6 : 13, { capEnd: false, colorAt: (i) => (hi && i >= 24 ? rib : null) });
    hand(b, D, s, lod, SKIN_3, { fat: 1.24, nails: mix(SKIN_3, PAL.bone, .4) });
    const leg = cutLeg(D, 1.34, 1.18); b.skin = W.leg(s); b.paint(jean); trouser(b, D, lod ? [0, 3, 5, 8, 10, 13, 15].map((i) => leg[i]) : leg, lod ? 8 : 14, 0, { capEnd: false });
    if (hi) { b.paint(mix(jean, PAL.ink, .35)); b.tube([.90, .74, .56, .40, .26, .14].map((y) => [D.hipX + .0705 * lerp(1, 1.24, ss(.2, .8, y)) + (y > .5 ? .001 : -.004), y, .002]), .0022, 5); } // outer seam
    b.skin = W.shoe(s); shoe(b, D, lod, ...CHUNKY, mix(PAL.umber, PAL.camel, .30), mix(PAL.ink, PAL.umber, .3), { welt: mix(PAL.camel, PAL.umber, .45), gloss: .06, s: 1.08 });
  });
  photoCard(b, D, lod);
  return D.stretch(b);
}

// ───────────────────────── 4. the tough one ─────────────────────────
// Compact, strong, never quite at rest. Short leather jacket, cropped hair pushed over to one side, a scar from brow to jaw.
const SKIN_4 = mix(PAL.skinA, PAL.skinB, .35);
const TOUGH = finish({
  ...WOMAN, legK: 1.06, size: 1.01, headS: .97, hipX: .084, hem: .905, hinge: .99, fold: .0030, lean: 2, swing: .006, legR: .084, calfR: .086, shoulder: [.166, 1.352, -.008], elbow: [.228, 1.083, -.012], wrist: [.254, .845, .022], handScale: .87,
  shape: [[.905, .151, .120, -.130, 2.3], [.935, .155, .122, -.132, 2.3], [.98, .146, .116, -.122, 2.3], [1.04, .140, .111, -.115, 2.3], [1.10, .147, .117, -.119, 2.3], [1.17, .160, .130, -.126, 2.4], [1.23, .169, .129, -.130, 2.5], [1.29, .176, .115, -.130, 2.5], [1.340, .176, .094, -.120, 2.5], [1.372, .156, .075, -.104, 2.4], [1.394, .120, .060, -.089, 2.2], [1.410, .086, .051, -.075, 2.1], [1.424, .064, .046, -.068, 2]],
});
TOUGH.head = {
  F: { socket: 1, brow: .85, cheek: 1.2, hollow: 1.1, lip: .92, lipW: .0225, chin: 1.15, nose: .92, noseW: .98, hump: .0014, fold: .35 }, ears: true, earX: .0680, earS: .90, eye: { w: .0156, up: .0055, down: .0043, tilt: .0010, iris: .0063, lash: 1.1, wing: 1.08, bag: 1 },
  brow: move(FINE_BROW, -.0020, 1.35), tone: { skin: SKIN_4, lip: mix(SKIN_4, PAL.oxblood, .36), lid: mix(SKIN_4, PAL.umber, .60), brow: mix(PAL.hairB, PAL.umber, .55), beard: 0, socket: .32, gaunt: .10, flush: .30, smile: -.0006, iris: mix(PAL.copper, PAL.slate, .35) },
};
TOUGH.head.form = headForm(reshape(FEMALE_HEAD, (v) => [1 + .075 * ss(.09, .035, v), 0]), TOUGH.head.F);

function toughHair(b, H, lod) {
  const sand = mix(PAL.sand, PAL.hairB, .45), root = mix(PAL.hairB, PAL.umber, .35), T = [sand, mix(sand, PAL.camel, .4), mix(sand, root, .45)];
  b.paint(root); // clipped short at the sides and back
  hairShell(b, H.form, [[0, .188], [.45, .190], [.75, .178], [.98, .150], [1.10, .120], [1.32, .100], [1.45, .134], [1.75, .134], [2.0, .096], [2.4, .040], [PI, .022]], (u) => .0022 + .0052 * ss(.30, .75, u), lod ? 12 : 30, lod ? [0, .4, .8, 1] : [0, .14, .32, .5, .7, .88, 1]);
  // Long on top, thrown from her right over to the left; it never lies quite flat.
  const c = (L) => L.map(crown);
  locks(b, [
    [c([[-.046, .052, .004], [-.018, .070, .020], [.020, .070, .022], [.054, .050, .012], [.076, .018, -.006]]), .040],
    [c([[-.054, .026, .003], [-.020, .040, .015], [.024, .042, .018], [.062, .022, .008], [.080, -.012, -.012]]), .044],
    [c([[-.056, -.004, .002], [-.018, .006, .012], [.026, .008, .015], [.062, -.012, .006], [.076, -.042, -.014]]), .044],
    [c([[-.050, -.036, .001], [-.014, -.028, .009], [.026, -.028, .011], [.056, -.048, .002], [.062, -.072, -.012]]), .042],
    [c([[-.036, .064, .006], [-.006, .080, .026], [.030, .078, .024]]).concat([[.056, .196, .078], [.066, .162, .070]]), .030],
    [c([[-.024, -.058, .002], [.006, -.058, .009], [.034, -.068, .002]]).concat([[.046, .176, -.096]]), .040],
    [c([[-.040, .040, .010], [-.004, .058, .025], [.036, .058, .022], [.066, .036, .008]]).concat([[.082, .172, .030]]), .022],
    [c([[-.044, .010, .009], [-.004, .024, .020], [.038, .026, .018], [.070, .006, .001]]).concat([[.083, .166, -.012]]), .022],
  ], T, lod, .0100, [0, 1, 2, 3], .06);
}
function buildTough(lod) {
  distant = lod > 0;
  const b = new Builder(), D = TOUGH, W = D.W, H = D.head, hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .036, hide = mix(PAL.oxblood, PAL.umber, .50), dark = mix(hide, PAL.ink, .42), knit = mix(PAL.concrete, PAL.bone, .30), cargo = mix(PAL.slate, PAL.umber, .42), front = frontOf(D.coat), back = backOf(D.coat);
  onHead(b, D, () => {
    buildHead(b, H, lod, W); b.skin = W.face;
    if (hi) { // the scar: a pale raised line through the right brow, past the eye, down over the cheekbone to the jaw
      const face = frontOf(H.form), at = ([u, v, l = .0004]) => { const p = face(u, v); return [p[0], p[1], p[2] + l]; }; b.paint(mix(SKIN_4, PAL.white, .42));
      b.tube([[-.0300, .1580], [-.0325, .1480], [-.0345, .1395, .0042], [-.0362, .1330, .0038], [-.0378, .1285, .0010]].map(at), taper([.0004, .0011, .0014, .0013, .0005]), 6);
      b.tube([[-.0405, .1070, .0006], [-.0420, .0980], [-.0425, .0870], [-.0410, .0760], [-.0380, .0650], [-.0360, .0545], [-.0330, .0440]].map(at), taper([.0005, .0013, .0016, .0015, .0013, .0011, .0004]), 6);
      b.paint(mix(SKIN_4, PAL.rust, .35)); b.tube([[-.0440, .1000, -.0001], [-.0446, .0870, -.0001], [-.0428, .0740, -.0001]].map(at), taper([.0005, .0011, .0005]), 5);
    }
    b.skin = W.head; toughHair(b, H, lod);
  });
  womanNeck(b, D, lod, SKIN_4, 1.12, .0036);
  seatOf(b, D, cargo, lod, 1.02);
  // Waist of the trousers and belt show under the short jacket.
  b.skin = W.pelvis; const waist = (y, q) => ring({ y, z: -.004, rx: .143 + q, rz: 1, front: .101 + q, back: .113 + q, n: lod ? 10 : 24, pow: 2.3 });
  b.paint(PAL.ink, { gloss: .12 }).loft([waist(.905, -.004), waist(.906, .004), waist(.940, .004), waist(.941, -.004)], { capStart: false, capEnd: false });
  b.skin = W.coat; coatBody(b, D, lod, hide, PAL.soot, .16);
  b.paint(knit);
  patch(b, front, densify([[-.020, .925], [.020, .925], [.046, 1.05], [.062, 1.20], [.060, 1.33], [.056, 1.388], [.030, 1.410], [-.030, 1.410], [-.056, 1.388], [-.060, 1.33], [-.062, 1.20], [-.046, 1.05]], step * 1.5), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.20] });
  neckRings(b, lod ? [[1.388, .054], [1.408, .056], [1.396, .047]] : [[1.380, .0555], [1.396, .0565], [1.4060, .0560], [1.4080, .0525], [1.3980, .0490]], -.011, .34, lod ? 8 : 18, { capStart: false, capEnd: false });
  b.paint(hide, { gloss: .16 });
  // Open fronts with a slanting zip on her right side.
  for (const s of [1, -1]) { const u = (y) => s * lerp(.030, .060, ss(.92, 1.16, y)); strip(b, front, lod ? [1.19, 1.05, .92] : [1.20, 1.15, 1.10, 1.05, 1.0, .955, .920], (y) => { const c = u(y); return [[c - .010, -.005], [c - .010, .0068 * o], [c, .0092 * o], [c + .010, .0068 * o], [c + .010, -.005]]; }); }
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.paint(hide, { gloss: .16 });
    patch(b, front, densify([[.050, 1.180], [.092, 1.225], [.132, 1.295], [.104, 1.322], [.082, 1.372], [.060, 1.360], [.052, 1.275]], step), { off: .0135 * o, th: .014, bevel: .003, inner: hi ? [.55] : [], c: [.082, 1.285], puff: .002, roll: (u, v) => .0075 * ss(.070, .125, u) * ss(1.19, 1.27, v) });
    patch(b, front, densify([[.060, 1.366], [.086, 1.372], [.112, 1.350], [.128, 1.366], [.100, 1.394], [.066, 1.398]], step), { off: .0180 * o, th: .018, bevel: .003, inner: hi ? [.5] : [] });
    if (hi) {
      b.paint(dark, { gloss: .10 }); patch(b, front, [[.078, 1.022], [.084, 1.030], [.122, .968], [.116, .960]], { off: .0042, th: .008, bevel: .0015 });
      b.paint(PAL.steel, { gloss: .45 }); b.tube([[.081, 1.024], [.099, .995], [.117, .966]].map(([u, v]) => onSurf(front, u, v, .0050)), .0016, 5);
      patch(b, front, disc(.112, 1.312, .0042, 6), { off: .0225, th: .004, bevel: .001, puff: .001 });
    }
  });
  collarWrap(b, { a0: .84, rx: .063, rz: .059, cz: -.012, y: 1.410, rise: .010, sec: [[-.002, -.024], [.002, .024], [.008, .031], [.016, .023], [.036, -.024], [.030, -.030]] }, lod ? 6 : 14);
  b.paint(dark, { gloss: .14 }); girdle(b, D, lod ? [[.908, -.002], [.911, .008], [.948, .008], [.951, -.002]] : [[.907, -.004], [.909, .0050], [.918, .0078], [.940, .0078], [.950, .0050], [.952, -.004]], lod ? 14 : 34);
  if (hi) { // yoke seam across the shoulders, two darts of leather below it
    b.paint(dark, { gloss: .10 }); strip(b, back, [1.268, 1.262], () => [[-.150, -.002], [-.100, .0032], [0, .0038], [.100, .0032], [.150, -.002]]);
    for (const s of [1, -1]) strip(b, back, [1.258, 1.18, 1.10, 1.02, .955], (y) => { const u = s * lerp(.052, .094, ss(1.02, 1.26, y)); return [[u - .0026, -.003], [u, .0026], [u + .0026, -.003]]; });
  }
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const arm = cutSleeve(D, .92, .90), k = armLen(D) / .5637, wrap = mix(PAL.bone, PAL.concrete, .35);
    b.skin = W.arm(s, false); b.paint(hide, { gloss: .16 }); sleeve(b, D, lod ? thin(arm) : arm, lod ? 6 : 13, { capEnd: false });
    if (hi) {
      b.paint(dark, { gloss: .12 }); sleeve(b, D, [[.476 * k, .0425, .0470], [.480 * k, .0455, .0505], [.546 * k, .0435, .0480], [.5505 * k, .0400, .0440]], 12, { capStart: false, capEnd: false });
      for (const [t, w] of [[.236, .0555], [.272, .0560], [.308, .0535]]) sleeve(b, D, [[(t - .009) * k, w * .90, w * .98], [t * k, w * .99, w * 1.07], [(t + .009) * k, w * .90, w * .98]], 13, { capStart: false, capEnd: false }); // padded ribs at the elbow
    }
    hand(b, D, s, lod, SKIN_4, { bone: 1, nails: mix(SKIN_4, PAL.bone, .4) });
    if (hi && s < 0) b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], rx: HAND_TILT[0], rz: HAND_TILT[1], s: D.handScale }, () => { // her right hand is taped across the knuckles
      b.skin = W.arm(s, true); b.paint(wrap); b.loft([[-.040, .0190, .0405, .003], [-.042, .0200, .0415, .003], [-.056, .0192, .0432, .002], [-.0575, .0180, .0425, .002], [-.0590, .0188, .0430, .002], [-.074, .0172, .0428, .001], [-.076, .0160, .0418, .001]].map(([y, rx, rz, z]) => ring({ y, z, rx, rz, n: 14, pow: 2.5 })), { capStart: false, capEnd: false });
    });
    const leg = cutLeg(D, 1.0, 1.04, .09); b.skin = W.leg(s); b.paint(cargo); trouser(b, D, lod ? [0, 3, 5, 8, 10, 13, 15].map((i) => leg[i]) : leg, lod ? 8 : 13, 0, { capEnd: false });
    // Pocket on the outside of the thigh, sitting on the cloth of the leg.
    const thigh = curve(leg.slice(0, 9).reverse().map((r) => [r[0], r[1], r[2]])), side = (u, v) => { const [rx, rz] = thigh(v), a = .10 - u / .07; return [D.hipX + Math.cos(a) * rx, v, Math.sin(a) * rz]; };
    b.paint(mix(cargo, PAL.ink, .10)); patch(b, side, densify([[-.055, .700], [.055, .700], [.052, .575], [-.052, .575]], hi ? .035 : 9), { off: .0105 * o, th: .014, bevel: .003 });
    if (hi) { b.paint(mix(cargo, PAL.ink, .22)); patch(b, side, densify([[-.058, .712], [.058, .712], [.058, .668], [0, .656], [-.058, .668]], .035), { off: .0145, th: .016, bevel: .0025 }); }
    const boot = mix(PAL.ink, PAL.umber, .22);
    b.skin = W.shaft(s); b.paint(boot, { gloss: .18 });
    b.loft((lod ? [[.060, .034, .040, -.010], [.130, .040, .047, -.007], [.215, .048, .054, -.004], [.20, .040, .044, -.004]] : [[.055, .0330, .0400, -.014], [.080, .0345, .0440, -.012], [.100, .0370, .0470, -.010], [.125, .0385, .0465, -.008], [.160, .0430, .0500, -.006], [.198, .0470, .0535, -.004], [.206, .0495, .0560, -.004], [.216, .0490, .0555, -.004], [.2185, .0460, .0520, -.004], [.200, .0400, .0440, -.004]]).map(([y, rx, rz, z]) => ring({ x: D.hipX, y, z, rx, rz, n: lod ? 8 : 13 })), { capEnd: false });
    if (hi) { b.paint(mix(PAL.bone, PAL.umber, .45)); for (let i = 0; i < 6; i++) { const y = .108 + i * .017, z = .0355 + i * .0018; b.tube([[D.hipX - .017, y - .003, z - .006], [D.hipX, y + .001, z + .0030], [D.hipX + .017, y - .003, z - .006]], .0019, 4); } } // laces
    b.skin = W.shoe(s); shoe(b, D, lod, ...CHUNKY, boot, PAL.ink, { welt: mix(PAL.umber, PAL.ink, .2), gloss: .18, s: .90 });
  });
  photoCard(b, D, lod);
  return D.stretch(b);
}

// ───────────────────────── 5. the nerd ─────────────────────────
// Narrow shoulders under a big head, heavy glasses, a jumper his size and trousers that are not, and a backpack he never takes off.
const NERD = finish({
  ...MAN, legK: 1.00, size: .955, headY: 1.546, headS: 1.075, headZ: .014, faceX: .96, faceY: 1.02, hipX: .080, hem: .835, hinge: .92, fold: .0040, lean: 1.5, swing: .004, legR: .076, calfR: .074, shoulder: [.162, 1.430, -.008], elbow: [.214, 1.142, -.012], wrist: [.238, .880, .022], handScale: .95, glasses: true,
  shape: [[.835, .158, .124, -.130, 2.3], [.88, .167, .134, -.136, 2.3], [.95, .163, .136, -.130, 2.3], [1.04, .157, .133, -.123, 2.3], [1.12, .156, .127, -.123, 2.3], [1.20, .161, .125, -.129, 2.4], [1.30, .169, .122, -.135, 2.4], [1.37, .173, .111, -.135, 2.4], [1.42, .171, .097, -.128, 2.4], [1.455, .160, .081, -.114, 2.3], [1.483, .134, .065, -.098, 2.2], [1.503, .099, .055, -.084, 2.1], [1.52, .070, .049, -.076, 2]],
});
NERD.head = {
  F: { socket: .75, brow: .55, cheek: .7, hollow: .9, lip: .95, lipW: .0212, chin: .7, nose: 1.12, noseW: .92, hump: .0022, fold: .15 }, neckR: .9, ears: true, earX: .0700, earS: 1.06, earOut: .30, eye: { w: .0160, up: .0070, down: .0052, tilt: -.0006, iris: .0066, lash: .8, wing: 1.02, bag: 1 },
  brow: move(FINE_BROW, .0010, 1.25), tone: { skin: PAL.skinA, lip: mix(PAL.skinA, PAL.oxblood, .34), lid: mix(PAL.skinA, PAL.umber, .50), brow: mix(PAL.hairA, PAL.hairB, .3), beard: .07, socket: .28, flush: .34, smile: .0002, iris: mix(PAL.umber, PAL.rust, .45) },
};
NERD.head.form = headForm(reshape(MALE_HEAD, (v) => [1 - .10 * ss(.10, .03, v), -.0035 * ss(.05, .0, v)]), NERD.head.F);

function nerdHair(b, H, lod) {
  const base = mix(PAL.hairA, PAL.hairB, .45), T = [base, mix(base, PAL.rust, .28), mix(base, PAL.hairA, .4)], r = rng(77);
  b.paint(base);
  hairShell(b, H.form, [[0, .186], [.45, .182], [.80, .168], [1.0, .142], [1.18, .112], [1.38, .106], [1.50, .132], [1.75, .130], [1.98, .084], [2.35, .034], [PI, .012]], (u, d) => .0060 + .0120 * ss(0, .45, u) + .0014 * Math.sin(d * 9 + u * 7), lod ? 12 : 30, lod ? [0, .4, .8, 1] : [0, .14, .3, .5, .7, .88, 1]);
  if (lod) return;
  // Curls that go their own way: each one leaves the scalp, turns over and falls back.
  const dir = (el, az) => [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)], C = [0, .142, -.008], R = [.082, .112, .108];
  const at = (el, az, l) => { const d = dir(el, az); return [C[0] + d[0] * (R[0] + l), C[1] + d[1] * (R[1] + l), C[2] + d[2] * (R[2] + l)]; };
  const spots = []; for (const [el, n, off] of [[1.36, 3, .2], [1.02, 7, .0], [.66, 10, .3]]) for (let i = 0; i < n; i++) spots.push([el, off + i / n * TAU]);
  for (const az of [2.05, 2.6, 3.14, 3.7, 4.25]) spots.push([.18, az]);
  spots.forEach(([el, az], i) => {
    if (el < .7 && el > .3 && Math.cos(az) > .93) el += .10;
    const e = el + (r() - .5) * .14, z = az + (r() - .5) * .26, t = (r() < .5 ? 1 : -1) * (.24 + r() * .16) / Math.max(.45, Math.cos(e)), h = .014 + r() * .010;
    b.paint(T[i % 3], { gloss: .05 }); lock(b, [at(e + .10, z, .002), at(e + .06, z + t * .45, h), at(e - .08, z + t * .95, h * 1.05), at(e - .24, z + t * 1.05, h * .55), at(e - .30, z + t * .72, h * .25)], .034 + r() * .010, .0115, 5);
  });
  // Two that always end up on the forehead.
  b.paint(T[1], { gloss: .05 }); lock(b, [[.020, .232, .066], [.028, .216, .098], [.018, .192, .1070], [.004, .178, .1030], [.004, .188, .0980]], .026, .009, 6);
  b.paint(T[0], { gloss: .05 }); lock(b, [[-.016, .232, .066], [-.030, .218, .094], [-.034, .192, .1010], [-.022, .180, .1010]], .028, .009, 6);
}
function specs(b, D, lod) {
  b.skin = D.W.glasses; const frame = mix(PAL.ink, PAL.umber, .30), z = (x) => .0995 - (Math.abs(x) / .07) ** 2 * .013;
  b.paint(frame, { gloss: .30 });
  for (const s of [1, -1]) {
    const n = lod ? 8 : 20, rim = Array.from({ length: n + 1 }, (_, i) => { const a = i / n * TAU, x = s * (.0345 + spow(Math.cos(a), .72) * .0262), y = .1135 + spow(Math.sin(a), .72) * (Math.sin(a) > 0 ? .0205 : .0225) + .0015 * Math.cos(a); return [x, y, z(x)]; });
    b.tube(rim, lod ? .0034 : .0030, lod ? 4 : 7);
    if (!lod) { b.tube([[s * .0607, .1225, z(.0607)], [s * .0695, .1220, .0800], [s * .0765, .1190, .0400], [s * .0770, .1160, -.0050], [s * .0745, .1080, -.0220], [s * .0730, .0940, -.0310]], taper([.0034, .0032, .0024, .0022, .0024, .0026]), 6); }
  }
  b.tube([[.0095, .1200, .0990], [.0045, .1235, .1015], [-.0045, .1235, .1015], [-.0095, .1200, .0990]], .0026, lod ? 4 : 6);
}
function buildNerd(lod) {
  distant = lod > 0;
  const b = new Builder(), D = NERD, W = D.W, H = D.head, hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .038, wool = mix(PAL.ochre, PAL.umber, .20), ribbing = mix(PAL.ochre, PAL.umber, .42), shirt = mix(PAL.glassBlue, PAL.cream, .62), chino = mix(PAL.sand, PAL.granite, .45), pack = mix(PAL.denim, PAL.navy, .35), trim = mix(PAL.ink, PAL.navy, .4), front = frontOf(D.coat), back = backOf(D.coat);
  onHead(b, D, () => { buildHead(b, H, lod, W); b.skin = W.head; nerdHair(b, H, lod); specs(b, D, lod); });
  manNeck(b, D, lod, PAL.skinA, .92, .0040);
  seatOf(b, D, chino, lod, 1.0);
  b.skin = W.coat; coatBody(b, D, lod, wool, ribbing);
  b.paint(ribbing); girdle(b, D, lod ? [[.838, -.002], [.841, .006], [.890, .006], [.893, -.002]] : [[.837, -.004], [.838, .0035], [.848, .0058], [.880, .0058], [.891, .0035], [.893, -.004]], lod ? 14 : 34);
  neckRings(b, lod ? [[1.500, .072], [1.520, .068], [1.512, .060]] : [[1.492, .0760], [1.503, .0765], [1.5150, .0735], [1.5200, .0690], [1.5160, .0640]], -.018, .22, lod ? 8 : 20, { capStart: false, capEnd: false });
  b.paint(shirt); neckRings(b, lod ? [[1.505, .058], [1.542, .0565], [1.520, .050]] : [[1.500, .0600], [1.530, .0570], [1.5400, .0580], [1.5380, .0540], [1.5150, .0520]], -.018, .25, lod ? 8 : 18, { capStart: false, capEnd: false });
  if (hi) for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, front, [[.004, 1.514], [.030, 1.512], [.050, 1.496], [.052, 1.462 + s * .006], [.018, 1.480]], { off: .0150, th: .014, bevel: .0018, puff: .001 })); // one collar point always sits higher
  // Backpack: heavy, hanging a little low, straps pulled tight.
  b.skin = W.chest; b.paint(pack);
  const P = ([y, rx, rz, z, pow = 4]) => ring({ y, z, rx, rz, n: lod ? 10 : 24, pow });
  b.loft((lod ? [[.985, .115, .060, -.200], [1.02, .142, .088, -.212], [1.25, .142, .086, -.210], [1.44, .112, .055, -.190]] : [[.978, .095, .045, -.200], [.985, .122, .068, -.204], [1.005, .139, .084, -.210], [1.06, .146, .093, -.216], [1.16, .146, .092, -.215], [1.27, .143, .087, -.211], [1.37, .137, .077, -.204], [1.425, .124, .062, -.196], [1.452, .100, .044, -.190], [1.460, .070, .026, -.187]]).map(P));
  b.paint(mix(pack, PAL.slate, .22)); b.loft((lod ? [[1.02, .10, .030, -.296], [1.21, .10, .026, -.290]] : [[1.012, .088, .020, -.292], [1.018, .108, .034, -.298], [1.045, .117, .043, -.303], [1.15, .117, .042, -.301], [1.200, .111, .034, -.297], [1.214, .092, .019, -.291]]).map(P));
  b.paint(trim);
  if (hi) {
    b.tube([[-.108, 1.206, -.318], [-.060, 1.226, -.318], [0, 1.231, -.317], [.060, 1.226, -.318], [.108, 1.206, -.318]], .0034, 6); // pocket zip
    b.tube(Array.from({ length: 13 }, (_, i) => { const a = lerp(-.35, PI + .35, i / 12); return [Math.cos(a) * .132, 1.352 + Math.sin(a) * .062, -.262 - .014 * Math.sin(a)]; }), .0036, 6); // main zip over the top
    b.paint(PAL.steel, { gloss: .4 }).tube([[.108, 1.206, -.321], [.112, 1.184, -.325], [.110, 1.168, -.326]], .0026, 5); b.paint(trim);
    b.tube([[-.030, 1.452, -.176], [-.026, 1.486, -.170], [0, 1.496, -.168], [.026, 1.486, -.170], [.030, 1.452, -.176]], .0055, 7);
  }
  for (const s of [1, -1]) {
    const f = (u, y, l = .006) => { const p = front(u * s, y), n = normalAt(front, u * s, y); return [...add(p, n, l), ...n]; };
    b.skin = W.coat; b.paint(trim);
    webbing(b, lod ? [[s * .070, 1.40, -.130, 0, .3, -1], [s * .084, 1.484, -.040, 0, 1, 0], f(.094, 1.42), f(.116, 1.20), [s * .176, 1.08, -.03, s, 0, .2], [s * .120, 1.03, -.135, s, 0, -.6]]
      : [[s * .066, 1.395, -.140, 0, .3, -1], [s * .072, 1.458, -.112, 0, .8, -.7], [s * .080, 1.489, -.066, 0, 1, -.15], [s * .087, 1.489, -.018, 0, 1, .35], f(.092, 1.452, .008), f(.096, 1.410), f(.101, 1.350), f(.108, 1.285), f(.118, 1.225), f(.132, 1.170), [s * .160, 1.120, .032, s * .8, 0, .6], [s * .172, 1.082, -.030, s, 0, 0], [s * .158, 1.050, -.098, s * .8, 0, -.5], [s * .120, 1.030, -.150, s * .6, 0, -.8]], .040, .010);
    if (hi) { b.paint(mix(trim, PAL.steel, .3), { gloss: .15 }); patch(b, front, [[s * .090, 1.246], [s * .140, 1.238], [s * .143, 1.214], [s * .093, 1.222]], { off: .0190, th: .012, bevel: .002 }); }
  }
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const k = armLen(D) / .5637, arm = cutSleeve(D, .82, .92);
    b.skin = W.arm(s, false); b.paint(wool); sleeve(b, D, lod ? thin(arm) : arm, lod ? 6 : 12, { capEnd: false });
    if (hi) { b.paint(ribbing); sleeve(b, D, [[.508 * k, .0400, .0440], [.514 * k, .0445, .0490], [.545 * k, .0415, .0460], [.5800 * k, .0370, .0410], [.5835 * k, .0335, .0375], [.560 * k, .028, .032]], 12, { capStart: false, capEnd: false }); }
    hand(b, D, s, lod, PAL.skinA, { fat: .88, bone: .6, nails: mix(PAL.skinA, PAL.bone, .4) });
    const leg = cutLeg(D, .90, .92, .046); b.skin = W.leg(s); b.paint(chino); trouser(b, D, lod ? [0, 3, 5, 8, 10, 13, 15].map((i) => leg[i]) : leg, lod ? 8 : 12, 0, { capEnd: false });
    b.skin = W.shaft(s); b.paint(mix(PAL.rust, PAL.oxblood, .3)); b.loft([[.060, .030, .037, -.012], [.095, .0305, .0370, -.008], [.130, .0330, .0365, -.005], [.185, .0370, .0410, -.004]].map(([y, rx, rz, z]) => ring({ x: D.hipX, y, z, rx, rz, n: lod ? 6 : 12 })), { capStart: false, capEnd: false }); // socks he did not think about
    b.skin = W.shoe(s); shoe(b, D, lod, ...CHUNKY, mix(PAL.cream, PAL.concrete, .22), mix(PAL.concrete, PAL.granite, .3), { welt: mix(PAL.rust, PAL.ochre, .3), gloss: .04, s: .98 });
    if (hi) { b.paint(PAL.white); for (let i = 0; i < 4; i++) { const z = .040 + i * .017, y = .106 - i * .0085; b.tube([[D.hipX - .016, y - .003, z], [D.hipX, y + .0025, z + .002], [D.hipX + .016, y - .003, z]], .0021, 4); } }
  });
  photoCard(b, D, lod);
  return D.stretch(b);
}

// ───────────────────────── 6. the old man ─────────────────────────
// Bent, dry, unhurried. A dark coat that was cut when he was bigger, a scarf, a cane, and a face with the skull close under it.
const SKIN_6 = mix(PAL.skinB, PAL.bone, .30);
const ELDER = finish({
  ...MAN, legK: 1, size: .975, headS: 1.02, headZ: .018, faceY: 1.03, faceX: .97, hem: .455, hinge: .93, fold: .0125, lean: 1.8, swing: .014, legR: .078, calfR: .074, shoulder: [.176, 1.432, -.008], elbow: [.236, 1.142, -.012], wrist: [.264, .880, .023], handScale: .97, cane: .905,
  shape: [[.455, .222, .176, -.192, 2.2], [.60, .209, .167, -.181, 2.2], [.80, .195, .156, -.168, 2.2], [.93, .184, .147, -.158, 2.3], [1.05, .175, .138, -.147, 2.3], [1.16, .174, .133, -.147, 2.4], [1.27, .180, .130, -.151, 2.5], [1.36, .186, .120, -.151, 2.5], [1.42, .184, .105, -.143, 2.4], [1.455, .173, .088, -.128, 2.3], [1.483, .143, .070, -.107, 2.2], [1.503, .107, .057, -.090, 2.1], [1.52, .074, .050, -.079, 2]],
});
ELDER.head = {
  F: { socket: 1.75, brow: 1.5, cheek: 1.35, hollow: 2.3, lip: .45, lipW: .0236, chin: 1.45, nose: 1.18, noseW: 1.04, hump: .0026, fold: 1.8, furrow: 1.3 }, neckR: .85, ears: true, earX: .0690, earS: 1.20, earOut: .14, eye: { w: .0143, up: .0048, down: .0046, tilt: -.0012, iris: .0060, lash: .6, wing: 1.0, bag: 2 },
  browT: .0052, brow: move(HEAVY_BROW, -.0012, 1.45), tone: { skin: SKIN_6, lip: mix(SKIN_6, PAL.umber, .34), lid: mix(SKIN_6, PAL.umber, .60), brow: mix(PAL.bone, PAL.concrete, .40), beard: .03, socket: .50, gaunt: .34, flush: .16, smile: -.0014, iris: mix(PAL.steel, PAL.bone, .35) },
};
ELDER.head.form = headForm(reshape(MALE_HEAD, (v) => [1 - .055 * ss(.10, .03, v) - .035 * bell(v - .150, .020), .0015 * ss(.03, 0, v)]), ELDER.head.F);

function elderHair(b, H, lod) {
  const white = mix(PAL.bone, PAL.concrete, .28), T = [white, mix(white, PAL.white, .4), mix(white, PAL.granite, .25)];
  // Bald over the top. What is left runs from temple to temple round the back.
  b.paint(T[2]);
  hairShell(b, H.form, [[0, .176], [.95, .172], [1.05, .150], [1.18, .118], [1.40, .112], [1.52, .134], [1.75, .134], [1.95, .100], [2.30, .038], [2.7, .012], [PI, .010]], (u, d) => lerp(-.004, .0012 + .0062 * Math.sin(PI * clamp(u * .92 + .08)), ss(.92, 1.16, d)), lod ? 12 : 34, lod ? [0, .5, 1] : [0, .12, .35, .6, .82, 1], [[0, .180], [.95, .178], [1.10, .178], [1.6, .184], [2.2, .188], [PI, .190]]);
  if (lod) return;
  for (const s of [1, -1]) locks(b, [
    [[[.068 * s, .176, .024], [.0790 * s, .164, -.004], [.0800 * s, .148, -.038], [.066 * s, .126, -.078]], .030], [[[.072 * s, .182, -.012], [.0750 * s, .170, -.044], [.0630 * s, .146, -.082], [.040 * s, .116, -.104]], .032],
    [[[.056 * s, .188, -.056], [.050 * s, .168, -.090], [.036 * s, .130, -.107], [.030 * s, .080, -.098]], .034], [[[.0755 * s, .150, .010], [.0810 * s, .138, -.012], [.0790 * s, .122, -.046], [.066 * s, .100, -.072]], .022],
  ], T, 0, .0062, []);
  // A few long strands still combed over.
  b.paint(T[1]); for (const [x, z0] of [[.012, .010], [.004, -.018], [-.008, -.040]]) b.tube([[.060 + x * .3, z0], [.034 + x, z0 + .012], [0 + x, z0 + .014], [-.036 + x, z0 + .004], [-.062 + x * .3, z0 - .016]].map(([u, v]) => crown([u, v, -.0105])), taper([.0006, .0014, .0015, .0013, .0005]), 4);
}
function buildElder(lod) {
  distant = lod > 0;
  const b = new Builder(), D = ELDER, W = D.W, H = D.head, hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .040, cloth = mix(PAL.ink, PAL.umber, .20), light = mix(PAL.ink, PAL.umber, .42), lining = mix(PAL.umber, PAL.ink, .4), scarf = mix(PAL.oxblood, PAL.granite, .22), front = frontOf(D.coat), back = backOf(D.coat);
  onHead(b, D, () => {
    buildHead(b, H, lod, W); b.skin = W.head; elderHair(b, H, lod);
    if (hi) { // brows that have grown out, a few hairs each
      const face = frontOf(H.form); for (const s of [1, -1]) b.at({ sx: s }, () => { b.skin = W.brow(s); b.paint(mix(PAL.bone, PAL.white, .5)); for (const [u, v, dx, dy] of [[.018, .1335, .003, .006], [.027, .1360, .006, .005], [.036, .1370, .009, .003], [.045, .1345, .010, -.001]]) { const p = face(u, v), q = face(u + dx, v + dy); b.tube([[p[0], p[1], p[2] + .0040], [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + .001, (p[2] + q[2]) / 2 + .0090], [q[0], q[1], q[2] + .0075]], taper([.0016, .0013, .0004]), 4); } });
    }
  });
  manNeck(b, D, lod, SKIN_6, .84, .0062);
  seatOf(b, D, PAL.soot, lod, 1.0);
  b.skin = W.coat; coatBody(b, D, lod, cloth, lining);
  lapels(b, D, front, lod, 1.215, light, .96);
  // Scarf: wrapped once, crossed, both ends tucked into the coat.
  b.paint(scarf);
  neckRings(b, lod ? [[1.478, .070], [1.510, .080], [1.545, .070], [1.535, .050]] : [[1.470, .0640], [1.482, .0750], [1.500, .0800], [1.5140, .0790], [1.5180, .0755], [1.5260, .0790], [1.5420, .0770], [1.5540, .0690], [1.5560, .0600], [1.5400, .0500]], -.014, .26, lod ? 8 : 20, { capStart: false, capEnd: false });
  patch(b, front, densify([[-.052, 1.492], [-.012, 1.520], [.036, 1.506], [.046, 1.440], [.030, 1.330], [.010, 1.228], [-.020, 1.250], [-.034, 1.360]], step), { off: .0085 * o, th: .014, bevel: .003, inner: hi ? [.62, .3] : [], puff: .005, c: [.002, 1.400] });
  if (hi) { b.paint(mix(scarf, PAL.ink, .22)); patch(b, front, densify([[.052, 1.494], [.016, 1.520], [-.026, 1.500], [-.014, 1.452], [.024, 1.440]], step), { off: .0200, th: .018, bevel: .003, inner: [.6], puff: .005 }); }
  b.paint(cloth);
  strip(b, front, lod ? [1.21, 1.05, .93, .70, .457] : [1.21, 1.16, 1.10, 1.04, .98, .93, .86, .78, .70, .62, .54, .458], () => [[-.034, -.005], [-.034, .0045 * o], [-.0315, .0066 * o], [.012, .0060 * o], [.058, -.004]]);
  if (hi) {
    vent(b, D, back, .84, cloth, lining); b.paint(PAL.umber, { gloss: .26 });
    for (const y of [1.155, 1.045, .935]) patch(b, front, disc(-.010, y, .0135), { off: .0120, th: .008, bevel: .0025, puff: -.0008 });
    b.paint(light); strip(b, back, [1.075, 1.072, 1.036, 1.033], (y) => { const e = y > 1.074 || y < 1.034 ? -.003 : .0065; return [[-.112, -.004], [-.110, e], [0, e + .001], [.110, e], [.112, -.004]]; }); // half belt
  }
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.skin = W.coat; b.paint(light); patch(b, front, densify([[.066, .985], [.146, .996], [.147, .944], [.066, .932]], hi ? .03 : 9), { off: .0062 * o, th: .009, bevel: .0025 });
    const arm = cutSleeve(D, .94, 1.04), k = armLen(D) / .5637; b.skin = W.arm(s, false); b.paint(cloth); sleeve(b, D, (lod ? thin(arm) : arm).map(([t, x, z, f]) => [t * 1.02, x, z, f]), lod ? 6 : 12, { capEnd: false });
    if (hi) { b.paint(PAL.bone); sleeve(b, D, [[.530 * k, .031, .035], [.5745 * k, .0305, .0345], [.5765 * k, .0285, .032], [.558 * k, .025, .029]], 10, { capStart: false, capEnd: false }); }
    hand(b, D, s, lod, mix(SKIN_6, PAL.umber, .06), { fat: .80, bone: 1.9, nails: mix(SKIN_6, PAL.bone, .6) });
    const leg = cutLeg(D, .88, .94); b.skin = W.leg(s); b.paint(PAL.soot); trouser(b, D, lod ? [0, 3, 5, 8, 10, 13, 15].map((i) => leg[i]) : leg, lod ? 8 : 12, .005, { capEnd: false });
    b.skin = W.shoe(s); shoe(b, D, lod, ...OXFORD, mix(PAL.ink, PAL.oxblood, .30), PAL.ink, { welt: mix(PAL.umber, PAL.ink, .4), gloss: .26, s: .98 });
  });
  // The cane: dark, worn pale where the hand has been, a band of old brass and a rubber foot.
  const wood = mix(PAL.oxblood, PAL.ink, .45), T = D.cane, n = lod ? 6 : 12; b.skin = W.cane;
  b.paint(wood, { gloss: .24 }).lathe([[.0085, .020], [.0092, .30], [.0104, .62], [.0112, T - .060], [.0112, T - .030]], n);
  b.paint(PAL.ink).lathe([[.0085, 0], [.0125, .003], [.0125, .026], [.0095, .032]], n);
  b.paint(mix(PAL.ochre, PAL.umber, .35), { gloss: .45 }).lathe([[.0112, T - .062], [.0132, T - .058], [.0132, T - .036], [.0118, T - .030]], n);
  b.paint(mix(wood, PAL.rust, .35), { gloss: .30 }).tube([[0, T - .036, -.002], [0, T - .012, -.006], [0, T + .002, .008], [0, T + .004, .030], [0, T - .004, .056], [0, T - .016, .074]], taper([.0112, .0140, .0158, .0150, .0135, .0085]), lod ? 6 : 12);
  photoCard(b, D, lod);
  return D.stretch(b);
}

// ───────────────────────── legs, steps and weight ─────────────────────────
// Signs: a hanging limb goes forward with -x rotation; knees bend with +x; the face turns to the left with +y and down with +x.
const herm = (a, b, ta, tb, s) => { const s2 = s * s, s3 = s2 * s; return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ta + (3 * s2 - 2 * s3) * b + (s3 - s2) * tb; };

/**
 * Sets the pelvis, then solves both legs so the feet land exactly where asked.
 * R = {x,y,z, rx,ry,rz}: x,z = pelvis offset, y = height of the hip joints. feet = [left, right], each {x, y, z, pitch, yaw, toe} for the ankle.
 */
function plant(P, D, R, feet) {
  const A = D.hipY - D.kneeY, B = D.kneeY - D.ankleY, up = R.y - D.hipY, q = euler(R.rx, R.ry, R.rz), qi = q.clone().invert(), out = [];
  P.move('root', R.x, up, R.z); P.rot('root', R.rx, R.ry, R.rz);
  feet.forEach((f, i) => {
    const s = i ? -1 : 1, p = i ? 'r' : 'l';
    const hip = new THREE.Vector3(s * D.hipX, D.hipY - D.rootY, 0).applyQuaternion(q).add(new THREE.Vector3(R.x, D.rootY + up, R.z));
    const d = new THREE.Vector3(f.x, f.y, f.z).sub(hip).applyQuaternion(qi), L = clamp(d.length(), .3, (A + B) * .9995);
    const k = PI - Math.acos(clamp((A * A + B * B - L * L) / (2 * A * B), -1, 1)), vy = -A - B * Math.cos(k), vz = -B * Math.sin(k);
    d.setLength(L);
    // Leg length as seen from the side, then how far it has to splay to reach the foot.
    const r = Math.asin(clamp(d.x / Math.max(.2, -vy), -.5, .5)); let t = Math.atan2(d.z, d.y) - Math.atan2(vz, vy * Math.cos(r)); t = Math.atan2(Math.sin(t), Math.cos(t));
    P.rot(p + 'Thigh', t, 0, r); P.rot(p + 'Shin', k, 0, 0);
    const leg = q.clone().multiply(euler(t, 0, r)).multiply(euler(k, 0, 0)), e = new THREE.Euler().setFromQuaternion(leg.invert().multiply(euler(f.pitch, f.yaw, 0)), 'YXZ');
    P.rot(p + 'Foot', e.x, e.y, e.z); P.rot(p + 'Toe', -f.toe, 0, 0);
    out.push({ t, k });
  });
  skirt(P, D, out, R);
}
/** The coat hangs until a leg reaches it, then rides on that leg. Sitting down, the fronts lie along the thighs and the back is sat on. */
function skirt(P, D, legs, R) {
  const A = D.hipY - D.kneeY, B = D.kneeY - D.ankleY, F = D.frontZ, K = D.backZ;
  legs.forEach(({ t, k }, i) => {
    const s = i ? -1 : 1, S = i ? 'R' : 'L', ky = Math.max(.02, A * Math.cos(t)), kz = -A * Math.sin(t), c = Math.max(.3, Math.cos(t + k)), u = clamp((D.hipY - D.hem - ky) / (B * c)), sit = ss(.60, 1.30, -t);
    let f = .012, h = .018;
    for (const [y, z, r] of [[ky, kz, D.legR], [ky + u * B * c, kz - u * B * Math.sin(t + k), D.calfR]]) {
      f = smax(f, Math.asin(clamp((z + r - F(s * D.hipX, D.hipY - y)[2]) / y, -.8, .8)));
      h = smax(h, Math.asin(clamp((-z + r + K(-s * D.hipX, D.hipY - y)[2]) / y, -.8, .8)));
    }
    const level = -R.rz * .8 * (1 - sit);
    P.rot('coatF' + S, lerp(-f, t * .98, sit), 0, level); P.rot('coatB' + S, lerp(h, t * .92, sit), 0, level); P.rot('coat' + S, lerp((h - f) * .5, t * .95, sit), 0, level + s * .02);
    P.move('coatF' + S, 0, .070 * sit, -.020 * sit); P.move('coatB' + S, 0, -.080 * sit, .020 * sit);
  });
}

/**
 * A walk written as footfalls. start = [left, right] {x, z, yaw}; steps = [{i, x, z, yaw, t0 (leaves the ground), t1 (lands)}] in seconds.
 * On the ground a foot rolls over heel, sole and ball. Returns (foot, t) => ankle pose, plus gx, gz (where it stands), air (height of the swing), up (0..1 off the ground).
 */
function footfalls(D, G, start, steps) {
  const pivot = (p) => { const z = p < 0 ? D.heel : D.ball, c = Math.cos(p), s = Math.sin(p); return [D.ankleY * c + z * s, D.ankleY * s - z * c + z]; }; // turn about the ground point z ahead of the ankle
  const rows = start.map((p) => [{ ...p, t0: -99, t1: -99, strike: 0, push: 0, lift: 0 }]);
  for (const q of steps) {
    const r = rows[q.i], a = r[r.length - 1], dx = q.x - a.x, dz = q.z - a.z, m = clamp(Math.hypot(dx, dz) / .85), ahead = dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw) > .02;
    r.push({ ...q, lift: (q.lift || G.lift) * (.45 + .55 * m), strike: ahead ? G.strike * m : 0, push: (ahead ? G.push * m : 0) + .16 * (1 - m) });
  }
  const ground = (r, k, t) => {
    const a = r[k], n = r[k + 1]; let p = 0; const u = (t - a.t1) / .13; if (u >= 0 && u < 1) p -= a.strike * (1 - u) ** 2;
    if (n) { const v = 1 - (n.t0 - t) / G.heel; if (v > 0) p += n.push * v * v; }
    const w = pivot(p); return [w[0], a.x + Math.sin(a.yaw) * w[1], a.z + Math.cos(a.yaw) * w[1], p];
  };
  const e = .004;
  return (i, t) => {
    const r = rows[i]; let k = 0; while (k < r.length - 1 && r[k + 1].t1 <= t) k++;
    const a = r[k], n = r[k + 1];
    if (!n || t < n.t0) { const g = ground(r, k, t); return { y: g[0], x: g[1], z: g[2], pitch: g[3], toe: Math.max(0, g[3]), yaw: a.yaw, gx: a.x, gz: a.z, air: 0, up: 0 }; }
    const w = n.t1 - n.t0, s = (t - n.t0) / w, A = ground(r, k, n.t0), A0 = ground(r, k, n.t0 - e), B = ground(r, k + 1, n.t1), B1 = ground(r, k + 1, n.t1 + e), v = A.map((q, c) => herm(q, B[c], (q - A0[c]) / e * w, (B1[c] - B[c]) / e * w * (c === 3 ? .22 : 1), s)), m = ss(0, 1, s), air = n.lift * Math.sin(PI * s) ** 2;
    return { y: v[0] + air, x: v[1], z: v[2], pitch: v[3], toe: Math.max(0, A[3]) * (1 - ss(0, .55, s)), yaw: lerp(a.yaw, n.yaw, m), gx: lerp(a.x, n.x, m), gz: lerp(a.z, n.z, m), air, up: Math.min(1, 5 * s * (1 - s)) };
  };
}
/** Where the body is, read off the feet: the weight moves over the standing leg before the other one leaves the ground, and arrives after it lands. */
const HANN = Array.from({ length: 13 }, (_, i) => { const u = (i - 6) / 7; return [u, .5 + .5 * Math.cos(PI * u)]; }), HANN_S = HANN.reduce((s, h) => s + h[1], 0);
function carried(D, G, foot, t) {
  let x = 0, z = 0, yaw = 0, rel = 0, sup = 0;
  for (const [u, h] of HANN) {
    const T = t + u * G.T * .5, l = foot(0, T), r = foot(1, T), a = 1 - .62 * l.up, b = 1 - .62 * r.up, y = (l.yaw + r.yaw) / 2, k = h / HANN_S;
    x += k * (l.gx * a + r.gx * b) / (a + b); z += k * (l.gz * a + r.gz * b) / (a + b); yaw += k * y; sup += k * (r.up - l.up);
    rel += k * ((l.gz - r.gz) * Math.cos(y) + (l.gx - r.gx) * Math.sin(y));
  }
  return { x, z, yaw, sup, rel: clamp(rel / (G.stride * D.k * .40), -1.2, 1.2) };
}
function hipHeight(D, G, foot, t, stand) {
  const L = (D.hipY - D.ankleY) * .9925; let sum = 0;
  for (const o of [-.06, -.02, .02, .06]) { const c = carried(D, G, foot, t + o); let h = stand; for (const i of [0, 1]) { const f = foot(i, t + o), d2 = (f.x - c.x) ** 2 + (f.z - c.z) ** 2, side = D.hipX * .8; h = -smax(-h, -(f.y + Math.sqrt(Math.max(.05, L * L - Math.max(0, Math.sqrt(d2) - side) ** 2))), .012); } sum += h / 4; }
  return sum;
}

// ───────────────────────── the body that acts ─────────────────────────
const V3 = THREE.Vector3, vec = (a) => new V3(a[0], a[1], a[2]), Qi = () => new THREE.Quaternion(), UP = new V3(0, 1, 0);
const basis = (h, d) => { const y = d.clone().normalize(), x = h.clone().addScaledVector(y, -h.dot(y)).normalize(); return Qi().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new V3().crossVectors(x, y))); };
const yawQ = (y) => Qi().setFromAxisAngle(UP, y);

/** Everything about the arms at rest that the solver needs. */
function restArms(D) {
  return [1, -1].map((s) => {
    const p = s > 0 ? 'l' : 'r', S = D.at[p + 'UpperArm'], L = D.at[p + 'ForeArm'], W = D.at[p + 'Hand'], a = L.clone().sub(S), b = W.clone().sub(L), X = new V3(1, 0, 0);
    const f0 = new V3(0, -1, 0).applyQuaternion(euler(HAND_TILT[0], 0, HAND_TILT[1])), n0 = new V3(-1, 0, 0); f0.x *= s; n0.x *= s;
    return { s, p, A: a.length(), B: b.length(), u: basis(X, a).invert(), f: basis(X, b).invert(), b0: b.clone().normalize(), h: basis(n0, f0).invert(), f0: f0.clone(), n0: n0.clone().addScaledVector(f0, -n0.dot(f0)).normalize() };
  });
}
const put = (P, n, q) => { const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); P.rot(n, e.x, e.y, e.z); };

/**
 * One frame. X = { R pelvis, feet, sp and ch (bend of spine and chest), gaze and eye [yaw, pitch, roll] seen from the actor, crane (neck pushed forward),
 * arms: two mixes of poses, face [brow raise, brow tilt, jaw], blink, breath, tip (foot of the cane), frame, photo, glasses, sway }.
 */
function solve(C, P, X) {
  const D = C.D.fit, A = D.at, k = D.k, R = X.R, W = {}, arm = C.rest;
  const chain = (more) => {
    const qr = euler(R.rx + more * .25, R.ry, R.rz), o = new V3(R.x, D.rootY + R.y - D.hipY, R.z);
    W.root = { q: qr, o }; W.hip = new V3(0, D.hipY - D.rootY, 0).applyQuaternion(qr).add(o);
    W.spL = euler(X.sp[0] + more * .35, X.sp[1], X.sp[2]); W.spine = { q: qr.clone().multiply(W.spL), o: A.spine.clone().sub(A.root).applyQuaternion(qr).add(o) };
    W.chL = euler(X.ch[0] + more * .40, X.ch[1], X.ch[2]); W.chest = { q: W.spine.q.clone().multiply(W.chL), o: A.chest.clone().sub(A.spine).add(new V3(0, .0030 * X.breath, .0016 * X.breath)).applyQuaternion(W.spine.q).add(W.spine.o) };
    const e = new V3(0, 0, 1).applyQuaternion(W.chest.q); W.face = yawQ(Math.atan2(e.x, e.z));
    W.sh = arm.map(({ s, p }, i) => {
      const m = X.arms[i], lift = lerp(m.a.lift || 0, m.b.lift || 0, m.e) + (X.shrug || 0) + .010 * X.breath, fwd = lerp(m.a.fwd || 0, m.b.fwd || 0, m.e), q = euler(0, -s * fwd, s * lift), w = W.chest.q.clone().multiply(q);
      return { q, w, o: A[p + 'UpperArm'].clone().sub(A[p + 'Clav']).applyQuaternion(w).add(A[p + 'Clav'].clone().sub(A.chest).applyQuaternion(W.chest.q).add(W.chest.o)) };
    });
    W.arm = arm.map((_, i) => reach(i));
  };
  // A pose of one hand, turned into a place, a rotation and a direction for the elbow.
  const hold = (o, i) => {
    const { s, h } = arm[i], S = W.sh[i], m = X.arms[i], g = o.scale === false ? 1 : k; let p = [o.p[0] * s * g, o.p[1] * g, o.p[2] * g], q, T;
    if (o.swing && m.swing) { const a = m.swing, c = Math.cos(a), n = Math.sin(a), y = p[1] * (1 - .05 * Math.max(0, a / .4) * o.swing), z = p[2]; p = [p[0], y * c + z * n, z * c - y * n]; }
    if (o.sp === 'h') { q = W.face; T = vec(p).applyQuaternion(q).add(S.o); }
    else if (o.sp === 'r') { q = W.root.q; T = vec(p).applyQuaternion(q).add(W.hip); }
    else if (o.sp === 'w') { q = yawQ(X.frame[2]); T = vec(p).applyQuaternion(q).add(new V3(X.frame[0], 0, X.frame[1])); }
    else if (o.sp === 'd') { q = Qi(); T = vec(o.p).multiplyScalar(arm[i].A + arm[i].B).add(S.o); }
    else if (o.sp === 'cane') { // hand over the handle, as high as the cane is long
      q = yawQ(R.ry); const t = X.tip, v = new V3(t[0] - R.x, 0, t[2] - R.z).applyQuaternion(q.clone().invert()), w = new V3(s * .245 * k, 0, .055 + .34 * (v.z - .10)).applyQuaternion(q), x = R.x + w.x, z = R.z + w.z, gx = x + Math.sin(R.ry) * .065, gz = z + Math.cos(R.ry) * .065;
      T = new V3(x, t[1] + Math.sqrt(Math.max(.1, D.cane ** 2 - (gx - t[0]) ** 2 - (gz - t[2]) ** 2)) + .059 * k, z);
    } else { q = W.chest.q; T = vec(p).applyQuaternion(q).add(S.o); }
    const out = (v) => (o.sp === 'd' ? vec(v) : new V3(v[0] * s, v[1], v[2]));
    return { T, q: q.clone().multiply(basis(out(o.n), out(o.f))).multiply(h), pole: out(o.pole).applyQuaternion(q) };
  };
  const reach = (i) => {
    const m = X.arms[i], a = hold(m.a, i), b = m.b === m.a ? a : hold(m.b, i), T = a.T.clone().lerp(b.T, m.e), bow = Math.sin(PI * m.e);
    if (m.arc && bow > 0) T.add(new V3(m.arc[0] * arm[i].s * bow, m.arc[1] * bow, m.arc[2] * bow).applyQuaternion(W.face));
    if (m.add) T.add(new V3(m.add[0] * arm[i].s, m.add[1], m.add[2]).applyQuaternion(W.face));
    return { T, q: a.q.clone().slerp(b.q, m.eh), pole: a.pole.lerp(b.pole, m.e), touch: lerp(m.a.touch || 0, m.b.touch || 0, m.e) };
  };
  // If a hand has to rest on the table and cannot get there, the whole body leans until it does.
  let more = 0; chain(0);
  for (let n = 0; n < 7; n++) {
    let d = 0; W.arm.forEach((a, i) => { if (a.touch > 0) d = Math.max(d, (a.T.distanceTo(W.sh[i].o) - .985 * (arm[i].A + arm[i].B)) * a.touch); });
    if (d < .002 || more > .85) break; more = Math.min(.86, more + d * 2.1); chain(more);
  }

  plant(P, D, { ...R, rx: R.rx + more * .25 }, X.feet);
  if (X.sway) for (const [S, s] of [['L', 1], ['R', -1]]) { P.rot('coatB' + S, X.sway[0], 0, X.sway[1]); P.rot('coat' + S, X.sway[0] * .4, 0, X.sway[1] + s * X.sway[0] * .25); P.rot('coatF' + S, -X.sway[0] * .25, 0, X.sway[1] * .6); }
  put(P, 'spine', W.spL); put(P, 'chest', W.chL); P.move('chest', 0, .0030 * X.breath, .0016 * X.breath);

  // The head keeps its own bearing in the room, whatever the body does under it.
  const I = Qi(), want = W.chest.q.clone().invert().multiply(euler(X.gaze[1], X.gaze[0], X.gaze[2])); if (want.w < 0) want.set(-want.x, -want.y, -want.z, -want.w);
  const ang = 2 * Math.acos(clamp(want.w, -1, 1)); if (ang > 1.20) want.copy(I.clone().slerp(want, (1.20 + .12 * Math.tanh((ang - 1.20) * 2)) / ang));
  const nk = I.clone().slerp(want, .42).multiply(euler(X.crane, 0, 0)), hd = nk.clone().invert().multiply(want); put(P, 'neck', nk); put(P, 'head', hd);
  const headQ = W.chest.q.clone().multiply(want), neckO = A.neck.clone().sub(A.chest).applyQuaternion(W.chest.q).add(W.chest.o), headO = A.head.clone().sub(A.neck).applyQuaternion(W.chest.q.clone().multiply(nk)).add(neckO);
  const seen = new THREE.Euler().setFromQuaternion(headQ, 'YXZ'), hs = C.D.headS * k; let dy = X.eye[0] - seen.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  P.move('eyes', clamp(dy * .0080, -.0033, .0033) * hs, clamp((seen.x - X.eye[1]) * .0050, -.0012, .0012) * hs, 0);
  const open = 1 - X.blink; P.move('lids', 0, .0056 * hs * open, -.0125 * hs * open);
  P.rot('jaw', X.face[2], 0, 0); for (const [n, s] of [['l', 1], ['r', -1]]) { P.move(n + 'Brow', 0, X.face[0] * hs, 0); P.rot(n + 'Brow', 0, 0, -s * X.face[1]); }

  // Arms: shoulder and wrist are known, the elbow falls where the pole points. Half the turn of the hand happens in the forearm.
  X.arms.forEach((m, i) => {
    const { s, p, A: La, B: Lb, u, f, b0 } = arm[i], S = W.sh[i], w = W.arm[i], d = w.T.clone().sub(S.o), L = clamp(d.length(), Math.abs(La - Lb) + .03, (La + Lb) * .997); d.normalize(); w.T = S.o.clone().addScaledVector(d, L);
    const pole = w.pole.addScaledVector(d, -w.pole.dot(d)); if (pole.lengthSq() < 1e-6) pole.set(0, 0, -1).addScaledVector(d, d.z); pole.normalize();
    const c = clamp((La * La + L * L - Lb * Lb) / (2 * La * L), -1, 1), Eb = S.o.clone().addScaledVector(d, La * c).addScaledVector(pole, La * Math.sqrt(1 - c * c)), h = new V3().crossVectors(d, pole);
    const qu = basis(h, Eb.clone().sub(S.o)).multiply(u), qf = basis(h, w.T.clone().sub(Eb)).multiply(f), rel = qf.clone().invert().multiply(w.q);
    let th = 2 * Math.atan2(rel.x * b0.x + rel.y * b0.y + rel.z * b0.z, rel.w); th = Math.atan2(Math.sin(th), Math.cos(th)); qf.multiply(Qi().setFromAxisAngle(b0, th * .5));
    put(P, p + 'Clav', S.q); put(P, p + 'UpperArm', S.w.clone().invert().multiply(qu)); put(P, p + 'ForeArm', qu.clone().invert().multiply(qf)); put(P, p + 'Hand', qf.clone().invert().multiply(w.q));
    const cu = [0, 1, 2].map((j) => lerp(m.a.c[j], m.b.c[j], m.eh) + (m.curl ? m.curl[j] : 0));
    P.rot(p + 'Index1', 0, 0, -s * cu[0]); P.rot(p + 'Index2', 0, 0, -s * Math.max(-.05, cu[0]) * 1.15); P.rot(p + 'Mid1', 0, 0, -s * cu[1]); P.rot(p + 'Mid2', 0, 0, -s * Math.max(-.05, cu[1]) * 1.15); P.rot(p + 'Thumb', cu[2] * .35, 0, -s * cu[2] * .8);
    w.f = arm[i].f0.clone().applyQuaternion(w.q); w.n = arm[i].n0.clone().applyQuaternion(w.q);
  });

  // Things they carry.
  const show = X.photo && X.photo(W.arm), ph = A.photo; if (show) { P.move('photo', show.o.x - ph.x, show.o.y - ph.y, show.o.z - ph.z); put(P, 'photo', show.q); } else P.move('photo', 0, -.9 - ph.y, 0); // otherwise it waits under the floor
  if (C.D.cane) {
    const H = W.arm[1], top = H.T.clone().addScaledVector(H.f, .068 * k).addScaledVector(H.n, .036 * k), to = vec(X.tip).sub(top).normalize(); P.move('cane', top.x - A.cane.x, top.y - A.cane.y, top.z - A.cane.z);
    put(P, 'cane', Qi().setFromUnitVectors(new V3(0, -1, 0), to).multiply(yawQ(X.frame[2])));
  }
  if (C.D.glasses && X.glasses) {
    const w = X.glasses.on, H = W.arm[X.glasses.hand], g = A.glasses.clone().sub(A.head), inv = headQ.clone().invert(), at = H.T.clone().addScaledVector(H.f, .115 * k).addScaledVector(H.n, .030 * k).sub(headO).applyQuaternion(inv).sub(g), q = inv.multiply(basis(H.f.clone().cross(H.n), H.f));
    P.move('glasses', at.x * (1 - w), at.y * (1 - w), at.z * (1 - w)); put(P, 'glasses', q.slerp(I, w));
  }
}

// ───────────────────────── poses of a hand ─────────────────────────
// p = wrist: sp 'h' from the shoulder, gravity down; 'c' from the shoulder in the chest; 'r' from the hips; 'w' from the actor's spot on the floor.
// First number is always outward. f = where the fingers point, n = where the palm faces, pole = where the elbow goes, c = curl of index, other fingers, thumb.
function handPoses(C) {
  const { D: { fit: D }, S } = C, k = D.k, a = (C.rest[0].A + C.rest[0].B) / k, T = SPACE.table, F = D.coat(HALF, D.hipY + .03)[2] / k, K = -D.coat(-HALF, D.hipY + .05)[2] / k, X = D.coat(0, D.hipY)[0] / k, U = D.coat(HALF, D.hipY + .36 * k)[2] / k, sx = D.at.lUpperArm.x / k, dy = (y) => (y * k - D.at.lUpperArm.y) / k, o = S.out || 0;
  const up = (h) => D.at.head.y / k + h + dy(0); // a height on the face (chin 0 ... crown .24), seen from the shoulder
  const O = {
    hang: { sp: 'h', p: [(.155 + o) * a, -.950 * a, .10 * a], f: [.02, -1, .13], n: [-1, 0, -.18], pole: [.45, 0, -1], c: [.22, .36, .15], swing: 1 },
    loose: { sp: 'h', p: [(.21 + o) * a, -.925 * a, .15 * a], f: [-.05, -1, .22], n: [-1, .05, -.55], pole: [.9, 0, -.9], c: [.45, .55, .30], swing: .8 },
    pocket: { sp: 'r', p: [X - .042, .015, .050], f: [-.16, -1, .22], n: [-1, .1, .1], pole: [.8, 0, -1], c: [.35, .4, .2] },
    clasp: { sp: 'r', p: [.082, .012, F + .058], f: [-.86, -.50, .06], n: [.1, -.15, -1], pole: [1, -.15, -.35], c: [.55, .62, .25] },
    claspUnder: { sp: 'r', p: [.082, .004, F + .036], f: [-.90, -.42, .04], n: [.1, -.15, -1], pole: [1, -.15, -.40], c: [.30, .34, .25] },
    behind: { sp: 'r', p: [.078, .055, -K - .045], f: [-.88, -.46, -.05], n: [.1, .1, -1], pole: [1, 0, -.6], c: [.5, .55, .2] },
    behindUnder: { sp: 'r', p: [.088, .030, -K - .030], f: [-.90, -.40, .02], n: [.1, .1, -1], pole: [1, 0, -.6], c: [.5, .55, .2] },
    cross: { sp: 'c', p: [-sx - .030, -.205, U + .118], f: [-.96, .22, -.24], n: [-.1, -.1, -1], pole: [.8, -1, -.05], c: [.30, .34, .1], fwd: .10 },
    crossUnder: { sp: 'c', p: [-sx - .010, -.245, U + .068], f: [-.98, .12, -.20], n: [0, -.1, -1], pole: [.8, -1, -.05], c: [.4, .45, .1], fwd: .10 },
    straps: { sp: 'c', p: [-.040, -.215, U + .062], f: [-.55, .80, -.10], n: [-.25, -.10, -1], pole: [.9, -1, .05], c: [1.15, 1.25, .8] },
    face: { sp: 'c', p: [-sx + .096, up(-.085), .166], f: [-.36, .88, -.36], n: [-.35, -.30, -1], pole: [.55, -1, .10], c: [.32, .62, .25], lift: .05 },
    brow: { sp: 'c', p: [-sx + .070, up(-.048), .176], f: [-.42, .86, -.34], n: [-.45, -.25, -1], pole: [.60, -1, .10], c: [.12, 1.25, .5], lift: .07 },
    temple: { sp: 'c', p: [-sx + .132, up(-.030), .140], f: [-.22, .86, -.42], n: [-.85, -.15, -.35], pole: [.70, -1, .10], c: [.55, .75, .55], lift: .08 },
    tie: { sp: 'c', p: [-sx + .085, dy(1.395), .185], f: [-.70, .58, -.42], n: [-.15, -.45, -1], pole: [.65, -1, .10], c: [.62, .85, .5] },
    inside: { sp: 'c', p: [-sx + .055, -.165, U + .012], f: [-.90, .18, -.42], n: [-.1, -.1, -1], pole: [.8, -1, .10], c: [.20, .22, .2] },
    offCuff: { sp: 'c', p: [-sx + .085, -.330, .285], f: [-.96, .06, .22], n: [0, -1, -.15], pole: [.9, -1, -.1], c: [.18, .24, .1] },
    onCuff: { sp: 'c', p: [-sx - .020, -.300, .325], f: [-.92, -.22, -.30], n: [.05, -.75, -.65], pole: [.9, -.8, .15], c: [.62, .75, .6] },
    offFist: { sp: 'c', p: [-sx + .100, -.320, .300], f: [-.90, .16, .20], n: [.15, -.10, -1], pole: [1, -1, 0], c: [1.35, 1.40, .9] },
    onFist: { sp: 'c', p: [-sx + .098, -.300, .355], f: [-.92, .18, -.18], n: [.05, -.25, -1], pole: [1, -1, 0], c: [.85, .95, .35] },
    offer: { sp: 'c', p: [.030, -.335, .295], f: [-.12, .20, 1], n: [-.62, .78, -.05], pole: [.8, -1, -.2], c: [.16, .30, .05], fwd: .05 },
    chop: { sp: 'c', p: [-.035, -.300, .330], f: [-.30, .12, 1], n: [-1, -.25, -.1], pole: [.8, -1, -.2], c: [.14, .22, .2], fwd: .06 },
    // On the table. touch = the body leans as far as this needs.
    table: { sp: 'w', scale: false, p: [.205, T + .034 * k, .370], f: [-.20, -.16, 1], n: [.03, -1, -.16], pole: [1, -.1, -.35], c: [.02, .05, .05], touch: 1, lift: .05 },
    fists: { sp: 'w', scale: false, p: [.235, T + .092 * k, .360], f: [-.06, -1, .06], n: [.10, -.05, -1], pole: [1, -.1, -.35], c: [1.45, 1.50, .9], touch: 1, lift: .06 },
    tips: { sp: 'w', scale: false, p: [.165, T + .128 * k, .285], f: [-.12, -.76, .62], n: [-.05, -.62, -.77], pole: [1, -.2, -.45], c: [.10, .14, .15], touch: 1 },
    near: { sp: 'w', scale: false, p: [.118, T + .124 * k, .255], f: [-.10, -.74, .66], n: [-.05, -.66, -.74], pole: [1, -.2, -.45], c: [.08, .10, .15], touch: 1 },
    far: { sp: 'w', scale: false, p: [.118, T + .122 * k, .390], f: [-.10, -.72, .69], n: [-.05, -.69, -.72], pole: [1, -.2, -.45], c: [.06, .08, .15], touch: 1, fwd: .12 },
    // Sitting.
    thigh: { sp: 'r', p: [.105, .128, .270], f: [-.18, -.22, 1], n: [.05, -1, -.2], pole: [1, -.1, -.6], c: [.16, .20, .1] },
    lap: { sp: 'r', p: [.082, .150, .235], f: [-.88, -.24, .36], n: [0, -.75, -.6], pole: [1, -.2, -.4], c: [.55, .60, .25] },
    lapUnder: { sp: 'r', p: [.092, .132, .222], f: [-.92, -.18, .32], n: [0, -.8, -.5], pole: [1, -.2, -.4], c: [.35, .40, .25] },
    rest: { sp: 'w', scale: false, p: [.110, T + .036 * k, .330], f: [-.86, -.10, .45], n: [0, -1, -.1], pole: [1, -.4, -.3], c: [.16, .22, .1], touch: .8 },
    restUnder: { sp: 'w', scale: false, p: [.130, T + .032 * k, .300], f: [-.92, -.08, .36], n: [0, -1, -.1], pole: [1, -.4, -.3], c: [.10, .14, .1], touch: .8 },
    // The cane.
    cane: { sp: 'cane', p: [0, 0, 0], f: [-.10, -.38, .92], n: [.02, -.92, -.38], pole: [.9, 0, -1], c: [.85, .95, .6] },
    caneHome: { sp: 'w', scale: false, p: [.020, .962 * k, .182], f: [-.25, -.36, .90], n: [-.02, -.92, -.38], pole: [1, -.1, -.35], c: [.80, .90, .5] },
    caneOver: { sp: 'w', scale: false, p: [.046, .986 * k, .176], f: [-.52, -.34, .78], n: [-.02, -.92, -.38], pole: [1, -.1, -.35], c: [.62, .70, .4] },
    caneSide: { sp: 'w', scale: false, p: [.268, .962 * k, .090], f: [-.05, -.36, .93], n: [-.02, -.92, -.38], pole: [1, -.1, -.6], c: [.80, .90, .5] },
    caneSeat: { sp: 'w', scale: false, p: [.285, .962 * k, -.120], f: [-.05, -.36, .93], n: [-.02, -.92, -.38], pole: [1, -.3, -.5], c: [.80, .90, .5] },
  };
  return O;
}

/** Adds everything that never stops: breath, small shifts of weight, eyes that arrive before the head and a chest that follows after. */
function perform(C, sp) {
  const { S, D: { fit: D }, poses } = C, { G } = S, k = D.k, dur = sp.dur, sat = sp.sat || 0, seatAt = sp.seat || (() => [sat, sat]);
  const track = (K, m) => (K ? curve(K, true) : () => new Array(m).fill(0));
  const pel = track(sp.pel, 6), tor = track(sp.tor, 6), gaze = track(sp.gaze, 3), look = sp.eyes ? curve(sp.eyes, true) : null, mood = track(sp.face, 3), tipK = sp.tip ? curve(sp.tip, true) : null;
  const nb = Math.max(1, Math.round(dur / S.breath)), n1 = Math.max(1, Math.round(dur / 6.4)), n2 = Math.max(1, Math.round(dur / 3.3)), N = (sp.still ?? 1) * S.alive;
  const standFeet = S.stand.feet.map(([x, z, yaw]) => ({ x: x * k, z: z * k, yaw })), seatFeet = S.seat.feet.map(([x, z, yaw]) => ({ x: x * k, z, yaw }));
  const foot = sp.plan || footfalls(D, G, sp.from || (sat ? seatFeet : standFeet), sp.steps || []), auto = sp.auto || (() => 0), slide = sp.slide || 0;
  const st = { x: S.stand.x * k, y: D.ankleY + (D.hipY - D.ankleY) * S.stand.h, z: S.stand.z * k, rx: S.stand.rx || 0, ry: S.stand.ry, rz: S.stand.rz }, se = { x: 0, y: SPACE.seat + .104 * k, z: SPACE.chair + (S.seat.z || 0), rx: S.seat.rx, ry: 0, rz: 0 };
  const home = (n, i, seated) => { const name = n === 'home' ? (seated ? S.lap : S.home)[i] : n === 'go' ? S.go[i] : n; const p = typeof name === 'string' ? poses[name] : name; if (!p) throw new Error('no hand pose ' + name); return p; };
  const keys = [0, 1].map((i) => { const K = sp.arms ? sp.arms[i] : (i === S.lead ? sp.lead : sp.off); return (K || [[0, 'home']]).map(([t, n, arc, seated]) => [t, home(n, i, seated ?? sat), arc]); });
  const hold = (K, ph, late) => { let j = 0; while (j < K.length - 1 && ph >= K[j + 1][0]) j++; const a = K[j], b = K[j + 1] || a, w = b === a ? 0 : (ph - a[0]) / (b[0] - a[0]); return { a: a[1], b: b[1], e: ss(0, 1, w), eh: ss(late, 1, w), arc: b[2] || null }; };
  return (ph, P) => {
    const t = ph * dur, [wz, wy] = seatAt(ph), up = 1 - wy, a = auto(ph), dp = pel(ph), T = tor(ph), br = Math.sin(TAU * ph * nb), s1 = Math.sin(TAU * ph * n1 + C.seed), s2 = Math.sin(TAU * ph * n2 + C.seed * 2.3);
    const R = { x: lerp(st.x, se.x, wz) + dp[0], y: lerp(st.y, se.y, wy) + dp[1], z: lerp(st.z, se.z, wz) + dp[2], rx: lerp(st.rx, se.rx, wy) + dp[3], ry: st.ry * up + dp[4], rz: st.rz * up + dp[5] };
    let base = R.ry, lean = 0, rel = 0, tw = 0, sway = null; const swing = [0, 0]; const frame = [0, 0, 0];
    if (a > 0) {
      const g = carried(D, G, foot, t), l = carried(D, G, foot, t - .085), m = sp.move ? sp.move(ph) : 1; rel = g.rel; frame[0] = g.x * a; frame[1] = (g.z - slide * t) * a; frame[2] = g.yaw * a;
      R.x = lerp(R.x, g.x + G.shift * g.sup, a); R.z = lerp(R.z, g.z - slide * t, a); R.y = lerp(R.y, hipHeight(D, G, foot, t, st.y), a); R.ry = lerp(R.ry, g.yaw - G.yaw * rel, a); R.rz = lerp(R.rz, G.roll * g.sup, a); base *= 1 - a;
      lean = G.lean * m * a; tw = (G.yaw + G.chest) * l.rel * a; for (const i of [0, 1]) swing[i] = (i ? 1 : -1) * l.rel * G.arm * a;
      const beat = Math.abs(l.rel); sway = [G.fling * (1 - beat) * m * a, G.sway * l.sup * a];
    }
    R.x += .0055 * s1 * N * up; R.z += .0035 * s2 * N * up; R.rz += .007 * s1 * N * up; R.ry += .006 * s2 * N;
    if (sp.ride) { const q = sp.ride(ph, t); R.x += q[0]; R.y += q[1]; R.z += q[2]; R.rx += q[3]; R.ry += q[4]; R.rz += q[5]; } // on top of a gait: a limp, a load
    const lag = .16 / dur, z0 = gaze(ph), z1 = look ? look(ph) : gaze(clamp(ph + lag * .8)), z2 = gaze(clamp(ph - lag * 1.6)), yaw = z0[0], turn = clamp(z2[0] - (R.ry - base), -1.1, 1.1) * (sp.follow ?? .20);
    const slump = S.seat.sp || [0, 0], rz = R.rz;
    const feet = [0, 1].map((i) => { const f = foot(i, t); return { ...f, z: f.z - slide * t, gz: f.gz - slide * t }; });
    // The cane: planted, or travelling with the left foot when he walks.
    let tip = null;
    if (C.D.cane) {
      const n = tipK ? tipK(ph) : lerp3(S.tip, S.tipSeat, wy), c = Math.cos(frame[2]), s = Math.sin(frame[2]), w = sp.walkTip ? sp.walkTip(ph) : 0, f = feet[0], fy = f.yaw;
      tip = [n[0] * c + n[2] * s + frame[0], n[1], -n[0] * s + n[2] * c + frame[1]];
      if (w > 0) { const r = -.325 * k, h = .085; tip = lerp3(tip, [f.gx + Math.cos(fy) * r + Math.sin(fy) * h, f.air * .8, f.gz - Math.sin(fy) * r + Math.cos(fy) * h], w); tip[1] += .10 * w * (1 - w); }
    }
    const F = mood(ph), bl = sp.blink || [.31, .78];
    let blink = 0; for (const b of bl) blink = Math.max(blink, ss(.105, .035, Math.abs(ph - b) * dur));
    const arms = [0, 1].map((i) => {
      const h = hold(keys[i], ph, .12), v = sp.live && sp.live[i === S.lead ? 0 : 1], q = v ? v(ph, t) : null;
      return { ...h, swing: swing[i], add: [(q && q[3] || 0) + .0020 * s2 * N, (q && q[4] || 0) + .0025 * br * N, (q && q[5] || 0) + .0022 * s1 * N], curl: [(q && q[0] || 0) + .02 * s2 * N, (q && q[1] || 0) + .03 * s1 * N, (q && q[2] || 0)] };
    });
    solve(C, P, {
      R, feet, breath: br * (sp.wind || 1), blink: Math.min(1, blink), arms, frame, tip, sway,
      sp: [S.post[0] * lerp(1, .8, wy) + slump[0] * wy + T[0] + lean * .6 + .004 * s2 * N, T[1] - base * .5 + tw * .45 + turn * .4, T[2] - rz * .80 + G.sling * swing[0] * a],
      ch: [S.post[1] + slump[1] * wy + T[3] - .012 * br * (sp.wind || 1) + lean * .3, T[4] - base * .5 + tw * .55 + turn * .6, T[5] - rz * .38],
      crane: S.post[2], shrug: (sp.shrug ? sp.shrug(ph) : 0) + (S.shrug || 0),
      gaze: [yaw + .012 * s1 * N, S.brood + z0[1] + .008 * s2 * N + (sp.nod ? sp.nod(t) : 0), z0[2] + .012 * s1 * N], eye: [z1[0], z1[1], 0],
      face: [S.face[0] + F[0], S.face[1] + F[1], F[2] + (sp.jaw ? sp.jaw(ph, t) : 0)], photo: sp.photo ? (H) => sp.photo(ph, H) : null, glasses: sp.glasses ? sp.glasses(ph) : null,
    });
  };
}
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ───────────────────────── the performance ─────────────────────────
const clip = (C, sp, fps = 18) => ({ frames: Math.max(12, Math.round(sp.dur * fps * (sp.slide ? 1 : .82))), dur: sp.dur, ...(sp.once ? { once: true } : {}), ...(sp.travel ? { travel: sp.travel } : {}), pose: perform(C, sp) });

/** The clips every client has. Same intentions, but weight, tempo, hands and amount of movement come from the person. */
function common(C) {
  const { S, D: { fit: D } } = C, { G } = S, k = D.k, q = S.tempo, A = S.amp, hf = G.stride * k / 2, h = G.T / 2, lead = S.lead, sg = lead ? -1 : 1, cane = !!C.D.cane, stash = S.stash, offT = cane ? 'caneSide' : null;
  const sf = S.stand.feet.map(([x, z, yaw]) => ({ x: x * k, z: z * k, yaw })), tf = S.seat.feet.map(([x, z, yaw]) => ({ x: x * k, z, yaw })), tr = G.track * k, to = G.toeOut;
  const side = [-.268 * k, 0, .130 * k], tipT = cane ? { tip: [[0, ...S.tip], [.18, ...side], [.84, ...side], [1, ...S.tip]] } : {}, tipS = cane ? { tip: [[0, ...side], [1, ...side]] } : {};
  const card = (H) => { const a = H[lead], y = a.n.clone().negate(), z = a.f.clone(); return { o: a.T.clone().addScaledVector(a.f, .150 * k).addScaledVector(a.n, .010), q: frameQ(y, z) }; }, flat = (z, t) => ({ o: new V3(sg * PHOTO.x, SPACE.table + .0014, z), q: yawQ(sg * .10 * (1 - t) - sg * .05) });
  const slide = (seat) => ({
    dur: 5.8 * q, once: true, sat: seat, blink: [.10, .70, .93], ...(seat ? {} : tipT),
    lead: [[0, 'home'], [.15, stash, [.05, .02, .06]], [.23, stash], [.44, 'near', [.03, .10, .05]], [.48, 'near'], [.68, 'far'], [.80, 'far'], [1, 'home', [.03, .05, .02]]], off: cane && !seat ? [[0, 'home'], [.18, offT, [.06, .05, 0]], [.84, offT], [1, 'home', [.06, .05, 0]]] : null,
    pel: seat ? null : [[0, 0, 0, 0, 0, 0, 0], [.25, 0, 0, 0, 0, 0, 0], [.46, 0, -.015, -.040, .12, 0, 0], [.72, 0, -.022, -.050, .17, sg * .05, 0], [.82, 0, -.02, -.045, .15, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
    tor: [[0, 0, 0, 0, 0, 0, 0], [.18, .02, sg * -.05, 0, .02, sg * -.08, 0], [.46, .08, sg * .05, 0, .08, sg * .06, 0], [.70, .10, sg * .10, 0, .08, sg * .10, 0], [.82, .08, sg * .04, 0, .05, sg * .04, 0], [1, 0, 0, 0, 0, 0, 0]],
    gaze: [[0, 0, 0, 0], [.14, sg * .10, .22, 0], [.26, sg * .10, .30, 0], [.46, sg * .16, .52, 0], [.62, sg * .12, .46, 0], [.72, 0, .02, sg * .03], [.84, 0, -.01, sg * .02], [1, 0, 0, 0]],
    photo: (ph, H) => { if (ph < .185) return null; const c = card(H), w = ss(.40, .47, ph), z = lerp(.370, PHOTO.z, ss(.48, .68, ph)); if (w <= 0) return c; const f = flat(z, ss(.48, .68, ph)); return { o: c.o.lerp(f.o, w), q: c.q.slerp(f.q, w) }; },
  });
  const taps = [.10, .16, .42, .50, .56], beat = (t, d) => taps.reduce((s, x) => s - .30 * bell(t - (x + d) * 4.4 * q, .055), 0);
  const tap = (seat) => ({
    dur: 4.4 * q, sat: seat, lead: [[0, 'tips']], off: cane && !seat ? [[0, offT]] : null, ...(seat ? {} : tipS), blink: [.72], pel: seat ? null : [[0, 0, -.012, -.035, .08, 0, 0], [1, 0, -.012, -.035, .08, 0, 0]],
    live: [(ph, t) => [beat(t, .024), beat(t, 0), 0]], gaze: [[0, sg * .06, .06, 0], [.22, sg * .10, .20, 0], [.38, sg * .10, .18, 0], [.60, -sg * .04, 0, -sg * .03], [.86, -sg * .04, 0, -sg * .03], [1, sg * .06, .06, 0]],
  });
  // Talking without a word written: the hands carry the sentence, the jaw keeps small time. Meant for when there is text.
  const speak = (seat) => ({
    dur: 8.4 * q, sat: seat, blink: [.12, .37, .52, .81], still: 1.2, off: null,
    lead: [[0, 'home'], [.10, 'home'], [.22, S.talk[0], [.03, .04, .03]], [.32, S.talk[0]], [.42, S.talk[1], [.02, .05, .02]], [.56, S.talk[1]], [.70, 'home', [.03, .03, .03]], [1, 'home']],
    live: [(ph, t) => { const w = ss(.18, .26, ph) * ss(.64, .54, ph), b = Math.sin(TAU * ph * 9); return [.05 * b * w, .08 * b * w, 0, .006 * b * w * A, .012 * Math.abs(b) * w * A, .010 * b * w * A]; }],
    gaze: [[0, 0, 0, 0], [.16, .04 * A, .02, .02], [.30, -.14 * A, .01, -.03 * A], [.42, .05 * A, .05, .02], [.56, .12 * A, -.02, .03 * A], [.74, 0, .06, 0], [.88, -.05 * A, 0, 0], [1, 0, 0, 0]], nod: (t) => .020 * A * Math.sin(t * TAU / (8.4 / 9 * q)),
    face: [[0, 0, 0, 0], [.25, .0008 * A, 0, 0], [.45, -.0004, 0, 0], [.6, .0010 * A, .03, 0], [1, 0, 0, 0]],
    jaw: (ph) => { const n = Math.round(8.4 * q * 2.1), w = Math.min(1, 2.2 * Math.max(0, Math.sin(TAU * ph * 3 - .5))); return .070 * w * (.5 - .5 * Math.cos(TAU * ph * n)) * (.62 + .38 * Math.sin(TAU * ph * 5 + 1)); },
  });
  const stare = (seat) => ({ dur: 7.2, sat: seat, still: .28, wind: .7, blink: S.calm ? [.62] : [.22, .64], gaze: [[0, 0, .035, .012], [.5, 0, .050, .022], [1, 0, .035, .012]], eyes: [[0, 0, 0, 0], [1, 0, 0, 0]], face: [[0, -.0004, -.03, 0], [1, -.0004, -.03, 0]], tor: [[0, .015, 0, 0, .01, 0, 0], [.5, .024, 0, 0, .014, 0, 0], [1, .015, 0, 0, .01, 0, 0]] });
  const nod = (seat) => ({ dur: 2.1 * q, once: true, sat: seat, blink: [.34], gaze: [[0, 0, 0, 0], [.16, 0, -.035, 0], [.36, 0, .155 * A, .015], [.54, 0, .020, .01], [.68, 0, .070 * A, .01], [.86, 0, 0, 0], [1, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.38, .012, 0, 0, .018, 0, 0], [1, 0, 0, 0, 0, 0, 0]] });
  const pointAt = (dir) => {
    const i = cane ? 0 : dir > 0 ? 0 : 1, x = cane && dir < -.5 ? 1.9 : 1, c = Math.cos(dir), s = Math.sin(dir), arm = { sp: 'd', p: [s * .935, .02, c * .935], f: [s, .05, c], n: [-c * (i ? -1 : 1) * .55, -.82, s * (i ? -1 : 1) * .55], pole: [(i ? -1 : 1) * .7, -1, -.2], c: [.03, 1.30, .75], lift: .07, fwd: .10 }, back = { sp: 'd', p: [s * .74, -.10, c * .74], f: [s * .95, .10, c], n: arm.n, pole: arm.pole, c: [.12, 1.05, .6], lift: .04 };
    const K = [[0, 'home'], [.12, 'home'], [.31, arm, [.03, -.04, .02]], [.60, arm], [.70, back], [.78, back], [1, 'home', [.04, -.02, .04]]];
    return { dur: 4.3 * q, once: true, blink: [.17, .63], arms: i ? [null, K] : [K, null], pel: [[0, 0, 0, 0, 0, 0, 0], [.30, s * .016, 0, .010, 0, dir * .16, 0], [.66, s * .016, 0, .010, 0, dir * .14, 0], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.14, 0, -dir * .04, 0, 0, -dir * .04, 0], [.32, .02, dir * .12 * x, 0, .02, dir * .16 * x, 0], [.64, .02, dir * .10 * x, 0, .02, dir * .12 * x, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.15, dir * 1.08, -.05, 0], [.52, dir * 1.14, -.05, dir * .03], [.68, 0, 0, dir * -.05], [.86, 0, .01, dir * -.03], [1, 0, 0, 0]] };
  };
  // Footwork. Times in seconds; a turn is made of real steps, never a swivel on the spot.
  const walkSteps = []; for (let n = -2; n < 6; n++) for (const i of [0, 1]) { const t1 = (n + i / 2) * G.T; walkSteps.push({ i, x: (i ? -tr : tr), z: G.stride * k * (t1 / G.T + .27), yaw: (i ? -to : to), t0: t1 - .40 * G.T, t1 }); }
  const walkFrom = [0, 1].map((i) => ({ x: i ? -tr : tr, z: G.stride * k * (-3 + i / 2 + .27), yaw: i ? -to : to }));
  const swingT = .43 * G.T, enterD = .1 + 3 * h * 1.06 + swingT + 1.5 * q, enterEnd = .02 + 2.12 * h + swingT * 1.1;
  const turnT = [.15, .74, 1.30, 1.86].map((t) => t * q), leaveT = [.12, .68, 1.24, 1.24 + h * 1.1, 1.24 + h * 2.1], leaveD = 1.24 + h * 2.1 + swingT * .9;
  const P = (i, x, z, yaw, t0, d) => ({ i, x: x * k, z: z * k, yaw, t0, t1: t0 + d });
  const away = [{ x: -.080 * k, z: -.045 * k, yaw: 2.80 }, { x: .080 * k, z: .050 * k, yaw: 2.50 }], AWAY = 2.65;
  // Pacing: off to their left, round through the front, all the way across, round again and back to the spot. The turns keep their size, the straight parts follow the length of the stride.
  const pt = (n) => .30 + n * h * 1.16, pd = h * .95, paceD = pt(12) + pd + .50, far = clamp(hf / (.70 * k), .5, 1.04), px = (x) => (Math.abs(x) < .7 ? x * far : Math.sign(x) * (Math.abs(x) - .82 + .82 * far));
  const pp = [[0, .24, -.06, 1.10], [1, .48, .09, 1.30], [0, .90, .01, .25], [1, .73, -.06, -1.0], [0, .15, .08, -HALF], [1, -.45, -.08, -HALF], [0, -.80, .10, -1.0], [1, -.90, .01, -.12], [0, -.74, -.06, 1.10], [1, -.42, .07, 1.30], [0, .02, -.05, .80]].map(([i, x, z, y], n) => P(i, px(x), z, y, pt(n), pd));
  pp.push({ i: 1, ...sf[1], t0: pt(11), t1: pt(11) + pd }, { i: 0, ...sf[0], t0: pt(12), t1: pt(12) + pd });
  const move = (ph) => ss(0, .05, ph), legs = { auto: () => 1 }, tipGo = cane ? { walkTip: () => 1 } : {}, turning = cane ? { arms: [[[0, 'home'], [.03, 'home'], [.16, 'go'], [.80, 'go'], [1, 'home']], [[0, 'home'], [.03, 'home'], [.16, 'go'], [.80, 'go'], [1, 'home']]], walkTip: (ph) => ss(.02, .16, ph) * ss(.97, .80, ph) } : {};
  const sitZ = (ph) => [ss(.14, .60, ph), ss(.24, .70, ph)], riseZ = (ph) => [ss(.66, .20, ph), ss(.82, .30, ph)], tipSit = cane ? [[0, ...S.tip], [.20, ...side], [.55, ...side], [.80, ...S.tipSeat], [1, ...S.tipSeat]] : null;
  return {
    walk: clip(C, { dur: G.T, ...legs, slide: G.stride * k / G.T, plan: footfalls(D, G, walkFrom, walkSteps), arms: [[[0, 'go']], [[0, 'go']]], follow: 0, blink: [.4], ...tipGo, still: .5 }, 32),
    // Comes in, takes the room in on the way, lets the last step settle and arrives with the eyes.
    enter: clip(C, { dur: enterD, once: true, from: [{ x: tr, z: -3.15 * hf, yaw: to }, { x: -tr, z: -2.15 * hf, yaw: -to }], steps: [{ i: 0, x: tr, z: -1.15 * hf, yaw: to, t0: .02, t1: .02 + swingT }, { i: 1, ...sf[1], t0: .02 + h, t1: .02 + h + swingT }, { i: 0, ...sf[0], t0: .02 + 2.12 * h, t1: enterEnd }],
      auto: (ph) => ss(enterEnd + .75, enterEnd - .25, ph * enterD), move: (ph) => ss(enterEnd, .4, ph * enterD), arms: [0, 1].map(() => [[0, 'go'], [(enterEnd - .20) / enterD, 'go'], [Math.min(.97, (enterEnd + .85) / enterD), 'home', S.homeArc || [.04, .04, .04]], [1, 'home']]),
      gaze: [[0, 0, .04, 0], [.16, .38 * A, .02, .02], [.34, -.42 * A, .02, -.03], [.56, -.06, .02, 0], [.70, 0, 0, 0], [1, 0, 0, 0]], blink: [.27, .60], ...(cane ? { walkTip: (ph) => ss(enterEnd + .40, enterEnd - .10, ph * enterD) } : {}), travel: { from: [0, -2.4 * hf], to: [0, 0], yaw: 0 } }, 24),
    stand: clip(C, { dur: 8.2, pel: [[0, 0, 0, 0, 0, 0, 0], [.32, -.006, 0, .004, 0, .01, 0], [.52, -.030 * A, -.003, 0, 0, -.03 * A, -.028 * A], [.80, -.026 * A, -.003, .002, 0, -.03 * A, -.024 * A], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.18, .05, .01, .01], [.30, .07, 0, .015], [.46, -.12 * A, .03, -.02], [.64, -.12 * A, .02, -.02], [.80, 0, 0, 0], [1, 0, 0, 0]], blink: [.11, .41, .74] }, 16),
    glance: clip(C, { dur: 7.4, gaze: [[0, 0, 0, 0], [.10, .34 * A, -.02, .03], [.27, .31 * A, .01, .04], [.38, -.07, .10, -.02], [.55, -.09, .09, -.05 * A], [.68, .02, -.03, 0], [.82, 0, 0, .02], [1, 0, 0, 0]], blink: [.08, .36, .70], face: [[0, 0, 0, 0], [.2, .0008, 0, 0], [.5, -.0006, -.02, 0], [.7, .0010, 0, 0], [1, 0, 0, 0]] }),
    stare: clip(C, stare(0), 13), nod: clip(C, nod(0), 20),
    // The door is behind the players, a little to his right: past them once, longer, listening; back; and once more, quickly.
    checkDoor: clip(C, { dur: 5.4 * q, once: true, pel: [[0, 0, 0, 0, 0, 0, 0], [.22, -.030 * A, 0, 0, 0, -.06, .022], [.44, -.034 * A, 0, .004, .01, -.07, .026], [.64, -.010, 0, 0, 0, -.02, .006], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.24, .02, -.07, 0, .02, -.10, .02], [.44, .03, -.08, 0, .03, -.12, .03], [.62, 0, -.01, 0, 0, -.02, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.07, 0, .06, 0], [.17, -.40, -.05, -.02], [.29, -.42, -.05, -.06], [.44, -.38, -.03, -.10], [.56, .04, .07, 0], [.64, .04, .06, 0], [.71, -.36, -.04, 0], [.79, -.36, -.04, 0], [.88, 0, 0, 0], [1, 0, 0, 0]], follow: .10, blink: [.12, .51, .83], face: [[0, 0, 0, 0], [.25, .0008, 0, 0], [.45, -.0004, -.03, 0], [1, 0, 0, 0]] }),
    lean: clip(C, { dur: 3.3 * q, once: true, blink: [.22, .80], lead: [[0, 'home'], [.12, 'home'], [.56, S.press, [.04, .06, .03]], [1, S.press]], off: [[0, 'home'], [.04, 'home'], [.46, offT || S.press, [.05, .05, .02]], [1, offT || S.press]], ...(cane ? { tip: [[0, ...S.tip], [.40, ...side], [1, ...side]] } : {}),
      pel: [[0, 0, 0, 0, 0, 0, 0], [.16, 0, 0, -.010, .02, 0, 0], [.60, 0, -.030, -.080, .34, 0, 0], [.80, 0, -.034, -.074, .32, 0, 0], [1, 0, -.032, -.076, .33, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.60, .13, 0, 0, .12, 0, 0], [1, .11, 0, 0, .10, 0, 0]], gaze: [[0, 0, 0, 0], [.20, 0, .20, 0], [.45, 0, .16, 0], [.72, 0, -.04, .02], [1, 0, -.03, .01]] }),
    leaning: clip(C, { dur: 7.0, still: .7, lead: [[0, S.press]], off: [[0, offT || S.press]], ...tipS, pel: [[0, 0, -.032, -.076, .33, 0, 0], [.5, .012 * A, -.034, -.072, .33, .02, .012], [1, 0, -.032, -.076, .33, 0, 0]], tor: [[0, .11, 0, 0, .10, 0, 0], [.5, .12, .03, 0, .10, .02, 0], [1, .11, 0, 0, .10, 0, 0]], gaze: [[0, 0, -.03, .01], [.28, .06, -.02, .03], [.46, -.05, .16, 0], [.58, -.05, .14, 0], [.74, 0, -.04, 0], [1, 0, -.03, .01]], blink: [.44, .71] }, 15),
    slidePhoto: clip(C, slide(0), 22), point: clip(C, pointAt(POINT.left), 20), pointRight: clip(C, pointAt(POINT.right), 20), pointAhead: clip(C, pointAt(POINT.ahead), 20),
    tap: clip(C, tap(0), 24), speak: clip(C, speak(0), 20),
    // Feels for the chair, lowers with the weight over the feet, then lets go into the seat and tidies the feet.
    sit: clip(C, { dur: 3.4 * q, once: true, seat: sitZ, from: sf, steps: [{ i: 0, ...tf[0], t0: 2.32 * q, t1: 2.66 * q, lift: .022 }, { i: 1, ...tf[1], t0: 2.62 * q, t1: 3.0 * q, lift: .022 }], arms: [0, 1].map((i) => [[0, 'home', null, 0], [.30, cane && i ? 'caneSide' : 'loose', [.05, .02, .02]], [.50, cane && i ? 'caneSide' : 'loose'], [.86, 'home', [.04, .02, .02], 1], [1, 'home', null, 1]]), ...(cane ? { tip: tipSit } : {}),
      pel: [[0, 0, 0, 0, 0, 0, 0], [.40, 0, 0, 0, .30, 0, 0], [.62, 0, 0, 0, .16, 0, 0], [.74, 0, -.006, 0, .02, 0, 0], [.90, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.16, 0, sg * .10, 0, .04, sg * .10, 0], [.42, .20, 0, 0, .10, 0, 0], [.70, .10, 0, 0, .06, 0, 0], [.92, 0, 0, 0, -.01, 0, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.14, sg * .55, .38, 0], [.32, sg * .10, .22, 0], [.55, 0, .12, 0], [.80, 0, 0, 0], [1, 0, 0, 0]], blink: [.10, .60] }, 22),
    seated: clip(C, { dur: 8.4, sat: 1, tor: [[0, 0, 0, 0, 0, 0, 0], [.35, .01, .02, 0, 0, .02, 0], [.55, -.02, -.03 * A, .02, .01, -.03 * A, .01], [.80, -.01, -.03 * A, .02, .01, -.02 * A, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.16, .05, .02, .01], [.30, .08, .02, .02], [.44, -.16 * A, .05, -.03], [.60, -.14 * A, .04, -.03], [.76, 0, 0, 0], [1, 0, 0, 0]], blink: [.14, .42, .73] }, 15),
    slidePhotoSeated: clip(C, slide(1), 22), tapSeated: clip(C, tap(1), 24), speakSeated: clip(C, speak(1), 20), stareSeated: clip(C, stare(1), 13), nodSeated: clip(C, nod(1), 20),
    // Hands and weight first, then up over the feet; straightens only once standing.
    standUp: clip(C, { dur: 2.9 * q, once: true, seat: riseZ, from: tf, steps: [{ i: 1, ...sf[1], t0: .10 * q, t1: .44 * q, lift: .022 }, { i: 0, ...sf[0], t0: .36 * q, t1: .72 * q, lift: .022 }], arms: [0, 1].map((i) => [[0, 'home', null, 1], [.20, cane && i ? 'caneSeat' : 'thigh', [.03, .03, .02]], [.36, cane && i ? 'caneSeat' : 'thigh'], [.66, cane && i ? 'caneSide' : 'loose', [.03, 0, 0]], [1, 'home', [.05, .03, .04], 0]]), ...(cane ? { tip: [[0, ...S.tipSeat], [.60, ...S.tipSeat], [.80, ...side], [1, ...S.tip]] } : {}),
      pel: [[0, 0, 0, 0, 0, 0, 0], [.30, 0, 0, 0, .28, 0, 0], [.52, 0, 0, 0, .24, 0, 0], [.80, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.30, .22, 0, 0, .12, 0, 0], [.55, .16, 0, 0, .08, 0, 0], [.88, -.01, 0, 0, -.01, 0, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.26, 0, .24, 0], [.50, 0, .14, 0], [.78, 0, 0, 0], [1, 0, 0, 0]], blink: [.22, .74] }, 22),
    turnAway: clip(C, { dur: 3.4 * q, once: true, ...legs, ...turning, move: () => .3, from: sf, steps: [P(0, .06, -.075, 1.15, turnT[0], .50 * q), P(1, .10, .10, 2.05, turnT[1], .50 * q), { i: 0, ...away[0], t0: turnT[2], t1: turnT[2] + .50 * q }, { i: 1, ...away[1], t0: turnT[3], t1: turnT[3] + .40 * q }], auto: (ph) => ss(0, .10, ph), gaze: [[0, 0, 0, 0], [.10, .15, .10, 0], [.34, 1.45, .06, 0], [.60, AWAY, .04, 0], [1, AWAY, .02, 0]], follow: .16, blink: [.16, .50], travel: { from: [0, 0], to: [0, 0], yaw: AWAY } }, 22),
    away: clip(C, { dur: 7.0, ...legs, move: () => 0, from: away, gaze: [[0, AWAY, .02, 0], [.30, AWAY + .10, .10, .03], [.55, AWAY - .28 * A, .06, -.03], [.80, AWAY - .10, .02, 0], [1, AWAY, .02, 0]], blink: [.3], travel: { from: [0, 0], to: [0, 0], yaw: AWAY } }, 13),
    turnBack: clip(C, { dur: 3.2 * q, once: true, ...legs, ...turning, move: () => .3, from: away, steps: [P(1, .04, .125, 1.45, turnT[0], .50 * q), P(0, .085, -.055, .85, turnT[1], .50 * q), { i: 1, ...sf[1], t0: turnT[2], t1: turnT[2] + .50 * q }, { i: 0, ...sf[0], t0: turnT[3], t1: turnT[3] + .40 * q }], auto: (ph) => ss(1, .80, ph), gaze: [[0, AWAY, .02, 0], [.16, AWAY - .5, .02, 0], [.42, .55, .02, 0], [.62, 0, 0, 0], [1, 0, 0, 0]], follow: .16, blink: [.12, .46], travel: { from: [0, 0], to: [0, 0], yaw: 0 } }, 22),
    // To one side, across and back, passing the players' eyes at every turn. Begins and ends standing on the spot.
    pace: clip(C, { dur: paceD, auto: (ph) => ss(0, .05, ph) * ss(1, .94, ph), move: (ph) => ss(.02, .10, ph) * ss(.95, .82, ph), from: sf, steps: pp, arms: [0, 1].map((i) => [[0, 'home'], [.02, 'home'], [.11, S.pace[i], S.homeArc || [.04, .04, .04]], [.84, S.pace[i]], [.98, 'home', S.homeArc || [.04, .04, .04]], [1, 'home']]), gaze: [[0, 0, 0, 0], [.08, 1.15, .10, 0], [.18, .25, .02, 0], [.23, .05, .02, 0], [.32, -1.30, .14, 0], [.42, -1.42, .15, 0], [.50, -.75, .05, 0], [.57, 0, .01, 0], [.66, 1.05, .12, 0], [.77, .60, .05, 0], [.88, 0, 0, 0], [1, 0, 0, 0]], follow: .12, blink: [.14, .29, .53, .72], ...(cane ? { walkTip: (ph) => ss(.01, .09, ph) * ss(.99, .90, ph) } : {}), travel: { from: [0, 0], to: [0, 0], yaw: 0, reach: .95 * k } }, 22),
    leave: clip(C, { dur: leaveD, once: true, ...legs, auto: (ph) => ss(0, .10, ph), move: (ph) => ss(.35, .8, ph), from: sf, steps: [P(0, .06, -.09, 1.15, leaveT[0], .48), P(1, .11, .06, 2.0, leaveT[1], .48), { i: 0, x: -tr, z: -.55 * hf, yaw: PI - .2, t0: leaveT[2], t1: leaveT[2] + swingT }, { i: 1, x: tr, z: -1.55 * hf, yaw: PI - to, t0: leaveT[3], t1: leaveT[3] + swingT }, { i: 0, x: -tr, z: -2.55 * hf, yaw: PI + to, t0: leaveT[4], t1: leaveT[4] + swingT }],
      arms: [0, 1].map(() => [[0, 'home'], [.10, 'home'], [.45, 'go', [.05, .03, .05]], [1, 'go']]), gaze: [[0, 0, 0, 0], [.08, .05, .10, 0], [.30, 1.35, .05, 0], [.55, 2.75, .03, 0], [.75, PI, .02, 0], [1, PI, .02, 0]], follow: .12, blink: [.10, .45], ...(cane ? { walkTip: (ph) => ss(.05, .30, ph) } : {}), travel: { from: [0, 0], to: [0, -1.75 * hf], yaw: PI } }, 24),
  };
}
const frameQ = (y, z) => { const Y = y.clone().normalize(), Z = z.clone().addScaledVector(Y, -z.dot(Y)).normalize(); return Qi().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3().crossVectors(Y, Z), Y, Z)); };

/** Hands meeting in front of the body for a small job: both arrive, work for a while (live), and go home again. */
const small = (dur, lead, off, o) => ({ dur, once: true, lead: [[0, 'home'], [.06, 'home'], [.24, lead, [.03, .02, .04]], [.72, lead], [.94, 'home', [.04, .02, .03]], [1, 'home']], off: off ? [[0, 'home'], [.04, 'home'], [.21, off, [.03, .02, .04]], [.75, off], [.96, 'home', [.04, .02, .03]], [1, 'home']] : null, ...o });
const during = (a, b, ph) => ss(a, a + .05, ph) * ss(b, b - .05, ph);
/** A pull that starts slowly, gives, and rests. */
const tug = (ph, at, w = .045) => bell(ph - at, w);

// ───────────────────────── who they are when they move ─────────────────────────
// stand / seat: feet as [x, z, turn out] (sitting: z in metres from the spot). post = bend of spine and chest, neck pushed forward. brood = head lowered while the eyes stay up.
// home, lap, go, pace = where the hands live, [left, right]. lead = the hand that does things (1 = right). alive = how much they drift when still.
const STYLE = {
  executive: {
    stand: { x: .016, z: .006, h: .990, ry: -.06, rz: .026, feet: [[.098, -.012, .16], [-.112, .034, -.24]] }, seat: { rx: -.13, sp: [.05, .05], feet: [[.100, .135, .10], [-.115, .015, -.16]] },
    post: [-.012, -.022, .02], brood: -.030, breath: 4.4, alive: .85, amp: .85, tempo: 1.0, face: [0, -.05], calm: true, lead: 1, home: ['pocket', 'hang'], lap: ['restUnder', 'rest'], go: ['hang', 'hang'], pace: ['pocket', 'loose'], stash: 'inside', press: 'table', talk: ['offer', 'chop'],
    G: { stride: 1.48, T: 1.14, track: .072, toeOut: .13, lift: .056, push: .82, strike: .34, heel: .29, yaw: .09, chest: .10, roll: .040, shift: .008, lean: .030, arm: .36, sling: .020, fling: .030, sway: .020 },
  },
  elegant: {
    stand: { x: .020, z: 0, h: .993, ry: .10, rz: .034, feet: [[.052, -.030, .20], [-.074, .052, -.30]] }, seat: { rx: -.03, sp: [-.02, -.02], feet: [[.052, .075, .16], [-.040, .100, .10]] },
    post: [-.020, -.030, -.03], brood: -.045, breath: 5.2, alive: .40, amp: .60, tempo: 1.14, face: [.0006, -.04], calm: true, lead: 1, home: ['claspUnder', 'clasp'], lap: ['lapUnder', 'lap'], go: ['hang', 'hang'], pace: ['behindUnder', 'behind'], stash: 'inside', press: 'tips', talk: ['offer', 'clasp'],
    G: { stride: 1.34, T: 1.12, track: .036, toeOut: .06, lift: .052, push: .84, strike: .33, heel: .28, yaw: .125, chest: .075, roll: .052, shift: .006, lean: .006, arm: .26, sling: 0, fling: .070, sway: .034 },
  },
  heavy: {
    stand: { x: .010, z: 0, h: .984, ry: .03, rz: .014, feet: [[.172, -.010, .30], [-.176, .020, -.34]] }, seat: { rx: -.20, sp: [.12, .10], feet: [[.215, .080, .34], [-.220, .060, -.36]] },
    post: [.030, .050, .12], brood: .050, breath: 3.4, alive: 1.0, amp: .80, tempo: 1.12, face: [-.0012, -.10], shrug: .03, out: .045, lead: 1, home: ['loose', 'loose'], lap: ['thigh', 'thigh'], go: ['loose', 'loose'], pace: ['loose', 'loose'], stash: 'pocket', press: 'fists', talk: ['chop', 'offer'], homeArc: [.03, 0, .03],
    G: { stride: 1.36, T: 1.20, track: .128, toeOut: .24, lift: .050, push: .70, strike: .27, heel: .29, yaw: .07, chest: .13, roll: .062, shift: .022, lean: .045, arm: .27, sling: .055, fling: .018, sway: .016 },
  },
  tough: {
    stand: { x: .034, z: .004, h: .986, ry: .14, rz: .060, feet: [[.080, -.020, .10], [-.150, .050, -.42]] }, seat: { rx: -.10, sp: [.18, .06], feet: [[.150, .085, .26], [-.165, .005, -.30]] },
    post: [.018, .010, .04], brood: .030, breath: 3.8, alive: .95, amp: 1.0, tempo: .94, face: [-.0006, -.10], lead: 1, home: ['crossUnder', 'cross'], lap: ['thigh', 'rest'], go: ['loose', 'loose'], pace: ['loose', 'loose'], stash: 'pocket', press: 'fists', talk: ['chop', 'offer'], homeArc: [.05, .02, .10],
    G: { stride: 1.42, T: 1.04, track: .062, toeOut: .12, lift: .056, push: .86, strike: .34, heel: .26, yaw: .10, chest: .105, roll: .048, shift: .014, lean: .050, arm: .34, sling: .040, fling: .020, sway: .012 },
  },
  nerd: {
    stand: { x: .006, z: -.004, h: .986, ry: -.05, rz: .012, feet: [[.066, .010, -.06], [-.074, -.012, .02]] }, seat: { z: .10, rx: .06, sp: [.16, .12], feet: [[.075, .010, -.10], [-.070, -.050, .08]] },
    post: [.055, .110, .24], brood: .020, breath: 2.7, alive: 1.7, amp: 1.25, tempo: .84, face: [.0010, .15], shrug: .07, lead: 1, home: ['straps', 'straps'], lap: ['lapUnder', 'lap'], go: ['straps', 'hang'], pace: ['straps', 'loose'], stash: 'pocket', press: 'tips', talk: ['offer', 'offer'], homeArc: [.04, .02, .06],
    G: { stride: 1.22, T: .94, track: .052, toeOut: .02, lift: .060, push: .80, strike: .30, heel: .24, yaw: .07, chest: .05, roll: .034, shift: .010, lean: .050, arm: .24, sling: .010, fling: .020, sway: .010 },
  },
  elder: {
    stand: { x: 0, z: -.010, h: .968, ry: 0, rz: .008, feet: [[.108, -.020, .22], [-.112, -.006, -.26]] }, seat: { rx: -.06, sp: [.16, .16], feet: [[.120, .060, .16], [-.110, .035, -.12]] },
    post: [.130, .175, .26], brood: .110, breath: 4.9, alive: .50, amp: .55, tempo: 1.36, face: [-.0010, -.06], calm: true, lead: 0, home: ['caneOver', 'caneHome'], lap: ['thigh', 'caneSeat'], go: ['hang', 'cane'], pace: ['behindUnder', 'cane'], stash: 'inside', press: 'table', talk: ['offer', 'chop'], tip: [0, 0, .195], tipSeat: [-.285, 0, -.055],
    G: { stride: .92, T: 1.42, track: .076, toeOut: .16, lift: .036, push: .48, strike: .17, heel: .32, yaw: .05, chest: .04, roll: .036, shift: .014, lean: .030, arm: .16, sling: .012, fling: .022, sway: .022 },
  },
};

/** What only this one does. */
const OWN = {
  executive: (C) => ({
    // Two fingers to the knot of the tie, a short settle, chin up out of the collar.
    fidget: clip(C, small(3.9, 'tie', null, { live: [(ph) => { const w = during(.24, .72, ph), b = Math.sin(TAU * ph * 5); return [.05 * b * w, .06 * b * w, 0, .004 * b * w, .006 * b * w, 0]; }], gaze: [[0, 0, 0, 0], [.24, .06, -.05, .02], [.44, -.10, -.09, -.06], [.60, .08, -.08, .05], [.82, 0, 0, 0], [1, 0, 0, 0]], blink: [.20, .66] }), 20),
    // One cuff, then a look at the watch: long enough to be noticed.
    cuffs: clip(C, small(5.0, 'onCuff', 'offCuff', { live: [(ph) => { const a = tug(ph, .36) + .7 * tug(ph, .47); return [.1 * a, .1 * a, 0, .020 * a, 0, 0]; }, (ph) => { const w = during(.52, .74, ph); return [0, 0, 0, 0, .030 * w, 0]; }], gaze: [[0, 0, 0, 0], [.22, .12, .46, .02], [.50, .12, .44, .02], [.66, .12, .48, -.03], [.80, 0, -.02, 0], [1, 0, 0, 0]], blink: [.17, .70], tor: [[0, 0, 0, 0, 0, 0, 0], [.30, .03, .05, 0, .02, .04, 0], [.70, .03, .05, 0, .02, .04, 0], [1, 0, 0, 0, 0, 0, 0]] }), 20),
  }),
  elegant: (C) => ({
    // Something on the sleeve. It is gone after one stroke.
    fidget: clip(C, small(4.6, 'onCuff', 'offCuff', { live: [(ph) => { const s = ss(.40, .56, ph) * ss(.74, .66, ph); return [-.25 * s, -.15 * s, 0, -.050 * s, .012 * Math.sin(PI * s), 0]; }], gaze: [[0, 0, 0, 0], [.22, .14, .40, .03], [.56, .16, .38, .03], [.70, 0, -.02, 0], [1, 0, 0, 0]], blink: [.62], tor: [[0, 0, 0, 0, 0, 0, 0], [.3, 0, .05, 0, 0, .04, 0], [.7, 0, .05, 0, 0, .04, 0], [1, 0, 0, 0, 0, 0, 0]] }), 20),
    // Draws the glove tight, finger by finger, without hurry, and looks up before the last one.
    gloves: clip(C, small(6.2, 'onCuff', 'offCuff', { live: [(ph) => { const a = tug(ph, .32) + tug(ph, .43) + tug(ph, .54) + tug(ph, .65), step = ss(.36, .40, ph) + ss(.47, .51, ph) + ss(.58, .62, ph); return [.22 * a, .22 * a, .1 * a, .030 * a - .034, -.004 * step, .010 * step - .016]; }, (ph) => { const a = tug(ph, .32) + tug(ph, .43) + tug(ph, .54) + tug(ph, .65); return [-.10 * a, -.10 * a, 0, .004 * a, 0, 0]; }], gaze: [[0, 0, 0, 0], [.20, .12, .42, .03], [.50, .10, .40, .02], [.60, 0, 0, -.03], [.78, 0, -.02, -.02], [1, 0, 0, 0]], blink: [.18, .56] }), 20),
  }),
  heavy: (C) => ({
    // Fingers through the beard, along the jaw.
    fidget: clip(C, small(4.4, { ...C.poses.face, p: add(C.poses.face.p, [.012, -.030, .014]) }, null, { live: [(ph) => { const w = during(.24, .72, ph), b = Math.sin(TAU * ph * 6); return [.22 * b * w, .20 * b * w, 0, .010 * w * Math.sin(TAU * ph * 3), .011 * b * w, 0]; }], gaze: [[0, 0, 0, 0], [.26, .14, .06, .06], [.52, -.16, .05, .08], [.76, 0, 0, 0], [1, 0, 0, 0]], blink: [.30, .70] }), 20),
    // Fist into the palm, a slow roll of the neck to either side.
    knuckles: clip(C, small(5.6, 'offFist', 'onFist', { live: [(ph) => { const a = tug(ph, .36, .035) + tug(ph, .60, .035); return [.10 * a, .10 * a, 0, -.014 * a, 0, .012 * a]; }, (ph) => { const a = tug(ph, .36, .035) + tug(ph, .60, .035); return [.35 * a, .35 * a, .2 * a, 0, 0, -.010 * a]; }], shrug: (ph) => .05 * (tug(ph, .36) + tug(ph, .60)), gaze: [[0, 0, 0, 0], [.22, 0, .12, 0], [.38, .10, .10, .34], [.50, 0, .16, .04], [.62, -.12, .08, -.36], [.78, 0, 0, 0], [1, 0, 0, 0]], blink: [.40, .74] }), 20),
  }),
  tough: (C) => ({
    // Works the taped knuckles with the other hand.
    fidget: clip(C, small(4.0, 'offFist', 'onFist', { live: [(ph) => { const w = during(.24, .72, ph), b = Math.sin(TAU * ph * 5); return [.10 * b * w, .10 * b * w, 0, .004 * b * w, 0, 0]; }, (ph) => { const w = during(.24, .72, ph), b = Math.sin(TAU * ph * 5); return [.12 * b * w, .12 * b * w, .3 * b * w, .010 * b * w, .006 * Math.cos(TAU * ph * 5) * w, 0]; }], pel: [[0, 0, 0, 0, 0, 0, 0], [.35, -.045, -.004, 0, 0, -.10, -.075], [.75, -.045, -.004, 0, 0, -.10, -.075], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.26, 0, .34, .04], [.50, 0, .32, .05], [.62, -.10, .02, -.04], [.82, 0, 0, 0], [1, 0, 0, 0]], blink: [.22, .58] }), 20),
    // The back of one finger down the scar, as if to check it is still there.
    scar: clip(C, small(4.8, 'face', null, { live: [(ph) => { const s = ss(.30, .62, ph); return [-.05, .15, 0, .004 * s, .030 - .062 * s, -.008 * s]; }], gaze: [[0, 0, 0, 0], [.24, .20, .10, -.05], [.55, .26, .14, -.07], [.74, 0, .01, 0], [1, 0, 0, 0]], blink: [.33, .68] }), 20),
  }),
  nerd: (C) => {
    const U = C.D.fit.coat(HALF, C.D.fit.hipY + .36 * C.D.fit.k)[2] / C.D.fit.k, sx = C.D.fit.at.lUpperArm.x / C.D.fit.k;
    const held = { sp: 'c', p: [-sx + .078, -.245, U + .165], f: [-.62, .30, .55], n: [-.55, .20, -.80], pole: [.9, -1, -.1], c: [.55, .75, .55] }, cloth = { sp: 'c', p: [-sx + .070, -.262, U + .150], f: [-.70, .36, .42], n: [-.45, .05, -.90], pole: [.9, -1, -.1], c: [.55, .60, .60] };
    const rub = (ph) => during(.34, .70, ph), a = (ph) => TAU * ph * 14;
    return {
      // Pushes the glasses up, changes foot, changes back, swallows.
      fidget: clip(C, small(3.4, 'brow', null, { live: [(ph) => { const s = tug(ph, .36, .05); return [0, 0, 0, 0, .012 * s, -.010 * s]; }], pel: [[0, 0, 0, 0, 0, 0, 0], [.20, .024, -.003, 0, 0, .04, .034], [.52, .022, -.003, 0, 0, .04, .030], [.78, -.022, -.003, .004, 0, -.05, -.034], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.20, -.10, .12, 0], [.36, 0, -.03, 0], [.52, .42, .03, .04], [.66, .02, .02, 0], [.80, -.26, .14, -.03], [1, 0, 0, 0]], blink: [.12, .37, .56, .82], shrug: (ph) => .05 * bell(ph - .62, .14) }), 22),
      // Takes them off, breathes, rubs them on the hem of the jumper, looks up at a blurred room, and puts them back.
      polishGlasses: clip(C, { dur: 7.6, once: true, lead: [[0, 'home'], [.03, 'home'], [.13, 'temple', [.05, .02, .05]], [.165, 'temple'], [.31, held, [.03, -.02, .05]], [.71, held], [.82, 'temple', [.03, -.02, .06]], [.87, 'temple'], [1, 'home', [.05, .02, .05]]], off: [[0, 'home'], [.14, 'home'], [.31, cloth, [.03, 0, .04]], [.71, cloth], [.90, 'home', [.04, 0, .04]], [1, 'home']],
        live: [(ph) => { const w = rub(ph); return [0, 0, .06 * w * Math.sin(a(ph)), .003 * w * Math.cos(a(ph)), .004 * w * Math.sin(a(ph)), 0]; }, (ph) => { const w = rub(ph); return [.12 * w * Math.sin(a(ph)), .12 * w * Math.sin(a(ph)), .25 * w * Math.cos(a(ph)), .009 * w * Math.cos(a(ph)), .009 * w * Math.sin(a(ph)), 0]; }],
        glasses: (ph) => ({ hand: 1, on: clamp(ss(.235, .160, ph) + ss(.800, .862, ph)) }), tor: [[0, 0, 0, 0, 0, 0, 0], [.30, .05, 0, 0, .06, 0, 0], [.68, .05, 0, 0, .06, 0, 0], [.90, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
        gaze: [[0, 0, 0, 0], [.13, 0, .05, 0], [.24, 0, .26, 0], [.36, 0, .44, .02], [.48, 0, .42, .02], [.55, .05, -.04, .05], [.63, -.06, -.02, -.03], [.70, 0, .34, 0], [.84, 0, .02, 0], [1, 0, 0, 0]], face: [[0, 0, 0, 0], [.20, -.0012, -.10, 0], [.56, -.0018, -.12, .012], [.80, -.0010, -.06, 0], [.90, .0010, .02, 0], [1, 0, 0, 0]], blink: [.17, .27, .535, .575, .85, .89] }, 24),
    };
  },
  elder: (C) => ({
    // Nothing moves but the upper hand, shifting its grip on the lower one.
    fidget: clip(C, { dur: 5.4, once: true, still: .4, live: [(ph) => { const w = during(.18, .80, ph); return [-.28 * w * Math.max(0, Math.sin(TAU * ph * 4)), -.24 * w * Math.max(0, Math.sin(TAU * ph * 4 - .7)), 0, 0, .004 * w, 0]; }], gaze: [[0, 0, 0, 0], [.30, -.05, .04, -.04], [.70, .04, .02, .05], [1, 0, 0, 0]], blink: [.52] }, 18),
    // Lifts the cane a hand's breadth and sets it down. Then once more.
    caneTap: clip(C, { dur: 4.2, once: true, still: .4, tip: [[0, ...C.S.tip], [.20, ...C.S.tip], [.34, 0, .058, .200], [.40, 0, .058, .200], [.435, ...C.S.tip], [.54, ...C.S.tip], [.63, 0, .040, .198], [.66, 0, .040, .198], [.69, ...C.S.tip], [1, ...C.S.tip]], live: ((f) => [f, f])((ph) => { const y = .058 * ss(.20, .34, ph) * ss(.435, .40, ph) + .040 * ss(.54, .63, ph) * ss(.69, .66, ph); return [0, 0, 0, 0, y, 0]; }), gaze: [[0, 0, 0, 0], [.30, 0, -.03, 0], [.44, 0, .03, 0], [.70, 0, .01, .03], [1, 0, 0, 0]], blink: [.45] }, 24),
  }),
};

/** The engine, handed to entry-clips-a.js and entry-clips-b.js, which must not import this file. */
const K = {
  THREE, PAL, Builder, ring, mix, rng, SPACE, POINT, PHOTO, PI, TAU, HALF, clamp, lerp, lerp3, ss, bell, smax, spow, add, sub, dot, cross, len, unit, curve, herm,
  V3, UP, vec, Qi, basis, yawQ, euler, frameQ, put, restArms, handPoses, plant, skirt, footfalls, HANN, HANN_S, carried, hipHeight, solve, perform, clip, common, small, during, tug, STYLE, OWN, HAND_TILT, JOINT, frontOf, backOf,
};
/** The entrance clips of one client. Each is posed three times here, so a clip with a fault in it is left out now instead of stopping the film later. */
function entrances(id, C) {
  const make = ENTRY_A[id] || ENTRY_B[id], out = {}; let made = {}; if (!make) return out;
  try { made = make(C, K) || {}; } catch (e) { console.error(`entrance clips of ${id}`, e); return out; }
  const check = (n, x = 0, y = 0, z = 0) => { if (!C.D.fit.at[n]) throw new Error(`unknown bone ${n}`); if (!Number.isFinite(x + y + z)) throw new Error(`${n} is not a number`); }, dry = { rot: check, move: check };
  for (const [name, c] of Object.entries(made)) {
    try { if (!(c.dur > 0) || !Number.isInteger(c.frames) || c.frames < 2) throw new Error('no length'); for (const ph of [0, .47, c.once ? 1 : .93]) c.pose(ph, dry); out[name] = c; } catch (e) { console.error(`entrance clip ${name} of ${id}`, e); }
  }
  return out;
}
function cast(id, D, build, seed) {
  const C = { id, D, S: STYLE[id], seed, rest: restArms(D.fit) }; C.poses = handPoses(C); C.clips = { ...common(C), ...OWN[id](C) }; Object.assign(C.clips, entrances(id, C)); return C;
}
const CAST = { executive: cast('executive', EXEC, buildExec, .7), elegant: cast('elegant', COLD, buildCold, 1.9), heavy: cast('heavy', HEAVY, buildHeavy, 3.1), tough: cast('tough', TOUGH, buildTough, 4.4), nerd: cast('nerd', NERD, buildNerd, 5.2), elder: cast('elder', ELDER, buildElder, .2) };

// ───────────────────────── acts ─────────────────────────
// Each entry: { clip, dur, mark, look }. mark = index in the bunker's marks.client, or a place of its own { x, z, yaw } counted from the same origin.
// Entries that point also carry side = { left, right, ahead }: the clip to use instead when the display is on that side of the body.
// Every act starts standing, because they walk in first, and fits the 24 seconds the briefing gives it. enter, leave and the clips at a table with a chair are there for other stagings.
const STEP = { x: -.05, z: -1.76, yaw: 0 }, TABLE = { x: -.05, z: -1.42, yaw: 0 }; // one pace back from the table, and close enough to touch it (SPACE.edge)
const CHAIR = { x: 1.758, z: -1.899, yaw: -.5 }; // in front of the chair that stands behind the right end of the table (SPACE.chair)
const SIDE = { left: 'point', right: 'pointRight', ahead: 'pointAhead' };
function acts(id, L) {
  const c = CAST[id].clips; return L.map((A) => A.map(([name, mark, look, dur]) => { if (!c[name]) throw new Error('no clip ' + name); return { clip: name, dur: +(dur || c[name].dur).toFixed(2), mark, look, ...(/^point/.test(name) ? { side: SIDE } : {}) }; }));
}
const ACTS = {
  executive: [
    [['cuffs', STEP, 'table'], ['slidePhoto', TABLE, 'table'], ['point', TABLE, 'display'], ['lean', TABLE, 'table'], ['leaning', TABLE, 'players', 4]],
    [['stand', 3, 'players', 3], ['pace', 3, 'players'], ['pointRight', 3, 'display'], ['fidget', 3, 'players'], ['nod', 3, 'players']],
    [['fidget', STEP, 'players'], ['tap', TABLE, 'players', 4.4], ['pointRight', TABLE, 'display'], ['checkDoor', TABLE, 'players'], ['stare', TABLE, 'players', 3.5]],
  ],
  elegant: [
    [['stare', 4, 'players', 4], ['turnAway', 4, 'away'], ['away', 4, 'away', 2.5], ['turnBack', 4, 'players'], ['point', 4, 'display'], ['stare', 4, 'players', 4]],
    [['gloves', STEP, 'table'], ['slidePhoto', TABLE, 'table'], ['pointRight', TABLE, 'display'], ['stare', TABLE, 'players', 5]],
    [['stand', CHAIR, 'players', 2.5], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 5], ['nodSeated', CHAIR, 'players'], ['stareSeated', CHAIR, 'players', 7]],
    [['glance', 2, 'players', 5], ['fidget', 2, 'table'], ['point', 2, 'display'], ['turnAway', 2, 'away'], ['away', 2, 'away', 4]],
  ],
  heavy: [
    [['checkDoor', STEP, 'players'], ['lean', TABLE, 'table'], ['leaning', TABLE, 'players', 5], ['point', TABLE, 'display'], ['nod', TABLE, 'players']],
    [['stand', CHAIR, 'players', 2.5], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 5], ['nodSeated', CHAIR, 'players'], ['standUp', CHAIR, 'players'], ['knuckles', CHAIR, 'players']],
    [['knuckles', 5, 'players'], ['pointRight', 5, 'display'], ['fidget', 5, 'players'], ['stare', 5, 'players', 4]],
    [['fidget', STEP, 'players'], ['slidePhoto', TABLE, 'table'], ['point', TABLE, 'display'], ['stare', TABLE, 'players', 5]],
  ],
  tough: [
    [['scar', 1, 'players'], ['slidePhoto', TABLE, 'table'], ['pointRight', TABLE, 'display'], ['lean', TABLE, 'table'], ['leaning', TABLE, 'players', 4]],
    [['fidget', 3, 'table'], ['checkDoor', 3, 'players'], ['point', 3, 'display'], ['scar', 3, 'players'], ['stare', 3, 'players', 4]],
    [['stand', 3, 'players', 2.5], ['pace', 3, 'players'], ['point', 3, 'display'], ['turnAway', 3, 'away'], ['away', 3, 'away', 3]],
  ],
  nerd: [
    [['fidget', STEP, 'players'], ['polishGlasses', STEP, 'table'], ['slidePhoto', TABLE, 'table'], ['point', TABLE, 'display'], ['checkDoor', TABLE, 'players']],
    [['stand', CHAIR, 'players', 2], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 4], ['standUp', CHAIR, 'players'], ['fidget', CHAIR, 'players'], ['pointRight', CHAIR, 'display'], ['nod', CHAIR, 'players']],
    [['pace', 3, 'players'], ['pointRight', 3, 'display'], ['polishGlasses', 3, 'players'], ['nod', 3, 'players']],
  ],
  elder: [
    [['stare', 3, 'players', 5], ['caneTap', 3, 'players'], ['point', 3, 'display'], ['stare', 3, 'players', 5], ['nod', 3, 'players']],
    [['stand', CHAIR, 'players', 2], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 6], ['nodSeated', CHAIR, 'players'], ['stareSeated', CHAIR, 'players', 7]],
    [['fidget', STEP, 'players'], ['slidePhoto', TABLE, 'table'], ['pointRight', TABLE, 'display'], ['stare', TABLE, 'players', 5]],
  ],
};
const entry = (id, D, build) => ({ bones: D.fit.bones, build, stride: STYLE[id].G.stride * D.fit.k, hand: STYLE[id].lead ? -1 : 1, clips: CAST[id].clips, acts: acts(id, ACTS[id]) });

/** Six clients. Same shape as PEOPLE, plus acts. `speak` and `speakSeated` move the jaw and are not in any act: they are for when the director has written lines. */
export const CLIENTS = {
  executive: entry('executive', EXEC, buildExec),
  elegant: entry('elegant', COLD, buildCold),
  heavy: entry('heavy', HEAVY, buildHeavy),
  tough: entry('tough', TOUGH, buildTough),
  nerd: entry('nerd', NERD, buildNerd),
  elder: entry('elder', ELDER, buildElder),
};
