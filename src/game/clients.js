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
// Another way of doing the same thing carries a 2 or 3 behind the name (VARIANTS; an entry of an act lists its own as `alts`).
// Clips that point tell when the arm is out and which one it is: aim = [from, to] in phase, arm = 'l' | 'r'.
// Every finger has two bones (Index, Mid, Ring, Little + 1, 2); the glasses hang on the head and are solved from the hand while it holds them (glassGrips),
// so nothing may turn the head or an arm live while a clip has them off the nose.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, ring, mix, rng } from '../kit.js';
import { buildHand, HAND, features, FACES, faceRows, browLine } from '../anatomy.js';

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
const EYE = [.0315, .1172];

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
    const eye = bell(x - .031, .021) * bell(v - .1185, .014), warm = Math.min(1, bell(x - .044, .017) * bell(v - .085, .015) + .8 * bell(x, .012) * bell(v - .076, .010));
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
  for (const s of [1, -1]) b.at({ sx: s, y: s < 0 ? H.asym || 0 : 0 }, () => { // nobody has two halves that match to the millimetre
    const m = lod ? 6 : 16, eye = Array.from({ length: m }, (_, i) => { const t = i / m * TAU, u = ex + Math.cos(t) * Y.w; return [u, lidY(u, Math.sin(t) >= 0 ? Y.up : -Y.down)]; });
    b.skin = W.brow(s);
    b.paint(tone.brow); patch(b, face, lod ? [H.brow[0], H.brow[2], H.brow[3], H.brow[5], H.brow[7]] : H.brow, { off: H.browT || .0021, th: .008, bevel: lod ? 0 : .0010, flat: true });
    b.skin = W.face;
    if (lod) { b.paint(PAL.ink, { gloss: .32 }); patch(b, face, eye, { off: .004, th: .006, bevel: 0, puff: .0034, flat: true }); }
    else {
      const disc = (r, k, y = 0, x = 0) => Array.from({ length: k }, (_, i) => { const t = (i + .5) / k * TAU, u = ex + x + Math.cos(t) * r; return [u, clamp(ey + y + Math.sin(t) * r, lidY(u, -Y.down) + .0002, lidY(u, Y.up))]; });
      b.paint(mix(PAL.bone, tone.skin, .50), { k: .95 }); patch(b, ball, eye, { off: 0, th: .006, bevel: 0, inner: [.62], flat: true });
      b.skin = W.eyes;
      b.paint(tone.iris, { gloss: .10 }); patch(b, ball, disc(Y.iris, 14, .0008), { off: .0008, th: .0022, bevel: 0, inner: [.6], flat: true, c: [ex, ey + .0004] });
      b.paint(PAL.ink, { gloss: .15 }); patch(b, ball, disc(Y.iris * .48, 10, .0006), { off: .0014, th: .0010, bevel: 0, flat: true, c: [ex, ey + .0004] });
      b.paint(PAL.white, { glow: .25 }); patch(b, ball, disc(.00125, 6, .0026, s * .0020), { off: .0021, th: .0008, bevel: 0, flat: true });
      // The closed lid. It waits inside the brow and only comes down for a blink.
      b.skin = W.lids; b.paint(mix(tone.skin, PAL.umber, .14));
      patch(b, ball, eye.map(([u, v]) => [ex + (u - ex) * 1.05, ey + (v - ey) * 1.12]), { off: .0032, th: .004, bevel: 0, inner: [.6], flat: true, c: [ex, ey] });
      b.paint(PAL.ink).tube(line(ball, 7, [-.95, 1], (u) => lidY(u, -Y.down) - .0002, .0036), taper([.0004, .0008, .0010, .0011, .0011, .0010, .0004].map((r) => r * Y.lash)), 4);
      b.skin = W.face;
      // Upper lashes thicken outward; above them the fold of the lid, drawn finer.
      b.paint(PAL.ink).tube(line(ball, 9, [-1.02, Y.wing], (u) => lidY(u, Y.up) + Math.max(0, (u - ex) / Y.w - 1) * .010, .0010), taper([.0003, .0005, .0007, .0009, .0010, .0011, .0011, .0009, .0003].map((r) => r * Y.lash)), 5);
      b.paint(tone.lid).tube(line(face, 7, [-.82, .98], (u) => lidY(u, Y.up) + .0036, .0006), taper([.0002, .0004, .0006, .0007, .0007, .0005, .0002]), 4);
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
  patch(b, face, bow([[1, .0453], [.55, .0496], [.20, .0523], [0, .0514], [-.20, .0523], [-.55, .0496], [-1, .0453], [-.38, .0452], [0, .0448], [.38, .0452]]), { off: .0008, th: .004, bevel: .0006, inner: [.7, .4], puff: .0010 * F.lip, flat: true, c: [0, .0482] });
  b.skin = W.jaw; b.paint(mix(tone.lip, tone.skin, .16));
  patch(b, face, bow([[.90, .0447], [.52, .0400], [.20, .0375], [-.20, .0375], [-.52, .0400], [-.90, .0447], [-.38, .0444], [0, .0441], [.38, .0444]]), { off: .0009, th: .004, bevel: .0006, inner: [.7, .4], puff: .0015 * F.lip, flat: true, c: [0, .0413] });
  b.skin = W.head;
  b.paint(mix(tone.lip, mix(PAL.oxblood, PAL.ink, .5), .55)).tube(bow([[-1.04, .0450], [-.75, .0450], [-.38, .0448], [0, .0445], [.38, .0448], [.75, .0450], [1.04, .0450]]).map(([u, v]) => { const p = face(u, v); return [p[0], p[1], p[2] + .0010]; }), taper([.0002, .0005, .0008, .0009, .0008, .0005, .0002]), 5);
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
const LEG = [[.955, .060, .066], [.92, .071, .077], [.86, .075, .080], [.70, .069, .075, .002], [.57, .0620, .069, .004], [.52, .0595, .067, .006, 0, 0, .004], [.495, .0585, .066, .006, 0, .002, -.005], [.468, .0578, .065, .003, 0, 0, .005], [.42, .0570, .065, -.003], [.33, .0565, .066, -.009], [.23, .0535, .0635, -.007], [.152, .0530, .066, .002, 0, .004], [.128, .0525, .065, .002, 0, -.004], [.100, .0525, .066, .004, .06, .006], [.062, .0555, .076, .009, .20], [.060, .0520, .072, .009, .20], [.085, .044, .060, .004], [.088, .030, .042]];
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
// Knuckle and middle joint of every finger, on the shared hand. The thumb turns at its root.
const PIP = .475, joints = (long = 1) => { const o = { Thumb: HAND.joints.Thumb }; for (const [k, n] of FINGERS) { o[k + 1] = HAND.point(n, .02, long).slice(); o[k + 2] = HAND.point(n, PIP, long).slice(); } return o; };
const FINGERS = [['Index', 'Index'], ['Mid', 'Middle'], ['Ring', 'Ring'], ['Little', 'Little']], RIGNAME = { Index: 'Index', Middle: 'Mid', Ring: 'Ring', Little: 'Little' }; // [bones, anatomy]
const JOINT = joints();
const handFrame = (D) => new THREE.Matrix4().compose(new THREE.Vector3(...D.wrist), euler(HAND_TILT[0], 0, HAND_TILT[1]), new THREE.Vector3(D.handScale, D.handScale, D.handScale));
function euler(x, y, z) { return new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')); }

/** One of the shared hands on this skeleton. s: 1 left, -1 right (called inside a mirrored frame). o: see buildHand. */
function hand(b, D, s, lod, col, { gloss = 0, fat = 1, bone = 0, width = 1, nails = null, glove = null } = {}) {
  const W = D.W;
  b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], rx: HAND_TILT[0], rz: HAND_TILT[1], s: D.handScale }, () => {
    b.skin = W.arm(s, true);
    buildHand(b, { skin: col, pose: 'straight', detail: lod ? 0 : 2, gloss, fat, bone, width, long: D.long || 1, nails, glove, bind: { palm: W.arm(s, true), finger: (n) => W.finger(s, n), thumb: W.thumb(s) } });
  });
}

// ───────────────────────── skeleton and skinning ─────────────────────────
// Six skirt bones hinge on the cloth at hip height, sixty degrees apart; the coat is blended between neighbours.
const SKIRT = [['coatL', 0], ['coatFL', 1], ['coatFR', 2], ['coatR', 3], ['coatBR', 4], ['coatBL', 5]];
const GLASSES = [0, .113, .098]; // on the head, in head units
function skeleton(D) {
  const S = D.headS, Hy = (v) => D.headY + v * S * D.faceY, Hz = (z) => D.headZ + z * S, F = handFrame(D), J = joints(D.long);
  const B = [
    { name: 'root', parent: null, pos: [0, D.rootY, 0] }, { name: 'spine', parent: 'root', pos: [0, D.spineY, -.012] }, { name: 'chest', parent: 'spine', pos: [0, D.chestY, -.016] },
    { name: 'neck', parent: 'chest', pos: [0, D.neckY, -.018] }, { name: 'head', parent: 'neck', pos: [0, D.headY + .030, -.006] },
    { name: 'jaw', parent: 'head', pos: [0, Hy(.086), Hz(-.006)] }, { name: 'eyes', parent: 'head', pos: [0, Hy(.117), Hz(.07)] }, { name: 'lids', parent: 'head', pos: [0, Hy(.117), Hz(.07)] },
    { name: 'lBrow', parent: 'head', pos: [.032 * S, Hy(.138), Hz(.085)] }, { name: 'rBrow', parent: 'head', pos: [-.032 * S, Hy(.138), Hz(.085)] },
  ];
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    const m = (v) => [v[0] * s, v[1], v[2]], h = (n) => m(new THREE.Vector3(...J[n]).applyMatrix4(F).toArray());
    B.push({ name: p + 'Clav', parent: 'chest', pos: m([.030, D.shoulder[1] + .012, -.006]) });
    B.push({ name: p + 'UpperArm', parent: p + 'Clav', pos: m(D.shoulder) }, { name: p + 'ForeArm', parent: p + 'UpperArm', pos: m(D.elbow) }, { name: p + 'Hand', parent: p + 'ForeArm', pos: m(D.wrist) });
    for (const [n] of FINGERS) B.push({ name: p + n + 1, parent: p + 'Hand', pos: h(n + 1) }, { name: p + n + 2, parent: p + n + 1, pos: h(n + 2) });
    B.push({ name: p + 'Thumb', parent: p + 'Hand', pos: h('Thumb') });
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
    finger: (s, n) => { // each finger bends at its own two joints
      const k = side(s) + RIGNAME[n], y1 = HAND.point(n, .02, D.long || 1)[1], y2 = HAND.point(n, PIP, D.long || 1)[1], mid = (y1 + y2) / 2;
      return (x, y, z) => { const h = handY(x, y, z, s); return h > mid ? pair(side(s) + 'Hand', k + 1, ss(y1 + .010, y1 - .011, h)) : pair(k + 1, k + 2, ss(y2 + .009, y2 - .010, h)); };
    },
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
    coat: (a, y) => { const p = D.coat(a, down(y)); return [p[0] * k, up(p[1]), p[2] * k]; }, handLen: HAND.length * D.handScale * k, cane: (D.cane || 0) * k,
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
/** One of the shared faces, pushed toward one particular person. F, w, eye and brow only name what differs; fine = f(height) => [width factor, front shift, back shift]. */
function headOf(rows, base, { female = false, F = {}, w = null, long = null, eye = {}, brow = {}, fine = null, ...rest }) {
  const A = FACES[base], f = { F: { lipW: .0240, noseW: 1, nose: 1, lip: 1, ...A.F, ...F }, w: w || A.w, long: long ?? A.long, brow: { ...A.brow, ...brow } }, K = faceRows(rows, f);
  return { ears: true, ...rest, F: f.F, eye: { ...A.eye, ...eye }, brow: browLine(f, female), form: headForm(fine ? reshape(K, fine) : K, f.F) };
}

// legK, headS and size together: seven to seven and a half heads tall, the hip joint a little above the middle.
const MAN = { rootY: .95, spineY: 1.06, chestY: 1.24, neckY: 1.495, headY: 1.550, headZ: .010, headS: 1.07, faceY: 1, faceX: 1, legK: .975, size: 1, hipX: .088, hipY: .93, kneeY: .50, ankleY: .085, heel: -.068, ball: .105, handScale: 1.0, legR: .088, calfR: .082 };
const WOMAN = { rootY: .905, spineY: 1.00, chestY: 1.165, neckY: 1.415, headY: 1.484, headZ: .010, headS: 1.0, faceY: 1, faceX: 1, legK: .98, size: 1, hipX: .078, hipY: .885, kneeY: .475, ankleY: .090, heel: -.056, ball: .085, handScale: .90, legR: .076, calfR: .076 };

/** Opening of a head: everything inside is in head units. */
const onHead = (b, D, fn) => b.at({ y: D.headY, z: D.headZ, sx: D.headS * D.faceX, sy: D.headS * D.faceY, sz: D.headS }, fn);
/** Shirt, collar and tie seen in the opening of a coat that closes at y0. */
function shirtFront(b, D, front, lod, y0, shirt, tie, knot = 1, nk = 1) {
  const o = lod ? 1.6 : 1, step = lod ? 9 : .038, hi = !lod;
  b.paint(shirt);
  patch(b, front, densify([[0, y0 + .006], [.026, lerp(y0, 1.40, .42)], [.055, 1.40], [.060, 1.490], [.030, 1.512], [-.030, 1.512], [-.060, 1.490], [-.055, 1.40], [-.026, lerp(y0, 1.40, .42)]], step * 1.4), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.38] });
  neckRings(b, (lod ? [[1.50, .059], [1.541, .0605], [1.497, .070]] : [[1.485, .0590], [1.534, .0580], [1.5415, .0602], [1.538, .0635], [1.500, .0700], [1.496, .0660]]).map(([y, q]) => [y, q * nk]), -.018, .25, lod ? 8 : 18, { capStart: false, capEnd: false });
  if (tie != null) {
    b.paint(tie, { k: 1.1, gloss: .05 });
    patch(b, front, densify([[-.0115, 1.476], [.0115, 1.476], [.021, 1.36], [.023, y0 + .02], [-.023, y0 + .02], [-.021, 1.36]], step), { off: .0065 * o, th: .008, inner: hi ? [.5] : [], puff: .0025 });
    patch(b, front, [[-.0175 * knot, 1.510], [.0175 * knot, 1.510], [.0115, 1.471], [-.0115, 1.471]], { off: .0145 * o, th: .016, bevel: .003, puff: .004 });
  }
  if (hi) for (const s of [1, -1]) b.at({ sx: s }, () => { b.paint(shirt); patch(b, front, [[.006, 1.516], [.030, 1.510], [.046, 1.494], [.041, 1.452], [.013, 1.487]], { off: .0105, th: .010, bevel: .0015 }); });
}
/** Notched lapels with the fold line rolling down to y0, and the collar behind the neck. w widens them. */
function lapels(b, D, front, lod, y0, col, w = 1, gloss = 0, nk = 1) {
  const o = lod ? 1.6 : 1, step = lod ? 9 : .038, hi = !lod, Y = (y) => lerp(y0, 1.399, (y - 1.198) / .201);
  b.paint(col, { gloss });
  for (const s of [1, -1]) b.at({ sx: s }, () => {
    const lift = (s > 0 ? .0125 : .0105) * o; // the left lapel lies over the right where they cross
    patch(b, front, densify([[-.006, y0], [.036, Y(1.250)], [.075 * w, Y(1.320)], [.110 * w, 1.399], [.066, 1.412], [.052, 1.470], [.036, 1.400], [.014, Y(1.300)]], step), { off: lift, th: .012, bevel: .003, inner: hi ? [.55] : [], c: [.048, Y(1.360)], puff: .002, roll: (u, v) => .0065 * ss(.045, .105, u) * ss(Y(1.235), Y(1.320), v) });
    patch(b, front, densify([[.050, 1.418], [.066, 1.414], [.094 * lerp(1, w, .5), 1.438], [.099 * lerp(1, w, .5), 1.468], [.087, 1.499], [.066, 1.512], [.052, 1.474]], step), { off: .0170 * o, th: .017, bevel: .003, inner: hi ? [.5] : [] });
  });
  collarWrap(b, { a0: .88, rx: .0745 * nk, rz: .0705 * nk, cz: -.018, y: 1.515, rise: .012, sec: [[-.002, -.024], [0, .021], [.006, .027], [.013, .020], [.029, -.030], [.023, -.034]] }, lod ? 6 : 14);
}
const manNeck = (b, D, lod, tone, w = 1, cord = .0032) => { b.skin = D.W.neck; b.paint(mix(tone, PAL.umber, .10)); neck(b, (lod ? [[1.45, .060, -.018], [1.55, .0530, -.013], [1.615, .0505, -.007]] : [[1.45, .060, -.018], [1.50, .0550, -.018], [1.535, .0530, -.015], [1.57, .0515, -.011], [1.615, .0505, -.007]]).map(([y, r, z]) => [y, r * w, z]), lod ? 8 : 20, cord); };
const womanNeck = (b, D, lod, tone, w = 1, cord = .0026) => { b.skin = D.W.neck; b.paint(mix(tone, PAL.umber, .10)); neck(b, (lod ? [[1.37, .048, -.012], [1.47, .0415, -.008], [1.540, .0405, -.002]] : [[1.37, .048, -.012], [1.42, .0440, -.011], [1.46, .0415, -.009], [1.50, .0405, -.005], [1.540, .0405, -.002]]).map(([y, r, z]) => [y, r * w, z]), lod ? 8 : 20, cord); };

// ───────────────────────── 1. the executive ─────────────────────────
// Broad, upright, well fed and well tailored. Grey at the temples, hair brushed straight back.
const SKIN_1 = mix(PAL.skinA, PAL.umber, .38);
const EXEC = finish({
  ...MAN, legK: .980, size: 1.020, hem: .795, hinge: .93, fold: .0035, lean: 1.4, swing: .006, shoulder: [.196, 1.440, -.008], elbow: [.260, 1.147, -.012], wrist: [.288, .885, .023], handScale: 1.02,
  shape: [[.795, .197, .152, -.160, 2.5], [.86, .193, .152, -.157, 2.5], [.93, .186, .150, -.152, 2.4], [1.02, .178, .150, -.140, 2.4], [1.10, .176, .148, -.134, 2.5], [1.20, .186, .146, -.140, 2.5], [1.30, .200, .147, -.146, 2.6], [1.37, .208, .138, -.148, 2.6], [1.42, .208, .122, -.142, 2.4], [1.452, .194, .101, -.128, 2.3], [1.480, .160, .077, -.107, 2.2], [1.503, .118, .061, -.090, 2.1], [1.52, .082, .054, -.082, 2]],
});
EXEC.head = headOf(MALE_HEAD, 'square', {
  F: { socket: .95, brow: 1.10, cheek: .85, hollow: .25, full: .35, lip: 1.10, lipW: .0252, chin: 1.30, nose: 1.0, noseW: 1.16, fold: .45, furrow: .30, bag: .40 }, w: [1.11, 1.02, 1.0], long: -.005, asym: .0004, eye: { w: .0154, up: .0055, down: .0042, tilt: .0002, iris: .0067, lash: .9, wing: 1.02 },
  brow: { thick: 1.15, lift: 0, tilt: -.04, gap: -.0006 }, tone: { skin: SKIN_1, lip: mix(SKIN_1, PAL.oxblood, .24), lid: mix(SKIN_1, PAL.ink, .30), brow: mix(PAL.hairA, PAL.granite, .35), beard: .05, socket: .18, flush: .16, smile: .0002, iris: mix(PAL.umber, PAL.ink, .30) },
});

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
  manNeck(b, D, lod, SKIN_1, 1.12, .0018);
  seatOf(b, D, cloth, lod, 1.05);
  b.skin = W.coat; coatBody(b, D, lod, cloth, lining);
  shirtFront(b, D, front, lod, 1.105, PAL.white, PAL.oxblood, 1.12, 1.07);
  lapels(b, D, front, lod, 1.098, light, 1.12, 0, 1.06);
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
    hand(b, D, s, lod, SKIN_1, { fat: 1.06, width: 1.04, bone: .15 });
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
  ...WOMAN, legK: .990, size: 1.022, headY: 1.496, faceY: 1.035, faceX: .97, headS: .985, long: 1.05, hem: .330, hinge: .885, fold: .0075, lean: 1.1, swing: .012, shoulder: [.170, 1.354, -.008], elbow: [.228, 1.081, -.012], wrist: [.250, .838, .020], handScale: .90,
  shape: [[.330, .198, .162, -.180, 2.2], [.50, .184, .152, -.168, 2.2], [.70, .168, .140, -.153, 2.2], [.84, .157, .128, -.141, 2.2], [.92, .149, .120, -.130, 2.2], [1.00, .134, .107, -.112, 2.2], [1.05, .127, .101, -.104, 2.2], [1.10, .133, .108, -.107, 2.2], [1.16, .147, .122, -.114, 2.3], [1.22, .158, .122, -.118, 2.5], [1.28, .172, .111, -.121, 2.5], [1.335, .180, .094, -.114, 2.5], [1.366, .166, .078, -.103, 2.4], [1.388, .132, .062, -.090, 2.2], [1.406, .092, .052, -.076, 2.1], [1.422, .064, .046, -.067, 2]],
});
COLD.head = headOf(FEMALE_HEAD, 'lean', {
  female: true, F: { socket: 1.0, brow: .55, cheek: 1.35, hollow: .95, lip: 1.10, lipW: .0222, chin: 1.0, nose: .94, noseW: .82, hump: .0008, fold: .10 }, w: [.96, 1.02, .99], long: .020, asym: -.0003, earX: .0675, earS: .92, eye: { w: .0166, up: .0060, down: .0042, tilt: .0016, iris: .0068, lash: 1.35, wing: 1.16 },
  brow: { thick: .95, lift: .0014, tilt: -.10, gap: .0004 }, tone: { skin: SKIN_2, lip: mix(SKIN_2, PAL.oxblood, .58), lid: mix(SKIN_2, PAL.umber, .42), brow: mix(PAL.hairA, PAL.umber, .20), beard: 0, socket: .20, gaunt: .10, flush: .14, smile: .0001, iris: mix(PAL.slate, PAL.steel, .50) },
});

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
  womanNeck(b, D, lod, SKIN_2, 1.06, .0022);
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
    hand(b, D, s, lod, SKIN_2, { gloss: .16, fat: .90, width: .95, glove: black });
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
  ...MAN, legK: .970, size: 1.035, headY: 1.546, headZ: .022, headS: 1.085, hipX: .104, hem: .815, hinge: .90, legR: .105, calfR: .095, shoulder: [.232, 1.430, -.008], elbow: [.318, 1.142, -.012], wrist: [.348, .888, .030], handScale: 1.10, long: .95, quilt: .0865, puff: .017,
  shape: [[.815, .222, .200, -.172, 2.2], [.87, .234, .218, -.178, 2.2], [.95, .240, .232, -.176, 2.2], [1.04, .240, .234, -.168, 2.2], [1.12, .238, .222, -.164, 2.3], [1.22, .238, .200, -.168, 2.4], [1.31, .243, .180, -.174, 2.5], [1.38, .243, .160, -.170, 2.5], [1.43, .234, .134, -.157, 2.4], [1.465, .212, .108, -.138, 2.3], [1.492, .168, .084, -.114, 2.2], [1.510, .124, .072, -.098, 2.1], [1.528, .094, .064, -.088, 2]],
}, [.818, ...Array.from({ length: 27 }, (_, i) => .815 + .0216 * (i + 1)), 1.425, 1.447, 1.465, 1.480, 1.492, 1.502, 1.512, 1.528]);
HEAVY.head = headOf(MALE_HEAD, 'heavy', {
  F: { socket: .85, brow: 1.25, cheek: 1.0, hollow: 0, full: .85, jowl: .5, lip: .9, lipW: .0248, chin: .9, nose: 1.02, noseW: 1.26, fold: .30, furrow: .40, bag: .45, crook: .0026 }, w: [1.17, 1.06, 1.02], long: -.005, asym: -.0006, neckR: 1.45, earX: .0725, earS: .95, earOut: .12, eye: { w: .0148, up: .0052, down: .0040, tilt: -.0004, iris: .0064, lash: .85, wing: 1.02 },
  brow: { thick: 1.30, lift: -.0010, tilt: .02, gap: -.0004 }, tone: { skin: SKIN_3, lip: mix(SKIN_3, PAL.oxblood, .24), lid: mix(SKIN_3, PAL.umber, .40), brow: mix(PAL.hairB, PAL.umber, .45), beard: 0, socket: .20, flush: .36, smile: -.0004, iris: mix(PAL.slate, PAL.copper, .4) },
  fine: (v) => [1 + .03 * ss(.10, .03, v), .001 * ss(.04, 0, v), -.004 * bell(v - .07, .04)],
});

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
    hand(b, D, s, lod, SKIN_3, { fat: 1.22, width: 1.10, bone: .1 });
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
  ...WOMAN, legK: .980, size: 1.018, headS: 1.015, hipX: .084, hem: .905, hinge: .99, fold: .0030, lean: 2, swing: .006, legR: .084, calfR: .086, shoulder: [.170, 1.352, -.008], elbow: [.232, 1.083, -.012], wrist: [.258, .845, .022], handScale: .93,
  shape: [[.905, .151, .120, -.130, 2.3], [.935, .155, .122, -.132, 2.3], [.98, .146, .116, -.122, 2.3], [1.04, .140, .111, -.115, 2.3], [1.10, .147, .117, -.119, 2.3], [1.17, .160, .130, -.126, 2.4], [1.23, .169, .129, -.130, 2.5], [1.29, .178, .115, -.130, 2.5], [1.338, .177, .095, -.121, 2.4], [1.370, .157, .077, -.106, 2.3], [1.394, .122, .062, -.091, 2.2], [1.410, .089, .053, -.077, 2.1], [1.424, .066, .047, -.069, 2]],
});
TOUGH.head = headOf(FEMALE_HEAD, 'snub', {
  female: true, F: { socket: .95, brow: .80, cheek: 1.25, hollow: .65, full: .05, lip: .98, lipW: .0236, chin: 1.12, nose: .92, noseW: 1.0, tip: .3, hump: .0010, fold: .12, bag: .15 }, w: [1.065, 1.03, 1.0], long: -.005, asym: .0007, earX: .0685, earS: .90, eye: { w: .0160, up: .0059, down: .0043, tilt: .0008, iris: .0067, lash: 1.05, wing: 1.08 },
  brow: { thick: 1.40, lift: -.0014, tilt: -.06, gap: .0002 }, tone: { skin: SKIN_4, lip: mix(SKIN_4, PAL.oxblood, .28), lid: mix(SKIN_4, PAL.umber, .42), brow: mix(PAL.hairB, PAL.umber, .55), beard: 0, socket: .20, gaunt: .07, flush: .32, smile: 0, iris: mix(PAL.copper, PAL.slate, .35) },
});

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
  womanNeck(b, D, lod, SKIN_4, 1.20, .0026);
  seatOf(b, D, cargo, lod, 1.02);
  // Waist of the trousers and belt show under the short jacket.
  b.skin = W.pelvis; const waist = (y, q) => ring({ y, z: -.004, rx: .143 + q, rz: 1, front: .101 + q, back: .113 + q, n: lod ? 10 : 24, pow: 2.3 });
  b.paint(PAL.ink, { gloss: .12 }).loft([waist(.905, -.004), waist(.906, .004), waist(.940, .004), waist(.941, -.004)], { capStart: false, capEnd: false });
  b.skin = W.coat; coatBody(b, D, lod, hide, PAL.soot, .16);
  b.paint(knit);
  patch(b, front, densify([[-.020, .925], [.020, .925], [.046, 1.05], [.062, 1.20], [.060, 1.33], [.056, 1.388], [.030, 1.410], [-.030, 1.410], [-.056, 1.388], [-.060, 1.33], [-.062, 1.20], [-.046, 1.05]], step * 1.5), { off: .003 * o, th: .006, bevel: 0, inner: hi ? [.6, .25] : [], c: [0, 1.20] });
  neckRings(b, lod ? [[1.388, .054], [1.408, .056], [1.396, .047]] : [[1.380, .0575], [1.396, .0585], [1.4060, .0580], [1.4080, .0550], [1.3980, .0510]], -.011, .34, lod ? 8 : 18, { capStart: false, capEnd: false });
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
    hand(b, D, s, lod, SKIN_4, { bone: .7, fat: .98, width: 1.02 });
    if (hi && s < 0) b.at({ x: D.wrist[0], y: D.wrist[1], z: D.wrist[2], rx: HAND_TILT[0], rz: HAND_TILT[1], s: D.handScale }, () => { // her right hand is taped across the knuckles
      b.skin = W.arm(s, true); b.paint(wrap); b.loft([[-.050, .0205, .0418, .003], [-.052, .0222, .0432, .003], [-.063, .0212, .0442, .002], [-.0645, .0198, .0434, .002], [-.0660, .0208, .0440, .002], [-.078, .0192, .0434, .001], [-.080, .0172, .0420, .001]].map(([y, rx, rz, z]) => ring({ y, z, rx, rz, n: 14, pow: 2.5 })), { capStart: false, capEnd: false });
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
  ...MAN, legK: .975, size: .972, headY: 1.546, headS: 1.075, headZ: .014, faceX: .97, faceY: 1.01, long: 1.06, handFat: .86, hipX: .080, hem: .835, hinge: .92, fold: .0040, lean: 1.5, swing: .004, legR: .076, calfR: .074, shoulder: [.162, 1.430, -.008], elbow: [.214, 1.142, -.012], wrist: [.238, .880, .022], handScale: 1.0, glasses: true,
  shape: [[.835, .158, .124, -.130, 2.3], [.88, .167, .134, -.136, 2.3], [.95, .163, .136, -.130, 2.3], [1.04, .157, .133, -.123, 2.3], [1.12, .156, .127, -.123, 2.3], [1.20, .161, .125, -.129, 2.4], [1.30, .169, .122, -.135, 2.4], [1.37, .173, .111, -.135, 2.4], [1.42, .171, .097, -.128, 2.4], [1.455, .160, .081, -.114, 2.3], [1.483, .134, .065, -.098, 2.2], [1.503, .099, .055, -.084, 2.1], [1.52, .070, .049, -.076, 2]],
});
NERD.head = headOf(MALE_HEAD, 'narrow', {
  F: { socket: .75, brow: .55, cheek: .85, hollow: .40, full: .15, lip: 1.0, lipW: .0222, chin: .80, nose: 1.08, noseW: .92, hump: .0016, bag: .15 }, w: [.93, .97, 1.01], long: .010, asym: .0009, neckR: .95, earX: .0700, earS: 1.04, earOut: .24, eye: { w: .0162, up: .0066, down: .0046, tilt: -.0004, iris: .0070, lash: .8, wing: 1.02 },
  brow: { thick: 1.05, lift: .0018, tilt: .16, gap: .0010 }, tone: { skin: PAL.skinA, lip: mix(PAL.skinA, PAL.oxblood, .25), lid: mix(PAL.skinA, PAL.umber, .36), brow: mix(PAL.hairA, PAL.hairB, .3), beard: .05, socket: .18, flush: .34, smile: .0006, iris: mix(PAL.umber, PAL.rust, .45) },
});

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
  manNeck(b, D, lod, PAL.skinA, .99, .0030);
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
    hand(b, D, s, lod, PAL.skinA, { fat: D.handFat, bone: .5, width: .95 });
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
  ...MAN, legK: .970, size: .985, headS: 1.045, headZ: .018, faceY: 1.02, faceX: .98, hem: .455, hinge: .93, fold: .0125, lean: 1.8, swing: .014, legR: .078, calfR: .074, shoulder: [.176, 1.432, -.008], elbow: [.236, 1.142, -.012], wrist: [.264, .880, .023], handScale: 1.02, cane: .885,
  shape: [[.455, .222, .176, -.192, 2.2], [.60, .209, .167, -.181, 2.2], [.80, .195, .156, -.168, 2.2], [.93, .184, .147, -.158, 2.3], [1.05, .175, .138, -.147, 2.3], [1.16, .174, .133, -.147, 2.4], [1.27, .180, .130, -.151, 2.5], [1.36, .186, .120, -.151, 2.5], [1.42, .184, .105, -.143, 2.4], [1.455, .173, .088, -.128, 2.3], [1.483, .143, .070, -.107, 2.2], [1.503, .107, .057, -.090, 2.1], [1.52, .074, .050, -.079, 2]],
});
ELDER.head = headOf(MALE_HEAD, 'hawk', {
  F: { socket: 1.30, brow: 1.25, cheek: 1.20, hollow: 1.55, jowl: .35, lip: .60, lipW: .0240, chin: 1.25, nose: 1.14, noseW: 1.02, hump: .0020, tip: -.4, fold: 1.05, furrow: .90, bag: .95 }, w: [.96, .98, .97], long: .020, asym: -.0008, neckR: .90, earX: .0690, earS: 1.16, earOut: .12, eye: { w: .0150, up: .0053, down: .0045, tilt: -.0010, iris: .0064, lash: .6, wing: 1.0 },
  browT: .0036, brow: { thick: 1.45, lift: -.0004, tilt: .10, gap: 0 }, tone: { skin: SKIN_6, lip: mix(SKIN_6, PAL.umber, .22), lid: mix(SKIN_6, PAL.umber, .42), brow: mix(PAL.bone, PAL.concrete, .40), beard: .03, socket: .32, gaunt: .20, flush: .18, smile: -.0003, iris: mix(PAL.steel, PAL.slate, .30) },
});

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
  manNeck(b, D, lod, SKIN_6, .90, .0048);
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
    hand(b, D, s, lod, mix(SKIN_6, PAL.umber, .06), { fat: .84, bone: 1, width: .98 });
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

// ───────────────────────── glasses in a hand ─────────────────────────
// One rule keeps metal and fingers together. A grip is a constant matrix: hand seen from the glasses. While the face carries the glasses, the hand is put where the grip says (glasses × grip).
// While the hand carries them, the glasses are put where the same grip says (hand × grip⁻¹, see carriedBy). Both ends meet on the same matrix, so nothing slips and nothing jumps.
const TILT = euler(HAND_TILT[0], 0, HAND_TILT[1]);
/** Index finger and thumb of a left hand by forward kinematics, in the finished size, counted from the wrist. index(c), thumb(c, opp) => { pad: middle of the last joint, end: the very tip, face: where the pad looks }. */
function digits(D, fat = 1) {
  const z = D.fit.k * D.handScale, J = joints(D.long), L = D.long || 1, at = (p) => vec(p).applyQuaternion(TILT).multiplyScalar(z), dir = (d) => vec(unit(d)).applyQuaternion(TILT);
  const I1 = at(J.Index1), I2 = at(J.Index2), T0 = at(J.Thumb), on = (t) => { const p = HAND.point('Index', t, L).slice(); p[0] -= .0044 * t * t; return at(p); }, iPad = on(.87), iEnd = on(1), iFace = dir([-1, -.08, 0]);
  const M = HAND.thumb, l = M.L * lerp(1, L, .7), way = (a) => add([M.d[0] * Math.cos(a), M.d[1] * Math.cos(a), M.d[2] * Math.cos(a)], M.n, -Math.sin(a)), tPad = at(add(add(add(M.at, way(0), .40 * l), way(.26), .28 * l), way(.46), .19 * l)), tFace = dir(add([-M.n[0] * Math.cos(.46), -M.n[1] * Math.cos(.46), -M.n[2] * Math.cos(.46)], M.d, -Math.sin(.46)));
  return {
    ri: HAND.digit.Index.r * .92 * lerp(1, fat, .9) * z, rt: M.r * .84 * lerp(1, fat, .85) * z,
    index(c) { const a = euler(0, 0, -c), q = a.clone().multiply(euler(0, 0, -Math.max(-.05, c) * 1.15)), go = (p) => p.clone().sub(I2).applyQuaternion(q).add(I2.clone().sub(I1).applyQuaternion(a)).add(I1); return { pad: go(iPad), end: go(iEnd), face: iFace.clone().applyQuaternion(q) }; },
    thumb(c, opp) { const q = euler(c * .35, -opp, -c * .8); return { pad: tPad.clone().sub(T0).applyQuaternion(q).add(T0), face: tFace.clone().applyQuaternion(q) }; },
  };
}
/** Bends index and thumb until their pads face each other with `thick` between them. Returns the curls, the middle of the pinch, the direction thumb -> index and the direction a rod lies in it. */
function pinch(D, fat, thick) {
  const H = digits(D, fat), gap = H.ri + H.rt + thick; let best = null, cost = 1e9;
  const tryOut = (c, t, o) => { const i = H.index(c), h = H.thumb(t, o), u = i.pad.clone().sub(h.pad), l = u.length(); u.multiplyScalar(1 / l); const e = ((l - gap) / .0025) ** 2 + 5 * (1 - u.dot(h.face)) + 5 * (1 + u.dot(i.face)) + .3 * (c - .75) ** 2 + .3 * (t - .3) ** 2 + .2 * (o - .5) ** 2; if (e < cost) { cost = e; best = { c, t, o, u, mid: h.pad.clone().addScaledVector(u, H.rt + thick / 2) }; } };
  for (let c = .35; c < 1.3; c += .09) for (let t = -.3; t < 1; t += .11) for (let o = -.1; o < 1.15; o += .12) tryOut(c, t, o);
  for (const s of [.045, .02, .009, .004]) for (let n = 0; n < 4; n++) { const { c, t, o } = best; for (const a of [-s, 0, s]) for (const b of [-s, 0, s]) for (const d of [-s, 0, s]) tryOut(c + a, t + b, o + d); }
  const rod = new V3(0, 0, 1).applyQuaternion(TILT); rod.addScaledVector(best.u, -rod.dot(best.u)).normalize(); return { ...best, rod, H };
}
/** The three ways this person touches the glasses, for the hand that leads, and the way the other hand rubs a lens. m = { q, p }: hand (turn from the bind pose, wrist) in the frame of the glasses. */
function glassGrips(C) {
  const { D, S } = C, k = D.fit.k, sx = D.headS * D.faceX * k, sy = D.headS * D.faceY * k, sz = D.headS * k, G = (x, y, z) => new V3(x * sx, (y - GLASSES[1]) * sy, (z - GLASSES[2]) * sz), fat = D.handFat || 1, lead = S.lead, other = 1 - lead;
  const out = (v, s) => { const w = v.clone(); w.x *= s; return w; }, near = (i, f, n) => { const s = C.rest[i].s; return basis(new V3(n[0] * s, n[1], n[2]), new V3(f[0] * s, f[1], f[2])).multiply(C.rest[i].h); };
  const turnTo = (q, a, b) => Qi().setFromUnitVectors(a.clone().applyQuaternion(q).normalize(), b.clone().normalize()).multiply(q), place = (q, point, at) => ({ q, p: at.clone().sub(point.clone().applyQuaternion(q)) });
  const s = C.rest[lead].s, o = C.rest[other].s;
  // The arm of the frame, a thumb's breadth behind the hinge: index and thumb on both sides of the metal, the metal lying across both pads.
  const rod = pinch(D, fat, .0056 * sz), a = G(s * .0695, .1220, .0800), b = G(s * .0765, .1190, .0400), metal = b.clone().sub(a).normalize(), q0 = near(lead, [-.25, .92, -.25], [-.92, -.25, -.10]), ax = out(rod.rod, s); if (ax.clone().applyQuaternion(q0).dot(metal) < 0) metal.negate();
  const arm = place(turnTo(q0, ax, metal), out(rod.mid, s), a.clone().lerp(b, .38));
  // One straight finger under the bridge.
  const f = rod.H.index(.10), push = place(near(lead, [-.30, .62, -.72], [-.18, -.76, -.62]), out(f.end, s), G(0, .1212, .1028));
  // The other hand: thumb behind the glass, index in front of it.
  const film = pinch(D, fat, .0024), lens = place(turnTo(near(other, [-.55, .05, .83], [-.83, 0, -.55]), out(film.u, o), new V3(0, 0, 1)), out(film.mid, o), G(o * .0345, .1135, .0963));
  const free = [.34, .16, .10]; // the three fingers that have nothing to do stay open, clear of the hair
  return { arm: { m: arm, c: [rod.c, free[0], rod.t, free[1] + .06, free[2]], opp: rod.o }, push: { m: push, c: [.10, 1.30, .55, 1.38, 1.42], opp: .55 }, lens: { m: lens, c: [film.c, film.c * .92, film.t, film.c * .86, film.c * .78], opp: film.o } };
}
/** Where the glasses are when that hand has them: the only place in the code that says so. */
const carriedBy = (hand, m) => { const q = hand.q.clone().multiply(m.q.clone().invert()); return { q, o: hand.T.clone().sub(m.p.clone().applyQuaternion(q)) }; };

const five = ({ c }) => [c[0], c[1], c[2], c[3] ?? c[1] * 1.05 + .02, c[4] ?? c[1] * 1.10 + .04]; // ring and little finger close a little more than the middle one unless told otherwise
const exact = (o) => (o.sp === 'glass' || o.sp === 'lens' ? 1 : 0);

/**
 * One frame. X = { R pelvis, feet, sp and ch (bend of spine and chest), gaze and eye [yaw, pitch, roll] seen from the actor, crane (neck pushed forward),
 * arms: two mixes of poses, face [brow raise, brow tilt, jaw], blink, breath, tip (foot of the cane), frame, photo, sway,
 * glasses: { held: hand that carries them or null, slip 0..1 down the nose, nudge [x, y, z, rx, ry, rz], rub [x, y] of the wiping hand on the lens } }.
 */
function solve(C, P, X) {
  const D = C.D.fit, A = D.at, k = D.k, R = X.R, W = {}, arm = C.rest, spec = C.D.glasses ? X.glasses || {} : null, holder = spec && spec.held != null ? spec.held : -1;
  const chain = (more) => {
    const qr = euler(R.rx + more * .25, R.ry, R.rz), o = new V3(R.x, D.rootY + R.y - D.hipY, R.z);
    W.root = { q: qr, o }; W.hip = new V3(0, D.hipY - D.rootY, 0).applyQuaternion(qr).add(o);
    W.spL = euler(X.sp[0] + more * .35, X.sp[1], X.sp[2]); W.spine = { q: qr.clone().multiply(W.spL), o: A.spine.clone().sub(A.root).applyQuaternion(qr).add(o) };
    W.chL = euler(X.ch[0] + more * .40, X.ch[1], X.ch[2]); W.chest = { q: W.spine.q.clone().multiply(W.chL), o: A.chest.clone().sub(A.spine).add(new V3(0, .0030 * X.breath, .0016 * X.breath)).applyQuaternion(W.spine.q).add(W.spine.o) };
    const e = new V3(0, 0, 1).applyQuaternion(W.chest.q); W.face = yawQ(Math.atan2(e.x, e.z));
    // The head keeps its own bearing in the room, whatever the body does under it.
    const want = W.chest.q.clone().invert().multiply(euler(X.gaze[1], X.gaze[0], X.gaze[2])); if (want.w < 0) want.set(-want.x, -want.y, -want.z, -want.w);
    const ang = 2 * Math.acos(clamp(want.w, -1, 1)); if (ang > 1.20) want.copy(Qi().slerp(want, (1.20 + .12 * Math.tanh((ang - 1.20) * 2)) / ang));
    const nk = Qi().slerp(want, .42).multiply(euler(X.crane, 0, 0)), neckO = A.neck.clone().sub(A.chest).applyQuaternion(W.chest.q).add(W.chest.o);
    W.head = { nk, hd: nk.clone().invert().multiply(want), q: W.chest.q.clone().multiply(want), o: A.head.clone().sub(A.neck).applyQuaternion(W.chest.q.clone().multiply(nk)).add(neckO) };
    W.sh = arm.map(({ s, p }, i) => {
      const m = X.arms[i], lift = lerp(m.a.lift || 0, m.b.lift || 0, m.e) + (X.shrug || 0) + .010 * X.breath, fwd = lerp(m.a.fwd || 0, m.b.fwd || 0, m.e), q = euler(0, -s * fwd, s * lift), w = W.chest.q.clone().multiply(q);
      return { q, w, o: A[p + 'UpperArm'].clone().sub(A[p + 'Clav']).applyQuaternion(w).add(A[p + 'Clav'].clone().sub(A.chest).applyQuaternion(W.chest.q).add(W.chest.o)) };
    });
    if (spec) { // on nose and ears
      const n = spec.nudge || [0, 0, 0, 0, 0, 0], j = (spec.slip || 0) * C.D.headS * k;
      W.worn = { q: W.head.q.clone().multiply(euler(n[3], n[4], n[5])), o: A.glasses.clone().sub(A.head).add(new V3(n[0], n[1] - .0070 * j, n[2] + .0042 * j)).applyQuaternion(W.head.q).add(W.head.o) }; W.glass = W.worn;
    }
    W.arm = []; const first = holder >= 0 ? holder : 0;
    for (const i of [first, 1 - first]) { W.arm[i] = reach(i); if (i === holder) W.glass = carriedBy(W.arm[i], C.grips.arm.m); }
  };
  // A pose of one hand, turned into a place, a rotation and a direction for the elbow.
  const hold = (o, i) => {
    const { s, h } = arm[i], S = W.sh[i], m = X.arms[i], g = o.scale === false ? 1 : k; let q, T; const out = (v) => (o.sp === 'd' ? vec(v) : new V3(v[0] * s, v[1], v[2]));
    if (exact(o)) { // measured from the glasses: on the head, in front of the chest, or wherever the other hand has them
      let G = W.glass;
      if (o.sp === 'glass') { const f = o.ref === 'chest' ? { q: W.chest.q, o: W.sh[0].o.clone().add(W.sh[1].o).multiplyScalar(.5) } : W.worn, e = o.rot || [0, 0, 0]; G = { q: f.q.clone().multiply(euler(e[0], e[1] * s, e[2] * s)), o: new V3(o.off[0] * s, o.off[1], o.off[2]).multiplyScalar(k).applyQuaternion(f.q).add(f.o) }; }
      T = o.grip.m.p.clone(); if (o.sp === 'lens' && spec && spec.rub) { T.x += spec.rub[0]; T.y += spec.rub[1]; }
      return { T: T.applyQuaternion(G.q).add(G.o), q: G.q.clone().multiply(o.grip.m.q), pole: out(o.pole).applyQuaternion(W.chest.q) };
    }
    let p = [o.p[0] * s * g, o.p[1] * g, o.p[2] * g];
    if (o.swing && m.swing) { const a = m.swing, c = Math.cos(a), n = Math.sin(a), y = p[1] * (1 - .05 * Math.max(0, a / .4) * o.swing), z = p[2]; p = [p[0], y * c + z * n, z * c - y * n]; }
    if (o.sp === 'h') { q = W.face; T = vec(p).applyQuaternion(q).add(S.o); }
    else if (o.sp === 'r') { q = W.root.q; T = vec(p).applyQuaternion(q).add(W.hip); }
    else if (o.sp === 'w') { q = yawQ(X.frame[2]); T = vec(p).applyQuaternion(q).add(new V3(X.frame[0], 0, X.frame[1])); }
    else if (o.sp === 'd') { q = Qi(); T = vec(o.p).multiplyScalar(arm[i].A + arm[i].B).add(S.o); }
    else if (o.sp === 'cane') { // hand over the handle, as high as the cane is long
      q = yawQ(R.ry); const t = X.tip, v = new V3(t[0] - R.x, 0, t[2] - R.z).applyQuaternion(q.clone().invert()), w = new V3(s * .245 * k, 0, .055 + .34 * (v.z - .10)).applyQuaternion(q), x = R.x + w.x, z = R.z + w.z, gx = x + Math.sin(R.ry) * .065, gz = z + Math.cos(R.ry) * .065;
      T = new V3(x, t[1] + Math.sqrt(Math.max(.1, D.cane ** 2 - (gx - t[0]) ** 2 - (gz - t[2]) ** 2)) + .059 * k, z);
    } else { q = W.chest.q; T = vec(p).applyQuaternion(q).add(S.o); }
    return { T, q: q.clone().multiply(basis(out(o.n), out(o.f))).multiply(h), pole: out(o.pole).applyQuaternion(q) };
  };
  const reach = (i) => {
    const m = X.arms[i], a = hold(m.a, i), b = m.b === m.a ? a : hold(m.b, i), T = a.T.clone().lerp(b.T, m.e), bow = Math.sin(PI * m.e), S = W.sh[i].o, quiet = 1 - lerp(exact(m.a), exact(m.b), m.e);
    if (m.arc && bow > 0) T.add(new V3(m.arc[0] * arm[i].s * bow, m.arc[1] * bow, m.arc[2] * bow).applyQuaternion(W.face));
    if (m.add) T.add(new V3(m.add[0] * arm[i].s, m.add[1], m.add[2]).multiplyScalar(quiet).applyQuaternion(W.face));
    const free = T.distanceTo(S), d = T.clone().sub(S).normalize(); // never further than the arm is long: whatever the hand carries is counted from here
    return { T: S.clone().addScaledVector(d, clamp(free, Math.abs(arm[i].A - arm[i].B) + .03, (arm[i].A + arm[i].B) * .997)), free, quiet, q: a.q.clone().slerp(b.q, m.eh), pole: a.pole.lerp(b.pole, m.e), touch: lerp(m.a.touch || 0, m.b.touch || 0, m.e) };
  };
  // If a hand has to rest on the table and cannot get there, the whole body leans until it does.
  let more = 0; chain(0);
  for (let n = 0; n < 7; n++) {
    let d = 0; W.arm.forEach((a, i) => { if (a.touch > 0) d = Math.max(d, (a.free - .985 * (arm[i].A + arm[i].B)) * a.touch); });
    if (d < .002 || more > .85) break; more = Math.min(.86, more + d * 2.1); chain(more);
  }

  plant(P, D, { ...R, rx: R.rx + more * .25 }, X.feet);
  if (X.sway) for (const [S, s] of [['L', 1], ['R', -1]]) { P.rot('coatB' + S, X.sway[0], 0, X.sway[1]); P.rot('coat' + S, X.sway[0] * .4, 0, X.sway[1] + s * X.sway[0] * .25); P.rot('coatF' + S, -X.sway[0] * .25, 0, X.sway[1] * .6); }
  put(P, 'spine', W.spL); put(P, 'chest', W.chL); P.move('chest', 0, .0030 * X.breath, .0016 * X.breath);
  put(P, 'neck', W.head.nk); put(P, 'head', W.head.hd);
  const headQ = W.head.q, seen = new THREE.Euler().setFromQuaternion(headQ, 'YXZ'), hs = C.D.headS * k; let dy = X.eye[0] - seen.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  P.move('eyes', clamp(dy * .0080, -.0033, .0033) * hs, clamp((seen.x - X.eye[1]) * .0050, -.0012, .0012) * hs, 0);
  // The lid comes down a little for narrowed eyes, all the way for a blink; wide open it draws back into the brow.
  const open = 1 - X.blink; P.move('lids', 0, .0074 * hs * open, -.0125 * hs * ss(.88, 1, open));
  P.rot('jaw', X.face[2], 0, 0); for (const [n, s] of [['l', 1], ['r', -1]]) { P.move(n + 'Brow', 0, X.face[0] * hs, 0); P.rot(n + 'Brow', 0, 0, -s * X.face[1]); }

  // Arms: shoulder and wrist are known, the elbow falls where the pole points. Half the turn of the hand happens in the forearm.
  X.arms.forEach((m, i) => {
    const { s, p, A: La, B: Lb, u, f, b0 } = arm[i], S = W.sh[i], w = W.arm[i], d = w.T.clone().sub(S.o), L = d.length(); d.normalize();
    const pole = w.pole.addScaledVector(d, -w.pole.dot(d)); if (pole.lengthSq() < 1e-6) pole.set(0, 0, -1).addScaledVector(d, d.z); pole.normalize();
    const c = clamp((La * La + L * L - Lb * Lb) / (2 * La * L), -1, 1), Eb = S.o.clone().addScaledVector(d, La * c).addScaledVector(pole, La * Math.sqrt(1 - c * c)), h = new V3().crossVectors(d, pole);
    const qu = basis(h, Eb.clone().sub(S.o)).multiply(u), qf = basis(h, w.T.clone().sub(Eb)).multiply(f), rel = qf.clone().invert().multiply(w.q);
    let th = 2 * Math.atan2(rel.x * b0.x + rel.y * b0.y + rel.z * b0.z, rel.w); th = Math.atan2(Math.sin(th), Math.cos(th)); qf.multiply(Qi().setFromAxisAngle(b0, th * .5));
    put(P, p + 'Clav', S.q); put(P, p + 'UpperArm', S.w.clone().invert().multiply(qu)); put(P, p + 'ForeArm', qu.clone().invert().multiply(qf)); put(P, p + 'Hand', qf.clone().invert().multiply(w.q));
    const ca = five(m.a), cb = five(m.b), cu = ca.map((x, j) => lerp(x, cb[j], m.eh) + (m.curl ? m.curl[j > 2 ? 1 : j] * w.quiet : 0)), opp = lerp(m.a.opp || 0, m.b.opp || 0, m.eh);
    for (const [n, j] of [['Index', 0], ['Mid', 1], ['Ring', 3], ['Little', 4]]) { P.rot(p + n + 1, 0, 0, -s * cu[j]); P.rot(p + n + 2, 0, 0, -s * Math.max(-.05, cu[j]) * 1.15); }
    P.rot(p + 'Thumb', cu[2] * .35, -s * opp, -s * cu[2] * .8);
    w.f = arm[i].f0.clone().applyQuaternion(w.q); w.n = arm[i].n0.clone().applyQuaternion(w.q);
  });

  // Things they carry.
  const show = X.photo && X.photo(W.arm), ph = A.photo; if (show) { P.move('photo', show.o.x - ph.x, show.o.y - ph.y, show.o.z - ph.z); put(P, 'photo', show.q); } else P.move('photo', 0, -.9 - ph.y, 0); // otherwise it waits under the floor
  if (C.D.cane) {
    const H = W.arm[1], top = H.T.clone().addScaledVector(H.f, .068 * k).addScaledVector(H.n, .036 * k), to = vec(X.tip).sub(top).normalize(); P.move('cane', top.x - A.cane.x, top.y - A.cane.y, top.z - A.cane.z);
    put(P, 'cane', Qi().setFromUnitVectors(new V3(0, -1, 0), to).multiply(yawQ(X.frame[2])));
  }
  if (spec) { const inv = headQ.clone().invert(), at = W.glass.o.clone().sub(W.head.o).applyQuaternion(inv).sub(A.glasses).add(A.head); P.move('glasses', at.x, at.y, at.z); put(P, 'glasses', inv.multiply(W.glass.q)); }
}

// ───────────────────────── poses of a hand ─────────────────────────
// p = wrist: sp 'h' from the shoulder, gravity down; 'c' from the shoulder in the chest; 'r' from the hips; 'w' from the actor's spot on the floor; 'glass' and 'lens' from the glasses.
// First number is always outward. f = where the fingers point, n = where the palm faces, pole = where the elbow goes, c = curl of index, middle, thumb (, ring, little), opp = the thumb turned across the palm.
// hug = this pose means to touch the own body, clothes or other hand: every clip that uses it tells the relaxer of body.js so (clip.touch).
function handPoses(C) {
  const { D: { fit: D }, S } = C, k = D.k, a = (C.rest[0].A + C.rest[0].B) / k, T = SPACE.table, F = D.coat(HALF, D.hipY + .03)[2] / k, K = -D.coat(-HALF, D.hipY + .05)[2] / k, X = D.coat(0, D.hipY)[0] / k, U = D.coat(HALF, D.hipY + .36 * k)[2] / k, sx = D.at.lUpperArm.x / k, dy = (y) => y - C.D.shoulder[1], o = S.out || 0, LR = D.legR / k;
  const up = (h) => (D.at.head.y - D.at.lUpperArm.y) / k + h; // a height on the face, counted from the head joint (chin -.03, eyes +.09), seen from the shoulder
  const Z = (y) => D.coat(HALF, (y - C.D.hipY) * k + D.hipY)[2] / k; // front of the coat at a height of the model
  const O = {
    hang: { sp: 'h', p: [(.155 + o) * a, -.950 * a, .10 * a], f: [.02, -1, .13], n: [-1, 0, -.18], pole: [.45, 0, -1], c: [.22, .36, .15], swing: 1 },
    loose: { sp: 'h', p: [(.21 + o) * a, -.925 * a, .15 * a], f: [-.05, -1, .22], n: [-1, .05, -.55], pole: [.9, 0, -.9], c: [.45, .55, .30], swing: .8 },
    pocket: { sp: 'r', p: [X - .042, .015, .050], f: [-.16, -1, .22], n: [-1, .1, .1], pole: [.8, 0, -1], c: [.35, .4, .2], hug: true },
    clasp: { sp: 'r', p: [.082, .014, F + .068], f: [-.86, -.50, .06], n: [.1, -.15, -1], pole: [1, -.15, -.35], c: [.55, .62, .25], hug: true },
    claspUnder: { sp: 'r', p: [.082, .002, F + .036], f: [-.90, -.42, .04], n: [.1, -.15, -1], pole: [1, -.15, -.40], c: [.30, .34, .25], hug: true },
    behind: { sp: 'r', p: [.078, .055, -K - .062], f: [-.88, -.46, -.05], n: [.1, .1, -1], pole: [1, 0, -.6], c: [.5, .55, .2], hug: true },
    behindUnder: { sp: 'r', p: [.088, .030, -K - .032], f: [-.90, -.40, .02], n: [.1, .1, -1], pole: [1, 0, -.6], c: [.5, .55, .2], hug: true },
    cross: { sp: 'c', p: [-sx - .026, -.200, U + .138], f: [-.96, .22, -.24], n: [-.1, -.1, -1], pole: [.8, -1, -.05], c: [.30, .34, .1], fwd: .10, hug: true },
    crossUnder: { sp: 'c', p: [-sx - .008, -.250, U + .066], f: [-.98, .12, -.20], n: [0, -.1, -1], pole: [.8, -1, -.05], c: [.4, .45, .1], fwd: .10, hug: true },
    straps: { sp: 'c', p: [-.040, -.215, U + .062], f: [-.55, .80, -.10], n: [-.25, -.10, -1], pole: [.9, -1, .05], c: [1.15, 1.25, .8], hug: true },
    face: { sp: 'c', p: [-sx + .096, up(-.085), .166], f: [-.36, .88, -.36], n: [-.35, -.30, -1], pole: [.55, -1, .10], c: [.32, .62, .25], lift: .05, hug: true },
    brow: { sp: 'c', p: [-sx + .070, up(-.048), .176], f: [-.42, .86, -.34], n: [-.45, -.25, -1], pole: [.60, -1, .10], c: [.12, 1.25, .5], lift: .07, hug: true },
    temple: { sp: 'c', p: [-sx + .132, up(-.030), .140], f: [-.22, .86, -.42], n: [-.85, -.15, -.35], pole: [.70, -1, .10], c: [.55, .75, .55], lift: .08, hug: true },
    tie: { sp: 'c', p: [-sx + .085, dy(1.395), .185], f: [-.70, .58, -.42], n: [-.15, -.45, -1], pole: [.65, -1, .10], c: [.62, .85, .5], hug: true },
    inside: { sp: 'c', p: [-sx + .055, -.165, U + .012], f: [-.90, .18, -.42], n: [-.1, -.1, -1], pole: [.8, -1, .10], c: [.20, .22, .2], hug: true },
    offCuff: { sp: 'c', p: [-sx + .085, -.330, .285], f: [-.96, .06, .22], n: [0, -1, -.15], pole: [.9, -1, -.1], c: [.18, .24, .1], hug: true },
    onCuff: { sp: 'c', p: [-sx - .020, -.300, .325], f: [-.92, -.22, -.30], n: [.05, -.75, -.65], pole: [.9, -.8, .15], c: [.62, .75, .6], hug: true },
    offFist: { sp: 'c', p: [-sx + .100, -.320, .300], f: [-.90, .16, .20], n: [.15, -.10, -1], pole: [1, -1, 0], c: [1.35, 1.40, .9], hug: true },
    onFist: { sp: 'c', p: [-sx + .098, -.300, .355], f: [-.92, .18, -.18], n: [.05, -.25, -1], pole: [1, -1, 0], c: [.85, .95, .35], hug: true },
    offer: { sp: 'c', p: [.030, -.335, .295], f: [-.12, .20, 1], n: [-.62, .78, -.05], pole: [.8, -1, -.2], c: [.16, .30, .05], fwd: .05 },
    chop: { sp: 'c', p: [-.035, -.300, .330], f: [-.30, .12, 1], n: [-1, -.25, -.1], pole: [.8, -1, -.2], c: [.14, .22, .2], fwd: .06 },
    // On the table. touch = the body leans as far as this needs.
    table: { sp: 'w', scale: false, p: [.205, T + .034 * k, .370], f: [-.20, -.16, 1], n: [.03, -1, -.16], pole: [1, -.1, -.35], c: [.02, .05, .05], touch: 1, lift: .05 },
    fists: { sp: 'w', scale: false, p: [.235, T + .092 * k, .360], f: [-.06, -1, .06], n: [.10, -.05, -1], pole: [1, -.1, -.35], c: [1.45, 1.50, .9], touch: 1, lift: .06 },
    tips: { sp: 'w', scale: false, p: [.165, T + .128 * k, .285], f: [-.12, -.76, .62], n: [-.05, -.62, -.77], pole: [1, -.2, -.45], c: [.10, .14, .15], touch: 1 },
    near: { sp: 'w', scale: false, p: [.118, T + .124 * k, .255], f: [-.10, -.74, .66], n: [-.05, -.66, -.74], pole: [1, -.2, -.45], c: [.08, .10, .15], touch: 1 },
    far: { sp: 'w', scale: false, p: [.118, T + .122 * k, .390], f: [-.10, -.72, .69], n: [-.05, -.69, -.72], pole: [1, -.2, -.45], c: [.06, .08, .15], touch: 1, fwd: .12 },
    // Sitting.
    thigh: { sp: 'r', p: [.105, LR + .042, .270], f: [-.18, -.22, 1], n: [.05, -1, -.2], pole: [1, -.1, -.6], c: [.16, .20, .1] },
    lap: { sp: 'r', p: [.082, LR + .074, .240], f: [-.88, -.24, .36], n: [0, -.75, -.6], pole: [1, -.2, -.4], c: [.55, .60, .25], hug: true },
    lapUnder: { sp: 'r', p: [.092, LR + .044, .224], f: [-.92, -.18, .32], n: [0, -.8, -.5], pole: [1, -.2, -.4], c: [.35, .40, .25], hug: true },
    rest: { sp: 'w', scale: false, p: [.110, T + .036 * k, .330], f: [-.86, -.10, .45], n: [0, -1, -.1], pole: [1, -.4, -.3], c: [.16, .22, .1], touch: .8 },
    restUnder: { sp: 'w', scale: false, p: [.130, T + .032 * k, .300], f: [-.92, -.08, .36], n: [0, -1, -.1], pole: [1, -.4, -.3], c: [.10, .14, .1], touch: .8 },
    // The cane.
    cane: { sp: 'cane', p: [0, 0, 0], f: [-.10, -.38, .92], n: [.02, -.92, -.38], pole: [.9, 0, -1], c: [.85, .95, .6] },
    caneHome: { sp: 'w', scale: false, p: [.020, .942 * k, .182], f: [-.25, -.36, .90], n: [-.02, -.92, -.38], pole: [1, -.1, -.35], c: [.80, .90, .5], hug: true },
    caneOver: { sp: 'w', scale: false, p: [.046, .968 * k, .176], f: [-.52, -.34, .78], n: [-.02, -.92, -.38], pole: [1, -.1, -.35], c: [.62, .70, .4], hug: true },
    caneSide: { sp: 'w', scale: false, p: [.268, .942 * k, .090], f: [-.05, -.36, .93], n: [-.02, -.92, -.38], pole: [1, -.1, -.6], c: [.80, .90, .5] },
    caneSeat: { sp: 'w', scale: false, p: [.285, .942 * k, -.120], f: [-.05, -.36, .93], n: [-.02, -.92, -.38], pole: [1, -.3, -.5], c: [.80, .90, .5] },
    // Second homes and small businesses.
    hip: { sp: 'r', p: [X + .052, .100, -.005], f: [-.38, -.50, .80], n: [-1, -.10, -.45], pole: [1, .05, -.55], c: [.26, .36, .15], hug: true },
    button: { sp: 'c', p: [-sx + .088, dy(1.085), Z(1.085) + .058], f: [-.88, .10, -.24], n: [-.15, -.10, -1], pole: [.9, -.8, -.35], c: [.55, .62, .55], opp: .35, hug: true },
    smooth: { sp: 'c', p: [-sx + .110, dy(1.235), Z(1.235) + .046], f: [-.80, .46, -.16], n: [-.12, .02, -1], pole: [.9, -.9, -.2], c: [.08, .12, .10], hug: true },
    chin: { sp: 'c', p: [-sx + .070, up(-.135), .172], f: [-.40, .84, -.34], n: [-.32, -.10, -1], pole: [.45, -1, .10], c: [.72, 1.10, .20], opp: .10, lift: .03, hug: true },
    nape: { sp: 'c', p: [-.010, up(-.025), -.030], f: [-.80, .10, -.58], n: [-.45, .05, .85], pole: [1, -.10, .55], c: [.28, .34, .10], lift: .16, hug: true },
    hair: { sp: 'c', p: [-sx + .110, up(.105), .100], f: [-.40, .72, -.56], n: [-.60, -.45, -.66], pole: [.85, -.8, .35], c: [.34, .40, .25], lift: .14, hug: true },
    raised: { sp: 'c', p: [.045, -.115, .255], f: [-.05, .88, .46], n: [-.55, .40, -.74], pole: [.55, -1, -.2], c: [.02, 1.32, .60], opp: .50 },
    open: { sp: 'c', p: [.060, -.300, .300], f: [.18, .16, 1], n: [-.45, .88, -.10], pole: [.8, -1, -.25], c: [.14, .22, .05], fwd: .05 },
    weigh: { sp: 'c', p: [-.010, -.265, .270], f: [-.42, .30, .86], n: [-.55, .76, .02], pole: [.8, -1, -.2], c: [.34, .42, .25], fwd: .04 },
    still: { sp: 'c', p: [.020, -.250, .310], f: [-.10, .60, .80], n: [-.12, -.80, .58], pole: [.8, -1, -.25], c: [.10, .14, .15], fwd: .06 },
  };
  if (C.grips) { // the glasses: see glassGrips
    const { arm: g, push, lens } = C.grips, on = { sp: 'glass', ref: 'head', grip: g, off: [0, 0, 0], pole: [.75, -1, .10], c: g.c, opp: g.opp, lift: .07, hug: true }, wide = [g.c[0] - .30, ...g.c.slice(1, 2), g.c[2] - .28, ...g.c.slice(3)];
    Object.assign(O, {
      gPinch: on, gOpen: { ...on, off: [.010, -.003, .008], c: wide }, // fingers open round the metal, then closed on it
      gOff: { ...on, off: [0, .003, .112] }, // straight off the ears: nothing turns until the arms are clear of the temples
      gHeld: { ...on, ref: 'chest', off: [-.020, -.185, U + .150], rot: [.85, -.10, -.05], lift: .01, pole: [.9, -1, -.15] }, gLight: { ...on, ref: 'chest', off: [-.015, up(.105), .345], rot: [-.12, 0, .04], lift: .05, pole: [.8, -1, -.05] },
      gPush: { sp: 'glass', ref: 'head', grip: push, off: [0, 0, 0], pole: [.60, -1, .10], c: push.c, opp: push.opp, lift: .05, hug: true }, gNear: { sp: 'glass', ref: 'head', grip: push, off: [.004, -.016, .030], pole: [.60, -1, .10], c: push.c, opp: push.opp, lift: .05, hug: true },
      gWipe: { sp: 'lens', grip: lens, pole: [.9, -1, -.15], c: lens.c, opp: lens.opp, hug: true },
    });
  }
  return O;
}

/** The poses each arm goes through: [[phase, pose, arc], ...] for the left and the right one. */
function armKeys({ S, poses }, sp) {
  const find = (n, i, seated) => { const name = n === 'home' ? (seated ? S.lap : S.home)[i] : n === 'go' ? S.go[i] : n, p = typeof name === 'string' ? poses[name] : name; if (!p) throw new Error('no hand pose ' + name); return p; };
  return [0, 1].map((i) => { const K = sp.arms ? sp.arms[i] : (i === S.lead ? sp.lead : sp.off); return (K || [[0, 'home']]).map(([t, n, arc, seated]) => [t, find(n, i, seated ?? (sp.sat || 0)), arc]); });
}
/** Adds everything that never stops: breath, small shifts of weight, eyes that arrive before the head and a chest that follows after. */
function perform(C, sp) {
  const { S, D: { fit: D }, poses } = C, { G } = S, k = D.k, dur = sp.dur, sat = sp.sat || 0, seatAt = sp.seat || (() => [sat, sat]);
  const track = (K, m) => (K ? curve(K, true) : () => new Array(m).fill(0));
  const pel = track(sp.pel, 6), tor = track(sp.tor, 6), gaze = track(sp.gaze, 3), look = sp.eyes ? curve(sp.eyes, true) : null, mood = track(sp.face, 3), tipK = sp.tip ? curve(sp.tip, true) : null;
  const nb = Math.max(1, Math.round(dur / S.breath)), n1 = Math.max(1, Math.round(dur / 6.4)), n2 = Math.max(1, Math.round(dur / 3.3)), n3 = Math.max(2, Math.round(dur / 1.05)), N = (sp.still ?? 1) * S.alive;
  const standFeet = S.stand.feet.map(([x, z, yaw]) => ({ x: x * k, z: z * k, yaw })), seatFeet = S.seat.feet.map(([x, z, yaw]) => ({ x: x * k, z, yaw }));
  const foot = sp.plan || footfalls(D, G, sp.from || (sat ? seatFeet : standFeet), sp.steps || []), auto = sp.auto || (() => 0), slide = sp.slide || 0;
  const st = { x: S.stand.x * k, y: D.ankleY + (D.hipY - D.ankleY) * S.stand.h, z: S.stand.z * k, rx: S.stand.rx || 0, ry: S.stand.ry, rz: S.stand.rz }, se = { x: 0, y: SPACE.seat + .104 * k, z: SPACE.chair + (S.seat.z || 0), rx: S.seat.rx, ry: 0, rz: 0 };
  const keys = armKeys(C, sp);
  const hold = (K, ph, late) => { let j = 0; while (j < K.length - 1 && ph >= K[j + 1][0]) j++; const a = K[j], b = K[j + 1] || a, w = b === a ? 0 : (ph - a[0]) / (b[0] - a[0]); return { a: a[1], b: b[1], e: ss(0, 1, w), eh: ss(late, 1, w), arc: b[2] || null }; };
  return (ph, P) => {
    const t = ph * dur, [wz, wy] = seatAt(ph), up = 1 - wy, a = auto(ph), dp = pel(ph), T = tor(ph), br = Math.sin(TAU * ph * nb - .38 * Math.cos(TAU * ph * nb)), s1 = Math.sin(TAU * ph * n1 + C.seed), s2 = Math.sin(TAU * ph * n2 + C.seed * 2.3);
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
    const lag = .16 / dur, z0 = gaze(ph), z1 = look ? look(ph) : gaze(clamp(ph + lag * 1.15)), z2 = gaze(clamp(ph - lag * 1.6)), yaw = z0[0], turn = clamp(z2[0] - (R.ry - base), -1.1, 1.1) * (sp.follow ?? .20);
    const slump = S.seat.sp || [0, 0], rz = R.rz;
    const feet = [0, 1].map((i) => { const f = foot(i, t); return { ...f, z: f.z - slide * t, gz: f.gz - slide * t }; });
    // The cane: planted, or travelling with the left foot when he walks.
    let tip = null;
    if (C.D.cane) {
      const n = tipK ? tipK(ph) : lerp3(S.tip, S.tipSeat, wy), c = Math.cos(frame[2]), s = Math.sin(frame[2]), w = sp.walkTip ? sp.walkTip(ph) : 0, f = feet[0], fy = f.yaw;
      tip = [n[0] * c + n[2] * s + frame[0], n[1], -n[0] * s + n[2] * c + frame[1]];
      if (w > 0) { const r = -.325 * k, h = .085; tip = lerp3(tip, [f.gx + Math.cos(fy) * r + Math.sin(fy) * h, f.air * .8, f.gz - Math.sin(fy) * r + Math.cos(fy) * h], w); tip[1] += .10 * w * (1 - w); }
    }
    // The eyes are never quite still: small jumps from one point to the next, a rest on each.
    const c3 = ph * n3, i3 = Math.floor(c3), dart = (j, w) => Math.sin(((j % n3) + 1) * 12.9898 * w + C.seed * 7.1), j3 = ss(.78, .86, c3 - i3), ex = lerp(dart(i3, 1), dart(i3 + 1, 1), j3) * .020 * N, ey = lerp(dart(i3, 1.7), dart(i3 + 1, 1.7), j3) * .010 * N;
    const F = mood(ph), bl = sp.blink || [.31, .78];
    let blink = sp.squint ? sp.squint(ph) : 0; for (const b of bl) blink = Math.max(blink, ss(.115, .035, Math.abs(ph - b) * dur));
    const arms = [0, 1].map((i) => {
      const h = hold(keys[i], ph, .12), v = sp.live && sp.live[i === S.lead ? 0 : 1], q = v ? v(ph, t) : null;
      return { ...h, swing: swing[i], add: [(q && q[3] || 0) + .0020 * s2 * N, (q && q[4] || 0) + .0025 * br * N, (q && q[5] || 0) + .0022 * s1 * N], curl: [(q && q[0] || 0) + .02 * s2 * N, (q && q[1] || 0) + .03 * s1 * N, (q && q[2] || 0)] };
    });
    solve(C, P, {
      R, feet, breath: br * (sp.wind || 1), blink: Math.min(1, blink), arms, frame, tip, sway,
      sp: [S.post[0] * lerp(1, .8, wy) + slump[0] * wy + T[0] + lean * .6 + .004 * s2 * N, T[1] - base * .5 + tw * .45 + turn * .4, T[2] - rz * .80 + G.sling * swing[0] * a],
      ch: [S.post[1] + slump[1] * wy + T[3] - .012 * br * (sp.wind || 1) + lean * .3, T[4] - base * .5 + tw * .55 + turn * .6, T[5] - rz * .38],
      crane: S.post[2], shrug: (sp.shrug ? sp.shrug(ph) : 0) + (S.shrug || 0),
      gaze: [yaw + .012 * s1 * N, S.brood + z0[1] + .008 * s2 * N + (sp.nod ? sp.nod(t) : 0), z0[2] + .012 * s1 * N], eye: [z1[0] + ex, z1[1] + ey, 0],
      face: [S.face[0] + F[0], S.face[1] + F[1], F[2] + (sp.jaw ? sp.jaw(ph, t) : 0)], photo: sp.photo ? (H) => sp.photo(ph, H) : null, glasses: sp.glasses ? sp.glasses(ph) : null,
    });
  };
}
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ───────────────────────── the performance ─────────────────────────
/** One clip for the crowd's skeleton texture. touch tells body.js which arms mean to touch the body ('l', 'r', or true for both); it follows from the poses used, and sp.touch overrules it. */
function clip(C, sp, fps = 18) {
  const near = armKeys(C, sp).map((K) => K.some((q) => q[1].hug)), touch = sp.touch ?? (near[0] && near[1] ? true : near[0] ? 'l' : near[1] ? 'r' : false);
  return { frames: Math.max(12, Math.round(sp.dur * fps * (sp.slide ? 1 : .82))), dur: sp.dur, ...(sp.once ? { once: true } : {}), ...(sp.travel ? { travel: sp.travel } : {}), ...(touch ? { touch } : {}), pose: perform(C, sp) };
}

/**
 * Time, cut again. R = [[was, is], ...] in seconds from the first moment to the last: gestures keep their pace, the waiting between them goes. Around every row the pace changes softly.
 * ph: a phase of the clip as it was written -> the phase it has now. old and back go the other way (phase, seconds).
 */
function beat(R) {
  const n = R.length, d = R.slice(1).map((r, i) => (r[0] - R[i][0]) / (r[1] - R[i][1])), m = R.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))), Z = R[n - 1];
  const back = (y) => { if (y <= 0) return y * m[0]; if (y >= Z[1]) return Z[0] + (y - Z[1]) * m[n - 1]; let i = 0; while (y > R[i + 1][1]) i++; const h = R[i + 1][1] - R[i][1]; return herm(R[i][0], R[i + 1][0], m[i] * h, m[i + 1] * h, (y - R[i][1]) / h); };
  const to = (x) => { if (x <= 0) return x / m[0]; if (x >= Z[0]) return Z[1] + (x - Z[0]) / m[n - 1]; let u = 0, w = Z[1]; for (let i = 0; i < 44; i++) { const c = (u + w) / 2; if (back(c) < x) u = c; else w = c; } return (u + w) / 2; };
  return { was: Z[0], is: Z[1], back, to, ph: (p) => to(p * Z[0]) / Z[1], old: (p) => back(p * Z[1]) / Z[0] };
}
/** The same for everything written in a clip: keys, steps, blinks and what moves live. T = beat(...); sp must be written for T.was seconds. */
function retime(sp, T) {
  const keys = (L) => L && L.map(([t, ...v]) => [T.ph(t), ...v]), o = { ...sp, dur: T.is };
  for (const n of ['lead', 'off', 'pel', 'tor', 'gaze', 'eyes', 'face', 'tip']) if (sp[n]) o[n] = keys(sp[n]);
  for (const n of ['shrug', 'auto', 'move', 'seat', 'ride', 'walkTip', 'squint', 'glasses', 'photo']) if (sp[n]) o[n] = (ph, ...r) => sp[n](T.old(ph), ...r);
  if (sp.arms) o.arms = sp.arms.map(keys); if (sp.live) o.live = sp.live.map((f) => f && ((ph, t) => f(T.old(ph), T.back(t)))); if (sp.plan) o.plan = (i, t) => sp.plan(i, T.back(t));
  if (sp.steps) o.steps = sp.steps.map((s) => ({ ...s, t0: T.to(s.t0), t1: T.to(s.t1) })); if (sp.blink) o.blink = sp.blink.map(T.ph); return o;
}

/** The clips every client has. Same intentions, but weight, tempo, hands and amount of movement come from the person. A 2 or 3 behind a name is another way of doing the same thing (see VARIANTS). */
function common(C) {
  const { S, D: { fit: D } } = C, { G } = S, k = D.k, q = S.tempo, A = S.amp, hf = G.stride * k / 2, h = G.T / 2, lead = S.lead, sg = lead ? -1 : 1, cane = !!C.D.cane, stash = S.stash, offT = cane ? 'caneSide' : null;
  const sf = S.stand.feet.map(([x, z, yaw]) => ({ x: x * k, z: z * k, yaw })), tf = S.seat.feet.map(([x, z, yaw]) => ({ x: x * k, z, yaw })), tr = G.track * k, to = G.toeOut;
  const side = [-.268 * k, 0, .130 * k], aside = (a, b) => (cane ? { tip: [[0, ...S.tip], [a, ...side], [b, ...side], [1, ...S.tip]] } : {}), tipS = cane ? { tip: [[0, ...side], [1, ...side]] } : {};

  // ── the photograph ── out of the coat, face down on the table, pushed across. How far, how flat and where it ends is the same for everyone (PHOTO); the manner is not.
  const card = (H) => { const a = H[lead], y = a.n.clone().negate(), z = a.f.clone(); return { o: a.T.clone().addScaledVector(a.f, .150 * k).addScaledVector(a.n, .010), q: frameQ(y, z) }; };
  const slide = (seat, v = 0) => {
    // v 0: plain. 1: laid down askew and turned straight under two fingers while it travels, the eyes already on the players. 2: set down with a tap, a pause, then one short push and the hand is gone.
    const T = [{ dur: 3.2, put: .46, go: .48, there: .68, off: .74 }, { dur: 3.5, put: .44, go: .47, there: .72, off: .77 }, { dur: 3.1, put: .42, go: .56, there: .69, off: .71 }][v], skew = v === 1 ? sg * .62 : 0;
    const flat = (z, t) => ({ o: new V3(sg * PHOTO.x, SPACE.table + .0014, z), q: yawQ(sg * .10 * (1 - t) + skew * (1 - t) - sg * .05) }), prop = v === 1 && !seat && !cane;
    return {
      dur: T.dur * q, once: true, sat: seat, blink: v === 1 ? [.12, .60, .92] : [.10, .72, .93], ...(seat ? {} : aside(.18, .84)),
      lead: [[0, 'home'], [.20, stash, [.05, .02, .06]], [.225, stash], [T.put, 'near', [.03, .10, .05]], [T.go, 'near'], [T.there, 'far'], [T.off, 'far'], [1, 'home', [.03, .05, .02]]],
      off: cane && !seat ? [[0, 'home'], [.18, offT, [.06, .05, 0]], [.84, offT], [1, 'home', [.06, .05, 0]]] : prop ? [[0, 'home'], [.10, 'home'], [.44, S.press, [.05, .06, .04]], [.78, S.press], [1, 'home', [.05, .05, .03]]] : null,
      live: v === 2 ? [(ph) => { const a = bell(ph - .485, .016) + .8 * bell(ph - .535, .016); return [-.30 * a, 0, 0, 0, 0, 0]; }] : v === 1 ? [(ph) => { const w = ss(.50, .56, ph) * ss(.74, .66, ph); return [.05 * w * Math.sin(ph * 40), .04 * w * Math.sin(ph * 40 + 1), .10 * w, 0, 0, 0]; }] : null,
      pel: seat ? null : [[0, 0, 0, 0, 0, 0, 0], [.18, 0, 0, 0, .01, 0, 0], [T.put, 0, -.015, -.040, .12, 0, 0], [T.there, 0, -.022, -.050, .17, sg * .05, 0], [T.off, 0, -.02, -.045, .15, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      tor: [[0, 0, 0, 0, 0, 0, 0], [.17, .02, sg * -.05, 0, .02, sg * -.08, 0], [T.put, .08, sg * .05, 0, .08, sg * .06, 0], [T.there, .10, sg * .10, 0, .08, sg * .10, 0], [T.off + .06, .07, sg * .04, 0, .05, sg * .04, 0], [1, 0, 0, 0, 0, 0, 0]],
      gaze: v === 1 ? [[0, 0, 0, 0], [.12, sg * .10, .20, 0], [.24, sg * .12, .30, 0], [.42, sg * .16, .50, 0], [.56, sg * .06, .06, sg * .04], [.80, 0, -.01, sg * .05], [1, 0, 0, 0]] : v === 2 ? [[0, 0, 0, 0], [.14, 0, .02, 0], [.32, sg * .14, .46, 0], [.50, sg * .04, .02, 0], [.62, sg * .12, .30, 0], [.76, 0, -.02, sg * .02], [1, 0, 0, 0]] : [[0, 0, 0, 0], [.12, sg * .10, .22, 0], [.24, sg * .10, .30, 0], [.44, sg * .16, .52, 0], [.62, sg * .12, .44, 0], [.74, 0, .02, sg * .03], [.86, 0, -.01, sg * .02], [1, 0, 0, 0]],
      face: v === 2 ? [[0, 0, 0, 0], [.50, -.0006, -.05, 0], [.80, .0008, 0, 0], [1, 0, 0, 0]] : null,
      photo: (ph, H) => { if (ph < .21) return null; const c = card(H), w = ss(T.put - .06, T.put + .005, ph), t = ss(T.go, T.there, ph), z = lerp(.370, PHOTO.z, t); if (w <= 0) return c; const f = flat(z, t); return { o: c.o.lerp(f.o, w), q: c.q.slerp(f.q, w) }; },
    };
  };
  const TAP = 2.4 * q, taps = [.10, .22, .34, .72], beat = (t, d) => taps.reduce((s, x) => s - .30 * bell(t - (x + d) * TAP, .055), 0);
  const tap = (seat) => ({
    dur: TAP, sat: seat, lead: [[0, 'tips']], off: cane && !seat ? [[0, offT]] : null, ...(seat ? {} : tipS), blink: [.56], pel: seat ? null : [[0, 0, -.012, -.035, .08, 0, 0], [1, 0, -.012, -.035, .08, 0, 0]],
    live: [(ph, t) => [beat(t, .024), beat(t, 0), 0]], gaze: [[0, sg * .06, .06, 0], [.26, sg * .10, .18, 0], [.44, sg * .06, .10, 0], [.64, -sg * .04, 0, -sg * .03], [.86, -sg * .03, 0, -sg * .02], [1, sg * .06, .06, 0]],
  });
  // Fingers rolling on the wood, little finger first, while the eyes wait for an answer.
  const drum = (seat) => ({
    dur: 2.8 * q, sat: seat, lead: [[0, 'tips']], off: cane && !seat ? [[0, offT]] : null, ...(seat ? {} : tipS), blink: [.70], pel: seat ? null : [[0, 0, -.012, -.035, .08, 0, 0], [1, 0, -.012, -.035, .08, 0, 0]],
    live: [(ph) => { const r = (d) => Math.max(0, Math.sin(TAU * (ph * 4 - d))) ** 2 * ss(.02, .10, ph) * ss(.66, .56, ph); return [-.24 * r(.22), -.22 * r(.08), 0]; }], gaze: [[0, 0, .01, 0], [.40, sg * .03, .02, sg * .04], [.75, 0, -.02, sg * .05], [1, 0, .01, 0]], face: [[0, 0, 0, 0], [.6, .0009, 0, 0], [1, 0, 0, 0]],
  });

  // ── talking and listening ── The hands carry the sentence, the jaw keeps small time.
  const talk = (seat, v = 0) => {
    const d = [6.6, 7.4, 5.8][v] * q, n = Math.round(d * 2.1), w = ss, hands = [S.talk, S.talk2, S.talk3][v] || S.talk, both = v === 1 && !cane, one = [[0, 'home'], [.05, 'home'], [.20, hands[0], [.03, .04, .03]], [.32, hands[0]], [.44, hands[1], [.02, .05, .02]], [.60, hands[1]], [.80, 'home', [.03, .03, .03]], [1, 'home']];
    const two = [[0, 'home'], [.10, 'home'], [.26, hands[0], [.04, .04, .03]], [.34, hands[0]], [.46, hands[1], [.03, .04, .02]], [.56, hands[1]], [.78, 'home', [.04, .03, .03]], [1, 'home']];
    return {
      dur: d, sat: seat, blink: [[.09, .37, .66, .90], [.14, .41, .58, .84], [.06, .30, .72]][v], still: 1.2, lead: v === 2 ? null : one, off: both ? two : null,
      live: [(ph) => { const g = w(.14, .22, ph) * w(.70, .60, ph), b = Math.sin(TAU * ph * 8), c = Math.sin(TAU * ph * 5 + 1); return v === 2 ? [0, 0, 0, 0, .003 * b, 0] : [.05 * b * g, .08 * b * g, .04 * c * g, .008 * c * g * A, .012 * Math.abs(b) * g * A, .010 * b * g * A]; }, (ph) => { const g = w(.20, .28, ph) * w(.66, .56, ph), b = Math.sin(TAU * ph * 8 - .6); return both ? [.04 * b * g, .06 * b * g, 0, .006 * b * g * A, .010 * Math.abs(b) * g * A, .008 * b * g * A] : [0, 0, 0, 0, 0, 0]; }],
      gaze: [[[0, 0, 0, 0], [.14, .04 * A, .02, .02], [.28, -.14 * A, .01, -.03 * A], [.42, .05 * A, .05, .02], [.56, .12 * A, -.02, .03 * A], [.74, 0, .06, 0], [.88, -.05 * A, 0, 0], [1, 0, 0, 0]], [[0, 0, 0, 0], [.16, -.06 * A, -.02, -.02], [.30, -.03, .06, .02], [.46, .16 * A, .08, .04 * A], [.60, .02, -.02, 0], [.80, -.08 * A, .02, -.03 * A], [1, 0, 0, 0]], [[0, 0, 0, 0], [.20, .02, .05, .03 * A], [.45, 0, -.03, -.02], [.62, .06 * A, .04, .03 * A], [.82, 0, .01, 0], [1, 0, 0, 0]]][v],
      nod: (t) => [.020, .024, .030][v] * A * Math.sin(t * TAU / (d / [7, 6, 5][v])), tor: v === 1 ? [[0, 0, 0, 0, 0, 0, 0], [.32, .02, .03, 0, .02, .03, 0], [.60, .03, -.03, 0, .02, -.03, 0], [1, 0, 0, 0, 0, 0, 0]] : v === 2 ? [[0, 0, 0, 0, 0, 0, 0], [.40, .035, 0, 0, .025, 0, 0], [.75, .03, 0, 0, .02, 0, 0], [1, 0, 0, 0, 0, 0, 0]] : null,
      face: [[0, 0, 0, 0], [.25, .0008 * A, 0, 0], [.45, -.0004, v === 2 ? -.05 : 0, 0], [.6, .0010 * A, .03, 0], [1, 0, 0, 0]],
      jaw: (ph) => { const e = Math.min(1, 2.2 * Math.max(0, Math.sin(TAU * ph * 3 - .5))); return .066 * e * (.5 - .5 * Math.cos(TAU * ph * n)) * (.62 + .38 * Math.sin(TAU * ph * 5 + 1)); },
    };
  };
  // Hearing somebody out: the head a little to one side, eyes on them, a small sign now and then that it has arrived.
  const hear = (seat, v = 0) => {
    const c = v ? -1 : 1, yes = v ? [.36, .42, .78] : [.28, .70, .755];
    return {
      dur: [6.8, 7.6][v], sat: seat, still: .6, blink: v ? [.16, .55, .60] : [.12, .48, .86], ...(v && !seat && S.think ? { lead: [[0, 'home'], [.06, 'home'], [.06 + .95 / 7.6, S.think, [.03, .02, .05]], [.80, S.think], [.94, 'home', [.04, .02, .04]], [1, 'home']] } : {}),
      gaze: [[0, 0, .01, .02 * c], [.18, .02 * c, .02, .07 * c * A], [.50, .03 * c, .03, .08 * c * A], [.66, -.02, .0, .02 * c], [.84, 0, .02, .05 * c * A], [1, 0, .01, .02 * c]], nod: (t) => { const p = t / [6.8, 7.6][v]; return yes.reduce((s, x) => s + .055 * A * bell(p - x, .022), 0); },
      tor: [[0, .01, 0, 0, .01, 0, 0], [.30, .03, .02 * c, 0, .02, .02 * c, .01 * c], [.75, .02, .02 * c, 0, .02, .01 * c, 0], [1, .01, 0, 0, .01, 0, 0]], face: [[0, 0, 0, 0], [.30, .0009, .01, 0], [.55, -.0004, -.04, 0], [.8, .0006, 0, 0], [1, 0, 0, 0]],
    };
  };
  const stare = (seat, v = 0) => ({ dur: [7.2, 6.4][v], sat: seat, still: .28, wind: .7, blink: S.calm ? [.62] : [.22, .64], gaze: v ? [[0, 0, .05, -.05], [.40, 0, .065, -.075], [.70, .02, .045, -.055], [1, 0, .05, -.05]] : [[0, 0, .035, .012], [.5, 0, .050, .022], [1, 0, .035, .012]], eyes: [[0, 0, 0, 0], [1, 0, 0, 0]], squint: v ? () => .11 : null, face: [[0, -.0004 - .0006 * v, -.03 - .04 * v, 0], [1, -.0004 - .0006 * v, -.03 - .04 * v, 0]], tor: [[0, .015, 0, 0, .01, 0, 0], [.5, .024, 0, 0, .014, 0, 0], [1, .015, 0, 0, .01, 0, 0]] });
  const nod = (seat, v = 0) => (v ? { dur: 1.7 * q, once: true, sat: seat, blink: [.44], gaze: [[0, 0, 0, 0], [.20, 0, -.02, .01], [.48, .01, .165 * A, .03], [.62, .01, .150 * A, .03], [1, 0, 0, 0]], face: [[0, 0, 0, 0], [.5, -.0005, .02, 0], [1, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.48, .016, 0, 0, .022, 0, 0], [1, 0, 0, 0, 0, 0, 0]] }
    : { dur: 1.4 * q, once: true, sat: seat, blink: [.36], gaze: [[0, 0, 0, 0], [.14, 0, -.030, 0], [.40, 0, .150 * A, .015], [.62, 0, .020, .01], [.79, 0, .060 * A, .01], [1, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.42, .012, 0, 0, .018, 0, 0], [1, 0, 0, 0, 0, 0, 0]] });
  const refuse = (seat) => ({ dur: 1.7 * q, once: true, sat: seat, blink: [.18], gaze: [[0, 0, 0, 0], [.20, .13 * A, .03, 0], [.42, -.13 * A, .04, 0], [.62, .09 * A, .03, 0], [.80, -.03, .01, 0], [1, 0, 0, 0]], eyes: [[0, 0, 0, 0], [1, 0, 0, 0]], face: [[0, 0, 0, 0], [.35, -.0008, -.05, 0], [1, 0, 0, 0]] });

  // ── pointing ── Eyes first, then the shoulder line, then an easy arm. From the moment the arm is out until it goes home the shoulder hangs low, the other hand is out of the way, the index is straight and the rest is closed:
  // Actor.point may take the arm over on any of those frames (`aim` = [from, to] in phase on the clip) and only turns it by a few degrees.
  const pointAt = (dir, v = 0) => {
    const i = cane ? 0 : dir > 0 ? 0 : 1, m = i ? -1 : 1, x = cane && dir < -.5 ? 1.9 : 1, c = Math.cos(dir), s = Math.sin(dir), [far, high] = S.aim, len_ = [far, far * .80, far * .97][v], y = [high, high - .10, high + .015][v];
    const arm = { sp: 'd', p: [s * len_, y, c * len_], f: [s, [.05, .16, .05][v], c], n: [-c * m * .62, -.78, s * m * .62], pole: [m * .55, -1, -.25], c: [0, 1.34, .62], opp: .62, lift: .025, fwd: .06 }, idle = S.free[1 - i];
    const K = v === 2 ? [[0, 'home'], [.24, 'raised', [.02, .02, .04]], [.36, 'raised'], [.52, arm, [.02, -.02, .03]], [.76, arm], [1, 'home', [.05, -.03, .05]]] : v === 1 ? [[0, 'home'], [.04, 'home'], [.40, arm, [.05, .03, .05]], [.72, arm], [1, 'home', [.05, -.02, .05]]] : [[0, 'home'], [.03, 'home'], [.35, arm, [.03, -.03, .03]], [.70, arm], [1, 'home', [.05, -.03, .05]]];
    const on = [[.35, .70], [.40, .72], [.52, .76]][v], other = idle ? [[0, 'home'], [.26, idle, [.04, .01, .04]], [.78, idle], [1, 'home', S.homeArc || [.04, .03, .04]]] : null, look = v === 2 ? .50 : .14;
    return Object.assign(clip(C, {
      dur: [3.0, 3.3, 3.4][v] * q, once: true, blink: [[.12, .66], [.09, .70], [.42, .80]][v], arms: i ? [other, K] : [K, other], live: v === 2 ? ((f) => (i === lead ? [f, null] : [null, f]))((ph) => { const a = bell(ph - .59, .022) * .022; return [0, 0, 0, s * m * a, 0, c * a]; }) : null,
      pel: [[0, 0, 0, 0, 0, 0, 0], [on[0], s * .016, 0, .010, 0, dir * .16, 0], [on[1], s * .016, 0, .010, 0, dir * .14, 0], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.12, 0, -dir * .03, 0, 0, -dir * .03, 0], [on[0], .02, dir * .11 * x, 0, .02, dir * .15 * x, 0], [on[1], .02, dir * .10 * x, 0, .02, dir * .12 * x, 0], [1, 0, 0, 0, 0, 0, 0]],
      gaze: v === 2 ? [[0, 0, 0, 0], [.22, 0, .02, dir * .03], [.36, 0, 0, dir * .03], [look, dir * 1.10, -.05, 0], [.68, dir * 1.10, -.05, 0], [.86, 0, 0, 0], [1, 0, 0, 0]] : v === 1 ? [[0, 0, 0, 0], [look, dir * 1.08, -.05, 0], [.38, dir * 1.12, -.05, dir * .03], [.52, dir * .10, 0, dir * -.05], [.68, 0, 0, dir * -.06], [1, 0, 0, 0]] : [[0, 0, 0, 0], [look, dir * 1.08, -.05, 0], [.60, dir * 1.14, -.05, dir * .03], [.80, 0, 0, dir * -.05], [1, 0, 0, 0]],
    }, 20), { aim: on, arm: i ? 'r' : 'l' });
  };

  // ── footwork ── Times in seconds; a turn is made of real steps, never a swivel on the spot.
  const walkSteps = []; for (let n = -2; n < 6; n++) for (const i of [0, 1]) { const t1 = (n + i / 2) * G.T; walkSteps.push({ i, x: (i ? -tr : tr), z: G.stride * k * (t1 / G.T + .27), yaw: (i ? -to : to), t0: t1 - .40 * G.T, t1 }); }
  const walkFrom = [0, 1].map((i) => ({ x: i ? -tr : tr, z: G.stride * k * (-3 + i / 2 + .27), yaw: i ? -to : to }));
  const swingT = .43 * G.T, enterEnd = .02 + 2.12 * h + swingT * 1.1, enterD = Math.max(enterEnd + .98, .1 + 3 * h * 1.06 + swingT + .9 * q);
  const turnT = [.06, .50, .94, 1.38].map((t) => t * q), turnD = 1.95 * q, leaveT = [.08, .50, .92, .92 + h * 1.08, .92 + h * 2.08], leaveD = leaveT[4] + swingT * .95;
  const P = (i, x, z, yaw, t0, d) => ({ i, x: x * k, z: z * k, yaw, t0, t1: t0 + d });
  const away = [{ x: -.080 * k, z: -.045 * k, yaw: 2.80 }, { x: .080 * k, z: .050 * k, yaw: 2.50 }], AWAY = 2.65;
  // Pacing: off to one side, round through the front and back to the spot. m = 1 to their left, -1 to their right. The turns keep their size, the straight parts follow the length of the stride.
  const pt = (n) => .16 + n * h * 1.10, pd = h * .93, paceD = pt(7) + pd + .26, wide = clamp(hf / (.70 * k), .5, 1.04), px = (x) => (Math.abs(x) < .7 ? x * wide : Math.sign(x) * (Math.abs(x) - .82 + .82 * wide));
  const pace = (m) => {
    const F = (i) => (m > 0 ? i : 1 - i), pp = [[0, .24, -.06, 1.10], [1, .50, .08, 1.25], [0, .82, -.02, .55], [1, .66, -.06, -.60], [0, .36, .07, -1.25], [1, -.03, -.06, -.80]].map(([i, x, z, y], n) => P(F(i), px(x) * m, z, y * m, pt(n), pd)); const a = F(0), b = F(1); pp.push({ i: a, ...sf[a], t0: pt(6), t1: pt(6) + pd }, { i: b, ...sf[b], t0: pt(7), t1: pt(7) + pd });
    return clip(C, { dur: paceD, auto: (ph) => ss(0, .06, ph) * ss(1, .94, ph), move: (ph) => ss(.02, .12, ph) * ss(.95, .80, ph), from: sf, steps: pp, arms: [0, 1].map((i) => [[0, 'home'], [.01, 'home'], [.16, S.pace[i], S.homeArc || [.04, .04, .04]], [.80, S.pace[i]], [.98, 'home', S.homeArc || [.04, .04, .04]], [1, 'home']]), gaze: [[0, 0, 0, 0], [.10, 1.05 * m, .10, 0], [.24, .70 * m, .04, 0], [.38, .02, .01, 0], [.50, -.10 * m, .01, 0], [.64, -1.05 * m, .13, 0], [.80, -.30 * m, .03, 0], [.92, 0, 0, 0], [1, 0, 0, 0]], follow: .12, blink: [.12, .33, .60, .84], ...(cane ? { walkTip: (ph) => ss(.01, .11, ph) * ss(.99, .88, ph) } : {}), travel: { from: [0, 0], to: [0, 0], yaw: 0, reach: .88 * k } }, 22);
  };
  const legs = { auto: () => 1 }, tipGo = cane ? { walkTip: () => 1 } : {}, T1 = [[0, 'home'], [.02, 'home'], [.24, 'go'], [.74, 'go'], [1, 'home']], turning = cane ? { arms: [T1, T1], walkTip: (ph) => ss(.02, .22, ph) * ss(.97, .76, ph) } : {};
  const sitZ = (ph) => [ss(.04, .56, ph), ss(.12, .72, ph)], riseZ = (ph) => [ss(.62, .14, ph), ss(.86, .24, ph)], tipSit = cane ? [[0, ...S.tip], [.16, ...side], [.55, ...side], [.80, ...S.tipSeat], [1, ...S.tipSeat]] : null;
  // Turning the back. v 1: a last look stays with the players while the feet are already going.
  const turnOff = (v) => clip(C, { dur: turnD, once: true, ...legs, ...(cane || !v ? turning : { arms: [0, 1].map((i) => [[0, 'home'], [.06, 'home'], [.44, 'loose', [.05, .02, .02]], [.56, 'loose'], [1, 'home', S.homeArc || [.05, .03, .04]]]) }), move: () => .3, from: sf, steps: [P(0, .06, -.075, 1.15, turnT[0], .42 * q), P(1, .10, .10, 2.05, turnT[1], .42 * q), { i: 0, ...away[0], t0: turnT[2], t1: turnT[2] + .42 * q }, { i: 1, ...away[1], t0: turnT[3], t1: turnT[3] + .38 * q }], auto: (ph) => ss(0, .10, ph),
    gaze: v ? [[0, 0, 0, 0], [.12, 0, .02, -.04], [.36, .35, .03, -.03], [.66, AWAY - .25, .08, 0], [1, AWAY, .02, 0]] : [[0, 0, 0, 0], [.08, .15, .08, 0], [.34, 1.45, .06, 0], [.62, AWAY, .04, 0], [1, AWAY, .02, 0]], follow: .16, blink: v ? [.30, .62] : [.16, .50], travel: { from: [0, 0], to: [0, 0], yaw: AWAY } }, 22);
  // Coming round again. v 1: the head first, and for a moment only the eyes over the shoulder.
  const turnOn = (v) => clip(C, { dur: turnD, once: true, ...legs, ...turning, move: () => .3, from: away, steps: [P(1, .04, .125, 1.45, turnT[0], .42 * q), P(0, .085, -.055, .85, turnT[1], .42 * q), { i: 1, ...sf[1], t0: turnT[2], t1: turnT[2] + .42 * q }, { i: 0, ...sf[0], t0: turnT[3], t1: turnT[3] + .38 * q }], auto: (ph) => ss(1, .80, ph),
    gaze: v ? [[0, AWAY, .02, 0], [.10, AWAY, .16, 0], [.34, 1.75, .14, 0], [.62, .20, .05, .03], [.80, 0, 0, .02], [1, 0, 0, 0]] : [[0, AWAY, .02, 0], [.14, AWAY - .6, .02, 0], [.40, .55, .02, 0], [.60, 0, 0, 0], [1, 0, 0, 0]], follow: .16, blink: v ? [.08, .30] : [.12, .46], travel: { from: [0, 0], to: [0, 0], yaw: 0 } }, 22);
  // Going. v 1: two steps out, one look back at them over the shoulder.
  const goOut = (v) => clip(C, { dur: leaveD, once: true, ...legs, auto: (ph) => ss(0, .10, ph), move: (ph) => ss(.30, .75, ph), from: sf, steps: [P(0, .06, -.09, 1.15, leaveT[0], .40), P(1, .11, .06, 2.0, leaveT[1], .40), { i: 0, x: -tr, z: -.55 * hf, yaw: PI - .2, t0: leaveT[2], t1: leaveT[2] + swingT }, { i: 1, x: tr, z: -1.55 * hf, yaw: PI - to, t0: leaveT[3], t1: leaveT[3] + swingT }, { i: 0, x: -tr, z: -2.55 * hf, yaw: PI + to, t0: leaveT[4], t1: leaveT[4] + swingT }],
    arms: [0, 1].map(() => [[0, 'home'], [.03, 'home'], [.42, 'go', [.05, .03, .05]], [1, 'go']]), gaze: v ? [[0, 0, 0, 0], [.10, 0, .10, 0], [.30, 1.10, .05, 0], [.50, 1.95, .02, -.04], [.66, 2.00, .02, -.04], [.90, PI, .02, 0], [1, PI, .02, 0]] : [[0, 0, 0, 0], [.08, .05, .10, 0], [.30, 1.35, .05, 0], [.55, 2.75, .03, 0], [.75, PI, .02, 0], [1, PI, .02, 0]], follow: .12, blink: v ? [.12, .72] : [.10, .45], ...(cane ? { walkTip: (ph) => ss(.03, .28, ph) } : {}), travel: { from: [0, 0], to: [0, -1.75 * hf], yaw: PI } }, 24);
  // Waiting in a second attitude: the weight goes over, the hands find another place, stay there for a while and come back. Loops, home to home.
  const wait = (dur, pair, a, b, o) => clip(C, { dur, arms: [0, 1].map((i) => (pair && pair[i] ? [[0, 'home'], [a, 'home'], [a + 1.0 / dur, pair[i], S.homeArc || [.05, .03, .05]], [b, pair[i]], [b + 1.05 / dur, 'home', S.homeArc || [.05, .03, .05]], [1, 'home']] : null)), ...o }, 15);

  return {
    walk: clip(C, { dur: G.T, ...legs, slide: G.stride * k / G.T, plan: footfalls(D, G, walkFrom, walkSteps), arms: [[[0, 'go']], [[0, 'go']]], follow: 0, blink: [.4], ...tipGo, still: .5 }, 32),
    // Comes in, takes the room in on the way, lets the last step settle and arrives with the eyes.
    enter: clip(C, { dur: enterD, once: true, from: [{ x: tr, z: -3.15 * hf, yaw: to }, { x: -tr, z: -2.15 * hf, yaw: -to }], steps: [{ i: 0, x: tr, z: -1.15 * hf, yaw: to, t0: .02, t1: .02 + swingT }, { i: 1, ...sf[1], t0: .02 + h, t1: .02 + h + swingT }, { i: 0, ...sf[0], t0: .02 + 2.12 * h, t1: enterEnd }],
      auto: (ph) => ss(enterEnd + .75, enterEnd - .25, ph * enterD), move: (ph) => ss(enterEnd, .4, ph * enterD), arms: [0, 1].map(() => [[0, 'go'], [(enterEnd - .20) / enterD, 'go'], [Math.min(.97, (enterEnd + .85) / enterD), 'home', S.homeArc || [.04, .04, .04]], [1, 'home']]),
      gaze: [[0, 0, .04, 0], [.16, .38 * A, .02, .02], [.34, -.42 * A, .02, -.03], [.56, -.06, .02, 0], [.70, 0, 0, 0], [1, 0, 0, 0]], blink: [.27, .60], ...(cane ? { walkTip: (ph) => ss(enterEnd + .40, enterEnd - .10, ph * enterD) } : {}), travel: { from: [0, -2.4 * hf], to: [0, 0], yaw: 0 } }, 24),
    stand: clip(C, { dur: 8.2, pel: [[0, 0, 0, 0, 0, 0, 0], [.32, -.006, 0, .004, 0, .01, 0], [.52, -.030 * A, -.003, 0, 0, -.03 * A, -.028 * A], [.80, -.026 * A, -.003, .002, 0, -.03 * A, -.024 * A], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.18, .05, .01, .01], [.30, .07, 0, .015], [.46, -.12 * A, .03, -.02], [.64, -.12 * A, .02, -.02], [.80, 0, 0, 0], [1, 0, 0, 0]], blink: [.11, .41, .74] }, 16),
    stand2: wait(9.0, S.home2, .10, .74, { pel: [[0, 0, 0, 0, 0, 0, 0], [.20, .026 * A, -.003, 0, 0, .04 * A, .024 * A], [.66, .024 * A, -.003, .003, 0, .04 * A, .022 * A], [.92, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.14, 0, .10, 0], [.26, .10 * A, .02, .02], [.52, .13 * A, 0, .03], [.70, -.06, .02, -.01], [.86, 0, 0, 0], [1, 0, 0, 0]], blink: [.07, .33, .60, .88] }),
    stand3: wait(8.6, S.home3, .16, .70, { pel: [[0, 0, 0, 0, 0, 0, 0], [.30, -.020 * A, -.002, -.006, 0, -.05 * A, -.018 * A], [.72, -.018 * A, -.002, .004, 0, -.02, -.012 * A], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.34, -.02, -.04 * A, 0, -.02, -.04 * A, 0], [.62, .01, .02, 0, 0, .03 * A, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.20, -.30 * A, -.04, -.02], [.38, -.28 * A, -.08, -.03], [.54, .02, .05, 0], [.74, .06, 0, .02], [1, 0, 0, 0]], blink: [.17, .45, .57, .91] }),
    glance: clip(C, { dur: 7.4, gaze: [[0, 0, 0, 0], [.10, .34 * A, -.02, .03], [.27, .31 * A, .01, .04], [.38, -.07, .10, -.02], [.55, -.09, .09, -.05 * A], [.68, .02, -.03, 0], [.82, 0, 0, .02], [1, 0, 0, 0]], blink: [.08, .36, .70], face: [[0, 0, 0, 0], [.2, .0008, 0, 0], [.5, -.0006, -.02, 0], [.7, .0010, 0, 0], [1, 0, 0, 0]] }),
    // Up along the lamp to the ceiling, down to the table, and back to them.
    glance2: clip(C, { dur: 6.8, gaze: [[0, 0, 0, 0], [.12, -.20 * A, -.18, -.03], [.28, -.26 * A, -.22, -.05], [.42, -.08, .22, 0], [.58, .10 * A, .30, .02], [.74, .02, .02, 0], [1, 0, 0, 0]], blink: [.05, .37, .69, .73], face: [[0, 0, 0, 0], [.22, .0010, .02, 0], [.55, -.0005, -.02, 0], [1, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.26, -.02, -.02, 0, -.02, -.03, 0], [.56, .02, .02, 0, .02, .02, 0], [1, 0, 0, 0, 0, 0, 0]] }),
    stare: clip(C, stare(0), 13), stare2: clip(C, stare(0, 1), 13), nod: clip(C, nod(0), 22), nod2: clip(C, nod(0, 1), 22), refuse: clip(C, refuse(0), 22), hear: clip(C, hear(0), 15), hear2: clip(C, hear(0, 1), 16),
    // The door is behind the players, a little to his right: past them, listening; back; and once more, quickly.
    checkDoor: clip(C, { dur: 3.0 * q, once: true, pel: [[0, 0, 0, 0, 0, 0, 0], [.22, -.024 * A, 0, 0, 0, -.06, .018], [.40, -.026 * A, 0, .004, .01, -.07, .020], [.66, -.008, 0, 0, 0, -.02, .005], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.20, .02, -.07, 0, .02, -.10, .02], [.40, .03, -.08, 0, .03, -.12, .03], [.62, 0, -.02, 0, 0, -.03, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.13, -.40, -.05, -.03], [.38, -.41, -.04, -.09], [.55, .02, .06, 0], [.67, -.34, -.04, 0], [.76, -.34, -.04, 0], [.92, 0, 0, 0], [1, 0, 0, 0]], follow: .10, blink: [.08, .50, .86], face: [[0, 0, 0, 0], [.22, .0008, 0, 0], [.42, -.0004, -.03, 0], [1, 0, 0, 0]] }),
    // Only the eyes go, then half the body; whatever it was, it was nothing.
    checkDoor2: clip(C, { dur: 2.7 * q, once: true, eyes: [[0, 0, 0, 0], [.08, -.36, -.04, 0], [.58, -.44, -.04, 0], [.68, 0, 0, 0], [1, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.20, -.05, .02, 0], [.38, -.46, -.03, .05], [.56, -.48, -.03, .06], [.76, 0, .02, 0], [1, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.22, 0, 0, 0, 0, -.02, 0], [.42, 0, -.12, 0, 0, -.16, 0], [.58, 0, -.12, 0, 0, -.16, 0], [.90, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], face: [[0, 0, 0, 0], [.12, .0010, 0, 0], [.5, .0002, -.03, 0], [1, 0, 0, 0]], follow: .12, blink: [.64, .90] }),
    lean: clip(C, { dur: 2.0 * q, once: true, blink: [.22, .84], lead: [[0, 'home'], [.02, 'home'], [.60, S.press, [.04, .06, .03]], [1, S.press]], off: [[0, 'home'], [.52, offT || S.press, [.05, .05, .02]], [1, offT || S.press]], ...(cane ? { tip: [[0, ...S.tip], [.46, ...side], [1, ...side]] } : {}),
      pel: [[0, 0, 0, 0, 0, 0, 0], [.10, 0, 0, -.008, .02, 0, 0], [.66, 0, -.030, -.080, .34, 0, 0], [.84, 0, -.034, -.074, .32, 0, 0], [1, 0, -.032, -.076, .33, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.66, .13, 0, 0, .12, 0, 0], [1, .11, 0, 0, .10, 0, 0]], gaze: [[0, 0, 0, 0], [.18, 0, .20, 0], [.45, 0, .16, 0], [.74, 0, -.04, .02], [1, 0, -.03, .01]] }, 22),
    leaning: clip(C, { dur: 7.0, still: .7, lead: [[0, S.press]], off: [[0, offT || S.press]], ...tipS, pel: [[0, 0, -.032, -.076, .33, 0, 0], [.5, .012 * A, -.034, -.072, .33, .02, .012], [1, 0, -.032, -.076, .33, 0, 0]], tor: [[0, .11, 0, 0, .10, 0, 0], [.5, .12, .03, 0, .10, .02, 0], [1, .11, 0, 0, .10, 0, 0]], gaze: [[0, 0, -.03, .01], [.28, .06, -.02, .03], [.46, -.05, .16, 0], [.58, -.05, .14, 0], [.74, 0, -.04, 0], [1, 0, -.03, .01]], blink: [.44, .71] }, 15),
    leaning2: clip(C, { dur: 6.2, still: .7, lead: [[0, S.press]], off: [[0, offT || S.press]], ...tipS, pel: [[0, 0, -.032, -.076, .33, 0, 0], [.40, -.014 * A, -.034, -.074, .33, -.03, -.014], [.75, 0, -.036, -.070, .35, 0, 0], [1, 0, -.032, -.076, .33, 0, 0]], tor: [[0, .11, 0, 0, .10, 0, 0], [.4, .11, -.03, 0, .10, -.03, 0], [.75, .13, 0, 0, .11, 0, 0], [1, .11, 0, 0, .10, 0, 0]], gaze: [[0, 0, -.03, .01], [.20, -.10, -.02, -.03], [.40, -.12, 0, -.05], [.56, .10, 0, .03], [.80, 0, -.05, 0], [1, 0, -.03, .01]], blink: [.17, .50, .88], nod: (t) => .03 * A * bell(t - 4.4, .16) }, 15),
    slidePhoto: clip(C, slide(0), 24), slidePhoto2: clip(C, slide(0, 1), 24), slidePhoto3: clip(C, slide(0, 2), 24),
    point: pointAt(POINT.left), pointRight: pointAt(POINT.right), pointAhead: pointAt(POINT.ahead), point2: pointAt(POINT.left, 1), pointRight2: pointAt(POINT.right, 1), pointAhead2: pointAt(POINT.ahead, 1), point3: pointAt(POINT.left, 2), pointRight3: pointAt(POINT.right, 2), pointAhead3: pointAt(POINT.ahead, 2),
    tap: clip(C, tap(0), 26), drum: clip(C, drum(0), 26), speak: clip(C, talk(0), 20), speak2: clip(C, talk(0, 1), 20), speak3: clip(C, talk(0, 2), 20),
    // Feels for the chair, lowers with the weight over the feet, then lets go into the seat and tidies the feet.
    sit: clip(C, { dur: 2.3 * q, once: true, seat: sitZ, from: sf, steps: [{ i: 0, ...tf[0], t0: 1.44 * q, t1: 1.76 * q, lift: .022 }, { i: 1, ...tf[1], t0: 1.70 * q, t1: 2.04 * q, lift: .022 }], arms: [0, 1].map((i) => [[0, 'home', null, 0], [.26, cane && i ? 'caneSide' : 'loose', [.05, .02, .02]], [.48, cane && i ? 'caneSide' : 'loose'], [.92, 'home', [.04, .02, .02], 1], [1, 'home', null, 1]]), ...(cane ? { tip: tipSit } : {}),
      pel: [[0, 0, 0, 0, 0, 0, 0], [.34, 0, 0, 0, .30, 0, 0], [.60, 0, 0, 0, .16, 0, 0], [.75, 0, -.006, 0, .02, 0, 0], [.90, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.12, 0, sg * .10, 0, .04, sg * .10, 0], [.38, .20, 0, 0, .10, 0, 0], [.70, .10, 0, 0, .06, 0, 0], [.92, 0, 0, 0, -.01, 0, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.12, sg * .50, .36, 0], [.30, sg * .10, .22, 0], [.55, 0, .12, 0], [.80, 0, 0, 0], [1, 0, 0, 0]], blink: [.08, .60] }, 22),
    seated: clip(C, { dur: 8.4, sat: 1, tor: [[0, 0, 0, 0, 0, 0, 0], [.35, .01, .02, 0, 0, .02, 0], [.55, -.02, -.03 * A, .02, .01, -.03 * A, .01], [.80, -.01, -.03 * A, .02, .01, -.02 * A, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.16, .05, .02, .01], [.30, .08, .02, .02], [.44, -.16 * A, .05, -.03], [.60, -.14 * A, .04, -.03], [.76, 0, 0, 0], [1, 0, 0, 0]], blink: [.14, .42, .73] }, 15),
    // Leans in over the knees to have a closer look at them, and back.
    seated2Seated: clip(C, { dur: 7.8, sat: 1, tor: [[0, 0, 0, 0, 0, 0, 0], [.26, .07, 0, 0, .05, 0, 0], [.56, .08, .02, 0, .05, .02, 0], [.82, -.01, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.16, .04, .08, .02], [.32, .02, -.03, .05 * A], [.54, -.08 * A, -.02, .03], [.72, 0, .04, 0], [1, 0, 0, 0]], blink: [.20, .49, .76], face: [[0, 0, 0, 0], [.4, -.0006, -.04, 0], [.8, .0004, 0, 0], [1, 0, 0, 0]] }, 15),
    slidePhotoSeated: clip(C, slide(1), 24), slidePhoto2Seated: clip(C, slide(1, 1), 24), tapSeated: clip(C, tap(1), 26), drumSeated: clip(C, drum(1), 26), speakSeated: clip(C, talk(1), 20), speak2Seated: clip(C, talk(1, 1), 20), stareSeated: clip(C, stare(1), 13), stare2Seated: clip(C, stare(1, 1), 13), nodSeated: clip(C, nod(1), 22), nod2Seated: clip(C, nod(1, 1), 22), hearSeated: clip(C, hear(1), 15),
    // Hands and weight first, then up over the feet; straightens only once standing.
    standUp: clip(C, { dur: 2.0 * q, once: true, seat: riseZ, from: tf, steps: [{ i: 1, ...sf[1], t0: .04 * q, t1: .34 * q, lift: .022 }, { i: 0, ...sf[0], t0: .27 * q, t1: .58 * q, lift: .022 }], arms: [0, 1].map((i) => [[0, 'home', null, 1], [.20, cane && i ? 'caneSeat' : 'thigh', [.03, .03, .02]], [.34, cane && i ? 'caneSeat' : 'thigh'], [.66, cane && i ? 'caneSide' : 'loose', [.03, 0, 0]], [1, 'home', [.05, .03, .04], 0]]), ...(cane ? { tip: [[0, ...S.tipSeat], [.56, ...S.tipSeat], [.80, ...side], [1, ...S.tip]] } : {}),
      pel: [[0, 0, 0, 0, 0, 0, 0], [.28, 0, 0, 0, .28, 0, 0], [.50, 0, 0, 0, .24, 0, 0], [.82, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]], tor: [[0, 0, 0, 0, 0, 0, 0], [.28, .22, 0, 0, .12, 0, 0], [.52, .16, 0, 0, .08, 0, 0], [.90, -.01, 0, 0, -.01, 0, 0], [1, 0, 0, 0, 0, 0, 0]], gaze: [[0, 0, 0, 0], [.24, 0, .24, 0], [.50, 0, .14, 0], [.78, 0, 0, 0], [1, 0, 0, 0]], blink: [.20, .74] }, 22),
    turnAway: turnOff(0), turnAway2: turnOff(1), turnBack: turnOn(0), turnBack2: turnOn(1),
    away: clip(C, { dur: 7.0, ...legs, move: () => 0, from: away, gaze: [[0, AWAY, .02, 0], [.30, AWAY + .10, .10, .03], [.55, AWAY - .28 * A, .06, -.03], [.80, AWAY - .10, .02, 0], [1, AWAY, .02, 0]], blink: [.3], travel: { from: [0, 0], to: [0, 0], yaw: AWAY } }, 13),
    // Speaks to the wall, one look back over the shoulder.
    away2: clip(C, { dur: 6.4, ...legs, move: () => 0, from: away, gaze: [[0, AWAY, .02, 0], [.20, AWAY, .16, -.02], [.38, AWAY - .95, .05, 0], [.56, AWAY - 1.00, .03, -.03], [.74, AWAY, .06, 0], [1, AWAY, .02, 0]], blink: [.30, .66], travel: { from: [0, 0], to: [0, 0], yaw: AWAY } }, 14),
    pace: pace(1), pace2: pace(-1), leave: goOut(0), leave2: goOut(1),
  };
}
const frameQ = (y, z) => { const Y = y.clone().normalize(), Z = z.clone().addScaledVector(Y, -z.dot(Y)).normalize(); return Qi().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3().crossVectors(Y, Z), Y, Z)); };

/** Hands meeting in front of the body for a small job: both start at once, work from a to b (live) and go home again. Nothing waits. */
const small = (dur, lead, off, o, a = .32, b = .68) => ({ dur, once: true, lead: [[0, 'home'], [a, lead, [.03, .02, .04]], [b, lead], [1, 'home', [.04, .02, .03]]], off: off ? [[0, 'home'], [a - .03, off, [.03, .02, .04]], [b + .02, off], [1, 'home', [.04, .02, .03]]] : null, ...o });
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
    home2: ['claspUnder', 'clasp'], home3: ['pocket', 'pocket'], free: ['pocket', null], think: 'chin', talk2: ['open', 'offer'], talk3: ['chop', 'weigh'], aim: [.915, .020], // free = where the other hand waits while one points; aim = how long and how high the pointing arm is
    G: { stride: 1.38, T: 1.10, track: .072, toeOut: .13, lift: .056, push: .82, strike: .34, heel: .29, yaw: .09, chest: .10, roll: .040, shift: .008, lean: .030, arm: .36, sling: .020, fling: .030, sway: .020 },
  },
  elegant: {
    stand: { x: .020, z: 0, h: .993, ry: .10, rz: .034, feet: [[.052, -.030, .20], [-.074, .052, -.30]] }, seat: { rx: -.03, sp: [-.02, -.02], feet: [[.052, .075, .16], [-.040, .100, .10]] },
    post: [-.020, -.030, -.03], brood: -.045, breath: 5.2, alive: .40, amp: .60, tempo: 1.14, face: [.0006, -.04], calm: true, lead: 1, home: ['claspUnder', 'clasp'], lap: ['lapUnder', 'lap'], go: ['hang', 'hang'], pace: ['behindUnder', 'behind'], stash: 'inside', press: 'tips', talk: ['offer', 'clasp'],
    home2: ['behindUnder', 'behind'], home3: ['hang', 'hang'], free: ['hang', 'hang'], think: 'chin', talk2: ['weigh', 'open'], talk3: ['offer', 'still'], aim: [.860, -.020],
    G: { stride: 1.24, T: 1.09, track: .036, toeOut: .06, lift: .052, push: .84, strike: .33, heel: .28, yaw: .125, chest: .075, roll: .052, shift: .006, lean: .006, arm: .26, sling: 0, fling: .070, sway: .034 },
  },
  heavy: {
    stand: { x: .010, z: 0, h: .984, ry: .03, rz: .014, feet: [[.172, -.010, .30], [-.176, .020, -.34]] }, seat: { rx: -.20, sp: [.12, .10], feet: [[.215, .080, .34], [-.220, .060, -.36]] },
    post: [.030, .050, .12], brood: .050, breath: 3.4, alive: 1.0, amp: .80, tempo: 1.12, face: [-.0012, -.10], shrug: .03, out: .045, lead: 1, home: ['loose', 'loose'], lap: ['thigh', 'thigh'], go: ['loose', 'loose'], pace: ['loose', 'loose'], stash: 'pocket', press: 'fists', talk: ['chop', 'offer'], homeArc: [.03, 0, .03],
    home2: ['hip', 'hip'], home3: ['claspUnder', 'clasp'], free: [null, null], think: 'face', talk2: ['open', 'chop'], talk3: ['chop', 'still'], aim: [.930, .000],
    G: { stride: 1.30, T: 1.18, track: .128, toeOut: .24, lift: .050, push: .70, strike: .27, heel: .29, yaw: .07, chest: .13, roll: .062, shift: .022, lean: .045, arm: .27, sling: .055, fling: .018, sway: .016 },
  },
  tough: {
    stand: { x: .034, z: .004, h: .986, ry: .14, rz: .060, feet: [[.080, -.020, .10], [-.150, .050, -.42]] }, seat: { rx: -.10, sp: [.18, .06], feet: [[.150, .085, .26], [-.165, .005, -.30]] },
    post: [.018, .010, .04], brood: .030, breath: 3.8, alive: .95, amp: 1.0, tempo: .94, face: [-.0006, -.10], lead: 1, home: ['crossUnder', 'cross'], lap: ['thigh', 'rest'], go: ['loose', 'loose'], pace: ['loose', 'loose'], stash: 'pocket', press: 'fists', talk: ['chop', 'offer'], homeArc: [.05, .02, .10],
    home2: ['hip', 'loose'], home3: ['loose', 'pocket'], free: ['loose', 'loose'], think: 'chin', talk2: ['open', 'weigh'], talk3: ['chop', 'still'], aim: [.935, .025],
    G: { stride: 1.32, T: 1.00, track: .062, toeOut: .12, lift: .056, push: .86, strike: .34, heel: .26, yaw: .10, chest: .105, roll: .048, shift: .014, lean: .050, arm: .34, sling: .040, fling: .020, sway: .012 },
  },
  nerd: {
    stand: { x: .006, z: -.004, h: .986, ry: -.05, rz: .012, feet: [[.066, .010, -.06], [-.074, -.012, .02]] }, seat: { z: .10, rx: .06, sp: [.16, .12], feet: [[.075, .010, -.10], [-.070, -.050, .08]] },
    post: [.055, .110, .24], brood: .020, breath: 2.7, alive: 1.7, amp: 1.25, tempo: .84, face: [.0010, .15], shrug: .07, lead: 1, home: ['straps', 'straps'], lap: ['lapUnder', 'lap'], go: ['straps', 'hang'], pace: ['straps', 'loose'], stash: 'pocket', press: 'tips', talk: ['offer', 'offer'], homeArc: [.04, .02, .06],
    home2: ['straps', 'hang'], home3: ['claspUnder', 'clasp'], free: [null, null], think: 'chin', talk2: ['open', 'chop'], talk3: ['weigh', 'open'], aim: [.945, .050],
    G: { stride: 1.17, T: .92, track: .052, toeOut: .02, lift: .060, push: .80, strike: .30, heel: .24, yaw: .07, chest: .05, roll: .034, shift: .010, lean: .050, arm: .24, sling: .010, fling: .020, sway: .010 },
  },
  elder: {
    stand: { x: 0, z: -.010, h: .968, ry: 0, rz: .008, feet: [[.108, -.020, .22], [-.112, -.006, -.26]] }, seat: { rx: -.06, sp: [.16, .16], feet: [[.120, .060, .16], [-.110, .035, -.12]] },
    post: [.130, .175, .26], brood: .110, breath: 4.9, alive: .50, amp: .55, tempo: 1.36, face: [-.0010, -.06], calm: true, lead: 0, home: ['caneOver', 'caneHome'], lap: ['thigh', 'caneSeat'], go: ['hang', 'cane'], pace: ['behindUnder', 'cane'], stash: 'inside', press: 'table', talk: ['offer', 'chop'], tip: [0, 0, .195], tipSeat: [-.285, 0, -.055],
    home2: ['behindUnder', null], home3: ['hang', null], free: [null, null], think: 'chin', talk2: ['weigh', 'offer'], talk3: ['chop', 'still'], aim: [.880, .010],
    G: { stride: .90, T: 1.40, track: .076, toeOut: .16, lift: .036, push: .48, strike: .17, heel: .32, yaw: .05, chest: .04, roll: .036, shift: .014, lean: .030, arm: .16, sling: .012, fling: .022, sway: .022 },
  },
};

/** What only this one does. */
const rest6 = [0, 0, 0, 0, 0, 0, 0], end6 = [1, 0, 0, 0, 0, 0, 0];
const OWN = {
  executive: (C) => ({
    // Two fingers to the knot of the tie, a short settle, chin up out of the collar.
    fidget: clip(C, small(2.3, 'tie', null, { live: [(ph) => { const w = during(.34, .68, ph), b = Math.sin(TAU * ph * 4); return [.05 * b * w, .06 * b * w, 0, .004 * b * w, .006 * b * w, 0]; }], gaze: [[0, 0, 0, 0], [.26, .06, -.05, .02], [.46, -.10, -.09, -.06], [.62, .08, -.08, .05], [.84, 0, 0, 0], [1, 0, 0, 0]], blink: [.18, .72] }, .36, .66), 22),
    // Closes the button of the jacket and lets the hand run down the front once.
    fidget2: clip(C, { ...small(2.6, 'button', null, {}), lead: [[0, 'home'], [.32, 'button', [.03, .02, .05]], [.46, 'button'], [.58, 'smooth', [0, .01, .02]], [.72, { ...C.poses.smooth, p: add(C.poses.smooth.p, [0, -.085, .012]) }], [1, 'home', [.05, .01, .04]]], live: [(ph) => { const a = tug(ph, .39, .03); return [.18 * a, .10 * a, .20 * a, -.006 * a, 0, 0]; }], gaze: [[0, 0, 0, 0], [.22, .02, .36, 0], [.44, .02, .34, 0], [.60, 0, -.02, .02], [1, 0, 0, 0]], tor: [rest6, [.40, .015, 0, 0, .02, 0, 0], [.66, -.02, 0, 0, -.03, 0, 0], end6], blink: [.16, .58] }, 22),
    // One cuff, then a look at the watch: long enough to be noticed.
    cuffs: clip(C, small(2.8, 'onCuff', 'offCuff', { live: [(ph) => { const a = tug(ph, .40, .035) + .7 * tug(ph, .50, .035); return [.1 * a, .1 * a, 0, .020 * a, 0, 0]; }, (ph) => { const w = during(.52, .74, ph); return [0, 0, 0, 0, .030 * w, 0]; }], gaze: [[0, 0, 0, 0], [.24, .12, .46, .02], [.52, .12, .44, .02], [.62, .12, .48, -.03], [.80, 0, -.02, 0], [1, 0, 0, 0]], blink: [.15, .72], tor: [rest6, [.32, .03, .05, 0, .02, .04, 0], [.68, .03, .05, 0, .02, .04, 0], end6] }, .33, .67), 22),
  }),
  elegant: (C) => ({
    // Something on the sleeve. It is gone after one stroke.
    fidget: clip(C, small(2.8, 'onCuff', 'offCuff', { live: [(ph) => { const s = ss(.40, .56, ph) * ss(.76, .68, ph); return [-.25 * s, -.15 * s, 0, -.050 * s, .012 * Math.sin(PI * s), 0]; }], gaze: [[0, 0, 0, 0], [.24, .14, .40, .03], [.54, .16, .38, .03], [.68, 0, -.02, 0], [1, 0, 0, 0]], blink: [.60], tor: [rest6, [.34, 0, .05, 0, 0, .04, 0], [.68, 0, .05, 0, 0, .04, 0], end6] }, .34, .66), 22),
    // The back of two fingers along the hair above the temple, although nothing is out of place.
    fidget2: clip(C, small(2.9, 'hair', null, { live: [(ph) => { const s = ss(.36, .62, ph); return [.05 * s, .10 * s, 0, .004 * s, -.012 * s, -.042 * s]; }], gaze: [[0, 0, 0, 0], [.26, .10, .04, -.05], [.56, .16, .03, -.07], [.76, 0, 0, -.01], [1, 0, 0, 0]], blink: [.34, .74] }, .36, .64), 22),
    // Draws the glove tight, finger by finger, without hurry, and looks up before the last one.
    gloves: clip(C, small(3.6, 'onCuff', 'offCuff', { live: [(ph) => { const a = tug(ph, .34, .026) + tug(ph, .45, .026) + tug(ph, .56, .026) + tug(ph, .67, .026), step = ss(.38, .42, ph) + ss(.49, .53, ph) + ss(.60, .64, ph); return [.22 * a, .22 * a, .1 * a, (.030 * a - .034) * ss(.10, .30, ph) * ss(.95, .74, ph), -.004 * step * ss(.95, .74, ph), (.010 * step - .016) * ss(.10, .30, ph) * ss(.95, .74, ph)]; }, (ph) => { const a = tug(ph, .34, .026) + tug(ph, .45, .026) + tug(ph, .56, .026) + tug(ph, .67, .026); return [-.10 * a, -.10 * a, 0, .004 * a, 0, 0]; }], gaze: [[0, 0, 0, 0], [.20, .12, .42, .03], [.48, .10, .40, .02], [.60, 0, 0, -.03], [.78, 0, -.02, -.02], [1, 0, 0, 0]], blink: [.16, .54] }, .28, .72), 22),
  }),
  heavy: (C) => ({
    // Fingers through the beard, along the jaw.
    fidget: clip(C, small(2.5, { ...C.poses.face, p: add(C.poses.face.p, [.012, -.030, .014]) }, null, { live: [(ph) => { const w = during(.34, .70, ph), b = Math.sin(TAU * ph * 5); return [.22 * b * w, .20 * b * w, 0, .010 * w * Math.sin(TAU * ph * 3), .011 * b * w, 0]; }], gaze: [[0, 0, 0, 0], [.28, .14, .06, .06], [.52, -.16, .05, .08], [.78, 0, 0, 0], [1, 0, 0, 0]], blink: [.26, .72] }, .35, .68), 22),
    // A hand to the back of the neck, and the neck pushed against it.
    fidget2: clip(C, small(2.9, 'nape', null, { live: [(ph) => { const w = during(.36, .68, ph), b = Math.sin(TAU * ph * 5); return [.14 * b * w, .14 * b * w, 0, 0, .008 * b * w, 0]; }], gaze: [[0, 0, 0, 0], [.32, .06, .20, .06], [.50, -.10, .10, .16], [.66, -.14, -.08, .10], [.86, 0, 0, 0], [1, 0, 0, 0]], blink: [.42, .80] }, .37, .67), 22),
    // Fist into the palm, a roll of the neck to either side.
    knuckles: clip(C, small(3.1, 'offFist', 'onFist', { live: [(ph) => { const a = tug(ph, .37, .035) + tug(ph, .60, .035); return [.10 * a, .10 * a, 0, -.012 * a, 0, .010 * a]; }, (ph) => { const a = tug(ph, .37, .035) + tug(ph, .60, .035); return [.30 * a, .30 * a, .2 * a, 0, 0, -.008 * a]; }], shrug: (ph) => .05 * (tug(ph, .37) + tug(ph, .60)), gaze: [[0, 0, 0, 0], [.22, 0, .12, 0], [.38, .10, .10, .30], [.50, 0, .16, .04], [.62, -.12, .08, -.32], [.80, 0, 0, 0], [1, 0, 0, 0]], blink: [.40, .76] }, .31, .68), 22),
  }),
  tough: (C) => ({
    // Works the taped knuckles with the other hand.
    fidget: clip(C, small(2.4, 'offFist', 'onFist', { live: [(ph) => { const w = during(.32, .70, ph), b = Math.sin(TAU * ph * 4); return [.10 * b * w, .10 * b * w, 0, .004 * b * w, 0, 0]; }, (ph) => { const w = during(.32, .70, ph), b = Math.sin(TAU * ph * 4); return [.12 * b * w, .12 * b * w, .2 * b * w, .008 * b * w, .006 * Math.cos(TAU * ph * 4) * w, 0]; }], pel: [rest6, [.36, -.040, -.004, 0, 0, -.09, -.065], [.72, -.040, -.004, 0, 0, -.09, -.065], end6], gaze: [[0, 0, 0, 0], [.26, 0, .34, .04], [.50, 0, .32, .05], [.64, -.10, .02, -.04], [.84, 0, 0, 0], [1, 0, 0, 0]], blink: [.20, .58] }, .34, .67), 22),
    // Throws the hair out of the eyes and lets the shoulder fall with it.
    fidget2: clip(C, small(2.3, 'hair', null, { live: [(ph) => { const s = ss(.36, .62, ph); return [-.10 * s, -.10 * s, 0, .010 * s, .016 * Math.sin(PI * s), -.070 * s]; }], shrug: (ph) => .03 * bell(ph - .45, .14), gaze: [[0, 0, 0, 0], [.28, .10, .12, .08], [.52, -.06, -.06, -.08], [.70, 0, 0, 0], [1, 0, 0, 0]], blink: [.38, .74] }, .35, .64), 22),
    // The back of one finger down the scar, as if to check it is still there.
    scar: clip(C, small(2.8, 'face', null, { live: [(ph) => { const s = ss(.34, .64, ph), w = ss(.05, .32, ph) * ss(.96, .72, ph); return [-.05 * w, .15 * w, 0, .004 * s * w, (.030 - .062 * s) * w, -.008 * s * w]; }], gaze: [[0, 0, 0, 0], [.26, .20, .10, -.05], [.56, .26, .14, -.07], [.74, 0, .01, 0], [1, 0, 0, 0]], blink: [.31, .70] }, .34, .67), 22),
  }),
  nerd: (C) => {
    // Every time a hand is on the glasses the clip is solved from the grip (glassGrips): the gXxx poses are measured from the metal. `held` says from when to when the hand carries them; it changes only while the hand
    // sits still on the glasses in their place on nose and ears, so neither taking them off nor putting them back has a seam.
    const squint = (a, b) => (ph) => .15 * ss(a, a + .05, ph) * ss(b + .03, b, ph), lead = 1, circle = (a, b, n, r = .0085) => (ph) => { const w = ss(a, a + .05, ph) * ss(b, b - .05, ph), t = TAU * n * (ph - a) / (b - a); return [r * w * Math.cos(t), r * .85 * w * Math.sin(t)]; };
    const rubA = circle(.385, .625, 3), rubB = circle(.32, .47, 2);
    return {
      // They have slid down again. One straight finger under the bridge, the head comes up to meet it; then he changes foot.
      fidget: clip(C, { dur: 2.3, once: true, lead: [[0, 'home'], [.03, 'home'], [.26, 'gNear', [.03, 0, .05]], [.33, 'gPush'], [.50, 'gPush'], [.58, 'gNear'], [.96, 'home', [.04, -.01, .05]], [1, 'home']], glasses: (ph) => ({ slip: ss(.02, .22, ph) * ss(.47, .35, ph) }),
        pel: [rest6, [.24, .022, -.003, 0, 0, .04, .030], [.56, .020, -.003, 0, 0, .04, .026], [.80, -.018, -.003, .004, 0, -.04, -.028], end6], gaze: [[0, 0, 0, 0], [.16, -.04, .14, 0], [.30, 0, .10, 0], [.47, 0, -.02, 0], [.62, .30, .03, .04], [.76, .02, .02, 0], [1, 0, 0, 0]], blink: [.10, .40, .64, .86], shrug: (ph) => .04 * bell(ph - .66, .14), face: [rest6.slice(0, 4), [.30, .0012, .02, 0], [.44, -.0008, -.04, 0], [.70, .0006, 0, 0], end6.slice(0, 4)] }, 26),
      // Thumb and index at the hinge: lifts the frame a hair, tries it left and right until it sits level, lets go.
      adjustGlasses: clip(C, { dur: 2.6, once: true, lead: [[0, 'home'], [.02, 'home'], [.24, 'gOpen', [.05, 0, .06]], [.31, 'gPinch'], [.68, 'gPinch'], [.74, 'gOpen'], [.98, 'home', [.05, 0, .05]], [1, 'home']],
        glasses: (ph) => { const w = ss(.32, .42, ph) * ss(.66, .56, ph), t = Math.sin(TAU * (ph - .32) / .17); return { nudge: [.0006 * t * w, .0030 * w, .0022 * w, -.030 * w, .012 * t * w, .034 * t * w] }; }, gaze: [[0, 0, 0, 0], [.24, .04, .06, .03], [.40, 0, -.02, .05], [.56, 0, 0, -.02], [.74, .02, 0, 0], [1, 0, 0, 0]], squint: squint(.30, .60), face: [rest6.slice(0, 4), [.34, -.0010, -.06, 0], [.60, .0010, .02, 0], end6.slice(0, 4)], blink: [.18, .68, .73] }, 26),
      // Takes them off by the arm, breathes on a lens, rubs it between thumb and finger, looks up at a blurred room and puts them back on nose and ears.
      polishGlasses: clip(C, { dur: 4.5, once: true, lead: [[0, 'home'], [.01, 'home'], [.120, 'gOpen', [.05, 0, .06]], [.152, 'gPinch'], [.180, 'gPinch'], [.255, 'gOff'], [.360, 'gHeld', [.02, 0, .03]], [.640, 'gHeld'], [.735, 'gOff', [.02, 0, .04]], [.800, 'gPinch'], [.835, 'gPinch'], [.865, 'gOpen'], [.99, 'home', [.05, 0, .05]], [1, 'home']],
        off: [[0, 'home'], [.20, 'home'], [.385, 'gWipe', [.03, -.03, .03]], [.630, 'gWipe'], [.85, 'home', [.05, -.02, .04]], [1, 'home']], glasses: (ph) => ({ held: ph > .165 && ph < .818 ? lead : null, rub: rubA(ph) }), tor: [rest6, [.36, .05, 0, 0, .06, 0, 0], [.62, .05, 0, 0, .06, 0, 0], [.80, .01, 0, 0, 0, 0, 0], end6],
        gaze: [[0, 0, 0, 0], [.10, .03, .04, 0], [.18, 0, .06, 0], [.27, 0, .16, 0], [.36, 0, .46, .02], [.52, .02, .42, .02], [.60, .03, .04, .05], [.67, -.04, .02, -.02], [.74, 0, .10, 0], [.82, 0, .02, 0], [1, 0, 0, 0]], face: [rest6.slice(0, 4), [.24, -.0012, -.08, 0], [.34, -.0010, -.06, .02], [.375, -.0006, -.02, .075], [.42, -.0012, -.08, .01], [.60, -.0016, -.10, 0], [.80, -.0008, -.05, 0], [.90, .0010, .02, 0], end6.slice(0, 4)], squint: squint(.23, .79), blink: [.150, .245, .565, .605, .845, .885] }, 26),
      // The same, but he does not trust it: holds them up against the lamp and looks through before they go back.
      polishGlasses2: clip(C, { dur: 4.8, once: true, lead: [[0, 'home'], [.01, 'home'], [.112, 'gOpen', [.05, 0, .06]], [.142, 'gPinch'], [.170, 'gPinch'], [.235, 'gOff'], [.320, 'gHeld', [.02, 0, .03]], [.480, 'gHeld'], [.580, 'gLight', [.02, 0, .02]], [.690, 'gLight'], [.760, 'gOff'], [.815, 'gPinch'], [.848, 'gPinch'], [.876, 'gOpen'], [.99, 'home', [.05, 0, .05]], [1, 'home']],
        off: [[0, 'home'], [.15, 'home'], [.325, 'gWipe', [.03, -.03, .03]], [.470, 'gWipe'], [.68, 'home', [.05, -.03, .04]], [1, 'home']], glasses: (ph) => ({ held: ph > .155 && ph < .832 ? lead : null, rub: rubB(ph) }), tor: [rest6, [.32, .04, 0, 0, .05, 0, 0], [.48, .04, 0, 0, .05, 0, 0], [.60, -.03, 0, 0, -.03, 0, 0], [.76, 0, 0, 0, 0, 0, 0], end6],
        gaze: [[0, 0, 0, 0], [.16, 0, .05, 0], [.32, 0, .44, .02], [.46, .02, .42, .02], [.59, -.02, -.14, .05], [.68, .02, -.14, -.03], [.76, 0, .04, 0], [1, 0, 0, 0]], face: [rest6.slice(0, 4), [.23, -.0012, -.08, 0], [.50, -.0014, -.10, 0], [.62, .0006, -.04, .02], [.80, -.0006, -.02, 0], [.92, .0010, .02, 0], end6.slice(0, 4)], squint: squint(.21, .80), blink: [.140, .270, .530, .720, .858, .895] }, 26),
    };
  },
  elder: (C) => ({
    // Nothing moves but the upper hand, shifting its grip on the lower one.
    fidget: clip(C, { dur: 3.0, once: true, still: .4, live: [(ph) => { const w = during(.10, .84, ph); return [-.28 * w * Math.max(0, Math.sin(TAU * ph * 3)), -.24 * w * Math.max(0, Math.sin(TAU * ph * 3 - .7)), 0, 0, .004 * w, 0]; }], gaze: [[0, 0, 0, 0], [.30, -.05, .04, -.04], [.70, .04, .02, .05], [1, 0, 0, 0]], blink: [.52] }, 18),
    // The free hand to the scarf: pulls it closer at the throat.
    fidget2: clip(C, small(3.3, 'tie', null, { still: .5, live: [(ph) => { const a = tug(ph, .44, .05) + .6 * tug(ph, .57, .04); return [.12 * a, .12 * a, .1 * a, 0, -.010 * a, 0]; }], gaze: [[0, 0, 0, 0], [.30, .04, .12, .03], [.56, 0, .02, -.02], [1, 0, 0, 0]], blink: [.36, .78] }, .34, .66), 20),
    // Lifts the cane a hand's breadth and sets it down. Then once more.
    caneTap: clip(C, { dur: 2.4, once: true, still: .4, tip: [[0, ...C.S.tip], [.06, ...C.S.tip], [.30, 0, .058, .200], [.38, 0, .058, .200], [.44, ...C.S.tip], [.54, ...C.S.tip], [.68, 0, .040, .198], [.72, 0, .040, .198], [.77, ...C.S.tip], [1, ...C.S.tip]], live: ((f) => [f, f])((ph) => { const y = .058 * ss(.06, .30, ph) * ss(.44, .38, ph) + .040 * ss(.54, .68, ph) * ss(.77, .72, ph); return [0, 0, 0, 0, y, 0]; }), gaze: [[0, 0, 0, 0], [.28, 0, -.03, 0], [.46, 0, .03, 0], [.76, 0, .01, .03], [1, 0, 0, 0]], blink: [.45] }, 26),
  }),
};

/**
 * Other ways of doing the same thing. Same beginning, same end (home to home), same job; look, photo and side work alike, so any of them may be played where the first name is written.
 * An entry of an act carries the ones this client has as `alts`.
 */
export const VARIANTS = {
  stand: ['stand2', 'stand3'], glance: ['glance2', 'stand3'], checkDoor: ['checkDoor2'], stare: ['stare2'], stareSeated: ['stare2Seated'], seated: ['seated2Seated'], nod: ['nod2'], nodSeated: ['nod2Seated'], hear: ['hear2'], leaning: ['leaning2'],
  speak: ['speak2', 'speak3'], speakSeated: ['speak2Seated'], tap: ['drum'], tapSeated: ['drumSeated'], slidePhoto: ['slidePhoto2', 'slidePhoto3'], slidePhotoSeated: ['slidePhoto2Seated'],
  point: ['point2', 'point3'], pointRight: ['pointRight2', 'pointRight3'], pointAhead: ['pointAhead2', 'pointAhead3'], turnAway: ['turnAway2'], away: ['away2'], turnBack: ['turnBack2'], pace: ['pace2'], leave: ['leave2'], fidget: ['fidget2', 'adjustGlasses'], polishGlasses: ['polishGlasses2'],
};

/** The engine, handed to entry-clips-a.js and entry-clips-b.js, which must not import this file. */
const K = {
  THREE, PAL, Builder, ring, mix, rng, SPACE, POINT, PHOTO, PI, TAU, HALF, clamp, lerp, lerp3, ss, bell, smax, spow, add, sub, dot, cross, len, unit, curve, herm,
  V3, UP, vec, Qi, basis, yawQ, euler, frameQ, put, restArms, handPoses, plant, skirt, footfalls, HANN, HANN_S, carried, hipHeight, digits, pinch, carriedBy, armKeys, solve, perform, clip, beat, retime, common, small, during, tug, STYLE, OWN, HAND_TILT, JOINT, frontOf, backOf,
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
  const C = { id, D, S: STYLE[id], seed, rest: restArms(D.fit) }; if (D.glasses) C.grips = glassGrips(C); C.poses = handPoses(C); C.clips = { ...common(C), ...OWN[id](C) }; Object.assign(C.clips, entrances(id, C)); return C;
}
const CAST = { executive: cast('executive', EXEC, buildExec, .7), elegant: cast('elegant', COLD, buildCold, 1.9), heavy: cast('heavy', HEAVY, buildHeavy, 3.1), tough: cast('tough', TOUGH, buildTough, 4.4), nerd: cast('nerd', NERD, buildNerd, 5.2), elder: cast('elder', ELDER, buildElder, .2) };

// ───────────────────────── acts ─────────────────────────
// Each entry: { clip, dur, mark, look }. mark = index in the bunker's marks.client, or a place of its own { x, z, yaw } counted from the same origin.
// Entries that point also carry side = { left, right, ahead }: the clip to use instead when the display is on that side of the body.
// alts = other clips that do the same job here (VARIANTS).
// dur = seconds of the act at full length, about 24 in all. The film shows every act in half that time (briefing.js: budget), so what is written below are the seconds one really gets to see, twelve in all.
// Every act starts standing, because they walk in first. enter, leave and the clips at a table with a chair are there for other stagings.
const STEP = { x: -.05, z: -1.76, yaw: 0 }, TABLE = { x: -.05, z: -1.42, yaw: 0 }; // one pace back from the table, and close enough to touch it (SPACE.edge)
const CHAIR = { x: 1.758, z: -1.899, yaw: -.5 }; // in front of the chair that stands behind the right end of the table (SPACE.chair)
const SIDE = (n = '') => ({ left: 'point' + n, right: 'pointRight' + n, ahead: 'pointAhead' + n });
function acts(id, L) {
  const c = CAST[id].clips; return L.map((A) => A.map(([name, mark, look, dur]) => {
    if (!c[name]) throw new Error('no clip ' + name); const alts = (VARIANTS[name] || []).filter((n) => c[n]), aim = /^point(?:Right|Ahead)?(\d?)$/.exec(name);
    return { clip: name, dur: +(2 * (dur || c[name].dur)).toFixed(2), mark, look, ...(alts.length ? { alts } : {}), ...(aim ? { side: SIDE(aim[1]) } : {}) };
  }));
}
const ACTS = {
  executive: [
    [['cuffs', STEP, 'table'], ['slidePhoto', TABLE, 'table'], ['point', TABLE, 'display'], ['lean', TABLE, 'table'], ['leaning', TABLE, 'players', 2]],
    [['stand', 3, 'players', 1.4], ['pace', 3, 'players'], ['pointRight', 3, 'display'], ['fidget', 3, 'players']],
    [['fidget', STEP, 'players'], ['tap', TABLE, 'players', 2.4], ['pointRight2', TABLE, 'display'], ['checkDoor', TABLE, 'players'], ['stare', TABLE, 'players', 1.6]],
    [['fidget2', STEP, 'players'], ['slidePhoto2', TABLE, 'table'], ['pointRight3', TABLE, 'display'], ['nod2', TABLE, 'players'], ['stare2', TABLE, 'players', 1.8]],
  ],
  elegant: [
    [['stare', 4, 'players', 1.8], ['turnAway', 4, 'away'], ['away', 4, 'away', 1.3], ['turnBack', 4, 'players'], ['point', 4, 'display'], ['stare', 4, 'players', 1.6]],
    [['gloves', STEP, 'table'], ['slidePhoto', TABLE, 'table'], ['pointRight', TABLE, 'display'], ['stare', TABLE, 'players', 2]],
    [['stand', CHAIR, 'players', 1.4], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 2.6], ['nodSeated', CHAIR, 'players'], ['stareSeated', CHAIR, 'players', 3.6]],
    [['glance', 2, 'players', 2.6], ['fidget', 2, 'table'], ['point2', 2, 'display'], ['turnAway', 2, 'away'], ['away', 2, 'away', 1.6]],
    [['fidget2', STEP, 'players'], ['slidePhoto3', TABLE, 'table'], ['pointRight2', TABLE, 'display'], ['refuse', TABLE, 'players'], ['stare2', TABLE, 'players', 1.4]],
  ],
  heavy: [
    [['checkDoor', STEP, 'players'], ['lean', TABLE, 'table'], ['leaning', TABLE, 'players', 2.4], ['point', TABLE, 'display'], ['nod', TABLE, 'players']],
    [['stand', CHAIR, 'players', 1.2], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 2.2], ['nodSeated', CHAIR, 'players'], ['standUp', CHAIR, 'players'], ['knuckles', CHAIR, 'players', 3.1]],
    [['knuckles', 5, 'players'], ['pointRight', 5, 'display'], ['fidget', 5, 'players'], ['stare', 5, 'players', 2.6]],
    [['fidget', STEP, 'players'], ['slidePhoto', TABLE, 'table'], ['point2', TABLE, 'display'], ['stare', TABLE, 'players', 2.4]],
    [['fidget2', STEP, 'players'], ['slidePhoto3', TABLE, 'table'], ['point3', TABLE, 'display'], ['nod2', TABLE, 'players']],
  ],
  tough: [
    [['scar', 1, 'players'], ['slidePhoto', TABLE, 'table'], ['pointRight', TABLE, 'display'], ['lean', TABLE, 'table'], ['leaning', TABLE, 'players', 2]],
    [['fidget', 3, 'table'], ['checkDoor2', 3, 'players'], ['point', 3, 'display'], ['scar', 3, 'players'], ['stare', 3, 'players', 1.8]],
    [['stand', 3, 'players', 1.2], ['pace', 3, 'players'], ['point2', 3, 'display'], ['turnAway', 3, 'away'], ['away', 3, 'away', 1.5]],
    [['fidget2', STEP, 'players'], ['slidePhoto3', TABLE, 'table'], ['pointRight3', TABLE, 'display'], ['drum', TABLE, 'players', 2.6], ['stare2', TABLE, 'players', 1.4]],
  ],
  nerd: [
    [['polishGlasses', STEP, 'table'], ['slidePhoto', TABLE, 'table'], ['point', TABLE, 'display'], ['checkDoor', TABLE, 'players']],
    [['stand', CHAIR, 'players', 1.2], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 1.8], ['standUp', CHAIR, 'players'], ['fidget', CHAIR, 'players'], ['pointRight', CHAIR, 'display'], ['nod', CHAIR, 'players']],
    [['pace', 3, 'players'], ['pointRight3', 3, 'display'], ['polishGlasses', 3, 'players']],
    [['fidget', STEP, 'players'], ['slidePhoto2', TABLE, 'table'], ['point3', TABLE, 'display'], ['adjustGlasses', TABLE, 'players'], ['checkDoor2', TABLE, 'players']],
  ],
  elder: [
    [['stare', 3, 'players', 2.2], ['caneTap', 3, 'players'], ['point', 3, 'display'], ['stare', 3, 'players', 2], ['nod', 3, 'players']],
    [['stand', CHAIR, 'players', 1.2], ['sit', CHAIR, 'players'], ['seated', CHAIR, 'players', 2.6], ['nodSeated', CHAIR, 'players'], ['stareSeated', CHAIR, 'players', 3.2]],
    [['fidget', STEP, 'players'], ['slidePhoto', TABLE, 'table'], ['pointRight', TABLE, 'display'], ['stare', TABLE, 'players', 1.6]],
    [['fidget2', STEP, 'players'], ['slidePhoto2', TABLE, 'table'], ['point2', TABLE, 'display'], ['nod2', TABLE, 'players']],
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
