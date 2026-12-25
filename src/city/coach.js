// THE COACHWORKS. Every vehicle that is not a bicycle: yellow cab, sedan, SUV, step van, city bus, and the bare cab that laxi.js dresses.
// All are modelled facing +z, standing on y = 0, centred on their own length; +x is the driver's left.
//
//   VEHICLES[kind].make(lo)   the whole car in one piece: closed doors, dark glass, wheels on. For the distance, and for whoever borrows a car
//   VEHICLES[kind].split()    the same car in pieces, for close by: body with a real inside, three doors, their panes, the glass
//   SPEC[shape]               sizes, seats, door hinges, lamps
// Both come out of the same moulds, so nobody sees the one change into the other.
import { PAL } from '../style.js';
import { Builder, mix, ring } from '../kit.js';

const PI = Math.PI, lerp = (a, b, t) => a + (b - a) * t;
/** Straight-line lookup in [[key, value], ...] with ascending keys. */
function tab(T, x) {
  if (x <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (x - T[i - 1][0]) / (T[i][0] - T[i - 1][0]));
  return T[T.length - 1][1];
}

// ---------------------------------------------------------------------------------------------------------
// Coachbuilding tools

/** Smooth open skin over a grid of points, always facing away from the point `ref`. */
export function sheet(b, G, ref) {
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

/**
 * Greenhouse: wrap-round glass, pillars laid over it, and a pressed roof with a drip edge.
 * cut: the car is built in pieces. Then the glass goes into cut.glass (C.solid: only the windscreen), the side windows are left to pane(), and what
 * you see from the seats (pillars from behind, the lining of the roof) is modelled too.
 */
function cabin(b, C, hex, glassHex, lo, cut = null) {
  const { y0, y1, a0, a1, c0, c1, wb, wr, r, bow, bulge = .02, fascia = 0, roofHex = hex, dome = 1 } = C; // dome puffs the roof up
  const cp = (v) => ({ y: lerp(y0, y1, v), hx: lerp(wb, wr, v) + bulge * 4 * v * (1 - v), zf: lerp(a0, a1, v), zr: lerp(c0, c1, v) });
  const plan = ({ y, hx, zf, zr }, off) => {
    const q = [], R = r + off, arc = (cx, cz, a) => { for (let i = 0; i < 4; i++) { const t = a + PI / 6 * i; q.push([cx + R * Math.cos(t), y, cz + R * Math.sin(t)]); } };
    arc(hx - r, zf - r, 0); q.push([0, y, zf + off + bow]); arc(r - hx, zf - r, PI / 2); arc(r - hx, zr + r, PI); q.push([0, y, zr - off - bow]); arc(hx - r, zr + r, PI * 1.5);
    return q;
  };
  const mid = (a0 + c0) / 2, my = (y0 + y1) / 2, lv = [0, .5, 1], four = [0, .33, .67, 1];
  if (!cut) b.paint(glassHex, { gloss: .82 }).loft(four.map((v) => plan(cp(v), 0)), { capStart: false, capEnd: false });
  else {
    cut.glass.paint(glassHex, { gloss: .9 }); sheet(cut.glass, four.map((v) => plan(cp(v), 0).slice(0, 9)), [0, my, mid]); // the windscreen, from one side window round to the other
    const back = C.solid ? b : cut.glass; back.paint(glassHex, { gloss: C.solid ? .82 : .9 }); sheet(back, four.map((v) => plan(cp(v), 0).slice(9, 18)), [0, my, mid]);
  }
  const T = cp(1), over = (k, up) => plan({ y: T.y + fascia + up, hx: T.hx - k, zf: T.zf - k, zr: T.zr + k }, .022);
  const R = [plan(cp(.955), .016), plan(T, .024)]; if (fascia) R.push(over(0, 0)); R.push(over(.02, .028 * dome), over(.1, .052 * dome), over(.28, .066 * dome), over(.5, .072 * dome));
  b.paint(roofHex, { gloss: .2 }).loft(R, { capStart: false });
  if (cut) { // the lining, a hand's breadth of felt that faces down
    const U = (fascia ? [R[0], over(.03, -fascia + .01)] : R.slice(1)).map((q) => q.map((p) => [p[0] * .975, p[1] - .03, p[2]])); b.paint(LINING); sheet(b, U.map((q) => [...q, q[0]]), [0, T.y + 6, (a1 + c1) / 2]); b.face(U[U.length - 1], [0, -1, 0]);
  }
  return {
    cp, r, top: T.y + fascia + .072 * dome,
    /** Corner pillar on both sides; ext(v) = how far it runs along the flank. */
    corner(front, ext, color = hex) {
      const g = front ? 1 : -1, row = (v, o) => { const c = cp(v), ze = front ? c.zf : c.zr, p = [[c.hx + o, ze - g * (r + ext(v))]]; for (let i = 0; i < 4; i++) { const a = PI / 6 * i; p.push([c.hx - r + (r + o) * Math.cos(a), ze - g * r + g * (r + o) * Math.sin(a)]); } p.push([c.hx - r - .05, ze + g * (o + bow * .05)]); return p; };
      for (const s of [-1, 1]) {
        b.paint(color, { gloss: .22 }); sheet(b, lv.map((v) => { const out = row(v, .017), inn = row(v, -.015); return [inn[0], ...out, inn[5]].map((p) => [s * p[0], cp(v).y, p[1]]); }), [0, my, mid]);
        if (cut) { b.paint(TRIM); sheet(b, lv.map((v) => row(v, -.016).map((p) => [s * p[0], cp(v).y, p[1]])), [s * 6, my, (front ? a0 : c0) + g * 6]); }
      }
    },
    /** Upright post on both sides at z(v). */
    post(z, w, color, sides = [-1, 1]) {
      for (const s of sides) {
        b.paint(color, { gloss: .2 }); sheet(b, lv.map((v) => { const c = cp(v), q = z(v); return [[c.hx - .015, q - w / 2], [c.hx + .015, q - w / 2], [c.hx + .015, q + w / 2], [c.hx - .015, q + w / 2]].map((p) => [s * p[0], c.y, p[1]]); }), [0, my, z(.5)]);
        if (cut) { b.paint(TRIM); sheet(b, lv.map((v) => { const c = cp(v), q = z(v); return [[s * (c.hx - .016), c.y, q - w / 2], [s * (c.hx - .016), c.y, q + w / 2]]; }), [s * 9, my, z(.5)]); }
      }
    },
    /** One side window, from z = za(v) back to zb(v), put into the builder `to`. */
    pane(to, s, za, zb, gloss = .9) { to.paint(glassHex, { gloss }); sheet(to, four.map((v) => { const c = cp(v), q = za(v); return [[s * c.hx, c.y, q], [s * c.hx, c.y, Math.min(q, zb(v))]]; }), [0, my, mid]); },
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

function mirrors(b, x, y, z, hex, sides = [-1, 1]) {
  for (const s of sides) {
    b.paint(PAL.soot).tube([[s * (x - .10), y - .03, z + .02], [s * (x + .03), y, z]], .025, 5);
    b.paint(hex, { gloss: .25 }).box({ w: .21, h: .135, d: .10, x: s * (x + .10), y: y - .055, z: z + .01, ch: .03 });
    b.paint(PAL.glassBlue, { gloss: .9 }).quad([s * (x + .10) - .075, y - .035, z - .055], [s * (x + .10) + .075, y - .035, z - .055], [s * (x + .10) + .075, y + .06, z - .055], [s * (x + .10) - .075, y + .06, z - .055], [0, 0, -1]);
  }
}
function handles(b, o, zs, y, hex) { b.paint(hex, { gloss: .35, k: .8 }); for (const z of zs) for (const s of [-1, 1]) b.box({ w: .03, h: .034, d: .17, x: s * (o.sideX(y, z) + .008), y, z, ch: .009 }); }
function wipers(b, cab, a, c) { b.paint(PAL.ink); for (const [x0, x1] of [[a, a + c], [a - c, a]]) b.tube([cab.screen(x0, .15), cab.screen((x0 + x1) / 2, .19), cab.screen(x1, .22)], .009, 4); }
function plate(b, e, z, y, lo) { const f = e * (z + (lo ? .035 : .01)); b.paint(PAL.ink).box({ w: .36, h: .18, d: .03, y: y - .09, z: e * (z - .015), ch: .006 }); b.paint(PAL.ochre, { k: 1.1 }).quad([-.155, y - .07, f], [.155, y - .07, f], [.155, y + .07, f], [-.155, y + .07, f], [0, 0, e]); }

/** One wheel by itself, axle along x, its outer face at x = 0 looking to +x. Turned round it serves the other side. */
export function wheelUnit(shape, lo) {
  const S = SPEC[shape], b = new Builder(), r = S.r, w = S.tread, n = lo ? 10 : 20;
  b.at({ rz: -PI / 2 }, () => {
    b.paint(PAL.soot, { k: .9 }).lathe([[r * .72, -w], [r * .95, -w], [r, -w + .03], [r, -.032], [r * .95, -.006], [r * .72, 0], [r * .69, -.07]], n);
    b.paint(PAL.steel, { gloss: .4 }).lathe([[r * .705, -.05], [r * .705, .001], [r * .68, .012], [r * .64, .002], [r * .30, .012], [r * .21, .026], [.004, .032]], n);
    if (lo) return;
    b.paint(PAL.ink); const at = (q, a) => [Math.cos(a) * r * q, .002 + (.64 - q) / .34 * .010 + .005, Math.sin(a) * r * q], half = PI / S.slots * .62;
    for (let i = 0; i < S.slots; i++) { const a = i / S.slots * PI * 2; b.face([at(.36, a - half * .7), at(.60, a - half), at(.60, a + half), at(.36, a + half * .7)], [0, 1, 0]); }
    b.paint(PAL.steel, { gloss: .3, k: .8 }).box({ w: r * .10, h: .012, d: r * .05, x: r * .50, y: .010 }); // the valve: without one odd mark nobody sees a wheel turn
  });
  return b;
}
/** Steering wheel in the xy plane, its middle at the origin; the driver sits on the -z side. */
export function steeringWheel(big = 1) {
  const b = new Builder(), R = .180 * big, loop = Array.from({ length: 21 }, (_, i) => [Math.cos(i / 20 * PI * 2) * R, Math.sin(i / 20 * PI * 2) * R, 0]);
  b.paint(PAL.ink, { gloss: .25, k: 1.3 }).tube(loop, .0135, 7, { capStart: false, capEnd: false });
  b.paint(PAL.soot, { gloss: .2, k: 1.2 }); for (const a of [.12, PI - .12, -PI / 2]) b.tube([[Math.cos(a) * .035, Math.sin(a) * .035, .018], [Math.cos(a) * R * .97, Math.sin(a) * R * .97, 0]], .013, 5);
  b.at({ z: .022, rx: -PI / 2 }, () => b.lathe([[.045, -.02], [.056, 0], [.050, .022], [.004, .030]], 14)); // horn button towards the driver
  b.paint(PAL.steel, { gloss: .5 }).at({ z: -.0095, rx: -PI / 2 }, () => b.lathe([[.020, 0], [.018, .003], [.002, .004]], 10));
  b.paint(PAL.ink).tube([[0, 0, .02], [0, -.02, .26]], .022, 6);
  return b;
}
/** A lamp that is on: a soft square, 1 x 1, facing +z. Colour and size come with each instance. */
export function glowPatch() { const b = new Builder(); b.paint(0xffffff, { glow: 1 }); b.loft([[.50, -.03], [.50, 0], [.42, .010], [.22, .016], [.01, .017]].map(([r, z]) => ring({ rx: r, rz: r, n: 16, pow: 3.6 }).map((p) => [p[0], p[2], z])), { capStart: false }); return b; }

// ---------------------------------------------------------------------------------------------------------
// Cutting a car into pieces

/** Takes everything inside a box out of `b` and returns it as a builder of its own. Triangles that cross a face of the box are cut there. box: { x, y, z } with [low, high]. */
function carve(b, box) {
  const out = new Builder(), P = b.P.out(), N = b.N.out(), C = b.C.out(), F = b.F.out(), I = b.I.out(), planes = [], seen = [new Map(), new Map()];
  b.P.n = b.N.n = b.C.n = b.F.n = b.I.n = 0; b.count = 0;
  for (const [k, a] of [['x', 0], ['y', 1], ['z', 2]]) if (box[k]) planes.push([a, 1, box[k][0]], [a, -1, box[k][1]]);
  const get = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 4] / 127, N[i * 4 + 1] / 127, N[i * 4 + 2] / 127, C[i * 4] / 65535, C[i * 4 + 1] / 65535, C[i * 4 + 2] / 65535, F[i * 2], F[i * 2 + 1]];
  const vert = (d, v) => { d.c = [v[6], v[7], v[8]]; d.glow = v[9]; d.gloss = v[10]; return d.vert(v[0], v[1], v[2], v[3], v[4], v[5]); };
  const whole = (d, w, i) => { let k = seen[w].get(i); if (k === undefined) seen[w].set(i, k = vert(d, get(i))); return k; };
  const fan = (d, poly) => { if (poly.length < 3) return; const id = poly.map((v) => vert(d, v)); for (let i = 1; i < id.length - 1; i++) d.tri(id[0], id[i], id[i + 1]); };
  for (let t = 0; t < I.length; t += 3) {
    const T = [I[t], I[t + 1], I[t + 2]]; let all = true, none = false;
    for (const [a, s, v] of planes) { let n = 0; for (const i of T) if (s * (P[i * 3 + a] - v) >= 0) n++; if (n < 3) all = false; if (n === 0) none = true; }
    if (all || none) { const d = all ? out : b, w = all ? 1 : 0; d.tri(whole(d, w, T[0]), whole(d, w, T[1]), whole(d, w, T[2])); continue; }
    let poly = T.map(get);
    for (const [a, s, v] of planes) {
      const inn = [], rest = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length], dp = s * (p[a] - v), dq = s * (q[a] - v); (dp >= 0 ? inn : rest).push(p);
        if (dp >= 0 !== dq >= 0) { const f = dp / (dp - dq), m = p.map((e, j) => e + (q[j] - e) * f); inn.push(m); rest.push(m); }
      }
      fan(b, rest); poly = inn; if (poly.length < 3) break;
    }
    fan(out, poly);
  }
  return out;
}

const LINING = mix(PAL.bone, PAL.soot, .55), TRIM = mix(PAL.soot, PAL.slate, .30), CLOTH = mix(PAL.umber, PAL.soot, .45), DASH = mix(PAL.ink, PAL.soot, .6), CARPET = mix(PAL.ink, PAL.umber, .25);

/**
 * Sizes. seat, eye, rear: hip point of the driver, the driver's eyes, hip point of somebody in the back ([left, up, forward]; the other side of the back seat is mirrored).
 * doors: driver's, left rear, right rear; box = what belongs to it, hinge = [x, z] of the pin (at the front edge), far = how wide it opens. slide: a sliding door instead.
 * lamps: [what, x, y, z beyond the end of the car (- = tail), width, height, turned outwards by]; every one has its twin on the other side.
 */
export const SPEC = {
  cab: { len: 5.38, hw: .99, wide: 1.13, wheelbase: 3.02, front: 1.66, rearAxle: -1.36, r: .35, tread: .22, slots: 8, track: .925, high: 1.74, mass: 1, seat: [.44, .72, -.02], eye: [.43, 1.46, .09], rear: [.42, .72, -.86], sit: [.35, .60],
    lid: { x: [-.857, .857], y: [.95, 1.4], z: [-1.22, .86] }, room: { zf: .86, zb: -1.22, xi: .84, floor: .33, belt: 1.045, sill: .355 },
    doors: [{ s: 1, z0: -.125, z1: 1.02, y1: 1.085 }, { s: 1, z0: -.93, z1: -.125, y1: 1.085 }, { s: -1, z0: -.93, z1: -.125, y1: 1.085 }],
    lamps: [['brake', .675, .70, -.040, .20, .165, 0], ['turn', .905, .70, .008, .13, .15, .85], ['reverse', .48, .70, -.040, .085, .165, 0], ['turnF', .972, .67, -.13, .19, .085, 1.13], ['flash', .585, .67, .105, .24, .24, 0]] },
  suv: { len: 5.2, hw: .99, wide: 1.14, wheelbase: 2.98, front: 1.66, rearAxle: -1.32, r: .39, tread: .24, slots: 5, track: .93, high: 1.93, mass: 1.2, seat: [.44, .86, .10], eye: [.43, 1.60, .21], rear: [.42, .86, -.72], sit: [.35, .60],
    lid: { x: [-.857, .857], y: [1.0, 1.5], z: [-1.08, 1.04] }, room: { zf: 1.04, zb: -1.08, xi: .84, floor: .42, belt: 1.155, sill: .395 },
    doors: [{ s: 1, z0: -.01, z1: 1.10, y1: 1.195 }, { s: 1, z0: -.855, z1: -.01, y1: 1.195 }, { s: -1, z0: -.855, z1: -.01, y1: 1.195 }],
    lamps: [['brake', .912, .89, .045, .19, .165, .88], ['turn', .905, .752, .042, .15, .055, .88], ['reverse', .80, .752, -.034, .07, .055, 0], ['turnF', .945, .79, -.07, .16, .115, 1.0], ['flash', .66, .79, .038, .25, .125, 0]] },
  van: { len: 5.7, hw: 1.04, wide: 1.24, wheelbase: 3.5, front: 1.85, rearAxle: -1.65, r: .37, tread: .24, slots: 6, track: .965, high: 2.70, mass: 1.4, seat: [.46, 1.12, .98], eye: [.45, 1.86, 1.08], rear: null,
    doors: [{ s: 1, z0: .66, z1: 1.385, y1: 2.32, slide: .70 }, null, null],
    lamps: [['brake', .68, .84, -.108, .17, .17, 0], ['turn', .68, 1.04, -.022, .13, .09, 0], ['reverse', .68, .66, -.022, .12, .08, 0], ['turnF', .81, .77, .020, .07, .14, 0], ['flash', .62, .77, .105, .22, .22, 0]] },
  bus: { len: 12, hw: 1.275, wide: 1.54, wheelbase: 6.35, front: 3.25, rearAxle: -3.1, r: .48, tread: .28, slots: 10, track: 1.215, high: 3.19, mass: 6, seat: [.62, 1.44, 4.92], eye: [.62, 2.18, 5.02], rear: null, doors: [null, null, null],
    lamps: [['brake', .965, .925, -.032, .15, .18, 0], ['turn', .965, .70, -.032, .15, .14, 0], ['reverse', .80, .70, -.030, .09, .10, 0], ['turnF', 1.205, .74, -.06, .17, .14, .9], ['flash', .88, .75, .105, .23, .23, 0]] },
};
for (const S of Object.values(SPEC)) for (const d of S.doors) if (d) { d.box = { x: d.s > 0 ? [S === SPEC.van ? .90 : .78, 9] : [-9, -.78], y: [S === SPEC.van ? .44 : S.room.sill, d.y1], z: [d.z0, d.z1] }; d.hinge = [d.s * (S.hw - .06), d.z1]; d.far = 1.08; }

const seatOf = (b, x, hip, z, w, head = true) => { // cushion and back rest round a hip point
  b.paint(CLOTH).box({ w, h: .17, d: .56, x, y: hip - .27, z: z + .12, ch: .06 });
  b.at({ x, y: hip - .14, z: z - .17, rx: -.20 }, () => { b.box({ w: w - .02, h: head ? .64 : .50, d: .13, z: -.065, ch: .05 }); if (head) { b.box({ w: .27, h: .17, d: .09, y: .69, z: -.05, ch: .035 }); b.paint(PAL.steel, { gloss: .4, k: .7 }); for (const s of [-1, 1]) b.cyl({ r: .008, h: .07, x: s * .07, y: .63, z: -.055, seg: 5 }); } });
};
/** The inside of a cab, sedan or SUV: floor, bulkheads, side walls, seats, dashboard. */
function inside(b, S, o) {
  const { zf, zb, xi, floor, belt, sill } = S.room, [hx, hy, hz] = S.seat, D = S.doors, wall = (s, z0, z1, y0, y1) => b.quad([s * xi, y0, z0], [s * xi, y0, z1], [s * xi, y1, z1], [s * xi, y1, z0], [-s, 0, 0]), mid = D[0].z0, back = D[1].z0;
  b.paint(CARPET).quad([-xi, floor, zb], [xi, floor, zb], [xi, floor, zf], [-xi, floor, zf], [0, 1, 0]);
  b.quad([-xi, floor, zf], [xi, floor, zf], [xi, belt + .02, zf], [-xi, belt + .02, zf], [0, 0, -1]); b.paint(TRIM).quad([-xi, floor, zb], [xi, floor, zb], [xi, belt + .02, zb], [-xi, belt + .02, zb], [0, 0, 1]);
  for (const s of [-1, 1]) {
    b.paint(TRIM); wall(s, zb, back - .02, floor, belt); b.box({ w: .10, h: belt - sill + .01, d: .10, x: s * (xi + .03), y: sill - .01, z: mid, ch: .012 }); // behind the back door, and the post between the doors
    if (s < 0) { wall(s, mid + .05, zf, floor, belt); b.paint(CLOTH).box({ w: .06, h: .06, d: .52, x: s * (xi - .02), y: hy + .08, z: hz + .22, ch: .02 }); b.paint(PAL.steel, { gloss: .45 }).box({ w: .015, h: .022, d: .10, x: s * (xi - .008), y: hy + .20, z: hz + .48, ch: .005 }); }
    // Sills and the edges of the door openings
    b.paint(PAL.steel, { gloss: .3, k: .7 }); const ledge = (z0, z1) => b.quad([s * (o.sideX(sill, z0) - .004), sill, z0], [s * (o.sideX(sill, z1) - .004), sill, z1], [s * xi, Math.min(sill, floor + .03), z1], [s * xi, Math.min(sill, floor + .03), z0], [0, 1, 0]);
    ledge(back, mid); if (s > 0) ledge(mid, D[0].z1);
    b.paint(TRIM, { k: .9 }); const jamb = (z, e) => b.face([[s * xi, sill, z], [s * (o.sideX(sill, z) - .006), sill, z], [s * (o.sideX(.62, z) - .006), .62, z], [s * (o.sideX(belt - .10, z) - .006), belt - .10, z], [s * .875, belt, z], [s * xi, belt, z]], [0, 0, e]);
    jamb(back - .001, 1); if (s > 0) jamb(D[0].z1 + .001, -1);
  }
  b.paint(TRIM).box({ w: .22, h: .16, d: zf - hz + .30, y: floor, z: (zf + hz - .30) / 2, ch: .05 }); // tunnel
  for (const s of [1, -1]) seatOf(b, s * hx, hy, hz, .50);
  seatOf(b, 0, hy, S.rear[2], 1.50, false); b.paint(CLOTH); for (const s of [-1, 1]) b.box({ w: .24, h: .13, d: .07, x: s * S.rear[0], y: belt + .01, z: zb + .07, ch: .03 });
  // Dashboard: a padded shelf, a hood over two dials, a wide vent, a radio that glows
  const f = zf - .35; b.paint(DASH).box({ w: 1.64, h: .20, d: .36, y: hy + .135, z: zf - .17, ch: .05 }); b.box({ w: .36, h: .075, d: .17, x: hx, y: hy + .325, z: zf - .25, ch: .03 });
  b.paint(PAL.ink).box({ w: .31, h: .052, d: .02, x: hx, y: hy + .335, z: f + .008 }); b.paint(PAL.lamp, { glow: .55, k: .8 }); for (const s of [-1, 1]) { const c = hx + s * .07; b.face(Array.from({ length: 10 }, (_, i) => [c + Math.cos(i * PI / 5) * .021, hy + .361 + Math.sin(i * PI / 5) * .021, f - .003]), [0, 0, -1]); }
  b.paint(PAL.glassBlue, { glow: .55 }).quad([-.10, hy + .20, f - .003], [.10, hy + .20, f - .003], [.10, hy + .27, f - .003], [-.10, hy + .27, f - .003], [0, 0, -1]); b.paint(PAL.steel, { gloss: .4, k: .7 }); for (const x of [-.62, -.30]) b.box({ w: .22, h: .05, d: .012, x, y: hy + .22, z: f, ch: .004 });
  b.paint(DASH).box({ w: .26, h: .34, d: .18, y: floor + .10, z: zf - .20, ch: .04 }); // console
  b.paint(PAL.ink); for (const x of [hx - .10, hx + .04]) b.at({ x, y: floor + .10, z: zf - .13, rx: .6 }, () => b.box({ w: .07, h: .10, d: .015, ch: .004 })); // pedals
}
/** What a door needs besides its skin: the panel inside, its edges, an arm rest, a pull. */
function trimDoor(b, d, S, o) {
  const { xi, belt, sill } = S.room, s = d.s, z0 = d.z0 + .055, z1 = d.z1 - .055, ys = [sill + .012, .62, belt - .10], hy = S.seat[1], m = (z0 + z1) / 2, L = z1 - z0;
  b.paint(TRIM).quad([s * xi, sill + .012, z0], [s * xi, sill + .012, z1], [s * xi, belt, z1], [s * xi, belt, z0], [-s, 0, 0]);
  b.paint(TRIM, { k: .85 }); for (const [z, e] of [[z0, -1], [z1, 1]]) b.face([[s * xi, ys[0], z], ...ys.map((y) => [s * (o.sideX(y, z) - .004), y, z]), [s * .87, belt, z], [s * xi, belt, z]], [0, 0, e]);
  b.quad([s * xi, ys[0], z0], [s * xi, ys[0], z1], [s * (o.sideX(ys[0], z1) - .004), ys[0], z1], [s * (o.sideX(ys[0], z0) - .004), ys[0], z0], [0, -1, 0]); b.quad([s * xi, belt, z0], [s * xi, belt, z1], [s * .872, belt, z1], [s * .872, belt, z0], [0, 1, 0]);
  b.paint(CLOTH).box({ w: .07, h: .055, d: L * .55, x: s * (xi - .025), y: hy + .085, z: m - L * .05, ch: .02 }); b.paint(PAL.steel, { gloss: .45 }).box({ w: .015, h: .022, d: .10, x: s * (xi - .008), y: hy + .20, z: m + L * .24, ch: .005 });
  b.paint(PAL.ink).tube([[s * (xi - .01), hy - .02, m + L * .16], [s * (xi - .03), hy - .025, m + L * .16], [s * (xi - .035), hy - .07, m + L * .18]], .010, 5);
}
/** Glass for the sides of a cab or SUV: panes that belong to the doors, and what stays in the body. */
function glaze(cab, cut, S, posts, ext) {
  const D = S.doors, front = (v) => cab.cp(v).zf - cab.r, rear = (v) => cab.cp(v).zr + cab.r, pillar = (v) => rear(v) + ext(v), edge = D[1].z0 + .01;
  cut.pane = [new Builder(), new Builder(), new Builder()]; cab.pane(cut.pane[0], 1, front, posts); cab.pane(cut.glass, -1, front, posts);
  for (const s of [1, -1]) { cab.pane(cut.pane[s > 0 ? 1 : 2], s, posts, (v) => Math.max(edge, pillar(v))); cab.pane(cut.glass, s, (v) => Math.min(edge, posts(v)), (v) => Math.min(edge, pillar(v))); }
}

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

/** Yellow cab: chequers along the flank and a roof light as big as a loaf tin. */
const TAXI = {
  post: PAL.ink,
  flanks(b, o, lo) { // cream with two staggered rows of black
    b.paint(PAL.steel, { gloss: .5 }); o.flank(-.92, 1.22, .625, .665, .018); b.paint(PAL.cream); o.flank(-.94, 1.26, .775, .935, .008);
    b.paint(PAL.ink); const n = lo ? 7 : 14, w = 2.2 / n, ym = .855;
    for (let i = 0; i < n; i++) { const y0 = i % 2 ? ym : .778, y1 = i % 2 ? .932 : ym, z0 = -.94 + i * w, z1 = z0 + w; const k = lo ? .05 : .014; for (const s of [-1, 1]) b.quad([s * (o.sideX(y0, z0) + k), y0, z0], [s * (o.sideX(y0, z1) + k), y0, z1], [s * (o.sideX(y1, z1) + k), y1, z1], [s * (o.sideX(y1, z0) + k), y1, z0], [s, 0, 0]); }
  },
  roof(b, y, zr, lo) {
    b.paint(PAL.soot).box({ w: .70, h: .06, d: .26, y, z: zr, ch: .015 }); b.paint(PAL.cream, { glow: .8 }).box({ w: .82, h: .24, d: .24, y: y + .05, z: zr, ch: .05 }); if (lo) return;
    // T A X I drawn as pen strokes, front and back.
    const bar = (x0, y0, x1, y1, w = .0085) => { const l = Math.hypot(x1 - x0, y1 - y0), px = -(y1 - y0) / l * w, py = (x1 - x0) / l * w; b.face([[x0 + px, y0 + py, 0], [x1 + px, y1 + py, 0], [x1 - px, y1 - py, 0], [x0 - px, y0 - py, 0]], [0, 0, 1]); };
    b.paint(PAL.ink);
    for (const ry of [0, PI]) b.at({ x: ry ? -.041 : .041, y: y + .17, z: zr + (ry ? -.1235 : .1235), ry, s: 1.5 }, () => {
      const h = .042;
      bar(-.235, h - .008, -.125, h - .008); bar(-.18, h - .008, -.18, -h);
      bar(-.105, -h, -.055, h); bar(-.055, h, -.005, -h); bar(-.085, -.014, -.025, -.014, .007);
      bar(.022, -h, .112, h); bar(.022, h, .112, -h);
      bar(.17, -h, .17, h, .0105);
    });
  },
};
const PLAIN = { flanks(b, o) { b.paint(PAL.steel, { gloss: .5 }); o.flank(-.92, 1.22, .625, .665, .018); } };

/**
 * The old big-shouldered city cab: long bonnet, balloon roof, bumpers like park benches. In plain paint it is the family sedan.
 * style: { flanks(b, o, lo), roof(b, y, z, lo), marks(b, o, lo), roofHex, post }, everything optional. cut: see VEHICLES.split.
 */
export function buildCab(lo, hex, style = PLAIN, cut = null) {
  const b = new Builder(), o = shell(b, CAB, hex, lo), H = o.H, S = SPEC.cab; if (cut) carve(b, S.lid);
  if (style.flanks) style.flanks(b, o, lo);
  if (!lo) { b.paint(PAL.ink); o.seam([[1.02, .99], [1.02, .355]]); o.seam([[-.125, .99], [-.125, .36]]); o.seam([[-.93, .99], [-.93, .355]]); o.seam([[1.02, .355], [-.93, .355]]); handles(b, o, [.03, -.80], .95, PAL.steel); }
  if (cut) { cut.door = S.doors.map((d) => { const q = carve(b, d.box); trimDoor(q, d, S, o); return q; }); inside(b, S, o); }
  const ext = (v) => lerp(.32, .20, v), post = (v) => lerp(-.13, -.19, v), cab = cabin(b, { y0: 1.02, y1: 1.57, a0: .95, a1: .42, c0: -1.62, c1: -1.02, wb: .87, wr: .66, r: .14, bow: .07, dome: 2.3, roofHex: style.roofHex ?? hex }, hex, PAL.glassDark, lo, cut);
  cab.corner(true, () => .04); cab.corner(false, ext); cab.post(post, .10, style.post ?? hex); if (cut) glaze(cab, cut, S, post, ext);
  if (!cut) for (const z of CAB.axles) wheel(b, .925, z, CAB.r, .22, 8, lo);

  // Nose: round lamps, a tall toothy grille, a full-width chrome bumper with a black rubber line.
  b.paint(PAL.steel, { gloss: .5, k: 1.08 }); o.bumper(1, 1.6, .25, .47, .13); o.bumper(-1, 1.78, .27, .49, .13);
  for (const e of [-1, 1]) for (const s of [-1, 1]) b.box({ w: .11, h: .31, d: .09, x: s * .5, y: .22, z: e * (H + .135), ch: .025 });
  b.paint(PAL.ink); o.panel(1, -1.5, 1.5, .345, .38, .137); o.panel(-1, -1.7, 1.7, .365, .40, .137);
  roundLamp(b, 1, .585, .67, H, .15, PAL.lamp, 1.2, lo);
  b.paint(PAL.ochre, { glow: .22, gloss: .4 }); o.panel(1, .86, 1.14, .62, .72, .024, true);
  b.paint(PAL.steel, { gloss: .55, k: 1.05 }); o.panel(1, -.385, .385, .50, .825, .02);
  b.paint(PAL.ink); o.panel(1, -.345, .345, .535, .79, .03);
  // Tail: broad red clusters either side of the plate. They only smoulder; the brake lights are laid over them.
  b.paint(PAL.steel, { gloss: .5 }); o.panel(-1, .40, 1.24, .58, .82, .016, true);
  b.paint(PAL.red, { glow: .75, gloss: .3 }); o.panel(-1, .56, 1.21, .605, .795, .032, true);
  b.paint(PAL.bone, { gloss: .4 }); o.panel(-1, .43, .53, .605, .795, .032, true);
  plate(b, -1, H + .018, .70, lo);
  if (cut) { if (cut.mirror) for (const i of [0, 1]) mirrors(cut.mirror[i], .91, 1.13, .72, hex, [i ? -1 : 1]); else { mirrors(cut.door[0], .91, 1.13, .72, hex, [1]); mirrors(b, .91, 1.13, .72, hex, [-1]); } } else mirrors(b, .91, 1.13, .72, hex);
  if (style.roof) style.roof(b, cab.top - .012, -.30, lo); if (style.marks) style.marks(b, o, lo);
  if (lo) return b;
  b.paint(PAL.steel, { gloss: .55, k: 1.08 }); for (const v of [.585, .645, .705, .765]) o.panel(1, -.345, .345, v - .015, v + .012, .042);
  b.paint(PAL.ink);
  o.seamTop([[-.70, 1.12], [-.74, 1.7], [-.70, 2.46], [-.60, 2.57], [.60, 2.57], [.70, 2.46], [.74, 1.7], [.70, 1.12]]);
  o.seamTop([[-.70, -1.80], [-.72, -2.44], [-.64, -2.56], [.64, -2.56], [.72, -2.44], [.70, -1.80]]);
  wipers(b, cab, .08, .50);
  if (cut) { const [x, y, z] = cab.screen(0, .84); b.paint(PAL.ink).box({ w: .23, h: .065, d: .025, y: y - .03, z: z - .13, ch: .01 }); b.paint(PAL.glassBlue, { gloss: .9 }).quad([x - .105, y - .022, z - .144], [x + .105, y - .022, z - .144], [x + .105, y + .027, z - .144], [x - .105, y + .027, z - .144], [0, 0, -1]); } // the driver's mirror
  return b;
}

const VAN = { W: 1.04, L: 5.7, sill: .34, piv: .80, tl: .06, tu: .03, r: .37, Ra: .45, axles: [1.85, -1.65], crown: .05,
  belt: [[-2.85, 2.36], [-2.80, 2.46], [-2.6, 2.52], [1.42, 2.54], [1.62, 2.46], [2.22, 1.32], [2.32, 1.23], [2.75, 1.08], [2.85, .94]] };

/** Step van: a bread box on wheels with a stub of a nose. No lettering, one broad painted band. The driver's door slides back along the side. */
function buildVan(lo, hex, band, cut = null) {
  const b = new Builder(), o = shell(b, VAN, hex, lo), H = o.H, S = SPEC.van, d = S.doors[0];
  if (cut) { carve(b, { x: [-.80, .80], y: [1.2, 3], z: [1.715, 2.115] }); for (const s of [-1, 1]) carve(b, { x: s > 0 ? [.9, 9] : [-9, -.9], y: [1.48, 2.18], z: [.80, 1.28] }); }
  if (!cut) for (const z of VAN.axles) wheel(b, .965, z, VAN.r, .24, 6, lo);
  // Upright windscreen in two flat panes, laid on the slope of the nose.
  const slope = (to, x0, x1, z0, z1, q) => sheet(to, [z0, (z0 + z1) / 2, z1].map((z) => [x0, (x0 + x1) / 2, x1].map((x) => [x, o.topY(x, z) + q, z + q * 1.6])), [0, 1, 0]);
  const side = (to, z0, z1, y0, y1, q, both = [-1, 1]) => { for (const s of both) to.quad([s * (o.sideX(y0, z0) + q), y0, z0], [s * (o.sideX(y0, z1) + q), y0, z1], [s * (o.sideX(y1, z1) + q), y1, z1], [s * (o.sideX(y1, z0) + q), y1, z0], [s, 0, 0]); };
  const m = lo ? 3 : 1; // far model: layers further apart
  b.paint(PAL.soot);
  if (cut) {
    for (const [x0, x1, z0, z1] of [[-.86, -.80, 2.17, 1.66], [.80, .86, 2.17, 1.66], [-.80, .80, 2.17, 2.115], [-.80, .80, 1.715, 1.66], [-.025, .025, 2.115, 1.715]]) slope(b, x0, x1, z0, z1, .012);
    for (const [z0, z1, y0, y1] of [[.74, .80, 1.42, 2.24], [1.28, 1.34, 1.42, 2.24], [.80, 1.28, 1.42, 1.48], [.80, 1.28, 2.18, 2.24]]) side(b, z0, z1, y0, y1, .012);
    cut.pane = [new Builder(), null, null]; cut.glass.paint(PAL.glassDark, { gloss: .9 }); slope(cut.glass, -.80, .80, 2.115, 1.715, .004); side(cut.glass, .80, 1.28, 1.48, 2.18, -.012, [-1]); cut.pane[0].paint(PAL.glassDark, { gloss: .9 }); side(cut.pane[0], .80, 1.28, 1.48, 2.18, -.012, [1]);
  } else {
    slope(b, -.86, .86, 2.17, 1.66, .012 * m); b.paint(PAL.glassBlue, { gloss: .85, k: .7 }); slope(b, -.81, -.04, 2.13, 1.70, .026 * m); slope(b, .04, .81, 2.13, 1.70, .026 * m);
    b.paint(PAL.soot); side(b, .74, 1.34, 1.42, 2.24, .012 * m); b.paint(PAL.glassDark, { gloss: .8 }); side(b, .80, 1.28, 1.48, 2.18, .022 * m);
  }
  b.paint(band, { gloss: .1 }); o.flank(-2.42, .66, 1.12, 1.62, .012);
  if (!lo) { b.paint(PAL.ink); o.seam([[d.z0, 2.32], [d.z0, .44]]); o.seam([[d.z1, 2.32], [d.z1, .44]]); o.seam([[d.z0, 2.32], [d.z1, 2.32]]); o.seam([[d.z0, .44], [d.z1, .44]]); o.seam([[1.60, 2.20], [1.60, .92]]); o.seam([[-.75, 2.30], [-.75, .46]]); handles(b, o, [.78, -.62], 1.06, PAL.steel); }
  if (cut) {
    const q = carve(b, d.box), X = .965, F = .62; cut.door = [q, null, null]; const TR = mix(hex, PAL.soot, .45);
    q.paint(TR, { k: .8 }); for (const [z0, z1, y0, y1] of [[d.z0, d.z1, .45, 1.48], [d.z0, d.z1, 2.18, 2.31], [d.z0, .80, 1.48, 2.18], [1.28, d.z1, 1.48, 2.18]]) q.quad([X, y0, z0], [X, y0, z1], [X, y1, z1], [X, y1, z0], [-1, 0, 0]);
    q.paint(PAL.steel, { gloss: .45 }).tube([[X - .01, 1.02, 1.30], [X - .05, 1.04, 1.30], [X - .05, 1.30, 1.30], [X - .01, 1.32, 1.30]], .012, 6);
    // Inside: bare panelling, one seat, a partition of slats
    b.paint(TR, { k: .8 }); const wall = (s, z0, z1, y0, y1) => b.quad([s * X, y0, z0], [s * X, y0, z1], [s * X, y1, z1], [s * X, y1, z0], [-s, 0, 0]);
    wall(1, -.05, d.z0, F, 2.42); for (const [z0, z1, y0, y1] of [[-.05, .80, F, 2.42], [1.28, 1.40, F, 2.42], [.80, 1.28, F, 1.48], [.80, 1.28, 2.18, 2.42]]) wall(-1, z0, z1, y0, y1);
    for (const s of [-1, 1]) b.face([[s * .945, .86, 1.386], [s * .945, .86, 2.24], [s * .945, 1.34, 2.19], [s * .945, 2.36, 1.655], [s * .945, 2.42, 1.386]], [-s, 0, 0]);
    b.paint(TR, { k: .72 }).quad([-X, F, -.05], [X, F, -.05], [X, 2.42, -.05], [-X, 2.42, -.05], [0, 0, 1]); b.paint(LINING); b.quad([-X, 2.42, -.05], [X, 2.42, -.05], [X, 2.42, 1.40], [-X, 2.42, 1.40], [0, -1, 0]); b.quad([-X, 2.42, 1.40], [X, 2.42, 1.40], [X, 2.31, 1.68], [-X, 2.31, 1.68], [0, -1, 0]);
    b.paint(CARPET).quad([-X, F, -.05], [X, F, -.05], [X, F, 1.40], [-X, F, 1.40], [0, 1, 0]); b.quad([-X, F, 1.40], [X, F, 1.40], [X, .86, 1.40], [-X, .86, 1.40], [0, 0, -1]); b.quad([-X, .86, 1.40], [X, .86, 1.40], [X, .86, 2.24], [-X, .86, 2.24], [0, 1, 0]);
    b.paint(PAL.steel, { gloss: .3, k: .7 }).quad([X, F, d.z0], [X, F, d.z1], [1.0, .445, d.z1], [1.0, .445, d.z0], [.3, 1, 0]);
    const [hx, hy, hz] = S.seat; seatOf(b, hx, hy, hz, .48); b.paint(PAL.soot).cyl({ r: .06, h: hy - .27 - F, x: hx, y: F, z: hz + .10, seg: 8 });
    b.paint(DASH).box({ w: 1.86, h: .30, d: .54, y: 1.06, z: 1.90, ch: .06 }); b.box({ w: .34, h: .09, d: .16, x: hx, y: 1.34, z: 1.72, ch: .03 }); b.paint(PAL.lamp, { glow: .55, k: .8 }); for (const s of [-1, 1]) b.quad([hx + s * .075 - .026, 1.358, 1.637], [hx + s * .075 + .026, 1.358, 1.637], [hx + s * .075 + .026, 1.405, 1.637], [hx + s * .075 - .026, 1.405, 1.637], [0, 0, -1]);
    b.paint(DASH).quad([-X, .86, 2.10], [X, .86, 2.10], [X, 1.10, 2.10], [-X, 1.10, 2.10], [0, 0, -1]);
    mirrors(b, 1.0, 1.42, 1.72, PAL.soot);
  } else mirrors(b, 1.0, 1.42, 1.72, PAL.soot);
  b.paint(hex, { gloss: .15, k: .9 }).box({ w: 1.5, h: .13, d: 3.5, y: 2.55, z: -.65, ch: .05 });
  b.paint(PAL.soot); o.bumper(1, 1.7, .34, .56, .12); o.bumper(-1, 1.8, .36, .56, .12);
  roundLamp(b, 1, .62, .77, H, .135, PAL.lamp, 1.2, lo); roundLamp(b, -1, .68, .84, H, .10, PAL.red, .75, lo);
  b.paint(PAL.steel, { gloss: .5 }); o.panel(1, -.42, .42, .60, .90, .018); b.paint(PAL.ink); o.panel(1, -.38, .38, .635, .865, .028);
  // Rear doors; the gap between them starts above the number plate
  const f = -(H + (lo ? .05 : .012));
  b.paint(PAL.ink); b.quad([-.012, .97, f], [.012, .97, f], [.012, 2.22, f], [-.012, 2.22, f], [0, 0, -1]);
  b.paint(PAL.glassDark, { gloss: .8 }); for (const s of [-1, 1]) b.quad([s * .12, 1.52, f], [s * .60, 1.52, f], [s * .60, 2.04, f], [s * .12, 2.04, f], [0, 0, -1]);
  plate(b, -1, H + .012, .86, lo);
  if (lo) return b;
  b.paint(PAL.steel, { gloss: .5 }); for (const v of [.69, .75, .81]) o.panel(1, -.38, .38, v - .012, v + .012, .038);
  return b;
}

const SUV = { W: .99, L: 5.2, sill: .30, piv: .74, tl: .06, tu: .08, r: .39, Ra: .455, axles: [1.66, -1.32], crown: .06,
  belt: [[-2.6, 1.06], [-2.54, 1.135], [-2.35, 1.17], [1.05, 1.16], [1.9, 1.115], [2.35, 1.075], [2.54, 1.01], [2.6, .93]] };

function buildSuv(lo, hex, cut = null) {
  const b = new Builder(), o = shell(b, SUV, hex, lo), H = o.H, S = SPEC.suv; if (cut) carve(b, S.lid);
  if (!lo) { b.paint(PAL.ink); o.seam([[1.10, 1.11], [1.10, .395]]); o.seam([[-.01, 1.11], [-.01, .40]]); o.seam([[-.855, 1.11], [-.855, .395]]); o.seam([[1.10, .395], [-.855, .395]]); handles(b, o, [.14, -.72], .955, hex); }
  if (cut) { cut.door = S.doors.map((d) => { const q = carve(b, d.box); trimDoor(q, d, S, o); return q; }); inside(b, S, o); }
  const post = (v) => lerp(-.02, -.07, v), cab = cabin(b, { y0: 1.13, y1: 1.775, a0: 1.13, a1: .46, c0: -2.49, c1: -2.28, wb: .87, wr: .71, r: .10, bow: .07, dome: 1.9 }, hex, PAL.glassDark, lo, cut);
  cab.corner(true, () => .035); cab.corner(false, (v) => lerp(.16, .20, v)); cab.post(post, .09, PAL.ink); cab.post((v) => lerp(-1.02, -1.12, v), .15, hex); if (cut) glaze(cab, cut, S, post, () => 0);
  if (!cut) for (const z of SUV.axles) wheel(b, .93, z, SUV.r, .24, 5, lo);

  b.paint(hex, { gloss: .2, k: .9 }); o.bumper(1, 1.33, .36, .60, .08); o.bumper(-1, 1.58, .40, .64, .085);
  b.paint(PAL.ink); o.panel(1, -.62, .62, .40, .475, .092);
  b.paint(PAL.steel, { gloss: .6 }); o.panel(1, -.47, .47, .625, .885, .018);
  b.paint(PAL.ink); o.panel(1, -.435, .435, .655, .858, .029);
  b.paint(PAL.soot); o.panel(1, .50, 1.16, .70, .875, .014, true);
  b.paint(PAL.lamp, { glow: 1.15, gloss: .4 }); o.panel(1, .54, .86, .722, .855, .027, true);
  b.paint(PAL.ochre, { glow: .2, gloss: .4 }); o.panel(1, .89, 1.12, .722, .855, .027, true);
  b.paint(PAL.oxblood, { gloss: .4 }); o.panel(-1, .76, 1.13, .70, 1.0, .014, true);
  b.paint(PAL.red, { glow: .7, gloss: .3 }); o.panel(-1, .785, 1.10, .80, .98, .026, true);
  b.paint(PAL.bone, { gloss: .4 }); o.panel(-1, .785, 1.02, .72, .785, .026, true);
  plate(b, -1, H + .018, .84, lo);
  b.paint(PAL.soot); for (const s of [-1, 1]) b.box({ w: .15, h: .055, d: 1.92, x: s * .955, y: .285, z: .16, ch: .018 });
  if (cut) { mirrors(cut.door[0], .92, 1.225, .86, hex, [1]); mirrors(b, .92, 1.225, .86, hex, [-1]); } else mirrors(b, .92, 1.225, .86, hex);
  if (lo) return b;

  b.paint(PAL.steel, { gloss: .6 }); for (const y of [.705, .757, .809]) o.panel(1, -.43, .43, y - .009, y + .009, .037);
  for (const s of [-1, 1]) { // roof rails on short feet
    b.paint(PAL.steel, { gloss: .45, k: .8 }).tube([[s * .55, 1.86, .05], [s * .56, 1.94, -.08], [s * .56, 1.95, -1.05], [s * .56, 1.94, -1.98], [s * .55, 1.86, -2.1]], .02, 6);
    b.box({ w: .045, h: .09, d: .12, x: s * .558, y: 1.86, z: -1.05, ch: .012 });
  }
  b.paint(PAL.ink); o.seamTop([[-.74, 1.28], [-.77, 1.8], [-.74, 2.38], [-.64, 2.49], [.64, 2.49], [.74, 2.38], [.77, 1.8], [.74, 1.28]]); wipers(b, cab, .06, .54);
  if (cut) { const [x, y, z] = cab.screen(0, .84); b.paint(PAL.ink).box({ w: .23, h: .065, d: .025, y: y - .03, z: z - .13, ch: .01 }); b.paint(PAL.glassBlue, { gloss: .9 }).quad([x - .105, y - .022, z - .144], [x + .105, y - .022, z - .144], [x + .105, y + .027, z - .144], [x - .105, y + .027, z - .144], [0, 0, -1]); }
  return b;
}

const BUS = { W: 1.275, L: 12, sill: .34, piv: .75, tl: .03, tu: .012, r: .48, Ra: .555, axles: [3.25, -3.1], crown: .01,
  belt: [[-6, 1.26], [-5.94, 1.30], [5.94, 1.30], [6, 1.26]] };

function buildBus(lo, cut = null) {
  const b = new Builder(), white = PAL.white, blue = mix(PAL.navy, PAL.glassBlue, .45), o = shell(b, BUS, white, lo), H = o.H;
  const cab = cabin(b, { y0: 1.27, y1: 2.46, a0: 5.92, a1: 5.80, c0: -5.9, c1: -5.86, wb: 1.237, wr: 1.215, r: .13, bow: .06, bulge: .006, fascia: .34, roofHex: white, dome: 1.9, solid: true }, white, PAL.glassDark, lo, cut);
  cab.corner(true, () => .05); cab.corner(false, () => 1.15);
  for (const z of [3.95, 2.45, .95, -.55, -2.05, -3.45]) cab.post(() => z, .16, PAL.slate);
  if (!cut) for (const z of BUS.axles) wheel(b, 1.215, z, BUS.r, .28, 10, lo);
  else { // close by you see who drives: clear glass round the driver, a wall behind the seat, dark windows from there on
    const front = (v) => cab.cp(v).zf - cab.r, rear = (v) => cab.cp(v).zr + cab.r, zw = 4.30; cab.pane(b, -1, front, rear, .82); cab.pane(b, 1, () => 3.98, rear, .82); cab.pane(cut.glass, 1, front, () => 3.98);
    b.paint(TRIM).quad([-1.16, 1.29, zw], [1.2, 1.29, zw], [1.2, 2.46, zw], [-1.16, 2.46, zw], [0, 0, 1]); b.paint(CARPET).quad([-1.16, 1.325, zw], [1.2, 1.325, zw], [1.2, 1.325, 5.75], [-1.16, 1.325, 5.75], [0, 1, 0]);
    const [hx, hy, hz] = SPEC.bus.seat; seatOf(b, hx, hy, hz, .50); b.paint(DASH).box({ w: 2.2, h: .30, d: .30, y: 1.32, z: 5.62, ch: .05 }); b.box({ w: .5, h: .08, d: .18, x: hx, y: 1.60, z: 5.54, ch: .03 }); b.paint(PAL.lamp, { glow: .5, k: .8 }); for (const s of [-1, 0, 1]) b.quad([hx + s * .12 - .035, 1.615, 5.447], [hx + s * .12 + .035, 1.615, 5.447], [hx + s * .12 + .035, 1.665, 5.447], [hx + s * .12 - .035, 1.665, 5.447], [0, 0, -1]);
    b.paint(PAL.steel, { gloss: .4 }).tube([[-.05, 1.33, 5.30], [-.05, 1.95, 5.30], [-.05, 2.0, 4.95], [-.05, 1.95, 4.45]], .016, 6);
  }

  // One fat blue belt the whole way round, another under the roof.
  b.paint(blue, { gloss: .2 }); o.panel(1, 1.09, 7.15, 1.045, 1.215, .012, true); o.panel(-1, -7.15, 7.15, 1.045, 1.215, .012);
  for (const s of [-1, 1]) b.box({ w: .03, h: .22, d: 11.1, x: s * 1.238, y: 2.53, z: -.03, ch: .008 });
  b.paint(PAL.slate); o.flank(-2.5, 2.65, .35, .47, .014);
  b.paint(PAL.soot); o.bumper(1, 1.95, .31, .56, .10); o.bumper(-1, 1.95, .33, .56, .09);

  // Face
  b.paint(PAL.glassDark, { gloss: .7 }); o.panel(1, -1.06, 1.06, .93, 1.262, .018);
  roundLamp(b, 1, .88, .75, H, .14, PAL.lamp, 1.2, lo); roundLamp(b, 1, .52, .75, H, .11, PAL.lamp, 1.0, lo);
  b.paint(PAL.ochre, { glow: .22 }); o.panel(1, 1.13, 1.32, .66, .82, .027, true);
  b.paint(PAL.ink, { gloss: .3 }).box({ w: 2.1, h: .33, d: .16, y: 2.46, z: 5.845, ch: .03 });
  b.paint(PAL.ochre, { glow: 1.25 }).rect(-.94, 2.52, .94, 2.73, 5.955);
  b.paint(PAL.ink).tube([cab.screen(0, .02), cab.screen(0, .5), cab.screen(0, .94)], .016, 5);

  // Tail: engine louvres and stacked round-cornered lamps
  b.paint(PAL.soot); o.panel(-1, -.72, .72, .62, 1.03, .016);
  b.paint(PAL.red, { glow: .7 }); o.panel(-1, .88, 1.05, .82, 1.03, .024, true);
  b.paint(PAL.ochre, { glow: .2 }); o.panel(-1, .88, 1.05, .62, .78, .024, true);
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
/** A fresh set of empty builders for a car in pieces. mirrors: they are pieces of their own (they can fold). */
const pieces = (mirrors = false) => ({ glass: new Builder(), door: [null, null, null], pane: [null, null, null], mirror: mirrors ? [new Builder(), new Builder()] : null });
const cut = (make, mirrors) => () => { const c = pieces(mirrors); c.body = make(c); return c; };
/** Somebody else's cab: style as in buildCab. Used by laxi.js. */
export const cabIn = (hex, style, mirrors = false) => ({ shape: 'cab', make: (lo) => buildCab(lo, hex, style), split: cut((c) => buildCab(false, hex, style, c), mirrors) });

const DENIM = mix(PAL.denim, PAL.glassTeal, .3);
/** What drives here. shape: its entry in SPEC; kind: what ctx.traffic calls it. */
export const VEHICLES = {
  taxi: { kind: 'taxi', ...cabIn(PAL.cab, TAXI) },
  sedan: { kind: 'sedan', ...cabIn(PAL.oxblood, PLAIN) },
  sedan2: { kind: 'sedan', ...cabIn(DENIM, PLAIN) },
  suv: { kind: 'suv', shape: 'suv', make: (lo) => buildSuv(lo, PAL.soot), split: cut((c) => buildSuv(false, PAL.soot, c)) },
  van: { kind: 'van', shape: 'van', make: (lo) => buildVan(lo, PAL.cream, PAL.red), split: cut((c) => buildVan(false, PAL.cream, PAL.red, c)) },
  van2: { kind: 'van', shape: 'van', make: (lo) => buildVan(lo, PAL.bottle, PAL.cream), split: cut((c) => buildVan(false, PAL.bottle, PAL.cream, c)) },
  bus: { kind: 'bus', shape: 'bus', make: (lo) => buildBus(lo), split: cut((c) => buildBus(false, c)) },
};
