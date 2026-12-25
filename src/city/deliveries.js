// DELIVERIES. Now and then a courier threads down 7th Avenue for Manu Meals or Beau-na-petite; now and then the Manu Meals van.
// Where everybody is, and what they are doing, is a pure function of the shared clock: each time window is planned once from its
// own seed, round the traffic lights, the queues in flow.js and the walkers in paths.js, and after that it is only read back.
// The cars see them too: flow.js asks onRoad() before it moves anything.
// Vehicles are modelled facing +z on y = 0, midway between the wheels; +x is their left. Couriers use the bones of people.js.
import * as THREE from 'three';
import { PAL, paint, skinDepth } from '../style.js';
import { Builder, mix, ring, rng } from '../kit.js';
import { CURB, CYCLE, FAR_Z, STREETS } from '../layout.js';
import { PEOPLE } from '../people.js';
import { buildWalkers } from '../paths.js';
import { FURNITURE } from './props.js';

const PI = Math.PI, TAU = PI * 2, H = PI / 2, DAY = 172800;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const near = (a, b) => b + Math.atan2(Math.sin(a - b), Math.cos(a - b)); // angle a, written so that it lies next to b
const css = (h) => '#' + h.toString(16).padStart(6, '0');
const hash = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** Smooth curve through rows [t, v0, v1, ...] without overshoot. */
function curve(K) {
  const n = K.length, m = K[0].length - 1, D = [], M = [];
  for (let i = 0; i < n - 1; i++) D.push(Array.from({ length: m }, (_, c) => (K[i + 1][c + 1] - K[i][c + 1]) / (K[i + 1][0] - K[i][0])));
  for (let i = 0; i < n; i++) M.push(Array.from({ length: m }, (_, c) => { if (i === 0) return D[0][c]; if (i === n - 1) return D[n - 2][c]; const a = D[i - 1][c], b = D[i][c]; return a * b <= 0 ? 0 : 2 * a * b / (a + b); }));
  return (t) => {
    if (t <= K[0][0]) return K[0].slice(1); if (t >= K[n - 1][0]) return K[n - 1].slice(1);
    let i = 0; while (t > K[i + 1][0]) i++; const h = K[i + 1][0] - K[i][0], s = (t - K[i][0]) / h, s2 = s * s, s3 = s2 * s, o = [];
    for (let c = 0; c < m; c++) o.push((2 * s3 - 3 * s2 + 1) * K[i][c + 1] + (s3 - 2 * s2 + s) * h * M[i][c] + (3 * s2 - 2 * s3) * K[i + 1][c + 1] + (s3 - s2) * h * M[i + 1][c]); return o;
  };
}

// ═════════════════════════ THE TWO BRANDS ═════════════════════════
// Letters are built on a grid with y up from the baseline. Nothing here uses a font.
const BRAND = { manu: { field: PAL.red, ink: PAL.cream, name: 'Manu Meals' }, beau: { field: PAL.cream, ink: PAL.bottle, name: 'Beau-na-petite' } };

const run = (g, cmds) => { for (const c of cmds) c.length === 0 ? g.closePath() : c.length === 6 ? g.bezierCurveTo(...c) : c.length === 3 ? g.moveTo(c[1], c[2]) : g.lineTo(...c); };
const solid = (cmds) => (g) => { g.beginPath(); run(g, cmds); g.fill('evenodd'); };
const m0 = (x, y) => ['m', x, y];
// MANU MEALS. Capitals 700, lower case 520 with 12 of overshoot. Stems 175, arches 146 to 122: thinner across than down, so the black looks even.
const nHeavy = solid([m0(0, 0), [0, 520], [164, 520], [164, 462], [205, 508, 262, 532, 330, 532], [465, 532, 545, 458, 545, 335], [545, 0], [370, 0], [370, 300], [370, 356, 342, 386, 290, 386], [222, 386, 175, 352, 175, 290], [175, 0], []]);
const HEAVY = {
  M: [720, solid([m0(0, 0), [0, 700], [200, 700], [360, 385], [520, 700], [720, 700], [720, 0], [545, 0], [545, 372], [430, 150], [290, 150], [175, 372], [175, 0], []])],
  a: [475, solid([m0(475, 0), [475, 330], [475, 465, 390, 532, 245, 532], [110, 532, 30, 470, 18, 365], [180, 365], [186, 390, 208, 402, 243, 402], [282, 402, 300, 386, 300, 354], [300, 335], [215, 326], [75, 312, 0, 250, 0, 150], [0, 50, 68, -12, 165, -12], [230, -12, 280, 12, 312, 58], [316, 0], [],
    m0(300, 232), [236, 224], [190, 218, 168, 198, 168, 164], [168, 130, 190, 110, 226, 110], [272, 110, 300, 142, 300, 190], []])],
  n: [545, nHeavy],
  u: [545, (g) => { g.save(); g.translate(545, 520); g.scale(-1, -1); nHeavy(g); g.restore(); }], // the n, turned over
  e: [490, solid([m0(485, 215), [172, 215], [178, 150, 208, 116, 258, 116], [292, 116, 315, 130, 330, 158], [478, 158], [450, 50, 372, -12, 250, -12], [95, -12, 0, 90, 0, 260], [0, 430, 98, 532, 248, 532], [400, 532, 490, 428, 490, 262], [490, 245, 488, 228, 485, 215], [],
    m0(173, 312), [322, 312], [316, 378, 290, 408, 248, 408], [206, 408, 180, 378, 173, 312], []])],
  l: [175, solid([m0(0, 0), [0, 700], [175, 700], [175, 0], []])],
  s: [438, (g) => { g.lineWidth = 132; g.lineCap = 'butt'; g.beginPath(); run(g, [m0(366, 380), [352, 436, 298, 466, 218, 466], [122, 466, 70, 434, 70, 378], [70, 312, 118, 282, 215, 262], [318, 240, 372, 214, 372, 146], [372, 84, 318, 54, 218, 54], [122, 54, 72, 88, 60, 146]]); g.stroke(); }],
};
const setHeavy = (g, word, gaps) => { g.save(); [...word].forEach((c, i) => { HEAVY[c][1](g); g.translate(HEAVY[c][0] + (gaps[i] || 0), 0); }); g.restore(); };
/** The logo. Both lines are 2476 wide, and one idea holds them: the second M stands under the first and they share their two stems. */
function manuLogo(g, x, y, k) {
  g.save(); g.translate(x, y); g.scale(k, -k);
  setHeavy(g, 'Meals', [46, 28, 64, 40]); // 720+490+475+175+438 + 178
  g.save(); g.translate(0, 810); setHeavy(g, 'Manu', [51, 70, 70]); g.restore(); // 720+475+545+545 + 191
  g.fillRect(0, 690, 175, 130); g.fillRect(545, 690, 175, 130); g.restore();
}
/** The short mark: the same two Ms side by side, sharing one stem. 1265 x 700. */
function manuMark(g, x, y, k) { g.save(); g.translate(x, y); g.scale(k, -k); HEAVY.M[1](g); g.translate(545, 0); HEAVY.M[1](g); g.restore(); }

// BEAU-NA-PETITE. One pen, 84 wide, on circles of 522 across. Lower case 500 with 11 of overshoot, capital 720, tail 200.
// Its hyphens lie at the height of the bar of the e, with the same weight, so one quiet line runs through the name.
const pen = (...parts) => (g) => { g.lineWidth = 84; g.lineCap = 'butt'; g.lineJoin = 'miter'; for (const p of parts) { g.beginPath(); p(g); g.stroke(); } };
const bar = (x0, y0, x1, y1) => (g) => { g.moveTo(x0, y0); g.lineTo(x1, y1); }, bowl = (g) => g.arc(261, 250, 219, 0, TAU);
const LIGHT = { // [width, draw, left side, right side]; S straight, R round, O open
  B: [445, pen(bar(42, 0, 42, 720), (g) => { g.moveTo(42, 678); g.lineTo(205, 678); g.arc(205, 531, 147, H, -H, true); g.lineTo(42, 384); }, (g) => { g.moveTo(42, 384); g.lineTo(232, 384); g.arc(232, 213, 171, H, -H, true); g.lineTo(42, 42); }), 'S', 'R'],
  e: [522, pen(bar(42, 250, 519, 250), (g) => g.arc(261, 250, 219, 0, TAU - .72)), 'R', 'R'],
  a: [522, pen(bowl, bar(480, 0, 480, 500)), 'R', 'S'],
  u: [464, pen((g) => { g.moveTo(42, 500); g.lineTo(42, 221); g.arc(232, 221, 190, PI, TAU); g.lineTo(422, 500); }, bar(422, 0, 422, 500)), 'S', 'S'],
  n: [464, pen(bar(42, 0, 42, 500), (g) => { g.moveTo(42, 279); g.arc(232, 279, 190, PI, 0, true); g.lineTo(422, 0); }), 'S', 'S'],
  p: [522, pen(bar(42, -200, 42, 500), bowl), 'S', 'R'],
  t: [290, pen((g) => { g.moveTo(140, 650); g.lineTo(140, 140); g.arc(238, 140, 98, PI, PI * 1.5); g.lineTo(290, 42); }, bar(0, 458, 280, 458)), 'O', 'O'],
  i: [84, (g) => { pen(bar(42, 0, 42, 500))(g); g.beginPath(); g.arc(42, 650, 54, 0, TAU); g.fill(); }, 'S', 'S'],
  '-': [190, pen(bar(0, 250, 190, 250)), 'O', 'O'],
};
const GAP = { SS: 128, SR: 98, RS: 98, RR: 74 }, gapOf = (a, b) => (b ? GAP[LIGHT[a][3] + LIGHT[b][2]] || 72 : 0);
const measure = (word) => [...word].reduce((w, c, i) => w + LIGHT[c][0] + gapOf(c, word[i + 1]), 0);
const setLight = (g, word) => { g.save(); [...word].forEach((c, i) => { LIGHT[c][1](g); g.translate(LIGHT[c][0] + gapOf(c, word[i + 1]), 0); }); g.restore(); };
/** Three lines, 760 apart, breaking after the hyphens: 2592 x 2440. */
function beauLogo(g, x, y, k) { g.save(); g.translate(x, y); g.scale(k, -k); ['petite', 'na-', 'Beau-'].forEach((w, i) => { g.save(); g.translate(0, i * 760); setLight(g, w); g.restore(); }); g.restore(); }
function beauLine(g, x, y, k) { g.save(); g.translate(x, y); g.scale(k, -k); setLight(g, 'Beau-na-petite'); g.restore(); }

/** One sheet with every print on it. Each print sits on its own field colour, so its edge is never seen. */
function artwork() {
  const W = 2048, Hh = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; const g = cv.getContext('2d');
  const put = (x, y, w, h, field, ink, draw) => { g.save(); g.fillStyle = css(field); g.fillRect(x, y, w, h); g.translate(x, y); g.fillStyle = g.strokeStyle = css(ink); draw(); g.restore(); return { r: [(x + 3) / W, 1 - (y + h - 3) / Hh, (x + w - 3) / W, 1 - (y + 3) / Hh], q: (w - 6) / (h - 6) }; };
  const M = BRAND.manu, B = BRAND.beau, line = measure('Beau-na-petite');
  const art = {
    manu: put(0, 0, 1200, 760, M.field, M.ink, () => manuLogo(g, 40, 719, 1120 / 2476)),
    beau: put(1208, 0, 820, 784, B.field, B.ink, () => beauLogo(g, 40, 683, 740 / 2592)),
    mark: put(0, 776, 400, 240, M.field, M.ink, () => manuMark(g, 30, 214, 340 / 1265)),
    line: put(420, 800, 1000, 170, PAL.bottle, PAL.cream, () => beauLine(g, 30, 122, 940 / line)),
  };
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { art, tex: t };
}
/** Lay a print on a curved surface. at(u, v): u to the reader's right, v up. A mirrored print would face away and not be drawn at all. */
function print(b, a, at, n = 8, m = 4, gloss = 0) { // gloss: the same as the surface below, or its edge would show
  const E = .01, [u0, v0, u1, v1] = a.r, id = []; b.paint(0xffffff, { gloss });
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const u = i / n, v = j / m, p = at(u, v), x0 = at(u - E, v), x1 = at(u + E, v), y0 = at(u, v - E), y1 = at(u, v + E);
    const ax = x1[0] - x0[0], ay = x1[1] - x0[1], az = x1[2] - x0[2], bx = y1[0] - y0[0], by = y1[1] - y0[1], bz = y1[2] - y0[2];
    id.push(b.vert(p[0], p[1], p[2], ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx, b.c, [lerp(u0, u1, u), lerp(v0, v1, v)]));
  }
  const w = n + 1; for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const k = j * w + i; b.tri(id[k], id[k + 1], id[k + 1 + w]); b.tri(id[k], id[k + 1 + w], id[k + w]); }
}

// ═════════════════════════ MODELLING TOOLS ═════════════════════════

/** Smooth open skin over a grid of points, facing away from `ref`. */
function sheet(b, G, ref) {
  const R = G.length, n = G[0].length, N = G.map((r) => r.map(() => [0, 0, 0])); let out = 0;
  const acc = (p, q, r, ...T) => {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2], x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    out += x * (p[0] - ref[0]) + y * (p[1] - ref[1]) + z * (p[2] - ref[2]); for (const t of T) { t[0] += x; t[1] += y; t[2] += z; }
  };
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < n - 1; j++) { acc(G[i][j], G[i + 1][j], G[i + 1][j + 1], N[i][j], N[i + 1][j], N[i + 1][j + 1]); acc(G[i][j], G[i + 1][j + 1], G[i][j + 1], N[i][j], N[i + 1][j + 1], N[i][j + 1]); }
  const s = out < 0 ? -1 : 1, v = G.map((r, i) => r.map((p, j) => b.vert(p[0], p[1], p[2], N[i][j][0] * s, N[i][j][1] * s, N[i][j][2] * s))), tri = (p, q, r) => (s > 0 ? b.tri(p, q, r) : b.tri(p, r, q));
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < n - 1; j++) { tri(v[i][j], v[i + 1][j], v[i + 1][j + 1]); tri(v[i][j], v[i + 1][j + 1], v[i][j + 1]); }
}
/** Turned band with an open middle: prof [[radius, y], ...] is closed on itself. */
const hoop = (b, prof, seg) => b.loft([...prof, prof[0]].map(([r, y]) => ring({ y, rx: r, n: seg })), { capStart: false, capEnd: false });
/** Smooth body along z: rows [z, centre y, half width, half height, centre x]. */
const pod = (b, rows, n = 16, pow = 2.6, opts) => b.loft(rows.map(([z, cy, rx, ry, cx = 0]) => ring({ rx, rz: ry, n, pow }).map((p) => [cx + p[0], cy + p[2], z])), opts);
/** Arched strip (mudguard) round an axle in the yz plane, from angle a0 to a1 (0 = forward, 90 degrees = up). */
const guard = (b, y, z, r, a0, a1, w, n) => b.loft(Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n), c = Math.cos(a), s = Math.sin(a); return [[-w, 0], [-w * .55, .014], [w * .55, .014], [w, 0], [w * .55, .008], [-w * .55, .008]].map(([x, o]) => [x, y + s * (r + o), z + c * (r + o)]); }));
/** Round lamp facing e = +1 or -1 along z. */
function lamp(b, e, x, y, z, r, hex, glow, n = 14) {
  b.at({ x, y, z, rx: e * H }, () => { b.paint(PAL.steel, { gloss: .5 }).lathe([[r * 1.02, -.05], [r * 1.12, .012], [r * 1.04, .03], [r * .92, .022]], n); b.paint(hex, { glow, gloss: .3 }).lathe([[r * .94, .018], [r * .74, .036], [r * .38, .046], [.003, .049]], n); });
}
/** Webbing: pts [[y, z, normal y, normal z], ...] at a fixed x. */
const web = (b, x, pts, w, t = .003) => b.loft(pts.map(([y, z, ny, nz]) => [[x - w / 2, y - ny * .002, z - nz * .002], [x + w / 2, y - ny * .002, z - nz * .002], [x + w / 2, y + ny * t, z + nz * t], [x - w / 2, y + ny * t, z + nz * t]]), { flat: true });
const mirror = (b, s, x, y, z, x1, y1, z1) => { b.paint(PAL.soot).tube([[s * x, y, z], [s * lerp(x, x1, .4), lerp(y, y1, .6), z], [s * x1, y1, z1]], .007, 5); b.at({ x: s * (x1 + .02), y: y1 + .02, z: z1 }, () => { pod(b, [[.022, 0, .03, .02], [.012, 0, .062, .042], [-.012, 0, .066, .046]], 12, 3); b.paint(PAL.glassBlue, { gloss: .9 }); b.face(ring({ rx: .058, rz: .038, n: 12, pow: 3 }).map((p) => [p[0], p[2], -.0145]), [0, 0, -1]); }); };
const plateAt = (b, x, y, z, e = -1) => { b.paint(PAL.ink).box({ w: .19, h: .12, d: .012, x, y: y - .06, z, ch: .003 }); b.paint(PAL.ochre, { k: 1.1 }); b.quad([x - .085, y - .048, z + e * .009], [x + .085, y - .048, z + e * .009], [x + .085, y + .048, z + e * .009], [x - .085, y + .048, z + e * .009], [0, 0, e]); };

// ═════════════════════════ BAGS ═════════════════════════
// Both are quilted boxes on a stiff base. Manu Meals: broad, zipped round the lid. Beau-na-petite: taller, a deep flap held by two buckled straps.
const BAG = { manu: { w: .47, h: .44, d: .43, lid: .365, logo: [.38, .345], ly: .213 }, beau: { w: .42, h: .52, d: .41, lid: .43, logo: [.315, .30], ly: .240 } };
const bagHalf = (S, y) => .90 + .10 * ss(0, .045, y) - .02 * ss(S.h - .04, S.h, y) + .014 * Math.sin(PI * clamp(y / S.h)); // padding swells a little in the middle
const flank = (half, across, x, p = 9) => half * Math.pow(Math.max(1e-6, 1 - Math.pow(Math.min(1, Math.abs(x) / across), p)), 1 / p);

function buildBag(brand, lo) {
  const b = new Builder(), S = BAG[brand], C = BRAND[brand], n = lo ? 16 : 40, X = S.w / 2, Z = S.d / 2, manu = brand === 'manu', trim = manu ? mix(PAL.red, PAL.ink, .62) : PAL.bottle, web1 = PAL.soot;
  const loop = (y, o = 0, dy = null) => ring({ y, rx: X * bagHalf(S, y) + o, rz: Z * bagHalf(S, y) + o, n, pow: 9, dy }), sag = (y, k, o) => ring({ y, rx: X * k + o, rz: Z * k + o, n, pow: 9 - 5 * (1 - k), dy: (x, z) => -.012 * (1 - k) - .006 * ss(0, -Z, z) });
  b.paint(web1).box({ w: S.w * .90, h: .016, d: S.d * .90, y: -.004, ch: .006 }); // stiff base
  b.paint(C.field).loft((lo ? [0, .05, S.lid] : [0, .012, .03, .055, .10, .18, .26, .33, S.lid]).map((y) => loop(y)));
  const t = S.h, flap = manu ? 0 : .010, y0 = manu ? S.lid - .001 : S.lid - .055;
  b.paint(C.field, { k: manu ? 1 : .96 }).loft([...(manu ? [loop(y0)] : [loop(y0, -.004), loop(y0, flap), loop(S.lid, flap)]), loop(t - .045, flap), sag(t - .016, .965, flap), sag(t, .90, flap), ...(lo ? [] : [sag(t + .004, .62, flap), sag(t + .001, .3, 0)]), sag(t - .002, .02, 0)], { capStart: false });
  // Reflective strip, sewn round the foot of the bag well under the logo.
  b.paint(mix(PAL.steel, PAL.white, .55), { glow: .22, gloss: .35 }).loft([loop(.044, .0), loop(.045, .0035), loop(.066, .0035), loop(.067, 0)], { capStart: false, capEnd: false });
  const strap = (x, back) => { // over the top, down the front to the middle; on the back only as far as its buckle
    const P = [[back, -Z - flap - .003, 0, -1], [t - .05, -Z - flap - .004, 0, -1], [t - .006, -Z * .93 - flap, .7, -.7], [t + .010, -Z * .6, 1, 0], [t + .006, 0, 1, 0], [t + .010, Z * .6, 1, 0], [t - .002, Z * .93 + flap, .7, .7], [t - .05, Z + flap + .004, 0, 1], [.2, Z + .012, 0, 1]];
    b.paint(web1); web(b, x, P, .030);
  };
  if (!manu) for (const x of [-.115, .115]) strap(x, .402);
  if (lo) return b;
  const piping = (y, o, r) => { const L = loop(y, o); b.tube([...L, L[0]], r, 5, { capStart: false, capEnd: false }); };
  b.paint(trim); piping(.026, .001, .0045); piping(t - .030, flap + .001, .005);
  for (const a of [n / 8, n * 3 / 8, n * 5 / 8, n * 7 / 8]) b.tube([.03, .10, .2, .3, S.lid - .008].map((y) => loop(y, .001)[a]), .0045, 5); // seams at the four corners
  if (manu) { // zip: tape, coil, and its puller on the near corner
    b.paint(web1).loft([loop(S.lid - .013, .0005), loop(S.lid - .012, .004), loop(S.lid + .012, .004), loop(S.lid + .013, .0005)], { capStart: false, capEnd: false });
    b.paint(PAL.steel, { gloss: .4 }); piping(S.lid, .0045, .0032); const q = loop(S.lid, .010)[n * 5 / 8 + 1]; b.box({ w: .014, h: .04, d: .006, x: q[0], y: q[1] - .036, z: q[2], ch: .002 });
  } else for (const x of [-.115, .115]) { b.paint(PAL.ink, { gloss: .2 }).box({ w: .042, h: .038, d: .014, x, y: .393, z: -Z - .020, ch: .004 }); b.paint(web1).box({ w: .026, h: .030, d: .004, x, y: .368 + .003, z: -Z - .009 }); }
  // Shoulder straps folded against the front, and the grab handle on a stitched patch.
  b.paint(web1); for (const x of [-.12, .12]) web(b, x, [[S.lid - .03, Z + .006, 0, 1], [S.lid - .08, Z + .026, .1, 1], [.22, Z + .034, 0, 1], [.12, Z + .022, -.1, 1], [.07, Z + .006, 0, 1]], .045, .008);
  b.box({ w: .20, h: .005, d: .05, y: t + .003, ch: .002 }); b.tube([[-.075, t + .004, 0], [-.068, t + .034, 0], [-.045, t + .047, 0], [0, t + .050, 0], [.045, t + .047, 0], [.068, t + .034, 0], [.075, t + .004, 0]], (u) => .008 + .005 * Math.sin(PI * u), 7);
  return b;
}
function bagPrint(brand, A) {
  const b = new Builder(), S = BAG[brand], a = A[brand], X = S.w / 2, Z = S.d / 2, OFF = .0075;
  const [wb, ws] = S.logo, y = (h, v) => S.ly + (v - .5) * h, f = (yy) => bagHalf(S, yy);
  print(b, a, (u, v) => { const yy = y(wb / a.q, v), x = (.5 - u) * wb; return [x, yy, -flank(Z * f(yy), X * f(yy), x) - OFF]; }, 10, 5); // back
  print(b, a, (u, v) => { const yy = y(ws / a.q, v), z = (.5 - u) * ws; return [flank(X * f(yy), Z * f(yy), z) + OFF, yy, z]; }, 10, 5); // left side
  print(b, a, (u, v) => { const yy = y(ws / a.q, v), z = (u - .5) * ws; return [-flank(X * f(yy), Z * f(yy), z) - OFF, yy, z]; }, 10, 5); // right side
  return b;
}

// ═════════════════════════ TWO WHEELS ═════════════════════════
// pivot + axis: the steering head. hip: middle of the hip joints when seated. grip, phone, rack in vehicle space. feet: ankles on a footboard or pegs.
const RIDE = {
  bicycle: { wr: .34, rear: -.50, front: .58, pivot: [0, .70, .44], axis: [0, .20, -.055], hip: [0, .965, -.25], grip: [.30, 1.03, .30], phone: [0, 1.085, .35], rack: [0, .785, -.68], bb: [0, .29, -.06], arm: .165, px: .12, pose: [.30, .14, .10], ground: [.33, .04], drop: [.045, -.055, .09], tilt: .065, half: [.33, .95], v: 5.5, A: 1.1, B: 1.5 },
  moped: { wr: .215, rear: -.60, front: .72, pivot: [0, .62, .52], axis: [0, .34, -.13], hip: [0, .83, -.20], grip: [.32, 1.00, .33], phone: [0, 1.10, .36], rack: [0, .865, -.80], feet: [.12, .45, .16], pose: [0, .07, .06], ground: [.32, .02], drop: [.03, -.01, .05], tilt: .035, half: [.40, 1.05], v: 6.3, A: 1.5, B: 1.8 },
  motorbike: { wr: .30, rear: -.62, front: .70, pivot: [0, .72, .46], axis: [0, .30, -.12], hip: [0, .89, -.18], grip: [.36, 1.04, .27], phone: [0, 1.11, .34], rack: [0, .915, -.74], feet: [.20, .42, -.16], pose: [.10, .09, .07], ground: [.34, 0], drop: [.03, -.03, .05], tilt: .035, half: [.41, 1.1], v: 6.7, A: 1.7, B: 1.9 },
};

/** Wheel standing across the x axis, centred on its axle. */
function buildWheel(kind, lo) {
  const b = new Builder(), r = RIDE[kind].wr, n = lo ? 14 : 30;
  b.at({ rz: H }, () => {
    if (kind === 'bicycle') {
      b.paint(PAL.ink); hoop(b, Array.from({ length: lo ? 4 : 7 }, (_, i, k = lo ? 4 : 7) => [r - .025 + Math.cos(i / k * TAU) * .025, Math.sin(i / k * TAU) * .024]), n);
      b.paint(PAL.soot, { gloss: .25 }); hoop(b, [[r - .044, -.012], [r - .046, .012], [r - .072, .008], [r - .072, -.008]], n);
      b.paint(PAL.steel, { gloss: .4 }).cyl({ r: .026, h: .11, y: -.055, seg: 8, ch: .006 });
      if (!lo) b.cyl({ r: .075, h: .003, y: .044, seg: 16 }); // brake disc
      const k = lo ? 6 : 16; for (let i = 0; i < k; i++) { const a = i / k * TAU, q = a + (i % 2 ? .5 : -.5); b.tube([[Math.cos(q) * .024, i % 4 < 2 ? .03 : -.03, Math.sin(q) * .024], [Math.cos(a) * (r - .06), 0, Math.sin(a) * (r - .06)]], lo ? .004 : .0022, 3, { capStart: false, capEnd: false }); }
      return;
    }
    const w = kind === 'moped' ? .052 : .056, R = kind === 'moped' ? .135 : .215;
    b.paint(PAL.ink, { k: 1.2 }); hoop(b, [[R, -w * .8], [r - .03, -w], [r - .008, -w * .72], [r, -w * .25], [r, w * .25], [r - .008, w * .72], [r - .03, w], [R, w * .8]], n);
    b.paint(PAL.steel, { gloss: .4, k: .85 }); hoop(b, [[R + .004, -w * .82], [R + .004, w * .82], [R - .022, w * .5], [R - .022, -w * .5]], n); b.cyl({ r: .036, h: .15, y: -.075, seg: 10, ch: .008 });
    if (!lo) { b.paint(PAL.steel, { gloss: .45 }).cyl({ r: R * .72, h: .004, y: w * .9, seg: 18 }); }
    b.paint(PAL.soot, { gloss: .3 }); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; for (const o of [-.09, .09]) b.tube([[Math.cos(a) * .03, 0, Math.sin(a) * .03], [Math.cos(a + o) * (R - .015), 0, Math.sin(a + o) * (R - .015)]], .011, lo ? 4 : 6, { capStart: false, capEnd: false }); }
  });
  return b;
}
const phoneMount = (b, V) => { const [x, y, z] = V.phone; b.paint(PAL.ink).tube([[x, y - .055, z + .02], [x, y - .02, z + .008]], .009, 5); b.at({ x, y: y - .012, z, ry: PI, rx: -.95 }, () => { // screen up and back, to the rider
 b.paint(PAL.ink, { gloss: .3 }).box({ w: .078, h: .155, d: .012, y: -.078, ch: .004 }); b.paint(PAL.glassBlue, { glow: .85, gloss: .2 }).rect(-.034, -.070, .034, .070, .0072); b.paint(PAL.bone, { glow: .8 }).rect(-.028, -.058, .028, -.036, .0084); b.paint(PAL.copper, { glow: .7 }).rect(-.006, -.030, .006, .060, .0084); }); };

/** Everything that does not steer or spin. */
function buildFrame(kind, brand, lo) {
  const b = new Builder(), V = RIDE[kind], n = lo ? 6 : 10, C = BRAND[brand], tint = brand === 'manu' ? PAL.red : mix(PAL.bottle, PAL.copper, .16), T = (p, r, k = n, o) => b.tube(p, r, k, o);
  if (kind === 'bicycle') { // step-through city bike with the battery inside a fat down tube
    const Fr = brand === 'manu' ? PAL.soot : PAL.white, bb = V.bb;
    b.paint(Fr, { gloss: .25 }); T([[0, .72, .432], [0, .655, .375], [0, .47, .20], [0, .345, .05], [0, .30, -.05]], (u) => .034 + .008 * Math.sin(PI * u)); T([[0, .30, -.055], [0, .50, -.125], [0, .69, -.195]], .023); T([[0, .685, .452], [0, .90, .392]], .027);
    T([[0, .565, -.15], [0, .50, .03], [0, .49, .20]], .014, 6); b.at({ z: bb[2], y: bb[1], rz: H }, () => b.cyl({ r: .046, h: .11, y: -.055, seg: 12, ch: .01 }));
    for (const s of [-1, 1]) { T([[s * .035, .295, -.09], [s * .06, .305, -.24], [s * .062, .34, -.50]], .011, 6); T([[s * .02, .62, -.175], [s * .055, .53, -.28], [s * .062, .345, -.49]], .009, 6); }
    b.paint(PAL.steel, { gloss: .45 }); T([[0, .69, -.195], [0, .865, -.252]], .0145, 8);
    b.paint(PAL.ink, { gloss: .12 }); pod(b, [[-.40, .895, .03, .014], [-.385, .894, .072, .024], [-.33, .888, .080, .026], [-.26, .884, .058, .023], [-.18, .885, .030, .019], [-.11, .883, .021, .014], [-.095, .881, .010, .008]], lo ? 8 : 14, 2.3);
    b.paint(PAL.soot); guard(b, .34, V.rear, .358, .42, PI * 1.02, .030, lo ? 6 : 14);
    // Rack: two rails, a tray, struts to the axle.
    b.paint(PAL.ink, { gloss: .2 }); for (const s of [-1, 1]) { T([[s * .06, .755, -.40], [s * .105, .768, -.48], [s * .105, .768, -.88], [s * .06, .768, -.905]], .008, 6); T([[s * .070, .34, -.505], [s * .105, .765, -.60]], .007, 5); T([[s * .070, .34, -.505], [s * .105, .765, -.80]], .007, 5); } T([[0, .60, -.17], [0, .755, -.40]], .008, 5);
    b.box({ w: .30, h: .012, d: .36, y: .770, z: -.68, ch: .004 });
    b.paint(PAL.ink).box({ w: .10, h: .038, d: .026, y: .728, z: -.905, ch: .008 }); b.paint(PAL.red, { glow: 1.5, gloss: .3 }).box({ w: .088, h: .026, d: .012, y: .734, z: -.921, ch: .004 });
    if (lo) return b;
    b.paint(PAL.ink); pod(b, [[-.045, .296, .009, .07, -.052], [-.10, .306, .009, .050, -.056], [-.30, .320, .008, .034, -.066], [-.47, .336, .008, .046, -.070], [-.53, .340, .007, .02, -.070]], 10, 2.4); // chain case, right side
    b.paint(PAL.steel, { gloss: .35 }); T([[.045, .285, -.12], [.058, .20, -.22], [.062, .145, -.285]], .009, 5); // side stand, folded up
    b.paint(tint, { gloss: .3 }).box({ w: .006, h: .034, d: .11, x: .0425, y: .478, z: .21, ch: .001 }); b.box({ w: .006, h: .034, d: .11, x: -.0425, y: .478, z: .21, ch: .001 });
    return b;
  }
  if (kind === 'moped') { // step-through scooter
    b.paint(tint, { gloss: .28 }); pod(b, [[.03, .52, .06, .10], [-.02, .52, .125, .165], [-.22, .54, .158, .175], [-.48, .565, .168, .160], [-.74, .61, .150, .115], [-.92, .645, .105, .066], [-.975, .655, .05, .03]], lo ? 10 : 20, 2.7);
    const shield = (y, w, z, t) => ring({ rx: w, rz: t, n: lo ? 10 : 20, pow: 2.4 }).map((p) => [p[0], y, z + p[2] - .055 * (p[0] / w) ** 2]);
    b.loft([shield(.29, .15, .440, .018), shield(.33, .178, .452, .028), shield(.50, .198, .470, .030), shield(.70, .190, .448, .030), shield(.85, .150, .412, .030), shield(.93, .095, .388, .028), shield(.955, .05, .382, .016)]);
    b.paint(PAL.soot).box({ w: .33, h: .06, d: .44, y: .302, z: .215, ch: .02 }); b.paint(PAL.ink); if (!lo) for (let i = 0; i < 5; i++) b.box({ w: .27, h: .006, d: .026, y: .361, z: .08 + i * .065, ch: .002 });
    b.paint(PAL.soot); pod(b, [[.42, .275, .10, .04], [.1, .262, .14, .05], [-.12, .27, .13, .07], [-.28, .30, .10, .08]], 10, 3); b.at({ x: .085, y: .23, z: -.43, rx: .1 }, () => pod(b, [[.24, .03, .035, .07], [.12, .01, .045, .10], [-.16, .0, .045, .085], [-.21, 0, .03, .05]], 12, 3)); // drive casing
    b.paint(PAL.ink, { gloss: .12 }); pod(b, [[.075, .705, .055, .02], [.05, .717, .092, .036], [-.05, .735, .118, .046], [-.22, .738, .130, .046], [-.42, .752, .137, .048], [-.58, .768, .122, .042], [-.635, .77, .08, .024]], lo ? 10 : 18, 2.6);
    b.paint(PAL.ink, { gloss: .2 }); for (const s of [-1, 1]) T([[s * .07, .74, -.58], [s * .13, .82, -.64], [s * .14, .846, -.70], [s * .14, .846, -1.0], [s * .08, .846, -1.03]], .010, 6); b.box({ w: .38, h: .014, d: .40, y: .846, z: -.80, ch: .005 });
    b.paint(PAL.steel, { gloss: .45 }); T([[-.11, .27, -.18], [-.15, .24, -.34], [-.155, .27, -.52]], .018, 8); b.paint(PAL.soot, { gloss: .3 }); T([[-.155, .262, -.50], [-.158, .275, -.56], [-.158, .31, -.80], [-.158, .318, -.85]], (u) => (u < .1 || u > .95 ? .026 : .045), 12);
    b.paint(PAL.red, { glow: 1.5, gloss: .3 }); pod(b, [[-.955, .655, .078, .030], [-.984, .655, .070, .026], [-.994, .655, .045, .014]], 12, 3); b.paint(PAL.ochre, { glow: .35, gloss: .3 }); for (const s of [-1, 1]) pod(b, [[-.915, .66, .022, .018, s * .125], [-.945, .66, .024, .020, s * .125], [-.957, .66, .012, .010, s * .125]], 8);
    b.paint(PAL.ink); T([[0, .60, -.94], [0, .50, -1.0]], .018, 5); plateAt(b, 0, .475, -1.015); guard(b, V.wr, V.rear, .242, .7, PI * .95, .05, lo ? 5 : 10);
    return b;
  }
  // Light motorbike: tubular frame round one upright cylinder.
  b.paint(PAL.ink, { gloss: .25 }); T([[0, .90, .37], [0, .80, .20], [0, .755, -.10], [0, .775, -.50], [0, .82, -.74]], .022); T([[0, .74, .45], [0, .55, .33], [0, .30, .25], [0, .245, .10], [0, .26, -.18]], .021); for (const s of [-1, 1]) { T([[s * .05, .755, -.12], [s * .075, .50, -.17], [s * .07, .30, -.19]], .016, 6); T([[s * .06, .33, -.18], [s * .085, .315, -.38], [s * .085, .30, -.62]], .018, 7); }
  b.paint(PAL.steel, { gloss: .4 }); for (const s of [-1, 1]) { T([[s * .10, .34, -.56], [s * .10, .70, -.42]], .012, 6); if (!lo) for (let i = 0; i < 7; i++) b.at({ x: s * .10, y: .42 + i * .030, z: -.529 + i * .0117, rx: -.37 }, () => hoop(b, [[.020, 0], [.027, .004], [.020, .008]], 8)); }
  b.paint(PAL.slate, { gloss: .3 }).box({ w: .22, h: .20, d: .34, y: .265, z: .01, ch: .04 }); b.at({ y: .45, z: .09, rx: .22 }, () => { b.paint(PAL.steel, { gloss: .35, k: .85 }).box({ w: .12, h: .22, d: .13, ch: .02 }); if (!lo) for (let i = 0; i < 6; i++) b.box({ w: .17, h: .009, d: .18, y: .02 + i * .032, ch: .003 }); b.box({ w: .13, h: .06, d: .15, y: .21, ch: .02 }); });
  for (const s of [-1, 1]) b.at({ x: s * .11, y: .36, z: .03, rz: -s * H }, () => b.paint(PAL.steel, { gloss: .4 }).lathe([[.085, 0], [.085, .018], [.06, .032], [.004, .036]], lo ? 8 : 16));
  b.paint(PAL.steel, { gloss: .5 }); T([[-.03, .60, .17], [-.06, .55, .27], [-.105, .35, .27], [-.13, .26, .12], [-.14, .28, -.20]], .019, 8); b.paint(PAL.soot, { gloss: .3 }); T([[-.14, .275, -.18], [-.145, .29, -.24], [-.155, .36, -.62], [-.155, .37, -.68]], (u) => (u < .1 || u > .95 ? .024 : .043), 12);
  b.paint(tint, { gloss: .35 }); pod(b, [[.335, .845, .045, .045], [.29, .865, .105, .078], [.17, .895, .138, .090], [.02, .885, .128, .082], [-.09, .845, .088, .056], [-.13, .825, .05, .026]], lo ? 10 : 20, 2.4); b.paint(PAL.steel, { gloss: .5 }).cyl({ r: .032, h: .014, y: .982, z: .17, seg: 12, ch: .004 });
  for (const s of [-1, 1]) { b.paint(PAL.ink).box({ w: .012, h: .05, d: .15, x: s * .131, y: .855, z: .10, ch: .004 }); b.paint(tint, { gloss: .3 }); pod(b, [[-.10, .68, .010, .05, s * .10], [-.22, .69, .018, .085, s * .115], [-.36, .715, .014, .06, s * .105], [-.44, .73, .006, .02, s * .095]], 10); }
  b.paint(PAL.ink, { gloss: .12 }); pod(b, [[-.08, .825, .06, .02], [-.12, .825, .105, .036], [-.30, .820, .135, .040], [-.50, .838, .130, .042], [-.62, .855, .10, .036], [-.665, .86, .06, .018]], lo ? 10 : 18, 2.7);
  b.paint(tint, { gloss: .3 }); pod(b, [[-.56, .81, .09, .028], [-.70, .825, .085, .032], [-.84, .85, .05, .024]], 10, 2.8); b.paint(PAL.red, { glow: 1.5, gloss: .3 }); pod(b, [[-.835, .85, .055, .024], [-.868, .85, .050, .021], [-.878, .85, .03, .01]], 10, 3);
  b.paint(PAL.ink, { gloss: .2 }); for (const s of [-1, 1]) T([[s * .10, .83, -.50], [s * .13, .875, -.56], [s * .13, .894, -.62], [s * .13, .894, -.94], [s * .07, .894, -.97]], .010, 6); b.box({ w: .36, h: .014, d: .40, y: .895, z: -.74, ch: .005 });
  b.paint(PAL.soot); T([[0, .83, -.80], [0, .66, -.90], [0, .52, -.945]], .012, 5); plateAt(b, 0, .585, -.945); guard(b, V.wr, V.rear, .335, .75, PI * .80, .05, lo ? 5 : 10);
  for (const s of [-1, 1]) { b.paint(PAL.ochre, { glow: .35, gloss: .3 }); pod(b, [[-.80, .80, .018, .014, s * .13], [-.83, .80, .022, .018, s * .13], [-.84, .80, .01, .008, s * .13]], 8); b.paint(PAL.ink); T([[s * .12, .325, -.10], [s * .27, .325, -.10]], .013, 6); T([[s * .04, .80, -.81], [s * .12, .80, -.81]], .006, 4); }
  return b;
}

/** Fork, bars, grips, lamp, phone: everything that turns with the front wheel, wheel left out. */
function buildSteer(kind, brand, lo) {
  const b = new Builder(), V = RIDE[kind], n = lo ? 6 : 9, tint = brand === 'manu' ? PAL.red : mix(PAL.bottle, PAL.copper, .16), T = (p, r, k = n, o) => b.tube(p, r, k, o), [gx, gy, gz] = V.grip;
  const grips = (r = .017) => { b.paint(PAL.ink); for (const s of [-1, 1]) T([[s * (gx - .055), gy, gz + .006], [s * (gx - .05), gy, gz + .005], [s * (gx + .055), gy, gz - .005], [s * (gx + .062), gy, gz - .006]], (u) => (u < .1 || u > .95 ? r * .85 : r), 9); if (!lo) for (const s of [-1, 1]) { b.paint(PAL.steel, { gloss: .4 }); T([[s * (gx - .085), gy + .004, gz + .035], [s * (gx - .02), gy - .004, gz + .062], [s * (gx + .045), gy - .006, gz + .052]], .0055, 5); } };
  if (kind === 'bicycle') {
    b.paint(brand === 'manu' ? PAL.soot : PAL.white, { gloss: .25 }); T([[0, .695, .449], [0, .675, .455]], .030); for (const s of [-1, 1]) T([[s * .022, .678, .455], [s * .050, .650, .466], [s * .054, .50, .515], [s * .054, .34, .58]], .0125, 7);
    b.paint(PAL.ink, { gloss: .25 }); T([[0, .88, .397], [0, .985, .366]], .017, 8); T([[0, .985, .366], [0, .998, .395]], .019, 8); T([[-gx - .05, gy, gz - .004], [-gx + .08, gy, gz + .012], [-.10, 1.018, .375], [0, 1.0, .398], [.10, 1.018, .375], [gx - .08, gy, gz + .012], [gx + .05, gy, gz - .004]], .0115, 7);
    grips(); b.paint(PAL.soot); guard(b, .34, V.front, .358, -.12, PI * .74, .029, lo ? 6 : 12);
    b.paint(PAL.ink).tube([[0, .69, .46], [0, .735, .50]], .008, 5); lamp(b, 1, 0, .745, .52, .036, PAL.lamp, 1.5, lo ? 8 : 14);
    if (!lo) { for (const s of [-1, 1]) { b.paint(PAL.ink); T([[s * .17, 1.02, .355], [s * .08, .93, .44], [s * .03, .78, .46]], .0032, 4, { capStart: false, capEnd: false }); } b.paint(PAL.steel, { gloss: .5 }); b.at({ x: .14, y: 1.025, z: .36 }, () => b.lathe([[.021, 0], [.022, .007], [.015, .015], [.002, .018]], 10)); }
  } else if (kind === 'moped') {
    b.paint(PAL.steel, { gloss: .35, k: .8 }); for (const s of [-1, 1]) T([[s * .04, .56, .545], [s * .068, .42, .62], [s * .070, .215, .72]], .017, 8); b.paint(PAL.soot); T([[0, .52, .555], [0, .96, .39]], .024);
    b.paint(tint, { gloss: .28 }); guard(b, V.wr, V.front, .236, .30, PI * .86, .070, lo ? 6 : 14); pod(b, [[.475, .965, .055, .050], [.455, .968, .092, .068], [.40, .985, .130, .062], [.34, .995, .125, .046], [.285, .995, .07, .026]], lo ? 10 : 18, 2.5);
    b.paint(PAL.ink, { gloss: .25 }); T([[-gx - .05, gy, gz - .004], [-gx + .07, gy, gz + .008], [0, gy - .01, .355], [gx - .07, gy, gz + .008], [gx + .05, gy, gz - .004]], .013, 7); grips(.019); lamp(b, 1, 0, .962, .472, .052, PAL.lamp, 1.5, lo ? 8 : 16);
    b.paint(PAL.ochre, { glow: .35, gloss: .3 }); for (const s of [-1, 1]) pod(b, [[.43, .985, .026, .018, s * .125], [.445, .985, .020, .013, s * .125]], 8); b.paint(PAL.bone, { glow: .5 }); b.at({ y: 1.043, z: .335, ry: PI, rx: -.9 }, () => b.rect(-.05, -.014, .05, .014, .004));
    for (const s of [-1, 1]) mirror(b, s, .20, 1.01, .34, .31, 1.20, .31);
  } else {
    for (const s of [-1, 1]) { b.paint(PAL.steel, { gloss: .5 }); T([[s * .082, .96, .368], [s * .082, .56, .537]], .017, 8); b.paint(PAL.soot, { gloss: .3 }); T([[s * .082, .58, .528], [s * .082, .57, .533], [s * .082, .30, .70], [s * .082, .285, .705]], (u) => (u < .1 || u > .95 ? .02 : .025), 9); }
    b.paint(PAL.soot); for (const y of [.93, .74]) b.box({ w: .21, h: .028, d: .075, y, z: .37 + (.95 - y) * .42 + .02, ch: .008 });
    b.paint(PAL.ink, { gloss: .25 }); T([[-gx - .05, gy, gz - .004], [-gx + .09, gy, gz + .012], [-.13, .99, .355], [0, .978, .372], [.13, .99, .355], [gx - .09, gy, gz + .012], [gx + .05, gy, gz - .004]], .0125, 7); grips(.018);
    b.paint(tint, { gloss: .3 }); guard(b, V.wr, V.front, .325, .35, PI * .80, .052, lo ? 6 : 12); b.paint(PAL.soot, { gloss: .3 }); b.at({ y: .845, z: .50, rx: H }, () => b.lathe([[.02, -.075], [.065, -.05], [.090, .0], [.094, .035]], lo ? 8 : 16)); lamp(b, 1, 0, .845, .528, .078, PAL.lamp, 1.5, lo ? 8 : 16);
    b.paint(PAL.ink); b.at({ y: 1.0, z: .40, rx: -.75 }, () => { b.cyl({ r: .042, h: .03, y: 0, seg: 12, ch: .005 }); b.paint(PAL.bone, { glow: .45 }).cyl({ r: .034, h: .002, y: .031, seg: 12 }); });
    b.paint(PAL.ochre, { glow: .35, gloss: .3 }); for (const s of [-1, 1]) pod(b, [[.50, .845, .022, .018, s * .15], [.52, .845, .022, .018, s * .15], [.53, .845, .01, .008, s * .15]], 8);
    for (const s of [-1, 1]) mirror(b, s, .24, 1.035, .29, .315, 1.215, .26);
  }
  if (!lo) phoneMount(b, V); return b;
}
/** Cranks and chainring round the bottom bracket; at angle 0 the left arm points straight up. */
function buildCrank(lo) {
  const b = new Builder(), r = RIDE.bicycle.arm; b.paint(PAL.steel, { gloss: .45, k: .85 });
  for (const s of [1, -1]) b.tube([[s * .062, 0, 0], [s * .068, s * r * .5, 0], [s * .078, s * r, 0], [s * .086, s * r, 0]], (t) => .013 - .004 * t, lo ? 4 : 7);
  if (!lo) b.at({ x: -.058, rz: H }, () => hoop(b, [[.052, -.002], [.062, -.002], [.062, .002], [.052, .002]], 20));
  return b;
}
function buildPedal() { const b = new Builder(); b.paint(PAL.ink).box({ w: .092, h: .020, d: .080, y: -.010, ch: .005 }); b.paint(PAL.ochre, { glow: .15 }); for (const e of [-1, 1]) b.box({ w: .05, h: .010, d: .004, y: -.005, z: e * .0415 }); return b; }

// ═════════════════════════ THE MANU MEALS VAN ═════════════════════════
// One rounded volume, short nose, tall loading space. 4.30 long, 1.78 wide, 1.95 high.
const VAN = { W: .89, h: 2.15, r: .32, Ra: .385, ax: [1.36, -1.24], sill: .28, wb: 2.6 };
const vanTop = curve([[-2.15, 1.74], [-2.10, 1.815], [-2.0, 1.870], [-1.7, 1.915], [-.9, 1.940], [0, 1.945], [.50, 1.930], [.78, 1.870], [1.05, 1.625], [1.42, 1.270], [1.56, 1.180], [1.85, 1.095], [2.06, 1.010], [2.15, .920]]);
const vanIns = (z) => { const f = VAN.h - z, k = VAN.h + z; return f < .5 ? .34 * (1 - Math.sqrt(1 - ((.5 - Math.max(0, f)) / .5) ** 2)) : k < .17 ? .15 * (1 - Math.sqrt(1 - ((.17 - Math.max(0, k)) / .17) ** 2)) : 0; };
const vanTuck = (y) => (y < .62 ? .05 * ((.62 - y) / .34) ** 2 : .085 * ((y - .62) / 1.2) ** 2), vanSide = (y, z) => VAN.W - vanIns(z) - vanTuck(y);
const vanRound = (z) => lerp(.17, .10, clamp((z - 1.2) / .95)), vanEdge = (z) => vanSide(vanTop(z)[0] - vanRound(z), z) - vanRound(z);
const vanRoof = (x, z) => vanTop(z)[0] + .018 * (1 - (x / vanEdge(z)) ** 2);

function buildVan(lo) {
  const b = new Builder(), { h: L, r, Ra, ax, sill } = VAN, red = PAL.red;
  const under = (z) => { for (const c of ax) { const d = Math.abs(z - c); if (d < Ra - .0005) return r + Math.sqrt(Ra * Ra - d * d); } return sill; };
  const zs = [-2.15, -2.142, -2.12, -2.08, -2.02, -1.98, -1.7, -.6, -.2, .2, .5, .64, .78, .9, 1.05, 1.24, 1.42, 1.49, 1.56, 1.65, 1.74, 1.85, 1.95, 2.03, 2.09, 2.13, 2.146, 2.15], nA = lo ? 5 : 10;
  for (const c of ax) { zs.push(c - Ra, c + Ra); for (let i = 0; i <= nA; i++) zs.push(c + (Ra - .001) * Math.cos(PI * i / nA)); }
  zs.sort((p, q) => q - p); const st = zs.filter((z, i) => i === 0 || zs[i - 1] - z > .0004), rows = lo ? [.5, 1] : [.18, .4, .6, .8, 1];
  const rings = st.map((z) => {
    const y0 = under(z), Rr = vanRound(z), yS = vanTop(z)[0] - Rr, x = (y) => vanSide(y, z), e = vanEdge(z), q = [[x(y0) - .10, y0 + .02, z], [x(y0) - .02, y0, z], [x(y0 + .012), y0 + .012, z]];
    for (const f of rows) { const y = lerp(y0 + .012, yS, f); q.push([x(y), y, z]); } for (const a of lo ? [.8] : [.40, .80, 1.18]) q.push([e + Rr * Math.cos(a), yS + Rr * Math.sin(a), z]);
    for (const k of [1, .66, .33]) q.push([e * k, vanRoof(e * k, z), z]); return [...q, [0, vanRoof(0, z), z], ...q.slice().reverse().map((p) => [-p[0], p[1], p[2]])];
  }), last = rings[0].length - 1;
  b.paint(red, { gloss: .24 }).loft(rings, { colorAt: (i, j) => (j === 0 || j === last ? PAL.ink : null) });
  b.paint(PAL.ink).prism([[-.72, 1.85], [-.5, 2.03], [.5, 2.03], [.72, 1.85], [.74, -1.95], [.66, -2.05], [-.66, -2.05], [-.74, -1.95]], .02, .035, { walls: false }); // dark under the car

  // Pieces laid on the skin. side: both flanks, z0(y)..z1(y). wrap: round the nose (e = 1) or tail, d0..d1 back from its end.
  const V = (v) => (typeof v === 'function' ? v : () => v), grid = (a, c, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, c, i / n));
  const side = (z0, z1, y0, y1, o, n = 4, m = 4) => { z0 = V(z0); z1 = V(z1); for (const s of [-1, 1]) sheet(b, grid(y0, y1, m).map((y) => grid(z0(y), z1(y), n).map((z) => [s * (vanSide(y, z) + o), y, z])), [0, (y0 + y1) / 2, (z0(y0) + z1(y0)) / 2]); };
  const off = (e, d, y, o) => { const z = e * (L - d), E = .004, x = vanSide(y, z), dx = vanSide(y, e * (L - d - E)) - vanSide(y, e * (L - Math.max(0, d - E))), dd = d < E ? E + d : 2 * E, l = Math.hypot(dx, dd); return [x + dd / l * o, y, z + e * dx / l * o]; };
  const wrap = (e, d0, d1, y0, y1, o, n = 5) => { for (const s of [-1, 1]) sheet(b, [y0, (y0 + y1) / 2, y1].map((y) => grid(Math.sqrt(d0), Math.sqrt(d1), n).map((q) => { const p = off(e, q * q, y, o); return [s * p[0], p[1], p[2]]; })), [0, (y0 + y1) / 2, e * (L - 1.2)]); };
  const bumper = (e, y0, y1, o, d) => { const P = (y, k) => { const R = grid(Math.sqrt(d), 0, 6).map((q) => off(e, q * q, y, k)); return [...R, ...R.slice().reverse().map((p) => [-p[0], p[1], p[2]])]; }; sheet(b, [P(y0, -.02), P(y0, o * .7), P(y0 + .035, o), P(y1 - .035, o), P(y1, o * .7), P(y1, -.02)], [0, (y0 + y1) / 2, e * (L - 1.4)]); };
  const face = (e, x0, x1, y0, y1, o) => b.quad([x0, y0, e * (L + o)], [x1, y0, e * (L + o)], [x1, y1, e * (L + o)], [x0, y1, e * (L + o)], [0, 0, e]);
  const seam = (P, w = .0045) => { for (const s of [-1, 1]) sheet(b, P.map((p, i) => { const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]), pz = -(c[1] - a[1]) / l * w, py = (c[0] - a[0]) / l * w; return [[s * (vanSide(p[1] + py, p[0] + pz) + .004), p[1] + py, p[0] + pz], [s * (vanSide(p[1] - py, p[0] - pz) + .004), p[1] - py, p[0] - pz]]; }), [0, P[0][1], P[0][0]]); };

  // Glass: windscreen, door windows with the slope of the pillar, two panes in the back.
  const screen = (z0, z1, k, o, hex, g) => { b.paint(hex, g); sheet(b, grid(z0, z1, 5).map((z) => grid(-1, 1, 8).map((u) => { const x = u * vanEdge(z) * k; return [x, vanRoof(x, z) + o * .66, z + o * .75]; })), [0, 0, 0]); };
  screen(.80, 1.44, .995, .006, PAL.ink, { gloss: .3 }); screen(.835, 1.405, .955, .013, PAL.glassDark, { gloss: .85 });
  const pillar = (y) => lerp(1.31, .87, (y - 1.13) / .47);
  b.paint(PAL.ink, { gloss: .3 }); side(.10, (y) => pillar(y) + .035, 1.115, 1.625, .005, 5, 5); b.paint(PAL.glassDark, { gloss: .85 }); side(.135, pillar, 1.15, 1.592, .011, 5, 5);
  for (const s of [-1, 1]) { b.paint(PAL.ink, { gloss: .3 }); face(-1, s * .055, s * .62, 1.16, 1.63, .006); b.paint(PAL.glassDark, { gloss: .8 }); face(-1, s * .085, s * .59, 1.19, 1.60, .012); }
  // Bumpers and sills in dark plastic; round lamps set in the flat of the nose, tall ones on the rear corners.
  b.paint(PAL.soot); bumper(1, .285, .50, .030, .44); bumper(-1, .285, .50, .030, .16); side(-.80, .92, .285, .385, .012, 6, 2);
  for (const s of [-1, 1]) lamp(b, 1, s * .425, .665, L - .004, .088, PAL.lamp, 1.35, lo ? 10 : 20);
  b.paint(PAL.oxblood, { gloss: .3 }); wrap(-1, .0, .15, .80, 1.36, .008); b.paint(PAL.red, { glow: 1.0, gloss: .3 }); wrap(-1, .003, .135, 1.0, 1.335, .015); b.paint(PAL.bone, { gloss: .4 }); wrap(-1, .003, .135, .825, .885, .015);
  plateAt(b, 0, .395, L + .034, 1); plateAt(b, -.36, .66, -L - .010);
  for (const s of [-1, 1]) { b.paint(PAL.ink).tube([[s * .84, 1.12, 1.19], [s * .93, 1.13, 1.20]], .022, 6); b.at({ x: s * .985, y: 1.20, z: 1.20 }, () => { pod(b, [[.075, 0, .035, .05], [.05, 0, .070, .098], [-.01, 0, .082, .115], [-.035, 0, .080, .112]], lo ? 8 : 14, 3); b.paint(PAL.glassBlue, { gloss: .9 }); b.face(ring({ rx: .07, rz: .10, n: 12, pow: 3 }).map((p) => [p[0], p[2], -.0365]), [0, 0, -1]); }); }
  if (lo) return b;
  for (const c of ax) for (const s of [-1, 1]) { b.paint(red, { gloss: .22, k: .8 }); b.tube(Array.from({ length: 13 }, (_, i) => { const a = PI * (.03 + .94 * i / 12), y = r + Math.sin(a) * Ra, z = c + Math.cos(a) * Ra; return [s * (vanSide(y, z) - .005), y, z]; }), .013, 5); }
  b.paint(PAL.ink); seam([[1.10, 1.115], [1.115, .95], [1.06, .74], [.965, .56], [.955, .39]]); seam([[.065, 1.66], [.065, 1.1], [.065, .39]]); seam([[-.075, 1.66], [-.075, 1.1], [-.075, .39]]); seam([[-.12, 1.665], [-.9, 1.665], [-1.93, 1.655]], .006); // doors, and the rail of the sliding one
  face(-1, -.005, .005, .52, 1.70, .004); face(-1, -.70, .70, 1.700, 1.708, .004);
  sheet(b, grid(-1, 1, 10).map((u) => { const z = 1.50 + .10 * (1 - u * u), x = u * vanEdge(1.52) * .97; return [[x, vanRoof(x, z) + .004, z], [x, vanRoof(x, z + .009) + .004, z + .009]]; }), [0, 0, 1]); // bonnet gap
  b.paint(PAL.ink); for (const [z, y] of [[.20, 1.0], [-.19, 1.0]]) for (const s of [-1, 1]) b.box({ w: .024, h: .032, d: .16, x: s * (vanSide(y, z) + .010), y, z, ch: .009 }); b.box({ w: .15, h: .03, d: .025, x: .10, y: 1.02, z: -L - .012, ch: .009 });
  for (const [a, c] of [[.10, .62], [-.50, .02]]) b.tube([[a, vanRoof(a, 1.41) + .022, 1.42], [lerp(a, c, .5), vanRoof(lerp(a, c, .5), 1.36) + .020, 1.375], [c, vanRoof(c, 1.33) + .020, 1.345]], .008, 4);
  b.paint(PAL.soot); b.box({ w: .46, h: .05, d: .02, y: .545, z: L + .002, ch: .008 }); // air slot
  b.paint(PAL.steel, { gloss: .35 }); b.at({ x: -(vanSide(.88, -1.80) + .003), y: .88, z: -1.80, rz: H }, () => b.cyl({ r: .055, h: .006, seg: 14, ch: .002 })); // charging flap
  return b;
}
/** Amber lamps on all four corners, on their own so that they can breathe. */
function buildHazard() {
  const b = new Builder(), L = VAN.h; b.paint(PAL.cab, { glow: 2.2, gloss: .2 });
  for (const e of [1, -1]) for (const s of [-1, 1]) sheet(b, [e > 0 ? .60 : .90, e > 0 ? .74 : .985].map((y) => [.02, .06, .11, e > 0 ? .19 : .135].map((d) => [s * (vanSide(y, e * (L - d)) + (e > 0 ? .010 : .016)), y, e * (L - d + (e > 0 ? .012 : .016))])), [0, .8, 0]);
  return b;
}
function vanPrint(A) {
  const b = new Builder(), L = VAN.h, w = 1.38, a = A.manu, zc = -.96, y = (v) => 1.175 + (v - .5) * w / a.q;
  print(b, a, (u, v) => { const z = zc + (.5 - u) * w; return [vanSide(y(v), z) + .007, y(v), z]; }, 6, 8, .24); print(b, a, (u, v) => { const z = zc + (u - .5) * w; return [-vanSide(y(v), z) - .007, y(v), z]; }, 6, 8, .24);
  const k = A.mark, f = .27, q = .36; print(b, k, (u, v) => [(u - .5) * f, .685 + (v - .5) * f / k.q, L + .006], 1, 1, .24); print(b, k, (u, v) => [.36 - (u - .5) * q, .90 + (v - .5) * q / k.q, -L - .007], 1, 1, .24);
  return b;
}
function buildVanWheel(lo) {
  const b = new Builder(), r = VAN.r, w = .19, n = lo ? 12 : 24; // outer face towards +x
  b.at({ rz: -H }, () => { b.paint(PAL.soot, { k: .85 }); hoop(b, [[r * .68, -w / 2], [r * .95, -w / 2], [r, -w / 2 + .03], [r, w / 2 - .03], [r * .95, w / 2 - .004], [r * .68, w / 2 - .01]], n); b.paint(PAL.steel, { gloss: .35 }).lathe([[r * .69, -w * .3], [r * .69, w / 2 - .008], [r * .62, w / 2 - .02], [r * .52, w / 2 - .002], [r * .20, w / 2 + .008], [.004, w / 2 + .010]], n);
    if (!lo) { b.paint(PAL.ink); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, p = (q, d) => [Math.cos(a + d) * r * q, w / 2 + .012 - .016 * (q - .2) , Math.sin(a + d) * r * q]; b.face([p(.36, -.16), p(.52, -.20), p(.52, .20), p(.36, .16)], [0, 1, 0]); } } });
  return b;
}

// ═════════════════════════ COURIERS ═════════════════════════
// The face comes from the people of the city; everything they wear is made here, on the same bones.
const LOOKS = [
  { brand: 'manu', who: 'man', hat: 'open', skin: mix(PAL.skinA, PAL.umber, .58), hair: null }, { brand: 'manu', who: 'woman', hat: 'open', skin: PAL.skinB, hair: mix(PAL.hairB, PAL.ochre, .30) },
  { brand: 'manu', who: 'woman', hat: 'full', skin: mix(PAL.skinA, PAL.umber, .30), hair: PAL.hairA }, { brand: 'manu', who: 'man', hat: 'full', skin: PAL.skinA, hair: null },
  { brand: 'beau', who: 'woman', hat: 'open', skin: mix(PAL.skinB, PAL.umber, .62), hair: PAL.hairA }, { brand: 'beau', who: 'man', hat: 'open', skin: mix(PAL.skinB, PAL.skinA, .35), hair: null },
  { brand: 'beau', who: 'man', hat: 'full', skin: mix(PAL.skinA, PAL.umber, .40), hair: null }, { brand: 'beau', who: 'woman', hat: 'full', skin: mix(PAL.skinB, PAL.skinA, .5), hair: mix(PAL.hairB, PAL.umber, .5) },
  { brand: 'manu', who: 'woman', hat: 'open', skin: mix(PAL.skinA, PAL.umber, .74), hair: PAL.ink }, { brand: 'manu', who: 'man', hat: 'full', skin: mix(PAL.skinB, PAL.umber, .20), hair: null },
  { brand: 'beau', who: 'man', hat: 'open', skin: mix(PAL.skinA, PAL.umber, .66), hair: null }, { brand: 'beau', who: 'woman', hat: 'full', skin: mix(PAL.skinB, PAL.umber, .40), hair: mix(PAL.hairA, PAL.ink, .4) },
];
const riders = (brand, hat) => LOOKS.flatMap((l, i) => (l.brand === brand && l.hat === hat ? [i] : []));
const joints = (who) => Object.fromEntries(PEOPLE[who].bones.map((k) => [k.name, k.pos]));
const sources = new Map();

/** Head and neck lifted from the finished pedestrian, with this courier's own skin and hair. What a helmet hides is dropped. */
function copyHead(b, L, lo, J, headS) {
  const key = L.who + lo, bones = PEOPLE[L.who].bones, id = (n) => bones.findIndex((k) => k.name === n); if (!sources.has(key)) sources.set(key, PEOPLE[L.who].build(lo ? 1 : 0));
  const s = sources.get(key), P = s.P.a, N = s.N.a, C = s.C.a, F = s.F.a, S = s.S.a, I = s.I.a, iH = id('head'), iN = id('neck'), cut = J.head[1] - .030 + .200 * headS, map = new Map();
  const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, from = lin(L.who === 'man' ? PAL.skinA : PAL.skinB), to = lin(L.skin), h0 = lin(PAL.hairB), h1 = L.hair == null ? null : lin(L.hair);
  const has = (v) => { let w = 0; if (S[v * 4] === iH || S[v * 4] === iN) w += S[v * 4 + 2]; if (S[v * 4 + 1] === iH || S[v * 4 + 1] === iN) w += S[v * 4 + 3]; return w > .05; };
  let W = null; b.skin = () => W;
  const vert = (v) => {
    if (map.has(v)) return map.get(v);
    let c = [C[v * 4] / 65535, C[v * 4 + 1] / 65535, C[v * 4 + 2] / 65535]; const q = c[2] / Math.max(c[0], 1e-4);
    if (c[0] > .22 && q > .12 && q < .5) c = c.map((x, i) => Math.min(1, x * to[i] / from[i])); else if (h1 && L.who === 'woman' && c[0] > .05 && c[0] < .45 && q <= .13) c = c.map((x, i) => Math.min(1, x * h1[i] / h0[i]));
    W = [S[v * 4], S[v * 4 + 2], S[v * 4 + 1], S[v * 4 + 3]]; b.glow = F[v * 2]; b.gloss = F[v * 2 + 1];
    const n = b.vert(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], N[v * 4] / 127, N[v * 4 + 1] / 127, N[v * 4 + 2] / 127, c); map.set(v, n); return n;
  };
  for (let i = 0; i < s.I.n; i += 3) { const p = I[i], q = I[i + 1], r = I[i + 2]; if (!has(p) || !has(q) || !has(r)) continue; if (P[p * 3 + 1] > cut && P[q * 3 + 1] > cut && P[r * 3 + 1] > cut) continue; b.tri(vert(p), vert(q), vert(r)); }
}

function helmet(b, L, lo) { // head units: chin 0, crown .2355
  const shell = L.brand === 'manu' ? PAL.red : PAL.cream, trim = L.brand === 'manu' ? PAL.cream : PAL.bottle, open = L.hat === 'open', n = lo ? 12 : 26;
  const [rx, rz, y0, hh, tilt] = open ? [.102, .124, .150, .116, .16] : [.113, .134, .142, .134, .20], zc = -.006, dome = (f, o = 0) => ring({ y: y0 + (hh + o) * Math.sin(f), z: zc, rx: Math.max(.001, (rx + o) * Math.cos(f)), rz: Math.max(.001, (rz + o) * Math.cos(f)), n, dy: (px, pz) => pz * tilt * Math.cos(f) });
  b.paint(shell, { gloss: open ? .16 : .32 }).loft([ring({ y: y0 + .014, z: zc, rx: rx - .018, rz: rz - .018, n, dy: (px, pz) => pz * tilt }), ring({ y: y0 - .006, z: zc, rx: rx - .010, rz: rz - .010, n, dy: (px, pz) => pz * tilt }), ...(lo ? [0, .5, 1, 1.4] : [0, .16, .36, .6, .86, 1.1, 1.32, 1.5]).map((f) => dome(f))], { capStart: false, colorAt: (i) => (i === 0 ? PAL.ink : i === 1 ? trim : null) });
  const on = (x, z, o) => [x, y0 + hh * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - (z / rz) ** 2)) + z * tilt * .35 + o, zc + z];
  if (open) { // air slots, ear straps, clip under the chin
    if (!lo) { b.paint(PAL.ink); for (const [x, a, c] of [[0, -.02, .085], [.030, -.035, .080], [-.030, -.035, .080], [.058, -.045, .060], [-.058, -.045, .060]]) b.tube(Array.from({ length: 7 }, (_, i) => on(x * (1 - .12 * i / 6), lerp(a, c, i / 6), -.0035)), (t) => .0015 + .0065 * Math.sin(PI * clamp(t, .04, .96)), 6); }
    b.paint(PAL.ink); for (const s of [-1, 1]) { b.tube([[s * .086, .150, .040], [s * .0800, .090, .018], [s * .0660, .030, .030], [s * .030, -.006, .040]], .0028, 4); b.tube([[s * .086, .138, -.045], [s * .0800, .090, .018]], .0028, 4); } b.tube([[.032, -.006, .040], [0, -.012, .044], [-.032, -.006, .040]], .0036, 4);
    return;
  }
  // Open-face scooter helmet: cheeks and nape as one thick wall, visor pushed up over the brow.
  const m = lo ? 9 : 20, ae = .42, wall = (y, k, w) => { const o = [], pt = (a, q) => { const c = Math.cos(a), s = Math.sin(a), z = s * (rz * k - q); return [c * (rx * k - q), y + z * tilt, zc + z]; }; for (let j = 0; j <= m; j++) o.push(pt(ae - (PI + 2 * ae) * j / m, 0)); for (let j = m; j >= 0; j--) o.push(pt(ae - (PI + 2 * ae) * j / m, w)); return o; };
  b.paint(shell, { gloss: .32 }).loft([[.044, .90, .012], [.040, .945, .022], [.056, .985, .026], [.095, 1.0, .026], [.146, 1.0, .026]].map((r) => wall(...r)), { colorAt: (i) => (i === 0 ? PAL.ink : null) });
  b.paint(PAL.glassDark, { gloss: .8 }); b.loft(Array.from({ length: lo ? 7 : 15 }, (_, i, N = lo ? 7 : 15) => { const a = lerp(.36, PI - .36, i / (N - 1)), c = Math.cos(a), s = Math.sin(a), k = Math.sin(PI * i / (N - 1)) ** .5; return [[.006, .172], [.010, .172], [.024 + .012 * k, .172 + .058 * k + .004], [.020 + .012 * k, .172 + .058 * k + .004]].map(([o, y]) => [c * (rx + o), y + s * rz * tilt, zc + s * (rz + o)]); }));
  b.paint(PAL.steel, { gloss: .4 }); for (const s of [-1, 1]) b.at({ x: s * (rx + .003), y: .182, z: .046, rz: -s * H }, () => b.lathe([[.014, -.006], [.014, .008], [.008, .012], [.001, .013]], 10));
  b.paint(PAL.ink); b.tube([[.092, .055, .035], [.060, .004, .040], [0, -.012, .046], [-.060, .004, .040], [-.092, .055, .035]], .0045, 5);
}

/** Leg of the way from shoulder over elbow to wrist: point and direction t metres along. */
function armAt(J, t) {
  const S = J.lUpperArm, E = J.lForeArm, W = J.lHand, d = (a, c) => { const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], l = Math.hypot(...v); return [v.map((x) => x / l), l]; }, [u, l] = d(S, E), [w] = d(E, W), k = ss(l - .05, l + .05, t);
  const p = t < l ? S.map((x, i) => x + u[i] * t) : E.map((x, i) => x + w[i] * (t - l)), q = u.map((x, i) => lerp(x, w[i], k)), m = Math.hypot(...q); return { p, d: q.map((x) => x / m) };
}
const sleeve = (b, J, rows, n, opts) => b.loft(rows.map(([t, rx, rz]) => { const { p, d } = armAt(J, t), l = Math.hypot(1 - d[0] * d[0], d[0] * d[1], d[0] * d[2]), u = [(1 - d[0] * d[0]) / l, -d[0] * d[1] / l, -d[0] * d[2] / l], v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]; return Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a) * rx, s = Math.sin(a) * rz; return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]; }); }), opts);

function buildCourier(L, lo, A) {
  const b = new Builder(), art = new Builder(), J = joints(L.who), I = Object.fromEntries(PEOPLE[L.who].bones.map((k, i) => [k.name, i])), pair = (a, c, t) => [I[a], 1 - t, I[c], t], man = L.who === 'man', manu = L.brand === 'manu', headS = man ? 1.06 : .99;
  const Yh = J.lThigh[1], Yk = J.lShin[1], Ya = J.lFoot[1], Ys = J.lUpperArm[1], Yc = J.chest[1], Yp = J.spine[1], hx = J.lThigh[0], B = Ys - Yh, k = man ? 1 : .90;
  const coat = manu ? PAL.red : PAL.bottle, second = manu ? PAL.soot : PAL.cream, pants = manu ? PAL.soot : mix(PAL.slate, PAL.navy, .55), glove = manu ? PAL.ink : mix(PAL.umber, PAL.ink, .45), shine = mix(PAL.steel, PAL.white, .5), n = lo ? 12 : 30;

  copyHead(b, L, lo, J, headS);
  b.skin = () => [I.head, 1, 0, 0]; b.at({ y: J.head[1] - .030, z: .010, s: headS }, () => helmet(b, L, lo));

  // Short riding jacket: loose at the back, gathered at the hem, stand-up collar.
  const torso = (x, y) => (y < (Yp + Yc) / 2 ? pair('root', 'spine', ss(Yp - .06, Yp + .06, y)) : pair('spine', 'chest', ss(Yc - .07, Yc + .07, y)));
  const wide = (f) => (man ? 1 : lerp(.94, .83, clamp(f)) - .05 * Math.exp(-(((f - .32) / .14) ** 2))), deep = man ? 1 : .88;
  const K = curve([[-.16, .160, .116, .140, 2.4], [-.12, .170, .124, .148, 2.4], [0, .176, .130, .152, 2.4], [.14, .171, .129, .142, 2.4], [.30, .165, .127, .128, 2.5], [.48, .173, .133, .130, 2.6], [.66, .187, .136, .142, 2.6], [.82, .197, .128, .145, 2.6], [.93, .199, .114, .138, 2.5], [1.03, .190, .094, .122, 2.4], [1.085, .160, .076, .104, 2.3], [1.124, .114, .062, .088, 2.2], [1.15, .080, .056, .078, 2.1]]);
  const shape = (y) => { const f = (y - Yh) / B, [w, zf, zb, p] = K(f), q = wide(f); return [w * q, zf * deep, zb * deep, p]; }, hoopAt = (f, o = 0) => { const y = Yh + B * f, [w, zf, zb, p] = shape(y); return ring({ y, z: -.004, rx: w + o, rz: 1, front: zf + o, back: zb + o, n, pow: p }); };
  const front = (x, y, o = 0) => { const [w, zf, , p] = shape(y); return -.004 + flank(zf, w, x, p) + o; }, back = (x, y, o = 0) => { const [w, , zb, p] = shape(y); return -.004 - flank(zb, w, x, p) - o; };
  const F = lo ? [-.12, .14, .48, .82, 1.03, 1.124] : [-.15, -.125, -.06, 0, .07, .14, .22, .30, .39, .48, .57, .66, .74, .82, .88, .93, .98, 1.03, 1.06, 1.085, 1.105, 1.124, 1.14];
  b.skin = torso; b.paint(coat).loft([hoopAt(-.10, -.022), hoopAt(F[0], -.010), ...F.map((f) => hoopAt(f, f < -.05 && f > -.14 && !lo ? .003 : 0))], { capStart: false, colorAt: (i) => (i < 2 ? PAL.ink : !manu && i - 2 < F.length && F[i - 2] > .86 ? second : null) });
  b.paint(coat, { k: .72 }).loft([hoopAt(-.152, -.001), hoopAt(-.150, .005), hoopAt(-.090, .004), hoopAt(-.086, -.002)], { capStart: false, capEnd: false }); // ribbed waistband
  const yN = J.neck[1], col = (y, r, o = 0) => ring({ y, z: -.016, rx: r * k + o, rz: r * k * .96 + o, n: lo ? 10 : 20, dy: (px, pz) => -pz * .30 });
  b.paint(manu ? coat : second).loft(lo ? [col(yN - .005, .080), col(yN + .050, .070), col(yN + .030, .058)] : [col(yN - .020, .088), col(yN + .004, .078), col(yN + .030, .073), col(yN + .052, .0715), col(yN + .056, .068), col(yN + .050, .0645), col(yN + .010, .062)], { capStart: false, capEnd: false, colorAt: (i) => (i > (lo ? 1 : 4) ? PAL.ink : null) });
  if (!lo) {
    const line = (x0, x1, f0, f1, o, m = 14) => sheet(b, Array.from({ length: m + 1 }, (_, i) => { const y = Yh + B * lerp(f0, f1, i / m); return [x0, x1].map((x) => [x, y, front(x, y, o)]); }), [0, Yc, -.3]);
    b.paint(PAL.ink); line(-.006, .006, -.14, 1.10, .003); b.paint(PAL.steel, { gloss: .4 }); line(-.0022, .0022, -.14, 1.10, .0046); // zip
    b.box({ w: .009, h: .028, d: .005, y: Yh + B * .93, z: front(0, Yh + B * .93, .006), ch: .002 });
    b.paint(coat, { k: .70 }); for (const s of [-1, 1]) sheet(b, [0, .25, .5, .75, 1].map((t) => { const y = Yh + B * lerp(.08, .30, t), x = s * lerp(.128, .092, t) * wide(.2); return [-.005, .005].map((d) => [x + d, y, front(x + d, y, .003)]); }), [0, Yc, -.3]); // slanted pockets
    b.paint(shine, { glow: .22, gloss: .3 }); sheet(b, [.905, .945].map((f) => Array.from({ length: 13 }, (_, i) => { const y = Yh + B * (f - .10), x = lerp(-.150, .150, i / 12) * wide(.8); return [x, y, back(x, y, .003)]; })), [0, Yc, .3]); // reflective band across the back
  }
  // Prints: small on the left breast, a little larger between the shoulder blades, below the reflective band.
  art.skin = torso; const a = manu ? A.mark : A.line, w1 = (manu ? .066 : .120) * (man ? 1 : .9), w2 = (manu ? .150 : .235) * (man ? 1 : .86), cx = .083 * wide(.7), y1 = Yh + B * .72, y2 = Yh + B * .62;
  print(art, a, (u, v) => { const x = cx + (u - .5) * w1, y = y1 + (v - .5) * w1 / a.q; return [x, y, front(x, y, .006)]; }, 5, 2); print(art, a, (u, v) => { const x = (.5 - u) * w2, y = y2 + (v - .5) * w2 / a.q; return [x, y, back(x, y, .006)]; }, 8, 3);

  // Seat of the trousers hangs from the pelvis; the legs run on from inside it.
  b.skin = () => [I.root, 1, 0, 0]; b.paint(pants).loft([[.07, .158, .112, .128, 2.4], [0, .164, .116, .140, 2.4], [-.05, .160, .110, .142, 2.4], [-.095, .128, .090, .118, 2.3], [-.125, .070, .055, .072, 2], [-.135, .02, .02, .025, 2]].map(([y, w, f, z, p]) => ring({ y: Yh + y, z: -.004, rx: w * (man ? 1 : .95), rz: 1, front: f * deep, back: z * deep, n: lo ? 10 : 20, pow: p })));
  const legs = [[-.10, .072, .084], [.06, .080, .092], [.35, .075, .084], [.68, .065, .073], [.86, .060, .068], [.95, .059, .068, .003], [1.03, .057, .065, .003], [1.13, .055, .063, -.003], [1.38, .054, .064, -.006], [1.66, .048, .056, -.004], [1.84, .043, .050], [1.90, .0465, .0535], [1.965, .0455, .0525], [1.975, .042, .049], [1.93, .030, .036]];
  const arms = [[-.046, .012, .014], [-.040, .036, .042], [-.025, .057, .064], [-.004, .067, .073], [.02, .0655, .072], [.08, .061, .067], [.16, .0565, .062], [.24, .0525, .058], [.275, .0505, .055], [.30, .052, .058], [.33, .0495, .054], [.38, .048, .052], [.42, .0465, .050], [.46, .0445, .048], [.505, .0405, .044], [.512, .042, .0455], [.540, .042, .0455], [.545, .038, .041], [.525, .028, .031]], reach = (Math.hypot(...J.lForeArm.map((x, i) => x - J.lUpperArm[i])) + Math.hypot(...J.lHand.map((x, i) => x - J.lForeArm[i]))) / .567;
  const upper = [[-.078, .020, .030, .056], [-.070, .031, .030, .080], [-.048, .037, .029, .098], [-.012, .0375, .028, .108], [.022, .0375, .026, .103], [.055, .040, .022, .082, -.001], [.095, .0455, .018, .062, -.003], [.140, .0455, .017, .054, -.005], [.172, .038, .018, .048, -.006], [.193, .025, .020, .040, -.007], [.201, .011, .023, .033, -.007]];
  const sole = [[-.090, .022, .006, .034], [-.080, .036, .001, .036], [-.030, .042, 0, .034], [.030, .042, 0, .031], [.070, .047, 0, .027, -.001], [.105, .0505, 0, .025, -.003], [.150, .0495, .001, .025, -.005], [.182, .041, .005, .027, -.006], [.203, .027, .011, .031, -.007], [.213, .011, .017, .032, -.007]], fs = man ? 1 : .90;
  for (const s of [1, -1]) {
    const S = s > 0 ? 'l' : 'r', mir = (fn) => b.at({ sx: s }, fn);
    // Sleeves, a coloured forearm, a reflective ring above the elbow.
    b.skin = (x, y) => { const E = J.lForeArm[1]; return y > (Ys + E) / 2 ? pair('chest', S + 'UpperArm', .4 + .6 * ss(Ys + .05, Ys - .06, y)) : pair(S + 'UpperArm', S + 'ForeArm', ss(E + .05, E - .05, y)); };
    const rows = (lo ? [0, 2, 4, 6, 8, 9, 11, 14, 16, 18].map((i) => arms[i]) : arms).map(([t, rx, rz]) => [t * reach, rx * k, rz * k]), split = lo ? 6 : 11;
    mir(() => {
      b.paint(coat); sleeve(b, J, rows, lo ? 7 : 14, { capEnd: false, colorAt: (i) => (i === rows.length - 1 ? PAL.ink : manu ? (i >= split ? second : null) : i <= (lo ? 1 : 3) ? second : i >= rows.length - (lo ? 2 : 5) ? mix(coat, PAL.ink, .4) : null) });
      b.paint(shine, { glow: .22, gloss: .3 }); const band = (t, q) => [t * reach, (.0575 + q) * k, (.0635 + q) * k]; sleeve(b, J, [band(.165, -.004), band(.166, .0025), band(.192, .0015), band(.193, -.005)], lo ? 7 : 14, { capStart: false, capEnd: false });
      // Padded glove, closed round a grip that would lie along z.
      b.skin = (x, y) => { const W = J.lHand[1]; return pair(S + 'ForeArm', S + 'Hand', ss(W + .03, W - .012, y)); };
      b.at({ x: J.lHand[0], y: J.lHand[1], z: J.lHand[2], s: man ? .98 : .87 }, () => {
        const R = ([y, rx, rz, x = 0, z = 0]) => ring({ x, y, z, rx, rz, n: lo ? 7 : 12, pow: 2.5 });
        b.paint(glove).loft([[.050, .031, .035], [.047, .034, .038], [.018, .030, .034], [.004, .0245, .031], [-.028, .0225, .040, 0, .002], [-.060, .0215, .045, 0, .001], [-.084, .0195, .045, -.001], [-.097, .013, .040, -.004]].filter((_, i) => !lo || i % 2 === 1).map(R));
        if (lo) { b.loft([[-.086, .016, .042, -.004], [-.116, .015, .040, -.016], [-.118, .012, .036, -.046], [-.088, .012, .034, -.060], [-.072, .008, .028, -.054]].map(R)); return; }
        for (const [z, r, d] of [[.032, .0118, 0], [.0105, .0124, -.004], [-.0115, .0118, -.002], [-.0325, .0104, .004]]) b.tube([[0, -.082, z], [-.004, -.104 + d, z], [-.022, -.121 + d, z], [-.046, -.117 + d, z], [-.060, -.096, z], [-.054, -.075, z]], (t) => r * (t > .95 ? .7 : 1), 7);
        b.tube([[-.006, -.018, .026], [-.018, -.052, .046], [-.038, -.084, .048], [-.056, -.104, .034], [-.066, -.110, .014]], (t) => .0165 - .005 * t, 7);
        b.paint(manu ? PAL.red : PAL.cream); b.at({ x: .0225, y: -.062, rz: -.02 }, () => pod(b, [[.036, 0, .004, .010], [.030, 0, .006, .016], [-.030, 0, .006, .016], [-.036, 0, .004, .010]], 8, 3)); // knuckle pad
        b.paint(PAL.steel, { k: .8 }); b.box({ w: .006, h: .018, d: .040, x: .033, y: .020, ch: .002 }); // cuff tab
      });
      // Trousers with room at the knee and a gathered cuff.
      b.skin = (x, y) => (y > Yh - .13 ? pair('root', S + 'Thigh', ss(Yh + .055, Yh - .065, y)) : pair(S + 'Thigh', S + 'Shin', ss(Yk + .058, Yk - .058, y)));
      b.paint(pants).loft((lo ? [0, 1, 3, 5, 6, 8, 10, 12, 14].map((i) => legs[i]) : legs).map(([t, rx, rz, z = 0]) => ring({ x: hx, y: t < 1 ? lerp(Yh, Yk, t) : lerp(Yk, Ya, t - 1), z, rx: rx * k, rz: rz * k, n: lo ? 8 : 14 })), { capEnd: false });
      if (!lo) { b.paint(manu ? PAL.red : PAL.cream); sheet(b, [.12, .35, .6, .8].map((t) => { const y = lerp(Yh, Yk, t), r = lerp(.082, .063, t) * k; return [-.006, .006].map((z) => [hx + Math.sqrt(r * r - z * z) + .003, y, z]); }), [hx, Yh, 0]); }
      b.skin = (x, y) => pair(S + 'Shin', S + 'Foot', ss(Ya + .06, Ya, y)); b.paint(manu ? PAL.cream : PAL.ink); b.loft([[.150, .034], [.110, .035], [.070, .037]].map(([y, r]) => ring({ x: hx, y, z: -.004, rx: r * k, rz: r * k * 1.15, n: lo ? 6 : 12 })));
      // Runners: one upper, thick pale sole, laces, a coloured heel.
      b.skin = (x, y, z) => pair(S + 'Foot', S + 'Toe', ss(J.lToe[2] - .02, J.lToe[2] + .02, z));
      const U = lo ? upper.filter((_, i) => i % 2 === 0) : upper, Q = lo ? sole.filter((_, i) => i % 3 === 0) : sole, m = lo ? 6 : 12;
      b.paint(manu ? PAL.ink : PAL.white, { gloss: .10 }).loft(U.map(([z, w, y0, yT, dx = 0]) => Array.from({ length: m }, (_, j) => { const an = j / m * TAU, sn = Math.sin(an), cs = Math.cos(an); return [hx + dx + Math.sign(cs) * Math.abs(cs) ** .8 * w * fs, sn > 0 ? y0 + (yT - y0) * sn ** .85 : y0 + sn * .004, z * fs]; })), { colorAt: (i) => (U[i][0] < -.045 ? (manu ? PAL.red : PAL.copper) : null) });
      b.paint(manu ? PAL.cream : PAL.bone).loft(Q.map(([z, w, y0, yT, dx = 0]) => [[hx + dx + w * fs * .96, y0, z * fs], [hx + dx + w * fs, (y0 + yT) / 2, z * fs], [hx + dx + w * fs * .95, yT, z * fs], [hx + dx - w * fs * .95, yT, z * fs], [hx + dx - w * fs, (y0 + yT) / 2, z * fs], [hx + dx - w * fs * .96, y0, z * fs]]));
      if (!lo) { b.paint(manu ? PAL.bone : PAL.slate); for (let i = 0; i < 4; i++) { const z = .028 + i * .019, y = lerp(.0995, .069, i / 3); b.tube([[hx - .017 - .002 * i, y - .003, z * fs], [hx, y + .004, z * fs], [hx + .017 + .002 * i, y - .003, z * fs]], .0028, 4); } }
    });
  }
  return { b, art };
}

// ═════════════════════════ BODY: POSES AND LIMBS ═════════════════════════
const v3 = () => new THREE.Vector3(), qt = () => new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ');
const euler = (q, x, y = 0, z = 0) => q.setFromEuler(eu.set(x, y, z, 'YXZ'));
/** A pose: pelvis, spine chain, and the four ends of the limbs (left hand, right hand, left foot, right foot) with a hint where the elbow or knee points. */
class Body { constructor() { this.pel = v3(); this.pq = qt(); this.sp = qt(); this.ch = qt(); this.nk = qt(); this.hd = qt(); this.tip = [v3(), v3(), v3(), v3()]; this.tq = [qt(), qt(), qt(), qt()]; this.pole = [v3(), v3(), v3(), v3()]; this.toe = [0, 0]; } }
const BACK = ['sp', 'ch', 'nk', 'hd'];
function blend(o, a, b, w) { // w = [pelvis, back, left hand, right hand, left foot, right foot]
  o.pel.lerpVectors(a.pel, b.pel, w[0]); o.pq.slerpQuaternions(a.pq, b.pq, w[0]); for (const k of BACK) o[k].slerpQuaternions(a[k], b[k], w[1]);
  for (let i = 0; i < 4; i++) { o.tip[i].lerpVectors(a.tip[i], b.tip[i], w[i + 2]); o.pole[i].lerpVectors(a.pole[i], b.pole[i], w[i + 2]); o.tq[i].slerpQuaternions(a.tq[i], b.tq[i], w[i + 2]); }
  for (let i = 0; i < 2; i++) o.toe[i] = lerp(a.toe[i], b.toe[i], w[i + 4]);
}
/** Move a pose from its own frame into the street. */
function place(o, a, pos, q) {
  const f = (d, s) => d.copy(s).applyQuaternion(q).add(pos); f(o.pel, a.pel); o.pq.multiplyQuaternions(q, a.pq); for (const k of BACK) o[k].copy(a[k]);
  for (let i = 0; i < 4; i++) { f(o.tip[i], a.tip[i]); f(o.pole[i], a.pole[i]); o.tq[i].multiplyQuaternions(q, a.tq[i]); } o.toe[0] = a.toe[0]; o.toe[1] = a.toe[1];
}

const _x = v3(), _y = v3(), _z = v3(), _m = new THREE.Matrix4(), _a = v3(), _d = v3(), _n = v3(), _q = qt(), ALL = [1, 1, 1, 1, 1, 1];
/** Orientation with -y along d and z leaning towards f. */
function frameOf(q, d, f) { _y.copy(d).normalize().negate(); _z.copy(f).addScaledVector(_y, -f.dot(_y)); if (_z.lengthSq() < 1e-8) _z.set(0, 0, 1).addScaledVector(_y, -_y.z); _z.normalize(); _x.crossVectors(_y, _z); return q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); }

class Rig {
  constructor(who) {
    const P = PEOPLE[who], B = P.bones; this.n = B.length; this.J = {}; this.I = {}; B.forEach((k, i) => { this.J[k.name] = new THREE.Vector3(...k.pos); this.I[k.name] = i; }); this.coats = B.filter((k) => k.name.startsWith('coat')).map((k) => k.name);
    const J = this.J, fwd = new THREE.Vector3(0, 0, 1), inv = (a, b) => frameOf(qt(), _d.subVectors(J[b], J[a]), fwd).invert();
    this.limb = [['lUpperArm', 'lForeArm', 'lHand', -1], ['rUpperArm', 'rForeArm', 'rHand', -1], ['lThigh', 'lShin', 'lFoot', 1], ['rThigh', 'rShin', 'rFoot', 1]].map(([a, b, c, s]) => ({ a, b, c, s, la: J[a].distanceTo(J[b]), lb: J[b].distanceTo(J[c]), qa: inv(a, b), qb: inv(b, c), off: J[a].clone().sub(J[s < 0 ? 'chest' : 'root']) }));
    this.up = J.root.y - J.lThigh.y; this.ankle = J.lFoot.y; const gait = P.clips.walkEasy ? 'walkEasy' : 'walk'; this.stride = P.clips[gait].stride || P.stride; this.clips = {}; // the easy walk is made for 1.1 m/s, the pace of someone carrying a full bag
    for (const [k, from] of [['walk', gait], ['stand', 'stand'], ['wait', P.clips.waitShift ? 'waitShift' : 'look'], ['watch', P.clips.waitWatch ? 'waitWatch' : 'look'], ['wait2', P.clips.waitHands ? 'waitHands' : 'look'], ['wait3', P.clips.tapFoot ? 'tapFoot' : P.clips.waitLight ? 'waitLight' : 'look'], ['wait4', P.clips.stand2 ? 'stand2' : 'look'], ['watch2', P.clips.look2 ? 'look2' : 'look'], ['watch3', P.clips.stretch ? 'stretch' : 'look']]) this.clips[k] = this.bake(P.clips[from]);
  }
  /** Read a clip of people.js into poses, one per frame. */
  bake(clip) {
    const J = this.J, out = [], Z = [0, 0, 0];
    for (let f = 0; f < clip.frames; f++) {
      const R = {}, M = {}, put = (T) => (n, x = 0, y = 0, z = 0) => { const r = T[n] || (T[n] = [0, 0, 0]); r[0] += x; r[1] += y; r[2] += z; }; clip.pose(clip.once ? f / (clip.frames - 1) : f / clip.frames, { rot: put(R), move: put(M) });
      const o = new Body(), q = (n) => euler(qt(), ...(R[n] || Z)), step = (p, pq, a, b) => J[b].clone().sub(J[a]).add(_a.set(...(M[b] || Z))).applyQuaternion(pq).add(p);
      o.pel.copy(J.root).add(_a.set(...(M.root || Z))); o.pq.copy(q('root')); o.sp.copy(q('spine')); o.ch.copy(q('chest')); o.nk.copy(q('neck')); o.hd.copy(q('head'));
      const ps = step(o.pel, o.pq, 'root', 'spine'), qs = o.pq.clone().multiply(o.sp), pc = step(ps, qs, 'spine', 'chest'), qc = qs.clone().multiply(o.ch);
      this.limb.forEach((l, i) => { const arm = i < 2, p0 = step(arm ? pc : o.pel, arm ? qc : o.pq, arm ? 'chest' : 'root', l.a), q0 = (arm ? qc : o.pq).clone().multiply(q(l.a)), p1 = step(p0, q0, l.a, l.b), q1 = q0.clone().multiply(q(l.b)); o.pole[i].copy(p1); o.tip[i].copy(step(p1, q1, l.b, l.c)); o.tq[i].copy(q1).multiply(q(l.c)); });
      o.toe[0] = (R.lToe || Z)[0]; o.toe[1] = (R.rToe || Z)[0]; out.push(o);
    }
    return { f: out, dur: clip.dur, once: !!clip.once };
  }
  sample(o, name, ph) { const c = this.clips[name], n = c.f.length, u = (ph - Math.floor(ph)) * n, i = Math.floor(u) % n, w = u - Math.floor(u); const W = this.W || (this.W = [0, 0, 0, 0, 0, 0]); W.fill(w); blend(o, c.f[i], c.f[(i + 1) % n], W); }
  /** Solve the limbs and write all bones, relative to the point O, into one row of the bone texture. */
  write(o, data, row, width, O) {
    const J = this.J, T = this.T || (this.T = { ps: v3(), qs: qt(), pc: v3(), qc: qt(), pn: v3(), qn: qt(), ph: v3(), qh: qt(), S: v3(), E: v3(), q: qt() });
    const set = (n, p, q) => { const e = _m.makeRotationFromQuaternion(q).elements, j = J[n], at = row * width * 4 + this.I[n] * 12, x = p.x - O.x - (e[0] * j.x + e[4] * j.y + e[8] * j.z), y = p.y - O.y - (e[1] * j.x + e[5] * j.y + e[9] * j.z), z = p.z - O.z - (e[2] * j.x + e[6] * j.y + e[10] * j.z);
      data[at] = e[0]; data[at + 1] = e[4]; data[at + 2] = e[8]; data[at + 3] = x; data[at + 4] = e[1]; data[at + 5] = e[5]; data[at + 6] = e[9]; data[at + 7] = y; data[at + 8] = e[2]; data[at + 9] = e[6]; data[at + 10] = e[10]; data[at + 11] = z; };
    const hang = (d, dq, p, pq, a, b, lq) => { d.subVectors(J[b], J[a]).applyQuaternion(pq).add(p); dq.multiplyQuaternions(pq, lq); set(b, d, dq); };
    set('root', o.pel, o.pq); for (const c of this.coats) { T.S.subVectors(J[c], J.root).applyQuaternion(o.pq).add(o.pel); set(c, T.S, o.pq); }
    hang(T.ps, T.qs, o.pel, o.pq, 'root', 'spine', o.sp); hang(T.pc, T.qc, T.ps, T.qs, 'spine', 'chest', o.ch); hang(T.pn, T.qn, T.pc, T.qc, 'chest', 'neck', o.nk); hang(T.ph, T.qh, T.pn, T.qn, 'neck', 'head', o.hd);
    for (let i = 0; i < 4; i++) {
      const l = this.limb[i], arm = i < 2, tip = o.tip[i]; T.S.copy(l.off).applyQuaternion(arm ? T.qc : o.pq).add(arm ? T.pc : o.pel);
      _d.subVectors(tip, T.S); const D = _d.length(), R = clamp(D, Math.abs(l.la - l.lb) + .03, (l.la + l.lb) * .9985); _d.divideScalar(D || 1); if (D !== R) tip.copy(T.S).addScaledVector(_d, R);
      const c = clamp((l.la * l.la + R * R - l.lb * l.lb) / (2 * l.la * R), -1, 1); _n.subVectors(o.pole[i], T.S); _n.addScaledVector(_d, -_n.dot(_d)); if (_n.lengthSq() < 1e-7) _n.set(0, 0, l.s).addScaledVector(_d, -_d.z * l.s); _n.normalize();
      T.E.copy(T.S).addScaledVector(_d, l.la * c).addScaledVector(_n, l.la * Math.sqrt(1 - c * c)); _n.multiplyScalar(l.s); _a.copy(_n);
      frameOf(T.q, _d.subVectors(T.E, T.S), _a).multiply(l.qa); set(l.a, T.S, T.q); frameOf(T.q, _d.subVectors(tip, T.E), _a).multiply(l.qb); set(l.b, T.E, T.q); set(l.c, tip, o.tq[i]);
      if (!arm) { const t = i === 2 ? 'lToe' : 'rToe'; T.S.subVectors(J[t], J[l.c]).applyQuaternion(o.tq[i]).add(tip); T.q.copy(o.tq[i]).multiply(euler(_q, o.toe[i - 2])); set(t, T.S, T.q); }
    }
  }
}

// ═════════════════════════ ROUTES ═════════════════════════

/** A path drawn piece by piece in the ground plane, then softened so that every bend begins and ends gently. */
class Path {
  constructor(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; this.g = 1; this.runs = [{ g: 1, p: [[x, z]] }]; this.marks = {}; }
  add(x, z) { this.x = x; this.z = z; this.runs[this.runs.length - 1].p.push([x, z]); }
  /** yaw of the vehicle changes by turn over L metres (+ = to its left). */
  go(L, turn = 0) { if (L <= 1e-6) return this; const n = Math.max(1, Math.round(L / .2)), h = L / n; for (let i = 0; i < n; i++) { const m = this.yaw + turn / n / 2; this.yaw += turn / n; this.add(this.x + this.g * Math.sin(m) * h, this.z + this.g * Math.cos(m) * h); } return this; }
  arc(R, turn) { return this.go(R * Math.abs(turn), turn); }
  /** Ease d metres to the left while going L forward. */
  shift(L, d) { const n = Math.round(L / .2), x = this.x, z = this.z, s = Math.sin(this.yaw), c = Math.cos(this.yaw); for (let i = 1; i <= n; i++) { const u = i / n, o = d * ss(0, 1, u); this.add(x + s * L * u + c * o, z + c * L * u - s * o); } return this; }
  /** Stop and change between forward and reverse. */
  cusp() { this.g = -this.g; this.runs.push({ g: this.g, p: [[this.x, this.z]] }); return this; }
  mark(n) { this.marks[n] = [this.runs.length - 1, this.runs[this.runs.length - 1].p.length - 1]; return this; }
  done() {
    const N = this.runs.reduce((s, r) => s + r.p.length, 0), F = () => new Float32Array(N), X = this.X = F(), Z = this.Z = F(), S = this.S = new Float64Array(N), Y = this.Y = F(), K = F(), Q = this.Q = new Float64Array(N); this.G = new Int8Array(N); this.K = F(); this.N = N;
    let k = 0, last = this.runs[0].p.length > 1 ? Math.atan2(this.runs[0].p[1][0] - this.runs[0].p[0][0], this.runs[0].p[1][1] - this.runs[0].p[0][1]) : 0; const first = [];
    for (const r of this.runs) {
      let p = r.p; const n = p.length; first.push(k);
      for (let pass = 0; pass < 2; pass++) p = p.map((q, i) => { const w = Math.min(4, i, n - 1 - i); if (!w) return q; let a = 0, c = 0; for (let j = -w; j <= w; j++) { a += p[i + j][0]; c += p[i + j][1]; } return [a / (2 * w + 1), c / (2 * w + 1)]; });
      for (let i = 0; i < n; i++, k++) {
        const a = p[Math.max(0, i - 1)], c = p[Math.min(n - 1, i + 1)], d = i ? Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) : 0; X[k] = p[i][0]; Z[k] = p[i][1]; S[k] = k ? S[k - 1] + d : 0; Q[k] = k ? Q[k - 1] + d * r.g : 0; this.G[k] = r.g;
        last = Y[k] = near(Math.atan2(c[0] - a[0], c[1] - a[1]) + (r.g < 0 ? PI : 0), last);
      }
    }
    for (let i = 1; i < N - 1; i++) { const d = S[i + 1] - S[i - 1]; K[i] = d > .05 && this.G[i - 1] === this.G[i + 1] ? (Y[i + 1] - Y[i - 1]) / d : 0; }
    for (let i = 0; i < N; i++) { let a = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(N - 1, i + 3); j++) if (this.G[j] === this.G[i]) { a += K[j]; c++; } this.K[i] = a / c; }
    for (const m in this.marks) { const [r, i] = this.marks[m]; this.marks[m] = S[first[r] + i]; } this.end = S[N - 1]; this.runs = null; return this;
  }
  at(s, o) {
    const S = this.S; let lo = 0, hi = this.N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
    const d = S[hi] - S[lo], f = d > 1e-9 ? clamp((s - S[lo]) / d) : 0, L = (A) => A[lo] + (A[hi] - A[lo]) * f; o.x = L(this.X); o.z = L(this.Z); o.yaw = L(this.Y); o.k = L(this.K); o.g = this.G[lo]; o.roll = L(this.Q); return o;
  }
}

/** Motion along a path: stretches in which the speed eases from one value to the next. */
class Drive {
  constructor(t, s, v) { this.t = t; this.s = s; this.v = v; this.q = []; }
  push(T, v1) { if (T <= 1e-6) return; this.q.push({ t: this.t, T, s: this.s, v0: this.v, v1 }); this.s += (this.v + v1) / 2 * T; this.t += T; this.v = v1; }
  /** Follow a given law f(t) = distance for T seconds. */
  law(T, f, v1) { this.q.push({ t: this.t, T, f }); this.t += T; this.s = f(this.t); this.v = v1; }
  hold(T) { this.push(T, 0); }
  /** Go to S, no faster than vc, arriving at ve. */
  to(S, vc, ve, A, B) {
    const D = S - this.s; if (D <= 1e-4) return; const T = (a, b) => Math.abs(b - a) / (b > a ? A : B), len = (p) => (this.v + p) / 2 * T(this.v, p) + (p + ve) / 2 * T(p, ve), low = Math.max(this.v, ve);
    if (len(Math.min(vc, Math.max(low, .05))) > D) { this.push(2 * D / Math.max(.1, this.v + ve), ve); this.s = S; return; }
    let p = vc; if (len(vc) > D) { let a = low, b = vc; for (let i = 0; i < 24; i++) { p = (a + b) / 2; if (len(p) > D) b = p; else a = p; } p = a; }
    const rest = D - len(p); this.push(T(this.v, p), p); this.push(rest / Math.max(p, .05), p); this.push(T(p, ve), ve); this.s = S;
  }
  peek(...a) { const d = new Drive(this.t, this.s, this.v); d.to(...a); return d.t; }
  at(t, o) {
    const Q = this.q; let lo = 0, hi = Q.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Q[m].t <= t) lo = m; else hi = m; } const e = Q[lo], u = clamp(t - e.t, 0, e.T);
    if (e.f) { o.s = e.f(e.t + u); o.v = u <= 0 || u >= e.T ? 0 : Math.max(0, (e.f(e.t + Math.min(e.T, u + .02)) - e.f(e.t + Math.max(0, u - .02))) / (Math.min(e.T, u + .02) - Math.max(0, u - .02))); return o; }
    const x = u / e.T, x3 = x * x * x; o.s = e.s + e.v0 * u + (e.v1 - e.v0) * e.T * (x3 - x3 * x / 2); o.v = e.v0 + (e.v1 - e.v0) * (3 * x * x - 2 * x3); return o;
  }
}
const cyc = (t) => ((t % CYCLE) + CYCLE) % CYCLE, until = (t, c) => t + cyc(c - t); // first moment from t on at which the light cycle stands at c

// Who is on foot, and where. Both head counts (fast and slow machines) are respected, so every player gets the same plan.
let feet = null; const ticks = new Map(), HALF = .5;
function crowdAt(k) {
  let a = ticks.get(k); if (a) return a;
  if (!feet) { const o = {}, probe = (w, t) => { o.hide = false; w.at(t, o); return [o.x, o.z]; }; feet = [...buildWalkers({ low: false }), ...buildWalkers({ low: true })].filter((w) => { const p = probe(w, 3); return [23, 50, 117].some((t) => { const q = probe(w, t); return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > .01; }); }); }
  if (ticks.size > 3000) ticks.clear(); a = new Float32Array(feet.length * 2); const o = {}; feet.forEach((w, i) => { o.hide = false; w.at(k * HALF, o); a[i * 2] = o.hide ? 1e6 : o.x; a[i * 2 + 1] = o.z; }); ticks.set(k, a); return a;
}
/** Is the rectangle empty of walkers from t0 to t1? People move at most .4 m between looks and their half step; the zones allow for it. */
function clear(Z, t0, t1) { for (let k = Math.floor(t0 / HALF); k <= Math.ceil(t1 / HALF); k++) { const a = crowdAt(k); for (let i = 0; i < a.length; i += 2) if (a[i] > Z[0] && a[i] < Z[1] && a[i + 1] > Z[2] && a[i + 1] < Z[3]) return false; } return true; }

const streetZ = (n) => STREETS.find((s) => s.n === n).z;
// Cars fill the lanes at x = -4.5, -0.5 and 3.5. Between them runs a gap 1.3 m clear, moving or standing: the couriers' road.
const GAPS = [1.5, -2.5], WEST_FEET = [-14, -8.8], EAST_FEET = [8.2, 13.4]; // where the avenue pavements cross the side streets
const STOPS = { 45: { side: -1, from: -24, to: -33, stop: -36, door: [-30.83, -8.60, PI] }, 47: { side: -1, from: -15, to: -21.5, stop: -24 }, 46: { side: 1, from: 14, to: 19.5, stop: 20.5 } };

/** Where along the kerb to stop, so that neither the bike nor the way to the shop runs into anything standing on the pavement. */
function kerbSpot(st, c) {
  const e = st.side, free = (x, z, r) => FURNITURE.every((f) => Math.hypot(f.x - x, f.z - z) > (f.r || .5) + r);
  for (let i = 0; i < 24; i++) {
    const x = st.stop + e * i * .4, px = x - e * .5, pz = c + e * 5.16, to = st.door || [px, pz]; let ok = [-.8, 0, .8].every((d) => free(x + d, c + e * 4.54, .35));
    for (let k = 0; k <= 12 && ok; k++) ok = free(lerp(px, to[0], k / 12), lerp(pz, to[1], k / 12), .34); if (ok) return x;
  }
  return st.stop;
}

function planRide(w) {
  const r = rng(9001 + w * 13); if (r() > .42) return null;
  const odd = w % 2, kr = r(), kind = kr < .5 ? 'bicycle' : kr < .8 ? 'moped' : 'motorbike', brand = r() < .52 ? 'manu' : 'beau', V = RIDE[kind], crew = riders(brand, kind === 'bicycle' ? 'open' : 'full'), look = crew[Math.floor(r() * crew.length)];
  const X = GAPS[odd] + (hash(w, 41) - .5) * .18, vc = V.v * (.94 + r() * .14), ar = r(), act = ar < .38 ? 'through' : kind === 'motorbike' ? 'phone' : odd ? (ar < .72 ? 'phone' : 'wait') : ar < .80 ? 'deliver' : 'phone', n = act === 'through' ? 0 : odd ? (r() < .5 ? 47 : 46) : 45, st = n && STOPS[n], seed = Math.floor(r() * 1e6);
  const jitter = r(), wait = r(), lineOf = (s) => s.z - (s.n === 42 ? 14.95 : 10.6);

  const P = new Path(X, -FAR_Z - 4, 0), south = (z) => P.go(z - P.z), lines = (a, b) => { for (const s of STREETS) { const z = lineOf(s); if (z > a && z <= b) { south(z); P.mark('L' + s.n); } } };
  let c = 0, sd = 0;
  if (n) {
    c = streetZ(n); sd = st.side; const zt = c + sd * 1.6, out = (x) => P.go(Math.abs(x - P.x));
    lines(-1e4, c); south(zt - 5); P.arc(5, sd * H); out(sd < 0 ? -7.7 : 7.1); P.mark('h1'); out(st.from); P.shift(Math.abs(st.to - st.from), -2.94); out(kerbSpot(st, c)); P.mark('stop');
    P.go(1); P.arc(3, PI); P.mark('u'); out(sd < 0 ? -15.1 : 14.6); P.mark('h2'); out(sd < 0 ? -7.9 : 7.0); P.mark('h3'); out(X + sd * 5); P.arc(5, sd * H); P.mark('back'); lines(c + 4, 1e4);
  } else lines(-1e4, 1e4);
  south(FAR_Z + 4); P.done(); const M = P.marks;

  const passes = (t, k) => { const q = cyc(t); return q <= (k === 42 ? 18.8 : 20.3) || q >= 47.9; }, feetDown = [], glances = [], stopsAt = [];
  const foot = (D, T, side, up = 0) => { const a = D.t; D.hold(T); stopsAt.push({ t: a, side }); if (T > 1.1) feetDown.push({ a: a - .5, b: D.t + .05 - up, side }); };
  /** Down the avenue past the given lights. */
  const avenue = (D, list, quiet) => { for (const s of list) { const S = M['L' + s.n]; if (passes(D.peek(S, vc, vc, V.A, V.B), s.n)) { D.to(S, vc, vc, V.A, V.B); continue; } D.to(S, vc, 0, V.A, V.B); const T = until(D.t, .2) - D.t; if (quiet) D.hold(T); else foot(D, T, 1); } };
  const before = STREETS.filter((s) => s.z < c), after = STREETS.filter((s) => s.z > c), t0 = w * WINDOW + 2 + jitter * 60; let D, start = t0;
  if (n) for (let i = 0; i < 16; i++) { start = t0 + i * 3; D = new Drive(start, 0, vc); avenue(D, before, true); const q = cyc(D.peek(M['L' + n], vc, 0, V.A, V.B)); if (q > 23 && q < 41) break; } // time it so the turn is reached on red
  D = new Drive(start, 0, vc); let walk = null; const phone = [];
  if (!n) avenue(D, STREETS);
  else {
    avenue(D, before); D.to(M['L' + n], vc, 0, V.A, V.B);
    const zone = (z) => { const f = sd < 0 ? WEST_FEET : EAST_FEET; return [f[0], f[1], z - 1.55, z + 1.55]; }, A = Math.min(V.A, 1.4), B = Math.min(V.B, 1.6);
    /** Cross the pavement line when nobody is on it; otherwise wait at `mark`. */
    const yieldAt = (mark, z, v) => { const S = M[mark], ta = D.peek(S, v, v, A, B); if (clear(zone(z), ta - .3, ta + 2.6)) { D.to(S, v, v, A, B); return; } D.to(S, v, 0, A, B); let T = .3; while (T < 90 && !clear(zone(z), D.t + T, D.t + T + 4.3)) T += .5; foot(D, T, 1); };
    glances.push({ t: until(D.t, 43.7) - 1.5, d: 1.5, y: sd < 0 ? -1.15 : 1.15 }); foot(D, until(D.t, 43.7) - D.t, 1); // everything on the avenue stands still from here until the green
    yieldAt('h1', c + sd * 1.6, 3.4); D.to(M.stop, 3.6, 0, A, B);
    const ts = D.t, bike = P.at(M.stop, {}), th = bike.yaw, stand = [bike.x - .62 * Math.cos(th) - .50 * Math.sin(th), bike.z + .62 * Math.sin(th) - .50 * Math.cos(th)]; // beside the back wheel, on the kerb
    let te = ts + 7 + wait * 6 + hash(w, 42) * 5;
    if (act === 'phone') phone.push({ a: ts + .7, b: te - 1.5 });
    else {
      const a0 = ts + 1.0, a1 = a0 + 1.9; walk = { a0, a1, stand, bag: act === 'deliver', keys: [[a0, th]] };
      const key = (t, y, free) => { const K = walk.keys, l = K[K.length - 1]; K.push([Math.max(t, l[0] + .01), free ? y : near(y, l[1])]); };
      if (walk.bag) {
        const b0 = a1 + .1, L = st.door, dx = L[0] - stand[0], dz = L[1] - stand[1], len = Math.hypot(dx, dz), dir = Math.atan2(dx, dz); Object.assign(walk, { r0: b0 + .5, r1: b0 + 1.2, l0: b0 + 1.2, l1: b0 + 2.4, dir: [dx / len, dz / len] });
        key(b0, th); key(b0 + .8, th + H); const u0 = b0 + 2.3, u1 = u0 + 1.5; key(u0, th + H); let y = near(dir, th + PI); if (y < th + H - .3) y += TAU; key(u1, y, true); // he turns away over the back of the bike
        const go = (t, back) => { for (let i = 0; i < 60; i++) { const q = new Drive(t + i * .5, 0, 0); q.to(len, 1.12, 0, 1.3, 1.3); let ok = true; const o = {}; for (let k = Math.ceil(q.q[0].t / HALF); k * HALF < q.t && ok; k++) { const e = q.at(k * HALF, o).s / len, f = back ? 1 - e : e, px = stand[0] + dx * f, pz = stand[1] + dz * f, a = crowdAt(k); for (let j = 0; j < a.length; j += 2) if (Math.abs(a[j] - px) < .85 && Math.abs(a[j + 1] - pz) < .85) { ok = false; break; } } if (ok || i === 59) return q; } };
        walk.out = go(u1, false); const w1 = walk.out.t, w2 = w1 + (hash(w, 43) < .35 ? 3.4 : 6) + wait * 5 + (hash(w, 43) > .8 ? 5 : 0); key(w1 - .35, y); key(w1 + .55, L[2]); key(w2, L[2]); key(w2 + 1.4, dir + PI); walk.home = go(w2 + 1.4, true);
        const w4 = walk.home.t, p0 = w4 + .45; key(w4 - .3, dir + PI); key(w4 + .5, th + H); Object.assign(walk, { p0, p1: p0 + 1.2, q0: p0 + 1.1, q1: p0 + 1.8, door: [w1, w2] }); key(p0 + 1.7, th + H); key(p0 + 2.5, th); walk.m0 = p0 + 2.5;
      } else { key(a1 + .2, th); key(a1 + 1.4, th - .75); walk.m0 = a1 + 9 + wait * 7; key(walk.m0 - 1.3, th - .75); key(walk.m0, th); walk.door = [a1 + 1.4, walk.m0 - 1.3]; }
      walk.m1 = walk.m0 + 2.0; te = walk.m1 + 1.6;
    }
    glances.push({ t: te - 1.5, d: 1.7, y: 1.25 }); foot(D, te - ts, -1); // over the left shoulder before pulling out
    D.to(M.u, 2.3, 2.3, A, B); yieldAt('h2', c - sd * 1.46, 3.0);
    const ta = D.peek(M.h3, 3.0, 3.0, A, B), q = cyc(ta); if (q >= 43.7 && q <= 45.2) D.to(M.h3, 3.0, 3.0, A, B); else { D.to(M.h3, 3.0, 0, A, B); foot(D, until(D.t, 43.7 + wait * .8) - D.t, 1); }
    D.to(M.back, 3.8, 3.8, A, B); avenue(D, after);
  }
  D.to(P.end, vc, vc, V.A, V.B);
  const plan = { w, kind, brand, look, V, P, D, t0: start, t1: D.t, feet: feetDown, glances, phone, walk, seed, act, hold: 0, rate: 1, idle: 'wait' + ['', '2', '3', '4'][Math.floor(hash(seed, 51) * 4)], peek: 'watch' + ['', '2', '3'][Math.floor(hash(seed, 52) * 3)], loose: .6 + hash(seed, 53) * .9, stoop: (hash(seed, 54) - .5) * .12, nosy: .3 + hash(seed, 55) * .4, wheelbase: V.front - V.rear };
  settleRide(plan, stopsAt); return plan;
}

/** Slow signals the pose needs, worked out ten times a second: how far it leans, how hard it pulls, where the cranks are. */
function settleRide(p, stopsAt) {
  const N = Math.ceil((p.t1 - p.t0) * 10) + 2, raw = new Float32Array(N), vel = new Float32Array(N), o = {}, box = (A, k) => { const R = new Float32Array(N); let s = 0; for (let i = -k; i < N; i++) { if (i + k < N) s += A[i + k]; if (i - k - 1 >= 0) s -= A[i - k - 1]; if (i >= 0) R[i] = s / (2 * k + 1); } return R; };
  for (let i = 0; i < N; i++) { p.D.at(p.t0 + i / 10, o); vel[i] = o.v; p.P.at(o.s, o); raw[i] = -Math.atan(o.v * o.v * o.k / 9.81); }
  p.lean = box(box(raw, 2), 2); const a = new Float32Array(N); for (let i = 1; i < N - 1; i++) a[i] = (vel[i + 1] - vel[i - 1]) * 5; p.acc = box(a, 3);
  p.push = box(Float32Array.from(vel, (v, i) => (v > .15 && p.acc[i] > -.12 ? clamp(.45 + p.acc[i] * .6, .35, 1) : 0)), 4);
  const G = .235, C = p.crank = new Float64Array(N); for (let i = 1; i < N; i++) C[i] = C[i - 1] + vel[i] * .1 * G * clamp(p.push[i] * 3); // turns per metre
  // Coasting to a stop, the cranks are brought round so the foot that stays up is ready to push.
  for (const s of stopsAt) { const at = Math.min(N - 1, Math.round((s.t - p.t0) * 10)), want = s.side > 0 ? .667 : .167, add = (((want - C[at]) % 1) + 1) % 1; for (let i = Math.max(0, at - 24); i < N; i++) C[i] += add * ss(s.t - 2.3, s.t - .15, p.t0 + i / 10); }
}
const read = (A, p, t) => { const u = clamp((t - p.t0) * 10, 0, A.length - 1.001), i = Math.floor(u); return A[i] + (A[i + 1] - A[i]) * (u - i); };

// THE VAN rides behind the queue in the west lane, a place flow.js always leaves empty (a queue there is at most 48 m long). It moves at the pace of the
// light, 5.7 m/s, and sets off after the last car before it.
const RUN = 17.84, UP = 3.8, DOWN = 3.8, TOP = 1 / (RUN - (UP + DOWN) / 2), DELAY = 4.6, NOSE = VAN.h, SLOT = 51.3, lineK = (k) => -FAR_Z + 80 * k + 69.5;
const eased = (u) => (u <= 0 ? 0 : u >= RUN ? 1 : u < UP ? TOP * u * u / (2 * UP) : u < RUN - DOWN ? TOP * (u - UP / 2) : 1 - TOP * (RUN - u) * (RUN - u) / (2 * DOWN));
const settle = (s) => { const w = STREETS[STREETS.length - 1].z; return s - 3.7 * ss(w - 90, w - 66, s) * (1 - ss(w - 5, w + 18, s)); };
const vanZ = (k, u) => settle(lineK(k) - SLOT + 80 * eased(u)) - NOSE;

function planVan(w) {
  const r = rng(5203 + w * 17); if (r() > .6) return null;
  const ar = r(), n = ar < .40 ? 43 : ar < .70 ? 42 : 0, hold = 34 + r() * 26, x = -4.5; let q = Math.ceil((w * VAN_WINDOW + r() * 60) / CYCLE), k = -1; const z0 = vanZ(k, 0), start = q * CYCLE + DELAY, P = new Path(x, z0, 0), M = P.marks;
  let c = 0, zt = 0, zo = 0;
  if (n) {
    c = streetZ(n); zt = c + (n === 43 ? .5 : -4); P.go(zt - 16 - P.z).mark('slow').go(9).mark('arc').go(6.6, -6.6 / 7).mark('h1').go(7 * H - 6.6, -(H - 6.6 / 7)); const west = (to) => P.go(P.x - to), kerb = c - (n === 43 ? 5 : 9) + 1.14;
    west(-20); P.shift(11, kerb - P.z); west(-41); P.mark('stop');
    if (n === 43) { P.arc(5, 1.222).go(2).mark('c1').cusp().arc(5, .698).mark('c2').cusp().arc(4.56, PI - 1.920); zo = P.z; } else { P.go(.5).arc(5.2, PI); zo = P.z; } // three-point turn in 43rd Street; one sweep across the width of 42nd
    P.mark('u'); P.go(-16.2 - P.x).mark('h2'); P.go(-11.1 - P.x).arc(6.6, -H); P.x = x; const slot = vanZ(n === 43 ? 8 : 9, 0); P.go(slot - P.z).mark('slot');
  }
  P.go(FAR_Z + 6 - P.z); const zs = n ? vanZ(n === 43 ? 8 : 9, 0) : 0; P.done();
  const D = new Drive(start, 0, 0), hz = [];
  const ride = (S0, Z0, kStop) => { for (; k < kStop; k++, q++) { const at = q * CYCLE + DELAY, kk = k; if (D.t < at) D.hold(at - D.t); if (vanZ(kk, 0) > FAR_Z + 3) return; D.law(RUN, (t) => Math.min(P.end, S0 + vanZ(kk, t - at) - Z0), 0); } };
  if (!n) ride(0, z0, 20);
  else {
    const kt = n === 43 ? 7 : 8, A = 1.3, B = 1.6; ride(0, z0, kt); const at = q * CYCLE + DELAY; D.hold(at - D.t);
    let a = 0, b = RUN; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (vanZ(kt, m) - z0 < M.slow) a = m; else b = m; } D.law(a, (t) => vanZ(kt, t - at) - z0, (vanZ(kt, a + .02) - vanZ(kt, a - .02)) / .04);
    D.to(M.arc, D.v, 3.4, A, B); const In = [-14.2, -8.6, zt - 3.7, zt + 2], Out = [-14.2, -8.5, zo - 2, zo + 2], ta = D.peek(M.h1, 3.4, 3.4, A, B);
    if (clear(In, ta - .3, ta + 3.6)) D.to(M.h1, 3.4, 3.4, A, B); else { D.to(M.h1, 3.4, 0, A, B); let T = .4; while (T < 27 && !clear(In, D.t + T, D.t + T + 4.8)) T += .5; D.hold(T); }
    D.to(M.stop, 4.2, 0, A, B); hz.push(D.t - 2.6, D.t + hold - 1.2); D.hold(hold);
    if (n === 43) { D.to(M.c1, 1.7, 0, .8, .9); D.hold(1); D.to(M.c2, 1.4, 0, .8, .9); D.hold(1); D.to(M.u, 2.0, 2.0, .9, 1); } else D.to(M.u, 2.4, 2.4, .9, 1);
    D.to(M.h2, 3.4, 0, A, B); let go = 0; for (let i = 0; i < 9 && !go; i++) for (let e = 40.6; e <= 43.41 && !go; e += .4) { const t = until(D.t, e) + i * CYCLE; if (clear(Out, t, t + 5)) go = t; } if (!go) go = until(D.t, 42); D.hold(go - D.t); // nobody on the pavement line, and the avenue standing on red
    D.to(M.slot, 3.6, 0, A, 1.5); q = Math.floor(go / CYCLE) + 1; k = kt + 1; ride(M.slot, zs, 20);
  }
  return { w, kind: 'van', brand: 'manu', van: true, P, D, t0: start, t1: D.t, hz, hold: 0, rate: 1, act: n ? 'stop' : 'through' };
}

const WINDOW = 240, VAN_WINDOW = 960, plans = new Map(); // seconds; both divide the day of the shared clock
const planOf = (van, i) => { const n = DAY / (van ? VAN_WINDOW : WINDOW), w = ((i % n) + n) % n, key = van ? -1 - w : w; if (!plans.has(key)) { if (plans.size > 24) plans.delete(plans.keys().next().value); plans.set(key, van ? planVan(w) : planRide(w)); } return plans.get(key); };
const live = [], shift = [];
/** Everyone out at time t: fills live[] with plans and shift[] with the time to read each at. */
function active(t) {
  live.length = shift.length = 0;
  for (let van = 0; van < 2; van++) { const W = van ? VAN_WINDOW : WINDOW, k = Math.floor(t / W); for (let j = 0; j < (van ? 2 : 3); j++) { const p = planOf(van === 1, k - j), u = k - j < 0 ? t + DAY : t; if (p && u >= p.t0 && u < p.t1) { live.push(p); shift.push(u); } } }
  return live;
}

/** Yaw of the courier on foot, and how far along. */
function onFoot(p, t, o) {
  const w = p.walk, K = w.keys; let i = 0, turned = 0; while (i < K.length - 2 && t >= K[i + 1][0]) { turned += Math.abs(K[i + 1][1] - K[i][1]); i++; }
  o.yaw = lerp(K[i][1], K[i + 1][1], ss(K[i][0], K[i + 1][0], t)); o.x = w.stand[0]; o.z = w.stand[1]; o.w = 0;
  o.d = (turned + Math.abs(o.yaw - K[i][1])) * .28; // metres stepped so far, turning included: it only ever grows, so the legs never skip
  if (w.bag && t > w.out.q[0].t) { const back = t >= w.home.q[0].t, q = back ? w.home : w.out, L = q.s; q.at(t, o); const f = back ? L - o.s : o.s; o.x += w.dir[0] * f; o.z += w.dir[1] * f; o.w = clamp(o.v / .6); o.d += back ? L + o.s : o.s; }
  const turn = clamp(Math.abs(K[i + 1][1] - K[i][1]) * 1.2) * Math.sin(PI * clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]))); o.w = Math.max(o.w, turn * .55); // small steps while turning on the spot
  return o;
}
const seated = (p, t) => { const w = p.walk; return !w || t <= w.a0 ? 0 : t < w.a1 ? (t - w.a0) / (w.a1 - w.a0) : t < w.m0 ? 1 : t < w.m1 ? 1 - (t - w.m0) / (w.m1 - w.m0) : 0; }; // 0 in the saddle, 1 standing beside it

/** The same, as this screen shows it: whoever had to brake for you runs a little behind the plan. */
const here = (t) => { const L = active(t); for (let i = 0; i < L.length; i++) shift[i] = Math.max(L[i].t0, shift[i] - L[i].hold); return L; };
/** What of theirs is on the roadway of the avenue at time t: fills out[] with { x, z, yaw, v, hl, hw } and returns how many. Asked for thousands of moments ahead, so it leaves nothing behind. */
const _on = {};
export function onRoad(t, out) {
  const L = active(t); let n = 0; for (let i = 0; i < L.length; i++) {
    const p = L[i], v = p.D.at(shift[i], _on).v; p.P.at(_on.s, _on); if (_on.x < -8.6 || _on.x > 7.6 || Math.abs(_on.z) > FAR_Z + 4) continue;
    const e = out[n] || (out[n] = {}); n++; e.x = _on.x; e.z = _on.z; e.yaw = _on.yaw; e.v = v * _on.g; e.hl = p.van ? VAN.h + .05 : p.V.half[1] + .1; e.hw = p.van ? VAN.W + .04 : p.V.half[0] + .06;
  } return n;
}

/** For the rest of the game: who is out now. at(t) -> [{ kind, brand, act, x, y, z, yaw, speed, length, width, courier }]; courier = { x, y, z, yaw } on foot, or null while riding or driving. */
export const DELIVERIES = {
  at(t) {
    const L = here(t).slice(), T = shift.slice();
    return L.map((p, i) => { const o = {}, u = T[i], v = p.D.at(u, o).v; p.P.at(o.s, o); let courier = null; if (seated(p, u) > .5) { const c = onFoot(p, u, {}); courier = { x: c.x, y: CURB, z: c.z, yaw: c.yaw }; } return { kind: p.kind, brand: BRAND[p.brand].name, act: p.act, x: o.x, y: 0, z: o.z, yaw: o.yaw, speed: v * o.g, length: p.van ? VAN.h * 2 : p.V.half[1] * 2, width: p.van ? VAN.W * 2 : p.V.half[0] * 2, courier }; }).filter((e) => Math.abs(e.z) < FAR_Z);
  },
};

// ═════════════════════════ ON STAGE ═════════════════════════

export function build(ctx) {
  const { scene, low, movers, paintMat } = ctx, { art, tex } = artwork(), NEAR = low ? 20 : 34, CAP = 4;
  const printed = (o = {}) => { const m = paint({ map: tex, ...o }); m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; return m; }, inkMat = printed();
  const parts = [];
  const mesh = (g, mat, cap, depth) => { const m = new THREE.InstancedMesh(g, mat, cap); m.name = 'deliveries'; m.frustumCulled = false; m.castShadow = depth !== false; m.receiveShadow = true; if (depth) m.customDepthMaterial = depth; m.count = 0; m.visible = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; };
  /** One modelled part, near and far version. far = null: only drawn close by. */
  const part = (make, cap, { mat = paintMat, both = true, shadow = true } = {}) => { const p = { m: [mesh(make(false).geometry(), mat, cap, shadow ? undefined : false), both ? mesh(make(true).geometry(), mat, cap, shadow ? undefined : false) : null] }; parts.push(p); return p; };
  const put = (p, M, close) => { const m = p.m[close ? 0 : 1]; if (m && m.count < m.instanceMatrix.count) m.setMatrixAt(m.count++, M); };

  const bag = {}, bagArt = {}, wheel = {}, frame = {}, steer = {};
  for (const k of ['manu', 'beau']) { bag[k] = part((lo) => buildBag(k, lo), CAP); bagArt[k] = part(() => bagPrint(k, art), CAP, { mat: inkMat, shadow: false }); }
  for (const k of Object.keys(RIDE)) { wheel[k] = part((lo) => buildWheel(k, lo), CAP * 2); for (const c of ['manu', 'beau']) { frame[k + c] = part((lo) => buildFrame(k, c, lo), CAP); steer[k + c] = part((lo) => buildSteer(k, c, lo), CAP); } }
  const crank = part(buildCrank, CAP), pedal = part(buildPedal, CAP * 2, { both: false });
  const van = part(buildVan, 2), vanWheel = part(buildVanWheel, 8), vanArt = part(() => vanPrint(art), 2, { mat: inkMat, shadow: false }), amber = part(buildHazard, 2, { shadow: false }), glowC = new THREE.Color();
  for (const m of amber.m) for (let i = 0; i < 2; i++) m.setColorAt(i, glowC.setScalar(.2));

  // Couriers: one small bone texture, a row for each person out.
  const rigs = { man: new Rig('man'), woman: new Rig('woman') }, width = Math.max(rigs.man.n, rigs.woman.n) * 3, data = new Float32Array(width * CAP * 4), bones = new THREE.DataTexture(data, width, CAP, THREE.RGBAFormat, THREE.FloatType); bones.needsUpdate = true;
  const skinMat = paint({ skin: bones }), skinArt = printed({ skin: bones }), depth = skinDepth(bones);
  const cast = LOOKS.map((L) => {
    const nearB = buildCourier(L, false, art), farB = buildCourier(L, true, art), dress = (g) => { const row = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); row.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aA', row); g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)); return g; };
    const p = { m: [mesh(dress(nearB.b.geometry()), skinMat, CAP, depth), mesh(dress(farB.b.geometry()), skinMat, CAP, depth)] }, q = { m: [mesh(dress(nearB.art.geometry()), skinArt, CAP, false), null] }; parts.push(p, q); return { p, q };
  });
  sources.clear();
  const wear = (c, M, row, close) => { for (const p of [c.p, c.q]) { const m = p.m[close ? 0 : 1]; if (!m || m.count >= CAP) continue; const a = m.geometry.attributes.aA; a.setXYZW(m.count, row, row, 0, 0); a.needsUpdate = true; put(p, M, close); } };

  // ---------------------------------------------------------------- posing
  const o = {}, f = {}, e = {}, M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), MB = new THREE.Matrix4(), MS = new THREE.Matrix4(), T1 = new THREE.Matrix4(), ONE = v3().set(1, 1, 1), pos = v3(), qU = qt(), qM = qt(), qS = qt(), q1 = qt(), q2 = qt(), a1 = v3(), a2 = v3(), org = v3(), axis = v3(), bagP = v3(), bagQ = qt(), hp = v3(), hq = qt(), ap = v3(), aq = qt();
  const ride = new Body(), foot = new Body(), clipA = new Body(), clipB = new Body(), body = new Body(), W6 = [0, 0, 0, 0, 0, 0];
  // Fist on a bar that runs left to right: back of the hand up, thumb inward.
  const C = Math.cos(.34), S = Math.sin(.34), gripQ = [qt().setFromRotationMatrix(M.makeBasis(v3().set(0, C, S), v3().set(0, S, -C), v3().set(-1, 0, 0))), qt().setFromRotationMatrix(M.makeBasis(v3().set(0, -C, -S), v3().set(0, S, -C), v3().set(1, 0, 0)))], toWrist = [0, .030 * C + .085 * S, .030 * S - .085 * C];

  /** Where the eyes go: planned looks first, otherwise a glance about every few seconds. */
  const gaze = (p, t) => { let y = 0, busy = 0; for (const g of p.glances) { const w = ss(g.t, g.t + g.d * .34, t) * (1 - ss(g.t + g.d * .62, g.t + g.d, t)); y += g.y * w; busy = Math.max(busy, w); } const k = Math.floor(t / 4.2), u = t / 4.2 - k, r = hash(k, p.seed); if (r < p.nosy) y += (hash(k, p.seed + 7) - .5) * 1.5 * ss(0, .17, u) * (1 - ss(.60, .92, u)) * (1 - busy); return y; };

  function seat(p, t, rig) { // fills `ride`, in the street
    const V = p.V, F = p.kind === 'bicycle', B = ride, J = rig.J, phi = (read(p.crank, p, t) % 1) * TAU, push = F ? read(p.push, p, t) : 0, lean = f.lean, small = rig === rigs.woman ? .06 : 0; let down = 0, sd = 1; for (const d of p.feet) { const w = ss(d.a, d.a + .6, t) * (1 - ss(d.b, d.b + .7, t)); if (w > down) { down = w; sd = d.side; } }
    let ph = 0; for (const d of p.phone) ph = Math.max(ph, ss(d.a, d.a + .8, t) * (1 - ss(d.b, d.b + .8, t))); const y = gaze(p, t) * (1 - ph * .8), sway = (Math.sin(t * .83 + p.seed) * .5 + Math.sin(t * .37 + p.seed * 2) * .5) * p.loose, sn = Math.sin(phi) * push, cs = Math.cos(phi) * push, acc = read(p.acc, p, t);
    hp.set(V.hip[0] + sd * V.drop[0] * down + .008 * sway - .010 * sn, V.hip[1] + V.drop[1] * down, V.hip[2] + V.drop[2] * down); euler(B.pq, V.pose[0] + small + p.stoop * .4 + .05 * push - .10 * down, .05 * cs, -.045 * sn - lean * .25);
    B.pel.set(0, rig.up, 0).applyQuaternion(B.pq).add(hp).applyMatrix4(MB); B.pq.premultiply(qM);
    const br = .010 * Math.sin(t * 1.7 + p.seed), base = V.pose[0] + V.pose[1] + V.pose[2] + small + p.stoop * .7 - .10 * down;
    euler(B.sp, V.pose[1] + p.stoop * .3 - .02 * acc + .04 * ph, .06 * y, .030 * sn - .015 * sway); euler(B.ch, V.pose[2] - br + .05 * ph, .17 * y - .04 * cs, .030 * sn - lean * .2 - .02 * sway); euler(B.nk, -base * .42 + br + .14 * ph, .34 * y, -lean * .15); euler(B.hd, -base * .46 + .06 + .26 * ph + .02 * sway, .46 * y, -lean * .3 + .03 * y);
    for (let i = 0; i < 2; i++) { // hands
      const s = i ? -1 : 1, g = V.grip; a1.set(s * g[0], g[1], g[2]).applyMatrix4(MS); a2.set(toWrist[0], toWrist[1], toWrist[2]).applyQuaternion(qS); B.tip[i].copy(a1).add(a2); B.tq[i].copy(qS).multiply(gripQ[i]);
      if (i === 1 && ph > 0) { const tap = .012 * Math.max(0, Math.sin(t * 5.1)) * ss(.3, .7, Math.sin(t * 1.1) * .5 + .5); a2.set(V.phone[0] - .045, V.phone[1] + .125 + tap + .05 * Math.sin(PI * ph), V.phone[2] - .085); B.tip[i].lerp(a2, ph); euler(q1, .55, .25, 0).multiply(gripQ[i]); B.tq[i].slerp(q1, ph); }
      B.pole[i].set(s * .62, V.grip[1] - .22, -.20); B.tip[i].applyMatrix4(MB); B.pole[i].applyMatrix4(MB); B.tq[i].premultiply(qM);
    }
    for (let i = 2; i < 4; i++) { // feet
      const s = i === 3 ? -1 : 1, al = i === 3 ? phi + PI : phi; let tilt = 0;
      if (F) { tilt = .20 + .19 * Math.cos(al - 4.1); euler(B.tq[i], tilt, s * .06, 0); a1.set(0, -rig.ankle + .012, .100).applyQuaternion(B.tq[i]); B.tip[i].set(s * V.px, V.bb[1] + Math.cos(al) * V.arm + .014, V.bb[2] + Math.sin(al) * V.arm).sub(a1); }
      else { euler(B.tq[i], 0, s * .12, 0); B.tip[i].set(s * V.feet[0], V.feet[1], V.feet[2]); }
      B.pole[i].set(s * (F ? .15 : .26), V.hip[1] - .05, V.hip[2] + .75); B.tip[i].applyMatrix4(MB); B.pole[i].applyMatrix4(MB); B.tq[i].premultiply(qM); B.toe[i - 2] = 0;
      if (down > 0 && s === sd) { a2.set(s * V.ground[0], rig.ankle + .006, V.ground[1]).applyQuaternion(qU).add(pos); a1.set(s * .07, .09, 0).applyQuaternion(qU).multiplyScalar(Math.sin(PI * down)); B.tip[i].lerp(a2, down).add(a1); euler(q1, 0, s * .22, 0).premultiply(qU); B.tq[i].slerp(q1, down); }
    }
  }

  function draw(p, t, row, cam) {
    p.D.at(t, o); const v = o.v; p.P.at(o.s, o); if (Math.abs(o.z) > FAR_Z) return; const close = Math.hypot(o.x - cam.x, o.z - cam.z) < NEAR; pos.set(o.x, 0, o.z); euler(qU, 0, o.yaw, 0);
    if (p.van) {
      p.P.at(o.s + .35, e); const k1 = e.g === o.g ? e.k : o.k; p.P.at(Math.max(0, o.s - .35), e); const k = (k1 + (e.g === o.g ? e.k : o.k)) / 2, turn = Math.atan(k * VAN.wb) * o.g; p.D.at(t + .15, e); const v1 = e.v; p.D.at(t - .15, e); const acc = clamp((v1 - e.v) / .3, -2.5, 2.5) * o.g;
      euler(qM, -.006 * acc, 0, clamp(v * v * k * .006, -.02, .02)).premultiply(qU); M.compose(pos, qM, ONE); put(van, M, close); put(vanArt, M, true);
      const on = p.hz.length ? ss(p.hz[0], p.hz[0] + .6, t) * (1 - ss(p.hz[1], p.hz[1] + .6, t)) : 0, i = close ? 0 : 1, a = amber.m[i]; a.setColorAt(Math.min(1, a.count), glowC.setScalar(.10 + .90 * on * ss(.15, .85, .5 - .5 * Math.cos(t * TAU / 1.8)))); a.instanceColor.needsUpdate = true; put(amber, M, close); // a slow swell, never a blink
      for (const z of VAN.ax) for (const s of [1, -1]) { M2.compose(pos, qU, ONE); euler(q1, 0, z > 0 ? turn : 0, 0); a1.set(s * .765, VAN.r, z); T1.compose(a1, q1, ONE); M2.multiply(T1); euler(q1, o.roll / VAN.r % TAU, 0, 0); T1.makeRotationFromQuaternion(q1); M2.multiply(T1); if (s < 0) { T1.makeScale(-1, 1, 1); T1.elements[10] = -1; M2.multiply(T1); } put(vanWheel, M2, close); }
      return;
    }
    const V = p.V, L = LOOKS[p.look], rig = rigs[L.who], off = seated(p, t); let down = 0, sd = 1; for (const d of p.feet) { const w = ss(d.a, d.a + .6, t) * (1 - ss(d.b, d.b + .7, t)); if (w > down) { down = w; sd = d.side; } }
    // Lean: into the bend, a little to and fro with the pedals, towards the foot that is down, and onto the stand when left alone.
    const push = p.kind === 'bicycle' ? read(p.push, p, t) : 0, phi = (read(p.crank, p, t) % 1) * TAU, wob = .012 * Math.sin(phi) * push + .008 * Math.sin(o.s * .55 + p.seed) * clamp(v / 2); f.lean = read(p.lean, p, t); const lean = lerp(f.lean + wob + sd * -V.tilt * down, -.085, ss(.2, .8, off));
    euler(qM, 0, 0, lean).premultiply(qU); MB.compose(pos, qM, ONE); put(frame[p.kind + p.brand], MB, close);
    const turn = lerp(clamp(Math.atan(o.k * p.wheelbase) * 1.05, -.6, .6) + .035 * Math.sin(o.s * .55 + p.seed + 1) * clamp(v / 2), .30, ss(.2, .8, off)); axis.set(...V.axis).normalize(); qS.setFromAxisAngle(axis, turn);
    a1.set(...V.pivot); a2.copy(a1).applyQuaternion(qS); MS.compose(a1.sub(a2), qS, ONE); M.multiplyMatrices(MB, MS); put(steer[p.kind + p.brand], M, close);
    euler(q1, o.roll / V.wr % TAU, 0, 0); T1.compose(a1.set(0, V.wr, V.front), q1, ONE); M2.multiplyMatrices(M, T1); put(wheel[p.kind], M2, close); T1.compose(a1.set(0, V.wr, V.rear), q1, ONE); M2.multiplyMatrices(MB, T1); put(wheel[p.kind], M2, close);

    seat(p, t, rig);
    if (p.kind === 'bicycle') { euler(q1, phi, 0, 0); T1.compose(a1.set(...V.bb), q1, ONE); M2.multiplyMatrices(MB, T1); put(crank, M2, close); if (close) for (const s of [1, -1]) { const al = s > 0 ? phi : phi + PI; euler(q1, .20 + .19 * Math.cos(al - 4.1), 0, 0); T1.compose(a1.set(s * V.px, V.bb[1] + Math.cos(al) * V.arm, V.bb[2] + Math.sin(al) * V.arm), q1, ONE); M2.multiplyMatrices(MB, T1); put(pedal, M2, true); } }

    // The bag rides on the rack: thrown about a beat late, tipping back as they pull away, dancing a little on the asphalt.
    const late = f.lean - read(p.lean, p, t - .24), jolt = clamp(v / 3); a1.set(V.rack[0], V.rack[1] + .0032 * jolt * (Math.sin(o.s * 3.1) + .5 * Math.sin(o.s * 7.3 + 1)) + .002, V.rack[2]); euler(q1, -.020 * read(p.acc, p, t - .16) + .008 * jolt * Math.sin(o.s * 2.3), 0, -.42 * late + .010 * jolt * Math.sin(o.s * 1.7 + 2)); bagP.copy(a1).applyMatrix4(MB); bagQ.multiplyQuaternions(qM, q1);
    let who = ride;
    if (off > 0) {
      onFoot(p, t, f); ap.set(f.x, CURB, f.z); euler(aq, 0, f.yaw, 0); const w = p.walk; rig.sample(clipA, 'stand', t / rig.clips.stand.dur);
      if (!w.bag && t > w.door[0]) { rig.sample(clipB, p.idle, (t - w.door[0]) / rig.clips[p.idle].dur); W6.fill(ss(w.door[0], w.door[0] + .6, t)); blend(clipA, clipA, clipB, W6); } // begins in the standing pose, so the weight shifts from there
      if (!w.bag) { const m = ss(w.door[0] + 1.5, w.door[0] + 2.3, t) * (1 - ss(w.door[0] + 1.5 + rig.clips[p.peek].dur - .8, w.door[0] + 1.5 + rig.clips[p.peek].dur, t)); if (m > 0) { rig.sample(clipB, p.peek, clamp((t - w.door[0] - 1.5) / rig.clips[p.peek].dur, 0, .999)); W6.fill(m); blend(clipA, clipA, clipB, W6); } }
      if (f.w > 0) { rig.sample(clipB, 'walk', f.d / rig.stride); W6.fill(ss(0, 1, f.w)); blend(clipA, clipA, clipB, W6); }
      let hold = 0, lift = 0; if (w.bag) { hold = ss(w.r0, w.r1, t) * (1 - ss(w.q0, w.q1, t)); lift = ss(w.l0, w.l1, t) * (1 - ss(w.p0, w.p1, t)); }
      const bend = hold * (1 - lift), look = gaze(p, t) * (1 - hold * .5) * (1 - f.w * .4); // bend to the bag; lean back a little once it hangs on the arms
      euler(q1, .26 * bend); clipA.pq.multiply(q1); euler(q1, .20 * bend - .05 * lift, .06 * look); clipA.sp.multiply(q1); euler(q1, .20 * bend - .05 * lift, .14 * look); clipA.ch.multiply(q1); euler(q1, 0, .3 * look); clipA.nk.multiply(q1); euler(q1, -.12 * bend + .06 * lift, .4 * look); clipA.hd.multiply(q1);
      place(foot, clipA, ap, aq);
      if (hold > 0) {
        const D = BAG[p.brand], step = f.w * Math.sin(f.d / rig.stride * TAU * 2 + .6), tall = L.who === 'man' ? 0 : -.075;
        if (lift > 0) { a1.set(.008 * f.w * Math.sin(f.d / rig.stride * TAU), .93 + tall + .010 * step, .150 + D.w / 2).applyQuaternion(aq).add(ap); euler(q1, 0, -H, 0).premultiply(aq); euler(q2, .025 * step * f.w, 0, -.05); q1.multiply(q2); bagP.lerp(a1, lift); bagP.y += .07 * Math.sin(PI * lift); bagQ.slerp(q1, lift); }
        for (let i = 0; i < 2; i++) { const s = i ? 1 : -1; a1.set(-.06, .19, s * (D.d / 2 + .042)).applyQuaternion(bagQ).add(bagP); foot.tip[i].lerp(a1, hold); euler(q1, -1.05, i ? -.12 : .12, 0).premultiply(aq); foot.tq[i].slerp(q1, hold); a1.set(i ? -.48 : .48, 1.0, -.12).applyQuaternion(aq).add(ap); foot.pole[i].lerp(a1, hold); }
      }
      if (off < 1) { // getting off to the kerb side: right foot first, the left one swings through ahead of the saddle
        W6[0] = ss(.10, .85, off); W6[1] = ss(0, .8, off); W6[2] = ss(.45, 1, off); W6[3] = ss(.12, .60, off); W6[4] = ss(.25, .95, off); W6[5] = ss(.05, .42, off); blend(body, ride, foot, W6);
        const arcW = Math.sin(PI * W6[4]), sw = V.wr === .34 ? .40 : p.kind === 'moped' ? .16 : .52; a1.set(0, sw * arcW, .16 * arcW).applyQuaternion(qU); body.tip[2].add(a1); body.pole[2].add(a1); body.pel.y += .045 * Math.sin(PI * W6[0]); body.tip[3].y += .10 * Math.sin(PI * W6[5]); who = body;
      } else who = foot;
    }
    MB.compose(bagP, bagQ, ONE); put(bag[p.brand], MB, close); put(bagArt[p.brand], MB, true);
    org.set(who.pel.x, 0, who.pel.z); rig.write(who, data, row, width, org); M.makeTranslation(org.x, 0, org.z); wear(cast[p.look], M, row, close);
  }

  crowdAt(0); // work out who is on foot now, behind the loading bar, not in the first frame of play

  // ---------------------------------------------------------------- others on the road
  const mo = {}, hz = new Map();
  /** They brake for you, for anybody in the road and for a car that stands where it should not; and they tell people that they are coming. */
  function mind(p, u, dt, cam) {
    p.D.at(u, mo); const v = mo.v; p.P.at(mo.s, mo); const hl = p.van ? VAN.h : p.V.half[1], hw = p.van ? VAN.W : p.V.half[0], yaw = mo.g < 0 ? mo.yaw + PI : mo.yaw, sn = Math.sin(yaw), cs = Math.cos(yaw), x = mo.x, z = mo.z;
    if (Math.abs(z - cam.z) > 80 || Math.abs(x - cam.x) > 80) { p.hold = Math.max(0, p.hold - dt * .5); p.rate = 1; return; } if (!p.van && seated(p, u) > 0) { p.rate = 1; return; }
    let g = 99; const see = (o, r, l, w) => { const dx = o.x - x, dz = o.z - z, f = dx * sn + dz * cs; if (f <= 0 || f > 22 + l) return; let a = r, b = r; if (l) { const c = Math.abs(Math.cos(o.yaw - yaw)), s = Math.abs(Math.sin(o.yaw - yaw)); a = l * c + w * s; b = l * s + w * c; } if (Math.abs(dx * cs - dz * sn) < hw + b + (l ? .06 : .16)) g = Math.min(g, Math.max(0, f - hl - a)); };
    const P = ctx.player, crowd = ctx.crowd && ctx.crowd.list, cars = ctx.traffic && ctx.traffic.cars; if (P && P.on && !P.inside) see(P, .3, 0, 0);
    if (crowd) for (const w of crowd) if (w.x !== undefined && w.body && !w.body.pin && Math.abs(w.z - z) < 24 && Math.abs(w.x - x) < 24) see(w, .26, 0, 0); if (cars) for (const c of cars) if ((c.odd || p.hold > .1) && Math.abs(c.z - z) < 30 && Math.abs(c.x - x) < 30) see(c, 0, c.len / 2, c.hw);
    const most = Math.sqrt(2 * 3.4 * Math.max(0, g - 1.1)), want = v > .1 ? Math.min(p.hold > .05 ? 1.3 : 1, most / v) : 1; p.rate += clamp(want - p.rate, -4.5 * dt, 1.4 * dt); p.hold = Math.max(0, p.hold + (1 - p.rate) * dt); if (p.hold === 0 && p.rate > 1) p.rate = 1;
    const now = v * p.rate; if ((now > .4 || p.hold > .1) && ctx.hazards) { let h = hz.get(p); if (!h) { if (hz.size > 12) hz.clear(); hz.set(p, h = { x: 0, z: 0, yaw: 0, v: 0, hl, hw, mine: false }); } h.x = x; h.z = z; h.yaw = yaw; h.v = now; h.mine = p.hold < .1; ctx.hazards.push(h); }
  }

  // ---------------------------------------------------------------- every frame
  let frames = 0;
  ctx.tick((t, dt, camera) => {
    if (frames < 2) { frames++; return; } // the city's own shadow map is drawn on the first frame; stay out of it
    for (const p of parts) for (const m of p.m) if (m) m.count = 0;
    here(t); for (let i = 0; i < live.length; i++) mind(live[i], shift[i], clamp(dt, 0, .1), camera.position); let row = 0; for (let i = 0; i < live.length; i++) { if (live[i].van) draw(live[i], shift[i], 0, camera.position); else if (row < CAP) draw(live[i], shift[i], row++, camera.position); }
    if (row) bones.needsUpdate = true;
    for (const p of parts) for (const m of p.m) if (m) { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; }
    // Work out what comes next while nothing depends on it yet, one window per frame.
    const n = plans.size; planOf(false, Math.floor(t / WINDOW) + 1); if (plans.size === n) planOf(true, Math.floor(t / VAN_WINDOW) + 1);
  });

  const s1 = {}, s2 = {};
  movers.push((t, q, r) => {
    const L = here(t); for (let i = 0; i < L.length; i++) {
      const p = L[i], u = shift[i]; p.D.at(u, s1); p.P.at(s1.s, s1); const dx = q.x - s1.x, dz = q.z - s1.z; if (dx * dx + dz * dz < 9) {
        const c = Math.cos(s1.yaw), s = Math.sin(s1.yaw), hw = p.van ? VAN.W + .02 : p.V.half[0], hl = p.van ? VAN.h + .02 : p.V.half[1], a = dx * c - dz * s, b = dx * s + dz * c, ox = hw + r - Math.abs(a), oz = hl + r - Math.abs(b); // a: to its left, b: ahead
        if (ox > 0 && oz > 0) { const da = ox < oz ? (a < 0 ? -ox : ox) : 0, db = ox < oz ? 0 : (b < 0 ? -oz : oz); q.x += da * c + db * s; q.z += -da * s + db * c; }
      }
      if (!p.van && seated(p, u) > .5) { onFoot(p, u, s2); const h = p.walk.bag && u > p.walk.l1 && u < p.walk.p0 ? .2 : 0, ex = q.x - s2.x - Math.sin(s2.yaw) * h, ez = q.z - s2.z - Math.cos(s2.yaw) * h, d = Math.hypot(ex, ez) || 1e-4, R = r + .30 + h; if (d < R) { q.x += ex / d * (R - d); q.z += ez / d * (R - d); } }
    }
  });
}
