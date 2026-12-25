// CITY HAPPENINGS. Small scenes that break out in the street, play, and dissolve back into the crowd.
// Which scene, where, who, and how it ends all follow from the shared clock and the seed, so a party sees the same thing.
//
//   new Happenings({ ctx, seed, walkers })   after the city is built (it feels its way round ctx.collide) and before new Crowd() is fine too
//   update(t, dt, camera)                    once a frame, before crowd.draw
//   actors(t, push)                          push(walker) for everyone in a running scene; they have person and at(t, out) like any walker
//   danger(t) -> [{ id, type, kind, x, z, r, level, how, left }]   what can touch a player right now
//        kind 'hurt'     standing within r can injure          how: 'gun' 'fire' 'fall' 'crash' 'fists'
//             'abduct'   people within r can take someone      how: 'car'
//             'distract' draws eyes, hides a target            how: 'show' 'row' 'dark' 'scare'
//             'free'     could spill over and open a parked van within r
//        level 0..1, left = seconds it still lasts; also hurt (0..1 damage), free, abduct as plain flags for brain.js. The array and its objects are reused; read, do not keep.
//   trigger(type, x, z, t, seed) -> { id, type, x, z, start } | null    start one now, at the nearest fitting spot. type null = any
//   onShot(x, z, t)                          everyone reacts outward from the shot, scene people included
//   TYPES                                    every scene name
import * as THREE from 'three';
import { PAL, GLSL_COMMON, U, LEAN } from '../style.js';
import { Builder, mix, ring, rng } from '../kit.js';
import { AVE, BUILDINGS, CURB, CYCLE, KERB_STRIPS, LANES, STREETS, TKTS, crossZ, eastLine, groundY, westLine } from '../layout.js';
import { SUBWAYS, footCrossings } from '../city/ground.js';
import { FURNITURE } from '../city/props.js';
import { PEOPLE } from '../people.js';
import { PHONE_CLIPS, dice, fallen, holding, kin, walkGrid } from '../paths.js';
import { ITEMS } from '../items.js';
import { DELIVERIES } from '../city/deliveries.js';

const PI = Math.PI, TAU = PI * 2, H = PI / 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), lerp = (a, b, k) => a + (b - a) * k;
const ss = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const frac = (x) => x - Math.floor(x), mod = (a, n) => ((a % n) + n) % n;

// ═════════════════════════════════════════════ BODY LANGUAGE ═════════════════════════════════════════════
// Clips only these scenes need. Legs come from the clips people already have; the arms and back are played over them.
// Joint signs as in people.js: a hanging limb swings forward with -x, knees bend with +x.

const ARMS = /^[lr](Upper|Fore|Hand)/, RIGHT = /^r(Upper|Fore|Hand)/;
const mask = (P, re) => ({ rot(n, x = 0, y = 0, z = 0) { if (!re.test(n)) P.rot(n, x, y, z); }, move(n, x = 0, y = 0, z = 0) { if (!re.test(n)) P.move(n, x, y, z); } });
/** One arm. s = 1 left, -1 right. upper [forward -, out +, swing out +], fore [bend -, inward +, tilt out +], hand [x, y, z]. */
const arm = (P, s, u, f, h = [0, 0, 0]) => { const p = s > 0 ? 'l' : 'r'; P.rot(p + 'UpperArm', u[0], s * (u[2] || 0), s * u[1]); P.rot(p + 'ForeArm', f[0], -s * (f[1] || 0), s * (f[2] || 0)); P.rot(p + 'Hand', h[0], h[1], s * h[2]); };

function sceneClips(person) {
  const own = person.clips; if (own.h_strum) return;
  const pos = Object.fromEntries(person.bones.map((b) => [b.name, b.pos])), hip = pos.lThigh[1], knee = pos.lShin[1], ank = pos.lFoot[1], A = hip - knee, B = knee - ank;
  const under = (name, ph, P, re = ARMS) => { const c = person.clips[name] || person.clips.stand; c.pose(c.once ? 1 : frac(ph), mask(P, re)); };
  const still = (ph, P, re) => under('stand', .1 * Math.sin(TAU * ph), P, re); // a small living sway that closes on itself
  const step = (ph, P, re) => under('walk', ph, P, re);
  /** Both feet flat, hips at height h, back metres behind the ankles. */
  const squat = (P, h, back) => {
    const dy = ank - h, L = Math.min(Math.hypot(dy, back), (A + B) * .999), k = PI - Math.acos(clamp((A * A + B * B - L * L) / (2 * A * B), -1, 1));
    let t = Math.atan2(back, dy) - Math.atan2(-B * Math.sin(k), -A - B * Math.cos(k)); t = Math.atan2(Math.sin(t), Math.cos(t));
    P.move('root', 0, h - hip, -back);
    for (const s of ['l', 'r']) { P.rot(s + 'Thigh', t, 0, 0); P.rot(s + 'Shin', k, 0, 0); P.rot(s + 'Foot', -(t + k), 0, 0); }
    for (const s of ['L', 'R']) { P.rot('coatF' + s, t * .85, 0, 0); P.rot('coat' + s, t * .4, 0, 0); P.rot('coatB' + s, .25, 0, 0); }
  };
  const walkDur = own.walk.dur, sin = Math.sin, cos = Math.cos;
  const add = (name, frames, dur, pose, once = false) => { own['h_' + name] = { frames, dur, pose, once }; if (/_walk$/.test(name)) own['h_' + name].stride = own.walk.stride || person.stride; };

  add('strum', 24, 1.9, (ph, P) => {
    const w = TAU * ph; still(ph, P); P.rot('spine', .03, 0, .02 * sin(w)); P.rot('head', .10 + .05 * cos(w * 2), .10 * sin(w), .05 * sin(w));
    arm(P, 1, [-.32, .42, .2], [-1.62, -.35], [-.1, 0, 0]); arm(P, -1, [.06, .30], [-1.28 + .17 * sin(w * 4), .78], [.1 + .12 * cos(w * 4), 0, 0]);
  });
  /** On something .42 m high that stands at the origin; wide = knees apart round a drum. */
  const chair = (P, wide = 0) => { squat(P, .52, .40); P.move('root', 0, 0, .40); P.rot('lThigh', 0, .08 + wide, 0); P.rot('rThigh', 0, -.08 - wide, 0); };
  add('seat', 32, 6.4, (ph, P) => { const w = TAU * ph, b = sin(w * 2); chair(P); P.rot('spine', .10 + .012 * b, .03 * sin(w), 0); P.rot('neck', .02, .06 * sin(w), 0); P.rot('head', -.02, .13 * sin(w), .02 * b); for (const q of [1, -1]) arm(P, q, [-.52 - .01 * b, .07], [-.50, .14], [-.1, 0, 0]); });
  add('drum', 24, 1.2, (ph, P) => {
    const w = TAU * ph, l = Math.max(0, sin(w * 2)) ** 2, r = Math.max(0, sin(w * 2 + PI)) ** 2; chair(P, .46);
    P.rot('spine', .14, .05 * sin(w * 2), 0); P.rot('head', .08 * cos(w * 4), .14 * sin(w), 0);
    arm(P, 1, [-.28 - .12 * l, .20], [-.95 - .5 * l, .15], [-.2 * l, 0, 0]); arm(P, -1, [-.28 - .12 * r, .20], [-.95 - .5 * r, .15], [-.2 * r, 0, 0]);
  });
  for (const [name, legs, dur] of [['', still, 3.2], ['_walk', step, walkDur]]) {
    const n = name ? 24 : 16;
    add('carry' + name, n, dur, (ph, P) => { legs(ph, P); P.rot('spine', -.05, 0, 0); for (const s of [1, -1]) arm(P, s, [-.38, .08], [-1.12, .12]); });
    add('sign' + name, n, dur, (ph, P) => { const w = TAU * ph; legs(ph, P, RIGHT); arm(P, -1, [-1.0 + .05 * sin(w), .20], [-1.35 + .08 * cos(w), .12], [.2, 0, 0]); });
    add('hold' + name, n, dur, (ph, P) => { legs(ph, P, RIGHT); arm(P, -1, [-.52, .10], [-1.72, .20], [.1, 0, 0]); });
    add('horn' + name, n, dur, (ph, P) => { const w = TAU * ph; legs(ph, P); P.rot('spine', -.05, .06 * sin(w), 0); P.rot('head', -.05, 0, 0); arm(P, 1, [-1.05, .24], [-1.62, .52]); arm(P, -1, [-1.12, .28], [-1.58, .50]); });
    add('bass' + name, n, dur, (ph, P) => { const w = TAU * ph, l = .5 + .5 * sin(w), r = 1 - l; legs(ph, P); P.rot('spine', -.09, 0, 0); arm(P, 1, [-.30, .55 + .16 * l], [-1.22, .55 - .45 * l]); arm(P, -1, [-.30, .55 + .16 * r], [-1.22, .55 - .45 * r]); });
    add('cuffs' + name, n, dur, (ph, P) => { legs(ph, P); P.rot('head', .22, 0, 0); P.rot('spine', .05, 0, 0); for (const s of [1, -1]) arm(P, s, [.50, .16], [-.10, 0, -.62]); });
  }
  add('push_walk', 24, walkDur, (ph, P) => { step(ph, P); P.rot('spine', .13, 0, 0); P.rot('head', -.08, 0, 0); for (const s of [1, -1]) arm(P, s, [-.62, .06], [-.62, .04], [-.25, 0, 0]); });
  add('stagger_walk', 24, walkDur * 1.25, (ph, P) => { const w = TAU * ph; step(ph, P); P.rot('spine', .10, .05 * sin(w), .13 * sin(w - .5)); P.rot('chest', .05, 0, .05 * sin(w - .9)); P.rot('head', .16, .1 * cos(w), -.12 * sin(w - .7)); arm(P, 1, [-.12 + .2 * cos(w), .34], [-.55, 0]); arm(P, -1, [-.05 - .2 * cos(w), .42], [-.35, 0]); });
  add('wave', 20, 1.15, (ph, P) => { const w = TAU * ph; still(ph, P, RIGHT); P.rot('spine', -.03, 0, .05); arm(P, -1, [-2.62, .30], [-.42, 0, .12 + .42 * sin(w)], [0, 0, .2 * sin(w - .5)]); });
  add('clap', 20, 1.0, (ph, P) => { const w = TAU * ph, o = .16 + .16 * cos(w * 2); still(ph, P); P.rot('head', .03 * cos(w * 2), .05 * sin(w), .03); for (const s of [1, -1]) arm(P, s, [-.72, .02], [-1.15, .70 - o * 1.5], [0, 0, 0]); });
  add('kneel', 24, 4.2, (ph, P) => {
    const b = sin(TAU * ph); P.move('root', 0, .065 - knee, 0); P.rot('lThigh', -1.50, 0, .05); P.rot('lShin', 1.50, 0, 0); P.rot('rThigh', .05, 0, -.04); P.rot('rShin', 1.50, 0, 0); P.rot('rFoot', .95, 0, 0); P.rot('rToe', -.6, 0, 0);
    P.rot('coatFL', -1.25, 0, 0); P.rot('coatL', -.55, 0, .12); P.rot('coatFR', -.35, 0, 0); P.rot('coatBR', .55, 0, 0); P.rot('coatBL', .20, 0, 0); P.rot('coatR', .15, 0, -.06);
    P.rot('spine', .04 + .012 * b, 0, 0); P.rot('neck', -.12, 0, 0); P.rot('head', -.24 + .02 * b, 0, .02 * b); arm(P, -1, [-.92 - .02 * b, .02], [-.72, .30], [-.2, 0, 0]); arm(P, 1, [-.88, .04], [-.78, .34], [-.2, 0, 0]);
  });
  add('lace', 28, 2.4, (ph, P) => { // down on one knee, both hands at a small shoe
    const w = TAU * ph, b = sin(w * 2); own.h_kneel.pose(.1 * sin(w), mask(P, ARMS)); P.rot('spine', .34 + .02 * b, 0, 0); P.rot('chest', .16, 0, 0); P.rot('head', .30, .08 * sin(w), 0);
    arm(P, 1, [-1.02 + .05 * b, .06], [-.30 - .10 * b, .24], [-.15, 0, .15 * b]); arm(P, -1, [-1.02 - .05 * b, .06], [-.30 + .10 * b, .24], [-.15, 0, .15 * b]);
  });
  add('give', 24, 1.7, (k, P) => { const o = ss(.04, .34, k) * ss(.98, .70, k); still(0, P, RIGHT); P.rot('spine', .07 * o, .06 * o, 0); P.rot('head', .06 * o, 0, .05 * o); arm(P, -1, [-.05 - .88 * o, .08], [-.18 - .42 * o, .10 * o], [-.12 * o, 0, 0]); }, true);
  // Arm in arm: one offers the left elbow, the other holds on to it with the right hand and takes small steps.
  add('elbow_walk', 24, walkDur * 1.15, (ph, P) => { step(ph, P, /^l(Upper|Fore|Hand)/); P.rot('head', .04, .30, .05); arm(P, 1, [-.10, .20], [-1.42, .62], [0, 0, 0]); });
  add('holdon_walk', 24, walkDur * 1.15, (ph, P) => { const w = TAU * ph; step(ph, P, RIGHT); P.rot('spine', .13, 0, -.03); P.rot('head', .06, -.16 + .05 * sin(w), 0); arm(P, -1, [-.34, .36], [-1.02, -.22], [-.1, 0, 0]); });
  add('stamp', 16, .8, (k, P) => { const o = ss(.05, .35, k) * ss(.95, .55, k); still(0, P); P.rot('rThigh', -.62 * o, 0, 0); P.rot('rShin', .55 * o, 0, 0); P.rot('rFoot', -.10 * o, 0, 0); P.rot('spine', .10 * o, 0, 0); P.rot('head', .22 * o, 0, 0); }, true);
  add('pick', 24, 2.1, (ph, P) => { const w = TAU * ph, l = .5 + .5 * sin(w), r = 1 - l; squat(P, .47, .16); P.rot('spine', .42, .10 * sin(w), 0); P.rot('chest', .16, 0, 0); P.rot('head', -.05, .16 * sin(w), 0); arm(P, 1, [-.66 - .30 * l, .14 + .22 * l], [-.30 - .42 * r, .10]); arm(P, -1, [-.66 - .30 * r, .14 + .22 * r], [-.30 - .42 * l, .10]); });
  add('preach', 32, 5.4, (ph, P) => { const w = TAU * ph, a = .5 + .5 * sin(w), b = .5 + .5 * sin(w * 2 + 1); still(ph, P); P.rot('spine', -.04 + .10 * b, .14 * sin(w), 0); P.rot('head', -.06, .22 * sin(w - .4), .04 * sin(w * 3)); arm(P, 1, [-.55 - .9 * a, .30 + .25 * a], [-1.35 + .75 * a, -.15], [-.2, 0, 0]); arm(P, -1, [-.75 - .35 * b, .18], [-1.45 + .35 * b, .15], [-.1, 0, 0]); });
  add('statue', 48, 16, (ph, P) => { // three held attitudes with slow clockwork moves between
    const k = ph * 3, i = Math.floor(k) % 3, m = ss(.86, 1, k - Math.floor(k)), S = [[[-2.35, .25], [-.35, .1], [-.10, .45], [-.9, .6], .3], [[-1.05, .15], [-1.35, .5], [-1.05, .15], [-1.35, .5], -.05], [[-.15, 1.15], [-.35, -.2], [-1.45, .1], [-.15, 0], -.45]], a = S[i], b = S[(i + 1) % 3], q = (j) => a[j].map((v, n) => lerp(v, b[j][n], m));
    still(0, P); P.rot('head', -.05, lerp(a[4], b[4], m), 0); P.rot('spine', -.03, lerp(a[4], b[4], m) * .4, 0); arm(P, 1, q(0), q(1)); arm(P, -1, q(2), q(3));
  });
  add('wipe', 28, 3.0, (ph, P) => { const w = TAU * ph; still(ph, P); P.rot('spine', -.05, .10 * sin(w), .05 * sin(w)); P.rot('head', -.30, .12 * sin(w), 0); arm(P, -1, [-2.05 - .32 * cos(w * 2), .12 + .34 * sin(w)], [-.62 + .28 * cos(w * 2), .1], [-.2, 0, .25 * sin(w)]); arm(P, 1, [.12, .50], [-1.35, 1.0], [0, 0, 0]); });
  add('hug', 20, 3.0, (ph, P) => { const w = TAU * ph; still(ph, P); P.rot('spine', .10, 0, .05 * sin(w)); P.rot('head', .16, .25, .12); arm(P, 1, [-1.18, .20], [-.95, 1.05]); arm(P, -1, [-1.02, .24], [-1.05, 1.05]); });
  add('skate', 24, 3.4, (ph, P) => { const w = TAU * ph, b = sin(w); squat(P, hip - .15 - .03 * cos(w * 2), .03); P.rot('root', 0, 1.18, 0); P.rot('spine', .20, -.30, .08 * b); P.rot('chest', .08, -.30, .05 * b); P.rot('neck', 0, -.25, 0); P.rot('head', -.15, -.30, -.05 * b); arm(P, 1, [-.35, .62 + .10 * b], [-.45, .1]); arm(P, -1, [.20, .72 - .12 * b], [-.55, .1]); });
  add('deal', 24, 1.6, (ph, P) => { const w = TAU * ph; still(ph, P); P.rot('spine', .26, .05 * sin(w), 0); P.rot('head', .10, .16 * sin(w * .5 * 2), 0); arm(P, 1, [-.62, .16 + .16 * sin(w)], [-.80, .35 + .35 * cos(w)], [-.2, 0, 0]); arm(P, -1, [-.62, .16 - .16 * sin(w)], [-.80, .35 - .35 * cos(w)], [-.2, 0, 0]); });
  add('shove', 20, .75, (k, P) => { const o = ss(.18, .42, k) * ss(1, .62, k), g = ss(0, .18, k) * ss(1, .7, k); still(0, P); P.rot('spine', .04 + .20 * o, 0, 0); P.rot('head', -.1 * o, 0, 0); for (const s of [1, -1]) arm(P, s, [-.10 - .45 * g - .85 * o, .08], [-.20 - 1.35 * g + 1.25 * o, .10], [-.6 * o, 0, 0]); }, true);
  add('spin', 24, .92, (ph, P) => { P.move('root', 0, .24 - hip, 0); P.rot('root', -1.42, TAU * ph, 0); P.rot('spine', .30, 0, 0); P.rot('neck', .35, 0, 0); P.rot('head', .30, 0, 0); P.rot('lThigh', -.75, 0, .62); P.rot('rThigh', -1.15, 0, -.50); P.rot('lShin', .30, 0, 0); P.rot('rShin', .95, 0, 0); for (const s of ['L', 'R']) P.rot('coatF' + s, -.55, 0, 0); for (const s of [1, -1]) arm(P, s, [-.55, .55], [-1.5, .6]); });
  add('loud', 20, 2.6, (ph, P) => { const w = TAU * ph; still(ph, P); P.rot('spine', .04 + .05 * sin(w), .10 * sin(w), 0); arm(P, -1, [-1.15, .42], [-1.78, .42], [.1, 0, 0]); arm(P, 1, [-.55 - .5 * Math.max(0, sin(w)), .35], [-1.1, -.1], [-.1, 0, 0]); });
  add('juggle', 24, 1.05, (ph, P) => { const w = TAU * ph; still(ph, P); P.rot('head', -.22, .04 * sin(w), 0); arm(P, 1, [-.18, .14], [-1.38 - .24 * Math.max(0, sin(w)), .10]); arm(P, -1, [-.18, .14], [-1.38 - .24 * Math.max(0, -sin(w)), .10]); });
  add('bow', 28, 2.2, (k, P) => { const o = ss(.05, .40, k) * ss(.98, .58, k); still(0, P); P.rot('spine', .75 * o, 0, 0); P.rot('chest', .20 * o, 0, 0); P.rot('head', .18 * o, 0, 0); arm(P, 1, [-.05 + .45 * o, .30 + .45 * o], [-.35, .2]); arm(P, -1, [-.45 * o, .10], [-.2 - 1.2 * o, 1.0 * o]); }, true);
  add('wring', 24, 2.4, (ph, P) => { const w = TAU * ph; still(ph, P); P.rot('head', .10, .42 * sin(w), 0); P.rot('spine', .05, .16 * sin(w - .4), 0); for (const s of [1, -1]) arm(P, s, [-.42, .04], [-1.45 + .06 * sin(w * 3), .62], [.2, 0, .1 * sin(w * 3) * s]); });
  // Contact that is meant: here the arms are not pushed away from the own body or from each other (see body.js).
  for (const n of ['strum', 'horn', 'horn_walk', 'cuffs', 'cuffs_walk', 'clap', 'hug', 'wring', 'seat', 'loud']) own['h_' + n].touch = true; own.h_wipe.touch = 'l'; own.h_bow.touch = 'r'; own.h_elbow_walk.touch = 'l'; own.h_holdon_walk.touch = 'r';
}
for (const id of ['man', 'woman']) if (PEOPLE[id]) sceneClips(PEOPLE[id]);
/** Same as above for people added later with clips of their own. Safe to call again; must come before new Crowd(). */
export function registerSceneClips(people = PEOPLE) { for (const p of Object.values(people)) if (p.clips && p.bones.some((b) => b.name === 'coatFL') && p.clips.walk && p.clips.stand) sceneClips(p); }

// ---------------------------------------------------------------- where a hand is, at any moment of any clip
const BONES = ['rHand', 'lHand', 'head', 'chest', 'root'], tables = new Map();
function table(K, clip) {
  let t = tables.get(K.clips); if (!t) tables.set(K.clips, t = {}); if (t[clip]) return t[clip];
  const B = K.bones, c = K.clips[clip], idx = Object.fromEntries(B.map((b, i) => [b.name, i])), W = B.map(() => new THREE.Matrix4()), L = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), out = new Float32Array(c.frames * BONES.length * 12);
  for (let f = 0; f < c.frames; f++) {
    const rot = B.map(() => [0, 0, 0]), mov = B.map(() => [0, 0, 0]);
    c.pose(c.once ? f / (c.frames - 1) : f / c.frames, { rot(n, x = 0, y = 0, z = 0) { const r = rot[idx[n]]; r[0] += x; r[1] += y; r[2] += z; }, move(n, x = 0, y = 0, z = 0) { const m = mov[idx[n]]; m[0] += x; m[1] += y; m[2] += z; } });
    B.forEach((b, i) => { const p = b.parent == null ? -1 : idx[b.parent], o = p < 0 ? [0, 0, 0] : B[p].pos; v.set(b.pos[0] - o[0] + mov[i][0], b.pos[1] - o[1] + mov[i][1], b.pos[2] - o[2] + mov[i][2]); L.compose(v, q.setFromEuler(e.set(rot[i][0], rot[i][1], rot[i][2], 'YXZ')), one); if (p < 0) W[i].copy(L); else W[i].multiplyMatrices(W[p], L); });
    BONES.forEach((n, j) => { const m = W[idx[n]].elements, at = (f * BONES.length + j) * 12; for (let k = 0; k < 4; k++) for (let r = 0; r < 3; r++) out[at + k * 3 + r] = m[k * 4 + r]; });
  }
  return (t[clip] = out);
}
const _a = new Float32Array(12), _b = new Float32Array(12), _W = new THREE.Matrix4(), _S = new THREE.Vector3();
function readBone(K, clip, ph, j, out) {
  const c = K.clips[clip], T = table(K, clip); let f, k, n;
  if (c.once) { f = clamp(ph) * (c.frames - 1); k = Math.min(c.frames - 2, Math.floor(f)); n = k + 1; } else { f = frac(ph) * c.frames; k = Math.floor(f) % c.frames; n = (k + 1) % c.frames; }
  const w = f - k, a = (k * BONES.length + j) * 12, b = (n * BONES.length + j) * 12; for (let i = 0; i < 12; i++) out[i] = T[a + i] + (T[b + i] - T[a + i]) * w;
}
/** World matrix of bone j (index in BONES) for a person drawn with state o. */
export function boneMatrix(K, o, j, M) {
  readBone(K, o.clip, o.phase, j, _a); if (o.clip2 && o.mix > 0) { readBone(K, o.clip2, o.phase2, j, _b); for (let i = 0; i < 12; i++) _a[i] += (_b[i] - _a[i]) * o.mix; }
  let x = _a[0], y = _a[1], z = _a[2], l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
  let X = _a[3], Y = _a[4], Z = _a[5]; const d = X * x + Y * y + Z * z; X -= x * d; Y -= y * d; Z -= z * d; l = Math.hypot(X, Y, Z) || 1; X /= l; Y /= l; Z /= l;
  M.set(x, X, y * Z - z * Y, _a[9], y, Y, z * X - x * Z, _a[10], z, Z, x * Y - y * X, _a[11], 0, 0, 0, 1);
  _W.makeRotationY(o.yaw).scale(_S.setScalar(o.s || 1)).setPosition(o.x, o.y, o.z); return M.premultiply(_W);
}

// ═════════════════════════════════════════════ THINGS PEOPLE CARRY ═════════════════════════════════════════════
// Each stands on y = 0 or hangs from the grip at the origin, front to +z. `tint` ones are painted white and coloured per use.
const WOOD = mix(PAL.sand, PAL.rust, .30), DARK = mix(PAL.umber, PAL.ink, .35), CARD = PAL.camel;
const oval = (n, rx, ry, cx = 0, cy = 0, a0 = 0) => Array.from({ length: n }, (_, i) => [cx + Math.cos(a0 + i / n * TAU) * rx, cy + Math.sin(a0 + i / n * TAU) * ry]);
const rod = (b, p, q, r, seg = 6) => b.tube([p, q], r, seg);
const tripod = (b, h, spread) => { b.paint(PAL.soot, { gloss: .2 }); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + H; b.tube([[Math.cos(a) * spread, .01, Math.sin(a) * spread], [Math.cos(a) * .05, h * .62, Math.sin(a) * .05], [0, h * .72, 0]], (k) => .014 + .006 * k, 5); } b.cyl({ r: .024, h: h * .5, y: h * .5, seg: 8 }); };
const guitarBody = (k = 1) => { const L = [[-.235, 0], [-.225, .085], [-.165, .150], [-.080, .152], [-.015, .108], [.060, .098], [.125, .122], [.185, .098], [.212, .040], [.215, 0]]; return [...L, ...L.slice(1, -1).reverse().map(([x, y]) => [x, -y])].map(([x, y]) => [x * k, y * k]); };
const MODEL = {
  handbag(b) {
    b.paint(PAL.oxblood, { gloss: .25 }); b.loft([[-.40, .052, .150], [-.385, .062, .165], [-.27, .056, .158], [-.19, .034, .140], [-.175, .024, .132]].map(([y, rx, rz]) => ring({ y, rx, rz, n: 16, pow: 4 })));
    b.paint(mix(PAL.oxblood, PAL.ink, .35), { gloss: .2 }); b.loft([[-.30, .063, .110], [-.20, .047, .128], [-.168, .027, .130], [-.160, .010, .124]].map(([y, rx, rz]) => ring({ x: .006, y, rx, rz, n: 12, pow: 4 }))); b.paint(PAL.ochre, { gloss: .6 }); b.box({ w: .012, h: .026, d: .034, x: .072, y: -.300, ch: .003 });
    b.paint(mix(PAL.oxblood, PAL.ink, .2)); for (const x of [-.026, .026]) b.tube([[x, -.18, -.085], [x * .8, -.06, -.070], [x * .4, .004, -.025], [x * .4, .004, .025], [x * .8, -.06, .070], [x, -.18, .085]], .0075, 6);
  },
  wallet(b) { b.paint(DARK, { gloss: .2 }); b.box({ w: .020, h: .085, d: .105, y: -.045, ch: .006 }); b.paint(PAL.bone); b.box({ w: .010, h: .02, d: .096, y: .034, ch: .002 }); },
  phone(b) { b.paint(PAL.soot, { gloss: .4 }); b.box({ w: .009, h: .150, d: .073, y: -.075, ch: .004 }); b.paint(PAL.glassBlue, { glow: .75, gloss: .3 }); b.quad([.0052, -.069, -.033], [.0052, -.069, .033], [.0052, .069, .033], [.0052, .069, -.033], [1, 0, 0]); b.paint(PAL.ink, { gloss: .7 }); b.box({ w: .004, h: .034, d: .020, x: -.0058, y: .034, z: .018, ch: .001 }); },
  guitar(b) { // neck runs to the player's left (+x), face to +z
    b.paint(WOOD, { gloss: .45 }); b.extrude(guitarBody(), .088); b.paint(mix(PAL.ochre, PAL.cream, .25), { gloss: .4 }); b.extrude(guitarBody(.95), .004, .046); b.paint(PAL.ink); b.extrude(oval(16, .045, .045, .045), .003, .0490);
    b.paint(DARK, { gloss: .2 }); b.box({ w: .11, h: .024, d: .012, x: -.10, y: -.012, z: .052, ch: .004 }); b.box({ w: .39, h: .050, d: .014, x: .30, y: -.025, z: .052, ch: .004 }); b.paint(WOOD, { k: .8, gloss: .3 }); b.box({ w: .29, h: .046, d: .026, x: .35, y: -.023, z: .034, ch: .010 }); b.extrude([[.49, -.028], [.625, -.038], [.640, 0], [.625, .038], [.49, .028]], .018, .040);
    b.paint(PAL.steel, { gloss: .6 }); for (const s of [-1, 1]) for (const x of [.53, .565, .60]) b.box({ w: .010, h: .018, d: .010, x, y: s > 0 ? .036 : -.054, z: .040, ch: .002 }); for (let i = 0; i < 3; i++) b.box({ w: .60, h: .0022, d: .0022, x: .195, y: -.014 + i * .014, z: .0605 });
    b.paint(PAL.oxblood); b.tube([[.21, .02, -.02], [.22, .20, -.09], [.05, .42, -.14], [-.12, .32, -.17], [-.24, .02, -.03]], .012, 5);
  },
  gcase(b) { // open on the ground, lid leaning back, a few notes and coins on the lining
    const out = guitarBody(1.16), inn = guitarBody(1.06), neck = [[.22, -.09], [.74, -.09], [.74, .09], [.22, .09]];
    b.at({ rx: -H }, () => { b.paint(PAL.ink, { gloss: .2 }); b.extrude(out, .11, .055); b.extrude(neck, .11, .055); b.paint(PAL.oxblood); b.extrude(inn, .006, .112); b.extrude([[.22, -.07], [.72, -.07], [.72, .07], [.22, .07]], .006, .113); });
    b.at({ y: .06, z: -.175, rx: -.38 }, () => { b.at({ y: .165 }, () => { b.paint(PAL.ink, { gloss: .2 }); b.extrude(out, .05, -.03); b.extrude(neck, .05, -.03); b.paint(PAL.oxblood); b.extrude(inn, .006, -.002); b.extrude([[.22, -.07], [.72, -.07], [.72, .07], [.22, .07]], .006, -.001); }); });
    b.paint(mix(PAL.copper, PAL.bone, .45)); for (const [x, z, r] of [[-.10, .04, .3], [.04, -.03, -.7], [-.02, .08, 1.2], [-.16, -.05, 2.1]]) b.at({ x, y: .122, z, ry: r, rx: .06 }, () => b.box({ w: .13, h: .004, d: .055, ch: .001 })); b.paint(PAL.ochre, { gloss: .6 }); for (const [x, z] of [[.10, .05], [.12, -.04], [-.05, -.08], [.30, .02], [.03, .03]]) b.cyl({ r: .012, h: .004, x, y: .121, z, seg: 8 });
  },
  gshut(b) { b.at({ y: -.13, ry: H, rz: 0 }, () => { b.paint(PAL.ink, { gloss: .22 }); b.extrude(guitarBody(1.16), .15); b.extrude([[.20, -.09], [.74, -.09], [.74, .09], [.20, .09]], .15); b.paint(PAL.steel, { gloss: .6 }); for (const x of [-.14, .12, .5]) b.box({ w: .045, h: .035, d: .162, x, y: x > .3 ? .068 : .125, ch: .006 }); }); b.paint(DARK); b.tube([[0, .025, -.06], [0, .055, -.035], [0, .055, .035], [0, .025, .06]], .012, 6); },
  tub(b) { b.paint(PAL.bone, { gloss: .1 }); b.lathe([[.165, 0], [.168, .02], [.150, .36], [.147, .375], [.02, .378]], 20); b.paint(PAL.bone, { k: .8 }); b.lathe([[.172, .015], [.176, .03], [.170, .045]], 20); b.paint(PAL.steel, { gloss: .4 }); b.tube(Array.from({ length: 7 }, (_, i) => { const a = i / 6 * PI; return [Math.cos(a) * .168, .06 + Math.sin(a) * .04, Math.sin(a) * .20]; }), .004, 4); },
  stick(b) { b.paint(PAL.sand, { gloss: .2 }); b.tube([[0, .06, 0], [0, -.10, .01], [0, -.30, .02], [0, -.32, .021]], (k) => (k > .95 ? .009 : .0085 - .0035 * k), 6); },
  boombox(b) {
    b.paint(PAL.soot, { gloss: .25 }); b.box({ w: .66, h: .34, d: .20, ch: .035 }); b.paint(PAL.steel, { gloss: .5 }); b.box({ w: .60, h: .035, d: .012, y: .285, z: .100, ch: .004 });
    for (const x of [-.205, .205]) b.at({ x, y: .145, z: .098, rx: H }, () => { b.paint(PAL.steel, { gloss: .5 }); b.lathe([[.120, 0], [.122, .012], [.108, .016]], 20); b.paint(PAL.ink); b.lathe([[.108, .010], [.060, -.012], [.036, -.004], [.002, .004]], 20); });
    b.paint(PAL.ink, { gloss: .6 }); b.box({ w: .15, h: .12, d: .012, y: .09, z: .100, ch: .004 }); b.paint(PAL.copper, { glow: 1.1 }); b.rect(-.055, .165, .055, .180, .1065); b.paint(PAL.soot, { gloss: .3 }); b.tube([[-.27, .32, 0], [-.27, .40, 0], [-.22, .425, 0], [.22, .425, 0], [.27, .40, 0], [.27, .32, 0]], .014, 6);
  },
  table(b) {
    b.paint(mix(PAL.bottle, PAL.ink, .15)); b.box({ w: .80, h: .022, d: .56, y: .735, ch: .006 }); b.paint(DARK); for (const z of [-.283, .283]) b.box({ w: .83, h: .045, d: .022, y: .722, z, ch: .006 }); for (const x of [-.405, .405]) b.box({ w: .022, h: .045, d: .56, x, y: .722, ch: .006 });
    b.paint(PAL.steel, { gloss: .3, k: .8 }); for (const z of [-.22, .22]) { rod(b, [-.36, .01, z], [.30, .72, z], .011); rod(b, [.36, .01, z + .03], [-.30, .72, z + .03], .011); } rod(b, [-.36, .06, -.22], [-.36, .06, .22], .009); rod(b, [.36, .06, -.19], [.36, .06, .25], .009);
  },
  cards(b) { for (const [x, z, r, c] of [[-.17, .05, .1, PAL.red], [.01, .07, -.06, PAL.red], [.18, .04, .12, PAL.red]]) b.at({ x, z, ry: r }, () => { b.paint(PAL.white); b.quad([-.032, .002, -.046], [.032, .002, -.046], [.032, .014, 0], [-.032, .014, 0], [0, 1, 0]); b.quad([-.032, .014, 0], [.032, .014, 0], [.032, .002, .046], [-.032, .002, .046], [0, 1, 0]); b.paint(c); b.quad([-.024, .0055, -.034], [.024, .0055, -.034], [.024, .0145, -.004], [-.024, .0145, -.004], [0, 1, 0]); b.quad([-.024, .0145, .004], [.024, .0145, .004], [.024, .0055, .034], [-.024, .0055, .034], [0, 1, 0]); }); b.paint(mix(PAL.copper, PAL.bone, .4)); for (let i = 0; i < 4; i++) b.at({ x: .29, z: -.12, y: .003 + i * .004, ry: i * .35 }, () => b.box({ w: .14, h: .003, d: .06 })); },
  crate(b) { b.paint(mix(PAL.navy, PAL.denim, .5), { gloss: .15 }); for (const s of [-1, 1]) { for (const y of [0, .125, .25]) { b.box({ w: .36, h: .045, d: .018, y, z: s * .165, ch: .005 }); b.box({ w: .018, h: .045, d: .33, x: s * .171, y, ch: .005 }); } for (const x of [-.165, -.055, .055, .165]) b.box({ w: .024, h: .29, d: .016, x, z: s * .163, ch: .004 }); for (const z of [-.08, .08]) b.box({ w: .016, h: .29, d: .024, x: s * .168, z, ch: .004 }); } b.paint(mix(PAL.navy, PAL.denim, .3)); b.box({ w: .35, h: .02, d: .33, y: .272, ch: .004 }); },
  mega(b) { b.paint(PAL.white, { gloss: .25 }); b.at({ rx: H }, () => b.lathe([[.030, -.06], [.040, -.02], [.052, .06], [.100, .22], [.145, .30], [.150, .305], [.138, .295], [.05, .10], [.002, .08]], 20)); b.paint(PAL.red, { gloss: .2 }); b.at({ rx: H }, () => b.lathe([[.146, .292], [.156, .302], [.146, .312]], 20)); b.paint(PAL.soot); b.box({ w: .030, h: .11, d: .038, y: -.145, z: .02, ch: .008 }); },
  placard(b) { b.paint(PAL.sand, { k: .9 }); b.box({ w: .026, h: 1.02, d: .018, y: -.32, ch: .004 }); b.paint(PAL.white); b.at({ y: .82, z: .014, rz: .02 }, () => { b.extrude([[-.31, -.21], [.31, -.215], [.312, .205], [-.305, .21]], .010); b.paint(PAL.white, { k: .72 }); b.at({ z: -.010 }, () => b.extrude([[-.30, -.20], [.30, -.205], [.302, .195], [-.295, .20]], .006)); }); },
  banner(b) { // 3 m of cloth sagging between two poles, no lettering
    const X = 1.5, n = 14, P = (u, v, o) => { const x = u * X, sag = .10 * (1 - u * u); return [x, .30 + v * .78 - sag * (v < .5 ? 1.1 : .9), .05 * Math.sin(u * 5.2) + .03 * Math.sin(u * 9 + v * 3) + o]; };
    for (const s of [1, -1]) for (let i = 0; i < n; i++) for (const [v0, v1, c] of [[0, .16, PAL.oxblood], [.16, .84, PAL.bone], [.84, 1, PAL.oxblood]]) { const u0 = -1 + 2 * i / n, u1 = u0 + 2 / n; b.paint(c, { k: s > 0 ? 1 : .82 }); b.quad(P(u0, v0, s * .003), P(u1, v0, s * .003), P(u1, v1, s * .003), P(u0, v1, s * .003), [0, 0, s]); }
    b.paint(PAL.sand); for (const x of [-X, X]) b.cyl({ r: .016, h: 1.5, x, y: -.35, seg: 7 });
  },
  balloon(b) { b.paint(PAL.white, { gloss: .38, glow: .05 }); b.lathe([[.004, .012], [.030, .030], [.085, .090], [.130, .165], [.150, .235], [.143, .300], [.108, .355], [.050, .388], [.002, .396]], 18); b.lathe([[.016, -.008], [.004, .004], [.010, .016]], 8); },
  cord(b) { b.paint(PAL.bone, { k: .8 }); b.at({ rx: H }, () => b.cyl({ r: .0045, h: 1, seg: 4 })); },
  sack(b) { // brown grocery bag with greens showing
    b.paint(CARD, { k: 1.05 }); b.loft([[0, .135, .085], [.02, .140, .090], [.20, .138, .086], [.335, .146, .092], [.340, .142, .088], [.24, .130, .078]].map(([y, rx, rz], i) => ring({ y, rx, rz, n: 20, pow: 7 }).map((p, j) => [p[0], p[1] + (i > 2 ? .008 * Math.sin(j * 2.3) : 0), p[2] + (i > 1 && i < 5 ? .005 * Math.sin(j * 1.7 + i) : 0)])), { capEnd: false }); b.paint(PAL.umber); b.box({ w: .24, h: .01, d: .14, y: .25 });
    b.paint(PAL.copper); for (let i = 0; i < 6; i++) { const a = i * 1.05; b.tube([[-.05, .24, .01], [-.055 + Math.cos(a) * .02, .40, Math.sin(a) * .02], [-.06 + Math.cos(a) * .07, .50 + .02 * (i % 3), Math.sin(a) * .06]], (k) => .012 + .010 * k * (1 - k) * 4, 5); } b.paint(mix(PAL.sand, PAL.ochre, .4)); b.tube([[.045, .24, -.02], [.055, .40, -.025], [.063, .47, -.03], [.064, .485, -.03]], (k) => (k > .95 ? .012 : .034), 8); b.paint(PAL.red, { gloss: .2 }); b.ball({ r: .036, x: .07, y: .345, z: .035, seg: 10, rows: 7 });
  },
  fruit(b) { b.paint(PAL.white, { gloss: .2 }); b.lathe([[.002, -.036], [.024, -.032], [.040, -.010], [.041, .010], [.028, .031], [.008, .033], [.002, .028]], 12); b.paint(PAL.umber); rod(b, [0, .026, 0], [.006, .046, .002], .0025, 4); },
  brolly(b) {
    const n = 16, R = [[.02, .30], [.20, .262], [.37, .170], [.485, .045]], cloth = (q) => R.map(([r, y]) => Array.from({ length: n }, (_, j) => { const a = j / n * TAU, dip = j % 2 ? 1 - .06 * r / .485 : 1; return [Math.cos(a) * r * dip, .67 + y + q + (j % 2 ? .02 * r : 0), Math.sin(a) * r * dip]; }));
    b.paint(PAL.white, { gloss: .12 }); b.loft(cloth(0), { capStart: false, capEnd: false }); b.paint(PAL.white, { k: .45 }); const C = cloth(-.007); for (let i = 0; i < 3; i++) for (let j = 0; j < n; j++) { const k = (j + 1) % n; b.quad(C[i][j], C[i][k], C[i + 1][k], C[i + 1][j], [0, -1, 0]); }
    b.paint(PAL.steel, { gloss: .5 }); b.cyl({ r: .007, h: 1.08, y: -.05, seg: 6 }); for (let j = 0; j < 8; j++) { const a = j / 8 * TAU; rod(b, [0, .71, 0], [Math.cos(a) * .25, .885, Math.sin(a) * .25], .003, 3); } b.paint(DARK, { gloss: .3 }); b.tube([[0, .03, 0], [0, -.07, 0], [0, -.105, .014], [0, -.112, .038], [0, -.095, .052]], .011, 6);
  },
  furled(b) { b.paint(PAL.white, { gloss: .12 }); b.lathe([[.006, -.62], [.016, -.60], [.034, -.30], [.030, -.10], [.012, -.06]], 8, { flat: true }); b.paint(PAL.steel, { gloss: .5 }); b.cyl({ r: .005, h: .06, y: -.68, seg: 5 }); b.paint(DARK, { gloss: .3 }); b.tube([[0, -.08, 0], [0, .02, 0], [0, .045, .014], [0, .045, .040]], .011, 6); },
  board(b) {
    const Z = [-.41, -.36, -.27, -.18, 0, .18, .27, .36, .41], y = (z) => .105 + Math.max(0, Math.abs(z) - .24) ** 2 * 2.1, w = (z) => .102 * Math.sqrt(Math.max(.05, 1 - (Math.max(0, Math.abs(z) - .30) / .115) ** 2));
    b.paint(PAL.red, { k: .85 }); b.loft(Z.map((z) => [[-w(z), y(z) + .006, z], [-w(z) * .97, y(z) - .006, z], [w(z) * .97, y(z) - .006, z], [w(z), y(z) + .006, z]])); b.paint(PAL.ink); b.loft(Z.map((z) => [[-w(z) * .96, y(z) + .009, z], [-w(z) * .96, y(z) + .005, z], [w(z) * .96, y(z) + .005, z], [w(z) * .96, y(z) + .009, z]]));
    for (const z of [-.20, .20]) { b.paint(PAL.steel, { gloss: .5 }); b.box({ w: .10, h: .035, d: .05, y: .062, z, ch: .008 }); b.at({ y: .052, z, rz: H }, () => b.cyl({ r: .008, h: .20, y: -.10, seg: 6 })); b.paint(PAL.cream, { gloss: .2 }); for (const x of [-.085, .085]) b.at({ x, y: .030, z, rz: H }, () => b.lathe([[.020, -.018], [.030, -.012], [.030, .012], [.020, .018]], 12)); }
  },
  ladder(b) { b.paint(PAL.steel, { gloss: .35 }); for (const x of [-.21, .21]) b.box({ w: .032, h: 3.0, d: .07, x, ch: .008 }); for (let i = 0; i < 9; i++) b.box({ w: .40, h: .028, d: .045, y: .28 + i * .31, ch: .006 }); b.paint(PAL.ink); for (const x of [-.21, .21]) b.box({ w: .044, h: .06, d: .085, x, ch: .01 }); },
  wiper(b) { b.paint(PAL.ochre, { gloss: .4 }); b.box({ w: .018, h: .17, d: .018, y: -.13, ch: .005 }); b.paint(PAL.steel, { gloss: .5 }); b.box({ w: .36, h: .022, d: .012, y: -.155, ch: .004 }); b.paint(PAL.ink); b.box({ w: .36, h: .014, d: .006, y: -.168 }); },
  pail(b) { b.paint(PAL.denim, { gloss: .15 }); b.lathe([[.105, 0], [.110, .012], [.140, .26], [.150, .268], [.148, .280], [.136, .276], [.120, .20]], 16, {}); b.paint(PAL.bone, { gloss: .3 }); b.cyl({ r: .128, h: .012, y: .21, seg: 14 }); b.paint(PAL.steel, { gloss: .5 }); b.tube(Array.from({ length: 7 }, (_, i) => { const a = i / 6 * PI; return [Math.cos(a) * .145, .265 + Math.sin(a) * .16, 0]; }), .004, 4); },
  trolley(b) { // hand truck, nose plate forward
    b.paint(PAL.red, { k: .9, gloss: .15 }); for (const x of [-.17, .17]) b.tube([[x, .12, .02], [x, 1.05, -.03], [x * .8, 1.20, -.12], [x * .55, 1.23, -.22]], .015, 6); for (const y of [.35, .65, .95]) b.box({ w: .34, h: .03, d: .02, y, z: .005 - y * .02, ch: .006 }); b.paint(PAL.steel, { gloss: .4 }); b.box({ w: .42, h: .014, d: .26, y: .025, z: .15, ch: .004 }); b.box({ w: .36, h: .13, d: .016, y: .03, z: .025, ch: .004 });
    for (const x of [-.215, .215]) b.at({ x, y: .125, z: -.07, rz: H }, () => { b.paint(PAL.ink); b.lathe([[.085, -.028], [.120, -.024], [.125, 0], [.120, .024], [.085, .028]], 16); b.paint(PAL.steel, { gloss: .4 }); b.cyl({ r: .06, h: .05, y: -.025, seg: 12, ch: .008 }); });
  },
  carton(b) { b.paint(CARD); b.box({ w: .42, h: .30, d: .34, ch: .006 }); b.paint(PAL.bone, { k: .92 }); b.box({ w: .424, h: .004, d: .055, y: .2985 }); b.box({ w: .004, h: .08, d: .055, x: .211, y: .22 }); b.box({ w: .004, h: .08, d: .055, x: -.211, y: .22 }); b.paint(CARD, { k: .78 }); b.box({ w: .10, h: .06, d: .004, x: -.11, y: .05, z: .171 }); },
  lamp(b) { // film light: big soft box on a stand
    tripod(b, 1.75, .52); b.at({ y: 2.05, z: .02, rx: .16 }, () => { b.paint(PAL.ink); b.loft([[-.24, .10], [-.20, .16], [.10, .40], [.15, .42]].map(([z, r]) => ring({ rx: r, rz: r * .78, n: 20, pow: 7 }).map(([x, , y]) => [x, y, z])), { capEnd: false }); b.paint(PAL.cream, { glow: 1.45 }); b.loft([[.12, .395], [.155, .33], [.17, .02]].map(([z, r]) => ring({ rx: r, rz: r * .78, n: 20, pow: 7 }).map(([x, , y]) => [x, y, z])), { capStart: false }); b.paint(PAL.soot, { gloss: .3 }); b.box({ w: .06, h: .28, d: .05, y: -.36, z: -.10, ch: .01 }); });
  },
  camera(b) { tripod(b, 1.42, .46); b.at({ y: 1.47 }, () => { b.paint(PAL.soot, { gloss: .3 }); b.box({ w: .17, h: .21, d: .34, ch: .022 }); b.at({ x: -.12, y: .10, z: -.05 }, () => b.box({ w: .06, h: .13, d: .20, ch: .015 })); b.paint(PAL.ink, { gloss: .3 }); b.at({ y: .11, z: .17, rx: H }, () => b.lathe([[.050, 0], [.052, .10], [.064, .12], [.064, .20], [.058, .205], [.050, .15], [.002, .14]], 18)); b.box({ w: .21, h: .17, d: .09, y: .025, z: .385, ch: .01 }); b.paint(PAL.steel, { gloss: .4 }); b.tube([[-.05, .21, -.10], [-.05, .28, -.08], [-.05, .28, .08], [-.05, .21, .10]], .011, 6); b.box({ w: .10, h: .07, d: .03, x: .14, y: .16, z: -.06, ch: .008 }); b.paint(PAL.red, { glow: 1.6 }); b.box({ w: .012, h: .012, d: .012, x: .03, y: .205, z: .165 }); }); },
  boom(b) { b.paint(PAL.soot, { gloss: .3 }); b.tube([[0, -.35, -.55], [0, 0, 0], [0, .85, 1.35], [0, 1.02, 1.66]], (k) => .013 - .006 * k, 6); b.paint(PAL.granite); b.at({ y: .98, z: 1.80, rx: 1.35 }, () => b.loft(Array.from({ length: 7 }, (_, i) => ring({ y: -.17 + i * .057, rx: .048 * Math.sqrt(Math.max(.05, 1 - ((i - 3) / 3.2) ** 2)), n: 12 }).map((p, j) => [p[0] * (1 + .08 * ((i * 5 + j * 3) % 3 - 1)), p[1], p[2] * (1 + .08 * ((i * 5 + j * 3) % 3 - 1))])))); },
  trumpet(b) { const G = { gloss: .7 }; b.paint(PAL.ochre, G); b.tube([[0, 0, .02], [0, 0, .12], [0, 0, .36]], .0065, 7); b.at({ z: .34, rx: H }, () => b.lathe([[.007, 0], [.011, .05], [.022, .10], [.058, .15], [.062, .152], [.054, .148], [.012, .08]], 18)); b.tube([[0, 0, .10], [0, -.055, .08], [0, -.062, .10], [0, -.062, .28], [0, -.050, .305], [0, 0, .31]], .0065, 7); for (const z of [.15, .18, .21]) b.cyl({ r: .011, h: .11, y: -.085, z, seg: 9 }); b.paint(PAL.cream, { gloss: .4 }); for (const z of [.15, .18, .21]) b.cyl({ r: .008, h: .018, y: .025, z, seg: 7 }); b.paint(PAL.steel, G); b.at({ rx: H }, () => b.lathe([[.006, .03], [.007, .01], [.014, 0], [.008, .002]], 10)); },
  bassdrum(b) { b.at({ rz: H }, () => { b.paint(PAL.oxblood, { gloss: .35 }); b.lathe([[.35, -.15], [.352, 0], [.35, .15]], 28); b.paint(PAL.cream); b.cyl({ r: .335, h: .312, y: -.156, seg: 28, ch: .008 }); b.paint(PAL.ochre, { gloss: .4 }); for (const y of [-.155, .135]) b.lathe([[.350, y - .012], [.366, y - .008], [.366, y + .024], [.350, y + .028]], 28); b.paint(PAL.steel, { gloss: .5 }); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; rod(b, [Math.cos(a) * .362, -.14, Math.sin(a) * .362], [Math.cos(a) * .362, .14, Math.sin(a) * .362], .005, 4); } }); },
  beater(b) { b.paint(PAL.sand); rod(b, [0, .04, 0], [0, -.22, 0], .008); b.paint(PAL.bone); b.ball({ r: .042, y: -.25, seg: 10, rows: 7 }); },
  ringbox(b) { b.paint(PAL.navy); b.box({ w: .05, h: .026, d: .05, y: -.013, ch: .006 }); b.at({ y: .012, z: -.024, rx: -1.15 }, () => { b.box({ w: .05, h: .02, d: .05, z: .025, ch: .006 }); }); b.paint(PAL.bone); b.box({ w: .036, h: .006, d: .036, y: .012 }); b.paint(PAL.white, { glow: 1.2, gloss: .6 }); b.ball({ r: .006, y: .028, seg: 6, rows: 4 }); },
  bouquet(b) { b.paint(PAL.cream); b.lathe([[.018, -.12], [.026, -.04], [.080, .14], [.092, .20], [.06, .17]], 12, { flat: true }); b.paint(PAL.bottle, { k: 1.2 }); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; b.tube([[Math.cos(a) * .02, .08, Math.sin(a) * .02], [Math.cos(a) * .07, .19, Math.sin(a) * .07], [Math.cos(a) * .115, .235, Math.sin(a) * .115]], (k) => .013 * Math.sin(.3 + k * 2.5), 5); } for (let i = 0; i < 9; i++) { const a = i * 2.4, r = i ? .035 + .045 * Math.sqrt(i / 9) : 0; b.paint(i % 4 === 3 ? PAL.white : PAL.red, { k: .9 + (i % 3) * .08 }); b.at({ x: Math.cos(a) * r, y: .235 - r * .25, z: Math.sin(a) * r }, () => { b.lathe([[.008, -.020], [.026, -.004], [.029, .012], [.018, .022], [.010, .014], [.002, .020]], 9); }); } },
  trolleybag(b) { b.paint(PAL.white, { gloss: .2 }); b.loft([[.05, .175, .105], [.07, .190, .120], [.56, .190, .120], [.58, .175, .105]].map(([y, rx, rz]) => ring({ y, rx, rz, n: 24, pow: 6 }))); b.paint(PAL.white, { k: .7 }); for (const x of [-.10, 0, .10]) b.box({ w: .016, h: .42, d: .008, x, y: .11, z: .1195, ch: .003 }); b.paint(PAL.steel, { gloss: .5 }); for (const x of [-.09, .09]) rod(b, [x, .57, -.07], [x, .98, -.07], .008); b.paint(PAL.ink); b.box({ w: .22, h: .028, d: .032, y: .97, z: -.07, ch: .01 }); for (const x of [-.15, .15]) for (const z of [-.085, .085]) b.at({ x, y: .028, z, rz: H }, () => b.cyl({ r: .028, h: .022, y: -.011, seg: 10, ch: .004 })); },
  duffel(b) { b.at({ y: .15, rz: H }, () => { b.paint(PAL.soot); b.loft([[-.30, .10], [-.285, .135], [-.15, .150], [.15, .150], [.285, .135], [.30, .10]].map(([y, r]) => ring({ y, rx: r, rz: r * 1.05, n: 16, pow: 2.6 }))); }); b.paint(PAL.slate); b.box({ w: .46, h: .010, d: .022, y: .294, ch: .003 }); for (const z of [-.09, .09]) b.tube([[-.13, .22, z * 1.5], [-.10, .34, z], [0, .375, z * .8], [.10, .34, z], [.13, .22, z * 1.5]], .011, 5); },
  cloth(b) { b.paint(PAL.white); b.loft([[0, .15, .11], [.012, .155, .115], [.026, .12, .085], [.036, .05, .035]].map(([y, rx, rz], i) => ring({ y, rx, rz, n: 14 }).map((p, j) => [p[0] * (1 + .16 * Math.sin(j * 2.1 + i)), p[1] + .008 * Math.sin(j * 1.3), p[2] * (1 + .20 * Math.sin(j * 1.7 + 2))]))); },
  easel(b) { b.paint(WOOD, { k: .85 }); for (const x of [-1, 1]) b.tube([[x * .30, 0, .10], [x * .05, 1.72, -.10]], .015, 5); b.tube([[0, 0, -.55], [0, 1.60, -.12]], .015, 5); b.box({ w: .64, h: .03, d: .06, y: .82, z: .03, ch: .008 }); b.at({ y: .86, z: .035, rx: -.10 }, () => { b.paint(PAL.white); b.box({ w: .52, h: .68, d: .022, ch: .004 }); b.paint(mix(PAL.camel, PAL.bone, .35)); b.extrude(oval(18, .105, .145, 0, .42), .002, .0125); b.paint(PAL.umber); b.extrude([[-.115, .42], [-.10, .55], [0, .60], [.105, .54], [.115, .42], [.07, .50], [-.06, .51]], .002, .0140); b.paint(PAL.denim); b.extrude([[-.20, .02], [.20, .02], [.17, .20], [.05, .27], [-.05, .27], [-.17, .20]], .002, .0120); }); },
  stool(b) { b.paint(DARK); for (const s of [-1, 1]) { rod(b, [-.17, 0, s * .15], [.17, .42, s * .15], .012); rod(b, [.17, 0, s * .15], [-.17, .42, s * .15], .012); } b.paint(PAL.denim); b.loft([-1, -.5, 0, .5, 1].map((u) => [[u * .18, .425 - .035 * (1 - u * u), -.16], [u * .18, .435 - .035 * (1 - u * u), -.16], [u * .18, .435 - .035 * (1 - u * u), .16], [u * .18, .425 - .035 * (1 - u * u), .16]])); },
  ball(b) { b.paint(PAL.white, { gloss: .25 }); b.ball({ r: .036, seg: 14, rows: 9 }); },
  cup(b) { b.paint(PAL.white); b.lathe([[.026, -.07], [.028, -.065], [.038, .042], [.040, .046]], 14); b.paint(CARD); b.lathe([[.0325, -.035], [.0365, .012]], 14); b.paint(PAL.soot, { gloss: .2 }); b.lathe([[.042, .044], [.042, .052], [.036, .060], [.002, .061]], 14); },
  paper(b) { b.paint(PAL.white); b.at({ ry: .25 }, () => b.box({ w: .155, h: .21, d: .002, x: -.078, y: -.05 })); b.at({ ry: -.25 }, () => b.box({ w: .155, h: .21, d: .002, x: .078, y: -.05 })); b.paint(PAL.steel); b.at({ ry: .25 }, () => { for (let i = 0; i < 3; i++) b.box({ w: .12, h: .012, d: .001, x: -.078, y: .10 - i * .055, z: .0016 }); }); },
  load(b) { for (let i = 0; i < 7; i++) { b.paint(i % 2 ? PAL.sand : mix(PAL.sand, PAL.umber, .3), { k: .9 + (i % 3) * .07 }); b.box({ w: 2.5 - (i % 3) * .12, h: .038, d: .20, x: (i % 2) * .05, y: Math.floor(i / 2) * .044, z: (i % 2 - .5) * .215, ch: .004 }); } b.paint(PAL.steel, { gloss: .3 }); for (const [y, z] of [[.21, -.10], [.21, .02], [.285, -.04]]) b.at({ y, z, rz: H }, () => b.lathe([[.030, -1.4], [.036, -1.4], [.036, 1.4], [.030, 1.4], [.028, 1.2]], 10)); b.paint(PAL.cab); for (const x of [-.7, .7]) b.box({ w: .05, h: .33, d: .47, x, y: -.004, ch: .004 }); },
  dog(b) { // trotting height, front to +z, stands on its own legs (dogleg)
    const body = [[-.255, .300, .040, .050], [-.235, .315, .068, .085], [-.14, .315, .078, .092], [0, .305, .088, .108], [.12, .305, .092, .120], [.20, .325, .078, .108], [.265, .385, .058, .078], [.315, .455, .050, .062], [.345, .500, .044, .050]];
    b.paint(PAL.white); b.loft(body.map(([z, y, rx, ry]) => ring({ rx, rz: ry, n: 14 }).map(([x, , v]) => [x, y + v, z])));
    b.at({ y: .515, z: .355, rx: .10 }, () => { b.loft([[-.055, .010, .040, .040], [-.02, .012, .060, .058], [.030, .008, .056, .052], [.062, -.010, .036, .034], [.110, -.018, .028, .026], [.136, -.016, .016, .016]].map(([z, y, rx, ry]) => ring({ rx, rz: ry, n: 12 }).map(([x, , v]) => [x, y + v, z])), { colorAt: (i) => (i > 3 ? PAL.umber : null) }); b.paint(PAL.ink, { gloss: .5 }); b.ball({ r: .012, y: -.008, z: .136, seg: 7, rows: 5 }); for (const s of [-1, 1]) b.ball({ r: .0085, x: s * .034, y: .022, z: .050, seg: 7, rows: 5 }); b.paint(PAL.umber); for (const s of [-1, 1]) b.loft([[.050, .030, .012], [.030, .034, .012], [-.030, .026, .009], [-.050, .008, .004]].map(([y, rz, rx]) => ring({ x: s * (.056 + (.05 - y) * .10), y, z: -.012, rx, rz, n: 7 }))); });
    b.paint(PAL.white); b.tube([[0, .350, -.250], [0, .42, -.310], [0, .50, -.325], [0, .56, -.300]], (k) => .020 - .013 * k, 6); b.paint(PAL.red, { gloss: .2 }); b.at({ y: .435, z: .300, rx: -.85 + H }, () => b.lathe([[.058, -.010], [.066, -.006], [.066, .010], [.058, .014]], 14));
  },
  dogleg(b) { b.paint(PAL.white); b.tube([[0, .04, 0], [0, -.06, -.012], [0, -.14, .014], [0, -.235, 0], [0, -.250, .006]], (k) => .040 - .024 * Math.min(1, k * 1.5), 7); b.loft([ring({ y: -.264, z: .012, rx: .020, rz: .030, n: 8 }), ring({ y: -.236, z: .010, rx: .018, rz: .026, n: 8 })]); },
  hat(b) { b.paint(PAL.soot); b.lathe([[.150, 0], [.156, .004], [.150, .010], [.100, .012], [.098, .030], [.092, .105], [.066, .118], [.002, .108]], 20); b.paint(PAL.oxblood); b.lathe([[.1005, .012], [.1015, .016], [.0985, .044], [.0960, .046]], 20); },
  pistol(b) { // lies along the hand: muzzle to -y, sights to +z
    b.paint(PAL.ink, { gloss: .45 }); b.at({ y: -.015, z: .028 }, () => b.box({ w: .026, h: .175, d: .032, y: -.150, ch: .005 })); b.paint(PAL.soot, { gloss: .25 }); b.at({ y: .002, z: .006, rx: -.22 }, () => b.box({ w: .025, h: .040, d: .115, y: -.020, z: -.055, ch: .006 })); b.tube([[0, -.028, -.005], [0, -.052, -.030], [0, -.076, -.005]], .0035, 4); b.box({ w: .004, h: .006, d: .008, y: -.160, z: .046 });
  },
  leaf(b) { b.paint(PAL.umber, { gloss: .25 }); b.box({ w: .10, h: 2.42, d: .05, x: .05, ch: .01 }); b.box({ w: .10, h: 2.42, d: .05, x: .95, ch: .01 }); b.box({ w: .86, h: .28, d: .048, x: .5, ch: .01 }); b.box({ w: .86, h: .12, d: .048, x: .5, y: 2.30, ch: .01 }); b.paint(PAL.glassDark, { gloss: .8 }); b.box({ w: .84, h: 2.04, d: .014, x: .5, y: .27 }); b.paint(PAL.steel, { gloss: .5 }); for (const z of [-.05, .05]) rod(b, [.86, .85, z], [.86, 1.45, z], .012); },
  cardoor(b) { b.paint(PAL.soot, { gloss: .3 }); b.at({ ry: -H }, () => b.extrude([[0, .42], [-.98, .42], [-1.0, 1.12], [-.92, 1.16], [-.60, 1.68], [-.05, 1.70], [0, 1.16]], .055)); b.paint(PAL.glassDark, { gloss: .85 }); for (const x of [-.030, .030]) b.at({ x, ry: -H }, () => b.extrude([[-.06, 1.18], [-.84, 1.18], [-.57, 1.62], [-.08, 1.64]], .004)); b.paint(PAL.steel, { gloss: .5 }); for (const x of [-.036, .036]) b.box({ w: .03, h: .03, d: .15, x, y: .98, z: -.82, ch: .008 }); },
};
const TINTED = new Set(['placard', 'balloon', 'fruit', 'brolly', 'furled', 'trolleybag', 'cloth', 'ball', 'dog', 'dogleg']);

/** Every prop kind is one instanced mesh, modelled the first time someone brings it along. */
class Things {
  constructor(ctx) {
    this.ctx = ctx; this.kinds = new Map(); this.col = new THREE.Color(); this.cars = {};
    // Cars come from the garage traffic.js already built: [near, far] for cab, two sedans, SUV, two vans, bus.
    const g = ctx.scene.children.filter((m) => m.name === 'traffic' && m.isInstancedMesh); if (g.length >= 14) this.cars = { taxi: [g[0], g[1]], sedan: [g[2], g[3]], sedan2: [g[4], g[5]], suv: [g[6], g[7]], van: [g[8], g[9]] };
  }
  get(type) {
    let k = this.kinds.get(type); if (k) return k;
    const car = type.startsWith('car:'), cap = car ? 3 : type === 'dogleg' ? 40 : type === 'cord' ? 40 : 26; let geo;
    if (car) { const [, id, lod] = type.split(':'); geo = this.cars[id][lod === 'lo' ? 1 : 0].geometry; } else { const b = new Builder(); (MODEL[type] || ITEMS[type].make)(b); geo = b.geometry(); }
    const m = new THREE.InstancedMesh(geo, this.ctx.paintMat, cap); m.name = 'scene-' + type; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.count = 0; m.visible = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (TINTED.has(type)) m.setColorAt(0, this.col.setHex(0xffffff)); this.ctx.scene.add(m); this.kinds.set(type, k = { m, cap, n: 0 }); return k;
  }
  begin() { for (const k of this.kinds.values()) k.n = 0; }
  put(type, M, tint) { const k = this.get(type); if (k.n >= k.cap) return; M.toArray(k.m.instanceMatrix.array, k.n * 16); if (k.m.instanceColor) { this.col.setHex(tint == null ? 0xffffff : tint).toArray(k.m.instanceColor.array, k.n * 3); } k.n++; }
  end() { for (const k of this.kinds.values()) { if (k.n || k.m.visible) { k.m.instanceMatrix.needsUpdate = true; if (k.m.instanceColor) k.m.instanceColor.needsUpdate = true; } k.m.count = k.n; k.m.visible = k.n > 0; } }
}

/** Smoke, dust, flame and the dark that falls over a sign. */
class Air {
  constructor(ctx, cap = 72) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.P = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.C = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.P.setUsage(THREE.DynamicDrawUsage); this.C.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iP', this.P); g.setAttribute('iC', this.C); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U },
      vertexShader: `attribute vec4 iP; attribute vec4 iC; varying vec2 vQ; varying vec3 vW; varying vec4 vC; varying float vS;
void main(){ vQ=position.xy; vC=iC; vS=float(gl_InstanceID)*.73; vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), Q=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vW=iP.xyz+(R*vQ.x+Q*vQ.y)*iP.w; vC.a*=smoothstep(.5,2.2,distance(iP.xyz,cameraPosition)); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vW; varying vec4 vC; varying float vS; ${GLSL_COMMON}
void main(){ float l=length(vQ); if(l>1.) discard; float n=pNoise(vQ*1.6+vS*7.)*.65+pNoise(vQ*3.7-vS*3.)*.35; float a=vC.a*(1.-smoothstep(.18,1.,l+(n-.5)*.75)); if(a<.008) discard;
  gl_FragColor=vec4(aerial(vC.rgb*(.72+.45*n+.12*vQ.y),vW),a); }`,
    });
    this.m = new THREE.Mesh(g, m); this.m.name = 'scene-air'; this.m.frustumCulled = false; this.m.renderOrder = 4; this.m.visible = false; ctx.scene.add(this.m); this.cap = cap; this.n = 0;
    // One card laid over a sign that loses its power, leaning with the building it hangs on.
    const d = new THREE.BufferGeometry(); d.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3)); d.setIndex([0, 1, 2, 0, 2, 3]); this.dark = { value: 0 };
    this.d = new THREE.Mesh(d, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...U, uA: this.dark }, vertexShader: `varying vec3 vW; void main(){ vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`, fragmentShader: `uniform float uA; varying vec3 vW; ${GLSL_COMMON} void main(){ gl_FragColor=vec4(aerial(vec3(.012,.015,.026),vW),uA); }` }));
    this.d.name = 'scene-dark'; this.d.frustumCulled = false; this.d.renderOrder = 3; this.d.visible = false; ctx.scene.add(this.d); this.neon = -1; this.keep = new THREE.Vector3();
  }
  puff(x, y, z, s, c, a) { if (this.n >= this.cap || a < .01) return; const i = this.n++ * 4; const p = this.P.array, q = this.C.array; p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = s; q[i] = c[0]; q[i + 1] = c[1]; q[i + 2] = c[2]; q[i + 3] = a; }
  end() { this.m.geometry.instanceCount = this.n; this.m.visible = this.n > 0; if (this.n) { this.P.needsUpdate = true; this.C.needsUpdate = true; } this.n = 0; }
  sign(quad, k) { // quad: four corners, or null to give the light back
    if (this.quad !== quad) { if (this.neon >= 0) { U.uNeonC.value[this.neon].copy(this.keep); this.neon = -1; } this.quad = quad; if (quad) {
      const p = this.d.geometry.attributes.position; quad.forEach((c, i) => p.setXYZ(i, c[0] * (1 - LEAN * c[1]), c[1], c[2])); p.needsUpdate = true;
      const cx = (quad[0][0] + quad[2][0]) / 2, cz = (quad[0][2] + quad[2][2]) / 2; let best = 34 * 34; U.uNeonP.value.forEach((v, i) => { const e = (v.x - cx) ** 2 + (v.z - cz) ** 2; if (e < best) { best = e; this.neon = i; } }); if (this.neon >= 0) this.keep.copy(U.uNeonC.value[this.neon]);
    } }
    this.d.visible = !!quad && k > .01; this.dark.value = k * .93; if (this.neon >= 0) U.uNeonC.value[this.neon].copy(this.keep).multiplyScalar(1 - .85 * k);
  }
}

// ═════════════════════════════════════════════ FINDING THE WAY ═════════════════════════════════════════════
// A one-metre grid over the whole square: where a body fits, where a scene has room, and how to walk from one to the other.
const GX = -66, GZ = -238, GW = 146, GH = 490, inGrid = (i, j) => i >= 0 && j >= 0 && i < GW && j < GH;

let MAP = null; // where a body fits: the map everybody shares (paths.js)
const _g = { x: 0, z: 0, nx: 0, nz: 0 };
class Way {
  /** line: [[x, z], ...]. Its corners become as round as the place allows; off: beside the line, but only where there is room. */
  constructor(line, off = 0, done = false) {
    let P = line; if (!done && MAP && line.length > 2) P = MAP.round(line, 1.2).pts; else P = line.filter((p, i) => !i || Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) > .02); if (P.length < 2) P = [P[0], [P[0][0] + .02, P[0][1]]];
    this.P = P; this.c = [0]; for (let i = 1; i < P.length; i++) this.c.push(this.c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); this.len = this.c[P.length - 1]; this.off = off; this.fit = off ? this.side(off) : null; this.a = this.b = 0; this.near = false; // near: in step beside another from the first metre on, and close behind where two do not fit
  }
  /** The bare line. Fills _g, with the direction to the side. */
  raw(s) {
    const c = this.c, P = this.P; let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; } const l = c[hi] - c[lo] || 1e-6, k = (s - c[lo]) / l, a = P[lo], b = P[hi];
    _g.x = a[0] + (b[0] - a[0]) * k; _g.z = a[1] + (b[1] - a[1]) * k; _g.nx = -(b[1] - a[1]) / l; _g.nz = (b[0] - a[0]) / l; return _g;
  }
  /** How much (0..1) of d metres to the side there is room for, every half metre. both: on either side. */
  side(d, both = false) {
    const n = Math.max(1, Math.ceil(this.len / .5)), F = new Float32Array(n + 1), S = both ? [1, -1] : [1];
    for (let i = 0; i <= n; i++) { const g = this.raw(this.len * i / n); for (const f of [1, .65, .35]) if (!MAP || S.every((q) => MAP.free(g.x + g.nx * d * q * f, g.z + g.nz * d * q * f, .32) && MAP.free(g.x + g.nx * d * q * f * .5, g.z + g.nz * d * q * f * .5, .28))) { F[i] = f; break; } }
    for (let i = 1; i <= n; i++) F[i] = Math.min(F[i], F[i - 1] + .25); for (let i = n - 1; i >= 0; i--) F[i] = Math.min(F[i], F[i + 1] + .25); return F;
  }
  room(F, s) { const u = clamp(s / this.len) * (F.length - 1), i = Math.min(F.length - 2, Math.floor(u)); return lerp(F[i], F[i + 1], u - i); }
  at(s, o) { s = clamp(s, 0, this.len); const k = this.off ? this.room(this.fit, s) * Math.min(1, this.near ? 1 : s / 2, (this.len - s) / 2) : 0, g = this.raw(this.near ? Math.max(0, s - (1 - k) * .55) : s); o.x = g.x; o.z = g.z; if (this.off) { const f = this.off * k; o.x += g.nx * f; o.z += g.nz * f; } return o; }
}
const _p = { x: 0, z: 0 }, _q = { x: 0, z: 0 };
const lengthOf = (L) => { let d = 0; for (let i = 1; i < L.length; i++) d += Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]); return d; };

class Ground {
  constructor(ctx, walkers) {
    const n = GW * GH, solid = this.solid = new Uint8Array(n), cost = this.cost = new Uint8Array(n), busy = new Uint8Array(n), c = ctx.collide;
    this.g = new Float32Array(n); this.from = new Int32Array(n); this.mark = new Int32Array(n); this.gen = 0; this.lanes = LANES.map(([, line, half]) => [line, half]);
    const still = []; const a = { hide: false }, b = { hide: false }; for (const w of walkers) { if (w.home) { still.push([w.home[0], w.home[1]]); continue; } if (w.loop) continue; a.y = b.y = 0; a.hide = b.hide = false; w.at(1000, a); w.at(1043, b); if (!a.hide && Math.hypot(a.x - b.x, a.z - b.z) < .02) still.push([a.x, a.z]); } this.still = still;
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = GX + i + .5, z = GZ + j + .5, k = j * GW + i, st = STREETS.find((s) => Math.abs(z - s.z) < s.half); let no = x > AVE.x0 - .1 && x < AVE.x1 + .1;
      if (!no && !st && (x < westLine(z) + .4 || x > eastLine(z) - .4)) no = true;
      if (!no && x > TKTS.x0 - .4 && x < TKTS.x1 + .4 && z < TKTS.zFront + .3 && z > TKTS.zBack - .4) no = true;
      if (!no) { _p.x = x; _p.z = z; c.resolve(_p, .40); no = Math.abs(_p.x - x) + Math.abs(_p.z - z) > .02; }
      if (no) { solid[k] = busy[k] = 1; continue; }
      const L = this.lane(x, z); if (L.d < 1.2) cost[k] = 1;
      if (L.d < L.half || st && Math.abs(z - st.z) < st.road + .3 || STREETS.some((s) => crossZ(s).some((q) => Math.abs(z - q) < 1.6)) || still.some((q) => Math.hypot(q[0] - x, q[1] - z) < 1.2)) busy[k] = 1;
    }
    for (let j = 1; j < GH - 1; j++) for (let i = 1; i < GW - 1; i++) { const k = j * GW + i; if (!solid[k] && (solid[k - 1] || solid[k + 1] || solid[k - GW] || solid[k + GW])) cost[k] += 2; }
    // Room to work: distance to the nearest thing in the way.
    const R = this.room = new Float32Array(n); for (let k = 0; k < n; k++) R[k] = busy[k] ? 0 : 99; const rel = (k, m, d) => { if (R[m] + d < R[k]) R[k] = R[m] + d; };
    for (let j = 1; j < GH; j++) for (let i = 1; i < GW - 1; i++) { const k = j * GW + i; rel(k, k - 1, 1); rel(k, k - GW, 1); rel(k, k - GW - 1, 1.414); rel(k, k - GW + 1, 1.414); }
    for (let j = GH - 2; j >= 0; j--) for (let i = GW - 2; i > 0; i--) { const k = j * GW + i; rel(k, k + 1, 1); rel(k, k + GW, 1); rel(k, k + GW + 1, 1.414); rel(k, k + GW - 1, 1.414); }
  }
  /** Nearest walking lane: distance to its middle, half width, and the point on it. */
  lane(x, z) {
    let d = 1e9, half = 0, lx = 0, lz = 0;
    for (const [line, h] of this.lanes) for (let i = 0; i < line.length - 1; i++) { const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)), px = a[0] + dx * t, pz = a[1] + dz * t, e = Math.hypot(x - px, z - pz); if (e - h < d - half) { d = e; half = h; lx = px; lz = pz; } }
    return { d, half, x: lx, z: lz };
  }
  free(x, z) { const i = Math.floor(x - GX), j = Math.floor(z - GZ); return inGrid(i, j) && !this.solid[j * GW + i]; }
  snap(x, z) { const i = Math.floor(x - GX), j = Math.floor(z - GZ); for (let r = 0; r < 6; r++) { let best = -1, bd = 1e9; for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) { if (Math.max(Math.abs(u), Math.abs(v)) !== r || !inGrid(i + u, j + v)) continue; const k = (j + v) * GW + i + u; if (this.solid[k]) continue; const d = Math.hypot(GX + i + u + .5 - x, GZ + j + v + .5 - z); if (d < bd) { bd = d; best = k; } } if (best >= 0) return best; } return -1; }
  clear(a, b) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(l / .35); for (let i = 1; i < n; i++) if (!this.free(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false; return true; }
  /** Walkable line from a to b, or null. */
  path(a, b) {
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 14 && MAP.line(a[0], a[1], b[0], b[1], .36, false)) return [a, b];
    const s = this.snap(a[0], a[1]), e = this.snap(b[0], b[1]); if (s < 0 || e < 0) return null; const { g, from, mark, solid, cost } = this, gen = ++this.gen, ex = e % GW, ey = (e / GW) | 0, hk = [], hf = [];
    const h = (k) => { const u = Math.abs(k % GW - ex), v = Math.abs(((k / GW) | 0) - ey); return Math.max(u, v) + .414 * Math.min(u, v); };
    const push = (k, f) => { let i = hk.length; hk.push(k); hf.push(f); while (i) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hk[i] = hk[p]; hf[i] = hf[p]; i = p; } hk[i] = k; hf[i] = f; };
    const pop = () => { const top = hk[0], k = hk.pop(), f = hf.pop(), n = hk.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && hf[c + 1] < hf[c]) c++; if (hf[c] >= f) break; hk[i] = hk[c]; hf[i] = hf[c]; i = c; } hk[i] = k; hf[i] = f; } return top; };
    g[s] = 0; from[s] = -1; mark[s] = gen; push(s, h(s)); let left = 26000, hit = false;
    while (hk.length && left--) {
      const k = pop(); if (k === e) { hit = true; break; } const i = k % GW, j = (k / GW) | 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v || !inGrid(i + u, j + v)) continue; const m = k + v * GW + u; if (solid[m] || u && v && (solid[k + u] || solid[k + v * GW])) continue; const w = g[k] + (u && v ? 1.414 : 1) * (1 + cost[m] * .45); if (mark[m] !== gen || w < g[m] - 1e-4) { mark[m] = gen; g[m] = w; from[m] = k; push(m, w + h(m)); } }
    }
    if (!hit) return null;
    const cells = []; for (let k = e; k >= 0; k = from[k]) cells.push([GX + k % GW + .5, GZ + ((k / GW) | 0) + .5]); cells.reverse(); const pts = [a, ...cells.slice(1, -1), b], out = [a];
    // Pulled tight, wherever a whole body gets through. Where not even the next step is free (a thin pole between two cells) the finer map finds the way round it.
    const fits = (p, q, r) => MAP.line(p[0], p[1], q[0], q[1], r, false);
    for (let i = 0; i < pts.length - 1;) {
      let j = i, miss = 0; for (let q = i + 1; q < pts.length && miss < 5; q++) if (fits(pts[i], pts[q], q === i + 1 ? .32 : .42)) { j = q; miss = 0; } else miss++;
      if (j === i) { j = Math.min(pts.length - 1, i + 3); const d = MAP.path(pts[i][0], pts[i][1], pts[j][0], pts[j][1], { avenue: false, max: 1500 }); if (d) { out.push(...d.slice(1)); i = j; continue; } j = i + 1; }
      out.push(pts[j]); i = j;
    } return out;
  }
}

/** Height underfoot, with kerbs and the red steps softened into a stride, and the subway stairs going down. */
function footY(x, z) {
  for (const s of SUBWAYS) if (Math.abs(x - s.x) < .8 && z > s.z0 && z < s.z1) return CURB - Math.min(2.6, (s.dir > 0 ? z - s.z0 : s.z1 - z) * .5375);
  return (groundY(x, z) * 2 + groundY(x - .2, z) + groundY(x + .2, z) + groundY(x, z - .22) + groundY(x, z + .22)) / 6;
}

// ---------------------------------------------------------------- doors and stairs people come from and go to
// Bay plans copied from the shopfronts in west.js and east.js: [building, wall, from u, length (0 = whole wall), bay, kinds] and [building, wall, pier width, plan].
const WEST_BAYS = [['ts3', 1, 2.6, 53.4, 5.6, 'wwdww'], ['paramount', 1, 0, 23, 5.7, 'wdww'], ['paramount', 1, 39, 23, 5.7, 'wwdw'], ['astor', 1, 0, 0, 6.2, 'wdwwdwwdww'], ['marriott', 1, 0, 0, 6.4, 'wwdwwddwwd'], ['w46a', 1, 0, 0, 5.1, 'wdww'], ['w46b', 1, 0, 0, 5.4, 'wdww'], ['w46c', 1, 0, 0, 5.2, 'wwdw'], ['ms1585', 1, 0, 0, 6.2, 'wwdwwddwwd']];
const EAST_BAYS = [['ts4', 3, 1.1, '|gvd|vgv|l|vgv|dvv|'], ['b1500', 3, 1.3, '|vvd|vgv|l|gvg|dVv|'], ['bowtie', 3, 1.7, '|vvv|vglgv|vvv|'], ['b1540', 3, 1.4, '|dvv|vgv|l|vVv|gd|'], ['miller', 3, 1.1, '|vdv|vv|'], ['palace', 3, 1.2, '|vvv|lll|dvv|'], ['e47', 3, 1.25, '|vdv|vvv|l|vv|gdv|'], ['e47', 0, 1.25, '|vvv|dv|vgv|s|']];
function findExits(way) {
  const out = [], put = (id, w, u, W, dep) => {
    const P = BUILDINGS[id].poly, a = P[w], c = P[(w + 1) % P.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), tx = (c[0] - a[0]) / l, tz = (c[1] - a[1]) / l, nx = -tz, nz = tx, x = a[0] + tx * u, z = a[1] + tz * u, q = (o, d) => [x + tx * o + nx * d, z + tz * o + nz * d], node = q(W * .4, 1.35);
    if (!way.free(node[0], node[1])) return; out.push({ side: x < 0 ? -1 : 1, x: node[0], z: node[1], node, inner: [q(W * .5, -dep - .75), q(W * .5, -dep), q(W * .45, .1)], toLeaf: .75, door: { hx: x + tx * W, hz: z + tz * W, y: groundY(node[0], node[1]) + .02, tx: -tx, tz: -tz, nx, nz, W, dep } });
  };
  for (const [id, w, u0, L, bay, kinds] of WEST_BAYS) { const P = BUILDINGS[id].poly, a = P[w], c = P[(w + 1) % P.length], len = L || Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.round(len / bay)), bw = len / n; for (let i = 0; i < n; i++) if (kinds[i % kinds.length] === 'd') put(id, w, u0 + (i + .5) * bw, bw > 4.4 ? 1.02 : .82, 1.26); }
  for (const u of [29.55, 32.45]) put('paramount', 1, u, 1.4, 1.5);
  for (const [id, w, pw, pat] of EAST_BAYS) {
    const P = BUILDINGS[id].poly, a = P[w], c = P[(w + 1) % P.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]), FIX = { d: 2.5, l: 4.8, s: 3.2 }, FLEX = { v: 1, V: 1.6, g: 1, w: .7 }; let fix = 0, flex = 0, prev = '|'; const it = [];
    for (const k of pat) { if (k !== '|' && prev !== '|') { it.push(['.', .22]); fix += .22; } if (k === '|') { it.push([k, pw]); fix += pw; } else if (FIX[k]) { it.push([k, FIX[k]]); fix += FIX[k]; } else { it.push([k, -FLEX[k]]); flex += FLEX[k]; } prev = k; }
    const unit = (len - fix) / Math.max(flex, .01); let x = 0; for (const [k, v] of it) { const wd = v < 0 ? -v * unit : v; if (k === 'd') put(id, w, x + wd / 2, 1.2, 1.12); else if (k === 'l') { put(id, w, x + wd * .25, 1.16, .82); put(id, w, x + wd * .75, 1.16, .82); } x += wd; }
  }
  for (const s of SUBWAYS) { const top = s.dir > 0 ? s.z0 : s.z1, node = [s.x, top - s.dir * 1.2]; out.push({ side: s.x < 0 ? -1 : 1, x: node[0], z: node[1], node, inner: [[s.x, top + s.dir * 5.5], [s.x, top - s.dir * .25]], toLeaf: 0, door: null }); }
  return out;
}

// ═════════════════════════════════════════════ PEOPLE IN A SCENE ═════════════════════════════════════════════
// What stands in for a clip nobody has drawn (yet).
const ALT = {
  run: 'walk', sit: 'stand', film: 'look', phone: 'stand', point: 'look', argue: 'look', dance: 'look', cower: 'stand', grab: 'look', aim: 'stand', fire: 'stand', hurt: 'stand', fall: 'stand', dead: 'stand', handsUp: 'stand',
  jog: 'run', run2: 'run', run3: 'run', runPanic: 'run', runLookBack: 'run', skid: 'hurt', trip: 'hurt', fall2: 'fall', fall3: 'fall', dead2: 'dead', dead3: 'dead', hurt2: 'hurt', hurt3: 'hurt', bumpL: 'hurt', bumpR: 'hurt', startle: 'hurt', startle2: 'startle', jumpBack: 'startle', cower2: 'cower',
  stand2: 'stand', stand3: 'stand', stand4: 'stand', look2: 'look', look3: 'look', talkA: 'argue', talkB: 'argue', talkC: 'argue', talkD: 'argue', rage: 'argue', angryArms: 'argue', handStop: 'argue', shrug: 'h_wring', listen: 'stand', laugh: 'h_clap', applaud: 'h_clap', waveHi: 'h_wave', hail: 'h_wave', hail2: 'hail', pointSign: 'point',
  phoneCall: 'phone', photo: 'film', selfie: 'film', foldArms: 'stand', tapFoot: 'waitWatch', rub: 'waitHands', lookUp: 'look', wallLean: 'stand', window: 'look', tieShoe: 'h_pick', checkBag: 'look', yawn: 'stand', stretch: 'stand', scratch: 'stand', sneeze: 'stand',
  patPockets: 'stand', neckRoll: 'stand', fixHair: 'stand', fixCoat: 'stand', stampCold: 'stand', drink: 'stand', eatSnack: 'stand', crumbs: 'look', readMap: 'look', limber: 'stretch', nodAlong: 'listen', talkE: 'argue', whisper: 'argue', waveBig: 'h_wave', blowKiss: 'h_wave', tipHat: 'h_bow', lowPhoto: 'film', dance3: 'dance', groove: 'dance',
};
const known = (K, c) => { for (let q = c, i = 0; q && i < 5; i++, q = ALT[q]) if (K.clips[q]) return q; return /walk|hurry/i.test(c) ? 'walk' : 'stand'; };
const strideOf = (K, c) => K.clips[c].stride || (c === 'run' ? K.runStride || 2.55 : K.stride);
/** The walk that suits this speed and this person, from the moods people.js gives them. */
const GAITS = ['walk', 'walkEasy', 'walkBrisk', 'walkHeavy', 'walkProud', 'walkLight', 'walkPockets', 'walkTired', 'hurryLate'];
const gaitFor = (K, v, taste) => { let best = 'walk', score = -1; GAITS.forEach((m, i) => { const c = K.clips[m]; if (!c || !c.stride) return; const q = (c.stride / c.dur - v) / .15, n = (.02 + Math.exp(-q * q)) * (.4 + frac(taste * 7.31 + i * .382)); if (n > score) { score = n; best = m; } }); return best; };
const blank = () => ({ x: 0, y: 0, z: 0, yaw: 0, clip: 'stand', phase: 0, clip2: null, phase2: 0, mix: 0, hide: false, s: 1, lean: 0, pin: false, gaze: null, gazeK: 0 });

/** Exactly there, whatever else is near: seated, down, holding on to somebody, up on something. */
const PINNED = new Set(['sit', 'grab', 'dead', 'dead2', 'dead3', 'wallLean', 'h_seat', 'h_hug', 'h_drum', 'h_statue', 'h_spin', 'h_cuffs', 'h_cuffs_walk', 'h_shove', 'h_elbow_walk', 'h_holdon_walk']);
/** What a stay turns into once it is clear how long it lasts, with whom, and whether the hands are free. main: loops; side: something short in between, loops or not. */
function takes(g, a, row) {
  const free = a.free(g.u0, g.u1);
  switch (g.name) {
    case 'stand': return !free ? { main: ['stand', 'waitShift'], side: ['look', 'look2'] } : g.with ? { main: row ? ['listen', 'stand', 'stand2', 'stand3'] : ['listen', 'nodAlong', 'stand', 'stand2', 'stand3'], side: row ? ['foldArms', 'waitShift', 'shrug'] : ['foldArms', 'waitShift', 'laugh', 'shrug'] } : { main: ['stand', 'stand2', 'stand3', 'stand4', 'waitShift'], side: ['look2', 'foldArms', 'tapFoot', 'scratch', 'checkBag', 'yawn', 'stretch', 'waitWatch', 'rub', 'lookUp', 'sneeze', 'patPockets', 'neckRoll', 'fixHair', 'fixCoat', 'stampCold', 'drink'] };
    case 'look': return free ? { main: ['look', 'look2', 'look3'], side: ['foldArms', 'stand3', 'scratch'] } : { main: ['look', 'look2', 'look3'], side: ['stand'] };
    case 'argue': return !free ? { main: ['argue', 'talkB', 'talkA'], side: ['stand'] } : row ? { main: ['argue', 'rage', 'talkB', 'talkD'], side: ['angryArms', 'handStop', 'foldArms'] } : { main: ['talkA', 'talkB', 'talkC', 'talkD', 'talkE', 'argue'], side: ['laugh', 'listen', 'shrug'] };
    case 'phone': return { main: [free && a.die(5) < .45 ? 'phoneCall' : 'phone'], whole: true };
    case 'film': return { main: ['film', 'photo'], side: free ? ['film', 'lowPhoto'] : ['film'] };
    case 'dance': return free ? { main: ['dance', 'dance2', 'dance3', 'groove'], side: ['groove'] } : null;
    case 'cower': return { main: ['cower', 'cower2'], whole: true };
    case 'h_clap': return { main: ['h_clap'], side: ['applaud', 'laugh'] };
    case 'h_wring': return { main: ['h_wring'], side: ['shrug', 'scratch'] };
    case 'h_wave': { const c = a.K.clips.waveHi, n = g.u1 - g.u0; return c && c.once && n > c.dur * .9 && n < c.dur + 1.1 && a.die(6) < .55 ? { main: ['waveHi'], whole: true } : null; }
  } return null;
}
const nearer = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** One person's part: a list of stays and walks on the scene's own clock. */
class Actor {
  constructor(scene, person, s) {
    this.scene = scene; this.person = person; this.K = PEOPLE[person]; this.s = s; this.segs = []; this.i = 0; this.o = blank(); this.beat = scene.rnd(); this.v = scene.R(1.12, 1.52); this.cur = { u: 0, x: 0, z: 0, yaw: 0 }; this.doors = []; this.x = undefined; this.z = undefined; this.fresh = true;
    this.no = scene.cast.length + 1; this.held = []; this.busy = false; this.dist = 0; this.tilt = 0; this.eye = { x: 0, y: 0, z: 0 }; this.last = { x: 0, y: 0, z: 0, yaw: 0, t: -1e9 }; this.scared = false; this.gone = false; this.calm = false;
    const C = this.K.clips; this.down = fallen(C, this.die(1)); this.trot = kin(C, 'run', this.die(2)); this.flat = kin(C, 'runPanic', this.die(3));
  }
  /** 0..1, the same on every machine, without touching the scene's own row of chances. */
  die(k) { return dice(this.scene.seed % 9973, this.no, k); }
  dur(c) { return this.K.clips[known(this.K, c)].dur; }
  /** Are both hands free all that time? */
  free(u0, u1) { if (this.busy) return false; for (const h of this.held) if (h.u0 < u1 && h.u1 > u0) return false; return true; }
  _move(way, o = {}) {
    const run = !!o.run, v = (o.v || (run ? 3.7 + this.beat * .7 : this.v)) * (o.v && !run && !o.even && !o.off ? .96 + .08 * this.die(this.segs.length + 20) : 1), clip = known(this.K, o.clip || (run ? (this.scared ? this.flat : v < 3.25 && this.K.clips.jog && this.die(4) < .7 ? 'jog' : this.trot) : gaitFor(this.K, v, this.beat))), e = run ? .5 : .38, ei = o.fi ? 0 : e, eo = o.fo ? 0 : e, s0 = o.s0 || 0, L = Math.max(.05, (o.s1 ?? way.len) - s0), T = L / v + (ei + eo) / 2, C = this.K.clips;
    const g = { move: true, name: clip, way, s0, L, v, T, ei, eo, clip, stride: strideOf(this.K, clip) * this.s, glide: o.glide || 0, weave: o.weave || 0, wide: o.weave ? way.side(o.weave, true) : null, fade: o.fade || .32, dy0: o.dy0 || 0, dy1: o.dy1 || 0, pin: !!o.pin, back: o.rev ? -1 : 1, u0: 0, u1: T, yaw0: this.cur.yaw, lap: null, sp: null, over: null, odds: 0, sides: null };
    if (!o.clip && !run && C[clip + 'L'] && C[clip + 'R']) g.sides = C[clip + 'Up'] ? [clip + 'L', clip + 'R', clip + 'Up'] : [clip + 'L', clip + 'R']; // glances on the way
    if (run && this.scared && C.runLookBack && clip !== 'jog') { g.over = 'runLookBack'; g.odds = .4; } if (v > 2.4) { this._pace(g); g.u1 = g.T; } return g;
  }
  /** Who runs needs a few steps to get going and is slower in a bend: seconds gone (lap) and speed (sp) at every half metre. */
  _pace(g) {
    const n = Math.max(2, Math.ceil(g.L / .5)), d = g.L / n, V = new Float32Array(n + 1), T = new Float32Array(n + 1), W = g.way, head = (s) => { W.at(s - .5, _p); W.at(s + .5, _q); return Math.atan2(_q.x - _p.x, _q.z - _p.z); };
    for (let i = 0; i <= n; i++) { const s = g.s0 + d * i; V[i] = g.v * (1 - .42 * ss(.2, 1.2, Math.abs(nearer(head(s + .5) - head(s - .5))))); } if (g.ei) V[0] = Math.min(V[0], .9); if (g.eo) V[n] = Math.min(V[n], .9);
    for (let i = 0; i < n; i++) V[i + 1] = Math.min(V[i + 1], Math.sqrt(V[i] * V[i] + 8.4 * d)); for (let i = n; i > 0; i--) V[i - 1] = Math.min(V[i - 1], Math.sqrt(V[i] * V[i] + 10 * d));
    for (let i = 0; i < n; i++) T[i + 1] = T[i] + 2 * d / (V[i] + V[i + 1]); g.lap = T; g.sp = V; g.step = d; g.T = T[n];
  }
  /** Seconds until m metres of a move are done. */
  _when(g, m) { if (!g.lap) return m / g.v + g.ei / 2; const n = g.lap.length - 1, q = clamp(m / g.step, 0, n), i = Math.min(n - 1, Math.floor(q)); return lerp(g.lap[i], g.lap[i + 1], q - i); }
  _add(g, u0) {
    const n = g.u1 - g.u0, last = this.segs[this.segs.length - 1]; g.u0 = u0; g.u1 = u0 + n; this.segs.push(g); const e = this.cur; e.u = g.u1; if (!g.move) { e.yaw = g.yaw; if (g.go) { e.x += g.go[0]; e.z += g.go[1]; } return this; }
    g.ph0 = last && last.move ? last.ph0 + last.back * last.L / last.stride : this.beat; const E = g.s0 + g.L; g.way.at(E, _p); g.way.at(E - .4, _q); e.x = _p.x; e.z = _p.z; e.yaw = Math.atan2(_p.x - _q.x, _p.z - _q.z) + (g.back < 0 ? PI : 0); return this;
  }
  /** A place with room for a body, near the one that was meant. */
  fit(pt) { if (this.scene.raised || MAP.free(pt[0], pt[1], .3)) return pt; return MAP.snap(pt[0], pt[1], .36, 1.6) || pt; }
  /** Straight through from A to B, at pt at time U. halt { u, dur, clip, face }: everyone given the same halt stops at the same moment, wherever they are. */
  pass(U, pt, A, B, o = {}, halt = null) {
    pt = this.fit(pt); const way = new Way([...A.inner, ...this.scene.path(A.node, pt), ...this.scene.path(pt, B.node).slice(1), ...B.inner.slice().reverse()], o.off || 0); way.a = lengthOf([...A.inner, A.node]); way.b = lengthOf([...B.inner, B.node]); let m = 0, d = 1e9; for (let q = 0; q < way.len; q += .5) { way.at(q, _p); const e = Math.hypot(_p.x - pt[0], _p.z - pt[1]) - (o.off ? Math.abs(o.off) : 0); if (Math.abs(e) < d) { d = Math.abs(e); m = q; } } this.from = A; way.at(0, _p); way.at(.5, _q); const yaw0 = Math.atan2(_q.x - _p.x, _q.z - _p.z), v = o.v || (o.run ? 4 : this.v);
    const go = (q) => this._move(way, { even: true, ...o, v, ...q }), cut = halt ? m - v * (U - halt.u) : 0;
    if (halt && cut > 4 && cut < way.len - 4) { const g = go({ s1: cut, fi: true }); g.yaw0 = yaw0; this._add(g, U - m / v); this.until(halt.u + halt.dur, halt.clip, { face: halt.face }); const h = go({ s0: cut, fo: true }); h.yaw0 = this.cur.yaw; this._add(h, this.cur.u); }
    else { const g = go({ fi: true, fo: true }); g.yaw0 = yaw0; this._add(g, U - this._when(g, m)); }
    if (A.door) this.doors.push([A.door, this.segs[0].u0 + A.toLeaf / v]); if (B.door) this.doors.push([B.door, this.cur.u - B.toLeaf / v]); return this;
  }
  /** Come out of a door or up from the subway and arrive at pt at time U. */
  enter(U, pt, o = {}) {
    pt = this.fit(pt); const E = this.from = o.exit || this.scene.exit(o), line = this.scene.path(E.node, pt), way = new Way([...E.inner, ...line], o.off || 0); way.a = lengthOf([...E.inner, E.node]); const g = this._move(way, { fi: true, ...o }), u0 = U - g.T; way.at(0, _p); way.at(.5, _q); g.yaw0 = Math.atan2(_q.x - _p.x, _q.z - _p.z);
    if (E.door) this.doors.push([E.door, u0 + E.toLeaf / g.v]); return this._add(g, u0);
  }
  /** Begin on the spot, for people who step out of something. */
  begin(u, pt, yaw = 0) { this.cur = { u, x: pt[0], z: pt[1], yaw }; return this; }
  yawTo(f) { const c = this.cur; if (f == null) return c.yaw; if (typeof f === 'number') return f; const x = f.cur ? f.cur.x : f[0], z = f.cur ? f.cur.z : f[1]; return Math.hypot(x - c.x, z - c.z) < .05 ? c.yaw : Math.atan2(x - c.x, z - c.z); }
  /** Stay and do something. face: a point, a person, an angle; follow: keep turning after a person. go [x, z]: drift that far meanwhile, still facing the same way; keep: play this very clip. */
  do(clip, dur, o = {}) {
    let name = clip; if (clip === 'fall') clip = this.down[0]; else if (clip === 'dead') clip = this.down[1]; else if (clip === 'hurt' && !o.keep) clip = kin(this.K.clips, 'hurt', this.die(this.segs.length + 40));
    const c = known(this.K, clip), C = this.K.clips[c], n = dur == null ? C.dur : dur, yaw0 = this.cur.yaw, f = o.face ?? o.follow, yaw = this.yawTo(f), d = Math.abs(nearer(yaw - yaw0)); if (o.keep) name = null;
    return this._add({ name, clip: c, len: C.dur, once: !!C.once, rate: o.rate || .93 + this.beat * .14, x: this.cur.x, z: this.cur.z, yaw0, yaw, turn: .32 + d * .26, follow: o.follow || null, with: f && f.segs && f !== this ? f : null, go: o.go || null, pin: !!o.pin, fade: o.fade || .34, dy: o.dy || 0, u0: 0, u1: Math.max(.02, n) }, this.cur.u);
  }
  until(U, clip = 'stand', o) { return U > this.cur.u + .02 ? this.do(clip, U - this.cur.u, o) : this; }
  /** Walk on. at: leave in time to arrive then. line: straight, without looking for a way round (unless something stands there). */
  to(pt, o = {}) {
    const c = this.cur, a = [c.x, c.z]; if (Math.hypot(pt[0] - a[0], pt[1] - a[1]) < .06) return this; let line = null;
    if (!o.line) line = this.scene.path(a, pt = this.fit(pt)); else if (o.dy0 || o.dy1 || this.scene.raised || MAP.line(a[0], a[1], pt[0], pt[1], .26)) line = [a, pt];
    else if (o.rev) { const k = Math.max(0, MAP.c.sweep(a[0], a[1], pt[0], pt[1], .28) - .05); pt = [lerp(a[0], pt[0], k), lerp(a[1], pt[1], k)]; line = [a, pt]; } // backwards only as far as there is room
    else line = this.scene.H.ground.path(a, pt = this.fit(pt)) || [a, pt];
    if (Math.hypot(pt[0] - a[0], pt[1] - a[1]) < .06) return this; const g = this._move(new Way(line, o.off || 0), o); if (o.at != null) this.until(o.at - g.T, o.idle || 'stand'); g.yaw0 = this.cur.yaw; return this._add(g, this.cur.u);
  }
  along(pts, o = {}) { const c = this.cur, line = [[c.x, c.z]]; for (const p of pts) line.push(...this.scene.path(line[line.length - 1], this.fit(p)).slice(1)); return this._add(this._move(new Way(line, o.off || 0), o), c.u); }
  /** Go back into the city. */
  leave(o = {}) {
    const E = o.exit || (o.back ? this.from : this.scene.exit(o)), c = this.cur, way = new Way([...this.scene.path([c.x, c.z], E.node), ...E.inner.slice().reverse()], o.off || 0); way.b = lengthOf([...E.inner, E.node]); const g = this._move(way, { fo: true, ...o }); g.to = E; g.off = o.off || 0; this._add(g, c.u); if (E.door) this.doors.push([E.door, this.cur.u - E.toLeaf / g.v]); return this;
  }
  /** Out of the scene at a's side: his line, his step. Comes after a.leave(). */
  beside(a, off, o = {}) { const h = a.segs[a.segs.length - 1], way = new Way(h.way.P, off, true); way.near = true; way.b = h.way.b; this.until(h.u0, 'stand', { face: a }); const g = this._move(way, { fo: true, v: h.v, even: true, ...o }); g.to = h.to; g.off = off; return this._add(g, this.cur.u); }
  get end() { return this.segs.length ? this.segs[this.segs.length - 1].u1 : 0; }
  get start() { return this.segs.length ? this.segs[0].u0 : 0; }

  /** Long stays become what a real person does with them: another stance, a scratch, folded arms, a laugh. Never the same twice in a row. */
  recast(row) {
    const out = [], C = this.K.clips; let last = '', n = 100; const pick = (L) => { let k = 0; for (const c of L) if (C[c] && c !== last) k++; if (!k) return null; k = Math.min(k - 1, Math.floor(this.die(n++) * k)); for (const c of L) if (C[c] && c !== last && k-- === 0) return c; return null; };
    for (const g of this.segs) {
      const P = g.move || g.go || !g.name || g.u1 - g.u0 < 1 ? null : takes(g, this, row); if (!P) { out.push(g); last = g.clip; continue; }
      const U = g.u1, base = g.clip, rate = g.rate; let u = g.u0, first = true;
      for (let k = 0; k < 60 && U - u > .02; k++) {
        const left = U - u; let c = null, len = left;
        if (!P.whole && !first && left > 3 && this.die(n++) < .42) { c = pick(P.side); if (c && C[c].once) { len = C[c].dur; if (len > left - .7) c = null; } }
        if (!c) { c = pick(P.main) || base; len = left; } if (!C[c].once && !P.whole && left > 5.4) { len = 2.8 + this.die(n++) * 2.8; if (left - len < 1.3) len = left; }
        const q = first ? g : { ...g, yaw0: g.yaw, turn: 1e-6, fade: .4, go: null }; q.clip = c; q.len = C[c].dur; q.once = !!C[c].once; q.rate = rate; q.u0 = u; q.u1 = len >= left - 1e-6 ? U : u + len; out.push(q); u = q.u1; last = c; first = false;
      }
    } this.segs = out; this.i = 0;
  }

  /** Metres done at time u. */
  _s(g, u) {
    const w = clamp(u - g.u0, 0, g.T), v = g.v; if (g.lap) { const T = g.lap; let lo = 0, hi = T.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= w) lo = m; else hi = m; } const d = T[hi] - T[lo] || 1e-6, q = w - T[lo]; return g.step * lo + g.sp[lo] * q + (g.sp[hi] - g.sp[lo]) / d * q * q / 2; }
    if (g.ei && w < g.ei) return v * w * w / (2 * g.ei); if (g.eo && w > g.T - g.eo) { const r = g.T - w; return g.L - v * r * r / (2 * g.eo); } return v * (w - g.ei / 2);
  }
  _phase(g, u) { if (g.move) return g.glide ? u / g.glide : g.ph0 + g.back * (this._s(g, Math.min(u, g.u1)) / g.stride + Math.max(0, u - g.u1) * .3); return g.once ? clamp((u - g.u0) / g.len) : u / g.len * g.rate + this.beat; }
  /** Place and heading only. */
  spot(u, o) {
    const S = this.segs, n = S.length; if (!n) return false; let i = this.i; if (i >= n || u < S[i].u0) i = 0; while (i < n - 1 && u >= S[i].u1) i++; this.i = i; const g = S[i], w = u - g.u0; this.tilt = 0;
    if (g.move) {
      const s = this._s(g, Math.min(u, g.u1)), W = g.way, S0 = g.s0 + s; this.dist = S0; W.at(S0 - .45, _p); W.at(S0 + .45, _q); W.at(S0, o); let yaw = Math.atan2(_q.x - _p.x, _q.z - _p.z);
      const l0 = Math.hypot(o.x - _p.x, o.z - _p.z), l1 = Math.hypot(_q.x - o.x, _q.z - o.z); if (l0 > .3 && l1 > .3) this.tilt = -nearer(Math.atan2(_q.x - o.x, _q.z - o.z) - Math.atan2(o.x - _p.x, o.z - _p.z)) / .45 * g.v * g.v * .02; // into the bend
      if (g.weave) { const f = g.weave * W.room(g.wide, S0), a = s * .85 + this.beat * 6, k = f * Math.sin(a) * Math.min(1, s / 3, (g.L - s) / 3); o.x += Math.cos(yaw) * k; o.z -= Math.sin(yaw) * k; yaw += Math.cos(a) * f * .6; this.tilt += Math.sin(a) * f * g.v * g.v * .014; }
      if (g.back < 0) yaw += PI; o.yaw = turn(g.yaw0, yaw, ss(0, .45, w)); o.y = footY(o.x, o.z) + lerp(g.dy0, g.dy1, clamp(w / g.T));
    } else {
      o.x = g.x; o.z = g.z; if (g.go) { const k = ss(0, Math.min(1.2, (g.u1 - g.u0) * .85), w); o.x += g.go[0] * k; o.z += g.go[1] * k; }
      let yaw = g.yaw; if (g.follow) { const f = g.follow; if (f !== this && f.segs.length && !f.segs[f.i]?.follow) { f.spot(clamp(u, f.start, f.end), _h); if (Math.hypot(_h.x - g.x, _h.z - g.z) > .3) yaw = Math.atan2(_h.x - g.x, _h.z - g.z); } }
      o.yaw = turn(g.yaw0, yaw, ss(0, g.turn, w)); o.y = footY(o.x, o.z) + g.dy;
    }
    return true;
  }
  at(t, o) {
    const u = t - this.scene.T0, S = this.segs, n = S.length; o.lean = 0; o.pin = false; o.gaze = null; o.gazeK = 0; if (!n || u < S[0].u0 || u >= S[n - 1].u1) { o.hide = true; return; }
    o.hide = false; o.s = this.s; o.mix = 0; o.clip2 = null; this.spot(u, o); const i = this.i, g = S[i], w = u - g.u0; o.clip = g.clip; o.phase = this._phase(g, u);
    if (g.move) {
      const W = g.way, s = this.dist; o.lean = clamp(this.tilt, -.17, .17) * ss(0, .5, w); o.pin = g.pin || !!(g.dy0 || g.dy1) || s < W.a || W.b > 0 && s > W.len - W.b || PINNED.has(g.clip) || this.scene.raised && o.z < TKTS.zFront + .3;
      // Now and then a look at whoever walks along, over the shoulder, or at the street.
      if ((g.over || g.sides) && w > .6 && g.u1 - u > .6) { const q = Math.floor(u / 3.3), r = this.die(200 + mod(q, 500)), k = r < (g.over ? g.odds : .30) ? ss(.05, .6, u - q * 3.3) * ss(g.over === 'runLookBack' ? 1.5 : 3.2, g.over === 'runLookBack' ? 1.0 : 2.6, u - q * 3.3) : 0; if (k > .01) { o.clip2 = g.over || g.sides[Math.floor(r * 40) % g.sides.length]; o.phase2 = o.phase; o.mix = k; } }
    } else {
      o.pin = g.pin || !!g.dy || PINNED.has(g.clip) || this.scene.raised && o.z < TKTS.zFront + .3 || g.clip === this.down[0] && w > g.len * .55;
      const f = g.with && !g.go ? g.with.o : null; if (f && !f.hide && Math.hypot(f.x - o.x, f.z - o.z) < 14) { const e = this.eye; e.x = f.x; e.z = f.z; e.y = f.y + (/^dead|^sit$|^h_(seat|kneel|lace|pick|drum)/.test(f.clip) ? .75 : 1.56 * (f.s || 1)); o.gaze = e; o.gazeK = .85 * ss(.1, .7, w); }
    }
    if (i && w < g.fade) { const p = S[i - 1]; if (p.clip !== g.clip || p.once) { o.clip2 = p.clip; o.phase2 = this._phase(p, u); o.mix = 1 - ss(0, g.fade, w); } }
  }
  where(u) { const o = { x: 0, y: 0, z: 0, yaw: 0 }; this.spot(clamp(u, this.start, this.end), o); return o; }
  /** Drop everything and get away. Everybody in his own way: at once, after a moment's freeze, with hands up first, or crouching. */
  panic(u, r) {
    const S = this.segs, n = S.length; if (this.calm || this.gone || !n || u < S[0].u0 + .3 || u > S[n - 1].u1 - 1) return; const p = this.where(u), i = this.i, g = S[i]; if (/^fall|^dead|^run/.test(g.clip) || g.move && (g.dy0 || g.dy1)) return;
    this.gone = true; const keep = [S.slice(), this.cur, this.doors.slice(), g.u1]; S.length = i + 1; g.u1 = u; this.cur = { u, x: p.x, z: p.z, yaw: p.yaw }; this.doors = this.doors.filter((d) => d[1] < u);
    try {
      const h = this.die(90), C = this.K.clips; this.scared = true; if (g.dy) this.to([p.x + Math.sin(p.yaw) * .55, p.z + Math.cos(p.yaw) * .55], { line: true, dy0: g.dy, dy1: .001, v: 1.7 });
      if (h < .22) this.do(kin(C, 'startle', r), Math.min(.8, this.dur(kin(C, 'startle', r))), { keep: true }).do('stand', .5 + r * 1.2, { keep: true }); else if (h < .36) this.do('handsUp', 1.4 + r * 1.6); else if (h < .72) this.do(kin(C, 'cower', r), .5 + r * 2.4, { keep: true }); else this.do(kin(C, 'startle', r), .35 + r * .3, { keep: true });
      this.leave({ run: true, min: 9 });
    } catch { this.segs = keep[0]; g.u1 = keep[3]; this.cur = keep[1]; this.doors = keep[2]; this.scared = false; }
  }
}
const _f = { x: 0, y: 0, z: 0, yaw: 0 }, _h = { x: 0, y: 0, z: 0, yaw: 0 };

// ---------------------------------------------------------------- props that change hands
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s1 = new THREE.Vector3(), _s2 = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const BONE = { r: 0, l: 1, head: 2, chest: 3, root: 4 };
class Thing {
  constructor(type, tint, s) { this.type = type; this.tint = tint; this.s = s; this.keys = []; this.off = Infinity; this.set = false; this.shown = true; this.last = null; }
  /** From time u it is held or lies as `pose` says. blend: seconds to get there, arc: how high it flies, spin: tumbles on the way. */
  key(u, pose, { blend = .4, arc = 0, spin = 0 } = {}) { this.keys.push({ u, pose, blend, arc, spin }); return this; }
  hide(u) { this.off = u; return this; }
  matrix(u, M) {
    const K = this.keys; if (u < K[0].u || u >= this.off) return false; let i = K.length - 1; while (i && u < K[i].u) i--; const k = K[i]; if (!k.pose(u, M)) return false;
    const w = u - k.u; if (i && w < k.blend && K[i - 1].pose(u, _n)) { const q = w / k.blend, f = k.arc ? q : ss(0, 1, q); M.decompose(_v, _q1, _s1); _n.decompose(_w, _q2, _s2); _w.lerp(_v, f); _w.y += k.arc * 4 * q * (1 - q); _q2.slerp(_q1, f); if (k.spin) _q2.multiply(_q1.setFromEuler(_e.set(k.spin * TAU * q, 0, k.spin * 1.7 * q * (1 - q)))); M.compose(_w, _q2, _s2.lerp(_s1, f)); }
    if (this.s !== 1) M.scale(_s1.setScalar(this.s)); return true;
  }
}

// ═════════════════════════════════════════════ ONE SCENE ═════════════════════════════════════════════
// Written on its own clock: u = 0 is when the first person who matters arrives. Local x is to the performers' left, z toward the lane people pass on.
class Scene {
  constructor(H, type, site, seed, start) {
    this.H = H; this.type = type; this.seed = seed; this.rnd = rng(seed); this.x = site.x; this.z = site.z; this.yaw = site.yaw; this.site = site; this.cast = []; this.things = []; this.beats = []; this.hazards = []; this.smokes = []; this.solids = []; this.used = new Set(); this.done = 0; this.dim = null; this.T0 = start; this.start = start; this.paths = new Map(); this.shots = []; this.grips = [];
    const def = PLAY[type]; this.raised = def.at === 'steps'; def.make(this, this.p.bind(this)); this.finish(def); let u0 = 0, u1 = 0; for (const a of this.cast) if (a.segs.length) { u0 = Math.min(u0, a.start); u1 = Math.max(u1, a.end); } for (const t of this.things) { if (t.set) u1 = Math.max(u1, t.until || 0); if (t.car) u0 = Math.min(u0, t.car.from); } // a car drives up first, it never just stands there
    this.T0 = start - u0; this.stop = Math.max(u1, this.last || 0); this.beats.sort((a, b) => a.u - b.u); this.id = type + ':' + seed;
  }
  /** Everything has its time now: whoever has nothing in hand passes the long waits as people do, and those who leave side by side keep step and look at each other. */
  finish(def) {
    const straight = new Set(); for (const t of this.things) t.keys.forEach((k, i) => { const h = k.pose.who; if (!h) return; straight.add(k.pose); if (k.pose.hand !== 'head' && k.pose.hand !== 'root') h.held.push({ u0: k.u, u1: Math.min(t.off, i + 1 < t.keys.length ? t.keys[i + 1].u + .3 : 1e9), hand: k.pose.hand }); });
    for (const g of this.grips) if (!straight.has(g) && !g.spare) g.who.busy = true; // held in some more complicated way: a lead, one end of a banner
    if (!def.exact) for (const a of this.cast) a.recast(!!def.row);
    for (const a of this.cast) {
      const g = a.segs[a.segs.length - 1]; if (!g || !g.to || !g.off || g.over || !a.K.clips.walkTalkL || !/^walk|^hurry/.test(g.clip)) continue;
      const b = this.cast.find((q) => { if (q === a || !q.segs.length) return false; const h = q.segs[q.segs.length - 1]; return h.to === g.to && h.off * g.off < 0 && Math.abs(h.u0 - g.u0) < 1.2 && /^walk|^hurry/.test(h.clip); }); if (!b) continue;
      const h = b.segs[b.segs.length - 1], v = Math.min(g.v, h.v); for (const [p, q] of [[a, g], [b, h]]) { if (q.lap || q.v === v) continue; const door = p.doors[p.doors.length - 1]; q.v = v; q.T = q.L / v + (q.ei + q.eo) / 2; q.u1 = q.u0 + q.T; p.cur.u = q.u1; if (door && q.to.door === door[0]) door[1] = q.u1 - q.to.toLeaf / v; }
      g.over = g.off > 0 ? 'walkTalkL' : 'walkTalkR'; g.odds = .55;
    }
  }
  R(a, b) { return a + (b - a) * this.rnd(); }
  one(list) { return list[Math.floor(this.rnd() * list.length)]; }
  chance(p) { return this.rnd() < p; }
  p(x, z) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); return [this.x + x * c + z * s, this.z - x * s + z * c]; }
  path(a, b) { const key = (q) => Math.round(q[0] * 2) + ',' + Math.round(q[1] * 2), k = key(a) + '>' + key(b), hit = this.paths.get(k); if (hit) return [a, ...hit.slice(1, -1), b]; const l = this.H.ground.path(a, b); if (!l) throw new Error('no way through'); this.paths.set(k, l); return l; }
  /** A way in or out on this side of the avenue. dir: only north (-1) or south (1) of the scene; far: prefer distance. */
  exit({ min = 5, max = 75, dir = 0, not = null, far = false } = {}) {
    const side = this.x < 0 ? -1 : 1, L = this.H.exits.filter((e) => e.side === side && e !== not && (!dir || (e.z - this.z) * dir > 0)).map((e) => ({ e, d: Math.hypot(e.x - this.x, e.z - this.z) })).filter((q) => q.d > min && q.d < max).sort((a, b) => a.d - b.d); if (!L.length) { if (min > 1 || max < 150 || dir) return this.exit({ min: 0, max: 240, not }); throw new Error('no way out'); }
    return (far ? L[L.length - 1 - Math.floor(this.rnd() * Math.min(3, L.length))] : L[Math.floor(this.rnd() * Math.min(5, L.length))]).e;
  }
  /** Someone nobody else in this scene looks like. */
  who(kind = null, s = 0) { const L = kind ? this.H.kinds[kind] : this.rnd() < .5 ? this.H.kinds.man : this.H.kinds.woman; let k = this.one(L); for (let i = 0; i < 8 && (this.used.has(k) || k === this.H.avoid); i++) k = this.one(L); k = this.H.instead(k); this.used.add(k); const a = new Actor(this, k, s || this.R(.965, 1.035)); this.cast.push(a); return a; }
  prop(type, tint = null, s = 1) { const t = new Thing(type, tint, s); this.things.push(t); return t; }
  /** A hand (or head, chest, hips) in the world: as the crowd drew it last, carried on to this moment. Whoever is not on screen is worked out from the clip. */
  limb(a, j, M) {
    const C = this.H.ctx.crowd, b = a.body, o = a.o, L = a.last, dx = o.x - L.x, dz = o.z - L.z;
    if (C && C.bone && b && b.row === 0 && Math.abs(L.t - b.seen) < 1e-3 && Math.abs(dx) + Math.abs(dz) < 1.5 && C.bone(a, BONES[j], M)) {
      const e = M.elements, S = o.s || 1; let l = Math.hypot(e[0], e[1], e[2]) || 1; const x = e[0] / l, y = e[1] / l, z = e[2] / l; let X = e[4], Y = e[5], Z = e[6]; const d = X * x + Y * y + Z * z; X -= x * d; Y -= y * d; Z -= z * d; l = Math.hypot(X, Y, Z) || 1; X /= l; Y /= l; Z /= l;
      e[0] = x * S; e[1] = y * S; e[2] = z * S; e[4] = X * S; e[5] = Y * S; e[6] = Z * S; e[8] = (y * Z - z * Y) * S; e[9] = (z * X - x * Z) * S; e[10] = (x * Y - y * X) * S;
      const w = nearer(o.yaw - L.yaw), c = Math.cos(w), q = Math.sin(w), mx = b.m[12], mz = b.m[14]; _W.makeRotationY(w).setPosition(mx + dx - (mx * c + mz * q), o.y - L.y, mz + dz - (mz * c - mx * q)); return M.premultiply(_W);
    }
    boneMatrix(a.K, o, j, M); if (b && Math.abs(L.t - b.seen) < .3) { M.elements[12] += b.dx; M.elements[14] += b.dz; } return M;
  }
  /** Held: in hand 'r' or 'l', or on 'head' 'chest' 'root'. up keeps it level whatever the hand does. */
  hold(a, b = 'r', { up = false, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
    const j = BONE[b], grip = j < 2 ? -.088 : 0, sx = b === 'l' ? -.012 : b === 'r' ? .012 : 0, L = new THREE.Matrix4().compose(new THREE.Vector3(up ? 0 : x + sx, up ? 0 : y + grip, up ? 0 : z + (j < 2 ? .008 : 0)), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)), g = new THREE.Vector3();
    const fn = (u, M) => {
      const o = a.o; if (o.hide) return false; this.limb(a, j, M); if (!up) { M.multiply(L); return true; }
      g.set(sx, grip, .008).applyMatrix4(M); const s = Math.sin(o.yaw), c = Math.cos(o.yaw); g.x += x * c + z * s; g.y += y; g.z += -x * s + z * c; _q1.setFromEuler(_e.set(rx, o.yaw + ry, rz)); M.compose(g, _q1, _s1.set(1, 1, 1)); return true;
    }; fn.who = a; fn.hand = b; this.grips.push(fn); return fn;
  }
  /** A case on wheels behind them: on the ground, its handle in the hand. */
  tow(a, b = 'r') { const f = this.hold(a, b, { up: true, z: -.24, rx: .35 }), t = (u, M) => { if (!f(u, M)) return false; M.elements[13] = a.o.y + .02; return true; }; f.spare = true; t.who = a; t.hand = b; return t; }
  /** Lying or standing somewhere. */
  put(pt, { y = 0, ry = 0, rx = 0, rz = 0 } = {}) { const M0 = new THREE.Matrix4().compose(new THREE.Vector3(pt[0], footY(pt[0], pt[1]) + y, pt[1]), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, this.yaw + ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)); return (u, M) => { M.copy(M0); return true; }; }
  /** Rolls from pt along dir for dist metres after u0, slowing down. */
  roll(pt, dir, dist, u0, T, r) { return (u, M) => { const k = 1 - (1 - clamp((u - u0) / T)) ** 2, d = dist * k, x = pt[0] + Math.sin(dir) * d, z = pt[1] + Math.cos(dir) * d; M.compose(_v.set(x, footY(x, z) + r, z), _q1.setFromEuler(_e.set(d / r, dir, 0)), _s1.set(1, 1, 1)); return true; }; }
  cord(from, to) { const A = new THREE.Matrix4(), B = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(); return (u, M) => { if (!from(u, A) || !to(u, B)) return false; _v.setFromMatrixPosition(A); _w.setFromMatrixPosition(B); Z.subVectors(_w, _v); const l = Z.length() || .01; Z.divideScalar(l); X.set(Z.z, 0, -Z.x); if (X.lengthSq() < 1e-4) X.set(1, 0, 0); X.normalize(); Y.crossVectors(Z, X); M.makeBasis(X, Y, Z.multiplyScalar(l)).setPosition(_v); return true; }; }
  /** Strung between two people's right and left hands. */
  between(a, b, y = 0) { const A = this.hold(a, 'r', { up: true }), B = this.hold(b, 'r', { up: true }), P = new THREE.Matrix4(), Q = new THREE.Matrix4(); return (u, M) => { if (!A(u, P) || !B(u, Q)) return false; _v.setFromMatrixPosition(P); _w.setFromMatrixPosition(Q); const yaw = Math.atan2(-(_w.z - _v.z), _w.x - _v.x); M.compose(_v.add(_w).multiplyScalar(.5).setY(_v.y + y), _q1.setFromEuler(_e.set(0, yaw, 0)), _s1.set(1, 1, 1)); return true; }; }
  /** Something heavy that has to be there before anyone looks; it slips in and out only while unseen. */
  dress(type, pose, { until = 0, tint = null, s = 1 } = {}) { const t = this.prop(type, tint, s).key(-1e4, pose); t.set = true; t.shown = false; t.until = until; return t; }
  draw(u0, u1, r, { film = .35, share = .45, a = null, pt = null, look = null } = {}) { for (let u = u0; u < u1 - 2; u += 5) this.beats.push({ u, a, pt, look, r, share: share * .8, kind: 'watch', film }); return this; }
  /** The end of a show: those who watched clap, laugh or wave. */
  cheer(u, r, { a = null, pt = null, share = .8 } = {}) { this.beats.push({ u, a, pt, r, share, kind: 'cheer', film: 0 }); return this; }
  /** Something light in the wind: from one point to another, tumbling, lifted now and then. */
  blow(from, to, u0, T, h = .5, seed = 0, lie = -H) { return (u, M) => { const k = clamp((u - u0) / T), f = 1 - (1 - k) * (1 - k), x = lerp(from[0], to[0], f), z = lerp(from[1], to[1], f), y = h * Math.abs(Math.sin(k * PI * 2.5 + seed)) * (1 - k); M.compose(_v.set(x + Math.sin(k * 9 + seed) * .12 * (1 - k), footY(x, z) + .02 + y, z), _q1.setFromEuler(_e.set(lie + Math.sin(k * 11 + seed) * 1.1 * (1 - k), seed * 2 + k * 5, Math.sin(k * 8 + seed * 3) * .8 * (1 - k))), _s1.set(1, 1, 1)); return true; }; }
  /** How far along somebody's way [x, z] is, m metres after they set off for exit E from pt. */
  ahead(pt, E, m) { const w = new Way(this.path(pt, E.node)), o = w.at(Math.min(m, w.len * .6), { x: 0, z: 0 }); return [o.x, o.z]; }
  scare(u, r, { a = null, pt = null, kind = 'flee', share = .8 } = {}) { this.beats.push({ u, a, pt, r, share, kind, film: .15 }); return this; }
  risk(kind, how, u0, u1, r, level, { a = null, pt = null } = {}) { if (kind === 'free' && !this.chance(level + .35)) return this; this.hazards.push({ kind, how, u0, u1, r, level, a, pt }); return this; }
  smoke(u0, u1, src, { n = 7, life = 3, size = [.15, .8], rise = 1.8, drift = .35, col = [.30, .32, .40], a = .5, burst = false } = {}) { this.smokes.push({ u0, u1, src, n, life, size, rise, drift, col, a, burst }); return this; }
  solid(u0, u1, pt, r, th = null) { this.solids.push({ u0, u1, x: pt[0], z: pt[1], r, th }); return this; }
  bang(u, a, { r = 34, flash = true } = {}) { this.scare(u, r, { a }); const tip = this.hold(a, 'r', { y: -.26, z: .03 }); tip.spare = true; if (flash) this.smoke(u, u + .12, (o) => { o.pose = tip; return o; }, { n: 1, life: .12, size: [.05, .16], rise: 0, drift: 0, col: [3.2, 1.7, .6], a: .95, burst: true }); return this; }
  /** People who stop to see: in from the street, round the performers, and away again. */
  crowd(n, u0, u1, r, { arc = 2.3, clips = ['look', 'film', 'h_clap', 'look', 'stand', 'laugh', 'argue'], late = 14, face = null } = {}) {
    const out = []; for (let i = 0; i < n; i++) { const a = this.who(), k = n > 1 ? i / (n - 1) - .5 : 0, th = k * arc + this.R(-.12, .12), q = r + this.R(-.25, .55), U = u0 + this.R(0, late), c = this.one(clips); a.enter(U, this.p(Math.sin(th) * q, Math.cos(th) * q)); const f = face || [this.x, this.z]; a.do(c, this.R(5, 9), { face: f }); while (a.cur.u < u1 - 6) a.do(this.one(clips), this.R(5, 11), { face: f }); a.until(u1 + this.R(0, 5), 'stand', { face: f }).leave(); out.push(a); } return out;
  }
  /** Leashed animal trailing its owner. */
  dog(a, lag, side, tint, s = 1, hand = 'l') {
    const o = { x: 0, y: 0, z: 0, yaw: 0 }, legs = [[.060, .16], [-.060, .16], [.055, -.17], [-.055, -.17]], step = [0, PI, PI, 0], T = new THREE.Matrix4(), seen = { x: 0, z: 0, d: 0, go: 0, u: -1 };
    const body = (u, M) => { if (a.o.hide && u < a.start + lag || u > a.end + lag * .6) return false; a.spot(clamp(u - lag, a.start, a.end), o); if (seen.u !== u) { const d = Math.hypot(o.x - seen.x, o.z - seen.z); seen.go += ((d > .002 && d < 1 ? 1 : 0) - seen.go) * .12; seen.d += Math.min(d, 1); seen.x = o.x; seen.z = o.z; seen.u = u; } const q = seen.go, wag = Math.sin(u * 2.1 + lag * 9) * .22 * (1 - q), c = Math.cos(o.yaw), n = Math.sin(o.yaw), y = o.yaw + wag; M.compose(_v.set(o.x + side * c + n * .3, o.y + .008 * q * Math.sin(seen.d * 26), o.z - side * n + c * .3), _q1.setFromEuler(_e.set(0, y, 0)), _s1.set(1, 1, 1)); return true; };
    this.prop('dog', tint, s).key(-1e4, body); legs.forEach(([x, z], i) => this.prop('dogleg', tint, 1).key(-1e4, (u, M) => { if (!body(u, M)) return false; T.compose(_v.set(x * s, .262 * s, z * s), _q1.setFromEuler(_e.set(Math.sin(seen.d * 13 / s + step[i]) * .55 * seen.go, 0, 0)), _s1.set(s, s, s)); M.multiply(T); return true; }));
    const neck = (u, M) => { if (!body(u, M)) return false; M.multiply(T.makeTranslation(0, .46 * s, .28 * s)); return true; }; this.prop('cord', null).key(-1e4, this.cord(this.hold(a, hand), neck)); return body;
  }
  /** A car on this side street: keys [u, x offset back from the stop line, seconds to get there]. The nose points at the square. */
  car(id, keys) {
    const s = this.site, yaw = s.dir * H, pos = (u) => { let x = keys[0][1]; for (let i = 1; i < keys.length; i++) { const [k, to, T] = keys[i]; if (u >= k) x = lerp(keys[i - 1][1], to, ss(0, T, u - k)); } return x; };
    const t = this.dress('car:' + id, (u, M) => { M.compose(_v.set(s.x - s.dir * pos(u), 0, s.z), _q1.setFromEuler(_e.set(0, yaw, 0)), _s1.set(1, 1, 1)); return true; }); t.car = { pos, s, from: keys[1][0] - .5 }; this.solids.push({ u0: -1e4, u1: 1e4, car: t }); return t;
  }
  /** A door on that car. end 0 front, 1 back; side 1 left, -1 right. Open between u0 and u1. */
  carDoor(car, end, side, u0, u1) { const T = new THREE.Matrix4(), z = end ? -.02 : 1.08, base = car.keys[0].pose; this.prop('cardoor').key(-1e4, (u, M) => { if (!car.shown || car.done) return false; base(u, M); const k = ss(u0, u0 + .6, u) * (1 - ss(u1, u1 + .5, u)); if (k < .01) return false; T.compose(_v.set(side * 1.0, 0, z), _q1.setFromEuler(_e.set(0, -side * 1.08 * k, 0)), _s1.set(1, 1, 1)); M.multiply(T); return true; }); }
  /** World point beside the stopped car, metres ahead of its middle and out to a side (1 = left). */
  by(ahead, side) { const d = this.site.dir; return [this.site.x + d * ahead, this.site.z - d * side]; }
  outOfCar(kind, u, ahead, side, reach = 2.0) { const a = this.who(kind), d = this.site.dir; a.begin(u, this.by(ahead, side * .35), d * H); a.to(this.by(ahead, side * reach), { line: true, dy0: -.30, v: 1.5 }); return a; }
  intoCar(a, ahead, side, o = {}) { a.to(this.by(3.0, side * 1.7), o); a.to(this.by(ahead, side * 2.0), o); a.to(this.by(ahead, side * .3), { line: true, dy1: -.30, v: 1.5 }); return a; }
}

// ═════════════════════════════════════════════ WHAT CAN HAPPEN ═════════════════════════════════════════════
// row: tempers are up, so talk means quarrel. exact: every gesture as written, nothing filled in.
// at: open 3 m round, mid 2 m, nook 1.2 m, front = against a shop wall, kerb, road = side street mouth, steps = the red steps, cart, shed, sign.
const TINTS = [PAL.red, PAL.cab, PAL.bottle, PAL.navy, PAL.white, PAL.copper, PAL.ochre, PAL.oxblood, PAL.denim], COATS = [PAL.camel, PAL.umber, PAL.bone, PAL.soot, PAL.rust];
const cycle = (a, list, U, o) => { let i = Math.floor(a.beat * list.length); while (a.cur.u < U - .8) { a.do(list[i++ % list.length], Math.min(U - a.cur.u, 2.4 + ((a.beat * 37 + i * 1.7) % 3.4)), o); } return a; };

const PLAY = {
  // ------------------------------------------------ crime and trouble
  snatch: { at: 'mid', row: 1, make(S, p) { // handbag gone in one stride; he gets away, trips, or runs into the wrong stranger
    const v = S.who('woman'), h = S.who('man'), end = S.one(['away', 'trip', 'caught', 'drop']), F = S.exit({ min: 24 }), bag = S.prop('handbag'), w = S.R(2.5, 6);
    v.enter(0, p(.2, 0)).do('look', w + .5, { face: p(0, 6) }); h.enter(w, p(-.5, -.55), { not: v.from, v: 1.9 }).do('grab', .55, { face: p(.2, 0) }); const u = w + .3; bag.key(-1e4, S.hold(v, 'l')).key(u, S.hold(h, 'l'), { blend: .22 });
    const run = S.path(p(-.5, -.55), F.node), way = new Way(run), M = way.at(Math.min(15, way.len * .5), { x: 0, z: 0 }), m = [M.x, M.z]; v.do('hurt', .8, { face: h }); S.scare(u + .4, 9, { a: v, kind: 'watch', share: .8 });
    if (end === 'away') { h.leave({ run: true, exit: F }); v.do('point', 2.4, { follow: h }).do('phone', 7).leave(); S.scare(u + 3, 7, { a: h, kind: 'back' }); }
    else if (end === 'drop') { // somebody simply stands in the way with a flat hand, and the bag is not worth it
      const c = S.who(), dx = m[0] - S.x, dz = m[1] - S.z, l = Math.hypot(dx, dz) || 1, st = [m[0] + dx / l * 1.5, m[1] + dz / l * 1.5]; h.to(m, { run: true }); const q = h.cur.u, bp = [m[0] + dz / l * .7, m[1] - dx / l * .7]; c.enter(q - S.R(2, 4), st, { exit: F }).until(q - .5, 'look', { follow: h }).do('handStop', 1.6, { face: m }); h.do('startle', .7, { face: c }); bag.key(h.cur.u - .3, S.put(bp, { rx: H * .9 }), { blend: .45, arc: .2 }); h.leave({ run: true, not: F, min: 14 });
      c.do('point', 1.6, { follow: h }).to([bp[0] + .5, bp[1]], {}).do('h_pick', 1.2, { face: bp }); bag.key(c.cur.u - .4, S.hold(c, 'r')); v.do('look', 1.6, { follow: h }).to([bp[0] - .7, bp[1] + .3], { v: 2.6, run: true }); const g = Math.max(c.cur.u, v.cur.u) + .3; c.until(g, 'stand', { face: v }).do('h_give', 1.7, { face: v }); v.until(g, 'stand', { face: c }); bag.key(g + .8, S.hold(v, 'l'), { blend: .3 }); v.do('stand', 1.4, { face: c }).do('h_wring', 1.8, { face: c }).leave(); c.do('waveHi', null, { face: v }).leave(); S.draw(q, q + 6, 8, { a: c });
    }
    else if (end === 'trip') { h.to(m, { run: true }).do('fall', .9); bag.key(h.cur.u - .5, S.put([m[0] + .9, m[1] + .3], { rx: H * .9 }), { blend: .5, arc: .4 }); const q = h.cur.u; h.do('dead', 1.5).do('h_pick', 1).leave({ run: true, exit: F }); v.do('point', .8, { follow: h }).to([m[0] + .8, m[1] + .9], { run: true, v: 3.1 }).do('h_pick', 1.3, { face: [m[0] + .9, m[1] + .3] }); bag.key(v.cur.u - .5, S.hold(v, 'l')); v.do('stand', 2).leave(); S.scare(q, 8, { a: h, kind: 'watch' }); }
    else { const c = S.who('man'); h.to(m, { run: true }); const q = h.cur.u; c.enter(q - S.R(1, 3), [m[0] + .55, m[1] + .55], { exit: F }).until(q - .1, 'look', { follow: h }).do('grab', .9, { face: m }).do('argue', 5, { face: m }); h.do('hurt', .7).do('handsUp', 5.2, { face: c }).leave({ run: true, not: F, min: 14 }); bag.key(q + 1.2, S.hold(c, 'r')); v.do('point', 1, { follow: h }).to([m[0] + 1.3, m[1] - .2], { run: true, v: 3 }).do('stand', 1.6, { face: c }); bag.key(v.cur.u - .5, S.hold(v, 'l')); c.until(v.cur.u + .8, 'stand', { face: v }).leave(); v.do('h_clap', 1.6, { face: c }).leave(); S.draw(q, q + 9, 9, { a: c }); S.risk('hurt', 'fists', q, q + 3, 1.6, .25, { pt: m }); }
    S.risk('hurt', 'crash', u, h.end - 1, 1.0, .25, { a: h }).risk('distract', 'row', u, u + 12, 12, .5, { a: v });
  } },
  pickpocket: { at: 'mid', make(S, p) { // so quiet that only the mark's face tells it, too late
    const m = S.who(), t = S.who('man'), f = S.who(), wal = S.prop('wallet'); m.enter(0, p(0, 0)).do('film', 9, { face: p(1, 8) }); f.enter(1.5, p(.9, .6), { not: m.from }).do('point', 3, { face: p(5, 7) }).do('look', 3.5, { face: p(3, 8) }).leave({ not: m.from });
    t.enter(5.6, p(-.35, -.42), { not: m.from, v: 1.0 }).do('grab', .8, { face: p(0, 0), rate: .8 }); const way = S.rnd(); if (way >= .28) t.leave({ v: 1.55 }); wal.key(-1e4, S.hold(m, 'root', { x: -.10, y: -.05, z: -.17 })).key(6.1, S.hold(t, 'r'), { blend: .3 }); m.do('stand', 2).do('h_wring', 2.6).do('look', 1.4, { face: p(-5, 1) });
    if (way < .28) { // somebody saw it, and there is a flat hand in the way
      const g = S.who(); t.to(p(-1.5, -1.3), { v: 1.25 }); const u = t.cur.u; g.enter(u - .3, p(-2.35, -1.95), { v: 1.5, not: m.from }).do('handStop', 1.5, { face: t }).until(u + 2.5, 'look', { face: t }); t.do('startle', .8, { face: g }).do('h_give', 1.7, { face: g }); wal.key(u + 1.65, S.hold(g, 'r'), { blend: .3 }); t.leave({ run: true, min: 12 });
      g.until(u + 3, 'look', { follow: t }).to(p(-.66, -.36), {}).until(m.cur.u, 'stand', { face: m }).do('h_give', 1.7, { face: m }); wal.key(g.cur.u - .8, S.hold(m, 'l'), { blend: .3 }); m.until(g.cur.u - 1.5, 'h_wring', { face: g }).do('startle', .7, { face: g }).do('stand', 1.6, { face: g }).do('laugh', 1.6, { face: g }).leave(); g.do('stand', 1, { face: m }).do('waveHi', null, { face: m }).leave();
    } else if (way < .62) { m.do('point', 2.2, { follow: t }).leave({ run: true, exit: t.from }); S.scare(16.5, 9, { a: m, kind: 'watch' }); } else m.do('phone', 7).leave(); S.risk('distract', 'row', 11, 18, 7, .3, { a: m });
  } },
  fight: { at: 'mid', row: 1, make(S, p) {
    const a = S.who('man'), b = S.who('man'), c = S.who(), d = S.who(), n = 2 + Math.floor(S.rnd() * 3); a.enter(0, p(-.55, 0)); b.enter(.6, p(.55, 0), { not: a.from }); a.do('argue', 3.4, { face: b }); b.do('argue', 2.8, { face: a }); let u = 3.4;
    for (let i = 0; i < n; i++) { const [x, y] = i % 2 ? [b, a] : [a, b]; x.until(u, 'argue', { face: y }).do('h_shove', .75, { face: y }); y.until(u + .22, 'stand', { face: x }).do('hurt', .5, { face: x }); const d = y === a ? -1 : 1; y.to(p(d * S.R(1.0, 1.25), S.R(-.25, .25)), { line: true, rev: true, v: 1.2 }).to(p(d * .55, 0), { line: true, v: 1.3 }); u += S.R(2.9, 3.5); }
    if (S.chance(.45)) { a.until(u, 'argue', { face: b }).do('h_shove', .75); b.until(u + .25, 'argue').do('fall', null).do('dead', 3).do('h_pick', 1.4); u += 1; } c.enter(u - .4, p(-1.25, .2), { exit: a.from }).do('grab', 1, { face: a }).do('argue', 3.6, { face: a }).leave({ back: true }); d.enter(u + .3, p(1.3, .15), { exit: b.from }).do('grab', .9, { face: b }).do('stand', 3.2, { face: b }).leave({ back: true });
    if (S.chance(.25)) { a.until(u + 3.4, 'argue', { face: b }).do('foldArms', 2.6, { face: b }).do('shrug', null, { face: b }); b.until(u + 4.2, 'argue', { face: a }).do('h_wring', 2, { face: a }); const q = Math.max(a.cur.u, b.cur.u); a.until(q, 'stand', { face: b }).to(p(-.23, 0), { line: true }).do('h_hug', 2.6, { face: b }); b.until(q, 'stand', { face: a }).to(p(.23, 0), { line: true }).do('h_hug', 2.6, { face: a }); const E = S.exit(); a.leave({ exit: E, off: -.35 }); b.leave({ exit: E, off: .35 }); }
    else { a.until(u + 1, 'argue', { face: b }).do('argue', 2.2, { face: c }).leave({ exit: c.from, off: -.4 }); b.until(u + 2, 'argue', { face: a }).do('point', 1.6, { face: a }).leave({ exit: d.from, off: .4 }); }
    S.scare(2, 7, { kind: 'back' }).draw(3, u + 4, 14, { film: .6, share: .6 }).risk('hurt', 'fists', 3.2, u + 1, 1.7, .4).risk('distract', 'row', 3, u + 4, 14, .7).risk('free', 'fight', 4, u + 1, 9, .25);
  } },
  chase: { at: 'mid', make(S, p) { // one runs, two in step behind him; it passes and is gone
    const A = S.exit({ min: 22, dir: S.one([-1, 1]), far: S.chance(.5) }), B = S.exit({ min: 18, dir: Math.sign(S.z - A.z) || 1, not: A, far: true }), r = S.who(), h1 = S.who('man'), h2 = S.who('man'); r.pass(0, p(0, .3), A, B, { run: true, v: 4.5 });
    const E = S.exit({ min: 18, dir: Math.sign(S.z - A.z) || 1, not: A }); h1.pass(2.1, p(0, .3), A, B, { run: true, off: .4, v: 4.35 }); if (S.chance(.4)) h2.enter(2.9, p(-.4, 0), { exit: A, run: true, v: 4.2 }).do('stand', 1.4, { follow: h1 }).do('point', 1.4, { follow: h1 }).do('phone', 5).leave({ v: 1.7, exit: E }); else h2.pass(2.9, p(0, .3), A, B, { run: true, off: -.4, v: 4.25 });
    S.scare(-1, 7, { a: r, kind: 'back', share: .9 }).scare(3, 8, { a: h1, kind: 'watch' }).scare(6, 7, { a: r, kind: 'back', share: .8 }).risk('hurt', 'crash', r.start, r.end, 1.1, .3, { a: r }).risk('hurt', 'crash', h1.start, h1.end, 1.2, .35, { a: h1 }).risk('distract', 'row', -2, 6, 16, .5);
  } },
  gunman: { at: 'mid', row: 1, danger: 1, make(S, p) { // argument, hand in coat, and the whole block empties
    const a = S.who('man'), b = S.who('man'), way = S.one(['air', 'hit', 'miss']), gun = S.prop('pistol'); a.calm = b.calm = true; a.enter(0, p(-1.1, 0)).do('argue', 4, { face: p(1.1, 0) }); b.enter(-.5, p(1.1, 0), { not: a.from }).do('argue', 3.2, { face: p(-1.1, 0) }).do('point', 1.6);
    gun.key(4.3, S.hold(a, 'r'), { blend: 0 }); S.scare(5, 6, { kind: 'back', share: .9 }).draw(1, 5, 9, { film: .2 });
    if (way === 'air') { a.do('h_wave', .9).until(5.6, 'h_wave'); S.bang(5.3, a); b.until(5.4, 'handsUp').do('cower', 1.8).leave({ run: true }); a.do('aim', 1.4, { face: b }).leave({ run: true, not: b.from, min: 16 }); }
    else { a.do('aim', 1.5, { face: b }).do('fire', .6); S.bang(a.cur.u - .5, a); b.until(5.0, 'handsUp', { face: a }); if (way === 'hit') { b.until(a.cur.u - .4, 'handsUp').do('hurt', .6).do('fall', null).do('dead', 13); const m = S.who('woman'); m.enter(b.cur.u - 6, p(1.5, .7), { run: true, v: 3 }).do('h_pick', 6, { face: p(1.1, 0) }); b.do('h_kneel', 4, { fade: 1 }).do('h_pick', 1); const q = Math.max(b.cur.u, m.cur.u); b.until(q).leave({ exit: m.from, clip: 'h_stagger_walk', v: .85 }); m.until(q).leave({ exit: m.from, v: .87, off: -.55 }); } else { b.do('cower', 1).leave({ run: true }); a.do('fire', .6); S.bang(a.cur.u - .45, a); } a.leave({ run: true, min: 18 }); }
    S.risk('hurt', 'gun', 4.8, 7.4, 2.4, .85, { pt: p(1.3, 0) }).risk('distract', 'scare', 5, 16, 34, .9).risk('free', 'gunfire', 5, 9, 16, .35);
  } },
  duel: { at: 'open', row: 1, danger: 1, make(S, p) { // two pairs meet, talk goes wrong, shots across the plaza
    const L = [0, 1, 2, 3].map(() => S.who('man')), E = S.exit(), F = S.exit({ not: E, min: 8 }), pos = [[-1.6, 0], [-2.3, -.8], [1.6, 0], [2.3, .7]], G = L.map(() => S.prop('pistol')); L.forEach((a, i) => { a.calm = true; a.enter(i % 2 ? .8 : 0, p(...pos[i]), { exit: i < 2 ? E : F, off: i % 2 ? .4 : -.3 }).do(i % 2 ? 'look' : 'argue', 5 - (i % 2) * .8, { face: p(i < 2 ? 1.6 : -1.6, 0) }); });
    const u = 5.2; L.forEach((a, i) => { a.do('aim', .9 + i * .12); G[i].key(u + i * .1, S.hold(a, 'r'), { blend: 0 }); const n = i % 2 ? 2 : 3; for (let k = 0; k < n; k++) { a.do('fire', .55 + S.R(0, .35)); S.bang(a.cur.u - .5, a, { r: k ? 12 : 40 }); } }); const down = S.one([1, 3, -1]); L.forEach((a, i) => { if (i === down) { a.do('hurt', .6).do('fall', null).do('dead', 14).do('h_kneel', 3, { fade: 1 }).do('h_pick', 1).leave({ clip: 'h_stagger_walk', v: .9, exit: i < 2 ? E : F }); } else a.leave({ run: true, exit: i < 2 ? E : F, off: i % 2 ? .4 : -.3 }); });
    S.risk('hurt', 'gun', u + .9, u + 4, 3.2, 1).risk('distract', 'scare', u, u + 14, 40, 1).risk('free', 'gunfire', u, u + 5, 20, .5);
  } },
  arrest: { at: 'mid', row: 1, make(S, p) { // two plain coats walk up on either side of him
    const m = S.who('man'), a = S.who(), b = S.who(), E = S.exit({ min: 9 }); m.enter(0, p(0, 0)).do('phone', 5, { face: p(2, 6) }); a.enter(5.2, p(-.8, .5), { exit: E }).do('point', 1.6, { face: m }); b.enter(5.8, p(.75, -.6), { exit: E }).do('stand', 1.4, { face: m });
    if (S.chance(.25)) { m.do('stand', 1).leave({ run: true, not: E, min: 16 }); a.leave({ run: true, exit: S.exit({ min: 14, not: E }) }); b.do('phone', 6).leave({ exit: E }); S.scare(7.5, 9, { a: m, kind: 'back' }); } else { m.do('handsUp', 4.6, { face: a }); b.to(p(.12, -.62), { line: true, v: .8 }).do('grab', 1.4, { face: m }).until(12); a.do('argue', 3.8, { face: m }).until(12); m.do('h_cuffs', 3.4); const U = 15.4; a.do('phone', 2.8); m.until(U).leave({ exit: E, clip: 'h_cuffs_walk', v: 1.05 }); a.until(U).leave({ exit: E, v: 1.05, off: .55 }); b.until(U + .5).leave({ exit: E, v: 1.05, off: -.55 }); }
    S.draw(5, 15, 13, { film: .55 }).risk('distract', 'row', 5, 16, 13, .5).risk('free', 'police', 8, 15, 10, .3);
  } },
  blackcar: { at: 'road', danger: 1, make(S) { // stops at the mouth of the street; doors open; it is about somebody
    const way = S.one(['take', 'take', 'wait', 'swap']), car = S.car('suv', [[-1e4, S.site.run], [-7.5, 0, 7.2], [way === 'wait' ? 26 : 19, S.site.run, 7.5]]), a = S.outOfCar('man', .8, -.5, 1), b = S.outOfCar('man', 1.1, -.5, -1); a.calm = b.calm = true; S.carDoor(car, 1, 1, .1, 3.2); S.carDoor(car, 1, -1, .4, 3.4); const U = way === 'wait' ? 24 : 17; S.carDoor(car, 1, 1, U - 2.6, U); S.carDoor(car, 1, -1, U - 2.2, U + .3);
    const spot = S.by(4.6, .6); a.to(S.by(3.7, 1.3), { v: 1.25 }); b.to(S.by(3.9, -1.0), { v: 1.25 });
    if (way === 'take') { const v = S.who(); v.enter(6.2, spot, {}).do('phone', 1.6, { face: S.by(12, 2) }); a.until(7.4, 'look', { face: spot }).to(S.by(4.3, 1.1), { line: true }).do('grab', .9, { face: v }); b.until(7.6, 'look', { face: spot }).to(S.by(4.4, .0), { line: true }).do('grab', .8, { face: v }); v.do('handsUp', 2.6, { face: a }); const q = Math.max(a.cur.u, b.cur.u, v.cur.u); a.until(q); b.until(q + .2); v.until(q + .1); S.intoCar(v, -.5, 1, { clip: 'h_cuffs_walk', v: 1.3 }); S.intoCar(a, -.45, 1, { v: 1.3 }); S.intoCar(b, -.5, -1, { v: 1.35 }); S.scare(8.5, 15, { pt: spot, kind: 'back', share: .8 }); }
    else if (way === 'swap') { const v = S.who(), c = S.prop('duffel'); v.enter(7, spot, {}).do('stand', 3, { face: S.by(3.7, 1.3) }).leave({ v: 1.6 }); c.key(-1e4, S.hold(v, 'l', { up: true, y: -.40 })).key(8.6, S.hold(a, 'r', { up: true, y: -.40 }), { blend: .5 }); a.until(11, 'look', { face: spot }); b.until(11.3, 'look', { face: S.by(9, -4) }); S.intoCar(a, -.5, 1); S.intoCar(b, -.5, -1); }
    else { a.until(17.2, 'look', { face: S.by(10, 4) }); b.do('phone', 5, { face: S.by(9, -6) }).until(17.4, 'look', { face: S.by(12, -3) }); S.intoCar(a, -.5, 1); S.intoCar(b, -.5, -1); }
    S.last = U + 9; car.until = S.last; S.risk('abduct', 'car', 2, U - 3, 3.4, way === 'wait' ? .8 : .55, { pt: S.by(3.6, .3) }).risk('hurt', 'crash', -7, 0, 2.2, .3, { pt: S.by(4, 0) }).risk('distract', 'scare', 3, U, 14, .5, { pt: spot }).risk('free', 'grab', 7, U - 3, 12, .25);
  } },
  getaway: { at: 'road', danger: 1, make(S) { // someone comes running with a bag and the car is already rolling back
    const car = S.car('sedan2', [[-1e4, S.site.run], [-12, 0, 8], [9.4, S.site.run, 5]]), r = S.who('man'), bag = S.prop('duffel'), c = S.who('man'); r.calm = true; r.enter(4.6, S.by(1.0, 2.2), { run: true, min: 14 }).to(S.by(-.2, 1.9), { line: true, run: true }).to(S.by(-.2, .3), { line: true, dy1: -.35, v: 1.9 }); bag.key(-1e4, S.hold(r, 'r', { up: true, y: -.40 })); S.carDoor(car, 1, 1, 3.6, 8.4);
    c.enter(8.9, S.by(4.2, 1), { exit: r.from, run: true, v: 3.9 }).do('h_shove', .75, { face: S.by(-30, 0) }).do('point', 1.8).do('phone', 7).leave(); if (S.chance(.5)) { const g = S.prop('pistol'); g.key(5.0, S.hold(r, 'l'), { blend: 0 }); } S.last = 16; car.until = 16;
    S.scare(1, 9, { a: r, kind: 'back', share: .9 }).draw(6, 14, 14, { pt: S.by(3, 0) }).risk('hurt', 'crash', 9.4, 14, 2.4, .7, { pt: S.by(-6, 0) }).risk('hurt', 'crash', r.start, 6, 1.1, .3, { a: r }).risk('distract', 'row', 0, 14, 15, .6);
  } },
  cardsharp: { at: 'nook', row: 1, make(S, p) { // three cards, a shill who wins, a mark who does not, and one long whistle
    const d = S.who('man'), sh = S.who(), m = S.who(), lo = S.who('man'), T = S.prop('table'), C = S.prop('cards'), U = S.R(26, 38), hat = S.prop('hat'), bust = S.chance(.65), pt = p(0, 0), flat = { up: true, x: -.12, y: -.34, z: .05, rz: H * .96, ry: H };
    d.enter(0, p(0, -.55)).do('h_pick', 1.6, { face: p(0, 4) }); T.key(-1e4, S.hold(d, 'l', flat)).key(.5, S.put(pt), { blend: .9 }); hat.key(-1e4, S.hold(d, 'head', { y: .195, z: .005 })); C.key(2.0, S.put(pt, { y: .757 }), { blend: 0 }); d.do('h_deal', U - 2); lo.enter(1, p(1.9, -.4), { exit: d.from }).do('look', 8, { face: p(8, 3) }); cycle(lo, ['look', 'stand', 'look'], U - 1.5, { face: p(-8, 3) });
    sh.enter(5, p(-.45, .68)).do('stand', 4, { face: pt }).do('point', 1.4).do('h_clap', 1.6).until(U - .5, 'look', { face: pt }); m.enter(12, p(.42, .72)).do('look', 4, { face: pt }).do('point', 1.6).do('stand', 2.4).do('argue', 3).until(U - 2, 'argue', { face: pt });
    if (bust) { lo.do('h_wave', 1.5, { face: d }).leave({ run: true }); C.hide(U + .5); d.do('h_pick', .8, { face: pt }); T.key(U + .3, S.hold(d, 'l', flat), { blend: .4 }); d.leave({ run: true, min: 12 }); sh.leave({ v: 1.7 }); m.do('h_wring', 2.4).do('look', 3, { follow: d }).leave(); } else { m.leave(); sh.do('stand', 1).leave(); lo.until(U + 2).leave({ back: true }); C.hide(U + .9); d.do('h_pick', 1.8, { face: pt }); T.key(U + .9, S.hold(d, 'l', flat), { blend: .6 }); d.leave({ back: true }); }
    S.draw(8, U, 8, { film: .1, share: .3 }).risk('distract', 'show', 4, U, 7, .4).solid(1.2, U + .4, pt, .5);
  } },
  jumper: { at: 'nook', row: 1, make(S, p) { // cutting in where people were waiting
    const q = [0, 1, 2, 3].map(() => S.who()), x = S.who('man'), U = 9; q.forEach((a, i) => { a.enter(i * 1.4, p(-1.3 + i * .85, 0)).do(S.one(['stand', 'phone', 'look']), 4, { face: p(6, 0) }).until(U + .6 + i * .35, i % 2 ? 'stand' : 'phone'); }); x.enter(U, p(.02 + .8 * .5, .62), { not: q[0].from }).do('phone', 2.6, { face: p(6, .4) }).do('argue', 4, { face: q[1] });
    q[1].do('point', 1.5, { face: x }).do('argue', 4.6, { face: x }); q[2].do('look', 3, { face: x }).do('argue', 2.4); q[0].do('film', 6, { face: x }); q[3].do('stand', 7, { face: x }); if (S.chance(.5)) { q[1].do('h_shove', .75); x.until(q[1].cur.u - .5, 'argue').do('hurt', .8); } x.do('h_wave', 1.2).leave({ v: 1.7 }); q.forEach((a, i) => a.until(22 + i * 2.1, 'stand', { face: p(6, 0) }).leave()); S.draw(10, 17, 8).risk('distract', 'row', 10, 17, 9, .4).risk('hurt', 'fists', 14, 16, 1.4, .2);
  } },
  left: { at: 'open', make(S, p) { // a bag on its own, and a ring of people who would rather not
    const o = S.who('man'), bag = S.prop('duffel'), f = [0, 1, 2, 3].map(() => S.who()), pt = p(0, 0), U = S.R(24, 34); o.enter(0, p(0, -.4)).do('h_pick', 1.1, { face: pt }); bag.key(-1e4, S.hold(o, 'r', { up: true, y: -.40 })).key(.5, S.put(pt, { ry: .5 }), { blend: .5 }); o.do('phone', 2, { face: p(5, 3) }).to(p(-1, -3.4), {}).until(4, 'phone').leave({ v: 1.5 });
    f.forEach((a, i) => { const th = -1.5 + i * 1.0; a.enter(10 + i * 1.8, p(Math.sin(th) * 1.5, Math.cos(th) * 1.5)).do(i ? 'point' : 'look', 2.2, { face: pt }).to(p(Math.sin(th) * 3.2, Math.cos(th) * 3.2), { line: true, rev: true, v: 1 }).do(i === 1 ? 'phone' : i === 2 ? 'film' : 'argue', 5, { face: pt }).until(U + 2.5 + i, i % 2 ? 'h_wring' : 'look', { face: pt }).leave(); });
    const b = S.who('man'); if (S.chance(.6)) { b.enter(U, p(.1, .45), { run: true, v: 3 }).do('h_pick', 1.5, { face: pt }); bag.key(U + .9, S.hold(b, 'r', { up: true, y: -.40 }), { blend: .4 }); b.do('h_wave', 1.6, { face: p(0, 5) }).leave(); } else { b.enter(U, p(.1, .6), { v: 1.0 }).do('look', 2.5, { face: pt }).do('h_pick', 2.2); bag.key(U + 4, S.hold(b, 'r', { up: true, y: -.40 }), { blend: .5 }); b.do('phone', 2).leave({ v: 1.3 }); }
    S.scare(13, 9, { pt, kind: 'back', share: .8 }).scare(19, 11, { pt, kind: 'back', share: .6 }).draw(14, U, 15, { film: .5, pt }).risk('distract', 'scare', 12, U, 16, .7);
  } },

  // ------------------------------------------------ shows
  buskers: { at: 'open', make(S, p) {
    const U = S.R(38, 54), g = S.who(), E = S.exit(), c = S.prop('gshut'), o = S.prop('gcase'), n = 1 + Math.floor(S.rnd() * 3), gt = S.prop('guitar'), k = p(.35, .95); g.enter(0, p(0, 0), { exit: E }).do('h_pick', 2.6, { face: k }); c.key(-1e4, S.hold(g, 'l', { up: true })).key(.5, S.put(k, { y: .14, rz: 0 }), { blend: .5 }).hide(1.7); o.key(1.7, S.put(k), { blend: 0 }).hide(U + 1.7);
    const play = S.hold(g, 'chest', { x: -.03, y: -.235, z: .165, rz: .30, ry: .10, rx: -.08 }); gt.key(1.7, S.put(k, { y: .14, rx: -H }), { blend: 0 }).key(2.3, play, { blend: .7 }).key(U + .7, S.put(k, { y: .14, rx: -H }), { blend: .7 }).hide(U + 1.7); g.until(U, 'h_strum', { face: p(0, 5) }).do('h_bow', null).do('h_pick', 1.4, { face: k }); S.prop('gshut').key(U + 1.7, S.put(k, { y: .14 }), { blend: 0 }).key(U + 3.1, S.hold(g, 'l', { up: true }), { blend: .5 }); g.do('stand', .6).leave({ back: true });
    if (n > 1) { const d = S.who('man'), T = S.prop('tub'), T2 = S.prop('tub'), st = S.prop('crate', null, 1.35), q = p(-1.5, -.35), z = p(-1.5, .12); d.enter(.8, q, { exit: E, off: .4 }).do('h_pick', 1.4, { face: p(-1.5, 5) }); st.key(-1e4, S.hold(d, 'r', { up: true, y: -.30 })).key(1.2, S.put(q), { blend: .6 }); T.key(-1e4, S.hold(d, 'l', { up: true, y: -.40 })).key(1.6, S.put(z), { blend: .6 }); T2.key(-1e4, S.hold(d, 'l', { up: true, y: -.33 })).key(1.9, S.put(p(-1.12, .02)), { blend: .6 }); d.until(U, 'h_drum'); for (const h of ['r', 'l']) S.prop('stick').key(2.6, S.hold(d, h, { z: .02, rx: -.55 }), { blend: 0 }).hide(U + .3); d.do('h_pick', 2.4); st.key(U + 1, S.hold(d, 'r', { up: true, y: -.30 }), { blend: .5 }); T.key(U + 1.4, S.hold(d, 'l', { up: true, y: -.40 }), { blend: .5 }); T2.key(U + 1.7, S.hold(d, 'l', { up: true, y: -.33 }), { blend: .5 }); d.until(U + 3.2).leave({ back: true, off: .4 }); S.solid(2, U + 1, z, .3); }
    if (n > 2) { const h = S.who(), tr = S.prop('trumpet'); h.enter(1.4, p(1.55, -.2), { exit: E, off: -.4 }).until(6, 'stand', { face: p(1, 5) }); tr.key(-1e4, S.hold(h, 'r', { rx: 1.2 })).key(6, S.hold(h, 'head', { y: .035, z: .115 }), { blend: .5 }); while (h.cur.u < U - 6) h.do('h_horn', S.R(5, 8)).do('dance', S.R(2.5, 4)); h.until(U, 'h_horn').do('h_bow', null); tr.key(U, S.hold(h, 'r', { rx: 1.2 }), { blend: .4 }); h.leave({ back: true, off: -.4 }); }
    const tip = S.who(); tip.enter(S.R(14, U - 12), p(.35, 1.75), { v: 1.2 }).do('look', S.R(2, 4), { face: g }).do('h_pick', 1.2, { face: k }).do(S.one(['waveHi', 'h_wave']), 1.2, { face: g }).leave();
    S.crowd(4, 6, U - 2, 2.7); S.cheer(U + .4, 13).draw(4, U, 15, { film: .4 }).risk('distract', 'show', 3, U, 13, .55).solid(2, U + 2, k, .45);
  } },
  dancers: { at: 'open', make(S, p) { // a crew with a speaker; everyone gets their turn on the floor
    const n = 3 + Math.floor(S.rnd() * 2), E = S.exit(), bx = S.prop('boombox'), L = Array.from({ length: n }, () => S.who()), U = 6 + n * 7, bp = p(-1.9, -.9); bx.key(-1e4, S.hold(L[0], 'r', { up: true, y: -.40, ry: H })).key(.4, S.put(bp, { ry: .5 }), { blend: .5 }); const home = (i) => p(-1.4 + i * (2.8 / (n - 1)), -1.0 - (i % 2) * .3);
    L.forEach((a, i) => { a.enter(i * .7, i ? home(i) : p(-1.6, -.6), { exit: E, off: (i % 3 - 1) * .4 }); if (!i) a.do('h_pick', 1.2, { face: bp }).to(home(0), { line: true }); cycle(a, ['h_clap', S.one(['dance', 'dance2']), 'h_clap'], 5 + i * 7, { face: p(0, 0) }); a.to(p(0, .1), { line: true, v: 1.8 }).do('dance', 2.6, { face: p(0, 5) }); if (i % 2 === 0) a.do('h_spin', 2.7, { rate: 1 }).do('h_pick', .5); else a.do('dance', 2.6, { rate: 1.25 }).do('h_bow', null); a.to(home(i), { line: true, v: 1.7 }); cycle(a, ['h_clap', 'dance'], U, { face: p(0, 0) }); });
    L.forEach((a, i) => { a.to(p(-1.1 + i * (2.2 / (n - 1)), .2), { line: true, v: 1.5 }).until(U + 2, 'stand', { face: p(0, 6) }); a.do(S.one(['dance', 'dance2']), 6, { rate: 1.05 }).do('h_bow', null); if (!i) { a.to(p(-1.6, -.5), { line: true }).do('h_pick', 1, { face: bp }); bx.key(a.cur.u - .5, S.hold(a, 'r', { up: true, y: -.40, ry: H })); } a.until(U + 14 + i * .8).leave({ exit: E, off: (i % 3 - 1) * .4 }); });
    S.crowd(5, 5, U + 7, 3.0, { clips: ['h_clap', 'film', 'look', 'h_clap', 'laugh'] }); S.cheer(13, 12).cheer(U + 7.6, 16).draw(4, U + 8, 17, { film: .5, share: .55 }).risk('distract', 'show', 4, U + 9, 16, .7).risk('free', 'crowd', 14, U, 8, .15);
  } },
  statue: { at: 'nook', make(S, p) { // holds still until someone leans in
    const a = S.who(), box = S.prop('crate'), hat = S.prop('hat'), U = S.R(44, 58), pt = p(0, 0), hp = p(.1, .95), t = S.who(), u = S.R(16, 24), f = S.who(); a.enter(0, p(0, .36)).do('h_pick', 1.3, { face: pt }); box.key(-1e4, S.hold(a, 'r', { up: true, y: -.30 })).key(.5, S.put(pt), { blend: .5 }); hat.key(-1e4, S.hold(a, 'head', { y: .195, z: .005 })).key(1.7, S.put(hp, { rx: PI, y: .118 }), { blend: .6 }); a.to(pt, { line: true, dy1: .292, v: .7 }).until(u, 'h_statue', { face: p(0, 5), dy: .292, fade: .8 }).do('h_wave', 1.3, { dy: .292, face: p(.3, 4), fade: .15 }).until(U, 'h_statue', { dy: .292, fade: 1.2 }).do('h_bow', null, { dy: .292 }).to(p(0, .40), { line: true, dy0: .292, v: .8 }).do('h_pick', 1.5, { face: hp }); hat.key(a.cur.u - .9, S.hold(a, 'head', { y: .195, z: .005 })); a.do('h_pick', 1, { face: pt }); box.key(a.cur.u - .5, S.hold(a, 'r', { up: true, y: -.30 })); a.leave();
    t.enter(u - 4, p(.35, 1.35)).do('look', 1.8, { face: pt }).to(p(.3, .98), { line: true, v: .6 }).until(u + .15, 'look').do('hurt', .8).to(p(.6, 1.9), { line: true, rev: true, v: 1.3 }).do('h_clap', 3, { face: pt }).do('film', 4).leave(); f.enter(u - 3, p(-1, 1.9), { exit: t.from }).do('film', 9, { face: pt }).do('h_clap', 2).leave({ exit: t.from }); S.cheer(u + 1.2, 7).draw(6, U, 9, { film: .55, share: .35 }).scare(u + .2, 5, { kind: 'watch' }).risk('distract', 'show', 4, U, 8, .35).solid(1, U + 2, pt, .4);
  } },
  juggler: { at: 'mid', make(S, p) {
    const a = S.who('man'), U = S.R(30, 44), n = 3, drop = S.chance(.5) ? S.R(14, 22) : -1; a.enter(0, p(0, 0)).do('stand', 2, { face: p(0, 5) }).until(U, 'h_juggle').do('h_bow', null).leave(); const R = new THREE.Matrix4(), L = new THREE.Matrix4(), rh = S.hold(a, 'r', { x: .03, z: .02 }), lh = S.hold(a, 'l', { x: -.03, z: .02 }), rest = (i) => S.hold(a, i % 2 ? 'l' : 'r', { x: .03 - (i % 2) * .06, y: i === 2 ? .05 : 0 });
    for (let i = 0; i < n; i++) { const b = S.prop('ball', [PAL.red, PAL.cab, PAL.white][i]), T = 1.5; b.key(-1e4, rest(i)).key(2.2 + i * .25, (u, M) => { if (!rh(u, R) || !lh(u, L)) return false; const q = frac(u / T + i / n) * 2, k = frac(q), up = q < 1; const f = up ? R : L, g = up ? L : R; _v.setFromMatrixPosition(f); _w.setFromMatrixPosition(g); _v.lerp(_w, k); _v.y += .62 * 4 * k * (1 - k); M.compose(_v, _q1.setFromEuler(_e.set(u * 5, i, 0)), _s1.set(1, 1, 1)); return true; }, { blend: .3 }); if (i === 1 && drop > 0) { b.key(drop, S.roll(p(.2, .3), S.yaw + .5, 1.8, drop + .3, 1.8, .036), { blend: .35 }); b.key(drop + 5, rest(1), { blend: .8, arc: .5 }); } b.key(U, rest(i), { blend: .4 }); }
    if (drop > 0) { const h = S.who(); h.enter(drop + 2.6, p(1.1, 1.9)).do('h_pick', 1.6, { face: a }).do('h_wave', 1.2, { face: a }).do('h_clap', 4).leave(); } S.crowd(3, 4, U, 2.4, { clips: ['look', 'h_clap', 'film'] }); S.cheer(U + .3, 11); if (drop > 0) S.cheer(drop + 5.4, 8, { share: .5 }); S.draw(3, U, 12).risk('distract', 'show', 3, U, 11, .45);
  } },
  painter: { at: 'mid', make(S, p) { // a likeness in a minute, liked or not
    const a = S.who(), m = S.who(), e = S.prop('easel'), s1 = S.prop('stool'), U = S.R(32, 44), ep = p(0, 0), sp = p(1.35, .35); a.enter(0, p(-.55, .1)).do('h_pick', 1.6, { face: ep }); e.key(-1e4, S.hold(a, 'l', { up: true, y: -.75, rx: -.1, rz: .08 })).key(.6, S.put(ep, { ry: -1.2 }), { blend: .7 }); s1.key(-1e4, S.hold(a, 'r', { up: true, y: -.36 })).key(1.2, S.put(sp, { ry: .3 }), { blend: .7, arc: .3 });
    m.enter(6, sp).until(U, 'h_seat', { face: p(-.4, .1), fade: .6 }); a.until(8, 'stand', { face: m }); while (a.cur.u < U - 1) a.do('h_wipe', S.R(3, 5), { face: ep, rate: .55 }).do('stand', S.R(1.2, 2), { face: sp }); a.until(U, 'stand', { face: sp }); m.to(p(-.3, .75), { line: true }).do('look', 2.4, { face: ep }); if (S.chance(.6)) { m.do('h_clap', 1.8, { face: a }).do('film', 2.6, { face: ep }).leave(); a.do('h_bow', null, { face: m }); } else { m.do('argue', 3.2, { face: a }).leave({ v: 1.7 }); a.do('argue', 3, { face: m }).do('h_wring', 2); }
    a.do('h_pick', 1.6, { face: ep }); e.key(a.cur.u - .9, S.hold(a, 'l', { up: true, y: -.75, rx: -.1, rz: .08 })); s1.key(a.cur.u - .5, S.hold(a, 'r', { up: true, y: -.36 }), { arc: .3 }); a.leave(); S.crowd(2, 10, U, 2.3, { arc: 1.4 }); S.draw(8, U, 8, { film: .15, share: .25 }).risk('distract', 'show', 6, U, 7, .25).solid(1, U + 4, ep, .4);
  } },
  filming: { at: 'open', exact: 1, make(S, p) { // lights up, quiet, the same twelve seconds three times over
    const E = S.exit(), F = S.exit({ not: E }), U = 44, op = S.who(), bo = S.who('man'), di = S.who(), A = S.who('man'), B = S.who('woman'), x = -1.2; for (const [k, x, z, ry, s] of [['lamp', 2.3, .9, -1.94, 1], ['lamp', -2.6, 1.4, 2.06, .92], ['camera', .1, 2.2, PI, 1]]) S.solid(-1e4, 1e4, p(x, z), .42, S.dress(k, S.put(p(x, z), { ry }), { until: U + 8, s }));
    op.enter(-4, p(.1, 2.75), { exit: E }).until(U + 4, 'stand', { face: p(0, 0) }).leave({ back: true }); bo.enter(-3, p(-1.9, .1), { exit: E }); const bm = S.prop('boom'); bm.key(-1e4, S.hold(bo, 'r', { up: true, y: .06, ry: -.2 })); bo.until(U + 2, 'h_sign', { face: p(-.1, -.3) }).leave({ back: true, clip: 'h_sign_walk' }); di.enter(-2, p(1.2, 2.5), { exit: E });
    A.enter(0, p(x, -.4), { exit: E }); B.enter(1, p(2.2, -.9), { exit: E }); for (let k = 0; k < 3; k++) { const u = 5 + k * 13; di.until(u - 1, 'argue', { face: p(0, 0) }).do('point', 1.2).until(u + 8.5, 'look', { face: p(0, 0) }).do('h_wave', 1.2); A.until(u, 'stand', { face: p(-4, -.4) }).do('phone', 2.4).do('stand', 1.4, { face: B }).do('argue', 3, { face: p(.2, -.4) }).do(k === 2 ? 'h_hug' : 'stand', 1.6, { face: p(.2, -.4) }).until(u + 9, 'stand'); B.until(u + 1.2, 'stand', { face: p(0, -.5) }).to(p(-.55 - .02, -.42), { line: true, v: 1.5 }).do('argue', 2.6, { face: p(x, -.4) }).do(k === 2 ? 'h_hug' : 'point', 1.8, { face: p(x, -.4) }).until(u + 9.2, 'stand'); if (k < 2) B.to(p(2.2, -.9), { line: true }).do('stand', .3, { face: p(0, -.5) }); }
    for (const a of [A, B, di]) a.do('h_clap', 2.4, { face: p(0, 1.6) }); A.leave({ exit: F, off: .35 }); B.leave({ exit: F, off: -.35 }); di.do('argue', 3, { face: op }).leave({ exit: E }); S.crowd(3, 4, U, 4.2, { arc: 1.6, clips: ['film', 'look', 'film', 'stand'] }); S.draw(4, U, 18, { film: .6, share: .4 }).risk('distract', 'show', 0, U, 16, .6);
  } },
  preacher: { at: 'nook', make(S, p) {
    const a = S.who('man'), h = S.who(), U = S.R(34, 48), box = S.prop('crate'), mg = S.prop('mega'), pt = p(0, 0); a.enter(0, p(0, .38)).do('h_pick', 1.1, { face: pt }); box.key(-1e4, S.hold(a, 'l', { up: true, y: -.30 })).key(.4, S.put(pt), { blend: .5 }); mg.key(-1e4, S.hold(a, 'r', { up: true, y: -.05, rx: 1.2 })); a.to(pt, { line: true, dy1: .292, v: .7 }); let k = 0; while (a.cur.u < U) { const l = k++ % 2 === 0; mg.key(a.cur.u, l ? S.hold(a, 'head', { y: .04, z: .15 }) : S.hold(a, 'r', { up: true, y: -.03, rx: .9 }), { blend: .45 }); a.do(l ? 'h_loud' : 'h_preach', S.R(4, 7), { face: p(S.R(-3, 3), 5), dy: .292 }); }
    const u = S.R(14, 22); if (S.chance(.55)) h.enter(u, p(.8, 1.5)).do('argue', 3.4, { face: pt }).do('point', 1.6).do('argue', 3).do('h_wave', 1.2).leave({ v: 1.7 }); else h.enter(u, p(.7, 1.6), { v: 1.1 }).do('look', 5, { face: pt }).do('foldArms', 3, { face: pt }).do(S.one(['h_clap', 'shrug', 'laugh']), 2.2, { face: pt }).leave(); mg.key(a.cur.u, S.hold(a, 'r', { up: true, y: -.05, rx: 1.2 })); a.to(p(0, .4), { line: true, dy0: .292, v: .8 }).do('h_pick', 1, { face: pt }); box.key(a.cur.u - .5, S.hold(a, 'l', { up: true, y: -.30 })); a.leave(); S.draw(5, U, 10, { film: .25, share: .25 }).risk('distract', 'show', 3, U, 10, .3).solid(1, U + 1, pt, .4);
  } },
  flashmob: { at: 'open', make(S, p) { // strangers, until the same beat reaches all of them
    const n = 8, L = Array.from({ length: n }, () => S.who()), g = (i) => p(-1.95 + (i % 4) * 1.3, i < 4 ? .55 : -.75), U = 9; L.forEach((a, i) => { a.enter(S.R(0, 6), g(i)); a.until(U + i * .55, S.one(['phone', 'look', 'stand']), { face: S.R(0, 6) }); a.beat = .3; a.do('dance', 30 - i * .55 - 9, { face: p(-1.95 + (i % 4) * 1.3, 9), rate: 1 }).do('h_clap', 3, { rate: 1 }).do('dance', 8, { rate: 1 }).do('h_bow', null); a.do(S.one(['phone', 'stand']), S.R(.5, 2)).leave(); });
    S.crowd(3, 12, 40, 3.7, { clips: ['film', 'h_clap', 'look'] }); S.cheer(38.5, 18).draw(10, 42, 19, { film: .6, share: .6 }).risk('distract', 'show', U, 42, 18, .8);
  } },
  band: { at: 'mid', make(S, p) { // brass and a big drum, straight through the middle of the day
    const d = S.one([-1, 1]), A = S.exit({ min: 22, dir: -d, far: true }), B = S.exit({ min: 22, dir: d, far: true, not: A }), v = 1.12, L = [['mega', -.0], ['trumpet', .45], ['trumpet', -.45], ['bassdrum', 0], ['trumpet', .45], ['trumpet', -.45]]; L.forEach(([k, off], i) => { const a = S.who(), dr = k === 'bassdrum', clip = dr ? 'h_bass_walk' : i ? 'h_horn_walk' : 'h_sign_walk'; a.v = v; a.pass(i * 1.15, p(0, 1.0), A, B, { off, clip, v }); if (dr) { S.prop('bassdrum').key(-1e4, S.hold(a, 'chest', { y: -.10, z: .40 })); for (const h of ['r', 'l']) S.prop('beater').key(-1e4, S.hold(a, h, { rx: -.3 })); } else if (i) S.prop('trumpet').key(-1e4, S.hold(a, 'head', { y: .035, z: .115 })); else S.prop('placard', PAL.cab).key(-1e4, S.hold(a, 'r', { up: true })); });
    const a = S.cast[2]; for (let u = -14; u < 22; u += 6) S.beats.push({ u, a, pt: null, r: 13, share: .5, kind: 'watch', film: .55 }); S.risk('distract', 'show', -16, 24, 15, .65, { a }).risk('free', 'crowd', -6, 12, 8, .15, { a });
  } },
  march: { at: 'mid', make(S, p) { // blank boards, a banner between two, and whoever joins at the back
    const d = S.one([-1, 1]), A = S.exit({ min: 20, dir: -d, far: true }), B = S.exit({ min: 20, dir: d, far: true, not: A }), v = .98, n = 8 + Math.floor(S.rnd() * 3), l = S.who(), r = S.who(); const stop = S.chance(.6), go = (a, off, clip, u, still) => { a.v = v; a.pass(u, p(0, .9), A, B, { off, clip, v }, stop ? { u: 4, dur: 10, clip: still, face: S.yaw + (off > 0 ? .3 : -.3) } : null); }; go(l, .85, 'h_hold_walk', 0, 'h_hold'); go(r, -.85, 'h_hold_walk', 0, 'h_hold');
    const span = S.between(l, r, -.35); S.prop('banner').key(-1e4, (u, M) => { if (!span(u, M)) return false; const w = Math.hypot(l.o.x - r.o.x, l.o.z - r.o.z); if (w < .35) return false; M.scale(_s1.set(clamp((w + .25) / 3, .15, 1.1), 1, 1)); return true; }); for (let i = 0; i < n; i++) { const a = S.who(), u = 1.5 + i * .95, off = [.55, -.5, 0][i % 3] + S.R(-.1, .1), loud = i === 2; go(a, off, loud ? 'h_hold_walk' : 'h_sign_walk', u, loud ? 'h_loud' : 'h_sign'); if (loud) S.prop('mega').key(-1e4, S.hold(a, 'head', { y: .04, z: .15 })); else S.prop('placard', S.one([PAL.white, PAL.bone, PAL.cab, PAL.cream, PAL.red]), S.R(.9, 1.1)).key(-1e4, S.hold(a, 'r', { up: true, rz: S.R(-.10, .10) })); }
    for (let u = -10; u < 26; u += 5) S.beats.push({ u, a: l, pt: null, r: 13, share: .45, kind: 'watch', film: .5 }); S.risk('distract', 'show', -14, 30, 16, .6, { a: l }).risk('free', 'crowd', 0, 14, 11, .4, { a: l }).risk('hurt', 'crash', 0, 12, 1.5, .12, { a: l });
  } },

  // ------------------------------------------------ small human things
  proposal: { at: 'steps', make(S) { // on the red steps, with the whole square watching
    const x = S.x, z = S.z, y = S.chance(.72), a = S.who('man'), b = S.who('woman'), E = S.exit({ max: 60 }), foot = [x, TKTS.zFront + 1], fb = [x + .5, foot[1]], fa = [x - .5, foot[1]], L = [x + .42, z], K = [x - .42, z], f = S.who(); b.enter(-14, fb, { exit: E, off: .4 }).to(L, { line: true, v: .75, at: 0 }).do('look', 5, { face: [x + 5, 160] }); a.enter(-13, fa, { exit: E, off: -.4 }).to(K, { line: true, v: .75, at: .4 }).do('look', 3.2, { face: [x + 5, 160] }).do('stand', 1.2, { face: b });
    S.prop('ringbox').key(5.4, S.hold(a, 'r', { up: true, y: .05, z: .02 }), { blend: 0 }).hide(y ? 13.6 : 14); a.do('h_kneel', y ? 7.6 : 8.6, { face: b, fade: .8 }); b.do('stand', 2.8, { face: a, fade: .5 }).do('h_wring', 2.4, { face: a }); f.enter(-6, [x - .6, foot[1] + .8]).until(3, 'phone').do('film', 14, { face: [x, z] });
    if (y) { b.do('h_clap', 1.6, { rate: 1.6 }).do('stand', .8); a.do('stand', .6, { fade: .8 }).to([x - .05, z], { line: true, v: .8 }).do('h_hug', 5, { face: b }); b.do('h_hug', 5.4, { face: a }).do('h_wave', 2, { face: [x, z + 20] }); a.do('h_wave', 2.2, { face: [x, z + 20] }); const U = 23; a.until(U).to([x - .4, foot[1]], { line: true, v: .75 }).leave({ exit: E, off: -.4 }); b.until(U).to([x + .4, foot[1]], { line: true, v: .75 }).leave({ exit: E, off: .4 }); f.do('h_clap', 4).leave(); S.cheer(14.2, 24); }
    else { b.do('argue', 1.8).do('h_wring', 1.6).to(foot, { line: true, v: 1.1 }).leave({ exit: E, v: 1.7 }); a.do('stand', 2.4, { follow: b, fade: .9 }).do('sit', 13, { face: [x + 3, 160], fade: .7 }).do('stand', 1).to(foot, { line: true, v: .7 }).leave({ v: 1.0 }); f.do('h_wring', 2.4).leave({ v: 1.5 }); }
    const c = S.who(), g = S.who(); c.enter(2, [x + 1.6, foot[1] + .6]).do('look', 5, { face: [x, z] }).do(y ? 'h_clap' : 'look', 9).leave(); g.enter(3, [x - 1.8, foot[1] + .5]).do('film', 13, { face: [x, z] }).leave(); S.draw(5, 16, 22, { film: .6, share: .5 }).risk('distract', 'show', 4, 20, 22, .6);
  } },
  photo: { at: 'open', make(S, p) { // back a bit, back a bit more
    const n = 3 + Math.floor(S.rnd() * 3), E = S.exit(), L = Array.from({ length: n }, () => S.who()), c = S.who(), G = (i) => p((i - (n - 1) / 2) * .62, (i % 2) * -.35), pose = ['h_wave', 'point', 'h_clap', 'stand', 'handsUp']; L.forEach((a, i) => a.enter(i * .6, G(i), { exit: E, off: (i % 3 - 1) * .4 }).until(6, 'look', { face: p(0, 5) })); c.enter(.5, p(.2, 1.7), { exit: E }).do('h_wave', 1.4, { face: p(0, 0) }).do('film', 2.4).to(p(.1, 2.5), { line: true, rev: true, v: .6 }).do('film', 2, { face: p(0, 0) }).to(p(-.1, 3.2), { line: true, rev: true, v: .6 }).do('film', 4, { face: p(0, 0) });
    L.forEach((a, i) => { for (let k = 0; k < 3; k++) a.do(pose[(i + k * 2) % pose.length], 3.4, { face: p(0, 6) }); }); const u = 17, bump = S.chance(.45); if (bump) { const s = S.who('man'); s.enter(u - 3, p(-.6, 3.4), { v: 1.6 }).do('hurt', .7, { face: c }).do('argue', 2.2, { face: c }).leave({ v: 1.6 }); c.until(u - 3, 'film', { face: p(0, 0) }).do('hurt', .7).do('h_wring', 2.2, { face: s }); } const x = L[0]; x.to(p(-.5, 2.2), {}).do('point', 1.4, { face: c }); c.to(G(0), {}).do('h_wave', 4, { face: p(0, 5) }); x.to(p(0, 2.6), { line: true }).do('film', 4, { face: p(0, 0) }); L.slice(1).forEach((a, i) => a.until(u + 9 + i * .3, i % 2 ? 'h_wave' : 'stand', { face: p(0, 6) })); const U = Math.max(c.cur.u, x.cur.u, u + 9); [...L, c].forEach((a, i) => a.until(U + i * .3, 'stand').leave({ exit: S.H.exits.includes(S.way2) ? S.way2 : (S.way2 = S.exit({ not: E })), off: (i % 3 - 1) * .4 })); S.draw(6, U, 7, { share: .2, film: 0 }).risk('distract', 'show', 5, U, 7, .2);
  } },
  tour: { at: 'open', exact: 1, make(S, p) { // one who knows the way and a handful who have come from far
    const g = S.who(), n = 4 + Math.floor(S.rnd() * 3), E = S.exit(), F = S.exit({ not: E }), U = S.R(34, 42), L = Array.from({ length: n }, () => S.who()), at = (i) => { const th = (i / (n - 1) - .5) * 2.0, q = 2.1 + (i % 2) * .75; return p(Math.sin(th) * q, Math.cos(th) * q - .4); }, up = [p(-9, 5), p(9, 7), p(1, 12)];
    g.enter(0, p(0, -.5), { exit: E }).do('waveBig', null, { face: p(0, 4) }); let k = 0; while (g.cur.u < U - 7) { const u = g.cur.u, f = up[k++ % 3]; g.do('talkE', S.R(4.5, 6), { face: p(S.R(-1, 1), 4) }).do('pointSign', null, { face: f }); L.forEach((a, i) => { a.segs.length || a.enter(.8 + i * .75, at(i), { exit: E, off: (i % 3 - 1) * .4 }); a.until(Math.max(u + 1, a.cur.u), S.one(['listen', 'nodAlong', 'stand2']), { face: g }); a.until(u + 5.6 + i * .15, S.one(['listen', 'nodAlong', 'stand3']), { face: g }).until(g.cur.u + i * .12, S.one(i % 3 ? ['look', 'look2', 'look3'] : ['photo', 'film']), { face: f }); }); }
    const m = L[1]; for (const a of L) if (a !== m) a.until(U - 1 + a.beat, S.one(['photo', 'lookUp', 'laugh']), { face: S.one(up) }); m.do('readMap', null, { face: g }); g.do('waveBig', null, { face: p(0, 4) }); const V = Math.max(U, m.cur.u, g.cur.u) + .4; g.until(V, 'stand').leave({ exit: F, v: 1.1 }); L.forEach((a, i) => a.until(V + 1.2 + i * .7, 'stand2').leave({ exit: F, off: (i % 3 - 1) * .5, v: 1.15 })); S.draw(6, U, 10, { film: .3, share: .2 }).risk('distract', 'show', 5, U, 9, .3);
  } },
  warmup: { at: 'open', exact: 1, make(S, p) { // before the run: one shows it, the rest a little behind, and off they go
    const n = 4 + Math.floor(S.rnd() * 2), E = S.exit(), F = S.exit({ min: 18, not: E }), L = Array.from({ length: n }, () => S.who()), at = (i) => (i ? p((i - n / 2) * 1.45, -.7 - (i % 2) * .75) : p(0, 1.35)), f = (i) => (i ? L[0] : p(0, -3)); L.forEach((a, i) => { a.v = 2.3; a.enter(i * .9, at(i), { exit: E, off: (i % 3 - 1) * .4, clip: 'jog', v: 2.3 }).until(7, S.one(['neckRoll', 'stand', 'stand2', 'drink']), { face: f(i) }); a.beat = .45 + .1 * (i % 2); });
    for (let k = 0; k < 3; k++) L.forEach((a, i) => a.until(8 + k * 9.6 + (i ? .35 + i * .12 : 0), 'stand', { face: f(i) }).do('limber', 7.8, { face: f(i), rate: 1 }).do(['neckRoll', 'stampCold', 'h_clap'][k], k === 1 ? 1.4 : null, { face: f(i) })); const U = Math.max(...L.map((a) => a.cur.u)) + .4; L.forEach((a, i) => a.until(U + i * .55, 'stand').leave({ exit: F, off: (i % 2 ? 1 : -1) * .42, clip: 'jog', v: 2.45 })); S.draw(9, U, 9, { film: .25, share: .2 }).risk('distract', 'show', 8, U, 8, .25);
  } },
  lesson: { at: 'open', exact: 1, make(S, p) { // a dance class that did not fit indoors
    const n = 5 + Math.floor(S.rnd() * 2), E = S.exit(), t = S.who(), bx = S.prop('boombox'), bp = p(1.9, 1.2), L = Array.from({ length: n }, () => S.who()), at = (i) => p((i % 3 - 1) * 1.45, -.45 - Math.floor(i / 3) * 1.4); bx.key(-1e4, S.hold(t, 'r', { up: true, y: -.40, ry: H })).key(.5, S.put(bp, { ry: -.6 }), { blend: .5 }); t.enter(0, p(1.55, 1.15), { exit: E }).do('h_pick', 1.3, { face: bp }).to(p(0, 1.5), { line: true }).do('waveBig', null, { face: p(0, -3) }); L.forEach((a, i) => a.enter(1 + i * .8, at(i), { exit: E, off: (i % 3 - 1) * .4 }).until(9, S.one(['nodAlong', 'stand2', 'neckRoll']), { face: p((i % 3 - 1) * 1.45, 6) }));
    t.beat = .5; for (const a of L) a.beat = .5; let u = 9; for (const [c, d] of [['groove', 6], ['dance3', 9.6], ['groove', 4.8], ['dance3', 14.4]]) { t.until(u, 'talkE', { face: p(0, -3) }).do(c, d, { rate: 1 }); L.forEach((a, i) => a.until(u + .15 + (i % 4) * .08, 'groove', { rate: 1 }).do(c, d, { rate: 1 })); u += d + (c === 'dance3' ? 2.2 : .4); } t.do('h_clap', 2.6).do('h_bow', null); L.forEach((a, i) => a.do(i % 2 ? 'h_clap' : 'applaud', 3, { face: t })); const U = t.cur.u + .6; L.forEach((a, i) => a.until(U + i * .7, i % 2 ? 'drink' : 'nodAlong').do(i % 3 ? 'waveHi' : 'waveBig', null, { face: t }).leave());
    t.until(U + 2, 'waveHi', { face: p(0, -3) }).to(p(1.55, 1.15), { line: true }).do('h_pick', 1.3, { face: bp }); bx.key(t.cur.u - .5, S.hold(t, 'r', { up: true, y: -.40, ry: H })); t.leave(); S.crowd(3, 12, U - 4, 3.6, { arc: 1.5, clips: ['film', 'nodAlong', 'groove', 'look'] }); S.cheer(u, 13).draw(10, u, 14, { film: .45, share: .4 }).risk('distract', 'show', 9, u, 13, .5);
  } },
  secret: { at: 'nook', exact: 1, make(S, p) { // it is not for everybody, and it is very good
    const a = S.who(), b = S.who(), c = S.chance(.6) ? S.who() : null, E = S.exit(), F = S.exit({ min: 9, not: E }); a.enter(0, p(-.40, 0), { exit: E, off: .35 }).do('look2', 2.6, { face: p(-5, 3) }); b.enter(.3, p(.40, 0), { exit: E, off: -.35 }).until(2.6, 'stand2', { face: p(4, 4) }); a.do('whisper', 5.4, { face: b }); b.until(5.8, 'listen', { face: a }).do('look3', 1.8, { face: p(5, 2) }).do('laugh', 4, { face: a }); a.do('laugh', 3.6, { face: b }).do('talkE', 5, { face: b }); b.do('whisper', 5.4, { face: a }).do('laugh', 3, { face: a }); a.until(b.cur.u, 'nodAlong', { face: b });
    let U = Math.max(a.cur.u, b.cur.u); if (c) { c.enter(U - 1, p(0, 1.05)).do('waveHi', null, { face: a }).do('talkC', 3, { face: b }); a.until(U + .8, 'look', { face: c }).do('nodAlong', 3.4, { face: c }).do('laugh', 2.4, { face: b }); b.until(U + 1, 'look2', { face: c }).do('shrug', null, { face: c }).do('laugh', 2.6, { face: a }); c.do('shrug', null, { face: a }).do('laugh', 2, { face: b }); U = Math.max(a.cur.u, b.cur.u, c.cur.u); c.until(U + 2.4, 'laugh').leave({ exit: F, v: 1.2 }); } a.until(U + .2, 'laugh').leave({ exit: F, off: .4, v: 1.2 }); b.until(U + .2, 'laugh').leave({ exit: F, off: -.4, v: 1.2 });
  } },
  farewell: { at: 'mid', exact: 1, make(S, p) { // three times goodbye, and once more from over there
    const a = S.who(), b = S.who(), E = S.exit(), F = S.exit({ dir: 1, not: E }), G = S.exit({ dir: -1, not: F }), d = S.prop('duffel'), bp = p(1.0, -.25); d.key(-1e4, S.hold(b, 'r', { up: true, y: -.40 })).key(.7, S.put(bp), { blend: .4 }); a.enter(0, p(-.24, 0), { exit: E, off: .35 }); b.enter(.1, p(.24, 0), { exit: E, off: -.35 }); a.until(1.4, 'stand', { face: b }).do('h_hug', 4.6, { face: b }).do('fixCoat', null).do('talkA', 3.4, { face: b }); b.until(1.4, 'stand', { face: a }).do('h_hug', 4.6, { face: a }).until(a.cur.u, 'nodAlong', { face: a }).to(p(.82, -.05), { line: true, v: .9 }).do('h_pick', 1.5, { face: bp }); d.key(b.cur.u - .6, S.hold(b, 'r', { up: true, y: -.40 }));
    const u = b.cur.u; b.to(p(3.3, .3), { v: 1.1 }).do('h_wave', 2.2, { face: p(-.24, 0) }); a.until(u + 1.6, 'stand', { follow: b }).do('blowKiss', null, { face: p(3.3, .3) }).do('waveBig', null, { face: p(3.3, .3) }).until(b.cur.u + 5, 'h_wave', { follow: b }).do('fixHair', null).do('stand4', 1.6, { follow: b }).leave({ exit: G, v: 1.0 }); b.leave({ exit: F, v: 1.35 });
  } },
  birdlunch: { at: 'mid', exact: 1, make(S, p) { // half for me, half for whoever is on the ground
    const a = S.who(), b = S.who(), U = S.R(30, 40); a.enter(0, p(-.6, 0)).do('eatSnack', null, { face: p(.4, 4) }).do('crumbs', 7, { face: p(-.8, 4) }).do('look3', 2.4); b.enter(6, p(.75, .35)).do('stand2', 2, { face: a }).do('talkB', 3.2, { face: a }).do('eatSnack', null, { face: p(.2, 4) }); a.do('talkE', 5, { face: b }).until(U, 'crumbs', { face: p(-.6, 4) }); b.until(U - 6, 'crumbs', { face: p(.6, 4) }).do('drink', null).until(U + .5, 'nodAlong', { face: a }); a.do('fixCoat', null).do('waveHi', null, { face: b }).leave({ v: 1.1 }); b.until(a.cur.u, 'waveHi', { face: a }).do('lowPhoto', null, { face: p(.3, 4) }).leave(); S.draw(12, U, 6, { film: .3, share: .2 });
  } },
  reunion: { at: 'mid', make(S, p) { // two cases let go of at the same time
    const a = S.who(), b = S.who(), E = S.exit({ dir: -1 }), F = S.exit({ dir: 1, not: E }), c = S.prop('trolleybag', S.one(TINTS), .82), d = S.prop('duffel'); a.enter(-3, p(-3.4, .2), { exit: E }).until(-.4, 'look', { face: p(5, 0) }).do('h_wave', 1.5, { face: p(4, 0) }).to(p(-.24, 0), { run: true, v: 3 }); b.enter(-2.2, p(3.4, .1), { exit: F }).until(.3, 'phone').do('h_wave', .9, { face: p(-4, 0) }).to(p(.24, 0), { run: true, v: 3 }); const q = Math.max(a.cur.u, b.cur.u); c.key(-1e4, S.tow(a)).key(1.2, S.put(p(-3.2, .5)), { blend: .4 }); d.key(-1e4, S.hold(b, 'r', { up: true, y: -.40 })).key(1.3, S.put(p(3.1, .3)), { blend: .4 });
    for (const x of [a, b]) x.until(q, 'stand').do('h_hug', 5.5, { face: x === a ? b : a }).do('stand', 1.4).do('argue', 3.4, { rate: .8 }).do('h_clap', 1.4); const V = Math.max(a.cur.u, b.cur.u); a.until(V).to(p(-3.05, .1), {}).do('h_pick', .9, { face: p(-3.2, .5) }); c.key(a.cur.u - .3, S.tow(a)); b.until(V).to(p(2.95, -.1), {}).do('h_pick', .9); d.key(b.cur.u - .3, S.hold(b, 'r', { up: true, y: -.40 })); const G = S.one([E, F]); a.leave({ exit: G, off: .35 }); b.leave({ exit: G, off: -.35 }); S.draw(1, 9, 9, { film: .2, share: .35 }).risk('distract', 'show', 1, 12, 8, .25);
  } },
  breakup: { at: 'mid', row: 1, make(S, p) { // flowers were not enough
    const a = S.who('man'), b = S.who('woman'), fl = S.prop('bouquet'), sad = S.chance(.7); a.enter(0, p(-.45, 0)).do('look', 5, { face: p(4, 5) }); fl.key(-1e4, S.hold(a, 'r', { up: true, y: .02, z: .05, rx: .35 })); b.enter(5, p(.45, 0), { not: a.from }).do('argue', 4, { face: a }); a.do('stand', 1.4, { face: b }).do('h_wring', 3.2, { face: b }); b.do('point', 1.6); fl.key(8.2, S.hold(b, 'r', { up: true, y: .02, z: .05, rx: .35 }), { blend: .3 }); b.do('argue', 1.6); const u = b.cur.u; b.do('h_shove', .75, { face: a }); fl.key(u + .3, S.put(p(-1.3, .8), { rz: H, y: .06 }), { blend: .55, arc: .7, spin: 1 }); a.until(u + .3, 'argue', { face: b }).do('hurt', .7);
    if (sad) { b.leave({ v: 1.75, back: true }); a.do('point', 1.4, { follow: b }).do('stand', 3.4, { follow: b }).to(p(-1.1, .5), { line: true }).do('h_pick', 2.2, { face: p(-1.3, .8) }); fl.key(a.cur.u - .9, S.hold(a, 'r', { rx: .4 })); a.do('stand', 2).leave({ v: .95 }); } else { b.to(p(1.9, 1), { v: 1.6 }).do('h_wring', 3); a.do('stand', 1).to(p(1.3, .8), {}).do('h_hug', 5.5, { face: b }); b.do('stand', .5, { face: a }).until(a.cur.u, 'h_hug', { face: a }); const E = S.exit(); a.leave({ exit: E, off: .35 }); b.leave({ exit: E, off: -.35 }); } S.draw(6, 14, 9, { film: .3 }).risk('distract', 'row', 6, 14, 9, .35);
  } },
  lost: { at: 'nook', make(S, p) { // a child, a stranger who kneels, a mother who runs
    const c = S.who(S.one(['man', 'woman']), .66), h = S.who(), m = S.who(), U = S.R(18, 28); c.enter(0, p(0, 0), { v: .9 }).do('look', 3, { face: p(5, 4) }).do('h_wring', 4, { face: p(-3, 5) }).until(9.4, 'h_wring', { face: p(4, 4) }); h.enter(8.6, p(-.75, .35)).do('stand', .8, { face: c }).do('h_kneel', 5, { face: c, fade: .8 }).do('stand', 1.2, { fade: .8 }); let u = h.cur.u; h.until(U - 3, 'h_wave', { face: p(0, 7) }).until(U + 1.5, 'point', { face: c }); c.until(u, 'stand', { face: h }).until(U, 'look', { face: p(3, 6) }); m.enter(U, p(.62, .3), { run: true, min: 14, v: 3.3, not: h.from }).do('h_kneel', 3.6, { face: c, fade: .5 }).do('stand', 1.6, { face: h, fade: .7 }).do('h_clap', 1.6); c.do('h_hug', 3.6, { face: m }).until(m.cur.u, 'stand', { face: h }); h.do('h_wave', 1.2).leave(); m.leave({ v: .95, off: .3 }); c.leave({ exit: S.exitOf(m), v: .95, off: -.3 }); S.draw(6, U, 8, { film: 0, share: .3 }).scare(U, 7, { kind: 'watch' }).risk('distract', 'row', 4, U, 7, .2);
  } },
  tourists: { at: 'nook', make(S, p) { // the map is right, they just disagree with it
    const a = S.who(), b = S.who(), c = S.who(), E = S.exit(), m = S.prop('paper'); a.enter(0, p(-.4, 0), { exit: E }).do('stand', 2, { face: p(.4, .2) }); b.enter(.5, p(.4, .1), { exit: E }); m.key(-1e4, S.hold(a, 'r', { up: true, y: .06, z: .06, rx: -.5 })); a.do('argue', 3).do('point', 2.2, { face: p(-6, 2) }).do('h_hold', 3, { face: b }); b.do('look', 2.4, { face: p(4, 6) }).do('point', 2.4, { face: p(7, 1) }).do('argue', 4, { face: a }); c.enter(8, p(.1, 1.2), { v: 1.5 }).do('stand', 1.6, { face: a }).do('point', 2.6, { face: S.one([p(-7, 3), p(7, 3)]) }).do('h_wave', 1).leave({ v: 1.55 }); a.until(12.4, 'h_hold', { face: c }); b.until(12.6, 'stand', { face: c }); const F = S.exit({ min: 9, not: E }); a.do('h_wave', 1).leave({ exit: F, off: .35 }); b.do('argue', 1.2, { face: a }).leave({ exit: S.chance(.2) ? E : F, off: -.35 });
  } },
  groceries: { at: 'mid', make(S, p) { // paper bag, wet bottom, oranges everywhere
    const a = S.who(), h = S.who(), bag = S.prop('sack'), n = 6, bp = p(.1, .45), F = []; a.enter(0, p(0, 0), { clip: 'h_carry_walk', v: 1.15 }); bag.key(-1e4, S.hold(a, 'chest', { y: -.42, z: .24 })).key(.15, S.put(bp, { rx: H * .95, y: .09 }), { blend: .45 }); a.do('hurt', .8).do('h_wring', 1.4, { face: bp }); for (let i = 0; i < n; i++) { const th = S.yaw + S.R(-1.3, 1.3), d = S.R(.7, 2.2), b = S.prop('fruit', i % 3 ? mix(PAL.red, PAL.cab, .55) : PAL.red); b.key(.45 + i * .06, S.roll(bp, th, d, .45 + i * .06, 1.6 + d * .4, .038), { blend: 0 }); F.push([b, [bp[0] + Math.sin(th) * d, bp[1] + Math.cos(th) * d]]); }
    a.do('h_pick', 2.4, { face: bp }); h.enter(5.4, [F[1][1][0] + .3, F[1][1][1] - .25]).do('h_pick', 2, { face: F[1][1] }); F.forEach(([b, q], i) => { const x = i % 2 ? h : a; if (i > 1) x.to([q[0] - .22, q[1] - .3], { line: true, v: .9 }).do('h_pick', 1.3, { face: q }); b.key(x.cur.u - .7, S.hold(x, i % 4 < 2 ? 'r' : 'l'), { blend: .3 }).hide(x.cur.u + .2); }); a.to(p(.1, 0), { line: true }).do('h_pick', 2.4, { face: bp }); h.to(p(.75, .55), { line: true }).do('h_carry', 1.6, { face: a }).until(a.cur.u); bag.key(a.cur.u - .6, S.hold(a, 'chest', { y: -.42, z: .24 }), { blend: .6 }); h.do('h_wave', 1.2).leave(); a.do('h_carry', 1.4, { face: h }).leave({ clip: 'h_carry_walk', v: 1.1 }); S.scare(.6, 5, { kind: 'watch' }).risk('hurt', 'crash', .5, 5, 1.6, .1).risk('distract', 'row', .3, 9, 7, .25);
  } },
  faint: { at: 'mid', make(S, p) {
    const a = S.who(), h = S.who(), k = S.who(), g = S.who(), up = S.R(17, 24); a.enter(0, p(0, 0), { v: .95, clip: 'h_stagger_walk' }).do('h_wring', 1.6); if (S.chance(.35)) a.until(up, 'sit', { fade: .9 }).do('h_pick', 1.4, { fade: .7 }); else a.do('fall', null).until(up, 'dead').do('h_kneel', 5, { fade: 1 }).do('h_pick', 1); h.enter(5.2, p(.55, .35), { run: true, v: 3 }).do('h_kneel', up - 5, { face: p(0, 0), fade: .6 }); k.enter(7, p(-.8, .9)).do('phone', 8, { face: p(0, 0) }).until(up + 5, 'look', { face: p(0, 0) }).leave(); g.enter(8.4, p(1.2, -.8)).do('h_wave', 3, { face: p(0, 6) }).until(up + 3, 'h_wring', { face: p(0, 0) }).leave(); const U = Math.max(a.cur.u, h.cur.u); a.until(U).leave({ exit: h.from, clip: 'h_stagger_walk', v: .85, off: .28 }); h.until(U, 'h_pick').leave({ exit: h.from, v: .86, off: -.32 }); S.scare(3, 9, { kind: 'back', share: .6 }).draw(4, up, 11, { film: .35, share: .5 }).risk('distract', 'row', 3, up + 3, 11, .55);
  } },
  spill: { at: 'mid', row: 1, make(S, p) { // coffee, and whose fault it was
    const a = S.who(), b = S.who(), c = S.prop('cup'), hit = S.chance(.4); a.enter(0, p(-.3, 0), { clip: 'h_hold_walk', v: 1.35 }); b.enter(.1, p(.3, .1), { not: a.from, v: 1.6 }); c.key(-1e4, S.hold(a, 'r', { up: true, y: .05 })).key(.1, S.put(p(.1, .8), { rx: H, y: .035 }), { blend: .5, arc: .5, spin: 1 }); a.do('hurt', .7, { face: b }).do('argue', 3.6, { face: b }).do('point', 1.4); b.do('hurt', .7, { face: a }).do('h_wring', 2, { face: a }).do('argue', 3, { face: a }); S.smoke(.15, .3, (o) => { const q = p(.1, .4); o.x = q[0]; o.y = .9; o.z = q[1]; return o; }, { n: 4, life: .5, size: [.05, .28], rise: -.6, drift: .2, col: [.10, .06, .04], a: .8, burst: true });
    if (hit) { a.do('h_shove', .75); b.until(a.cur.u - .5, 'argue').do('hurt', .8).leave({ v: 1.8 }); a.do('argue', 1.6, { follow: b }).leave(); S.risk('hurt', 'fists', 5, 8, 1.4, .25); } else { b.to(p(.72, .18), { line: true, rev: true, v: .9 }).do('h_bow', null, { face: a }); a.do('stand', 1.6, { face: b }).leave(); b.leave(); } S.scare(.4, 6, { kind: 'watch' }).draw(1, 8, 8, { film: .4 }).risk('distract', 'row', 0, 8, 9, .35);
  } },
  suitcase: { at: 'mid', make(S, p) { // the zip goes, and a whole wardrobe with it
    const a = S.who(), h = S.who(), t = S.one(TINTS), c = S.prop('trolleybag', t, .82), cp = p(-.3, .5), n = 7, L = []; a.enter(0, p(0, 0), { v: 1.5 }).do('hurt', .6).do('stand', 1.2, { face: cp }).do('h_wring', 1.2); c.key(-1e4, S.tow(a)).key(.1, S.put(cp, { rx: -H, y: .13 }), { blend: .4 }); for (let i = 0; i < n; i++) { const th = i * 2.4, d = .35 + .85 * Math.sqrt(i / n), q = [cp[0] + Math.sin(th) * d, cp[1] + Math.cos(th) * d], k = S.prop('cloth', S.one(TINTS), S.R(.9, 1.35)); k.key(.35, S.put(cp, { y: .2 }), { blend: 0 }).key(.4 + i * .05, S.put(q, { ry: th }), { blend: .5, arc: .5, spin: .5 }); L.push([k, q]); }
    a.do('h_pick', 2, { face: cp }); h.enter(6, p(.9, 1)).do('h_pick', 2.4, { face: cp }); L.forEach(([k, q], i) => { const x = i % 3 === 2 ? h : a; x.do('h_pick', 1.5, { face: q }); k.key(x.cur.u - .8, S.put(cp, { y: .24 }), { blend: .6, arc: .5 }).hide(x.cur.u); }); h.do('h_wave', 1).leave(); a.do('h_pick', 1.4, { face: cp }); c.key(a.cur.u - .5, S.tow(a)); a.leave({ v: 1.6 }); S.scare(.5, 6, { kind: 'watch' }).draw(1, 12, 8, { film: .3, share: .3 }).risk('hurt', 'crash', .5, 10, 1.4, .1).risk('distract', 'row', .4, 12, 8, .3);
  } },
  drunk: { at: 'mid', make(S, p) {
    const a = S.who('man'), b = S.who(), sit = S.chance(.5); a.enter(0, p(0, 0), { clip: 'h_stagger_walk', v: .8, weave: .45, min: 14 }).do('h_wave', 2.2, { face: p(0, 5) }).do('dance', 5, { rate: .7 }); b.enter(8, p(.75, .2), { v: 1.4 }).do('stand', 1.6, { face: a }); a.do('h_hug', 1.6, { face: b }); b.do('h_shove', .75, { face: a }); a.do('hurt', .7).to(p(-.62, -.16), { line: true, rev: true, v: 1.2 }); if (sit) { a.do('sit', 9, { fade: .7 }).do('h_pick', 1.2); b.do('argue', 1.6).do('h_wring', 2).leave(); } else { a.do('fall', null).do('dead', 6).do('h_pick', 1.4); b.do('hurt', .5).do('h_kneel', 5, { face: a }).do('stand', 1).leave(); S.scare(12, 7, { kind: 'back' }); } a.leave({ clip: 'h_stagger_walk', v: .8, weave: .5 }); S.draw(2, 14, 8, { film: .4, share: .3 }).risk('hurt', 'crash', a.start, a.end, .9, .15, { a }).risk('distract', 'row', 1, 16, 8, .3);
  } },

  glove: { at: 'mid', make(S, p) { // one falls without a sound; somebody runs after it
    const a = S.who(), b = S.who(), A = S.exit({ min: 9 }), B = S.exit({ min: 14, not: A }), g = S.prop('cloth', S.one(TINTS), .62), o = p(.18, .1), q = S.ahead(p(0, 0), B, S.R(6.5, 9)), way = S.one(['back', 'back', 'both', 'late']), lay = S.put(o, { ry: S.R(0, 6) });
    a.enter(0, p(0, 0), { exit: A, fo: true, v: 1.25, even: true }).to(q, { fi: true, v: 1.25, even: true }); g.key(-1e4, S.hold(a, 'l', { y: .02 })).key(-.15, lay, { blend: .45 }); b.enter(1.6, p(.62, .35), { not: B }).do('look', .7, { face: o }).do('h_pick', 1.2, { face: o }); g.key(b.cur.u - .5, S.hold(b, 'r', { y: .02 })); b.do('h_wave', .9, { face: q });
    const dx = q[0] - S.x, dz = q[1] - S.z, l = Math.hypot(dx, dz) || 1, near = [q[0] - dx / l * .8, q[1] - dz / l * .8];
    if (way === 'late') { a.leave({ exit: B, v: 1.5 }); b.to(near, { run: true, v: 3 }).do('look', 2.6, { follow: a }).do('shrug', null).do('look', 2, { face: p(3, 3) }).leave({ v: 1.2 }); return; } // gone round the corner; it goes along in the hand
    b.to(near, { run: true, v: 2.9 }); const u = Math.max(a.cur.u + .3, b.cur.u); b.until(u, 'h_wave', { face: a }).do('h_give', 1.7, { face: a }); a.until(u - .1, 'checkBag', { fade: .5 }).do('startle', .8, { face: b }).do('stand', 1.4, { face: b }); g.key(u + .85, S.hold(a, 'l', { y: .02 }), { blend: .3 }); a.do(way === 'both' ? 'laugh' : 'waveHi', way === 'both' ? 2.2 : null, { face: b }); b.do(way === 'both' ? 'laugh' : 'waveHi', way === 'both' ? 2.4 : null, { face: a }).leave({ not: B }); a.leave({ exit: B }); S.risk('distract', 'row', 2, u + 2, 5, .12);
  } },
  lace: { at: 'nook', make(S, p) { // a small shoe has come undone
    const m = S.who(), c = S.who(null, S.R(.60, .70)), E = S.exit(), F = S.exit({ not: E, min: 8 }), look = S.chance(.6), v = .95; m.enter(0, p(-.30, 0), { exit: E, off: -.3, v }); c.enter(.25, p(.34, 0), { exit: E, off: .3, v }).do('stand', 1, { face: p(.4, 5) }); m.do('stand', .9, { face: c }).to(p(-.17, .56), { line: true, v: .7 }); const u = m.cur.u + .2; m.do('h_lace', S.R(5, 7.5), { face: p(.34, .02), fade: .7, pin: true }); const z = m.cur.u;
    if (look) { const s = S.who(); c.do('look', 2, { face: p(5, 3) }).do('h_wave', 2.2, { face: p(2.2, 2.6), pin: true }); s.enter(u + 1.4, p(2.3, 2.7), { v: 1.1 }).do('stand', .5, { face: c }).do(S.one(['waveHi', 'laugh', 'h_bow']), null, { face: c }).leave(); } c.until(z, 'stand', { face: p(.4, 5), pin: true }); m.do('stand', .9, { face: c, fade: .7 }); if (S.chance(.5)) c.do('laugh', 1.8, { face: m }); const w = Math.max(m.cur.u, c.cur.u); m.until(w, 'stand', { face: c }).leave({ exit: F, off: -.3, v }); c.until(w + .2, 'h_clap').leave({ exit: F, off: .3, v });
  } },
  papers: { at: 'mid', make(S, p) { // a folder, a gust, and five strangers who suddenly dance
    const a = S.who(), n = 7, wind = S.yaw + S.R(-1.0, 1.0), pt = p(0, .3), L = [], hands = [a, S.who(), S.who()]; a.enter(0, p(0, 0), { v: 1.35 }).do('startle', .7).do('h_wring', .8, { face: [pt[0] + Math.sin(wind) * 2, pt[1] + Math.cos(wind) * 2] }); hands[1].enter(S.R(1.4, 2.6), p(1.2, 1.3), { not: a.from, v: 1.5 }); hands[2].enter(S.R(3, 5), p(-1.4, 1.1), { v: 1.4 });
    for (let i = 0; i < n; i++) { const th = wind + S.R(-.55, .55), d = S.R(.8, 3.0), far = i === n - 1 ? 9 : d, q = [pt[0] + Math.sin(th) * far, pt[1] + Math.cos(th) * far], to = MAP.free(q[0], q[1], .12) ? q : [pt[0] + Math.sin(th) * .8, pt[1] + Math.cos(th) * .8], f = S.prop('paper', null, .85), T = 1.6 + far * .55; f.key(-1e4, S.hold(a, 'l', { up: true, y: .04, x: .02 * i * .3, rx: -.4, ry: i * .06 })).key(.1 + i * .07, S.blow(pt, to, .1 + i * .07, T, .7, i * 1.7), { blend: .3 }); if (i < n - 1) L.push([f, to]); } // the last one is never caught
    L.forEach(([f, q], i) => { const x = hands[i % 3], c = x.cur, dx = q[0] - c.x, dz = q[1] - c.z, l = Math.hypot(dx, dz) || 1; if (l > .45) x.to([q[0] - dx / l * .34, q[1] - dz / l * .34], { v: l > 1.6 ? 2.6 : 1.4, run: l > 1.6 }); if (i === 1) x.do('h_stamp', null, { face: q }); x.do('h_pick', 1.1, { face: q }); f.key(x.cur.u - .5, S.hold(x, 'r', { up: true, y: .04, rx: -.4 }), { blend: .3 }); });
    const u0 = a.cur.u; let z = u0; for (const [i, x] of [[1, hands[1]], [2, hands[2]]]) { const q = [a.cur.x + (i === 1 ? .62 : -.62), a.cur.z + .30]; x.to(q, {}).until(u0 + .4 + i, 'stand', { face: a }).do('h_give', 1.7, { face: a }); const g = x.cur.u - .85; for (let k = i; k < L.length; k += 3) L[k][0].key(g, S.hold(a, 'l', { up: true, y: .04, rx: -.4, ry: k * .06 }), { blend: .3 }); z = Math.max(z, x.cur.u); x.do(S.one(['waveHi', 'laugh', 'shrug']), null, { face: a }).leave(); } a.until(z, 'stand', { face: hands[1] }).do('h_bow', null, { face: hands[2] }).do('look', 2, { face: [pt[0] + Math.sin(wind) * 8, pt[1] + Math.cos(wind) * 8] }).do('shrug', null).leave({ v: 1.5 });
    S.scare(.3, 7, { kind: 'watch', share: .6 }).risk('distract', 'row', .3, 10, 7, .25);
  } },
  elbow: { at: 'mid', make(S, p) { // the pavement is long today; a stranger offers an arm
    const a = S.who(), h = S.who(), E = S.exit({ min: 8 }), F = S.exit({ min: 14, not: E }), v = .72, st = S.exit({ not: E }); a.enter(0, p(0, 0), { exit: E, v: .62, clip: 'walkTired' }).do('h_wring', 2.4).do('stand', 2.4, { face: p(2, 5) }).do('stretch', null); h.enter(6.2, p(.72, .30), { exit: st, v: 1.35 }).do('stand', 1.1, { face: a }).do('h_give', 1.7, { face: a }); a.until(9.4, 'stand', { face: h });
    if (S.chance(.16)) { a.do('shrug', null, { face: h }).do('waveHi', null, { face: h }).leave({ exit: F, v: .7, clip: 'walkTired' }); h.do('laugh', 2, { face: a }).leave({ not: F }); return; } // thank you, no
    a.do('laugh', 1.8, { face: h }); h.do('talkA', 2.4, { face: a }); const u = Math.max(a.cur.u, h.cur.u); const c = a.cur, W = new Way(S.path([c.x, c.z], F.node)); W.at(.6, _p); const dx = _p.x - c.x, dz = _p.z - c.z, l = Math.hypot(dx, dz) || 1, yaw = Math.atan2(dx, dz); // the slow one goes on the left of the way, the helper on the right
    h.until(u, 'stand', { face: a }).to([c.x - dz / l * .58, c.z + dx / l * .58], { v: .9 }).do('stand', .8, { face: yaw, pin: true }); a.until(h.cur.u, 'stand', { face: yaw }); a.leave({ exit: F, v, clip: 'h_holdon_walk', even: true }); h.beside(a, .56, { clip: 'h_elbow_walk' });
  } },
  sidestep: { at: 'mid', make(S, p) { // both to the left, both to the right, and again
    const a = S.who(), b = S.who(), E = S.exit({ dir: -1, min: 8 }), F = S.exit({ dir: 1, min: 8, not: E }), n = 2 + Math.floor(S.rnd() * 3), d0 = S.one([-1, 1]); a.enter(0, p(-.52, 0), { exit: E, v: 1.45 }); b.enter(.05, p(.52, 0), { exit: F, v: 1.4 }); let z = 0;
    const w = (k) => { const q = p(0, k), o = p(0, 0); return [q[0] - o[0], q[1] - o[1]]; }; for (let i = 0; i < n; i++) { const to = (i % 2 ? -1 : 1) * d0 * S.R(.30, .42), go = w(to - z); z = to; a.do('stand', .30 + S.R(0, .1), { face: b, keep: true }).do('walk', .62, { go }); b.until(a.cur.u - .60, 'stand', { face: a, keep: true }).do('walk', .62, { go }); }
    const u = Math.max(a.cur.u, b.cur.u), kind = S.one(['laugh', 'bow', 'turn']); a.until(u, 'stand', { face: b }); b.until(u, 'stand', { face: a }); if (kind === 'laugh') { a.do('laugh', 2.2, { face: b }); b.do('laugh', 2.6, { face: a }); } else if (kind === 'bow') { a.do('h_bow', null, { face: b }); b.do('h_give', 1.7, { face: a }); } else { a.do('shrug', null, { face: b }); b.do('pointSign', null, { face: a }); }
    a.leave({ exit: F, off: .5, v: 1.45 }); b.until(b.cur.u + .4, 'stand', { face: a }).leave({ exit: E, off: .5, v: 1.4 }); S.scare(3, 5, { kind: 'watch', share: .3 });
  } },
  surprise: { at: 'mid', make(S, p) { // waiting, phone, waiting; and then two hands on the shoulders
    const a = S.who(), f = S.who(), E = S.exit(), F = S.exit({ min: 9, not: E }), U = S.R(9, 14), wrong = S.chance(.2); a.enter(0, p(0, 0), { exit: E }).do('waitWatch', 3, { face: p(1, 6) }).until(U - 2.6, 'phone').until(U, 'look', { face: p(-2, 7) }); f.enter(U - 2.1, p(.1, -1.35), { v: 1.3 }).do('stand', .35, { face: a, keep: true }).to(p(.02, -.42), { line: true, v: .75, clip: 'walkLight', pin: true }); f.until(U, 'stand', { face: a, pin: true }).do('grab', .7, { face: a }); a.do('startle2', null, { face: p(-2, 7), keep: true });
    if (wrong) { f.to(p(.05, -.95), { line: true, rev: true, v: 1.2 }).do('h_wring', 2.4, { face: a }).do('h_bow', null, { face: a }).leave({ v: 1.7 }); a.do('look', 1.6, { face: f }).do('laugh', 1.8, { face: f }).until(U + 13, 'phone', { face: p(1, 6) }).leave({ exit: F }); } // not the back it looked like
    else { f.do('laugh', 1.7, { face: a, pin: true }); a.do('laugh', 1.2, { face: f, pin: true }); const q = Math.max(a.cur.u, f.cur.u); a.until(q, 'stand', { face: f, pin: true }).do('h_hug', 2.8, { face: f }).do('talkB', 3, { face: f }); f.until(q, 'stand', { face: a, pin: true }).do('h_hug', 3, { face: a }).do('talkC', 2.6, { face: a }); const z = Math.max(a.cur.u, f.cur.u); a.until(z, 'stand', { face: f }).leave({ exit: F, off: .35 }); f.until(z, 'stand', { face: a }).leave({ exit: F, off: -.35 }); } S.risk('distract', 'show', U, U + 5, 5, .12);
  } },
  snapshots: { at: 'nook', make(S, p) { // one telephone, three heads
    const L = [0, 1, 2].map(() => S.who()), E = S.exit(), F = S.exit({ not: E }), G = [p(-.52, 0), p(0, -.42), p(.52, .02)], t = S.prop('phone'), h = (a) => S.hold(a, 'r', { x: .014, y: -.012 }); L.forEach((a, i) => a.enter(i * .5, G[i], { exit: E, off: (i - 1) * .42 })); let u = 3.2; L.forEach((a) => a.until(u, 'stand', { face: p(0, .5) })); t.key(2.4, h(L[0]), { blend: 0 });
    const order = S.one([[0, 1, 2], [0, 2, 1], [0, 1, 0]]); order.forEach((k, i) => { const T = S.R(3.4, 5.2); L.forEach((a, j) => { const f = { face: j === k ? p(0, .5) : L[k] }; if (j === k) a.do('h_hold', T, f); else a.do(S.one(['look', 'laugh', 'listen', 'talkA']), T * .55, f).until(u + T, S.one(['laugh', 'look', 'pointSign']), f); }); u += T; const nx = order[i + 1]; if (nx !== undefined && nx !== k) { L[k].do('h_give', 1.4, { face: L[nx] }); L.forEach((a, j) => { if (j !== k) a.do('stand', 1.4, { face: L[k] }); }); t.key(u + .7, h(L[nx]), { blend: .3 }); u += 1.4; } });
    t.hide(u + .3); L.forEach((a, i) => a.do(i === 1 ? 'talkD' : 'laugh', 2.2 + i * .3, { face: p(0, 0) })); const z = Math.max(...L.map((a) => a.cur.u)); L.forEach((a, i) => a.until(z + i * .2, 'stand').leave({ exit: F, off: (i - 1) * .55, v: 1.2 }));
  } },
  hatchase: { at: 'mid', make(S, p) { // every time the fingers are there, the hat is not
    const a = S.who('man'), hat = S.prop('hat', null), wind = S.yaw + S.R(-.9, .9), n = 2 + Math.floor(S.rnd() * 2), on = S.hold(a, 'head', { y: .195, z: .005 }), Q = [p(0, .1)], c = S.who(); for (let i = 0; i < n + 1; i++) { const b = Q[i], th = wind + S.R(-.7, .7), d = S.R(1.4, 2.3); let q = [b[0] + Math.sin(th) * d, b[1] + Math.cos(th) * d]; if (!MAP.line(b[0], b[1], q[0], q[1], .30, false)) q = [b[0] - Math.sin(th) * 1.2, b[1] - Math.cos(th) * 1.2]; Q.push(MAP.line(b[0], b[1], q[0], q[1], .30, false) ? q : [b[0] + .25, b[1] + .2]); }
    a.enter(0, p(0, 0), { v: 1.3 }).do('startle', .6); hat.key(-1e4, on).key(.15, S.blow(Q[0], Q[1], .15, 1.7, 1.1, 1, 0), { blend: .2 }); const reach = (q) => { const x = a.cur, dx = q[0] - x.x, dz = q[1] - x.z, l = Math.hypot(dx, dz) || 1; return [q[0] - dx / l * .42, q[1] - dz / l * .42]; };
    for (let i = 1; i <= n; i++) { a.to(reach(Q[i]), { run: true, v: 2.8 }).do('h_pick', .75, { face: Q[i] }); hat.key(a.cur.u - .3, S.blow(Q[i], Q[i + 1], a.cur.u - .3, 1.3, .35, i * 2, 0), { blend: 0 }); }
    const e = Q[n + 1], u = a.cur.u; if (S.chance(.65)) { c.enter(u + 1.1, [e[0] + .40, e[1] + .10], { v: 1.4 }).do('h_stamp', null, { face: e }).do('h_pick', 1.1, { face: e }); hat.key(c.cur.u - .45, S.hold(c, 'r', { up: true, y: -.05 })); a.do('look', .6, { face: e }).to([e[0] - .45, e[1] + .05], {}); const g = Math.max(a.cur.u, c.cur.u) + .2; a.until(g, 'h_wring', { face: c }); c.until(g, 'stand', { face: a }).do('h_give', 1.7, { face: a }).do('laugh', 1.8, { face: a }).leave(); hat.key(g + .85, S.hold(a, 'r', { up: true, y: -.05 }), { blend: .3 }); a.do('stand', 1.6, { face: c }).do('h_bow', null, { face: c }); hat.key(a.cur.u - .3, on, { blend: .4 }); a.leave({ v: 1.4 }); } // a stranger's foot is quicker
    else { a.to(reach(e), { run: true, v: 3.3 }).do('h_stamp', null, { face: e }).do('h_pick', 1.2, { face: e }); hat.key(a.cur.u - .4, S.hold(a, 'r', { up: true, y: -.05 })); a.do('look2', 1.4); hat.key(a.cur.u - .3, on, { blend: .4 }); a.do('look', 1.4, { face: p(2, 6) }).leave({ v: 1.3 }); c.enter(4, p(1.6, 1.5)).do('look', 4, { follow: a }).do('laugh', 2.4, { follow: a }).leave(); }
    S.scare(.4, 8, { kind: 'watch', share: .6 }).draw(2, u + 3, 8, { film: .3, share: .3, a }).risk('distract', 'show', 0, u + 3, 8, .3);
  } },

  // ------------------------------------------------ work going wrong
  cab: { at: 'kerb', row: 1, make(S, p) { // one free light, two arms up
    const a = S.who(), b = S.who(), win = S.one([0, 1]); a.enter(0, p(-.6, .35)).do('hail', null, { face: p(-.6, -6) }).until(4, 'stand').do('look', 2.4, { face: p(-7, -6) }).do('hail2', null, { face: p(-3, -6) }).until(9.4, 'look'); b.enter(6.4, p(.55, .3), { v: 1.8, not: a.from }).do('hail', 2.8, { face: p(2, -6) }); a.do('argue', 3.2, { face: b }).do('point', 1.6, { face: p(-.2, -5) }); b.do('argue', 5.4, { face: a }); if (S.chance(.28)) { const q = Math.max(a.cur.u, b.cur.u); a.until(q, 'stand', { face: b }).do('shrug', null, { face: b }).do('laugh', 2.4, { face: b }).do('hail', null, { face: p(-3, -6) }); b.until(q + 1, 'foldArms', { face: a }).do('laugh', 2.6, { face: a }).do('talkA', 2.6, { face: a }); const E = S.exit(), z = Math.max(a.cur.u, b.cur.u); a.until(z, 'look').leave({ exit: E, off: -.35 }); b.until(z, 'look').leave({ exit: E, off: .35 }); }
    else { if (S.chance(.5)) { a.do('h_shove', .75, { face: b }); b.until(a.cur.u - .5, 'argue').do('hurt', .8); } const [w, l] = win ? [a, b] : [b, a]; w.do('hail2', null, { face: p(0, -6) }).do('h_wave', 2.6, { face: p(0, -6) }).do('look', 1.4).leave({ v: 1.5 }); l.do('point', 1.6, { face: w }).do('h_wring', 1.4).leave({ v: 1.8 }); } S.draw(8, 17, 8, { film: .3 }).risk('distract', 'row', 8, 17, 9, .35).risk('hurt', 'fists', 12, 15, 1.2, .15);
  } },
  breakdown: { at: 'road', make(S) { // bonnet hot, driver hotter, two strangers and a push
    const c = S.car(S.one(['sedan', 'sedan2', 'taxi']), [[-1e4, S.site.run], [-9, 0, 8.8], [34, S.site.run, 14]]), d = S.outOfCar('man', 1.2, .35, 1, 1.75), h = S.who('man'), g = S.who('man'); d.calm = true; S.carDoor(c, 0, 1, .6, 3.4); S.carDoor(c, 0, 1, 29.5, 33); const src = (o) => { const q = S.by(1.9, 0); o.x = q[0] + S.site.dir * -c.car.pos(o.u); o.y = 1.05; o.z = q[1]; return o; }; S.smoke(-6, 26, src, { n: 12, life: 4.2, size: [.22, 1.15], rise: 2.9, col: [.34, .36, .44], a: .55 });
    d.to(S.by(3.0, .9), {}).do('h_wring', 3, { face: S.by(1.6, 0) }).do('argue', 2.4).do('phone', 7, { face: S.by(9, 4) }); h.enter(13, S.by(3.1, -.5)).do('look', 3, { face: S.by(1.6, 0) }).do('point', 1.6).do('argue', 2, { face: d }); g.enter(17, S.by(3.0, .3)).until(20, 'look', { face: S.by(1.6, 0) }); const U = 33.4; h.to(S.by(3.15, -.55), {}).until(U, 'h_carry', { face: S.by(0, -.55) }); g.to(S.by(3.15, .45), { line: true }).until(U, 'h_carry', { face: S.by(0, .45) }); d.until(28, 'argue', { face: h }); S.intoCar(d, .35, 1); h.to(S.by(-1.0, -.55), { line: true, clip: 'h_push_walk', v: .85 }).do('h_wave', 2, { face: S.by(-9, 0) }).leave(); g.to(S.by(-1.0, .45), { line: true, clip: 'h_push_walk', v: .85 }).do('h_clap', 1.6, { face: h }).leave(); S.last = 50; c.until = 50; S.draw(0, 24, 13, { film: .35, share: .35, pt: S.by(3, 0) }).risk('hurt', 'fire', 2, 14, 1.9, .15, { pt: S.by(2.2, 0) }).risk('distract', 'row', 0, 28, 13, .4, { pt: S.by(3, 0) }).risk('hurt', 'crash', -8, 0, 2.2, .3, { pt: S.by(3, 0) });
  } },
  cartfire: { at: 'cart', row: 1, make(S, p) { // too much oil, one tall flame
    const ck = S.who('man'), a = S.who(), b = S.who(), src = p(-.55, .25), F = (o) => { o.x = src[0]; o.y = CURB + 1.32; o.z = src[1]; return o; }; ck.enter(-4, p(.95, 1.15)).until(6, 'stand', { face: p(-.5, .2) }); a.enter(-1, p(-.7, 1.75)).until(6.1, 'look', { face: src }); b.enter(1.4, p(.1, 1.9), { exit: a.from }).until(6.2, 'phone', { face: p(0, 5) }); S.smoke(3, 7, F, { n: 6, life: 2.4, size: [.10, .55], rise: 1.9, a: .4 }).smoke(6, 8.6, F, { n: 9, life: .75, size: [.30, .12], rise: 1.7, drift: .2, col: [2.7, 1.05, .22], a: .85 }).smoke(6.4, 17, F, { n: 14, life: 3.6, size: [.25, 1.5], rise: 3.4, col: [.13, .14, .18], a: .6 });
    ck.do('hurt', .7).to(p(1.6, 2.2), { run: true, v: 3 }).do('h_wring', 1.4, { face: src }).to(p(.4, 1.3), {}).do('h_shove', .75, { face: src }).do('h_shove', .75).do('h_preach', 3.4, { rate: 1.6 }).do('h_wring', 3).until(24, 'stand').leave(); a.do('hurt', .5).to(p(-1.9, 3.4), { run: true, v: 3.2 }).do('film', 6, { face: src }).leave(); b.do('cower', 1).to(p(1.1, 3.5), { run: true, v: 3 }).do('point', 2, { face: src }).do('h_clap', 3).leave(); S.scare(6.2, 8, { kind: 'flee', share: .7, pt: src }).scare(7.6, 15, { kind: 'watch', pt: src, share: .7 }).draw(9, 18, 14, { film: .7, pt: src }).risk('hurt', 'fire', 5.9, 9.4, 2.4, .7, { pt: src }).risk('distract', 'scare', 5.8, 17, 15, .6, { pt: src });
  } },
  loadfall: { at: 'shed', danger: 1, make(S, p) { // something on the deck has been sitting too near the edge
    const u = S.R(6, 9), up = p(0, -1.05), dn = p(.2, .75), L = S.dress('load', (q, M) => { const t = Math.max(0, q - u), f = Math.min(1, t / .82), tip = ss(-1.6, 0, q - u) * .12, y = lerp(4.10, .02, f * f), k = Math.min(1, f); M.compose(_v.set(lerp(up[0], dn[0], k), y + (t > .82 && t < 1.1 ? .10 * Math.sin((t - .82) / .28 * PI) : 0), lerp(up[1], dn[1], k)), _q1.setFromEuler(_e.set(tip + f * (1 - f) * 2.6, .06 + .30 * f, .05 * Math.sin(f * 5))), _s1.set(1, 1, 1)); return true; }, { until: 30 }); const a = S.who(), b = S.who(), c = S.who('man');
    a.enter(u - .1, p(.1, 1.2), { v: 1.3 }).do('hurt', .5).to(p(1.4, 3.3), { line: true, run: true, v: 3.6 }).do('cower', 2, { face: dn }).do('h_wring', 3, { face: dn }).do('phone', 5).leave(); b.enter(u - 2.4, p(-3.2, 1.7), { not: a.from }).until(u - .8, 'look', { face: [up[0], up[1]] }).do('point', 1.6).do('h_wave', 1.6, { face: a }).do('film', 7, { face: dn }).leave(); c.enter(u + 7, p(-1.8, 1.4), { run: true, v: 3 }).do('h_wring', 2, { face: dn }).do('argue', 4, { face: b }).do('h_pick', 5, { face: dn }).do('phone', 5).leave(); const src = (o) => { o.x = dn[0]; o.y = .15; o.z = dn[1]; return o; }; S.smoke(u + .8, u + 1, src, { n: 14, life: 2.8, size: [.4, 1.7], rise: .8, drift: 1.6, col: [.36, .33, .32], a: .6, burst: true }); S.last = 34; S.solid(u + .7, 1e4, dn, 1.1, L);
    S.scare(u - .8, 7, { kind: 'back', pt: dn }).scare(u + .8, 17, { pt: dn, share: .8 }).draw(u + 5, 26, 15, { pt: dn, film: .6 }).risk('hurt', 'fall', u - 1, u + 1, 1.9, .95, { pt: dn }).risk('distract', 'scare', u, u + 16, 18, .7, { pt: dn });
  } },
  trolley: { at: 'mid', make(S, p) { // five cartons high, one paving joint
    const a = S.who('man'), T = S.prop('trolley'), n = 5, L = [], ok = S.chance(.3); a.enter(0, p(0, 0), { clip: 'h_push_walk', v: 1.1 }); const push = (u, M) => { const o = a.o; if (o.hide) return false; const s = Math.sin(o.yaw), c = Math.cos(o.yaw); M.compose(_v.set(o.x + s * .62, o.y, o.z + c * .62), _q1.setFromEuler(_e.set(-.34, o.yaw, 0)), _s1.set(1, 1, 1)); return true; }, lift = new THREE.Matrix4(); T.key(-1e4, push); for (let i = 0; i < n; i++) { const b = S.prop('carton'), y = .04 + i * .302, on = (u, M) => { if (!push(u, M)) return false; M.multiply(lift.makeTranslation(Math.sin(i * 2) * .015, y, .20)); return true; }; b.key(-1e4, on); L.push([b, on]); }
    if (ok) { a.do('hurt', .6).do('h_carry', 1.6).leave({ clip: 'h_push_walk', v: 1.05 }); S.scare(.3, 5, { kind: 'back' }); return; } T.key(.1, S.put(p(0, .75), { ry: 0, rx: -.1 }), { blend: .3 }); a.do('hurt', .7).do('h_wring', 1.8, { face: p(0, 1) }).do('argue', 1.4, { face: p(0, 4) }); const h = S.who(); h.enter(6.5, p(1.3, 1.5)).do('h_pick', .8, { face: p(.6, 1.2) }); let u = a.cur.u; const Q = L.map((_, i) => p(S.R(-.9, .9) + (i - 2) * .22, 1.15 + (i % 3) * .5)); L.forEach(([b], i) => b.key(.12 + i * .05, S.put(Q[i], { ry: S.R(-2, 2) }), { blend: .55 + i * .06, arc: .15 * i, spin: i > 2 ? .25 : 0 }));
    L.forEach(([b, on], i) => { const x = i === 1 || i === 3 ? h : a, q = Q[i], near = [q[0] + (x === h ? .35 : -.35), q[1] - .1]; if (x === h) x.until(u + 1); x.to(near, { line: true, v: 1.1 }).do('h_pick', .9, { face: q }); b.key(x.cur.u - .4, S.hold(x, 'chest', { y: -.42, z: .30 }), { blend: .4 }); const drop = p(x === h ? .45 : -.45, .95); x.to(drop, { line: true, clip: 'h_carry_walk', v: 1.05 }).do('h_carry', .5, { face: p(0, .9) }); b.key(x.cur.u - .5, S.put(p(0, .96), { y: .04 + i * .302 }), { blend: .5 }); u = x.cur.u; }); const U = Math.max(a.cur.u, h.cur.u); h.until(U).do('h_wave', 1.2, { face: a }).leave(); a.to(p(0, 0), { line: true }).do('h_carry', .7, { face: p(0, 1) }); T.key(a.cur.u - .35, push); L.forEach(([b, on]) => b.key(a.cur.u - .35, on)); a.leave({ clip: 'h_push_walk', v: 1.0 });
    S.scare(.4, 6, { kind: 'back', share: .7 }).draw(1, 9, 9, { film: .3, share: .35 }).risk('hurt', 'crash', 0, 1.4, 1.9, .4, { pt: p(0, 1.2) }).risk('distract', 'row', 0, U, 8, .35).solid(.8, U, p(0, 1.2), .5);
  } },
  windows: { at: 'front', make(S, p) { // one slow hand over the glass; now and then a bucket goes
    const a = S.who(), l = S.prop('ladder'), pl = S.prop('pail'), w = S.prop('wiper'), U = S.R(38, 52), foot = p(0, .75), kick = S.chance(.55), bp = p(.65, .95); a.enter(0, p(0, 1.15)).do('h_carry', 1.6, { face: p(0, -2) }); l.key(-1e4, S.hold(a, 'l', { up: true, x: .06, y: -.08, z: -1.3, rx: H })).key(.5, S.put(foot, { rx: -.28 }), { blend: 1 }); pl.key(-1e4, S.hold(a, 'r', { up: true, y: -.42 })).key(1.2, S.put(bp), { blend: .4 }); w.key(1.8, S.hold(a, 'r', { rx: .2 }), { blend: 0 }).hide(U + 2);
    a.to(p(0, .84), { line: true, v: .5, dy1: .55 }).until(U, 'h_wipe', { face: p(0, -2), dy: .55 }).to(p(0, 1.15), { line: true, v: .5, dy0: .55 }).do('h_pick', 1.4, { face: bp }); if (kick) { const v = S.who(), u = 16; v.enter(u, p(.95, 1.35), { v: 1.6 }).do('hurt', .7).do('argue', 3, { face: p(0, .8) }).do('h_wring', 1.6, { face: p(.4, 1.5) }).leave({ v: 1.4 }); const q = p(.35, 1.6); pl.key(u - .1, S.put(q, { rz: H * .92, y: .13 }), { blend: .35 }); S.smoke(u, u + .2, (o) => { o.x = q[0]; o.y = .3; o.z = q[1]; return o; }, { n: 6, life: .7, size: [.12, .5], rise: -.1, drift: .8, col: [.42, .50, .62], a: .5, burst: true }).scare(u, 6, { kind: 'watch' }).risk('hurt', 'crash', u, u + 6, 1.2, .15, { pt: q }); }
    pl.key(U + 2, S.hold(a, 'r', { up: true, y: -.42 })); l.key(U + 2.6, S.hold(a, 'l', { up: true, x: .06, y: -.08, z: -1.3, rx: H }), { blend: .8 }); a.do('h_carry', 1.2).leave(); S.solid(1, U + 3, foot, .34);
  } },
  blackout: { at: 'sign', make(S, p) { // one great sign breathes out, and the street under it goes grey
    const w = S.site.sign, n = 3, T = S.R(13, 22), L = Array.from({ length: n }, () => S.who()); S.dim = { quad: w, f: (u) => { const a = ss(0, 1.1, u) * .55 * (1 - ss(1.4, 2.8, u)), b = ss(3.4, 5.2, u), c = ss(T, T + 4.5, u); return Math.max(a, b) * (1 - c); } }; S.last = T + 5; const c = [(w[0][0] + w[2][0]) / 2, (w[0][2] + w[2][2]) / 2]; L.forEach((a, i) => a.enter(-3 - i, p(-.8 + i * .8, 0)).until(.9 + i * .3, i ? 'phone' : 'stand', { face: S.yaw }).do('look', 4, { face: c }).do(i === 1 ? 'point' : 'film', 4, { face: c }).until(T + 2, i ? 'look' : 'argue', { face: c }).do('h_clap', 2.4, { face: c }).leave()); S.scare(1, 30, { kind: 'watch', share: .45, pt: c }).scare(5, 34, { kind: 'watch', share: .6, pt: c }).scare(T + 1, 26, { kind: 'watch', share: .4, pt: c }).risk('distract', 'dark', 0, T + 4, 40, .7, { pt: c });
  } },
  shower: { at: 'mid', make(S, p) { // someone looks up, one opens, then all of them
    const n = 8, d = S.one([-1, 1]); for (let i = 0; i < n; i++) { const a = S.who(), t = S.one(TINTS), f = S.prop('furled', t), b = S.prop('brolly', t, .97), D = i % 2 ? d : -d, A = S.exit({ dir: -D, min: 8 }), B = S.exit({ dir: D, min: 12, not: A }), u = i * .8, q = p(S.R(-2, 2), S.R(-.4, 1.2)); a.enter(u, q, { exit: A }).do('look', 1.1 + S.R(0, .6), { face: S.R(0, 6) }).do('h_hold', .9); const o = a.cur.u - .6; f.key(-1e4, S.hold(a, 'l', { up: true })).hide(o); b.key(o, (v, M) => { if (!S.up1(a, M)) return false; const k = ss(o, o + .45, v); M.scale(_s1.set(.18 + .82 * k, .9 + .1 * k, .18 + .82 * k)); return true; }, { blend: 0 }); a.leave({ exit: B, clip: 'h_hold_walk', v: 1.75 + S.R(0, .3) }); } S.scare(2, 9, { kind: 'watch', share: .4 }).risk('distract', 'show', 2, 12, 9, .35);
  } },

  // ------------------------------------------------ passing through
  balloons: { at: 'nook', make(S, p) { // the knot slips and the whole bunch goes up between the towers
    const a = S.who(), n = 9, go = S.R(12, 20), U = go + 6, hand = S.hold(a, 'r', { up: true }), H0 = new THREE.Matrix4(); a.enter(0, p(0, 0), { clip: 'h_hold_walk', v: 1.0 }).until(go, 'h_hold', { face: p(0, 5) }).do('hurt', .5).do('h_wave', 2.4).do('look', 3.4).do('h_wring', 2.4).leave(); const free = S.chance(.75) ? 0 : n - 3; let hx = null;
    for (let i = 0; i < n; i++) { const th = i * 2.4, r = .10 + .26 * Math.sqrt(i / n), h = 1.05 + (i % 3) * .19 - r * .4, tied = i < free, w = S.R(.8, 1.3), sw = S.R(0, 6), pose = (u, M) => { if (u < go || tied) { if (!hand(u, H0)) return false; _v.setFromMatrixPosition(H0); } else { if (!hx) { a.spot(go, _f); hx = [_f.x + Math.sin(_f.yaw) * .35, _f.y + 1.35, _f.z + Math.cos(_f.yaw) * .35]; } _v.set(hx[0], hx[1], hx[2]); } const k = tied ? 0 : Math.max(0, u - go), y = k * w * 1.35 + .35 * k * k * .06; if (y > 95) return false; _v.x += Math.cos(th) * r * (1 + k * .35) + Math.sin(u * .9 + sw) * (.03 + Math.min(k, 6) * .05) + k * .32; _v.z += Math.sin(th) * r * (1 + k * .35) + Math.cos(u * .7 + sw) * (.03 + Math.min(k, 6) * .05); _v.y += h + y + .02 * Math.sin(u * 1.4 + sw); M.compose(_v, _q1.setFromEuler(_e.set(Math.sin(u * .8 + sw) * .08 + Math.sin(th) * .12, sw, -Math.cos(th) * .12)), _s1.set(1, 1, 1)); return true; }; S.prop('balloon', TINTS[(i * 4 + Math.floor(a.beat * 9)) % TINTS.length], S.R(.92, 1.08)).key(-1e4, pose); S.prop('cord').key(-1e4, S.cord((u, M) => { if (u < go || tied) return hand(u, M); if (!pose(u, M)) return false; _v.setFromMatrixPosition(M); M.makeTranslation(_v.x - .05, _v.y - 1.0, _v.z); return true; }, (u, M) => pose(u, M))); }
    S.last = U + 34; const k = S.who(); k.enter(go - 4, p(.7, 1.2)).until(go + .6, 'look', { face: a }).do('point', 3, { face: p(0, 4) }).do('film', 4).leave(); S.scare(go + .6, 18, { kind: 'watch', share: .6 }).scare(go + 4, 24, { kind: 'watch', share: .5 }).risk('distract', 'show', go, go + 12, 20, .5);
  } },
  dogs: { at: 'mid', make(S, p) { // five leads, one lamp post worth of trouble
    const a = S.who(), n = 4, E = S.exit(), F = S.exit({ not: E, min: 14 }), o = S.who(), tang = S.chance(.7); a.v = 1.1; a.enter(0, p(0, 0), { exit: E, v: 1.1 }); if (tang) { o.enter(-.3, p(.7, .85), { not: E, v: 1.5 }).do('hurt', .7, { face: a }).do('h_wring', 1.5, { face: a }).do('h_pick', 3.4, { face: p(.2, .3) }).do('h_wave', 1.2, { face: a }).leave(); a.do('hurt', .7).do('argue', 2.4, { face: o }).do('h_pick', 2.6, { face: p(.3, .4) }).do('h_wring', 1); S.risk('hurt', 'crash', -.2, 7, 1.7, .15); } else { o.enter(1, p(.8, .9)).do('h_kneel', 5, { face: p(.3, .3) }).do('h_wave', 1).leave(); a.do('stand', 5.4, { face: o }).do('h_wave', 1); } a.leave({ exit: F, v: 1.1 }); for (let i = 0; i < n; i++) S.dog(a, [-.75, -.45, .35, .15][i], [-.42, .38, -.62, .60][i], S.one(COATS), S.R(.62, 1.12), i % 2 ? 'r' : 'l'); S.scare(0, 6, { kind: 'watch', share: .4 }).risk('distract', 'show', -5, 9, 7, .3, { a });
  } },
  skater: { at: 'mid', row: 1, make(S, p) { // through the gaps, and sometimes not
    const a = S.who(), d = S.one([-1, 1]), A = S.exit({ min: 22, dir: -d, far: true }), B = S.exit({ min: 22, dir: d, far: true, not: A }), b = S.prop('board'), crash = S.chance(.45), o = { v: 4.3, clip: 'h_skate', glide: 3.4, weave: .55 }, ride = (u, M) => { if (a.o.hide) return false; const y = a.o; M.compose(_v.set(y.x, y.y - .11, y.z), _q1.setFromEuler(_e.set(0, y.yaw, Math.sin(u * 1.7) * .06)), _s1.set(1, 1, 1)); return true; }; if (crash) a.enter(0, p(0, .6), { exit: A, ...o, dy1: .11, dy0: .11 }); else a.pass(0, p(0, .6), A, B, { ...o, dy0: .11, dy1: .11 }); b.key(-1e4, ride);
    if (crash) { const f = p(d > 0 ? .9 : -.9, .7), v = S.who(); v.enter(.1, f, { v: 1.4 }).do('hurt', .8, { face: a }).do('argue', 4, { face: a }).leave({ v: 1.6 }); a.do('hurt', .5).do('fall', null).do('dead', 2).do('h_pick', 1.4, { face: v }); const th = Math.atan2(B.x - S.x, B.z - S.z), q = p(0, .6), e = [q[0] + Math.sin(th) * 4.2, q[1] + Math.cos(th) * 4.2]; b.key(.1, (u, M) => { const k = 1 - (1 - clamp((u - .1) / 2.4)) ** 2, x = lerp(q[0], e[0], k), z = lerp(q[1], e[1], k); M.compose(_v.set(x, footY(x, z), z), _q1.setFromEuler(_e.set(0, th + .5 * k, 0)), _s1.set(1, 1, 1)); return true; }, { blend: .15 }); a.do('h_wave', 1, { face: v }).to([e[0] - .3, e[1] - .2], {}).do('h_pick', 1, { face: e }); b.key(a.cur.u - .5, S.hold(a, 'r', { up: true, x: -.06, y: -.12, rz: H, ry: 0 }), { blend: .4 }); a.leave({ v: 1.6 }); S.scare(.3, 8, { kind: 'watch' }).risk('hurt', 'crash', -1, 1, 1.7, .5); }
    for (let u = -8; u < 8; u += 2.2) S.beats.push({ u, a, pt: null, r: 3.2, share: .7, kind: 'back', film: 0 }); S.risk('hurt', 'crash', a.start, crash ? 0 : a.end, 1.0, .45, { a }).risk('distract', 'show', -4, 5, 9, .3, { a });
  } },
  joggers: { at: 'mid', make(S, p) { // a pack of them, in step, elbows in
    const d = S.one([-1, 1]), A = S.exit({ min: 18, dir: -d, far: true }), B = S.exit({ min: 18, dir: d, far: true, not: A }), v = 3.0; for (let i = 0; i < 5; i++) { const a = S.who(), off = [.4, -.4, 0][i % 3], u = i * .62; if (i === 4 && S.chance(.5)) { a.enter(u, p(0, .6), { exit: A, run: true, v, off: 0, clip: 'jog' }).do('tieShoe', null).do('look', .8, { face: p(d * 6, .6) }).leave({ exit: B, run: true, v: 3.5 }); continue; } a.pass(u, p(0, .6), A, B, { run: true, v, off, clip: 'jog' }); } const a = S.cast[0]; for (let u = -10; u < 12; u += 3) S.beats.push({ u, a, pt: null, r: 4, share: .6, kind: 'back', film: 0 }); S.risk('hurt', 'crash', a.start, a.end, 1.3, .25, { a }).risk('distract', 'show', -5, 6, 8, .2, { a });
  } },
  star: { at: 'mid', make(S, p) { // sunglasses, two wide backs, and everybody's telephone
    const d = S.one([-1, 1]), A = S.exit({ min: 14, dir: -d }), B = S.exit({ min: 18, dir: d, not: A }), s = S.who(), g = [S.who('man'), S.who('man')], U = 11, v = 1.35; s.enter(0, p(0, .2), { exit: A, v }).do('h_wave', 3, { face: p(0, 5) }).do('film', 3, { face: p(1, 3) }).until(U, 'h_wave', { face: p(-1, 4) }).leave({ exit: B, v }); g.forEach((a, i) => { a.v = v; a.enter(.2 + i * .3, p(i ? .85 : -.85, .75), { exit: A, off: i ? .6 : -.6, v }).do('look', 4, { face: p(i ? 5 : -5, 5) }).until(U - 1, 'handsUp', { face: p(i ? 2 : -2, 4) }).until(U + i * .3, 'look').leave({ exit: B, off: i ? .65 : -.65, v }); a.calm = true; }); for (let i = 0; i < 6; i++) { const f = S.who(), th = -1.2 + i * .48; f.enter(1.8 + S.R(0, 3), p(Math.sin(th) * 2.4, .2 + Math.cos(th) * 2.4), { run: true, v: 3 }).do('film', 3, { face: p(0, .2) }).until(U + .5, S.one(['film', 'h_wave', 'h_clap']), { face: p(0, .2) }); if (i % 2) f.leave({ exit: B, v: 1.5, off: (i - 2) * .3 }); else f.do('film', 2.6, { follow: s }).do('h_clap', 1.4).leave(); }
    S.scare(1, 14, { kind: 'watch', share: .7 }).cheer(U - 1, 14, { a: s, share: .6 }).draw(3, U + 2, 18, { film: .85, share: .65, a: s }).risk('distract', 'show', 0, U + 6, 17, .8, { a: s }).risk('hurt', 'fists', 3, U, 1.3, .2, { a: s });
  } },
  seller: { at: 'nook', make(S, p) { // umbrellas, no rain, and a customer who tries one anyway
    const a = S.who(), c = S.who(), d = S.who(), t = [S.one(TINTS), S.one(TINTS), S.one(TINTS)], U = S.R(28, 38), cr = S.prop('crate'); a.enter(0, p(0, 0)).do('h_pick', 1.2, { face: p(.6, .3) }); cr.key(-1e4, S.hold(a, 'l', { up: true, y: -.30 })).key(.4, S.put(p(.65, .3)), { blend: .5 }); for (let i = 0; i < 2; i++) S.prop('furled', t[i + 1]).key(-1e4, S.hold(a, 'l', { up: true, y: .22, x: .05 * i, z: .05 })).key(.5, S.put(p(.58 + i * .13, .3), { y: .72, rz: .12 - i * .3 }), { blend: .5 }).key(U + 2, S.hold(a, 'l', { up: true, y: .22, x: .05 * i, z: .05 })); const b = S.prop('brolly', t[0]), h1 = S.hold(a, 'r', { up: true }); b.key(2, (u, M) => { if (!h1(u, M)) return false; const k = ss(2, 2.5, u); M.scale(_s1.set(.18 + .82 * k, 1, .18 + .82 * k)); return true; }, { blend: 0 }); a.do('h_hold', 5, { face: p(-2, 5) }).do('h_hold', 5, { face: p(2, 5) });
    c.enter(9, p(-.2, .95)).do('look', 2.4, { face: a }).do('point', 1.4).do('h_hold', 6); b.key(13.4, S.hold(c, 'r', { up: true }), { blend: .5 }); a.until(17, 'argue', { face: c }); const buy = S.chance(.6); if (buy) c.do('h_wave', .8, { face: a }).leave({ clip: 'h_hold_walk' }); else { b.key(c.cur.u, S.hold(a, 'r', { up: true }), { blend: .5 }); c.do('argue', 2.6, { face: a }).leave({ v: 1.7 }); } a.until(U, buy ? 'argue' : 'h_hold', { face: p(0, 5) }).do('h_pick', 1.2, { face: p(.65, .3) }).do('stand', 1); cr.key(U + 1.6, S.hold(a, 'l', { up: true, y: -.30 })); if (!buy) b.key(U, (u, M) => { if (!h1(u, M)) return false; const k = 1 - ss(U + .2, U + .8, u); M.scale(_s1.set(.10 + .90 * k, 1, .10 + .90 * k)); return true; }, { blend: 0 }); a.leave({ clip: buy ? 'walk' : 'h_hold_walk' }); d.enter(20, p(-.6, 1.4)).do('look', 4, { face: a }).leave(); S.draw(4, U, 7, { film: 0, share: .15 }).risk('distract', 'show', 2, U, 6, .15);
  } },
  stare: { at: 'mid', make(S, p) { // one person points at nothing, and then there are twelve
    const a = S.who(), up = p(S.R(-9, 9), -30), n = 5; a.enter(0, p(0, 0)).do('look', 3, { face: up }).do('point', 3, { face: up }).do('look', 4); let u = 4; for (let i = 0; i < n; i++) { const b = S.who(); u += S.R(1.4, 2.6); b.enter(u, p(S.R(-1.7, 1.7), .75 + (i % 3) * .75)).do(S.one(['look', 'point', 'film']), 4, { face: up }).until(20 + S.R(0, 4), S.one(['look', 'film', 'h_wring']), { face: up }).do(S.one(['argue', 'stand']), 1.6).leave(); } a.leave({ v: 1.6 }); S.draw(4, 20, 14, { film: .5, share: .7, look: up }).risk('distract', 'show', 4, 22, 14, .5);
  } },
};
/** Where that person is going, so another can go along. */
Scene.prototype.exitOf = function (a) { const g = a.segs[a.segs.length - 1], P = g.way.P, q = P[P.length - 1]; return this.H.exits.reduce((b, e) => (Math.hypot(e.inner[0][0] - q[0], e.inner[0][1] - q[1]) < Math.hypot(b.inner[0][0] - q[0], b.inner[0][1] - q[1]) ? e : b)); };
Scene.prototype.up1 = function (a, M) { a.grip = a.grip || this.hold(a, 'r', { up: true }); return a.grip(0, M); };
export const TYPES = Object.keys(PLAY);

// ═════════════════════════════════════════════ THE CROWD NOTICES ═════════════════════════════════════════════
// Passers-by stay on their own path but bend its time: they stop, hurry on, or run back the way they came, then make up for it.
const _t = blank();
class Notice {
  constructor(w, ground) { this.w = w; this.ground = ground; this.k = new Float64Array(9); this.r = new Float64Array(9); this.n = 0; this.on = false; this.stop = -1; this.rest = -1; this.g0 = 0; this.next = null; this.pre = { clip: 'look', m: 0, x: 0, z: 0, yaw: 0 }; this.eye = { x: 0, y: 1.5, z: 0 }; this.run = 'run'; this.back = null; this.clip = 'look'; this.was = ''; this.fn = (t, out) => this.play(t, out); }
  get K() { return PEOPLE[this.w.person]; }
  /** Seconds ahead of (+) or behind (-) their own path, u seconds in. */
  shift(u) { let g = this.g0; const k = this.k, r = this.r; for (let i = 0; i < this.n - 1 && u > k[i]; i++) { const e = Math.min(u, k[i + 1]), w = (e - k[i]) / (k[i + 1] - k[i] || 1), q = r[i] + (r[i + 1] - r[i]) * w; g += ((r[i] + q) / 2 - 1) * (e - k[i]); } return g; }
  rate(u) { const k = this.k, r = this.r; for (let i = 0; i < this.n - 1; i++) if (u < k[i + 1]) return r[i] + (r[i + 1] - r[i]) * clamp((u - k[i]) / (k[i + 1] - k[i] || 1)); return 1; }
  key(d, r) { const n = this.n; this.k[n] = n ? this.k[n - 1] + d : 0; this.r[n] = r; this.n = n + 1; }
  /** From standing still, find the way back to where they should have been. */
  settle() { const G = this.shift(this.k[this.n - 1]); if (G > .16) { this.key(Math.max(0, G - .3), 0); this.key(.6, 1); } else { const L = -G, c = L > 8 ? 1.45 : 1.3; this.key(.8, c); this.key(Math.max(0, (L + .8 * (1 - c / 2) - .4 * (c - 1)) / (c - 1)), c); this.key(.8, 1); } this.stop = this.k[this.n - 1] + .6; }
  /** Nobody may be sent onto the avenue while the cars are moving. */
  safe() { for (let u = .5; u < this.stop + 1; u += 1.1) { this.w.at(this.T + u + this.shift(u), _t); if (_t.x > AVE.x0 - .3 && _t.x < AVE.x1 + .3) { const c = (this.T + u) % CYCLE; if (c < 24.5 || c > 46.8) return false; } } return true; }
  /** (lx, lz): what they look at; (sx, sz): what they keep away from. */
  start(kind, T, sx, sz, lx, lz, r1, r2, film) {
    const cut = this.on && T > this.T && T < this.T + this.stop, u = T - this.T, was = cut ? this.shift(u) : 0, v0 = cut ? this.rate(u) : 1, P = this.pre; P.m = 0;
    if (cut) { const k = ss(.1, 1, u) * (1 - ss(this.h1 + .3, this.h1 + 3.2, u)), m = this.side ? (u < this.h0 ? 0 : 1 - ss(this.h1, this.h1 + .8, u)) : ss(.3, .95, u) * (1 - ss(this.h1, this.h1 + .8, u)); P.clip = this.clip; P.m = m; P.yaw = this.yaw; P.x = this.ox * k; P.z = this.oz * k; } else P.x = P.z = 0;
    this.T = T; this.g0 = was; this.lx = lx; this.lz = lz; this.r1 = r1; this.n = 0; this.stop = 0; this.next = null; _t.pin = false; this.w.at(T + was, _t); if (_t.pin && !cut) { this.on = false; return false; } const d = Math.hypot(_t.x - sx, _t.z - sz) || 1, x0 = _t.x, z0 = _t.z; this.ox = this.oz = 0; this.side = 0; this.yaw = Math.atan2(lx - x0, lz - z0); this.eye.x = lx; this.eye.z = lz; const C = this.K.clips; this.run = kin(C, sx === lx && sz === lz ? 'runPanic' : 'run', frac(r1 * 7 + r2)); if (!C[this.run]) this.run = known(this.K, 'run'); this.back = C.runLookBack && r1 > .4 ? 'runLookBack' : null;
    if (kind === 'flee') {
      const v = 2.45 + r2 * .55, R = 2.2 + r1 * 2.4; let best = 0, far = d + 2.6; if (/walk|jog|hurry/i.test(_t.clip)) for (const s of [1, -1]) { let ok = true; for (let i = 1; i < 5 && ok; i++) { this.w.at(T + was + s * v * R * i / 4, _t); ok = /walk|jog|hurry/i.test(_t.clip); } if (!ok) continue; const e = Math.hypot(_t.x - sx, _t.z - sz); if (e > far) { far = e; best = s; } }
      if (best) {
        this.w.at(T + was + best * 2, _t); this.v = clamp(Math.hypot(_t.x - x0, _t.z - z0) / 2, .7, 1.8); this.side = best; this.key(0, v0); this.key(.25, v0 * .3); this.key(.45, best * v); this.key(R, best * v); this.h0 = this.k[3]; this.key(.5, 0); if (best < 0) this.key(1.4 + r2 * 3, 0); this.h1 = this.k[this.n - 1]; this.settle(); if (best > 0) this.h1 = this.k[this.n - 2];
        this.clip = this.fresh(r2 < .4 ? ['look', 'look2', 'look3'] : r2 < .55 ? ['film', 'photo'] : r2 < .66 ? ['phoneCall', 'phone'] : ['cower', 'cower2', 'look2'], r1); if (this.safe()) { this.kind = 'flee'; this.on = true; return true; } this.side = 0;
      }
      kind = 'cower';
    }
    const cow = kind === 'cower', back = kind === 'back', glad = kind === 'cheer'; let hold = cow ? 2.6 + r1 * 4 : back ? 1.6 + r1 * 2.6 : glad ? 2.4 + r1 * 3 : 3 + r1 * 5; this.kind = kind;
    this.clip = this.fresh(cow ? (r2 < .26 ? ['handsUp', 'cower'] : r2 < .42 ? ['startle', 'startle2'] : ['cower', 'cower2']) : glad ? (r2 < .55 ? ['h_clap'] : r2 < .72 ? ['applaud', 'h_clap'] : r2 < .86 ? ['waveHi', 'h_wave'] : ['laugh', 'h_clap']) : back ? (r2 < .28 ? ['startle', 'startle2'] : r2 < .40 ? ['jumpBack', 'startle'] : r2 < .5 ? ['shrug', 'look'] : ['look', 'look2', 'look3']) : film ? ['film', 'photo', 'film'] : r2 < .16 ? ['point', 'pointSign'] : r2 < .30 ? ['foldArms', 'look2'] : r2 < .36 ? ['h_wring', 'look3'] : ['look', 'look2', 'look3'], r1);
    if (C[this.clip].once) hold = Math.min(hold, C[this.clip].dur + .15); // one gesture, and on they go
    const push = back ? 1.1 + r2 * .7 : cow ? .6 : glad ? 0 : .25 + r2 * .5, sgn = back || cow || r2 < .5 ? 1 : -.4, ax = (x0 - sx) / d * push * sgn, az = (z0 - sz) / d * push * sgn, far = push > .05 && MAP ? MAP.c.sweep(x0, z0, x0 + ax, z0 + az, .30) : 0, ex = x0 + ax * far, road = (ex > AVE.x0 - .4 && ex < AVE.x1 + .4) && !(x0 > AVE.x0 - .4 && x0 < AVE.x1 + .4); if (far > .15 && !road) { this.ox = ax * far; this.oz = az * far; } // never through a wall, never onto the avenue
    for (const h of [hold, 1.1]) { this.n = 0; this.key(0, v0); this.key(.65, 0); this.key(h, 0); this.h1 = this.k[2]; this.settle(); if (this.safe() || cut && h < 2) { this.on = true; return true; } } this.on = false; this.n = 0; return false;
  }
  /** One of these, but not what they did last time. */
  fresh(list, r) { const C = this.K.clips, L = list.filter((c) => C[c]); let c = L.length ? L[Math.min(L.length - 1, Math.floor(r * L.length))] : known(this.K, list[0]); if (c === this.was && L.length > 1) c = L[(L.indexOf(c) + 1) % L.length]; return (this.was = c); }
  play(t, out) {
    const u = t - this.T; if (!this.on || u < 0 || u >= this.stop) return false; const g = this.shift(u); this.w.at(t + g, out); if (out.hide) return true; const K = this.K, look = Math.atan2(this.lx - out.x, this.lz - out.z), D = K.clips[this.clip], ph = D.once ? clamp((u - .3) / D.dur) : t / D.dur + this.r1, P = this.pre, e = ss(this.h1, this.h1 + .8, u);
    out.pin = false; const see = ss(.12, .7, u) * (1 - e); if (see > .02) { out.gaze = this.eye; out.gazeK = .9 * see; } if (u > .5 && e < .5 && this.w.holds) this.w.holds = null;
    // Their own glances fade first and come back last, so only one thing is ever mixed in.
    const own = Math.max(1 - ss(0, .3, u), ss(this.h1 + .85, this.h1 + 1.4, u)); out.mix *= own; if (out.mix < .002) { out.mix = 0; out.clip2 = null; }
    if (u < .3 && (P.m > .01 || P.x || P.z)) { const q = 1 - ss(0, .3, u); out.x += P.x * q; out.z += P.z * q; if (P.m > .01) { const C = K.clips[P.clip] ? P.clip : 'look'; out.yaw = turn(out.yaw, P.yaw, P.m * q); out.clip2 = C; out.phase2 = K.clips[C].once ? 1 : t / K.clips[C].dur + this.r1; out.mix = P.m * q; } return true; }
    if (this.side) {
      const s = this.side, a = ss(.3, .7, u), b = ss(this.h0, this.h0 + .55, u), run = this.run, pr = Math.abs(u + g - this.g0) * this.v / (strideOf(K, run) * (out.s || 1));
      if (s < 0) out.yaw = turn(out.yaw, out.yaw + PI * .999, ss(.25, .75, u) * (1 - e)); if (b > 0 && e < 1) out.yaw = turn(out.yaw, look, b * (1 - e));
      if (u < this.h0) { if (a > .995) { out.clip = run; out.phase = pr; const q = this.back ? ss(1.3, 1.7, u) * ss(2.7, 2.2, u) : 0; if (q > .01) { out.clip2 = this.back; out.phase2 = pr; out.mix = q; } else { out.clip2 = null; out.mix = 0; } } else if (a > 0) { out.clip2 = run; out.phase2 = pr; out.mix = a; } }
      else if (b < 1) { out.clip = run; out.phase = pr; out.clip2 = this.clip; out.phase2 = ph; out.mix = b; }
      else if (e <= 0) { out.clip = this.clip; out.phase = ph; out.clip2 = null; out.mix = 0; } else if (e < 1) { out.clip2 = this.clip; out.phase2 = ph; out.mix = 1 - e; } return true;
    }
    const m = ss(.3, .95, u) * (1 - e), k = ss(.1, 1, u) * (1 - ss(this.h1 + .3, this.h1 + 3.2, u)); out.x += this.ox * k; out.z += this.oz * k;
    if (m > 0) { out.yaw = turn(out.yaw, look, m); if (m > .995) { out.clip = this.clip; out.phase = ph; out.clip2 = null; out.mix = 0; } else { out.clip2 = this.clip; out.phase2 = ph; out.mix = m; } } return true;
  }
}

// ═════════════════════════════════════════════ THE DAY'S PROGRAMME ═════════════════════════════════════════════
const WINDOW = 150, VOICES = 3; // three voices, each at most one scene per window, starting a third of a window apart and in different stretches of the avenue

export class Happenings {
  /** everyone: the full crowd, also where only part of it is drawn. The stages keep clear of it, so they are the same on every computer. */
  constructor({ ctx, seed = 1, walkers = [], everyone = walkers }) {
    this.ctx = ctx; this.types = TYPES; this.seed = (seed >>> 0) || 1; this.walkers = walkers; MAP = walkGrid(ctx.collide); this.ground = new Ground(ctx, everyone); this.plans = new Map(); this.mail = new Map();  this.exits = findExits(this.ground); this.things = new Things(ctx); this.air = new Air(ctx); this.live = []; this.seen = new Set(); this.out = []; this.pool = []; this.now = -1; this.frames = 0; this.frustum = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.sph = new THREE.Sphere(new THREE.Vector3(), 2.6); this.cam = new THREE.Vector3(); this.shots = [];
    const all = (id) => { const L = Object.keys(PEOPLE).filter((k) => (k === id || k.startsWith(id + '#')) && !PEOPLE[k].rare && !PEOPLE[k].cane && PEOPLE[k].clips?.walk && PEOPLE[k].clips.stand); return L.length ? L : ['man']; }; this.kinds = { man: all('man'), woman: all('woman') };
    this.notice = new Map(walkers.filter((w) => PEOPLE[w.person]).map((w) => [w, new Notice(w, this.ground)])); this.sites = this.findSites();
    // The running order: one fixed shuffle for this seed, reshuffled in small blocks each time round, so nothing comes back for a long while.
    const r = rng(this.seed * 7 + 3); this.order = TYPES.filter((k) => this.sites[PLAY[k].at]?.length); for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [this.order[i], this.order[j]] = [this.order[j], this.order[i]]; }
    if (ctx.movers) ctx.movers.push((t, p, rad) => this.block(t, p, rad));
  }
  /** A new round: another programme on the same stages. Build every Happenings of a party with the same constructor seed, then reseed it. */
  reseed(seed) {
    for (const n of this.notice.values()) if (n.on) this.drop(n); for (const n of this.notice.values()) n.rest = -1;
    this.live.length = 0; this.seen.clear(); this.shots.length = 0; this.air.sign(null, 0); this.seed = (seed >>> 0) || 1; this.plans.clear(); this.mail.clear(); MAP.reset(); // the round may have put new things in the street
    const r = rng(this.seed * 7 + 3); this.order.sort(); for (let i = this.order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), q = this.order[i]; this.order[i] = this.order[j]; this.order[j] = q; }
  }
  /** The target's outfit belongs to the target alone: scenes stop casting it, and whoever is wearing it now changes. brain.js calls this. */
  reserve(kind) { this.avoid = kind; for (const s of this.live) for (const a of s.cast) a.person = this.instead(a.person); }
  instead(kind) { if (kind !== this.avoid) return kind; const L = kind.startsWith('woman') ? this.kinds.woman : this.kinds.man, i = L.indexOf(kind); return L.length > 1 ? L[(i + 1) % L.length] : kind; }
  findSites() {
    const G = this.ground, out = { open: [], mid: [], nook: [], front: [], kerb: [], road: [], steps: [], cart: [], shed: [], sign: [] }, face = (x, z) => { const l = G.lane(x, z); return Math.atan2(l.x - x, l.z - z); }, r = rng(this.seed + 41), cells = []; for (let k = 0; k < G.room.length; k++) if (G.room[k] >= 1.4) cells.push(k); for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), q = cells[i]; cells[i] = cells[j]; cells[j] = q; }
    for (const [name, need, gap] of [['open', 3.4, 9], ['mid', 2.3, 8], ['nook', 1.5, 7]]) for (const k of cells) { if (G.room[k] < need) continue; const x = GX + k % GW + .5, z = GZ + ((k / GW) | 0) + .5; if (out[name].some((s) => Math.hypot(s.x - x, s.z - z) < gap)) continue; out[name].push({ x, z, yaw: face(x, z), r: G.room[k] }); }
    if (out.open.length < 4) out.open.push(...out.mid.slice().sort((a, b) => b.r - a.r).slice(0, 8)); if (out.mid.length < 4) out.mid.push(...out.nook);
    for (const [kx, z0, z1] of KERB_STRIPS) for (let z = z0 + 6; z < z1 - 4; z += 3) { const x = kx < 0 ? kx - .75 : kx + .75; if (STREETS.some((s) => Math.abs(z - s.z) < s.half + 3) || ![-1.2, 0, 1.2].every((d) => G.free(x, z + d))) continue; out.kerb.push({ x, z, yaw: kx < 0 ? -H : H, r: 1 }); }
    // Against the shop glass, a couple of metres from any door.
    for (const [id, w] of [...WEST_BAYS.map((b) => [b[0], 1]), ...EAST_BAYS.filter((b) => b[1] === 3).map((b) => [b[0], 3])]) { const P = BUILDINGS[id].poly, a = P[w], c = P[(w + 1) % P.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), tx = (c[0] - a[0]) / l, tz = (c[1] - a[1]) / l; for (let u = 5; u < l - 5; u += 4) { const x = a[0] + tx * u - tz * .30, z = a[1] + tz * u + tx * .30, q = (o, d) => G.free(x + tx * o - tz * d, z + tz * o + tx * d); if (this.exits.some((e) => Math.hypot(e.x - x, e.z - z) < 3) || ![-1, 0, 1].every((o) => q(o, 1.1)) || G.still.some((s) => Math.hypot(s[0] - x, s[1] - z) < 2.2) || out.front.some((s) => Math.hypot(s.x - x, s.z - z) < 3)) continue; out.front.push({ x, z, yaw: Math.atan2(-tz, tx), r: 1 }); } }
    // Side streets whose one-way traffic comes toward the square: even numbers from the west, odd ones from the east.
    if (this.things.cars.suv) for (const s of STREETS) { if (s.n === 48) continue; const west = s.n % 2 === 0, X = footCrossings(s), x = west ? Math.min(...X.filter((q) => q < 0), -14) - 7 : Math.max(...X.filter((q) => q > 0), 14) + 7; out.road.push({ x, z: s.z, yaw: west ? H : -H, dir: west ? 1 : -1, run: west ? x + 89 : 94 - x, r: 3 }); }
    for (const x of [-27, -23.6, -20.4]) for (const row of [6, 9, 12]) out.steps.push({ x, z: TKTS.zFront - (row - .5) * (TKTS.zFront - TKTS.zTop) / TKTS.steps, yaw: 0, r: 1.5 });
    for (const f of FURNITURE) if (Math.abs(f.r - 1.45) < .001 && Math.abs(f.x) < 9) out.cart.push({ x: f.x, z: f.z, yaw: f.x < 0 ? -H : H, r: 1.4 });
    for (const x of [41, 49, 57]) out.shed.push({ x, z: -164.4, yaw: 0, r: 2 });
    for (const [id, b] of Object.entries(BUILDINGS)) for (const [w, u0, u1, y0, y1, kind] of b.signs) { if (kind !== 'screen' || y0 > 16) continue; const a = b.poly[w], c = b.poly[(w + 1) % b.poly.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), tx = (c[0] - a[0]) / l, tz = (c[1] - a[1]) / l, D = (u1 - u0) * (y1 - y0) > 400 ? 1 : (u1 - u0) * (y1 - y0) > 170 ? .8 : .62, q = (u, y) => [a[0] + tx * u - tz * (D + .06), y, a[1] + tz * u + tx * (D + .06)], m = (u0 + u1) / 2, cx = a[0] + tx * m, cz = a[1] + tz * m, near = out.mid.concat(out.nook).filter((s) => (s.x < 0) === (cx < 0)).sort((e, f) => Math.hypot(e.x - cx, e.z - cz) - Math.hypot(f.x - cx, f.z - cz))[0]; if (near && Math.hypot(near.x - cx, near.z - cz) < 45) out.sign.push({ x: near.x, z: near.z, yaw: near.yaw, r: 2, id, sign: [q(u0, y0), q(u1, y0), q(u1, y1), q(u0, y1)] }); }
    return out;
  }
  /** What voice k plays in window n. The same answer for everyone, whenever they ask. */
  plan(k, n) {
    const i = n * VOICES + k, r = rng(this.seed * 131 + i * 977 + 5), N = this.order.length; if (!N || (k && r() < .2)) return null; const e = Math.floor(i / N), p = i % N, b = Math.floor(p / 6) * 6, block = this.order.slice(b, b + 6), q = rng(this.seed + e * 389 + b * 17); for (let a = block.length - 1; a > 0; a--) { const c = Math.floor(q() * (a + 1)), x = block[a]; block[a] = block[c]; block[c] = x; }
    const type = block[p - b], S = this.sites[PLAY[type].at], mine = S.filter((s) => Math.floor((s.z + 240) / 80) % VOICES === k), L = mine.length ? mine : S, start = n * WINDOW + k * WINDOW / VOICES + r() * 16; let site = L[Math.floor(r() * L.length)]; for (let a = 0; a < 6 && !this.calm(site, start); a++) site = L[Math.floor(r() * L.length)]; return { type, site, start, seed: Math.floor(r() * 1e9) + 1 };
  }
  /** Nobody delivers anything there in the next half minute. The couriers follow the shared clock alone, so this is the same for everybody. */
  calm(s, t) {
    const R = s.dir ? 9 : (s.r || 1) + 1.6; for (const d of [0, 12, 26]) {
      const k = Math.floor((t + d) / 6); let L = this.mail.get(k); if (!L) { L = []; try { for (const e of DELIVERIES.at(mod(k * 6 + 3, 172800))) { L.push([e.x, e.z, e.length / 2]); if (e.courier) L.push([e.courier.x, e.courier.z, .5]); } } catch { /* no deliveries today */ } if (this.mail.size > 60) this.mail.clear(); this.mail.set(k, L); }
      for (const e of L) if (Math.hypot(e[0] - s.x, e[1] - s.z) < R + e[2]) return false;
    } return true;
  }
  build(type, site, seed, start, key) { try { const s = new Scene(this, type, site, seed, start); s.key = key; for (const t of s.things) if (!t.type.startsWith('car:')) this.things.get(t.type); this.live.push(s); return s; } catch (e) { if (!this.warned) { this.warned = true; console.warn('scene skipped:', type, e.message); } return null; } }
  trigger(type, x, z, t, seed = 1) {
    const T = PLAY[type] ? type : this.order[Math.abs(Math.floor(seed)) % this.order.length], S = T && this.sites[PLAY[T].at]; if (!S?.length || !Number.isFinite(x + z + t + seed)) return null; const near = S.map((s) => ({ s, d: Math.hypot(s.x - x, s.z - z) })).sort((a, b) => a.d - b.d); const key = `t:${T}:${seed}:${Math.round(t)}`; if (this.seen.has(key)) return null; this.seen.add(key);
    for (const { s } of near.slice(0, 6)) { if (!this.calm(s, t) || this.live.some((l) => Math.hypot(l.x - s.x, l.z - s.z) < 7 && t < l.T0 + l.stop)) continue; const a = this.build(T, s, Math.abs(Math.floor(seed)) + 1, t, key); if (a) return { id: a.id, type: T, x: s.x, z: s.z, start: a.T0 }; } return null;
  }
  schedule(t) {
    for (let k = 0; k < VOICES; k++) { const n = Math.floor((t - k * WINDOW / VOICES) / WINDOW); for (const m of [n, n - 1]) { const key = k + ':' + m; if (m < 0 || this.seen.has(key)) continue; let p = this.plans.get(key); if (p === undefined) { if (this.plans.size > 60) this.plans.clear(); this.plans.set(key, p = this.plan(k, m)); } if (p && t < p.start) continue; this.seen.add(key); if (!p) continue; const s = this.build(p.type, p.site, p.seed, p.start, key); if (s && t > s.T0 + s.stop) this.live.pop(); else if (s) return; } }
  }
  unseen(x, z, far = 58) { const c = this.cam; if (Math.hypot(x - c.x, z - c.z) > far) return true; this.sph.center.set(x, 1.4, z); return !this.frustum.intersectsSphere(this.sph); }

  update(t, dt, camera) {
    this.now = t; this.cam.copy(camera.position); this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.pm); if (this.last !== undefined && Math.abs(t - this.last) > 40) { this.live.length = 0; this.seen.clear(); this.air.sign(null, 0); for (const n of this.notice.values()) if (n.on) this.drop(n); } this.last = t;
    this.schedule(t); if (this.frames < 3) { this.frames++; return; } // the city's own shadow map is drawn first
    const T = this.things, c = this.cam; T.begin(); let dim = null, k = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i], u = t - s.T0; this.react(s, t); for (const a of s.cast) { a.at(t, a.o); if (a.o.hide) a.x = undefined; else { const b = a.body, k = b && !a.o.pin && Math.abs(a.last.t - b.seen) < .3 ? 1 : 0; a.x = a.o.x + (k ? b.dx : 0); a.z = a.o.z + (k ? b.dz : 0); } }
      let left = 0; for (const th of s.things) {
        if (th.done) continue; if (!th.matrix(u, _m)) continue; const e = _m.elements, x = e[12], z = e[14];
        if (u > s.stop) { if (this.unseen(x, z, 48)) { th.done = true; continue; } left++; } if (!th.shown) { if (u < s.stop && this.unseen(x, z)) th.shown = true; else continue; }
        if (th.car && this.ctx.hazards) { const q = th.haz || (th.haz = { x: 0, z: 0, yaw: 0, v: 0, hl: 2.65, hw: 1.0, id: s.id }), S = th.car.s; q.x = x; q.z = z; q.yaw = S.dir * H; q.v = (th.car.pos(u - .05) - th.car.pos(u + .05)) / .1; this.ctx.hazards.push(q); } // people jump back, traffic brakes
        const d = Math.hypot(x - c.x, z - c.z); if (d > (th.car ? 220 : 120) || d < 1e-3 && !th.car) continue; if (th.car) T.put(th.type + (d < 40 ? '' : ':lo'), _m); else T.put(th.type, _m, th.tint);
      }
      for (const a of s.cast) if (!a.o.hide && Math.hypot(a.o.x - c.x, a.o.z - c.z) < 60) { const o = a.o, has = holding(o); if (has && !a.held.some((h) => h.hand === 'r' && h.u0 <= u && h.u1 > u)) { s.limb(a, 0, _m); _m.multiply(ITEMS[has]?.at || PHONE); T.put(has, _m); } for (const d of a.doors) { const w = u - d[1]; if (w > -.9 && w < 1.3) { this.leaf(d[0], ss(-.9, -.15, w) * (1 - ss(.35, 1.3, w))); } } }
      for (const a of s.cast) if (!a.o.hide) { const L = a.last, o = a.o; L.x = o.x; L.y = o.y; L.z = o.z; L.yaw = o.yaw; L.t = t; }
      for (const m of s.smokes) this.smoke(m, u); if (s.dim) { const f = s.dim.f(u); if (f > .001 && f > k) { k = f; dim = s.dim.quad; } }
      if (u > s.stop && !left || u < -400) this.live.splice(i, 1);
    }
    for (const n of this.notice.values()) if (n.on) { const q = n.next; if (q && t >= q[1]) { if (!n.start(...q)) { this.drop(n); continue; } } if (t > n.T + n.stop || t < n.T - 60) { this.drop(n); continue; } if (PHONE_CLIPS.has(n.clip) && t > n.T + .6 && t < n.T + n.h1 && n.w.x !== undefined && Math.hypot(n.w.x - c.x, n.w.z - c.z) < 34 && n.play(t, _u)) { if (PHONE_CLIPS.has(_u.clip2 && _u.mix > .5 ? _u.clip2 : _u.clip) && !_u.hide) { const C = this.ctx.crowd; if (!C || !C.bone || !C.bone(n.w, 'rHand', _m)) { _u.s = _u.s || 1; if (C && C.shift) C.shift(n.w, _u); boneMatrix(n.K, _u, 0, _m); } _m.multiply(PHONE); T.put('phone', _m); } } }
    this.air.sign(dim, k); T.end(); this.air.end();
  }
  drop(n) { n.on = false; n.next = null; n.rest = n.T + n.stop + 22; if (n.w.over === n.fn) n.w.over = null; }
  leaf(d, k) { if (k < .01) return; const a = 1.25 * k, c = Math.cos(a), s = Math.sin(a), x = d.tx * c + d.nx * s, z = d.tz * c + d.nz * s; _m.set(x * d.W, 0, -z, d.hx - d.nx * d.dep + d.nx * .1, 0, 1, 0, d.y, z * d.W, 0, x, d.hz - d.nz * d.dep + d.nz * .1, 0, 0, 0, 1); this.things.put('leaf', _m); }
  smoke(m, u) {
    if (u < m.u0 || u > m.u1 + m.life) return; for (let i = 0; i < m.n; i++) { const q = i / m.n; let p, born; if (m.burst) { p = (u - m.u0) / m.life; born = m.u0; if (p > 1) continue; } else { const w = (u - m.u0) / m.life + q; p = w - Math.floor(w); born = u - p * m.life; if (born < m.u0 || born > m.u1) continue; }
      _o.u = born; _o.pose = null; m.src(_o); if (_o.pose) { if (!_o.pose(u, _n)) continue; _o.x = _n.elements[12]; _o.y = _n.elements[13]; _o.z = _n.elements[14]; } const h = Math.sin((i * 12.9 + Math.floor(born * 3) * 4.1) * 43.7) * .5 + .5, a = (q + h) * TAU, e = m.drift * p * (m.burst ? 1 : .8);
      this.air.puff(_o.x + Math.cos(a) * e + (m.burst ? 0 : p * p * .5), _o.y + m.rise * p * (.8 + h * .4), _o.z + Math.sin(a) * e, lerp(m.size[0], m.size[1], Math.sqrt(p)), m.col, m.a * (m.life < .3 ? 1 : ss(0, .12, p)) * (1 - p) ** 1.3); }
  }
  /** Things in a scene that reached their moment since last frame turn heads. */
  react(s, t) { while (s.done < s.beats.length && t >= s.T0 + s.beats[s.done].u) { const b = s.beats[s.done++], T = s.T0 + b.u; if (t - T > 30) continue; let x = s.x, z = s.z; if (b.pt) { x = b.pt[0]; z = b.pt[1]; } else if (b.a) { b.a.spot(clamp(b.u, b.a.start, b.a.end), _f); x = _f.x; z = _f.z; } this.ripple(x, z, T, b.r, b.share, b.kind, b.film, s.seed + s.done * 31, b.look); } }
  ripple(x, z, T, r, share, kind, film, seed, look = null) {
    const q = rng(seed), lx = look ? look[0] : x, lz = look ? look[1] : z; for (const [w, n] of this.notice) {
      const p = q(), r1 = q(), r2 = q(); if (w.over && w.over !== n.fn) continue; const on = n.on && T < n.T + n.stop, begun = on && T >= n.T; if (kind === 'flee' ? on && (n.kind === 'flee' || n.kind === 'cower') : kind === 'cheer' ? on && n.kind !== 'watch' : on || T < n.rest) continue;
      w.at(begun ? T + n.shift(T - n.T) : T, _t); if (_t.hide) continue; const d = Math.hypot(_t.x - x, _t.z - z); if (d > r || d < .2 || p > share * (1.25 - .5 * d / r)) continue;
      const wait = kind === 'flee' || kind === 'cower' ? .12 + d / 26 + r1 * .38 : .25 + d / 14 + r1 * 1.1, k = kind === 'flee' && d > r * .62 && r2 < .5 ? 'watch' : kind, args = [k, T + wait, x, z, lx, lz, r1, r2, r2 > 1 - film];
      if (begun) { n.next = args; continue; } if (kind === 'cheer' && !on && w.day && w.day.still === false && r1 < .4) continue; n.on = false; if (n.start(...args)) w.over = n.fn; else if (w.over === n.fn) w.over = null;
    }
  }
  onShot(x, z, t) {
    if (this.shots.some((s) => Math.abs(s[2] - t) < .02 && Math.abs(s[0] - x) < .1 && Math.abs(s[1] - z) < .1)) return; this.shots.push([x, z, t]); if (this.shots.length > 12) this.shots.shift(); const seed = Math.round(Math.abs(x) * 10) * 7919 + Math.round(Math.abs(z) * 10) * 104729 + 11; this.ripple(x, z, t, 58, 1, 'flee', .2, seed); const q = rng(seed + 1);
    for (const s of this.live) { if (Math.hypot(s.x - x, s.z - z) > 90) continue; const u = t - s.T0; let ran = false; for (const a of s.cast) { const r = q(); if (!a.segs.length || u < a.start || u > a.end) continue; a.spot(u, _f); const d = Math.hypot(_f.x - x, _f.z - z); if (d < 42) { a.panic(u + .12 + d / 26 + r * .3, q()); ran = ran || a.gone; } } if (ran) for (const th of s.things) if (!th.car && !th.cut) { th.cut = true; const K = th.keys; while (K.length > 1 && K[K.length - 1].u > u) K.pop(); if (K[0].u > u) th.off = -1e9; } for (const a of s.cast) if (a.segs.length) s.stop = Math.max(s.stop, a.end); }
  }
  actors(t, push) { for (const s of this.live) { const u = t - s.T0; for (const a of s.cast) if (a.segs.length && u >= a.start && u < a.end) push(a); } }
  danger(t) {
    const out = this.out; out.length = 0; let i = 0; for (const s of this.live) { const u = t - s.T0; let bare = false; for (const q of s.things) if (q.set && !q.shown) bare = true; for (const h of s.hazards) { if (u < h.u0 || u > h.u1 || bare && !h.a && (h.kind === 'hurt' || h.kind === 'abduct')) continue; // what nobody can see hurts nobody
 let x = s.x, z = s.z; if (h.pt) { x = h.pt[0]; z = h.pt[1]; } else if (h.a) { if (u < h.a.start || u >= h.a.end) continue; h.a.spot(u, _f); x = _f.x; z = _f.z; } const o = this.pool[i] || (this.pool[i] = {}); i++; o.id = s.id; o.type = s.type; o.kind = h.kind; o.how = h.how; o.x = x; o.z = z; o.r = h.r; o.level = h.level; o.left = h.u1 - u; o.hurt = h.kind === 'hurt' ? h.level * .45 : 0; o.free = h.kind === 'free'; o.abduct = h.kind === 'abduct'; out.push(o); } } return out;
  }
  /** Keeps the player out of cars, tables and people that are not part of the built city. */
  block(t, p, rad) {
    for (const s of this.live) { if (Math.hypot(s.x - p.x, s.z - p.z) > 105) continue; const u = t - s.T0; for (const b of s.solids) { if (u < b.u0 || u > b.u1 || b.th && (!b.th.shown || b.th.done)) continue; if (b.car) { if (!b.car.shown || b.car.done) continue; const q = b.car.car.s, dx = p.x - (q.x - q.dir * b.car.car.pos(u)), dz = p.z - q.z, ox = 2.7 + rad - Math.abs(dx), oz = 1.0 + rad - Math.abs(dz); if (ox > 0 && oz > 0) { if (oz < ox) p.z += dz < 0 ? -oz : oz; else p.x += dx < 0 ? -ox : ox; } } else { const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 1e-4, R = rad + b.r; if (d < R) { p.x += dx / d * (R - d); p.z += dz / d * (R - d); } } }
      for (const a of s.cast) { if (a.x === undefined || a.o.hide) continue; const dx = p.x - a.x, dz = p.z - a.z, d = Math.hypot(dx, dz); if (d < .56 && d > 1e-3) { p.x += dx / d * (.56 - d) * .5; p.z += dz / d * (.56 - d) * .5; } } }
  }
}
const _o = { x: 0, y: 0, z: 0, u: 0, pose: null }, _u = blank(), PHONE = new THREE.Matrix4().makeTranslation(.026, -.10, .006);
