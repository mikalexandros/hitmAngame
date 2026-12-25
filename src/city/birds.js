// PIGEONS. On the ground each bird is a pure function of the clock, with a character of its own: some strut, some only eat, one
// courts, one sleeps, two quarrel. Others keep to the lamps, signals and cart roofs and change places now and then, also by the
// clock. Taking off because somebody walks into them is this player's own business.
import * as THREE from 'three';
import { CURB } from '../layout.js';
import { Builder, mix, rng } from '../kit.js';
import { PAL } from '../style.js';
import { gust } from './wind.js';
import { PERCHES } from './props.js';

const PI = Math.PI, H = PI / 2, TAU = PI * 2, ORANGE = mix(PAL.red, PAL.cab, .42);
const clamp01 = (v) => Math.max(0, Math.min(1, v)), ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }, lerp = (a, b, t) => a + (b - a) * t;
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const part = (t, P, o = 0) => { const u = t / P + o; return u - Math.floor(u); };
const FLOCKS = [[-18, -109.2, 10, 1.5, 3.4], [-17.5, -60.7, 9, 1.3], [16.6, 58.3, 9, 1.5], [29, 107, 11, 1.8], [35.4, 132, 8, 1.8]]; // x, z, birds, spread, extra flying height (the first flock circles over the Duffy cross, top y 6)
const STRUT = 0, EATER = 1, SUITOR = 2, SLEEPER = 3, RIVAL = 4, ROLE = [STRUT, EATER, RIVAL, RIVAL, STRUT, SUITOR, EATER, STRUT, SLEEPER, STRUT, EATER];

export function pigeons(ctx) {
  // ---- the bird, about 30 cm long, facing +z
  const body = new Builder(), fold = new Builder(), legs = new Builder(), wings = [1, -1].map(() => new Builder());
  {
    const P = [[.112, -.145], [.12, -.085], [.12, -.01], [.137, .052], [.176, .084], [.216, .094], [.243, .108], [.24, .134]], r = [.017, .05, .069, .062, .04, .027, .031, .010];
    body.paint(PAL.white); body.tube(P.map(([y, z]) => [0, y, z]), (t) => r[Math.round(t * 7)], 6, { colorAt: (i) => (i === 4 ? PAL.copper : i === 5 ? mix(PAL.copper, PAL.oxblood, .4) : i > 5 ? PAL.steel : null) });
    body.at({ y: .108, z: -.18, rx: .14 }, () => { body.paint(PAL.white, { k: .9 }); body.box({ w: .07, h: .016, d: .1 }); body.paint(PAL.ink); body.box({ w: .078, h: .014, d: .035, y: .001, z: -.064 }); });
    body.paint(PAL.ink); body.tube([[0, .238, .13], [0, .226, .166]], (t) => .010 - .008 * t, 4); body.paint(ORANGE, { glow: .3 }); for (const s of [-1, 1]) body.box({ w: .006, h: .013, d: .013, x: s * .029, y: .241, z: .112 });
    for (const s of [-1, 1]) {
      fold.paint(PAL.white, { k: .92 }); fold.ball({ r: .062, x: s * .05, y: .13, z: -.035, sx: .36, sy: .74, sz: 1.72, seg: 6, rows: 4 });
      fold.paint(PAL.ink); for (const [z, h] of [[-.062, .05], [-.096, .036]]) fold.box({ w: .012, h, d: .016, x: s * .066, y: .13 - h / 2, z });
      legs.paint(PAL.rust); legs.tube([[s * .024, .09, 0], [s * .026, .012, .004]], .006, 4); legs.box({ w: .034, h: .008, d: .052, x: s * .027, z: .012 });
    }
    wings.forEach((w, i) => w.at({ sx: i ? -1 : 1, sy: 1, sz: 1 }, () => w.at({ rx: -H }, () => { // drawn flat, x outward, y backward
      w.paint(PAL.white); w.extrude([[0, -.055], [.14, -.085], [.24, -.05], [.22, .055], [.12, .075], [0, .07]], .012); w.paint(PAL.ink); w.extrude([[.235, -.052], [.36, .035], [.215, .058]], .010);
    })));
  }

  const birds = [], TINT = [PAL.steel, mix(PAL.steel, PAL.slate, .6), PAL.slate, mix(PAL.slate, PAL.soot, .55), PAL.bone, mix(PAL.rust, PAL.bone, .35)].map((h) => new THREE.Color(h));
  const flocks = FLOCKS.map(([x, z, n, spread, lift = 0], f) => {
    const q = rng(300 + f), k = ctx.low ? Math.ceil(n * .6) : n, F = { x, z, birds: [], t0: -1e6, until: -1e6, shown: true };
    for (let i = 0; i < k; i++) {
      const a = i * 2.39996, d = Math.sqrt((i + .5) / k) * spread; // evenly shuffled over the patch
      const b = { i: birds.length, x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, a: .22 + q() * .4, b: .22 + q() * .4, P: [24, 30, 36, 40][Math.floor(q() * 4)], n: 3 + Math.floor(q() * 3), o: q(), e: q() * 6, dir: q() < .5 ? 1 : -1, s: 1.2 + q() * .25,
        wait: q() * .5, R: 3.4 + q() * 2.8, h: 3.6 + lift + q() * 3, w: (q() < .85 ? 1 : -1) * (f % 2 ? 1 : -1), f: 0, tint: TINT[Math.floor(q() * q() * TINT.length * 1.6) % TINT.length] };
      b.late = b.wait; b.role = ROLE[(i + f * 3) % ROLE.length]; b.mate = null; b.up = 0; if (b.role === EATER || b.role === SUITOR) { b.a *= .5; b.b *= .5; }
      birds.push(b); F.birds.push(b);
    }
    for (let i = 0; i < F.birds.length; i++) { const b = F.birds[i], c = F.birds[i + 1]; if (b.role !== RIVAL || b.mate) continue; if (c && c.role === RIVAL && !c.mate) { b.mate = c; c.mate = b; b.lead = 1; c.lead = -1; c.o2 = b.o2 = b.o; } else b.role = STRUT; }
    return F;
  });
  // Those that live higher up: a place, another place not too far off, and a habit of changing between the two.
  const high = []; {
    const q = rng(977), spots = PERCHES.flat(), used = new Set(), most = ctx.low ? 10 : 24;
    const pick = (test) => { for (let g = 0; g < 40; g++) { const i = Math.floor(q() * spots.length); if (!used.has(i) && test(spots[i])) { used.add(i); return spots[i]; } } return null; };
    for (let n = 0; n < most && spots.length > 4; n++) {
      const A = pick(() => true), B = A && pick((p) => { const d = Math.hypot(p[0] - A[0], p[2] - A[2]); return d > 6 && d < 44; }); if (!A || !B) continue;
      const d = Math.hypot(B[0] - A[0], B[2] - A[2]), b = { i: birds.length, A, B, d, P: [72, 90, 100, 120][n % 4], o: q(), e: q() * 6, s: 1.2 + q() * .2, air: 1.9 + d / 8.5, bow: (q() - .5) * d * .18, h: 1.6 + d * .07, shown: true, tint: TINT[Math.floor(q() * q() * TINT.length * 1.6) % TINT.length] };
      birds.push(b); high.push(b);
    }
  }

  const mk = (b, tinted = true) => { const m = new THREE.InstancedMesh(b.geometry(), ctx.paintMat, birds.length); m.name = 'pigeons'; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.visible = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (tinted) for (const o of birds) m.setColorAt(o.i, o.tint); ctx.scene.add(m); return m; };
  const mBody = mk(body), mFold = mk(fold), mLegs = mk(legs, false), mWing = wings.map((w) => mk(w)), all = [mBody, mFold, mLegs, ...mWing];
  const M = new THREE.Matrix4(), T = new THREE.Matrix4(), W = new THREE.Matrix4(), NONE = new THREE.Matrix4().makeScale(0, 0, 0), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), V = new THREE.Vector3(), S = new THREE.Vector3();
  const hide = (b) => { for (const m of all) m.setMatrixAt(b.i, NONE); };
  /** x, y, z = between the feet. flap: null with folded wings, else their lift in radians. */
  function draw(b, x, y, z, tilt, yaw, roll, flap, standing = true) {
    // Tip about the hip, 9 cm up, so the beak reaches the ground and the feet stay put.
    E.set(tilt, yaw, roll); Q.setFromEuler(E); S.setScalar(b.s); M.compose(V.set(x, y + .09 * b.s, z), Q, S); T.makeTranslation(0, -.09, 0); M.multiply(T); mBody.setMatrixAt(b.i, M);
    if (flap !== null) { mFold.setMatrixAt(b.i, NONE); for (let i = 0; i < 2; i++) { const s = i ? -1 : 1; W.makeRotationZ(s * flap); W.setPosition(s * .035, .15, -.015); T.multiplyMatrices(M, W); mWing[i].setMatrixAt(b.i, T); } }
    else { mFold.setMatrixAt(b.i, M); mWing[0].setMatrixAt(b.i, NONE); mWing[1].setMatrixAt(b.i, NONE); }
    if (standing) { E.set(0, yaw, 0); Q.setFromEuler(E); M.compose(V.set(x, y, z), Q, S); mLegs.setMatrixAt(b.i, M); } else mLegs.setMatrixAt(b.i, NONE);
  }

  /** One of the high ones: sitting at A, over to B, sitting there, and home again. */
  function roost(b, t) {
    const { A, B, P } = b, u = part(t, P, b.o) * P, half = P / 2, there = u >= half, v = there ? u - half : u, a = there ? B : A, c = there ? A : B, go = half - b.air;
    if (v < go) {
      // Looks about in quick, separate turns; fluffs up in the wind; crouches just before it leaves.
      const n = Math.floor(v / 2.3), k = ss(0, .16, v / 2.3 - n), look = (i) => Math.sin(i * 12.9898 + b.e * 7) * .55, w = gust(a[0], a[2], t), ready = ss(go - .5, go - .1, v), land = 1 - ss(0, .45, v);
      draw(b, a[0], a[1], a[2], -.05 + .10 * Math.sin((t % 60) * TAU * .2 + b.e) * (1 - ready) + .22 * ready - .28 * land, a[3] + lerp(look(n - 1), look(n), k) * Math.min(1, v), .03 * w * Math.sin((t % 60) * TAU * .5 + b.e), v < .3 ? 1.1 - v * 2 : null); return;
    }
    const s = clamp01((v - go) / b.air), k = ss(0, 1, s) * .6 + s * .4, dx = (c[0] - a[0]) / b.d, dz = (c[2] - a[2]) / b.d, arc = Math.sin(PI * k), side = b.bow * arc * (there ? -1 : 1);
    const x = lerp(a[0], c[0], k) - dz * side, z = lerp(a[2], c[2], k) + dx * side, y = lerp(a[1], c[1], k) + b.h * Math.max(0, arc) ** .8, away = Math.atan2(dx, dz) - Math.atan(b.bow * PI * Math.cos(PI * k) / b.d) * (there ? -1 : 1);
    const beat = Math.max(1 - ss(.10, .35, s), ss(.72, .9, s)), yaw = turn(turn(a[3], away, ss(0, .16, s)), c[3], ss(.90, 1, s)), rest = Math.sin((t % 60) * TAU * .15 + b.e) > .1 ? .2 : .12 + .7 * Math.sin((t % 60) * TAU * 5 + b.e * 2);
    draw(b, x, y, z, lerp(-.30 * (1 - ss(0, .2, s)), -.62, ss(.78, .97, s)), yaw, .3 * Math.sin(PI * k) * Math.sign(b.bow) * (there ? -1 : 1), lerp(rest, .12 + .95 * Math.sin((t % 60) * TAU * 6 + b.e * 2), beat), s > .9 || s < .06);
  }

  let frames = 0, T0 = 0, cx = 0, cz = 0, speed = 0;
  ctx.tick((t, dt, camera) => {
    const c = camera.position; T0 += dt;
    if (dt > 0) { const v = Math.min(12, Math.hypot(c.x - cx, c.z - cz) / dt); speed += (v - speed) * .3; } cx = c.x; cz = c.z;
    if (frames < 2) { frames++; return; } // the city's one-off shadow map is drawn on the first frame
    for (const m of all) m.visible = true;
    for (const b of high) { const show = Math.hypot((b.A[0] + b.B[0]) / 2 - c.x, (b.A[2] + b.B[2]) / 2 - c.z) < 90; if (show) roost(b, t); else if (b.shown) hide(b); b.shown = show; }
    for (const F of flocks) {
      const far = Math.hypot(F.x - c.x, F.z - c.z), show = far < 85;
      if (!show) { if (F.shown) { for (const b of F.birds) hide(b); F.shown = false; } continue; }
      F.shown = true;
      if (far < 5 && speed > .5) { // someone walks into them: the nearest goes first, the rest in a wave behind it
        if (T0 > F.until) { F.t0 = T0; F.until = T0 + 5.5; for (const b of F.birds) b.wait = Math.max(0, Math.hypot(b.x - c.x, b.z - c.z) - 1) * .13 + b.late * .4; } else F.until = Math.max(F.until, T0 + 3);
      }
      for (const b of F.birds) {
        const up = T0 > F.t0 + b.wait && T0 < F.until + b.late * 3; b.f = clamp01(b.f + (up ? dt / 1.4 : -dt / 2.1));
        // Strut and stop round a small loop; the sine holds the bird still n times a lap, and then it pecks.
        const u = part(t, b.P, b.o) * TAU, w = b.n * u + b.e, ph = b.dir * (u - Math.sin(w) * .98 / b.n) + b.e, go = 1 - .98 * Math.cos(w), quick = (t % 60) * TAU;
        let x = b.x + b.a * Math.cos(ph) + b.a * .35 * Math.cos(2 * ph + b.e), z = b.z + b.b * Math.sin(ph), y = CURB + .012, flap = null, standing = true, roll = 0;
        const dx = b.dir * (-b.a * Math.sin(ph) - b.a * .7 * Math.sin(2 * ph + b.e)), dz = b.dir * b.b * Math.cos(ph);
        let yaw = Math.atan2(dx, dz), tilt = (1 - ss(.12, .5, go)) * (.62 + .62 * Math.sin(quick * 1.2 + b.e * 3));
        const nod = Math.min(1, go) * .014 * Math.sin(ph * 38); x += Math.sin(yaw) * nod; z += Math.cos(yaw) * nod;
        if (b.role === EATER) tilt = Math.max(tilt, (1 - ss(.7, 1.3, go)) * (.62 + .62 * Math.sin(quick * 2 + b.e * 3)) * (Math.sin(quick * .1 + b.e) > -.5 ? 1 : .15));
        else if (b.role === SUITOR) { // turns on the spot, bows deeply, tail down
          const k = ss(.10, .16, part(t, 20, b.o)) * ss(.62, .55, part(t, 20, b.o)); yaw += k * Math.sin(quick * .3 + b.e) * 2.4; tilt = lerp(tilt, .30 + .30 * Math.sin(quick * .6 + b.e), k);
        } else if (b.role === SLEEPER) { const wake = ss(.88, .91, part(t, 30, b.o)) * ss(1, .97, part(t, 30, b.o)); x = b.x; z = b.z; yaw = b.e + .5 * wake * Math.sin(quick * .3); tilt = .10 - .16 * wake + .012 * Math.sin(quick * .3); y -= .045 * b.s * (1 - wake); standing = wake > .4; }
        else if (b.role === RIVAL) { // twice a minute the two face up, hop and beat their wings, and one gives way
          const v = part(t, 30, b.o2) * 30, k = ss(0, .9, v) * ss(6.2, 5, v);
          if (k > .001) {
            const m = b.mate, mx = (b.x + m.x) / 2, mz = (b.z + m.z) / 2, a = b.o2 * 9 + v * .35, r = .17 + .07 * ss(4.6, 5.2, v) * (b.lead < 0 ? 1 : 0), hit = ss(1.2, 1.5, v) * ss(4.8, 4.5, v), beat = Math.sin(quick * 1.5 + (b.lead > 0 ? 0 : PI));
            x = lerp(x, mx + Math.cos(a) * r * b.lead, k); z = lerp(z, mz + Math.sin(a) * r * b.lead, k); yaw = turn(yaw, Math.atan2(-Math.cos(a) * b.lead, -Math.sin(a) * b.lead), k); tilt = lerp(tilt, -.25 + .30 * beat, k); y += .07 * Math.max(0, beat) * hit;
            if (hit > .5) flap = .5 + .6 * Math.sin(quick * 5 + b.e);
          }
        }
        const k = ss(0, 1, b.f);
        if (b.f > .015) {
          const om = b.w * 5.6 / b.R, a = ((t * om) % TAU) + b.o * TAU, ox = F.x + Math.cos(a) * b.R, oz = F.z + Math.sin(a) * b.R, oy = CURB + b.h + .5 * Math.sin(a * 2 + b.e);
          x = lerp(x, ox, k); z = lerp(z, oz, k); y = lerp(y, oy, Math.pow(k, .7)); yaw = turn(yaw, Math.atan2(-Math.sin(a) * b.w, Math.cos(a) * b.w), clamp01(k * 2.5));
          tilt = lerp(tilt * (1 - clamp01(b.f * 6)), -.55 * 4 * k * (1 - k), clamp01(b.f * 6)); roll = b.w * .4 * k; standing = false;
          flap = k > .95 && Math.sin(quick * .15 + b.e) > .35 ? .22 + .05 * Math.sin(quick * .5 + b.e) : .12 + .95 * Math.sin(quick * 6 + b.e * 2);
        }
        draw(b, x, y, z, tilt, yaw, roll, flap, standing);
      }
    }
    for (const m of all) m.instanceMatrix.needsUpdate = true;
  });
}
