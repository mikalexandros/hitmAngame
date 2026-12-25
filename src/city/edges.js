// What sticks out of its collider gets one of its own. The colliders of the street are drawn by hand: a plain box for a front, a circle for a lamp post. Sills, pilasters,
// door frames, bench ends and chair backs reach past them, and a shoulder went through. This looks once, at load, at the finished triangles between knee and head.
import { groundY, CURB } from '../layout.js';

const CELL = .07, LOW = .32, HIGH = 1.78, REACH = 62, LONG = 215; // metres; the last two: how far from the middle anybody walks
/** meshes: static ones, in world space. Fills collide.nubs. Returns how many boxes that took. */
export function edges(meshes, collide) {
  const marks = new Set(), A = [new Float64Array(3), new Float64Array(3), new Float64Array(3)], poly = new Float64Array(36), next = new Float64Array(36);
  const mark = (x, z) => marks.add((Math.floor(x / CELL) + 8192) * 16384 + Math.floor(z / CELL) + 8192);
  const cut = (P, n, Q, h, s) => { let m = 0; for (let i = 0; i < n; i++) { const a = i * 3, b = (i + 1) % n * 3, da = (P[a + 1] - h) * s, db = (P[b + 1] - h) * s; if (da >= 0) { Q[m++] = P[a]; Q[m++] = P[a + 1]; Q[m++] = P[a + 2]; } if (da * db < 0) { const k = da / (da - db); for (let q = 0; q < 3; q++) Q[m++] = P[a + q] + (P[b + q] - P[a + q]) * k; } } return m / 3; };
  for (const o of meshes) {
    const p = o.geometry.attributes.position, V = p.array, ix = o.geometry.index?.array, n = ix ? ix.length : p.count; if (p.isInterleavedBufferAttribute || p.itemSize !== 3) continue;
    for (let i = 0; i + 2 < n; i += 3) {
      const a = (ix ? ix[i] : i) * 3, b = (ix ? ix[i + 1] : i + 1) * 3, c = (ix ? ix[i + 2] : i + 2) * 3, ya = V[a + 1], yb = V[b + 1], yc = V[c + 1];
      if (ya > HIGH + CURB && yb > HIGH + CURB && yc > HIGH + CURB || ya < LOW && yb < LOW && yc < LOW || Math.abs(V[a]) > REACH || Math.abs(V[a + 2]) > LONG) continue;
      const g = groundY(V[a], V[a + 2]); if (g > CURB + .01) continue; // on the red steps everything is a step
      A[0].set([V[a], ya, V[a + 2]]); A[1].set([V[b], yb, V[b + 2]]); A[2].set([V[c], yc, V[c + 2]]); poly.set(A[0], 0); poly.set(A[1], 3); poly.set(A[2], 6);
      let m = cut(poly, 3, next, g + LOW, 1); m = cut(next, m, poly, g + HIGH, -1);
      for (let k = 0; k < m; k++) { const u = k * 3, v = (k + 1) % m * 3, dx = poly[v] - poly[u], dz = poly[v + 2] - poly[u + 2], s = Math.ceil(Math.hypot(dx, dz) / (CELL * .7)); for (let q = 0; q <= s; q++) mark(poly[u] + dx * q / (s || 1), poly[u + 2] + dz * q / (s || 1)); }
    }
  }
  for (const k of marks) { const x = (Math.floor(k / 16384) - 8192 + .5) * CELL, z = (k % 16384 - 8192 + .5) * CELL; if (collide.hit(x, z, .01)) marks.delete(k); }
  // Side by side they become long boxes.
  let n = 0; for (const k of [...marks].sort((a, b) => a - b)) {
    if (!marks.has(k)) continue; let w = 1, d = 1; while (marks.has(k + d)) d++; for (let i = 0; i < d; i++) marks.delete(k + i);
    grow: for (;; w++) { for (let i = 0; i < d; i++) if (!marks.has(k + w * 16384 + i)) break grow; for (let i = 0; i < d; i++) marks.delete(k + w * 16384 + i); }
    const x = (Math.floor(k / 16384) - 8192) * CELL, z = (k % 16384 - 8192) * CELL; collide.nub(x, z, x + w * CELL, z + d * CELL); n++;
  }
  return n;
}
