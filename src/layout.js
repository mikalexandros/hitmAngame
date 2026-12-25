// THE MAP. Times Square, 42nd to 48th Street, in metres. +x east, +z south (north is -z), y up.
// 7th Avenue runs straight along x = 0. Broadway cuts across it at 45th: its centreline is x = 0.25 z.
// Everything else reads positions from here; nothing else may hard-code the street plan.

export const SLOPE = 0.25;
export const STREETS = [48, 47, 46, 45, 44, 43, 42].map((n) => ({ n, z: (45 - n) * 80, half: n === 42 ? 15 : 9, road: n === 42 ? 9 : 5 }));
export const AVE = { x0: -6.5, x1: 5.5, lanes: [-4.5, -0.5, 3.5] }; // roadway, traffic runs south (+z)
export const CURB = 0.15;               // roads are y = 0, every pavement and plaza is y = CURB
export const FAR_Z = 480;               // street canyon continues to here as backdrop
export const BOUNDS = { zMin: -239, zMax: 252, xMin: -98, xMax: 104 };

// Traffic light cycle in seconds, shared by cars, walkers and signal lamps (clock = shared world time).
export const CYCLE = 48, AVE_GO = [0, 21], WALK = [25, 43];

export const westLine = (z) => Math.min(-15, SLOPE * z - 12);  // building line, west side of the square
export const eastLine = (z) => Math.max(15, SLOPE * z + 12);   // building line, east side

// Footprints are listed south-west, south-east, north-east, north-west.
// So wall 0 faces south, wall 1 east, wall 2 north, wall 3 west; u runs along a wall from its first corner.
// signs: [wall, u0, u1, y0, y1, kind] - reserved for signs.js. Facades behind them stay plain.
export const BUILDINGS = {
  ts3:       { h: 128, poly: [[-62, 225], [-15, 225], [-15, 169], [-62, 169]], signs: [[1, 3, 22, 14, 44, 'screen'], [1, 26, 53, 16, 31, 'screen'], [1, 26, 53, 33, 50, 'poster']] },
  paramount: { h: 122, poly: [[-62, 151], [-15, 151], [-15, 89], [-62, 89]], signs: [[1, 42, 58, 9, 17, 'poster'], [1, 4, 20, 9, 17, 'poster']] },
  astor:     { h: 205, poly: [[-66, 71], [-15, 71], [-15, 9], [-66, 9]], signs: [[1, 4, 58, 13, 30, 'screen'], [1, 4, 30, 32, 46, 'poster'], [1, 32, 58, 32, 46, 'screen']] },
  marriott:  { h: 165, poly: [[-72, -9], [-15, -9], [-29.75, -71], [-72, -71]], signs: [[1, 3, 60, 9, 34, 'screen'], [1, 6, 26, 36, 52, 'poster'], [1, 37, 57, 36, 52, 'poster']] },
  w46a:      { h: 31, poly: [[-76, -89], [-34.25, -89], [-39.25, -109], [-76, -109]], signs: [[1, 2, 18.5, 9, 26, 'poster']] },
  w46b:      { h: 42, poly: [[-76, -109], [-39.25, -109], [-44.5, -130], [-76, -130]], signs: [[1, 1.5, 20, 12, 36, 'screen']] },
  w46c:      { h: 27, poly: [[-76, -130], [-44.5, -130], [-49.75, -151], [-76, -151]], signs: [[1, 2, 19.5, 8, 22, 'poster']] },
  ms1585:    { h: 175, poly: [[-100, -169], [-54.25, -169], [-69.75, -231], [-100, -231]], signs: [[1, 2, 62, 10, 13, 'ticker'], [1, 2, 62, 15, 18, 'ticker'], [1, 2, 62, 20, 23, 'ticker'], [1, 6, 30, 26, 50, 'screen']] },

  ts4:       { h: 215, poly: [[68.25, 225], [116, 225], [116, 169], [54.25, 169]], signs: [[3, 16, 53, 12, 28, 'screen'], [3, 16, 53, 30, 46, 'poster']] },
  b1500:     { h: 126, poly: [[49.75, 151], [100, 151], [100, 89], [34.25, 89]], signs: [[3, 4, 30, 12, 34, 'screen'], [3, 36, 59, 14, 27, 'poster'], [3, 36, 59, 29, 44, 'screen'], [3, 4, 30, 36, 50, 'poster']] },
  bowtie:    { h: 40, poly: [[29.75, 71], [84, 71], [84, 9], [15, 9]], signs: [[3, 2, 30, 9, 35, 'screen'], [3, 33, 61, 12, 30, 'poster']] },
  b1540:     { h: 172, poly: [[15, -9], [72, -9], [72, -71], [15, -71]], signs: [[3, 5, 27, 12, 40, 'screen'], [3, 32, 57, 10, 25, 'screen'], [3, 32, 57, 27, 40, 'poster'], [3, 5, 27, 42, 58, 'poster']] },
  miller:    { h: 21, poly: [[15, -89], [50, -89], [50, -108], [15, -108]], signs: [] },
  palace:    { h: 138, poly: [[15, -108], [66, -108], [66, -151], [15, -151]], signs: [[3, 3, 40, 10, 45, 'screen'], [3, 3, 40, 47, 60, 'poster']] },
  e47:       { h: 108, poly: [[15, -169], [70, -169], [70, -231], [15, -231]], signs: [[3, 4, 28, 10, 32, 'poster'], [3, 34, 58, 12, 27, 'screen'], [3, 34, 58, 29, 44, 'poster'], [3, 4, 28, 34, 48, 'screen']] },

  // The two towers that close the bow tie at either end.
  onets:     { h: 112, poly: [[17, 221], [42, 221], [30, 173], [18, 173]], signs: [
    [2, 0.5, 11.5, 8.5, 21, 'screen'], [2, 0.5, 11.5, 22, 37, 'screen'], [2, 0.5, 11.5, 38, 52, 'screen'], [2, 0.5, 11.5, 53, 68, 'screen'], [2, 0.5, 11.5, 69, 86, 'poster'],
    [1, 30, 48, 10, 40, 'screen'], [3, 1.5, 20, 10, 40, 'screen'],
    [0, 0, 25, 5.6, 7.3, 'zipper'], [1, 0, 49.47, 5.6, 7.3, 'zipper'], [2, 0, 12, 5.6, 7.3, 'zipper'], [3, 0, 48.01, 5.6, 7.3, 'zipper'],
    [1, 6, 28, 10, 28, 'poster'], [3, 22, 44, 10, 28, 'poster'], [1, 30, 48, 42, 66, 'poster'], [3, 1.5, 20, 42, 66, 'poster']] },
  ts2:       { h: 124, poly: [[-30.25, -169], [-15, -169], [-15, -231], [-45.75, -231]], signs: [
    [0, 0.7, 14.5, 14, 30, 'screen'], [0, 0.7, 14.5, 31.5, 46, 'screen'], [0, 0.7, 14.5, 47.5, 60, 'poster'], [0, 0.7, 14.5, 62, 73, 'screen']] },
};
// Curved corner screen, 43rd & Broadway (built by signs.js; ts4 leaves the corner clear).
export const DRUM = { x: 57.6, z: 172.4, r: 6.4, y0: 9, y1: 43 };

// Landmarks standing in the square.
export const TKTS = { x0: -30, x1: -15.4, zFront: -126, zTop: -141, zBack: -145, steps: 27, rise: 0.181 }; // red steps climb north
export const STATUES = { duffy: { x: -20.5, z: -113 }, cohan: { x: -19, z: -96 } };
export const RECRUIT = { x0: 16, x1: 21.5, z0: 108, z1: 122 }; // recruiting station island

// People walk these ribbons: [name, [[x,z],...], halfWidth]. Props MUST stay out of them.
export const LANES = [
  ['7av-west', [[-11.4, 236], [-11.4, -234]], 2.3],
  ['7av-east-n', [[10.8, -234], [10.8, 4]], 2.3],
  ['bway-east-s', [[10.8, 4], [SLOPE * 40 + 7.6, 40], [SLOPE * 236 + 7.6, 236]], 2.2],
  ['7av-east-s', [[10.2, 10], [10.2, 236]], 2.2],
  ['bway-west-n', [[-13, -14], [-18.6, -40], [SLOPE * -234 - 7.6, -234]], 2.2],
  ['bway-mid-s', [[17, 82], [SLOPE * 160 - 2, 160], [SLOPE * 236 - 3, 236]], 2.0],
  ['bway-mid-n', [[-27.5, -104], [-34.5, -140], [SLOPE * -234 + 2.2, -234]], 1.8],
];
// Pavements of the cross streets: z = street.z -+ (road+half)/2, half-width 1.5, out to BOUNDS.xMin/xMax.
// Crosswalks over 7th Avenue: same z values, x from AVE.x0-1 to AVE.x1+1.
export const crossZ = (s) => [s.z - (s.road + s.half) / 2, s.z + (s.road + s.half) / 2];
// Kerb strip where poles, bins, hydrants and lamps belong (clear of LANES).
export const KERB_STRIPS = [ // [x, z0, z1]
  [-7.7, -231, 225], [6.6, -231, 225],
];
// Open plaza where tables, planters, bollards may stand (still avoid LANES).
export const PLAZAS = [
  { name: 'south', poly: [[13, 106], [20, 106], [17, 88], [13, 88]] },
  { name: 'station', poly: [[14, 148], [32, 148], [25.5, 124], [14, 124]] },
  { name: 'duffy', poly: [[-24, -91], [-15.5, -91], [-15.5, -122], [-26, -122]] },
];

export const isRoad = (x, z) => {
  if (x > AVE.x0 && x < AVE.x1) return true;
  for (const s of STREETS) if (Math.abs(z - s.z) < s.road) return true;
  return false;
};
export function groundY(x, z) {
  const T = TKTS;
  if (x > T.x0 && x < T.x1 && z < T.zFront && z > T.zBack) {
    const run = (T.zFront - T.zTop) / T.steps;
    return CURB + Math.min(T.steps, Math.floor((T.zFront - z) / run) + 1) * T.rise;
  }
  return isRoad(x, z) ? 0 : CURB;
}

// Collision: convex polygons and circles, bucketed. resolve() pushes a body of radius r back out.
export class Collide {
  constructor() { this.cells = new Map(); this.S = 12; this.nubs = new Map(); }
  _add(o, x0, z0, x1, z1) {
    const S = this.S;
    for (let i = Math.floor((x0 - 1) / S); i <= Math.floor((x1 + 1) / S); i++)
      for (let j = Math.floor((z0 - 1) / S); j <= Math.floor((z1 + 1) / S); j++) {
        const k = i * 4096 + j; if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(o);
      }
  }
  poly(p) { // same corner order as BUILDINGS (outward side is to the right-hand of travel on the map)
    const e = p.map((a, i) => { const b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [a[0], a[1], -(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
    this._add({ e }, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }
  circle(x, z, r) { this._add({ x, z, r }, x - r, z - r, x + r, z + r); }
  box(cx, cz, w, d, ry = 0) { // ry as in three.js rotation.y
    const c = Math.cos(ry), s = Math.sin(ry);
    this.poly([[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]));
  }
  /** Something small that sticks out (city/edges.js): a straight box, in cells of 1.5 m with .7 m of reach. */
  nub(x0, z0, x1, z1) { const o = { x0, z0, x1, z1 }, S = 1.5; for (let i = Math.floor((x0 - .7) / S); i <= Math.floor((x1 + .7) / S); i++) for (let j = Math.floor((z0 - .7) / S); j <= Math.floor((z1 + .7) / S); j++) { const k = i * 4096 + j, L = this.nubs.get(k); if (L) L.push(o); else this.nubs.set(k, [o]); } }
  resolve(p, r) {
    for (let it = 0; it < 2; it++) {
      const near = this.nubs.get(Math.floor(p.x / 1.5) * 4096 + Math.floor(p.z / 1.5)); if (near) for (const o of near) {
        const cx = p.x < o.x0 ? o.x0 : p.x > o.x1 ? o.x1 : p.x, cz = p.z < o.z0 ? o.z0 : p.z > o.z1 ? o.z1 : p.z, dx = p.x - cx, dz = p.z - cz, q = dx * dx + dz * dz; if (q >= r * r) continue;
        if (q > 1e-9) { const d = Math.sqrt(q), g = (r - d) / d; p.x += dx * g; p.z += dz * g; continue; }
        const l = p.x - o.x0, e = o.x1 - p.x, b = p.z - o.z0, f = o.z1 - p.z, m = Math.min(l, e, b, f); if (m === l) p.x = o.x0 - r; else if (m === e) p.x = o.x1 + r; else if (m === b) p.z = o.z0 - r; else p.z = o.z1 + r;
      }
      const list = this.cells.get(Math.floor(p.x / this.S) * 4096 + Math.floor(p.z / this.S)); if (!list) continue;
      for (const o of list) {
        if (o.e) {
          let best = -1e9, nx = 0, nz = 0;
          for (const [ax, az, ex, ez] of o.e) { const d = (p.x - ax) * ex + (p.z - az) * ez; if (d > best) { best = d; nx = ex; nz = ez; } }
          if (best < r) { p.x += nx * (r - best); p.z += nz * (r - best); }
        } else {
          const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1e-4, R = r + o.r;
          if (d < R) { p.x += dx / d * (R - d); p.z += dz / d * (R - d); }
        }
      }
    }
  }
  // ── questions, for whoever places or plans something ──
  /** The first thing that a circle overlaps, or null. `skip`: a Set of things to look past. */
  hit(x, z, r, skip) {
    const near = this.nubs.get(Math.floor(x / 1.5) * 4096 + Math.floor(z / 1.5)); if (near) for (const o of near) { if (skip && skip.has(o)) continue; const dx = Math.max(o.x0 - x, 0, x - o.x1), dz = Math.max(o.z0 - z, 0, z - o.z1); if (dx * dx + dz * dz < r * r) return o; }
    const S = this.S, i1 = Math.floor((x + Math.max(0, r - 1)) / S), j1 = Math.floor((z + Math.max(0, r - 1)) / S); // things already reach 1 m into the cells beside them
    for (let i = Math.floor((x - Math.max(0, r - 1)) / S); i <= i1; i++) for (let j = Math.floor((z - Math.max(0, r - 1)) / S); j <= j1; j++) {
      const list = this.cells.get(i * 4096 + j); if (!list) continue;
      for (const o of list) {
        if (skip && skip.has(o)) continue;
        if (o.e) { let best = -1e9; for (const q of o.e) { const d = (x - q[0]) * q[2] + (z - q[1]) * q[3]; if (d > best) { best = d; if (best >= r) break; } } if (best < r) return o; }
        else if (Math.hypot(x - o.x, z - o.z) < r + o.r) return o;
      }
    }
    return null;
  }
  clear(x, z, r = 0) { return !this.hit(x, z, r); }
  /** Does a turned box (ry as in rotation.y) with `pad` of air round it stand free? */
  clearBox(cx, cz, w, d, ry = 0, pad = 0) {
    const S = this.S, c = Math.cos(ry), s = Math.sin(ry), hw = w / 2 + pad, hd = d / 2 + pad, R = Math.hypot(hw, hd);
    const K = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
    for (let i = Math.floor((cx - R) / S); i <= Math.floor((cx + R) / S); i++) for (let j = Math.floor((cz - R) / S); j <= Math.floor((cz + R) / S); j++) {
      for (const o of this.cells.get(i * 4096 + j) || []) {
        if (!o.e) { const dx = o.x - cx, dz = o.z - cz, u = dx * c - dz * s, v = dx * s + dz * c; if (Math.hypot(u - Math.max(-hw, Math.min(hw, u)), v - Math.max(-hd, Math.min(hd, v))) < o.r) return false; continue; }
        if (o.e.some((q) => K.every((k) => (k[0] - q[0]) * q[2] + (k[1] - q[1]) * q[3] >= 0))) continue; // a side of the other thing keeps them apart
        const us = o.e.map((q) => (q[0] - cx) * c - (q[1] - cz) * s), vs = o.e.map((q) => (q[0] - cx) * s + (q[1] - cz) * c);
        if (Math.min(...us) >= hw || Math.max(...us) <= -hw || Math.min(...vs) >= hd || Math.max(...vs) <= -hd) continue;
        return false;
      }
    }
    if (this.nubs.size) for (let i = Math.floor((cx - R) / 1.5); i <= Math.floor((cx + R) / 1.5); i++) for (let j = Math.floor((cz - R) / 1.5); j <= Math.floor((cz + R) / 1.5); j++) for (const o of this.nubs.get(i * 4096 + j) || [])
      for (let k = 0; k < 9; k++) { const dx = o.x0 + (o.x1 - o.x0) * (k % 3) / 2 - cx, dz = o.z0 + (o.z1 - o.z0) * Math.floor(k / 3) / 2 - cz; if (Math.abs(dx * c - dz * s) < hw && Math.abs(dx * s + dz * c) < hd) return false; }
    return true;
  }
  /** 0..1: how far a body of radius r gets along a straight line. What it already stands in does not count, so it can always step out. */
  sweep(x0, z0, x1, z1, r = .25) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 1e-4) return 1;
    let skip = null; for (let o; (o = this.hit(x0, z0, r, skip)) && (!skip || skip.size < 16);) (skip ||= new Set()).add(o);
    const n = Math.ceil(L / Math.max(.08, Math.min(.3, r * .7)));
    for (let i = 1; i <= n; i++) {
      if (!this.hit(x0 + dx * i / n, z0 + dz * i / n, r, skip)) continue;
      let a = (i - 1) / n, b = i / n; for (let q = 0; q < 5; q++) { const m = (a + b) / 2; if (this.hit(x0 + dx * m, z0 + dz * m, r, skip)) b = m; else a = m; }
      return a;
    }
    return 1;
  }
}
