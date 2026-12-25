// Draws every pedestrian. Each person's skeleton is baked once into a texture, then the whole crowd is
// a handful of instanced draw calls with smooth blending between animations.
import * as THREE from 'three';
import { paint, skinDepth } from './style.js';

const baked = new Map(); // characters sharing one `clips` object and one `bones` array share one baked texture
const NEAR = 24; // metres: closer people use the detailed model

function bake(person) {
  const known = baked.get(person.clips); if (known && known.bones === person.bones) return known;
  const B = person.bones, nB = B.length, index = Object.fromEntries(B.map((b, i) => [b.name, i]));
  const clips = {}; let rows = 0;
  for (const [k, c] of Object.entries(person.clips)) { clips[k] = { start: rows, frames: c.frames, dur: c.dur, stride: c.stride, once: !!c.once }; rows += c.frames; }
  if (rows > 4096) console.warn('animation texture is', rows, 'rows high; some graphics cards stop at 4096');
  const data = new Float32Array(nB * 3 * rows * 4), one = new THREE.Vector3(1, 1, 1);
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
  const t = new THREE.DataTexture(data, nB * 3, rows, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
  const out = { tex: t, clips, bones: person.bones }; baked.set(person.clips, out); return out;
}
/** The same baked animation for anyone who draws a person outside the crowd: { tex, clips }. */
export const bakePerson = (person) => bake(person);

export class Crowd {
  constructor(scene, people, cap) {
    this.kinds = {}; this.frames = 0; this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sp = new THREE.Sphere(new THREE.Vector3(), 1.3); this.v = {};
    for (const [name, person] of Object.entries(people)) {
      const { tex, clips } = bake(person), mat = paint({ skin: tex }), depth = skinDepth(tex);
      const lods = [0, 1].map((lod) => {
        const max = Math.min(cap, person.cap || cap), g = person.build(lod).geometry(), mesh = new THREE.InstancedMesh(g, mat, max);
        const A = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
        A.setUsage(THREE.DynamicDrawUsage); B.setUsage(THREE.DynamicDrawUsage); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aA', A); g.setAttribute('aB', B);
        mesh.frustumCulled = false; mesh.count = 0; mesh.receiveShadow = true; mesh.castShadow = lod === 0; mesh.customDepthMaterial = depth; scene.add(mesh);
        return { mesh, A: A.array, B: B.array, aA: A, aB: B, n: 0 };
      });
      this.kinds[name] = { clips, lods, radius: person.radius || (name.startsWith('reaper') ? 2.7 : 1.3) }; // how far any part may reach from the chest (a scythe is long)
    }
  }
  /** list: walkers with at(t, out) filling {x,y,z,yaw,clip,phase,clip2,phase2,mix}. phase is 0..1 through the clip.
   *  Optional: out.hide = true skips it this frame, out.s = size, out.lean = sideways tilt over the feet in radians (+ = to their right).
   *  A person may carry `cap` (most of them at once) and `radius` (reach in metres, for culling). Unknown kinds and clips are skipped.
   *  Clips marked `once` hold their last frame at phase 1.
   *  w.over(t, out), when set, runs after at() and may rewrite `out` (clip2 and mix included); it returns true when it did. The lean is then dropped. */
  draw(list, t, camera) {
    // The city's shadow map is drawn once, on the first frame. Stay out of it, or people would leave shadows behind.
    if (this.frames < 2) { this.frames++; return; }
    this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pm);
    for (const k in this.kinds) for (const l of this.kinds[k].lods) l.n = 0;
    const c = camera.position, o = this.v;
    for (const w of list) {
      o.y = 0.15; o.mix = 0; o.clip2 = null; o.hide = false; o.s = 1; o.lean = 0; w.at(t, o, c);
      if (w.over && w.over(t, o)) o.lean = 0;
      if (o.hide) { w.x = undefined; continue; } w.x = o.x; w.z = o.z;
      const d = Math.hypot(o.x - c.x, o.z - c.z), K = this.kinds[w.person]; if (!K || !K.clips[o.clip]) continue;
      this.sp.radius = K.radius * o.s; this.sp.center.set(o.x, o.y + .9, o.z); if (d > 14 && !this.fr.intersectsSphere(this.sp)) continue;
      const L = K.lods[d < NEAR ? 0 : 1], i = L.n; if (i >= L.mesh.instanceMatrix.count) continue; L.n++;
      const m = L.mesh.instanceMatrix.array, j = i * 16, s = Math.sin(o.yaw) * o.s, q = Math.cos(o.yaw) * o.s, lc = Math.cos(o.lean), ls = Math.sin(o.lean);
      m[j] = q * lc; m[j + 1] = o.s * ls; m[j + 2] = -s * lc; m[j + 3] = 0; m[j + 4] = -q * ls; m[j + 5] = o.s * lc; m[j + 6] = s * ls; m[j + 7] = 0; m[j + 8] = s; m[j + 9] = 0; m[j + 10] = q; m[j + 11] = 0; m[j + 12] = o.x; m[j + 13] = o.y; m[j + 14] = o.z; m[j + 15] = 1;
      const two = o.clip2 && K.clips[o.clip2]; this.rows(L.A, i * 4, K.clips[o.clip], o.phase, two ? o.mix : 0);
      if (two) this.rows(L.B, i * 4, two, o.phase2, 0);
    }
    for (const k in this.kinds) for (const l of this.kinds[k].lods) { l.mesh.count = l.n; l.mesh.visible = l.n > 0; l.mesh.instanceMatrix.needsUpdate = true; l.aA.needsUpdate = true; l.aB.needsUpdate = true; }
  }
  rows(a, i, c, ph, mix) {
    if (c.once) { const f = Math.max(0, Math.min(1, ph)) * (c.frames - 1), k = Math.min(c.frames - 2, Math.floor(f)); a[i] = c.start + k; a[i + 1] = c.start + k + 1; a[i + 2] = f - k; a[i + 3] = mix; return; }
    const f = (ph - Math.floor(ph)) * c.frames, k = Math.floor(f) % c.frames; a[i] = c.start + k; a[i + 1] = c.start + (k + 1) % c.frames; a[i + 2] = f - Math.floor(f); a[i + 3] = mix; }
}
