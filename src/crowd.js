// Draws every pedestrian. Each person's skeleton is baked once into a texture, then the whole crowd is
// a handful of instanced draw calls with smooth blending between animations.
import * as THREE from 'three';
import { paint, skinDepth } from './style.js';
import { rigOf } from './body.js';
import { groundY } from './layout.js';

const baked = new Map(); // characters sharing one `clips` object and one `bones` array share one baked texture
const LIVE = 56, WALK_LIVE = 32; // rows for live skeletons per texture; the first ones belong to the street and are dealt anew every frame, the rest to actors on a stage
const NEAR = 24; // metres: closer people use the detailed model

function bake(person) {
  const known = baked.get(person.clips); if (known && known.bones === person.bones) return known;
  const B = person.bones, nB = B.length, index = Object.fromEntries(B.map((b, i) => [b.name, i]));
  const clips = {}; let rows = 0;
  for (const [k, c] of Object.entries(person.clips)) { clips[k] = { start: rows, frames: c.frames, dur: c.dur, stride: c.stride, once: !!c.once, touch: c.touch || false }; rows += c.frames; }
  // Four rows lie side by side in the texture (see SKIN_GLSL). After the clips come LIVE rows: skeletons that are bent on the spot, frame by frame.
  const first = Math.ceil(rows / 4) * 4, total = first + LIVE; if (total > 32768) console.warn('animation texture is', total / 4, 'rows high; some graphics cards stop at 8192');
  const data = new Float32Array(nB * 12 * total), one = new THREE.Vector3(1, 1, 1);
  const W = B.map(() => new THREE.Matrix4()), L = new THREE.Matrix4(), S = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3();
  for (const [k, c] of Object.entries(person.clips)) for (let f = 0; f < c.frames; f++) {
    const rot = B.map(() => [0, 0, 0]), mov = B.map(() => [0, 0, 0]);
    const id = (n) => { if (!(n in index)) throw new Error(`unknown bone ${n}`); return index[n]; };
    c.pose(c.once ? f / (c.frames - 1) : f / c.frames, { rot(n, x = 0, y = 0, z = 0) { const r = rot[id(n)]; r[0] += x; r[1] += y; r[2] += z; }, move(n, x = 0, y = 0, z = 0) { const m = mov[id(n)]; m[0] += x; m[1] += y; m[2] += z; } });
    for (let i = 0; i < nB; i++) {
      const b = B[i], p = b.parent == null ? -1 : index[b.parent], o = p < 0 ? [0, 0, 0] : B[p].pos;
      v.set(b.pos[0] - o[0] + mov[i][0], b.pos[1] - o[1] + mov[i][1], b.pos[2] - o[2] + mov[i][2]);
      L.compose(v, q.setFromEuler(e.set(rot[i][0], rot[i][1], rot[i][2], 'YXZ')), one);
      if (p < 0) W[i].copy(L); else W[i].multiplyMatrices(W[p], L);
      const m = S.makeTranslation(-b.pos[0], -b.pos[1], -b.pos[2]).premultiply(W[i]).elements, at = ((clips[k].start + f) * nB + i) * 12;
      for (let r = 0; r < 3; r++) for (let col = 0; col < 4; col++) data[at + r * 4 + col] = m[col * 4 + r];
    }
  }
  const rig = rigOf(person); try { rig.settle(data, clips); } catch (e) { console.error('bodies left as they were posed:', e); }
  const t = new THREE.DataTexture(data, nB * 12, total / 4, THREE.RGBAFormat, THREE.FloatType), n = nB * 12; t.needsUpdate = true;
  const out = { tex: t, clips, bones: person.bones, rig, data, first, dirty: new Uint8Array(LIVE), up: false, spare: Array.from({ length: LIVE - WALK_LIVE }, (_, i) => LIVE - 1 - i),
    /** P into live row `slot`. Gives the row number for aA. Only that strip of the texture is sent again. */
    write(slot, P) { const row = first + slot; data.set(P, row * n); if (!out.dirty[slot]) { out.dirty[slot] = 1; if (out.up) t.addUpdateRange(row * n, n); } t.needsUpdate = true; return row; } };
  t.onUpdate = () => { out.up = true; out.dirty.fill(0); };
  if (!known) baked.set(person.clips, out); return out;
}
/** The same baked animation for anyone who draws a person outside the crowd: { tex, clips }. */
export const bakePerson = (person) => bake(person);

const REACH = /bow|kneel|pick|crouch|tie/i; // clips that put the head or the knees well in front of the feet
const BODY = .24, WIDE = .12, APART = .44, wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const dice = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const A4 = new Float32Array(4), B4 = new Float32Array(4), _q = { x: 0, z: 0 }, _s = new THREE.Matrix4(), _t = new THREE.Matrix4();
let serial = 0;

export class Crowd {
  /** world: { collide, traffic, hazards, player } (ctx will do; it is read live). Without it nobody bumps into anything. */
  constructor(scene, people, cap, world = {}) {
    this.world = world; this.t = 0; this.grid = new Map(); this.next = []; this.near = []; this.cars = []; this.folk = [];
    this.kinds = {}; this.frames = 0; this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sp = new THREE.Sphere(new THREE.Vector3(), 1.3); this.v = {};
    for (const [name, person] of Object.entries(people)) {
      const B = bake(person), { tex, clips } = B, mat = paint({ skin: tex }), depth = skinDepth(tex);
      const lods = [0, 1].map((lod) => {
        const max = Math.min(cap, person.cap || cap), g = person.build(lod).geometry(), mesh = new THREE.InstancedMesh(g, mat, max);
        const A = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
        A.setUsage(THREE.DynamicDrawUsage); B.setUsage(THREE.DynamicDrawUsage); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aA', A); g.setAttribute('aB', B);
        mesh.frustumCulled = false; mesh.count = 0; mesh.receiveShadow = true; mesh.castShadow = lod === 0; mesh.customDepthMaterial = depth; scene.add(mesh);
        return { mesh, A: A.array, B: B.array, aA: A, aB: B, n: 0 };
      });
      B.used = 0;
      this.kinds[name] = { clips, lods, bake: B, rig: rigOf(person, lods[0].mesh.geometry), // the clips are shared, the clothes are not
         radius: person.radius || (name.startsWith('reaper') ? 2.7 : 1.3) }; // how far any part may reach from the chest (a scythe is long)
    }
  }
  /** list: walkers with at(t, out) filling {x,y,z,yaw,clip,phase,clip2,phase2,mix}. phase is 0..1 through the clip.
   *  Optional: out.hide = true skips it this frame, out.s = size, out.lean = sideways tilt over the feet in radians (+ = to their right).
   *  out.pin = true: exactly there (sitting, leaning, held by somebody). Without it the walker has a body: it is kept out of walls, furniture, cars, the player and
   *  the others, finds its way round corners, and catches up with its script. out.gaze = {x,y,z} with out.gazeK 0..1: what the eyes are on.
   *  w.x, w.z = where they really stand; crowd.bone(w, name, matrix) = where a hand really is.
   *  A person may carry `cap` (most of them at once) and `radius` (reach in metres, for culling). Unknown kinds and clips are skipped.
   *  Clips marked `once` hold their last frame at phase 1.
   *  w.over(t, out), when set, runs after at() and may rewrite `out` (clip2 and mix included); it returns true when it did. The lean is then dropped. */
  draw(list, t, camera) {
    // The city's shadow map is drawn once, on the first frame. Stay out of it, or people would leave shadows behind.
    if (this.frames < 2) { this.frames++; return; }
    this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pm);
    for (const k in this.kinds) { this.kinds[k].bake.used = 0; for (const l of this.kinds[k].lods) l.n = 0; }
    const c = camera.position, o = this.v, dt = clamp(t - this.t, 0, .1); if (t !== this.t) { this.t = t; this.gather(list, c); }
    for (const w of list) {
      o.y = 0.15; o.mix = 0; o.clip2 = null; o.hide = false; o.s = 1; o.lean = 0; o.pin = false; o.gaze = null; o.gazeK = 0; w.at(t, o, c);
      if (w.over && w.over(t, o)) o.lean = 0;
      if (o.hide) { w.x = undefined; if (w.body) w.body.seen = -9; continue; }
      const K = this.kinds[w.person], b = w.body || (w.body = this.born(o)); if (K) this.move(w, b, o, K, t, dt, c); w.x = o.x; w.z = o.z; b.face = o.yaw;
      const d = Math.hypot(o.x - c.x, o.z - c.z); b.row = -1; if (!K || !K.clips[o.clip]) continue;
      this.sp.radius = K.radius * o.s; this.sp.center.set(o.x, o.y + .9, o.z); if (d > 14 && !this.fr.intersectsSphere(this.sp)) continue;
      const L = K.lods[d < NEAR ? 0 : 1], i = L.n; if (i >= L.mesh.instanceMatrix.count) continue; L.n++;
      const m = L.mesh.instanceMatrix.array, j = i * 16, s = Math.sin(o.yaw) * o.s, q = Math.cos(o.yaw) * o.s, lc = Math.cos(o.lean), ls = Math.sin(o.lean);
      m[j] = q * lc; m[j + 1] = o.s * ls; m[j + 2] = -s * lc; m[j + 3] = 0; m[j + 4] = -q * ls; m[j + 5] = o.s * lc; m[j + 6] = s * ls; m[j + 7] = 0; m[j + 8] = s; m[j + 9] = 0; m[j + 10] = q; m[j + 11] = 0; m[j + 12] = o.x; m[j + 13] = o.y; m[j + 14] = o.z; m[j + 15] = 1;
      const two = o.clip2 && K.clips[o.clip2] || null; this.rows(A4, 0, K.clips[o.clip], o.phase, two ? o.mix : 0); if (two) this.rows(B4, 0, two, o.phase2, 0);
      if (d < 12 && K.rig.ok && K.bake.used < WALK_LIVE && this.alive(w, b, o, K, two, t, dt, m, j)) { const r = K.bake.write(K.bake.used++, b.P); A4[0] = A4[1] = r; A4[2] = A4[3] = 0; }
      for (let k = 0; k < 4; k++) { b.a[k] = L.A[i * 4 + k] = A4[k]; b.b[k] = L.B[i * 4 + k] = B4[k]; } b.row = 0; for (let k = 0; k < 16; k++) b.m[k] = m[j + k];
    }
    for (const k in this.kinds) for (const l of this.kinds[k].lods) { l.mesh.count = l.n; l.mesh.visible = l.n > 0; l.mesh.instanceMatrix.needsUpdate = true; l.aA.needsUpdate = true; l.aB.needsUpdate = true; }
  }
  rows(a, i, c, ph, mix) {
    if (c.once) { const f = Math.max(0, Math.min(1, ph)) * (c.frames - 1), k = Math.min(c.frames - 2, Math.floor(f)); a[i] = c.start + k; a[i + 1] = c.start + k + 1; a[i + 2] = f - k; a[i + 3] = mix; return; }
    const f = (ph - Math.floor(ph)) * c.frames, k = Math.floor(f) % c.frames; a[i] = c.start + k; a[i + 1] = c.start + (k + 1) % c.frames; a[i + 2] = f - Math.floor(f); a[i + 3] = mix; }

  /** World matrix of a bone as it was last drawn (origin on the joint, axes as modelled). False when this walker is not on screen. */
  bone(w, name, out) {
    const b = w.body, K = this.kinds[w.person]; if (!b || b.row < 0 || !K) return false; const i = K.bake.rig.index[name]; if (i === undefined) return false;
    const D = K.bake.data, n = K.bake.rig.n, a = b.a, e = b.b, k = a[3], r0 = (a[0] * n + i) * 12, r1 = (a[1] * n + i) * 12, s0 = (e[0] * n + i) * 12, s1 = (e[1] * n + i) * 12;
    const v = (q) => { const x = D[r0 + q] * (1 - a[2]) + D[r1 + q] * a[2]; return k > .001 ? x + (D[s0 + q] * (1 - e[2]) + D[s1 + q] * e[2] - x) * k : x; }, p = K.bake.bones[i].pos;
    out.fromArray(b.m).multiply(_s.set(v(0), v(1), v(2), v(3), v(4), v(5), v(6), v(7), v(8), v(9), v(10), v(11), 0, 0, 0, 1)).multiply(_t.makeTranslation(p[0], p[1], p[2])); return true;
  }
  /** For whoever asks a walker's at() a second time: the same shift the body has. */
  shift(w, o) { const b = w.body; if (b) { o.x += b.dx; o.z += b.dz; o.yaw += b.yaw; } return o; }

  // ───────────────────────── bodies ─────────────────────────
  born(o) { return { face: o.yaw, far: 0, sx: o.x, sz: o.z, dx: 0, dz: 0, yaw: 0, seen: -9, stuck: 0, hold: 0, dir: 0, v: 0, go: 0, halt: 0, ph: 0, sq: 0, sqs: 1, act: null, at: 0, ax: 0, az: 0, gy: 0, gp: 0, gk: 0, id: ++serial, a: new Float32Array(4), b: new Float32Array(4), m: new Float32Array(16), row: -1, pin: false, P: null, J: null, posed: -9, low: false, lie: new Float32Array(6), fix: new Float32Array(12) }; }
  /** Who stands where, in cells of 1.5 m, from the last frame; and the cars worth looking at. */
  gather(list, c) {
    const g = this.grid; g.clear(); this.next.length = list.length; this.list = list;
    for (let i = 0; i < list.length; i++) { const w = list[i]; if (w.x === undefined || !w.body || Math.abs(w.x - c.x) > 45 || Math.abs(w.z - c.z) > 45) continue; const k = Math.floor(w.x / 1.5) * 4096 + Math.floor(w.z / 1.5); this.next[i] = g.get(k) ?? -1; g.set(k, i); }
    this.cars.length = 0; const add = (h) => { if (Math.abs(h.x - c.x) < 60 && Math.abs(h.z - c.z) < 60) this.cars.push(h); };
    for (const h of this.world.hazards || []) add(h); const T = this.world.traffic?.cars; if (T) for (const h of T) if (!(h.v > .3)) add(h); // moving ones report themselves as hazards
  }
  /** Free metres before a bumper: to the nearest person in the way of a car that points along yaw. 99 = nobody. */
  ahead(x, z, yaw, hl, hw) {
    const s = Math.sin(yaw), k = Math.cos(yaw); let best = 99; for (const w of this.list || []) {
      if (w.x === undefined || !w.body || w.body.pin) continue; const dx = w.x - x, dz = w.z - z, l = dx * s + dz * k - hl; if (l < -.4 || l > 18 || l > best || Math.abs(dx * k - dz * s) > hw + .16) continue; best = l;
    } return best;
  }
  neighbours(x, z, self) {
    const N = this.near; N.length = 0; const i = Math.floor(x / 1.5), j = Math.floor(z / 1.5);
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (let k = this.grid.get(a * 4096 + b) ?? -1; k >= 0; k = this.next[k]) { const w = this.list[k]; if (w !== self && w.x !== undefined && N.length < 12) N.push(w); } return N;
  }
  /** How far apart two pairs of shoulders are: each a short line across the body. Leaves the way from the second to the first in _n. */
  between(ax, az, ay, bx, bz, by, tie) {
    const ux = Math.cos(ay) * WIDE, uz = -Math.sin(ay) * WIDE, vx = Math.cos(by) * WIDE, vz = -Math.sin(by) * WIDE, wx = ax - bx, wz = az - bz; let best = 1e9;
    const near = (px, pz, qx, qz, dx, dz, sgn) => { const k = clamp(((px - qx) * dx + (pz - qz) * dz) / (WIDE * WIDE), -1, 1), x = (px - qx - dx * k) * sgn, z = (pz - qz - dz * k) * sgn, d = x * x + z * z; if (d < best) { best = d; _n.x = x; _n.z = z; } };
    if (wx * wx + wz * wz > 2.6) return 9; for (let s = -1; s < 2; s += 2) { near(ax + ux * s, az + uz * s, bx, bz, vx, vz, 1); near(bx + vx * s, bz + vz * s, ax, az, ux, uz, -1); }
    let d = Math.sqrt(best); const c = Math.hypot(wx, wz); if (_n.x * wx + _n.z * wz < 0 || d < .04) { if (c > .02) { _n.x = wx; _n.z = wz; } else { _n.x = tie > 0 ? 1 : -1; _n.z = .1; } const l = Math.hypot(_n.x, _n.z); _n.x /= l; _n.z /= l; return Math.min(d, .04); } _n.x /= d; _n.z /= d; return d;
  }
  /** A body with its shoulders out of everything that is built. */
  squeeze(C, q, yaw) { C.resolve(q, BODY); const x = Math.cos(yaw) * WIDE, z = -Math.sin(yaw) * WIDE; for (let s = -1; s < 2; s += 2) { _p.x = q.x + x * s; _p.z = q.z + z * s; C.resolve(_p, BODY - .04); q.x = _p.x - x * s; q.z = _p.z - z * s; } C.resolve(q, BODY); }
  /** The player's own body out of everybody's: the last word, after the gentle shoves of player.js. */
  fend(p, y = 0) {
    if (y > 1) return; for (const w of this.neighbours(p.x, p.z, null)) { const b = w.body; if (!b || w.inCar || w.friend) continue; const e = b.low ? this.along(p.x, p.z, b.lie) + .08 : this.point(p.x, p.z, w.x, w.z, b.face); if (e < .40) { p.x += _n.x * (.40 - e); p.z += _n.z * (.40 - e); } }
  }
  /** The same to somebody lying there: head, hips, feet. */
  along(px, pz, L) { let best = 1e9; for (let i = 0; i < 4; i += 2) { const vx = L[i + 2] - L[i], vz = L[i + 3] - L[i + 1], k = clamp(((px - L[i]) * vx + (pz - L[i + 1]) * vz) / (vx * vx + vz * vz + 1e-6)), x = px - L[i] - vx * k, z = pz - L[i + 1] - vz * k, d = Math.hypot(x, z); if (d < best) { best = d; _n.x = d > 1e-4 ? x / d : 1; _n.z = d > 1e-4 ? z / d : 0; } } return best; }
  point(px, pz, bx, bz, by) { const vx = Math.cos(by) * WIDE, vz = -Math.sin(by) * WIDE, k = clamp(((px - bx) * vx + (pz - bz) * vz) / (WIDE * WIDE), -1, 1), x = px - bx - vx * k, z = pz - bz - vz * k, d = Math.hypot(x, z) || 1e-4; _n.x = x / d; _n.z = z / d; return d; }
  /** Turns the place a script asks for into the place a body can have. Changes o. */
  move(w, b, o, K, t, dt, c) {
    const W = this.world, C = W.collide, far = Math.hypot(o.x - c.x, o.z - c.z), leap = Math.hypot(o.x - b.sx, o.z - b.sz), P = W.player, fresh = t - b.seen > .6 || t < b.seen; b.pin = o.pin;
    if (dt === 0 && !fresh) { o.x += b.dx; o.z += b.dz; o.yaw += b.yaw; this.overlay(b, o, K, t); return; } // drawn a second time in the same frame
    b.seen = t; b.far += ((REACH.test(o.clip) ? .2 : 0) - b.far) * (1 - Math.exp(-dt * 6));
    if (o.pin || w.friend || !C || !K.bake.rig.ok || far > 70 || fresh || leap > 2.5) {
      const k = fresh || leap > 2.5 || far > 70 ? 0 : Math.exp(-dt * 7); b.dx *= k; b.dz *= k; b.yaw *= k; b.stuck = b.hold = b.go = b.halt = b.sq = 0; b.sx = o.x; b.sz = o.z; b.act = null;
      if (fresh && !o.pin && !w.friend && C && K.bake.rig.ok && far < 70) { _q.x = o.x; _q.z = o.z; C.resolve(_q, BODY); b.dx = _q.x - o.x; b.dz = _q.z - o.z; }
      o.x += b.dx; o.z += b.dz; o.yaw += b.yaw; return;
    }
    const px = b.sx + b.dx, pz = b.sz + b.dz, vx = o.x - b.sx, vz = o.z - b.sz, sv = dt > 0 ? Math.hypot(vx, vz) / dt : 0, lag = Math.hypot(b.dx, b.dz); b.sx = o.x; b.sz = o.z;
    let x, z;
    if (b.hold > 0) { b.hold -= dt; const v = Math.max(1.35, sv) * dt; x = px + Math.sin(b.dir) * v; z = pz + Math.cos(b.dir) * v; } // round the corner first
    else { const win = lag > 1e-4 ? Math.min(lag, Math.min(lag * 2.4, 1.1 + sv * .45) * dt) / lag : 0; x = px + vx - b.dx * win; z = pz + vz - b.dz * win; }
    // Out of the way of a car.
    if (b.act === 'jumpBack' && t - b.at < .55) { x += b.ax * dt * 2.6; z += b.az * dt * 2.6; }
    const ex = x, ez = z; _q.x = x; _q.z = z; let side = 0;
    for (const h of this.cars) {
      const dx = _q.x - h.x, dz = _q.z - h.z, hl = h.hl ?? h.len / 2, hw = h.hw ?? .95; if (Math.abs(dx) + Math.abs(dz) > hl + 14) continue;
      const s = Math.sin(h.yaw), q = Math.cos(h.yaw), l = dx * s + dz * q, a = dx * q - dz * s, v = h.v || 0;
      if (Math.abs(l) < hl + BODY && Math.abs(a) < hw + BODY) { const ka = hw + BODY - Math.abs(a), kl = hl + BODY - Math.abs(l); if (ka < kl) { const g = (a < 0 ? -1 : 1) * ka; _q.x += q * g; _q.z -= s * g; } else { const g = (l < 0 ? -1 : 1) * kl; _q.x += s * g; _q.z += q * g; } }
      const ahead = l * Math.sign(v || 1) - hl; if (ahead > 0 && (Math.abs(v) > 2.2 && ahead < Math.abs(v) * .95 || h.horn && ahead < 7) && Math.abs(a) < hw + .45 && !(b.act && t - b.at < 1.6)) { const g = a < 0 ? -1 : 1; b.act = K.clips.jumpBack ? 'jumpBack' : K.clips.startle ? 'startle' : null; b.at = t; b.ax = q * g; b.az = -s * g; }
    }
    // Room for each other. Two who meet both give way a little, and turn a shoulder.
    if (far < 40) {
      for (const n of this.neighbours(px, pz, w)) {
        if (n.body.pin && n.friend || n.inCar) continue; const B = n.body, give = B.pin || B.low ? 1 : .5, most = Math.max(.012, dt * 2.4);
        if (B.low) { const r = .46 + b.far, d = this.along(_q.x, _q.z, B.lie); if (d < r) { const k = Math.min(r - d, most); _q.x += _n.x * k; _q.z += _n.z * k; } continue; } // round somebody who lies or sits there
        const d = this.between(_q.x, _q.z, o.yaw + b.yaw, n.x, n.z, B.face, b.id - B.id); if (d > 1.1) continue;
        // Legs swing and heads bow to the front: behind each other people need more room than side by side.
        const S0 = Math.sin(o.yaw + b.yaw), Q0 = Math.cos(o.yaw + b.yaw), mine = -(_n.x * S0 + _n.z * Q0), its = _n.x * Math.sin(B.face) + _n.z * Math.cos(B.face), more = Math.max(b.far * clamp(mine * 2 - .8), B.far * clamp(its * 2 - .8), (sv > .5 ? .17 : 0) * clamp(Math.abs(mine) * 2 - .8));
        if (more > .01 && d >= APART && d < APART + more) { const k = Math.min((APART + more - d) * give, dt * 1.3); _q.x += _n.x * k; _q.z += _n.z * k; }
        if (d < APART) { const k = Math.min((APART - d) * give, most); _q.x += _n.x * k; _q.z += _n.z * k; }
        else if (sv > .5 && d < APART + .34) { const u = 1 - (d - APART) / .34, s = Math.sin(o.yaw), q = Math.cos(o.yaw), l = _n.x * q - _n.z * s, k = u * u * .7 * dt * (Math.abs(l) > .12 ? Math.sign(l) : 1); _q.x += q * k; _q.z -= s * k; } // a little aside in good time
        if (sv > .5) { const dx = n.x - _q.x, dz = n.z - _q.z, s = Math.sin(o.yaw), q = Math.cos(o.yaw), f = dx * s + dz * q, l = dx * q - dz * s; if (f > 0 && f < 1.15 && Math.abs(l) < .72) side = l >= 0 ? -1 : 1; } // somebody ahead: which side of me do they pass?
      }
      if (P && P.on && !P.inside && (P.y ?? 0) < 1.2) { const d = this.point(P.x, P.z, _q.x, _q.z, o.yaw + b.yaw); _n.x = -_n.x; _n.z = -_n.z; if (d < .46) { const k = Math.min(.46 - d, Math.max(.02, dt * 3.4)); _q.x += _n.x * k; _q.z += _n.z * k; } }
    }
    this.squeeze(C, _q, o.yaw + b.yaw);
    // Did that get anywhere? If not, choose a way round and keep to it for a moment.
    const got = Math.hypot(_q.x - px, _q.z - pz), want = Math.hypot(ex - px, ez - pz); b.dx = _q.x - o.x; b.dz = _q.z - o.z; const left = Math.hypot(b.dx, b.dz);
    b.stuck = left > .45 && want > .004 && got < want * .45 ? b.stuck + dt : Math.max(0, b.stuck - dt * 2);
    if (b.stuck > .22 && b.hold <= 0) {
      const to = Math.atan2(-b.dx, -b.dz), first = b.id & 1 ? 1 : -1; let best = -1; b.stuck = 0;
      for (const a of [.9, 1.4, 1.9, 2.5]) { for (const s of [first, -first]) { const u = to + a * s, f = C.sweep(_q.x, _q.z, _q.x + Math.sin(u) * 1.6, _q.z + Math.cos(u) * 1.6, BODY * .85); if (f > best + .12) { best = f; b.dir = u; } } if (best > .95) break; }
      b.hold = .45 + .55 * Math.max(0, best);
    }
    // Hopelessly behind and nobody looking: be where the script is.
    if (left > 3.4 && (far > 26 || !this.fr.intersectsSphere(this.sp.set(_v.set(_q.x, o.y + .9, _q.z), 1.4)))) { _q.x = o.x; _q.z = o.z; C.resolve(_q, BODY); b.dx = _q.x - o.x; b.dz = _q.z - o.z; b.hold = 0; }
    // What the legs do has to match: walk while catching up, stand while held up.
    const v = dt > 0 ? got / dt : 0, e = 1 - Math.exp(-dt * 7); b.v += (Math.min(v, 6) - b.v) * e; const cl = K.clips[o.clip], travel = cl && cl.stride > 0;
    const lost = !travel && !(cl && cl.once) && b.v > sv + .42 && K.clips.walk ? 1 : 0, held = travel && sv > .4 && b.v < sv * .35 && K.clips.stand ? 1 : 0; b.go += (lost - b.go) * e; b.halt += (held - b.halt) * e; if (b.go > .02) b.ph += got / (K.clips.walk.stride || 1.4);
    const free = b.hold > 0 || lost && b.v > .5, off = free && got > .002 ? wrap(Math.atan2(_q.x - px, _q.z - pz) - o.yaw) : 0; b.yaw = wrap(b.yaw + wrap(off - b.yaw) * (1 - Math.exp(-dt * (free ? 8 : 5))));
    b.sq += ((side ? 1 : 0) - b.sq) * (1 - Math.exp(-dt * 5)); if (side && b.sq < .2) b.sqs = side;
    if (lag > .02 || left > .02) o.y += groundY(_q.x, _q.z) - groundY(o.x, o.z);
    o.x = _q.x; o.z = _q.z; o.yaw += b.yaw; this.overlay(b, o, K, t);
  }
  /** Lays the body's own business over the script's clip: a leap back, a few steps, a turned shoulder. */
  overlay(b, o, K, t) {
    if (b.act) { const c = K.clips[b.act], u = c ? (t - b.at) / c.dur : 2; if (u < 0 || u > 1) b.act = null; else { this.lay(o, b.act, u, Math.min(1, (t - b.at) / .10, (1 - u) * c.dur / .22)); return; } }
    if (b.go > .03) this.lay(o, 'walk', b.ph, b.go); else if (b.halt > .03) this.lay(o, 'stand', t / (K.clips.stand.dur || 4) + b.id * .37, b.halt);
    else if (b.sq > .03 && K.clips[o.clip]?.stride > 0) { const n = b.sqs > 0 ? 'walkSqueezeL' : 'walkSqueezeR'; if (K.clips[n] && !/run|jog/i.test(o.clip)) this.lay(o, n, o.phase, b.sq * .85); }
  }
  lay(o, clip, phase, k) { if (o.clip2 && o.mix > .5) { o.clip = o.clip2; o.phase = o.phase2; } o.clip2 = clip; o.phase2 = phase; o.mix = clamp(k); }

  /** Near enough to see eyes: the head follows something, the arms keep out of walls, cars, other people and the own coat. Leaves the pose in b.P. M, j = the matrix it will be drawn with. */
  alive(w, b, o, K, two, t, dt, M, j) {
    const B = K.bake, rig = K.rig, P = b.P ||= new Float32Array(B.bones.length * 12); rig.pose(P, B.data, A4, 0, two ? B4 : null, 0, null);
    // Where to look. The script knows best; otherwise people glance at whoever is near, or at a car that comes too close.
    let gx = 0, gy = 1.6, gz = 0, k = 0; const W = this.world, me = W.player, n = Math.floor(t / 3.1 + b.id * .618), r = dice(b.id, n);
    if (o.gaze) { gx = o.gaze.x; gy = o.gaze.y; gz = o.gaze.z; k = o.gazeK || 0; }
    else if (!o.pin && !b.act) {
      if (r < .30 && me && me.on) { gx = me.x; gy = (me.y || 0) + 1.62; gz = me.z; k = Math.hypot(gx - o.x, gz - o.z) < 6 ? .75 : 0; }
      else if (r < .52) { const N = this.neighbours(o.x, o.z, w), q = N.length ? N[Math.floor(dice(b.id, n + .5) * N.length)] : null; if (q) { gx = q.x; gz = q.z; gy = o.y + 1.5; k = .7; } }
      else if (r < .70) for (const h of this.cars) if (h.v > 1 && Math.abs(h.x - o.x) + Math.abs(h.z - o.z) < 11) { gx = h.x; gz = h.z; gy = 1.2; k = .8; break; }
    }
    let ty = b.gy, tp = b.gp; if (k > 0) { const dx = gx - o.x, dz = gz - o.z, f = Math.hypot(dx, dz); ty = wrap(Math.atan2(dx, dz) - o.yaw); tp = Math.atan2(gy - o.y - 1.58 * o.s, Math.max(f, .3)); if (Math.abs(ty) > 1.75) k = 0; }
    if (k > 0 && b.gk < .03) { b.gy = ty; b.gp = tp; } const e = 1 - Math.exp(-dt * 6); b.gy += wrap(ty - b.gy) * e; b.gp += (tp - b.gp) * e; b.gk += (k - b.gk) * (1 - Math.exp(-dt * (k > b.gk ? 4.5 : 3)));
    if (b.gk > .02 && K.clips[o.clip].touch !== true) rig.look(P, b.gy, b.gp, b.gk, .10);
    if (t - b.posed > .3) b.fix.fill(0);
    // What the hands could run into: everybody within an arm's length, as they really stand there.
    const me2 = me && me.on && !me.inside && !w.inCar && (me.y ?? 0) < 1.2 && Math.hypot(me.x - o.x, me.z - o.z) < 1.5 ? me : null, C = o.pin || w.inCar ? null : W.collide, F = this.folk; F.length = 0; H.length = 0;
    if (!w.inCar) for (const v of this.neighbours(o.x, o.z, w)) { const e = v.body; if (e.P && t - e.posed < .3 && !v.inCar && Math.hypot(v.x - o.x, v.z - o.z) < 1.9) F.push(v); }
    if (C) for (const h of this.cars) if (Math.hypot(h.x - o.x, h.z - o.z) < (h.hl ?? h.len / 2) + 1.6) H.push(h);
    const S2 = o.s * o.s; rig.keep(P, C || F.length || me2 ? (p, r) => {
      const X = M[j] * p[0] + M[j + 4] * p[1] + M[j + 8] * p[2] + M[j + 12], Y = M[j + 1] * p[0] + M[j + 5] * p[1] + M[j + 9] * p[2] + M[j + 13], Z = M[j + 2] * p[0] + M[j + 6] * p[1] + M[j + 10] * p[2] + M[j + 14], R = r * o.s; let x = X, y = Y, z = Z, hit = 0;
      if (C) { _q.x = x; _q.z = z; C.resolve(_q, R); x = _q.x; z = _q.z; }
      for (const h of H) { if (y > 1.55) break; const s = Math.sin(h.yaw), q = Math.cos(h.yaw), dx = x - h.x, dz = z - h.z, l = dx * s + dz * q, a = dx * q - dz * s, ol = (h.hl ?? h.len / 2) + R - Math.abs(l), oa = (h.hw ?? .95) + R - Math.abs(a); if (ol <= 0 || oa <= 0) continue; if (oa < ol) { const g = a < 0 ? -oa : oa; x += q * g; z -= s * g; } else { const g = l < 0 ? -ol : ol; x += s * g; z += q * g; } }
      for (const v of F) {
        const e = v.body, m = e.m, dx = x - m[12], dy = y - m[13], dz = z - m[14]; if (dx * dx + dz * dz > 1.1) continue; const f = 1 / (m[4] * m[4] + m[5] * m[5] + m[6] * m[6]);
        _l[0] = (m[0] * dx + m[1] * dy + m[2] * dz) * f; _l[1] = (m[4] * dx + m[5] * dy + m[6] * dz) * f; _l[2] = (m[8] * dx + m[9] * dy + m[10] * dz) * f;
        if (this.kinds[v.person].rig.expel(e.P, _l, R * Math.sqrt(f), 'lr', r < .02, e.J) > 0) { x = m[0] * _l[0] + m[4] * _l[1] + m[8] * _l[2] + m[12]; y = m[1] * _l[0] + m[5] * _l[1] + m[9] * _l[2] + m[13]; z = m[2] * _l[0] + m[6] * _l[1] + m[10] * _l[2] + m[14]; }
      }
      if (me2 && y < (me2.y || 0) + 1.8) { const dx = x - me2.x, dz = z - me2.z, l = Math.hypot(dx, dz) || 1e-3, g = .24 + R - l; if (g > 0) { x += dx / l * g; z += dz / l * g; } }
      const dx = x - X, dy = y - Y, dz = z - Z; hit = Math.abs(dx) + Math.abs(dy) + Math.abs(dz); if (hit < 1e-4) return 0;
      p[0] += (M[j] * dx + M[j + 1] * dy + M[j + 2] * dz) / S2; p[1] += (M[j + 4] * dx + M[j + 5] * dy + M[j + 6] * dz) / S2; p[2] += (M[j + 8] * dx + M[j + 9] * dy + M[j + 10] * dz) / S2; return hit;
    } : null, b.fix, dt);
    rig.stand(P, b.J ||= new Float64Array(rig.J.length)); b.posed = t; this.lying(b, rig, P, M, j); return true;
  }
  /** Somebody on the ground takes up a stretch of it, not a spot: head, hips and feet, for whoever has to walk round them. */
  lying(b, rig, P, M, j) {
    const I = rig.index, up = (n) => { const i = I[n], p = rig.bones[i].pos, k = i * 12; for (let r = 0; r < 3; r++) _l[r] = P[k + r * 4] * p[0] + P[k + r * 4 + 1] * p[1] + P[k + r * 4 + 2] * p[2] + P[k + r * 4 + 3]; return _l[1]; };
    if (!(b.low = up('head') < rig.bones[I.head].pos[1] * .62)) return; let k = 0; for (const n of ['head', 'root', I.lFoot != null ? 'lFoot' : 'root']) { up(n); b.lie[k++] = M[j] * _l[0] + M[j + 4] * _l[1] + M[j + 8] * _l[2] + M[j + 12]; b.lie[k++] = M[j + 2] * _l[0] + M[j + 6] * _l[1] + M[j + 10] * _l[2] + M[j + 14]; }
  }
}
const H = [], _v = new THREE.Vector3(), _n = { x: 0, z: 0 }, _p = { x: 0, z: 0 }, _l = [0, 0, 0];
