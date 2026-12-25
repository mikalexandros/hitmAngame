// TRAFFIC. Yellow cabs, sedans, step vans and city buses on 7th Avenue, plus cars parked down the cross streets.
// Every vehicle is modelled facing +z, standing on y = 0, centred on its own length.
// Its place on the avenue is a pure function of the shared clock, so a whole party sees the same street.
import * as THREE from 'three';
import { PAL } from '../style.js';
import { Builder, rng, mix } from '../kit.js';
import { STREETS, AVE, FAR_Z, CYCLE, AVE_GO, westLine, eastLine } from '../layout.js';

const PI = Math.PI, lerp = (a, b, t) => a + (b - a) * t, clamp01 = (v) => Math.max(0, Math.min(1, v));
/** Straight-line lookup in [[key, value], ...] with ascending keys. */
function tab(T, x) {
  if (x <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (x - T[i - 1][0]) / (T[i][0] - T[i - 1][0]));
  return T[T.length - 1][1];
}

// ---------------------------------------------------------------------------------------------------------
// Coachbuilding tools

/** Smooth open skin over a grid of points, always facing away from the point `ref`. */
function sheet(b, G, ref) {
  const R = G.length, n = G[0].length, N = G.map((r) => r.map(() => [0, 0, 0])); let out = 0;
  const acc = (p, q, r, A, B, C) => {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    out += x * (p[0] - ref[0]) + y * (p[1] - ref[1]) + z * (p[2] - ref[2]);
    for (const t of [A, B, C]) { t[0] += x; t[1] += y; t[2] += z; }
  };
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < n - 1; j++) {
    acc(G[i][j], G[i + 1][j], G[i + 1][j + 1], N[i][j], N[i + 1][j], N[i + 1][j + 1]);
    acc(G[i][j], G[i + 1][j + 1], G[i][j + 1], N[i][j], N[i + 1][j + 1], N[i][j + 1]);
  }
  const s = out < 0 ? -1 : 1;
  const v = G.map((r, i) => r.map((p, j) => b.vert(p[0], p[1], p[2], N[i][j][0] * s, N[i][j][1] * s, N[i][j][2] * s)));
  const tri = (p, q, r) => (s > 0 ? b.tri(p, q, r) : b.tri(p, r, q));
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < n - 1; j++) { tri(v[i][j], v[i + 1][j], v[i + 1][j + 1]); tri(v[i][j], v[i + 1][j + 1], v[i][j + 1]); }
}

// How far the flanks pull in towards each end of a body: [distance from the end, inset].
const INS = [[0, .20], [.04, .125], [.11, .06], [.22, .018], [.38, 0]];

/** Lower body: one skin from sill, over the shoulder and bonnet, to the other sill, with real wheel arches cut in. */
function shell(b, S, hex, lo) {
  const { W, L, belt, sill, piv, tl, tu, r, Ra, axles, crown } = S, H = L / 2, topB = Math.max(...belt.map((q) => q[1]));
  const tk = (y) => (y < piv ? tl * ((piv - y) / (piv - sill)) ** 2 : tu * ((y - piv) / (topB - piv)) ** 2);
  const ins = (z) => tab(INS, H - Math.abs(z)), B = (z) => tab(belt, z), sideX = (y, z) => W - ins(z) - tk(y);
  const under = (z) => { for (const c of axles) { const d = Math.abs(z - c); if (d < Ra - .0005) return r + Math.sqrt(Ra * Ra - d * d); } return sill; };
  const topY = (x, z) => { const u = Math.min(1, Math.abs(x) / (W - ins(z) - .13)); return B(z) + .004 + crown * (1 - u * u); };

  const nA = lo ? 5 : 10, zs = [...belt.map((q) => q[0])];
  for (const [d] of INS) zs.push(H - d, d - H);
  for (const c of axles) { zs.push(c - Ra, c + Ra); for (let i = 0; i <= nA; i++) zs.push(c + (Ra - .001) * Math.cos(PI * i / nA)); }
  zs.sort((a, c) => c - a);
  const st = zs.filter((z, i) => i === 0 || zs[i - 1] - z > .0004), rows = lo ? [.5, 1] : [.35, .7, 1];
  const rings = st.map((z) => {
    const x = W - ins(z), y0 = under(z), t0 = tk(y0), Bz = B(z), yS = Bz - .11, e = x - .13;
    const h = [[x - t0 - .10, y0 + .015, z], [x - t0 - .022, y0, z], [x - t0, y0 + .012, z]];
    for (const f of rows) { const y = lerp(y0 + .012, yS, f); h.push([x - tk(y), y, z]); }
    h.push([x - tk(yS) - .02, Bz - .045, z], [x - .075, Bz - .008, z], [e, topY(e, z), z], [e * .66, topY(e * .66, z), z], [e * .33, topY(e * .33, z), z]);
    return [...h, [0, topY(0, z), z], ...h.slice().reverse().map((p) => [-p[0], p[1], p[2]])];
  });
  const last = rings[0].length - 1;
  b.paint(hex, { gloss: .24 }).loft(rings, { colorAt: (i, j) => (j === 0 || j === last ? PAL.ink : null) });

  // Outline of the nose or tail seen from above, measured outward from the centre line.
  const P = [[0, 0], ...INS.map(([d, i]) => [W - i, d]), [W, H]], len = [0], nor = [];
  for (let i = 1; i < P.length; i++) len.push(len[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const segN = (i) => { const l = len[i + 1] - len[i]; return [(P[i + 1][1] - P[i][1]) / l, -(P[i + 1][0] - P[i][0]) / l]; };
  for (let i = 0; i < P.length; i++) { const p = segN(Math.max(0, i - 1)), q = segN(Math.min(P.length - 2, i)), x = p[0] + q[0], d = p[1] + q[1], l = Math.hypot(x, d); nor.push([x / l, d / l]); }
  const onPath = (u) => {
    const a = Math.min(Math.abs(u), len[len.length - 1]); let i = 0; while (i < P.length - 2 && a > len[i + 1]) i++;
    const f = (a - len[i]) / (len[i + 1] - len[i]); return [lerp(P[i][0], P[i + 1][0], f), lerp(P[i][1], P[i + 1][1], f), lerp(nor[i][0], nor[i + 1][0], f), lerp(nor[i][1], nor[i + 1][1], f)];
  };

  const o = { H, W, sideX, topY, B, tk };
  /** Strip wrapped round the nose (e = 1) or tail (e = -1), u0..u1 along the outline; prof = [[stand-off, y], ...]. */
  o.wrap = (e, u0, u1, prof, both = false) => {
    const us = [u0]; for (const l of [...len.slice(1).map((v) => -v).reverse(), 0, ...len.slice(1)]) if (l > u0 + .004 && l < u1 - .004) us.push(l); us.push(u1);
    const col = (u, sunk) => { const [x, d, nx, nd] = onPath(u), s = u < 0 ? -1 : 1; return prof.map(([k, y]) => { const q = sunk ? -.02 : k; return [s * (x - tk(y) * Math.min(1, x / W) + nx * q), y, e * (H - d - nd * q)]; }); };
    sheet(b, [col(u0, true), ...us.map((u) => col(u, false)), col(u1, true)], [0, (prof[0][1] + prof[prof.length - 1][1]) / 2, e * (H - 1.2)]);
    if (both) o.wrap(e, -u1, -u0, prof);
  };
  // The far model spreads its thin layers a few centimetres apart, or they flicker through each other down the avenue.
  const far = (k) => (!lo ? k : k < .05 ? k * 2.5 : k + .03);
  o.panel = (e, u0, u1, y0, y1, k = .016, both = false) => o.wrap(e, u0, u1, [[-.02, y0], [far(k), y0], [far(k), y1], [-.02, y1]], both);
  o.bumper = (e, u, y0, y1, k) => o.wrap(e, -u, u, [[-.02, y0], [k * .6, y0], [k, y0 + .045], [k, y1 - .045], [k * .6, y1], [-.02, y1]]);
  /** Raised strip along both flanks. */
  o.flank = (z0, z1, y0, y1, k) => { for (const s of [-1, 1]) {
    const row = (y, q) => [[z0, -.02], [z0, q], [z1, q], [z1, -.02]].map(([z, w]) => [s * (sideX(y, z) + Math.min(w, q)), y, z]);
    sheet(b, [row(y0, -.02), row(y0, far(k)), row(y1, far(k)), row(y1, -.02)],[0, (y0 + y1) / 2, (z0 + z1) / 2]);
  } };
  /** Door gap drawn on both flanks through [z, y] points. */
  o.seam = (pts, w = .007) => { for (const s of [-1, 1]) sheet(b, pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]), pz = -(c[1] - a[1]) / l * w, py = (c[0] - a[0]) / l * w;
    return [[s * (sideX(p[1] + py, p[0] + pz) + .005), p[1] + py, p[0] + pz], [s * (sideX(p[1] - py, p[0] - pz) + .005), p[1] - py, p[0] - pz]];
  }), [0, pts[0][1], pts[0][0]]); };
  /** Bonnet or boot gap on the top surface through [x, z] points. */
  o.seamTop = (pts, w = .007) => {
    const q = []; for (let i = 0; i < pts.length - 1; i++) { const n = Math.ceil(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / .2); for (let k = 0; k < n; k++) q.push([lerp(pts[i][0], pts[i + 1][0], k / n), lerp(pts[i][1], pts[i + 1][1], k / n)]); } q.push(pts[pts.length - 1]);
    sheet(b, q.map((p, i) => {
      const a = q[Math.max(0, i - 1)], c = q[Math.min(q.length - 1, i + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]), px = -(c[1] - a[1]) / l * w, pz = (c[0] - a[0]) / l * w;
      return [[p[0] + px, topY(p[0] + px, p[1] + pz) + .005, p[1] + pz], [p[0] - px, topY(p[0] - px, p[1] - pz) + .005, p[1] - pz]];
    }), [0, 0, pts[0][1]]);
  };

  if (!lo) { // rolled lip round each arch
    b.paint(hex, { gloss: .2, k: .82 });
    for (const c of axles) for (const s of [-1, 1]) b.tube(Array.from({ length: 11 }, (_, i) => { const a = PI * (.03 + .94 * i / 10), y = r + Math.sin(a) * Ra, z = c + Math.cos(a) * Ra; return [s * (sideX(y, z) - .004), y, z]; }), .014, 5);
  }
  // Darkness held under the car, kept inside its outline: this is what seats it on the road.
  b.paint(PAL.ink).prism([[-W + .16, H - .3], [-W + .32, H - .12], [W - .32, H - .12], [W - .16, H - .3], [W - .16, .3 - H], [W - .32, .12 - H], [.32 - W, .12 - H], [.16 - W, .3 - H]], .02, .035, { walls: false });
  return o;
}

/** Greenhouse: wrap-round glass, pillars laid over it, and a pressed roof with a drip edge. */
function cabin(b, C, hex, glassHex, lo) {
  const { y0, y1, a0, a1, c0, c1, wb, wr, r, bow, bulge = .02, fascia = 0, roofHex = hex, dome = 1 } = C; // dome puffs the roof up
  const cp = (v) => ({ y: lerp(y0, y1, v), hx: lerp(wb, wr, v) + bulge * 4 * v * (1 - v), zf: lerp(a0, a1, v), zr: lerp(c0, c1, v) });
  const plan = ({ y, hx, zf, zr }, off) => {
    const q = [], R = r + off, arc = (cx, cz, a) => { for (let i = 0; i < 4; i++) { const t = a + PI / 6 * i; q.push([cx + R * Math.cos(t), y, cz + R * Math.sin(t)]); } };
    arc(hx - r, zf - r, 0); q.push([0, y, zf + off + bow]); arc(r - hx, zf - r, PI / 2); arc(r - hx, zr + r, PI); q.push([0, y, zr - off - bow]); arc(hx - r, zr + r, PI * 1.5);
    return q;
  };
  b.paint(glassHex, { gloss: .82 }).loft([0, .33, .67, 1].map((v) => plan(cp(v), 0)), { capStart: false, capEnd: false });
  const T = cp(1), over = (k, up) => plan({ y: T.y + fascia + up, hx: T.hx - k, zf: T.zf - k, zr: T.zr + k }, .022);
  const R = [plan(cp(.955), .016), plan(T, .024)]; if (fascia) R.push(over(0, 0)); R.push(over(.02, .028 * dome), over(.1, .052 * dome), over(.28, .066 * dome), over(.5, .072 * dome));
  b.paint(roofHex, { gloss: .2 }).loft(R, { capStart: false });
  const mid = (a0 + c0) / 2, lv = [0, .5, 1];
  return {
    cp, top: T.y + fascia + .072 * dome,
    /** Corner pillar on both sides; ext(v) = how far it runs along the flank. */
    corner(front, ext, color = hex) {
      b.paint(color, { gloss: .22 });
      for (const s of [-1, 1]) sheet(b, lv.map((v) => {
        const c = cp(v), g = front ? 1 : -1, ze = front ? c.zf : c.zr, x = ext(v);
        const row = (o) => { const p = [[c.hx + o, ze - g * (r + x)]]; for (let i = 0; i < 4; i++) { const a = PI / 6 * i; p.push([c.hx - r + (r + o) * Math.cos(a), ze - g * r + g * (r + o) * Math.sin(a)]); } p.push([c.hx - r - .05, ze + g * (o + bow * .05)]); return p; };
        const out = row(.017), inn = row(-.015); return [inn[0], ...out, inn[5]].map((p) => [s * p[0], c.y, p[1]]);
      }), [0, (y0 + y1) / 2, mid]);
    },
    /** Upright post on both sides at z(v). */
    post(z, w, color, sides = [-1, 1]) {
      b.paint(color, { gloss: .2 });
      for (const s of sides) sheet(b, lv.map((v) => { const c = cp(v), q = z(v); return [[c.hx - .015, q - w / 2], [c.hx + .015, q - w / 2], [c.hx + .015, q + w / 2], [c.hx - .015, q + w / 2]].map((p) => [s * p[0], c.y, p[1]]); }), [0, (y0 + y1) / 2, z(.5)]);
    },
    /** Point just proud of the windscreen. */
    screen(x, v) { const c = cp(v); return [x, c.y, c.zf + bow * Math.max(0, 1 - Math.abs(x) / (c.hx - r)) + .022]; },
  };
}

/** Tyre and pressed wheel, outer face at |x| = xo. */
function wheel(b, xo, z, r, w, slots, lo) {
  const n = lo ? 10 : 18;
  for (const s of [-1, 1]) b.at({ x: s * xo, y: r, z, rz: -s * PI / 2 }, () => {
    b.paint(PAL.soot, { k: .9 }).lathe([[r * .72, -w], [r * .95, -w], [r, -w + .03], [r, -.032], [r * .95, -.006], [r * .72, 0], [r * .69, -.07]], n);
    b.paint(PAL.steel, { gloss: .4 }).lathe([[r * .705, -.05], [r * .705, .001], [r * .68, .012], [r * .64, .002], [r * .30, .012], [r * .21, .026], [.004, .032]], n);
    if (lo) return;
    b.paint(PAL.ink); // vents
    const at = (q, a) => [Math.cos(a) * r * q, .002 + (.64 - q) / .34 * .010 + .005, Math.sin(a) * r * q], half = PI / slots * .62;
    for (let i = 0; i < slots; i++) { const a = i / slots * PI * 2; b.face([at(.36, a - half * .7), at(.60, a - half), at(.60, a + half), at(.36, a + half * .7)], [0, 1, 0]); }
  });
}

function mirrors(b, x, y, z, hex) {
  for (const s of [-1, 1]) {
    b.paint(PAL.soot).tube([[s * (x - .10), y - .03, z + .02], [s * (x + .03), y, z]], .025, 5);
    b.paint(hex, { gloss: .25 }).box({ w: .21, h: .135, d: .10, x: s * (x + .10), y: y - .055, z: z + .01, ch: .03 });
    b.paint(PAL.glassBlue, { gloss: .9 }).quad([s * (x + .10) - .075, y - .035, z - .055], [s * (x + .10) + .075, y - .035, z - .055], [s * (x + .10) + .075, y + .06, z - .055], [s * (x + .10) - .075, y + .06, z - .055], [0, 0, -1]);
  }
}
function handles(b, o, zs, y, hex) { b.paint(hex, { gloss: .35, k: .8 }); for (const z of zs) for (const s of [-1, 1]) b.box({ w: .03, h: .034, d: .17, x: s * (o.sideX(y, z) + .008), y, z, ch: .009 }); }
function wipers(b, cab, a, c) { b.paint(PAL.ink); for (const [x0, x1] of [[a, a + c], [a - c, a]]) b.tube([cab.screen(x0, .15), cab.screen((x0 + x1) / 2, .19), cab.screen(x1, .22)], .009, 4); }
function plate(b, e, z, y, lo) { const f = e * (z + (lo ? .035 : .01)); b.paint(PAL.ink).box({ w: .36, h: .18, d: .03, y: y - .09, z: e * (z - .015), ch: .006 }); b.paint(PAL.ochre, { k: 1.1 }).quad([-.155, y - .07, f], [.155, y - .07, f], [.155, y + .07, f], [-.155, y + .07, f], [0, 0, e]); }

// ---------------------------------------------------------------------------------------------------------
// The vehicles: cab (and sedan), step van, SUV, bus

const CAB = { W: .99, L: 5.38, sill: .24, piv: .56, tl: .07, tu: .10, r: .35, Ra: .41, axles: [1.66, -1.36], crown: .07,
  belt: [[-2.69, .90], [-2.62, .96], [-2.42, 1.015], [-1.6, 1.06], [-1.0, 1.06], [0, 1.05], [.95, 1.05], [1.6, 1.02], [2.35, .985], [2.6, .94], [2.69, .87]] };

/** Round lamp in a chrome ring on the flat of the nose (e = 1) or tail (e = -1). */
function roundLamp(b, e, x, y, z, r, hex, glow, lo) {
  for (const s of [-1, 1]) b.at({ x: s * x, y, z: e * z, rx: e * PI / 2 }, () => {
    b.paint(PAL.steel, { gloss: .5 }).lathe([[r, -.04], [r + .012, .035], [r * .93, .055], [r * .82, .045]], lo ? 8 : 14);
    b.paint(hex, { glow, gloss: .3 }).lathe([[r * .84, .04], [r * .66, .075], [r * .32, .092], [.004, .096]], lo ? 8 : 14);
  });
}

/** The old big-shouldered city cab: long bonnet, balloon roof, bumpers like park benches. In plain paint it is the family sedan. */
function buildCab(lo, hex, taxi) {
  const b = new Builder(), o = shell(b, CAB, hex, lo), H = o.H;
  const cab = cabin(b, { y0: 1.02, y1: 1.50, a0: .95, a1: .42, c0: -1.62, c1: -1.02, wb: .87, wr: .66, r: .14, bow: .07, dome: 2.3 }, hex, PAL.glassDark, lo);
  cab.corner(true, () => .04); cab.corner(false, (v) => lerp(.32, .20, v)); cab.post((v) => lerp(-.13, -.19, v), .10, taxi ? PAL.ink : hex);
  for (const z of CAB.axles) wheel(b, .925, z, CAB.r, .22, 8, lo);

  // Nose: round lamps, a tall toothy grille, a full-width chrome bumper with a black rubber line.
  b.paint(PAL.steel, { gloss: .5, k: 1.08 }); o.bumper(1, 1.6, .25, .47, .13); o.bumper(-1, 1.78, .27, .49, .13);
  for (const e of [-1, 1]) for (const s of [-1, 1]) b.box({ w: .11, h: .31, d: .09, x: s * .5, y: .22, z: e * (H + .135), ch: .025 });
  b.paint(PAL.ink); o.panel(1, -1.5, 1.5, .345, .38, .137); o.panel(-1, -1.7, 1.7, .365, .40, .137);
  roundLamp(b, 1, .585, .67, H, .15, PAL.lamp, 1.2, lo);
  b.paint(PAL.ochre, { glow: .5, gloss: .4 }); o.panel(1, .86, 1.14, .62, .72, .024, true);
  b.paint(PAL.steel, { gloss: .55, k: 1.05 }); o.panel(1, -.385, .385, .50, .825, .02);
  b.paint(PAL.ink); o.panel(1, -.345, .345, .535, .79, .03);
  // Tail: broad red clusters either side of the plate.
  b.paint(PAL.steel, { gloss: .5 }); o.panel(-1, .40, 1.24, .58, .82, .016, true);
  b.paint(PAL.red, { glow: 1.7, gloss: .3 }); o.panel(-1, .56, 1.21, .605, .795, .032, true);
  b.paint(PAL.bone, { gloss: .4 }); o.panel(-1, .43, .53, .605, .795, .032, true);
  plate(b, -1, H + .018, .70, lo);
  b.paint(PAL.steel, { gloss: .5 }); o.flank(-.92, 1.22, .625, .665, .018);
  mirrors(b, .91, 1.13, .72, hex);

  const y = cab.top - .012, zr = -.30;
  if (taxi) {
    // Chequer band: cream with two staggered rows of black.
    b.paint(PAL.cream); o.flank(-.94, 1.26, .775, .935, .008);
    b.paint(PAL.ink); const n = lo ? 7 : 14, w = 2.2 / n, ym = .855;
    for (let i = 0; i < n; i++) { const y0 = i % 2 ? ym : .778, y1 = i % 2 ? .932 : ym, z0 = -.94 + i * w, z1 = z0 + w; const k = lo ? .05 : .014; for (const s of [-1, 1]) b.quad([s * (o.sideX(y0, z0) + k), y0, z0], [s * (o.sideX(y0, z1) + k), y0, z1], [s * (o.sideX(y1, z1) + k), y1, z1], [s * (o.sideX(y1, z0) + k), y1, z0], [s, 0, 0]); }
    // Roof light, as big as a loaf tin.
    b.paint(PAL.soot).box({ w: .70, h: .06, d: .26, y, z: zr, ch: .015 });
    b.paint(PAL.cream, { glow: .8 }).box({ w: .82, h: .24, d: .24, y: y + .05, z: zr, ch: .05 });
  }
  if (lo) return b;

  b.paint(PAL.steel, { gloss: .55, k: 1.08 }); for (const v of [.585, .645, .705, .765]) o.panel(1, -.345, .345, v - .015, v + .012, .042);
  if (taxi) { // T A X I drawn as pen strokes, front and back.
    const bar = (x0, y0, x1, y1, w = .0085) => { const l = Math.hypot(x1 - x0, y1 - y0), px = -(y1 - y0) / l * w, py = (x1 - x0) / l * w; b.face([[x0 + px, y0 + py, 0], [x1 + px, y1 + py, 0], [x1 - px, y1 - py, 0], [x0 - px, y0 - py, 0]], [0, 0, 1]); };
    b.paint(PAL.ink);
    for (const ry of [0, PI]) b.at({ x: ry ? -.041 : .041, y: y + .17, z: zr + (ry ? -.1235 : .1235), ry, s: 1.5 }, () => {
      const h = .042;
      bar(-.235, h - .008, -.125, h - .008); bar(-.18, h - .008, -.18, -h);
      bar(-.105, -h, -.055, h); bar(-.055, h, -.005, -h); bar(-.085, -.014, -.025, -.014, .007);
      bar(.022, -h, .112, h); bar(.022, h, .112, -h);
      bar(.17, -h, .17, h, .0105);
    });
  }

  b.paint(PAL.ink);
  o.seam([[1.0, .99], [1.02, .78], [1.04, .36]]); o.seam([[-.125, .99], [-.125, .36]]); o.seam([[-1.16, .99], [-1.14, .84], [-1.02, .70]]); o.seam([[1.04, .355], [-.9, .355]]);
  o.seamTop([[-.70, 1.12], [-.74, 1.7], [-.70, 2.46], [-.60, 2.57], [.60, 2.57], [.70, 2.46], [.74, 1.7], [.70, 1.12]]);
  o.seamTop([[-.70, -1.80], [-.72, -2.44], [-.64, -2.56], [.64, -2.56], [.72, -2.44], [.70, -1.80]]);
  handles(b, o, [.03, -.95], .95, PAL.steel); wipers(b, cab, .08, .50);
  return b;
}

const VAN = { W: 1.04, L: 5.7, sill: .34, piv: .80, tl: .06, tu: .03, r: .37, Ra: .45, axles: [1.85, -1.65], crown: .05,
  belt: [[-2.85, 2.36], [-2.80, 2.46], [-2.6, 2.52], [1.42, 2.54], [1.62, 2.46], [2.22, 1.32], [2.32, 1.23], [2.75, 1.08], [2.85, .94]] };

/** Step van: a bread box on wheels with a stub of a nose. No lettering, one broad painted band. */
function buildVan(lo, hex, band) {
  const b = new Builder(), o = shell(b, VAN, hex, lo), H = o.H;
  for (const z of VAN.axles) wheel(b, .965, z, VAN.r, .24, 6, lo);
  // Upright windscreen in two flat panes, laid on the slope of the nose.
  const slope = (x0, x1, z0, z1, q) => sheet(b, [z0, (z0 + z1) / 2, z1].map((z) => [x0, (x0 + x1) / 2, x1].map((x) => [x, o.topY(x, z) + q, z + q * 1.6])), [0, 1, 0]);
  const m = lo ? 3 : 1; // far model: layers further apart
  b.paint(PAL.soot); slope(-.86, .86, 2.17, 1.66, .012 * m);
  b.paint(PAL.glassBlue, { gloss: .85, k: .7 }); slope(-.81, -.04, 2.13, 1.70, .026 * m); slope(.04, .81, 2.13, 1.70, .026 * m);
  const side = (z0, z1, y0, y1, q) => { for (const s of [-1, 1]) b.quad([s * (o.sideX(y0, z0) + q), y0, z0], [s * (o.sideX(y0, z1) + q), y0, z1], [s * (o.sideX(y1, z1) + q), y1, z1], [s * (o.sideX(y1, z0) + q), y1, z0], [s, 0, 0]); };
  b.paint(PAL.soot); side(.94, 1.56, 1.42, 2.24, .012 * m); b.paint(PAL.glassDark, { gloss: .8 }); side(1.0, 1.50, 1.48, 2.18, .022 * m);
  b.paint(band, { gloss: .1 }); o.flank(-2.42, .80, 1.12, 1.62, .012);
  b.paint(hex, { gloss: .15, k: .9 }).box({ w: 1.5, h: .13, d: 3.5, y: 2.55, z: -.65, ch: .05 });
  b.paint(PAL.soot); o.bumper(1, 1.7, .34, .56, .12); o.bumper(-1, 1.8, .36, .56, .12);
  roundLamp(b, 1, .62, .77, H, .135, PAL.lamp, 1.2, lo); roundLamp(b, -1, .68, .84, H, .10, PAL.red, 1.7, lo);
  b.paint(PAL.steel, { gloss: .5 }); o.panel(1, -.42, .42, .60, .90, .018); b.paint(PAL.ink); o.panel(1, -.38, .38, .635, .865, .028);
  // Rear doors; the gap between them starts above the number plate
  const f = -(H + (lo ? .05 : .012));
  b.paint(PAL.ink); b.quad([-.012, .97, f], [.012, .97, f], [.012, 2.22, f], [-.012, 2.22, f], [0, 0, -1]);
  b.paint(PAL.glassDark, { gloss: .8 }); for (const s of [-1, 1]) b.quad([s * .12, 1.52, f], [s * .60, 1.52, f], [s * .60, 2.04, f], [s * .12, 2.04, f], [0, 0, -1]);
  plate(b, -1, H + .012, .86, lo); mirrors(b, 1.0, 1.42, 1.72, PAL.soot);
  if (lo) return b;
  b.paint(PAL.steel, { gloss: .5 }); for (const v of [.69, .75, .81]) o.panel(1, -.38, .38, v - .012, v + .012, .038);
  b.paint(PAL.ink); o.seam([[.88, 2.32], [.88, .44]]); o.seam([[1.60, 2.20], [1.60, .92]]); o.seam([[.88, 2.32], [1.52, 2.32]]); o.seam([[-.75, 2.30], [-.75, .46]]);
  handles(b, o, [1.02, -.62], 1.06, PAL.steel);
  return b;
}

const SUV = { W: .99, L: 5.2, sill: .30, piv: .74, tl: .06, tu: .08, r: .39, Ra: .455, axles: [1.66, -1.32], crown: .06,
  belt: [[-2.6, 1.06], [-2.54, 1.135], [-2.35, 1.17], [1.05, 1.16], [1.9, 1.115], [2.35, 1.075], [2.54, 1.01], [2.6, .93]] };

function buildSuv(lo, hex) {
  const b = new Builder(), o = shell(b, SUV, hex, lo), H = o.H;
  const cab = cabin(b, { y0: 1.13, y1: 1.745, a0: 1.13, a1: .46, c0: -2.49, c1: -2.28, wb: .87, wr: .71, r: .10, bow: .07, dome: 1.9 }, hex, PAL.glassDark, lo);
  cab.corner(true, () => .035); cab.corner(false, (v) => lerp(.16, .20, v)); cab.post((v) => lerp(-.02, -.07, v), .09, PAL.ink); cab.post((v) => lerp(-1.06, -1.16, v), .15, hex);
  for (const z of SUV.axles) wheel(b, .93, z, SUV.r, .24, 5, lo);

  b.paint(hex, { gloss: .2, k: .9 }); o.bumper(1, 1.33, .36, .60, .08); o.bumper(-1, 1.58, .40, .64, .085);
  b.paint(PAL.ink); o.panel(1, -.62, .62, .40, .475, .092);
  b.paint(PAL.steel, { gloss: .6 }); o.panel(1, -.47, .47, .625, .885, .018);
  b.paint(PAL.ink); o.panel(1, -.435, .435, .655, .858, .029);
  b.paint(PAL.soot); o.panel(1, .50, 1.16, .70, .875, .014, true);
  b.paint(PAL.lamp, { glow: 1.15, gloss: .4 }); o.panel(1, .54, .86, .722, .855, .027, true);
  b.paint(PAL.ochre, { glow: .4, gloss: .4 }); o.panel(1, .89, 1.12, .722, .855, .027, true);
  b.paint(PAL.oxblood, { gloss: .4 }); o.panel(-1, .76, 1.13, .70, 1.0, .014, true);
  b.paint(PAL.red, { glow: 1.25, gloss: .3 }); o.panel(-1, .785, 1.10, .80, .98, .026, true);
  b.paint(PAL.bone, { gloss: .4 }); o.panel(-1, .785, 1.02, .72, .785, .026, true);
  plate(b, -1, H + .018, .84, lo);
  b.paint(PAL.soot); for (const s of [-1, 1]) b.box({ w: .15, h: .055, d: 1.92, x: s * .955, y: .285, z: .16, ch: .018 });
  mirrors(b, .92, 1.225, .86, hex);
  if (lo) return b;

  b.paint(PAL.steel, { gloss: .6 }); for (const y of [.705, .757, .809]) o.panel(1, -.43, .43, y - .009, y + .009, .037);
  for (const s of [-1, 1]) { // roof rails on short feet
    b.paint(PAL.steel, { gloss: .45, k: .8 }).tube([[s * .55, 1.83, .05], [s * .56, 1.91, -.08], [s * .56, 1.92, -1.05], [s * .56, 1.91, -1.98], [s * .55, 1.83, -2.1]], .02, 6);
    b.box({ w: .045, h: .09, d: .12, x: s * .558, y: 1.83, z: -1.05, ch: .012 });
  }
  b.paint(PAL.ink);
  o.seam([[1.08, 1.11], [1.10, .86], [1.10, .40]]); o.seam([[-.01, 1.11], [-.01, .40]]); o.seam([[-1.03, 1.11], [-1.01, .90], [-.94, .72]]); o.seam([[1.10, .395], [-.85, .395]]);
  o.seamTop([[-.74, 1.28], [-.77, 1.8], [-.74, 2.38], [-.64, 2.49], [.64, 2.49], [.74, 2.38], [.77, 1.8], [.74, 1.28]]);
  handles(b, o, [.14, -.86], .955, hex); wipers(b, cab, .06, .54);
  return b;
}

const BUS = { W: 1.275, L: 12, sill: .34, piv: .75, tl: .03, tu: .012, r: .48, Ra: .555, axles: [3.25, -3.1], crown: .01,
  belt: [[-6, 1.26], [-5.94, 1.30], [5.94, 1.30], [6, 1.26]] };

function buildBus(lo) {
  const b = new Builder(), white = PAL.white, blue = mix(PAL.navy, PAL.glassBlue, .45), o = shell(b, BUS, white, lo), H = o.H;
  const cab = cabin(b, { y0: 1.27, y1: 2.46, a0: 5.92, a1: 5.80, c0: -5.9, c1: -5.86, wb: 1.237, wr: 1.215, r: .13, bow: .06, bulge: .006, fascia: .34, roofHex: white, dome: 1.9 }, white, PAL.glassDark, lo);
  cab.corner(true, () => .05); cab.corner(false, () => 1.15);
  for (const z of [3.95, 2.45, .95, -.55, -2.05, -3.45]) cab.post(() => z, .16, PAL.slate);
  for (const z of BUS.axles) wheel(b, 1.215, z, BUS.r, .28, 10, lo);

  // One fat blue belt the whole way round, another under the roof.
  b.paint(blue, { gloss: .2 }); o.panel(1, 1.09, 7.15, 1.045, 1.215, .012, true); o.panel(-1, -7.15, 7.15, 1.045, 1.215, .012);
  for (const s of [-1, 1]) b.box({ w: .03, h: .22, d: 11.1, x: s * 1.238, y: 2.53, z: -.03, ch: .008 });
  b.paint(PAL.slate); o.flank(-2.5, 2.65, .35, .47, .014);
  b.paint(PAL.soot); o.bumper(1, 1.95, .31, .56, .10); o.bumper(-1, 1.95, .33, .56, .09);

  // Face
  b.paint(PAL.glassDark, { gloss: .7 }); o.panel(1, -1.06, 1.06, .93, 1.262, .018);
  roundLamp(b, 1, .88, .75, H, .14, PAL.lamp, 1.2, lo); roundLamp(b, 1, .52, .75, H, .11, PAL.lamp, 1.0, lo);
  b.paint(PAL.ochre, { glow: .5 }); o.panel(1, 1.13, 1.32, .66, .82, .027, true);
  b.paint(PAL.ink, { gloss: .3 }).box({ w: 2.1, h: .33, d: .16, y: 2.46, z: 5.845, ch: .03 });
  b.paint(PAL.ochre, { glow: 1.25 }).rect(-.94, 2.52, .94, 2.73, 5.955);
  b.paint(PAL.ink).tube([cab.screen(0, .02), cab.screen(0, .5), cab.screen(0, .94)], .016, 5);

  // Tail: engine louvres and stacked round-cornered lamps
  b.paint(PAL.soot); o.panel(-1, -.72, .72, .62, 1.03, .016);
  b.paint(PAL.red, { glow: 1.2 }); o.panel(-1, .88, 1.05, .82, 1.03, .024, true);
  b.paint(PAL.ochre, { glow: .4 }); o.panel(-1, .88, 1.05, .62, .78, .024, true);
  b.paint(white, { gloss: .15, k: .92 }).box({ w: 2.05, h: .30, d: .10, y: 2.16, z: -5.915, ch: .03 });

  // Doors open to the kerb: the right-hand side, which is -x when the bus faces +z.
  for (const [zc, w] of [[4.92, 1.16], [-1.32, 1.20]]) {
    b.paint(PAL.soot).box({ w: .14, h: 2.03, d: w, x: -1.225, y: .40, z: zc, ch: .02 });
    for (const k of [-1, 1]) {
      const z0 = zc + k * w * .25 - w * .205, z1 = zc + k * w * .25 + w * .205, x = lo ? -1.335 : -1.305, g = x - (lo ? .04 : .02);
      b.paint(PAL.steel, { gloss: .35 }).quad([x, .46, z0], [x, .46, z1], [x, 2.37, z1], [x, 2.37, z0], [-1, 0, 0]);
      b.paint(PAL.glassDark, { gloss: .8 }).quad([g, .56, z0 + .05], [g, .56, z1 - .05], [g, 2.31, z1 - .05], [g, 2.31, z0 + .05], [-1, 0, 0]);
    }
  }
  // Roof plant
  b.paint(PAL.bone, { k: .95 }).box({ w: 1.6, h: .32, d: 2.6, y: 2.87, z: -3.9, ch: .1 });
  b.paint(PAL.concrete).box({ w: .8, h: .15, d: .8, y: 2.88, z: 2.6, ch: .04 });
  // Mirrors on forward arms
  for (const s of [-1, 1]) {
    b.paint(PAL.soot).tube([[s * 1.10, 2.52, 5.80], [s * 1.30, 2.50, 6.10], [s * 1.40, 2.36, 6.16]], .022, 6);
    b.box({ w: .24, h: .42, d: .11, x: s * 1.42, y: 1.95, z: 6.15, ch: .04 });
    b.paint(PAL.glassBlue, { gloss: .9 }).quad([s * 1.42 - .09, 1.99, 6.08], [s * 1.42 + .09, 1.99, 6.08], [s * 1.42 + .09, 2.33, 6.08], [s * 1.42 - .09, 2.33, 6.08], [0, 0, -1]);
  }
  if (lo) return b;

  b.paint(PAL.granite); for (let i = 0; i < 6; i++) b.box({ w: 1.34, h: .022, d: .03, y: .66 + i * .06, z: -(H + .022), ch: .007 });
  b.paint(PAL.slate); // skirt panel joints and window transoms
  for (const z of [1.9, .55, -.45]) o.seam([[z, 1.05], [z, .50]], .006);
  for (const z of [-4.3, -5.2]) o.seam([[z, 1.05], [z, .42]], .006);
  for (const s of [-1, 1]) for (const [z0, z1] of s < 0 ? [[2.5, 3.9], [1.0, 2.4], [-.5, .9], [-3.4, -2.1]] : [[4.0, 5.55], [2.5, 3.9], [1.0, 2.4], [-.5, .9], [-2.0, -.6], [-3.4, -2.1]])
    b.box({ w: .03, h: .035, d: z1 - z0, x: s * 1.226, y: 2.12, z: (z0 + z1) / 2, ch: .008 });
  b.paint(PAL.ink); for (const s of [-1, 1]) b.tube([cab.screen(s * .12, .02), cab.screen(s * .32, .22), cab.screen(s * .56, .44)], .011, 4);
  return b;
}

// ---------------------------------------------------------------------------------------------------------
// Movement

const PITCH = 7.4, SLOTS = 7, STOP = 10.5, BLOCK = 80, SPAN = FAR_Z * 2, LAPS = Math.round(SPAN / BLOCK);
const GAP = .6, RUN = 17.4, UP = 4.2, DOWN = 5, TOP = 1 / (RUN - (UP + DOWN) / 2); // seconds between starts, trip time, speeding up, braking
// 42nd Street is wider than the rest, so its queue stands back a further 3.7 m to keep the crosswalk open.
const wide = STREETS[STREETS.length - 1].z, ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const settle = (s) => s - 3.7 * ss(wide - 90, wide - 66, s) * (1 - ss(wide - 5, wide + 18, s));

function eased(u) {
  if (u <= 0) return 0; if (u >= RUN) return 1;
  if (u < UP) return TOP * u * u / (2 * UP);
  if (u < RUN - DOWN) return TOP * (u - UP / 2);
  return 1 - TOP * (RUN - u) * (RUN - u) / (2 * DOWN);
}
/** Centre z of an avenue vehicle at world time t. */
function where(v, t) {
  const n = Math.floor(t / CYCLE), go = eased(t - n * CYCLE - AVE_GO[0] - v.delay);
  let s = v.base + BLOCK * ((n % LAPS) + go) + FAR_Z; s = s - Math.floor(s / SPAN) * SPAN - FAR_Z;
  return settle(s) - v.len / 2;
}

export function build(ctx) {
  const { scene, low, collide, movers, paintMat } = ctx, rnd = rng(4207);
  const kind = (make, S) => ({ make, len: S.L, w: S.W * 2, list: [], lods: null });
  const taxi = kind((lo) => buildCab(lo, PAL.cab, true), CAB), sedans = [PAL.oxblood, mix(PAL.denim, PAL.glassTeal, .3)].map((p) => kind((lo) => buildCab(lo, p, false), CAB)), suv = kind((lo) => buildSuv(lo, PAL.soot), SUV);
  const vans = [[PAL.cream, PAL.red], [PAL.bottle, PAL.cream]].map(([p, q]) => kind((lo) => buildVan(lo, p, q), VAN)), bus = kind((lo) => buildBus(lo), BUS), kinds = [taxi, ...sedans, suv, ...vans, bus];
  const car = () => { const r = rnd(); return r < .69 ? taxi : r < .83 ? sedans[r < .76 ? 0 : 1] : r < .89 ? suv : vans[r < .945 ? 0 : 1]; };

  // Queues: packed at the light, a little looser towards the back.
  const moving = [], fill = [.96, .94, .92, .88, .84, .76, .66];
  for (let lane = 0; lane < AVE.lanes.length; lane++) for (let k = 0; k < LAPS; k++) {
    const line = -FAR_Z + k * BLOCK + BLOCK - STOP;
    for (let i = 0; i < SLOTS; i++) {
      const roll = rnd(), wantBus = rnd() < .13; if (roll > fill[i] * (low ? .75 : 1)) continue;
      const big = lane === 0 && wantBus && i < SLOTS - 1, K = big ? bus : car();
      const v = { K, x: AVE.lanes[lane] + (rnd() - .5) * (big ? .1 : .26), z: 0, s: 0, c: 1, base: line - i * PITCH - rnd() * .5, len: K.len, hw: K.w / 2, delay: .3 + lane * .12 + i * GAP, moves: true };
      moving.push(v); K.list.push(v); if (big) i++;
    }
  }

  // Parked along the cross-street kerbs, beyond the square, short of the ends where people turn round.
  for (const st of STREETS) for (const side of [-1, 1]) {
    if (st.n === 48 && side < 0) continue;
    const z = st.z + side * (st.road - 1.18), chance = side > 0 ? .74 : .46;
    const spot = (x) => {
      if (rnd() > chance || (st.n === 43 && side < 0 && Math.abs(x - 66) < 3.95)) return; // steam stack stands here
      const K = car(), px = x + (rnd() - .5) * .5, pz = z + (rnd() - .5) * .14;
      // Even streets run east, odd streets west; on two-way 42nd the south kerb faces east and the north kerb west.
      const turn = (st.n === 42 ? side : st.n % 2 ? -1 : 1) * PI / 2;
      K.list.push({ K, x: px, z: pz, s: Math.sin(turn), c: Math.cos(turn), len: K.len, hw: K.w / 2, moves: false });
      collide.box(px, pz, K.w, K.len, turn);
    };
    for (let x = Math.min(-62, westLine(st.z) - 4) - 4; x >= -88; x -= 6.5) spot(x);
    for (let x = Math.max(62, eastLine(st.z) + 4) + 4; x <= 92; x += 6.5) spot(x);
  }

  for (const K of kinds) K.lods = [false, true].map((lo) => {
    const m = new THREE.InstancedMesh(K.make(lo).geometry(), paintMat, Math.max(1, K.list.length));
    m.name = 'traffic'; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.visible = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m;
  });

  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), ball = new THREE.Sphere(new THREE.Vector3(), 4), NEAR = low ? 26 : 42;
  let frames = 0;
  ctx.tick((t, dt, camera) => {
    // The city's shadow map is drawn once, on the first frame. Stay out of it, or cars would leave shadows behind.
    if (frames < 2) { frames++; return; }
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(pm);
    const c = camera.position;
    for (const K of kinds) {
      let a = 0, f = 0; const A = K.lods[0].instanceMatrix.array, F = K.lods[1].instanceMatrix.array;
      ball.radius = K.len / 2 + .6;
      for (const v of K.list) {
        if (v.moves) v.z = where(v, t);
        const d = Math.hypot(v.x - c.x, v.z - c.z); ball.center.set(v.x, 1, v.z);
        if (d > 24 && !fr.intersectsSphere(ball)) continue;
        const near = d < NEAR, m = near ? A : F, j = (near ? a++ : f++) * 16;
        m[j] = v.c; m[j + 1] = 0; m[j + 2] = -v.s; m[j + 3] = 0; m[j + 4] = 0; m[j + 5] = 1; m[j + 6] = 0; m[j + 7] = 0;
        m[j + 8] = v.s; m[j + 9] = 0; m[j + 10] = v.c; m[j + 11] = 0; m[j + 12] = v.x; m[j + 13] = 0; m[j + 14] = v.z; m[j + 15] = 1;
      }
      K.lods[0].count = a; K.lods[1].count = f;
      for (const m of K.lods) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
    }
  });

  // Avenue vehicles always point down the avenue, so their boxes line up with x and z.
  movers.push((t, p, r) => {
    if (p.x < AVE.x0 - 2 || p.x > AVE.x1 + 2) return;
    for (const v of moving) {
      const dx = p.x - v.x, ox = v.hw + r - Math.abs(dx); if (ox <= 0) continue;
      const dz = p.z - where(v, t), oz = v.len / 2 + r - Math.abs(dz); if (oz <= 0) continue;
      if (ox < oz) p.x += dx < 0 ? -ox : ox; else p.z += dz < 0 ? -oz : oz;
    }
  });
}
