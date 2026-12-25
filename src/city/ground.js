// THE FLOOR. Asphalt, granite kerbs, concrete flags, and the grey paver plaza that Broadway became.
// Heights match groundY() in layout.js: roads 0, everything else CURB.
import * as THREE from 'three';
import { AVE, BUILDINGS, CURB, FAR_Z, LANES, SLOPE, STREETS, crossZ } from '../layout.js';
import { Builder, mix, rng } from '../kit.js';
import { PAL } from '../style.js';

// Stairwells cut through the pavement. dir = the way the stairs go down along z. props.js builds what is inside.
export const SUBWAYS = [
  { x: -8, z0: 209, z1: 215, dir: 1, station: 'Times Sq–42 St' },
  { x: 6.95, z0: 210, z1: 216, dir: -1, station: 'Times Sq–42 St' },
  { x: -8, z0: -227, z1: -221, dir: -1, station: '49 St' },
];
export const STAIR_HALF = 0.75; // half width of the opening

/** Where walkers cross a side street: centre x of every crosswalk over street s. Each is CROSS_HALF either side. */
export const CROSS_HALF = 2;
export function footCrossings(s) {
  const out = [];
  for (const [, line] of LANES) {
    const p = line.slice().sort((a, b) => a[1] - b[1]);
    if (p[p.length - 1][1] < s.z - s.road - 2 || p[0][1] > s.z + s.road + 2) continue;
    let i = 0; while (i < p.length - 2 && s.z > p[i + 1][1]) i++;
    const a = p[i], b = p[i + 1], x = a[0] + (b[0] - a[0]) * (s.z - a[1]) / (b[1] - a[1]);
    if (!out.some((c) => Math.abs(c - x) < 4.6)) out.push(x);
  }
  return out.sort((a, b) => a - b);
}

// ---------------------------------------------------------------- flat convex polygons, [[x,z],...]
const EDGE_X = 150, CORE = 70, K = 0.3, R = 0.6; // K kerb width, R corner radius
const area = (P) => { let A = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; } return A / 2; };
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
// Part of P where nx*x + nz*z <= c.
function half(P, [nx, nz, c]) {
  const o = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], da = nx * a[0] + nz * a[1] - c, db = nx * b[0] + nz * b[1] - c;
    if (da <= 0) o.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return o.length > 2 && Math.abs(area(o)) > 1e-4 ? o : null;
}
// Outward half-planes of a convex polygon, pulled in by `inset`.
function edges(P, inset = 0) {
  const s = area(P) > 0 ? 1 : -1;
  return P.map((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = s * dz / l, nz = -s * dx / l; return [nx, nz, nx * a[0] + nz * a[1] - inset]; });
}
const within = (P, E) => { for (const e of E) { P = half(P, e); if (!P) return null; } return P; };
const allOutside = (P, [nx, nz, c]) => P.every((p) => nx * p[0] + nz * p[1] >= c - 1e-6);
function minus(P, holes) {
  let list = [P];
  for (const E of holes) {
    const next = [];
    for (const Q of list) {
      if (E.some((e) => allOutside(Q, e))) { next.push(Q); continue; }
      let rest = Q;
      for (const e of E) {
        const out = half(rest, [-e[0], -e[1], -e[2]]); if (out) next.push(out);
        rest = half(rest, e); if (!rest) break;
      }
    }
    list = next; if (!list.length) break;
  }
  return list;
}
// Rectangle of width w around the segment a-b.
const strip = (ax, az, bx, bz, w) => { const l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l * w / 2, nz = (bx - ax) / l * w / 2; return [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]; };
const disc = (x, z, r, n = 12) => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * Math.PI * 2) * r, z + Math.sin(i / n * Math.PI * 2) * r]);

/** The lids. Each lies still until a wheel hits it, then rocks on its rim for a second: at most 1.5 cm up on the far side, never into the road. */
/** What moves the lids. streetlife.js registers it, after the traffic has reported where it is this frame. */
export const LIDS = { tick: null };
function rattle(ctx, lids) {
  const R = .34, b = new Builder(); b.paint(PAL.umber, { k: .8, gloss: .3 }); b.cyl({ r: R, h: .023, y: -.008, seg: 14 });
  b.paint(PAL.granite, { k: .8, gloss: .35 }); for (const o of [-.6, -.2, .2, .6]) { const l = Math.sqrt(1 - o * o) * R * .84; b.quad([-l, .019, o * R - .022], [l, .019, o * R - .022], [l, .019, o * R + .022], [-l, .019, o * R + .022], [0, 1, 0]); }
  const m = new THREE.InstancedMesh(b.geometry(), ctx.paintMat, lids.length); m.name = 'lids'; m.frustumCulled = false; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(m);
  const o = new THREE.Object3D(), put = (l, i) => {
    // Rocks between two edges; whichever way it tips, the low edge stays where it lay.
    const w = .014 * l.e * Math.sin(l.n * 46), v = .008 * l.e * Math.sin(l.n * 31 + 1), k = l.r / R;
    o.position.set(l.x, (Math.abs(w) + Math.abs(v)) * l.r, l.z); o.rotation.set(w, 0, v); o.scale.set(k, 1, k); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
  };
  lids.forEach(put);
  LIDS.tick = (t, dt, camera) => {
    const H = ctx.hazards, c = camera.position; let moved = false;
    for (let i = 0; i < lids.length; i++) {
      const l = lids[i]; let on = false;
      if (H && Math.abs(l.z - c.z) < 70 && Math.abs(l.x - c.x) < 70) for (let j = 0; j < H.length; j++) {
        const h = H[j]; if (!(Math.abs(h.v) > 1.5)) continue; const dx = l.x - h.x, dz = l.z - h.z; if (dx * dx + dz * dz > 64) continue;
        const s = Math.sin(h.yaw || 0), k = Math.cos(h.yaw || 0); if (Math.abs(dx * s + dz * k) < (h.hl || 2) && Math.abs(dx * k - dz * s) < (h.hw || .9)) { on = true; break; }
      }
      if (on && !l.a) l.e = 1; l.a = on ? 1 : 0; // the front wheels wake it; it settles while the car is still over it
      if (l.e > 0) { l.n += dt; l.e = l.e < .02 ? 0 : l.e * Math.exp(-dt * 3.2); if (!l.e) l.n = 0; put(l, i); moved = true; }
    }
    if (moved) m.instanceMatrix.needsUpdate = true;
  };
}

export function build(ctx) {
  const rnd = rng(4207), pick = (a, b) => a + (b - a) * rnd();
  const G = Array.from({ length: 12 }, () => new Builder());
  const row = (z) => G[Math.max(0, Math.min(11, Math.floor((z + FAR_Z) / 80)))];

  /** Lay one flat polygon at height y. */
  const lay = (P, y, hex, o) => {
    if (area(P) > 0) P = P.slice().reverse();
    const b = row(P.reduce((s, p) => s + p[1], 0) / P.length); b.paint(hex, o);
    const v = P.map((p) => b.vert(p[0], y, p[1], 0, 1, 0));
    for (let i = 1; i < v.length - 1; i++) b.tri(v[0], v[i], v[i + 1]);
  };

  const wells = SUBWAYS.map((s) => edges(rect(s.x - STAIR_HALF, s.z0, s.x + STAIR_HALF, s.z1)));
  // The floor runs 1.5 m in under the walls so set-back doorways still have something to stand on.
  const holes = [...Object.values(BUILDINGS).map((b) => edges(b.poly, 1.5)), ...wells];

  // Tone palette: four quiet families, each clearly a different value.
  const FLAG = mix(PAL.concrete, PAL.limestone, .28), SCORE = mix(PAL.concrete, PAL.soot, .5);
  const TAR = PAL.soot, ROAD = PAL.asphalt, KERB = mix(PAL.granite, PAL.bone, .22);
  const flagTone = () => { const r = rnd(); return r < .05 ? [FLAG, 1.1] : r < .11 ? [mix(FLAG, PAL.granite, .35), .95] : [FLAG, pick(.92, 1.02)]; };
  const paverTone = () => { const r = rnd(); return r < .2 ? [PAL.paverDark, pick(.96, 1.1)] : r < .27 ? [mix(PAL.paver, PAL.bone, .3), 1] : [PAL.paver, pick(.9, 1.03)]; };

  /** Fill convex region Q with a grid. turn = 1 lines it up with Broadway; bond staggers alternate rows. */
  function tile(Q, su, sv, tone, { turn = 0, bond = 0 } = {}) {
    if (!Q) return;
    const m = Math.hypot(1, SLOPE), e = turn ? [1 / m, -SLOPE / m] : [1, 0], d = turn ? [SLOPE / m, 1 / m] : [0, 1];
    const us = Q.map((p) => p[0] * e[0] + p[1] * e[1]), vs = Q.map((p) => p[0] * d[0] + p[1] * d[1]);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), E = edges(Q);
    const P = (u, v) => [u * e[0] + v * d[0], u * e[1] + v * d[1]];
    for (let j = Math.floor(v0 / sv); j * sv < v1; j++) for (let i = Math.floor(u0 / su) - 1; i * su < u1; i++) {
      const a = (i + (j & 1 ? bond : 0)) * su, b = j * sv, c = within([P(a, b), P(a + su, b), P(a + su, b + sv), P(a, b + sv)], E);
      const [hex, k] = tone(); if (!c) continue;
      for (const q of minus(c, holes)) lay(q, CURB, hex, { k });
    }
  }
  /** Strip clipped to region Q and to the buildings. */
  const inlay = (S, Q, y, hex, o) => { const c = Q && within(S, edges(Q)); if (c) for (const q of minus(c, holes)) lay(q, y, hex, o); };
  /** Score lines every 1.5 m both ways. */
  function score(Q) {
    if (!Q) return;
    const xs = Q.map((p) => p[0]), zs = Q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    for (let x = Math.ceil((x0 + .1) / 1.5) * 1.5; x < x1 - .05; x += 1.5) inlay(rect(x - .014, z0, x + .014, z1), Q, CURB + .007, SCORE);
    for (let z = Math.ceil((z0 + .1) / 1.5) * 1.5; z < z1 - .05; z += 1.5) inlay(rect(x0, z - .014, x1, z + .014), Q, CURB + .009, SCORE);
  }

  // ---------------------------------------------------------------- dark bed under everything, hides hairline joints
  for (let i = 0; i < 12; i++) for (const q of minus(rect(-EDGE_X, -FAR_Z + i * 80, EDGE_X, -FAR_Z + (i + 1) * 80), holes)) lay(q, -.06, ROAD, { k: .8 });

  // ---------------------------------------------------------------- pavements and plaza, block by block
  const N = STREETS.length, plaza = [];
  const blocks = [];
  for (let i = 0; i <= N; i++) blocks.push({ n: i ? STREETS[i - 1] : null, s: i < N ? STREETS[i] : null, z0: i ? STREETS[i - 1].z + STREETS[i - 1].road : -FAR_Z, z1: i < N ? STREETS[i].z - STREETS[i].road : FAR_Z });

  for (const B of blocks) {
    const a = B.z0 + (B.n ? K : 0), b = B.z1 - (B.s ? K : 0);
    // Beyond the last streets the floor is only ever seen far off.
    const near0 = B.n ? a : b - 17, near1 = B.s ? b : a + 17;
    const hasPlaza = B.n && B.s && B.n.n <= 47;
    for (const side of [-1, 1]) {
      const X = (u) => (side < 0 ? -u : u), box = (u0, u1, z0, z1) => rect(Math.min(X(u0), X(u1)), z0, Math.max(X(u0), X(u1)), z1);
      const kerbU = side < 0 ? -AVE.x0 + K : AVE.x1 + K, walkU = side < 0 ? 10.6 : 9.8;
      const flags = (Q) => { tile(Q, 3, 3, flagTone); score(Q); };
      if (hasPlaza) {
        const rest = box(walkU, CORE, near0, near1);
        const edgeIn = side < 0 ? [-1, SLOPE, 8.5] : [1, -SLOPE, 8.5], edgeOut = side < 0 ? [1, -SLOPE, -8.5] : [-1, SLOPE, -8.5];
        flags(box(kerbU, walkU, near0, near1)); flags(half(rest, edgeOut));
        const Q = half(rest, edgeIn);
        if (Q) {
          tile(Q, 1.8, 1.2, paverTone, { turn: 1, bond: .5 }); plaza.push(Q);
          // Granite border course with a flush steel line just inside it.
          const E = (z, o) => SLOPE * z + side * (8.5 - o);
          inlay(strip(X(walkU + .17), near0, X(walkU + .17), near1, .34), Q, CURB + .006, PAL.paverDark, { k: .82 });
          inlay(strip(X(walkU + .46), near0, X(walkU + .46), near1, .05), Q, CURB + .010, PAL.steel, { gloss: .45 });
          inlay(strip(E(near0, .17), near0, E(near1, .17), near1, .34), Q, CURB + .008, PAL.paverDark, { k: .82 });
        }
      } else flags(box(kerbU, CORE, near0, near1));

      // Side-street pavements out to the edge of the walkable map; quiet slabs everywhere else.
      let m0 = near0, m1 = near1;
      if (B.n) { m0 = B.n.z + B.n.half + 1.5; flags(box(CORE, 105, near0, m0)); tile(box(105, EDGE_X, near0, m0), 9, 6, flagTone); }
      if (B.s) { m1 = B.s.z - B.s.half - 1.5; flags(box(CORE, 105, m1, near1)); tile(box(105, EDGE_X, m1, near1), 9, 6, flagTone); }
      tile(box(CORE, EDGE_X, m0, m1), 12, 12, flagTone);
      if (!B.n) tile(box(kerbU, EDGE_X, a, near0), 12, 12, flagTone);
      if (!B.s) tile(box(kerbU, EDGE_X, near1, b), 12, 12, flagTone);
    }
  }

  // Flush steel in the plaza: long lines running with Broadway, and loose drifts of small discs.
  const steel = { gloss: .5 };
  for (const Q of plaza) {
    const E = edges(Q), xs = Q.map((p) => p[0]), zs = Q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const inside = (x, z, m) => E.every(([nx, nz, c]) => nx * x + nz * z < c - m) && !holes.some((H) => H.every(([nx, nz, c]) => nx * x + nz * z < c + m + 1.5));
    const n = Math.round(Math.abs(area(Q)) / 95);
    for (let i = 0; i < n; i++) {
      const x = pick(x0, x1), z = pick(z0, z1), l = pick(2, 5.5); if (!inside(x, z, .8)) continue;
      inlay(strip(x - SLOPE * l, z - l, x + SLOPE * l, z + l, .055), Q, CURB + .012, PAL.steel, steel);
      for (let j = 0; j < 9; j++) { const px = x + pick(-3.4, 3.4), pz = z + pick(-4.5, 4.5); if (inside(px, pz, .3)) lay(disc(px, pz, rnd() < .3 ? .085 : .05, 7), CURB + .014, PAL.steel, { gloss: .5, k: 1.1 }); }
    }
  }

  // ---------------------------------------------------------------- roadways
  const roadTone = (k0, k1) => ({ k: pick(k0, k1), gloss: .05 });
  const cols = [AVE.x0, AVE.x0 + .9, -2.5, 1.5, AVE.x1 - .9, AVE.x1];
  const zCuts = []; for (let z = -FAR_Z; z < FAR_Z;) { zCuts.push(z); z += Math.abs(z + 5) > 270 ? 20 : 5; } zCuts.push(FAR_Z);
  for (let c = 0; c < 5; c++) for (let i = 0; i < zCuts.length - 1; i++) {
    if (zCuts[i + 1] <= zCuts[i]) continue;
    lay(rect(cols[c], zCuts[i], cols[c + 1], zCuts[i + 1]), 0, ROAD, c === 0 || c === 4 ? roadTone(.80, .88) : roadTone(.94, 1.05));
  }
  for (const s of STREETS) {
    const r = s.road, zc = [-r, -r + .8, 0, r - .8, r];
    for (const [x0, x1] of [[-EDGE_X, AVE.x0], [AVE.x1, EDGE_X]]) {
      const n = Math.round((x1 - x0) / 7.2), w = (x1 - x0) / n;
      for (let c = 0; c < 4; c++) for (let i = 0; i < n; i++) lay(rect(x0 + i * w, s.z + zc[c], x0 + (i + 1) * w, s.z + zc[c + 1]), 0, ROAD, c === 0 || c === 3 ? roadTone(.82, .9) : roadTone(.96, 1.1));
    }
  }
  // Tyre-polished tracks down each avenue lane.
  for (let i = 0; i < N - 1; i++) for (const lx of AVE.lanes) for (const o of [-.86, .86]) {
    lay(rect(lx + o - .27, STREETS[i].z + 9.2, lx + o + .27, STREETS[i + 1].z - 5), .004, ROAD, { k: .84, gloss: .12 });
  }
  // Repairs: a tar-edged patch, slightly out of square.
  const patch = (x, z, w, d, k) => {
    const j = () => pick(-.06, .06), P = [[x - w / 2 + j(), z - d / 2 + j()], [x + w / 2 + j(), z - d / 2 + j()], [x + w / 2 + j(), z + d / 2 + j()], [x - w / 2 + j(), z + d / 2 + j()]];
    lay(P.map(([a, b]) => [a + Math.sign(a - x) * .06, b + Math.sign(b - z) * .06]), .006, TAR, { gloss: .22 }); lay(P, .008, ROAD, { k, gloss: .06 });
  };
  const seam = (x, z, dx, dz, n) => {
    let px = x, pz = z, w = pick(.03, .05);
    for (let i = 0; i < n; i++) { const qx = px + dx + pick(-.16, .16), qz = pz + dz + pick(-.16, .16); lay(strip(px, pz, qx, qz, w), .010, TAR, { gloss: .3 }); px = qx; pz = qz; }
  };
  for (let i = 0; i < N - 1; i++) {
    const a = STREETS[i].z + 12, b = STREETS[i + 1].z - 13, L = AVE.lanes;
    patch(L[i % 3] + pick(-.3, .3), pick(a + 4, a + 18), pick(1.6, 2.6), pick(2.6, 5), .74);
    patch(L[(i + 1) % 3], pick(a + 26, b - 4), pick(1.1, 1.9), pick(1.5, 2.6), .82);
    if (i % 2) patch(-1.6, pick(a + 21.2, a + 24), 8.6, .85, .76); // a trench cut most of the way across
    seam(L[(i + 2) % 3] + 1.75, a + pick(0, 14), 0, 1.7, 13); seam(L[i % 3] - 1.7, a + pick(18, 26), .02, 1.6, 10); seam(-5.4, pick(a + 8, b), 1.5, .05, 6);
  }
  STREETS.forEach((s, i) => {
    patch(-34 - i * 5, s.z + 1.9, pick(3, 6), 2, .78); patch(40 + i * 5, s.z - 2, pick(2.4, 5), 1.7, .8);
    seam(-72, s.z + .1, 1.8, 0, 20); seam(58, s.z + .1, 1.8, 0, 18); seam(18, s.z + 2.4, 1.6, 0, 9);
  });
  // Manholes: iron rim, and a loose lid with a raised tread that clatters when something drives over it.
  const lids = [], manhole = (x, z, r = .34) => {
    lay(disc(x, z, r + .15, 14), .009, TAR, { gloss: .1 }); lay(disc(x, z, r + .05, 14), .012, PAL.granite, { k: .72, gloss: .25 }); lids.push({ x, z, r, e: 0, a: 0, n: 0 });
  };
  STREETS.forEach((s, i) => {
    manhole(-2.1, s.z + 2.2); manhole(2.4, s.z - 1.4, .38);
    if (i < N - 1) { manhole(AVE.lanes[(i + 1) % 3] + .1, s.z + 27 + (i * 7) % 11); manhole(AVE.lanes[i % 3] - .2, s.z + 55 - (i * 5) % 9); }
    manhole(-27 - (i * 9) % 20, s.z - (s.n === 42 ? .75 : .6)); // 42nd has a double yellow line in the middle
    manhole(31 + (i * 11 + 3) % 24, s.z + (s.n === 42 ? .8 : .7)); // offsets keep the lids off the crosswalk paint
  });
  rattle(ctx, lids);
  // Gutter drains, long side along the kerb.
  const drain = (x, z, w, d) => {
    lay(rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2), .010, PAL.granite, { k: .7, gloss: .2 }); const n = 6, along = d > w;
    for (let i = 0; i < n; i++) { const o = ((i + .5) / n - .5) * ((along ? d : w) - .12); lay(along ? rect(x - w / 2 + .06, z + o - .035, x + w / 2 - .06, z + o + .035) : rect(x + o - .035, z - d / 2 + .06, x + o + .035, z + d / 2 - .06), .014, PAL.ink); }
  };
  for (const s of STREETS) {
    const o = (s.road + s.half) / 2 + 3.4;
    drain(AVE.x0 + .3, s.z - o, .46, .95); drain(AVE.x1 - .3, s.z - o, .46, .95);
    drain(-17.5, s.z - s.road + .3, .95, .46); drain(21.5, s.z + s.road - .3, .95, .46);
  }

  // ---------------------------------------------------------------- paint
  const PY = .012, mark = (x0, z0, x1, z1) => {
    // One stroke, worn: broken into a few lengths of slightly different age.
    const long = z1 - z0 > x1 - x0, L = long ? z1 - z0 : x1 - x0, n = L > 1.6 ? 3 : 1; let p = 0;
    for (let i = 0; i < n; i++) {
      const q = i === n - 1 ? 1 : (i + 1) / n + pick(-.08, .08), k = pick(.68, .92), e = i < n - 1 && rnd() < .3 ? .05 / L : 0;
      lay(long ? rect(x0, z0 + L * p, x1, z0 + L * (q - e)) : rect(x0 + L * p, z0, x0 + L * (q - e), z1), PY, PAL.paint, { k }); p = q;
    }
  };
  const W = 1.6;
  for (const s of STREETS) {
    for (const cz of crossZ(s)) {
      mark(AVE.x0 + .35, cz - W, AVE.x1 - .35, cz - W + .18); mark(AVE.x0 + .35, cz + W - .18, AVE.x1 - .35, cz + W);
      for (let i = 0; i < 10; i++) { const x = AVE.x0 + .62 + i * 1.13; mark(x, cz - W + .24, x + .56, cz + W - .24); }
    }
    for (const c of footCrossings(s)) {
      const h = CROSS_HALF, r = s.road - .35, n = Math.round((2 * r - .56) / 1.13), g = (2 * r - .56) / n;
      mark(c - h, s.z - r, c - h + .18, s.z + r); mark(c + h - .18, s.z - r, c + h, s.z + r);
      for (let i = 0; i <= n; i++) mark(c - h + .24, s.z - r + i * g, c + h - .24, s.z - r + i * g + .56);
    }
    const stop = s.z - (s.n === 42 ? 13.88 : 9.5); // 42nd is wider: its line stays clear of the crosswalk
    mark(AVE.x0 + .3, stop - .24, AVE.x1 - .3, stop + .24);
    // Side streets: even numbers run east, odd run west, 42nd both ways.
    const east = s.n % 2 === 0, both = s.n === 42;
    if (east) mark(-14.75, s.z + (both ? .5 : -s.road + .5), -14.3, s.z + s.road - .5);
    if (!east || both) mark(14.3, s.z - s.road + .5, 14.75, s.z + (both ? -.5 : s.road - .5));
    const hits = (x0, x1) => footCrossings(s).some((c) => x1 > c - CROSS_HALF - .8 && x0 < c + CROSS_HALF + .8);
    for (const d of [-1, 1]) for (let u = 17; u < 128; u += 9) {
      const x0 = d < 0 ? -u - 3 : u, x1 = x0 + 3; if (hits(x0, x1)) continue;
      if (both) { for (const o of [-4.6, 4.6]) lay(rect(x0, s.z + o - .06, x1, s.z + o + .06), PY, PAL.paint, { k: pick(.7, .9) }); } else lay(rect(x0, s.z - .06, x1, s.z + .06), PY, PAL.paint, { k: pick(.66, .88) });
    }
    if (both) for (const o of [-.16, .16]) for (const [x0, x1] of [[-128, -15.4], [15.4, 54], [60, 64.6], [70.6, 128]]) lay(rect(x0, s.z + o - .055, x1, s.z + o + .055), PY, PAL.cab, { k: .74 });
  }
  // Avenue lane lines: dashes that turn solid on the run up to each stop line.
  for (const B of blocks) {
    const end = B.s ? crossZ(B.s)[0] - W - 1.6 : FAR_Z, start = B.n ? crossZ(B.n)[1] + W + 1.4 : -FAR_Z, solid = B.s ? end - 13 : end;
    for (const x of [-2.5, 1.5]) {
      for (let z = start; z + 3 < solid; z += 9) { if (rnd() < .06) continue; lay(rect(x - .065, z, x + .065, z + 3), PY, PAL.paint, { k: pick(.66, .9) }); }
      if (B.s) mark(x - .065, solid, x + .065, end);
    }
  }

  // ---------------------------------------------------------------- granite kerbs, dropped where people cross
  const NORMAL = [[0, 0], [0, .112], [.038, CURB], [K, CURB]], DROP = [[-.25, .003], [-.07, .05], [.12, .1], [K, CURB]];
  /** Kerb along z (alongZ) or x. edge = line of the kerb face, inn = direction of the pavement (+1/-1), drops = [[from,to],...] sorted. */
  function kerb(alongZ, edge, inn, t0, t1, drops) {
    const st = [[t0, NORMAL]];
    for (const [a, b] of drops) st.push([a - .3, NORMAL], [a, DROP], [b, DROP], [b + .3, NORMAL]);
    st.push([t1, NORMAL]);
    const P = (t, [o, y]) => (alongZ ? [edge + inn * o, y, t] : [t, y, edge + inn * o]), out = alongZ ? [-inn, 1, 0] : [0, 1, -inn];
    for (let i = 0; i < st.length - 1; i++) {
      const [a, A] = st[i], [b, B] = st[i + 1]; if (b - a < .01) continue;
      const step = Math.abs(alongZ ? (a + b) / 2 : edge) > 262 ? 24 : (!alongZ && Math.abs(a + b) / 2 > 100) ? 12 : 3.6, n = A === B && A === NORMAL ? Math.max(1, Math.round((b - a) / step)) : 1;
      for (let j = 0; j < n; j++) {
        const p = a + (b - a) * j / n, q = a + (b - a) * (j + 1) / n, g = row(alongZ ? (p + q) / 2 : edge);
        if (A === DROP || B === DROP) g.paint(FLAG, { k: A === B ? 1.08 : .98 }); else g.paint(KERB, { k: pick(.92, 1.08) });
        for (let m = 0; m < 3; m++) g.quad(P(p, A[m]), P(q, B[m]), P(q, B[m + 1]), P(p, A[m + 1]), out);
      }
    }
  }
  const PAD = mix(PAL.brick, PAL.concrete, .35);
  const pad = (x0, z0, x1, z1) => {
    lay(rect(x0, z0, x1, z1), CURB + .016, PAD, { k: .95 }); const w = x1 - x0, d = z1 - z0;
    for (let i = 1; i < 4; i++) lay(w < d ? rect(x0 + w * i / 4 - .02, z0 + .05, x0 + w * i / 4 + .02, z1 - .05) : rect(x0 + .05, z0 + d * i / 4 - .02, x1 - .05, z0 + d * i / 4 + .02), CURB + .020, PAD, { k: 1.25 });
  };
  for (const B of blocks) {
    const drops = [];
    if (B.n) drops.push([Math.max(crossZ(B.n)[1] - W, B.z0 + .9), crossZ(B.n)[1] + W]);
    if (B.s) drops.push([crossZ(B.s)[0] - W, Math.min(crossZ(B.s)[0] + W, B.z1 - .9)]);
    for (const [edge, inn] of [[AVE.x0, -1], [AVE.x1, 1]]) {
      kerb(true, edge, inn, B.z0 + (B.n ? R : 0), B.z1 - (B.s ? R : 0), drops);
      for (const [a, b] of drops) { const p = edge + inn * (K + .06), q = edge + inn * (K + .66); pad(Math.min(p, q), a + .1, Math.max(p, q), b - .1); }
    }
  }
  for (const s of STREETS) for (const sd of [-1, 1]) {
    const edge = s.z + sd * s.road, X = footCrossings(s);
    kerb(false, edge, sd, -EDGE_X, AVE.x0 - R, X.filter((c) => c < 0).map((c) => [c - CROSS_HALF, c + CROSS_HALF]));
    kerb(false, edge, sd, AVE.x1 + R, EDGE_X, X.filter((c) => c > 0).map((c) => [c - CROSS_HALF, c + CROSS_HALF]));
    for (const c of X) { const p = edge + sd * (K + .06), q = edge + sd * (K + .66); pad(c - CROSS_HALF + .1, Math.min(p, q), c + CROSS_HALF - .1, Math.max(p, q)); }
    // Rounded corners at the avenue.
    for (const [cx, sx] of [[AVE.x0, -1], [AVE.x1, 1]]) {
      const g = row(edge + sd * .5), n = 6, up = [0, 1, 0], at = (r, i, y) => { const a = i / n * Math.PI / 2; return [cx + sx * (R - Math.cos(a) * r), y, edge + sd * (R - Math.sin(a) * r)]; };
      const hub = [cx + sx * K, CURB, edge + sd * K], toe = [cx, 0, edge];
      for (let i = 0; i < n; i++) {
        const m = at(1, i + .5, 0), out = [m[0] - (cx + sx * R), 0, m[2] - (edge + sd * R)];
        g.paint(KERB, { k: i % 3 ? 1 : .94 });
        g.quad(at(R, i, 0), at(R, i + 1, 0), at(R, i + 1, .112), at(R, i, .112), out);
        g.quad(at(R, i, .112), at(R, i + 1, .112), at(R - .038, i + 1, CURB), at(R - .038, i, CURB), [out[0], 1, out[2]]);
        g.face([hub, at(R - .038, i, CURB), at(R - .038, i + 1, CURB)], up);
        g.paint(ROAD, { k: .84 }); g.face([toe, at(R, i, 0), at(R, i + 1, 0)], up);
      }
      g.paint(KERB); // the two short returns that meet the straight kerbs
      g.face([hub, at(R - .038, 0, CURB), [cx + sx * K, CURB, edge + sd * R]], up);
      g.face([hub, at(R - .038, n, CURB), [cx + sx * R, CURB, edge + sd * K]], up);
    }
  }

  G.forEach((b, i) => ctx.add('ground' + i, b));
}
