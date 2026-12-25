// THE CAST. Two pedestrians, modelled and animated in code, and every way they can be dressed. A little over seven heads tall, with soft
// shoulders, rounded limbs, hands and faces from anatomy.js. Model space: soles on y = 0, facing +z, +x is their left.
import * as THREE from 'three';
import { PAL } from './style.js';
import { Builder, ring, mix } from './kit.js';
import { buildHand, HAND, features, face as faceOf, faceRows, browLine } from './anatomy.js';
import { moves } from './moves.js';
import { wear } from './wear.js';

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
// Head units are metres on a head with the chin at 0 and the skull top at .2355. The clay of the face is features() in anatomy.js.
const ZC = -.012, EYE = [.0315, .1172];
const LID = .0128, LID_BACK = -.010; // the upper lids are modelled drawn up by LID and tucked under the brow by LID_BACK: open eyes need no clip at all

function headPoint(a, yF, yB, w, zf, zb, pw) {
  const c = Math.cos(a), s = Math.sin(a), e = 2 / pw;
  return [spow(c, e) * w, yB + (yF - yB) * (1 + s) / 2, ZC + (s > 0 ? s ** e * (zf - ZC) : -((-s) ** e) * (ZC - zb))];
}
function headForm(K, F) {
  const k = curve(K);
  return (a, v) => { const [yB, w, zf, zb, pw] = k(v), p = headPoint(a, v, yB, w, zf, zb, pw), s = Math.sin(a); if (s > 0) p[2] += features(Math.abs(p[0]), v, F) * Math.min(1, s * 3); return p; };
}
const HEAD_ROWS = [
  [0, .007, .016, .025, .0325, .0385, .0425, .0455, .0490, .0535, .060, .0660, .0695, .0735, .0785, .086, .095, .104, .112, .1190, .1265, .1345, .143, .158, .182, .210, .230],
  [0, .024, .0400, .0500, .072, .100, .1340, .170, .210, .231],
];

/** The head, its ears, eyes, lids, brows and mouth. W gives eyes and lids their own bones. */
function buildHead(b, H, lod, W) {
  const { form, F, tone } = H, base = b.skin, vs = HEAD_ROWS[lod], n = lod ? 10 : 30, A = [];
  for (let j = 0; j < n; j++) { const t = j / n * TAU; A.push(t + (lod ? .5 : .66) * Math.cos(t)); } // points crowd toward the face
  const under = [[.026, .080, .030, .030, -.045], [.006, .062, .042, .066, -.056]].slice(lod);
  const rings = under.map((u) => A.map((a) => headPoint(a, ...u, 1.8)));
  for (const v of vs) rings.push(A.map((a) => form(a, v)));
  const shade = mix(tone.skin, PAL.umber, .14);
  b.paint(tone.skin).loft(rings, { colorAt: (i, j) => {
    if (i < under.length) return shade;
    const v = vs[i - under.length], p = rings[i][j], x = Math.abs(p[0]); if (Math.sin(A[j]) < 0) return null;
    if (lod) { const lip = ss(F.lipW + .003, F.lipW - .005, x) * ss(.0350, .0385, v) * ss(.0545, .0500, v); if (lip > .05) return mix(tone.skin, tone.lip, lip); }
    const nostril = lod ? 0 : bell(x - .0068 * F.noseW, .0036) * bell(v - .0690, .0024); if (nostril > .15) return mix(tone.skin, PAL.umber, .55 * nostril);
    const eye = bell(x - .031, .019) * bell(v - .1185, .012), warm = Math.min(1, bell(x - .044, .019) * bell(v - .085, .017) + .7 * bell(x, .012) * bell(v - .076, .011));
    const beard = tone.beard * ss(.066, .044, v) * ss(-.02, .02, p[2]);
    let c = tone.skin;
    if (warm > .06) c = mix(c, PAL.rust, .20 * warm);
    if (eye > .08) c = mix(c, PAL.umber, tone.socket * eye);
    if (beard > .01) c = mix(c, PAL.umber, beard);
    return c;
  } });

  const face = frontOf(form), Y = H.eye, [ex, ey] = EYE;
  // Lid lines: k = +up for the upper one, -down for the lower.
  const lidY = (u, k) => { const c = clamp((u - ex) / Y.w, -1, 1); return ey + c * Y.tilt + k * Math.sqrt(1 - c * c) ** 1.15; };
  const ball = (u, v) => { const p = face(u, v), du = (u - ex) / Y.w, dv = (v - ey) / (v > ey ? Y.up : Y.down); return [p[0], p[1], p[2] + .0014 + .0030 * Math.max(0, 1 - du * du - dv * dv)]; };
  const line = (surf, m, span, vAt, lift) => Array.from({ length: m }, (_, i) => { const u = ex + Y.w * lerp(span[0], span[1], i / (m - 1)), p = surf(u, vAt(u)); return [p[0], p[1], p[2] + lift]; });
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const m = lod ? 6 : 12, eye = Array.from({ length: m }, (_, i) => { const t = i / m * TAU, u = ex + Math.cos(t) * Y.w; return [u, lidY(u, Math.sin(t) >= 0 ? Y.up : -Y.down)]; }), up = s * H.asym * .5;
    const brow = H.brow.map(([u, v]) => [u, v + up]);
    b.paint(tone.brow); patch(b, face, lod ? [brow[0], brow[2], brow[3], brow[5], brow[7]] : brow, { off: .0024, th: .006, bevel: lod ? 0 : .0008, flat: true });
    if (lod) { b.paint(mix(PAL.ink, PAL.umber, .45), { gloss: .25 }); patch(b, face, eye, { off: .003, th: .005, bevel: 0, puff: .0028, flat: true }); }
    else {
      const disc = (r, k, y = 0, x = 0) => Array.from({ length: k }, (_, i) => { const t = (i + .5) / k * TAU, u = ex + x + Math.cos(t) * r; return [u, clamp(ey + y + Math.sin(t) * r, lidY(u, -Y.down) + .0002, lidY(u, Y.up))]; });
      b.paint(mix(PAL.bone, tone.skin, .46), { k: .98 }); patch(b, ball, eye, { off: 0, th: .006, bevel: 0, inner: [.62], flat: true });
      b.skin = W.eye(s); // iris, pupil and the light in them move together
      b.paint(tone.iris, { gloss: .10 }); patch(b, ball, disc(Y.iris, 12, .0007), { off: .0008, th: .0022, bevel: 0, flat: true, c: [ex, ey + .0006], puff: .0004 });
      b.paint(mix(PAL.ink, tone.iris, .12), { gloss: .15 }); patch(b, ball, disc(Y.iris * .46, 8, .0006), { off: .0015, th: .0010, bevel: 0, flat: true, c: [ex, ey + .0006] });
      b.paint(PAL.white, { glow: .18 }); patch(b, ball, disc(.0011, 5, .0024, s * .0019), { off: .0021, th: .0008, bevel: 0, flat: true });
      // The lid, waiting under the brow.
      b.skin = W.lid(s);
      b.at({ y: LID, z: LID_BACK }, () => {
        const rim = Array.from({ length: 12 }, (_, i) => { const t = i / 12 * TAU, u = ex + Math.cos(t) * Y.w * 1.04; return [u, Math.sin(t) >= 0 ? lidY(u, Y.up) + .0005 : lidY(u, -Y.down) - .0003]; });
        b.paint(mix(tone.skin, PAL.umber, .12)); patch(b, ball, rim, { off: .0028, th: .004, bevel: 0, inner: [.55], flat: true });
        b.paint(tone.lash).tube(line(ball, 5, [-.92, 1.0], (u) => lidY(u, -Y.down), .0028), taper([.0004, .0009, .0011, .0010, .0005]), 3);
      });
      b.skin = base;
      // A thin line of lashes above, and the soft fold over it. Nothing is drawn below the eye except on the tired and the old.
      b.paint(tone.lash).tube(line(ball, 7, [-1.0, Y.wing], (u) => lidY(u, Y.up) + Math.max(0, (u - ex) / Y.w - 1) * .010, .0008), taper([.0004, .0007, .0009, .0011, .0012, .0010, .0004].map((r) => r * Y.lash)), 4);
      b.paint(tone.lid).tube(line(face, 5, [-.78, .95], (u) => lidY(u, Y.up) + .0036, .0004), taper([.0004, .0008, .0010, .0008, .0004]), 3);
      if (Y.bag) b.paint(mix(tone.skin, PAL.umber, .15)).tube(line(face, 5, [-.65, .70], (u) => lidY(u, -Y.down) - .0048, .0001), taper([.0004, .0008, .0010, .0008, .0004]), 3);
    }
    if (H.ears) { // here +x runs to the back of the head
      const p = form(-.12, .107), { s: size = 1, out = 0 } = H.ear || {};
      b.at({ x: p[0] - .0030, y: .1070, z: -.0170, ry: HALF - .34 - out, rx: -.08, s: size }, () => {
        const k = lod ? 5 : 10, lay = lod ? [[.7, -.010], [1, .008]] : [[.62, -.013], [.96, .001], [1, .007], [.84, .0095], [.62, .0040], [.25, .0015]];
        const rim = (t, q, z) => { const S = Math.sin(t); return [Math.cos(t) * .0165 * q * (1 + .22 * S), S * .0300 * q, z]; };
        b.paint(mix(tone.skin, PAL.rust, .06)).loft(lay.map(([q, z]) => Array.from({ length: k }, (_, i) => rim(i / k * TAU, q, z))), { capStart: false, colorAt: (i) => (i >= 4 ? shade : null) });
        if (!lod) {
          b.tube(Array.from({ length: 7 }, (_, i) => rim(lerp(3.45, -1.05, i / 6), .93, .0092)), taper([.0014, .0025, .0027, .0027, .0025, .0022, .0014]), 4); // outer rim
          b.tube(Array.from({ length: 4 }, (_, i) => rim(lerp(1.75, -.75, i / 3), .60, .0064)), taper([.0010, .0022, .0022, .0012]), 4); // inner fold
        }
      });
    }
  });
  if (lod) return;
  // Mouth: two modelled lips one step from the skin, their corners fading out, and a soft shadow where they meet.
  const w = F.lipW, bow = (pts) => pts.map(([u, v]) => [u * w, v + tone.smile * u * u + H.asym * .35 * u]);
  b.paint(tone.lip);
  patch(b, face, bow([[.97, .0453], [.55, .0491], [.20, .0514], [0, .0506], [-.20, .0514], [-.55, .0491], [-.97, .0453], [-.38, .0452], [0, .0448], [.38, .0452]]), { off: .0009, th: .004, bevel: .0008, inner: [.5], puff: .0008 * F.lip, flat: true, c: [0, .0481] });
  b.paint(mix(tone.lip, tone.skin, .22));
  patch(b, face, bow([[.88, .0447], [.52, .0403], [.20, .0378], [-.20, .0378], [-.52, .0403], [-.88, .0447], [-.38, .0444], [0, .0441], [.38, .0444]]), { off: .0011, th: .004, bevel: .0008, inner: [.5], puff: .0013 * F.lip, flat: true, c: [0, .0414] });
  b.paint(mix(tone.lip, PAL.umber, .55)).tube(bow([[-1, .0450], [-.55, .0449], [0, .0445], [.55, .0449], [1, .0450]]).map(([u, v]) => { const p = face(u, v); return [p[0], p[1], p[2] + .0012]; }), taper([.0003, .0007, .0009, .0007, .0003]), 4);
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

/** Where the hair on top of a skull lies: [x, z, a little higher] => point. */
const topOf = (H) => { const w = H.form(0, .160)[0] / .0755; return ([x, z, l = 0]) => [x * w, .140 + .109 * Math.sqrt(Math.max(.02, 1 - (x / .084) ** 2 - ((z + .006) / .104) ** 2)) + l, z]; };
/** The man's parted cut; also worn by women with short hair. alt = the second tone the locks lean toward. */
function manHair(b, H, lod, col = PAL.hairA, alt = PAL.umber) {
  b.paint(col);
  hairShell(b, H.form, [[0, .192], [.45, .197], [.75, .193], [.95, .170], [1.08, .148], [1.20, .113], [1.40, .113], [1.50, .134], [1.75, .136], [1.95, .104], [2.30, .030], [2.70, .002], [PI, 0]],
    (u, d) => .0032 + .0082 * ss(.02, .7, u) + .0025 * ss(.6, .2, d) * ss(.3, 0, u), lod ? 10 : 24, lod ? [0, .4, .8, 1] : [0, .14, .32, .52, .72, .9, 1]);
  // Parted on his left; everything on top is combed from the parting across and back.
  const top = topOf(H), L = [
    [[[.032, -.046], [.002, -.040], [-.028, -.054], [-.040, -.078]], .040],
    [[[.034, -.020], [.003, -.008], [-.034, -.018], [-.060, -.046], [-.060, -.068]], .040],
    [[[.036, .008], [.005, .024, .002], [-.032, .018, .002], [-.062, -.010], [-.074, -.040]], .040],
    [[[.036, .035], [.008, .052, .008], [-.028, .048, .007], [-.058, .024, .002], [-.074, -.008]], .042],
    [[[.036, .060], [.015, .078, .014], [-.015, .079, .015], [-.045, .061, .007], [-.067, .028]], .040],
    [[[.045, .062], [.064, .034], [.073, -.002], [.070, -.040], [.052, -.074]], .032],
  ];
  const tones = [mix(col, alt, .38), mix(col, alt, .66), mix(col, alt, .18)];
  L.forEach(([p, w], i) => { if (!lod || i >= 4) { b.paint(tones[lod ? 0 : i % 3], { gloss: .05 }); lock(b, p.map(top), lod ? w * 1.25 : w, .0090, lod ? 3 : 5); } });
  if (!lod) napeHair(b, tones);
}
/** Crown to nape, combed straight down and tapering into the neck. */
function napeHair(b, tones) {
  b.paint(tones[0], { gloss: .05 }); lock(b, [[0, .244, -.050], [.002, .206, -.1000], [.002, .150, -.1115], [0, .098, -.1050]], .044, .0065, 5);
  b.paint(tones[2], { gloss: .05 }); for (const s of [1, -1]) lock(b, [[.030 * s, .238, -.046], [.040 * s, .200, -.0905], [.041 * s, .146, -.1010], [.036 * s, .096, -.0960]], .042, .0065, 5);
}

/** The bob. hatted = only what shows below a hat. */
function womanHair(b, H, lod, col = PAL.hairB, hatted = false) {
  b.paint(col);
  hairShell(b, H.form, [[0, .178], [.5, .176], [.8, .160], [1, .140], [1.3, .130], [PI, .100]], (u) => .0125 + .002 * u, lod ? 10 : 24, lod ? [0, .45, .8, 1] : [0, .2, .45, .7, .9, 1]);
  // The bob: a horseshoe wall of hair with real thickness, open for the face, tucked under at the hem.
  const wide = H.form(0, .118)[0] / .0715, P = curve([[-.002, .080, -.094, .040], [.012, .087, -.101, .042], [.035, .094, -.110, .046], [.070, .096, -.116, .044], [.110, .093, -.118, .040], [.150, .088, -.114, .050], [.185, .080, -.102, .060]]);
  const m = lod ? 9 : 19, k = lod ? 4 : 7;
  b.loft((lod ? [-.002, .012, .075, .185] : [-.002, .003, .018, .040, .075, .112, .150, .185]).map((y, i) => {
    const [w, zb, zf] = P(y), z0 = -.01, ae = Math.asin((zf - z0) / .085), o = [], a0 = i === 0 ? .007 : i === 1 && !lod ? .0015 : 0, b0 = i === 0 ? .009 : i === 1 && !lod ? .014 : .017;
    const pt = (a, q) => { const s = Math.sin(a); return [Math.cos(a) * (w * wide - q), y - .022 * s * (1 - y / .185), z0 + s * ((s > 0 ? .085 : z0 - zb) - q * (s > 0 ? .3 : 1))]; };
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
  L.forEach(([p, w], i) => { if (hatted ? !lod && (i === 6 || i === 7) : !lod || (i >= 3 && i < 5)) { b.paint(tones[lod ? 0 : i % 3], { gloss: .06 }); lock(b, p.map(([x, y, z]) => [x * wide, y, z]), lod ? w * 1.2 : w, .0085, lod ? 3 : 5); } });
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
const FRINGE = NAPE.map(([d, v]) => [d, d < .8 ? v - .010 : v]), CROWNLESS = [[0, .200], [.85, .200], [1.02, .168], [1.10, .148], [1.20, .113], [1.40, .113], [1.50, .134], [1.75, .136], [1.95, .104], [2.30, .030], [2.70, .002], [PI, 0]];
/** style: part, quiff (brushed up and back), fringe (combed forward), bob, crop (close to the scalp, also under hats), curls, cloud (big curls), bun, topknot, pony, thin (only round the sides), bald. */
function hairdo(b, H, lod, style, col, alt, hatted) {
  const n = lod ? 10 : 24, soft = lod ? [0, .4, .8, 1] : [0, .14, .34, .58, .84, 1];
  if (style === 'bald') return; if (WEAR.hair[style]) { WEAR.hair[style](b, H, lod, col, alt, hatted); return; }
  if (style === 'bob') { womanHair(b, H, lod, col, hatted); return; }
  if (style === 'part' && !hatted) { manHair(b, H, lod, col, alt); return; }
  b.paint(col);
  if (style === 'thin') { worn(b, H.form, curve(CROWNLESS), [[0, -.004], [.04, .0036], [.30, .0062], [.65, .0056], [.92, .0030], [1, -.004]].map(([u, t]) => [u, (d) => lerp(-.005, t, ss(.86, 1.06, d))]), n, { top: (lo) => Math.max(lo + .002, .196), capEnd: false }); return; }
  if ((style === 'quiff' || style === 'fringe') && !hatted) {
    const up = style === 'quiff', tones = [mix(col, alt, .30), mix(col, alt, .55), mix(col, alt, .12)], top = topOf(H);
    hairShell(b, H.form, up ? NAPE : FRINGE, (u, d) => .0030 + .0080 * ss(.02, .6, u) + (up ? .0075 * ss(1.0, .2, d) * ss(0, .22, u) * ss(.8, .35, u) : 0), n, soft); b.paint(tones[1], { gloss: .05 });
    // Five leaves side by side, brushed back from the brow or forward onto it, none quite parallel.
    for (const [i, x] of (lod ? [-.030, .030] : [-.050, -.026, 0, .025, .049]).entries()) {
      const e = .008 * Math.sin(i * 2.3 + 1), path = up ? [[x * .92, .078 - 7 * x * x, .010], [x, .050, .017], [x * 1.05 + e, .006, .008], [x * .95 + e, -.040, .001], [x * .7, -.076]] : [[x * .6, -.060], [x * .95 - e, -.014, .003], [x * 1.05, .034, .006], [x + e, .070 - 5 * x * x, .006], [x * .95 + e * 1.6, .0925 - 9 * x * x, .004]];
      b.paint(tones[i % 3], { gloss: .05 }); lock(b, path.map(top), lod ? .066 : .034, .0085, lod ? 3 : 5);
    }
    if (!lod) napeHair(b, tones); return;
  }
  if (style === 'curls' && !hatted) { hairShell(b, H.form, NAPE, (u, d) => .006 + .017 * ss(0, .45, u) + (lod ? 0 : .0032 * Math.cos(6 * d + 9 * u) * Math.cos(13 * u)), n, lod ? [0, .3, .7, 1] : [0, .1, .22, .35, .48, .61, .74, .88, 1]); return; }
  if (style === 'cloud') { hairShell(b, H.form, LOOSE, (u, d) => .015 + .034 * ss(0, .32, u) - .010 * ss(.7, .2, d) + (lod ? 0 : .0048 * Math.cos(6 * d + 11 * u) * Math.cos(15 * u)), n, lod ? [0, .2, .55, .85, 1] : [0, .08, .18, .30, .42, .54, .66, .78, .9, 1]); return; }
  if (style === 'bun' || style === 'pony' || style === 'topknot') {
    hairShell(b, H.form, SWEPT, (u) => .0040 + .0045 * ss(0, .5, u), n, soft);
    if (style !== 'pony') { const high = style === 'topknot' && !hatted; b.paint(mix(col, alt, .25), { gloss: .05 }).at({ y: hatted ? .118 : high ? .254 : .196, z: hatted ? -.124 : high ? -.062 : -.121, rx: high ? 1.1 : .35 }, () => { b.ball({ r: high ? .033 : .036, sz: .82, seg: lod ? 6 : 14, rows: lod ? 4 : 8 }); if (!lod) b.tube([[-.030, .004, -.020], [-.012, .022, -.029], [.014, .018, -.030], [.028, -.004, -.022]], taper([.004, .009, .009, .004]), 6); }); return; }
    const y = hatted ? .118 : .178; b.paint(mix(col, alt, .22), { gloss: .06 });
    lock(b, [[0, y, -.100], [.002, y + .006, -.140], [.006, y - .055, -.163], [.006, .055, -.156], [.001, -.010, -.140]], .056, .024, lod ? 4 : 9);
    if (!lod) { b.paint(PAL.ink); b.at({ y: y + .003, z: -.118, rx: HALF - .1 }, () => b.lathe([[.012, -.006], [.0175, -.004], [.0175, .004], [.012, .006]], 10)); } return;
  }
  hairShell(b, H.form, NAPE, (u) => .0024 + .0032 * ss(.02, .6, u), n, soft);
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
  if (WEAR.hats[type]) { WEAR.hats[type](b, H, lod, col, trim, lift, () => hat(b, H, lod, 'beanie', col, trim, lift)); return; }
  const n = lod ? 10 : 24, f = H.form, g = lift;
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
  const z0 = H.form(HALF, .128)[2] + .0065, side = H.form(0, .118)[0] + .0055, zAt = (x) => z0 - 2.4 * x * x, n = lod ? 7 : 16;
  for (const s of [1, -1]) {
    const rim = Array.from({ length: n }, (_, i) => { const t = i / n * TAU, x = .0325 + spow(Math.cos(t), .75) * .0215; return [s * x, .1160 + spow(Math.sin(t), .75) * .0165, zAt(x)]; });
    if (dark) { b.paint(PAL.ink, { gloss: .55 }).face(rim, [0, 0, 1]); }
    b.paint(col, { gloss: .25 });
    if (!dark || !lod) b.tube([...rim, rim[0]], lod ? .0020 : .0015, lod ? 3 : 5, { capStart: false, capEnd: false });
    b.tube([[s * .0540, .1210, zAt(.0540)], [s * (side - .0060), .1210, .045], [s * side, .1200, 0], [s * (side + .001), .1140, -.022]], lod ? .0020 : .0016, lod ? 3 : 5);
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
function headphones(b, H, lod, col, pad) {
  const w = H.form(0, .107)[0] / .0712, arc = [[.086, .118, -.012], [.090, .170, -.014], [.070, .228, -.015], [.036, .258, -.016], [0, .267, -.016], [-.036, .258, -.016], [-.070, .228, -.015], [-.090, .170, -.014], [-.086, .118, -.012]].map(([x, y, z]) => [x * w, y, z]);
  b.paint(col, { gloss: .2 }).tube(lod ? thin(arc) : arc, lod ? .006 : .0052, lod ? 4 : 7);
  for (const s of [1, -1]) b.at({ x: s * .071 * w, y: .107, z: -.014, rz: -s * HALF }, () => { b.paint(pad).lathe([[.026, 0], [.036, .004], [.036, .013], [.028, .016]], lod ? 8 : 16); b.paint(col, { gloss: .3 }).lathe([[.027, .014], [.031, .018], [.030, .026], [.020, .031]], lod ? 8 : 16); });
}
function headgear(b, H, lod, L) {
  if (L.beard) beard(b, H, lod, L.beard, L.beardCol ?? mix(L.hair, PAL.umber, .12)); if (L.moustache) moustache(b, H, lod, L.beardCol ?? L.hair);
  if (L.glasses) glasses(b, H, lod, L.glasses === 'dark', L.frames ?? PAL.ink);
  if (L.hat) hat(b, H, lod, L.hat, L.hatCol, L.hatTrim ?? L.hatCol, L.hairStyle === 'bob' || L.hairStyle === 'long' || L.hairStyle === 'locs' ? .009 : 0);
  if (L.phones) headphones(b, H, lod, L.phones, PAL.soot);
}

const IRIS = [mix(PAL.umber, PAL.rust, .30), mix(PAL.umber, PAL.ink, .25), mix(PAL.umber, PAL.ochre, .38), mix(PAL.bottle, PAL.slate, .25), mix(PAL.slate, PAL.glassBlue, .40)];
const LOOSE_HAIR = new Set(['bob', 'long', 'locs']), heads = new WeakMap();
/**
 * The head of one look. look.face = { base: a name from FACES, seed, age 0..1, jaw (wider +), long (longer +), F, eye, brow, ears { s, out }, stubble, lip (colour), iris, browCol }.
 * Whatever is not said comes from the seed, and a look without a seed gets one from its colours: no two people share a face.
 */
function headFor(D, look) {
  const H = D.head, known = heads.get(look); if (known && known.of === H) return known;
  const f = look.face || {}, own = look.skin == null && !look.face, seed = f.seed ?? (own ? H.seed : ((look.skin ?? 7) % 9973) + ((look.cloth ?? 5) % 7919) + ((look.hair ?? 3) % 6007));
  const A = faceOf(seed, { female: H.female, age: f.age || 0, base: f.base ?? (own ? H.base : null) }), F = { ...A.F, ...f.F }, eye = { ...A.eye, ...f.eye }, skin = look.skin ?? H.tone.skin, hair = look.hair ?? H.tone.hair;
  const dark = (skin >> 16 & 255) < 150, form = headForm(faceRows(H.K, { w: [A.w[0] * (1 + (f.jaw || 0)), A.w[1], A.w[2]], long: A.long + (f.long || 0) }), F);
  const out = {
    of: H, F, eye, form, asym: A.asym, ear: { ...A.ears, ...f.ears }, brow: browLine({ brow: { ...A.brow, ...f.brow } }, H.female), ears: look.ears ?? (H.female ? look.headscarf == null && !LOOSE_HAIR.has(look.hairStyle ?? 'bob') : true),
    tone: {
      skin, hair, lip: f.lip ?? mix(skin, mix(PAL.oxblood, PAL.rust, .35), H.lipMix), lid: mix(skin, PAL.umber, .30), brow: f.browCol ?? mix(mix(hair, PAL.umber, H.browMix), skin, .12), lash: mix(PAL.ink, PAL.umber, H.female ? .25 : .55),
      beard: f.stubble ?? (own ? H.tone.beard : 0), socket: H.female ? .10 : .14, smile: H.tone.smile + (seed % 5) * .0002, iris: f.iris ?? (own ? H.tone.iris : dark ? IRIS[1] : IRIS[seed % 5]),
    },
  };
  heads.set(look, out); return out;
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
  return { ...D, hem, coat: coatForm(K, { ...H, hem, fold: H.fold * size, swing: H.swing * size, pleat: L.cut ? 0 : H.pleat }, puff), coatRows: [near, [hem + .002, ...D.coatRows[1].filter((y) => y > hem + .05)]] };
}

/** Coat body in one piece: up the lining, round the hem edge, then outside to the neck. A dark disc high inside stops you seeing through it from below. */
/** look.waist + look.skirt = below that height another colour: a skirt or a long shirt under something short. look.stripes = [colour, height of one stripe]. */
function coatBody(b, D, lod, cloth, lining, L = {}) {
  if ((L.skirt != null && L.waist != null) || (L.stripes && !lod)) {
    const e = .0004, cuts = L.waist != null ? [L.waist] : [], [tone, high] = L.stripes || []; let rows = D.coatRows[lod].slice(); if (tone != null && !lod) for (let y = L.waist ?? D.hem + .046; y < D.top - .05; y += high) cuts.push(y);
    for (const y of new Set(cuts)) rows = rows.filter((v) => Math.abs(v - y) > .010).concat(y - e, y + e); D = { ...D, coatRows: Object.assign([], D.coatRows, { [lod]: rows.sort((p, q) => p - q) }) };
  }
  const tint = (y) => (L.waist != null && L.skirt != null && y < L.waist ? L.skirt : L.stripes && !lod && y > (L.waist ?? D.hem + .046) && Math.floor((y - (L.waist ?? D.hem + .046)) / L.stripes[1]) % 2 ? L.stripes[0] : null);
  const n = lod ? 14 : 28, row = (y, q) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, p = D.coat(a, y); return [p[0] - Math.cos(a) * q, p[1], p[2] - Math.sin(a) * q]; });
  const h = D.hem, in_ = lod ? [[h + .16, .016], [h, .008]] : [[h + .30, .018], ...D.coatRows[0].filter((y) => y > h + .02 && y < h + .28).sort((p, q) => q - p).map((y) => [y, lerp(.012, .017, (y - h) / .28)]), [h, .008], [h + .0005, .0015]]; // the lining bends exactly where the cloth does
  b.paint(cloth).loft([...in_.map(([y, q]) => row(y, q)), ...D.coatRows[lod].map((y) => row(y, 0))], { capStart: false, colorAt: (i) => (i < in_.length - (lod ? 1 : 2) ? lining : tint(i < in_.length ? h : D.coatRows[lod][i - in_.length])) });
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

// ───────────────────────── hands ─────────────────────────
// The shared hand of anatomy.js, modelled easy and half open, because that is what nearly every hand does nearly all the time. Two finger
// bones for the index, two for the other three, one for the thumb; fingers() below turns them from that rest into any other pose.
const HAND_TILT = [-.10, .05], PIP = .475, EASY = HAND.poses.relaxed;
const handFrame = (D) => new THREE.Matrix4().compose(new THREE.Vector3(...D.wrist), new THREE.Quaternion().setFromEuler(new THREE.Euler(HAND_TILT[0], 0, HAND_TILT[1], 'YXZ')), new THREE.Vector3(D.handScale, D.handScale, D.handScale));
/** Of every finger at rest, in hand units: A knuckle, B middle joint, d1 the way from one to the other, d2 the mean way round the middle joint. */
const JOINT = Object.fromEntries(HAND.names.map((name, i) => {
  const g = HAND.digit[name], [c0, c1, , sp = 0] = EASY.f[i], a = g.splay + sp, way = (c) => [-Math.sin(c), -Math.cos(a) * Math.cos(c), Math.sin(a) * Math.cos(c)], d1 = way(c0);
  return [name, { A: [...g.at], B: add(g.at, d1, g.L * PIP), d1, d2: way(c0 + c1 * .5) }];
}));
const midway = (k) => [0, 1, 2].map((i) => (JOINT.Middle[k][i] + JOINT.Ring[k][i]) / 2);
const KNUCKLES = { Index1: JOINT.Index.A, Index2: JOINT.Index.B, Mid1: midway('A'), Mid2: midway('B'), Thumb: HAND.joints.Thumb };

/** look.hand = { fat, bone, width, long, nails, size }; look.gloves = their colour. */
function hand(b, D, W, s, lod, L) {
  const { size = 1, ...h } = L.hand || {};
  b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], rx: HAND_TILT[0], rz: HAND_TILT[1], s: D.handScale * size }, () =>
    buildHand(b, { skin: L.skin, glove: L.gloves ?? null, pose: 'relaxed', detail: lod ? 0 : 1, ...h, bind: { palm: W.arm(s, true), finger: (name) => W.finger(s, name), thumb: W.thumb(s) } }));
}
const PHONE_AT = [.026, -.10, .006]; // in the right hand, from the wrist: the same place where play.js puts the telephone of an actor
/** Telephone, modelled inside the right sleeve until a clip takes it out. Screen to +x, the way the right palm faces. */
function handset(b, D, W, lod) {
  const [x, y, z] = D.bones.find((k) => k.name === 'phone').pos, h = lod ? .110 : .148, d = lod ? .050 : .071;
  b.skin = W.phone; b.at({ x, y, z }, () => {
    b.paint(PAL.soot, { gloss: .4 }); b.box({ w: .009, h, d, y: -h / 2, ch: lod ? 0 : .003 });
    b.paint(PAL.glassBlue, { glow: .75, gloss: .3 }); b.quad([.0050, .006 - h / 2, .004 - d / 2], [.0050, .006 - h / 2, d / 2 - .004], [.0050, h / 2 - .006, d / 2 - .004], [.0050, h / 2 - .006, .004 - d / 2], [1, 0, 0]);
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
  const q = D.shoulder[0] / .194, T = D.top, y0 = D.spineY + .025, y1 = T - .075, back = (y) => D.coat(HALF * 3, y)[2], k = lod ? 10 : 22;
  const body = [[0, .100, .060], [.025, .126, .100], [.13, .138, .128], [.45, .138, .134], [.75, .130, .118], [.92, .110, .088], [.985, .080, .050], [1, .058, .030]];
  b.paint(col).loft((lod ? body.filter((_, i) => i !== 1 && i !== 6) : body).map(([t, w, d]) => { const y = lerp(y0, y1, t), z0 = back(y) + .014, z1 = back(y) - d; return ring({ y, z: (z0 + z1) / 2, rx: w * q, rz: (z0 - z1) / 2, n: k, pow: 3.4 }); }));
  b.paint(mix(col, PAL.ink, .22)).loft([[.06, .070, .010], [.09, .096, .150], [.28, .098, .160], [.46, .094, .152], [.49, .070, .010]].map(([t, w, d]) => { const y = lerp(y0, y1, t), z0 = back(y) - .06, z1 = Math.min(z0 - .01, back(y) - d); return ring({ y, z: (z0 + z1) / 2, rx: w * q, rz: (z0 - z1) / 2, n: k, pow: 3.4 }); }));
  b.paint(trim); const h = (y) => T - (1.52 - y) * (q < .9 ? .92 : 1);
  if (!lod) b.tube([[-.030 * q, y1 - .006, back(y1) - .010], [-.024 * q, y1 + .030, back(y1) - .016], [.024 * q, y1 + .030, back(y1) - .016], [.030 * q, y1 - .006, back(y1) - .010]], .0052, 6);
  for (const s of [1, -1]) strap(b, D.coat, [[.090, 1.420, false], [.110, 1.480, false], [.118, 1.500, true], [.120, 1.470, true], [.122, 1.390, true], [.138, 1.290, true], [.160, 1.190, true], [.150, 1.130, false]].map(([x, y, f]) => [s * x * q, h(y), f]), .021 * q, .012, lod);
}
/** Flat bag worn across the body, resting on the back of the left hip. */
function satchel(b, D, lod, col, trim) {
  const back = backOf(D.coat), q = D.shoulder[0] / .194, y = D.hipY, T = D.top, h = (v) => T - (1.52 - v) * (q < .9 ? .93 : 1), fine = lod ? 9 : .05;
  const box = (x0, x1, v0, v1) => densify([[-x1 * q, v0], [-x0 * q, v0], [-x0 * q, v1], [-x1 * q, v1]], fine); // the back is measured from the other side
  b.paint(col); patch(b, back, box(-.060, .135, y + .015, y + .195), { off: .066, th: .072, bevel: .012, inner: lod ? [] : [.6], puff: .006 });
  b.paint(mix(col, PAL.ink, .20)); patch(b, back, box(-.064, .139, y + .085, y + .203), { off: .080, th: .074, bevel: .006, inner: lod ? [] : [.6], puff: .003 });
  if (!lod) { b.paint(trim, { gloss: .3 }); for (const x of [-.020, .090]) patch(b, back, box(x, x + .022, y + .070, y + .108), { off: .087, th: .010, bevel: .002 }); }
  b.paint(mix(col, PAL.ink, .35)); strap(b, D.coat, [[.090, 1.110, false], [.030, 1.250, false], [-.060, 1.390, false], [-.105, 1.475, false], [-.118, 1.500, true], [-.106, 1.450, true], [-.040, 1.310, true], [.060, 1.170, true], [.150, 1.060, true], [.120, 1.070, false]].map(([x, v, f]) => [x * q, h(v), f]), .019 * q, .0135, lod);
}
/** Soft bag under the left arm, a little to the back. With an umbrella: furled, crook up. */
function shoulderBag(b, D, lod, col, brolly = null) {
  const back = backOf(D.coat), q = D.shoulder[0] / .194, y = D.hipY, T = D.top, h = (v) => T - (1.52 - v) * (q < .9 ? .93 : 1);
  b.paint(col, { gloss: .10 }); patch(b, back, densify([[-.140 * q, y + .025], [.010, y + .015], [.020, y + .235], [-.130 * q, y + .245]], lod ? 9 : .05), { off: .064, th: .070, bevel: .012, inner: lod ? [] : [.6], puff: .008 });
  b.paint(mix(col, PAL.ink, .25)); strap(b, D.coat, [[.060, 1.170, false], [.092, 1.350, false], [.112, 1.480, false], [.119, 1.500, true], [.122, 1.450, true], [.134, 1.330, true], [.160, 1.210, true], [.150, 1.160, false]].map(([x, v, f]) => [x * q, h(v), f]), .011 * q, .010, lod);
  if (brolly == null) return;
  const x = .042, z = back(-x, y + .24)[2] - .036, at = (v, r) => ring({ x, y: y + v, z, rx: r, n: lod ? 5 : 9 });
  b.paint(brolly).loft([[.10, .012], [.24, .020], [.34, .016], [.372, .007]].map(([v, r]) => at(v, r)));
  b.paint(PAL.umber, { gloss: .25 }).tube([[x, y + .365, z], [x, y + .440, z], [x + .010, y + .462, z], [x + .028, y + .466, z], [x + .040, y + .452, z], [x + .041, y + .436, z]], .0062, lod ? 4 : 7);
}
/** Camera on a strap round the neck. */
function camera(b, D, lod) {
  const q = D.shoulder[0] / .194, T = D.top, y = T - .305, z = D.coat(HALF, y)[2];
  b.paint(PAL.soot); for (const s of [1, -1]) strap(b, D.coat, [[s * .072 * q, T - .035, true], [s * .078 * q, T - .11, true], [s * .066 * q, T - .20, true], [s * .055 * q, y + .025, true]], .008, .012, lod);
  b.paint(PAL.ink, { gloss: .2 }).box({ w: .126, h: .078, d: .048, y: y - .039, z: z + .026, ch: .008 }); b.box({ w: .046, h: .022, d: .036, y: y + .034, z: z + .026, ch: .006 });
  b.at({ y, z: z + .046, rx: HALF }, () => { b.lathe([[.031, 0], [.032, .008], [.029, .030], [.031, .034], [.031, .048], [.026, .050]], lod ? 8 : 18); if (!lod) b.paint(PAL.glassDark, { gloss: .8 }).lathe([[.025, .046], [.018, .0525], [.004, .055]], 14); });
}
function carried(b, D, L, lod, front) {
  if (L.scarf != null) scarf(b, D, front, L.scarf, lod, { tight: !L.cut, tail: !!L.cut }); WEAR.extras(b, D, L, lod, front);
  if (L.pack != null) rucksack(b, D, lod, L.pack, mix(L.pack, PAL.ink, .45)); if (L.satchel != null) satchel(b, D, lod, L.satchel, PAL.steel);
  if (L.handbag != null) shoulderBag(b, D, lod, L.handbag, L.umbrella ?? null); if (L.camera) camera(b, D, lod);
}

/**
 * Anything that zips up to the throat: puffer, parka, bomber, denim, leather, uniform.
 * collar: stand, rib, shirt, hood. band = colour of a ribbed hem and cuffs. pockets: slant, chest. under = what shows at the neck. badge = uniform.
 */
function jacket(b, D, L, lod, front) {
  const hi = !lod, o = lod ? 1.6 : 1, T = D.top, { rx, rz, cz } = D.collar, q = rx / .0745, y = D.hipY, n = lod ? 8 : 18, open = { capStart: false, capEnd: false }, dark = mix(L.cloth, PAL.ink, .22), trim = L.trim ?? dark, stitch = hi ? .035 : 9;
  if (L.cut === 'pull') { WEAR.sweater(b, D, L, lod, front); return; }
  coatBody(b, D, lod, L.cloth, L.lining, L);
  const low = L.waist ?? (L.band != null ? D.hem + .046 : 0), vs = D.coatRows[lod].filter((v) => v < T - .035 && v > low + .01); if (low) vs.unshift(low + .002); vs.push(T - .024);
  b.paint(trim); strip(b, front, vs, () => [[-.030, -.005], [-.030, .0045 * o], [-.026, .0068 * o], [.026, .0068 * o], [.030, .0045 * o], [.030, -.005]]);
  b.paint(L.zip ?? PAL.steel, { gloss: .4 }); strip(b, front, vs, () => [[-.0042, .002], [-.0042, .0088 * o], [.0042, .0088 * o], [.0042, .002]]);
  if (L.band != null) { b.paint(L.band); girth(b, D, D.hem - .001, D.hem + .046, .0065, lod); }
  // Neck: what is worn beneath, then the collar.
  const kind = L.scarf != null ? null : L.collar;
  if (kind === 'shirt' || kind === 'hood') { b.paint(L.under ?? PAL.cream); neckRings(b, [[-.030, .066], [.008, .064], [.016, .0605], [.006, .056]].map(([v, r]) => [T + v, r * q]), cz, .22, n, open); }
  b.paint(kind === 'hood' ? L.hoodCol ?? L.cloth : kind === 'rib' ? L.band ?? trim : L.collarCol ?? L.cloth);
  if (L.collar === 'hood') { if (L.hoodUp == null) { b.paint(L.hoodCol ?? L.cloth); hood(b, D, lod); } }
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
/** Sleeve rows cut at every stripe, and the colour of a stripe. */
/** A clean edge at `at` in a list of rows: the colour changes there and nowhere else. */
function crisp(rows, at) { const i = rows.findIndex((r) => r[0] > at); if (i < 1) return rows; const p = rows[i - 1], q = rows[i], cut = (t) => { const k = (t - p[0]) / (q[0] - p[0]); return [t, lerp(p[1], q[1], k), lerp(p[2], q[2], k)]; }; return [...rows.slice(0, i), cut(at - .0003), cut(at + .0003), ...rows.slice(i)]; }
function ringed(arm, high) { const rows = arm.slice(0, -2), k = curve(rows.map((r) => r.slice(0, 3))), e = rows[rows.length - 1][0], out = rows.filter((r) => r[0] < .02 || r[0] > e - .03); for (let t = .02 + high * .5; t < e - .05; t += high * .5) for (const d of [-.0003, .0003]) out.push([t + d, ...k(t + d)]); return [...out.sort((a, b) => a[0] - b[0]), ...arm.slice(-2)]; }
const hoop = (L, t, lod) => (L.stripes && !lod && t > .02 && t < .44 && Math.floor((t - .02) / L.stripes[1]) % 2 ? L.stripes[0] : null);
/** Sleeve rows with stitched tubes, from the plain rows of the same arm. */
function padded(arm, g) {
  const rows = arm.slice(0, -2), k = curve(rows.map((r) => r.slice(0, 3))), e = rows[rows.length - 1][0], out = rows.slice(0, 4).map((r) => [r[0], r[1] + g * .5, r[2] + g * .5]);
  for (let t = .04; t < e - .07; t += .08) for (const [d, s] of [[0, -.2], [.024, 1], [.056, 1]]) { const [x, z] = k(t + d); out.push([t + d, x + g * s, z + g * s]); }
  const [x, z] = k(e); out.push([e - .010, x * .98, z * .98], [e, x * .93, z * .93], ...arm.slice(-2).map(([t, u, v]) => [t, u * .9, v * .9])); return out;
}

const WEAR = wear({ curve, lerp, ss, bell, add, unit, worn, lock, patch, densify, strip, strap, girth, neckRings, coatBody, hairShell, peak, aside, hood, CROWN, NAPE, SWEPT, LOOSE });

// ───────────────────────── skeleton and skinning ─────────────────────────
// Six skirt bones hinge on the cloth at hip height, sixty degrees apart; the coat is blended between neighbours. Fingers, eyes and lids come last.
const SKIRT = [['coatL', 0], ['coatFL', 1], ['coatFR', 2], ['coatR', 3], ['coatBR', 4], ['coatBL', 5]];
/** rest = how far a finger bone is already bent in the modelled hand; body.js takes it off when it closes or stretches a finger. None on Index1: Rig.point lays that very segment, as modelled, on the line. */
function skeleton(D) {
  const F = handFrame(D), knuckle = (s, l) => { const v = new THREE.Vector3(...l).applyMatrix4(F); return [v.x * s, v.y, v.z]; };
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
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    const eye = [s * EYE[0] * D.headS, D.headY + EYE[1] * D.headS, D.headZ + .080 * D.headS];
    B.push({ name: p + 'Index1', parent: p + 'Hand', pos: knuckle(s, KNUCKLES.Index1) }, { name: p + 'Index2', parent: p + 'Index1', pos: knuckle(s, KNUCKLES.Index2), rest: .38 }, { name: p + 'Mid1', parent: p + 'Hand', pos: knuckle(s, KNUCKLES.Mid1), rest: .33 }, { name: p + 'Mid2', parent: p + 'Mid1', pos: knuckle(s, KNUCKLES.Mid2), rest: .53 });
    B.push({ name: p + 'Thumb', parent: p + 'Hand', pos: knuckle(s, KNUCKLES.Thumb) }, { name: p + 'Eye', parent: 'head', pos: eye }, { name: p + 'Lid', parent: 'head', pos: eye });
  }
  return B;
}
function skins(D, bones) {
  const I = Object.fromEntries(bones.map((b, i) => [b.name, i])), pair = (a, b, t) => [I[a], 1 - t, I[b], t];
  const torso = (y) => (y < (D.spineY + D.chestY) / 2 ? pair('root', 'spine', ss(D.spineY - .06, D.spineY + .06, y)) : pair('spine', 'chest', ss(D.chestY - .07, D.chestY + .07, y)));
  const side = (s) => (s > 0 ? 'l' : 'r'), S = D.shoulder[1], X = D.shoulder[0], back = handFrame(D).invert(), v = new THREE.Vector3(), inHand = (x, y, z, s) => v.set(x * s, y, z).applyMatrix4(back).toArray();
  return {
    head: () => [I.head, 1, 0, 0], phone: () => [I.phone, 1, 0, 0],
    // A trace of the head stays in them, for those who lift a head off this body by its weights.
    eye: (s) => { const w = [I[side(s) + 'Eye'], .94, I.head, .06]; return () => w; }, lid: (s) => { const w = [I[side(s) + 'Lid'], .94, I.head, .06]; return () => w; },
    hair: (x, y) => pair('head', 'neck', .35 * ss(D.headY + .075, D.headY - .010, y)), // loose ends trail a little behind the head
    neck: (x, y) => (y < D.neckY + .035 ? pair('chest', 'neck', ss(D.neckY - .04, D.neckY + .02, y)) : pair('neck', 'head', ss(D.neckY + .04, D.neckY + .10, y))),
    coat: (x, y, z) => {
      if (y >= D.hipY) { // round the armhole the cloth of the chest gives way with the arm, so that sleeve and shoulder stay one
        const a = Math.abs(x), k = y > S - .17 ? .44 * ss(X * .60, X * 1.02, a) * ss(S - .17, S - .05, y) * ss(-.19, -.14, z) : 0; return k > .01 ? pair('chest', side(x) + 'UpperArm', k) : torso(y);
      }
      const t = (Math.atan2(z / .17, x / .20) / (PI / 3) + 6) % 6, i = Math.floor(t) % 6;
      return pair(SKIRT[i][0], SKIRT[(i + 1) % 6][0], ss(.12, .88, t - Math.floor(t)));
    },
    arm: (s, withHand) => (x, y) => {
      const p = side(s), L = D.elbow[1], W = D.wrist[1];
      if (y > (S + L) / 2) return pair('chest', p + 'UpperArm', .42 + .58 * ss(S + .05, S - .07, y));
      if (y > (L + W) / 2 || !withHand) return pair(p + 'UpperArm', p + 'ForeArm', ss(L + .055, L - .055, y));
      return pair(p + 'ForeArm', p + 'Hand', ss(W + .022, W - .022, y));
    },
    finger: (s, name) => { // each finger bends at its own two joints, wherever it lies in the resting hand
      const J = JOINT[name], one = side(s) + (name === 'Index' ? 'Index1' : 'Mid1'), two = side(s) + (name === 'Index' ? 'Index2' : 'Mid2'), h = side(s) + 'Hand', M = add(J.A, sub(J.B, J.A), .5);
      return (x, y, z) => { const q = inHand(x, y, z, s); return dot(sub(q, M), J.d1) < 0 ? pair(h, one, ss(-.012, .011, dot(sub(q, J.A), J.d1))) : pair(one, two, ss(-.010, .010, dot(sub(q, J.B), J.d2))); };
    },
    thumb: (s) => (x, y, z) => pair(side(s) + 'Hand', side(s) + 'Thumb', ss(.004, .036, dot(sub(inHand(x, y, z, s), HAND.thumb.at), HAND.thumb.d))),
    seat: (x, y) => pair('root', side(x) + 'Thigh', .85 * ss(D.hipY + .02, D.hipY - .13, y) * ss(.004, .07, Math.abs(x))),
    leg: (s) => (x, y) => pair(side(s) + 'Thigh', side(s) + 'Shin', ss(D.kneeY + .07, D.kneeY - .07, y)),
    shaft: (s) => (x, y) => pair(side(s) + 'Shin', side(s) + 'Foot', ss(D.ankleY + .07, D.ankleY - .005, y)),
    shoe: (s) => (x, y, z) => pair(side(s) + 'Foot', side(s) + 'Toe', ss(D.ball - .020, D.ball + .018, z)),
  };
}

// ───────────────────────── proportion ─────────────────────────
// Both figures are modelled at one height of hip, then the leg between shoe and hip is shortened a little by legK and everything above comes down
// with it: he stands about 1.78, she about 1.67. Skin weights are taken before that; bones and movement use the finished figure.
const LEG0 = .12;
function posed(D) {
  const top = LEG0 + (D.hipY - LEG0) * D.legK, up = (y) => (y <= LEG0 ? y : y < D.hipY ? LEG0 + (y - LEG0) * D.legK : y + top - D.hipY), down = (y) => (y <= LEG0 ? y : y < top ? LEG0 + (y - LEG0) / D.legK : y - top + D.hipY);
  const bones = D.bones.map((b) => ({ ...b, pos: [b.pos[0], up(b.pos[1]), b.pos[2]] })), at = Object.fromEntries(bones.map((b) => [b.name, new THREE.Vector3(...b.pos)]));
  return {
    ...D, up, rootY: up(D.rootY), hipY: up(D.hipY), kneeY: up(D.kneeY), ankleY: up(D.ankleY), hem: up(D.hem),
    coat: (a, y) => { const p = D.coat(a, down(y)); return [p[0], up(p[1]), p[2]]; },
    bones, at, arm: (at.lUpperArm.distanceTo(at.lForeArm) + at.lForeArm.distanceTo(at.lHand)) / .566, // arm: 1 = the arm all hand positions in the clips are written for
  };
}
const stretch = (b, up) => { const P = b.P; for (let i = 1; i < P.n; i += 3) P.a[i] = up(P.a[i]); return b; };

// ───────────────────────── the man ─────────────────────────
const MAN = {
  her: false, rootY: .95, spineY: 1.06, chestY: 1.24, neckY: 1.495, headY: 1.550, headZ: .010, headS: 1.06, legK: .97,
  hipX: .088, hipY: .93, kneeY: .50, ankleY: .085, heel: -.068, ball: .105,
  shoulder: [.194, 1.438, -.008], elbow: [.257, 1.148, -.012], wrist: [.285, .891, .023], handScale: 1.04,
  hem: .555, legR: .090, calfR: .082,
  coatRows: [[.558, .62, .70, .78, .85, .91, .97, 1.03, 1.10, 1.17, 1.25, 1.32, 1.375, 1.42, 1.455, 1.483, 1.503, 1.52], [.557, .72, .93, 1.10, 1.30, 1.42, 1.483, 1.52]],
};
MAN.top = 1.52; MAN.collar = { rx: .0745, rz: .0705, cz: -.018 };
// Shoulders a hand wider than the hips, falling softly from the collar to the arm; a waist, but not a narrow one.
MAN.K = [
  [.555, .223, .180, -.187, 2.3], [.66, .213, .168, -.176, 2.3], [.80, .200, .156, -.166, 2.3], [.93, .187, .145, -.153, 2.3], [1.02, .177, .137, -.142, 2.4], [1.10, .172, .134, -.135, 2.45], [1.20, .181, .140, -.139, 2.45],
  [1.30, .195, .143, -.145, 2.5], [1.37, .204, .134, -.147, 2.5], [1.42, .205, .117, -.140, 2.4], [1.455, .194, .097, -.126, 2.3], [1.483, .161, .076, -.106, 2.2], [1.503, .117, .060, -.090, 2.15], [1.52, .078, .051, -.079, 2.1],
];
MAN.hang = { hem: MAN.hem, hinge: MAN.hipY, fold: .0085, lean: 1.6, swing: .012 };
MAN.coat = coatForm(MAN.K, MAN.hang);
MAN.bones = skeleton(MAN);
MAN.head = {
  female: false, seed: 3, base: 'square', lipMix: .26, browMix: .10,
  tone: { skin: PAL.skinA, hair: PAL.hairA, beard: .12, smile: .0004, iris: IRIS[0] },
};
MAN.head.K = [
  [0, .060, .0515, .0825, -.060, 1.80], [.012, .066, .0590, .0912, -.070, 1.92], [.028, .076, .0640, .0868, -.078, 1.98], [.045, .086, .0670, .0880, -.084, 2.02], [.070, .100, .0695, .0870, -.091, 2.05], [.095, .114, .0712, .0862, -.096, 2.1],
  [.118, .128, .0715, .0876, -.099, 2.2], [.136, .141, .0725, .0920, -.100, 2.3], [.160, .162, .0755, .0930, -.1005, 2.3], [.185, .185, .0765, .0885, -.099, 2.2], [.205, .205, .0700, .0760, -.090, 2.1], [.222, .222, .0530, .0530, -.066, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];

/**
 * A look is plain data; every field is optional and an empty look is the navy overcoat. For both people:
 *   skin, hair (colours), hairStyle, hairAlt, hat + hatCol/hatTrim, glasses 'clear' | 'dark', frames, beard (thickness), moustache, beardCol, phones, face (see headFor), headK = size of the head
 *   hand { fat, bone, width, long, nails, size }, gloves (colour), limb = how thick arms and legs are, neck = how thick the neck is
 *   cut 'zip' = jacket() instead of the coat; hem, bulk, belly, box, cinch, quilt = tailored(); cloth, lining, scarf, pack, satchel, handbag, umbrella, camera, trousers, jeans, trainers + sole
 *   cut 'pull' = over the head (wear.js: collar 'crew' | 'roll' | 'vee' | 'hood', band, pouch); sleeves = their own colour; stripes [colour, height]; waist + skirt = another colour below; hoodUp; hairLen for 'long' and 'braid'
 *   apron, bands (work vest), tools, card, stetho, buttons, guitar: see extras() in wear.js
 * The man's coat: lapel, shirt, tie, neckwear 'tie' | 'open' | 'roll' | 'scarf', shoes. The woman's coat: roll, boots.
 */
const manLook = (look) => ({
  lapel: look.cloth == null ? mix(PAL.navy, PAL.slate, .32) : mix(look.cloth, PAL.slate, .14), cloth: mix(PAL.navy, PAL.slate, .16), lining: PAL.oxblood, shirt: PAL.cream, tie: PAL.oxblood, neckwear: 'tie',
  trousers: PAL.soot, shoes: mix(PAL.umber, PAL.rust, .42), skin: PAL.skinA, hair: PAL.hairA, hairStyle: 'part', hairAlt: PAL.umber, limb: 1, neck: 1, headK: 1, ...look,
});
/** Limb rows [_, rx, rz, ...] made k times as thick. */
const thicker = (rows, k) => (k === 1 ? rows : rows.map((r) => [r[0], r[1] * k, r[2] * k, ...r.slice(3)]));

function buildMan(lod, look = {}) {
  distant = lod > 0;
  const L = manLook(look), b = new Builder(), D = tailored(MAN, L, lod), W = skins(D, D.bones), H = headFor(D, look), hi = !lod;
  const { cloth, skin } = L, front = frontOf(D.coat), back = backOf(D.coat), zip = !!L.cut;

  b.skin = W.head;
  b.at({ y: D.headY, z: D.headZ, s: D.headS * L.headK }, () => { buildHead(b, H, lod, W); hairdo(b, H, lod, L.hairStyle, L.hair, L.hairAlt, !!L.hat && L.hat !== 'band'); headgear(b, H, lod, L); });
  WEAR.behind(b, D, H, W, lod, L);
  b.skin = W.neck; b.paint(mix(skin, PAL.umber, .07));
  // Wide where it leaves the collar, wide again where it goes up into jaw and skull.
  const nk = (y) => lerp(1, L.neck, ss(1.535, 1.56, y));
  neck(b, (lod ? [[1.45, .060, -.018], [1.545, .0555, -.013], [1.625, .0575, -.007]] : [[1.45, .061, -.018], [1.50, .0555, -.018], [1.538, .0552, -.014], [1.565, .0562, -.011], [1.595, .0572, -.008], [1.625, .0580, -.006]]).map(([y, r, z]) => [y, r * nk(y), z]), lod ? 7 : 16, .0030);

  b.skin = W.coat;
  if (zip) jacket(b, D, L, lod, front); else overcoat(b, D, L, lod, front, back);
  carried(b, D, L, lod, front);
  if (D.hem > .83) { b.skin = W.seat; b.paint(L.trousers); seat(b, D, lod, .082); }

  // Sleeves, shirt cuffs, hands. The arm has a shoulder, an upper arm, a narrow elbow, the belly of the forearm and a wrist.
  // Fourth number of a row is a fold on the inside of the elbow. The last row closes the opening round the wrist.
  const plain = [[-.046, .012, .014], [-.041, .036, .042], [-.027, .060, .068], [-.006, .0712, .0778], [.016, .0702, .0775], [.07, .0660, .0745], [.14, .0642, .0728], [.205, .0602, .0660], [.250, .0562, .0605, .04], [.283, .0565, .0605, -.09], [.310, .0575, .0622, .11], [.350, .0580, .0632, -.06], [.41, .0545, .0592], [.47, .0498, .0538], [.514, .0480, .0520, .05], [.539, .0475, .0515], [.5445, .0450, .0490], [.524, .038, .042], [.525, .016, .020]];
  const whole = thicker(L.quilt && L.sleeves == null ? padded(plain, .0065) : plain, lerp(1, L.limb, .8)), arm = lod ? thin(thin(whole)) : L.stripes ? ringed(whole, L.stripes[1]) : L.band != null ? crisp(whole, .499) : whole, rib = L.band != null || L.stripes ? (i) => (L.band != null && arm[i][0] > .499 ? L.band : hoop(L, arm[i][0], lod)) : null;
  const legs = [[.86, .0775, .083], [.73, .0735, .080], [.61, .0665, .0745, .001], [.53, .0620, .0690, .003, 0, 0, .003], [.495, .0605, .0680, .005, 0, .002, -.004], [.462, .0592, .0672, .001, 0, 0, .004], [.40, .0598, .0700, -.005], [.33, .0582, .0692, -.007], [.24, .0550, .0650, -.004], [.17, .0535, .0645, -.001, 0, .003], [.128, .0532, .0660, .003, 0, -.003], [.100, .0532, .0670, .004, .06, .005], [.062, .0560, .077, .009, .20], [.060, .0525, .073, .009, .20], [.085, .044, .060, .004], [.088, .030, .042]];
  const leg = thicker(lod ? [0, 2, 4, 7, 9, 12, 14].map((i) => legs[i]) : legs, lerp(1, L.limb, .7)); if (D.hem > .83) leg.unshift([D.hipY, .070, .074]);
  const cap = mix(L.shoes, PAL.ink, .32);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.skin = W.arm(s, false); b.paint(L.sleeves ?? cloth); sleeve(b, D, arm, lod ? 5 : 11, { capEnd: false, colorAt: rib });
    if (hi && !zip && L.neckwear !== 'roll' && L.neckwear !== 'scarf') { b.paint(L.shirt); sleeve(b, D, [[.518, .036, .040], [.5545, .0368, .0408], [.5565, .0342, .0382], [.541, .030, .034], [.542, .015, .019]], 9, { capStart: false, capEnd: false, colorAt: (i) => (i > 2 ? PAL.umber : null) }); }
    b.skin = W.arm(s, true); hand(b, D, W, s, lod, L);
    b.skin = W.leg(s); b.paint(L.trousers); trouser(b, D, leg, lod ? 6 : 12, L.jeans ? 0 : .0055, { capEnd: false });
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
  if (wear === 'roll') neckRings(b, lod ? [[1.495, .059], [1.546, .063], [1.562, .059], [1.540, .049]] : [[1.485, .0590], [1.512, .0590], [1.530, .0575], [1.5335, .0610], [1.5460, .0630], [1.5570, .0612], [1.5620, .0590], [1.5560, .0530], [1.5350, .0490]], -.018, .25, lod ? 8 : 18, { capStart: false, capEnd: false });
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
  her: true, rootY: .905, spineY: 1.00, chestY: 1.165, neckY: 1.413, headY: 1.468, headZ: .010, headS: .99, legK: .965,
  hipX: .078, hipY: .885, kneeY: .475, ankleY: .090, heel: -.058, ball: .085,
  shoulder: [.157, 1.350, -.008], elbow: [.218, 1.084, -.012], wrist: [.242, .848, .020], handScale: .94,
  hem: .450, legR: .080, calfR: .076,
  coatRows: [[.453, .52, .60, .69, .78, .845, .90, .95, 1.00, 1.035, 1.085, 1.14, 1.20, 1.26, 1.31, 1.345, 1.370, 1.392, 1.408, 1.422], [.452, .65, .885, 1.03, 1.16, 1.28, 1.370, 1.422]],
};
WOMAN.top = 1.422; WOMAN.collar = { rx: .062, rz: .058, cz: -.012 };
WOMAN.K = [
  [.450, .218, .173, -.184, 2.2], [.56, .204, .162, -.172, 2.2], [.70, .187, .148, -.158, 2.2], [.82, .172, .135, -.148, 2.2], [.90, .160, .125, -.134, 2.2], [.98, .141, .111, -.115, 2.2], [1.03, .129, .104, -.105, 2.2], [1.08, .135, .111, -.108, 2.2],
  [1.16, .150, .127, -.116, 2.3], [1.22, .156, .127, -.120, 2.35], [1.28, .162, .113, -.122, 2.35], [1.335, .163, .092, -.113, 2.3], [1.370, .149, .074, -.101, 2.25], [1.392, .117, .059, -.087, 2.2], [1.408, .086, .050, -.074, 2.1], [1.422, .065, .046, -.067, 2],
];
WOMAN.hang = { hem: WOMAN.hem, hinge: WOMAN.hipY, fold: .0100, lean: 2.2, swing: .016, pleat: .0032, belt: 1.03 };
WOMAN.coat = coatForm(WOMAN.K, WOMAN.hang);
WOMAN.bones = skeleton(WOMAN);
WOMAN.head = {
  female: true, seed: 5, base: 'heart', lipMix: .42, browMix: .5,
  tone: { skin: PAL.skinB, hair: PAL.hairB, beard: 0, smile: .0008, iris: IRIS[3] },
};
WOMAN.head.K = [
  [0, .058, .0410, .0800, -.060, 1.6], [.012, .064, .0480, .0882, -.068, 1.7], [.028, .074, .0542, .0848, -.076, 1.8], [.045, .086, .0592, .0868, -.083, 1.9], [.070, .100, .0656, .0865, -.090, 2], [.095, .114, .0702, .0862, -.095, 2.1],
  [.118, .128, .0710, .0880, -.098, 2.2], [.136, .141, .0720, .0912, -.099, 2.25], [.160, .162, .0745, .0922, -.0995, 2.25], [.185, .185, .0755, .0875, -.098, 2.2], [.205, .205, .0690, .0750, -.089, 2.1], [.222, .222, .0525, .0525, -.065, 2], [.232, .232, .0290, .0270, -.038, 2], [.2355, .2355, .0080, .0050, -.016, 2],
];

const womanLook = (look) => ({
  cloth: PAL.camel, facing: look.cloth == null ? mix(PAL.camel, PAL.cream, .16) : mix(look.cloth, PAL.cream, .08), belt: look.cloth == null ? mix(PAL.camel, PAL.umber, .24) : mix(look.cloth, PAL.ink, .28), lining: PAL.cream, roll: PAL.bottle,
  trousers: PAL.soot, boots: mix(PAL.umber, PAL.oxblood, .45), skin: PAL.skinB, hair: PAL.hairB, hairStyle: 'bob', hairAlt: PAL.umber, limb: 1, neck: 1, headK: 1, ...look,
});
/** Headscarf: smooth over the hair, close round the face, folded round the neck and into the collar. */
function headscarf(b, D, H, W, lod, col, headK) {
  const n = lod ? 10 : 26, edge = curve([[0, .181], [.45, .173], [.75, .142], [1, .086], [1.14, .040], [1.24, .004], [PI, 0]]);
  b.paint(col); b.skin = W.head;
  b.at({ y: D.headY, z: D.headZ, s: D.headS * headK }, () => worn(b, H.form, edge, lod ? [[0, .001], [0, .008], [.45, .015], [.8, .015], [1, .014]] : [[0, .001], [0, .007], [.05, .010], [.2, .0135], [.4, .015], [.6, .016], [.8, .0155], [.92, .015], [1, .014]], n));
  b.skin = W.neck;
  const rise = (px, pz) => (pz < 0 ? -pz * .85 : 0), folds = [[1.390, .085, .081, -.012], [1.404, .081, .077, -.010], [1.418, .073, .074, -.006], [1.427, .0720, .0765, -.002], [1.435, .0665, .0750, .003], [1.446, .0655, .0780, .006], [1.459, .0620, .0755, .009], [1.456, .0490, .0630, .008]];
  b.loft((lod ? folds.filter((_, i) => i % 2 === 0 || i === 7) : folds).map(([y, rx, rz, z]) => ring({ y, z, rx, rz, n: lod ? 9 : 24, dy: (px, pz) => rise(px, pz) * ss(1.392, 1.448, y) })), { capStart: false, capEnd: false });
}

function buildWoman(lod, look = {}) {
  distant = lod > 0;
  const L = womanLook(look), b = new Builder(), D = tailored(WOMAN, L, lod), W = skins(D, D.bones), H = headFor(D, look), front = frontOf(D.coat), back = backOf(D.coat), zip = !!L.cut, { cloth, skin } = L;

  b.skin = W.head;
  b.at({ y: D.headY, z: D.headZ, s: D.headS * L.headK }, () => { buildHead(b, H, lod, W); if (L.headscarf == null) { b.skin = W.hair; hairdo(b, H, lod, L.hairStyle, L.hair, L.hairAlt, !!L.hat && L.hat !== 'band'); } b.skin = W.head; headgear(b, H, lod, L); });
  if (L.headscarf != null) headscarf(b, D, H, W, lod, L.headscarf, L.headK); WEAR.behind(b, D, H, W, lod, L);
  b.skin = W.neck; b.paint(mix(skin, PAL.umber, .07));
  const nk = (y) => lerp(1, L.neck, ss(1.450, 1.470, y));
  neck(b, (lod ? [[1.37, .049, -.012], [1.46, .0432, -.008], [1.535, .0455, -.002]] : [[1.37, .049, -.012], [1.415, .0440, -.011], [1.452, .0428, -.009], [1.480, .0436, -.006], [1.508, .0448, -.003], [1.535, .0460, -.001]]).map(([y, r, z]) => [y, r * nk(y), z]), lod ? 7 : 16, .0022);

  b.skin = W.coat;
  if (zip) jacket(b, D, L, lod, front); else wrapCoat(b, D, L, lod, front, back);
  carried(b, D, L, lod, front);
  if (D.hem > .79) { b.skin = W.seat; b.paint(L.trousers); seat(b, D, lod, .076); }

  const fitted = [[-.038, .010, .012], [-.034, .031, .035], [-.022, .050, .055], [-.002, .0582, .0635], [.02, .0572, .0630], [.08, .0538, .0600], [.14, .0522, .0582], [.195, .0492, .0540, .03], [.236, .0465, .0502, -.09], [.266, .0470, .0510, .11], [.298, .0474, .0520, -.06], [.345, .0458, .0504, .04]];
  const plain = [...fitted, ...(zip ? [[.393, .0432, .0477], [.438, .0412, .0457], [.455, .0404, .0449], [.4875, .0398, .0443], [.4925, .0378, .0418], [.470, .032, .036], [.471, .015, .019]] : [[.418, .0435, .0482], [.4195, .0495, .0545], [.4530, .0505, .0555], [.4875, .0508, .0558], [.4925, .0478, .0523], [.470, .034, .038], [.471, .015, .019]])];
  const whole = thicker(L.quilt && L.sleeves == null ? padded(plain, .006) : plain, lerp(1, L.limb, .8)), arm = lod ? (L.quilt && L.sleeves == null ? thin(thin(whole)) : [0, 3, 6, 9, 12, 13, 16, 18].map((i) => whole[i])) : L.stripes && zip ? ringed(whole, L.stripes[1]) : zip && L.band != null ? crisp(whole, .447) : whole, dark = mix(PAL.umber, PAL.ink, .3), last = arm.length - 1;
  const cuff = (i) => (i >= last - (lod ? 0 : 1) ? dark : zip ? (L.band != null && arm[i][0] > .447 ? L.band : hoop(L, arm[i][0], lod)) : arm[i][0] > .4190 ? L.facing : null);
  const long = L.trainers != null; // trousers over trainers, or tucked into boots
  const legs = long ? [[.84, .0700, .0755], [.70, .0650, .0715], [.56, .0565, .0635, .001], [.475, .0515, .0585, .005], [.41, .0495, .0585, -.003], [.33, .0488, .0592, -.007], [.22, .0460, .0540, -.003], [.13, .0458, .053, .001], [.085, .0455, .057, .004, .10], [.083, .0425, .053, .004, .10], [.105, .034, .042, .002]]
    : [[.84, .0700, .0755], [.70, .0650, .0715], [.56, .0555, .0615, .001], [.475, .0495, .0560, .005], [.41, .0475, .0560, -.004], [.34, .0452, .0545, -.008], [.25, .0385, .0455, -.006], [.17, .0325, .036, -.004], [.12, .030, .033, -.003]];
  const leg = thicker(lod ? thin(legs) : legs, lerp(1, L.limb, long ? .7 : .4)); if (D.hem > .79) leg.unshift([D.hipY, .063, .069]);
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    b.skin = W.arm(s, false); b.paint(L.sleeves ?? cloth); sleeve(b, D, arm, lod ? 5 : 11, { capEnd: false, colorAt: cuff });
    b.skin = W.arm(s, true); hand(b, D, W, s, lod, L);
    b.skin = W.leg(s); b.paint(L.trousers); trouser(b, D, leg, lod ? 6 : 12, 0, { capEnd: false });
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
  if (L.headscarf == null) neckRings(b, lod ? [[1.395, .055], [1.436, .058], [1.456, .053], [1.434, .045]] : [[1.385, .0550], [1.410, .0550], [1.424, .0530], [1.4275, .0565], [1.4400, .0585], [1.4510, .0568], [1.4560, .0520], [1.4500, .0470], [1.4290, .0440]], -.011, .16, lod ? 8 : 18, { capStart: false, capEnd: false });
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
  const m = lod ? 14 : 28, hoop = (y, q) => Array.from({ length: m }, (_, j) => { const a = j / m * TAU, p = D.coat(a, y); return [p[0] + Math.cos(a) * q, y, p[2] + Math.sin(a) * q]; });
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
 * R = {x,y,z, rx,ry,rz}: x,z = pelvis offset, y = height of the hip joints. feet = [left, right], each {x, y, z, pitch, yaw, toe, roll} for the ankle; roll is for feet that lie on their side.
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
    const leg = q.clone().multiply(euler(t, 0, r)).multiply(euler(k, 0, 0)), e = new THREE.Euler().setFromQuaternion(leg.invert().multiply(euler(f.pitch, f.yaw, f.roll || 0)), 'YXZ');
    P.rot(p + 'Foot', e.x, e.y, e.z); P.rot(p + 'Toe', -f.toe, 0, 0);
    out.push({ t, k, r });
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
/** The coat hangs until a leg reaches it, then rides on that leg. R.seat = 1: they sit on it, so back and sides run forward under the thighs and never hang through the chair. */
function skirt(P, D, legs, R) {
  const A = D.hipY - D.kneeY, B = D.kneeY - D.ankleY, Z = coatDepth(D), seat = R.seat || 0;
  legs.forEach(({ t, k, r: aside = 0 }, i) => {
    const s = i ? -1 : 1, S = i ? 'R' : 'L', ky = A * Math.cos(t), kz = -A * Math.sin(t), c = Math.max(.3, Math.cos(t + k)), u = clamp((D.hipY - D.hem - ky) / (B * c));
    let f = .012, h = .018;
    for (const [y0, z, r] of [[ky, kz, D.legR], [ky + u * B * c, kz - u * B * Math.sin(t + k), D.calfR]]) {
      const y = Math.max(.05, y0); f = smax(f, Math.asin(clamp((z + r - Z['F' + S](D.hipY - y)) / y, -.8, .8)));
      h = smax(h, Math.asin(clamp((-z + r + Z['B' + S](D.hipY - y)) / y, -.8, .8)));
    }
    if (R.loose) f += R.loose * ss(-.05, .45, -t); // told() with loose: short jackets and wide skirts need the room too
    if (t < -.75) f = smax(f, Math.min(1.75, .28 - t) * ss(.75, 1.30, -t)); // crouching or sitting: the front lies along the thigh, or on the ground between the knees
    const level = -R.rz * .8, wide = s * clamp(s * aside - .07 + (R.loose || 0) * .5, 0, .5); // a step to the side takes that side of the coat along
    P.rot('coatF' + S, -f, 0, level + wide * .6); P.rot('coatB' + S, lerp(h, -1.24, seat), 0, (level + wide * .6) * (1 - seat)); P.rot('coat' + S, lerp((h - f) * .5, -1.32, seat), 0, (level + s * .02 + wide) * (1 - seat));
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
  const p = s > 0 ? 'l' : 'r', pos = (n) => D.at[p + n].clone(), v = (a) => new THREE.Vector3(a[0] * s, a[1], a[2]).normalize();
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
// ── fingers, eyes and lids: small movements that keep a figure from being a doll ──
const GRIPS = { // besides those of anatomy.js
  slab: { f: [[.08, .10, .06], [.06, .12, .08], [.10, .16, .10], [.20, .30, .16]], t: { fold: .30, c: [.15, .10] } }, // a telephone flat along palm and fingers, the thumb over its edge
  trigger: { f: [[.34, .78, .40], [1.10, 1.25, .60], [1.16, 1.32, .64], [1.20, 1.34, .62]], t: { fold: .80, c: [.40, .50] } },
  mug: { f: [[.44, .62, .34], [.48, .68, .36], [.52, .72, .38], [.58, .76, .40]], t: { fold: .62, c: [.30, .30] } }, // round something as thick as a paper cup
  cup: { f: [[.80, .95, .40], [.90, 1.05, .45], [1.00, 1.10, .50], [1.06, 1.12, .50]], t: { fold: .45, c: [.20, .20] } }, // round the other hand
};
const turned = new Map();
/** What the finger bones have to do to bring the resting hand into a pose. */
function fromRest(name) {
  let t = turned.get(name); if (t) return t;
  const H = GRIPS[name] || HAND.poses[name], tip = (f) => f[1] + .55 * f[2], mean = (fn) => [1, 2, 3].reduce((s, i) => s + fn(H.f[i]) - fn(EASY.f[i]), 0) / 3;
  t = { i1: H.f[0][0] - EASY.f[0][0], i2: tip(H.f[0]) - tip(EASY.f[0]), m1: mean((f) => f[0]), m2: mean(tip), fold: H.t.fold - EASY.t.fold, c: .75 * (H.t.c[0] - EASY.t.c[0]) + .45 * (H.t.c[1] - EASY.t.c[1]), out: H.t.out || 0 };
  turned.set(name, t); return t;
}
/** Fingers of one hand (s = 1 left, -1 right) on their way from rest to a pose: relaxed soft straight spread hold grip fist point pinch, slab trigger cup. */
function fingers(P, s, name, k = 1) {
  if (!(k > .001)) return; const p = s > 0 ? 'l' : 'r', t = fromRest(name);
  P.rot(p + 'Index1', 0, 0, -s * t.i1 * k); P.rot(p + 'Index2', 0, 0, -s * t.i2 * k); P.rot(p + 'Mid1', 0, 0, -s * t.m1 * k); P.rot(p + 'Mid2', 0, 0, -s * t.m2 * k);
  P.rot(p + 'Thumb', (.73 * t.c - t.out) * k, -s * (t.fold + .46 * t.c) * k, -s * .37 * t.c * k);
}
/** Eyes in the head: yaw + = to their left, pitch + = down. Small angles; the head does the rest. */
function eyes(P, yaw, pitch) { const y = clamp(yaw, -.32, .32), x = clamp(pitch, -.18, .20); P.rot('lEye', x, y, 0); P.rot('rEye', x, y, 0); }
/** Upper lids down by k: .2 = tired or looking down, 1 = shut. */
function lids(P, D, k) { if (!(k > .001)) return; const h = D.headS; for (const p of ['l', 'r']) P.move(p + 'Lid', 0, -LID * h * k, -LID_BACK * h * ss(0, .8, k)); }
/** Blinks at these phases, each on one baked frame of n, so that none falls between two. */
function blinks(P, D, ph, n, at) { let k = 0; for (const a of at) k = Math.max(k, 1 - Math.abs(ph - Math.round(a * n) / n) * n); lids(P, D, k); }

/** Takes down a pose on its way into the bake, so that a hand can be put on a place in the room whatever the trunk does. */
class Pose {
  constructor(P, D) { this.P = P; this.D = D; this.r = {}; this.m = {}; }
  rot(n, x = 0, y = 0, z = 0) { const a = this.r[n] || (this.r[n] = [0, 0, 0]); a[0] += x; a[1] += y; a[2] += z; this.P.rot(n, x, y, z); }
  move(n, x = 0, y = 0, z = 0) { const a = this.m[n] || (this.m[n] = [0, 0, 0]); a[0] += x; a[1] += y; a[2] += z; this.P.move(n, x, y, z); }
  chest() {
    const M = new THREE.Matrix4(), L = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), none = [0, 0, 0]; let o = new THREE.Vector3();
    for (const n of ['root', 'spine', 'chest']) { const p = this.D.at[n], m = this.m[n] || none, r = this.r[n] || none; M.multiply(L.compose(new THREE.Vector3(p.x - o.x + m[0], p.y - o.y + m[1], p.z - o.z + m[2]), euler(...r), one)); o = p; }
    return M;
  }
}
/**
 * Palm on a place, for a Pose. s = 1 left, -1 right; every x counts outward on that side. F = where the fingers point, N = where the palm faces, pole = where the elbow goes.
 * how: 'body' = on the person's own spot, measured on a man with his shoulders at 1.476 and fitted to this one; 'chest' = goes along with the chest; 'room' = metres as they are.
 * Call it after the trunk has been posed. w < 1 leaves the rest to the arm beneath. Returns the hand's turn, as reach() does.
 */
function touch(P, s, at, F, N, pole, w = 1, how = 'body') {
  if (w <= 0) return null; const D = P.D, p = s > 0 ? 'l' : 'r', k = D.arm, sh = D.at.lUpperArm.y, dir = (a) => new THREE.Vector3(a[0] * s, a[1], a[2]).normalize(), f = dir(F), n = dir(N), e = dir(pole); n.addScaledVector(f, -n.dot(f)).normalize();
  const T = how === 'room' ? new THREE.Vector3(at[0] * s, at[1], at[2]) : new THREE.Vector3(at[0] * s * k, sh - (1.476 - at[1]) * k, at[2] * k); T.addScaledVector(f, -.070 * D.handScale).addScaledVector(n, -.016 * D.handScale);
  if (how !== 'chest') { const M = P.chest(), q = new THREE.Quaternion().setFromRotationMatrix(M).invert(); T.applyMatrix4(M.invert()).add(D.at.chest); for (const d of [f, n, e]) d.applyQuaternion(q); }
  const l = P.m[p + 'UpperArm']; if (l) { T.x -= l[0]; T.y -= l[1]; T.z -= l[2]; }
  const out = (d) => [d.x * s, d.y, d.z]; return reach(part(P, w), D, s, [T.x * s / k, (sh - T.y) / k, T.z / k], out(e), out(f), out(n));
}

/** The telephone lies in the right palm; qH = what reach() gave the hand. Bone and hand share the forearm, so it needs no more than the way from the sleeve to the palm. Through part(P, k) it slides out on the way. */
function takeOut(P, D, qH) {
  const W = D.at.rHand, S = D.at.phone, o = new THREE.Vector3(...PHONE_AT).applyQuaternion(qH), e = new THREE.Euler().setFromQuaternion(qH, 'YXZ');
  P.move('phone', W.x - S.x + o.x, W.y - S.y + o.y, W.z - S.z + o.z); P.rot('phone', e.x, e.y, e.z);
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
        if (G.keep && s < 0) continue; // that hand is busy: keepHand()
        P.move(p + 'UpperArm', 0, G.hunch - G.drop * drop, 0);
        if (G.hold === 'folded') { const at = s > 0 ? [-.115, .215, .225] : [-.100, .250, .287]; at[1] += .004 * drop; reach(P, D, s, at, [.80, -1, .10], s > 0 ? [-1, .12, -.10] : [-1, .16, -.18], [0, -.10, -1]); fingers(P, s, 'soft'); continue; }
        if (G.hold === 'pockets') { reach(P, D, s, [.185, .430 + .004 * drop, .070 + .008 * Math.cos(u - .5)], [.55, .10, -1], [-.45, -.85, .12], [-.85, .35, -.35]); continue; }
        if (G.hold === 'back') { reach(P, D, s, [.050, .400 + .004 * drop + s * .012, -.205], [1, -.10, -.55], [-.75, -.65, 0], [0, .10, -1]); fingers(P, s, 'hold', .5); continue; }
        if (G.hold === 'strap' && s < 0) { reach(P, D, s, [.125, .185 + .004 * drop, .170], [.60, -1, -.10], [-.35, .88, -.10], [-.10, 0, -1]); fingers(P, s, 'hold'); continue; }
        if (G.hold === 'squeeze') { reach(P, D, s, [.085, .350 + .004 * drop - s * .020, .215 + s * .014], [.45, -1, -.45], [-.85, .20, .20], [0, -.15, -1]); fingers(P, s, 'soft'); continue; }
        if (G.hold === 'talk' && s !== G.side) { const y = Math.cos(w - .6); reach(P, D, s, [.165 + .020 * y, .245 - .030 * y, .270], [.55, -1, -.40], [-.10, .25, 1], [-.35, .90, 0]); fingers(P, s, 'soft'); continue; }
        if (G.hold === 'phone' && s < 0) { takeOut(P, D, reach(P, D, s, [.100, .290 + .007 * drop, .235], [.50, -1, -.35], [-.35, .45, .80], [0, .85, -.50])); fingers(P, s, 'slab'); P.rot('rThumb', .10 * Math.sin(6 * w), .08 * Math.sin(4 * w), 0); continue; }
        if (G.hold === 'cold') { if (s < 0) reach(P, D, s, [.045, .135 + .004 * drop, .205], [.60, -1, .10], [-.45, .85, -.15], [0, .15, -1]); else reach(P, D, s, [.055, .300 + .005 * drop, .205], [.90, -.70, 0], [-.97, .08, -.22], [0, 0, -1]); fingers(P, s, 'hold', .8); continue; }
        // Loose arm: it hangs a moment in front, and elbow and wrist drag behind the shoulder, so the hand draws a flat eight.
        const k = 1 + s * G.asym, sw = (l) => { const x = u - l; return Math.cos(x + .15 * Math.sin(x)); };
        P.rot(p + 'UpperArm', G.arm * k * sw(.14) - .045, s * (-.05 + .06 * sw(.45)), s * (-G.tuck + .032 * sw(.60)));
        P.rot(p + 'ForeArm', -(G.elbow - s * G.asym * .4 - G.elbowSwing * sw(.66)), -s * (.10 - .05 * sw(.80)), 0);
        P.rot(p + 'Hand', .11 * G.loose * Math.sin(u - .55) - .05, 0, -s * (.05 + .03 * Math.cos(u - 1.0)));
        P.rot(p + 'Mid1', 0, 0, -s * .07 * G.loose * Math.sin(u - 1.2)); P.rot(p + 'Index1', 0, 0, -s * .05 * G.loose * Math.sin(u - 1.5));
      }
    },
  };
}
/** The walk itself. glance = [yaw, pitch]: the same steps with the attention somewhere else, to be blended in at the same phase. twist = the whole body turned that far while the feet go straight on. */
const walk = (D, g, glance = null, twist = 0) => (ph, P) => {
  const w = TAU * ph, feet = g.feet(ph), R = g.hips(w); R.ry += twist * .34; plant(P, D, room(D, R, feet), feet); g.cloth(P, w); g.upper(P, w); const keep = () => { if (g.G.keep) g.G.keep(P, D, w, 1, g.G); }; // last, when the trunk is where it is going to be
  if (twist) { P.rot('spine', 0, twist * .30, 0); P.rot('chest', .03, twist * .36, 0); P.rot('neck', 0, -twist * .45, 0); P.rot('head', 0, -twist * .50, 0); eyes(P, -twist * .15, .04); }
  if (!glance) return keep();
  const k = g.G.hold === 'phone' ? .6 : 1, y = glance[0] * k, x = glance[1], up = Math.max(0, g.G.gaze);
  P.rot('spine', 0, y * .08, 0); P.rot('chest', x * .12, y * .15, 0); P.rot('neck', x * .30 - up * .35, y * .29, 0); P.rot('head', x * .58 - up * .50, y * .48, -y * .05); eyes(P, y * .35, x * .30); keep();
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
    g.cloth(part(P, k), w); g.upper(part(P, k), w); standUpper(part(P, 1 - k), Q, 0, 0, S, G.keep ? [1, 0] : [1, 1]);
    const tip = ss(.02, .32, t) * ss(.95, .45, t); P.rot('spine', .030 * tip, 0, 0); P.rot('head', -.022 * tip, 0, 0); // the chest goes first, the eyes stay level
    if (G.keep) G.keep(P, D, w, k, G);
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
    g.cloth(part(P, k), w); g.upper(part(P, k), w); standUpper(part(P, 1 - k), Q, 0, 0, S, G.keep ? [1, 0] : [1, 1]);
    const over = ss(.12, .40, t) * ss(.70, .42, t), back = ss(.48, .70, t) * ss(1, .74, t); P.rot('spine', .030 * over - .014 * back, 0, 0); P.rot('head', -.018 * over + .010 * back, 0, 0); // carried on, then back upright
    if (G.keep) G.keep(P, D, w, k, G);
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
    P.rot(p + 'Mid1', 0, 0, -s * k * (.05 + .04 * Math.sin(sway * 2 + s))); P.rot(p + 'Index1', 0, 0, -s * k * .04 * Math.sin(sway * 3 - s));
    P.rot(p + 'UpperArm', k * ((s > 0 ? .05 : -.03) + .008 * b), 0, k * (s * (-Q.tuck - .004 * b) + r * .15));
    P.rot(p + 'ForeArm', k * ((s > 0 ? -.17 : -.24) - .012 * w), -s * .12 * k, 0); P.rot(p + 'Hand', -.04 * k, 0, -s * .05 * k);
  }
}
function stance(P, D, Q, breath, sway, over = 0, arms = [1, 1]) {
  const feet = [Q.left, Q.right].map((f) => ({ x: f[0], y: D.ankleY, z: f[1], pitch: 0, toe: 0, yaw: f[2] })), R = room(D, standHips(D, Q, breath, sway, over), feet);
  plant(P, D, R, feet); standUpper(P, Q, breath, sway, R, arms);
}
const stand = (D, Q) => (ph, P) => { stance(P, D, Q, TAU * ph * 2, TAU * ph); const e = swell(.30, .33, .52, .55)(ph) - .7 * swell(.66, .69, .84, .87)(ph); eyes(P, .22 * e, .03 * e); P.rot('head', 0, .05 * e, 0); blinks(P, D, ph, 48, [.12, .54, .85]); };
/** The other leg takes over for a while. */
const waitShift = (D, Q) => (ph, P) => {
  const o = ss(.14, .33, ph) * ss(.94, .74, ph); stance(P, D, Q, TAU * ph * 2, TAU * ph, o);
  P.rot('head', .03 * o, -.10 * o * Math.sign(Q.look), 0); P.rot('neck', .02 * o, -.05 * o * Math.sign(Q.look), 0); eyes(P, -.18 * o * Math.sign(Q.look), .05 * o); blinks(P, D, ph, 48, [.15, .60, .92]);
};
/** Left wrist up, a look at the watch, down again. The eyes arrive after the hand and leave before it. */
const waitWatch = (D, Q) => (ph, P) => {
  const h = ss(.10, .34, ph) * ss(.94, .68, ph), e = ss(.20, .38, ph) * ss(.80, .62, ph); stance(P, D, Q, TAU * ph * 2, TAU * ph, 0, [1 - h, 1]);
  reach(part(P, h), D, 1, [.075, .255, .255], [.90, -.60, -.10], [-.95, .12, -.22], [0, -.55, -.80]); fingers(P, 1, 'hold', .7 * h); eyes(P, .06 * e, .14 * e); blinks(P, D, ph, 64, [.19, .63, .90]);
  P.rot('chest', .02 * e, .03 * e, 0); P.rot('neck', .15 * e, .06 * e, 0); P.rot('head', .25 * e, .12 * e, 0);
};
/** Up at the signal, then along the street for traffic. */
const waitLight = (D, Q) => (ph, P) => {
  const u = ss(.05, .19, ph) * ss(.52, .38, ph), a = ss(.42, .60, ph) * ss(.96, .80, ph), y = Q.look * .85 * a; stance(P, D, Q, TAU * ph * 2, TAU * ph);
  P.rot('spine', 0, y * .08, 0); P.rot('chest', -.02 * u + .02 * a, y * .18, 0); P.rot('neck', -.07 * u, y * .26, 0); P.rot('head', -.13 * u + .02 * a, y * .48, -.04 * a * Math.sign(y || 1)); eyes(P, y * .30, -.10 * u); blinks(P, D, ph, 56, [.03, .41, .81]);
};
/** Palms together against the cold, a few easy rubs, and down. */
const waitHands = (D, Q) => (ph, P) => {
  const h = ss(.06, .24, ph) * ss(.95, .76, ph), r = .022 * Math.sin(TAU * 11 * ph) * ss(.18, .30, ph) * ss(.80, .68, ph); stance(P, D, Q, TAU * ph * 2, TAU * ph, 0, [1 - h, 1 - h]);
  for (const s of [1, -1]) { reach(part(P, h), D, s, [.055, .300 - s * r * .4, .225 + s * r], [.80, -.80, -.20], [-.28, .45, .85], [-.95, 0, -.28]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .009 * h, 0); fingers(P, s, 'straight', .7 * h); }
  eyes(P, 0, .12 * h); blinks(P, D, ph, 96, [.16, .55, .88]); P.rot('chest', .03 * h, 0, 0); P.rot('neck', .06 * h, 0, 0); P.rot('head', .07 * h, 0, 0);
};
/** From the standing pose: the eyes go first, chest follows; up to the signs, a slow drift along them, and back. */
const look = (D, Q) => (ph, P) => {
  stance(P, D, Q, TAU * ph * 3, TAU * ph);
  const h = ss(.05, .27, ph) * ss(.93, .70, ph), c = ss(.10, .36, ph) * ss(.97, .75, ph), drift = Math.sin((ph - .5) * TAU) * h, y = Q.look;
  P.rot('spine', -.02 * c, y * .15 * c, 0); P.rot('chest', -.05 * c, y * .24 * c, 0);
  P.rot('neck', -.11 * h, y * .22 * h, 0); P.rot('head', -.27 * h + .02 * drift, y * .39 * h + .09 * drift, -.05 * h * Math.sign(y));
  P.rot('lUpperArm', .03 * c, 0, 0); P.rot('rUpperArm', -.03 * c, 0, 0); eyes(P, y * .35 * (h - c * .5) + .10 * drift, -.12 * h); blinks(P, D, ph, 64, [.05, .44, .71, .95]);
};

/** Rises between a and b, stays, falls between c and d. */
const swell = (a, b, c, d) => (t) => ss(a, b, t) * ss(d, c, t);
const legSize = (D) => (D.hipY - D.ankleY) / .881; // 1 on the man
/** A firm stance of its own: feet [x, z, turn] in metres on the man. */
const braced = (D, Q, left, right, { sink = 0, back = 0, tip = 0 } = {}) => { const k = legSize(D), f = ([x, z, turn]) => [x * k, z * k, turn]; return { ...Q, shift: 0, roll: 0, turn: 0, left: f(left), right: f(right), sink: sink * k, back: back * k, tip }; };
/** Heel raised by angle p with the ball of the foot on the ground: [ankle height, ankle forward]. */
const onBall = (D, p) => [D.ankleY * Math.cos(p) + D.ball * Math.sin(p), D.ankleY * Math.sin(p) + D.ball * (1 - Math.cos(p))];

/**
 * A real run: short contact under the body, both feet off the ground twice per cycle, heel folding up behind.
 * o.k = stride in leg lengths, off = share of the cycle a foot is down, ahead = where it lands, lift, lean, high and bob = height of the hips, twist, swing + elbow = arms, act(P, w, ph) = what this runner does besides.
 */
const RUN = 3.065;
function run(D, { k = RUN, off = .28, ahead = .306, lift = .34, lean = .07, high = .932, bob = .030, twist = 1, swing = .70, elbow = 1.42, tuck = .10, push = 1.10, act = null } = {}) {
  const leg = D.hipY - D.ankleY, stride = k * leg, z0 = ahead * leg, roll = off * .43;
  const on = (u) => {
    const p = u < .04 ? -.10 * (1 - u / .04) ** 2 : u > roll ? push * ((u - roll) / (off - roll)) ** 2 : 0, r = p < 0 ? D.heel : D.ball;
    return [D.ankleY * Math.cos(p) + r * Math.sin(p), z0 - stride * u + D.ankleY * Math.sin(p) + r * (1 - Math.cos(p)), p];
  };
  const cycle = step(on, (u) => on(u - 1), off, 1, lift * leg, .35);
  return (ph, P0) => {
    const P = new Pose(P0, D), w = TAU * ph, feet = [ph, ph + .5].map((u, i) => { const f = cycle(u - Math.floor(u)), s = i ? -1 : 1; return { x: s * .040, y: f[0], z: f[1], pitch: f[2], toe: f[3], yaw: s * .05 }; });
    plant(P, D, room(D, { x: .010 * Math.sin(w + .6), y: D.ankleY + leg * (high + bob * Math.cos(2 * TAU * (ph - .39))), z: 0, rx: lean, ry: -.15 * twist * Math.cos(w - .15), rz: .035 * Math.sin(w + .6) }, feet), feet);
    const nod = (l) => .020 * Math.cos(2 * w - l), turn = (l) => twist * Math.cos(w - l), up = lean + .015;
    P.rot('spine', lean + .005 + nod(1.2), .13 * turn(.25), -.022 * Math.sin(w + .4)); P.rot('chest', lean * .8 + nod(1.6), .18 * turn(.40), -.016 * Math.sin(w + .2));
    P.rot('neck', -up - nod(1.9) * .8, -.07 * turn(.5), 0); P.rot('head', -up - nod(2.2) * .8, -.08 * turn(.6), .008 * Math.sin(w));
    const arms = act ? act(P, w, ph) : null;
    for (const [p, s, u] of [['l', 1, w], ['r', -1, w + PI]]) {
      const c = (l) => Math.cos(u - l), q = arms ? arms[s > 0 ? 0 : 1] : 1; P.move(p + 'UpperArm', 0, .006 + .006 * Math.cos(2 * w - 1), 0); if (q <= 0) continue;
      P.rot(p + 'UpperArm', (.12 + swing * c(.12)) * q, -s * .08 * q, s * (tuck + .04 * c(.5)) * q); P.rot(p + 'ForeArm', -(elbow - .26 * c(.45)) * q, -s * .34 * q, 0); P.rot(p + 'Hand', (-.10 + .10 * c(.8)) * q, 0, -s * .06 * q); fingers(P, s, 'hold', .85 * q);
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
  fingers(P, -1, 'trigger'); fingers(P, 1, 'cup'); if (brace > 0) P.rot('rIndex2', 0, 0, .45 * brace); eyes(P, 0, .02); lids(P, D, .10 + .55 * kick);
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
  fingers(P, 1, 'soft', h); fingers(P, -1, 'spread', jolt); fingers(P, -1, 'hold', bow * .6); lids(P, D, Math.max(.95 * swell(.02, .10, .16, .30)(t), .5 * bow));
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
    for (const [p, s, l, m] of [['l', 1, 0, .80], ['r', -1, .03, 1.12]]) { P.rot(p + 'UpperArm', swing(t - l), 0, s * open(t - l) * m); P.rot(p + 'ForeArm', bend(t - l * 1.5), -s * .20 * q, 0); P.rot(p + 'Hand', -.10 * q, 0, 0); fingers(P, s, 'spread', swell(.05, .20, .62, .84)(t)); }
    lids(P, D, Math.max(.8 * swell(.03, .10, .14, .30)(t), ss(.70, .90, t)));
  };
}
/** The end of the fall, held. */
const dead = (D, Q) => { const f = fall(D, Q); return (ph, P) => f(1, P); };

/** Down on the haunches, arms over the head, one careful look up. */
const cower = (D, Q) => (ph, P) => {
  const w = TAU * ph, peek = swell(.52, .64, .74, .88)(ph), shy = .006 * Math.sin(6 * w);
  stance(P, D, braced(D, Q, [.125, .070, .22], [-.135, -.090, -.34], { sink: .37 + .012 * Math.sin(w), back: .085, tip: .28 }), 2 * w, w, 0, [0, 0]);
  P.rot('spine', .36 - .04 * peek, .04 * Math.sin(w), 0); P.rot('chest', .25 - .05 * peek + shy, 0, 0); P.rot('neck', .16 - .22 * peek, 0, 0); P.rot('head', .24 - .30 * peek, -.16 * peek, 0);
  for (const s of [1, -1]) { reach(P, D, s, [.112, -.205 + .05 * peek + shy, .055], [.75, -.15, 1], [-.55, .80, -.05], [-.80, -.55, 0]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .020, .006); fingers(P, s, 'spread', .5); }
  eyes(P, -.15 * peek, -.15 * peek); lids(P, D, .85 * (1 - peek));
};

/** The telephone at the right ear, a little further out when there is hair to go round. */
function atEar(P, D) { takeOut(P, D, reach(P, D, -1, [.121 + (D.her ? .016 : 0), -.098, .050], [.85, -1, .30], [-.10, .95, -.10], [-1, 0, -.05])); P.move('rUpperArm', 0, .010, 0); fingers(P, -1, 'slab'); }
/** A call: phone at the right ear, the left hand talking along now and then, weight changing legs. */
const phone = (D, Q) => (ph, P) => {
  const w = TAU * ph, o = swell(.30, .46, .74, .92)(ph), g = Math.max(swell(.08, .16, .24, .33)(ph), .8 * swell(.52, .60, .67, .77)(ph)), beatOf = .5 - .5 * Math.cos(w * 8), yes = .035 * Math.sin(w * 4) * swell(.36, .42, .48, .54)(ph);
  stance(P, D, Q, 2 * w, w, o, [1 - g, 0]);
  atEar(P, D);
  reach(part(P, g), D, 1, [.150, .270 - .025 * beatOf, .255], [.60, -1, -.30], [-.15, .20, 1], [-.35, .90, 0]); fingers(P, 1, 'soft', g); eyes(P, .18 * Math.sin(w * 2), .08); blinks(P, D, ph, 64, [.09, .35, .58, .82]);
  P.rot('chest', .03, .05 * Math.sin(w), 0); P.rot('neck', .05 + yes, .08 * Math.sin(w), .035); P.rot('head', .06 + yes, .14 * Math.sin(w), .055);
};

/** The right arm goes out from the shoulder and insists; weight and eyes go with it. */
const point = (D, Q) => (ph, P) => {
  const w = TAU * ph, jab = swell(.10, .20, .24, .40)(ph) + .7 * swell(.42, .51, .55, .70)(ph);
  stance(P, D, braced(D, Q, [.095, .120, .06], [-.125, -.110, -.42], { sink: .018 + .006 * jab, back: -.022 - .012 * jab }), 2 * w, w, 0, [.8, 0]);
  P.rot('spine', .035 + .020 * jab, .06, 0); P.rot('chest', -.020 + .015 * jab, .14 + .03 * jab, .02); P.rot('neck', -.02, -.08, 0); P.rot('head', .01 - .02 * jab, -.12, 0);
  reach(P, D, -1, [.075, .035 - .012 * jab, .500 + .030 * jab], [.80, -.70, 0], [-.22, .02, 1], [-.75, -.65, 0]); P.move('rUpperArm', 0, .008, .012 + .010 * jab); P.rot('lForeArm', -.18, 0, 0); fingers(P, -1, 'point'); fingers(P, 1, 'hold', .7); eyes(P, 0, .02); blinks(P, D, ph, 44, [.06, .75]);
};

/** Open palms beside the head, elbows low, shoulders drawn up. */
const handsUp = (D, Q) => (ph, P) => {
  const w = TAU * ph, b = Math.sin(2 * w), glance = .16 * Math.sin(w);
  stance(P, D, braced(D, Q, [.095, .010, .12], [-.115, -.045, -.22], { sink: .012 }), 2 * w, w, 0, [0, 0]);
  P.rot('spine', -.02, 0, 0); P.rot('chest', -.03, glance * .15, 0); P.rot('neck', .03, glance * .35, 0); P.rot('head', .02, glance * .6, 0);
  for (const s of [1, -1]) { reach(P, D, s, [.300, -.235 - .006 * b - s * .010 * Math.sin(w), .110], [1, -.80, -.25], [.06, 1, .10], [0, -.05, 1]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .020, 0); fingers(P, s, 'spread', .8); }
  eyes(P, -glance * 1.2, 0); blinks(P, D, ph, 40, [.10, .26, .62]);
};

/** Two fists on somebody's sleeves: the body hangs back and pulls, then gathers itself for the next one. */
const grab = (D, Q) => (ph, P) => {
  const w = TAU * ph, tug = swell(.08, .36, .50, .94)(ph), side = .5 * Math.sin(w);
  stance(P, D, braced(D, Q, [.120, .150, .10], [-.140, -.150, -.42], { sink: .055 + .035 * tug, back: .010 + .055 * tug, tip: .03 }), w, w, 0, [0, 0]);
  P.rot('spine', .11 - .17 * tug, .05 * side, 0); P.rot('chest', .05 - .06 * tug, .10 * side, .03 * side); P.rot('neck', -.05 + .09 * tug, 0, 0); P.rot('head', -.03 + .10 * tug, -.08 * side, 0);
  for (const s of [1, -1]) { reach(P, D, s, [.130, .085 - .010 * tug, .435 - .085 * tug + s * .018 * side], [1, -.55, -.10], [-.25, -.05, 1], [-.95, -.30, 0]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .008, .012 - .014 * tug); fingers(P, s, 'fist', .9); }
  lids(P, D, .30 * tug);
};

/** An argument with somebody in front: the right hand counts points, both hands ask why, a shake of the head, and again. */
const argue = (D, Q) => (ph, P) => {
  const w = TAU * ph, both = swell(.46, .54, .68, .78)(ph), right = swell(.03, .11, .38, .48)(ph) * (1 - both), chop = Math.sin(PI * clamp((ph - .11) / .27) * 3) ** 2, o = swell(.40, .52, .84, .98)(ph), no = .10 * Math.sin(w * 6) * swell(.70, .76, .86, .94)(ph), lean = right * (.5 + .5 * chop);
  stance(P, D, Q, 2 * w, w, o, [1 - both, 1 - both - right]);
  P.rot('spine', .05 * lean - .03 * both, .02 * lean, 0); P.rot('chest', .05 * lean - .05 * both, .07 * lean, 0); P.rot('neck', .02 * lean - .02 * both, no * .4, .02 * both); P.rot('head', .05 * lean * chop - .02 * both, no, .05 * both);
  reach(part(P, right), D, -1, [.110, .205 + .045 * chop, .330 + .035 * chop], [.60, -1, -.30], [-.15, .25 - .35 * chop, 1], [-1, .15, 0]);
  fingers(P, -1, 'point', right * .55); fingers(P, -1, 'spread', both * .7); fingers(P, 1, 'spread', both * .7); eyes(P, -no * .8, 0); blinks(P, D, ph, 76, [.09, .50, .80]);
  if (both > 0) for (const s of [1, -1]) { reach(part(P, both), D, s, [.300, .235, .270], [.40, -1, -.40], [.35, .15, 1], [-.20, 1, -.10]); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .016 * both, 0); }
};

/** Easy two-step to street music: weight side to side, the free foot drawn in, a bounce on every beat. */
const dance = (D, Q) => (ph, P) => {
  const k = legSize(D), w = TAU * ph, bounce = .5 - .5 * Math.cos(4 * w), R = { x: .058 * k * osc(w), y: D.ankleY + (D.hipY - D.ankleY) * .978 - .022 * k * bounce, z: 0, rx: .03, ry: .09 * Math.sin(w - .3), rz: .050 * osc(w - .1) };
  const feet = [1, -1].map((s) => { const p0 = s > 0 ? .5 : 0, i = swell(.02 + p0, .20 + p0, .28 + p0, .47 + p0)(ph), p = .42 * i, a = onBall(D, p); return { x: s * k * (.135 - .080 * i), y: a[0] + .026 * k * (bell(ph - p0 - .11, .055) + bell(ph - p0 - .375, .055)), z: s * .015 * k + a[1], pitch: p, toe: p, yaw: s * .18 }; });
  plant(P, D, room(D, R, feet), feet);
  P.rot('spine', .04 + .020 * Math.cos(4 * w - .5), .06 * Math.sin(w - .6), -R.rz * .9); P.rot('chest', .01 + .020 * Math.cos(4 * w - .9), .13 * Math.sin(w - .8), -.045 * osc(w - .5)); P.rot('neck', .02 * Math.cos(4 * w - 1.3), -.06 * Math.sin(w - .9), .02 * osc(w - .7)); P.rot('head', .02 + .035 * Math.cos(4 * w - 1.6), -.09 * Math.sin(w - 1), .025 * osc(w - .9));
  for (const [p, s] of [['l', 1], ['r', -1]]) { const x = Math.sin(w - .5 + (s > 0 ? 0 : PI)); P.rot(p + 'UpperArm', -.22 + .26 * x, 0, s * (.17 + .04 * bounce)); P.rot(p + 'ForeArm', -1.10 - .28 * Math.sin(w - .9 + (s > 0 ? 0 : PI)), -s * .28, 0); P.rot(p + 'Hand', .08 * Math.cos(4 * w - 1.2), 0, -s * .08); P.move(p + 'UpperArm', 0, .008 * bounce, 0); fingers(P, s, 'hold', .75); }
  lids(P, D, .18); blinks(P, D, ph, 60, [.62]);
};

/** On the ground, back to a wall, knees drawn up, forearms on the knees. The seat is at the origin's height; the back is about .3 m behind it. */
const sit = (D, Q) => (ph, P) => {
  const k = legSize(D), w = TAU * ph, b = Math.sin(2 * w), y = .55 * swell(.30, .42, .62, .76)(ph);
  plant(P, D, { x: 0, y: .165, z: -.15 * k, rx: -.10, ry: 0, rz: 0, seat: .92 }, [1, -1].map((s) => ({ x: s * .135 * k, y: D.ankleY, z: (s > 0 ? .34 : .30) * k, pitch: 0, toe: 0, yaw: s * .16 })));
  P.rot('spine', .20, 0, 0); P.rot('chest', .12 - .014 * b, y * .12, 0); P.rot('neck', .10 - .10 * Math.abs(y) + .006 * b, y * .34, 0); P.rot('head', .10 - .16 * Math.abs(y), y * .54, .03);
  reach(P, D, 1, [.150, .055 + .004 * b, .320], [1, -.45, -.10], [-.35, -.70, .60], [-.15, -.60, -.75]); reach(P, D, -1, [.140, .075 + .004 * b, .300], [1, -.45, -.10], [-.50, -.55, .60], [-.15, -.65, -.70]);
  eyes(P, y * .3, .10 - .12 * Math.abs(y)); lids(P, D, .15); blinks(P, D, ph, 44, [.10, .48, .80]);
};

/** Filming with both hands at eye height, a slow pan and a small adjustment. */
const film = (D, Q) => (ph, P) => {
  const w = TAU * ph, pan = Math.sin(w), fix = swell(.60, .66, .70, .78)(ph);
  stance(P, D, Q, 2 * w, w, 0, [0, 0]);
  P.rot('spine', -.02, .05 * pan, 0); P.rot('chest', -.03, .11 * pan, 0); P.rot('neck', .02, .02 * pan, 0); P.rot('head', .01 + .05 * fix, .03 * pan, .03 * fix);
  takeOut(P, D, reach(P, D, -1, [.050, -.130, .330], [.80, -1, -.10], [-.22, .96, .10], [-.30, -.08, -.95])); reach(P, D, 1, [.085 + .025 * fix, -.090 + .02 * fix, .345 - .02 * fix], [.80, -1, -.10], [-.55, .80, .10], [-.45, .05, -.90]);
  fingers(P, -1, 'slab'); fingers(P, 1, 'pinch', .8); blinks(P, D, ph, 44, [.22, .70]);
};

// ───────────────────────── telling a clip ─────────────────────────
// Most of what people do while they stand is written as rows: at this second the hand is here, the weight there, the eyes on that. told() makes
// one body of it: legs that keep their footprints, breath, and an attention that moves eyes first, then head, then chest.
const lineOf = (rows) => { const R = rows.map((r) => [...r]); return curve([[R[0][0] - 1, ...R[0].slice(1)], ...R, [R[R.length - 1][0] + 1, ...R[R.length - 1].slice(1)]]); };
/** Rows [second, yaw, pitch] of what somebody looks at. Returns (P, t): the eyes are there at once, the head half a second later, the chest last and least. pace < 1 for somebody who has been startled. */
function attention(rows, pace = 1) {
  const way = (lag, w) => (t) => { let y = rows[0][1], x = rows[0][2]; for (let i = 1; i < rows.length; i++) { const k = ss(rows[i][0] + lag, rows[i][0] + lag + w, t); y += (rows[i][1] - rows[i - 1][1]) * k; x += (rows[i][2] - rows[i - 1][2]) * k; } return [y, x]; };
  const E = way(0, .14 * pace), H = way(.08 * pace, .52 * pace), C = way(.22 * pace, .85 * pace);
  return (P, t) => {
    const e = E(t), h = H(t), c = C(t);
    P.rot('spine', 0, c[0] * .10, 0); P.rot('chest', c[1] * .10, c[0] * .20, 0); P.rot('neck', h[1] * .32, h[0] * .27, 0); P.rot('head', h[1] * .48, h[0] * .36, -h[0] * .05);
    eyes(P, e[0] - c[0] * .30 - h[0] * .63, e[1] - c[1] * .10 - h[1] * .80); return e;
  };
}
/** Rows [second, share of the arm 0..1, [outward, drop below the shoulder, ahead], fingers, palm, pose of the fingers, elbow]. Two equal rows hold the hand still between them. */
function handWay(rows) {
  let pole = [.70, -1, -.30]; const R = rows.map(([t, w, at, F, N, pose = 'relaxed', to]) => ({ t, w, at, F: unit(F), N: unit(N), pose, pole: pole = to || pole })), l3 = (a, b, k) => [0, 1, 2].map((i) => lerp(a[i], b[i], k));
  return (t) => {
    let i = R.length - 1; while (i > 0 && R[i].t > t) i--; const a = R[i], b = R[Math.min(i + 1, R.length - 1)], k = b === a || t <= a.t ? 0 : ss(0, 1, (t - a.t) / (b.t - a.t));
    return { w: lerp(a.w, b.w, k), at: l3(a.at, b.at, k), F: l3(a.F, b.F, k), N: l3(a.N, b.N, k), pole: l3(a.pole, b.pole, k), a: a.pose, b: b.pose, k };
  };
}
/** Lays one hand on its way; the phone comes along when it is asked for. */
function handAt(P, D, s, q, phone = false) {
  if (q.w <= .001) return; const p = part(P, q.w), turn = reach(p, D, s, q.at, q.pole, q.F, q.N); if (phone) takeOut(p, D, turn); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .012 * q.w * ss(.20, -.05, q.at[1]), 0);
  if (q.a === q.b) fingers(P, s, q.a, q.w); else { fingers(P, s, q.a, q.w * (1 - q.k)); fingers(P, s, q.b, q.w * q.k); }
}
/** A place on the face for handWay(): the hand touches [outward, height, ahead] in head units (chin 0, eyes .117, face front near .10) with the point L down its length. */
function onFace(D, at, F, N, L, pose = 'soft', pole = [.8, -1, 0]) {
  const f = unit(F); let n = unit(N); n = unit(add(n, f, -dot(n, f))); const h = D.handScale, T = [at[0] * D.headS, D.headY + at[1] * D.headS - D.shoulder[1], D.headZ + at[2] * D.headS], w = add(add(T, f, -L * h), n, -.018 * h);
  return [[w[0] / D.arm, -w[1] / D.arm, w[2] / D.arm], F, N, pose, pole];
}
/** Rows [second, outward, lift, ahead, pitch, turn] of one foot against its own print: + pitch stands on the ball, - on the heel. */
function footAt(D, q, s, r) {
  const k = legSize(D), [dx, up, dz, p, turn] = r, piv = p < 0 ? D.heel : D.ball, c = Math.cos(p), n = Math.sin(p);
  return { x: q[0] + s * dx * k, y: D.ankleY * c + piv * n + up * k, z: q[1] + dz * k + D.ankleY * n + piv * (1 - c), pitch: p, toe: Math.max(0, p) * ss(.05, 0, up), yaw: q[2] + s * turn };
}
/**
 * dur seconds long. T = { breaths, over, hip, body, see, pace, l, r, lf, rf, blink, phone, also }, all rows in seconds:
 *   over [t, 0..1] weight onto the right leg · hip [t, x, sink, z, rx, ry, rz] metres on the man · body [t, spine x y z, chest x y z] · see: attention · l, r: hands · lf, rf: feet
 *   keep(P, t, D): a right hand that never comes down (a stick) · also(P, t, D, ph): whatever rows cannot say, with busy(t) (busyL: the left alone) = the share of both arms it takes for itself. spec may be a function of (D, Q), because he and she do not do it the same way. A clip starts and ends in the standing pose when its rows do.
 */
const told = (spec) => (D, Q, dur, frames, once) => {
  const T = typeof spec === 'function' ? spec(D, Q) : spec, n = once ? frames - 1 : frames, k = legSize(D), breaths = T.breaths ?? Math.max(1, Math.round(dur / 3.3)), row = (r) => (r ? lineOf(r) : null), over = row(T.over), hip = row(T.hip), body = row(T.body), lf = row(T.lf), rf = row(T.rf), l = T.l && handWay(T.l), r = T.r && handWay(T.r), see = attention(T.see || [[0, 0, 0]], T.pace);
  const still = [0, 0, 0, 0, 0], wink = (T.blink || [dur * .13, dur * .52, dur * .86]).map((t) => t / dur), rest = T.sway ?? 1;
  return (ph, P0) => {
    const P = new Pose(P0, D), t = ph * dur, a = l && l(t), b = r && r(t), breath = TAU * ph * breaths, sway = TAU * ph * rest, H = standHips(D, Q, breath, sway, over ? over(t)[0] : 0);
    const feet = [footAt(D, Q.left, 1, lf ? lf(t) : still), footAt(D, Q.right, -1, rf ? rf(t) : still)];
    if (hip) { const h = hip(t); H.x += h[0] * k; H.y -= h[1] * k; H.z += h[2] * k; H.rx += h[3]; H.ry += h[4]; H.rz += h[5]; }
    H.loose = T.loose || 0; plant(P, D, room(D, H, feet), feet); standUpper(P, Q, breath, sway, H, [1 - (a ? a.w : T.busyL ? T.busyL(t) : T.busy ? T.busy(t) : 0), 1 - (T.keep ? 1 : b ? b.w : T.busy ? T.busy(t) : 0)]);
    if (body) { const c = body(t); P.rot('spine', c[0], c[1], c[2]); P.rot('chest', c[3], c[4], c[5]); }
    see(P, t); if (T.keep) T.keep(P, t, D); if (T.also) T.also(P, t, D, ph); if (a) handAt(P, D, 1, a); if (b) handAt(P, D, -1, b, T.phone); blinks(P, D, ph, n, wink);
  };
};

// ───────────────────────── standing about ─────────────────────────
// Places a hand knows: [[outward, drop below the shoulder, ahead], fingers, palm, pose, elbow], metres on the man.
const HIP = [[.215, .430, -.020], [-.25, -.45, .85], [-1, .10, -.10], 'hold', [1, 0, -.80]], POCKET = [[.185, .430, .070], [-.45, -.85, .12], [-.85, .35, -.35], 'straight', [.55, .10, -1]];
const CLASP = { l: [[.075, .445, .205], [-.78, -.60, .10], [0, -.12, -1], 'hold', [1, -.25, -.60]], r: [[.080, .425, .240], [-.80, -.58, .05], [0, -.12, -1], 'hold', [1, -.25, -.60]] };
const BEHIND = { l: [[.050, .410, -.200], [-.75, -.65, 0], [0, .10, -1], 'hold', [1, -.10, -.55]], r: [[.050, .390, -.222], [-.75, -.65, 0], [0, .10, -1], 'relaxed', [1, -.10, -.55]] };
const FOLD = { l: [[-.115, .215, .225], [-1, .12, -.10], [0, -.10, -1], 'soft', [.80, -1, .10]], r: [[-.100, .250, .287], [-1, .16, -.18], [0, -.10, -1], 'soft', [.80, -1, .10]] };
const OPEN = [[.160, .255, .270], [-.15, .15, 1], [-.20, .95, -.10], 'soft', [.60, -1, -.35]], CUPPED = [[-.030, .290, .200], [-1, .10, 0], [0, .35, -.90], 'soft', [.90, -.60, -.10]]; // CUPPED: a forearm across the belly that carries the other elbow
const WATCH = [[.075, .255, .255], [-.95, .12, -.22], [0, -.55, -.80], 'hold', [.90, -.60, -.10]]; // left wrist up, its face to the eyes
const BELLY = [[-.010, .335, .200], [-1, .10, 0], [0, 0, -1], 'soft', [.90, -.60, -.10]], EAR = (D) => [[.121 + (D.her ? .016 : 0), -.098, .050], [-.10, .95, -.10], [-1, 0, -.05], 'slab', [.85, -1, .30]];
/** The same place a little further on: [outward, down, ahead]. */
const off = (p, x, y, z, pose = p[3]) => [[p[0][0] + x, p[0][1] + y, p[0][2] + z], p[1], p[2], pose, p[4]];
/** On at a, there from b to c, gone at d. */
const spell = (a, b, c, d, p) => [[a, 0, ...p], [b, 1, ...p], [c, 1, ...p], [d, 0, ...p]];
/** A small thing done n times between two seconds, as rows made by f(second, k) with k = 0 at rest and 1 at its height. */
const again = (t0, t1, n, f) => Array.from({ length: 2 * n + 1 }, (_, i) => f(lerp(t0, t1, i / (2 * n)), i % 2));
const wobble = (t, hz, a, b, c, d) => Math.sin(TAU * hz * t) * ss(a, b, t) * ss(d, c, t);

// He keeps a hand in his pocket, she puts one on her hip.
const stand2 = told((D) => ({
  over: [[0, 0], [1.2, 0], [2.4, .12], [6.8, .12], [8.2, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.6, .020, 0, .020, .040, .04, -.020], [7.2, .020, 0, .020, .040, .02, -.020], [8.7, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [1.5, .50, .02], [3.9, -.38, .10], [6.3, 0, 0]], r: spell(.5, 1.6, 7.5, 8.7, D.her ? HIP : POCKET), blink: [1.52, 3.95, 5.4, 8.3],
}));
// Hands folded in front; the weight goes over, up on the toes and down again.
const TOES = [[0, 0, 0, 0, 0, 0], [5.3, 0, 0, 0, 0, 0], [5.75, 0, 0, 0, .27, 0], [6.1, 0, 0, 0, .27, 0], [6.6, 0, 0, 0, 0, 0]];
const stand3 = told((D) => ({
  over: [[0, 0], [.8, 0], [2.0, 1], [4.4, 1], [5.3, .5], [6.6, .5], [7.9, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [5.3, 0, 0, 0, 0, 0, 0], [5.75, 0, -.022, .012, 0, 0, 0], [6.1, 0, -.022, .012, 0, 0, 0], [6.6, 0, 0, 0, 0, 0, 0]], lf: TOES, rf: TOES,
  see: [[0, 0, 0], [1.0, -.30, .22], [3.0, .42, -.05], [5.0, 0, .02], [6.8, 0, 0]], l: spell(.5, 1.7, 7.0, 8.1, D.her ? CUPPED : CLASP.l), r: D.her ? spell(4.1, 4.9, 6.2, 7.2, HIP) : spell(.6, 1.8, 6.9, 8.0, CLASP.r), blink: [1.05, 3.05, 5.7, 7.6],
}));
// Hands behind the back, chest open, a look up and about.
const stand4 = told({
  over: [[0, 0], [1.4, 0], [2.8, 1], [6.2, 1], [7.8, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.8, -.020, 0, 0, -.050, 0, 0], [7.6, -.020, 0, 0, -.050, 0, 0], [9.0, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [1.6, -.52, -.14], [4.0, .30, -.22], [5.6, .55, .02], [7.6, 0, 0]], l: spell(.4, 1.6, 7.8, 9.1, BEHIND.l), r: spell(.5, 1.7, 7.7, 9.0, BEHIND.r), blink: [1.65, 4.05, 5.62, 7.7],
});
// Something behind: a turn of the whole body over the right shoulder.
const look2 = told({
  over: [[0, 0], [.5, 0], [1.4, .65], [2.7, .65], [4.2, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.5, 0, 0, 0, 0, 0, 0], [1.4, 0, .004, 0, 0, -.16, 0], [2.7, 0, .004, 0, 0, -.16, 0], [4.2, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.35, -1.28, .02], [1.9, -1.02, -.06], [3.0, 0, 0]], blink: [.42, 3.05, 4.6],
});
// A hand over the eyes, looking far down the street.
const look3 = told((D) => ({
  body: [[0, 0, 0, 0, 0, 0, 0], [1.4, .030, 0, 0, .020, 0, 0], [4.8, .030, 0, 0, .020, 0, 0], [6.3, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.5, .22, -.06], [2.3, .52, -.04], [3.7, .05, -.08], [5.0, 0, 0]],
  r: spell(.5, 1.4, 4.7, 5.9, onFace(D, [-.012, .150, .122], [-1, .10, .04], [0, -1, .22], .130, 'straight', [1, -.45, .25])), l: D.her ? spell(.7, 1.6, 4.9, 6.1, HIP) : null, blink: [.55, 2.2, 5.05],
}));

// Talking. The one they talk to stands straight ahead; the eyes leave that face to think and come back to finish.
const talkA = told({
  over: [[0, 0], [3.4, 0], [4.6, .8], [6.0, .8], [7.4, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.9, .030, 0, 0, .030, -.05, 0], [3.0, .020, 0, 0, .020, .06, 0], [5.4, -.010, 0, 0, -.020, 0, 0], [7.2, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [2.5, .42, -.12], [3.4, 0, 0], [5.5, -.24, .08], [6.2, 0, 0]],
  r: [[.2, 0, ...OPEN], [.9, 1, ...OPEN], [1.25, 1, ...off(OPEN, 0, .035, .030)], [1.6, 1, ...OPEN], [1.95, 1, ...off(OPEN, .010, .040, .035)], [2.4, 1, ...off(OPEN, .070, -.020, -.020, 'spread')], [3.5, 1, ...off(OPEN, .070, -.020, -.020, 'spread')], [4.6, 0, ...OPEN]],
  l: [[3.9, 0, ...OPEN], [4.7, 1, ...OPEN], [5.0, 1, ...off(OPEN, .020, .030, .020)], [5.4, 1, ...off(OPEN, .030, -.010, .010)], [5.9, 1, ...off(OPEN, .030, -.010, .010)], [6.9, 0, ...OPEN]], blink: [.8, 2.55, 3.45, 5.6, 7.0],
  also(P, t) { const y = .06 * (swell(.9, 1.2, 1.3, 1.6)(t) + swell(1.6, 1.9, 2.0, 2.3)(t) + swell(4.8, 5.0, 5.1, 5.4)(t)); P.rot('head', y, 0, 0); P.rot('neck', y * .5, 0, 0); },
});
const SHAPE = [[.120, .240, .285], [-.10, .30, 1], [-1, 0, -.10], 'soft', [.80, -1, -.20]], BIT = [[.130, .130, .290], [-.40, .60, .70], [-.80, -.10, -.40], 'pinch', [.80, -1, -.20]];
const talkB = told((D) => ({ // the size of a thing in the air, then only the smallest part of it between two fingers
  over: [[0, 0], [1.6, 0], [2.8, 1], [6.4, 1], [7.8, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.0, .040, 0, 0, .040, 0, 0], [3.4, .010, .04, 0, 0, .06, 0], [5.8, .030, -.02, 0, .030, -.05, 0], [7.8, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.5, 0, .28], [1.6, 0, 0], [3.5, .5, -.06], [4.5, 0, 0], [5.4, -.1, .25], [6.3, 0, 0]],
  l: [[.2, 0, ...SHAPE], [1.0, 1, ...SHAPE], [1.7, 1, ...off(SHAPE, .090, -.010, .010, 'spread')], [2.4, 1, ...off(SHAPE, -.010, .020, .020)], [3.0, 1, ...off(SHAPE, .020, .030, 0)], [4.1, 0, ...SHAPE]],
  r: [[.2, 0, ...SHAPE], [1.0, 1, ...SHAPE], [1.7, 1, ...off(SHAPE, .090, -.010, .010, 'spread')], [2.4, 1, ...off(SHAPE, -.010, .020, .020)], [3.6, 1, ...off(SHAPE, .120, 0, -.020, 'spread')], [4.5, 1, ...off(SHAPE, .120, 0, -.020, 'spread')], [5.3, 1, ...BIT], [6.3, 1, ...off(BIT, 0, .010, .010)], [7.6, 0, ...SHAPE]],
  also(P, t) { const no = .07 * wobble(t, D.her ? 1.5 : 1.3, 3.5, 3.8, 4.4, 4.9); P.rot('head', 0, no, 0); eyes(P, -no * .8, 0); }, blink: [.55, 1.65, 3.55, 4.55, 6.35],
}));
const FLICK = [[.215, .180, .260], [.25, .35, 1], [-.30, -.90, .20], 'relaxed', [.80, -1, -.30]];
const talkC = told({ // a hand on the hip, mostly agreeing, and one thing waved away
  over: [[0, 0], [.4, 0], [1.6, 1], [5.2, 1], [6.6, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.4, 0, 0, -.020, -.020, .05, .030], [5.2, 0, 0, -.020, -.020, -.04, .030], [6.7, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [2.2, -.60, .05], [3.3, 0, 0], [4.4, .1, -.24], [5.2, 0, 0]],
  l: spell(.4, 1.4, 5.5, 6.6, HIP), r: [[1.9, 0, ...FLICK], [2.5, 1, ...FLICK], [2.85, 1, [.265, .235, .300], [.35, -.20, 1], [-.20, -.95, .10], 'spread', FLICK[4]], [3.3, 1, ...off(FLICK, .010, .030, .010)], [4.3, 0, ...FLICK]],
  also(P, t) { const n = .055 * Math.max(0, wobble(t, 1.1, .5, .8, 1.7, 2.1)) + .05 * Math.max(0, wobble(t, 1.4, 4.9, 5.1, 5.9, 6.2)); P.rot('head', n, 0, .03 * ss(.4, 1.4, t) * ss(6.6, 5.4, t)); P.rot('neck', n * .6, 0, 0); }, blink: [1.0, 2.25, 3.35, 5.0, 6.4],
});
const TALLY = [[.070, .275, .255], [-.55, .20, .80], [-.10, 1, 0], 'spread', [.90, -.90, -.20]], TIP = [[.082, .205, .300], [-.80, -.45, -.10], [0, -.45, -1], 'point', [1, -.60, 0]];
const talkD = told({ // points counted off on the other hand, then the whole matter let go
  body: [[0, 0, 0, 0, 0, 0, 0], [1.0, .050, 0, 0, .050, 0, 0], [4.0, .050, 0, 0, .040, 0, 0], [6.2, 0, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [1.0, 0, .008, -.010, .020, 0, 0], [4.4, 0, .008, -.010, .020, 0, 0], [6.0, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.5, .05, .38], [1.35, 0, 0], [2.0, .05, .36], [2.8, 0, 0]],
  l: [[.2, 0, ...TALLY], [.9, 1, ...TALLY], [3.3, 1, ...TALLY], [3.8, 1, ...off(OPEN, .06, 0, 0, 'spread')], [4.4, 1, ...off(OPEN, .06, 0, 0, 'spread')], [5.5, 0, ...OPEN]],
  r: [[.2, 0, ...TIP], [.9, 1, ...off(TIP, 0, -.030, .010)], [1.15, 1, ...TIP], [1.6, 1, ...off(TIP, .010, -.045, .015)], [2.0, 1, ...off(TIP, .010, 0, .005)], [2.4, 1, ...off(TIP, .015, -.045, .015)], [2.8, 1, ...off(TIP, .020, .004, .005)], [3.2, 1, ...off(TIP, .030, -.050, .020)], [3.8, 1, ...off(OPEN, .06, 0, 0, 'spread')], [4.4, 1, ...off(OPEN, .06, 0, 0, 'spread')], [5.5, 0, ...OPEN]],
  also(P, t) { const up = swell(3.4, 3.8, 4.2, 4.9)(t); P.move('lUpperArm', 0, .018 * up, 0); P.move('rUpperArm', 0, .018 * up, 0); P.rot('head', .05 * (swell(1.1, 1.3, 1.3, 1.6)(t) + swell(2.6, 2.8, 2.8, 3.1)(t)) - .02 * up, 0, .06 * up); }, blink: [.55, 1.4, 2.85, 4.3, 5.8],
});
// Taking it in: chin in hand, elbow carried by the other arm; nods in their own time.
const listen = told((D) => { const chin = D.her ? onFace(D, [.030, .012, .080], [-.30, .92, -.15], [-.45, .05, -.90], .110, 'hold', [.50, -1, .15]) : onFace(D, [.004, .004, .092], [-.38, .90, 0], [-.10, .10, -1], .085, 'hold', [.50, -1, .15]); return {
  over: [[0, 0], [1.0, 0], [2.4, .9], [5.6, .9], [7.2, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.4, .020, 0, 0, .030, 0, .02], [6.0, .020, 0, 0, .030, 0, .02], [7.6, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [3.0, .30, .20], [4.1, 0, .02], [6.4, 0, 0]],
  l: spell(.5, 1.5, 6.3, 7.5, CUPPED), r: spell(.7, 1.8, 5.9, 7.1, chin), also(P, t) { const n = .06 * (Math.max(0, wobble(t, 1.3, 1.9, 2.1, 2.7, 3.0)) + Math.max(0, wobble(t, 1.6, 4.4, 4.6, 5.6, 5.9))); P.rot('head', n, 0, -.05 * swell(1.4, 2.4, 5.6, 6.8)(t)); P.rot('neck', n * .5, 0, 0); }, blink: [1.4, 3.05, 4.15, 6.5],
}; });
const laugh = told((D) => ({
  body: [[0, 0, 0, 0, 0, 0, 0], [.55, -.050, 0, 0, -.090, .03, 0], [1.1, -.050, 0, 0, -.080, .03, 0], [1.75, .140, -.03, .02, .110, -.05, 0], [2.4, .120, -.03, .02, .080, -.05, 0], [3.4, 0, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [1.1, 0, 0, .004, 0, 0, 0], [1.75, 0, .025, -.030, .06, 0, 0], [2.4, 0, .02, -.025, .05, 0, 0], [3.4, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.10, .10, -.30], [.95, -.05, .28], [2.2, 0, 0]], l: spell(.3, .95, 2.4, 3.3, BELLY), r: D.her ? spell(.35, .9, 2.3, 3.2, onFace(D, [0, .040, .112], [-.60, .78, 0], [0, 0, -1], .115, 'soft')) : spell(1.0, 1.7, 2.2, 3.1, off(OPEN, .06, .02, -.02)),
  also(P, t, D) { const k = swell(.2, .5, 2.5, 3.3)(t), h = Math.abs(Math.sin(PI * 3.3 * t)) * k; P.rot('spine', .012 * h, 0, 0); P.rot('chest', .030 * h, 0, 0); P.rot('head', -.030 * h, 0, .05 * k); P.move('lUpperArm', 0, .010 * h, 0); P.move('rUpperArm', 0, .010 * h, 0); lids(P, D, .52 * k); }, blink: [],
}));
const foldArms = told({
  over: [[0, 0], [1.0, 0], [2.6, 1], [5.4, 1], [7.2, 0]], body: [[0, .02, 0, 0, .02, 0, 0], [2.6, .01, .03, 0, .01, .04, 0], [5.4, .02, -.03, 0, .03, -.03, 0], [7.4, .02, 0, 0, .02, 0, 0]], see: [[0, 0, 0], [1.2, .62, -.02], [3.4, -.40, .06], [5.0, -.15, .30], [6.2, 0, 0]],
  l: [[0, 1, ...FOLD.l]], r: [[0, 1, ...FOLD.r]], also(P, t) { const d = Math.max(0, wobble(t, 2.0, 4.0, 4.3, 5.8, 6.2)); P.rot('rIndex1', 0, 0, .16 * d); P.rot('rMid1', 0, 0, .10 * d); }, blink: [1.25, 3.45, 5.05, 7.2],
});
const phoneCall = told((D) => ({ // the other arm carries the elbow, lets go to explain something nobody can see, and comes back
  phone: true, over: [[0, 0], [1.4, 0], [2.8, 1], [6.0, 1], [7.8, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [2.6, 0, 0, 0, 0, .10, 0], [5.6, 0, 0, 0, .02, -.10, 0], [8.4, 0, 0, 0, 0, 0, 0]], body: [[0, .02, 0, 0, .03, 0, 0], [2.8, .03, .05, 0, .04, .06, 0], [5.8, .05, -.05, 0, .05, -.06, 0], [8.6, .02, 0, 0, .03, 0, 0]],
  see: [[0, .15, .22], [1.6, .60, .10], [3.4, .20, -.18], [5.2, -.45, .30], [7.0, .15, .22]], r: [[0, 1, ...EAR(D)]],
  l: [[0, 1, ...CUPPED], [3.0, 1, ...CUPPED], [3.8, 1, ...off(OPEN, .02, 0, 0)], [4.2, 1, ...off(OPEN, .05, .03, .02, 'spread')], [4.7, 1, ...off(OPEN, .03, -.01, 0)], [5.1, 1, ...off(OPEN, .06, .03, .01, 'spread')], [6.2, 1, ...CUPPED]],
  also(P, t) { const y = .045 * Math.max(0, wobble(t, 1.4, 1.8, 2.0, 2.9, 3.2)); P.rot('head', y, 0, -.05); P.rot('neck', y * .5, 0, 0); }, blink: [1.65, 3.5, 5.3, 7.1],
}));
const FRAME = { r: [[.108, -.200, .345], [-1, .06, 0], [0, -.05, -1], 'slab', [.90, -.80, 0]], l: [[.165, -.190, .360], [-1, .10, -.04], [0, -.05, -1], 'pinch', [.90, -.80, 0]] };
const photo = told({ // knees give a little to get it all in; a tap; and a look at what came out
  phone: true, hip: [[0, 0, 0, 0, 0, 0, 0], [.6, 0, 0, 0, 0, 0, 0], [1.6, 0, .075, -.040, .10, 0, 0], [3.4, 0, .075, -.040, .10, 0, 0], [4.4, 0, 0, 0, 0, 0, 0]], body: [[0, -.02, 0, 0, -.02, 0, 0], [1.6, .02, .03, .02, .02, .04, 0], [3.4, .02, .03, .02, .02, .04, 0], [4.6, .02, 0, 0, .05, 0, 0], [6.4, .02, 0, 0, .05, 0, 0], [7.4, -.02, 0, 0, -.02, 0, 0]],
  see: [[0, 0, 0], [4.0, 0, .34], [6.2, 0, 0]], r: [[0, 1, ...FRAME.r], [3.9, 1, ...FRAME.r], [4.7, 1, ...off(FRAME.r, 0, .165, -.045)], [6.2, 1, ...off(FRAME.r, 0, .165, -.045)], [7.2, 1, ...FRAME.r]],
  l: [[0, 1, ...FRAME.l], [2.6, 1, ...FRAME.l], [2.85, 1, ...off(FRAME.l, -.012, .008, -.012)], [3.1, 1, ...FRAME.l], [3.9, 1, ...FRAME.l], [4.7, 1, ...off(FRAME.l, 0, .165, -.045)], [6.2, 1, ...off(FRAME.l, 0, .165, -.045)], [7.2, 1, ...FRAME.l]], blink: [.7, 3.3, 4.1, 6.3],
});
const selfie = told((D) => { const arm = [[.085, -.290, .410], [0, 1, .10], [-.10, -.28, -1], 'slab', [.80, -1, .10]], V = onFace(D, [.105, .020, .060], [-.10, 1, .10], [.05, 0, 1], .020, 'spread', [.90, -1, -.10]), hair = onFace(D, [.082, .120, .010], [-.25, .90, -.35], [-1, 0, .10], .130, 'soft', [1, -.5, .2]); return {
  phone: true, over: [[0, .8], [2.4, .8], [3.4, .2], [5.2, .2], [6.3, .8]], body: [[0, -.02, .08, .03, -.03, .14, .03], [3.0, -.02, .05, -.02, -.03, .12, -.02], [6.3, -.02, .08, .03, -.03, .14, .03]], see: [[0, -.32, -.26], [1.6, -.36, -.22], [4.2, -.32, -.26]], r: [[0, 1, ...arm], [2.4, 1, ...arm], [3.2, 1, ...off(arm, .03, .02, .005)], [5.0, 1, ...off(arm, .03, .02, .005)], [6.0, 1, ...arm]],
  l: D.her ? [[0, 0, ...hair], [.9, 1, ...hair], [1.5, 1, ...off(hair, .02, .05, .02)], [2.2, 0, ...hair], [2.9, 0, ...V], [3.7, 1, ...V], [5.0, 1, ...V], [5.9, 0, ...V]] : [[.3, 0, ...HIP], [1.3, 1, ...HIP], [2.6, 1, ...HIP], [3.6, 1, ...V], [4.8, 1, ...V], [6.0, 0, ...V]],
  also(P, t) { P.rot('head', 0, 0, .09 - .16 * swell(2.6, 3.4, 5.0, 6.0)(t)); }, blink: [1.6, 3.1, 5.6],
}; });
const tapFoot = told({
  body: [[0, 0, 0, 0, 0, 0, 0], [1.0, .010, 0, .02, 0, 0, .02], [2.9, .010, 0, .02, 0, 0, .02], [3.3, -.02, 0, 0, -.07, 0, 0], [3.9, .05, 0, 0, .06, 0, 0], [4.8, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.5, .85, 0], [1.8, -.62, .04], [3.0, 0, -.22], [3.7, 0, 0]],
  rf: [[0, 0, 0, 0, 0, 0], ...again(.5, 3.1, 6, (t, k) => [t, 0, 0, 0, -.24 * k, 0]), [3.6, 0, 0, 0, 0, 0]], l: spell(.3, 1.1, 3.7, 4.7, HIP), blink: [.55, 1.85, 3.1, 4.0],
});
const RUBS = [[.055, .300, .225], [-.28, .45, .85], [-.95, 0, -.28], 'straight', [.80, -.80, -.20]];
const rub = told((D) => { const blow = onFace(D, [.022, .030, .140], [-.20, .92, .05], [-.55, 0, -.85], .100, 'cup', [.80, -1, .10]), both = [[.1, 0, ...RUBS], [.8, 1, ...RUBS], [2.4, 1, ...RUBS], [3.0, 1, ...blow], [3.8, 1, ...blow], [4.7, 0, ...RUBS]]; return { // palms rubbed, then a warm breath into them
  hip: [[0, 0, 0, 0, 0, 0, 0], ...again(.6, 3.0, 4, (t, k) => [t, 0, .012 * k, 0, 0, 0, 0]), [4.6, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.9, .02, 0, 0, .05, 0, 0], [2.7, .03, 0, 0, .06, 0, 0], [3.1, -.02, 0, 0, 0, 0, 0], [3.7, .04, 0, 0, .09, 0, 0], [4.7, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.4, 0, .20], [1.8, .35, 0], [2.6, 0, .14], [3.8, 0, 0]], l: both, r: both,
  also(P, t) { const r = wobble(t, 2.2, .6, 1.0, 2.2, 2.6), up = .012 * swell(.2, .9, 3.8, 4.7)(t); P.rot('lForeArm', .085 * r, 0, 0); P.rot('rForeArm', -.085 * r, 0, 0); P.move('lUpperArm', 0, up, 0); P.move('rUpperArm', 0, up, 0); }, blink: [.45, 2.65, 3.4],
}; });
const lookUp = told((D) => ({
  over: [[0, 0], [1.0, 0], [2.2, .8], [4.6, .8], [6.2, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [1.4, 0, .004, .020, -.03, .05, 0], [4.4, 0, .004, .020, -.03, -.05, 0], [6.2, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.4, -.040, 0, 0, -.060, 0, 0], [4.6, -.040, 0, 0, -.060, 0, 0], [6.2, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.4, .26, -.62], [2.8, -.38, -.72], [4.9, 0, 0]], l: spell(1.0, 1.9, 4.6, 5.8, D.her ? off(BELLY, .02, -.20, -.01) : HIP), blink: [.45, 2.85, 5.0],
}));
const wallLean = told((D) => ({ // seat and shoulders against the wall, feet out in front, watching the street go by. No way in or out: it is all one loop.
  over: [[0, 0], [3.4, 0], [4.6, .55], [8.0, .55], [9.6, 0]], hip: [[0, 0, .030, -.072, .010, .02, 0], [4.6, 0, .036, -.070, .010, -.04, 0], [9.6, 0, .030, -.072, .010, .02, 0]], lf: [[0, .01, 0, .190, 0, .06]], rf: [[0, 0, 0, .130, 0, .04]],
  body: [[0, 0, 0, 0, .02, 0, 0], [5, 0, 0, 0, .03, 0, 0], [9.8, 0, 0, 0, .02, 0, 0]], see: [[0, .10, .04], [1.4, .78, .02], [3.8, -.10, .28], [5.8, -.72, .02], [8.4, .10, .04]], l: [[0, 1, ...(D.her ? FOLD.l : POCKET)]], r: [[0, 1, ...(D.her ? FOLD.r : POCKET)]], blink: [1.5, 3.9, 5.9, 8.5],
}));
const LOW = [[.090, .190, .410], [-.20, -.38, 1], [-.40, -.90, 0], 'point', [.80, -1, -.20]];
const shopWindow = told((D) => { const chin = onFace(D, [.004, .006, .090], [-.38, .90, 0], [-.10, .10, -1], .085, 'hold', [.60, -1, .15]); return { // bent to the glass, hands behind the back; this one; hm
  hip: [[0, 0, .012, -.075, .20, .02, 0], [4.4, 0, .030, -.090, .26, -.05, 0], [8.6, 0, .012, -.075, .20, .02, 0]], over: [[0, .2], [3.8, .2], [5.0, .7], [6.8, .7], [8.4, .2]], body: [[0, .13, .03, 0, .09, .04, 0], [4.4, .17, -.03, 0, .12, -.03, 0], [8.6, .13, .03, 0, .09, .04, 0]],
  see: [[0, .30, .30], [2.0, -.28, .42], [4.4, -.05, .22], [6.4, .30, .30]], l: [[0, 1, ...BEHIND.l]], r: [[0, 1, ...BEHIND.r], [1.5, 1, ...BEHIND.r], [2.0, .3, ...BEHIND.r], [2.1, .3, ...LOW], [2.8, 1, ...LOW], [3.1, 1, ...off(LOW, 0, .012, .020)], [3.8, 1, ...LOW], [4.7, 1, ...chin], [6.1, 1, ...chin], [7.0, .2, ...LOW], [7.1, .2, ...BEHIND.r], [8.2, 1, ...BEHIND.r]], blink: [1.1, 2.05, 4.5, 6.5],
}; });

// ───── once: from the standing pose and back into it ─────
const yawn = told((D) => ({
  body: [[0, 0, 0, 0, 0, 0, 0], [1.3, -.050, 0, 0, -.100, 0, 0], [2.0, -.050, 0, 0, -.100, 0, 0], [2.7, .030, 0, 0, .040, 0, 0], [3.8, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.35, .12, -.26], [1.9, .10, .10], [2.8, 0, 0]], r: spell(.4, 1.1, 2.1, 3.1, onFace(D, [0, .042, .112], [-.62, .76, -.05], [0, 0, -1], .110, 'soft')),
  also(P, t, D) { const k = swell(.7, 1.2, 1.9, 2.4)(t); lids(P, D, .85 * k); P.move('lUpperArm', 0, .014 * k, 0); P.move('rUpperArm', 0, .014 * k, 0); P.rot('lUpperArm', 0, 0, .14 * k); fingers(P, 1, 'spread', k * .6); P.rot('head', -.06 * k, 0, 0); }, blink: [2.7, 3.2],
}));
const stretchUp = told((D) => {
  const mid = [[.150, .080, .300], [-.45, .60, .60], [-.30, 0, -1], 'soft', [1, -.6, 0]], top = [[.085, D.her ? -.455 : -.470, .030], [-.35, .92, .05], [0, .15, 1], 'soft', [1, .10, .30]], toe = [[0, 0, 0, 0, 0, 0], [1.2, 0, 0, 0, 0, 0], [1.8, 0, 0, 0, .26, 0], [2.5, 0, 0, 0, .26, 0], [3.0, 0, 0, 0, 0, 0]], arm = (lag) => [[.1 + lag, 0, ...mid], [.8 + lag, 1, ...mid], [1.5 + lag, 1, ...top], [2.5, 1, ...top], [3.1 + lag, 1, ...off(mid, .08, .10, -.06)], [3.9 + lag, 0, ...mid]];
  return {
    hip: [[0, 0, 0, 0, 0, 0, 0], [1.2, 0, 0, .010, 0, 0, 0], [1.8, 0, -.024, .024, -.03, 0, 0], [2.5, 0, -.024, .024, -.03, 0, 0], [3.1, 0, .006, 0, 0, 0, 0], [4.0, 0, 0, 0, 0, 0, 0]], lf: toe, rf: toe, body: [[0, 0, 0, 0, 0, 0, 0], [1.3, -.060, 0, 0, -.120, 0, 0], [1.9, -.070, 0, .05, -.140, 0, .09], [2.5, -.070, 0, -.05, -.140, 0, -.08], [3.2, .030, 0, 0, .040, 0, 0], [4.1, 0, 0, 0, 0, 0, 0]],
    see: [[0, 0, 0], [.6, 0, -.34], [2.5, 0, .06], [3.1, 0, 0]], l: arm(0), r: arm(.06), also(P, t, D) { lids(P, D, .9 * swell(1.3, 1.7, 2.4, 2.8)(t)); }, blink: [3.4],
  };
});
const scratch = told((D) => ({
  see: [[0, 0, 0], [.3, .28, .18], [2.3, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.0, .02, 0, 0, .03, .03, .02], [2.2, .02, 0, 0, .03, .03, .02], [3.2, 0, 0, 0, 0, 0, 0]], r: spell(.3, 1.0, 2.1, 3.0, onFace(D, [.052, .150, -.092], [-.62, .40, -.60], [-.70, -.10, .75], .125, 'hold', [1, .05, .35])),
  also(P, t) { const w = wobble(t, 3.1, .9, 1.1, 1.9, 2.2), b = ss(.6, 1.1, t) * ss(2.7, 2.1, t); P.rot('rHand', 0, 0, .10 * w); P.rot('rMid1', 0, 0, .14 * w); P.rot('rIndex1', 0, 0, .14 * w); P.rot('head', .04 * b, 0, -.09 * b); }, blink: [.35, 1.5, 2.4],
}));
const FLAP = [[.225, .385, -.055], [-.10, -.80, .35], [-1, .10, 0], 'hold', [1, .10, -.90]], DIG = [[-.135, .400, .175], [-.65, -.60, -.35], [-.30, .40, -.85], 'soft', [.80, -1, .10]];
const checkBag = told({ // one hand lifts the flap at the left hip, the other goes looking
  over: [[0, 0], [.8, .2], [2.8, .2], [3.8, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.0, .070, .08, .03, .070, .14, .04], [2.6, .070, .08, .03, .070, .14, .04], [3.8, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.2, .62, .50], [2.4, .10, -.05], [2.9, 0, 0]],
  l: spell(.2, .9, 2.6, 3.5, FLAP), r: [[.3, 0, ...DIG], [1.0, 1, ...DIG], [1.35, 1, ...off(DIG, 0, .035, -.02)], [1.7, 1, ...off(DIG, .015, .005, .01)], [2.05, 1, ...off(DIG, -.005, .040, -.02)], [2.5, 1, ...DIG], [3.5, 0, ...DIG]], blink: [.25, 1.6, 2.45, 3.4],
});
const tieShoe = told((D, Q) => { // down on the right knee, two quick loops, up again
  const k = legSize(D), z = Q.left[1] + .235 * k, x = Q.left[0], w = swell(.7, 1.35, 3.8, 4.5);
  return {
    hip: [[0, 0, 0, 0, 0, 0, 0], [.5, 0, .02, .010, .03, 0, 0], [1.25, -.020, .575, -.100, .42, 0, 0], [3.9, -.020, .575, -.100, .42, 0, 0], [4.6, 0, .060, -.010, .06, 0, 0], [5.2, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.5, .03, 0, 0, .02, 0, 0], [1.3, .36, 0, 0, .30, .04, 0], [3.8, .36, 0, 0, .30, .04, 0], [4.7, .04, 0, 0, .03, 0, 0], [5.3, 0, 0, 0, 0, 0, 0]],
    lf: [[0, 0, 0, 0, 0, 0], [.1, 0, 0, 0, 0, 0], [.35, .005, .035, .080, .05, 0], [.6, .010, 0, .160, 0, 0], [4.55, .010, 0, .160, 0, 0], [4.8, .005, .030, .080, .05, 0], [5.1, 0, 0, 0, 0, 0]], rf: [[0, 0, 0, 0, 0, 0], [.5, 0, 0, 0, .10, 0], [.8, .005, .045, -.200, .70, 0], [1.15, .010, 0, -.420, 1.20, 0], [3.85, .010, 0, -.420, 1.20, 0], [4.2, .005, .050, -.200, .60, 0], [4.55, 0, 0, 0, 0, 0]],
    see: [[0, 0, 0], [.2, .10, .50], [3.9, .10, 0], [4.2, 0, 0]], busy: w, blink: [.3, 2.4, 4.0],
    also(P, t) {
      const q = w(t); if (q <= 0) return; const a = .016 * Math.sin(TAU * 1.5 * t) * swell(1.4, 1.7, 3.3, 3.7)(t), up = .030 * swell(2.9, 3.2, 3.3, 3.6)(t), y = .125 * k + up * .6;
      touch(P, 1, [x + .030 + a + up, y, z], [-.35, -.85, .20], [-.90, .20, -.20], [1, .20, .10], q, 'room'); touch(P, -1, [.030 - x + a + up, y, z - .01], [-.35, -.85, .20], [-.90, .20, -.20], [1, .20, .10], q, 'room'); fingers(P, 1, 'pinch', q); fingers(P, -1, 'pinch', q);
    },
  };
});
const SIGN = [[.215, -.235, .415], [.12, .52, 1], [-.75, -.65, .10], 'point', [.90, -.80, 0]];
const pointSign = told({
  body: [[0, 0, 0, 0, 0, 0, 0], [.9, -.030, -.04, 0, -.050, -.08, 0], [2.2, -.030, -.04, 0, -.050, -.08, 0], [3.4, 0, 0, 0, 0, 0, 0]], over: [[0, 0], [.6, 0], [1.4, .3], [2.4, .3], [3.4, 0]], see: [[0, 0, 0], [.15, .30, -.42], [1.35, -.45, 0], [1.9, .25, -.36], [2.5, 0, 0]],
  l: [[.2, 0, ...SIGN], [.9, 1, ...SIGN], [1.2, 1, ...off(SIGN, .005, -.012, .010)], [1.5, 1, ...SIGN], [1.9, 1, ...off(SIGN, .005, -.012, .010)], [2.3, 1, ...SIGN], [3.2, 0, ...SIGN]], blink: [.2, 1.4, 2.55],
});
const waveHi = told((D) => { // his arm goes right up; hers stays near the shoulder, and she bounces on her toes
  const w = D.her ? [[.265, -.115, .150], [0, 1, .10], [-.10, 0, 1], 'spread', [1, -1, -.20]] : [[.235, -.250, .150], [.05, 1, .05], [-.10, 0, 1], 'soft', [1, -.8, -.10]], n = D.her ? 4 : 3, toe = D.her ? [[0, 0, 0, 0, 0, 0], ...again(.5, 1.7, 2, (t, k) => [t, 0, 0, 0, .14 * k, 0]), [2.4, 0, 0, 0, 0, 0]] : null;
  return {
    body: [[0, 0, 0, 0, 0, 0, 0], [.7, -.010, 0, .02, -.040, .05, .03], [1.8, -.010, 0, .02, -.040, .05, .03], [2.7, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.1, -.06, -.08], [1.7, 0, 0]], hip: D.her ? [[0, 0, 0, 0, 0, 0, 0], ...again(.5, 1.7, 2, (t, k) => [t, 0, -.012 * k, .006 * k, 0, 0, 0]), [2.4, 0, 0, 0, 0, 0, 0]] : null, lf: toe, rf: toe,
    r: [[.1, 0, ...w], [.6, 1, ...w], ...again(.65, 1.85, n, (t, k) => [t, 1, ...off(w, k ? .060 : -.030, k ? .012 : 0, 0)]), [2.6, 0, ...w]], also(P, t) { P.rot('rHand', 0, 0, .16 * Math.sin((t - .65) / 1.2 * TAU * n) * swell(.6, .8, 1.7, 1.9)(t)); P.rot('head', 0, 0, -.05 * swell(.3, .7, 1.8, 2.5)(t)); }, blink: [.15, 2.0],
  };
});
const HIGH = [[.150, -.420, .200], [0, 1, .16], [0, -.12, 1], 'straight', [.90, -.40, .10]];
const hail = told({ // a step to the kerb, arm up, two waves of the hand
  lf: [[0, 0, 0, 0, 0, 0], [.2, 0, 0, 0, 0, 0], [.45, 0, .045, .090, .10, 0], [.7, 0, 0, .180, 0, 0], [2.1, 0, 0, .180, 0, 0], [2.35, 0, .040, .090, .05, 0], [2.65, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.7, .010, .012, .085, .02, .06, 0], [2.0, .010, .012, .085, .02, .06, 0], [2.8, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.7, .02, 0, .03, -.040, .06, .05], [2.0, .02, 0, .03, -.040, .06, .05], [2.9, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.1, .72, -.02], [1.85, 0, 0]], r: [[.15, 0, ...HIGH], [.75, 1, ...HIGH], [1.0, 1, ...off(HIGH, .03, .05, .04)], [1.25, 1, ...HIGH], [1.5, 1, ...off(HIGH, .03, .05, .04)], [1.75, 1, ...HIGH], [2.7, 0, ...HIGH]], blink: [.15, 1.95],
});
const hail2 = told((D) => ({ // two fingers, a whistle, then the other arm
  body: [[0, 0, 0, 0, 0, 0, 0], [.6, -.03, 0, 0, -.07, 0, 0], [.95, .04, 0, 0, .06, 0, 0], [1.5, -.02, 0, -.03, -.03, -.04, -.05], [2.2, -.02, 0, -.03, -.03, -.04, -.05], [2.9, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.1, .55, 0], [1.85, 0, 0]], r: spell(.15, .65, 1.15, 1.9, onFace(D, [.004, .044, .104], [-.66, .72, .10], [0, .05, -1], .158, 'pinch', [1, -.8, .1])),
  l: [[.9, 0, ...HIGH], [1.4, 1, ...HIGH], [1.6, 1, ...off(HIGH, .06, .03, .02)], [1.8, 1, ...off(HIGH, -.02, 0, 0)], [2.0, 1, ...off(HIGH, .06, .03, .02)], [2.8, 0, ...HIGH]], over: [[0, 0], [1.0, 0], [1.5, .45], [2.1, .45], [2.9, 0]], also(P, t, D) { lids(P, D, .45 * swell(.6, .8, 1.0, 1.2)(t)); }, blink: [.15, 1.9],
}));
const CLAP = { l: [[.045, .240, .275], [-.42, .62, .60], [-.85, .25, -.15], 'straight', [.90, -1, -.20]], r: [[.060, .225, .285], [-.40, .66, .55], [-.90, -.20, -.10], 'soft', [.90, -1, -.20]] };
const applaud = told((D) => { const n = D.her ? 8 : 7, clap = (p, x, y) => [[.05, 0, ...p], ...again(.6, 2.9, n, (t, k) => [t, 1, ...off(p, x * k, y * k, 0)]), [3.5, 0, ...p]]; return {
  body: [[0, 0, 0, 0, 0, 0, 0], [.7, -.01, 0, 0, -.03, 0, 0], [2.8, .01, 0, 0, .01, 0, 0], [3.5, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [1.2, .30, 0], [2.0, 0, 0]], l: clap(CLAP.l, .036, .008), r: clap(CLAP.r, .062, -.012), also(P, t) { P.rot('head', .025 * wobble(t, 1.3, .6, 1, 2.6, 3.0), 0, 0); }, blink: [.4, 1.3, 3.0],
}; });
const PALMS = [[.265, .290, .225], [.42, .06, 1], [-.05, 1, -.05], 'spread', [.50, -.60, -1]];
const shrug = told({
  body: [[0, 0, 0, 0, 0, 0, 0], [.55, -.01, 0, 0, -.03, 0, .02], [1.1, -.01, 0, 0, -.03, 0, .02], [1.9, 0, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.55, 0, .012, 0, 0, 0, 0], [1.1, 0, .012, 0, 0, 0, 0], [1.8, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.05, .22, -.06], [.85, 0, 0]], l: spell(.05, .5, 1.05, 1.75, PALMS), r: spell(.09, .55, 1.1, 1.8, PALMS),
  also(P, t) { const k = swell(.1, .5, 1.0, 1.6)(t); P.move('lUpperArm', 0, .030 * k, 0); P.move('rUpperArm', 0, .026 * k, 0); P.rot('head', .02 * k, 0, .13 * k); }, blink: [.55],
});
const sneeze = told((D) => ({
  hip: [[0, 0, 0, 0, 0, 0, 0], [.75, 0, 0, .012, -.02, 0, 0], [.95, 0, .050, -.050, .16, 0, 0], [1.2, 0, .035, -.035, .10, 0, 0], [2.0, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.75, -.06, 0, 0, -.11, 0, 0], [.95, .20, 0, 0, .20, 0, 0], [1.25, .11, 0, 0, .11, 0, 0], [2.1, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.1, 0, -.30], [.62, 0, .30], [1.1, 0, 0]],
  r: spell(.35, .80, 1.3, 2.0, onFace(D, [0, .052, .125], [-.75, .62, 0], [0, 0, -1], .100, 'cup')), also(P, t, D) { lids(P, D, Math.max(.5 * swell(.3, .7, .8, .9)(t), swell(.78, .88, 1.1, 1.35)(t))); P.move('lUpperArm', 0, .02 * swell(.4, .8, 1.0, 1.4)(t), 0); fingers(P, 1, 'fist', .7 * swell(.8, .92, 1.1, 1.5)(t)); }, blink: [1.7],
}));

// ───────────────────────── running and stumbling ─────────────────────────
const RUNS = { // [frames, seconds, how]
  jog: [40, .76, { k: 2.32, off: .37, ahead: .285, lift: .22, lean: .035, high: .945, bob: .024, twist: .8, swing: .42, elbow: 1.46, push: 1.0 }],
  run2: [40, .72, { k: 3.20, lean: .045, high: .938, bob: .034, twist: .85, swing: .58, elbow: 1.12, tuck: .15 }], // long and loose
  run3: [36, .56, { k: 2.72, off: .30, lift: .30, lean: .105, high: .915, bob: .020, twist: 1.15, swing: .86, elbow: 1.66, tuck: .07 }], // short and hard, head down
  runPanic: [40, .60, { k: 2.90, lean: .115, high: .918, twist: 1.2, tuck: .12, act(P, w) { // arms in front, hands wide, the head thrown about
    for (const s of [1, -1]) { const u = w + (s > 0 ? 0 : PI); reach(P, P.D, s, [.200 + .030 * Math.sin(u), .070 + .075 * Math.cos(u - .2), .370 + .060 * Math.cos(u)], [1, -.70, -.20], [-.05, .60, .80], [-.30, -.35, .90]); fingers(P, s, 'spread', .9); }
    P.rot('head', -.05 + .03 * Math.sin(2 * w), .13 * Math.sin(w + .8), .05 * Math.sin(w)); return [0, 0];
  } }],
  runLookBack: [40, .66, { k: 2.95, lean: .055, twist: .7, act(P, w) { // the face over the right shoulder, one hand feeling the way ahead
    P.rot('spine', 0, -.14, 0); P.rot('chest', 0, -.32, -.03); P.rot('neck', .02, -.44, 0); P.rot('head', .06, -.50 + .06 * Math.sin(w), .06); eyes(P, -.30, .03); reach(P, P.D, 1, [.160, .130 + .025 * Math.cos(2 * w), .400], [1, -.80, 0], [-.15, .35, 1], [-.20, -.60, .70]); fingers(P, 1, 'spread', .7); return [0, .8];
  } }],
};
// Out of a run: the left heel digs in, the body hangs back, then comes up over its feet. The body is moved from outside; the shoe slides with it.
const BRAKE_L = [[.330, .160, .220], [.45, .15, 1], [-.20, -.95, .10], 'spread', [.70, -.60, -.90]], BRAKE_R = [[.400, .200, .050], [.80, .05, .50], [0, -1, .10], 'spread', [.40, -.60, -1]];
const skid = told({
  lf: [[0, 0, 0, .340, -.32, 0], [.45, 0, 0, .310, -.22, 0], [.62, 0, 0, .300, 0, 0], [.80, 0, .040, .150, .10, 0], [1.02, 0, 0, 0, 0, 0]], rf: [[0, .040, 0, -.080, .30, .12], [.40, .040, 0, -.060, .16, .12], [.62, .030, 0, -.040, 0, .08], [.74, .020, .020, -.020, .10, .04], [.88, 0, 0, 0, 0, 0]],
  hip: [[0, 0, .100, -.110, -.06, -.12, 0], [.35, 0, .130, -.120, -.05, -.10, 0], [.65, .010, .060, .030, .06, 0, 0], [1.05, 0, 0, 0, 0, 0, 0]], body: [[0, -.10, -.05, 0, -.10, -.08, 0], [.35, -.04, -.03, 0, -.06, -.05, 0], [.65, .08, 0, 0, .08, 0, 0], [1.08, 0, 0, 0, 0, 0, 0]],
  l: [[0, 1, ...BRAKE_L], [.45, 1, ...off(BRAKE_L, 0, .030, .040)], [1.05, 0, ...BRAKE_L]], r: [[0, 1, ...BRAKE_R], [.45, 1, ...off(BRAKE_R, 0, .040, .040)], [1.05, 0, ...BRAKE_R]], blink: [.55], breaths: 1,
});
const CATCH = [[.215, .050, .400], [.05, .30, 1], [-.10, -.90, .35], 'spread', [1, -.60, -.10]];
const trip = told({ // the toe stays behind, the arms go out, one long step saves it; then a look at whatever that was
  rf: [[0, 0, 0, 0, 0, 0], [.10, 0, .015, .020, .30, 0], [.22, 0, .040, .060, .45, 0], [.45, .020, 0, .360, 0, 0], [1.05, .020, 0, .360, 0, 0], [1.25, .010, .045, .180, .15, 0], [1.50, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.20, 0, .020, .060, .20, 0, 0], [.45, -.020, .100, .170, .24, .06, 0], [.75, -.010, .070, .150, .12, .04, 0], [1.10, 0, .020, .090, .02, 0, 0], [1.60, 0, 0, 0, 0, 0, 0]],
  lf: [[0, 0, 0, 0, 0, 0], [.25, 0, 0, 0, 0, 0], [.50, 0, 0, 0, .62, 0], [.95, 0, 0, 0, .40, 0], [1.45, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.22, .16, 0, 0, .10, 0, 0], [.45, .24, 0, .03, .16, .06, 0], [.80, .06, 0, 0, .03, 0, 0], [1.10, -.02, .05, 0, -.02, .10, 0], [1.70, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.06, 0, .35], [.50, 0, 0], [.72, -.85, .35], [1.05, 0, 0]], pace: .6, l: [[.05, 0, ...CATCH], [.25, 1, ...CATCH], [.50, 1, ...off(CATCH, .070, -.030, -.030)], [1.20, 0, ...CATCH]], r: [[.08, 0, ...CATCH], [.30, 1, ...off(CATCH, .030, -.040, 0)], [.55, 1, ...off(CATCH, .110, .060, -.110)], [1.25, 0, ...CATCH]], blink: [.40, 1.10], breaths: 1,
});

// ───────────────────────── taken by surprise ─────────────────────────
/** Knocked on one shoulder (s = 1 left, -1 right): it gives, the other foot catches the weight, and the face turns to see who that was. */
const bump = (s) => told((D) => { const foot = [[0, 0, 0, 0, 0, 0], [.10, .010, .030, 0, .15, 0], [.28, .110, 0, -.030, 0, .05], [1.10, .110, 0, -.030, 0, .05], [1.35, .050, .035, -.015, .10, 0], [1.60, 0, 0, 0, 0, 0]], low = [[.300, .330, .150], [.25, -.35, .80], [-.60, -.50, .20], 'spread', [.70, -.40, -1]]; return {
  hip: [[0, 0, 0, 0, 0, 0, 0], [.12, -s * .030, .010, -.010, 0, s * .08, 0], [.32, -s * .075, .028, -.020, 0, s * .12, 0], [.95, -s * .060, .010, -.010, 0, s * .16, 0], [1.75, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.12, .02, s * .14, s * .06, .02, s * .26, s * .10], [.38, .02, s * .06, -s * .02, .02, s * .10, -s * .03], [1.10, 0, s * .04, 0, 0, s * .06, 0], [1.85, 0, 0, 0, 0, 0, 0]],
  [s > 0 ? 'rf' : 'lf']: foot, see: [[0, 0, 0], [.05, -s * .20, .10], [.22, s * 1.05, .04], [1.15, 0, 0]], pace: .65, [s > 0 ? 'r' : 'l']: spell(.04, .22, .50, 1.10, low), blink: [.10, 1.15], breaths: 1, also(P, t) { const k = swell(.02, .12, .20, .60)(t), p = s > 0 ? 'l' : 'r'; P.move(p + 'UpperArm', 0, .012 * k, -.020 * k); P.rot(p + 'UpperArm', .18 * k, 0, 0); P.rot('head', 0, 0, s * .10 * k); },
}; });
const GUARD = [[.150, .060, .300], [-.15, .95, .25], [-.15, 0, 1], 'spread', [.90, -1, 0]];
const jumpBack = told({ // both feet leave the ground; whoever plays this moves the body back meanwhile
  lf: [[0, 0, 0, 0, 0, 0], [.08, 0, 0, 0, .10, 0], [.24, .015, .085, .060, .10, 0], [.42, .010, 0, .020, 0, 0], [.62, .010, 0, .020, 0, 0], [.72, .005, .020, .010, 0, 0], [.84, 0, 0, 0, 0, 0]], rf: [[0, 0, 0, 0, 0, 0], [.05, 0, 0, 0, .12, 0], [.20, .020, .070, -.020, .20, 0], [.36, .020, 0, -.090, .10, .05], [.50, .020, 0, -.090, 0, .05], [.62, .010, .030, -.040, .10, 0], [.76, 0, 0, 0, 0, 0]],
  hip: [[0, 0, 0, 0, 0, 0, 0], [.08, 0, .040, -.020, .06, 0, 0], [.22, 0, -.020, -.040, .10, 0, 0], [.42, 0, .070, -.040, .08, 0, 0], [.86, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.10, .05, 0, 0, .06, 0, 0], [.24, .12, 0, 0, .06, 0, 0], [.45, .04, 0, 0, 0, 0, 0], [.88, 0, 0, 0, 0, 0, 0]],
  l: [[.02, 0, ...GUARD], [.18, 1, ...GUARD], [.45, 1, ...off(GUARD, .040, .060, -.030)], [.86, 0, ...GUARD]], r: [[.04, 0, ...GUARD], [.22, 1, ...off(GUARD, .070, .040, -.030)], [.45, 1, ...off(GUARD, .080, .090, -.050)], [.88, 0, ...GUARD]], blink: [.12], breaths: 1,
  also(P, t) { const k = swell(0, .14, .30, .75)(t); P.rot('neck', -.05 * k, 0, 0); P.rot('head', -.05 * k, .06 * k, 0); P.move('lUpperArm', 0, .02 * k, 0); P.move('rUpperArm', 0, .02 * k, 0); eyes(P, .08 * k, .05 * k); },
});
const SHY = [[.110, .125, .235], [-.30, .92, .10], [-.10, 0, 1], 'soft', [.90, -1, 0]];
const startle = told({ // on the spot: shoulders to the ears, hands half up, and nothing happened
  hip: [[0, 0, 0, 0, 0, 0, 0], [.12, 0, .030, -.030, .02, 0, 0], [.34, 0, .022, -.026, .02, 0, 0], [.95, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.12, .03, .05, 0, .06, .08, 0], [.34, .02, .05, 0, .04, .08, 0], [.98, 0, 0, 0, 0, 0, 0]], l: spell(.02, .17, .36, .92, SHY), r: spell(.05, .21, .40, .98, off(SHY, .03, .04, -.02)), blink: [.10, .70], breaths: 1,
  also(P, t) { const k = swell(0, .11, .34, .90)(t); P.move('lUpperArm', 0, .032 * k, 0); P.move('rUpperArm', 0, .032 * k, 0); P.rot('neck', .06 * k, .06 * k, 0); P.rot('head', -.08 * k, .12 * k, -.04 * k); eyes(P, .22 * k, -.04 * k); },
});
const startle2 = told((D) => ({ // half round to the noise, a hand on the heart, and a long breath out
  over: [[0, 0], [.10, 0], [.35, .8], [.9, .8], [1.7, 0]], rf: [[0, 0, 0, 0, 0, 0], [.06, 0, 0, 0, .05, 0], [.18, .040, .050, -.080, .20, .10], [.34, .070, 0, -.140, 0, .15], [1.15, .070, 0, -.140, 0, .15], [1.35, .030, .040, -.070, .15, .05], [1.58, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.30, 0, .045, -.050, .02, .18, 0], [.85, 0, .015, -.040, .02, .14, 0], [1.75, 0, 0, 0, 0, 0, 0]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.22, -.04, .10, 0, -.06, .14, 0], [.80, .06, .06, 0, .07, .08, 0], [1.85, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.02, .95, .02], [.95, 0, 0]], pace: .7, r: spell(.10, .36, 1.05, 1.75, [[-.015, .145, .195], [-.90, .35, -.10], [0, 0, -1], 'soft', [.90, -.70, .10]]), l: spell(.04, .20, .42, 1.10, [[.280, .260, .180], [.35, .10, .90], [-.20, -.90, .30], 'spread', [.60, -.60, -1]]), blink: [.12, .90, 1.5], breaths: 1,
}));
// Hit on the left shoulder: spun half round, the right hand goes to it.
const SHOULDER = [[-.150, .070, .125], [-.85, .40, -.25], [-.10, -.15, -1], 'hold', [.70, -1, .30]];
const hurt2 = told({
  rf: [[0, 0, 0, 0, 0, 0], [.10, 0, .030, 0, .12, 0], [.28, .080, 0, .080, 0, 0], [.75, .080, 0, .080, 0, 0], [.92, .040, .035, .040, .10, 0], [1.10, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.13, -.020, .010, -.050, -.03, .22, 0], [.45, -.030, .060, -.030, .06, .14, 0], [1.16, 0, 0, 0, 0, 0, 0]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.13, -.04, .20, -.04, -.04, .38, -.05], [.45, .10, .08, .04, .12, .12, .07], [.80, .08, .04, .03, .09, .06, .05], [1.18, 0, 0, 0, 0, 0, 0]], r: spell(.10, .38, .72, 1.12, SHOULDER), blink: [.08], breaths: 1,
  also(P, t, D) { const k = swell(0, .13, .20, .60)(t), b = swell(.18, .42, .75, 1.12)(t); P.move('lUpperArm', 0, .012 * b, -.022 * k); P.rot('lUpperArm', .30 * k - .10 * b, 0, .12 * k); P.rot('lForeArm', -.35 * b, 0, 0); P.rot('head', .06 * b, -.18 * k + .16 * b, .10 * b); fingers(P, 1, 'spread', k); fingers(P, 1, 'fist', .7 * b); lids(P, D, .55 * b); eyes(P, .15 * b, .10 * b); },
});
// Hit in the belly: folded over both arms, knees soft, up again slowly.
const hurt3 = told({
  lf: [[0, 0, 0, 0, 0, 0], [.20, 0, 0, 0, 0, 0], [.36, .020, .025, -.060, .10, 0], [.50, .030, 0, -.110, 0, 0], [.85, .030, 0, -.110, 0, 0], [1.02, .010, .030, -.050, .08, 0], [1.18, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0, 0, 0, 0], [.14, 0, .040, -.110, .14, 0, 0], [.45, 0, .110, -.120, .24, 0, .02], [.80, 0, .080, -.090, .16, 0, .01], [1.28, 0, 0, 0, 0, 0, 0]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.14, .24, 0, 0, .16, 0, 0], [.45, .26, .04, 0, .22, .05, 0], [.82, .18, .02, 0, .16, .03, 0], [1.29, 0, 0, 0, 0, 0, 0]], l: spell(.02, .17, .85, 1.24, BELLY), r: spell(.04, .22, .80, 1.20, off(BELLY, -.030, -.060, .055)), blink: [], breaths: 1,
  also(P, t, D) { const k = swell(0, .12, .26, .55)(t), b = swell(.20, .45, .85, 1.25)(t); P.rot('neck', -.22 * k + .05 * b, 0, 0); P.rot('head', -.18 * k + .10 * b, .06 * b, .04 * b); lids(P, D, Math.max(.9 * swell(.02, .10, .22, .34)(t), .5 * b)); },
});

/**
 * Somebody going down, told in phases of the clip. hips [t, x, d, z, rx, ry, rz]: d = 0 standing .. 1 lying with the hips `low` metres above the ground; left, right [t, x outward, y, z, pitch, yaw, roll]
 * from their own print; trunk [t, spine x y z, chest x y z, face down, face turned, head on the shoulder].
 */
function falling(D, Q, { low, hips, left, right, trunk, arms, shut, also = null }) {
  const k = legSize(D), H = lineOf(hips), F = [lineOf(left), lineOf(right)], T = lineOf(trunk), A = arms.map(handWay), S = standHips(D, Q, 0, 0, 0), floor = low * (D.her ? .93 : 1);
  return (t, P0) => {
    const P = new Pose(P0, D), h = H(t), g = 1 - ss(0, .22, t), lie = ss(.4, 1.2, Math.abs(h[5]));
    const feet = F.map((f, i) => { const [x, y, z, pitch, yaw, roll] = f(t), q = i ? Q.right : Q.left, s = i ? -1 : 1; return { x: q[0] + s * x * k, y: D.ankleY + y * k, z: q[1] + z * k, pitch, toe: Math.max(0, pitch) * .5, yaw: q[2] * ss(.7, .3, t) + yaw, roll }; });
    plant(P, D, { x: S.x * g + h[0] * k, y: lerp(S.y, floor, h[1]), z: S.z + h[2] * k, rx: h[3], ry: S.ry * g + h[4], rz: S.rz * g + h[5] }, feet);
    if (lie > 0) for (const [n] of SKIRT) P.rot(n, 0, 0, h[5] * .8 * lie); // on the ground the coat stays along the body instead of hanging from it
    const a = A.map((q) => q(t)); standUpper(P, Q, 0, 0, { ry: S.ry * g, rz: S.rz * g }, [1 - a[0].w, 1 - a[1].w]);
    const c = T(t); P.rot('spine', c[0], c[1], c[2]); P.rot('chest', c[3], c[4], c[5]); P.rot('neck', c[6] * .6, c[7] * .4, c[8] * .5); P.rot('head', c[6] * .4, c[7] * .6, c[8] * .5);
    if (also) also(P, t); handAt(P, D, 1, a[0]); handAt(P, D, -1, a[1]); lids(P, D, shut(t));
  };
}
const LIMP = [[.245, .460, .100], [-.10, -1, .20], [-1, 0, 0], 'relaxed', [.70, -.30, -1]];
/** The knees go first, he stays on them for a breath, then forward on to the hands and the chest, the face turned to the side. */
const fall2 = (D, Q) => {
  const foot = (dz) => [[0, 0, 0, 0, 0, 0, 0], [.12, 0, 0, 0, .10, 0, 0], [.38, .010, .047, dz, 1.20, 0, 0], [.50, .010, .047, dz, 1.20, 0, 0], [.72, .015, .039, dz, 1.35, 0, 0], [1, .015, .039, dz, 1.35, 0, 0]];
  const arm = (lag, x, y) => [[.04 + lag, 0, ...LIMP], [.26 + lag, 1, ...LIMP], [.42 + lag, 1, ...LIMP], [.56 + lag, 1, [.215, .040, .380], [0, .35, 1], [-.10, -.90, .35], 'spread', [1, -.50, -.30]], [.69 + lag, 1, [x, y, .105], [-.10, 1, .06], [0, .04, 1], 'soft', [1, -.30, -.25]]];
  return falling(D, Q, {
    low: .158, hips: [[0, 0, 0, 0, 0, 0, 0], [.12, 0, .050, .030, .08, 0, 0], [.38, 0, .575, .385, .10, 0, 0], [.46, 0, .585, .400, .20, 0, .02], [.60, .010, .740, .752, .95, 0, .03], [.70, .010, 1, .830, 1.50, 0, .02], [.75, .010, .980, .838, 1.46, 0, .02], [.81, .010, 1, .838, 1.50, 0, .02], [1, .010, 1, .838, 1.50, 0, .02]],
    left: foot(0), right: foot(-.050), trunk: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [.10, -.06, 0, 0, -.09, .05, 0, .10, 0, 0], [.36, .12, 0, 0, .14, 0, .02, .35, .10, .06], [.55, .14, 0, 0, .12, 0, 0, -.10, .35, 0], [.70, -.05, 0, 0, -.10, 0, 0, -.20, .95, 0], [.80, -.02, 0, 0, -.03, 0, 0, .40, 1.12, 0], [1, -.02, 0, 0, -.03, 0, 0, .40, 1.12, 0]],
    arms: [arm(0, .290, -.100), arm(.02, .270, .030)], shut: (t) => Math.max(.7 * swell(.03, .10, .14, .30)(t), ss(.66, .86, t)),
  });
};
/** Spun by the blow, folded over the right leg, down on the right side with one arm out. */
const fall3 = (D, Q) => falling(D, Q, {
  low: .215, hips: [[0, 0, 0, 0, 0, 0, 0], [.10, -.020, .030, -.040, -.05, -.30, 0], [.26, -.060, .160, -.020, .05, -.45, .10], [.42, -.150, .500, 0, .12, -.46, .38], [.56, -.290, .860, .030, .12, -.34, 1.02], [.66, -.345, 1, .040, .08, -.20, 1.50], [.73, -.345, .980, .040, .08, -.15, 1.44], [.80, -.345, 1, .040, .08, -.15, 1.50], [1, -.345, 1, .040, .08, -.15, 1.50]],
  left: [[0, 0, 0, 0, 0, 0, 0], [.38, 0, .010, 0, .20, 0, .10], [.58, .160, .060, 0, .10, 0, 1.0], [.72, .300, -.011, -.003, 0, -.10, 1.5], [1, .300, -.011, -.003, 0, -.10, 1.5]], right: [[0, 0, 0, 0, 0, 0, 0], [.36, 0, .008, 0, .15, 0, .10], [.56, -.300, .020, .060, .10, 0, 1.0], [.68, -.493, -.015, .124, 0, -.10, 1.5], [1, -.493, -.015, .124, 0, -.10, 1.5]],
  trunk: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [.12, -.06, -.15, 0, -.06, -.30, -.05, .05, -.30, 0], [.34, .10, -.10, -.04, .14, -.12, -.06, .25, -.10, -.05], [.56, .10, 0, -.12, .12, 0, -.12, .15, .10, -.10], [.67, .06, 0, -.10, .08, 0, -.10, .05, .10, .45], [.78, .10, 0, -.10, .10, 0, -.10, .15, .08, .80], [1, .10, 0, -.10, .10, 0, -.10, .15, .08, .80]],
  arms: [
    [[0, 0, ...LIMP], [.10, 1, [.330, .170, .180], [.50, .10, .80], [-.10, -.95, .20], 'spread', [.70, -.60, -1]], [.36, 1, ...LIMP], [.50, 1, ...LIMP], [.70, 1, [-.050, .240, .300], [-.75, -.25, .45], [-.45, -.10, -.70], 'relaxed', [.70, -1, .10]]],
    [[.05, 0, ...LIMP], [.30, 1, ...LIMP], [.54, 1, [.215, .110, .380], [.20, .10, 1], [-.20, -.90, .20], 'spread', [.60, -1, -.20]], [.69, 1, [.150, .080, .400], [.05, .15, 1], [-1, .10, .10], 'soft', [.20, -1, .10]]],
  ],
  shut: (t) => Math.max(.8 * swell(.03, .10, .14, .30)(t), ss(.62, .84, t)), also(P, t) { const u = ss(.50, .68, t); P.move('rUpperArm', .035 * u, 0, .040 * u); },
});
const lyingAfter = (fall) => (D, Q) => { const f = fall(D, Q); return (ph, P) => f(1, P); };

// ───────────────────────── anger, fear, traffic ─────────────────────────
const STOP = [[.125, .030, .440], [0, 1, .16], [-.05, -.10, 1], 'spread', [.90, -1, 0]];
const handStop = told({ // a palm to the car: no further
  hip: [[0, 0, 0, 0, 0, 0, 0], [.32, 0, .030, -.045, .03, .05, 0], [1.35, 0, .025, -.035, .03, .05, 0], [2.10, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.32, -.03, .06, 0, -.04, .10, 0], [1.35, -.01, .05, 0, -.01, .09, 0], [2.10, 0, 0, 0, 0, 0, 0]],
  rf: [[0, 0, 0, 0, 0, 0], [.10, 0, .035, -.040, .15, 0], [.30, .015, 0, -.090, 0, 0], [1.40, .015, 0, -.090, 0, 0], [1.60, .010, .030, -.045, .10, 0], [1.82, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.03, -.08, .05], [1.00, 0, 0]],
  r: [[.02, 0, ...STOP], [.30, 1, ...STOP], [.60, 1, ...off(STOP, 0, .010, .020)], [1.25, 1, ...STOP], [2.00, 0, ...STOP]], l: spell(.10, .42, 1.10, 1.85, off(GUARD, .060, .140, -.040, 'soft')), blink: [.70, 1.75], breaths: 1,
});
const FLING = [[.330, -.020, .260], [.45, .70, .60], [-.30, .40, .85], 'spread', [.90, -1, -.30]], DEMAND = [[.170, .200, .380], [.10, .10, 1], [-.35, .90, 0], 'spread', [.80, -1, -.30]];
const angryArms = told({ // both arms thrown up at it, and then: well?
  hip: [[0, 0, 0, 0, 0, 0, 0], [.30, 0, .030, -.020, .02, 0, 0], [.55, 0, -.004, .010, -.02, 0, 0], [1.05, 0, .040, .035, .07, .06, 0], [1.60, 0, .030, .030, .05, -.04, 0], [2.45, 0, 0, 0, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.30, .04, 0, 0, .05, 0, 0], [.55, -.06, 0, 0, -.09, 0, 0], [1.05, .06, .04, 0, .06, .08, 0], [1.60, .05, -.04, 0, .04, -.06, 0], [2.48, 0, 0, 0, 0, 0, 0]],
  lf: [[0, 0, 0, 0, 0, 0], [.72, 0, 0, 0, 0, 0], [.86, 0, .050, .060, .05, 0], [1.00, 0, 0, .110, 0, 0], [1.85, 0, 0, .110, 0, 0], [2.02, 0, .030, .050, .10, 0], [2.25, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.10, .05, -.06], [1.45, 0, 0]],
  l: [[.08, 0, ...FLING], [.50, 1, ...FLING], [.70, 1, ...off(FLING, .015, -.015, 0)], [1.02, 1, ...DEMAND], [1.28, 1, ...off(DEMAND, .030, -.030, -.020)], [1.52, 1, ...off(DEMAND, .010, .010, .010)], [2.35, 0, ...DEMAND]], r: [[.12, 0, ...FLING], [.54, 1, ...FLING], [.74, 1, ...off(FLING, .015, -.015, 0)], [1.06, 1, ...DEMAND], [1.32, 1, ...off(DEMAND, .030, -.030, -.020)], [1.56, 1, ...off(DEMAND, .010, .010, .010)], [2.40, 0, ...DEMAND]], blink: [.32, 1.40], breaths: 1,
  also(P, t) { const k = swell(.2, .5, .75, 1.0)(t); P.move('lUpperArm', 0, .022 * k, 0); P.move('rUpperArm', 0, .022 * k, 0); P.rot('head', 0, .10 * wobble(t, 2.2, 1.0, 1.15, 1.6, 1.9), .03 * k); },
});
const FISTS = { l: [[.170, .185, .320], [-.10, .55, .85], [-.85, 0, -.20], 'fist', [.80, -1, -.30]], r: [[.150, .040, .330], [-.10, .85, .45], [-.85, 0, -.30], 'fist', [.90, -1, -.10]] };
const rage = told({ // the right fist goes up and down with every word; a stamp; round again
  over: [[0, .2], [1.9, .2], [2.4, 0], [3.2, 0], [4.1, .2]], hip: [[0, 0, .035, .015, .07, .05, 0], [1.05, 0, .045, .020, .09, .08, 0], [2.1, 0, .030, .010, .06, -.06, 0], [3.2, 0, .045, .020, .09, -.03, 0], [4.15, 0, .035, .015, .07, .05, 0]], body: [[0, .07, .04, 0, .06, .08, 0], [2.1, .05, -.05, 0, .04, -.10, 0], [3.1, .10, 0, 0, .08, 0, 0], [4.15, .07, .04, 0, .06, .08, 0]],
  rf: [[0, 0, 0, 0, 0, 0], [2.35, 0, 0, 0, 0, 0], [2.62, 0, .110, .040, -.05, 0], [2.80, 0, 0, 0, 0, 0]], see: [[0, 0, -.02], [1.7, .10, .02], [2.7, 0, -.02]], blink: [.9, 2.85],
  r: [[0, 1, ...FISTS.r], ...again(.15, 1.75, 4, (t, k) => [t, 1, ...off(FISTS.r, 0, .105 * k, .045 * k)]), [2.3, 1, ...off(FISTS.l, .03, .02, -.02)], [2.7, 1, ...off(FISTS.l, .02, .06, .02)], [3.3, 1, ...off(FISTS.r, .02, -.03, -.03)], [4.15, 1, ...FISTS.r]], l: [[0, 1, ...FISTS.l], [1.8, 1, ...off(FISTS.l, .02, .03, -.02)], ...again(2.0, 3.0, 2, (t, k) => [t, 1, ...off(FISTS.l, .010, .090 * k - .050, .035 * k)]), [3.7, 1, ...FISTS.l]],
  also(P, t) { const b = Math.max(0, wobble(t, 2.5, .1, .3, 1.6, 1.9)) + swell(2.65, 2.80, 2.85, 3.10)(t); P.rot('chest', .035 * b, 0, 0); P.rot('neck', .03, 0, 0); P.rot('head', -.10 + .05 * b, .05 * wobble(t, 1.9, 2.0, 2.3, 3.0, 3.3), 0); P.move('lUpperArm', 0, .012, 0); P.move('rUpperArm', 0, .012, 0); },
});
/** Not down on the ground yet: turned away, one arm over the head, the other held against it. */
const cower2 = (D, Q) => (ph, P0) => {
  const P = new Pose(P0, D), w = TAU * ph, duck = swell(.20, .30, .42, .62)(ph), peek = swell(.66, .74, .84, .94)(ph), shy = .005 * Math.sin(7 * w);
  stance(P, D, braced(D, Q, [.130, .060, .30], [-.120, -.140, -.20], { sink: .165 + .045 * duck, back: .070, tip: .20 }), 2 * w, w, 0, [0, 0]);
  P.rot('spine', .26 + .06 * duck, -.10, 0); P.rot('chest', .20 + .05 * duck + shy, -.16, -.04); P.rot('neck', .14 - .16 * peek, .05 + .16 * peek, 0); P.rot('head', .22 - .26 * peek, .10 + .22 * peek, -.08); eyes(P, .20 * peek, -.10 * peek); lids(P, D, .8 * (1 - peek));
  for (const [s, r] of [[1, onFace(D, [-.030, .262, .015], [-.95, .25, -.18], [0, -1, .10], .110, 'spread', [.90, -.30, .60])], [-1, onFace(D, [.060, .130, .150], [-.42, .90, .05], [-.15, .10, 1], .120, 'spread', [.90, -.80, .40])]]) { const at = [r[0][0], r[0][1] + .030 * peek * s + shy, r[0][2] + .020 * peek]; reach(P, D, s, at, r[4], r[1], r[2]); fingers(P, s, r[3], .6); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .020, .008); }
};

// ───────────────────────── two more ways to pass the time ─────────────────────────
/** Feet together, knees and shoulders on the beat, both hands in the air for two bars out of four. */
const dance2 = (D, Q) => (ph, P0) => {
  const P = new Pose(P0, D), k = legSize(D), w = TAU * ph, b = .5 - .5 * Math.cos(8 * w), side = osc(2 * w), up = swell(.10, .24, .52, .66)(ph), feet = [1, -1].map((s) => { const p = .22 * Math.max(0, -s * side) + .06 * (1 - b), a = onBall(D, p); return { x: s * .115 * k, y: a[0], z: s * .012 * k + a[1], pitch: p, toe: p, yaw: s * .20 }; });
  const R = { x: .036 * k * side, y: D.ankleY + (D.hipY - D.ankleY) * .972 - .026 * k * b, z: -.010 * k * b, rx: .04, ry: .12 * Math.sin(2 * w - .4), rz: .060 * side }; plant(P, D, room(D, R, feet), feet);
  P.rot('spine', .03 + .02 * b, -.05 * Math.sin(2 * w - .6), -R.rz * 1.0); P.rot('chest', .01 + .03 * b, -.10 * Math.sin(2 * w - .8), -.05 * osc(2 * w - .4)); P.rot('neck', .02 * b, .05 * Math.sin(2 * w), .03 * side); P.rot('head', .02 + .05 * b - .08 * up, .10 * Math.sin(w), .03 * side);
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    const x = Math.sin(2 * w + (s > 0 ? 0 : PI)); P.rot(p + 'UpperArm', (-.30 + .22 * x) * (1 - up), 0, s * (.18 + .05 * b) * (1 - up)); P.rot(p + 'ForeArm', (-1.25 - .20 * x) * (1 - up), -s * .30 * (1 - up), 0); P.move(p + 'UpperArm', 0, .010 * b + .015 * up, 0);
    if (up > 0) { reach(part(P, up), D, s, [.190 + .030 * side * s, -.330 + .030 * b, .130], [1, -.40, .10], [-.10 + .20 * side * s, 1, .10], [-.30, 0, 1]); fingers(P, s, 'soft', up); } fingers(P, s, 'hold', .7 * (1 - up));
  }
  lids(P, D, .20); blinks(P, D, ph, 72, [.33, .80]);
};
/** On the ground again, but gone from the world: one leg out, one hand on the raised knee, the other beside the hip, the head back against the wall. */
const sit2 = (D, Q) => (ph, P0) => {
  const P = new Pose(P0, D), k = legSize(D), w = TAU * ph, b = Math.sin(2 * w), nod = swell(.45, .58, .72, .86)(ph);
  plant(P, D, { x: 0, y: .165, z: -.15 * k, rx: -.16, ry: .03, rz: 0, seat: .92 }, [{ x: .125 * k, y: D.ankleY, z: .31 * k, pitch: 0, toe: 0, yaw: .10 }, { x: -.150 * k, y: D.ankleY * .41 - D.heel * .91, z: .70 * k, pitch: -1.15, toe: 0, yaw: -.30 }]);
  P.rot('spine', .14, -.02, .02); P.rot('chest', .08 - .016 * b, -.02, .02); P.rot('neck', -.06 + .16 * nod, .06, 0); P.rot('head', -.16 + .30 * nod - .02 * b, .10 + .04 * Math.sin(w), .05); lids(P, D, .45 + .20 * nod);
  touch(P, 1, [.118 * k + .010, .475 * k + .012 + .004 * b, .150 * k], [-.10, -.30, 1], [0, -1, -.25], [1, -.40, -.30], 1, 'room'); fingers(P, 1, 'relaxed'); touch(P, -1, [.285, .018, -.020], [.15, 0, 1], [0, -1, 0], [.50, .10, -1], 1, 'room'); fingers(P, -1, 'straight', .8);
};

// ───────────────────────── at the wheel ─────────────────────────
// The point between the hips is at y = 0; the wheel stands .44 ahead and .28 up, leaning away at the top; their window is on the left, its sill .42 out and .30 up.
/** A hand on the rim: a = how far up from level, seen on that hand's own side. */
const rim = (a, pose = 'grip') => [[Math.cos(a) * .165 + .012, .28 + Math.sin(a) * .152, .44 + Math.sin(a) * .064 - .004], [-.15 - .5 * Math.sin(a), .40 + .4 * Math.cos(a), .90], [-Math.cos(a), -Math.sin(a) * .9, .15], pose, [.75, -1, -.30]];
const HOLD = rim(.30), LAP = [[.120, .128, .220], [-.25, -.12, 1], [0, -1, 0], 'relaxed', [.80, -.50, -1]], OUT = [[.600, .515, .190], [.05, 1, .10], [-.25, 0, 1], 'fist', [.60, -1, -.10]];
/** Like told(), for somebody on a car seat. hip [t, rx, ry, rz], body as in told(); hands are given as palms on places in the car. */
const seated = (spec) => (D, Q, dur, frames, once) => {
  const T = typeof spec === 'function' ? spec(D) : spec, n = once ? frames - 1 : frames, hip = T.hip && lineOf(T.hip), body = T.body && lineOf(T.body), l = handWay(T.l || [[0, 1, ...HOLD]]), r = handWay(T.r || [[0, 1, ...HOLD]]), see = attention(T.see || [[0, 0, 0]]), wink = (T.blink || [dur * .2, dur * .7]).map((t) => t / dur), breaths = Math.max(1, Math.round(dur / 3.4));
  return (ph, P0) => {
    const P = new Pose(P0, D), t = ph * dur, b = Math.sin(TAU * ph * breaths), h = hip ? hip(t) : [0, 0, 0], c = body ? body(t) : [0, 0, 0, 0, 0, 0];
    plant(P, D, { x: 0, y: 0, z: 0, rx: -.16 + h[0], ry: h[1], rz: h[2], seat: 1 }, [{ x: .150, y: -.255, z: .655, pitch: -.35, toe: 0, yaw: .12 }, { x: -.110, y: -.255, z: .675, pitch: -.40, toe: 0, yaw: -.06 }]);
    P.rot('spine', .07 + c[0], c[1], c[2]); P.rot('chest', .05 + c[3] - .012 * b, c[4], c[5]); P.rot('neck', .03, 0, 0); P.rot('head', .01, 0, 0); see(P, t); if (T.also) T.also(P, t, D);
    for (const [s, q] of [[1, l(t)], [-1, r(t)]]) { const turn = touch(P, s, q.at, q.F, q.N, q.pole, 1, 'room'); if (T.phone && s < 0) takeOut(P, D, turn); fingers(P, s, q.a, 1 - q.k); fingers(P, s, q.b, q.k); }
    blinks(P, D, ph, n, wink);
  };
};
/** Both hands turn the wheel: rows [second, angle], + = to the left. */
const steer = (rows, a = .30) => ({ l: rows.map(([t, d]) => [t, 1, ...rim(a - d)]), r: rows.map(([t, d]) => [t, 1, ...rim(a + d)]) });
const seatDrive = seated({ ...steer([[0, 0], [1.4, .10], [2.6, -.06], [3.9, .05], [5.2, -.12], [6.6, .04], [7.8, 0]]), see: [[0, 0, 0], [1.2, .28, .02], [2.3, 0, 0], [3.6, -.40, -.14], [4.3, 0, .02], [6.2, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [2.6, 0, .02, -.01, 0, .02, 0], [5.2, .01, -.02, .01, 0, -.02, 0], [7.8, 0, 0, 0, 0, 0, 0]], blink: [1.25, 3.62, 6.4] });
const seatDrive2 = seated({ // one hand over the top of the wheel, the other arm on the sill
  l: [[0, 1, [.425, .322, .200], [-.10, -.10, 1], [0, -1, .10], 'relaxed', [1, .20, -.80]], [2.4, 1, [.425, .322, .215], [-.10, -.10, 1], [0, -1, .10], 'relaxed', [1, .20, -.80]], [5.9, 1, [.425, .322, .200], [-.10, -.10, 1], [0, -1, .10], 'relaxed', [1, .20, -.80]]], r: [[0, 1, ...rim(1.05, 'hold')], [1.7, 1, ...rim(.92, 'hold')], [3.4, 1, ...rim(1.12, 'hold')], [5.9, 1, ...rim(1.05, 'hold')]],
  hip: [[0, -.04, 0, -.02], [6, -.04, 0, -.02]], body: [[0, 0, -.03, -.03, 0, -.04, -.03], [3, .01, -.02, -.04, 0, -.02, -.03], [5.9, 0, -.03, -.03, 0, -.04, -.03]], see: [[0, .05, 0], [1.5, .62, .03], [2.8, .05, -.02], [4.4, .05, 0]], blink: [1.55, 2.9, 5.2],
});
const seatWait = seated((D) => { // the light is red: chin on the fist, fingers counting on the rim
  const cheek = [[D.her ? .090 : .096, D.her ? .610 : .645, .055], [-.12, 1, .08], [-1, .10, -.10], 'hold', [1, -.70, .10]], drum = (t) => Math.max(0, wobble(t, 2.6, 1.0, 1.2, 2.8, 3.1)) + Math.max(0, wobble(t, 2.6, 5.2, 5.4, 6.4, 6.7)); return {
    l: [[0, 1, ...cheek]], r: [[0, 1, ...rim(.95, 'soft')]], hip: [[0, -.05, 0, -.05], [8, -.05, 0, -.05]], body: [[0, .02, 0, -.08, .02, 0, -.08], [4, .03, 0, -.08, .03, 0, -.08], [7.8, .02, 0, -.08, .02, 0, -.08]], see: [[0, .05, -.06], [1.8, -.42, .02], [3.6, .10, -.20], [5.6, .05, -.06]], blink: [1.85, 3.7, 5.7, 7.2],
    also(P, t) { const d = drum(t); P.rot('rIndex1', 0, 0, -.22 * d); P.rot('rMid1', 0, 0, .18 * d); P.rot('head', 0, 0, -.10); },
  };
});
const seatPhone = seated({ // the thing in the hand first, the road now and then
  phone: true, r: [[0, 1, [.045, .285, .285], [-.25, .78, .50], [-.08, .45, -.88], 'slab', [.80, -1, -.30]]], l: [[0, 1, ...LAP]], hip: [[0, -.05, 0, 0], [7, -.05, 0, 0]], body: [[0, .05, 0, 0, .07, 0, 0], [3.4, .04, 0, 0, .05, 0, 0], [6.8, .05, 0, 0, .07, 0, 0]], see: [[0, -.06, .55], [3.0, 0, .02], [4.0, .30, .02], [4.8, -.06, .55]], blink: [.8, 3.05, 4.85],
  also(P, t) { const w = swell(.1, .3, 2.7, 3.0)(t) + swell(5.0, 5.3, 6.5, 6.9)(t); P.rot('rThumb', .10 * Math.sin(TAU * 1.7 * t) * w, .10 * Math.sin(TAU * 1.1 * t) * w, 0); },
});
const seatPassenger = seated({ // hands in the lap, out of the other window most of the time
  l: [[0, 1, [.015, .150, .205], [-.90, -.10, .40], [0, -1, .05], 'soft', [.90, -.50, -.60]]], r: [[0, 1, [.030, .182, .215], [-.90, -.12, .35], [0, -1, .05], 'relaxed', [.90, -.50, -.60]]], hip: [[0, -.08, -.04, 0], [8, -.08, -.04, 0]], body: [[0, .02, -.04, .02, .02, -.05, .02], [4, .02, 0, 0, .02, 0, 0], [7.8, .02, -.04, .02, .02, -.05, .02]],
  see: [[0, -.75, 0], [2.6, 0, .02], [4.0, .45, .04], [5.2, -.75, 0]], blink: [.9, 2.65, 4.05, 5.25],
});
// Once, from both hands on the wheel and back.
const HUB = [[.005, .290, .428], [-.35, .92, .15], [0, -.10, 1], 'straight', [.80, -1, -.10]], here = [0, 1, ...HOLD];
const seatHonk = seated({ r: [here, [.18, 1, ...off(HUB, 0, .006, -.060)], [.27, 1, ...HUB], [.38, 1, ...off(HUB, 0, .004, -.035)], [.47, 1, ...HUB], [.66, 1, ...HUB], [.88, 1, ...HOLD]], body: [[0, 0, 0, 0, 0, 0, 0], [.27, .03, .02, 0, .04, .03, 0], [.66, .03, .02, 0, .04, .03, 0], [.9, 0, 0, 0, 0, 0, 0]], blink: [.5], also(P, t) { const k = swell(.05, .25, .6, .9)(t); P.rot('head', -.05 * k, 0, 0); } });
const seatFist = seated({ // the arm goes over the sill, shakes, and comes in again
  l: [here, [.22, 1, [.330, .470, .250], [-.05, .90, .40], [-.40, -.10, 1], 'hold', [.60, -1, -.10]], [.50, 1, ...OUT], ...again(.60, 1.60, 3, (t, k) => [t, 1, ...off(OUT, -.010 * k, .050 * k, .050 * k)]), [1.95, 1, [.330, .470, .250], [-.05, .90, .40], [-.40, -.10, 1], 'hold', [.60, -1, -.10]], [2.35, 1, ...HOLD]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.5, 0, .06, -.10, .02, .10, -.10], [1.6, .02, .06, -.10, .03, .10, -.10], [2.35, 0, 0, 0, 0, 0, 0]], hip: [[0, 0, 0, 0], [.5, 0, .02, -.05], [1.6, 0, .02, -.05], [2.35, 0, 0, 0]], see: [[0, 0, 0], [.05, .80, .02], [1.35, 0, 0]], blink: [.10, 1.40], also(P, t) { const k = swell(.3, .6, 1.5, 1.9)(t); P.rot('head', -.03 * k + .035 * Math.abs(wobble(t, 1.5, .5, .7, 1.5, 1.7)), 0, .10 * k); },
});
const PALM_OUT = [[.560, .560, .220], [.10, 1, .05], [-.10, 0, 1], 'spread', [.60, -1, -.10]];
const seatWave = seated({
  l: [here, [.25, 1, [.320, .470, .250], [-.05, .90, .40], [-.40, -.10, 1], 'soft', [.60, -1, -.10]], [.60, 1, ...PALM_OUT], ...again(.70, 1.45, 2, (t, k) => [t, 1, ...off(PALM_OUT, .055 * k, -.010 * k, 0)]), [1.75, 1, [.320, .470, .250], [-.05, .90, .40], [-.40, -.10, 1], 'soft', [.60, -1, -.10]], [2.15, 1, ...HOLD]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.6, 0, .03, -.06, 0, .05, -.06], [1.5, 0, .03, -.06, 0, .05, -.06], [2.15, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.05, .60, 0], [1.10, 0, 0]], blink: [.10, 1.20],
});
const ASK = [[.240, .430, .330], [.25, .15, 1], [-.10, 1, 0], 'spread', [.70, -1, -.30]];
const seatPalm = seated({ // both palms up over the wheel: what is this supposed to be?
  r: [here, [.35, 1, ...ASK], [.60, 1, ...off(ASK, .010, .030, .010)], [.90, 1, ...ASK], [1.35, 1, ...off(ASK, .010, .020, .010)], [1.95, 1, ...HOLD]], l: [here, [.45, 1, ...off(ASK, -.010, -.010, -.010)], [1.20, 1, ...off(ASK, 0, .010, 0)], [1.85, 1, ...HOLD]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.4, -.02, 0, 0, -.03, 0, 0], [1.3, -.02, 0, 0, -.03, 0, 0], [1.95, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.10, 0, -.04], [.90, 0, 0]], blink: [.25, 1.40], also(P, t) { const k = swell(.1, .45, 1.2, 1.8)(t); P.move('lUpperArm', 0, .024 * k, 0); P.move('rUpperArm', 0, .024 * k, 0); P.rot('head', 0, .08 * wobble(t, 1.8, .4, .6, 1.2, 1.5), .10 * k); },
});
const seatLeanOut = seated({ // up on the sill with one hand, head out of the window, a look past whatever stands in front
  l: [here, [.40, 1, [.420, .325, .180], [.15, -.05, 1], [0, -1, 0], 'hold', [.70, .20, -1]], [1.90, 1, [.420, .325, .180], [.15, -.05, 1], [0, -1, 0], 'hold', [.70, .20, -1]], [2.55, 1, ...HOLD]], hip: [[0, 0, 0, 0], [.70, .10, .05, -.12], [1.85, .10, .05, -.12], [2.60, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.75, .06, .04, -.26, .05, .05, -.28], [1.80, .06, .04, -.26, .05, .05, -.28], [2.62, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.12, .35, 0], [.95, -.10, .03], [1.60, 0, 0]], blink: [.20, 1.65], also(P, t) { const k = ss(.15, .75, t) * ss(2.55, 1.85, t); P.rot('neck', 0, 0, .14 * k); P.rot('head', 0, 0, .16 * k); },
});
const seatLookBack = seated({ // the right arm over the other seat, the whole back turned
  r: [here, [.45, 1, [.400, .455, .020], [.55, -.05, -.10], [-.15, -.95, .10], 'relaxed', [.50, -1, .20]], [.75, 1, [.420, .450, -.110], [.45, -.25, -.80], [-.20, -.95, .10], 'relaxed', [.60, -1, .40]], [2.00, 1, [.420, .450, -.110], [.45, -.25, -.80], [-.20, -.95, .10], 'relaxed', [.60, -1, .40]], [2.70, 1, ...HOLD]], hip: [[0, 0, 0, 0], [.7, .02, -.12, .03], [2.0, .02, -.12, .03], [2.7, 0, 0, 0]],
  body: [[0, 0, 0, 0, 0, 0, 0], [.7, .02, -.20, .02, .02, -.24, .02], [2.0, .02, -.20, .02, .02, -.24, .02], [2.75, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.08, -1.10, .02], [1.65, 0, 0]], blink: [.15, 1.30, 1.75],
});

// What you do to them on the road, and what they make of it.
const seatFlinch = seated({ // whoa: back into the seat, elbows locked, shoulders at the ears, and slowly out of it
  ...steer([[0, 0], [.16, -.16], [.42, .10], [.80, 0], [1.5, 0]]), hip: [[0, 0, 0, 0], [.14, -.07, 0, 0], [.60, -.05, 0, 0], [1.45, 0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.14, -.07, .02, 0, -.06, .02, 0], [.38, .05, 0, 0, .05, 0, 0], [.75, -.02, 0, 0, -.02, 0, 0], [1.5, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.05, 0, -.03], [1.0, 0, 0]], blink: [.10, .95],
  also(P, t) { const k = swell(.02, .14, .55, 1.4)(t); P.move('lUpperArm', 0, .022 * k, 0); P.move('rUpperArm', 0, .022 * k, 0); P.rot('head', .06 * swell(.14, .32, .4, .75)(t) - .05 * k, 0, 0); },
});
const seatShake = seated({ // no word, only the head, twice, and a breath
  body: [[0, 0, 0, 0, 0, 0, 0], [.7, .02, 0, 0, .03, 0, 0], [1.7, -.02, 0, 0, -.03, 0, 0], [2.4, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [1.75, 0, .10], [2.2, 0, 0]], blink: [.30, 1.70], also(P, t) { P.rot('head', .05 * swell(.1, .5, 1.6, 2.2)(t), .20 * wobble(t, 1.35, .25, .55, 1.35, 1.75), 0); },
});
const slam = off(rim(1.10, 'straight'), .010, .085, -.030), rest = rim(1.05, 'straight');
const seatSlap = seated({ // the flat hand on top of the wheel, twice, the second time for good
  r: [here, [.22, 1, ...slam], [.33, 1, ...rest], [.40, 1, ...rest], [.62, 1, ...slam], [.72, 1, ...rest], [1.10, 1, ...rest], [1.70, 1, ...HOLD]], body: [[0, 0, 0, 0, 0, 0, 0], [.22, -.02, .02, 0, -.03, .03, 0], [.33, .04, .01, 0, .05, .02, 0], [.62, -.02, .02, 0, -.03, .03, 0], [.72, .06, .01, 0, .07, .02, 0], [1.10, .04, .01, 0, .05, .02, 0], [1.75, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0], [.85, 0, -.06], [1.4, 0, 0]], blink: [.32, .71], also(P, t) { const k = Math.max(swell(.30, .34, .36, .52)(t), swell(.69, .73, .76, 1.05)(t)); P.rot('head', .07 * k, 0, 0); },
});
const BECK = [[.255, .455, .335], [-.30, 1, .15], [-1, -.10, -.10], 'soft', [.80, -1, -.20]], SWEEP = [[.090, .470, .350], [-.95, .55, .10], [-.45, .10, -1], 'soft', [.80, -1, -.10]];
const seatGo = seated({ // go on, you first: one hand draws a line across the windscreen, twice, with a nod
  r: [here, [.35, 1, ...BECK], [.62, 1, ...SWEEP], [.98, 1, ...BECK], [1.26, 1, ...SWEEP], [1.95, 1, ...HOLD]], body: [[0, 0, 0, 0, 0, 0, 0], [.6, .02, .03, 0, .02, .04, 0], [1.3, .02, .03, 0, .02, .04, 0], [2.0, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.10, 0, -.02], [1.6, 0, 0]], blink: [.55, 1.60], also(P, t) { P.rot('head', .10 * (swell(.45, .62, .66, .90)(t) + swell(1.10, 1.26, 1.30, 1.60)(t)), 0, .05 * swell(.2, .5, 1.4, 1.8)(t)); },
});
const THANK = [[.225, .490, .345], [-.05, 1, .05], [-.05, 0, 1], 'straight', [.80, -1, -.20]];
const seatThanks = seated({ // the hand up from the wheel for a moment
  r: [here, [.30, 1, ...THANK], [.85, 1, ...off(THANK, 0, .012, 0)], [1.35, 1, ...HOLD]], body: [[0, 0, 0, 0, 0, 0, 0], [.4, .01, 0, 0, .02, 0, 0], [1.4, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [.10, 0, -.02], [1.1, 0, 0]], blink: [.95], also(P, t) { P.rot('head', .10 * swell(.32, .50, .56, .82)(t), 0, 0); },
});
const seatGlare = seated({ // slowly past, one hand on top of the wheel, the other palm turned up, and the head goes on shaking
  r: [here, [.40, 1, ...rim(1.05, 'hold')], [2.60, 1, ...rim(1.05, 'hold')], [3.10, 1, ...HOLD]], l: [here, [.55, 1, ...ASK], [1.00, 1, ...off(ASK, .015, .030, 0)], [1.50, 1, ...ASK], [2.20, 1, ...HOLD]], body: [[0, 0, 0, 0, 0, 0, 0], [.5, -.02, .05, 0, -.02, .06, 0], [2.4, -.02, .05, 0, -.02, .06, 0], [3.1, 0, 0, 0, 0, 0, 0]],
  see: [[0, 0, 0]], blink: [1.30, 2.75], also(P, t) { P.rot('head', .03, .11 * wobble(t, 1.0, .7, 1.1, 2.3, 2.8), .06 * swell(.3, .7, 2.2, 2.9)(t)); },
});

/** Everything told in moves.js. */
const EXTRA = moves({ told, spell, off, again, wobble, swell, ss, lerp, onFace, touch, fingers, lids, reach, HIP, POCKET, OPEN, CUPPED, FRAME, HIGH });

const ACTIONS = [ // [name, frames, seconds, pose, once, touch]: touch = arms that rest on their own body on purpose
  ['aim', 48, 4.4, aim], ['fire', 26, .55, fire, true], ['hurt', 32, 1.05, hurt, true, 'l'], ['fall', 52, 1.55, fall, true], ['dead', 4, 6, dead, false, true], ['cower', 52, 3.6, cower, false, true], ['phone', 64, 6.4, phone, false, 'r'], ['point', 44, 2.8, point],
  ['handsUp', 40, 4.2, handsUp], ['grab', 40, 1.9, grab], ['argue', 76, 5.2, argue], ['dance', 60, 2.3, dance], ['sit', 44, 7.5, sit, false, true], ['film', 44, 7.0, film],
];

// What came later: standing, stumbling, taken by surprise. The same table, but the seconds are those of the man; she is a little quicker.
const MORE = [
  ['stand2', 64, 9, stand2, false, 'r'], ['stand3', 60, 8.4, stand3, false, true], ['stand4', 64, 9.6, stand4, false, true], ['look2', 48, 5.2, look2], ['look3', 52, 7, look3, false, 'l'], ['window', 72, 9, shopWindow, false, true], ['wallLean', 64, 10, wallLean, false, true],
  ['talkA', 76, 7.6, talkA], ['talkB', 84, 8.4, talkB], ['talkC', 60, 7, talkC, false, 'l'], ['talkD', 72, 6.6, talkD], ['listen', 60, 8, listen, false, true], ['laugh', 60, 3.6, laugh, false, true], ['foldArms', 52, 8, foldArms, false, true], ['phoneCall', 72, 9, phoneCall, false, true], ['photo', 64, 7.5, photo], ['selfie', 60, 6.5, selfie, false, 'l'],
  ['tapFoot', 64, 5, tapFoot, false, 'l'], ['rub', 72, 5, rub], ['lookUp', 52, 7, lookUp, false, 'l'], ['dance2', 72, 4.4, dance2], ['sit2', 48, 8.4, sit2, false, true],
  ['yawn', 48, 4, yawn, true], ['stretch', 50, 4.2, stretchUp, true], ['scratch', 50, 3.4, scratch, true], ['checkBag', 48, 4, checkBag, true, true], ['tieShoe', 64, 5.4, tieShoe, true, true], ['pointSign', 44, 3.6, pointSign, true], ['waveHi', 44, 2.8, waveHi, true], ['hail', 44, 3, hail, true], ['hail2', 46, 3, hail2, true], ['applaud', 64, 3.6, applaud, true], ['shrug', 30, 2, shrug, true], ['sneeze', 36, 2.2, sneeze, true],
  ['skid', 26, 1.1, skid, true], ['trip', 36, 1.7, trip, true], ['bumpL', 36, 1.9, bump(1), true], ['bumpR', 36, 1.9, bump(-1), true], ['jumpBack', 26, .9, jumpBack, true], ['startle', 24, 1.0, startle, true], ['startle2', 40, 1.9, startle2, true, 'r'], ['hurt2', 34, 1.2, hurt2, true, 'r'], ['hurt3', 36, 1.3, hurt3, true, true],
  ['fall2', 52, 1.7, fall2, true, true], ['dead2', 4, 6, lyingAfter(fall2), false, true], ['fall3', 52, 1.7, fall3, true, true], ['dead3', 4, 6, lyingAfter(fall3), false, true], ['handStop', 40, 2.2, handStop, true], ['angryArms', 52, 2.6, angryArms, true], ['cower2', 52, 3.8, cower2, false, true], ['rage', 72, 4.2, rage],
  ['seatDrive', 64, 8, seatDrive], ['seatDrive2', 48, 6, seatDrive2], ['seatWait', 64, 8, seatWait, false, true], ['seatPhone', 56, 7, seatPhone, false, 'l'], ['seatPassenger', 56, 8, seatPassenger, false, true],
  ['seatHonk', 30, .95, seatHonk, true], ['seatFist', 44, 2.4, seatFist, true], ['seatWave', 40, 2.2, seatWave, true], ['seatPalm', 40, 2.0, seatPalm, true], ['seatLeanOut', 44, 2.7, seatLeanOut, true], ['seatLookBack', 44, 2.8, seatLookBack, true],
  ['seatFlinch', 36, 1.55, seatFlinch, true], ['seatShake', 44, 2.4, seatShake, true], ['seatSlap', 40, 1.8, seatSlap, true], ['seatGo', 42, 2.05, seatGo, true], ['seatThanks', 32, 1.45, seatThanks, true], ['seatGlare', 52, 3.2, seatGlare, true],
  ...EXTRA.list,
];

// He walks with his weight, shoulders rolling, head a little down. She walks upright with a crisp heel, and coat and hair follow.
// curl rounds the back, gaze tips the face down, hunch lifts the shoulders, drop is how far they settle on each step, float > 0 dwells low (heavy)
// and < 0 dwells high (light), knee is leg length when passing, loose the slack in wrist and head, asym and tilt the small habits that make left and right differ.
const MAN_WALK = { dur: 1.05, stride: 1.36, reach: .363, off: .585, flat: .11, rise: .38, strike: .34, push: .92, lift: .056, track: .066, toeOut: .11, yaw: .095, chest: .085, roll: .048, shift: .030, lean: .050, curl: 0, gaze: .030, hunch: 0, arm: .33, elbow: .27, elbowSwing: .16, tuck: .050, nod: .016, sling: .030, fling: .030, sway: .016, knee: .992, float: -.05, drop: .006, loose: 1, asym: .07, tilt: .010, hold: null };
const WOMAN_WALK = { dur: .96, stride: 1.254, reach: .332, off: .575, flat: .085, rise: .37, strike: .33, push: .96, lift: .056, track: .036, toeOut: .05, yaw: .125, chest: .080, roll: .060, shift: .023, lean: .026, curl: 0, gaze: -.012, hunch: 0, arm: .38, elbow: .34, elbowSwing: .20, tuck: .050, nod: .010, sling: .008, fling: .052, sway: .028, knee: .992, float: -.04, drop: .004, loose: 1.1, asym: -.06, tilt: -.012, hold: null };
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

/** More ways to walk, from the same gait: [name, frames, gait, glance, twist, touch]. walkTalkL has the companion on the left; walkSqueezeL goes left shoulder first. */
function errands(G) {
  const m = (k, d, o) => ({ ...G, stride: G.stride * k, reach: G.reach * k, dur: G.dur * d, ...o }), beside = (side) => m(.90, 1.06, { hold: 'talk', side, chest: G.chest * .6, gaze: G.gaze - .02 }), slim = m(.78, .92, { hold: 'squeeze', chest: G.chest * .3, yaw: G.yaw * .5, shift: G.shift * .6, track: G.track * .9 });
  return [
    ['hurryLate', 48, m(1.16, .80, { lean: G.lean + .060, gaze: G.gaze + .02, yaw: G.yaw * 1.25, chest: G.chest * 1.2, shift: G.shift * .7, arm: G.arm * 1.25, elbow: .95, elbowSwing: G.elbowSwing * 1.2, push: G.push * 1.06, lift: G.lift * 1.15, nod: G.nod * 1.3, fling: G.fling * 1.7, loose: .7, off: G.off - .035 })],
    ['walkTired', 48, m(.74, 1.12, { lean: G.lean + .045, curl: .14, gaze: G.gaze + .16, hunch: -.010, yaw: G.yaw * .8, shift: G.shift * 1.35, roll: G.roll * 1.15, arm: G.arm * .36, elbow: G.elbow * .55, elbowSwing: G.elbowSwing * .4, strike: G.strike * .45, push: G.push * .66, lift: G.lift * .66, sway: G.sway * 1.4, knee: .978, float: .16, drop: .013, loose: 1.8 })],
    ['walkHandsBehind', 48, m(.82, 1.12, { hold: 'back', lean: G.lean - .015, curl: .03, chest: G.chest * .5, gaze: G.gaze + .03 }), null, 0, true], ['walkStrap', 48, m(.98, 1.0, { hold: 'strap', chest: G.chest * .8 }), null, 0, 'r'],
    ['walkTalkL', 48, beside(1), [.78, .02]], ['walkTalkR', 48, beside(-1), [-.78, .02]], ['walkSqueezeL', 32, slim, null, -1], ['walkSqueezeR', 32, slim, null, 1], ...EXTRA.walks(G),
  ];
}

/**
 * Clips of one person. For every mood NAME (walk, walkEasy, ...): NAME, the glances NAME + L / R / Up (same steps, so blend them at the same phase),
 * and the once-clips startNAME (standing -> phase 0) and stopNAME (phase .5 -> standing). While those two play, the body must move by travel(phase) metres.
 * errands() have no starts and stops: they are blended in and out of the plain walk at the same phase.
 * Standing clips all begin and end in the same pose with the same feet, so they can follow each other without a blend.
 */
function clipsOf(D, G0, Q, tempo) {
  const clips = {};
  for (const [name, G] of Object.entries(moods(G0))) {
    const g = gait(D, G), Name = name[0].toUpperCase() + name.slice(1), time = { dur: G.dur, stride: G.stride }, speed = G.stride / G.dur, touch = G.hold === 'pockets' || G.hold === 'cold' ? { touch: true } : {}, a = startWalk(D, g, Q), b = stopWalk(D, g, Q);
    clips[name] = { frames: 48, ...time, ...touch, pose: walk(D, g) };
    clips[name + 'L'] = { frames: 32, ...time, ...touch, pose: walk(D, g, [.62, -.04]) };
    clips[name + 'R'] = { frames: 32, ...time, ...touch, pose: walk(D, g, [-.62, -.04]) };
    clips[name + 'Up'] = { frames: 32, ...time, ...touch, pose: walk(D, g, [.14, -.40]) };
    clips['start' + Name] = { frames: 40, once: true, ...touch, dur: PACE * a.dist / speed, pace: PACE, ...a };
    clips['stop' + Name] = { frames: 44, once: true, ...touch, dur: PACE * b.dist / speed, pace: PACE, ...b };
  }
  for (const [name, G] of Object.entries(EXTRA.moods(G0))) { // something in the right hand from the first step to the last
    const g = gait(D, G), Name = name[0].toUpperCase() + name.slice(1), time = { dur: G.dur, stride: G.stride }, speed = G.stride / G.dur, at = (pose) => (ph, P) => pose(ph, new Pose(P, D)), a = startWalk(D, g, Q), b = stopWalk(D, g, Q);
    clips[name] = { frames: 40, ...time, pose: at(walk(D, g)) }; clips[name + 'L'] = { frames: 24, ...time, pose: at(walk(D, g, [.62, -.04])) }; clips[name + 'R'] = { frames: 24, ...time, pose: at(walk(D, g, [-.62, -.04])) };
    clips['start' + Name] = { frames: 32, once: true, dur: PACE * a.dist / speed, pace: PACE, ...a, pose: at(a.pose) }; clips['stop' + Name] = { frames: 34, once: true, dur: PACE * b.dist / speed, pace: PACE, ...b, pose: at(b.pose) };
  }
  for (const [name, frames, G, glance, twist, touch] of errands(G0)) clips[name] = { frames, dur: G.dur, stride: G.stride, ...(touch && { touch }), pose: walk(D, gait(D, G), glance || null, twist || 0) };
  for (const [name, frames, dur, make] of [['stand', 48, 6.2, stand], ['look', 64, 8.2, look], ['waitShift', 48, 7.4, waitShift], ['waitWatch', 64, 5.6, waitWatch], ['waitLight', 56, 6.6, waitLight], ['waitHands', 96, 6.4, waitHands]]) clips[name] = { frames, dur: dur * tempo, pose: make(D, Q) };
  const leg = D.hipY - D.ankleY; clips.run = { frames: 40, dur: .68 * tempo, stride: RUN * leg, pose: run(D) };
  for (const [name, [frames, dur, how]] of Object.entries(RUNS)) clips[name] = { frames, dur: dur * tempo, stride: how.k * leg, pose: run(D, how) };
  for (const [list, pace] of [[ACTIONS, 1], [MORE, tempo]]) for (const [name, frames, dur, make, once, touch] of list) clips[name] = { frames, dur: dur * pace, pose: make(D, Q, dur, frames, once), ...(once && { once: true }), ...(touch && { touch }) };
  return clips;
}

export const PEOPLE = {
  man: { bones: MAN_POSED.bones, build: buildMan, stride: MAN_WALK.stride, clips: clipsOf(MAN_POSED, MAN_WALK, MAN_STAND, 1) },
  woman: { bones: WOMAN_POSED.bones, build: buildWoman, stride: WOMAN_WALK.stride, clips: clipsOf(WOMAN_POSED, WOMAN_WALK, WOMAN_STAND, .94) },
};

/**
 * Clips that say the same thing in another way; every name is there for him and for her. Pick one by chance and not the same one twice running.
 * Loops, except: fidget, startle, bump, hurt, hail, greet, angry, carOnce are once-clips from the standing (carOnce: driving) pose and back; fall holds [once, loop that lies there].
 */
export const VARIANTS = {
  stand: ['stand', 'stand2', 'stand3', 'stand4'], walk: ['walk', 'walkEasy', 'walkBrisk', 'walkHeavy', 'walkProud', 'walkPockets', 'walkLight', 'walkHandsBehind', 'walkStrap', 'walkTired', 'walkStrut', 'walkBop', 'walkArms'], hurry: ['hurryLate', 'jog', 'walkBrisk'], run: ['run', 'run2', 'run3'], panic: ['runPanic', 'run3', 'runLookBack'],
  look: ['look', 'look2', 'look3'], lookUp: ['lookUp', 'window'], talk: ['talkA', 'talkB', 'talkC', 'talkD', 'talkE', 'whisper'], listen: ['listen', 'foldArms', 'stand4', 'nodAlong'], argue: ['argue', 'rage'], wait: ['waitShift', 'waitWatch', 'waitLight', 'waitHands', 'foldArms', 'tapFoot', 'rub', 'stand2', 'stand3'],
  call: ['phoneCall', 'phone'], camera: ['photo', 'selfie', 'film'], dance: ['dance', 'dance2', 'dance3'], cup: ['cupStand', 'cupSip', 'cupWarm', 'cupTalk'], cane: ['caneStand', 'caneRest', 'caneTalk'], sit: ['sit', 'sit2'], cower: ['cower', 'cower2'], drive: ['seatDrive', 'seatDrive2'], carWait: ['seatWait', 'seatPhone', 'seatDrive2'],
  fidget: ['yawn', 'stretch', 'scratch', 'checkBag', 'tieShoe', 'shrug', 'sneeze', 'neckRoll', 'fixHair', 'fixCoat', 'patPockets', 'drink'], greet: ['waveHi', 'shrug', 'waveBig'], hail: ['hail', 'hail2'], startle: ['startle', 'startle2', 'jumpBack'], bump: ['bumpL', 'bumpR'], hurt: ['hurt', 'hurt2', 'hurt3'], angry: ['angryArms', 'handStop'], carOnce: ['seatHonk', 'seatFist', 'seatWave', 'seatPalm', 'seatLeanOut', 'seatLookBack'],
  fall: [['fall', 'dead'], ['fall2', 'dead2'], ['fall3', 'dead3']],
};
// The workshop, for game/escorts.js: same figures and solver, another set of clips.
export { MAN, WOMAN, MAN_POSED, WOMAN_POSED, MAN_WALK, WOMAN_WALK, MAN_STAND, WOMAN_STAND, buildMan, buildWoman, headFor, frontOf, patch, curve, gait, walk, standHips, standUpper, stance, plant, reach, room, part };
export { Pose, touch, fingers, eyes, lids, blinks, takeOut, swell, legSize, onFace, handWay, lineOf, attention };
/** The language most clips are told in, with the places a hand knows, and some clips that can be made again for another way of standing: make(D, Q, seconds, frames, once). */
export const TELL = { told, spell, off, again, wobble, HIP, POCKET, CLASP, BEHIND, FOLD, OPEN, CUPPED, WATCH, makes: { stand2, foldArms, look2, scratch, shrug, handStop } };
