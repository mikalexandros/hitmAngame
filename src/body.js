// BODIES. Every skeleton knows how thick its owner is, so an arm can be told to stay out of the coat, the lap, the table and the wall.
//
//   rig = new Rig(person)            capsules and a barrel, measured on the far model of that person
//   rig.settle(data, clips)          once, while baking: no forearm or hand passes through its own body in any frame of any clip. Clips with
//                                    touch: true | 'l' | 'r' are left alone on that side, because they want the contact.
//   rig.pose(P, at, ...)             live: one skeleton in P (12 numbers per bone, rows of a 3x4 matrix that carries the modelled body to the posed one)
//   rig.look / point / reach / keep  live: bend that skeleton. All of them work in the person's own space (feet at 0, facing +z).
// Nothing here allocates while the game runs.
import * as THREE from 'three';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const TOUCHY = /pocket|fold|cuff|hug|cross|bound|tied/i; // clips from before the flag existed
const SAMPLES = [[0, 0], [.34, 0], [.68, 0], [1, 0], [1, .5], [1, 1]]; // [along the forearm, along the hand]

// ── small matrix work on flat arrays: bone i of P starts at i * 12 ──
const joint = (P, i, p, o) => { const k = i * 12; for (let r = 0; r < 3; r++) o[r] = P[k + r * 4] * p[0] + P[k + r * 4 + 1] * p[1] + P[k + r * 4 + 2] * p[2] + P[k + r * 4 + 3]; return o; };
const R9 = new Float64Array(9), T9 = new Float64Array(12);
/** Rotation that takes direction a to direction b the short way. False when there is nothing to do. */
function between(a, b, R = R9) {
  const la = Math.hypot(a[0], a[1], a[2]), lb = Math.hypot(b[0], b[1], b[2]); if (la < 1e-6 || lb < 1e-6) return false;
  const ax = a[0] / la, ay = a[1] / la, az = a[2] / la, bx = b[0] / lb, by = b[1] / lb, bz = b[2] / lb, c = ax * bx + ay * by + az * bz; if (c > .9999999 || c < -.995) return false;
  const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, k = 1 / (1 + c);
  R[0] = c + x * x * k; R[1] = x * y * k - z; R[2] = x * z * k + y; R[3] = y * x * k + z; R[4] = c + y * y * k; R[5] = y * z * k - x; R[6] = z * x * k - y; R[7] = z * y * k + x; R[8] = c + z * z * k; return true;
}
const quat9 = (q, R = R9) => { const { x, y, z, w } = q; R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w); R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w); R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y); return R; };
/** Turn bone i (as posed) by R about the point p. */
function spin(P, i, R, p) {
  const k = i * 12; for (let q = 0; q < 12; q++) T9[q] = P[k + q];
  for (let c = 0; c < 4; c++) { const x = T9[c] - (c === 3 ? p[0] : 0), y = T9[4 + c] - (c === 3 ? p[1] : 0), z = T9[8 + c] - (c === 3 ? p[2] : 0); for (let r = 0; r < 3; r++) P[k + r * 4 + c] = R[r * 3] * x + R[r * 3 + 1] * y + R[r * 3 + 2] * z + (c === 3 ? p[r] : 0); }
}

const S = [0, 0, 0], E0 = [0, 0, 0], W0 = [0, 0, 0], H0 = [0, 0, 0], E1 = [0, 0, 0], W1 = [0, 0, 0], pt = [0, 0, 0], a3 = [0, 0, 0], b3 = [0, 0, 0], c3 = [0, 0, 0], d3 = [0, 0, 0], q3 = [0, 0, 0];
const _m4 = new THREE.Matrix4(), _n4 = new THREE.Matrix4(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

/** Keeps the arm's lengths: the wrist within reach, the elbow on its circle as close as possible to where it wanted to be. */
function fold(Sh, El, Wr, A, B) {
  let x = Wr[0] - Sh[0], y = Wr[1] - Sh[1], z = Wr[2] - Sh[2]; const l = Math.hypot(x, y, z) || 1e-5, d = clamp(l, Math.abs(A - B) + .04, (A + B) * .9985); x /= l; y /= l; z /= l;
  Wr[0] = Sh[0] + x * d; Wr[1] = Sh[1] + y * d; Wr[2] = Sh[2] + z * d;
  const c = (A * A + d * d - B * B) / (2 * d), h = Math.sqrt(Math.max(0, A * A - c * c)), bx = Sh[0] + x * c, by = Sh[1] + y * c, bz = Sh[2] + z * c;
  let ex = El[0] - bx, ey = El[1] - by, ez = El[2] - bz, k = ex * x + ey * y + ez * z; ex -= x * k; ey -= y * k; ez -= z * k; let e = Math.hypot(ex, ey, ez);
  if (e < 1e-4) { ex = x * y; ey = y * y - 1; ez = z * y; e = Math.hypot(ex, ey, ez) || 1; } // straight arm: let the elbow hang
  El[0] = bx + ex / e * h; El[1] = by + ey / e * h; El[2] = bz + ez / e * h;
}

export class Rig {
  constructor(person) {
    const B = this.bones = person.bones, I = this.index = Object.fromEntries(B.map((b, i) => [b.name, i])); this.n = B.length;
    this.under = B.map((_, i) => B.map((__, j) => j).filter((j) => { for (let q = j; q != null && q >= 0; q = B[q].parent == null ? -1 : I[B[q].parent]) if (q === i) return true; return false; })); // everything that hangs on a bone, itself included
    this.ok = ['root', 'spine', 'chest', 'head', 'lUpperArm', 'lForeArm', 'lHand', 'rUpperArm', 'rForeArm', 'rHand'].every((k) => k in I);
    if (this.ok) try { this.measure(person.build(1).geometry()); } catch (e) { console.error(e); this.ok = false; }
  }

  // ───────────────────────── measuring ─────────────────────────
  measure(g) {
    const I = this.index, B = this.bones, V = g.attributes.position.array, K = g.attributes.aSkin?.array; if (!K) { this.ok = false; return; }
    const by = B.map(() => []); for (let v = 0, k = 0; v < V.length; v += 3, k += 4) by[K[k + 2] >= K[k + 3] ? K[k] : K[k + 1]]?.push([V[v], V[v + 1], V[v + 2]]);
    const pos = (n) => B[I[n]].pos, off = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = clamp(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1)); return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t); };
    const pick = (L, q, none) => { if (!L.length) return none; L.sort((a, b) => a - b); return L[Math.min(L.length - 1, Math.floor(L.length * q))]; };
    const cap = (n, a, b, none, q = .72) => ({ i: I[n], a, b, r: clamp(pick(by[I[n]].map((p) => off(p, a, b)), q, none), none * .5, none * 1.7) });
    const top = pos('lUpperArm')[1], hip = (I.lThigh != null ? pos('lThigh')[1] : pos('root')[1]);
    this.size = top / 1.44;
    // The trunk is wider than deep: outline by height, measured at every 5 cm, filled in where the far model has no ring.
    const lo = hip - .10, hi = top - .05, N = 14, rows = Array.from({ length: N }, () => null), trunk = ['root', 'spine', 'chest', 'lClav', 'rClav', ...B.map((b) => b.name).filter((n) => /^coat/.test(n))];
    for (const n of trunk) if (I[n] != null) for (const p of by[I[n]]) { const k = Math.round((p[1] - lo) / (hi - lo) * (N - 1)); if (k < 0 || k >= N) continue; const r = rows[k] ||= [0, -9, 9]; r[0] = Math.max(r[0], Math.abs(p[0])); r[1] = Math.max(r[1], p[2]); r[2] = Math.min(r[2], p[2]); }
    const full = rows.map((r, k) => { if (r && r[0] > .05 && r[1] > r[2]) return r; let a = k, b = k; const good = (q) => rows[q] && rows[q][0] > .05 && rows[q][1] > rows[q][2]; while (a >= 0 && !good(a)) a--; while (b < N && !good(b)) b++; if (a < 0 && b >= N) return [.17, .12, -.13]; if (a < 0) return rows[b]; if (b >= N) return rows[a]; return rows[a].map((x, q) => lerp(x, rows[b][q], (k - a) / (b - a))); });
    const room = Math.abs(pos('lUpperArm')[0]) + .02; for (const r of full) r[0] = Math.min(r[0], room);
    this.barrel = { lo, hi, N, rows: full, yRoot: (pos('root')[1] + pos('spine')[1]) / 2, yChest: (pos('spine')[1] + pos('chest')[1]) / 2 };
    const headTop = by[I.head].reduce((m, p) => Math.max(m, p[1]), pos('head')[1] + .15), hr = clamp(pick(by[I.head].map((p) => Math.abs(p[0])), .85, .075), .06, .10);
    this.solid = [{ i: I.head, a: [0, pos('head')[1] + .02, .012], b: [0, Math.max(headTop - hr, pos('head')[1] + .03), .006], r: hr, soft: .022 }];
    for (const s of ['l', 'r']) if (I[s + 'Thigh'] != null && I[s + 'Shin'] != null) this.solid.push({ ...cap(s + 'Thigh', pos(s + 'Thigh'), pos(s + 'Shin'), .082), soft: .004 });
    for (const b of B) if (/^coat/.test(b.name)) { // a panel of the skirt: a soft ridge just inside the cloth
      const L = by[I[b.name]].filter((p) => p[1] < b.pos[1] - .02); if (!L.length) continue; const low = Math.min(...L.map((p) => p[1])), H = L.filter((p) => p[1] < low + .06), m = [0, 1, 2].map((q) => H.reduce((t, p) => t + p[q], 0) / H.length), r = .055, d = Math.hypot(b.pos[0], b.pos[2]) || 1, e = Math.hypot(m[0], m[2]) || 1;
      this.solid.push({ i: I[b.name], a: [b.pos[0] * (1 - r / d), b.pos[1], b.pos[2] * (1 - r / d)], b: [m[0] * (1 - r / e), m[1], m[2] * (1 - r / e)], r, soft: .004 });
    }
    this.arm = {};
    for (const [p, s] of [['l', 1], ['r', -1]]) {
      const Sh = pos(p + 'UpperArm'), El = pos(p + 'ForeArm'), Wr = pos(p + 'Hand'), hand = [...by[I[p + 'Hand']]]; for (const b of B) if (new RegExp(`^${p}(Index|Mid|Ring|Little|Thumb)`).test(b.name)) hand.push(...by[I[b.name]]);
      let end = [Wr[0], Wr[1] - .15 * this.size, Wr[2]], far = 0; for (const v of hand) { const d = Math.hypot(v[0] - Wr[0], v[1] - Wr[1], v[2] - Wr[2]); if (d > far && d < .24) { far = d; end = v; } }
      if (far > .08) { const c = [0, 0, 0]; let n = 0; for (const v of hand) if (Math.hypot(v[0] - Wr[0], v[1] - Wr[1], v[2] - Wr[2]) > far * .82) { c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; n++; } end = c.map((x) => x / n); }
      const up = cap(p + 'UpperArm', Sh, El, .052), fore = cap(p + 'ForeArm', El, Wr, .042), has = (n) => (I[p + n] != null ? I[p + n] : -1);
      this.arm[p] = { s, up, fore, hand: I[p + 'Hand'], Sh, El, Wr, end, A: Math.hypot(El[0] - Sh[0], El[1] - Sh[1], El[2] - Sh[2]), B: Math.hypot(Wr[0] - El[0], Wr[1] - El[1], Wr[2] - El[2]), reach: Math.hypot(end[0] - Wr[0], end[1] - Wr[1], end[2] - Wr[2]), r: [up.r * .9, fore.r, lerp(fore.r, .026, .6), .030, .026, .016],
        index: [has('Index1'), has('Index2'), has('Index3')].filter((k) => k >= 0), curl: ['Mid', 'Ring', 'Little'].map((f) => [has(f + '1'), has(f + '2'), has(f + '3')].filter((k) => k >= 0)).filter((L) => L.length), thumb: has('Thumb') };
    }
  }

  // ───────────────────────── contact ─────────────────────────
  /** Moves pt out of whatever part of the own body it is in; r is its own thickness. free = how much overlap is allowed. */
  _body(P, r, p, forearm, free) {
    const b = this.barrel, I = this.index; let moved = 0;
    for (const n of BARREL) {
      const k = I[n] * 12, x = pt[0] - P[k + 3], y = pt[1] - P[k + 7], z = pt[2] - P[k + 11], X = P[k] * x + P[k + 4] * y + P[k + 8] * z, Y = P[k + 1] * x + P[k + 5] * y + P[k + 9] * z, Z = P[k + 2] * x + P[k + 6] * y + P[k + 10] * z;
      if (n === 'chest' ? Y < b.yChest : n === 'spine' ? Y < b.yRoot || Y >= b.yChest + .03 : Y >= b.yRoot + .03) continue; if (Y < b.lo - .02 || Y > b.hi + .16) continue;
      const f = clamp((Y - b.lo) / (b.hi - b.lo)) * (b.N - 1), j = Math.min(b.N - 2, Math.floor(f)), u = f - j, A = b.rows[j], C = b.rows[j + 1], over = clamp((Y - b.hi) / .14), hx = lerp(lerp(A[0], C[0], u), .06, over), zf = lerp(lerp(A[1], C[1], u), .055, over), zb = lerp(lerp(A[2], C[2], u), -.075, over);
      const hz = (zf - zb) / 2, dz = Z - (zf + zb) / 2, q = Math.hypot(X / hx, dz / hz); let gx = X / (hx * hx), gz = dz / (hz * hz), g = Math.hypot(gx, gz); if (g < 1e-5) { gx = 0; gz = 1; g = 1 / hz; }
      const d = q < .05 ? -Math.min(hx, hz) : q * (q - 1) / g, in_ = r - free - d; if (in_ <= 0) break; const l = Math.hypot(gx, gz); gx *= in_ / l; gz *= in_ / l;
      pt[0] += P[k] * gx + P[k + 2] * gz; pt[1] += P[k + 4] * gx + P[k + 6] * gz; pt[2] += P[k + 8] * gx + P[k + 10] * gz; moved += in_; break;
    }
    for (const c of this.solid) moved += this._cap(P, c.i, c.a, c.b, c.r - c.soft, r - free);
    if (forearm) { const o = this.arm[p === 'l' ? 'r' : 'l']; moved += this._cap(P, o.fore.i, o.fore.a, o.fore.b, o.fore.r, r - free) + this._cap(P, o.up.i, o.up.a, o.up.b, o.up.r, r - free); }
    return moved;
  }
  _cap(P, i, a, b, R, r) { joint(P, i, a, a3); joint(P, i, b, b3); return pushCap(a3, b3, R + r); }

  /** One arm, solved. own: 0 leaves its own body alone. more(pt, r) may push pt out of other things (tables, walls). Returns how far something had to move. */
  arm1(P, p, own, more, free = .012) {
    const A = this.arm[p]; let total = 0;
    for (let pass = 0; pass < 3; pass++) {
      joint(P, A.up.i, A.Sh, S); joint(P, A.fore.i, A.El, E0); joint(P, A.hand, A.Wr, W0); joint(P, A.hand, A.end, H0); for (let q = 0; q < 3; q++) { E1[q] = E0[q]; W1[q] = W0[q]; H0[q] -= W0[q]; }
      let any = 0;
      for (let it = 0; it < 4; it++) {
        let hit = 0;
        for (let k = 0; k < 6; k++) {
          const t = SAMPLES[k][0], e = SAMPLES[k][1]; for (let q = 0; q < 3; q++) c3[q] = pt[q] = E1[q] + (W1[q] - E1[q]) * t + H0[q] * e;
          let m = 0; if (own) m += this._body(P, A.r[k], p, k === 1 || k === 2, free); if (more) m += more(pt, A.r[k]); if (m < 1e-4) continue; hit += m;
          const w = 1 / ((1 - t) * (1 - t) + t * t); for (let q = 0; q < 3; q++) { const d = clamp(pt[q] - c3[q], -.12, .12) * w; E1[q] += d * (1 - t); W1[q] += d * t; }
          fold(S, E1, W1, A.A, A.B);
        }
        any += hit; if (hit < .002) break;
      }
      if (any < .002) break; total += any; this.set(P, p, E1, W1);
    }
    return total;
  }
  /** Puts elbow and wrist there (already folded). The hand turns along with the forearm. */
  set(P, p, El, Wr) {
    const A = this.arm[p]; joint(P, A.up.i, A.Sh, S); joint(P, A.fore.i, A.El, a3);
    for (let q = 0; q < 3; q++) { b3[q] = a3[q] - S[q]; d3[q] = El[q] - S[q]; } if (between(b3, d3)) for (const i of this.under[A.up.i]) spin(P, i, R9, S);
    joint(P, A.fore.i, A.El, a3); joint(P, A.hand, A.Wr, q3); for (let q = 0; q < 3; q++) { b3[q] = q3[q] - a3[q]; d3[q] = Wr[q] - a3[q]; } if (between(b3, d3)) for (const i of this.under[A.fore.i]) spin(P, i, R9, a3);
  }

  // ───────────────────────── while baking ─────────────────────────
  settle(data, clips, source) {
    if (!this.ok) return; const n = this.n * 12;
    for (const [name, c] of Object.entries(clips)) {
      const t = c.touch = source[name].touch ?? TOUCHY.test(name); if (t === true) continue; const F = c.frames, base = c.start * n;
      for (const p of ['l', 'r']) {
        if (t === p) continue; const A = this.arm[p], D = new Float32Array(F * 6), P = new Float32Array(n); let worst = 0;
        for (let f = 0; f < F; f++) {
          P.set(data.subarray(base + f * n, base + f * n + n)); joint(P, A.fore.i, A.El, E0); joint(P, A.hand, A.Wr, W0); const e = [...E0], w = [...W0]; if (this.arm1(P, p, 1, null) < .002) continue;
          joint(P, A.fore.i, A.El, E0); joint(P, A.hand, A.Wr, W0); for (let q = 0; q < 3; q++) { D[f * 6 + q] = E0[q] - e[q]; D[f * 6 + 3 + q] = W0[q] - w[q]; } worst = Math.max(worst, Math.hypot(...D.subarray(f * 6, f * 6 + 3)), Math.hypot(...D.subarray(f * 6 + 3, f * 6 + 6)));
        }
        if (worst < .002) continue;
        // The way out is eased in and out over the neighbouring frames, so nothing twitches; what little then remains is pushed out once more.
        let G = D; for (let s = 0; s < 3; s++) { const N = new Float32Array(F * 6); for (let f = 0; f < F; f++) { const a = c.once ? Math.max(0, f - 1) : (f + F - 1) % F, b = c.once ? Math.min(F - 1, f + 1) : (f + 1) % F; for (let q = 0; q < 6; q++) N[f * 6 + q] = .27 * G[a * 6 + q] + .46 * G[f * 6 + q] + .27 * G[b * 6 + q]; } G = N; }
        for (let f = 0; f < F; f++) {
          let any = 0; for (let q = 0; q < 6; q++) any += Math.abs(G[f * 6 + q]); if (any < .0006) continue; const at = base + f * n; P.set(data.subarray(at, at + n));
          joint(P, A.up.i, A.Sh, S); joint(P, A.fore.i, A.El, E1); joint(P, A.hand, A.Wr, W1); for (let q = 0; q < 3; q++) { E1[q] += G[f * 6 + q]; W1[q] += G[f * 6 + 3 + q]; } fold(S, E1, W1, A.A, A.B); this.set(P, p, E1, W1); this.arm1(P, p, 1, null, .018); data.set(P, at);
        }
      }
    }
  }

  // ───────────────────────── live ─────────────────────────
  /** P = the pose the graphics card would show for these rows: a = [row, row, blend, weight of b], b likewise. root (optional) = [x, z, sin, cos], where b stands seen from a. */
  pose(P, data, a, ai, b, bi, root) {
    const n = this.n * 12, r0 = a[ai] * n, r1 = a[ai + 1] * n, f = a[ai + 2], k = a[ai + 3]; for (let i = 0; i < n; i++) P[i] = data[r0 + i] * (1 - f) + data[r1 + i] * f;
    if (!(k > .001) || !b) return P; const s0 = b[bi] * n, s1 = b[bi + 1] * n, g = b[bi + 2];
    if (!root) { for (let i = 0; i < n; i++) P[i] += (data[s0 + i] * (1 - g) + data[s1 + i] * g - P[i]) * k; return P; }
    for (let i = 0; i < n; i += 12) for (let c = 0; c < 4; c++) {
      const v = (o) => data[s0 + i + o + c] * (1 - g) + data[s1 + i + o + c] * g, x = v(0), y = v(4), z = v(8), e = c === 3 ? 1 : 0, X = root[3] * x + root[2] * z + root[0] * e, Z = -root[2] * x + root[3] * z + root[1] * e;
      P[i + c] += (X - P[i + c]) * k; P[i + 4 + c] += (y - P[i + 4 + c]) * k; P[i + 8 + c] += (Z - P[i + 8 + c]) * k;
    } return P;
  }
  /** Which way the face looks: [turn, up], in radians. */
  facing(P, o) { const k = this.index.head * 12, x = P[k + 2], y = P[k + 6], z = P[k + 10]; o[0] = Math.atan2(x, z); o[1] = Math.asin(clamp(y / (Math.hypot(x, y, z) || 1), -1, 1)); return o; }
  /** Turns chest, neck and head so that the face looks along [turn, up], as far as a neck goes. k = how much of the way. */
  look(P, turn, up, k = 1, trunk = .10) {
    if (!(k > .004) || !this.ok) return; const I = this.index, F = b3, ck = I.chest * 12, front = Math.atan2(P[ck + 2], P[ck + 10]);
    const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)), to = front + clamp(wrap(turn - front), -1.25, 1.25), tilt = clamp(up, -.75, .60);
    this.facing(P, F); const y0 = F[0] + wrap(to - F[0]) * k, p0 = F[1] + (tilt - F[1]) * k;
    for (const n of CHAIN) {
      const share = n === 'chest' ? trunk : n === 'neck' ? .45 : 1; if (I[n] == null || !share) continue; this.facing(P, F); const ya = F[0], pa = F[1], yb = ya + wrap(y0 - ya) * share, pb = pa + (p0 - pa) * share;
      _q0.setFromEuler(_e.set(-pb, yb, 0, 'YXZ')); _q1.setFromEuler(_e.set(-pa, ya, 0, 'YXZ')).invert(); quat9(_q0.multiply(_q1)); joint(P, I[n], this.bones[I[n]].pos, a3); for (const i of this.under[I[n]]) spin(P, i, R9, a3);
    }
  }
  /** Turns hand p so that its fingers run along `along` and the palm faces `palm`; k of the way. */
  turnHand(P, p, along, palm, k, index = false) {
    const A = this.arm[p], o = A.hand * 12; _y.set(-along[0], -along[1], -along[2]).normalize(); _x.set(-palm[0] * A.s, -palm[1] * A.s, -palm[2] * A.s); _x.addScaledVector(_y, -_x.dot(_y)); if (_x.lengthSq() < 1e-5) return; _x.normalize(); _z.crossVectors(_x, _y);
    _m4.makeBasis(_x, _y, _z); _q1.setFromRotationMatrix(_m4)
      .multiply(index ? A.restI ||= this._rest(this.bones[A.index[0]].pos, this.bones[A.index[1]].pos) : A.rest ||= this._rest(A.Wr, A.end)); // the modelled hand hangs a little turned; that is taken out first
    _n4.set(P[o], P[o + 1], P[o + 2], 0, P[o + 4], P[o + 5], P[o + 6], 0, P[o + 8], P[o + 9], P[o + 10], 0, 0, 0, 0, 1); _q0.setFromRotationMatrix(_n4).normalize(); _q1.multiply(_qi.copy(_q0).invert()); // from now to wanted
    _q0.identity().slerp(_q1, k); quat9(_q0); joint(P, A.hand, A.Wr, a3); for (const i of this.under[A.hand]) spin(P, i, R9, a3);
  }
  _rest(a, b) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); return new THREE.Quaternion().setFromUnitVectors(d, new THREE.Vector3(0, -1, 0)); }
  /** Arm, hand and index finger in one line with T (a point in the person's own space). k eases it in. bend = 0 stretched .. 1 close to the body. */
  point(P, p, T, k, bend = .12) {
    if (!(k > .004) || !this.ok) return; const A = this.arm[p]; joint(P, A.up.i, A.Sh, S); joint(P, A.fore.i, A.El, E1); joint(P, A.hand, A.Wr, W1);
    let x = T[0] - S[0], y = T[1] - S[1], z = T[2] - S[2]; const d = Math.hypot(x, y, z) || 1; x /= d; y /= d; z /= d; const L = Math.max(.14, Math.min((A.A + A.B) * (1 - .22 * bend), d - A.reach - .07));
    for (let q = 0; q < 3; q++) W1[q] = lerp(W1[q], S[q] + [x, y, z][q] * L, k); const hang = [A.s * .16, -.30, -.10]; for (let q = 0; q < 3; q++) E1[q] = lerp(E1[q], S[q] + [x, y, z][q] * L * .5 + hang[q], k);
    fold(S, E1, W1, A.A, A.B); this.set(P, p, E1, W1);
    for (let it = 0; it < 2; it++) { // twice, because turning the hand moves the knuckle the line starts from
      const i = A.index.length ? A.index[0] : A.hand; joint(P, i, A.index.length ? this.bones[i].pos : A.Wr, q3); for (let q = 0; q < 3; q++) d3[q] = T[q] - q3[q]; c3[0] = -A.s * .55; c3[1] = -.80; c3[2] = 0; this.turnHand(P, p, [d3[0], d3[1], d3[2]], [c3[0], c3[1], c3[2]], k, A.index.length > 1);
    }
    this.fingers(P, p, k);
  }
  /** Index straight, the others closed, thumb over them. Only for hands with finger bones. */
  fingers(P, p, k) {
    const A = this.arm[p], h = A.hand * 12; if (!A.index.length) return;
    const lay = (i, angles) => { // bone i = the hand, then turned about its own joints
      for (let q = 0; q < 12; q++) T12[q] = P[h + q]; for (const [j, c] of angles) { const s = Math.sin(-c * A.s), C = Math.cos(c), o = this.bones[j].pos; for (let r = 0; r < 3; r++) { const a = T12[r * 4], b = T12[r * 4 + 1], t = T12[r * 4 + 3] + a * o[0] + b * o[1]; T12[r * 4] = a * C + b * s; T12[r * 4 + 1] = -a * s + b * C; T12[r * 4 + 3] = t - T12[r * 4] * o[0] - T12[r * 4 + 1] * o[1]; } }
      for (let q = 0; q < 12; q++) P[i * 12 + q] = lerp(P[i * 12 + q], T12[q], k);
    };
    const rest = (i) => this.bones[i].rest || 0, ia = []; for (const i of A.index) { if (rest(i)) ia.push([i, -rest(i)]); lay(i, ia); } // some hands are modelled half open
    for (const L of A.curl) { const an = []; L.forEach((i, q) => { an.push([i, (q ? 1.45 : 1.25) - rest(i)]); lay(i, an); }); }
    if (A.thumb >= 0) lay(A.thumb, [[A.thumb, .35]]);
  }
  /** The palm on T. palm = where the palm should face (or null: the hand keeps its turn). */
  reach(P, p, T, k, palm = null) {
    if (!(k > .004) || !this.ok) return; const A = this.arm[p]; joint(P, A.up.i, A.Sh, S);
    if (palm) { let x = T[0] - S[0], y = T[1] - S[1], z = T[2] - S[2]; const n = Math.hypot(...palm) || 1, m = palm.map((q) => q / n), c = x * m[0] + y * m[1] + z * m[2]; x -= m[0] * c; y -= m[1] * c; z -= m[2] * c; if (Math.hypot(x, y, z) > .02) this.turnHand(P, p, [x, y, z], m, k); }
    for (let it = 0; it < 2; it++) {
      joint(P, A.up.i, A.Sh, S); joint(P, A.fore.i, A.El, E1); joint(P, A.hand, A.Wr, W1); const s = this.size, at = [A.Wr[0] - A.s * .014 * s, lerp(A.Wr[1], A.end[1], .48), lerp(A.Wr[2], A.end[2], .48)]; joint(P, A.hand, at, q3);
      for (let q = 0; q < 3; q++) { W1[q] += (T[q] - q3[q]) * k; E1[q] += (T[q] - q3[q]) * k * .45 + (q === 1 ? -.05 * k : 0); } fold(S, E1, W1, A.A, A.B);
      for (let q = 0; q < 12; q++) _hold[q] = P[A.hand * 12 + q]; this.set(P, p, E1, W1); if (palm) this._keep(P, A, _hold);
    }
  }
  /** Gives the hand its former turn back after the arm moved. */
  _keep(P, A, K) {
    const o = A.hand * 12; _n4.set(P[o], P[o + 1], P[o + 2], 0, P[o + 4], P[o + 5], P[o + 6], 0, P[o + 8], P[o + 9], P[o + 10], 0, 0, 0, 0, 1); _q0.setFromRotationMatrix(_n4).normalize().invert(); _n4.set(K[0], K[1], K[2], 0, K[4], K[5], K[6], 0, K[8], K[9], K[10], 0, 0, 0, 0, 1); _q1.setFromRotationMatrix(_n4).normalize().multiply(_q0);
    quat9(_q1); joint(P, A.hand, A.Wr, a3); for (const i of this.under[A.hand]) spin(P, i, R9, a3);
  }
  /** Both arms out of the own body and out of whatever `more` knows. touch as in the clip. */
  keep(P, touch, more) { if (!this.ok) return; for (const p of ['l', 'r']) this.arm1(P, p, touch === true || touch === p ? 0 : 1, more); }
}
const BARREL = ['chest', 'spine', 'root'], CHAIN = ['chest', 'neck', 'head'], T12 = new Float64Array(12), _hold = new Float32Array(12), _qi = new THREE.Quaternion(), _e = new THREE.Euler();

/** p (the sample in hand, unless told otherwise) out of a capsule a-b; R = its radius plus the thickness of p. */
export function pushCap(a, b, R, p = pt) {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / (x * x + y * y + z * z || 1)), dx = p[0] - a[0] - x * t, dy = p[1] - a[1] - y * t, dz = p[2] - a[2] - z * t, d = Math.hypot(dx, dy, dz);
  if (d >= R) return 0; const k = R - d; if (d < 1e-5) { p[2] += k; return k; } p[0] += dx / d * k; p[1] += dy / d * k; p[2] += dz / d * k; return k;
}
/** p out of a box [x0, y0, z0, x1, y1, z1], by the nearest side; never downwards through a table top it lies on. */
export function pushBox(p, B, r) {
  const x0 = p[0] - B[0] + r, x1 = B[3] - p[0] + r, y0 = p[1] - B[1] + r, y1 = B[4] - p[1] + r, z0 = p[2] - B[2] + r, z1 = B[5] - p[2] + r, m = Math.min(x0, x1, y0, y1, z0, z1); if (m <= 0) return 0;
  if (m === y1) p[1] += m; else if (m === y0) p[1] -= m; else if (m === x0) p[0] -= m; else if (m === x1) p[0] += m; else if (m === z0) p[2] -= m; else p[2] += m; return m;
}
