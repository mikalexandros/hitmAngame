// MODELLING KIT. Everything is modelled in code into vertex-coloured geometry, then merged per area.
import * as THREE from 'three';

export function rng(seed) { let a = (seed * 2654435761) >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const _col = new THREE.Color(), cache = new Map();
const lin = (hex) => { let c = cache.get(hex); if (!c) { _col.setHex(hex); cache.set(hex, c = [_col.r, _col.g, _col.b]); } return c; };
/** Mix two palette hexes, returns a hex. */
export const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

class Grow { constructor(T) { this.a = new T(3072); this.n = 0; }
  need(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  out() { return this.a.slice(0, this.n); } }

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * Builder: accumulates triangles. Set the colour with paint(), place things with push()/pop() or at().
 * `skin`, when set to (x,y,z)=>[bone0, weight0, bone1, weight1], is called with each final vertex position (people only); it may name up to four bones, the strongest two first.
 */
export class Builder {
  constructor() {
    this.P = new Grow(Float32Array); this.N = new Grow(Int8Array); this.C = new Grow(Uint16Array); this.F = new Grow(Float32Array);
    this.I = new Grow(Uint32Array); this.S = null; this.S2 = null; this.UV = null;
    this.skin = null; this.count = 0; this.M = new THREE.Matrix4(); this.NM = new THREE.Matrix3(); this.flip = false; this.stack = [];
    this.c = [1, 1, 1]; this.glow = 0; this.gloss = 0;
  }
  get tris() { return this.I.n / 3; }
  /** Current colour. glow = self-light (1 = as bright as paint in sun, >1.3 blooms); gloss 0..1 = sky/street reflection. */
  paint(hex, { glow = 0, gloss = 0, k = 1 } = {}) { const c = lin(hex); this.c = [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)]; this.glow = glow; this.gloss = gloss; return this; }
  /** Enter a local frame: {x,y,z, rx,ry,rz (YXZ order), s | sx,sy,sz}. Negative scale mirrors correctly. */
  push({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sx = s, sy = s, sz = s } = {}) {
    return this.pushM(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz)));
  }
  pushM(m) { this.stack.push(this.M); this.M = this.M.clone().multiply(m); this._upd(); return this; }
  pop() { this.M = this.stack.pop(); this._upd(); return this; }
  _upd() { this.NM.getNormalMatrix(this.M); this.flip = this.M.determinant() < 0; }
  at(t, fn) { this.push(t); fn(this); return this.pop(); }
  /** Frame on a wall from a to b ([x,z] each): local x runs a->b, y up, z points out of the wall. fn(length). */
  wall(a, b, fn, y = 0) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
    this.pushM(new THREE.Matrix4().set(ux, 0, -uz, a[0], 0, 1, 0, y, uz, 0, ux, a[1], 0, 0, 0, 1)); fn(l); return this.pop();
  }
  vert(x, y, z, nx, ny, nz, c = this.c, uv = null) {
    const e = this.M.elements, P = this.P, N = this.N, C = this.C, F = this.F;
    const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
    P.need(3); P.a[P.n++] = X; P.a[P.n++] = Y; P.a[P.n++] = Z;
    const m = this.NM.elements; let a = m[0] * nx + m[3] * ny + m[6] * nz, b = m[1] * nx + m[4] * ny + m[7] * nz, d = m[2] * nx + m[5] * ny + m[8] * nz;
    const l = 127 / (Math.hypot(a, b, d) || 1);
    N.need(4); N.a[N.n++] = Math.round(a * l); N.a[N.n++] = Math.round(b * l); N.a[N.n++] = Math.round(d * l); N.a[N.n++] = 0;
    C.need(4); C.a[C.n++] = c[0] * 65535; C.a[C.n++] = c[1] * 65535; C.a[C.n++] = c[2] * 65535; C.a[C.n++] = 65535;
    F.need(2); F.a[F.n++] = this.glow; F.a[F.n++] = this.gloss;
    if (this.skin) { if (!this.S) this.S = new Grow(Float32Array); const w = this.skin(X, Y, Z), t = (w[1] + (w[3] || 0) + (w[5] || 0) + (w[7] || 0)) || 1; this.S.need(4); const S = this.S; S.a[S.n++] = w[0]; S.a[S.n++] = w[2] || 0; S.a[S.n++] = w[1] / t; S.a[S.n++] = (w[3] || 0) / t;
      if (w.length > 4 && !this.S2) { this.S2 = new Grow(Float32Array); this.S2.need(this.count * 4); this.S2.n = this.count * 4; } // from the first vertex that needs four bones on, everyone has room for them
      if (this.S2) { const Q = this.S2; Q.need(4); Q.a[Q.n++] = (w[5] || 0) / t; Q.a[Q.n++] = (w[7] || 0) / t; Q.a[Q.n++] = w[4] || 0; Q.a[Q.n++] = w[6] || 0; } }
    if (uv) { if (!this.UV) this.UV = new Grow(Float32Array); this.UV.need(2); this.UV.a[this.UV.n++] = uv[0]; this.UV.a[this.UV.n++] = uv[1]; }
    return this.count++;
  }
  tri(i, j, k) { const I = this.I; I.need(3); I.a[I.n++] = i; if (this.flip) { I.a[I.n++] = k; I.a[I.n++] = j; } else { I.a[I.n++] = j; I.a[I.n++] = k; } }
  /** Flat convex polygon. Points counter-clockwise from the front; or pass `out` (rough outward direction) and order won't matter. */
  face(pts, out = null) {
    let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    if (out && dot(n, out) < 0) { pts = pts.slice().reverse(); n = [-n[0], -n[1], -n[2]]; }
    const v = pts.map((p) => this.vert(p[0], p[1], p[2], n[0], n[1], n[2]));
    for (let i = 1; i < v.length - 1; i++) this.tri(v[0], v[i], v[i + 1]);
    return this;
  }
  quad(a, b, c, d, out) { return this.face([a, b, c, d], out); }
  /** Flat rectangle in the local xy plane facing +z. */
  rect(x0, y0, x1, y1, z = 0) {
    const a = this.vert(x0, y0, z, 0, 0, 1), b = this.vert(x1, y0, z, 0, 0, 1), c = this.vert(x1, y1, z, 0, 0, 1), d = this.vert(x0, y1, z, 0, 0, 1);
    this.tri(a, b, c); this.tri(a, c, d); return this;
  }
  /** Box: x,z = centre, y = BOTTOM. ch = chamfer on every edge (use one; bare 90-degree edges look cheap). */
  box({ w, h, d, x = 0, y = 0, z = 0, ch = 0 }) {
    const X = w / 2, Y = h / 2, Z = d / 2, cy = y + Y; ch = Math.min(ch, X * .98, Y * .98, Z * .98);
    const V = (sx, sy, sz, ax) => [x + sx * (ax === 0 ? X : X - ch), cy + sy * (ax === 1 ? Y : Y - ch), z + sz * (ax === 2 ? Z : Z - ch)];
    const s = [-1, 1];
    for (const k of s) {
      this.face([V(k, -1, -1, 0), V(k, 1, -1, 0), V(k, 1, 1, 0), V(k, -1, 1, 0)], [k, 0, 0]);
      this.face([V(-1, k, -1, 1), V(1, k, -1, 1), V(1, k, 1, 1), V(-1, k, 1, 1)], [0, k, 0]);
      this.face([V(-1, -1, k, 2), V(1, -1, k, 2), V(1, 1, k, 2), V(-1, 1, k, 2)], [0, 0, k]);
    }
    if (ch > 0) {
      for (const a of s) for (const b of s) {
        this.face([V(a, b, -1, 0), V(a, b, 1, 0), V(a, b, 1, 1), V(a, b, -1, 1)], [a, b, 0]);
        this.face([V(a, -1, b, 0), V(a, 1, b, 0), V(a, 1, b, 2), V(a, -1, b, 2)], [a, 0, b]);
        this.face([V(-1, a, b, 1), V(1, a, b, 1), V(1, a, b, 2), V(-1, a, b, 2)], [0, a, b]);
        for (const c of s) this.face([V(a, b, c, 0), V(a, b, c, 1), V(a, b, c, 2)], [a, b, c]);
      }
    }
    return this;
  }
  /** Extruded footprint: poly = [[x,z],...] ordered SW,SE,NE,NW... (as BUILDINGS). Concave is fine. */
  prism(poly, y0, y1, { top = true, bottom = false, walls = true } = {}) {
    const n = poly.length;
    if (walls) for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; this.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]]); }
    const cap = (y, dir) => { for (const t of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), [])) this.face(t.map((i) => [poly[i][0], y, poly[i][1]]), [0, dir, 0]); };
    if (top) cap(y1, 1); if (bottom) cap(y0, -1);
    return this;
  }
  /** Outline in local xy (any winding, may be concave), extruded along z, centred on z. */
  extrude(pts, depth, z = 0) {
    let A = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; A += a[0] * b[1] - b[0] * a[1]; }
    if (A < 0) pts = pts.slice().reverse();
    const f = z + depth / 2, k = z - depth / 2;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; this.face([[a[0], a[1], k], [b[0], b[1], k], [b[0], b[1], f], [a[0], a[1], f]]); }
    for (const t of THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), [])) { this.face(t.map((i) => [pts[i][0], pts[i][1], f]), [0, 0, 1]); this.face(t.map((i) => [pts[i][0], pts[i][1], k]), [0, 0, -1]); }
    return this;
  }
  /**
   * Smooth skin through rings (each an array of the same number of [x,y,z] points). The sculpting tool:
   * bodies, coats, heads, limbs, car shells. Winding is fixed automatically.
   * colorAt(ringIndex, pointIndex) may return a hex to override the current colour; flat = faceted shading.
   */
  loft(rings, { capStart = true, capEnd = true, closed = true, flat = false, colorAt = null } = {}) {
    const R = rings.length, n = rings[0].length, seg = closed ? n : n - 1;
    let vol = 0; const c0 = [0, 0, 0]; let cnt = 0;
    for (const r of rings) for (const p of r) { c0[0] += p[0]; c0[1] += p[1]; c0[2] += p[2]; cnt++; }
    c0[0] /= cnt; c0[1] /= cnt; c0[2] /= cnt;
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % n, a = sub(rings[i][j], c0), b = sub(rings[i + 1][j], c0), c = sub(rings[i + 1][k], c0), d = sub(rings[i][k], c0); vol += dot(a, cross(b, c)) + dot(a, cross(c, d)); }
    if (vol < 0) rings = rings.map((r) => r.slice().reverse());
    const src = (j) => (vol < 0 ? n - 1 - j : j), col = (i, j) => { const h = colorAt && colorAt(i, src(j)); return h == null ? this.c : lin(h); };
    if (flat) {
      const keep = this.c;
      for (let i = 0; i < R - 1; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % n; this.c = col(i, j); this.tri3(rings[i][j], rings[i + 1][j], rings[i + 1][k]); this.tri3(rings[i][j], rings[i + 1][k], rings[i][k]); }
      this.c = keep;
    } else {
      const N = rings.map((r) => r.map(() => [0, 0, 0]));
      const acc = (a, b, c, A, B, C) => { const m = cross(sub(b, a), sub(c, a)); for (const t of [A, B, C]) { t[0] += m[0]; t[1] += m[1]; t[2] += m[2]; } };
      for (let i = 0; i < R - 1; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % n; acc(rings[i][j], rings[i + 1][j], rings[i + 1][k], N[i][j], N[i + 1][j], N[i + 1][k]); acc(rings[i][j], rings[i + 1][k], rings[i][k], N[i][j], N[i + 1][k], N[i][k]); }
      const v = rings.map((r, i) => r.map((p, j) => { const m = norm(N[i][j]); return this.vert(p[0], p[1], p[2], m[0], m[1], m[2], col(i, j)); }));
      for (let i = 0; i < R - 1; i++) for (let j = 0; j < seg; j++) { const k = (j + 1) % n; this.tri(v[i][j], v[i + 1][j], v[i + 1][k]); this.tri(v[i][j], v[i + 1][k], v[i][k]); }
    }
    const mid = (r) => { const m = [0, 0, 0]; for (const p of r) { m[0] += p[0] / n; m[1] += p[1] / n; m[2] += p[2] / n; } return m; };
    const cap = (r, inner) => { const m = mid(r), o = sub(m, mid(inner)); for (let j = 0; j < n; j++) { const a = r[j], b = r[(j + 1) % n]; if (Math.hypot(...cross(sub(a, m), sub(b, m))) > 1e-10) this.face([m, a, b], o); } };
    if (closed && capStart) cap(rings[0], rings[1]); if (closed && capEnd) cap(rings[R - 1], rings[R - 2]);
    return this;
  }
  tri3(a, b, c) { const m = cross(sub(b, a), sub(c, a)); if (Math.hypot(...m) < 1e-10) return; const n = norm(m); this.tri(this.vert(...a, ...n), this.vert(...b, ...n), this.vert(...c, ...n)); }
  /** Turned form about the local y axis: profile = [[radius, y], ...]. */
  lathe(profile, seg = 16, { x = 0, z = 0, flat = false } = {}) { return this.loft(profile.map(([r, y]) => ring({ x, y, z, rx: Math.max(r, .0005), n: seg })), { flat }); }
  cyl({ r, r2 = r, h, x = 0, y = 0, z = 0, seg = 12, ch = 0 }) {
    return this.lathe(ch ? [[r - ch, y], [r, y + ch], [r2, y + h - ch], [r2 - ch, y + h]] : [[r, y], [r2, y + h]], seg, { x, z });
  }
  ball({ r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 14, rows = 9 }) {
    const R = []; for (let i = 0; i <= rows; i++) { const a = -Math.PI / 2 + Math.PI * i / rows, k = Math.max(Math.cos(a), .001); R.push(ring({ x, y: y + Math.sin(a) * r * sy, z, rx: r * k * sx, rz: r * k * sz, n: seg })); }
    return this.loft(R, { capStart: false, capEnd: false });
  }
  /** Pipe along points [[x,y,z],...]; r is a number or (t 0..1)=>radius. */
  tube(pts, r, seg = 8, opts) {
    const rad = typeof r === 'function' ? r : () => r, V = pts.map((p) => new THREE.Vector3(...p)); const rings = [];
    let u = null; const q = new THREE.Vector3();
    for (let i = 0; i < V.length; i++) {
      const t = q.subVectors(V[Math.min(i + 1, V.length - 1)], V[Math.max(i - 1, 0)]).normalize().clone();
      if (!u) u = Math.abs(t.y) < .9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      u = u.clone().addScaledVector(t, -u.dot(t)).normalize(); const w = new THREE.Vector3().crossVectors(t, u), k = rad(i / (V.length - 1)), g = [];
      for (let j = 0; j < seg; j++) { const a = j / seg * Math.PI * 2, c = Math.cos(a) * k, s = Math.sin(a) * k; g.push([V[i].x + u.x * c + w.x * s, V[i].y + u.y * c + w.y * s, V[i].z + u.z * c + w.z * s]); }
      rings.push(g);
    }
    return this.loft(rings, opts);
  }
  /**
   * Real modelled window wall, in a wall() frame. Colours are hexes.
   * skip(x0,x1,y0,y1)=>true leaves a cell plain (use signSkip). sill: true or a hex adds chunky window sills. Above flatAbove the glass sits flush to save triangles.
   */
  facade(len, { y0 = 0, y1, floorH = 3.8, bayW = 3.4, pier = .7, spandrel = 1.2, recess = .32, rib = 0, margin = 0, wall, span = wall, glass, frame = null, mull = 1, bar = 0, lit = .1, litCol = 0xffcf87, gloss = .75, seed = 1, skip = null, flatAbove = 75, sill = false }) {
    const rnd = rng(seed), nF = Math.max(1, Math.round((y1 - y0) / floorH)), fh = (y1 - y0) / nF, nB = Math.max(1, Math.round((len - 2 * margin) / bayW)), bw = (len - 2 * margin) / nB, gl = Array.isArray(glass) ? glass : [glass];
    this.paint(wall);
    for (let i = 0; i <= nB; i++) {
      const x0 = i === 0 ? 0 : margin + i * bw - pier / 2, x1 = i === nB ? len : margin + i * bw + pier / 2; this.rect(x0, y0, x1, y1, rib);
      if (rib > 0) { this.face([[x0, y0, 0], [x0, y0, rib], [x0, y1, rib], [x0, y1, 0]], [-1, 0, 0]); this.face([[x1, y0, 0], [x1, y0, rib], [x1, y1, rib], [x1, y1, 0]], [1, 0, 0]); }
    }
    for (let f = 0; f < nF; f++) for (let i = 0; i < nB; i++) {
      const x0 = margin + i * bw + pier / 2, x1 = margin + (i + 1) * bw - pier / 2, a = y0 + f * fh, b = a + spandrel, c = a + fh;
      if (skip && skip(x0, x1, a, c)) { this.paint(span); this.rect(x0, a, x1, c); continue; }
      this.paint(span); this.rect(x0, a, x1, b);
      const near = a < flatAbove, deep = near ? recess : .02, on = rnd() < (lit > 0 ? Math.min(.66, .14 + lit * 1.6) : 0), g = gl[Math.floor(rnd() * gl.length)], k = .78 + rnd() * .44, w = x1 - x0, H = c - b;
      const warm = [litCol, 0xffb45c, 0xffe0a8][Math.floor(rnd() * 3)];
      if (on) this.paint(warm, { glow: .5 + rnd() * .4, gloss: gloss * .25, k: .72 }); else this.paint(g, { gloss, k });
      this.rect(x0, b, x1, c, -deep);
      // Drawn windows: a blind pulled to its own height, or one slanting stroke of reflected sky.
      const what = rnd(), pull = .22 + rnd() * .5;
      if (what < .30 && w > .5 && w < 4.5) { this.paint([0xe6dac2, 0xb98f66, 0xf0e3c6][Math.floor(rnd() * 3)], { k: on ? .95 : .72, glow: on ? .22 : 0 }); this.rect(x0 + .05, c - H * pull, x1 - .05, c, -deep + (near ? .025 : .05)); }
      else if (what < 0) { const z = -deep + .02, s0 = x0 + w * (.08 + rnd() * .3), t = w * (.12 + rnd() * .16), sl = Math.min(w * .3, H * .35); this.paint(0x8b949a, { gloss: gloss * .5, k: .82 }); this.face([[s0, b, z], [s0 + t, b, z], [s0 + t + sl, c, z], [s0 + sl, c, z]]); }
      if (near) {
        this.paint(span, { k: .72 });
        this.face([[x0, b, 0], [x0, b, -deep], [x0, c, -deep], [x0, c, 0]], [1, 0, 0]); this.face([[x1, b, 0], [x1, b, -deep], [x1, c, -deep], [x1, c, 0]], [-1, 0, 0]);
        this.face([[x0, c, 0], [x1, c, 0], [x1, c, -deep], [x0, c, -deep]], [0, -1, 0]);
        if (sill && w > .8) { const o = .05, d = Math.max(.14, rib + .1), h = .2; this.paint(sill === true ? 0xd9ccb4 : sill); // chunky sill, throws the eye a clean light line
          this.rect(x0 - o, b - h, x1 + o, b, d); this.face([[x0 - o, b, d], [x1 + o, b, d], [x1 + o, b, -deep], [x0 - o, b, -deep]], [0, 1, 0]); this.face([[x0 - o, b - h, d], [x1 + o, b - h, d], [x1 + o, b - h, 0], [x0 - o, b - h, 0]], [0, -1, 0]);
        } else this.face([[x0, b, 0], [x1, b, 0], [x1, b, -deep], [x0, b, -deep]], [0, 1, 0]);
      }
      if (frame != null) {
        this.paint(frame, { gloss: .15 }); const fw = .07, z = -deep + .06;
        for (let m = 1; m <= mull; m++) { const x = x0 + (x1 - x0) * m / (mull + 1); this.rect(x - fw, b, x + fw, c, z); }
        for (let m = 1; m <= bar; m++) { const y = b + (c - b) * m / (bar + 1); this.rect(x0, y - fw, x1, y + fw, z); }
      }
    }
    return this;
  }
  /** Ledge / cornice / belt course along a wall() frame. */
  band(len, y, { h = .5, d = .35, ch = .06, over = 0 }) { return this.box({ w: len + over * 2, h, d: d + .1, x: len / 2, y, z: d / 2 - .05, ch }); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.P.out(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.N.out(), 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.C.out(), 4, true));
    g.setAttribute('fx', new THREE.BufferAttribute(this.F.out(), 2));
    if (this.S) g.setAttribute('aSkin', new THREE.BufferAttribute(this.S.out(), 4));
    if (this.S2) g.setAttribute('aSkin2', new THREE.BufferAttribute(this.S2.out(), 4));
    if (this.UV) g.setAttribute('uv', new THREE.BufferAttribute(this.UV.out(), 2));
    g.setIndex(new THREE.BufferAttribute(this.I.out(), 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Horizontal loop for loft(): superellipse. pow 2 = ellipse, 3-5 = boxier. front/back scale the +z/-z half; tilt leans the ring in z per x/z. */
export function ring({ x = 0, y = 0, z = 0, rx, rz = rx, n = 16, pow = 2, front = 1, back = 1, dy = null }) {
  const o = []; for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / pow;
    const px = Math.sign(c) * Math.abs(c) ** e * rx, pz = Math.sign(s) * Math.abs(s) ** e * rz * (s > 0 ? front : back);
    o.push([x + px, y + (dy ? dy(px, pz, a) : 0), z + pz]);
  } return o;
}

/** skip function for facade(): true where a cell overlaps one of building b's signs on wall w. du = u offset of the wall() frame, pad = extra metres. */
export const signSkip = (b, w, du = 0, pad = .3) => (x0, x1, y0, y1) => b.signs.some((s) => s[0] === w && x1 + du > s[1] - pad && x0 + du < s[2] + pad && y1 > s[3] - pad && y0 < s[4] + pad);

/** Small printed things (street names, menus, plates). One shared atlas. draw(ctx2d, pw, ph) paints the artwork once per key. */
export class Decals {
  constructor(size = 2048) { this.size = size; this.cv = document.createElement('canvas'); this.cv.width = this.cv.height = size; this.g = this.cv.getContext('2d'); this.map = new Map(); this.x = 4; this.y = 4; this.row = 0; this.b = new Builder(); }
  art(key, pw, ph, draw) {
    let r = this.map.get(key); if (r) return r;
    if (this.x + pw + 4 > this.size) { this.x = 4; this.y += this.row + 6; this.row = 0; }
    if (this.y + ph > this.size) { console.warn('decal atlas full:', key); return this.map.values().next().value; }
    this.g.save(); this.g.translate(this.x, this.y); this.g.beginPath(); this.g.rect(0, 0, pw, ph); this.g.clip(); draw(this.g, pw, ph); this.g.restore();
    const S = this.size; r = [(this.x + 1) / S, 1 - (this.y + ph - 1) / S, (this.x + pw - 1) / S, 1 - (this.y + 1) / S]; this.map.set(key, r); this.x += pw + 6; this.row = Math.max(this.row, ph); return r;
  }
  /** Place art of size w x h metres, centred, facing local +z of frame t (a push() object, or a Matrix4). Transparent pixels cut out. */
  place(t, w, h, r, { glow = 0, gloss = 0 } = {}) {
    const b = this.b; t.isMatrix4 ? b.pushM(t) : b.push(t); b.paint(0xffffff, { glow, gloss }); const X = w / 2, Y = h / 2;
    const i = b.vert(-X, -Y, 0, 0, 0, 1, b.c, [r[0], r[1]]), j = b.vert(X, -Y, 0, 0, 0, 1, b.c, [r[2], r[1]]), k = b.vert(X, Y, 0, 0, 0, 1, b.c, [r[2], r[3]]), l = b.vert(-X, Y, 0, 0, 0, 1, b.c, [r[0], r[3]]);
    b.tri(i, j, k); b.tri(i, k, l); b.pop(); return this;
  }
  texture() { const t = new THREE.CanvasTexture(this.cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
}
export const FONT = '"Overpass", "Highway Gothic", "Arial Narrow", Arial, sans-serif';
