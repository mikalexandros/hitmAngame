// ABDUCTED. Three places to wake up in, each modelled, lit and animated in code:
//   cell    smaller sister of the bunker: work the old lock loose, or somebody kicks the door in. It stands behind one of the six doors of
//           city/hideout.js, so its door opens straight onto that pavement
//   coffin  underground: shoot the lid, soil pours in, dig up and climb out, or run out of air
//   van     closed loading bay with a wall of monitors: the target of this round, live and from all round, and the street it stands in; only free() opens it
//
// const c = startCaptivity({ ctx, seed, kind, ammo, vanSpot:[x,z,yaw], target, targetKind, hideout })
//   hideout     cell only: number of the door in HIDEOUTS. -1 or left out: a room without a street, which ends in the dark.
//   target      van only: () => ({ x, y, z, yaw, kind }) | null, where the living target is at this moment (y = the ground under them, may be
//               left out). Eight monitors film them there, each from its own side. null: nobody to film, and then the same eight sides are
//               shown of targetKind (a key of PEOPLE) in a studio, so what hangs there is never the wrong person.
//   c.update(t, dt, camera, input)  moves the camera (position and quaternion) and everything in the room.
//       input = { yaw, pitch  radians turned since the last frame, same signs as player.js (yaw + = left, pitch + = up)
//                 press       true on the frame the struggle key or button goes down
//                 hold        true while it stays down (slower, but works on a phone)
//                 move        optional [right, forward] -1..1, used in the cell }
//   c.shoot()  true if a round left the pistol (coffin only; elsewhere the pistol has been taken)
//   c.free()   somebody gets you out          c.hit()  somebody shot the van and it is not open yet: dent and shaft of light
//   c.state    'held' | 'out' | 'dead'. The picture is black by the time it changes.
//   c.outside  true from the moment the cell's door gives: draw the street as well, and take over the camera where it stands on 'out'
//   c.ammo  c.effort 0..1 (how far out you are)  c.pressure 0..1 (how short of breath)
//   c.feeds(renderer, scene, reveal?)  call once a frame BEFORE the main render. Van only, does nothing elsewhere. The street must be
//              visible for it: pass reveal(on) to show and hide it yourself, or leave it out and every top-level thing in the scene is
//              shown for that one picture, except those with userData.off = true.
//   c.feedCam  the camera feeds() will use next (null outside the van). To see people and cars on the monitors, run the city
//              ticks and crowd.draw(..., c.feedCam) with it, and sun.follow(c.feedCam.position.x, .z), before calling feeds().
//   c.dispose()  hides the place again. It also hides itself once update() is no longer called.
// warmCaptivity(ctx, kind) builds a place beforehand. buildVanExterior(ctx) is the van in the street, see the end.
import * as THREE from 'three';
import { PAL, U } from '../style.js';
import { Builder, rng, mix, ring } from '../kit.js';
import { BUILDINGS, CURB, westLine, eastLine, groundY } from '../layout.js';
import { HIDEOUTS } from '../city/hideout.js';
import { interior, renderInto, mirrorFloor, beam, dust, CONCRETE, WOOD, RUSTY } from './room.js';

let Studio = null; import('./bunker.js').then((m) => { Studio = m.Studio; }).catch((e) => console.error(e)); // only needed when there is nobody to film

// ───────────────────────── small maths ─────────────────────────
const PI = Math.PI, TAU = PI * 2, V3 = THREE.Vector3;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ease = (cur, to, rate, dt) => to + (cur - to) * Math.exp(-rate * dt);
const wob = (t, s) => Math.sin(t * 1.31 + s) * .5 + Math.sin(t * 2.17 + s * 1.7) * .3 + Math.sin(t * 3.73 + s * 2.9) * .2;
const hash = (x, y = 0) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const tab = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (x - T[i - 1][0]) / (T[i][0] - T[i - 1][0])); return T[T.length - 1][1]; };

/** A weight on a spring: everything here that rattles, sags, swings or kicks. */
export class Spring {
  constructor(k = 200, c = 16, x = 0) { this.k = k; this.c = c; this.x = x; this.v = 0; this.to = x; }
  step(dt) { const h = dt / 3; for (let i = 0; i < 3; i++) { this.v += (-this.k * (this.x - this.to) - this.c * this.v) * h; this.x += this.v * h; } return this.x; }
  set(x) { this.x = this.to = x; this.v = 0; }
}

// ───────────────────────── sculpting tools ─────────────────────────
/** Smooth skin over a grid of points. The side it shows is voted on with dir(p,i,j); by default away from the middle of each ring. */
function smooth(b, G, { closed = false, dir = null, col = null, uv = null, cap = false } = {}) {
  const R = G.length, n = G[0].length, m = closed ? n : n - 1, N = G.map((r) => r.map(() => [0, 0, 0]));
  const mid = G.map((r) => { const c = [0, 0, 0]; for (const p of r) for (let k = 0; k < 3; k++) c[k] += p[k] / n; return c; });
  const acc = (p, q, r, A, B, C) => { const v = cross(sub(q, p), sub(r, p)); for (const t of [A, B, C]) { t[0] += v[0]; t[1] += v[1]; t[2] += v[2]; } };
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < m; j++) { const k = (j + 1) % n; acc(G[i][j], G[i + 1][j], G[i + 1][k], N[i][j], N[i + 1][j], N[i + 1][k]); acc(G[i][j], G[i + 1][k], G[i][k], N[i][j], N[i + 1][k], N[i][k]); }
  let vote = 0; for (let i = 0; i < R; i++) for (let j = 0; j < n; j++) vote += dot(N[i][j], dir ? dir(G[i][j], i, j) : sub(G[i][j], mid[i]));
  const s = vote < 0 ? -1 : 1;
  const v = G.map((r, i) => r.map((p, j) => b.vert(p[0], p[1], p[2], N[i][j][0] * s, N[i][j][1] * s, N[i][j][2] * s, col ? col(p, i, j) : b.c, uv ? uv(p, i, j) : null)));
  const tri = (p, q, r) => (s > 0 ? b.tri(p, q, r) : b.tri(p, r, q));
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < m; j++) { const k = (j + 1) % n; tri(v[i][j], v[i + 1][j], v[i + 1][k]); tri(v[i][j], v[i + 1][k], v[i][k]); }
  if (cap) for (const [e, f] of cap === 'both' ? [[0, 1], [R - 1, R - 2]] : [[R - 1, R - 2]]) for (let j = 0; j < n; j++) b.face([mid[e], G[e][j], G[e][(j + 1) % n]], sub(mid[e], mid[f]));
}
/** Flat grid with one normal; at(u,v) => point, uv(u,v) => texture place. */
function sheet(b, nu, nv, at, N, uv = null) {
  const id = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const p = at(i / nu, j / nv); id.push(b.vert(p[0], p[1], p[2], N[0], N[1], N[2], b.c, uv ? uv(i / nu, j / nv, p) : null)); }
  const o = at(0, 0), f = dot(cross(sub(at(1, 0), o), sub(at(0, 1), o)), N) > 0, w = nv + 1;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = id[i * w + j], c = id[(i + 1) * w + j], d = id[(i + 1) * w + j + 1], e = id[i * w + j + 1]; if (f) { b.tri(a, c, d); b.tri(a, d, e); } else { b.tri(a, d, c); b.tri(a, e, d); } }
}
/** Cross-section standing across z. */
const sec = (z, cx, cy, hw, ht, pow = 2.5, n = 16) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU, c = Math.cos(a), s = Math.sin(a), e = 2 / pow; return [cx + Math.sign(c) * Math.abs(c) ** e * hw, cy + Math.sign(s) * Math.abs(s) ** e * ht, z]; });
/** Machined bar with cut corners: rows of [z, half width, bottom, top, chamfer]. */
const bar = (b, rows) => b.loft(rows.map(([z, w, y0, y1, c]) => [[w, y0 + c, z], [w, y1 - c, z], [w - c, y1, z], [c - w, y1, z], [-w, y1 - c, z], [-w, y0 + c, z], [c - w, y0, z], [w - c, y0, z]]), { flat: true });
const domes = (b, list, r = .012) => { for (const [x, y] of list) b.at({ x, y, rx: PI / 2 }, () => b.lathe([[r, 0], [r * .8, r * .45], [.001, r * .62]], 8)); };

// ───────────────────────── textures: sawn planks and earth ─────────────────────────
function texture(w, h, fill) {
  const d = new Uint8Array(w * h * 4); fill(d); const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
/** Four different planks side by side, grain running up the texture. */
const plankTexture = () => texture(1024, 512, (d) => {
  for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) {
    const k = x >> 8, u = (x & 255) / 256, v = y / 512, kx = .2 + hash(k, 4) * .6, ky = .2 + hash(k, 5) * .6, dx = (u - kx) / .085, dy = (v - ky) / .07, r = Math.sqrt(dx * dx + dy * dy), knot = Math.exp(-r * r * .55);
    const w = u * (4.2 + k * .5) + Math.sin(v * 5.1 + k * 2) * .42 + Math.sin(v * 12.7 + k) * .13 + Math.sign(u - kx) * knot * 1.5 + k * .37;
    const f = w - Math.floor(w), late = f * f * f * (1 - ss(.94, 1, f)), fibre = noise(x * .55, y * .05 + k * 9), pore = ss(.74, .9, noise(x * .8 + 50, y * .11)), core = 1 - ss(.35, 1.05, r);
    const g = clamp(1 - late * .44 - (fibre - .5) * .26 - pore * .26 - core * .52 - Math.exp(-((r - 1.05) ** 2) * 30) * .25, .05, 1), i = (y * 1024 + x) * 4;
    d[i] = 255 * g; d[i + 1] = 255 * g ** 1.13; d[i + 2] = 255 * g ** 1.32; d[i + 3] = 255;
  }
});
/** Crumbly earth with its small relief drawn in. */
const earthTexture = () => texture(512, 512, (d) => {
  const S = 512, H = new Float32Array(S * S), n = (x, y, p) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), q = (a, c) => hash(a % p, c % p + p); return lerp(lerp(q(i, j), q(i + 1, j), u), lerp(q(i, j + 1), q(i + 1, j + 1), u), v); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = n(x / 64, y / 64, 8), b = n(x / 21.333, y / 21.333, 24), c = n(x / 8, y / 8, 64), e = n(x / 3.2, y / 3.2, 160); H[y * S + x] = a * .8 + Math.abs(b - .5) * 1.1 + Math.abs(c - .5) * .75 + e * .22; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const h = H[y * S + x], r = H[((y + 2) % S) * S + (x + 1) % S], g = clamp(.30 + (h - r) * 1.5 + (h - .6) * .42 + (hash(x >> 1, y >> 1) > .992 ? .28 : 0), .05, 1), i = (y * S + x) * 4;
    d[i] = 255 * g; d[i + 1] = 255 * g * .95; d[i + 2] = 255 * g * .88; d[i + 3] = 255;
  }
});

// ───────────────────────── hands ─────────────────────────
// A right hand: wrist at the origin, fingers along +z, back of the hand +y, thumb side +x. The left is its mirror image.
// Every pose has the same points, so poses melt into each other instead of snapping.
const FINGERS = [[.0300, .090, [.044, .027, .021], .0094], [.0105, .096, [.049, .031, .022], .0097], [-.0095, .092, [.045, .029, .022], .0092], [-.0280, .083, [.035, .022, .019], .0081]];
const POSES = {
  relax: { curl: [[.25, .35, .20], [.30, .40, .25], [.35, .42, .25], [.40, .45, .25]], spread: [.07, .01, -.05, -.13], thumb: [[.018, -.006, .020], [.042, -.014, .048], [.055, -.020, .076], [.059, -.026, .103]] },
  claw: { curl: [[.42, .78, .50], [.46, .84, .52], [.48, .82, .52], [.52, .76, .50]], spread: [.17, .04, -.09, -.24], thumb: [[.018, -.008, .020], [.046, -.022, .042], [.060, -.042, .065], [.055, -.062, .082]] },
  fist: { curl: [[1.36, 1.68, .90], [1.38, 1.70, .90], [1.38, 1.70, .90], [1.36, 1.66, .90]], spread: [.02, 0, -.01, -.03], thumb: [[.018, -.008, .020], [.036, -.030, .046], [.026, -.047, .066], [.002, -.049, .075]] },
  grip: { curl: [[.60, 1.62, .74], [.61, 1.66, .72], [.61, 1.66, .72], [.60, 1.62, .72]], spread: [.01, 0, 0, -.02], thumb: [[.018, -.006, .022], [.030, -.036, .044], [.033, -.056, .076], [.034, -.056, .104]] },
  trigger: { curl: [[.46, .98, .42], [.61, 1.66, .72], [.61, 1.66, .72], [.60, 1.62, .72]], spread: [.03, 0, 0, -.02], thumb: [[.018, -.006, .022], [.030, -.036, .044], [.033, -.056, .076], [.034, -.056, .104]] },
};
/** Round pipe along points that never twists; returns its frames so nails can sit on it. */
function pipe(b, pts, rad, n, col) {
  let u = null; const F = pts.map((p, i) => {
    const t = unit(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)])); if (!u) u = [1, 0, 0];
    const k = dot(u, t); u = unit([u[0] - t[0] * k, u[1] - t[1] * k, u[2] - t[2] * k]); return { p, u, w: cross(t, u), r: rad[i] };
  });
  smooth(b, F.map((f) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a) * f.r, s = Math.sin(a) * f.r; return [f.p[0] + f.u[0] * c + f.w[0] * s, f.p[1] + f.u[1] * c + f.w[1] * s, f.p[2] + f.u[2] * c + f.w[2] * s]; })), { closed: true, col: col ? (p, i, j) => col(i, j) : null });
  return F;
}
function nail(b, F, i0, i1, face) {
  const G = []; for (let i = i0; i <= i1; i++) { const f = F[i], m = Math.atan2(dot(face, f.w), dot(face, f.u)); G.push([-.68, -.36, 0, .36, .68].map((a) => { const c = Math.cos(m + a), s = Math.sin(m + a), r = f.r * 1.045 + .0002; return [f.p[0] + (f.u[0] * c + f.w[0] * s) * r, f.p[1] + (f.u[1] * c + f.w[1] * s) * r, f.p[2] + (f.u[2] * c + f.w[2] * s) * r]; })); }
  smooth(b, G, { dir: (p, i) => sub(p, F[i0 + i].p) });
}
const lin = (hex, k = 1) => { const c = new THREE.Color(hex); return [Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)]; };
/** dirty: false, true, or 'glove' for a hand in thin dark leather (what you wear in the street). */
function handGeometry(side, pose, wear) {
  const glove = wear === 'glove', dirty = wear && !glove, b = new Builder(), skin = glove ? mix(PAL.soot, PAL.umber, .45) : mix(PAL.skinA, PAL.skinB, .35), base = lin(dirty ? mix(skin, PAL.umber, .28) : skin), warm = lin(dirty ? mix(skin, PAL.umber, .62) : mix(skin, PAL.brick, .22)); b.push({ sx: side });
  const blend = (k) => [lerp(base[0], warm[0], k), lerp(base[1], warm[1], k), lerp(base[2], warm[2], k)];
  // Coat sleeve with a few soft folds, shirt cuff, wrist.
  b.paint(PAL.soot, { k: 1.15 }); const S = [];
  for (let i = 0; i <= 11; i++) { const f = i / 11, w = Math.sin(i * 2.05) * .0019 + Math.sin(i * 3.9 + 1) * .0011; S.push(sec(lerp(-.36, -.034, f), Math.sin(i * 1.4) * .0012, -.002, lerp(.051, .0365, f) + w, lerp(.048, .0315, f) + w, 2.2, 18)); }
  S.push(sec(-.0315, 0, -.002, .0350, .0300, 2.2, 18), sec(-.036, 0, -.002, .0310, .0262, 2.2, 18)); smooth(b, S, { closed: true });
  b.paint(PAL.bone, { k: .8 }); smooth(b, [sec(-.075, 0, -.001, .0312, .0258, 2.2, 18), sec(-.021, 0, -.001, .0318, .0262, 2.2, 18), sec(-.0195, 0, -.001, .0305, .0250, 2.2, 18), sec(-.026, 0, -.001, .0282, .0225, 2.2, 18)], { closed: true });
  // Palm and back of the hand in one skin, with the knuckles raised under it.
  b.paint(skin, { gloss: .06 });
  const palm = [[-.06, .0258, .0180], [-.02, .0260, .0182], [0, .0274, .0188], [.016, .0322, .0196], [.036, .0392, .0194], [.058, .0424, .0174], [.076, .0424, .0150], [.090, .0402, .0118], [.100, .0355, .0074], [.103, .0290, .0030]].map(([z, w, h]) => sec(z, 0, -.0005, w, h, 2.7, 24));
  palm.forEach((r, i) => { const k = [0, 0, 0, 0, .15, .4, .85, 1, .6, 0][i]; for (const p of r) if (p[1] > 0) { for (const f of FINGERS) p[1] += .0030 * k * Math.exp(-(((p[0] - f[0]) / .0062) ** 2)); p[1] -= .0012 * k * ss(.4, 1, 1 - Math.abs(p[0]) / .04); } else if (i > 3 && i < 8) p[1] += .0032 * Math.exp(-((p[0] / .017) ** 2)); });
  smooth(b, palm, { closed: true, cap: true, col: (p, i) => blend(i === 7 && p[1] > .008 ? .8 : i > 5 && p[1] > 0 ? .35 : p[1] < -.006 ? .25 : 0) });
  // Fingers: the curl is worked out along the length so every joint bends round.
  FINGERS.forEach(([x, z, L, r], f) => {
    const T = L[0] + L[1] + L[2], at = [0, L[0], L[0] + L[1]], C = pose.curl[f], yaw = pose.spread[f], st = [-.016, -.004, .006, L[0] * .35, L[0] * .7, L[0] - .007, L[0], L[0] + .007, L[0] + L[1] * .5, at[2] - .006, at[2], at[2] + .006, T - r * 1.05, T - r * .62, T - r * .30, T - r * .10, T - r * .015];
    const pts = [], rad = []; let p = [x - Math.sin(yaw) * .016, .0022, z - .016], s = st[0];
    for (const e of st) {
      const h = (e - s) / 5; for (let k = 0; k < 5; k++) { const m = s + h * (k + .5); let a = 0; for (let j = 0; j < 3; j++) a += C[j] * ss(at[j] - .0085, at[j] + .0085, m); p = [p[0] + Math.sin(yaw) * Math.cos(a) * h, p[1] - Math.sin(a) * h, p[2] + Math.cos(yaw) * Math.cos(a) * h]; }
      s = e; const q = clamp((e - (T - r)) / r), j = Math.exp(-(((e - at[1]) / .007) ** 2)) + Math.exp(-(((e - at[2]) / .006) ** 2)) * .7;
      pts.push(p); rad.push(r * (1 - .17 * Math.max(0, e) / T) * (1 + .065 * j) * Math.sqrt(Math.max(.015, 1 - q * q)));
    }
    const F = pipe(b, pts, rad, 10, (i, j) => blend((i === 6 || i === 10) && j > 0 && j < 5 ? .55 : i > 12 ? .75 : 0));
    if (glove) return; b.paint(mix(PAL.skinB, PAL.cream, .3), { gloss: .3, k: dirty ? .6 : .95 }); nail(b, F, 12, 14, F[13].w); b.paint(skin, { gloss: .06 });
  });
  const curve = new THREE.CatmullRomCurve3(pose.thumb.map((q) => new V3(q[0], q[1], q[2])), false, 'centripetal'), pts = [], rad = [];
  for (let i = 0; i <= 14; i++) { const u = i < 11 ? i / 10 * .86 : [.905, .95, .98, .998][i - 11], q = curve.getPoint(u), e = clamp((u - .86) / .14); pts.push([q.x, q.y, q.z]); rad.push(tab([[0, .0150], [.3, .0140], [.55, .0108], [.64, .0112], [.86, .0100], [1, .0098]], u) * Math.sqrt(Math.max(.015, 1 - e * e))); }
  const F = pipe(b, pts, rad, 10, (i) => blend(i > 10 ? .7 : i === 7 ? .35 : 0));
  if (!glove) { b.paint(mix(PAL.skinB, PAL.cream, .3), { gloss: .3, k: dirty ? .6 : .95 }); nail(b, F, 9, 11, unit([.75, .55, .1])); } b.pop(); return b.geometry();
}
export class Hand {
  constructor(mat, side, poses, dirty = false) {
    const G = poses.map((p) => handGeometry(side, POSES[p], dirty)); this.names = poses; this.side = side;
    this.P = G.map((g) => g.attributes.position.array.slice()); this.N = G.map((g) => g.attributes.normal.array.slice());
    this.mesh = new THREE.Mesh(G[0], mat); this.mesh.frustumCulled = false; this.k = -1; this.a = this.b = 0; G[0].attributes.position.setUsage(THREE.DynamicDrawUsage); G[0].attributes.normal.setUsage(THREE.DynamicDrawUsage);
  }
  /** Blend from pose a to pose b. */
  pose(a, b, k) {
    const i = this.names.indexOf(a), j = this.names.indexOf(b); if (i === this.a && j === this.b && Math.abs(k - this.k) < .002) return; this.a = i; this.b = j; this.k = k;
    const g = this.mesh.geometry.attributes, p = g.position.array, n = g.normal.array, A = this.P[i], B = this.P[j], M = this.N[i], N = this.N[j];
    for (let q = 0; q < p.length; q++) p[q] = A[q] + (B[q] - A[q]) * k; for (let q = 0; q < n.length; q++) n[q] = M[q] + (N[q] - M[q]) * k;
    g.position.needsUpdate = g.normal.needsUpdate = true;
  }
}
/** Closes a hand round an upright bar standing at the parent's origin (+z ahead, +y up, +x to the left). */
export const wrap = (h, y) => { h.mesh.position.set(-.031 * h.side, y, -.098); h.mesh.rotation.set(0, 0, h.side * PI / 2); };

// ───────────────────────── pistol ─────────────────────────
// Muzzle along +z, up is +y, +x its left side.
export function pistol(mat) {
  const g = new THREE.Group(), f = new Builder(), s = new Builder(), steel = { gloss: .55 };
  s.paint(PAL.soot, { gloss: .5, k: 1.25 }); bar(s, [[-.0365, .0112, .002, .0285, .0055], [-.0335, .0128, .0005, .0305, .0055], [.1285, .0128, .0005, .0305, .0055], [.1345, .0114, .002, .0285, .006]]);
  s.paint(PAL.ink, { gloss: .3 }); for (let i = 0; i < 6; i++) for (const x of [-1, 1]) s.box({ w: .0014, h: .0205, d: .0021, x: x * .0126, y: .005, z: -.0275 + i * .0046, ch: .0004 }); for (let i = 0; i < 4; i++) for (const x of [-1, 1]) s.box({ w: .0014, h: .0190, d: .0021, x: x * .0126, y: .006, z: .098 + i * .0046, ch: .0004 });
  s.paint(PAL.steel, steel).box({ w: .0125, h: .0085, d: .035, x: -.0072, y: .0225, z: .047, ch: .001 }); s.paint(PAL.ink).box({ w: .0040, h: .0050, d: .012, x: -.0115, y: .0215, z: .0255, ch: .0008 });
  s.paint(PAL.steel, steel).at({ z: .1280, y: .0165, rx: PI / 2 }, () => s.lathe([[.0074, 0], [.0074, .0085], [.0058, .0092], [.0050, .0065]], 16)); s.paint(PAL.ink).at({ z: .1352, y: .0165, rx: PI / 2 }, () => s.lathe([[.0051, 0], [.0002, .0003]], 12));
  s.paint(PAL.ink, { gloss: .2 }); for (const x of [-1, 1]) s.box({ w: .0062, h: .0062, d: .0085, x: x * .0050, y: .0300, z: -.0275, ch: .0009 }); s.box({ w: .0038, h: .0066, d: .0085, y: .0300, z: .1215, ch: .0009 });
  s.paint(PAL.cream, { glow: .22 }); for (const [x, z] of [[-.0050, -.0320], [.0050, -.0320], [0, .1170]]) s.at({ x, y: .0337, z, ry: PI }, () => s.rect(-.0010, -.0010, .0010, .0010));
  f.paint(PAL.ink, { gloss: .22, k: 1.5 }); bar(f, [[-.0350, .0098, -.0125, .0004, .003], [-.0310, .0119, -.0145, .0004, .003], [.1060, .0119, -.0140, .0004, .003], [.1130, .0100, -.0105, .0004, .003]]);
  for (let i = 0; i < 3; i++) f.box({ w: .0220, h: .0028, d: .0052, y: -.0166, z: .078 + i * .0098, ch: .0008 });
  f.tube([[0, -.012, .0700], [0, -.026, .0716], [0, -.0372, .0660], [0, -.0402, .0545], [0, -.0402, .0390], [0, -.0372, .0260], [0, -.0310, .0190]], .0030, 8);
  f.paint(PAL.soot, { gloss: .5 }).tube([[0, -.010, .0450], [0, -.018, .0425], [0, -.026, .0424], [0, -.0325, .0452]], (t) => .0030 - t * .0008, 8);
  f.paint(PAL.ink, { gloss: .10, k: 1.7 }); f.loft([[-.004, -.007, .0122, .0262], [-.020, -.0085, .0136, .0250], [-.038, -.0110, .0147, .0252], [-.060, -.0150, .0152, .0258], [-.082, -.0190, .0150, .0256], [-.100, -.0222, .0152, .0262]].map(([y, z, rx, rz]) => ring({ y, z, rx, rz, n: 20, pow: 3 })));
  f.paint(PAL.soot, { gloss: .3 }); f.loft([[-.099, .0158, .0270], [-.1035, .0164, .0282], [-.1085, .0150, .0268]].map(([y, rx, rz]) => ring({ y, z: -.0220, rx, rz, n: 20, pow: 3 })));
  f.tube([[0, -.004, -.026], [0, -.0050, -.0375], [0, -.0085, -.0430]], (t) => .0092 - t * .0045, 8); for (const x of [-1, 1]) f.box({ w: .0024, h: .0050, d: .019, x: x * .0126, y: -.0085, z: .0330, ch: .0008 });
  const slide = new THREE.Mesh(s.geometry(), mat); g.add(new THREE.Mesh(f.geometry(), mat), slide);
  // Fire at the muzzle: a hot core and ragged tongues.
  const e = new Builder(), rnd = rng(88); e.paint(mix(PAL.lamp, PAL.white, .5), { glow: 2.4 }).loft([[0, .004], [.012, .013], [.030, .012], [.060, .004], [.075, .0005]].map(([z, r]) => sec(z, 0, 0, r, r, 2, 8)));
  e.paint(mix(PAL.lamp, PAL.ochre, .5), { glow: 1.7 }); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + rnd() * .6, l = .028 + rnd() * .030, c = Math.cos(a), q = Math.sin(a); e.tube([[c * .005, q * .005, .004], [c * l * .55, q * l * .55, .014 + rnd() * .012], [c * l, q * l, .026 + rnd() * .02]], (t) => .0052 * (1 - t) + .0003, 6); }
  const fire = new THREE.Mesh(e.geometry(), mat); fire.position.set(0, .0165, .137); fire.visible = false; g.add(fire);
  return { group: g, slide, fire };
}

// ───────────────────────── loose things: clods, splinters, dust ─────────────────────────
class Debris {
  constructor(stage, geo, mat, n, { bounce = .18, sink = .3 } = {}) {
    this.n = n; this.i = 0; this.P = new Float32Array(n * 3); this.V = new Float32Array(n * 3); this.A = new Float32Array(n * 5); this.S = new Float32Array(n * 3); this.on = new Uint8Array(n); this.bounce = bounce; this.sink = sink;
    this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceMatrix.array.fill(0); stage.group.add(this.mesh); this.alive = false;
  }
  clear() { this.on.fill(0); this.mesh.instanceMatrix.array.fill(0); this.mesh.instanceMatrix.needsUpdate = true; this.alive = false; }
  add(x, y, z, vx, vy, vz, s, long = 1) {
    const i = this.i, k = i * 3, a = i * 5, r = Math.random; this.i = (i + 1) % this.n; this.on[i] = 1; this.alive = true; this.P[k] = x; this.P[k + 1] = y; this.P[k + 2] = z; this.V[k] = vx; this.V[k + 1] = vy; this.V[k + 2] = vz;
    this.S[k] = s * (.7 + r() * .6); this.S[k + 1] = s * (.7 + r() * .6); this.S[k + 2] = s * (.8 + r() * .5) * long;
    const u = r() * 2 - 1, q = r() * TAU, w = Math.sqrt(1 - u * u); this.A[a] = w * Math.cos(q); this.A[a + 1] = u; this.A[a + 2] = w * Math.sin(q); this.A[a + 3] = r() * TAU; this.A[a + 4] = (r() - .5) * 16;
  }
  /** floor(x,z) => height; keep = {x,y,z,r}: a ball nothing may enter (the player's face); half(z) => half width of the space. */
  step(dt, floor, keep = null, half = null) {
    if (!this.alive) return; const { P, V, A, S, on } = this, m = this.mesh.instanceMatrix.array;
    for (let i = 0; i < this.n; i++) {
      if (!on[i]) continue; const k = i * 3, a = i * 5;
      if (on[i] === 1) {
        V[k + 1] -= 9.8 * dt; P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt; A[a + 3] += A[a + 4] * dt;
        if (keep) { const x = P[k] - keep.x, y = P[k + 1] - keep.y, z = P[k + 2] - keep.z, d = Math.sqrt(x * x + y * y + z * z), r = keep.r; if (d < r) { const h = Math.sqrt(x * x + z * z) || .001, w = Math.sqrt(Math.max(0, r * r - y * y)); P[k] = keep.x + x / h * w; P[k + 2] = keep.z + z / h * w; V[k] += x / h * .5; V[k + 2] += z / h * .5; } }
        if (half) { const w = half(P[k + 2]) - .02; if (Math.abs(P[k]) > w) { P[k] = Math.sign(P[k]) * w; V[k] *= -.3; } }
      }
      const f = floor(P[k], P[k + 2]) + S[k + 1] * (1 - this.sink);
      if (on[i] === 2) P[k + 1] = ease(P[k + 1], f, 10, dt);
      else if (P[k + 1] < f) { P[k + 1] = f; if (V[k + 1] < -.5) { V[k + 1] *= -this.bounce; V[k] *= .55; V[k + 2] *= .55; A[a + 4] *= .5; } else on[i] = 2; }
      const x = A[a], y = A[a + 1], z = A[a + 2], c = Math.cos(A[a + 3]), s = Math.sin(A[a + 3]), t = 1 - c, j = i * 16, sx = S[k], sy = S[k + 1], sz = S[k + 2];
      m[j] = (t * x * x + c) * sx; m[j + 1] = (t * x * y + s * z) * sx; m[j + 2] = (t * x * z - s * y) * sx; m[j + 4] = (t * x * y - s * z) * sy; m[j + 5] = (t * y * y + c) * sy; m[j + 6] = (t * y * z + s * x) * sy; m[j + 8] = (t * x * z + s * y) * sz; m[j + 9] = (t * y * z - s * x) * sz; m[j + 10] = (t * z * z + c) * sz;
      m[j + 12] = P[k]; m[j + 13] = P[k + 1]; m[j + 14] = P[k + 2]; m[j + 15] = 1;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
/** Soft dust. `light` = how bright the air is right now. */
class Puffs {
  constructor(stage, n, hex) {
    this.n = n; this.i = 0; this.P = new Float32Array(n * 3); this.F = new Float32Array(n * 2); this.V = new Float32Array(n * 3); this.T = new Float32Array(n * 4); const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.aP = new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('puff', this.aF = new THREE.BufferAttribute(this.F, 2).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uC: { value: new THREE.Color(hex) }, uL: { value: .1 }, uPx: { value: 900 } },
      vertexShader: `attribute vec2 puff; uniform float uPx; varying float vA; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; float z=max(-m.z,.05); gl_PointSize=min(puff.x*projectionMatrix[1][1]*uPx*.5/z,uPx*.8); vA=puff.y*smoothstep(.17,.42,-m.z); }`,
      fragmentShader: `uniform vec3 uC; uniform float uL; varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2., a=max(1.-r,0.); a=a*a*(3.-2.*a)*vA; if(a<.002) discard; gl_FragColor=vec4(uC*uL,a); }`,
    });
    const p = new THREE.Points(g, this.mat); p.frustumCulled = false; p.renderOrder = 4; stage.group.add(p); this.low = stage.ctx.low; this.alive = false;
  }
  clear() { this.T.fill(0); this.F.fill(0); this.aF.needsUpdate = true; }
  add(x, y, z, count, speed, size, life, alpha, dx = 0, dy = 0, dz = 0, wide = .02) {
    const r = () => Math.random() - .5; this.alive = true;
    for (let c = 0; c < count; c++) { const i = this.i, k = i * 3, q = i * 4; this.i = (i + 1) % this.n; this.P[k] = x + r() * wide * 2; this.P[k + 1] = y + r() * wide * 2; this.P[k + 2] = z + r() * wide * 2; this.V[k] = dx + r() * speed; this.V[k + 1] = dy + r() * speed; this.V[k + 2] = dz + r() * speed; this.T[q] = this.T[q + 1] = life * (.6 + Math.random() * .8); this.T[q + 2] = size * (.6 + Math.random() * .8); this.T[q + 3] = alpha * (.6 + Math.random() * .6); }
  }
  step(dt, light) {
    this.mat.uniforms.uL.value = light; if (!this.alive) return; this.mat.uniforms.uPx.value = innerHeight * Math.min(devicePixelRatio || 1, this.low ? 1.25 : 1.6); const { P, V, T, F } = this, d = Math.exp(-dt * 2.6);
    for (let i = 0; i < this.n; i++) { const q = i * 4, k = i * 3; if (T[q] <= 0) { F[i * 2 + 1] = 0; continue; } T[q] -= dt; const a = 1 - T[q] / T[q + 1]; V[k] *= d; V[k + 1] = V[k + 1] * d - .02 * dt; V[k + 2] *= d; P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt; F[i * 2] = T[q + 2] * (.35 + 1.25 * Math.sqrt(clamp(a))); F[i * 2 + 1] = T[q + 3] * ss(0, .12, a) * (1 - ss(.35, 1, a)); }
    this.aP.needsUpdate = this.aF.needsUpdate = true;
  }
}

// ───────────────────────── the frame every place shares ─────────────────────────
const NONE = {}, _v = new V3(), _w = new V3();
class Stage {
  constructor(ctx, name, at, light) {
    this.ctx = ctx; this.at = new V3(at[0], at[1], at[2]); const g = this.group = new THREE.Group(); g.name = `captive-${name}`; g.position.copy(this.at); g.visible = false; ctx.scene.add(g);
    this.mat = interior({ ...light, origin: at }); this.L = this.mat.uniforms.lamps.value; this.view = new THREE.Group(); g.add(this.view); this.eye = new V3(); this.rot = new THREE.Euler(0, 0, 0, 'YXZ'); this.stamp = 0; this.cam = null;
    // Darkness: the edges close in with lack of breath, the whole picture for sleep, death and changes of scene.
    const u = this.vu = { uDark: { value: 1 }, uEdge: { value: 0 } };
    const v = this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: u, vertexShader: `varying vec2 vQ; void main(){ vQ=position.xy; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: `uniform float uDark,uEdge; varying vec2 vQ; void main(){ float d=length(vQ*vec2(.92,1.)), e=smoothstep(1.35-uEdge*1.15,1.75-uEdge*.75,d)*min(1.,uEdge*1.6); gl_FragColor=vec4(0.,0.,0.,max(uDark,e)); }`,
    }));
    v.frustumCulled = false; v.renderOrder = 999; g.add(v);
    // Belongs to the captive's own eyes only: not to mirrors, not to a camera that has gone back to the street.
    v.onBeforeRender = (r, s, cam) => { const e = cam.matrixWorld.elements, here = cam === this.cam && Math.hypot(e[12] - this.at.x, e[13] - this.at.y, e[14] - this.at.z) < 40; u.uDark.value = here ? this.dark : 0; u.uEdge.value = here ? this.edge : 0; if (performance.now() - this.stamp > 400) g.visible = false; };
  }
  mesh(b, parent = this.group, mat = this.mat) { const m = new THREE.Mesh(b.geometry(), mat); parent.add(m); return m; }
  reset(seed, ammo) {
    this.rnd = rng((seed | 0) * 7 + 3); this.T = 0; this.state = 'held'; this.dark = 1; this.edge = 0; this.effort = 0; this.pressure = 0; this.ammo = Math.max(0, ammo | 0); this.shake = 0; this.cool = 0; this.want = 0;
    this.tx = this.ty = this.lx = this.ly = 0; this.phase = ''; this.pt = 0; this.view.visible = true;
  }
  go(phase) { this.phase = phase; this.pt = 0; }
  look(dt, i, x0, x1, y0, y1) { this.tx = clamp(this.tx + (i.yaw || 0), x0, x1); this.ty = clamp(this.ty + (i.pitch || 0), y0, y1); const k = 1 - Math.exp(-dt * 24); this.lx += (this.tx - this.lx) * k; this.ly += (this.ty - this.ly) * k; }
  /** True when a new effort may start: tapping is quick, holding is slow, and a tap made just too early is remembered. */
  heave(dt, i, tap, held) { this.cool -= dt; this.want = i.press ? .22 : this.want - dt; if (this.cool > 0) return false; if (this.want > 0) { this.want = 0; this.cool = tap; return true; } if (i.hold) { this.cool = held; return true; } return false; }
  end(t, dt, camera) {
    this.shake = ease(this.shake, 0, 5, dt); const s = this.shake, v = this.view;
    v.position.set(this.eye.x + wob(t * 9, 1) * s * .012, this.eye.y + wob(t * 10, 4) * s * .012, this.eye.z + wob(t * 9.5, 7) * s * .012);
    this.rot.x += wob(t * 8, 2) * s * .012; this.rot.z += wob(t * 7, 5) * s * .014; v.quaternion.setFromEuler(this.rot);
    camera.position.copy(v.position).add(this.at); camera.quaternion.copy(v.quaternion); camera.updateMatrixWorld(); this.cam = camera; this.stamp = performance.now(); this.group.visible = true;
  }
  finish(state) { this.dark = 1; this.state = state; }
  shoot() { return false; } free() {} hit() {} feeds() {}
}

// ═════════════════════════ COFFIN ═════════════════════════
// Local space: feet toward -z, head at +z, the lid's underside at LID. The player lies on their back with their eyes at the origin of x and z.
const LID = .62, TH = .022, HEAD = .34, FOOT = -1.72, Z0 = .13, Z1 = -1.06, NB = 4, NP = 5, SURFACE = 1.95;
const HW = (z) => (z > -.28 ? lerp(.33, .40, clamp((HEAD - z) / .62)) : lerp(.40, .26, clamp((-.28 - z) / 1.44)));
const edgeX = (i, z) => HW(z) * (-1 + 2 * i / NB);
/** Where board i is going to snap between piece k-1 and k: a jagged line that both pieces share. */
const snap = (i, k) => (j) => (k === 0 ? Z0 : k === NP ? Z1 : lerp(Z0, Z1, k / NP) + (hash(i, k) - .5) * .07 + (hash(i * 31 + k * 7, j * 1.7) - .5) * .075 + (j / 13 - .5) * (hash(k, i + 9) - .5) * .08);
const woodUV = (tile, v, z) => [((tile % 4) + .03 + .94 * v) / 4, z * .83 + tile * .21];

function lidBoard(b, i, fa, fb, cx, y, cz, hex) {
  const J = 13, across = (j) => .006 + .988 * j / J, P = (u, j, h) => { const z = lerp(fa(j), fb(j), u); return [lerp(edgeX(i, z), edgeX(i + 1, z), across(j)) - cx, y + h, z - cz]; }, uv = (u, v, p) => woodUV(i, v, p[2] + cz);
  b.paint(hex, { gloss: .10 }); sheet(b, 2, J, (u, v) => P(u, Math.round(v * J), 0), [0, -1, 0], uv); sheet(b, 1, J, (u, v) => P(u, Math.round(v * J), TH), [0, 1, 0], uv);
  for (const s of [0, 1]) sheet(b, 2, 1, (u, v) => P(u, s * J, v * TH), [s ? 1 : -1, 0, 0], (u, v, p) => woodUV(i, .1 + v * .1, p[2]));
  b.paint(mix(PAL.sand, PAL.cream, .55)); for (const s of [0, 1]) sheet(b, 1, J, (u, v) => P(s, Math.round(v * J), u * TH), [0, 0, s ? -1 : 1], (u, v) => woodUV(i, v, u * .03)); // fresh wood where it breaks
}

class Coffin extends Stage {
  constructor(ctx) {
    super(ctx, 'coffin', [120, -400, 0], { ambient: PAL.navy, ambientPower: .10, haze: .010, lamps: [
      { pos: [-.238, .114, -.502], color: mix(PAL.lamp, PAL.white, .45), power: .62, range: 2.4, dir: [.46, .80, .34], cone: .52, size: .02 }, // the thin light
      { pos: [.05, .40, -.35], color: PAL.lamp, power: .012, range: 1.6 },   // what the wood sends back
      { pos: [0, .3, 0], color: PAL.lamp, power: 0, range: 3.2 },            // muzzle
      { pos: [0, 2.6, 0], color: mix(PAL.lamp, PAL.rust, .45), power: 0, range: 5, size: .5 }, // dusk through the hole
      { pos: [-15, 7, 3], color: mix(PAL.lamp, PAL.rust, .35), power: 0, range: 120, size: 1 }, // last sun
      { pos: [4, 13, -5], color: mix(PAL.denim, PAL.glassBlue, .4), power: 0, range: 120, size: 2 }] });
    const low = ctx.low, g = this.group; this.rot.order = 'XYZ';
    this.wood = interior({ like: this.mat, map: plankTexture() }); this.soil = interior({ like: this.mat, map: earthTexture() }); this.under = new THREE.Group(); g.add(this.under);
    this.box(); this.lid(); this.body(); this.earth(low); this.field(low);
    const chip = new Builder(); chip.paint(mix(PAL.sand, PAL.cream, .5)); chip.loft([[-.5, .02], [-.30, .10], [.1, .13], [.5, .015]].map(([z, r]) => sec(z, 0, 0, r, r * .55, 2, 5)), { flat: true });
    this.chips = new Debris(this, chip.geometry(), this.mat, 90, { bounce: .3, sink: .2 });
    const clod = (seed, rows, n) => { const b = new Builder(); b.paint(mix(PAL.umber, PAL.sand, .30)); const G = []; for (let i = 0; i <= rows; i++) { const a = PI * i / rows; G.push(Array.from({ length: n }, (_, j) => { const q = j / n * TAU, r = i === 0 || i === rows ? 1 : .78 + hash(seed + i, j) * .44; return [Math.sin(a) * Math.cos(q) * r + .001 * Math.cos(q), Math.cos(a) * r, Math.sin(a) * Math.sin(q) * r + .001 * Math.sin(q)]; })); } smooth(b, G, { closed: true, uv: (p, i, j) => [j / n * .5 + seed * .13, i / rows * .3] }); return b.geometry(); };
    this.lumps = new Debris(this, clod(3, 5, 8), this.soil, low ? 60 : 110, { bounce: .05, sink: .45 }); this.crumbs = new Debris(this, clod(8, 3, 6), this.soil, low ? 150 : 300, { bounce: .12, sink: .3 });
    this.puffs = new Puffs(this, low ? 60 : 110, mix(PAL.sand, PAL.umber, .35)); this.air0 = beam({ a: [-.238, .114, -.502], b: [.075, .66, -.27], r0: [.010, .010], r1: [.27, .27], color: PAL.lamp, power: 5 }); this.under.add(this.air0);
    this.gun = pistol(this.mat); const grip = new Hand(this.mat, 1, ['trigger']); wrap(grip, -.052); this.gun.group.add(grip.mesh); this.view.add(this.gun.group);
    this.hands = [new Hand(this.mat, 1, ['relax', 'claw'], true), new Hand(this.mat, -1, ['relax', 'claw', 'fist'], true)]; for (const h of this.hands) { h.s = 1; h.down = 1; this.view.add(h.mesh); }
    this.kick = new Spring(260, 17); this.roll = new Spring(120, 11); this.hole = new V3(0, 0, -.25); this.keep = { x: 0, y: 0, z: 0, r: .30 }; this.halfW = (z) => HW(z); this.floor = (x, z) => this.depth(x, z);
  }
  box() {
    const b = new Builder(), d = new Builder(), tone = [.20, .34, .12, .28];
    const board = (at, N, tile, z0, z1, k) => { b.paint(mix(PAL.sand, PAL.umber, tone[tile % 4] + .12), { gloss: .08, k }); sheet(b, 4, 2, at, N, (u, v) => woodUV(tile, v, lerp(z0, z1, u))); };
    for (let i = 0; i < NB; i++) board((u, v) => { const z = lerp(HEAD, FOOT, u); return [lerp(edgeX(i, z), edgeX(i + 1, z), .006 + .988 * v), 0, z]; }, [0, 1, 0], i + 2, 0, 2, .9);
    for (const s of [-1, 1]) for (const [za, zb, t] of [[HEAD, -.28, 0], [-.28, FOOT, 1]]) {
      const dx = HW(zb) - HW(za), dz = zb - za, N = unit([-s * Math.abs(dz), 0, -Math.sign(dz) * dx * -1]); // square to the board, into the box
      for (let r = 0; r < 2; r++) board((u, v) => { const z = lerp(za, zb, u); return [s * (HW(z) + r * .003), LID * (r + .008 + .984 * v) / 2, z]; }, N, t * 2 + r + (s > 0 ? 1 : 0), za, zb, r ? 1 : .88);
      d.paint(PAL.ink).quad([s * (HW(za) + .006), 0, za], [s * (HW(zb) + .006), 0, zb], [s * (HW(zb) + .006), LID, zb], [s * (HW(za) + .006), LID, za], N);
    }
    for (const [z, n] of [[HEAD, -1], [FOOT, 1]]) for (let r = 0; r < 2; r++) board((u, v) => [lerp(-HW(z), HW(z), u), LID * (r + .008 + .984 * v) / 2, z], [0, 0, n], r + 1, 0, .6, .9);
    // Lid ends that never give way, two cleats across them, and the nails that hold it all.
    const hexOf = (i) => mix(PAL.sand, PAL.umber, tone[i]); this.hexOf = hexOf;
    for (let i = 0; i < NB; i++) { lidBoard(b, i, () => HEAD, () => Z0, 0, LID, 0, hexOf(i)); lidBoard(b, i, () => Z1, () => FOOT, 0, LID, 0, hexOf(i)); }
    for (const z of [Z0 + .055, Z1 - .055]) {
      const w = HW(z) - .004, h = .028, q = .036; b.paint(mix(PAL.sand, PAL.umber, .42), { gloss: .08 });
      const f = (at, N) => sheet(b, 1, 1, at, N, (u, v, p) => [(2 + .1 + v * .3) / 4, p[0] * .9]);
      f((u, v) => [lerp(-w, w, u), LID - h, z + lerp(-q + .006, q - .006, v)], [0, -1, 0]); for (const s of [-1, 1]) { f((u, v) => [lerp(-w, w, u), LID - h + v * h, z + s * lerp(q - .006, q, clamp(v * 4))], [0, 0, s]); }
      d.paint(PAL.granite, { gloss: .5 }); for (let i = 0; i < NB; i++) for (const e of [.28, .72]) d.at({ x: lerp(edgeX(i, z), edgeX(i + 1, z), e), y: LID - h, z: z + (e > .5 ? .010 : -.009), rx: PI }, () => d.lathe([[.0062, 0], [.0056, .0016], [.001, .0024]], 8));
    }
    for (const s of [-1, 1]) for (const z of [.27, .02, -.29, -.7, -1.1, -1.5]) d.paint(PAL.granite, { gloss: .5 }).at({ x: s * (HW(z) - .001), y: LID - .035, z, rz: s * PI / 2 }, () => d.lathe([[.0055, 0], [.0048, .0015], [.001, .0022]], 8));
    // The thin light, leaning on the sleeve.
    d.push({ x: -.262, y: .072, z: -.52, ry: Math.atan2(.46, .34), rx: -Math.atan2(.80, .57) }); d.push({ rx: PI / 2 });
    d.paint(PAL.soot, { gloss: .5, k: 1.3 }).lathe([[.0072, -.075], [.0082, -.072], [.0082, .012], [.0094, .020], [.0112, .034], [.0112, .046], [.0098, .047], [.0090, .042]], 14); d.paint(PAL.steel, { gloss: .6 }).lathe([[.0086, -.030], [.0086, -.024]], 14); d.paint(mix(PAL.lamp, PAL.white, .5), { glow: 2.2 }).lathe([[.0090, .0425], [.0002, .0440]], 12); d.pop(); d.pop();
    this.mesh(b, this.under, this.wood); this.mesh(d, this.under);
  }
  lid() {
    this.pieces = [];
    for (let i = 0; i < NB; i++) for (let k = 0; k < NP; k++) {
      const b = new Builder(), fa = snap(i, k), fb = snap(i, k + 1), cz = (fa(6) + fb(6)) / 2, cx = (edgeX(i, cz) + edgeX(i + 1, cz)) / 2, g = new THREE.Group(); lidBoard(b, i, fa, fb, cx, 0, cz, this.hexOf(i)); this.mesh(b, g, this.wood); this.under.add(g);
      this.pieces.push({ g, i, k, cx, cz, len: Math.abs(fa(6) - fb(6)), y: new Spring(240, 15), a: new Spring(150, 9), b: new Spring(180, 12), hp: 2, dmg: 0, st: 0, mode: 0, vy: 0, wx: 0, wz: 0, gy: 0, ax: 0, az: 0, ox: 0 });
    }
    // Holes with torn fibres, and cracks that run along the grain from them.
    const h = new Builder(), n = 14, out = [0, -1, 0]; const R = Array.from({ length: n }, (_, j) => { const a = j / n * TAU, l = .009 + hash(j, 2) * .008; return [[Math.cos(a) * l, -.0004, Math.sin(a) * l * (1.3 + 1.7 * Math.abs(Math.sin(a)) * hash(j, 5))], [Math.cos(a) * .0062, -.0024, Math.sin(a) * .0068]]; });
    h.paint(mix(PAL.sand, PAL.cream, .6)); for (let j = 0; j < n; j++) { const p = R[j], q = R[(j + 1) % n]; h.face([p[0], q[0], q[1], p[1]], out); } h.paint(PAL.ink, { k: .5 }).face(R.map((p) => [p[1][0], -.0016, p[1][2]]), out);
    const c = new Builder(); c.paint(PAL.ink, { k: .5 }); for (const s of [-1, 1]) { let q = [0, 0]; for (let j = 1; j <= 7; j++) { const f = j / 7, w0 = .0030 * (1 - (j - 1) / 7), w1 = .0030 * (1 - f), x = (hash(j, s + 3) - .5) * .010 * f; c.face([[q[0] - w0, 0, q[1]], [q[0] + w0, 0, q[1]], [x + w1 + .0002, 0, s * f], [x - w1 - .0002, 0, s * f]], out); q = [x, s * f]; } }
    const hg = h.geometry(), cg = c.geometry(); this.holes = Array.from({ length: 16 }, () => { const m = new THREE.Mesh(hg, this.mat), q = new THREE.Mesh(cg, this.mat); m.visible = q.visible = false; this.under.add(m, q); return { m, q, s: new Spring(130, 14) }; }); this.nh = 0;
  }
  body() { // what you see of yourself when you look down: coat, legs, shoes
    const b = new Builder(), coat = mix(PAL.soot, PAL.navy, .35); b.paint(coat, { k: 1.1 });
    smooth(b, [[-.33, .19, .085, .070], [-.40, .225, .095, .090], [-.52, .215, .105, .100], [-.68, .190, .105, .098], [-.86, .175, .098, .088], [-.98, .185, .095, .084], [-1.06, .180, .088, .074], [-1.10, .165, .080, .055]].map(([z, w, y, h], i) => sec(z, 0, y + Math.sin(i * 2.3) * .003, w, h, 2.8, 22)), { closed: true, cap: 'both' });
    b.paint(coat, { k: .8 }); for (const s of [-1, 1]) b.tube([[s * .012, .200, -.42], [s * .020, .206, -.56], [s * .016, .204, -.72], [s * .024, .188, -.90]], .0045, 6); b.paint(PAL.ink, { gloss: .4 }); for (const z of [-.54, -.66, -.78]) b.at({ x: .026, y: .204, z }, () => b.lathe([[.009, 0], [.0085, .004], [.004, .0035], [.001, .003]], 10));
    b.paint(PAL.soot); for (const s of [-1, 1]) smooth(b, [[-1.02, .078, .085], [-1.18, .072, .078], [-1.30, .062, .066], [-1.38, .060, .062], [-1.50, .052, .054], [-1.60, .046, .046]].map(([z, r, y], i) => sec(z, s * (.092 + .02 * i / 5), y, r + Math.sin(i * 3.1 + s) * .003, r, 2.3, 14)), { closed: true });
    b.paint(PAL.ink, { gloss: .45, k: 1.3 }); for (const s of [-1, 1]) smooth(b, [[.030, .040, .046, -1.625], [.075, .043, .048, -1.632], [.125, .046, .044, -1.640], [.170, .044, .036, -1.645], [.200, .032, .024, -1.648]].map(([y, w, d, z]) => ring({ x: s * (.118 + y * .16), y, z, rx: w, rz: d, n: 14, pow: 2.5 })), { closed: true, cap: 'both' });
    this.mesh(b, this.under);
  }
  /** Height of the loose soil that has come in. */
  depth(x, z) {
    const L = this.level; if (L <= .001) return -.03; const n = noise(x * 9 + 3, z * 9) * .7 + noise(x * 23, z * 23) * .3, dx = x - this.hole.x, dz = z - this.hole.z + .10;
    let h = L * (.30 + .12 * n) + (n * .07 - .05) * (1 - L) - .022 * (1 - ss(0, .10, L)) + L * .30 * Math.exp(-dx * dx * 6 - dz * dz * 3.4); const lim = this.eye.y - .21 + Math.max(0, Math.hypot(x - this.eye.x, z - this.eye.z) - .15) * .75; return Math.min(h, lim, .585);
  }
  earth() {
    const grid = (nx, nz, up) => { const b = new Builder(); b.paint(mix(PAL.umber, PAL.sand, .28)); sheet(b, nz, nx, (u, v) => { const z = lerp(HEAD, FOOT, u); return [HW(z) * (-1 + 2 * v) * (up > 0 ? .998 : 1.15), up > 0 ? -.03 : LID + .03, z]; }, [0, up, 0], (u, v, p) => [p[0] * 2.2, p[2] * 2.2]); const m = this.mesh(b, this.under, this.soil); m.frustumCulled = false; return { m, nx, nz, up }; };
    this.fill = grid(16, 40, 1); this.over = grid(14, 34, -1);
    // The way up: a rough shaft with roots and stones, and the plug of earth you claw at.
    const s = this.shaft = new THREE.Group(); this.under.add(s); const b = new Builder(), n = 26, rows = 16, rad = (y, c, s) => .415 + (noise(c * 1.7 + y * 3 + 7, s * 1.7 - y * 2.3 + 5) - .5) * .085 + (noise(c * 4.3 - y * 7 + 9, s * 4.3 + y * 6 + 3) - .5) * .045 + ss(1.78, 1.96, y) * .06;
    b.paint(mix(PAL.umber, PAL.sand, .22)); const ringAt = (y) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a), e = Math.sin(a), r = rad(y, c, e); return [c * r, y, e * r]; });
    const G = []; for (let i = 0; i <= rows; i++) G.push(ringAt(lerp(LID + .004, SURFACE + .01, i / rows))); const band = lin(mix(PAL.umber, PAL.rust, .45)), deep = lin(mix(PAL.umber, PAL.sand, .22)), dark = lin(PAL.hairA, 1.2);
    smooth(b, G, { closed: true, dir: (p) => [-p[0], 0, -p[2]], col: (p) => { const k = ss(1.0, 1.35, p[1] + noise(p[0] * 6, p[2] * 6) * .2), q = ss(1.55, 1.85, p[1]); return [0, 1, 2].map((i) => lerp(lerp(band[i], deep[i], k), dark[i], q)); }, uv: (p, i, j) => [Math.min(j, n - j) / n * 5.6, p[1] * 2.1] }); this.mesh(b, s, this.soil);
    const r = new Builder(), rnd = rng(61); r.paint(mix(PAL.sand, PAL.umber, .35)); for (let i = 0; i < 9; i++) { const a = rnd() * TAU, y = 1.0 + rnd() * .85, q = .43, l = .10 + rnd() * .16, c = Math.cos(a), e = Math.sin(a), w = (rnd() - .5) * .2; r.tube([[c * q, y, e * q], [c * (q - .05) + w * .2, y - l * .2, e * (q - .05)], [c * (q - .06) + w * .6, y - l * .6, e * (q - .07)], [c * (q - .04) + w, y - l, e * (q - .05)]], (t) => .0045 * (1 - t) + .0007, 6); }
    r.paint(PAL.granite, { gloss: .1, k: .9 }); for (let i = 0; i < 10; i++) { const a = rnd() * TAU, y = .75 + rnd() * 1.05, z = .016 + rnd() * .026; r.ball({ r: z, x: Math.cos(a) * .425, y, z: Math.sin(a) * .425, sy: .7 + rnd() * .4, sx: .8 + rnd() * .5, seg: 9, rows: 6 }); } this.mesh(r, s);
    this.plug = new THREE.Group(); s.add(this.plug); const p = new Builder(); p.paint(mix(PAL.umber, PAL.sand, .25)); const Q = []; for (let i = 0; i <= 8; i++) { const f = .001 + i / 8 * .47; Q.push(Array.from({ length: n }, (_, j) => { const a = j / n * TAU, x = Math.cos(a) * f, z = Math.sin(a) * f; return [x, (noise(x * 13 + 9, z * 13 + 4) - .5) * .075 + (noise(x * 31, z * 31) - .5) * .03 - .05 * f / .47, z]; })); }
    smooth(p, Q, { closed: true, dir: () => [0, -1, 0], uv: (v) => [v[0] * 2.1 + 5, v[2] * 2.1 + 5] }); this.mesh(p, this.plug, this.soil);
    // The first daylight: a few torn slits in the plug.
    const l = new Builder(); l.paint(mix(PAL.lamp, PAL.rust, .30), { glow: 1.5 }); for (let i = 0; i < 5; i++) { const a = rnd() * TAU, d = .02 + rnd() * .15, w = .035 + rnd() * .05, x = Math.cos(a) * d, z = Math.sin(a) * d, o = rnd() * PI, c = Math.cos(o), e = Math.sin(o), P = [], S = []; for (let j = 0; j <= 6; j++) { const f = j / 6 * 2 - 1, h = (1 - f * f) * .008 * (.6 + hash(i, j)), m = (hash(j, i) - .5) * .014; P.push([x + c * f * w - e * (m + h), -.052, z + e * f * w + c * (m + h)]); S.push([x + c * f * w - e * (m - h), -.052, z + e * f * w + c * (m - h)]); } for (let j = 0; j < 6; j++) l.face([P[j], P[j + 1], S[j + 1], S[j]], [0, -1, 0]); }
    this.slits = this.mesh(l, this.plug);
  }
  field(low) { // above ground at dusk
    const f = this.top = new THREE.Group(); this.group.add(f); const b = new Builder(), n = 40, R = [.40, .47, .56, .70, .86, 1.05, 1.35, 1.8, 2.6, 4, 6.5, 11, 19, 32, 60], h = (x, z) => { const r = Math.hypot(x, z), a = noise(x * 1.7 + 20, z * 1.7 + 20), m = Math.exp(-(((r - .80) / .27) ** 2)) * (.10 + .16 * noise(x * 2.1 + 5, z * 2.1)); return m + (a - .5) * .07 * ss(.4, 1.4, r) + (noise(x * .16 + 9, z * .16) - .5) * 1.3 * ss(5, 30, r); }; this.ground = h;
    const earth = lin(mix(PAL.umber, PAL.sand, .24)), grass = lin(mix(PAL.bottle, PAL.umber, .42), 1.25); b.paint(PAL.umber);
    smooth(b, R.map((r, i) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, q = r * (1 + (i > 0 && i < 9 ? (hash(i, j) - .5) * .10 : 0)), x = Math.cos(a) * q, z = Math.sin(a) * q; return [x, h(x, z), z]; })), { closed: true, dir: () => [0, 1, 0], uv: (p) => [p[0] * 1.3, p[2] * 1.3], col: (p) => { const r = Math.hypot(p[0], p[2]), k = ss(.95, 1.75, r + (noise(p[0] * 3, p[2] * 3) - .5) * .8); return [0, 1, 2].map((i) => lerp(earth[i], grass[i], k)); } });
    this.mesh(b, f, this.soil).frustumCulled = false;
    const g = new Builder(), rnd = rng(19); for (let i = 0; i < (low ? 160 : 420); i++) { const r = 1.25 + rnd() ** 1.7 * 9, a = rnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r, y = h(x, z) - .01; g.paint(mix(PAL.bottle, rnd() < .3 ? PAL.sand : PAL.umber, .2 + rnd() * .3), { k: .9 + rnd() * .5 });
      for (let k = 0; k < 6; k++) { const q = rnd() * TAU, l = .06 + rnd() * .13, w = .004, c = Math.cos(q), s = Math.sin(q), o = .03 + rnd() * .05, px = x + c * .02, pz = z + s * .02, v = [[px - s * w, y, pz + c * w], [px + s * w, y, pz - c * w], [px + c * o * .4 + s * w * .7, y + l * .6, pz + s * o * .4 - c * w * .7], [px + c * o * .4 - s * w * .7, y + l * .6, pz + s * o * .4 + c * w * .7], [px + c * o, y + l, pz + s * o]].map((p) => g.vert(p[0], p[1], p[2], c * .5, .8, s * .5)); for (const [d, e, t] of [[0, 1, 2], [0, 2, 3], [3, 2, 4]]) { g.tri(v[d], v[e], v[t]); g.tri(v[d], v[t], v[e]); } } }
    // A far line of trees closes the horizon.
    g.paint(mix(PAL.ink, PAL.bottle, .35), { k: .8 }); const T = [[], []]; for (let j = 0; j <= 180; j++) { const a = j / 180 * TAU, w = j === 180 ? 0 : j, H = 2.4 + noise(w * .22, 3) * 3.4 + noise(w * .9, 8) * 1.3; T[0].push([Math.cos(a) * 54, -2, Math.sin(a) * 54]); T[1].push([Math.cos(a) * 54, H, Math.sin(a) * 54]); } smooth(g, T, { dir: (p) => [-p[0], 0, -p[2]] }); this.mesh(g, f).frustumCulled = false;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(75, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uTime: U.uTime, uIn: this.skyIn = { value: 0 } }, vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec3 vD; uniform float uTime,uIn; float h2(vec2 p){ p=fract(p*vec2(123.34,345.45)); p+=dot(p,p+34.345); return fract(p.x*p.y); } float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
void main(){ vec3 d=normalize(vD), s=normalize(vec3(-.97,.10,.12)); float h=clamp(d.y,0.,1.), mu=max(dot(d,s),0.), w=-d.x*.5+.5;
  vec3 c=mix(mix(vec3(.25,.25,.40),vec3(.86,.44,.32),w*w),mix(vec3(.10,.17,.33),vec3(.24,.27,.46),w),smoothstep(0.,.32,h)); c=mix(c,vec3(.035,.075,.18),smoothstep(.22,.95,h));
  vec2 q=d.xz/max(d.y+.18,.06); float n=ns(q*vec2(2.4,.7)+uTime*.004)*.6+ns(q*vec2(6.,1.9)+3.)*.4, cl=smoothstep(.45,.78,n)*smoothstep(.02,.2,d.y); c=mix(c,mix(vec3(.16,.17,.30),vec3(1.,.46,.32),mu*mu),cl*.6);
  c+=vec3(1.,.42,.20)*(pow(mu,5.)*.32+pow(mu,60.)*.6); gl_FragColor=vec4(c*uIn,1.); }` })); sky.renderOrder = -5; sky.frustumCulled = false; f.add(sky);
  }
  start(seed, ammo) {
    this.reset(seed, ammo); const r = this.rnd; this.go('wood'); this.air = 1; this.level = 0; this.dig = 0; this.open = 0; this.flash = 0; this.shot = 0; this.broken = 0; this.near = 0; this.loose = .86 + r() * .32; this.eye.set(0, .19, 0); this.hole.set(0, 0, -.25); this.under.visible = true; this.top.visible = false; this.shaft.visible = false; this.plug.visible = true; this.over.m.visible = true; this.fill.m.visible = false;
    const luck = .82 + r() * .42; for (const p of this.pieces) { p.hp = (1.55 + r() * 1.15) * luck; p.dmg = 0; p.st = 0; p.mode = 0; p.vy = 0; p.ox = 0; p.gy = 0; p.ax = p.az = 0; p.a.k = 150; p.a.c = 9; p.y.set(0); p.a.set(0); p.b.set(0); p.g.visible = true; p.g.position.set(p.cx, LID, p.cz); p.g.rotation.set(0, 0, 0); }
    for (const h of this.holes) { h.m.visible = h.q.visible = false; h.s.set(0); } this.nh = 0; this.chips.clear(); this.lumps.clear(); this.crumbs.clear(); this.puffs.clear(); this.kick.set(0); this.roll.set(0); for (const h of this.hands) { h.s = 1; h.down = 1; h.done = true; } this.gunDown = 0; this.gun.group.visible = true; this.skyIn.value = 0;
    const L = this.L; L[0].power = .62; L[2].power = L[3].power = L[4].power = L[5].power = 0; this.mat.uniforms.ambientPower.value = .10; this.mat.uniforms.ambient.value.set(PAL.navy); this.air0.visible = true; this.shape(this.over); this.drip = 0; this.turn = 0;
  }
  /** Bend the two sheets of soil to where they are now. */
  shape(s) {
    const g = s.m.geometry.attributes, P = g.position.array, N = g.normal.array, w = s.nx + 1, H = this.hole, up = s.up > 0;
    for (let i = 0; i <= s.nz; i++) for (let j = 0; j < w; j++) { const k = (i * w + j) * 3, x = P[k], z = P[k + 2]; P[k + 1] = up ? this.depth(x, z) : LID + TH + .012 + (noise(x * 11, z * 11 + 7) - .5) * .022 + ss(.46, .36, Math.hypot(x - H.x, z - H.z)) * this.open * .4; }
    for (let i = 0; i <= s.nz; i++) for (let j = 0; j < w; j++) {
      const a = (i * w + Math.max(0, j - 1)) * 3, b = (i * w + Math.min(s.nx, j + 1)) * 3, c = (Math.max(0, i - 1) * w + j) * 3, d = (Math.min(s.nz, i + 1) * w + j) * 3, x = -(P[b + 1] - P[a + 1]) / ((P[b] - P[a]) || 1), z = -(P[d + 1] - P[c + 1]) / ((P[d + 2] - P[c + 2]) || 1), l = 127 * s.up / Math.hypot(x, 1, z), q = (i * w + j) * 4;
      N[q] = x * l; N[q + 1] = l; N[q + 2] = z * l;
    }
    g.position.needsUpdate = g.normal.needsUpdate = true;
  }
  shoot() {
    if (this.state !== 'held' || this.phase === 'rise' || this.phase === 'end' || this.gunDown > .3 || this.shot > 0 || this.ammo <= 0) return false;
    this.ammo--; this.shot = .26; this.flash = 1; this.kick.v += 9; this.roll.v += (this.rnd() - .5) * 5; this.shake = Math.max(this.shake, .8); this.gun.fire.rotation.z = Math.random() * TAU; this.air -= .006;
    const d = _v.set(0, 0, -1).applyQuaternion(this.view.quaternion), e = this.eye; if (d.y < .05) { this.puffs.add(e.x + d.x * .5, .2, e.z + d.z * .5, 5, .3, .10, 1.2, .3); return true; }
    const k = (LID - e.y) / d.y, x = e.x + d.x * k, z = e.z + d.z * k; if (Math.abs(x) > HW(z) || z > HEAD || z < FOOT) { this.puffs.add(clamp(x, -HW(z), HW(z)) * .9, .4, clamp(z, FOOT, HEAD), 6, .4, .10, 1.2, .3); return true; }
    this.puffs.add(x, LID - .03, z, 10, .55, .11, 1.8, .42, 0, -.25, 0); for (let i = 0; i < 12; i++) this.chips.add(x, LID - .012, z, (Math.random() - .5) * 1.5, -.5 - Math.random() * 1.6, (Math.random() - .5) * 1.7, .010 + Math.random() * .016, 2.6);
    if (z < Z1 || z > Z0) { this.mark(null, x, z); return true; }
    let hit = null, best = 1e9; for (const p of this.pieces) { if (p.st > 2) continue; const q = Math.max(0, Math.abs(x - p.cx) - HW(p.cz) / NB) + Math.max(0, Math.abs(z - p.cz) - p.len / 2); if (q < best) { best = q; hit = p; } }
    if (!hit) return true; if (best < .02) this.mark(hit, x, z); this.hurt(hit, (.85 + this.rnd() * .45) * (best < .02 ? 1 : .75));
    for (const p of this.pieces) if (p !== hit && p.st < 3 && Math.abs(p.i - hit.i) + Math.abs(p.k - hit.k) === 1) this.hurt(p, .20); return true;
  }
  mark(p, x, z) { const h = this.holes[this.nh++ % 16], to = p ? p.g : this.under; to.add(h.m, h.q); if (p) { h.m.position.set(x - p.cx, 0, z - p.cz); h.q.position.set(x - p.cx, -.0011, z - p.cz); } else { h.m.position.set(x, LID, z); h.q.position.set(x, LID - .0011, z); } h.m.rotation.y = Math.random() < .5 ? 0 : PI; h.m.visible = h.q.visible = true; h.s.set(.02); h.s.to = p ? p.len * .30 : .05; h.p = p; }
  /** A board takes punishment: it cracks, splits and sags, and then goes. */
  hurt(p, d) {
    if (p.st > 2) return; p.dmg += d; const f = p.dmg / p.hp, st = f >= 1 ? 3 : f > .62 ? 2 : f > .22 ? 1 : 0; p.y.v -= .25 * d; p.a.v += (Math.random() - .5) * 2 * d; p.b.v += (Math.random() - .5) * 2.4 * d; if (st <= p.st) return; p.st = st; const s = hash(p.i, p.k) > .5 ? 1 : -1;
    if (st < 3) { p.y.to = st === 1 ? -.004 : -.015; p.a.to = s * (st === 1 ? .018 : .075); p.b.to = -s * (st === 1 ? .012 : .055); for (const h of this.holes) if (h.p === p) h.s.to = p.len * (st === 1 ? .55 : .85); for (let i = 0; i < 7 * st; i++) this.crumbs.add(p.cx + (Math.random() - .5) * .14, LID - .015, p.cz + (Math.random() - .5) * .2, 0, -.2, 0, .003 + Math.random() * .006); this.puffs.add(p.cx, LID - .03, p.cz, 4 * st, .2, .13, 2, .3, 0, -.12, 0, .06); return; }
    this.broken++; this.drop(p, Math.abs(p.cz - this.eye.z) > .30 && hash(p.k, p.i + 4) > .62); this.shake = Math.max(this.shake, .7);
  }
  drop(p, hang) {
    if (p.mode) return; p.st = 3; if (hang) { p.mode = 2; p.a.k = 34; p.a.c = 2.4; const s = p.k > 2 ? 1 : -1; p.ox = s; p.a.to = s * (1.05 + hash(p.i, 3) * .35); } else { p.mode = 1; p.gy = LID + p.y.x; p.vy = -.5; p.wx = (Math.random() - .5) * 5; p.wz = (Math.random() - .5) * 6; p.ax = p.a.x; p.az = p.b.x; }
    for (let i = 0; i < 16; i++) this.chips.add(p.cx + (Math.random() - .5) * .16, LID - .01, p.cz + (Math.random() - .5) * .2, (Math.random() - .5) * 1.2, -.4 - Math.random(), (Math.random() - .5) * 1.2, .010 + Math.random() * .020, 3); this.pour(p.cx, p.cz, 26, 8); this.puffs.add(p.cx, LID - .05, p.cz, 12, .4, .20, 2.6, .5, 0, -.3, 0, .09);
  }
  pour(x, z, crumbs, lumps, y = LID + .02, wide = .11) { const r = Math.random; for (let i = 0; i < crumbs; i++) this.crumbs.add(x + (r() - .5) * wide * 2, y, z + (r() - .5) * wide * 2, (r() - .5) * .3, -.3 - r() * .5, (r() - .5) * .3, .004 + r() * .009); for (let i = 0; i < lumps; i++) this.lumps.add(x + (r() - .5) * wide * 2, y + .02, z + (r() - .5) * wide * 2, (r() - .5) * .3, -.2 - r() * .5, (r() - .5) * .3, .012 + r() * r() * .034); }
  boards(dt) {
    for (const p of this.pieces) {
      const g = p.g; if (!p.mode) { g.position.y = LID + p.y.step(dt); g.rotation.set(p.a.step(dt), 0, p.b.step(dt)); continue; }
      if (p.mode === 2) { const a = p.a.step(dt), q = p.ox * p.len * .5; g.rotation.set(a, 0, p.b.step(dt) * .5); g.position.set(p.cx, LID - Math.abs(Math.sin(a)) * p.len * .5, p.cz + q * (Math.cos(a) - 1)); continue; } // swings on the splinters at one end
      if (p.mode === 3) { const f = this.depth(g.position.x, g.position.z) - .02; if (f > g.position.y - .03) g.position.y = ease(g.position.y, f - .02, 3, dt); continue; }
      p.vy -= 9.8 * dt; p.gy += p.vy * dt; p.ax += p.wx * dt; p.az += p.wz * dt; const e = this.eye, dx = g.position.x - e.x, dz = g.position.z - e.z, d = Math.hypot(dx, dz) || .01; if (d < .42 && p.gy < e.y + .36) { g.position.x += dx / d * 1.8 * dt; g.position.z += dz / d * 1.8 * dt - .5 * dt; }
      const f = Math.max(this.depth(g.position.x, g.position.z), g.position.z < -.36 && Math.abs(g.position.x) < .2 ? .20 : .02) + .03; if (p.gy < f) { p.gy = f; if (p.vy < -.8) { p.vy *= -.16; p.wx *= .4; p.wz *= .4; } else { p.mode = 3; } } g.position.y = p.gy; g.rotation.set(p.ax, 0, p.az);
    }
    for (const h of this.holes) if (h.q.visible) h.q.scale.set(1.2 + h.s.x * 4, 1, Math.max(.01, h.s.step(dt)));
  }
  /** Enough gone above the chest? Then the rest gives way too. */
  breach() {
    const P = this.pieces, gone = (i, k) => i >= 0 && i < NB && P[i * NP + k].st > 2; let at = null; for (const p of P) if (p.st > 2 && p.k < 4 && (gone(p.i + 1, p.k) || (p.k < 3 && gone(p.i + 1, p.k + 1)) || (p.k > 0 && gone(p.i + 1, p.k - 1)))) { at = p; break; }
    if (!at && this.broken >= 3) at = P.find((p) => p.st > 2 && p.k < 4) || P[NP * 1 + 1]; if (!at) return; this.hole.set(clamp(at.cx + HW(at.cz) / NB, -.10, .10), 0, clamp(at.cz, -.50, -.06)); this.go('pour'); this.shaft.position.set(this.hole.x, 0, this.hole.z); this.shaft.visible = true; this.top.position.set(this.hole.x, SURFACE, this.hole.z); this.shake = 1.6; this.plug.position.y = LID + .20;
  }
  stroke(h, dt, fist, onHit) { // one reach, dig and pull of a hand, in front of the eyes
    if (h.s < 1) h.s = Math.min(1, h.s + dt / (fist ? .40 : .46)); const s = h.s, a = ss(0, .36, s), c = ss(.40, .84, s), e = ss(.82, 1, s), m = h.side; if (!h.done && s > .38) { h.done = true; onHit(h); }
    const go = a * (1 - e), w = Math.sin(clamp(s / .36) * PI) * .05; h.lift = ease(h.lift ?? 0, h.down, 5, dt); const L = h.lift; let x, y, z, rx, ry, rz;
    if (fist) { x = lerp(.155, .070, go * (1 - c * .6)); y = lerp(-.165, -.030, go * (1 - c * .7)); z = -.275 + w * .8 - go * .075 * (1 - c * .8); rx = lerp(.75, .30, go); ry = .10; rz = -.25; h.mesh.visible = L < .97; h.pose('relax', 'fist', ss(0, .22, s) * (1 - ss(.70, 1, s))); }
    else { x = lerp(lerp(.150, .062, a), lerp(.105, .150, e), c); y = lerp(lerp(-.200, .038, a), lerp(-.130, -.200, e), c); z = lerp(-.300, -.385, a * (1 - c * .7)) + w; rx = lerp(lerp(1.05, .72, a), lerp(1.30, 1.05, e), c); ry = .16; rz = -.18 + c * .2 - e * .2; h.mesh.visible = L < .97; h.pose('relax', 'claw', clamp(.35 + a * .15 + c * .5 - e * .65)); }
    h.mesh.position.set(m * x, y - L * .34, z + L * .05); h.mesh.rotation.set(rx, PI + m * ry, m * rz, 'XYZ');
  }
  update(t, dt, camera, input) {
    const i = input || NONE, L = this.L, H = this.hole, E = this.eye; this.T += dt; this.pt += dt; this.shot -= dt; const T = this.T, wood = this.phase === 'wood', held = this.state === 'held';
    if (!held) { this.dark = 1; this.end(t, dt, camera); return; }
    const short = 1 - this.air, breath = Math.sin(this.turn) ; this.turn += dt * lerp(1.5, 5.2, ss(.3, 1, short)); let pitch, yaw = 0, roll = 0;
    // Hands and pistol
    const heave = wood || this.phase === 'dig' ? this.heave(dt, i, .20, .46) : false;
    this.hands[1].down = wood ? 0 : this.phase === 'dig' ? 0 : 1; this.hands[0].down = this.phase === 'dig' ? 0 : 1; this.gunDown = ease(this.gunDown, wood ? 0 : 1, 4, dt);
    if (wood) {
      if (heave && this.hands[1].s >= .8) { this.hands[1].s = 0; this.hands[1].done = false; this.air -= .0035; }
      this.air -= dt * (.0105 + this.broken * .005); let drip = 0; for (const p of this.pieces) drip += p.st === 1 ? .9 : p.st === 2 ? 5 : p.mode ? 13 : 0; this.drip += drip * dt;
      while (this.drip > 1) { this.drip--; let k = Math.floor(Math.random() * this.pieces.length); for (let n = 0; n < this.pieces.length && !this.pieces[k].st; n++) k = (k + 1) % this.pieces.length; const p = this.pieces[k]; this.pour(p.cx, p.cz, 1, p.st > 2 && Math.random() < .3 ? 1 : 0, LID - .012, .09); } this.level = Math.min(.24, this.level + drip * dt * .0011);
      let f = 0, g = 0; for (const p of this.pieces) { const q = Math.min(1, p.dmg / p.hp); if (q > f) { g = f; f = q; } else if (q > g) g = q; } this.effort = (f + g) * .25; this.breach(); this.look(dt, i, -.62, .62, -.74, .34); pitch = 1.14 + this.ly; yaw = this.lx;
    } else this.look(dt, i, -.34, .34, -.22, .16);
    this.stroke(this.hands[1], dt, wood, () => {
      if (!wood) { this.claw(this.hands[1]); return; } // a fist on the lid: helps where a bullet has already been
      const d = _v.set(0, 0, -1).applyQuaternion(this.view.quaternion), k = (LID - E.y) / Math.max(.3, d.y), x = E.x + d.x * k, z = E.z + d.z * k; let hit = null, best = .5; for (const p of this.pieces) { if (p.st > 2) continue; const q = Math.hypot((x - p.cx) * 1.2, z - p.cz) - (p.st ? .12 : 0); if (q < best) { best = q; hit = p; } }
      if (hit) { this.hurt(hit, hit.st ? .115 : .022); this.puffs.add(hit.cx, LID - .02, hit.cz, 2, .15, .10, 1.6, .25, 0, -.1, 0, .07); } this.shake = Math.max(this.shake, .30);
    }); this.stroke(this.hands[0], dt, false, () => this.claw(this.hands[0]));
    if (this.phase === 'pour') {
      const p = this.pt; this.air -= dt * .020; this.level = Math.max(this.level, .24) + (.78 - this.level) * (1 - Math.exp(-dt * 1.1)); this.open = ss(0, .8, p); this.shake = Math.max(this.shake, .9 * (1 - ss(1.6, 3, p)));
      for (const q of this.pieces) if (!q.mode || q.mode === 2) { const d = Math.hypot(q.cx - H.x, (q.cz - H.z) * .9); if (d < .42 && p > .10 + d * 2.2) { q.mode = 0; this.drop(q, false); } }
      this.drip += dt * lerp(130, 30, ss(1.2, 2.8, p)); while (this.drip > 6) { this.drip -= 6; this.pour(H.x, H.z, 5, 2, LID + .10, .20); } if (Math.random() < dt * 14) this.puffs.add(H.x, .5, H.z, 3, .5, .30, 2.6, .34, 0, -.25, 0, .18);
      const k = ss(.9, 3, p); E.x = lerp(0, H.x, k); E.z = lerp(0, H.z, k); E.y = lerp(.19, .34, k); pitch = lerp(1.14 + this.ly, 1.40 + this.ly, k); yaw = this.lx; roll = wob(t * 2.2, 3) * .05 * (1 - k); if (p > 3) { this.go('dig'); this.cool = 0; this.over.m.visible = false; }
    } else if (this.phase === 'dig') {
      if (heave) { const h = this.hands[this.next = this.next ? 0 : 1]; if (h.s > .55) { h.s = 0; h.done = false; } }
      this.air -= dt * .0275; this.dig = Math.max(0, this.dig - dt * .019 * (this.dig < .97 ? 1 : 0)); this.near = ease(this.near, this.dig, 5, dt); E.x = H.x + wob(t * .8, 2) * .012; E.z = H.z + wob(t * .7, 6) * .012; E.y = lerp(.34, 1.50, this.near) + breath * .004; this.plug.position.y = Math.max(LID + .16, E.y + .455);
      this.drip += dt * 9; while (this.drip > 1) { this.drip--; this.pour(H.x, H.z, 1, Math.random() < .12 ? 1 : 0, this.plug.position.y - .06, .22); } pitch = 1.42 + this.ly + wob(t * .9, 8) * .02; yaw = this.lx + wob(t * .6, 1) * .03; this.effort = .5 + this.dig * .5; const g = ss(.70, 1, this.near); this.slits.scale.set(g + .001, 1, g + .001); this.slits.visible = g > .01; L[3].power = g * .55; L[3].pos.set(H.x, SURFACE + .55, H.z);
      if (this.dig >= 1) this.breakout();
    } else if (this.phase === 'rise') { const r = this.rise(t, dt); pitch = r[0]; yaw = r[1]; roll = r[2]; }
    else if (this.phase === 'end') { pitch = this.last + ss(0, 2.4, this.pt) * .06; yaw = this.lx; roll = ss(.2, 2.6, this.pt) * .30; E.y -= dt * .008; this.dark = ss(.5, 2.6, this.pt); if (this.pt > 2.9) this.finish('dead'); }
    if (wood) E.y = .19 + breath * .0035; if (this.phase !== 'end') this.last = pitch;
    if (this.air <= 0 && this.phase !== 'rise' && this.phase !== 'end') { this.air = 0; this.go('end'); }
    // Shortness of breath closes the edges in time with the chest.
    this.pressure = this.phase === 'rise' ? ease(this.pressure, 0, 1.6, dt) : clamp(1 - this.air); this.edge = ss(.34, 1.0, this.pressure) * (.86 + .10 * breath) + (this.phase === 'end' ? this.pt * .06 : 0); if (this.phase !== 'end' && this.phase !== 'rise') this.dark = 1 - ss(.3, 2.2, T) * (1 - .55 * Math.exp(-(((T - 2.9) / .22) ** 2)));
    // Recoil, flash, slide locked back on an empty magazine
    this.kick.step(dt); this.roll.step(dt); this.flash = Math.max(0, this.flash - dt * 13); const k = this.kick.x, G = this.gun; G.group.visible = this.gunDown < .96; G.fire.visible = this.flash > .3; G.fire.scale.setScalar(.7 + this.flash * .5); G.slide.position.z = this.ammo > 0 || this.shot > .16 ? -.026 * clamp(this.flash * 1.4) : -.024;
    G.group.position.set(.098 + wob(t * .5, 3) * .002, -.128 - this.gunDown * .32 + breath * .0018, -.232 + k * .055); G.group.rotation.set(-.15 - k * .55, PI + .135 + wob(t * .6, 5) * .008, this.roll.x * .15, 'YXZ');
    _w.set(.066, -.085, -.375).applyQuaternion(this.view.quaternion).add(this.view.position); L[2].pos.copy(_w); L[2].power = this.flash * this.flash * 1.5; L[1].power = .012 + this.flash * .02; L[0].power = this.phase === 'rise' ? 0 : lerp(.62, .10, ss(.1, .75, this.level)); this.air0.material.uniforms.power.value = 5 * (1 - ss(.2, .6, this.level)); this.air0.visible = this.level < .6;
    if (this.under.visible) { this.boards(dt); if (this.level > .002 && this.phase !== 'dig') { this.fill.m.visible = true; this.shape(this.fill); } if (this.phase === 'pour') this.shape(this.over); }
    const K = this.keep; K.x = E.x; K.y = E.y; K.z = E.z; const f = this.phase === 'rise' ? this.outFloor || (this.outFloor = (x, z) => { const a = x - this.hole.x, b = z - this.hole.z; return a * a + b * b < .17 ? this.eye.y - 1.3 : SURFACE + this.ground(a, b); }) : this.floor, hw = this.phase === 'wood' || this.phase === 'pour' ? this.halfW : null;
    this.chips.step(dt, f, K, hw); this.lumps.step(dt, f, K, hw); this.crumbs.step(dt, f, K, hw); this.puffs.step(dt, .10 + this.flash * 1.3 + L[3].power * .25 + (this.phase === 'rise' ? ss(0, .6, this.pt) * .5 : 0));
    this.rot.set(pitch + k * .035 + breath * .004, yaw, roll + this.roll.x * .02); this.end(t, dt, camera);
  }
  claw(h) { // earth comes away in a handful
    if (this.phase !== 'dig') return; this.dig = Math.min(1, this.dig + .046 * this.loose * (.8 + this.rnd() * .4)); this.air -= .001; this.shake = Math.max(this.shake, .42); const y = this.plug.position.y - .05, x = this.hole.x + h.side * .07; this.pour(x, this.hole.z - .02, 12, 4, y, .07); this.puffs.add(x, y, this.hole.z, 4, .3, .16, 1.8, .34, 0, -.2, 0, .06); this.plug.rotation.y += .11 * h.side + .05;
  }
  breakout() { this.go('rise'); this.effort = 1; this.top.visible = true; this.plug.visible = false; this.shake = 1.7; const H = this.hole; this.from = this.eye.y; for (let i = 0; i < 5; i++) this.pour(H.x, H.z, 10, 7, this.plug.position.y + .02, .26); this.puffs.add(H.x, this.plug.position.y, H.z, 26, 1.1, .34, 2.6, .5, 0, .2, 0, .2); for (const h of this.hands) { h.s = 0; h.done = true; } }
  rise(t, dt) { // up through the earth, hands on the rim, out into the last light
    const p = this.pt, L = this.L, E = this.eye, H = this.hole, a = ss(0, .8, p), b = ss(.7, 2.5, p), c = ss(2.7, 4.7, p); L[3].power = lerp(.55, 2.2, a) * (1 - b * .8); L[4].power = a * 290; L[5].power = a * 105; this.skyIn.value = lerp(.4, 1, a); const u = this.mat.uniforms; u.ambientPower.value = lerp(.10, .62, a); u.ambient.value.set(PAL.navy).lerp(_col.set(PAL.slate), a);
    E.y = lerp(lerp(this.from, SURFACE - .06, a), SURFACE + .40, b) + c * .95 + Math.sin(ss(2.4, 3.2, p) * PI) * -.10; E.x = H.x - c * .85 + Math.sin(p * 2.3) * .02 * (1 - c); E.z = H.z - c * .45;
    for (const h of this.hands) { h.down = p > 3.6 ? 1 : 0; const w = ss(.5, 1.2, p) * (1 - ss(3.2, 3.9, p)), m = h.side; h.s = 1; h.mesh.position.lerp(_v.set(m * .20, -.30 - b * .05 + Math.sin(p * 5 + m) * .01 * (1 - b), -.40), w); h.mesh.rotation.x = lerp(h.mesh.rotation.x, -.10, w); h.pose('relax', 'claw', lerp(.35, .55, w)); }
    if (Math.random() < dt * 20 * (1 - c)) this.pour(H.x, H.z, 2, 1, E.y + .1, .30); if (p > 2.6) this.under.visible = p < 3; this.dark = ss(5.4, 6.3, p); if (p > 6.45) this.finish('out');
    return [lerp(1.42, .06, ss(.6, 2.7, p)) + this.ly - Math.sin(ss(2.6, 3.6, p) * PI) * .22, this.lx + ss(1.0, 4.2, p) * 1.25, Math.sin(p * 1.9) * .06 * (1 - c)];
  }
  free() { if (this.phase === 'wood') { for (const p of this.pieces) if (p.k < 3) p.dmg = Math.max(p.dmg, p.hp * .8); this.hurt(this.pieces[NP + 1], 3); this.hurt(this.pieces[2 * NP + 1], 3); this.air = Math.max(this.air, .7); } else if (this.phase === 'dig' || this.phase === 'pour') { this.dig = Math.max(this.dig, .8); this.air = Math.max(this.air, .5); } }
}
const _col = new THREE.Color();

// ═════════════════════════ CELL ═════════════════════════
const CW = 2.1, CD = 1.7, CH = 2.55, DX = -.12, DW = .92, DH = 2.0, STEPS = [.20, .42, .64, .86], WALL = 2.08; // WALL: from the middle of the room to the face of the house
class Cell extends Stage {
  constructor(ctx) {
    super(ctx, 'cell', [60, -400, 0], { ambient: PAL.slate, ambientPower: .16, haze: .02, slabs: [{ x: -1.70, y: .47, z: .42, w: .74, d: 1.90 }], lamps: [
      { pos: [.34, 2.20, -1.40], color: mix(PAL.lamp, PAL.cream, .35), power: 1.75, range: 7, size: .12 },
      { pos: [.34, 1.62, -1.66], color: mix(PAL.lamp, PAL.white, .3), power: 1.5, range: 5, dir: [-.12, -.30, 1], cone: .36, size: .04 },
      { pos: [.10, 2.35, -3.6], color: mix(PAL.glassBlue, PAL.cream, .6), power: 0, range: 10, size: .5 }, // the daylight, once the door is open
      { pos: [-1.4, 1.2, 1.1], color: PAL.denim, power: .10, range: 4 }] });
    const b = new Builder(), wall = mix(PAL.concrete, PAL.granite, .3), paintC = mix(PAL.bottle, PAL.slate, .45), rnd = rng(33);
    const panel = (x0, x1, y0, y1) => {
      const w = x1 - x0, h = y1 - y0; b.paint(PAL.ink, { k: 1.4 }).rect(x0, y0, x1, y1, -.030); b.paint(wall, { glow: CONCRETE, k: .92 + rnd() * .14 }).box({ w: w - .014, h: h - .014, d: .06, x: (x0 + x1) / 2, y: y0 + .007, z: -.030, ch: .009 });
      if (w > .7) for (const u of [.2, .8]) for (const v of [.24, .76]) b.paint(PAL.ink, { k: 1.6 }).at({ x: x0 + w * u, y: y0 + h * v, z: .0008, rx: PI / 2 }, () => b.lathe([[.017, 0], [.001, .0004]], 10));
    };
    const run = (x0, x1, y0, y1) => { const n = Math.max(1, Math.round((x1 - x0) / 1.05)), ys = [y0, ...[.86, 1.72].filter((y) => y > y0 + .2 && y < y1 - .2), y1]; for (let k = 0; k < ys.length - 1; k++) for (let i = 0; i < n; i++) panel(lerp(x0, x1, i / n), lerp(x0, x1, (i + 1) / n), ys[k], ys[k + 1]); };
    // A painted dado with a worn edge runs round the lower wall.
    const dado = (x0, x1) => { b.paint(paintC, { glow: RUSTY, gloss: .16 }).box({ w: x1 - x0, h: 1.02, d: .010, x: (x0 + x1) / 2, y: .10, z: .004, ch: .003 }); b.paint(mix(paintC, PAL.ink, .5), { glow: RUSTY, gloss: .14 }).box({ w: x1 - x0, h: .045, d: .012, x: (x0 + x1) / 2, y: 1.12, z: .005, ch: .003 }); b.paint(PAL.ink, { k: 1.7 }).box({ w: x1 - x0, h: .10, d: .030, x: (x0 + x1) / 2, y: 0, z: .012, ch: .012 }); };
    b.at({ z: -CD }, () => { run(-CW, DX - .10, 0, CH); run(DX + DW + .10, CW, 0, CH); run(DX - .10, DX + DW + .10, DH + .10, CH); dado(-CW, DX - .10); dado(DX + DW + .10, CW); });
    b.at({ z: CD, ry: PI }, () => { run(-CW, CW, 0, CH); dado(-CW, CW); }); b.at({ x: -CW, ry: PI / 2 }, () => { run(-CD, CD, 0, CH); dado(-CD, CD); }); b.at({ x: CW, ry: -PI / 2 }, () => { run(-CD, CD, 0, CH); dado(-CD, CD); });
    b.paint(wall, { glow: CONCRETE, k: .8 }).quad([-CW, CH, -CD], [CW, CH, -CD], [CW, CH, CD], [-CW, CH, CD], [0, -1, 0]); for (const x of [-.95, .95]) b.paint(wall, { glow: CONCRETE, k: .95 }).box({ w: .30, h: .24, d: CD * 2 - .01, x, y: CH - .235, z: 0, ch: .028 });
    // Steel frame of the door, and the depth of the wall behind it.
    const st = mix(PAL.slate, PAL.soot, .45); b.paint(st, { glow: RUSTY, gloss: .3 }); for (const x of [DX - .055, DX + DW + .055]) b.box({ w: .11, h: DH + .11, d: .20, x, y: 0, z: -CD - .055, ch: .014 }); b.box({ w: DW + .22, h: .11, d: .20, x: DX + DW / 2, y: DH + .001, z: -CD - .055, ch: .014 }); b.box({ w: DW, h: .025, d: .18, x: DX + DW / 2, y: 0, z: -CD - .06, ch: .006 });
    b.paint(st, { gloss: .4, k: 1.2 }); for (const y of [.18, .72, 1.26, 1.82]) for (const x of [DX - .055, DX + DW + .055]) b.at({ x, y, z: -CD + .045 }, () => domes(b, [[0, 0]], .011));
    // The rest of the wall's thickness, and then the street.
    const c0 = -CD - .14, c1 = -WALL + .005, X0 = DX - .004, X1 = DX + DW + .004; b.paint(wall, { glow: CONCRETE, k: .9 }); b.quad([X0, 0, c0], [X0, 0, c1], [X0, DH, c1], [X0, DH, c0], [1, 0, 0]); b.quad([X1, 0, c0], [X1, 0, c1], [X1, DH, c1], [X1, DH, c0], [-1, 0, 0]); b.quad([X0, DH + .003, c0], [X1, DH + .003, c0], [X1, DH + .003, c1], [X0, DH + .003, c1], [0, -1, 0]); b.paint(mix(PAL.paverDark, PAL.umber, .3), { gloss: .2 }).quad([X0, .002, c0], [X1, .002, c0], [X1, .002, c1], [X0, .002, c1], [0, 1, 0]);
    this.fittings(b, st, rnd); this.mesh(b); this.door(st);
    const f = new Builder(); f.paint(mix(PAL.paverDark, PAL.slate, .4)).quad([-CW, 0, CD], [CW, 0, CD], [CW, 0, -CD - .16], [-CW, 0, -CD - .16], [0, 1, 0]); const fm = this.mesh(f, this.group, interior({ like: this.mat, floor: true })); mirrorFloor(fm, this.group, { low: ctx.low });
    this.group.add(this.ray = beam({ a: [.34, 1.62, -1.70], b: [.05, .92, .75], r0: [.13, .030], r1: [.62, .42], color: PAL.lamp, power: .16 }), dust(this.mat, [-1.3, .1, -1.6, 1.5, 2.2, 1.5], ctx.low ? 60 : 140)); this.puffs = new Puffs(this, 60, mix(PAL.concrete, PAL.sand, .3));
    this.rattle = new Spring(900, 22); this.pull = new Spring(150, 14); this.sag = new Spring(90, 6); this.at1 = 0;
  }
  fittings(b, st, rnd) {
    // Bunk: steel pan on two chains, thin mattress, folded blanket.
    b.paint(st, { glow: RUSTY, gloss: .3 }).box({ w: .72, h: .035, d: 1.88, x: -1.735, y: .46, z: .42, ch: .010 }); b.tube([[-1.372, .478, -.52], [-1.366, .478, .42], [-1.372, .478, 1.36]], .018, 10); for (const z of [-.40, 1.24]) b.box({ w: .06, h: .12, d: .09, x: -2.07, y: .40, z, ch: .012 });
    const cloth = mix(PAL.denim, PAL.slate, .55); b.paint(cloth, { k: .95 }); smooth(b, [[-.49, .30, .020], [-.475, .325, .042], [-.40, .332, .050], [.0, .335, .043], [.42, .335, .040], [.85, .335, .045], [1.25, .332, .050], [1.325, .325, .042], [1.34, .30, .020]].map(([z, w, h], i) => sec(z, -1.735 + Math.sin(i * 2) * .004, .496 + h, w, h, 5, 26)), { closed: true, cap: 'both' });
    b.paint(mix(PAL.umber, PAL.oxblood, .3)); for (let i = 0; i < 3; i++) smooth(b, [[1.00, .20, .012], [1.01, .225, .019], [1.14, .230, .021], [1.29, .226, .019], [1.30, .20, .012]].map(([z, w, h]) => sec(z + i * .004, -1.78 + i * .006, .612 + i * .036, w - i * .004, h, 4, 18)), { closed: true, cap: 'both' });
    b.paint(PAL.granite, { gloss: .4, k: .8 }); for (const z of [-.40, 1.24]) for (let i = 0; i < 13; i++) { const f = (i + .5) / 13, x = lerp(-1.385, -2.085, f), y = lerp(.485, 1.16, f) - Math.sin(f * PI) * .012, a = Math.atan2(1.16 - .485, -.70); b.at({ x, y, z, rz: a }, () => b.at({ rx: i % 2 ? PI / 2 : 0 }, () => { const P = []; for (let k = 0; k <= 10; k++) { const q = k / 10 * TAU; P.push([Math.cos(q) * .043, Math.sin(q) * .017, 0]); } b.tube(P, .0055, 6, { capStart: false, capEnd: false }); })); }
    // Pipes in the corner with a stop valve, conduit to the lamp, a grille, the drain.
    const pc = mix(PAL.slate, PAL.steel, .3), pipeC = (P, r) => b.paint(pc, { glow: RUSTY, gloss: .28 }).tube(P, r, 12); pipeC([[1.98, 0, 1.52], [1.98, 2.08, 1.52], [1.975, 2.17, 1.50], [1.965, 2.21, 1.42], [1.965, 2.215, -1.70]], .042); pipeC([[1.99, 0, 1.38], [1.99, 1.90, 1.38], [1.985, 1.985, 1.36], [1.98, 2.02, 1.28], [1.98, 2.025, -1.70]], .026);
    b.paint(st, { gloss: .3 }); for (const y of [.42, 1.56]) b.box({ w: .05, h: .045, d: .30, x: 2.06, y, z: 1.45, ch: .010 }); for (const z of [.75, -.35, -1.35]) b.box({ w: .09, h: .30, d: .04, x: 2.05, y: 1.97, z, ch: .010 }); b.paint(pc, { gloss: .3, k: .85 }); for (const y of [.94, 1.02]) b.cyl({ r: .056, h: .022, x: 1.98, y, z: 1.52, seg: 14, ch: .004 });
    b.paint(PAL.oxblood, { gloss: .25 }).at({ x: 1.90, y: .99, z: 1.52, rz: PI / 2 }, () => { const P = []; for (let k = 0; k <= 18; k++) { const q = k / 18 * TAU; P.push([Math.cos(q) * .062, 0, Math.sin(q) * .062]); } b.tube(P, .0085, 7, { capStart: false, capEnd: false }); for (let k = 0; k < 3; k++) { const q = k / 3 * PI; b.tube([[Math.cos(q) * .06, 0, Math.sin(q) * .06], [0, -.004, 0], [-Math.cos(q) * .06, 0, -Math.sin(q) * .06]], .0052, 6); } b.cyl({ r: .012, h: .09, y: -.085, seg: 10 }); });
    b.paint(PAL.granite, { gloss: .3, k: .75 }).tube([[.34, 2.30, -1.665], [.34, 2.47, -1.665], [.30, 2.515, -1.665], [.20, 2.525, -1.665], [-2.03, 2.525, -1.665]], .011, 8); for (const x of [-.3, -1.0, -1.7]) b.box({ w: .03, h: .035, d: .03, x, y: 2.508, z: -1.675, ch: .006 });
    b.at({ x: .34, y: 2.215, z: -CD + .012 }, () => { // bulkhead lamp in its cage
      b.paint(st, { gloss: .3 }).at({ rx: PI / 2 }, () => b.lathe([[.112, -.01], [.112, .022], [.100, .034], [.082, .036]], 22)); b.paint(mix(PAL.lamp, PAL.cream, .4), { glow: 1.25 }); b.at({ rx: PI / 2 }, () => b.lathe([[.083, .03], [.079, .055], [.060, .080], [.030, .092], [.001, .095]], 20));
      b.paint(st, { gloss: .4, k: .8 }); for (let k = 0; k < 4; k++) { const q = k / 4 * PI + .4, c = Math.cos(q), s = Math.sin(q); b.tube([[c * .098, s * .098, .03], [c * .092, s * .092, .066], [c * .06, s * .06, .100], [0, 0, .112], [-c * .06, -s * .06, .100], [-c * .092, -s * .092, .066], [-c * .098, -s * .098, .03]], .0042, 6); } const P = []; for (let k = 0; k <= 18; k++) { const q = k / 18 * TAU; P.push([Math.cos(q) * .082, Math.sin(q) * .082, .083]); } b.tube(P, .0042, 6, { capStart: false, capEnd: false });
    });
    b.at({ x: -.55, y: 2.05, z: CD - .012, ry: PI }, () => { b.paint(PAL.ink).rect(-.21, -.10, .21, .10, .004); b.paint(st, { glow: RUSTY, gloss: .3 }); for (const y of [-.115, .115]) b.box({ w: .48, h: .034, d: .024, y: y - .017, z: .012, ch: .006 }); for (const x of [-.225, .225]) b.box({ w: .034, h: .20, d: .024, x, y: -.10, z: .012, ch: .006 }); for (let i = 0; i < 6; i++) b.at({ y: -.08 + i * .032, z: .010, rx: .6 }, () => b.box({ w: .42, h: .004, d: .030, y: -.002, ch: .001 })); });
    b.paint(st, { gloss: .45, k: .85 }); b.at({ x: .55, z: .55 }, () => { b.box({ w: .27, h: .006, d: .022, z: -.124, ch: .002 }); b.box({ w: .27, h: .006, d: .022, z: .124, ch: .002 }); for (let i = 0; i < 8; i++) b.box({ w: .013, h: .005, d: .23, x: -.119 + i * .034, ch: .002 }); b.paint(PAL.ink).quad([-.13, .001, .12], [.13, .001, .12], [.13, .001, -.12], [-.13, .001, -.12], [0, 1, 0]); });
  }
  door(st) {
    const d = this.leaf = new THREE.Group(); d.position.set(DX, 0, -CD - .03); this.group.add(d); const b = new Builder(), c = mix(PAL.slate, PAL.bottle, .5), lit = { glow: RUSTY, gloss: .28 };
    b.paint(c, lit).box({ w: DW - .012, h: DH - .035, d: .055, x: DW / 2, y: .028, z: -.0275, ch: .008 }); b.paint(c, { ...lit, k: 1.12 });
    const strap = (x0, y0, x1, y1) => { b.box({ w: x1 - x0, h: y1 - y0, d: .014, x: (x0 + x1) / 2, y: y0, z: .005, ch: .004 }); }; strap(.012, .034, .908, .125); strap(.012, 1.868, .908, 1.958); strap(.012, .129, .098, 1.864); strap(.822, .129, .908, 1.864); strap(.102, .94, .818, 1.02);
    const R = []; for (let i = 0; i < 7; i++) { const x = .055 + i * .135; R.push([x, .080], [x, 1.913]); } for (let i = 0; i < 9; i++) { const y = .225 + i * .195; if (Math.abs(y - 1.40) > .14 && Math.abs(y - 1.08) > .20) R.push([.865, y]); R.push([.055, y]); } b.paint(c, { gloss: .45, k: 1.25 }).at({ z: .012 }, () => domes(b, R, .0115));
    b.paint(st, { ...lit, k: .9 }); for (const y of [.34, 1.02, 1.70]) { b.extrude([[-.03, y - .035], [.46, y - .024], [.485, y], [.46, y + .024], [-.03, y + .035]], .012, .018); b.at({ x: -.012, y: y - .06, z: .020 }, () => b.cyl({ r: .019, h: .12, seg: 12, ch: .004 })); b.at({ z: .024 }, () => domes(b, [[.10, y], [.25, y], [.42, y]], .012)); }
    // Slot with light behind bars
    b.at({ x: .46, y: 1.62 }, () => { b.paint(mix(PAL.lamp, PAL.cream, .3), { glow: 1.15 }).rect(-.125, -.030, .125, .030, .003); b.paint(st, { ...lit, k: 1.1 }); for (const y of [-.052, .030]) b.box({ w: .32, h: .024, d: .030, y, z: .013, ch: .006 }); for (const x of [-.145, .145]) b.box({ w: .030, h: .062, d: .030, x, y: -.030, z: .013, ch: .006 }); for (const x of [-.072, 0, .072]) b.box({ w: .013, h: .062, d: .012, x, y: -.031, z: .012, ch: .003 }); });
    // Handle: one bent bar on two feet, bright where hands have been
    b.paint(PAL.steel, { gloss: .55, k: .95 }).tube([[.76, 1.265, .004], [.76, 1.262, .052], [.76, 1.250, .070], [.76, 1.225, .076], [.76, 1.08, .076], [.76, .935, .076], [.76, .910, .070], [.76, .898, .052], [.76, .895, .004]], .0125, 12); b.paint(st, { gloss: .35 }); for (const y of [.895, 1.265]) b.at({ x: .76, y, z: .011, rx: PI / 2 }, () => b.cyl({ r: .034, h: .010, seg: 16, ch: .003 }));
    this.mesh(b, d);
    // The lock: a heavy case screwed on by hand, long ago
    const k = this.lock = new THREE.Group(), q = new Builder(); this.lockAt = new V3(.795, 1.44, .012); k.position.copy(this.lockAt); d.add(k); q.paint(mix(PAL.soot, PAL.umber, .35), { glow: RUSTY, gloss: .42, k: 1.4 }).box({ w: .168, h: .215, d: .040, y: -.1075, z: .020, ch: .010 }); q.paint(mix(PAL.soot, PAL.umber, .2), { gloss: .45, k: 1.7 }).box({ w: .118, h: .118, d: .008, x: .004, y: -.060, z: .042, ch: .003 });
    q.paint(PAL.ochre, { gloss: .5, k: .7 }).at({ x: -.012, y: -.006, z: .0455, rx: PI / 2 }, () => q.lathe([[.020, 0], [.019, .003], [.014, .004]], 16)); q.paint(PAL.ink).at({ x: -.012, y: -.006, z: .0498 }, () => { q.face(Array.from({ length: 10 }, (_, i) => [Math.cos(i / 10 * TAU) * .0055, .003 + Math.sin(i / 10 * TAU) * .0055, 0]), [0, 0, 1]); q.face([[-.0022, 0, 0], [.0022, 0, 0], [.0036, -.012, 0], [-.0036, -.012, 0]], [0, 0, 1]); }); q.paint(PAL.steel, { gloss: .5 }).box({ w: .05, h: .034, d: .018, x: .100, y: .016, z: .018, ch: .004 }); q.box({ w: .05, h: .026, d: .014, x: .098, y: -.058, z: .018, ch: .004 }); this.mesh(q, k);
    const s = new Builder(); s.paint(PAL.steel, { gloss: .5 }).at({ rx: PI / 2 }, () => { s.lathe([[.0045, -.034], [.0050, -.030], [.0050, 0], [.0105, .0005], [.0105, .0030], [.0080, .0050], [.001, .0056]], 12); }); s.paint(PAL.ink).box({ w: .017, h: .0026, d: .001, y: -.0013, z: .0055, ch: .0003 }); const sg = s.geometry(); this.screws = [[-.068, .092], [.068, .092], [-.068, -.092], [.068, -.092]].map(([x, y]) => { const m = new THREE.Mesh(sg, this.mat); k.add(m); return { m, x, y, v: new V3(), w: 0, free: false, turn: hash(x * 100, y * 100) * PI }; });
    this.keeper = new Builder(); this.keeper.paint(st, { glow: RUSTY, gloss: .3 }).box({ w: .075, h: .20, d: .036, x: DX + DW + .092, y: 1.34, z: -CD + .064, ch: .008 }); this.mesh(this.keeper);
    const g = this.grip = new THREE.Group(); g.position.set(.76, 1.08, .076); g.rotation.y = PI; d.add(g); this.hands = [1, -1].map((m) => { const h = new Hand(this.mat, m, ['relax', 'grip']); g.add(h.mesh); return h; });
  }
  start(seed, ammo, vanSpot, target, targetKind, hideout = -1) {
    const H = HIDEOUTS[hideout]; this.leave(); this.hide = H ? hideout : -1; if (H) this.at.set(H.x - DX - DW / 2, CURB + .012, H.z + WALL); else this.at.set(60, -400, 0); this.group.position.copy(this.at); this.mat.uniforms.uOrigin.value.copy(this.at); // the room stands behind its door
    this.reset(seed, ammo); this.go('wake'); this.eye.set(-1.62, .78, 1.0); this.px = -.25; this.pz = .30; this.at1 = 0; this.idle = 9; this.fast = false; this.leaf.rotation.y = 0; if (this.lock.parent !== this.leaf) this.leaf.add(this.lock); this.lock.position.copy(this.lockAt); this.lock.rotation.set(0, 0, 0); this.lock.visible = true; this.lockV = null; this.rattle.set(0); this.pull.set(0); this.sag.set(0); this.puffs.clear(); this.L[2].power = 0; this.L[1].power = 1.5; this.ray.material.uniforms.power.value = .16; this.ray.visible = true;
    for (const s of this.screws) { if (s.m.parent !== this.lock) this.lock.add(s.m); s.free = false; s.out = 0; s.m.position.set(s.x, s.y, .0405); s.m.rotation.set(0, 0, s.turn); s.v.set(0, 0, 0); } this.stuck = 6 + Math.floor(this.rnd() * 5); this.grain = .0200 + this.rnd() * .0050; this.count = 0; this.swing = 0;
  }
  /** Something leaves the door and falls to the floor. */
  loosen(m, v, x, y, z) { this.group.attach(m); v.set(x, y, z); }
  tumble(m, v, dt, spin, r) { if (v.y === 0 && m.position.y <= r + .001) return; v.y -= 9.8 * dt; m.position.addScaledVector(v, dt); m.rotation.x += spin * dt * 7; m.rotation.z += spin * dt * 5; if (m.position.y < r) { m.position.y = r; if (v.y < -.6) { v.y *= -.30; v.x *= .5; v.z *= .5; } else v.set(0, 0, 0); } }
  yank() {
    this.count++; const slip = this.count % this.stuck === 0; this.pull.v += slip ? 3.6 : 2.0; this.rattle.v += (slip ? .15 : .42) * (this.count % 2 ? 1 : -1); this.sag.v += (Math.random() - .3) * 1.1; this.shake = Math.max(this.shake, slip ? .5 : .26); if (slip) { this.cool = .55; this.let = 1; return; } // hands slip off
    this.effort = Math.min(1, this.effort + this.grain * (.8 + this.rnd() * .4) * (1 + this.effort * .4)); this.puffs.add(DX + DW - .05, 1.5 + Math.random() * .4, -CD + .05, 2, .12, .09, 1.8, .18, 0, -.06, .05, .05);
    STEPS.forEach((e, i) => { const s = this.screws[[1, 3, 0, 2][i]]; if (this.effort >= e && !s.free) { s.free = true; this.loosen(s.m, s.v, (Math.random() - .5) * .5, .5, .6 + Math.random() * .4); } });
    if (this.effort >= 1) this.release(false);
  }
  release(kicked) {
    if (this.phase === 'open') return; if (this.hide >= 0) this.ctx.hideout?.open(this.hide); this.go('open'); this.fast = kicked; this.effort = 1; for (const s of this.screws) if (!s.free) { s.free = true; this.loosen(s.m, s.v, (Math.random() - .5) * 2, 1 + Math.random(), 1.5 + Math.random() * 2); } this.lockV = new V3(); this.loosen(this.lock, this.lockV, kicked ? -.6 : .1, kicked ? 1.4 : .3, kicked ? 2.6 : .5); this.shake = kicked ? 2.2 : .8; this.swing = kicked ? -7 : -.6; this.from = this.eye.clone(); this.puffs.add(.74, 1.42, -CD + .08, kicked ? 24 : 8, kicked ? 1.3 : .4, .18, 2.2, .4, 0, 0, .3, .06);
  }
  free() { if (this.state === 'held') this.release(true); }
  get outside() { return this.hide >= 0 && this.phase === 'open'; }
  /** The street gets its door back; slam: it falls shut behind you. */
  leave(slam = false) { if (this.hide >= 0) this.ctx.hideout?.shut(this.hide, slam); }
  update(t, dt, camera, input) {
    const i = input || NONE, E = this.eye, L = this.L; this.T += dt; this.pt += dt; if (this.state !== 'held') { this.dark = 1; this.end(t, dt, camera); return; } let pitch = 0, yaw = 0, roll = 0; const p = this.pt;
    if (this.phase === 'wake') { // comes round on the bunk, sits up, stands
      const a = ss(1.2, 2.9, p), b = ss(3.0, 4.9, p); this.look(dt, i, -.7, .7, -.5, .5); E.set(lerp(lerp(-1.62, -1.42, a), this.px, b), lerp(lerp(.74, 1.16, a), 1.60, b) - Math.sin(b * PI) * .06, lerp(lerp(1.0, .62, a), this.pz, b)); pitch = lerp(lerp(.95, -.42, a), 0, b) + this.ly; yaw = lerp(lerp(.5, -1.15, a), -.12, b) + this.lx; roll = lerp(-.62, 0, a) + Math.sin(p * 1.7) * .03 * (1 - b);
      this.dark = 1 - ss(.2, 1.0, p) * (1 - .85 * Math.exp(-(((p - 1.25) / .16) ** 2))) * (1 - .6 * Math.exp(-(((p - 2.1) / .13) ** 2))); this.edge = .7 * (1 - ss(1, 4, p)); if (p > 4.9) { this.tx = this.lx = this.lx - .12; this.go('free'); }
    } else if (this.phase === 'free') {
      this.dark = 0; this.edge = 0; this.idle += dt; if (this.heave(dt, i, .20, .46)) { this.idle = 0; if (this.at1 > .82) this.yank(); else this.cool = 0; } const m = i.move, walking = m && (Math.abs(m[0]) > .1 || Math.abs(m[1]) > .1); if (walking && this.idle > .5) this.idle = 9; const near = this.idle < 2.6 ? 1 : 0; this.at1 += clamp(near - this.at1, -dt / .85, dt / .75); const k = ss(0, 1, this.at1);
      if (walking && !near) { const s = Math.sin(this.lx), c = Math.cos(this.lx); this.px = clamp(this.px + (m[0] * c - m[1] * s) * 1.5 * dt, -1.02, 1.55); this.pz = clamp(this.pz + (-m[0] * s - m[1] * c) * 1.5 * dt, -1.12, 1.18); }
      // Let the view turn freely in the room, but hold it on the lock while working.
      this.look(dt, i, -1e4, 1e4, -1.2, 1.2); if (near) { const w = Math.round(this.lx / TAU) * TAU; this.lx -= w; this.tx -= w; this.tx = ease(this.tx, clamp(this.tx, -.85, .75), 4.5, dt); this.ty = ease(this.ty, clamp(this.ty, -.45, .75), 4.5, dt); } this.pull.step(dt);
      E.set(lerp(this.px, .50, k) + wob(t * .5, 1) * .010, 1.58 + wob(t * .7, 4) * .006 - k * .05 - this.pull.x * .10, lerp(this.pz, -1.05, k) + this.pull.x * .55); pitch = this.ly - k * .22 + this.pull.x * .5; yaw = this.lx - k * .16; roll = this.rattle.x * 1.4 + wob(t * .4, 9) * .004;
    } else { // the lock is off and the door comes in at you: a step back, and out into the street, still stumbling
      const w = this.fast ? .30 : .10, F = this.from, a = ss(0, w + .55, p), b = ss(w + .75, w + 2.75, p), end = this.hide >= 0 ? -WALL - 1.25 : -WALL + .1; this.at1 = Math.max(0, this.at1 - dt * 3); this.look(dt, i, -1e4, 1e4, -1.2, 1.2); const k = ss(0, 1, this.at1), home = Math.round(this.lx / TAU) * TAU, c = ss(w + .3, w + 1.5, p), z = lerp(F.z, Math.max(F.z, -.42), a), trip = Math.exp(-(((b - .62) / .13) ** 2));
      E.set(lerp(F.x, .34, a), lerp(lerp(F.y, 1.60, a), 1.66 - .012, b) - trip * .13 - Math.abs(Math.sin(b * PI * 3)) * .022, lerp(z, end, b)); pitch = (this.ly - k * .22) * (1 - c) - trip * .10 - (1 - b) * a * .04; yaw = lerp(this.lx - k * .16, home, c); roll = trip * .05;
      this.swing += ((this.fast ? 46 : 15) * (-1.62 - this.leaf.rotation.y) - this.swing * (this.fast ? 6 : 5)) * dt; this.leaf.rotation.y = clamp(this.leaf.rotation.y + this.swing * dt, -1.74, 0); const o = ss(.1, 1.2, -this.leaf.rotation.y); L[2].power = o * 5; L[1].power = 1.5 * (1 - o); this.ray.material.uniforms.power.value = .16 * (1 - o); if (this.hide < 0) this.dark = ss(w + 1.2, w + 2.2, p); if (p > w + 2.8) { this.finish('out'); if (this.hide >= 0) this.dark = 0; }
    }
    // Door, lock and hands
    this.rattle.step(dt); this.sag.to = this.effort > .2 ? -.02 - this.effort * .11 : 0; this.sag.step(dt); this.let = Math.max(0, (this.let || 0) - dt * 2.4); if (this.phase !== 'open') this.leaf.rotation.y = clamp(this.rattle.x * .5, -.010, .012);
    if (!this.lockV) { this.lock.rotation.z = this.sag.x; this.lock.position.set(this.lockAt.x + this.rattle.x * .06, this.lockAt.y - ss(.4, 1, this.effort) * .012, this.lockAt.z + ss(.55, 1, this.effort) * .016 + Math.abs(this.rattle.x) * .10); this.lock.rotation.x = ss(.6, 1, this.effort) * .10; } else this.tumble(this.lock, this.lockV, dt, 1, .022);
    this.screws.forEach((s, n) => { if (s.free) { this.tumble(s.m, s.v, dt, 1.6, .008); return; } const e = STEPS[[2, 0, 3, 1][n]], o = clamp((this.effort - e + .20) / .20); s.out = ease(s.out, o, 9, dt); s.m.position.z = .0405 + s.out * .024; s.m.rotation.set(s.out * -.12, 0, s.turn - s.out * 13); });
    const k = ss(.35, 1, this.at1); for (const h of this.hands) { wrap(h, h.side * .066); const off = 1 - k * (1 - this.let * .28); h.mesh.position.y -= off * .85; h.mesh.position.z -= off * .42; h.mesh.position.x -= h.side * off * .10; h.pose('relax', 'grip', ss(.5, .95, this.at1) * (1 - this.let * .8)); h.mesh.visible = k > .01; }
    L[0].power = 1.75 * (1 + wob(t * .8, 3) * .03); this.puffs.step(dt, .55); this.rot.set(pitch, yaw, roll); this.end(t, dt, camera);
  }
}

// ═════════════════════════ VAN, INSIDE ═════════════════════════
// Local space: the van's nose is toward -z and the rear doors stand at +z. The rack with monitors covers the wall at -x.
const BX = .88, BZ = 1.66, BH = 1.80;
// [middle, underside, width, height] of the glass on the rack. The first eight watch the target, the small one at the bottom the street.
const SCREENS = [[-.76, 1.150, .40, .303], [-.24, 1.150, .48, .364], [.28, 1.150, .40, .303], [.76, 1.150, .40, .303], [-.76, .640, .40, .303], [-.28, .640, .40, .303], [.23, .640, .46, .348], [.75, .640, .42, .318], [.76, .208, .24, .182]], PLACE = 8;
// The ring round the target, one camera to a monitor: [bearing from the way they face (+ = their left), distance, height, lens, height it looks at].
// Above: half right, front, half left, left. Below: right, half right from behind, back, half left from behind.
const RING = [[-PI / 4, 2.5, 1.55, 40, 1.00], [0, 2.4, 1.50, 40, 1.05], [PI / 4, 2.5, 1.35, 40, 1.00], [PI / 2, 2.7, 1.45, 40, .95], [-PI / 2, 2.7, 1.30, 40, .95], [-PI * .75, 2.7, 1.75, 40, .96], [PI, 2.8, 1.60, 38, .94], [PI * .75, 2.7, 1.40, 40, .96]];
const SWING = [0, .28, -.28, .5, -.5]; // how far a camera may step aside when something stands in its place
// Street cameras: [distance, bearing from the van, height, lens, how far they pan]
const VIEWS = [[15, .62, 7.4, 36, .16], [8.5, 2.5, 3.1, 52, .22], [27, -.52, 12.5, 25, .10], [6.2, -1.75, 1.25, 60, .20], [19, 3.45, 5.2, 30, .16], [4.6, 1.25, 4.4, 66, .18]];
const inside = (x, z, pad) => { for (const b of Object.values(BUILDINGS)) { let d = -1e9; const P = b.poly; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); d = Math.max(d, ((p[1] - q[1]) * (x - p[0]) + (q[0] - p[0]) * (z - p[1])) / l); } if (d < pad) return true; } return false; };
const screenMaterial = (map, tube) => new THREE.ShaderMaterial({
  uniforms: { map: { value: map }, uOn: { value: 0 }, uSeed: { value: 0 }, uTime: U.uTime, uDip: { value: 0 } }, defines: tube ? { TUBE: '' } : {},
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vP; void main(){ vUv=uv; vec4 m=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vP=m.xyz; gl_Position=projectionMatrix*m; }`,
  fragmentShader: `uniform sampler2D map; uniform float uOn,uSeed,uTime,uDip; varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){
#ifdef TUBE
  vec2 q=vUv-.5; vec2 u=vUv+q*dot(q,q)*.05; float t=mod(uTime,600.);
  vec3 c=vec3(texture2D(map,u+vec2(.0016,0.)).r,texture2D(map,u).g,texture2D(map,u-vec2(.0016,0.)).b); c=max(c,0.); c=c*1.7/(1.+c*1.25); float l=dot(c,vec3(.25,.65,.10));
  c=mix(vec3(l),c,.84)*vec3(.92,1.,1.03)+vec3(.012,.020,.024); c*=.93+.07*sin(u.y*560.); c*=1.+.06*smoothstep(.90,1.,sin((u.y+t*.07+uSeed)*6.283));
  c*=1.-smoothstep(.42,.74,length(q*vec2(.92,1.)))*.6; c*=uOn*(1.-uDip*.6); vec3 n=normalize(vN), v=normalize(-vP); c+=vec3(.10,.12,.15)*pow(1.-max(dot(n,v),0.),3.)*.5;
#else
  vec3 c=max(texture2D(map,vUv).rgb,0.)*1.25; vec3 g=mix(vec3(.30,.16,.12),vec3(.10,.14,.26),vUv.y); c=mix(g,c,uOn); vec2 q=abs(vUv-.5)*2.; c=mix(c,g*.5,smoothstep(.80,1.,max(q.x,q.y))*.7);
#endif
  gl_FragColor=vec4(c,1.); }`,
});
class Van extends Stage {
  constructor(ctx) {
    super(ctx, 'van', [180, -400, 0], { ambient: PAL.slate, ambientPower: .12, haze: .03, lamps: [
      { pos: [.10, 1.70, -.75], color: mix(PAL.lamp, PAL.cream, .3), power: .26, range: 4, size: .08 },
      { pos: [-.40, 1.10, -.05], color: mix(PAL.glassBlue, PAL.steel, .55), power: .75, range: 3.6, dir: [1, .02, 0], cone: 1.45, size: .35 },
      { pos: [0, 1.5, 2.7], color: mix(PAL.lamp, PAL.cream, .3), power: 0, range: 7, dir: [0, -.10, -1], cone: 1.0, size: .4 }, { power: 0 }, { power: 0 }, { power: 0 }] });
    const low = ctx.low, S = low ? [208, 158] : [352, 266], rt = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: low ? 0 : 2 }); this.shell(); this.rack();
    this.cams = SCREENS.map((s) => { const c = new THREE.PerspectiveCamera(40, s[2] / s[3], .4, 750); return c; }); this.ring = RING.map(() => ({ on: false, t: 0, d: 0, off: 0 })); this.him = { on: false, x: 0, y: 0, z: 0, yaw: 0, t: 0, kind: null }; this.studio = null; this.rts = SCREENS.map(() => rt(...S)); this.wide = new THREE.PerspectiveCamera(46, 1.6, .3, 750); this.wrt = rt(low ? 320 : 640, low ? 200 : 400);
    this.glass = SCREENS.map(([x, y, w, h], i) => { const g = new THREE.PlaneGeometry(w, h, 10, 8), P = g.attributes.position; for (let k = 0; k < P.count; k++) { const u = P.getX(k) / w * 2, v = P.getY(k) / h * 2; P.setZ(k, .011 * (1 - u * u * .55 - v * v * .45)); } g.computeVertexNormals(); const m = new THREE.Mesh(g, screenMaterial(this.rts[i].texture, true)); m.position.set(x, y + .030 + h / 2, .134); m.material.uniforms.uSeed.value = i * .37; this.stand.add(m); return m; });
    this.doors = [1, -1].map((s) => this.door(s)); const w = this.street = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.5), screenMaterial(this.wrt.texture, false)); w.position.set(0, 1.28, BZ + 2.5); w.rotation.y = PI; w.visible = false; this.group.add(w);
    // Bullet marks: metal pushed inwards round a bright hole, each with its own shaft of street light.
    const b = new Builder(); b.at({ rx: PI / 2 }, () => { b.paint(mix(PAL.slate, PAL.soot, .3), { gloss: .35 }).lathe([[.075, .0005], [.052, .004], [.034, .010], [.022, .015]], 18); b.paint(PAL.steel, { gloss: .6 }).lathe([[.0225, .015], [.014, .019], [.0095, .014]], 14); b.paint(mix(PAL.lamp, PAL.white, .4), { glow: 2 }).lathe([[.0100, .0145], [.0002, .0150]], 12); }); b.paint(PAL.steel, { gloss: .6 }); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + .3, c = Math.cos(a), s = Math.sin(a), r = .010, o = .016 + hash(i, 3) * .010, z = .020 + hash(i, 8) * .010; b.face([[c * r - s * .006, s * r + c * .006, .014], [c * r + s * .006, s * r - c * .006, .014], [c * o, s * o, z]], [-c, -s, 1]); b.face([[c * r - s * .006, s * r + c * .006, .013], [c * r + s * .006, s * r - c * .006, .013], [c * o, s * o, z - .001]], [c, s, -1]); }
    const g = b.geometry(); this.marks = [[-.47, 1.26, BZ - .03, PI, .10, -.10], [.36, 1.04, BZ - .03, PI, -.16, .02], [.58, 1.44, BZ - .03, PI, -.30, -.16], [-.22, .74, BZ - .03, PI, .06, .16], [.14, 1.50, BZ - .03, PI, .04, -.24], [-BX + .012, 1.33, 1.28, PI / 2, .30, -.10], [BX - .012, 1.28, 1.24, -PI / 2, -.34, -.12], [-BX + .012, .84, 1.16, PI / 2, .22, .10], [BX - .012, .92, .98, -PI / 2, -.26, .12]].map(([x, y, z, ry, sx, sy]) => {
      const m = new THREE.Mesh(g, this.mat), n = new V3(Math.sin(ry) + (Math.abs(Math.sin(ry)) < .5 ? sx : 0), sy, Math.cos(ry) + (Math.abs(Math.sin(ry)) < .5 ? 0 : -Math.abs(sx))).normalize(), door = Math.abs(z - (BZ - .03)) < .001 ? (x > 0 ? this.doors[0] : this.doors[1]) : null, at = new V3(x, y, z), B = at.clone().addScaledVector(n, 2.3); (door ? door.g : this.group).add(m); m.position.copy(at); if (door) m.position.sub(door.g.position); m.rotation.y = ry;
      const f = beam({ a: at, b: B, r0: [.014, .014], r1: [.13, .13], color: mix(PAL.lamp, PAL.cream, .35), power: 0 }); this.group.add(f); return { m, f, at, n, s: new Spring(420, 20), p: 0, on: false }; });
    this.group.add(dust(this.mat, [-.8, .1, -1.5, .8, 1.7, 1.6], low ? 60 : 150)); this.puffs = new Puffs(this, 70, mix(PAL.concrete, PAL.sand, .3)); this.sway = new Spring(70, 5); this.jolt = new Spring(120, 7); this.list = [];
  }
  shell() {
    const b = new Builder(), skin = mix(PAL.slate, PAL.steel, .25), rib = mix(PAL.slate, PAL.soot, .25), ply = mix(PAL.sand, PAL.umber, .50), M = { glow: RUSTY, gloss: .24 };
    b.paint(mix(PAL.umber, PAL.soot, .5), { gloss: .18 }).quad([-BX, 0, -BZ], [BX, 0, -BZ], [BX, 0, BZ + .1], [-BX, 0, BZ + .1], [0, 1, 0]); b.paint(PAL.soot, { gloss: .25, k: 1.3 }); for (let i = 0; i < 11; i++) b.box({ w: .045, h: .010, d: BZ * 2 - .04, x: -.75 + i * .15, y: 0, z: 0, ch: .004 }); b.paint(PAL.steel, { gloss: .45, k: .8 }).box({ w: BX * 2, h: .022, d: .10, y: 0, z: BZ + .03, ch: .008 });
    for (const s of [-1, 1]) {
      b.paint(skin, M).quad([s * BX, 0, -BZ], [s * BX, 0, BZ], [s * BX, 1.52, BZ], [s * BX, 1.52, -BZ], [-s, 0, 0]);
      const G = []; for (let i = 0; i <= 6; i++) { const a = i / 6 * PI / 2; G.push([-BZ, 0, BZ].map((z) => [s * (BX - .28 + Math.cos(a) * .28), 1.52 + Math.sin(a) * .28, z])); } smooth(b, G, { dir: () => [-s, -1, 0] });
      for (let i = 0; i < 4; i++) { const z0 = lerp(-BZ + .01, BZ - .06, i / 4), z1 = lerp(-BZ + .01, BZ - .06, (i + 1) / 4); b.paint(ply, { glow: WOOD, gloss: .08, k: .9 + hash(i, s + 2) * .2 }).box({ w: .018, h: .98, d: z1 - z0 - .010, x: s * (BX - .010), y: .05, z: (z0 + z1) / 2, ch: .004 }); b.paint(PAL.steel, { gloss: .5 }); for (const y of [.14, .54, .94]) for (const z of [z0 + .06, z1 - .06]) b.at({ x: s * (BX - .019), y, z, ry: -s * PI / 2 }, () => domes(b, [[0, 0]], .007)); }
      b.paint(rib, M); for (const z of [-1.56, -.92, -.28, .36, 1.00, 1.58]) { b.box({ w: .040, h: .46, d: .075, x: s * (BX - .018), y: 1.05, z, ch: .010 }); const P = []; for (let i = 0; i <= 7; i++) { const a = i / 7 * PI / 2; P.push([s * (BX - .30 + Math.cos(a) * .272), 1.50 + Math.sin(a) * .272, z]); } b.tube(P, .024, 8); } b.box({ w: .030, h: .060, d: BZ * 2 - .02, x: s * (BX - .014), y: 1.045, z: 0, ch: .010 });
      b.paint(rib, M).box({ w: .24, h: .33, d: .84, x: s * (BX - .115), y: 0, z: .42, ch: .055 });
    }
    b.paint(skin, M).quad([-(BX - .28), BH, -BZ], [BX - .28, BH, -BZ], [BX - .28, BH, BZ], [.28 - BX, BH, BZ], [0, -1, 0]); b.paint(rib, M); for (const z of [-1.56, -.92, -.28, .36, 1.00, 1.58]) b.box({ w: (BX - .28) * 2, h: .034, d: .060, y: BH - .034, z, ch: .010 });
    // Bulkhead with two pressed panels and a shut hatch
    b.at({ z: -BZ }, () => { b.paint(skin, M).rect(-BX, 0, BX, BH, 0); b.paint(rib, M); for (const x of [-.44, .44]) { b.box({ w: .80, h: 1.46, d: .024, x, y: .10, z: .008, ch: .010 }); b.paint(skin, { ...M, k: .85 }).box({ w: .66, h: .62, d: .020, x, y: .20, z: .018, ch: .009 }); b.paint(rib, M); } b.paint(PAL.soot, { gloss: .3 }).box({ w: .46, h: .26, d: .030, x: .36, y: 1.12, z: .022, ch: .010 }); b.paint(PAL.ink, { gloss: .5 }).box({ w: .40, h: .20, d: .012, x: .36, y: 1.15, z: .036, ch: .005 }); });
    b.paint(PAL.soot, { gloss: .3 }).box({ w: .22, h: .030, d: .11, x: .10, y: BH - .062, z: -.62, ch: .010 }); b.paint(mix(PAL.lamp, PAL.cream, .4), { glow: .95 }).box({ w: .18, h: .014, d: .075, x: .10, y: BH - .073, z: -.62, ch: .006 });
    // Door posts and header, then the bench the captive sits on
    b.paint(rib, M); for (const s of [-1, 1]) b.box({ w: .060, h: 1.70, d: .10, x: s * (BX - .005), y: 0, z: BZ + .02, ch: .014 }); b.box({ w: 1.60, h: .13, d: .10, y: 1.69, z: BZ + .02, ch: .014 }); b.paint(ply, { glow: WOOD, gloss: .1, k: 1.05 }).box({ w: .36, h: .035, d: 1.50, x: .68, y: .42, z: -.72, ch: .008 }); b.paint(rib, M); for (const z of [-1.38, -.72, -.06]) b.box({ w: .30, h: .42, d: .030, x: .70, y: 0, z, ch: .008 }); this.mesh(b);
  }
  rack() {
    const g = this.stand = new THREE.Group(); g.position.set(-BX + .235, 0, -.10); g.rotation.y = PI / 2; this.group.add(g); const b = new Builder(), fr = mix(PAL.soot, PAL.slate, .3), cs = mix(PAL.umber, PAL.soot, .72);
    b.paint(fr, { gloss: .3, k: 1.2 }); for (const x of [-1.02, 1.02]) for (const z of [-.17, .17]) b.box({ w: .036, h: 1.62, d: .036, x, y: 0, z, ch: .006 }); for (const y of [.600, 1.110]) { b.box({ w: 2.06, h: .026, d: .40, y, ch: .006 }); b.box({ w: 2.06, h: .040, d: .012, y: y + .010, z: .196, ch: .004 }); } for (const x of [-1.02, 1.02]) b.tube([[x, .10, -.17], [x, .58, .16]], .010, 6);
    SCREENS.forEach(([x, y, w, h], i) => b.at({ x, y: y - .012 }, () => { // cabinet, bezel round a sunken tube, controls
      const W = w + .060, H = h + .085, hex = i % 3 === 1 ? mix(PAL.slate, PAL.soot, .4) : cs; b.paint(hex, { gloss: .22, k: 1.5 }); b.loft([[-.175, .56, .60, .10], [-.150, .62, .66, .10], [-.02, .93, .95, .02], [.095, 1, 1, 0], [.125, 1, 1, 0]].map(([z, sx, sy, dy]) => { const X = W / 2 * sx, Y = H * sy, o = dy * H, c = .014; return [[X, o + c, z], [X, o + Y - c, z], [X - c, o + Y, z], [c - X, o + Y, z], [-X, o + Y - c, z], [-X, o + c, z], [c - X, o, z], [X - c, o, z]]; }), { flat: true });
      const f = .150, top = .026, bot = .042; b.paint(hex, { gloss: .3, k: 1.9 }); b.box({ w: W, h: bot, d: .040, y: 0, z: f - .020, ch: .008 }); b.box({ w: W, h: top, d: .040, y: H - top, z: f - .020, ch: .008 }); for (const s of [-1, 1]) b.box({ w: .030, h: H - bot - top + .008, d: .040, x: s * (W / 2 - .015), y: bot - .004, z: f - .020, ch: .008 });
      b.paint(PAL.ink).rect(-w / 2 - .004, bot - .002, w / 2 + .004, bot + h + .012, .128); b.paint(PAL.steel, { gloss: .45, k: .8 }); for (let k = 0; k < (i % 2 ? 2 : 3); k++) b.at({ x: W / 2 - .045 - k * .034, y: bot / 2, z: f, rx: PI / 2 }, () => b.lathe([[.0095, 0], [.0090, .010], [.0070, .012], [.001, .012]], 12)); b.paint(i === 2 ? PAL.ochre : PAL.copper, { glow: 1.3 }).box({ w: .007, h: .005, d: .004, x: -W / 2 + .035, y: bot / 2 - .002, z: f, ch: .001 });
      b.paint(PAL.ink); for (let k = 0; k < 4; k++) b.box({ w: .022, h: .003, d: .002, x: -W / 2 + .075 + k * .028, y: bot / 2 - .001, z: f, ch: .0008 });
    }));
    // Signal box (it sits on the wheel arch), power strip on its shelf, and the cables that hang between everything
    b.paint(fr, { gloss: .3, k: 1.5 }).box({ w: .44, h: .085, d: .28, x: -.72, y: .332, z: .0, ch: .010 }); b.box({ w: .36, h: .055, d: .26, x: -.70, y: .419, z: .0, ch: .008 }); b.paint(fr, { gloss: .3, k: 1.2 }).box({ w: 1.10, h: .022, d: .36, x: .485, y: .172, ch: .006 }); for (let i = 0; i < 6; i++) b.paint(i === 4 ? PAL.ochre : PAL.copper, { glow: i % 3 ? 1.2 : .35 }).box({ w: .008, h: .008, d: .003, x: -.90 + i * .026, y: .372, z: .141, ch: .001 });
    b.paint(PAL.bone, { gloss: .2, k: .55 }).box({ w: .42, h: .040, d: .055, x: .30, y: .195, z: .06, ch: .008 }); const rnd = rng(7); SCREENS.forEach(([x, y, w], i) => { const e = x + w * .3 * (i % 2 ? 1 : -1), q = y < 1 ? .60 : 1.11; if (i === PLACE) { b.paint(PAL.ink, { gloss: .2, k: 1.4 }).tube([[x, y + .10, -.15], [x - .10, y + .05, -.175], [x - .20, y + .035, -.14], [.50, y + .06, -.02], [.48, .236, .06]], .0065, 7); return; } b.paint([PAL.ink, PAL.soot, mix(PAL.oxblood, PAL.ink, .4)][i % 3], { gloss: .2, k: 1.4 }); b.tube([[x, y + .16, -.17], [x + (e - x) * .5, y + .02, -.212], [e, q - .10, -.206], [lerp(e, .2, .4), q - .24 - rnd() * .10, -.19], [.13 + i * .043, .30, -.06], [.13 + i * .043, .236, .06]], .0065, 7); });
    for (let i = 0; i < 4; i++) { const x = -.86 + i * .10; b.paint(i % 2 ? PAL.slate : PAL.ink, { gloss: .2, k: 1.3 }).tube([[x, .378, .142], [x + .02, .355, .185], [x + .12, .245 - i * .012, .210], [x + .48, .215 - i * .008, .215], [.06 + i * .03, .222, .150], [.13 + i * .03, .225, .085]], .0055, 7); } this.mesh(b, g);
  }
  door(s) {
    const g = new THREE.Group(), b = new Builder(), c = mix(PAL.slate, PAL.steel, .22), r = mix(PAL.slate, PAL.soot, .25), W = .838, M = { glow: RUSTY, gloss: .25 }; g.position.set(s * .848, 0, BZ + .005); this.group.add(g);
    b.at({ sx: -s }, () => { // local x runs from the hinge to the middle, inner face toward -z
      b.paint(c, M).box({ w: W, h: 1.655, d: .030, x: W / 2, y: .028, z: 0, ch: .008 }); b.paint(r, M); for (const x of [.045, W - .052]) b.box({ w: .080, h: 1.60, d: .024, x, y: .055, z: -.024, ch: .008 }); for (const y of [.055, .62, 1.10, 1.585]) b.box({ w: W - .17, h: .075, d: .024, x: W / 2, y, z: -.024, ch: .008 }); b.paint(c, { ...M, k: .85 }); for (const [y, h] of [[.165, .42], [.73, .335], [1.21, .34]]) b.box({ w: W - .24, h, d: .012, x: W / 2 - .004, y, z: -.018, ch: .005 });
      b.paint(PAL.steel, { gloss: .5, k: .85 }).tube([[W - .052, .07, -.050], [W - .052, 1.64, -.050]], .0095, 10); for (const y of [.12, .86, 1.60]) b.box({ w: .040, h: .050, d: .030, x: W - .052, y: y - .025, z: -.048, ch: .006 }); b.paint(PAL.soot, { gloss: .35, k: 1.3 }); if (s > 0) { b.box({ w: .13, h: .075, d: .030, x: W - .105, y: .795, z: -.050, ch: .010 }); b.tube([[W - .10, .832, -.066], [W - .14, .832, -.088], [W - .26, .826, -.092]], .010, 8); } for (const y of [.22, .86, 1.50]) b.at({ x: .004, y: y - .05, z: -.012 }, () => b.cyl({ r: .013, h: .10, seg: 10, ch: .003 }));
    }); this.mesh(b, g); return { g, s, w: 0 };
  }
  start(seed, ammo, spot, target = null, kind = null) {
    this.who = typeof target === 'function' ? target : null; this.kindOf = kind; this.him.on = false; this.him.kind = null; for (const q of this.ring) q.on = false; this.drawn = 0; this.studioAt = 0; this.grumbled = false;
    this.reset(seed, ammo); this.go('held'); this.eye.set(.54, 1.03, -.30); this.spot = spot; this.next = 0; this.tick = 0; this.hits = 0; this.dip = 0; this.order = this.marks.map((_, i) => i); const r = this.rnd; for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), q = this.order[i]; this.order[i] = this.order[j]; this.order[j] = q; }
    for (const m of this.marks) { m.on = false; m.p = 0; m.s.set(0); m.m.visible = false; m.f.visible = false; m.f.material.uniforms.power.value = 0; } for (const d of this.doors) { d.g.rotation.y = 0; d.w = 0; } this.sway.set(0); this.jolt.set(0); this.puffs.clear(); this.street.visible = false; this.street.material.uniforms.uOn.value = 0; this.seen = this.glass.map(() => false); for (const g of this.glass) g.material.uniforms.uOn.value = 0; for (let i = 2; i < 6; i++) this.L[i].power = 0;
    // Hang the street cameras: walk out from the van and stop before the first wall.
    const [sx, sz, sy] = spot; this.home = VIEWS.map(([d, a, h], i) => { const b = sy + a + (r() - .5) * .5, ux = Math.sin(b), uz = Math.cos(b); let k = 2.6, reach = d * (.9 + r() * .2); for (let q = 2.6; q <= reach; q += .4) { const x = sx + ux * q, z = sz + uz * q; if (inside(x, z, 1.1) || (x < westLine(z) - 14) || (x > eastLine(z) + 14)) break; k = q; } return { x: sx + ux * k, y: groundY(sx, sz) + h * (k < d * .5 ? .75 : 1), z: sz + uz * k, a: r() * TAU, v: .10 + r() * .06, i }; }); this.aim(U.uTime.value);
  }
  /** Where the target is now, without the small jerks of somebody else's clock. */
  track(t) {
    let q = null; if (this.who) try { q = this.who(); } catch (e) { if (!this.grumbled) { this.grumbled = true; console.error(e); } } const P = this.him; if (!q || !Number.isFinite(q.x + q.z + q.yaw)) { P.on = false; return; }
    const dt = clamp(t - P.t, 0, .25), far = !P.on || Math.hypot(q.x - P.x, q.z - P.z) > 4, k = far ? 1 : 1 - Math.exp(-20 * dt), w = far ? 1 : 1 - Math.exp(-4.5 * dt); if (far) for (const s of this.ring) s.on = false;
    P.x += (q.x - P.x) * k; P.z += (q.z - P.z) * k; P.yaw += Math.atan2(Math.sin(q.yaw - P.yaw), Math.cos(q.yaw - P.yaw)) * w; P.y = Number.isFinite(q.y) ? q.y : groundY(P.x, P.z); P.kind = q.kind || P.kind; P.t = t; P.on = true;
  }
  /** Metres of open air from the target towards bearing a, at most d: walls and street furniture, then cars. */
  open(a, d) {
    const P = this.him, X = this.ctx.collide, ux = Math.sin(a), uz = Math.cos(a); let f = d;
    if (X && X.sweep) f = d * X.sweep(P.x, P.z, P.x + ux * d, P.z + uz * d, .22); else for (let q = .6; q <= d; q += .3) if (inside(P.x + ux * q, P.z + uz * q, .3)) { f = q - .3; break; }
    const cars = this.ctx.traffic && this.ctx.traffic.cars; if (cars) for (let i = 0; i < cars.length; i++) {
      const v = cars[i], dx = P.x - v.x, dz = P.z - v.z, hl = (v.len || 4.6) / 2 + .25, hw = (v.hw || .95) + .25; if (dx * dx + dz * dz > (hl + 4) * (hl + 4)) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw), x = dx * c - dz * s, z = dx * s + dz * c, vx = ux * c - uz * s, vz = ux * s + uz * c; if (Math.abs(x) < hw && Math.abs(z) < hl) continue; let t0 = 0, t1 = f;
      if (Math.abs(vx) < 1e-5) { if (Math.abs(x) > hw) continue; } else { const p = (-hw - x) / vx, q = (hw - x) / vx; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (Math.abs(vz) < 1e-5) { if (Math.abs(z) > hl) continue; } else { const p = (-hl - z) / vz, q = (hl - z) / vz; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (t0 < t1) f = Math.min(f, t0);
    }
    return f;
  }
  lens(c, fov) { if (Math.abs(c.fov - fov) > .05) { c.fov = fov; c.updateProjectionMatrix(); } }
  /** Camera i of the ring, on its own side of the target. Where there is no room it steps aside a little, then comes closer and looks down from higher up. */
  hang(i, t) {
    const R = RING[i], P = this.him, s = this.ring[i], c = this.cams[i], dt = s.on ? clamp(t - s.t, 0, .5) : 9; let to = 0, most = -1; for (const o of SWING) { const f = this.open(P.yaw + R[0] + o, R[1]); if (f > most) { most = f; to = o; } if (f >= 1.7) break; }
    s.off = s.on ? ease(s.off, to, 3, dt) : to; const a = P.yaw + R[0] + s.off, f = Math.max(.7, this.open(a, R[1])); s.d = s.on ? Math.min(f, ease(s.d, f, 2.5, dt)) : f; s.t = t; s.on = true;
    const near = clamp((1.8 - s.d) / 1.1), h = lerp(R[2], 2.55, near); this.lens(c, lerp(R[3], 54, near)); c.position.set(P.x + Math.sin(a) * s.d, P.y + h, P.z + Math.cos(a) * s.d); c.lookAt(P.x, P.y + lerp(R[4], 1.08, near), P.z); c.updateMatrixWorld(); return c;
  }
  /** Street camera n, seen on monitor i: slow pans, each at its own pace. */
  place(i, n, t) {
    const [sx, sz] = this.spot, y = groundY(sx, sz), h = this.home[n], c = this.cams[i], v = VIEWS[n], p = Math.sin(t * h.v + h.a) * v[4] + Math.sin(t * h.v * .37 + h.a * 2) * v[4] * .4, dx = sx - h.x, dz = sz - h.z, s = Math.sin(p), q = Math.cos(p); this.lens(c, v[3] * (1 + .07 * Math.sin(t * .05 + n)));
    c.position.set(h.x, h.y, h.z); c.lookAt(h.x + dx * q + dz * s, y + 1.25 + Math.sin(t * h.v * .6 + n) * .35, h.z - dx * s + dz * q); c.updateMatrixWorld(); return c;
  }
  /** The camera of monitor i, in its place. */
  camera(i, t) { return i < PLACE && this.him.on ? this.hang(i, t) : this.place(i, i < PLACE ? i % VIEWS.length : Math.floor(t / 7) % VIEWS.length, t); }
  /** Nobody in the street to film, but we know who it is. */
  posing() { return !this.him.on && !!Studio && !!(this.him.kind || this.kindOf); }
  aim(t) {
    const [sx, sz, sy] = this.spot, y = groundY(sx, sz); if (this.phase === 'burst') { const c = this.wide, bx = -Math.sin(sy), bz = -Math.cos(sy); c.position.set(sx + bx * 2.9, y + 1.45, sz + bz * 2.9); c.lookAt(sx + bx * 12, y + 1.55, sz + bz * 12); c.updateMatrixWorld(); this.feedCam = c; return; }
    this.track(t); this.feedCam = this.camera(this.next < PLACE && this.posing() ? PLACE : this.next, t);
  }
  /** The same eight sides, filmed on the stage the briefing uses. */
  pose(renderer, i, t) {
    const kind = this.him.kind || this.kindOf; if (!this.studio) this.studio = new Studio(!!this.ctx.low); const S = this.studio; if (S.kind !== kind) { S.kind = kind; S.target(kind, 0); S.list = ['front']; S.update(0); }
    const dt = clamp(t - this.studioAt, 0, .1); if (dt > 0) { this.studioAt = t; S.update(dt); } const R = RING[i], c = this.cams[i]; this.lens(c, R[3]); c.position.set(Math.sin(R[0]) * R[1], R[2], Math.cos(R[0]) * R[1]); c.lookAt(0, R[4], 0); c.updateMatrixWorld(); renderInto(renderer, this.rts[i], S.g, c);
  }
  turn() { this.seen[this.next] = true; this.next = (this.next + 1) % SCREENS.length; this.drawn++; }
  feeds(renderer, scene, reveal = null) {
    if (this.state !== 'held' || !this.group.visible) return; const wide = this.phase === 'burst', low = this.ctx.low, full = this.drawn >= SCREENS.length, t = U.uTime.value; if (low && full && !wide && this.tick++ % 3 === 2) return;
    // Every monitor gets its first picture within a few frames; after that they take turns, two at a time.
    let n = wide || this.next === PLACE ? 1 : !full ? 3 : low ? 1 : 2;
    if (!wide && this.next < PLACE && this.posing()) { for (; n > 0 && this.next < PLACE; n--) { this.pose(renderer, this.next, t); this.turn(); } this.aim(t); return; }
    // The street is hidden while the player is down here: show it to these cameras only.
    const C = scene.children, list = this.list, cx = U.uCam.value.x, cy = U.uCam.value.y, cz = U.uCam.value.z; list.length = 0; if (reveal) reveal(true); for (let k = 0; k < C.length; k++) { const o = C[k]; list.push(o, o.visible); if (o.position.y < -100) o.visible = false; else if (!reveal && !o.userData.off) o.visible = true; }
    try {
      if (wide) { U.uCam.value.copy(this.feedCam.position); renderInto(renderer, this.wrt, scene, this.feedCam); this.seenWide = true; }
      else for (let c = this.feedCam; ; c = this.camera(this.next, t)) { U.uCam.value.copy(c.position); renderInto(renderer, this.rts[this.next], scene, c); this.turn(); if (--n < 1 || this.next === PLACE) break; }
    } finally { U.uCam.value.set(cx, cy, cz); for (let k = 0; k < list.length; k += 2) list[k].visible = list[k + 1]; list.length = 0; if (reveal) reveal(false); }
    this.aim(t);
  }
  hit() {
    if (this.state !== 'held' || this.phase === 'burst') return; const m = this.marks[this.order[this.hits % this.order.length]]; this.hits++; this.shake = Math.max(this.shake, 1.1); this.sway.v += (m.n.x || .3) * 1.6; this.jolt.v += .8; this.dip = 1; if (m.on) return; m.on = true; m.m.visible = m.f.visible = true; m.s.set(.05); m.s.to = 1; this.puffs.add(m.at.x + m.n.x * .05, m.at.y, m.at.z + m.n.z * .05, 12, .5, .13, 2.4, .42, m.n.x * .7, .05, m.n.z * .7);
    const n = this.marks.reduce((s, q) => s + (q.on ? 1 : 0), 0); if (n < 4) { const l = this.L[2 + n]; l.pos.copy(m.at).addScaledVector(m.n, .03); l.dir.copy(m.n); l.color.set(mix(PAL.lamp, PAL.cream, .3)); l.cone = .11; l.range = 5; l.size = .01; m.l = l; } else m.l = null; this.effort = Math.min(.9, this.hits * .25);
  }
  free() { if (this.state !== 'held' || this.phase === 'burst') return; this.go('burst'); this.effort = 1; this.shake = 2; this.sway.v += 1.4; this.jolt.v += 1.4; this.dip = 1; this.seenWide = false; this.from = this.eye.clone(); this.street.visible = true; for (const d of this.doors) d.w = 5 + Math.random() * 1.6; this.puffs.add(0, 1, BZ - .1, 30, 1.6, .26, 2.6, .4, 0, .1, -1.1, .3); this.aim(U.uTime.value); }
  update(t, dt, camera, input) {
    const i = input || NONE, E = this.eye, L = this.L; this.T += dt; this.pt += dt; if (this.state !== 'held') { this.dark = 1; this.end(t, dt, camera); return; } const p = this.pt; this.sway.step(dt); this.jolt.step(dt); this.dip = Math.max(0, this.dip - dt * 1.6); let pitch, yaw, roll;
    if (this.phase === 'held') {
      const T = this.T, a = ss(.4, 3.4, T); this.dark = 1 - ss(.3, 1.4, T) * (1 - .8 * Math.exp(-(((T - 1.8) / .16) ** 2))); this.edge = .6 * (1 - ss(1, 4, T)); this.look(dt, i, -1.55, 1.95, -.75, .62); if (this.heave(dt, i, .24, .5)) { this.sway.v += (Math.random() - .5) * .9; this.jolt.v += .25; this.shake = Math.max(this.shake, .30); } // rocking the van helps nobody, but it moves
      E.set(.54 + this.sway.x * .03, lerp(.80, 1.03, a) + wob(t * .6, 2) * .004 - this.jolt.x * .02, -.30); pitch = lerp(-.45, .0, a) + this.ly; yaw = PI / 2 + this.lx + wob(t * .3, 1) * .006; roll = lerp(.30, 0, a) + this.sway.x * .055;
    } else { // the doors fly open; get up and out
      const a = ss(.5, 1.5, p), b = ss(1.4, 3.3, p), F = this.from; this.edge = 0; this.look(dt, i, -1.55, 1.95, -.75, .62); E.set(lerp(F.x, .02, ss(.7, 2.0, p)), lerp(F.y, 1.38, a) + Math.abs(Math.sin(b * PI * 2)) * .03 - ss(2.6, 3.4, p) * .16, lerp(F.z, BZ + .75, b)); pitch = this.ly * (1 - a) - Math.sin(a * PI) * .10; yaw = lerp(PI / 2 + this.lx, PI, a); roll = this.sway.x * .06; this.dark = ss(2.75, 3.6, p); if (p > 3.7) this.finish('out');
      for (const d of this.doors) { d.w += ((1.98 - Math.abs(d.g.rotation.y)) * 34 - d.w * 5) * dt; d.g.rotation.y = d.s * clamp(Math.abs(d.g.rotation.y) + d.w * dt, 0, 2.25); } const o = ss(.0, .5, p); L[2].power = o * 3.4; const u = this.street.material.uniforms; u.uOn.value = ease(u.uOn.value, this.seenWide ? 1 : 0, 7, dt);
    }
    let lit = 0; this.glass.forEach((g, k) => { const u = g.material.uniforms; u.uOn.value = ease(u.uOn.value, this.seen[k] ? 1 : .10, 2.5, dt); u.uDip.value = this.dip * (k % 2 ? 1 : .5); lit += u.uOn.value / this.glass.length; }); L[1].power = (.12 + .63 * lit) * (1 - this.dip * .35) * (1 + wob(t * .4, 2) * .05); L[0].power = .26 * (1 - this.dip * .5);
    const gone = this.phase === 'burst' ? 1 - ss(0, .25, p) : 1; for (const m of this.marks) if (m.on) { const s = m.s.step(dt); m.m.scale.set(s, s, Math.max(.05, s)); m.p = ease(m.p, 1, 7, dt); m.f.material.uniforms.power.value = m.p * .62 * gone * (1 + wob(t * .5, m.at.x * 9) * .08); m.f.visible = gone > .01; if (m.l) m.l.power = m.p * 2.2 * gone; }
    this.puffs.step(dt, .34 + (this.phase === 'burst' ? ss(0, .4, p) * .5 : 0)); this.rot.set(pitch, yaw, roll); if (this.phase === 'held') this.aim(t); this.end(t, dt, camera);
  }
}

// ═════════════════════════ entry points ═════════════════════════
const KINDS = { cell: Cell, coffin: Coffin, van: Van }, BUILT = new WeakMap();
const place = (ctx, kind) => { let m = BUILT.get(ctx); if (!m) BUILT.set(ctx, m = {}); return m[kind] || (m[kind] = new KINDS[kind](ctx)); };
export function warmCaptivity(ctx, kind) { place(ctx, kind); }
export function startCaptivity({ ctx, seed = 1, kind = 'cell', ammo = 0, vanSpot = [-9.4, 40, 0], target = null, targetKind = null, hideout = -1 }) {
  const s = place(ctx, kind in KINDS ? kind : 'cell'); s.start(seed, ammo, vanSpot, target, targetKind, hideout);
  return {
    kind, update(t, dt, camera, input) { s.update(t, dt, camera, input); }, shoot() { return s.shoot(); }, free() { s.free(); }, hit() { s.hit(); }, feeds(renderer, scene, reveal) { s.feeds(renderer, scene, reveal); }, dispose() { s.group.visible = false; if (s.leave) s.leave(s.state === 'out'); },
    get outside() { return !!s.outside; }, get state() { return s.state; }, get ammo() { return s.ammo; }, get effort() { return s.effort; }, get pressure() { return s.pressure; }, get feedCam() { return kind === 'van' && s.state === 'held' ? s.feedCam : null; }, get origin() { return s.at; },
  };
}

// ═════════════════════════ VAN, IN THE STREET ═════════════════════════
const EV = { W: .99, nose: 2.72, tail: -2.70, sill: .34, r: .355, Ra: .435, ax: [1.80, -1.62] };
const TOP = [[-2.70, 2.23], [-2.62, 2.29], [-2.40, 2.325], [.86, 2.335], [1.04, 2.300], [1.16, 2.22], [2.02, 1.285], [2.12, 1.215], [2.48, 1.075], [2.63, .985], [2.72, .85]];
const INS = (z) => Math.max(tab([[0, .175], [.04, .115], [.12, .055], [.30, .016], [.60, 0]], EV.nose - z), tab([[0, .030], [.05, .006], [.12, 0]], z - EV.tail));
const sideAt = (y, z) => EV.W - INS(z) - .090 * clamp((y - 1.05) / 1.28) ** 1.7 - .035 * clamp((.80 - y) / .46) ** 2;
/**
 * The plain dark van others can find and shoot. Returns
 *   { group, place(x, z, yaw), show(on), hit(point?), burst(), close(), update(t, dt), ray(ox,oy,oz, dx,dy,dz) => distance or -1, x, z, yaw, visible, hw, hl, h }
 * It faces +z at yaw 0, its rear doors at -z. Hidden until show(true). While shown it pushes the player out by itself (ctx.movers).
 * hit() leaves a bullet mark; give the world point from ray(), or nothing for a random place. burst() throws the rear doors open.
 */
export function buildVanExterior(ctx) {
  const group = new THREE.Group(); group.name = 'van-parked'; group.visible = false; group.userData.off = true; ctx.scene.add(group); const b = new Builder(), body = mix(PAL.ink, PAL.navy, .32), P = { gloss: .30, k: 1.25 };
  const add = (q, parent = group) => { const m = new THREE.Mesh(q.geometry(), ctx.paintMat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  // One pressed skin from sill to sill over the roof, with the wheel arches cut into it.
  const zs = [...TOP.map((q) => q[0]), 2.68, 2.60, 2.42, 1.5, .4, -.2, -.8, -2.65]; for (const c of EV.ax) for (let i = 0; i <= 11; i++) zs.push(c + (EV.Ra - .001) * Math.cos(PI * i / 11), c + (i ? -EV.Ra : EV.Ra)); zs.sort((p, q) => q - p); const st = zs.filter((z, i) => i === 0 || zs[i - 1] - z > .0004);
  const under = (z) => { for (const c of EV.ax) { const d = Math.abs(z - c); if (d < EV.Ra - .0005) return EV.r + Math.sqrt(EV.Ra * EV.Ra - d * d); } return EV.sill; }, crown = (x, z) => { const T = tab(TOP, z), w = sideAt(T - .15, z) - .10, u = clamp(Math.abs(x) / w); return T - .012 + .040 * (1 - u * u); };
  const rings = st.map((z) => { const T = tab(TOP, z), y0 = under(z), yS = T - .15, w = sideAt(yS, z), h = [[sideAt(y0, z) - .10, y0 + .02, z], [sideAt(y0, z) - .015, y0, z]]; for (const f of [.04, .28, .52, .76, 1]) { const y = lerp(y0, yS, f); h.push([sideAt(y, z), y, z]); } h.push([w - .022, T - .070, z], [w - .058, T - .028, z], [w - .100, T - .012, z], [(w - .1) * .62, crown((w - .1) * .62, z), z], [(w - .1) * .3, crown((w - .1) * .3, z), z]); return [...h, [0, crown(0, z), z], ...h.slice().reverse().map((q) => [-q[0], q[1], q[2]])]; });
  b.paint(body, P); smooth(b, rings, { closed: true, cap: 'both' }); b.paint(PAL.ink).prism([[-.84, 2.3], [.84, 2.3], [.84, -2.55], [-.84, -2.55]], .02, .035, { walls: false });
  // Glass laid into the slope and the cab doors
  const slope = (x0, x1, z0, z1, q) => smooth(b, [0, .25, .5, .75, 1].map((f) => { const z = lerp(z0, z1, f), e = 1 - .11 * f; return [0, .2, .4, .6, .8, 1].map((u) => { const x = lerp(x0, x1, u) * e; return [x, crown(x, z) + q * .7, z + q * .75]; }); }), { dir: () => [0, .6, .8] }); b.paint(PAL.ink, { gloss: .3 }); slope(-.86, .86, 2.04, 1.13, .010); b.paint(PAL.glassDark, { gloss: .85 }); slope(-.80, .80, 1.99, 1.19, .020);
  const flank = (Q, q) => { for (const s of [-1, 1]) b.face(Q.map(([z, y]) => [s * (sideAt(y, z) + q), y, z]), [s, 0, 0]); }; b.paint(PAL.ink, { gloss: .3 }); flank([[.30, 1.20], [1.78, 1.20], [1.03, 2.06], [.30, 2.06]], .006); b.paint(PAL.glassDark, { gloss: .85 }); flank([[.36, 1.26], [1.62, 1.26], [1.00, 2.00], [.36, 2.00]], .013);
  // Gaps of the cab door and the sliding door with its rail; a rubbing strip low down
  const gap = (pts, w = .007) => { for (const s of [-1, 1]) for (let i = 0; i < pts.length - 1; i++) { const [z0, y0] = pts[i], [z1, y1] = pts[i + 1], l = Math.hypot(z1 - z0, y1 - y0), a = -(y1 - y0) / l * w, c = (z1 - z0) / l * w; b.face([[z0 + a, y0 + c], [z1 + a, y1 + c], [z1 - a, y1 - c], [z0 - a, y0 - c]].map(([z, y]) => [s * (sideAt(y, z) + .005), y, z]), [s, 0, 0]); } }; b.paint(PAL.ink, { k: .6 }); gap([[.24, 2.14], [.24, 1.5], [.24, 1.0], [.24, .40]]); gap([[1.30, .92], [1.42, 1.0], [1.70, 1.18]]); gap([[-1.02, 2.14], [-1.02, 1.5], [-1.02, 1.12]]); gap([[-2.42, 1.24], [-1.7, 1.24], [-1.02, 1.24]], .016); gap([[.24, 2.14], [-.4, 2.14], [-1.02, 2.14]]);
  b.paint(PAL.soot, { gloss: .12 }); for (const s of [-1, 1]) for (const [z0, z1] of [[1.34, -1.16], [-2.08, -2.60]]) b.box({ w: .036, h: .13, d: z0 - z1, x: s * (EV.W - .012), y: .56, z: (z0 + z1) / 2, ch: .012 });
  // Nose: bumper, grille, lamps. Parked, so only the small lights glow.
  const bow = (y0, y1, w, k, z) => { const n = 12, R = []; for (let i = 0; i <= n; i++) { const u = i / n * 2 - 1, x = u * w, q = z + Math.sign(z) * (k - Math.abs(u) ** 3.2 * .15); R.push([[x, y0 + .03, q - Math.sign(z) * .06], [x, y0, q - Math.sign(z) * .02], [x, y0 + .03, q], [x, y1 - .03, q], [x, y1, q - Math.sign(z) * .03], [x, y1 - .01, q - Math.sign(z) * .10]]); } b.loft(R); }; b.paint(PAL.soot, { gloss: .15 }); bow(.33, .58, .93, .105, EV.nose - .02); bow(.35, .56, .95, .085, EV.tail + .01);
  const nose = (x, y) => { for (let z = EV.nose; z > 2; z -= .01) if (sideAt(y, z) >= Math.abs(x) && tab(TOP, z) >= y) return z; return 2; }, plate = (x0, x1, y0, y1, q) => smooth(b, [y0, (y0 + y1) / 2, y1].map((y) => [0, .25, .5, .75, 1].map((u) => { const x = lerp(x0, x1, u); return [x, y, nose(x, y) + q]; })), { dir: () => [0, 0, 1] });
  b.paint(PAL.ink, { gloss: .25 }); plate(-.44, .44, .655, .825, .012); b.paint(PAL.soot, { gloss: .5, k: 1.3 }); for (const y of [.69, .735, .78]) plate(-.42, .42, y - .008, y + .008, .022);
  for (const s of [-1, 1]) { b.paint(PAL.soot, { gloss: .4 }); plate(s * .50, s * .80, .600, .775, .012); b.paint(PAL.steel, { gloss: .8 }); plate(s * .52, s * .69, .616, .760, .020); b.paint(PAL.ochre, { gloss: .5, k: .8 }); plate(s * .705, s * .785, .616, .760, .020); }
  for (const s of [-1, 1]) { b.paint(PAL.soot, { gloss: .2 }).tube([[s * .92, 1.24, 1.60], [s * 1.04, 1.27, 1.58]], .024, 7); b.box({ w: .19, h: .27, d: .10, x: s * 1.10, y: 1.17, z: 1.57, ch: .035 }); b.paint(PAL.glassBlue, { gloss: .9 }).quad([s * 1.10 - .070, 1.205, 1.517], [s * 1.10 + .070, 1.205, 1.517], [s * 1.10 + .070, 1.405, 1.517], [s * 1.10 - .070, 1.405, 1.517], [0, 0, -1]); b.paint(PAL.soot, { gloss: .3 }).box({ w: .032, h: .036, d: .16, x: s * (sideAt(1.06, .42) + .008), y: 1.05, z: .42, ch: .010 }); b.box({ w: .032, h: .036, d: .16, x: s * (sideAt(1.06, .08) + .008), y: 1.05, z: .06, ch: .010 }); }
  b.paint(PAL.ink); for (const [x0, x1] of [[-.62, -.06], [.06, .62]]) b.tube([[x0, crown(x0 * .9, 2.0) + .030, 2.03], [(x0 + x1) / 2, crown((x0 + x1) / 2, 1.92) + .030, 1.95], [x1 * .96, crown(x1, 1.84) + .030, 1.87]], .008, 5); b.paint(body, { gloss: .2, k: .9 }).at({ y: 2.352, z: -.9 }, () => b.lathe([[.17, -.02], [.17, .022], [.15, .040], [.145, .075], [.12, .088], [.001, .092]], 18));
  for (const z of EV.ax) for (const s of [-1, 1]) b.at({ x: s * .945, y: EV.r, z, rz: -s * PI / 2 }, () => { const r = EV.r; b.paint(PAL.soot, { k: .85 }).lathe([[r * .70, -.22], [r * .95, -.22], [r, -.19], [r, -.030], [r * .95, -.006], [r * .70, 0], [r * .67, -.05]], 22); b.paint(PAL.granite, { gloss: .35, k: .75 }).lathe([[r * .69, -.05], [r * .69, .001], [r * .65, .010], [r * .60, -.004], [r * .34, .010], [r * .24, .026], [.004, .030]], 22); b.paint(PAL.ink); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, q = (k, w) => [Math.cos(a + w) * r * k, .012, Math.sin(a + w) * r * k]; b.face([q(.39, -.16), q(.55, -.19), q(.55, .19), q(.39, .16)], [0, 1, 0]); } });
  // Tail: posts with lamps, the dark hold, and two doors that can fly open.
  const zT = EV.tail; b.paint(PAL.ink, { k: .35 }).at({ z: zT - .004, ry: PI }, () => b.rect(-.785, .44, .785, 2.12)); b.paint(mix(PAL.ink, PAL.slate, .3), { k: .8 }).at({ z: zT - .009, ry: PI }, () => { b.rect(-.785, .44, .785, .49); for (const x of [-.55, .55]) b.rect(x - .02, .49, x + .02, 2.12); }); for (const s of [-1, 1]) { b.paint(PAL.oxblood, { gloss: .5, glow: .12 }).box({ w: .085, h: .34, d: .05, x: s * .868, y: .86, z: zT - .008, ch: .014 }); b.paint(PAL.ochre, { gloss: .5, k: .7 }).box({ w: .085, h: .10, d: .05, x: s * .868, y: 1.21, z: zT - .008, ch: .014 }); } add(b);
  const doors = [1, -1].map((s) => {
    const g = new THREE.Group(), d = new Builder(), W = .792; g.position.set(s * .80, 0, zT - .028); group.add(g);
    d.at({ sx: -s }, () => { d.paint(body, P).box({ w: W, h: 1.70, d: .046, x: W / 2, y: .43, z: 0, ch: .016 }); d.paint(body, { ...P, k: 1.05 }).box({ w: W - .17, h: .52, d: .014, x: W / 2, y: 1.46, z: -.025, ch: .007 }); d.box({ w: W - .17, h: .72, d: .014, x: W / 2, y: .56, z: -.025, ch: .007 }); d.paint(PAL.soot, { gloss: .3 }); for (const y of [.62, 1.28, 1.92]) { d.box({ w: .15, h: .045, d: .022, x: .055, y, z: -.030, ch: .007 }); d.cyl({ r: .015, h: .075, x: -.006, y: y - .015, z: -.026, seg: 10, ch: .003 }); } if (s > 0) { d.box({ w: .16, h: .055, d: .030, x: W - .10, y: 1.30, z: -.034, ch: .012 }); } else { d.paint(PAL.ink).box({ w: .40, h: .20, d: .012, x: W / 2, y: .70, z: -.036, ch: .004 }); d.paint(PAL.ochre, { k: .8 }).box({ w: .35, h: .155, d: .006, x: W / 2, y: .7225, z: -.043, ch: .002 }); } d.paint(PAL.slate, { k: .7 }).box({ w: W - .10, h: 1.56, d: .010, x: W / 2, y: .50, z: .027, ch: .004 }); });
    add(d, g); return { g, s, w: 0 };
  });
  // Bullet marks
  const h = new Builder(); h.at({ rx: PI / 2 }, () => { h.paint(PAL.steel, { gloss: .5 }).lathe([[.034, .0015], [.026, .0030], [.013, .0020]], 14); h.paint(PAL.ink, { k: .4 }).lathe([[.0135, .0024], [.0002, .0026]], 12); }); const marks = new THREE.InstancedMesh(h.geometry(), ctx.paintMat, 24); marks.frustumCulled = false; marks.count = 0; group.add(marks);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), one = new V3(1, 1, 1), A = new V3(), N = new V3(), fwd = new V3(0, 0, 1), sway = new Spring(80, 5), nod = new Spring(110, 7); let nMarks = 0, open = false;
  const v = {
    group, x: 0, z: 0, yaw: 0, visible: false, hw: 1.0, hl: 2.80, h: 2.36,
    place(x, z, yaw = 0) { v.x = x; v.z = z; v.yaw = yaw; v.y = groundY(x, z); group.position.set(x, v.y, z); group.rotation.set(0, yaw, 0, 'YXZ'); marks.count = nMarks = 0; v.close(); },
    show(on) { v.visible = group.visible = !!on; group.userData.off = !on; },
    /** World ray against the body; direction need not be unit length, distance comes back in metres. */
    ray(ox, oy, oz, dx, dy, dz) {
      if (!v.visible) return -1; const l = Math.hypot(dx, dy, dz) || 1, c = Math.cos(v.yaw), s = Math.sin(v.yaw), X = ox - v.x, Z = oz - v.z; let t0 = 0, t1 = 1e9; dx /= l; dy /= l; dz /= l;
      const slab = (o, d, a, e) => { if (Math.abs(d) < 1e-6) return o > a && o < e; const p = (a - o) / d, q = (e - o) / d; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); return t0 <= t1; };
      return slab(X * c - Z * s, dx * c - dz * s, -.97, .97) && slab(oy - v.y, dy, .2, 2.33) && slab(X * s + Z * c, dx * s + dz * c, EV.tail - .05, EV.nose) ? t0 : -1;
    },
    hit(point = null) {
      if (point) { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), X = point.x - v.x, Z = point.z - v.z; A.set(X * c - Z * s, point.y - v.y, X * s + Z * c); } else A.set(Math.random() < .5 ? -1 : 1, .8 + Math.random() * 1.1, -2.3 + Math.random() * 2.3);
      A.y = clamp(A.y, .62, 2.05); A.z = clamp(A.z, EV.tail - .06, 2.5); if (A.z < EV.tail + .02 && Math.abs(A.x) < .78) { N.set(0, 0, -1); A.z = EV.tail - .053; } else { const s = Math.sign(A.x) || 1; A.z = Math.max(A.z, EV.tail + .1); if (A.z > .9 && A.y > tab(TOP, A.z) - .2) A.y = tab(TOP, A.z) - .25; A.x = s * (sideAt(A.y, A.z) + .002); N.set(s, clamp((A.y - 1.05) * .10, 0, .12), 0).normalize(); }
      const i = nMarks++ % 24; marks.setMatrixAt(i, M.compose(A, Q.setFromUnitVectors(fwd, N), one)); marks.count = Math.min(24, nMarks); marks.instanceMatrix.needsUpdate = true; sway.v += N.x * .5 + .15; nod.v += .25;
    },
    burst() { open = true; for (const d of doors) d.w = 6 + Math.random() * 1.5; sway.v += .8; nod.v += .7; }, close() { open = false; for (const d of doors) { d.w = 0; d.g.rotation.y = 0; } sway.set(0); nod.set(0); },
    update(t, dt) { if (!v.visible) return; group.rotation.z = sway.step(dt) * .03 + wob(t * .5, 2) * .0008; group.rotation.x = nod.step(dt) * .012; if (open) for (const d of doors) { const a = Math.abs(d.g.rotation.y); d.w += ((2.05 - a) * 36 - d.w * 5) * dt; d.g.rotation.y = -d.s * clamp(a + d.w * dt, 0, 2.35); } },
  };
  ctx.movers.push((t, p, r) => { if (!v.visible) return; const c = Math.cos(v.yaw), s = Math.sin(v.yaw), X = p.x - v.x, Z = p.z - v.z, x = X * c - Z * s, z = X * s + Z * c, ox = v.hw + r - Math.abs(x), oz = v.hl + r - Math.abs(z); if (ox <= 0 || oz <= 0) return; const ex = ox < oz ? (x < 0 ? -ox : ox) : 0, ez = ox < oz ? 0 : z < 0 ? -oz : oz; p.x += ex * c + ez * s; p.z += -ex * s + ez * c; });
  return v;
}
