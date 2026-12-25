// FIGURES. The build everybody in the city has: all the weight on top, a trunk like a barrel, one line from the collar into the sleeve, big hands, a big head
// set low between the shoulders, narrow ankles in small shoes. Faces are drawn with little: a nose, brows, two dark eyes with a light in them, one line for the mouth.
//
// Every part is one skin without a seam (sculpt.js): the cloth from cuff to cuff, the trousers from hem to hem, the head with nose, ears and neck, the hand with
// its fingers. A part is sculpted once per sex when it is first needed; a look only moves, cuts and colours it, so sixty people cost little more than two.
//
//   blockOf(D)                 parts for the body D (MAN or WOMAN of people.js): cloth(kind), legs(kind), hand(kind), head(kind); kind 'near' | 'far' | 'fine' (for stitched cloth)
//   cutAt(part, [[val, o]])    the part with a clean line where val(row) = 0; o.drop = what lies below zero is taken away; o.only(row) = only triangles whose middle says yes
//   put(b, part, how)          into a Builder: how = { move, paint, bones, gloss }
//   armOf(D)                   { at(t) => point on the arm t metres below the shoulder, t(x, y, z) => the nearest t }
// A part is { X, T, k }: rows of k numbers for every vertex (x, y, z, shade, then what the part knows about itself, see the lists below) and its triangles.
import { HAND } from './anatomy.js';
import { clamp, lerp, ss, smin, smax, curve, egg, trunk, limb, melt, cutOut, skinOf, thinned, shade } from './sculpt.js';

const TAU = Math.PI * 2, bell = (d, w) => Math.exp(-(d * d) / (w * w));
export const HEAD = .2355; // height of a head in its own units

/** Of every finger at rest, in hand units: A knuckle, B middle joint, d1 the way from one to the other, d2 the mean way round the middle joint. */
export const JOINT = Object.fromEntries(HAND.names.map((name, i) => {
  const g = HAND.digit[name], [c0, c1, , sp = 0] = HAND.poses.relaxed.f[i], a = g.splay + sp, way = (c) => [-Math.sin(c), -Math.cos(a) * Math.cos(c), Math.sin(a) * Math.cos(c)], d1 = way(c0);
  return [name, { A: [...g.at], B: g.at.map((q, k) => q + d1[k] * g.L * .475), d1, d2: way(c0 + c1 * .5) }];
}));

// ───────────────────────── measures ─────────────────────────
// sleeve and legs: [x, y, z, half width, half depth] along the left limb; seat: [y, half width, front, back, squareness]. All before the legs are shortened (see posed() in people.js).
const MAN = {
  pit: 1.280, melt: .075, cuff: .545,
  sleeve: [[.188, 1.420, -.018, .070, .080], [.236, 1.380, -.020, .073, .083], [.276, 1.275, -.026, .066, .076], [.306, 1.165, -.030, .0590, .067], [.326, 1.060, -.008, .0570, .064], [.3365, .960, .018, .0510, .058], [.3425, .890, .034, .0490, .056]],
  seat: [[.80, .132, .088, -.104, 2.3], [.90, .136, .098, -.112, 2.3], [.975, .132, .098, -.106, 2.3], [1.03, .122, .092, -.098, 2.3]],
  legs: [[.072, .876, -.006, .068, .084], [.074, .742, -.002, .064, .076], [.075, .598, .001, .055, .064], [.075, .464, -.002, .048, .056], [.075, .264, -.010, .041, .049], [.075, .056, -.002, .0370, .049]],
  hand: { fat: 1.24, long: .94, palm: [1.10, 1.20], web: .015, tip: .8 },
  // Heads are told in shares of their height: chin 0, top 1, x to their left, z forward.
  head() {
    const skull = egg([0, .660, -.060], [.300, .338, .370]), jaw = egg([0, .270, .050], [.345, .270, .320]), chin = egg([0, .100, .235], [.170, .095, .110]), cheek = egg([.200, .385, .235], [.110, .085, .085]), brow = limb([[0, .640, .330, .046, .044], [.100, .650, .318, .048, .046], [.220, .620, .230, .042, .040]], { side: [0, 1, 0] }), socket = egg([.128, .548, .400], [.092, .060, .080]);
    const bare = (x, y, z) => { let d = melt(.20, skull, jaw)(x, y, z); d = smin(d, chin(x, y, z), .11); d = smin(d, cheek(x, y, z), .09); d = smin(d, brow(x, y, z), .07); return smax(d, -socket(x, y, z), .055); };
    const nose = limb([[0, .640, .345, .036, .030], [0, .530, .405, .046, .044], [0, .425, .485, .070, .066], [0, .395, .470, .072, .056]], { n: 12 }), wing = egg([.070, .398, .405], [.044, .040, .056]), turn = [-.18, .42, -.12], ear = cutOut(egg([.345, .500, -.050], [.036, .135, .086], turn), egg([.386, .508, -.030], [.026, .094, .056], turn), .014);
    return { bare, nose, wing, ear, melts: [.050, .045, .022], neck: limb([[0, -.42, -.155, .300, .290], [0, .02, -.080, .295, .290], [0, .30, -.060, .270, .280]], { n: 10 }), low: -.34 };
  },
};
const WOMAN = {
  pit: 1.205, melt: .070, cuff: .4925,
  sleeve: [[.128, 1.338, -.012, .048, .060], [.168, 1.300, -.014, .0500, .061], [.200, 1.200, -.018, .0475, .057], [.222, 1.090, -.020, .0455, .053], [.238, .985, -.004, .0455, .052], [.2465, .885, .014, .0435, .050], [.2505, .825, .026, .0430, .0495]],
  seat: [[.76, .118, .086, -.100, 2.25], [.85, .124, .094, -.110, 2.25], [.925, .118, .094, -.102, 2.25], [.98, .108, .086, -.092, 2.25]],
  legs: [[.067, .835, -.004, .060, .076], [.069, .700, -.001, .0550, .067], [.070, .560, .002, .0470, .057], [.070, .460, .001, .0420, .051], [.070, .280, -.008, .0375, .046], [.070, .083, -.002, .0340, .044]],
  hand: { fat: 1.14, long: .96, palm: [1.03, 1.14], web: .013, tip: .6 },
  head() {
    const skull = egg([0, .658, -.060], [.304, .340, .370]), jaw = egg([0, .315, .040], [.318, .305, .312]), chin = egg([0, .092, .215], [.140, .090, .104]), cheek = egg([.150, .360, .225], [.120, .120, .085]), brow = limb([[0, .640, .305, .040, .036], [.100, .652, .295, .042, .038], [.220, .625, .215, .038, .036]], { side: [0, 1, 0] }), socket = egg([.130, .540, .400], [.092, .062, .078]);
    const bare = (x, y, z) => { let d = melt(.20, skull, jaw)(x, y, z); d = smin(d, chin(x, y, z), .12); d = smin(d, cheek(x, y, z), .10); d = smin(d, brow(x, y, z), .08); return smax(d, -socket(x, y, z), .060); };
    const nose = limb([[0, .620, .320, .024, .020], [0, .510, .368, .032, .032], [0, .428, .428, .047, .046], [0, .408, .416, .048, .040]], { n: 12 }), wing = egg([.046, .406, .372], [.031, .028, .040]), turn = [-.18, .40, -.10], ear = cutOut(egg([.316, .490, -.045], [.030, .112, .072], turn), egg([.350, .497, -.028], [.022, .078, .047], turn), .012);
    return { bare, nose, wing, ear, melts: [.045, .035, .020], neck: limb([[0, -.42, -.150, .232, .232], [0, .02, -.085, .216, .218], [0, .30, -.060, .215, .240]], { n: 10 }), low: -.34 };
  },
};

// ───────────────────────── parts ─────────────────────────
/** Rows of numbers for a mesh; more(x, y, z, out) says what else a vertex knows. */
function part({ V, T }, A, names, more) {
  const k = 4 + names.length, n = V.length / 3, X = new Float32Array(n * k), o = new Float64Array(names.length);
  for (let i = 0; i < n; i++) { const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2]; X[i * k] = x; X[i * k + 1] = y; X[i * k + 2] = z; X[i * k + 3] = A[i]; if (more) { more(x, y, z, o); X.set(o, i * k + 4); } }
  return { X, T: Uint32Array.from(T), k };
}
/** Clean lines across a part, one after the other. list = [[val, { drop, only }], ...]; val(X, at) says where along its row block the number stands: X[at], X[at + 1], ... */
export function cutAt(m, list) {
  const { k } = m; let X = new Float32Array(m.X.length + 4096 * k), n = m.X.length / k, T = m.T, gone = false; X.set(m.X); const M = new Float64Array(k);
  for (const [val, { drop = false, only = null } = {}] of list) {
    const D = new Float64Array(n); let low = false; for (let i = 0; i < n; i++) { const d = val(X, i * k); D[i] = Math.abs(d) < 1e-7 ? 1e-7 : d; if (D[i] < 0) low = true; } if (!low) continue;
    const O = [], cuts = new Map(), mid = (a, b) => { const key = a < b ? a * 4e6 + b : b * 4e6 + a; let v = cuts.get(key); if (v !== undefined) return v; if ((n + 1) * k > X.length) { const Y = new Float32Array(X.length * 2); Y.set(X); X = Y; } const t = D[a] / (D[a] - D[b]); v = n++; for (let q = 0; q < k; q++) X[v * k + q] = lerp(X[a * k + q], X[b * k + q], t); cuts.set(key, v); return v; };
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t], b = T[t + 1], c = T[t + 2], A = D[a] < 0, B = D[b] < 0, C = D[c] < 0; if (A === B && B === C && !(A && drop)) { O.push(a, b, c); continue; }
      if (only) { for (let q = 0; q < k; q++) M[q] = (X[a * k + q] + X[b * k + q] + X[c * k + q]) / 3; if (!only(M, 0)) { O.push(a, b, c); continue; } } if (A === B && B === C) { gone = true; continue; }
      const [p, q, r] = A !== B && A !== C ? [a, b, c] : B !== A && B !== C ? [b, c, a] : [c, a, b], x = mid(p, q), y = mid(p, r), P = D[p] < 0; // p stands alone on its side
      if (drop) gone = true; if (!(drop && P)) O.push(p, x, y); if (!(drop && !P)) O.push(x, q, r, x, r, y);
    } T = O;
  }
  if (!gone) return { X: X.slice(0, n * k), T, k };
  const map = new Int32Array(n).fill(-1), Z = new Float32Array(n * k), U = new Uint32Array(T.length); let z = 0; for (let i = 0; i < T.length; i++) { const v = T[i]; if (map[v] < 0) { map[v] = z; for (let q = 0; q < k; q++) Z[z * k + q] = X[v * k + q]; z++; } U[i] = map[v]; } return { X: Z.slice(0, z * k), T: U, k };
}
/**
 * Into the Builder b, in its present frame. move(X, at, out) places a vertex (default: where it is); paint = a colour or (X, at, tag) => colour; tag(X, middle) = a number for a triangle,
 * asked at its middle: triangles with different numbers do not share colours; bones(X, at, x, y, z) => weights at the placed point (default: b.skin). ao = how much of the baked shade is used.
 */
export function put(b, m, { move = null, paint, tag = null, bones = null, gloss = 0, ao = 1 } = {}) {
  const { X, T, k } = m, n = X.length / k, P = new Float64Array(n * 3), N = new Float64Array(n * 3), o = [0, 0, 0], M = new Float64Array(k), first = b.skin;
  for (let i = 0; i < n; i++) { const at = i * k; if (move) move(X, at, o); else { o[0] = X[at]; o[1] = X[at + 1]; o[2] = X[at + 2]; } P[i * 3] = o[0]; P[i * 3 + 1] = o[1]; P[i * 3 + 2] = o[2]; }
  for (let t = 0; t < T.length; t += 3) { const p = T[t] * 3, q = T[t + 1] * 3, r = T[t + 2] * 3, ux = P[q] - P[p], uy = P[q + 1] - P[p + 1], uz = P[q + 2] - P[p + 2], vx = P[r] - P[p], vy = P[r + 1] - P[p + 1], vz = P[r + 2] - P[p + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; N[p] += x; N[p + 1] += y; N[p + 2] += z; N[q] += x; N[q + 1] += y; N[q + 2] += z; N[r] += x; N[r + 1] += y; N[r + 2] += z; }
  const seen = new Map(), W = bones ? new Array(n) : null, vert = (i, g) => {
    const key = g * 1e6 + i; let v = seen.get(key); if (v !== undefined) return v; const at = i * k, x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; b.paint(typeof paint === 'function' ? paint(X, at, g) : paint, { gloss: typeof gloss === 'function' ? gloss(g) : gloss }); const a = lerp(1, X[at + 3], ao), c = [b.c[0] * lerp(a, 1, .10), b.c[1] * a, b.c[2] * lerp(a, 1, .06)];
    if (bones) { const w = W[i] ||= bones(X, at, x, y, z); b.skin = () => w; } v = b.vert(x, y, z, N[i * 3], N[i * 3 + 1], N[i * 3 + 2], c); seen.set(key, v); return v;
  };
  for (let t = 0; t < T.length; t += 3) { let g = 0; if (tag) { for (let q = 0; q < k; q++) M[q] = (X[T[t] * k + q] + X[T[t + 1] * k + q] + X[T[t + 2] * k + q]) / 3; g = tag(M, 0); } b.tri(vert(T[t], g), vert(T[t + 1], g), vert(T[t + 2], g)); }
  b.skin = first; return b;
}

// ───────────────────────── arms ─────────────────────────
const arms = new WeakMap();
export function armOf(D) {
  let a = arms.get(D.shoulder); if (a) return a; const S = D.shoulder, E = D.elbow, W = D.wrist, sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], len = (v) => Math.hypot(...v), u = sub(E, S), v = sub(W, E), A = len(u), B = len(v); u.forEach((_, i) => { u[i] /= A; v[i] /= B; });
  a = { A, B, at: (t, o = [0, 0, 0]) => { for (let i = 0; i < 3; i++) o[i] = t < A ? S[i] + u[i] * t : E[i] + v[i] * (t - A); return o; },
    t: (x, y, z) => { const p = Math.min(A, (x - S[0]) * u[0] + (y - S[1]) * u[1] + (z - S[2]) * u[2]), q = Math.max(0, (x - E[0]) * v[0] + (y - E[1]) * v[1] + (z - E[2]) * v[2]), d = Math.hypot(x - S[0] - u[0] * p, y - S[1] - u[1] * p, z - S[2] - u[2] * p), e = Math.hypot(x - E[0] - v[0] * q, y - E[1] - v[1] * q, z - E[2] - v[2] * q); return d <= e ? p : A + q; } };
  arms.set(D.shoulder, a); return a;
}

// ───────────────────────── one sex, all its parts ─────────────────────────
const blocks = new WeakMap(), once = (make) => { const known = new Map(); return (key = 'near') => { let v = known.get(key); if (v === undefined) known.set(key, v = make(key)); return v; }; };
export function blockOf(D) {
  let B = blocks.get(D.K); if (B) return B; const M = D.her ? WOMAN : MAN, arm = armOf(D), X0 = D.shoulder[0], Y0 = D.shoulder[1], z0 = -.004;
  const deep = .110, below = [D.K[0][0] - deep - .02, ...D.K[0].slice(1)], trunkF = trunk([below, ...D.K], { round: .012, z0 }), sleeveF = limb(M.sleeve, { ends: [1, 0], n: 24 }), shell = (x, y, z) => { const a = Math.abs(x); return smin(trunkF(a, y, z), sleeveF(a, y, z), lerp(.003, M.melt, ss(M.pit - .03, M.pit + .06, y))); };
  /** How much of a point of the cloth goes with the arm: 0 the trunk, 1 the sleeve, softly in between round the shoulder. */
  const share = (x, y, z, low = null) => { const a = Math.abs(x), up = ss(-.085, .055, (a - X0) - .30 * (y - Y0)); return lerp(low ?? ss(-.020, .010, trunkF(a, y, z) - sleeveF(a, y, z)), up, ss(M.pit - .050, M.pit + .105, y)); };
  const row = curve(D.K), NA = 72, NB = 30, y0 = M.pit - .10, y1 = D.K[D.K.length - 1][0]; let G = null;
  /** How far the cloth stands out of the plain coat at an angle and height, because the sleeve melts into it there. */
  const bulge = (a, y) => {
    if (y <= y0 || y >= y1) return 0; if (!G) { G = new Float32Array((NB + 1) * NA); for (let j = 1; j < NB; j++) for (let i = 0; i < NA; i++) { const h = lerp(y0, y1, j / NB), p = D.base(i / NA * TAU, h), l = Math.hypot(p[0], p[2] - z0) || 1, ux = p[0] / l, uz = (p[2] - z0) / l; let e = 0; for (let q = 0; q < 14 && e < .040; q++) { const d = shell(p[0] + ux * e, h, p[2] + uz * e); if (d > -.0004) break; e -= d; } G[j * NA + i] = Math.min(e, .040); } }
    const f = (y - y0) / (y1 - y0) * NB, j = Math.min(NB - 1, Math.floor(f)), v = f - j, g = ((a / TAU) % 1 + 1) % 1 * NA, i = Math.floor(g) % NA, k = (i + 1) % NA, u = g - Math.floor(g); return lerp(lerp(G[j * NA + i], G[j * NA + k], u), lerp(G[(j + 1) * NA + i], G[(j + 1) * NA + k], u), v);
  };

  const clothNet = once(() => { const w = Math.max(...M.sleeve.map((p) => p[0] + p[3])) + .02, bk = Math.min(...D.K.map((r) => r[3])) - .03, ft = Math.max(...D.K.map((r) => r[2])) + .03; return skinOf({ f: shell, box: [-w, D.K[0][0] - deep, bk, w, D.K[D.K.length - 1][0] + .02, ft], cell: .0118 }); });
  /** Lighter and lighter: fine from the net, near from fine, far from near. Of the lowest edge the far one keeps every third point, or it would creep up to the hem. */
  const clothMesh = once((kind) => { const N = kind === 'fine' ? clothNet() : clothMesh(kind === 'far' ? 'near' : 'fine'), rim = D.K[0][0] - deep + .030; return thinned(N, COUNT.cloth[kind], kind === 'far' ? (i) => N.V[i * 3 + 1] < rim && i % 2 === 0 : null); });
  const lighter = (count) => { const known = {}; const make = (kind, net) => known[kind] ||= thinned(kind === 'far' ? make('near', net) : net, count[kind]); return make; };
  const COUNT = { cloth: { near: D.her ? 2900 : 3100, far: 600, fine: 7600 }, legs: { near: 900, far: 190 }, hand: { near: 700, far: 80 }, head: { near: 2900, far: 440 } };
  const legMesh = lighter(COUNT.legs), headMesh = lighter(COUNT.head);
  B = {
    M, share, bulge, tips: {},
    /** 4 share of the arm · 5 way down the arm · 6, 7 cosine and sine of the angle on the coat · 8, 9, 10 the coat itself at that angle */
    cloth: once((kind) => {
      const m = clothMesh(kind), A = shade(m, shell); return part(m, A, ['arm', 't', 'c', 's', 'x', 'y', 'z'], (x, y, z, o) => {
        const s = share(x, y, z), [w, zf, zb, n] = row(y), rz = z > z0 ? zf - z0 : z0 - zb, u = Math.abs(x) / w, v = Math.abs(z - z0) / rz; let c = u ** (n / 2), q = v ** (n / 2); const l = Math.hypot(c, q) || 1; c = c / l * Math.sign(x); q = q / l * Math.sign(z - z0);
        o[0] = s; o[1] = s > .02 ? arm.t(Math.abs(x), y, z) : 0; o[2] = c; o[3] = q; const p = D.base(Math.atan2(q, c), y); o[4] = p[0]; o[5] = p[1]; o[6] = p[2];
      });
    }),
    legs: once((kind) => {
      const L = limb(M.legs, { ends: [1, 0], n: 24 }), hips = trunk(M.seat, { round: .03, z0 }), f = (x, y, z) => { const a = Math.abs(x); return smin(smin(L(a, y, z), L(-a, y, z), .012), hips(x, y, z), .05); }, y0 = M.legs[M.legs.length - 1][1], w = M.seat[1][1] + .03, net = B.legNet ||= skinOf({ f, box: [-w, y0 - .02, -.14, w, M.seat[3][0] + .02, .13], cell: .0112 });
      const m = legMesh(kind, net); return part(m, shade(m, f), []);
    }),
    /** Left hand, origin on the wrist, in hand units like HAND of anatomy.js. 4 how much of it is finger. Its weights lie beside it: bones[i] = [name, weight, ...] without l or r. */
    hand: once((kind) => handPart(M.hand, COUNT.hand[kind], B)),
    /** The same hand with straight fingers, for skeletons with a bone in every finger. 4 finger or palm · 5 way along the finger, 0 knuckle, 1 tip · 6 which: 0 to 3 from the index, 4 the thumb, -1 wrist and palm. */
    open: once((kind) => handPart(M.hand, COUNT.hand[kind], B, FLAT)),
    /** 4 how far the nose stands out of the face · 5 ear · 6 neck. In head units: chin 0, top .2355. */
    head: once((kind) => {
      const H = B.face(), m = headMesh(kind, H.net), h = HEAD, dark = (x, y, z) => H.skin(x / h, y / h, z / h) * h;
      return part(m, shade(m, dark, .66), ['nose', 'ear', 'neck'], (x, y, z, o) => { const X = Math.abs(x) / h, Y = y / h, Z = z / h, d = H.bare(X, Y, Z); o[0] = X < .16 && Z > .2 && Y > .3 && Y < .72 ? Math.max(0, d) * h : 0; o[1] = X > .22 && Z < .16 && Y > .3 ? ss(.004, .05, d) : 0; o[2] = ss(-.03, .03, d - H.neck(x / h, Y, Z)) * ss(.30, .10, Y); });
    }),
    face: once(() => {
      const H = M.head(), h = HEAD, [kn, kw, ke] = H.melts, skin = (x, y, z) => { const a = Math.abs(x); let d = H.bare(a, y, z); d = smin(d, H.nose(a, y, z), kn); d = smin(d, H.wing(a, y, z), kw); d = smin(d, H.ear(a, y, z), ke); return smin(d, H.neck(x, y, z), .06); };
      const net = skinOf({ f: (x, y, z) => skin(x / h, y / h, z / h) * h, box: [-.44 * h, H.low * h, -.50 * h, .44 * h, 1.04 * h, .62 * h], cell: .0172 * h, ease: 3 });
      // The bare head as (angle, height) => radius round an axis that leans forward to the chin.
      const NA = 96, NV = 56, R = new Float32Array((NV + 1) * NA), axis = (v) => lerp(.055, -.012, ss(.004, .075, v));
      for (let j = 0; j <= NV; j++) { const v = HEAD * j / NV, y = clamp(v / h, .004, .992), zc = axis(v) / h; for (let i = -NA / 4; i <= NA / 4; i++) { const a = i / NA * TAU, c = Math.cos(a), s = Math.sin(a); let lo = 0, hi = .62; if (H.bare(0, y, zc) >= 0) hi = .012; else for (let q = 0; q < 11; q++) { const r = (lo + hi) / 2; if (H.bare(Math.abs(c * r), y, zc + s * r) < 0) lo = r; else hi = r; } R[j * NA + (i + NA) % NA] = R[j * NA + (NA + NA / 2 - i) % NA] = lo * h; } }
      const form = (a, v) => { const f = clamp(v / HEAD) * NV, j = Math.min(NV - 1, Math.floor(f)), q = f - j, g = ((a / TAU) % 1 + 1) % 1 * NA, i = Math.floor(g) % NA, i2 = (i + 1) % NA, p = g - Math.floor(g), r = lerp(lerp(R[j * NA + i], R[j * NA + i2], p), lerp(R[(j + 1) * NA + i], R[(j + 1) * NA + i2], p), q); return [Math.cos(a) * r, v, axis(v) + Math.sin(a) * r]; };
      return { ...H, skin, net, form };
    }),
  };
  blocks.set(D.K, B); return B;
}

const FLAT = [[.02, .04, .13, 0], [.02, .04, .14, 0], [.02, .04, .15, 0], [.02, .04, .16, 0]];
function handPart({ fat, long, palm: [pw, pt], web, tip }, target, B, flat = null) {
  const N = HAND.names, F = {}, side = [0, 0, 1], cuff = .03, tips = flat ? B.openTips = {} : B.tips;
  N.forEach((name, i) => {
    const g = HAND.digit[name], [c0, c1, c2, sp = 0] = (flat || HAND.poses.relaxed.f)[i], a = g.splay + sp, way = (c) => [-Math.sin(c), -Math.cos(a) * Math.cos(c), Math.sin(a) * Math.cos(c)], L = g.L * long, r = g.r * fat, go = (p, d, l) => p.map((q, j) => q + d[j] * l);
    const A = [g.at[0], g.at[1], g.at[2] * pw], Bk = go(A, way(c0), L * .475), Ck = go(Bk, way(c0 + c1), L * .27), T = go(Ck, way(c0 + c1 + c2), Math.max(.004, L * .255 - r * .8)), S0 = [A[0] * .4, A[1] + .034, A[2] * .84];
    const bent = c0 + c1 + c2, up = r * .80; tips[name] = [T[0] + Math.cos(bent) * up, T[1] - Math.sin(bent) * up, T[2], -bent];
    F[name] = limb([[...S0, r * .9], [...A, r * 1.04], [...Bk, r * .98], [...Ck, r * .90], [...T, r * lerp(.66, .84, tip)]], { side, n: 16 });
  });
  const th = HAND.thumb, thumb = limb([[-.002, -.012, .010, .013], [-.0075, -.034, .031, .0150], [-.0135, -.056, .0455, .0118], [-.0205, -.078, .0530, .0104], [-.0265, -.0965, .0560, .0084]].map(([x, y, z, r], i) => [x, y * lerp(1, long, .5), z * lerp(1, pw, .8), r * lerp(fat, 1, i ? 0 : .5)]), { side, n: 16 });
  const heel = limb([[0, cuff, 0, .0245 * pw, .0190 * pt], [0, .004, 0, .0265 * pw, .0180 * pt], [0, -.030, .001, .0365 * pw, .0160 * pt], [0, -.066, .001, .0400 * pw, .0138 * pt], [0, -.082, .001, .0385 * pw, .0120 * pt]], { side, ends: [0, .8], n: 18 });
  const f = (x, y, z) => { let d = 1; if (y < -.03) for (const n of N) d = smin(d, F[n](x, y, z), .0018); d = smin(d, thumb(x, y, z), .003); return smin(d, heel(x, y, z), web); };
  const net = B[flat ? 'openNet' : 'handNet'] ||= skinOf({ f, box: [-.075, -.19 * long, -.055 * pw, .035, cuff + .01, .075 * pw], cell: .0050, twin: false }), m = thinned(net, target), out = part(m, shade(m, f, .5, .5), flat ? ['finger', 'along', 'who'] : ['finger']), n = m.V.length / 3; out.bones = [];
  if (flat) {
    for (let i = 0; i < n; i++) {
      const q = [m.V[i * 3], m.V[i * 3 + 1], m.V[i * 3 + 2]], dt = thumb(...q), O = N.map((name) => [name, F[name](...q)]).sort((a, b) => a[1] - b[1]), own = q[1] > -.012 ? null : dt < O[0][1] - .001 ? 'Thumb' : O[0][0], g = own === 'Thumb' ? th : own && HAND.digit[own], d = own === 'Thumb' ? th.d : g && [0, -Math.cos(g.splay), Math.sin(g.splay)];
      const l = own ? ((q[0] - g.at[0]) * d[0] + (q[1] - g.at[1]) * d[1] + (q[2] - g.at[2] * pw) * d[2]) / (g.L * (own === 'Thumb' ? 1 : long)) : -1; out.X[i * out.k + 6] = own ? own === 'Thumb' ? 4 : N.indexOf(own) : -1; out.X[i * out.k + 4] = own ? ss(-.05, .08, l) : 0; out.X[i * out.k + 5] = l;
    }
    return out;
  }
  for (let i = 0; i < n; i++) {
    const q = [m.V[i * 3], m.V[i * 3 + 1], m.V[i * 3 + 2]], W = ss(cuff - .002, cuff - .035, q[1]); if (W < .99) { out.bones.push(['ForeArm', 1 - W, 'Hand', W]); continue; }
    const dt = thumb(...q), O = N.map((name) => [name, F[name](...q)]).sort((a, b) => a[1] - b[1]); if (dt < O[0][1] - .001) { const t = ss(.004, .036, (q[0] - th.at[0]) * th.d[0] + (q[1] - th.at[1]) * th.d[1] + (q[2] - th.at[2] * pw) * th.d[2]); out.bones.push(['Hand', 1 - t, 'Thumb', t]); continue; }
    const J = JOINT[O[0][0]], fore = O[0][0] === 'Index', to = (A, d) => (q[0] - A[0]) * d[0] + (q[1] - A[1]) * d[1] + (q[2] - A[2] * pw) * d[2], a = ss(-.016, .014, to(J.A, J.d1)), b = ss(-.013, .013, to(J.B, J.d2)); out.X[i * out.k + 4] = a; out.bones.push(['Hand', 1 - a, fore ? 'Index1' : 'Mid1', a * (1 - b), fore ? 'Index2' : 'Mid2', a * b]);
  }
  return out;
}

// ───────────────────────── one face among many ─────────────────────────
/**
 * How the head of one person differs from the plain one: a gentle bending of space, the same for skin, hair and hats. A = face() of anatomy.js. Returns (x, y, z, nose, ear, neck, out).
 */
export function bend(A, { jaw = 0, neck = 1, her = false } = {}) {
  const F = A.F, [j, c, t] = A.w, more = (x, k = her ? .85 : 1.3) => 1 + (x - 1) * k, J = more(j * (1 + jaw)), C = more(c), S = t, L = A.long || 0, noseK = more(F.nose, 1.5), noseW = more(F.noseW, 1.15), full = F.full - .5 * F.hollow + .25, chin = F.chin - 1, ear = more(A.ears.s, 1.2), out = A.ears.out;
  return (x, y, z, n, e, q, o) => {
    const v = y, k = lerp(lerp(J, C, ss(.030, .092, v)), S, ss(.105, .160, v)), w = lerp(k, 1, ss(.185, .230, v)), low = ss(.105, 0, v) * ss(-.045, .010, v); let X = x * lerp(1, w, ss(-.05, .01, v)), Y = y - L * .16 * low - .0022 * chin * low * low, Z = z + L * .05 * low;
    const f = ss(-.02, .05, z); X *= 1 + f * (.050 * full * bell(v - .062, .030) + .035 * F.jowl * bell(v - .030, .020)); Z += f * (.0030 * chin * bell(v - .018, .022) * bell(x, .03) + .0016 * (F.brow - 1) * bell(v - .150, .014) + .0024 * (F.cheek - 1) * bell(v - .088, .018) * bell(Math.abs(x) - .046, .022));
    if (n > 0) { const g = ss(0, .006, n); X *= lerp(1, noseW, g); Z += n * (noseK - 1) + g * F.hump * 1.2 * bell(v - .118, .014); Y += g * F.tip * .0040 * bell(v - .098, .020) - (noseK - 1) * .010 * g * bell(v - .096, .018); }
    if (e > 0) { const s = Math.sign(x), rx = .0760 * s, ry = .1180, rz = -.006; X = lerp(X, X + (X - rx) * (ear - 1) + s * out * Math.max(0, rz - z + .012) * 1.6, e); Y = lerp(Y, ry + (Y - ry) * ear, e); Z = lerp(Z, rz + (Z - rz) * ear, e); }
    if (q > 0 && neck !== 1) { X = lerp(X, X * neck, q); Z = lerp(Z, -.022 + (Z + .022) * neck, q); }
    o[0] = X; o[1] = Y; o[2] = Z; return o;
  };
}
