// EVERYBODY ELSE. The people who come in with a client: guards, aides, rough men, drivers, helpers, and one who does not want to be here.
// The figures are those of people.js, faces, hands, eyes and lids included, in clothes of their own. Their clips are baked apart from
// the crowd: one set for all the men, one for all the women, told for a slightly wider stance than a passer-by has.
//
//   ESCORTS.guard | aide | thug | driver | helper | captive
//     Each is a person as in PEOPLE: { bones, clips, stride, build(lod) }, and has looks = [person, person, ...]. The kind itself is its first look.
//     A person also has: kind, sex 'man' | 'woman', body (radius in metres), size (height against the plain figure), and habits of their own:
//     gait = the way they walk, idle = the way they wait, habit = { clip: the one they use instead }.
//   VARIANTS   clip -> all clips that do the same job, the plain one first. Loops for loops, once-clips for once-clips.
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
//   touch         true | 'l' | 'r': arms that rest on their own body or on the other arm on purpose (see body.js)
import * as THREE from 'three';
import { PAL } from '../style.js';
import { mix } from '../kit.js';
import { PEOPLE, MAN_POSED, WOMAN_POSED, MAN_WALK, WOMAN_WALK, buildMan, buildWoman, curve, gait as steps, standHips, standUpper, stance, plant, room as legRoom, Pose, touch, fingers, eyes, lids, onFace, TELL } from '../people.js';

// ───────────────────────── small maths ─────────────────────────
const PI = Math.PI, TAU = PI * 2, V3 = THREE.Vector3;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Rises between a and b, stays, falls between c and d. */
const swell = (a, b, c, d, t) => ss(a, b, t) * ss(d, c, t);
/** Smooth way through rows [t, ...values], at rest at both ends. */
const track = (R) => curve([[-1, ...R[0].slice(1)], ...R, [2, ...R[R.length - 1].slice(1)]]);
/** The same for loops: rows between 0 and 1 (1 itself left out), round and round. */
const ringTrack = (R) => { const c = curve([...R.map((r) => [r[0] - 1, ...r.slice(1)]), ...R, ...R.map((r) => [r[0] + 1, ...r.slice(1)])]); return (t) => c(t - Math.floor(t)); };

// ───────────────────────── the two figures ─────────────────────────
/** What the clips need of one of them: body D, gait G, way of standing Q, how long the arms are and how high the shoulders. */
const figure = (D, make, G, Q) => ({ D, G, Q, bones: D.bones, arm: D.arm, shoulder: D.at.lUpperArm.y, make });
// Feet a little wider than a passer-by's. Every clip that is not a gait begins and ends on these two prints.
const HIM = figure(MAN_POSED, buildMan, MAN_WALK, { shift: .024, roll: .034, turn: -.035, left: [.112, -.012, .15], right: [-.128, .026, -.24], tuck: .050, look: .6 });
const HER = figure(WOMAN_POSED, buildWoman, WOMAN_WALK, { shift: .024, roll: .046, turn: .040, left: [.086, -.010, .11], right: [-.100, .030, -.20], tuck: .045, look: -.6 });

// ───────────────────────── posing ─────────────────────────
/** A pose on its way into the bake that remembers what has been decided, and may take steps. */
class Body extends Pose {
  constructor(P, S) { super(P, S.D); this.S = S; this.held = {}; this.w = null; }
  /** Steps taken inside a clip are added to the whole body at the end. Open eyes and resting hands need nothing: that is how they are modelled. */
  finish() { if (!this.w) return; const [x, z, yaw] = this.w, m = this.m.root || [0, 0, 0], s = Math.sin(yaw), c = Math.cos(yaw); this.P.move('root', m[0] * c + m[2] * s + x - m[0], 0, -m[0] * s + m[2] * c + z - m[2]); this.P.rot('root', 0, yaw, 0); }
}
/** Eyes: yaw (+ = to their left) and pitch (+ = down) counted from the head, lid 0 open .. 1 shut. The lids follow a look down. Once per pose. */
function face(P, yaw, pitch, lid) { eyes(P, yaw * .75, pitch * .80); lids(P, P.D, clamp(lid + Math.max(0, pitch) * .55 * (1 - lid))); }
// [at rest, in a fist] of knuckle and finger, for the index and for the other three.
const CURL = { Index1: [.20, 1.42], Index2: [.38, 2.14], Mid1: [.33, 1.48], Mid2: [.53, 2.20] };
/** Closes a hand: k = knuckles, t = finger ends, h = thumb. .10 is a hand at rest, 0 a flat one, 1 a fist. */
function fist(P, s, k, t = k, h = k) {
  const p = s > 0 ? 'l' : 'r', way = (v) => (v < .10 ? (v - .10) / .10 : (v - .10) / .90), to = ([a, b], v) => (v < 0 ? a * .85 * v : (b - a) * v), K = way(k), T = way(t), H = way(h); P.held[s] = true;
  P.rot(p + 'Index1', 0, 0, -s * to(CURL.Index1, K)); P.rot(p + 'Index2', 0, 0, -s * to(CURL.Index2, T)); P.rot(p + 'Mid1', 0, 0, -s * to(CURL.Mid1, K)); P.rot(p + 'Mid2', 0, 0, -s * to(CURL.Mid2, T));
  if (H < 0) P.rot(p + 'Thumb', .10 * H, -s * .20 * H, 0); else P.rot(p + 'Thumb', .37 * H, -s * 1.13 * H, -s * .19 * H);
}
const ARM = /^([lr])(UpperArm|ForeArm|Hand|Index|Mid|Thumb)/;
/** Everything written through this keeps only kl of the left arm and kr of the right: room for hands with something to do. */
const bare = (P, kl, kr) => ({ rot: (n, x = 0, y = 0, z = 0) => { const a = ARM.exec(n), k = a ? (a[1] === 'r' ? kr : kl) : 1; P.rot(n, x * k, y * k, z * k); }, move: (n, x, y, z) => P.move(n, x, y, z) });

// touch(P, s, at, F, N, pole, w, how) of people.js: palm on a place. s = 1 left, -1 right; every x counts outward on that side. F = where the fingers point, N = where the
// palm faces, pole = where the elbow goes. how: 'body' = on the actor's spot, measured on a man with his shoulders at 1.476 and fitted to this one; 'chest' = goes along
// with the chest; 'room' = metres as they are. After the trunk has been posed. w < 1 leaves the rest to the arm beneath.
/** The same from one row of nine numbers: place, fingers, palm. */
const lay = (P, s, r, pole, w = 1, how = 'body') => touch(P, s, r.slice(0, 3), r.slice(3, 6), r.slice(6, 9), pole, w, how);
/** Where a point given as in touch() really is on this figure. */
const placeOf = (S, s, at) => [at[0] * s * S.arm, S.shoulder - (1.476 - at[1]) * S.arm, at[2] * S.arm].map((v) => Math.round(v * 1000) / 1000);
/** The other way round: the height to write down for a hand that has to be h metres above the floor, because something is there that is as high for everybody. */
const level = (S, h) => 1.476 - (S.shoulder - h) / S.arm;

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
const clip = (S, { dur, fps = 14, ...more }, pose) => ({ frames: Math.max(16, Math.round(dur * fps)), dur, ...more, pose: (ph, P0) => { const P = new Body(P0, S); pose(ph, P); P.finish(); } });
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
  const { D, G, Q } = S, man = S === HIM, base = PEOPLE[man ? 'man' : 'woman'].clips, { told, spell, off, makes } = TELL, out = {}, legs = (D.hipY - D.ankleY) / .881;

  // ───── walking ─────
  const ahead = (dur) => glances([[0, 0, .03], [.46, .07, .05], [.70, 0, .03]], dur), stroll = (n, g, k, blink, see = ahead(g.dur * 2), more = {}, act = null) => { out[n] = walker(S, g, { n: 2, ...more }, (ph, P, w) => { attend(P, see, ph, g.dur * 2, { blink }); if (act) act(P, w); for (const s of [1, -1]) if (!P.held[s]) fist(P, s, k); }); };
  const fast = like(G, 1.10, .84, { lean: G.lean + .040, yaw: G.yaw * 1.1, chest: G.chest * 1.15, arm: G.arm * 1.12, elbow: G.elbow + .26, elbowSwing: G.elbowSwing * 1.1, push: G.push * 1.05, nod: G.nod * 1.2, fling: G.fling * 1.5, loose: .7 });
  const heavy = like(G, .94, 1.07, { roll: G.roll * 1.22, shift: G.shift * 1.22, arm: G.arm * .80, chest: G.chest * 1.20, sling: G.sling + .010, float: .06, loose: 1.3, tuck: G.tuck + .035, toeOut: G.toeOut + .05, gaze: G.gaze + .03 }), light = like(G, 1.03, .98, { lean: G.lean - .028, curl: -.045, gaze: G.gaze - .028, arm: G.arm * .70, chest: G.chest * .80, elbow: G.elbow + .06, float: -.12, loose: .7 });
  stroll('walk', like(G, 1, 1, { arm: G.arm * .88, loose: .85 }), .22, [.45]);
  stroll('walk2', heavy, .30, [.31, .78], glances([[0, 0, .05], [.30, -.34, .06], [.50, 0, .05], [.77, .22, .10], [.92, 0, .05]], heavy.dur * 2)); // weight in the shoulders, the room looked over
  stroll('walk3', light, .16, [.60], glances([[0, 0, 0], [.22, .18, -.02], [.59, 0, .16], [.76, 0, 0]], light.dur * 2)); // upright, hands quiet, one look at the floor
  stroll('walkFast', fast, .42, [.70]);
  stroll('walkFast2', { ...fast, chest: fast.chest * .8 }, .34, [.27, .81], glances([[0, 0, .05], [.26, -.40, .04], [.42, 0, .20], [.80, 0, .04]], fast.dur * 2), { kr: 0, touch: 'r' }, (P, w) => { // the right hand keeps the jacket shut
    touch(P, -1, [.026, 1.140 + .005 * Math.sin(2 * w), .188], [-.88, .34, .14], [0, -.05, -1], [1, -.70, -.25]); fist(P, -1, .10, .16, .12);
  });
  for (const n of ['run', 'run2']) out[n] = clip(S, { dur: base[n].dur, fps: 40 / base[n].dur, stride: base[n].stride, starts: 'gait', ends: 'gait' }, (ph, P) => { base[n].pose(ph, P); face(P, 0, .05, blinking(ph, base[n].dur, [n === 'run' ? .30 : .72], true)); });

  // ───── standing ─────
  { const dur = 6.4, f = glances([[0, 0, 0], [.20, .16, .06], [.36, -.10, .02], [.62, .05, .10], [.80, 0, 0]], dur); out.stand = clip(S, { dur, fps: 13 }, (ph, P) => { still(S, P, ph); attend(P, f, ph, dur, { blink: [.21, .58, .93] }); }); }
  // Clips told in rows, the way people.js tells its own: [name, seconds, maker, { once, touch, ... }].
  const tell = (name, dur, make, { fps = 11, once = false, ...more } = {}) => { const frames = Math.max(16, Math.round(dur * fps)); out[name] = { frames, dur, ...(once && { once: true, starts: 'stand', ends: 'stand' }), ...more, pose: make(D, Q, dur, frames, once) }; };
  tell('stand2', 8, told({ // the other leg takes over for a while; the left hand opens and closes once
    over: [[0, 0], [1.2, 0], [2.6, 1], [5.6, 1], [7.2, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [2.6, .015, .02, 0, .010, .03, 0], [5.4, .010, -.02, 0, .020, -.02, 0], [7.2, 0, 0, 0, 0, 0, 0]], see: [[0, 0, 0], [1.3, .45, .04], [3.3, -.38, .02], [5.4, .08, .18], [6.6, 0, 0]], blink: [1.35, 3.35, 5.5, 7.4],
    also(P, t) { fingers(P, 1, 'grip', .55 * swell(3.6, 4.1, 4.3, 5.0, t)); },
  }));
  tell('stand3', 9, makes.stand2, { touch: 'r' }); // he keeps a hand in his pocket, she puts one on her hip
  tell('loiter', 8, makes.foldArms, { touch: true }); // arms folded, one leg after the other
  tell('look2', 5.2, makes.look2, { fps: 13 }); // round to whatever is behind the right shoulder
  tell('standGuard2', 8.8, told({ // hands behind the back; the eyes go round the room and the head follows when it has to
    over: [[0, 0], [2.0, 0], [3.4, .8], [6.4, .8], [8.2, 0]], body: [[0, -.020, 0, 0, -.045, 0, 0], [4.4, -.020, 0, 0, -.050, .02, 0], [8.8, -.020, 0, 0, -.045, 0, 0]], see: [[0, 0, 0], [.9, -.48, .02], [3.0, .10, .05], [4.6, .60, .02], [6.9, 0, 0]],
    l: [[0, 1, ...TELL.BEHIND.l]], r: [[0, 1, ...TELL.BEHIND.r]], blink: [.95, 3.1, 4.65, 7.0],
  }), { touch: true });
  { // Hands one over the other before the belt. The head hardly moves; the eyes do the work.
    const dur = 8.4, f = glances([[0, -.22, .02], [.14, -.62, .03], [.34, -.12, .02], [.47, .40, .03], [.62, .74, .01], [.84, .10, .04]], dur), Q1 = { ...Q, shift: .010, roll: .014, turn: 0 };
    out.standGuard = clip(S, { dur, fps: 12, touch: true, hand: placeOf(S, 1, [0, .985, .220]) }, (ph, P) => {
      const o = swell(.40, .52, .82, .94, ph) * .55; still(S, P, ph, { over: o, kl: 0, kr: 0, Q: Q1 }); P.rot('chest', -.025, 0, 0); attend(P, f, ph, dur, { blink: [.145, .48, .85], turn: .52 });
      touch(P, 1, [.018, .985, .208], [-.78, -.60, .10], [0, -.12, -1], [1, -.35, -.40]); touch(P, -1, [.022, 1.004, .246], [-.80, -.58, .06], [0, -.12, -1], [1, -.35, -.35]); fist(P, 1, .36, .40, .3); fist(P, -1, .24, .28, .35);
    });
  }
  // Drawn up, arms down, nothing given away but the breath and one look: along the row, or down at the shoes and up again as if nothing had been.
  for (const [n, dur, rows, blink, kl, kr] of [['lineUp', 7.2, [[0, 0, 0], [.52, .44, 0], [.64, 0, 0]], [.30, .53, .86], .34, .38], ['lineUp2', 8.0, [[0, 0, 0], [.30, 0, .34], [.41, 0, -.03], [.72, -.36, .02], [.82, 0, 0]], [.31, .60, .83], .40, .30]]) {
    const f = glances(rows, dur), Q1 = { ...Q, shift: .004, roll: .004, turn: 0, tuck: .026 };
    out[n] = clip(S, { dur, fps: 12 }, (ph, P) => { still(S, P, ph, { Q: Q1 }); P.rot('spine', -.012, 0, 0); P.rot('chest', -.034, 0, 0); P.rot('neck', .028, 0, 0); P.rot('head', .016, 0, 0); attend(P, f, ph, dur, { blink, turn: .20 }); fist(P, 1, kl, kl + .08); fist(P, -1, kr, kr + .08); });
  }
  { const dur = 7.4, f = glances([[0, 0, 0], [.08, .55, .03], [.24, .92, .06], [.42, .20, 0], [.54, -.55, .04], [.70, -.90, .05], [.88, 0, 0]], dur); out.look = clip(S, { dur, fps: 13 }, (ph, P) => { still(S, P, ph, { over: swell(.10, .22, .34, .46, ph) * .5 }); attend(P, f, ph, dur, { blink: [.085, .43, .71] }); }); }
  { // Low into one corner, high along the other wall, one hand at the edge of the jacket.
    const dur = 2.8, f = glances([[0, 0, 0], [.03, .95, .22], [.24, .60, .42], [.42, -.35, .04], [.54, -1.0, -.05], [.74, 0, 0]], dur, false);
    out.search = clip(S, { dur, fps: 20, once: true, touch: 'r', hit: .55, starts: 'stand', ends: 'stand' }, (t, P) => {
      const low = swell(.06, .26, .34, .52, t), far = swell(.44, .60, .68, .88, t), h = ss(.02, .18, t) * ss(.97, .78, t); still(S, P, t, { breaths: 1, over: .55 * swell(.42, .58, .70, .90, t), kr: 1 - h, Q: { ...Q, sink: (Q.sink || 0) + .030 * low * legs, tip: .10 * low } });
      P.rot('spine', .12 * low, .07 * low - .08 * far, -.05 * low); P.rot('chest', .05 * low, .08 * low - .11 * far, 0); attend(P, f, t, dur, { loop: false, blink: [.40, .73] });
      touch(P, -1, [.092, 1.100, .194], [-.72, .28, .30], [-.10, .05, -1], [1, -.55, -.35], h); fist(P, -1, lerp(.10, .36, h)); fist(P, 1, lerp(.10, .30, h));
    });
  }
  { // The chin goes up a little before it comes down.
    const dur = 1.7;
    out.nod = clip(S, { dur, fps: 22, once: true, hit: .42, starts: 'stand', ends: 'stand' }, (t, P) => { const lift = swell(.05, .18, .20, .34, t), dip = swell(.22, .42, .46, .80, t), late = swell(.28, .50, .54, .88, t); still(S, P, t, { breaths: 1 }); P.rot('chest', .030 * late, 0, 0); P.rot('neck', -.020 * lift + .090 * dip, 0, 0); P.rot('head', -.045 * lift + .170 * dip, 0, .018 * dip); face(P, 0, -.24 * dip, blinking(t, dur, [.44], false)); });
  }

  tell('nod2', 1.5, told({ see: [[0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.35, .010, 0, 0, .025, 0, 0], [.95, .010, 0, 0, .020, 0, 0], [1.45, 0, 0, 0, 0, 0, 0]], blink: [.62], breaths: 1, also(P, t) { const a = swell(.12, .32, .34, .56, t), b = .6 * swell(.58, .74, .76, .98, t); P.rot('neck', .070 * (a + b), 0, 0); P.rot('head', .130 * (a + b), 0, -.030 * a); } }), { fps: 22, once: true, hit: .22 }); // twice, and quicker

  // ───── small things of their own, from standing to standing ─────
  const CUFF = [[.090, .325, .245], [-1, -.04, .10], [0, -.30, -1], 'soft', [.90, -.90, -.20]], TUG = [[.036, .318, .312], [-1, -.06, -.10], [0, -.15, -1], 'pinch', [.90, -.80, -.10]], EARPIECE = onFace(D, [.086, .118, .008], [-.28, .93, -.25], [-1, 0, .12], .145, 'two', [1, -.50, .15]);
  const FIST = onFace(D, [0, .046, .142], [-.95, .25, 0], [0, -1, -.15], .085, 'fist', [1, -.45, .10]), BROW = (x) => onFace(D, [x, .172, .114], [-1, .16, -.05], [0, -.05, -1], .120, 'soft', [1, -.40, .20]);
  tell('cuffs', 2.8, told({ // the left hand pulls the right cuff straight, twice
    see: [[0, 0, 0], [.35, -.06, .36], [1.95, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.8, .02, 0, 0, .03, 0, 0], [1.9, .02, 0, 0, .02, 0, 0], [2.7, 0, 0, 0, 0, 0, 0]], r: [[.10, 0, ...CUFF], [.75, 1, ...CUFF], [1.95, 1, ...CUFF], [2.7, 0, ...CUFF]],
    l: [[.18, 0, ...TUG], [.90, 1, ...TUG], [1.10, 1, ...off(TUG, -.016, 0, 0)], [1.30, 1, ...TUG], [1.50, 1, ...off(TUG, -.018, .004, 0)], [1.75, 1, ...TUG], [2.65, 0, ...TUG]], blink: [.40, 2.0],
  }), { fps: 18, once: true, touch: true, hit: .39 });
  tell('listenIn', 3.2, told({ // two fingers at the ear; a word he alone can hear; understood
    over: [[0, 0], [.8, .3], [2.2, .3], [3.1, 0]], see: [[0, 0, 0], [.35, .42, .28], [2.35, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.9, .015, 0, 0, .025, .02, .02], [2.3, .015, 0, 0, .020, .02, .02], [3.1, 0, 0, 0, 0, 0, 0]], r: spell(.10, .80, 2.25, 3.05, EARPIECE),
    also(P, t) { const k = swell(.5, .9, 2.2, 2.8, t), n = swell(1.62, 1.80, 1.84, 2.08, t); P.rot('head', .04 * k + .10 * n, 0, .07 * k); P.rot('neck', .05 * n, 0, .03 * k); }, blink: [.42, 2.4],
  }), { fps: 16, once: true, touch: 'r', hit: .55 });
  tell('checkWatch', 2.6, told({ see: [[0, 0, 0], [.35, .06, .42], [1.55, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.8, .02, 0, 0, .03, .03, 0], [1.6, .02, 0, 0, .03, .03, 0], [2.4, 0, 0, 0, 0, 0, 0]], l: spell(.08, .75, 1.60, 2.45, TELL.WATCH), blink: [.40, 1.65] }), { fps: 17, once: true, hit: .40 });
  tell('rollNeck', 3.0, told({ // the head goes round once, the shoulders come up and drop
    see: [[0, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.9, -.015, 0, .02, -.030, 0, .02], [1.9, -.015, 0, -.02, -.030, 0, -.02], [2.8, 0, 0, 0, 0, 0, 0]], blink: [2.6],
    also(P, t) { const k = swell(.25, .75, 1.95, 2.65, t), a = TAU * ss(.35, 2.55, t), u = swell(.9, 1.4, 1.5, 2.0, t); P.rot('neck', (.07 + .10 * Math.cos(a)) * k, 0, .15 * k * Math.sin(a)); P.rot('head', (.05 + .11 * Math.cos(a)) * k, 0, .17 * k * Math.sin(a)); for (const s of [1, -1]) { P.move((s > 0 ? 'l' : 'r') + 'UpperArm', 0, .022 * u, -.010 * u); fingers(P, s, 'grip', .7 * k); } lids(P, D, .55 * swell(.5, .9, 1.7, 2.1, t)); },
  }), { fps: 17, once: true, hit: .5 });
  tell('cough', 2.2, told({ see: [[0, 0, 0], [.12, -.12, .24], [1.45, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.55, .02, 0, 0, .03, 0, 0], [.72, .08, 0, 0, .09, 0, 0], [.90, .04, 0, 0, .05, 0, 0], [1.08, .08, 0, 0, .09, 0, 0], [1.30, .04, 0, 0, .04, 0, 0], [2.1, 0, 0, 0, 0, 0, 0]], r: spell(.12, .55, 1.35, 2.1, FIST), blink: [.72, 1.08], breaths: 1 }), { fps: 18, once: true, touch: 'r', hit: .33 });
  tell('wipeBrow', 2.8, told({ see: [[0, 0, 0], [.30, 0, .22], [1.9, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [.9, .02, 0, 0, .04, 0, 0], [1.7, -.02, 0, 0, -.03, 0, 0], [2.6, 0, 0, 0, 0, 0, 0]], r: [[.15, 0, ...BROW(-.034)], [.85, 1, ...BROW(-.034)], [1.55, 1, ...BROW(.044)], [2.6, 0, ...BROW(.060)]], also(P, t) { lids(P, D, .45 * swell(.7, .95, 1.4, 1.7, t)); }, blink: [2.0] }), { fps: 17, once: true, touch: 'r', hit: .42 });
  tell('showIn', 2.6, told({ // this way: an open hand from the middle out to the right
    over: [[0, 0], [.9, .5], [1.8, .5], [2.5, 0]], see: [[0, 0, 0], [.55, -.62, .06], [1.65, 0, 0]], body: [[0, 0, 0, 0, 0, 0, 0], [1.05, .02, -.05, 0, .03, -.09, 0], [1.7, .02, -.05, 0, .03, -.09, 0], [2.5, 0, 0, 0, 0, 0, 0]],
    r: [[.12, 0, ...TELL.OPEN], [.62, 1, ...TELL.OPEN], [1.10, 1, ...off(TELL.OPEN, .150, -.020, -.030)], [1.70, 1, ...off(TELL.OPEN, .155, -.015, -.030)], [2.50, 0, ...TELL.OPEN]], blink: [.58, 1.75],
  }), { fps: 18, once: true, hit: .42 });
  tell('halt', 2.2, makes.handStop, { fps: 18, once: true, hit: .14 }); tell('shrug', 2.0, makes.shrug, { fps: 15, once: true, hit: .28 }); tell('scratch', 3.4, makes.scratch, { fps: 15, once: true, touch: 'r' });

  for (const d of [1, -1]) { // Right round on three steps, eyes first, ready to walk off. turnLeave goes to their left, turnLeaveR to their right.
    const dur = 1.7, a = d > 0 ? 0 : 1, way = track([[.04, 0, 0, 0], [.30, 0, 0, d * .80], [.62, 0, 0, d * 2.30], [.90, 0, 0, d * PI]]), list = [[a, .05, .36, [0, 0, d * 1.45]], [1 - a, .26, .64, [0, 0, d * PI], .055], [a, .62, .90, [0, 0, d * PI]]];
    out[d > 0 ? 'turnLeave' : 'turnLeaveR'] = mover(S, { dur, fps: 22, way, list, mood: (t) => ({ sink: .014 * swell(.10, .35, .60, .90, t) * legs, rx: .02 * swell(.05, .3, .6, .9, t) }) }, (t, P) => { attend(P, (u) => [clamp(d * PI * ss(.01, .10, u) - way(u)[2], -1.15, 1.15), .05 * swell(.05, .2, .5, .7, u)], t, dur, { loop: false, blink: [.10] }); fist(P, 1, .20); fist(P, -1, .20); });
  }

  // ───── the door ─────
  { // In the room beside the open leaf, back to the door wall, right palm against the steel. spot = where to stand for that, in room space.
    const dur = 6.6, f = glances([[0, .55, .02], [.22, .15, .05], [.40, .80, .04], [.70, -.25, .02], [.84, .55, .02]], dur), at = [.520, 1.24, .160];
    out.holdDoor = clip(S, { dur, fps: 12, hand: [-at[0], at[1], at[2]], spot: { x: -2.865, z: 4.44, yaw: PI } }, (ph, P) => {
      still(S, P, ph, { kr: 0, over: .10 }); P.rot('spine', .010, 0, .020); P.rot('chest', 0, -.05, .015); attend(P, f, ph, dur, { blink: [.23, .71], turn: .80 }); touch(P, -1, at, [.10, .93, .35], [1, 0, 0], [.5, -1, -.3], 1, 'room'); fist(P, -1, .02, .04, .02); fist(P, 1, .22);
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
      attend(P, f, t, dur, { loop: false, blink: [.12, .80] }); touch(P, 1, [x, 1.28, z], [N[0] * .3, .95, N[1] * .3], [N[0], 0, N[1]], [.8, -.75, -.35], w(t), 'room'); fist(P, 1, lerp(.10, .02, w(t))); fist(P, -1, .16);
    });
  }

  // ───── an arm for somebody, an arm in a grip ─────
  const ARMPOLE = [.35, -.40, -1], AID = [.255, level(S, man ? 1.10 : 1.08), .090, .35, -.10, .93, .80, -.60, -.36], GRIP = [.225, level(S, man ? 1.17 : 1.13), .045, .28, .10, .95, .95, 0, -.30]; // as high as the sleeve of whoever they hold
  const bend = (P, k) => { P.rot('spine', .020 * k, 0, -.030 * k); P.rot('chest', .015 * k, .05 * k, -.035 * k); P.move('lUpperArm', 0, -.014 * k, .004 * k); P.rot('neck', 0, 0, .020 * k); };
  const aid = (P, ph) => { lay(P, 1, AID, ARMPOLE); fist(P, 1, .32, .38, .25); touch(P, -1, [.070, AID[1] - .022 + .008 * Math.sin(TAU * ph), .266], [-.70, .10, .60], [-.35, .55, -.60], [.9, -.8, -.3], .72); fist(P, -1, .16); };
  { // Slowly, a hand under the other's sleeve, the free one ready in front; eyes on the face, then on the feet.
    const g = like(G, .60, 1.24, { arm: G.arm * .35, chest: G.chest * .4, strike: G.strike * .55, push: G.push * .70, lift: G.lift * .8, fling: G.fling * .5, lean: G.lean * .6 }), dur = g.dur * 2, f = glances([[0, .05, .06], [.14, .85, .16], [.40, .55, .52], [.58, .05, .08], [.82, .75, .12], [.95, .05, .06]], dur);
    out.support = walker(S, g, { n: 2, kl: 0, kr: .28, side: 1, hand: placeOf(S, 1, AID) }, (ph, P) => { bend(P, 1); attend(P, f, ph, dur, { blink: [.15, .59], turn: .78 }); aid(P, ph * 2); });
  }
  { // The same, standing.
    const dur = 5.4, f = glances([[0, .80, .14], [.36, .55, .46], [.56, .80, .14]], dur); out.supportStand = clip(S, { dur, fps: 13, side: 1, hand: placeOf(S, 1, AID) }, (ph, P) => { still(S, P, ph, { kl: 0, kr: .28 }); bend(P, 1); attend(P, f, ph, dur, { blink: [.37, .80], turn: .78 }); aid(P, ph); });
  }
  { // Somebody by the upper arm: his own shoulder goes low and hard, the other arm keeps the time.
    const g = like(G, .96, .98, { lean: G.lean + .015, chest: G.chest * .6, sling: G.sling * .6, arm: G.arm * .75, elbow: G.elbow + .12 }), dur = g.dur * 2, f = glances([[0, 0, .03], [.52, .62, .08], [.68, 0, .03]], dur);
    out.march = walker(S, g, { n: 2, kl: 0, side: 1, hand: placeOf(S, 1, GRIP) }, (ph, P) => { bend(P, .8); P.rot('chest', .02, 0, .012 * Math.sin(TAU * ph * 2)); attend(P, f, ph, dur, { blink: [.53], turn: .60 }); const r = [...GRIP]; r[1] += .010 * Math.sin(TAU * ph * 2); r[2] += .012 * Math.sin(TAU * ph * 2 + 1); lay(P, 1, r, [.30, -.60, -1]); fist(P, 1, .52, .50, .70); fist(P, -1, .45); });
    out.marchRight = mirrored(out.march, 2); // march: his left hand has them, they are on his left; marchRight: the other way round
  }

  // ───── aides ─────
  // The folder lies on the open left hand, its face to whoever is in front. It is as big and sits in the hand as the one in entrances.js.
  const PALM = [-.020, 1.130, .360, -.55, -.50, .67, 0, .80, .60], fold = new V3(PALM[3], PALM[4], PALM[5]).normalize(), sheet = new V3(PALM[6], PALM[7], PALM[8]); sheet.addScaledVector(fold, -sheet.dot(fold)).normalize(); const flat = (P) => fist(P, 1, .03, .04, .04), across = new V3().crossVectors(sheet, fold);
  const middle = new V3(PALM[0], PALM[1], PALM[2]).addScaledVector(fold, -.007).addScaledVector(sheet, .024).addScaledVector(across, .05), FINGER = new V3(.30, -.72, .62).normalize();
  const pointAt = (P, u, v, h, w) => { const T = middle.clone().addScaledVector(fold, u).addScaledVector(across, v).addScaledVector(sheet, .026 + h).addScaledVector(FINGER, -.100); touch(P, -1, [-T.x, T.y, T.z], [-FINGER.x, FINGER.y, FINGER.z], [-1, .20, -.20], [.9, -.6, -.5], w); };
  { // Up with it, two places on the page, a look at his face after each.
    const dur = 3.4, f = glances([[0, 0, 0], [.04, 0, .50], [.33, 0, -.03], [.43, 0, .52], [.59, 0, -.03], [.72, 0, .10]], dur, false), line = track([[.26, .070, -.045, .030], [.32, .060, -.030, 0], [.41, .055, .030, .004], [.46, .000, .000, .038], [.51, -.045, -.030, 0], [.60, -.050, .035, .004], [.66, -.02, .05, .05]]);
    out.showFolder = clip(S, { dur, fps: 20, once: true, touch: true, hit: .32, hand: placeOf(S, 1, PALM), starts: 'stand', ends: 'stand' }, (t, P) => {
      const l = ss(.02, .21, t) * ss(.98, .76, t), r = ss(.14, .29, t) * ss(.82, .63, t), nod = swell(.34, .37, .38, .42, t) + swell(.60, .64, .65, .70, t); still(S, P, t, { breaths: 1, kl: 1 - l, kr: 1 - r }); P.rot('spine', .050 * l, 0, 0); P.rot('chest', .045 * l, .03 * r, 0); attend(P, f, t, dur, { loop: false, blink: [.045, .44, .71] }); P.rot('head', .05 * nod, 0, 0);
      lay(P, 1, PALM, [.7, -1, -.1], l); const q = line(t); pointAt(P, q[0], q[1], q[2], r); fist(P, 1, lerp(.10, .03, l), lerp(.10, .04, l), lerp(.10, .04, l)); fingers(P, -1, 'point', .8 * r); // flat under the folder; one finger on the line
    });
  }
  { // The folder open on the left hand all the way, whoever it is for on their left; read out by the finger while both walk.
    const g = { ...fast, chest: fast.chest * .5, nod: fast.nod * .6 }, dur = g.dur * 2, f = glances([[0, .78, .02], [.20, .10, .50], [.44, .72, 0], [.60, 0, .04], [.78, .20, .46], [.92, .78, .02]], dur), line = track([[.18, .060, -.030, .030], [.25, .050, -.020, 0], [.36, .040, .030, .004], [.44, .030, .040, .040]]);
    out.showFolderWalk = walker(S, g, { n: 2, kl: 0, kr: .55, touch: true, side: 1, hand: placeOf(S, 1, PALM) }, (ph, P, w) => {
      P.rot('spine', .02, 0, 0); P.rot('chest', .02, .06, 0); attend(P, f, ph, dur, { blink: [.21, .61, .93], turn: .80 }); const r = swell(.12, .24, .37, .48, ph), q = line(ph); lay(P, 1, PALM, [.7, -1, -.1]); pointAt(P, q[0], q[1], q[2], r); flat(P); fingers(P, -1, 'point', .8 * r);
    });
  }
  { // Standing with something flat in the left hand, down at the side: a folder keeps out of the fingers.
    const dur = 7.6, f = glances([[0, 0, 0], [.16, -.30, .04], [.36, .06, .30], [.52, .34, .02], [.74, 0, 0]], dur); out.standFolder = clip(S, { dur, fps: 12, touch: false }, (ph, P) => { still(S, P, ph, { over: .4 * swell(.40, .54, .70, .86, ph) }); attend(P, f, ph, dur, { blink: [.17, .53, .88] }); flat(P); });
  }
  { // Palm up where the other lets go, 1.08 m above the floor for him and for her (phoneAway in entry-clips-a.js); the weight of it, one look at the glass, and down to the side with it.
    const dur = 2.8, grip = 1.476 - (S.shoulder - 1.08) / S.arm, f = glances([[0, 0, .04], [.03, 0, .52], [.40, -.06, .58], [.58, 0, -.02], [.74, 0, 0]], dur, false), way = track([[.26, .030, grip, .430, -.10, .12, 1, -.25, .95, .15], [.30, .030, grip, .430, -.10, .12, 1, -.25, .95, .15], [.36, .030, grip - .014, .420, -.10, .12, 1, -.25, .95, .15], [.52, .090, 1.215, .292, -.40, .42, .80, -.45, .65, -.62], [.62, .095, 1.210, .286, -.40, .42, .80, -.45, .65, -.62], [.80, .150, 1.08, .235, -.18, -.30, .92, -.85, .35, -.10]]);
    out.takePhone = clip(S, { dur, fps: 22, once: true, hit: .30, hand: placeOf(S, -1, [.030, grip, .430]), starts: 'stand', ends: 'stand' }, (t, P) => { const w = ss(.02, .24, t) * ss(.98, .70, t), go = swell(.04, .24, .32, .54, t), c = ss(.26, .33, t); still(S, P, t, { breaths: 1, kr: 1 - w }); P.rot('spine', .060 * go, 0, 0); P.rot('chest', .050 * go, .06 * go, 0); attend(P, f, t, dur, { loop: false, blink: [.34, .57] }); P.rot('head', .06 * swell(.56, .62, .64, .74, t), 0, 0); lay(P, -1, way(t), [.7, -1, -.25], w); fingers(P, -1, 'straight', .8 * w * (1 - c)); fingers(P, -1, 'slab', c * ss(1, .92, t)); });
    const d2 = 7.0, f2 = glances([[0, 0, 0], [.18, .30, .04], [.44, -.12, .34], [.58, 0, 0]], d2); out.standPhone = clip(S, { dur: d2, fps: 12 }, (ph, P) => { still(S, P, ph); attend(P, f2, ph, d2, { blink: [.19, .45, .84] }); fingers(P, -1, 'slab'); fist(P, 1, .14); }); // afterwards: it lies flat in the right hand, not through the fingers
  }
  { // Close behind somebody who does not turn round. The hands start again and again; the feet have to hurry.
    const g = like(G, 1.02, .90, { lean: G.lean + .055, nod: G.nod * 1.4, arm: 0, chest: G.chest * .6 }), dur = g.dur * 2, f = glances([[0, 0, 0], [.34, .05, .34], [.44, 0, -.03], [.80, -.06, .20], [.88, 0, 0]], dur), pole = [.7, -1, -.35];
    const R = ringTrack([[0, .190, 1.110, .290, -.20, .15, 1, -.30, .95, 0], [.13, .230, 1.225, .390, .10, .32, .95, -.20, .92, -.30], [.25, .220, 1.190, .375, .05, .22, 1, -.20, .95, -.20], [.42, .130, 1.080, .285, -.50, .20, .85, -.45, .80, -.20], [.56, .245, 1.215, .375, .25, .30, .92, -.10, .92, -.35], [.70, .215, 1.120, .330, .05, .10, 1, -.25, .95, -.10], [.86, .120, 1.160, .290, -.62, .35, .70, -.55, .70, -.40]]);
    const L = ringTrack([[.04, .150, 1.060, .270, -.35, .10, .93, -.40, .90, 0], [.28, .165, 1.090, .290, -.30, .15, .94, -.35, .92, 0], [.44, .245, 1.215, .385, .15, .30, .94, -.15, .92, -.30], [.58, .240, 1.170, .360, .15, .18, .97, -.20, .95, -.18], [.78, .160, 1.050, .275, -.35, .05, .93, -.45, .88, 0]]);
    const talk = (P, ph) => { lay(P, -1, R(ph), pole, 1, 'chest'); lay(P, 1, L(ph), pole, 1, 'chest'); fist(P, -1, .10 + .12 * Math.sin(TAU * ph * 2) ** 2, .14); fist(P, 1, .14 + .10 * Math.cos(TAU * ph * 2) ** 2, .18); };
    const urge = (P, ph) => { const a = swell(.06, .14, .24, .36, ph) + swell(.46, .56, .62, .74, ph); P.rot('spine', .030 * a, 0, 0); P.rot('chest', .030 * a, .05 * Math.sin(TAU * ph), 0); P.move('lUpperArm', 0, .008 * a, .004); P.move('rUpperArm', 0, .010 * a, .004); P.rot('head', -.03 * a, .045 * Math.sin(TAU * ph * 3) * swell(.50, .56, .70, .80, ph), .03 * a); };
    out.plead = walker(S, g, { n: 2, kl: 0, kr: 0, side: 1 }, (ph, P) => { urge(P, ph); attend(P, f, ph, dur, { blink: [.35, .81], turn: .80 }); talk(P, ph); });

    { // The same argument from one spot: twice round with the hands, weight going forward with each new reason.
      const d3 = dur * 2.2, f3 = glances([[0, 0, 0], [.16, .06, .32], [.24, 0, -.03], [.55, -.30, .10], [.62, 0, -.02], [.86, .10, .26], [.93, 0, 0]], d3), round = (ph) => (ph * 2) % 1;
      out.pleadStand = clip(S, { dur: d3, fps: 15, side: 1 }, (ph, P) => { still(S, P, ph, { over: .6 * swell(.30, .42, .60, .74, ph), kl: 0, kr: 0 }); urge(P, round(ph)); attend(P, f3, ph, d3, { blink: [.17, .56, .87], turn: .80 }); talk(P, round(ph)); });
    }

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
    out.struggle = walker(S, g, { n: 2, kl: 0, kr: 0, side: 1, touch: 'r', hold: placeOf(S, 1, [0, 1.450, -.120]) }, (ph, P) => {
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
    out.shovedAside = mover(S, { dur, fps: 24, way, hit: .02, side: 1, touch: 'l', list: [[a, .01, .20, [d * .32, -.05, y * .6], .040], [1 - a, .17, .37, [d * .44, -.12, y], .050], [a, .35, .54, end, .040], [1 - a, .54, .72, end, .028]], mood: (t) => { const k = swell(.03, .22, .30, .60, t), o = .85 * swell(0, .12, .28, .64, t), c = swell(.62, .74, .80, .97, t); return { sink: .038 * k * legs, x: d * .022 * k, kl: 1 - c, kr: 1 - o }; } }, (t, P) => {
      const k = swell(0, .10, .16, .40, t), b = swell(.26, .42, .48, .72, t), c = swell(.62, .74, .80, .97, t); P.rot('spine', .03 * k, d * .06 * k, -d * (.12 * k - .05 * b)); P.rot('chest', .02 * k, -d * .12 * k, -d * (.10 * k - .04 * b)); P.rot('neck', 0, 0, d * .08 * k); P.rot('head', 0, 0, d * .09 * k); attend(P, f, t, dur, { loop: false, blink: [.07, .31, .69] });
      touch(P, d, [lerp(.46, .54, k), 1.17, .14], [.85, -.20, .45], [.10, -.98, .10], [.4, -.6, -.9], .85 * swell(0, .12, .28, .64, t)); touch(P, -d, [.095, 1.180, .180], [-.55, -.60, .15], [-.10, 0, -1], [1, -.7, -.3], c); fist(P, d, .10 - .06 * k, .10); fist(P, -d, .10 + .42 * c); // and the jacket pulled straight
    });
  }
  return out;
}
const CLIPS = { man: clipsFor(HIM), woman: clipsFor(HER) };

/** Which clips say the same thing. Whoever tells a scene may take any of a row; the plain one always fits. */
export const VARIANTS = {
  walk: ['walk', 'walk2', 'walk3'], walkFast: ['walkFast', 'walkFast2'], run: ['run', 'run2'], stand: ['stand', 'stand2', 'stand3', 'loiter'], standGuard: ['standGuard', 'standGuard2'], lineUp: ['lineUp', 'lineUp2'], look: ['look', 'look2'], nod: ['nod', 'nod2'],
  fidget: ['cuffs', 'checkWatch', 'rollNeck', 'scratch', 'cough', 'shrug'], // once, from standing to standing: something to do while nobody asks anything of them
};

// ───────────────────────── clothes ─────────────────────────
// Plain, dark, worn. In a dim room they must still differ in outline and value: long coat, short jacket, light collar, bare head.
const fair = mix(PAL.skinB, PAL.cream, .20), rosy = mix(mix(PAL.skinB, PAL.cream, .12), PAL.rust, .08), light = mix(PAL.skinB, PAL.skinA, .5), golden = mix(PAL.skinB, PAL.ochre, .12), olive = mix(PAL.skinA, PAL.ochre, .16), tan = mix(PAL.skinA, PAL.umber, .18), brown = mix(PAL.skinA, PAL.umber, .46), deep = mix(PAL.skinA, PAL.umber, .66);
const black = mix(PAL.hairA, PAL.ink, .60), grey = mix(PAL.steel, PAL.bone, .30), chestnut = mix(PAL.hairB, PAL.umber, .45), sandy = mix(PAL.ochre, PAL.sand, .55), ginger = mix(PAL.rust, PAL.ochre, .35);
const charcoal = mix(PAL.slate, PAL.soot, .55), coal = mix(PAL.ink, PAL.slate, .22), night = mix(PAL.navy, PAL.ink, .42), graphite = mix(PAL.granite, PAL.slate, .55), leather = mix(PAL.ink, PAL.umber, .22), tobacco = mix(PAL.umber, PAL.sand, .22), moss = mix(PAL.bottle, PAL.umber, .45), stone = mix(PAL.granite, PAL.sand, .35), jeans = mix(PAL.denim, PAL.navy, .55), wine = mix(PAL.oxblood, PAL.umber, .30), pale = mix(PAL.bone, PAL.steel, .30);
/** A suit: the coat of people.js cut to the hip, trousers of the same cloth. */
const suit = (cloth, o = {}) => ({ cloth, lapel: mix(cloth, PAL.steel, .10), lining: PAL.soot, shirt: PAL.white, tie: PAL.ink, hem: .80, trousers: cloth, shoes: PAL.ink, ...o });
const zip = (cloth, hem, o = {}) => ({ cut: 'zip', cloth, trim: mix(cloth, PAL.ink, .30), lining: PAL.soot, hem, collar: 'stand', pockets: 'slant', trousers: PAL.soot, ...o });

// Everybody: [man or woman, look, how they are]. face.base = one of the FACES of anatomy.js, face.seed = everything small about it, face.age 0..1.
// How they are: size, gait, idle, habit. A broad neck and heavy hands belong to some of the guards, not to all; the others are quick, or old at it.
const ROLLS = { gait: 'walk2', habit: { walk: 'walk2', stand: 'loiter' } }, UPRIGHT = { gait: 'walk3', habit: { walk: 'walk3', standGuard: 'standGuard2' } }, SHUT = { habit: { walkFast: 'walkFast2', stand: 'stand2' } };
const WARDROBE = {
  guard: [
    ['man', suit(coal, { skin: PAL.skinA, hair: black, hairStyle: 'crop', limb: 1.05, neck: 1.12, hand: { width: 1.06, bone: .3 }, face: { base: 'square', seed: 401, age: .15, stubble: .14 } }), { size: 1.035, ...ROLLS }],
    ['man', suit(night, { tie: mix(PAL.navy, PAL.slate, .4), skin: deep, hair: black, hairStyle: 'bald', beard: .0050, bulk: .006, limb: 1.06, neck: 1.10, headK: .985, hand: { fat: 1.05, width: 1.05 }, face: { base: 'broad', seed: 412, age: .25 } }), { size: 1.05, ...UPRIGHT }],
    ['man', { cloth: charcoal, lapel: mix(charcoal, PAL.ink, .22), lining: PAL.ink, neckwear: 'roll', shirt: PAL.ink, hem: .640, trousers: PAL.soot, shoes: PAL.ink, skin: fair, hair: grey, hairStyle: 'crop', hand: { bone: .8, long: 1.04 }, face: { base: 'lean', seed: 423, age: .62, stubble: .10 } }, { size: 1.01, ...UPRIGHT }],
    ['woman', zip(night, .800, { collar: 'shirt', under: PAL.white, trousers: PAL.ink, trainers: PAL.ink, sole: PAL.soot, skin: olive, hair: black, hairStyle: 'pony', ears: true, limb: 1.04, neck: 1.05, face: { base: 'strong', seed: 434 } }), { size: 1.04, ...ROLLS }],
    ['man', suit(graphite, { neckwear: 'open', skin: olive, hair: black, hairAlt: PAL.hairA, face: { base: 'aquiline', seed: 445, age: .20, stubble: .22 } }), { size: .99, ...SHUT }],
    ['man', zip(mix(PAL.ink, PAL.navy, .25), .862, { bulk: .008, trousers: PAL.ink, shoes: PAL.ink, skin: brown, hair: black, hairStyle: 'crop', neck: 1.06, hand: { width: 1.04 }, face: { base: 'oval', seed: 456, stubble: .12, F: { lip: 1.2, noseW: 1.16 } } }), { size: 1.02 }],
    ['man', suit(mix(PAL.soot, PAL.umber, .30), { tie: wine, skin: light, hair: sandy, hairAlt: PAL.sand, belly: .012, limb: 1.03, neck: 1.08, face: { base: 'snub', seed: 467, age: .30, stubble: .08 } }), { size: 1.0, ...ROLLS }],
    ['woman', { cloth: coal, facing: mix(coal, PAL.steel, .10), belt: PAL.ink, lining: PAL.ink, roll: mix(PAL.slate, PAL.ink, .3), hem: .620, trousers: PAL.ink, boots: PAL.ink, skin: brown, hair: black, hairStyle: 'bun', ears: true, face: { base: 'hawk', seed: 478, age: .18, F: { lip: 1.3 } } }, { size: 1.05, ...UPRIGHT }],
    ['man', suit(mix(PAL.slate, PAL.navy, .30), { tie: PAL.soot, skin: golden, hair: black, hairStyle: 'part', hairAlt: PAL.slate, limb: .97, hand: { long: 1.05, bone: .3 }, face: { base: 'wide', seed: 489, age: .10 } }), { size: 1.0, ...SHUT }], // slight, and the quickest of them
  ],
  aide: [
    ['man', suit(stone, { tie: PAL.navy, trousers: charcoal, shoes: PAL.umber, skin: fair, hair: chestnut, hairAlt: PAL.hairB, glasses: 'clear', frames: PAL.ink, limb: .95, neck: .93, hand: { long: 1.06, fat: .93 }, face: { base: 'narrow', seed: 501, stubble: .05 } }), { size: .985, ...SHUT }],
    ['woman', { cloth: pale, facing: mix(pale, PAL.slate, .16), lining: PAL.slate, belt: mix(pale, PAL.ink, .45), roll: PAL.ink, hem: .640, trousers: PAL.soot, boots: PAL.ink, skin: golden, hair: black, glasses: 'clear', frames: PAL.soot, limb: .96, face: { base: 'soft', seed: 512 } }, { size: .98, gait: 'walk3', habit: { walk: 'walk3', stand: 'stand2' } }],
    ['man', suit(mix(PAL.navy, PAL.glassBlue, .35), { neckwear: 'open', shirt: mix(PAL.white, PAL.glassBlue, .16), skin: brown, hair: black, hairStyle: 'crop', beard: .0055, face: { base: 'gentle', seed: 523, age: .15, F: { lip: 1.2, noseW: 1.12 } } }), { size: 1.02, idle: 'stand3', habit: { stand: 'stand3' } }],
    ['woman', { cloth: moss, facing: mix(moss, PAL.cream, .10), lining: PAL.umber, belt: mix(moss, PAL.ink, .5), roll: PAL.bone, hem: .660, trousers: charcoal, boots: PAL.umber, skin: tan, hair: black, hairStyle: 'bun', ears: true, hand: { nails: PAL.oxblood }, face: { base: 'heart', seed: 534, age: .12, F: { lip: 1.25 } } }, { size: 1.01, ...UPRIGHT }],
    ['man', suit(charcoal, { neckwear: 'roll', shirt: mix(PAL.steel, PAL.bone, .4), skin: olive, hair: black, hairStyle: 'quiff', hairAlt: PAL.umber, headK: .985, hand: { long: 1.07 }, face: { base: 'long', seed: 545, age: .22, stubble: .18 } }), { size: 1.035, ...SHUT }],
    ['woman', zip(mix(PAL.slate, PAL.navy, .4), .800, { collar: 'shirt', under: PAL.cream, trousers: PAL.soot, trainers: PAL.ink, sole: PAL.soot, skin: rosy, hair: chestnut, hairStyle: 'bob', hairAlt: PAL.hairB, limb: 1.05, neck: 1.04, face: { base: 'round', seed: 556, age: .08 } }), { size: .965, habit: { stand: 'stand2' } }],
    ['man', suit(tobacco, { tie: PAL.bottle, trousers: PAL.soot, shoes: PAL.umber, belly: .020, skin: rosy, hair: grey, hairAlt: PAL.steel, hairStyle: 'thin', glasses: 'clear', frames: PAL.ochre, neck: 1.03, hand: { fat: 1.08, bone: .4 }, face: { base: 'gentle', seed: 567, age: .72 } }), { size: .96, habit: { stand: 'stand2' } }], // has done this for thirty years
  ],
  thug: [
    ['man', zip(leather, .872, { collar: 'hood', hoodCol: charcoal, under: charcoal, jeans: true, trousers: mix(PAL.soot, PAL.navy, .3), shoes: PAL.ink, bulk: .012, skin: olive, hair: black, hairStyle: 'crop', limb: 1.05, neck: 1.10, hand: { width: 1.05, bone: .5 }, face: { base: 'strong', seed: 601, age: .10, stubble: .34 } }), { size: 1.02, idle: 'loiter', ...ROLLS }],
    ['man', zip(tobacco, .800, { collar: 'shirt', collarCol: mix(tobacco, PAL.ink, .25), under: PAL.soot, pockets: 'cargo', bulk: .014, belly: .030, jeans: true, trousers: jeans, shoes: PAL.umber, skin: rosy, hair: sandy, hairStyle: 'bald', beard: .0110, moustache: true, beardCol: mix(PAL.rust, PAL.umber, .45), limb: 1.12, neck: 1.18, headK: 1.015, hand: { fat: 1.15, width: 1.10 }, face: { base: 'heavy', seed: 612, age: .35 } }), { size: 1.05, idle: 'stand3', gait: 'walk2', habit: { walk: 'walk2', stand: 'stand3' } }],
    ['man', zip(coal, .865, { bulk: .018, cinch: .014, quilt: .010, hat: 'beanie', hatCol: charcoal, hatTrim: mix(charcoal, PAL.ink, .3), jeans: true, trousers: PAL.soot, trainers: PAL.ink, sole: pale, skin: light, hair: chestnut, hairStyle: 'crop', face: { base: 'snub', seed: 623, stubble: .20 } }), { size: .98, idle: 'stand3', habit: { stand: 'stand3' } }],
    ['man', zip(mix(PAL.denim, PAL.ink, .38), .868, { collar: 'shirt', under: mix(PAL.oxblood, PAL.ink, .3), pockets: 'chest', zip: PAL.copper, bulk: .008, jeans: true, trousers: coal, shoes: PAL.umber, skin: tan, hair: mix(black, grey, .35), hairAlt: PAL.steel, moustache: true, limb: .97, hand: { bone: 1, long: 1.03 }, face: { base: 'lean', seed: 634, age: .58, stubble: .30 } }), { size: 1.0, idle: 'loiter', habit: { stand: 'loiter' } }],
    ['man', zip(moss, .725, { bulk: .012, box: .014, pockets: 'cargo', collarCol: mix(moss, PAL.ink, .3), jeans: true, trousers: mix(PAL.slate, PAL.umber, .45), shoes: PAL.ink, skin: PAL.skinA, hair: PAL.hairA, hairStyle: 'crop', limb: 1.04, neck: 1.08, hand: { width: 1.06 }, face: { base: 'broad', seed: 645, age: .28, stubble: .26 } }), { size: 1.01, idle: 'stand2', ...ROLLS }],
    ['woman', zip(leather, .826, { box: .016, collar: 'shirt', under: PAL.soot, trousers: jeans, boots: PAL.ink, skin: light, hair: black, hairStyle: 'pony', ears: true, hand: { nails: PAL.ink }, face: { base: 'square', seed: 656, age: .12 } }), { size: 1.03, idle: 'loiter', ...ROLLS }],
    ['man', zip(mix(PAL.steel, PAL.ink, .55), .868, { band: PAL.ink, collar: 'rib', cinch: .014, bulk: .010, jeans: true, trousers: jeans, trainers: PAL.bone, skin: fair, hair: ginger, hairStyle: 'crop', limb: .95, neck: .96, headK: .985, hand: { long: 1.05, bone: .6 }, face: { base: 'hawk', seed: 667, stubble: .10, browCol: mix(ginger, PAL.umber, .25) } }), { size: 1.04, idle: 'stand2', gait: 'walk3', habit: { walk: 'walk3' } }], // all wire
  ],
  driver: [
    ['man', { cloth: night, lapel: mix(night, PAL.ink, .30), lining: PAL.soot, shirt: PAL.cream, tie: PAL.ink, bulk: .008, belly: .024, hem: .560, trousers: PAL.soot, shoes: PAL.ink, hat: 'flat', hatCol: charcoal, skin: light, hair: grey, hairStyle: 'crop', moustache: true, beardCol: grey, limb: 1.05, neck: 1.10, hand: { fat: 1.12, width: 1.05 }, face: { base: 'heavy', seed: 701, age: .60, stubble: .08 } }, { size: .97, gait: 'walk2', habit: { walk: 'walk2', stand: 'stand2' } }],
    ['man', suit(mix(PAL.slate, PAL.umber, .25), { neckwear: 'roll', shirt: coal, skin: brown, hair: mix(black, grey, .45), hairStyle: 'crop', hand: { bone: .6 }, face: { base: 'aquiline', seed: 712, age: .48, stubble: .10, F: { noseW: 1.18 } } }), { size: 1.01, idle: 'stand3', habit: { stand: 'stand3' } }],
    ['woman', { cloth: night, facing: mix(night, PAL.steel, .10), lining: PAL.ink, belt: mix(night, PAL.ink, .5), roll: PAL.cream, hem: .600, trousers: PAL.ink, boots: PAL.ink, skin: fair, hair: sandy, hairStyle: 'bun', hairAlt: PAL.sand, ears: true, face: { base: 'long', seed: 723, age: .38, browCol: mix(sandy, PAL.umber, .45) } }, { size: 1.03, ...UPRIGHT }],
    ['man', zip(mix(PAL.umber, PAL.ink, .45), .760, { collar: 'shirt', collarCol: mix(PAL.umber, PAL.ink, .65), under: PAL.cream, belly: .014, trousers: charcoal, shoes: PAL.umber, skin: tan, hair: black, hairStyle: 'part', hairAlt: PAL.umber, moustache: true, neck: 1.04, face: { base: 'round', seed: 734, age: .25, stubble: .16 } }), { size: .975, habit: { stand: 'stand2' } }],
  ],
  helper: [
    ['man', zip(mix(PAL.slate, PAL.bottle, .35), .862, { collar: 'shirt', under: PAL.bone, jeans: true, trousers: charcoal, shoes: PAL.umber, skin: tan, hair: black, limb: .97, neck: .97, face: { base: 'soft', seed: 801, age: .08, stubble: .14 } }), { size: .99, idle: 'stand2' }],
    ['woman', { cloth: stone, facing: mix(stone, PAL.cream, .12), lining: PAL.slate, belt: mix(stone, PAL.umber, .45), roll: PAL.bottle, hem: .580, trousers: PAL.soot, boots: PAL.umber, skin: PAL.skinB, hair: mix(grey, PAL.hairB, .3), hairStyle: 'bun', ears: true, limb: 1.04, hand: { bone: .6, fat: 1.04 }, face: { base: 'gentle', seed: 812, age: .66, browCol: mix(grey, PAL.umber, .4) } }, { size: .97, idle: 'stand2', gait: 'walk3', habit: { walk: 'walk3', stand: 'stand2' } }],
    ['man', { cloth: tobacco, lapel: mix(tobacco, PAL.ink, .16), lining: PAL.umber, neckwear: 'roll', shirt: mix(PAL.oxblood, PAL.umber, .5), hem: .660, trousers: PAL.soot, shoes: PAL.umber, skin: deep, hair: mix(black, grey, .30), hairStyle: 'crop', beard: .0050, limb: 1.05, neck: 1.08, hand: { width: 1.05, fat: 1.06 }, face: { base: 'broad', seed: 823, age: .45 } }, { size: 1.03, idle: 'stand3', habit: { stand: 'stand3' } }],
    ['woman', zip(mix(PAL.denim, PAL.slate, .45), .800, { box: .018, collar: 'hood', hoodCol: mix(PAL.denim, PAL.slate, .45), under: PAL.bone, trousers: PAL.soot, trainers: PAL.bone, skin: brown, hair: black, hairStyle: 'curls', ears: true, face: { base: 'oval', seed: 834, F: { lip: 1.35 } } }), { size: 1.0, idle: 'loiter', habit: { stand: 'stand2' } }],
    ['woman', zip(mix(PAL.rust, PAL.umber, .45), .740, { box: .022, collar: 'stand', pockets: 'cargo', trousers: jeans, boots: PAL.umber, skin: golden, hair: black, hairStyle: 'bob', hairAlt: PAL.umber, limb: .98, face: { base: 'wide', seed: 845, age: .20 } }), { size: .96, idle: 'stand2', habit: { stand: 'stand2' } }],
  ],
  captive: [ // men only: the hand in his collar is that of the client who brings him, and it is at a man's height
    ['man', suit(mix(stone, PAL.umber, .20), { neckwear: 'open', shirt: PAL.cream, trousers: mix(PAL.umber, PAL.soot, .5), shoes: PAL.umber, skin: fair, hair: chestnut, hairStyle: 'curls', limb: .95, neck: .94, hand: { long: 1.04, fat: .95 }, face: { base: 'narrow', seed: 901, age: .28, stubble: .24 } }), { size: .985 }],
    ['man', zip(wine, .868, { band: mix(wine, PAL.ink, .40), collar: 'rib', cinch: .010, jeans: true, trousers: jeans, trainers: PAL.bone, skin: tan, hair: black, hairStyle: 'fringe', hairAlt: PAL.umber, face: { base: 'lean', seed: 912, age: .18, stubble: .30 } }), { size: 1.0 }],
    ['man', zip(mix(PAL.steel, PAL.slate, .35), .840, { collar: 'hood', hoodCol: mix(PAL.steel, PAL.slate, .55), under: PAL.white, jeans: true, trousers: PAL.soot, trainers: PAL.soot, sole: PAL.bone, skin: brown, hair: black, hairStyle: 'crop', limb: .96, face: { base: 'soft', seed: 923, stubble: .12, F: { lip: 1.2 } } }), { size: .99 }],
    ['man', suit(mix(PAL.denim, PAL.slate, .5), { neckwear: 'open', shirt: pale, belly: .024, shoes: PAL.ink, skin: rosy, hair: grey, hairAlt: PAL.steel, hairStyle: 'thin', limb: 1.04, neck: 1.08, hand: { fat: 1.10, bone: .3 }, face: { base: 'round', seed: 934, age: .70, stubble: .14 } }), { size: .98 }],
  ],
};

const person = (kind, [sex, look, { size = 1, gait = 'walk', idle = 'stand', habit = {} } = {}]) => { const S = sex === 'man' ? HIM : HER; return { kind, sex, size, gait, idle, habit, bones: S.bones, clips: CLIPS[sex], stride: CLIPS[sex].walk.stride / 2, body: .28, build: (lod = 0) => S.make(lod ? 1 : 0, look) }; };
export const ESCORTS = Object.fromEntries(Object.entries(WARDROBE).map(([kind, list]) => { const looks = list.map((l) => person(kind, l)); looks[0].looks = looks; return [kind, looks[0]]; }));
