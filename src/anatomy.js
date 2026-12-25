// ANATOMY. One shared way to make hands and faces, so that everyone in the city belongs to the same people.
//
// HANDS  buildHand(b, opts) sculpts a LEFT hand into a Builder, in the current frame:
//     origin on the wrist, hand hanging along -y, palm towards -x (the thigh), back of the hand +x, thumb forward (+z).
//     The right hand is the same call inside b.at({ sx: -1 }, ...). Units are metres on a hand of size 1 (wrist to middle fingertip .172);
//     scale with the frame. The forearm should reach to about y = +.03 with a cross-section near .020 (x) by .026 (z).
//   opts:
//     skin      hex. The palm turns lighter and the knuckles a little deeper by themselves.
//     pose      a name from HAND.poses or { f: [[mcp, pip, dip, splay] x4], t: { fold, c: [mcp, ip], out } } (radians; Index Middle Ring Little).
//               Rigs WITHOUT finger bones: choose the pose the clips need most ('relaxed' for walking people). Rigs WITH finger bones: 'straight', the default when `bind` is given.
//     bind      { palm: fn, finger: (name) => fn, thumb: fn }, name = 'Index' | 'Middle' | 'Ring' | 'Little'. The skin function for that part ((x,y,z) => [bone, weight, bone, weight]).
//               Leave it out to keep whatever b.skin is.
//     detail    2 film (default) · 1 street, near · 0 far away (a shaped mitten and a thumb)
//     fat 1 · bone 0 (0..1, knuckles and tendons that show) · width 1 (palm across) · long 1 (fingers) · nails null = natural, false = none, hex = painted · gloss 0
//     glove     hex: covers all of it, with a cuff. cut: true = fingerless.
//   Finger joints lie on HAND.joints (the places the client rigs already bend at). For other fingers use HAND.digit[name].at (knuckle) and HAND.point(name, t, long) (t 0..1 along a straight finger).
//
// FACES  the clay between skull and skin. Used inside a headForm(): z += features(|x|, v, F) for the front half.
//     features(x, v, F)   v 0 = chin, .117 = eyes, .2355 = top of the skull. Every field of F is optional:
//         socket brow cheek hollow lip lipW chin nose noseW as before · full (soft cheeks) · jowl · tip (nose tip up) · hump · fold · furrow · bag · age (sets fold, furrow and bag at once)
//     FACES               sixteen people worth looking like: { F, w: [jaw, cheek, temple], long, eye, brow, ears }.
//     face(seed, opts)    one of them, mixed with a second and nudged: { F, w, long, eye, brow, ears, asym }. opts { female, age 0..1, base: name }. Same seed, same face.
//     faceRows(K, face)   head rows [v, yB, w, zf, zb, pw] reshaped by that face. Give the result to headForm().
//     browLine(face, female)  polygon [[u, v] x8] for the brow patch.
//   What makes a drawn face warm instead of uncanny: a big calm iris that touches both lids (cover its top fifth); eye white = skin mixed half with bone, never bright; no dark line under the eye and only a thin one above;
//   lips one step from the skin, corners soft; brows as tapering shapes close to the bone; no hard groove beside nose or mouth on anyone young; a little asymmetry.
import * as THREE from 'three';
import { PAL } from './style.js';
import { mix, ring, rng } from './kit.js';

const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d * d) / (w * w));
const smax = (a, b, k) => (a + b + Math.sqrt((a - b) * (a - b) + k * k) - k) / 2;
const len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** A smooth line through [t, value] pairs that never overshoots. */
function track(K) {
  const n = K.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((K[i + 1][1] - K[i][1]) / (K[i + 1][0] - K[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return (t) => {
    if (t <= K[0][0]) return K[0][1]; if (t >= K[n - 1][0]) return K[n - 1][1];
    let i = 0; while (t > K[i + 1][0]) i++; const h = K[i + 1][0] - K[i][0], u = (t - K[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * K[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * K[i + 1][1] + (u3 - u2) * h * m[i + 1];
  };
}

// ───────────────────────── hands ─────────────────────────
// at = the knuckle, L = knuckle to tip, r = thickness, splay = lean of a relaxed straight finger towards +z.
const DIGIT = {
  Index: { at: [.0010, -.082, .0278], L: .0800, r: .0091, splay: .052 },
  Middle: { at: [.0022, -.084, .0092], L: .0885, r: .0094, splay: .012 },
  Ring: { at: [.0014, -.082, -.0094], L: .0830, r: .0089, splay: -.030 },
  Little: { at: [-.0006, -.076, -.0262], L: .0665, r: .0077, splay: -.086 },
};
const NAMES = Object.keys(DIGIT), PIP = .475, DIP = .745;
const THUMB = { at: [-.0030, -.0100, .0170], d: unit([-.122, -.732, .671]), n: unit([.574, .4465, .591]), L: .1020, r: .0112 };
const flat = (c = 0) => [[c, c, c * .6, 0], [c, c, c * .6, 0], [c, c, c * .6, 0], [c, c, c * .6, 0]];
const POSES = {
  straight: { f: flat(.03), t: { fold: 0, c: [.26, .20] } },
  relaxed: { f: [[.20, .30, .14, 0], [.28, .38, .18, 0], [.34, .44, .20, 0], [.38, .46, .20, .02]], t: { fold: .12, c: [.30, .26] } }, // hanging at the side: each finger a little more closed than the one before
  soft: { f: [[.10, .18, .08, .01], [.16, .24, .12, 0], [.22, .30, .14, 0], [.24, .32, .14, -.03]], t: { fold: .04, c: [.26, .22] } },
  spread: { f: [[.02, .06, .03, .10], [.02, .05, .02, .02], [.02, .06, .03, -.07], [.03, .08, .04, -.18]], t: { fold: -.18, c: [.12, .06], out: .16 } },
  hold: { f: [[.62, .78, .34, 0], [.70, .84, .38, 0], [.76, .88, .40, 0], [.80, .88, .40, .04]], t: { fold: .55, c: [.30, .34] } }, // round a cup, a strap, a rail
  grip: { f: [[1.10, 1.25, .60, 0], [1.16, 1.32, .64, 0], [1.20, 1.36, .64, 0], [1.22, 1.34, .62, .05]], t: { fold: .80, c: [.46, .62] } }, // round a thin handle
  fist: { f: [[1.42, 1.62, .95, .01], [1.46, 1.66, .98, 0], [1.48, 1.68, .98, 0], [1.50, 1.66, .95, .05]], t: { fold: 1.02, c: [.62, .86] } },
  point: { f: [[.04, .08, .04, 0], [1.30, 1.58, .92, 0], [1.40, 1.64, .94, 0], [1.46, 1.62, .92, .05]], t: { fold: .92, c: [.55, .72] } },
  phone: { f: [[.38, .52, .22, .02], [.46, .60, .26, 0], [.52, .66, .28, 0], [.66, .80, .34, .04]], t: { fold: .30, c: [.20, .10] } }, // a thin slab lies across the fingers, the thumb free over it
  pinch: { f: [[.72, .82, .40, -.02], [.46, .56, .26, 0], [.38, .46, .22, 0], [.34, .42, .20, 0]], t: { fold: .66, c: [.28, .30] } }, // index and thumb meet: a cigarette, a card, the arm of a pair of glasses
  two: { f: [[.02, .05, .03, .09], [.02, .05, .03, -.05], [1.42, 1.60, .92, 0], [1.48, 1.62, .92, .05]], t: { fold: 1.05, c: [.60, .80] } },
};
/** A point on a straight finger. */
function along(name, t, long = 1, out = [0, 0, 0]) { const f = DIGIT[name]; out[0] = f.at[0] - .0010 * t; out[1] = f.at[1] - Math.cos(f.splay) * f.L * long * t; out[2] = f.at[2] + Math.sin(f.splay) * f.L * long * t; return out; }
export const HAND = {
  digit: DIGIT, names: NAMES, thumb: THUMB, poses: POSES, point: along, length: .172,
  joints: { Index1: [0, -.086, .0275], Index2: [-.002, -.125, .0300], Mid1: [0, -.088, -.008], Mid2: [-.002, -.130, -.010], Thumb: [-.004, -.022, .028] },
};

// Thickness of a finger from inside the palm to the tip: [t, half width, half depth, how far the pad swells on the palm side].
const wid = track([[-.22, .86], [0, 1.06], [.14, 1.03], [.32, .95], [PIP, 1.02], [.60, .90], [DIP, .93], [.86, .87], [.94, .68], [.985, .36], [1, .10]]);
const dep = track([[-.22, .80], [0, 1.02], [.14, 1.00], [.32, .92], [PIP, .97], [.60, .85], [DIP, .84], [.86, .78], [.94, .60], [.985, .32], [1, .10]]);
const pad = track([[-.22, 0], [.06, .10], [.24, .16], [PIP, .02], [.60, .12], [DIP, .02], [.87, .20], [1, .0]]);
const STATIONS = [[0, .5, 1], [-.20, 0, .20, .40, PIP, .55, .70, .84, .95, 1], [-.22, -.06, .10, .24, .38, .43, PIP, .52, .60, .69, DIP, .79, .86, .92, .965, .99, 1]];
const TSTATIONS = [[0, .55, 1], [0, .16, .34, .50, .64, .76, .88, .96, 1], [0, .10, .22, .34, .44, .53, .60, .67, .73, .80, .87, .93, .97, .992, 1]];
const twid = track([[0, 1.02], [.20, 1.30], [.38, 1.20], [.52, 1.02], [.64, 1.04], [.72, .98], [.84, 1.03], [.93, .80], [.985, .42], [1, .12]]);
const tdep = track([[0, 1.00], [.20, 1.36], [.38, 1.18], [.52, .96], [.64, .96], [.74, .84], [.84, .78], [.93, .58], [.985, .32], [1, .10]]);

/** One digit as a single skin. The spine bends smoothly over each joint, so nothing creases or doubles up. Calls ringAt(t, centre, along, back, side). */
function bend(at, d, n, L, bends, ts, visit) {
  const w = cross(n, d), N = 48, p = [...at], q = [0, 0, 0], dir = (t) => { let c = 0; for (const [j, a, soft] of bends) c += a * ss(j - soft, j + soft, t); return c; };
  const go = (t, dt) => { const c = dir(t), C = Math.cos(c), S = Math.sin(c); for (let k = 0; k < 3; k++) p[k] += (d[k] * C - n[k] * S) * L * dt; };
  let t = 0, i = 0; const at0 = [...at];
  for (; i < ts.length && ts[i] <= 0; i++) { const c = dir(0), C = Math.cos(c * .5), S = Math.sin(c * .5); for (let k = 0; k < 3; k++) q[k] = at0[k] + (d[k] * C - n[k] * S) * L * ts[i]; visit(ts[i], [...q], d.map((x, k) => x * C - n[k] * S), n.map((x, k) => x * C + d[k] * S), w); }
  for (; i < ts.length; i++) {
    while (t < ts[i] - 1e-6) { const dt = Math.min(1 / N, ts[i] - t); go(t + dt / 2, dt); t += dt; }
    const c = dir(t), C = Math.cos(c), S = Math.sin(c); visit(t, [...p], d.map((x, k) => x * C - n[k] * S), n.map((x, k) => x * C + d[k] * S), w);
  }
}
/** The palm: heel, the ball of the thumb, the soft edge, a hollow between them, four knuckles and the webs. */
function palm(b, o, n, rows, back, inner) {
  const { width, fat, bone } = o;
  b.loft(rows.map((y) => {
    const k = clamp(-y / .098), open = ss(.02, -.050, y), end = ss(-.070, -.104, y);
    const rz = lerp(.0238, .0402 * width, open) * (1 - .10 * end), rx = lerp(.0182, .0140, ss(0, -.085, y)) * lerp(1, fat, .6) * (1 - .52 * end), zc = .0035 * bell(k - .42, .4) * width;
    return ring({ rx, rz, n, pow: lerp(2.2, 2.7, open) }).map(([x, , z]) => {
      const u = z / rz, side = x > 0 ? 1 : -1, core = 1 - Math.abs(u) ** 3;
      let X = x, Y = y;
      if (side < 0) X -= (.0072 * fat * bell(y + .032, .024) * bell(u - .62, .42) + .0040 * fat * bell(y + .042, .030) * bell(u + .72, .34) + .0030 * fat * bell(y + .083, .011) * core) - .0030 * bell(y + .056, .022) * bell(u + .02, .36);
      else { X += .0018 * core * ss(.02, -.04, y); for (const q of NAMES) { const f = DIGIT[q], g = bell(z + zc - f.at[2] * width, .0066); X += (.0020 + .0018 * bone) * g * bell(y - f.at[1] - .003, .0095) + .0011 * bone * g * ss(-.018, -.045, y) * ss(-.080, -.066, y); } }
      // The knuckles lie on an arc that falls away to the little finger; the skin dips a little between two fingers.
      Y += end * (.0100 * ss(-.012, -.036, z) + .0028 * ss(.014, .034, z)) + end * .0026 * Math.sin((z / width - .0092) / .0186 * TAU / 2) ** 2;
      return [X, Y, z + zc];
    });
  }), { capStart: false, colorAt: (i, j) => { const c = Math.cos(j / n * TAU); return c < -.25 ? inner : c > .2 ? back(rows[i]) : null; } });
}

export function buildHand(b, { skin, pose = null, bind = null, detail = 2, fat = 1, bone = 0, width = 1, long = 1, nails = null, gloss = 0, glove = null, cut = false } = {}) {
  const P = typeof pose === 'object' && pose ? pose : POSES[pose] || POSES[bind ? 'straight' : 'relaxed'], keep = b.skin, use = (fn) => { if (bind && fn) b.skin = fn; };
  const cloth = glove != null, base = cloth ? glove : skin, o = { width, fat: cloth ? fat * 1.09 : fat, bone: cloth ? 0 : bone };
  const inner = cloth ? glove : mix(skin, mix(PAL.bone, PAL.rust, .28), .16), red = cloth ? mix(glove, PAL.ink, .12) : mix(skin, mix(PAL.rust, PAL.umber, .5), .20), tip = cloth ? glove : mix(skin, PAL.rust, .12);
  b.paint(base, { gloss });
  use(bind?.palm);
  if (!detail) {
    // Far away: palm, four fingers in one tapering piece that already has the curl, and a thumb.
    b.loft([[.030, .0185, .0245], [-.020, .0165, .0330, .002], [-.060, .0150, .0400], [-.094, .0120, .0375, 0]].map(([y, rx, rz, z = 0]) => ring({ y, z, rx: rx * o.fat, rz: rz * width, n: 6, pow: 2.5 })), { capStart: false });
    const m = [0, 1, 2].map((k) => (P.f[1][k] + P.f[2][k]) / 2), R = []; bend([.0005, -.084, -.0005], [0, -1, 0], [1, 0, 0], .084 * long, [[.02, m[0], .1], [PIP, m[1], .1], [DIP, m[2], .1]], [0, .30, .56, .80, 1], (t, p, d, nn) => {
      const rx = .0108 * dep(Math.min(t, .93)), rz = .0365 * width * (1 - .42 * t * t); R.push([[1, 0], [.6, 1], [-.6, 1], [-1, 0], [-.6, -1], [.6, -1]].map(([a, c]) => [p[0] + nn[0] * a * rx, p[1] + nn[1] * a * rx + (c < 0 ? .012 * t : 0), p[2] + nn[2] * a * rx + c * rz]));
    });
    use(bind?.finger?.('Middle')); b.loft(R, { capStart: false });
  } else {
    const n = detail > 1 ? 18 : 12, rows = detail > 1 ? [.034, .018, .004, -.012, -.026, -.040, -.054, -.066, -.076, -.085, -.093, -.100] : [.032, .004, -.022, -.044, -.064, -.080, -.092, -.100];
    palm(b, o, n, rows, (y) => (cloth ? null : bell(y + .081, .010) > .4 ? mix(base, red, .55) : null), inner);
    if (cloth) { use(bind?.palm); b.paint(mix(glove, PAL.ink, .18), { gloss }).loft([[.030, .0215, .0275], [.026, .0232, .0292], [.012, .0228, .0288], [.008, .0205, .0265]].map(([y, rx, rz]) => ring({ y, rx: rx * o.fat, rz: rz * o.fat, n })), { capStart: false, capEnd: false }); b.paint(base, { gloss }); }
  }
  const m = detail > 1 ? 10 : 7;
  const section = (p, d, back, side, rw, rd, pd) => Array.from({ length: detail ? m : 4 }, (_, j) => { const a = (j + (detail ? 0 : .5)) / (detail ? m : 4) * TAU, c = Math.cos(a), s = Math.sin(a), q = c < 0 ? rd * (1 + pd) : rd * (1 - .10 * s * s); return [p[0] + back[0] * c * q + side[0] * s * rw, p[1] + back[1] * c * q + side[1] * s * rw, p[2] + back[2] * c * q + side[2] * s * rw]; });
  const nail = (p, d, back, side, r, l) => {
    if (cloth && !cut || nails === false || detail < 2 && nails == null) return;
    b.paint(nails ?? mix(skin, mix(PAL.bone, PAL.rust, .22), .38), { gloss: nails == null ? .06 : .16 });
    const at = (u, v, h) => [0, 1, 2].map((k) => p[k] + d[k] * u + side[k] * v + back[k] * h);
    b.loft([[-.55, .62], [-.42, .84], [.10, .90], [.40, .74], [.52, .44]].map(([u, w], i) => [-1, -.55, 0, .55, 1].map((v) => at(u * l, v * w * r * .80, r * (.60 + .30 * Math.sqrt(1 - .72 * v * v * w * w)) - (i === 4 ? r * .10 : 0) - (i === 0 ? r * .06 : 0))).concat([at(u * l, w * r * .7, r * .3), at(u * l, -w * r * .7, r * .3)])));
    b.paint(base, { gloss });
  };
  if (detail) NAMES.forEach((name, i) => {
    const f = DIGIT[name], [c0, c1, c2, sp = 0] = P.f[i], a = f.splay + sp, d = [0, -Math.cos(a), Math.sin(a)], ts = STATIONS[detail], R = [], T = []; let end = null, r = f.r * lerp(1, o.fat, .9);
    use(bind?.finger?.(name));
    bend([f.at[0], f.at[1], f.at[2] * width], d, [1, 0, 0], f.L * long, [[.02, c0, .13], [PIP, c1, .085], [DIP, c2, .070]], ts, (t, p, dd, back, side) => {
      const knob = 1 + .10 * o.bone * (bell(t - PIP, .06) + .6 * bell(t - DIP, .05)); if (t < .92) end = [t, p, dd, back, side];
      R.push(section(p, dd, back, side, r * wid(t) * knob, r * dep(t) * knob, pad(t))); T.push(t);
    });
    b.paint(cut && cloth ? skin : base, { gloss });
    b.loft(R, { capStart: false, colorAt: (k, j) => { const t = T[k], c = Math.cos(j / m * TAU); if (cut && cloth && t < .40) return glove; if (cloth && !cut) return null; return c < -.3 ? (t > .80 ? tip : inner) : c > .5 && (bell(t - PIP, .055) > .4 || bell(t - DIP, .035) > .5) ? mix(skin, red, .6) : null; } });
    if (end) { const [t, p, dd, back, side] = end, k = (.885 - t) * f.L * long; nail(p.map((x, q) => x + dd[q] * k), dd, back, side, r * .90, .0115 * (r / .0091)); }
  });
  // The thumb turns in at its root (fold) and faces across the other fingers.
  const T = P.t, turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(T.fold || 0)).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -(T.out || 0)));
  const v = (a) => new THREE.Vector3(...a).applyQuaternion(turn).toArray(), R = [], TT = []; let end = null; const r = THUMB.r * lerp(1, o.fat, .85), L = THUMB.L * lerp(1, long, .7);
  use(bind?.thumb); b.paint(cut && cloth ? skin : base, { gloss });
  bend([THUMB.at[0], THUMB.at[1], THUMB.at[2] * width], v(THUMB.d), v(THUMB.n), L, [[.40, T.c[0], .15], [.68, T.c[1], .10]], TSTATIONS[detail], (t, p, dd, back, side) => { if (t < .90) end = [t, p, dd, back, side]; const q = Math.min(t, detail ? 1 : .94); R.push(section(p, dd, back, side, r * twid(q), r * tdep(q), .10 * bell(t - .86, .12))); TT.push(t); });
  b.loft(R, { capStart: false, colorAt: detail ? (k, j) => { const c = Math.cos(j / m * TAU); if (cut && cloth && TT[k] < .5) return glove; if (cloth && !cut) return null; return c < -.4 ? (TT[k] > .8 ? tip : inner) : c > .6 && bell(TT[k] - .68, .04) > .5 ? mix(skin, red, .5) : null; } : null });
  if (end) { const [t, p, dd, back, side] = end, k = (.875 - t) * L; nail(p.map((x, q) => x + dd[q] * k), dd, back, side, r * .98, .0135); }
  b.skin = keep;
}

// ───────────────────────── faces ─────────────────────────
const NOSE = track([[.060, 0], [.0645, .0012], [.0675, .0060], [.0700, .0150], [.0738, .0222], [.0775, .0232], [.0825, .0212], [.0900, .0176], [.0980, .0140], [.1060, .0106], [.1130, .0078], [.1200, .0056], [.1290, .0032], [.1420, 0]]);
const NOSE_W = track([[.064, .0090], [.074, .0102], [.084, .0088], [.098, .0078], [.115, .0074], [.130, .0092], [.142, .0120]]);
/** How far the face comes forward at x (>= 0) and height v. Broad, overlapping swells: no edge anywhere that light would turn into a crease. */
export function features(x, v, F) {
  const { socket = 1, brow = 1, cheek = 1, hollow = 1, lip = 1, lipW = .0240, chin = 1, nose = 1, noseW = 1, full = 0, jowl = 0, tip = 0, hump = 0, age = 0, fold = age, furrow = age, bag = age } = F;
  let z = -socket * (.0074 * bell(x - .0310, .0185) * bell(v - .1182, .0122) + .0030 * bell(x - .0155, .0070) * bell(v - .1195, .0092));
  z += .0040 * brow * bell(v - .1372, .0092) * ss(.060, .030, x) * (1 - .35 * bell(x, .009));
  z += cheek * (.0042 * bell(x - .0465, .0180) * bell(v - .0975, .0150) + .0020 * bell(x - .0340, .0165) * bell(v - .0830, .0145));
  z += -.0040 * hollow * bell(x - .0470, .0155) * bell(v - .0640, .0195) + .0042 * full * bell(x - .0400, .0210) * bell(v - .0660, .0250) + .0036 * jowl * bell(x - .0420, .0140) * bell(v - .0290, .0160);
  z += .0041 * bell(x, .0265) * bell(v - .0480, .0190); // the mouth sits on a rounded form, not on a flat front
  const lx = ss(lipW + .0040, lipW * .30, x);
  z += lip * lx * (.0027 * bell(v - .0500, .0046) + .0033 * bell(v - .0402, .0052) - .0016 * bell(v - .0451, .0018)) - .0010 * bell(x - lipW - .0020, .0042) * bell(v - .0450, .0046);
  z += -.0028 * bell(x, .0190) * bell(v - .0298, .0068) + .0040 * chin * bell(x, .0168) * bell(v - .0125, .0110);
  z += -.0010 * bell(x, .0032) * bell(v - .0580, .0052) + .0005 * bell(x - .0056, .0027) * bell(v - .0575, .0060);
  if (bag) z += bag * (.0016 * bell(x - .0310, .0130) * bell(v - .1015, .0042) - .0012 * bell(x - .0320, .0135) * bell(v - .0962, .0032));
  if (fold) { const c = .0168 + (.0730 - v) * .52; z += fold * ss(.032, .046, v) * ss(.081, .068, v) * (.0015 * bell(x - c - .0082, .0064) - .0015 * bell(x - c, .0040)); }
  if (furrow) z += furrow * .0008 * Math.cos((v - .1470) / .0128 * TAU) * ss(.1430, .1510, v) * ss(.190, .172, v) * ss(.055, .028, x);
  // Bridge, tip and wings run into each other.
  const h = (NOSE(v - tip * .0040 * bell(v - .076, .012)) + hump * bell(v - .1020, .0110)) * nose, w = NOSE_W(v) * noseW, q = x / w;
  z += smax(h * Math.exp(-(q ** 2.4) * .85) * ss(2.6, 1.2, q), .0112 * nose * bell(x - .0112 * noseW, .0058) * bell(v - .0738, .0064), .0018);
  return z;
}

const E = (w, up, down, tilt, iris = .0066, lash = 1, wing = 1.04, bag = 0) => ({ w, up, down, tilt, iris, lash, wing, bag });
/** w = width of [jaw, cheek, temple], long = lower face longer (+) or shorter (-). brow: { thick, lift, tilt (+ = outer end down), gap (between them) }. ears: { s, out }. */
export const FACES = {
  oval: { F: { brow: .9, cheek: 1, hollow: .5, lip: 1, lipW: .0238 }, w: [1, 1, 1], long: 0, eye: E(.0158, .0060, .0043, .0006), brow: { thick: 1, lift: 0, tilt: 0, gap: 0 }, ears: { s: 1, out: 0 } },
  square: { F: { brow: 1.25, cheek: .9, hollow: .5, chin: 1.35, lipW: .0252, lip: .85, nose: 1.02, noseW: 1.08 }, w: [1.12, 1.02, 1.0], long: -.01, eye: E(.0154, .0052, .0041, 0), brow: { thick: 1.25, lift: -.0008, tilt: -.1, gap: -.001 }, ears: { s: 1, out: .04 } },
  round: { F: { brow: .7, cheek: 1.1, hollow: 0, full: .9, chin: .8, nose: .90, noseW: 1.14, tip: .5 }, w: [1.10, 1.06, 1.0], long: -.035, eye: E(.0156, .0062, .0046, .0002), brow: { thick: 1, lift: .001, tilt: .1, gap: .001 }, ears: { s: .95, out: .05 } },
  long: { F: { brow: 1, cheek: .9, hollow: 1, chin: 1.2, nose: 1.10, noseW: .92, hump: .0010 }, w: [.93, .96, .97], long: .045, eye: E(.0152, .0054, .0043, -.0002), brow: { thick: .95, lift: 0, tilt: .06, gap: 0 }, ears: { s: 1.06, out: .05 } },
  heart: { F: { brow: .7, cheek: 1.35, hollow: .5, chin: 1.05, lip: 1.1, lipW: .0226, nose: .92, noseW: .92, tip: .4 }, w: [.88, 1.03, 1.03], long: 0, eye: E(.0164, .0063, .0045, .0014, .0068), brow: { thick: .85, lift: .0012, tilt: -.05, gap: .001 }, ears: { s: .92, out: 0 } },
  broad: { F: { brow: 1.05, cheek: 1.15, hollow: .2, full: .4, chin: 1.0, lip: 1.35, lipW: .0268, nose: .94, noseW: 1.32 }, w: [1.08, 1.05, 1.0], long: 0, eye: E(.0160, .0058, .0044, .0008), brow: { thick: 1.1, lift: 0, tilt: 0, gap: .001 }, ears: { s: .95, out: 0 } },
  aquiline: { F: { brow: 1.2, cheek: 1.05, hollow: .9, chin: 1.15, lip: .8, lipW: .0242, nose: 1.16, noseW: .98, hump: .0024 }, w: [.96, .99, .99], long: .02, eye: E(.0156, .0053, .0042, .0004), brow: { thick: 1.2, lift: -.0006, tilt: 0, gap: -.002 }, ears: { s: 1.04, out: .03 } },
  wide: { F: { brow: .6, cheek: 1.5, hollow: .2, full: .3, chin: .9, lip: 1.05, nose: .80, noseW: 1.06, socket: .65 }, w: [1.04, 1.09, 1.01], long: -.015, eye: E(.0164, .0048, .0040, .0018, .0066, 1, 1.08), brow: { thick: .9, lift: .0014, tilt: -.05, gap: .001 }, ears: { s: .95, out: 0 } },
  narrow: { F: { brow: .85, cheek: .8, hollow: .7, chin: .85, lip: .9, lipW: .0220, nose: 1.06, noseW: .86 }, w: [.90, .95, .96], long: .02, eye: E(.0154, .0060, .0046, 0), brow: { thick: .9, lift: .0006, tilt: .1, gap: 0 }, ears: { s: 1.05, out: .12 } },
  soft: { F: { brow: .6, cheek: 1.1, hollow: .1, full: .6, chin: .8, lip: 1.2, lipW: .0232, nose: .90, noseW: 1.0, tip: .3 }, w: [1.0, 1.02, 1.0], long: -.01, eye: E(.0164, .0065, .0046, .0004, .0069), brow: { thick: .9, lift: .0010, tilt: .08, gap: .001 }, ears: { s: .95, out: .02 } },
  strong: { F: { brow: 1.35, cheek: 1.2, hollow: .8, chin: 1.5, lip: 1.0, lipW: .0256, nose: 1.08, noseW: 1.18 }, w: [1.08, 1.03, .99], long: .02, eye: E(.0154, .0050, .0040, .0004), brow: { thick: 1.3, lift: -.0010, tilt: -.05, gap: -.001 }, ears: { s: 1, out: 0 } },
  gentle: { F: { brow: .75, cheek: 1, hollow: .4, chin: .95, lip: 1.05, lipW: .0246, nose: .98, noseW: 1.04, bag: .4 }, w: [1.0, 1.0, 1.01], long: 0, eye: E(.0158, .0060, .0045, -.0012, .0067), brow: { thick: 1, lift: .0008, tilt: .22, gap: .001 }, ears: { s: 1.02, out: .06 } },
  lean: { F: { brow: 1.05, cheek: 1.4, hollow: 1.5, chin: 1.15, lip: .85, lipW: .0236, nose: 1.02, noseW: .94 }, w: [.94, 1.0, .98], long: .01, eye: E(.0156, .0056, .0042, .0008), brow: { thick: 1, lift: 0, tilt: 0, gap: 0 }, ears: { s: 1, out: .03 } },
  heavy: { F: { brow: 1.05, cheek: .9, hollow: 0, full: 1.2, jowl: 1, chin: .7, lip: .95, lipW: .0244, nose: 1.04, noseW: 1.24 }, w: [1.18, 1.08, 1.0], long: -.01, eye: E(.0148, .0050, .0041, 0, .0063), brow: { thick: 1.1, lift: 0, tilt: .05, gap: 0 }, ears: { s: 1, out: .05 } },
  snub: { F: { brow: .75, cheek: 1.15, hollow: .3, full: .3, chin: .95, lip: 1, lipW: .0236, nose: .84, noseW: 1.04, tip: 1 }, w: [1.0, 1.03, 1.01], long: -.02, eye: E(.0162, .0064, .0046, .0008, .0068), brow: { thick: .95, lift: .0012, tilt: 0, gap: .0015 }, ears: { s: .96, out: .08 } },
  hawk: { F: { brow: 1.3, cheek: 1.1, hollow: 1.1, chin: 1.2, lip: .7, lipW: .0230, nose: 1.14, noseW: .88, hump: .0014, tip: -.5 }, w: [.94, .98, .98], long: .025, eye: E(.0152, .0049, .0040, .0010, .0063), brow: { thick: 1.1, lift: -.0010, tilt: -.15, gap: -.002 }, ears: { s: 1.05, out: 0 } },
};
const FACE_NAMES = Object.keys(FACES), F0 = { socket: 1, brow: 1, cheek: 1, hollow: 1, lip: 1, lipW: .0240, chin: 1, nose: 1, noseW: 1, full: 0, jowl: 0, tip: 0, hump: 0, fold: 0, furrow: 0, bag: 0 };
export function face(seed, { female = false, age = 0, base = null } = {}) {
  const R = rng((Math.floor(seed) * 7919 + 131) >>> 0), pick = () => FACES[FACE_NAMES[Math.floor(R() * FACE_NAMES.length)]], A = FACES[base] || pick(), B = pick(), k = .10 + R() * .30, m = (a, b) => lerp(a, b, k), j = (s) => (R() + R() - 1) * s;
  const F = {}; for (const q in F0) F[q] = m(A.F[q] ?? F0[q], B.F[q] ?? F0[q]) * (1 + j(q === 'lipW' ? .05 : .12));
  if (female) { F.brow *= .55; F.chin *= .82; F.hollow *= .7; F.nose *= .90; F.noseW *= .90; F.lip *= 1.18; F.lipW *= .95; F.hump *= .6; F.jowl *= .6; }
  if (age) { F.fold += age * 1.2; F.furrow += age; F.bag += age; F.hollow += age * .5; F.jowl += age * .5; F.lip *= 1 - .25 * age; F.full *= 1 - .4 * age; }
  const eye = {}; for (const q in A.eye) eye[q] = m(A.eye[q], B.eye[q]); eye.up *= (female ? 1.10 : 1) * (1 - .14 * age); eye.w *= female ? 1.04 : 1; eye.lash = female ? 1.3 : .9; eye.wing = Math.max(eye.wing, female ? 1.12 : 1.02); eye.bag = Math.round(age * 1.6); eye.tilt -= age * .0008;
  const w = A.w.map((x, i) => m(x, B.w[i]) * (1 + j(.025))); if (female) w[0] *= .95;
  const brow = {}; for (const q in A.brow) brow[q] = m(A.brow[q], B.brow[q]); brow.thick *= (female ? .72 : 1) * (1 + j(.15)); if (female) brow.lift += .0014;
  return { F, w, long: m(A.long, B.long) + j(.01), eye, brow, ears: { s: m(A.ears.s, B.ears.s) * (female ? .92 : 1) * (1 + .10 * age), out: m(A.ears.out, B.ears.out) }, asym: j(.0012) }; // asym: metres; lift one brow and one corner of the mouth by it
}
export function faceRows(K, f) {
  const [j, c, t] = f.w || [1, 1, 1], L = f.long || 0;
  return K.map((r) => { const v = r[0], k = lerp(lerp(j, c, ss(.030, .092, v)), t, ss(.105, .160, v)); return [v, r[1], r[2] * lerp(k, 1, ss(.185, .230, v)) * (1 - L * .5 * ss(.10, .03, v)), r[3] + L * .05 * ss(.05, 0, v), r[4], r[5]]; });
}
export function browLine(f, female = false) {
  const { thick = 1, lift = 0, tilt = 0, gap = 0 } = f.brow || {}, C = female ? [[.0135, .1362], [.0265, .1414], [.0395, .1428], [.0515, .1380]] : [[.0122, .1310], [.0240, .1371], [.0380, .1392], [.0505, .1344]], h = (female ? [.0015, .0016, .0014, .0003] : [.0024, .0030, .0027, .0005]).map((x) => x * thick);
  const p = (i, s) => [C[i][0] + gap * (1 - i / 3), C[i][1] + lift - tilt * (C[i][0] - .031) * .35 + s * h[i]];
  return [p(0, 1), p(1, 1), p(2, 1), p(3, 1), p(3, -1), p(2, -1), p(1, -1), p(0, -1)];
}
