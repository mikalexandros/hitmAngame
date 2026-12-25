// Draws every pedestrian. Each person's skeleton is baked once into a texture, then the whole crowd is
// a handful of instanced draw calls with smooth blending between animations.
import * as THREE from 'three';
import { paint, skinDepth } from './style.js';
import { Rig } from './body.js';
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
  const rig = new Rig(person); try { rig.settle(data, clips, person.clips); } catch (e) { console.error('bodies left as they were posed:', e); }
  const t = new THREE.DataTexture(data, nB * 12, total / 4, THREE.RGBAFormat, THREE.FloatType), n = nB * 12; t.needsUpdate = true;
  const out = { tex: t, clips, bones: person.bones, rig, data, first, dirty: new Uint8Array(LIVE), up: false, spare: Array.from({ length: LIVE - WALK_LIVE }, (_, i) => LIVE - 1 - i),
    /** P into live row `slot`. Gives the row number for aA. Only that strip of the texture is sent again. */
    write(slot, P) { const row = first + slot; data.set(P, row * n); if (!out.dirty[slot]) { out.dirty[slot] = 1; if (out.up) t.addUpdateRange(row * n, n); } t.needsUpdate = true; return row; } };
  t.onUpdate = () => { out.up = true; out.dirty.fill(0); };
  if (!known) baked.set(person.clips, out); return out;
}
/** The same baked animation for anyone who draws a person outside the crowd: { tex, clips }. */
export const bakePerson = (person) => bake(person);

const BODY = .24, wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const dice = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const A4 = new Float32Array(4), B4 = new Float32Array(4), _q = { x: 0, z: 0 }, _s = new THREE.Matrix4(), _t = new THREE.Matrix4();
let serial = 0;

export class Crowd {
  /** world: { collide, traffic, hazards, player } (ctx will do; it is read live). Without it nobody bumps into anything. */
  constructor(scene, people, cap, world = {}) {
    this.world = world; this.t = 0; this.grid = new Map(); this.next = []; this.near = []; this.cars = [];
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
      B.P ||= new Float32Array(person.bones.length * 12); B.used = 0;
      this.kinds[name] = { clips, lods, bake: B, radius: person.radius || (name.startsWith('reaper') ? 2.7 : 1.3) }; // how far any part may reach from the chest (a scythe is long)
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
      const K = this.kinds[w.person], b = w.body || (w.body = this.born(o)); if (K) this.move(w, b, o, K, t, dt, c); w.x = o.x; w.z = o.z;
      const d = Math.hypot(o.x - c.x, o.z - c.z); b.row = -1; if (!K || !K.clips[o.clip]) continue;
      this.sp.radius = K.radius * o.s; this.sp.center.set(o.x, o.y + .9, o.z); if (d > 14 && !this.fr.intersectsSphere(this.sp)) continue;
      const L = K.lods[d < NEAR ? 0 : 1], i = L.n; if (i >= L.mesh.instanceMatrix.count) continue; L.n++;
      const m = L.mesh.instanceMatrix.array, j = i * 16, s = Math.sin(o.yaw) * o.s, q = Math.cos(o.yaw) * o.s, lc = Math.cos(o.lean), ls = Math.sin(o.lean);
      m[j] = q * lc; m[j + 1] = o.s * ls; m[j + 2] = -s * lc; m[j + 3] = 0; m[j + 4] = -q * ls; m[j + 5] = o.s * lc; m[j + 6] = s * ls; m[j + 7] = 0; m[j + 8] = s; m[j + 9] = 0; m[j + 10] = q; m[j + 11] = 0; m[j + 12] = o.x; m[j + 13] = o.y; m[j + 14] = o.z; m[j + 15] = 1;
      const two = o.clip2 && K.clips[o.clip2] || null; this.rows(A4, 0, K.clips[o.clip], o.phase, two ? o.mix : 0); if (two) this.rows(B4, 0, two, o.phase2, 0);
      if (d < 12 && K.bake.rig.ok && K.bake.used < WALK_LIVE && this.alive(w, b, o, K, two, t, dt, d)) { const r = K.bake.write(K.bake.used++, K.bake.P); A4[0] = A4[1] = r; A4[2] = A4[3] = 0; }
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
  born(o) { return { sx: o.x, sz: o.z, dx: 0, dz: 0, yaw: 0, seen: -9, stuck: 0, hold: 0, dir: 0, v: 0, go: 0, halt: 0, ph: 0, sq: 0, sqs: 1, act: null, at: 0, ax: 0, az: 0, gy: 0, gp: 0, gk: 0, id: ++serial, a: new Float32Array(4), b: new Float32Array(4), m: new Float32Array(16), row: -1, pin: false, reach: 1 }; }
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
  /** Turns the place a script asks for into the place a body can have. Changes o. */
  move(w, b, o, K, t, dt, c) {
    const W = this.world, C = W.collide, far = Math.hypot(o.x - c.x, o.z - c.z), leap = Math.hypot(o.x - b.sx, o.z - b.sz), P = W.player, fresh = t - b.seen > .6 || t < b.seen; b.pin = o.pin;
    if (dt === 0 && !fresh) { o.x += b.dx; o.z += b.dz; o.yaw += b.yaw; this.overlay(b, o, K, t); return; } // drawn a second time in the same frame
    b.seen = t;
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
        let dx = _q.x - n.x, dz = _q.z - n.z, d = Math.hypot(dx, dz); if (n.body.pin && n.friend) continue; if (d < 1e-3) { dx = dice(b.id, 1) - .5; dz = .01; d = Math.hypot(dx, dz); }
        if (d < .48) { const k = (.48 - d) / d * (n.body.pin ? 1 : .5); _q.x += dx * k; _q.z += dz * k; }
        if (d < 1.15 && sv > .5) { const s = Math.sin(o.yaw), q = Math.cos(o.yaw), f = -(dx * s + dz * q), l = -(dx * q - dz * s); if (f > 0 && Math.abs(l) < .62) side = l >= 0 ? -1 : 1; } // somebody ahead: which side of me do they pass?
      }
      if (P && P.on && !P.inside && (P.y ?? 0) < 1.2) { const dx = _q.x - P.x, dz = _q.z - P.z, d = Math.hypot(dx, dz) || 1e-3; if (d < .50) { const k = (.50 - d) / d; _q.x += dx * k; _q.z += dz * k; } }
    }
    C.resolve(_q, BODY);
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

  /** Near enough to see eyes: the head follows something, the arms keep out of walls, cars, other people and the own coat. Leaves the pose in K.bake.P. */
  alive(w, b, o, K, two, t, dt, d) {
    const B = K.bake, rig = B.rig, P = B.P; rig.pose(P, B.data, A4, 0, two ? B4 : null, 0, null);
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
    if (d < 9 && !o.lean) {
      const s = Math.sin(o.yaw), q = Math.cos(o.yaw), S = o.s, C = o.pin ? null : W.collide, N = this.neighbours(o.x, o.z, w), me2 = me && me.on && !o.pin ? me : null, touch = K.clips[o.clip].touch || (two && o.mix > .2 ? two.touch : false);
      rig.keep(P, touch, C ? (p, rad) => {
        const X = o.x + (p[0] * q + p[2] * s) * S, Z = o.z + (-p[0] * s + p[2] * q) * S; _q.x = X; _q.z = Z; C.resolve(_q, rad * .7);
        if (p[1] > .5) { for (const v of N) { const dx = _q.x - v.x, dz = _q.z - v.z, l = Math.hypot(dx, dz) || 1e-3; if (l < .19) { _q.x += dx / l * (.19 - l); _q.z += dz / l * (.19 - l); } } if (me2) { const dx = _q.x - me2.x, dz = _q.z - me2.z, l = Math.hypot(dx, dz) || 1e-3; if (l < .30) { _q.x += dx / l * (.30 - l); _q.z += dz / l * (.30 - l); } } }
        const dx = (_q.x - X) / S, dz = (_q.z - Z) / S, m = Math.abs(dx) + Math.abs(dz); if (m < 1e-4) return 0; p[0] += dx * q - dz * s; p[2] += dx * s + dz * q; return m;
      } : null);
    } return true;
  }
}
const _v = new THREE.Vector3();
