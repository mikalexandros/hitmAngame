// EVERYBODY ELSE. The people who come in with a client: guards, aides, rough men, drivers, helpers, and one who does not want to be here.
// The figures are those of people.js, with their own clothes, and with things a street crowd does not need: eyes that look, lids that
// close, fingers that take hold. Their clips are baked apart from the crowd: one set for all the men, one for all the women.
//
//   ESCORTS.guard | aide | thug | driver | helper | captive
//     Each is a person as in PEOPLE: { bones, clips, stride, build(lod) }, and has looks = [person, person, ...]. The kind itself is its first look.
//     A person also has: kind, sex 'man' | 'woman', body (radius in metres).
//
// Actor space: soles on y = 0, facing +z, +x is their left. On a clip:
//   dur, once     seconds; once = plays one time and rests in its last frame
//   stride        gaits only: metres per loop, negative = walks backwards. Speed = |stride| / dur. All other loops stay where they are.
//   travel        once-clips that take steps carry them inside the pose: { from: [0, 0], to: [to their left, ahead], yaw }. Move the actor there when the
//                 clip is over and play the next one with `root` (see Actor.play).
//   starts, ends  'stand' for every clip that stays or steps: same footprints, same pose, so they follow each other without a slip. Gaits start on the left heel.
//   hand, hold    [x, y, z]: where a hand touches something; where somebody else has hold of them
//   hit           phase of the moment it is about: the phone taken, the door shoved, the feet stopped
//   side          1 = the other person is on their left, -1 = on their right
import * as THREE from 'three';
import { PAL } from '../style.js';
import { mix } from '../kit.js';
import { PEOPLE, MAN, WOMAN, MAN_POSED, WOMAN_POSED, MAN_WALK, WOMAN_WALK, buildMan, buildWoman, headFor, frontOf, patch, curve, gait as steps, standHips, standUpper, stance, plant, reach, room as legRoom, part } from '../people.js';

// ───────────────────────── small maths ─────────────────────────
const PI = Math.PI, TAU = PI * 2, V3 = THREE.Vector3, M4 = THREE.Matrix4;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Rises between a and b, stays, falls between c and d. */
const swell = (a, b, c, d, t) => ss(a, b, t) * ss(d, c, t);
const quat = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
/** Smooth way through rows [t, ...values], at rest at both ends. */
const track = (R) => curve([[-1, ...R[0].slice(1)], ...R, [2, ...R[R.length - 1].slice(1)]]);
/** The same for loops: rows between 0 and 1 (1 itself left out), round and round. */
const ringTrack = (R) => { const c = curve([...R.map((r) => [r[0] - 1, ...r.slice(1)]), ...R, ...R.map((r) => [r[0] + 1, ...r.slice(1)])]); return (t) => c(t - Math.floor(t)); };

// ───────────────────────── the figure: eyes, lids, fingers ─────────────────────────
const EYE = [.0315, .1172], NONE = [0, 0, 0], ONE = new V3(1, 1, 1);
/** Everything about one of the two figures that clips and clothes need. */
function figure(base, posed, build, G, Q) {
  const hs = base.handScale, H = base.head, hd = base.headS, handM = new M4().compose(new V3(...base.wrist), quat(-.10, 0, .05), new V3(hs, hs, hs)), up = posed.up;
  const spot = (s, l) => { const v = new V3(...l).applyMatrix4(handM); return [v.x * s, up(v.y), v.z]; }, bones = posed.bones.slice();
  for (const [p, s] of [['l', 1], ['r', -1]]) {
    bones.push({ name: p + 'Fingers', parent: p + 'Hand', pos: spot(s, [.002, -.080, 0]) }, { name: p + 'Tips', parent: p + 'Fingers', pos: spot(s, [-.009, -.121, 0]) }, { name: p + 'Thumb', parent: p + 'Hand', pos: spot(s, [-.006, -.030, .036]) });
    const eye = [s * EYE[0] * hd, up(base.headY + EYE[1] * hd), base.headZ + .080 * hd]; bones.push({ name: p + 'Eye', parent: 'head', pos: eye }, { name: p + 'Lid', parent: 'head', pos: eye });
  }
  const D = { ...posed, bones }, at = Object.fromEntries(bones.map((b) => [b.name, new V3(...b.pos)])), index = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const arm = (at.lUpperArm.distanceTo(at.lForeArm) + at.lForeArm.distanceTo(at.lHand)) / .566;
  return { base, D, G, Q, bones, at, index, arm, hd, hs, back: handM.clone().invert(), lid: (H.eye.up + H.eye.down) * hd + .0014, shoulder: at.lUpperArm.y, make: build };
}
// Feet a little wider than a passer-by's. Every clip that is not a gait begins and ends on these two prints.
const HIM = figure(MAN, MAN_POSED, buildMan, MAN_WALK, { shift: .024, roll: .034, turn: -.035, left: [.112, -.012, .15], right: [-.128, .026, -.24], tuck: .050, look: .6 });
const HER = figure(WOMAN, WOMAN_POSED, buildWoman, WOMAN_WALK, { shift: .024, roll: .046, turn: .040, left: [.086, -.010, .11], right: [-.100, .030, -.20], tuck: .045, look: -.6 });

/** The figure in its clothes; then fingers and irises are hung on their own bones, and lids are added. */
function dress(S, look, lod) {
  const b = S.make(lod, look), I = S.index, P = b.P.a, W = b.S.a, F = b.F.a, n = b.count, v = new V3(), near = (x, y) => Math.abs(x - y) < .002, ex = EYE[0] * S.hd, ey = S.at.lEye.y;
  const set = (i, a, c, t) => { W[i * 4] = a; W[i * 4 + 1] = c; W[i * 4 + 2] = 1 - t; W[i * 4 + 3] = t; }, down = (y) => S.base.wrist[1] + (y - S.at.lHand.y) / S.base.legK;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], b0 = W[i * 4], b1 = W[i * 4 + 1];
    for (const [p, s] of [['l', 1], ['r', -1]]) if (b1 === I[p + 'Hand'] && W[i * 4 + 3] > .995) {
      v.set(x * s, down(y), z).applyMatrix4(S.back); const t = ss(.0405, .0500, v.z) * ss(-.036, -.058, v.y), f = ss(-.072, -.092, v.y);
      if (f <= 0 || t > .25) set(i, I[p + 'Hand'], I[p + 'Thumb'], t); else if (v.y > -.104) set(i, I[p + 'Hand'], I[p + 'Fingers'], f); else set(i, I[p + 'Fingers'], I[p + 'Tips'], ss(-.112, -.130, v.y));
    }
    // Iris, pupil and the light in them are the only things near an eye with these finishes.
    if (!lod && b0 === I.head && z > 0 && Math.abs(Math.abs(x) - ex) < .013 && Math.abs(y - ey) < .011) { const g = F[i * 2], q = F[i * 2 + 1]; if (near(g, .25) || (g === 0 && (near(q, .10) || near(q, .15)))) set(i, I[x > 0 ? 'lEye' : 'rEye'], 0, 0); }
  }
  if (lod || look.glasses === 'dark') return b;
  // Upper lids, modelled shut. The clips keep them up inside the brow and let them down for a blink.
  const H = headFor(S.base, look), face = frontOf(H.form), Y = H.eye, skin = mix(H.tone.skin, PAL.umber, .24);
  const lidY = (u, k) => { const c = clamp((u - EYE[0]) / Y.w, -1, 1); return EYE[1] + c * Y.tilt + k * Math.sqrt(1 - c * c) ** 1.25; };
  const ball = (u, q) => { const p = face(u, q), du = (u - EYE[0]) / Y.w, dv = (q - EYE[1]) / (q > EYE[1] ? Y.up : Y.down); return [p[0], p[1], p[2] + .0016 + .0032 * Math.max(0, 1 - du * du - dv * dv)]; };
  const rim = Array.from({ length: 14 }, (_, i) => { const t = i / 14 * TAU, u = EYE[0] + Math.cos(t) * Y.w * 1.04; return [u, Math.sin(t) >= 0 ? lidY(u, Y.up) + .0005 : lidY(u, -Y.down) - .0003]; });
  const lash = Array.from({ length: 7 }, (_, i) => { const u = EYE[0] + Y.w * lerp(-.94, 1.02, i / 6), p = ball(u, lidY(u, -Y.down)); return [p[0], p[1], p[2] + .0030]; });
  b.at({ y: S.D.up(S.base.headY), z: S.base.headZ, s: S.hd }, () => {
    for (const [p, s] of [['l', 1], ['r', -1]]) b.at({ sx: s }, () => {
      const id = [I[p + 'Lid'], 1, 0, 0]; b.skin = () => id;
      b.paint(skin); patch(b, ball, rim, { off: .0030, th: .004, bevel: 0, inner: [.55], flat: true });
      b.paint(PAL.ink).tube(lash, (t) => .0004 + .0008 * Math.sin(PI * clamp(t * .9 + .05)), 5);
    });
  });
  b.skin = null; return b;
}

// ───────────────────────── posing ─────────────────────────
/** Takes down a pose on its way into the bake, so that a hand can be put on a place in the room whatever the trunk does. */
class Rig {
  constructor(P, S) { this.P = P; this.S = S; this.r = {}; this.m = {}; this.seen = false; this.held = {}; this.w = null; }
  rot(n, x = 0, y = 0, z = 0) { const a = this.r[n] || (this.r[n] = [0, 0, 0]); a[0] += x; a[1] += y; a[2] += z; this.P.rot(n, x, y, z); }
  move(n, x = 0, y = 0, z = 0) { const a = this.m[n] || (this.m[n] = [0, 0, 0]); a[0] += x; a[1] += y; a[2] += z; this.P.move(n, x, y, z); }
  chest() {
    const M = new M4(), L = new M4(); let o = new V3();
    for (const n of ['root', 'spine', 'chest']) { const p = this.S.at[n], m = this.m[n] || NONE, r = this.r[n] || NONE; M.multiply(L.compose(new V3(p.x - o.x + m[0], p.y - o.y + m[1], p.z - o.z + m[2]), quat(...r), ONE)); o = p; }
    return M;
  }
  /** What nobody has decided: eyes open and level, fingers easy. Then steps taken inside a clip are added to the whole body. */
  finish() {
    if (!this.seen) face(this, 0, 0, 0); for (const s of [1, -1]) if (!this.held[s]) fist(this, s, .10);
    if (this.w) { const [x, z, yaw] = this.w, m = this.m.root || NONE, s = Math.sin(yaw), c = Math.cos(yaw); this.P.move('root', m[0] * c + m[2] * s + x - m[0], 0, -m[0] * s + m[2] * c + z - m[2]); this.P.rot('root', 0, yaw, 0); }
  }
}
/** Eyes: yaw (+ = to their left) and pitch (+ = down) counted from the head, lid 0 open .. 1 shut. */
function face(P, yaw, pitch, lid) {
  const S = P.S, dx = clamp(yaw, -.5, .5) * .0085 * S.hd, dy = -clamp(pitch, -.3, .3) * .0048, k = clamp(lid + Math.max(0, pitch) * .55 * (1 - lid)); P.seen = true;
  for (const [p, s] of [['l', 1], ['r', -1]]) { P.move(p + 'Eye', dx, dy, -s * .57 * dx + .0003); P.move(p + 'Lid', 0, S.lid * (1 - k), -.012 * (1 - ss(0, .22, k))); }
}
/** Closes a hand: k = knuckles, t = finger ends, h = thumb, all 0..1. */
function fist(P, s, k, t = k, h = k) {
  const p = s > 0 ? 'l' : 'r'; P.held[s] = true; P.rot(p + 'Fingers', 0, 0, -s * 1.42 * k); P.rot(p + 'Tips', 0, 0, -s * 1.50 * t); P.rot(p + 'Thumb', 0, -s * .55 * h, -s * .28 * h);
}
const ARM = { lUpperArm: 0, lForeArm: 0, lHand: 0, rUpperArm: 1, rForeArm: 1, rHand: 1 };
/** Everything written through this keeps only kl of the left arm and kr of the right: room for hands with something to do. */
const bare = (P, kl, kr) => ({ rot: (n, x = 0, y = 0, z = 0) => { const k = n in ARM ? (ARM[n] ? kr : kl) : 1; P.rot(n, x * k, y * k, z * k); }, move: (n, x, y, z) => P.move(n, x, y, z) });

/**
 * Palm on a place. s = 1 left, -1 right; every x counts outward on that side. F = where the fingers point, N = where the palm faces, pole = where the elbow goes.
 * how: 'body' = on the actor's spot, measured on the man and fitted to her; 'chest' = goes along with the chest; 'room' = metres as they are.
 * Call it after the trunk has been posed. w < 1 leaves the rest to the arm beneath.
 */
function touch(P, s, at, F, N, pole, w = 1, how = 'body') {
  if (w <= 0) return; const S = P.S, p = s > 0 ? 'l' : 'r', k = S.arm, dir = (a) => new V3(a[0] * s, a[1], a[2]).normalize(), f = dir(F), n = dir(N), e = dir(pole); n.addScaledVector(f, -n.dot(f)).normalize();
  const T = how === 'room' ? new V3(at[0] * s, at[1], at[2]) : new V3(at[0] * s * k, S.shoulder - (1.476 - at[1]) * k, at[2] * k); T.addScaledVector(f, -.070 * S.hs).addScaledVector(n, -.016 * S.hs);
  if (how !== 'chest') { const M = P.chest(), q = new THREE.Quaternion().setFromRotationMatrix(M).invert(); T.applyMatrix4(M.invert()).add(S.at.chest); for (const d of [f, n, e]) d.applyQuaternion(q); }
  const l = P.m[p + 'UpperArm']; if (l) { T.x -= l[0]; T.y -= l[1]; T.z -= l[2]; }
  const out = (d) => [d.x * s, d.y, d.z]; reach(part(P, w), S.D, s, [T.x * s / k, (S.shoulder - T.y) / k, T.z / k], out(e), out(f), out(n));
}
/** The same from one row of nine numbers: place, fingers, palm. */
const lay = (P, s, r, pole, w = 1, how = 'body') => touch(P, s, r.slice(0, 3), r.slice(3, 6), r.slice(6, 9), pole, w, how);
/** Where a point given as in touch() really is on this figure. */
const placeOf = (S, s, at) => [at[0] * s * S.arm, S.shoulder - (1.476 - at[1]) * S.arm, at[2] * S.arm].map((v) => Math.round(v * 1000) / 1000);

/** Looks from one thing to the next: rows [phase, yaw, pitch]. The eyes jump, a sixth of a second each time. */
const glances = (R, dur, loop = true) => { const w = .16 / dur; return (ph) => { let i = R.length - 1; while (i > 0 && R[i][0] > ph) i--; const a = R[i], b = i > 0 ? R[i - 1] : loop ? R[R.length - 1] : a, k = ss(a[0], a[0] + w, ph); return [lerp(b[1], a[1], k), lerp(b[2], a[2], k)]; }; };
const blinking = (ph, dur, at, loop) => { let k = 0; for (const t of at) { let d = ph - t; if (loop) d -= Math.round(d); d *= dur; k = Math.max(k, ss(-.11, -.01, d) * ss(.17, .03, d)); } return k; };
/**
 * Attention: f(phase) = [yaw, pitch] of what they look at. The eyes are there first, the head follows, neck and chest come last, and the eyes
 * give way as the head arrives. turn = how much of it the body takes over. Once-clips let go of it before they end.
 */
function attend(P, f, ph, dur, { loop = true, blink = [], turn = .86 } = {}) {
  const mean = (a, b) => { let y = 0, x = 0, W = 0; for (let i = 0; i < 7; i++) { const u = (i + .5) / 7, w = Math.sin(PI * u) ** 2, q = ph - lerp(a, b, u) / dur, v = f(loop ? q - Math.floor(q) : Math.max(0, q)); y += v[0] * w; x += v[1] * w; W += w; } return [y / W, x / W]; };
  const e = loop ? 1 : ss(1, .80, ph), a = f(ph), h = mean(.03, .46), c = mean(.10, .88), hy = h[0] * turn * e, hx = h[1] * e, cy = c[0] * turn * e, cx = c[1] * e;
  P.rot('spine', cx * .04, cy * .08, 0); P.rot('chest', cx * .06, cy * .17, 0); P.rot('neck', hx * .30, hy * .30, 0); P.rot('head', hx * .42, hy * .45, -hy * .05);
  face(P, a[0] * e - (cy * .25 + hy * .75), a[1] * e - (cx * .10 + hx * .72), blinking(ph, dur, blink, loop));
}

// ───────────────────────── feet that step ─────────────────────────
/** A foot turned up on heel (p < 0) or ball (p > 0): [height of the ankle, how far it moves ahead]. */
const onto = (D, p) => { const c = Math.cos(p), s = Math.sin(p), r = p < 0 ? D.heel : D.ball; return [D.ankleY * c + r * s, D.ankleY * s + r * (1 - c)]; };
/** One step from print A to print B, s = 0..1: the heel peels off and the foot turns on its ball, it swings, it lands. Backwards it lands on the ball. */
function stepFoot(D, A, B, s, lift) {
  const L = Math.hypot(B.x - A.x, B.z - A.z), ym = (A.yaw + B.yaw) / 2, g = L < 1e-5 ? 0 : clamp(((B.x - A.x) * Math.sin(ym) + (B.z - A.z) * Math.cos(ym)) / .42, -1, 1);
  const peel = g > 0 ? .12 + .52 * g : .12 - .06 * g, land = g > 0 ? -.25 * g : -.22 * g, a = .26, b = .84, yawAt = (t) => lerp(A.yaw, B.yaw, ss(0, .86, t)), yaw = yawAt(s), pin = (y) => [A.x + (Math.sin(A.yaw) - Math.sin(y)) * D.ball, A.z + (Math.cos(A.yaw) - Math.cos(y)) * D.ball];
  let x, z, y, f, pitch, toe;
  if (s < a) { pitch = peel * (s / a) ** 2; [y, f] = onto(D, pitch); [x, z] = pin(yaw); toe = pitch; }
  else if (s < b) {
    const u = (s - a) / (b - a), h = ss(0, 1, u), e = lerp(u, h, .75), P = pin(yawAt(a)), q0 = onto(D, peel), q1 = onto(D, land); x = lerp(P[0], B.x, e); z = lerp(P[1], B.z, e);
    pitch = lerp(peel, land, ss(.10, .95, u)); y = lerp(q0[0], q1[0], h) + lift * Math.sin(PI * u); f = lerp(q0[1], q1[1], h); toe = peel * (1 - ss(0, .6, u)) + Math.max(0, land) * ss(.6, 1, u);
  } else { pitch = land * (1 - (s - b) / (1 - b)) ** 2; [y, f] = onto(D, pitch); x = B.x; z = B.z; toe = Math.max(0, pitch); }
  return { x: x + Math.sin(yaw) * f, z: z + Math.cos(yaw) * f, y, pitch, toe, yaw, up: ss(0, a, s) * ss(1, b, s) };
}
/** A footprint of the standing pose for a body at m = [x, z, yaw]; i = 0 left, 1 right. */
const print = (S, m, i) => { const q = i ? S.Q.right : S.Q.left, s = Math.sin(m[2]), c = Math.cos(m[2]); return { x: m[0] + q[0] * c + q[1] * s, z: m[1] - q[0] * s + q[1] * c, yaw: m[2] + q[2] }; };

/**
 * A body on its way: way(t) = [x, z, yaw] on the floor, list = steps [foot, from, to, body pose whose print it lands on, lift].
 * The weight goes over the standing foot before the other one leaves. mood(t) may bend it: { x, z, sink, rx, ry, rz, kl, kr }.
 */
function treader(S, dur, way, list, mood = () => ({})) {
  const D = S.D, m0 = way(0), P0 = [print(S, m0, 0), print(S, m0, 1)], L = list.map(([i, t0, t1, m, lift = .045]) => ({ i, t0, t1, to: print(S, m, i), lift: lift * S.arm }));
  const feet = (t) => [0, 1].map((i) => { let A = P0[i]; for (const q of L) { if (q.i !== i || t <= q.t0) continue; if (t < q.t1) return stepFoot(D, A, q.to, (t - q.t0) / (q.t1 - q.t0), q.lift); A = q.to; } return { x: A.x, z: A.z, y: D.ankleY, pitch: 0, toe: 0, yaw: A.yaw, up: 0 }; });
  const load = (t) => { let b = 0, W = 0; for (let i = 0; i < 7; i++) { const u = (i + .5) / 7, w = Math.sin(PI * u) ** 2, F = feet(clamp(t + lerp(-.07, .20, u) / dur)); b += w * (F[1].up - F[0].up); W += w; } return b / W; };
  return (t, P) => {
    const M = way(t), c = Math.cos(M[2]), s = Math.sin(M[2]), o = mood(t), here = (x, z) => [(x - M[0]) * c - (z - M[1]) * s, (x - M[0]) * s + (z - M[1]) * c];
    const F = feet(t).map((f) => { const [x, z] = here(f.x, f.z); return { x, y: f.y, z, pitch: f.pitch, toe: f.toe, yaw: f.yaw - M[2] }; }), b = load(t), a = ss(0, 1, Math.abs(b)) * .72, H = standHips(D, S.Q, TAU * t, 0, 0), on = F[b > 0 ? 0 : 1];
    const R = { x: lerp(H.x, on.x, a) + (o.x || 0), y: H.y - (o.sink || 0), z: lerp(H.z, on.z, a * .6) + (o.z || 0), rx: H.rx + (o.rx || 0), ry: H.ry * (1 - a) + (o.ry || 0), rz: lerp(H.rz, .045 * Math.sign(b), a) + (o.rz || 0) };
    plant(P, D, legRoom(D, R, F), F); standUpper(P, S.Q, TAU * t, 0, R, [o.kl ?? 1, o.kr ?? 1]); return here;
  };
}

// ───────────────────────── making clips ─────────────────────────
const clip = (S, { dur, fps = 14, ...more }, pose) => ({ frames: Math.max(16, Math.round(dur * fps)), dur, ...more, pose: (ph, P0) => { const P = new Rig(P0, S); pose(ph, P); P.finish(); } });
/** A once-clip with steps. All of it is told in one frame of the floor; the pose counts from where it began. act(t, P, here): here(x, z) = a place on that floor seen from the body. */
function mover(S, { dur, fps = 20, way, list, mood, ...more }, act) {
  const go = treader(S, dur, way, list, mood), m0 = way(0), s = Math.sin(m0[2]), c = Math.cos(m0[2]), rel = (t) => { const m = way(clamp(t)), x = m[0] - m0[0], z = m[1] - m0[1]; return [x * c - z * s, x * s + z * c, m[2] - m0[2]]; }, e = rel(1);
  return clip(S, { dur, fps, once: true, starts: 'stand', ends: 'stand', travel: { from: [0, 0], to: [e[0], e[1]], yaw: e[2] }, ...more }, (t, P) => { const here = go(t, P); act(t, P, here); P.w = rel(t); });
}
/** Standing on both feet. */
const still = (S, P, ph, { breaths = 2, over = 0, kl = 1, kr = 1, Q = S.Q } = {}) => stance(P, S.D, Q, TAU * ph * breaths, TAU * ph, over, [kl, kr]);
/** A way of walking, n strides to the loop. act(ph, P, w) adds what the upper body has to do. */
function walker(S, G, { n = 1, back = false, kl = 1, kr = 1, ...more }, act) {
  const D = S.D, g = steps(D, G), dur = G.dur * n;
  return clip(S, { dur, fps: 26, stride: G.stride * n * (back ? -1 : 1), starts: 'gait', ends: 'gait', ...more }, (ph, P) => {
    const q = back ? n * (1 - ph) : n * ph, w = TAU * q, F = g.feet(q); plant(P, D, legRoom(D, g.hips(w), F), F); g.cloth(P, w); g.upper(bare(P, kl, kr), w); act(ph, P, w);
  });
}
const other = (n) => (n.startsWith('coat') ? n.replace(/[LR]$/, (c) => (c === 'L' ? 'R' : 'L')) : /^l[A-Z]/.test(n) ? 'r' + n.slice(1) : /^r[A-Z]/.test(n) ? 'l' + n.slice(1) : n);
const flip = (v) => v && [-v[0], v[1], v[2]];
/** A gait seen in the mirror, half a stride on, so that the left heel still comes first. */
const mirrored = (c, n) => ({ ...c, side: -(c.side || 1), ...(c.hand && { hand: flip(c.hand) }), ...(c.hold && { hold: flip(c.hold) }), pose: (ph, P) => { const q = ph + .5 / n; c.pose(q - Math.floor(q), { rot: (b, x = 0, y = 0, z = 0) => P.rot(other(b), x, -y, -z), move: (b, x = 0, y = 0, z = 0) => P.move(other(b), -x, y, z) }); } });
const like = (G, k, d, o = {}) => ({ ...G, stride: G.stride * k, reach: G.reach * k, dur: G.dur * d, ...o });

// The steel door of bunker.js in room space: hinge, how far it swings, and where entrances.js puts the one who shuts it.
const DOOR = { x: -2.135, z: 5.22, swing: 1.72 }, CLOSER = { x: -2.66, z: 3.72, yaw: .62 };

// ───────────────────────── the clips ─────────────────────────
function clipsFor(S) {
  const { D, G, Q } = S, man = S === HIM, base = PEOPLE[man ? 'man' : 'woman'].clips, out = {}, legs = (D.hipY - D.ankleY) / .881;

  // ───── walking ─────
  const ahead = (dur) => glances([[0, 0, .03], [.46, .07, .05], [.70, 0, .03]], dur), stroll = (n, g, k, blink) => { const f = ahead(g.dur * 2); out[n] = walker(S, g, { n: 2 }, (ph, P) => { attend(P, f, ph, g.dur * 2, { blink }); for (const s of [1, -1]) fist(P, s, k); }); };
  stroll('walk', like(G, 1, 1, { arm: G.arm * .88, loose: .85 }), .22, [.45]);
  stroll('walkFast', like(G, 1.10, .84, { lean: G.lean + .040, yaw: G.yaw * 1.1, chest: G.chest * 1.15, arm: G.arm * 1.12, elbow: G.elbow + .26, elbowSwing: G.elbowSwing * 1.1, push: G.push * 1.05, nod: G.nod * 1.2, fling: G.fling * 1.5, loose: .7 }), .42, [.70]);
  out.run = clip(S, { dur: base.run.dur, fps: 40 / base.run.dur, stride: base.run.stride, starts: 'gait', ends: 'gait' }, (ph, P) => { base.run.pose(ph, P); face(P, 0, .05, 0); fist(P, 1, .55); fist(P, -1, .55); });

  // ───── standing ─────
  { const dur = 6.4, f = glances([[0, 0, 0], [.20, .16, .06], [.36, -.10, .02], [.62, .05, .10], [.80, 0, 0]], dur); out.stand = clip(S, { dur, fps: 13 }, (ph, P) => { still(S, P, ph); attend(P, f, ph, dur, { blink: [.21, .58, .93] }); }); }
  { // Hands one over the other before the belt. The head hardly moves; the eyes do the work.
    const dur = 8.4, f = glances([[0, -.22, .02], [.14, -.62, .03], [.34, -.12, .02], [.47, .40, .03], [.62, .74, .01], [.84, .10, .04]], dur), Q1 = { ...Q, shift: .010, roll: .014, turn: 0 };
    out.standGuard = clip(S, { dur, fps: 12, hand: [0, .985, .21] }, (ph, P) => {
      const o = swell(.40, .52, .82, .94, ph) * .55; still(S, P, ph, { over: o, kl: 0, kr: 0, Q: Q1 }); P.rot('chest', -.025, 0, 0); attend(P, f, ph, dur, { blink: [.145, .48, .85], turn: .52 });
      touch(P, 1, [.018, .985, .200], [-.78, -.60, .10], [0, -.12, -1], [1, -.35, -.40]); touch(P, -1, [.022, 1.004, .236], [-.80, -.58, .06], [0, -.12, -1], [1, -.35, -.35]); fist(P, 1, .42, .55, .3); fist(P, -1, .26, .34, .4);
    });
  }
  { // Drawn up, arms down, nothing given away but the breath and one look along the row.
    const dur = 7.2, f = glances([[0, 0, 0], [.52, .44, 0], [.64, 0, 0]], dur), Q1 = { ...Q, shift: .004, roll: .004, turn: 0, tuck: .026 };
    out.lineUp = clip(S, { dur, fps: 12 }, (ph, P) => { still(S, P, ph, { Q: Q1 }); P.rot('spine', -.012, 0, 0); P.rot('chest', -.034, 0, 0); P.rot('neck', .028, 0, 0); P.rot('head', .016, 0, 0); attend(P, f, ph, dur, { blink: [.30, .53, .86], turn: .20 }); fist(P, 1, .34, .42); fist(P, -1, .38, .46); });
  }
  { const dur = 7.4, f = glances([[0, 0, 0], [.08, .55, .03], [.24, .92, .06], [.42, .20, 0], [.54, -.55, .04], [.70, -.90, .05], [.88, 0, 0]], dur); out.look = clip(S, { dur, fps: 13 }, (ph, P) => { still(S, P, ph, { over: swell(.10, .22, .34, .46, ph) * .5 }); attend(P, f, ph, dur, { blink: [.085, .43, .71] }); }); }
  { // Low into one corner, high along the other wall, one hand at the edge of the jacket.
    const dur = 2.8, f = glances([[0, 0, 0], [.03, .95, .22], [.24, .60, .42], [.42, -.35, .04], [.54, -1.0, -.05], [.74, 0, 0]], dur, false);
    out.search = clip(S, { dur, fps: 20, once: true, hit: .55, starts: 'stand', ends: 'stand' }, (t, P) => {
      const low = swell(.06, .26, .34, .52, t), far = swell(.44, .60, .68, .88, t), h = ss(.02, .18, t) * ss(.97, .78, t); still(S, P, t, { breaths: 1, over: .55 * swell(.42, .58, .70, .90, t), kr: 1 - h, Q: { ...Q, sink: (Q.sink || 0) + .030 * low * legs, tip: .10 * low } });
      P.rot('spine', .12 * low, .07 * low - .08 * far, -.05 * low); P.rot('chest', .05 * low, .08 * low - .11 * far, 0); attend(P, f, t, dur, { loop: false, blink: [.40, .73] });
      touch(P, -1, [.092, 1.100, .186], [-.72, .28, .30], [-.10, .05, -1], [1, -.55, -.35], h); fist(P, -1, lerp(.10, .36, h)); fist(P, 1, lerp(.10, .30, h));
    });
  }
  { // The chin goes up a little before it comes down.
    const dur = 1.7;
    out.nod = clip(S, { dur, fps: 22, once: true, hit: .42, starts: 'stand', ends: 'stand' }, (t, P) => { const lift = swell(.05, .18, .20, .34, t), dip = swell(.22, .42, .46, .80, t), late = swell(.28, .50, .54, .88, t); still(S, P, t, { breaths: 1 }); P.rot('chest', .030 * late, 0, 0); P.rot('neck', -.020 * lift + .090 * dip, 0, 0); P.rot('head', -.045 * lift + .170 * dip, 0, .018 * dip); face(P, 0, -.24 * dip, blinking(t, dur, [.44], false)); });
  }

  for (const d of [1, -1]) { // Right round on three steps, eyes first, ready to walk off. turnLeave goes to their left, turnLeaveR to their right.
    const dur = 1.7, a = d > 0 ? 0 : 1, way = track([[.04, 0, 0, 0], [.30, 0, 0, d * .80], [.62, 0, 0, d * 2.30], [.90, 0, 0, d * PI]]), list = [[a, .05, .36, [0, 0, d * 1.45]], [1 - a, .26, .64, [0, 0, d * PI], .055], [a, .62, .90, [0, 0, d * PI]]];
    out[d > 0 ? 'turnLeave' : 'turnLeaveR'] = mover(S, { dur, fps: 22, way, list, mood: (t) => ({ sink: .014 * swell(.10, .35, .60, .90, t) * legs, rx: .02 * swell(.05, .3, .6, .9, t) }) }, (t, P) => { attend(P, (u) => [clamp(d * PI * ss(.01, .10, u) - way(u)[2], -1.15, 1.15), .05 * swell(.05, .2, .5, .7, u)], t, dur, { loop: false, blink: [.10] }); fist(P, 1, .20); fist(P, -1, .20); });
  }

  // ───── the door ─────
  { // In the room beside the open leaf, back to the door wall, right palm against the steel. spot = where to stand for that, in room space.
    const dur = 6.6, f = glances([[0, .55, .02], [.22, .15, .05], [.40, .80, .04], [.70, -.25, .02], [.84, .55, .02]], dur), at = [.520, 1.24, .160];
    out.holdDoor = clip(S, { dur, fps: 12, hand: [-at[0], at[1], at[2]], spot: { x: -2.865, z: 4.44, yaw: PI } }, (ph, P) => {
      still(S, P, ph, { kr: 0, over: .10 }); P.rot('spine', .010, 0, .020); P.rot('chest', 0, -.05, .015); attend(P, f, ph, dur, { blink: [.23, .71], turn: .80 }); touch(P, -1, at, [.10, .93, .35], [1, 0, 0], [.5, -1, -.3], 1, 'room'); fist(P, -1, .03, .06, .02); fist(P, 1, .22);
    });
  }
  { // From behind the open leaf: left palm near its edge, a step in after it, the last push out of the shoulder; then it goes home by itself and the eyes go with it.
    // spot = where they begin, in room space; leaf = [phase at which the door starts to move, seconds it takes at speed 1]: entrances.js moves it by these.
    const dur = 3.2, c0 = Math.cos(CLOSER.yaw), s0 = Math.sin(CLOSER.yaw), end = [0, 0, 0], way = track([[.05, 0, 0, 0], [.30, .09, .24, .14], [.52, .10, .26, .14], [.84, 0, 0, 0]]);
    const leaf = (t) => { const k = clamp((t - .25) * dur / 1.7); return DOOR.swing * (1 - k * k * k * (k * (k * 6 - 15) + 10)); }, turned = (x, z) => [x * c0 - z * s0, x * s0 + z * c0];
    const spot = (a, r) => turned(DOOR.x + r * Math.cos(a) - .073 * Math.sin(a) - CLOSER.x, DOOR.z - r * Math.sin(a) - .073 * Math.cos(a) - CLOSER.z); // on the face he pushes, seen from where he began
    const f = (u) => { const m = way(u), p = spot(leaf(u), 1.0); return u < .82 ? [clamp(Math.atan2(p[0] - m[0], p[1] - m[1]) - m[2], -.9, .9), u < .40 ? .20 : .03] : [0, 0]; }, w = (t) => ss(.04, .20, t) * ss(.70, .47, t), press = (t) => swell(.18, .32, .42, .62, t);
    out.closeDoor = mover(S, { dur, fps: 20, way, list: [[1, .07, .28, [.09, .30, .14], .040], [1, .58, .82, end, .040]], hit: .44, side: 1, spot: { ...CLOSER }, leaf: [.25, 1.7], mood: (t) => { const l = press(t); return { rx: .055 * l, z: .030 * l, sink: .020 * l * legs, kl: 1 - w(t) }; } }, (t, P, here) => {
      const l = press(t), a = Math.max(1.32, leaf(t)), [x, z] = here(...spot(a, 1.02)), [p, q] = turned(Math.sin(a), Math.cos(a)), yaw = way(t)[2], c = Math.cos(yaw), s = Math.sin(yaw), N = [p * c - q * s, p * s + q * c];
      P.rot('spine', .10 * l, -.05 * l, 0); P.rot('chest', .06 * l, -.10 * l, 0); P.rot('neck', -.06 * l, .05 * l, 0); P.rot('head', -.08 * l, .07 * l, 0); P.move('lUpperArm', 0, .006 * l, .012 * l);
      attend(P, f, t, dur, { loop: false, blink: [.12, .80] }); touch(P, 1, [x, 1.28, z], [N[0] * .3, .95, N[1] * .3], [N[0], 0, N[1]], [.8, -.75, -.35], w(t), 'room'); fist(P, 1, lerp(.10, .04, w(t))); fist(P, -1, .16);
    });
  }

  // ───── an arm for somebody, an arm in a grip ─────
  const ARMPOLE = [.35, -.40, -1], AID = [.255, 1.112, .090, .35, -.10, .93, .80, -.60, -.36], GRIP = [.225, 1.200, .030, .28, .10, .95, .95, 0, -.30];
  const bend = (P, k) => { P.rot('spine', .020 * k, 0, -.030 * k); P.rot('chest', .015 * k, .05 * k, -.035 * k); P.move('lUpperArm', 0, -.014 * k, .004 * k); P.rot('neck', 0, 0, .020 * k); };
  const aid = (P, ph) => { lay(P, 1, AID, ARMPOLE); fist(P, 1, .32, .38, .25); touch(P, -1, [.070, 1.090 + .008 * Math.sin(TAU * ph), .262], [-.70, .10, .60], [-.35, .55, -.60], [.9, -.8, -.3], .72); fist(P, -1, .16); };
  { // Slowly, a hand under the other's sleeve, the free one ready in front; eyes on the face, then on the feet.
    const g = like(G, .60, 1.24, { arm: G.arm * .35, chest: G.chest * .4, strike: G.strike * .55, push: G.push * .70, lift: G.lift * .8, fling: G.fling * .5, lean: G.lean * .6 }), dur = g.dur * 2, f = glances([[0, .05, .06], [.14, .85, .16], [.40, .55, .52], [.58, .05, .08], [.82, .75, .12], [.95, .05, .06]], dur);
    out.support = walker(S, g, { n: 2, kl: 0, kr: .28, side: 1, hand: placeOf(S, 1, AID) }, (ph, P) => { bend(P, 1); attend(P, f, ph, dur, { blink: [.15, .59], turn: .78 }); aid(P, ph * 2); });
  }
  { // The same, standing.
    const dur = 5.4, f = glances([[0, .80, .14], [.36, .55, .46], [.56, .80, .14]], dur); out.supportStand = clip(S, { dur, fps: 13, side: 1, hand: placeOf(S, 1, AID) }, (ph, P) => { still(S, P, ph, { kl: 0, kr: .28 }); bend(P, 1); attend(P, f, ph, dur, { blink: [.37, .80], turn: .78 }); aid(P, ph); });
  }
  { // Somebody by the upper arm: his own shoulder goes low and hard, the other arm keeps the time.
    const g = like(G, .96, .98, { lean: G.lean + .015, chest: G.chest * .6, sling: G.sling * .6, arm: G.arm * .75, elbow: G.elbow + .12 }), dur = g.dur * 2, f = glances([[0, 0, .03], [.52, .62, .08], [.68, 0, .03]], dur);
    out.march = walker(S, g, { n: 2, kl: 0, side: 1, hand: placeOf(S, 1, GRIP) }, (ph, P) => { bend(P, .8); P.rot('chest', .02, 0, .012 * Math.sin(TAU * ph * 2)); attend(P, f, ph, dur, { blink: [.53], turn: .60 }); const r = GRIP.slice(); r[1] += .010 * Math.sin(TAU * ph * 2); r[2] += .012 * Math.sin(TAU * ph * 2 + 1); lay(P, 1, r, [.30, -.60, -1]); fist(P, 1, .52, .50, .70); fist(P, -1, .45); });
    out.marchRight = mirrored(out.march, 2); // march: his left hand has them, they are on his left; marchRight: the other way round
  }

  // ───── aides ─────
  // The folder lies on the open left hand, its face to whoever is in front. It is as big and sits in the hand as the one in entrances.js.
  const PALM = [-.020, 1.130, .360, -.55, -.50, .67, 0, .80, .60], fold = new V3(PALM[3], PALM[4], PALM[5]).normalize(), sheet = new V3(PALM[6], PALM[7], PALM[8]); sheet.addScaledVector(fold, -sheet.dot(fold)).normalize(); const across = new V3().crossVectors(sheet, fold);
  const middle = new V3(PALM[0], PALM[1], PALM[2]).addScaledVector(fold, -.007).addScaledVector(sheet, .024).addScaledVector(across, .05), FINGER = new V3(.30, -.72, .62).normalize();
  const pointAt = (P, u, v, h, w) => { const T = middle.clone().addScaledVector(fold, u).addScaledVector(across, v).addScaledVector(sheet, .026 + h).addScaledVector(FINGER, -.100); touch(P, -1, [-T.x, T.y, T.z], [-FINGER.x, FINGER.y, FINGER.z], [-1, .20, -.20], [.9, -.6, -.5], w); };
  { // Up with it, two places on the page, a look at his face after each.
    const dur = 3.4, f = glances([[0, 0, 0], [.04, 0, .50], [.33, 0, -.03], [.43, 0, .52], [.59, 0, -.03], [.72, 0, .10]], dur, false), line = track([[.26, .070, -.045, .030], [.32, .060, -.030, 0], [.41, .055, .030, .004], [.46, .000, .000, .038], [.51, -.045, -.030, 0], [.60, -.050, .035, .004], [.66, -.02, .05, .05]]);
    out.showFolder = clip(S, { dur, fps: 20, once: true, hit: .32, hand: placeOf(S, 1, PALM), starts: 'stand', ends: 'stand' }, (t, P) => {
      const l = ss(.02, .21, t) * ss(.98, .76, t), r = ss(.14, .29, t) * ss(.82, .63, t), nod = swell(.34, .37, .38, .42, t) + swell(.60, .64, .65, .70, t); still(S, P, t, { breaths: 1, kl: 1 - l, kr: 1 - r }); P.rot('spine', .050 * l, 0, 0); P.rot('chest', .045 * l, .03 * r, 0); attend(P, f, t, dur, { loop: false, blink: [.045, .44, .71] }); P.rot('head', .05 * nod, 0, 0);
      lay(P, 1, PALM, [.7, -1, -.1], l); const q = line(t); pointAt(P, q[0], q[1], q[2], r); fist(P, 1, lerp(.34, .10, l), lerp(.34, .20, l), lerp(.2, .75, l)); fist(P, -1, .10 + .24 * r, .10 + .40 * r, .10 + .4 * r);
    });
  }
  { // Palm up where the other lets go, 1.08 m above the floor for him and for her (phoneAway in entry-clips-a.js); the weight of it, one look at the glass, and down to the side with it.
    const dur = 2.8, grip = 1.476 - (S.shoulder - 1.08) / S.arm, f = glances([[0, 0, .04], [.03, 0, .52], [.40, -.06, .58], [.58, 0, -.02], [.74, 0, 0]], dur, false), way = track([[.26, .030, grip, .430, -.10, .12, 1, -.25, .95, .15], [.30, .030, grip, .430, -.10, .12, 1, -.25, .95, .15], [.36, .030, grip - .014, .420, -.10, .12, 1, -.25, .95, .15], [.52, .090, 1.215, .292, -.40, .42, .80, -.45, .65, -.62], [.62, .095, 1.210, .286, -.40, .42, .80, -.45, .65, -.62], [.80, .150, 1.08, .235, -.18, -.30, .92, -.85, .35, -.10]]);
    out.takePhone = clip(S, { dur, fps: 22, once: true, hit: .30, hand: placeOf(S, -1, [.030, grip, .430]), starts: 'stand', ends: 'stand' }, (t, P) => { const w = ss(.02, .24, t) * ss(.98, .70, t), go = swell(.04, .24, .32, .54, t), c = ss(.26, .33, t); still(S, P, t, { breaths: 1, kr: 1 - w }); P.rot('spine', .060 * go, 0, 0); P.rot('chest', .050 * go, .06 * go, 0); attend(P, f, t, dur, { loop: false, blink: [.34, .57] }); P.rot('head', .06 * swell(.56, .62, .64, .74, t), 0, 0); lay(P, -1, way(t), [.7, -1, -.25], w); const e = ss(1, .82, t); fist(P, -1, lerp(.10, .30 * c + .03, e), lerp(.10, .36 * c + .04, e), lerp(.10, .55 * c, e)); });
  }
  { // Close behind somebody who does not turn round. The hands start again and again; the feet have to hurry.
    const g = like(G, 1.02, .90, { lean: G.lean + .055, nod: G.nod * 1.4, arm: 0, chest: G.chest * .6 }), dur = g.dur * 2, f = glances([[0, 0, 0], [.34, .05, .34], [.44, 0, -.03], [.80, -.06, .20], [.88, 0, 0]], dur), pole = [.7, -1, -.35];
    const R = ringTrack([[0, .190, 1.110, .290, -.20, .15, 1, -.30, .95, 0], [.13, .230, 1.225, .390, .10, .32, .95, -.20, .92, -.30], [.25, .220, 1.190, .375, .05, .22, 1, -.20, .95, -.20], [.42, .130, 1.080, .285, -.50, .20, .85, -.45, .80, -.20], [.56, .245, 1.215, .375, .25, .30, .92, -.10, .92, -.35], [.70, .215, 1.120, .330, .05, .10, 1, -.25, .95, -.10], [.86, .120, 1.160, .290, -.62, .35, .70, -.55, .70, -.40]]);
    const L = ringTrack([[.04, .150, 1.060, .270, -.35, .10, .93, -.40, .90, 0], [.28, .165, 1.090, .290, -.30, .15, .94, -.35, .92, 0], [.44, .245, 1.215, .385, .15, .30, .94, -.15, .92, -.30], [.58, .240, 1.170, .360, .15, .18, .97, -.20, .95, -.18], [.78, .160, 1.050, .275, -.35, .05, .93, -.45, .88, 0]]);
    const talk = (P, ph) => { lay(P, -1, R(ph), pole, 1, 'chest'); lay(P, 1, L(ph), pole, 1, 'chest'); fist(P, -1, .10 + .12 * Math.sin(TAU * ph * 2) ** 2, .14); fist(P, 1, .14 + .10 * Math.cos(TAU * ph * 2) ** 2, .18); };
    const urge = (P, ph) => { const a = swell(.06, .14, .24, .36, ph) + swell(.46, .56, .62, .74, ph); P.rot('spine', .030 * a, 0, 0); P.rot('chest', .030 * a, .05 * Math.sin(TAU * ph), 0); P.move('lUpperArm', 0, .008 * a, .004); P.move('rUpperArm', 0, .010 * a, .004); P.rot('head', -.03 * a, .045 * Math.sin(TAU * ph * 3) * swell(.50, .56, .70, .80, ph), .03 * a); };
    out.plead = walker(S, g, { n: 2, kl: 0, kr: 0, side: 1 }, (ph, P) => { urge(P, ph); attend(P, f, ph, dur, { blink: [.35, .81], turn: .80 }); talk(P, ph); });

    // Caught in the middle of a word: hands where they were, weight thrown on to the front foot and back off it. Then the hands know better.
    const d2 = 1.7, r0 = R(0).slice(), l0 = L(0).slice(), way = () => [0, 0, 0], ff = glances([[0, 0, 0], [.03, 0, -.06], [.62, 0, .30]], d2, false), kept = (t) => ss(.94, .46, t);
    out.stopDead = mover(S, { dur: d2, fps: 24, way, list: [[1, 0, .16, [.015, .15, 0], .030], [1, .54, .84, [0, 0, 0], .030]], hit: .10, starts: 'plead', mood: (t) => { const over = swell(.02, .16, .20, .44, t); return { z: .050 * over, rx: .025 * over, sink: .012 * over * legs, kl: 1 - kept(t), kr: 1 - kept(t) }; } }, (t, P) => {
      const over = swell(0, .14, .18, .40, t), back = swell(.18, .40, .52, .86, t), k = kept(t); P.rot('spine', .085 * over - .050 * back, 0, 0); P.rot('chest', .040 * over - .040 * back, 0, 0); P.rot('neck', -.05 * over + .03 * back, 0, 0); P.rot('head', -.06 * over + .02 * back, 0, .02 * back); attend(P, ff, t, d2, { loop: false, blink: [.36, .63] });
      const lift = swell(.02, .16, .30, .62, t); for (const [s, r] of [[-1, r0], [1, l0]]) { const q = r.slice(); q[1] += (s > 0 ? .045 : .060) * lift; q[2] -= .055 * lift; lay(P, s, q, pole, k); P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .012 * lift, 0); fist(P, s, .10 - .06 * lift, .12 - .06 * lift, .08); }
    });
  }
  { // Backwards on short steps, face still to the front, hands low and open. Once a look over the shoulder for the way.
    const g = like(G, .52, 1.02, { lean: .010, gaze: 0, strike: G.strike * .55, push: G.push * .55, lift: G.lift * .72, yaw: G.yaw * .5, chest: G.chest * .4, arm: G.arm * .2, elbow: G.elbow + .2, track: G.track * 1.25, fling: G.fling * .4 }), dur = g.dur * 2, f = glances([[0, 0, .02], [.42, -1.05, .22], [.60, 0, .02]], dur);
    out.backOut = walker(S, g, { n: 2, back: true, kl: .15, kr: .15 }, (ph, P) => { P.rot('spine', .055, 0, 0); P.rot('chest', .040, 0, 0); P.rot('neck', .045, 0, 0); P.rot('head', .030, 0, 0); attend(P, f, ph, dur, { blink: [.18, .43], turn: .88 }); for (const s of [1, -1]) { touch(P, s, [.200, 1.030 + .008 * Math.sin(TAU * ph * 2 + s), .272], [.10, .40, .90], [-.05, -.80, .55], [.8, -.8, -.5], .85); fist(P, s, .08, .14, .05); } });
  }

  // ───── not of his own will ─────
  { // Driven on by the collar. One hand goes back for the fist in his neck, the other fends off nothing; the feet come after.
    const g = like(G, .70, .80, { lean: .130, curl: .090, gaze: .02, track: G.track * 1.45, toeOut: G.toeOut + .08, roll: G.roll * 1.35, shift: G.shift * 1.4, lift: G.lift * 1.15, knee: .972, float: .10, strike: G.strike * .5, push: G.push * .85, chest: G.chest * 1.2, arm: .10, sway: G.sway * 1.6 }), dur = g.dur * 2, f = glances([[0, -.30, .35], [.18, -1.0, .06], [.42, .10, .45], [.60, .75, .10], [.82, -.30, .35]], dur);
    const L = ringTrack([[.05, .330, 1.16, .270, .60, .10, .75, .30, -.55, .75], [.24, .420, 1.30, .200, .75, .45, .45, .45, -.10, .88], [.46, .260, 1.08, .330, .25, -.10, .95, .10, -.85, .45], [.68, .360, 1.28, .280, .50, .50, .70, .25, -.20, .92], [.86, .300, 1.10, .300, .45, .05, .88, .20, -.70, .65]]);
    out.struggle = walker(S, g, { n: 2, kl: 0, kr: 0, side: 1, hold: placeOf(S, 1, [0, 1.450, -.120]) }, (ph, P) => {
      const tug = swell(.08, .20, .28, .42, ph), wrench = Math.sin(TAU * ph), a = swell(.52, .62, .72, .84, ph); P.rot('spine', .05 - .07 * tug, .10 * wrench, .05 * Math.sin(TAU * ph + 1)); P.rot('chest', .04 - .08 * tug, .15 * Math.sin(TAU * ph - .4), .06 * wrench); P.rot('neck', .08 + .08 * tug, 0, -.04 * wrench); P.rot('head', -.02, 0, -.05 * Math.sin(TAU * ph - .7)); P.move('lUpperArm', 0, .022, -.004); P.move('rUpperArm', 0, .030, -.006);
      attend(P, f, ph, dur, { blink: [.19, .43, .83], turn: .72 }); touch(P, -1, [.055 + .040 * a, 1.500 - .030 * a + .010 * tug, -.100 - .015 * tug], [-.82, .10, -.45], [-.10, -.25, 1], [1, .75, .35], 1, 'chest'); lay(P, 1, L(ph), [1, -.5, -.3], 1, 'chest'); fist(P, -1, .30 + .30 * tug, .40 + .30 * tug); fist(P, 1, .08 + .30 * a, .10 + .34 * a, .05);
    });
  }
  { // Sent on with a push: the trunk is ahead of the feet and they have to catch up. Arms out for balance, once a look back at where it came from.
    const g = like(G, .86, .74, { lean: .190, curl: .060, gaze: .03, track: G.track * 1.5, toeOut: G.toeOut + .05, roll: G.roll * 1.4, shift: G.shift * 1.4, lift: G.lift * 1.2, knee: .975, float: .08, strike: G.strike * .55, push: G.push * .90, arm: .12, sway: G.sway * 1.6 }), dur = g.dur * 2, f = glances([[0, 0, .42], [.40, .85, .12], [.58, 0, .36], [.80, -.12, .16]], dur), pole = [.8, -.3, -.8];
    const L = ringTrack([[.05, .360, 1.150, .300, .45, -.10, .88, .05, -.96, .20], [.30, .500, 1.260, .160, .70, -.10, .60, .05, -.98, .15], [.60, .390, 1.100, .240, .50, -.30, .80, -.10, -.95, .20], [.82, .320, 1.040, .320, .35, -.30, .90, -.30, -.90, .30]]), R = ringTrack([[.08, .420, 1.180, .120, .50, -.25, .80, .05, -.97, .10], [.32, .330, 1.080, .280, .35, -.25, .90, -.15, -.93, .25], [.55, .400, 1.200, .280, .50, .05, .85, .05, -.95, .30], [.78, .480, 1.240, .120, .75, -.15, .55, .05, -.98, .10]]);
    out.stumble = walker(S, g, { n: 2, kl: 0, kr: 0 }, (ph, P) => {
      const d = swell(.02, .14, .22, .42, ph), e = swell(.52, .63, .70, .88, ph); P.rot('spine', .07 * d + .03 * e, -.04 * d, .05 * d - .05 * e); P.rot('chest', .05 * d + .02 * e, .06 * Math.sin(TAU * ph - .5), .02 * d - .03 * e); P.rot('neck', -.05 * d, 0, -.03 * d + .03 * e); P.rot('head', -.05 * d, 0, -.03 * d + .03 * e);
      attend(P, f, ph, dur, { blink: [.41, .59], turn: .76 }); lay(P, 1, L(ph), pole); lay(P, -1, R(ph), pole); fist(P, 1, .04, .07, .03); fist(P, -1, .06, .10, .04);
    });
  }
  { // Pushed off to his right. The shoulder goes first, the feet run after it, the other arm flies out for balance.
    const d = -1, dur = 2.0, a = 1, y = .26, way = track([[0, 0, 0, 0], [.06, d * .04, -.01, y * .2], [.36, d * .46, -.12, y], [.56, d * .54, -.14, y]]), end = [d * .54, -.14, y], f = glances([[0, -d * .55, .06], [.06, d * .35, .40], [.30, -d * .75, .02], [.68, 0, .10], [.76, 0, 0]], dur, false);
    out.shovedAside = mover(S, { dur, fps: 24, way, hit: .02, side: 1, list: [[a, .01, .20, [d * .32, -.05, y * .6], .040], [1 - a, .17, .37, [d * .44, -.12, y], .050], [a, .35, .54, end, .040], [1 - a, .54, .72, end, .028]], mood: (t) => { const k = swell(.03, .22, .30, .60, t), o = .85 * swell(0, .12, .28, .64, t), c = swell(.62, .74, .80, .97, t); return { sink: .038 * k * legs, x: d * .022 * k, kl: 1 - c, kr: 1 - o }; } }, (t, P) => {
      const k = swell(0, .10, .16, .40, t), b = swell(.26, .42, .48, .72, t), c = swell(.62, .74, .80, .97, t); P.rot('spine', .03 * k, d * .06 * k, -d * (.12 * k - .05 * b)); P.rot('chest', .02 * k, -d * .12 * k, -d * (.10 * k - .04 * b)); P.rot('neck', 0, 0, d * .08 * k); P.rot('head', 0, 0, d * .09 * k); attend(P, f, t, dur, { loop: false, blink: [.07, .31, .69] });
      touch(P, d, [lerp(.46, .54, k), 1.17, .14], [.85, -.20, .45], [.10, -.98, .10], [.4, -.6, -.9], .85 * swell(0, .12, .28, .64, t)); touch(P, -d, [.095, 1.180, .180], [-.55, -.60, .15], [-.10, 0, -1], [1, -.7, -.3], c); fist(P, d, .10 - .06 * k, .10); fist(P, -d, .10 + .42 * c); // and the jacket pulled straight
    });
  }
  return out;
}
const CLIPS = { man: clipsFor(HIM), woman: clipsFor(HER) };

// ───────────────────────── clothes ─────────────────────────
// Plain, dark, worn. In a dim room they must still differ in outline and value: long coat, short jacket, light collar, bare head.
const fair = mix(PAL.skinB, PAL.cream, .20), olive = mix(PAL.skinA, PAL.ochre, .16), tan = mix(PAL.skinA, PAL.umber, .18), brown = mix(PAL.skinA, PAL.umber, .46), deep = mix(PAL.skinA, PAL.umber, .66);
const black = mix(PAL.hairA, PAL.ink, .60), grey = mix(PAL.steel, PAL.bone, .30), chestnut = mix(PAL.hairB, PAL.umber, .45), sandy = mix(PAL.ochre, PAL.sand, .55);
const charcoal = mix(PAL.slate, PAL.soot, .55), coal = mix(PAL.ink, PAL.slate, .22), night = mix(PAL.navy, PAL.ink, .42), graphite = mix(PAL.granite, PAL.slate, .55), leather = mix(PAL.ink, PAL.umber, .22), tobacco = mix(PAL.umber, PAL.sand, .22), moss = mix(PAL.bottle, PAL.umber, .45), stone = mix(PAL.granite, PAL.sand, .35), jeans = mix(PAL.denim, PAL.navy, .55), wine = mix(PAL.oxblood, PAL.umber, .30), pale = mix(PAL.bone, PAL.steel, .30);
/** A suit: the coat of people.js cut to the hip, trousers of the same cloth. */
const suit = (cloth, o = {}) => ({ cloth, lapel: mix(cloth, PAL.steel, .10), lining: PAL.soot, shirt: PAL.white, tie: PAL.ink, hem: .80, trousers: cloth, shoes: PAL.ink, ...o });
const zip = (cloth, hem, o = {}) => ({ cut: 'zip', cloth, trim: mix(cloth, PAL.ink, .30), lining: PAL.soot, hem, collar: 'stand', pockets: 'slant', trousers: PAL.soot, ...o });

const WARDROBE = {
  guard: [
    ['man', suit(coal, { skin: PAL.skinA, hair: black, hairStyle: 'crop', face: { jaw: .06, F: { chin: 1.3 }, stubble: .14 } })],
    ['man', suit(night, { tie: mix(PAL.navy, PAL.slate, .4), skin: deep, hair: black, hairStyle: 'bald', beard: .0050, bulk: .006, face: { jaw: .04, F: { noseW: 1.14, chin: 1.2 } } })],
    ['man', { cloth: charcoal, lapel: mix(charcoal, PAL.ink, .22), lining: PAL.ink, neckwear: 'roll', shirt: PAL.ink, hem: .640, trousers: PAL.soot, shoes: PAL.ink, skin: fair, hair: grey, hairStyle: 'crop', face: { jaw: .05, F: { hollow: 1.2, brow: 1.3 }, stubble: .10 } }],
    ['woman', zip(night, .800, { collar: 'shirt', under: PAL.white, trousers: PAL.ink, trainers: PAL.ink, sole: PAL.soot, skin: olive, hair: black, hairStyle: 'pony', ears: true, face: { F: { cheek: 1.2, chin: 1 } } })],
    ['man', suit(graphite, { neckwear: 'open', skin: olive, hair: black, hairAlt: PAL.hairA, face: { jaw: .03, F: { nose: 1.12 }, stubble: .22 } })],
    ['man', zip(mix(PAL.ink, PAL.navy, .25), .862, { bulk: .008, trousers: PAL.ink, shoes: PAL.ink, skin: brown, hair: black, hairStyle: 'crop', face: { jaw: .05, F: { lip: 1.1, chin: 1.3 }, stubble: .12 } })],
    ['man', suit(mix(PAL.soot, PAL.umber, .30), { tie: wine, skin: mix(PAL.skinB, PAL.skinA, .5), hair: sandy, hairAlt: PAL.sand, face: { jaw: .02, F: { chin: 1.15 }, stubble: .08 } })],
    ['woman', { cloth: coal, facing: mix(coal, PAL.steel, .10), belt: PAL.ink, lining: PAL.ink, roll: mix(PAL.slate, PAL.ink, .3), hem: .620, trousers: PAL.ink, boots: PAL.ink, skin: brown, hair: black, hairStyle: 'bun', ears: true, face: { F: { lip: 1.3, nose: .9 } } }],
  ],
  aide: [
    ['man', suit(stone, { tie: PAL.navy, trousers: charcoal, shoes: PAL.umber, skin: fair, hair: chestnut, hairAlt: PAL.hairB, glasses: 'clear', frames: PAL.ink, face: { jaw: -.02, F: { chin: .95 }, eye: { bag: false }, stubble: .05 } })],
    ['woman', { cloth: pale, facing: mix(pale, PAL.slate, .16), lining: PAL.slate, belt: mix(pale, PAL.ink, .45), roll: PAL.ink, hem: .640, trousers: PAL.soot, boots: PAL.ink, skin: PAL.skinB, hair: black, glasses: 'clear', frames: PAL.soot, face: { F: { cheek: 1.15 } } }],
    ['man', suit(mix(PAL.navy, PAL.glassBlue, .35), { neckwear: 'open', shirt: mix(PAL.white, PAL.glassBlue, .16), skin: brown, hair: black, hairStyle: 'crop', beard: .0055, face: { F: { lip: 1.1, noseW: 1.1 } } })],
    ['woman', { cloth: moss, facing: mix(moss, PAL.cream, .10), lining: PAL.umber, belt: mix(moss, PAL.ink, .5), roll: PAL.bone, hem: .660, trousers: charcoal, boots: PAL.umber, skin: tan, hair: black, hairStyle: 'bun', ears: true, face: { F: { lip: 1.3 } } }],
    ['man', suit(charcoal, { neckwear: 'roll', shirt: mix(PAL.steel, PAL.bone, .4), skin: olive, hair: black, face: { jaw: -.03, F: { nose: 1.08 }, eye: { bag: true }, stubble: .18 } })],
    ['woman', zip(mix(PAL.slate, PAL.navy, .4), .800, { collar: 'shirt', under: PAL.cream, trousers: PAL.soot, trainers: PAL.ink, sole: PAL.soot, skin: fair, hair: chestnut, hairStyle: 'bob', hairAlt: PAL.hairB })],
  ],
  thug: [
    ['man', zip(leather, .872, { collar: 'hood', hoodCol: charcoal, under: charcoal, jeans: true, trousers: mix(PAL.soot, PAL.navy, .3), shoes: PAL.ink, bulk: .014, skin: olive, hair: black, hairStyle: 'crop', face: { jaw: .07, F: { chin: 1.35, cheek: 1.15 }, stubble: .34 } })],
    ['man', zip(tobacco, .800, { collar: 'shirt', collarCol: mix(tobacco, PAL.ink, .25), under: PAL.soot, pockets: 'cargo', bulk: .016, belly: .030, jeans: true, trousers: jeans, shoes: PAL.umber, skin: fair, hair: sandy, hairStyle: 'bald', beard: .0110, moustache: true, beardCol: mix(PAL.rust, PAL.umber, .45), face: { jaw: .08, F: { noseW: 1.2, brow: 1.3 } } })],
    ['man', zip(coal, .865, { bulk: .020, cinch: .014, quilt: .010, hat: 'beanie', hatCol: charcoal, hatTrim: mix(charcoal, PAL.ink, .3), jeans: true, trousers: PAL.soot, trainers: PAL.ink, sole: pale, skin: deep, hair: black, hairStyle: 'crop', face: { jaw: .04, F: { chin: 1.3, lip: 1.1, noseW: 1.14 }, stubble: .16 } })],
    ['man', zip(mix(PAL.denim, PAL.ink, .38), .868, { collar: 'shirt', under: mix(PAL.oxblood, PAL.ink, .3), pockets: 'chest', zip: PAL.copper, bulk: .010, jeans: true, trousers: coal, shoes: PAL.umber, skin: tan, hair: mix(black, grey, .35), hairAlt: PAL.steel, moustache: true, face: { jaw: .05, F: { hollow: 1.35, nose: 1.14 }, stubble: .30 } })],
    ['man', zip(moss, .725, { bulk: .014, box: .014, pockets: 'cargo', collarCol: mix(moss, PAL.ink, .3), jeans: true, trousers: mix(PAL.slate, PAL.umber, .45), shoes: PAL.ink, skin: PAL.skinA, hair: PAL.hairA, hairStyle: 'crop', face: { jaw: .06, F: { brow: 1.35, chin: 1.2, hollow: 1.2 }, stubble: .26 } })],
    ['woman', zip(leather, .826, { box: .016, collar: 'shirt', under: PAL.soot, trousers: jeans, boots: PAL.ink, skin: mix(PAL.skinB, PAL.skinA, .5), hair: black, hairStyle: 'pony', ears: true, face: { F: { cheek: 1.25, chin: 1.05, brow: .7 } } })],
  ],
  driver: [
    ['man', { cloth: night, lapel: mix(night, PAL.ink, .30), lining: PAL.soot, shirt: PAL.cream, tie: PAL.ink, bulk: .008, belly: .024, hem: .560, trousers: PAL.soot, shoes: PAL.ink, hat: 'flat', hatCol: charcoal, skin: mix(PAL.skinB, PAL.skinA, .5), hair: grey, hairStyle: 'crop', moustache: true, beardCol: grey, face: { jaw: .06, F: { hollow: .5, cheek: 1.15 }, stubble: .08 } }],
    ['man', suit(mix(PAL.slate, PAL.umber, .25), { neckwear: 'roll', shirt: coal, skin: brown, hair: mix(black, grey, .45), hairStyle: 'crop', face: { F: { noseW: 1.14, hollow: 1.1 }, stubble: .10 } })],
    ['woman', { cloth: night, facing: mix(night, PAL.steel, .10), lining: PAL.ink, belt: mix(night, PAL.ink, .5), roll: PAL.cream, hem: .600, trousers: PAL.ink, boots: PAL.ink, skin: fair, hair: sandy, hairStyle: 'bun', hairAlt: PAL.sand, ears: true, face: { F: { hollow: 1.1 }, eye: { bag: true } } }],
  ],
  helper: [
    ['man', zip(mix(PAL.slate, PAL.bottle, .35), .862, { collar: 'shirt', under: PAL.bone, jeans: true, trousers: charcoal, shoes: PAL.umber, skin: tan, hair: black, face: { jaw: -.02, F: { chin: 1 }, stubble: .14 } })],
    ['woman', { cloth: stone, facing: mix(stone, PAL.cream, .12), lining: PAL.slate, belt: mix(stone, PAL.umber, .45), roll: PAL.bottle, hem: .580, trousers: PAL.soot, boots: PAL.umber, skin: PAL.skinB, hair: mix(grey, PAL.hairB, .3), hairStyle: 'bun', ears: true, face: { F: { hollow: 1.15, lip: .95 }, eye: { bag: true, wing: 1.04 } } }],
    ['man', { cloth: tobacco, lapel: mix(tobacco, PAL.ink, .16), lining: PAL.umber, neckwear: 'roll', shirt: mix(PAL.oxblood, PAL.umber, .5), hem: .660, trousers: PAL.soot, shoes: PAL.umber, skin: deep, hair: mix(black, grey, .30), hairStyle: 'crop', beard: .0050, face: { F: { lip: 1.1, noseW: 1.16 } } }],
    ['woman', zip(mix(PAL.denim, PAL.slate, .45), .800, { box: .018, collar: 'hood', hoodCol: mix(PAL.denim, PAL.slate, .45), under: PAL.bone, trousers: PAL.soot, trainers: PAL.bone, skin: brown, hair: black, hairStyle: 'curls', ears: true, face: { F: { lip: 1.35 } } })],
  ],
  captive: [
    ['man', suit(mix(stone, PAL.umber, .20), { neckwear: 'open', shirt: PAL.cream, trousers: mix(PAL.umber, PAL.soot, .5), shoes: PAL.umber, skin: fair, hair: chestnut, hairStyle: 'curls', face: { jaw: -.03, F: { chin: .9 }, eye: { bag: true }, stubble: .24 } })],
    ['man', zip(wine, .868, { band: mix(wine, PAL.ink, .40), collar: 'rib', cinch: .010, jeans: true, trousers: jeans, trainers: PAL.bone, skin: tan, hair: black, face: { F: { hollow: 1.25 }, eye: { bag: true }, stubble: .30 } })],
    ['man', zip(mix(PAL.steel, PAL.slate, .35), .840, { collar: 'hood', hoodCol: mix(PAL.steel, PAL.slate, .55), under: PAL.white, jeans: true, trousers: PAL.soot, trainers: PAL.soot, sole: PAL.bone, skin: brown, hair: black, hairStyle: 'crop', face: { jaw: -.02, F: { lip: 1.1 }, stubble: .12 } })],
  ],
};

const person = (kind, [sex, look]) => { const S = sex === 'man' ? HIM : HER; return { kind, sex, bones: S.bones, clips: CLIPS[sex], stride: CLIPS[sex].walk.stride / 2, body: .28, build: (lod = 0) => dress(S, look, lod ? 1 : 0) }; };
export const ESCORTS = Object.fromEntries(Object.entries(WARDROBE).map(([kind, list]) => { const looks = list.map((l) => person(kind, l)); looks[0].looks = looks; return [kind, looks[0]]; }));
