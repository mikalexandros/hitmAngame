// STREET CHARACTERS, THE BEHAVIOUR. Who they are lives in strays-a.js and strays-b.js; what they do lives here. No text, no speech.
//
// ONE CHARACTER
//
//      HOME ........ rests at a wall, bin, corner or table and strolls between two or three such places: a pure function of clock and seed,
//        |           so every player sees the same and nothing is sent.
//        v           (from here on one player's computer simulates him, and shares him)
//      NOTICE --> COME --> ASK 1..3 --+--> SAY (thanks | give up | reject | rage | an exit of his own) --> LEAVE --> WATCH --> BACK --> HOME
//        |doubt     ^       |  ^      |
//        v          |       v  |      +--> you walk on:  looming BLOCK   twitch CIRCLE   cartman CROSS, SHOVE, FETCH
//      WATCH        +-------+--+                         cupper TAIL beside you          shadow TAIL behind you, MIRROR, POP, LEAD (backwards before you)
//      any state --> gun on him: GUN --> COWER | FLEE | slow steps back          shot nearby: FLEE          hit: DOWN
//
//      looming   A stare is a challenge, looking away calms him. Blocks once to three times. Running earns contempt, not a chase.
//      twitch    Look at him and he shies off; look away and he is closer. Never where you left him.
//      cartman   The cart goes across your way first, then come the gifts. Stop and look, and he is pleased.
//      cupper    Waits until you pass. Never blocks. Keeps up as long as old legs can. Attention is all it takes.
//      shadow    Lives in your back. Turn round and he is doing nothing at all. Offers a hand, and keeps yours a little too long.
//
// HOW TO WIRE IT (main.js / play.js)
//   1.  import { Strays, registerStrays } from './game/strays.js';
//       registerStrays(PEOPLE);                       before new Crowd(...), so their looks get meshes. The crowd's `cap` may stay as it is.
//   2.  ctx.walkers = walkers;                        optional: they step round passers-by and sometimes try one of them instead of you
//       const strays = new Strays({ scene: ctx, seed, solo });      after city and collision are built; seed = the party's seed or the round's.
//       A new round: strays.dispose(); then a new one. (dispose also takes its entry out of ctx.movers.)
//   3.  each frame, after player.update() and before crowd.draw():
//       const fx = strays.update(t, dt, me, others, player);
//         me      { id, x, z, yaw, speed, state:'hunt'|..., drawn: gun visible, busy: true while the hunt itself is at a peak }, or null
//                 when the player is not in the street (briefing, captive, down): whoever was at him walks home.
//         others  the other players: friends.values(), a Map or an array; {x,z}, {px,pz} or [x,y,z,yaw] all work
//         player  the Player (its vx, vz and pitch are read, nothing is written)
//       for (const s of strays.list) all.push(s);     then crowd.draw(all, t, camera). Do not add them to the `people` of player.update():
//                                                     strays and carts push through ctx.movers, and that also knows when to let you through.
//   4.  fx = { slow 0..1, push:[x,z] m/s, shake 0..1, lookPull:[yaw,pitch,strength] }. Suggested use:
//         walking speed *= 1 - fx.slow;   player.vx += fx.push[0]*dt*4; player.vz += fx.push[1]*dt*4;
//         camera.rotation.z += Math.sin(t*23)*.006*fx.shake (camera only);   player.yaw += lookPull[0]*lookPull[2]*dt; player.pitch += lookPull[1]*lookPull[2]*dt;
//         yaw and pitch in lookPull are what is still missing to face him, so this always eases to a stop and the mouse always wins.
//   5.  co-op: put strays.state() in the presence, e.g. g.w, with every send. For each friend, when his presence arrives (or every frame): strays.hear(id, p.g.w).
//       A friend leaves: strays.forget(id). An entry is [index, x, z, yaw, clip, phase, clip2, mix, claimed at] and for a cart also [x, z, yaw];
//       never more than two entries, all plain rounded numbers. Whoever claimed first keeps him; ties go to the lower player id.
//   6.  shots: on every computer strays.onShot(x, z, t) for every shot fired, own and others' (the t of the event, not of arrival).
//       The shooter only: if the ray hits an actor with .stray, call strays.hit(actor). strays.near(x, z, r) gives the closest one or null.
//   7.  brain.js dresses its costume figures from every kind in PEOPLE that is not man or woman: leave out the kinds that start with 'stray:'.
//   8.  strays-a.js and strays-b.js mark what is another take of the same thing (`as`), what plants its feet (`slide`, `turn`) and what needs a wall (`wall`, `side`).
//       Which take is played comes from the seed and the moment; at home only from the seed, so every screen shows the same one.
//       ctx.hazards (cars) and ctx.collide.sweep / hit / clear are used when they are there. out.pin is set while he leans, sits, lies, holds his cart or your hand.
import * as THREE from 'three';
import * as FILE_A from './strays-a.js';
import * as FILE_B from './strays-b.js';
import { bakePerson } from '../crowd.js';
import { PAL, paint } from '../style.js';
import { Builder, mix, ring, rng } from '../kit.js';
import { AVE, AVE_GO, BOUNDS, BUILDINGS, CURB, CYCLE, LANES, STREETS, WALK, crossZ, groundY, isRoad } from '../layout.js';
import { FURNITURE } from '../city/props.js';
import { STAIR_HALF, SUBWAYS, footCrossings } from '../city/ground.js';
import { DELIVERIES } from '../city/deliveries.js';
import * as AIR from '../city/wind.js';

// ---------------------------------------------------------------------------------------------------------
// EVERYTHING YOU CAN TUNE. Seconds, metres, metres per second. [a, b] = a random value between.

export const TUNE = {
  city: { full: 16, low: 10 },          // how many live in the square
  rhythm: {
    first: [13, 22],                    // before the first one comes to you
    calm: [24, 44], afterHard: [10, 18], // quiet after every encounter, and extra after an intimidating one
    second: .08,                        // chance that a harmless one joins in
    ambient: [15, 30],                  // between small scenes with passers-by or with each other
    reach: 30, lonely: 40,              // how far away he may be picked; after so many seconds with nobody near, one comes round the corner
  },
  hand: { depth: .44, far: .80, eye: 1.66 }, // the palm's distance to your eyes (the near plane cuts at .17)
  body: { you: .30, keep: .76 },        // radius that pushes you aside; closest he ever gets, centre to centre
  letThrough: [.35, .95],               // stuck against him for this long and he gives way: with your back to a wall, in the open
  who: {
    // menace, patience (s), top speed with you, acc, brake, turn (rad/s), doubt = chance he thinks better of it, grip = how much he slows you,
    // heat per second and its factor while you stare, tail = how long he follows, blocks, watch = chance he keeps looking from afar afterwards
    looming: { menace: 1, patience: [15, 26], top: 2.5, acc: 2.6, brake: 3.4, turn: 3.0, doubt: .10, grip: .16, heat: .045, stare: 2.4, tail: [2.5, 5], blocks: [1, 3], watch: .55 },
    twitch: { menace: .7, patience: [12, 22], top: 3.2, acc: 5.0, brake: 6.0, turn: 5.0, doubt: .16, grip: .04, heat: .05, stare: .6, tail: [2, 4], blocks: [0, 0], watch: .35 },
    cartman: { menace: .3, patience: [18, 30], top: 1.7, acc: 1.4, brake: 2.4, turn: 2.0, doubt: .12, grip: .10, heat: .035, stare: .4, tail: [4, 8], blocks: [1, 2], watch: .2 },
    cupper: { menace: .05, patience: [16, 30], top: 1.15, acc: 1.3, brake: 2.0, turn: 2.2, doubt: .10, grip: .24, heat: .03, stare: .3, tail: [6, 12], blocks: [0, 0], watch: .5 },
    shadow: { menace: .5, patience: [18, 30], top: 2.7, acc: 3.2, brake: 4.2, turn: 4.0, doubt: .08, grip: .38, heat: .04, stare: .8, tail: [5, 11], blocks: [0, 0], watch: .4 },
  },
};

// ---------------------------------------------------------------------------------------------------------
// Small tools

const PI = Math.PI, TAU = PI * 2, H = PI / 2, DAY = 172800;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { const k = x < 0 ? 0 : x > 1 ? 1 : x; return k * k * (3 - 2 * k); };
const wrap = (a) => (a > PI || a < -PI ? Math.atan2(Math.sin(a), Math.cos(a)) : a);
const unsmooth = (x) => .5 - Math.sin(Math.asin(1 - 2 * clamp(x, 0, 1)) / 3); // smooth() backwards
const span = (r, q) => q[0] + r() * (q[1] - q[0]);
const r2 = (v) => Math.round(v * 100) / 100;
/** A steady random number 0..1 for a whole number: the same on every computer. */
const dice = (n) => { let h = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const since = (t, t0) => { const d = (t - t0) % DAY; return d > DAY / 2 ? d - DAY : d < -DAY / 2 ? d + DAY : d; };

const CAST = { looming: FILE_A.STRAYS_A?.looming, twitch: FILE_A.STRAYS_A?.twitch, cartman: FILE_B.STRAYS_B?.cartman, cupper: FILE_B.STRAYS_B?.cupper, shadow: FILE_B.STRAYS_B?.shadow };
const SIGNS = { ...(FILE_A.SIGNATURE || {}), ...(FILE_B.SIGNATURE || {}) };
const ORDER = ['cupper', 'looming', 'shadow', 'cartman', 'twitch'].filter((w) => CAST[w] && CAST[w].length);
const kindOf = (who, n) => `stray:${who}:${n}`;

/** Adds the kinds `stray:<character>:<n>` (n from 0). */
export function registerStrays(PEOPLE) {
  for (const who of ORDER) CAST[who].forEach((look, n) => { PEOPLE[kindOf(who, n)] = look.cap ? look : { ...look, cap: 5 }; });
}

// ---------------------------------------------------------------------------------------------------------
// WHAT A CLIP DOES. Read off the baked skeleton once per character: where the hands get to, and whether he is up or down.

const TRAVEL = new Set(['walk', 'hurry', 'approach', 'follow', 'leave', 'flee']), PLAIN = new Set(['stand', 'idle2', 'idle3', 'walk', 'hurry', 'spot', 'approach', 'beg', 'beg2', 'beg3', 'block', 'follow', 'reject', 'rage', 'giveUp', 'leave', 'thanks', 'flinch', 'cower', 'flee', 'fall', 'dead']);
const NEEDS = /^((side|squeeze|turn|walkSqueeze)[LR]|backStep|jumpBackR?|handStop|wallLean|wallHandR?|window)$/; // only where the place or the moment asks for them
const cards = new Map(), HANDLE = .47; // the cart's handle, behind its middle
/** Where a clip keeps the cart, in his own space: 25 times x, z, yaw. Only clips that have a cart in their hands. */
function cartPath(src) {
  if (!src.cart || typeof src.cartAt !== 'function') return null; const P = new Float32Array(75);
  for (let i = 0; i < 25; i++) { const q = src.cartAt(i / 24); for (let k = 0; k < 3; k++) P[i * 3 + k] = (q && q[k]) || 0; } return P;
}
function cardOf(who, look) {
  const known = cards.get(look.clips); if (known) return known;
  const { tex, clips } = bakePerson(look), D = tex.image.data, B = look.bones, nB = B.length, bone = (n) => B.findIndex((b) => b.name === n);
  const hands = [bone('lHand'), bone('rHand')].filter((i) => i >= 0), hip = Math.max(0, bone('root')), p = [0, 0, 0];
  const at = (row, i, drop) => { const o = (row * nB + i) * 12, q = B[i].pos, y = q[1] - drop; for (let r = 0; r < 3; r++) p[r] = D[o + r * 4] * q[0] + D[o + r * 4 + 1] * y + D[o + r * 4 + 2] * q[2] + D[o + r * 4 + 3]; return p; };
  const height = (row) => at(row, hip, 0)[1], up = clips.stand ? height(clips.stand.start) : 1, C = {}, list = [];
  Object.keys(clips).forEach((name, i) => {
    const c = clips[name], src = look.clips[name], I = { as: src.as || null, base: name, alts: null, fix: NEEDS.test(name), slide: typeof src.slide === 'number' ? src.slide : 0, turn: src.turn || 0, foot: name === 'backStep' || !!src.turn || typeof src.slide === 'number', touch: src.touch || false, ends: src.ends || null, travel: typeof src.travel === 'function' ? src.travel : null, path: cartPath(src), wall: src.wall || 0, name, i, once: !!c.once, dur: Math.max(.2, c.dur || 1), stride: c.stride || (TRAVEL.has(name) ? look.stride || 1.3 : 0), low0: height(c.start) < up * .74, low1: height(c.start + c.frames - 1) < up * .74, hx: 0, hy: 0, hz: 0, mean: 0, role: null, level: 0, shake: false, tug: false, dig: false, offer: false, shove: false, copy: false, kick: false, into: null };
    let sum = 0, n = 0; const jump = Math.max(1, Math.floor(c.frames / 16));
    for (let f = 0; f < c.frames; f += jump) for (const h of hands) { const q = at(c.start + f, h, .10); sum += q[2]; n++; if (q[1] > .8 && q[2] > I.hz) { I.hx = q[0]; I.hy = q[1]; I.hz = q[2]; } }
    I.mean = n ? sum / n : 0; C[name] = I; list.push(I);
  });
  for (const S of SIGNS[who] || []) {
    const I = C[S.clip]; if (!I) continue; I.role = S.role || 'pester'; const n = S.clip;
    if (I.hz < .2 && typeof S.reach === 'number' && S.reach > .2) { I.hz = Math.min(.8, S.reach); I.hy = 1.38; }
    I.shake = who === 'shadow' && /shake|clasp|grip|grab|pump/i.test(n); I.tug = /tug|sleeve|pluck|cling/i.test(n); I.dig = /^dig|rummag/i.test(n); I.kick = n === 'kickBin'; // tug = your sleeve, not his own hood; the kick needs something to kick
    I.offer = /offer|show|present|gift|give/i.test(n); I.shove = /shove|push|ram/i.test(n); I.copy = /copy|mirror|mimic|ape/i.test(n);
  }
  const COPY = ['role', 'shake', 'tug', 'dig', 'kick', 'offer', 'shove', 'copy'];
  for (const I of list) { const q = I.as && C[I.as]; if (!q) continue; I.base = I.as; if (!I.role && q.role) for (const k of COPY) I[k] = q[k]; } // another take does what the first one does
  for (const I of list) { I.alts = I.fix ? [I] : list.filter((J) => !J.fix && J.base === I.base && !J.path === !I.path && J.once === I.once && J.low0 === I.low0 && J.low1 === I.low1 && J.stride > 0 === I.stride > 0); if (!I.alts.length) I.alts.push(I); }
  const get = (...names) => { for (const n of names) if (C[n]) return C[n]; return C.stand || list[0]; };
  for (const I of list) I.level = { beg: 1, beg2: 2, beg3: 3 }[I.base] || 0;
  const still = (I) => !I.fix && !I.stride && !I.travel && !/^(fall|dead)$/.test(I.base), sign = (I) => !!I.role && !PLAIN.has(I.base), far = (I) => (I.travel ? I.travel(1) : 0);
  const bare = (...names) => { const I = get(...names); return I.path ? [/walk|leave/.test(names[0]) && C.stroll ? C.stroll : get('approach'), get('approach'), get('flee')].find((q) => q.stride > 0 && !q.path) || get('stand') : I; }; // walks that hold a cart are no use without one
  const K = {
    who, C, list, stand: get('stand'), spot: get('spot'), walk: bare('walk'), hurry: bare('hurry', 'approach', 'walk'), approach: bare('approach', 'walk'), follow: bare('follow', 'walk'), leave: bare('leave', 'walk'), flee: bare('flee', 'hurry', 'walk'),
    block: get('block', 'beg3', 'beg'), reject: get('reject', 'giveUp'), rage: get('rage', 'reject'), giveUp: get('giveUp', 'reject'), thanks: get('thanks', 'giveUp'), flinch: get('flinch', 'spot'), cower: get('cower', 'flinch'), fall: get('fall', 'cower'), dead: get('dead', 'fall'),
    idle: list.filter((I) => still(I) && !I.path && !I.dig && !I.low0 && !I.low1 && (/^(stand|idle2|idle3)$/.test(I.base) || I.role === 'idle')),
    down: list.filter((I) => still(I) && sign(I) && I.low0 && I.low1 && I.role !== 'exit'),
    face: list.filter((I) => still(I) && !I.low0 && !I.low1 && !I.shove && !I.kick && (I.level > 0 || (sign(I) && (I.role === 'pester' || I.role === 'startle')))),
    jump: list.filter((I) => still(I) && !I.path && !I.kick && !I.low0 && !I.low1 && sign(I) && I.role === 'startle'),
    exit: list.filter((I) => still(I) && !I.path && !I.low0 && !I.low1 && sign(I) && I.role === 'exit' && I.name !== 'letGo'), letGo: C.letGo || null, // that one only out of a handshake
    moving: [...bare('follow', 'walk').alts, ...list.filter((I) => I.stride > 0 && !I.once && !I.path && sign(I) && I.role === 'pester' && !/^circle/.test(I.name))], movingR: null, // you on his left, and on his right
    roundL: C.circle || null, roundR: C.circleR || C.circle || null, // round you, turning left or right
    back: list.find((I) => I.stride < 0 && !I.once && !I.foot) || null, // walks backwards in front of you
    slideL: list.find((I) => far(I) > .12) || null, slideR: list.find((I) => far(I) < -.12) || null, // a real sidestep
    dig: list.filter((I) => still(I) && I.dig && !I.path && !I.low0 && !I.low1), // in a bin
    paths: list.some((I) => I.path),
    push: C.walk && C.walk.path ? C.walk : list.find((I) => I.path && I.stride > 0 && !I.once) || get('walk'), // walking with the cart
    wall: (list.find((I) => I.wall > 0 && I.low0) || { wall: 0 }).wall,
    shove: list.find((I) => I.shove && !I.stride && !I.low0 && I.path) || list.find((I) => I.shove && !I.stride && !I.low0) || null,
    sit: list.find((I) => I.once && sign(I) && !I.low0 && I.low1) || null, rise: list.find((I) => I.once && sign(I) && I.low0 && !I.low1) || null,
    gap: .95,
    sideL: C.sideL || null, sideR: C.sideR || null, tightL: C.squeezeL || null, tightR: C.squeezeR || null, turnL: C.turnL || null, turnR: C.turnR || null, step: C.backStep || null, thinL: C.walkSqueezeL || null, thinR: C.walkSqueezeR || null, // small steps
    leaps: list.filter((I) => /^jumpBackR?$/.test(I.name)), palm: C.handStop || null, glance: list.filter((I) => /^glanceBackR?$/.test(I.name)),
    lean: C.wallLean || null, handL: C.wallHand || null, handR: C.wallHandR || null, window: C.window || null,
    chill: C[{ looming: 'cold', twitch: 'idle2', cupper: 'sitCold' }[who]] || null, // what he does in a gust of wind
  };
  K.pushFast = C.hurry && C.hurry.path ? C.hurry : K.push; K.pushOff = C.leave && C.leave.path ? C.leave : K.push; K.along = C.follow && C.follow.path ? C.follow : null; K.alongR = C.followR && C.followR.path ? C.followR : null; // beside you, one hand on the cart
  if (!K.idle.length) K.idle.push(K.stand); if (!K.face.length) K.face.push(get('beg', 'stand'));
  K.movingR = C.followR && C.followR.stride > 0 && !C.followR.path ? [...C.followR.alts, ...K.moving.filter((I) => I.base !== 'follow' && !(I.tug && who === 'cupper'))] : K.moving; // her left hand holds your sleeve, never the one with the cup
  for (const I of list) { const e = C[look.clips[I.name].ends]; if (e && K.face.includes(e)) I.into = e; } // this gesture ends where that one begins
  if (K.push.path) K.gap = clamp(K.push.path[1], .6, 1.5); else if (who === 'cartman' && K.push.mean > .22) K.gap = clamp(K.push.mean + .04, .28, .75) + HANDLE; // his own hands decide how far ahead the cart rolls
  cards.set(look.clips, K); return K;
}
/** The speed a clip was drawn for. */
const pace = (I) => Math.abs(I.stride) / I.dur;
/** One take of this clip for a whole number that everybody shares. */
const takeOf = (I, n) => (I.alts.length > 1 ? I.alts[Math.floor(dice(n) * I.alts.length)] : I);

// ---------------------------------------------------------------------------------------------------------
// Clips on one body: at most two at a time, always eased, never a jump. Steps are read off the ground actually covered.

class Anim {
  constructor(card) { this.k = card; this.fv = 0; this.lv = 0; this.wv = 0; this.close = false; this.set(card.stand, 0, null, 0, 0); }
  set(A, a, B, b, m) { this.A = A; this.a = a; this.B = B; this.b = b; this.m = m; this.next = null; this.at = 0; this.gaitNext = false; this.quick = .3; this.fade = .3; this.fading = !!B; this.gaited = A.stride > 0 && !A.once; this.time = 0; }
  act(I, fade = .3, at = 0) { this.next = I; this.at = at; this.quick = fade; this.gaitNext = false; }
  gait(I) { if (this.next ? this.next === I : this.A === I && this.gaited) return; this.next = I; this.at = this.A.stride && this.A !== I ? this.a : this.k.who.length % 2 ? 0 : .5; this.quick = .28; this.gaitNext = true; }
  get done() { return !this.next && (this.A.once ? this.a >= .999 : this.time >= this.A.dur); }
  /** Is this clip, or another take of it, on (or on its way)? */
  playing(I) { const q = this.next || this.A; return q === I || q.base === I.base; }
  run(I, p, dt, metres, size) { return I.foot ? p + this.rate(I, size) * dt : I.stride && !I.once ? p + metres / (I.stride * size) : I.once ? Math.min(1, p + dt / I.dur) : p + dt / I.dur; }
  /** Loops per second of a clip with planted feet, so that they stay where they are put. */
  rate(I, size) { const v = I.slide ? this.lv / (I.slide * size) : I.turn ? this.wv / I.turn : this.fv / (I.stride * size); return clamp(v, 0, 3); }
  /** Little steps under somebody who stands and yet is moved: sideways, back, round, or a pace forward. */
  steps() {
    const K = this.k, f = this.fv, l = this.lv, af = Math.abs(f), al = Math.abs(l); if (this.A.low0 || this.A.low1) return null;
    if (al > .07 && al >= af) return (l > 0 ? (this.close && K.tightL) || K.sideL : (this.close && K.tightR) || K.sideR) || K.walk; if (af > .07) return (f < 0 && K.step) || K.walk; return Math.abs(this.wv) > .35 ? (this.wv > 0 ? K.turnL : K.turnR) : null;
  }
  /** v = metres per second forwards (negative = backwards), w = turning, lat = metres per second to his left. */
  step(dt, v, w, size, lat = 0) {
    const e = 1 - Math.exp(-dt * 9); this.fv += (v - this.fv) * e; this.lv += (lat - this.lv) * e; this.wv += (w - this.wv) * e;
    const steps = Math.abs(v) + Math.abs(w) * .11, metres = (v < -.02 ? v - Math.abs(w) * .11 : steps) * dt;
    this.a = this.run(this.A, this.a, dt, metres, size); if (this.B) this.b = this.run(this.B, this.b, dt, metres, size); this.time += dt;
    if (this.next) {
      if (!this.B || this.m < .06) this.begin(this.A, this.a); else if (this.m > .94) this.begin(this.B, this.b); // only ever drop the one nobody can see
      else if (this.fading) this.m = Math.max(0, this.m - dt / this.fade * 2.5); else this.m = clamp(this.m + (this.m > .5 ? 1 : -1) * dt * 7, 0, 1);
    } else if (this.fading) { this.m -= dt / this.fade; if (this.m <= 0) { this.m = 0; this.B = null; this.fading = false; } }
    else {
      const other = this.gaited ? this.k.stand : this.steps();
      if (this.B !== other) { if (this.B && this.m > .04) { this.m = Math.max(0, this.m - dt * 6); return; } this.B = other; this.b = 0; this.m = 0; } if (!other) return;
      const most = this.A.base === 'stand' || this.A.role === 'idle' ? .94 : .62, want = this.gaited ? 1 - smooth(steps / .46) : most * smooth(other.turn ? (Math.abs(this.wv) - .3) / .8 : Math.max(Math.abs(this.fv), Math.abs(this.lv)) / .32); this.m += clamp(want - this.m, -dt * 5, dt * 5);
    }
  }
  begin(old, phase) {
    const I = this.next; this.next = null; this.time = 0; this.gaited = this.gaitNext; this.fade = this.quick;
    if (this.gaited && old === this.k.stand) { this.A = I; this.a = this.at; this.B = old; this.b = phase; this.m = 1; this.fading = false; return; } // sets off as fast as the body does
    this.A = I; this.a = this.at; this.B = old; this.b = phase; this.m = 1; this.fading = true;
  }
  out(o) { o.clip = this.A.name; o.phase = this.a; if (this.B && this.m > .002) { o.clip2 = this.B.name; o.phase2 = this.b; o.mix = smooth(this.m); } else { o.clip2 = null; o.phase2 = 0; o.mix = 0; } }
}

// ---------------------------------------------------------------------------------------------------------
// THE GROUND. A grid that fills itself in as people need it, sight lines over it, and the way round things.

const CELL = .6, X0 = -66, Z0 = -238, NX = 220, NZ = 805, FREE = 1, SHUT = 2, ZEBRA = 3, BUSY_LANE = 4;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function laneGap(x, z) {
  let best = 1e9;
  for (const [, p, half] of LANES) for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1][0], az = p[i - 1][1], dx = p[i][0] - ax, dz = p[i][1] - az, k = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * k, z - az - dz * k) - half);
  }
  return best;
}
class Ground {
  constructor(collide) {
    const n = NX * NZ; this.col = collide; this.sw = typeof collide.sweep === 'function'; this.g = new Uint8Array(n); this.cost = new Float32Array(n); this.from = new Int32Array(n); this.seen = new Uint16Array(n); this.shut = new Uint16Array(n); this.run = 0;
    this.heap = new Int32Array(40000); this.key = new Float32Array(40000); this.hn = 0; this.chain = new Int32Array(3000); this.out = new Float32Array(160); this.p = { x: 0, z: 0 }; this.gx = 0; this.gz = 0;
    this.side = STREETS.flatMap((s) => footCrossings(s).map((x) => [x, s.z, s.road])); this.over = STREETS.flatMap((s) => crossZ(s));
  }
  /** 1 on a crosswalk over the avenue, 2 over a side street, 0 anywhere else on the road. */
  zebra(x, z) {
    if (x > AVE.x0 && x < AVE.x1) { for (const c of this.over) if (Math.abs(z - c) < 1.75) return 1; return 0; }
    for (const c of this.side) if (Math.abs(x - c[0]) < 1.9 && Math.abs(z - c[1]) < c[2] + .1) return 2; return 0;
  }
  probe(x, z) {
    if (x < X0 + CELL || z < Z0 + CELL || x > X0 + (NX - 1) * CELL || z > Z0 + (NZ - 1) * CELL || z < BOUNDS.zMin + 2 || z > BOUNDS.zMax - 2) return SHUT;
    if (isRoad(x, z)) return this.zebra(x, z) ? ZEBRA : SHUT; if (groundY(x, z) > CURB + .05) return SHUT;
    const p = this.p; p.x = x; p.z = z; this.col.resolve(p, .42); if (Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-3) return SHUT;
    return laneGap(x, z) < 0 ? BUSY_LANE : FREE;
  }
  cell(k) { return this.g[k] || (this.g[k] = this.probe(X0 + (k % NX + .5) * CELL, Z0 + (Math.floor(k / NX) + .5) * CELL)); }
  index(x, z) { const i = Math.floor((x - X0) / CELL), j = Math.floor((z - Z0) / CELL); return i < 0 || j < 0 || i >= NX || j >= NZ ? 0 : j * NX + i; } // cell 0 is always shut
  spare(x, z) { const c = this.cell(this.index(x, z)); return c === FREE || c === BUSY_LANE; }
  /** Straight way clear? The first and last half metre do not count: people stand close to things. */
  open(x0, z0, x1, z1, cross) {
    const dx = x1 - x0, dz = z1 - z0, d = Math.hypot(dx, dz), n = Math.ceil(d / .3);
    for (let i = 1; i < n; i++) { const s = d * i / n; if (s < .5 || d - s < .5) continue; const c = this.cell(this.index(x0 + dx * i / n, z0 + dz * i / n)); if (c === SHUT || (c === ZEBRA && !cross)) return false; }
    return !this.sw || d < .6 || this.col.sweep(x0, z0, x1, z1, .26) * d > d - .45; // the cells are coarse: a corner of a house is not
  }
  /** Nearest place to stand, within two metres: gx, gz. */
  snap(x, z) {
    if (this.spare(x, z)) { this.gx = x; this.gz = z; return true; }
    for (let r = 1; r <= 3; r++) { let best = 1e9; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const px = x + i * CELL, pz = z + j * CELL, d = i * i + j * j; if (d < best && this.spare(px, pz)) { best = d; this.gx = px; this.gz = pz; } } if (best < 1e9) return true; }
    return false;
  }
  push(k, v) { if (this.hn >= 39990) return; let i = this.hn++; while (i > 0) { const q = (i - 1) >> 1; if (this.key[q] <= v) break; this.heap[i] = this.heap[q]; this.key[i] = this.key[q]; i = q; } this.heap[i] = k; this.key[i] = v; }
  pop() {
    const top = this.heap[0], n = --this.hn, k = this.heap[n], v = this.key[n]; let i = 0;
    for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && this.key[c + 1] < this.key[c]) c++; if (this.key[c] >= v) break; this.heap[i] = this.heap[c]; this.key[i] = this.key[c]; i = c; }
    this.heap[i] = k; this.key[i] = v; return top;
  }
  /** Way round everything. Corner points go to `out` as x, z, x, z...; returns how many, 0 = no way. */
  plan(x0, z0, x1, z1, cross, tries = 9000, only = false) {
    if (!this.snap(x0, z0)) return 0; const s = this.index(this.gx, this.gz); if (!this.snap(x1, z1)) return 0; const ex = this.gx, ez = this.gz, e = this.index(ex, ez), ei = e % NX, ej = Math.floor(e / NX);
    if (++this.run > 65000) { this.run = 1; this.seen.fill(0); this.shut.fill(0); } const run = this.run; this.hn = 0; this.cost[s] = 0; this.seen[s] = run; this.from[s] = s; this.push(s, 0);
    while (this.hn && tries-- > 0) {
      const k = this.pop(); if (this.shut[k] === run) continue; this.shut[k] = run; if (k === e) break;
      for (let d = 0; d < 8; d++) {
        const i = STEPS[d][0], j = STEPS[d][1], q = k + j * NX + i, c = this.cell(q); if (c === SHUT || (c === ZEBRA && !cross) || this.shut[q] === run) continue;
        if (d > 3 && (this.cell(k + i) === SHUT || this.cell(k + j * NX) === SHUT)) continue;
        const g = this.cost[k] + (d > 3 ? 1.414 : 1) * (c === FREE ? 1 : c === ZEBRA ? 1.5 : 1.2); if (this.seen[q] === run && g >= this.cost[q]) continue;
        this.seen[q] = run; this.cost[q] = g; this.from[q] = k; const a = Math.abs(q % NX - ei), b = Math.abs(Math.floor(q / NX) - ej); this.push(q, g + Math.max(a, b) + .414 * Math.min(a, b));
      }
    }
    if (this.shut[e] !== run) return 0; if (only) return 1; // there is a way: that was the question
    let n = 0; for (let k = e; n < 2999; k = this.from[k]) { this.chain[n++] = k; if (k === s) break; } // from the end back to the start
    const X = (i) => (i === 0 ? ex : X0 + (this.chain[i] % NX + .5) * CELL), Z = (i) => (i === 0 ? ez : Z0 + (Math.floor(this.chain[i] / NX) + .5) * CELL);
    let px = x0, pz = z0, i = n - 1, m = 0;
    while (i > 0 && m < 79) { let j = i - 1; while (j > 0 && this.open(px, pz, X(j - 1), Z(j - 1), cross)) j--; px = X(j); pz = Z(j); this.out[m * 2] = px; this.out[m * 2 + 1] = pz; m++; i = j; }
    if (!m) { this.out[0] = ex; this.out[1] = ez; m = 1; } return m;
  }
  /** May he step onto this bit of road now and still get across? */
  light(t, x, z, v) {
    const k = this.zebra(x, z), c = ((t % CYCLE) + CYCLE) % CYCLE; if (!k) return false; if (k === 1) return c >= WALK[0] + .3 && c + (AVE.x1 - AVE.x0 + .6) / v < WALK[1] + .5;
    for (const q of this.side) if (Math.abs(z - q[1]) < q[2] + .5 && Math.abs(x - q[0]) < 2.4) return c >= AVE_GO[0] && c + (q[2] * 2 + .4) / v < AVE_GO[1] + 3; return false;
  }
}

// ---------------------------------------------------------------------------------------------------------
// PLACES TO BE. Piers and shop windows away from the doors, bins, heaps of rubbish, street corners, plaza tables.

// The shopfronts along the square as west.js and east.js build them: [building, wall, from, to, bay or pier width, pattern].
const FRONT_W = [['ts3', 2.6, 56, 5.6, 'wwdww'], ['paramount', 0, 23, 5.7, 'wdww'], ['paramount', 39, 62, 5.7, 'wwdw'], ['astor', 0, 62, 6.2, 'wdwwdwwdww'], ['marriott', 0, 63.7, 6.4, 'wwdwwddwwd'], ['w46a', 0, 20.6, 5.1, 'wdww'], ['w46b', 0, 21.6, 5.4, 'wdww'], ['w46c', 0, 21.6, 5.2, 'wwdw'], ['ms1585', 0, 63.9, 6.2, 'wwdwwddwwd']];
const FRONT_E = [['b1500', 1.3, '|vvd|vgv|l|gvg|dVv|'], ['bowtie', 1.7, '|vvv|vglgv|vvv|'], ['b1540', 1.4, '|dvv|vgv|l|vVv|gd|'], ['miller', 1.1, '|vdv|vv|'], ['palace', 1.2, '|vvv|lll|dvv|'], ['e47', 1.25, '|vdv|vvv|l|vv|gdv|']];
const BIN_Z = [[-7.8, [-215.7, -176, -145, -93.6, -61, -13.2, 15, 63, 122, 143.6, 175, 218.8]], [6.72, [-223.1, -142, -58.1, -13, 22, 67, 101, 147, 186, 222.4]]];
const HEAP_Z = [[-7.6, [-182, -129.5, 58, 112.6]], [6.6, [-123.8, 41, 94.6, 120]]];
const LIKES = { looming: ['corner', 'wall', 'bin'], twitch: ['corner', 'table', 'wall'], cartman: ['bin', 'heap'], cupper: ['wall'], shadow: ['table', 'wall', 'corner'] };

function places(ground, still) {
  const out = [], p = { x: 0, z: 0 };
  const put = (type, x, z, yaw) => {
    if (Math.abs(z) > 226 || Math.abs(x) > 60 || isRoad(x, z) || groundY(x, z) > CURB + .05) return; p.x = x; p.z = z; ground.col.resolve(p, .30); if (Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-3) return;
    if (SUBWAYS.some((s) => Math.abs(x - s.x) < STAIR_HALF + 1.2 && z > s.z0 - 2 && z < s.z1 + 2) || still.some((q) => Math.hypot(q[0] - x, q[1] - z) < 1.7)) return;
    if (type === 'wall' && laneGap(x, z) < .25) return; if (STREETS.some((s) => crossZ(s).some((c) => Math.abs(z - c) < 1.6))) return;
    if (ground.snap(x, z)) out.push({ type, x, z, yaw });
  };
  const along = (id, w, u) => { const P = BUILDINGS[id].poly, a = P[w], b = P[(w + 1) % P.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l; put('wall', a[0] + dx / l * u + nx * .52, a[1] + dz / l * u + nz * .52, Math.atan2(nx, nz)); };
  for (const [id, u0, u1, bay, pat] of FRONT_W) { const n = Math.round((u1 - u0) / bay), w = (u1 - u0) / n; for (let i = 0; i < n; i++) if (pat[i % pat.length] === 'w') along(id, 1, u0 + (i + .5) * w); }
  for (const [id, pier, pat] of FRONT_E) { // same sums as shop() in east.js
    const P = BUILDINGS[id].poly, len = Math.hypot(P[0][0] - P[3][0], P[0][1] - P[3][1]), fix = { d: 2.5, l: 4.8, s: 3.2 }, flex = { v: 1, V: 1.6, g: 1, w: .7 }; let F = 0, X = 0, prev = '|';
    for (const k of pat) { if (k !== '|' && prev !== '|') F += .22; if (k === '|') F += pier; else if (fix[k]) F += fix[k]; else X += flex[k]; prev = k; }
    const unit = (len - F) / Math.max(X, .01); let u = 0; prev = '|'; for (let i = 0; i < pat.length; i++) { const k = pat[i]; if (k !== '|' && prev !== '|') u += .22; const w = k === '|' ? pier : fix[k] || flex[k] * unit; if (flex[k] && !fix[pat[i - 1]] && !fix[pat[i + 1]]) along(id, 3, u + w / 2); u += w; prev = k; }
  }
  const real = (x, z) => FURNITURE.some((f) => Math.abs(f.x - x) < .2 && Math.abs(f.z - z) < .2);
  for (const [x, zs] of BIN_Z) for (const z of zs) if (real(x, z)) put('bin', x < 0 ? x - .75 : x + .75, z, x < 0 ? H : -H); // facing it, close enough to reach in
  for (const [x, zs] of HEAP_Z) for (const z of zs) put('heap', x < 0 ? x - .92 : x + .92, z, x < 0 ? H : -H);
  for (const s of STREETS) for (const e of [-1, 1]) for (const w of [-1, 1]) put('corner', w < 0 ? -8.8 : 7.9, s.z + e * (s.half + 2.6), w * H + e * w * -.5);
  FURNITURE.forEach((f, i) => { if (f.r === 1.05 || f.r === .7) { const a = i * 2.4; for (let k = 0; k < 6; k++) { const n = out.length, q = a + k * 1.05; put('table', f.x + Math.sin(q) * (f.r + .55), f.z + Math.cos(q) * (f.r + .55), q); if (out.length > n) break; } } });
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// HOME LIFE. Rest, stroll, rest: a closed loop in time, the same on every computer.

const ACC = 1.1, BLEND = .45;
class Home {
  constructor(card, spots, ground, size, rnd, pack = false) {
    this.k = card; this.size = size; this.pack = pack; this.cart = card.who === 'cartman'; const W = this.cart ? card.push : card.walk, n = spots.length, brisk = .92 + rnd() * .12; this.legs = []; this.dist = .52; let t = 0;
    if (card.wall && card.down.length) { this.dist = clamp(card.wall, .36, .9); const w = this.dist - .52; spots = spots.map((s) => (s.type === 'wall' ? { ...s, x: s.x + Math.sin(s.yaw) * w, z: s.z + Math.cos(s.yaw) * w } : s)); } // back against it
    for (let i = 0; i < n; i++) {
      const s = spots[i], g = { x: s.x, z: s.z, nx: Math.sin(s.yaw), nz: Math.cos(s.yaw), yaw: s.yaw + (card.who !== 'cartman' && s.type === 'bin' ? PI : 0) + (rnd() - .5) * (s.type === 'wall' ? .04 : .3), phi: null, t0: t, W: 0, list: [], path: null, t1: 0, Tm: 0, t2: 0, s0: 0, I: W, V: 1 };
      const alts = !this.cart && card.who !== 'cupper' && rnd() < .16 ? card.hurry.alts : W.alts; g.I = alts[Math.floor(rnd() * alts.length)]; if (!(g.I.stride > 0)) g.I = W; g.V = pace(g.I) * size * brisk; // another walk for every way
      this.pastime(g, s, rnd); t += g.W; this.legs.push(g);
      if (n > 1) { const q = spots[(i + 1) % n], m = ground.plan(s.x, s.z, q.x, q.z, false, 14000); if (m) { g.path = trail(s.x, s.z, q.x, q.z, ground.out, m, ground.col, this.cart ? .52 : .36); if (g.path) g.Tm = g.path.D / g.V + g.V / ACC; } }
    }
    const L = this.legs; if (L.some((g) => !g.path) && n > 1) { L.length = 1; L[0].path = null; t = L[0].W; }
    L.forEach((g, i) => { // where the cart is left standing: ahead of him as he arrives, or a little aside when that is no place for it
      const from = L[(i + L.length - 1) % L.length], came = from.path ? from.path.A[from.path.N] : g.yaw + H; g.phi = came; if (!this.cart) return;
      for (const o of [0, .4, -.4, .8, -.8, 1.3, -1.3, 1.8, -1.8, PI]) { const x = g.x + Math.sin(came + o) * card.gap, z = g.z + Math.cos(came + o) * card.gap; if (ground.spare(x, z) && (!ground.col.clearBox || ground.col.clearBox(x, z, .60, .94, came + o, .02))) { g.phi = came + o; break; } }
    });
    if (L[0].path) { t = 0; L.forEach((g, i) => { const q = L[(i + 1) % L.length], A = g.path.A, turn = (a, b) => .3 + Math.abs(wrap(b - a)) * .60; g.t0 = t; g.t1 = this.cart ? turn(g.yaw, g.phi) + turn(g.phi, A[0]) : turn(g.yaw, A[0]); g.t2 = this.cart ? turn(A[g.path.N], q.phi) + turn(q.phi, q.yaw) : turn(A[g.path.N], q.yaw); q.s0 = g.t1 + g.Tm + g.t2; t += g.W + q.s0; }); }
    this.P = t; this.rate = Math.max(1, Math.round(DAY / t)) * t / DAY; this.off = rnd() * t;
  }
  /** Whole clips in a row, never the same twice running. Those who sit, sit down first and get up last. At a wall some lean on it, hold on to it, or look into the window;
   *  the turns in between have entries of their own, on planted feet. He always ends as he began: at g.yaw, on his spot. */
  pastime(g, s, rnd) {
    const K = this.k, low = K.down.length > 0 && K.who === 'cupper', pool = low ? K.down : this.cart && K.dig.length ? [...K.dig, ...K.dig, ...K.idle] : K.idle, W = low ? 60 + rnd() * 60 : 26 + rnd() * 40; let t = 0, last = null, yaw = g.yaw, off = 0;
    const face = (to, out) => {
      const d = wrap(to - yaw), e = out - off; if (Math.abs(d) < .08 && Math.abs(e) < .02) return; const round = Math.abs(d) > .25, I = (round ? (d > 0 ? K.turnL : K.turnR) : e * Math.cos(yaw - s.yaw) < 0 ? K.step : null) || K.walk;
      const D = Math.max(.7, .35 + Math.abs(d) * .60), span = I.turn ? Math.abs(d / I.turn) : I.stride && !round ? Math.abs(e / I.stride) : D * .7; g.list.push({ I, t, d: D, n: span, move: true, yaw, turn: d, off, to: out, pin: false }); t += D; yaw += d; off = out; last = null;
    };
    const add = (I, n = 1) => { g.list.push({ I, t, d: I.dur * n, n, move: false, yaw, turn: 0, off, to: off, pin: I.low0 || I.low1 || I.dig || I === K.lean || I === K.handL || I === K.handR }); t += I.dur * n; last = I; };
    const atWall = () => {
      const ways = []; if (K.lean && !this.pack) ways.push(K.lean, K.lean); if (K.handL) ways.push(K.handL); if (K.handR) ways.push(K.handR); if (K.window) ways.push(K.window); if (!ways.length) return;
      const I = ways[Math.floor(rnd() * ways.length)]; face(s.yaw + (I === K.handL ? H : I === K.handR ? -H : I === K.window ? PI : 0), I.wall - this.dist); add(I, Math.max(1, Math.round((8 + rnd() * 12) / I.dur))); face(g.yaw, 0);
    };
    const wall = s.type === 'wall' && !this.cart; if (low && wall && rnd() < .5) { const I = K.idle[Math.floor(rnd() * K.idle.length)]; add(I, I.once ? 1 : Math.max(1, Math.round(5 / I.dur))); atWall(); }
    if (low && K.sit) add(K.sit); const t0 = t;
    while (t - t0 < W) {
      if (wall && !low && last && rnd() < .34) atWall(); let I = pool[Math.floor(rnd() * pool.length)]; if (I === last && pool.length > 1) I = pool[(pool.indexOf(I) + 1) % pool.length]; if (I === last && pool.length > 2) I = pool[(pool.indexOf(I) + 2) % pool.length];
      add(I, I.once ? 1 : Math.max(1, Math.round((4 + rnd() * 5) / I.dur)));
    }
    if (low && K.rise) add(K.rise); g.W = t;
  }
  clock(t) { this.now = t; const P = this.P, u = (t * this.rate + this.off) % P; return u < 0 ? u + P : u; }
  resting(g, u, o) {
    const L = g.list, stand = this.k.stand; let i = L.length - 1; while (i > 0 && L[i].t > u) i--; const e = L[i], v = u - e.t, left = e.d - v, next = i < L.length - 1 ? L[i + 1] : null; let off = e.off, yaw = e.yaw; o.pin = e.pin;
    if (e.move) { const q = smooth(v / e.d); off = lerp(e.off, e.to, q); yaw = e.yaw + e.turn * q; o.clip = e.I.name; o.phase = e.n * q; o.clip2 = stand.name; o.phase2 = v / stand.dur; o.mix = 1 - smooth(Math.min(v, left) / .22); }
    else {
      o.clip = e.I.name; o.phase = e.I.once ? Math.min(1, v / e.d) : v / e.d * e.n; const before = i > 0 ? L[i - 1] : this.legs.length > 1 ? null : L[L.length - 1], was = before && !before.move ? before : null, P = was ? was.I : stand, f = P.low1 !== e.I.low0 || P.fix || e.I.fix ? .9 : BLEND;
      if (v < f && (P !== e.I || !was)) { o.clip2 = P.name; o.phase2 = was ? (was.I.once ? 1 : was.n + v / was.I.dur) : ((before ? before.d : g.s0) + v) / stand.dur; o.mix = 1 - smooth(v / f); }
      const q = e.I.low1 || e.I.fix ? .9 : BLEND; if ((next ? next.move : g.path) && left < q) { o.clip2 = stand.name; o.phase2 = 0; o.mix = 1 - smooth(left / q); } // stands for a moment before he turns or goes
      const c = this.k.chill, edge = Math.min(v, left) - 1; if (c && edge > 0 && AIR.gust && !e.I.once && !e.I.fix && !e.I.dig && c !== e.I && c.base !== e.I.base && c.low0 === e.I.low0) { const m = smooth((AIR.gust(g.x, g.z, this.now) - .55) / .3) * smooth(edge / .6) * .9; if (m > .01) { o.clip2 = c.name; o.phase2 = c.once ? this.now / c.dur % 1 : this.now / c.dur; o.mix = m; } } // the wind finds the gap
    }
    o.x = g.x + g.nx * off; o.z = g.z + g.nz * off; o.yaw = yaw; if (this.cart) this.park(g, o);
  }
  park(g, o) { const d = this.k.gap; o.cx = g.x + Math.sin(g.phi) * d; o.cz = g.z + Math.cos(g.phi) * d; o.cyaw = g.phi; }
  lead(o) { const d = this.k.gap; o.cx = o.x + Math.sin(o.yaw) * d; o.cz = o.z + Math.cos(o.yaw) * d; o.cyaw = o.yaw; }
  /** Turning on the spot with small steps, the feet planted as long as his hands are free; the part with the cart in hand swings the cart round with him. sp = how long ago he rested, for the breathing. */
  turning(o, u, T, a, via, b, g, cartFirst, sp, I) {
    const k = this.k, x = clamp(u / T, 0, 1); let from = a, to = b, q = x, D = T, held = false;
    if (this.cart) { const h = clamp((.3 + Math.abs(wrap(via - a)) * .60) / T, .01, .99), one = x < h; q = one ? x / h : (x - h) / (1 - h); D = (one ? h : 1 - h) * T; from = one ? a : via; to = one ? via : b; held = one === cartFirst; }
    const d = wrap(to - from), s = smooth(q), S = held ? null : d > 0 ? k.turnL : k.turnR; o.yaw = from + d * s; if (this.cart) { if (held) this.lead(o); else this.park(g, o); } o.pin = held;
    o.clip2 = k.stand.name; o.phase2 = (sp + u) / k.stand.dur; if (S) { o.clip = S.name; o.phase = Math.abs(d * s / S.turn); o.mix = 1 - smooth(Math.min(q, 1 - q) * D / .20); } else { o.clip = I.name; o.phase = u * .35; o.mix = 1 - .42 * Math.sin(PI * q); }
  }
  at(t, o) {
    const L = this.legs; let u = this.clock(t), i = L.length - 1; while (i > 0 && L[i].t0 > u) i--; const g = L[i]; u -= g.t0; o.clip2 = null; o.phase2 = 0; o.mix = 0; o.lean = 0; o.leg = i; o.rest = u < g.W || !g.path; o.low = false; o.pin = false;
    if (o.rest) return this.resting(g, Math.min(u, g.W - 1e-4), o);
    u -= g.W; const p = g.path, q = L[(i + 1) % L.length], k = this.k;
    if (u < g.t1) { o.x = g.x; o.z = g.z; return this.turning(o, u, g.t1, g.yaw, g.phi, p.A[0], g, false, 0, g.I); }
    u -= g.t1; if (u >= g.Tm) { o.x = q.x; o.z = q.z; return this.turning(o, u - g.Tm, g.t2, p.A[p.N], q.phi, q.yaw, q, true, g.t1 + g.Tm, g.I); }
    const V = g.V, ta = V / ACC, left = g.Tm - u; let s, v; if (u < ta) { s = .5 * ACC * u * u; v = ACC * u; } else if (left > ta) { s = V * (u - ta / 2); v = V; } else { s = p.D - .5 * ACC * left * left; v = ACC * left; }
    const f = clamp(s / p.h, 0, p.N - 1e-4), j = Math.floor(f), m = f - j; o.x = lerp(p.X[j], p.X[j + 1], m); o.z = lerp(p.Z[j], p.Z[j + 1], m); o.yaw = lerp(p.A[j], p.A[j + 1], m); if (this.cart) { this.lead(o); o.pin = true; } // both hands on the bar
    o.clip = g.I.name; o.phase = s / ((g.I.stride || 1.3) * this.size); const still = 1 - smooth(v / .46); if (still > .002) { o.clip2 = k.stand.name; o.phase2 = (g.t1 + u) / k.stand.dur; o.mix = still; }
  }
  /** Which resting place can he reach in time to simply be there? Index into legs. */
  meet(t, x, z, v) { let best = 0, score = 1e9; const u = this.clock(t); this.legs.forEach((g, i) => { const eta = Math.hypot(g.x - x, g.z - z) / v + 1.5, rel = (((u + eta - g.t0) % this.P) + this.P) % this.P, wait = rel < g.W - 4 || !g.path ? 0 : this.P - rel, s = eta + wait; if (s < score) { score = s; best = i; } }); return best; }
}
/** Corner points to an even, rounded trail with headings. The rounding is a rubber band round real walls: every point is kept `room` metres clear of them. null = no clean way. */
function trail(x0, z0, x1, z1, pts, m, col, room) {
  let X = [x0], Z = [z0]; const go = (x, z) => { const ax = X[X.length - 1], az = Z[Z.length - 1], d = Math.hypot(x - ax, z - az), n = Math.max(1, Math.round(d / .25)); if (d > .01) for (let i = 1; i <= n; i++) { X.push(ax + (x - ax) * i / n); Z.push(az + (z - az) * i / n); } };
  for (let i = 0; i < m - 1; i++) go(pts[i * 2], pts[i * 2 + 1]); go(x1, z1);
  const q = { x: 0, z: 0 }, E = X.length - 1;
  for (let k = 0; k < 20; k++) {
    const A = X.slice(), B = Z.slice(), wide = k < 18 ? room : Math.min(room, .34);
    for (let i = 1; i < E; i++) { q.x = (A[i - 1] + 2 * A[i] + A[i + 1]) / 4; q.z = (B[i - 1] + 2 * B[i] + B[i + 1]) / 4; col.resolve(q, Math.min(wide, .30 + .25 * Math.min(i, E - i) * .5)); if (isRoad(q.x, q.z)) continue; X[i] = q.x; Z[i] = q.z; }
  }
  if (col.sweep) for (let i = 2; i < E - 1; i++) if (col.sweep(X[i - 1], Z[i - 1], X[i], Z[i], .22) < 1) return null;
  const cum = [0]; for (let i = 1; i < X.length; i++) cum.push(cum[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]));
  const D = cum[cum.length - 1], N = Math.max(4, Math.ceil(D / .25)), h = D / N, o = { D, N, h, X: new Float32Array(N + 1), Z: new Float32Array(N + 1), A: new Float32Array(N + 1) }; let j = 0;
  for (let i = 0; i <= N; i++) { const s = Math.min(D, i * h); while (j < cum.length - 2 && cum[j + 1] < s) j++; const k = clamp((s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]), 0, 1); o.X[i] = lerp(X[j], X[j + 1], k); o.Z[i] = lerp(Z[j], Z[j + 1], k); }
  for (let i = 0; i <= N; i++) { const a = Math.max(0, i - 2), b = Math.min(N, i + 2), w = Math.atan2(o.X[b] - o.X[a], o.Z[b] - o.Z[a]); o.A[i] = i ? o.A[i - 1] + wrap(w - o.A[i - 1]) : w; }
  return o;
}

// ---------------------------------------------------------------------------------------------------------
// THE CART. A supermarket trolley carrying a whole household. +z = the way it rolls, handle at the back.

function buildCart(kind) {
  const b = new Builder(), q = rng(kind * 31 + 5), WIRE = mix(PAL.steel, PAL.slate, .25), wire = (a, c, r = .0055, n = 4) => b.tube([a, c], r, n, { capStart: false, capEnd: false });
  const P = (f, u, v) => [lerp(.205, .272, f) * u, .53 + f * .43 + (v > 0 ? .05 * (1 - f) : 0), v > 0 ? lerp(.335, .45, f) * v : lerp(.33, .41, f) * v]; // f = height, u and v = corners
  const mid = (f, u, v) => { const a = P(f, u, 1), c = P(f, u, -1), k = (v + 1) / 2; return [a[0], lerp(c[1], a[1], k), lerp(c[2], a[2], k)]; };
  // Chassis, lower rack and castors.
  b.paint(WIRE, { gloss: .4, k: .92 });
  for (const s of [-1, 1]) {
    b.tube([[s * .25, .96, -.41], [s * .25, .60, -.40], [s * .245, .17, -.36], [s * .24, .13, -.28], [s * .16, .135, .36], [s * .16, .19, .42], [s * .195, .56, .33]], .0125, 7);
    b.tube([[s * .272, .955, -.40], [s * .272, 1.0, -.45], [s * .268, 1.02, -HANDLE]], .012, 6);
  }
  for (const z of [-.28, -.10, .08, .26]) { const w = lerp(.24, .165, (z + .28) / .64); wire([-w, .135, z], [w, .135, z], .007); }
  for (const [x, z] of [[-.235, -.33], [.235, -.33], [-.155, .36], [.155, .36]]) {
    b.paint(PAL.steel, { gloss: .35, k: .7 }); b.box({ w: .034, h: .075, d: .05, x, y: .062, z, ch: .008 });
    b.paint(PAL.ink, { gloss: .12 }); b.at({ x, y: .055, z: z - .02, rz: H }, () => b.cyl({ r: .055, h: .026, y: -.013, seg: 14, ch: .006 })); b.paint(PAL.granite); b.at({ x, y: .055, z: z - .02, rz: H }, () => b.cyl({ r: .025, h: .032, y: -.016, seg: 8 }));
  }
  b.paint(mix(PAL.red, PAL.oxblood, .35), { gloss: .18 }); b.at({ y: 1.02, z: -HANDLE, rz: H }, () => b.cyl({ r: .0175, h: .47, y: -.235, seg: 10, ch: .005 })); // worn plastic grip
  // Basket.
  b.paint(WIRE, { gloss: .45 });
  for (const f of [0, .34, .67, 1]) { const r = f === 1 ? .0095 : .006, c = [P(f, -1, -1), P(f, 1, -1), P(f, 1, 1), P(f, -1, 1)]; for (let i = 0; i < 4; i++) wire(c[i], c[(i + 1) % 4], r, f === 1 ? 6 : 4); }
  for (const u of [-1, 1]) for (let i = 0; i <= 11; i++) { const v = -1 + 2 * i / 11; wire(mid(0, u, v), mid(1, u, v), .0036, 3); }
  for (let i = 1; i < 7; i++) { const u = -1 + 2 * i / 7; wire(P(0, u, 1), P(1, u, 1), .0036, 3); wire(P(0, u, -1), P(1, u, -1), .0036, 3); wire(P(0, u, -1), P(0, u, 1), .0045, 3); }
  // The load, from heavy at the bottom to light on top. Everything leans on something.
  const sack = (r, hex, gloss, tall = 1) => { // slumped belly, gathered neck, ears above the knot
    const e = q() * 6; b.paint(hex, { gloss }); b.loft([[.60, 0], [.94, .13], [1.04, .40], [.88, .72], [.46, .98], [.13, 1.10], [.25, 1.26], [.16, 1.32]].map(([w, y], i) => ring({ y: y * r * tall, rx: w * r, rz: w * r * .94, n: 12 }).map(([x, yy, z], j) => { const k = i < 5 ? .95 + .055 * Math.sin(j * 1.57 + e + i * .7) + q() * .035 : .85 + (j % 2) * .3; return [x * k, yy, z * k]; })));
  };
  const box = (w, h, d, hex, o) => b.at(o, () => { b.paint(hex); b.box({ w, h, d, ch: .012 }); b.paint(hex, { k: .82 }); b.box({ w: w + .003, h: .012, d: d + .003, y: h * .72 }); });
  const roll = (x, y, z, ry, l, r, a, c) => b.at({ x, y, z, ry, rz: H }, () => { // rolled bedding, spiral ends, two straps
    b.paint(a); b.loft([[.80, -l / 2], [.97, -l / 2 + .02], [1, -l * .2], [.95, 0], [1.01, l * .22], [.97, l / 2 - .02], [.80, l / 2]].map(([k, yy]) => ring({ y: yy, rx: r * k, rz: r * k * .9, n: 14 })));
    b.paint(c); for (const s of [-1, 1]) { b.lathe([[r * .99, s * l * .25 - .016], [r * 1.035, s * l * .25 - .011], [r * 1.035, s * l * .25 + .011], [r * .99, s * l * .25 + .016]], 14); b.tube(Array.from({ length: 12 }, (_, i) => { const g = i * .95, k = r * (.12 + .058 * i); return [Math.cos(g) * k, s * (l / 2 + .003), Math.sin(g) * k * .9]; }), .006, 4); }
  });
  const flat = (x, y, z, ry, rx, n, w, h) => b.at({ x, y, z, ry, rx }, () => { for (let i = 0; i < n; i++) { b.paint(i % 2 ? PAL.camel : PAL.sand, { k: 1.04 - i * .05 }); b.box({ w: w - (i * 7 % 3) * .035, h: h - (i * 5 % 3) * .03, d: .016, x: (i % 3 - 1) * .012, z: i * .019, ch: .003 }); } b.paint(PAL.bone); b.box({ w: .016, h: h + .01, d: n * .019 + .012, x: w * .2, z: (n - 1) * .0095, y: -.005 }); });
  const cloth = (pts, w, hex) => { b.paint(hex); b.loft(pts.map(([x, y, z], i) => { const k = 1 + .12 * Math.sin(i * 1.9), o = []; for (let j = 0; j < 9; j++) { const u = j / 8 - .5; o.push([x + .012 * Math.sin(j * 1.7 + i), y + .010 * Math.cos(j * 2.1 + i * .6), z + u * w * k]); } for (let j = 8; j >= 0; j--) { const u = j / 8 - .5; o.push([x + .010 + .012 * Math.sin(j * 1.7 + i), y + .010 + .010 * Math.cos(j * 2.1 + i * .6), z + u * w * k]); } return o; })); };
  if (kind === 0) {
    b.at({ x: -.05, y: .57, z: .14, ry: .3 }, () => sack(.225, PAL.ink, .34)); b.at({ x: .05, y: .60, z: -.17, ry: 1.4 }, () => sack(.215, mix(PAL.ink, PAL.navy, .4), .30));
    b.at({ x: .02, y: .90, z: .24, ry: 2.2, rx: .20 }, () => sack(.205, mix(PAL.bone, PAL.steel, .35), .22, 1.05)); // empties in a pale sack
    b.at({ x: -.03, y: .93, z: -.13, ry: .7, rz: -.12 }, () => sack(.225, PAL.ink, .36, .95));
    roll(.02, 1.27, .03, .12, .56, .105, mix(PAL.denim, PAL.slate, .3), PAL.umber); flat(-.315, .60, .05, H, -.10, 5, .62, .56);
    b.at({ x: .33, y: .52, z: -.16, rz: -.06 }, () => sack(.135, mix(PAL.red, PAL.oxblood, .45), .16, 1.25)); b.at({ x: .335, y: .50, z: .16, ry: .9, rz: -.05 }, () => sack(.12, mix(PAL.bottle, PAL.copper, .25), .16, 1.3)); // carrier bags on the side
    b.paint(PAL.umber); b.tube([[.16, .60, .30], [.20, 1.10, .30], [.23, 1.62, .27]], .013, 6); b.paint(mix(PAL.oxblood, PAL.umber, .3)); b.tube([[.196, 1.05, .30], [.212, 1.28, .29], [.226, 1.50, .275], [.231, 1.58, .27]], (t) => .036 * (1 - t * .75) + .004, 9); b.paint(PAL.umber); b.tube([[.231, 1.62, .27], [.235, 1.69, .265], [.205, 1.715, .27], [.185, 1.685, .275]], .012, 6); // a furled umbrella
    cloth([[.275, .985, -.02], [.300, .95, -.02], [.306, .84, -.03], [.302, .74, -.02], [.31, .66, -.03]], .30, mix(PAL.ochre, PAL.sand, .5));
  } else {
    box(.40, .30, .32, PAL.camel, { x: -.01, y: .575, z: .16, ry: .06 }); b.at({ x: 0, y: .59, z: -.18, ry: .8 }, () => sack(.215, PAL.ink, .34)); box(.34, .24, .28, PAL.sand, { x: .02, y: .885, z: .19, ry: -.16, rz: .05 });
    b.at({ x: -.06, y: .92, z: -.16, ry: 2.6, rz: .10 }, () => sack(.225, mix(PAL.slate, PAL.ink, .5), .30, 1.05)); b.at({ x: .06, y: 1.10, z: .17, ry: 1.1, rz: -.10 }, () => sack(.185, mix(PAL.bone, PAL.camel, .25), .18));
    roll(-.02, 1.30, -.12, -.2, .50, .095, mix(PAL.bottle, PAL.slate, .35), PAL.camel); flat(.318, .58, .02, -H, -.10, 4, .58, .62);
    b.at({ x: -.335, y: .50, z: -.12, rz: .06 }, () => sack(.14, mix(PAL.denim, PAL.steel, .3), .16, 1.25)); b.at({ x: -.33, y: .53, z: .18, ry: .5, rz: .05 }, () => sack(.115, mix(PAL.cab, PAL.ochre, .5), .16, 1.3));
    b.paint(PAL.sand, { k: .85 }); b.tube([[-.17, .62, -.30], [-.20, 1.15, -.28], [-.24, 1.72, -.22]], .0125, 6); b.paint(mix(PAL.ochre, PAL.camel, .4)); b.at({ x: -.24, y: 1.70, z: -.22, rz: .10, rx: .1 }, () => b.loft([[.030, .022, 0], [.050, .030, .05], [.088, .036, .15], [.110, .034, .25], [.112, .030, .28]].map(([rx, rz, y], i) => ring({ y, rx, rz, n: 12 }).map((p, j) => [p[0], p[1] + (i > 3 ? (j % 3) * .008 : 0), p[2]])))); // a broom, bristles up
    cloth([[-.275, .985, .10], [-.300, .95, .10], [-.306, .85, .11], [-.302, .76, .10]], .26, mix(PAL.red, PAL.sand, .45));
  }
  b.at({ y: .145, z: -.03, x: .01 }, () => { b.paint(mix(PAL.umber, PAL.slate, .4)); b.loft([[.17, .20, 0], [.20, .235, .03], [.205, .24, .13], [.185, .21, .20], [.10, .12, .23]].map(([rx, rz, y]) => ring({ y, rx, rz, n: 14, pow: 3 }))); }); // a duffel on the rack below
  return b.geometry();
}

/** The cart drawn with the man, when strays-b.js brings one; otherwise the one above. */
function cartModel(kind) {
  const C = FILE_B.CART, s = Array.isArray(C) ? C[kind % C.length] : C, r = s && typeof s.build === 'function' ? s.build(0) : typeof s === 'function' ? s(0) : null, g = r && (typeof r.geometry === 'function' ? r.geometry() : r.geometry || r);
  return g && g.isBufferGeometry ? g : buildCart(kind);
}

// ---------------------------------------------------------------------------------------------------------
// ONE STRAY

const BASE = 0, MINE = 1, THEIRS = 2, ORPHAN = 3;
const NOTICE = 1, COME = 2, ASK = 3, BLOCK = 4, TAIL = 5, CIRCLE = 6, POP = 7, MIRROR = 8, CROSS = 9, SHOVE = 10, FETCH = 11, LEAD = 12, SAY = 13, LEAVE = 14, WATCH = 15, BACK = 16, GUN = 17, COWER = 18, FLEE = 19, DOWN = 20;
const engaged = (st) => st >= NOTICE && st <= SAY;
const newMark = () => ({ isYou: false, w: null, ok: false, x: 0, z: 0, vx: 0, vz: 0, speed: 0, wvx: 0, wvz: 0, wish: 0, fx: 0, fz: 1, va: 0, pitch: 0, still: 0, run: false, drawn: false });

class Stray {
  constructor(i, who, person, look, home, size, rnd) {
    this.stray = true; this.i = i; this.who = who; this.person = person; this.card = cardOf(who, look); this.R = TUNE.who[who]; this.home = home; this.size = size; this.rnd = rnd; this.x = undefined; this.z = undefined;
    // Character, for good.
    this.bold = .15 + .85 * rnd(); this.temper = rnd(); this.tempo = .92 + rnd() * .16; this.space = rnd() * .14; this.hand = rnd() < .5 ? 1 : -1; this.patience = span(rnd, this.R.patience); this.nerve = .18 + .3 * this.bold; this.moodAt = rnd() * TAU;
    // What he remembers of you.
    this.mem = { met: 0, last: -1e9, ran: 0, drew: 0, stared: 0, kind: 0 };
    this.mode = BASE; this.st = 0; this.anim = new Anim(this.card); this.o = {}; this.ot = -1; this.tail = { on: false, t0: 0, x: 0, z: 0, yaw: 0, I: this.card.stand, p: 0, cx: 0, cz: 0, cyaw: 0 }; this.scare = { t0: -1e9, hold: 0, l0: 0 };
    this.px = 0; this.pz = 0; this.y = CURB; this.yaw = 0; this.v = 0; this.w = 0; this.sx = 0; this.sz = 0; this.slide = false; this.real = 0; this.bend = 0; this.side = this.hand; this.low = false; this.wait = 0; this.kerb = 0; this.give = 0; this.gone = false;
    this.pts = new Float32Array(40); this.pn = 0; this.pk = 0; this.pt = 0; this.pgx = 0; this.pgz = 0; this.wx = 0; this.wz = 0;
    this.recent = new Int16Array(5).fill(-1); this.rp = 0; this.other = newMark(); this.mark = null; this.cart = who === 'cartman' ? { x: 0, z: 0, yaw: 0, v: 0, hold: true, ease: 1 } : null;
    this.owner = null; this.claim = 0; this.heard = 0; this.tx = 0; this.tz = 0; this.tyaw = 0; this.tvx = 0; this.tvz = 0; this.tt = 0; this.tcx = 0; this.tcz = 0; this.tcyaw = 0;
    this.seq = i * 17 + 5; this.sqT = 0; this.lat = 0; this.nar = 0; this.narT = 0; this.sq = 0; this.hz = 0; this.jt = 0; this.jx = 0; this.jz = 0; this.eye = { x: 0, y: 1.6, z: 0 }; this.eyeK = 0; this.gw = null; this.gl = rnd() * 2; this.held = false;
    this.reset();
  }
  /** Everything that belongs to one encounter. */
  reset() {
    this.u = 0; this.fresh = true; this.after = LEAVE; this.style = 'front'; this.level = 1; this.heat = 0; this.tired = 0; this.stare = 0; this.gun = 0; this.acts = 0; this.quota = 2; this.blocks = 0; this.maxBlocks = 0; this.pops = 0; this.again = 0; this.counted = false; this.dart = false;
    this.c = null; this.into = null; this.ready = false; this.start = false; this.settle = 0; this.hold = 0; this.off = 0; this.miss = 0; this.pull = 0; this.bear = 0; this.bf = 0; this.bt = 0; this.tight = false; this.fx = 0; this.fz = 0; this.fyaw = 0; this.h = 0; this.gt = 0; this.g = this.card.follow; this.gs = 0; this.stop = 0; this.pause = 0; this.dir = 1; this.th = 0; this.flip = 1; this.seen = 0; this.gx = 0; this.gz = 0; this.leg = 0; this.d = 9; this.ang = 0; this.look = 0; this.wary = 1; this.trav = 0; this.from = 0; this.sx0 = 0; this.sz0 = 0; this.tail0 = 0; this.sayI = this.card.stand; this.sayFade = .3; this.nest = 0; this.parked = false;
  }
  /** Lying in the street: bullets pass over him. */
  get down() { return this.st === DOWN; }
  lag(t) { const s = this.scare, u = since(t, s.t0); if (u < 0 || u > 400) return 0; return u < s.hold ? s.l0 + u : Math.max(0, s.l0 + s.hold - (u - s.hold) * .25); }
  /** At home: his own life, the fright of a shot laid over it, and the last trace of whatever he has just been doing. */
  pose(t, o) {
    const K = this.card; this.home.at(t - this.lag(t), o); const s = this.scare, deed = this.i * 131 + Math.floor(s.t0), u = since(t, s.t0), T = this.tail; o.scared = u >= 0 && u < s.hold;
    if (o.scared && !(K.C[o.clip] || K.stand).low1) {
      const clip = o.mix > .5 && o.clip2 ? o.clip2 : o.clip, phase = clip === o.clip ? o.phase : o.phase2, F = takeOf(K.flinch, deed), G = takeOf(K.cower, deed + 7), first = F.once ? F.dur * .8 : 0, back = s.hold - u; o.pin = false;
      if (back < .6) { o.clip2 = G.name; o.phase2 = u / G.dur; o.mix = smooth(back / .6); }
      else if (u < first) { o.clip = F.name; o.phase = u / F.dur; o.clip2 = clip; o.phase2 = phase; o.mix = 1 - smooth(u / .16); if (o.mix < .002) o.clip2 = null; }
      else { const v = u - first; o.clip = G.name; o.phase = u / G.dur; o.clip2 = F.name; o.phase2 = Math.min(1, u / F.dur); o.mix = 1 - smooth(v / .3); if (o.mix < .002) o.clip2 = null; }
    }
    if (T.on) {
      const v = since(t, T.t0), q = smooth(v / .75); if (q >= 1 || v < 0) T.on = false;
      else { o.pin = false; o.x = lerp(T.x, o.x, q); o.z = lerp(T.z, o.z, q); o.yaw = T.yaw + wrap(o.yaw - T.yaw) * q; if (o.mix > .5 && o.clip2) { o.clip = o.clip2; o.phase = o.phase2; } o.clip2 = T.I.name; o.phase2 = T.I.once ? T.p : T.p + (T.I.stride ? 0 : v / T.I.dur); o.mix = 1 - q; if (this.cart) { o.cx = lerp(T.cx, o.cx, q); o.cz = lerp(T.cz, o.cz, q); o.cyaw = T.cyaw + wrap(o.cyaw - T.cyaw) * q; } }
    }
    this.ot = t; return o;
  }
  /** What crowd.draw() asks for. Pinned = exactly here, please: leaning, sitting, lying, at the cart, or a hand on you. Otherwise his body is the crowd's business. */
  at(t, out) {
    if (this.gone) { out.hide = true; return; } out.s = this.size; if (this.eyeK > .02) { out.gaze = this.eye; out.gazeK = this.eyeK; }
    if (this.mode === BASE) { const o = this.ot === t ? this.o : this.pose(t, this.o); out.x = o.x; out.z = o.z; out.y = groundY(o.x, o.z); out.yaw = o.yaw; out.clip = o.clip; out.phase = o.phase; out.clip2 = o.clip2; out.phase2 = o.phase2; out.mix = o.mix; out.lean = 0; out.pin = !!o.pin; return; }
    const A = this.anim, K = this.card; out.x = this.px; out.z = this.pz; out.y = this.y; out.yaw = this.yaw; A.out(out); out.lean = A.gaited ? clamp(-.022 * this.real * this.w, -.07, .07) : 0; out.pin = this.held || this.jt > 0 || !!A.A.path || A.A.low1 || A.A.low0;
    if (this.sq > .05 && A.gaited && !A.A.path && !A.next && out.mix < .05) { const I = this.i & 1 ? K.thinL : K.thinR; if (I) { out.clip2 = I.name; out.phase2 = out.phase; out.mix = this.sq * .8; } } // a narrow place: one shoulder first
  }
}

// ---------------------------------------------------------------------------------------------------------
// ALL OF THEM

/** How much his eyes are on you while he is at it. */
const LOOK = { [NOTICE]: .8, [COME]: .65, [ASK]: .55, [BLOCK]: .8, [TAIL]: .55, [CIRCLE]: .6, [POP]: .55, [LEAD]: .8, [MIRROR]: .5, [CROSS]: .4, [SHOVE]: .5, [SAY]: .35, [WATCH]: .75, [GUN]: .9 };
const RATHER = [.0, .35, -.35, .7, -.7, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3], FEEL = [.45, .9, 1.4], NOTHING = [];
/** How much a clip suits the moment. */
const askWeight = (c, a) => {
  if (c.path ? !a.cart || Math.hypot(a.cart.x - a.px, a.cart.z - a.pz) > 3.5 : c.dig && a.card.paths) return 0; // at the cart only with the cart there; the others are for bins
  if (c.path && c.path[1] < 0 && Math.cos(a.cart.yaw - c.path[2] - a.ang - PI) < .3) return 0; // his back to the pile, but his face to you
  let w = c.level ? (c.level === a.level ? 1 : Math.abs(c.level - a.level) === 1 ? .28 : .05) : c.role === 'startle' ? (a.level > 1 ? (a.who === 'twitch' ? 1.1 : .45) : .08) : 1.15;
  if (c.hz > .42 && c.hy > 1.2) w *= a.who === 'looming' ? 1 + .5 * a.level : a.who === 'cupper' ? .5 : 1.1; if (c.dig) w *= a.who === 'cartman' ? (a.acts % 2 ? .15 : 1.6) : .3; if (c.offer) w *= a.acts % 2 ? 1.8 : .5; if (c.tug) w *= .7 + .5 * a.level;
  if (c.shake) w *= a.mark && a.mark.isYou && a.d < 2.2 ? 1.2 + .5 * a.pops : .1; return w;
};
const copyWeight = (c, a) => (c.copy ? 2.5 : 1);

export class Strays {
  constructor({ scene: ctx, seed = 1, solo = true }) {
    this.ctx = ctx; this.seed = (Math.floor(Math.abs(seed)) % 1000003) + 1; this.solo = solo; this.people = ctx.walkers || NOTHING; this.t = 0; this.me = ''; this.frames = 0;
    const g = this.ground = new Ground(ctx.collide), rnd = rng(this.seed * 7 + 3), still = this.standers(), all = places(g, still); this.list = []; this.p = { x: 0, z: 0 }; this.tx = 0; this.tz = 0;
    this.populate(all, rnd, ctx.low ? TUNE.city.low : TUNE.city.full);
    this.you = newMark(); this.you.isYou = true; this.you.first = true; this.friends = new Float32Array(12); this.fn = 0; this.stuck = 0; this.through = 0;
    this.gap = span(rnd, TUNE.rhythm.first); this.amb = span(rnd, TUNE.rhythm.ambient) * .6; this.lonely = 0; this.tick = 0; this.lastWho = null; this.lastMenace = .5; this.luck = rnd; this.pickR = rng(this.seed + Math.floor(Math.random() * 1e6)); // who comes to you is your own affair
    this.fx = { slow: 0, push: [0, 0], shake: 0, lookPull: [0, 0, 0] }; this.want = { slow: 0, px: 0, pz: 0, shake: 0, pull: 0, a: null };
    this.wire = [[], []]; this.sent = []; this.last = new Map(); this.q = { x: 0, z: 0 }; this.ride = new Float32Array(40); this.rn = 0; this.rt = 0; // couriers about: x, z, vx, vz, how much room
    this.mover = (t, p, r) => this.shoulder(p, r); ctx.movers.push(this.mover); this.carts = [];
    const men = this.list.filter((a) => a.cart); for (let k = 0; k < 2; k++) {
      const n = men.filter((_, i) => i % 2 === k).length; if (!n) continue;
      const m = new THREE.InstancedMesh(cartModel(k), ctx.paintMat || paint(), n); m.name = 'stray-carts'; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.visible = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ctx.scene.add(m); this.carts.push({ m, men: men.filter((_, i) => i % 2 === k) });
    }
  }
  /** People of the crowd who never leave their spot, so nobody settles down on top of them. */
  standers() { const out = [], a = {}, b = {}, c = new THREE.Vector3(0, 1.7, 0); for (const w of this.people) { if (!w.at) continue; a.hide = b.hide = false; w.at(100, a, c); w.at(1337, b, c); const x = a.x, z = a.z; if (Math.abs(x - b.x) + Math.abs(z - b.z) < .01) out.push([x, z]); } return out; }

  populate(all, rnd, count) {
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = all[i]; all[i] = all[j]; all[j] = t; }
    const homes = [], used = [], looks = {}, far = (s, L, d) => L.every((q) => Math.hypot(q.x - s.x, q.z - s.z) >= d); if (!ORDER.length || !all.length) return;
    for (let n = 0; n < count; n++) {
      const who = ORDER[n % ORDER.length], like = LIKES[who]; let home = null;
      for (let gap = 74; !home && gap > 3; gap *= .84) for (const type of like) { home = all.find((s) => s.type === type && far(s, homes, gap) && far(s, used, 3)); if (home) break; }
      if (!home) continue; homes.push(home); used.push(home); const spots = [home], more = who === 'cupper' ? (rnd() < .5 ? 1 : 0) : rnd() < .55 ? 2 : 1; let tries = 12;
      for (const s of all) { if (spots.length > more || !tries) break; if (!like.includes(s.type) || !far(s, used, 3)) continue; const l = spots[spots.length - 1], d = Math.hypot(s.x - l.x, s.z - l.z); if (d < 8 || d > 42 || Math.hypot(s.x - home.x, s.z - home.z) > 45) continue; tries--; if (!this.ground.plan(l.x, l.z, s.x, s.z, false, 5000, true)) continue; spots.push(s); used.push(s); }
      if (!looks[who]) { looks[who] = CAST[who].map((_, i) => i); for (let i = looks[who].length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)), t = looks[who][i]; looks[who][i] = looks[who][j]; looks[who][j] = t; } looks[who].n = 0; }
      const k = looks[who][looks[who].n++ % looks[who].length], look = CAST[who][k], size = .975 + rnd() * .05, own = rng(this.seed * 13 + n * 101 + 7);
      this.list.push(new Stray(this.list.length, who, kindOf(who, k), look, new Home(cardOf(who, look), spots, this.ground, size, own, !!look.pack), size, own));
    }
  }
  dispose() { const i = this.ctx.movers.indexOf(this.mover); if (i >= 0) this.ctx.movers.splice(i, 1); for (const c of this.carts) { this.ctx.scene.remove(c.m); c.m.geometry.dispose(); c.m.dispose(); } this.carts.length = 0; this.list.length = 0; }

  // ------------------------------------------------------------------------------------------- each frame

  update(t, dt, me, others, player) {
    this.t = t; dt = Math.min(.05, Math.max(1e-4, dt)); this.watch(me, others, player, dt); const y = this.you, W = this.want; W.slow = 0; W.px = 0; W.pz = 0; W.shake = 0; W.pull = 0; W.a = null;
    for (const a of this.list) {
      if (a.mode === BASE) { a.pose(t, a.o); a.px = a.o.x; a.pz = a.o.z; }
      else if (a.mode === THEIRS) { if (since(t, a.heard) > 4) this.part(a); else this.follow(a, dt); }
    }
    this.direct(dt); this.couriers(dt);
    for (const a of this.list) if (a.mode === MINE || a.mode === ORPHAN) this.live(a, dt);
    for (const a of this.list) this.eyes(a, dt); this.drawCarts(t); this.through = Math.max(0, this.through - dt);
    const F = this.fx, k = 1 - Math.exp(-dt * 5); F.slow += (clamp(W.slow, 0, .5) - F.slow) * k; F.push[0] += (W.px - F.push[0]) * k; F.push[1] += (W.pz - F.push[1]) * k; F.shake = Math.max(W.shake, F.shake * Math.exp(-dt * 2.6)); if (F.shake < .004) F.shake = 0;
    const L = F.lookPull; if (W.a && y.ok) { const dx = W.a.px - y.x, dz = W.a.pz - y.z; L[0] = clamp(wrap(Math.atan2(-dx, -dz) - y.yaw), -1.2, 1.2); L[1] = clamp(-.06 - y.pitch, -.6, .6); } L[2] += (W.pull - L[2]) * k; if (L[2] < .003) { L[0] = L[1] = L[2] = 0; }
    return F;
  }

  /** What his eyes are on. Those at home and on their feet glance about by themselves (crowd.js); those who sit or lean are told here. Only a look: it need not be the same on every screen. */
  eyes(a, dt) {
    a.eyeK = 0; a.held = false; const y = this.you, E = a.eye; if (a.gone || a.st === DOWN) return;
    if (a.mode === BASE) {
      if (!a.o.pin || a.o.scared || (y.ok && Math.abs(a.px - y.x) + Math.abs(a.pz - y.z) > 20)) return; a.gl -= dt;
      if (a.gl <= 0) {
        const q = this.pickR(); a.gl = 1.3 + this.pickR() * 3.4; a.gw = null; if (y.ok && q < .45 && Math.hypot(a.px - y.x, a.pz - y.z) < 7) a.gw = y;
        else if (q < .85) { let near = 5; for (const w of this.people) { if (w.x === undefined) continue; const d = Math.abs(w.x - a.px) + Math.abs(w.z - a.pz); if (d < near && d > .6) { near = d; a.gw = w; } } }
      }
      const w = a.gw; if (!w || w.x === undefined || Math.hypot(w.x - a.px, w.z - a.pz) > 8) return; const C = a.card.C[a.o.clip]; if (C && C.dig) return; E.x = w.x; E.z = w.z; E.y = 1.6 + (C && C.low1 ? .5 : 0); a.eyeK = .7; return;
    }
    if (a.mode !== MINE) return; const m = a.mark, I = a.anim.A; a.held = a.st === ASK && a.ready && (I.shake || I.tug) && a.d < 1.6; if (!m || !m.ok || a.d > 15 || I.dig || (a.st === MIRROR && a.look > .5) || /^(reject|giveUp|thanks|glance)/.test(I.base)) return;
    E.x = m.x; E.z = m.z; E.y = m.isYou ? 1.62 : 1.5; a.eyeK = LOOK[a.st] || 0;
  }
  /** A car: a leap out of its way when it is fast, a flat hand when it creeps up on him. True = he is busy with that now. */
  danger(a, dt) {
    a.hz -= dt; const L = this.ctx.hazards, K = a.card; if (a.hz > 0 || !L || !L.length || a.low || a.wait > 0 || a.st === DOWN || a.st === COWER) return false;
    for (const h of L) {
      const dx = a.px - h.x, dz = a.pz - h.z, hl = h.hl ?? 2.3, hw = h.hw ?? .95; if (Math.abs(dx) + Math.abs(dz) > hl + 14) continue; const s = Math.sin(h.yaw), c = Math.cos(h.yaw), v = h.v || 0, ahead = (dx * s + dz * c) * (v < 0 ? -1 : 1) - hl, l = dx * c - dz * s, next = a.st === SAY ? a.after : engaged(a.st) ? (a.who === 'cupper' || a.who === 'cartman' ? LEAVE : COME) : a.st === GUN || a.st === FLEE ? FLEE : a.st;
      if (ahead < 0 || Math.abs(l) > hw + .5) continue;
      if (Math.abs(v) > 2.2 && ahead < Math.abs(v) * .95 && K.leaps.length) { const g = l < 0 ? -1 : 1; this.say(a, this.pick(a, K.leaps), next, .10); a.jt = .5; a.jx = c * g; a.jz = -s * g; a.hz = 2.4; return true; }
      if ((h.horn || Math.abs(v) > .4) && ahead < 3 && K.palm && a.st !== FLEE && Math.cos(Math.atan2(-dx, -dz) - a.yaw) > .2) { this.say(a, K.palm, next, .2); a.hz = 8; return true; }
    }
    return false;
  }
  /** Is there a wall or a thing close on both sides of him? Five times a second. */
  narrow(a, dt) {
    a.narT -= dt; if (a.narT <= 0) { const C = this.ctx.collide; a.narT = .2; if (typeof C.clear === 'function') { const s = Math.sin(a.yaw), c = Math.cos(a.yaw), l = !C.clear(a.px + c * .42, a.pz - s * .42, .10), q = !C.clear(a.px - c * .42, a.pz + s * .42, .10); a.nar = l && q ? 1 : 0; a.anim.close = l || q; } }
    a.sq += (a.nar - a.sq) * (1 - Math.exp(-dt * 5));
  }
  /** The take he uses for a gait: another one for every new thing he does. */
  take(a, I) { return I.alts.length > 1 ? takeOf(I, a.i * 977 + a.seq * 31 + I.i) : I; }
  vary(a, I) { return I.alts.length < 2 ? I : I.low0 === a.low ? this.pick(a, I.alts) : I.alts[Math.floor(a.rnd() * I.alts.length)]; }

  /** Where the couriers are, looked up five times a second and only while one of them is out and about; in between they are carried on. */
  couriers(dt) {
    const Q = this.ride; for (let i = 0; i < this.rn; i++) { Q[i * 5] += Q[i * 5 + 2] * dt; Q[i * 5 + 1] += Q[i * 5 + 3] * dt; }
    this.rt -= dt; if (this.rt > 0) return; this.rt = .2; this.rn = 0; if (!this.list.some((a) => a.mode === MINE || a.mode === ORPHAN)) return;
    const put = (x, z, vx, vz, room) => { if (this.rn > 7) return; const i = this.rn++ * 5; Q[i] = x; Q[i + 1] = z; Q[i + 2] = vx; Q[i + 3] = vz; Q[i + 4] = room; };
    for (const e of DELIVERIES.at(this.t)) { put(e.x, e.z, Math.sin(e.yaw) * e.speed, Math.cos(e.yaw) * e.speed, e.kind === 'van' ? 2.4 : 1.1); if (e.courier) put(e.courier.x, e.courier.z, 0, 0, .8); }
  }
  /** Is one of them about to ride past here? */
  rider(x, z) {
    const Q = this.ride; for (let i = 0; i < this.rn * 5; i += 5) { const vx = Q[i + 2], vz = Q[i + 3], v = vx * vx + vz * vz; if (v < .25) continue; const dx = x - Q[i], dz = z - Q[i + 1], u = clamp((dx * vx + dz * vz) / v, 0, 3); if (Math.hypot(dx - vx * u, dz - vz * u) < Q[i + 4] + 1) return true; } return false;
  }
  /** You, as they see you: where you look, where you want to go, whether you are getting there. */
  watch(me, others, player, dt) {
    const y = this.you, src = me || null; this.fn = 0; const L = others ? (typeof others.values === 'function' ? others.values() : others) : NOTHING;
    for (const o of L) { if (this.fn > 5) break; const x = Array.isArray(o) ? o[0] : o.px ?? o.x, z = Array.isArray(o) ? o[2] : o.pz ?? o.z; if (Number.isFinite(x) && Number.isFinite(z)) { this.friends[this.fn * 2] = x; this.friends[this.fn * 2 + 1] = z; this.fn++; } }
    y.ok = !!src && (src.state === undefined || src.state === 'hunt') && Number.isFinite(src.x) && Number.isFinite(src.z); if (!y.ok) { y.first = true; this.stuck = 0; return; } this.me = src.id ?? '';
    const vx = y.first ? 0 : (src.x - y.x) / dt, vz = y.first ? 0 : (src.z - y.z) / dt, k = 1 - Math.exp(-dt * 9), far = Math.hypot(vx, vz) > 14; if (y.first || far) { y.vx = y.vz = 0; y.first = false; } else { y.vx += (vx - y.vx) * k; y.vz += (vz - y.vz) * k; }
    y.x = src.x; y.z = src.z; y.yaw = src.yaw || 0; y.pitch = (player && player.pitch) || 0; y.fx = -Math.sin(y.yaw); y.fz = -Math.cos(y.yaw); y.va = Math.atan2(y.fx, y.fz); y.speed = Math.hypot(y.vx, y.vz);
    y.wvx = player && Number.isFinite(player.vx) ? player.vx : y.vx; y.wvz = player && Number.isFinite(player.vz) ? player.vz : y.vz; y.wish = Math.hypot(y.wvx, y.wvz); y.still = y.speed < .3 ? y.still + dt : 0; y.run = y.speed > 3.5; y.drawn = !!src.drawn; y.busy = !!src.busy;
    // Walking but not getting anywhere with one of them in the way: they let you through, sooner when there is no other way.
    const held = y.wish > .8 && (y.vx * y.wvx + y.vz * y.wvz) / y.wish < .35 * y.wish; this.stuck = held ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    if (this.stuck > TUNE.letThrough[0]) { let near = false; for (const a of this.list) if (!a.gone && (Math.hypot(a.px - y.x, a.pz - y.z) < 1.5 || (a.cart && Math.hypot(a.cart.x - y.x, a.cart.z - y.z) < 1.7))) near = true; if (near && this.stuck > (this.exits(y) >= 5 ? TUNE.letThrough[1] : TUNE.letThrough[0])) { this.through = 1.5; this.stuck = 0; } }
  }
  /** Free directions around you, out of eight. */
  exits(y) { let n = 0; for (let i = 0; i < 8; i++) if (this.ground.spare(y.x + Math.sin(i * PI / 4) * 1.1, y.z + Math.cos(i * PI / 4) * 1.1)) n++; return n; }

  /** Bodies, the reaching arm and carts keep you at a distance, softly. Called from Player.update through ctx.movers. */
  shoulder(p, r) {
    if (this.through > 0) return; const S = TUNE.body.you;
    for (const a of this.list) {
      if (a.gone || a.st === DOWN) continue; const x = a.px, z = a.pz, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d > 3) continue;
      const R = S + r; if (d < R && d > 1e-4) { p.x += dx / d * (R - d) * .5; p.z += dz / d * (R - d) * .5; }
      if (a.mode !== BASE && a.ready && a.c && a.c.hz > .35 && a.st === ASK) { const c = a.c, s = Math.sin(a.yaw), k = Math.cos(a.yaw), hx = x + (c.hx * k + c.hz * s) * a.size, hz = z + (c.hz * k - c.hx * s) * a.size, ex = p.x - hx, ez = p.z - hz, e = Math.hypot(ex, ez); if (e < .33 && e > 1e-4) { p.x += ex / e * (.33 - e) * .4; p.z += ez / e * (.33 - e) * .4; } }
    }
    for (const a of this.list) if (a.cart && !a.gone) {
      const c = a.cart, dx = p.x - c.x, dz = p.z - c.z; if (dx * dx + dz * dz > 4) continue; const s = Math.sin(c.yaw), k = Math.cos(c.yaw), u = dx * k - dz * s, v = dx * s + dz * k, ox = .30 + r - Math.abs(u), oz = .46 + r - Math.abs(v); if (ox <= 0 || oz <= 0) continue;
      let mu = 0, mv = 0; if (ox < oz) mu = (u < 0 ? -ox : ox) * .5; else mv = (v < 0 ? -oz : oz) * .5; p.x += mu * k + mv * s; p.z += -mu * s + mv * k;
    }
  }

  // ------------------------------------------------------------------------------------------- the rhythm of the street

  slots() { let n = 0; for (const a of this.list) if (a.mode === MINE && !a.gone) n++; return n; }
  busyWith() { let n = 0; for (const a of this.list) if (a.mode === MINE && engaged(a.st) && a.mark === this.you) n++; return n; }
  nearest(a, slack) { const y = this.you, d = Math.hypot(a.px - y.x, a.pz - y.z); for (let i = 0; i < this.fn; i++) if (Math.hypot(a.px - this.friends[i * 2], a.pz - this.friends[i * 2 + 1]) < d - slack) return false; return true; }
  direct(dt) {
    const y = this.you, T = TUNE.rhythm; if (!y.ok) { this.gap = Math.max(this.gap, 8); return; } // live() sends them home
    this.tick -= dt; const beat = this.tick <= 0; if (beat) this.tick = .25;
    if (beat && y.drawn && this.slots() < 2) for (const a of this.list) { if (a.mode !== BASE || !this.nearest(a, 1)) continue; const dx = a.px - y.x, dz = a.pz - y.z, d = Math.hypot(dx, dz); if (d < 13 && (dx * y.fx + dz * y.fz) / d > .985 && this.ground.open(y.x, y.z, a.px, a.pz, true)) { this.own(a); a.mark = y; a.mem.drew++; a.counted = true; this.go(a, GUN); break; } }
    const now = this.busyWith(); if (now === 0 && !y.busy) this.gap -= dt * (y.still > 8 ? 1.3 : 1); if (!y.busy) this.amb -= dt; if (!beat) return;
    if (this.gap <= 0 && now === 0 && !y.busy && this.slots() < 2) {
      const a = this.choose(false); if (a) { this.lonely = 0; this.start(a); } else { this.lonely += .25; if (this.lonely > T.lonely) { this.lonely = 0; const b = this.summon(); if (b) this.start(b); } }
    } else if (now === 1 && this.slots() < 2 && !y.busy && this.pickR() < T.second * .25 / 12) { const a = this.choose(true); if (a) this.start(a); }
    if (this.amb <= 0 && this.slots() < 2) { this.amb = span(this.pickR, T.ambient); this.scene(); }
  }
  /** Who comes to you next: near, suited to the moment, not the same kind again, hard and harmless by turns. */
  choose(harmless) {
    const y = this.you, rnd = this.pickR; let best = null, top = -1;
    for (const a of this.list) {
      if (a.mode !== BASE || a.gone || a.o.scared || !this.nearest(a, 2)) continue; const dx = a.px - y.x, dz = a.pz - y.z, d = Math.hypot(dx, dz), m = a.R.menace, cos = (dx * y.fx + dz * y.fz) / (d || 1); if (d > (a.who === 'cupper' ? 8 : TUNE.rhythm.reach) || d < 2 || (harmless && m > .4)) continue;
      let w = this.lastMenace > .45 ? (m > .45 ? .16 : 1) : m > .45 ? 1.25 : .55; if (a.who === this.lastWho) w *= .1; const ago = since(this.t, a.mem.last); if (ago < 150) w *= .12; if (a.mem.drew) w *= a.bold > .75 ? .3 : .03; if (a.mem.ran) w *= .7; if (a.mem.kind) w *= 1.3;
      const q = (d - (a.who === 'cupper' ? 3.5 : 11)) / 9; w *= Math.exp(-q * q); if (y.run) w *= .3; if (a.who === 'cupper' && y.speed > .8) w *= .2; /* old knees: you would be gone before he is up. Sitting there he holds out the cup anyway */ if (a.who === 'shadow') w *= cos < .3 ? 2.2 : .35; else if (a.who === 'looming') w *= cos > 0 ? 1.4 : .7;
      if (w < .004 || isRoad(y.x, y.z) || (d > 13 && !this.ground.open(a.px, a.pz, y.x, y.z, true))) continue; const k = Math.pow(rnd(), 1 / w); if (k > top) { top = k; best = a; }
    }
    return best;
  }
  /** Nobody about for a while: someone from the far end of the city comes round a corner you are not looking at. */
  summon() {
    const y = this.you, G = this.ground, rnd = this.pickR; let who = null; if (isRoad(y.x, y.z)) return null;
    for (const a of this.list) { if (a.mode !== BASE || a.who === 'cupper' || a.who === 'cartman' || a.mem.drew || Math.hypot(a.px - y.x, a.pz - y.z) < 55) continue; let ok = true; for (let i = 0; i < this.fn; i++) if (Math.hypot(a.px - this.friends[i * 2], a.pz - this.friends[i * 2 + 1]) < 45) ok = false; if (ok && (!who || rnd() < .4)) who = a; } if (!who) return null;
    for (let k = 0; k < 14; k++) {
      const q = y.va + PI + (rnd() - .5) * 3.2, r = 21 + rnd() * 9, x = y.x + Math.sin(q) * r, z = y.z + Math.cos(q) * r; if (!G.spare(x, z) || (Math.cos(q - y.va) > .1 && G.open(x, z, y.x, y.z, true))) continue; let ok = true; for (let i = 0; i < this.fn; i++) if (Math.hypot(x - this.friends[i * 2], z - this.friends[i * 2 + 1]) < 20) ok = false;
      if (!ok || !G.plan(x, z, y.x, y.z, false, 5000, true)) continue; this.own(who); who.px = x; who.pz = z; who.yaw = Math.atan2(y.x - x, y.z - z); who.anim.set(who.card.walk, 0, who.card.stand, 0, 1); who.anim.fading = false; who.low = false; return who;
    }
    return null;
  }
  start(a) {
    const y = this.you, m = a.mem; if (a.mode === BASE) this.own(a); a.mark = y; a.d = Math.hypot(a.px - y.x, a.pz - y.z); a.look = ((a.px - y.x) * y.fx + (a.pz - y.z) * y.fz) / (a.d || 1); a.maxBlocks = Math.round(span(a.rnd, a.R.blocks) * (.6 + .6 * a.bold)); a.side = Math.cos(y.va) * (a.px - y.x) - Math.sin(y.va) * (a.pz - y.z) > 0 ? 1 : -1;
    const mood = .5 + .5 * Math.sin(this.t / 97 + a.moodAt); a.heat = a.R.menace > .4 ? .22 * mood * a.temper + .12 * Math.min(2, m.met) : 0; a.level = m.met && a.R.menace > .4 ? 2 : 1; a.tired = m.kind && a.who === 'cupper' ? .2 : 0; m.met++; m.last = this.t; this.lastWho = a.who;
    if (a.who === 'shadow') a.style = 'behind'; else if (a.who === 'twitch') a.style = a.rnd() < .55 ? 'side' : 'behind'; else if (a.who === 'cupper') a.style = 'side'; else a.style = a.rnd() < .8 ? 'front' : 'side';
    if (a.who === 'shadow' || (a.who === 'twitch' && a.look < .3 && a.rnd() < .6)) this.go(a, COME); else this.go(a, NOTICE);
  }
  /** A small scene that has nothing to do with you: he tries a passer-by, or two of them do not like each other. */
  scene() {
    const y = this.you, rnd = this.pickR; let a = null, top = -1;
    for (const s of this.list) { if (s.mode !== BASE || s.o.scared || !s.o.rest || (s.who === 'cupper' && s.card.down.length) || !this.nearest(s, 1)) continue; const d = Math.hypot(s.px - y.x, s.pz - y.z); if (d < 8 || d > 30) continue; const k = rnd() * ((s.px - y.x) * y.fx + (s.pz - y.z) * y.fz > 0 ? 1.6 : .5); if (k > top) { top = k; a = s; } }
    if (!a) return; let w = null, near = 8; const quarrel = rnd() < .3; if (quarrel) for (const s of this.list) { const d = Math.hypot(s.px - a.px, s.pz - a.pz); if (s !== a && s.mode === BASE && d < 14 && d > 1.5) { w = s; break; } }
    if (!w) for (const q of this.people) { if (q.x === undefined || q.stray || isRoad(q.x, q.z)) continue; const d = Math.hypot(q.x - a.px, q.z - a.pz); if (d < near && d > 1.2) { near = d; w = q; } } if (!w) return;
    this.own(a); const m = a.other; m.w = w; m.ok = true; m.x = w.x ?? w.px; m.z = w.z ?? w.pz; m.vx = m.vz = 0; m.still = 0; a.mark = m; a.quota = w.stray ? 1 : 1 + Math.floor(a.rnd() * 2.4); a.counted = true; a.level = w.stray ? 3 : 1; a.style = 'front'; this.go(a, NOTICE);
    if (w.stray && this.slots() < 2) { this.own(w); const n = w.other; n.w = a; n.ok = true; n.x = a.px; n.z = a.pz; n.vx = n.vz = 0; n.still = 0; w.mark = n; w.quota = 1; w.counted = true; w.level = 2; this.go(w, NOTICE); } // it takes two
  }

  // ------------------------------------------------------------------------------------------- who simulates whom

  /** Take him over exactly as he stands. */
  own(a) {
    const o = a.o, K = a.card; if (a.mode === BASE) { a.pose(this.t, o); a.px = o.x; a.pz = o.z; a.yaw = o.yaw; const I = K.C[o.clip] || K.stand, J = o.clip2 ? K.C[o.clip2] : null; a.anim.set(I, o.phase, J, o.phase2 || 0, J ? unsmooth(o.mix) : 0); if (I.stride > 0 && !I.once) { a.anim.gaited = true; a.anim.fading = false; } a.low = I.low1; if (a.cart) { a.cart.x = o.cx; a.cart.z = o.cz; a.cart.yaw = o.cyaw; a.cart.v = 0; a.cart.hold = !o.rest; a.cart.ease = 1; } }
    a.v = 0; a.w = 0; a.slide = false; a.bend = 0; a.wait = 0; a.kerb = 0; a.pn = 0; a.give = 0; a.y = groundY(a.px, a.pz); a.tail.on = false; a.mode = MINE; a.owner = null; a.claim = this.t; a.reset();
  }
  /** Back to his own life. Whatever is left of a difference melts away in under a second. */
  release(a) {
    const T = a.tail, A = a.anim, second = A.B && A.m > .5; T.on = true; T.t0 = this.t; T.x = a.px; T.z = a.pz; T.yaw = a.yaw; T.I = second ? A.B : A.A; T.p = second ? A.b : A.a; if (a.cart) { T.cx = a.cart.x; T.cz = a.cart.z; T.cyaw = a.cart.yaw; }
    T.on = false; a.pose(this.t, a.o); T.on = !a.gone && a.st !== DOWN && Math.hypot(a.o.x - T.x, a.o.z - T.z) < 1.6;
    a.mode = BASE; a.gone = false; a.low = false; a.st = 0; a.mark = null; a.owner = null; a.ready = false; a.pose(this.t, a.o); a.px = a.o.x; a.pz = a.o.z;
  }
  /** His keeper no longer speaks of him: at home already, or he finds his own way back. */
  part(a) { a.owner = null; a.pose(this.t, a.o); if (Math.hypot(a.o.x - a.px, a.o.z - a.pz) < 1.2 || a.gone || a.st === DOWN) this.release(a); else { a.mode = ORPHAN; a.mark = null; a.reset(); a.st = BACK; a.low = a.anim.A.low1; a.slide = false; a.wait = 0; if (a.cart) a.cart.hold = false; } }

  /** At most two entries of [index, x, z, yaw, clip, phase, clip2, mix, claimed] (+ cart x, z, yaw). The same arrays every time. */
  state() {
    const S = this.sent; S.length = 0;
    for (let pass = 0; pass < 2; pass++) for (const a of this.list) {
      if (a.mode !== MINE || a.gone || S.length > 1 || (pass === 0) !== (engaged(a.st) || a.st === DOWN)) continue; const e = this.wire[S.length], A = a.anim; e.length = a.cart ? 12 : 9;
      e[0] = a.i; e[1] = r2(a.px); e[2] = r2(a.pz); e[3] = r2(wrap(a.yaw)); e[4] = A.next ? A.next.i : A.A.i; e[5] = r2(A.next ? A.at : A.A.once ? A.a : A.a - Math.floor(A.a)); e[6] = A.B && A.m > .02 ? A.B.i : -1; e[7] = r2(A.B ? smooth(A.m) : 0); e[8] = Math.round(a.claim * 10) / 10; if (a.cart) { e[9] = r2(a.cart.x); e[10] = r2(a.cart.z); e[11] = r2(wrap(a.cart.yaw)); } S.push(e);
    }
    return S;
  }
  hear(id, state) {
    if (!this.t || this.last.get(id) === state) return; this.last.set(id, state); // may be called every frame: only a new message counts, a repeated one would freeze his steps
    const L = Array.isArray(state) ? state : NOTHING, t = this.t;
    for (let n = 0; n < Math.min(2, L.length); n++) {
      const e = L[n]; if (!Array.isArray(e) || e.length < 9) continue; let ok = true; for (let i = 0; i < Math.min(12, e.length); i++) if (typeof e[i] !== 'number' || !Number.isFinite(e[i])) ok = false; const a = ok ? this.list[e[0] | 0] : null; if (!a) continue; const I = a.card.list[e[4] | 0]; if (!I) continue;
      if (a.mode === MINE) { const d = a.claim - e[8]; if (d < -.11 || (d < .11 && String(this.me) < String(id))) continue; } // I had him first
      else if (a.mode === THEIRS && a.owner !== id && since(t, a.heard) < 2 && a.claim < e[8]) continue;
      if (a.mode !== THEIRS) { const was = a.mode; if (was === BASE) { this.own(a); const J = a.card.list[e[6] | 0]; if (Math.hypot(e[1] - a.px, e[2] - a.pz) > 6) { a.px = e[1]; a.pz = e[2]; a.yaw = e[3]; a.anim.set(I, e[5], e[6] >= 0 ? J || null : null, 0, e[6] >= 0 && J ? unsmooth(e[7]) : 0); } } else if (was === MINE && a.mark === this.you) this.gap = Math.max(this.gap, 8); a.mode = THEIRS; a.mark = null; a.ready = false; a.st = 0; a.tt = -1; }
      const dt = a.tt < 0 ? 0 : since(t, a.tt); if (dt > .01 && dt < .7) { a.tvx = (e[1] - a.tx) / dt; a.tvz = (e[2] - a.tz) / dt; } else if (dt === 0 || dt >= .7) { a.tvx = a.tvz = 0; } const sp = Math.hypot(a.tvx, a.tvz); if (sp > 7) { a.tvx *= 7 / sp; a.tvz *= 7 / sp; }
      a.owner = id; a.claim = e[8]; a.heard = t; a.tt = t; a.tx = e[1]; a.tz = e[2]; a.tyaw = e[3]; if (a.cart && e.length > 11) { a.tcx = e[9]; a.tcz = e[10]; a.tcyaw = e[11]; } else if (a.cart) { a.tcx = a.cart.x; a.tcz = a.cart.z; a.tcyaw = a.cart.yaw; }
      const A = a.anim; if ((A.next || A.A) !== I) { if (I.stride && !I.once) A.gait(I); else A.act(I, .25, e[5]); } else if (!A.next) { const d = I.once ? e[5] - A.a : e[5] - A.a - Math.round(e[5] - A.a); A.a = I.once ? Math.max(0, A.a + d * .3) : A.a + d * .12; }
      a.st = I.base === 'fall' || I.base === 'dead' ? DOWN : 0;
    }
    for (const a of this.list) if (a.mode === THEIRS && a.owner === id) { let here = false; for (let n = 0; n < Math.min(2, L.length); n++) if (Array.isArray(L[n]) && L[n][0] === a.i) here = true; if (!here) this.part(a); }
  }
  /** A player left. */
  forget(id) { this.last.delete(id); for (const a of this.list) if (a.mode === THEIRS && a.owner === id) this.part(a); }
  /** Someone else's, drawn smoothly between the messages. */
  follow(a, dt) {
    const k = 1 - Math.exp(-dt * 9), age = clamp(since(this.t, a.tt), 0, .25), ox = a.px, oz = a.pz, oy = a.yaw; a.px += (a.tx + a.tvx * age - a.px) * k; a.pz += (a.tz + a.tvz * age - a.pz) * k; a.yaw += wrap(a.tyaw - a.yaw) * k; a.w = wrap(a.yaw - oy) / dt; a.y += (groundY(a.px, a.pz) - a.y) * (1 - Math.exp(-dt * 11));
    const q = this.p; q.x = a.px; q.z = a.pz; this.ctx.collide.resolve(q, .26); a.px = q.x; a.pz = q.z; // between two messages the straight line may cut a corner
    a.real = clamp(((a.px - ox) * Math.sin(a.yaw) + (a.pz - oz) * Math.cos(a.yaw)) / dt, -3, 8); a.lat = clamp(((a.px - ox) * Math.cos(a.yaw) - (a.pz - oz) * Math.sin(a.yaw)) / dt, -3, 3); { const own = a.anim.A.travel && !a.anim.next; a.anim.step(dt, own ? 0 : a.real, a.w, a.size, own ? 0 : a.lat); } if (a.cart) { const c = a.cart; c.x += (a.tcx - c.x) * k; c.z += (a.tcz - c.z) * k; c.yaw += wrap(a.tcyaw - c.yaw) * k; }
  }

  // ------------------------------------------------------------------------------------------- shots

  /** For every shot, on every computer. */
  onShot(x, z, t) {
    for (const a of this.list) {
      const d = Math.hypot(a.px - x, a.pz - z); if (d > 34) continue;
      if (a.mode === BASE) { const o = this.scratch || (this.scratch = {}), l = a.lag(t); a.home.at(t - l, o); const e = Math.hypot(o.x - x, o.z - z); if (e > 32) continue; const r = rng(this.seed + a.i * 97 + Math.floor(t)); a.scare.l0 = l; a.scare.t0 = t; a.scare.hold = 2.4 + r() * 3.5 + (1 - e / 32) * 3; }
      else if (a.mode === MINE && a.st !== DOWN && a.st !== FLEE) { a.gx = x; a.gz = z; a.from = 1; if (a.who === 'looming' && a.bold > .6 && d > 9) this.say(a, a.card.flinch, LEAVE, .12); else if (a.who === 'cupper' || (a.who === 'cartman' && a.rnd() < .6)) this.go(a, COWER); else this.go(a, FLEE); }
    }
  }
  /** Your shot hit him. Only the shooter calls this; the others see it in the shared state. */
  hit(a) { if (!a || !a.stray || a.st === DOWN) return; if (a.mode === BASE) this.own(a); a.mode = MINE; a.owner = null; a.claim = 0; a.mark = this.you; a.counted = true; a.mem.drew++; this.go(a, DOWN); }
  near(x, z, r) { let best = null, m = r; for (const a of this.list) { if (a.gone || a.st === DOWN) continue; const d = Math.hypot(a.px - x, a.pz - z); if (d < m) { m = d; best = a; } } return best; }

  // ------------------------------------------------------------------------------------------- body: steering, turning, standing

  act(a, I, fade = .3, at = 0) {
    if (a.cart && a.cart.hold && !I.path && a.st !== SHOVE) a.cart.hold = false; // both hands busy: the cart stays where it is
    a.anim.act(I, a.low !== I.low0 ? Math.max(fade, .65) : fade, at); a.low = I.low1; }
  /** Next point on the way to (gx, gz): straight when it is clear, round things when it is not. */
  way(a, gx, gz, dt) {
    const G = this.ground; a.pt -= dt; if (G.open(a.px, a.pz, gx, gz, true)) { a.pn = 0; a.wx = gx; a.wz = gz; return; }
    if ((a.pn === 0 && a.pt <= 0) || Math.hypot(gx - a.pgx, gz - a.pgz) > 1.6 || (a.pn > 0 && a.pt < -1.5)) { a.pn = Math.min(20, G.plan(a.px, a.pz, gx, gz, true, 5000)); a.pk = 0; a.pt = .8; a.pgx = gx; a.pgz = gz; for (let i = 0; i < a.pn * 2; i++) a.pts[i] = G.out[i]; }
    if (!a.pn) { a.wx = gx; a.wz = gz; return; } while (a.pk < a.pn - 1) { const d = Math.hypot(a.pts[a.pk * 2] - a.px, a.pts[a.pk * 2 + 1] - a.pz); if (d < .22 || (d < 1.1 && G.open(a.px, a.pz, a.pts[a.pk * 2 + 2], a.pts[a.pk * 2 + 3], true))) a.pk++; else break; } // round the corner, not across it
    a.wx = a.pts[a.pk * 2]; a.wz = a.pts[a.pk * 2 + 1];
  }
  feel(a, q, d) { return this.ground.open(a.px, a.pz, a.px + Math.sin(q) * d, a.pz + Math.cos(q) * d, true); }
  /** Lean out for walls ahead and for people coming the other way. */
  dodge(a, head, far, dt) {
    const look = Math.min(far, .6 + Math.abs(a.v) * .45 + (a.cart && a.cart.hold ? 1.1 : 0)) + .5; let out = 0;
    if (!this.feel(a, head, look)) for (const f of FEEL) { if (this.feel(a, head + a.side * f, look)) { out = a.side * f; break; } if (this.feel(a, head - a.side * f, look)) { out = -a.side * f; a.side = -a.side; break; } }
    const s = Math.sin(head), c = Math.cos(head), m = a.mark;
    for (const w of this.people) { if (w.x === undefined || (m && m.w === w)) continue; const dx = w.x - a.px, dz = w.z - a.pz; if (dx > 2.2 || dx < -2.2 || dz > 2.2 || dz < -2.2) continue; const f = dx * s + dz * c, l = dx * c - dz * s; if (f > .05 && f < 2.1 && l < .75 && l > -.75) out += (l >= 0 ? -1 : 1) * (1 - f / 2.1) * (1 - Math.abs(l) / .75) * .9; }
    for (let i = 0; i < this.rn * 5; i += 5) { const Q = this.ride, dx = Q[i] - a.px, dz = Q[i + 1] - a.pz, f = dx * s + dz * c, l = dx * c - dz * s, r = Q[i + 4]; if (f > .05 && f < 2 + r && l < r && l > -r) out += (l >= 0 ? -1 : 1) * (1 - f / (2 + r)) * 1.2; } // couriers and their bikes
    if (a.cart && !a.cart.hold) { const dx = a.cart.x - a.px, dz = a.cart.z - a.pz, f = dx * s + dz * c, l = dx * c - dz * s; if (f > .1 && f < Math.min(2, far - .1) && l < .8 && l > -.8) out += (l >= 0 ? -1 : 1) * (1 - f / 2.4) * 1.1; } // round his own cart
    a.bend += (clamp(out, -1.5, 1.5) - a.bend) * Math.min(1, dt * 7); return a.bend;
  }
  turn(a, dt, head, most) { const w = clamp(wrap(head - a.yaw) * 5.5, -most, most); a.w += clamp(w - a.w, -16 * dt, 16 * dt); a.yaw += a.w * dt; }
  /** Walk towards a point and arrive there facing `face`. Feet and ground always agree: he only moves the way he points, or straight back. */
  steer(a, dt, gx, gz, vmax, stop, face, base) {
    if (this.up(a, dt)) return 9; const R = a.R, K = a.card, pushes = !!a.cart && a.cart.hold; if (pushes) vmax = Math.min(vmax, pace(K.pushFast) * 1.25); const far = Math.hypot(gx - a.px, gz - a.pz); let want = 0, head = face === null ? a.yaw : face; if (a.slide) { a.v = a.sx * Math.sin(a.yaw) + a.sz * Math.cos(a.yaw); a.slide = false; }
    if (far > stop) {
      this.way(a, gx, gz, dt); const to = Math.atan2(a.wx - a.px, a.wz - a.pz); want = Math.min(vmax, Math.sqrt(2 * R.brake * .7 * Math.max(0, far - stop * .5)));
      if (far < 1.1 && face !== null && Math.cos(to - a.yaw) < -.5 && Math.cos(face - a.yaw) > .3 && !(a.cart && a.cart.hold)) want = -Math.min(want, .8);
      else { head = to + this.dodge(a, to, far, dt); const e = Math.abs(wrap(head - a.yaw)); if (e > .45) want *= Math.max(.14, 1 - (e - .45) * .8); }
      if (a.cart && a.cart.hold && this.you.ok) want *= smooth((Math.hypot(a.cart.x - this.you.x, a.cart.z - this.you.z) - .80) / .7); // never rolls into you
    }
    this.turn(a, dt, head, a.cart && a.cart.hold ? 1.7 : want ? R.turn : 2.3); const dv = want - a.v, up = Math.abs(want) > Math.abs(a.v) && want * a.v >= 0; a.v += clamp(dv, -(up ? R.acc : R.brake) * dt, (up ? R.acc : R.brake) * dt);
    this.move(a, dt, Math.sin(a.yaw) * a.v, Math.cos(a.yaw) * a.v); // the next faster gait once this one would have to scurry; a bit of slack so it does not flicker
    const s = Math.abs(a.v) / (a.size * a.tempo), A = a.anim, fast = A.playing(K.hurry) || A.playing(K.flee), run = A.playing(K.flee); a.sqT -= dt; if (a.sqT <= 0) { a.sqT = 9 + a.rnd() * 9; a.seq++; } let I = !pushes ? base || K.walk : s > pace(K.push) * (A.playing(K.pushFast) ? 1.1 : 1.3) ? K.pushFast : a.st === TAIL && K.along ? (a.side > 0 && K.alongR ? K.alongR : K.along) : a.st === LEAVE ? K.pushOff : K.push; if (I !== K.flee && !pushes) { if (s > pace(I) * (fast ? 1.12 : 1.34)) I = K.hurry; if (I === K.hurry && s > pace(K.hurry) * (run ? 1.12 : 1.36)) I = K.flee; } A.gait(I === a.g ? I : this.take(a, I)); return far;
  }
  /** Sidesteps, facing you: for blocking and for the last few centimetres. */
  strafe(a, dt, gx, gz, vmax, face, feet) {
    if (!a.slide) { a.sx = Math.sin(a.yaw) * a.v; a.sz = Math.cos(a.yaw) * a.v; a.slide = true; } const dx = gx - a.px, dz = gz - a.pz, d = Math.hypot(dx, dz), s = d > .03 ? Math.min(vmax, d * 3.5) : 0, k = a.R.acc * 1.6 * dt, tx = d > .03 ? dx / d * s : 0, tz = d > .03 ? dz / d * s : 0;
    a.sx += clamp(tx - a.sx, -k, k); a.sz += clamp(tz - a.sz, -k, k); const e = wrap(face - a.yaw); this.turn(a, dt, Math.abs(e) > .06 ? face : a.yaw, feet ? 3.2 : 1.6); a.v = 0; this.move(a, dt, a.sx, a.sz); // his feet follow by themselves: see Anim.steps
  }
  halt(a, dt, face, rate = 2) { if (a.slide) { a.v = a.sx * Math.sin(a.yaw) + a.sz * Math.cos(a.yaw); a.slide = false; } this.turn(a, dt, Math.abs(wrap(face - a.yaw)) > .12 ? face : a.yaw, rate); a.v += clamp(-a.v, -a.R.brake * dt, a.R.brake * dt); this.move(a, dt, Math.sin(a.yaw) * a.v, Math.cos(a.yaw) * a.v); }
  /** Sitting? Then get up first. True while that takes. */
  up(a, dt) { if (a.low) { const K = a.card, sat = K.rise && (a.anim.A === K.sit || K.down.includes(a.anim.A)); this.act(a, sat ? K.rise : K.stand, sat ? .3 : .8); a.low = false; a.wait = sat ? K.rise.dur : .85; } if (a.wait <= 0) return false; a.wait -= dt; a.v = 0; a.real = 0; return a.wait > 0; }
  /** The step itself: kerbs only with the light, no walls, nobody inside anybody. a.real = what really came of it, along his nose. */
  move(a, dt, vx, vz) {
    const ox = a.px, oz = a.pz, p = this.p, y = this.you; p.x = ox + vx * dt; p.z = oz + vz * dt; const road = isRoad(p.x, p.z);
    if (road && !isRoad(ox, oz) && (this.rider(p.x, p.z) || !this.ground.light(this.t, p.x, p.z, Math.max(1.2, Math.min(2.6, pace(a.card.hurry)))))) { p.x = ox; p.z = oz; a.v = 0; a.sx = a.sz = 0; a.kerb += dt; } else if (Math.abs(vx) + Math.abs(vz) > .1) a.kerb = Math.max(0, a.kerb - dt * 3);
    const q = this.q; q.x = p.x; q.z = p.z; for (const f of this.ctx.movers) if (f !== this.mover) f(this.t, q, .3); // cars, bikes, couriers and the like push him too, but never faster than a quick step
    const mx = q.x - p.x, mz = q.z - p.z, far = Math.hypot(mx, mz); if (far > 1e-5) { const k = Math.min(1, 3 * dt / far); p.x += mx * k; p.z += mz * k; }
    if (a.cart && a.cart.hold) { const g = a.card.gap, s = Math.sin(a.yaw) * g, k = Math.cos(a.yaw) * g; q.x = p.x + s; q.z = p.z + k; this.ctx.collide.resolve(q, .38); const mx = q.x - s - p.x, mz = q.z - k - p.z, m = Math.hypot(mx, mz); if (m > 1e-5) { const e = Math.min(1, 2.2 * dt / m); p.x += mx * e; p.z += mz * e; } } // what the cart runs into, he feels in his arms
    this.ctx.collide.resolve(p, .32);
    if (y.ok && a.st !== DOWN) this.apart(p, y.x, y.z, TUNE.body.keep, dt); for (let i = 0; i < this.fn; i++) this.apart(p, this.friends[i * 2], this.friends[i * 2 + 1], .66, dt); for (const s of this.list) if (s !== a && !s.gone && Math.abs(s.px - p.x) < .7 && Math.abs(s.pz - p.z) < .7) this.apart(p, s.px, s.pz, .66, dt);
    if (a.cart && !a.cart.hold && !a.anim.A.path && a.st !== DOWN) this.apart(p, a.cart.x, a.cart.z, .60, dt);
    this.ctx.collide.resolve(p, .30); if (isRoad(p.x, p.z) && !isRoad(ox, oz) && !road) { p.x = ox; p.z = oz; } a.px = p.x; a.pz = p.z; a.y += (groundY(p.x, p.z) - a.y) * (1 - Math.exp(-dt * 11)); a.real = clamp(((p.x - ox) * Math.sin(a.yaw) + (p.z - oz) * Math.cos(a.yaw)) / dt, -3, 7); a.lat = clamp(((p.x - ox) * Math.cos(a.yaw) - (p.z - oz) * Math.sin(a.yaw)) / dt, -3, 3);
  }
  apart(p, x, z, R, dt) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d < R && d > 1e-4) { const k = (R - d) * Math.min(1, dt * 9); p.x += dx / d * k; p.z += dz / d * k; } }

  // ------------------------------------------------------------------------------------------- choosing

  /** One clip out of a pool. The last five are remembered: the very last hardly ever comes again, the others seldom. */
  pick(a, pool, weigh) {
    let best = null, top = -1;
    for (const c of pool) { if (c.low0 !== a.low) continue; let w = weigh ? weigh(c, a) : 1; for (let i = 0; i < 5; i++) if (a.recent[(a.rp + 4 - i) % 5] === c.i) { w *= i === 0 ? .015 : i === 1 ? .12 : .3 + .12 * i; break; } if (w <= 0) continue; const k = Math.pow(a.rnd(), 1 / w); if (k > top) { top = k; best = c; } }
    if (best) { a.recent[a.rp] = best.i; a.rp = (a.rp + 1) % 5; } return best || pool[0] || a.card.stand;
  }
  /** A direction from you (as an angle) where he can stand and you still have a way out. */
  freeAngle(a, y, want, r) {
    const G = this.ground, C = this.ctx.collide, ok = (q, d) => G.spare(y.x + Math.sin(q) * d, y.z + Math.cos(q) * d), line = (q) => !C.sweep || C.sweep(y.x, y.z, y.x + Math.sin(q) * r, y.z + Math.cos(q) * r, .20) >= 1;
    for (const o of RATHER) { const q = want + o; if (ok(q, r) && ok(q, r * .75) && line(q) && (ok(q + 1.75, .95) || ok(q - 1.75, .95))) { a.tight = false; return q; } } a.tight = true; return want;
  }
  /** Where to stand and how to turn so that the hand of clip c ends right in front of your eyes: fx, fz, fyaw. */
  stance(a, y, c, dt) {
    const s = a.size, hx = c.hx * s, hz = c.hz * s, hy = c.hy * s, T = TUNE.hand, aside = a.who === 'cupper' ? a.side * .62 : a.side * .10; let d;
    if (c.path && a.cart) { const q = c.path, w = a.cart.yaw - q[2], u = Math.sin(w), k = Math.cos(w); a.fyaw = w; a.fx = a.cart.x - q[0] * k - q[1] * u; a.fz = a.cart.z - q[1] * k + q[0] * u; a.bear = a.ang; return; } // where the clip wants him at his cart
    a.bt -= dt; if (a.bt <= 0) { a.bt = .25; a.bf = this.freeAngle(a, y, y.isYou ? y.va + aside : a.ang, 1.15); } a.bear += clamp(wrap(a.bf - a.bear), -1.5 * dt, 1.5 * dt); // walks round to where you look, no faster than legs allow
    if (y.isYou && hz > .28 && !c.dig) { const deep = clamp(Math.abs(T.eye - hy) / .42, T.depth, T.far); d = Math.max(TUNE.body.keep + .02, deep + Math.hypot(hx, hz)) + a.space * .4; } else d = (c.dig ? 1.45 : 1.0) + a.space; if (a.tight) d += .55;
    a.fx = y.x + Math.sin(a.bear) * d; a.fz = y.z + Math.cos(a.bear) * d; if (c.dig && a.cart) { a.fx = a.px; a.fz = a.pz; a.fyaw = Math.atan2(a.cart.x - a.px, a.cart.z - a.pz); } else a.fyaw = a.bear + PI - (hz > .28 ? Math.atan2(hx, hz) * .6 : 0);
  }
  /** Point on a ring round someone, never cutting straight through him: tx, tz. */
  ring(a, y, q, r, lead = 0) { const to = a.d < r + 1.4 ? a.ang + clamp(wrap(q - a.ang), -.95, .95) : q; this.tx = y.x + y.vx * lead + Math.sin(to) * r; this.tz = y.z + y.vz * lead + Math.cos(to) * r; return Math.abs(wrap(q - a.ang)); }

  go(a, st) {
    if (engaged(a.st) && !engaged(st) && a.mark === this.you && !a.counted) { a.counted = true; const T = TUNE.rhythm, m = a.R.menace; this.lastMenace = m; this.gap = span(this.pickR, T.calm) + (m > .6 ? span(this.pickR, T.afterHard) : 0); a.mem.last = this.t; }
    if (st === LEAVE && a.cart && !a.cart.hold && a.st !== FETCH) { a.after = LEAVE; st = FETCH; } a.st = st; a.u = 0; a.fresh = true; if (st !== ASK) a.ready = false; a.seq++; a.jt = 0;
  }
  say(a, I, after, fade = .3) { a.sayI = this.vary(a, I); a.after = after; a.sayFade = fade; this.go(a, SAY); }
  /** An ending of his own now and then, otherwise the plain one. */
  farewell(a, I, after = LEAVE) { if (a.card.letGo && a.anim.A.shake && !a.anim.next) return this.say(a, a.card.letGo, after); this.say(a, a.card.exit.length && a.rnd() < .5 ? this.pick(a, a.card.exit) : I, after); }

  /** After each thing he did: enough, or on we go? True when he has moved on to something else. */
  verdict(a, y) {
    const K = a.card, m = a.mem;
    if (!y.isYou) { if (a.acts < a.quota) return false; if (y.w && y.w.stray) this.say(a, a.bold > .5 ? K.rage : K.reject, BACK); else this.farewell(a, a.rnd() < .5 ? K.giveUp : K.reject, BACK); return true; }
    switch (a.who) {
      case 'looming': if (a.heat >= 1) { m.stared++; this.say(a, a.rnd() < .35 + .5 * a.temper ? K.rage : K.reject, LEAVE); return true; } if (a.tired >= 1) { this.farewell(a, a.look < .5 ? K.giveUp : K.reject); return true; } return false;
      case 'twitch': if (a.tired >= 1 || a.heat >= 1) { a.dart = true; this.say(a, a.rnd() < .5 ? K.flinch : K.reject, LEAVE); return true; } if (a.rnd() < .55) { this.go(a, a.rnd() < .7 ? CIRCLE : POP); return true; } return false;
      case 'cartman': if (a.stare > 3.4 && a.acts > 1) { m.kind++; this.say(a, K.thanks, LEAVE); return true; } if (a.tired >= 1 || a.acts > 5) { this.farewell(a, K.reject); return true; } return false;
      case 'cupper': if (a.stare > 4 + 3 * a.temper) { m.kind++; this.say(a, K.thanks, LEAVE); return true; } if (a.tired >= 1) { this.farewell(a, K.giveUp); return true; } a.side = a.rnd() < .3 ? -a.side : a.side; return false;
      default: if (a.tired >= 1 || a.pops > 3) { this.farewell(a, a.stare > 4 ? K.thanks : K.giveUp); return true; } if (a.acts > 1 && a.rnd() < .5) { a.side = -a.side; a.style = 'behind'; this.go(a, a.rnd() < .5 ? POP : MIRROR); return true; } return false;
    }
  }
  /** You walked on while he was at it. */
  walkedOn(a, y) {
    if (!y.isYou) { a.tail0 = 1.5 + a.rnd() * 2; return this.go(a, TAIL); }
    if (a.who === 'looming') return this.go(a, a.blocks < a.maxBlocks && !a.tight && a.d < 2.6 ? BLOCK : TAIL); if (a.who === 'twitch') return this.go(a, CIRCLE);
    if (a.who === 'cartman') { if (a.blocks >= a.maxBlocks && (!a.card.along || a.tired > .8 || a.rnd() < .4)) return this.farewell(a, a.card.reject); a.after = a.blocks < a.maxBlocks ? CROSS : TAIL; return this.go(a, FETCH); } this.go(a, TAIL);
  }

  // ------------------------------------------------------------------------------------------- the chart itself

  live(a, dt) {
    let y = a.mark; if (y && !y.isYou) this.track(y, dt); if (y && !y.ok) { a.mark = y = null; if (engaged(a.st) || a.st === WATCH) this.go(a, BACK); }
    if (y) {
      const dx = a.px - y.x, dz = a.pz - y.z; a.d = Math.hypot(dx, dz); a.ang = Math.atan2(dx, dz); a.look = (dx * y.fx + dz * y.fz) / (a.d || 1);
      if (y.isYou && a.st < GUN) {
        const near = a.d < 9; if (near && a.look > .93) { a.stare += dt; } if (engaged(a.st) && a.st > COME) { a.heat += dt * a.R.heat * (a.look > .95 && near ? a.R.stare * (.6 + a.temper) : a.look < .3 ? .5 : 1) * (y.speed > 1 && a.R.menace > .6 ? 1.3 : 1); a.tired += dt / a.patience; a.level = clamp(Math.max(a.level, 1 + Math.floor(a.heat * 1.6 + a.tired * 1.5 + a.pops * .4)), 1, 3); }
        a.gun = y.drawn && a.look > .97 && a.d < 15 ? a.gun + dt : Math.max(0, a.gun - dt * .5); if (y.drawn && !a.gun && a.d < 6) a.tired += dt * .12; // a gun in the hand alone already spoils the mood
        if (a.gun > a.nerve) { a.mem.drew++; this.go(a, GUN); }
        else if (engaged(a.st) && a.st > NOTICE && a.st < SAY && y.run && a.d > 2.4 && (y.vx * (y.x - a.px) + y.vz * (y.z - a.pz)) > 0) { // you ran for it
          a.miss += dt; if (a.miss > (a.who === 'twitch' || a.who === 'shadow' ? 2.6 : .5)) { a.mem.ran++; a.miss = 0; this.say(a, a.who === 'looming' && a.temper > .55 ? a.card.rage : a.who === 'twitch' ? a.card.reject : a.card.giveUp, a.R.watch > .3 ? WATCH : LEAVE); }
        }
        a.wary -= dt; if (a.wary <= 0) { a.wary = 1.1; if (engaged(a.st) && a.R.menace < .75 && a.st > NOTICE) for (const s of this.list) if (s.R.menace > a.R.menace + .4 && !s.gone && s.st !== DOWN && Math.hypot(s.px - a.px, s.pz - a.pz) < 3.6 && a.rnd() < .5) { this.say(a, a.card.flinch, LEAVE); break; } } // someone bigger is about
      }
    }
    a.real = a.lat = 0; if (!this.danger(a, dt)) this.think(a, dt); if (a.mode === BASE) return; this.narrow(a, dt); const own = (a.anim.A.travel && !a.anim.next) || a.jt > 0; a.anim.step(dt, own ? 0 : a.real, a.w, a.size, own ? 0 : a.lat); // clips that travel bring their own feet
    if (a.cart) this.roll(a, dt);
  }
  /** Someone from the crowd, or another stray, as a mark. */
  track(m, dt) { const w = m.w, x = w.stray ? w.px : w.x, z = w.stray ? w.pz : w.z; if (x === undefined || w.gone || Math.hypot(x - m.x, z - m.z) > 3) { m.ok = false; return; } const k = 1 - Math.exp(-dt * 6); m.vx += ((x - m.x) / dt - m.vx) * k; m.vz += ((z - m.z) / dt - m.vz) * k; m.x = x; m.z = z; m.speed = Math.hypot(m.vx, m.vz); m.wish = m.speed; m.wvx = m.vx; m.wvz = m.vz; m.still = m.speed < .25 ? m.still + dt : 0; if (m.speed > .3) { m.fx = m.vx / m.speed; m.fz = m.vz / m.speed; m.va = Math.atan2(m.fx, m.fz); } }

  think(a, dt) {
    const y = a.mark, K = a.card, A = a.anim, R = a.R, W = this.want, first = a.fresh, you = !!y && y.isYou; a.fresh = false; a.u += dt; const face = y ? a.ang + PI : a.yaw;
    switch (a.st) {
      case NOTICE: {
        if (first) { if (a.low) { const c = K.rise || K.stand; this.act(a, c, K.rise ? .3 : .8); a.hold = K.rise ? c.dur : 1; } else { this.act(a, this.vary(a, K.spot), .28); a.hold = Math.min(3, K.spot.dur); } }
        this.halt(a, dt, face, 1.9); if (a.u < a.hold && !(A.done && A.playing(K.spot))) return; if (a.d > 36) return this.go(a, BACK);
        if (you && a.rnd() < R.doubt * (1.3 - a.bold)) return this.go(a, WATCH); a.after = CROSS; return this.go(a, a.cart && you ? FETCH : COME);
      }
      case COME: {
        if (first) { a.stop = .8 + a.rnd() * 1.6; a.pause = 0; a.kerb = 0; } const h = y.speed > .6 ? Math.atan2(y.vx, y.vz) : y.va, lead = clamp(a.d / (2 + y.speed) * .7, 0, 1.7), st = a.style, r = st === 'front' ? 1.22 : st === 'side' ? 1.0 : 1.3;
        this.ring(a, y, st === 'front' ? h + a.side * .22 : st === 'side' ? h + a.side * 1.25 : h + PI + a.side * .35, r, lead); let v = pace(K.approach) * a.tempo; if (a.d > 9 || y.speed > v * .85) v = Math.max(v, Math.min(R.top, y.speed + 1.1, pace(K.hurry) * 1.15)); if (y.run) v = Math.min(R.top * 1.3, pace(K.hurry) * 1.3);
        if (a.who === 'looming' && a.d < 4.4 && a.d > 1.7 && you) v = Math.max(v, pace(K.hurry) * (.8 + .35 * a.temper)); // storms the last metres
        if (a.who === 'twitch') { a.stop -= dt; if (a.stop <= 0) { a.pause = .25 + a.rnd() * .7; a.stop = a.pause + .8 + a.rnd() * 1.7; if (a.rnd() < .3) a.side = -a.side; } a.pause -= dt; if (a.pause > 0 || (you && a.look > .95 && a.d < 6 && a.d > 2.5 && a.temper > .4)) v = .0; else v = Math.max(v, pace(K.hurry) * .9); }
        if (v < .01) this.halt(a, dt, face); else this.steer(a, dt, this.tx, this.tz, v, .16, a.d < 2.2 ? face : null, K.approach); a.tired += dt / a.patience * .25; const gap = Math.hypot(this.tx - a.px, this.tz - a.pz);
        if (a.d < r + .5 && (gap < .4 || (st !== 'behind' && a.d < r + .15))) { if (you && a.who === 'looming') W.shake = Math.max(W.shake, .10); return this.go(a, a.who === 'shadow' && you ? TAIL : you && y.speed > .7 ? this.moving(a) : ASK); }
        if (a.kerb > 2.4) return this.say(a, a.rnd() < .5 ? K.reject : K.giveUp, you ? LEAVE : BACK); if (a.u > (you ? 17 : 6) || a.d > 38) return this.say(a, K.giveUp, you ? LEAVE : BACK); return;
      }
      case ASK: {
        if (first) { if (a.cart) a.cart.hold = false; a.c = null; a.into = null; a.ready = false; a.bear = a.ang; a.bf = a.ang; a.bt = 0; a.off = 0; a.miss = 0; a.pull = 0; }
        if (isRoad(y.x, y.z)) { this.halt(a, dt, face); if (!A.playing(K.stand) && !A.gaited) this.act(a, K.stand, .35); if ((a.miss += dt) > 2.4) this.say(a, K.reject, you ? LEAVE : BACK); return; }
        if (!a.c) { a.c = a.into || this.pick(a, K.face, askWeight); a.into = null; a.start = true; a.settle = 0; const c = a.c; a.hold = c.shake ? 2.1 + a.rnd() * 1.3 : c.once ? 0 : Math.max(1.6, c.dur * (c.dur < 1.7 ? 2 : 1)) * (.85 + .35 * a.rnd()); }
        const c = a.c; this.stance(a, y, c, dt); const ex = Math.hypot(a.fx - a.px, a.fz - a.pz), ey = Math.abs(wrap(a.fyaw - a.yaw));
        if (a.ready && a.start && ex > .42) a.ready = false;
        if (!a.ready) {
          a.settle += dt; this.steer(a, dt, a.fx, a.fz, Math.min(pace(K.approach) * 1.15, .45 + ex * 1.5), .07, a.fyaw, K.approach);
          if ((ex < .17 && ey < .35 && Math.abs(a.v) < .3) || (a.settle > 2.6 && ex < (c.path ? .22 : .7))) { a.ready = true; a.start = false; this.act(a, c, .27); a.pull = 0; if (you && c.role === 'startle') W.shake = Math.max(W.shake, .22); } else if (a.settle > 4.5) { a.acts++; a.tired += .15; a.c = null; if (!this.verdict(a, y)) this.walkedOn(a, y); return; }
        } else {
          if (a.start) { a.start = false; this.act(a, c, .33); if (you && c.role === 'startle') W.shake = Math.max(W.shake, .18); } // straight from one gesture into the next
          this.strafe(a, dt, a.fx, a.fz, ex > .09 ? .24 : 0, a.fyaw, false); if (you) { this.press(a, y, c, dt); if (a.st !== ASK) return; }
          if (ex > .68) { a.ready = false; a.settle = 0; } else if (!A.next && A.A === c && (c.once ? A.a >= .999 && (!c.shake || A.time > a.hold) : A.time > a.hold)) { a.acts++; a.c = null; a.into = c.into; if (c.shake) { a.pops++; if (a.rnd() < .6) return this.farewell(a, K.giveUp, a.tired > .6 ? LEAVE : MIRROR); } if (this.verdict(a, y)) return; }
        }
        if (this.through > 0 && you) { a.side = -a.side; return this.go(a, TAIL); }
        a.off = y.speed > .55 && (y.vx * (y.x - a.px) + y.vz * (y.z - a.pz) > -.2 || y.speed > 1.4) ? a.off + dt : Math.max(0, a.off - dt * 2); if (a.off > (c.shake ? .6 : .42)) return this.walkedOn(a, y); return;
      }
      case BLOCK: {
        if (first) { this.act(a, this.vary(a, K.block), .24); a.blocks++; a.h = y.wish > .4 ? Math.atan2(y.wvx, y.wvz) : y.va; } const h = y.wish > .4 ? Math.atan2(y.wvx, y.wvz) : a.h; a.h += clamp(wrap(h - a.h), -2.6 * dt, 2.6 * dt); const gx = y.x + Math.sin(a.h) * 1.05, gz = y.z + Math.cos(a.h) * 1.05;
        const side = A.next ? null : A.A.travel, l = (gx - a.px) * Math.cos(a.yaw) - (gz - a.pz) * Math.sin(a.yaw); this.strafe(a, dt, gx, gz, side ? .45 : 1.2 * a.tempo, face, !side);
        if (side) { const q = side(A.a) * a.size, v = (q - a.trav) / dt; a.trav = q; this.move(a, dt, Math.cos(a.yaw) * v, -Math.sin(a.yaw) * v); if (A.done) this.act(a, this.vary(a, K.block), .16); } // the clip steps aside, the body goes exactly that far
        else if (K.slideL && K.slideR && !A.next && A.A.base === K.block.base && Math.abs(l) > .26 && y.speed > .5) { this.act(a, l > 0 ? K.slideL : K.slideR, .12); a.trav = 0; }
        if (a.d < 1.5) W.slow = Math.max(W.slow, .30 * smooth((1.5 - a.d) / .4)); const ahead = (a.px - y.x) * Math.sin(a.h) + (a.pz - y.z) * Math.cos(a.h);
        if (y.still > .55) { a.heat += .12; return this.go(a, ASK); } if (this.through > 0 || !this.ground.spare(gx, gz) || a.u > 2.8) { a.side = -a.side; return this.go(a, TAIL); }
        if (ahead < .1 && a.u > .4) { a.heat += .08; if (a.blocks < a.maxBlocks && a.rnd() < .75) { a.style = 'front'; return this.go(a, COME); } return a.rnd() < .5 ? this.go(a, TAIL) : this.say(a, a.heat > .7 ? K.rage : K.reject, LEAVE); } return;
      }
      case TAIL: {
        if (first) { a.tail0 = you ? span(a.rnd, R.tail) * (.7 + .5 * a.bold) : a.tail0 || 2; a.gt = 0; a.seen = 0; a.off = 0; a.h = y.speed > .4 ? Math.atan2(y.vx, y.vz) : y.va; } if (y.speed > .5) a.h += clamp(wrap(Math.atan2(y.vx, y.vz) - a.h), -3 * dt, 3 * dt);
        const back = a.who === 'shadow' && you, rolls = !!a.cart && a.cart.hold, r = back ? 1.2 : a.who === 'cupper' ? .84 : rolls ? 1.25 : 1.0; if (rolls ? !K.alongR : a.who === 'cupper' && !K.C.followR) a.side = -1; /* on your right, unless there is a take for the other side */ this.ring(a, y, back ? y.va + PI + a.side * .30 : a.h + a.side * (a.who === 'cupper' ? 1.15 : a.who === 'looming' ? 1.9 : 1.5), r, .3);
        a.gt -= dt; if (a.gt <= 0 || (a.side !== a.gs && !rolls)) { a.gs = a.side; a.g = this.pick(a, a.side > 0 ? K.movingR : K.moving, null); a.gt = 2.4 + a.rnd() * 2.8; } const gap = Math.hypot(this.tx - a.px, this.tz - a.pz); let v = Math.min(R.top, y.speed + gap * 1.3); if (gap < .12 && y.speed < .3) v = 0;
        this.steer(a, dt, this.tx, this.tz, v, .10, y.still > .2 ? face : null, a.g); if (you && a.d < 1.3 && a.who !== 'shadow') W.slow = Math.max(W.slow, R.grip * (A.A.tug ? .8 : .4));
        if (y.still > (back ? .35 : .6)) return this.go(a, back ? MIRROR : ASK);
        if (back) { a.seen = a.look > .5 ? a.seen + dt : Math.max(0, a.seen - dt); if (a.seen > .3) { a.seen = 0; return this.go(a, MIRROR); } if (a.u > a.tail0) return this.go(a, POP); } // caught
        else if (a.u > a.tail0) { if (!you) return this.farewell(a, a.rnd() < .5 ? K.giveUp : K.reject, BACK); if (a.who === 'looming' && a.blocks < a.maxBlocks) { a.style = 'front'; return this.go(a, COME); } return this.farewell(a, a.who === 'looming' && a.heat > .75 ? K.rage : K.giveUp); }
        if (a.d > (a.who === 'cupper' ? 4.2 : 7) && a.u > 1.2) return this.say(a, K.giveUp, you ? LEAVE : BACK); if (a.kerb > 2) return this.say(a, K.reject, you ? LEAVE : BACK); return;
      }
      case CIRCLE: {
        if (first) { a.dir = wrap(y.va + PI - a.ang) > 0 ? 1 : -1; a.flip = 1 + a.rnd() * 1.5; a.seen = 0; } a.flip -= dt; a.seen = a.look > .94 && y.speed < 1 ? a.seen + dt : Math.max(0, a.seen - dt * .5);
        if (a.seen > .75) { a.seen = 0; a.dir = -a.dir; return this.say(a, a.rnd() < .5 ? K.flinch : K.spot, a.rnd() < .5 ? POP : CIRCLE, .16); } // looked straight at him
        if (a.flip <= 0) { a.flip = .9 + a.rnd() * 1.9; if (a.tired >= 1) { a.dart = true; return this.farewell(a, K.reject); } if (a.rnd() < .42 && a.look < .9 && y.speed < 1.0) return this.go(a, ASK); if (K.back && y.speed > .8 && y.speed < 2.6 && a.look > .4 && a.rnd() < .5) return this.go(a, LEAD); if (a.rnd() < .5) a.dir = -a.dir; }
        const r = 1.55 + .4 * Math.sin(a.u * 1.7 + a.moodAt), q = a.ang + a.dir * .85; this.tx = y.x + y.vx * .45 + Math.sin(q) * r; this.tz = y.z + y.vz * .45 + Math.cos(q) * r; if (!this.ground.spare(this.tx, this.tz)) { a.dir = -a.dir; a.flip = Math.max(a.flip, .8); }
        this.steer(a, dt, this.tx, this.tz, Math.min(R.top, 1.6 + y.speed * .8 + .5 * Math.sin(a.u * 2.3)), .02, null, (a.flip > .5 && (a.dir > 0 ? K.roundL : K.roundR)) || K.approach); if (a.d > 8 || a.kerb > 1.5) return this.say(a, K.reject, LEAVE); return;
      }
      case POP: { // up on the side you are not looking at
        if (first) { const o = wrap(a.ang - y.va); a.side = o > 0 ? 1 : -1; if (a.rnd() < .25) a.side = -a.side; } const left = this.ring(a, y, y.va + a.side * .62, 1.12, .35); this.steer(a, dt, this.tx, this.tz, Math.min(R.top * 1.1, pace(K.hurry) * 1.1 + y.speed * .5), .12, left < .5 ? face : null, K.hurry);
        if (left < .3 && a.d < 1.6) { a.pops++; a.level = Math.max(2, a.level); W.shake = Math.max(W.shake, .14); if (K.back && y.speed > .6 && y.speed < 2.4) return this.go(a, LEAD); if (K.jump.length && a.rnd() < .7) return this.say(a, this.pick(a, K.jump), ASK, .16); return this.go(a, ASK); } if (a.u > 4.5 || a.kerb > 1.2) return this.go(a, a.d > 5 ? LEAVE : TAIL); return;
      }
      case LEAD: { // walks backwards in front of you, facing you, as fast as you come on
        const h = y.wish > .4 ? Math.atan2(y.wvx, y.wvz) : a.h; if (first) { a.h = y.wish > .4 ? h : y.va; a.hold = 1.8 + a.rnd() * 2.6; } a.h += clamp(wrap(h - a.h), -2 * dt, 2 * dt); const r = 1.32 + Math.min(2, y.speed) * .3, s = Math.sin(a.h), k = Math.cos(a.h);
        A.gait(K.back); this.strafe(a, dt, y.x + s * r, y.z + k * r, Math.min(R.top, y.speed + .8), face, false); if (a.d < 1.5) W.slow = Math.max(W.slow, R.grip * .6);
        if (y.still > .5) return this.go(a, ASK); if (this.through > 0 || a.u > a.hold || a.d > 3.2 || a.kerb > .3 || !this.ground.spare(a.px + s * .8, a.pz + k * .8)) { a.side = -a.side; return this.go(a, a.tired >= 1 ? LEAVE : TAIL); } return;
      }
      case MIRROR: { // you stand, he stands; you look, he looks elsewhere
        if (first) { this.act(a, this.pick(a, K.idle, copyWeight), .35); a.hold = 2.2 + a.rnd() * 3; a.off = 0; } const seen = a.look > .5; this.halt(a, dt, seen ? face + a.side * 1.1 : face, 2.2); if (A.done && !A.next) this.act(a, this.pick(a, K.idle, copyWeight), .4);
        a.off = y.speed > .6 ? a.off + dt : 0; if (a.off > .22) return this.go(a, TAIL); if (a.tired >= 1) return this.farewell(a, K.giveUp); if (a.u > a.hold) return this.go(a, a.d < 4 ? POP : COME); return;
      }
      case CROSS: { // the cart goes across your way
        const c = a.cart, h = y.wish > .5 ? Math.atan2(y.wvx, y.wvz) : y.va; if (first) { a.h = h; a.blocks++; const l = (a.px - y.x) * Math.cos(h) - (a.pz - y.z) * Math.sin(h); a.side = l > 0 ? 1 : -1; } a.h += clamp(wrap(h - a.h), -1.4 * dt, 1.4 * dt);
        const s = Math.sin(a.h), k = Math.cos(a.h), l = (c.x - y.x) * k - (c.z - y.z) * s, f = (c.x - y.x) * s + (c.z - y.z) * k, ahead = 1.9 + Math.min(3, y.speed * Math.min(2, Math.abs(l) / 1.5) * .8); this.steer(a, dt, y.x + s * ahead - k * a.side * 2.2, y.z + k * ahead + s * a.side * 2.2, Math.min(R.top, pace(K.approach) * 1.25), .1, null, K.walk);
        if (f > .9 && f < 4 && l * a.side < 1.0 && a.u > .5 && this.room(a, y)) return this.go(a, SHOVE); if (a.d > 20 || a.kerb > 2) return this.say(a, K.reject, LEAVE); if (a.u > 14) return this.go(a, a.d < 4 ? ASK : LEAVE); return;
      }
      case SHOVE: {
        if (first) { this.act(a, K.shove || K.block, .22); a.hold = K.shove ? Math.min(K.shove.path ? 4 : 2, K.shove.dur) : .9; a.off = 0; } const own = K.shove && K.shove.path; this.halt(a, dt, a.cart.hold ? a.yaw : face); if (own && a.u >= a.hold) a.cart.hold = false; if (!own && a.cart.hold && a.u > Math.min(.35, a.hold * .4)) { a.cart.hold = false; a.cart.v = 1.35 + .5 * a.temper; } if (a.u < a.hold) return;
        if (y.speed > 1 && a.d > 3) { if (a.blocks < a.maxBlocks) { a.after = CROSS; return this.go(a, FETCH); } return this.farewell(a, K.reject); } return this.go(a, ASK);
      }
      case FETCH: { // back to the handle, take hold, go on with a.after
        const c = a.cart, s = Math.sin(c.yaw), k = Math.cos(c.yaw), hx = c.x - s * K.gap, hz = c.z - k * K.gap, far = this.steer(a, dt, hx, hz, pace(K.walk) * a.tempo * 1.1, .10, c.yaw, K.walk);
        if ((far < .22 && Math.abs(wrap(c.yaw - a.yaw)) < .3) || (a.u > 5.5 && far < 1) || a.u > 45) { c.hold = true; c.ease = 0; c.v = 0; const n = a.after; a.after = LEAVE; if (n === CROSS && (!you || a.d > 24)) return this.go(a, BACK); return this.go(a, n === FETCH ? LEAVE : n); } return;
      }
      case SAY: {
        if (first) { this.act(a, a.sayI, a.sayFade); a.hold = a.sayI.once ? a.sayI.dur + 1 : 1.6; if (you && a.sayI.base === 'rage' && a.d < 3) a.pull = 1; } if (a.jt > 0) { a.jt -= dt; a.v = 0; a.slide = false; this.turn(a, dt, Math.atan2(-a.jx, -a.jz), 5); this.move(a, dt, a.jx * 2.4, a.jz * 2.4); } else this.halt(a, dt, y && a.d < 14 && !/^(glance|jumpBack)/.test(a.sayI.base) ? face : a.yaw); if (a.pull === 1 && A.a > .3 && A.A.base === 'rage') { a.pull = 0; W.shake = Math.max(W.shake, .26); }
        if ((A.done && A.playing(a.sayI)) || a.u > a.hold) return this.go(a, a.after); return;
      }
      case LEAVE: {
        if (first) { this.away(a, y ? y.x : a.px - Math.sin(a.yaw), y ? y.z : a.pz - Math.cos(a.yaw), 7, 13, .9); a.kerb = 0; } const far = this.steer(a, dt, a.gx, a.gz, a.dart ? R.top * 1.15 : pace(K.leave) * a.tempo, .5, null, a.dart ? K.hurry : K.leave);
        if (far < .8 || a.u > 9 || a.kerb > 1) { const n = y && a.d < 24 && a.rnd() < R.watch ? WATCH : BACK; if (n === BACK && !a.cart && y && a.d < 18 && K.glance.length && a.rnd() < .45) return this.say(a, this.pick(a, K.glance), BACK, .35); return this.go(a, n); } return; // one more look over the shoulder
      }
      case WATCH: { // from over there
        if (first) { this.act(a, this.pick(a, K.idle), .45); a.hold = 4 + a.rnd() * 5; } this.halt(a, dt, face, 1.6); if (A.done && !A.next) this.act(a, this.pick(a, K.idle), .45);
        if (you && a.again < 1 && a.u > 1.5 && a.d < 5 && a.d > 1.4 && !a.mem.drew && this.busyWith() === 0 && a.rnd() < dt * .5 * a.bold) { a.again++; a.counted = false; a.tired = .55; a.level = Math.max(2, a.level); a.style = a.who === 'shadow' ? 'behind' : 'front'; a.after = CROSS; return this.go(a, a.cart ? FETCH : COME); } // you came back
        if (a.u > a.hold) return this.go(a, BACK); return;
      }
      case BACK: return this.homeward(a, dt, first);
      case GUN: {
        if (first) { this.act(a, a.low ? K.cower : this.vary(a, a.who === 'looming' && a.bold > .5 ? K.spot : K.flinch), .12); a.hold = .9 + .4 * a.bold; } const aimed = y && y.drawn && a.look > .95; a.off = aimed ? 0 : a.off + dt;
        if (a.who === 'looming' && a.bold > .5) { if (a.u > a.hold && !A.playing(K.block) && !A.playing(K.stand)) this.act(a, a.temper > .5 ? K.block : K.stand, .4); if (a.u > a.hold) this.strafe(a, dt, a.px + Math.sin(a.ang) * 2, a.pz + Math.cos(a.ang) * 2, .55, face, true); else this.halt(a, dt, face); if (a.off > 1 || a.u > 4.5) return this.say(a, K.reject, LEAVE); return; } // hands where you can see them, slow steps back
        this.halt(a, dt, face); if (a.u < a.hold) return; a.gx = y ? y.x : a.px; a.gz = y ? y.z : a.pz; a.from = 1; a.dart = true; return this.go(a, a.who === 'cupper' || a.who === 'cartman' || (a.who === 'shadow' && a.bold < .4) ? COWER : FLEE);
      }
      case COWER: {
        if (first) { a.hold = 3 + a.rnd() * 3; a.off = 0; a.sx0 = a.from ? a.gx : y ? y.x : a.px; a.sz0 = a.from ? a.gz : y ? y.z : a.pz; a.from = 0; a.settle = a.cart && Math.hypot(a.cart.x - a.px, a.cart.z - a.pz) < 5 ? 1 : 0; if (a.cart) { a.cart.hold = false; a.cart.v = 0; } }
        if (a.settle) { const c = a.cart, q = Math.atan2(c.x - a.sx0, c.z - a.sz0), gx = c.x + Math.sin(q) * .98, gz = c.z + Math.cos(q) * .98; if (this.steer(a, dt, gx, gz, R.top, .16, q + PI, K.hurry) > .3 && a.u < 3.5) return; a.settle = 0; a.u = 0; } // behind the cart
        if (!A.playing(K.cower)) this.act(a, this.vary(a, K.cower), .3); this.halt(a, dt, a.yaw); a.off = y && y.drawn && a.d < 15 && a.look > .8 ? 0 : a.off + dt; if (a.u > a.hold && a.off > 2) return this.go(a, LEAVE); if (a.u > 15) return this.go(a, FLEE); return;
      }
      case FLEE: {
        if (first) { const x = a.from ? a.gx : y ? y.x : a.px, z = a.from ? a.gz : y ? y.z : a.pz; a.from = 0; if (a.cart) { a.cart.hold = false; a.cart.v = 0; } this.away(a, x, z, 15, 26, .6); a.kerb = 0; } const far = this.steer(a, dt, a.gx, a.gz, Math.max(R.top, pace(K.flee)) * 1.05, .6, null, K.flee);
        if (far < 1 || a.u > 9 || a.kerb > .8) { a.dart = false; return a.cart ? this.go(a, LEAVE) : this.go(a, a.rnd() < .4 ? WATCH : BACK); } return;
      }
      case DOWN: {
        if (first) { a.jt = 0; this.act(a, this.vary(a, K.fall), .10); a.hold = 18 + a.rnd() * 8; } a.v = 0; a.w = 0; a.real = 0; a.slide = false; if (A.playing(K.fall) && A.done) this.act(a, K.C[A.A.ends] || K.dead, .25); a.low = true; const o = this.you; let seen = o.ok && Math.hypot(a.px - o.x, a.pz - o.z) < 45 && (a.px - o.x) * o.fx + (a.pz - o.z) * o.fz > 0; for (let i = 0; i < this.fn; i++) if (Math.hypot(a.px - this.friends[i * 2], a.pz - this.friends[i * 2 + 1]) < 40) seen = true;
        if (a.u > a.hold && !seen) a.gone = true; if (a.gone && a.u > a.hold + 60) { const q = a.pose(this.t, a.o); if (!o.ok || Math.hypot(q.x - o.x, q.z - o.z) > 40) { a.low = false; this.release(a); } } return; // nobody appears before your eyes
      }
      default: this.go(a, BACK);
    }
  }
  /** Is there a place for the cart where the shove would leave it: on the pavement, not in a wall, not in you? */
  room(a, y) { const P = a.card.shove && a.card.shove.path; if (!P) return true; const s = Math.sin(a.yaw), k = Math.cos(a.yaw), x = a.px + P[72] * k + P[73] * s, z = a.pz + P[73] * k - P[72] * s; const C = this.ctx.collide; return this.ground.spare(x, z) && (!C.clearBox || C.clearBox(x, z, .60, .94, a.yaw + P[74], .02)) && Math.hypot(x - y.x, z - y.z) > .85; }
  moving(a) { return a.who === 'looming' ? (a.blocks < a.maxBlocks ? BLOCK : TAIL) : a.who === 'twitch' ? CIRCLE : TAIL; }
  /** What his hands do to you while they are at it: a little drag, a tug, your eyes drawn to him. Never much. */
  press(a, y, c, dt) {
    if (a.anim.A !== c) return; const W = this.want, T = a.anim.time, touch = c.shake || c.tug, near = smooth((1.75 - a.d) / .5); W.slow = Math.max(W.slow, a.R.grip * near * (touch ? 1 : .55));
    if (touch) { const k = near * (c.shake ? .10 : .16) * Math.max(0, Math.sin(T * (c.shake ? 7 : 4.2))); W.px += Math.sin(a.ang) * k; W.pz += Math.cos(a.ang) * k; } const pull = near * (touch ? .55 : c.role === 'startle' ? .45 : .22) * Math.exp(-T * (c.shake ? .5 : 1.1)); if (pull > W.pull) { W.pull = pull; W.a = a; }
    if (c.shake) { a.pull = y.wish > .6 && y.wvx * Math.sin(a.ang) + y.wvz * Math.cos(a.ang) < -.3 ? a.pull + dt : 0; if (a.pull > .4) { a.pull = 0; a.pops++; a.c = null; this.farewell(a, a.card.giveUp, a.tired > .5 ? LEAVE : MIRROR); } } // you took your hand back
  }
  /** A place to go to, away from (x, z): gx, gz. */
  away(a, x, z, r0, r1, spread) {
    const G = this.ground, q0 = Math.atan2(a.px - x, a.pz - z) + (a.rnd() - .5) * spread; for (let i = 0; i < 12; i++) { const q = q0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .42, r = lerp(r1, r0, i / 11) * (.85 + .15 * a.rnd()), gx = a.px + Math.sin(q) * r, gz = a.pz + Math.cos(q) * r; if (G.spare(gx, gz) && G.open(a.px, a.pz, gx, gz, false)) { a.gx = gx; a.gz = gz; return; } }
    if (G.snap(a.px + Math.sin(q0) * 4, a.pz + Math.cos(q0) * 4)) { a.gx = G.gx; a.gz = G.gz; } else { a.gx = a.px; a.gz = a.pz; }
  }
  /** Home to where his own day has him rest by the time he gets there; then, without a seam, back into it. */
  homeward(a, dt, first) {
    const K = a.card, A = a.anim, HM = a.home, v = pace(K.walk) * a.tempo, y = this.you; if (a.cart && !a.cart.hold && (first || !a.parked)) { a.after = BACK; a.parked = false; return this.go(a, FETCH); }
    if (first) { a.gt = 0; a.nest = 0; a.parked = false; a.kerb = 0; } // nest: 0 on his way, 1 sitting down, 2 there, waiting for his own day to catch up
    if (a.nest === 1) { a.v = a.w = a.real = 0; if (A.done) this.release(a); return; }
    a.gt -= dt; if (a.gt <= 0) { a.gt = 4; const leg = HM.meet(this.t - a.lag(this.t), a.px, a.pz, v); if (leg !== a.leg) { a.leg = leg; a.nest = 0; a.parked = false; } }
    const g = HM.legs[a.leg]; let unseen = true; if (y.ok && (Math.hypot(a.px - y.x, a.pz - y.z) < 48 || Math.hypot(g.x - y.x, g.z - y.z) < 30)) unseen = false; for (let i = 0; i < this.fn; i++) if (Math.hypot(a.px - this.friends[i * 2], a.pz - this.friends[i * 2 + 1]) < 48) unseen = false;
    if ((unseen && a.u > 4) || (a.u > 90 && (!y.ok || Math.hypot(a.px - y.x, a.pz - y.z) > 25))) { this.release(a); a.tail.on = false; return; }
    if (a.nest === 2) { this.halt(a, dt, g.yaw); if (A.done && !A.next) this.act(a, this.pick(a, K.idle), .4); if (Math.hypot(g.x - a.px, g.z - a.pz) > .5) { a.nest = 0; return; } }
    else {
      const cartIn = a.cart && a.cart.hold; if (this.steer(a, dt, g.x, g.z, v, .07, cartIn ? g.phi : g.yaw, K.walk) > .16) return;
      if (cartIn) { if (Math.abs(wrap(g.phi - a.yaw)) < .15) { a.cart.hold = false; a.parked = true; } return; } if (Math.abs(wrap(g.yaw - a.yaw)) > .2) return; a.nest = 2; this.act(a, K.stand, .3);
    }
    a.pose(this.t, a.o); const o = a.o; if (!o.rest || o.leg !== a.leg || o.scared) return;
    if ((K.C[o.clip] || K.stand).low0 && K.sit) { this.act(a, K.sit, .35); a.nest = 1; } else this.release(a);
  }

  // ------------------------------------------------------------------------------------------- carts

  roll(a, dt) {
    const c = a.cart, d = a.card.gap, P = a.anim.A.path;
    if (P && !a.anim.A.stride && !a.anim.next && (c.hold || a.st === ASK || a.st === SHOVE)) { // his hands are on it: it goes where the clip takes it
      const I = a.anim.A, f = clamp(I.once ? a.anim.a : a.anim.a - Math.floor(a.anim.a), 0, .9999) * 24, i = Math.floor(f) * 3, m = f - Math.floor(f), x = lerp(P[i], P[i + 3], m), z = lerp(P[i + 1], P[i + 4], m), s = Math.sin(a.yaw), k = Math.cos(a.yaw), q = 1 - Math.exp(-dt * 20);
      c.x += (a.px + x * k + z * s - c.x) * q; c.z += (a.pz + z * k - x * s - c.z) * q; c.yaw += wrap(a.yaw + lerp(P[i + 2], P[i + 5], m) - c.yaw) * q; c.v = 0; return;
    }
    if (c.hold) { c.ease = Math.min(1, c.ease + dt / .8); const k = c.ease >= 1 ? 1 : 1 - Math.exp(-dt * (3 + 26 * c.ease * c.ease)), tx = a.px + Math.sin(a.yaw) * d, tz = a.pz + Math.cos(a.yaw) * d; c.x += (tx - c.x) * k; c.z += (tz - c.z) * k; c.yaw += wrap(a.yaw - c.yaw) * k; return; }
    if (c.v <= 0) return; const y = this.you, nx = c.x + Math.sin(c.yaw) * c.v * dt, nz = c.z + Math.cos(c.yaw) * c.v * dt, fx = nx + Math.sin(c.yaw) * .5, fz = nz + Math.cos(c.yaw) * .5, C = this.ctx.collide; c.v -= dt * 1.0;
    if (isRoad(fx, fz) || !this.ground.spare(fx, fz) || (C.sweep && C.sweep(c.x, c.z, fx, fz, .24) < 1) || (y.ok && Math.hypot(fx - y.x, fz - y.z) < .95 && Math.hypot(fx - y.x, fz - y.z) < Math.hypot(c.x - y.x, c.z - y.z))) { c.v = Math.max(0, c.v - dt * 14); if (c.v < .3) c.v = 0; return; } c.x = nx; c.z = nz;
  }
  drawCarts(t) {
    if (this.frames < 3) { this.frames++; return; } // stay out of the city's one and only shadow drawing
    for (const { m, men } of this.carts) {
      const M = m.instanceMatrix.array; m.visible = true;
      for (let i = 0; i < men.length; i++) { const a = men[i], c = a.cart, j = i * 16; if (a.mode === BASE) { c.x = a.o.cx; c.z = a.o.cz; c.yaw = a.o.cyaw; } const s = Math.sin(c.yaw), k = Math.cos(c.yaw), n = a.gone ? 0 : 1; M[j] = k * n; M[j + 1] = 0; M[j + 2] = -s * n; M[j + 3] = 0; M[j + 4] = 0; M[j + 5] = n; M[j + 6] = 0; M[j + 7] = 0; M[j + 8] = s * n; M[j + 9] = 0; M[j + 10] = k * n; M[j + 11] = 0; M[j + 12] = c.x; M[j + 13] = groundY(c.x, c.z); M[j + 14] = c.z; M[j + 15] = 1; }
      m.instanceMatrix.needsUpdate = true;
    }
  }
}
