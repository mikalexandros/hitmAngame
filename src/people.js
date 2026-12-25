// THE CAST. Two pedestrians, modelled and animated in code. Tailored figures about seven heads tall,
// drawn as clean coat silhouettes with faces cut in planes. Model space: soles on y = 0, facing +z, +x is their left.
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
const smax = (a, b, k = .06) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2;
const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Smooth curve through rows [t, v0, v1, ...] with no overshoot. Returns t => [v0, v1, ...]. The last answer is kept, because searches round a form ask for one height many times; never change a returned row. */
function curve(K) { const f = spline(K); let at = NaN, row = null; return (t) => { if (t !== at) { row = f(t); at = t; } return row; }; }
function spline(K) {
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

// ───────────────────────── sculpting tools ─────────────────────────
// A "form" is (angle, height) => point; angle 0 is their left, 90 degrees the front, 270 the back.
// A "surf" is (u, v) => point on the front or back of a form, so that du x dv points outward. Things worn on the body lie on surfs.
/** Angle on a form at height v where it is x wide; ahead = on the front half. */
const angleOn = (form, x, v, ahead) => { let lo = ahead ? 0 : PI, hi = ahead ? PI : TAU; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2, q = form(m, v)[0]; if (ahead ? q > x : q < x) lo = m; else hi = m; } return (lo + hi) / 2; };
/** Surfs are remembered per form: left and right, and every outfit cut on the same block, ask for the same points again. Never change a returned point. */
const halves = (ahead) => { const known = new WeakMap(); return (form) => {
  let surf = known.get(form); if (surf) return surf;
  const seen = new Map(); surf = (u, v) => { const key = Math.round((u + 1) * 1e7) * 3e7 + Math.round((v + .5) * 1e7); let p = seen.get(key); if (!p) seen.set(key, p = form(angleOn(form, ahead ? u : -u, v, ahead), v)); return p; };
  known.set(form, surf); return surf;
}; };
const frontOf = halves(true), backOf = halves(false);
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
/** Long band down a surf (placket, vent, belt end): section(v) = [[u, lift], ...] closed. Rows follow the cloth beneath so both bend together. */
const strip = (b, surf, vs, section) => b.loft(vs.map((v) => section(v).map(([u, o]) => onSurf(surf, u, v, o))));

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
  // A slim bridge and tip, with separate wings; where the two meet there is a natural groove.
  const h = NOSE(v)[0] * F.nose, w = NOSE_W(v)[0] * F.noseW;
  z += Math.max(h * (1 - ss(.35, 1.5, x / w)), .0122 * F.nose * bell(x - .0106 * F.noseW, .0054) * bell(v - .0735, .0060));
  return z;
}
function headPoint(a, yF, yB, w, zf, zb, pw) {
  const c = Math.cos(a), s = Math.sin(a), e = 2 / pw;
  return [spow(c, e) * w, yB + (yF - yB) * (1 + s) / 2, ZC + (s > 0 ? s ** e * (zf - ZC) : -((-s) ** e) * (ZC - zb))];
}
function headForm(K, F) {
  const k = curve(K);
  return (a, v) => { const [yB, w, zf, zb, pw] = k(v), p = headPoint(a, v, yB, w, zf, zb, pw), s = Math.sin(a); if (s > 0) p[2] += features(Math.abs(p[0]), v, F) * Math.min(1, s * 3); return p; };
}
const HEAD_ROWS = [
  [0, .006, .013, .021, .029, .0345, .0372, .0400, .0428, .0450, .0474, .0500, .0535, .058, .063, .0668, .0690, .0715, .0745, .079, .085, .092, .099, .106, .112, .1175, .123, .1285, .134, .139, .146, .157, .172, .190, .210, .225, .2340],
  [0, .012, .0295, .0398, .0505, .066, .0745, .096, .118, .1365, .165, .200, .230],
];

function buildHead(b, H, lod) {
  const { form, F, tone } = H, vs = HEAD_ROWS[lod], n = lod ? 12 : 40, A = [];
  for (let j = 0; j < n; j++) { const t = j / n * TAU; A.push(t + (lod ? .5 : .6) * Math.cos(t)); } // points crowd toward the face
  const under = [[.026, .080, .030, .030, -.045], [.006, .062, .042, .066, -.056]].slice(lod);
  const rings = under.map((u) => A.map((a) => headPoint(a, ...u, 1.8)));
  for (const v of vs) rings.push(A.map((a) => form(a, v)));
  const shade = mix(tone.skin, PAL.umber, .20);
  b.paint(tone.skin).loft(rings, { colorAt: (i, j) => {
    if (i < under.length) return shade;
    const v = vs[i - under.length], p = rings[i][j], x = Math.abs(p[0]); if (Math.sin(A[j]) < 0) return null;
    if (lod) { const lip = ss(F.lipW + .003, F.lipW - .005, x) * ss(.0350, .0385, v) * ss(.0545, .0500, v); if (lip > .05) return mix(tone.skin, tone.lip, lip); }
    const nostril = lod ? 0 : bell(x - .0068, .0036) * bell(v - .0686, .0022); if (nostril > .15) return mix(tone.skin, PAL.umber, .72 * nostril);
    const eye = bell(x - .031, .018) * bell(v - .1175, .012), warm = Math.min(1, bell(x - .044, .017) * bell(v - .085, .015) + .8 * bell(x, .012) * bell(v - .076, .010));
    const beard = tone.beard * ss(.066, .044, v) * ss(-.02, .02, p[2]);
    let c = tone.skin;
    if (warm > .06) c = mix(c, PAL.rust, .27 * warm);
    if (eye > .08) c = mix(c, PAL.umber, tone.socket * eye);
    if (beard > .01) c = mix(c, PAL.umber, beard);
    return c;
  } });

  const face = frontOf(form), Y = H.eye, [ex, ey] = EYE;
  // Lid lines: k = +up for the upper one, -down for the lower.
  const lidY = (u, k) => { const c = clamp((u - ex) / Y.w, -1, 1); return ey + c * Y.tilt + k * Math.sqrt(1 - c * c) ** 1.25; };
  const ball = (u, v) => { const p = face(u, v), du = (u - ex) / Y.w, dv = (v - ey) / (v > ey ? Y.up : Y.down); return [p[0], p[1], p[2] + .0016 + .0032 * Math.max(0, 1 - du * du - dv * dv)]; };
  const line = (surf, n, span, vAt, lift) => Array.from({ length: n }, (_, i) => { const u = ex + Y.w * lerp(span[0], span[1], i / (n - 1)), p = surf(u, vAt(u)); return [p[0], p[1], p[2] + lift]; });
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const m = lod ? 6 : 14, eye = Array.from({ length: m }, (_, i) => { const t = i / m * TAU, u = ex + Math.cos(t) * Y.w; return [u, lidY(u, Math.sin(t) >= 0 ? Y.up : -Y.down)]; });
    b.paint(tone.brow); patch(b, face, lod ? [H.brow[0], H.brow[2], H.brow[3], H.brow[5], H.brow[7]] : H.brow, { off: .0034, th: .007, bevel: lod ? 0 : .001, flat: true });
    if (lod) { b.paint(PAL.ink, { gloss: .32 }); patch(b, face, eye, { off: .004, th: .006, bevel: 0, puff: .0034, flat: true }); }
    else {
      const disc = (r, k, y = 0, x = 0) => Array.from({ length: k }, (_, i) => { const t = (i + .5) / k * TAU, u = ex + x + Math.cos(t) * r; return [u, clamp(ey + y + Math.sin(t) * r, lidY(u, -Y.down) + .0002, lidY(u, Y.up))]; });
      b.paint(mix(PAL.bone, tone.skin, .28), { k: .95 }); patch(b, ball, eye, { off: 0, th: .006, bevel: 0, inner: [.62], flat: true });
      b.paint(tone.iris, { gloss: .10 }); patch(b, ball, disc(Y.iris, 12, .0006), { off: .0008, th: .0022, bevel: 0, inner: [.6], flat: true, c: [ex, ey + .0006] });
      b.paint(PAL.ink, { gloss: .15 }); patch(b, ball, disc(Y.iris * .50, 8, .0006), { off: .0014, th: .0010, bevel: 0, flat: true, c: [ex, ey + .0006] });
      b.paint(PAL.white, { glow: .25 }); patch(b, ball, disc(.00125, 6, .0026, s * .0020), { off: .0021, th: .0008, bevel: 0, flat: true });
      // Upper lashes thicken outward; above them the fold of the lid, drawn finer.
      b.paint(PAL.ink).tube(line(ball, 9, [-1.02, Y.wing], (u) => lidY(u, Y.up) + Math.max(0, (u - ex) / Y.w - 1) * .010, .0010), taper([.0005, .0008, .0011, .0013, .0015, .0016, .0016, .0013, .0004].map((r) => r * Y.lash)), 5);
      b.paint(tone.lid).tube(line(face, 7, [-.82, .98], (u) => lidY(u, Y.up) + .0036, .0006), taper([.0004, .0008, .0010, .0011, .0011, .0009, .0004]), 4);
      if (Y.bag) b.paint(mix(tone.skin, PAL.umber, .30)).tube(line(face, 6, [-.70, .70], (u) => lidY(u, -Y.down) - .0042, .0002), taper([.0004, .0008, .0010, .0010, .0008, .0004]), 4);
    }
    if (H.ears) b.at({ x: .0690, y: .1070, z: -.0170, ry: HALF - .36, rx: -.08 }, () => { // here +x runs to the back of the head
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
  // Mouth: two modelled lips and the drawn line between them.
  const W = F.lipW, bow = (pts) => pts.map(([u, v]) => [u * W, v + tone.smile * u * u]);
  b.paint(tone.lip);
  patch(b, face, bow([[1, .0453], [.55, .0494], [.20, .0521], [0, .0509], [-.20, .0521], [-.55, .0494], [-1, .0453], [-.38, .0452], [0, .0448], [.38, .0452]]), { off: .0012, th: .004, bevel: .0008, inner: [.5], puff: .0009 * F.lip, flat: true, c: [0, .0482] });
  b.paint(mix(tone.lip, tone.skin, .16));
  patch(b, face, bow([[.90, .0447], [.52, .0400], [.20, .0375], [-.20, .0375], [-.52, .0400], [-.90, .0447], [-.38, .0444], [0, .0441], [.38, .0444]]), { off: .0014, th: .004, bevel: .0008, inner: [.5], puff: .0014 * F.lip, flat: true, c: [0, .0413] });
  b.paint(mix(PAL.oxblood, PAL.ink, .45)).tube(bow([[-1.04, .0450], [-.75, .0450], [-.38, .0448], [0, .0445], [.38, .0448], [.75, .0450], [1.04, .0450]]).map(([u, v]) => { const p = face(u, v); return [p[0], p[1], p[2] + .0016]; }), taper([.0004, .0008, .0010, .0011, .0010, .0008, .0004]), 5);
}

/** Neck through rows [y, radius, z], bottom to top, with the two cords that run from the collarbones up behind the ears. */
function neck(b, rows, n, cord) {
  b.loft(rows.map(([y, r, z], i) => {
    const f0 = lerp(.30, 1.60, i / (rows.length - 1));
    return Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a), s = Math.sin(a), k = r + cord * bell(Math.abs(Math.atan2(c, s)) - f0, .34); return [c * k, y, z + s * k * .95]; });
  }));
}

/** Close-lying hair: starts inside the scalp at the hairline, turns over an edge and rises to the crown. */
function hairShell(b, form, line, T, n, us) {
  const L = curve(line), row = (u, t) => Array.from({ length: n }, (_, j) => {
    const a = j / n * TAU, d = Math.abs(Math.atan2(Math.sin(a - HALF), Math.cos(a - HALF))), p = form(a, lerp(L(d)[0], .2355, u));
    return add(p, unit([p[0], p[1] - .125, p[2] + .01]), t == null ? T(u, d) : t);
  });
  b.loft([row(0, -.005), ...us.map((u) => row(u))], { capStart: false });
}

/** The man's parted cut; also worn by women with short hair. alt = the second tone the locks lean toward. */
function manHair(b, H, lod, col = PAL.hairA, alt = PAL.umber) {
  b.paint(col);
  hairShell(b, H.form, [[0, .192], [.45, .197], [.75, .193], [.95, .170], [1.08, .148], [1.20, .113], [1.40, .113], [1.50, .134], [1.75, .136], [1.95, .104], [2.30, .030], [2.70, .002], [PI, 0]],
    (u, d) => .0034 + .0080 * ss(.05, .7, u) + .0025 * ss(.6, .2, d) * ss(.3, 0, u), lod ? 12 : 32, lod ? [0, .4, .8, 1] : [0, .14, .32, .52, .72, .9, 1]);
  // Parted on his left; everything on top is combed from the parting across and back.
  const top = ([x, z, l = 0]) => [x, .140 + .109 * Math.sqrt(Math.max(.02, 1 - (x / .084) ** 2 - ((z + .006) / .104) ** 2)) + l, z];
  const L = [
    [[[.032, -.046], [.002, -.040], [-.028, -.054], [-.040, -.078]], .040],
    [[[.034, -.020], [.003, -.008], [-.034, -.018], [-.060, -.046], [-.060, -.068]], .040],
    [[[.036, .008], [.005, .024, .002], [-.032, .018, .002], [-.062, -.010], [-.074, -.040]], .040],
    [[[.036, .035], [.008, .052, .008], [-.028, .048, .007], [-.058, .024, .002], [-.074, -.008]], .042],
    [[[.036, .060], [.015, .078, .014], [-.015, .079, .015], [-.045, .061, .007], [-.067, .028]], .040],
    [[[.045, .062], [.064, .034], [.073, -.002], [.070, -.040], [.052, -.074]], .032],
  ];
  const tones = [mix(col, alt, .38), mix(col, alt, .66), mix(col, alt, .18)];
  L.forEach(([p, w], i) => { if (!lod || i >= 3) { b.paint(tones[lod ? 0 : i % 3], { gloss: .05 }); lock(b, p.map(top), lod ? w * 1.25 : w, .0090, lod ? 3 : 6); } });
  if (lod) return;
  // Crown to nape, combed straight down and tapering into the neck.
  b.paint(tones[0], { gloss: .05 }); lock(b, [[0, .244, -.050], [.002, .206, -.1000], [.002, .150, -.1115], [0, .098, -.1050]], .044, .0065, 6);
  b.paint(tones[2], { gloss: .05 }); for (const s of [1, -1]) lock(b, [[.030 * s, .238, -.046], [.040 * s, .200, -.0905], [.041 * s, .146, -.1010], [.036 * s, .096, -.0960]], .042, .0065, 6);
}

/** The bob. hatted = only what shows below a hat. */
function womanHair(b, H, lod, col = PAL.hairB, hatted = false) {
  b.paint(col);
  hairShell(b, H.form, [[0, .178], [.5, .176], [.8, .160], [1, .140], [1.3, .130], [PI, .100]], (u) => .0125 + .002 * u, lod ? 12 : 28, lod ? [0, .45, .8, 1] : [0, .16, .36, .56, .76, .92, 1]);
  // The bob: a horseshoe wall of hair with real thickness, open for the face, tucked under at the hem.
  const P = curve([[-.002, .080, -.094, .040], [.012, .087, -.101, .042], [.035, .094, -.110, .046], [.070, .096, -.116, .044], [.110, .093, -.118, .040], [.150, .088, -.114, .050], [.185, .080, -.102, .060]]);
  const m = lod ? 9 : 19, k = lod ? 4 : 7;
  b.loft((lod ? [-.002, .012, .075, .185] : [-.002, .003, .018, .040, .075, .112, .150, .185]).map((y, i) => {
    const [w, zb, zf] = P(y), z0 = -.01, ae = Math.asin((zf - z0) / .085), o = [], a0 = i === 0 ? .007 : i === 1 && !lod ? .0015 : 0, b0 = i === 0 ? .009 : i === 1 && !lod ? .014 : .017;
    const pt = (a, q) => { const s = Math.sin(a); return [Math.cos(a) * (w - q), y - .022 * s * (1 - y / .185), z0 + s * ((s > 0 ? .085 : z0 - zb) - q * (s > 0 ? .3 : 1))]; };
    for (let j = 0; j <= m; j++) o.push(pt(ae - (PI + 2 * ae) * j / m, a0));
    for (let j = 0; j <= k; j++) o.push(pt(-PI - ae + (PI + 2 * ae) * j / k, b0));
    return o;
  }), { capStart: false, capEnd: false });
  // Parted a little to her left; the fringe sweeps across the brow to her right.
  const L = [
    [[[.018, .247, -.020], [.004, .238, -.064], [-.004, .190, -.110], [-.004, .120, -.120], [-.004, .050, -.115]], .062],
    [[[.030, .244, .005], [.060, .212, -.008], [.087, .150, -.014], [.096, .090, -.016], [.093, .032, -.014]], .056],
    [[[.020, .246, .010], [-.025, .240, 0], [-.062, .207, -.010], [-.087, .150, -.018], [-.096, .090, -.020], [-.093, .032, -.018]], .058],
    [[[.030, .239, .046], [.045, .213, .068], [.064, .172, .062], [.074, .130, .046], [.081, .085, .034]], .040],
    [[[.022, .241, .035], [-.012, .224, .071], [-.046, .186, .078], [-.073, .145, .050], [-.088, .092, .020]], .044],
    [[[.023, .234, .052], [.003, .206, .090], [-.030, .171, .094], [-.060, .136, .066], [-.079, .095, .040]], .040],
    // Near model only from here: the locks that swing forward at the jaw, the back, and the soft fringe.
    [[[.046, .214, .030], [.080, .162, .024], [.0955, .100, .016], [.0915, .042, .024], [.072, -.004, .036]], .038],
    [[[-.050, .214, .030], [-.084, .160, .022], [-.0960, .100, .014], [-.0915, .040, .022], [-.072, -.005, .035]], .038],
    [[[.016, .240, -.055], [.042, .198, -.098], [.052, .122, -.1045], [.046, .054, -.1040]], .046],
    [[[-.012, .240, -.055], [-.040, .198, -.099], [-.052, .122, -.1045], [-.046, .054, -.1040]], .046],
    [[[.024, .238, .050], [.031, .214, .080], [.035, .186, .0925], [.031, .163, .0950]], .026],
    [[[.021, .238, .052], [.007, .213, .087], [-.007, .184, .0975], [-.021, .159, .0970]], .028],
  ];
  const tones = col === PAL.hairB ? [mix(PAL.hairB, PAL.rust, .30), mix(PAL.hairB, PAL.ochre, .22), mix(PAL.hairB, PAL.umber, .28)] : [mix(col, PAL.umber, .14), mix(col, PAL.ochre, .10), mix(col, PAL.umber, .28)];
  L.forEach(([p, w], i) => { if (hatted ? !lod && (i === 6 || i === 7) : !lod || (i >= 3 && i < 6)) { b.paint(tones[lod ? 0 : i % 3], { gloss: .06 }); lock(b, p, lod ? w * 1.2 : w, .0085, lod ? 3 : 6); } });
}

// ───────────────────────── other hair, hats, glasses, beards ─────────────────────────
const aside = (a) => Math.abs(Math.atan2(Math.sin(a - HALF), Math.cos(a - HALF))); // how far an angle is from straight ahead
/** Something worn on the skull: rings [share of the way from the edge line to the crown, thickness or (aside, angle) => thickness]. */
function worn(b, form, edge, prof, n, { top = .2355, ...opts } = {}) {
  b.loft(prof.map(([u, t]) => Array.from({ length: n }, (_, j) => {
    const a = j / n * TAU, d = aside(a), lo = edge(d)[0], p = form(a, lerp(lo, typeof top === 'function' ? top(lo) : top, u));
    return add(p, unit([p[0], p[1] - .125, p[2] + .01]), typeof t === 'function' ? t(d, a) : t);
  })), { capStart: false, ...opts });
}
const NAPE = [[0, .192], [.45, .197], [.75, .193], [.95, .170], [1.08, .148], [1.20, .113], [1.40, .113], [1.50, .134], [1.75, .136], [1.95, .104], [2.30, .030], [2.70, .002], [PI, 0]];
const SWEPT = [[0, .186], [.5, .186], [.8, .171], [1, .143], [1.2, .124], [1.4, .120], [1.6, .116], [1.95, .092], [2.4, .040], [PI, .020]];
const LOOSE = [[0, .180], [.5, .176], [.8, .158], [1, .104], [1.25, .040], [1.6, .012], [PI, .002]];
/** style: part, bob, crop (close to the scalp, also under hats), curls, cloud (big curls), bun, pony, bald. */
function hairdo(b, H, lod, style, col, alt, hatted) {
  const n = lod ? 12 : 32;
  if (style === 'bald') return;
  if (style === 'bob') { womanHair(b, H, lod, col, hatted); return; }
  if (style === 'part' && !hatted) { manHair(b, H, lod, col, alt); return; }
  b.paint(col);
  if (style === 'curls' && !hatted) { hairShell(b, H.form, NAPE, (u, d) => .006 + .017 * ss(0, .45, u) + (lod ? 0 : .0032 * Math.cos(6 * d + 9 * u) * Math.cos(13 * u)), n, lod ? [0, .3, .7, 1] : [0, .09, .2, .32, .44, .56, .68, .8, .91, 1]); return; }
  if (style === 'cloud') { hairShell(b, H.form, LOOSE, (u, d) => .015 + .034 * ss(0, .32, u) - .010 * ss(.7, .2, d) + (lod ? 0 : .0048 * Math.cos(6 * d + 11 * u) * Math.cos(15 * u)), n, lod ? [0, .2, .55, .85, 1] : [0, .07, .15, .24, .34, .45, .56, .67, .78, .9, 1]); return; }
  if (style === 'bun' || style === 'pony') {
    hairShell(b, H.form, SWEPT, (u) => .0045 + .0040 * ss(0, .5, u), n, lod ? [0, .4, .8, 1] : [0, .14, .32, .52, .72, .9, 1]);
    if (style === 'bun') { b.paint(mix(col, alt, .25), { gloss: .05 }).at({ y: hatted ? .118 : .196, z: hatted ? -.124 : -.121, rx: .35 }, () => { b.ball({ r: .036, sz: .82, seg: lod ? 7 : 16, rows: lod ? 4 : 9 }); if (!lod) b.tube([[-.030, .004, -.020], [-.012, .022, -.029], [.014, .018, -.030], [.028, -.004, -.022]], taper([.004, .009, .009, .004]), 6); }); return; }
    const y = hatted ? .118 : .178; b.paint(mix(col, alt, .22), { gloss: .06 });
    lock(b, [[0, y, -.100], [.002, y + .006, -.140], [.006, y - .055, -.163], [.006, .055, -.156], [.001, -.010, -.140]], .056, .024, lod ? 4 : 9);
    if (!lod) { b.paint(PAL.ink); b.at({ y: y + .003, z: -.118, rx: HALF - .1 }, () => b.lathe([[.012, -.006], [.0175, -.004], [.0175, .004], [.012, .006]], 10)); } return;
  }
  hairShell(b, H.form, NAPE, (u) => .0026 + .0030 * ss(.05, .6, u), n, lod ? [0, .4, .8, 1] : [0, .14, .32, .52, .72, .9, 1]);
}

/** Peak of a cap: grows out of the edge line, bows with the forehead, thin and flat. */
function peak(b, form, edge, length, drop, lod) {
  const m = lod ? 4 : 11, R = [];
  for (let i = 0; i <= m; i++) {
    const s = lerp(-1, 1, i / m), a = HALF - s * 1.02, p0 = form(a, edge(Math.abs(s) * 1.02)[0] + .002), p = add(p0, unit([p0[0], 0, p0[2] + .01]), .005), e = length * Math.sqrt(Math.max(0, 1 - s * s * .97)), y = p[1] - drop - e * .14;
    R.push([[p[0], p[1] + .0025, p[2]], [p[0] * 1.03, y + .0015, p[2] + e], [p[0] * 1.03, y - .002, p[2] + e], [p[0], p[1] - .002, p[2]]]);
  }
  b.loft(R, { flat: true });
}
const BAND = curve([[0, .170], [.7, .162], [1.4, .143], [2.2, .108], [PI, .094]]), CROWN = curve([[0, .177], [.8, .167], [1.4, .148], [2.2, .121], [PI, .112]]);
/** type: beanie, cap, flat, beret, police. lift = room for the hair beneath. */
function hat(b, H, lod, type, col, trim, lift = 0) {
  const n = lod ? 12 : 30, f = H.form, g = lift;
  if (type === 'beanie') {
    b.paint(col); worn(b, f, BAND, lod ? [[.05, .010 + g], [.45, .017 + g], [.85, .017 + g], [1, .018 + g]] : [[.05, .010 + g], [.22, .0145 + g], [.42, .017 + g], [.62, .0175 + g], [.82, .0175 + g], [.94, .018 + g], [1, .019 + g]], n);
    b.paint(trim); worn(b, f, BAND, lod ? [[0, .003], [0, .018 + g], [1, .019 + g], [1, .008]] : [[0, .003], [0, .014 + g], [.10, .0175 + g], [.5, .0205 + g], [.90, .0190 + g], [1, .0155 + g], [1, .006]], n, { top: (lo) => lo + .046, capEnd: false }); return;
  }
  if (type === 'beret') {
    const lean = (a) => ss(-.6, 1, -Math.cos(a)); b.paint(col);
    worn(b, f, curve([[0, .176], [1.4, .160], [PI, .140]]), [[0, .002], [0, .010 + g], [.10, .013 + g], [.30, (d, a) => .024 + g + .024 * lean(a)], [.55, (d, a) => .028 + g + .020 * lean(a)], [.80, .021 + g], [1, .014 + g]].slice(lod ? 1 : 0), n);
    if (!lod) b.tube([[0, .246 + g, -.014], [.001, .262 + g, -.016]], .0026, 6); return;
  }
  b.paint(col);
  if (type === 'flat') {
    const c = (d) => ss(2.0, .1, d); worn(b, f, CROWN, [[0, .002], [0, .008 + g], [.18, (d) => .013 + g + .016 * c(d)], [.42, (d) => .013 + g + .022 * c(d)], [.70, (d) => .010 + g + .013 * c(d)], [1, .008 + g]].slice(lod ? 1 : 0), n);
    b.paint(trim); peak(b, f, CROWN, .044, .004, lod); return;
  }
  if (type === 'police') {
    worn(b, f, CROWN, [[0, .002], [0, .009 + g], [.30, .011 + g], [.42, .026 + g], [.56, (d) => .037 + g + .004 * Math.cos(8 * d)], [.72, .030 + g], [.90, .018 + g], [1, .015 + g]].slice(lod ? 1 : 0), n);
    b.paint(PAL.ink, { gloss: .35 }); worn(b, f, CROWN, [[0, .009 + g], [.04, .0125 + g], [.24, .0130 + g], [.28, .010 + g]], n, { capEnd: false }); peak(b, f, CROWN, .046, .010, lod);
    b.paint(PAL.ochre, { gloss: .45, k: 1.1 }); const [, y, z] = f(HALF, .205); b.at({ y: y + .002, z: z + .030 + g }, () => b.extrude([[-.012, .010], [0, .017], [.012, .010], [.010, -.006], [0, -.014], [-.010, -.006]], .008)); return;
  }
  worn(b, f, CROWN, [[0, .002], [0, .008 + g], [.25, .0135 + g], [.55, .0185 + g], [.80, .0190 + g], [.94, .0175 + g], [1, .0170 + g]].slice(lod ? 1 : 0), n);
  if (!lod) b.cyl({ r: .006, h: .005, y: .251 + g, z: -.013, seg: 8, ch: .001 });
  b.paint(trim); peak(b, f, CROWN, .070, .004, lod);
}

/** Frames that sit on the bridge and hook over the ears; dark = sunglasses. */
function glasses(b, H, lod, dark, col) {
  const z0 = H.form(HALF, .128)[2] + .0065, zAt = (x) => z0 - 2.4 * x * x, n = lod ? 7 : 16;
  for (const s of [1, -1]) {
    const rim = Array.from({ length: n }, (_, i) => { const t = i / n * TAU, x = .0325 + spow(Math.cos(t), .75) * .0215; return [s * x, .1160 + spow(Math.sin(t), .75) * .0165, zAt(x)]; });
    if (dark) { b.paint(PAL.ink, { gloss: .55 }).face(rim, [0, 0, 1]); }
    b.paint(col, { gloss: .25 });
    if (!dark || !lod) b.tube([...rim, rim[0]], lod ? .0020 : .0015, lod ? 3 : 5, { capStart: false, capEnd: false });
    b.tube([[s * .0540, .1210, zAt(.0540)], [s * .0700, .1210, .045], [s * .0780, .1200, 0], [s * .0780, .1130, -.024]], lod ? .0020 : .0016, lod ? 3 : 5);
  }
  b.tube([[-.0125, .1195, zAt(.0125)], [0, .1220, z0], [.0125, .1195, zAt(.0125)]], .0016, lod ? 3 : 5);
}
/** Beard from ear to ear round the chin, t thick, leaving the mouth free. */
function beard(b, H, lod, t, col) {
  const up = curve([[0, .0335], [.38, .0345], [.52, .056], [.76, .068], [1.1, .092], [1.40, .112]]), n = lod ? 7 : 21, R = [];
  for (let i = 0; i < n; i++) {
    const q = lerp(-1.40, 1.40, i / (n - 1)), d = Math.abs(q), v = up(d)[0], k = t * (.5 + .5 * ss(1.40, .7, d)), at = (y, o) => { const p = H.form(HALF + q, y); return add(p, unit([p[0], p[1] - .125, p[2] + .01]), o); };
    R.push([at(v, -.003), at(v - .003, k * .6), at(lerp(v, .004, .45), k), at(.013, k * 1.25), at(.001, k * 1.1), at(.001, -.005)]);
  }
  b.paint(col).loft(R);
}
function moustache(b, H, lod, col) {
  const face = frontOf(H.form); b.paint(col);
  for (const s of [1, -1]) b.at({ sx: s }, () => patch(b, face, [[.0008, .0556], [.010, .0572], [.022, .0535], [.0300, .0445], [.0285, .0398], [.0225, .0448], [.012, .0520], [.0008, .0526]], { off: .0042, th: .008, bevel: .001, flat: true, c: [.018, .0510] }));
}
function headphones(b, lod, col, pad) {
  const arc = [[.086, .118, -.012], [.090, .170, -.014], [.070, .228, -.015], [.036, .258, -.016], [0, .267, -.016], [-.036, .258, -.016], [-.070, .228, -.015], [-.090, .170, -.014], [-.086, .118, -.012]];
  b.paint(col, { gloss: .2 }).tube(lod ? thin(arc) : arc, lod ? .006 : .0052, lod ? 4 : 7);
  for (const s of [1, -1]) b.at({ x: s * .071, y: .107, z: -.014, rz: -s * HALF }, () => { b.paint(pad).lathe([[.026, 0], [.036, .004], [.036, .013], [.028, .016]], lod ? 8 : 16); b.paint(col, { gloss: .3 }).lathe([[.027, .014], [.031, .018], [.030, .026], [.020, .031]], lod ? 8 : 16); });
}
function headgear(b, H, lod, L) {
  if (L.beard) beard(b, H, lod, L.beard, L.beardCol ?? mix(L.hair, PAL.umber, .12)); if (L.moustache) moustache(b, H, lod, L.beardCol ?? L.hair);
  if (L.glasses) glasses(b, H, lod, L.glasses === 'dark', L.frames ?? PAL.ink);
  if (L.hat) hat(b, H, lod, L.hat, L.hatCol, L.hatTrim ?? L.hatCol, L.hairStyle === 'bob' ? .009 : 0);
  if (L.phones) headphones(b, lod, L.phones, PAL.soot);
}
/** The person's own head with another skin, hair colour or build of face. */
function headFor(D, look) {
  const H = D.head, f = look.face || {}; if (look.skin == null && look.hair == null && !look.face && look.ears == null) return H;
  const skin = look.skin ?? H.tone.skin, F = { ...H.F, ...f.F }, brow = look.hair == null ? H.tone.brow : mix(look.hair, PAL.umber, H.browMix);
  return { ...H, F, ears: look.ears ?? H.ears, eye: { ...H.eye, ...f.eye }, form: f.F || f.jaw ? headForm(H.K.map((r) => [r[0], r[1], r[2] * (1 + (f.jaw || 0) * ss(.11, .01, r[0])), ...r.slice(3)]), F) : H.form,
    tone: { ...H.tone, skin, lip: mix(skin, PAL.oxblood, H.lipMix), lid: mix(skin, PAL.umber, .55), brow, beard: f.stubble ?? H.tone.beard, iris: f.iris ?? H.tone.iris } };
}

// ───────────────────────── body parts shared by both ─────────────────────────
/**
 * Coat silhouette from rows [y, halfWidth, front z, back z, squareness]. Below the hinge it falls in long pipes (fold = depth, lean = how they
 * slant round the body) and the hem swings lower at the back on one side; pleat gathers the cloth above and below a belt.
 */
function coatForm(K, { hem, hinge, fold, lean, swing, pleat = 0, belt = 0 }, puff = null) {
  const k = curve(K), z0 = -.004;
  return (a, y) => {
    const [w, zf, zb, pw] = k(y), c = Math.cos(a), s = Math.sin(a), e = 2 / pw, q = a - HALF, down = ss(hinge, hem, y);
    const calm = 1 - .82 * bell(q, .62); // the fronts lie flat, so everything buttoned over them does too
    let drape = fold * calm * down * (.40 + .72 * Math.cos(5 * q + lean * (hinge - y)) + .28 * Math.cos(3 * q - 1));
    if (pleat) drape += pleat * calm * Math.cos(9 * q) * (bell(y - belt - .056, .030) + bell(y - belt + .062, .045));
    if (puff) drape += puff(y);
    return [spow(c, e) * (w + drape), y - swing * down * Math.cos(q - 2.6), z0 + spow(s, e) * (s > 0 ? zf - z0 + drape : z0 - zb + drape)];
  };
}
/**
 * The same body in another cut: hem height, bulk (thickness all round), belly, box (fills the waist), cinch (gathered hem), quilt (depth of the
 * stitched tubes). Everything keeps to the body the coat bones were made for, so a shorter or fuller coat moves just as well.
 */
function tailored(D, L, lod) {
  if (L.hem == null && !L.bulk && !L.belly && !L.box && !L.quilt) return D;
  const hem = L.hem ?? D.hem, bulk = L.bulk || 0, belly = L.belly || 0, box = L.box || 0, cinch = L.cinch || 0, pitch = .086, base = curve(D.K), high = D.neckY - .085, H = D.hang;
  const soft = (y) => ss(D.neckY + .008, high, y), size = (H.hinge - hem) / (H.hinge - D.hem), puff = L.quilt && !lod ? (y) => L.quilt * Math.abs(Math.sin(PI * (y - hem) / pitch)) ** .7 * soft(y) : null;
  const K = [hem, hem + .035, ...D.K.map((r) => r[0]).filter((y) => y > hem + .06)].map((y) => {
    const [w, zf, zb, pw] = base(y), q = bulk * soft(y) - cinch * bell(y - hem, .025) + box * bell(y - D.spineY - .03, .11), g = belly * bell(y - D.spineY, .16);
    return [y, w + q + g * .35, zf + q + g, zb - q - g * .1, pw];
  });
  let near = [hem + .003, ...(cinch ? [hem + .028] : []), ...D.coatRows[0].filter((y) => y > hem + (cinch ? .040 : .03))];
  if (puff) { near = [hem + .003]; for (let y = hem; y < high; y += pitch) { if (y > hem) near.push(y); near.push(y + pitch * .28, y + pitch * .72); } const last = near[near.length - 1]; near.push(...D.coatRows[0].filter((y) => y > last + .015)); }
  return { ...D, hem, coat: coatForm(K, { ...H, hem, fold: H.fold * size, swing: H.swing * size, pleat: L.cut === 'zip' ? 0 : H.pleat }, puff), coatRows: [near, [hem + .002, ...D.coatRows[1].filter((y) => y > hem + .05)]] };
}

/** Coat body in one piece: up the lining, round the hem edge, then outside to the neck. A dark disc high inside stops you seeing through it from below. */
function coatBody(b, D, lod, cloth, lining) {
  const n = lod ? 16 : 36, row = (y, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = D.coat(a, y); return [p[0] - Math.cos(a) * q, p[1], p[2] - Math.sin(a) * q]; });
  const h = D.hem, in_ = lod ? [[h + .16, .016], [h, .008]] : [[h + .30, .018], [h + .15, .017], [h + .03, .010], [h, .007], [h + .0005, .0015]];
  b.paint(cloth).loft([...in_.map(([y, q]) => row(y, q)), ...D.coatRows[lod].map((y) => row(y, 0))], { capStart: false, colorAt: (i) => (i < in_.length - (lod ? 1 : 2) ? lining : null) });
  const V = row(...in_[0]), T = V.map((_, j) => [n, j, (j + 1) % n]); V.push([0, V[0][1], -.004]);
  b.paint(mix(lining, PAL.ink, .6)); emit(b, V, T);
}
/** Vent down the centre back: the overlapping edge of cloth, and beside it a wedge of lining that opens toward the hem. */
function vent(b, D, back, top, cloth, lining) {
  const y1 = D.hem + .003, ys = [top, top - .012, ...[.25, .5, .75, 1].map((t) => lerp(top - .012, y1, t))], open = (y) => .0008 + .030 * ss(top, D.hem, y);
  b.paint(lining); strip(b, back, ys, (y) => { const g = open(y); return [[-.019 - g, -.005], [-.019 - g * .92, .0040], [-.017, .0044], [-.016, -.005]]; });
  b.paint(cloth); strip(b, back, ys, (y) => { const k = .04 + .96 * ss(top + .005, top - .055, y); return [[-.020 * k, -.005], [-.020 * k, .0068], [-.0175 * k, .0088], [.024 * k, .0060], [.044 * k, -.005]]; });
}
/** Turned-down collar running from one side of the throat round the nape to the other. sec = [[outward, up], ...]. */
function collarWrap(b, { a0, rx, rz, cz, y, rise, sec }, m) {
  const R = []; for (let k = 0; k <= m; k++) { const a = a0 - (PI + 2 * a0) * k / m, c = Math.cos(a), s = Math.sin(a); R.push(sec.map(([r, h]) => [c * (rx + r), y + h - s * rise, cz + s * (rz + r)])); }
  b.loft(R);
}
/** Rings round the neck: rows [y, radius]; tip lowers the front. */
const neckRings = (b, rows, cz, tip, n, opts) => b.loft(rows.map(([y, r]) => ring({ y, z: cz, rx: r, rz: r * .97, n, dy: (px, pz) => -pz * tip })), opts);

function armAt(D, t) {
  const d1 = unit(sub(D.elbow, D.shoulder)), d2 = unit(sub(D.wrist, D.elbow)), l = len(sub(D.elbow, D.shoulder)), k = ss(l - .05, l + .05, t);
  return { p: t < l ? add(D.shoulder, d1, t) : add(D.elbow, d2, t - l), d: unit([lerp(d1[0], d2[0], k), lerp(d1[1], d2[1], k), lerp(d1[2], d2[2], k)]) };
}
const sleeve = (b, D, rows, n, opts) => sweep(b, rows.map(([t, rx, rz, f = 0]) => ({ ...armAt(D, t), rx, rz, f })), n, opts);

// Middle, ring and little finger as one tapering form with two drawn grooves: [front-back, thickness] round the section.
const MITT = [[1, 0], [.72, .85], [.34, .60], [0, 1], [-.34, .60], [-.74, .80], [-1, 0], [-.72, -.75], [-.34, -.60], [0, -.85], [.34, -.60], [.72, -.80]];

/** Relaxed left hand hanging from the wrist, palm to the thigh, thumb forward. */
function hand(b, D, lod, skin) {
  b.paint(skin).at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], rx: -.10, rz: .05, s: D.handScale }, () => {
    const R = ([y, rx, rz, z = 0, x = 0]) => ring({ x, y, z, rx, rz, n: lod ? 6 : 10, pow: 2.5 });
    if (lod) {
      b.loft([[.03, .019, .025], [-.05, .016, .040, .003], [-.090, .014, .040, 0, -.002], [-.135, .010, .034, 0, -.012], [-.162, .006, .020, 0, -.024]].map(R), { capStart: false });
      b.tube([[-.004, -.018, .026], [-.009, -.052, .049], [-.015, -.092, .054]], (t) => .012 - .004 * t, 4, { capStart: false }); return;
    }
    b.loft([[.035, .019, .025], [0, .019, .026], [-.028, .0175, .036, .003], [-.058, .0165, .041, .003], [-.084, .0135, .041], [-.096, .0095, .037, 0, -.001]].map(R), { capStart: false });
    const groove = mix(skin, PAL.umber, .42);
    b.loft([[-.078, -.0100, .0270, .0115, 0, 0], [-.105, -.0105, .0268, .0108, -.003, .12], [-.128, -.0100, .0252, .0100, -.010, .26], [-.150, -.0085, .0222, .0088, -.020, .45], [-.164, -.0065, .0160, .0064, -.029, .55], [-.169, -.0055, .0080, .0030, -.033, .40]]
      .map(([y, zc, hz, hx, x, slant]) => MITT.map(([q, k]) => [x + k * hx, y - q * hz * slant, zc + q * hz])), { capStart: false, colorAt: (i, j) => (i > 0 && i < 5 && j % 6 !== 0 && j % 2 === 0 ? groove : null) });
    b.tube([[0, -.078, .0275], [-.001, -.108, .0315], [-.006, -.134, .0325], [-.013, -.154, .0315], [-.017, -.163, .0305]], taper([.0102, .0098, .0090, .0078, .0036]), 7, { capStart: false }); // index, a little apart
    b.tube([[-.003, -.008, .018], [-.007, -.034, .040], [-.011, -.056, .052], [-.015, -.076, .056], [-.019, -.094, .055], [-.021, -.101, .054]], taper([.0125, .0160, .0120, .0108, .0090, .0040]), 7, { capStart: false }); // thumb, full at its base
  });
}
/** Telephone, modelled inside the right sleeve; only the texting walk brings it into the hand. Screen to +x, the way the right palm faces. */
function handset(b, D, W, lod) {
  const [x, y, z] = D.bones.find((k) => k.name === 'phone').pos, h = lod ? .110 : .140, d = lod ? .050 : .064;
  b.skin = W.phone; b.at({ x, y, z }, () => {
    b.paint(PAL.soot, { gloss: .4 }); b.box({ w: .009, h, d, y: -h / 2, ch: lod ? 0 : .003 });
    b.paint(PAL.glassBlue, { glow: .75, gloss: .3 }); b.quad([.0056, .006 - h / 2, .004 - d / 2], [.0056, .006 - h / 2, d / 2 - .004], [.0056, h / 2 - .006, d / 2 - .004], [.0056, h / 2 - .006, .004 - d / 2], [1, 0, 0]);
  });
}
/** Trouser leg from rows [y, rx, rz, z, slant, front fold, back fold]; pressed crease front and back. */
function trouser(b, D, rows, n, press, opts) {
  b.loft(rows.map(([y, rx, rz, z = 0, slant = 0, ff = 0, fb = 0]) => ring({ x: D.hipX, y, z, rx, rz, n }).map((p, j) => {
    const fold = 4 * j % (2 * n) === n ? press : 0, dz = p[2] - z, s = Math.sign(dz); return [p[0], y + dz * slant, p[2] + s * (fold + (s > 0 ? ff : fb) * (dz / rz) ** 2)];
  })), opts);
}
/** Shoe upper rows [z, halfWidth, floor, top, shift] and sole rows [z, halfWidth, bottom, top, shift]. Optional welt colour, and [z, colour] for a toe cap. */
function shoe(b, D, lod, upper, sole, leather, under, { welt = null, cap = null } = {}) {
  const n = lod ? 6 : 10, x0 = D.hipX, U = lod ? thin(upper) : upper, S = lod ? thin(sole) : sole;
  b.paint(leather, { gloss: .16 }).loft(U.map(([z, w, y0, y1, dx = 0]) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, s = Math.sin(a); return [x0 + dx + spow(Math.cos(a), .8) * w, s > 0 ? y0 + (y1 - y0) * s ** .85 : y0 + s * .004, z]; })), { colorAt: (i) => (cap && U[i][0] > cap[0] ? cap[1] : null) });
  if (welt != null && !lod) b.paint(welt).loft(S.map(([z, w, , y1, dx = 0], i) => { const x = x0 + dx, e = z + (i === 0 ? -.0015 : i === S.length - 1 ? .0015 : 0); return [[x + w + .002, y1 - .005, e], [x + w + .002, y1 + .0015, e], [x - w - .002, y1 + .0015, e], [x - w - .002, y1 - .005, e]]; }), { flat: true });
  b.paint(under).loft(S.map(([z, w, y0, y1, dx = 0]) => [[x0 + dx + w, y0, z], [x0 + dx + w, y1, z], [x0 + dx - w, y1, z], [x0 + dx - w, y0, z]]), { flat: true });
}

/** Flat rubber-soled trainers for either person; k scales length and width. */
function trainer(b, D, lod, k, upper, sole) {
  const S = (rows) => rows.map(([z, w, y0, y1, dx = 0]) => [z * k, w * k, y0, y1, dx * k]);
  shoe(b, D, lod,
    S([[-.068, .020, .028, .052], [-.062, .031, .028, .082], [-.045, .036, .028, .098], [-.010, .037, .028, .108], [.025, .037, .028, .100], [.060, .040, .026, .078, -.001], [.100, .0445, .024, .062, -.003], [.140, .0440, .023, .054, -.005], [.170, .036, .023, .048, -.006], [.190, .024, .024, .040, -.007], [.197, .012, .025, .034, -.007]]),
    S([[-.078, .024, .004, .034], [-.070, .036, 0, .034], [-.020, .040, 0, .032], [.040, .042, 0, .030], [.100, .049, 0, .028, -.003], [.140, .049, 0, .027, -.005], [.172, .042, .002, .027, -.006], [.194, .030, .007, .028, -.007], [.204, .014, .012, .029, -.007]]),
    upper, sole, { cap: [.165, mix(upper, sole, .75)] });
}
/** Seat of the trousers, for jackets that end above it. */
function seat(b, D, lod, depth) {
  const x = D.hipX, y = D.hipY, n = lod ? 8 : 18;
  b.loft([[.065, x * 1.70, depth * 1.12], [0, x * 1.78, depth * 1.10], [-.055, x * 1.76, depth * 1.03], [-.092, x * 1.34, depth * .92], [-.122, x * .55, depth * .62]].map(([h, rx, rz]) => ring({ y: y + h, z: -.004, rx, rz, n, pow: 2.6 })));
}

// ───────────────────────── jackets, scarves and things carried ─────────────────────────
// All of it is laid on the coat form and weighted like the coat, so it bends with the body and never hangs loose.
const outward = (form, a, y) => unit(cross(sub(form(a, y + .004), form(a, y - .004)), sub(form(a + .03, y), form(a - .03, y))));
/** A strap over the body. path = [[x, height, in front?], ...]; it may run over a shoulder or round a side. w = half width. */
function strap(b, form, path, w, th, lod) {
  const A = [], P = [], N = [], k = lod ? 2 : 5;
  for (const [x, y, ahead] of path) { let a = angleOn(form, x, y, ahead); if (A.length) a += TAU * Math.round((A[A.length - 1][0] - a) / TAU); A.push([a, y]); }
  for (let i = 0; i < A.length; i++) for (let j = 0; j < (i < A.length - 1 ? k : 1); j++) { const q = A[Math.min(i + 1, A.length - 1)], a = lerp(A[i][0], q[0], j / k), y = lerp(A[i][1], q[1], j / k); P.push(form(a, y)); N.push(outward(form, a, y)); }
  b.loft(P.map((p, i) => {
    const t = unit(sub(P[Math.min(i + 1, P.length - 1)], P[Math.max(i - 1, 0)])), s = unit(cross(N[i], t));
    return [[-w, -.007], [-w, th * .6], [-w * .75, th], [w * .75, th], [w, th * .6], [w, -.007]].map(([u, h]) => add(add(p, s, u), N[i], h));
  }));
}
/** Ribbed or leather band round the body between two heights. */
function girth(b, D, y0, y1, out, lod) {
  const m = lod ? 16 : 36; b.loft([[y0, -.004], [y0 + .002, out], [lerp(y0, y1, .5), out * 1.15], [y1 - .002, out], [y1, -.004]].map(([y, q]) => Array.from({ length: m }, (_, j) => { const a = j / m * TAU, p = D.coat(a, y); return [p[0] + Math.cos(a) * q, p[1], p[2] + Math.sin(a) * q]; })), { capStart: false, capEnd: false });
}
/** Hood lying on the back: thin at the throat, full behind the neck. */
function hood(b, D, lod) {
  const { rx, rz, cz } = D.collar, m = lod ? 6 : 16, a0 = 1.05, R = [];
  for (let k = 0; k <= m; k++) {
    const a = a0 - (PI + 2 * a0) * k / m, c = Math.cos(a), s = Math.sin(a), h = .38 + .62 * ss(.55, -.55, s);
    R.push([[-.004, -.030], [-.002, .014 + .014 * h], [.012 * h + .004, .024 + .020 * h], [.045 * h + .006, .012 + .012 * h], [.062 * h + .006, -.020], [.042 * h + .004, -.030 - .046 * h]].map(([r, y]) => [c * (rx + r), D.top - .004 + y - s * .012, cz + s * (rz + r)]));
  }
  b.loft(R);
}
/** Knitted scarf wound once, with one end down the front. */
function scarf(b, D, front, col, lod, { tight = false, tail = true } = {}) {
  const T = D.top, q = D.collar.rx / .0745, n = lod ? 8 : 18; b.paint(col);
  const rows = tight ? [[-.030, .058], [0, .0685], [.028, .0715], [.044, .0665], [.047, .056]] : [[-.034, .074], [-.016, .085], [.010, .088], [.032, .080], [.041, .068], [.032, .057]];
  neckRings(b, rows.map(([y, r]) => [T + y, r * q]), D.collar.cz, .25, n, { capStart: false, capEnd: false });
  if (!tight && !lod) { b.paint(mix(col, PAL.ink, .14)); neckRings(b, [[-.012, .083], [.002, .0905], [.012, .0895], [.016, .083]].map(([y, r]) => [T + y, r * q]), D.collar.cz, .10, n, { capStart: false, capEnd: false }); b.paint(col); } // where one turn lies over the other
  if (!tail) return;
  const w = .030 * q, c = (y) => lerp(.040, .052, (T - y) / .3) * q, ys = [T - .034, T - .07, T - .12, T - .18, T - .24, T - .275];
  strip(b, front, lod ? thin(ys) : ys, (y) => { const u = c(y); return [[u - w, -.004], [u - w, .015], [u, .021], [u + w, .015], [u + w, -.004]]; });
}
/** Rucksack with two straps. */
function rucksack(b, D, lod, col, trim) {
  const q = D.shoulder[0] / .187, T = D.top, y0 = D.spineY + .025, y1 = T - .075, back = (y) => D.coat(HALF * 3, y)[2], k = lod ? 10 : 22;
  const body = [[0, .100, .060], [.025, .126, .100], [.13, .138, .128], [.45, .138, .134], [.75, .130, .118], [.92, .110, .088], [.985, .080, .050], [1, .058, .030]];
  b.paint(col).loft((lod ? body.filter((_, i) => i !== 1 && i !== 6) : body).map(([t, w, d]) => { const y = lerp(y0, y1, t), z0 = back(y) + .014, z1 = back(y) - d; return ring({ y, z: (z0 + z1) / 2, rx: w * q, rz: (z0 - z1) / 2, n: k, pow: 3.4 }); }));
  b.paint(mix(col, PAL.ink, .22)).loft([[.06, .070, .010], [.09, .096, .150], [.28, .098, .160], [.46, .094, .152], [.49, .070, .010]].map(([t, w, d]) => { const y = lerp(y0, y1, t), z0 = back(y) - .06, z1 = Math.min(z0 - .01, back(y) - d); return ring({ y, z: (z0 + z1) / 2, rx: w * q, rz: (z0 - z1) / 2, n: k, pow: 3.4 }); }));
  b.paint(trim); const h = (y) => T - (1.52 - y) * (q < .9 ? .92 : 1);
  if (!lod) b.tube([[-.030 * q, y1 - .006, back(y1) - .010], [-.024 * q, y1 + .030, back(y1) - .016], [.024 * q, y1 + .030, back(y1) - .016], [.030 * q, y1 - .006, back(y1) - .010]], .0052, 6);
  for (const s of [1, -1]) strap(b, D.coat, [[.090, 1.420, false], [.110, 1.480, false], [.118, 1.500, true], [.120, 1.470, true], [.122, 1.390, true], [.138, 1.290, true], [.160, 1.190, true], [.150, 1.130, false]].map(([x, y, f]) => [s * x * q, h(y), f]), .021 * q, .012, lod);
}
/** Flat bag worn across the body, resting on the back of the left hip. */
function satchel(b, D, lod, col, trim) {
  const back = backOf(D.coat), q = D.shoulder[0] / .187, y = D.hipY, T = D.top, h = (v) => T - (1.52 - v) * (q < .9 ? .93 : 1), fine = lod ? 9 : .05;
  const box = (x0, x1, v0, v1) => densify([[-x1 * q, v0], [-x0 * q, v0], [-x0 * q, v1], [-x1 * q, v1]], fine); // the back is measured from the other side
  b.paint(col); patch(b, back, box(-.060, .135, y + .015, y + .195), { off: .066, th: .072, bevel: .012, inner: lod ? [] : [.6], puff: .006 });
  b.paint(mix(col, PAL.ink, .20)); patch(b, back, box(-.064, .139, y + .085, y + .203), { off: .080, th: .074, bevel: .006, inner: lod ? [] : [.6], puff: .003 });
  if (!lod) { b.paint(trim, { gloss: .3 }); for (const x of [-.020, .090]) patch(b, back, box(x, x + .022, y + .070, y + .108), { off: .087, th: .010, bevel: .002 }); }
  b.paint(mix(col, PAL.ink, .35)); strap(b, D.coat, [[.090, 1.110, false], [.030, 1.250, false], [-.060, 1.390, false], [-.105, 1.475, false], [-.118, 1.500, true], [-.106, 1.450, true], [-.040, 1.310, true], [.060, 1.170, true], [.150, 1.060, true], [.120, 1.070, false]].map(([x, v, f]) => [x * q, h(v), f]), .019 * q, .0135, lod);
}
/** Soft bag under the left arm, a little to the back. With an umbrella: furled, crook up. */
function shoulderBag(b, D, lod, col, brolly = null) {
  const back = backOf(D.coat), q = D.shoulder[0] / .187, y = D.hipY, T = D.top, h = (v) => T - (1.52 - v) * (q < .9 ? .93 : 1);
  b.paint(col, { gloss: .10 }); patch(b, back, densify([[-.140 * q, y + .025], [.010, y + .015], [.020, y + .235], [-.130 * q, y + .245]], lod ? 9 : .05), { off: .064, th: .070, bevel: .012, inner: lod ? [] : [.6], puff: .008 });
  b.paint(mix(col, PAL.ink, .25)); strap(b, D.coat, [[.060, 1.170, false], [.092, 1.350, false], [.112, 1.480, false], [.119, 1.500, true], [.122, 1.450, true], [.134, 1.330, true], [.160, 1.210, true], [.150, 1.160, false]].map(([x, v, f]) => [x * q, h(v), f]), .011 * q, .010, lod);
  if (brolly == null) return;
  const x = .042, z = back(-x, y + .24)[2] - .036, at = (v, r) => ring({ x, y: y + v, z, rx: r, n: lod ? 5 : 9 });
  b.paint(brolly).loft([[.10, .012], [.24, .020], [.34, .016], [.372, .007]].map(([v, r]) => at(v, r)));
  b.paint(PAL.umber, { gloss: .25 }).tube([[x, y + .365, z], [x, y + .440, z], [x + .010, y + .462, z], [x + .028, y + .466, z], [x + .040, y + .452, z], [x + .041, y + .436, z]], .0062, lod ? 4 : 7);
}
/** Camera on a strap round the neck. */
function camera(b, D, lod) {
  const q = D.shoulder[0] / .187, T = D.top, y = T - .305, z = D.coat(HALF, y)[2];
  b.paint(PAL.soot); for (const s of [1, -1]) strap(b, D.coat, [[s * .072 * q, T - .035, true], [s * .078 * q, T - .11, true], [s * .066 * q, T - .20, true], [s * .055 * q, y + .025, true]], .008, .012, lod);
  b.paint(PAL.ink, { gloss: .2 }).box({ w: .126, h: .078, d: .048, y: y - .039, z: z + .026, ch: .008 }); b.box({ w: .046, h: .022, d: .036, y: y + .034, z: z + .026, ch: .006 });
  b.at({ y, z: z + .046, rx: HALF }, () => { b.lathe([[.031, 0], [.032, .008], [.029, .030], [.031, .034], [.031, .048], [.026, .050]], lod ? 8 : 18); if (!lod) b.paint(PAL.glassDark, { gloss: .8 }).lathe([[.025, .046], [.018, .0525], [.004, .055]], 14); });
}
function carried(b, D, L, lod, front) {
  if (L.scarf != null) scarf(b, D, front, L.scarf, lod, { tight: L.cut !== 'zip', tail: L.cut === 'zip' });
  if (L.pack != null) rucksack(b, D, lod, L.pack, mix(L.pack, PAL.ink, .45)); if (L.satchel != null) satchel(b, D, lod, L.satchel, PAL.steel);
  if (L.handbag != null) shoulderBag(b, D, lod, L.handbag, L.umbrella ?? null); if (L.camera) camera(b, D, lod);
}

/**
 * Anything that zips up to the throat: puffer, parka, bomber, denim, leather, uniform.
 * collar: stand, rib, shirt, hood. band = colour of a ribbed hem and cuffs. pockets: slant, chest. under = what shows at the neck. badge = uniform.
 */
function jacket(b, D, L, lod, front) {
  const hi = !lod, o = lod ? 1.6 : 1, T = D.top, { rx, rz, cz } = D.collar, q = rx / .0745, y = D.hipY, n = lod ? 8 : 18, open = { capStart: false, capEnd: false }, dark = mix(L.cloth, PAL.ink, .22), trim = L.trim ?? dark, stitch = hi ? .035 : 9;
  coatBody(b, D, lod, L.cloth, L.lining);
  const vs = D.coatRows[lod].filter((v) => v < T - .035); vs.push(T - .024);
  b.paint(trim); strip(b, front, vs, () => [[-.030, -.005], [-.030, .0045 * o], [-.026, .0068 * o], [.026, .0068 * o], [.030, .0045 * o], [.030, -.005]]);
  b.paint(L.zip ?? PAL.steel, { gloss: .4 }); strip(b, front, vs, () => [[-.0042, .002], [-.0042, .0088 * o], [.0042, .0088 * o], [.0042, .002]]);
  if (L.band != null) { b.paint(L.band); girth(b, D, D.hem - .001, D.hem + .046, .0065, lod); }
  // Neck: what is worn beneath, then the collar.
  const kind = L.scarf != null ? null : L.collar;
  if (kind === 'shirt' || kind === 'hood') { b.paint(L.under ?? PAL.cream); neckRings(b, [[-.030, .066], [.008, .064], [.016, .0605], [.006, .056]].map(([v, r]) => [T + v, r * q]), cz, .22, n, open); }
  b.paint(kind === 'hood' ? L.hoodCol ?? L.cloth : kind === 'rib' ? L.band ?? trim : L.collarCol ?? L.cloth);
  if (L.collar === 'hood') { b.paint(L.hoodCol ?? L.cloth); hood(b, D, lod); }
  else if (kind === 'stand') neckRings(b, [[-.026, .078], [.012, .0765], [.028, .0735], [.034, .0695], [.028, .0640], [-.016, .0600]].map(([v, r]) => [T + v, r * q]), cz, .24, n, open);
  else if (kind === 'rib') neckRings(b, [[-.028, .078], [-.004, .0755], [.012, .0715], [.017, .0680], [.010, .0630], [-.016, .0600]].map(([v, r]) => [T + v, r * q]), cz, .24, n, open);
  else if (kind === 'shirt') collarWrap(b, { a0: 1.20, rx, rz, cz, y: T - .005, rise: .012, sec: [[-.002, -.024], [0, .021], [.006, .027], [.013, .020], [.034 * q, -.030], [.028 * q, -.036]] }, lod ? 6 : 16);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.paint(trim);
    if (L.pockets !== 'none') patch(b, front, densify([[.080 * q, y + .150], [.094 * q, y + .156], [.136 * q, y + .050], [.121 * q, y + .044]], stitch), { off: .0065 * o, th: .011, bevel: .0025 });
    if (L.pockets === 'chest' && hi) { patch(b, front, [[.052 * q, y + .385], [.128 * q, y + .385], [.128 * q, y + .350], [.090 * q, y + .338], [.052 * q, y + .350]], { off: .0065, th: .010, bevel: .002 }); }
    if (L.pockets === 'cargo') patch(b, front, densify([[.054 * q, y - .010], [.140 * q, y + .002], [.140 * q, y - .105], [.054 * q, y - .115]], stitch), { off: .012 * o, th: .020, bevel: .003, inner: hi ? [.5] : [], puff: .002 });
  });
  if (!L.badge) return;
  // Duty belt and plain shield.
  b.paint(PAL.ink, { gloss: .2 }); girth(b, D, y + .075, y + .125, .012, lod);
  for (const s of [1, -1]) b.at({ sx: s }, () => { b.paint(PAL.ink, { gloss: .15 }); patch(b, front, densify([[.070, y + .062], [.122, y + .068], [.122, y + .132], [.070, y + .128]], stitch), { off: .036, th: .040, bevel: .006 }); });
  if (hi) { b.paint(PAL.steel, { gloss: .5 }); patch(b, front, [[-.020, y + .082], [.020, y + .082], [.020, y + .118], [-.020, y + .118]], { off: .0175, th: .008, bevel: .003 }); }
  b.paint(PAL.ochre, { gloss: .45, k: 1.15 }); patch(b, front, [[.074, y + .418], [.092, y + .427], [.110, y + .418], [.108, y + .390], [.092, y + .372], [.076, y + .390]], { off: .011 * o, th: .013, bevel: .003 });
}
/** Sleeve rows with stitched tubes, from the plain rows of the same arm. */
function padded(arm, g) {
  const rows = arm.slice(0, -2), k = curve(rows.map((r) => r.slice(0, 3))), e = rows[rows.length - 1][0], out = rows.slice(0, 4).map((r) => [r[0], r[1] + g * .5, r[2] + g * .5]);
  for (let t = .04; t < e - .07; t += .08) for (const [d, s] of [[0, -.2], [.024, 1], [.056, 1]]) { const [x, z] = k(t + d); out.push([t + d, x + g * s, z + g * s]); }
  const [x, z] = k(e); out.push([e - .010, x * .98, z * .98], [e, x * .93, z * .93], ...arm.slice(-2).map(([t, u, v]) => [t, u * .9, v * .9])); return out;
}

// ───────────────────────── skeleton and skinning ─────────────────────────
// Six skirt bones hinge on the cloth at hip height, sixty degrees apart; the coat is blended between neighbours.
const SKIRT = [['coatL', 0], ['coatFL', 1], ['coatFR', 2], ['coatR', 3], ['coatBR', 4], ['coatBL', 5]];
function skeleton(D) {
  const B = [
    { name: 'root', parent: null, pos: [0, D.rootY, 0] }, { name: 'spine', parent: 'root', pos: [0, D.spineY, -.012] }, { name: 'chest', parent: 'spine', pos: [0, D.chestY, -.016] },
    { name: 'neck', parent: 'chest', pos: [0, D.neckY, -.018] }, { name: 'head', parent: 'neck', pos: [0, D.headY + .030, -.006] },
  ];
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    const m = (v) => [v[0] * s, v[1], v[2]];
    B.push({ name: p + 'UpperArm', parent: 'chest', pos: m(D.shoulder) }, { name: p + 'ForeArm', parent: p + 'UpperArm', pos: m(D.elbow) }, { name: p + 'Hand', parent: p + 'ForeArm', pos: m(D.wrist) });
    B.push({ name: p + 'Thigh', parent: 'root', pos: [s * D.hipX, D.hipY, 0] }, { name: p + 'Shin', parent: p + 'Thigh', pos: [s * D.hipX, D.kneeY, 0] }, { name: p + 'Foot', parent: p + 'Shin', pos: [s * D.hipX, D.ankleY, 0] }, { name: p + 'Toe', parent: p + 'Foot', pos: [s * D.hipX, .014, D.ball] });
  }
  for (const [name, i] of SKIRT) B.push({ name, parent: 'root', pos: D.coat(i * PI / 3, D.hipY) });
  B.push({ name: 'phone', parent: 'rForeArm', pos: [-(D.elbow[0] + D.wrist[0]) / 2, (D.elbow[1] + D.wrist[1]) / 2, (D.elbow[2] + D.wrist[2]) / 2] }); // up the right sleeve, out of sight, until a clip takes it out
  return B;
}
function skins(D, bones) {
  const I = Object.fromEntries(bones.map((b, i) => [b.name, i])), pair = (a, b, t) => [I[a], 1 - t, I[b], t];
  const torso = (y) => (y < (D.spineY + D.chestY) / 2 ? pair('root', 'spine', ss(D.spineY - .06, D.spineY + .06, y)) : pair('spine', 'chest', ss(D.chestY - .07, D.chestY + .07, y)));
  const side = (s) => (s > 0 ? 'l' : 'r');
  return {
    head: () => [I.head, 1, 0, 0], phone: () => [I.phone, 1, 0, 0],
    hair: (x, y) => pair('head', 'neck', .35 * ss(D.headY + .075, D.headY - .010, y)), // loose ends trail a little behind the head
    neck: (x, y) => (y < D.neckY + .035 ? pair('chest', 'neck', ss(D.neckY - .04, D.neckY + .02, y)) : pair('neck', 'head', ss(D.neckY + .04, D.neckY + .10, y))),
    coat: (x, y, z) => {
      if (y >= D.hipY) return torso(y);
      const t = (Math.atan2(z / .17, x / .20) / (PI / 3) + 6) % 6, i = Math.floor(t) % 6;
      return pair(SKIRT[i][0], SKIRT[(i + 1) % 6][0], ss(.12, .88, t - Math.floor(t)));
    },
    arm: (s, withHand) => (x, y) => {
      const p = side(s), S = D.shoulder[1], L = D.elbow[1], W = D.wrist[1];
      if (y > (S + L) / 2) return pair('chest', p + 'UpperArm', .4 + .6 * ss(S + .05, S - .06, y));
      if (y > (L + W) / 2 || !withHand) return pair(p + 'UpperArm', p + 'ForeArm', ss(L + .05, L - .05, y));
      return pair(p + 'ForeArm', p + 'Hand', ss(W + .022, W - .022, y));
    },
    seat: (x, y) => pair('root', side(x) + 'Thigh', .85 * ss(D.hipY + .02, D.hipY - .13, y) * ss(.004, .07, Math.abs(x))),
    leg: (s) => (x, y) => pair(side(s) + 'Thigh', side(s) + 'Shin', ss(D.kneeY + .07, D.kneeY - .07, y)),
    shaft: (s) => (x, y) => pair(side(s) + 'Shin', side(s) + 'Foot', ss(D.ankleY + .07, D.ankleY - .005, y)),
    shoe: (s) => (x, y, z) => pair(side(s) + 'Foot', side(s) + 'Toe', ss(D.ball - .020, D.ball + .018, z)),
  };
}

// ───────────────────────── proportion ─────────────────────────
// Both figures are modelled at natural proportions, then the leg between shoe and hip is drawn out by legK, as a poster artist would,
// and everything above rides up with it. Skin weights are taken before the stretch; bones and movement use the stretched figure.
const LEG0 = .12;
function posed(D) {
  const top = LEG0 + (D.hipY - LEG0) * D.legK, up = (y) => (y <= LEG0 ? y : y < D.hipY ? LEG0 + (y - LEG0) * D.legK : y + top - D.hipY), down = (y) => (y <= LEG0 ? y : y < top ? LEG0 + (y - LEG0) / D.legK : y - top + D.hipY);
  return {
    ...D, up, rootY: up(D.rootY), hipY: up(D.hipY), kneeY: up(D.kneeY), ankleY: up(D.ankleY), hem: up(D.hem),
    coat: (a, y) => { const p = D.coat(a, down(y)); return [p[0], up(p[1]), p[2]]; },
    bones: D.bones.map((b) => ({ ...b, pos: [b.pos[0], up(b.pos[1]), b.pos[2]] })),
  };
}
const stretch = (b, up) => { const P = b.P; for (let i = 1; i < P.n; i += 3) P.a[i] = up(P.a[i]); return b; };

// ───────────────────────── the man ─────────────────────────
const MAN = {
  rootY: .95, spineY: 1.06, chestY: 1.24, neckY: 1.495, headY: 1.553, headZ: .010, headS: 1.03, legK: 1.045,
  hipX: .088, hipY: .93, kneeY: .50, ankleY: .085, heel: -.068, ball: .105,
  shoulder: [.187, 1.440, -.008], elbow: [.250, 1.147, -.012], wrist: [.280, .885, .023], handScale: .93,
  hem: .555, legR: .088, calfR: .082,
  coatRows: [[.558, .60, .67, .74, .81, .87, .93, .98, 1.04, 1.10, 1.17, 1.25, 1.32, 1.375, 1.42, 1.455, 1.483, 1.503, 1.52], [.557, .72, .93, 1.10, 1.30, 1.42, 1.483, 1.52]],
};
MAN.top = 1.52; MAN.collar = { rx: .0745, rz: .0705, cz: -.018 };
MAN.K = [
  [.555, .223, .180, -.187, 2.3], [.66, .213, .168, -.176, 2.3], [.80, .200, .156, -.166, 2.3], [.93, .187, .145, -.153, 2.3], [1.02, .174, .136, -.141, 2.4], [1.10, .167, .132, -.133, 2.5], [1.20, .177, .138, -.138, 2.5],
  [1.30, .191, .141, -.143, 2.6], [1.37, .199, .133, -.145, 2.6], [1.42, .201, .117, -.139, 2.5], [1.455, .197, .097, -.125, 2.4], [1.483, .166, .074, -.104, 2.3], [1.503, .118, .058, -.088, 2.2], [1.52, .076, .050, -.078, 2.1],
];
MAN.hang = { hem: MAN.hem, hinge: MAN.hipY, fold: .0085, lean: 1.6, swing: .012 };
MAN.coat = coatForm(MAN.K, MAN.hang);
MAN.bones = skeleton(MAN);
MAN.head = {
  lipMix: .38, browMix: 0,
  F: { socket: 1, brow: 1.15, cheek: 1, hollow: 1, lip: .85, lipW: .0240, chin: 1.2, nose: 1.04, noseW: 1.02 }, ears: true, eye: { w: .0152, up: .0056, down: .0042, tilt: .0004, iris: .0062, lash: 1, wing: 1.04, bag: true },
  brow: [[.0120, .1338], [.0240, .1402], [.0385, .1420], [.0512, .1350], [.0492, .1336], [.0375, .1364], [.0240, .1342], [.0120, .1286]],
  tone: { skin: PAL.skinA, lip: mix(PAL.skinA, PAL.oxblood, .38), lid: mix(PAL.skinA, PAL.umber, .55), brow: PAL.hairA, beard: .16, socket: .32, smile: -.0002, iris: mix(PAL.umber, PAL.rust, .30) },
};
MAN.head.K = [
  [0, .060, .0515, .0825, -.060, 1.80], [.012, .066, .0590, .0912, -.070, 1.92], [.028, .076, .0640, .0868, -.078, 1.98], [.045, .086, .0670, .0880, -.084, 2.02], [.070, .100, .0695, .0870, -.091, 2.05], [.095, .114, .0712, .0862, -.096, 2.1],
  [.118, .128, .0715, .0876, -.099, 2.2], [.136, .141, .0725, .0920, -.100, 2.3], [.160, .162, .0755, .0930, -.1005, 2.3], [.185, .185, .0765, .0885, -.099, 2.2], [.205, .205, .0700, .0760, -.090, 2.1], [.222, .222, .0530, .0530, -.066, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];
MAN.head.form = headForm(MAN.head.K, MAN.head.F);

/**
 * A look is plain data; every field is optional and an empty look is the navy overcoat. For both people:
 *   skin, hair (colours), hairStyle, hairAlt, hat + hatCol/hatTrim, glasses 'clear' | 'dark', frames, beard (thickness), moustache, beardCol, phones, face { jaw, stubble, F, eye }
 *   cut 'zip' = jacket() instead of the coat; hem, bulk, belly, box, cinch, quilt = tailored(); cloth, lining, scarf, pack, satchel, handbag, umbrella, camera, gloves, trousers, jeans, trainers + sole
 * The man's coat: lapel, shirt, tie, neckwear 'tie' | 'open' | 'roll' | 'scarf', shoes. The woman's coat: roll, boots.
 */
const manLook = (look) => ({
  lapel: look.cloth == null ? mix(PAL.navy, PAL.slate, .32) : mix(look.cloth, PAL.slate, .14), cloth: mix(PAL.navy, PAL.slate, .16), lining: PAL.oxblood, shirt: PAL.cream, tie: PAL.oxblood, neckwear: 'tie',
  trousers: PAL.soot, shoes: mix(PAL.umber, PAL.rust, .42), skin: PAL.skinA, hair: PAL.hairA, hairStyle: 'part', hairAlt: PAL.umber, ...look,
});

function buildMan(lod, look = {}) {
  distant = lod > 0;
  const L = manLook(look), b = new Builder(), D = tailored(MAN, L, lod), W = skins(D, D.bones), H = headFor(D, look), hi = !lod;
  const { cloth, skin } = L, front = frontOf(D.coat), back = backOf(D.coat), zip = L.cut === 'zip';

  b.skin = W.head;
  b.at({ y: D.headY, z: D.headZ, s: D.headS }, () => { buildHead(b, H, lod); hairdo(b, H, lod, L.hairStyle, L.hair, L.hairAlt, !!L.hat); headgear(b, H, lod, L); });
  b.skin = W.neck; b.paint(mix(skin, PAL.umber, .10));
  neck(b, lod ? [[1.45, .060, -.018], [1.55, .0530, -.013], [1.615, .0505, -.007]] : [[1.45, .060, -.018], [1.50, .0550, -.018], [1.535, .0530, -.015], [1.57, .0515, -.011], [1.615, .0505, -.007]], lod ? 8 : 20, .0032);

  b.skin = W.coat;
  if (zip) jacket(b, D, L, lod, front); else overcoat(b, D, L, lod, front, back);
  carried(b, D, L, lod, front);
  if (D.hem > .83) { b.skin = W.seat; b.paint(L.trousers); seat(b, D, lod, .080); }

  // Sleeves, shirt cuffs, hands.
  // Fourth number of a row is a fold on the inside of the elbow. The last row closes the opening round the wrist.
  const plain = [[-.046, .012, .014], [-.041, .036, .042], [-.027, .059, .066], [-.006, .0695, .0755], [.016, .0680, .0745], [.07, .0645, .0715], [.15, .0605, .067], [.225, .0585, .0635, .04], [.262, .0555, .0600, -.10], [.292, .0570, .0620, .13], [.325, .0535, .0580, -.10], [.362, .0535, .0580, .08], [.42, .0505, .0550], [.48, .0490, .0530], [.520, .0480, .0520, .05], [.545, .0475, .0515], [.5505, .0450, .0490], [.530, .038, .042], [.531, .016, .020]];
  const whole = L.quilt ? padded(plain, .0065) : plain, arm = lod ? thin(whole) : whole, rib = L.band != null ? (i) => (arm[i][0] > .505 ? L.band : null) : null;
  const legs = [[.86, .072, .076], [.70, .068, .073], [.57, .0615, .069], [.52, .0600, .067, .003, 0, 0, .004], [.495, .0590, .066, .004, 0, .002, -.005], [.468, .0580, .065, 0, 0, 0, .005], [.42, .0560, .064, -.002], [.30, .0535, .063, -.002], [.20, .0525, .063], [.152, .0535, .067, .004, 0, .004], [.128, .0530, .066, .003, 0, -.004], [.100, .0530, .067, .004, .06, .006], [.062, .0560, .077, .009, .20], [.060, .0525, .073, .009, .20], [.085, .044, .060, .004], [.088, .030, .042]];
  const leg = lod ? [0, 2, 4, 7, 9, 12, 14].map((i) => legs[i]) : legs; if (D.hem > .83) leg.unshift([D.hipY, .067, .071]);
  const cap = mix(L.shoes, PAL.ink, .32);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.skin = W.arm(s, false); b.paint(cloth); sleeve(b, D, arm, lod ? 6 : 12, { capEnd: false, colorAt: rib });
    if (hi && !zip && L.neckwear !== 'roll' && L.neckwear !== 'scarf') { b.paint(L.shirt); sleeve(b, D, [[.525, .036, .040], [.5615, .0365, .0405], [.5635, .0340, .038], [.548, .030, .034], [.549, .015, .019]], 10, { capStart: false, capEnd: false, colorAt: (i) => (i > 2 ? PAL.umber : null) }); }
    b.skin = W.arm(s, true); hand(b, D, lod, L.gloves ?? skin);
    b.skin = W.leg(s); b.paint(L.trousers); trouser(b, D, leg, lod ? 8 : 12, L.jeans ? 0 : .0075, { capEnd: false });
    b.skin = W.shoe(s);
    if (L.trainers != null) trainer(b, D, lod, 1, L.trainers, L.sole ?? PAL.bone);
    else shoe(b, D, lod,
      [[-.070, .018, .028, .050], [-.064, .029, .028, .074], [-.045, .035, .028, .092], [-.010, .036, .027, .104], [.025, .036, .025, .100], [.060, .039, .020, .077, -.001], [.100, .0445, .016, .058, -.003], [.128, .0450, .0145, .0515, -.0045], [.1295, .0462, .0145, .0530, -.0046], [.150, .0440, .014, .0510, -.0055], [.172, .0365, .014, .0455, -.006], [.190, .026, .015, .037, -.007], [.199, .012, .016, .028, -.007]],
      [[-.076, .024, 0, .029], [-.069, .033, 0, .029], [-.022, .038, 0, .028], [-.018, .037, .013, .028], [.030, .038, .009, .024], [.070, .044, 0, .019, -.001], [.100, .048, 0, .016, -.003], [.140, .048, 0, .014, -.005], [.172, .041, .002, .015, -.006], [.194, .029, .005, .017, -.007], [.205, .013, .008, .018, -.007]],
      L.shoes, mix(PAL.umber, PAL.ink, .5), { welt: mix(PAL.umber, PAL.camel, .55), cap: [.129, cap] });
  });
  handset(b, D, W, lod);
  return stretch(b, MAN_POSED.up);
}

/** Single-breasted coat with lapels: overcoat, or at a shorter hem a suit jacket. */
function overcoat(b, D, L, lod, front, back) {
  const hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .038, { cloth, lapel, lining } = L, wear = L.neckwear, inner = wear === 'scarf' ? L.scarf : L.shirt;
  coatBody(b, D, lod, cloth, lining);
  b.paint(inner);
  patch(b, front, densify([[0, 1.205], [.030, 1.29], [.055, 1.40], [.060, 1.490], [.030, 1.512], [-.030, 1.512], [-.060, 1.490], [-.055, 1.40], [-.030, 1.29]], step * 1.4), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.39] });
  if (wear === 'roll') neckRings(b, lod ? [[1.495, .059], [1.546, .063], [1.562, .0565], [1.540, .049]] : [[1.485, .0590], [1.512, .0590], [1.530, .0575], [1.5335, .0610], [1.5460, .0630], [1.5570, .0612], [1.5620, .0565], [1.5560, .0515], [1.5350, .0490]], -.018, .25, lod ? 8 : 18, { capStart: false, capEnd: false });
  else if (wear !== 'scarf') neckRings(b, lod ? [[1.50, .059], [1.541, .0605], [1.497, .070]] : [[1.485, .0590], [1.534, .0580], [1.5415, .0602], [1.538, .0635], [1.500, .0700], [1.496, .0660]], -.018, .25, lod ? 8 : 18, { capStart: false, capEnd: false });
  if (wear === 'scarf') { // one end laid over the other in the opening
    b.paint(mix(L.scarf, PAL.ink, .12)); patch(b, front, densify([[-.034, 1.480], [-.004, 1.490], [.030, 1.330], [.012, 1.230], [-.010, 1.225]], step), { off: .0070 * o, th: .009, inner: hi ? [.5] : [], puff: .003 });
  }
  if (wear === 'tie') {
    b.paint(L.tie, { k: 1.1 });
    patch(b, front, densify([[-.0115, 1.476], [.0115, 1.476], [.021, 1.36], [.024, 1.215], [-.024, 1.215], [-.021, 1.36]], step), { off: .0065 * o, th: .008, inner: hi ? [.5] : [], puff: .0025 });
    patch(b, front, [[-.0175, 1.510], [.0175, 1.510], [.0115, 1.471], [-.0115, 1.471]], { off: .0145 * o, th: .016, bevel: .003, puff: .004 });
  }

  b.paint(lapel);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const lift = (s > 0 ? .0125 : .0105) * o; // his left lapel lies over the right where they cross
    // Fold line close to the chest, outer edge rolling clear of it.
    patch(b, front, densify([[-.006, 1.198], [.036, 1.250], [.075, 1.320], [.110, 1.399], [.066, 1.412], [.052, 1.470], [.036, 1.400], [.014, 1.300]], step), { off: lift, th: .012, bevel: .003, inner: hi ? [.55] : [], c: [.047, 1.360], puff: .002, roll: (u, v) => .0065 * ss(.045, .105, u) * ss(1.235, 1.320, v) });
    patch(b, front, densify([[.050, 1.418], [.066, 1.414], [.094, 1.438], [.099, 1.468], [.087, 1.499], [.066, 1.512], [.052, 1.474]], step), { off: .0170 * o, th: .017, bevel: .003, inner: hi ? [.5] : [] });
    if (hi && (wear === 'tie' || wear === 'open')) { b.paint(L.shirt); patch(b, front, [[.006, 1.516], [.030, 1.510], [.046, 1.494], [.041, 1.452], [.013, 1.487]], { off: .0105, th: .010, bevel: .0015 }); }
    b.paint(lapel); patch(b, front, densify([[.062, .999], [.146, 1.011], [.147, .963], [.062, .950]], hi ? .03 : 9), { off: .0065 * o, th: .009, bevel: .0025 });
  });
  collarWrap(b, { a0: .88, rx: .0745, rz: .0705, cz: -.018, y: 1.515, rise: .012, sec: [[-.002, -.024], [0, .021], [.006, .027], [.013, .020], [.029, -.030], [.023, -.034]] }, lod ? 6 : 14);
  b.paint(cloth);
  const rows = [...(lod ? [1.21, 1.05, .93, .72] : [1.21, 1.17, 1.10, 1.04, .98, .93, .87, .81, .74, .67, .60]).filter((y) => y > D.hem + .03), D.hem + (lod ? .002 : .003)];
  strip(b, front, rows, () => [[-.034, -.005], [-.034, .0045 * o], [-.0315, .0066 * o], [.012, .0060 * o], [.058, -.004]]);
  if (hi) {
    vent(b, D, back, D.hem > .70 ? D.hem + .13 : D.hem + .305, cloth, lining);
    patch(b, front, [[.082, 1.289], [.137, 1.300], [.137, 1.279], [.082, 1.268]], { off: .0055, th: .009 });
    b.paint(PAL.ink, { gloss: .22 });
    for (const y of [1.165, 1.045, .945]) if (y > D.hem + .08) patch(b, front, Array.from({ length: 8 }, (_, i) => [-.010 + Math.cos(i / 8 * TAU) * .0128, y + Math.sin(i / 8 * TAU) * .0128]), { off: .0118, th: .008, bevel: .0025, puff: -.0008 });
  }
}
const MAN_POSED = posed(MAN);

// ───────────────────────── the woman ─────────────────────────
const WOMAN = {
  rootY: .905, spineY: 1.00, chestY: 1.165, neckY: 1.415, headY: 1.484, headZ: .010, headS: .95, legK: 1.05,
  hipX: .078, hipY: .885, kneeY: .475, ankleY: .090, heel: -.058, ball: .085,
  shoulder: [.152, 1.352, -.008], elbow: [.213, 1.083, -.012], wrist: [.237, .845, .020], handScale: .82,
  hem: .450, legR: .076, calfR: .076,
  coatRows: [[.453, .50, .56, .63, .71, .79, .845, .885, .93, .975, 1.03, 1.085, 1.14, 1.20, 1.26, 1.31, 1.345, 1.370, 1.392, 1.408, 1.422], [.452, .65, .885, 1.03, 1.16, 1.28, 1.370, 1.422]],
};
WOMAN.top = 1.422; WOMAN.collar = { rx: .062, rz: .058, cz: -.012 };
WOMAN.K = [
  [.450, .218, .173, -.184, 2.2], [.56, .203, .161, -.172, 2.2], [.70, .184, .146, -.156, 2.2], [.82, .169, .132, -.146, 2.2], [.90, .157, .122, -.132, 2.2], [.98, .135, .107, -.110, 2.2], [1.03, .122, .099, -.100, 2.2], [1.08, .130, .108, -.105, 2.2],
  [1.16, .147, .126, -.114, 2.3], [1.22, .153, .126, -.118, 2.4], [1.28, .158, .112, -.120, 2.4], [1.335, .160, .092, -.112, 2.4], [1.370, .150, .074, -.100, 2.3], [1.392, .118, .058, -.086, 2.2], [1.408, .086, .049, -.073, 2.1], [1.422, .064, .045, -.066, 2],
];
WOMAN.hang = { hem: WOMAN.hem, hinge: WOMAN.hipY, fold: .0100, lean: 2.2, swing: .016, pleat: .0032, belt: 1.03 };
WOMAN.coat = coatForm(WOMAN.K, WOMAN.hang);
WOMAN.bones = skeleton(WOMAN);
WOMAN.head = {
  lipMix: .66, browMix: .5,
  F: { socket: .85, brow: .45, cheek: 1.1, hollow: .6, lip: 1.2, lipW: .0225, chin: .85, nose: .82, noseW: .84 }, ears: false, eye: { w: .0166, up: .0070, down: .0046, tilt: .0014, iris: .0068, lash: 1.35, wing: 1.16, bag: false },
  brow: [[.0140, .1376], [.0265, .1430], [.0395, .1442], [.0520, .1382], [.0505, .1374], [.0390, .1412], [.0265, .1398], [.0140, .1346]],
  tone: { skin: PAL.skinB, lip: mix(PAL.skinB, PAL.oxblood, .66), lid: mix(PAL.skinB, PAL.umber, .55), brow: mix(PAL.hairB, PAL.umber, .5), beard: 0, socket: .22, smile: .0010, iris: mix(PAL.bottle, PAL.slate, .25) },
};
WOMAN.head.K = [
  [0, .058, .0410, .0800, -.060, 1.6], [.012, .064, .0480, .0882, -.068, 1.7], [.028, .074, .0542, .0848, -.076, 1.8], [.045, .086, .0592, .0868, -.083, 1.9], [.070, .100, .0656, .0865, -.090, 2], [.095, .114, .0702, .0862, -.095, 2.1],
  [.118, .128, .0710, .0880, -.098, 2.2], [.136, .141, .0720, .0912, -.099, 2.25], [.160, .162, .0745, .0922, -.0995, 2.25], [.185, .185, .0755, .0875, -.098, 2.2], [.205, .205, .0690, .0750, -.089, 2.1], [.222, .222, .0525, .0525, -.065, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];
WOMAN.head.form = headForm(WOMAN.head.K, WOMAN.head.F);

const womanLook = (look) => ({
  cloth: PAL.camel, facing: look.cloth == null ? mix(PAL.camel, PAL.cream, .16) : mix(look.cloth, PAL.cream, .08), belt: look.cloth == null ? mix(PAL.camel, PAL.umber, .24) : mix(look.cloth, PAL.ink, .28), lining: PAL.cream, roll: PAL.bottle,
  trousers: PAL.soot, boots: mix(PAL.umber, PAL.oxblood, .45), skin: PAL.skinB, hair: PAL.hairB, hairStyle: 'bob', hairAlt: PAL.umber, ...look,
});
/** Headscarf: smooth over the hair, close round the face, folded round the neck and into the collar. */
function headscarf(b, D, H, W, lod, col) {
  const n = lod ? 12 : 30, edge = curve([[0, .181], [.45, .173], [.75, .142], [1, .086], [1.14, .040], [1.24, .004], [PI, 0]]);
  b.paint(col); b.skin = W.head;
  b.at({ y: D.headY, z: D.headZ, s: D.headS }, () => worn(b, H.form, edge, lod ? [[0, .001], [0, .008], [.45, .015], [.8, .015], [1, .014]] : [[0, .001], [0, .007], [.05, .010], [.2, .0135], [.4, .015], [.6, .016], [.8, .0155], [.92, .015], [1, .014]], n));
  b.skin = W.neck;
  const rise = (px, pz) => (pz < 0 ? -pz * .85 : 0), folds = [[1.392, .084, .080, -.012], [1.408, .080, .076, -.010], [1.424, .071, .072, -.006], [1.440, .0705, .0755, -.002], [1.452, .0645, .0740, .003], [1.470, .0640, .0785, .006], [1.488, .0600, .0765, .009], [1.484, .0480, .0640, .008]];
  b.loft((lod ? folds.filter((_, i) => i % 2 === 0 || i === 7) : folds).map(([y, rx, rz, z]) => ring({ y, z, rx, rz, n: lod ? 10 : 26, dy: (px, pz) => rise(px, pz) * ss(1.392, 1.470, y) })), { capStart: false, capEnd: false });
}

function buildWoman(lod, look = {}) {
  distant = lod > 0;
  const L = womanLook(look), b = new Builder(), D = tailored(WOMAN, L, lod), W = skins(D, D.bones), H = headFor(D, look), front = frontOf(D.coat), back = backOf(D.coat), zip = L.cut === 'zip', { cloth, skin } = L;

  b.skin = W.head;
  b.at({ y: D.headY, z: D.headZ, s: D.headS }, () => { buildHead(b, H, lod); if (L.headscarf == null) { b.skin = W.hair; hairdo(b, H, lod, L.hairStyle, L.hair, L.hairAlt, !!L.hat); } b.skin = W.head; headgear(b, H, lod, L); });
  if (L.headscarf != null) headscarf(b, D, H, W, lod, L.headscarf);
  b.skin = W.neck; b.paint(mix(skin, PAL.umber, .10));
  neck(b, lod ? [[1.37, .048, -.012], [1.47, .0415, -.008], [1.540, .0405, -.002]] : [[1.37, .048, -.012], [1.42, .0440, -.011], [1.46, .0415, -.009], [1.50, .0405, -.005], [1.540, .0405, -.002]], lod ? 8 : 20, .0026);

  b.skin = W.coat;
  if (zip) jacket(b, D, L, lod, front); else wrapCoat(b, D, L, lod, front, back);
  carried(b, D, L, lod, front);
  if (D.hem > .79) { b.skin = W.seat; b.paint(L.trousers); seat(b, D, lod, .073); }

  const fitted = [[-.038, .010, .012], [-.034, .031, .035], [-.022, .049, .054], [-.002, .0565, .0615], [.02, .0550, .0605], [.08, .0520, .0580], [.15, .0500, .0555], [.205, .0485, .0530, .04], [.240, .0460, .0500, -.10], [.270, .0475, .0515, .13], [.300, .0445, .0485, -.09], [.335, .0445, .0485, .07]];
  const plain = [...fitted, ...(zip ? [[.400, .0430, .0475], [.445, .0420, .0465], [.462, .0410, .0455], [.4960, .0405, .0450], [.5010, .0385, .0425], [.478, .032, .036], [.479, .015, .019]] : [[.425, .0425, .0470], [.4265, .0490, .0540], [.4600, .0505, .0555], [.4960, .0510, .0560], [.5010, .0480, .0525], [.478, .034, .038], [.479, .015, .019]])];
  const whole = L.quilt ? padded(plain, .006) : plain, arm = lod ? (L.quilt ? thin(whole) : [0, 2, 4, 6, 9, 12, 14, 16, 18].map((i) => whole[i])) : whole, dark = mix(PAL.umber, PAL.ink, .3), last = arm.length - 1;
  const cuff = (i) => (i >= last - (lod ? 0 : 1) ? dark : zip ? (L.band != null && arm[i][0] > .455 ? L.band : null) : arm[i][0] > .4260 ? L.facing : null);
  const long = L.trainers != null; // trousers over trainers, or tucked into boots
  const legs = long ? [[.84, .066, .070], [.68, .061, .066], [.54, .0535, .059], [.475, .0505, .056, .004], [.40, .0480, .055, -.003], [.30, .0465, .053, -.004], [.20, .0455, .052, -.002], [.13, .0460, .053, .001], [.085, .0455, .057, .004, .10], [.083, .0425, .053, .004, .10], [.105, .034, .042, .002]]
    : [[.84, .066, .070], [.68, .061, .066], [.54, .052, .057], [.475, .0485, .054, .004], [.40, .0455, .053, -.004], [.32, .0425, .050, -.007], [.24, .0370, .042, -.005], [.17, .0325, .036, -.004], [.12, .030, .033, -.003]];
  const leg = lod ? thin(legs) : legs; if (D.hem > .79) leg.unshift([D.hipY, .061, .066]);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.skin = W.arm(s, false); b.paint(cloth); sleeve(b, D, arm, lod ? 6 : 12, { capEnd: false, colorAt: cuff });
    b.skin = W.arm(s, true); hand(b, D, lod, L.gloves ?? skin);
    b.skin = W.leg(s); b.paint(L.trousers); trouser(b, D, leg, lod ? 8 : 12, 0, { capEnd: false });
    if (long) { b.skin = W.shoe(s); trainer(b, D, lod, .86, L.trainers, L.sole ?? PAL.bone); return; }
    b.skin = W.shaft(s); b.paint(L.boots, { gloss: .18 });
    b.loft((lod ? [[.060, .031, .036, -.012], [.120, .0345, .042, -.008], [.192, .0415, .046, -.005], [.180, .0350, .039, -.005]] : [[.055, .0305, .037, -.014], [.078, .0315, .041, -.012], [.092, .0340, .044, -.010], [.108, .0325, .0405, -.0085], [.125, .0350, .0415, -.007], [.160, .0385, .043, -.005], [.192, .0415, .046, -.005], [.1945, .0395, .044, -.005], [.180, .0345, .038, -.005]]).map(([y, rx, rz, z]) => ring({ x: D.hipX, y, z, rx, rz, n: lod ? 8 : 12 })), { capEnd: false });
    b.skin = W.shoe(s);
    shoe(b, D, lod,
      [[-.060, .016, .046, .064], [-.055, .026, .046, .092], [-.038, .031, .045, .112], [-.010, .033, .042, .122], [.020, .033, .035, .112], [.050, .034, .024, .080, -.001], [.085, .038, .013, .056, -.002], [.120, .037, .010, .046, -.004], [.150, .029, .010, .038, -.006], [.168, .018, .011, .030, -.007], [.176, .008, .013, .024, -.007]],
      [[-.062, .023, 0, .047], [-.055, .029, 0, .047], [-.022, .031, 0, .044], [-.018, .030, .033, .043], [.030, .031, .022, .031], [.065, .037, .003, .017, -.001], [.085, .041, 0, .013, -.002], [.120, .040, 0, .010, -.004], [.152, .032, .002, .011, -.006], [.172, .019, .006, .013, -.007], [.181, .008, .008, .014, -.007]],
      L.boots, PAL.ink, { welt: mix(PAL.umber, PAL.ink, .25) });
  });
  handset(b, D, W, lod);
  return stretch(b, WOMAN_POSED.up);
}

/** Belted wrap coat over a roll-neck. */
function wrapCoat(b, D, L, lod, front, back) {
  const hi = !lod, o = lod ? 1.6 : 1, step = lod ? 9 : .038, { cloth, facing: trim, belt: deep } = L;
  coatBody(b, D, lod, cloth, L.lining);
  b.paint(L.roll, { k: 1.12 });
  if (L.headscarf == null) neckRings(b, lod ? [[1.395, .055], [1.440, .058], [1.462, .053], [1.440, .045]] : [[1.385, .0550], [1.410, .0550], [1.430, .0530], [1.4335, .0565], [1.4460, .0585], [1.4570, .0568], [1.4620, .0520], [1.4560, .0470], [1.4350, .0445]], -.011, .16, lod ? 8 : 18, { capStart: false, capEnd: false });
  patch(b, front, densify([[0, 1.212], [.034, 1.270], [.056, 1.340], [.058, 1.390], [.030, 1.411], [-.030, 1.411], [-.058, 1.390], [-.056, 1.340], [-.034, 1.270]], step * 1.4), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.325] });

  b.paint(cloth);
  // Wrap edge: her right side crosses over, running down from the collar to the belt, then straight to the hem.
  const edge = curve([[.42, .066], [.80, .058], [1.03, .044], [1.23, .004]]);
  strip(b, front, [...(lod ? [1.225, 1.03, .885, .65] : [1.225, 1.20, 1.14, 1.085, 1.03, .975, .93, .885, .845, .79, .71, .63, .56, .50]).filter((y) => y > D.hem + .03), D.hem + (lod ? .002 : .003)], (y) => { const u = edge(y)[0]; return [[u, -.005], [u, .0045 * o], [u - .0025, .0066 * o], [u - .045, .0058 * o], [u - .090, -.004]]; });
  if (hi) {
    vent(b, D, back, D.hem + .25, cloth, L.lining); b.paint(cloth);
    // Storm flap on the right breast and across the shoulders.
    patch(b, front, densify([[-.040, 1.360], [-.120, 1.352], [-.137, 1.250], [-.095, 1.208], [-.030, 1.226]], step), { off: .0082, th: .012, bevel: .0025, inner: [.5] });
    patch(b, back, densify([[-.124, 1.348], [.124, 1.348], [.132, 1.250], [.060, 1.214], [0, 1.206], [-.060, 1.214], [-.132, 1.250]], .045), { off: .0062, th: .010, bevel: .0025, inner: [.62, .28] });
  }
  b.paint(trim);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const lift = (s < 0 ? .0135 : .0112) * o;
    patch(b, front, densify([[-.006, 1.213], [.048, 1.248], [.112, 1.308], [.080, 1.336], [.054, 1.376], [.033, 1.320], [.013, 1.262]], step), { off: lift, th: .013, bevel: .003, inner: hi ? [.55] : [], c: [.050, 1.300], puff: .002, roll: (u, v) => .0055 * ss(.050, .108, u) * ss(1.240, 1.300, v) });
    patch(b, front, densify([[.050, 1.352], [.082, 1.338], [.119, 1.346], [.111, 1.383], [.074, 1.407], [.055, 1.397]], step), { off: .0185 * o, th: .019, bevel: .003, inner: hi ? [.5] : [], puff: .001 });
  });
  collarWrap(b, { a0: .86, rx: .062, rz: .058, cz: -.012, y: 1.418, rise: .012, sec: [[-.002, -.024], [.002, .027], [.008, .034], [.016, .026], [.040, -.028], [.033, -.033]] }, lod ? 6 : 14);

  // Tied belt.
  b.paint(deep);
  const m = lod ? 16 : 36, hoop = (y, q) => Array.from({ length: m }, (_, j) => { const a = j / m * TAU, p = D.coat(a, y); return [p[0] + Math.cos(a) * q, y, p[2] + Math.sin(a) * q]; });
  b.loft((lod ? [[1.008, 0], [1.012, .012], [1.050, .012], [1.053, 0]] : [[1.007, -.002], [1.008, .0085], [1.030, .0112], [1.050, .0090], [1.052, -.002]]).map(([y, q]) => hoop(y, q)), { capStart: false, capEnd: false });
  const tail = (u0, lean, w, y1) => { const vs = [1.022, .98, .93, .885, .845].filter((y) => y > y1 + .012); vs.push(y1); strip(b, front, lod ? thin(vs) : vs, (y) => { const c = u0 + (1.022 - y) * lean, k = w * (.62 + .38 * ss(1.02, .95, y)), l = .0125 + .006 * ss(.98, 1.022, y); return [[c - k, l - .004], [c - k, l + .0015], [c, l + .0035], [c + k, l + .0015], [c + k, l - .004]]; }); };
  tail(.026, .20, .0165, .800); tail(.010, -.13, .0165, .835);
  patch(b, front, densify([[-.006, 1.012], [.022, 1.004], [.044, 1.014], [.046, 1.043], [.018, 1.054], [-.007, 1.046]], hi ? .02 : 9), { off: .0165, th: .019, bevel: .004, puff: .007 });
}
const WOMAN_POSED = posed(WOMAN);

// ───────────────────────── movement ─────────────────────────
// Signs: a hanging limb goes forward with -x rotation; knees bend with +x; the face turns to the left with +y and up with -x.
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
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
    const r = Math.asin(clamp(d.x / -vy, -.5, .5)); let t = Math.atan2(d.z, d.y) - Math.atan2(vz, vy * Math.cos(r)); t = Math.atan2(Math.sin(t), Math.cos(t));
    P.rot(p + 'Thigh', t, 0, r); P.rot(p + 'Shin', k, 0, 0);
    const leg = q.clone().multiply(euler(t, 0, r)).multiply(euler(k, 0, 0)), e = new THREE.Euler().setFromQuaternion(leg.invert().multiply(euler(f.pitch, f.yaw, 0)), 'YXZ');
    P.rot(p + 'Foot', e.x, e.y, e.z); P.rot(p + 'Toe', -f.toe, 0, 0);
    out.push({ t, k });
  });
  skirt(P, D, out, R);
}
/** Front and back of the hanging coat in line with each hip, measured once: every frame of every clip asks for it. */
function coatDepth(D) {
  if (D.depth) return D.depth;
  const F = frontOf(D.coat), K = backOf(D.coat), n = 48, y0 = D.hem - .10, y1 = D.hipY + .02;
  const table = (surf, u) => { const T = Array.from({ length: n + 1 }, (_, i) => surf(u, lerp(y0, y1, i / n))[2]); return (y) => { const q = clamp((y - y0) / (y1 - y0)) * n, i = Math.min(n - 1, Math.floor(q)); return lerp(T[i], T[i + 1], q - i); }; };
  D.depth = { FL: table(F, D.hipX), FR: table(F, -D.hipX), BL: table(K, -D.hipX), BR: table(K, D.hipX) }; return D.depth;
}
/** The coat hangs until a leg reaches it, then rides on that leg. */
function skirt(P, D, legs, R) {
  const A = D.hipY - D.kneeY, B = D.kneeY - D.ankleY, Z = coatDepth(D);
  legs.forEach(({ t, k }, i) => {
    const s = i ? -1 : 1, S = i ? 'R' : 'L', ky = A * Math.cos(t), kz = -A * Math.sin(t), c = Math.max(.3, Math.cos(t + k)), u = clamp((D.hipY - D.hem - ky) / (B * c));
    let f = .012, h = .018;
    for (const [y0, z, r] of [[ky, kz, D.legR], [ky + u * B * c, kz - u * B * Math.sin(t + k), D.calfR]]) {
      const y = Math.max(.05, y0); f = smax(f, Math.asin(clamp((z + r - Z['F' + S](D.hipY - y)) / y, -.8, .8)));
      h = smax(h, Math.asin(clamp((-z + r + Z['B' + S](D.hipY - y)) / y, -.8, .8)));
    }
    if (t < -.75) f = smax(f, Math.min(1.75, .28 - t) * ss(.75, 1.30, -t)); // crouching or sitting: the front lies along the thigh, or on the ground between the knees
    const level = -R.rz * .8;
    P.rot('coatF' + S, -f, 0, level); P.rot('coatB' + S, h, 0, level); P.rot('coat' + S, (h - f) * .5, 0, level + s * .02);
  });
}

/** The same pose, written at strength k. Two layers at k and 1 - k blend joint angles, so nothing shrinks on the way. */
const part = (P, k) => ({ rot: (n, x = 0, y = 0, z = 0) => P.rot(n, x * k, y * k, z * k), move: (n, x = 0, y = 0, z = 0) => P.move(n, x * k, y * k, z * k) });
/** A sine that reaches its side early and rests there: weight that arrives and stays, instead of a pendulum. */
const osc = (w, k = .24) => Math.sin(w + k * Math.sin(2 * w));
/** One soft settling after every heel strike, 0..1. */
const beat = (w, lag = 0) => { let x = w / PI - lag; x -= Math.floor(x); return ss(0, .22, x) * ss(.88, .25, x); };
/** Lowers the hips just enough that neither leg has to overstretch to reach its foot. */
function room(D, R, feet) {
  const r = (D.hipY - D.ankleY) * .9985; let y = R.y;
  feet.forEach((f, i) => { const s = i ? -1 : 1, dx = f.x - R.x - s * D.hipX, dz = f.z - R.z + s * D.hipX * Math.sin(R.ry); y = -smax(-y, -(f.y + Math.sqrt(Math.max(.2, r * r - dx * dx - dz * dz)) - s * D.hipX * Math.sin(R.rz)), .005); });
  R.y = y; return R;
}

/**
 * Hand to a place in front of the chest. s = 1 left, -1 right; every x counts outward from the middle on that side.
 * at = [x, drop below the shoulder, z] in metres on the man (scaled by arm length), pole = where the elbow points, F = fingers, N = palm.
 */
function reach(P, D, s, at, pole, F, N) {
  const p = s > 0 ? 'l' : 'r', pos = (n) => new THREE.Vector3(...D.bones.find((b) => b.name === p + n).pos), v = (a) => new THREE.Vector3(a[0] * s, a[1], a[2]).normalize();
  const S = pos('UpperArm'), E = pos('ForeArm'), u0 = E.clone().sub(S), f0 = pos('Hand').sub(E), A = u0.length(), B = f0.length(), k = (A + B) / .566;
  const to = new THREE.Vector3(at[0] * k * s, S.y - at[1] * k, at[2] * k).sub(S), d = clamp(to.length(), .16, (A + B) * .985), dir = to.normalize(), c = clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1);
  const n = v(pole); n.addScaledVector(dir, -n.dot(dir)).normalize();
  const up = dir.clone().multiplyScalar(A * c).addScaledVector(n, A * Math.sqrt(1 - c * c)), fore = dir.clone().multiplyScalar(d).sub(up);
  const qU = new THREE.Quaternion().setFromUnitVectors(u0.normalize(), up.normalize()), qF = new THREE.Quaternion().setFromUnitVectors(f0.normalize(), fore.normalize().applyQuaternion(qU.clone().invert()));
  const f = v(F), m = v(N); m.addScaledVector(f, -m.dot(f)).normalize();
  const f1 = new THREE.Vector3(0, -1, 0), m1 = new THREE.Vector3(-s, 0, 0), frame = (a, b) => new THREE.Matrix4().makeBasis(a, b, new THREE.Vector3().crossVectors(a, b));
  const qH = new THREE.Quaternion().setFromRotationMatrix(frame(f, m).multiply(frame(f1, m1).transpose())).premultiply(qU.clone().multiply(qF).invert());
  for (const [name, q] of [['UpperArm', qU], ['ForeArm', qF], ['Hand', qH]]) { const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); P.rot(p + name, e.x, e.y, e.z); }
  return qH;
}
/** The telephone lies in the right palm; qH = what reach() gave the hand. Bone and hand share the forearm, so it needs no more than the way from the sleeve to the palm. */
function takeOut(P, D, qH) {
  const at = (n) => D.bones.find((b) => b.name === n).pos, W = at('rHand'), S = at('phone'), o = new THREE.Vector3(.033, -.080, .006).multiplyScalar(D.handScale).applyQuaternion(qH), e = new THREE.Euler().setFromQuaternion(qH, 'YXZ');
  P.move('phone', W[0] - S[0] + o.x, W[1] - S[1] + o.y, W[2] - S[2] + o.z); P.rot('phone', e.x, e.y, e.z);
}

/** One foot leaving the ground at t0 and landing at t1. A and B give [height, z, pitch] while it stands before and after; speeds match at both ends. Returns [.., toe bend, swing 0..1]. */
function step(A, B, t0, t1, lift, peel = 0) {
  const e = 1e-4, w = t1 - t0, a = A(t0), a0 = A(t0 - e), b = B(t1), b0 = B(t1 + e), va = a.map((v, i) => (v - a0[i]) / e * w), vb = b.map((v, i) => (b0[i] - v) / e * w);
  va[2] = Math.min(va[2], 1.3); vb[2] *= .22; // the ankle stops pointing soon after take-off, or the toe would catch the ground
  return (t) => {
    if (t <= t0) { const q = A(t); return [q[0], q[1], q[2], Math.max(0, q[2]), 0]; }
    if (t >= t1) { const q = B(t); return [q[0], q[1], q[2], Math.max(0, q[2]), 1]; }
    const s = (t - t0) / w;
    return [herm(a[0], b[0], va[0], vb[0], s) + lift * Math.sin(PI * s) ** 2, herm(a[1], b[1], va[1], vb[1], s), herm(a[2], b[2], va[2], vb[2], s) + peel * ss(0, .35, s) * ss(.8, .4, s), Math.max(0, a[2]) * (1 - ss(0, .75, s)), ss(0, 1, s)];
  };
}

/** One way of walking for one person: feet, hips, coat and upper body as functions of phase (0 = left heel strikes, .5 = right). */
function gait(D, G) {
  const L = D.hipY - D.ankleY, PK = .28; // the body is highest just after the legs pass, lowest just after the heel has landed
  const pivot = (p, z) => { const c = Math.cos(p), s = Math.sin(p); return [D.ankleY * c + z * s, D.ankleY * s - z * c + z]; }; // turn about the ground point z ahead of the ankle
  // On the ground the foot rolls over heel, sole, then ball, while the ground moves back at exactly one stride per cycle.
  const stance = (u, soft = 1) => {
    const z = G.reach - G.stride * u, p = u < G.flat ? -G.strike * soft * (1 - u / G.flat) ** 2 : u > G.rise ? G.push * ((u - G.rise) / (G.off - G.rise)) ** 2 : 0, a = pivot(p, p < 0 ? D.heel : D.ball);
    return [a[0], z + a[1], p];
  };
  const cycle = step((u) => stance(u), (u) => stance(u - 1), G.off, 1, G.lift), wave = (ph) => { const a = 2 * TAU * (ph - PK); return Math.cos(a + G.float * Math.sin(a)); };
  // Hip height comes from the legs: what the reaching leg allows at contact, nearly full length when passing. In between the front knee gives.
  const c = stance(0), m = stance(PK), low = c[0] + Math.sqrt((L * .996) ** 2 - (c[1] - D.hipX * Math.sin(G.yaw)) ** 2), high = m[0] + Math.sqrt((L * G.knee) ** 2 - m[1] ** 2), amp = (high - low) / (1 - wave(0)), base = high - amp;
  return {
    G, pivot, stance,
    feet: (ph) => [ph, ph + .5].map((u, i) => { const f = cycle(u - Math.floor(u)), s = i ? -1 : 1; return { x: s * G.track, y: f[0], z: f[1], pitch: f[2], toe: f[3], yaw: s * G.toeOut + G.asym * .3 }; }),
    hips: (w) => ({ x: G.shift * osc(w - .12), y: base + amp * wave(w / TAU), z: .007 * Math.sin(2 * w), rx: G.lean * .4 + .010 * Math.sin(2 * w - .5), ry: -G.yaw * Math.cos(w), rz: G.roll * osc(w - .15, .16) }),
    /** Follow-through: each step throws the back of the coat outward a beat late, and the whole skirt sways behind the hips. */
    cloth(P, w) {
      const out = .5 + .5 * Math.cos(2 * w - 1.9), front = .5 + .5 * Math.cos(2 * w - 2.6), lag = G.sway * osc(w - 1.3, .12);
      for (const [S, s] of [['L', 1], ['R', -1]]) { P.rot('coatB' + S, G.fling * out, 0, lag * 1.1); P.rot('coat' + S, G.fling * .4 * out, 0, lag + s * G.fling * .25); P.rot('coatF' + S, -G.fling * .3 * front, 0, lag * .6); }
    },
    /** Every joint answers the one below it a little later: hips, spine, chest, neck, head, and out along the arms. */
    upper(P, w) {
      const roll = (l) => G.roll * osc(w - .15 - l, .16), sling = (l) => -G.sling * osc(w - .30 - l, .16), turn = (l) => Math.cos(w - l), nod = (l) => G.nod * Math.cos(2 * w - l), T = G.yaw + G.chest, drop = beat(w, .04);
      P.rot('spine', G.lean * .6 + G.curl * .35 + nod(.6) * .5, T * .42 * turn(.14), -roll(.10) * .72 + sling(0) * .3);
      P.rot('chest', G.curl * .65 + nod(1.0), T * .58 * turn(.32), -roll(.22) * .42 + sling(.16) * .7);
      P.rot('neck', -G.lean * .4 - G.curl * .25 + G.gaze * .4 - nod(1.25) * .6, -G.chest * .42 * turn(.50), roll(.34) * .08 - sling(.30) * .4 + G.tilt * .4);
      P.rot('head', -G.lean * .6 - G.curl * .75 + G.gaze * .6 - nod(1.6) * .7, -G.chest * .50 * turn(.66) + .012 * G.loose * turn(1.4), roll(.44) * .06 - sling(.42) * .4 + G.tilt * .6);
      for (const [p, s, u] of [['l', 1, w], ['r', -1, w + PI]]) {
        P.move(p + 'UpperArm', 0, G.hunch - G.drop * drop, 0);
        if (G.hold === 'pockets') { reach(P, D, s, [.185, .430 + .004 * drop, .070 + .008 * Math.cos(u - .5)], [.55, .10, -1], [-.45, -.85, .12], [-.85, .35, -.35]); continue; }
        if (G.hold === 'phone' && s < 0) { takeOut(P, D, reach(P, D, s, [.100, .290 + .007 * drop, .235], [.50, -1, -.35], [-.35, .45, .80], [0, .85, -.50])); continue; }
        if (G.hold === 'cold') { if (s < 0) reach(P, D, s, [.045, .135 + .004 * drop, .205], [.60, -1, .10], [-.45, .85, -.15], [0, .15, -1]); else reach(P, D, s, [.055, .300 + .005 * drop, .205], [.90, -.70, 0], [-.97, .08, -.22], [0, 0, -1]); continue; }
        // Loose arm: it hangs a moment in front, and elbow and wrist drag behind the shoulder, so the hand draws a flat eight.
        const k = 1 + s * G.asym, sw = (l) => { const x = u - l; return Math.cos(x + .15 * Math.sin(x)); };
        P.rot(p + 'UpperArm', G.arm * k * sw(.14) - .045, s * (-.05 + .06 * sw(.45)), s * (-G.tuck + .032 * sw(.60)));
        P.rot(p + 'ForeArm', -(G.elbow - s * G.asym * .4 - G.elbowSwing * sw(.66)), -s * (.10 - .05 * sw(.80)), 0);
        P.rot(p + 'Hand', .11 * G.loose * Math.sin(u - .55) - .05, 0, -s * (.05 + .03 * Math.cos(u - 1.0)));
      }
    },
  };
}
/** The walk itself. glance = [yaw, pitch]: the same steps with the attention somewhere else, to be blended in at the same phase. */
const walk = (D, g, glance = null) => (ph, P) => {
  const w = TAU * ph, feet = g.feet(ph); plant(P, D, room(D, g.hips(w), feet), feet); g.cloth(P, w); g.upper(P, w);
  if (!glance) return;
  const k = g.G.hold === 'phone' ? .6 : 1, y = glance[0] * k, x = glance[1], up = Math.max(0, g.G.gaze);
  P.rot('spine', 0, y * .08, 0); P.rot('chest', x * .12, y * .15, 0); P.rot('neck', x * .30 - up * .35, y * .29, 0); P.rot('head', x * .58 - up * .50, y * .48, -y * .05);
};

// Setting off and coming to rest. The body covers `dist` metres along `travel`, and each foot stays put until it is really lifted.
const PACE = 2.5; // walking speed x duration / distance, for both
const brake = (t) => ((PACE - 2) * t + 3 - 2 * PACE) * t * t + PACE * t; // full speed at 0, still at 1
const find = (f, v) => { let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (f(m) < v) a = m; else b = m; } return (a + b) / 2; };
const mixHips = (a, b, kx, ky, k) => ({ x: lerp(a.x, b.x, kx), y: lerp(a.y, b.y, ky), z: lerp(a.z, b.z, k), rx: lerp(a.rx, b.rx, k), ry: lerp(a.ry, b.ry, k), rz: lerp(a.rz, b.rz, k) });
/** Weight already on the left leg: the right foot takes a short first step, the left swings through and lands on phase 0 of the walk. */
function startWalk(D, g, Q) {
  const G = g.G, st = G.stride, lead = .11 * st, dist = lead + .5 * st, travel = (t) => dist * (1 - brake(1 - t)), zl = Q.left[1], zr = Q.right[1], rise = Math.max(G.rise, (G.reach - zl) / st + .02);
  const left = step((t) => { const u = (G.reach - zl + travel(t)) / st, p = u > rise ? G.push * ((u - rise) / (G.off - rise)) ** 2 : 0, a = g.pivot(p, D.ball); return [a[0], zl + a[1], p]; },
    (t) => { const z = travel(t), a = g.stance((z - dist) / st); return [a[0], a[1] + z, a[2]]; }, find(travel, (G.off - .03) * st - G.reach + zl), 1, G.lift);
  const right = step(() => [D.ankleY, zr, 0], (t) => { const z = travel(t), a = g.stance((z - lead) / st, .7); return [a[0], a[1] + z, a[2]]; }, .15, find(travel, lead), G.lift * .9, .14);
  return { dist, travel, pose(t, P) {
    const z = travel(t), w = TAU * (1 + (z - dist) / st), k = ss(.10, .92, t), S = standHips(D, Q, 0, 0, 0);
    const feet = [left(t), right(t)].map((f, i) => { const s = i ? -1 : 1, q = i ? Q.right : Q.left; return { x: lerp(q[0], s * G.track, f[4]), y: f[0], z: f[1] - z, pitch: f[2], toe: f[3], yaw: lerp(q[2], s * G.toeOut + G.asym * .3, f[4]) }; });
    plant(P, D, room(D, mixHips(S, g.hips(w), ss(.22, .75, t), ss(.06, .50, t), k), feet), feet);
    g.cloth(part(P, k), w); g.upper(part(P, k), w); standUpper(part(P, 1 - k), Q, 0, 0, S);
    const tip = ss(.02, .32, t) * ss(.95, .45, t); P.rot('spine', .030 * tip, 0, 0); P.rot('head', -.022 * tip, 0, 0); // the chest goes first, the eyes stay level
  } };
}
/** From phase .5: a shorter left step takes the weight, the right foot closes beside it, and the body settles. */
function stopWalk(D, g, Q) {
  const G = g.G, st = G.stride, zl = Q.left[1], zr = Q.right[1], dist = G.reach + .41 * st - zl, travel = (t) => dist * brake(t);
  const onto = (z, heel, t1, soft) => (t) => { const p = -heel * Math.max(0, 1 - (t - t1) / soft) ** 2, a = g.pivot(p, D.heel); return [a[0], dist + z + a[1], p]; };
  const carried = (u0) => (t) => { const z = travel(t), a = g.stance(u0 + z / st); return [a[0], a[1] + z, a[2]]; };
  const l1 = find(travel, .15 * G.reach + .41 * st), r0 = find(travel, .5 * st), r1 = r0 + .27;
  const left = step(carried(.5), onto(zl, G.strike * .6, l1, .10), find(travel, (G.off - .5) * st), l1, G.lift), right = step(carried(0), onto(zr, .12, r1, .08), r0, r1, G.lift * .65);
  return { dist, travel, pose(t, P) {
    const z = travel(t), w = TAU * (.5 + z / st), k = 1 - ss(.08, .90, t), S = standHips(D, Q, 0, 0, 0);
    const feet = [left(t), right(t)].map((f, i) => { const s = i ? -1 : 1, q = i ? Q.right : Q.left; return { x: lerp(s * G.track, q[0], f[4]), y: f[0], z: f[1] - z, pitch: f[2], toe: f[3], yaw: lerp(s * G.toeOut + G.asym * .3, q[2], f[4]) }; });
    plant(P, D, room(D, mixHips(S, g.hips(w), 1 - ss(.35, .86, t), 1 - ss(.25, .82, t), k), feet), feet);
    g.cloth(part(P, k), w); g.upper(part(P, k), w); standUpper(part(P, 1 - k), Q, 0, 0, S);
    const over = ss(.12, .40, t) * ss(.70, .42, t), back = ss(.48, .70, t) * ss(1, .74, t); P.rot('spine', .030 * over - .014 * back, 0, 0); P.rot('head', -.018 * over + .010 * back, 0, 0); // carried on, then back upright
  } };
}

/** Q may also hold sink (deeper knees), back and tip (pelvis back, and tipped forward). Standing with the weight on the left leg; over = 1 moves it onto the right. breath and sway are in radians, zero at the start of every standing clip, so all of them begin and end in one pose. */
function standHips(D, Q, breath, sway, over) {
  const w = Math.sin(sway);
  return { x: lerp(Q.shift, -Q.shift * 1.1, over) + .007 * w, y: D.ankleY + (D.hipY - D.ankleY) * .989 + .0012 * Math.sin(breath) - .032 * over * (1 - over) - (Q.sink || 0), z: .003 * Math.sin(sway * 2) - (Q.back || 0), rx: Q.tip || 0, ry: lerp(Q.turn, -Q.turn * .6, over), rz: Q.roll * (1 + .10 * w) * lerp(1, -.9, over) };
}
function standUpper(P, Q, breath, sway, R, arms = [1, 1]) {
  const b = Math.sin(breath), w = Math.sin(sway), r = R.rz, turn = R.ry;
  P.rot('spine', .012, -turn * .5, -r * .85); P.rot('chest', -.010 - .013 * b, -turn * .5, -r * .50); P.move('chest', 0, .0030 * b, .0016 * b);
  P.rot('neck', .02 + .006 * b, 0, r * .20); P.rot('head', -.02 + .006 * b, .02 * w, r * .15);
  for (const [p, s, k] of [['l', 1, arms[0]], ['r', -1, arms[1]]]) {
    P.rot(p + 'UpperArm', k * ((s > 0 ? .05 : -.03) + .008 * b), 0, k * (s * (-Q.tuck - .004 * b) + r * .15));
    P.rot(p + 'ForeArm', k * ((s > 0 ? -.17 : -.24) - .012 * w), -s * .12 * k, 0); P.rot(p + 'Hand', -.04 * k, 0, -s * .05 * k);
  }
}
function stance(P, D, Q, breath, sway, over = 0, arms = [1, 1]) {
  const feet = [Q.left, Q.right].map((f) => ({ x: f[0], y: D.ankleY, z: f[1], pitch: 0, toe: 0, yaw: f[2] })), R = room(D, standHips(D, Q, breath, sway, over), feet);
  plant(P, D, R, feet); standUpper(P, Q, breath, sway, R, arms);
}
const stand = (D, Q) => (ph, P) => stance(P, D, Q, TAU * ph * 2, TAU * ph);
/** The other leg takes over for a while. */
const waitShift = (D, Q) => (ph, P) => {
  const o = ss(.14, .33, ph) * ss(.94, .74, ph); stance(P, D, Q, TAU * ph * 2, TAU * ph, o);
  P.rot('head', .03 * o, -.10 * o * Math.sign(Q.look), 0); P.rot('neck', .02 * o, -.05 * o * Math.sign(Q.look), 0);
};
/** Left wrist up, a look at the watch, down again. The eyes arrive after the hand and leave before it. */
const waitWatch = (D, Q) => (ph, P) => {
  const h = ss(.10, .34, ph) * ss(.94, .68, ph), e = ss(.20, .38, ph) * ss(.80, .62, ph); stance(P, D, Q, TAU * ph * 2, TAU * ph, 0, [1 - h, 1]);
  reach(part(P, h), D, 1, [.075, .255, .255], [.90, -.60, -.10], [-.95, .12, -.22], [0, -.55, -.80]);
  P.rot('chest', .02 * e, .03 * e, 0); P.rot('neck', .15 * e, .06 * e, 0); P.rot('head', .25 * e, .12 * e, 0);
};
/** Up at the signal, then along the street for traffic. */
const waitLight = (D, Q) => (ph, P) => {
  const u = ss(.05, .19, ph) * ss(.52, .38, ph), a = ss(.42, .60, ph) * ss(.96, .80, ph), y = Q.look * .85 * a; stance(P, D, Q, TAU * ph * 2, TAU * ph);
  P.rot('spine', 0, y * .08, 0); P.rot('chest', -.02 * u + .02 * a, y * .18, 0); P.rot('neck', -.07 * u, y * .26, 0); P.rot('head', -.13 * u + .02 * a, y * .48, -.04 * a * Math.sign(y || 1));
};
/** Palms together against the cold, a few easy rubs, and down. */
const waitHands = (D, Q) => (ph, P) => {
  const h = ss(.06, .24, ph) * ss(.95, .76, ph), r = .022 * Math.sin(TAU * 11 * ph) * ss(.18, .30, ph) * ss(.80, .68, ph); stance(P, D, Q, TAU * ph * 2, TAU * ph, 0, [1 - h, 1 - h]);
  for (const s of [1, -1]) { reach(part(P, h), D, s, [.055, .300 - s * r * .4, .225 + s * r], [.80, -.80, -.20], [-.28, .45, .85], [-.95, 0, -.28]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .009 * h, 0); }
  P.rot('chest', .03 * h, 0, 0); P.rot('neck', .06 * h, 0, 0); P.rot('head', .07 * h, 0, 0);
};
/** From the standing pose: the eyes go first, chest follows; up to the signs, a slow drift along them, and back. */
const look = (D, Q) => (ph, P) => {
  stance(P, D, Q, TAU * ph * 3, TAU * ph);
  const h = ss(.05, .27, ph) * ss(.93, .70, ph), c = ss(.10, .36, ph) * ss(.97, .75, ph), drift = Math.sin((ph - .5) * TAU) * h, y = Q.look;
  P.rot('spine', -.02 * c, y * .15 * c, 0); P.rot('chest', -.05 * c, y * .24 * c, 0);
  P.rot('neck', -.11 * h, y * .22 * h, 0); P.rot('head', -.27 * h + .02 * drift, y * .39 * h + .09 * drift, -.05 * h * Math.sign(y));
  P.rot('lUpperArm', .03 * c, 0, 0); P.rot('rUpperArm', -.03 * c, 0, 0);
};

// ───────────────────────── actions ─────────────────────────
// Written for the same bones and solver. Loops close on themselves; the once-clips fire, hurt and fall start from aim / stand / stand.
/** Rises between a and b, stays, falls between c and d. */
const swell = (a, b, c, d) => (t) => ss(a, b, t) * ss(d, c, t);
const legSize = (D) => (D.hipY - D.ankleY) / .881; // 1 on the man
/** A firm stance of its own: feet [x, z, turn] in metres on the man. */
const braced = (D, Q, left, right, { sink = 0, back = 0, tip = 0 } = {}) => { const k = legSize(D), f = ([x, z, turn]) => [x * k, z * k, turn]; return { ...Q, shift: 0, roll: 0, turn: 0, left: f(left), right: f(right), sink: sink * k, back: back * k, tip }; };
/** Heel raised by angle p with the ball of the foot on the ground: [ankle height, ankle forward]. */
const onBall = (D, p) => [D.ankleY * Math.cos(p) + D.ball * Math.sin(p), D.ankleY * Math.sin(p) + D.ball * (1 - Math.cos(p))];

/** A real run: short contact under the body, both feet off the ground twice per cycle, heel folding up behind. */
const RUN = 3.065; // stride in leg lengths
function run(D) {
  const leg = D.hipY - D.ankleY, stride = RUN * leg, ahead = .306 * leg;
  const on = (u) => {
    const p = u < .04 ? -.10 * (1 - u / .04) ** 2 : u > .12 ? 1.10 * ((u - .12) / .16) ** 2 : 0, r = p < 0 ? D.heel : D.ball;
    return [D.ankleY * Math.cos(p) + r * Math.sin(p), ahead - stride * u + D.ankleY * Math.sin(p) + r * (1 - Math.cos(p)), p];
  };
  const cycle = step(on, (u) => on(u - 1), .28, 1, .34 * leg, .35);
  return (ph, P) => {
    const w = TAU * ph, feet = [ph, ph + .5].map((u, i) => { const f = cycle(u - Math.floor(u)), s = i ? -1 : 1; return { x: s * .040, y: f[0], z: f[1], pitch: f[2], toe: f[3], yaw: s * .05 }; });
    plant(P, D, { x: .010 * Math.sin(w + .6), y: D.ankleY + leg * (.932 + .030 * Math.cos(2 * TAU * (ph - .39))), z: 0, rx: .07, ry: -.15 * Math.cos(w - .15), rz: .035 * Math.sin(w + .6) }, feet);
    const nod = (l) => .020 * Math.cos(2 * w - l), turn = (l) => Math.cos(w - l);
    P.rot('spine', .075 + nod(1.2), .13 * turn(.25), -.022 * Math.sin(w + .4)); P.rot('chest', .055 + nod(1.6), .18 * turn(.40), -.016 * Math.sin(w + .2));
    P.rot('neck', -.085 - nod(1.9) * .8, -.07 * turn(.5), 0); P.rot('head', -.085 - nod(2.2) * .8, -.08 * turn(.6), .008 * Math.sin(w));
    for (const [p, s, u] of [['l', 1, w], ['r', -1, w + PI]]) {
      const c = (l) => Math.cos(u - l); P.move(p + 'UpperArm', 0, .006 + .006 * Math.cos(2 * w - 1), 0);
      P.rot(p + 'UpperArm', .12 + .70 * c(.12), -s * .08, s * (.10 + .04 * c(.5))); P.rot(p + 'ForeArm', -(1.42 - .26 * c(.45)), -s * .34, 0); P.rot(p + 'Hand', -.10 + .10 * c(.8), 0, -s * .06);
    }
    const out = .5 + .5 * Math.cos(2 * w - 1.9); for (const [S, s] of [['L', 1], ['R', -1]]) { P.rot('coatB' + S, .10 + .12 * out, 0, .03 * Math.sin(w - 1.2)); P.rot('coat' + S, .04, 0, s * (.03 + .03 * out)); }
  };
}

/** Both hands on something held out in front at eye line. kick 0..1 = recoil. */
function aimed(P, D, Q, breath, sway, kick = 0, brace = 0) {
  stance(P, D, braced(D, Q, [.115, .110, .06], [-.135, -.125, -.38], { sink: .045 + .006 * brace }), breath, sway, 0, [0, 0]);
  P.rot('spine', .060 - .030 * kick, 0, 0); P.rot('chest', -.045 - .055 * kick + .015 * brace, 0, 0); P.rot('neck', .015 + .02 * kick, 0, 0); P.rot('head', .035 - .025 * kick, 0, .045);
  reach(P, D, -1, [.022, .050 - .055 * kick + .008 * brace, .500 - .060 * kick], [.70, -1, -.10], [0, .42 * kick, 1], [-1, 0, 0]);
  reach(P, D, 1, [.030, .082 - .045 * kick + .008 * brace, .455 - .055 * kick], [.75, -1, -.10], [-.30, .10 + .32 * kick, 1], [-1, .12, 0]);
  for (const p of ['l', 'r']) P.move(p + 'UpperArm', 0, .006 + .006 * kick, -.010 * kick);
}
const aim = (D, Q) => (ph, P) => aimed(P, D, Q, TAU * ph * 2, TAU * ph);
/** From aim and back into aim: the grip tightens, the shot throws hands and shoulders back, the arms bring it down again. */
const fire = (D, Q) => (t, P) => aimed(P, D, Q, 0, 0, ss(.07, .17, t) * ss(1, .22, t), swell(0, .06, .08, .16)(t));

/** Struck from the front: shoulder thrown back, a step to catch the weight, a hand to the chest, upright again. */
const hurt = (D, Q) => (t, P) => {
  const k = legSize(D), jolt = swell(0, .11, .15, .48)(t), bow = swell(.10, .36, .52, .94)(t), out = ss(.08, .30, t) * ss(.97, .64, t), h = swell(.12, .36, .62, .93)(t);
  const up = Math.sin(PI * clamp((t - .08) / .22)) + .8 * Math.sin(PI * clamp((t - .64) / .33)), S = standHips(D, Q, 0, 0, 0);
  const feet = [{ x: Q.left[0], y: D.ankleY, z: Q.left[1], pitch: 0, toe: 0, yaw: Q.left[2] }, { x: Q.right[0] - .03 * k * out, y: D.ankleY + .045 * k * up, z: Q.right[1] - .22 * k * out, pitch: .22 * up, toe: 0, yaw: Q.right[2] }];
  S.x -= .035 * k * out; S.y -= .040 * k * bow; S.z -= .095 * k * out; S.rx -= .07 * jolt - .05 * bow; S.ry -= .12 * jolt;
  plant(P, D, room(D, S, feet), feet); standUpper(P, Q, 0, 0, S, [1 - h, 1]);
  P.rot('spine', -.15 * jolt + .13 * bow, -.08 * jolt, 0); P.rot('chest', -.13 * jolt + .15 * bow, -.20 * jolt, -.05 * bow); P.rot('neck', .16 * jolt + .05 * bow, .10 * jolt, 0); P.rot('head', .13 * jolt + .08 * bow, .10 * jolt, .05 * bow);
  reach(part(P, h), D, 1, [-.055, .135, .195], [.90, -.60, .15], [-.90, .30, -.20], [0, 0, -1]);
  P.rot('rUpperArm', -.50 * jolt + .10 * bow, 0, -.45 * jolt); P.rot('rForeArm', -.55 * jolt - .15 * bow, 0, 0); P.rot('lUpperArm', -.30 * jolt * (1 - h), 0, .30 * jolt * (1 - h));
};

/** Collapse: a half step back, the knees go, down on the seat, then the back, arms last. Nothing bounces more than a body does. */
function fall(D, Q) {
  const k = legSize(D), one = (rows) => { const c = curve(rows); return (t) => c(t)[0]; };
  const down = one([[0, 0], [.08, .015], [.24, .15], [.40, .60], [.50, .95], [.56, 1], [.64, .985], [.72, 1], [1, 1]]), back = one([[0, 0], [.10, -.03], [.24, -.10], [.40, -.27], [.52, -.41], [.60, -.44], [1, -.45]]);
  const tip = one([[0, 0], [.10, -.09], [.24, -.10], [.40, -.20], [.54, -.42], [.64, -.98], [.73, -1.50], [.79, -1.46], [.86, -1.51], [1, -1.51]]), curl = one([[0, 0], [.10, -.13], [.25, .10], [.44, .30], [.58, .32], [.73, .02], [.80, -.05], [1, -.03]]);
  const nod = one([[0, 0], [.10, .10], [.26, .10], [.48, .28], [.66, .30], [.76, -.10], [.81, -.19], [.88, -.13], [1, -.15]]), swing = one([[0, 0], [.12, -.35], [.30, -.75], [.50, -.95], [.66, -.55], [.80, .34], [.87, .24], [1, .36]]);
  const open = one([[0, 0], [.12, .22], [.30, .45], [.50, .65], [.70, .92], [.82, 1], [1, .95]]), bend = one([[0, 0], [.20, -.60], [.50, -.90], [.70, -.45], [.82, -.04], [.89, -.18], [1, -.03]]);
  const slide = one([[0, 0], [.44, 0], [.58, .10], [.76, .39], [.84, .43], [1, .43]]), toes = one([[0, 0], [.46, 0], [.62, -.35], [.80, -1.18], [.87, -1.08], [1, -1.12]]), S = standHips(D, Q, 0, 0, 0);
  return (t, P) => {
    const d = down(t), q = ss(.05, .60, t), a = ss(0, .22, t), r = Math.max(0, t - .02), stepBack = ss(.07, .22, t), up = Math.sin(PI * clamp((t - .07) / .15));
    const feet = [
      { x: lerp(Q.left[0], .125 * k, q), y: D.ankleY + .020 * k * swell(.46, .60, .66, .78)(t), z: Q.left[1] + k * slide(t), pitch: toes(t), toe: 0, yaw: lerp(Q.left[2], .35, q) },
      { x: lerp(Q.right[0], -.165 * k, q), y: D.ankleY + k * (.045 * up + .020 * swell(.48, .62, .68, .80)(t)), z: Q.right[1] - .13 * k * stepBack + .98 * k * slide(r), pitch: .20 * up + toes(r), toe: 0, yaw: lerp(Q.right[2], -.45, q) },
    ];
    plant(P, D, { x: lerp(S.x, 0, q), y: lerp(S.y, .155, d), z: S.z + k * back(t), rx: tip(t), ry: lerp(S.ry, .10, q), rz: lerp(S.rz, .04, q) }, feet);
    standUpper(part(P, 1 - a), Q, 0, 0, S);
    P.rot('spine', curl(t), 0, .03 * q); P.rot('chest', curl(t - .02) * .8, -.10 * q, .03 * q); P.rot('neck', nod(t), 0, 0); P.rot('head', nod(t - .02), .22 * ss(.70, .95, t), 0);
    for (const [p, s, l, m] of [['l', 1, 0, .80], ['r', -1, .03, 1.12]]) { P.rot(p + 'UpperArm', swing(t - l), 0, s * open(t - l) * m); P.rot(p + 'ForeArm', bend(t - l * 1.5), -s * .20 * q, 0); P.rot(p + 'Hand', -.10 * q, 0, 0); }
  };
}
/** The end of the fall, held. */
const dead = (D, Q) => { const f = fall(D, Q); return (ph, P) => f(1, P); };

/** Down on the haunches, arms over the head, one careful look up. */
const cower = (D, Q) => (ph, P) => {
  const w = TAU * ph, peek = swell(.52, .64, .74, .88)(ph), shy = .006 * Math.sin(6 * w);
  stance(P, D, braced(D, Q, [.125, .070, .22], [-.135, -.090, -.34], { sink: .37 + .012 * Math.sin(w), back: .085, tip: .28 }), 2 * w, w, 0, [0, 0]);
  P.rot('spine', .36 - .04 * peek, .04 * Math.sin(w), 0); P.rot('chest', .25 - .05 * peek + shy, 0, 0); P.rot('neck', .16 - .22 * peek, 0, 0); P.rot('head', .24 - .30 * peek, -.16 * peek, 0);
  for (const s of [1, -1]) { reach(P, D, s, [.112, -.205 + .05 * peek + shy, .055], [.75, -.15, 1], [-.55, .80, -.05], [-.80, -.55, 0]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .020, .006); }
};

/** A call: phone at the right ear, the left hand talking along now and then, weight changing legs. */
const phone = (D, Q) => (ph, P) => {
  const w = TAU * ph, o = swell(.30, .46, .74, .92)(ph), g = Math.max(swell(.08, .16, .24, .33)(ph), .8 * swell(.52, .60, .67, .77)(ph)), beatOf = .5 - .5 * Math.cos(w * 8), yes = .035 * Math.sin(w * 4) * swell(.36, .42, .48, .54)(ph);
  stance(P, D, Q, 2 * w, w, o, [1 - g, 0]);
  reach(P, D, -1, [.112, -.098, .050], [.85, -1, .30], [-.10, .95, -.10], [-1, 0, -.05]); P.move('rUpperArm', 0, .010, 0);
  reach(part(P, g), D, 1, [.150, .270 - .025 * beatOf, .255], [.60, -1, -.30], [-.15, .20, 1], [-.35, .90, 0]);
  P.rot('chest', .03, .05 * Math.sin(w), 0); P.rot('neck', .05 + yes, .08 * Math.sin(w), .035); P.rot('head', .06 + yes, .14 * Math.sin(w), .055);
};

/** The right arm goes out from the shoulder and insists; weight and eyes go with it. */
const point = (D, Q) => (ph, P) => {
  const w = TAU * ph, jab = swell(.10, .20, .24, .40)(ph) + .7 * swell(.42, .51, .55, .70)(ph);
  stance(P, D, braced(D, Q, [.095, .120, .06], [-.125, -.110, -.42], { sink: .018 + .006 * jab, back: -.022 - .012 * jab }), 2 * w, w, 0, [.8, 0]);
  P.rot('spine', .035 + .020 * jab, .06, 0); P.rot('chest', -.020 + .015 * jab, .14 + .03 * jab, .02); P.rot('neck', -.02, -.08, 0); P.rot('head', .01 - .02 * jab, -.12, 0);
  reach(P, D, -1, [.075, .035 - .012 * jab, .500 + .030 * jab], [.80, -.70, 0], [-.22, .02, 1], [-.75, -.65, 0]); P.move('rUpperArm', 0, .008, .012 + .010 * jab); P.rot('lForeArm', -.18, 0, 0);
};

/** Open palms beside the head, elbows low, shoulders drawn up. */
const handsUp = (D, Q) => (ph, P) => {
  const w = TAU * ph, b = Math.sin(2 * w), glance = .16 * Math.sin(w);
  stance(P, D, braced(D, Q, [.095, .010, .12], [-.115, -.045, -.22], { sink: .012 }), 2 * w, w, 0, [0, 0]);
  P.rot('spine', -.02, 0, 0); P.rot('chest', -.03, glance * .15, 0); P.rot('neck', .03, glance * .35, 0); P.rot('head', .02, glance * .6, 0);
  for (const s of [1, -1]) { reach(P, D, s, [.300, -.235 - .006 * b - s * .010 * Math.sin(w), .110], [1, -.80, -.25], [.06, 1, .10], [0, -.05, 1]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .020, 0); }
};

/** Two fists on somebody's sleeves: the body hangs back and pulls, then gathers itself for the next one. */
const grab = (D, Q) => (ph, P) => {
  const w = TAU * ph, tug = swell(.08, .36, .50, .94)(ph), side = .5 * Math.sin(w);
  stance(P, D, braced(D, Q, [.120, .150, .10], [-.140, -.150, -.42], { sink: .055 + .035 * tug, back: .010 + .055 * tug, tip: .03 }), w, w, 0, [0, 0]);
  P.rot('spine', .11 - .17 * tug, .05 * side, 0); P.rot('chest', .05 - .06 * tug, .10 * side, .03 * side); P.rot('neck', -.05 + .09 * tug, 0, 0); P.rot('head', -.03 + .10 * tug, -.08 * side, 0);
  for (const s of [1, -1]) { reach(P, D, s, [.130, .085 - .010 * tug, .435 - .085 * tug + s * .018 * side], [1, -.55, -.10], [-.25, -.05, 1], [-.95, -.30, 0]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .008, .012 - .014 * tug); }
};

/** An argument with somebody in front: the right hand counts points, both hands ask why, a shake of the head, and again. */
const argue = (D, Q) => (ph, P) => {
  const w = TAU * ph, both = swell(.46, .54, .68, .78)(ph), right = swell(.03, .11, .38, .48)(ph) * (1 - both), chop = Math.sin(PI * clamp((ph - .11) / .27) * 3) ** 2, o = swell(.40, .52, .84, .98)(ph), no = .10 * Math.sin(w * 6) * swell(.70, .76, .86, .94)(ph), lean = right * (.5 + .5 * chop);
  stance(P, D, Q, 2 * w, w, o, [1 - both, 1 - both - right]);
  P.rot('spine', .05 * lean - .03 * both, .02 * lean, 0); P.rot('chest', .05 * lean - .05 * both, .07 * lean, 0); P.rot('neck', .02 * lean - .02 * both, no * .4, .02 * both); P.rot('head', .05 * lean * chop - .02 * both, no, .05 * both);
  reach(part(P, right), D, -1, [.110, .205 + .045 * chop, .330 + .035 * chop], [.60, -1, -.30], [-.15, .25 - .35 * chop, 1], [-1, .15, 0]);
  if (both > 0) for (const s of [1, -1]) { reach(part(P, both), D, s, [.300, .235, .270], [.40, -1, -.40], [.35, .15, 1], [-.20, 1, -.10]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .016 * both, 0); }
};

/** Easy two-step to street music: weight side to side, the free foot drawn in, a bounce on every beat. */
const dance = (D, Q) => (ph, P) => {
  const k = legSize(D), w = TAU * ph, bounce = .5 - .5 * Math.cos(4 * w), R = { x: .058 * k * osc(w), y: D.ankleY + (D.hipY - D.ankleY) * .978 - .022 * k * bounce, z: 0, rx: .03, ry: .09 * Math.sin(w - .3), rz: .050 * osc(w - .1) };
  const feet = [1, -1].map((s) => { const p0 = s > 0 ? .5 : 0, i = swell(.02 + p0, .20 + p0, .28 + p0, .47 + p0)(ph), p = .42 * i, a = onBall(D, p); return { x: s * k * (.135 - .080 * i), y: a[0] + .026 * k * (bell(ph - p0 - .11, .055) + bell(ph - p0 - .375, .055)), z: s * .015 * k + a[1], pitch: p, toe: p, yaw: s * .18 }; });
  plant(P, D, room(D, R, feet), feet);
  P.rot('spine', .04 + .020 * Math.cos(4 * w - .5), .06 * Math.sin(w - .6), -R.rz * .9); P.rot('chest', .01 + .020 * Math.cos(4 * w - .9), .13 * Math.sin(w - .8), -.045 * osc(w - .5)); P.rot('neck', .02 * Math.cos(4 * w - 1.3), -.06 * Math.sin(w - .9), .02 * osc(w - .7)); P.rot('head', .02 + .035 * Math.cos(4 * w - 1.6), -.09 * Math.sin(w - 1), .025 * osc(w - .9));
  for (const [p, s] of [['l', 1], ['r', -1]]) { const x = Math.sin(w - .5 + (s > 0 ? 0 : PI)); P.rot(p + 'UpperArm', -.22 + .26 * x, 0, s * (.17 + .04 * bounce)); P.rot(p + 'ForeArm', -1.10 - .28 * Math.sin(w - .9 + (s > 0 ? 0 : PI)), -s * .28, 0); P.rot(p + 'Hand', .08 * Math.cos(4 * w - 1.2), 0, -s * .08); P.move(p + 'UpperArm', 0, .008 * bounce, 0); }
};

/** On the ground, back to a wall, knees drawn up, forearms on the knees. The seat is at the origin's height; the back is about .3 m behind it. */
const sit = (D, Q) => (ph, P) => {
  const k = legSize(D), w = TAU * ph, b = Math.sin(2 * w), y = .55 * swell(.30, .42, .62, .76)(ph);
  plant(P, D, { x: 0, y: .165, z: -.15 * k, rx: -.10, ry: 0, rz: 0 }, [1, -1].map((s) => ({ x: s * .135 * k, y: D.ankleY, z: (s > 0 ? .34 : .30) * k, pitch: 0, toe: 0, yaw: s * .16 })));
  P.rot('spine', .20, 0, 0); P.rot('chest', .12 - .014 * b, y * .12, 0); P.rot('neck', .10 - .10 * Math.abs(y) + .006 * b, y * .34, 0); P.rot('head', .10 - .16 * Math.abs(y), y * .54, .03);
  reach(P, D, 1, [.150, .055 + .004 * b, .320], [1, -.45, -.10], [-.35, -.70, .60], [-.15, -.60, -.75]); reach(P, D, -1, [.140, .075 + .004 * b, .300], [1, -.45, -.10], [-.50, -.55, .60], [-.15, -.65, -.70]);
};

/** Filming with both hands at eye height, a slow pan and a small adjustment. */
const film = (D, Q) => (ph, P) => {
  const w = TAU * ph, pan = Math.sin(w), fix = swell(.60, .66, .70, .78)(ph);
  stance(P, D, Q, 2 * w, w, 0, [0, 0]);
  P.rot('spine', -.02, .05 * pan, 0); P.rot('chest', -.03, .11 * pan, 0); P.rot('neck', .02, .02 * pan, 0); P.rot('head', .01 + .05 * fix, .03 * pan, .03 * fix);
  reach(P, D, -1, [.055, -.045, .330], [.80, -1, -.10], [-.30, .92, .20], [-.80, -.10, -.45]); reach(P, D, 1, [.060 + .025 * fix, -.025 + .02 * fix, .330 - .02 * fix], [.80, -1, -.10], [-.30, .92, .20], [-.80, -.10, -.45]);
};

const ACTIONS = [ // [name, frames, seconds, pose, once]
  ['aim', 48, 4.4, aim], ['fire', 26, .55, fire, true], ['hurt', 32, 1.05, hurt, true], ['fall', 52, 1.55, fall, true], ['dead', 4, 6, dead], ['cower', 52, 3.6, cower], ['phone', 64, 6.4, phone], ['point', 44, 2.8, point],
  ['handsUp', 40, 4.2, handsUp], ['grab', 40, 1.9, grab], ['argue', 76, 5.2, argue], ['dance', 60, 2.3, dance], ['sit', 44, 7.5, sit], ['film', 44, 7.0, film],
];

// He walks with his weight, shoulders rolling, head a little down. She walks upright with a crisp heel, and coat and hair follow.
// curl rounds the back, gaze tips the face down, hunch lifts the shoulders, drop is how far they settle on each step, float > 0 dwells low (heavy)
// and < 0 dwells high (light), knee is leg length when passing, loose the slack in wrist and head, asym and tilt the small habits that make left and right differ.
const MAN_WALK = { dur: 1.10, stride: 1.46, reach: .390, off: .585, flat: .11, rise: .38, strike: .34, push: .92, lift: .056, track: .066, toeOut: .11, yaw: .095, chest: .085, roll: .048, shift: .030, lean: .050, curl: 0, gaze: .030, hunch: 0, arm: .33, elbow: .27, elbowSwing: .16, tuck: .050, nod: .016, sling: .030, fling: .030, sway: .016, knee: .992, float: -.05, drop: .006, loose: 1, asym: .07, tilt: .010, hold: null };
const WOMAN_WALK = { dur: 1.00, stride: 1.36, reach: .360, off: .575, flat: .085, rise: .37, strike: .33, push: .96, lift: .056, track: .036, toeOut: .05, yaw: .125, chest: .080, roll: .060, shift: .023, lean: .026, curl: 0, gaze: -.012, hunch: 0, arm: .38, elbow: .34, elbowSwing: .20, tuck: .050, nod: .010, sling: .008, fling: .052, sway: .028, knee: .992, float: -.04, drop: .004, loose: 1.1, asym: -.06, tilt: -.012, hold: null };
/** Nine moods from one person's own walk: k = stride, d = cycle time, the rest is posture and habit. */
function moods(G) {
  const m = (k, d, o) => ({ ...G, stride: G.stride * k, reach: G.reach * k, dur: G.dur * d, ...o });
  return {
    walk: G,
    walkEasy: m(.90, 1.10, { lean: G.lean - .030, gaze: G.gaze - .020, roll: G.roll * 1.12, shift: G.shift * 1.15, arm: G.arm * .86, elbow: G.elbow * .74, elbowSwing: G.elbowSwing * .8, strike: G.strike * .85, push: G.push * .90, float: -.08, loose: 1.4 }),
    walkBrisk: m(1.09, .93, { lean: G.lean + .030, gaze: G.gaze + .010, yaw: G.yaw * 1.1, chest: G.chest * 1.1, shift: G.shift * .82, arm: G.arm * 1.22, elbow: G.elbow + .16, elbowSwing: G.elbowSwing * 1.1, push: G.push * 1.04, nod: G.nod * 1.1, fling: G.fling * 1.4, loose: .8 }),
    walkHeavy: m(.84, 1.06, { lean: G.lean + .035, curl: .10, gaze: G.gaze + .10, hunch: -.006, yaw: G.yaw * .85, roll: G.roll * 1.05, shift: G.shift * 1.25, arm: G.arm * .52, elbow: G.elbow * .70, elbowSwing: G.elbowSwing * .6, strike: G.strike * .66, push: G.push * .76, lift: G.lift * .84, sway: G.sway * 1.2, knee: .983, float: .12, drop: .011, loose: 1.5 }),
    walkProud: m(1.03, 1.04, { lean: -.012, curl: -.055, gaze: G.gaze - .025, chest: G.chest * 1.1, sling: G.sling + .008, tuck: G.tuck - .012, float: -.10, loose: .9 }),
    walkPockets: m(.92, 1.04, { hold: 'pockets', curl: .045, gaze: G.gaze + .10, hunch: .008, chest: G.chest * .55, sling: G.sling + .012, shift: G.shift * 1.1 }),
    walkPhone: m(.80, 1.02, { hold: 'phone', lean: G.lean - .020, curl: .06, gaze: .50, chest: G.chest * .45, arm: G.arm * .55, strike: G.strike * .72, push: G.push * .78, lift: G.lift * .85 }),
    walkLight: m(.975, .93, { lean: G.lean - .025, gaze: G.gaze - .045, roll: G.roll * 1.08, arm: G.arm * 1.15, elbow: G.elbow + .04, elbowSwing: G.elbowSwing * 1.2, push: G.push * 1.05, lift: G.lift * 1.15, nod: G.nod * 1.2, fling: G.fling * 1.3, knee: .995, float: -.22, drop: .003, loose: 1.25 }),
    walkCold: m(.92, .91, { hold: 'cold', lean: G.lean + .030, curl: .085, gaze: G.gaze + .08, hunch: .016, chest: G.chest * .4, shift: G.shift * .8, roll: G.roll * .85, track: G.track * .85 }),
  };
}
const MAN_STAND = { shift: .030, roll: .042, turn: -.05, left: [.086, -.018, .12], right: [-.128, .048, -.32], tuck: .040, look: .72 };
const WOMAN_STAND = { shift: .034, roll: .066, turn: .06, left: [.066, -.012, .08], right: [-.104, .062, -.28], tuck: .040, look: -.70 };

/**
 * Clips of one person. For every mood NAME (walk, walkEasy, ...): NAME, the glances NAME + L / R / Up (same steps, so blend them at the same phase),
 * and the once-clips startNAME (standing -> phase 0) and stopNAME (phase .5 -> standing). While those two play, the body must move by travel(phase) metres.
 * Standing clips all begin and end in the same pose with the same feet, so they can follow each other without a blend.
 */
function clipsOf(D, G0, Q, tempo) {
  const clips = {};
  for (const [name, G] of Object.entries(moods(G0))) {
    const g = gait(D, G), Name = name[0].toUpperCase() + name.slice(1), time = { dur: G.dur, stride: G.stride }, speed = G.stride / G.dur, a = startWalk(D, g, Q), b = stopWalk(D, g, Q);
    clips[name] = { frames: 48, ...time, pose: walk(D, g) };
    clips[name + 'L'] = { frames: 32, ...time, pose: walk(D, g, [.62, -.04]) };
    clips[name + 'R'] = { frames: 32, ...time, pose: walk(D, g, [-.62, -.04]) };
    clips[name + 'Up'] = { frames: 32, ...time, pose: walk(D, g, [.14, -.40]) };
    clips['start' + Name] = { frames: 40, once: true, dur: PACE * a.dist / speed, pace: PACE, ...a };
    clips['stop' + Name] = { frames: 44, once: true, dur: PACE * b.dist / speed, pace: PACE, ...b };
  }
  for (const [name, frames, dur, make] of [['stand', 48, 6.2, stand], ['look', 64, 8.2, look], ['waitShift', 48, 7.4, waitShift], ['waitWatch', 64, 5.6, waitWatch], ['waitLight', 56, 6.6, waitLight], ['waitHands', 96, 6.4, waitHands]]) clips[name] = { frames, dur: dur * tempo, pose: make(D, Q) };
  clips.run = { frames: 40, dur: .68 * tempo, stride: RUN * (D.hipY - D.ankleY), pose: run(D) };
  for (const [name, frames, dur, make, once] of ACTIONS) clips[name] = { frames, dur, pose: make(D, Q), ...(once && { once: true }) };
  return clips;
}

export const PEOPLE = {
  man: { bones: MAN_POSED.bones, build: buildMan, stride: MAN_WALK.stride, clips: clipsOf(MAN_POSED, MAN_WALK, MAN_STAND, 1) },
  woman: { bones: WOMAN_POSED.bones, build: buildWoman, stride: WOMAN_WALK.stride, clips: clipsOf(WOMAN_POSED, WOMAN_WALK, WOMAN_STAND, .94) },
};
// The workshop, for game/escorts.js: same figures and solver, another set of clips.
export { MAN, WOMAN, MAN_POSED, WOMAN_POSED, MAN_WALK, WOMAN_WALK, buildMan, buildWoman, headFor, frontOf, patch, curve, gait, standHips, standUpper, stance, plant, reach, room, part };
