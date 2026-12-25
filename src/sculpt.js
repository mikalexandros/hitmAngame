// SCULPTING. Bodies as one continuous skin instead of tubes pushed into each other.
//
// A form is a field: (x, y, z) => distance to its surface in metres, negative inside. Fields melt into each other (smin) and are cut (smax);
// skinOf() lays one smooth mesh over a field, thinned() makes it lighter where the form is flat, shade() feels how much sky every point sees.
//
//   const M = skinOf({ f, box, cell })      box = [x0, y0, z0, x1, y1, z1] around it, cell = size of the detail it can show, twin = left and right are alike (default)
//   thinned(M, 900)                         the same form with 900 triangles
//   shade(M, all)                           0..1 for every vertex; all = field of everything that may stand in the light
// A mesh is { V: [x, y, z, ...], T: [a, b, c, ...] }. src/figure.js makes people of them.
import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smin = (a, b, k) => { const h = k > 0 ? Math.max(k - Math.abs(a - b), 0) / k : 0; return Math.min(a, b) - h * h * k * .25; };
export const smax = (a, b, k) => { const h = k > 0 ? Math.max(k - Math.abs(a - b), 0) / k : 0; return Math.max(a, b) + h * h * k * .25; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Smooth curve through rows [t, v0, v1, ...] that never overshoots; the last answer is kept, because a grid asks for one height many times. straight = plain lines between the rows. */
export function curve(K, straight = false) {
  const n = K.length, m = K[0].length - 1, D = [], M = []; let at = NaN; const out = new Float64Array(m);
  for (let i = 0; i < n - 1; i++) D.push(Array.from({ length: m }, (_, j) => (K[i + 1][j + 1] - K[i][j + 1]) / (K[i + 1][0] - K[i][0])));
  for (let i = 0; i < n; i++) M.push(Array.from({ length: m }, (_, j) => { if (n < 3) return D[0][j]; const a = D[Math.max(0, i - 1)][j], b = D[Math.min(n - 2, i)][j]; return i === 0 || i === n - 1 ? a : a * b <= 0 ? 0 : 2 * a * b / (a + b); }));
  return (t) => {
    if (t === at) return out; at = t; const u = clamp(t, K[0][0], K[n - 1][0]); let i = 0; while (i < n - 2 && u > K[i + 1][0]) i++;
    const h = K[i + 1][0] - K[i][0], s = (u - K[i][0]) / h, s2 = s * s, s3 = s2 * s;
    for (let j = 0; j < m; j++) out[j] = straight ? lerp(K[i][j + 1], K[i + 1][j + 1], s) : (2 * s3 - 3 * s2 + 1) * K[i][j + 1] + (s3 - 2 * s2 + s) * h * M[i][j] + (3 * s2 - 2 * s3) * K[i + 1][j + 1] + (s3 - s2) * h * M[i + 1][j];
    return out;
  };
}

// ───────────────────────── fields ─────────────────────────
export const ball = (c, r) => (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r;
/** Ellipsoid; turn = [rx, ry, rz] in radians. */
export function egg(c, r, turn = null) {
  const m = turn && new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn, 'YXZ')).invert().elements;
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2]; if (m) { const X = m[0] * x + m[4] * y + m[8] * z, Y = m[1] * x + m[5] * y + m[9] * z, Z = m[2] * x + m[6] * y + m[10] * z; x = X; y = Y; z = Z; }
    const a = x / r[0], b = y / r[1], q = z / r[2], k0 = Math.sqrt(a * a + b * b + q * q), g = Math.hypot(a / r[0], b / r[1], q / r[2]); return k0 < 1e-6 ? -Math.min(...r) : k0 * (k0 - 1) / g;
  };
}
/** Cross-section of a limb: an ellipse. */
const section = (a, b, ra, rb) => { const u = Math.abs(a) / ra, v = Math.abs(b) / rb; if (u + v < 1e-5) return -Math.min(ra, rb); const k = Math.sqrt(u * u + v * v); return k * (k - 1) / Math.hypot(u / ra, v / rb); };
/** An upright form from rows [y, half width, front z, back z, squareness]; round = how soft the two ends are, z0 = where front and back meet. The same shape as a coat form in people.js. */
export function trunk(K, { round = .01, z0 = 0 } = {}) {
  const k = curve(K), y0 = K[0][0], y1 = K[K.length - 1][0];
  return (x, y, z) => {
    const r = k(y), n = r[3] || 2, ra = r[0], rb = z > z0 ? r[1] - z0 : z0 - r[2], u = Math.abs(x) / ra, v = Math.abs(z - z0) / rb; let d;
    if (u + v < 1e-5) d = -Math.min(ra, rb); else { const U = u ** (n - 1), V = v ** (n - 1), q = U * u + V * v, s = q ** (1 / n); d = (s - 1) / (s / q * Math.hypot(U / ra, V / rb)); }
    return smax(smax(d, y0 - y, round), y - y1, round);
  };
}
/**
 * A limb along a smooth line through P = [[x, y, z, half width, half depth], ...]. Width runs along `side` (a direction, or point => direction), depth across it.
 * ends: roundness of the two ends: 1 = a half ball, 0 = cut straight, with edges softened by `round`.
 */
export function limb(P, { side = [1, 0, 0], ends = [1, 1], round = .006, n = 0 } = {}) {
  const C = new THREE.CatmullRomCurve3(P.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal'), N = n || Math.max(6, (P.length - 1) * 6), L = [], sec = section, T = P.length - 1;
  const R = curve(P.map((p, i) => [i, p[3], p[4] ?? p[3]]));
  for (let i = 0; i <= N; i++) { const t = i / N, p = C.getPoint(t), d = C.getTangent(t).toArray(), r = R(t * T), s = typeof side === 'function' ? side(p.x, p.y, p.z) : side, q = s[0] * d[0] + s[1] * d[1] + s[2] * d[2], u = unit([s[0] - d[0] * q, s[1] - d[1] * q, s[2] - d[2] * q]); L.push([p.x, p.y, p.z, r[0], r[1], ...d, ...u]); }
  const S = new Float64Array(N * 7), thick = Math.max(...L.map((p) => Math.max(p[3], p[4]))); for (let i = 0; i < N; i++) { const a = L[i], b = L[i + 1], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; S.set([a[0], a[1], a[2], ...e, 1 / (e[0] * e[0] + e[1] * e[1] + e[2] * e[2])], i * 7); }
  const f = (x, y, z) => {
    let best = 1e9, bi = 0, bt = 0; for (let i = 0, o = 0; i < N; i++, o += 7) { const px = x - S[o], py = y - S[o + 1], pz = z - S[o + 2]; let t = (px * S[o + 3] + py * S[o + 4] + pz * S[o + 5]) * S[o + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = px - S[o + 3] * t, dy = py - S[o + 4] * t, dz = pz - S[o + 5] * t, d = dx * dx + dy * dy + dz * dz; if (d < best) { best = d; bi = i; bt = t; } }
    f.t = (bi + bt) / N; const e0 = bi === 0 && bt <= 0, e1 = bi === N - 1 && bt >= 1; if (best > (thick * 3 + .1) ** 2) return Math.sqrt(best) - thick; // far off, a rough answer will do
    const a = L[bi], b = L[bi + 1], v = 1 - bt, qx = x - a[0] * v - b[0] * bt, qy = y - a[1] * v - b[1] * bt, qz = z - a[2] * v - b[2] * bt, ra = a[3] * v + b[3] * bt, rb = a[4] * v + b[4] * bt; let tx = a[5] * v + b[5] * bt, ty = a[6] * v + b[6] * bt, tz = a[7] * v + b[7] * bt; const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    const ux = a[8] * v + b[8] * bt, uy = a[9] * v + b[9] * bt, uz = a[10] * v + b[10] * bt, u = qx * ux + qy * uy + qz * uz, w = qx * (ty * uz - tz * uy) + qy * (tz * ux - tx * uz) + qz * (tx * uy - ty * ux), c = qx * tx + qy * ty + qz * tz, e = e0 ? ends[0] : e1 ? ends[1] : 0; if (!e) return cut(sec(u, w, ra, rb), x, y, z);
    const rc = Math.min(ra, rb) * e, A = u / ra, B = w / rb, D = c / rc, k = Math.sqrt(A * A + B * B + D * D), g = Math.hypot(A / ra, B / rb, D / rc); return k < 1e-6 ? -rc : k * (k - 1) / g;
  };
  // Straight ends: the limb is cut by a plane, softly.
  const E = [[L[0], -1, ends[0]], [L[N], 1, ends[1]]].filter((e) => !e[2]), cut = (d, x, y, z) => { for (const [a, s] of E) { const h = ((x - a[0]) * a[5] + (y - a[1]) * a[6] + (z - a[2]) * a[7]) * s; if (h > -.12) d = smax(d, h, round); } return d; };
  f.t = 0; return f;
}
export const melt = (k, ...F) => (x, y, z) => { let d = F[0](x, y, z); for (let i = 1; i < F.length; i++) d = smin(d, F[i](x, y, z), k); return d; };
export const cutOut = (a, b, k) => (x, y, z) => smax(a(x, y, z), -b(x, y, z), k);
// ───────────────────────── skin over a field ─────────────────────────
/** One vertex in every cell the surface runs through (surface nets), drawn on to the surface and evened out. */
function net(f, box, h, twin) {
  const [, y0, z0] = box, nx = Math.ceil((box[3] - box[0]) / h) + 1, x0 = twin ? -(nx - 1) / 2 * h : box[0], half = twin ? Math.ceil(nx / 2) : nx, ny = Math.ceil((box[4] - y0) / h) + 1, nz = Math.ceil((box[5] - z0) / h) + 1, S = new Float32Array(nx * ny * nz), id = (i, j, k) => (j * nz + k) * nx + i, B = 5;
  // Blocks that lie well inside or outside are filled without looking closer.
  for (let j = 0; j < ny; j += B) for (let k = 0; k < nz; k += B) for (let i = 0; i < half; i += B) {
    const d = f(x0 + (i + B / 2) * h, y0 + (j + B / 2) * h, z0 + (k + B / 2) * h), far = Math.abs(d) > B * h * 1.7;
    for (let b = j; b < Math.min(j + B, ny); b++) for (let c = k; c < Math.min(k + B, nz); c++) for (let a = i; a < Math.min(i + B, half); a++) { const v = far ? d : f(x0 + a * h, y0 + b * h, z0 + c * h); S[id(a, b, c)] = v; if (twin) S[id(nx - 1 - a, b, c)] = v; }
  }
  const at = new Int32Array(nx * ny * nz).fill(-1), V = [], T = [], c8 = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], e12 = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], v8 = new Float64Array(8);
  for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) for (let i = 0; i < nx - 1; i++) {
    let neg = 0; for (let q = 0; q < 8; q++) { v8[q] = S[id(i + c8[q][0], j + c8[q][1], k + c8[q][2])]; if (v8[q] < 0) neg++; } if (!neg || neg === 8) continue;
    let x = 0, y = 0, z = 0, n = 0; for (const [a, b] of e12) { if (v8[a] < 0 === v8[b] < 0) continue; const t = v8[a] / (v8[a] - v8[b]), A = c8[a], C = c8[b]; x += lerp(A[0], C[0], t); y += lerp(A[1], C[1], t); z += lerp(A[2], C[2], t); n++; }
    at[id(i, j, k)] = V.length / 3; V.push(x0 + (i + x / n) * h, y0 + (j + y / n) * h, z0 + (k + z / n) * h);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) T.push(a, c, b, a, d, c); else T.push(a, b, c, a, c, d); };
  for (let j = 1; j < ny - 1; j++) for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) {
    const s = S[id(i, j, k)] < 0;
    if (s !== S[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], !s);
    if (s !== S[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], !s);
    if (s !== S[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], !s);
  }
  return { V, T };
}
/** Draws vertex i of V on to the surface, by the slope of the field there. */
function settle(f, V, i, e, most) { const x = V[i], y = V[i + 1], z = V[i + 2], d = f(x, y, z); if (Math.abs(d) < 1e-6) return; const a = (f(x + e, y, z) - d) / e, b = (f(x, y + e, z) - d) / e, c = (f(x, y, z + e) - d) / e, l = a * a + b * b + c * c; if (l < 1e-6) return; const k = clamp(d / l, -most, most); V[i] -= a * k; V[i + 1] -= b * k; V[i + 2] -= c * k; }
function even(f, V, T, h, rounds) {
  const n = V.length / 3, S = new Float64Array(n * 3), C = new Uint16Array(n);
  for (let r = 0; r <= rounds; r++) {
    for (let i = 0; i < V.length; i += 3) settle(f, V, i, h * .1, h); if (r === rounds) { for (let i = 0; i < V.length; i += 3) settle(f, V, i, h * .05, h); break; }
    S.fill(0); C.fill(0); for (let t = 0; t < T.length; t += 3) for (let q = 0; q < 3; q++) { const a = T[t + q], b = T[t + (q + 1) % 3]; for (let k = 0; k < 3; k++) { S[a * 3 + k] += V[b * 3 + k]; S[b * 3 + k] += V[a * 3 + k]; } C[a]++; C[b]++; }
    for (let i = 0; i < n; i++) if (C[i]) for (let k = 0; k < 3; k++) V[i * 3 + k] = lerp(V[i * 3 + k], S[i * 3 + k] / C[i], .55);
  }
}

/** Fewer triangles where the form is flat, all of them where it turns (quadric edge collapse). lock(i) = vertices that must stay. */
function thin(V, T, target, lock) {
  const n = V.length / 3, Q = new Float64Array(n * 10), dead = new Uint8Array(T.length / 3), of = Array.from({ length: n }, () => []), P = (i, k) => V[i * 3 + k];
  const normal = (a, b, c) => { const e = [P(b, 0) - P(a, 0), P(b, 1) - P(a, 1), P(b, 2) - P(a, 2)], g = [P(c, 0) - P(a, 0), P(c, 1) - P(a, 1), P(c, 2) - P(a, 2)]; return cross(e, g); };
  for (let t = 0; t < T.length; t += 3) { const N = normal(T[t], T[t + 1], T[t + 2]), l = Math.hypot(...N) || 1e-12, a = N[0] / l, b = N[1] / l, c = N[2] / l, d = -(a * P(T[t], 0) + b * P(T[t], 1) + c * P(T[t], 2)), q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d]; for (let k = 0; k < 3; k++) { of[T[t + k]].push(t / 3); for (let r = 0; r < 10; r++) Q[T[t + k] * 10 + r] += q[r] * l; } }
  const cost = (i, j) => { let e = 0; const x = P(j, 0), y = P(j, 1), z = P(j, 2), q = (r) => Q[i * 10 + r] + Q[j * 10 + r]; e = q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9); const l = (P(i, 0) - x) ** 2 + (P(i, 1) - y) ** 2 + (P(i, 2) - z) ** 2; return Math.max(e, 0) + l * l * 2e-3; }; // i moves on to j; long edges cost a little, so that the net stays even
  // The cheapest edge first: a heap of numbers that point into the list of edges.
  const ver = new Uint32Array(n), C = [], E = [], H = [], before = (a, b) => C[a] < C[b], push = (c, i, j) => { const e = C.length; C.push(c); E.push(i, j, ver[i], ver[j]); let k = H.length; H.push(e); while (k) { const p = (k - 1) >> 1; if (!before(e, H[p])) break; H[k] = H[p]; k = p; } H[k] = e; };
  const pop = () => { const top = H[0], e = H.pop(), m = H.length; if (m) { let k = 0; for (;;) { let a = 2 * k + 1; if (a >= m) break; if (a + 1 < m && before(H[a + 1], H[a])) a++; if (!before(H[a], e)) break; H[k] = H[a]; k = a; } H[k] = e; } return top; };
  const edge = (i, j) => { const a = lock[i] ? 1e9 : cost(i, j), b = lock[j] ? 1e9 : cost(j, i); if (Math.min(a, b) > 1e8) return; if (a <= b) push(a, i, j); else push(b, j, i); };
  for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) { const a = T[t + k], b = T[t + (k + 1) % 3]; if (a < b) edge(a, b); }
  let left = T.length / 3;
  while (left > target && H.length) {
    const o = pop() * 4, i = E[o], j = E[o + 1], vi = E[o + 2], vj = E[o + 3]; if (ver[i] !== vi || ver[j] !== vj || vi === 0xffffffff) continue;
    const near = new Set(); for (const t of of[i]) if (!dead[t]) for (let k = 0; k < 3; k++) near.add(T[t * 3 + k]); let shared = 0; const both = new Set(); for (const t of of[j]) if (!dead[t]) for (let k = 0; k < 3; k++) { const v = T[t * 3 + k]; if (v !== i && v !== j && near.has(v)) both.add(v); } shared = both.size; if (shared !== 2) continue;
    let ok = true; for (const t of of[i]) { if (dead[t]) continue; const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2]; if (a === j || b === j || c === j) continue; const N = normal(a, b, c), M = normal(a === i ? j : a, b === i ? j : b, c === i ? j : c), l = Math.hypot(...N) * Math.hypot(...M); if (N[0] * M[0] + N[1] * M[1] + N[2] * M[2] < .5 * l || l < 1e-18) { ok = false; break; } } if (!ok) continue;
    for (const t of of[i]) { if (dead[t]) continue; const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2]; if (a === j || b === j || c === j) { dead[t] = 1; left--; continue; } for (let k = 0; k < 3; k++) if (T[t * 3 + k] === i) T[t * 3 + k] = j; of[j].push(t); }
    for (let r = 0; r < 10; r++) Q[j * 10 + r] += Q[i * 10 + r]; ver[i] = 0xffffffff; ver[j]++; of[i] = []; of[j] = of[j].filter((t) => !dead[t]);
    const round = new Set(); for (const t of of[j]) for (let k = 0; k < 3; k++) if (T[t * 3 + k] !== j) round.add(T[t * 3 + k]); for (const v of round) edge(v, j);
  }
  const map = new Int32Array(n).fill(-1), V2 = [], T2 = [], from = []; for (let t = 0; t < dead.length; t++) if (!dead[t]) for (let k = 0; k < 3; k++) { const v = T[t * 3 + k]; if (map[v] < 0) { map[v] = V2.length / 3; V2.push(P(v, 0), P(v, 1), P(v, 2)); from.push(v); } T2.push(map[v]); }
  return { V: V2, T: T2, from, dead };
}

/** A smooth mesh over a field. */
export function skinOf({ f, box, cell = .012, ease = 2, twin = true }) { const { V, T } = net(f, box, cell, twin); if (!T.length) throw new Error('an empty form'); even(f, V, T, cell, ease); return { V, T }; }
/** The same mesh with fewer triangles; keep(i) = vertices that must stay. */
export function thinned({ V, T }, target, keep = null) { const n = V.length / 3, lock = new Uint8Array(n); if (keep) for (let i = 0; i < n; i++) lock[i] = keep(i) ? 1 : 0; const R = thin(V, T.slice(), target, lock); return { V: R.V, T: R.T }; }
/** Directions of the surface, from its triangles. */
export function normals(V, T) {
  const N = new Float32Array(V.length); for (let t = 0; t < T.length; t += 3) { const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; } }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N;
}
/** Soft contact shade: 1 = open to the sky, lower = in a fold, under an arm, behind a collar. */
export function shade({ V, T }, all, k = .72, reach = 1) {
  const N = normals(V, T), n = V.length / 3, A = new Float32Array(n); for (let i = 0; i < n; i++) { let o = 0, w = .5; for (let s = 1; s <= 5; s++) { const h = .010 * reach * s ** 1.45; o += w * Math.max(0, h - all(V[i * 3] + N[i * 3] * h, V[i * 3 + 1] + N[i * 3 + 1] * h, V[i * 3 + 2] + N[i * 3 + 2] * h)) / h; w *= .72; } A[i] = 1 - clamp(o / 1.45) * k; }
  return A;
}
